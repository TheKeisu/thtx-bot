import { adminClient, errorResponse, HttpError, jsonResponse, readJson } from '../_shared/common.ts';
import { cachedStalzoneJson, type Region } from '../_shared/stalzone.ts';

interface ClaimedAlert {
  id: string;
  tg_id: string;
  region: Region;
  item_id: string;
  item_name: string;
  target_price: number | string;
  price_field: 'buyout_price' | 'current_price';
  chat_id: string | number;
}

interface AlertLot {
  buyoutPrice?: number;
  currentPrice?: number;
  startPrice?: number;
  endTime?: string;
}

interface AlertLotListing {
  lots?: AlertLot[];
}

function equalSecret(expected: string, received: string | null): boolean {
  if (!received || received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
  return difference === 0;
}

async function telegramRequest(method: string, payload: Record<string, unknown>): Promise<void> {
  const botToken = Deno.env.get('BOT_TOKEN');
  if (!botToken) throw new HttpError(500, 'BOT_CONFIG', 'BOT_TOKEN is not configured.');
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new HttpError(502, 'TELEGRAM_UNAVAILABLE', 'Не удалось связаться с Telegram Bot API.');
  }
  let result: { ok?: boolean; description?: string };
  try {
    result = await response.json();
  } catch {
    throw new HttpError(502, 'TELEGRAM_INVALID_RESPONSE', 'Telegram Bot API вернул некорректный ответ.');
  }
  if (!response.ok || !result.ok) throw new HttpError(502, 'TELEGRAM_SEND_FAILED', `Telegram не принял сообщение (HTTP ${response.status}).`);
}

async function handleStart(update: Record<string, unknown>): Promise<{ started: boolean }> {
  const message = update.message;
  if (!message || typeof message !== 'object') return { started: false };
  const row = message as Record<string, unknown>;
  const text = typeof row.text === 'string' ? row.text.trim() : '';
  if (!/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) return { started: false };
  const chat = row.chat;
  const from = row.from;
  if (!chat || typeof chat !== 'object' || !from || typeof from !== 'object') return { started: false };
  const chatRecord = chat as Record<string, unknown>;
  const fromRecord = from as Record<string, unknown>;
  if (chatRecord.type !== 'private') return { started: false };
  const tgId = Number(fromRecord.id);
  const chatId = Number(chatRecord.id);
  if (!Number.isSafeInteger(tgId) || !Number.isSafeInteger(chatId) || tgId <= 0) return { started: false };

  const admin = adminClient();
  const username = typeof fromRecord.username === 'string' ? fromRecord.username.slice(0, 128) : null;
  const firstName = typeof fromRecord.first_name === 'string' ? fromRecord.first_name.slice(0, 128) : null;
  const lastName = typeof fromRecord.last_name === 'string' ? fromRecord.last_name.slice(0, 128) : null;
  const languageCode = typeof fromRecord.language_code === 'string' ? fromRecord.language_code.slice(0, 32) : null;
  const { error } = await admin.from('users').upsert({
    tg_id: String(tgId),
    chat_id: String(chatId),
    telegram_username: username,
    first_name: firstName,
    last_name: lastName,
    language_code: languageCode,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'tg_id' });
  if (error) throw new HttpError(500, 'USER_SAVE_FAILED', 'Не удалось сохранить Telegram-чат.');

  const appUrl = Deno.env.get('TELEGRAM_MINI_APP_URL');
  if (!appUrl) throw new HttpError(500, 'BOT_CONFIG', 'TELEGRAM_MINI_APP_URL is not configured.');
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== 'https:') throw new Error('HTTPS required');
  } catch {
    throw new HttpError(500, 'BOT_CONFIG', 'TELEGRAM_MINI_APP_URL must be a valid HTTPS URL.');
  }
  await telegramRequest('sendMessage', {
    chat_id: String(chatId),
    text: 'STALZONE // мониторинг аукциона и ценовых алертов.',
    reply_markup: {
      inline_keyboard: [[{ text: 'ОТКРЫТЬ STALZONE', web_app: { url: appUrl } }]],
    },
  });
  return { started: true };
}

function formatPrice(value: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value);
}

async function processAlerts(): Promise<Record<string, number>> {
  const admin = adminClient();
  const { data, error } = await admin.rpc('claim_due_alerts', { p_batch_size: 100 });
  if (error) throw new HttpError(500, 'ALERT_CLAIM_FAILED', 'Не удалось получить очередь ценовых алертов.');
  const alerts = (data ?? []) as ClaimedAlert[];
  const groups = new Map<string, ClaimedAlert[]>();
  for (const alert of alerts) {
    const key = `${alert.region}:${alert.item_id}`;
    groups.set(key, [...(groups.get(key) ?? []), alert]);
  }

  let checked = 0;
  let notified = 0;
  let failed = 0;
  for (const group of groups.values()) {
    const first = group[0];
    let lots: AlertLot[] = [];
    try {
      const params = new URLSearchParams({ limit: '200', offset: '0', sort: 'buyout_price', order: 'asc', additional: 'true' });
      const result = await cachedStalzoneJson<AlertLotListing>(
        admin,
        `${first.region}/auction/${encodeURIComponent(first.item_id)}/lots?${params.toString()}`,
        `auction:${first.region}:${first.item_id}:${params.toString()}`,
        45,
      );
      if (result.stale) throw new HttpError(502, 'STALE_AUCTION', 'Пропущена проверка по устаревшему кэшу.');
      lots = Array.isArray(result.data?.lots) ? result.data.lots : [];
    } catch (error) {
      console.error('Alert auction lookup failed:', error instanceof HttpError ? error.code : 'internal');
      failed += group.length;
      await admin.from('alerts').update({ processing_at: null, last_checked_at: new Date().toISOString() }).in('id', group.map((alert) => alert.id));
      continue;
    }

    for (const alert of group) {
      checked += 1;
      const target = Number(alert.target_price);
      const matching = lots
        .map((lot) => ({ lot, price: alert.price_field === 'buyout_price' ? Number(lot.buyoutPrice) : Number(lot.currentPrice ?? lot.startPrice) }))
        .filter((entry) => Number.isFinite(entry.price) && entry.price > 0 && entry.price <= target)
        .sort((left, right) => left.price - right.price)[0];
      if (!matching) {
        await admin.from('alerts').update({ processing_at: null, last_checked_at: new Date().toISOString() }).eq('id', alert.id);
        continue;
      }

      const fieldName = alert.price_field === 'buyout_price' ? 'ВЫКУП' : 'ТЕКУЩАЯ СТАВКА';
      const text = [
        'STALZONE // ЦЕНА ДОСТИГНУТА',
        `${alert.item_name} [${alert.region}]`,
        `ID ${alert.item_id}`,
        `${fieldName}: ${formatPrice(matching.price)} ₽ (порог ${formatPrice(target)} ₽)`,
        'Откройте Mini App, чтобы проверить лот.',
      ].join('\n');
      try {
        await telegramRequest('sendMessage', { chat_id: String(alert.chat_id), text, disable_web_page_preview: true });
        const checkedAt = new Date().toISOString();
        const { error: updateError } = await admin.from('alerts').update({
          is_active: false,
          triggered_at: checkedAt,
          notified_at: checkedAt,
          matched_price: matching.price,
          processing_at: null,
          last_checked_at: checkedAt,
        }).eq('id', alert.id);
        if (updateError) throw new Error('alert update failed');
        notified += 1;
      } catch (error) {
        console.error('Alert notification failed:', error instanceof HttpError ? error.code : 'internal');
        failed += 1;
        await admin.from('alerts').update({ processing_at: null, last_checked_at: new Date().toISOString() }).eq('id', alert.id);
      }
    }
  }
  return { claimed: alerts.length, checked, notified, failed };
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  try {
    const body = await readJson(request);
    if (body.job === 'check_alerts') {
      const secret = Deno.env.get('ALERT_WORKER_SECRET');
      if (!secret) throw new HttpError(500, 'WORKER_CONFIG', 'ALERT_WORKER_SECRET is not configured.');
      if (!equalSecret(secret, request.headers.get('x-alert-worker-secret'))) throw new HttpError(401, 'UNAUTHORIZED_WORKER', 'Worker authorization failed.');
      const result = await processAlerts();
      return jsonResponse({ ok: true, data: result });
    }

    const webhookSecret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
    if (!webhookSecret) throw new HttpError(500, 'BOT_CONFIG', 'TELEGRAM_WEBHOOK_SECRET is not configured.');
    if (!equalSecret(webhookSecret, request.headers.get('x-telegram-bot-api-secret-token'))) throw new HttpError(401, 'UNAUTHORIZED_WEBHOOK', 'Telegram webhook authorization failed.');
    const update = body as Record<string, unknown>;
    const result = await handleStart(update);
    return jsonResponse({ ok: true, data: result });
  } catch (error) {
    return errorResponse(error, {});
  }
});

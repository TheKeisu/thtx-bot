import { adminClient, corsHeaders, errorResponse, HttpError, jsonResponse, optionsResponse, readJson } from '../_shared/common.ts';
import { validateInitData } from '../_shared/telegram.ts';

Deno.serve(async (request) => {
  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') return optionsResponse(cors);
  if (!cors) return jsonResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not allowed.' }, 403);
  if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405, cors);

  try {
    const body = await readJson(request);
    if (typeof body.initData !== 'string') throw new HttpError(401, 'INVALID_INIT_DATA', 'Подписанные данные Telegram не переданы.');
    const identity = await validateInitData(body.initData);
    const admin = adminClient();
    const now = new Date().toISOString();
    const { error: saveError } = await admin.from('users').upsert({
      tg_id: identity.id,
      telegram_username: identity.username,
      first_name: identity.firstName,
      last_name: identity.lastName,
      language_code: identity.languageCode,
      updated_at: now,
    }, { onConflict: 'tg_id' });
    if (saveError) throw new HttpError(500, 'USER_SAVE_FAILED', 'Не удалось сохранить профиль Telegram.');

    const { data: userRow, error: userError } = await admin.from('users').select('chat_id').eq('tg_id', identity.id).maybeSingle();
    if (userError) throw new HttpError(500, 'USER_LOOKUP_FAILED', 'Не удалось проверить подключение Telegram-бота.');

    return jsonResponse({
      ok: true,
      data: {
        user: identity,
        botStarted: Boolean(userRow?.chat_id),
      },
    }, 200, cors);
  } catch (error) {
    return errorResponse(error, cors);
  }
});

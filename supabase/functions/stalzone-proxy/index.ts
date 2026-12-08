import {
  adminClient, corsHeaders, errorResponse, HttpError, jsonResponse, optionsResponse,
  readJson, requireString, validItemId, validRegion,
} from '../_shared/common.ts';
import { decryptToken, encryptToken, randomToken, sha256Hex } from '../_shared/crypto.ts';
import { validateInitData, type VerifiedTelegramUser } from '../_shared/telegram.ts';
import { cachedStalzoneJson, catalogForRegion, type Region } from '../_shared/stalzone.ts';

const CACHE_AUCTION_SECONDS = 45;
const CACHE_HISTORY_SECONDS = 60;
const CACHE_EMISSION_SECONDS = 30;
const CACHE_CLANS_SECONDS = 60;
const CACHE_CLAN_INFO_SECONDS = 300;

type AlertPriceField = 'buyout_price' | 'current_price';

function oauthBase(): string {
  const value = (Deno.env.get('STALZONE_OAUTH_BASE_URL') ?? 'https://exbo.net/oauth').replace(/\/+$/, '');
  if (!value.startsWith('https://')) throw new HttpError(500, 'OAUTH_CONFIG', 'STALZONE_OAUTH_BASE_URL must use HTTPS.');
  return value;
}

function redirectUri(): string {
  const value = Deno.env.get('STALZONE_REDIRECT_URI');
  if (!value) throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'Задайте STALZONE_REDIRECT_URI и зарегистрируйте этот адрес в настройках EXBO OAuth.');
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') throw new Error('https required');
  } catch {
    throw new HttpError(500, 'OAUTH_CONFIG', 'STALZONE_REDIRECT_URI должен быть корректным HTTPS URL.');
  }
  return value;
}

async function ensureTelegramUser(identity: VerifiedTelegramUser, admin: ReturnType<typeof adminClient>): Promise<void> {
  const { error } = await admin.from('users').upsert({
    tg_id: identity.id,
    telegram_username: identity.username,
    first_name: identity.firstName,
    last_name: identity.lastName,
    language_code: identity.languageCode,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'tg_id' });
  if (error) throw new HttpError(500, 'USER_SAVE_FAILED', 'Не удалось обновить профиль Telegram.');
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function validSort(value: unknown, allowed: string[], fallback: string): string {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

function alertPriceField(value: unknown): AlertPriceField {
  if (value === 'buyout_price' || value === 'current_price') return value;
  throw new HttpError(400, 'INVALID_PRICE_FIELD', 'Поле цены должно быть buyout_price или current_price.');
}

function validClanId(value: unknown): string {
  const id = requireString(value, 'clanId', 64);
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(id)) throw new HttpError(400, 'INVALID_CLAN_ID', 'ID клана некорректен.');
  return id;
}

async function handleAuction(body: Record<string, unknown>, admin: ReturnType<typeof adminClient>, history = false) {
  const region = validRegion(body.region);
  const itemId = validItemId(body.itemId);
  const limit = boundedInteger(body.limit, history ? 200 : 100, 1, 200);
  const offset = boundedInteger(body.offset, 0, 0, 100_000);
  const additional = body.additional === true || body.additional === 'true';
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset), additional: String(additional) });
  let path: string;
  let cacheKey: string;
  if (history) {
    path = `${region}/auction/${encodeURIComponent(itemId)}/history?${params.toString()}`;
    cacheKey = `history:${region}:${itemId}:${params.toString()}`;
  } else {
    const sort = validSort(body.sort, ['time_created', 'time_left', 'current_price', 'buyout_price'], 'buyout_price');
    const order = body.order === 'desc' ? 'desc' : 'asc';
    params.set('sort', sort);
    params.set('order', order);
    path = `${region}/auction/${encodeURIComponent(itemId)}/lots?${params.toString()}`;
    cacheKey = `auction:${region}:${itemId}:${params.toString()}`;
  }
  const result = await cachedStalzoneJson<unknown>(admin, path, cacheKey, history ? CACHE_HISTORY_SECONDS : CACHE_AUCTION_SECONDS);
  return { data: result.data, meta: { cached: result.cached, stale: Boolean(result.stale) } };
}

async function startOAuth(identity: VerifiedTelegramUser, admin: ReturnType<typeof adminClient>) {
  const clientId = Deno.env.get('STALZONE_CLIENT_ID');
  if (!clientId || !Deno.env.get('STALZONE_CLIENT_SECRET')) {
    throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'Для EXBO OAuth задайте одобренные STALZONE_CLIENT_ID и STALZONE_CLIENT_SECRET.');
  }
  const callback = redirectUri();
  const state = randomToken(32);
  const stateHash = await sha256Hex(state);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1_000).toISOString();
  const { error } = await admin.from('oauth_states').insert({ state_hash: stateHash, tg_id: identity.id, expires_at: expiresAt });
  if (error) throw new HttpError(500, 'OAUTH_STATE_SAVE_FAILED', 'Не удалось подготовить безопасную OAuth-сессию.');

  const authorizeUrl = new URL(`${oauthBase()}/authorize`);
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('redirect_uri', callback);
  authorizeUrl.searchParams.set('scope', '');
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('state', state);
  return { authorizationUrl: authorizeUrl.toString() };
}

async function exchangeAuthorizationCode(code: string): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
  const clientId = Deno.env.get('STALZONE_CLIENT_ID');
  const clientSecret = Deno.env.get('STALZONE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'EXBO OAuth credentials are not configured.');
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri(),
  });
  let response: Response;
  try {
    response = await fetch(`${oauthBase()}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, 'OAUTH_UPSTREAM_ERROR', 'Не удалось связаться с EXBO OAuth.');
  }
  if (!response.ok) throw new HttpError(502, 'OAUTH_TOKEN_REJECTED', `EXBO OAuth отклонил обмен кода (HTTP ${response.status}).`);
  let result: Record<string, unknown>;
  try {
    result = await response.json() as Record<string, unknown>;
  } catch {
    throw new HttpError(502, 'OAUTH_INVALID_RESPONSE', 'EXBO OAuth вернул некорректный JSON.');
  }
  if (typeof result.access_token !== 'string' || typeof result.refresh_token !== 'string') {
    throw new HttpError(502, 'OAUTH_INVALID_RESPONSE', 'EXBO OAuth не вернул access_token и refresh_token.');
  }
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresIn: boundedInteger(result.expires_in, 3_600, 60, 31_536_000),
  };
}

function appReturn(status: 'success' | 'error'): Response {
  const appUrl = Deno.env.get('APP_PUBLIC_URL');
  if (!appUrl) return new Response(status === 'success' ? 'EXBO аккаунт подключён. Можно закрыть это окно.' : 'Не удалось подключить EXBO аккаунт. Вернитесь в Mini App.', { status: status === 'success' ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  try {
    const url = new URL(appUrl);
    url.searchParams.set('oauth', status);
    return Response.redirect(url.toString(), 303);
  } catch {
    return new Response('APP_PUBLIC_URL configuration error.', { status: 500 });
  }
}

async function handleOAuthCallback(requestUrl: URL): Promise<Response> {
  const appAdmin = adminClient();
  const oauthError = requestUrl.searchParams.get('error');
  const code = requestUrl.searchParams.get('code');
  const state = requestUrl.searchParams.get('state');
  if (oauthError || !code || !state || state.length > 512) return appReturn('error');

  const stateHash = await sha256Hex(state);
  const now = new Date().toISOString();
  const { data: stateRow, error: stateError } = await appAdmin.from('oauth_states')
    .update({ used_at: now })
    .eq('state_hash', stateHash)
    .is('used_at', null)
    .gt('expires_at', now)
    .select('tg_id')
    .maybeSingle();
  if (stateError || !stateRow?.tg_id) return appReturn('error');

  try {
    const tokens = await exchangeAuthorizationCode(code);
    const access = await encryptToken(tokens.accessToken);
    const refresh = await encryptToken(tokens.refreshToken);
    const expiresAt = new Date(Date.now() + tokens.expiresIn * 1_000).toISOString();
    const { error } = await appAdmin.from('users').update({
      access_token_ciphertext: access.ciphertext,
      access_token_iv: access.iv,
      refresh_token_ciphertext: refresh.ciphertext,
      refresh_token_iv: refresh.iv,
      token_expires_at: expiresAt,
      token_updated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('tg_id', String(stateRow.tg_id));
    if (error) return appReturn('error');
    return appReturn('success');
  } catch (error) {
    console.error('OAuth callback failed:', error instanceof HttpError ? error.code : 'internal');
    return appReturn('error');
  }
}

async function getUserAccessToken(admin: ReturnType<typeof adminClient>, tgId: string): Promise<string | null> {
  const { data: user, error } = await admin.from('users')
    .select('access_token_ciphertext,access_token_iv,refresh_token_ciphertext,refresh_token_iv,token_expires_at')
    .eq('tg_id', tgId)
    .maybeSingle();
  if (error) throw new HttpError(500, 'OAUTH_USER_LOOKUP_FAILED', 'Не удалось прочитать EXBO-сессию.');
  if (!user?.access_token_ciphertext || !user.access_token_iv || !user.refresh_token_ciphertext || !user.refresh_token_iv) return null;

  const expiresAt = user.token_expires_at ? new Date(user.token_expires_at).getTime() : 0;
  if (expiresAt > Date.now() + 120_000) return await decryptToken(user.access_token_ciphertext, user.access_token_iv);

  const clientId = Deno.env.get('STALZONE_CLIENT_ID');
  const clientSecret = Deno.env.get('STALZONE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'EXBO OAuth credentials are not configured.');
  const refreshToken = await decryptToken(user.refresh_token_ciphertext, user.refresh_token_iv);
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: '',
  });
  let response: Response;
  try {
    response = await fetch(`${oauthBase()}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, 'OAUTH_REFRESH_FAILED', 'Не удалось обновить EXBO-токен.');
  }
  if (!response.ok) throw new HttpError(401, 'OAUTH_REAUTH_REQUIRED', 'EXBO-сессия истекла. Подключите аккаунт заново.');
  let result: Record<string, unknown>;
  try {
    result = await response.json() as Record<string, unknown>;
  } catch {
    throw new HttpError(502, 'OAUTH_INVALID_RESPONSE', 'EXBO OAuth вернул некорректный JSON при обновлении.');
  }
  if (typeof result.access_token !== 'string') throw new HttpError(502, 'OAUTH_INVALID_RESPONSE', 'EXBO OAuth не вернул обновлённый access_token.');
  const nextRefresh = typeof result.refresh_token === 'string' ? result.refresh_token : refreshToken;
  const expiresIn = boundedInteger(result.expires_in, 3_600, 60, 31_536_000);
  const accessEncrypted = await encryptToken(result.access_token);
  const refreshEncrypted = await encryptToken(nextRefresh);
  const { error: saveError } = await admin.from('users').update({
    access_token_ciphertext: accessEncrypted.ciphertext,
    access_token_iv: accessEncrypted.iv,
    refresh_token_ciphertext: refreshEncrypted.ciphertext,
    refresh_token_iv: refreshEncrypted.iv,
    token_expires_at: new Date(Date.now() + expiresIn * 1_000).toISOString(),
    token_updated_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('tg_id', tgId);
  if (saveError) throw new HttpError(500, 'OAUTH_TOKEN_SAVE_FAILED', 'Не удалось сохранить обновлённый EXBO-токен.');
  return result.access_token;
}

async function fetchClanMembers(admin: ReturnType<typeof adminClient>, tgId: string, region: Region, clanId: string): Promise<unknown> {
  const accessToken = await getUserAccessToken(admin, tgId);
  if (!accessToken) throw new HttpError(409, 'OAUTH_REQUIRED', 'Подключите аккаунт EXBO, чтобы запросить состав клана.');
  const base = (Deno.env.get('STALZONE_API_BASE_URL') ?? 'https://eapi.stalzone.com').replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new HttpError(500, 'STALZONE_CONFIG', 'STALZONE_API_BASE_URL must use HTTPS.');
  let response: Response;
  try {
    response = await fetch(`${base}/${region}/clan/${encodeURIComponent(clanId)}/members`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    throw new HttpError(502, 'CLAN_MEMBERS_UNAVAILABLE', error instanceof Error && error.name === 'TimeoutError' ? 'Запрос состава клана превысил 12 секунд.' : 'Не удалось связаться со Stalzone API.');
  }
  if (response.status === 401) throw new HttpError(403, 'CLAN_MEMBER_REQUIRED', 'API не предоставил состав: аккаунт EXBO должен иметь хотя бы одного персонажа в этом клане.');
  if (response.status === 404) throw new HttpError(404, 'CLAN_NOT_FOUND', 'Клан не найден в выбранном регионе.');
  if (response.status === 400) throw new HttpError(400, 'CLAN_REQUEST_INVALID', 'Stalzone API отклонил регион или ID клана.');
  if (response.status === 429) throw new HttpError(429, 'STALZONE_RATE_LIMIT', 'Stalzone API ограничил частоту запросов. Повторите позже.');
  if (!response.ok) throw new HttpError(502, 'CLAN_MEMBERS_ERROR', `Stalzone API вернул HTTP ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new HttpError(502, 'CLAN_MEMBERS_INVALID', 'Stalzone API вернул некорректный JSON состава.');
  }
}

async function fetchPersonalJson<T>(url: string, accessToken: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new HttpError(502, 'PERSONAL_API_UNAVAILABLE', 'Не удалось связаться с EXBO/Stalzone API.');
  }
  if (!response.ok) throw new HttpError(response.status === 401 ? 401 : 502, response.status === 401 ? 'OAUTH_REAUTH_REQUIRED' : 'PERSONAL_API_ERROR', `Личный API вернул HTTP ${response.status}.`);
  try {
    return await response.json() as T;
  } catch {
    throw new HttpError(502, 'PERSONAL_API_INVALID_RESPONSE', 'Личный API вернул некорректный JSON.');
  }
}

async function loadProfile(admin: ReturnType<typeof adminClient>, tgId: string, region: Region) {
  const accessToken = await getUserAccessToken(admin, tgId);
  if (!accessToken) return { connected: false };
  const base = (Deno.env.get('STALZONE_API_BASE_URL') ?? 'https://eapi.stalzone.com').replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new HttpError(500, 'STALZONE_CONFIG', 'STALZONE_API_BASE_URL must use HTTPS.');
  const [account, charactersPayload] = await Promise.all([
    fetchPersonalJson<Record<string, unknown>>(`${oauthBase()}/user`, accessToken),
    fetchPersonalJson<unknown>(`${base}/${region}/characters`, accessToken),
  ]);
  const characterRoot = charactersPayload && typeof charactersPayload === 'object'
    && 'characters' in (charactersPayload as Record<string, unknown>)
    ? (charactersPayload as Record<string, unknown>).characters
    : charactersPayload;
  const characters = Array.isArray(characterRoot)
    ? characterRoot.map((value) => {
      const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
      return { name: typeof row.username === 'string' ? row.username : typeof row.name === 'string' ? row.name : 'ПЕРСОНАЖ', uuid: typeof row.uuid === 'string' ? row.uuid : undefined };
    })
    : characterRoot && typeof characterRoot === 'object'
      ? Object.entries(characterRoot as Record<string, unknown>).map(([key, value]) => {
        const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
        return { name: typeof row.username === 'string' ? row.username : typeof row.name === 'string' ? row.name : key, uuid: typeof row.uuid === 'string' ? row.uuid : undefined };
      })
      : [];
  return { connected: true, profile: { account, characters } };
}

function validateAlertPrice(value: unknown): number {
  const price = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(price) || price <= 0) throw new HttpError(400, 'INVALID_TARGET_PRICE', 'Порог цены должен быть положительным целым числом.');
  return price;
}

async function handleAction(action: string, body: Record<string, unknown>, identity: VerifiedTelegramUser, admin: ReturnType<typeof adminClient>) {
  switch (action) {
    case 'catalog': {
      const region = validRegion(body.region);
      const result = await catalogForRegion(admin, region);
      return { data: result.data, meta: { cached: result.cached, stale: Boolean(result.stale) } };
    }
    case 'auction':
      return await handleAuction(body, admin, false);
    case 'history':
      return await handleAuction(body, admin, true);
    case 'emission': {
      const region = validRegion(body.region);
      const result = await cachedStalzoneJson<unknown>(admin, `${region}/emission`, `emission:${region}`, CACHE_EMISSION_SECONDS);
      return { data: result.data, meta: { cached: result.cached, stale: Boolean(result.stale) } };
    }
    case 'clans': {
      const region = validRegion(body.region);
      const limit = boundedInteger(body.limit, 50, 1, 200);
      const offset = boundedInteger(body.offset, 0, 0, 1_000_000);
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      const result = await cachedStalzoneJson<{ totalClans: number; data: unknown[] }>(
        admin, `${region}/clans?${params.toString()}`, `clans:${region}:${offset}:${limit}`, CACHE_CLANS_SECONDS,
      );
      return { data: result.data, meta: { cached: result.cached, stale: Boolean(result.stale) } };
    }
    case 'clan-info': {
      const region = validRegion(body.region);
      const clanId = validClanId(body.clanId);
      const result = await cachedStalzoneJson<unknown>(
        admin, `${region}/clan/${encodeURIComponent(clanId)}/info`, `clan-info:${region}:${clanId}`, CACHE_CLAN_INFO_SECONDS,
      );
      return { data: result.data, meta: { cached: result.cached, stale: Boolean(result.stale) } };
    }
    case 'clan-members': {
      const region = validRegion(body.region);
      const clanId = validClanId(body.clanId);
      return { data: await fetchClanMembers(admin, identity.id, region, clanId) };
    }
    case 'alerts-list': {
      const { data, error } = await admin.from('alerts')
        .select('id,tg_id,region,item_id,item_name,target_price,price_field,is_active,triggered_at,notified_at,created_at')
        .eq('tg_id', identity.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw new HttpError(500, 'ALERTS_LOAD_FAILED', 'Не удалось загрузить список алертов.');
      return { data: data ?? [] };
    }
    case 'alert-create': {
      const region = validRegion(body.region);
      const itemId = validItemId(body.itemId);
      const itemName = requireString(body.itemName, 'itemName', 160);
      const targetPrice = validateAlertPrice(body.targetPrice);
      const priceField = alertPriceField(body.priceField);
      const { count, error: countError } = await admin.from('alerts').select('id', { count: 'exact', head: true }).eq('tg_id', identity.id).eq('is_active', true);
      if (countError) throw new HttpError(500, 'ALERT_LIMIT_LOOKUP_FAILED', 'Не удалось проверить лимит алертов.');
      if ((count ?? 0) >= 50) throw new HttpError(409, 'ALERT_LIMIT', 'Достигнут лимит в 50 активных алертов. Удалите старый трекер перед созданием нового.');
      const { data: user, error: userError } = await admin.from('users').select('chat_id').eq('tg_id', identity.id).maybeSingle();
      if (userError) throw new HttpError(500, 'USER_LOOKUP_FAILED', 'Не удалось проверить Telegram-чат.');
      if (!user?.chat_id) throw new HttpError(409, 'BOT_START_REQUIRED', 'Откройте Telegram-бота и нажмите /start, чтобы включить push-уведомления.');
      const { data, error } = await admin.from('alerts').insert({
        tg_id: identity.id,
        region,
        item_id: itemId,
        item_name: itemName,
        target_price: targetPrice,
        price_field: priceField,
      }).select('id,tg_id,region,item_id,item_name,target_price,price_field,is_active,created_at').single();
      if (error || !data) throw new HttpError(500, 'ALERT_CREATE_FAILED', 'Не удалось создать ценовой алерт.');
      return { data };
    }
    case 'alert-delete': {
      const alertId = requireString(body.alertId, 'alertId', 64);
      if (!/^[0-9a-f-]{36}$/i.test(alertId)) throw new HttpError(400, 'INVALID_ALERT_ID', 'ID алерта некорректен.');
      const { data, error } = await admin.from('alerts').delete().eq('id', alertId).eq('tg_id', identity.id).select('id').maybeSingle();
      if (error) throw new HttpError(500, 'ALERT_DELETE_FAILED', 'Не удалось удалить алерт.');
      if (!data) throw new HttpError(404, 'ALERT_NOT_FOUND', 'Алерт не найден.');
      return { data: { deleted: true } };
    }
    case 'oauth-start':
      return { data: await startOAuth(identity, admin) };
    case 'profile': {
      const region = validRegion(body.region);
      return { data: await loadProfile(admin, identity.id, region) };
    }
    default:
      throw new HttpError(400, 'UNKNOWN_ACTION', 'Действие API не поддерживается.');
  }
}

Deno.serve(async (request) => {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.searchParams.get('action') === 'oauth-callback') {
    try {
      return await handleOAuthCallback(url);
    } catch (error) {
      console.error('OAuth callback error:', error instanceof HttpError ? error.code : 'internal');
      return appReturn('error');
    }
  }

  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') return optionsResponse(cors);
  if (!cors) return jsonResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not allowed.' }, 403);
  if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405, cors);

  try {
    const body = await readJson(request);
    if (typeof body.initData !== 'string') throw new HttpError(401, 'INVALID_INIT_DATA', 'Подписанные данные Telegram не переданы.');
    const identity = await validateInitData(body.initData);
    const admin = adminClient();
    await ensureTelegramUser(identity, admin);
    const action = requireString(body.action, 'action', 40);
    const result = await handleAction(action, body, identity, admin);
    return jsonResponse({ ok: true, ...result }, 200, cors);
  } catch (error) {
    return errorResponse(error, cors);
  }
});

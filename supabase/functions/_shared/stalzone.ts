import { HttpError } from './common.ts';

export type Region = 'RU' | 'EU' | 'NA' | 'SEA';

interface CacheRow {
  payload: unknown;
  expires_at: string;
}

export interface CachedResult<T> {
  data: T;
  cached: boolean;
  stale?: boolean;
}

function apiBase(): string {
  const value = (Deno.env.get('STALZONE_API_BASE_URL') ?? 'https://eapi.stalzone.com').replace(/\/+$/, '');
  if (!value.startsWith('https://')) throw new HttpError(500, 'STALZONE_CONFIG', 'STALZONE_API_BASE_URL must use HTTPS.');
  return value;
}

function appAuthHeaders(): HeadersInit {
  const accessToken = Deno.env.get('STALZONE_APP_ACCESS_TOKEN')?.trim();
  if (accessToken) {
    if (/[\r\n]/.test(accessToken)) {
      throw new HttpError(503, 'STALZONE_AUTH_CONFIG_INVALID', 'STALZONE_APP_ACCESS_TOKEN содержит перенос строки. Сохраните значение без пробелов и переносов.');
    }
    return { Authorization: `Bearer ${accessToken}` };
  }
  const clientId = Deno.env.get('STALZONE_CLIENT_ID')?.trim();
  const clientSecret = Deno.env.get('STALZONE_CLIENT_SECRET')?.trim();
  if (clientId && clientSecret) {
    if (/[\r\n]/.test(clientId) || /[\r\n]/.test(clientSecret)) {
      throw new HttpError(503, 'STALZONE_AUTH_CONFIG_INVALID', 'STALZONE_CLIENT_ID или STALZONE_CLIENT_SECRET содержит перенос строки. Сохраните значение без пробелов и переносов.');
    }
    return { 'Client-Id': clientId, 'Client-Secret': clientSecret };
  }
  throw new HttpError(503, 'STALZONE_AUTH_NOT_CONFIGURED', 'Настройте STALZONE_APP_ACCESS_TOKEN или пару STALZONE_CLIENT_ID / STALZONE_CLIENT_SECRET в Supabase Secrets.');
}

async function readCache(admin: ReturnType<typeof import('./common.ts').adminClient>, key: string): Promise<CacheRow | null> {
  const { data, error } = await admin.from('api_cache').select('payload,expires_at').eq('cache_key', key).maybeSingle();
  if (error || !data) return null;
  return data as CacheRow;
}

async function writeCache(admin: ReturnType<typeof import('./common.ts').adminClient>, key: string, payload: unknown, ttlSeconds: number): Promise<void> {
  const now = Date.now();
  const expiresAt = new Date(now + ttlSeconds * 1_000).toISOString();
  const { error } = await admin.from('api_cache').upsert({
    cache_key: key,
    payload,
    expires_at: expiresAt,
    updated_at: new Date(now).toISOString(),
  }, { onConflict: 'cache_key' });
  if (error) console.error('Cache write failed:', error.code ?? 'database_error');
}

async function fetchJson<T>(url: URL, headers: HeadersInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  } catch (error) {
    console.error('Stalzone upstream network failure:', {
      host: url.host,
      name: error instanceof Error ? error.name : 'unknown',
      message: error instanceof Error ? error.message : 'unknown',
    });
    throw new HttpError(502, 'STALZONE_UNAVAILABLE', error instanceof Error && error.name === 'TimeoutError' ? 'Stalzone API не ответил за 12 секунд.' : 'Не удалось связаться со Stalzone API.');
  }
  if (!response.ok) {
    const safeStatus = response.status === 429 ? 'STALZONE_RATE_LIMIT' : 'STALZONE_UPSTREAM_ERROR';
    const message = response.status === 429 ? 'Stalzone API ограничил частоту запросов. Повторите позже.' : `Stalzone API вернул HTTP ${response.status}.`;
    throw new HttpError(response.status === 429 ? 429 : 502, safeStatus, message);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new HttpError(502, 'STALZONE_INVALID_RESPONSE', 'Stalzone API вернул некорректный JSON.');
  }
}

export async function cachedStalzoneJson<T>(
  admin: ReturnType<typeof import('./common.ts').adminClient>,
  path: string,
  cacheKey: string,
  ttlSeconds: number,
  userAccessToken?: string,
): Promise<CachedResult<T>> {
  const cached = await readCache(admin, cacheKey);
  const now = Date.now();
  if (cached && new Date(cached.expires_at).getTime() > now) return { data: cached.payload as T, cached: true };

  const url = new URL(`${apiBase()}/${path.replace(/^\/+/, '')}`);
  let headers: HeadersInit;
  if (userAccessToken) headers = { Authorization: `Bearer ${userAccessToken}` };
  else headers = appAuthHeaders();

  try {
    const data = await fetchJson<T>(url, headers);
    await writeCache(admin, cacheKey, data, ttlSeconds);
    return { data, cached: false };
  } catch (error) {
    if (cached) return { data: cached.payload as T, cached: true, stale: true };
    throw error;
  }
}

export async function catalogForRegion(
  admin: ReturnType<typeof import('./common.ts').adminClient>,
  region: Region,
): Promise<CachedResult<unknown[]>> {
  const realm = region === 'RU' ? 'ru' : 'global';
  const cacheKey = `catalog:${realm}`;
  const cached = await readCache(admin, cacheKey);
  if (cached && new Date(cached.expires_at).getTime() > Date.now()) {
    return { data: cached.payload as unknown[], cached: true };
  }

  const sourceUrl = Deno.env.get('STALZONE_ITEMS_INDEX_URL');
  if (!sourceUrl) throw new HttpError(503, 'CATALOG_NOT_CONFIGURED', 'STALZONE_ITEMS_INDEX_URL должен указывать на опубликованный items-index.json.');
  let indexUrl: URL;
  try {
    indexUrl = new URL(sourceUrl);
  } catch {
    throw new HttpError(500, 'CATALOG_CONFIG', 'STALZONE_ITEMS_INDEX_URL должен быть корректным HTTPS URL.');
  }
  if (indexUrl.protocol !== 'https:') throw new HttpError(500, 'CATALOG_CONFIG', 'STALZONE_ITEMS_INDEX_URL должен использовать HTTPS.');

  try {
    const response = await fetch(indexUrl, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new HttpError(502, 'CATALOG_SOURCE_ERROR', `Источник справочника вернул HTTP ${response.status}.`);
    const index = await response.json() as { realms?: Record<string, unknown> };
    const records = index.realms?.[realm];
    if (!Array.isArray(records)) throw new HttpError(502, 'CATALOG_INVALID', `В справочнике отсутствует раздел ${realm}.`);
    await writeCache(admin, cacheKey, records, 86_400);
    return { data: records, cached: false };
  } catch (error) {
    if (cached) return { data: cached.payload as unknown[], cached: true, stale: true };
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, 'CATALOG_SOURCE_ERROR', 'Не удалось загрузить справочник предметов.');
  }
}

export async function appAuthHeadersForBot(): Promise<HeadersInit> {
  return appAuthHeaders();
}

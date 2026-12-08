import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export function adminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceRoleKey) throw new HttpError(500, 'SERVER_CONFIG', 'Supabase service credentials are not configured.');
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function corsHeaders(request: Request): HeadersInit | null {
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const allowed = new Set([...DEFAULT_ORIGINS, ...configured]);
  const origin = request.headers.get('origin');
  if (origin && !allowed.has(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-telegram-bot-api-secret-token, x-alert-worker-secret, x-keep-alive-secret',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

export function jsonResponse(body: Record<string, unknown>, status = 200, cors: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  });
}

export function optionsResponse(cors: HeadersInit | null): Response {
  return new Response(null, { status: cors ? 204 : 403, headers: cors ?? { 'Cache-Control': 'no-store' } });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > 32_768) throw new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', 'Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

export function errorResponse(error: unknown, cors: HeadersInit): Response {
  if (error instanceof HttpError) return jsonResponse({ ok: false, code: error.code, message: error.message }, error.status, cors);
  console.error('Unhandled Edge Function error:', error instanceof Error ? error.name : 'unknown');
  return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' }, 500, cors);
}

export function requireString(value: unknown, name: string, maxLength = 256): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new HttpError(400, 'INVALID_INPUT', `Поле ${name} заполнено некорректно.`);
  }
  return value.trim();
}

export function validRegion(value: unknown): 'RU' | 'EU' | 'NA' | 'SEA' {
  if (typeof value !== 'string' || !['RU', 'EU', 'NA', 'SEA'].includes(value.toUpperCase())) {
    throw new HttpError(400, 'INVALID_REGION', 'Регион должен быть RU, EU, NA или SEA.');
  }
  return value.toUpperCase() as 'RU' | 'EU' | 'NA' | 'SEA';
}

export function validItemId(value: unknown): string {
  const itemId = requireString(value, 'itemId', 32);
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(itemId)) throw new HttpError(400, 'INVALID_ITEM_ID', 'ID предмета должен содержать 3–32 латинских символа, цифры, _ или -.');
  return itemId;
}

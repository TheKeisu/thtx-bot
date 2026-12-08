import type { CatalogItem, Region } from '../types';

const FUNCTIONS_URL = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

interface EdgeEnvelope<T> {
  ok?: boolean;
  data?: T;
  message?: string;
  error?: string;
  code?: string;
  meta?: { cached?: boolean; stale?: boolean };
}

async function callEdge<T>(
  functionName: 'auth-tg' | 'stalzone-proxy',
  initData: string,
  payload: Record<string, unknown> = {},
): Promise<EdgeEnvelope<T>> {
  if (!FUNCTIONS_URL) {
    throw new ApiError('Не задан VITE_SUPABASE_FUNCTIONS_URL.', 'CONFIG_MISSING');
  }
  const response = await fetch(`${FUNCTIONS_URL}/${functionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, initData }),
  });
  const body = (await response.json().catch(() => null)) as EdgeEnvelope<T> | null;
  if (!response.ok || !body || body.ok === false) {
    throw new ApiError(
      body?.message ?? body?.error ?? `Ошибка сервера (${response.status}).`,
      body?.code ?? 'REQUEST_FAILED',
      response.status,
    );
  }
  return body;
}

export interface AuthResponse {
  user: {
    id: string;
    username: string | null;
    firstName: string;
    lastName: string | null;
    languageCode: string | null;
  };
  botStarted: boolean;
}

export async function authenticate(initData: string): Promise<AuthResponse> {
  const response = await callEdge<AuthResponse>('auth-tg', initData);
  if (!response.data) throw new ApiError('Сервер не вернул профиль Telegram.', 'EMPTY_RESPONSE');
  return response.data;
}

export async function proxy<T>(initData: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const response = await callEdge<T>('stalzone-proxy', initData, { action, ...payload });
  if (response.data === undefined) throw new ApiError('Сервер вернул пустой ответ.', 'EMPTY_RESPONSE');
  if (response.meta?.stale && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('stalzone-stale-cache', { detail: { action } }));
  }
  return response.data;
}

export function loadCatalog(initData: string, region: Region): Promise<CatalogItem[]> {
  return proxy<CatalogItem[]>(initData, 'catalog', { region });
}

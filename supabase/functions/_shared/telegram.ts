import { HttpError } from './common.ts';

export interface VerifiedTelegramUser {
  id: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  languageCode: string | null;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256(keyBytes: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, message));
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(left) || !/^[0-9a-f]{64}$/i.test(right)) return false;
  let difference = 0;
  const normalizedLeft = left.toLowerCase();
  const normalizedRight = right.toLowerCase();
  for (let index = 0; index < 64; index += 1) {
    difference |= normalizedLeft.charCodeAt(index) ^ normalizedRight.charCodeAt(index);
  }
  return difference === 0;
}

export async function validateInitData(initData: string): Promise<VerifiedTelegramUser> {
  const botToken = Deno.env.get('BOT_TOKEN');
  if (!botToken) throw new HttpError(500, 'SERVER_CONFIG', 'Telegram bot token is not configured.');
  if (!initData || initData.length > 8_192) throw new HttpError(401, 'INVALID_INIT_DATA', 'Telegram initData отсутствует или слишком длинный.');

  const params = new URLSearchParams(initData);
  const pairs = Array.from(params.entries());
  const counts = new Map<string, number>();
  for (const [key] of pairs) counts.set(key, (counts.get(key) ?? 0) + 1);
  if (Array.from(counts.values()).some((count) => count > 1)) throw new HttpError(401, 'INVALID_INIT_DATA', 'Telegram initData содержит повторяющиеся поля.');

  const receivedHash = params.get('hash');
  if (!receivedHash) throw new HttpError(401, 'INVALID_INIT_DATA', 'Подпись Telegram не найдена.');
  const dataCheckString = pairs
    .filter(([key]) => key !== 'hash')
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  // Telegram Web Apps HMAC: HMAC(key="WebAppData", message=bot_token), then HMAC(secret, data_check_string).
  const secretKey = await hmacSha256(new TextEncoder().encode('WebAppData'), new TextEncoder().encode(botToken));
  const calculatedHash = bytesToHex(await hmacSha256(secretKey, new TextEncoder().encode(dataCheckString)));
  if (!constantTimeHexEqual(calculatedHash, receivedHash)) throw new HttpError(401, 'INVALID_INIT_DATA', 'Подпись Telegram недействительна.');

  const authDate = Number(params.get('auth_date'));
  if (!Number.isSafeInteger(authDate) || authDate <= 0) throw new HttpError(401, 'INVALID_INIT_DATA', 'В initData отсутствует корректная дата авторизации.');
  const maxAgeRaw = Number(Deno.env.get('TG_INIT_DATA_MAX_AGE_SEC') ?? 86_400);
  const maxAge = Number.isSafeInteger(maxAgeRaw) && maxAgeRaw >= 60 ? Math.min(maxAgeRaw, 86_400) : 86_400;
  const now = Math.floor(Date.now() / 1_000);
  if (authDate > now + 60 || now - authDate > maxAge) throw new HttpError(401, 'INIT_DATA_EXPIRED', 'Данные Telegram устарели. Перезапустите Mini App.');

  let rawUser: unknown;
  try {
    rawUser = JSON.parse(params.get('user') ?? 'null');
  } catch {
    throw new HttpError(401, 'INVALID_INIT_DATA', 'Поле Telegram user содержит некорректный JSON.');
  }
  if (!rawUser || typeof rawUser !== 'object') throw new HttpError(401, 'INVALID_INIT_DATA', 'Данные пользователя Telegram не найдены.');
  const user = rawUser as Record<string, unknown>;
  const numericId = Number(user.id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) throw new HttpError(401, 'INVALID_INIT_DATA', 'Некорректный Telegram ID.');
  const stringOrNull = (value: unknown): string | null => typeof value === 'string' && value.length <= 128 ? value : null;

  return {
    id: String(numericId),
    username: stringOrNull(user.username),
    firstName: stringOrNull(user.first_name) ?? 'Игрок',
    lastName: stringOrNull(user.last_name),
    languageCode: stringOrNull(user.language_code),
  };
}

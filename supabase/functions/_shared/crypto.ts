import { HttpError } from './common.ts';

function fromBase64(value: string): Uint8Array {
  try {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    throw new HttpError(500, 'TOKEN_ENCRYPTION_CONFIG', 'TOKEN_ENCRYPTION_KEY must be valid base64.');
  }
}

function toBase64(value: Uint8Array): string {
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function encryptionKey(): Promise<CryptoKey> {
  const encoded = Deno.env.get('TOKEN_ENCRYPTION_KEY');
  if (!encoded) throw new HttpError(500, 'TOKEN_ENCRYPTION_CONFIG', 'TOKEN_ENCRYPTION_KEY is not configured.');
  const raw = fromBase64(encoded.trim());
  if (raw.byteLength !== 32) throw new HttpError(500, 'TOKEN_ENCRYPTION_CONFIG', 'TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptToken(value: string): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey();
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value));
  return { ciphertext: toBase64(new Uint8Array(encrypted)), iv: toBase64(iv) };
}

export async function decryptToken(ciphertext: string, iv: string): Promise<string> {
  const key = await encryptionKey();
  try {
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(ciphertext));
    return new TextDecoder().decode(clear);
  } catch {
    throw new HttpError(500, 'TOKEN_DECRYPTION_FAILED', 'Не удалось расшифровать OAuth-токен. Проверьте TOKEN_ENCRYPTION_KEY.');
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

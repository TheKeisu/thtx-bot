import { adminClient, HttpError, jsonResponse } from '../_shared/common.ts';

function equalSecret(expected: string, received: string | null): boolean {
  if (!received || expected.length !== received.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  const secret = Deno.env.get('KEEP_ALIVE_SECRET');
  if (!secret) return jsonResponse({ ok: false, code: 'KEEP_ALIVE_CONFIG', message: 'KEEP_ALIVE_SECRET is not configured.' }, 500);
  if (!equalSecret(secret, request.headers.get('x-keep-alive-secret'))) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: 'Keep-alive authorization failed.' }, 401);
  }

  try {
    const now = new Date().toISOString();
    const admin = adminClient();
    const { error } = await admin.from('api_cache').upsert({
      cache_key: 'system:keep-alive',
      payload: { last_ping_at: now, source: 'github-actions' },
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      updated_at: now,
    }, { onConflict: 'cache_key' });
    if (error) throw new HttpError(500, 'KEEP_ALIVE_WRITE_FAILED', 'Could not update the keep-alive record.');
    const cacheCutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const stateCutoff = new Date(Date.now() - 86_400_000).toISOString();
    const [cacheCleanup, stateCleanup] = await Promise.all([
      admin.from('api_cache').delete().lt('expires_at', cacheCutoff),
      admin.from('oauth_states').delete().lt('expires_at', stateCutoff),
    ]);
    if (cacheCleanup.error || stateCleanup.error) console.error('Keep-alive cleanup had a database error.');
    return jsonResponse({ ok: true, data: { recordedAt: now } });
  } catch (error) {
    if (error instanceof HttpError) return jsonResponse({ ok: false, code: error.code, message: error.message }, error.status);
    console.error('Keep-alive database write failed.');
    return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', message: 'Keep-alive request failed.' }, 500);
  }
});

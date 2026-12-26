import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supabaseDeps, allowedOrigins } from '../supabase/functions/_shared/supabase.ts';

const env = {
  SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}',
  SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', SITE_ORIGINS: 'https://syc.example, https://www.syc.example/',
};
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
type Call = { method: string; path: string; key: string | null; auth: string | null; body: any };

function fake(answers: Record<string, unknown | ((c: Call) => unknown)>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const call = { method: init.method ?? 'GET', path: url.replace(env.SUPABASE_URL, ''), key: h.get('apikey'), auth: h.get('authorization'), body };
    calls.push(call);
    const a = answers[`${call.method} ${call.path}`];
    if (a === undefined) return new Response('{"message":"no"}', { status: 400 });
    if (typeof a === 'number') return new Response('{}', { status: a });
    return Response.json(typeof a === 'function' ? a(call) : a);
  }) as typeof fetch;
  return { calls, deps: supabaseDeps({ env: (k) => (env as Record<string, string>)[k], sql: async () => [], fetch: fetcher }) };
}

test('allowed site addresses are read without spaces or a final slash', () => {
  assert.deepEqual(allowedOrigins(env.SITE_ORIGINS), ['https://syc.example', 'https://www.syc.example']);
  assert.deepEqual(allowedOrigins(undefined), []);
});
test('missing settings stop the start instead of running half-configured', () => {
  assert.throws(() => supabaseDeps({ env: () => undefined, sql: async () => [] }), /SUPABASE_URL/);
});
test('photos use the private bucket and the secret key', async () => {
  const { deps, calls } = fake({
    'POST /storage/v1/object/photos/a.jpg': {}, 'DELETE /storage/v1/object/photos': [],
    'POST /storage/v1/object/sign/photos': [{ path: 'a.jpg', signedURL: '/object/sign/photos/a.jpg?token=t', error: null }, { path: 'gone.jpg', signedURL: null, error: 'x' }],
  });
  await deps.storage.put('a.jpg', new Uint8Array([1]));
  await deps.storage.remove('a.jpg');
  assert.deepEqual(await deps.storage.links(['a.jpg', 'gone.jpg']), { 'a.jpg': 'https://demo.supabase.co/storage/v1/object/sign/photos/a.jpg?token=t' });
  assert.ok(calls.every((c) => c.key === 'sb_secret_x'));
  assert.deepEqual(calls[1]!.body, { prefixes: ['a.jpg'] });
  assert.ok(calls[2]!.body.expiresIn <= 3600);
  assert.deepEqual(await deps.storage.links([]), {});
  assert.equal(calls.length, 3, 'nothing is asked for when there are no photos');
});
test('a failed upload is an error, not a silent loss', async () => {
  await assert.rejects(fake({ 'POST /storage/v1/object/photos/a.jpg': 500 }).deps.storage.put('a.jpg', new Uint8Array([1])));
});
test('sign-in uses the public key; a wrong password gives null; a broken server gives an error', async () => {
  const ok = fake({ 'POST /auth/v1/token?grant_type=password': { access_token: 'T1' } });
  assert.deepEqual(await ok.deps.auth.login('a@b.c', 'pw'), { token: 'T1' });
  assert.equal(ok.calls[0]!.key, 'sb_publishable_x');
  assert.equal(await fake({ 'POST /auth/v1/token?grant_type=password': 400 }).deps.auth.login('a@b.c', 'no'), null);
  await assert.rejects(fake({ 'POST /auth/v1/token?grant_type=password': 503 }).deps.auth.login('a@b.c', 'pw'));
});
test('an existing code app is reused and its secret is never shown again', async () => {
  const { deps, calls } = fake({ 'GET /auth/v1/user': { id: 'u', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] } });
  assert.deepEqual(await deps.auth.startCode('T1'), { factorId: 'f1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.auth, 'Bearer T1');
});
test('the first time, an unfinished setup is cleared and a new secret is given', async () => {
  const { deps, calls } = fake({
    'GET /auth/v1/user': { id: 'u', factors: [{ id: 'old', factor_type: 'totp', status: 'unverified' }] },
    'DELETE /auth/v1/factors/old': {}, 'POST /auth/v1/factors': { id: 'new', totp: { secret: 'ABC' } },
  });
  assert.deepEqual(await deps.auth.startCode('T1'), { factorId: 'new', secret: 'ABC' });
  assert.ok(calls.some((c) => c.method === 'DELETE'));
});
test('a code is checked against a fresh challenge', async () => {
  const { deps } = fake({ 'POST /auth/v1/factors/f1/challenge': { id: 'c1' }, 'POST /auth/v1/factors/f1/verify': (c: Call) => (c.body.challenge_id === 'c1' && c.body.code === '123456' ? { access_token: 'T2' } : {}) });
  assert.equal(await deps.auth.verifyCode('T1', 'f1', '123456'), 'T2');
  assert.equal(await fake({ 'POST /auth/v1/factors/f1/challenge': { id: 'c1' }, 'POST /auth/v1/factors/f1/verify': 422 }).deps.auth.verifyCode('T1', 'f1', '000000'), null);
  assert.equal(await deps.auth.verifyCode('T1', '../user', '123456'), null, 'an odd factor id is refused');
});
test('two-step is believed only when Supabase accepts the session', async () => {
  const user = { 'GET /auth/v1/user': { id: 'u' } };
  assert.deepEqual(await fake(user).deps.auth.whoami(jwt({ aal: 'aal2' })), { id: 'u', twoStep: true });
  assert.deepEqual(await fake(user).deps.auth.whoami(jwt({ aal: 'aal1' })), { id: 'u', twoStep: false });
  assert.equal(await fake({ 'GET /auth/v1/user': 401 }).deps.auth.whoami(jwt({ aal: 'aal2' })), null);
});

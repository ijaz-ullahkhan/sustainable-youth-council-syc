// Problems found in the security review. Each test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup, form } from './setup.ts';
import { adult, minor, jpeg } from './helpers.ts';
import { normalisePhone, publicView } from '../supabase/functions/_shared/validate.ts';
import { supabaseDeps } from '../supabase/functions/_shared/supabase.ts';
import { checkLive } from '../src/config/site.ts';

test('someone registered as under 18 cannot become an adult without the organiser confirming it', async () => {
  const s = await setup();
  const { token } = (await s.register(minor)).json;
  await s.approve({ guardian_checked: true });
  await s.me(token, 'POST', form({ ...minor, adult: 'yes' }));
  const v = await s.first();
  assert.equal(v.was_minor, true);
  assert.match(v.former_guardian, /Ahmad Gul.*\+923001234567/);
  const refused = await s.approve();
  assert.deepEqual([refused.status, refused.json.error], [422, 'age']);
  await s.me(token, 'POST', form({ ...minor, adult: 'yes', area: 'Batkhela' }));
  assert.equal((await s.approve()).status, 422, 'a second edit does not clear the warning');
  assert.deepEqual((await s.call('GET', '/volunteers')).json.volunteers, []);
  await assert.rejects(s.db.query(`update volunteers set status = 'approved', code = 'X'`), 'the database refuses too');
  assert.equal((await s.approve({ age_checked: true })).status, 200);
  await s.me(token, 'POST', form(adult));
  assert.equal((await s.approve()).status, 200, 'a confirmed adult is not asked about again');
});
test('the volunteer is not shown the organiser notes about age', async () => {
  const s = await setup();
  const { token } = (await s.register(minor)).json;
  const r = await s.me(token, 'POST', form({ ...minor, adult: 'yes' }));
  assert.ok(!('was_minor' in r.json.profile) && !('former_guardian' in r.json.profile));
});
test('a photo that could not be removed is removed later', async () => {
  const s = await setup();
  const { token } = (await s.register(adult)).json;
  const remove = s.deps.storage.remove;
  s.deps.storage.remove = async () => { throw new Error('storage down'); };
  assert.equal((await s.me(token, 'POST', undefined, '/me/delete')).status, 200);
  assert.equal(s.photos.size, 1);
  s.deps.storage.remove = remove;
  await s.admin('GET', '/admin/volunteers');
  assert.equal(s.photos.size, 0);
});
test('two edits at once leave one photo', async () => {
  const s = await setup();
  const { token } = (await s.register(adult)).json;
  await Promise.all([s.me(token, 'POST', form(adult, jpeg(400, 400))), s.me(token, 'POST', form(adult, jpeg(300, 300)))]);
  assert.equal(s.photos.size, 1);
});
test('internet addresses cannot be guessed from what is stored', async () => {
  const s = await setup('39.40.41.42');
  await s.register(adult);
  const { rows } = await s.db.query<{ key: string }>('select key from rate_limits');
  assert.equal(rows.length, 1);
  assert.ok(!rows[0]!.key.includes(createHash('sha256').update('39.40.41.42').digest('hex')));
});
test('a minor’s surname stays private however the name is joined', () => {
  const row = { ...minor, adult: false, role: '', code: 'SYC-26-0001', photo_path: null, guardian_photo_ok: false } as any;
  for (const name of ['Ali Khan', 'Ali.Khan', 'Ali-Khan', 'Ali_Khan', 'Ali,Khan', '.Ali Khan', 'Ali\u00a0Khan']) assert.equal(publicView({ ...row, name }).name, 'Ali', name);
  for (const name of ['علی خان', 'علی۔خان', 'علی\u200cخان']) assert.equal(publicView({ ...row, name }).name, 'علی', name);
  assert.equal(publicView({ ...row, name: '123' }).name, 'SYC-26-0001');
});
test('the organiser sees the exact name that will be public', async () => {
  const s = await setup();
  await s.register({ ...minor, name: 'BilalAhmad Gul' });
  assert.equal((await s.first()).public_name, 'BilalAhmad');
});
test('more ways of writing a Pakistani mobile number are accepted', () => {
  for (const n of ['+92 0335 5101217', '+92 (0)335 5101217', '3355101217', '0335–5101217', '0335‑5101217', '0335/5101217', '0335−5101217'])
    assert.equal(normalisePhone(n), '+923355101217', n);
  for (const n of ['335510121', '00335 5101217', '+966 501234567', '042 35101217']) assert.equal(normalisePhone(n), null, n);
});
test('the live settings must be complete', () => {
  const env: Record<string, string> = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'b', SUPABASE_PUBLISHABLE_KEYS: '{}', SUPABASE_SECRET_KEYS: '{}' };
  assert.throws(() => supabaseDeps({ env: (k) => env[k], sql: async () => [] }), /SITE_ORIGINS/);
  env.SITE_ORIGINS = 'https://syc.example';
  assert.ok(supabaseDeps({ env: (k) => env[k], sql: async () => [] }), 'an empty new key list falls back to the older key');
});
test('the live build needs both real addresses', () => {
  assert.equal(checkLive({ site: '', api: '' }).length, 2);
  assert.equal(checkLive({ site: 'http://syc.example', api: 'https://x.supabase.co' }).length, 2);
  assert.deepEqual(checkLive({ site: 'https://syc.example', api: 'https://x.supabase.co/functions/v1/api' }), []);
});

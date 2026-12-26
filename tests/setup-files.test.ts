import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { setupFiles } from '../server/setup-files.ts';
import { apiAddress } from '../src/config/site.ts';
import { allowedOrigins, startOrExplain } from '../supabase/functions/_shared/supabase.ts';

const saved = (f: string) => readFileSync(new URL(`../setup/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the files to paste into Supabase match the code (if not: npm run setup-files)', async () => {
  for (const [name, text] of Object.entries(await setupFiles())) assert.equal(saved(name), text, name);
});
test('the pasted server code stands alone', () => {
  const imports = [...saved('2-server.ts').matchAll(/^import .* from ["'](.+)["'];?$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['npm:postgres@3.4.7']);
});
test('the organiser is added by email, and a wrong email adds nobody', async () => {
  const db = new PGlite();
  await db.exec(`create schema auth; create table auth.users (id uuid primary key, email text);
    create table admins (user_id uuid primary key, name text not null default '');
    insert into auth.users values ('00000000-0000-4000-8000-000000000001', 'ijaz@example.test');`);
  const sql = saved('3-organiser.sql');
  assert.equal((await db.query(sql)).rows.length, 0);
  assert.equal((await db.query(sql.replace('PUT-EMAIL-HERE', ' Ijaz@Example.test '))).rows.length, 1);
  assert.equal((await db.query('select * from admins')).rows.length, 1);
  await db.close();
});
test('the database address may be the plain project address; anything else stops the build', () => {
  const full = 'https://abcdefgh.supabase.co/functions/v1/api';
  for (const v of ['https://abcdefgh.supabase.co', ' https://abcdefgh.supabase.co/ ', 'abcdefgh.supabase.co', full, full + '/', 'https://abcdefgh.supabase.co/rest/v1/']) assert.equal(apiAddress(v), full, v);
  for (const v of ['https://supabase.com/dashboard/project/zyxwvuts', 'zyxwvuts', 'sb_secret_x']) assert.throws(() => apiAddress(v), (e: Error) => /PUBLIC_API_URL/.test(e.message) && !e.message.includes(v));
});
test('the website address works however it is pasted', () => {
  assert.deepEqual(allowedOrigins('syc.vercel.app, https://syc.vercel.app/ur/'), ['https://syc.vercel.app', 'https://syc.vercel.app']);
});
test('a missing setting is named; other start problems stay private', async () => {
  const run = async (message: string) => (await startOrExplain(() => { throw new Error(message); })(new Request('http://x'))).json();
  assert.deepEqual(await run('SITE_ORIGINS is not set'), { error: 'setup', message: 'SITE_ORIGINS is not set' });
  assert.deepEqual(await run('bad JSON near sb_secret_x'), { error: 'setup' });
});

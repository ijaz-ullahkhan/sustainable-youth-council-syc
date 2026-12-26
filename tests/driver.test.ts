// The API against the same database driver as the live site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createApi } from '../supabase/functions/_shared/api.ts';
import { postgresSql } from '../supabase/functions/_shared/supabase.ts';
import { form } from './setup.ts';
import { minor, jpeg } from './helpers.ts';

test('register, approve, assign, list, edit and export through postgres.js', async () => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated;');
  await db.exec(await readFile(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8'));
  const admin = '00000000-0000-4000-8000-000000000001';
  await db.query('insert into admins (user_id, name) values ($1, $2)', [admin, 'A']);
  const server = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1' });
  await server.start();
  const client = postgres(`postgres://postgres:postgres@${server.getServerConn()}/postgres`, { max: 1, prepare: false, ssl: false });
  try {
    const api = createApi({
      sql: postgresSql(client), now: () => new Date('2026-12-25T10:00:00Z'), allowedOrigins: [], clientIp: () => 'x', hashKey: 'k',
      storage: { put: async () => {}, remove: async () => {}, links: async (p) => Object.fromEntries(p.map((x) => [x, `/p/${x}`])) },
      auth: { login: async () => null, startCode: async () => ({ factorId: 'f' }), verifyCode: async () => null, whoami: async () => ({ id: admin, twoStep: true }) },
    });
    const call = async (method: string, path: string, body?: any, headers: Record<string, string> = {}) => {
      const r = await api(new Request(`http://x/api${path}`, { method, headers: { authorization: 'Bearer t', ...headers }, body: body instanceof FormData || !body ? body : JSON.stringify(body) }));
      return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() as any : await r.text() };
    };
    const made = await call('POST', '/volunteers', form(minor, jpeg()));
    assert.equal(made.status, 201);
    const waiting = await call('GET', '/admin/volunteers?status=pending&page=0');
    const v = waiting.data.volunteers[0];
    assert.equal(waiting.data.counts.pending, 1, 'counts are numbers');
    assert.equal(typeof v.version, 'number');
    assert.equal((await call('POST', `/admin/volunteers/${v.id}`, { action: 'approve', version: v.version, guardian_checked: false })).status, 422);
    assert.equal((await call('POST', `/admin/volunteers/${v.id}`, { action: 'approve', version: v.version, guardian_checked: true })).status, 200);
    assert.equal((await call('POST', `/admin/volunteers/${v.id}`, { action: 'assign', role: 'Food', task: '' })).status, 200);
    const list = await call('GET', '/volunteers?page=0');
    assert.equal(list.data.volunteers[0].code, 'SYC-26-0001');
    assert.equal((await call('POST', '/me', form({ ...minor, area: 'Batkhela' }), { 'x-profile-token': made.data.token })).status, 200);
    assert.equal((await call('POST', '/suggestions', { message: 'Hi' })).status, 201);
    assert.equal((await call('GET', '/admin/suggestions?status=new&page=0')).data.suggestions.length, 1);
    assert.match((await call('GET', '/admin/export')).data, /Batkhela/);
    assert.equal((await call('POST', '/me/delete', undefined, { 'x-profile-token': made.data.token })).status, 200);
  } finally {
    await client.end({ timeout: 2 });
    await server.stop();
    await db.close();
  }
});

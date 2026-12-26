import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createApi, type Deps } from '../supabase/functions/_shared/api.ts';
import { jpeg } from './helpers.ts';

const migration = await readFile(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8');

export const ADMIN = '00000000-0000-4000-8000-000000000001';
const STRANGER = '00000000-0000-4000-8000-000000000002';

// One database for the whole file, emptied before each test. Starting a new one each time took a second per test.
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
await db.exec(migration);

export async function setup(ip = '10.0.0.1') {
  await db.exec('reset role; truncate volunteers, suggestions, admins, rate_limits, photo_trash; alter sequence volunteer_number restart;');
  await db.query('insert into admins (user_id, name) values ($1, $2)', [ADMIN, 'Test']);
  const photos = new Map<string, Uint8Array>();
  const clock = { now: new Date('2026-12-25T10:00:00Z') };
  const users: Record<string, string> = { 'admin@example.test': ADMIN, 'stranger@example.test': STRANGER };
  const deps: Deps = {
    sql: async (text, params) => (await db.query(text, params)).rows as never,
    storage: {
      put: async (path, bytes) => { photos.set(path, bytes); },
      remove: async (path) => { photos.delete(path); },
      links: async (paths) => Object.fromEntries(paths.map((p) => [p, `https://photos.test/${p}?signed`])),
    },
    auth: {
      login: async (email, password) => (password === 'right' && users[email] ? { token: `one:${users[email]}` } : null),
      startCode: async () => ({ factorId: 'f1' }),
      verifyCode: async (token, _f, code) => (code === '123456' ? token.replace('one:', 'two:') : null),
      whoami: async (token) => {
        const m = /^(one|two):(.+)$/.exec(token);
        return m ? { id: m[2]!, twoStep: m[1] === 'two' } : null;
      },
    },
    now: () => clock.now,
    allowedOrigins: ['https://syc.test'],
    clientIp: () => ip, hashKey: 'test-key',
  };
  const api = createApi(deps);
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const isForm = body instanceof FormData;
    const res = await api(new Request(`https://api.test/api${path}`, {
      method, headers: { ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    }));
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  const admin = (method: string, path: string, body?: unknown) => call(method, path, body, { authorization: `Bearer two:${ADMIN}` });
  const register = (fields: Record<string, string>, photo: Uint8Array | null = jpeg()) => call('POST', '/volunteers', form(fields, photo));
  const me = (token: string, method = 'GET', body?: FormData, path = '/me') => call(method, path, body, { 'x-profile-token': token });
  const first = async (status = 'pending') => (await admin('GET', `/admin/volunteers?status=${status}`)).json.volunteers[0];
  const approve = async (extra: object = {}) => { const v = await first(); return admin('POST', `/admin/volunteers/${v.id}`, { action: 'approve', version: v.version, ...extra }); };
  return { db, photos, clock, deps, call, admin, register, me, first, approve };
}

export function form(fields: Record<string, string>, photo: Uint8Array | null = null) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (photo) f.set('photo', new File([photo as BlobPart], 'me.jpg', { type: 'image/jpeg' }));
  return f;
}

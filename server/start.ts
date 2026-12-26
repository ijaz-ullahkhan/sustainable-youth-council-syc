// Runs the finished site and the real API on this computer. For development and tests only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createApi, type Deps } from '../supabase/functions/_shared/api.ts';
import { securityHeaders } from '../security-headers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
};
export interface LocalAdmin { email: string; password: string; code: string }

export async function startServer(options: { port?: number; dataDir?: string; admin: LocalAdmin }) {
  const db = options.dataDir ? new PGlite(options.dataDir) : new PGlite();
  const ready = (await db.query<{ t: string | null }>(`select to_regclass('public.volunteers') as t`)).rows[0]!.t;
  const adminId = '00000000-0000-4000-8000-000000000001';
  if (!ready) {
    await db.exec('create role anon; create role authenticated;');
    await db.exec(await readFile(join(root, 'supabase/migrations/0001_init.sql'), 'utf8'));
    // Photos sit in the database here. The live site uses private file storage instead.
    await db.exec('create table local_photos (path text primary key, data bytea not null)');
    await db.query('insert into admins (user_id, name) values ($1, $2)', [adminId, 'Local organiser']);
  }
  const sessions = new Map<string, boolean>();
  const links = new Map<string, string>();
  const session = (twoStep: boolean) => { const id = randomUUID(); sessions.set(id, twoStep); return id; };

  const deps: Deps = {
    sql: async (text, params) => (await db.query(text, params)).rows as never,
    storage: {
      put: async (path, data) => { await db.query('insert into local_photos values ($1, $2)', [path, data]); },
      remove: async (path) => { await db.query('delete from local_photos where path = $1', [path]); },
      links: async (paths) => Object.fromEntries(paths.map((p) => { const k = randomUUID(); links.set(k, p); return [p, `/local-photo/${k}`]; })),
    },
    auth: {
      login: async (email, password) => (email === options.admin.email && password === options.admin.password ? { token: session(false) } : null),
      startCode: async () => ({ factorId: 'local' }),
      verifyCode: async (token, _f, code) => (sessions.has(token) && code === options.admin.code ? session(true) : null),
      whoami: async (token) => (sessions.has(token) ? { id: adminId, twoStep: sessions.get(token)! } : null),
    },
    now: () => new Date(), allowedOrigins: [], clientIp: () => 'local', hashKey: randomUUID(),
  };
  const api = createApi(deps);
  const headers = securityHeaders('/api');

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const r = await api(new Request(url, {
          method: req.method, headers: req.headers as Record<string, string>,
          body: ['GET', 'HEAD'].includes(req.method!) ? undefined : Buffer.concat(chunks),
        }));
        res.writeHead(r.status, Object.fromEntries(r.headers));
        return void res.end(Buffer.from(await r.arrayBuffer()));
      }
      if (url.pathname.startsWith('/local-photo/')) {
        const [p] = (await db.query<{ data: Uint8Array }>('select data from local_photos where path = $1', [links.get(url.pathname.slice(13)) ?? ''])).rows;
        res.writeHead(p ? 200 : 404, { 'content-type': 'image/jpeg' });
        return void res.end(p?.data);
      }
      const dist = join(root, process.env.OUT_DIR || 'dist');
      let file = normalize(join(dist, decodeURIComponent(url.pathname)));
      if (!file.startsWith(dist)) { res.writeHead(400); return void res.end(); }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      const found = existsSync(file);
      if (!found) file = join(dist, '404.html');
      res.writeHead(found ? 200 : 404, { ...headers, 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      res.end(await readFile(file));
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  await new Promise<void>((done) => server.listen(options.port ?? 0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  return { url: `http://localhost:${port}`, db, api, close: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await db.close(); } };
}

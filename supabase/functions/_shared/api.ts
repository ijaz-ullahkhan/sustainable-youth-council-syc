// The whole API. It uses only standard web features, so the same file runs on this computer and on Supabase.
import {
  parseVolunteer, parseSuggestion, checkJpeg, csvCell, publicView, cleanLine, MAX_PHOTO_BYTES,
  type VolunteerRow, type VolunteerInput,
} from './validate.ts';

type Row = Record<string, unknown>;
export interface Deps {
  sql: <T = Row>(text: string, params?: unknown[]) => Promise<T[]>;
  storage: {
    put(path: string, jpeg: Uint8Array): Promise<void>;
    remove(path: string): Promise<void>;
    /** Short-lived private links, keyed by path. */
    links(paths: string[]): Promise<Record<string, string>>;
  };
  auth: {
    login(email: string, password: string): Promise<{ token: string } | null>;
    /** Prepares the second step. `secret` is returned only the first time, to set up the code app. */
    startCode(token: string): Promise<{ factorId: string; secret?: string }>;
    verifyCode(token: string, factorId: string, code: string): Promise<string | null>;
    whoami(token: string): Promise<{ id: string; twoStep: boolean } | null>;
  };
  now(): Date;
  allowedOrigins: string[];
  clientIp(req: Request): string;
  /** Secret used to scramble internet addresses. */
  hashKey: string;
}

const PER_HOUR = { register: 100, edit: 40, suggest: 30, login: 10, code: 10 };
const PAGE = 24;
const ADMIN_PAGE = 50;
const MAX_BODY = MAX_PHOTO_BYTES + 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EDITABLE = [
  'name', 'phone', 'area', 'occupation', 'school', 'class_name', 'skills', 'adult',
  'guardian_name', 'guardian_phone', 'guardian_ok', 'guardian_photo_ok', 'show_public',
] as const satisfies readonly (keyof VolunteerInput)[];
/** If any of these change, the organiser must speak to the guardian again. */
const GUARDIAN_MATTERS = ['adult', 'guardian_name', 'guardian_phone', 'guardian_photo_ok', 'show_public'] as const;

type FullRow = VolunteerRow & { token_hash: string; version: number };

class Refuse extends Error {
  status: number;
  body: Row;
  constructor(status: number, error: string, extra: Row = {}) {
    super(error);
    this.status = status;
    this.body = { error, ...extra };
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

async function sha256(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Like sha256, but nobody can guess the input without the key. */
async function keyedHash(secret: string, s: string) {
  const e = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', e.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, e.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads the body but stops as soon as it is too big. */
async function readBody(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) { await reader.cancel(); throw new Refuse(413, 'too_big'); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}
async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const v = JSON.parse(new TextDecoder().decode(await readBody(req)));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch (e) {
    if (e instanceof Refuse) throw e;
  }
  throw new Refuse(400, 'bad_request');
}
async function readForm(req: Request) {
  const body = await readBody(req);
  let form: FormData;
  try {
    form = await new Response(body, { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData();
  } catch {
    throw new Refuse(400, 'bad_request');
  }
  const fields: Record<string, string> = {};
  let photo: Uint8Array | null = null;
  for (const [key, value] of form) {
    if (typeof value === 'string') fields[key] = value;
    else if (key === 'photo' && value.size > 0) photo = new Uint8Array(await value.arrayBuffer());
  }
  return { fields, photo };
}
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, text(v)]));

export function createApi(deps: Deps) {
  const { sql, storage, auth } = deps;

  async function limit(action: keyof typeof PER_HOUR, who: string) {
    const now = deps.now().toISOString();
    const [r] = await sql<{ hits: number }>(
      `insert into rate_limits as r (key, window_start, hits) values ($1, $2, 1)
       on conflict (key) do update set
         hits = case when r.window_start <= $2::timestamptz - interval '1 hour' then 1 else r.hits + 1 end,
         window_start = case when r.window_start <= $2::timestamptz - interval '1 hour' then $2::timestamptz else r.window_start end
       returning hits`,
      [`${action}:${await keyedHash(deps.hashKey, who)}`, now],
    );
    if (r!.hits === 1) await sql(`delete from rate_limits where window_start < $1::timestamptz - interval '1 day'`, [now]);
    if (r!.hits > PER_HOUR[action]) throw new Refuse(429, 'too_many');
  }

  async function requireAdmin(req: Request) {
    const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
    const user = token ? await auth.whoami(token) : null;
    if (!user?.twoStep) throw new Refuse(401, 'sign_in');
    if (!(await isAdmin(user.id))) throw new Refuse(403, 'not_allowed');
  }
  const isAdmin = async (id: string) => (await sql('select 1 from admins where user_id = $1', [id])).length === 1;

  async function byToken(req: Request): Promise<FullRow> {
    const token = req.headers.get('x-profile-token') ?? '';
    const [row] = token ? await sql<FullRow>('select * from volunteers where token_hash = $1', [await sha256(token)]) : [];
    if (!row) throw new Refuse(404, 'not_found');
    return row;
  }

  async function savePhoto(photo: Uint8Array) {
    const path = `${crypto.randomUUID()}.jpg`;
    await storage.put(path, photo);
    return path;
  }
  /** Removes photos nobody uses. If storage is down they stay listed and are tried again on a later visit. */
  async function emptyTrash() {
    for (const { path } of await sql<{ path: string }>('select path from photo_trash order by added_at limit 20')) {
      try { await storage.remove(path); } catch (e) { console.error(e); return; }
      await sql('delete from photo_trash where path = $1', [path]);
    }
  }
  const linkFor = async (path: string | null) => (path ? (await storage.links([path]))[path] ?? null : null);

  /** What a volunteer sees about themselves. */
  async function ownView(r: FullRow) {
    const { id: _id, token_hash: _t, version: _v, guardian_checked: _g, was_minor: _w, former_guardian: _f, photo_path, created_at: _c, updated_at: _u, ...rest } = r;
    return { ...rest, photo: await linkFor(photo_path) };
  }
  async function adminView(rows: FullRow[]) {
    const links = await storage.links(rows.flatMap((r) => (r.photo_path ? [r.photo_path] : [])));
    return rows.map(({ token_hash: _t, photo_path, ...rest }) => ({ ...rest, public_name: publicView({ ...rest, photo_path }).name, photo: photo_path ? links[photo_path] ?? null : null }));
  }

  /** Shared checks for registering and editing. */
  async function readVolunteer(req: Request, photoRequired: boolean) {
    const { fields, photo } = await readForm(req);
    if (fields.website) throw new Refuse(422, 'spam');
    const parsed = parseVolunteer(fields);
    const errors: Record<string, string> = parsed.ok ? {} : { ...parsed.errors };
    if (photo ? !checkJpeg(photo) : photoRequired) errors.photo = 'photo';
    if (!parsed.ok || Object.keys(errors).length) throw new Refuse(422, 'invalid', { fields: errors });
    return { value: parsed.value, photo };
  }

  const routes: Record<string, (req: Request, url: URL, id: string) => Promise<Response>> = {
    'POST /volunteers': async (req) => {
      const { value, photo } = await readVolunteer(req, true);
      await limit('register', deps.clientIp(req));
      const token = newToken();
      const path = await savePhoto(photo!);
      const columns = [...EDITABLE, 'photo_path', 'token_hash', 'created_at', 'updated_at'];
      const now = deps.now().toISOString();
      try {
        await sql(
          `insert into volunteers (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
          [...EDITABLE.map((k) => value[k]), path, await sha256(token), now, now],
        );
      } catch (e) {
        await storage.remove(path);
        throw e;
      }
      return json({ token }, 201);
    },

    'GET /volunteers': async (_req, url) => {
      const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('page')) || 0), 0), 10_000);
      const rows = await sql<FullRow>(
        `select * from volunteers where status = 'approved' and show_public
         order by team desc, length(code), code limit $1 offset $2`, [PAGE + 1, page * PAGE],
      );
      const shown = rows.slice(0, PAGE).map(publicView);
      const links = await storage.links(shown.flatMap((v) => (v.photo ? [v.photo] : [])));
      return json(
        { volunteers: shown.map((v) => ({ ...v, photo: v.photo ? links[v.photo] ?? null : null })), more: rows.length > PAGE },
        200, { 'cache-control': 'public, max-age=60' },
      );
    },

    'GET /me': async (req) => json({ profile: await ownView(await byToken(req)) }),

    'POST /me': async (req) => {
      const row = await byToken(req);
      if (row.status === 'inactive') throw new Refuse(403, 'inactive');
      const { value, photo } = await readVolunteer(req, !row.photo_path);
      await limit('edit', row.id);
      const path = photo ? await savePhoto(photo) : row.photo_path;
      const guardianStillFine = row.guardian_checked && GUARDIAN_MATTERS.every((k) => row[k] === value[k]);
      const columns = [...EDITABLE, 'photo_path', 'guardian_checked', 'updated_at'];
      const [saved] = await sql<FullRow>(
        `update volunteers set ${columns.map((c, i) => `${c} = $${i + 2}`).join(', ')}, status = 'pending', version = version + 1,
           was_minor = was_minor or not adult,
           former_guardian = case when adult then former_guardian else guardian_name || ', ' || guardian_phone end
         where id = $1 and status <> 'inactive' returning *`,
        [row.id, ...EDITABLE.map((k) => value[k]), path, guardianStillFine, deps.now().toISOString()],
      );
      if (!saved) {
        if (photo && path) await storage.remove(path);
        throw new Refuse(403, 'inactive');
      }
      await emptyTrash();
      return json({ profile: await ownView(saved) });
    },

    'POST /me/delete': async (req) => {
      const row = await byToken(req);
      await sql('delete from volunteers where id = $1', [row.id]);
      await emptyTrash();
      return json({ ok: true });
    },

    'POST /suggestions': async (req) => {
      const body = strings(await readJson(req));
      if (body.website) throw new Refuse(422, 'spam');
      const parsed = parseSuggestion(body);
      if (!parsed.ok) throw new Refuse(422, 'invalid', { fields: parsed.errors });
      await limit('suggest', deps.clientIp(req));
      const { message, topic, name, phone } = parsed.value;
      await sql('insert into suggestions (message, topic, name, phone, created_at) values ($1, $2, $3, $4, $5)',
        [message, topic, name, phone, deps.now().toISOString()]);
      return json({ ok: true }, 201);
    },

    'POST /admin/login': async (req) => {
      const body = await readJson(req);
      await limit('login', deps.clientIp(req));
      const session = await auth.login(text(body.email), text(body.password));
      const user = session && (await auth.whoami(session.token));
      // The same answer for a wrong password and for someone who is not an organiser.
      if (!session || !user || !(await isAdmin(user.id))) throw new Refuse(401, 'wrong');
      return json({ token: session.token, ...(await auth.startCode(session.token)) });
    },

    'POST /admin/mfa': async (req) => {
      const body = await readJson(req);
      const user = await auth.whoami(text(body.token));
      if (!user) throw new Refuse(401, 'sign_in');
      await limit('code', user.id);
      const token = await auth.verifyCode(text(body.token), text(body.factorId), text(body.code));
      if (!token) throw new Refuse(401, 'wrong');
      return json({ token });
    },

    'GET /admin/volunteers': async (req, url) => {
      await requireAdmin(req);
      await emptyTrash();
      const status = url.searchParams.get('status') ?? '';
      const q = cleanLine(url.searchParams.get('q') ?? '').slice(0, 80);
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      const digits = q.replace(/\D/g, '').replace(/^(0092|92|0)/, '');
      const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('page')) || 0), 0), 10_000);
      const rows = await sql<FullRow>(
        `select * from volunteers
         where ($1 = '' or status = $1)
           and ($2 = '' or name ilike $3 or area ilike $3 or school ilike $3 or role ilike $3 or code ilike $3
                or (length($4) >= 4 and phone like '%' || $4 || '%'))
         order by created_at desc, id limit $5 offset $6`,
        [status, q, like, digits, ADMIN_PAGE + 1, page * ADMIN_PAGE],
      );
      const counts = await sql<{ status: string; n: number }>('select status, count(*)::int as n from volunteers group by status');
      return json({
        volunteers: await adminView(rows.slice(0, ADMIN_PAGE)), more: rows.length > ADMIN_PAGE,
        counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      });
    },

    'POST /admin/volunteers/:id': async (req, _url, id) => {
      await requireAdmin(req);
      const body = await readJson(req);
      const [row] = await sql<FullRow>('select * from volunteers where id = $1', [id]);
      if (!row) throw new Refuse(404, 'not_found');
      const now = deps.now().toISOString();
      const done = async (rows: FullRow[]) => {
        if (!rows[0]) throw new Refuse(409, 'changed');
        return json({ volunteer: (await adminView(rows))[0] });
      };
      switch (body.action) {
        case 'approve': {
          const checked = row.guardian_checked || body.guardian_checked === true;
          if (!row.adult && !checked) throw new Refuse(422, 'guardian');
          if (row.adult && row.was_minor && body.age_checked !== true) throw new Refuse(422, 'age');
          // The version check means only what the organiser actually saw can be approved.
          return done(await sql<FullRow>(
            `update volunteers set status = 'approved', guardian_checked = $3, was_minor = false, former_guardian = '', updated_at = $4, version = version + 1,
               code = coalesce(code, (select 'SYC-' || to_char($4::timestamptz at time zone 'Asia/Karachi', 'YY') || '-' ||
                 lpad(n::text, greatest(4, length(n::text)), '0') from (select nextval('volunteer_number') as n) as s))
             where id = $1 and version = $2 returning *`,
            [id, Number(body.version) || 0, !row.adult && checked, now],
          ));
        }
        case 'decline':
        case 'deactivate':
          return done(await sql<FullRow>(
            'update volunteers set status = $2, updated_at = $3, version = version + 1 where id = $1 returning *',
            [id, body.action === 'decline' ? 'declined' : 'inactive', now],
          ));
        case 'assign': {
          const role = cleanLine(text(body.role)), task = cleanLine(text(body.task));
          if ([...role].length > 80 || [...task].length > 300) throw new Refuse(422, 'invalid', { fields: { role: 'long' } });
          return done(await sql<FullRow>(
            'update volunteers set role = $2, task = $3, updated_at = $4, team = $5 where id = $1 returning *', [id, role, task, now, body.team === true],
          ));
        }
        case 'newlink': {
          const token = newToken();
          await sql('update volunteers set token_hash = $2 where id = $1', [id, await sha256(token)]);
          return json({ token });
        }
        case 'delete':
          await sql('delete from volunteers where id = $1', [id]);
          await emptyTrash();
          return json({ ok: true });
        default:
          throw new Refuse(422, 'invalid');
      }
    },

    'GET /admin/suggestions': async (req, url) => {
      await requireAdmin(req);
      const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('page')) || 0), 0), 10_000);
      const rows = await sql(
        `select * from suggestions where ($1 = '' or status = $1) order by created_at desc, id limit $2 offset $3`,
        [url.searchParams.get('status') ?? '', ADMIN_PAGE + 1, page * ADMIN_PAGE],
      );
      return json({ suggestions: rows.slice(0, ADMIN_PAGE), more: rows.length > ADMIN_PAGE });
    },

    'POST /admin/suggestions/:id': async (req, _url, id) => {
      await requireAdmin(req);
      const status = text((await readJson(req)).status);
      if (!['new', 'read', 'done', 'spam'].includes(status)) throw new Refuse(422, 'invalid');
      const rows = await sql('update suggestions set status = $2 where id = $1 returning id', [id, status]);
      if (!rows.length) throw new Refuse(404, 'not_found');
      return json({ ok: true });
    },

    'GET /admin/export': async (req) => {
      await requireAdmin(req);
      const columns = ['code', 'name', 'phone', 'area', 'occupation', 'school', 'class_name', 'skills', 'adult', 'guardian_name',
        'guardian_phone', 'role', 'task', 'status', 'show_public', 'created_at'] as const;
      const rows = await sql<FullRow>('select * from volunteers order by created_at');
      const cell = (v: unknown) => csvCell(v instanceof Date ? v.toISOString().slice(0, 10) : v);
      const lines = [columns.map(csvCell).join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))];
      // The first character tells Excel the file is UTF-8, so Urdu names display correctly.
      return new Response(`\uFEFF${lines.join('\r\n')}\r\n`, {
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="volunteers.csv"' },
      });
    },
  };

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    let path = url.pathname.replace(/^.*?\/api(?=\/|$)/, '').replace(/\/$/, '');
    let id = '';
    const withId = /^(\/admin\/(?:volunteers|suggestions))\/([^/]+)$/.exec(path);
    if (withId) {
      path = `${withId[1]}/:id`;
      id = withId[2]!;
    }
    const route = routes[`${req.method} ${path}`];
    if (!route) throw new Refuse(404, 'not_found');
    if (withId && !UUID.test(id)) throw new Refuse(404, 'not_found');
    return route(req, url, id);
  }

  return async (req: Request): Promise<Response> => {
    let res: Response;
    try {
      res = req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handle(req);
    } catch (e) {
      if (e instanceof Refuse) res = json(e.body, e.status);
      else {
        // The message only: never the submitted details.
        console.error('api error', e instanceof Error ? e.message : 'unknown');
        res = json({ error: 'server' }, 500);
      }
    }
    const h = res.headers;
    if (!h.has('cache-control')) h.set('cache-control', 'no-store');
    h.set('x-content-type-options', 'nosniff');
    h.set('vary', 'Origin');
    const origin = req.headers.get('origin');
    if (origin && deps.allowedOrigins.includes(origin)) {
      h.set('access-control-allow-origin', origin);
      h.set('access-control-allow-methods', 'GET, POST, OPTIONS');
      h.set('access-control-allow-headers', 'authorization, content-type, x-profile-token');
      h.set('access-control-max-age', '86400');
    }
    return res;
  };
}

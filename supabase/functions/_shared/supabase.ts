// Connects the API to Supabase's sign-in and file storage, using only fetch.
import type { Deps } from './api.ts';

type Fetch = typeof fetch;
type Sql = Deps['sql'];
const LINK_SECONDS = 3600;

/** Wraps a postgres.js client. */
export const postgresSql = (client: { unsafe(text: string, params?: any[]): PromiseLike<any> }): Sql =>
  async (text, params = []) => [...(await client.unsafe(text, params as any[]))] as never;

export const allowedOrigins = (value: string | undefined) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  .map((s) => new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).origin);

/** If a setting is missing, every answer names it, so the person setting up can see what to fix. */
export function startOrExplain(start: () => (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  try {
    return start();
  } catch (e) {
    const message = e instanceof Error && /^[A-Z_]+ is not set$/.test(e.message) ? e.message : undefined;
    console.error('not started', message ?? 'check the settings');
    return async () => Response.json({ error: 'setup', message }, { status: 500 });
  }
}

/** New projects have a list of keys; older ones have a single key. */
function key(env: (k: string) => string | undefined, list: string, single: string): string {
  const named = env(list);
  const found = (named ? (JSON.parse(named) as Record<string, string>).default : undefined) ?? env(single);
  if (!found) throw new Error(`${list} is not set`);
  return found;
}

export function supabaseDeps(options: { env(k: string): string | undefined; sql: Sql; fetch?: Fetch }): Deps {
  const { env, sql } = options;
  const send = options.fetch ?? fetch;
  const url = env('SUPABASE_URL');
  if (!url) throw new Error('SUPABASE_URL is not set');
  const origins = allowedOrigins(env('SITE_ORIGINS'));
  if (!origins.length) throw new Error('SITE_ORIGINS is not set');
  const publicKey = key(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
  const secretKey = key(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  // Old-style keys are tokens and must also be sent as one. New ones must not be.
  const secret: Record<string, string> = { apikey: secretKey, ...(secretKey.startsWith('ey') ? { authorization: `Bearer ${secretKey}` } : {}) };

  const call = (path: string, method: string, headers: Record<string, string>, body?: unknown) => send(url + path, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { ...(body instanceof Uint8Array ? { 'content-type': 'image/jpeg' } : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
  });
  const must = async (r: Response, what: string) => {
    if (!r.ok) throw new Error(`${what} failed (${r.status})`);
    return await r.json() as any;
  };
  /** null means "refused"; anything else that goes wrong is an error. */
  const orRefused = async (r: Response, what: string) => ([400, 401, 403, 404, 422].includes(r.status) ? null : must(r, what));
  const auth = (path: string, method: string, token?: string, body?: unknown) =>
    call(`/auth/v1${path}`, method, { apikey: publicKey, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body);

  return {
    sql,
    storage: {
      async put(path, jpeg) { await must(await call(`/storage/v1/object/photos/${path}`, 'POST', secret, jpeg), 'Photo upload'); },
      async remove(path) { await must(await call('/storage/v1/object/photos', 'DELETE', secret, { prefixes: [path] }), 'Photo removal'); },
      async links(paths) {
        if (!paths.length) return {};
        const signed: { path: string; signedURL: string | null }[] = await must(await call('/storage/v1/object/sign/photos', 'POST', secret, { expiresIn: LINK_SECONDS, paths }), 'Photo links');
        return Object.fromEntries(signed.filter((s) => s.signedURL).map((s) => [s.path, `${url}/storage/v1${s.signedURL}`]));
      },
    },
    auth: {
      async login(email, password) {
        const s = await orRefused(await auth('/token?grant_type=password', 'POST', undefined, { email, password }), 'Sign-in');
        return s?.access_token ? { token: s.access_token } : null;
      },
      async startCode(token) {
        const user = await must(await auth('/user', 'GET', token), 'Reading the account');
        const factors: { id: string; factor_type: string; status: string }[] = (user.factors ?? []).filter((f: any) => f.factor_type === 'totp');
        const ready = factors.find((f) => f.status === 'verified');
        if (ready) return { factorId: ready.id };
        for (const f of factors) await auth(`/factors/${f.id}`, 'DELETE', token);
        const made = await must(await auth('/factors', 'POST', token, { factor_type: 'totp', friendly_name: 'SYC website' }), 'Code setup');
        return { factorId: made.id, secret: made.totp.secret };
      },
      async verifyCode(token, factorId, code) {
        if (!/^[\w-]+$/.test(factorId)) return null;
        const challenge = await orRefused(await auth(`/factors/${factorId}/challenge`, 'POST', token, {}), 'Code check');
        if (!challenge) return null;
        const s = await orRefused(await auth(`/factors/${factorId}/verify`, 'POST', token, { challenge_id: challenge.id, code }), 'Code check');
        return s?.access_token ?? null;
      },
      async whoami(token) {
        // Supabase checks the token first. Only then is its content believed.
        const user = await orRefused(await auth('/user', 'GET', token), 'Reading the account');
        if (!user?.id) return null;
        const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
        try { return { id: user.id, twoStep: JSON.parse(atob(part)).aal === 'aal2' }; } catch { return { id: user.id, twoStep: false }; }
      },
    },
    now: () => new Date(),
    allowedOrigins: origins,
    hashKey: secretKey,
    clientIp: (req) => req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown',
  };
}

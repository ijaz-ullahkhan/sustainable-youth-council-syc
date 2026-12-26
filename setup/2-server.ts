// STEP 2. Paste all of this into Supabase > Edge Functions, in a function named: api
// Made from supabase/functions. Do not edit it here.
import postgres from "npm:postgres@3.4.7";
const MAX_PHOTO_SIDE = 1600;
const TOPICS = [
	"idea",
	"problem",
	"event",
	"other"
];
const HIDDEN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const cleanLine = (s) => (s ?? "").normalize("NFC").replace(/\s/g, " ").replace(HIDDEN, "").replace(/ +/g, " ").trim();
const cleanText = (s) => (s ?? "").normalize("NFC").replace(/\r\n?/g, "\n").replace(HIDDEN, "").replace(/\n{3,}/g, "\n\n").trim();
function normalisePhone(s) {
	const digits = (s ?? "").replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(HIDDEN, "").replace(/[\s().\-\u2010-\u2015\u2212\/\u200E\u200F]/g, "");
	const m = /^(?:(?:\+92|0092|92)0?|0)?(3\d{9})$/.exec(digits);
	return m ? `+92${m[1]}` : null;
}
function parseVolunteer(f) {
	const errors = {};
	const line = (key, max, required = false) => {
		const v = cleanLine(f[key]);
		if (required && !v) errors[key] = "required";
		else if ([...v].length > max) errors[key] = "long";
		return v;
	};
	const phone = (key) => {
		const v = normalisePhone(f[key]);
		if (!v) errors[key] = "phone";
		return v ?? "";
	};
	const ticked = (key) => f[key] === "on";
	const name = line("name", 80, true);
	const number = phone("phone");
	const area = line("area", 80, true);
	const occupation = line("occupation", 120);
	const school = line("school", 100);
	const class_name = line("class_name", 40);
	const skills = line("skills", 300);
	if (f.adult !== "yes" && f.adult !== "no") errors.adult = "required";
	const isMinor = f.adult === "no";
	const guardian_name = isMinor ? line("guardian_name", 80, true) : "";
	const guardian_phone = isMinor ? phone("guardian_phone") : "";
	if (isMinor && !ticked("guardian_ok")) errors.guardian_ok = "consent";
	if (!ticked("agree")) errors.agree = "consent";
	if (Object.keys(errors).length) return {
		ok: false,
		errors
	};
	return {
		ok: true,
		value: {
			name,
			phone: number,
			area,
			occupation,
			school,
			class_name,
			skills,
			adult: !isMinor,
			guardian_name,
			guardian_phone,
			guardian_ok: isMinor,
			guardian_photo_ok: isMinor && ticked("guardian_photo_ok"),
			show_public: ticked("show_public")
		}
	};
}
function parseSuggestion(f) {
	const errors = {};
	const message = cleanText(f.message);
	if (!message) errors.message = "required";
	else if ([...message].length > 1e3) errors.message = "long";
	const name = cleanLine(f.name);
	if ([...name].length > 80) errors.name = "long";
	let phone = "";
	if (cleanLine(f.phone)) {
		const v = normalisePhone(f.phone);
		if (v) phone = v;
		else errors.phone = "phone";
	}
	const topic = TOPICS.includes(f.topic ?? "") ? f.topic : "";
	return Object.keys(errors).length ? {
		ok: false,
		errors
	} : {
		ok: true,
		value: {
			message,
			topic,
			name,
			phone
		}
	};
}
function checkJpeg(b) {
	if (b.length < 12 || b.length > 409600 || b[0] !== 255 || b[1] !== 216) return false;
	let i = 2;
	while (i + 9 < b.length) {
		if (b[i] !== 255) return false;
		const marker = b[i + 1];
		if (marker === 255) {
			i++;
			continue;
		}
		if (marker >= 192 && marker <= 207 && ![
			196,
			200,
			204
		].includes(marker)) {
			const height = b[i + 5] << 8 | b[i + 6], width = b[i + 7] << 8 | b[i + 8];
			return height > 0 && width > 0 && height <= MAX_PHOTO_SIDE && width <= MAX_PHOTO_SIDE;
		}
		const length = b[i + 2] << 8 | b[i + 3];
		if (length < 2) return false;
		i += 2 + length;
	}
	return false;
}
function csvCell(v) {
	const s = v == null ? "" : String(v);
	return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, "\"\"")}"`;
}
const firstName = (name) => name.split(/[^\p{L}\p{M}]+/u).find(Boolean);
function publicView(r) {
	if (r.adult) return {
		code: r.code,
		name: r.name,
		role: r.role,
		occupation: r.occupation,
		school: r.school,
		class_name: r.class_name,
		photo: r.photo_path,
		team: r.team
	};
	return {
		code: r.code,
		name: firstName(r.name) ?? r.code ?? "",
		role: r.role,
		occupation: "",
		school: "",
		class_name: "",
		photo: r.guardian_photo_ok ? r.photo_path : null,
		team: r.team
	};
}
// supabase/functions/_shared/api.ts
const PER_HOUR = {
	register: 100,
	edit: 40,
	suggest: 30,
	login: 10,
	code: 10
};
const PAGE = 24;
const ADMIN_PAGE = 50;
const MAX_BODY = 475136;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EDITABLE = [
	"name",
	"phone",
	"area",
	"occupation",
	"school",
	"class_name",
	"skills",
	"adult",
	"guardian_name",
	"guardian_phone",
	"guardian_ok",
	"guardian_photo_ok",
	"show_public"
];
const GUARDIAN_MATTERS = [
	"adult",
	"guardian_name",
	"guardian_phone",
	"guardian_photo_ok",
	"show_public"
];
var Refuse = class extends Error {
	status;
	body;
	constructor(status, error, extra = {}) {
		super(error);
		this.status = status;
		this.body = {
			error,
			...extra
		};
	}
};
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
	status,
	headers: {
		"content-type": "application/json; charset=utf-8",
		...headers
	}
});
async function sha256(s) {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function keyedHash(secret, s) {
	const e = new TextEncoder();
	const key = await crypto.subtle.importKey("raw", e.encode(secret), {
		name: "HMAC",
		hash: "SHA-256"
	}, false, ["sign"]);
	return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, e.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newToken() {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function readBody(req) {
	const reader = req.body?.getReader();
	if (!reader) return new Uint8Array();
	const parts = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > MAX_BODY) {
			await reader.cancel();
			throw new Refuse(413, "too_big");
		}
		parts.push(value);
	}
	const all = new Uint8Array(size);
	let at = 0;
	for (const p of parts) {
		all.set(p, at);
		at += p.length;
	}
	return all;
}
async function readJson(req) {
	try {
		const v = JSON.parse(new TextDecoder().decode(await readBody(req)));
		if (v && typeof v === "object" && !Array.isArray(v)) return v;
	} catch (e) {
		if (e instanceof Refuse) throw e;
	}
	throw new Refuse(400, "bad_request");
}
async function readForm(req) {
	const body = await readBody(req);
	let form;
	try {
		form = await new Response(body, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
	} catch {
		throw new Refuse(400, "bad_request");
	}
	const fields = {};
	let photo = null;
	for (const [key, value] of form) if (typeof value === "string") fields[key] = value;
	else if (key === "photo" && value.size > 0) photo = new Uint8Array(await value.arrayBuffer());
	return {
		fields,
		photo
	};
}
const text = (v) => typeof v === "string" ? v : "";
const strings = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, text(v)]));
function createApi(deps) {
	const { sql, storage, auth } = deps;
	async function limit(action, who) {
		const now = deps.now().toISOString();
		const [r] = await sql(`insert into rate_limits as r (key, window_start, hits) values ($1, $2, 1)
       on conflict (key) do update set
         hits = case when r.window_start <= $2::timestamptz - interval '1 hour' then 1 else r.hits + 1 end,
         window_start = case when r.window_start <= $2::timestamptz - interval '1 hour' then $2::timestamptz else r.window_start end
       returning hits`, [`${action}:${await keyedHash(deps.hashKey, who)}`, now]);
		if (r.hits === 1) await sql(`delete from rate_limits where window_start < $1::timestamptz - interval '1 day'`, [now]);
		if (r.hits > PER_HOUR[action]) throw new Refuse(429, "too_many");
	}
	async function requireAdmin(req) {
		const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
		const user = token ? await auth.whoami(token) : null;
		if (!user?.twoStep) throw new Refuse(401, "sign_in");
		if (!await isAdmin(user.id)) throw new Refuse(403, "not_allowed");
	}
	const isAdmin = async (id) => (await sql("select 1 from admins where user_id = $1", [id])).length === 1;
	async function byToken(req) {
		const token = req.headers.get("x-profile-token") ?? "";
		const [row] = token ? await sql("select * from volunteers where token_hash = $1", [await sha256(token)]) : [];
		if (!row) throw new Refuse(404, "not_found");
		return row;
	}
	async function savePhoto(photo) {
		const path = `${crypto.randomUUID()}.jpg`;
		await storage.put(path, photo);
		return path;
	}
	async function emptyTrash() {
		for (const { path } of await sql("select path from photo_trash order by added_at limit 20")) {
			try {
				await storage.remove(path);
			} catch (e) {
				console.error(e);
				return;
			}
			await sql("delete from photo_trash where path = $1", [path]);
		}
	}
	const linkFor = async (path) => path ? (await storage.links([path]))[path] ?? null : null;
	async function ownView(r) {
		const { id: _id, token_hash: _t, version: _v, guardian_checked: _g, was_minor: _w, former_guardian: _f, photo_path, created_at: _c, updated_at: _u, ...rest } = r;
		return {
			...rest,
			photo: await linkFor(photo_path)
		};
	}
	async function adminView(rows) {
		const links = await storage.links(rows.flatMap((r) => r.photo_path ? [r.photo_path] : []));
		return rows.map(({ token_hash: _t, photo_path, ...rest }) => ({
			...rest,
			public_name: publicView({
				...rest,
				photo_path
			}).name,
			photo: photo_path ? links[photo_path] ?? null : null
		}));
	}
	async function readVolunteer(req, photoRequired) {
		const { fields, photo } = await readForm(req);
		if (fields.website) throw new Refuse(422, "spam");
		const parsed = parseVolunteer(fields);
		const errors = parsed.ok ? {} : { ...parsed.errors };
		if (photo ? !checkJpeg(photo) : photoRequired) errors.photo = "photo";
		if (!parsed.ok || Object.keys(errors).length) throw new Refuse(422, "invalid", { fields: errors });
		return {
			value: parsed.value,
			photo
		};
	}
	const routes = {
		"POST /volunteers": async (req) => {
			const { value, photo } = await readVolunteer(req, true);
			await limit("register", deps.clientIp(req));
			const token = newToken();
			const path = await savePhoto(photo);
			const columns = [
				...EDITABLE,
				"photo_path",
				"token_hash",
				"created_at",
				"updated_at"
			];
			const now = deps.now().toISOString();
			try {
				await sql(`insert into volunteers (${columns.join(", ")}) values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, [
					...EDITABLE.map((k) => value[k]),
					path,
					await sha256(token),
					now,
					now
				]);
			} catch (e) {
				await storage.remove(path);
				throw e;
			}
			return json({ token }, 201);
		},
		"GET /volunteers": async (_req, url) => {
			const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("page")) || 0), 0), 1e4);
			const rows = await sql(`select * from volunteers where status = 'approved' and show_public
         order by team desc, length(code), code limit $1 offset $2`, [25, page * PAGE]);
			const shown = rows.slice(0, PAGE).map(publicView);
			const links = await storage.links(shown.flatMap((v) => v.photo ? [v.photo] : []));
			return json({
				volunteers: shown.map((v) => ({
					...v,
					photo: v.photo ? links[v.photo] ?? null : null
				})),
				more: rows.length > PAGE
			}, 200, { "cache-control": "public, max-age=60" });
		},
		"GET /me": async (req) => json({ profile: await ownView(await byToken(req)) }),
		"POST /me": async (req) => {
			const row = await byToken(req);
			if (row.status === "inactive") throw new Refuse(403, "inactive");
			const { value, photo } = await readVolunteer(req, !row.photo_path);
			await limit("edit", row.id);
			const path = photo ? await savePhoto(photo) : row.photo_path;
			const guardianStillFine = row.guardian_checked && GUARDIAN_MATTERS.every((k) => row[k] === value[k]);
			const columns = [
				...EDITABLE,
				"photo_path",
				"guardian_checked",
				"updated_at"
			];
			const [saved] = await sql(`update volunteers set ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")}, status = 'pending', version = version + 1,
           was_minor = was_minor or not adult,
           former_guardian = case when adult then former_guardian else guardian_name || ', ' || guardian_phone end
         where id = $1 and status <> 'inactive' returning *`, [
				row.id,
				...EDITABLE.map((k) => value[k]),
				path,
				guardianStillFine,
				deps.now().toISOString()
			]);
			if (!saved) {
				if (photo && path) await storage.remove(path);
				throw new Refuse(403, "inactive");
			}
			await emptyTrash();
			return json({ profile: await ownView(saved) });
		},
		"POST /me/delete": async (req) => {
			const row = await byToken(req);
			await sql("delete from volunteers where id = $1", [row.id]);
			await emptyTrash();
			return json({ ok: true });
		},
		"POST /suggestions": async (req) => {
			const body = strings(await readJson(req));
			if (body.website) throw new Refuse(422, "spam");
			const parsed = parseSuggestion(body);
			if (!parsed.ok) throw new Refuse(422, "invalid", { fields: parsed.errors });
			await limit("suggest", deps.clientIp(req));
			const { message, topic, name, phone } = parsed.value;
			await sql("insert into suggestions (message, topic, name, phone, created_at) values ($1, $2, $3, $4, $5)", [
				message,
				topic,
				name,
				phone,
				deps.now().toISOString()
			]);
			return json({ ok: true }, 201);
		},
		"POST /admin/login": async (req) => {
			const body = await readJson(req);
			await limit("login", deps.clientIp(req));
			const session = await auth.login(text(body.email), text(body.password));
			const user = session && await auth.whoami(session.token);
			if (!session || !user || !await isAdmin(user.id)) throw new Refuse(401, "wrong");
			return json({
				token: session.token,
				...await auth.startCode(session.token)
			});
		},
		"POST /admin/mfa": async (req) => {
			const body = await readJson(req);
			const user = await auth.whoami(text(body.token));
			if (!user) throw new Refuse(401, "sign_in");
			await limit("code", user.id);
			const token = await auth.verifyCode(text(body.token), text(body.factorId), text(body.code));
			if (!token) throw new Refuse(401, "wrong");
			return json({ token });
		},
		"GET /admin/volunteers": async (req, url) => {
			await requireAdmin(req);
			await emptyTrash();
			const status = url.searchParams.get("status") ?? "";
			const q = cleanLine(url.searchParams.get("q") ?? "").slice(0, 80);
			const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
			const digits = q.replace(/\D/g, "").replace(/^(0092|92|0)/, "");
			const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("page")) || 0), 0), 1e4);
			const rows = await sql(`select * from volunteers
         where ($1 = '' or status = $1)
           and ($2 = '' or name ilike $3 or area ilike $3 or school ilike $3 or role ilike $3 or code ilike $3
                or (length($4) >= 4 and phone like '%' || $4 || '%'))
         order by created_at desc, id limit $5 offset $6`, [
				status,
				q,
				like,
				digits,
				51,
				page * ADMIN_PAGE
			]);
			const counts = await sql("select status, count(*)::int as n from volunteers group by status");
			return json({
				volunteers: await adminView(rows.slice(0, ADMIN_PAGE)),
				more: rows.length > ADMIN_PAGE,
				counts: Object.fromEntries(counts.map((c) => [c.status, c.n]))
			});
		},
		"POST /admin/volunteers/:id": async (req, _url, id) => {
			await requireAdmin(req);
			const body = await readJson(req);
			const [row] = await sql("select * from volunteers where id = $1", [id]);
			if (!row) throw new Refuse(404, "not_found");
			const now = deps.now().toISOString();
			const done = async (rows) => {
				if (!rows[0]) throw new Refuse(409, "changed");
				return json({ volunteer: (await adminView(rows))[0] });
			};
			switch (body.action) {
				case "approve": {
					const checked = row.guardian_checked || body.guardian_checked === true;
					if (!row.adult && !checked) throw new Refuse(422, "guardian");
					if (row.adult && row.was_minor && body.age_checked !== true) throw new Refuse(422, "age");
					return done(await sql(`update volunteers set status = 'approved', guardian_checked = $3, was_minor = false, former_guardian = '', updated_at = $4, version = version + 1,
               code = coalesce(code, (select 'SYC-' || to_char($4::timestamptz at time zone 'Asia/Karachi', 'YY') || '-' ||
                 lpad(n::text, greatest(4, length(n::text)), '0') from (select nextval('volunteer_number') as n) as s))
             where id = $1 and version = $2 returning *`, [
						id,
						Number(body.version) || 0,
						!row.adult && checked,
						now
					]));
				}
				case "decline":
				case "deactivate": return done(await sql("update volunteers set status = $2, updated_at = $3, version = version + 1 where id = $1 returning *", [
					id,
					body.action === "decline" ? "declined" : "inactive",
					now
				]));
				case "assign": {
					const role = cleanLine(text(body.role)), task = cleanLine(text(body.task));
					if ([...role].length > 80 || [...task].length > 300) throw new Refuse(422, "invalid", { fields: { role: "long" } });
					return done(await sql("update volunteers set role = $2, task = $3, updated_at = $4, team = $5 where id = $1 returning *", [
						id,
						role,
						task,
						now,
						body.team === true
					]));
				}
				case "newlink": {
					const token = newToken();
					await sql("update volunteers set token_hash = $2 where id = $1", [id, await sha256(token)]);
					return json({ token });
				}
				case "delete":
					await sql("delete from volunteers where id = $1", [id]);
					await emptyTrash();
					return json({ ok: true });
				default: throw new Refuse(422, "invalid");
			}
		},
		"GET /admin/suggestions": async (req, url) => {
			await requireAdmin(req);
			const page = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("page")) || 0), 0), 1e4);
			const rows = await sql(`select * from suggestions where ($1 = '' or status = $1) order by created_at desc, id limit $2 offset $3`, [
				url.searchParams.get("status") ?? "",
				51,
				page * ADMIN_PAGE
			]);
			return json({
				suggestions: rows.slice(0, ADMIN_PAGE),
				more: rows.length > ADMIN_PAGE
			});
		},
		"POST /admin/suggestions/:id": async (req, _url, id) => {
			await requireAdmin(req);
			const status = text((await readJson(req)).status);
			if (![
				"new",
				"read",
				"done",
				"spam"
			].includes(status)) throw new Refuse(422, "invalid");
			if (!(await sql("update suggestions set status = $2 where id = $1 returning id", [id, status])).length) throw new Refuse(404, "not_found");
			return json({ ok: true });
		},
		"GET /admin/export": async (req) => {
			await requireAdmin(req);
			const columns = [
				"code",
				"name",
				"phone",
				"area",
				"occupation",
				"school",
				"class_name",
				"skills",
				"adult",
				"guardian_name",
				"guardian_phone",
				"role",
				"task",
				"status",
				"show_public",
				"created_at"
			];
			const rows = await sql("select * from volunteers order by created_at");
			const cell = (v) => csvCell(v instanceof Date ? v.toISOString().slice(0, 10) : v);
			const lines = [columns.map(csvCell).join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))];
			return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, { headers: {
				"content-type": "text/csv; charset=utf-8",
				"content-disposition": "attachment; filename=\"volunteers.csv\""
			} });
		}
	};
	async function handle(req) {
		const url = new URL(req.url);
		let path = url.pathname.replace(/^.*?\/api(?=\/|$)/, "").replace(/\/$/, "");
		let id = "";
		const withId = /^(\/admin\/(?:volunteers|suggestions))\/([^/]+)$/.exec(path);
		if (withId) {
			path = `${withId[1]}/:id`;
			id = withId[2];
		}
		const route = routes[`${req.method} ${path}`];
		if (!route) throw new Refuse(404, "not_found");
		if (withId && !UUID.test(id)) throw new Refuse(404, "not_found");
		return route(req, url, id);
	}
	return async (req) => {
		let res;
		try {
			res = req.method === "OPTIONS" ? new Response(null, { status: 204 }) : await handle(req);
		} catch (e) {
			if (e instanceof Refuse) res = json(e.body, e.status);
			else {
				console.error("api error", e instanceof Error ? e.message : "unknown");
				res = json({ error: "server" }, 500);
			}
		}
		const h = res.headers;
		if (!h.has("cache-control")) h.set("cache-control", "no-store");
		h.set("x-content-type-options", "nosniff");
		h.set("vary", "Origin");
		const origin = req.headers.get("origin");
		if (origin && deps.allowedOrigins.includes(origin)) {
			h.set("access-control-allow-origin", origin);
			h.set("access-control-allow-methods", "GET, POST, OPTIONS");
			h.set("access-control-allow-headers", "authorization, content-type, x-profile-token");
			h.set("access-control-max-age", "86400");
		}
		return res;
	};
}
// supabase/functions/_shared/supabase.ts
const LINK_SECONDS = 3600;
const postgresSql = (client) => async (text, params = []) => [...await client.unsafe(text, params)];
const allowedOrigins = (value) => (value ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).origin);
function startOrExplain(start) {
	try {
		return start();
	} catch (e) {
		const message = e instanceof Error && /^[A-Z_]+ is not set$/.test(e.message) ? e.message : void 0;
		console.error("not started", message ?? "check the settings");
		return async () => Response.json({
			error: "setup",
			message
		}, { status: 500 });
	}
}
function key(env, list, single) {
	const named = env(list);
	const found = (named ? JSON.parse(named).default : void 0) ?? env(single);
	if (!found) throw new Error(`${list} is not set`);
	return found;
}
function supabaseDeps(options) {
	const { env, sql } = options;
	const send = options.fetch ?? fetch;
	const url = env("SUPABASE_URL");
	if (!url) throw new Error("SUPABASE_URL is not set");
	const origins = allowedOrigins(env("SITE_ORIGINS"));
	if (!origins.length) throw new Error("SITE_ORIGINS is not set");
	const publicKey = key(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
	const secretKey = key(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
	const secret = {
		apikey: secretKey,
		...secretKey.startsWith("ey") ? { authorization: `Bearer ${secretKey}` } : {}
	};
	const call = (path, method, headers, body) => send(url + path, {
		method,
		signal: AbortSignal.timeout(2e4),
		headers: {
			...body instanceof Uint8Array ? { "content-type": "image/jpeg" } : { "content-type": "application/json" },
			...headers
		},
		body: body === void 0 ? void 0 : body instanceof Uint8Array ? body : JSON.stringify(body)
	});
	const must = async (r, what) => {
		if (!r.ok) throw new Error(`${what} failed (${r.status})`);
		return await r.json();
	};
	const orRefused = async (r, what) => [
		400,
		401,
		403,
		404,
		422
	].includes(r.status) ? null : must(r, what);
	const auth = (path, method, token, body) => call(`/auth/v1${path}`, method, {
		apikey: publicKey,
		...token ? { authorization: `Bearer ${token}` } : {}
	}, body);
	return {
		sql,
		storage: {
			async put(path, jpeg) {
				await must(await call(`/storage/v1/object/photos/${path}`, "POST", secret, jpeg), "Photo upload");
			},
			async remove(path) {
				await must(await call("/storage/v1/object/photos", "DELETE", secret, { prefixes: [path] }), "Photo removal");
			},
			async links(paths) {
				if (!paths.length) return {};
				const signed = await must(await call("/storage/v1/object/sign/photos", "POST", secret, {
					expiresIn: LINK_SECONDS,
					paths
				}), "Photo links");
				return Object.fromEntries(signed.filter((s) => s.signedURL).map((s) => [s.path, `${url}/storage/v1${s.signedURL}`]));
			}
		},
		auth: {
			async login(email, password) {
				const s = await orRefused(await auth("/token?grant_type=password", "POST", void 0, {
					email,
					password
				}), "Sign-in");
				return s?.access_token ? { token: s.access_token } : null;
			},
			async startCode(token) {
				const factors = ((await must(await auth("/user", "GET", token), "Reading the account")).factors ?? []).filter((f) => f.factor_type === "totp");
				const ready = factors.find((f) => f.status === "verified");
				if (ready) return { factorId: ready.id };
				for (const f of factors) await auth(`/factors/${f.id}`, "DELETE", token);
				const made = await must(await auth("/factors", "POST", token, {
					factor_type: "totp",
					friendly_name: "SYC website"
				}), "Code setup");
				return {
					factorId: made.id,
					secret: made.totp.secret
				};
			},
			async verifyCode(token, factorId, code) {
				if (!/^[\w-]+$/.test(factorId)) return null;
				const challenge = await orRefused(await auth(`/factors/${factorId}/challenge`, "POST", token, {}), "Code check");
				if (!challenge) return null;
				return (await orRefused(await auth(`/factors/${factorId}/verify`, "POST", token, {
					challenge_id: challenge.id,
					code
				}), "Code check"))?.access_token ?? null;
			},
			async whoami(token) {
				const user = await orRefused(await auth("/user", "GET", token), "Reading the account");
				if (!user?.id) return null;
				const part = (token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
				try {
					return {
						id: user.id,
						twoStep: JSON.parse(atob(part)).aal === "aal2"
					};
				} catch {
					return {
						id: user.id,
						twoStep: false
					};
				}
			}
		},
		now: () => new Date(),
		allowedOrigins: origins,
		hashKey: secretKey,
		clientIp: (req) => req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
	};
}
// supabase/functions/api/index.ts
const env = (k) => Deno.env.get(k);
Deno.serve(startOrExplain(() => {
	const client = postgres(env("SUPABASE_DB_URL"), {
		prepare: false,
		max: 2,
		idle_timeout: 20
	});
	return createApi(supabaseDeps({
		env,
		sql: postgresSql(client)
	}));
}));

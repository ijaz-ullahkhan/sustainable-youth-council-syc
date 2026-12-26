import { $, api as call, copyText, h, messages, type Errors, type Reply } from './lib.ts';

const m = messages<{ a: any; form: any; errors: Errors; topics: Record<string, string>; profile: string }>();
const { a, form: f, errors } = m;
const root = $('[data-admin]');
const KEY = 'syc-admin';
let token = sessionStorage.getItem(KEY) ?? '';

async function api(path: string, init: Parameters<typeof call>[1] = {}): Promise<Reply> {
  const r = await call(path, { ...init, headers: { authorization: `Bearer ${token}` } });
  if (r.status === 401 || r.status === 403) { signOut(a.expired); throw new Error('signed out'); }
  return r;
}
const why = (status: number) => (status === 0 ? errors.offline : status === 429 ? errors.too_many : errors.server);
const button = (text: string, props: Record<string, any> = {}, cls = 'btn quiet') => h('button', { type: 'button', class: cls, ...props }, text);
const show = (...nodes: Node[]) => root.replaceChildren(...nodes);
const quiet = (work: () => Promise<unknown>) => () => { work().catch((e) => { if (e.message !== 'signed out') throw e; }); };

function signOut(note = '') {
  token = '';
  sessionStorage.removeItem(KEY);
  signIn(note);
}

/** A small form with one error line, used for both sign-in steps. */
function step(title: string, fields: Node[], send: (fd: Record<string, string>) => Promise<string>, note = '') {
  const err = h('p', { class: 'err', role: 'alert' }, note);
  err.hidden = !note;
  const go = h('button', { type: 'submit', class: 'btn' }, a.next) as HTMLButtonElement;
  const el = h('form', { novalidate: true, onsubmit: async (e: Event) => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true;
    err.hidden = true;
    const problem = await send(Object.fromEntries(new FormData(e.target as HTMLFormElement)) as Record<string, string>);
    go.disabled = false;
    if (problem) { err.textContent = problem; err.hidden = false; }
  } }, h('h2', {}, title), ...fields, err, go);
  show(el);
  el.querySelector('input')?.focus();
}
const input = (label: string, props: Record<string, any>) => h('div', { class: 'f' }, h('label', { for: props.id }, label), h('input', props));

function signIn(note = '') {
  step(a.signIn, [
    input(a.email, { id: 'email', name: 'email', type: 'email', autocomplete: 'username' }),
    input(a.password, { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password' }),
  ], async (fd) => {
    const { status, data } = await call('/admin/login', { method: 'POST', body: fd });
    if (status === 401) return a.wrong;
    if (status !== 200) return why(status);
    enterCode(data);
    return '';
  }, note);
}
function enterCode(first: { token: string; factorId: string; secret?: string }) {
  step(a.codeTitle, [
    h('p', { class: 'soft' }, first.secret ? a.setup : a.codeText),
    ...(first.secret ? [h('p', { class: 'link' }, first.secret)] : []),
    input(a.code, { id: 'code', name: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'ltr' }),
  ], async ({ code }) => {
    const { status, data } = await call('/admin/mfa', { method: 'POST', body: { token: first.token, factorId: first.factorId, code: code!.trim() } });
    if (status === 401) return a.wrong;
    if (status !== 200) return why(status);
    token = data.token;
    sessionStorage.setItem(KEY, token);
    main('volunteers');
    return '';
  });
}

const view = { tab: 'volunteers', status: 'pending', q: '' };
const list = h('ul', { class: 'faces', 'data-list': true });
const note = h('p');
const said = h('p', { role: 'status', tabindex: '-1' });
/** Says what happened and moves there, because the button that was pressed is gone. */
const say = (text: string) => { said.textContent = text; said.focus(); };
const more = button(a.more);
const chips = h('div', { class: 'row', role: 'group' });
const search = h('input', { type: 'search', 'aria-label': a.search, placeholder: a.search, maxlength: 80 }) as HTMLInputElement;
let page = 0, request = 0, typing: ReturnType<typeof setTimeout>;
more.addEventListener('click', quiet(() => load(false)));
search.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(quiet(() => { view.q = search.value; return load(); }), 300); });

function main(tab: string) {
  view.tab = tab;
  view.status = tab === 'volunteers' ? 'pending' : 'new';
  view.q = search.value = '';
  said.textContent = '';
  const tabButton = (name: string) => button(a[name], { 'data-tab': name, 'aria-pressed': String(tab === name), onclick: () => main(name) }, tab === name ? 'btn' : 'btn quiet');
  show(
    h('div', { class: 'row' }, tabButton('volunteers'), tabButton('suggestions'), button(a.export, { 'data-export': true, onclick: quiet(download) }), button(a.signOut, { 'data-out': true, onclick: () => signOut() })),
    h('br'), chips, ...(tab === 'volunteers' ? [search] : []), h('br'), said, note, list, h('br'), more,
  );
  quiet(() => load())();
}
async function download() {
  const { raw, status } = await api('/admin/export', { blob: true });
  if (!raw) { note.hidden = false; note.textContent = why(status); return; }
  const link = h('a', { href: URL.createObjectURL(raw), download: 'volunteers.csv' }) as HTMLAnchorElement;
  link.click();
}
function drawChips(counts: Record<string, number> = {}) {
  const names: Record<string, string> = view.tab === 'volunteers' ? a.status : a.sugStatus;
  chips.replaceChildren(...Object.entries(names).map(([key, text]) => button(`${text}${counts[key] ? ` (${counts[key]})` : ''}`, {
    'aria-pressed': String(view.status === key), onclick: quiet(async () => { view.status = key; said.textContent = ''; await load(); chips.querySelector<HTMLElement>('[aria-pressed=true]')?.focus(); }),
  }, view.status === key ? 'btn' : 'btn quiet')));
}
async function load(fresh = true) {
  if (fresh) page = 0;
  const mine = ++request;
  more.hidden = true;
  const volunteers = view.tab === 'volunteers';
  // A search looks through everyone, not only the chosen group.
  const { status, data } = await api(`/admin/${view.tab}?page=${page}&status=${view.q ? '' : view.status}&q=${encodeURIComponent(view.q)}`);
  if (mine !== request) return;
  if (status !== 200) { note.hidden = false; note.textContent = why(status); return; }
  drawChips(data.counts);
  const items: HTMLElement[] = volunteers ? data.volunteers.map(volunteer) : data.suggestions.map(suggestion);
  if (fresh) list.replaceChildren(...items); else list.append(...items);
  note.hidden = list.childElementCount > 0;
  note.textContent = a.none;
  note.toggleAttribute('data-empty', !note.hidden);
  more.hidden = !data.more;
  page++;
}

const wa = (phone: string, text = '') => `https://wa.me/${phone.slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
const fact = (label: string, value: string) => value && h('p', {}, h('b', {}, `${label}: `), h('bdi', {}, value));
const contact = (phone: string) => h('div', { class: 'row' }, h('a', { class: 'btn quiet', href: `tel:${phone}` }, a.call), h('a', { class: 'btn quiet', href: wa(phone), target: '_blank', rel: 'noopener noreferrer' }, a.whatsapp));

function volunteer(v: any): HTMLElement {
  const err = h('p', { class: 'err', role: 'alert' });
  err.hidden = true;
  const fail = (text: string) => { err.textContent = text; err.hidden = false; };
  const act = (body: object, after: (data: any) => unknown = () => load()) => quiet(async () => {
    err.hidden = true;
    const { status, data } = await api(`/admin/volunteers/${v.id}`, { method: 'POST', body });
    if (status === 200) return after(data);
    if (data?.error === 'guardian') return fail(a.guardianNeeded);
    if (data?.error === 'age') return fail(a.ageNeeded);
    if (status === 409) { await load(); say(a.changed); return; }
    fail(status === 422 ? errors.long! : why(status));
  });
  const tell = (what: string) => async () => { await load(); say(`${what}: ${v.name}`); };
  const guardian = h('input', { type: 'checkbox', 'data-guardian-check': true }) as HTMLInputElement;
  guardian.checked = v.guardian_checked;
  const age = h('input', { type: 'checkbox', 'data-age-check': true }) as HTMLInputElement;
  const role = h('input', { type: 'text', name: 'role', value: v.role, maxlength: 80, 'aria-label': a.role }) as HTMLInputElement;
  const task = h('input', { type: 'text', name: 'task', value: v.task, maxlength: 300, 'aria-label': a.task }) as HTMLInputElement;
  const team = h('input', { type: 'checkbox', name: 'team' }) as HTMLInputElement;
  team.checked = v.team;
  const extra = h('div');
  const remove = button(a.remove, { 'data-act': 'delete', onclick: () => {
    const cancel = button(a.cancel, { onclick: quiet(async () => { await load(); say(''); }) });
    remove.replaceWith(h('div', { class: 'row' }, button(a.removeSure, { 'data-act': 'delete-sure', onclick: act({ action: 'delete' }, tell(a.removed)) }, 'btn danger'), cancel));
    cancel.focus();
  } });
  return h('li', { class: 'face' },
    h('img', { class: 'photo', src: v.photo ?? '/no-photo.svg', alt: v.photo ? '' : a.noPhoto, width: 96, height: 120, loading: 'lazy' }),
    h('div', {},
      h('h2', { dir: 'auto' }, v.name),
      h('p', { class: 'soft' }, h('bdi', {}, v.code ?? a.status[v.status]), !v.adult && ` · ${a.under18}`),
      v.role && h('p', { dir: 'auto' }, v.role),
      fact(f.area, v.area), fact(f.phone, v.phone), contact(v.phone),
      !v.adult && h('div', {}, fact(a.guardian, v.guardian_name), fact(f.guardian_phone, v.guardian_phone), contact(v.guardian_phone),
        h('p', { class: 'soft' }, v.guardian_photo_ok ? a.photoOk : a.photoNo),
        v.status !== 'approved' && h('label', { class: 'check' }, guardian, h('span', {}, a.guardianCheck))),
      v.was_minor && h('div', { class: 'warn', 'data-was-minor': true }, h('p', {}, h('b', {}, a.wasMinor)), fact(a.guardian, v.former_guardian),
        v.adult && h('label', { class: 'check' }, age, h('span', {}, a.ageCheck))),
      !v.adult && v.show_public && fact(a.shownAs, v.public_name),
      h('p', { class: 'soft' }, v.show_public ? a.public : a.notPublic),
      err,
      h('div', { class: 'row' },
        v.status !== 'approved' && button(a.approve, { 'data-act': 'approve', onclick: () => act({ action: 'approve', version: v.version, guardian_checked: guardian.checked, age_checked: age.checked }, tell(a.status.approved))() }, 'btn'),
        v.status === 'pending' && button(a.decline, { 'data-act': 'decline', onclick: act({ action: 'decline' }, tell(a.status.declined)) }),
        v.status === 'approved' && button(a.deactivate, { 'data-act': 'deactivate', onclick: act({ action: 'deactivate' }, tell(a.status.inactive)) })),
      h('details', {}, h('summary', { class: 'more' }, a.details),
        fact(f.occupation, v.occupation), fact(f.school, v.school), fact(f.class_name, v.class_name), fact(f.skills, v.skills),
        h('div', { class: 'f' }, h('b', {}, a.role), role), h('div', { class: 'f' }, h('b', {}, a.task), task), h('label', { class: 'check' }, team, h('span', {}, a.team)), h('br'),
        h('div', { class: 'row' },
          button(a.assign, { 'data-act': 'assign', onclick: () => act({ action: 'assign', role: role.value, task: task.value, team: team.checked }, tell(a.saved))() }),
          button(a.newlink, { 'data-act': 'newlink', onclick: act({ action: 'newlink' }, ({ token: t }) => {
            const link = `${location.origin}${m.profile}#${t}`;
            const copy = button(a.copy, { onclick: () => copyText(link, copy, a.copied, errors.copy!, shown) });
            const shown = h('p', { class: 'link' }, link);
            extra.replaceChildren(h('p', {}, a.newlinkText), shown, h('div', { class: 'row' }, copy, h('a', { class: 'btn quiet', href: wa(v.phone, link), target: '_blank', rel: 'noopener noreferrer' }, a.whatsapp)));
          }) }), remove), extra)));
}
function suggestion(s: any): HTMLElement {
  return h('li', { class: 'note', 'data-suggestion': true },
    h('p', { class: 'said', dir: 'auto' }, s.message),
    h('p', { class: 'soft' }, [new Date(s.created_at).toLocaleDateString('en-GB'), m.topics[s.topic], s.name].filter(Boolean).join(' · ')),
    s.phone && contact(s.phone),
    h('div', { class: 'row' }, ...Object.entries(a.sugStatus as Record<string, string>).filter(([k]) => k !== s.status).map(([k, text]) =>
      button(text, { 'data-to': k, onclick: quiet(async () => {
        const { status } = await api(`/admin/suggestions/${s.id}`, { method: 'POST', body: { status: k } });
        if (status !== 200) { note.hidden = false; note.textContent = why(status); return; }
        await load();
        say(text);
      }) }))));
}

if (token) main('volunteers'); else signIn();

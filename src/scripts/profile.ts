import { $, api, bindForm, copyText, messages, showTrouble, type Errors } from './lib.ts';
import { volunteerForm } from './volunteer-form.ts';

const m = messages<{ errors: Errors; p: any; card: { role: string; status: string }; org: string; whatsapp: string }>();
const KEY = 'syc-profile';
const state = $('[data-state]'), box = $('[data-profile]'), help = $('[data-help]');
const form = $<HTMLFormElement>('[data-volunteer-form]');
const v = volunteerForm(form);
let token = '';
let profile: any;

const store = {
  get: () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } },
  set: (t: string) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private window */ } },
};
const headers = () => ({ 'x-profile-token': token });

/** Takes the secret out of the address bar, so it is not shared or photographed by accident. */
function readLink() {
  const t = location.hash.slice(1);
  if (/^[\w-]{43}$/.test(t)) {
    history.replaceState(null, '', location.pathname);
    return t;
  }
  return store.get();
}
function stop(text: string) {
  box.hidden = true;
  help.hidden = false;
  state.hidden = false;
  state.textContent = text;
  state.focus();
}
function show(p: any) {
  profile = p;
  state.hidden = false;
  state.textContent = m.p.status[p.status];
  help.hidden = p.status !== 'declined' && p.status !== 'inactive';
  box.hidden = false;
  $('[data-card-name]').textContent = p.name;
  $('[data-card-role]').textContent = p.role ? `${m.card.role}: ${p.role}` : m.card.status;
  const approved = p.status === 'approved';
  $('[data-card-code]').textContent = approved ? p.code : '';
  $<HTMLImageElement>('[data-card-photo]').src = p.photo ?? '/no-photo.svg';
  $('[data-wait]').hidden = approved;
  $('[data-card-buttons]').hidden = !approved;
  $('[data-task]').hidden = !p.task;
  $('[data-task] span').textContent = p.task;
  $('[data-edit]').hidden = p.status === 'inactive';
  const link = `${location.origin}${location.pathname}#${token}`;
  $('[data-link]').textContent = link;
  $<HTMLAnchorElement>('[data-send]').href = `https://wa.me/?text=${encodeURIComponent(link)}`;
  v.fill(p);
}

/** Shown once, right after registering. */
function welcome() {
  try {
    if (!sessionStorage.getItem('syc-new')) return;
    sessionStorage.removeItem('syc-new');
  } catch { return; }
  const box = $('[data-new]');
  box.hidden = false;
  box.focus();
}
const copy = $('[data-copy-link]');
copy.addEventListener('click', () => copyText($('[data-link]').textContent!, copy, m.p.copied, m.errors.copy!, $('[data-link]')));

async function open() {
  token = readLink();
  if (!token) return stop(m.p.none);
  state.textContent = m.p.loading;
  const { status, data } = await api('/me', { headers: headers() });
  if (status === 200) { store.set(token); show(data.profile); welcome(); }
  else if (status === 404) { store.set(''); stop(m.p.none); }
  else stop(status === 0 ? m.errors.offline : m.errors.server);
}

bindForm(form, m.errors, {
  send: async () => api('/me', { method: 'POST', body: await v.data(), headers: headers() }),
  whatsapp: () => m.whatsapp,
  done({ profile: p }) {
    show(p);
    state.textContent = `${m.p.saved}. ${m.p.status[p.status]}`;
    state.focus();
  },
});

const leave = $('[data-leave]'), sure = $('[data-leave-sure]'), cancel = $('[data-leave-cancel]');
const asking = (on: boolean) => { leave.hidden = on; sure.hidden = !on; cancel.hidden = !on; (on ? cancel : leave).focus(); };
leave.addEventListener('click', () => asking(true));
cancel.addEventListener('click', () => asking(false));
sure.addEventListener('click', async () => {
  const { status } = await api('/me/delete', { method: 'POST', headers: headers() });
  if (status !== 200) { asking(false); return showTrouble(form, status, m.errors, m.whatsapp); }
  store.set('');
  stop(m.p.gone);
  help.hidden = true;
});
$('[data-forget]').addEventListener('click', () => { store.set(''); stop(m.p.none); });
$('[data-print]').addEventListener('click', () => print());

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => {
  const i = new Image();
  i.crossOrigin = 'anonymous';
  i.onload = () => ok(i);
  i.onerror = no;
  i.src = src;
});
/** Shrinks the text until it fits the width. */
function line(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number, weight = 700) {
  const family = getComputedStyle(document.body).fontFamily;
  do c.font = `${weight} ${size}px ${family}`; while (c.measureText(text).width > width && --size > 14);
  c.fillText(text, x, y);
}
/** One big line if it fits; otherwise smaller lines, breaking inside a word only when it is too long by itself. */
function wrap(c: CanvasRenderingContext2D, text: string, size: number, width: number) {
  const family = getComputedStyle(document.body).fontFamily;
  const fits = (s: string) => c.measureText(s).width <= width;
  for (; size > 34; size -= 2) { c.font = `700 ${size}px ${family}`; if (fits(text)) return { lines: [text], size }; }
  c.font = `700 ${size}px ${family}`;
  const lines: string[] = [];
  let now = '';
  for (const word of text.split(' ')) {
    if (fits(now ? `${now} ${word}` : word)) { now = now ? `${now} ${word}` : word; continue; }
    if (now) lines.push(now);
    now = '';
    for (const letter of word) { if (!fits(now + letter)) { lines.push(now); now = ''; } now += letter; }
  }
  return { lines: [...lines, now], size };
}
$('[data-save]').addEventListener('click', async () => {
  await document.fonts.ready;
  // Photo links stop working after an hour, so get a new one.
  const fresh = await api('/me', { headers: headers() });
  const photo = await load(fresh.data?.profile?.photo).catch(() => null);
  if (!photo) { state.textContent = m.p.photoFailed; state.focus(); return; }
  const W = 720, rtl = document.documentElement.dir === 'rtl';
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  const name = wrap(c, profile.name, 52, W - 96);
  const H = 860 + (name.lines.length - 1) * name.size * 1.4;
  canvas.width = W;
  canvas.height = H;
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#0E5A46'; c.fillRect(0, 520, W, H - 520);
  c.fillStyle = '#F5C330'; c.fillRect(0, 504, W, 18);
  const mark = await load('/icon.svg');
  c.drawImage(photo, rtl ? W - 48 - 358 : 48, 56, 358, 448);
  c.drawImage(mark, rtl ? 82 : W - 232, 90, 150, 150);
  c.textAlign = 'center';
  c.direction = rtl ? 'rtl' : 'ltr';
  c.fillStyle = '#17322B';
  const words = m.org.split(' '), half = Math.ceil(words.length / 2);
  line(c, words.slice(0, half).join(' '), rtl ? 157 : W - 157, 310, 32, 280);
  line(c, words.slice(half).join(' '), rtl ? 157 : W - 157, 360, 32, 280);
  c.textAlign = rtl ? 'right' : 'left';
  const x = rtl ? W - 48 : 48;
  c.fillStyle = '#fff';
  const down = H - 860;
  name.lines.forEach((l, i) => line(c, l, x, 610 + i * name.size * 1.4, name.size, W - 96));
  line(c, $('[data-card-role]').textContent!, x, 685 + down, 34, W - 96, 400);
  c.direction = 'ltr';
  line(c, profile.code, x, 790 + down, 60, W - 96);
  canvas.toBlob((b) => {
    if (!b) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = `${profile.code}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }, 'image/png');
});

addEventListener('hashchange', () => { if (location.hash.length > 40) open(); });
open();

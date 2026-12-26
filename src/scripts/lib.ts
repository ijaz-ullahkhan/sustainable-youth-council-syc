// Shared by every page that talks to the API.
export const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
export const messages = <T>(): T => JSON.parse($('#messages').textContent!);

const base: string = import.meta.env.PUBLIC_API_URL || '/api';
export interface Reply { status: number; data: any; raw?: Blob }

/** Never throws. Status 0 means there was no answer. */
export async function api(path: string, init: { method?: string; body?: FormData | object; headers?: Record<string, string>; blob?: boolean } = {}): Promise<Reply> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 45_000);
  const isForm = init.body instanceof FormData;
  try {
    const res = await fetch(base + path, {
      method: init.method ?? 'GET', signal: stop.signal,
      headers: { ...(init.body && !isForm ? { 'content-type': 'application/json' } : {}), ...init.headers },
      body: init.body ? (isForm ? (init.body as FormData) : JSON.stringify(init.body)) : undefined,
    });
    if (init.blob && res.ok) return { status: res.status, data: null, raw: await res.blob() };
    return { status: res.status, data: await res.json().catch(() => null) };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Builds an element. Text is always added as text, never as HTML. */
export function h(tag: string, props: Record<string, any> = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...children.filter((c): c is Node | string => c != null && c !== false));
  return e;
}

/** Copies, and says what happened beside the button. If copying is blocked, selects the text to copy by hand. */
export async function copyText(text: string, button: HTMLElement, done: string, failed: string, source: HTMLElement) {
  let note = button.parentElement!.querySelector<HTMLElement>('[role=status]');
  if (!note) button.after(note = h('span', { role: 'status' }));
  note.textContent = '';
  try {
    await navigator.clipboard.writeText(text);
    note.textContent = done;
  } catch {
    getSelection()?.selectAllChildren(source);
    note.textContent = failed;
  }
}

export interface Errors { title: string; offline: string; server: string; too_many: string; whatsapp: string; [key: string]: string }

const titleOf = (form: HTMLElement, id: string) => {
  const label = id === 'photo' ? $('#photo-q', form) : id === 'adult' ? $('#age-q', form) : form.querySelector<HTMLElement>(`label[for="${id}"]`) ?? $(`#${id}`, form)?.closest('label');
  const copy = label?.cloneNode(true) as HTMLElement | undefined;
  copy?.querySelector('.opt')?.remove();
  return copy?.textContent?.trim().replace(/[.۔]$/, '') ?? '';
};
function clearErrors(form: HTMLElement) {
  form.querySelectorAll('.err,[data-summary]').forEach((e) => e.remove());
  form.querySelectorAll('[aria-invalid]').forEach((e) => {
    e.removeAttribute('aria-invalid');
    const rest = (e.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => x && !x.endsWith('-e')).join(' ');
    if (rest) e.setAttribute('aria-describedby', rest); else e.removeAttribute('aria-describedby');
  });
}
function summary(form: HTMLElement, ...content: HTMLElement[]) {
  const box = h('div', { class: 'box', 'data-summary': true, tabindex: '-1', role: 'alert' }, ...content);
  form.prepend(box);
  box.focus();
}
function showErrors(form: HTMLElement, fields: Record<string, string>, text: Errors) {
  // Same order as on the page.
  const known = Object.keys(fields).filter((id) => form.querySelector(`#${id}`));
  known.sort((a, b) => ($(`#${a}`, form).compareDocumentPosition($(`#${b}`, form)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  for (const id of known) {
    const field = $(`#${id}`, form);
    field.closest('details')?.setAttribute('open', '');
    const note = h('span', { class: 'err', id: `${id}-e` }, text[fields[id]!] ?? text.required!);
    (field.closest('.pick') ?? field.closest('.check') ?? field).insertAdjacentElement(id === 'adult' ? 'beforeend' : 'afterend', note);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', `${field.getAttribute('aria-describedby') ?? ''} ${id}-e`.trim());
  }
  summary(form, h('h2', {}, text.title), h('ul', {}, ...known.map((id) => h('li', {}, h('a', {
    href: `#${id}`,
    onclick: (e: Event) => {
      e.preventDefault();
      const field = $(`#${id}`, form);
      field.scrollIntoView({ block: 'center' });
      field.focus({ preventScroll: true });
    },
  }, `${titleOf(form, id)}: ${text[fields[id]!] ?? text.required}`)))));
}
/** A problem that is not the visitor's mistake. Their answers stay in the form. */
export function showTrouble(form: HTMLElement, status: number, text: Errors, whatsapp: string) {
  const what = status === 0 ? text.offline : status === 429 ? text.too_many : text.server;
  summary(form, h('p', {}, what), h('p', {}, h('a', { class: 'btn', href: whatsapp }, text.whatsapp)));
}

/** Sends a form once, shows mistakes beside the fields, and keeps the answers if sending fails. */
export function bindForm(form: HTMLFormElement, text: Errors, options: { send(): Promise<Reply>; done(data: any): void; whatsapp(): string }) {
  const button = $<HTMLButtonElement>('button[type=submit]', form);
  const label = button.textContent!;
  let busy = false;
  button.disabled = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.textContent = button.dataset.busy!;
    clearErrors(form);
    const { status, data } = await options.send();
    busy = false;
    button.disabled = false;
    button.textContent = label;
    if (status >= 200 && status < 300) options.done(data);
    else if (status === 422 && data?.fields) showErrors(form, data.fields, text);
    else showTrouble(form, status, text, options.whatsapp());
  });
}

import { $, api, h, messages } from './lib.ts';

const m = messages<{ empty: string; failed: string; retry: string; more: string; classLabel: string }>();
const state = $('[data-state]'), more = $('[data-more]');
let page = 0, shown = 0;
/** The team and the volunteers each have their own part of the page. */
function place(team: boolean, face: HTMLElement) {
  const part = $(team ? '[data-team]' : '[data-others]');
  part.hidden = false;
  $('ul', part).append(face);
}

async function load() {
  more.hidden = true;
  const { status, data } = await api(`/volunteers?page=${page}`);
  if (status !== 200) {
    state.hidden = false;
    state.textContent = m.failed;
    more.textContent = m.retry;
    more.hidden = false;
    return;
  }
  const before = shown;
  let next: HTMLElement | undefined;
  for (const v of data.volunteers) {
    const study = [v.school, v.class_name && `${m.classLabel} ${v.class_name}`].filter(Boolean);
    const face = h('li', { class: 'face' },
      h('img', { class: 'photo', src: v.photo ?? '/no-photo.svg', alt: '', width: 96, height: 120, loading: 'lazy' }),
      h('div', {}, h('h2', { dir: 'auto' }, v.name), v.role && h('p', { dir: 'auto' }, h('b', {}, v.role)), v.occupation && h('p', { dir: 'auto' }, v.occupation),
        ...study.map((x: string) => h('p', { class: 'soft', dir: 'auto' }, x)), h('p', { class: 'soft num', dir: 'ltr' }, v.code)),
    );
    place(v.team, face);
    next ??= face;
    shown++;
  }
  state.hidden = shown > 0;
  state.textContent = m.empty;
  more.textContent = m.more;
  more.hidden = !data.more;
  page++;
  if (before) {
    // The button that was pressed may be gone, so carry on from the first new person.
    next?.setAttribute('tabindex', '-1');
    next?.focus();
  }
}
more.addEventListener('click', load);
load();

// Everything else about the menu works without JavaScript.
const menu = document.querySelector<HTMLDetailsElement>('.menu');
menu?.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary')!.focus(); } });
menu?.addEventListener('focusout', (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget as Node)) menu.open = false; });

// Saves a small offline page. Everything else on public pages works without JavaScript.
if ('serviceWorker' in navigator && !/^\/(ur|en)\/(admin|profile)\//.test(location.pathname)) {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

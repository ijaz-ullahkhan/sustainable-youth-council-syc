import { copyText, messages } from './lib.ts';
const m = messages<{ copied: string; copyFailed: string }>();
document.querySelectorAll<HTMLElement>('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy!, b, m.copied, m.copyFailed, b.parentElement!.querySelector<HTMLElement>('.num')!)));

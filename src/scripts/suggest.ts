import { $, api, bindForm, messages, type Errors } from './lib.ts';

const m = messages<{ errors: Errors; whatsapp: string }>();
const form = $<HTMLFormElement>('[data-suggestion-form]');
const box = $('[data-done]');

bindForm(form, m.errors, {
  send: () => api('/suggestions', { method: 'POST', body: Object.fromEntries(new FormData(form)) }),
  whatsapp: () => `${m.whatsapp}?text=${encodeURIComponent($<HTMLTextAreaElement>('#message').value)}`,
  done() {
    form.reset();
    form.hidden = true;
    box.hidden = false;
    box.focus();
  },
});
$('[data-again]').addEventListener('click', () => { box.hidden = true; form.hidden = false; $('#message').focus(); });

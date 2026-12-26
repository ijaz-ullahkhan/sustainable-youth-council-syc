import { $, api, bindForm, messages, type Errors } from './lib.ts';
import { volunteerForm } from './volunteer-form.ts';

const m = messages<{ errors: Errors; whatsapp: string; profile: string }>();
const form = $<HTMLFormElement>('[data-volunteer-form]');
const v = volunteerForm(form);

bindForm(form, m.errors, {
  send: async () => api('/volunteers', { method: 'POST', body: await v.data() }),
  whatsapp: () => m.whatsapp,
  // Straight to their own profile. That page takes the secret out of the address and remembers it.
  done({ token }) {
    try { sessionStorage.setItem('syc-new', '1'); } catch { /* private window */ }
    location.replace(`${m.profile}#${token}`);
  },
});

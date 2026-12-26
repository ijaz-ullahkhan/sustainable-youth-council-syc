import { $ } from './lib.ts';
import { shrink } from './photo.ts';

/** Behaviour shared by the registration form and the edit form. */
export function volunteerForm(form: HTMLFormElement) {
  const preview = $<HTMLImageElement>('[data-preview]', form);
  const file = $<HTMLInputElement>('#photo', form);
  let photo: Promise<Blob | null> = Promise.resolve(null);
  // Sent in place of a picture this phone cannot read, so the form reports it instead of ignoring it.
  const unreadable = new Blob(['unreadable']);

  const showAge = () => {
    const minor = $<HTMLInputElement>('input[name=adult][value=no]', form).checked;
    $('[data-guardian]', form).hidden = !minor;
    $('[data-show-minor]', form).hidden = !minor;
    $('[data-show-adult]', form).hidden = minor;
  };
  form.querySelectorAll('input[name=adult]').forEach((r) => r.addEventListener('change', showAge));

  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    const shrunk = shrink(chosen);
    photo = shrunk.then((b) => b ?? unreadable);
    const small = await shrunk;
    preview.src = small ? URL.createObjectURL(small) : '/no-photo.svg';
    preview.alt = small ? preview.dataset.alt! : '';
    const label = $('#photo-l', form);
    if (small) label.textContent = label.dataset.change!;
  });

  return {
    async data() {
      const fd = new FormData(form);
      fd.delete('photo');
      const small = await photo;
      if (small) fd.set('photo', small, 'photo.jpg');
      return fd;
    },
    fill(p: Record<string, any>) {
      for (const el of form.elements as unknown as Iterable<HTMLInputElement>) {
        if (!el.name || el.type === 'file' || el.name === 'website') continue;
        if (el.name === 'agree') el.checked = true;
        else if (el.type === 'radio') el.checked = el.value === (p.adult ? 'yes' : 'no');
        else if (el.type === 'checkbox') el.checked = !!p[el.name];
        else el.value = p[el.name] ?? '';
      }
      photo = Promise.resolve(null);
      file.value = '';
      if (p.photo) { preview.src = p.photo; preview.alt = preview.dataset.alt!; }
      showAge();
    },
  };
}

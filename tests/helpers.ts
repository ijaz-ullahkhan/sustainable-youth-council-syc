/** Smallest byte string that reads as a JPEG of the given size. */
export function jpeg(width = 480, height = 480, padding = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0];
  const bytes = new Uint8Array(head.length + padding + 2);
  bytes.set(head);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}
export const adult = {
  name: 'Ayesha Khan', phone: '0335-5101217', area: 'Dargai', occupation: 'Student', school: 'Orbit College',
  class_name: '12', skills: 'Speaking', adult: 'yes', show_public: 'on', agree: 'on',
};
export const minor = {
  ...adult, name: 'Bilal Ahmad', adult: 'no', guardian_name: 'Ahmad Gul', guardian_phone: '0300 1234567', guardian_ok: 'on',
};

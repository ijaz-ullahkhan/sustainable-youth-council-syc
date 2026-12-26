import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalisePhone, parseVolunteer, parseSuggestion, checkJpeg, csvCell, publicView } from '../supabase/functions/_shared/validate.ts';
import { adult, minor, jpeg } from './helpers.ts';

const errors = (f: Record<string, string>) => { const r = parseVolunteer(f); return r.ok ? {} : r.errors; };

test('phone numbers are stored in one form however they are typed', () => {
  for (const s of ['0335-5101217', '+92 335 5101217', '00923355101217', '923355101217', '۰۳۳۵۵۱۰۱۲۱۷', '٠٣٣٥٥١٠١٢١٧', '(0335) 510 1217'])
    assert.equal(normalisePhone(s), '+923355101217', s);
});
test('numbers that cannot be Pakistani mobiles are refused', () => {
  for (const s of ['12345', '', '0335510121', '03355101217 9', 'call me', '+14155550100']) assert.equal(normalisePhone(s), null, s);
});
test('a complete adult form is accepted and tidied', () => {
  const r = parseVolunteer({ ...adult, name: '  Ayesha \u202E  Khan\u0007 ' });
  assert.ok(r.ok);
  assert.equal(r.value.name, 'Ayesha Khan');
  assert.equal(r.value.adult, true);
  assert.equal(r.value.show_public, true);
});
test('missing required answers are each reported', () => {
  assert.deepEqual(errors({}), { name: 'required', phone: 'phone', area: 'required', adult: 'required', agree: 'consent' });
});
test('a minor needs a guardian name, phone and agreement', () => {
  assert.deepEqual(errors({ ...adult, adult: 'no' }), { guardian_name: 'required', guardian_phone: 'phone', guardian_ok: 'consent' });
  assert.ok(parseVolunteer(minor).ok);
});
test('guardian details are not kept for an adult', () => {
  const r = parseVolunteer({ ...minor, adult: 'yes' });
  assert.ok(r.ok);
  assert.equal(r.value.guardian_name, '');
  assert.equal(r.value.guardian_phone, '');
});
test('overlong answers are refused, not cut', () => {
  assert.deepEqual(errors({ ...adult, name: 'a'.repeat(81) }), { name: 'long' });
});
test('a suggestion needs only a message', () => {
  assert.ok(parseSuggestion({ message: 'Plant more trees' }).ok);
  const empty = parseSuggestion({ message: '   ' });
  assert.deepEqual(empty.ok ? {} : empty.errors, { message: 'required' });
  const long = parseSuggestion({ message: 'x'.repeat(1001) });
  assert.deepEqual(long.ok ? {} : long.errors, { message: 'long' });
  const phone = parseSuggestion({ message: 'Hi', phone: '12' });
  assert.deepEqual(phone.ok ? {} : phone.errors, { phone: 'phone' });
});
test('line breaks in a suggestion are kept', () => {
  const r = parseSuggestion({ message: 'one\r\ntwo' });
  assert.ok(r.ok);
  assert.equal(r.value.message, 'one\ntwo');
});
test('only real, reasonably sized JPEG photos are accepted', () => {
  assert.equal(checkJpeg(jpeg()), true);
  assert.equal(checkJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])), false, 'png');
  assert.equal(checkJpeg(jpeg(5000, 480)), false, 'too wide');
  assert.equal(checkJpeg(jpeg(480, 480, 401 * 1024)), false, 'too heavy');
  assert.equal(checkJpeg(new Uint8Array()), false, 'empty');
  assert.equal(checkJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), false, 'bad segment length');
});
test('spreadsheet cells cannot run as formulas', () => {
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
  for (const c of ['+', '-', '@', '\t', '\r']) assert.ok(csvCell(c + 'x').startsWith(`"'`), JSON.stringify(c));
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(null), '""');
});
const row = (f: Record<string, string>) => {
  const r = parseVolunteer(f);
  assert.ok(r.ok);
  return { ...r.value, id: 'secret-id', code: 'SYC-26-0001', role: 'Plantation', task: 'Private task', photo_path: 'p.jpg', status: 'approved' as const, guardian_checked: true, was_minor: false, former_guardian: '', team: false, created_at: '', updated_at: '' };
};
test('the public sees an adult profile without private details', () => {
  assert.deepEqual(publicView(row(adult)), { code: 'SYC-26-0001', name: 'Ayesha Khan', role: 'Plantation', occupation: 'Student', school: 'Orbit College', class_name: '12', photo: 'p.jpg', team: false });
});
test('the public sees only a first name and role for a minor', () => {
  assert.deepEqual(publicView(row(minor)), { code: 'SYC-26-0001', name: 'Bilal', role: 'Plantation', occupation: '', school: '', class_name: '', photo: null, team: false });
});
test('a minor photo is public only when the guardian agreed to it', () => {
  assert.equal(publicView(row({ ...minor, guardian_photo_ok: 'on' })).photo, 'p.jpg');
});

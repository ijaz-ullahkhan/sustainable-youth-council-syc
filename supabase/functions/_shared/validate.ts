// Rules for everything people send us. Plain TypeScript: runs in Node and in Supabase Edge Functions.

export interface VolunteerInput {
  name: string; phone: string; area: string; occupation: string; school: string; class_name: string; skills: string;
  adult: boolean; guardian_name: string; guardian_phone: string; guardian_ok: boolean; guardian_photo_ok: boolean;
  show_public: boolean;
}
export type VolunteerStatus = 'pending' | 'approved' | 'declined' | 'inactive';
export interface VolunteerRow extends VolunteerInput {
  id: string; code: string | null; role: string; task: string; photo_path: string | null; status: VolunteerStatus;
  guardian_checked: boolean; was_minor: boolean; former_guardian: string; team: boolean; created_at: string; updated_at: string;
}
export interface PublicVolunteer {
  code: string | null; name: string; role: string; occupation: string; school: string; class_name: string; photo: string | null; team: boolean;
}
export interface SuggestionInput { message: string; topic: string; name: string; phone: string }
export type ErrorKey = 'required' | 'long' | 'phone' | 'consent' | 'photo';
export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: Record<string, ErrorKey> };
type Fields = Record<string, string | undefined>;

export const MAX_PHOTO_BYTES = 400 * 1024;
const MAX_PHOTO_SIDE = 1600;
const TOPICS = ['idea', 'problem', 'event', 'other'];

// Control characters, and marks that can reorder or hide text.
const HIDDEN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

export const cleanLine = (s: string | undefined) =>
  (s ?? '').normalize('NFC').replace(/\s/g, ' ').replace(HIDDEN, '').replace(/ +/g, ' ').trim();
const cleanText = (s: string | undefined) =>
  (s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(HIDDEN, '').replace(/\n{3,}/g, '\n\n').trim();

/** Pakistani mobile number as +923XXXXXXXXX, or null. Accepts Urdu and Arabic digits. */
export function normalisePhone(s: string | undefined): string | null {
  const digits = (s ?? '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(HIDDEN, '')
    .replace(/[\s().\-\u2010-\u2015\u2212\/\u200E\u200F]/g, '');
  const m = /^(?:(?:\+92|0092|92)0?|0)?(3\d{9})$/.exec(digits);
  return m ? `+92${m[1]}` : null;
}

export function parseVolunteer(f: Fields): Parsed<VolunteerInput> {
  const errors: Record<string, ErrorKey> = {};
  const line = (key: string, max: number, required = false) => {
    const v = cleanLine(f[key]);
    if (required && !v) errors[key] = 'required';
    else if ([...v].length > max) errors[key] = 'long';
    return v;
  };
  const phone = (key: string) => {
    const v = normalisePhone(f[key]);
    if (!v) errors[key] = 'phone';
    return v ?? '';
  };
  const ticked = (key: string) => f[key] === 'on';

  const name = line('name', 80, true);
  const number = phone('phone');
  const area = line('area', 80, true);
  const occupation = line('occupation', 120);
  const school = line('school', 100);
  const class_name = line('class_name', 40);
  const skills = line('skills', 300);
  if (f.adult !== 'yes' && f.adult !== 'no') errors.adult = 'required';
  const isMinor = f.adult === 'no';
  const guardian_name = isMinor ? line('guardian_name', 80, true) : '';
  const guardian_phone = isMinor ? phone('guardian_phone') : '';
  if (isMinor && !ticked('guardian_ok')) errors.guardian_ok = 'consent';
  if (!ticked('agree')) errors.agree = 'consent';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name, phone: number, area, occupation, school, class_name, skills, adult: !isMinor,
      guardian_name, guardian_phone, guardian_ok: isMinor,
      guardian_photo_ok: isMinor && ticked('guardian_photo_ok'), show_public: ticked('show_public'),
    },
  };
}

export function parseSuggestion(f: Fields): Parsed<SuggestionInput> {
  const errors: Record<string, ErrorKey> = {};
  const message = cleanText(f.message);
  if (!message) errors.message = 'required';
  else if ([...message].length > 1000) errors.message = 'long';
  const name = cleanLine(f.name);
  if ([...name].length > 80) errors.name = 'long';
  let phone = '';
  if (cleanLine(f.phone)) {
    const v = normalisePhone(f.phone);
    if (v) phone = v; else errors.phone = 'phone';
  }
  const topic = TOPICS.includes(f.topic ?? '') ? f.topic! : '';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { message, topic, name, phone } };
}

/** True for a JPEG within the size limits. Reads the real header, never the file name. */
export function checkJpeg(b: Uint8Array): boolean {
  if (b.length < 12 || b.length > MAX_PHOTO_BYTES || b[0] !== 0xff || b[1] !== 0xd8) return false;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return false;
    const marker = b[i + 1]!;
    if (marker === 0xff) { i++; continue; }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      const height = (b[i + 5]! << 8) | b[i + 6]!, width = (b[i + 7]! << 8) | b[i + 8]!;
      return height > 0 && width > 0 && height <= MAX_PHOTO_SIDE && width <= MAX_PHOTO_SIDE;
    }
    const length = (b[i + 2]! << 8) | b[i + 3]!;
    if (length < 2) return false;
    i += 2 + length;
  }
  return false;
}

/** One quoted CSV cell. A leading apostrophe stops spreadsheets running it as a formula. */
export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

/** For under-18s. Stops at anything that is not a letter, so "Ali.Khan" gives "Ali". */
const firstName = (name: string) => name.split(/[^\p{L}\p{M}]+/u).find(Boolean);

/** The only fields that may ever leave through the public list. */
export function publicView(r: VolunteerRow): PublicVolunteer {
  if (r.adult) {
    return { code: r.code, name: r.name, role: r.role, occupation: r.occupation, school: r.school, class_name: r.class_name, photo: r.photo_path, team: r.team };
  }
  return { code: r.code, name: firstName(r.name) ?? r.code ?? '', role: r.role, occupation: '', school: '', class_name: '', photo: r.guardian_photo_ok ? r.photo_path : null, team: r.team };
}

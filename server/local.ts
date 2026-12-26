// npm run local: the whole site on this computer, with made-up people. Nothing goes online.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { startServer, type LocalAdmin } from './start.ts';

const dir = fileURLToPath(new URL('../.local/', import.meta.url));
await mkdir(dir, { recursive: true });
const file = `${dir}sign-in.json`;
let admin: LocalAdmin;
try { admin = JSON.parse(await readFile(file, 'utf8')); } catch {
  admin = { email: 'organiser@syc.test', password: randomBytes(9).toString('base64url'), code: String(randomInt(100000, 1000000)) };
  await writeFile(file, JSON.stringify(admin, null, 2));
}
const { url, db, api } = await startServer({ port: Number(process.env.PORT ?? 4321), dataDir: `${dir}data`, admin });

if (!(await db.query('select 1 from volunteers limit 1')).rows.length && !(await db.query('select 1 from suggestions limit 1')).rows.length) {
  const photo = new Blob([new Uint8Array(await sharp(fileURLToPath(new URL('../public/no-photo.svg', import.meta.url)), { density: 300 }).resize(480, 600).jpeg().toBuffer())], { type: 'image/jpeg' });
  const people = [
    { name: 'Sample One', area: 'Dargai', adult: 'yes', school: 'Sample College', class_name: '12', occupation: 'Student' },
    { name: 'نمونہ رضاکار', area: 'درگئی', adult: 'yes', occupation: 'استاد' },
    { name: 'Sample Young', area: 'Batkhela', adult: 'no', school: 'Sample School', class_name: '9', guardian_name: 'Sample Parent', guardian_phone: '03000000001', guardian_ok: 'on', guardian_photo_ok: 'on' },
    { name: 'Sample Waiting', area: 'Dargai', adult: 'yes', skills: 'Photography' },
  ];
  for (const p of people) {
    const body = new FormData();
    for (const [k, v] of Object.entries({ phone: '03000000000', show_public: 'on', agree: 'on', ...p })) body.set(k, v);
    body.set('photo', photo, 'photo.jpg');
    const r = await api(new Request(`${url}/api/volunteers`, { method: 'POST', body }));
    if (r.status !== 201) throw new Error(`Sample data: ${await r.text()}`);
  }
  await db.exec(`update volunteers set status = 'approved', code = 'SYC-00-000' || (case name when 'Sample One' then 1 when 'Sample Young' then 3 else 2 end),
    guardian_checked = not adult, team = (name = 'Sample One'), role = case when adult then 'Tree plantation' else 'Awareness' end where name <> 'Sample Waiting'`);
  await api(new Request(`${url}/api/suggestions`, { method: 'POST', body: JSON.stringify({ message: 'Sample suggestion: more shade near the bus stop.', topic: 'idea' }) }));
}
console.log(`Open ${url}/ur/ or ${url}/en/\nOrganiser page: ${url}/en/admin/ (sign-in details are in .local/sign-in.json)`);

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { start, fill, signIn } from './setup.ts';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start(); });
after(async () => { await s.close(); });
afterEach(() => { assert.deepEqual(s.problems.splice(0), [], 'no errors in the browser console'); });

test('a volunteer registers in Urdu, is approved, and gets a card', async () => {
  const page = await s.open('/ur/volunteer/');
  await fill(page);
  await page.waitForFunction(() => document.querySelector<HTMLImageElement>('[data-preview]')!.src.startsWith('blob:'));
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-new]:not([hidden])');
  assert.ok(await page.evaluate(() => document.activeElement?.hasAttribute('data-new')), 'focus moves to the result');
  assert.equal((await (await s.browser.newPage()).goto(s.server.url + '/api/volunteers?page=0').then((r) => r!.json())).volunteers.length, 0, 'nothing is public before approval');
  const link = (await page.textContent('[data-link]'))!;
  assert.match(link, /\/ur\/profile\/#[\w-]{43}$/);
  await page.click('[data-copy-link]');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);

  assert.ok(!(await page.evaluate(() => location.href)).includes(link.split('#')[1]!), 'the secret leaves the address bar');
  assert.equal(await page.isVisible('[data-wait]'), true);

  const admin = await s.open('/en/admin/');
  await signIn(admin);
  await admin.click('[data-act=approve]');
  await admin.waitForSelector('[data-empty]');

  await page.reload();
  await page.waitForSelector('[data-card-code]:text("SYC-")');
  assert.equal(await page.isVisible('[data-new]'), false, 'the welcome is shown once');
  assert.equal(await page.inputValue('#name'), 'Ayesha Khan', 'the edit form is filled in');
  const download = page.waitForEvent('download');
  await page.click('[data-save]');
  assert.match((await download).suggestedFilename(), /^SYC-\d\d-\d{4}\.png$/);

  const list = await s.open('/en/volunteers/');
  await list.waitForSelector('.face');
  assert.match((await list.textContent('.face'))!, /Ayesha Khan/);
  assert.ok(await list.evaluate(async () => { const i = document.querySelector<HTMLImageElement>('.face img')!; await i.decode(); return i.naturalWidth > 100; }), 'photo loads');
});
test('an empty form explains what is missing and moves there', async () => {
  const page = await s.open('/en/volunteer/');
  await page.click('form button[type=submit]');
  await page.waitForSelector('.box[data-summary]');
  assert.ok(await page.evaluate(() => document.activeElement?.hasAttribute('data-summary')));
  assert.equal(await page.getAttribute('#name', 'aria-invalid'), 'true');
  assert.ok((await page.getAttribute('#phone', 'aria-describedby'))!.includes('phone-e'));
  assert.ok((await page.getAttribute('#phone', 'aria-describedby'))!.includes('phone-h'), 'the hint is still announced');
  await page.click('[data-summary] a[href="#area"]');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'area');
  assert.match((await page.textContent('[data-summary]'))!, /Choose a photo/);
});
test('someone under 18 sees the guardian part and the right privacy text', async () => {
  const page = await s.open('/en/volunteer/');
  assert.equal(await page.isVisible('[data-guardian]'), false);
  await page.check('input[name=adult][value=no]');
  assert.equal(await page.isVisible('[data-guardian]'), true);
  assert.equal(await page.isVisible('[data-show-minor]'), true);
  assert.equal(await page.isVisible('[data-show-adult]'), false);
  await page.click('form button[type=submit]');
  await page.waitForSelector('#guardian_name[aria-invalid=true]');
});
test('a lost connection keeps the text and offers WhatsApp', async () => {
  const page = await s.open('/en/suggestions/');
  await page.fill('#message', 'Plant trees near the school & market');
  await page.context().setOffline(true);
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-summary]');
  assert.equal(await page.inputValue('#message'), 'Plant trees near the school & market');
  const wa = (await page.getAttribute('[data-summary] a', 'href'))!;
  assert.match(wa, /^https:\/\/wa\.me\/923355101217\?text=/);
  assert.equal(new URL(wa).searchParams.get('text'), 'Plant trees near the school & market');
  await page.context().setOffline(false);
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-done]:not([hidden])');
});
test('pressing send twice sends once', async () => {
  const page = await s.open('/en/suggestions/');
  await page.fill('#message', 'Only once please');
  await page.evaluate(() => { const f = document.querySelector('form')!; f.requestSubmit(); f.requestSubmit(); });
  await page.waitForSelector('[data-done]:not([hidden])');
  const { rows } = await s.server.db.query(`select 1 from suggestions where message = 'Only once please'`);
  assert.equal(rows.length, 1);
});
test('a volunteer edits and then deletes their profile', async () => {
  const page = await s.open('/en/volunteer/');
  await fill(page, { name: 'Edit Me' });
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-profile]:not([hidden])');
  await page.fill('#name', 'Edited Name');
  await page.check('#agree');
  await page.click('form button[type=submit]');
  await page.waitForFunction(() => document.querySelector('[data-card-name]')?.textContent === 'Edited Name');
  await page.click('[data-leave]');
  await page.click('[data-leave-sure]');
  await page.waitForFunction(() => /was deleted/.test(document.querySelector('[data-state]')!.textContent!));
  assert.equal((await s.server.db.query(`select 1 from volunteers where name in ('Edit Me', 'Edited Name')`)).rows.length, 0);
});
test('a wrong private link is explained', async () => {
  const page = await s.open('/en/profile/#' + 'x'.repeat(43));
  await page.waitForSelector('[data-help]:not([hidden])');
  assert.match((await page.textContent('[data-state]'))!, /private link/);
});
test('a picture that cannot be read is reported, not ignored', async () => {
  const page = await s.open('/en/volunteer/');
  await fill(page, { name: 'Photo Test' });
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-profile]:not([hidden])');
  await page.setInputFiles('#photo', { name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') });
  await page.click('form button[type=submit]');
  await page.waitForSelector('#photo[aria-invalid=true]');
});
test('if copying is blocked, the page says so and selects the link', async () => {
  const page = await s.open('/en/volunteer/');
  await fill(page, { name: 'Copy Test' });
  await page.click('form button[type=submit]');
  await page.waitForSelector('[data-new]:not([hidden])');
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); });
  await page.click('[data-copy-link]');
  await page.waitForSelector('[role=status]:has-text("Press and hold")');
  assert.equal(await page.evaluate(() => getSelection()!.toString().trim()), (await page.textContent('[data-link]'))!.trim());
});
test('"Show more" moves to the first new person', async () => {
  const page = await s.open('/en/');
  const people = (from: number) => Array.from({ length: 24 }, (_, i) => ({ code: `SYC-26-${from + i}`, name: `Person ${from + i}`, role: '', occupation: '', school: '', class_name: '', photo: null }));
  await page.route('**/api/volunteers?page=*', (r) => { const p = Number(new URL(r.request().url()).searchParams.get('page')); return r.fulfill({ json: { volunteers: people(p * 24), more: p === 0 } }); });
  await page.goto(s.server.url + '/en/volunteers/');
  await page.click('[data-more]');
  await page.waitForFunction(() => document.querySelectorAll('.face').length === 48);
  assert.match(await page.evaluate(() => (document.activeElement?.tagName === 'LI' ? document.activeElement.textContent! : 'focus was lost')), /Person 24/);
});

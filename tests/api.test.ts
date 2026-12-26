import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, form, ADMIN } from './setup.ts';
import { adult, minor, jpeg } from './helpers.ts';

const publicList = async (t: Awaited<ReturnType<typeof setup>>) => (await t.call('GET', '/volunteers')).json.volunteers;

test('a volunteer registers, is approved, gets an ID and appears publicly', async () => {
  const t = await setup();
  const r = await t.register(adult);
  assert.equal(r.status, 201);
  assert.match(r.json.token, /^[\w-]{43}$/);
  assert.equal((await t.me(r.json.token)).json.profile.status, 'pending');
  assert.deepEqual(await publicList(t), [], 'not public before approval');
  assert.equal((await t.approve()).json.volunteer.code, 'SYC-26-0001');
  const [v] = await publicList(t);
  assert.equal(v.name, 'Ayesha Khan');
  assert.match(v.photo, /^https:\/\/photos\.test\//);
  assert.deepEqual(Object.keys(v).sort(), ['class_name', 'code', 'name', 'occupation', 'photo', 'role', 'school', 'team']);
});
test('the private link is stored only as a hash', async () => {
  const t = await setup();
  const { json } = await t.register(adult);
  assert.ok(!JSON.stringify((await t.db.query('select * from volunteers')).rows).includes(json.token));
});
test('an edit hides the profile until it is approved again and keeps the ID', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  await t.approve();
  const old = [...t.photos.keys()][0]!;
  const e = await t.me(token, 'POST', form({ ...adult, name: 'Ayesha Gul' }, jpeg(500, 500)));
  assert.equal(e.status, 200);
  assert.equal(e.json.profile.status, 'pending');
  assert.deepEqual(await publicList(t), []);
  assert.ok(!t.photos.has(old), 'old photo removed');
  assert.equal(t.photos.size, 1);
  assert.equal((await t.approve()).json.volunteer.code, 'SYC-26-0001');
  assert.equal((await publicList(t))[0].name, 'Ayesha Gul');
});
test('an edit without a new photo keeps the current one', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  await t.me(token, 'POST', form(adult));
  assert.equal(t.photos.size, 1);
  assert.match((await t.me(token)).json.profile.photo, /signed/);
});
test('approval is refused if the volunteer changed something meanwhile', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  const seen = await t.first();
  await t.me(token, 'POST', form({ ...adult, name: 'Someone Else' }));
  const r = await t.admin('POST', `/admin/volunteers/${seen.id}`, { action: 'approve', version: seen.version });
  assert.equal(r.status, 409);
  assert.deepEqual(await publicList(t), []);
});
test('an adult who did not agree to be shown is approved but not public', async () => {
  const t = await setup();
  await t.register({ ...adult, show_public: '' });
  assert.equal((await t.approve()).status, 200);
  assert.deepEqual(await publicList(t), []);
});
test('a minor cannot be approved until the guardian was contacted', async () => {
  const t = await setup();
  await t.register(minor);
  assert.equal((await t.approve()).status, 422);
  assert.equal((await t.approve({ guardian_checked: true })).status, 200);
});
test('nothing private about a minor reaches the public list, even after an edit', async () => {
  const t = await setup();
  const { token } = (await t.register(minor)).json;
  await t.approve({ guardian_checked: true });
  const check = async () => {
    const res = await t.call('GET', '/volunteers');
    for (const secret of ['Ahmad', 'Orbit', 'Dargai', '0300', '+92', 'photos.test', '"12"']) assert.ok(!res.text.includes(secret), secret);
    assert.equal(res.json.volunteers[0].name, 'Bilal');
  };
  await check();
  await t.me(token, 'POST', form({ ...minor, occupation: 'Student' }));
  await t.approve({ guardian_checked: true });
  await check();
});
test('changing guardian details or photo permission needs a new guardian check', async () => {
  const t = await setup();
  const { token } = (await t.register(minor)).json;
  await t.approve({ guardian_checked: true });
  await t.me(token, 'POST', form({ ...minor, guardian_photo_ok: 'on' }));
  assert.equal((await t.approve()).status, 422);
});
test('a photo is required to register and must be a real JPEG', async () => {
  const t = await setup();
  assert.deepEqual((await t.register(adult, null)).json.fields, { photo: 'photo' });
  assert.deepEqual((await t.register(adult, new TextEncoder().encode('<svg onload=alert(1)>'))).json.fields, { photo: 'photo' });
  assert.equal(t.photos.size, 0);
});
test('a whole classroom can register from one address, but not without limit', async () => {
  const t = await setup();
  for (let i = 0; i < 100; i++) assert.equal((await t.register(adult)).status, 201, `student ${i + 1}`);
  assert.equal((await t.register(adult)).status, 429);
  t.clock.now = new Date('2026-12-25T11:00:01Z');
  assert.equal((await t.register(adult)).status, 201, 'allowed again after an hour');
});
test('mistakes in a form do not use up the limit', async () => {
  const t = await setup();
  for (let i = 0; i < 45; i++) assert.equal((await t.register({ ...adult, name: '' })).status, 422);
  assert.equal((await t.register(adult)).status, 201);
});
test('hidden trap field stops simple bots', async () => {
  const t = await setup();
  assert.equal((await t.register({ ...adult, website: 'http://spam.test' })).status, 422);
  assert.equal((await t.call('POST', '/suggestions', { message: 'Buy', website: 'x' })).status, 422);
});
test('a wrong or missing private link shows nothing', async () => {
  const t = await setup();
  await t.register(adult);
  assert.equal((await t.me('x'.repeat(43))).status, 404);
  assert.equal((await t.call('GET', '/me')).status, 404);
});
test('a volunteer can delete their own profile and photo', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  assert.equal((await t.me(token, 'POST', undefined, '/me/delete')).status, 200);
  assert.equal((await t.me(token)).status, 404);
  assert.equal(t.photos.size, 0);
});
test('a deactivated volunteer is hidden and cannot put themselves back', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  await t.approve();
  const v = await t.first('approved');
  await t.admin('POST', `/admin/volunteers/${v.id}`, { action: 'deactivate' });
  assert.deepEqual(await publicList(t), []);
  assert.equal((await t.me(token, 'POST', form(adult))).status, 403);
});
test('the organiser can assign a role and task; only the role is public', async () => {
  const t = await setup();
  await t.register(adult);
  await t.approve();
  const v = await t.first('approved');
  await t.admin('POST', `/admin/volunteers/${v.id}`, { action: 'assign', role: 'Plantation', task: 'Water the canal trees' });
  const res = await t.call('GET', '/volunteers');
  assert.equal(res.json.volunteers[0].role, 'Plantation');
  assert.ok(!res.text.includes('Water'));
});
test('a new private link replaces the old one', async () => {
  const t = await setup();
  const { token } = (await t.register(adult)).json;
  const v = await t.first();
  const r = await t.admin('POST', `/admin/volunteers/${v.id}`, { action: 'newlink' });
  assert.equal((await t.me(token)).status, 404);
  assert.equal((await t.me(r.json.token)).status, 200);
});
test('suggestions reach the organiser and keep only what was sent', async () => {
  const t = await setup();
  assert.equal((await t.call('POST', '/suggestions', { message: 'Plant near the school' })).status, 201);
  const [s] = (await t.admin('GET', '/admin/suggestions?status=new')).json.suggestions;
  assert.equal(s.message, 'Plant near the school');
  assert.equal(s.name, '');
  await t.admin('POST', `/admin/suggestions/${s.id}`, { status: 'done' });
  assert.equal((await t.admin('GET', '/admin/suggestions?status=new')).json.suggestions.length, 0);
  assert.equal((await t.admin('POST', `/admin/suggestions/${s.id}`, { status: 'hacked' })).status, 422);
});
test('every admin route needs a two-step sign-in by a listed organiser', async () => {
  const t = await setup();
  await t.register(adult);
  const id = (await t.first()).id;
  const routes: [string, string, unknown?][] = [
    ['GET', '/admin/volunteers'], ['POST', `/admin/volunteers/${id}`, { action: 'delete' }], ['GET', '/admin/suggestions'],
    ['POST', `/admin/suggestions/${id}`, { status: 'done' }], ['GET', '/admin/export'],
  ];
  for (const [m, p, b] of routes) {
    assert.equal((await t.call(m, p, b)).status, 401, `${p} without sign-in`);
    assert.equal((await t.call(m, p, b, { authorization: `Bearer one:${ADMIN}` })).status, 401, `${p} with password only`);
    assert.equal((await t.call(m, p, b, { authorization: 'Bearer two:00000000-0000-4000-8000-000000000002' })).status, 403, `${p} by a stranger`);
  }
  assert.equal((await t.first()).id, id, 'nothing was deleted');
});
test('sign-in takes a password and then a code', async () => {
  const t = await setup();
  assert.equal((await t.call('POST', '/admin/login', { email: 'admin@example.test', password: 'wrong' })).status, 401);
  assert.equal((await t.call('POST', '/admin/login', { email: 'stranger@example.test', password: 'right' })).status, 401);
  const one = await t.call('POST', '/admin/login', { email: 'admin@example.test', password: 'right' });
  assert.equal(one.status, 200);
  assert.equal((await t.call('POST', '/admin/mfa', { token: one.json.token, factorId: 'f1', code: '000000' })).status, 401);
  const two = await t.call('POST', '/admin/mfa', { token: one.json.token, factorId: 'f1', code: '123456' });
  assert.equal((await t.call('GET', '/admin/volunteers', undefined, { authorization: `Bearer ${two.json.token}` })).status, 200);
});
test('guessing passwords or codes is limited', async () => {
  const t = await setup();
  const login = () => t.call('POST', '/admin/login', { email: 'admin@example.test', password: 'wrong' });
  for (let i = 0; i < 10; i++) assert.equal((await login()).status, 401);
  assert.equal((await login()).status, 429);
  const guess = () => t.call('POST', '/admin/mfa', { token: `one:${ADMIN}`, factorId: 'f1', code: '000000' });
  for (let i = 0; i < 10; i++) assert.equal((await guess()).status, 401);
  assert.equal((await guess()).status, 429);
});
test('search treats % and _ as ordinary characters', async () => {
  const t = await setup();
  await t.register(adult);
  assert.equal((await t.admin('GET', '/admin/volunteers?q=%25')).json.volunteers.length, 0);
  assert.equal((await t.admin('GET', '/admin/volunteers?q=ayesha')).json.volunteers.length, 1);
  assert.equal((await t.admin('GET', '/admin/volunteers?q=0335%205101')).json.volunteers.length, 1, 'phone as people type it');
});
test('the export opens safely in a spreadsheet', async () => {
  const t = await setup();
  await t.register({ ...adult, name: '=HYPERLINK("x")' });
  const r = await t.admin('GET', '/admin/export');
  assert.match(r.headers.get('content-type')!, /text\/csv/);
  assert.ok(r.text.includes(`"'=HYPERLINK(""x"")"`));
});
test('IDs keep counting past 9999', async () => {
  const t = await setup();
  await t.db.query("select setval('volunteer_number', 10000)");
  await t.register(adult);
  assert.equal((await t.approve()).json.volunteer.code, 'SYC-26-10001');
});
test('the public database roles can read and write nothing', async () => {
  const t = await setup();
  await t.register(adult);
  for (const role of ['anon', 'authenticated']) {
    await t.db.exec(`set role ${role}`);
    for (const table of ['volunteers', 'suggestions', 'admins', 'rate_limits']) {
      await assert.rejects(t.db.query(`select * from ${table}`), /permission denied/);
      await assert.rejects(t.db.query(`delete from ${table}`), /permission denied/);
    }
    await t.db.exec('reset role');
  }
});
test('only our own website may call the API from a browser', async () => {
  const t = await setup();
  const ours = await t.call('OPTIONS', '/volunteers', undefined, { origin: 'https://syc.test' });
  assert.equal(ours.status, 204);
  assert.equal(ours.headers.get('access-control-allow-origin'), 'https://syc.test');
  assert.equal((await t.call('GET', '/volunteers', undefined, { origin: 'https://evil.test' })).headers.get('access-control-allow-origin'), null);
});
test('bad input gives a clear refusal, never a crash', async () => {
  const t = await setup();
  assert.equal((await t.call('GET', '/nothing')).status, 404);
  assert.equal((await t.call('POST', '/suggestions', 'not an object')).status, 400);
  assert.equal((await t.call('POST', '/suggestions', { message: 5 })).status, 422);
  assert.equal((await t.admin('POST', '/admin/volunteers/not-an-id', { action: 'approve' })).status, 404);
  assert.equal((await t.call('GET', '/volunteers?page=-5')).status, 200);
  assert.equal((await t.call('GET', '/volunteers?page=1e99')).status, 200);
  assert.equal((await t.register(adult, jpeg(480, 480, 900 * 1024))).status, 413);
});

test('the organiser marks a team member, who is listed first; volunteers cannot mark themselves', async () => {
  const t = await setup();
  await t.register(adult); await t.approve();
  const { token } = (await t.register({ ...adult, name: 'Zain Team', team: 'on' })).json;
  assert.equal((await t.first()).team, false);
  await t.approve();
  const v = (await t.admin('GET', '/admin/volunteers?q=Zain')).json.volunteers[0];
  await t.admin('POST', `/admin/volunteers/${v.id}`, { action: 'assign', role: 'Secretary', task: '', team: true });
  assert.deepEqual((await publicList(t)).map((x: any) => [x.name, x.team]), [['Zain Team', true], ['Ayesha Khan', false]]);
  await t.me(token, 'POST', form({ ...adult, name: 'Zain Team' }));
  assert.equal((await t.first()).team, true, 'an edit keeps the mark');
});

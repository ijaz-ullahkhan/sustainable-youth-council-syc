import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './setup.ts';

let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start(); });
after(async () => { await s.close(); });
const paths = ['', 'work/', 'work/tree-plantation/', 'volunteer/', 'volunteers/', 'donate/', 'suggestions/', 'about/', 'contact/', 'privacy/', 'profile/', 'admin/', 'memories/', 'president/'];

for (const lang of ['ur', 'en']) {
  test(`no sideways scrolling and big enough buttons (${lang})`, async () => {
    const page = await s.open(`/${lang}/`);
    for (const p of paths) {
      await page.goto(`${s.server.url}/${lang}/${p}`);
      for (const width of [320, 375, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 812 });
        const r = await page.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth,
          small: [...document.querySelectorAll<HTMLElement>('.btn,.lang,.dock a,summary,.more,input:not([type=radio]):not([type=checkbox]):not([type=file]),select')]
            .filter((e) => e.offsetParent && !e.closest('.trap') && e.offsetHeight < 44).map((e) => e.outerHTML.slice(0, 80)),
        }));
        assert.ok(r.over <= 0, `/${lang}/${p} at ${width}px is ${r.over}px too wide`);
        assert.deepEqual(r.small, [], `/${lang}/${p} at ${width}px`);
      }
    }
    assert.deepEqual(s.problems.splice(0), []);
  });
}
test('menu, language button and reading work without JavaScript', async () => {
  const page = await s.open('/en/', { js: false });
  await page.click('.menu summary');
  await page.click('.menu a[href="/en/about/"]');
  assert.match((await page.textContent('h1'))!, /About us/);
  await page.click('.lang');
  assert.equal(new URL(page.url()).pathname, '/ur/about/');
});
test('the Join button is visible on a phone without scrolling', async () => {
  for (const lang of ['ur', 'en']) {
    const page = await s.open(`/${lang}/`);
    const box = (await page.locator('.band .btn.sign').boundingBox())!;
    const dock = (await page.locator('.dock').boundingBox())!;
    assert.ok(box.y + box.height <= dock.y, `${lang}: button ends at ${box.y + box.height}, bar starts at ${dock.y}`);
  }
});
test('form pages do not jump while loading', async () => {
  for (const path of ['/en/volunteer/', '/ur/volunteer/', '/en/suggestions/', '/ur/suggestions/']) {
    const context = await s.browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as any).shift = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) (window as any).shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.route('**/_astro/*.js', async (r) => { await new Promise((d) => setTimeout(d, 1200)); await r.continue(); });
    await page.goto(s.server.url + path, { waitUntil: 'networkidle' });
    const shift = await page.evaluate(() => (window as any).shift);
    assert.ok(shift < 0.1, `${path} moved by ${shift}`);
    await context.close();
  }
});
test('without JavaScript a form cannot send details into the web address', async () => {
  for (const path of ['/en/volunteer/', '/en/suggestions/']) {
    const page = await s.open(path, { js: false });
    assert.equal(await page.isVisible('form'), true, `${path}: the form is there before scripts run, so nothing jumps`);
    assert.equal(await page.isDisabled('form button[type=submit]'), true, path);
  }
});
test('Urdu pages do not download the English font', async () => {
  const context = await s.browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const fonts: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('.woff2')) fonts.push(r.url()); });
  for (const p of paths) await page.goto(`${s.server.url}/ur/${p}`, { waitUntil: 'networkidle' });
  assert.ok(fonts.length > 0);
  assert.deepEqual(fonts.filter((f) => f.includes('anek')), []);
});
test('choices have space beside the box and normal weight', async () => {
  const page = await s.open('/en/volunteer/');
  const r = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('form .check')].filter((e) => e.offsetParent).map((e) => {
    const box = e.querySelector('input')!.getBoundingClientRect(), text = e.querySelector('span')!.getBoundingClientRect();
    return { gap: text.left - box.right, weight: getComputedStyle(e).fontWeight };
  }));
  assert.ok(r.length >= 4);
  for (const x of r) { assert.ok(x.gap >= 8, `gap ${x.gap}`); assert.equal(x.weight, '400'); }
});
test('the bottom bar does not cover the field in use', async () => {
  for (const lang of ['ur', 'en']) {
    const page = await s.open(`/${lang}/volunteer/`);
    await page.setViewportSize({ width: 375, height: 640 });
    for (let i = 0; i < 26; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement, b = e.getBoundingClientRect();
        return { id: e.id || e.textContent?.slice(0, 20), skip: !!e.closest('.dock,.pick,textarea') || e === document.body, bottom: b.bottom, bar: document.querySelector('.dock')!.getBoundingClientRect().top };
      });
      if (!r.skip) assert.ok(r.bottom <= r.bar, `${lang} ${r.id} ends at ${r.bottom}, bar at ${r.bar}`);
    }
  }
});
test('the phone menu closes with Escape and when leaving it', async () => {
  const page = await s.open('/en/');
  const isOpen = () => page.evaluate(() => (document.querySelector('.menu') as HTMLDetailsElement).open);
  await page.click('.menu summary');
  await page.keyboard.press('Escape');
  assert.equal(await isOpen(), false);
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
  await page.keyboard.press('Enter');
  assert.equal(await isOpen(), true);
  await page.focus('.band .btn');
  assert.equal(await isOpen(), false);
});
test('text at double size does not cause sideways scrolling', async () => {
  for (const lang of ['ur', 'en']) for (const p of ['', 'volunteer/', 'contact/', 'donate/', 'volunteers/']) for (const width of [320, 375]) {
    const page = await s.open(`/${lang}/`, { width });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
    await page.goto(`${s.server.url}/${lang}/${p}`);
    const r = await page.evaluate(() => ({ size: getComputedStyle(document.documentElement).fontSize, over: document.documentElement.scrollWidth - innerWidth }));
    assert.equal(r.size, '32px');
    assert.ok(r.over <= 0, `/${lang}/${p} at ${width}: ${r.over}px too wide`);
    await page.context().close();
  }
});

import { site } from '../../src/config/site.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const dist = new URL(`../../${process.env.OUT_DIR || 'dist'}/`, import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1').replaceAll('%20', ' ');
const files = (readdirSync(dist, { recursive: true }) as string[]).filter((f) => f.endsWith('.html'));
const pages = files.map((f) => ({ path: '/' + relative('.', f).split(sep).join('/').replace(/index\.html$/, ''), html: readFileSync(join(dist, f), 'utf8') }));
const localised = pages.filter((p) => /^\/(ur|en)\//.test(p.path));

test('every page exists in both languages', () => {
  const list = (l: string) => localised.filter((p) => p.path.startsWith(`/${l}/`)).map((p) => p.path.slice(3)).sort();
  assert.deepEqual(list('ur'), list('en'));
  assert.ok(list('en').length >= 17, `${list('en').length} pages`);
});
test('language, direction, one main heading and a description on every page', () => {
  for (const { path, html } of localised) {
    assert.ok(html.includes(path.startsWith('/ur/') ? '<html lang="ur" dir="rtl"' : '<html lang="en" dir="ltr"'), path);
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1, `${path} h1`);
    assert.match(html, /<meta name="description" content="[^"]{20,}/, path);
    assert.match(html, /<title>[^<]{5,}<\/title>/, path);
  }
});
test('each public page points to its other language', () => {
  for (const { path, html } of localised) {
    const other = path.startsWith('/ur/') ? path.replace('/ur/', '/en/') : path.replace('/en/', '/ur/');
    assert.ok(html.includes(`href="${other}"`), `${path} switch`);
    if (/admin|profile/.test(path)) assert.match(html, /name="robots" content="noindex/, path);
    else for (const l of ['ur', 'en', 'x-default']) assert.match(html, new RegExp(`hreflang="${l}"`), `${path} ${l}`);
  }
});
test('no broken internal links or images', () => {
  for (const { path, html } of pages)
    for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
      const f = join(dist, decodeURI(url!));
      assert.ok(existsSync(url!.endsWith('/') ? join(f, 'index.html') : f), `${path} -> ${url}`);
    }
});
test('images have a description and fixed size', () => {
  for (const { path, html } of pages)
    for (const [tag] of html.matchAll(/<img[^>]*>/g)) for (const a of [/ alt="/, / width="?\d/, / height="?\d/]) assert.match(tag, a, `${path} ${tag.slice(0, 80)}`);
});
test('donation pages show both accounts, and say when the registration details are missing', () => {
  const donate = pages.filter((x) => x.path.includes('/donate/'));
  assert.equal(donate.length, 2);
  for (const p of donate) {
    for (const n of ['03355101217', '03487843419']) assert.ok(p.html.includes(`data-copy="${n}"`), p.path + ' ' + n);
    assert.equal(p.html.includes('data-unregistered'), !site.registration.number, p.path);
  }
});
test('no inline scripts or styles, so a strict security policy can be used', () => {
  for (const { path, html } of pages) {
    assert.ok(!/<script(?![^>]*\bsrc=)(?![^>]*type="application\/(ld\+)?json")[^>]*>/.test(html), `${path} inline script`);
    assert.ok(!/<style|\sstyle="|\son\w+="/.test(html), `${path} inline style or handler`);
  }
});

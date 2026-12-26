import { test } from 'node:test';
import assert from 'node:assert/strict';
import { en } from '../src/i18n/en.ts';
import { ur } from '../src/i18n/ur.ts';
import { site, checkSite } from '../src/config/site.ts';

const shape = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
const leaves = (v: unknown, at = ''): [string, string][] =>
  typeof v === 'string' ? [[at, v]] : Object.entries(v as object).flatMap(([k, x]) => leaves(x, `${at}.${k}`));

test('Urdu and English have exactly the same pieces of text', () => assert.deepEqual(shape(ur), shape(en)));
test('no text is empty or still a placeholder', () => {
  for (const [at, s] of [...leaves(en), ...leaves(ur)]) if (/programmes.*(result|next)$/.test(at) && !s) continue; else assert.ok(s.trim() && !/\[|TODO|lorem/i.test(s), `${at}: ${s}`);
});
test('Urdu text is written in Urdu', () => {
  for (const [at, s] of leaves(ur)) if (s && !/(slug|other)$/.test(at)) assert.match(s, /[\u0600-\u06FF]/, at);
});
test('both languages state the same numbers', () => {
  const digits = (s: string) => (s.match(/\d+(?:,\d{3})*/g) ?? []).sort();
  const urdu = new Map(leaves(ur));
  for (const [at, s] of leaves(en)) assert.deepEqual(digits(urdu.get(at)!), digits(s), at);
});
test('donations are on, and every account needs a name and a number', () => {
  assert.equal(site.donations.enabled, true);
  assert.deepEqual(checkSite(site), []);
  assert.deepEqual(checkSite(site), []);
  const on = structuredClone(site);
  on.donations.enabled = true;
  on.donations.accounts[0]!.name = '';
  assert.ok(checkSite(on).some((p) => /account name/i.test(p)));
  for (const a of on.donations.accounts) a.name = 'Test';
  assert.deepEqual(checkSite(on), []);
});
test('phone numbers inside Urdu sentences are kept in the right order', () => {
  for (const [at, s] of leaves(ur)) if (/\d{4}\s\d{7}/.test(s)) assert.match(s, /\u2066\d{4}\u00a0\d{7}\u2069/, at);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { securityHeaders } from '../security-headers.ts';

test('Vercel gets the same security rules as every other host', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rule = v.headers.find((h: any) => h.source === '/(.*)');
  assert.deepEqual(Object.fromEntries(rule.headers.map((h: any) => [h.key, h.value])), securityHeaders('https://*.supabase.co'));
  assert.equal(v.trailingSlash, true);
  assert.equal(v.outputDirectory, 'dist');
});

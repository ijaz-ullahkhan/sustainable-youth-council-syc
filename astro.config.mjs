import { defineConfig } from 'astro/config';
import { writeFileSync } from 'node:fs';
import { headersFile } from './security-headers.ts';
import { site, checkSite, apiAddress } from './src/config/site.ts';

const problems = checkSite(site);
if (problems.length) throw new Error(`src/config/site.ts needs fixing:\n- ${problems.join('\n- ')}`);

// Vercel tells the build its own address. The database address comes from site.ts or from a Vercel setting.
if (process.env.VERCEL) {
  const address = process.env.PUBLIC_API_URL || site.live.api;
  if (address) process.env.PUBLIC_API_URL = apiAddress(address);
}
const onVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export default defineConfig({
  outDir: process.env.OUT_DIR || 'dist',
  site: process.env.SITE_URL || site.live.site || (onVercel ? `https://${onVercel}` : 'http://localhost:4321'),
  trailingSlash: 'always',
  build: { inlineStylesheets: 'never' },
  // Small scripts stay in files, so the security policy can forbid inline code.
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
  integrations: [{
    name: 'security-headers',
    hooks: { 'astro:build:done': ({ dir }) => writeFileSync(new URL('_headers', dir), headersFile(process.env.PUBLIC_API_URL || '/api')) },
  }],
});

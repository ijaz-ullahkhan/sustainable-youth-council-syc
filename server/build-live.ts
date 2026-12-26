// npm run build:live: builds the website for the internet into dist-live, and refuses if an address is missing.
import { spawnSync } from 'node:child_process';
import { site, checkLive } from '../src/config/site.ts';

const problems = checkLive(site.live);
if (problems.length) {
  console.error(`Not built. Fix src/config/site.ts:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
const env = { ...process.env, OUT_DIR: 'dist-live', SITE_URL: site.live.site, PUBLIC_API_URL: site.live.api };
for (const args of [['node_modules/astro/bin/astro.mjs', 'build'], ['--test', 'tests/built/pages.test.ts']]) {
  const { status } = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
  if (status) process.exit(status);
}
console.log('Ready. Upload the dist-live folder.');

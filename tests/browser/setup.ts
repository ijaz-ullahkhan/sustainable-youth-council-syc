import { chromium, type Page } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../server/start.ts';

export const admin = { email: 'admin@example.test', password: 'test-only', code: '123456' };
export const photo = fileURLToPath(new URL('../../src/assets/planting.webp', import.meta.url));

export async function start() {
  const server = await startServer({ admin });
  const browser = await chromium.launch({ channel: 'chrome' });
  const problems: string[] = [];
  const open = async (path: string, options: { width?: number; js?: boolean } = {}) => {
    const context = await browser.newContext({ viewport: { width: options.width ?? 375, height: 812 }, javaScriptEnabled: options.js ?? true, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(`${path}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`${path}: ${m.text()}`); });
    await page.goto(server.url + path);
    return page;
  };
  return { server, browser, open, problems, close: async () => { await browser.close(); await server.close(); } };
}

export async function fill(page: Page, over: { name?: string; minor?: boolean; show?: boolean } = {}) {
  await page.fill('#name', over.name ?? 'Ayesha Khan');
  await page.fill('#phone', '0335-5101217');
  await page.fill('#area', 'Dargai');
  await page.click('.extra summary');
  await page.fill('#school', 'Orbit College');
  await page.setInputFiles('#photo', photo);
  await page.check(`input[name=adult][value=${over.minor ? 'no' : 'yes'}]`);
  if (over.minor) {
    await page.fill('#guardian_name', 'Ahmad Gul');
    await page.fill('#guardian_phone', '03001234567');
    await page.check('#guardian_ok');
  }
  if (over.show !== false) await page.check('#show_public');
  await page.check('#agree');
}
export async function signIn(page: Page) {
  await page.fill('input[type=email]', admin.email);
  await page.fill('input[type=password]', admin.password);
  await page.click('button[type=submit]');
  await page.fill('#code', admin.code);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-list]');
}

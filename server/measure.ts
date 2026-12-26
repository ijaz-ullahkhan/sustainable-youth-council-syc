// Measures page weight and loading on a slow phone (slow 4G, processor slowed 4 times). Run: node server/measure.ts
import { chromium } from 'playwright-core';
import { gzipSync } from 'node:zlib';
import { startServer } from './start.ts';
import { createServer } from 'node:http';

const site = await startServer({ admin: { email: 'a', password: 'b', code: 'c' } });
// Real hosts compress text, so this does too.
const proxy = createServer(async (req, res) => {
  const r = await fetch(site.url + req.url, { method: req.method });
  const body = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') ?? '';
  const zip = /text|javascript|json|svg/.test(type);
  res.writeHead(r.status, { 'content-type': type, 'content-security-policy': r.headers.get('content-security-policy') ?? '', ...(zip ? { 'content-encoding': 'gzip' } : {}) });
  res.end(zip ? gzipSync(body) : body);
});
await new Promise<void>((d) => proxy.listen(0, '127.0.0.1', d));
const base = `http://localhost:${(proxy.address() as { port: number }).port}`;
const browser = await chromium.launch({ channel: 'chrome' });
for (const path of ['/ur/', '/en/', '/ur/volunteer/', '/en/volunteer/']) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, js = 0;
    const scripts = new Set<string>();
    cdp.on('Network.responseReceived', (e) => { if (e.type === 'Script') scripts.add(e.requestId); });
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; if (scripts.has(e.requestId)) js += e.encodedDataLength; });
    await page.addInitScript(() => {
      const w = window as any;
      w.m = { lcp: 0, cls: 0, el: '' };
      new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) { w.m.lcp = e.startTime; w.m.el = e.element?.tagName; } }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput) w.m.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(base + path, { waitUntil: 'networkidle' });
    runs.push({ ...(await page.evaluate(() => (window as any).m)), bytes, js });
    await context.close();
  }
  runs.sort((a, b) => a.lcp - b.lcp);
  const m = runs[1]!;
  console.log(path.padEnd(18), `${Math.round(m.bytes / 1024)} KB, scripts ${(m.js / 1024).toFixed(1)} KB, main content ${(m.lcp / 1000).toFixed(2)} s (${m.el}), layout shift ${Math.max(...runs.map((r) => r.cls)).toFixed(3)}`);
}
await browser.close();
proxy.closeAllConnections(); proxy.close();
await site.close();

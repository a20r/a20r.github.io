import { chromium } from './serve.mjs';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], proxy: proxy ? { server: proxy } : undefined });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: false });
const page = await ctx.newPage();
const log = [];
page.on('pageerror', (e) => log.push('pageerror ' + e.message));
page.on('response', (r) => { if (r.status() >= 400) log.push(r.status() + ' ' + r.url()); });
try {
  await page.goto('https://a20r.github.io/previews/pr-8/bike/preview.html', { timeout: 60000 });
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  console.log('ready=', await page.evaluate(() => window.__ready), '|', await page.textContent('#status'));
  await page.screenshot({ path: '../shots/preview_live.png' });
} catch (e) { console.log('FAILED', e.message.split('\n')[0]); }
console.log(log.slice(0, 8));
await browser.close();

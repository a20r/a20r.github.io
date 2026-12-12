import { chromium } from './serve.mjs';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], proxy: proxy ? { server: proxy } : undefined });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const log = [];
page.on('pageerror', (e) => log.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.type() + ' ' + m.text().slice(0, 200)); });
page.on('response', (r) => { if (r.status() >= 400) log.push(r.status() + ' ' + r.url()); });
try {
  await page.goto('https://a20r.github.io/previews/pr-8/bike/', { timeout: 60000 });
  await page.waitForFunction(() => window.bikeApp && window.bikeApp.bike, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  const info = await page.evaluate(() => {
    const a = window.bikeApp;
    const before = a.sim.telemetry.forkTravel;
    a.actions.bounce('fork');
    return { mode: a.sim.mode ?? a.settings?.mode, parts: a.parts.ids.length, forkBefore: before, built: a.bike.built ?? null, missing: a.bike.missing ?? null };
  });
  await page.waitForTimeout(4000);
  const after = await page.evaluate(() => ({ fork: window.bikeApp.sim.telemetry.forkTravel, faults: window.bikeApp.sim.telemetry.faults ?? null, fps: window.bikeApp.stats.fps }));
  console.log('ready', JSON.stringify(info), JSON.stringify(after));
  await page.screenshot({ path: '../shots/app_live.png' });
} catch (e) { console.log('FAILED', e.message.split('\n')[0]); }
console.log(log.slice(0, 10));
await browser.close();

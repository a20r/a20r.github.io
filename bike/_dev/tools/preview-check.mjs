import { startServer, launch, openPage } from './serve.mjs';
const srv = await startServer();
const browser = await launch();
for (const [name, opts] of [['desktop', { width: 1400, height: 900 }], ['phone', { device: 'iPhone 14' }]]) {
  const { page, log } = await openPage(browser, srv.url + '/bike/preview.html', opts);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const status = await page.textContent('#status');
  await page.screenshot({ path: `../shots/preview_${name}.png` });
  console.log(name, 'ready=', await page.evaluate(() => window.__ready), '|', status);
  console.log('  log:', log.filter((l) => !/fork\.js|cockpit\.js|brakes\.js/.test(l)).slice(0, 8));
  await page.context().close();
}
await browser.close(); srv.close();

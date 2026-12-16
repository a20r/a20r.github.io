import { startServer, launch, openPage } from './serve.mjs';
const srv = await startServer();
const browser = await launch();
for (const [name, opts] of [['desktop', { width: 1400, height: 900 }], ['phone', { device: 'iPhone 14' }]]) {
  const { page, log } = await openPage(browser, srv.url + '/bike/index.html', opts);
  let ready = false;
  try {
    await page.waitForFunction(() => window.bikeApp && window.bikeApp.bike, null, { timeout: 90000 });
    ready = true;
  } catch (e) { console.log(name, 'not ready:', e.message.split('\n')[0]); }
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `../shots/app_${name}.png` });
  console.log(name, 'ready=', ready, 'log:', log.slice(0, 10));
  await page.context().close();
}
await browser.close(); srv.close();

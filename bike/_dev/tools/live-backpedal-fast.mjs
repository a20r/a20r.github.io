// Deployed preview: drag the right pedal backward 1.5 turns, then forward 1 turn, with real mouse events.
import { chromium } from './serve.mjs';
import { frames, project } from '../work/appcore/lib.mjs';
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], proxy: proxy ? { server: proxy } : undefined });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const log = [];
page.on('pageerror', (e) => log.push('pageerror ' + e.message));
page.on('response', (r) => { if (r.status() >= 400) log.push(r.status() + ' ' + r.url()); });
try {
  await page.goto('https://a20r.github.io/previews/pr-8/bike/?dpr=1', { timeout: 60000 });
  await page.waitForFunction(() => window.bikeApp && window.bikeApp.bike, null, { timeout: 120000 });
  await page.evaluate(() => window.bikeApp.ready);
  const state = () => page.evaluate(() => { const a = window.bikeApp, t = a.sim.telemetry; return { x: a.sim.base.p[0], crank: a.sim.q.crank, wheel: a.sim.q.rearWheel, clicks: t.freewheel.clicks, time: a.sim.time }; });
  await page.evaluate(() => { const a = window.bikeApp; a.setMode('upright'); a.set('tool', 'drag'); a.view('drive'); a.camera.snap(); });
  await frames(page, 4);
  const circle = async (label, dir, turns, shot, per = 40, off = 0) => {
    const a = await state();
    const p = await project(page, 'pedalR', [0, 0, 0.06]);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    let maxShift = 0, r = 0, a0 = 0;
    const steps = Math.round(turns * per);
    for (let i = 1; i <= steps; i++) {
      const bb = await project(page, 'frame', [0, 0, 0.06]);
      if (i === 1) { const p0 = await project(page, 'pedalR', [0, 0, 0.06]); r = Math.hypot(p0.x - bb.x, p0.y - bb.y); a0 = Math.atan2(p0.y - bb.y, p0.x - bb.x); }
      const ang = a0 + dir * (i / per) * 2 * Math.PI;
      await page.mouse.move(bb.x + off + r * Math.cos(ang), bb.y + r * Math.sin(ang));
      await frames(page, 1);
      const st = await state();
      maxShift = Math.max(maxShift, Math.abs(st.x - a.x));
      if (shot && i === Math.round(steps / 2)) await page.screenshot({ path: `../shots/${shot}` });
    }
    await page.mouse.up();
    await frames(page, 2);
    const b = await state();
    console.log(label, JSON.stringify({ simSeconds: +(b.time - a.time).toFixed(2), dx_mm: +(1000 * (b.x - a.x)).toFixed(3), maxShift_mm: +(1000 * maxShift).toFixed(3), crank_rad: +(b.crank - a.crank).toFixed(2), rearWheel_rad: +(b.wheel - a.wheel).toFixed(4), clicks: b.clicks - a.clicks }));
  };
  // quarter speed: the sim advances a quarter as far per frame, so the same hand motion is four times faster in sim time
  await page.evaluate(() => window.bikeApp.set('timeScale', 0.25));
  await circle('live 1/4 speed, backward, 30 deg per frame:', -1, 3, null, 12);
  await page.waitForTimeout(500);
  await circle('live 1/4 speed, backward, 60 deg per frame:', -1, 3, null, 6);
  await page.waitForTimeout(500);
  await circle('live 1/4 speed, backward, 90 deg per frame:', -1, 3, null, 4);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.bikeApp.set('timeScale', 1));
  await circle('live full speed, backward, 90 deg per frame:', -1, 3, null, 4);
  await page.waitForTimeout(500);
  await circle('live full speed, backward, 120 deg per frame:', -1, 4, null, 3);
} catch (e) { console.log('FAILED', e.message.split('\n')[0]); }
console.log('log', JSON.stringify(log.slice(0, 8)));
await browser.close();

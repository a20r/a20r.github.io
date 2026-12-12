#!/usr/bin/env node
// Render the bike (or some part modules) in the dev viewer and save a PNG.
//   node shot.mjs --out /path/x.png [--parts frame,swingarm] [--cam az,el,dist] [--target x,y,z]
//                 [--q swingarm:0.1,steer:0.4] [--act brakeFront:1] [--size 1600x1000] [--fov 32]
//                 [--noplaceholder] [--bg '#ffffff'] [--ground 0]
// cam: azimuth degrees (0 = looking at the drive side, 90 = from the front), elevation degrees, distance m.
import { startServer, launch, openPage } from './serve.mjs';
const args = {}; const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { const k = argv[i].slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1'; args[k] = v; } }
const [w, h] = (args.size || '1600x1000').split('x').map(Number);
const out = args.out || '/tmp/claude-0/s/474607683141/scratchpad/shots/shot.png';
const qs = new URLSearchParams();
for (const k of ['parts', 'cam', 'target', 'q', 'act', 'fov', 'bg', 'ground', 'noplaceholder']) if (args[k] !== undefined) qs.set(k, args[k]);
const srv = await startServer(); const browser = await launch();
try {
  const { page, log } = await openPage(browser, `${srv.url}/dev/viewer.html?${qs}`, { width: w, height: h });
  await page.waitForFunction('window.__ready !== undefined', { timeout: 60000 });
  const stats = await page.evaluate('window.__stats');
  await page.screenshot({ path: out });
  const quiet = (l) => /src\/model\/\w+\.js/.test(l) && /404|requestfailed|not available/.test(l) || l.includes('Failed to load resource');
  const shown = log.filter((l) => !quiet(l));
  if (stats) delete stats.warnings;
  console.log(JSON.stringify({ out, ready: await page.evaluate('window.__ready'), stats }));
  if (shown.length) console.log('PAGE LOG:\n' + shown.join('\n'));
} finally { await browser.close(); srv.close(); }

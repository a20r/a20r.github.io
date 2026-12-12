// Static server for the repo plus the scratch dev pages, and a headless
// Chromium launcher with software WebGL. Import from other scripts.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
export const { chromium, devices } = require('playwright');
export const ROOT = '/home/user/a20r.github.io';
export const SCRATCH = '/tmp/claude-0/s/474607683141/scratchpad';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
export async function startServer() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    let f = u.startsWith('/dev/') ? path.join(SCRATCH, 'dev', u.slice(5)) : path.join(ROOT, u);
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT) && !f.startsWith(SCRATCH) || !fs.existsSync(f)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}
export async function launch() {
  return chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}
// Opens a page and collects console errors/warnings into `log`.
export async function openPage(browser, url, { width = 1600, height = 1000, device = null, log = [] } = {}) {
  const ctx = await browser.newContext(device ? { ...devices[device] } : { viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || (m.type() === 'warning' && !t.includes('GPU stall') && !t.includes('GL Driver'))) log.push(`[${m.type()}] ${t}`); });
  page.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => log.push(`[requestfailed] ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) log.push(`[http ${r.status()}] ${r.url()}`); });
  await page.goto(url);
  return { page, ctx, log };
}

// Minimum distance and surface crossings between the bottle cage and every other mesh, per pose.
//   node clear.mjs '[{"swingarm":0},{"swingarm":0.1909}]' [maxReport_mm=60]
import { startServer, launch, openPage } from '/tmp/claude-0/s/474607683141/scratchpad/tools/serve.mjs';

const poses = JSON.parse(process.argv[2] || '[{}]');
const maxReport = Number(process.argv[3] || 60);
const only = process.argv[4] || '';
const srv = await startServer();
const browser = await launch();
try {
  const { page, log } = await openPage(browser, `${srv.url}/dev/viewer.html?ground=0`, { width: 400, height: 300 });
  await page.waitForFunction('window.__ready !== undefined', { timeout: 120000 });
  const res = await page.evaluate(async ({ poses, maxReport, only }) => {
    const onlyRe = only ? new RegExp(only) : null;
    const THREE = window.THREE;
    const { makeState, identify } = await import('/bike/src/model/bike.js');
    const bike = window.__bike;
    const R = maxReport / 1000;
    const tris = (mesh) => {
      const g = mesh.geometry;
      const p = g.attributes.position;
      const idx = g.index;
      const n = idx ? idx.count : p.count;
      const v = new THREE.Vector3();
      const m = mesh.matrixWorld;
      const im = mesh.isInstancedMesh ? new THREE.Matrix4() : null;
      const inst = mesh.isInstancedMesh ? mesh.count : 1;
      const all = new Float64Array(n * 3 * inst);
      for (let k = 0; k < inst; k++) {
        for (let i = 0; i < n; i++) {
          const vi = idx ? idx.getX(i) : i;
          v.fromBufferAttribute(p, vi);
          if (im) { mesh.getMatrixAt(k, im); v.applyMatrix4(im); }
          v.applyMatrix4(m);
          all[(k * n + i) * 3] = v.x; all[(k * n + i) * 3 + 1] = v.y; all[(k * n + i) * 3 + 2] = v.z;
        }
      }
      return all;
    };
    const segTri = (p, q, a, b, c, eps) => {
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
      const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
      if (Math.abs(det) < 1e-18) return null;
      const f = 1 / det;
      const s = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
      if (u < eps || u > 1 - eps) return null;
      const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
      const v = f * (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]);
      if (v < eps || u + v > 1 - eps) return null;
      const t = f * (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]);
      if (t < eps || t > 1 - eps) return null;
      return [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
    };
    const ptTri = (p, a, b, c) => {
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
      const d1 = dot(ab, ap), d2 = dot(ac, ap);
      if (d1 <= 0 && d2 <= 0) return a;
      const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
      const d3 = dot(ab, bp), d4 = dot(ac, bp);
      if (d3 >= 0 && d4 <= d3) return b;
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]; }
      const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      const d5 = dot(ab, cp), d6 = dot(ac, cp);
      if (d6 >= 0 && d5 <= d6) return c;
      const vb = d5 * d2 - d1 * d6;
      if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]; }
      const va = d3 * d6 - d5 * d4;
      if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; }
      const den = 1 / (va + vb + vc);
      const v = vb * den, w = vc * den;
      return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
    };
    // triangle soup with per-triangle bounds
    const soup = (t, keep) => {
      const out = [];
      for (let i = 0; i < t.length; i += 9) {
        const lo = [Math.min(t[i], t[i + 3], t[i + 6]), Math.min(t[i + 1], t[i + 4], t[i + 7]), Math.min(t[i + 2], t[i + 5], t[i + 8])];
        const hi = [Math.max(t[i], t[i + 3], t[i + 6]), Math.max(t[i + 1], t[i + 4], t[i + 7]), Math.max(t[i + 2], t[i + 5], t[i + 8])];
        if (keep && !keep(lo, hi)) continue;
        out.push({ a: [t[i], t[i + 1], t[i + 2]], b: [t[i + 3], t[i + 4], t[i + 5]], c: [t[i + 6], t[i + 7], t[i + 8]], lo, hi });
      }
      return out;
    };
    const boxDist2 = (p, lo, hi) => {
      let s = 0;
      for (let k = 0; k < 3; k++) { const d = p[k] < lo[k] ? lo[k] - p[k] : p[k] > hi[k] ? p[k] - hi[k] : 0; s += d * d; }
      return s;
    };
    const out = [];
    for (const q of poses) {
      const state = makeState(q);
      bike.apply(state);
      bike.root.updateMatrixWorld(true);
      const frameInv = bike.bodies.frame.matrixWorld.clone().invert();
      const cageMeshes = [];
      const all = [];
      bike.root.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const id = identify(o);
        if (id.label === 'Bottle cage') cageMeshes.push(o); else all.push({ o, id });
      });
      const cageBox = new THREE.Box3();
      cageMeshes.forEach((m) => cageBox.expandByObject(m));
      const wide = cageBox.clone().expandByScalar(R);
      const cage = [];
      cageMeshes.forEach((m) => { for (const t of soup(tris(m))) cage.push(t); });
      const cageVerts = [];
      { const seenC = new Set(); for (const c of cage) for (const p of [c.a, c.b, c.c]) { const k = `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`; if (!seenC.has(k)) { seenC.add(k); cageVerts.push(p); } } }
      let shockRoot = null;
      bike.root.traverse((o) => { if (o.name === 'shock') shockRoot = o; });
      const can = shockRoot.children.find((c) => c.name === 'shock-can');
      const head = shockRoot.children.find((c) => c.name === 'shock-head');
      const canInv = can.matrixWorld.clone().invert();
      const headInv = head.matrixWorld.clone().invert();
      const v3 = new THREE.Vector3();
      const shockPart = (o, p) => {
        const mat = o.material.name || o.material.type;
        if (o.parent === can) {
          if (/ano/.test(mat)) { v3.set(p[0], p[1], p[2]).applyMatrix4(canInv); return v3.y < 0.08 ? 'shock: valve cap' : 'shock: air can'; }
          return 'shock: air can';
        }
        if (o.parent === head) {
          v3.set(p[0], p[1], p[2]).applyMatrix4(headInv);
          const rad = Math.hypot(v3.x, v3.z);
          if (/gloss/i.test(mat)) return rad > 0.02 ? 'shock: mode lever' : 'shock: damper body';
          if (/rubber/i.test(mat)) return 'shock: damper body';
          return 'shock: damper head and knobs';
        }
        return 'shock: other';
      };
      const groups = new Map();
      const rec = (key) => { let r = groups.get(key); if (!r) groups.set(key, r = { key, min: Infinity, a: null, b: null, crossings: 0 }); return r; };
      for (const { o, id } of all) {
        const isShock = o.parent === can || o.parent === head;
        const base = `${id.body}/${id.part}/${id.label || ''}/${o.material.name || o.material.type}`;
        if (onlyRe && !onlyRe.test(base)) continue;
        const b = new THREE.Box3().setFromObject(o);
        if (!b.intersectsBox(wide)) continue;
        const ot = soup(tris(o), (lo, hi) => !(hi[0] < wide.min.x || lo[0] > wide.max.x || hi[1] < wide.min.y || lo[1] > wide.max.y || hi[2] < wide.min.z || lo[2] > wide.max.z));
        // other vertices against cage triangles
        const seen = new Set();
        const cLo = [cageBox.min.x, cageBox.min.y, cageBox.min.z], cHi = [cageBox.max.x, cageBox.max.y, cageBox.max.z];
        for (const t of ot) {
          for (const p of [t.a, t.b, t.c]) {
            const k = `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            const r = rec(isShock ? shockPart(o, p) : base);
            let best = Math.min(r.min, R);
            let b2 = best * best;
            if (boxDist2(p, cLo, cHi) >= b2) continue;
            for (const c of cage) {
              if (boxDist2(p, c.lo, c.hi) >= b2) continue;
              const cp = ptTri(p, c.a, c.b, c.c);
              const d = Math.hypot(cp[0] - p[0], cp[1] - p[1], cp[2] - p[2]);
              if (d < best) { best = d; b2 = d * d; r.min = d; r.a = p; r.b = cp; }
            }
          }
        }
        // cage vertices against other triangles, and crossings
        for (const t of ot) {
          const key = isShock ? shockPart(o, t.a) : base;
          const r = rec(key);
          let gap = Math.min(r.min, R);
          let s0 = 0;
          for (let k = 0; k < 3; k++) { const d = cLo[k] > t.hi[k] ? cLo[k] - t.hi[k] : t.lo[k] > cHi[k] ? t.lo[k] - cHi[k] : 0; s0 += d * d; }
          if (s0 >= gap * gap) continue;
          for (const p of cageVerts) {
            if (boxDist2(p, t.lo, t.hi) >= gap * gap) continue;
            const cp = ptTri(p, t.a, t.b, t.c);
            const d = Math.hypot(cp[0] - p[0], cp[1] - p[1], cp[2] - p[2]);
            if (d < gap) { gap = d; r.min = d; r.a = cp; r.b = p; }
          }
          if (s0 === 0) {
            for (const c of cage) {
              if (c.lo[0] > t.hi[0] || t.lo[0] > c.hi[0] || c.lo[1] > t.hi[1] || t.lo[1] > c.hi[1] || c.lo[2] > t.hi[2] || t.lo[2] > c.hi[2]) continue;
              const eps = 1e-6;
              if (segTri(t.a, t.b, c.a, c.b, c.c, eps) || segTri(t.b, t.c, c.a, c.b, c.c, eps) || segTri(t.c, t.a, c.a, c.b, c.c, eps)
                || segTri(c.a, c.b, t.a, t.b, t.c, eps) || segTri(c.b, c.c, t.a, t.b, t.c, eps) || segTri(c.c, c.a, t.a, t.b, t.c, eps)) r.crossings++;
            }
          }
        }
      }
      const toFrame = (p) => { v3.set(p[0], p[1], p[2]).applyMatrix4(frameInv); return [v3.x, v3.y, v3.z].map((x) => Math.round(x * 10000) / 10); };
      const rows = [...groups.values()].filter((r) => r.min < R).map((r) => ({ part: r.key, min_mm: Math.round(r.min * 10000) / 10, crossings: r.crossings, partAt: toFrame(r.a), cageAt: toFrame(r.b) }));
      rows.sort((a, b) => a.min_mm - b.min_mm);
      out.push({ q, cageTris: cage.length, rows });
    }
    return out;
  }, { poses, maxReport, only });
  for (const r of res) {
    console.log(`\n=== ${JSON.stringify(r.q)}  cage tris ${r.cageTris}`);
    for (const row of r.rows) console.log(JSON.stringify(row));
  }
  if (log.length) console.log('PAGE LOG:\n' + log.join('\n'));
} finally { await browser.close(); srv.close(); }

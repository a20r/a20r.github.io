// Everything rigid with body "frame": tubes, brazing, gusset, headset cups, collar, badge, decals, cage.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const Z = new THREE.Vector3(0, 0, 1);
const UV_PER_M = 8; // the steel noise texture repeats every 125 mm
const CREAM = '#f1e8cf';

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
// Profile along a row of overlapping braze puddles: round tops, sharp valleys.
const ripple = (x) => Math.pow(Math.abs(Math.sin(Math.PI * x)), 0.6);

// Unit vectors e1, e2 perpendicular to d with e1 nearest to ref and e1 x e2 = d.
function basis(d, ref = Z) {
  const e1 = ref.clone().addScaledVector(d, -ref.dot(d)).normalize();
  return [e1, new THREE.Vector3().crossVectors(d, e1)];
}

// Catmull-Rom interpolation of a table [[x, y], ...] with ascending x.
function curve1(table) {
  const slope = (k) => {
    const a = table[Math.max(k - 1, 0)];
    const b = table[Math.min(k + 1, table.length - 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  return (x) => {
    let i = 0;
    while (i < table.length - 2 && x > table[i + 1][0]) i++;
    const [x0, y0] = table[i];
    const [x1, y1] = table[i + 1];
    const h = x1 - x0;
    const t = Math.min(1, Math.max(0, (x - x0) / h));
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * slope(i + 1);
  };
}

// Grid surface: fill(i, j, P, N, T) writes each vertex, faces point along dP/dj x dP/di, loops weld the seam shading.
function gridGeo(ni, nj, fill, { normals = false, loopI = false, loopJ = false } = {}) {
  const cols = nj + 1;
  const count = (ni + 1) * cols;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const T = new THREE.Vector2();
  for (let i = 0, k = 0; i <= ni; i++) {
    for (let j = 0; j <= nj; j++, k++) {
      N.set(0, 0, 0);
      T.set(0, 0);
      fill(i, j, P, N, T);
      pos[k * 3] = P.x;
      pos[k * 3 + 1] = P.y;
      pos[k * 3 + 2] = P.z;
      nor[k * 3] = N.x;
      nor[k * 3 + 1] = N.y;
      nor[k * 3 + 2] = N.z;
      uv[k * 2] = T.x;
      uv[k * 2 + 1] = T.y;
    }
  }
  const idx = [];
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const a = i * cols + j;
      idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (!normals) {
    g.computeVertexNormals();
    const weld = (a, b) => {
      N.set(nor[a * 3] + nor[b * 3], nor[a * 3 + 1] + nor[b * 3 + 1], nor[a * 3 + 2] + nor[b * 3 + 2]).normalize();
      for (const k of [a, b]) {
        nor[k * 3] = N.x;
        nor[k * 3 + 1] = N.y;
        nor[k * 3 + 2] = N.z;
      }
    };
    if (loopJ) for (let i = 0; i <= ni; i++) weld(i * cols, i * cols + nj);
    if (loopI) for (let j = 0; j <= nj; j++) weld(j, ni * cols + j);
  }
  return g;
}

function flip(g) {
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const t = idx[i + 1];
    idx[i + 1] = idx[i + 2];
    idx[i + 2] = t;
  }
  const n = g.attributes.normal.array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}

// Reverse the winding if the surface faces away from `out` at a vertex.
function faceOut(g, vertex, out) {
  const n = g.attributes.normal;
  if (n.getX(vertex) * out.x + n.getY(vertex) * out.y + n.getZ(vertex) * out.z < 0) flip(g);
  return g;
}

// A cylinder is { c: axis point, a: unit axis, r, lo?, hi? }; lo/hi bound it along the axis from c.
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

// Parameters [enter, exit] at which the line p + t * dir crosses the cylinder.
function lineCyl(p, dir, cyl) {
  const w = tmpA.copy(p).sub(cyl.c);
  w.addScaledVector(cyl.a, -w.dot(cyl.a));
  const d = tmpB.copy(dir).addScaledVector(cyl.a, -dir.dot(cyl.a));
  const A = d.lengthSq();
  if (A < 1e-12) return null;
  const B = w.dot(d);
  const disc = B * B - A * (w.lengthSq() - cyl.r * cyl.r);
  if (disc < 0) return null;
  const q = Math.sqrt(disc);
  return [(-B - q) / A, (-B + q) / A];
}

// Where a line walking along dir from p first meets one of the cylinders.
function firstHit(p, dir, cyls) {
  let best = null;
  for (const c of cyls) {
    const roots = lineCyl(p, dir, c);
    if (!roots || roots[1] <= 0) continue;
    let t = Math.max(roots[0], 0);
    if (c.lo !== undefined) {
      const h0 = tmpA.copy(p).sub(c.c).dot(c.a);
      const da = dir.dot(c.a);
      const h = h0 + t * da;
      // entering beyond the end of a finite tube: stop at its end plane instead
      if (h < c.lo && da > 1e-6) t = (c.lo - h0) / da;
      else if (h > c.hi && da < -1e-6) t = (c.hi - h0) / da;
      if (t > roots[1]) continue;
    }
    if (!best || t < best.t) best = { t, cyl: c };
  }
  if (!best) {
    // grazing miss: use the point of closest approach to the first cylinder
    const c = cyls[0];
    const w = tmpA.copy(p).sub(c.c);
    w.addScaledVector(c.a, -w.dot(c.a));
    const d = tmpB.copy(dir).addScaledVector(c.a, -dir.dot(c.a));
    best = { t: Math.max(0, -w.dot(d) / Math.max(d.lengthSq(), 1e-12)), cyl: c, miss: true };
  }
  return best;
}

// Distance of P from the cylinder axis; writes the outward radial unit vector.
function radial(P, cyl, out) {
  out.copy(P).sub(cyl.c);
  out.addScaledVector(cyl.a, -out.dot(cyl.a));
  const len = out.length();
  if (len > 1e-9) out.multiplyScalar(1 / len);
  return len;
}

const tmpR = new THREE.Vector3();
function pushOut(P, cyl, minR) {
  const len = radial(P, cyl, tmpR);
  if (len < minR) P.addScaledVector(tmpR, minR - len);
}

// Per-angle end positions of a tube about o + s * d cut to fit the cylinders it runs into along sign * d.
function miter(o, d, r, cyls, sign, n, sink = 0.0008) {
  const [e1, e2] = basis(d);
  const dir = d.clone().multiplyScalar(sign);
  const p = new THREE.Vector3();
  const out = new Float32Array(n);
  for (let j = 0; j < n; j++) {
    const th = (j / n) * TAU;
    p.copy(o).addScaledVector(e1, r * Math.cos(th)).addScaledVector(e2, r * Math.sin(th));
    out[j] = sign * (firstHit(p, dir, cyls).t + sink);
  }
  return out;
}

// Round tube about o + s * d whose surface line at angle j runs from s0[j] to s1[j], so the ends follow miters.
function tubeGeo(o, d, r, s0, s1, n) {
  const [e1, e2] = basis(d);
  return gridGeo(1, n, (i, j, P, N, T) => {
    const th = ((j % n) / n) * TAU;
    N.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th));
    const s = (i ? s1 : s0)[j % n];
    P.copy(o).addScaledVector(N, r).addScaledVector(d, s);
    T.set(s * UV_PER_M, j / n);
  }, { normals: true });
}

// Tube of varying radius along a planar path of { p, t } samples; `last` supplies a final mitered ring.
function sweepGeo(pts, radius, n, last = null) {
  let len = 0;
  const arc = pts.map((q, i) => (len += i ? q.p.distanceTo(pts[i - 1].p) : 0));
  const rows = pts.length - 1 + (last ? 1 : 0);
  const e2 = new THREE.Vector3();
  return gridGeo(rows, n, (i, j, P, N, T) => {
    if (i >= pts.length) {
      P.copy(last[j % n]);
      T.set((len + 0.02) * UV_PER_M, j / n);
      return;
    }
    const q = pts[i];
    const th = ((j % n) / n) * TAU;
    e2.crossVectors(q.t, Z);
    P.copy(q.p).addScaledVector(Z, radius[i] * Math.cos(th)).addScaledVector(e2, radius[i] * Math.sin(th));
    T.set(arc[i] * UV_PER_M, j / n);
  }, { loopJ: true });
}

// Brazed fillet where a branch tube (o + s * d, walking along d) meets `cyls`: a ribbed band bridging the joint.
function filletGeo({ o, d, r, cyls, avoid = [], leg, foot = leg, pitch = 0.0046, amp = 0.0013, bulge = 0.0013, beta = 1, across = 7, perRib = 6, zLimit = 0, eps = 0.00035 }) {
  const [e1, e2] = basis(d);
  const branch = { c: o, a: d, r };
  const p = new THREE.Vector3();
  const trace = (n) => {
    const out = [];
    for (let j = 0; j < n; j++) {
      const th = (j / n) * TAU;
      const nb = e1.clone().multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th));
      p.copy(o).addScaledVector(nb, r);
      const hit = firstHit(p, d, cyls);
      out.push({ nb, I: p.clone().addScaledVector(d, hit.t), cyl: hit.cyl });
    }
    return out;
  };
  const seam = (s) => s.reduce((sum, q, j) => sum + q.I.distanceTo(s[(j + 1) % s.length].I), 0);
  const ribs = Math.max(8, Math.round(seam(trace(96)) / pitch));
  const n = ribs * perRib;
  const s = trace(n);

  const nm = new THREE.Vector3();
  const tau = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const q = s[j];
    tau.copy(s[(j + 1) % n].I).sub(s[(j + n - 1) % n].I);
    radial(q.I, q.cyl, nm);
    // direction along the main tube surface, square to the seam, away from the branch
    const w = new THREE.Vector3().crossVectors(tau, nm);
    if (w.lengthSq() < 1e-14) w.copy(q.nb).addScaledVector(nm, -q.nb.dot(nm));
    w.normalize();
    if (w.dot(q.nb) < 0) w.negate();
    q.A = q.I.clone().addScaledVector(d, -leg).addScaledVector(q.nb, eps);
    q.C = q.I.clone().addScaledVector(w, foot);
    const len = radial(q.C, q.cyl, nm);
    q.C.addScaledVector(nm, q.cyl.r + eps - len);
    if (q.cyl.lo !== undefined) {
      const h = tmpA.copy(q.C).sub(q.cyl.c).dot(q.cyl.a);
      const hc = Math.min(q.cyl.hi - 0.0005, Math.max(q.cyl.lo + 0.0005, h));
      q.C.addScaledVector(q.cyl.a, hc - h);
    }
    for (const c of cyls) if (c !== q.cyl) pushOut(q.C, c, c.r + eps);
    const M = q.A.clone().add(q.C).multiplyScalar(0.5);
    q.out = M.clone().sub(q.I);
    if (q.out.lengthSq() < 1e-12) q.out.copy(q.nb);
    q.out.normalize();
    q.Q = q.I.clone().lerp(M, beta);
  }

  const g = gridGeo(n, across, (i, k, P, N, T) => {
    const q = s[i % n];
    const t = k / across;
    P.copy(q.A).multiplyScalar((1 - t) * (1 - t)).addScaledVector(q.Q, 2 * t * (1 - t)).addScaledVector(q.C, t * t);
    const phase = (i / n) * ribs;
    const env = Math.pow(Math.sin(Math.PI * t), 0.5);
    P.addScaledVector(q.out, (bulge + amp * ripple(phase + 0.25 * (2 * t - 1) * (2 * t - 1))) * env);
    pushOut(P, branch, r + eps);
    for (const c of cyls) pushOut(P, c, c.r + eps);
    for (const c of avoid) pushOut(P, c, c.r + eps);
    if (zLimit) P.z = Math.min(zLimit, Math.max(-zLimit, P.z));
    T.set(phase, t);
  }, { loopI: true });
  return faceOut(g, Math.floor(across / 2), s[0].out);
}

// Ribbed braze run along `path` ([{ p, n }], n = surface normal): a half-round bead that pulses once per rib.
function beadGeo(path, { width, height, pitch = 0.0048, sink = 0.0007, taper = [0.006, 0.014], perRib = 6, arc = 6 }) {
  let len = 0;
  const at = path.map((q, i) => (len += i ? q.p.distanceTo(path[i - 1].p) : 0));
  const ribs = Math.max(2, Math.round(len / pitch));
  const n = ribs * perRib;
  const pts = [];
  for (let i = 0, k = 0; i <= n; i++) {
    const sl = (len * i) / n;
    while (k < path.length - 2 && sl > at[k + 1]) k++;
    const t = (sl - at[k]) / (at[k + 1] - at[k]);
    pts.push({ p: path[k].p.clone().lerp(path[k + 1].p, t), n: path[k].n.clone().lerp(path[k + 1].n, t).normalize() });
  }
  const tan = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    tan.copy(pts[Math.min(i + 1, n)].p).sub(pts[Math.max(i - 1, 0)].p).normalize();
    pts[i].b = new THREE.Vector3().crossVectors(tan, pts[i].n).normalize();
  }
  const g = gridGeo(n, arc, (i, k, P, N, T) => {
    const q = pts[i];
    const sl = (len * i) / n;
    const sc = 0.1 + 0.9 * Math.min(smooth(sl / taper[0]), smooth((len - sl) / taper[1]));
    const al = (Math.PI * k) / arc;
    const sn = Math.sin(al);
    const rip = ripple((i / n) * ribs - 0.3 * (1 - sn));
    P.copy(q.p)
      .addScaledVector(q.b, 0.5 * width * (0.9 + 0.1 * rip) * sc * Math.cos(al))
      .addScaledVector(q.n, height * (0.55 + 0.45 * rip) * sc * sn - sink);
    T.set((i / n) * ribs, k / arc);
  });
  const mid = Math.floor(n / 2);
  return faceOut(g, mid * (arc + 1) + Math.floor(arc / 2), pts[mid].n);
}

// Flat band with rounded edges swept along [{ p, n }] (n = face normal); the ends close so a free tip looks finished.
function ribbonGeo(path, width, thick) {
  const sec = [];
  const cr = thick * 0.48;
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 0.25], [-1, -1, 0.5], [1, -1, 0.75]]) {
    for (let k = 0; k <= 3; k++) {
      const a = (a0 + (k / 3) * 0.25) * TAU;
      sec.push([sx * (width / 2 - cr) + cr * Math.cos(a), sy * (thick / 2 - cr) + cr * Math.sin(a)]);
    }
  }
  const m = path.length;
  const tan = new THREE.Vector3();
  const frames = path.map((q, i) => {
    tan.copy(path[Math.min(i + 1, m - 1)].p).sub(path[Math.max(i - 1, 0)].p).normalize();
    const b = new THREE.Vector3().crossVectors(tan, q.n).normalize();
    return { p: q.p, n: new THREE.Vector3().crossVectors(b, tan).normalize(), b };
  });
  const g = gridGeo(m + 1, sec.length, (i, j, P, N, T) => {
    const q = frames[Math.min(Math.max(i - 1, 0), m - 1)];
    const end = i === 0 || i === m + 1;
    const [sb, sn] = sec[j % sec.length];
    P.copy(q.p);
    if (!end) P.addScaledVector(q.b, sb).addScaledVector(q.n, sn);
    T.set(i / (m + 1), j / sec.length);
  }, { loopJ: true });
  const mid = Math.floor(m / 2) + 1;
  return faceOut(g, mid * (sec.length + 1) + 2, frames[mid - 1].n);
}

function lathe(profile, segments = 48) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

// Move a geometry modelled about +Y so its origin sits at `at` with +Y along `dir`.
function place(geo, at, dir) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return geo.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)));
}

function starPoints(cx, cy, R, r, rot = Math.PI / 2) {
  const out = [];
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    out.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  return out;
}

function arcPoints(cx, cy, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

// ------------------------------------------------------------------ artwork

// Paints `paint` as outline lettering with a faint tint inside, like the cut-vinyl frame decals: hollow letters, cream outline.
function outlined(g, w, h, paint, line, fill = 0.2, ink = CREAM) {
  const solid = document.createElement('canvas');
  solid.width = w;
  solid.height = h;
  const s = solid.getContext('2d');
  s.fillStyle = ink;
  s.strokeStyle = ink;
  paint(s);
  const n = Math.max(20, Math.ceil(line * 4)); // copies under 2 px apart round the ring, or sharp stroke ends comb
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    g.drawImage(solid, Math.cos(a) * line, Math.sin(a) * line);
  }
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(solid, 0, 0);
  g.drawImage(solid, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = fill;
  g.drawImage(solid, 0, 0);
  g.globalAlpha = 1;
}

// "MONĒ" as monoline capitals inside the box x, y, w, h, stroke weight wt.
function strokeMone(s, x, y, w, h, wt) {
  const hw = wt / 2;
  const gap = w * 0.043;
  const widths = [0.2505, 0.2155, 0.2084, 0.1966].map((k) => k * w);
  const yt = y;
  const yb = y + h;
  s.lineWidth = wt;
  s.lineJoin = 'miter';
  s.miterLimit = 2.2;
  s.lineCap = 'butt';
  let x0 = x;
  const line = (...pts) => {
    s.beginPath();
    pts.forEach(([px, py], i) => (i ? s.lineTo(px, py) : s.moveTo(px, py)));
    s.stroke();
  };
  let x1 = x0 + widths[0];
  line([x0 + hw, yb], [x0 + hw, yt + hw], [(x0 + x1) / 2, yb - h * 0.4], [x1 - hw, yt + hw], [x1 - hw, yb]);
  x0 = x1 + gap;
  x1 = x0 + widths[1];
  s.beginPath();
  s.ellipse((x0 + x1) / 2, (yt + yb) / 2, (x1 - x0) / 2 - hw, h / 2 - hw, 0, 0, TAU);
  s.stroke();
  x0 = x1 + gap;
  x1 = x0 + widths[2];
  line([x0 + hw, yb], [x0 + hw, yt + hw], [x1 - hw, yb - hw], [x1 - hw, yt]);
  x0 = x1 + gap;
  x1 = x0 + widths[3];
  line([x0 + hw, yt], [x0 + hw, yb]);
  line([x0, yt + hw], [x1, yt + hw]);
  line([x0, yb - hw], [x1, yb - hw]);
  line([x0, (yt + yb) / 2], [x1 - w * 0.02, (yt + yb) / 2]);
  s.lineWidth = wt * 0.72;
  line([x0, yt - h * 0.21], [x1, yt - h * 0.21]);
}

function drawMone(g, w, h) {
  // A thinner and greyer line than the top tube lettering, as in both of the owner's photos.
  outlined(g, w, h, (s) => strokeMone(s, w * 0.09, h * 0.33, w * 0.82, h * 0.52, h * 0.114), h * 0.0278, 0.05, '#d6cfbb');
}

// Blackletter glyphs as broad-nib strokes [x0, y0, x1, y1] in x-heights, y up from the baseline; adv = advance.
const TEXTURA = {
  H: {
    adv: 1.06,
    strokes: [
      [-0.12, 1.2, 0.06, 1.5], [0.06, 1.5, 0.23, 1.36], [0.23, 1.4, 0.23, 0.12], [0.23, 0.14, 0.41, 0], [0.07, 0.76, 0.23, 0.62],
      [0.25, 0.82, 0.47, 1], [0.47, 1, 0.75, 0.8], [0.75, 0.82, 0.75, 0.04], [0.75, 0.06, 0.62, -0.3], [0.62, -0.3, 0.46, -0.22],
    ],
  },
  i: { adv: 0.46, strokes: [[0.02, 0.98, 0.17, 0.86], [0.17, 0.9, 0.17, 0.12], [0.17, 0.14, 0.34, 0], [0.1, 1.38, 0.23, 1.27]] },
  j: { adv: 0.46, strokes: [[0.02, 0.98, 0.17, 0.86], [0.17, 0.9, 0.17, -0.2], [0.17, -0.18, 0.05, -0.4], [0.05, -0.4, -0.1, -0.33], [0.1, 1.38, 0.23, 1.27]] },
  o: { adv: 0.76, strokes: [[0.12, 0.84, 0.12, 0.16], [0.12, 0.86, 0.31, 1], [0.31, 1, 0.54, 0.82], [0.54, 0.84, 0.54, 0.16], [0.12, 0.18, 0.35, 0], [0.35, 0, 0.54, 0.14]] },
  l: { adv: 0.46, strokes: [[0.02, 1.52, 0.17, 1.4], [0.17, 1.44, 0.17, 0.12], [0.17, 0.14, 0.34, 0]] },
  e: { adv: 0.72, strokes: [[0.12, 0.84, 0.12, 0.16], [0.12, 0.86, 0.31, 1], [0.31, 1, 0.54, 0.82], [0.54, 0.84, 0.54, 0.6], [0.54, 0.58, 0.14, 0.43], [0.12, 0.18, 0.35, 0], [0.35, 0, 0.56, 0.17]] },
};

function drawHijole(g, w, h) {
  const xh = h * 0.4; // x-height in pixels
  const stretch = 1.32;
  const base = h * 0.7;
  const nib = xh * 0.143;
  const nx = (nib / 2) * Math.cos(0.7);
  const ny = (-nib / 2) * Math.sin(0.7);
  const text = 'Hijole';
  let total = 0;
  for (const ch of text) total += TEXTURA[ch].adv * xh * stretch;
  outlined(g, w, h, (s) => {
    let x = (w - total) / 2;
    for (const ch of text) {
      for (const [ax, ay, bx, by] of TEXTURA[ch].strokes) {
        const px = x + ax * xh * stretch;
        const py = base - ay * xh;
        const qx = x + bx * xh * stretch;
        const qy = base - by * xh;
        s.beginPath();
        s.moveTo(px - nx, py - ny);
        s.lineTo(qx - nx, qy - ny);
        s.lineTo(qx + nx, qy + ny);
        s.lineTo(px + nx, py + ny);
        s.closePath();
        s.fill();
      }
      x += TEXTURA[ch].adv * xh * stretch;
    }
  }, h * 0.0615, 0.2);
}

// Head badge relief, painted once in brass tones and once as a height map; rho(phi) is the outline in pixels.
function drawBadge(g, w, h, rho, pal) {
  const cx = w / 2;
  const cy = h / 2;
  const outline = (k) => {
    g.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * TAU;
      const r = rho(a) * k;
      if (i) g.lineTo(cx + r * Math.cos(a), cy - r * Math.sin(a));
      else g.moveTo(cx + r * Math.cos(a), cy - r * Math.sin(a));
    }
    g.closePath();
  };
  g.fillStyle = pal.base;
  g.fillRect(0, 0, w, h);
  outline(0.86);
  g.fillStyle = pal.field;
  g.fill();
  g.lineWidth = w * 0.022;
  g.strokeStyle = pal.low;
  g.stroke();
  outline(0.78);
  g.lineWidth = w * 0.008;
  g.strokeStyle = pal.high;
  g.stroke();
  // rivet dots around the rim
  g.fillStyle = pal.high;
  for (let i = 0; i < 18; i++) {
    const a = ((i + 0.5) / 18) * TAU;
    const r = rho(a) * 0.93;
    g.beginPath();
    g.arc(cx + r * Math.cos(a), cy - r * Math.sin(a), w * 0.012, 0, TAU);
    g.fill();
  }
  // sun with rays over a range of peaks
  const sx = cx;
  const sy = h * 0.335;
  const sr = w * 0.105;
  g.fillStyle = pal.high;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    g.beginPath();
    g.moveTo(sx + sr * 1.25 * Math.cos(a - 0.11), sy + sr * 1.25 * Math.sin(a - 0.11));
    g.lineTo(sx + sr * 1.95 * Math.cos(a), sy + sr * 1.95 * Math.sin(a));
    g.lineTo(sx + sr * 1.25 * Math.cos(a + 0.11), sy + sr * 1.25 * Math.sin(a + 0.11));
    g.fill();
  }
  g.beginPath();
  g.arc(sx, sy, sr, 0, TAU);
  g.fill();
  g.lineWidth = w * 0.012;
  g.strokeStyle = pal.low;
  g.stroke();
  const peaks = [[0.2, 0.685], [0.345, 0.5], [0.425, 0.575], [0.535, 0.445], [0.655, 0.585], [0.72, 0.53], [0.8, 0.685]];
  g.beginPath();
  peaks.forEach(([px, py], i) => (i ? g.lineTo(px * w, py * h) : g.moveTo(px * w, py * h)));
  g.closePath();
  g.fillStyle = pal.high;
  g.fill();
  g.lineWidth = w * 0.014;
  g.lineJoin = 'round';
  g.strokeStyle = pal.low;
  g.stroke();
  g.beginPath();
  for (const [px, py, dx] of [[0.345, 0.5, 0.05], [0.535, 0.445, 0.065], [0.72, 0.53, 0.04]]) {
    g.moveTo((px - dx) * w, (py + dx * 0.9) * h);
    g.lineTo((px - dx * 0.35) * w, (py + dx * 0.62) * h);
    g.lineTo(px * w, (py + dx * 1.0) * h);
    g.lineTo((px + dx * 0.4) * w, (py + dx * 0.62) * h);
    g.lineTo((px + dx) * w, (py + dx * 0.9) * h);
  }
  g.stroke();
  g.strokeStyle = pal.high;
  strokeMone(g, w * 0.27, h * 0.745, w * 0.46, h * 0.062, w * 0.026);
}

// -------------------------------------------------------------------- build

export function build(ctx) {
  const { SPEC, mats, U, bodies } = ctx;
  const { PT, TUBE, CAD, DRIVE, FORK, AXES, BODIES } = SPEC;
  const f = PT.frame;
  const steerUp = v3(AXES.steerUp);
  const seatUp = v3(AXES.seatUp);
  const steel = mats.frameSteel;
  const braze = mats.brassBraze;
  const dark = mats.custom('frame.dark', (T) => new T.MeshStandardMaterial({
    color: 0x050505, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));

  const RAD = 56;
  const rTT = TUBE.topTube / 2;
  const rDT = TUBE.downTube / 2;
  const rST = TUBE.seatTube / 2;
  const rSTlow = 0.0143;
  const rHT = TUBE.headTubeOD / 2;
  const rBB = TUBE.bbShellOD / 2;
  const origin = new THREE.Vector3();

  // Tagged groups; each is merged to one mesh per material when finished.
  const main = new THREE.Group();
  const add = (geo, mat, parent = main) => {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };
  const unlit = [];
  const finish = (group, part, label) => {
    const merged = U.tag(U.mergeByMaterial(group), part, label);
    for (const m of merged.children) if (m.material === dark) unlit.push(m);
    bodies.frame.add(merged);
    return merged;
  };
  // Holder posed like a child body at its zero position, for parts modelled in that body's frame.
  const holder = (bodyName, parent) => {
    const b = BODIES.find((x) => x.name === bodyName);
    const g = new THREE.Group();
    g.position.fromArray(b.origin);
    g.quaternion.fromArray(b.rot0);
    parent.add(g);
    return g;
  };

  // ------------------------------------------------------------- tube axes
  const ttA = v3(f.topTubeAtSeatTube);
  const ttDir = v3(f.topTubeAtHeadTube).sub(ttA);
  const ttLen = ttDir.length();
  ttDir.normalize();
  const ttUp = new THREE.Vector3(-ttDir.y, ttDir.x, 0);
  // The spec junction puts the lower edge of the 38.1 mm tube into the headset cup, so the joint sits 5 mm higher.
  const dtDir = v3(f.downTubeAtHeadTube).addScaledVector(steerUp, 0.005);
  const dtLen = dtDir.length();
  dtDir.normalize();
  const dtTop = new THREE.Vector3(-dtDir.y, dtDir.x, 0);
  const onDT = (along, radialDir, dist) => dtDir.clone().multiplyScalar(along).addScaledVector(radialDir, dist);

  const htCyl = { c: v3(f.headTubeBottom), a: steerUp, r: rHT, lo: 0, hi: CAD.headTubeLength };
  const stCyl = { c: v3(f.seatAxisFoot), a: seatUp, r: rST };
  const bbCyl = { c: origin, a: Z, r: rBB };
  const dtCyl = { c: origin, a: dtDir, r: rDT };
  const ttCyl = { c: ttA, a: ttDir, r: rTT };

  // ---------------------------------------------------------------- tubes
  const ttMid = ttA.clone().addScaledVector(ttDir, ttLen / 2);
  const ttEnd = miter(ttMid, ttDir, rTT, [htCyl], 1, RAD);
  add(tubeGeo(ttMid, ttDir, rTT, miter(ttMid, ttDir, rTT, [stCyl], -1, RAD), ttEnd, RAD), steel);

  const dtMid = dtDir.clone().multiplyScalar(dtLen / 2);
  const dtEnd = miter(dtMid, dtDir, rDT, [htCyl], 1, RAD);
  add(tubeGeo(dtMid, dtDir, rDT, miter(dtMid, dtDir, rDT, [bbCyl], -1, RAD), dtEnd, RAD), steel);

  // Seat tube: 34.9 mm for the dropper, swaged to 28.6 mm and eased off the seat axis lower down for tyre room.
  const seatTop = v3(f.seatTubeTop);
  const seatX = (y) => f.seatAxisFoot[0] + (y / seatUp.y) * seatUp.x;
  const bow = curve1([[0, 0.005], [0.02, 0.0048], [0.06, 0.0038], [0.1, 0.0018], [0.14, -0.0003], [0.18, -0.0012], [0.215, -0.0008], [0.25, 0], [0.4, 0]]);
  const seatPoint = (y) => new THREE.Vector3(seatX(y) - (y < 0.25 ? bow(y) : 0), y, 0);
  const seatRadius = (y) => rSTlow + (rST - rSTlow) * smooth((y - 0.2) / 0.085);
  const seatYs = [seatTop.y, 0.33, 0.3];
  for (let y = 0.288; y > 0.001; y -= 0.006) seatYs.push(y);
  const seatPts = [];
  const seatRad = [];
  const ringPoint = (q, r, j) => {
    const th = (j / RAD) * TAU;
    const e2 = new THREE.Vector3().crossVectors(q.t, Z);
    return q.p.clone().addScaledVector(Z, r * Math.cos(th)).addScaledVector(e2, r * Math.sin(th));
  };
  for (const y of seatYs) {
    const q = { p: seatPoint(y), t: seatPoint(y - 0.001).sub(seatPoint(y + 0.001)).normalize() };
    const r = seatRadius(y);
    // stop at the last ring that is still clear of the shell and the down tube
    let clear = true;
    for (let j = 0; j < RAD && clear; j++) {
      const v = ringPoint(q, r, j);
      clear = radial(v, bbCyl, tmpR) > rBB + 0.0015 && radial(v, dtCyl, tmpR) > rDT + 0.0015;
    }
    if (!clear) break;
    seatPts.push(q);
    seatRad.push(r);
  }
  const seatFoot = seatPts[seatPts.length - 1];
  const seatLast = [];
  for (let j = 0; j < RAD; j++) {
    const v = ringPoint(seatFoot, rSTlow, j);
    seatLast.push(v.addScaledVector(seatFoot.t, firstHit(v, seatFoot.t, [bbCyl, dtCyl]).t + 0.0008));
  }
  add(sweepGeo(seatPts, seatRad, RAD, seatLast), steel);

  // Bottom bracket shell, axis along Z.
  {
    const h = DRIVE.bbShellWidth / 2;
    const ri = 0.0174;
    const c = 0.0008;
    const g = lathe([[ri, -h], [rBB - c, -h], [rBB - c, -h], [rBB, -h + c], [rBB, -h + c], [rBB, h - c], [rBB, h - c], [rBB - c, h], [rBB - c, h], [ri, h], [ri, h], [ri, -h]], 64);
    add(g.rotateX(Math.PI / 2), steel);
  }

  // Head tube and the headset cups pressed into it, modelled in the steer frame.
  const headset = { lower: new THREE.Group(), upper: new THREE.Group() };
  const y0 = FORK.lowerCupStack;
  const y1 = y0 + CAD.headTubeLength;
  {
    const hs = holder('steer', main);
    const ri = TUBE.headTubeID / 2;
    const rr = rHT + 0.0012;
    // reinforcing ring turned into the top of the head tube
    add(lathe([
      [ri, y0], [rHT, y0], [rHT, y0], [rHT, y1 - 0.0068], [rHT, y1 - 0.0068], [rr, y1 - 0.0056], [rr, y1 - 0.0056], [rr, y1 - 0.0006],
      [rr, y1 - 0.0006], [rr - 0.0006, y1], [rr - 0.0006, y1], [ri, y1], [ri, y1], [ri, y0],
    ], 72), steel, hs);

    // EC44 lower cup: stainless, 12.2 mm stack, a little wider than the head tube
    const lo = holder('steer', headset.lower);
    add(lathe([
      [0.0205, 0.0012], [0.0262, 0.0012], [0.0262, 0.0012], [0.0272, 0.0022], [0.0272, 0.0022], [0.0272, 0.0054],
      [0.0272, 0.0054], [0.0267, 0.0057], [0.0267, 0.0065], [0.0272, 0.0068], [0.0272, 0.0068], [0.0272, 0.0098],
      [0.0272, 0.0098], [0.0262, 0.0112], [0.0256, y0], [0.0256, y0], [0.0205, y0], [0.0205, y0], [0.0205, 0.0012],
    ], 72), mats.steel, lo);
    // ZS44 upper cup: only its flange shows on top of the head tube
    const up = holder('steer', headset.upper);
    add(lathe([
      [0.0236, y1 - 0.0002], [0.0254, y1 - 0.0002], [0.0254, y1 - 0.0002], [0.0254, y1 + 0.0018], [0.0254, y1 + 0.0018],
      [0.0247, y1 + 0.0026], [0.0247, y1 + 0.0026], [0.0165, y1 + 0.0026], [0.0165, y1 + 0.0026], [0.0165, y1 - 0.004],
    ], 72), mats.steel, up);
  }

  // Seat tube mouth: rim and a dark bore for the dropper to drop into.
  const seatFrame = holder('saddle', main);
  {
    add(lathe([[rST, 0], [0.0159, 0]], RAD), steel, seatFrame);
    // plain black: the offset material would pull the edge-on floor of the bore through the tube wall
    add(lathe([[0.0159, 0], [0.0159, -0.09], [0.0159, -0.09], [0, -0.09]], RAD), mats.blackMatte, seatFrame);
    // clamp slot down the back of the tube with its round stress-relief hole
    const slot = add(new THREE.PlaneGeometry(0.0016, 0.026), dark, seatFrame);
    slot.position.set(-rST - 0.0002, -0.013, 0);
    slot.rotation.y = -Math.PI / 2;
    const relief = add(new THREE.CircleGeometry(0.0023, 16), dark, seatFrame);
    relief.position.set(-rST - 0.0002, -0.0265, 0);
    relief.rotation.y = -Math.PI / 2;
  }

  // -------------------------------------------------------------- brazing
  const ttBack = ttDir.clone().negate();
  const dtBack = dtDir.clone().negate();
  add(filletGeo({ o: ttMid, d: ttDir, r: rTT, cyls: [htCyl], avoid: [dtCyl], leg: 0.007, foot: 0.0075 }), braze);
  add(filletGeo({ o: dtMid, d: dtDir, r: rDT, cyls: [htCyl], avoid: [ttCyl], leg: 0.007, foot: 0.0075 }), braze);
  add(filletGeo({ o: ttMid, d: ttBack, r: rTT, cyls: [stCyl], leg: 0.0075, foot: 0.007 }), braze);
  add(filletGeo({ o: dtMid, d: dtBack, r: rDT, cyls: [bbCyl], leg: 0.006, foot: 0.0055, pitch: 0.004, amp: 0.0009, bulge: 0.0008, across: 5, perRib: 5, zLimit: 0.0208 }), braze);
  add(filletGeo({ o: seatFoot.p, d: seatFoot.t, r: rSTlow, cyls: [bbCyl, dtCyl], leg: 0.006, foot: 0.0055, pitch: 0.004, amp: 0.0009, bulge: 0.0008, across: 5, perRib: 5, zLimit: 0.0205 }), braze);

  // Long ribbed runs down each side of the down tube from the head tube joint.
  for (const side of [1, -1]) {
    const path = [];
    const j = Math.round(((side > 0 ? -50 : 230) / 360) * RAD + RAD) % RAD;
    const s1 = dtLen / 2 + dtEnd[j];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const deg = side > 0 ? -52 + 12 * t : 232 - 12 * t;
      const a = (deg * Math.PI) / 180;
      const n = Z.clone().multiplyScalar(Math.cos(a)).addScaledVector(dtTop, -Math.sin(a));
      path.push({ p: onDT(s1 - 0.004 - 0.128 * t, n, rDT), n });
    }
    add(beadGeo(path, { width: 0.0098, height: 0.0031, pitch: 0.0052, taper: [0.004, 0.02] }), braze);
  }

  // ---------------------------------------------------------- shock gusset
  // Twin flat plates lapped onto the flanks of the top tube. The shock's eye tab hangs between them on one
  // bolt, in the hole farther from the swingarm; the nearer hole is spare.
  const mount = v3(f.shockMount);
  const mountD = -mount.clone().sub(ttA).dot(ttUp); // distance below the top tube axis
  const plateZ = f.gussetPlateZ;
  const plateT = 0.004;
  const holeR = 0.0032;
  const tabHalf = 0.00635; // half thickness of the shock's eye tab
  const topB = mountD - 0.005; // top edge, far enough up the flank for the inner face to touch the tube
  // Plate coordinates: origin at the bolt, a along the top tube, b toward it.
  const toPlate = (p) => {
    const d = v3(p).sub(mount);
    return [d.dot(ttDir), d.dot(ttUp)];
  };
  const spare = toPlate(f.shockSpareHole);
  const star = toPlate(f.gussetStar);
  const frontA = 0.0056 + (topB + 0.008) / 0.7; // front edge leaves the bolt lobe on a tangent
  const gussetOutline = [
    [0, topB], [-0.0005, topB - 0.011], [-0.003, 0.026], [-0.008, 0.0165], [-0.0125, 0.0095],
    ...arcPoints(spare[0], spare[1], 0.007, 2.75, 4.9, 8),
    ...arcPoints(0, 0, 0.0098, 4.45, 5.32, 6),
    [frontA, topB],
  ];
  const dot = (a, b, r) => U.circlePoints(a, b, r, 10);
  const gussetHoles = [
    U.circlePoints(0, 0, holeR, 18), U.circlePoints(spare[0], spare[1], holeR, 18),
    starPoints(star[0], star[1], 0.0064, 0.0026, 1.05),
    starPoints(0.0329, 0.0387, 0.003, 0.0013, 1.3), starPoints(0.0289, 0.0305, 0.0027, 0.0012, 2.1),
    dot(0.007, 0.0356, 0.0012), dot(0.0232, 0.041, 0.0012), dot(0.0434, 0.0399, 0.0011),
    dot(0.0145, 0.012, 0.0012), dot(-0.0002, 0.0138, 0.0011),
  ];
  const scaleUv = (g) => {
    const uv = g.attributes.uv.array;
    for (let i = 0; i < uv.length; i++) uv[i] *= UV_PER_M;
    return g;
  };
  // A flat plate mirrors the whole stage at once and flashes silver, so the plates get a duller copy of the frame finish.
  const plateSteel = mats.custom('frame.gussetSteel', () => {
    const m = steel.clone();
    m.name = 'frame.gussetSteel';
    m.roughness = 0.7;
    m.clearcoat = 0.2;
    m.clearcoatRoughness = 0.6;
    m.envMapIntensity = 0.4;
    return m;
  });
  // Mid-grey steel details: the socket floor of the drive-side bolt and the dressed edge of the spare hole.
  const greyParts = [];
  for (const side of [1, -1]) {
    const zdir = Z.clone().multiplyScalar(side);
    const plate = U.plate(gussetOutline, plateT, plateSteel, gussetHoles, 0.0005);
    scaleUv(plate.geometry).applyMatrix4(new THREE.Matrix4().makeBasis(ttDir, ttUp, Z).setPosition(mount.clone().addScaledVector(Z, side * plateZ)));
    main.add(plate);

    // Spacer filling the gap between the eye tab and the plate, small enough to stay out of sight behind the spare hole.
    const inner = plateZ - plateT / 2;
    const outer = plateZ + plateT / 2;
    add(place(lathe([[0, tabHalf], [0.007, tabHalf], [0.007, tabHalf], [0.007, inner]], 28), mount.clone(), zdir), mats.steel);
    if (side > 0) {
      // Drive side: a plain cylinder standing proud of the plate, with a hex socket in its end.
      const nut = [
        [0.0058, outer], [0.0058, outer + 0.0093], [0.0058, outer + 0.0093], [0.0052, outer + 0.01], [0.004, outer + 0.01],
        [0.004, outer + 0.01], [0.0031, outer + 0.0091], [0.0031, outer + 0.0091], [0.0031, outer + 0.0072], [0.0031, outer + 0.0072], [0, outer + 0.0072],
      ];
      add(place(lathe(nut, 28), mount.clone(), zdir), mats.steel);
      greyParts.push(place(new THREE.CircleGeometry(0.003, 6).rotateX(-Math.PI / 2), mount.clone().addScaledVector(zdir, outer + 0.00725), zdir));
    } else {
      // Non-drive side: low button head with a hex socket.
      const button = [
        [0.0065, outer], [0.0065, outer + 0.002], [0.0065, outer + 0.002], [0.0057, outer + 0.0041], [0.0036, outer + 0.005],
        [0.0027, outer + 0.005], [0.0027, outer + 0.005], [0.0027, outer + 0.0026], [0.0027, outer + 0.0026], [0, outer + 0.0026],
      ];
      add(place(lathe(button, 24), mount.clone(), zdir), mats.steel);
      add(place(new THREE.CircleGeometry(0.0026, 6).rotateX(-Math.PI / 2), mount.clone().addScaledVector(zdir, outer + 0.0027), zdir), dark);
    }
    const spareAt = mount.clone().addScaledVector(ttDir, spare[0]).addScaledVector(ttUp, spare[1]);
    greyParts.push(place(lathe([[0.0033, outer + 0.0002], [0.0024, outer - 0.0004]], 20), spareAt, zdir));

    // Ribbed run where the plate laps the tube, hooked round its rear corner.
    const outN = (dz, dv) => Z.clone().multiplyScalar(side * dz).addScaledVector(ttUp, dv).normalize();
    const edge = (a, b, z, n) => ({ p: mount.clone().addScaledVector(ttDir, a).addScaledVector(ttUp, b).addScaledVector(Z, side * z), n });
    const nRun = outN(0.85, 0.5);
    add(beadGeo([
      edge(-0.0042, topB - 0.0085, 0.0186, outN(1, -0.2)), edge(-0.003, topB - 0.003, 0.018, outN(1, 0.2)), edge(0.002, topB, 0.0172, nRun),
      edge(frontA * 0.5, topB, 0.0172, nRun), edge(frontA + 0.003, topB, 0.0172, nRun),
    ], { width: 0.0092, height: 0.003, pitch: 0.0046, taper: [0.005, 0.008] }), braze);
  }
  // Kept out of the merged frame mesh so that these small recessed faces cast no shadow.
  const gussetGrey = U.tag(new THREE.Mesh(U.mergeGeometries(greyParts), mats.steelDark), 'frame');
  bodies.frame.add(gussetGrey);
  unlit.push(gussetGrey);

  // ------------------------------------------------------------ braze-ons
  // Bottle bosses on top of the down tube, 64 mm apart about the spec points.
  const cageAt = (v3(f.bottleBossLower).dot(dtDir) + v3(f.bottleBossUpper).dot(dtDir)) / 2;
  for (const off of [-0.032, 0.032]) {
    const at = onDT(cageAt + off, dtTop, rDT - 0.001);
    add(place(lathe([[0.0052, 0], [0.0052, 0.0042], [0.0052, 0.0042], [0.0025, 0.0042]], 20), at, dtTop), steel);
    main.add(U.bead(onDT(cageAt + off, dtTop, rDT - 0.0006).toArray(), dtTop.toArray(), 0.0056, 0.0014, braze, { tubular: 20 }));
  }
  // Open double guides under the down tube: a cradle with two channels side by side, the rear
  // brake hose in the drive-side one and the dropper cable in the other, one zip tie round both.
  const dtUnder = dtTop.clone().negate();
  {
    // cross sections in (z, distance below the tube surface), extruded along the tube
    const cradle = [[-0.007, -0.0014], [0.007, -0.0014], [0.007, 0.007], [0.0061, 0.007], [0.0061, 0.0024], [0.0008, 0.0024], [0.0008, 0.007],
      [-0.0008, 0.007], [-0.0008, 0.0024], [-0.0061, 0.0024], [-0.0061, 0.007], [-0.007, 0.007]];
    const tieOuter = U.circlePoints(0, 0, 1, 20).map(([x, y]) => [x * 0.0083, 0.0049 + y * 0.0039]);
    const tieInner = U.circlePoints(0, 0, 1, 20).map(([x, y]) => [x * 0.0075, 0.0049 + y * 0.0031]);
    for (const along of SPEC.ROUTING.downTubeGuides) {
      const at = new THREE.Matrix4().makeBasis(Z, dtUnder, dtDir).setPosition(onDT(along, dtUnder, rDT));
      // no bevel here: it grows the outline and would close the channels onto the lines
      add(U.plate(cradle, 0.01, steel).geometry.applyMatrix4(at), steel);
      add(new THREE.SphereGeometry(1, 14, 8).scale(0.0092, 0.0024, 0.0074).applyMatrix4(at), braze);
      add(U.plate(tieOuter, 0.0025, dark, [tieInner]).geometry.applyMatrix4(at), dark);
      add(new THREE.BoxGeometry(0.005, 0.0036, 0.005).translate(0.0012, 0.0101, 0.0008).applyMatrix4(at), dark);
    }
  }
  // Port on the front of the seat tube where the dropper cable goes in: a brass-rimmed oval.
  {
    const port = v3(f.dropperPort);
    const axisAt = seatPoint(port.y - 0.0034);
    const n = port.clone().sub(axisAt).addScaledVector(seatUp, -port.clone().sub(axisAt).dot(seatUp)).normalize();
    const at = new THREE.Matrix4().makeBasis(Z.clone().negate(), seatUp, n).setPosition(axisAt.addScaledVector(n, seatRadius(port.y)));
    add(new THREE.TorusGeometry(1, 0.2, 6, 24).scale(0.0048, 0.0078, 0.0055).applyMatrix4(at), braze);
    add(new THREE.CircleGeometry(1, 20).scale(0.0042, 0.0072, 1).translate(0, 0, 0.0005).applyMatrix4(at), dark);
  }
  // Vent holes left from brazing, and the drain hole under the shell.
  const down = new THREE.Vector3(0, -1, 0);
  for (const [at, n, r, size] of [
    [ttA.clone().addScaledVector(ttDir, 0.05), ttUp.clone().negate(), rTT, 0.0017],
    [ttA.clone().addScaledVector(ttDir, ttLen - 0.06), ttUp.clone().negate(), rTT, 0.0017],
    [onDT(0.07, dtUnder, 0), dtUnder, rDT, 0.0017],
    [origin, down, rBB, 0.003],
  ]) {
    const hole = add(new THREE.CircleGeometry(size, 14), dark);
    hole.position.copy(at).addScaledVector(n, r + 0.0002);
    hole.quaternion.setFromUnitVectors(Z, n);
  }

  finish(main, 'frame');

  finish(headset.lower, 'headset', 'Lower headset cup');
  finish(headset.upper, 'headset', 'Upper headset cup');

  // ----------------------------------------------------------- seat collar
  {
    const g = new THREE.Group();
    const sf = holder('saddle', g);
    const brass = mats.brass;
    add(lathe([
      [0.0176, -0.0142], [0.0206, -0.0142], [0.0206, -0.0142], [0.0219, -0.013], [0.0219, -0.0088], [0.0206, -0.0076],
      [0.0206, -0.0068], [0.0219, -0.0056], [0.0219, -0.0014], [0.0206, -0.0002], [0.0206, -0.0002], [0.0176, -0.0002],
    ], 64), brass, sf);
    for (const side of [1, -1]) {
      const lug = add(new THREE.BoxGeometry(0.011, 0.011, 0.0052), brass, sf);
      lug.position.set(-0.0225, -0.0072, side * 0.0036);
      const boss = add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.0052, 20), brass, sf);
      boss.rotation.x = Math.PI / 2;
      boss.position.set(-0.028, -0.0072, side * 0.0036);
    }
    const zp = new THREE.Vector3(0, 0, 1);
    const pin = new THREE.Vector3(-0.028, -0.0072, 0);
    add(place(lathe([[0.0024, -0.0078], [0.0024, 0.0062], [0.0042, 0.0062], [0.0042, 0.0062], [0.0042, 0.0094], [0.0042, 0.0094], [0.0036, 0.01], [0, 0.01]], 20), pin, zp), mats.steel, sf);
    add(place(lathe([[0, -0.0078], [0.0024, -0.0078]], 20), pin, zp), mats.steel, sf);
    add(place(new THREE.CircleGeometry(0.0021, 6).rotateX(-Math.PI / 2), pin.clone().setZ(0.01005), zp), dark, sf);
    finish(g, 'brass', 'Seat collar');
  }

  // ------------------------------------------------------------ head badge
  {
    const g = new THREE.Group();
    const hs = holder('steer', g);
    const halfW = 0.0135;
    const halfH = 0.0192;
    const yc = y0 + 0.058;
    const rho = (phi) => {
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      let r = 1 / Math.hypot(c / halfW, s / halfH);
      r *= 1 + 0.028 * Math.cos(10 * phi);
      if (s < 0) r *= 1 + 0.12 * Math.pow(-s, 8);
      return r;
    };
    const boxW = 0.0155;
    const boxH = 0.0225;
    const px = 10000; // texture pixels per metre
    const tex = (pal) => U.artTexture(2 * boxW * px, 2 * boxH * px, (c, w, h) => drawBadge(c, w, h, (a) => rho(a) * px, pal));
    const mat = mats.custom('frame.badge', (T) => {
      const bump = tex({ base: '#8c8c8c', field: '#5a5a5a', low: '#101010', high: '#ffffff' });
      bump.colorSpace = T.NoColorSpace;
      return new T.MeshStandardMaterial({
        map: tex({ base: '#c9a554', field: '#a98537', low: '#4a3615', high: '#ecd286' }),
        bumpMap: bump, bumpScale: 2.5, metalness: 1, roughness: 0.34,
      });
    });
    const rings = 12;
    const segs = 80;
    const relief = (t) => 0.0009 + 0.0004 * smooth((t - 0.8) / 0.1) + 0.0005 * (1 - smooth(t / 0.6));
    const geo = gridGeo(rings + 1, segs, (i, j, P, N, T) => {
      const t = Math.min(i, rings) / rings;
      const phi = ((j % segs) / segs) * TAU;
      const rr = rho(phi) * t;
      const ax = rr * Math.cos(phi);
      const ay = rr * Math.sin(phi);
      const rad = rHT + (i > rings ? -0.0004 : relief(t));
      const psi = -ax / rHT;
      P.set(rad * Math.cos(psi), yc + ay, rad * Math.sin(psi));
      T.set(0.5 + ax / (2 * boxW), 0.5 + ay / (2 * boxH));
    }, { loopJ: true });
    add(faceOut(geo, (rings / 2) * (segs + 1), new THREE.Vector3(1, 0, 0)), mat, hs);
    finish(g, 'frame', 'Head badge');
  }

  // ---------------------------------------------------------------- decals
  // lean tips both copies round the tube toward `up`, as the tangent of the angle.
  const bothSides = (a, b, r, texture, arc, up = Z, lean = 0) => {
    const right = U.tubeDecal(b.toArray(), a.toArray(), r, texture, { arc, facing: [up.x * lean, up.y * lean, 1], flipU: true });
    const left = U.tubeDecal(a.toArray(), b.toArray(), r, texture, { arc, facing: [up.x * lean, up.y * lean, -1], flipU: true });
    left.material.dispose();
    const mesh = new THREE.Mesh(U.mergeGeometries([right.geometry, left.geometry]), right.material);
    U.tag(mesh, 'frame');
    bodies.frame.add(mesh);
    unlit.push(mesh);
  };
  // Sizes and positions measured on the owner's side photo: MONĒ is 71 mm long and sits 23.5 degrees above the side of the tube, Hijole is 54 mm long.
  {
    const len = 0.0843;
    const high = 0.0299;
    const a = onDT(0.362, dtTop, 0);
    bothSides(a, a.clone().addScaledVector(dtDir, len), rDT, U.artTexture(1024, Math.round((1024 * high) / len), drawMone), high / rDT, dtTop, Math.tan((23.5 * Math.PI) / 180));
  }
  {
    const len = 0.08;
    const high = 0.0252;
    const a = ttA.clone().addScaledVector(ttDir, 0.0726);
    bothSides(a, a.clone().addScaledVector(ttDir, len), rTT, U.artTexture(1024, Math.round((1024 * high) / len), drawHijole), high / rTT);
  }

  // ----------------------------------------------------------- bottle cage
  // Cage that wraps the whole way round the bottle, its drive side fitted to the owner's side photo, in unrolled bottle coordinates: x in mm along the tube from the boss midpoint, degrees round the bottle from the tube toward the drive side.
  {
    const g = new THREE.Group();
    const cage = new THREE.Group();
    cage.applyMatrix4(new THREE.Matrix4().makeBasis(dtDir, dtTop, Z).setPosition(dtDir.clone().multiplyScalar(cageAt)));
    g.add(cage);
    const purple = mats.plasticPurple;
    const yBase = rDT + 0.0033; // underside of the spine, a hair above the boss tops
    const rBottle = 0.0372; // inner face of every strap, round a 74 mm bottle parallel to the down tube
    const wall = 0.0036;
    const spine = 0.0055; // height of the bottle's lowest line above the underside of the spine
    const yAxis = yBase + spine + rBottle;
    const mmPerDeg = ((rBottle + wall / 2) * Math.PI * 1000) / 180;
    const wrap = (x, deg, r, out = new THREE.Vector3()) => {
      const a = (deg * Math.PI) / 180;
      return out.set(x / 1000, yAxis - r * Math.cos(a), r * Math.sin(a));
    };

    // Strap bent round the bottle through [x, deg, lift mm] points; span is its width in mm, or its two edges about the path as a function of t.
    const strap = (ctrl, count, span, thick = wall, across = 4) => {
      const pts = new THREE.CatmullRomCurve3(ctrl.map(([x, deg, lift = 0]) => new THREE.Vector3(x, deg * mmPerDeg, lift))).getSpacedPoints(count);
      const edges = typeof span === 'number' ? () => [-span / 2, span / 2] : span;
      const tk = thick * 1000;
      const cr = tk * 0.45;
      // rounded-rectangle section as [u, off, h]: u places a point between the two corner centres, off and h are in mm
      const sec = [];
      for (let q = 0; q < 4; q++) {
        for (let k = 0; k <= 3; k++) {
          const a = ((q + k / 3) * Math.PI) / 2;
          sec.push([q % 3 ? 0 : 1, cr * Math.cos(a), (q < 2 ? tk - cr : cr) + cr * Math.sin(a)]);
        }
        if (q % 2 === 0) for (let k = 1; k < across; k++) sec.push([q ? k / across : 1 - k / across, 0, q ? 0 : tk]);
      }
      const m = pts.length;
      const frames = pts.map((p, i) => {
        const a = pts[Math.max(i - 1, 0)];
        const b = pts[Math.min(i + 1, m - 1)];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const [lo, hi] = edges(i / (m - 1));
        const flat = Math.max(hi - lo - 2 * cr, 0);
        return { p, bx: -(b.y - a.y) / len, bs: (b.x - a.x) / len, lo: (lo + hi - flat) / 2, flat };
      });
      const geo = gridGeo(m + 1, sec.length, (i, j, P) => {
        const fr = frames[Math.min(Math.max(i - 1, 0), m - 1)];
        const end = i === 0 || i === m + 1;
        const [u, off, h] = sec[j % sec.length];
        const w = end ? fr.lo + fr.flat / 2 : fr.lo + u * fr.flat + off;
        wrap(fr.p.x + fr.bx * w, (fr.p.y + fr.bs * w) / mmPerDeg, rBottle + ((end ? tk / 2 : h) + fr.p.z) / 1000, P);
      }, { loopJ: true });
      const probe = Math.ceil(m / 2) * (sec.length + 1) + 3;
      const pos = geo.attributes.position;
      return faceOut(geo, probe, new THREE.Vector3(0, pos.getY(probe) - yAxis, pos.getZ(probe)));
    };

    // The owner's cage wraps the whole way round the bottle, so every arm is built on both sides.
    const bothWays = (ctrl) => [ctrl, ctrl.map(([x, deg, lift = 0]) => [x, -deg, lift])];
    // Spine: a narrow bar on the bosses with a skirt down each side of the tube, a rail under each side of the bottle and a bolt channel between the rails.
    const xLo = -69;
    const xHi = 67;
    const yFloor = yBase + 0.0025;
    const skirt = curve1([[xLo, 18.2], [-10, 18.2], [55, 22], [xHi, 22]]);
    const railTop = curve1([[xLo, 28.3], [-10, 28.3], [45, 29.6], [xHi, 29.6]]);
    const railInner = 28.4; // each rail's inner corner stays a tenth of a millimetre under the bottle's surface
    // Section corners as [z, y] in mm, from the underside round the drive side, over the top and back.
    const spineSection = (x) => {
      const s = skirt(x);
      const t = railTop(x);
      const half = [[9.5, yBase * 1000], [9.5, s], [12.2, s], [13, s + 0.8], [13, t - 0.8], [12.2, t], [7, Math.min(t, railInner)], [7, x > -62 && x < 44 ? yFloor * 1000 : 27.6]];
      return [...half, ...half.map(([z, y]) => [-z, y]).reverse()];
    };
    const spineX = [xLo, -63, -61, -45, -30, -10, 5, 20, 35, 43, 45, 55, xHi];
    // Every corner is written twice so that each face of the bar keeps its own shading.
    add(faceOut(gridGeo(spineX.length - 1, 33, (i, j, P) => {
      const [z, y] = j === 0 || j === 33 ? [0, yBase * 1000] : spineSection(spineX[i])[(j - 1) >> 1];
      P.set(spineX[i] / 1000, y / 1000, z / 1000);
    }), 9, Z), purple, cage);
    const spineEnd = new THREE.ShapeGeometry(new THREE.Shape(spineSection(xHi).map(([z, y]) => new THREE.Vector2(-z / 1000, y / 1000))));
    add(spineEnd.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(xHi / 1000, 0, 0)), purple, cage);
    // Bolt slots in the channel floor, painted on like the frame's other holes; the top one is long enough to show past its bolt head.
    for (const [a, b] of [[-0.056, -0.047], [-0.039, -0.009], [0.009, 0.02], [0.025, 0.041]]) {
      const slot = new THREE.Shape([...arcPoints(b - 0.003, 0, 0.003, -Math.PI / 2, Math.PI / 2, 6), ...arcPoints(a + 0.003, 0, 0.003, Math.PI / 2, Math.PI * 1.5, 6)].map(([x, y]) => new THREE.Vector2(x, y)));
      add(new THREE.ShapeGeometry(slot).rotateX(-Math.PI / 2).translate(0, yFloor + 0.00005, 0), dark, cage);
    }
    // Flat mounting pad between the skirts, with a pocket over each boss.
    const padHalf = 0.0093;
    const padT = 0.0034;
    const pad = U.plate([
      ...arcPoints(xHi / 1000 - 0.001 - padHalf, 0, padHalf, -Math.PI / 2, Math.PI / 2, 8),
      ...arcPoints(xLo / 1000 + 0.0015 + padHalf, 0, padHalf, Math.PI / 2, Math.PI * 1.5, 8),
    ], padT, purple, [-0.032, 0.032].map((x) => U.circlePoints(x, 0, 0.0064, 16)), 0.0008);
    pad.rotation.x = Math.PI / 2;
    pad.position.y = yBase + 0.0017 - padT / 2;
    cage.add(pad);
    // Hoop: one band from the foot up one side, over the top under the shock's valve and down the other side; its legs lean in at the foot, where a bottle's base is rounded.
    const rise = [[-73, 52.1, -2.85], [-59, 60.3, -1], [-51.9, 63.6, -0.2], [-41.8, 67], [-31.7, 71], [-21.6, 77.3], [-11.5, 83], [-5, 89], [1, 101], [7.6, 114], [14, 128], [18.8, 142], [20.6, 152], [21.9, 162, 0.2], [22.9, 171, 0.5]];
    const hoop = [...rise, [23.3, 180, 0.6], ...rise.map(([x, deg, lift = 0]) => [x, 360 - deg, lift]).reverse()];
    // Hoop edges about its path, s running from a foot to the top: the window side of each leg widens into the shelf while the outer edge stays on the side photo.
    const hoopEdges = (t) => {
      const s = Math.min(t, 1 - t);
      return [-5 - 2.5 * smooth((0.2 - s) / 0.12) - 6.6 * Math.max(0, 1 - s / 0.1) ** 2, 5 - smooth((0.24 - s) / 0.09)];
    };
    add(strap(hoop, 120, hoopEdges), purple, cage);
    // Maker's wordmark, raised on the non-drive half of the front band: each letter is its advance and its strokes, x along the line and y up the letter, with capitals 6 units tall.
    const letters = [
      [4, [[0, 6], [1.6, 0], [3.2, 6]]],
      [3.4, [[0.2, 2], [2.6, 2], [2.6, 3.3], [1.4, 4], [0.2, 3.3], [0.2, 0.7], [1.4, 0], [2.6, 0.5]]],
      [1.6, [[0.4, 6], [0.4, 0]]],
      [3.4, [[1.4, 4], [0.2, 3.3], [0.2, 0.7], [1.4, 0], [2.6, 0.7], [2.6, 3.3], [1.4, 4]]],
      [3.4, [[2.6, 3.4], [1.4, 4], [0.2, 3.3], [0.2, 0.7], [1.4, 0], [2.6, 0.6]]],
      [1.6, [[0.4, 4], [0.4, 0]], [[0.4, 5.2], [0.4, 5.7]]],
      [2.8, [[0.9, 5.6], [0.9, 0.6], [1.6, 0], [2.2, 0.2]], [[0, 4], [2, 4]]],
      [3, [[0.2, 4], [1.4, 0.2]], [[2.6, 4], [0.6, -1.8]]],
    ];
    const band = new THREE.CatmullRomCurve3(hoop.map(([x, deg, lift = 0]) => new THREE.Vector3(x, deg * mmPerDeg, lift)));
    const bandLength = band.getLength();
    // Point on the band: u mm along the line from the start of the mark toward the top of the hoop, v mm up the letter, h mm above the outer face.
    const onBand = (u, v, h) => {
      const t = 0.5 + (41 - u) / bandLength;
      const p = band.getPointAt(t);
      const d = band.getTangentAt(t);
      const len = Math.hypot(d.x, d.y);
      return wrap(p.x + (v * d.y) / len, (p.y - (v * d.x) / len) / mmPerDeg, rBottle + wall + (p.z + h) / 1000);
    };
    const mark = [];
    let pen = 0;
    for (const [advance, ...lines] of letters) {
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          // Each stroke leans with the lettering, at 0.85 mm a unit so that the descender stays on the band, and becomes a box half a millimetre proud of it.
          const [a, b] = [line[i - 1], line[i]].map(([x, y]) => [0.85 * (pen + x + 0.2 * y), 0.85 * (y - 2.1)]);
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.45;
          const ex = (b[0] - a[0]) / l;
          const ey = (b[1] - a[1]) / l;
          const base = [[a[0] - ex + ey, a[1] - ey - ex], [b[0] + ex + ey, b[1] + ey - ex], [b[0] + ex - ey, b[1] + ey + ex], [a[0] - ex - ey, a[1] - ey + ex]];
          const c = [...base.map(([u, v]) => onBand(u, v, -0.1)), ...base.map(([u, v]) => onBand(u, v, 0.5))];
          for (const [p, q, r, s] of [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) mark.push(c[p], c[q], c[r], c[p], c[r], c[s]);
        }
      }
      pen += advance;
    }
    const markGeo = new THREE.BufferGeometry().setFromPoints(mark);
    markGeo.computeVertexNormals();
    add(markGeo, purple, cage);
    // Head arch: both upper arms are one band across the top end of the spine, flared on its window side over the rails; its ends dip a hair under the hoop so that the faces never coincide.
    const arm = [[68.9, 12], [69, 24.5], [67.3, 33], [63, 42.7], [52.7, 55.7], [43.8, 64.8], [33.7, 71.1], [23.5, 75.6], [13.4, 79.8, -0.1], [3.5, 81.8, -0.25], [-5, 84.5, -0.25]];
    const crown = (t) => [-5, 5 + 10 * smooth((0.0767 - Math.abs(t - 0.5)) / 0.0415)];
    add(strap([...arm.map(([x, deg, lift = 0]) => [x, -deg, lift]).reverse(), [68.9, 0], ...arm], 76, crown), purple, cage);
    // Web from the hoop back to the spine, half a millimetre under the hoop and the arm where it crosses them.
    for (const ctrl of bothWays([[-6, 82, -0.5], [-2.5, 72, -0.5], [3, 57, -0.3], [7, 42], [8.5, 30], [9.5, 14]])) add(strap(ctrl, 16, 9), purple, cage);
    // Foot: a flat T-shaped shelf with a straight front edge for the bottle to stand on, outlined as [height above the tube axis, z] half a millimetre small because the bevel grows it.
    const rRim = rBottle + wall - 0.0027; // the crossbar ends follow the outer faces of the legs, which lean in here
    const rimAt = (y) => Math.PI - Math.acos((yAxis - y) / rRim);
    const halfFoot = [
      [yBase + 0.0002, 0.0097], [0.0184, 0.0097], [0.0184, 0.0128],
      ...arcPoints(0.0255, 0.0208, 0.008, -Math.PI / 2, 0, 6),
      ...arcPoints(yAxis, 0, rRim, rimAt(0.0335), rimAt(0.0481), 5),
    ];
    const foot = U.plate([...halfFoot, ...halfFoot.map(([y, z]) => [y, -z]).reverse()], 0.0075, purple, [], 0.0005);
    foot.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), Z, new THREE.Vector3(1, 0, 0)).setPosition(-0.07125, 0, 0));
    cage.add(foot);
    for (const x of [-0.032, 0.032]) {
      const at = new THREE.Vector3(x, yFloor, 0);
      const up = new THREE.Vector3(0, 1, 0);
      add(place(lathe([[0.0046, 0], [0.0046, 0.0012], [0.0036, 0.0026], [0, 0.0026]], 20), at, up), mats.steel, cage);
      add(place(new THREE.CircleGeometry(0.002, 6).rotateX(-Math.PI / 2), at.clone().setY(at.y + 0.00265), up), dark, cage);
    }
    finish(g, 'extras', 'Bottle cage');
  }

  // Decals and painted-on holes float just off the surface and must not shade it; shadows are switched on after build.
  let shadowsSet = false;
  const update = () => {
    if (shadowsSet) return;
    shadowsSet = true;
    for (const m of unlit) m.castShadow = false;
  };
  return { update };
}

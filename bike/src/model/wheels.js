// Wheels: rims, spokes, hubs, rotors, tyres, valves and the rear axle hardware.
// Axle on Z, +Z drive side. Forward rolling turns the body about -Z, so the tread moves toward -theta.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MM = 0.001;

// ------------------------------------------------------------ 2D helpers
const polar = (r, deg) => [r * Math.cos(deg * DEG), r * Math.sin(deg * DEG)];

// Polyline through [x, y, radius] points with each corner rounded by its
// radius. Returns [x, y, sharp] where sharp marks corners left unrounded.
function fillet(pts, closed = false, arcStep = 0.3) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const rad = p[2] || 0;
    if (!rad || (!closed && (i === 0 || i === n - 1))) {
      out.push([p[0], p[1], true]);
      continue;
    }
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    let ux = a[0] - p[0];
    let uy = a[1] - p[1];
    let vx = b[0] - p[0];
    let vy = b[1] - p[1];
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    ux /= lu; uy /= lu; vx /= lv; vy /= lv;
    const ang = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (ang > Math.PI - 0.06) {
      out.push([p[0], p[1], false]);
      continue;
    }
    const tanHalf = Math.tan(ang / 2);
    const d = Math.min(rad / tanHalf, Math.min(lu, lv) * 0.48);
    const r = d * tanHalf;
    const bl = Math.hypot(ux + vx, uy + vy);
    const cd = r / Math.sin(ang / 2);
    const cx = p[0] + ((ux + vx) / bl) * cd;
    const cy = p[1] + ((uy + vy) / bl) * cd;
    const a0 = Math.atan2(p[1] + uy * d - cy, p[0] + ux * d - cx);
    let da = Math.atan2(p[1] + vy * d - cy, p[0] + vx * d - cx) - a0;
    while (da > Math.PI) da -= TAU;
    while (da < -Math.PI) da += TAU;
    const steps = Math.max(2, Math.ceil(Math.abs(da) / arcStep));
    for (let k = 0; k <= steps; k++) {
      const t = a0 + (da * k) / steps;
      out.push([cx + r * Math.cos(t), cy + r * Math.sin(t), false]);
    }
  }
  return out;
}

// Moves edge i (pts[i] -> pts[i + 1]) of a counter-clockwise polygon to its
// left by hw[i] and returns the new corners.
function insetPoly(pts, hw) {
  const n = pts.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    lines.push({ px: a[0] - (dy / l) * hw[i], py: a[1] + (dx / l) * hw[i], dx: dx / l, dy: dy / l });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const l0 = lines[(i - 1 + n) % n];
    const l1 = lines[i];
    const den = l0.dx * l1.dy - l0.dy * l1.dx;
    if (Math.abs(den) < 1e-9) {
      out.push([l1.px, l1.py]);
      continue;
    }
    const t = ((l1.px - l0.px) * l1.dy - (l1.py - l0.py) * l1.dx) / den;
    out.push([l0.px + l0.dx * t, l0.py + l0.dy * t]);
  }
  return out;
}

// ------------------------------------------------------------ 3D helpers
// Surface of revolution about Z from [r, z, sharp, v] profile points. Walking
// the profile counter-clockwise (r across, z up) gives outward normals.
function revolve(profile, segs, uRepeat = 1) {
  const pts = profile.filter((p, i) => i === 0 || Math.hypot(p[0] - profile[i - 1][0], p[1] - profile[i - 1][1]) > 1e-7);
  const n = pts.length;
  const segN = [];
  const len = [0];
  for (let k = 0; k < n - 1; k++) {
    const dr = pts[k + 1][0] - pts[k][0];
    const dz = pts[k + 1][1] - pts[k][1];
    const l = Math.hypot(dr, dz);
    segN.push([dz / l, -dr / l]);
    len.push(len[k] + l);
  }
  const blend = (a, b) => {
    const x = a[0] + b[0];
    const y = a[1] + b[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let k = 0; k < n - 1; k++) {
    const n0 = k > 0 && !pts[k][2] ? blend(segN[k - 1], segN[k]) : segN[k];
    const n1 = k < n - 2 && !pts[k + 1][2] ? blend(segN[k], segN[k + 1]) : segN[k];
    const base = pos.length / 3;
    for (const [kk, nn] of [[k, n0], [k + 1, n1]]) {
      const p = pts[kk];
      const v = p[3] !== undefined ? p[3] : len[kk] / len[n - 1];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * TAU;
        const c = Math.cos(a);
        const s = Math.sin(a);
        pos.push(p[0] * c, p[0] * s, p[1]);
        nor.push(nn[0] * c, nn[0] * s, nn[1]);
        uv.push((i / segs) * uRepeat, v);
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i;
      const b = base + segs + 1 + i;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Closed solid of revolution from a rounded [r, z, radius] outline in mm.
function latheMM(outline, segs) {
  const pts = fillet(outline.map(([r, z, rad]) => [r * MM, z * MM, (rad || 0) * MM]), true);
  pts.push([pts[0][0], pts[0][1], true]);
  return revolve(pts, segs);
}

// Flat plate in the XY plane from point-list outlines (mm), thickness along +Z.
function plateMM(outline, holes, thickness) {
  const toV = (p) => new THREE.Vector2(p[0] * MM, p[1] * MM);
  const shape = new THREE.Shape(outline.map(toV));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(toV)));
  return new THREE.ExtrudeGeometry(shape, { depth: thickness * MM, bevelEnabled: false });
}

function circleMM(cx, cy, r, n, start = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i / n) * TAU;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

// ------------------------------------------------------------ tyre section
// Casing half section from the crown (s = 0) to the bead, with lookup by arc length s.
// A superellipse tread cap ends at a shoulder; the sidewall swells below it and tucks into the rim hook at rimR.
function makeSection(crownR, capHalfW, capR, halfW, widestR, squareness, rimR) {
  const pts = [];
  const e = 2 / squareness;
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const f = (i / N) * 0.86 * (Math.PI / 2);
    pts.push([capR + (crownR - capR) * Math.cos(f) ** e, capHalfW * Math.sin(f) ** e]);
  }
  const bezier = (p0, p1, p2, p3, n) => {
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
      pts.push([
        w[0] * p0[0] + w[1] * p1[0] + w[2] * p2[0] + w[3] * p3[0],
        w[0] * p0[1] + w[1] * p1[1] + w[2] * p2[1] + w[3] * p3[1],
      ]);
    }
  };
  const sh = pts[N];
  const tl = Math.hypot(sh[0] - pts[N - 1][0], sh[1] - pts[N - 1][1]);
  const tan = [(sh[0] - pts[N - 1][0]) / tl, (sh[1] - pts[N - 1][1]) / tl];
  const wide = [widestR, halfW];
  const d = Math.hypot(sh[0] - wide[0], sh[1] - wide[1]) * 0.4;
  bezier(sh, [sh[0] + tan[0] * d, sh[1] + tan[1] * d], [wide[0] + d, wide[1]], wide, 12);
  bezier(wide, [wide[0] - 0.0085, wide[1]], [rimR + 0.0053, 0.0218], [rimR + 0.0005, 0.0153], 18);
  pts.push([rimR - 0.0055, 0.0149]);
  const S = [0];
  for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const nrm = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dr = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dr, dz);
    return [dz / l, -dr / l];
  });
  nrm[0] = [1, 0];
  const total = S[S.length - 1];
  // Point and outward normal at signed arc length s (negative = the -Z side).
  function at(s, out = {}) {
    const a = Math.min(Math.abs(s), total);
    let lo = 0;
    let hi = S.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid] <= a) lo = mid;
      else hi = mid;
    }
    const t = (a - S[lo]) / (S[hi] - S[lo] || 1);
    const sg = s < 0 ? -1 : 1;
    out.r = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t;
    out.z = sg * (pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t);
    const nr = nrm[lo][0] + (nrm[hi][0] - nrm[lo][0]) * t;
    const nz = nrm[lo][1] + (nrm[hi][1] - nrm[lo][1]) * t;
    const l = Math.hypot(nr, nz);
    out.nr = nr / l;
    out.nz = (sg * nz) / l;
    return out;
  }
  // Arc length at which the sidewall (below the shoulder) has radius r.
  function sAtR(r) {
    for (let i = N + 1; i < pts.length; i++) {
      if (pts[i][0] <= r) {
        const t = (pts[i - 1][0] - r) / (pts[i - 1][0] - pts[i][0]);
        return S[i - 1] + (S[i] - S[i - 1]) * t;
      }
    }
    return total;
  }
  return { pts, S, total, at, sAtR };
}

function casingGeometry(sec, segs, uRepeat) {
  const half = [];
  const last = sec.pts.length - 1;
  for (let i = 0; i <= last; i++) {
    const keep = i === last || i % (i <= 96 ? 6 : 3) === 0;
    if (keep) half.push([sec.pts[i][0], sec.pts[i][1], false, sec.S[i] / sec.total]);
  }
  const profile = [];
  for (let i = half.length - 1; i > 0; i--) profile.push([half[i][0], -half[i][1], false, half[i][3]]);
  for (const p of half) profile.push(p);
  return revolve(profile, segs, uRepeat);
}

// ------------------------------------------------------------ tread knobs
// Tapered knob with a grid top (a: leading -> trailing, b: inner -> outer): '#' full, '.' sipe, 'h' step, '-' none.
// u and s are tread-surface arc lengths: u around the tyre (leading edge at -u), s across it.
function addKnob(k, side, place, tris) {
  const A = k.a || [0, 1];
  const B = k.b || [0, 1];
  const cells = k.cells || ['#'];
  const embed = 0.0012;
  const H = k.h + embed;
  const level = { '#': 1, '.': 1 - (k.depth || 0.002) / H, h: 0.62 };
  const lead = k.lead ?? 0.0012;
  const trail = k.trail ?? 0.0012;
  const inner = k.inner ?? 0.0012;
  const outer = k.outer ?? 0.0012;
  const cr = Math.cos(k.rot || 0);
  const sr = Math.sin(k.rot || 0);
  const P = (a, b, t) => {
    const ut = (a - 0.5) * k.l;
    const vt = (b - 0.5) * k.w;
    const ub = -k.l / 2 - lead + a * (k.l + lead + trail);
    const vb = -k.w / 2 - inner + b * (k.w + inner + outer);
    const u = ub + (ut - ub) * t;
    const v = vb + (vt - vb) * t;
    return place(k.u + u * cr - v * sr, side * (k.s + u * sr + v * cr), -embed + H * t);
  };
  const tri = (p0, p1, p2) => (side > 0 ? tris.push(p0, p1, p2) : tris.push(p0, p2, p1));
  const quad = (p0, p1, p2, p3) => {
    tri(p0, p1, p2);
    tri(p0, p2, p3);
  };
  const h = (i, j) => (i < 0 || j < 0 || i >= cells.length || j >= cells[i].length ? undefined : level[cells[i][j]]);
  for (let i = 0; i < cells.length; i++) {
    for (let j = 0; j < cells[i].length; j++) {
      const top = h(i, j);
      if (top === undefined) continue;
      const c = [[A[i], B[j]], [A[i + 1], B[j]], [A[i + 1], B[j + 1]], [A[i], B[j + 1]]];
      quad(...c.map(([a, b]) => P(a, b, top)));
      const next = [h(i, j - 1), h(i + 1, j), h(i, j + 1), h(i - 1, j)];
      for (let e = 0; e < 4; e++) {
        const lo = next[e] === undefined ? 0 : next[e];
        if (lo >= top) continue;
        const c0 = c[e];
        const c1 = c[(e + 1) % 4];
        quad(P(c0[0], c0[1], top), P(c0[0], c0[1], lo), P(c1[0], c1[1], lo), P(c1[0], c1[1], top));
      }
    }
  }
}

// One circumferential repeat of the tread as a single flat-shaded geometry.
// Height is mixed into the UVs so the knob flanks are not streaked.
function treadUnit(knobs, sec, rRef) {
  const tmp = {};
  const place = (u, s, n) => {
    sec.at(s, tmp);
    const r = tmp.r + n * tmp.nr;
    const th = u / rRef;
    return [r * Math.cos(th), r * Math.sin(th), tmp.z + n * tmp.nz, u + n, s + n];
  };
  const tris = [];
  for (const k of knobs) {
    addKnob(k, 1, place, tris);
    if (k.s > 0) addKnob(k, -1, place, tris);
  }
  const pos = new Float32Array(tris.length * 3);
  const uv = new Float32Array(tris.length * 2);
  tris.forEach((p, i) => {
    pos.set([p[0], p[1], p[2]], i * 3);
    uv.set([p[3] / 0.012, p[4] / 0.012], i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Maxxis Assegai: close-set centre pair, transition knobs, wide centre pair,
// and alternating siped / L-shaped side knobs. Dimensions in mm.
function assegaiKnobs(P) {
  const side = { s: 31.3, w: 11.5, h: 5.8, lead: 1.5, trail: 1.5, inner: 3.0, outer: 0.8, depth: 1.6 };
  return [
    { u: 6, s: 5.5, l: 10.5, w: 9.6, h: 5.0, lead: 4.5, trail: 1.0, inner: 0.3, outer: 1.5, a: [0, 0.16, 0.25, 1], cells: ['#', '.', '#'], depth: 2.2 },
    { u: 10.5, s: 18.3, l: 8.5, w: 8.5, h: 5.0, lead: 3.0, trail: 1.0, inner: 1.5, outer: 1.5 },
    { u: 6 + P * 0.46, s: 11.6, l: 10.5, w: 13, h: 5.0, lead: 4.5, trail: 1.0, inner: 1.2, outer: 1.5, a: [0, 0.68, 1], b: [0, 0.44, 0.56, 1], cells: ['#.#', '###'], depth: 2.2 },
    { ...side, u: 6 + P * 0.365, l: 11, a: [0, 0.2, 0.28, 0.42, 0.5, 0.64, 0.72, 1], b: [0, 0.4, 0.86, 1], cells: ['###', '#.#', '###', '#.#', '###', '#.#', '###'] },
    { ...side, u: 6 + P * 0.865, l: 11.5, a: [0, 0.24, 0.76, 1], b: [0, 0.45, 0.55, 1], cells: ['###', '#.#', '###'] },
    { u: 6 + P * 0.865 - 2.6, s: 24.2, l: 6, w: 3.8, h: 4.4, lead: 1.5, trail: 1.0, inner: 2.5, outer: 0 },
  ];
}

// Schwalbe Nobby Nic (HS 602, 2021 on): four rows per repeat (narrow pair, wide pair, trio, wide pair), each
// block ramped at the front with two closed cross sipes; shoulder knobs alternate a long and a square block
// and stand on a stepped, ribbed buttress.
const NN_ROW_LAG = 3; // mm that each centre row trails the shoulder knob beside it
function nobbyNicKnobs(P) {
  const R = P / 4;
  const u0 = R / 2 + NN_ROW_LAG;
  const centre = { l: 9, h: 4.5, lead: 3.6, trail: 0.8, inner: 1.2, outer: 1.2, a: [0, 0.26, 0.36, 0.64, 0.74, 1], b: [0, 0.16, 0.84, 1], cells: ['###', '#.#', '###', '#.#', '###'], depth: 1.8 };
  const wide = { ...centre, s: 9.6, w: 9.8 };
  const side = { h: 5.5, lead: 1.4, trail: 1.4, inner: 2.6, outer: 0.6, depth: 1.6 };
  const long = { ...side, s: 28.6, l: 12, w: 11.5, a: [0, 0.15, 0.85, 1], b: [0, 0.44, 0.56, 1], cells: ['###', '#.#', '###'] };
  const square = { ...side, s: 28.1, l: 10, w: 12.5, a: [0, 0.17, 0.83, 1], b: [0, 0.28, 0.38, 0.62, 0.72, 1], cells: ['#####', '#.#.#', '#####'] };
  return [
    { ...centre, u: u0, s: 4.5, l: 8.6, w: 8.2, inner: 0.1 },
    { ...wide, u: u0 + R },
    { ...centre, u: u0 + 2 * R, s: 0, w: 11 },
    { ...centre, u: u0 + 2 * R + 0.8, s: 14.6, w: 8.4 },
    { ...wide, u: u0 + 3 * R },
    ...[long, square, long, square].flatMap((k, j) => {
      const u = R * (j + 0.5);
      const edge = k.s + k.w / 2 + k.outer;
      const rib = { u, l: k.l - 0.6, w: 0.9, lead: 0.3, trail: 0.3, inner: 0.25, outer: 0.45 };
      return [{ ...k, u }, { ...rib, s: edge + 0.9, h: 2.4 }, { ...rib, s: edge + 2.7, h: 1.6 }, { ...rib, s: edge + 4.5, h: 0.9 }];
    }),
  ];
}

// Section radii are absolute: the front sits on the 29 in rim, the rear on the 27.5 in rim.
const TYRES = {
  front: {
    label: 'Maxxis Assegai 29 x 2.5 (front)', model: 'ASSEGAI', size: '29x2.50WT', compound: 'MAXXGRIP', casing: 'EXO+',
    knobH: 0.0050, repeats: 50, capHalfW: 0.0258, capR: 0.3480, halfW: 0.0300, widestR: 0.3385, squareness: 2.5, knobs: assegaiKnobs,
    buttresses: 8, art: maxxisArt,
  },
  rear: {
    label: 'Schwalbe Nobby Nic 27.5 x 2.4 (rear)', size: '62-584 (27.5 x 2.40)', compound: 'SPEEDGRIP', casing: 'SUPER GROUND',
    knobH: 0.0045, repeats: 28, capHalfW: 0.0250, capR: 0.3285, halfW: 0.0297, widestR: 0.3195, squareness: 2.4, knobs: nobbyNicKnobs,
    buttresses: 0, art: schwalbeArt,
  },
};

// ------------------------------------------------------------ artwork
// Block capitals for the Maxxis hot patch, drawn as paths so the logo does
// not depend on installed fonts.
function drawMaxxis(g, x, y, w, h) {
  const widths = { M: 1.3, A: 1.28, X: 1.2, I: 0.36, S: 1.02 };
  const word = 'MAXXIS';
  const used = [...word].reduce((sum, c) => sum + widths[c] * h, 0);
  const gap = (w - used) / (word.length - 1);
  const poly = (pts, ox, W, rule) => {
    g.beginPath();
    for (const ring of pts) {
      ring.forEach(([px, py], i) => (i ? g.lineTo(ox + px * W, y + py * h) : g.moveTo(ox + px * W, y + py * h)));
      g.closePath();
    }
    g.fill(rule || 'nonzero');
  };
  let ox = x;
  for (const c of word) {
    const W = widths[c] * h;
    if (c === 'M') {
      poly([[[0, 1], [0, 0], [0.3, 0], [0.5, 0.5], [0.7, 0], [1, 0], [1, 1], [0.75, 1], [0.75, 0.42], [0.5, 0.92], [0.25, 0.42], [0.25, 1]]], ox, W);
    } else if (c === 'A') {
      poly([[[0, 1], [0.35, 0], [0.65, 0], [1, 1], [0.73, 1], [0.665, 0.78], [0.335, 0.78], [0.27, 1]], [[0.5, 0.24], [0.6, 0.56], [0.4, 0.56]]], ox, W, 'evenodd');
    } else if (c === 'X') {
      poly([[[0, 0], [0.33, 0], [1, 1], [0.67, 1]]], ox, W);
      poly([[[0.67, 0], [1, 0], [0.33, 1], [0, 1]]], ox, W);
    } else if (c === 'I') {
      poly([[[0, 0], [1, 0], [1, 1], [0, 1]]], ox, W);
    } else {
      const t = 0.25 * h;
      g.lineWidth = t;
      g.lineJoin = 'round';
      g.lineCap = 'butt';
      g.beginPath();
      g.moveTo(ox + W, y + t / 2);
      g.lineTo(ox + t / 2, y + t / 2);
      g.lineTo(ox + t / 2, y + h / 2);
      g.lineTo(ox + W - t / 2, y + h / 2);
      g.lineTo(ox + W - t / 2, y + h - t / 2);
      g.lineTo(ox, y + h - t / 2);
      g.stroke();
    }
    ox += W + gap;
  }
}

// Sidewall artwork: a texture atlas plus the strips that show parts of it. Each strip is centred at angle `at`,
// spans `len` along the sidewall between radii r, and shows the atlas rectangle [x0, x1, y0, y1] (canvas fractions).
// Maxxis atlas: three 1024 x 128 rows (logo, model name, spec labels), logo at the valve. The logo is the big one:
// about 190 mm long with 19 mm letters in the owner's photos, most of the sidewall height.
function maxxisArt(U, tyre) {
  const texture = U.artTexture(1024, 384, (g) => {
    g.clearRect(0, 0, 1024, 384);
    g.fillStyle = '#dcae1c';
    g.strokeStyle = '#dcae1c';
    drawMaxxis(g, 14, 10, 996, 108);

    const sans = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
    g.font = `italic 900 130px ${sans}`;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.save();
    g.translate(512, 128 + 66);
    // Fixed width, so the word is about 115 mm long whichever fallback font the browser picks.
    g.scale(Math.min(1.6, 790 / g.measureText(tyre.model).width), 1);
    g.strokeStyle = '#f2f2ee';
    g.lineWidth = 8;
    g.strokeText(tyre.model, 0, 0);
    g.fillStyle = 'rgba(242, 242, 238, 0.22)';
    g.fillText(tyre.model, 0, 0);
    g.restore();

    // Spec labels: size, compound block, casing and tubeless marks.
    const y = 256 + 64;
    g.textAlign = 'left';
    g.fillStyle = '#eeeeea';
    g.font = `700 54px ${sans}`;
    let x = 16;
    const text = (s, font) => {
      if (font) g.font = font;
      g.fillText(s, x, y + 3);
      x += g.measureText(s).width + 26;
    };
    text(tyre.size, `700 50px ${sans}`);
    g.fillStyle = '#e4442a';
    g.fillRect(x, y - 38, 92, 76);
    g.fillStyle = '#111';
    g.font = `900 58px ${sans}`;
    g.fillText('3C', x + 6, y + 4);
    x += 92 + 14;
    g.fillStyle = '#e4442a';
    text(tyre.compound, `italic 900 44px ${sans}`);
    g.strokeStyle = '#eeeeea';
    g.fillStyle = '#eeeeea';
    g.lineWidth = 4;
    for (const s of [tyre.casing, 'TR']) {
      g.font = `900 48px ${sans}`;
      const tw = g.measureText(s).width;
      g.strokeRect(x, y - 36, tw + 24, 72);
      g.fillText(s, x + 12, y + 3);
      x += tw + 24 + 20;
    }
  });
  const strips = (valve, side) => [
    { at: valve, len: 0.193, r: [0.3195, 0.3400], rect: [0, 1, 0, 1 / 3] },
    { at: valve + Math.PI, len: 0.150, r: [0.3200, 0.3400], rect: [0, 1, 1 / 3, 2 / 3] },
    { at: valve + Math.PI - side * 0.62, len: 0.108, r: [0.3252, 0.3352], rect: [0, 1, 2 / 3, 1] },
  ];
  return { texture, strips };
}

// Square block capitals of the Schwalbe sidewall print, as stroked centre lines: [closed, [x, y], ...] in a
// W x h box with stroke width t. N is the arch form used in the 2021 model names.
const BLOCK_GLYPHS = {
  S: (W, h, t) => [[false, [W, t / 2], [t / 2, t / 2], [t / 2, h / 2], [W - t / 2, h / 2], [W - t / 2, h - t / 2], [0, h - t / 2]]],
  C: (W, h, t) => [[false, [W, t / 2], [t / 2, t / 2], [t / 2, h - t / 2], [W, h - t / 2]]],
  H: (W, h, t) => [[false, [t / 2, 0], [t / 2, h]], [false, [W - t / 2, 0], [W - t / 2, h]], [false, [t / 2, h / 2], [W - t / 2, h / 2]]],
  W: (W, h, t) => [[false, [t / 2, 0], [t / 2, h - t / 2], [W - t / 2, h - t / 2], [W - t / 2, 0]], [false, [W / 2, h * 0.2], [W / 2, h - t / 2]]],
  A: (W, h, t) => [[false, [t / 2, h], [t / 2, t / 2], [W - t / 2, t / 2], [W - t / 2, h]], [false, [t / 2, h * 0.66], [W - t / 2, h * 0.66]]],
  L: (W, h, t) => [[false, [t / 2, 0], [t / 2, h - t / 2], [W, h - t / 2]]],
  B: (W, h, t) => [[true, [t / 2, t / 2], [W - t / 2, t / 2], [W - t / 2, h - t / 2], [t / 2, h - t / 2]], [false, [t / 2, h / 2], [W - t / 2, h / 2]]],
  E: (W, h, t) => [[false, [W, t / 2], [t / 2, t / 2], [t / 2, h - t / 2], [W, h - t / 2]], [false, [t / 2, h / 2], [W * 0.88, h / 2]]],
  N: (W, h, t) => [[false, [t / 2, h], [t / 2, t / 2], [W - t / 2, t / 2], [W - t / 2, h]]],
  O: (W, h, t) => [[true, [t / 2, t / 2], [W - t / 2, t / 2], [W - t / 2, h - t / 2], [t / 2, h - t / 2]]],
  Y: (W, h, t) => [[false, [t * 0.55, 0], [W / 2, h * 0.5], [W - t * 0.55, 0]], [false, [W / 2, h * 0.46], [W / 2, h]]],
  I: (W, h, t) => [[false, [W / 2, 0], [W / 2, h]]],
};

// Draws `word` to fill the width w: letters share the space left after the gaps, I takes one stroke width.
function drawBlockWord(g, word, x, y, w, h, gap, space, weight) {
  const t = h * weight;
  const chars = [...word];
  const wide = chars.filter((c) => c !== ' ' && c !== 'I').length;
  const fixed = chars.reduce((sum, c) => sum + (c === ' ' ? space - gap : c === 'I' ? t : 0), 0) + gap * (chars.length - 1);
  const W = (w - fixed) / wide;
  g.lineWidth = t;
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  let ox = x;
  for (const c of chars) {
    if (c === ' ') {
      ox += space;
      continue;
    }
    const cw = c === 'I' ? t : W;
    for (const [closed, ...pts] of BLOCK_GLYPHS[c](cw, h, t)) {
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(ox + px, y + py) : g.moveTo(ox + px, y + py)));
      if (closed) g.closePath();
      g.stroke();
    }
    ox += cw + gap;
  }
}

// Schwalbe atlas, 2048 x 512: SCHWALBE, NOBBY NIC, the compound and casing labels, the moulded size print.
// SCHWALBE reads clockwise with its tops to the tread; NOBBY NIC is turned over so it is upright at the bottom.
function schwalbeArt(U, tyre) {
  const sans = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
  const texture = U.artTexture(2048, 512, (g) => {
    g.clearRect(0, 0, 2048, 512);
    g.strokeStyle = '#8f9292';
    drawBlockWord(g, 'SCHWALBE', 4, 4, 2040, 120, 40, 0, 0.26);
    g.strokeStyle = '#ecece8';
    drawBlockWord(g, 'NOBBY NIC', 4, 132, 2040, 120, 36, 92, 0.3);

    // ADDIX compound label: blue for SpeedGrip.
    g.fillStyle = '#1d7fc6';
    g.fillRect(2, 258, 316, 124);
    g.fillStyle = '#f2f4f5';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = `italic 900 64px ${sans}`;
    g.save();
    g.translate(160, 302);
    g.scale(Math.min(1.2, 280 / g.measureText('ADDIX').width), 1);
    g.fillText('ADDIX', 0, 0);
    g.restore();
    g.font = `700 30px ${sans}`;
    g.save();
    g.translate(160, 354);
    g.scale(Math.min(1.2, 270 / g.measureText(tyre.compound).width), 1);
    g.fillText(tyre.compound, 0, 0);
    g.restore();

    // Casing label: three slanted bars, the top one outlined, the last one shorter.
    const bars = [[tyre.casing, 372, false], ['TL-EASY', 300, true], ['EVO', 196, true]];
    const skew = 0.42;
    bars.forEach(([text, len, filled], k) => {
      const y0 = 260 + k * 41;
      const hh = 37;
      const x0 = 356 + (2 - k) * hh * skew;
      g.beginPath();
      g.moveTo(x0 + hh * skew, y0);
      g.lineTo(x0 + hh * skew + len, y0);
      g.lineTo(x0 + len, y0 + hh);
      g.lineTo(x0, y0 + hh);
      g.closePath();
      g.fillStyle = '#ecece8';
      g.strokeStyle = '#ecece8';
      g.lineWidth = 3;
      if (filled) g.fill();
      g.stroke();
      g.fillStyle = filled ? '#111111' : '#ecece8';
      g.font = `italic 900 27px ${sans}`;
      g.textAlign = 'left';
      g.save();
      g.translate(x0 + hh * skew * 0.5 + 12, y0 + hh / 2 + 2);
      g.scale(Math.min(1.25, (len - 30) / g.measureText(text).width), 1);
      g.fillText(text, 0, 0);
      g.restore();
    });

    // Size print is moulded in the rubber, so it is only a shade lighter than the casing.
    // Two copies: the rotation arrow points forward on each side of the tyre.
    g.fillStyle = '#3d3d3d';
    g.textAlign = 'left';
    g.font = `700 44px ${sans}`;
    const prints = [`${tyre.size}   TUBELESS EASY   ROTATION >>>`, `<<< ROTATION   ${tyre.size}   TUBELESS EASY`];
    prints.forEach((print, k) => {
      g.save();
      g.translate(8, 426 + k * 56);
      g.scale(2030 / g.measureText(print).width, 1);
      g.fillText(print, 0, 0);
      g.restore();
    });
  });
  // Print band on the lower sidewall of the 27.5 tyre, 3.5 to 18.5 mm outside the rim edge.
  const rLo = 0.3020;
  const rHi = 0.3170;
  const strips = (valve, side) => {
    // The valve sits 6 deg clockwise of the middle of SCHWALBE; NOBBY NIC is 187 deg clockwise of it.
    const logo = valve + side * 6 * DEG;
    const name = logo - side * 187 * DEG;
    return [
      { at: logo, len: 0.267, r: [rLo, rHi], rect: [0, 1, 0, 0.25] },
      { at: logo - side * 29.6 * DEG, len: 0.040, r: [rLo - 0.0005, rHi + 0.0005], rect: [0, 320 / 2048, 0.5, 0.75] },
      // The model name is printed a fifth taller than the brand, which also makes its strokes as heavy as in the photos.
      { at: name, len: 0.231, r: [rLo - 0.0005, rHi + 0.0025], rect: [0, 1, 0.25, 0.5], flip: true },
      { at: name + side * 27.2 * DEG, len: 0.048, r: [rLo, rHi], rect: [352 / 2048, 752 / 2048, 0.5, 0.75], flip: true },
      { at: logo - side * 96 * DEG, len: 0.150, r: [0.3040, 0.3110], rect: side > 0 ? [0, 1, 400 / 512, 452 / 512] : [0, 1, 456 / 512, 508 / 512] },
    ];
  };
  return { texture, strips };
}

// Height map for the casing: crown at v = 0, bead at v = 1, one tread repeat per tile.
// `buttresses` is the number of moulded blocks under the side knobs per tile (0 where the tread models them).
function casingBump(mats, buttresses) {
  return mats.canvasTex(256, 512, (g, w, h) => {
    const Y = (v) => v * h;
    g.fillStyle = '#7a7a7a';
    g.fillRect(0, 0, w, h);
    // centre mould seam and faint tread texture
    g.fillStyle = '#9a9a9a';
    g.fillRect(0, Y(0), w, 3);
    // shoulder buttress blocks under the side knobs
    g.fillStyle = '#b4b4b4';
    for (let i = 0; i < buttresses; i++) g.fillRect((i * w) / buttresses + 6, Y(0.49), 20, Y(0.07));
    // fine sidewall hatching
    g.fillStyle = '#868686';
    for (let i = 0; i < 64; i++) g.fillRect(i * 4, Y(0.60), 2, Y(0.24));
    // bead lines next to the rim
    g.fillStyle = '#b0b0b0';
    g.fillRect(0, Y(0.875), w, 4);
    g.fillRect(0, Y(0.895), w, 4);
    g.fillRect(0, Y(0.915), w, 4);
  }, { srgb: false, repeat: [1, 1] });
}

// ------------------------------------------------------------ rotor
// TRP RS01E style 6 bolt rotor: zig-zag drilled track on twelve swept arms, a window above each bolt tab.
// Drawn as seen from outside the bike, then mirrored for the body frame. Units mm.
function rotorGeometry(outerR, thickness) {
  const Ri = outerR - 15.5;
  const hl = 2.7;
  const hr = 2.3;
  const ha = 2.2;
  const padR = 6.0;
  const holes = [];
  const arcTo = (a0, a1) => {
    const out = [];
    const n = Math.ceil((a1 - a0) / 5.5);
    for (let i = 1; i < n; i++) out.push(polar(Ri, a0 + ((a1 - a0) * i) / n));
    return out;
  };
  const rounded = (pts, radii) => fillet(pts.map((p, i) => [p[0], p[1], radii[i] || 0]), true, 0.4);
  const centre = [];
  const centreHw = [];
  for (let k = 0; k < 6; k++) {
    const f = k * 60;
    const T = polar(22, f);
    const N1 = polar(39, f - 13);
    const N2 = polar(43, f + 17);
    const N1n = polar(39, f + 47);
    const E1 = polar(Ri, f + 11);
    const E2 = polar(Ri, f + 44);
    const E1n = polar(Ri, f + 71);

    holes.push(rounded(insetPoly([T, N1, N2], [hl, hr, hl]), [1.6, 1.8, 1.8]));

    const a1 = arcTo(f + 11, f + 44);
    const w1 = insetPoly([N1, E1, ...a1, E2, N2], [ha, ...a1.map(() => 0), 0, ha, hr]);
    holes.push(rounded(w1, [2.5, 3, ...a1.map(() => 0), 3, 2.5]));

    const a2 = arcTo(f + 44, f + 71);
    const w2 = insetPoly([N2, E2, ...a2, E1n, N1n], [ha, ...a2.map(() => 0), 0, ha, hr]);
    holes.push(rounded(w2, [2.5, 3, ...a2.map(() => 0), 3, 2.5]));

    centre.push(T, N2, N1n);
    centreHw.push(hl, hr, hl);
  }
  // Centre opening: replace the corner at each tab with an arc round the bolt pad.
  const inner = insetPoly(centre, centreHw);
  const opening = [];
  const w = Math.sqrt(padR * padR - hl * hl);
  for (let k = 0; k < 6; k++) {
    const T = centre[k * 3];
    const prev = centre[(k * 3 + 17) % 18];
    const next = centre[k * 3 + 1];
    const edge = (a, b) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy);
      return [dx / l, dy / l];
    };
    const d0 = edge(prev, T);
    const d1 = edge(T, next);
    const q0 = [T[0] - d0[1] * hl - d0[0] * w, T[1] + d0[0] * hl - d0[1] * w];
    const q1 = [T[0] - d1[1] * hl + d1[0] * w, T[1] + d1[0] * hl + d1[1] * w];
    const a0 = Math.atan2(q0[1] - T[1], q0[0] - T[0]);
    let da = Math.atan2(q1[1] - T[1], q1[0] - T[0]) - a0;
    while (da > 0) da -= TAU;
    for (let i = 0; i <= 10; i++) {
      const a = a0 + (da * i) / 10;
      opening.push([T[0] + padR * Math.cos(a), T[1] + padR * Math.sin(a), 0]);
    }
    opening.push([inner[k * 3 + 1][0], inner[k * 3 + 1][1], 3.5]);
    opening.push([inner[k * 3 + 2][0], inner[k * 3 + 2][1], 3.5]);
  }
  holes.push(fillet(opening, true, 0.4));

  const rows = [outerR - 4.0, outerR - 7.8, outerR - 11.6];
  for (let i = 0; i < 96; i++) {
    const [x, y] = polar(rows[[0, 1, 2, 1][i % 4]], i * 3.75);
    holes.push(circleMM(x, y, 1.9, 8));
  }
  const mirror = (pts) => pts.map((p) => [p[0], -p[1]]);
  const g = plateMM(circleMM(0, 0, outerR, 96), holes.map(mirror), thickness);
  g.translate(0, 0, (-thickness * MM) / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 40, uv.getY(i) * 40);
  return g;
}

// ------------------------------------------------------------ module
export function build(ctx) {
  const { SPEC, mats, U, bodies } = ctx;
  const { WHEEL, PT } = SPEC;
  // Small or flat parts that are left out of the shadow pass.
  const noShadow = [];

  // Polished silver shells read as mid grey with dark reflections in the owner's photos, not white.
  const hubMetal = mats.custom('wheels.hubPolished', (T) => new T.MeshStandardMaterial({ color: 0x9da1a8, metalness: 1, roughness: 0.3 }));
  // One casing material per bump map: the Maxxis map carries buttress blocks, the Schwalbe map does not.
  const casingMat = (n) => mats.custom(`wheels.casing.${n}`, (T) => new T.MeshStandardMaterial({ color: 0x151515, metalness: 0, roughness: 0.88, bumpMap: casingBump(mats, n), bumpScale: 1.5 }));

  const merged = (...geos) => U.mergeGeometries(geos.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
    return n;
  }), false);
  const mesh = (geo, mat) => new THREE.Mesh(geo, mat);
  // Cylinder along Z between z0 and z1 (mm), optionally offset in XY.
  const cylZ = (r, z0, z1, radial = 24, x = 0, y = 0) => {
    const g = new THREE.CylinderGeometry(r * MM, r * MM, Math.abs(z1 - z0) * MM, radial);
    g.rotateX(Math.PI / 2);
    g.translate(x * MM, y * MM, ((z0 + z1) / 2) * MM);
    return g;
  };

  // ---------------------------------------------------------------- rim
  // Same section on both wheels; only the radius differs (29 front, 27.5 rear).
  const rimBedR = (w) => w.rimOuterRadius - WHEEL.rimDepth;
  const rimGeometry = (w) => {
    const ro = w.rimOuterRadius;
    const bedR = rimBedR(w);
    const wo = WHEEL.rimOuterWidth / 2;
    const wi = WHEEL.rimInnerWidth / 2;
    const well = ro - 0.008;
    const half = [
      [well, wi, 0],
      [ro, wi, 0.0006],
      [ro, wo, 0.0008],
      [ro - 0.013, wo, 0.007],
      [bedR, 0.0075, 0.005],
    ];
    const loop = [...half, ...half.slice().reverse().map(([r, z, rad]) => [r, -z, rad])];
    const pts = fillet(loop, true, 0.5);
    pts.push([pts[0][0], pts[0][1], true]);
    return revolve(pts, 96);
  };

  // ---------------------------------------------------------------- spokes
  const spokeGeo = new THREE.CylinderGeometry(0.001, 0.001, 1, 8, 1, true);
  const flangeT = 3.2 * MM;
  const elbowGeo = (() => {
    const t = flangeT / 2;
    const head = new THREE.CylinderGeometry(0.0012, 0.0019, 0.0009, 8);
    head.translate(0, -t - 0.00045, 0);
    const pin = new THREE.CylinderGeometry(0.001, 0.001, flangeT + 0.0011, 6, 1, true);
    pin.translate(0, 0.00055, 0);
    const bend = new THREE.SphereGeometry(0.00105, 6, 4);
    bend.translate(0, t + 0.0011, 0);
    return merged(head, pin, bend);
  })();
  const nippleGeo = (() => {
    const flats = new THREE.CylinderGeometry(0.0023, 0.0023, 0.0056, 4);
    flats.translate(0, -0.0062, 0);
    const neck = new THREE.CylinderGeometry(0.0019, 0.0016, 0.001, 8);
    neck.translate(0, -0.0095, 0);
    const shank = new THREE.CylinderGeometry(0.00195, 0.00195, 0.0044, 8);
    shank.translate(0, -0.0012, 0);
    return merged(flats, neck, shank);
  })();
  nippleGeo.computeVertexNormals();

  // Laced 3-cross to nipples on the rim bed at bedR; spoke lengths follow from the flange and bed positions.
  function buildSpokes(flanges, bedR) {
    const g = U.tag(new THREE.Group(), 'wheels', 'Spokes');
    const n = WHEEL.spokeCount;
    const per = n / 2;
    const delta = (3 * TAU) / per;
    const spokes = new THREE.InstancedMesh(spokeGeo, mats.steel, n);
    const elbows = new THREE.InstancedMesh(elbowGeo, mats.steel, n);
    const nipples = new THREE.InstancedMesh(nippleGeo, mats.silverAno, n);
    const Y = new THREE.Vector3(0, 1, 0);
    const Z = new THREE.Vector3(0, 0, 1);
    const H = new THREE.Vector3();
    const R = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const one = new THREE.Vector3(1, 1, 1);
    const scl = new THREE.Vector3();
    let i = 0;
    flanges.forEach((fl, f) => {
      const sg = Math.sign(fl.z);
      for (let j = 0; j < per; j++) {
        const phiH = (j * TAU) / per + (f ? TAU / n : 0);
        const trailing = j % 2 === 0;
        const phiR = phiH + (trailing ? delta : -delta);
        // Trailing spokes have their heads outside the flange and run along its inner face.
        const face = trailing ? -sg : sg;
        H.set(fl.r * Math.cos(phiH), fl.r * Math.sin(phiH), fl.z + face * (flangeT / 2 + 0.0011));
        R.set(bedR * Math.cos(phiR), bedR * Math.sin(phiR), sg * 0.0012);
        dir.subVectors(R, H);
        const len = dir.length() - 0.006;
        dir.normalize();
        q.setFromUnitVectors(Y, dir);
        m.compose(pos.copy(H).addScaledVector(dir, len / 2), q, scl.set(1, len, 1));
        spokes.setMatrixAt(i, m);
        m.compose(R, q, one);
        nipples.setMatrixAt(i, m);
        q.setFromUnitVectors(Y, dir.copy(Z).multiplyScalar(face));
        m.compose(pos.set(H.x, H.y, fl.z), q, one);
        elbows.setMatrixAt(i, m);
        i++;
      }
    });
    g.add(spokes, elbows, nipples);
    noShadow.push(elbows, nipples);
    return g;
  }

  // ---------------------------------------------------------------- hubs
  // Six-lobed rotor mount, outer face at z1 (mm), on the non-drive side.
  const rotorMount = (z0, z1) => {
    const pts = [];
    for (let k = 0; k < 6; k++) {
      pts.push([...polar(27.5, k * 60 - 12), 4], [...polar(27.5, k * 60 + 12), 4], [...polar(20.5, k * 60 + 30), 6]);
    }
    const g = plateMM(fillet(pts, true, 0.3), [circleMM(0, 0, 19.5, 32)], Math.abs(z1 - z0));
    g.translate(0, 0, Math.min(z0, z1) * MM);
    return g;
  };

  function frontHub() {
    const g = new THREE.Group();
    const shell = latheMM([
      [15.5, -46.2], [15.5, -43.1], [20, -43.1], [20, -38.6, 1], [17, -35.5, 3], [17, -30.5, 4], [21.5, -26.2, 1.5],
      [21.5, -25.1], [32.2, -25.1], [33, -24.3], [33, -22.7], [32.2, -21.9], [21.5, -21.9],
      [19, -17, 6], [17, -8, 15], [17, 19, 15], [19, 28, 6],
      [21.5, 32.9], [32.2, 32.9], [33, 33.7], [33, 35.3], [32.2, 36.1], [20, 36.1, 1.5], [20, 44, 2.5], [16, 47.5, 1], [16, 48.5],
      [8.2, 48.5], [8.2, -46.2],
    ], 48);
    g.add(mesh(merged(shell, rotorMount(-43.35, -39.5)), hubMetal));
    const capL = latheMM([[10.5, -55], [10.5, -51.5, 0.6], [13, -50.5, 0.6], [13, -46.2], [7.6, -46.2], [7.6, -55]], 32);
    const capR = latheMM([[13, 48.5], [13, 51, 0.6], [10.5, 52, 0.6], [10.5, 55], [7.6, 55], [7.6, 48.5]], 32);
    g.add(mesh(merged(capL, capR), mats.blackAno));
    return { group: U.tag(g, 'wheels', 'Front hub'), flanges: [{ z: -0.0235, r: 0.029 }, { z: 0.0345, r: 0.029 }] };
  }

  function rearHub() {
    const g = new THREE.Group();
    // The threaded freewheel boss stays inside r = 17.5 mm from z = 42.5 mm outward.
    const shell = latheMM([
      [15.5, -53.6], [15.5, -50.6], [20, -50.6], [20, -46.4, 1], [17.5, -43.5, 2.5], [17.5, -38, 4], [22.5, -33.7, 1.5],
      [22.5, -32.6], [33.7, -32.6], [34.5, -31.8], [34.5, -30.2], [33.7, -29.4], [22.5, -29.4],
      [20, -24, 6], [18, -14, 15], [18, 14, 15], [20, 24, 6],
      [22.5, 29.4], [33.7, 29.4], [34.5, 30.2], [34.5, 31.8], [33.7, 32.6], [22, 32.6, 1], [22, 42.5, 0.8], [17.2, 42.5], [17.2, 59, 0.5],
      [8.5, 59], [8.5, -53.6],
    ], 48);
    g.add(mesh(merged(shell, rotorMount(-50.85, -46.8)), hubMetal));
    return { group: U.tag(g, 'wheels', 'Rear hub'), flanges: [{ z: -0.031, r: 0.030 }, { z: 0.031, r: 0.030 }] };
  }

  // Parts of the bolt-on rear axle that do not turn: they go on the swingarm.
  function rearAxle() {
    const g = new THREE.Group();
    g.position.fromArray(PT.swingarm.rearAxle);
    const steel = [];
    const black = [];
    const brass = [];
    steel.push(cylZ(5, -76, 76, 16));
    for (const s of [-1, 1]) {
      const z = (v) => s * v;
      const inner = s < 0 ? 53.6 : 59;
      const lock = [[5.2, inner], [9.5, inner], [9.5, inner + 3.5, 0.5], [11, inner + 4.5, 0.5], [11, 67.5], [12.5, 67.5], [12.5, 69.5], [5.2, 69.5]];
      const washer = [[5.2, 75.5], [10.6, 75.5, 0.7], [11.5, 76.4], [11.5, 80.1, 0.7], [10.6, 81], [5.2, 81]];
      const head = [[0, 81], [8, 81], [8, 85.5], [0, 85.5]];
      // A profile listed for +z is counter-clockwise; mirroring flips it, so reverse.
      const side = (o) => (s > 0 ? o.map(([r, v, rad]) => [r, v, rad]) : o.map(([r, v, rad]) => [r, z(v), rad]).reverse());
      steel.push(latheMM(side(lock), 24));
      brass.push(latheMM(side(washer), 28));
      black.push(latheMM(side(head), 24));
      const socket = plateMM(fillet(circleMM(0, 0, 8, 24).map(([x, y]) => [x, y, 0]), true), [circleMM(0, 0, 4.1, 6)], 4.5);
      socket.translate(0, 0, (s > 0 ? 85.5 : -90) * MM);
      black.push(socket);
    }
    const boltMat = mats.custom('wheels.boltBlack', (T) => new T.MeshStandardMaterial({ color: 0x0e0e10, metalness: 0.9, roughness: 0.32 }));
    g.add(U.tag(mesh(merged(...steel), mats.steel), 'wheels', 'Rear axle'));
    g.add(U.tag(mesh(merged(...black), boltMat), 'wheels', 'Axle bolt'));
    g.add(U.tag(mesh(merged(...brass), mats.brass), 'brass', 'Axle hardware'));
    return g;
  }

  // ---------------------------------------------------------------- rotor
  const rotorGeo = rotorGeometry((WHEEL.front.rotorDia / 2) / MM, WHEEL.rotorThickness / MM);
  const boltGeo = (() => {
    const parts = [];
    for (let k = 0; k < 6; k++) {
      const [x, y] = polar(22, k * 60);
      const t = WHEEL.rotorThickness / MM / 2;
      const head = new THREE.CylinderGeometry(3.4 * MM, 4.4 * MM, 2.4 * MM, 16);
      head.rotateX(Math.PI / 2);
      head.translate(x * MM, y * MM, (-t - 1.2) * MM);
      parts.push(head);
    }
    return merged(...parts);
  })();

  function buildRotor(z, which) {
    const g = U.tag(new THREE.Group(), 'rotors', `TRP 180 mm rotor (${which})`);
    g.position.z = z;
    const bolts = mesh(boltGeo, mats.steelDark);
    g.add(mesh(rotorGeo, mats.steelBrushed), bolts);
    noShadow.push(bolts);
    return g;
  }

  // ---------------------------------------------------------------- tyre
  function buildTyre(spec, w) {
    const g = U.tag(new THREE.Group(), 'tires', spec.label);
    const crownR = w.tyreRadius - spec.knobH;
    const sec = makeSection(crownR, spec.capHalfW, spec.capR, spec.halfW, spec.widestR, spec.squareness, w.rimOuterRadius);
    const casing = mesh(casingGeometry(sec, 96, spec.repeats), casingMat(spec.buttresses));
    g.add(casing);

    const pitch = (TAU * crownR) / spec.repeats;
    const scale = (k) => {
      const o = { ...k };
      for (const key of ['u', 's', 'l', 'w', 'h', 'lead', 'trail', 'inner', 'outer', 'depth']) if (o[key] !== undefined) o[key] *= MM;
      return o;
    };
    const unit = treadUnit(spec.knobs(pitch / MM).map(scale), sec, crownR);
    const tread = new THREE.InstancedMesh(unit, mats.rubber, spec.repeats);
    const m = new THREE.Matrix4();
    for (let i = 0; i < spec.repeats; i++) tread.setMatrixAt(i, m.makeRotationZ((i * TAU) / spec.repeats));
    g.add(tread);
    noShadow.push(tread);
    return { group: g, sec };
  }

  // Sidewall artwork: strips lifted just off the casing. A strip reads clockwise with the letter tops toward
  // the tread on both sides; a flipped strip is turned over (tops toward the hub, reading counter-clockwise).
  function buildHotPatches(spec, sec, valveAngle) {
    const art = spec.art(U, spec);
    const mat = new THREE.MeshStandardMaterial({ map: art.texture, transparent: true, roughness: 0.75, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    const tmp = {};
    const strip = (side, { at, len, r: [rLo, rHi], rect: [x0, x1, y0, y1], flip = false }) => {
      const s0 = sec.sAtR(rLo);
      const s1 = sec.sAtR(rHi);
      const ang = len / ((rLo + rHi) / 2);
      const turn = flip ? -side : side;
      const na = Math.max(8, Math.round(ang / 0.035));
      const nb = 5;
      const base = pos.length / 3;
      for (let i = 0; i <= na; i++) {
        const th = at - turn * (i / na - 0.5) * ang;
        for (let j = 0; j <= nb; j++) {
          sec.at(side * (s0 + ((s1 - s0) * j) / nb), tmp);
          const r = tmp.r + tmp.nr * 0.0003;
          pos.push(r * Math.cos(th), r * Math.sin(th), tmp.z + tmp.nz * 0.0003);
          nor.push(tmp.nr * Math.cos(th), tmp.nr * Math.sin(th), tmp.nz);
          const f = flip ? 1 - j / nb : j / nb;
          uv.push(x0 + (x1 - x0) * (i / na), 1 - (y1 + (y0 - y1) * f));
        }
      }
      for (let i = 0; i < na; i++) {
        for (let j = 0; j < nb; j++) {
          const a = base + i * (nb + 1) + j;
          const b = a + nb + 1;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    };
    for (const side of [1, -1]) {
      for (const st of art.strips(valveAngle, side)) strip(side, st);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    mat.side = THREE.DoubleSide;
    const patch = mesh(geo, mat);
    noShadow.push(patch);
    return patch;
  }

  // ---------------------------------------------------------------- valve
  function buildValve(angle, bedR) {
    const g = new THREE.Group();
    // Built along +Z from the rim bed toward the hub, then turned to point inward.
    const stem = latheMM([[0, -2], [5.4, -2], [5.4, 0.2, 0.4], [5.4, 3.4, 0.5], [4.3, 3.6], [4.3, 4.6, 0.3], [3, 4.8], [3, 33], [0, 33]], 14);
    const cap = latheMM([[0, 30], [3.3, 30], [3.9, 30.6, 0.3], [3.9, 41.5, 0.8], [3.1, 45.5, 1.5], [1.6, 47, 0.8], [0, 47]], 14);
    g.add(U.tag(mesh(stem, mats.brass), 'wheels', 'Tubeless valve'));
    g.add(U.tag(mesh(cap, mats.brass), 'brass', 'Valve cap'));
    noShadow.push(...g.children);
    g.position.set(bedR * Math.cos(angle), bedR * Math.sin(angle), 0);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-Math.cos(angle), -Math.sin(angle), 0));
    return g;
  }

  // ---------------------------------------------------------------- assembly
  // Valve angles sit between two spokes that lean away from each other.
  const wheels = [
    { body: 'frontWheel', w: WHEEL.front, tyre: TYRES.front, hub: frontHub(), which: 'front', valve: 174.375 * DEG },
    { body: 'rearWheel', w: WHEEL.rear, tyre: TYRES.rear, hub: rearHub(), which: 'rear', valve: 39.375 * DEG },
  ];
  for (const wl of wheels) {
    const body = bodies[wl.body];
    body.add(U.tag(mesh(rimGeometry(wl.w), mats.blackAno), 'wheels', 'Rim'));
    body.add(buildSpokes(wl.hub.flanges, rimBedR(wl.w)));
    body.add(wl.hub.group);
    body.add(buildRotor(wl.w.rotorZ, wl.which));
    const tyre = buildTyre(wl.tyre, wl.w);
    tyre.group.add(buildHotPatches(wl.tyre, tyre.sec, wl.valve));
    body.add(tyre.group);
    body.add(buildValve(wl.valve, rimBedR(wl.w)));
  }
  bodies.swingarm.add(rearAxle());

  let pending = true;
  return {
    // bike.js turns shadows on for every mesh after build, so this runs once afterwards.
    update() {
      if (!pending) return;
      pending = false;
      for (const m of noShadow) m.castShadow = false;
    },
  };
}

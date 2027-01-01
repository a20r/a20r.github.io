// Owner: rider:figure. Signed distance fields of rounded shapes in the bones' spaces, blended into surfaces at the bind pose, and the
// tools that turn a field into a mesh once at build time: surface nets on a grid, projection onto the zero, quadric decimation.

// ------------------------------------------------------------------ pacing
export const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const SLICE = 2.5; // ms of work between two yields: the trail's pacer wants one at least every 4 ms
// counts calls and says when a slice of work is used up
export const due = (tk) => ((++tk.n & 7) === 0 && now() - tk.t > SLICE);
export function* pause(tk) {
  const t = now();
  if (t - tk.t > tk.worst) tk.worst = t - tk.t;
  yield tk.progress;
  tk.t = now();
}
export const overSlice = (tk) => now() - tk.t > SLICE;
// runs body(i) for i from 0 to n in a plain function, yielding between slices: the generator itself stays out of the loop,
// where it would run unoptimised and box every number
export function* rows(n, body, tk) {
  const some = (i) => {
    for (; i < n; i++) {
      body(i);
      if (due(tk)) return i + 1;
    }
    return n;
  };
  for (let i = 0; i < n; ) {
    i = some(i);
    if (i < n) yield* pause(tk);
  }
}

// ------------------------------------------------------------------ math (build time only)
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qaxis = (ax, deg) => {
  const l = Math.hypot(ax[0], ax[1], ax[2]);
  const s = Math.sin((deg * Math.PI) / 360) / l;
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos((deg * Math.PI) / 360)];
};
export const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const qeuler = (r) => qmul(qmul(qaxis([0, 0, 1], r[2] || 0), qaxis([0, 1, 0], r[1] || 0)), qaxis([1, 0, 0], r[0] || 0));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// ------------------------------------------------------------------ shapes
// A shape is { bone, kind, op, k, tone, ... } in the bone's space. kinds: 0 ellipsoid (centre c, radii r, turn rot in degrees about
// X, Y then Z), 1 round cone (a, b, radii ra, rb), 2 rounded box (c, half sizes h, corner rr, rot), 3 elliptic band (c, radii rx, rz,
// half height hy, edge rr, rot), 4 plane (normal n, offset o: keeps n.p < o), 6 folds (displacement along a segment a to b).
// ops: 0 smooth union, 1 smooth cut, 2 smooth intersection, 3 displacement.
export const ell = (bone, c, r, k = 0.02, rot = null, tone = null) => ({ bone, kind: 0, c, r, k, rot, op: 0, tone });
export const cone = (bone, a, b, ra, rb, k = 0.02, tone = null) => ({ bone, kind: 1, a, b, ra, rb, k, op: 0, tone });
export const box = (bone, c, h, rr, k = 0.01, rot = null, tone = null) => ({ bone, kind: 2, c, h, rr, k, rot, op: 0, tone });
export const band = (bone, c, rx, rz, hy, rr, k = 0.01, rot = null, tone = null) => ({ bone, kind: 3, c, rx, rz, hy, rr, k, rot, op: 0, tone });
export const plane = (bone, n, o, k = 0) => ({ bone, kind: 4, n, o, k, op: 2 });
// folds: amplitude amp (m), wavelength along the segment lam (0: none), lobes round it n, wobble of the rings wob, reach from the
// axis R, the stretch of the segment they cover t0..t1 (0 at a, 1 at b), facing: [azimuth centre, half width] in degrees, 0 is the
// bone's +X turned about the segment (null: all round)
export const folds = (bone, a, b, o) => ({ bone, kind: 6, op: 3, k: 0, a, b, amp: o.amp, lam: o.lam || 0, lobes: o.n || 0, wob: o.wob || 0,
  R: o.R || 0.1, t0: o.t0 ?? 0, t1: o.t1 ?? 1, face: o.face || null, phase: o.phase || 0, tone: null });
export const cut = (s, k = 0.004) => ({ ...s, op: 1, k });
export const keep = (s, k = 0) => ({ ...s, op: 2, k });
export const tone = (s, t) => ({ ...s, tone: t });

const mz = (v) => [v[0], v[1], -v[2]];
// the left side's copy of a right-side shape
export function mirror(s) {
  const t = { ...s, bone: s.bone.replace(/R$/, 'L') };
  for (const key of ['c', 'a', 'b', 'n']) if (Array.isArray(s[key])) t[key] = mz(s[key]);
  if (s.rot) t.rot = [-s.rot[0], -s.rot[1], s.rot[2]];
  if (s.face) t.face = [-s.face[0], s.face[1]];
  return t;
}
export const both = (list) => [...list, ...list.map(mirror)];

// ------------------------------------------------------------------ compile and pack
const STRIDE = 34;

// Compiles a surface into records in the bind pose's world space and packs them, STRIDE numbers a record: kind, op, blend, bounding
// sphere (radius, centre), the local frame's origin, world to local rows, the shape's own numbers, its tone.
export function compile(list, skeleton, bind, tones, inset = 0) {
  const I = skeleton.index;
  // unions, then displacement, then cuts and intersections in the order given
  const sorted = [...list].sort((a, b) => (a.op === 0 ? 0 : a.op === 3 ? 1 : 2) - (b.op === 0 ? 0 : b.op === 3 ? 1 : 2));
  const recs = sorted.map((s) => {
    const bi = I[s.bone];
    if (bi === undefined) throw new Error(`rider shape on unknown bone ${s.bone}`);
    const q = bind.wq[bi];
    const t = bind.wp[bi];
    const world = (p) => {
      const w = qrot(q, p);
      return [t[0] + w[0], t[1] + w[1], t[2] + w[2]];
    };
    const r = { ...s, bi, q, t };
    let frame = q;
    let origin = t;
    if (s.kind === 0 || s.kind === 2 || s.kind === 3) {
      frame = s.rot ? qmul(q, qeuler(s.rot)) : q;
      origin = world(s.c);
    } else if (s.kind === 6) {
      const A = world(s.a);
      const B = world(s.b);
      const ax = norm([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
      // reference across the axis: the bone's +X, or +Z when the segment runs along X
      let ref = qrot(q, Math.abs(s.b[0] - s.a[0]) > 0.7 * Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]) ? [0, 1, 0] : [1, 0, 0]);
      let u = cross(ax, cross(ref, ax));
      u = norm(u);
      const v = cross(u, ax);
      r.rows = [...u, ...ax, ...v];
      origin = A;
      r.L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
      r.bc = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
      r.br = r.L / 2 + r.R + 0.04;
    }
    if (s.kind !== 6) {
      // rows are the local axes in world space; a point's local coordinates are rows . (p - origin)
      const ax = qrot(frame, [1, 0, 0]);
      const ay = qrot(frame, [0, 1, 0]);
      const az = qrot(frame, [0, 0, 1]);
      r.rows = [...ax, ...ay, ...az];
    }
    r.origin = origin;
    // bounding sphere in world space (radius 0: none)
    if (s.kind === 0) {
      r.bc = origin;
      r.br = Math.max(...s.r);
    } else if (s.kind === 1) {
      const A = world(s.a);
      const B = world(s.b);
      r.bc = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
      r.br = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) / 2 + Math.max(s.ra, s.rb);
    } else if (s.kind === 2) {
      r.bc = origin;
      r.br = Math.hypot(...s.h);
    } else if (s.kind === 3) {
      r.bc = origin;
      r.br = Math.hypot(Math.max(s.rx, s.rz), s.hy);
    } else if (s.kind === 4) r.br = 0;
    r.toneIndex = s.tone && tones ? tones.indexOf(s.tone) : -1;
    return r;
  });
  const F = new Float64Array((recs.length + (inset ? 1 : 0)) * STRIDE);
  // last, a record that moves the whole surface inward by inset (op 4)
  if (inset) {
    F[recs.length * STRIDE + 1] = 4;
    F[recs.length * STRIDE + 19] = inset;
  }
  recs.forEach((r, i) => {
    const o = i * STRIDE;
    F[o] = r.kind;
    F[o + 1] = r.op;
    F[o + 2] = r.k;
    F[o + 3] = r.br || 0;
    if (r.bc) F.set(r.bc, o + 4);
    F.set(r.origin, o + 7);
    F.set(r.rows, o + 10);
    const P = o + 19;
    switch (r.kind) {
      case 0:
        F.set(r.r, P);
        break;
      case 1:
        F.set(r.a, P);
        F.set(r.b, P + 3);
        F[P + 6] = r.ra;
        F[P + 7] = r.rb;
        break;
      case 2:
        F.set(r.h, P);
        F[P + 3] = r.rr;
        break;
      case 3:
        F[P] = r.rx;
        F[P + 1] = r.rz;
        F[P + 2] = r.hy;
        F[P + 3] = r.rr;
        break;
      case 4: {
        const l = Math.hypot(r.n[0], r.n[1], r.n[2]);
        F[P] = r.n[0] / l;
        F[P + 1] = r.n[1] / l;
        F[P + 2] = r.n[2] / l;
        F[P + 3] = r.o;
        break;
      }
      default: {
        F[P] = r.L;
        F[P + 1] = r.lam;
        F[P + 2] = r.amp;
        F[P + 3] = r.lobes;
        F[P + 4] = r.wob;
        F[P + 5] = r.R;
        F[P + 6] = r.t0;
        F[P + 7] = r.t1;
        F[P + 8] = r.face ? (r.face[0] * Math.PI) / 180 : 0;
        F[P + 9] = r.face ? Math.cos((r.face[1] * Math.PI) / 180) : -2;
        F[P + 10] = r.phase;
      }
    }
    F[o + 33] = r.toneIndex;
  });
  return { recs, F };
}

function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const sstep = (a, b, x) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

// Field of a packed surface at a world point; per (optional): the raw distance of each record.
export function field(F, x, y, z, per) {
  fieldAt(F, x, y, z, per);
  return AT[0];
}
// The same into AT[0]: a number returned from a call that is not inlined is boxed, and the grid asks millions of times.
export const AT = new Float64Array(1);
export function fieldAt(F, x, y, z, per) {
  let d = Infinity;
  const end = F.length;
  for (let o = 0, i = 0; o < end; o += STRIDE, i++) {
    const op = F[o + 1];
    if (op === 4) {
      d += F[o + 19];
      if (per !== null) per[i] = 0;
      continue;
    }
    const k = F[o + 2];
    const br = F[o + 3];
    // a shape whose bounding sphere is farther than the blend reaches cannot change the union or the cut
    if (per === null && br > 0 && d !== Infinity) {
      const bx = x - F[o + 4];
      const by = y - F[o + 5];
      const bz = z - F[o + 6];
      const lb = Math.sqrt(bx * bx + by * by + bz * bz) - br;
      if (op === 0 && lb >= d + k) continue;
      if (op === 1 && lb >= k - d) continue;
      if (op === 3 && lb > 0) continue;
    }
    const dx = x - F[o + 7];
    const dy = y - F[o + 8];
    const dz = z - F[o + 9];
    const px = F[o + 10] * dx + F[o + 11] * dy + F[o + 12] * dz;
    const py = F[o + 13] * dx + F[o + 14] * dy + F[o + 15] * dz;
    const pz = F[o + 16] * dx + F[o + 17] * dy + F[o + 18] * dz;
    const P = o + 19;
    const kind = F[o];
    let s;
    if (kind === 1) {
      // round cone from a (radius ra) to b (radius rb)
      const ax = F[P];
      const ay = F[P + 1];
      const az = F[P + 2];
      const bax = F[P + 3] - ax;
      const bay = F[P + 4] - ay;
      const baz = F[P + 5] - az;
      const ra = F[P + 6];
      const rb = F[P + 7];
      const l2 = bax * bax + bay * bay + baz * baz;
      const rr = ra - rb;
      const a2 = l2 - rr * rr;
      const il2 = 1 / l2;
      const pax = px - ax;
      const pay = py - ay;
      const paz = pz - az;
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const qx = pax * l2 - bax * yy;
      const qy = pay * l2 - bay * yy;
      const qz = paz * l2 - baz * yy;
      const x2 = qx * qx + qy * qy + qz * qz;
      const y2 = yy * yy * l2;
      const z2 = zz * zz * l2;
      const kk = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > kk) s = Math.sqrt(x2 + z2) * il2 - rb;
      else if (Math.sign(yy) * a2 * y2 < kk) s = Math.sqrt(x2 + y2) * il2 - ra;
      else s = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    } else if (kind === 0) {
      const a = F[P];
      const b = F[P + 1];
      const c = F[P + 2];
      const xa = px / a;
      const yb = py / b;
      const zc = pz / c;
      const k0 = Math.sqrt(xa * xa + yb * yb + zc * zc);
      const k1 = Math.sqrt((xa * xa) / (a * a) + (yb * yb) / (b * b) + (zc * zc) / (c * c));
      s = k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b, c);
    } else if (kind === 2) {
      const rr = F[P + 3];
      const qx = Math.abs(px) - F[P] + rr;
      const qy = Math.abs(py) - F[P + 1] + rr;
      const qz = Math.abs(pz) - F[P + 2] + rr;
      const mx = qx > 0 ? qx : 0;
      const my = qy > 0 ? qy : 0;
      const mz = qz > 0 ? qz : 0;
      s = Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - rr;
    } else if (kind === 3) {
      // a band round a vertical elliptic cylinder of half height hy, edges rounded by rr
      const rx = F[P];
      const rz = F[P + 1];
      const ux = px / rx;
      const uz = pz / rz;
      const k0 = Math.sqrt(ux * ux + uz * uz);
      const k1 = Math.sqrt((ux * ux) / (rx * rx) + (uz * uz) / (rz * rz));
      const e = k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, rz);
      const rr = F[P + 3];
      const qx = e + rr;
      const qy = Math.abs(py) - F[P + 2] + rr;
      const mx = qx > 0 ? qx : 0;
      const my = qy > 0 ? qy : 0;
      s = Math.sqrt(mx * mx + my * my) + Math.min(Math.max(qx, qy), 0) - rr;
    } else if (kind === 4) {
      s = F[P] * px + F[P + 1] * py + F[P + 2] * pz - F[P + 3];
    } else {
      // folds: px, pz across the segment, py along it from a
      const L = F[P];
      const t = py / L;
      const t0 = F[P + 6];
      const t1 = F[P + 7];
      const r = Math.sqrt(px * px + pz * pz);
      const R = F[P + 5];
      if (t <= t0 || t >= t1 || r >= R + 0.03) {
        if (per !== null) per[i] = 0;
        continue;
      }
      const fade = 0.25 * (t1 - t0);
      let w = sstep(t0, t0 + fade, t) * (1 - sstep(t1 - fade, t1, t)) * (1 - sstep(R, R + 0.03, r));
      const phi = Math.atan2(pz, px);
      const fc = F[P + 9];
      if (fc > -1.5) w *= sstep(fc, fc + 0.35, Math.cos(phi - F[P + 8]));
      const lam = F[P + 1];
      const wob = F[P + 4];
      const arg = (lam > 0 ? (6.283185307 * py) / lam : 0) + F[P + 3] * phi + wob * Math.sin(2 * phi + 1.3 + 3 * t) + F[P + 10];
      // uneven along the ring, so no fold is a perfect hoop
      s = F[P + 2] * w * Math.sin(arg) * (0.65 + 0.35 * Math.sin(3 * phi + 5 * t + F[P + 10]));
      if (per !== null) per[i] = s;
      d += s;
      continue;
    }
    if (per !== null) per[i] = s;
    if (op === 0) d = d === Infinity ? s : smin(d, s, k);
    else if (op === 1) d = -smin(-d, s, k);
    else d = -smin(-d, -s, k);
  }
  AT[0] = d;
}
// Every branch of fieldAt runs a few times on a made-up surface when the module loads: optimised for the first garment alone, it bails
// out at the first shape kind that garment lacks and runs slowly, boxing its numbers, until it is optimised again.
{
  const recs = [
    [0, 0, 0.02, 0.1, 0, 0, 0, [0.1, 0.08, 0.06]],
    [1, 0, 0.02, 0.2, 0, 0, 0, [0, -0.1, 0, 0, 0.1, 0, 0.05, 0.03]],
    [2, 0, 0, 0.15, 0, 0, 0, [0.05, 0.05, 0.05, 0.01]],
    [3, 0, 0.01, 0.1, 0, 0, 0, [0.08, 0.06, 0.02, 0.005]],
    [6, 3, 0, 0.2, 0, 0, -0.1, [0.2, 0.05, 0.002, 3, 0.2, 0.1, 0.1, 0.9, 0, -2, 0]],
    [6, 3, 0, 0.2, 0, 0, -0.1, [0.2, 0, 0.002, 2, 0, 0.1, 0, 1, 0.5, 0.5, 1]],
    [0, 1, 0.004, 0.05, 0.05, 0, 0, [0.05, 0.04, 0.04]],
    [4, 2, 0, 0, 0, 0, 0, [0, 1, 0, 0.05]],
    [2, 2, 0.01, 0, 0, 0, 0, [0.15, 0.15, 0.15, 0.01]],
    [0, 4, 0, 0, 0, 0, 0, [0.004]],
  ];
  const F = new Float64Array(recs.length * STRIDE);
  recs.forEach(([kind, op, k, br, cx, cy, cz, num], i) => {
    const o = i * STRIDE;
    F.set([kind, op, k, br, cx, cy, cz, cx, cy, cz, 1, 0, 0, 0, 1, 0, 0, 0, 1], o);
    F.set(num, o + 19);
  });
  const per = new Float64Array(recs.length);
  for (let n = 0; n < 2; n++) {
    for (let i = 0; i < 125; i++) {
      const x = ((i % 5) - 2) * 0.1;
      const y = ((((i / 5) | 0) % 5) - 2) * 0.1;
      const z = (((i / 25) | 0) - 2) * 0.1;
      fieldAt(F, x, y, z, null);
      fieldAt(F, x * 0.3, y, z * 0.3, per);
    }
  }
}

// gradient of the field by central differences
export function gradient(F, x, y, z, e, out) {
  fieldAt(F, x + e, y, z, null);
  out[0] = AT[0];
  fieldAt(F, x - e, y, z, null);
  out[0] -= AT[0];
  fieldAt(F, x, y + e, z, null);
  out[1] = AT[0];
  fieldAt(F, x, y - e, z, null);
  out[1] -= AT[0];
  fieldAt(F, x, y, z + e, null);
  out[2] = AT[0];
  fieldAt(F, x, y, z - e, null);
  out[2] -= AT[0];
  const l = Math.hypot(out[0], out[1], out[2]) || 1;
  out[0] /= l;
  out[1] /= l;
  out[2] /= l;
}

// ------------------------------------------------------------------ surface nets
function bounds(recs) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const r of recs) {
    if (r.op !== 0 || !r.bc) continue;
    // a smooth union bulges past its shapes by up to a quarter of its blend
    const pad = r.br + r.k * 0.25;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], r.bc[k] - pad);
      hi[k] = Math.max(hi[k], r.bc[k] + pad);
    }
  }
  return { lo, hi };
}

// Triangles of the surface field < 0 on a grid of cell h: one vertex per cell the surface crosses, one quad per crossed grid edge.
export function* polygonise(recs, F, h, tk) {
  const { lo, hi } = bounds(recs);
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 3;
  const ny = Math.ceil((hi[1] - lo[1]) / h) + 3;
  const nz = Math.ceil((hi[2] - lo[2]) / h) + 3;
  const ox = lo[0] - h;
  const oy = lo[1] - h;
  const oz = lo[2] - h;
  const N = nx * ny * nz;
  const val = new Float32Array(N);
  // The work is in plain functions over rows of the grid, the generator only between them: a generator's own loops run
  // unoptimised and box every number they touch, which is garbage the page's collector then pays for.
  // every fourth sample first, then every second, then all: far from the surface a sample only needs its sign, and the nearest
  // sample of the pass before stands for it
  const pass = (C, r) => {
    const rowsJ = Math.ceil(ny / C);
    const rows = Math.ceil(nz / C) * rowsJ;
    const S = C * 2;
    const far = h * (C === 2 ? 5.5 : 2);
    for (; r < rows; r++) {
      const k = Math.floor(r / rowsJ) * C;
      const j = (r % rowsJ) * C;
      const kc = Math.min(Math.round(k / S) * S, nz - 1 - ((nz - 1) % S));
      const jc = Math.min(Math.round(j / S) * S, ny - 1 - ((ny - 1) % S));
      for (let i = 0; i < nx; i += C) {
        if (C < 4) {
          const ic = Math.min(Math.round(i / S) * S, nx - 1 - ((nx - 1) % S));
          if (i === ic && j === jc && k === kc) continue;
          const c = val[ic + nx * (jc + ny * kc)];
          if (c > far || c < -far) {
            val[i + nx * (j + ny * k)] = c;
            continue;
          }
        }
        fieldAt(F, ox + i * h, oy + j * h, oz + k * h, null);
        val[i + nx * (j + ny * k)] = AT[0];
      }
      if (overSlice(tk)) return r + 1;
    }
    return rows;
  };
  for (const C of [4, 2, 1]) {
    const rows = Math.ceil(nz / C) * Math.ceil(ny / C);
    for (let r = 0; r < rows; ) {
      r = pass(C, r);
      if (r < rows) yield* pause(tk);
    }
  }
  const cell = new Int32Array(N).fill(-1);
  const pos = [];
  const corner = new Float64Array(8);
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  // one vertex per crossed cell, a row of cells at a time
  const place = (r) => {
    for (; r < (nz - 1) * (ny - 1); r++) {
      const k = Math.floor(r / (ny - 1));
      const j = r % (ny - 1);
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = val[i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + (c >> 2)))];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let cnt = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = E[e];
          const b = E[e + 1];
          const va = corner[a];
          const vb = corner[b];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += (a >> 2) + t * ((b >> 2) - (a >> 2));
          cnt++;
        }
        cell[i + nx * (j + ny * k)] = pos.length / 3;
        pos.push(ox + (i + sx / cnt) * h, oy + (j + sy / cnt) * h, oz + (k + sz / cnt) * h);
      }
      if (overSlice(tk)) return r + 1;
    }
    return (nz - 1) * (ny - 1);
  };
  for (let r = 0; r < (nz - 1) * (ny - 1); ) {
    r = place(r);
    if (r < (nz - 1) * (ny - 1)) yield* pause(tk);
  }
  const tris = [];
  const quad = (a, b, c, e, flip) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) {
      const s = b;
      b = e;
      e = s;
    }
    const d1 = (pos[a * 3] - pos[c * 3]) ** 2 + (pos[a * 3 + 1] - pos[c * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[c * 3 + 2]) ** 2;
    const d2 = (pos[b * 3] - pos[e * 3]) ** 2 + (pos[b * 3 + 1] - pos[e * 3 + 1]) ** 2 + (pos[b * 3 + 2] - pos[e * 3 + 2]) ** 2;
    if (d1 <= d2) tris.push(a, b, c, a, c, e);
    else tris.push(a, b, e, b, c, e);
  };
  const at = (i, j, k) => cell[i + nx * (j + ny * k)];
  // one quad per crossed grid edge, a row at a time
  const rowsQ = (nz - 2) * (ny - 2);
  const faces = (r) => {
    for (; r < rowsQ; r++) {
      const k = 1 + Math.floor(r / (ny - 2));
      const j = 1 + (r % (ny - 2));
      for (let i = 1; i < nx - 1; i++) {
        const in0 = val[i + nx * (j + ny * k)] < 0;
        if (in0 !== val[i + 1 + nx * (j + ny * k)] < 0) quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !in0);
        if (in0 !== val[i + nx * (j + 1 + ny * k)] < 0) quad(at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1), !in0);
        if (in0 !== val[i + nx * (j + ny * (k + 1))] < 0) quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !in0);
      }
      if (overSlice(tk)) return r + 1;
    }
    return rowsQ;
  };
  for (let r = 0; r < rowsQ; ) {
    r = faces(r);
    if (r < rowsQ) yield* pause(tk);
  }
  return { pos, tris };
}

// Moves grid vertices onto the field's zero along its gradient, twice.
export function* project(F, pos, h, tk) {
  const e = h * 0.15;
  const some = (v) => {
    for (; v < pos.length; v += 3) {
      onto(v);
      if (overSlice(tk)) return v + 3;
    }
    return v;
  };
  const onto = (v) => {
    for (let it = 0; it < 2; it++) {
      const x = pos[v];
      const y = pos[v + 1];
      const z = pos[v + 2];
      fieldAt(F, x, y, z, null);
      const d0 = AT[0];
      if (Math.abs(d0) < 1e-5) break;
      fieldAt(F, x + e, y, z, null);
      let gx = AT[0] - d0;
      fieldAt(F, x, y + e, z, null);
      let gy = AT[0] - d0;
      fieldAt(F, x, y, z + e, null);
      let gz = AT[0] - d0;
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz) / e || 1;
      gx /= l * e;
      gy /= l * e;
      gz /= l * e;
      // never more than half a cell: a vertex near a crease stays in its cell
      const step = Math.max(-0.5 * h, Math.min(0.5 * h, d0 / (l || 1)));
      pos[v] = x - step * gx;
      pos[v + 1] = y - step * gy;
      pos[v + 2] = z - step * gz;
    }
  };
  for (let v = 0; v < pos.length; ) {
    v = some(v);
    if (v < pos.length) yield* pause(tk);
  }
}

const LONG = 0.004; // weight of an edge's length against its quadric error, so flat cloth keeps even triangles

// Collapses edges into one of their ends, cheapest first by the quadric error of the planes around them, until `target` triangles
// remain; keeps the surface's topology and turns no triangle over. guard(x, y, z): a factor on the cost near the joints and edges.
export function* decimate(pos, tris, target, guard, tk) {
  const nv = pos.length / 3;
  const nf = tris.length / 3;
  const P = pos;
  const F = Int32Array.from(tris);
  const alive = new Uint8Array(nf).fill(1);
  const dead = new Uint8Array(nv);
  const stamp = new Int32Array(nv);
  // the faces round each vertex as linked lists in flat arrays (no small arrays to collect): a collapse hands u's list to v whole
  const head = new Int32Array(nv).fill(-1);
  const tail = new Int32Array(nv).fill(-1);
  const node = new Int32Array(nf * 3);
  const next = new Int32Array(nf * 3).fill(-1);
  yield* rows(nf, (f) => {
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k];
      const e = f * 3 + k;
      node[e] = f;
      if (tail[v] < 0) head[v] = e;
      else next[tail[v]] = e;
      tail[v] = e;
    }
  }, tk);
  const Q = new Float64Array(nv * 10);
  const imp = new Float64Array(nv);
  yield* rows(nv, (v) => {
    imp[v] = guard(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
  }, tk);
  const N = new Float64Array(6);
  const normal = (a, b, c, o) => {
    const ax = P[b * 3] - P[a * 3];
    const ay = P[b * 3 + 1] - P[a * 3 + 1];
    const az = P[b * 3 + 2] - P[a * 3 + 2];
    const bx = P[c * 3] - P[a * 3];
    const by = P[c * 3 + 1] - P[a * 3 + 1];
    const bz = P[c * 3 + 2] - P[a * 3 + 2];
    N[o] = ay * bz - az * by;
    N[o + 1] = az * bx - ax * bz;
    N[o + 2] = ax * by - ay * bx;
  };
  yield* rows(nf, (f) => {
    const a = F[f * 3];
    normal(a, F[f * 3 + 1], F[f * 3 + 2], 0);
    const l = Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
    if (l < 1e-18) return;
    const area = l / 2;
    const nx = N[0] / l;
    const ny = N[1] / l;
    const nz = N[2] / l;
    const dd = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]);
    for (let j = 0; j < 3; j++) {
      const o = F[f * 3 + j] * 10;
      Q[o] += nx * nx * area;
      Q[o + 1] += nx * ny * area;
      Q[o + 2] += nx * nz * area;
      Q[o + 3] += nx * dd * area;
      Q[o + 4] += ny * ny * area;
      Q[o + 5] += ny * nz * area;
      Q[o + 6] += ny * dd * area;
      Q[o + 7] += nz * nz * area;
      Q[o + 8] += nz * dd * area;
      Q[o + 9] += dd * dd * area;
    }
  }, tk);
  // the cost of moving u onto v goes through CC[0] into push: a number passed between calls that are not inlined is boxed
  const CC = new Float64Array(1);
  const cost = (u, v) => {
    const x = P[v * 3];
    const y = P[v * 3 + 1];
    const z = P[v * 3 + 2];
    const a = u * 10;
    const b = v * 10;
    const err = (Q[a] + Q[b]) * x * x + 2 * (Q[a + 1] + Q[b + 1]) * x * y + 2 * (Q[a + 2] + Q[b + 2]) * x * z + 2 * (Q[a + 3] + Q[b + 3]) * x +
      (Q[a + 4] + Q[b + 4]) * y * y + 2 * (Q[a + 5] + Q[b + 5]) * y * z + 2 * (Q[a + 6] + Q[b + 6]) * y +
      (Q[a + 7] + Q[b + 7]) * z * z + 2 * (Q[a + 8] + Q[b + 8]) * z + (Q[a + 9] + Q[b + 9]);
    const dx = P[u * 3] - x;
    const dy = P[u * 3 + 1] - y;
    const dz = P[u * 3 + 2] - z;
    const l2 = dx * dx + dy * dy + dz * dz;
    CC[0] = ((err > 0 ? err : 0) + LONG * l2 * l2) * (imp[u] > imp[v] ? imp[u] : imp[v]);
  };
  let cap = nf * 2 + 1024;
  let HC = new Float64Array(cap);
  let HE = new Int32Array(cap * 4);
  let size = 0;
  const push = (u, v) => {
    const c = CC[0];
    if (size === cap) {
      cap *= 2;
      const hc = new Float64Array(cap);
      hc.set(HC);
      HC = hc;
      const he = new Int32Array(cap * 4);
      he.set(HE);
      HE = he;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (HC[p] <= c) break;
      HC[i] = HC[p];
      HE[i * 4] = HE[p * 4];
      HE[i * 4 + 1] = HE[p * 4 + 1];
      HE[i * 4 + 2] = HE[p * 4 + 2];
      HE[i * 4 + 3] = HE[p * 4 + 3];
      i = p;
    }
    HC[i] = c;
    HE[i * 4] = u;
    HE[i * 4 + 1] = v;
    HE[i * 4 + 2] = stamp[u];
    HE[i * 4 + 3] = stamp[v];
  };
  const top = new Int32Array(4);
  const pop = () => {
    for (let k = 0; k < 4; k++) top[k] = HE[k];
    size--;
    const c = HC[size];
    const e = size * 4;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= size) break;
      const m = l + 1 < size && HC[l + 1] < HC[l] ? l + 1 : l;
      if (HC[m] >= c) break;
      HC[i] = HC[m];
      for (let k = 0; k < 4; k++) HE[i * 4 + k] = HE[m * 4 + k];
      i = m;
    }
    HC[i] = c;
    for (let k = 0; k < 4; k++) HE[i * 4 + k] = HE[e + k];
  };
  const markU = new Int32Array(nv);
  const markV = new Int32Array(nv);
  let gen = 0;
  // the ring of neighbours of u into one of two buffers, its length returned
  let Nu = new Int32Array(64);
  let Nv = new Int32Array(64);
  const ring = (u, mark, second) => {
    let n = 0;
    for (let e = head[u]; e >= 0; e = next[e]) {
      const f = node[e];
      if (!alive[f]) continue;
      for (let k = 0; k < 3; k++) {
        const w = F[f * 3 + k];
        if (w !== u && mark[w] !== gen) {
          mark[w] = gen;
          let out = second ? Nv : Nu;
          if (n === out.length) {
            const grown = new Int32Array(n * 2);
            grown.set(out);
            out = grown;
            if (second) Nv = grown;
            else Nu = grown;
          }
          out[n++] = w;
        }
      }
    }
    return n;
  };
  yield* rows(nf, (f) => {
    for (let k = 0; k < 3; k++) {
      const u = F[f * 3 + k];
      const v = F[f * 3 + ((k + 1) % 3)];
      cost(u, v);
      push(u, v);
    }
  }, tk);
  let faces = nf;
  // collapses until the slice is used up
  const collapse = () => {
  while (faces > target && size > 0) {
    if (overSlice(tk)) return;
    pop();
    const u = top[0];
    const v = top[1];
    if (dead[u] || dead[v] || stamp[u] !== top[2] || stamp[v] !== top[3]) continue;
    gen++;
    ring(u, markU, false);
    if (markU[v] !== gen) continue;
    const nv2 = ring(v, markV, true);
    let common = 0;
    for (let i = 0; i < nv2; i++) if (markU[Nv[i]] === gen) common++;
    if (common !== 2) continue;
    let ok = true;
    for (let e = head[u]; e >= 0; e = next[e]) {
      const f = node[e];
      if (!alive[f]) continue;
      const a = F[f * 3];
      const b = F[f * 3 + 1];
      const c = F[f * 3 + 2];
      if (a === v || b === v || c === v) continue;
      normal(a, b, c, 0);
      normal(a === u ? v : a, b === u ? v : b, c === u ? v : c, 3);
      const lb = Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
      const la = Math.sqrt(N[3] * N[3] + N[4] * N[4] + N[5] * N[5]);
      if (la < 1e-14 || N[0] * N[3] + N[1] * N[4] + N[2] * N[5] < 0.4 * lb * la) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (let e = head[u]; e >= 0; e = next[e]) {
      const f = node[e];
      if (!alive[f]) continue;
      const a = F[f * 3];
      const b = F[f * 3 + 1];
      const c = F[f * 3 + 2];
      if (a === v || b === v || c === v) {
        alive[f] = 0;
        faces--;
        continue;
      }
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === u) F[f * 3 + k] = v;
    }
    if (head[u] >= 0) {
      if (tail[v] < 0) head[v] = head[u];
      else next[tail[v]] = head[u];
      tail[v] = tail[u];
    }
    for (let i = 0; i < 10; i++) Q[v * 10 + i] += Q[u * 10 + i];
    if (imp[u] > imp[v]) imp[v] = imp[u];
    dead[u] = 1;
    stamp[v]++;
    gen++;
    const nw = ring(v, markV, true);
    for (let i = 0; i < nw; i++) {
      const w = Nv[i];
      cost(v, w);
      push(v, w);
      cost(w, v);
      push(w, v);
    }
  }
  };
  while (faces > target && size > 0) {
    collapse();
    if (faces > target && size > 0) yield* pause(tk);
  }
  const map = new Int32Array(nv).fill(-1);
  const outPos = [];
  const outTris = [];
  for (let f = 0; f < nf; f++) {
    if (!alive[f]) continue;
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k];
      if (map[v] < 0) {
        map[v] = outPos.length / 3;
        outPos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      }
      outTris.push(map[v]);
    }
  }
  return { pos: outPos, tris: outTris };
}

// Neighbours of each vertex from the triangles, as offsets into one flat list.
export function adjacency(nv, tris) {
  const count = new Int32Array(nv + 1);
  for (let t = 0; t < tris.length; t++) count[tris[t] + 1] += 2;
  for (let v = 0; v < nv; v++) count[v + 1] += count[v];
  const list = new Int32Array(count[nv]);
  const fill = count.slice(0, nv);
  for (let t = 0; t < tris.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k];
      list[fill[a]++] = tris[t + ((k + 1) % 3)];
      list[fill[a]++] = tris[t + ((k + 2) % 3)];
    }
  }
  return { start: count, list };
}

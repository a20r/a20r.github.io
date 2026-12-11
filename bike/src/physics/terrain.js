// Test track: a height profile y = h(x), extruded along z and periodic in x.
// The profile is one polyline (exact corners, 4 to 10 mm chords on curves) and
// is the single source of truth for height(), normal() and the signed-distance
// query the contact code uses, so vertical faces and corners behave correctly.

const TAU = Math.PI * 2;
const BW = 1 / 16; // bucket width of the spatial index
const MARGIN = 0.1; // largest query radius the index supports
const FAR = 1e3;

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createTerrain(opts = {}) {
  const { seed = 11, flat = false } = opts;
  const period = 48;
  const vx = [0];
  const vy = [0];
  const features = [];

  const lineTo = (x, y) => {
    vx.push(x);
    vy.push(y);
  };
  const flatTo = (x) => lineTo(x, vy[vy.length - 1]);
  const curve = (x0, x1, step, fn) => {
    const n = Math.round((x1 - x0) / step);
    for (let i = 1; i <= n; i++) {
      const x = i === n ? x1 : x0 + i * step;
      lineTo(x, i === n ? 0 : fn(x));
    }
  };

  if (!flat) {
    // four rollers: 70 mm high, 1.2 m long each
    flatTo(6.0);
    curve(6.0, 10.8, 0.01, (x) => 0.035 * (1 - Math.cos((TAU * (x - 6.0)) / 1.2)));
    features.push({ type: 'rollers', x0: 6.0, x1: 10.8, label: 'Rollers' });

    // kerb: 100 mm up a 45 degree chamfer, 2.9 m on top, square edge down
    flatTo(14.0);
    lineTo(14.1, 0.1);
    lineTo(17.0, 0.1);
    lineTo(17.0, 0);
    features.push({ type: 'kerb', x0: 14.0, x1: 17.0, label: 'Kerb' });

    // rock garden: one raised-cosine bump per 0.3 m cell, 20 to 60 mm high
    const rnd = lcg(seed);
    const rocks = [];
    for (let i = 0; i < 15; i++) {
      const hw = 0.08 + 0.04 * rnd();
      rocks.push({ c: 20.0 + 0.3 * i + 0.15 + 0.06 * (rnd() - 0.5), hw, h: 0.02 + 0.04 * rnd() });
    }
    flatTo(20.0);
    curve(20.0, 24.5, 0.004, (x) => {
      const r = rocks[Math.min(14, Math.floor((x - 20.0) / 0.3))];
      const t = (x - r.c) / r.hw;
      return t > -1 && t < 1 ? 0.5 * r.h * (1 + Math.cos(Math.PI * t)) : 0;
    });
    features.push({ type: 'rocks', x0: 20.0, x1: 24.5, label: 'Rock garden' });

    // ramp to a 0.35 m table that ends in a vertical drop
    flatTo(28.0);
    lineTo(30.5, 0.35);
    lineTo(32.5, 0.35);
    lineTo(32.5, 0);
    features.push({ type: 'table', x0: 28.0, x1: 32.5, label: 'Table and drop' });

    // washboard: 25 mm ripples every 0.25 m
    flatTo(36.5);
    curve(36.5, 39.5, 0.005, (x) => 0.0125 * (1 - Math.cos((TAU * (x - 36.5)) / 0.25)));
    features.push({ type: 'washboard', x0: 36.5, x1: 39.5, label: 'Washboard' });
  }
  flatTo(period);

  // ---- segments
  const nseg = vx.length - 1;
  const sx0 = new Float64Array(nseg);
  const sy0 = new Float64Array(nseg);
  const sx1 = new Float64Array(nseg);
  const sdx = new Float64Array(nseg);
  const sdy = new Float64Array(nseg);
  const sil2 = new Float64Array(nseg); // 1 / length^2
  const snx = new Float64Array(nseg); // outward unit normal
  const sny = new Float64Array(nseg);
  for (let i = 0; i < nseg; i++) {
    const dx = vx[i + 1] - vx[i];
    const dy = vy[i + 1] - vy[i];
    const len = Math.hypot(dx, dy);
    sx0[i] = vx[i];
    sy0[i] = vy[i];
    sx1[i] = vx[i + 1];
    sdx[i] = dx;
    sdy[i] = dy;
    sil2[i] = 1 / (len * len);
    snx[i] = 0 - dy / len; // 0 - x so that flat ground gives +0
    sny[i] = dx / len;
  }

  // ---- spatial index
  const nb = Math.round(period / BW);
  const segFirst = new Int32Array(nb); // first segment reaching bucket start - MARGIN
  const hFirst = new Int32Array(nb); // first segment that extends past the bucket start
  const flatY = new Float64Array(nb); // height if the bucket and its margin are level, else NaN
  const maxY = new Float64Array(nb); // highest point within the bucket and its margin
  {
    let a = 0;
    let h = 0;
    for (let b = 0; b < nb; b++) {
      const lo = b * BW - MARGIN;
      const hi = (b + 1) * BW + MARGIN;
      while (a < nseg - 1 && sx1[a] < lo) a++;
      while (h < nseg - 1 && sx1[h] <= b * BW) h++;
      segFirst[b] = a;
      hFirst[b] = h;
      let level = true;
      let top = -Infinity;
      for (let i = a; i < nseg && sx0[i] <= hi; i++) {
        if (sdy[i] !== 0 || sy0[i] !== sy0[a]) level = false;
        top = Math.max(top, sy0[i], sy0[i] + sdy[i]);
      }
      flatY[b] = level ? sy0[a] : NaN;
      maxY[b] = top;
    }
  }
  const CW = 0.25;
  const nc = Math.round(period / CW);
  const cellMax = new Float64Array(nc);
  for (let c = 0; c < nc; c++) {
    let top = -Infinity;
    for (let b = Math.floor((c * CW) / BW); b < Math.floor(((c + 1) * CW) / BW); b++) top = Math.max(top, maxY[b]);
    cellMax[c] = top;
  }

  const wrap = (x) => {
    const m = x - Math.floor(x / period) * period;
    return m < period ? m : 0;
  };

  function segmentAt(xm) {
    let i = hFirst[(xm / BW) | 0];
    while (i < nseg - 1 && !(xm < sx1[i])) i++;
    return i;
  }

  function height(x) {
    const xm = wrap(x);
    const i = segmentAt(xm);
    return sy0[i] + ((xm - sx0[i]) / sdx[i]) * sdy[i];
  }

  function normal(x, z, out = [0, 1, 0]) {
    const i = segmentAt(wrap(x));
    out[0] = snx[i];
    out[1] = sny[i];
    out[2] = 0;
    return out;
  }

  // Hot-path queries pass their numbers through this array instead of
  // arguments and return values, which V8 would box on the heap.
  //   sdfIO:      in [0] x, [1] y, [2] rq   out [3] distance, [4..5] normal, [6..7] closest point
  //   flatOverIO: in [0] x0, [1] x1         out [3] height or NaN
  //   ceilingIO:  in [0] x0, [1] x1         out [3] height
  const io = new Float64Array(8);

  // Signed distance from a point to the ground surface, positive above it,
  // with the outward normal and the closest surface point. Only exact within
  // rq (<= 0.1 m) of the surface; reports a large distance when the point is
  // known to be further above than rq (normal and closest point are then stale).
  function sdfIO() {
    const x = io[0], y = io[1], rq = io[2];
    let xm = x - Math.floor(x / period) * period;
    if (!(xm < period)) xm = 0;
    const b = (xm / BW) | 0;
    const fy = flatY[b];
    if (fy === fy) {
      io[3] = y - fy;
      io[4] = 0;
      io[5] = 1;
      io[6] = x;
      io[7] = fy;
      return;
    }
    io[3] = FAR;
    if (y - rq > maxY[b]) return;
    const xlo = xm - rq;
    const xhi = xm + rq;
    let best = Infinity;
    let bi = -1;
    let bt = 0;
    for (let i = segFirst[b]; i < nseg && sx0[i] <= xhi; i++) {
      if (sx1[i] < xlo) continue;
      const ex = sdx[i];
      const ey = sdy[i];
      let t = ((xm - sx0[i]) * ex + (y - sy0[i]) * ey) * sil2[i];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = xm - (sx0[i] + t * ex);
      const dy = y - (sy0[i] + t * ey);
      const d2 = dx * dx + dy * dy;
      if (d2 < best) {
        best = d2;
        bi = i;
        bt = t;
      }
    }
    if (bi < 0) return;
    const qx = sx0[bi] + bt * sdx[bi];
    const qy = sy0[bi] + bt * sdy[bi];
    // at a vertex the sign comes from the sum of the two adjacent normals
    let nx = snx[bi];
    let ny = sny[bi];
    if (bt === 0 && bi > 0) {
      nx += snx[bi - 1];
      ny += sny[bi - 1];
    } else if (bt === 1 && bi < nseg - 1) {
      nx += snx[bi + 1];
      ny += sny[bi + 1];
    }
    const dx = xm - qx;
    const dy = y - qy;
    const d = Math.sqrt(best);
    const sign = dx * nx + dy * ny >= 0 ? 1 : -1;
    if (d > 1e-9) {
      io[4] = (sign * dx) / d;
      io[5] = (sign * dy) / d;
    } else {
      const nl = Math.sqrt(nx * nx + ny * ny);
      io[4] = nx / nl;
      io[5] = ny / nl;
    }
    io[6] = qx + (x - xm);
    io[7] = qy;
    io[3] = sign * d;
  }

  // Common height if the ground is level over [x0, x1], else NaN.
  function flatOverIO() {
    const a = Math.floor(io[0] / BW);
    const n = Math.floor(io[1] / BW) - a;
    let i = a - Math.floor(a / nb) * nb;
    const y = flatY[i];
    io[3] = NaN;
    for (let k = 1; k <= n; k++) {
      if (++i === nb) i = 0;
      if (flatY[i] !== y) return;
    }
    io[3] = y;
  }

  // Highest ground within [x0, x1] (to about 0.35 m either side).
  function ceilingIO() {
    const a = Math.floor(io[0] / CW);
    const n = Math.floor(io[1] / CW) - a;
    let i = a - Math.floor(a / nc) * nc;
    let top = cellMax[i];
    for (let k = 1; k <= n; k++) {
      if (++i === nc) i = 0;
      if (cellMax[i] > top) top = cellMax[i];
    }
    io[3] = top;
  }

  // Convenience forms of the three queries for code that is not time critical.
  // sdf writes out = [nx, ny, qx, qy] and returns the distance.
  function sdf(x, y, rq, out) {
    io[0] = x;
    io[1] = y;
    io[2] = rq;
    sdfIO();
    if (out) for (let k = 0; k < 4; k++) out[k] = io[4 + k];
    return io[3];
  }

  function flatOver(x0, x1) {
    io[0] = x0;
    io[1] = x1;
    flatOverIO();
    return io[3];
  }

  function ceiling(x0, x1) {
    io[0] = x0;
    io[1] = x1;
    ceilingIO();
    return io[3];
  }

  // n heights at evenly spaced x from x0 to x1 inclusive.
  function sample(x0, x1, n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = height(n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : x0);
    return out;
  }

  // Exact profile between x0 and x1 as interleaved [x, y, x, y, ...] with every
  // corner kept; a vertical face appears as two points with the same x.
  function profile(x0, x1) {
    const pts = [x0, height(x0)];
    const k0 = Math.floor(x0 / period);
    const k1 = Math.floor(x1 / period);
    for (let k = k0; k <= k1; k++) {
      const off = k * period;
      for (let i = 1; i < vx.length - 1; i++) {
        const x = vx[i] + off;
        if (x > x0 && x < x1) pts.push(x, vy[i]);
      }
    }
    pts.push(x1, height(x1));
    return Float32Array.from(pts);
  }

  return { period, features, height, normal, sample, profile, sdf, flatOver, ceiling, io, sdfIO, flatOverIO, ceilingIO };
}

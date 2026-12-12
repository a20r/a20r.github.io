// Owner: W1. A terrain for createBikeSim({ terrain }) from one polyline that is not periodic, with the interface of src/physics/terrain.js.

const BW = 1 / 16; // bucket width of the spatial index
const MARGIN = 0.1; // largest query radius the index supports
const FAR = 1e3;
const CW = 0.25; // cell width of the ceiling index
const PAD = 1; // level run added at each end, longer than a bucket and its margin

// points: interleaved [x, y, x, y, ...] with x never decreasing; two points with the same x make a vertical face.
// Beyond either end the ground continues level. io: the array of the studio terrain, so one sim can use both.
export function createProfileTerrain({ points, features = [], period = 1e9, io = null }) {
  const count = points ? points.length >> 1 : 0;
  if (count < 2 || points.length % 2 !== 0) throw new Error('createProfileTerrain: points must hold at least two [x, y] pairs');
  if (io && !(io.length >= 8)) throw new Error('createProfileTerrain: io needs eight numbers');

  // ---- corners, with a repeated point dropped because a segment of no length has no normal
  const vx = new Float64Array(count + 2);
  const vy = new Float64Array(count + 2);
  let nv = 1;
  for (let i = 0; i < count; i++) {
    const x = points[i * 2];
    const y = points[i * 2 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`createProfileTerrain: point ${i} is not finite`);
    if (i > 0 && x < points[i * 2 - 2]) throw new Error(`createProfileTerrain: x decreases at point ${i}`);
    if (nv > 1 && x === vx[nv - 1] && y === vy[nv - 1]) continue;
    vx[nv] = x;
    vy[nv] = y;
    nv++;
  }
  vx[0] = vx[1] - PAD;
  vy[0] = vy[1];
  vx[nv] = vx[nv - 1] + PAD;
  vy[nv] = vy[nv - 1];
  nv++;
  const origin = vx[0];
  const length = vx[nv - 1] - origin;
  const last = length - 1e-9;
  // the same three for the IO queries: read from an array they stay unboxed, which a closure variable only does while one terrain exists
  const ends = Float64Array.of(origin, length, last);

  // ---- segments, x measured from the origin
  const nseg = nv - 1;
  const sx0 = new Float64Array(nseg);
  const sy0 = new Float64Array(nseg);
  const sx1 = new Float64Array(nseg);
  const sdx = new Float64Array(nseg);
  const sdy = new Float64Array(nseg);
  const sil2 = new Float64Array(nseg); // 1 / length^2
  const snx = new Float64Array(nseg); // outward unit normal
  const sny = new Float64Array(nseg);
  for (let i = 0; i < nseg; i++) {
    const x0 = vx[i] - origin;
    const x1 = vx[i + 1] - origin;
    const dx = x1 - x0;
    const dy = vy[i + 1] - vy[i];
    const len = Math.hypot(dx, dy);
    sx0[i] = x0;
    sy0[i] = vy[i];
    sx1[i] = x1;
    sdx[i] = dx;
    sdy[i] = dy;
    sil2[i] = 1 / (len * len);
    snx[i] = 0 - dy / len; // 0 - x so that level ground gives +0
    sny[i] = dx / len;
  }

  // ---- spatial index
  const nb = Math.max(1, Math.ceil(length / BW));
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
  const nc = Math.max(1, Math.ceil(length / CW));
  const cellMax = new Float64Array(nc);
  for (let c = 0; c < nc; c++) {
    let top = -Infinity;
    const b1 = Math.min(nb, Math.floor(((c + 1) * CW) / BW));
    for (let b = Math.floor((c * CW) / BW); b < b1; b++) top = Math.max(top, maxY[b]);
    cellMax[c] = top;
  }

  // a station past either end is held inside the level run there, so the ground carries on level
  const local = (x) => {
    const m = x - origin;
    return m < 0 ? 0 : m < length ? m : last;
  };

  function segmentAt(xm) {
    let i = hFirst[Math.min(nb - 1, (xm / BW) | 0)];
    while (i < nseg - 1 && !(xm < sx1[i])) i++;
    return i;
  }

  // at a vertical face this is the height of its foot
  function height(x) {
    const xm = local(x);
    const i = segmentAt(xm);
    return sy0[i] + ((xm - sx0[i]) / sdx[i]) * sdy[i];
  }

  function normal(x, z, out = [0, 1, 0]) {
    const i = segmentAt(local(x));
    out[0] = snx[i];
    out[1] = sny[i];
    out[2] = 0;
    return out;
  }

  //   sdfIO:      in [0] x, [1] y, [2] rq   out [3] distance, [4..5] normal, [6..7] closest point
  //   flatOverIO: in [0] x0, [1] x1         out [3] height or NaN
  //   ceilingIO:  in [0] x0, [1] x1         out [3] height
  const tio = io || new Float64Array(8);

  // Only exact within rq (<= 0.1 m) of the surface, like the studio terrain; a large distance means further above than rq.
  // The three IO queries call no helper that takes or returns a fraction, because V8 boxes those on the heap.
  function sdfIO() {
    const x = tio[0], y = tio[1], rq = tio[2];
    let xm = x - ends[0];
    xm = xm < 0 ? 0 : xm < ends[1] ? xm : ends[2];
    let b = (xm / BW) | 0;
    if (b >= nb) b = nb - 1;
    const fy = flatY[b];
    if (fy === fy) {
      tio[3] = y - fy;
      tio[4] = 0;
      tio[5] = 1;
      tio[6] = x;
      tio[7] = fy;
      return;
    }
    tio[3] = FAR;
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
      tio[4] = (sign * dx) / d;
      tio[5] = (sign * dy) / d;
    } else {
      const nl = Math.sqrt(nx * nx + ny * ny);
      tio[4] = nx / nl;
      tio[5] = ny / nl;
    }
    tio[6] = qx + (x - xm);
    tio[7] = qy;
    tio[3] = sign * d;
  }

  // Common height if the ground is level over [x0, x1], else NaN.
  function flatOverIO() {
    const fa = (tio[0] - ends[0]) / BW;
    const fe = (tio[1] - ends[0]) / BW;
    const a = fa < 0 ? 0 : fa < nb ? fa | 0 : nb - 1;
    const e = fe < 0 ? 0 : fe < nb ? fe | 0 : nb - 1;
    const y = flatY[a];
    tio[3] = NaN;
    for (let i = a + 1; i <= e; i++) if (flatY[i] !== y) return;
    tio[3] = y;
  }

  // Highest ground within [x0, x1], and up to a cell, the margin and one chord (about 0.6 m) to either side of it.
  function ceilingIO() {
    const fa = (tio[0] - ends[0]) / CW;
    const fe = (tio[1] - ends[0]) / CW;
    const a = fa < 0 ? 0 : fa < nc ? fa | 0 : nc - 1;
    const e = fe < 0 ? 0 : fe < nc ? fe | 0 : nc - 1;
    let top = cellMax[a];
    for (let i = a + 1; i <= e; i++) if (cellMax[i] > top) top = cellMax[i];
    tio[3] = top;
  }

  // sdf writes out = [nx, ny, qx, qy] and returns the distance.
  function sdf(x, y, rq, out) {
    tio[0] = x;
    tio[1] = y;
    tio[2] = rq;
    sdfIO();
    if (out) for (let k = 0; k < 4; k++) out[k] = tio[4 + k];
    return tio[3];
  }

  function ceiling(x0, x1) {
    tio[0] = x0;
    tio[1] = x1;
    ceilingIO();
    return tio[3];
  }

  // n heights at evenly spaced x from x0 to x1 inclusive.
  function sample(x0, x1, n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = height(n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : x0);
    return out;
  }

  // every corner between x0 and x1; a vertical face appears as two points with the same x
  function profile(x0, x1) {
    const pts = [x0, height(x0)];
    let lo = 1;
    let hi = nv - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (vx[mid] > x0) hi = mid;
      else lo = mid + 1;
    }
    for (let i = lo; i < nv - 1 && vx[i] < x1; i++) pts.push(vx[i], vy[i]);
    pts.push(x1, height(x1));
    return Float32Array.from(pts);
  }

  return { period, features, height, normal, sample, profile, sdf, ceiling, io: tio, sdfIO, flatOverIO, ceilingIO };
}

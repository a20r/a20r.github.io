// Owner: W1. Placeholder: a working port of the prototype polyline terrain, not yet hardened or tested against the course.
// A terrain for createBikeSim({ terrain }) from one polyline that is not periodic, with the interface of src/physics/terrain.js.

const BW = 1 / 16; // bucket width of the spatial index
const MARGIN = 0.1; // largest query radius the index supports
const FAR = 1e3;
const CW = 0.25; // cell width of the ceiling index

// points: interleaved [x, y, x, y, ...] with x never decreasing; two points with the same x make a vertical face.
// Beyond either end the ground continues level. io: the array of the studio terrain, so one sim can use both.
export function createProfileTerrain({ points, features = [], period = 1e9, io = null }) {
  const np = points.length / 2;
  const xa = points[0];
  const xb = points[(np - 1) * 2];
  const length = xb - xa;

  // ---- segments, x measured from xa
  const nseg = np - 1;
  const sx0 = new Float64Array(nseg);
  const sy0 = new Float64Array(nseg);
  const sx1 = new Float64Array(nseg);
  const sdx = new Float64Array(nseg);
  const sdy = new Float64Array(nseg);
  const sil2 = new Float64Array(nseg); // 1 / length^2
  const snx = new Float64Array(nseg); // outward unit normal
  const sny = new Float64Array(nseg);
  for (let i = 0; i < nseg; i++) {
    const x0 = points[i * 2] - xa;
    const x1 = points[i * 2 + 2] - xa;
    const dx = x1 - x0;
    const dy = points[i * 2 + 3] - points[i * 2 + 1];
    const len = Math.hypot(dx, dy);
    sx0[i] = x0;
    sy0[i] = points[i * 2 + 1];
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

  const local = (x) => {
    const m = x - xa;
    return m < 0 ? 0 : m < length ? m : length - 1e-9;
  };
  const bucket = (x) => {
    const b = Math.floor((x - xa) / BW);
    return b < 0 ? 0 : b >= nb ? nb - 1 : b;
  };
  const cell = (x) => {
    const c = Math.floor((x - xa) / CW);
    return c < 0 ? 0 : c >= nc ? nc - 1 : c;
  };

  function segmentAt(xm) {
    let i = hFirst[Math.min(nb - 1, (xm / BW) | 0)];
    while (i < nseg - 1 && !(xm < sx1[i])) i++;
    return i;
  }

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

  function sdfIO() {
    const x = tio[0], y = tio[1], rq = tio[2];
    const xm = local(x);
    const b = Math.min(nb - 1, (xm / BW) | 0);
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
    tio[6] = qx + xa;
    tio[7] = qy;
    tio[3] = sign * d;
  }

  function flatOverIO() {
    const a = bucket(tio[0]);
    const e = bucket(tio[1]);
    const y = flatY[a];
    tio[3] = NaN;
    for (let i = a + 1; i <= e; i++) if (flatY[i] !== y) return;
    tio[3] = y;
  }

  function ceilingIO() {
    const a = cell(tio[0]);
    const e = cell(tio[1]);
    let top = cellMax[a];
    for (let i = a + 1; i <= e; i++) if (cellMax[i] > top) top = cellMax[i];
    tio[3] = top;
  }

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

  function sample(x0, x1, n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = height(n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : x0);
    return out;
  }

  // every corner between x0 and x1; a vertical face appears as two points with the same x
  function profile(x0, x1) {
    const pts = [x0, height(x0)];
    for (let i = 1; i < np - 1; i++) {
      const x = points[i * 2];
      if (x > x0 && x < x1) pts.push(x, points[i * 2 + 1]);
    }
    pts.push(x1, height(x1));
    return Float32Array.from(pts);
  }

  return { period, features, height, normal, sample, profile, sdf, ceiling, io: tio, sdfIO, flatOverIO, ceilingIO };
}

// Torus against the terrain. The tyre is the set of points within the tube
// radius of its centre circle, so the penetration at an arc angle is the tube
// radius minus the signed distance of that circle point to the ground. The
// probe returns up to two contact patches (the two deepest local maxima along
// the lower arc), which is what a tyre pressed against a kerb really has.

const NS = 21;
const STEP = (10 * Math.PI) / 180;
const TH0 = -((NS - 1) / 2) * STEP;
const SIN = new Float64Array(NS);
const COS = new Float64Array(NS);
for (let i = 0; i < NS; i++) {
  SIN[i] = Math.sin(TH0 + i * STEP);
  COS[i] = Math.cos(TH0 + i * STEP);
}
const LOOKAHEAD = 0.035; // how far beyond the tube radius samples still see the ground
const NEAR = -0.012; // patches are reported from this penetration (a small gap) upward

// Numbers per patch in the output: pen, qx, qy, qz, nx, ny, nz, theta.
export const PATCH = 8;

// Indices into the probe input: wheel centre, unit axle direction,
// centre-circle radius, tube radius.
export const PIN = { px: 0, py: 1, pz: 2, ax: 3, ay: 4, az: 5, rc: 6, rt: 7 };

export function createTyreProbe(terrain) {
  const io = terrain.io;
  const pin = new Float64Array(8);
  const out = new Float64Array(2 * PATCH);
  const pv = new Float64Array(NS);
  // working values: wheel-plane basis u (horizontal) and w (most upward), and
  // the arguments and result of evalPen, kept in an array so no call boxes them
  const st = new Float64Array(12);
  const UX = 0, UZ = 1, WX = 2, WY = 3, WZ = 4, S = 5, C = 6, RQ = 7, PEN = 8, TH = 9;

  // penetration at the arc angle with sine st[S] and cosine st[C] (0 = lowest point)
  function evalPen() {
    const s = st[S], c = st[C], rc = pin[6];
    io[0] = pin[0] + rc * (s * st[UX] - c * st[WX]);
    io[1] = pin[1] - rc * c * st[WY];
    io[2] = st[RQ];
    terrain.sdfIO();
    st[PEN] = pin[7] - io[3];
  }

  function writePatch(o) {
    const th = st[TH];
    const s = Math.sin(th), c = Math.cos(th);
    st[S] = s;
    st[C] = c;
    st[RQ] = pin[7] + 0.02;
    evalPen();
    out[o] = st[PEN];
    out[o + 1] = io[6];
    out[o + 2] = io[7];
    out[o + 3] = pin[2] + pin[6] * (s * st[UZ] - c * st[WZ]);
    out[o + 4] = io[4];
    out[o + 5] = io[5];
    out[o + 6] = 0;
    out[o + 7] = th;
  }

  // Refine the sampled local maximum at index i by parabolic interpolation; result in st[TH].
  function refine(i) {
    let b = TH0 + i * STEP;
    st[TH] = b;
    if (i === 0 || i === NS - 1) return;
    let fa = pv[i - 1];
    let fb = pv[i];
    let fc = pv[i + 1];
    if (fa < -0.5 || fc < -0.5) return;
    let d = STEP;
    st[RQ] = pin[7] + LOOKAHEAD;
    for (let it = 0; it < 3; it++) {
      const den = fa - 2 * fb + fc;
      if (!(den < -1e-12)) break;
      let t = (0.5 * (fa - fc)) / den;
      t = t < -1 ? -1 : t > 1 ? 1 : t;
      const th = b + t * d;
      st[S] = Math.sin(th);
      st[C] = Math.cos(th);
      evalPen();
      if (st[PEN] >= fb) {
        b = th;
        fb = st[PEN];
      }
      d *= 0.25;
      st[S] = Math.sin(b - d);
      st[C] = Math.cos(b - d);
      evalPen();
      fa = st[PEN];
      st[S] = Math.sin(b + d);
      st[C] = Math.cos(b + d);
      evalPen();
      fc = st[PEN];
      if (fa > fb || fc > fb) break;
    }
    st[TH] = b;
  }

  // Reads pin, writes patches to out and returns how many (0..2), deepest first.
  function probe() {
    const nx = pin[3], ny = pin[4], nz = pin[5], rc = pin[6], rt = pin[7];
    const h2 = 1 - ny * ny;
    if (h2 < 1e-4) return 0;
    const il = 1 / Math.sqrt(h2);
    const ux = nz * il, uz = -nx * il;
    const wx = ny * uz, wy = nz * ux - nx * uz, wz = -ny * ux;
    st[UX] = ux; st[UZ] = uz; st[WX] = wx; st[WY] = wy; st[WZ] = wz;

    const ext = rc + rt + 0.02;
    io[0] = pin[0] - ext;
    io[1] = pin[0] + ext;
    terrain.flatOverIO();
    const fy = io[3];
    if (fy === fy) {
      const pen = rt - (pin[1] - rc * wy - fy);
      if (pen < NEAR) return 0;
      out[0] = pen;
      out[1] = pin[0] - rc * wx;
      out[2] = fy;
      out[3] = pin[2] - rc * wz;
      out[4] = 0;
      out[5] = 1;
      out[6] = 0;
      out[7] = 0;
      return 1;
    }

    st[RQ] = rt + LOOKAHEAD;
    for (let i = 0; i < NS; i++) {
      st[S] = SIN[i];
      st[C] = COS[i];
      evalPen();
      pv[i] = st[PEN];
    }
    let i1 = -1;
    let i2 = -1;
    for (let i = 0; i < NS; i++) {
      const f = pv[i];
      if (f < NEAR) continue;
      if (i > 0 && pv[i - 1] > f) continue;
      if (i < NS - 1 && pv[i + 1] >= f) continue;
      if (i1 < 0 || f > pv[i1]) {
        i2 = i1;
        i1 = i;
      } else if (i2 < 0 || f > pv[i2]) {
        i2 = i;
      }
    }
    if (i1 < 0) return 0;
    refine(i1);
    writePatch(0);
    if (i2 < 0) return 1;
    refine(i2);
    writePatch(PATCH);
    return 2;
  }

  return { pin, out, probe };
}

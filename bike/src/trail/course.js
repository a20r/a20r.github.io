// Owner: W1. The Sap Run course: one object, built once from the tables of course-data.js, that physics, ground, props, cameras and rider all read.

import {
  NAME, SEED, LENGTH, FINISH, S_MIN, S_MAX, DS, PROFILE_END, G, REACH, POLYLINE, PLACES, ARCS, KAPPA_SMOOTH, GRADES, GRADE_SMOOTH,
  FEATURES, ROOT, ROCK, BUMP_KINDS, LEAN_TARGET, DECEL, CAPS, STATION_RULE, WHEELBASE, LEAN_LIFT,
  TREAD_HALF, TREAD_SPANS, TREAD_SMOOTH, BANK, BERM, BENCH, HILL_FALL, HILL, BROOK, SURFACES, ZONE_BLEND, ZONES, CAMERAS, MASKS,
} from './course-data.js';
import { lcg, hash2, noise2 } from './rng.js';

const DEG = Math.PI / 180;
const FREE = 99; // m/s, the speed limit where nothing limits it
const SCAN = 10; // table intervals between the samples of the far search in fromWorld

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function createCourse({ seed = SEED } = {}) {
  const n = Math.round((S_MAX - S_MIN) / DS) + 1;
  const last = n - 1.000001;
  const station = (i) => S_MIN + i * DS;
  const lerp = (a, s) => {
    const u = clamp((s - S_MIN) / DS, 0, last);
    const i = Math.floor(u);
    return a[i] + (a[i + 1] - a[i]) * (u - i);
  };
  // moving average over `width` metres
  const box = (raw, width) => {
    const h = Math.max(1, Math.round(width / DS / 2));
    const cum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + raw[i];
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = i > h ? i - h : 0;
      const b = i + h + 1 < n ? i + h + 1 : n;
      out[i] = (cum[b] - cum[a]) / (b - a);
    }
    return out;
  };
  const i0 = Math.round((0 - S_MIN) / DS); // the table index of s = 0, where every integral starts

  // ---- plan: curvature of the arcs, smoothed; heading and position are its integrals
  const kRaw = new Float64Array(n);
  {
    let s = 0;
    for (const [len, deg] of ARCS) {
      kRaw.fill((deg * DEG) / len, Math.round((s - S_MIN) / DS), Math.round((s + len - S_MIN) / DS));
      s += len;
    }
  }
  const kappa = box(kRaw, KAPPA_SMOOTH);
  const psi = new Float64Array(n);
  const X = new Float64Array(n);
  const Z = new Float64Array(n);
  for (let i = i0 + 1; i < n; i++) psi[i] = psi[i - 1] + 0.5 * (kappa[i] + kappa[i - 1]) * DS;
  for (let i = i0 - 1; i >= 0; i--) psi[i] = psi[i + 1] - 0.5 * (kappa[i] + kappa[i + 1]) * DS;
  // heading psi points along (cos psi, 0, -sin psi)
  for (let i = i0 + 1; i < n; i++) {
    const pm = 0.5 * (psi[i] + psi[i - 1]);
    X[i] = X[i - 1] + Math.cos(pm) * DS;
    Z[i] = Z[i - 1] - Math.sin(pm) * DS;
  }
  for (let i = i0 - 1; i >= 0; i--) {
    const pm = 0.5 * (psi[i] + psi[i + 1]);
    X[i] = X[i + 1] - Math.cos(pm) * DS;
    Z[i] = Z[i + 1] + Math.sin(pm) * DS;
  }
  // the largest heading bounds how far a point can be from the trail, given how far it is from the centre line along Z
  let turned = 0;
  for (let i = 0; i < n; i++) if (psi[i] > turned || -psi[i] > turned) turned = Math.abs(psi[i]);
  const cosMax = Math.cos(Math.min(turned, 1.5));

  // ---- elevation: grade spans, smoothed and integrated
  const gRaw = new Float64Array(n);
  for (const [a, b, g] of GRADES) gRaw.fill(g, Math.max(0, Math.round((a - S_MIN) / DS)), Math.min(n, Math.round((b - S_MIN) / DS)));
  const gradeT = box(gRaw, GRADE_SMOOTH);
  const line = new Float64Array(n);
  for (let i = i0 + 1; i < n; i++) line[i] = line[i - 1] - 0.5 * (gradeT[i] + gradeT[i - 1]) * DS;
  for (let i = i0 - 1; i >= 0; i--) line[i] = line[i + 1] + 0.5 * (gradeT[i] + gradeT[i + 1]) * DS;

  // ---- features; the seed is drawn in list order: centre, half width, height, skew
  const rnd = lcg(seed);
  const bumpList = []; // [c, hw, h, skew, kind]
  const steps = [];
  const waves = []; // { x0, x1, amp, wl }: rollers, and a dip where amp is negative
  const decks = []; // { x0, x1, h, ramp }
  const features = [];
  const treads = []; // { x0, x1, kind } for surfaceKind
  for (const f of FEATURES) {
    let x0 = f.s0;
    let x1 = f.s1;
    if (f.kind === 'roots' || f.kind === 'rocks') {
      const r = f.kind === 'roots' ? ROOT : ROCK;
      const kind = BUMP_KINDS.indexOf(f.kind === 'roots' ? 'root' : 'rock');
      for (let i = 0; i < f.count; i++) {
        const c = f.s0 + ((f.s1 - f.s0) * (i + 0.2 + 0.6 * rnd())) / f.count;
        const hw = r.hw[0] + r.hw[1] * rnd();
        const h = r.h[0] + r.h[1] * rnd();
        bumpList.push([c, hw, h, r.skew[0] + r.skew[1] * rnd(), kind]);
      }
    } else if (f.kind === 'sill' || f.kind === 'log') {
      bumpList.push([f.s, f.hw, f.h, 0, BUMP_KINDS.indexOf(f.kind)]);
    } else if (f.kind === 'ripples') {
      for (let i = 0; i < f.count; i++) bumpList.push([f.s0 + f.pitch * i, f.hw, f.h, 0, BUMP_KINDS.indexOf('ripple')]);
    } else if (f.kind === 'rollers') {
      x1 = f.s0 + f.count * f.wavelength;
      waves.push({ x0, x1, amp: f.height, wl: f.wavelength });
    } else if (f.kind === 'dip') {
      waves.push({ x0, x1, amp: -f.depth, wl: f.s1 - f.s0 });
    } else if (f.kind === 'bridge') {
      decks.push({ x0, x1, h: f.h, ramp: f.ramp });
    } else if (f.kind === 'step') {
      steps.push({ s: f.s, h: f.h });
    }
    if (!f.type) continue;
    const shape = x1 > x0 ? [x0, x1] : f.span;
    const span = f.span || shape;
    features.push({ type: f.type, label: f.label, x0: span[0], x1: span[1] });
    if (SURFACES[f.type]) treads.push({ x0: shape[0], x1: shape[1], kind: SURFACES[f.type] });
  }
  features.sort((a, b) => a.x0 - b.x0);
  bumpList.sort((a, b) => a[0] - b[0]);
  steps.sort((a, b) => a.s - b.s);

  const nBumps = bumpList.length;
  const bumps = new Float64Array(nBumps * 5);
  let widest = 0;
  for (let j = 0; j < nBumps; j++) {
    bumps.set(bumpList[j], j * 5);
    widest = Math.max(widest, bumpList[j][1]);
  }
  // per metre of trail, the first bump that can reach into it; the bumps are in order of their centres
  const firstBump = new Int32Array(Math.ceil(S_MAX - S_MIN) + 1);
  for (let k = 0, j = 0; k < firstBump.length; k++) {
    while (j < nBumps && bumps[j * 5] + widest < S_MIN + k) j++;
    firstBump[k] = j;
  }
  // raised cosines, the highest where they overlap
  const bumpAt = (s) => {
    const k = Math.floor(s - S_MIN);
    if (!(k >= 0 && k < firstBump.length)) return 0;
    let y = 0;
    for (let j = firstBump[k] * 5; j < bumps.length && bumps[j] - widest <= s; j += 5) {
      const t = (s - bumps[j]) / bumps[j + 1];
      if (t > -1 && t < 1) y = Math.max(y, 0.5 * bumps[j + 2] * (1 + Math.cos(Math.PI * t)));
    }
    return y;
  };
  // rollers, the dip and the bridge deck with its ramps go into the table, each over its own span only
  const smooth = line.slice();
  const add = (a, b, shape) => {
    const e = Math.min(n - 1, Math.ceil((b - S_MIN) / DS));
    for (let i = Math.max(0, Math.floor((a - S_MIN) / DS)); i <= e; i++) smooth[i] += shape(station(i));
  };
  for (const w of waves) add(w.x0, w.x1, (s) => (s >= w.x0 && s <= w.x1 ? 0.5 * w.amp * (1 - Math.cos((2 * Math.PI * (s - w.x0)) / w.wl)) : 0));
  for (const d of decks) {
    add(d.x0 - d.ramp, d.x1 + d.ramp, (s) => {
      if (!(s > d.x0 - d.ramp && s < d.x1 + d.ramp)) return 0;
      const t = s < d.x0 ? (s - (d.x0 - d.ramp)) / d.ramp : s > d.x1 ? (d.x1 + d.ramp - s) / d.ramp : 1;
      return d.h * t * t * (3 - 2 * t);
    });
  }

  // ---- elevation, in increasing detail
  const gradeLine = (s) => lerp(line, s);
  // after: at a step itself, the foot of the face
  const macroAt = (s, after) => {
    let y = lerp(smooth, s);
    for (let k = 0; k < steps.length; k++) if (s > steps[k].s || (after && s === steps[k].s)) y -= steps[k].h;
    return y;
  };
  const macro = (s) => macroAt(s, true);
  const profile = (s) => macroAt(s, true) + bumpAt(s);
  const grade = (s) => lerp(gradeT, s);
  const slope = (s) => -Math.atan(lerp(gradeT, s));

  // ---- the physics polyline: every point is on a 5 mm lattice that holds the table grid, so between bumps it is the profile exactly
  let polyline = null;
  function profilePoints() {
    if (polyline) return polyline;
    const perKnot = Math.round(1 / DS);
    const sub = Math.round(DS / POLYLINE.fine); // lattice points per table interval
    const skip = Math.round(POLYLINE.coarse / DS); // table intervals per point on plain ground
    const perM = perKnot * sub;
    const j0 = Math.round(S_MIN * perM);
    const jEnd = Math.round(PROFILE_END * perM) - j0;
    const fine = new Uint8Array(jEnd + 1); // lattice points to keep
    const knots = new Uint8Array(jEnd / sub + 1); // table knots to keep
    const mark = (flags, per, a, b) => {
      const e = Math.min(flags.length - 1, Math.ceil(b * per) - Math.round(S_MIN * per));
      for (let j = Math.max(0, Math.floor(a * per) - Math.round(S_MIN * per)); j <= e; j++) flags[j] = 1;
    };
    for (let j = 0; j < bumps.length; j += 5) mark(fine, perM, bumps[j] - bumps[j + 1] - POLYLINE.bump, bumps[j] + bumps[j + 1] + POLYLINE.bump);
    for (const st of steps) mark(fine, perM, st.s - POLYLINE.step, st.s + POLYLINE.step);
    for (const w of waves) mark(knots, perKnot, w.x0 - POLYLINE.wave, w.x1 + POLYLINE.wave);
    for (const d of decks) mark(knots, perKnot, d.x0 - d.ramp - POLYLINE.wave, d.x1 + d.ramp + POLYLINE.wave);
    for (const [a, b] of GRADES) {
      mark(knots, perKnot, a - POLYLINE.grade, a + POLYLINE.grade);
      mark(knots, perKnot, b - POLYLINE.grade, b + POLYLINE.grade);
    }
    const pts = [];
    let si = 0;
    for (let j = 0; j <= jEnd; j++) {
      if (!fine[j] && (j % sub !== 0 || (!knots[j / sub] && (j / sub) % skip !== 0))) continue;
      const s = (j0 + j) / perM;
      // a vertical face is two points with the same s: the lip, then the foot
      while (si < steps.length && steps[si].s <= s) {
        const x = steps[si++].s;
        pts.push(x, macroAt(x, false) + bumpAt(x));
        if (x < s) pts.push(x, profile(x));
      }
      pts.push(s, profile(s));
    }
    pts.push(S_MAX, pts[pts.length - 1]);
    polyline = Float64Array.from(pts);
    return polyline;
  }

  // ---- speed schedule: bends ridden at LEAN_TARGET, feature caps, the stop; then braking never needs more than DECEL
  const limit = new Float64Array(n);
  const bend = G * Math.tan(LEAN_TARGET * DEG);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(kappa[i]);
    limit[i] = k > 1e-4 ? Math.sqrt(bend / k) : FREE;
  }
  for (const [a, b, cap] of CAPS) {
    const e = Math.min(n - 1, Math.ceil((b - S_MIN) / DS));
    for (let i = Math.max(0, Math.floor((a - S_MIN) / DS)); i <= e; i++) if (station(i) >= a && station(i) <= b && limit[i] > cap) limit[i] = cap;
  }
  for (let i = Math.max(0, Math.floor((FINISH - S_MIN) / DS)); i < n; i++) if (station(i) >= FINISH) limit[i] = 0;
  for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] * limit[i + 1] + 2 * DECEL * DS));
  const speedLimit = (s) => lerp(limit, s);

  // ---- cross-section tables
  const widthRaw = new Float64Array(n).fill(TREAD_HALF);
  for (const [a, b, half] of TREAD_SPANS) widthRaw.fill(half, Math.round((a - S_MIN) / DS), Math.round((b - S_MIN) / DS));
  const halfWidth = box(widthRaw, TREAD_SMOOTH);
  const bankRaw = new Float64Array(n);
  const wallRaw = new Float64Array(n); // berm wall height, signed like the curvature: positive when the outside is the right
  const fallT = new Float64Array(n); // fall of the hillside per metre to the right of the trail
  const cutT = new Float64Array(n);
  const fillT = new Float64Array(n);
  const bankMax = BANK.max * DEG;
  const { share, speed } = BANK;
  const tight = 1 / BERM.radius;
  for (let i = 0; i < n; i++) {
    const k = kappa[i];
    if (k === 0) continue;
    const v = limit[i] < speed ? limit[i] : speed;
    const b = share * Math.atan((v * v * k) / G);
    bankRaw[i] = b > bankMax ? bankMax : b < -bankMax ? -bankMax : b;
    if (k > tight || -k > tight) wallRaw[i] = Math.sign(k) * BERM.height * smoothstep(tight, 1 / BERM.full, Math.abs(k));
  }
  // HILL_FALL / cos psi + grade * tan psi, with the heading taken from the step of the centre line
  const drop = HILL_FALL * DS;
  for (let i = 0; i < n - 1; i++) fallT[i] = (drop - gradeT[i] * (Z[i + 1] - Z[i])) / (X[i + 1] - X[i]);
  fallT[n - 1] = fallT[n - 2];
  // the height of the cut bank wanders between its limits: one draw per BENCH.wave metres, eased between; no bench in the field
  const [fade, end] = BENCH.end;
  for (let i = 0, cut = 0, next = 0, c = -1; S_MIN + i * DS < end; i++) {
    const s = S_MIN + i * DS;
    const u = (s - S_MIN) / BENCH.wave;
    if (Math.floor(u) !== c) {
      c = Math.floor(u);
      cut = BENCH.cut[0] + (BENCH.cut[1] - BENCH.cut[0]) * hash2(c, 0, 1);
      next = BENCH.cut[0] + (BENCH.cut[1] - BENCH.cut[0]) * hash2(c + 1, 0, 1);
    }
    const bench = s > fade ? 1 - smoothstep(fade, end, s) : 1;
    cutT[i] = bench * (cut + (next - cut) * (u - c) * (u - c) * (3 - 2 * (u - c)));
    fillT[i] = bench * BENCH.fill;
  }
  // elevation the hillside takes from the trail: the grade line with every step spread out
  const hillT = line.slice();
  for (const st of steps) {
    for (let i = Math.max(0, Math.floor((st.s - HILL.stepRun - S_MIN) / DS)); i < n; i++) hillT[i] -= st.h * smoothstep(st.s - HILL.stepRun, st.s + HILL.stepRun, station(i));
  }
  const bank = box(bankRaw, BANK.smooth);
  const wallT = box(wallRaw, BERM.taper); // the ends of a wall run out along the trail

  // ---- plan
  const heading = (s) => lerp(psi, s);
  const curvature = (s) => lerp(kappa, s);
  function position(s, out = [0, 0]) {
    out[0] = lerp(X, s);
    out[1] = lerp(Z, s);
    return out;
  }

  // macro(s) plus the cross-section: a banked tread, the bench it sits on, and a wall on the outside of a tight bend
  function surface(s, d) {
    const y = macroAt(s, true);
    const u = clamp((s - S_MIN) / DS, 0, last);
    const i = Math.floor(u);
    const f = u - i;
    const hw = halfWidth[i] + (halfWidth[i + 1] - halfWidth[i]) * f;
    const tilt = Math.tan(bank[i] + (bank[i + 1] - bank[i]) * f);
    const a = Math.abs(d);
    if (a <= hw) return y + d * tilt;
    const e = a - hw;
    const fall = (fallT[i] + (fallT[i + 1] - fallT[i]) * f) * e;
    let wall = wallT[i] + (wallT[i + 1] - wallT[i]) * f;
    let off;
    if (d < 0) {
      off = (cutT[i] + (cutT[i + 1] - cutT[i]) * f) * smoothstep(0, BENCH.cutRun, e) + fall - hw * tilt;
      wall = -wall;
    } else {
      off = hw * tilt - (fillT[i] + (fillT[i + 1] - fillT[i]) * f) * smoothstep(0, BENCH.fillRun, e) - fall;
    }
    if (wall > 0) {
      const edge = d < 0 ? -hw * tilt : hw * tilt;
      off += (edge + BERM.height * smoothstep(0, BERM.run, e) - off) * (wall / BERM.height);
    }
    return y + off;
  }

  function toWorld(s, d, out = [0, 0, 0]) {
    const h = lerp(psi, s);
    out[0] = lerp(X, s) + d * Math.sin(h);
    out[1] = surface(s, d);
    out[2] = lerp(Z, s) + d * Math.cos(h);
    return out;
  }

  // the station whose centre line point has this X; one answer, because X rises along the whole course
  function stationOfX(x) {
    if (!(x > X[0])) return S_MIN;
    if (x >= X[n - 1]) return S_MAX;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (X[m] <= x) lo = m;
      else hi = m;
    }
    return S_MIN + (lo + (x - X[lo]) / (X[hi] - X[lo])) * DS;
  }

  // Foot of the perpendicular from (x, z) by Newton from the station s, into footS and footD; false when it does not settle, far inside a bend.
  let footS = 0;
  let footD = 0;
  function foot(x, z, s) {
    for (let k = 0; k < 30; k++) {
      const u = clamp((s - S_MIN) / DS, 0, last);
      const i = Math.floor(u);
      const f = u - i;
      const h = psi[i] + (psi[i + 1] - psi[i]) * f;
      const ch = Math.cos(h);
      const sh = Math.sin(h);
      const px = x - (X[i] + (X[i + 1] - X[i]) * f);
      const pz = z - (Z[i] + (Z[i + 1] - Z[i]) * f);
      const along = px * ch - pz * sh;
      footS = s;
      footD = px * sh + pz * ch;
      // beyond either end the nearest point is the end itself
      if (Math.abs(along) < 1e-11 || (s <= S_MIN && along < 0) || (s >= S_MAX && along > 0)) return true;
      const den = 1 + (kappa[i] + (kappa[i + 1] - kappa[i]) * f) * footD;
      if (den < 0.05) return false;
      s = clamp(s + clamp(along / den, -6, 6), S_MIN, S_MAX);
    }
    return false;
  }

  // The nearest point of the centre line: s along it and d to the right of it.
  function fromWorld(x, z, out = [0, 0]) {
    const sx = stationOfX(x);
    const dz = z - lerp(Z, sx);
    // first guess: the trail taken as straight through the station with the same X
    if (foot(x, z, sx - dz * Math.sin(lerp(psi, sx))) && Math.abs(footD) < REACH) {
      out[0] = footS;
      out[1] = footD;
      return out;
    }
    // far from the trail a point can have more than one foot: take the nearest sample of the centre line, then polish it
    const far = Math.abs(dz) / cosMax + 1;
    const a = Math.max(0, Math.floor((sx - far - S_MIN) / DS));
    const b = Math.min(n - 1, Math.ceil((sx + far - S_MIN) / DS));
    let best = Infinity;
    let at = a;
    for (let i = a; i <= b; i += SCAN) {
      const d2 = (x - X[i]) * (x - X[i]) + (z - Z[i]) * (z - Z[i]);
      if (d2 < best) {
        best = d2;
        at = i;
      }
    }
    for (let i = Math.max(a, at - SCAN), e = Math.min(b, at + SCAN); i <= e; i++) {
      const d2 = (x - X[i]) * (x - X[i]) + (z - Z[i]) * (z - Z[i]);
      if (d2 < best) {
        best = d2;
        at = i;
      }
    }
    const s = station(at);
    if (!(foot(x, z, s) && Math.abs(footS - s) < DS * SCAN)) {
      footS = s;
      footD = (x - X[at]) * Math.sin(psi[at]) + (z - Z[at]) * Math.cos(psi[at]);
    }
    out[0] = footS;
    out[1] = footD;
    return out;
  }

  // ---- the ground anywhere: the cross-section near the trail, the hillside beyond it, the brook channel cut through both
  const brookX = lerp(X, BROOK.s);
  const near = [0, 0];
  function groundY(x, z) {
    const sx = stationOfX(x);
    const dz = z - lerp(Z, sx);
    let y = lerp(hillT, sx) - HILL_FALL * dz;
    let a = Infinity; // distance to the centre line, when it can matter
    if (Math.abs(dz) * cosMax < HILL.fade[1]) {
      fromWorld(x, z, near);
      a = Math.abs(near[1]);
    }
    if (a > HILL.fade[0]) {
      let bumpy = 0;
      for (let k = 0; k < HILL.noise.length; k++) bumpy += HILL.noise[k][0] * (2 * noise2(x / HILL.noise[k][1], z / HILL.noise[k][1], k) - 1);
      y += bumpy * smoothstep(HILL.fade[0], HILL.fade[1], a);
    }
    if (a < HILL.blend[1]) {
      const w = smoothstep(HILL.blend[0], HILL.blend[1], a);
      y = surface(near[0], near[1]) * (1 - w) + y * w;
    }
    const across = Math.abs(x - brookX);
    if (across < BROOK.width / 2) y -= BROOK.depth * (1 - smoothstep(BROOK.bed / 2, BROOK.width / 2, across));
    return y;
  }

  // ---- zones: the presets with the fog density of the squared-exponential form
  const places = PLACES.map((p) => ({ ...p }));
  const zones = {};
  for (const id in ZONES) {
    const z = ZONES[id];
    zones[id] = { id, ...z, fogDensity: Math.sqrt(-Math.log(z.fog[0])) / z.fog[1] };
  }
  function placeAt(s) {
    for (let k = 0; k < places.length; k++) if (s < places[k].s1) return places[k];
    return places[places.length - 1];
  }
  // the two presets around s and the weight of the second: zoneA, zoneB, zoneT
  let zoneA = null;
  let zoneB = null;
  let zoneT = 0;
  function blend(s) {
    const half = ZONE_BLEND / 2;
    zoneA = zones[placeAt(s).zone];
    zoneB = zoneA;
    zoneT = 0;
    for (let k = 0; k < places.length - 1; k++) {
      const edge = places[k].s1;
      if (Math.abs(s - edge) < half) {
        zoneA = zones[places[k].zone];
        zoneB = zones[places[k + 1].zone];
        zoneT = (s - edge + half) / ZONE_BLEND;
      }
    }
  }
  // a: zone before the nearest boundary, b: zone after it, t: weight of b
  function zoneAt(s, out = {}) {
    blend(s);
    out.a = zoneA.id;
    out.b = zoneB.id;
    out.t = zoneT;
    out.openness = zoneA.openness + (zoneB.openness - zoneA.openness) * zoneT;
    out.fogDensity = zoneA.fogDensity + (zoneB.fogDensity - zoneA.fogDensity) * zoneT;
    out.exposure = zoneA.exposure + (zoneB.exposure - zoneA.exposure) * zoneT;
    return out;
  }

  // ---- canopy density: the zone's cover times the openings, the camera spots, the corridor and the camera lanes
  const spots = new Float64Array(CAMERAS.length * 2);
  CAMERAS.forEach((c, k) => {
    spots[k * 2] = lerp(X, c.s) + c.d * Math.sin(lerp(psi, c.s));
    spots[k * 2 + 1] = lerp(Z, c.s) + c.d * Math.cos(lerp(psi, c.s));
  });
  let lanesReach = MASKS.corridor;
  for (const lane of MASKS.lanes) lanesReach = Math.max(lanesReach, lane.reach);
  function density(x, z) {
    // zones and openings go by the station with the same X, so their edges run straight across the hillside
    const sx = stationOfX(x);
    const dz = z - lerp(Z, sx);
    blend(sx);
    let c = zoneA.cover + (zoneB.cover - zoneA.cover) * zoneT;
    for (let k = 0; k < MASKS.openings.length; k++) {
      const o = MASKS.openings[k];
      if (sx < o.s0 || sx > o.s1 || dz * o.side < 0 || Math.abs(dz) > (o.reach || Infinity)) continue;
      c *= o.keep;
    }
    if (c <= 0) return 0;
    for (let k = 0; k < spots.length; k += 2) {
      if ((x - spots[k]) * (x - spots[k]) + (z - spots[k + 1]) * (z - spots[k + 1]) < MASKS.cameraClear * MASKS.cameraClear) return 0;
    }
    if (Math.abs(dz) * cosMax < lanesReach) {
      fromWorld(x, z, near);
      if (Math.abs(near[1]) < MASKS.corridor) return 0;
      for (let k = 0; k < MASKS.lanes.length; k++) {
        const lane = MASKS.lanes[k];
        if (near[0] >= lane.s0 && near[0] <= lane.s1 && near[1] * lane.side > 0 && Math.abs(near[1]) <= lane.reach) return 0;
      }
    }
    return c;
  }

  function surfaceKind(s) {
    if (s < 0) return SURFACES.pad;
    for (let k = 0; k < treads.length; k++) if (s >= treads[k].x0 && s <= treads[k].x1) return treads[k].kind;
    return placeAt(s).zone === 'field' ? 'grass' : 'leaves';
  }

  // ---- stations by rule: clear of every feature from `behind` to `ahead`, the furthest such candidate within `gap` of the last
  const clear = (s) => features.every((f) => f.x1 < s - STATION_RULE.behind || f.x0 > s + STATION_RULE.ahead);
  const stationList = [0];
  for (let s = STATION_RULE.first; s <= STATION_RULE.last; s += STATION_RULE.step) {
    if (!clear(s)) continue;
    const prev = stationList[stationList.length - 1];
    let pick = s;
    for (let c = s; c <= prev + STATION_RULE.gap && c <= STATION_RULE.last; c += STATION_RULE.step) if (clear(c)) pick = c;
    stationList.push(pick);
    s = pick + STATION_RULE.step;
  }
  const stations = Float64Array.from(stationList);

  // T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, 0) * Lean, column-major; the lean axis is the ground line under both axles raised by LEAN_LIFT, so the tyres stay down.
  function simToWorld(sRef, lean, out = new Float64Array(16)) {
    const ax = sRef - WHEELBASE / 2;
    const ay = macroAt(ax, true) + LEAN_LIFT;
    let ux = WHEELBASE;
    let uy = macroAt(sRef + WHEELBASE / 2, true) + LEAN_LIFT - ay;
    const ul = Math.hypot(ux, uy);
    ux /= ul;
    uy /= ul;
    // Lean: rotation by `lean` about the unit axis (ux, uy, 0) through (ax, ay, 0)
    const c = Math.cos(lean);
    const s = Math.sin(lean);
    const k = 1 - c;
    const l00 = c + ux * ux * k, l01 = ux * uy * k, l02 = uy * s;
    const l10 = ux * uy * k, l11 = c + uy * uy * k, l12 = -ux * s;
    const l20 = -uy * s, l21 = ux * s, l22 = c;
    const lx = ax - (l00 * ax + l01 * ay);
    const ly = ay - (l10 * ax + l11 * ay);
    const lz = -(l20 * ax + l21 * ay);
    // A = T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, 0)
    const h = lerp(psi, sRef);
    const ch = Math.cos(h);
    const sh = Math.sin(h);
    const tx = lerp(X, sRef) - ch * sRef;
    const tz = lerp(Z, sRef) + sh * sRef;
    out[0] = ch * l00 + sh * l20; out[1] = l10; out[2] = -sh * l00 + ch * l20; out[3] = 0;
    out[4] = ch * l01 + sh * l21; out[5] = l11; out[6] = -sh * l01 + ch * l21; out[7] = 0;
    out[8] = ch * l02 + sh * l22; out[9] = l12; out[10] = -sh * l02 + ch * l22; out[11] = 0;
    out[12] = ch * lx + sh * lz + tx; out[13] = ly; out[14] = -sh * lx + ch * lz + tz; out[15] = 1;
    return out;
  }

  return {
    seed, name: NAME,
    length: LENGTH, finish: FINISH, sMin: S_MIN, sMax: S_MAX, ds: DS, n,
    tables: { kappa, psi, X, Z, gradeLine: line, smooth, bank, halfWidth, limit },
    steps, bumps, features, places, stations, zones,
    heading, curvature, position, toWorld, fromWorld,
    gradeLine, macro, profile, grade, slope, profilePoints,
    surface, groundY, density, zoneAt, surfaceKind,
    speedLimit, simToWorld,
  };
}

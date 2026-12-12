// Owner: W1. Placeholder: a straight course of 720 m at a constant 9 percent with no features, in the shape of the real course object.

import {
  NAME, SEED, LENGTH, FINISH, S_MIN, S_MAX, DS, G, PLACES, ZONES, ZONE_BLEND, DECEL, STATION_RULE,
  WHEELBASE, LEAN_LIFT, TREAD_HALF, HILL_FALL, MASKS,
} from './course-data.js';

const GRADE = 0.09; // fall over run of the placeholder
const FREE = 99; // m/s, the speed limit where nothing limits it

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function createCourse({ seed = SEED } = {}) {
  const n = Math.round((S_MAX - S_MIN) / DS) + 1;
  const lerp = (a, s) => {
    const u = clamp((s - S_MIN) / DS, 0, n - 1.000001);
    const i = Math.floor(u);
    return a[i] + (a[i + 1] - a[i]) * (u - i);
  };

  // ---- tables on the grid s_i = S_MIN + i * DS
  const kappa = new Float64Array(n);
  const psi = new Float64Array(n);
  const X = new Float64Array(n);
  const Z = new Float64Array(n);
  const line = new Float64Array(n);
  const bank = new Float64Array(n);
  const halfWidth = new Float64Array(n).fill(TREAD_HALF);
  const limit = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = S_MIN + i * DS;
    X[i] = s;
    line[i] = -GRADE * clamp(s, 0, LENGTH);
    limit[i] = s >= FINISH ? 0 : FREE;
  }
  // braking into a lower limit never needs more than DECEL
  for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] * limit[i + 1] + 2 * DECEL * DS));
  const smooth = line.slice();

  const steps = [];
  const bumps = new Float64Array(0);
  const features = [];
  const places = PLACES.map((p) => ({ ...p }));

  // ---- zones: the presets with the fog density of the squared-exponential form
  const zones = {};
  for (const id in ZONES) {
    const z = ZONES[id];
    zones[id] = { id, ...z, fogDensity: Math.sqrt(-Math.log(z.fog[0])) / z.fog[1] };
  }

  // ---- stations by rule; with no features every candidate is clear
  const clear = (s) => features.every((f) => f.x1 < s - STATION_RULE.behind || f.x0 > s + STATION_RULE.ahead);
  const stationList = [0];
  for (let s = STATION_RULE.first; s <= STATION_RULE.last; s += STATION_RULE.step) {
    if (!clear(s)) continue;
    const prev = stationList[stationList.length - 1];
    let best = s;
    for (let c = s; c <= prev + STATION_RULE.gap && c <= STATION_RULE.last; c += STATION_RULE.step) if (clear(c)) best = c;
    stationList.push(best);
    s = best + STATION_RULE.step;
  }
  const stations = Float64Array.from(stationList);

  // ---- plan
  const heading = (s) => lerp(psi, s);
  const curvature = (s) => lerp(kappa, s);
  function position(s, out = [0, 0]) {
    out[0] = lerp(X, s);
    out[1] = lerp(Z, s);
    return out;
  }

  // ---- elevation
  const gradeLine = (s) => lerp(line, s);
  const macro = (s) => lerp(smooth, s);
  const profile = macro;
  const grade = (s) => (s >= 0 && s < LENGTH ? GRADE : 0);
  const slope = (s) => -Math.atan(grade(s));
  const profilePoints = () => Float64Array.of(S_MIN, 0, 0, 0, LENGTH, -GRADE * LENGTH, S_MAX, -GRADE * LENGTH);

  // ---- across the trail and beyond; the placeholder has a level cross-section
  const surface = (s) => macro(s);
  function toWorld(s, d, out = [0, 0, 0]) {
    const h = heading(s);
    out[0] = lerp(X, s) + d * Math.sin(h);
    out[1] = surface(s, d);
    out[2] = lerp(Z, s) + d * Math.cos(h);
    return out;
  }
  function fromWorld(x, z, out = [0, 0]) {
    out[0] = x;
    out[1] = z;
    return out;
  }
  function groundY(x, z) {
    const y = macro(x);
    return y - HILL_FALL * z * smoothstep(0.6, 2.5, Math.abs(z));
  }
  const density = (x, z) => (Math.abs(z) < MASKS.corridor ? 0 : 1);

  function placeAt(s) {
    for (const p of places) if (s < p.s1) return p;
    return places[places.length - 1];
  }
  // a: zone before the nearest boundary, b: zone after it, t: weight of b
  function zoneAt(s, out = {}) {
    const half = ZONE_BLEND / 2;
    let a = zones[placeAt(s).zone];
    let b = a;
    let t = 0;
    for (let i = 0; i < places.length - 1; i++) {
      const edge = places[i].s1;
      if (Math.abs(s - edge) < half) {
        a = zones[places[i].zone];
        b = zones[places[i + 1].zone];
        t = (s - edge + half) / ZONE_BLEND;
      }
    }
    out.a = a.id;
    out.b = b.id;
    out.t = t;
    out.openness = a.openness + (b.openness - a.openness) * t;
    out.fogDensity = a.fogDensity + (b.fogDensity - a.fogDensity) * t;
    out.exposure = a.exposure + (b.exposure - a.exposure) * t;
    return out;
  }
  const surfaceKind = (s) => (placeAt(s).zone === 'field' ? 'grass' : 'leaves');

  const speedLimit = (s) => lerp(limit, s);

  // T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, 0) * Lean, column-major. The lean axis runs through the ground under
  // both axles, raised by LEAN_LIFT, so the tyres stay on the ground at any lean.
  function simToWorld(sRef, lean, out = new Float64Array(16)) {
    const ax = sRef - WHEELBASE / 2;
    const ay = macro(ax) + LEAN_LIFT;
    let ux = WHEELBASE;
    let uy = macro(sRef + WHEELBASE / 2) + LEAN_LIFT - ay;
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
    const h = heading(sRef);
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

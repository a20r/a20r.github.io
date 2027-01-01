// The Sap Run course: the rules its plan, elevation and features keep, the cross-section and hillside around
// the tread, the mapping between course and world, and that a seed always gives the same course.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse } from '../src/trail/course.js';
import {
  ARCS, GRADES, G, LEAN_TARGET, DECEL, CAPS, BUMP_KINDS, STATION_RULE, WHEELBASE, LEAN_LIFT, HILL_FALL, HILL, BROOK, BERM, BENCH, BANK,
  ZONES, ZONE_BLEND, CAMERAS, MASKS, REACH,
} from '../src/trail/course-data.js';
import { lcg } from '../src/trail/rng.js';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const DEG = Math.PI / 180;

// the first build and the first polyline of this process, timed before anything has warmed them up
const t0 = performance.now();
const course = createCourse();
const firstBuild = performance.now() - t0;
const t1 = performance.now();
const points = course.profilePoints();
const firstPoints = performance.now() - t1;

const { tables, sMin, sMax, ds, n } = course;
const station = (i) => sMin + i * ds;
const index = (s) => Math.round((s - sMin) / ds);
const others = [1, 12].map((seed) => createCourse({ seed }));
const kindOf = (c, j) => BUMP_KINDS[c.bumps[j * 5 + 4]];
const bumpCount = (c) => c.bumps.length / 5;
// the raised cosine of every bump at s, the highest where they overlap
function bumpAt(c, s) {
  let y = 0;
  for (let j = 0; j < c.bumps.length; j += 5) {
    const t = (s - c.bumps[j]) / c.bumps[j + 1];
    if (t > -1 && t < 1) y = Math.max(y, 0.5 * c.bumps[j + 2] * (1 + Math.cos(Math.PI * t)));
  }
  return y;
}
const lerp = (a, s) => {
  const u = (s - sMin) / ds;
  const i = Math.min(n - 2, Math.floor(u));
  return a[i] + (a[i + 1] - a[i]) * (u - i);
};
// fall of the hillside per metre to the right of the trail, from the heading and the grade
const fallAt = (s) => HILL_FALL / Math.cos(course.heading(s)) + course.grade(s) * Math.tan(course.heading(s));
const nearStep = (s, by) => course.steps.some((st) => Math.abs(s - st.s) < by);
const stepsBefore = (c, s) => c.steps.reduce((h, st) => (st.s <= s ? h + st.h : h), 0);
// the sum of the 60 bump heights of seed 7, in m
const FINGERPRINT = 2.415479215170257;
const brookX = course.position(BROOK.s)[0];

// ------------------------------------------------------------------- plan

test('trail course: the plan keeps heading within 50 degrees, radius 8.5 m or more and X strictly increasing', () => {
  let lo = 0;
  let hi = 0;
  let tightest = 0;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, tables.psi[i]);
    hi = Math.max(hi, tables.psi[i]);
    tightest = Math.max(tightest, Math.abs(tables.kappa[i]));
    if (i > 0) assert.ok(tables.X[i] > tables.X[i - 1], `X rises at ${station(i)} m`);
  }
  assert.ok(lo > -50 * DEG && hi < 50 * DEG, `heading from ${lo / DEG} to ${hi / DEG} degrees`);
  assert.ok(1 / tightest >= 8.5, `smallest radius ${1 / tightest} m`);
  // the numbers measured for the plan
  assert.ok(Math.abs(lo / DEG + 40) < 0.1 && Math.abs(hi / DEG - 35) < 0.1);
  assert.ok(Math.abs(1 / tightest - 9.0) < 0.05);
  const end = course.position(course.length);
  assert.ok(Math.abs(end[0] - 692.3) < 0.1 && Math.abs(end[1] - 1.4) < 0.1, `the end is at ${end}`);
  let zLo = 0;
  let zHi = 0;
  for (let i = index(0); i <= index(course.length); i++) {
    zLo = Math.min(zLo, tables.Z[i]);
    zHi = Math.max(zHi, tables.Z[i]);
  }
  assert.ok(Math.abs(zLo + 19.3) < 0.2 && Math.abs(zHi - 13.1) < 0.2, `Z from ${zLo} to ${zHi}`);
});

test('trail course: no straight is over 30 m', () => {
  for (const [length, turn] of ARCS) if (turn === 0) assert.ok(length <= 30, `an authored straight of ${length} m`);
  // as ridden: the longest run with a radius over 500 m
  let run = 0;
  let longest = 0;
  for (let i = index(0); i <= index(course.length); i++) {
    run = Math.abs(tables.kappa[i]) < 1 / 500 ? run + ds : 0;
    longest = Math.max(longest, run);
  }
  assert.ok(longest > 20 && longest <= 30, `longest straight ${longest} m`);
});

test('trail course: heading, curvature and position are the tables, and position follows the heading', () => {
  const rnd = lcg(3);
  const p = [0, 0];
  const q = [0, 0];
  for (let k = 0; k < 2000; k++) {
    const s = sMin + (sMax - sMin - 0.2) * rnd();
    assert.ok(Math.abs(course.heading(s) - lerp(tables.psi, s)) < 1e-12);
    assert.ok(Math.abs(course.curvature(s) - lerp(tables.kappa, s)) < 1e-12);
    assert.ok(Math.abs(course.gradeLine(s) - lerp(tables.gradeLine, s)) < 1e-12);
    assert.ok(Math.abs(course.speedLimit(s) - lerp(tables.limit, s)) < 1e-12);
    course.position(s, p);
    assert.ok(Math.abs(p[0] - lerp(tables.X, s)) < 1e-12 && Math.abs(p[1] - lerp(tables.Z, s)) < 1e-12);
    // the tangent of heading psi is (cos psi, -sin psi) in (X, Z)
    course.position(s + 0.1, q);
    const h = course.heading(s + 0.05);
    assert.ok(Math.abs((q[0] - p[0]) / 0.1 - Math.cos(h)) < 1e-3 && Math.abs((q[1] - p[1]) / 0.1 + Math.sin(h)) < 1e-3, `tangent at ${s}`);
  }
  assert.deepEqual(Array.from(course.position(0)), [0, 0]);
  assert.equal(course.heading(0), 0);
  // d is positive to the rider's right, which at heading zero is +Z, the downhill side
  const w = course.toWorld(0, 1);
  assert.ok(Math.abs(w[0]) < 1e-12 && Math.abs(w[2] - 1) < 1e-12);
});

// -------------------------------------------------------------- elevation

test('trail course: the smoothed grade never climbs and the run drops 62.1 m', () => {
  for (let i = 0; i < n; i++) {
    assert.ok(course.grade(station(i)) >= 0, `grade at ${station(i)} m`);
    if (i > 0) assert.ok(tables.gradeLine[i] <= tables.gradeLine[i - 1], `the grade line at ${station(i)} m`);
  }
  assert.equal(course.macro(0), 0);
  assert.equal(course.gradeLine(0), 0);
  const drop = course.macro(0) - course.macro(course.length);
  assert.ok(Math.abs(drop - 62.1) < 0.5, `total drop ${drop} m`);
  assert.ok(Math.abs(drop - 62.139) < 0.005, `total drop ${drop} m against the 62.139 m measured`);
  assert.ok(Math.abs(drop / course.length - 0.0863) < 0.0005, 'mean grade 8.6 percent');
  // away from where two spans meet the grade is the authored one, and it is the fall of the grade line
  for (const [a, b, g] of GRADES) {
    if (b - a < 4) continue;
    const mid = (a + b) / 2;
    assert.ok(Math.abs(course.grade(mid) - g) < 1e-12, `grade at ${mid} m`);
    assert.ok(Math.abs(course.gradeLine(mid - 0.5) - course.gradeLine(mid + 0.5) - g) < 1e-9, `fall of the grade line at ${mid} m`);
    assert.ok(Math.abs(course.slope(mid) + Math.atan(g)) < 1e-12);
  }
  // level on the pad before the start and beyond the far end
  assert.equal(course.profile(-30), course.profile(-10));
  assert.equal(course.profile(740), course.profile(799));
});

test('trail course: macro is the smooth table less the steps, exact on both sides of a face', () => {
  const rnd = lcg(5);
  for (let k = 0; k < 5000; k++) {
    const s = sMin + (sMax - sMin - 0.2) * rnd();
    let y = lerp(tables.smooth, s);
    for (const st of course.steps) if (st.s <= s) y -= st.h;
    assert.ok(Math.abs(course.macro(s) - y) < 1e-12, `macro at ${s}`);
  }
  assert.deepEqual(course.steps, [{ s: 510, h: 0.05 }, { s: 540, h: 0.3 }]);
  let fallen = 0;
  for (const st of course.steps) {
    const lip = lerp(tables.smooth, st.s) - fallen;
    fallen += st.h;
    assert.ok(Math.abs(course.macro(st.s) - (lip - st.h)) < 1e-12, 'at the face itself the height is that of its foot');
    assert.ok(Math.abs(course.macro(st.s - 1e-9) - lip) < 1e-9);
    assert.ok(Math.abs(course.macro(st.s + 1e-9) - (lip - st.h)) < 1e-9);
    assert.equal(course.profile(st.s), course.macro(st.s));
  }
});

// --------------------------------------------------------------- features

const SPANS = [
  ['roots', 9, 11.5], ['roots', 58, 62], ['dip', 82, 89], ['wall', 121, 123], ['rollers', 134, 149], ['ripples', 192, 194.5],
  ['berm', 200, 211], ['berm', 225, 237], ['berm', 251, 262], ['roots', 306, 310], ['rocks', 322, 331], ['waterbar', 344.8, 345.2],
  ['roots', 356, 360], ['rocks', 370, 377], ['roots', 400, 403], ['bridge', 431.4, 438.6], ['slab', 504, 510], ['drop', 539.5, 543.5],
  ['rollers', 600, 615],
];

test('trail course: features are listed in order with the spans of the plan', () => {
  for (const c of [course, ...others]) {
    assert.deepEqual(c.features.map((f) => [f.type, f.x0, f.x1]), SPANS);
    for (const f of c.features) assert.ok(typeof f.label === 'string' && f.label.length > 0);
    // every bump belongs to a listed feature
    for (let j = 0; j < c.bumps.length; j += 5) {
      const [at, hw] = [c.bumps[j], c.bumps[j + 1]];
      assert.ok(c.features.some((f) => at - hw > f.x0 - 0.25 && at + hw < f.x1 + 0.25), `bump at ${at} m`);
      if (j > 0) assert.ok(at >= c.bumps[j - 5], 'bumps are in order of their centres');
    }
  }
});

test('trail course: roots and rocks lie only where the grade is 8 percent or more', () => {
  for (const c of [course, ...others]) {
    let rough = 0;
    for (let j = 0; j < bumpCount(c); j++) {
      if (kindOf(c, j) !== 'root' && kindOf(c, j) !== 'rock') continue;
      rough++;
      assert.ok(c.grade(c.bumps[j * 5]) >= 0.08 - 1e-12, `${kindOf(c, j)} at ${c.bumps[j * 5]} m on a grade of ${c.grade(c.bumps[j * 5])}`);
    }
    assert.equal(rough, 52);
    for (const f of c.features) {
      if (f.type !== 'roots' && f.type !== 'rocks') continue;
      for (let s = f.x0; s <= f.x1; s += 0.05) assert.ok(c.grade(s) >= 0.08 - 1e-12, `${f.label} at ${s} m`);
    }
  }
});

test('trail course: every feature is inside the envelope the bike survives without help', () => {
  for (const c of [course, ...others]) {
    const count = { root: 0, rock: 0, log: 0, sill: 0, ripple: 0 };
    const ripples = [];
    for (let j = 0; j < bumpCount(c); j++) {
      const [at, hw, h, skew] = c.bumps.subarray(j * 5, j * 5 + 4);
      const kind = kindOf(c, j);
      count[kind]++;
      assert.ok(Number.isFinite(skew));
      // a single bump is clean to 80 mm
      assert.ok(h > 0 && h <= 0.08, `${kind} at ${at} m is ${h} m high`);
      if (kind === 'root') assert.ok(h >= 0.02 && h <= 0.039 && 2 * hw >= 0.06 && 2 * hw <= 0.12, `root at ${at} m: ${h} by ${2 * hw}`);
      if (kind === 'rock') assert.ok(h >= 0.04 && h <= 0.078 && 2 * hw >= 0.18 && 2 * hw <= 0.4, `rock at ${at} m: ${h} by ${2 * hw}`);
      if (kind === 'log') assert.deepEqual([at, h], [345, 0.065]);
      if (kind === 'sill') assert.deepEqual([at, h], [122, 0.04]);
      if (kind === 'ripple') {
        assert.equal(h, 0.02);
        ripples.push(at);
      }
    }
    assert.deepEqual(count, { root: 31, rock: 21, log: 1, sill: 1, ripple: 6 });
    for (let k = 1; k < ripples.length; k++) assert.ok(Math.abs(ripples[k] - ripples[k - 1] - 0.45) < 1e-9);
    // a vertical drop of 300 mm is the most the bike takes without a crash
    for (const st of c.steps) assert.ok(st.h > 0 && st.h <= 0.3);
  }

  // rollers, the dip and the bridge deck are in the smooth table and nowhere else is it off the grade line
  const lift = (s) => tables.smooth[index(s)] - tables.gradeLine[index(s)];
  const shaped = [[82, 89], [134, 149], [431.4, 438.6], [600, 615]];
  for (let i = 0; i < n; i++) {
    const s = station(i);
    if (!shaped.some(([a, b]) => s > a - 1e-9 && s < b + 1e-9)) assert.equal(tables.smooth[i], tables.gradeLine[i], `smooth at ${s} m`);
  }
  for (const s0 of [134, 600]) {
    // three waves of 5 m and 0.2 m: clean with a wavelength of 4 m or more and up to 0.2 m
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(lift(s0 + 5 * k + 2.5) - 0.2) < 1e-12, `crest ${k} of the rollers at ${s0} m`);
      assert.ok(Math.abs(lift(s0 + 5 * k)) < 1e-12);
    }
    for (let s = s0; s <= s0 + 15; s += 0.05) assert.ok(lift(s) > -1e-12 && lift(s) < 0.2 + 1e-12);
  }
  assert.ok(Math.abs(lift(85.5) + 0.25) < 1e-12, 'the dip is 0.25 m deep in the middle of its 7 m');
  for (let s = 82; s <= 89; s += 0.05) assert.ok(lift(s) < 1e-12 && lift(s) > -0.25 - 1e-12);
  for (let s = 432; s <= 438; s += 0.05) assert.ok(Math.abs(lift(s) - 0.1) < 1e-12, 'the deck is 0.1 m above the grade line');
  assert.ok(Math.abs(lift(431.7) - 0.05) < 1e-12 && Math.abs(lift(438.3) - 0.05) < 1e-12, 'half way up each 0.6 m ramp');
  for (let s = 431.4; s < 438.6; s += 0.05) assert.ok(Math.abs(lift(s + 0.05) - lift(s)) / 0.05 < 0.26, `ramp slope at ${s} m`);
});

test('trail course: macro and profile agree away from bumps, and a bump is its raised cosine', () => {
  for (const c of [course, ...others]) {
    const rnd = lcg(c.seed + 100);
    let off = 0;
    const check = (s) => {
      const bump = bumpAt(c, s);
      if (bump === 0) assert.equal(c.profile(s), c.macro(s), `profile at ${s}`);
      else {
        off++;
        assert.ok(Math.abs(c.profile(s) - c.macro(s) - bump) < 1e-12, `bump at ${s}`);
      }
    };
    for (let k = 0; k < 6000; k++) check(sMin + (sMax - sMin) * rnd());
    for (const f of c.features) for (let s = f.x0 - 0.3; s <= f.x1 + 0.3; s += 0.0137) check(s);
    assert.ok(off > 200, 'some samples are on bumps');
    for (let j = 0; j < c.bumps.length; j += 5) {
      assert.ok(c.profile(c.bumps[j]) - c.macro(c.bumps[j]) >= c.bumps[j + 2] - 1e-12, `the top of the bump at ${c.bumps[j]} m`);
    }
  }
});

// --------------------------------------------------------------- stations

test('trail course: stations follow the rule of the plan and are at most 40 m apart', () => {
  assert.deepEqual(Array.from(course.stations), [0, 40, 74, 114, 154, 184, 218, 244, 284, 314, 348, 388, 424, 464, 496, 532, 572, 592, 632, 672, 690]);
  for (const c of [course, ...others]) {
    const list = Array.from(c.stations);
    assert.equal(list[0], 0);
    assert.ok(list[list.length - 1] < 700 && c.finish - list[list.length - 1] <= STATION_RULE.gap);
    for (let k = 0; k < list.length; k++) {
      const s = list[k];
      if (k > 0) assert.ok(s > list[k - 1] && s - list[k - 1] <= 40, `station ${s} is ${s - list[k - 1]} m after the one before`);
      for (const f of c.features) assert.ok(f.x1 < s - 2.5 || f.x0 > s + 6, `${f.label} is too near the station at ${s} m`);
      // nothing to trip on from 2.5 m behind to 6 m ahead: no bump, no roller, no ramp, no step
      for (let x = s - 2.5; x <= s + 6; x += 0.01) {
        assert.equal(c.profile(x), c.macro(x), `bump at ${x} m`);
        assert.ok(Math.abs(c.macro(x) - c.gradeLine(x) + stepsBefore(c, x)) < 1e-12, `shaped ground at ${x} m`);
        assert.ok(!c.steps.some((st) => Math.abs(st.s - x) < 0.01), `step at ${x} m`);
      }
    }
  }
});

// ------------------------------------------------------- course and world

test('trail course: fromWorld is the inverse of toWorld to 8 m either side', () => {
  const w = [0, 0, 0];
  const sd = [0, 0];
  const c = [0, 0];
  let worst = 0;
  for (let s = sMin + 0.1; s < sMax; s += 0.37) {
    const h = course.heading(s);
    course.position(s, c);
    for (const d of [0, 0.3, -0.3, 1, -1, 2.5, -2.5, 4, -4, 7.9, -7.9]) {
      assert.equal(course.toWorld(s, d, w), w);
      assert.ok(Math.abs(w[0] - (c[0] + d * Math.sin(h))) < 1e-12 && Math.abs(w[2] - (c[1] + d * Math.cos(h))) < 1e-12);
      assert.equal(w[1], course.surface(s, d));
      assert.equal(course.fromWorld(w[0], w[2], sd), sd);
      const err = Math.max(Math.abs(sd[0] - s), Math.abs(sd[1] - d));
      worst = Math.max(worst, err);
      // the plan asks for 1 mm to 4 m; the root finder gives far better to the whole reach
      assert.ok(err < 1e-6, `fromWorld(toWorld(${s}, ${d})) gives ${sd}`);
    }
  }
  assert.ok(REACH >= 7.9 && worst < 1e-6);
});

test('trail course: far from the trail fromWorld gives the nearest point of the centre line', () => {
  const rnd = lcg(9);
  const sd = [0, 0];
  const c = [0, 0];
  for (let k = 0; k < 1500; k++) {
    const s0 = 60 + 630 * rnd();
    course.position(s0, c);
    const x = c[0];
    const z = c[1] + 120 * (rnd() - 0.5);
    course.fromWorld(x, z, sd);
    course.position(sd[0], c);
    const found = Math.hypot(x - c[0], z - c[1]);
    let nearest = Infinity;
    for (let i = 0; i < n; i += 2) nearest = Math.min(nearest, Math.hypot(x - tables.X[i], z - tables.Z[i]));
    assert.ok(found <= nearest + 1e-3, `from (${x}, ${z}): ${found} m to the point found, ${nearest} m to the nearest sample`);
    assert.ok(Math.abs(Math.abs(sd[1]) - found) < 1e-6, 'd is the distance to that point');
    // d is positive on the downhill side of the point found
    const h = course.heading(sd[0]);
    assert.ok(Math.abs((x - c[0]) * Math.sin(h) + (z - c[1]) * Math.cos(h) - sd[1]) < 1e-6);
  }
});

test('trail course: simToWorld leans the bike about the ground line under its axles', () => {
  const m = new Float64Array(16);
  const apply = (p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  for (const s of [0, 57.3, 205, 256, 435, 540.2, 700]) {
    const rear = [s - WHEELBASE / 2, course.macro(s - WHEELBASE / 2) + LEAN_LIFT, 0];
    const front = [s + WHEELBASE / 2, course.macro(s + WHEELBASE / 2) + LEAN_LIFT, 0];
    assert.equal(course.simToWorld(s, 0, m), m);
    const [x, z] = course.position(s);
    const up = apply([s, 3, 0]);
    assert.ok(Math.abs(up[0] - x) < 1e-9 && Math.abs(up[1] - 3) < 1e-12 && Math.abs(up[2] - z) < 1e-9, 'upright, the sim plane stands on the centre line');
    const a = apply(rear);
    const b = apply(front);
    for (const lean of [-0.5, 0.2, 0.47]) {
      course.simToWorld(s, lean, m);
      const a1 = apply(rear);
      const b1 = apply(front);
      for (let r = 0; r < 3; r++) assert.ok(Math.abs(a1[r] - a[r]) < 1e-9 && Math.abs(b1[r] - b[r]) < 1e-9, `the lean axis at ${s} m`);
      // a positive lean is to the right: a point 1 m above the axis moves that way by sin(lean) of its distance from the axis
      const top = apply([s, 0.5 * (rear[1] + front[1]) + 1, 0]);
      const h = course.heading(s);
      const side = (top[0] - 0.5 * (a[0] + b[0])) * Math.sin(h) + (top[2] - 0.5 * (a[2] + b[2])) * Math.cos(h);
      const arm = WHEELBASE / Math.hypot(WHEELBASE, front[1] - rear[1]);
      assert.ok(Math.abs(side - arm * Math.sin(lean)) < 1e-9, `sideways by ${side} at a lean of ${lean}`);
    }
  }
});

// ---------------------------------------------------------- cross-section

test('trail course: the tread is a plane through macro(s), banked into each bend by at most 15 degrees', () => {
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(tables.bank[i]) <= BANK.max * DEG + 1e-12);
    assert.ok(tables.halfWidth[i] >= 0.225 - 1e-12 && tables.halfWidth[i] <= 0.45 + 1e-12);
  }
  const rnd = lcg(21);
  for (let k = 0; k < 4000; k++) {
    const s = sMin + (sMax - sMin - 0.2) * rnd();
    const hw = lerp(tables.halfWidth, s);
    const d = hw * (2 * rnd() - 1);
    assert.equal(course.surface(s, 0), course.macro(s));
    assert.ok(Math.abs(course.surface(s, d) - course.macro(s) - d * Math.tan(lerp(tables.bank, s))) < 1e-12, `tread at ${s}, ${d}`);
  }
  assert.ok(Math.abs(lerp(tables.halfWidth, 100) - 0.3) < 1e-12 && Math.abs(lerp(tables.halfWidth, 230) - 0.45) < 1e-12 && Math.abs(lerp(tables.halfWidth, 350) - 0.225) < 1e-12);
  // the outside of a bend is the high side: the right in a left bend
  assert.ok(course.curvature(231) > 0 && lerp(tables.bank, 231) > 10 * DEG && course.surface(231, 0.4) > course.macro(231) + 0.07);
  for (const s of [205, 256]) assert.ok(course.curvature(s) < 0 && lerp(tables.bank, s) < -10 * DEG && course.surface(s, -0.4) > course.macro(s) + 0.07);
  assert.equal(lerp(tables.bank, 145), 0, 'no bank on a straight');
  // the bank is the stated share of the lean that balances the bend at the speed ridden there
  for (const s of [100, 380, 590]) {
    const v = Math.min(course.speedLimit(s), BANK.speed);
    const want = BANK.share * Math.atan((v * v * course.curvature(s)) / G);
    assert.ok(Math.abs(lerp(tables.bank, s) - want) < 1.5 * DEG, `bank at ${s} m: ${lerp(tables.bank, s) / DEG} against ${want / DEG} degrees`);
  }
});

test('trail course: a wall stands outside each tight bend, and the tread is a bench cut into the hillside', () => {
  // the three berms: full height from the tread edge at 0.45 m to 1.2 m
  for (const [s, outside] of [[205, -1], [231, 1], [256, -1]]) {
    const hw = lerp(tables.halfWidth, s);
    assert.ok(1 / Math.abs(course.curvature(s)) < BERM.full);
    const edge = course.surface(s, outside * hw);
    assert.ok(Math.abs(course.surface(s, outside * (hw + BERM.run)) - edge - BERM.height) < 1e-9, `wall at ${s} m`);
    assert.ok(Math.abs(course.surface(s, outside * (hw + 2)) - edge - BERM.height) < 1e-9, 'level behind its crest');
    assert.ok(course.surface(s, outside * (hw + 0.3)) > edge && course.surface(s, outside * (hw + 0.3)) < edge + BERM.height);
  }
  // where the radius is over 14 m: a cut bank of 0.2 to 0.4 m uphill, a fill slope downhill, the hillside falling beyond both
  let lowest = Infinity;
  let highest = 0;
  for (let s = 0; s < 650; s += 1.7) {
    // a wall runs out over a few metres past the bend that raised it
    let wall = false;
    for (let x = s - BERM.taper; x <= s + BERM.taper; x += 0.25) if (Math.abs(course.curvature(x)) > 1 / BERM.radius) wall = true;
    if (wall) continue;
    const hw = lerp(tables.halfWidth, s);
    const fall = fallAt(s);
    const cut = course.surface(s, -(hw + BENCH.cutRun)) - course.surface(s, -hw) - fall * BENCH.cutRun;
    lowest = Math.min(lowest, cut);
    highest = Math.max(highest, cut);
    assert.ok(cut > BENCH.cut[0] - 2e-3 && cut < BENCH.cut[1] + 2e-3, `cut bank of ${cut} m at ${s} m`);
    const fill = course.surface(s, hw) - course.surface(s, hw + BENCH.fillRun) - fall * BENCH.fillRun;
    assert.ok(Math.abs(fill - BENCH.fill) < 2e-3, `fill of ${fill} m at ${s} m`);
    assert.ok(Math.abs(course.surface(s, -4) - course.surface(s, -3) - fall) < 2e-3 && Math.abs(course.surface(s, 3) - course.surface(s, 4) - fall) < 2e-3);
  }
  // within a quarter of its range of both ends
  const quarter = (BENCH.cut[1] - BENCH.cut[0]) / 4;
  assert.ok(lowest < BENCH.cut[0] + quarter && highest > BENCH.cut[1] - quarter, 'the height of the bank wanders over its range');
  // a shoulder, not a ditch: nowhere as steep as one in two, so leaves lie on it and the ground mesh follows it
  assert.ok(1.5 * BENCH.cut[1] / BENCH.cutRun + HILL_FALL < 0.5 && 1.5 * BENCH.fill / BENCH.fillRun + HILL_FALL < 0.5);
  // in the field the tread lies in the slope with no bench
  const hw = lerp(tables.halfWidth, 700);
  assert.ok(Math.abs(course.surface(700, -hw - 0.3) - course.surface(700, -hw) - 0.3 * fallAt(700)) < 1e-3);
  assert.ok(Math.abs(course.surface(700, hw) - course.surface(700, hw + 0.3) - 0.3 * fallAt(700)) < 1e-3);
});

test('trail course: the cross-section has no break across the trail or along it', () => {
  for (let s = sMin + 0.3; s < sMax; s += 2.3) {
    let last = course.surface(s, -4);
    for (let d = -3.99; d <= 4; d += 0.01) {
      const y = course.surface(s, d);
      assert.ok(Math.abs(y - last) < 0.03, `across the trail at ${s} m, ${d} m: ${y - last}`);
      last = y;
    }
  }
  // the smallest face on the course is the 50 mm step off the slab
  for (const d of [-2.5, -1.2, -0.5, 0, 0.5, 1.2, 2.5]) {
    let last = course.surface(sMin, d);
    for (let s = sMin + 0.05; s < sMax; s += 0.05) {
      const y = course.surface(s, d);
      if (!nearStep(s, 0.06)) assert.ok(Math.abs(y - last) < 0.03, `along the trail at ${s} m, ${d} m: ${y - last}`);
      last = y;
    }
  }
});

// --------------------------------------------------------------- hillside

test('trail course: the ground is the cross-section near the trail and the hillside beyond it', () => {
  const w = [0, 0, 0];
  const c = [0, 0];
  for (let s = sMin + 0.2; s < sMax; s += 0.73) {
    // the brook channel is cut through everything, and at a step a hair of s decides the side
    if (nearStep(s, 0.3)) continue;
    for (const d of [-0.6, -0.31, 0, 0.17, 0.6]) {
      course.toWorld(s, d, w);
      if (Math.abs(w[0] - brookX) < BROOK.width / 2 + 0.01) continue;
      assert.ok(Math.abs(course.groundY(w[0], w[2]) - w[1]) < 1e-9, `ground at ${s}, ${d}`);
    }
  }
  // far out: the grade line at that X, falling 20 percent toward +Z, with at most the noise on it
  const rough = HILL.noise[0][0] + HILL.noise[1][0];
  for (let s = -30; s < 790; s += 1.3) {
    if (s > 500 && s < 550) continue;
    course.position(s, c);
    if (Math.abs(c[0] - brookX) < BROOK.width / 2 + 0.01) continue;
    const line = course.gradeLine(s) - (s > 525 ? 0.35 : 0);
    for (const dz of [-70, -31, -12, 12, 25, 64]) {
      const y = course.groundY(c[0], c[1] + dz);
      assert.ok(Math.abs(y - (line - HILL_FALL * dz)) <= rough + 1e-9, `hillside at ${s} m, ${dz} m across: ${y - (line - HILL_FALL * dz)}`);
    }
    const fall = (course.groundY(c[0], c[1] + 20) - course.groundY(c[0], c[1] + 220)) / 200;
    assert.ok(Math.abs(fall - HILL_FALL) < 0.006, `the hillside falls ${fall} at ${s} m`);
  }
  for (let x = -60; x <= 790; x += 6.1) {
    for (let z = -90; z <= 90; z += 2.9) assert.ok(Number.isFinite(course.groundY(x, z)), `ground at ${x}, ${z}`);
  }
});

test('trail course: the hillside meets the trail without a break', () => {
  // the two step faces are the only breaks, so the columns keep clear of them
  const from = course.position(500)[0];
  const to = course.position(548)[0];
  let worst = 0;
  for (let x = -38.3; x < 770; x += 9.7) {
    if (x > from && x < to) continue;
    let last = course.groundY(x, -30);
    for (let z = -29.98; z <= 30; z += 0.02) {
      const y = course.groundY(x, z);
      worst = Math.max(worst, Math.abs(y - last));
      last = y;
    }
  }
  for (const z of [-11.3, -2.1, 0.4, 3.7, 14.9]) {
    let last = course.groundY(-38, z);
    for (let x = -37.98; x < from; x += 0.02) {
      const y = course.groundY(x, z);
      worst = Math.max(worst, Math.abs(y - last));
      last = y;
    }
  }
  assert.ok(worst < 0.08, `largest change over 20 mm: ${worst} m`);
});

test('trail course: the brook channel is 1.0 m deep and 3 m wide where it crosses the trail', () => {
  const [x, z] = course.position(BROOK.s);
  assert.equal(x, brookX);
  assert.ok(Math.abs(course.groundY(x, z) - (course.macro(BROOK.s) - BROOK.depth)) < 1e-9, 'the bed under the middle of the bridge');
  assert.ok(Math.abs(course.surface(BROOK.s, 0) - course.gradeLine(BROOK.s) - 0.1) < 1e-12, 'the deck itself is not cut');
  for (const dz of [-25, -9, 8, 30]) {
    const bed = course.groundY(x, z + dz);
    const banks = 0.5 * (course.groundY(x - BROOK.width / 2 - 0.05, z + dz) + course.groundY(x + BROOK.width / 2 + 0.05, z + dz));
    assert.ok(Math.abs(banks - bed - BROOK.depth) < 0.25, `the channel is ${banks - bed} m deep ${dz} m from the trail`);
    assert.ok(Math.abs(course.groundY(x - BROOK.bed / 2, z + dz) - course.groundY(x + BROOK.bed / 2, z + dz)) < 0.1, 'a level bed');
  }
});

// ------------------------------------------------------- zones and canopy

test('trail course: zones blend over 15 m around each place boundary', () => {
  const zone = {};
  assert.equal(course.places.length, 8);
  for (const id in ZONES) {
    const z = course.zones[id];
    assert.equal(z.id, id);
    // the fog density gives the authored transmittance at the authored distance
    assert.ok(Math.abs(Math.exp(-((z.fogDensity * z.fog[1]) ** 2)) - z.fog[0]) < 1e-12, `fog of ${id}`);
  }
  for (const p of course.places) {
    const mid = (p.s0 + p.s1) / 2;
    assert.equal(course.zoneAt(mid, zone), zone);
    assert.deepEqual([zone.a, zone.b, zone.t], [p.zone, p.zone, 0], `the middle of ${p.id}`);
    for (const key of ['openness', 'fogDensity', 'exposure']) assert.equal(zone[key], course.zones[p.zone][key]);
  }
  for (let k = 0; k + 1 < course.places.length; k++) {
    const [a, b] = [course.zones[course.places[k].zone], course.zones[course.places[k + 1].zone]];
    const edge = course.places[k].s1;
    course.zoneAt(edge, zone);
    assert.deepEqual([zone.a, zone.b, zone.t], [a.id, b.id, 0.5]);
    assert.ok(Math.abs(zone.openness - 0.5 * (a.openness + b.openness)) < 1e-12);
    assert.ok(Math.abs(course.zoneAt(edge - ZONE_BLEND / 2 + 0.01, zone).openness - a.openness) < 1e-3);
    assert.ok(Math.abs(course.zoneAt(edge + ZONE_BLEND / 2 - 0.01, zone).openness - b.openness) < 1e-3);
  }
  let last = course.zoneAt(sMin, zone).openness;
  for (let s = sMin; s <= sMax; s += 0.1) {
    const open = course.zoneAt(s, zone).openness;
    assert.ok(open >= 0 && open <= 1 && Math.abs(open - last) < 0.01, `openness at ${s} m`);
    last = open;
  }
});

test('trail course: canopy density is the cover of the zone, less the corridor, the openings, the camera lanes and the camera spots', () => {
  const w = [0, 0, 0];
  const at = (s, d) => {
    course.toWorld(s, d, w);
    return course.density(w[0], w[2]);
  };
  // zones and openings have edges straight across the hillside, so these go by the distance along Z from the trail
  const across = (s, dz) => {
    const [x, z] = course.position(s);
    return course.density(x, z + dz);
  };
  for (let s = sMin + 0.5; s < sMax; s += 1.9) {
    for (const d of [-0.85, -0.4, 0, 0.4, 0.85]) assert.equal(at(s, d), 0, `the corridor at ${s}, ${d}`);
    for (const d of [-30, -9, -3, 3, 9, 30]) assert.ok(at(s, d) >= 0 && at(s, d) <= 1);
  }
  // deep in the woods the density is the cover of the zone
  assert.equal(across(150, -20), ZONES.hardwood.cover);
  assert.equal(across(150, 20), ZONES.hardwood.cover);
  assert.equal(across(50, -15), ZONES.sugarbush.cover);
  assert.equal(across(440, -15), ZONES.hemlock.cover);
  assert.equal(across(600, 12), ZONES.hardwood.cover);
  assert.equal(at(100, 1.0), ZONES.sugarbush.cover, 'trees stand right at the edge of the corridor');
  // the vista: nothing on the downhill side of the ledge, the wood as it was on the uphill side
  for (const s of [492, 520, 544]) {
    for (const dz of [2, 6, 25, 80]) assert.equal(across(s, dz), 0, `the vista at ${s} m, ${dz} m down the hill`);
    assert.equal(across(s, -12), ZONES.ledge.cover);
  }
  assert.ok(across(486, 25) > 0.5 && across(549, 25) > 0.5, 'the wood closes again on both sides of the vista');
  // the field has no trees, and the birch stand is thinned over the berms
  for (const dz of [-40, -5, 5, 40]) assert.equal(across(700, dz), 0);
  assert.ok(Math.abs(across(245, 10) - 0.7 * ZONES.birch.cover) < 1e-12 && Math.abs(across(245, -10) - 0.7 * ZONES.birch.cover) < 1e-12);
  assert.equal(across(245, -40), ZONES.birch.cover);
  // the two camera lanes, each to one side only
  for (const lane of MASKS.lanes) {
    const mid = (lane.s0 + lane.s1) / 2;
    assert.equal(at(mid, lane.side * 3), 0);
    assert.equal(at(mid, lane.side * (lane.reach - 0.2)), 0);
    assert.ok(at(mid, -lane.side * 3) > 0.5 && at(mid, lane.side * (lane.reach + 1.5)) > 0.5);
  }
  // nothing stands on a camera
  for (const cam of CAMERAS) {
    assert.equal(at(cam.s, cam.d), 0, `camera ${cam.id}`);
    assert.equal(at(cam.s, cam.d + Math.sign(cam.d) * (MASKS.cameraClear - 0.05)), 0, `around camera ${cam.id}`);
  }
});

test('trail course: the tread is named along the run', () => {
  const kinds = [
    [-5, 'loam'], [3, 'leaves'], [50, 'leaves'], [85, 'loam'], [140, 'loam'], [193, 'loam'], [205, 'loam'], [231, 'loam'], [325, 'loam'], [345, 'leaves'],
    [431.6, 'leaves'], [433, 'plank'], [437.9, 'plank'], [438.3, 'leaves'], [507, 'rock'], [520, 'leaves'], [541, 'rock'], [605, 'loam'], [650, 'leaves'],
    [661, 'grass'], [700, 'grass'], [719, 'grass'],
  ];
  for (const [s, kind] of kinds) assert.equal(course.surfaceKind(s), kind, `at ${s} m`);
  for (let s = sMin; s <= sMax; s += 0.5) assert.ok(['leaves', 'loam', 'rock', 'plank', 'grass'].includes(course.surfaceKind(s)));
});

// --------------------------------------------------------- speed schedule

test('trail course: the speed schedule keeps to the bends, the caps, the stop and the brakes', () => {
  const lateral = G * Math.tan(LEAN_TARGET * DEG);
  for (let i = 0; i < n; i++) {
    const v = tables.limit[i];
    const s = station(i);
    assert.ok(v >= 0 && v <= 99);
    if (Math.abs(tables.kappa[i]) > 1e-4) assert.ok(v * v * Math.abs(tables.kappa[i]) <= lateral + 1e-9, `lean at ${s} m`);
    for (const [a, b, cap] of CAPS) if (s >= a && s <= b) assert.ok(v <= cap, `cap at ${s} m`);
    if (s >= course.finish) assert.equal(v, 0);
    // slowing from one sample to the next never needs more than DECEL
    if (i + 1 < n) assert.ok(v * v <= tables.limit[i + 1] ** 2 + 2 * DECEL * ds + 1e-9, `braking at ${s} m`);
  }
  assert.ok(course.speedLimit(0) > 9, 'nothing limits the first metres');
  let slowest = 99;
  for (let s = 251; s <= 262; s += 0.05) slowest = Math.min(slowest, course.speedLimit(s));
  assert.ok(Math.abs(slowest - 6.42) < 0.05, `the third berm is ridden at ${slowest} m/s`);
  assert.ok(Math.abs(course.speedLimit(500) - 6) < 1e-12 && Math.abs(course.speedLimit(535) - 6.5) < 1e-12 && Math.abs(course.speedLimit(350) - 7.5) < 1e-12);
  assert.ok(Math.abs(course.speedLimit(course.finish - 1) - Math.sqrt(2 * DECEL)) < 1e-6, 'one metre before the stop');
});

// ------------------------------------------------------------ determinism

test('trail course: the same seed gives identical arrays, and the seed moves nothing but the bumps', () => {
  const again = createCourse({ seed: 7 });
  const other = createCourse({ seed: 8 });
  for (const name in tables) {
    assert.deepStrictEqual(again.tables[name], tables[name], `tables.${name}`);
    assert.deepStrictEqual(other.tables[name], tables[name], `tables.${name} with another seed`);
  }
  assert.deepStrictEqual(again.bumps, course.bumps);
  assert.deepStrictEqual(again.steps, course.steps);
  assert.deepStrictEqual(again.features, course.features);
  assert.deepStrictEqual(again.stations, course.stations);
  assert.deepStrictEqual(again.places, course.places);
  assert.deepStrictEqual(again.zones, course.zones);
  assert.deepStrictEqual(again.profilePoints(), points);
  assert.equal(course.profilePoints().length, points.length);
  assert.deepStrictEqual(other.stations, course.stations);
  assert.deepStrictEqual(other.features, course.features);
  assert.equal(other.bumps.length, course.bumps.length);
  assert.notDeepStrictEqual(other.bumps, course.bumps);
  assert.notDeepStrictEqual(other.profilePoints(), points);
  for (const [x, z] of [[100, 3], [250.5, -14], [436, 0.2], [600, 31]]) {
    assert.equal(again.groundY(x, z), course.groundY(x, z));
    assert.equal(other.groundY(x, z), course.groundY(x, z), 'the hillside does not depend on the seed');
    assert.equal(again.density(x, z), course.density(x, z));
  }
});

test('trail course: seed 7 is the course of the plan', () => {
  // the draws are taken in the order of the feature list: centre, half width, height, skew
  const rnd = lcg(7);
  const at = 9 + (2.5 * (0.2 + 0.6 * rnd())) / 5;
  const hw = 0.03 + 0.03 * rnd();
  const h = 0.02 + 0.019 * rnd();
  const skew = -0.55 + 1.1 * rnd();
  assert.deepEqual(Array.from(course.bumps.subarray(0, 5)), [at, hw, h, skew, BUMP_KINDS.indexOf('root')]);
  assert.equal(course.seed, 7);
  assert.equal(points.length / 2, 7728);
  let sum = 0;
  for (let j = 0; j < course.bumps.length; j += 5) sum += course.bumps[j + 2];
  assert.ok(Math.abs(sum - FINGERPRINT) < 1e-12, `the bump heights add up to ${sum} m`);
});

// ----------------------------------------------------------------- timing

test('trail course: the course builds in under 30 ms and its polyline in under 100 ms', (t) => {
  // the median of several calls: half of them have to keep the budget, and one held up on a busy machine does not count
  const builds = [];
  const polylines = [];
  for (let k = 0; k < 9; k++) {
    const a = performance.now();
    const c = createCourse();
    const b = performance.now();
    c.profilePoints();
    builds.push(b - a);
    polylines.push(performance.now() - b);
  }
  const median = (list) => list.sort((p, q) => p - q)[(list.length - 1) / 2];
  const build = median(builds);
  const polyline = median(polylines);
  t.diagnostic(`createCourse: first call ${firstBuild.toFixed(1)} ms, median ${build.toFixed(1)} ms; profilePoints: first call ${firstPoints.toFixed(1)} ms, median ${polyline.toFixed(1)} ms`);
  assert.ok(build < 30, `createCourse takes ${build} ms`);
  assert.ok(polyline < 100, `profilePoints takes ${polyline} ms`);
  // the first calls run before anything is compiled, perhaps beside other work, so they get ten times the budget
  assert.ok(firstBuild < 300, `the first createCourse took ${firstBuild} ms`);
  assert.ok(firstPoints < 1000, `the first profilePoints took ${firstPoints} ms`);
});

// ------------------------------------------------------------------- slow

test('trail course, slow: 60 seeds keep the feature rules, the stations and the inverse mapping', { skip: SLOW }, () => {
  const w = [0, 0, 0];
  const sd = [0, 0];
  for (let seed = 13; seed <= 72; seed++) {
    const c = createCourse({ seed });
    assert.deepStrictEqual(c.stations, course.stations);
    assert.deepStrictEqual(c.tables.smooth, tables.smooth);
    assert.equal(bumpCount(c), 60);
    for (let j = 0; j < bumpCount(c); j++) {
      const [at, hw, h] = c.bumps.subarray(j * 5, j * 5 + 3);
      assert.ok(h > 0 && h <= 0.08 && hw >= 0.03 && hw <= 0.2);
      if (kindOf(c, j) === 'root' || kindOf(c, j) === 'rock') assert.ok(c.grade(at) >= 0.08 - 1e-12);
      assert.ok(c.profile(at) - c.macro(at) >= h - 1e-12);
    }
    const rnd = lcg(seed);
    for (let k = 0; k < 20000; k++) {
      const s = sMin + (sMax - sMin) * rnd();
      const bump = bumpAt(c, s);
      if (bump === 0) assert.equal(c.profile(s), c.macro(s));
      else assert.ok(Math.abs(c.profile(s) - c.macro(s) - bump) < 1e-12);
      const d = 16 * (rnd() - 0.5);
      c.toWorld(s, d, w);
      c.fromWorld(w[0], w[2], sd);
      assert.ok(Math.abs(sd[0] - s) < 1e-6 && Math.abs(sd[1] - d) < 1e-6, `seed ${seed}: fromWorld(toWorld(${s}, ${d})) gives ${sd}`);
    }
  }
});

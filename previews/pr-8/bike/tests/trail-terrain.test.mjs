// The physics polyline of the trail: how closely it follows the course profile, its step faces, the agreement of
// the contact queries with height(), and that the studio ground gives the same run after a visit to the trail.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { createSceneTerrain } from '../src/app/scene-terrain.js';
import { createCourse } from '../src/trail/course.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { GRADES, POLYLINE, PROFILE_END } from '../src/trail/course-data.js';
import { lcg } from '../src/trail/rng.js';
import { FRAME_DT, stateNumbers } from './helpers.mjs';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';

const course = createCourse();
const points = course.profilePoints();
const count = points.length / 2;
const terrain = createProfileTerrain({ points, features: course.features });
const { sMin, sMax } = course;
const onFace = (s, by = 1e-9) => course.steps.some((st) => Math.abs(s - st.s) < by);
// index of the lip of the face at s: the first of two points with that s
const lipOf = (s) => {
  for (let i = 0; i + 1 < count; i++) if (points[i * 2] === s && points[i * 2 + 2] === s) return i;
  return -1;
};

// largest height difference between the polyline and the profile, sampled every `step` metres
function worstError(c, ground, step) {
  let worst = 0;
  const samples = Math.round((c.sMax - c.sMin) / step);
  for (let k = 0; k <= samples; k++) {
    const s = c.sMin + k * step;
    // at a face the last bit of s decides the side; the faces have their own test
    if (c.steps.some((st) => Math.abs(s - st.s) < 1e-9)) continue;
    worst = Math.max(worst, Math.abs(ground.height(s) - c.profile(s)));
  }
  return worst;
}

// the highest point of the polyline over [a, b], exactly: its ends or a corner between them
function highest(a, b) {
  let top = Math.max(terrain.height(a), terrain.height(b));
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid * 2] < a) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < count && points[i * 2] <= b; i++) top = Math.max(top, points[i * 2 + 1]);
  return top;
}

// --------------------------------------------------------------- polyline

test('trail terrain: the polyline is within 1 mm of profile(s)', (t) => {
  const worst = worstError(course, terrain, 0.00125);
  t.diagnostic(`seed 7: ${count} points, worst height error ${(worst * 1000).toFixed(4)} mm`);
  assert.ok(worst < 1e-3, `worst error ${worst * 1000} mm`);
  for (const seed of [1, 12]) {
    const c = createCourse({ seed });
    const e = worstError(c, createProfileTerrain({ points: c.profilePoints() }), 0.0025);
    assert.ok(e < 1e-3, `seed ${seed}: worst error ${e * 1000} mm`);
  }
  // every point is on the profile, the lip of a face on the ground before it
  for (let i = 0; i < count; i++) {
    const s = points[i * 2];
    if (i + 1 < count && points[i * 2 + 2] === s) continue;
    assert.equal(points[i * 2 + 1], course.profile(Math.min(s, PROFILE_END)), `the point at ${s} m`);
  }
});

test('trail terrain: the polyline spans the tables with the spacing of the plan', () => {
  assert.ok(points instanceof Float64Array);
  assert.equal(points[0], sMin);
  assert.equal(points[points.length - 2], sMax);
  assert.ok(count > 6000 && count < 9000, `${count} points`);
  const near = (s, list, by) => list.some(([a, b]) => s > a - by && s < b + by);
  const bumps = [];
  for (let j = 0; j < course.bumps.length; j += 5) bumps.push([course.bumps[j] - course.bumps[j + 1], course.bumps[j] + course.bumps[j + 1]]);
  const faces = course.steps.map((st) => [st.s, st.s]);
  const shaped = [[82, 89], [134, 149], [431.4, 438.6], [600, 615]];
  const changes = GRADES.flatMap(([a, b]) => [[a, a], [b, b]]).filter(([a]) => a > sMin && a < PROFILE_END);
  let vertical = 0;
  for (let i = 1; i < count; i++) {
    const gap = points[i * 2] - points[i * 2 - 2];
    const mid = 0.5 * (points[i * 2] + points[i * 2 - 2]);
    assert.ok(gap >= 0, `s falls at point ${i}`);
    if (gap === 0) {
      vertical++;
      continue;
    }
    if (mid > PROFILE_END) {
      assert.equal(points[i * 2 + 1], points[i * 2 - 1], 'level beyond the end of the profile');
      continue;
    }
    assert.ok(gap > POLYLINE.fine - 1e-9 && gap < POLYLINE.coarse + 1e-9, `a gap of ${gap} m at ${mid} m`);
    if (near(mid, bumps, POLYLINE.bump) || near(mid, faces, POLYLINE.step)) assert.ok(gap < POLYLINE.fine + 1e-9, `${gap} m on a bump or at a face, ${mid} m`);
    else if (near(mid, shaped, 0) || near(mid, changes, POLYLINE.grade)) assert.ok(gap < 0.05 + 1e-9, `${gap} m on shaped ground at ${mid} m`);
  }
  assert.equal(vertical, course.steps.length, 'one vertical face per step');
});

test('trail terrain: step faces are exact', () => {
  const out = [0, 0, 0, 0];
  for (const st of course.steps) {
    const i = lipOf(st.s);
    assert.ok(i > 0, `a face at ${st.s} m`);
    const lip = points[i * 2 + 1];
    const foot = points[i * 2 + 3];
    assert.ok(Math.abs(lip - foot - st.h) < 1e-12, `the face at ${st.s} m is ${lip - foot} m high`);
    assert.equal(foot, course.profile(st.s));
    assert.equal(terrain.height(st.s), foot, 'at the face itself the height is that of its foot');
    assert.ok(Math.abs(terrain.height(st.s - 1e-7) - lip) < 1e-6 && Math.abs(terrain.height(st.s + 1e-7) - foot) < 1e-6);
    // 10 mm in front of the face, half way up it: the face is the nearest ground and it is vertical
    const y = foot + st.h / 2;
    assert.ok(Math.abs(terrain.sdf(st.s + 0.01, y, 0.1, out) - 0.01) < 1e-12);
    assert.ok(Math.abs(out[0] - 1) < 1e-12 && Math.abs(out[1]) < 1e-12 && Math.abs(out[2] - st.s) < 1e-12 && Math.abs(out[3] - y) < 1e-12, `${out}`);
    // the same distance behind it is inside the ground
    assert.ok(Math.abs(terrain.sdf(st.s - 0.01, y, 0.1, out) + 0.01) < 1e-12);
    assert.ok(Math.abs(out[0] - 1) < 1e-12 && Math.abs(out[2] - st.s) < 1e-12);
    // off the edge of the lip the nearest point is the corner
    const d = terrain.sdf(st.s + 0.003, lip + 0.004, 0.1, out);
    assert.ok(Math.abs(d - 0.005) < 1e-12 && Math.abs(out[2] - st.s) < 1e-12 && Math.abs(out[3] - lip) < 1e-12, `corner: ${d}, ${out}`);
  }
});

// ---------------------------------------------------------------- queries

test('trail terrain: the signed distance agrees with height()', () => {
  const rnd = lcg(17);
  const out = [0, 0, 0, 0];
  for (let k = 0; k < 30000; k++) {
    const x = sMin - 5 + (sMax - sMin + 10) * rnd();
    const rq = k % 3 === 0 ? 0.03 : 0.1;
    const e = 0.9 * rq * (2 * rnd() - 1);
    const y = terrain.height(x) + e;
    const d = terrain.sdf(x, y, rq, out);
    // the ground straight below or above is a point of the surface, so nothing is further than that
    assert.ok(Math.abs(d) <= Math.abs(e) + 1e-12, `at ${x}: ${d} against ${e} from the surface`);
    if (Math.abs(e) > 1e-9) assert.equal(Math.sign(d), Math.sign(e), `side at ${x}, ${e}`);
    const [nx, ny, qx, qy] = out;
    assert.ok(Math.abs(Math.hypot(nx, ny) - 1) < 1e-12);
    assert.ok(Math.abs(Math.hypot(x - qx, y - qy) - Math.abs(d)) < 1e-12, 'the distance is to the closest point');
    if (Math.abs(d) > 1e-6) assert.ok(Math.abs(x - qx - d * nx) < 1e-9 && Math.abs(y - qy - d * ny) < 1e-9, 'the normal points from the closest point');
    // the closest point is on the ground: on the profile, or on a face between its foot and its lip
    const face = course.steps.find((st) => Math.abs(qx - st.s) < 1e-9);
    if (face) assert.ok(qy > course.profile(face.s) - 1e-9 && qy < course.profile(face.s) + face.h + 1e-9);
    else assert.ok(Math.abs(qy - terrain.height(qx)) < 1e-9, `closest point at ${qx}`);
  }
  // on a plain 9 percent grade the distance is the height above the ground times the cosine of the slope
  const cos = 1 / Math.hypot(1, 0.09);
  for (let s = 20; s < 50; s += 0.37) {
    for (const e of [-0.06, 0.02, 0.08]) {
      assert.ok(Math.abs(terrain.sdf(s, terrain.height(s) + e, 0.1, out) - e * cos) < 1e-9);
      assert.ok(Math.abs(out[0] - 0.09 * cos) < 1e-9 && Math.abs(out[1] - cos) < 1e-9);
    }
  }
  // well above the ground the answer only has to say so
  for (let s = sMin; s < sMax; s += 3.1) assert.ok(terrain.sdf(s, terrain.height(s) + 0.5, 0.1) > 0.1);
});

test('trail terrain: ceiling and flatOver agree with height()', () => {
  const rnd = lcg(23);
  const io = terrain.io;
  for (let k = 0; k < 4000; k++) {
    const a = sMin - 20 + (sMax - sMin + 40) * rnd();
    const b = a + 3 * rnd();
    const top = terrain.ceiling(a, b);
    // never under the highest ground of the span, and no higher than the ground within a cell, a margin and a chord of it
    assert.ok(top >= highest(a, b), `ceiling over ${a} to ${b}`);
    assert.ok(top <= highest(a - 0.61, b + 0.61), `ceiling over ${a} to ${b} is ${top}`);
    io[0] = a;
    io[1] = b;
    terrain.ceilingIO();
    assert.equal(io[3], top);
    io[0] = a;
    io[1] = b;
    terrain.flatOverIO();
    const level = io[3];
    if (level === level) {
      assert.equal(highest(a, b), level);
      for (let x = a; x <= b; x += 0.01) assert.equal(terrain.height(x), level, `flat over ${a} to ${b}, at ${x}`);
    }
  }
  const flat = (a, b) => {
    io[0] = a;
    io[1] = b;
    terrain.flatOverIO();
    return io[3];
  };
  assert.equal(flat(-30, -10), terrain.height(-20), 'the pad before the start is level');
  assert.equal(flat(765, 795), terrain.height(780), 'so is the overshoot');
  assert.ok(Number.isNaN(flat(100, 101)) && Number.isNaN(flat(509.5, 510.5)) && Number.isNaN(flat(-3, 3)));
});

test('trail terrain: the ground carries on level beyond either end', () => {
  const out = [0, 0, 0, 0];
  const first = points[1];
  const last = points[points.length - 1];
  for (const x of [sMin - 0.3, sMin - 7, -1e4]) {
    assert.equal(terrain.height(x), first);
    assert.ok(Math.abs(terrain.sdf(x, first + 0.03, 0.1, out) - 0.03) < 1e-12);
    assert.deepEqual(out, [0, 1, x, first]);
    assert.equal(terrain.ceiling(x - 2, x), first);
  }
  for (const x of [sMax + 0.3, sMax + 7, 1e6]) {
    assert.equal(terrain.height(x), last);
    assert.ok(Math.abs(terrain.sdf(x, last - 0.02, 0.1, out) + 0.02) < 1e-12);
    assert.deepEqual(out, [0, 1, x, last]);
    assert.equal(terrain.ceiling(x, x + 2), last);
  }
  // a polyline that ends on a slope: level from its last point, not a continuation of the slope
  const ramp = createProfileTerrain({ points: [0, 0, 10, -1] });
  assert.equal(ramp.height(-5), 0);
  assert.equal(ramp.height(15), -1);
  assert.ok(Math.abs(ramp.height(4) + 0.4) < 1e-12);
  for (const x of [10.2, 10.9, 11.5, 40]) {
    assert.ok(Math.abs(ramp.sdf(x, -0.95, 0.1, out) - 0.05) < 1e-12, `beyond the far end at ${x}`);
    assert.ok(Math.abs(out[0]) < 1e-12 && Math.abs(out[1] - 1) < 1e-12 && Math.abs(out[2] - x) < 1e-12 && Math.abs(out[3] + 1) < 1e-12);
  }
  for (const x of [-0.2, -0.9, -1.5, -40]) assert.ok(Math.abs(ramp.sdf(x, 0.05, 0.1, out) - 0.05) < 1e-12, `before the start at ${x}`);
  assert.equal(ramp.ceiling(-9, -8), 0);
  assert.equal(ramp.ceiling(30, 31), -1);
});

test('trail terrain: normal, sample and profile agree with height()', () => {
  const n = [0, 0, 0];
  for (let i = 0; i + 1 < count; i += 7) {
    const dx = points[i * 2 + 2] - points[i * 2];
    const dy = points[i * 2 + 3] - points[i * 2 + 1];
    if (dx === 0) continue;
    const x = points[i * 2] + 0.5 * dx;
    assert.equal(terrain.normal(x, 0, n), n);
    const len = Math.hypot(dx, dy);
    assert.ok(Math.abs(n[0] + dy / len) < 1e-9 && Math.abs(n[1] - dx / len) < 1e-9 && n[2] === 0, `normal at ${x}`);
    assert.equal(terrain.height(x, 3), terrain.height(x, -2));
    assert.ok(Math.abs(terrain.height(x) - (points[i * 2 + 1] + 0.5 * dy)) < 1e-12);
  }
  assert.deepEqual(terrain.normal(-20, 0), [0, 1, 0]);

  const heights = terrain.sample(300, 340, 801);
  assert.ok(heights instanceof Float32Array && heights.length === 801);
  for (let k = 0; k <= 800; k++) assert.equal(heights[k], Math.fround(terrain.height(300 + k * 0.05)));
  assert.deepEqual(terrain.sample(12.3, 99, 1), Float32Array.of(terrain.height(12.3)));

  // every corner between the two ends, a face as two points with the same x
  const cut = terrain.profile(539.03, 541.02);
  assert.ok(cut instanceof Float32Array);
  const inside = [];
  for (let i = 0; i < count; i++) if (points[i * 2] > 539.03 && points[i * 2] < 541.02) inside.push(points[i * 2], points[i * 2 + 1]);
  assert.deepEqual(cut, Float32Array.from([539.03, terrain.height(539.03), ...inside, 541.02, terrain.height(541.02)]));
  let faces = 0;
  for (let k = 2; k < cut.length; k += 2) {
    assert.ok(cut[k] >= cut[k - 2]);
    if (cut[k] === cut[k - 2]) {
      faces++;
      assert.ok(Math.abs(cut[k - 1] - cut[k + 1] - 0.3) < 1e-5);
    }
  }
  assert.equal(faces, 1);
  const whole = terrain.profile(sMin - 5, sMax + 5);
  assert.equal(whole.length, points.length + 4);

  assert.equal(terrain.period, 1e9);
  assert.equal(terrain.features, course.features);
});

test('trail terrain: a query allocates nothing', () => {
  const io = terrain.io;
  const rnd = lcg(29);
  const size = 4096;
  const xs = new Float64Array(size);
  const ys = new Float64Array(size);
  for (let k = 0; k < size; k++) {
    // most of them on the features, where the search has work to do
    xs[k] = k % 4 === 0 ? sMin - 5 + (sMax - sMin + 10) * rnd() : 300 + 80 * rnd();
    ys[k] = terrain.height(xs[k]) + 0.09 * (2 * rnd() - 1);
  }
  // the sum goes into an array, because a local that holds a fraction can itself be boxed on every pass of a loop
  const sum = new Float64Array(1);
  const rounds = {
    sdfIO() {
      for (let k = 0; k < size; k++) {
        io[0] = xs[k];
        io[1] = ys[k];
        io[2] = 0.1;
        terrain.sdfIO();
        sum[0] += io[3] + io[4] + io[5] + io[6] + io[7];
      }
    },
    ceilingIO() {
      for (let k = 0; k < size; k++) {
        io[0] = xs[k] - 0.6;
        io[1] = xs[k] + 0.6;
        terrain.ceilingIO();
        sum[0] += io[3];
      }
    },
    flatOverIO() {
      for (let k = 0; k < size; k++) {
        io[0] = xs[k] - 0.1;
        io[1] = xs[k] + 0.3;
        terrain.flatOverIO();
        if (io[3] === io[3]) sum[0] += io[3];
      }
    },
  };
  for (const name in rounds) {
    const round = rounds[name];
    for (let i = 0; i < 60; i++) round();
    const calls = size * 8;
    let least = Infinity;
    for (let run = 0; run < 9; run++) {
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 8; i++) round();
      const grown = process.memoryUsage().heapUsed - before;
      // a collection in the middle of a run makes it negative; such a run says nothing
      if (grown >= 0 && grown < least) least = grown;
    }
    // one boxed number per query would be 16 bytes; reading the heap size itself costs a few hundred bytes per run
    assert.ok(least / calls < 1, `${name}: ${(least / calls).toFixed(3)} bytes per query`);
  }
  assert.ok(Number.isFinite(sum[0]));
});

test('trail terrain: the constructor refuses points it cannot use and drops a repeated point', () => {
  assert.throws(() => createProfileTerrain({ points: [0, 0] }), /two/);
  assert.throws(() => createProfileTerrain({ points: [] }), /two/);
  assert.throws(() => createProfileTerrain({ points: [0, 0, 1, 0, 2] }), /pairs/);
  assert.throws(() => createProfileTerrain({ points: [0, 0, 1, NaN] }), /finite/);
  assert.throws(() => createProfileTerrain({ points: [0, 0, Infinity, 0] }), /finite/);
  assert.throws(() => createProfileTerrain({ points: [0, 0, 5, 0, 4, 0] }), /decreases/);
  assert.throws(() => createProfileTerrain({ points: [0, 0, 5, 0], io: new Float64Array(4) }), /io/);

  const out = [0, 0, 0, 0];
  // a point given twice, and a face in two parts
  const odd = createProfileTerrain({ points: [0, 0, 5, 0, 5, 0, 8, -0.3, 8, -0.3, 8, -0.4, 8, -0.6, 12, -0.6] });
  for (let x = -2; x <= 14; x += 0.01) {
    const h = odd.height(x);
    assert.ok(Number.isFinite(h) && h <= 0 && h >= -0.6);
    const d = odd.sdf(x, h + 0.02, 0.1, out);
    assert.ok(d > 0 && d <= 0.02 + 1e-12 && out.every(Number.isFinite), `at ${x}: ${d}, ${out}`);
  }
  assert.equal(odd.height(8), -0.6);
  assert.ok(Math.abs(odd.sdf(8.01, -0.45, 0.1, out) - 0.01) < 1e-12 && Math.abs(out[0] - 1) < 1e-12);
  assert.ok(Math.abs(odd.height(6.5) + 0.15) < 1e-12);
});

// --------------------------------------------------------- one sim, two grounds

// A fixed studio ride: pedal over the rollers, coast, brake. Every number of the public state, every tenth frame.
function studioRide(sim, mode) {
  const c = sim.controls;
  c.riderMass = mode === 'stand' ? 0 : 80;
  c.brakeFront = 0;
  c.brakeRear = 0;
  c.crankTorque = 0;
  sim.reset({ mode, x: 5 });
  sim.settle(1.2);
  const trace = [];
  for (let i = 0; i < 300; i++) {
    c.crankTorque = i < 150 ? 60 : 0;
    c.brakeRear = i >= 240 ? 0.4 : 0;
    sim.step(FRAME_DT);
    if (i % 10 === 9) trace.push(sim.faults, ...stateNumbers(sim));
  }
  return trace;
}

// Rolls down the trail from x with the brakes off. Returns how far the bike got.
function trailRun(sim, x, frames) {
  const c = sim.controls;
  c.riderMass = 80;
  c.crankTorque = 0;
  c.brakeFront = 0.4;
  c.brakeRear = 0.6;
  sim.reset({ mode: 'upright', x });
  sim.settle(1.2);
  c.brakeFront = 0;
  c.brakeRear = 0;
  for (let i = 0; i < frames; i++) sim.step(FRAME_DT);
  assert.ok(stateNumbers(sim).every(Number.isFinite));
  return 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
}

test('trail terrain: a studio run through the forwarding terrain is bit-identical before and after a trail run', () => {
  const studio = createTerrain();
  const ground = createSceneTerrain(studio);
  const trail = createProfileTerrain({ points, features: course.features, io: studio.io });
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  const plain = createBikeSim({ mode: 'upright', terrain: createTerrain() });

  for (const mode of ['upright', 'stand']) {
    const before = studioRide(sim, mode);
    assert.ok(before.every(Number.isFinite));
    assert.deepStrictEqual(before, studioRide(plain, mode), `${mode}: the forwarding terrain changes nothing`);

    ground.use(trail);
    assert.equal(ground.current, trail);
    const faults = sim.faults;
    // off the ledge, then through the root web and into the rock garden
    const s1 = trailRun(sim, 532, 300);
    assert.ok(s1 > 542 && s1 < 560, `the bike went off the ledge and on to ${s1} m`);
    assert.ok(Math.abs(sim.base.p[1] - course.profile(s1)) < 1.5, 'and is on the ground there');
    const s2 = trailRun(sim, 300, 420);
    assert.ok(s2 > 322 && s2 < 345, `the bike rode into the rocks, to ${s2} m`);
    assert.equal(sim.faults, faults);

    ground.use(studio);
    assert.deepStrictEqual(studioRide(sim, mode), before, `${mode}: the studio run after the trail`);
  }
});

test('trail terrain: two trail runs from the same station are bit-identical, with a studio run between them', () => {
  const studio = createTerrain();
  const ground = createSceneTerrain(studio);
  const trail = createProfileTerrain({ points, features: course.features, io: studio.io });
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  ground.use(trail);
  trailRun(sim, 496, 360);
  const first = stateNumbers(sim);
  ground.use(studio);
  studioRide(sim, 'upright');
  ground.use(trail);
  trailRun(sim, 496, 360);
  assert.deepStrictEqual(stateNumbers(sim), first);
  // and a sim that never saw the studio rides the same
  const alone = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  trailRun(alone, 496, 360);
  assert.deepStrictEqual(stateNumbers(alone), first);
});

// ------------------------------------------------------------------- slow

test('trail terrain, slow: 60 seeds keep the polyline within 1 mm of the profile', { skip: SLOW }, (t) => {
  let worst = 0;
  for (let seed = 13; seed <= 72; seed++) {
    const c = createCourse({ seed });
    const pts = c.profilePoints();
    const e = worstError(c, createProfileTerrain({ points: pts }), 0.001);
    worst = Math.max(worst, e);
    assert.ok(e < 1e-3, `seed ${seed}: worst error ${e * 1000} mm`);
    assert.ok(pts.length / 2 < 9000);
  }
  t.diagnostic(`worst height error over 60 seeds: ${(worst * 1000).toFixed(4)} mm`);
});

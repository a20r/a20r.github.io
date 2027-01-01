// Where the dog runs: the follower behind the real bike on the Sap Run course and behind scripted bikes. Clearances from the bike's own
// colliders, the trees and the camera, her limits, her gaits, the leap down the ledge, stops and starts, a respawn, and any frame time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { contactSpheres } from '../src/physics/contact-points.js';
import { WHEEL } from '../src/spec.js';
import { createCourse } from '../src/trail/course.js';
import { WHEELBASE } from '../src/trail/course-data.js';
import { sectionAt } from '../src/trail/ground-data.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession } from '../src/trail/session.js';
import { createPose } from '../src/trail/pose.js';
import { buildScatter, eachCollider } from '../src/trail/scatter.js';
import { evaluate } from '../src/trail/shots.js';
import { createFollow, MODES, GOALS, LOOKS, EVENTS, AVOID, TUNE } from '../src/trail/dog/follow.js';
import { FOLLOW } from '../src/trail/dog/gait.js';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const DT = 1 / 60;
const AXLE = WHEELBASE / 2;
const [FRONT, REAR, RADIUS, TOP] = TUNE.body;
const CLEAR = TUNE.clear - 0.01; // m from the bike's colliders, less the rounding of her capsule against its zones
const LEDGE = 540;

const course = createCourse();
const scatter = buildScatter(course);
const points = course.profilePoints();

// the bike's contact spheres, and its two tyres as rings of spheres on the tread
const balls = contactSpheres().map((s) => ({ body: s.body, p: s.p, r: s.r, label: s.label }));
for (const [body, w] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
  const rc = w.tyreRadius - w.tyreSection / 2;
  for (let i = 0; i < 24; i++) balls.push({ body, p: [rc * Math.cos((i / 12) * Math.PI), rc * Math.sin((i / 12) * Math.PI), 0], r: w.tyreSection / 2, label: 'tyre' });
}

// Her body as a volume: a capsule in plan from rump to nose, from the ground to the top of her head. Distances are to its surface.
function volume(st) {
  const cx = Math.cos(st.heading);
  const cz = -Math.sin(st.heading);
  const ax = st.x - REAR * cx;
  const az = st.z - REAR * cz;
  const ux = (FRONT + REAR) * cx;
  const uz = (FRONT + REAR) * cz;
  const plan = (x, z) => {
    const t = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)));
    return Math.hypot(x - ax - ux * t, z - az - uz * t) - RADIUS;
  };
  return { plan, solid: (x, y, z) => Math.hypot(Math.max(0, plan(x, z)), Math.max(0, y - st.y - TOP, st.y - y)) };
}

// The least distance from her to a collider of the bike as the sim has it and the pose places it.
function toBike(sim, matrix, body) {
  const m = matrix;
  let least = Infinity;
  for (const b of balls) {
    const { p, q } = sim.poses[b.body];
    const [x, y, z, w] = q;
    const v = b.p;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    const sx = p[0] + v[0] + w * tx + (y * tz - z * ty);
    const sy = p[1] + v[1] + w * ty + (z * tx - x * tz);
    const sz = p[2] + v[2] + w * tz + (x * ty - y * tx);
    least = Math.min(least, body.solid(m[0] * sx + m[4] * sy + m[8] * sz + m[12], m[1] * sx + m[5] * sy + m[9] * sz + m[13], m[2] * sx + m[6] * sy + m[10] * sz + m[14]) - b.r);
  }
  return least;
}

// What every frame is held to, with the dog behind any bike: finite, inside her lane, within her limits, no jump.
function meter(dog) {
  const st = dog.state;
  const lane = [0, 0];
  const m = { frames: 0, speed: 0, up: 0, down: 0, gap: -Infinity, least: Infinity, turn: 0, changes: [], seconds: Object.fromEntries(MODES.map((k) => [k, 0])), travel: 0, slip: 0, leapt: 0 };
  let last = null;
  m.sample = (dt, time) => {
    for (const k of ['s', 'd', 'x', 'y', 'z', 'ground', 'heading', 'speed', 'accel', 'turn', 'modeTime', 'phase', 'stride', 'cadence', 'travel', 'slope', 'bank', 'excitement', 'gap', 'side', 'landed']) assert.ok(Number.isFinite(st[k]), `${k} is ${st[k]} at ${time.toFixed(2)} s`);
    assert.ok(st.look.every(Number.isFinite), 'the look target is finite');
    assert.ok(MODES.includes(st.mode) && GOALS.includes(st.goal) && LOOKS.includes(st.lookAt) && EVENTS.includes(st.event));
    // a stride is its gait's length give or take a fifth, and a short step at a walk is shorter still
    assert.ok(st.phase >= 0 && st.phase < 1 && st.stride >= 0.16 && st.stride < 2.3, `phase ${st.phase}, stride ${st.stride}`);
    assert.ok(st.excitement >= 0.3 && st.excitement <= 1, `excitement ${st.excitement}`);
    dog.lane(st.s, lane);
    // the bike comes first: beside a leaning bike she may be pushed past her lane, which no ride here does
    assert.ok(st.d >= -lane[0] - 0.02 && st.d <= lane[1] + 0.02, `off her lane at ${st.s.toFixed(1)} m: d ${st.d.toFixed(3)}, lane ${lane[0].toFixed(3)} left, ${lane[1].toFixed(3)} right`);
    assert.ok(Math.abs(st.speed) <= TUNE.top + 1.5, `speed ${st.speed}`);
    assert.equal(st.leap.on, st.mode === 'leap');
    if (!st.leap.on) assert.ok(Math.abs(st.y - st.ground) < 1e-9, 'on the ground');
    m.speed = Math.max(m.speed, Math.abs(st.speed));
    m.gap = Math.max(m.gap, st.gap);
    m.least = Math.min(m.least, st.gap);
    if (last && last.placed === st.placed && dt > 0) {
      const step = Math.hypot(st.x - last.x, st.z - last.z);
      const dh = Math.abs(st.heading - last.heading);
      const dy = Math.abs(st.y - last.y);
      // in a long frame she may have slowed since she covered the ground
      assert.ok(step <= (Math.abs(st.speed) + TUNE.hard * dt) * dt * 1.05 + 0.03, `a jump of ${step.toFixed(3)} m at ${time.toFixed(2)} s, ${st.s.toFixed(1)} m, ${st.mode}`);
      assert.ok(dh <= Math.max(0.1, 6 * dt), `her heading jumps ${dh.toFixed(3)} rad at ${time.toFixed(2)} s`);
      if (!st.leap.on && st.landed > dt) assert.ok(dy <= 0.12 + 3 * dt, `her height jumps ${dy.toFixed(3)} m at ${st.s.toFixed(1)} m`);
      // the limits are on her speed along the trail; a step across it adds a little
      m.up = Math.max(m.up, st.accel);
      m.down = Math.min(m.down, st.accel);
      m.turn = Math.max(m.turn, dh / dt);
      let dphi = st.phase - last.phase;
      dphi -= Math.round(dphi);
      // in the air the phase runs from the launch to the landing, not with the ground
      if (!st.leap.on && st.landed > dt) m.slip += Math.abs(Math.abs(dphi) * st.stride - (st.travel - last.travel));
      if (st.mode !== last.mode) m.changes.push({ t: time, from: last.mode, to: st.mode, v: Math.abs(st.speed), after: last.modeTime + dt });
    }
    m.seconds[st.mode] += dt;
    m.frames++;
    last = { x: st.x, y: st.y, z: st.z, heading: st.heading, placed: st.placed, phase: st.phase, travel: st.travel, mode: st.mode, modeTime: st.modeTime };
  };
  m.names = () => m.changes.map((c) => `${c.from}>${c.to}`).join(' ');
  return m;
}

// The real bike, rider and session with the dog behind them; the director's camera is the point she keeps clear of.
function rig({ cruise = 7, at = 0, tune = null, seed, aspect = 16 / 9, camera = 'director' } = {}) {
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  sim.controls.riderMass = 80;
  const rider = createRider({ sim, course });
  rider.cruise = cruise;
  const session = createSession({ sim, course, rider });
  const pose = createPose({ sim, course });
  const dog = createFollow({ course, scatter, tune, seed });
  const events = [];
  for (const name of ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'finish']) session.on(name, () => events.push(name));
  const w = { sim, rider, session, pose, dog, st: dog.state, events, time: 0, intent: { brake: false, pedal: false, held: false }, bike: { s: 0, speed: 0, phase: 'settling', lean: 0, air: false }, cam: { position: [0, 0, 0], target: [0, 0, 0], fov: 0 }, m: meter(dog), bikeLeast: Infinity, camLeast: Infinity, treeLeast: Infinity, toBike: 0 };
  session.spawn({ at });
  pose.snap();
  w.frame = (dt = DT, dogDt = dt) => {
    session.beforeStep(dt, w.intent);
    sim.step(dt);
    const p = pose.update(dt, false);
    w.time += dt;
    const tyre = sim.telemetry.tyre;
    Object.assign(w.bike, { s: p.sRef, speed: p.speed, phase: session.phase, lean: p.lean, air: !tyre.front.active && !tyre.rear.active });
    if (camera) {
      evaluate(camera, p, course, aspect, w.time, w.cam);
      dog.setAvoid(0, w.cam.position[0], w.cam.position[1], w.cam.position[2], 0.8);
    }
    if (!(dogDt > 0)) return;
    dog.update(dogDt, w.bike);
    w.m.sample(dogDt, w.time);
    const body = volume(w.st);
    w.toBike = toBike(sim, p.matrix, body);
    w.bikeLeast = Math.min(w.bikeLeast, w.toBike);
    if (camera) w.camLeast = Math.min(w.camLeast, body.solid(w.cam.position[0], w.cam.position[1], w.cam.position[2]));
    eachCollider(scatter, w.st.x, w.st.z, 3 + scatter.grid.widest, (X, Z, r) => (w.treeLeast = Math.min(w.treeLeast, body.plan(X, Z) - r)));
  };
  w.run = (seconds, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      w.frame();
      if (each) each(w);
    }
  };
  w.until = (done, seconds, what) => {
    for (let i = 0; i < seconds / DT && !done(w); i++) w.frame();
    assert.ok(done(w), `${what}: not within ${seconds} s (${w.st.mode}, ${w.st.goal}, dog ${w.st.s.toFixed(1)} m, bike ${w.bike.s.toFixed(1)} m ${w.bike.speed.toFixed(1)} m/s ${w.bike.phase})`);
  };
  // what holds on any ride
  w.check = (what) => {
    assert.ok(w.bikeLeast >= CLEAR, `${what}: ${w.bikeLeast.toFixed(3)} m from the bike's colliders`);
    assert.ok(w.camLeast >= 0.8, `${what}: ${w.camLeast.toFixed(3)} m from the camera`);
    assert.ok(w.treeLeast >= TUNE.bark - RADIUS - 0.01, `${what}: ${w.treeLeast.toFixed(3)} m from a trunk, a boulder or a fallen trunk`);
    assert.ok(w.m.up <= TUNE.accel + 1.5 && w.m.down >= -TUNE.hard - 0.5, `${what}: acceleration ${w.m.down.toFixed(2)} to ${w.m.up.toFixed(2)} m/s^2`);
    assert.ok(w.m.gap <= 8, `${what}: ${w.m.gap.toFixed(2)} m behind the rear axle`);
    assert.ok(w.m.slip / Math.max(1, w.st.travel) < 0.02, `${what}: her stride accounts for the ground she covers, ${(w.m.slip / w.st.travel).toFixed(4)} m per m off`);
  };
  return w;
}

// A scripted bike: at(t) gives { s, speed } and optionally phase; the dog is updated every dt.
function scripted(at, { tune = null, seed, from = 0, withScatter = false } = {}) {
  const dog = createFollow({ course, scatter: withScatter ? scatter : null, tune, seed });
  const bike = { s: 0, speed: 0, phase: 'riding', lean: 0, air: false };
  const w = { dog, st: dog.state, bike, time: from, m: meter(dog) };
  const put = (t) => {
    const b = at(t);
    bike.s = b.s;
    bike.speed = b.speed;
    bike.phase = b.phase || 'riding';
    bike.lean = b.lean || 0;
  };
  put(from);
  dog.place(bike);
  w.frame = (dt = DT) => {
    w.time += dt;
    put(w.time);
    dog.update(dt, bike);
    w.m.sample(dt, w.time);
  };
  w.run = (seconds, each, dt = DT) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      w.frame(dt);
      if (each) each(w);
    }
  };
  return w;
}
const steady = (s0, v) => (t) => ({ s: s0 + v * t, speed: v });
// the integral over time of a ramp that rises from 0 at `from` to `span` and stays there
const ramped = (t, from, span) => {
  const x = t - from;
  return x <= 0 ? 0 : x <= span ? 0.5 * x * x : 0.5 * span * span + span * (x - span);
};
// her wander off, where a test is about where her slot is or how long her stride: she moves about it, and no two strides are alike
const STEADY = { vary: { amount: 0 } };
// and her whims too: a sprint to the wheel is a change of slot
const PLAIN = { joy: { every: [1e9, 1e9] }, ...STEADY };
// how far she moves about her slot: along the trail, across it and toward the woods she looks at; and the share a stride differs from its gait's length
const ALONG = TUNE.vary.gap[0];
const ACROSS = TUNE.vary.side[0] + TUNE.vary.woods;
const VARIES = TUNE.vary.stride[0] + TUNE.vary.stride[1];
// Index of the first number two long lists differ at, or -1: a deep comparison would print them both.
const differs = (a, b) => {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return i;
  return -1;
};
const numbers = (st) => [st.s, st.d, st.x, st.y, st.z, st.heading, st.speed, st.accel, st.phase, st.stride, st.slope, st.bank, st.excitement, st.gap, st.side, st.look[0], st.look[1], st.look[2], MODES.indexOf(st.mode), GOALS.indexOf(st.goal), EVENTS.indexOf(st.event), st.leap.count];

// ------------------------------------------------------------------ the module

test('trail dog follow: pure logic with the course and the drawn ground only, and the names the contract gives', () => {
  const source = readFileSync(new URL('../src/trail/dog/follow.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/^import .* from '(.*)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['../course-data.js', '../ground-data.js', '../rng.js'], 'no three.js, no scene');
  assert.ok(!/\u2014|Math\.random|Date\.now|performance\.now/.test(source), 'nothing that makes two runs differ, no long dash');
  assert.deepEqual(MODES, ['sit', 'stand', 'walk', 'trot', 'gallop', 'leap']);
  assert.deepEqual(GOALS, ['follow', 'heel', 'wait']);
  assert.deepEqual(LOOKS, ['bike', 'rider', 'camera', 'ahead', 'aside']);
  assert.equal(AVOID, 4);
  const dog = createFollow({ course });
  assert.deepEqual(Object.keys(dog).sort(), ['avoid', 'lane', 'place', 'prepare', 'reset', 'setAvoid', 'setSlot', 'state', 'surface', 'tune', 'update']);
  assert.equal(dog.avoid.length, AVOID * 4);
  assert.deepEqual(Object.keys(dog.state.leap).sort(), ['apex', 'count', 'drop', 'from', 'length', 'on', 'peak', 't', 'time', 'to', 'u']);
  assert.throws(() => createFollow({ course, tune: { nonsense: 1 } }), /no tunable/);
  assert.equal(createFollow({ course, tune: { gap: 2.4, sit: { side: 0.75 } } }).tune.sit.back, TUNE.sit.back, 'a group of tunables is merged key by key');
  assert.equal(TUNE.gap, 1.9, 'the shared defaults are not written to');
});

test('trail dog follow: the same seed and the same bike give the same run, bit for bit; another seed changes her whims only', () => {
  const runs = [undefined, undefined, 77].map((seed) => {
    const w = scripted(steady(20, 7), { seed, withScatter: true });
    const rows = [];
    const sides = [];
    const track = [];
    w.run(70, () => {
      rows.push(...numbers(w.st));
      sides.push(w.st.side);
      track.push(w.bike.s);
    });
    return { rows, sides, track, w };
  });
  assert.equal(differs(runs[0].rows, runs[1].rows), -1);
  assert.notEqual(differs(runs[0].sides, runs[2].sides), -1, 'another seed has her change sides at other times');
  assert.ok(runs[0].sides.includes(1) && runs[0].sides.includes(-1), 'she runs on both sides in 70 s');
  // a reset starts the same run again
  const { w, track } = runs[0];
  w.bike.s = 20;
  w.dog.reset(w.bike);
  const again = [];
  for (const s of track) {
    w.bike.s = s;
    w.dog.update(DT, w.bike);
    again.push(...numbers(w.st));
  }
  assert.equal(differs(again, runs[0].rows), -1, 'her clock, her seed and her counts start again');
});

// ------------------------------------------------------------------ behind the real bike

test('trail dog follow: from the start line she sits by the rear wheel, springs up and settles into her slot at a gallop, clear of the bike, the trees and the camera', (t) => {
  const w = rig();
  w.frame();
  assert.equal(w.st.mode, 'sit');
  assert.equal(w.st.goal, 'heel');
  // the opening shot stands to the right of the trail: that is the side she sits on
  assert.equal(w.cam.shot, 'opening');
  assert.ok(Math.abs(w.st.d - TUNE.sit.side) < 0.02 && Math.abs(w.st.gap - TUNE.sit.back) < 0.1, `sits ${w.st.d.toFixed(2)} m out, ${w.st.gap.toFixed(2)} m behind the rear axle`);
  w.until(() => w.bike.speed > 0.6, 3, 'the bike moves off');
  assert.notEqual(w.st.mode, 'sit', 'she is up as the bike moves');
  w.until(() => w.st.mode === 'gallop' && Math.abs(w.st.gap - TUNE.gap) < 0.15 + ALONG && Math.abs(Math.abs(w.st.d) - TUNE.side) < 0.05 + ACROSS, 8, 'in her slot at a gallop');
  assert.equal(w.m.names(), 'sit>stand stand>walk walk>trot trot>gallop');
  const settled = w.time;
  let wide = 0;
  w.until(() => {
    wide = Math.max(wide, Math.abs(w.st.gap - TUNE.gap));
    return w.bike.s > 80;
  }, 14, 'riding to 80 m');
  assert.ok(wide < 1.3, `she holds her slot within ${wide.toFixed(2)} m, a sprint to the wheel included`);
  assert.equal(w.st.mode, 'gallop');
  const usual = 0.55 + 0.1214 * w.st.speed;
  assert.ok(w.st.cadence > 4 / (1 + VARIES) && w.st.cadence < 5.6 / (1 - VARIES) && Math.abs(w.st.stride - usual) < 0.08 + VARIES * usual, `stride ${w.st.stride.toFixed(2)} m at ${w.st.speed.toFixed(1)} m/s`);
  w.check('the first 80 m');
  assert.equal(w.st.placed, 1);
  t.diagnostic(`in her slot ${settled.toFixed(1)} s after the spawn; least ${w.bikeLeast.toFixed(2)} m to the bike, ${w.treeLeast.toFixed(2)} m to a trunk, ${w.camLeast.toFixed(2)} m to the camera; ${w.m.down.toFixed(1)} to ${w.m.up.toFixed(1)} m/s^2`);
});

test('trail dog follow: the bike is braked to a stop and she comes up to the rear wheel on the camera side, sits, and is off again when it moves', (t) => {
  const w = rig();
  w.run(8);
  w.intent.brake = true;
  w.until(() => Math.abs(w.bike.speed) < 0.05, 4, 'the bike stops');
  const stopped = w.time;
  w.until(() => w.st.mode === 'sit', 5, 'she sits');
  const side = [0, 0];
  course.fromWorld(w.cam.position[0], w.cam.position[2], side);
  assert.equal(Math.sign(w.st.d), Math.sign(side[1]), `the ${w.cam.shot} camera is ${side[1].toFixed(1)} m to the side, she sits at ${w.st.d.toFixed(2)} m`);
  assert.ok(Math.abs(Math.abs(w.st.d) - TUNE.sit.side) < 0.03 && w.st.gap > 0.4 && w.st.gap < 0.7, `${w.st.d.toFixed(2)} m out, ${w.st.gap.toFixed(2)} m behind the rear axle`);
  assert.ok(w.toBike >= CLEAR && w.toBike < 0.62, `${w.toBike.toFixed(3)} m from the bike where she sits`);
  assert.equal(w.st.speed, 0);
  const sat = w.time - stopped;
  const near = w.toBike;
  w.run(1.5);
  // sitting, she looks up at the rider or at the camera most of the time, and round her in between
  const looks = {};
  w.run(20, () => {
    looks[w.st.lookAt] = (looks[w.st.lookAt] || 0) + DT;
    if (w.st.lookAt === 'rider') assert.ok(w.st.look[1] > w.st.y + 0.9);
  });
  assert.ok((looks.rider || 0) + (looks.camera || 0) > 10 && looks.rider > 4, `sitting, she looks up at the rider or at the camera: ${JSON.stringify(looks)}`);
  assert.ok(Object.keys(looks).length >= 3, `and round her: ${Object.keys(looks)}`);
  assert.equal(w.st.mode, 'sit');
  const where = w.st.s;
  w.intent.brake = false;
  w.until(() => w.bike.speed > 0.6, 3, 'the bike moves off');
  assert.notEqual(w.st.mode, 'sit');
  assert.ok(w.st.excitement > 0.85, `the start is a happy moment: ${w.st.excitement.toFixed(2)}`);
  w.until(() => w.st.mode === 'gallop' && Math.abs(w.st.gap - TUNE.gap) < 0.15, 8, 'back in her slot');
  assert.ok(w.st.s > where + 1);
  w.check('a stop and a start');
  assert.deepEqual(w.events, ['spawn', 'release']);
  // no gait flutters on the way down or up
  for (const c of w.m.changes) if (!['sit', 'stand'].includes(c.from) && !['sit', 'stand'].includes(c.to)) assert.ok(c.after >= TUNE.dwell - 1e-9, `${c.from}>${c.to} after ${c.after.toFixed(3)} s`);
  assert.ok(w.m.changes.length <= 12, w.m.names());
  t.diagnostic(`sat ${sat.toFixed(1)} s after the bike stopped, ${near.toFixed(2)} m from it; ${w.m.names()}`);
});

test('trail dog follow: she leaps down the ledge behind the bike, hind paws pushing off before the lip, and lands on the slope below', (t) => {
  const w = rig({ at: 536 });
  const seen = [];
  let high = 0;
  let before = null;
  w.until(() => {
    const st = w.st;
    if (st.leap.on) {
      if (!seen.length) assert.ok(before && before.mode === 'gallop' && before.s < LEDGE, 'from a gallop above the lip');
      seen.push({ s: st.s, u: st.leap.u, y: st.y, phase: st.phase, x: st.x, z: st.z });
      high = Math.max(high, st.y - st.ground);
    }
    before = { mode: st.mode, s: st.s, phase: st.phase };
    return seen.length > 0 && !st.leap.on;
  }, 12, 'a leap');
  const st = w.st;
  const jump = st.leap;
  assert.equal(jump.count, 1);
  assert.ok(seen[0].s > LEDGE - 0.9 && seen[0].s < LEDGE + 0.05 && st.s > LEDGE + 0.8, `from ${seen[0].s.toFixed(2)} m to ${st.s.toFixed(2)} m`);
  assert.ok(seen.every((p, i) => i === 0 || (p.u > seen[i - 1].u && p.s > seen[i - 1].s)), 'progress runs forward');
  assert.ok(seen[seen.length - 1].u > 0.9 && jump.time > 0.15 && jump.time < 0.6, `${jump.time.toFixed(3)} s in the air`);
  assert.ok(high > 0.2 && high < 0.6 && Math.abs(high - jump.peak) < 0.06, `${high.toFixed(2)} m over the ground at the most`);
  assert.ok(jump.drop > 0.3 && jump.length > 0.8 && jump.length < 3.5, `${jump.length.toFixed(2)} m long, ${jump.drop.toFixed(2)} m down`);
  assert.ok(Math.hypot(jump.from[0] - seen[0].x, jump.from[2] - seen[0].z) < 0.2 && Math.hypot(jump.to[0] - st.x, jump.to[2] - st.z) < 0.2, 'the launch and the landing are given as points in the world');
  assert.ok(Math.abs(jump.to[1] - st.ground) < 0.03 && Math.abs(st.y - st.ground) < 1e-9, 'she lands on the ground');
  // the stride is trimmed on the way in: the launch phase within one step of travel, the landing phase exact
  let off = seen[0].phase - TUNE.leap.phase[0];
  off -= Math.round(off);
  assert.ok(off > -0.03 && off < 0.12, `launch phase ${seen[0].phase.toFixed(3)}`);
  assert.ok(Math.abs(st.phase - TUNE.leap.phase[1]) < 0.02 && st.landed < 2 * DT, `landing phase ${st.phase.toFixed(3)}`);
  assert.ok(st.mode === 'gallop' || st.mode === 'trot');
  w.run(4);
  assert.equal(jump.count, 1, 'one leap for one ledge');
  assert.ok(Math.abs(w.st.gap - TUNE.gap) < 0.5);
  w.check('the ledge');
  t.diagnostic(`leap from ${seen[0].s.toFixed(2)} to ${(seen[0].s + jump.length).toFixed(2)} m at ${Math.abs(st.speed).toFixed(1)} m/s: ${jump.length.toFixed(2)} m long, ${jump.time.toFixed(2)} s, ${high.toFixed(2)} m over the ground, launch phase ${seen[0].phase.toFixed(2)}`);
});

test('trail dog follow: beside the rear wheel she falls in behind for a rock garden and comes back out after it', (t) => {
  const w = rig({ at: 284, tune: STEADY });
  w.dog.setSlot({ gap: 0.5, side: 0.7, wander: false });
  w.until(() => w.bike.s > 305, 10, 'riding to 305 m');
  assert.ok(w.st.gap < 0.75 && Math.abs(w.st.d - 0.7) < 0.06, `beside the wheel: ${w.st.gap.toFixed(2)} m behind the axle, ${w.st.d.toFixed(2)} m out`);
  let widest = 0;
  let least = Infinity;
  w.until(() => {
    if (w.st.s > 322 && w.st.s < 330) {
      widest = Math.max(widest, Math.abs(w.st.d));
      least = Math.min(least, w.st.gap);
    }
    return w.st.s > 331;
  }, 8, 'through the rock garden');
  assert.ok(widest < 0.07 && least > 1.2, `single file on the wheel line: ${widest.toFixed(3)} m off it, ${least.toFixed(2)} m behind the axle`);
  w.until(() => w.st.gap < 0.75 && w.st.d > 0.6, 6, 'beside the wheel again');
  assert.ok(w.st.s < 372);
  w.check('beside the wheel');
  t.diagnostic(`least ${w.bikeLeast.toFixed(3)} m to the bike with her slot beside the rear wheel`);
});

test('trail dog follow: after a crash she waits behind the bike, and is beside it at once when it is put back on the trail', () => {
  const w = rig();
  w.run(12);
  assert.ok(w.session.knock(3));
  w.frame();
  assert.equal(w.st.goal, 'wait');
  const placed = w.st.placed;
  w.until(() => w.bike.phase === 'settling', 3, 'the respawn');
  assert.equal(w.st.placed, placed + 1, 'placed with the bike');
  assert.equal(w.st.mode, 'sit');
  assert.ok(Math.abs(w.st.gap - TUNE.sit.back) < 0.1 && Math.abs(w.st.s - (w.bike.s - AXLE - w.st.gap)) < 1e-9);
  w.until(() => w.st.mode === 'gallop' && Math.abs(w.st.gap - TUNE.gap) < 0.2, 9, 'riding on');
  w.check('a crash');
  assert.ok(w.events.includes('crash') && w.events.includes('respawn'));
});

// ------------------------------------------------------------------ behind a scripted bike

test('trail dog follow: gaits change at their speeds with hysteresis, hold for a moment, and do not flutter at a threshold', () => {
  const [walkUp, walkDown, trotUp, trotDown, gallopUp, gallopDown] = TUNE.gait;
  // 1.6 to 8 m/s and back at 0.4 m/s^2, fast enough all the way that she stays in her slot
  const ramp = (t) => ({ s: 560 + 1.6 * t + 0.4 * (ramped(t, 0, 16) - ramped(t, 20, 16)), speed: 1.6 + 0.4 * (Math.min(t, 16) - Math.min(Math.max(t - 20, 0), 16)) });
  const w = scripted(ramp, { tune: PLAIN });
  assert.equal(w.st.mode, 'trot');
  w.run(38);
  assert.equal(w.m.names(), 'trot>gallop gallop>trot');
  const [up, down] = w.m.changes;
  assert.ok(up.v > gallopUp && up.v < gallopUp + 0.15, `into the gallop at ${up.v.toFixed(2)} m/s`);
  assert.ok(down.v < gallopDown && down.v > gallopDown - 0.15, `out of it at ${down.v.toFixed(2)} m/s`);
  assert.ok(gallopUp - gallopDown >= 0.5 && trotUp - trotDown >= 0.2 && walkUp > walkDown);

  // a bike that eases to 2.9 m/s and hovers there, between the two thresholds: she keeps the gait she came with
  for (const first of [2.3, 3.5]) {
    const hover = scripted((t) => ({
      s: 560 + first * t + ((2.9 - first) / 3) * ramped(t, 4, 3) + (t > 7 ? 0.075 * (1 - Math.cos(2 * (t - 7))) : 0),
      speed: first + ((2.9 - first) / 3) * Math.min(Math.max(t - 4, 0), 3) + (t > 7 ? 0.15 * Math.sin(2 * (t - 7)) : 0),
    }), { tune: PLAIN });
    // on one side: a dash across the trail behind the bike is speed over the ground too
    hover.dog.setSlot({ wander: false });
    hover.run(4);
    const mode = hover.st.mode;
    assert.equal(mode, first > 3 ? 'gallop' : 'trot');
    const count = hover.m.changes.length;
    hover.run(23);
    assert.ok(Math.abs(hover.st.speed - 2.9) < 0.3);
    assert.equal(hover.m.changes.length, count, `from ${first} m/s she stays in a ${mode} at 2.9 m/s give or take 0.15: ${hover.m.names()}`);
  }

  // a bike that swings across both thresholds every 5 s: one change up and one down a swing, never two in a moment
  const swing = scripted((t) => ({ s: 560 + 3 * t - (0.9 / 1.2566) * (Math.cos(1.2566 * t) - 1), speed: 3 + 0.9 * Math.sin(1.2566 * t) }), { tune: PLAIN });
  // on one side, as above: she may cross behind the bike at any speed now
  swing.dog.setSlot({ wander: false });
  swing.run(25);
  assert.ok(swing.m.changes.length >= 8 && swing.m.changes.length <= 11, swing.m.names());
  for (const c of swing.m.changes) assert.ok(c.after >= TUNE.dwell - 1e-9, `${c.from}>${c.to} after ${c.after.toFixed(3)} s`);

  // walking pace: she heels at a walk, and the walk holds between its two speeds
  const stroll = scripted(steady(600, 0.9), { tune: STEADY });
  stroll.run(8);
  assert.equal(stroll.st.goal, 'heel');
  assert.equal(stroll.st.mode, 'walk');
  assert.ok(Math.abs(stroll.st.speed - 0.9) < 0.05 && Math.abs(stroll.st.stride - (0.3 + 0.3 * 0.9)) < 0.03, `walks at ${stroll.st.speed.toFixed(2)} m/s, stride ${stroll.st.stride.toFixed(2)} m`);
  assert.ok(Math.abs(Math.abs(stroll.st.d) - TUNE.sit.side) < 0.03, 'beside the rear wheel');
});

test('trail dog follow: she stops above the ledge with a bike that stops there, and leaps it when the bike goes on, slow as it is', () => {
  // the rear axle comes to rest on the lip; then the bike rolls on at 1 m/s
  const stopAt = LEDGE + AXLE;
  const at = (t) => {
    if (t < 6) return { s: stopAt - 0.5 * 0.8 * (6 - t) * (6 - t), speed: 0.8 * (6 - t) };
    if (t < 12) return { s: stopAt, speed: 0 };
    return { s: stopAt + (t - 12), speed: 1 };
  };
  const w = scripted(at);
  w.run(11.5);
  assert.equal(w.st.mode, 'sit');
  assert.equal(w.st.leap.count, 0);
  assert.ok(w.st.s <= LEDGE - TUNE.leap.keep[0] + 0.13 && w.st.s > LEDGE - 2.5, `she waits ${(LEDGE - w.st.s).toFixed(2)} m above the lip`);
  w.run(10.5);
  assert.equal(w.st.leap.count, 1);
  assert.ok(w.st.s > LEDGE + TUNE.leap.keep[1] - 0.2, 'and is down with the bike');
  assert.ok(w.st.leap.length > 0.4 && w.st.leap.length < 1.6, `a short leap at a trot: ${w.st.leap.length.toFixed(2)} m`);
  assert.equal(w.st.goal, 'heel');
  // a bike that stands below the lip with her place on it: she stays below
  w.run(6, () => assert.ok(w.st.s > LEDGE + 0.3, 'never back up the ledge'));
});

test('trail dog follow: a bike that jumps more than 15 m has her beside it at once; a smaller jump she runs down', () => {
  let jump = 0;
  let stop = false;
  const w = scripted((t) => ({ s: 100 + 7 * t + jump, speed: stop ? 0 : 7, phase: stop ? 'settling' : 'riding' }), { tune: PLAIN });
  w.run(5);
  assert.equal(w.st.placed, 1);
  // 10 m ahead: she sprints, flat out for a moment, and has her slot back
  jump = 10;
  let fastest = 0;
  let furthest = 0;
  w.run(8, () => {
    fastest = Math.max(fastest, w.st.speed);
    furthest = Math.max(furthest, w.st.gap);
  });
  assert.equal(w.st.placed, 1, 'no placement for 10 m');
  assert.ok(fastest > TUNE.run + 1 && fastest <= TUNE.top + 0.2, `flat out at ${fastest.toFixed(2)} m/s`);
  assert.ok(furthest < 12.5 && Math.abs(w.st.gap - TUNE.gap) < 0.2, `back in her slot from ${furthest.toFixed(1)} m behind`);
  // 200 m on: placed in her slot at the bike's speed, in one frame
  jump = 210;
  w.frame();
  assert.equal(w.st.placed, 2);
  assert.ok(Math.abs(w.st.gap - TUNE.gap) < 0.2 && Math.abs(w.st.speed - 7) < 0.01 && w.st.mode === 'gallop', `${w.st.mode} ${w.st.gap.toFixed(2)} m behind at ${w.st.speed.toFixed(1)} m/s`);
  // a respawn onto a standing bike: sitting beside its rear wheel
  w.run(2);
  jump = -120;
  stop = true;
  w.frame();
  assert.equal(w.st.placed, 3);
  assert.equal(w.st.mode, 'sit');
  assert.ok(Math.abs(w.st.gap - TUNE.sit.back) < 0.1 && w.st.speed === 0);
  // what is not a state of the bike changes nothing, and a paused frame holds her still
  const held = numbers(w.st);
  w.dog.update(DT, { s: NaN, speed: 0, phase: 'riding', lean: 0 });
  w.dog.update(DT, { s: 50, speed: Infinity, phase: 'riding', lean: 0 });
  assert.equal(differs(numbers(w.st), held), -1);
  w.dog.update(0, w.bike);
  w.dog.update(-1, w.bike);
  w.dog.update(NaN, w.bike);
  assert.equal(differs(numbers(w.st), held), -1);
});

test('trail dog follow: she goes round a point she is to keep clear of, and sits on the side the camera is on', () => {
  // a camera on a stand in her line, 0.3 m over the ground 40 m on
  const w = scripted(steady(100, 6), { tune: PLAIN });
  w.dog.setSlot({ gap: 1.9, side: 0.45, wander: false });
  w.run(2);
  const p = [0, 0, 0];
  course.toWorld(152, w.st.d, p);
  w.dog.setAvoid(1, p[0], p[1] + 0.3, p[2], 0.8);
  let least = Infinity;
  let slowest = Infinity;
  w.run(10, () => {
    least = Math.min(least, volume(w.st).solid(p[0], p[1] + 0.3, p[2]));
    slowest = Math.min(slowest, w.st.speed);
  });
  assert.ok(w.st.s > 160, 'she is past it');
  assert.equal(w.st.placed, 1, 'by running round it');
  assert.ok(least >= 0.8 && least < 1.1, `${least.toFixed(3)} m from it at the nearest`);
  assert.ok(slowest > 5 && Math.abs(w.st.gap - TUNE.gap) < 0.2, `without losing her slot: ${slowest.toFixed(2)} m/s at the least`);
  // a point well over her head is nothing to go round
  course.toWorld(190, w.st.d, p);
  w.dog.setAvoid(1, p[0], p[1] + 2.2, p[2], 0.8);
  let moved = 0;
  const d0 = w.st.d;
  w.run(6, () => (moved = Math.max(moved, Math.abs(w.st.d - d0))));
  assert.ok(moved < 0.02 && w.st.s > 195);
  w.dog.setAvoid(1, 0, 0, 0, 0);

  // a low camera that rides along on the centre line where her slot is, ahead of her place and then behind it: she takes the nearest place off it and holds it
  for (const back of [2.5, 3.6]) {
    const ride = scripted(steady(100, 6), { tune: PLAIN });
    ride.dog.setSlot({ gap: 3.4, side: 0.45, wander: false });
    ride.run(4);
    let near = Infinity;
    let slow = Infinity;
    let fast = 0;
    const frame = () => {
      course.toWorld(ride.bike.s + 0.1 - AXLE - back, 0.04, p);
      ride.dog.setAvoid(0, p[0], p[1] + 0.85, p[2], 0.8);
      ride.frame();
    };
    // it comes into her view on top of her or beside her: within a second she is clear of it
    for (let i = 0; i < 90; i++) frame();
    for (let i = 0; i < 600; i++) {
      frame();
      course.toWorld(ride.bike.s - AXLE - back, 0.04, p);
      near = Math.min(near, volume(ride.st).solid(p[0], p[1] + 0.85, p[2]));
      slow = Math.min(slow, ride.st.speed);
      fast = Math.max(fast, ride.st.speed);
    }
    assert.ok(near >= 0.8, `a camera ${back} m behind the rear axle: ${near.toFixed(3)} m from it`);
    assert.ok(fast - slow < 0.3 && ride.st.placed === 1, `steadily: ${slow.toFixed(2)} to ${fast.toFixed(2)} m/s`);
    assert.ok(back > 3 ? ride.st.gap < back - 0.5 : ride.st.gap > back + 0.5, `${ride.st.gap.toFixed(2)} m behind the rear axle`);
  }

  // the first point is the camera: placed by a standing bike she sits on its side of the trail
  for (const side of [-1, 1]) {
    const dog = createFollow({ course });
    const bike = { s: 250, speed: 0, phase: 'settling', lean: 0, air: false };
    course.toWorld(252, 3 * side, p);
    dog.setAvoid(0, p[0], p[1] + 1.2, p[2], 0.8);
    dog.place(bike);
    assert.equal(Math.sign(dog.state.d), side);
    assert.equal(dog.state.mode, 'sit');
    let up = 0;
    for (let i = 0; i < 1200; i++) {
      dog.update(DT, bike);
      if (dog.state.lookAt === 'rider' || dog.state.lookAt === 'camera') up++;
    }
    assert.ok(up > 600, `she looks up at the rider or at the camera ${up} frames of 1200`);
  }
});

test('trail dog follow: she crosses to the camera at a stop only when she comes to a stand behind the bike, and walks over; where it stops short she sits on the side she is on', (t) => {
  const p = [0, 0, 0];
  const told = [];
  // the bike slows by this many m/s^2 with her on its right and the camera on its left, and the side she is to sit on; she has the numbers the page gives her
  for (const [brake, side] of [[3, -1], [4, -1], [8, 1], [10, 1], [14, 1]]) {
    const at = { s: 100, speed: 6 };
    const w = scripted(() => at, { tune: { ...FOLLOW, ...PLAIN } });
    w.dog.setSlot({ gap: TUNE.gap, side: 0.45, wander: false });
    w.run(3, () => (at.s += at.speed * DT));
    w.dog.setSlot({ gap: TUNE.gap, side: 0.45 });
    let aside = 0;
    let steps = 0;
    let stopped = 0;
    let sat = 0;
    let last = [w.st.x, w.st.z];
    w.run(12, () => {
      at.speed = Math.max(at.speed - brake * DT, 0);
      at.s += at.speed * DT;
      course.toWorld(at.s + 1, -3, p);
      w.dog.setAvoid(0, p[0], p[1] + 1.2, p[2], 0.8);
      const [dx, dz] = [w.st.x - last[0], w.st.z - last[1]];
      last = [w.st.x, w.st.z];
      const v = Math.hypot(dx, dz) / DT;
      // her speed across the way she faces, and strides a second at a walk beside the standing bike
      aside = Math.max(aside, Math.abs(dx * Math.sin(w.st.heading) + dz * Math.cos(w.st.heading)) / DT);
      if (!at.speed && w.st.mode === 'walk' && v > 0.4 && v < 0.8) steps = Math.max(steps, w.st.cadence);
      if (!at.speed && !stopped) stopped = w.time;
      if (w.st.mode === 'sit' && !sat) sat = w.time - stopped;
    });
    const what = `the bike slowing by ${brake} m/s^2`;
    assert.equal(w.st.mode, 'sit', what);
    assert.equal(Math.sign(w.st.d), side, `${what}: she sits at ${w.st.d.toFixed(2)} m`);
    assert.ok(aside < 0.7, `${what}: ${aside.toFixed(2)} m/s sideways`);
    // she neither shuffles over there a hand's breadth at a time nor patters
    assert.ok(sat < 3.2, `${what}: she sits ${sat.toFixed(1)} s after it stands`);
    assert.ok(steps < 2.05, `${what}: ${steps.toFixed(2)} strides a second at a walk`);
    told.push(`${brake} m/s^2: ${aside.toFixed(2)} m/s sideways and ${steps.toFixed(2)} strides/s at the most, sits after ${sat.toFixed(1)} s`);
  }
  t.diagnostic(told.join('; '));
});

test('trail dog follow: behind a bike that brakes to a stand she slows with it and comes up to its wheel in one go: she does not brake first and run up then, and out of a sprint she stops beside it and not past it', (t) => {
  const told = [];
  // the most her speed goes up again on the way to a stand, and how near she comes to the middle of the bike
  const stop = (w, at, brake) => {
    let low = w.st.speed;
    let up = 0;
    let near = Infinity;
    let stood = 0;
    w.run(6, () => {
      at.speed = Math.max(at.speed - brake * DT, 0);
      at.s += at.speed * DT;
      if (stood) return;
      low = Math.min(low, w.st.speed);
      up = Math.max(up, w.st.speed - low);
      near = Math.min(near, w.bike.s - w.st.s);
      if (!at.speed && Math.abs(w.st.speed) < 0.05) stood = w.time;
    });
    return [up, near, stood];
  };
  for (const speed of [4, 5.5, 7]) {
    for (const brake of [3, 4, 5]) {
      const at = { s: 100, speed };
      const w = scripted(() => at, { tune: { ...FOLLOW, joy: PLAIN.joy } });
      w.run(4, () => (at.s += at.speed * DT));
      const [up, , stood] = stop(w, at, brake);
      assert.ok(stood, `from ${speed} m/s by ${brake} m/s^2: she comes to a stand`);
      assert.ok(up < 0.3, `from ${speed} m/s by ${brake} m/s^2: her speed goes up again by ${up.toFixed(2)} m/s`);
      told.push(up);
    }
  }
  // the bike brakes just as she sprints up to it
  let sprints = 0;
  let least = Infinity;
  for (let seed = 1; seed <= 12; seed++) {
    const at = { s: 100, speed: 5 };
    const w = scripted(() => at, { tune: { ...FOLLOW, joy: { ...TUNE.joy, every: [1, 2] } }, seed });
    let on = 0;
    for (let i = 0; i < 20 / DT && !(on > 0.3); i++) {
      at.s += at.speed * DT;
      w.frame();
      on = w.st.event === 'sprint' ? w.st.eventTime : 0;
    }
    if (!on) continue;
    sprints++;
    const [, near, stood] = stop(w, at, 4.5);
    assert.ok(stood, `seed ${seed}: she comes to a stand`);
    least = Math.min(least, near);
    assert.ok(near > 0.95, `seed ${seed}: she sprints on to ${near.toFixed(2)} m from the middle of the bike`);
  }
  assert.ok(sprints > 2, `${sprints} sprints`);
  t.diagnostic(`her speed goes up again by ${Math.max(...told).toFixed(2)} m/s at the most; braked in ${sprints} of her sprints she stays ${least.toFixed(2)} m or more from the middle of the bike`);
});

test('trail dog follow: braked hard she goes down through her gaits one by one and no gait is over before it has had a stride', (t) => {
  let short = 0;
  let least = Infinity;
  for (const speed of [4, 5, 6, 7]) {
    for (const brake of [3.5, 4, 4.5, 5]) {
      for (let seed = 1; seed <= 3; seed++) {
        const at = { s: 100, speed };
        const w = scripted(() => at, { tune: { ...FOLLOW, joy: PLAIN.joy }, seed });
        w.run(4, () => (at.s += at.speed * DT));
        let mode = w.st.mode;
        let since = 0;
        w.run(4, () => {
          at.speed = Math.max(at.speed - brake * DT, 0);
          at.s += at.speed * DT;
          since += DT;
          if (w.st.mode === mode) return;
          if ((mode === 'walk' || mode === 'trot') && w.st.mode !== 'sit') {
            least = Math.min(least, since);
            if (since < 0.29) short++;
          }
          mode = w.st.mode;
          since = 0;
        });
      }
    }
  }
  t.diagnostic(`48 stops: ${short} gaits shorter than 0.3 s, the shortest ${least.toFixed(2)} s`);
  assert.ok(short < 3, `48 stops: ${short} gaits shorter than 0.3 s, the shortest ${least.toFixed(2)} s`);
});

test('trail dog follow: as the bike sets off at a walking pace she gets up and walks off with it: she takes no step back and does not wait for it to draw ahead, to run after it then', (t) => {
  const told = [];
  for (const speed of [0.7, 1]) {
    const from = { s: 100, t: 4 };
    const w = scripted((now) => {
      const v = Math.min(Math.max(now - from.t, 0) * 1.5, speed);
      return { s: from.s + (v < speed ? (v * v) / 3 : (speed * speed) / 3 + speed * (now - from.t - speed / 1.5)), speed: v };
    }, { tune: { ...FOLLOW, ...PLAIN } });
    let back = 0;
    let most = 0;
    let off = 0;
    w.run(14, () => {
      back = Math.min(back, w.st.speed);
      most = Math.max(most, w.st.speed);
      if (!off && w.st.speed > 0.05) off = w.time - from.t;
    });
    assert.ok(Math.abs(w.st.speed - speed) < 0.05, `beside a bike at ${speed} m/s she walks at ${w.st.speed.toFixed(2)}`);
    assert.ok(back > -0.05, `to ${speed} m/s: she steps back at ${(-back).toFixed(2)} m/s`);
    assert.ok(off > 0 && off < 0.7, `to ${speed} m/s: she is off ${off.toFixed(2)} s after it`);
    assert.ok(most < speed + 1.15, `to ${speed} m/s: she runs after it at ${most.toFixed(2)} m/s`);
    told.push(`to ${speed} m/s: off after ${off.toFixed(2)} s, ${most.toFixed(2)} m/s at the most`);
  }
  t.diagnostic(told.join('; '));
});

test('trail dog follow: turned across the trail she walks forward, and her stride does not run back where that takes her a little back along it', (t) => {
  const p = [0, 0, 0];
  let across = 0;
  let under = 0;
  // stops from 3 to 8 m/s, slowing by 3 to 6 m/s^2, with the camera on the far side of the bike from her
  for (let speed = 3; speed <= 8; speed++) {
    for (let brake = 3; brake <= 6; brake++) {
      const at = { s: 100, speed };
      const w = scripted(() => at, { tune: { ...FOLLOW, ...PLAIN } });
      w.dog.setSlot({ gap: TUNE.gap, side: 0.45, wander: false });
      w.run(3, () => (at.s += at.speed * DT));
      w.dog.setSlot({ gap: TUNE.gap, side: 0.45 });
      let phase = w.st.phase;
      let s = w.st.s;
      w.run(8, () => {
        at.speed = Math.max(at.speed - brake * DT, 0);
        at.s += at.speed * DT;
        course.toWorld(at.s + 1, -3, p);
        w.dog.setAvoid(0, p[0], p[1] + 1.2, p[2], 0.8);
        const turn = w.st.phase - phase - Math.round(w.st.phase - phase);
        // forward by where she faces, and back along the trail
        if (w.st.speed > 0.1) {
          if (w.st.s < s) under++;
          across++;
          assert.ok(turn >= 0, `from ${speed} m/s by ${brake} m/s^2: her stride runs back by ${(-turn).toFixed(3)} at ${w.st.speed.toFixed(2)} m/s forward`);
        }
        phase = w.st.phase;
        s = w.st.s;
      });
    }
  }
  assert.ok(under > 20, `only ${under} frames of ${across} take her back along the trail`);
  t.diagnostic(`${under} of ${across} frames take her back along the trail as she walks forward`);
});

test('trail dog follow: frame times from 1/120 s to a hitch of 0.25 s give the same run within a stride, with no jump', (t) => {
  // off the line, up to 7 m/s, down the trail, braked to a stop
  const at = (time) => {
    const a = Math.min(time, 5);
    const c = Math.max(0, Math.min(time - 5, 9));
    const b = Math.max(0, Math.min(time - 14, 3.5));
    return { s: 20 + 0.7 * a * a + 7 * c + 7 * b - b * b, speed: time < 5 ? 1.4 * a : time < 14 ? 7 : 7 - 2 * b };
  };
  const ends = {};
  const plans = {
    'at 1/60': () => DT,
    'at 1/120': () => 1 / 120,
    'at 1/30': () => 1 / 30,
    'with a hitch of 0.25 s every 30 frames': (i) => (i % 30 === 29 ? 0.25 : DT),
    'with a hitch of 0.1 s every 5 frames': (i) => (i % 5 === 4 ? 0.1 : DT),
    'at 0.25 s a frame': () => 0.25,
  };
  for (const [name, step] of Object.entries(plans)) {
    const w = scripted(at, { seed: 9 });
    w.dog.setSlot({ gap: 1.9, side: 0.45, wander: false });
    let widest = 0;
    for (let i = 0; w.time < 24; i++) {
      w.frame(step(i));
      if (w.time > 6 && w.time < 14) widest = Math.max(widest, Math.abs(w.st.gap - TUNE.gap));
    }
    ends[name] = { s: w.st.s, d: w.st.d, mode: w.st.mode, widest, down: w.m.down, up: w.m.up };
    assert.equal(w.st.mode, 'sit', name);
    assert.ok(widest < 0.6, `${name}: ${widest.toFixed(2)} m off her slot at speed`);
    assert.ok(w.m.gap < 4 && w.m.least > 0.3, `${name}: gap ${w.m.least.toFixed(2)} to ${w.m.gap.toFixed(2)} m`);
  }
  const base = ends['at 1/60'];
  for (const [name, e] of Object.entries(ends)) assert.ok(Math.abs(e.s - base.s) < 0.25 && Math.abs(e.d - base.d) < 0.05, `${name}: she ends ${Math.abs(e.s - base.s).toFixed(3)} m from where 1/60 puts her`);
  t.diagnostic(Object.entries(ends).map(([name, e]) => `${name}: ends at ${e.s.toFixed(2)} m, within ${e.widest.toFixed(2)} m of her slot`).join('; '));
});

test('trail dog follow: the ground under her is the drawn ground, the planks on the bridge, and the roots and rocks where the tyres cross them', () => {
  const dog = createFollow({ course, scatter });
  const out = [0, 0, 0];
  const lane = [0, 0];
  // on the wheel line her paws get the section the physics rides
  let worst = 0;
  for (let s = 5; s < 700; s += 0.37) if (s < 431 || s > 439) worst = Math.max(worst, Math.abs(dog.surface(s, 0, out)[0] - sectionAt(course, s)));
  assert.ok(worst < 0.012, `${(worst * 1000).toFixed(1)} mm off the drawn section on the wheel line`);
  for (const d of [-0.3, 0, 0.44]) assert.ok(Math.abs(dog.surface(435, d, out)[0] - course.macro(435)) < 1e-4, 'the plank tops across the deck');
  assert.ok(dog.surface(435, 0.6, out)[0] < course.macro(435) - 0.3, 'and the brook beside it');
  // the lane: single file through the rocks and over the bridge, wide on plain trail, off every trunk and stone
  assert.ok(dog.lane(326, lane).every((v) => v < 0.06) && dog.lane(435, lane).every((v) => v < 0.33) && dog.lane(150, lane).every((v) => v > 0.6));
  for (let s = 0; s < 712; s += 0.25) assert.ok(dog.lane(s, lane).every((v) => v >= 0 && v <= TUNE.lane + 1e-6));
  const near = [0, 0];
  let tight = Infinity;
  const { colliders } = scatter;
  for (let i = 0; i < colliders.length; i += 3) {
    course.fromWorld(colliders[i], colliders[i + 1], near);
    if (Math.abs(near[1]) > 2 || near[0] < 0 || near[0] > 712) continue;
    dog.lane(near[0], lane);
    tight = Math.min(tight, Math.abs(near[1]) - colliders[i + 2] - (near[1] < 0 ? lane[0] : lane[1]));
  }
  assert.ok(tight >= TUNE.bark - 0.01, `the lane ends ${tight.toFixed(3)} m short of the nearest bark or boulder`);
  // prepare fills the same cache a row at a time
  const other = createFollow({ course });
  let steps = 0;
  for (const share of other.prepare()) {
    assert.ok(share > 0 && share <= 1);
    steps++;
  }
  assert.ok(steps > 5);
  assert.equal(other.surface(326.3, 0.05, [0, 0, 0])[0], createFollow({ course }).surface(326.3, 0.05, [0, 0, 0])[0]);
});

// ------------------------------------------------------------------ no two strides alike

const spread = (a) => {
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
  let near = 0, ab = 0;
  for (let i = 1; i < a.length; i++) {
    near += Math.abs(a[i] - a[i - 1]) / (a.length - 1);
    ab += ((a[i] - mean) * (a[i - 1] - mean)) / (a.length - 1);
  }
  return { mean, sd, cv: sd / mean, near: near / mean, next: ab / (sd * sd || 1), range: Math.max(...a) - Math.min(...a) };
};

test('trail dog follow: no two strides are alike: each has its own length, near its neighbours, and her slot and her pace wander, all by her seed', (t) => {
  // a steady bike on the open trail before the rock garden, so what changes is hers: the ground each stride covers, how far behind she runs and how far to the side
  const ride = (seed, tune = null) => {
    const w = scripted(steady(100, 7), { seed, tune, withScatter: true });
    if (tune) w.dog.setSlot({ wander: false });
    w.run(6);
    const strides = [], gaps = [], out = [], speeds = [];
    let last = w.st.phase, from = w.st.travel;
    w.run(24, () => {
      if (w.st.phase < last - 0.5) {
        strides.push(w.st.travel - from);
        from = w.st.travel;
      }
      last = w.st.phase;
      gaps.push(w.st.gap);
      out.push(Math.abs(w.st.d));
      speeds.push(w.st.speed);
    });
    return { strides, gaps, out, speeds };
  };
  const runs = [1, 2, 3].map((seed) => ride(seed));
  for (const [i, r] of runs.entries()) {
    const s = spread(r.strides), g = spread(r.gaps), o = spread(r.out), v = spread(r.speeds);
    // a spread of 6 to 12 % is the aim
    assert.ok(s.cv > 0.04 && s.cv < 0.14, `seed ${i + 1}: strides spread ${(100 * s.cv).toFixed(1)} % about ${s.mean.toFixed(2)} m`);
    assert.ok(s.near > 0.02, `seed ${i + 1}: neighbouring strides differ ${(100 * s.near).toFixed(1)} %`);
    assert.ok(s.next > 0.15, `seed ${i + 1}: a stride is like the one before it (${s.next.toFixed(2)}), not drawn afresh`);
    // some decimetres of wander, and the way round behind the rear wheel when she changes sides
    assert.ok(g.range > 0.25 && g.range < 2.5, `seed ${i + 1}: her place behind the bike wanders over ${g.range.toFixed(2)} m`);
    assert.ok(o.range > 0.1, `seed ${i + 1}: her place to the side wanders over ${o.range.toFixed(2)} m`);
    assert.ok(v.sd > 0.05 && v.range < 3.5, `seed ${i + 1}: her speed changes by ${v.sd.toFixed(2)} m/s about the bike's, ${v.range.toFixed(2)} at the most`);
    if (i === 0) t.diagnostic(`seed 1: strides ${s.mean.toFixed(2)} m cv ${(100 * s.cv).toFixed(1)} %, neighbours ${(100 * s.near).toFixed(1)} %, like the last ${s.next.toFixed(2)}; gap over ${g.range.toFixed(2)} m, side over ${o.range.toFixed(2)} m, speed sd ${v.sd.toFixed(2)}`);
  }
  assert.equal(differs(ride(1).strides, runs[0].strides), -1, 'the same seed runs the same strides');
  assert.notEqual(differs(runs[0].strides, runs[1].strides), -1, 'another seed runs other strides');
  // with her variation and her whims off, on one side of the bike, her strides change only with the bends of the trail: less than half as much
  const same = spread(ride(1, PLAIN).strides);
  assert.ok(same.cv < 0.035 && runs.every((r) => spread(r.strides).cv > 2 * same.cv), `without variation her strides spread ${(100 * same.cv).toFixed(2)} %`);
});

test('trail dog follow: wandering she keeps to the tread, clear of the bike, the trunks and the camera, crosses behind the bike now and then, and still times her strides to the lip', (t) => {
  let crossings = 0;
  const seen = new Set(), done = new Set();
  for (const seed of [1, 2, 3]) {
    // the real bike from before the ledge: the meter holds her to her lane every frame
    const w = rig({ cruise: 7, at: 470, seed });
    let side = 0, launch = null, was = false;
    w.run(40, () => {
      const now = w.st.d > 0.15 ? 1 : w.st.d < -0.15 ? -1 : side;
      if (side && now !== side) crossings++;
      side = now;
      seen.add(w.st.lookAt);
      if (w.st.event) done.add(w.st.event);
      if (w.st.leap.on && !was) launch = w.st.phase;
      was = w.st.leap.on;
    });
    w.check(`seed ${seed}`);
    assert.equal(w.st.leap.count, 1, `seed ${seed}: one leap down the ledge`);
    let off = launch - TUNE.leap.phase[0];
    off -= Math.round(off);
    assert.ok(off > -0.1 && off < 0.14, `seed ${seed}: she pushes off at phase ${launch.toFixed(2)}`);
  }
  assert.ok(crossings >= 1, `she crosses behind the bike ${crossings} times in three rides of 40 s`);
  assert.ok(seen.size >= 4, `she looks at ${[...seen].join(', ')}`);
  assert.ok(done.size >= 2, `her happy moments: ${[...done].join(', ')}`);
  t.diagnostic(`crossings ${crossings}; looks ${[...seen].join(' ')}; events ${[...done].join(' ')}`);
});

// ------------------------------------------------------------------ her looks and the slope under her

test('trail dog follow: at a stop she looks at a camera in front of her often, and at one behind her no more than at the woods', (t) => {
  const share = (ahead) => {
    let on = 0, n = 0;
    for (const seed of [1, 2, 3]) {
      const w = scripted(() => ({ s: 100, speed: 0, phase: 'settling' }), { seed });
      const put = () => w.dog.setAvoid(0, w.st.x + ahead * Math.cos(w.st.heading) + 1.5 * Math.sin(w.st.heading), w.st.y + 1, w.st.z - ahead * Math.sin(w.st.heading) + 1.5 * Math.cos(w.st.heading), 0.5);
      w.run(5, put);
      w.run(90, () => {
        put();
        if (w.st.lookAt === 'camera') on++;
        n++;
      });
      assert.equal(w.st.mode, 'sit');
    }
    return on / n;
  };
  const front = share(3), back = share(-3);
  assert.ok(front > 0.2 && back < 0.15 && back < 0.6 * front, `waiting she looks at a camera in front of her ${(100 * front).toFixed(0)} % of the time, at one behind her ${(100 * back).toFixed(0)} %`);
  t.diagnostic(`waiting: a camera in front of her ${(100 * front).toFixed(0)} % of the time, one behind her ${(100 * back).toFixed(0)} %`);
});

test('trail dog follow: the slope she runs on is that between her fore and her hind paws: no plank, ridge or root on the trail pitches her about in a frame', (t) => {
  const all = []; // rad it is off the middle of its neighbouring frames, twice over
  for (const v of [5, 7]) {
    const w = scripted(steady(20, v), { tune: PLAIN });
    let a = w.st.slope, b = a;
    w.run(690 / v, () => {
      if (!w.st.leap.on) all.push(Math.abs(w.st.slope - 2 * b + a));
      a = b;
      b = w.st.slope;
    });
  }
  const most = Math.max(...all);
  t.diagnostic(`the slope under her goes ${most.toFixed(3)} rad off its way in a frame at the most`);
  assert.ok(most < 0.04, `the slope under her jumps by ${most.toFixed(3)} rad in a frame`);
});

// ------------------------------------------------------------------ cost

// Runs in its own process: the heap of a test run is shared with everything else it has loaded.
function heapPerCall() {
  const code = `
    import { createCourse } from ${JSON.stringify(new URL('../src/trail/course.js', import.meta.url).href)};
    import { buildScatter } from ${JSON.stringify(new URL('../src/trail/scatter.js', import.meta.url).href)};
    import { createFollow } from ${JSON.stringify(new URL('../src/trail/dog/follow.js', import.meta.url).href)};
    const course = createCourse();
    const scatter = buildScatter(course);
    function count(fn) {
      for (let i = 0; i < 30000; i++) fn(i);
      const calls = 4000;
      let least = Infinity;
      for (let run = 0; run < 7; run++) {
        const before = process.memoryUsage().heapUsed;
        for (let i = 0; i < calls; i++) fn(i);
        const grown = process.memoryUsage().heapUsed - before;
        if (grown >= 0 && grown < least) least = grown;
      }
      return least / calls;
    }
    // a bike on a stretch of trail, round and round, with the camera 4 m behind it and 0.85 m up, as the low chase is
    const make = (from, to, speed, phase) => {
      const dog = createFollow({ course, scatter });
      for (const p of dog.prepare()) void p;
      const n = Math.max(1, Math.round(((to - from) / Math.max(speed, 0.01)) * 60));
      const track = new Float64Array(n);
      const cam = new Float64Array(n * 3);
      const p = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        track[i] = from + (speed * i) / 60;
        course.toWorld(track[i] - 4, 0, p);
        cam.set([p[0], p[1] + 0.85, p[2]], i * 3);
      }
      return { dog, track, cam, n, bike: { s: from, speed, phase, lean: 0, air: false } };
    };
    const cases = { riding: make(100, 420, 7, 'riding'), sitting: make(300, 300, 0, 'finished'), heeling: make(40, 60, 1, 'riding') };
    const bytes = {};
    const modes = [];
    const out = [0, 0, 0];
    for (const [name, w] of Object.entries(cases)) {
      bytes[name] = count((i) => {
        const k = i % w.n;
        w.bike.s = w.track[k];
        w.dog.avoid[0] = w.cam[k * 3];
        w.dog.avoid[1] = w.cam[k * 3 + 1];
        w.dog.avoid[2] = w.cam[k * 3 + 2];
        w.dog.avoid[3] = 0.8;
        w.dog.update(1 / 60, w.bike);
      });
      modes.push(w.dog.state.mode);
    }
    bytes.surface = count((i) => cases.riding.dog.surface(100 + (i % 3000) * 0.1, ((i % 7) - 3) * 0.1, out));
    const w = cases.riding;
    w.dog.avoid[3] = 0;
    const t0 = performance.now();
    for (let i = 0; i < 100000; i++) {
      w.bike.s = w.track[i % w.n];
      w.dog.update(1 / 60, w.bike);
    }
    console.log(JSON.stringify({ bytes, us: (performance.now() - t0) / 100, modes }));
  `;
  // compiled on this thread, so a measure never runs on code still waiting for the optimiser
  return JSON.parse(execFileSync(process.execPath, ['--no-concurrent-recompilation', '--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail dog follow: an update allocates nothing after warm-up and takes a few microseconds', (t) => {
  const r = heapPerCall();
  assert.deepEqual(r.modes, ['gallop', 'sit', 'walk']);
  // one boxed number per call would be 16 bytes; a lap of the stretch places her once, which may allocate
  for (const [name, b] of Object.entries(r.bytes)) assert.ok(b < 2, `${name}: ${b.toFixed(2)} bytes per call`);
  assert.ok(r.us < 60, `${r.us.toFixed(1)} microseconds an update`);
  t.diagnostic(`bytes per call: ${Object.entries(r.bytes).map(([k, b]) => `${k} ${b.toFixed(2)}`).join(', ')}; ${r.us.toFixed(1)} microseconds an update`);
});

// ------------------------------------------------------------------ the whole ride

test('trail dog follow, slow: whole rides at cruise 5, 7 and 9 with her behind the bike from the start line to the field', { skip: SLOW }, (t) => {
  for (const cruise of [5, 7, 9]) {
    for (const aspect of [16 / 9, 390 / 844]) {
      const w = rig({ cruise, aspect });
      const what = `cruise ${cruise}, ${aspect > 1 ? 'landscape' : 'portrait'}`;
      w.until(() => w.bike.phase === 'finished', 200, `${what}: the ride`);
      w.until(() => w.st.mode === 'sit', 6, `${what}: she sits by the bike in the field`);
      w.run(2);
      assert.deepEqual(w.events, ['spawn', 'release', 'finish'], what);
      assert.ok(w.bike.s > 711.5 && w.bike.s < 712, `${what}: the ride still ends at ${w.bike.s.toFixed(2)} m`);
      assert.equal(w.st.placed, 1, `${what}: never put back`);
      assert.equal(w.st.leap.count, 1, `${what}: one leap, at the ledge`);
      assert.ok(Math.abs(Math.abs(w.st.d) - TUNE.sit.side) < 0.03 && w.st.gap > 0.4 && w.st.gap < 0.7, `${what}: sits ${w.st.d.toFixed(2)} m out, ${w.st.gap.toFixed(2)} m behind the rear axle`);
      w.check(what);
      assert.ok(w.m.gap < 4.5 && w.m.speed <= TUNE.top + 0.5, `${what}: ${w.m.gap.toFixed(2)} m behind at the most, ${w.m.speed.toFixed(2)} m/s`);
      assert.ok(w.m.changes.length <= 24, `${what}: ${w.m.names()}`);
      assert.ok(w.m.seconds.gallop > 0.8 * w.time - 12, `${what}: mostly at a gallop`);
      t.diagnostic(`${what}: gap ${w.m.least.toFixed(2)} to ${w.m.gap.toFixed(2)} m, ${w.m.speed.toFixed(2)} m/s, ${w.m.down.toFixed(1)} to ${w.m.up.toFixed(1)} m/s^2, bike ${w.bikeLeast.toFixed(2)} m, trunks ${w.treeLeast.toFixed(2)} m, camera ${w.camLeast.toFixed(2)} m, ${w.m.changes.length} gait changes`);
    }
  }
});

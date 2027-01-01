// The automatic rider on the Sap Run course with the real physics: one full run in every test run, and the
// wide sweep of seeds, speeds, rider masses and frame times when TRAIL_SLOW=1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { FORK, WHEEL } from '../src/spec.js';
import { createCourse } from '../src/trail/course.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession } from '../src/trail/session.js';
import { createPose } from '../src/trail/pose.js';
import { FRAME_DT, lcg, isFiniteState } from './helpers.mjs';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const RUN_TIME = 111; // s from the release of the brakes to the finish event at seed 7 and cruise 7, as the plan has it; 109.2 s is measured on this course and physics
const EVENTS = ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'finish'];
const DEG = Math.PI / 180;
// m a tyre may be off the ground: 0.3 m of ledge leaves 0.23 m under it; elsewhere the rollers at cruise 9 give 0.15 m, and without the body-movement couple seed 7 gets to 0.31 m off a rock
const LIFT = { ledge: 0.25, on: 0.2, off: 0.35 };
const LEDGE = { height: 0.1, before: 0.5, after: 4 }; // a step this high counts as a ledge, from this far before it to this far after

const worlds = new Map();
function world(seed) {
  if (!worlds.has(seed)) {
    const course = createCourse({ seed });
    worlds.set(seed, { course, points: course.profilePoints() });
  }
  return worlds.get(seed);
}

function setup({ seed = 7, cruise = 7, assist = true, riderMass = 80, at = 0 } = {}) {
  const { course, points } = world(seed);
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  sim.controls.riderMass = riderMass;
  const rider = createRider({ sim, course });
  rider.cruise = cruise;
  rider.assist = assist;
  const session = createSession({ sim, course, rider });
  const pose = createPose({ sim, course });
  const events = [];
  for (const name of EVENTS) session.on(name, (data) => events.push({ name, ...data }));
  const intent = { brake: false, pedal: false, held: false };
  session.spawn({ at });
  pose.snap();
  return { course, points, sim, rider, session, pose, events, intent };
}

// The distance from (x, y) to the ground polyline, over the points within reach of x.
function clearance(points, x, y, reach = 0.9) {
  let lo = 0;
  let hi = points.length / 2 - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (points[m * 2] <= x - reach) lo = m;
    else hi = m;
  }
  let best = Infinity;
  for (let i = lo; i < points.length / 2 - 1 && points[i * 2] <= x + reach; i++) {
    const ax = points[i * 2];
    const ay = points[i * 2 + 1];
    const bx = points[i * 2 + 2] - ax;
    const by = points[i * 2 + 3] - ay;
    const span = bx * bx + by * by;
    const u = span > 0 ? Math.min(Math.max(((x - ax) * bx + (y - ay) * by) / span, 0), 1) : 0;
    best = Math.min(best, Math.hypot(x - ax - u * bx, y - ay - u * by));
  }
  return best;
}

// One run to the finish event, then two seconds for the finish brake. dtOf(i) gives the frame time; each(w) runs before every frame.
function ride(w, { seconds = 260, dtOf = null, each = null } = {}) {
  const { sim, session, pose, rider } = w;
  const t = sim.telemetry;
  // lift: the most a tyre is off the ground away from a ledge; liftLedge: the same at a ledge
  const rec = { finite: true, contacts: 0, forkBottom: 0, leanMax: 0, speedMax: 0, momentMax: 0, lift: 0, liftAt: 0, liftLedge: 0, faults: sim.faults };
  const ledges = w.course.steps.filter((st) => st.h >= LEDGE.height);
  const wheels = [[sim.poses.frontWheel.p, WHEEL.front.tyreRadius], [sim.poses.rearWheel.p, WHEEL.rear.tyreRadius]];
  let time = 0;
  let after = 0;
  for (let i = 0; time < seconds && after < 2; i++) {
    const dt = dtOf ? dtOf(i) : FRAME_DT;
    if (each) each(w, i);
    session.beforeStep(dt, w.intent);
    sim.step(dt);
    const p = pose.update(dt, false);
    time += dt;
    if (session.phase === 'finished') after += dt;
    if (!isFiniteState(sim) || !p.matrix.every(Number.isFinite)) rec.finite = false;
    if (t.contactCount > 0) rec.contacts++;
    if (t.forkTravel > FORK.travel - 0.002) rec.forkBottom++;
    rec.leanMax = Math.max(rec.leanMax, Math.abs(p.lean));
    rec.speedMax = Math.max(rec.speedMax, t.speed);
    rec.momentMax = Math.max(rec.momentMax, Math.abs(rider.state.moment));
    for (const [hub, radius] of wheels) {
      const gap = clearance(w.points, hub[0], hub[1]) - radius;
      if (ledges.some((st) => hub[0] > st.s - LEDGE.before && hub[0] < st.s + LEDGE.after)) rec.liftLedge = Math.max(rec.liftLedge, gap);
      else if (gap > rec.lift) {
        rec.lift = gap;
        rec.liftAt = hub[0];
      }
    }
  }
  rec.phase = session.phase;
  rec.rest = rider.state.s;
  rec.clock = session.clock;
  rec.faults = sim.faults - rec.faults;
  rec.events = w.events.map((e) => e.name).join(' ');
  return rec;
}

const clean = (r) => r.phase === 'finished' && r.events === 'spawn release finish' && Math.abs(r.rest - 712) < 0.2 && r.faults === 0 && r.contacts === 0 && r.finite;
const brief = (r) => JSON.stringify({ phase: r.phase, rest: +r.rest.toFixed(2), clock: +r.clock.toFixed(1), events: r.events, faults: r.faults, contacts: r.contacts, forkBottom: r.forkBottom });

// ------------------------------------------------------------------ quick

test('trail ride: seed 7 at cruise 7 rides the whole course and stops at the finish', () => {
  const w = setup();
  const r = ride(w);
  assert.equal(r.phase, 'finished', brief(r));
  assert.equal(r.events, 'spawn release finish', 'no stall, push, crash or respawn on the way');
  assert.ok(Math.abs(r.rest - 712) < 0.2, `comes to rest within 0.2 m of 712 m: ${r.rest.toFixed(3)}`);
  assert.equal(r.faults, 0, 'no solver fault');
  assert.equal(r.contacts, 0, 'nothing but the tyres touches the ground');
  assert.ok(r.finite, 'state and pose matrix stay finite');
  const finish = w.events.find((e) => e.name === 'finish');
  assert.ok(Math.abs(finish.time - RUN_TIME) < 0.03 * RUN_TIME, `run time within 3 percent of ${RUN_TIME} s: ${finish.time.toFixed(2)}`);
  assert.equal(finish.total, finish.time);
  assert.equal(finish.respawns, 0);
  assert.ok(Math.abs(finish.s - 712) < 0.5 && finish.s >= 700);
  // the bends are ridden at 25 degrees; the low-pass keeps the drawn lean under that and far from its limit
  assert.ok(r.leanMax > 20 * DEG && r.leanMax < 30 * DEG, `largest lean ${(r.leanMax / DEG).toFixed(1)} degrees`);
  assert.ok(r.speedMax < 7 + 0.75, `the speed hold keeps to the cruise: ${r.speedMax.toFixed(2)} m/s`);
  assert.ok(r.momentMax <= 250, 'the couple stays inside its cap');
  assert.ok(r.lift < LIFT.on, `the tyres stay within ${LIFT.on} m of the ground: ${r.lift.toFixed(3)} m at ${r.liftAt.toFixed(1)} m`);
  assert.ok(r.liftLedge > 0.1 && r.liftLedge < LIFT.ledge, `and drop off the ledge ${r.liftLedge.toFixed(3)} m clear of it`);
  assert.equal(w.session.station, w.course.stations[w.course.stations.length - 1], 'every station was passed');
});

test('trail ride: the rider follows the speed schedule, the boost and the rough floor', () => {
  const w = setup({ cruise: 5 });
  const { sim, rider, session, course, intent } = w;
  const seen = { rough: 0, smooth: 0, boost: 0 };
  const inRough = (s) => course.features.some((f) => (f.type === 'roots' || f.type === 'rocks') && s >= f.x0 - 3 && s <= f.x1 + 1);
  for (let i = 0; i < 20 * 60; i++) {
    intent.pedal = i >= 14 * 60;
    session.beforeStep(FRAME_DT, intent);
    if (session.phase === 'riding') {
      const { s, target, limit } = rider.state;
      assert.equal(s, 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]));
      assert.ok(Math.abs(limit - course.speedLimit(s + 0.3 * sim.telemetry.speed)) < 1e-9, 'the limit is the course schedule, read 0.3 s ahead');
      if (intent.pedal) {
        seen.boost++;
        assert.equal(target, Math.min(7, limit), 'Pedal adds 2 m/s');
      } else if (inRough(s)) {
        seen.rough++;
        assert.equal(target, Math.min(6, limit), 'at least 6 m/s is carried through roots and rocks');
      } else {
        seen.smooth++;
        assert.equal(target, Math.min(5, limit));
      }
    }
    sim.step(FRAME_DT);
  }
  assert.ok(seen.rough > 20 && seen.smooth > 200 && seen.boost > 200, JSON.stringify(seen));
  assert.ok(sim.telemetry.speed > 6, 'the boost is ridden, not only asked for');
  rider.cruise = 9;
  session.beforeStep(FRAME_DT, intent);
  assert.equal(rider.state.target, Math.min(9.5, rider.state.limit), 'a boost never asks for more than 9.5 m/s');
  rider.cruise = 6;
  assert.equal(rider.cruise, 9, 'only 5, 7 and 9 are cruise speeds');
});

test('trail ride: Brake stops the bike on the levers of the plan and the rider does not pedal against it', () => {
  const w = setup();
  const { sim, session, intent } = w;
  const c = sim.controls;
  for (let i = 0; i < 6 * 60; i++) {
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
  }
  assert.ok(sim.telemetry.speed > 5);
  intent.brake = true;
  for (let i = 0; i < 6 * 60; i++) {
    session.beforeStep(FRAME_DT, intent);
    assert.deepEqual([c.brakeFront, c.brakeRear], [0.3, 0.8]);
    // the drive torque is taken off at 400 N m per second; after that only the torque that levels the cranks is left
    if (i >= 12) assert.ok(Math.abs(c.crankTorque) <= 4, `crank torque ${c.crankTorque}`);
    sim.step(FRAME_DT);
  }
  assert.ok(Math.abs(sim.telemetry.speed) < 0.05, 'stopped');
  assert.equal(session.phase, 'riding', 'a stop by the owner is no stall');
  intent.brake = false;
  for (let i = 0; i < 4 * 60; i++) {
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
  }
  assert.ok(sim.telemetry.speed > 2, 'rides on by itself after the release');
  assert.equal(w.events.map((e) => e.name).join(' '), 'spawn release');
});

test('trail ride: the body-movement couple is a pure couple with a switch, and lets go while the owner holds the bike', () => {
  const w = setup({ at: 300 });
  const { sim, rider, session, intent } = w;
  const made = [];
  const removed = [];
  const add = sim.addForce;
  const remove = sim.removeForce;
  sim.addForce = (options) => {
    const handle = add(options);
    made.push(handle);
    return handle;
  };
  sim.removeForce = (handle) => {
    removed.push(handle);
    remove(handle);
  };
  const frames = (n) => {
    for (let i = 0; i < n; i++) {
      session.beforeStep(FRAME_DT, intent);
      sim.step(FRAME_DT);
    }
  };
  frames(8 * 60);
  assert.equal(made.length, 2, 'two forces, added once');
  const [a, b] = made;
  assert.deepEqual([a.body, b.body, a.point, b.point], ['frame', 'frame', [0.5, 0, 0], [-0.5, 0, 0]]);
  let peak = 0;
  for (let i = 0; i < 4 * 60; i++) {
    session.beforeStep(FRAME_DT, intent);
    assert.deepEqual([a.force[0], a.force[2], b.force[0], b.force[2]], [0, 0, 0, 0], 'vertical forces only');
    assert.equal(a.force[1], -b.force[1], 'equal and opposite: no net force');
    const pitch = 2 * Math.atan2(sim.base.q[2], sim.base.q[3]);
    assert.ok(Math.abs(a.force[1] * 2 * 0.5 * Math.max(0.3, Math.cos(pitch)) - rider.state.moment) < 1e-9, 'state.moment is the moment applied');
    assert.ok(Math.abs(rider.state.moment) <= 250);
    peak = Math.max(peak, Math.abs(rider.state.moment));
    sim.step(FRAME_DT);
  }
  assert.ok(peak > 20, `the couple works in the rock section: peak ${peak.toFixed(0)} N m`);

  // the owner takes hold: gone within 0.3 s, back within 0.3 s of letting go
  intent.held = true;
  frames(19);
  assert.ok(rider.state.moment === 0 && a.force[1] === 0 && b.force[1] === 0);
  frames(30);
  assert.ok(rider.state.moment === 0);
  intent.held = false;
  frames(19);
  assert.ok(rider.state.moment !== 0);

  // the switch
  rider.assist = false;
  frames(19);
  assert.ok(rider.state.moment === 0 && a.force[1] === 0 && b.force[1] === 0);
  rider.assist = true;
  frames(19);
  assert.ok(rider.state.moment !== 0);
  assert.equal(made.length, 2);

  // arming again without a reset must not leave the old pair pushing on the frame
  rider.arm();
  assert.ok(removed.includes(a) && removed.includes(b));
  frames(2);
  assert.equal(made.length, 4);
});

test('trail ride: with the couple switched off from the start the rider adds no force', () => {
  const w = setup({ assist: false });
  const { sim, rider, session, intent } = w;
  let count = 0;
  const add = sim.addForce;
  sim.addForce = (options) => {
    count++;
    return add(options);
  };
  for (let i = 0; i < 5 * 60; i++) {
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
    assert.equal(rider.state.moment, 0);
  }
  assert.equal(count, 0);
});

test('trail ride: with Auto off the rider hands the controls over free and leaves them alone', () => {
  const w = setup();
  const { sim, rider, session, intent } = w;
  const c = sim.controls;
  for (let i = 0; i < 30 * 60 && !(c.brakeRear > 0.05); i++) {
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
  }
  assert.ok(c.brakeRear > 0.05, 'holding 7 m/s on the brakes');
  rider.auto = false;
  assert.deepEqual([c.brakeFront, c.brakeRear, c.crankTorque], [0, 0, 0]);
  c.brakeRear = 0.37;
  c.crankTorque = 11;
  rider.update(FRAME_DT, intent);
  assert.deepEqual([c.brakeFront, c.brakeRear, c.crankTorque], [0, 0.37, 11]);
  assert.deepEqual([rider.state.torque, rider.state.pedal], [0, 0]);
  assert.ok(rider.state.limit > 0 && rider.state.s > 0, 'the readout still gets the schedule');
});

// What a frame of the ride leaves on the heap, counted in a process of its own: in a shared one other tests store
// text in sim.controls, after which every number written there is boxed, whoever writes it.
function heapPerCall() {
  const src = (path) => JSON.stringify(new URL(path, import.meta.url).href);
  const code = `
    import { createBikeSim } from ${src('../src/physics/bike-sim.js')};
    import { createCourse } from ${src('../src/trail/course.js')};
    import { createProfileTerrain } from ${src('../src/trail/profile-terrain.js')};
    import { createRider } from ${src('../src/trail/rider.js')};
    import { createSession } from ${src('../src/trail/session.js')};
    import { createPose } from ${src('../src/trail/pose.js')};
    const DT = 1 / 60;
    const course = createCourse({ seed: 7 });
    const points = course.profilePoints();
    // every input the owner has: riding alone, Brake, Pedal, a hand on the bike
    const intents = [[false, false, false], [true, false, false], [false, true, false], [false, false, true]].map(([brake, pedal, held]) => ({ brake, pedal, held }));
    function make(at) {
      const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
      sim.controls.riderMass = 80;
      const rider = createRider({ sim, course });
      const session = createSession({ sim, course, rider });
      const pose = createPose({ sim, course });
      session.spawn({ at });
      for (let i = 0; i < 600; i++) {
        session.beforeStep(DT, intents[0]);
        sim.step(DT);
        pose.update(DT, false);
      }
      return { sim, rider, session, pose };
    }
    // three of each: with a single one the closures are compiled for that one alone and hide what would be boxed
    const made = [make(114), make(300), make(496)];
    const w = made[1];
    // the state is frozen between calls, so a tiny step keeps every branch of a riding frame in play
    function count(fn) {
      for (let i = 0; i < 20000; i++) fn(i);
      const calls = 4000;
      let least = Infinity;
      for (let run = 0; run < 7; run++) {
        const before = process.memoryUsage().heapUsed;
        for (let i = 0; i < calls; i++) fn(i);
        const grown = process.memoryUsage().heapUsed - before;
        // a collection in the middle of a run makes it negative; such a run says nothing
        if (grown >= 0 && grown < least) least = grown;
      }
      return least / calls;
    }
    const rider = count((i) => w.rider.update(1e-6, intents[i & 3]));
    const session = count((i) => w.session.beforeStep(1e-6, intents[i & 3]));
    const pose = count((i) => w.pose.update(1e-6, (i & 3) === 3));
    // the pose again over a ride played back into the sim's own arrays: the wheels cross knots, features and chunks as they do in a frame
    const m = made[0];
    const FRAMES = 3000;
    const tape = new Float64Array(FRAMES * 5);
    const rear = m.sim.poses.rearWheel.p;
    const front = m.sim.poses.frontWheel.p;
    for (let i = 0; i < FRAMES; i++) {
      m.session.beforeStep(DT, intents[0]);
      m.sim.step(DT);
      tape.set([rear[0], rear[1], front[0], front[1], m.sim.telemetry.speed], i * 5);
    }
    const play = (i) => {
      const o = (i % FRAMES) * 5;
      rear[0] = tape[o];
      rear[1] = tape[o + 1];
      front[0] = tape[o + 2];
      front[1] = tape[o + 3];
      m.sim.telemetry.speed = tape[o + 4];
    };
    const played = count(play);
    const moving = count((i) => {
      play(i);
      m.pose.update(DT, (i & 7) === 7);
    });
    console.log(JSON.stringify({ phase: w.session.phase, rider, session, pose, played, moving, rode: tape[(FRAMES - 1) * 5] - tape[0], ridden: m.session.phase }));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail ride: rider.update, session.beforeStep and pose.update allocate nothing after warm-up', (t) => {
  const bytes = heapPerCall();
  assert.equal(bytes.phase, 'riding');
  // one boxed number per call would be 16 bytes; reading the heap size itself costs a few hundred bytes per run
  for (const name of ['rider', 'session', 'pose']) assert.ok(bytes[name] < 2, `${name}: ${bytes[name].toFixed(2)} bytes per call`);
  assert.equal(bytes.ridden, 'riding');
  assert.ok(bytes.rode > 250, `the ride played back covers ${bytes.rode.toFixed(0)} m`);
  assert.ok(bytes.moving < 2 && bytes.played < 2, `pose.update on a moving state: ${bytes.moving.toFixed(2)} bytes per call, ${bytes.played.toFixed(2)} for the playing back alone`);
  t.diagnostic(`bytes per call: rider ${bytes.rider.toFixed(2)}, session ${bytes.session.toFixed(2)}, pose ${bytes.pose.toFixed(2)} on a held state and ${bytes.moving.toFixed(2)} over ${bytes.rode.toFixed(0)} m of ride`);
});

// ------------------------------------------------------------------- slow

test('trail ride, slow: 12 seeds at cruise 5, 7 and 9 with the couple on and off all finish clean', { skip: SLOW }, () => {
  const failed = [];
  let runs = 0;
  for (const cruise of [5, 7, 9]) {
    for (const assist of [true, false]) {
      let worstFork = 0;
      let worstLift = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const r = ride(setup({ seed, cruise, assist }));
        runs++;
        if (!clean(r)) failed.push(`seed ${seed} cruise ${cruise} couple ${assist ? 'on' : 'off'}: ${brief(r)}`);
        worstFork = Math.max(worstFork, r.forkBottom);
        worstLift = Math.max(worstLift, r.lift);
        if (cruise < 9 && r.forkBottom > 10) failed.push(`seed ${seed} cruise ${cruise} couple ${assist ? 'on' : 'off'}: fork bottomed on ${r.forkBottom} frames`);
        // the couple keeps the wheels down on every seed; without it only the seed the page ships is held to a figure
        if ((assist || seed === 7) && r.lift >= (assist ? LIFT.on : LIFT.off)) failed.push(`seed ${seed} cruise ${cruise} couple ${assist ? 'on' : 'off'}: a tyre ${r.lift.toFixed(3)} m off the ground at ${r.liftAt.toFixed(1)} m`);
        if (r.liftLedge >= LIFT.ledge) failed.push(`seed ${seed} cruise ${cruise} couple ${assist ? 'on' : 'off'}: a tyre ${r.liftLedge.toFixed(3)} m up at the ledge`);
      }
      console.log(`cruise ${cruise} couple ${assist ? 'on ' : 'off'}: fork bottomed on at most ${worstFork} frames in a run; a tyre at most ${worstLift.toFixed(3)} m off the ground away from the ledge`);
    }
  }
  assert.equal(runs, 72);
  assert.deepEqual(failed, []);
});

test('trail ride, slow: rider masses of 0, 50, 100 and 120 kg finish', { skip: SLOW }, () => {
  for (const riderMass of [0, 50, 100, 120]) {
    const r = ride(setup({ riderMass }));
    assert.ok(clean(r), `${riderMass} kg: ${brief(r)}`);
  }
});

test('trail ride, slow: a run with frame times jittered between 8 and 40 ms finishes', { skip: SLOW }, () => {
  for (const seed of [1, 2, 3]) {
    const random = lcg(seed);
    const r = ride(setup(), { dtOf: () => 0.008 + 0.032 * random() });
    assert.ok(clean(r), `jitter ${seed}: ${brief(r)}`);
  }
});

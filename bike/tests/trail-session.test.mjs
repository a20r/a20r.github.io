// The ride session on the Sap Run course with the real physics: spawn and release, stall and push, crash and
// respawn, the watchdog and the finish. The station, stop-and-release and soak sweeps run when TRAIL_SLOW=1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createCourse } from '../src/trail/course.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession, PHASES, EVENTS } from '../src/trail/session.js';
import { paneTick } from '../src/app/ui/scene-ui.js';
import { FRAME_DT, lcg, isFiniteState } from './helpers.mjs';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const STATIONS = [0, 40, 74, 114, 154, 184, 218, 244, 284, 314, 348, 388, 424, 464, 496, 532, 572, 592, 632, 672, 690];
const STOPPERS = ['roots', 'rocks', 'waterbar', 'wall', 'ripples', 'slab', 'drop', 'bridge'];

let shared = null;
function world() {
  if (!shared) {
    const course = createCourse({ seed: 7 });
    shared = { course, points: course.profilePoints() };
  }
  return shared;
}

function setup({ cruise = 7, assist = true, auto = true, at = 0 } = {}) {
  const { course, points } = world();
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  sim.controls.riderMass = 80;
  const rider = createRider({ sim, course });
  rider.cruise = cruise;
  rider.assist = assist;
  rider.auto = auto;
  const session = createSession({ sim, course, rider });
  const events = [];
  for (const name of EVENTS) if (name !== 'place') session.on(name, (data) => events.push({ name, ...data }));
  const intent = { brake: false, pedal: false, held: false };
  const w = { course, sim, rider, session, events, intent, frames: 0 };
  session.spawn({ at });
  return w;
}

const mid = (w) => 0.5 * (w.sim.poses.rearWheel.p[0] + w.sim.poses.frontWheel.p[0]);
const names = (w) => w.events.map((e) => e.name).join(' ');
const count = (w, name) => w.events.filter((e) => e.name === name).length;
const lastOf = (w, name) => w.events.filter((e) => e.name === name).pop();

function frame(w) {
  w.session.beforeStep(FRAME_DT, w.intent);
  w.sim.step(FRAME_DT);
  w.frames++;
}

// Steps until done(w) is true; fails after the given seconds.
function until(w, done, seconds, what) {
  for (let i = 0; i < seconds * 60; i++) {
    if (done(w)) return;
    frame(w);
  }
  assert.ok(done(w), `${what}: not within ${seconds} s (phase ${w.session.phase}, s ${mid(w).toFixed(1)}, events ${names(w)})`);
}

function frames(w, n) {
  for (let i = 0; i < n; i++) frame(w);
}

// Lifts the bike and tips it nose down past the crash angle: the stand-in for an owner who throws it.
function toss(sim) {
  const p = sim.base.p;
  const pitch = -2.2;
  sim.debug.setBase([p[0], p[1] + 1.2, 0], [0, 0, Math.sin(pitch / 2), Math.cos(pitch / 2)], [sim.base.v[0], 0, 0], [0, 0, 0]);
}

// A capped drag on the frame: pull(v) gives the newtons against the motion. Returns the function that takes it off.
function wedge(w, pull) {
  const handle = w.sim.addForce({ body: 'frame', point: [0, 0, 0] });
  const step = w.sim.step;
  w.sim.step = (dt) => {
    handle.force[0] = -Math.min(Math.max(pull(w.sim.telemetry.speed), -800), 800);
    step(dt);
  };
  return () => {
    w.sim.step = step;
    w.sim.removeForce(handle);
  };
}

// ------------------------------------------------------------------ quick

test('trail session: a spawn holds the bike on the brakes and lets go 0.4 s later', () => {
  const w = setup();
  const { sim, session } = w;
  const c = sim.controls;
  assert.deepEqual(PHASES, ['settling', 'riding', 'pushing', 'tumbling', 'fading', 'finished']);
  assert.deepEqual(w.events, [{ name: 'spawn', station: 0, ahead: false }]);
  assert.equal(session.phase, 'settling');
  assert.equal(session.station, 0);
  assert.equal(session.clock, 0);
  assert.deepEqual([c.brakeFront, c.brakeRear, c.crankTorque], [0.4, 0.6, 0]);
  for (let i = 0; i < 23; i++) {
    frame(w);
    assert.equal(session.phase, 'settling');
    assert.deepEqual([c.brakeFront, c.brakeRear, c.crankTorque], [0.4, 0.6, 0], 'the rider waits for the release');
    assert.equal(session.clock, 0);
  }
  frames(w, 2);
  assert.equal(session.phase, 'riding');
  assert.deepEqual(w.events[1], { name: 'release', station: 0 });
  assert.ok(session.clock > 0 && session.clock <= 2 * FRAME_DT + 1e-12, 'the clock starts at the release');
  frames(w, 60);
  assert.ok(Math.abs(session.clock - (w.frames - 24) * FRAME_DT) <= FRAME_DT + 1e-9);
  assert.ok(sim.telemetry.speed > 0.5, `under way a second later: ${sim.telemetry.speed.toFixed(2)} m/s`);
  assert.equal(names(w), 'spawn release');
  // a frame time that is not a number is ignored
  const clock = session.clock;
  session.beforeStep(NaN, w.intent);
  session.beforeStep(-1, w.intent);
  assert.equal(session.clock, clock);
  // the longest frame the app hands over, the most the sim advances in one step at four times speed, counts in full
  const longest = 320 * sim.fixedDt;
  session.beforeStep(longest, w.intent);
  assert.ok(Math.abs(session.clock - clock - longest) < 1e-12);
  // a longer one counts as 0.2 s, so no single frame runs out the stall timer, the watchdog or the clock
  session.beforeStep(40, w.intent);
  session.beforeStep(Infinity, w.intent);
  assert.ok(Math.abs(session.clock - clock - longest - 0.4) < 1e-12, `the clock went on by ${(session.clock - clock - longest).toFixed(3)} s`);
  assert.equal(session.phase, 'riding');
  assert.equal(names(w), 'spawn release');
});

test('trail session: spawn takes the station at or before a place, the next one with ahead, the last one passed by default', () => {
  const w = setup();
  const { sim, session, course } = w;
  assert.deepEqual([...course.stations], STATIONS, 'the stations of seed 7');
  const at = (options) => {
    session.spawn(options);
    assert.equal(session.phase, 'settling');
    assert.ok(Math.abs(sim.base.p[0] - session.station) < 0.02, 'the bike stands at the station');
    assert.equal(lastOf(w, 'spawn').station, session.station);
    return session.station;
  };
  assert.equal(at({ at: 74 }), 74);
  assert.equal(at({ at: 73.9 }), 40);
  assert.equal(at({ at: -12 }), 0);
  assert.equal(at({ at: 100, ahead: true }), 114);
  assert.equal(lastOf(w, 'spawn').ahead, true);
  assert.equal(at({ at: 5000, ahead: true }), 690, 'nothing lies ahead of the last station');
  assert.equal(at({ at: 60 }), 40);
  assert.equal(at({ at: NaN }), 40, 'no place given: the station the bike last passed');
  until(w, () => mid(w) > 80, 20, 'riding past 74 m');
  assert.equal(session.station, 74, 'stations are counted as they are passed');
  assert.equal(at(), 74);
  assert.equal(at({ ahead: true }), 114);
  assert.equal(at(null), 114, 'no options at all');
  assert.equal(at(undefined), 114);
  assert.equal(at({}), 114);
  assert.equal(count(w, 'respawn'), 0, 'a spawn from outside is no respawn');
});

test('trail session: every one of the 21 stations holds the bike within 20 mm until the release', () => {
  const w = setup();
  const { sim, session } = w;
  let worst = 0;
  for (const station of STATIONS) {
    session.spawn({ at: station });
    for (let i = 0; i < 24 && session.phase === 'settling'; i++) {
      const drift = Math.abs(sim.base.p[0] - station);
      worst = Math.max(worst, drift);
      assert.ok(drift < 0.02, `station ${station}: ${(drift * 1000).toFixed(1)} mm from its place`);
      assert.ok(Math.abs(sim.telemetry.speed) < 0.05, `station ${station}: moving at ${sim.telemetry.speed.toFixed(3)} m/s`);
      frame(w);
    }
    assert.ok(isFiniteState(sim));
  }
  assert.ok(worst > 0, 'the check looked at real positions');
});

test('trail session: a bike stuck for 2 s is pushed with 300 N, then 450 N, and respawns ahead when that fails', () => {
  const w = setup({ at: 40 });
  const { sim, session, course } = w;
  const made = [];
  const removed = [];
  const add = sim.addForce;
  const remove = sim.removeForce;
  until(w, () => mid(w) > 50, 20, 'riding to 50 m');
  // from here on every force added is the session's or the rider's
  const free = wedge(w, (v) => 4000 * v);
  sim.addForce = (options) => {
    const handle = add(options);
    made.push(handle);
    return handle;
  };
  sim.removeForce = (handle) => {
    removed.push(handle);
    remove(handle);
  };
  let stuck = 0;
  until(w, () => {
    if (sim.telemetry.speed >= 0.3) stuck = w.frames + 1;
    return session.phase === 'pushing';
  }, 8, 'the stall');
  assert.ok(Math.abs((w.frames - stuck) * FRAME_DT - 2) < 0.05, `a stall is 2 s under 0.3 m/s: ${((w.frames - stuck) * FRAME_DT).toFixed(2)} s`);
  const stall = lastOf(w, 'stall');
  assert.equal(stall.reason, 'still');
  assert.ok(Math.abs(stall.s - mid(w)) < 0.05);
  assert.deepEqual(lastOf(w, 'push'), { name: 'push', s: stall.s, stage: 1, force: 300 });
  assert.equal(made.length, 1, 'one force for the push');
  const push = made[0];
  assert.deepEqual([push.body, push.point], ['frame', [0, 0, 0]]);

  const start = w.frames;
  let second = -1;
  while (session.phase === 'pushing' && w.frames - start < 200) {
    const slope = course.slope(mid(w));
    session.beforeStep(FRAME_DT, w.intent);
    if (session.phase !== 'pushing') break;
    const time = (w.frames - start + 1) * FRAME_DT;
    const size = Math.hypot(push.force[0], push.force[1]);
    if (count(w, 'push') === 2 && second < 0) second = time;
    const want = second >= 0 ? 450 : 300 * Math.min(1, time / 0.4);
    assert.ok(Math.abs(size - want) < 1e-6, `${time.toFixed(3)} s into the push: ${size.toFixed(1)} N, expected ${want.toFixed(1)}`);
    assert.ok(Math.abs(Math.atan2(push.force[1], push.force[0]) - slope) < 1e-6, 'the push points along the trail');
    assert.equal(push.force[2], 0);
    sim.step(FRAME_DT);
    w.frames++;
  }
  assert.ok(Math.abs(second - 1.2) < 0.02, `the second stage comes 1.2 s in: ${second.toFixed(3)}`);
  assert.deepEqual(lastOf(w, 'push'), { name: 'push', s: lastOf(w, 'push').s, stage: 2, force: 450 });
  assert.ok(Math.abs((w.frames - start) * FRAME_DT - 2.5) < 0.05, `the push gives up after 2.5 s: ${((w.frames - start) * FRAME_DT).toFixed(2)}`);
  assert.equal(session.phase, 'fading');
  assert.ok(removed.includes(push), 'the push force is taken off');
  const respawn = lastOf(w, 'respawn');
  assert.equal(respawn.reason, 'stall');
  assert.equal(respawn.ahead, true);
  assert.equal(respawn.station, 74, 'the next station ahead');
  assert.ok(Math.abs(respawn.from - mid(w)) < 0.1);
  assert.equal(respawn.place, course.places[0]);
  assert.equal(count(w, 'crash'), 0);

  const faded = w.frames;
  until(w, () => session.phase === 'settling', 2, 'the veil');
  assert.ok(Math.abs((w.frames - faded) * FRAME_DT - 0.4) < 0.04, 'the respawn follows 0.4 s after its event');
  assert.deepEqual(lastOf(w, 'spawn'), { name: 'spawn', station: 74, ahead: true });
  free();
  until(w, () => mid(w) > 100, 20, 'riding on from the new station');
  assert.equal(session.phase, 'riding');
  assert.equal(names(w), 'spawn release stall push push respawn spawn release');
});

test('trail session: a push that works puts the bike back to riding; a second stall within 30 m respawns ahead', () => {
  const w = setup({ at: 40 });
  const { sim, session } = w;
  until(w, () => mid(w) > 50, 20, 'riding to 50 m');
  let free = wedge(w, (v) => 4000 * v);
  until(w, () => session.phase === 'pushing', 8, 'the first stall');
  free();
  const first = lastOf(w, 'stall').s;
  until(w, () => session.phase === 'riding', 2.5, 'the push gets the bike going');
  assert.ok(sim.telemetry.speed > 1.5);
  assert.equal(count(w, 'respawn'), 0);
  until(w, () => mid(w) > first + 12, 10, 'riding on');
  assert.equal(names(w), 'spawn release stall push');

  // stuck again 12 m on: no second push, straight to the next station
  free = wedge(w, (v) => 4000 * v);
  until(w, () => session.phase === 'fading', 8, 'the second stall');
  free();
  assert.equal(names(w), 'spawn release stall push stall respawn');
  assert.deepEqual({ ...lastOf(w, 'respawn'), from: 0, place: null }, { name: 'respawn', from: 0, station: 74, ahead: true, reason: 'stall', place: null });
  until(w, () => session.phase === 'riding' && mid(w) > 120, 20, 'riding from 74 m');

  // after a respawn ahead the memory is clear: a stall here gets a push again
  free = wedge(w, (v) => 4000 * v);
  until(w, () => session.phase === 'pushing', 8, 'a stall further on');
  free();
  until(w, () => session.phase === 'riding', 2.5, 'the push works');
  assert.equal(names(w), 'spawn release stall push stall respawn spawn release stall push');
});

test('trail session: a crash plays out for 1.2 s and respawns behind; a second one within 30 m respawns ahead', () => {
  const w = setup({ at: 74 });
  const { sim, session, course } = w;
  const crashAt = (s) => {
    until(w, () => session.phase === 'riding' && mid(w) > s, 30, `riding to ${s} m`);
    toss(sim);
    const tossed = w.frames;
    until(w, () => session.phase === 'tumbling', 1, 'the crash');
    assert.ok(Math.abs((w.frames - tossed) * FRAME_DT - 0.2) < 0.05, 'pitched over for 0.2 s');
    const crash = lastOf(w, 'crash');
    assert.equal(crash.reason, 'pitch');
    assert.equal(crash.place, course.places.find((p) => crash.s >= p.s0 && crash.s < p.s1));
    const crashed = w.frames;
    until(w, () => session.phase === 'fading', 2, 'the veil');
    assert.ok(Math.abs((w.frames - crashed) * FRAME_DT - 1.2) < 0.04, 'the physics runs on for 1.2 s');
    const respawn = lastOf(w, 'respawn');
    assert.equal(respawn.reason, 'crash');
    assert.equal(respawn.from, crash.s);
    until(w, () => session.phase === 'settling', 1, 'the respawn');
    assert.equal(lastOf(w, 'spawn').station, respawn.station);
    assert.equal(lastOf(w, 'spawn').ahead, respawn.ahead);
    assert.ok(Math.abs(sim.base.p[0] - respawn.station) < 0.02);
    assert.ok(isFiniteState(sim));
    return respawn;
  };
  let r = crashAt(100);
  assert.deepEqual([r.station, r.ahead, r.place], [74, false, course.places[0]], 'the last station at least 5 m behind');
  r = crashAt(108);
  assert.deepEqual([r.station, r.ahead, r.place], [114, true, course.places[1]], 'the same place twice: the next station ahead');
  r = crashAt(116);
  assert.deepEqual([r.station, r.ahead], [74, false], 'after a respawn ahead a crash is a first one again; under 5 m past a station it goes one further back');
  assert.equal(count(w, 'stall') + count(w, 'push'), 0);
  assert.equal(sim.faults, 0);
  // past the last station no station lies ahead: a repeat goes back to the last one and does not call that ahead
  session.spawn({ at: 690 });
  r = crashAt(696);
  assert.deepEqual([r.station, r.ahead], [690, false]);
  r = crashAt(697);
  assert.deepEqual([r.station, r.ahead], [690, false], 'the second crash there');
  assert.ok(r.station < r.from);
});

test('trail session: a blow across the trail of 1 m/s or more on the ride is a crash; a smaller one, or one before the release, is not', () => {
  const w = setup({ at: 114 });
  const { session } = w;
  assert.equal(session.knock(3), false, 'no crash while the bike settles on the brakes');
  until(w, () => session.phase === 'riding' && mid(w) > 120, 10, 'riding to 120 m');
  for (const dv of [0.9, -0.99, NaN, Infinity - Infinity]) assert.equal(session.knock(dv), false, `a blow of ${dv} m/s`);
  frames(w, 30);
  assert.equal(session.phase, 'riding');
  assert.equal(count(w, 'crash'), 0);
  const at = mid(w);
  assert.equal(session.knock(-1), true);
  assert.equal(session.phase, 'tumbling');
  const crash = lastOf(w, 'crash');
  assert.equal(crash.reason, 'knock');
  assert.ok(Math.abs(crash.s - at) < 1e-9, `the crash is placed at ${crash.s} m, the bike at ${at} m`);
  assert.equal(session.knock(2), false, 'one crash at a time');
  until(w, () => count(w, 'respawn') === 1, 1.5, 'the respawn');
  assert.equal(lastOf(w, 'respawn').station, 114, 'at the last station at least 5 m behind');
  until(w, () => session.phase === 'riding', 3, 'riding again');
  assert.equal(count(w, 'crash'), 1);
});

test('trail session: through a crash the Data pane reads the speed as a magnitude on the ride, and the studio keeps its sign', () => {
  const w = setup({ at: 74 });
  const { sim, session } = w;
  until(w, () => session.phase === 'riding' && mid(w) > 100, 30, 'riding to 100 m');
  toss(sim);
  let lowest = Infinity;
  until(w, () => {
    const tick = sim.telemetry;
    lowest = Math.min(lowest, tick.speed);
    const shown = paneTick(tick, true);
    assert.equal(shown.speed, Math.abs(tick.speed));
    assert.equal(shown.forkTravel, tick.forkTravel, 'the rest of the tick is the same');
    assert.equal(paneTick(tick, false), tick, 'in the studio the pane gets the tick itself');
    return session.phase === 'fading';
  }, 3, 'the tumble');
  assert.ok(lowest < -1, `the sim gives a negative speed in the tumble (${lowest.toFixed(2)} m/s)`);
});

test('trail session: a solver fault, a part on the ground and a state that is not finite each count as a crash', () => {
  const w = setup({ at: 74 });
  const { sim, session } = w;
  const t = sim.telemetry;

  until(w, () => mid(w) > 80, 20, 'riding to 80 m');
  const blow = sim.addForce({ body: 'frame', point: [0, 0, 0], force: [1e300, 0, 0] });
  blow.force[0] = 1e300;
  frame(w);
  sim.removeForce(blow);
  assert.equal(sim.faults, 1, 'the solver rejects the step');
  frame(w);
  assert.equal(session.phase, 'tumbling');
  assert.equal(lastOf(w, 'crash').reason, 'fault');
  until(w, () => session.phase === 'riding', 4, 'back from the fault');
  assert.equal(session.station, 74);

  // a pedal or the frame resting on the ground while the bike is still upright
  until(w, () => mid(w) > 84, 20, 'riding to 84 m');
  let touched = 0;
  while (session.phase === 'riding' && touched < 40) {
    t.contactCount = 1;
    t.contacts[0].body = 'crankset';
    session.beforeStep(FRAME_DT, w.intent);
    sim.step(FRAME_DT);
    touched++;
  }
  assert.equal(session.phase, 'tumbling');
  assert.equal(lastOf(w, 'crash').reason, 'contact');
  assert.ok(Math.abs(touched * FRAME_DT - 0.3) < 0.04, `0.3 s of contact: ${(touched * FRAME_DT).toFixed(2)}`);
  until(w, () => session.phase === 'riding', 4, 'back from the contact');
  assert.equal(session.station, 114, 'the second crash in 30 m went ahead');

  // a tyre contact reported the same way is not one
  for (let i = 0; i < 40; i++) {
    t.contactCount = 1;
    t.contacts[0].body = i % 2 ? 'frontWheel' : 'rearWheel';
    session.beforeStep(FRAME_DT, w.intent);
    sim.step(FRAME_DT);
  }
  assert.equal(session.phase, 'riding');

  // nothing to watch when the numbers are gone: no 1.2 s of tumbling, the veil closes at once
  until(w, () => mid(w) > 125, 30, 'riding to 125 m');
  sim.base.p[1] = NaN;
  session.beforeStep(FRAME_DT, w.intent);
  assert.equal(session.phase, 'tumbling');
  assert.equal(lastOf(w, 'crash').reason, 'state');
  session.beforeStep(FRAME_DT, w.intent);
  assert.equal(session.phase, 'fading');
  assert.deepEqual([lastOf(w, 'respawn').station, lastOf(w, 'respawn').reason], [114, 'crash'], 'back to the station last passed');
  until(w, () => session.phase === 'riding', 2, 'back from the bad state');
  assert.ok(isFiniteState(sim));
  assert.equal(count(w, 'crash'), 3);
  assert.equal(count(w, 'respawn'), 3);
});

test('trail session: the watchdog treats a bike that crawls for 15 s as stalled', () => {
  const w = setup({ at: 40 });
  const { sim, session } = w;
  until(w, () => mid(w) > 50, 20, 'riding to 50 m');
  // held to about 0.6 m/s: never still for the stall timer, never 20 m further in 15 s
  const free = wedge(w, (v) => 3000 * Math.max(0, v - 0.5));
  const start = w.frames;
  let slowest = Infinity;
  until(w, () => {
    if (w.frames - start > 120 && session.phase === 'riding') slowest = Math.min(slowest, sim.telemetry.speed);
    return session.phase !== 'riding';
  }, 20, 'the watchdog');
  const waited = (w.frames - start) * FRAME_DT;
  assert.ok(slowest > 0.3, `the bike never stood still: slowest ${slowest.toFixed(2)} m/s`);
  assert.ok(waited > 11 && waited < 15.1, `15 s from the last 20 m mark, which was at the spawn: ${waited.toFixed(1)} s after 50 m`);
  assert.equal(lastOf(w, 'stall').reason, 'progress');
  assert.equal(session.phase, 'pushing');
  assert.ok(lastOf(w, 'stall').s < 60, `${lastOf(w, 'stall').s.toFixed(1)} m`);
  until(w, () => session.phase === 'fading', 3, 'the push fails against the wedge');
  free();
  assert.equal(lastOf(w, 'respawn').station, 74);
  // a clean ride of the next 40 m trips nothing: the marks move with the bike
  until(w, () => session.phase === 'riding' && mid(w) > 114, 20, 'riding on');
  assert.equal(names(w), 'spawn release stall push push respawn spawn release');
});

test('trail session: a hold or a brake by the owner suspends the stall timer and the watchdog', () => {
  const w = setup({ at: 40 });
  const { sim, session, intent } = w;
  until(w, () => mid(w) > 50, 20, 'riding to 50 m');
  intent.brake = true;
  frames(w, 5 * 60);
  assert.ok(Math.abs(sim.telemetry.speed) < 0.05, 'stopped on the brakes');
  assert.equal(session.phase, 'riding');
  intent.brake = false;

  // the owner's spring holds the bike in place for longer than the watchdog waits
  intent.held = true;
  const free = wedge(w, (v) => 4000 * v);
  frames(w, 17 * 60);
  assert.equal(session.phase, 'riding');
  assert.equal(names(w), 'spawn release');
  // let go of the tool with the bike still stuck: the timers start from here
  intent.held = false;
  const from = w.frames;
  until(w, () => session.phase === 'pushing', 3, 'the stall after the hold');
  assert.ok(Math.abs((w.frames - from) * FRAME_DT - 2) < 0.1);

  // taking hold again ends the push and forgets the trouble spot
  frames(w, 20);
  intent.held = true;
  frame(w);
  assert.equal(session.phase, 'riding');
  frames(w, 60);
  intent.held = false;
  until(w, () => session.phase === 'pushing', 3, 'a stall at the same place');
  assert.equal(count(w, 'respawn'), 0, 'after the owner stepped in the same place is not a repeat');
  free();
  until(w, () => session.phase === 'riding' && sim.telemetry.speed > 3, 6, 'riding on');
  assert.equal(names(w), 'spawn release stall push stall push');
});

test('trail session: the run ends at rest at the finish, and stays ended until a spawn', () => {
  const w = setup({ at: 690 });
  const { sim, session, intent } = w;
  const c = sim.controls;
  // a stop by the owner inside the last 12 m is no finish: the rider pedals on from it to the line
  until(w, () => mid(w) > 703, 10, 'riding to 703 m');
  intent.brake = true;
  frames(w, 4 * 60);
  assert.ok(Math.abs(sim.telemetry.speed) < 0.05);
  assert.ok(mid(w) < 708);
  assert.equal(session.phase, 'riding');
  intent.brake = false;
  until(w, () => session.phase === 'finished', 20, 'the finish');
  const finish = lastOf(w, 'finish');
  assert.ok(Math.abs(finish.s - 712) < 0.2, `finish at ${finish.s.toFixed(2)} m`);
  assert.ok(Math.abs(finish.time - session.clock) < 1e-9 && finish.time === finish.total && finish.respawns === 0);
  assert.equal(names(w), 'spawn release finish');
  const clock = session.clock;
  for (let i = 0; i < 120; i++) {
    session.beforeStep(FRAME_DT, intent);
    assert.ok(c.brakeFront >= 0.3 && c.brakeRear >= 0.8 && c.crankTorque === 0, 'the finish brake stays on');
    sim.step(FRAME_DT);
  }
  assert.equal(session.phase, 'finished');
  assert.equal(session.clock, clock, 'the clock stops');
  assert.ok(Math.abs(mid(w) - 712) < 0.2);
  // nothing after the finish is a crash or a stall
  toss(sim);
  frames(w, 4 * 60);
  assert.equal(session.phase, 'finished');
  assert.equal(names(w), 'spawn release finish');

  session.spawn({ at: 0 });
  assert.equal(session.phase, 'settling');
  assert.equal(session.clock, 0);
  assert.equal(session.station, 0);
});

test('trail session: the finish payload counts the respawns and the whole time', () => {
  const w = setup({ at: 672 });
  const { sim, session } = w;
  until(w, () => mid(w) > 680, 10, 'riding to 680 m');
  toss(sim);
  until(w, () => session.phase === 'finished', 40, 'the finish after a crash');
  const finish = lastOf(w, 'finish');
  assert.equal(names(w), 'spawn release crash respawn spawn release finish');
  assert.equal(finish.respawns, 1);
  assert.ok(finish.total > finish.time + 1, `time ${finish.time.toFixed(1)} s is since the last release, total ${finish.total.toFixed(1)} s since the first`);
  assert.ok(Math.abs(finish.time - session.clock) < 1e-9);
});

test('trail session: with Auto off the levers are let go at the release and the session still stops the bike at the end', () => {
  const w = setup({ at: 690, auto: false });
  const { sim, session } = w;
  const c = sim.controls;
  frames(w, 23);
  assert.deepEqual([c.brakeFront, c.brakeRear], [0.4, 0.6]);
  frames(w, 2);
  assert.equal(session.phase, 'riding');
  assert.deepEqual([c.brakeFront, c.brakeRear], [0, 0], 'nobody else would let them go');
  // the owner pedals all the way and never brakes
  for (let i = 0; i < 40 * 60 && session.phase !== 'finished'; i++) {
    c.crankTorque = 40;
    session.beforeStep(FRAME_DT, w.intent);
    if (mid(w) >= 700) assert.ok(c.brakeFront >= 0.3 && c.brakeRear >= 0.8 && c.crankTorque === 0, 'from 700 m the finish brake overrides the owner');
    sim.step(FRAME_DT);
  }
  assert.equal(session.phase, 'finished');
  assert.ok(lastOf(w, 'finish').s >= 700 && lastOf(w, 'finish').s < 712);
  assert.equal(names(w), 'spawn release finish');
});

test('trail session: with Auto off a lever pulled by the owner is no stall, a bike left alone is pushed', () => {
  const w = setup({ at: 114, auto: false });
  const { sim, session } = w;
  const c = sim.controls;
  until(w, () => session.phase === 'riding', 1, 'the release');
  c.brakeRear = 1;
  c.brakeFront = 0.5;
  frames(w, 6 * 60);
  assert.equal(names(w), 'spawn release');
  assert.deepEqual([c.brakeFront, c.brakeRear], [0.5, 1], 'the levers stay as the owner set them');
  c.brakeRear = 0;
  c.brakeFront = 0;
  const free = wedge(w, (v) => 4000 * v);
  until(w, () => session.phase === 'pushing', 3, 'the stall');
  free();
  until(w, () => session.phase === 'riding', 2.5, 'the push');
});

test('trail session: a listener can be taken off, and may ask for a spawn from inside an event', () => {
  const w = setup({ at: 74 });
  const { sim, session } = w;
  let calls = 0;
  const off = session.on('release', () => calls++);
  session.on('release', () => calls++);
  assert.equal(session.on('no such event', () => calls++) instanceof Function, true);
  off();
  off();
  until(w, () => session.phase === 'riding', 1, 'the release');
  assert.equal(calls, 1);

  const seen = [];
  session.on('place', (place) => seen.push(place));
  session.on('crash', () => session.spawn({ at: 0 }));
  until(w, () => mid(w) > 112, 20, 'riding to 112 m');
  assert.deepEqual(seen, [w.course.places[1]], 'place fires on entry with the place object');
  toss(sim);
  until(w, () => count(w, 'crash') === 1, 1, 'the crash');
  assert.equal(session.phase, 'settling');
  assert.equal(session.station, 0);
  frames(w, 3 * 60);
  assert.equal(session.phase, 'riding');
  assert.equal(count(w, 'respawn'), 0, 'the spawn from the listener replaced the respawn');
  assert.ok(mid(w) < 30);
  assert.deepEqual(seen, [w.course.places[1], w.course.places[0]], 'a new run announces its place');
  session.spawn();
  until(w, () => session.phase === 'riding', 1, 'the release');
  frame(w);
  assert.equal(seen.length, 3, 'also when the place is the same as before');
});

// The owner's stand-in for the soak: impulses of 10 to 60 N s, 400 N pulls with and without the tool's hold, brake holds.
function soak(w, seconds, seed) {
  const { sim, session, intent } = w;
  const random = lcg(seed);
  const rec = { finite: true, away: 0, longest: 0, finishes: 0, kinds: [0, 0, 0, 0] };
  let next = 2;
  let end = 0;
  let pull = null;
  let rest = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const time = i * FRAME_DT;
    if (time >= end && (pull || intent.brake || intent.held)) {
      if (pull) sim.removeForce(pull);
      pull = null;
      intent.brake = false;
      intent.held = false;
    }
    if (time >= next && time >= end && session.phase === 'riding') {
      const kind = Math.floor(random() * 4);
      const angle = 2 * Math.PI * random();
      rec.kinds[kind]++;
      if (kind === 0) {
        const size = 10 + 50 * random();
        sim.applyImpulse('frame', [0.6 * random() - 0.1, 0.9 * random(), 0], [size * Math.cos(angle), size * Math.sin(angle), 0]);
      } else if (kind === 3) {
        intent.brake = true;
        end = time + 1 + 3 * random();
      } else {
        // kind 1 is the drag tool, which tells the session; kind 2 is a pull the session is not told about
        pull = sim.addForce({ body: 'frame', point: [0.5 * random(), 0.8 * random(), 0], force: [400 * Math.cos(angle), 400 * Math.sin(angle), 0] });
        pull.force[0] = 400 * Math.cos(angle);
        pull.force[1] = 400 * Math.sin(angle);
        intent.held = kind === 1;
        end = time + 0.5 + 1.5 * random();
      }
      next = Math.max(end, time) + 1 + 4 * random();
    }
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
    if (!isFiniteState(sim)) rec.finite = false;
    const phase = session.phase;
    rec.away = phase === 'riding' || phase === 'finished' ? 0 : rec.away + FRAME_DT;
    rec.longest = Math.max(rec.longest, rec.away);
    if (phase === 'finished') {
      rest += FRAME_DT;
      if (rest > 1) {
        rec.finishes++;
        rest = 0;
        session.spawn({ at: 0 });
      }
    }
  }
  if (pull) sim.removeForce(pull);
  intent.brake = false;
  intent.held = false;
  // left alone the bike has to be riding, or done, shortly after
  for (let i = 0; i < 6 * 60; i++) frame(w);
  rec.phase = session.phase;
  rec.speed = sim.telemetry.speed;
  rec.faults = sim.faults;
  rec.tally = EVENTS.filter((e) => e !== 'place').map((e) => `${e} ${count(w, e)}`).join(', ');
  return rec;
}

function checkSoak(rec) {
  const told = `${rec.tally}; disturbances ${rec.kinds.join('/')}; longest time away from riding ${rec.longest.toFixed(1)} s`;
  assert.ok(rec.finite, `the state stays finite (${told})`);
  // a failed push, a veil and a settle in a row come to 3.3 s
  assert.ok(rec.longest < 6, `always back to riding or finished: ${told}`);
  assert.ok(rec.phase === 'riding' || rec.phase === 'finished', `ends ${rec.phase} (${told})`);
  return told;
}

test('trail session: half a minute of knocks, pulls and brake holds always comes back to riding', () => {
  const rec = soak(setup({ at: 300 }), 30, 5);
  checkSoak(rec);
  assert.ok(rec.kinds.reduce((a, b) => a + b) >= 5);
});

// ------------------------------------------------------------------- slow

test('trail session, slow: a respawn at each of the 21 stations rides to the finish, couple on and off', { skip: SLOW }, () => {
  const failed = [];
  let runs = 0;
  for (const assist of [true, false]) {
    for (const station of STATIONS) {
      const w = setup({ at: station, assist });
      let worst = 0;
      while (w.session.phase === 'settling' && w.frames < 60) {
        worst = Math.max(worst, Math.abs(w.sim.base.p[0] - station));
        frame(w);
      }
      for (let i = 0; i < 200 * 60 && w.session.phase !== 'finished'; i++) frame(w);
      frames(w, 120);
      runs++;
      const ok = w.session.phase === 'finished' && names(w) === 'spawn release finish' && worst < 0.02 && Math.abs(mid(w) - 712) < 0.2 && w.sim.faults === 0;
      if (!ok) failed.push(`station ${station} couple ${assist ? 'on' : 'off'}: ${w.session.phase} at ${mid(w).toFixed(1)} m, drift ${(worst * 1000).toFixed(1)} mm, ${names(w)}`);
    }
  }
  assert.equal(runs, 42);
  assert.deepEqual(failed, []);
});

// Appendix A.2: the stand-in brakes at a point until the bike has stood for 1 s, lets go, and the ride has to resume.
function stopAndRelease(stopAt, assist) {
  const from = [...STATIONS].reverse().find((s) => s <= stopAt - 8) ?? 0;
  const w = setup({ at: from, assist });
  const { sim, session, intent } = w;
  let stage = 'approach';
  let stood = 0;
  let stopped = 0;
  for (let i = 0; i < 90 * 60; i++) {
    const s = mid(w);
    const v = sim.telemetry.speed;
    if (stage === 'approach' && session.phase === 'riding' && s >= stopAt) {
      stage = 'hold';
      intent.brake = true;
    } else if (stage === 'hold') {
      stood = Math.abs(v) < 0.05 ? stood + FRAME_DT : 0;
      if (stood > 1) {
        stage = 'released';
        intent.brake = false;
        stopped = s;
      }
    } else if (stage === 'released' && session.phase === 'riding' && s > stopped + 25 && v > 2) {
      stage = 'resumed';
      break;
    }
    if (session.phase === 'finished') break;
    frame(w);
  }
  const pushes = w.events.filter((e) => e.name === 'push' && e.stage === 1).length;
  let result = 'never resumed';
  if (count(w, 'crash')) result = 'crashed';
  else if (count(w, 'respawn')) result = 'push failed';
  else if (stage === 'resumed' || session.phase === 'finished') result = pushes ? 'resumed after a push' : 'resumed alone';
  return { stopAt, result, pushes, second: w.events.some((e) => e.name === 'push' && e.stage === 2), finite: isFiniteState(sim), faults: sim.faults };
}

function sweep(assist) {
  const { course } = world();
  const tally = {};
  const bad = [];
  let points = 0;
  let second = 0;
  for (const f of course.features) {
    if (!STOPPERS.includes(f.type)) continue;
    for (let s = f.x0 - 1.5; s <= f.x1 + 0.5; s += 0.5) {
      const r = stopAndRelease(+s.toFixed(2), assist);
      points++;
      tally[r.result] = (tally[r.result] || 0) + 1;
      if (r.second) second++;
      if (!r.finite || r.faults || r.pushes > 1 || !r.result.startsWith('resumed')) bad.push(`${r.stopAt} m: ${r.result}, ${r.pushes} pushes${r.finite ? '' : ', state not finite'}${r.faults ? ', solver fault' : ''}`);
    }
  }
  console.log(`stop and release, couple ${assist ? 'on' : 'off'}: ${points} points, ${JSON.stringify(tally)}, second stage used at ${second}`);
  return { points, tally, bad };
}

test('trail session, slow: stop and release at every 0.5 m of every feature, couple on: no failed push, no crash', { skip: SLOW }, () => {
  const r = sweep(true);
  assert.equal(r.points, 175);
  assert.deepEqual(r.bad, []);
});

test('trail session, slow: stop and release with the couple off always ends in a ride, a push or a respawn', { skip: SLOW }, () => {
  const r = sweep(false);
  assert.equal(r.points, 175);
  // without the couple a few stops near the roots pitch over after the release; a respawn is the intended way out
  assert.deepEqual(r.bad.filter((line) => /never|finite|fault/.test(line)), []);
});

test('trail session, slow: ten simulated minutes of impulses, 400 N pulls and brake holds', { skip: SLOW }, () => {
  for (const [seed, assist] of [[11, true], [12, false]]) {
    const rec = soak(setup({ at: 0, assist }), 600, seed);
    console.log(`soak, couple ${assist ? 'on' : 'off'}: ${checkSoak(rec)}; finishes ${rec.finishes}; solver faults ${rec.faults}`);
    assert.ok(rec.kinds.every((n) => n > 10), 'every kind of disturbance was tried');
  }
});

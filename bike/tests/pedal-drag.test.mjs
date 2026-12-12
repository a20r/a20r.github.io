// A hand on a pedal acts like a rider's foot: the frame takes the reaction
// (relativeTo: 'frame'), so pedalling by drag turns the cranks and never tows
// the bike. Back-pedalling, by drag or by crank torque, leaves the bike where
// it stands.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceObserver, constants, performance } from 'node:perf_hooks';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { BODIES, DRIVE, MASS, WHEEL } from '../src/spec.js';
import { stateNumbers } from './helpers.mjs';

const DT = 1 / 60;
const NAMES = BODIES.map((b) => b.name);
const BIKE_MASS = NAMES.reduce((s, n) => s + MASS[n].m, 0);
const CRANK = DRIVE.crankLength;
const PAWL_PITCH = (2 * Math.PI) / 36;
// a drag spring at the app's default 400 N setting, damped as the app damps a pull on the whole bike (interact.js: REACH 0.25 m,
// REF_MASS 5 kg); on the cranks the app now damps less, see interact.test.mjs
const DRAG = { stiffness: 400 / 0.25, damping: 2 * Math.sqrt((400 / 0.25) * 5), maxForce: 400 };
// a point on the right pedal's axle, so a force there turns the crank and not the pedal
const ON_AXLE = [0, 0, 0.05];
const FRAME = { relativeTo: 'frame' };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

function onFlat(mode = 'upright', controls = {}, params) {
  const sim = createBikeSim({ mode: 'upright', terrain: createTerrain({ flat: true }), params });
  Object.assign(sim.controls, controls);
  sim.settle(2);
  if (mode !== 'upright') {
    sim.setMode(mode);
    sim.settle(1);
  }
  return sim;
}

function run(sim, seconds, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (each) each(i * DT);
    sim.step(DT);
  }
}

// Angle of the grabbed pedal point about the BB, growing in the forward pedalling direction.
function pedalAngle(sim) {
  const p = sim.pointWorld('pedalR', ON_AXLE), o = sim.base.p;
  return Math.atan2(-(p[1] - o[1]), p[0] - o[0]);
}

// Drag the right pedal the way the app does: a capped spring whose target is
// moved once per frame, here around a circle. rate > 0 pedals forward.
function circleDrag(sim, { rate, seconds = 4, radius = 1, offset = 0, follow = false, spring = FRAME }) {
  const a0 = pedalAngle(sim);
  const centre = sim.base.p.slice();
  const s = sim.addSpring({ body: 'pedalR', point: ON_AXLE, ...DRAG, ...spring });
  const start = { x: sim.base.p[0], crank: sim.q.crank, wheel: sim.q.rearWheel, clicks: sim.telemetry.freewheel.clicks };
  const out = { spring: s, maxShift: 0, maxTension: 0, maxNewtons: 0 };
  run(sim, seconds, (t) => {
    // the camera follows the bike, so a circle traced on the screen travels with it
    const c = follow ? sim.base.p : centre;
    const a = a0 + rate * t;
    s.target[0] = c[0] + offset + radius * CRANK * Math.cos(a);
    s.target[1] = c[1] - radius * CRANK * Math.sin(a);
    out.maxShift = Math.max(out.maxShift, Math.abs(sim.base.p[0] - start.x));
    out.maxTension = Math.max(out.maxTension, sim.telemetry.chainTension);
    out.maxNewtons = Math.max(out.maxNewtons, s.magnitude);
  });
  out.maxShift = Math.max(out.maxShift, Math.abs(sim.base.p[0] - start.x));
  out.dx = sim.base.p[0] - start.x;
  out.crank = sim.q.crank - start.crank;
  out.wheel = sim.q.rearWheel - start.wheel;
  out.clicks = sim.telemetry.freewheel.clicks - start.clicks;
  return out;
}

// Momentum and angular momentum about the world origin of the bare bike, from
// the mass table and the public state (the angular velocity of a body comes
// from the velocities of three of its points).
function momentum(sim) {
  const p = [0, 0, 0], L = [0, 0, 0];
  for (const name of NAMES) {
    const { m, I, com } = MASS[name];
    const o = sim.pointWorld(name, [0, 0, 0]), vo = sim.pointVelocity(name, [0, 0, 0]);
    const c = sim.pointWorld(name, com), v = sim.pointVelocity(name, com);
    const w = [0, 0, 0], axes = [];
    for (let k = 0; k < 3; k++) {
      const e = [0, 0, 0];
      e[k] = 1;
      const a = sub(sim.pointWorld(name, e), o);
      const h = cross(a, sub(sim.pointVelocity(name, e), vo));
      for (let j = 0; j < 3; j++) w[j] += 0.5 * h[j];
      axes.push(a);
    }
    const rxv = cross(c, v);
    for (let k = 0; k < 3; k++) {
      p[k] += m * v[k];
      L[k] += m * rxv[k];
    }
    for (let a = 0; a < 3; a++) {
      const wa = axes[a][0] * w[0] + axes[a][1] * w[1] + axes[a][2] * w[2];
      for (let k = 0; k < 3; k++) L[k] += I[a] * wa * axes[a][k];
    }
  }
  return { p, L };
}

// ------------------------------------------------------- pedalling backward
test('tracing a backward circle on a pedal spins the cranks backward and leaves the bike where it is', () => {
  const cases = [
    ['a clean circle', { rate: -4 }, 0],
    ['a circle half as wide again', { rate: -4, radius: 1.5 }, 0],
    ['a circle centred 5 cm behind the BB', { rate: -4, offset: -0.05 }, 0],
    ['a clean circle with a rider on board', { rate: -4 }, 80],
  ];
  for (const [label, gesture, rider] of cases) {
    const sim = onFlat('upright', { riderMass: rider });
    const r = circleDrag(sim, gesture);
    assert.ok(r.maxShift < 1e-3, `${label}: the bike moved ${(1000 * r.maxShift).toFixed(3)} mm`);
    assert.ok(Math.abs(sim.base.v[0]) < 1e-3, `${label}: the bike is left moving at ${sim.base.v[0]} m/s`);
    assert.ok(r.crank < -14 && r.crank > -17, `${label}: the cranks turned ${r.crank.toFixed(2)} rad for a 16 rad gesture`);
    // rolling 1 mm would turn the rear wheel 0.0028 rad
    assert.ok(Math.abs(r.wheel) < 1.5e-3, `${label}: the rear wheel turned ${r.wheel} rad`);
    const expected = (DRIVE.ratio * -r.crank + r.wheel) / PAWL_PITCH;
    assert.ok(expected > 130 && Math.abs(r.clicks - expected) <= 1, `${label}: ${r.clicks} freewheel clicks, expected ${expected.toFixed(1)}`);
    assert.ok(!sim.telemetry.freewheel.engaged && r.maxTension === 0, `${label}: the chain never pulls`);
    // spring pull less damping, which is what reaches the pedal: little is needed to spin free cranks
    assert.ok(r.maxNewtons > 10 && r.maxNewtons <= 400, `${label}: the readout shows the pull, ${r.maxNewtons.toFixed(0)} N at most`);
  }
});

test('the same backward circle as an outside pull (the default) still tows the bike about', () => {
  const sim = onFlat();
  const r = circleDrag(sim, { rate: -4, spring: {} });
  assert.equal(r.spring.relativeTo, 'world');
  assert.ok(r.maxShift > 0.1, `the bike only moved ${r.maxShift} m`);
});

test('pulling a pedal straight back turns the crank to the pull and does not tow the bike', () => {
  for (const brake of [0, 1]) {
    const sim = onFlat('upright', { brakeRear: brake });
    const p0 = sim.pointWorld('pedalR', ON_AXLE);
    const x0 = sim.base.p[0], w0 = sim.q.rearWheel, c0 = sim.q.crank;
    const s = sim.addSpring({ body: 'pedalR', point: ON_AXLE, ...DRAG, ...FRAME });
    let maxShift = 0;
    run(sim, 4, (t) => {
      // to a point behind the whole pedal circle
      s.target[0] = p0[0] - Math.min(0.5, t);
      maxShift = Math.max(maxShift, Math.abs(sim.base.p[0] - x0));
    });
    assert.ok(maxShift < 1e-3, `brake ${brake}: the bike moved ${(1000 * maxShift).toFixed(3)} mm`);
    assert.ok(Math.abs(sim.q.rearWheel - w0) < 1.5e-3, `brake ${brake}: the rear wheel turned ${sim.q.rearWheel - w0} rad`);
    // the pedal started level in front of the BB and ends level behind it: half a turn backward
    assert.ok(Math.abs(sim.q.crank - c0 + Math.PI) < 0.15, `brake ${brake}: the crank turned ${sim.q.crank - c0} rad`);
    const reach = sim.pointWorld('pedalR', ON_AXLE);
    assert.ok(Math.abs(reach[1] - p0[1]) < 0.02 && reach[0] < sim.base.p[0] - 0.16, 'the pedal points at the hand');
    // what is left of the pull goes along the crank into the frame: the readout shows it, the bike does not feel it
    const stretch = Math.hypot(s.target[0] - reach[0], s.target[1] - reach[1], s.target[2] - reach[2]);
    assert.ok(stretch > 0.15 && Math.abs(s.magnitude - DRAG.stiffness * stretch) < 0.5, `readout ${s.magnitude} N for ${stretch} m of stretch`);
    assert.ok(Math.abs(Math.hypot(...s.force) - s.magnitude) < 1e-9 && s.force[0] < 0, `force ${s.force}`);
  }
});

// -------------------------------------------------------- pedalling forward
test('a frame-reacted push on a pedal drives the bike exactly as the same torque on the cranks', () => {
  const F = [60, -250, 0];
  const make = () => onFlat('upright', { riderMass: 80 });
  const drag = make(), torque = make(), outside = make();
  drag.addForce({ body: 'pedalR', point: ON_AXLE, force: F, ...FRAME });
  outside.addForce({ body: 'pedalR', point: ON_AXLE, force: F });
  const load0 = drag.telemetry.wheelLoad.front + drag.telemetry.wheelLoad.rear;
  const n = Math.round(1 / drag.fixedDt);
  let worst = 0;
  for (let i = 0; i < n; i++) {
    // moment of the push about the crank axle, which points along -z in the upright plane
    const x = torque.pointWorld('pedalR', ON_AXLE), o = torque.poses.crank.p;
    torque.controls.crankTorque = (x[1] - o[1]) * F[0] - (x[0] - o[0]) * F[1];
    drag.step(drag.fixedDt);
    torque.step(torque.fixedDt);
    outside.step(outside.fixedDt);
    worst = Math.max(worst, Math.abs(drag.q.crank - torque.q.crank), Math.abs(drag.base.p[0] - torque.base.p[0]), Math.abs(drag.base.v[0] - torque.base.v[0]),
      Math.abs(drag.q.rearWheel - torque.q.rearWheel), Math.abs(drag.base.p[1] - torque.base.p[1]), Math.abs(drag.q.pedalR - torque.q.pedalR));
  }
  assert.ok(drag.base.v[0] > 0.4 && drag.base.p[0] > 0.2, `the bike is driven forward: ${drag.base.p[0]} m, ${drag.base.v[0]} m/s`);
  assert.ok(drag.q.crank > 0.4 && drag.telemetry.freewheel.engaged && drag.telemetry.chainTension > 100, 'through the chain');
  assert.ok(worst < 1e-9, `drag and crank torque differ by ${worst}`);
  // the rider stands on the bike either way, so the ground carries no more than before
  const load = drag.telemetry.wheelLoad.front + drag.telemetry.wheelLoad.rear;
  assert.ok(Math.abs(load - load0) < 2, `wheel loads changed by ${load - load0} N`);
  // the same push from outside also leans 250 N on the bike and shoves it along
  const outsideLoad = outside.telemetry.wheelLoad.front + outside.telemetry.wheelLoad.rear;
  assert.ok(outsideLoad - load0 > 200, `an outside push adds ${outsideLoad - load0} N to the wheels`);
  assert.ok(outside.base.v[0] > 1.5 * drag.base.v[0], 'and accelerates the bike harder');
});

test('tracing a forward circle on a pedal rides the bike away', () => {
  const sim = onFlat();
  const r = circleDrag(sim, { rate: 4, follow: true });
  assert.ok(r.dx > 3, `the bike went ${r.dx} m`);
  assert.ok(sim.base.v[0] > 1, `at ${sim.base.v[0]} m/s`);
  assert.ok(r.maxTension > 100, `chain tension ${r.maxTension} N`);
  assert.ok(r.crank > 8, `the cranks turned ${r.crank} rad forward`);
  // rolling, not sliding: the loaded tyre rolls on a slightly smaller radius
  const ratio = r.dx / (r.wheel * WHEEL.rear.tyreRadius);
  assert.ok(ratio > 0.97 && ratio < 1.0, `moved ${ratio.toFixed(3)} of the rear wheel's rolling distance`);
});

test('a pedal held down against a locked rear wheel puts no net force on the bike', () => {
  const sim = onFlat('upright', { brakeRear: 1 });
  const load0 = sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear;
  const x0 = sim.base.p[0], y0 = sim.base.p[1];
  const f = sim.addForce({ body: 'pedalR', point: ON_AXLE, force: [0, -300, 0], ...FRAME });
  run(sim, 3);
  assert.ok(sim.telemetry.chainTension > 500, `the chain holds the crank: ${sim.telemetry.chainTension} N`);
  assert.ok(Math.abs(sim.qd.crank) < 1e-3 && Math.abs(sim.base.v[0]) < 1e-4, 'nothing moves');
  const load = sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear;
  assert.ok(Math.abs(load - load0) < 0.05, `the wheels carry ${load - load0} N more`);
  assert.ok(Math.abs(load0 - BIKE_MASS * 9.81) < 0.5, 'which is the weight of the bike');
  const grip = sim.telemetry.tyre.front.force[0] + sim.telemetry.tyre.rear.force[0];
  assert.ok(Math.abs(grip) < 0.01, `the ground pushes along the bike with ${grip} N`);
  // chain tension squats the suspension a few millimetres, which shifts the BB over the locked wheel
  assert.ok(Math.abs(sim.base.p[0] - x0) < 5e-3, `the bike moved ${sim.base.p[0] - x0} m`);
  // the same force from outside presses the bike into the ground
  f.relativeTo = 'world';
  run(sim, 3);
  const pressed = sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear;
  assert.ok(Math.abs(pressed - load0 - 300) < 0.5, `an outside push adds ${pressed - load0} N`);
  assert.ok(sim.base.p[1] < y0 - 1e-3, 'and sinks it into its suspension');
});

// ----------------------------------------------------------------- momentum
function floating(substep, spin) {
  const sim = createBikeSim({ mode: 'free', params: { substep, aero: { cdaBike: 0, cdaRider: 0 } } });
  sim.controls.gravity = 0;
  if (spin) sim.debug.setBase([0, 2, 0], [0.1, 0.2, -0.1, 0.96], [1.5, 2, -0.5], [2.0, 3.0, 1.5]);
  else sim.debug.setBase([0, 2, 0], [0, 0, 0, 1]);
  return sim;
}

// Worst change of the simulation's own momentum record over 2 s of a drag on one pedal and a push on the other,
// with a second damper on the drag and a damper on the push if `steadied`.
function momentumDrift(substep, spring, steadied = false) {
  const sim = floating(substep, true);
  const m = sim.debug.momentum;
  sim.step(sim.fixedDt);
  const m0 = m.slice();
  let s = null, impulse = 0;
  if (spring) {
    s = sim.addSpring({ body: 'pedalR', point: [0.03, 0.01, 0.05], ...DRAG, ...spring, ...(steadied ? { steadyPoint: [0, 0, 0.05], steadyDamping: 70 } : {}) });
    sim.addForce({ body: 'pedalL', point: [0.02, 0, -0.05], force: [30, -80, 20], ...spring, ...(steadied ? { damping: 90 } : {}) });
  }
  let dP = 0, dL = 0;
  run(sim, 2, (t) => {
    if (s) {
      const c = sim.base.p, a = 5 * t;
      s.target[0] = c[0] + 0.25 * Math.cos(a);
      s.target[1] = c[1] + 0.25 * Math.sin(a);
      s.target[2] = c[2] + 0.1 + 0.1 * Math.sin(2 * a);
      impulse += s.magnitude * DT;
    }
    dP = Math.max(dP, Math.hypot(m[0] - m0[0], m[1] - m0[1], m[2] - m0[2]));
    dL = Math.max(dL, Math.hypot(m[3] - m0[3], m[4] - m0[4], m[5] - m0[5]));
  });
  assert.equal(sim.faults, 0);
  assert.equal(sim.telemetry.contactCount, 0);
  return { dP, dL, P: Math.hypot(m0[0], m0[1], m0[2]), L: Math.hypot(m0[3], m0[4], m0[5]), impulse, crank: sim.q.crank };
}

test('zero gravity: frame-reacted forces on the pedals leave linear and angular momentum alone', () => {
  const none = momentumDrift(1 / 1800, null);
  const reacted = momentumDrift(1 / 1800, FRAME);
  const fine = momentumDrift(1 / 3600, FRAME);
  const outside = momentumDrift(1 / 1800, {});
  assert.ok(reacted.P > 40 && reacted.L > 30, `the bike is moving and tumbling: momentum ${reacted.P}, angular momentum ${reacted.L}`);
  assert.ok(reacted.impulse > 200, `the drag exchanged ${reacted.impulse} N s with the pedal`);
  assert.ok(Math.abs(reacted.crank) > 1, 'and turned the cranks');
  assert.ok(reacted.dP < 2e-5 * reacted.P, `linear momentum changed by ${reacted.dP.toExponential(2)} of ${reacted.P.toFixed(1)}`);
  assert.ok(reacted.dL < 2e-5 * reacted.L, `angular momentum changed by ${reacted.dL.toExponential(2)} of ${reacted.L.toFixed(1)}`);
  // what is left is the integrator's own drift: no larger than without any user force, and second order in the step
  assert.ok(reacted.dP < 1.5 * none.dP && reacted.dL < 1.5 * none.dL, `drift ${reacted.dP.toExponential(2)}, ${reacted.dL.toExponential(2)} against ${none.dP.toExponential(2)}, ${none.dL.toExponential(2)} with no force`);
  assert.ok(fine.dP < reacted.dP / 2.5 && fine.dL < reacted.dL / 2.5, `half the step leaves ${fine.dP.toExponential(2)} and ${fine.dL.toExponential(2)}`);
  // the same forces from outside change it by about their impulse
  assert.ok(outside.dP > 20 && outside.dL > 20, `outside forces changed it by ${outside.dP} and ${outside.dL}`);
});

test('zero gravity, from rest: one step of a frame-reacted drag creates no momentum at all', () => {
  for (const [spring, exact] of [[FRAME, true], [{}, false]]) {
    const sim = floating(1 / 1800, false);
    const s = sim.addSpring({ body: 'pedalR', point: [0.03, 0.01, 0.05], target: [0.6, 2.4, 0.5], ...DRAG, ...spring });
    sim.addForce({ body: 'crank', point: [0.1, 0.05, 0.02], force: [50, -20, 10], ...spring });
    sim.addForce({ body: 'pedalL', point: [0.02, 0, -0.05], force: [30, -80, 20], ...spring });
    sim.step(sim.fixedDt);
    // the record is taken at the middle of the step, where half of each outside force's impulse has arrived
    const m = sim.debug.momentum;
    const P = Math.hypot(m[0], m[1], m[2]), L = Math.hypot(m[3], m[4], m[5]);
    assert.ok(Math.abs(s.magnitude - 400) < 1e-6 && Math.abs(sim.qd.crank) > 0.1, 'the capped spring pulls and the crank answers');
    if (exact) assert.ok(P < 1e-5 && L < 1e-5, `momentum ${P}, angular momentum ${L}`);
    else assert.ok(P > 0.05 && L > 0.05, `outside forces: momentum ${P}, angular momentum ${L}`);
  }
});

test('a frame-reacted impulse sets the cranks spinning without changing the momentum of the bike', () => {
  // modest and near the pedal axle: a hard strike would run the pedal into its speed limit, which is not momentum's business
  const J = [0.6, -1, 0.4], AT = [0.02, 0.01, 0.03];
  for (const mode of ['free', 'upright']) {
    const sim = createBikeSim({ mode });
    if (mode === 'free') {
      sim.controls.gravity = 0;
      sim.debug.setBase([0.3, 2, -0.2], [0.1, -0.2, 0.3, 0.927], [0.5, 0.2, -0.3], [0.4, -0.3, 0.6]);
    }
    for (const body of ['crank', 'pedalR', 'pedalL']) {
      const before = momentum(sim), rate = sim.qd.crank;
      sim.applyImpulse(body, AT, J, FRAME);
      const after = momentum(sim);
      const dp = sub(after.p, before.p), dL = sub(after.L, before.L);
      // held upright, the constraint that keeps the bike in its plane takes the out-of-plane part
      if (mode === 'upright') dp[2] = dL[0] = dL[1] = 0;
      assert.ok(norm(dp) < 1e-9, `${mode}, ${body}: momentum changed by ${dp}`);
      assert.ok(norm(dL) < 1e-9, `${mode}, ${body}: angular momentum changed by ${dL}`);
      assert.ok(Math.abs(sim.qd.crank - rate) > 1, `${mode}, ${body}: crank rate changed by ${sim.qd.crank - rate} rad/s`);
    }
    // the default is still a strike from outside
    const before = momentum(sim);
    sim.applyImpulse('pedalR', AT, J);
    const d = sub(momentum(sim).p, before.p);
    if (mode === 'free') assert.ok(norm(sub(d, J)) < 1e-9, `an outside impulse adds itself: ${d}`);
    else assert.ok(Math.abs(d[0] - J[0]) < 1e-9 && Math.abs(d[1] - J[1]) < 1e-9, `an outside impulse adds its in-plane part: ${d}`);
  }
});

// ------------------------------------------------------ back-pedal by torque
test('back-pedalling by crank torque for 10 s on flat ground moves the bike less than 1 mm', () => {
  // the Back-pedal action: a speed controller with BACKPEDAL's numbers from actions.js
  const action = (sim) => Math.max(-3, Math.min(3, 0.3 * (-10 - sim.qd.crank)));
  const cases = [['the Back-pedal action', action], ['-5 N m', () => -5], ['a -40 N m kick', () => -40]];
  for (const rider of [0, 80]) {
    for (const [label, torque] of cases) {
      const sim = onFlat('upright', { riderMass: rider });
      const x0 = sim.base.p[0], rear0 = sim.q.rearWheel, front0 = sim.q.frontWheel, crank0 = sim.q.crank, clicks0 = sim.telemetry.freewheel.clicks;
      let maxShift = 0;
      run(sim, 10, () => {
        sim.controls.crankTorque = torque(sim);
        maxShift = Math.max(maxShift, Math.abs(sim.base.p[0] - x0));
      });
      const what = `rider ${rider} kg, ${label}`;
      assert.ok(sim.q.crank - crank0 < -60 && sim.telemetry.freewheel.clicks - clicks0 > 500, `${what}: the cranks spin backward and the freewheel clicks`);
      assert.ok(!sim.telemetry.freewheel.engaged);
      assert.ok(maxShift < 1e-3, `${what}: the bike moved ${(1000 * maxShift).toFixed(3)} mm`);
      assert.ok(Math.abs(sim.q.rearWheel - rear0) * WHEEL.rear.tyreRadius < 1e-3, `${what}: the rear wheel rolled ${sim.q.rearWheel - rear0} rad`);
      assert.ok(Math.abs(sim.q.frontWheel - front0) * WHEEL.front.tyreRadius < 1e-3, `${what}: the front wheel rolled ${sim.q.frontWheel - front0} rad`);
      // standing, not creeping: before the tyres had a static hold this was a steady 2 mm/s
      assert.ok(Math.abs(sim.base.v[0]) < 1e-5 && Math.abs(sim.qd.rearWheel) < 1e-5, `${what}: still moving at ${sim.base.v[0]} m/s`);
    }
  }
});

test('a standing bike holds against a push below its rolling resistance and rolls for one above it', () => {
  for (const rider of [0, 80]) {
    const resistance = 0.006 * (BIKE_MASS + rider) * 9.81;
    const held = onFlat('upright', { riderMass: rider });
    const x0 = held.base.p[0];
    held.addForce({ body: 'frame', point: [0, 0.3, 0], force: [0.8 * resistance, 0, 0] });
    run(held, 5);
    assert.ok(held.base.p[0] - x0 < 1e-3 && Math.abs(held.base.v[0]) < 1e-5, `rider ${rider}: ${0.8 * resistance} N moved it ${held.base.p[0] - x0} m`);
    const pushed = onFlat('upright', { riderMass: rider });
    pushed.addForce({ body: 'frame', point: [0, 0.3, 0], force: [1.3 * resistance, 0, 0] });
    run(pushed, 5);
    assert.ok(pushed.base.p[0] - x0 > 0.1 && pushed.base.v[0] > 0.04, `rider ${rider}: ${1.3 * resistance} N moved it ${pushed.base.p[0] - x0} m`);
  }
});

test('rolling resistance at speed is what it was: crr times the load', () => {
  // decelerations recorded before the tyres got their static hold, m/s^2
  for (const [rider, was] of [[0, 0.049824], [80, 0.057825]]) {
    // no other loss, so the deceleration is the rolling resistance alone
    const sim = onFlat('upright', { riderMass: rider }, { aero: { cdaBike: 0, cdaRider: 0 }, wheel: { viscous: 0, coulomb: 0 }, freewheel: { drag: 0 } });
    const mEff = BIKE_MASS + rider + MASS.frontWheel.I[2] / WHEEL.front.tyreRadius ** 2 + MASS.rearWheel.I[2] / WHEEL.rear.tyreRadius ** 2;
    const push = sim.addForce({ body: 'frame', point: [0, 0, 0], force: [2 * (BIKE_MASS + rider), 0, 0] });
    run(sim, 2);
    sim.removeForce(push);
    run(sim, 1);
    const v0 = sim.base.v[0];
    run(sim, 3);
    const decel = (v0 - sim.base.v[0]) / 3;
    const expected = (0.006 * (BIKE_MASS + rider) * 9.81) / mEff;
    assert.ok(v0 > 3 && Math.abs(decel / expected - 1) < 0.05, `rider ${rider}: deceleration ${decel} m/s^2, expected ${expected}`);
    assert.ok(Math.abs(decel / was - 1) < 1e-3, `rider ${rider}: deceleration ${decel} m/s^2, was ${was}`);
  }
});

// ----------------------------------------------------------- outside drags
test('an outside drag on the frame, the saddle or a wheel still moves the bike as before', () => {
  const cases = [
    ['frame', [0.2, 0.4, 0], -0.5],
    ['frame', [0.2, 0.4, 0], 0.5],
    ['saddle', [0, 0.1, 0], -0.5],
    ['rearWheel', [0, 0, 0], -0.5],
    ['frontWheel', [0, 0, 0], 0.5],
  ];
  for (const [body, point, pull] of cases) {
    for (const spring of [{}, { relativeTo: 'world' }]) {
      const sim = onFlat();
      const x0 = sim.base.p[0];
      const p0 = sim.pointWorld(body, point);
      const s = sim.addSpring({ body, point, target: [p0[0] + pull, p0[1], p0[2]], ...DRAG, ...spring });
      assert.equal(s.relativeTo, 'world');
      sim.step(DT);
      assert.ok(s.magnitude > 250 && s.force[0] * pull > 0, `${body}: the spring pulls with ${s.magnitude} N`);
      run(sim, 0.25 - DT);
      assert.ok(Math.abs(sim.base.v[0]) > 1.5 && sim.base.v[0] * pull > 0, `${body}: the bike is under way at ${sim.base.v[0]} m/s`);
      run(sim, 1.75);
      // the bike follows the hand the whole 0.5 m and stops there
      const dx = sim.base.p[0] - x0;
      assert.ok(Math.abs(dx - pull) < 1e-3, `${body} pulled ${pull} m: the bike moved ${dx} m`);
      assert.ok(Math.abs(sim.base.v[0]) < 1e-3);
    }
  }
});

test('relativeTo: the default is the world, the handle shows it and an unknown value is refused', () => {
  const sim = createBikeSim({ mode: 'upright' });
  assert.equal(sim.addForce({ body: 'pedalR' }).relativeTo, 'world');
  assert.equal(sim.addSpring({ body: 'pedalR' }).relativeTo, 'world');
  assert.equal(sim.addForce({ body: 'pedalR', relativeTo: 'frame' }).relativeTo, 'frame');
  assert.equal(sim.addSpring({ body: 'crank', relativeTo: 'frame' }).relativeTo, 'frame');
  assert.equal(sim.addSpring({ body: 'crank', relativeTo: null }).relativeTo, 'world');
  assert.throws(() => sim.addForce({ body: 'pedalR', relativeTo: 'rider' }), /relativeTo/);
  assert.throws(() => sim.addSpring({ body: 'pedalR', relativeTo: 'ground' }), /relativeTo/);
  assert.throws(() => sim.applyImpulse('pedalR', [0, 0, 0], [1, 0, 0], { relativeTo: 'saddle' }), /relativeTo/);
  sim.clearForces();
  // a force the frame applies to itself is no force at all
  sim.settle(1);
  const before = [...sim.base.p, ...sim.base.q, sim.q.forkLower, sim.q.swingarm];
  sim.addForce({ body: 'frame', point: [0.3, 0.5, 0], force: [300, -500, 0], relativeTo: 'frame' });
  sim.addSpring({ body: 'frame', point: [0.3, 0.5, 0], target: [5, 5, 0], stiffness: 1e4, relativeTo: 'frame' });
  sim.applyImpulse('frame', [0.3, 0.5, 0], [40, 20, 0], { relativeTo: 'frame' });
  run(sim, 0.5);
  const after = [...sim.base.p, ...sim.base.q, sim.q.forkLower, sim.q.swingarm];
  for (let i = 0; i < before.length; i++) assert.ok(Math.abs(after[i] - before[i]) < 1e-6, `value ${i} moved by ${after[i] - before[i]}`);
});

// --------------------------------------------------------------- work stand
test('stand: with the frame clamped a frame-reacted drag is the same as an outside one', () => {
  for (const rate of [4, -4]) {
    const a = onFlat('stand'), b = onFlat('stand');
    const ra = circleDrag(a, { rate, spring: FRAME }), rb = circleDrag(b, { rate, spring: {} });
    for (const key of ['crank', 'wheel']) assert.ok(Math.abs(ra[key] - rb[key]) < 1e-6, `rate ${rate}, ${key}: ${ra[key]} against ${rb[key]}`);
    assert.equal(ra.clicks, rb.clicks);
    assert.equal(ra.dx, 0);
    if (rate > 0) {
      assert.ok(ra.crank > 14 && ra.wheel > 20 && ra.maxTension > 100, `forward: crank ${ra.crank} rad, wheel ${ra.wheel} rad`);
    } else {
      // freewheel drag turns the lifted wheel slowly backward, as on a real bike: about a quarter turn in these 4 s
      assert.ok(ra.crank < -14 && ra.clicks > 120, `backward: crank ${ra.crank} rad, ${ra.clicks} clicks`);
      assert.ok(ra.wheel < 0 && ra.wheel > -2.5 && a.qd.rearWheel < 0 && a.qd.rearWheel > -1.5, `the wheel turned ${ra.wheel} rad and drifts at ${a.qd.rearWheel} rad/s`);
    }
  }
});

test('stand: pedalling by crank torque is unchanged', () => {
  // numbers recorded before the frame-reacted forces and the static rolling resistance were added
  const sim = createBikeSim({ mode: 'stand' });
  sim.controls.crankTorque = 20;
  run(sim, 1);
  const forward = [sim.q.crank, sim.qd.crank, sim.q.rearWheel, sim.qd.rearWheel];
  const was = [17.198947, 25.527773, 28.615328, 42.546403];
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(forward[i] - was[i]) < 1e-5, `forward value ${i}: ${forward[i]}, was ${was[i]}`);
  assert.equal(sim.telemetry.freewheel.clicks, 0);

  const back = createBikeSim({ mode: 'stand' });
  const c0 = back.telemetry.freewheel.clicks;
  run(back, 3, () => {
    back.controls.crankTorque = Math.max(-3, Math.min(3, 0.3 * (-10 - back.qd.crank)));
  });
  const backward = [back.q.crank, back.qd.crank, back.q.rearWheel, back.qd.rearWheel];
  const wasBack = [-24.637483, -8.359544, -0.915865, -0.573881];
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(backward[i] - wasBack[i]) < 1e-5, `backward value ${i}: ${backward[i]}, was ${wasBack[i]}`);
  assert.equal(back.telemetry.freewheel.clicks - c0, 230);
});

// ------------------------------------------- dampers that steady the cranks
// what a hand on the pedal axle feels of the cranks (interact.js: CRANK_INERTIA), and the damper the
// pin tool gives a force left there: twice critical for the swing of the cranks in that force
const CRANK_MASS = 0.02 / (CRANK * CRANK);
const pinDamping = (newtons) => 2 * 2 * Math.sqrt((newtons * CRANK_MASS) / CRANK);

test('a force left on a pedal with a damper swings the cranks to it and stops; without one they whirl and the bike rides away', () => {
  const cases = [['up, 400 N', [0, 400, 0], 0], ['back and a little up, 100 N', [-100, 20, 0], 0], ['up, 400 N, rider aboard', [0, 400, 0], 80]];
  for (const [name, force, riderMass] of cases) {
    const sim = onFlat('upright', { riderMass }), bare = onFlat('upright', { riderMass });
    const x0 = sim.base.p[0], crank0 = sim.q.crank;
    const f = sim.addForce({ body: 'pedalR', point: ON_AXLE, force, ...FRAME, damping: pinDamping(norm(force)) });
    bare.addForce({ body: 'pedalR', point: ON_AXLE, force, ...FRAME });
    let maxShift = 0, peak = 0, forward = 0, was = crank0;
    run(sim, 10, () => {
      maxShift = Math.max(maxShift, Math.abs(sim.base.p[0] - x0));
      peak = Math.max(peak, Math.abs(sim.qd.crank));
      if (sim.q.crank > was) forward += sim.q.crank - was;
      was = sim.q.crank;
    });
    run(bare, 10);
    assert.ok(maxShift < 1e-3, `${name}: the bike moved ${(1000 * maxShift).toFixed(3)} mm in 10 s`);
    assert.ok(sim.q.crank - crank0 < -1 && forward < 1e-3, `${name}: the cranks swung ${sim.q.crank - crank0} rad, ${forward} rad of it forward`);
    assert.ok(peak < 20 && Math.abs(sim.qd.crank) < 1e-3, `${name}: the cranks reached ${peak} rad/s and end at ${sim.qd.crank} rad/s`);
    // at rest the pedal hangs downstream of the axle in the force, as far as the crank bearing's friction lets it settle
    const arm = sub(sim.pointWorld('pedalR', ON_AXLE), sim.pointWorld('crank', [0, 0, 0]));
    const along = (arm[0] * force[0] + arm[1] * force[1]) / Math.hypot(arm[0], arm[1]) / norm(force);
    assert.ok(along > 0.999, `${name}: the cranks rest ${(Math.acos(Math.min(1, along)) * 180) / Math.PI} degrees off the line of the force`);
    // the handle goes on showing the force that was left, not what the damper adds to it
    assert.deepEqual(f.force, force);
    assert.equal(f.damping, pinDamping(norm(force)));
    assert.ok(bare.base.p[0] - x0 > 1, `${name}: without the damper the bike went ${bare.base.p[0] - x0} m`);
  }
});

test('a damped push down on the forward pedal still drives the bike through the chain', () => {
  const sim = onFlat(), bare = onFlat();
  const x0 = sim.base.p[0];
  sim.addForce({ body: 'pedalR', point: ON_AXLE, force: [0, -200, 0], ...FRAME, damping: pinDamping(200) });
  bare.addForce({ body: 'pedalR', point: ON_AXLE, force: [0, -200, 0], ...FRAME });
  let tension = 0;
  run(sim, 4, () => {
    tension = Math.max(tension, sim.telemetry.chainTension);
  });
  run(bare, 4);
  const dx = sim.base.p[0] - x0, was = bare.base.p[0] - x0;
  assert.ok(tension > 100 && dx > 3, `chain tension ${tension} N, the bike went ${dx} m`);
  // the damper takes some of the stroke's work, no more than a third of the distance
  assert.ok(dx < was && dx > 0.67 * was, `${dx} m with the damper, ${was} m without`);
});

test('the damper of a constant force: none by default, and zero, a negative number, NaN, Infinity or text are none', () => {
  for (const reaction of [FRAME, {}]) {
    const runs = [{}, { damping: 0 }, { damping: -30 }, { damping: NaN }, { damping: Infinity }, { damping: 'much' }, { damping: null }, { damping: 55 }].map((extra) => {
      const sim = onFlat();
      sim.addForce({ body: 'pedalR', point: [0.03, 0.005, 0.05], force: [-60, 90, 0], ...reaction, ...extra });
      run(sim, 1);
      assert.equal(sim.faults, 0);
      return stateNumbers(sim);
    });
    assert.ok(runs[0].every(Number.isFinite));
    for (let i = 1; i < 7; i++) assert.deepEqual(runs[i], runs[0], `variant ${i} differs from a force with no damper`);
    assert.notDeepEqual(runs[7], runs[0], 'a real damper changes the motion');
  }
});

test('zero gravity: a damped force from outside brings its point to force over damping', () => {
  const sim = floating(1 / 1800, false);
  const at = [0.3, 0.45, 0.1], force = [20, 10, 5], damping = 40;
  sim.addForce({ body: 'frame', point: at, force, damping });
  run(sim, 12);
  const v = sim.pointVelocity('frame', at);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(v[k] - force[k] / damping) < 0.01 * norm(force) / damping, `the point moves at ${v}, force over damping is ${force.map((x) => x / damping)}`);
});

test('zero gravity: the dampers of frame-reacted forces leave linear and angular momentum alone', () => {
  const plain = momentumDrift(1 / 1800, FRAME);
  const damped = momentumDrift(1 / 1800, FRAME, true);
  assert.ok(Math.abs(damped.crank - plain.crank) > 0.1, `the dampers changed the motion of the cranks: ${damped.crank} rad against ${plain.crank} rad`);
  assert.ok(damped.dP < 2e-5 * damped.P, `linear momentum changed by ${damped.dP.toExponential(2)} of ${damped.P.toFixed(1)}`);
  assert.ok(damped.dL < 2e-5 * damped.L, `angular momentum changed by ${damped.dL.toExponential(2)} of ${damped.L.toFixed(1)}`);
  assert.ok(damped.dP < 1.5 * plain.dP && damped.dL < 1.5 * plain.dL, `drift ${damped.dP.toExponential(2)}, ${damped.dL.toExponential(2)} against ${plain.dP.toExponential(2)}, ${plain.dL.toExponential(2)} without dampers`);
  // from rest, one step with everything moving off: no momentum at all
  const sim = floating(1 / 1800, false);
  sim.addSpring({ body: 'pedalR', point: [0.03, 0.01, 0.05], target: [0.6, 2.4, 0.5], ...DRAG, ...FRAME, steadyPoint: [0, 0, 0.05], steadyDamping: 70 });
  sim.addForce({ body: 'pedalL', point: [0.02, 0, -0.05], force: [30, -80, 20], ...FRAME, damping: 90 });
  for (let i = 0; i < 3; i++) sim.step(sim.fixedDt);
  const m = sim.debug.momentum;
  const P = Math.hypot(m[0], m[1], m[2]), L = Math.hypot(m[3], m[4], m[5]);
  assert.ok(Math.abs(sim.qd.crank) > 0.1 && P < 1e-5 && L < 1e-5, `crank at ${sim.qd.crank} rad/s, momentum ${P}, angular momentum ${L}`);
});

test('the second damper of a spring steadies the cranks where the spring alone lets them bounce, and is no part of the pull shown', () => {
  // a pull up on a corner of the pedal, damped where it acts only as much as steadies the pedal's own tipping (the app's numbers at 400 N)
  const EDGE = [0.035, 0.006, 0.06], AXLE = [0, 0, 0.06], k = 1600, light = 0.5 * 2 * Math.sqrt(k * CRANK_MASS), atAxle = 2 * Math.sqrt(k * CRANK_MASS);
  const pulled = (extra, seconds = 1.5) => {
    const sim = onFlat();
    const x0 = sim.base.p[0], crank0 = sim.q.crank;
    const from = sim.pointWorld('pedalR', EDGE);
    const s = sim.addSpring({ body: 'pedalR', point: EDGE, target: [from[0], from[1] + 0.1, from[2]], stiffness: k, damping: light, ...FRAME, ...extra });
    const out = { s, maxShift: 0, forward: 0, tension: 0 };
    let was = crank0;
    run(sim, seconds, () => {
      out.maxShift = Math.max(out.maxShift, Math.abs(sim.base.p[0] - x0));
      out.tension = Math.max(out.tension, sim.telemetry.chainTension);
      if (sim.q.crank > was) out.forward += sim.q.crank - was;
      was = sim.q.crank;
    });
    out.crank = sim.q.crank - crank0;
    out.stretch = k * norm(sub(s.target, sim.pointWorld('pedalR', EDGE)));
    out.state = stateNumbers(sim);
    return out;
  };
  // alone, the spring lets the cranks coast on while the pedal tips: they overshoot, swing back forward and drive the bike
  const free = pulled({});
  assert.ok(free.forward > 0.05 && free.tension > 50 && free.maxShift > 5e-3, `the spring alone: cranks back forward ${free.forward} rad, chain tension ${free.tension} N, bike moved ${free.maxShift} m`);
  // with the cranks damped at the pedal axle they go to the pull and stop
  const steadied = pulled({ steadyPoint: AXLE, steadyDamping: atAxle });
  assert.ok(steadied.crank < -0.3 && steadied.forward < 1e-3, `steadied: the cranks turned ${steadied.crank} rad, ${steadied.forward} rad of it forward`);
  assert.ok(steadied.maxShift < 1e-3 && steadied.tension < 1, `steadied: the bike moved ${(1000 * steadied.maxShift).toFixed(3)} mm, chain tension ${steadied.tension} N`);
  // a very stiff one holds them, and the handle still shows the pull of the spring alone
  const held = pulled({ steadyPoint: AXLE, steadyDamping: 2e4 }, 0.25);
  assert.ok(Math.abs(held.crank) < 0.02, `held at the pedal axle the cranks turned ${held.crank} rad`);
  assert.ok(held.stretch > 100 && Math.abs(held.s.magnitude - held.stretch) < 0.02 * held.stretch, `the handle shows ${held.s.magnitude} N, the spring is stretched to ${held.stretch} N`);
  assert.ok(held.maxShift < 1e-3, 'and the frame takes it all: the bike stays');
  assert.deepEqual(held.s.steadyPoint, AXLE);
  assert.equal(free.s.steadyPoint, null);
  assert.equal(free.s.steadyDamping, 0);
  // a damper that is not a positive number, or that has no point, is none
  const none = [{ steadyDamping: 500 }, { steadyPoint: AXLE }, { steadyPoint: AXLE, steadyDamping: -5 }, { steadyPoint: AXLE, steadyDamping: NaN },
    { steadyPoint: AXLE, steadyDamping: Infinity }, { steadyPoint: [NaN, 0, 0.06], steadyDamping: 500 }];
  for (const extra of none) assert.deepEqual(pulled(extra).state, free.state, `${JSON.stringify(extra)} changed the motion`);
  // and the same run twice gives the same bits
  assert.deepEqual(pulled({ steadyPoint: AXLE, steadyDamping: atAxle }).state, steadied.state);
  // from outside, the second damper works against the world: it slows a bike that is pulled along by the saddle
  const towed = (extra) => {
    const sim = onFlat();
    const x0 = sim.base.p[0], from = sim.pointWorld('saddle', [0, 0.1, 0]);
    sim.addSpring({ body: 'saddle', point: [0, 0.1, 0], target: [from[0] + 0.5, from[1], from[2]], ...DRAG, ...extra });
    run(sim, 0.25);
    return sim.base.p[0] - x0;
  };
  const fast = towed({}), slow = towed({ steadyPoint: [0, 0, 0], steadyDamping: 400 });
  assert.ok(fast > 0.2 && slow > 0.02 && slow < 0.6 * fast, `towed ${fast} m in a quarter second, with the second damper ${slow} m`);
});

// Young-generation collections while a simulation steps `frames` frames, after a warm-up that lets the engine compile the step.
async function scavengesWhile(sim, frames) {
  run(sim, 40);
  const seen = [];
  const observer = new PerformanceObserver((list) => seen.push(...list.getEntries()));
  observer.observe({ entryTypes: ['gc'] });
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) sim.step(DT);
  const t1 = performance.now();
  // the entries are delivered after the loop
  await new Promise((resolve) => setTimeout(resolve, 30));
  observer.disconnect();
  assert.equal(sim.faults, 0);
  return seen.filter((e) => e.detail.kind === constants.NODE_PERFORMANCE_GC_MINOR && e.startTime >= t0 && e.startTime <= t1).length;
}

test('stepping with damped forces and second dampers allocates nothing', async () => {
  // several of each kind, with fractions for numbers: one boxed number per element and substep would fill the nursery many times over
  const loaded = (dampers) => {
    const sim = onFlat();
    const at = sim.pointWorld('pedalR', [0.035, 0.006, 0.06]);
    for (let i = 0; i < 3; i++) {
      const c = dampers ? 31.7 + 7.3 * i : 0;
      sim.addForce({ body: 'pedalR', point: [0.01 * i, 0, 0.06], force: [-20.5 - i, 30.25, 0], ...FRAME, damping: c });
      sim.addForce({ body: 'crank', point: [0.1, 0.01 * i, 0.07], force: [-3.3, 4.4 + i, 0], ...FRAME, damping: c });
      sim.addForce({ body: 'saddle', point: [0, 0.1, 0.01 * i], force: [1.1, -2.2, 0.3 * i], damping: c });
    }
    sim.addSpring({ body: 'pedalL', point: [0.03, 0.005, -0.06], target: [at[0] - 0.1, at[1] + 0.05, -at[2]], stiffness: 300.5, damping: 12.25, maxForce: 80.5, ...FRAME,
      ...(dampers ? { steadyPoint: [0, 0, -0.06], steadyDamping: 44.4 } : {}) });
    return sim;
  };
  const plain = await scavengesWhile(loaded(false), 3000);
  const damped = await scavengesWhile(loaded(true), 3000);
  // a collection or two come from the engine's own bookkeeping of the handles either way
  assert.ok(damped <= plain + 3, `${damped} collections in 3000 frames with the dampers, ${plain} without`);
});

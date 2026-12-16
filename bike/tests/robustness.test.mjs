// Abuse: strong drag springs on every kind of body, random controls, bad
// input, and bit-for-bit repeatability.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PT } from '../src/spec.js';
import { makeSim, run, lcg, createWatch, isFiniteState, stateNumbers } from './helpers.mjs';

const GRABS = [
  ['pedal', 'pedalR', [0.04, 0.005, 0.09]],
  ['bar end', 'steer', PT.steer.barEnd],
  ['saddle', 'saddle', [0.05, 0.13, 0.03]],
  ['rear axle', 'rearWheel', [0, 0, 0]],
];

// A 3 kN drag spring whose far end jumps around within about 0.6 m, held for 2 s.
function yank(mode, rider, stiffness, body, point, rnd) {
  const sim = makeSim(mode, { riderMass: rider });
  sim.settle(1);
  const home = sim.pointWorld(body, point);
  const spring = sim.addSpring({ body, point, target: home, stiffness, maxForce: 3000 });
  const watch = createWatch();
  let peakForce = 0;
  run(sim, 2, (s, i) => {
    if (i % 10 === 0) {
      spring.target[0] = home[0] + (rnd() - 0.5) * 1.2;
      spring.target[1] = home[1] + (rnd() - 0.3) * 1.0;
      spring.target[2] = home[2] + (rnd() - 0.5) * 1.2;
    }
    watch.look(sim);
    peakForce = Math.max(peakForce, spring.magnitude);
  });
  sim.removeForce(spring);
  run(sim, 2, () => watch.look(sim));
  return { sim, watch, peakForce };
}

for (const mode of ['stand', 'upright', 'free']) {
  test(`3 kN drag springs on pedal, bar end, saddle and rear axle in ${mode} mode`, () => {
    const rnd = lcg(5);
    for (const rider of [0, 80]) {
      for (const stiffness of [2e3, 2e5]) {
        for (const [label, body, point] of GRABS) {
          const { sim, watch, peakForce } = yank(mode, rider, stiffness, body, point, rnd);
          const what = `${label}, rider ${rider}, k ${stiffness}`;
          assert.ok(watch.finite, `${what}: state stays finite`);
          assert.equal(sim.faults, 0, `${what}: no solver fault`);
          assert.ok(peakForce > 500 && peakForce <= 3000 * (1 + 1e-9), `${what}: spring force ${peakForce} N is capped`);
          assert.ok(watch.speed < 40 && watch.spin < 60, `${what}: base speed ${watch.speed.toFixed(1)} m/s, spin ${watch.spin.toFixed(1)} rad/s`);
          assert.ok(watch.jointRate <= 300, `${what}: joint rate ${watch.jointRate.toFixed(0)}`);
          assert.ok(watch.excess < 0.002, `${what}: suspension travel exceeded by ${(watch.excess * 1e3).toFixed(2)} mm`);
          assert.ok(watch.steerExcess < (2 * Math.PI) / 180, `${what}: steering stop exceeded by ${watch.steerExcess} rad`);
          if (mode === 'stand') assert.ok(watch.speed === 0 && watch.spin === 0, `${what}: stand holds the frame`);
        }
      }
    }
  });
}

function randomControls(c, rnd) {
  c.brakeFront = rnd() < 0.3 ? rnd() * 1.5 - 0.2 : 0;
  c.brakeRear = rnd() < 0.3 ? rnd() * 1.5 - 0.2 : 0;
  c.crankTorque = rnd() < 0.6 ? (rnd() - 0.3) * 200 : 0;
  c.steerTarget = rnd() < 0.5 ? (rnd() - 0.5) * 3 : null;
  c.dropperLever = rnd() < 0.3 ? 1 : 0;
  c.riderMass = rnd() < 0.5 ? rnd() * 120 : 0;
  c.forkPressure = 0.5 + rnd();
  c.shockPressure = 0.5 + rnd();
  c.forkRebound = rnd();
  c.forkCompression = rnd();
  c.shockRebound = rnd();
  c.shockCompression = rnd();
  c.forkLockout = rnd() < 0.2;
  c.shockLockout = rnd() < 0.2;
  c.tirePressure = 12 + rnd() * 28;
  c.gravity = rnd() < 0.1 ? rnd() * 20 : 9.81;
  c.timeScale = rnd() < 0.2 ? rnd() * 2 : 1;
}

test('20 s of random controls in every mode: no NaN, speeds bounded', () => {
  for (const mode of ['stand', 'upright', 'free']) {
    const sim = makeSim(mode);
    const rnd = lcg(99);
    const watch = createWatch();
    run(sim, 20, (s, i) => {
      if (i % 15 === 0) randomControls(sim.controls, rnd);
      watch.look(sim);
    });
    assert.ok(watch.finite, `${mode}: state stays finite`);
    assert.equal(sim.faults, 0, `${mode}: no solver fault`);
    assert.ok(watch.speed < 40 && watch.spin < 60, `${mode}: base speed ${watch.speed.toFixed(1)}, spin ${watch.spin.toFixed(1)}`);
    assert.ok(watch.jointRate <= 300, `${mode}: joint rate ${watch.jointRate.toFixed(0)}`);
    assert.ok(watch.excess < 0.002, `${mode}: suspension travel exceeded by ${(watch.excess * 1e3).toFixed(2)} mm`);
    assert.ok(sim.q.saddle >= 0 && sim.q.saddle <= 0.1502, `${mode}: dropper at ${sim.q.saddle}`);
  }
});

test('nonsense input is ignored or clamped', () => {
  for (const mode of ['stand', 'upright', 'free']) {
    const sim = makeSim(mode);
    const c = sim.controls;
    Object.assign(c, {
      brakeFront: NaN, brakeRear: 7, crankTorque: Infinity, steerTarget: NaN, dropperLever: NaN, riderMass: -50,
      forkPressure: NaN, shockPressure: 0, forkRebound: -3, forkCompression: 9, shockRebound: NaN, shockCompression: undefined,
      tirePressure: -1, gravity: NaN, timeScale: NaN,
    });
    sim.applyImpulse('frame', [0, 0, 0], [NaN, 0, 0]);
    sim.setJoint('crank', NaN);
    sim.addForce({ body: 'steer', point: [0, 0.7, 0], force: [NaN, 5, 0] });
    sim.addSpring({ body: 'saddle', target: [NaN, 1, 0], stiffness: 1e4 });
    sim.addSpring({ body: 'rearWheel', target: [0, 1, 0], stiffness: -5, damping: NaN, maxForce: NaN });
    sim.addSpring({ body: 'frontWheel', point: [0.3, 0, 0], target: [1, 1, 1], stiffness: 1e9, maxForce: 3000 });
    assert.equal(sim.step(NaN), 0);
    assert.equal(sim.step(-1), 0);
    const watch = createWatch();
    run(sim, 3, () => watch.look(sim));
    assert.ok(watch.finite, `${mode}: state stays finite`);
    assert.ok(watch.speed <= 60 + 1e-9 && watch.jointRate <= 300, `${mode}: speeds are bounded`);
    assert.throws(() => sim.setMode('sideways'));
    assert.throws(() => sim.pointWorld('kickstand', [0, 0, 0]));
    assert.throws(() => sim.addForce({ body: 'kickstand' }));
    sim.clearForces();
    Object.assign(c, { brakeFront: 1, brakeRear: 1, crankTorque: 0, steerTarget: null, gravity: 9.81, timeScale: 1, riderMass: 0 });
    run(sim, 8);
    assert.ok(isFiniteState(sim));
    assert.ok(sim.telemetry.energy.kinetic < 1, `${mode}: calms down again, kinetic energy ${sim.telemetry.energy.kinetic}`);
  }
});

// A busy scripted run: riding, braking, steering, a drag spring, an impulse and mode changes.
function scripted() {
  const sim = makeSim('upright', { riderMass: 72 });
  const rnd = lcg(2024);
  const trace = [];
  let spring = null;
  for (let i = 0; i < 60 * 12; i++) {
    const c = sim.controls;
    if (i % 20 === 0) {
      c.crankTorque = rnd() * 120;
      c.brakeRear = rnd() < 0.2 ? rnd() : 0;
      c.steerTarget = (rnd() - 0.5) * 0.6;
    }
    if (i === 200) spring = sim.addSpring({ body: 'saddle', point: [0, 0.1, 0], target: [sim.base.p[0] + 1, 1.6, 0.5], stiffness: 3000, maxForce: 800 });
    if (i === 260) sim.removeForce(spring);
    if (i === 300) sim.setMode('free');
    if (i === 330) sim.applyImpulse('steer', PT.steer.barEnd, [0, 0, 30]);
    if (i === 600) sim.setMode('upright');
    if (i === 660) sim.setMode('stand');
    sim.step(i % 7 === 0 ? 1 / 45 : 1 / 60);
    if (i % 30 === 0) trace.push(...stateNumbers(sim));
  }
  trace.push(...stateNumbers(sim), sim.time, sim.telemetry.freewheel.clicks, sim.telemetry.contactCount);
  return trace;
}

test('the simulation is deterministic: identical runs give identical bits', () => {
  const a = scripted(), b = scripted();
  assert.equal(a.length, b.length);
  assert.ok(a.every(Number.isFinite));
  for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), `value ${i}: ${a[i]} vs ${b[i]}`);
});

test('substeps are fixed: the result does not depend on how frames are cut', () => {
  const runWith = (chunks) => {
    const sim = makeSim('upright', { riderMass: 80, crankTorque: 60 });
    let n = 0;
    for (let i = 0; i < chunks; i++) n += sim.step(1.2 / chunks);
    // top up for the rounding of the frame length
    while (n < Math.round(1.2 / sim.fixedDt)) n += sim.step(sim.fixedDt);
    return { n, x: sim.base.p[0], fork: sim.q.forkLower, wheel: sim.q.rearWheel };
  };
  const a = runWith(72), b = runWith(40);
  assert.equal(a.n, b.n);
  assert.ok(Object.is(a.x, b.x) && Object.is(a.fork, b.fork) && Object.is(a.wheel, b.wheel));
});

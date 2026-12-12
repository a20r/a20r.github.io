// Free mode (six base DOF) and the transitions between modes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { WHEEL, MASS } from '../src/spec.js';
import { designQ, restBase } from '../src/kinematics.js';
import { makeSim, run, norm, maxJointRate, createWatch, isFiniteState, BIKE_MASS } from './helpers.mjs';

// World y component of the frame's up axis: 1 upright, 0 lying flat.
const upright = (sim) => 1 - 2 * (sim.base.q[0] ** 2 + sim.base.q[2] ** 2);

// Kinetic energy without the spin of a wheel that touches nothing: it coasts on its bearings for longer than a test runs.
function energyApartFromCoasting(sim) {
  const t = sim.telemetry;
  let energy = t.energy.kinetic;
  for (const [name, load] of [['frontWheel', t.wheelLoad.front], ['rearWheel', t.wheelLoad.rear]]) {
    let touching = load > 0;
    for (let i = 0; i < t.contactCount; i++) touching ||= t.contacts[i].body === name;
    if (!touching) energy -= 0.5 * MASS[name].I[2] * sim.qd[name] ** 2;
  }
  return energy;
}

function fallOver(controls, nudge) {
  const sim = makeSim('upright', controls);
  sim.settle(2);
  sim.setMode('free');
  if (nudge) sim.applyImpulse('frame', [0, 0.6, 0], [0, 0, nudge]);
  const watch = createWatch();
  let peak = 0;
  run(sim, 10, () => {
    watch.look(sim);
    peak = Math.max(peak, sim.telemetry.energy.kinetic);
  });
  return { sim, watch, peak };
}

test('left alone in free mode the bike tips over and comes to rest within 10 s', () => {
  const { sim, watch, peak } = fallOver({}, 0);
  const t = sim.telemetry;
  assert.ok(watch.finite);
  assert.equal(sim.faults, 0);
  assert.ok(upright(sim) < 0.6, `lying down, up axis y = ${upright(sim).toFixed(2)}`);
  assert.ok(peak > 5, `it fell: peak kinetic energy ${peak.toFixed(1)} J`);
  assert.ok(t.energy.kinetic < 1e-6, `at rest: kinetic energy ${t.energy.kinetic}`);
  assert.ok(norm(sim.base.v) < 1e-3 && norm(sim.base.w) < 1e-3 && maxJointRate(sim) < 1e-2);
  assert.ok(t.contactCount >= 1, 'rests on something other than the tyres');
  for (let i = 0; i < t.contactCount; i++) {
    const c = t.contacts[i];
    assert.ok(typeof c.body === 'string' && c.body in sim.poses);
    assert.ok(c.point.every(Number.isFinite) && c.force.every(Number.isFinite));
    assert.ok(Math.abs(c.point[1] - sim.terrain.height(c.point[0], c.point[2])) < 0.01, 'contact points are on the ground');
  }
  // every part is above the ground
  for (const name in sim.poses) assert.ok(sim.poses[name].p[1] > 0.01, `${name} at y = ${sim.poses[name].p[1]}`);
  // contact forces carry the weight
  let fy = t.tyre.front.force[1] + t.tyre.rear.force[1];
  for (let i = 0; i < t.contactCount; i++) fy += t.contacts[i].force[1];
  assert.ok(Math.abs(fy - BIKE_MASS * 9.81) < 0.02 * BIKE_MASS * 9.81, `vertical contact force ${fy.toFixed(1)} N`);
  // and it stays where it is
  const p = sim.base.p.slice();
  run(sim, 3);
  assert.ok(Math.hypot(sim.base.p[0] - p[0], sim.base.p[1] - p[1], sim.base.p[2] - p[2]) < 1e-4, 'no drift at rest');
});

test('a sideways nudge decides which way it falls', () => {
  for (const nudge of [6, -6]) {
    const { sim, watch } = fallOver({}, nudge);
    assert.ok(watch.finite);
    assert.ok(upright(sim) < 0.6);
    assert.ok(Math.sign(sim.poses.saddle.p[2] - sim.poses.rearWheel.p[2]) === Math.sign(nudge), `saddle ends on the side it was pushed to (${nudge})`);
    // falling to the left the pedal strikes end-on and kicks the cranks; the rear wheel, held clear of the ground, keeps turning
    assert.ok(energyApartFromCoasting(sim) < 1e-4, `kinetic energy ${sim.telemetry.energy.kinetic}`);
    assert.ok(norm(sim.base.v) < 1e-3 && norm(sim.base.w) < 1e-3, 'the frame is at rest');
    assert.ok(Math.abs(sim.qd.rearWheel) < 1 && Math.abs(sim.qd.frontWheel) < 1, `a coasting wheel has slowed to ${sim.qd.rearWheel} rad/s`);
  }
});

test('with a rider lump the fall is harder but still ends at rest', () => {
  const { sim, watch, peak } = fallOver({ riderMass: 80 }, 5);
  assert.ok(watch.finite);
  assert.equal(sim.faults, 0);
  assert.ok(peak > 50);
  assert.ok(watch.excess < 0.002, `travel exceeded by ${watch.excess}`);
  assert.ok(norm(sim.base.v) < 1e-2 && norm(sim.base.w) < 1e-2, `base speed ${norm(sim.base.v)}, spin ${norm(sim.base.w)}`);
});

test('upright to free keeps the state; free to upright projects it into the plane', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.settle(2);
  const before = { p: sim.base.p.slice(), q: sim.base.q.slice(), fork: sim.q.forkLower };
  sim.setMode('free');
  assert.equal(sim.mode, 'free');
  assert.deepEqual(sim.base.p, before.p);
  assert.deepEqual(sim.base.q, before.q);
  assert.equal(sim.q.forkLower, before.fork);

  sim.applyImpulse('frame', [0, 0.6, 0], [150, 0, 60]);
  run(sim, 0.4);
  assert.ok(Math.abs(sim.base.p[2]) > 0.01 && Math.abs(sim.base.q[0]) > 0.01, 'leaning and off the centre line');
  const vx = sim.base.v[0];
  sim.setMode('upright');
  assert.equal(sim.mode, 'upright');
  assert.equal(sim.base.p[2], 0);
  assert.equal(sim.base.q[0], 0);
  assert.equal(sim.base.q[1], 0);
  assert.ok(Math.abs(Math.hypot(...sim.base.q) - 1) < 1e-12);
  assert.deepEqual([sim.base.v[2], sim.base.w[0], sim.base.w[1]], [0, 0, 0]);
  assert.equal(sim.base.v[0], vx, 'in-plane velocity is kept');
  const watch = createWatch();
  run(sim, 3, () => watch.look(sim));
  assert.ok(watch.finite && watch.excess < 0.002);
  assert.ok(sim.telemetry.wheelLoad.front > 0 && sim.telemetry.wheelLoad.rear > 0, 'back on its wheels');
});

test('a bike lying on its side can be stood up again by switching to upright', () => {
  const { sim } = fallOver({}, 6);
  sim.setMode('upright');
  assert.ok(isFiniteState(sim));
  const watch = createWatch();
  run(sim, 4, () => watch.look(sim));
  assert.ok(watch.finite && watch.speed < 10, `peak speed ${watch.speed}`);
  assert.ok(upright(sim) > 0.99);
  assert.ok(sim.telemetry.energy.kinetic < 1e-3);
  const t = sim.telemetry;
  assert.ok(Math.abs(t.wheelLoad.front + t.wheelLoad.rear - BIKE_MASS * 9.81) < 0.02 * BIKE_MASS * 9.81);
});

test('to stand: teleports to the stand pose at the current x; from stand: back on the ground at rest', () => {
  const sim = makeSim('upright', { riderMass: 80, crankTorque: 150 });
  run(sim, 1.2);
  const x = sim.base.p[0];
  assert.ok(x > 1 && x < 4 && sim.base.v[0] > 1, 'moving, still on the flat');
  sim.setMode('stand');
  const rest = restBase(designQ());
  assert.equal(sim.base.p[0], x);
  assert.ok(Math.abs(sim.base.p[1] - (rest.p[1] + 0.25)) < 1e-9);
  assert.equal(sim.base.p[2], 0);
  assert.deepEqual(sim.base.q, Array.from(rest.q));
  assert.deepEqual(sim.base.v, [0, 0, 0]);
  assert.deepEqual(sim.base.w, [0, 0, 0]);
  assert.ok(sim.qd.rearWheel > 1, 'joints keep moving');
  sim.controls.crankTorque = 0;
  run(sim, 1);
  assert.equal(sim.base.p[0], x);

  sim.setMode('free');
  assert.equal(sim.base.p[0], x);
  assert.ok(norm(sim.base.v) === 0 && norm(sim.base.w) === 0 && maxJointRate(sim) === 0, 'placed at rest');
  const front = sim.poses.frontWheel.p, rear = sim.poses.rearWheel.p;
  // each axle sits one radius of its own tyre above the ground
  assert.ok(Math.abs(front[1] - WHEEL.front.tyreRadius) < 1e-6 && Math.abs(rear[1] - WHEEL.rear.tyreRadius) < 1e-6, 'tyres touch the ground');
  sim.step(1 / 60);
  assert.ok(sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear > 0);

  // over a feature the stand clears the ground and the bike is put down on the slope
  sim.setMode('stand');
  const table = sim.terrain.features.find((f) => f.type === 'table');
  sim.reset({ mode: 'stand', x: table.x0 + 1.5 });
  assert.ok(sim.base.p[1] > rest.p[1] + 0.25 + 0.1, 'raised above the ramp');
  sim.setMode('upright');
  const pitch = 2 * Math.atan2(sim.base.q[2], sim.base.q[3]);
  assert.ok(pitch > 0.1, 'pitched to the ramp');
  sim.controls.brakeFront = 1;
  sim.controls.brakeRear = 1;
  const watch = createWatch();
  run(sim, 2, () => watch.look(sim));
  assert.ok(watch.finite && watch.speed < 0.5, `settles without a jolt, peak speed ${watch.speed}`);
});

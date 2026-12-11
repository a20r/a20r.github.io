// Public interface of the simulation: shapes, stepping, queries, forces and
// the cost of a frame.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBikeSim, RIDER_COM } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { BODIES, JOINT_NAMES, MASS } from '../src/spec.js';
import { makeSim, run, BIKE_MASS } from './helpers.mjs';
import { runBench } from './bench.mjs';

test('exports and defaults', () => {
  assert.deepEqual(RIDER_COM, [0.0, 0.62, 0]);
  const sim = createBikeSim();
  assert.equal(sim.mode, 'upright');
  assert.equal(sim.time, 0);
  assert.equal(sim.terrain.period, 48);
  assert.deepEqual(sim.controls, {
    brakeFront: 0, brakeRear: 0, crankTorque: 0, steerTarget: null, dropperLever: 0, riderMass: 0,
    forkPressure: 1, shockPressure: 1, forkRebound: 0.5, forkCompression: 0.5, shockRebound: 0.5, shockCompression: 0.5,
    forkLockout: false, shockLockout: false, tirePressure: 22, gravity: 9.81, timeScale: 1,
  });
  for (const mode of ['stand', 'upright', 'free']) assert.equal(createBikeSim({ mode }).mode, mode);
  const terrain = createTerrain({ flat: true });
  assert.equal(createBikeSim({ terrain }).terrain, terrain);
});

test('state objects keep their identity and cover every joint and body', () => {
  const sim = createBikeSim();
  const refs = [sim.q, sim.qd, sim.base, sim.base.p, sim.base.q, sim.poses, sim.poses.crank.p, sim.telemetry, sim.telemetry.contacts, sim.controls];
  assert.deepEqual(Object.keys(sim.q), JOINT_NAMES);
  assert.deepEqual(Object.keys(sim.qd), JOINT_NAMES);
  assert.deepEqual(Object.keys(sim.poses), BODIES.map((b) => b.name));
  for (const name in sim.poses) {
    assert.equal(sim.poses[name].p.length, 3);
    assert.equal(sim.poses[name].q.length, 4);
  }
  sim.controls.crankTorque = 30;
  run(sim, 1);
  sim.setMode('free');
  sim.reset({ mode: 'upright', x: 2 });
  const now = [sim.q, sim.qd, sim.base, sim.base.p, sim.base.q, sim.poses, sim.poses.crank.p, sim.telemetry, sim.telemetry.contacts, sim.controls];
  now.forEach((r, i) => assert.equal(r, refs[i], `object ${i} is reused`));
  assert.equal(sim.controls.crankTorque, 30, 'reset leaves the controls alone');
});

test('telemetry has the documented fields', () => {
  const sim = makeSim('upright', { riderMass: 80, crankTorque: 80, brakeFront: 0.05 });
  run(sim, 1);
  const t = sim.telemetry;
  const numbers = ['forkTravel', 'shockStroke', 'shockLength', 'rearWheelTravel', 'forkForce', 'shockForce', 'speed', 'cadence', 'chainTension', 'contactCount'];
  for (const k of numbers) assert.ok(Number.isFinite(t[k]), k);
  for (const k of ['wheelSpeed', 'wheelLoad', 'brakeTorque']) assert.ok(Number.isFinite(t[k].front) && Number.isFinite(t[k].rear), k);
  for (const end of ['front', 'rear']) {
    assert.equal(typeof t.tyre[end].active, 'boolean');
    assert.equal(t.tyre[end].point.length, 3);
    assert.equal(t.tyre[end].force.length, 3);
  }
  assert.ok(Array.isArray(t.contacts) && t.contacts.length >= 32);
  assert.deepEqual(Object.keys(t.contacts[0]), ['body', 'point', 'force']);
  assert.equal(typeof t.freewheel.engaged, 'boolean');
  assert.ok(Number.isInteger(t.freewheel.clicks));
  assert.ok(t.energy.kinetic > 0 && Number.isFinite(t.energy.potential));
  // spring and damper forces carry the load at each end
  assert.ok(t.forkForce > 100 && t.shockForce > 500);
  assert.ok(t.brakeTorque.front < 0, 'front brake drags against the forward spin');
  // tyre contact points sit under the axles on flat ground
  assert.ok(Math.abs(t.tyre.rear.point[0] - sim.poses.rearWheel.p[0]) < 0.02 && Math.abs(t.tyre.rear.point[1]) < 0.01);
  // kinetic energy of the rolling bike: translation plus wheel spin, within a few percent
  const v = t.speed;
  const rough = 0.5 * (BIKE_MASS + 80) * v * v + 0.5 * (MASS.frontWheel.I[2] * sim.qd.frontWheel ** 2 + MASS.rearWheel.I[2] * sim.qd.rearWheel ** 2);
  assert.ok(Math.abs(t.energy.kinetic - rough) < 0.05 * rough, `kinetic ${t.energy.kinetic} vs ${rough}`);
});

test('step: fixed substeps, clamped frame time, time scale', () => {
  const sim = createBikeSim();
  const h = sim.fixedDt;
  assert.ok(h >= 1 / 2000 && h <= 1 / 1000, 'substep between 1 and 2 kHz');
  const perFrame = Math.round(1 / 60 / h);
  let n = 0;
  for (let i = 0; i < 60; i++) n += sim.step(1 / 60);
  assert.equal(n, 60 * perFrame);
  assert.ok(Math.abs(sim.time - 1) < 1e-9);
  // a long frame is clamped to 0.05 s
  assert.equal(sim.step(0.5), Math.round(0.05 / h));
  assert.ok(Math.abs(sim.time - 1.05) < 1e-9);
  assert.equal(sim.step(0), 0);
  sim.controls.timeScale = 0.25;
  assert.equal(sim.step(0.04), Math.round(0.01 / h));
  sim.controls.timeScale = 0;
  assert.equal(sim.step(1 / 60), 0);
  sim.controls.timeScale = 2;
  assert.equal(sim.step(1 / 60), 2 * perFrame);
});

test('pointWorld, worldToLocal and pointVelocity are consistent', () => {
  const sim = makeSim('free', { crankTorque: 20 });
  sim.applyImpulse('frame', [0.2, 0.6, 0], [20, 30, 15]);
  run(sim, 0.3);
  for (const body of BODIES.map((b) => b.name)) {
    const local = [0.11, -0.07, 0.05];
    const world = sim.pointWorld(body, local);
    const back = sim.worldToLocal(body, world);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(back[k] - local[k]) < 1e-12);
    const out = [0, 0, 0];
    assert.equal(sim.pointWorld(body, local, out), out);
    assert.equal(sim.worldToLocal(body, world, out), out);
    assert.equal(sim.pointVelocity(body, local, out), out);
  }
  // velocity against a finite difference of position over one substep
  const local = [0.3, 0.05, 0.02];
  const names = ['frame', 'rearWheel', 'pedalL', 'steer', 'frontWheel'];
  const p0 = names.map((b) => sim.pointWorld(b, local));
  sim.step(sim.fixedDt);
  names.forEach((b, i) => {
    const p1 = sim.pointWorld(b, local), v = sim.pointVelocity(b, local);
    for (let k = 0; k < 3; k++) {
      const fd = (p1[k] - p0[i][k]) / sim.fixedDt;
      assert.ok(Math.abs(fd - v[k]) < 0.02 * (1 + Math.abs(v[k])), `${b} axis ${k}: ${fd} vs ${v[k]}`);
    }
  });
});

test('setJoint moves one joint and reset restores the design pose', () => {
  const sim = makeSim('stand');
  sim.setJoint('steer', 0.4);
  sim.setJoint('crank', 1.2, 3);
  sim.setJoint('forkLower', 0.1);
  assert.equal(sim.q.steer, 0.4);
  assert.equal(sim.q.crank, 1.2);
  assert.equal(sim.qd.crank, 3);
  assert.equal(sim.telemetry.forkTravel, 0.1);
  assert.equal(sim.telemetry.freewheel.engaged, false);
  sim.step(1 / 60);
  assert.ok(Math.abs(sim.qd.rearWheel) < 4, 'teleporting the crank does not kick the wheel');
  assert.throws(() => sim.setJoint('frame', 1));
  assert.throws(() => sim.setJoint('bell', 1));
  const time = sim.time;
  sim.reset();
  assert.equal(sim.mode, 'stand');
  assert.equal(sim.q.steer, 0);
  assert.equal(sim.qd.crank, 0);
  assert.equal(sim.time, time, 'reset keeps the clock');
  sim.reset({ mode: 'upright', x: 3 });
  assert.equal(sim.mode, 'upright');
  assert.ok(Math.abs(sim.base.p[0] - 3) < 1e-9);
  assert.throws(() => sim.reset({ mode: 'hover' }));
});

test('forces: handles are live, removeForce and clearForces work, reset drops them', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.settle(2);
  const push = sim.addForce({ body: 'frame', point: [0, 0.3, 0], force: [100, 0, 0] });
  assert.equal(push.body, 'frame');
  run(sim, 0.5);
  const v1 = sim.base.v[0];
  assert.ok(v1 > 0.3);
  push.force[0] = -100;
  run(sim, 0.5);
  assert.ok(sim.base.v[0] < v1 - 0.3, 'editing the handle changes the force');
  sim.removeForce(push);
  sim.removeForce(push);
  const spring = sim.addSpring({ body: 'saddle', point: [0, 0.1, 0], stiffness: 4000 });
  const anchor = sim.pointWorld('saddle', [0, 0.1, 0]);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(spring.target[k] - anchor[k]) < 1e-12, 'target defaults to the grabbed point');
  assert.ok(Math.abs(spring.damping - 2 * Math.sqrt(4000)) < 1e-9);
  spring.target[0] += 0.3;
  sim.step(1 / 60);
  assert.ok(spring.magnitude > 500 && spring.force[0] > 500, `spring force ${spring.force}`);
  assert.ok(Math.abs(Math.hypot(...spring.force) - spring.magnitude) < 1e-9);
  sim.clearForces();
  sim.controls.brakeRear = 1;
  sim.controls.brakeFront = 0.3;
  run(sim, 4);
  assert.ok(Math.abs(sim.base.v[0]) < 1e-3, 'nothing pushes any more');
  sim.addForce({ body: 'frame', force: [500, 0, 0] });
  sim.reset();
  sim.controls.brakeRear = 0;
  sim.controls.brakeFront = 0;
  run(sim, 1);
  assert.ok(Math.abs(sim.base.v[0]) < 1e-2, 'reset removed the force');
});

test('applyImpulse changes momentum by the impulse', () => {
  const sim = makeSim('free');
  sim.debug.setBase([0, 5, 0], [0, 0, 0, 1]);
  const m = sim.debug.momentum;
  sim.controls.gravity = 0;
  sim.step(sim.fixedDt);
  const before = m.slice();
  sim.applyImpulse('frame', [0.1, 0.4, 0], [12, -7, 5]);
  sim.step(sim.fixedDt);
  const d = [m[0] - before[0], m[1] - before[1], m[2] - before[2]];
  assert.ok(Math.hypot(d[0] - 12, d[1] + 7, d[2] - 5) < 0.05, `momentum change ${d}`);
});

test('a 1/60 s frame costs well under 2.5 ms', () => {
  const { substepsPerFrame, results } = runBench(240);
  assert.ok(substepsPerFrame >= 16 && substepsPerFrame <= 34);
  for (const [name, r] of Object.entries(results)) {
    assert.ok(r.median < 2.5, `${name}: median ${r.median.toFixed(3)} ms`);
  }
});

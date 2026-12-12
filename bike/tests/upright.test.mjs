// Upright mode: the bike moves in the vertical plane through world X (two
// translations and pitch), so it can be ridden over the terrain without
// balancing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { WHEEL, MASS, FORK, SHOCK, DRIVE } from '../src/spec.js';
import { makeSim, run, createWatch, BIKE_MASS } from './helpers.mjs';

const LIMIT_SLACK = 0.002;

test('motion stays in the plane even when pushed sideways', () => {
  const sim = makeSim('upright', { riderMass: 80, steerTarget: 0.3 });
  sim.addForce({ body: 'frame', point: [0, 0.6, 0], force: [60, 0, 400] });
  sim.applyImpulse('steer', [0, 0.7, 0.3], [0, 0, 40]);
  run(sim, 3, () => {
    assert.equal(sim.base.p[2], 0);
    assert.equal(sim.base.q[0], 0);
    assert.equal(sim.base.q[1], 0);
    assert.equal(sim.base.v[2], 0);
    assert.equal(sim.base.w[0], 0);
    assert.equal(sim.base.w[1], 0);
  });
  assert.ok(sim.base.p[0] > 0.5, 'the in-plane part of the push moves it forward');
});

test('a constant push accelerates the bike at F / m_eff within 5 %', () => {
  for (const [rider, force] of [[0, 40], [80, 200]]) {
    const sim = makeSim('upright', { riderMass: rider });
    sim.settle(3);
    const mEff = BIKE_MASS + rider + MASS.frontWheel.I[2] / WHEEL.front.tyreRadius ** 2 + MASS.rearWheel.I[2] / WHEEL.rear.tyreRadius ** 2;
    sim.addForce({ body: 'frame', point: [0, 0, 0], force: [force, 0, 0] });
    const v0 = sim.base.v[0];
    run(sim, 1);
    const ratio = (sim.base.v[0] - v0) / (force / mEff);
    assert.ok(ratio > 0.95 && ratio < 1.05, `rider ${rider}: acceleration is ${ratio.toFixed(3)} of F / m_eff`);
    // rolling, not sliding
    assert.ok(Math.abs(sim.qd.frontWheel * WHEEL.front.tyreRadius - sim.base.v[0]) < 0.03 * sim.base.v[0]);
    assert.ok(Math.abs(sim.qd.rearWheel * WHEEL.rear.tyreRadius - sim.base.v[0]) < 0.03 * sim.base.v[0]);
    assert.ok(Math.abs(sim.telemetry.speed - sim.base.v[0]) < 1e-9);
    assert.ok(Math.abs(sim.qd.crank) < 0.1, 'the freewheel leaves the cranks alone');
    // mullet: the 27.5 rear wheel turns faster than the 29 front by the ratio of the tyre radii
    const spinRatio = sim.qd.rearWheel / sim.qd.frontWheel, radiusRatio = WHEEL.front.tyreRadius / WHEEL.rear.tyreRadius;
    assert.ok(radiusRatio > 1.04 && Math.abs(spinRatio - radiusRatio) < 0.015 * radiusRatio, `rear turns ${spinRatio.toFixed(3)} times as fast`);
  }
});

test('pedalling: one turn of the cranks moves the bike one gear development of the rear wheel', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.settle(2);
  sim.controls.crankTorque = 40;
  run(sim, 1);
  const x0 = sim.base.p[0], crank0 = sim.q.crank;
  run(sim, 3, () => assert.ok(sim.telemetry.freewheel.engaged, 'the chain stays tight'));
  const turns = (sim.q.crank - crank0) / (2 * Math.PI);
  assert.ok(turns > 1, `${turns.toFixed(2)} crank turns`);
  // development with the 27.5 rear tyre; the loaded tyre rolls on a slightly smaller radius
  const development = 2 * Math.PI * DRIVE.ratio * WHEEL.rear.tyreRadius;
  const ratio = (sim.base.p[0] - x0) / (turns * development);
  assert.ok(ratio > 0.97 && ratio < 1.0, `moved ${ratio.toFixed(3)} of ${development.toFixed(2)} m per crank turn`);
  assert.ok(Math.abs(sim.telemetry.speed / (sim.qd.crank * DRIVE.ratio * WHEEL.rear.tyreRadius) - ratio) < 0.01, 'speed follows the cadence the same way');
});

test('a hard push on either axle squashes that tyre onto its own rim, not through it', () => {
  const squash = {};
  for (const [wheel, dims] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
    const sim = makeSim('upright', { brakeFront: 1, brakeRear: 1 });
    sim.settle(2);
    const push = sim.addForce({ body: wheel, point: [0, 0, 0], force: [0, 0, 0] });
    const height = dims.tyreRadius - dims.rimOuterRadius;
    const at = {};
    for (const kN of [2, 4, 8, 12]) {
      for (let i = 0; i < 30; i++) {
        push.force[1] += (-1000 * kN - push.force[1]) / (30 - i);
        sim.step(1 / 60);
      }
      run(sim, 1);
      at[kN] = dims.tyreRadius - sim.poses[wheel].p[1];
      const load = wheel === 'frontWheel' ? sim.telemetry.wheelLoad.front : sim.telemetry.wheelLoad.rear;
      assert.ok(Math.abs(load - 1000 * kN) < 150, `${wheel}: tyre load ${load.toFixed(0)} N under a ${kN} kN push`);
    }
    // on air the tyre gives about 17 mm for 2 kN; on the rim it barely moves
    assert.ok(at[4] - at[2] > 0.012 && at[4] < 0.75 * height, `${wheel}: ${(at[4] * 1e3).toFixed(1)} mm at 4 kN`);
    assert.ok(at[8] > 0.75 * height && at[8] < 0.9 * height, `${wheel}: ${(at[8] * 1e3).toFixed(1)} mm of ${(height * 1e3).toFixed(1)} mm at 8 kN`);
    assert.ok(at[12] - at[8] < 0.004 && at[12] < height, `${wheel}: ${(at[12] * 1e3).toFixed(1)} mm at 12 kN`);
    assert.equal(sim.faults, 0);
    squash[wheel] = at[8];
  }
  // the 27.5 x 2.4 has less height above its rim than the 29 x 2.5
  assert.ok(squash.rearWheel < squash.frontWheel - 5e-4, `rear ${(squash.rearWheel * 1e3).toFixed(1)} mm, front ${(squash.frontWheel * 1e3).toFixed(1)} mm`);
});

test('a braked bike holds against a 150 N push', () => {
  const sim = makeSim('upright', { riderMass: 80, brakeFront: 1, brakeRear: 1 });
  sim.settle(3);
  const x0 = sim.base.p[0];
  sim.addForce({ body: 'frame', point: [0, 0, 0], force: [150, 0, 0] });
  run(sim, 1);
  const x1 = sim.base.p[0];
  assert.ok(Math.abs(x1 - x0) < 0.02, `gives ${((x1 - x0) * 1e3).toFixed(1)} mm elastically`);
  run(sim, 4);
  assert.ok(Math.abs(sim.base.p[0] - x1) < 1e-3, `creeps ${((sim.base.p[0] - x1) * 1e3).toFixed(3)} mm in 4 s`);
  assert.ok(Math.abs(sim.base.v[0]) < 1e-4);
  const t = sim.telemetry;
  assert.ok(Math.abs(t.tyre.front.force[0] + t.tyre.rear.force[0] + 150) < 3, 'tyre friction balances the push');
  // without brakes the same push rolls it away
  sim.controls.brakeFront = 0;
  sim.controls.brakeRear = 0;
  run(sim, 1);
  assert.ok(sim.base.v[0] > 1);
});

test('held by the brakes on the ramp, rolls back when they are released', () => {
  const sim = makeSim('upright', { riderMass: 80, brakeFront: 1, brakeRear: 1 });
  const table = sim.terrain.features.find((f) => f.type === 'table');
  sim.reset({ x: table.x0 + 1.2 });
  run(sim, 3);
  const x1 = sim.base.p[0];
  const pitch = 2 * Math.atan2(sim.base.q[2], sim.base.q[3]);
  assert.ok(pitch > 0.1, `nose up on the ramp, pitch ${pitch}`);
  run(sim, 3);
  assert.ok(Math.abs(sim.base.p[0] - x1) < 1e-4, `creep ${sim.base.p[0] - x1}`);
  sim.controls.brakeFront = 0;
  sim.controls.brakeRear = 0;
  run(sim, 1.5);
  assert.ok(sim.telemetry.speed < -0.5, 'rolls backward');
  assert.ok(sim.qd.crank < -0.5, 'and the fixed-direction freewheel turns the cranks backward');
});

test('0.5 m drop: suspension stays within its travel and the bike settles', () => {
  for (const rider of [0, 80]) {
    const sim = makeSim('upright', { riderMass: rider });
    sim.debug.setBase([0, sim.base.p[1] + 0.5, 0], sim.base.q);
    const t = sim.telemetry;
    const watch = createWatch();
    let peakFork = 0, peakShock = 0, peakLoad = 0;
    run(sim, 5, () => {
      watch.look(sim);
      peakFork = Math.max(peakFork, t.forkTravel);
      peakShock = Math.max(peakShock, t.shockStroke);
      peakLoad = Math.max(peakLoad, t.wheelLoad.front + t.wheelLoad.rear);
    });
    assert.ok(watch.finite);
    assert.ok(watch.excess < LIMIT_SLACK, `rider ${rider}: travel exceeded by ${(watch.excess * 1e3).toFixed(2)} mm`);
    assert.ok(peakFork > 0.3 * FORK.travel && peakShock > 0.3 * SHOCK.stroke, 'the landing uses the suspension');
    assert.ok(peakLoad > 3 * (BIKE_MASS + rider) * 9.81, 'landing load is several times the weight');
    assert.ok(t.energy.kinetic < 1e-6, `rider ${rider}: kinetic energy ${t.energy.kinetic} after 5 s`);
    const weight = (BIKE_MASS + rider) * 9.81;
    assert.ok(Math.abs(t.wheelLoad.front + t.wheelLoad.rear - weight) < 0.01 * weight);
    assert.equal(sim.faults, 0);
  }
});

test('0.5 m drop with an 80 kg rider: the shock uses nearly all of its stroke and stays off the bottom-out stop', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.debug.setBase([0, sim.base.p[1] + 0.5, 0], sim.base.q);
  const t = sim.telemetry;
  let peakShock = 0, peakRear = 0;
  // every substep of the first landing, so that a spike cannot hide between frames
  const steps = Math.round(0.8 / sim.fixedDt);
  for (let i = 0; i < steps; i++) {
    sim.step(sim.fixedDt);
    peakShock = Math.max(peakShock, t.shockStroke);
    peakRear = Math.max(peakRear, t.wheelLoad.rear);
  }
  assert.ok(peakShock > 0.9 * SHOCK.stroke, `uses ${(100 * peakShock / SHOCK.stroke).toFixed(1)} % of the stroke`);
  assert.ok(peakShock < SHOCK.stroke, `the air spring catches it ${((SHOCK.stroke - peakShock) * 1e3).toFixed(2)} mm before the stop`);
  // a strike on the stop showed as a rear tyre load of more than 12 times the all-up weight
  const weight = (BIKE_MASS + 80) * 9.81;
  assert.ok(peakRear > 4 * weight && peakRear < 10 * weight, `peak rear tyre load ${(peakRear / weight).toFixed(1)} times the weight`);
});

// Pedal up to a target speed and hold it roughly, as a rider would.
function cruise(sim, target, torque) {
  const v = sim.telemetry.speed;
  sim.controls.crankTorque = v < target ? torque : 0;
  sim.controls.brakeRear = v > target + 0.7 ? 0.15 : 0;
}

test('riding at 5 m/s across every terrain feature stays finite and within the limits', () => {
  for (const [rider, torque] of [[80, 150], [0, 30]]) {
    const sim = makeSim('upright', { riderMass: rider });
    sim.reset({ x: -2 });
    sim.settle(1.5);
    const t = sim.telemetry;
    const watch = createWatch();
    const seen = new Map();
    let peakLoad = 0;
    for (let frame = 0; frame < 60 * 30 && sim.base.p[0] < 43; frame++) {
      cruise(sim, 5, torque);
      sim.step(1 / 60);
      watch.look(sim);
      peakLoad = Math.max(peakLoad, t.wheelLoad.front, t.wheelLoad.rear);
      for (const f of sim.terrain.features) {
        const x = sim.poses.frontWheel.p[0];
        if (x < f.x0 || x > f.x1) continue;
        const s = seen.get(f.type) || { min: Infinity, max: 0, travel: 0 };
        s.min = Math.min(s.min, t.speed);
        s.max = Math.max(s.max, t.speed);
        s.travel = Math.max(s.travel, t.forkTravel);
        seen.set(f.type, s);
      }
    }
    assert.ok(sim.base.p[0] >= 43, `rider ${rider}: reached the end of the track, x = ${sim.base.p[0].toFixed(1)}`);
    assert.ok(watch.finite, 'state stays finite');
    assert.equal(sim.faults, 0);
    assert.ok(watch.excess < LIMIT_SLACK, `rider ${rider}: travel exceeded by ${(watch.excess * 1e3).toFixed(2)} mm`);
    assert.ok(watch.speed < 12 && watch.jointRate < 60, `speeds bounded: ${watch.speed} m/s, ${watch.jointRate} rad/s`);
    assert.ok(peakLoad < 12000, `peak wheel load ${peakLoad} N`);
    for (const f of sim.terrain.features) {
      const s = seen.get(f.type);
      assert.ok(s, `crossed ${f.type}`);
      assert.ok(s.min > 2.5 && s.max < 8.5, `rider ${rider}: speed over ${f.type} ${s.min.toFixed(1)} to ${s.max.toFixed(1)} m/s`);
    }
    // stop and settle on the flat after the last feature
    sim.controls.crankTorque = 0;
    sim.controls.brakeRear = 1;
    sim.controls.brakeFront = 0.25;
    run(sim, 6, () => watch.look(sim));
    assert.ok(watch.finite && watch.excess < LIMIT_SLACK);
    assert.ok(Math.abs(t.speed) < 1e-3 && t.energy.kinetic < 1e-4, `stopped: speed ${t.speed}, kinetic ${t.energy.kinetic}`);
  }
});

test('rear brake skids the bike to a stop from 5 m/s', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.settle(1);
  for (let i = 0; i < 600 && sim.telemetry.speed < 5; i++) {
    sim.controls.crankTorque = 150;
    sim.step(1 / 60);
  }
  assert.ok(sim.telemetry.speed >= 5);
  sim.controls.crankTorque = 0;
  sim.controls.brakeRear = 1;
  const x0 = sim.base.p[0];
  let frames = 0;
  while (sim.telemetry.speed > 0.01 && frames < 600) {
    sim.step(1 / 60);
    frames++;
    if (frames === 15) assert.ok(Math.abs(sim.qd.rearWheel) < 0.5, 'rear wheel is locked');
  }
  const distance = sim.base.p[0] - x0, time = frames / 60;
  // a locked rear wheel alone gives roughly 0.3 to 0.5 g
  assert.ok(distance > 2 && distance < 6, `stopping distance ${distance.toFixed(2)} m`);
  assert.ok(time > 0.8 && time < 2.5, `stopping time ${time.toFixed(2)} s`);
  run(sim, 2);
  assert.ok(Math.abs(sim.telemetry.speed) < 1e-3);
});

// Work stand mode: the frame is held, everything else can be actuated.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DRIVE, DROPPER, SHOCK, FORK } from '../src/spec.js';
import { designQ, restBase } from '../src/kinematics.js';
import { makeSim, run, STEER_LIMIT } from './helpers.mjs';

test('frame is held 0.25 m above its resting height and does not move', () => {
  const sim = makeSim('stand');
  const rest = restBase(designQ());
  assert.ok(Math.abs(sim.base.p[1] - (rest.p[1] + 0.25)) < 1e-9);
  assert.deepEqual(Array.from(sim.base.q), Array.from(rest.q));
  const p0 = sim.base.p.slice(), q0 = sim.base.q.slice();
  sim.controls.crankTorque = 30;
  sim.controls.riderMass = 80;
  sim.addForce({ body: 'frame', point: [0.3, 0.5, 0.1], force: [500, -800, 300] });
  sim.addSpring({ body: 'steer', point: [0, 0.7, 0.35], target: [2, 2, 2], stiffness: 5000, maxForce: 2000 });
  sim.applyImpulse('frame', [0, 0.5, 0], [50, 50, 50]);
  run(sim, 2, () => {
    assert.deepEqual(sim.base.p, p0);
    assert.deepEqual(sim.base.q, q0);
    assert.deepEqual(sim.base.v, [0, 0, 0]);
    assert.deepEqual(sim.base.w, [0, 0, 0]);
  });
  assert.equal(sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear, 0, 'wheels hang clear of the ground');
});

test('suspension hangs at top-out without rattling', () => {
  const sim = makeSim('stand');
  run(sim, 2);
  const t = sim.telemetry;
  assert.ok(Math.abs(t.forkTravel) < 3e-4 && Math.abs(t.shockStroke) < 3e-4);
  assert.ok(Math.abs(sim.qd.forkLower) < 1e-6 && Math.abs(sim.qd.swingarm) < 1e-6);
});

test('crank torque drives the rear wheel at the gear ratio', () => {
  const sim = makeSim('stand', { crankTorque: 15 });
  run(sim, 0.7, (s, i) => {
    if (i < 6) return;
    assert.ok(Math.abs(sim.qd.rearWheel / sim.qd.crank - DRIVE.ratio) < 0.01 * DRIVE.ratio, `ratio ${sim.qd.rearWheel / sim.qd.crank}`);
  });
  const t = sim.telemetry;
  assert.ok(sim.qd.crank > 5 && sim.qd.rearWheel > 8, 'spinning forward');
  assert.ok(t.freewheel.engaged);
  assert.ok(t.chainTension > 50, `chain tension ${t.chainTension}`);
  assert.ok(Math.abs(t.cadence - (sim.qd.crank * 30) / Math.PI) < 1e-9);
  assert.equal(t.wheelSpeed.rear, sim.qd.rearWheel);
  assert.equal(sim.qd.frontWheel, 0, 'front wheel is not driven');
});

test('rider torque fades out instead of spinning the cranks without limit', () => {
  const sim = makeSim('stand', { crankTorque: 60 });
  run(sim, 6);
  assert.ok(sim.qd.crank > 15 && sim.qd.crank < 27, `crank speed ${sim.qd.crank}`);
  assert.ok(Math.abs(sim.qd.rearWheel / sim.qd.crank - DRIVE.ratio) < 0.01 * DRIVE.ratio);
});

test('freewheel: the wheel coasts with clicks, back-pedalling leaves it alone', () => {
  const sim = makeSim('stand', { crankTorque: 15 });
  const t = sim.telemetry;
  run(sim, 1);
  const spun = sim.qd.rearWheel;
  assert.equal(t.freewheel.clicks, 0, 'no clicks while driving');

  sim.controls.crankTorque = 0;
  run(sim, 2);
  assert.ok(Math.abs(sim.qd.crank) < 0.05, `crank stops, ${sim.qd.crank}`);
  assert.ok(sim.qd.rearWheel > 0.9 * spun, `wheel keeps spinning, ${sim.qd.rearWheel} of ${spun}`);
  assert.ok(!t.freewheel.engaged);
  assert.equal(t.chainTension, 0);
  assert.ok(t.freewheel.clicks > 100);
  // with the cranks at rest: 36 engagement points per turn of the wheel
  const c0 = t.freewheel.clicks, a0 = sim.q.rearWheel - DRIVE.ratio * sim.q.crank;
  run(sim, 1);
  const expected = (36 * (sim.q.rearWheel - DRIVE.ratio * sim.q.crank - a0)) / (2 * Math.PI);
  assert.ok(expected > 100 && Math.abs(t.freewheel.clicks - c0 - expected) <= 1, `${t.freewheel.clicks - c0} clicks, expected ${expected.toFixed(1)}`);

  const before = sim.qd.rearWheel, clicks = t.freewheel.clicks;
  sim.controls.crankTorque = -3;
  run(sim, 1);
  assert.ok(sim.qd.crank < -5, 'cranks turn backward');
  assert.ok(sim.qd.rearWheel > 0.95 * before, `wheel unaffected, ${sim.qd.rearWheel} of ${before}`);
  assert.ok(t.freewheel.clicks > clicks);
  assert.ok(!t.freewheel.engaged);
});

test('rolling the wheel backward drags the cranks backward through the chain', () => {
  const sim = makeSim('stand');
  sim.setJoint('rearWheel', 0, -10);
  run(sim, 0.5);
  assert.ok(sim.qd.rearWheel < -5 && sim.qd.crank < -3);
  assert.ok(Math.abs(sim.qd.rearWheel / sim.qd.crank - DRIVE.ratio) < 0.01 * DRIVE.ratio);
});

test('rear brake stops the wheel and holds it against 100 N m at the crank', () => {
  const sim = makeSim('stand', { crankTorque: 15 });
  const t = sim.telemetry;
  run(sim, 1);
  sim.controls.crankTorque = 0;
  sim.controls.brakeRear = 1;
  let frames = 0;
  while (Math.abs(sim.qd.rearWheel) > 1e-3 && frames < 120) {
    sim.step(1 / 60);
    frames++;
    if (frames === 1) assert.ok(t.brakeTorque.rear < -100, `brake torque ${t.brakeTorque.rear} opposes the spin`);
  }
  assert.ok(frames < 30, `stopped in ${frames} frames`);

  sim.controls.crankTorque = 100;
  run(sim, 1);
  const held = sim.q.rearWheel, crank = sim.q.crank;
  run(sim, 2);
  assert.ok(Math.abs(sim.q.rearWheel - held) < 1e-6, `wheel creep ${sim.q.rearWheel - held}`);
  assert.ok(Math.abs(sim.q.crank - crank) < 1e-6, `crank creep ${sim.q.crank - crank}`);
  assert.ok(Math.abs(sim.qd.rearWheel) < 1e-6 && Math.abs(sim.qd.crank) < 1e-6);
  // the brake carries the chain torque: 100 N m divided by the ratio
  assert.ok(Math.abs(Math.abs(t.brakeTorque.rear) - 100 / DRIVE.ratio) < 1, `brake torque ${t.brakeTorque.rear}`);
  assert.ok(t.chainTension > 1000);

  // a half-applied brake slips under a torque above its capacity
  sim.controls.brakeRear = 0.1;
  run(sim, 0.5);
  assert.ok(sim.qd.rearWheel > 1, 'slips');
  assert.ok(Math.abs(Math.abs(t.brakeTorque.rear) - 35) < 0.5, `slipping torque ${t.brakeTorque.rear}`);
});

test('front brake holds the front wheel against a hand force', () => {
  const sim = makeSim('stand', { brakeFront: 1 });
  sim.addForce({ body: 'frontWheel', point: [0, 0.37, 0], force: [300, 0, 0] });
  run(sim, 1);
  assert.ok(Math.abs(sim.qd.frontWheel) < 1e-6 && Math.abs(sim.q.frontWheel) < 0.02);
  sim.controls.brakeFront = 0;
  run(sim, 0.3);
  assert.ok(Math.abs(sim.qd.frontWheel) > 1, 'released wheel turns');
});

test('a drag spring pulling the rear axle up compresses the shock', () => {
  const sim = makeSim('stand');
  const t = sim.telemetry;
  const axle = sim.pointWorld('rearWheel', [0, 0, 0]);
  const spring = sim.addSpring({ body: 'rearWheel', point: [0, 0, 0], target: [axle[0], axle[1] + 0.06, axle[2]], stiffness: 2e4, maxForce: 2000 });
  run(sim, 2);
  assert.ok(t.shockStroke > 0.008 && t.shockStroke < SHOCK.stroke, `shock stroke ${t.shockStroke}`);
  assert.ok(t.shockForce > 300, `shock force ${t.shockForce}`);
  assert.ok(t.rearWheelTravel > 0.012);
  assert.ok(spring.magnitude > 300 && spring.magnitude <= 2000);
  assert.ok(spring.force[1] > 300, 'the spring pulls up');
  assert.ok(Math.abs(sim.qd.swingarm) < 1e-3, 'in equilibrium');
  sim.removeForce(spring);
  run(sim, 2);
  assert.ok(t.shockStroke < 5e-4, 'extends again when released');
});

test('pushing the front axle up compresses the fork against its spring', () => {
  const sim = makeSim('stand');
  const f = sim.addForce({ body: 'forkLower', point: [0, 0, 0], force: [0, 600, 0] });
  run(sim, 2);
  const t = sim.telemetry;
  assert.ok(t.forkTravel > 0.03 && t.forkTravel < FORK.travel, `fork travel ${t.forkTravel}`);
  // the spring balances the component of the push along the fork
  assert.ok(t.forkForce > 400 && t.forkForce < 600, `fork force ${t.forkForce}`);
  sim.removeForce(f);
  run(sim, 2);
  assert.ok(t.forkTravel < 5e-4);
});

test('steering: servo reaches its target, friction holds small angles, the wheel flops from large ones', () => {
  const sim = makeSim('stand', { steerTarget: 0.15 });
  run(sim, 1.5);
  assert.ok(Math.abs(sim.q.steer - 0.15) < 0.01, `steer ${sim.q.steer}`);
  sim.controls.steerTarget = null;
  run(sim, 2);
  assert.ok(Math.abs(sim.q.steer - 0.15) < 0.01 && Math.abs(sim.qd.steer) < 1e-3, 'headset friction holds the bars');
  // released further over, the hanging front wheel falls to that side and rests against the soft stop
  sim.controls.steerTarget = -0.5;
  run(sim, 1.5);
  assert.ok(Math.abs(sim.q.steer + 0.5) < 0.02, `steer ${sim.q.steer}`);
  sim.controls.steerTarget = null;
  run(sim, 3);
  assert.ok(sim.q.steer < -1 && sim.q.steer > -STEER_LIMIT, `flopped to ${sim.q.steer}`);
  assert.ok(Math.abs(sim.qd.steer) < 1e-2);
  sim.controls.steerTarget = 0.5;
  run(sim, 1.5);
  sim.controls.steerTarget = null;
  // a hard shove on the right grip runs into the stop
  const push = sim.addForce({ body: 'steer', point: [0, 0.7, 0.35], force: [-200, 0, 0] });
  let worst = 0;
  run(sim, 1.5, () => { worst = Math.max(worst, Math.abs(sim.q.steer) - STEER_LIMIT); });
  assert.ok(sim.q.steer < -(STEER_LIMIT - 0.02), `turned right to the stop, ${sim.q.steer}`);
  assert.ok(worst < (2 * Math.PI) / 180, `overshoot past the stop ${worst} rad`);
  sim.removeForce(push);
});

test('dropper: locked unless the lever is pressed, gas spring returns it', () => {
  const sim = makeSim('stand');
  const push = sim.addForce({ body: 'saddle', point: [0, 0.1, 0], force: [0, -2000, 0] });
  run(sim, 1);
  assert.equal(sim.q.saddle, DROPPER.travel, 'locked post does not move under 2 kN');
  assert.equal(sim.qd.saddle, 0);

  push.force[1] = -600;
  sim.controls.dropperLever = 1;
  run(sim, 1.5);
  assert.ok(sim.q.saddle < 0.002, `post goes down under 600 N, ${sim.q.saddle}`);
  sim.controls.dropperLever = 0;
  sim.removeForce(push);
  sim.step(1 / 60);
  const low = sim.q.saddle;
  run(sim, 1);
  assert.equal(sim.q.saddle, low, 'stays down when locked');
  assert.ok(low >= 0 && low <= DROPPER.travel);

  sim.controls.dropperLever = 1;
  let t = 0;
  while (sim.q.saddle < DROPPER.travel - 0.002 && t < 3) {
    sim.step(1 / 60);
    t += 1 / 60;
  }
  assert.ok(t > 0.1 && t < 1, `return time ${t.toFixed(2)} s`);
  run(sim, 1);
  assert.ok(Math.abs(sim.q.saddle - DROPPER.travel) < 5e-4);
});

test('pedals spin freely on their axles and can be pushed', () => {
  const sim = makeSim('stand');
  sim.setJoint('pedalR', 0, 20);
  run(sim, 0.2);
  assert.ok(sim.qd.pedalR > 5, `pedal keeps spinning for a while, ${sim.qd.pedalR}`);
  assert.ok(Math.abs(sim.qd.crank) < 0.5, 'without turning the crank much');
  run(sim, 3);
  assert.ok(Math.abs(sim.qd.pedalR) < 1e-2 && sim.q.pedalR > 2 * Math.PI, `then stops, after ${sim.q.pedalR} rad`);
  // a force on the pedal turns the crank forward and the wheel with it
  const sim2 = makeSim('stand');
  const pedal = sim2.pointWorld('pedalR', [0, 0, 0]);
  const forward = sim2.poses.crank.p[0] < pedal[0];
  sim2.addForce({ body: 'pedalR', point: [0, 0, 0], force: [0, forward ? -200 : 200, 0] });
  run(sim2, 0.2);
  assert.ok(sim2.qd.crank > 1 && sim2.qd.rearWheel > 1, `crank ${sim2.qd.crank}, wheel ${sim2.qd.rearWheel}`);
});

// Upright equilibrium and suspension tuning: settling after a reset, tyre
// loads, sag with and without a rider, sagged geometry against the CAD sheet,
// and the bounce response of both ends.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CAD, FORK, SHOCK, DROPPER } from '../src/spec.js';
import { measureGeometry, designQ } from '../src/kinematics.js';
import { makeSim, run, norm, maxJointRate, BIKE_MASS } from './helpers.mjs';

const DEG = Math.PI / 180;

test('bike alone: settles within 3 s of a reset, tyres carry the weight, sag under 4 %', () => {
  const sim = makeSim('upright');
  const t = sim.telemetry;
  const dq = designQ();
  assert.ok(Math.abs(sim.q.forkLower - dq.forkLower) < 1e-12, 'reset starts from the design pose');
  run(sim, 3);
  assert.ok(norm(sim.base.v) < 1e-3, `base speed ${norm(sim.base.v)}`);
  assert.ok(norm(sim.base.w) < 1e-3, `base spin ${norm(sim.base.w)}`);
  assert.ok(maxJointRate(sim) < 1e-3, `joint rate ${maxJointRate(sim)}`);
  assert.ok(t.energy.kinetic < 1e-6);
  const weight = BIKE_MASS * sim.controls.gravity;
  assert.ok(BIKE_MASS > 14.5 && BIKE_MASS < 17, `spec.MASS total ${BIKE_MASS.toFixed(2)} kg is a plausible bike weight`);
  assert.ok(Math.abs(t.wheelLoad.front + t.wheelLoad.rear - weight) < 0.01 * weight, 'tyre loads add up to the weight');
  assert.ok(t.wheelLoad.front > 0.3 * weight && t.wheelLoad.rear > 0.3 * weight);
  assert.ok(t.tyre.front.active && t.tyre.rear.active);
  assert.ok(Math.abs(t.tyre.front.force[1] - t.wheelLoad.front) < 0.01 * weight, 'contact force is vertical on flat ground');
  assert.ok(t.forkTravel / FORK.travel < 0.04, `fork sag ${(100 * t.forkTravel / FORK.travel).toFixed(1)} %`);
  assert.ok(t.shockStroke / SHOCK.stroke < 0.04, `shock sag ${(100 * t.shockStroke / SHOCK.stroke).toFixed(1)} %`);
  // resting on the springs, clear of the top-out bumpers
  assert.ok(t.forkTravel > 2e-4 && t.shockStroke > 2e-4, 'no top-out clunk at rest');
  assert.equal(t.contactCount, 0);
  assert.equal(sim.q.saddle, DROPPER.travel);
  assert.equal(sim.faults, 0);
});

test('80 kg rider: fork and shock sag 20 to 30 %, geometry close to the CAD sheet', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  const t = sim.telemetry;
  run(sim, 4);
  assert.ok(norm(sim.base.v) < 1e-3 && maxJointRate(sim) < 1e-3, 'at rest');
  const weight = (BIKE_MASS + 80) * sim.controls.gravity;
  assert.ok(Math.abs(t.wheelLoad.front + t.wheelLoad.rear - weight) < 0.01 * weight);
  const forkSag = t.forkTravel / FORK.travel, shockSag = t.shockStroke / SHOCK.stroke;
  assert.ok(forkSag > 0.2 && forkSag < 0.3, `fork sag ${(100 * forkSag).toFixed(1)} %`);
  assert.ok(shockSag > 0.2 && shockSag < 0.3, `shock sag ${(100 * shockSag).toFixed(1)} %`);
  assert.ok(Math.abs(t.shockLength - (SHOCK.eyeToEye - t.shockStroke)) < 1e-12);
  assert.ok(t.rearWheelTravel > 1.3 * t.shockStroke && t.rearWheelTravel < 2.5 * t.shockStroke, 'rear wheel travel follows the leverage ratio');

  const g = measureGeometry(sim.poses);
  const angle = (name, ref) => assert.ok(Math.abs(g[name] - ref) < 1 * DEG, `${name} ${(g[name] / DEG).toFixed(2)} deg`);
  const length = (name, ref) => assert.ok(Math.abs(g[name] - ref) < 0.010, `${name} ${g[name].toFixed(4)} m`);
  angle('headAngle', CAD.headAngle);
  angle('seatAngle', CAD.seatAngle);
  length('reach', CAD.reach);
  length('stack', CAD.stackAboveAxles + CAD.bbDrop);
  length('bbDrop', CAD.bbDrop);
  length('frontCentre', CAD.frontCentre);
  length('chainstay', CAD.chainstay);
});

// Push down over one axle and read frequency and damping ratio from the first full cycle.
function bounce(end) {
  const sim = makeSim('upright', { riderMass: 80 });
  sim.settle(4);
  const t = sim.telemetry;
  const read = () => (end === 'rear' ? t.shockStroke : t.forkTravel);
  const rest = read();
  sim.applyImpulse('frame', end === 'rear' ? [-0.35, 0.5, 0] : [0.6, 0.5, 0], [0, -25, 0]);
  const xs = [];
  const n = Math.round(3 / sim.fixedDt);
  for (let i = 0; i < n; i++) {
    sim.step(sim.fixedDt);
    xs.push(read() - rest);
  }
  const extrema = [];
  for (let i = 1; i + 1 < xs.length; i++) {
    if ((xs[i] - xs[i - 1]) * (xs[i + 1] - xs[i]) < 0 && Math.abs(xs[i]) > 2e-5) extrema.push([i * sim.fixedDt, xs[i]]);
  }
  assert.ok(extrema.length >= 3, 'the response overshoots');
  const decrement = Math.log(Math.abs(extrema[0][1] / extrema[2][1]));
  return {
    frequency: 1 / (extrema[2][0] - extrema[0][0]),
    zeta: decrement / Math.sqrt(4 * Math.PI * Math.PI + decrement * decrement),
    settled: Math.abs(xs[xs.length - 1]),
  };
}

test('rear bounce with rider: 2.5 to 3.5 Hz, damping ratio 0.3 to 0.5', () => {
  const r = bounce('rear');
  assert.ok(r.frequency > 2.5 && r.frequency < 3.5, `frequency ${r.frequency.toFixed(2)} Hz`);
  assert.ok(r.zeta > 0.3 && r.zeta < 0.5, `damping ratio ${r.zeta.toFixed(2)}`);
  assert.ok(r.settled < 1e-4);
});

test('front bounce with rider is well damped and returns to the same sag', () => {
  const r = bounce('front');
  assert.ok(r.frequency > 1.5 && r.frequency < 3.5, `frequency ${r.frequency.toFixed(2)} Hz`);
  assert.ok(r.zeta > 0.3 && r.zeta < 0.9, `damping ratio ${r.zeta.toFixed(2)}`);
  assert.ok(r.settled < 1e-4);
});

test('pressure and damper controls act in the expected direction', () => {
  const sag = (controls) => {
    const sim = makeSim('upright', { riderMass: 80, ...controls });
    sim.settle(4);
    return { fork: sim.telemetry.forkTravel, shock: sim.telemetry.shockStroke };
  };
  const base = sag({});
  const firm = sag({ forkPressure: 1.3, shockPressure: 1.3 });
  const soft = sag({ forkPressure: 0.8, shockPressure: 0.8 });
  assert.ok(firm.fork < base.fork - 0.003 && firm.shock < base.shock - 0.001);
  assert.ok(soft.fork > base.fork + 0.003 && soft.shock > base.shock + 0.001);

  // peak fork travel after the same push, for different compression settings
  const dive = (controls) => {
    const sim = makeSim('upright', { riderMass: 80, ...controls });
    sim.settle(4);
    sim.applyImpulse('frame', [0.6, 0.5, 0], [0, -40, 0]);
    let peak = 0;
    run(sim, 0.5, () => { peak = Math.max(peak, sim.telemetry.forkTravel); });
    return peak;
  };
  const open = dive({ forkCompression: 0 }), mid = dive({}), closed = dive({ forkCompression: 1 }), locked = dive({ forkLockout: true });
  assert.ok(open > mid && mid > closed && closed > locked, `${open} > ${mid} > ${closed} > ${locked}`);

  // softer tyres deflect more
  const height = (psi) => {
    const sim = makeSim('upright', { riderMass: 80, tirePressure: psi });
    sim.settle(4);
    return sim.poses.rearWheel.p[1];
  };
  assert.ok(height(15) < height(22) - 5e-4 && height(22) < height(35) - 5e-4);
});

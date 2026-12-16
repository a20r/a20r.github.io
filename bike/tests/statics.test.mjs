// Upright equilibrium and suspension tuning: settling after a reset, tyre
// loads, sag with and without a rider, level-ground geometry against the CAD
// sheet, and the bounce response of both ends.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CAD, FORK, SHOCK, DROPPER, WHEEL, PT } from '../src/spec.js';
import { measureGeometry, designQ, restBase, fk, shockState, swingarmAngleForStroke } from '../src/kinematics.js';
import { makeSim, run, norm, maxJointRate, BIKE_MASS } from './helpers.mjs';

const DEG = Math.PI / 180;
const pitchOf = (q) => 2 * Math.atan2(q[2], q[3]);
// Height of the rear axle in frame coordinates for a swingarm angle.
const rearAxleHeight = (q) => -PT.swingarm.rearAxle[0] * Math.sin(q) + PT.swingarm.rearAxle[1] * Math.cos(q);

test('design pose: shock just inside its stroke, mullet sits about 1 degree nose-up of the CAD sheet', () => {
  const dq = designQ();
  // the sheet draws the shock topped out; the reset pose must not start on the top-out bumper
  const design = shockState(dq.swingarm);
  assert.ok(design.stroke > 0 && design.stroke < 0.001, `design stroke ${(design.stroke * 1e3).toFixed(2)} mm`);
  assert.ok(swingarmAngleForStroke(0) < dq.swingarm && dq.swingarm < swingarmAngleForStroke(SHOCK.stroke));

  // in frame axes the design pose is the sheet
  const sheet = measureGeometry(fk(dq));
  assert.ok(Math.abs(sheet.headAngle - CAD.headAngle) < 1e-9 && Math.abs(sheet.seatAngle - CAD.seatAngle) < 1e-9);
  assert.ok(Math.abs(sheet.reach - CAD.reach) < 1e-9 && Math.abs(sheet.stack - (CAD.stackAboveAxles + CAD.bbDrop)) < 5e-4);
  assert.ok(Math.abs(sheet.chainstay - CAD.chainstay) < 1e-9 && Math.abs(sheet.frontCentre - CAD.frontCentre) < 1e-3);
  assert.ok(Math.abs(sheet.bbDrop - CAD.bbDrop) < 1e-3, 'both axles 35 mm above the bottom bracket');

  // on level ground the 27.5 rear wheel drops the back of the frame by the difference in tyre radius
  const rest = restBase(dq);
  const pitch = pitchOf(rest.q);
  const drop = WHEEL.front.tyreRadius - WHEEL.rear.tyreRadius;
  assert.ok(Math.abs(pitch - Math.asin(drop / sheet.wheelbase)) < 0.02 * DEG, `pitch ${(pitch / DEG).toFixed(3)} deg`);
  assert.ok(pitch > 0.9 * DEG && pitch < 1.1 * DEG);

  // a reset puts the bike down in that pose with each tyre touching the ground at its own radius
  const sim = makeSim('upright');
  assert.ok(Math.abs(pitchOf(sim.base.q) - pitch) < 1e-9);
  assert.ok(Math.abs(sim.poses.frontWheel.p[1] - WHEEL.front.tyreRadius) < 1e-9, 'front axle one 29 in tyre radius up');
  assert.ok(Math.abs(sim.poses.rearWheel.p[1] - WHEEL.rear.tyreRadius) < 1e-9, 'rear axle one 27.5 in tyre radius up');
  assert.ok(Math.abs(sim.telemetry.shockStroke - design.stroke) < 1e-12 && sim.telemetry.forkTravel === FORK.designTravel);
  const g = measureGeometry(sim.poses);
  assert.ok(Math.abs(g.headAngle - (CAD.headAngle - pitch)) < 1e-9, `head angle ${(g.headAngle / DEG).toFixed(2)} deg`);
  assert.ok(Math.abs(g.seatAngle - (CAD.seatAngle - pitch)) < 1e-9);
  assert.ok(Math.abs(g.bbHeight - rest.p[1]) < 1e-9);
});

test('rear wheel travel: about 82 mm for the 45 mm stroke, and the telemetry follows the swingarm', () => {
  const top = swingarmAngleForStroke(0), bottom = swingarmAngleForStroke(SHOCK.stroke);
  const travel = rearAxleHeight(bottom) - rearAxleHeight(top);
  assert.ok(travel > 0.080 && travel < 0.085, `rear wheel travel ${(travel * 1e3).toFixed(1)} mm`);
  const leverage = travel / SHOCK.stroke;
  assert.ok(leverage > 1.75 && leverage < 1.9, `mean leverage ${leverage.toFixed(2)}`);
  const sim = makeSim('stand');
  // a teleport past either end stops at the end of the stroke
  sim.setJoint('swingarm', 1);
  assert.ok(Math.abs(sim.telemetry.shockStroke - SHOCK.stroke) < 1e-9 && Math.abs(sim.telemetry.rearWheelTravel - travel) < 1e-9);
  sim.setJoint('swingarm', -1);
  assert.ok(Math.abs(sim.telemetry.shockStroke) < 1e-9 && Math.abs(sim.telemetry.rearWheelTravel) < 1e-9);
  sim.setJoint('swingarm', 0.5 * (top + bottom));
  assert.ok(Math.abs(sim.telemetry.rearWheelTravel - (rearAxleHeight(sim.q.swingarm) - rearAxleHeight(top))) < 1e-12);
});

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
  assert.ok(t.forkForce > 0 && t.shockForce > 0, 'both air springs carry load');
  // each tyre is squashed by well under 2 mm at its own radius
  const squash = (wheel, dims) => dims.tyreRadius - sim.poses[wheel].p[1];
  for (const [wheel, dims] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
    assert.ok(squash(wheel, dims) > 3e-4 && squash(wheel, dims) < 2e-3, `${wheel} tyre deflection ${(squash(wheel, dims) * 1e3).toFixed(2)} mm`);
  }
  assert.equal(t.contactCount, 0);
  assert.equal(sim.q.saddle, DROPPER.travel);
  assert.equal(sim.faults, 0);
});

test('80 kg rider: fork sags 20 to 30 %, shock 25 to 30 %, geometry is the CAD sheet pitched by the mullet and the sag', () => {
  const sim = makeSim('upright', { riderMass: 80 });
  const t = sim.telemetry;
  run(sim, 4);
  assert.ok(norm(sim.base.v) < 1e-3 && maxJointRate(sim) < 1e-3, 'at rest');
  const weight = (BIKE_MASS + 80) * sim.controls.gravity;
  assert.ok(Math.abs(t.wheelLoad.front + t.wheelLoad.rear - weight) < 0.01 * weight);
  const forkSag = t.forkTravel / FORK.travel, shockSag = t.shockStroke / SHOCK.stroke;
  assert.ok(forkSag > 0.2 && forkSag < 0.3, `fork sag ${(100 * forkSag).toFixed(1)} %`);
  assert.ok(shockSag > 0.25 && shockSag < 0.3, `shock sag ${(100 * shockSag).toFixed(1)} %`);
  assert.ok(Math.abs(t.shockLength - (SHOCK.eyeToEye - t.shockStroke)) < 1e-12);
  assert.ok(t.rearWheelTravel > 1.3 * t.shockStroke && t.rearWheelTravel < 2.5 * t.shockStroke, 'rear wheel travel follows the leverage ratio');

  // The sheet draws two 29 in wheels, the fork at its design travel and the shock topped out. With a 27.5 rear wheel and the
  // rider's sag the frame sits nose-up of it, so the reference is the same joint values standing on rigid tyres on level ground.
  const rest = restBase(sim.q);
  const ref = measureGeometry(fk(sim.q, rest));
  const g = measureGeometry(sim.poses);
  const angle = (name) => assert.ok(Math.abs(g[name] - ref[name]) < 1 * DEG, `${name} ${(g[name] / DEG).toFixed(2)} deg, expected ${(ref[name] / DEG).toFixed(2)}`);
  const length = (name) => assert.ok(Math.abs(g[name] - ref[name]) < 0.010, `${name} ${g[name].toFixed(4)} m, expected ${ref[name].toFixed(4)}`);
  angle('headAngle');
  angle('seatAngle');
  length('reach');
  length('stack');
  length('bbDrop');
  length('bbHeight');
  length('frontCentre');
  length('chainstay');

  // That reference is the sheet turned about the bottom bracket by the pitch of the frame,
  const pitch = pitchOf(rest.q);
  const sheetStack = CAD.stackAboveAxles + CAD.bbDrop;
  assert.ok(Math.abs(ref.headAngle - (CAD.headAngle - pitch)) < 1e-9 && Math.abs(ref.seatAngle - (CAD.seatAngle - pitch)) < 1e-9);
  assert.ok(Math.abs(ref.reach - (CAD.reach * Math.cos(pitch) - sheetStack * Math.sin(pitch))) < 5e-4);
  assert.ok(Math.abs(ref.stack - (CAD.reach * Math.sin(pitch) + sheetStack * Math.cos(pitch))) < 5e-4);
  assert.ok(Math.abs(ref.chainstay - CAD.chainstay) < 1e-9);
  // and the pitch is what the wheel sizes and the two sags explain: rear axle up, front axle down, each relative to the sheet.
  const rearUp = WHEEL.front.tyreRadius - WHEEL.rear.tyreRadius + rearAxleHeight(sim.q.swingarm) - rearAxleHeight(designQ().swingarm);
  const frontUp = (t.forkTravel - FORK.designTravel) * Math.sin(CAD.headAngle);
  const explained = (rearUp - frontUp) / ref.wheelbase;
  assert.ok(Math.abs(pitch - explained) < 0.03 * DEG, `pitch ${(pitch / DEG).toFixed(2)} deg, explained ${(explained / DEG).toFixed(2)} deg`);
  assert.ok(pitch > 1.8 * DEG && pitch < 2.8 * DEG, `pitch ${(pitch / DEG).toFixed(2)} deg`);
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

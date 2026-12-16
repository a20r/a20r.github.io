// Red-team tests: the simulation checked against physics worked out by hand
// from spec.js. Momentum, energy and the centre of mass are computed here from
// the public state, not taken from the simulation's own bookkeeping.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBikeSim, RIDER_COM } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { BODIES, MASS, WHEEL, DRIVE, FORK, SHOCK, DROPPER, PT } from '../src/spec.js';
import { shockState } from '../src/kinematics.js';

const DT = 1 / 60;
const G = 9.81;
const DEG = Math.PI / 180;
const NAMES = BODIES.map((b) => b.name);
const JOINTS = NAMES.slice(1);
const INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const BIKE_MASS = NAMES.reduce((s, n) => s + MASS[n].m, 0);
const STEER_MAX = BODIES[INDEX.steer].joint.max;
const MODES = ['stand', 'upright', 'free'];
// every dissipative element that has nothing to do with the law under test
const NO_LOSS = {
  aero: { cdaBike: 0, cdaRider: 0 }, tyre: { crr: 0 }, wheel: { viscous: 0, coulomb: 0 },
  crankBearing: { cap: 0 }, crank: { viscous: 0 }, pedal: { viscous: 0, coulomb: 0 }, freewheel: { drag: 0 },
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const flat = () => createTerrain({ flat: true });

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function make(mode, controls = {}, opts = {}) {
  const sim = createBikeSim({ mode, ...opts });
  Object.assign(sim.controls, controls);
  return sim;
}

function run(sim, seconds, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    sim.step(DT);
    if (each) each(i);
  }
}

function finite(sim) {
  const t = sim.telemetry;
  const xs = [...sim.base.p, ...sim.base.q, ...sim.base.v, ...sim.base.w, t.forkTravel, t.shockStroke, t.speed,
    t.wheelLoad.front, t.wheelLoad.rear, t.energy.kinetic, t.energy.potential, t.chainTension, t.forkForce, t.shockForce];
  for (const n of JOINTS) xs.push(sim.q[n], sim.qd[n]);
  for (const n of NAMES) xs.push(...sim.poses[n].p, ...sim.poses[n].q);
  return xs.every(Number.isFinite);
}

// How far (m) the fork, the shock or the dropper is outside its travel; negative when inside.
function overTravel(sim) {
  const f = sim.q.forkLower, s = sim.telemetry.shockStroke, d = sim.q.saddle;
  return Math.max(-f, f - FORK.travel, -s, s - SHOCK.stroke, -d, d - DROPPER.travel);
}

// Tracks the worst values of a run.
function watcher(sim) {
  const w = { finite: true, over: -Infinity, steerOver: -Infinity, speed: 0 };
  w.look = () => {
    if (!finite(sim)) w.finite = false;
    w.over = Math.max(w.over, overTravel(sim));
    w.steerOver = Math.max(w.steerOver, Math.abs(sim.q.steer) - STEER_MAX);
    w.speed = Math.max(w.speed, norm(sim.base.v));
  };
  return w;
}

// World axes, angular velocity, centre of mass and its velocity of one body.
// The angular velocity comes from the velocities of three points: sum a_k x (w x a_k) = 2 w.
function bodyState(sim, name) {
  const o = sim.pointWorld(name, [0, 0, 0]), vo = sim.pointVelocity(name, [0, 0, 0]);
  const axes = [], w = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const e = [0, 0, 0];
    e[k] = 1;
    const a = sub(sim.pointWorld(name, e), o);
    const c = cross(a, sub(sim.pointVelocity(name, e), vo));
    for (let j = 0; j < 3; j++) w[j] += 0.5 * c[j];
    axes.push(a);
  }
  return { axes, w, c: sim.pointWorld(name, MASS[name].com), v: sim.pointVelocity(name, MASS[name].com) };
}

// Mass, momentum, angular momentum about the world origin, centre of mass and
// energy of the bare bike, from the mass table and the public state.
function mechanics(sim, g = G) {
  const out = { m: 0, p: [0, 0, 0], L: [0, 0, 0], com: [0, 0, 0], ke: 0, pe: 0 };
  for (const name of NAMES) {
    const { m, I } = MASS[name];
    const s = bodyState(sim, name);
    const rxv = cross(s.c, s.v);
    out.m += m;
    out.ke += 0.5 * m * dot(s.v, s.v);
    out.pe += m * g * s.c[1];
    for (let k = 0; k < 3; k++) {
      out.p[k] += m * s.v[k];
      out.com[k] += m * s.c[k];
      out.L[k] += m * rxv[k];
    }
    for (let a = 0; a < 3; a++) {
      const wa = dot(s.axes[a], s.w);
      out.ke += 0.5 * I[a] * wa * wa;
      for (let k = 0; k < 3; k++) out.L[k] += I[a] * wa * s.axes[a][k];
    }
  }
  for (let k = 0; k < 3; k++) out.com[k] /= out.m;
  return out;
}

// Centre of mass of bike plus rider lump.
function comWithRider(sim, rider) {
  const b = mechanics(sim);
  const r = sim.pointWorld('frame', RIDER_COM);
  const m = b.m + rider;
  return { m, c: b.com.map((x, k) => (b.m * x + rider * r[k]) / m) };
}

// Heading, lean to the rider's right and yaw to the left, valid for any heading.
function attitude(sim) {
  const o = sim.pointWorld('frame', [0, 0, 0]);
  const X = sub(sim.pointWorld('frame', [1, 0, 0]), o), Y = sub(sim.pointWorld('frame', [0, 1, 0]), o);
  const hl = Math.hypot(X[0], X[2]);
  const h = [X[0] / hl, 0, X[2] / hl];
  return { h, lean: Math.asin(-Y[0] * h[2] + Y[2] * h[0]), yaw: Math.atan2(-h[2], h[0]) };
}

function speedUp(sim, speed, torque) {
  sim.controls.crankTorque = torque;
  for (let i = 0; i < 3000 && sim.telemetry.speed < speed; i++) sim.step(DT);
  sim.controls.crankTorque = 0;
}

function setTumbling(sim) {
  sim.debug.setBase([0, 30, 0], [0.1, -0.2, 0.3, 0.927], [0.5, 0.2, -0.3], [0.4, -0.3, 0.6]);
  sim.setJoint('rearWheel', 0, 20);
  sim.setJoint('frontWheel', 0, -12);
  sim.setJoint('crank', 0, 3);
  sim.setJoint('steer', 0.2, 1);
  sim.setJoint('pedalR', 0, 7);
}

// -------------------------------------------------------- conservation laws

test('a tumbling bike in zero g keeps momentum, angular momentum and energy', () => {
  const sim = make('free', { gravity: 0 }, { params: NO_LOSS });
  sim.debug.forceElements = false;
  setTumbling(sim);
  sim.step(sim.fixedDt);
  const a = mechanics(sim, 0);
  run(sim, 2);
  const b = mechanics(sim, 0);
  assert.ok(norm(a.p) > 4 && norm(a.L) > 100, 'the state is far from rest');
  assert.ok(norm(sub(b.p, a.p)) < 1e-3 * norm(a.p), `momentum drift ${norm(sub(b.p, a.p))}`);
  assert.ok(norm(sub(b.L, a.L)) < 1e-3 * norm(a.L), `angular momentum drift ${norm(sub(b.L, a.L))}`);
  assert.ok(Math.abs(b.ke - a.ke) < 1e-3 * a.ke, `kinetic energy ${a.ke} -> ${b.ke}`);
  // the simulation's own bookkeeping agrees with the hand computation
  const own = sim.debug.momentum;
  assert.ok(norm(sub(own.slice(0, 3), b.p)) < 1e-3 * norm(b.p) && norm(sub(own.slice(3), b.L)) < 1e-3 * norm(b.L));
  assert.ok(Math.abs(sim.telemetry.energy.kinetic - b.ke) < 1e-3 * b.ke);
});

test('brakes, drive, steering servo and suspension are internal: they cannot change the total momentum', () => {
  const sim = make('free', { gravity: 0, dropperLever: 1, brakeFront: 0.4, crankTorque: 20, steerTarget: 0.3 }, { params: NO_LOSS });
  setTumbling(sim);
  sim.setJoint('forkLower', 0.08, -1);
  sim.setJoint('saddle', 0.05);
  sim.step(sim.fixedDt);
  const a = mechanics(sim, 0);
  run(sim, 2);
  const b = mechanics(sim, 0);
  assert.ok(Math.abs(sim.qd.frontWheel) < 1e-3, 'the brake did act');
  assert.ok(norm(sub(b.p, a.p)) < 5e-3 * norm(a.p), `momentum drift ${norm(sub(b.p, a.p))}`);
  assert.ok(norm(sub(b.L, a.L)) < 5e-3 * norm(a.L), `angular momentum drift ${norm(sub(b.L, a.L))}`);
});

test('a free wheel keeps its spin; the default bearing drag only slows it gently', () => {
  const ideal = make('stand', {}, { params: NO_LOSS });
  ideal.setJoint('frontWheel', 0, 30);
  run(ideal, 2);
  assert.ok(Math.abs(ideal.qd.frontWheel - 30) < 1e-9, `drift ${ideal.qd.frontWheel - 30}`);
  const real = make('stand');
  real.setJoint('frontWheel', 0, 30);
  run(real, 10);
  assert.ok(real.qd.frontWheel > 21 && real.qd.frontWheel < 29.5, `after 10 s: ${real.qd.frontWheel} rad/s`);
});

test('swingarm and wheel hang as a compound pendulum with the textbook period', () => {
  const sim = make('stand');
  sim.debug.forceElements = false;
  const ms = MASS.swingarm.m, mw = MASS.rearWheel.m, sc = MASS.swingarm.com, ax = PT.swingarm.rearAxle;
  const c = [(ms * sc[0] + mw * ax[0]) / (ms + mw), (ms * sc[1] + mw * ax[1]) / (ms + mw), 0];
  const d = norm(c);
  // the wheel is free on its axle: it adds its mass at the axle but not its own inertia
  const I = MASS.swingarm.I[2] + ms * dot(sc, sc) + mw * dot(ax, ax);
  const amp = 0.02;
  const period = 2 * Math.PI * Math.sqrt(I / ((ms + mw) * G * d)) * (1 + (amp * amp) / 16);
  const pitch = 2 * Math.atan2(sim.base.q[2], sim.base.q[3]);
  const hang = Math.atan2(c[1], c[0]) + pitch + Math.PI / 2;
  // far outside the shock's range, which setJoint enforces, so the angle is written directly
  const place = (angle) => {
    sim.debug.tree.q[INDEX.swingarm] = angle;
    sim.setJoint('rearWheel', 0, 0);
  };
  place(hang);
  const below = sub(sim.pointWorld('swingarm', c), sim.pointWorld('swingarm', [0, 0, 0]));
  assert.ok(Math.abs(below[0]) < 1e-9 && below[1] < 0, 'the centre of mass hangs straight below the pivot');
  place(hang + amp);
  const crossings = [];
  let prev = amp;
  for (let i = 0; i < 6 / sim.fixedDt; i++) {
    sim.step(sim.fixedDt);
    const x = sim.q.swingarm - hang;
    if (prev > 0 && x <= 0) crossings.push(sim.time - (sim.fixedDt * x) / (x - prev));
    prev = x;
  }
  const measured = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
  assert.ok(crossings.length >= 4);
  assert.ok(Math.abs(measured - period) < 2e-4 * period, `period ${measured} s, expected ${period} s`);
});

test('the unsprung fork lower slides down the steerer at g times the cosine of its tilt', () => {
  const sim = make('stand');
  sim.debug.forceElements = false;
  const up = sub(sim.pointWorld('steer', [0, 1, 0]), sim.pointWorld('steer', [0, 0, 0]));
  sim.step(0.05);
  const v1 = sim.qd.forkLower, t1 = sim.time;
  sim.step(0.05);
  sim.step(0.05);
  const a = (sim.qd.forkLower - v1) / (sim.time - t1);
  assert.ok(Math.abs(a + G * up[1]) < 1e-6, `acceleration ${a}, expected ${-G * up[1]}`);
});

test('constant force on a tumbling bike: momentum grows by F t and angular momentum by the integral of r x F', () => {
  const sim = make('free', { gravity: 0, dropperLever: 1 }, { params: NO_LOSS });
  setTumbling(sim);
  sim.step(sim.fixedDt);
  const a = mechanics(sim, 0);
  const F = [13, -7, 21], at = [0.03, 0.05, 0.09];
  sim.addForce({ body: 'pedalL', point: at, force: F });
  const dL = [0, 0, 0];
  const n = 1800;
  for (let i = 0; i < n; i++) {
    const r0 = sim.pointWorld('pedalL', at);
    sim.step(sim.fixedDt);
    const r1 = sim.pointWorld('pedalL', at);
    const t = cross([(r0[0] + r1[0]) / 2, (r0[1] + r1[1]) / 2, (r0[2] + r1[2]) / 2], F);
    for (let k = 0; k < 3; k++) dL[k] += t[k] * sim.fixedDt;
  }
  const b = mechanics(sim, 0);
  const T = n * sim.fixedDt;
  const dp = sub(b.p, a.p), want = F.map((f) => f * T);
  assert.ok(norm(sub(dp, want)) < 2e-3 * norm(want), `momentum change ${dp}, expected ${want}`);
  assert.ok(norm(sub(sub(b.L, a.L), dL)) < 5e-3 * norm(dL), `angular momentum change ${sub(b.L, a.L)}, expected ${dL}`);
});

test('in flight the centre of mass falls at g whatever the bike is doing', () => {
  const sim = make('free', { brakeRear: 1, steerTarget: -0.4 }, { params: NO_LOSS });
  setTumbling(sim);
  sim.step(sim.fixedDt);
  const a = mechanics(sim), t0 = sim.time;
  run(sim, 1);
  const b = mechanics(sim), T = sim.time - t0;
  const fall = b.com[1] - a.com[1] - (a.p[1] / a.m) * T;
  assert.ok(Math.abs((b.p[1] - a.p[1]) / a.m + G * T) < 1e-3 * G * T, 'vertical momentum');
  assert.ok(Math.abs(fall + 0.5 * G * T * T) < 5e-3, `fell ${fall} m, expected ${-0.5 * G * T * T} m`);
  assert.ok(Math.abs(b.p[0] - a.p[0]) < 1e-3 * a.m && Math.abs(b.p[2] - a.p[2]) < 1e-3 * a.m, 'no horizontal force');
});

test('a modest impulse on any body changes the momentum by exactly that impulse', () => {
  for (const name of NAMES) {
    const sim = make('free', { dropperLever: name === 'saddle' ? 1 : 0 });
    setTumbling(sim);
    // 5 N s, and a tenth of that on the pedals so that their spin stays below the rate limit
    const scale = name.startsWith('pedal') ? 0.1 : 1;
    const at = [0.02, 0.05, -0.03], J = [3 * scale, -2.5 * scale, 3.5 * scale];
    const a = mechanics(sim, 0);
    const r = sim.pointWorld(name, at);
    sim.applyImpulse(name, at, J);
    const b = mechanics(sim, 0);
    assert.ok(norm(sub(sub(b.p, a.p), J)) < 1e-9, `${name}: momentum change ${sub(b.p, a.p)}`);
    assert.ok(norm(sub(sub(b.L, a.L), cross(r, J))) < 1e-9, `${name}: angular momentum change`);
  }
});

// -------------------------------------------------------- single elements

test('brake torque is proportional to the lever and slows a wheel at torque over inertia', () => {
  const sim = make('stand', { brakeFront: 0.01 }, { params: NO_LOSS });
  const cap = sim.debug.params.brake.maxTorque;
  sim.setJoint('frontWheel', 0, 40);
  sim.step(0.05);
  const w1 = sim.qd.frontWheel, t1 = sim.time;
  run(sim, 0.5);
  const decel = (w1 - sim.qd.frontWheel) / (sim.time - t1);
  assert.ok(Math.abs(decel - (0.01 * cap) / MASS.frontWheel.I[2]) < 1e-6 * decel, `deceleration ${decel}`);
  for (const lever of [0, 0.25, 0.5, 1]) {
    sim.setJoint('frontWheel', 0, 200);
    sim.controls.brakeFront = lever;
    sim.step(sim.fixedDt);
    assert.ok(Math.abs(sim.telemetry.brakeTorque.front + lever * cap) < 1e-9, `lever ${lever}: ${sim.telemetry.brakeTorque.front} N m`);
  }
});

test('a full brake stops a spinning wheel in a fraction of a second and holds it; no lever, no hold', () => {
  for (const [wheel, lever] of [['frontWheel', 'brakeFront'], ['rearWheel', 'brakeRear']]) {
    const sim = make('stand', { [lever]: 1 });
    sim.setJoint(wheel, 0, 40);
    run(sim, 0.3);
    assert.ok(Math.abs(sim.qd[wheel]) < 1e-3, `${wheel} still turns at ${sim.qd[wheel]} rad/s`);
    // 300 N at the tread is about 110 N m, well inside the 350 N m the brake can hold
    const held = sim.q[wheel];
    const push = sim.addForce({ body: wheel, point: [0, -0.37, 0], force: [300, 0, 0] });
    run(sim, 1);
    assert.ok(Math.abs(sim.q[wheel] - held) < 0.01 && Math.abs(sim.qd[wheel]) < 1e-4, `${wheel} crept ${sim.q[wheel] - held} rad`);
    sim.controls[lever] = 0;
    run(sim, 0.2);
    assert.ok(Math.abs(sim.qd[wheel]) > 5, `${wheel} is still held with the lever released`);
    assert.equal(sim.telemetry.brakeTorque[wheel === 'frontWheel' ? 'front' : 'rear'], 0);
    sim.removeForce(push);
  }
});

test('in the stand, crank torque spins cranks and wheel up at torque over reflected inertia', () => {
  const sim = make('stand', { crankTorque: 5 }, { params: NO_LOSS });
  sim.settle(0.2);
  const w0 = sim.qd.crank, t0 = sim.time;
  sim.settle(0.5);
  const a = (sim.qd.crank - w0) / (sim.time - t0);
  // pedals stay level, so they count as point masses on the crank arms
  const Ic = MASS.crank.I[2] + 2 * MASS.pedalR.m * DRIVE.crankLength ** 2;
  const want = 5 / (Ic + MASS.rearWheel.I[2] * DRIVE.ratio ** 2);
  assert.ok(Math.abs(a - want) < 1e-3 * want, `acceleration ${a}, expected ${want}`);
  assert.ok(Math.abs(sim.qd.rearWheel - DRIVE.ratio * sim.qd.crank) < 1e-3 * sim.qd.rearWheel, 'wheel turns at the gear ratio');
  const ringRadius = (DRIVE.chainringTeeth * DRIVE.chainPitch) / (2 * Math.PI);
  const tension = (5 - Ic * a) / ringRadius;
  assert.ok(Math.abs(sim.telemetry.chainTension - tension) < 0.01 * tension, `chain tension ${sim.telemetry.chainTension}, expected ${tension}`);
});

// --------------------------------------------------------------- statics

test('static tyre loads, shock force and fork force follow from moment balance', () => {
  for (const rider of [0, 80, 150]) {
    const sim = make('upright', { riderMass: rider }, { terrain: flat() });
    sim.settle(6);
    const t = sim.telemetry;
    const { m, c } = comWithRider(sim, rider);
    assert.ok(Math.abs(m - BIKE_MASS - rider) < 1e-9);
    const W = m * G;
    const xr = t.tyre.rear.point[0], xf = t.tyre.front.point[0];
    const front = (W * (c[0] - xr)) / (xf - xr);
    assert.ok(Math.abs(t.wheelLoad.front - front) < 1e-3 * W, `rider ${rider}: front load ${t.wheelLoad.front}, expected ${front}`);
    assert.ok(Math.abs(t.wheelLoad.rear - (W - front)) < 1e-3 * W, `rider ${rider}: rear load ${t.wheelLoad.rear}, expected ${W - front}`);

    // swingarm about its pivot: tyre load against the weights of wheel and swingarm and the shock
    const pivot = sim.pointWorld('swingarm', [0, 0, 0]);
    const axle = sim.pointWorld('rearWheel', [0, 0, 0]);
    const sc = sim.pointWorld('swingarm', MASS.swingarm.com);
    const moment = t.wheelLoad.rear * (xr - pivot[0]) - MASS.rearWheel.m * G * (axle[0] - pivot[0]) - MASS.swingarm.m * G * (sc[0] - pivot[0]);
    const e = 1e-6;
    const lever = (shockState(sim.q.swingarm + e).stroke - shockState(sim.q.swingarm - e).stroke) / (2 * e);
    const shock = -moment / lever;
    assert.ok(Math.abs(t.shockForce - shock) < 5e-3 * shock + 0.5, `rider ${rider}: shock force ${t.shockForce}, expected ${shock}`);

    // fork: the tyre load less the unsprung weight, resolved along the steerer
    const up = sub(sim.pointWorld('steer', [0, 1, 0]), sim.pointWorld('steer', [0, 0, 0]));
    const unsprung = (MASS.forkLower.m + MASS.frontWheel.m) * G;
    const fork = t.tyre.front.force[0] * up[0] + (t.tyre.front.force[1] - unsprung) * up[1];
    assert.ok(Math.abs(t.forkForce - fork) < 5e-3 * fork + 0.5, `rider ${rider}: fork force ${t.forkForce}, expected ${fork}`);
    assert.ok(t.forkTravel > 1e-3 && t.forkTravel < FORK.travel - 1e-3 && t.shockStroke > 1e-4 && t.shockStroke < SHOCK.stroke - 1e-3, `rider ${rider}: suspension is off its stops`);
  }
});

test('an 80 kg rider sags fork and shock by a believable share of the travel', () => {
  const sim = make('upright', { riderMass: 80 }, { terrain: flat() });
  sim.settle(6);
  const fork = sim.telemetry.forkTravel / FORK.travel, shock = sim.telemetry.shockStroke / SHOCK.stroke;
  assert.ok(fork > 0.15 && fork < 0.35, `fork sag ${(fork * 100).toFixed(1)} %`);
  assert.ok(shock > 0.15 && shock < 0.35, `shock sag ${(shock * 100).toFixed(1)} %`);
});

// ---------------------------------------------------------------- riding

// Acceleration on the flat under a steady crank torque, and what Newton says it should be.
function pedal(rider, torque, params) {
  const sim = make('upright', { riderMass: rider }, { terrain: flat(), params });
  sim.settle(3);
  sim.controls.crankTorque = torque;
  // let the squat of the suspension settle before timing
  sim.settle(1.5);
  const v0 = sim.base.v[0], t0 = sim.time;
  sim.settle(1);
  const rr = sim.pointWorld('rearWheel', [0, 0, 0])[1], rf = sim.pointWorld('frontWheel', [0, 0, 0])[1];
  // pedals stay level, so they count as point masses on the crank arms
  const Ic = MASS.crank.I[2] + 2 * MASS.pedalR.m * DRIVE.crankLength ** 2;
  const mEff = BIKE_MASS + rider + MASS.rearWheel.I[2] / rr ** 2 + MASS.frontWheel.I[2] / rf ** 2 + Ic / (rr * DRIVE.ratio) ** 2;
  return { sim, rr, rf, a: (sim.base.v[0] - v0) / (sim.time - t0), want: torque / (DRIVE.ratio * rr) / mEff };
}

test('pedalling accelerates the bike at thrust over effective mass; wheels roll without slip', () => {
  for (const [rider, torque] of [[0, 10], [80, 40], [80, 150]]) {
    const { sim, rr, rf, a, want } = pedal(rider, torque, NO_LOSS);
    assert.ok(Math.abs(a - want) < 2e-3 * want, `rider ${rider}, ${torque} N m: ${a} m/s^2, expected ${want}`);
    const v = sim.base.v[0];
    assert.ok(Math.abs(sim.qd.rearWheel * rr - v) < 1e-3 * v, `rear wheel surface speed ${sim.qd.rearWheel * rr} at ${v} m/s`);
    assert.ok(Math.abs(sim.qd.frontWheel * rf - v) < 1e-3 * v, `front wheel surface speed ${sim.qd.frontWheel * rf} at ${v} m/s`);
    assert.ok(Math.abs(sim.qd.crank * DRIVE.ratio - sim.qd.rearWheel) < 1e-3 * sim.qd.rearWheel, 'chain ratio');
  }
});

test('with the default losses the bike is a few percent slower than the ideal', () => {
  // rolling resistance, bearings and air drag come to about 12 N against 245 N of thrust
  const { a, want } = pedal(80, 150);
  assert.ok(a < 0.99 * want && a > 0.92 * want, `${a} m/s^2 against an ideal ${want}`);
});

test('coasting: the freewheel does not drag the cranks round and clicks once per pawl pitch', () => {
  for (const [rider, torque] of [[80, 100], [0, 30]]) {
    const sim = make('upright', { riderMass: rider }, { terrain: flat() });
    sim.settle(2);
    speedUp(sim, 6, torque);
    run(sim, 1);
    const crank = sim.q.crank, wheel = sim.q.rearWheel, clicks = sim.telemetry.freewheel.clicks, v0 = sim.telemetry.speed, t0 = sim.time;
    let crankRate = 0;
    run(sim, 5, () => {
      crankRate = Math.max(crankRate, Math.abs(sim.qd.crank));
    });
    assert.ok(crankRate < 1e-3 && Math.abs(sim.q.crank - crank) < 1e-3, `rider ${rider}: cranks dragged round ${sim.q.crank - crank} rad, up to ${crankRate} rad/s`);
    const pawls = sim.debug.params.freewheel.pawls;
    const expected = ((sim.q.rearWheel - wheel) / (2 * Math.PI)) * pawls;
    assert.ok(Math.abs(sim.telemetry.freewheel.clicks - clicks - expected) <= 1, `rider ${rider}: ${sim.telemetry.freewheel.clicks - clicks} clicks, expected ${expected}`);
    assert.ok(!sim.telemetry.freewheel.engaged && sim.telemetry.chainTension === 0);
    // rolling resistance and air drag only: 0.1 to 0.2 m/s^2 at this speed
    const decel = (v0 - sim.telemetry.speed) / (sim.time - t0);
    assert.ok(decel > 0.05 && decel < 0.3, `rider ${rider}: coasting deceleration ${decel} m/s^2`);
  }
});

test('a locked rear wheel skids at the friction limit; tyre forces never leave the friction cone', () => {
  const sim = make('upright', { riderMass: 80 }, { terrain: flat() });
  const mu = sim.debug.params.tyre.mu;
  sim.settle(2);
  speedUp(sim, 7, 150);
  run(sim, 0.5);
  sim.controls.brakeRear = 1;
  run(sim, 0.3);
  const { m, c } = comWithRider(sim, 80);
  const t = sim.telemetry;
  const xr = t.tyre.rear.point[0], wheelbase = t.tyre.front.point[0] - xr;
  // rear load with weight transfer, N = m g (L - b) / L - m a h / L, and a = mu N / m
  const want = (mu * G * (wheelbase - (c[0] - xr))) / wheelbase / (1 + (mu * c[1]) / wheelbase);
  const v0 = sim.base.v[0], t0 = sim.time;
  let cone = 0;
  run(sim, 0.8, () => {
    assert.ok(Math.abs(sim.qd.rearWheel) < 0.05, `rear wheel turns at ${sim.qd.rearWheel} rad/s under a full brake`);
    for (const tyre of [t.tyre.front, t.tyre.rear]) {
      cone = Math.max(cone, Math.hypot(tyre.force[0], tyre.force[2]) - mu * tyre.force[1]);
    }
  });
  assert.ok(cone < 1, `friction cone exceeded by ${cone} N`);
  assert.ok(Math.abs(Math.abs(t.tyre.rear.force[0]) - mu * t.wheelLoad.rear) < 0.02 * mu * t.wheelLoad.rear, 'the skidding tyre is at the limit');
  const decel = (v0 - sim.base.v[0]) / (sim.time - t0);
  // rolling resistance of the front tyre and air drag add a little
  assert.ok(decel > want && decel < 1.12 * want, `deceleration ${decel} m/s^2, friction alone gives ${want}`);
});

test('on the ramp the brakes hold when their torque exceeds the slope torque, and not with less', () => {
  const sim = make('upright', { riderMass: 80, brakeFront: 1, brakeRear: 1 });
  sim.reset({ x: 29.6 });
  sim.settle(4);
  const slope = Math.atan(sim.terrain.height(30) - sim.terrain.height(29));
  const radius = norm(sub(sim.pointWorld('rearWheel', [0, 0, 0]), sim.telemetry.tyre.rear.point));
  const need = (BIKE_MASS + 80) * G * Math.sin(slope) * radius;
  const cap = sim.debug.params.brake.maxTorque;
  const x0 = sim.base.p[0];
  run(sim, 3);
  assert.ok(Math.abs(sim.base.p[0] - x0) < 1e-4 && Math.abs(sim.base.v[0]) < 1e-5, `crept ${sim.base.p[0] - x0} m with both brakes on`);
  // rear brake alone, with half again the torque the slope asks for
  sim.controls.brakeFront = 0;
  sim.controls.brakeRear = (1.5 * need) / cap;
  sim.settle(2);
  const x1 = sim.base.p[0];
  run(sim, 3);
  assert.ok(Math.abs(sim.base.p[0] - x1) < 1e-4, `crept ${sim.base.p[0] - x1} m at 1.5 times the holding torque`);
  sim.controls.brakeRear = (0.6 * need) / cap;
  run(sim, 1.5);
  assert.ok(sim.base.v[0] < -0.2, `still held at 0.6 times the holding torque, v = ${sim.base.v[0]}`);
  sim.controls.brakeRear = 0;
  const v0 = sim.base.v[0], t0 = sim.time;
  run(sim, 0.3);
  const a = (v0 - sim.base.v[0]) / (sim.time - t0);
  assert.ok(a > 0.8 * G * Math.sin(slope) && a < G * Math.sin(slope), `rolls back at ${a} m/s^2 on a slope of ${G * Math.sin(slope)}`);
});

test('leaning from rest grows like an inverted pendulum', () => {
  const sim = make('upright', { steerTarget: 0, brakeFront: 1, brakeRear: 1 }, { terrain: flat() });
  sim.settle(3);
  const b = mechanics(sim);
  // the tyres roll on their section radius, so the pivot line is the centre of the tyre section
  const rt = (WHEEL.front.tyreSection + WHEEL.rear.tyreSection) / 4;
  let I = 0;
  for (const name of NAMES) {
    const s = bodyState(sim, name), mp = MASS[name];
    I += mp.m * ((s.c[1] - rt) ** 2 + s.c[2] ** 2);
    for (let a = 0; a < 3; a++) I += mp.I[a] * s.axes[a][0] ** 2;
  }
  const rate = Math.sqrt((b.m * G * (b.com[1] - rt)) / I);
  sim.setMode('free');
  sim.applyImpulse('frame', [0, 0.3, 0], [0, 0, 0.02 * b.m]);
  let first = null, last = null;
  for (let i = 0; i < 0.9 / sim.fixedDt && !last; i++) {
    sim.step(sim.fixedDt);
    const lean = attitude(sim).lean;
    if (!first && lean > 0.02) first = [sim.time, lean];
    if (lean > 0.12) last = [sim.time, lean];
  }
  assert.ok(first && last, 'the bike tips over');
  const measured = Math.log(last[1] / first[1]) / (last[0] - first[0]);
  assert.ok(Math.abs(measured - rate) < 0.03 * rate, `growth rate ${measured} /s, expected ${rate} /s`);
});

// Ride a steady circle with a simple lean controller; returns mean speed, lean and yaw rate.
function steadyTurn(target) {
  const sim = make('upright', { riderMass: 80 }, { terrain: flat() });
  sim.settle(2);
  speedUp(sim, 7, 150);
  sim.setMode('free');
  let n = 0, lean = 0, speed = 0, turned = 0, prev = 0;
  for (let i = 0; i < 60 * 14; i++) {
    const a = attitude(sim);
    const rollRate = dot(sim.base.w, a.h);
    const goal = target * Math.min(1, i / 120);
    sim.controls.steerTarget = Math.max(-0.6, Math.min(0.6, -(3 * (a.lean - goal) + 0.6 * rollRate)));
    sim.controls.crankTorque = sim.telemetry.speed < 7 ? 100 : 0;
    sim.step(DT);
    if (i > 60 * 8) {
      let d = a.yaw - prev;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      turned += d;
      lean += a.lean;
      speed += sim.telemetry.speed;
      n++;
    }
    prev = a.yaw;
  }
  return { lean: lean / n, speed: speed / n, yawRate: turned / (n * DT), faults: sim.faults };
}

test('in a steady turn the lean angle balances the centripetal acceleration, the same both ways', () => {
  const right = steadyTurn(0.2), left = steadyTurn(-0.2);
  for (const t of [right, left]) {
    assert.equal(t.faults, 0);
    assert.ok(Math.abs(Math.abs(t.lean) - 0.2) < 0.05, `held a lean of ${t.lean}`);
    // leaning right turns right, which is a negative yaw rate
    assert.ok(t.lean * t.yawRate < 0, 'the bike turns towards its lean');
    const tan = Math.tan(Math.abs(t.lean)), centripetal = (t.speed * Math.abs(t.yawRate)) / G;
    assert.ok(Math.abs(tan - centripetal) < 0.06 * tan, `tan(lean) ${tan} against v w / g ${centripetal}`);
  }
  assert.ok(Math.abs(right.lean + left.lean) < 0.03 * Math.abs(right.lean), `lean ${right.lean} right, ${left.lean} left`);
  assert.ok(Math.abs(right.yawRate + left.yawRate) < 0.03 * Math.abs(right.yawRate), `yaw rate ${right.yawRate} right, ${left.yawRate} left`);
});

test('countersteer: steering left makes the bike lean right at first', () => {
  for (const dir of [1, -1]) {
    const sim = make('upright', { riderMass: 80 }, { terrain: flat() });
    sim.settle(2);
    speedUp(sim, 6, 150);
    sim.controls.steerTarget = 0;
    sim.setMode('free');
    run(sim, 0.15);
    sim.controls.steerTarget = 0.04 * dir;
    run(sim, 0.5);
    const a = attitude(sim);
    assert.ok(a.yaw * dir > 0.005, `steering ${dir > 0 ? 'left' : 'right'} yawed ${a.yaw}`);
    assert.ok(a.lean * dir > 0.02, `steering ${dir > 0 ? 'left' : 'right'} leaned ${a.lean}`);
  }
});

test('a rolling bike stays up longer than a standing one', () => {
  const fallTime = (speed) => {
    const sim = make('upright', {}, { terrain: flat() });
    sim.settle(2);
    if (speed) speedUp(sim, speed, 40);
    sim.setMode('free');
    for (let i = 0; i < 60 * 12; i++) {
      sim.step(DT);
      if (Math.abs(attitude(sim).lean) > 0.6) return i * DT;
    }
    return Infinity;
  };
  const still = fallTime(0), rolling = fallTime(6);
  assert.ok(still > 1 && still < 4, `falls from rest after ${still} s`);
  assert.ok(rolling > 2 * still, `at 6 m/s it falls after ${rolling} s, from rest after ${still} s`);
});

// --------------------------------------------------------------- symmetry

// A bike on flat ground with the crank's small sideways mass offset removed, so that
// the bike with the cranks half a turn on is the exact mirror image of this one.
function symmetricBike(crankAngle) {
  const sim = make('upright', {}, { terrain: flat() });
  const I = MASS.crank.I;
  sim.debug.tree.setBodyMass(INDEX.crank, MASS.crank.m, [0, 0, 0], [I[0], 0, 0, I[1], 0, I[2]]);
  sim.setJoint('crank', crankAngle);
  sim.settle(3);
  sim.setMode('free');
  return sim;
}

test('mirrored input gives mirrored motion', () => {
  const a = symmetricBike(2 * Math.PI), b = symmetricBike(Math.PI);
  a.applyImpulse('steer', [0, 0.7, 0.3], [2, 0, 6]);
  b.applyImpulse('steer', [0, 0.7, -0.3], [2, 0, -6]);
  let worst = 0;
  for (let i = 0; i < 90; i++) {
    a.step(DT);
    b.step(DT);
    worst = Math.max(worst,
      Math.abs(a.base.p[0] - b.base.p[0]), Math.abs(a.base.p[1] - b.base.p[1]), Math.abs(a.base.p[2] + b.base.p[2]),
      Math.abs(a.base.q[0] + b.base.q[0]), Math.abs(a.base.q[1] + b.base.q[1]), Math.abs(a.base.q[2] - b.base.q[2]),
      Math.abs(a.q.steer + b.q.steer), Math.abs(a.q.forkLower - b.q.forkLower), Math.abs(a.q.swingarm - b.q.swingarm),
      Math.abs(a.q.frontWheel - b.q.frontWheel), Math.abs(a.q.rearWheel - b.q.rearWheel),
      Math.abs(a.q.pedalR - b.q.pedalL), Math.abs(a.q.pedalL - b.q.pedalR));
  }
  assert.ok(Math.abs(a.base.p[2]) > 0.05 && Math.abs(a.base.q[0]) > 0.1, 'the bike went well off the centre line');
  assert.ok(worst < 1e-9, `mirror error ${worst}`);
});

test('a perfectly upright bike does not drift sideways on its own', () => {
  const sym = symmetricBike(0);
  run(sym, 0.5);
  assert.ok(Math.abs(sym.base.p[2]) < 1e-9 && Math.abs(attitude(sym).lean) < 1e-9, `symmetric bike moved ${sym.base.p[2]} m`);
  run(sym, 1.5);
  assert.ok(Math.abs(sym.base.p[2]) < 1e-6, `symmetric bike moved ${sym.base.p[2]} m in 2 s`);

  // the real crank carries 0.9 kg 12 mm off the centre plane, which tips the bike slowly
  const real = make('upright', {}, { terrain: flat() });
  real.settle(3);
  real.setMode('free');
  const b = mechanics(real);
  assert.ok(Math.abs(b.com[2] - (MASS.crank.m * MASS.crank.com[2]) / BIKE_MASS) < 1e-9);
  run(real, 0.5);
  // inverted pendulum released at the offset angle: lean = (z / h) (cosh(rate t) - 1), rate about 3.85 /s
  const bound = (b.com[2] / b.com[1]) * (Math.cosh(3.85 * 0.5) - 1);
  const lean = attitude(real).lean;
  assert.ok(lean > 0 && lean < 1.5 * bound, `lean ${lean} rad after 0.5 s, pendulum estimate ${bound}`);
  assert.ok(Math.abs(real.base.p[2]) < 3e-3, `bottom bracket moved ${real.base.p[2]} m in 0.5 s`);
});

test('a sideways push at ground level is held by tyre friction up to the limit, then the bike slides', () => {
  const pushed = (newtons) => {
    const sim = make('upright', { steerTarget: 0 }, { terrain: flat() });
    sim.settle(3);
    sim.setMode('free');
    const start = [sim.base.p[2], sim.telemetry.tyre.front.point[2], sim.telemetry.tyre.rear.point[2]];
    sim.addForce({ body: 'frame', point: sim.worldToLocal('frame', [sim.base.p[0] + 0.25, 0, 0]), force: [0, 0, newtons] });
    return { sim, start };
  };
  // 60 N is well inside the 0.9 x 153 N the two tyres can hold
  const held = pushed(60);
  run(held.sim, 0.2, (i) => {
    const t = held.sim.telemetry;
    if (i > 2) assert.ok(Math.abs(t.tyre.front.force[2] + t.tyre.rear.force[2] + 60) < 1.5, `tyres hold ${t.tyre.front.force[2] + t.tyre.rear.force[2]} N against 60 N`);
  });
  const t = held.sim.telemetry;
  assert.ok(Math.abs(held.sim.base.p[2] - held.start[0]) < 1e-3, `the frame moved ${held.sim.base.p[2] - held.start[0]} m`);
  assert.ok(Math.abs(t.tyre.front.point[2] - held.start[1]) < 3e-3 && Math.abs(t.tyre.rear.point[2] - held.start[2]) < 3e-3,
    `contact patches moved ${t.tyre.front.point[2] - held.start[1]} and ${t.tyre.rear.point[2] - held.start[2]} m`);
  const slid = pushed(300);
  run(slid.sim, 0.3);
  assert.ok(slid.sim.base.p[2] - slid.start[0] > 0.3, `300 N moved the frame only ${slid.sim.base.p[2] - slid.start[0]} m`);
});

// ---------------------------------------------------------------- limits

// Push with a force that follows the body: dir is in body axes.
function pushAlong(sim, body, point, dir, newtons, seconds, each) {
  const h = sim.addForce({ body, point, force: [0, 0, 0] });
  const o = [0, 0, 0], tip = [0, 0, 0];
  run(sim, seconds, () => {
    sim.pointWorld(body, [0, 0, 0], o);
    sim.pointWorld(body, dir, tip);
    for (let k = 0; k < 3; k++) h.force[k] = newtons * (tip[k] - o[k]);
    if (each) each();
  });
  sim.removeForce(h);
}

test('every joint stop holds 3 kN within a millimetre or a degree and lets go cleanly', () => {
  const axle = PT.swingarm.rearAxle;
  const cases = [
    ['fork top-out', 'forkLower', [0, 0, 0], [0, -1, 0], (s) => -s.q.forkLower, 3e-4],
    ['fork bottom-out', 'forkLower', [0, 0, 0], [0, 1, 0], (s) => s.q.forkLower - FORK.travel, 3e-4],
    ['shock top-out', 'swingarm', axle, [0, -1, 0], (s) => -s.telemetry.shockStroke, 3e-4],
    ['shock bottom-out', 'swingarm', axle, [0, 1, 0], (s) => s.telemetry.shockStroke - SHOCK.stroke, 3e-4],
    ['steer left', 'steer', [0, 0.7, 0.35], [1, 0, 0], (s) => s.q.steer - STEER_MAX, 1 * DEG],
    ['steer right', 'steer', [0, 0.7, 0.35], [-1, 0, 0], (s) => -s.q.steer - STEER_MAX, 1 * DEG],
    ['dropper top', 'saddle', [0, 0, 0], [0, 1, 0], (s) => s.q.saddle - DROPPER.travel, 1e-3],
    ['dropper bottom', 'saddle', [0, 0, 0], [0, -1, 0], (s) => -s.q.saddle, 1e-3],
  ];
  for (const [label, body, point, dir, excess, allowed] of cases) {
    const sim = make('stand', { dropperLever: 1 });
    run(sim, 0.5);
    let worst = -Infinity;
    pushAlong(sim, body, point, dir, 3000, 1.5, () => {
      worst = Math.max(worst, excess(sim));
    });
    assert.ok(finite(sim) && sim.faults === 0, label);
    assert.ok(worst < allowed, `${label}: ${worst} past the stop`);
    if (label !== 'shock bottom-out') assert.ok(excess(sim) > -1e-3 || body === 'steer', `${label}: the stop was reached (${excess(sim)})`);
    run(sim, 2);
    // the gas spring keeps the open dropper pressed 0.05 mm into its top stop
    assert.ok(excess(sim) <= (label === 'dropper top' ? 1e-4 : 1e-5), `${label}: still ${excess(sim)} past the stop after release`);
    for (const n of ['forkLower', 'swingarm', 'steer', 'saddle']) assert.ok(Math.abs(sim.qd[n]) < 1e-3, `${label}: ${n} still moving`);
  }
});

test('500 N s impulses on the lightest bodies in every mode', () => {
  const dirs = [[1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [-0.577, 0.577, 0.577]];
  for (const mode of MODES) {
    for (const body of ['pedalR', 'pedalL', 'saddle', 'crank', 'forkLower', 'steer', 'swingarm']) {
      for (const d of dirs) {
        const sim = make(mode, { dropperLever: 1 });
        run(sim, 0.2);
        const w = watcher(sim);
        sim.applyImpulse(body, [0.01, 0.02, 0.01], d.map((x) => 500 * x));
        w.look();
        run(sim, 1.5, w.look);
        const label = `${mode}, ${body}, ${d}`;
        assert.ok(w.finite, `${label}: not finite`);
        assert.equal(sim.faults, 0, `${label}: solver fault`);
        assert.ok(w.over < 1e-3, `${label}: travel exceeded by ${w.over} m`);
        assert.ok(w.steerOver < 2 * DEG, `${label}: steering exceeded by ${w.steerOver} rad`);
        assert.ok(w.speed <= 60 + 1e-9, `${label}: speed ${w.speed}`);
      }
    }
  }
});

test('stiff drag springs (2e5 N/m) on every body, capped and uncapped', () => {
  for (const mode of MODES) {
    for (const body of NAMES) {
      for (const [reach, maxForce] of [[0.3, 3000], [0.05, Infinity]]) {
        const sim = make(mode, { riderMass: body === 'frame' ? 150 : 0, dropperLever: 1 });
        run(sim, 0.3);
        const w = watcher(sim);
        const at = [0.02, 0.03, 0.02];
        const from = sim.pointWorld(body, at);
        const h = sim.addSpring({ body, point: at, target: [from[0] + reach * 0.6, from[1] + reach * 0.64, from[2] - reach * 0.48], stiffness: 2e5, maxForce });
        run(sim, 1, w.look);
        const label = `${mode}, ${body}, ${maxForce} N`;
        assert.ok(h.magnitude <= maxForce + 1e-6, `${label}: force ${h.magnitude}`);
        sim.removeForce(h);
        run(sim, 1, w.look);
        assert.ok(w.finite, `${label}: not finite`);
        assert.equal(sim.faults, 0, `${label}: solver fault`);
        assert.ok(w.over < 3e-3, `${label}: travel exceeded by ${w.over} m`);
        assert.ok(w.steerOver < 2 * DEG, `${label}: steering exceeded by ${w.steerOver} rad`);
        assert.ok(w.speed < 30, `${label}: flung at ${w.speed} m/s`);
      }
    }
  }
});

test('all controls at both ends of their range', () => {
  const rnd = lcg(7);
  // everything low, everything high, then random corners
  let corner = 0;
  const pick = (a, b) => (corner === 0 ? a : corner === 1 ? b : rnd() < 0.5 ? a : b);
  for (; corner < 16; corner++) {
    const controls = {
      riderMass: pick(0, 150), tirePressure: pick(5, 60),
      forkPressure: pick(0.5, 1.5), shockPressure: pick(0.5, 1.5),
      forkRebound: pick(0, 1), forkCompression: pick(0, 1), shockRebound: pick(0, 1), shockCompression: pick(0, 1),
      forkLockout: pick(false, true), shockLockout: pick(false, true),
      dropperLever: pick(0, 1), steerTarget: pick(-2, 2),
    };
    const sim = make('upright', controls);
    const w = watcher(sim);
    sim.settle(2);
    sim.controls.crankTorque = 400;
    run(sim, 4, w.look);
    sim.controls.crankTorque = -400;
    sim.controls.brakeFront = pick(0, 1);
    sim.controls.brakeRear = 1;
    run(sim, 2, w.look);
    const label = JSON.stringify(controls);
    assert.ok(w.finite, `not finite with ${label}`);
    assert.equal(sim.faults, 0, `solver fault with ${label}`);
    assert.ok(w.over < 3e-3, `travel exceeded by ${w.over} m with ${label}`);
    assert.ok(w.speed < 25, `speed ${w.speed} with ${label}`);
  }
});

test('garbage control values are ignored, not propagated', () => {
  const sim = make('upright');
  const w = watcher(sim);
  for (const bad of [NaN, Infinity, -Infinity, 1e300, -1e300, 'x', null, undefined, {}]) {
    for (const key of Object.keys(sim.controls)) sim.controls[key] = bad;
    run(sim, 0.3, w.look);
  }
  assert.ok(w.finite);
  assert.equal(sim.faults, 0);
  assert.ok(w.over < 3e-3 && w.speed < 25, `over ${w.over}, speed ${w.speed}`);
});

// ----------------------------------------------------------- mode switches

// A switch may drop velocity components but must not hand the bike a kick. The bottom
// bracket's velocity is kept, not the centre of mass's, hence the small allowance.
function switchMode(sim, mode) {
  const before = mechanics(sim).ke;
  sim.setMode(mode);
  const after = mechanics(sim).ke;
  assert.ok(after <= 1.02 * before + 0.5, `switching to ${mode} took the kinetic energy from ${before} to ${after} J`);
}

test('mode switches at speed keep what they should and never add kinetic energy', () => {
  const sim = make('upright');
  sim.settle(2);
  speedUp(sim, 5, 40);
  const w = watcher(sim);
  const before = { p: sim.base.p.slice(), q: sim.base.q.slice(), v: sim.base.v.slice(), ke: mechanics(sim).ke };
  sim.setMode('free');
  assert.deepEqual(sim.base.p, before.p);
  assert.deepEqual(sim.base.q, before.q);
  assert.deepEqual(sim.base.v, before.v);
  assert.ok(Math.abs(mechanics(sim).ke - before.ke) < 1e-9, 'going free changes nothing');
  sim.applyImpulse('frame', [0, 0.6, 0], [0, 0, 8]);
  run(sim, 0.4, w.look);
  assert.ok(Math.abs(sim.base.p[2]) > 0.01 && Math.abs(attitude(sim).lean) > 0.02, 'leaning and off the centre line');
  const vx = sim.base.v[0];
  switchMode(sim, 'upright');
  assert.deepEqual([sim.base.p[2], sim.base.v[2], sim.base.w[0], sim.base.w[1]], [0, 0, 0, 0]);
  assert.equal(sim.base.v[0], vx);
  run(sim, 0.5, w.look);
  const wheel = sim.qd.rearWheel;
  switchMode(sim, 'stand');
  assert.deepEqual([...sim.base.v, ...sim.base.w], [0, 0, 0, 0, 0, 0]);
  assert.equal(sim.qd.rearWheel, wheel, 'the wheels keep spinning when the bike is lifted');
  run(sim, 0.5, w.look);
  assert.equal(sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear, 0);
  switchMode(sim, 'free');
  assert.deepEqual([...sim.base.v, ...sim.base.w], [0, 0, 0, 0, 0, 0]);
  run(sim, 1, w.look);
  assert.ok(w.finite);
  assert.equal(sim.faults, 0);
  assert.ok(w.over < 1e-3, `travel exceeded by ${w.over} m`);
  assert.ok(w.speed < 8, `speed ${w.speed}`);
});

test('mode switches in mid-air', () => {
  for (const order of [['free', 'upright', 'free', 'upright'], ['free', 'stand', 'upright'], ['stand', 'free', 'upright']]) {
    const sim = make('upright', {}, { terrain: flat() });
    sim.settle(1.5);
    // thrown 0.8 m up and forwards, nose rising: about 0.8 s in the air
    sim.debug.setBase([0, sim.base.p[1] + 0.8, 0], sim.base.q, [2, 3, 0], [0, 0, 0.3]);
    sim.setJoint('rearWheel', 0, 6);
    const w = watcher(sim);
    let aloft = true;
    for (const mode of order) {
      run(sim, 0.05, w.look);
      // the stand takes the bike out of the air; from then on it is not flying
      if (aloft) assert.ok(sim.base.p[1] > 1 && sim.telemetry.wheelLoad.front + sim.telemetry.wheelLoad.rear === 0, 'airborne');
      if (mode === 'stand') aloft = false;
      switchMode(sim, mode);
    }
    run(sim, 4, w.look);
    assert.ok(w.finite, `${order}: not finite`);
    assert.equal(sim.faults, 0);
    assert.ok(w.over < 1e-3, `${order}: travel exceeded by ${w.over} m`);
    assert.ok(w.speed < 8, `${order}: speed ${w.speed}`);
    assert.ok(sim.telemetry.wheelLoad.front > 0 && sim.telemetry.wheelLoad.rear > 0, `${order}: back on its wheels`);
  }
});

// ----------------------------------------------------- long runs and time

test('120 s of random forcing, then the energy only goes down', () => {
  for (const mode of MODES) {
    const sim = make(mode);
    const rnd = lcg(42);
    const w = watcher(sim);
    let h = null;
    for (let i = 0; i < 120 * 60; i++) {
      if (i % 30 === 0) {
        if (h) sim.removeForce(h);
        const body = NAMES[Math.floor(rnd() * NAMES.length)];
        h = sim.addForce({ body, point: [rnd() * 0.2 - 0.1, rnd() * 0.2 - 0.1, rnd() * 0.2 - 0.1], force: [(rnd() - 0.5) * 400, (rnd() - 0.5) * 400, (rnd() - 0.5) * 400] });
        sim.controls.crankTorque = rnd() < 0.5 ? rnd() * 100 : 0;
        sim.controls.brakeFront = rnd() < 0.2 ? rnd() : 0;
        sim.controls.brakeRear = rnd() < 0.2 ? rnd() : 0;
        sim.controls.riderMass = rnd() < 0.3 ? 80 : 0;
      }
      sim.step(DT);
      if (i % 4 === 0) w.look();
    }
    assert.ok(w.finite, `${mode}: not finite`);
    assert.equal(sim.faults, 0, `${mode}: solver fault`);
    assert.ok(w.over < 3e-3, `${mode}: travel exceeded by ${w.over} m`);
    sim.clearForces();
    Object.assign(sim.controls, { crankTorque: 0, brakeFront: 0, brakeRear: 0, riderMass: 0 });
    run(sim, 1);
    let last = sim.telemetry.energy.kinetic + sim.telemetry.energy.potential, rise = 0;
    run(sim, 30, () => {
      const e = sim.telemetry.energy.kinetic + sim.telemetry.energy.potential;
      rise = Math.max(rise, e - last);
      last = Math.min(last, e);
    });
    assert.ok(rise < 0.02, `${mode}: energy rose by ${rise} J with nothing driving it`);
    assert.ok(sim.telemetry.energy.kinetic < 1e-3, `${mode}: still ${sim.telemetry.energy.kinetic} J of motion after 30 s`);
  }
});

test('the track repeats every 48 m and nothing happens at the seam', () => {
  const period = createTerrain().period;
  assert.equal(period, 48);
  const rest = (x) => {
    const sim = make('upright');
    sim.reset({ x });
    sim.settle(2);
    return [sim.base.p[0] - x, sim.base.p[1], sim.telemetry.forkTravel, sim.telemetry.wheelLoad.front, sim.telemetry.wheelLoad.rear];
  };
  // flat ground, the top of the kerb, and the ramp, where the bike rolls back while it settles
  for (const x0 of [0, 15.5, 29.6]) {
    const ref = rest(x0);
    for (const k of [1, -1, 2, 100, -100]) {
      const got = rest(x0 + k * period);
      for (let i = 0; i < ref.length; i++) assert.ok(Math.abs(got[i] - ref[i]) < (i < 3 ? 1e-6 : 1e-3), `x = ${x0} + ${k} periods: ${got} against ${ref}`);
    }
  }
  // two bikes one period apart ride over the seam and over the origin, a third on a plain floor
  const bikes = [make('upright', { riderMass: 80 }), make('upright', { riderMass: 80 }), make('upright', { riderMass: 80 }, { terrain: flat() })];
  const [a, b, plain] = bikes;
  a.reset({ x: 45 });
  b.reset({ x: 45 - period });
  plain.reset({ x: 45 });
  for (const sim of bikes) {
    sim.settle(1.5);
    sim.addForce({ body: 'frame', point: [0, 0, 0], force: [150, 0, 0] });
  }
  run(a, 2.5, () => {
    b.step(DT);
    plain.step(DT);
    for (const [other, shift] of [[b, period], [plain, 0]]) {
      assert.ok(Math.abs(a.base.p[0] - other.base.p[0] - shift) < 1e-6 && Math.abs(a.base.p[1] - other.base.p[1]) < 1e-6 && Math.abs(a.q.forkLower - other.q.forkLower) < 1e-6,
        `the bikes differ at x = ${a.base.p[0]}`);
    }
  });
  assert.ok(a.base.p[0] > period + 1 && b.base.p[0] > 1, `rode to x = ${a.base.p[0]}`);
  assert.equal(a.faults + b.faults, 0);
});

test('irregular frame times: 0, 1 ms, 50 ms, 1 s and garbage', () => {
  const sim = make('upright', { crankTorque: 40 });
  const H = sim.fixedDt;
  const before = [...sim.base.p, sim.q.rearWheel];
  for (const dt of [0, -1, NaN, undefined, null, 'x', -Infinity]) assert.equal(sim.step(dt), 0, `step(${dt})`);
  assert.deepEqual([...sim.base.p, sim.q.rearWheel], before, 'nothing moved');
  assert.equal(sim.time, 0);
  // 1 ms is 1.8 substeps: the remainder is carried, not dropped
  let n = 0;
  for (let i = 0; i < 10; i++) n += sim.step(1e-3);
  assert.equal(n, 18);
  assert.equal(sim.step(0.05), 90);
  // a long frame is cut to 50 ms instead of spiralling
  assert.equal(sim.step(1), 90);
  assert.equal(sim.step(Infinity), 90);
  assert.ok(Math.abs(sim.time - (18 + 270) * H) < 1e-9);
  assert.ok(finite(sim));
  assert.equal(sim.faults, 0);

  // the result does not depend on how the time is cut into frames
  const fine = make('upright', { crankTorque: 40 }), coarse = make('upright', { crankTorque: 40 }), mixed = make('upright', { crankTorque: 40 });
  let nf = 0, nc = 0, nm = 0;
  for (let i = 0; i < 2000; i++) nf += fine.step(1e-3);
  for (let i = 0; i < 120; i++) nc += coarse.step(DT);
  const rnd = lcg(3);
  while (nm < 3600) nm += mixed.step(Math.min(0.05, (3600 - nm) * H, 0.0005 + rnd() * 0.04) + 1e-12);
  assert.equal(nf, 3600);
  assert.equal(nc, 3600);
  assert.equal(nm, 3600);
  assert.ok(fine.base.p[0] > 1, 'the bike moved');
  assert.ok(Math.abs(fine.base.p[0] - coarse.base.p[0]) < 1e-9 && Math.abs(mixed.base.p[0] - coarse.base.p[0]) < 1e-9,
    `x = ${fine.base.p[0]}, ${coarse.base.p[0]}, ${mixed.base.p[0]}`);
});

// ---------------------------------------------- what a rider would notice

test('at rest nothing jitters or creeps in any mode', () => {
  const measure = (sim, seconds) => {
    const x0 = sim.base.p[0], wheels = [sim.q.frontWheel, sim.q.rearWheel];
    let v = 0, w = 0, j = 0, n = 0;
    run(sim, seconds, () => {
      v += dot(sim.base.v, sim.base.v);
      w += dot(sim.base.w, sim.base.w);
      for (const name of JOINTS) j = Math.max(j, Math.abs(sim.qd[name]));
      n++;
    });
    return { v: Math.sqrt(v / n), w: Math.sqrt(w / n), joint: j, dx: sim.base.p[0] - x0, front: sim.q.frontWheel - wheels[0], rear: sim.q.rearWheel - wheels[1] };
  };
  const stand = make('stand');
  run(stand, 5);
  const s = measure(stand, 5);
  assert.ok(s.v === 0 && s.w === 0, 'the stand holds the frame exactly');
  assert.ok(s.joint < 2e-4 && Math.abs(s.rear) < 5e-4 && Math.abs(s.front) < 1e-6, `stand: joint rate ${s.joint} rad/s, wheels turned ${s.front}, ${s.rear} rad`);

  for (const rider of [0, 80]) {
    const sim = make('upright', { riderMass: rider });
    run(sim, 5);
    const u = measure(sim, 5);
    assert.ok(u.v < 1e-6 && u.w < 1e-6 && u.joint < 1e-6, `upright, rider ${rider}: rms ${u.v} m/s, ${u.w} rad/s, joint ${u.joint}`);
    assert.ok(Math.abs(u.dx) < 1e-6 && Math.abs(u.front) < 1e-6 && Math.abs(u.rear) < 1e-6, `upright, rider ${rider}: crept ${u.dx} m, wheels ${u.front}, ${u.rear} rad`);
  }

  // in free mode the bike falls over; it must then lie still
  const free = make('free');
  run(free, 12);
  const f = measure(free, 5);
  assert.ok(f.v < 1e-6 && f.w < 1e-6, `free: rms ${f.v} m/s, ${f.w} rad/s`);
  assert.ok(Math.abs(attitude(free).lean) > 1, 'lying on its side');
});

test('the dropper holds without creep, rises on the lever and stops without a bounce', () => {
  const sim = make('upright');
  run(sim, 0.5);
  const top = sim.q.saddle;
  assert.ok(Math.abs(top - DROPPER.travel) < 1e-9);
  const load = sim.addForce({ body: 'saddle', point: [0, 0.1, 0], force: [0, -1500, 0] });
  run(sim, 2);
  assert.equal(sim.q.saddle, top, 'a locked post does not sink');
  load.force[1] = -700;
  sim.controls.dropperLever = 1;
  run(sim, 2);
  assert.ok(sim.q.saddle < 5e-4 && sim.q.saddle > -3e-4, `700 N lowers the open post to the bottom: ${sim.q.saddle}`);
  sim.controls.dropperLever = 0;
  sim.removeForce(load);
  sim.step(DT);
  const low = sim.q.saddle;
  assert.ok(low >= 0 && low < 5e-4, 'locked at the bottom');
  run(sim, 5);
  assert.equal(sim.q.saddle, low, 'no creep with the lever released');
  assert.equal(sim.qd.saddle, 0);
  sim.controls.dropperLever = 1;
  let peak = 0, arrived = null;
  run(sim, 2, (i) => {
    peak = Math.max(peak, sim.q.saddle);
    if (arrived === null && sim.q.saddle > DROPPER.travel - 1e-3) arrived = (i + 1) * DT;
  });
  assert.ok(arrived > 0.15 && arrived < 1.5, `the post takes ${arrived} s to rise`);
  assert.ok(peak < DROPPER.travel + 2e-4, `overshoot ${peak - DROPPER.travel} m at the top`);
  assert.ok(Math.abs(sim.qd.saddle) < 1e-9, `at rest at the top (${sim.qd.saddle} m/s)`);
});

test('the suspension tops out softly and comes to rest', () => {
  const cases = {
    'a 150 kg rider steps off': () => {
      const sim = make('upright', { riderMass: 150 });
      sim.settle(3);
      sim.controls.riderMass = 0;
      return sim;
    },
    'lifted into the stand': () => {
      const sim = make('upright', { riderMass: 80 });
      sim.settle(3);
      sim.setMode('stand');
      return sim;
    },
    'released from full compression': () => {
      const sim = make('stand');
      sim.setJoint('forkLower', FORK.travel);
      sim.setJoint('swingarm', 1);
      assert.ok(Math.abs(sim.telemetry.shockStroke - SHOCK.stroke) < 1e-9);
      return sim;
    },
  };
  for (const [label, build] of Object.entries(cases)) {
    const sim = build();
    const start = sim.time;
    let low = 0, bang = 0, moving = 0;
    let pf = sim.q.forkLower, ps = sim.telemetry.shockStroke;
    for (let i = 0; i < 3 / sim.fixedDt; i++) {
      sim.step(sim.fixedDt);
      const f = sim.q.forkLower, s = sim.telemetry.shockStroke;
      if (pf > 0 && f <= 0) bang = Math.max(bang, (pf - f) / sim.fixedDt);
      if (ps > 0 && s <= 0) bang = Math.max(bang, (ps - s) / sim.fixedDt);
      low = Math.min(low, f, s);
      if (Math.abs(sim.qd.forkLower) > 1e-3 || Math.abs(sim.qd.swingarm) > 1e-3 || norm(sim.base.v) > 1e-3) moving = sim.time - start;
      pf = f;
      ps = s;
    }
    assert.ok(low > -2e-4, `${label}: over-extended by ${-low} m`);
    assert.ok(bang < 0.5, `${label}: reached the top-out stop at ${bang} m/s`);
    assert.ok(moving < 1.5, `${label}: still moving after ${moving} s`);
  }
});

test('a 0.5 m drop is absorbed: one small hop at most, then rest', () => {
  for (const [rider, settleBy] of [[0, 2], [80, 3]]) {
    const sim = make('upright', { riderMass: rider }, { terrain: flat() });
    sim.settle(2);
    const rest = sim.base.p[1];
    sim.debug.setBase([0, rest + 0.5, 0], sim.base.q);
    const w = watcher(sim);
    let landed = false, hop = 0;
    run(sim, settleBy, () => {
      w.look();
      if (sim.base.p[1] < rest) landed = true;
      if (landed) hop = Math.max(hop, sim.base.p[1] - rest);
    });
    assert.ok(w.finite && sim.faults === 0);
    assert.ok(w.over < 1e-3, `rider ${rider}: travel exceeded by ${w.over} m`);
    assert.ok(hop < 0.25, `rider ${rider}: bounced back ${hop} m from a 0.5 m drop`);
    assert.ok(norm(sim.base.v) < 2e-3 && Math.abs(sim.base.p[1] - rest) < 1e-3, `rider ${rider}: not at rest ${settleBy} s later (${norm(sim.base.v)} m/s)`);
  }
});

// ------------------------------------------- regressions for fixed defects

test('setJoint clamps to the mechanical range instead of loading a stop', () => {
  const max = { forkLower: FORK.travel, saddle: DROPPER.travel, steer: STEER_MAX };
  for (const mode of ['stand', 'upright']) {
    for (const [name, value, want] of [
      ['saddle', 0.4, max.saddle], ['saddle', -0.2, 0], ['forkLower', 0.3, max.forkLower], ['forkLower', -0.1, 0],
      ['steer', 3, max.steer], ['steer', -3, -max.steer],
    ]) {
      const sim = make(mode);
      run(sim, 0.5);
      sim.setJoint(name, value);
      assert.equal(sim.q[name], want, `${mode}: setJoint(${name}, ${value})`);
      const w = watcher(sim);
      run(sim, 2, w.look);
      assert.ok(w.finite && sim.faults === 0);
      // an unclamped teleport used to launch the bike at up to 56 m/s
      assert.ok(w.speed < 1.5, `${mode}: setJoint(${name}, ${value}) threw the bike at ${w.speed} m/s`);
      assert.ok(w.over < 2e-4 && w.steerOver < 1e-3, `${mode}: after setJoint(${name}, ${value}) travel is exceeded by ${w.over} m, steering by ${w.steerOver} rad`);
    }
    for (const [value, stroke] of [[0.5, SHOCK.stroke], [-0.4, 0]]) {
      const sim = make(mode);
      run(sim, 0.5);
      sim.setJoint('swingarm', value);
      assert.ok(Math.abs(sim.telemetry.shockStroke - stroke) < 1e-9, `${mode}: setJoint(swingarm, ${value}) gives stroke ${sim.telemetry.shockStroke}`);
      const w = watcher(sim);
      run(sim, 2, w.look);
      assert.ok(w.speed < 1.5 && w.over < 2e-4, `${mode}: swingarm teleport, speed ${w.speed}, over ${w.over}`);
      assert.ok(sim.telemetry.shockStroke < 0.005, 'the shock extends again and is not stuck over centre');
    }
  }
  // values inside the range and the unlimited joints pass through untouched
  const sim = make('stand');
  for (const [name, value] of [['forkLower', 0.07], ['saddle', 0.03], ['steer', -0.5], ['swingarm', 0.05], ['crank', 40], ['rearWheel', -300], ['pedalL', 9]]) {
    sim.setJoint(name, value, 0.25);
    assert.equal(sim.q[name], value);
    assert.equal(sim.qd[name], 0.25);
  }
});

test('reset ignores a position that is not a finite number', () => {
  for (const x of [NaN, Infinity, -Infinity, 'abc', null]) {
    const sim = make('upright');
    sim.reset({ x });
    run(sim, 0.5);
    assert.ok(finite(sim), `reset({ x: ${x} })`);
    assert.equal(sim.faults, 0, `reset({ x: ${x} })`);
    assert.ok(Math.abs(sim.base.p[0]) < 0.01, `reset({ x: ${x} }) put the bike at ${sim.base.p[0]}`);
  }
});

test('applyImpulse ignores a point that is not finite', () => {
  const sim = make('upright', { crankTorque: 40 });
  run(sim, 1);
  const v = sim.base.v.slice(), wheel = sim.qd.rearWheel;
  for (const point of [[NaN, 0, 0], [0, Infinity, 0], [0, 0, -Infinity]]) sim.applyImpulse('frame', point, [10, 0, 0]);
  assert.deepEqual(sim.base.v, v, 'the bike keeps its velocity');
  assert.equal(sim.qd.rearWheel, wheel);
  assert.equal(sim.faults, 0);
  assert.ok(finite(sim));
});

test('pedals stay level under the feet while pedalling, and are free without a rider', () => {
  const tilt = (sim, pedal) => {
    const a = sim.q.crank + sim.q[pedal];
    return Math.abs(a - Math.PI * Math.round(a / Math.PI));
  };
  for (const [mode, controls] of [['stand', { crankTorque: 15 }], ['upright', { riderMass: 80, crankTorque: 60 }], ['upright', { crankTorque: 20 }]]) {
    const sim = make(mode, controls, { terrain: flat() });
    let worst = 0;
    run(sim, 3, (i) => {
      if (i > 20) worst = Math.max(worst, tilt(sim, 'pedalR'), tilt(sim, 'pedalL'));
    });
    assert.ok(sim.q.crank > 2 * Math.PI, 'the cranks went round');
    // without the feet the pedals turned with the cranks and ended up at any angle
    assert.ok(worst < 2 * DEG, `${mode} ${JSON.stringify(controls)}: pedal tilted ${worst / DEG} degrees`);
  }
  // rider on board, coasting: a tilted pedal is brought back level
  const coast = make('upright', { riderMass: 80 }, { terrain: flat() });
  coast.setJoint('pedalR', 0.6);
  run(coast, 1);
  assert.ok(tilt(coast, 'pedalR') < 1 * DEG, `pedal left tilted ${tilt(coast, 'pedalR') / DEG} degrees`);
  // the feet give way to a firm push: 50 N at the platform edge is 2.5 N m against 6 N m/rad
  coast.addForce({ body: 'pedalR', point: [0.05, 0, 0], force: [0, -50, 0] });
  coast.controls.brakeRear = 1;
  run(coast, 1);
  assert.ok(tilt(coast, 'pedalR') > 0.2 && tilt(coast, 'pedalR') < 0.6, `pushed pedal tilts ${tilt(coast, 'pedalR')} rad`);

  // nobody on the bike: a pedal flicked by hand spins on its bearing, and a tilted one stays tilted
  const idle = make('stand');
  idle.setJoint('pedalL', 0, 25);
  run(idle, 0.1);
  assert.ok(idle.qd.pedalL > 15, `a free pedal lost its spin at once: ${idle.qd.pedalL} rad/s`);
  idle.setJoint('pedalL', 0.6);
  run(idle, 3);
  assert.ok(Math.abs(idle.q.pedalL - 0.6) < 1e-3, `a free pedal was pulled to ${idle.q.pedalL} rad`);
  assert.ok(Math.abs(idle.q.crank) < 1e-3, 'and does not turn the cranks');
});

test('the dropper stops give less than a millimetre under a 3 kN yank and do not chatter', () => {
  for (const dir of [1, -1]) {
    const sim = make('stand', { dropperLever: 1 });
    run(sim, 0.5);
    if (dir < 0) sim.setJoint('saddle', 0.01);
    let worst = -Infinity;
    pushAlong(sim, 'saddle', [0, 0, 0], [0, dir, 0], 3000, 1, () => {
      worst = Math.max(worst, dir > 0 ? sim.q.saddle - DROPPER.travel : -sim.q.saddle);
    });
    // the stop used to give 1.6 mm
    assert.ok(worst > 1e-4 && worst < 1e-3, `stop gave ${worst} m`);
    // released against the top stop, a stop stiffer than the substep allows rattles for ever
    let rate = 0;
    for (let i = 0; i < 1800; i++) {
      sim.step(sim.fixedDt);
      if (i > 900) rate = Math.max(rate, Math.abs(sim.qd.saddle));
    }
    assert.ok(rate < 1e-9, `saddle still moving at ${rate} m/s`);
    assert.equal(sim.faults, 0);
  }
});

test('reset refreshes the energy telemetry before the next step', () => {
  const sim = make('upright', { riderMass: 80 });
  speedUp(sim, 5, 150);
  assert.ok(sim.telemetry.energy.kinetic > 500);
  sim.reset();
  assert.equal(sim.telemetry.energy.kinetic, 0);
  const fresh = make('upright', { riderMass: 80 });
  fresh.reset();
  assert.ok(Math.abs(sim.telemetry.energy.potential - fresh.telemetry.energy.potential) < 1e-9);
  const { m, c } = comWithRider(sim, 80);
  assert.ok(Math.abs(sim.telemetry.energy.potential - m * G * c[1]) < 1e-6 * m * G, `potential ${sim.telemetry.energy.potential}, expected ${m * G * c[1]}`);
});

// Shared helpers for the physics tests.

import { createBikeSim } from '../src/physics/bike-sim.js';
import { FORK, SHOCK, BODIES, MASS } from '../src/spec.js';

export const FRAME_DT = 1 / 60;
export const JOINTS = BODIES.filter((b) => b.parent).map((b) => b.name);
export const REVOLUTE = BODIES.filter((b) => b.parent && b.joint.type === 'revolute').map((b) => b.name);
export const STEER_LIMIT = BODIES.find((b) => b.name === 'steer').joint.max;
export const BIKE_MASS = Object.values(MASS).reduce((s, b) => s + b.m, 0);

// Deterministic uniform random numbers in [0, 1).
export function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makeSim(mode, controls = {}, opts = {}) {
  const sim = createBikeSim({ mode, ...opts });
  Object.assign(sim.controls, controls);
  return sim;
}

// Step whole frames for a number of simulated seconds, calling each(sim, frame) after every frame.
export function run(sim, seconds, each) {
  const frames = Math.round(seconds / FRAME_DT);
  for (let i = 0; i < frames; i++) {
    sim.step(FRAME_DT);
    if (each) each(sim, i);
  }
}

export function norm(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

// Every number of the public state.
export function stateNumbers(sim) {
  const out = [...sim.base.p, ...sim.base.q, ...sim.base.v, ...sim.base.w];
  for (const n of JOINTS) out.push(sim.q[n], sim.qd[n]);
  for (const n in sim.poses) out.push(...sim.poses[n].p, ...sim.poses[n].q);
  const t = sim.telemetry;
  out.push(t.forkTravel, t.shockStroke, t.shockLength, t.rearWheelTravel, t.forkForce, t.shockForce, t.speed);
  out.push(t.wheelSpeed.front, t.wheelSpeed.rear, t.cadence, t.wheelLoad.front, t.wheelLoad.rear);
  out.push(t.brakeTorque.front, t.brakeTorque.rear, t.chainTension, t.energy.kinetic, t.energy.potential);
  return out;
}

export function isFiniteState(sim) {
  return stateNumbers(sim).every(Number.isFinite);
}

// Largest joint speed in rad/s (revolute) or m/s (prismatic).
export function maxJointRate(sim) {
  let m = 0;
  for (const n of JOINTS) m = Math.max(m, Math.abs(sim.qd[n]));
  return m;
}

// How far (m) the fork or the shock is outside its travel; negative when inside.
export function travelExcess(sim) {
  const t = sim.telemetry;
  return Math.max(-t.forkTravel, t.forkTravel - FORK.travel, -t.shockStroke, t.shockStroke - SHOCK.stroke);
}

// Tracks the worst values seen over a run.
export function createWatch() {
  const w = { finite: true, speed: 0, spin: 0, jointRate: 0, excess: -Infinity, steerExcess: -Infinity };
  w.look = (sim) => {
    if (!isFiniteState(sim)) w.finite = false;
    w.speed = Math.max(w.speed, norm(sim.base.v));
    w.spin = Math.max(w.spin, norm(sim.base.w));
    w.jointRate = Math.max(w.jointRate, maxJointRate(sim));
    w.excess = Math.max(w.excess, travelExcess(sim));
    w.steerExcess = Math.max(w.steerExcess, Math.abs(sim.q.steer) - STEER_LIMIT);
  };
  return w;
}

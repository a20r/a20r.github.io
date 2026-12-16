// Assembles the bike from the part modules. One THREE.Group per rigid body of
// the kinematic tree; the caller poses them from the simulation each frame.

import * as THREE from 'three';
import { SPEC } from '../spec.js';
import { fk, designQ, restBase, shockState } from '../kinematics.js';
import { makeMaterials } from './materials.js';
import * as U from './util.js';
import { placeholders } from './placeholder.js';

// Part modules and the bodies each one populates. Each exports
// build(ctx) -> { update?(state) }.
export const MODULES = ['frame', 'swingarm', 'shock', 'fork', 'cockpit', 'wheels', 'drivetrain', 'brakes', 'seat'];

const loaders = {
  frame: () => import('./frame.js'),
  swingarm: () => import('./swingarm.js'),
  shock: () => import('./shock.js'),
  fork: () => import('./fork.js'),
  cockpit: () => import('./cockpit.js'),
  wheels: () => import('./wheels.js'),
  drivetrain: () => import('./drivetrain.js'),
  brakes: () => import('./brakes.js'),
  seat: () => import('./seat.js'),
};

// State handed to module update() hooks every frame.
export function makeState(q = {}, base = null, act = {}) {
  const qq = { ...designQ(), ...q };
  const b = base || restBase(qq);
  return {
    q: qq,
    qd: {},
    act: { brakeFront: 0, brakeRear: 0, dropperLever: 0, ...act },
    poses: fk(qq, b),
    shock: shockState(qq.swingarm),
    time: 0,
    dt: 0,
  };
}

export async function buildBike({ only = null, placeholder = true, onWarn = console.warn } = {}) {
  const root = new THREE.Group();
  root.name = 'bike';
  const bodies = {};
  for (const b of SPEC.BODIES) {
    const g = new THREE.Group();
    g.name = `body:${b.name}`;
    g.userData.body = b.name;
    bodies[b.name] = g;
    root.add(g);
  }
  // For geometry that spans bodies (hoses, cables); stays in world coordinates.
  const world = new THREE.Group();
  world.name = 'world-space';
  root.add(world);

  const mats = makeMaterials();
  const ctx = { THREE, SPEC, mats, U, bodies, world };
  const updaters = [];
  const built = [];
  const missing = [];

  for (const name of MODULES) {
    if (only && !only.includes(name)) continue;
    let mod = null;
    try {
      mod = await loaders[name]();
    } catch (err) {
      missing.push(name);
      onWarn(`bike: module "${name}" not available (${err.message})`);
    }
    try {
      const res = mod ? mod.build(ctx) : placeholder && placeholders[name] ? placeholders[name](ctx) : null;
      if (res && typeof res.update === 'function') updaters.push(res.update);
      if (mod) built.push(name);
    } catch (err) {
      onWarn(`bike: module "${name}" failed to build: ${err.stack || err.message}`);
      missing.push(name);
      if (placeholder && placeholders[name]) placeholders[name](ctx);
    }
  }

  U.shadow(root);

  function apply(state) {
    for (const name in bodies) {
      const pose = state.poses[name];
      if (!pose) continue;
      bodies[name].position.set(pose.p[0], pose.p[1], pose.p[2]);
      bodies[name].quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
    }
    root.updateMatrixWorld(true);
    for (const u of updaters) u(state);
  }

  apply(makeState());
  return { root, bodies, world, mats, apply, built, missing };
}

// Nearest ancestor tags for a picked object: which parts-list entry and which
// rigid body it belongs to.
export function identify(object) {
  let part = null;
  let label = null;
  let body = null;
  for (let o = object; o; o = o.parent) {
    if (part === null && o.userData.part) {
      part = o.userData.part;
      label = o.userData.label || null;
    }
    if (o.userData.body) {
      body = o.userData.body;
      break;
    }
  }
  return { part, label, body };
}

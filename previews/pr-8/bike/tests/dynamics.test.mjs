// Rigid body dynamics core: kinematics against kinematics.fk, the mass matrix,
// forward against inverse dynamics, and the conservation laws in free flight.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTree, NB, ND, BODY_NAMES } from '../src/physics/dynamics.js';
import { fk, qrot } from '../src/kinematics.js';
import { lcg, JOINTS, run } from './helpers.mjs';

function randomState(tree, rnd) {
  const joints = {};
  for (let i = 1; i < NB; i++) {
    tree.q[i] = (rnd() - 0.5) * 2;
    joints[BODY_NAMES[i]] = tree.q[i];
  }
  const qn = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
  const n = Math.hypot(...qn);
  for (let k = 0; k < 4; k++) tree.quat[k] = qn[k] / n;
  tree.pos.set([(rnd() - 0.5) * 10, (rnd() - 0.5) * 3, (rnd() - 0.5) * 5]);
  for (let k = 0; k < ND; k++) tree.u[k] = (rnd() - 0.5) * 4;
  tree.kinematics();
  tree.velocities(tree.u);
  return { joints, base: { p: Array.from(tree.pos), q: Array.from(tree.quat) } };
}

function allActive() {
  const act = new Int32Array(ND);
  for (let k = 0; k < ND; k++) act[k] = k;
  return act;
}

// Largest difference between a sim's poses and kinematics.fk for the same coordinates.
function poseError(sim) {
  const ref = fk(sim.q, sim.base);
  let err = 0;
  for (const name of BODY_NAMES) {
    const a = sim.poses[name], b = ref[name];
    for (let k = 0; k < 3; k++) err = Math.max(err, Math.abs(a.p[k] - b.p[k]));
    const dot = a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3];
    err = Math.max(err, 1 - Math.abs(dot));
    const pw = sim.pointWorld(name, [0.2, -0.1, 0.3]);
    const rv = qrot(b.q, [0.2, -0.1, 0.3]);
    for (let k = 0; k < 3; k++) err = Math.max(err, Math.abs(pw[k] - (b.p[k] + rv[k])));
  }
  return err;
}

test('tree kinematics agree with kinematics.fk for random coordinates', () => {
  const tree = createTree();
  const rnd = lcg(1);
  let err = 0;
  for (let trial = 0; trial < 25; trial++) {
    const { joints, base } = randomState(tree, rnd);
    const ref = fk(joints, base);
    for (let i = 0; i < NB; i++) {
      const r = ref[BODY_NAMES[i]];
      const v = qrot(r.q, [0.3, -0.7, 0.5]);
      const R = tree.R.subarray(i * 9, i * 9 + 9);
      for (let k = 0; k < 3; k++) {
        err = Math.max(err, Math.abs(r.p[k] - tree.P[i * 3 + k]));
        err = Math.max(err, Math.abs(v[k] - (R[k * 3] * 0.3 - R[k * 3 + 1] * 0.7 + R[k * 3 + 2] * 0.5)));
      }
    }
  }
  assert.ok(err < 1e-12, `pose error ${err}`);
});

test('sim.poses and pointWorld agree with kinematics.fk in every mode and while moving', () => {
  const rnd = lcg(7);
  for (const mode of ['stand', 'upright', 'free']) {
    const sim = createBikeSim({ mode });
    assert.ok(poseError(sim) < 1e-12, `${mode} after reset`);
    for (const name of JOINTS) sim.setJoint(name, sim.q[name] + (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 2);
    assert.ok(poseError(sim) < 1e-12, `${mode} after setJoint`);
    if (mode === 'free') sim.applyImpulse('steer', [0, 0.7, 0.3], [3, 2, 9]);
    sim.controls.crankTorque = 20;
    run(sim, 1.5, () => {
      const e = poseError(sim);
      assert.ok(e < 1e-12, `${mode} while moving: ${e}`);
    });
  }
});

test('mass matrix is symmetric, positive definite and matches inverse dynamics', () => {
  const tree = createTree();
  const rnd = lcg(3);
  const M = new Float64Array(ND * ND);
  const L = new Float64Array(ND * ND);
  const zero = new Float64Array(ND), tau0 = new Float64Array(ND), tau1 = new Float64Array(ND), ud = new Float64Array(ND);
  const act = allActive();
  tree.par[0] = 0;
  for (let trial = 0; trial < 20; trial++) {
    randomState(tree, rnd);
    tree.massMatrix(M);
    let scale = 0;
    for (let k = 0; k < ND * ND; k++) scale = Math.max(scale, Math.abs(M[k]));
    for (let r = 0; r < ND; r++) {
      for (let c = 0; c < r; c++) assert.ok(Math.abs(M[r * ND + c] - M[c * ND + r]) <= 1e-12 * scale, 'symmetric');
    }
    // column k of M is the inverse dynamics of a unit acceleration at zero velocity
    tree.velocities(zero);
    tree.inverseDynamics(null, tau0);
    for (let k = 0; k < ND; k++) {
      ud.fill(0);
      ud[k] = 1;
      tree.inverseDynamics(ud, tau1);
      for (let r = 0; r < ND; r++) {
        assert.ok(Math.abs(tau1[r] - tau0[r] - M[r * ND + k]) < 1e-10 * scale, `column ${k} row ${r}`);
      }
    }
    // positive definite: the factorization succeeds and random quadratic forms are positive
    L.set(M);
    assert.ok(tree.factor(L, act, ND), 'Cholesky succeeds');
    for (let s = 0; s < 10; s++) {
      for (let k = 0; k < ND; k++) ud[k] = rnd() - 0.5;
      let quad = 0;
      for (let r = 0; r < ND; r++) for (let c = 0; c < ND; c++) quad += ud[r] * M[r * ND + c] * ud[c];
      assert.ok(quad > 0, 'x M x > 0');
    }
  }
});

test('forward dynamics inverts inverse dynamics', () => {
  const tree = createTree();
  const rnd = lcg(11);
  const M = new Float64Array(ND * ND);
  const bias = new Float64Array(ND), tau = new Float64Array(ND), rhs = new Float64Array(ND);
  const ud = new Float64Array(ND), back = new Float64Array(ND);
  const act = allActive();
  tree.par[0] = 9.81;
  for (let trial = 0; trial < 20; trial++) {
    randomState(tree, rnd);
    tree.massMatrix(M);
    tree.inverseDynamics(null, bias);
    let scale = 0;
    for (let k = 0; k < ND; k++) {
      tau[k] = (rnd() - 0.5) * 200;
      rhs[k] = tau[k] - bias[k];
      scale = Math.max(scale, Math.abs(tau[k]), Math.abs(bias[k]));
    }
    assert.ok(tree.factor(M, act, ND));
    tree.solve(rhs, ud, act, ND);
    tree.inverseDynamics(ud, back);
    for (let k = 0; k < ND; k++) assert.ok(Math.abs(back[k] - tau[k]) < 1e-9 * scale, `dof ${k}: ${back[k]} vs ${tau[k]}`);
  }
});

const SPIN = { swingarm: 0.6, rearWheel: 25, steer: 1.2, forkLower: 0.05, frontWheel: -18, crank: 7, pedalR: -9, pedalL: 12, saddle: -0.04 };

function tumbling(params) {
  const sim = createBikeSim({ mode: 'free', params });
  sim.controls.dropperLever = 1;
  sim.debug.setBase([0, 50, 0], [0.1, 0.2, -0.1, 0.96], [1.5, 2, -0.5], [2.0, 3.0, 1.5]);
  for (const [name, rate] of Object.entries(SPIN)) sim.setJoint(name, sim.q[name], rate);
  return sim;
}

test('free flight conserves energy to better than 0.1 % over 2 s', () => {
  const sim = tumbling();
  sim.debug.forceElements = false;
  const e = sim.telemetry.energy;
  sim.step(sim.fixedDt);
  const k0 = e.kinetic, e0 = e.kinetic + e.potential;
  let worst = 0;
  const n = Math.round(2 / sim.fixedDt);
  for (let i = 0; i < n; i++) {
    sim.step(sim.fixedDt);
    worst = Math.max(worst, Math.abs(e.kinetic + e.potential - e0));
  }
  assert.ok(k0 > 100, 'the bike is tumbling');
  assert.ok(e.kinetic > 5 * k0, 'it has fallen a long way');
  assert.ok(worst / k0 < 1e-3, `energy deviation ${(100 * worst / k0).toExponential(2)} % of the initial kinetic energy`);
});

test('zero gravity conserves linear and angular momentum with every internal force active', () => {
  const sim = tumbling({ aero: { cdaBike: 0, cdaRider: 0 } });
  // momentum at the same instant as telemetry.energy: linear, then angular about the world origin
  const m1 = sim.debug.momentum;
  sim.controls.gravity = 0;
  sim.controls.riderMass = 80;
  sim.step(sim.fixedDt);
  const m0 = m1.slice();
  const pScale = Math.hypot(m0[0], m0[1], m0[2]), lScale = Math.hypot(m0[3], m0[4], m0[5]);
  let worstP = 0, worstL = 0;
  run(sim, 2, (s, i) => {
    // internal actuation: pedalling, braking, steering, suspension and dropper movement
    s.controls.crankTorque = i % 40 < 20 ? 40 : -10;
    s.controls.brakeRear = i % 60 < 10 ? 1 : 0;
    s.controls.brakeFront = i % 50 < 10 ? 0.5 : 0;
    s.controls.steerTarget = i % 30 < 15 ? 0.4 : -0.4;
    worstP = Math.max(worstP, Math.hypot(m1[0] - m0[0], m1[1] - m0[1], m1[2] - m0[2]) / pScale);
    worstL = Math.max(worstL, Math.hypot(m1[3] - m0[3], m1[4] - m0[4], m1[5] - m0[5]) / lScale);
  });
  assert.equal(sim.telemetry.contactCount, 0);
  assert.ok(pScale > 100 && lScale > 100, 'the bike is moving and tumbling');
  assert.ok(worstP < 1e-4, `linear momentum changed by ${worstP.toExponential(2)}`);
  assert.ok(worstL < 1e-4, `angular momentum changed by ${worstL.toExponential(2)}`);
});

// The rider's inverse kinematics: hands and feet on their targets, the poles kept, no knee or elbow bent backwards, the limits held,
// what is out of reach reported, and nothing allocated per solve.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceObserver, constants } from 'node:perf_hooks';
import { createSkeleton, LIMITS, DIMS } from '../src/trail/rider/skeleton.js';
import { createSolver, createTargets, createPose, ANKLE_LOADED } from '../src/trail/rider/solver.js';

const sk = createSkeleton();
const I = sk.index;
const MM = 0.001;

// deterministic numbers in [0, 1)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (ax, an) => {
  const l = Math.hypot(...ax);
  const s = Math.sin(an / 2) / l;
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)];
};
const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const add = (a, b) => a.map((v, k) => v + b[k]);
const sub = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
// angle between two rotations
const qangle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(dot(a, b) + a[3] * b[3])));

// world pose of every bone from local quaternions and the pelvis position, as the figure's bones will have it
function fk(local, pelvisP) {
  const wp = [];
  const wq = [];
  for (const b of sk.bones) {
    const q = [local[b.index * 4], local[b.index * 4 + 1], local[b.index * 4 + 2], local[b.index * 4 + 3]];
    if (b.parentIndex < 0) {
      wp[b.index] = [...pelvisP];
      wq[b.index] = q;
    } else {
      const p = b.parentIndex;
      wp[b.index] = add(wp[p], qrot(wq[p], sk.rest[b.name].offset));
      wq[b.index] = qmul(wq[p], q);
    }
  }
  return { wp, wq };
}
const fkPose = (pose) => fk(pose.q, pose.p);
const point = (w, bone, p) => add(w.wp[I[bone]], qrot(w.wq[I[bone]], p));

// swing-twist angles of a local quaternion about axis k: [twist, swing about (k+1)%3, swing about (k+2)%3]
function swingTwist(q, k) {
  let [x, y, z, w] = q;
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w];
  const t = [x, y, z][k];
  const tl = Math.hypot(t, w);
  const tw = 2 * Math.atan2(t / tl, w / tl);
  const ta = [0, 0, 0];
  ta[k] = -t / tl;
  let s = qmul([x, y, z, w], [...ta, w / tl]);
  if (s[3] < 0) s = s.map((v) => -v);
  const sv = Math.hypot(s[0], s[1], s[2]);
  const ang = 2 * Math.atan2(sv, s[3]);
  const r = sv > 1e-12 ? [s[0] / sv * ang, s[1] / sv * ang, s[2] / sv * ang] : [0, 0, 0];
  return [tw, r[(k + 1) % 3], r[(k + 2) % 3]];
}

// A random pose a real body can take, built forward from local turns, and the Targets that ask for it again.
function randomPose(r) {
  const n = sk.count;
  const local = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) local[i * 4 + 3] = 1;
  const set = (name, q) => local.set(q, I[name] * 4);
  const u = (a, b) => a + (b - a) * r();
  set('pelvis', qmul(qaxis([0, 1, 0], u(-0.4, 0.4)), qaxis([0, 0, 1], u(-0.9, 0.1))));
  const sp = qmul(qaxis([0, 0, 1], u(-0.5, 0.1)), qmul(qaxis([1, 0, 0], u(-0.15, 0.15)), qaxis([0, 1, 0], u(-0.2, 0.2))));
  set('spine1', sp);
  set('spine2', sp);
  for (const [s, side] of [['L', -1], ['R', 1]]) {
    set('upperArm' + s, qmul(qaxis([u(-1, 1), u(-0.3, 0.3), u(-1, 1)], u(0, 1.4)), qaxis([0, 1, 0], u(-0.4, 0.4))));
    // the rest elbow is at 90 degrees: this turn sets flexion between 0.3 and 2.2 rad
    set('forearm' + s, qaxis([0, 0, 1], u(0.3, 2.2) - Math.PI / 2));
    set('hand' + s, qmul(qaxis([0, 0, 1], u(-0.3, 0.3)), qaxis([0, 1, 0], u(-0.15, 0.15))));
    set('thigh' + s, qmul(qaxis([0, 0, 1], u(0.2, 1.7)), qaxis([1, 0, 0], side * u(-0.25, 0.05))));
    set('shin' + s, qaxis([0, 0, 1], -u(0.3, 2.0)));
    set('foot' + s, qmul(qaxis([0, 0, 1], u(-0.4, 0.3)), qaxis([1, 0, 0], u(-0.15, 0.15))));
  }
  const pelvisP = [u(-0.2, 0.2), u(0.8, 1.1), u(-0.05, 0.05)];
  return targetsFor(local, pelvisP, [5, u(-1, 1), u(-2, 2)]);
}

// the Targets that ask for a pose given by its local turns, the eyes on a point this far from the head
function targetsFor(local, pelvisP, look) {
  const w = fk(local, pelvisP);
  const T = createTargets();
  T.pelvis.p.set(pelvisP);
  T.pelvis.q.set(w.wq[I.pelvis]);
  T.chest.q.set(w.wq[I.spine2]);
  T.look.set(add(w.wp[I.head], look));
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 'L' : 'R';
    T.hands[i].p.set(point(w, 'hand' + s, DIMS.grip));
    T.hands[i].q.set(w.wq[I['hand' + s]]);
    T.feet[i].p.set(point(w, 'foot' + s, DIMS.cleat));
    T.feet[i].q.set(w.wq[I['foot' + s]]);
    // poles: from the middle of the limb's line toward its joint
    const sh = w.wp[I['upperArm' + s]];
    const wr = w.wp[I['hand' + s]];
    T.elbows[i].set(sub(w.wp[I['forearm' + s]], add(sh, sub(wr, sh).map((v) => v / 2))));
    const hp = w.wp[I['thigh' + s]];
    const an = w.wp[I['foot' + s]];
    T.knees[i].set(sub(w.wp[I['shin' + s]], add(hp, sub(an, hp).map((v) => v / 2))));
  }
  return T;
}

test('the skeleton has every bone the brief names, parents first, and a standing rest pose', () => {
  const names = ['pelvis', 'spine1', 'spine2', 'neck', 'head', 'clavicleL', 'clavicleR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
    'indexL', 'indexR', 'thumbL', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR'];
  for (const name of names) assert.ok(name in I, name);
  const seen = new Set();
  for (const b of sk.bones) {
    if (b.parent) assert.ok(seen.has(b.parent), `${b.name} after its parent`);
    seen.add(b.name);
    assert.deepEqual(sk.rest[b.name].q, [0, 0, 0, 1]);
  }
  const w = fk(createPose(sk).q, sk.rest.pelvis.offset);
  // soles on the floor, eyes and crown about where a 1.76 m person has them
  assert.ok(Math.abs(point(w, 'footR', DIMS.cleat)[1]) < 1e-9);
  const eye = point(w, 'head', [DIMS.eye[0], DIMS.eye[1], 0]);
  assert.ok(eye[1] > 1.6 && eye[1] < 1.68, `eye at ${eye[1]}`);
  assert.ok(Math.abs(point(w, 'head', [0, DIMS.headTop, 0])[1] - DIMS.height) < 0.01);
});

test('hands and feet reach their targets within 1 mm and take their turns', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const r = rng(11);
  let worst = 0;
  let worstTurn = 0;
  for (let k = 0; k < 400; k++) {
    const T = randomPose(r);
    solver.solve(T, pose);
    const w = fkPose(pose);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'L' : 'R';
      const eh = len(sub(point(w, 'hand' + s, DIMS.grip), [...T.hands[i].p]));
      const ef = len(sub(point(w, 'foot' + s, DIMS.cleat), [...T.feet[i].p]));
      worst = Math.max(worst, eh, ef, pose.residual[i], pose.residual[2 + i]);
      worstTurn = Math.max(worstTurn, qangle(w.wq[I['hand' + s]], [...T.hands[i].q]), qangle(w.wq[I['foot' + s]], [...T.feet[i].q]));
    }
    // the solver's own world record agrees with the local turns
    for (const b of sk.bones) {
      assert.ok(len(sub(w.wp[b.index], [pose.wp[b.index * 3], pose.wp[b.index * 3 + 1], pose.wp[b.index * 3 + 2]])) < 1e-9, b.name);
    }
  }
  assert.ok(worst < 1 * MM, `worst miss ${(worst / MM).toFixed(3)} mm`);
  assert.ok(worstTurn < 0.01, `worst turn off by ${worstTurn} rad`);
});

test('elbows and knees bend toward their poles and never backwards', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const r = rng(5);
  for (let k = 0; k < 200; k++) {
    const T = randomPose(r);
    // poles turned to other sides: the limb follows them, the hand and foot stay
    for (let i = 0; i < 2; i++) {
      const a = r() * Math.PI * 2;
      T.elbows[i].set([Math.cos(a), -0.3, Math.sin(a)]);
      T.knees[i].set([1, 0.2 * Math.cos(a), (i ? 1 : -1) * 0.4 * Math.sin(a)]);
    }
    solver.solve(T, pose);
    const w = fkPose(pose);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'L' : 'R';
      for (const [root, mid, end, pole, hinge] of [
        ['upperArm' + s, 'forearm' + s, 'hand' + s, T.elbows[i], LIMITS.elbow],
        ['thigh' + s, 'shin' + s, 'foot' + s, T.knees[i], LIMITS.knee],
      ]) {
        const a = w.wp[I[root]];
        const j = w.wp[I[mid]];
        const e = w.wp[I[end]];
        const axis = sub(e, a);
        const ax = axis.map((v) => v / len(axis));
        const p = [...pole];
        const v = sub(p, ax.map((c) => c * dot(p, ax)));
        const off = sub(j, a);
        const perp = sub(off, ax.map((c) => c * dot(off, ax)));
        // the joint lies in the plane of the limb and its pole, on the pole's side
        assert.ok(Math.abs(dot(perp, cross(ax, v)) / len(v)) < 1e-6, `${mid} out of the pole's plane`);
        assert.ok(dot(perp, v) > 0, `${mid} bent away from its pole`);
        const flex = Math.acos(Math.max(-1, Math.min(1, dot(sub(j, a), sub(e, j)) / len(sub(j, a)) / len(sub(e, j)))));
        assert.ok(flex >= hinge[0] - 1e-9 && flex <= hinge[1] + 1e-9, `${mid} flexion ${flex}`);
      }
    }
  }
});

test('a target out of reach straightens the limb short of locking and reports what is left', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const T = randomPose(rng(3));
  solver.solve(T, pose);
  const w0 = fkPose(pose);
  // the right foot and the left hand far beyond reach, turned as they were
  const hip = w0.wp[I.thighR];
  const ankleWas = w0.wp[I.footR];
  const dir = sub(ankleWas, hip).map((v) => v / len(sub(ankleWas, hip)));
  const cleatOff = qrot([...T.feet[1].q], DIMS.cleat);
  const ankle = add(hip, dir.map((v) => v * (DIMS.thigh + DIMS.shin + 0.15)));
  T.feet[1].p.set(add(ankle, cleatOff));
  const sh = w0.wp[I.upperArmL];
  const wr = w0.wp[I.handL];
  const adir = sub(wr, sh).map((v) => v / len(sub(wr, sh)));
  T.hands[0].p.set(add(add(sh, adir.map((v) => v * 1.2)), qrot([...T.hands[0].q], DIMS.grip)));
  solver.solve(T, pose);
  const w = fkPose(pose);
  const legMax = solver.reach.leg;
  const left = len(sub(ankle, hip)) - legMax;
  assert.ok(Math.abs(pose.residual[3] - left) < 1 * MM, `leg residual ${pose.residual[3]} for ${left}`);
  assert.ok(Math.abs(pose.residual[3] - len(sub(point(w, 'footR', DIMS.cleat), [...T.feet[1].p]))) < 1e-9);
  const knee = Math.acos(dot(sub(w.wp[I.shinR], w.wp[I.thighR]), sub(w.wp[I.footR], w.wp[I.shinR])) / DIMS.thigh / DIMS.shin);
  assert.ok(Math.abs(knee - LIMITS.knee[0]) < 1e-6, `knee at ${knee}`);
  assert.ok(pose.residual[0] > 0.3, `arm residual ${pose.residual[0]}`);
  const elbow = Math.acos(dot(sub(w.wp[I.forearmL], w.wp[I.upperArmL]), sub(w.wp[I.handL], w.wp[I.forearmL])) / DIMS.upperArm / DIMS.forearm);
  assert.ok(Math.abs(elbow - LIMITS.elbow[0]) < 1e-6, `elbow at ${elbow}`);
  // the other limbs keep their contact
  assert.ok(pose.residual[1] < 1 * MM && pose.residual[2] < 1 * MM);
});

test('spine, neck, wrists and ankles stay inside their limits whatever is asked', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const r = rng(29);
  const tol = 1e-6;
  const within = (x, lo, hi, what) => assert.ok(x >= lo - tol && x <= hi + tol, `${what} ${x} outside ${lo}..${hi}`);
  for (let k = 0; k < 300; k++) {
    const T = randomPose(r);
    const wild = () => qaxis([r() - 0.5, r() - 0.5, r() - 0.5], (r() - 0.5) * 6);
    T.chest.q.set(qmul([...T.pelvis.q], wild()));
    T.look.set([(r() - 0.5) * 20, (r() - 0.5) * 20, (r() - 0.5) * 20]);
    for (let i = 0; i < 2; i++) {
      T.hands[i].q.set(wild());
      T.feet[i].q.set(wild());
    }
    solver.solve(T, pose);
    const L = (name) => [...pose.q.subarray(I[name] * 4, I[name] * 4 + 4)];
    for (const name of ['spine1', 'spine2']) {
      const [tw, flex, side] = swingTwist(L(name), 1);
      within(tw, -LIMITS.spineTwist, LIMITS.spineTwist, `${name} twist`);
      within(flex, -LIMITS.spineFlex[1], -LIMITS.spineFlex[0], `${name} bend`);
      within(side, -LIMITS.spineSide, LIMITS.spineSide, `${name} side`);
    }
    // neck and head together
    const nh = qmul(L('neck'), L('head'));
    const [yaw, pitch, roll] = swingTwist(nh, 1);
    within(yaw, -LIMITS.neckYaw, LIMITS.neckYaw, 'head yaw');
    within(pitch, -LIMITS.neckPitch[1], -LIMITS.neckPitch[0], 'head pitch');
    within(roll, -LIMITS.neckRoll, LIMITS.neckRoll, 'head roll');
    for (const s of ['L', 'R']) {
      const [, dev, flex] = swingTwist(L('hand' + s), 0);
      within(dev, -LIMITS.wristDeviation[1], -LIMITS.wristDeviation[0], 'wrist deviation');
      within(flex, -LIMITS.wristFlex[1], -LIMITS.wristFlex[0], 'wrist flexion');
      const [twist, ankle, rollA] = swingTwist(L('foot' + s), 1);
      within(twist, -LIMITS.ankleRoll, LIMITS.ankleRoll, 'foot twist');
      within(ankle, -LIMITS.ankleFlex[1], -LIMITS.ankleFlex[0], 'ankle');
      within(rollA, -LIMITS.ankleRoll, LIMITS.ankleRoll, 'ankle roll');
    }
    for (let i = 0; i < 4; i++) assert.ok(Number.isFinite(pose.residual[i]));
    for (const v of pose.q) assert.ok(Number.isFinite(v));
  }
});

test('an ankle bends toes up past its own reach only as far as the motion allows, and no further than a loaded one can', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  // a crouch with both ankles bent toes up by the given angle
  const crouch = (up) => {
    const local = new Float64Array(sk.count * 4);
    for (let i = 0; i < sk.count; i++) local[i * 4 + 3] = 1;
    for (const s of ['L', 'R']) {
      local.set(qaxis([0, 0, 1], 1.1), I['thigh' + s] * 4);
      local.set(qaxis([0, 0, 1], -1.6), I['shin' + s] * 4);
      local.set(qaxis([0, 0, 1], up), I['foot' + s] * 4);
    }
    return targetsFor(local, [0, 0.8, 0], [5, 0, 0]);
  };
  const bend = (T, up) => {
    T.ankleUp = up;
    solver.solve(T, pose);
    return ['footL', 'footR'].map((name) => swingTwist([...pose.q.subarray(I[name] * 4, I[name] * 4 + 4)], 1)[1]);
  };
  const free = -LIMITS.ankleFlex[0];
  const asked = (free + ANKLE_LOADED) / 2;
  assert.ok(ANKLE_LOADED > free + 0.1, `loaded ${ANKLE_LOADED} against free ${free}`);
  // no allowance, or one under the skeleton's own reach, keeps that reach
  for (const up of [null, [0.2, 0.2]]) for (const a of bend(crouch(asked), up)) assert.ok(Math.abs(a - free) < 0.01, `ankle ${a} with ${up}`);
  for (const a of bend(crouch(free - 0.1), [0.2, 0.2])) assert.ok(Math.abs(a - (free - 0.1)) < 0.01, `ankle ${a}`);
  // each foot by its own allowance
  const [l, r] = bend(crouch(asked), [ANKLE_LOADED, free]);
  assert.ok(Math.abs(l - asked) < 0.01 && Math.abs(r - free) < 0.01, `ankles ${l} and ${r}, asked ${asked}`);
  // never past what a loaded ankle bends
  for (const a of bend(crouch(ANKLE_LOADED + 0.3), [2, 2])) assert.ok(Math.abs(a - ANKLE_LOADED) < 0.01, `ankle ${a}`);
});

test('fingers follow the levers and the thumb the trigger; a root matrix is passed through', () => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const T = randomPose(rng(8));
  T.brake[0] = 0;
  T.brake[1] = 1;
  T.thumb = 1;
  T.root = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1);
  solver.solve(T, pose);
  const curl = (name) => swingTwist([...pose.q.subarray(I[name] * 4, I[name] * 4 + 4)], 2)[0];
  assert.ok(Math.abs(curl('indexL')) < 1e-9);
  assert.ok(curl('indexR') < -0.2 && curl('indexR') >= -LIMITS.indexCurl, `index curl ${curl('indexR')}`);
  assert.ok(Math.abs(swingTwist([...pose.q.subarray(I.thumbL * 4, I.thumbL * 4 + 4)], 1)[0] - LIMITS.thumbPress) < 1e-9);
  assert.equal(pose.rooted, 1);
  assert.equal(pose.root[13], 4);
  T.root = null;
  solver.solve(T, pose);
  assert.equal(pose.rooted, 0);
});

test('a solve allocates nothing and takes a few microseconds', async (t) => {
  const solver = createSolver(sk);
  const pose = createPose(sk);
  const r = rng(17);
  const poses = Array.from({ length: 64 }, () => randomPose(r));
  for (let k = 0; k < 20000; k++) solver.solve(poses[k & 63], pose);
  const seen = [];
  const observer = new PerformanceObserver((list) => seen.push(...list.getEntries()));
  observer.observe({ entryTypes: ['gc'] });
  const runs = 200000;
  const t0 = performance.now();
  for (let k = 0; k < runs; k++) solver.solve(poses[k & 63], pose);
  const t1 = performance.now();
  await new Promise((resolve) => setTimeout(resolve, 30));
  observer.disconnect();
  const minor = seen.filter((e) => e.detail.kind === constants.NODE_PERFORMANCE_GC_MINOR && e.startTime >= t0 && e.startTime <= t1).length;
  const us = ((t1 - t0) * 1000) / runs;
  t.diagnostic(`solve: ${us.toFixed(2)} us, ${minor} young collections in ${runs} solves`);
  assert.equal(minor, 0, `${minor} young collections`);
  assert.ok(us < 60, `${us} us a solve`);
});

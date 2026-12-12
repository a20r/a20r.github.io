// The pose of the bike on the trail and the sim-to-world transform it feeds: the matrix and its inverse, the
// identity in the studio, the lean about the line the tyres stand on, and the heading against the rig's azimuth.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { WHEEL } from '../src/spec.js';
import { createCourse } from '../src/trail/course.js';
import { G } from '../src/trail/course-data.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession } from '../src/trail/session.js';
import { createPose } from '../src/trail/pose.js';
import { FRAME_DT } from './helpers.mjs';

// space.js imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { createSpace } = await import('../src/app/space.js');

const DEG = Math.PI / 180;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const RC_REAR = WHEEL.rear.tyreRadius - WHEEL.rear.tyreSection / 2;
const RC_FRONT = WHEEL.front.tyreRadius - WHEEL.front.tyreSection / 2;

let shared = null;
function world() {
  if (!shared) {
    const course = createCourse({ seed: 7 });
    shared = { course, points: course.profilePoints() };
  }
  return shared;
}

function setup({ at = 0 } = {}) {
  const { course, points } = world();
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  sim.controls.riderMass = 80;
  const rider = createRider({ sim, course });
  const session = createSession({ sim, course, rider });
  const intent = { brake: false, pedal: false, held: false };
  session.spawn({ at });
  const pose = createPose({ sim, course });
  return { course, sim, rider, session, pose, intent };
}

function frames(w, n, each) {
  for (let i = 0; i < n; i++) {
    w.session.beforeStep(FRAME_DT, w.intent);
    w.sim.step(FRAME_DT);
    if (each) each(i);
  }
}

// The same course with one curvature everywhere, to ask the pose for a chosen lean or bar turn.
function bent(course, kappa) {
  return { ...course, tables: { ...course.tables, kappa: new Float64Array(course.n).fill(kappa) } };
}

// The two points the tyres stand on: where the lower common tangent of the two tube-centre circles touches them.
// n is the unit normal of that line, pointing down.
function standing(sim) {
  const r = sim.poses.rearWheel.p;
  const f = sim.poses.frontWheel.p;
  const d = Math.hypot(f[0] - r[0], f[1] - r[1]);
  const e = [(f[0] - r[0]) / d, (f[1] - r[1]) / d];
  const down = [e[1], -e[0]];
  const along = (RC_REAR - RC_FRONT) / d;
  const across = Math.sqrt(1 - along * along);
  const n = [along * e[0] + across * down[0], along * e[1] + across * down[1]];
  return { rear: [r[0] + RC_REAR * n[0], r[1] + RC_REAR * n[1], 0], front: [f[0] + RC_FRONT * n[0], f[1] + RC_FRONT * n[1], 0], n };
}

const vec = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const far = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
// the rig's own basis: azimuth 0 looks from +Z, 90 degrees from +X
const fromRig = (az, el) => [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
const rigRight = (az) => [Math.cos(az), 0, -Math.sin(az)];

// ------------------------------------------------------------ the transform

test('trail space: matrix times inverse is the identity along a ride through the berms', () => {
  const w = setup({ at: 184 });
  const { pose } = w;
  const space = createSpace();
  const product = new THREE.Matrix4();
  let checked = 0;
  let leanMax = 0;
  let worst = 0;
  frames(w, 14 * 60, (i) => {
    const p = pose.update(FRAME_DT, false);
    if (i % 4) return;
    assert.equal(space.set(p.matrix, p), true);
    assert.equal(space.identity, false);
    assert.deepEqual([space.sRef, space.heading, space.lean], [p.sRef, p.heading, p.lean]);
    worst = Math.max(worst, far(product.multiplyMatrices(space.matrix, space.inverse).elements, IDENTITY));
    worst = Math.max(worst, far(product.multiplyMatrices(space.inverse, space.matrix).elements, IDENTITY));
    // rigid: a point goes out and comes back, and no length changes on the way
    const e = space.matrix.elements;
    assert.ok(Math.abs(space.matrix.determinant() - 1) < 1e-12);
    assert.ok(Math.abs(Math.hypot(e[0], e[1], e[2]) - 1) < 1e-12 && Math.abs(Math.hypot(e[8], e[9], e[10]) - 1) < 1e-12);
    const v = new THREE.Vector3(p.sRef + 0.4, -3 + i * 0.001, 0.25);
    const back = space.toSim(space.toWorld(v.clone()));
    worst = Math.max(worst, back.distanceTo(v));
    const d = new THREE.Vector3(0.3, -0.8, 0.5);
    assert.ok(Math.abs(space.dirToWorld(d.clone()).length() - d.length()) < 1e-12);
    assert.ok(space.dirToSim(space.dirToWorld(d.clone())).distanceTo(d) < 1e-12);
    leanMax = Math.max(leanMax, Math.abs(p.lean));
    checked++;
  });
  assert.ok(worst < 1e-9, `largest error ${worst}`);
  assert.ok(checked > 200 && leanMax > 15 * DEG, `${checked} matrices, lean up to ${(leanMax / DEG).toFixed(1)} degrees`);
});

test('trail space: the identity in the studio, before the trail and after it', () => {
  const space = createSpace();
  const converters = ['toWorld', 'toSim', 'dirToWorld', 'dirToSim'];
  const untouched = () => {
    assert.equal(space.identity, true);
    assert.deepEqual([...space.matrix.elements], IDENTITY);
    assert.deepEqual([...space.inverse.elements], IDENTITY);
    assert.deepEqual([space.sRef, space.heading, space.lean], [0, 0, 0]);
    for (const name of converters) {
      const v = new THREE.Vector3(1.5, -2.25, 3.125);
      assert.equal(space[name](v), v);
      assert.deepEqual(v.toArray(), [1.5, -2.25, 3.125]);
    }
  };
  untouched();
  const w = setup({ at: 244 });
  const p = w.pose.update(0, false);
  assert.equal(space.set(p.matrix, p), true);
  assert.equal(space.identity, false);
  for (const name of converters) assert.notDeepEqual(space[name](new THREE.Vector3(1.5, -2.25, 3.125)).toArray(), [1.5, -2.25, 3.125]);
  space.reset();
  untouched();
});

test('trail space: the lean turns the bike about the line its tyres stand on, so both contact points stay put', () => {
  const w = setup({ at: 184 });
  const { sim, course } = w;
  frames(w, 5 * 60);
  const v = sim.telemetry.speed;
  assert.ok(v > 4, `riding at ${v.toFixed(1)} m/s`);
  const space = createSpace();
  const product = new THREE.Matrix4();
  const { rear, front, n } = standing(sim);
  const upright = createPose({ sim, course: bent(course, 0) }).update(0, false);
  assert.equal(upright.lean, 0);
  assert.ok(far(upright.matrix, course.simToWorld(upright.sRef, 0)) < 1e-9, 'with no lean the matrix is the plan transform of the course');
  space.set(upright.matrix, upright);
  // a point 1 m up from the line, in the plane of the bike
  const top = [rear[0] - n[0], rear[1] - n[1], 0];
  const at0 = [rear, front, top].map((p) => space.toWorld(vec(p)));
  const right = new THREE.Vector3(Math.sin(upright.heading), 0, Math.cos(upright.heading));
  let worst = 0;
  for (const degrees of [-32, -25, -10, -0.5, 0.5, 10, 25, 32]) {
    const lean = degrees * DEG;
    const p = createPose({ sim, course: bent(course, -Math.tan(lean) * G / (v * v)) }).update(0, false);
    assert.ok(Math.abs(p.lean - lean) < 1e-9, `asked for ${degrees} degrees, got ${p.lean / DEG}`);
    assert.equal(space.set(p.matrix, p), true);
    const at = [rear, front, top].map((q) => space.toWorld(vec(q)));
    worst = Math.max(worst, at[0].distanceTo(at0[0]), at[1].distanceTo(at0[1]));
    // positive lean tips the top of the bike to the rider's right
    const moved = at[2].clone().sub(at0[2]);
    assert.ok(Math.abs(moved.dot(right) - Math.sin(lean)) < 1e-9, `${degrees} degrees: the top moves ${moved.dot(right).toFixed(4)} m to the right`);
    assert.ok(Math.abs(moved.length() - 2 * Math.abs(Math.sin(lean / 2))) < 1e-9);
  }
  assert.ok(worst < 1e-9, `the contact points move ${worst} m`);

  // and on the real bends, against the plan transform of the course
  let leanMax = 0;
  frames(w, 8 * 60, () => {
    const p = w.pose.update(FRAME_DT, false);
    const s = standing(sim);
    const plan = course.simToWorld(p.sRef, 0);
    space.set(p.matrix, p);
    const moved = [s.rear, s.front].map((q) => space.toWorld(vec(q)).distanceTo(vec(q).applyMatrix4(product.fromArray(plan))));
    worst = Math.max(worst, ...moved);
    leanMax = Math.max(leanMax, Math.abs(p.lean));
  });
  assert.ok(worst < 1e-9 && leanMax > 15 * DEG, `the contact points move ${worst} m at leans up to ${(leanMax / DEG).toFixed(1)} degrees`);
});

test('trail space: the heading of the trail adds to the azimuth of the rig', () => {
  const w = setup();
  const { sim, course, session } = w;
  const space = createSpace();
  let widest = 0;
  for (const station of [0, 218, 244, 424, 532, 632]) {
    session.spawn({ at: station });
    // no lean, so the turn is about the vertical alone
    const p = createPose({ sim, course: bent(course, 0) }).update(0, false);
    assert.ok(Math.abs(p.heading - course.heading(p.sRef)) < 1e-12);
    space.set(p.matrix, p);
    assert.equal(space.heading, p.heading);
    widest = Math.max(widest, Math.abs(p.heading));
    for (const az of [-90, 0, 37, 90, 180]) {
      for (const el of [0, 6, 30]) {
        const out = space.dirToWorld(vec(fromRig(az * DEG, el * DEG))).toArray();
        assert.ok(far(out, fromRig(az * DEG + p.heading, el * DEG)) < 1e-12, `station ${station}, azimuth ${az}, elevation ${el}`);
        const back = space.dirToSim(vec(fromRig(az * DEG, el * DEG))).toArray();
        assert.ok(far(back, fromRig(az * DEG - p.heading, el * DEG)) < 1e-12);
      }
      assert.ok(far(space.dirToWorld(vec(rigRight(az * DEG))).toArray(), rigRight(az * DEG + p.heading)) < 1e-12);
    }
    // the bike points down the trail: sim +X is the rig's azimuth of 90 degrees
    assert.ok(far(space.dirToWorld(new THREE.Vector3(1, 0, 0)).toArray(), [Math.cos(p.heading), 0, -Math.sin(p.heading)]) < 1e-12);
  }
  assert.ok(widest > 0.3, `the stations tried reach a heading of ${(widest / DEG).toFixed(0)} degrees`);
});

// ----------------------------------------------------------------- the pose

test('trail pose: place along the trail, heading, slope and speed come from the sim and the course', () => {
  const w = setup({ at: 284 });
  const { sim, course, pose } = w;
  const first = pose.update(0, false);
  const matrix = first.matrix;
  assert.ok(matrix instanceof Float64Array && matrix.length === 16);
  const seen = new Set();
  frames(w, 9 * 60, () => {
    const p = pose.update(FRAME_DT, false);
    assert.ok(p === first && p.matrix === matrix, 'one pose object for the life of the scene');
    assert.equal(p.sRef, 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]));
    assert.equal(p.speed, sim.telemetry.speed);
    assert.ok(Math.abs(p.heading - course.heading(p.sRef)) < 1e-12);
    assert.ok(Math.abs(p.slope - course.slope(p.sRef)) < 1e-9);
    assert.equal(p.place, course.places.find((place) => p.sRef >= place.s0 && p.sRef < place.s1));
    assert.ok(Math.abs(p.lean) <= 32 * DEG && matrix.every(Number.isFinite));
    // in plan the middle of the bike rides the centre line, give or take what the lean carries the axle height sideways
    const [x, z] = course.position(p.sRef);
    const y = sim.poses.rearWheel.p[1];
    const off = Math.hypot(matrix[0] * p.sRef + matrix[4] * y + matrix[12] - x, matrix[2] * p.sRef + matrix[6] * y + matrix[14] - z);
    assert.ok(off < 0.25, `${off.toFixed(3)} m off the centre line at ${p.sRef.toFixed(1)} m`);
    seen.add(p.place);
  });
  assert.ok(seen.size === 2, 'the ride crossed from one place into the next');
});

test('trail pose: lean is -atan(v^2 kappa / g), low-passed over 0.25 s and limited to 32 degrees', () => {
  const w = setup({ at: 184 });
  const { sim, course } = w;
  frames(w, 5 * 60);
  const v = sim.telemetry.speed;
  const curved = bent(course, 0);
  const pose = createPose({ sim, course: curved });
  assert.equal(pose.update(0.1, false).lean, 0);
  // a left bend of 20 m radius
  curved.tables.kappa.fill(0.05);
  const goal = -Math.atan(v * v * 0.05 / G);
  assert.ok(goal < -5 * DEG, 'kappa is positive to the left and the bike leans into the bend: negative');
  assert.equal(pose.update(0, false).lean, 0, 'no time, no change');
  assert.equal(pose.update(NaN, false).lean, 0);
  assert.equal(pose.update(-1, false).lean, 0);
  assert.ok(Math.abs(pose.update(0.25, false).lean - goal * (1 - Math.exp(-1))) < 1e-12, 'one time constant covers 63 percent');
  for (let i = 0; i < 400; i++) pose.update(FRAME_DT, false);
  assert.ok(Math.abs(pose.update(FRAME_DT, false).lean - goal) < 1e-9, 'settles on the goal');
  // a spawn somewhere else must not swing in from here
  curved.tables.kappa.fill(-0.02);
  pose.snap();
  assert.ok(Math.abs(pose.update(0, false).lean - Math.atan(v * v * 0.02 / G)) < 1e-12);
  for (const kappa of [5, -5]) {
    curved.tables.kappa.fill(kappa);
    pose.snap();
    assert.ok(Math.abs(pose.update(0, false).lean + Math.sign(kappa) * 32 * DEG) < 1e-12, 'never past 32 degrees');
  }
});

test('trail pose: the bars turn into the bend, and ease straight within 0.15 s while the owner holds the bike', () => {
  const w = setup({ at: 184 });
  const { sim, course } = w;
  frames(w, 3 * 60);
  const curved = bent(course, 0);
  const pose = createPose({ sim, course: curved });
  assert.equal(pose.update(0.1, false).steer, 0);
  curved.tables.kappa.fill(0.08);
  const goal = Math.atan((sim.poses.frontWheel.p[0] - sim.poses.rearWheel.p[0]) * 0.08);
  assert.ok(goal > 5 * DEG, 'positive is a turn to the left, as the steer joint of the sim');
  assert.ok(Math.abs(pose.update(0.15, false).steer - goal * (1 - Math.exp(-1))) < 1e-12, 'low-passed over 0.15 s');
  pose.snap();
  assert.ok(Math.abs(pose.update(0, false).steer - goal) < 1e-12);
  // in the owner's hand the picture has to match the sim, whose bars are straight
  assert.ok(Math.abs(pose.update(0.05, true).steer - goal * 2 / 3) < 1e-12);
  assert.ok(Math.abs(pose.update(0.05, true).steer - goal / 3) < 1e-12);
  assert.equal(pose.update(0.06, true).steer, 0);
  assert.equal(pose.update(1, true).steer, 0);
  assert.ok(Math.abs(pose.update(0.05, false).steer - goal / 3) < 1e-12, 'and back the same way');
  assert.ok(Math.abs(pose.update(0.2, false).steer - goal) < 1e-12);
  pose.update(1, true);
  pose.snap();
  assert.ok(Math.abs(pose.update(0, false).steer - goal) < 1e-12, 'a spawn starts with the bars where the trail wants them');
  assert.ok(Math.abs(pose.update(0, false).lean) > 0, 'the hold eases the bars, not the lean');
});

test('trail pose: turned() gives the bar, fork and front wheel the poses the sim has with its steer joint at pose.steer', () => {
  const { course } = world();
  const sim = createBikeSim({ mode: 'upright' });
  sim.reset({ mode: 'upright', x: 3 });
  sim.settle(1);
  const pose = createPose({ sim, course: bent(course, 0.1) });
  const steer = pose.update(0, false).steer;
  assert.ok(steer > 5 * DEG);
  const out = {};
  for (const name of ['steer', 'forkLower', 'frontWheel']) out[name] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  const before = JSON.stringify(sim.poses);
  assert.equal(pose.turned(sim.poses, out), out);
  assert.equal(JSON.stringify(sim.poses), before, 'the poses of the sim are left alone');
  sim.setJoint('steer', steer);
  for (const name of Object.keys(out)) {
    assert.ok(far(out[name].p, sim.poses[name].p) < 1e-12, `${name} position`);
    const dot = out[name].q.reduce((sum, x, i) => sum + x * sim.poses[name].q[i], 0);
    assert.ok(Math.abs(Math.abs(dot) - 1) < 1e-12, `${name} attitude`);
  }
  assert.ok(sim.poses.frontWheel.p[2] < -0.001, 'a positive bar angle carries the front wheel to the left');
});

test('trail pose: a state that is not finite keeps the last pose', () => {
  const w = setup({ at: 218 });
  const { sim, pose } = w;
  frames(w, 4 * 60, () => pose.update(FRAME_DT, false));
  const p = pose.update(FRAME_DT, false);
  const kept = JSON.stringify([p.sRef, p.speed, p.heading, p.slope, p.lean, p.steer, [...p.matrix]]);
  const x = sim.poses.rearWheel.p[0];
  sim.poses.rearWheel.p[0] = NaN;
  assert.equal(pose.update(FRAME_DT, false), p);
  pose.snap();
  assert.equal(JSON.stringify([p.sRef, p.speed, p.heading, p.slope, p.lean, p.steer, [...p.matrix]]), kept);
  sim.poses.rearWheel.p[0] = x;
  sim.telemetry.speed = Infinity;
  pose.update(FRAME_DT, false);
  assert.equal(JSON.stringify([p.sRef, p.speed, p.heading, p.slope, p.lean, p.steer, [...p.matrix]]), kept);
});


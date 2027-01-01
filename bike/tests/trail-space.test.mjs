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
import { createPose, tyreGround, pressFlat } from '../src/trail/pose.js';
import { groundAt } from '../src/trail/ground-data.js';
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

// How far to its right the pose moves the bike so that it stands on the centre line: the mean, over the two points its tyres stand on,
// of where the centre line passes beside the straight line through the middle of the bike.
function aside(course, pose, feet) {
  const mid = course.position(pose.sRef);
  let sum = 0;
  for (const foot of feet) {
    const at = course.position(foot[0]);
    sum += (at[0] - mid[0]) * Math.sin(pose.heading) + (at[1] - mid[1]) * Math.cos(pose.heading);
  }
  return sum / feet.length;
}

// The plan transform of the course at the pose, moved across the trail by `side`.
function planOf(course, pose, side) {
  const plan = course.simToWorld(pose.sRef, 0);
  plan[12] += side * Math.sin(pose.heading);
  plan[14] += side * Math.cos(pose.heading);
  return plan;
}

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
  assert.ok(far(upright.matrix, planOf(course, upright, aside(course, upright, [rear, front]))) < 1e-9, 'with no lean the matrix is the plan transform of the course, moved across the trail onto the centre line');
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

  // and on the real bends, against the plan transform of the course moved onto the centre line
  let leanMax = 0;
  let off = 0;
  let over = 0;
  const found = [0, 0];
  frames(w, 8 * 60, () => {
    const p = w.pose.update(FRAME_DT, false);
    const s = standing(sim);
    const side = aside(course, p, [s.rear, s.front]);
    const plan = planOf(course, p, side);
    space.set(p.matrix, p);
    const carried = [s.rear, s.front].map((q) => space.toWorld(vec(q)));
    const moved = carried.map((at, i) => at.distanceTo(vec([s.rear, s.front][i]).applyMatrix4(product.fromArray(plan))));
    worst = Math.max(worst, ...moved);
    // across the trail, from the centre line to where each tyre stands
    for (const at of carried) off = Math.max(off, Math.abs(course.fromWorld(at.x, at.z, found)[1]));
    over = Math.max(over, Math.abs(side));
    leanMax = Math.max(leanMax, Math.abs(p.lean));
  });
  assert.ok(worst < 1e-9 && leanMax > 15 * DEG, `the contact points move ${worst} m at leans up to ${(leanMax / DEG).toFixed(1)} degrees`);
  assert.ok(over > 0.015, `in the berms the bike is moved over by up to ${(over * 1000).toFixed(1)} mm`);
  // where the bend tightens or opens the centre line is not the same distance away under both tyres, and the bike stands between
  assert.ok(off < 0.003, `and both tyres stand within ${(off * 1000).toFixed(2)} mm of the centre line`);
});

// The deepest a drawn tyre lies in the drawn ground over a ride, bare and pressed as the vertex hook presses it: torus points of the tyre's lower half.
function tyreSink(w, seconds) {
  const { sim, course, pose } = w;
  const turned = { steer: { p: [0, 0, 0], q: [0, 0, 0, 1] }, forkLower: { p: [0, 0, 0], q: [0, 0, 0, 1] }, frontWheel: { p: [0, 0, 0], q: [0, 0, 0, 1] } };
  const spot = [0, 0];
  const drawnY = (x, z) => (course.fromWorld(x, z, spot), groundAt(course, spot[0], spot[1]));
  const rot = (q, v) => new THREE.Vector3(...v).applyQuaternion(new THREE.Quaternion(...q));
  const bumps = ['roots', 'rocks', 'waterbar', 'ripples', 'bridge', 'wall', 'slab', 'drop'];
  const nearBump = (x) => course.features.some((f) => bumps.includes(f.type) && x > f.x0 - 1.5 && x < f.x1 + 1.5);
  const ground = [0, 0, 0, 0, 0, 0];
  const out = { bare: 0, pressed: 0, hubMoved: 0, samples: 0, flat: 0 };
  frames(w, seconds * 60, (i) => {
    const p = pose.update(FRAME_DT, false);
    pose.turned(sim.poses, turned);
    if (i % 3 || w.session.phase !== 'riding') return;
    const m = new THREE.Matrix4().fromArray(p.matrix);
    for (const [body, contact, dims] of [[sim.poses.rearWheel, sim.telemetry.tyre.rear, WHEEL.rear], [turned.frontWheel, sim.telemetry.tyre.front, WHEEL.front]]) {
      if (!contact.active || nearBump(contact.point[0])) continue;
      const on = tyreGround(course, p.matrix, contact.point, ground);
      const c = new THREE.Vector3(...body.p).applyMatrix4(m);
      const hub = [c.x, c.y, c.z, on ? dims.tyreRadius + 0.03 : 0];
      out.flat += on ? 1 : 0;
      const centre = [c.x, c.y, c.z];
      out.hubMoved = Math.max(out.hubMoved, Math.hypot(...pressFlat(centre.slice(), hub, ground).map((v, k) => v - centre[k])));
      const ex = rot(body.q, [1, 0, 0]), ey = rot(body.q, [0, 1, 0]), ez = rot(body.q, [0, 0, 1]);
      const rt = dims.tyreSection / 2, rc = dims.tyreRadius - rt;
      for (let a = 0; a < 90; a++) {
        const r = ex.clone().multiplyScalar(Math.cos((a / 90) * 2 * Math.PI)).addScaledVector(ey, Math.sin((a / 90) * 2 * Math.PI));
        if (r.y > -0.6) continue;
        for (let b = 0; b < 16; b++) {
          const th = (b / 16) * 2 * Math.PI;
          const v = new THREE.Vector3(...body.p).addScaledVector(r, rc + rt * Math.cos(th)).addScaledVector(ez, rt * Math.sin(th)).applyMatrix4(m);
          const q = [v.x, v.y, v.z];
          out.bare = Math.max(out.bare, drawnY(q[0], q[2]) - q[1]);
          pressFlat(q, hub, ground);
          out.pressed = Math.max(out.pressed, drawnY(q[0], q[2]) - q[1]);
        }
      }
      out.samples++;
    }
  });
  return out;
}

test('trail pose: the drawn tyres are pressed flat on the drawn ground, where the bare ones sink in as far as the physics presses them', (t) => {
  for (const [at, seconds] of [[0, 40], [300, 50]]) {
    const r = tyreSink(setup({ at }), seconds);
    t.diagnostic(`from ${at} m: ${r.samples} tyre samples on the ground, ${r.flat} pressed; deepest point of a tyre in the drawn ground ${(r.bare * 1000).toFixed(2)} mm bare, ${(r.pressed * 1000).toFixed(2)} mm pressed`);
    assert.ok(r.samples > 1000 && r.flat > 0.98 * r.samples, 'the ride kept both tyres on the ground, and nearly all of it on ground a plane follows');
    assert.ok(r.bare > 0.003, `the bare tyre sinks ${(r.bare * 1000).toFixed(2)} mm, as the physics has it`);
    assert.ok(r.pressed < 0.002, `pressed, no point of a tyre lies more than 2 mm in the drawn ground: ${(r.pressed * 1000).toFixed(2)} mm`);
    assert.equal(r.hubMoved, 0, 'the hub stays where the physics has it');
  }
});

test('trail pose: a tyre on a root, a rock, a plank or the edge of a step is left round', () => {
  const { course } = world();
  const out = [0, 0, 0, 0, 0, 0];
  // straight along the trail: the sim's x is s, so the transform is the plan of the course at that s
  const plan = (s) => {
    const a = [0, 0, 0], b = [0, 0, 0];
    course.toWorld(s, 0, a);
    course.toWorld(s + 0.01, 0, b);
    const ux = (b[0] - a[0]) / 0.01, uz = (b[2] - a[2]) / 0.01, l = Math.hypot(ux, uz);
    return [ux / l, 0, uz / l, 0, 0, 1, 0, 0, uz / l, 0, -ux / l, 0, a[0] - (ux / l) * s, 0, a[2] - (uz / l) * s, 1];
  };
  const spot = [0, 0];
  const at = (s, rise) => {
    const m = plan(s);
    const p = [m[0] * s + m[12], 0, m[2] * s + m[14]];
    course.fromWorld(p[0], p[2], spot);
    return [s, groundAt(course, spot[0], spot[1]) + rise, 0];
  };
  assert.equal(tyreGround(course, plan(150), at(150, 0), out), true, 'on the plain trail');
  assert.ok(Math.abs(out[4] - 1) < 0.05 && out[4] <= 1, 'the normal points up');
  assert.equal(tyreGround(course, plan(150), at(150, 0.03), out), false, 'a contact 3 cm above the drawn ground stands on a root or a rock');
  // the drop's lip: the drawn rows fall away under the step
  let steep = 0;
  for (let s = 539; s < 544; s += 0.02) if (!tyreGround(course, plan(s), at(s, 0), out)) steep++;
  assert.ok(steep > 0, 'at the edge of the drop the tyre is left round');
});

test('trail pose: in a banked bend the ground drawn under both tyres is the ground the physics rides', (t) => {
  const w = setup({ at: 184 });
  const { sim, course } = w;
  const space = createSpace();
  let worst = 0;
  let where = 0;
  let leanMax = 0;
  let bankMax = 0;
  let n = 0;
  const side = [0, 0, 0];
  frames(w, 14 * 60, () => {
    const p = w.pose.update(FRAME_DT, false);
    if (p.sRef < 195 || p.sRef > 265) return;
    if (!sim.telemetry.tyre.front.active || !sim.telemetry.tyre.rear.active) return;
    space.set(p.matrix, p);
    for (const body of ['rearWheel', 'frontWheel']) {
      // the physics ground under the axle, carried into the scene with the bike
      const x = sim.poses[body].p[0];
      const at = space.toWorld(new THREE.Vector3(x, sim.terrain.height(x, 0), 0));
      const gap = Math.abs(at.y - course.groundY(at.x, at.z));
      if (gap > worst) {
        worst = gap;
        where = p.sRef;
      }
    }
    // how steep the tread is banked here
    course.toWorld(p.sRef, 0.05, side);
    const up = side[1];
    course.toWorld(p.sRef, -0.05, side);
    bankMax = Math.max(bankMax, Math.abs(Math.atan((up - side[1]) / 0.1)));
    leanMax = Math.max(leanMax, Math.abs(p.lean));
    n++;
  });
  t.diagnostic(`${n} frames between 195 and 265 m: lean up to ${(leanMax / DEG).toFixed(1)} degrees on banks up to ${(bankMax / DEG).toFixed(1)} degrees, the tyres at most ${(worst * 1000).toFixed(2)} mm from the drawn ground (at ${where.toFixed(0)} m)`);
  assert.ok(n > 300 && leanMax > 20 * DEG && bankMax > 12 * DEG, 'the ride crossed the berms leaning');
  assert.ok(worst < 0.002, `the tyres are ${(worst * 1000).toFixed(2)} mm from the drawn ground at ${where.toFixed(0)} m`);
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


// ------------------------------------------- the camera rig and the scene switch under the transform (package W3)

const { createCameraRig } = await import('../src/app/camera.js');
const { createScenes, readAddress } = await import('../src/app/scenes.js');
const { createSceneTerrain } = await import('../src/app/scene-terrain.js');
const { createTerrain } = await import('../src/physics/terrain.js');
const { createTrailScene } = await import('../src/trail/index.js');
const { stateNumbers } = await import('./helpers.mjs');

function rigOn(options) {
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.02, 200);
  const rig = createCameraRig(camera, options);
  rig.resize(1280, 720);
  return { camera, rig };
}

const placed = (camera) => [...camera.position.toArray(), ...camera.quaternion.toArray()];

test('trail space: the real rig fed the heading of the space stands where the space carries the studio camera', () => {
  const w = setup();
  const { sim, course, session } = w;
  const space = createSpace();
  const point = new THREE.Vector3();
  let widest = 0;
  for (const station of [0, 218, 244, 424, 532, 632]) {
    session.spawn({ at: station });
    // no lean, so the transform is the turn of the trail and nothing else
    const p = createPose({ sim, course: bent(course, 0) }).update(0, false);
    space.set(p.matrix, p);
    widest = Math.max(widest, Math.abs(space.heading));
    for (const view of ['three-quarter', 'drive', 'front', 'rear', 'top']) {
      // the studio: the rig about a point of the bike in sim space
      const studio = rigOn();
      studio.rig.view(view, { instant: true });
      const local = new THREE.Vector3(sim.base.p[0] + 0.16, sim.base.p[1] + 0.2, 0);
      studio.rig.update(0, local);
      // the trail: the same view about the same point carried into the world, with the heading of the space
      const trail = rigOn();
      trail.rig.view(view, { instant: true });
      trail.rig.update(0, space.toWorld(point.copy(local)), { heading: space.heading, vy: 0 });
      assert.equal(trail.rig.heading, space.heading);
      const carried = space.toWorld(studio.camera.position.clone());
      assert.ok(carried.distanceTo(trail.camera.position) < 1e-9, `station ${station}, view ${view}: ${carried.distanceTo(trail.camera.position)} m apart`);
      const ahead = space.dirToWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(studio.camera.quaternion));
      assert.ok(ahead.distanceTo(new THREE.Vector3(0, 0, -1).applyQuaternion(trail.camera.quaternion)) < 1e-9, `station ${station}, view ${view}: the view line turns with the trail`);
    }
  }
  assert.ok(widest > 0.3, `the stations tried reach a heading of ${(widest / DEG).toFixed(0)} degrees`);
});

test('trail space: in the studio the space gives the rig a heading of zero, and the rig is the studio rig to the last bit', () => {
  const space = createSpace();
  assert.equal(space.identity, true);
  assert.equal(space.heading, 0);
  const plain = rigOn();
  const fed = rigOn();
  const point = new THREE.Vector3();
  const frame = { heading: 0, vy: 0 };
  for (let i = 0; i < 240; i++) {
    for (const r of [plain.rig, fed.rig]) {
      if (i === 20) r.orbit(140, -30);
      if (i === 70) r.dolly(1.4);
      if (i === 110) r.pan(25, 12);
      if (i === 150) r.view('rear');
      if (i === 200) r.frame(0.2);
    }
    point.set(0.16 + i * 0.05, 0.62 + 0.03 * Math.sin(i * 0.3), 0);
    plain.rig.update(FRAME_DT, point);
    frame.heading = space.heading;
    fed.rig.update(FRAME_DT, space.toWorld(point), frame);
    assert.deepStrictEqual(placed(fed.camera), placed(plain.camera), `frame ${i}`);
  }
  assert.equal(fed.rig.heading, 0);
});

// The app around the scenes, as far as they reach into it: real sim, terrain, space, rig and lights, and no renderer.
function fakeApp() {
  const studioTerrain = createTerrain();
  const ground = createSceneTerrain(studioTerrain);
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  const settings = { tool: 'drag', timeScale: 1, showRider: true, paused: false };
  const events = [];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe3e8);
  scene.fog = new THREE.Fog(scene.background, 30, 95);
  scene.environmentIntensity = 0.85;
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.02, 200);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8478, 0.35);
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.6);
  sun.position.set(1.6, 3.2, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.004;
  Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 9 });
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.6);
  fill.position.set(-2.5, 1.5, -2);
  const studioGround = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  scene.add(hemi, sun, sun.target, fill, studioGround, root);
  let scenes = null;
  const rig = createCameraRig(camera, {
    groundHeight: (x, z) => (scenes ? scenes.current.groundHeight(x, z) : studioTerrain.height(x, z)),
    groundRef: () => (scenes ? scenes.current.groundRef() : 0),
  });
  rig.resize(1280, 720);
  rig.view('three-quarter', { instant: true });
  rig.update(0, new THREE.Vector3(0.16, 0.6, 0));
  const emit = (name, data) => events.push([name, data]);
  const app = {
    stats: { stepMs: 0 },
    set(key, value) {
      settings[key] = value;
      if (key === 'timeScale') sim.controls.timeScale = value;
      return true;
    },
    // the reset of main.js, as far as the scenes need it
    reset({ x = 0, mode = sim.mode } = {}) {
      const current = scenes.current;
      if (current.spawn) current.spawn({});
      else {
        sim.reset({ mode, x });
        sim.settle(1.2);
      }
      emit('reset', { mode: sim.mode });
    },
  };
  const interaction = { holding: false, cancels: 0, cancel() { this.cancels++; }, clearPins() {}, forget() {} };
  const ctx = {
    app, sim, ground, studioTerrain, space: createSpace(), settings,
    stage: { scene, camera, renderer: null, sun, hemi, fill },
    rig, bike: { root }, parts: null, overlays: null, interaction, keyboard: null, quality: null,
    emit, applyTheme() {}, fit() {}, terrainView: { mesh: studioGround },
  };
  scenes = createScenes(ctx);
  scenes.register('trail', () => createTrailScene(ctx));
  return { ctx, events, scenes };
}

// Every number of the look a scene may change.
function lookOf({ stage, rig, sim, settings, bike, terrainView }) {
  const { scene, camera, sun, hemi, fill } = stage;
  const box = sun.shadow.camera;
  return JSON.stringify([
    scene.background.getHex(), scene.fog.isFog === true, scene.fog.color.getHex(), scene.fog.near, scene.fog.far, scene.environment, scene.environmentIntensity,
    sun.color.getHex(), sun.intensity, sun.position.toArray(), sun.target.position.toArray(), sun.castShadow, sun.shadow.mapSize.toArray(), sun.shadow.bias, sun.shadow.normalBias, sun.shadow.radius,
    [box.left, box.right, box.top, box.bottom, box.near, box.far], [...box.projectionMatrix.elements],
    hemi.color.getHex(), hemi.groundColor.getHex(), hemi.intensity, fill.color.getHex(), fill.intensity, fill.position.toArray(),
    camera.near, camera.far, camera.fov, camera.zoom, [...camera.projectionMatrix.elements], rig.save(),
    sim.mode, sim.controls.riderMass, sim.controls.timeScale, settings,
    [...bike.root.matrix.elements], bike.root.matrixAutoUpdate, terrainView.mesh.visible, scene.children.length,
  ]);
}

// A fixed studio ride: pedal, coast, brake. Every number of the public state; the sim clock is left out because a reset does not rewind it.
function studioRide(sim) {
  const c = sim.controls;
  Object.assign(c, { riderMass: 80, brakeFront: 0, brakeRear: 0, crankTorque: 0 });
  sim.reset({ mode: 'upright', x: 5 });
  sim.settle(1.2);
  for (let i = 0; i < 360; i++) {
    c.crankTorque = i < 180 ? 60 : 0;
    c.brakeRear = i >= 300 ? 0.4 : 0;
    sim.step(FRAME_DT);
  }
  return [sim.faults, ...stateNumbers(sim)];
}

// One frame of the app's loop.
function loop(ctx, scene, state, anchor) {
  const { sim, space, rig } = ctx;
  if (!ctx.settings.paused) {
    scene.beforeStep(FRAME_DT * ctx.settings.timeScale);
    sim.step(FRAME_DT);
  }
  const drawn = scene.pose(state, FRAME_DT);
  space.toWorld(anchor.fromArray(sim.pointWorld('frame', [0.16, 0.2, 0])));
  if (!scene.camera(FRAME_DT, anchor)) rig.update(FRAME_DT, anchor);
  ctx.stage.sun.target.position.copy(anchor);
  scene.present(FRAME_DT, FRAME_DT);
  return drawn;
}

test('trail scenes: the time main.js tells a scene before a step is the time the sim then advances', () => {
  // main.js passes min(min(dtReal, 0.05) * timeScale, 320 * sim.fixedDt); the 320 is the sim's own cap on substeps per frame
  const sim = createBikeSim({ mode: 'upright' });
  for (const [scale, dtReal] of [[1, 1 / 60], [1, 0.25], [0.25, 1 / 60], [2, 0.05], [4, 1 / 60], [4, 0.05], [4, 0.25]]) {
    sim.controls.timeScale = scale;
    const told = Math.min(Math.min(dtReal, 0.05) * scale, 320 * sim.fixedDt);
    let advanced = 0;
    for (let i = 0; i < 30; i++) {
      const t = sim.time;
      sim.step(dtReal);
      advanced += sim.time - t;
    }
    // whole substeps, so single frames differ by up to one of them; over many frames the two agree
    assert.ok(Math.abs(advanced - 30 * told) <= sim.fixedDt + 1e-9, `time scale ${scale}, frame ${dtReal.toFixed(3)} s: told ${(30 * told).toFixed(4)} s, advanced ${advanced.toFixed(4)} s`);
  }
});

test('trail scenes: the address names the scene and its options', () => {
  assert.deepEqual(readAddress(''), { name: 'studio', options: {} });
  assert.deepEqual(readAddress('?dpr=1&debug'), { name: 'studio', options: { debug: true } });
  assert.deepEqual(readAddress('?scene=trail&at=250&cam=orbit&cruise=7&auto=0&assist=1&ui=0&tier=low&freeze=256.5'), {
    name: 'trail', options: { at: 250, freeze: 256.5, cruise: 7, auto: false, assist: true, ui: false, cam: 'orbit', tier: 'low' },
  });
  assert.deepEqual(readAddress('?scene=trail&at=abc').options, {});
});

test('trail scenes: into the trail and back, the studio is what it was, to the last number', async (t) => {
  const ref = studioRide(createBikeSim({ mode: 'upright', terrain: createTerrain() }));
  const { ctx, events, scenes } = fakeApp();
  const { sim, ground, studioTerrain, space, app, rig, stage } = ctx;
  sim.setMode('stand');
  sim.controls.riderMass = 62;
  app.set('timeScale', 0.25);
  app.set('tool', 'pin');
  const before = lookOf(ctx);
  const studio = scenes.current;
  assert.equal(studio.name, 'studio');
  assert.equal(studio.camera(FRAME_DT, new THREE.Vector3()), false, 'the studio leaves the camera to the rig');
  const state = { poses: sim.poses, time: 0, dt: 0 };
  assert.equal(studio.pose(state, FRAME_DT), state);

  const heard = [];
  const progress = [];
  scenes.on('scene', (data) => heard.push(data.name));
  scenes.on('progress', (data) => progress.push(data.value));
  // a timer of the page's own: when it runs, the loading has let go of the thread
  const waits = [];
  let planting = 0;
  let tick = performance.now();
  const probe = setInterval(() => {
    const at = performance.now();
    waits.push(at - tick);
    tick = at;
    const reached = progress.length ? progress[progress.length - 1] : 0;
    if (reached > 0 && reached < 0.1) planting++;
  }, 0);
  const pending = scenes.go('trail', { at: 0, cruise: 9, tier: 'desktop' });
  assert.equal(scenes.busy, true);
  const trail = await pending;
  clearInterval(probe);
  assert.ok(planting >= 2, `the page got the thread ${planting} times while the forest was planted`);
  t.diagnostic(`loading the trail let the page run ${waits.length} times, ${planting} of them while the forest was planted; its longest wait was ${Math.max(...waits).toFixed(0)} ms`);
  assert.equal(scenes.busy, false);
  assert.equal(scenes.switching, false);
  assert.equal(scenes.current, trail);
  assert.deepEqual(heard, ['trail']);
  assert.ok(events.some(([name, data]) => name === 'scene' && data.name === 'trail'), 'the app hears the switch');
  assert.ok(events.some(([name, data]) => name === 'mode' && data === 'upright'), 'the app hears the mode change');
  assert.ok(progress.length > 2 && progress.every((v) => v >= 0 && v <= 1) && progress[progress.length - 1] === 1);
  assert.ok(progress.every((v, i) => i === 0 || v >= progress[i - 1]), 'the progress never falls');
  assert.ok(progress.some((v) => v > 0 && v <= 0.1), 'planting the forest reports its share of the progress');
  for (const key of ['name', 'modes', 'terrain', 'prepare', 'enter', 'exit', 'spawn', 'beforeStep', 'pose', 'camera', 'present', 'groundHeight', 'groundRef', 'quality', 'sink']) {
    assert.ok(key in trail, `trail.${key}`);
    assert.ok(key in studio, `studio.${key}`);
  }
  for (const key of ['prepare', 'enter', 'exit', 'spawn', 'beforeStep', 'pose', 'camera', 'present', 'groundHeight', 'groundRef']) assert.equal(typeof trail[key], 'function', `trail.${key} is a function`);
  assert.equal(trail.name, 'trail');
  assert.deepEqual(trail.modes, ['upright']);
  assert.equal(ground.current, trail.terrain);
  assert.equal(trail.terrain.io, studioTerrain.io);
  assert.equal(sim.mode, 'upright');
  assert.equal(sim.controls.riderMass, 80);
  // the studio's slow motion stays in the studio: the ride starts at full speed
  assert.deepEqual([ctx.settings.tool, ctx.settings.showRider, ctx.settings.paused, ctx.settings.timeScale], ['orbit', false, false, 1]);
  assert.equal(app.trail.rider.cruise, 9);
  assert.equal(app.trail.session.phase, 'settling');
  assert.equal(app.trail.stats.tier, 'desktop');
  assert.equal(typeof trail.sink, 'function', 'the ride keys go to the rider while it rides by itself');
  assert.equal(ctx.terrainView.mesh.visible, false, 'the studio ground is not drawn on the trail');
  assert.equal(stage.scene.fog.isFog, true, 'the same kind of fog as the studio, so the bike keeps its shaders');
  assert.ok(stage.camera.far >= 300);

  // four seconds of frames at full speed, in the order of the app's loop
  app.set('timeScale', 1);
  const course = app.trail.course;
  const anchor = new THREE.Vector3();
  let drawn = null;
  let lowest = Infinity;
  for (let i = 0; i < 240; i++) {
    drawn = loop(ctx, trail, state, anchor);
    lowest = Math.min(lowest, stage.camera.position.y - course.groundY(stage.camera.position.x, stage.camera.position.z));
  }
  assert.equal(space.identity, false);
  assert.deepEqual(ctx.bike.root.matrix.elements, space.matrix.elements);
  assert.equal(ctx.bike.root.matrixAutoUpdate, false);
  assert.ok(Math.abs(space.sRef - 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0])) < 1e-9);
  assert.ok(space.sRef > 5, `the rider rides: ${space.sRef.toFixed(1)} m after four seconds`);
  assert.ok(Math.abs(trail.groundRef() - course.gradeLine(space.sRef)) < 1e-9);
  assert.ok(trail.groundHeight(space.sRef, 0) >= course.groundY(space.sRef, 0) + 0.25 - 1e-9, 'the camera floor is above the ground');
  assert.ok(lowest > 0.5, `the chase camera stays ${lowest.toFixed(2)} m above the ground`);
  assert.notEqual(drawn, state, 'the model is drawn from a state of its own');
  assert.equal(drawn.time, state.time);
  assert.equal(drawn.poses.frame, sim.poses.frame, 'which shares every body but the three the bars carry');
  for (const name of ['steer', 'forkLower', 'frontWheel']) assert.notEqual(drawn.poses[name], sim.poses[name]);
  assert.ok(stateNumbers(sim).every(Number.isFinite));
  assert.equal(app.trail.cameras.name, 'director', 'the director has the camera unless the address names another');
  // the sun stands where the trail's light comes from, at the bike
  const toSun = stage.sun.position.clone().sub(stage.sun.target.position).normalize();
  assert.ok(toSun.distanceTo(new THREE.Vector3(0.720, 0.342, 0.604).normalize()) < 1e-9);

  // a command to the rig hands the camera over without a jump
  const from = stage.camera.position.clone();
  rig.orbit(40, 0);
  loop(ctx, trail, state, anchor);
  assert.equal(app.trail.cameras.name, 'orbit');
  assert.ok(stage.camera.position.distanceTo(from) < 0.5, `the camera moves ${stage.camera.position.distanceTo(from).toFixed(3)} m in the frame of the hand-over`);
  for (let i = 0; i < 120; i++) {
    loop(ctx, trail, state, anchor);
    assert.ok(stage.camera.position.y >= course.groundY(stage.camera.position.x, stage.camera.position.z) + 0.2, 'the free camera stays above the ground');
  }
  assert.ok(Math.abs(stage.camera.fov - 40) < 1, 'the free camera has its own lens');
  app.trail.cameras.set('chase');
  loop(ctx, trail, state, anchor);
  assert.equal(stage.camera.fov, 60, 'and the chase shot takes the camera back');

  // two frames into a pause the picture stands still, and a touch that has not moved yet leaves it so: the limits of the interaction test
  app.set('paused', true);
  for (let i = 0; i < 2; i++) loop(ctx, trail, state, anchor);
  const stood = [stage.camera.position.clone(), stage.camera.quaternion.clone()];
  rig.orbit(0, 0);
  loop(ctx, trail, state, anchor);
  assert.equal(app.trail.cameras.name, 'orbit');
  const moved = stage.camera.position.distanceTo(stood[0]);
  const turned = 2 * Math.acos(Math.min(1, Math.abs(stage.camera.quaternion.dot(stood[1]))));
  assert.ok(moved < 0.005 && turned < 0.05 * DEG, `the first frame of the free camera moves it ${(moved * 1000).toFixed(2)} mm and turns it ${(turned / DEG).toFixed(4)} degrees`);
  app.set('paused', false);
  app.trail.cameras.set('chase');
  loop(ctx, trail, state, anchor);
  // the trail has a ladder of its own for main.js to feed, so slow frames here never step the studio's
  assert.equal(typeof trail.quality.sample, 'function');
  assert.equal(studio.quality, null);

  // reset respawns at the last station passed; a step while paused moves the rider's clock too
  trail.spawn({ at: 300 });
  assert.equal(app.trail.session.phase, 'settling');
  assert.equal(app.trail.session.station, 284);
  app.reset();
  assert.equal(app.trail.session.station, 284);
  assert.ok(Math.abs(sim.base.p[0] - 284) < 2);

  const back = await scenes.go('studio');
  assert.equal(back, studio);
  assert.deepEqual(heard, ['trail', 'studio']);
  assert.equal(ground.current, studioTerrain);
  assert.equal(space.identity, true);
  assert.equal('trail' in app, false);
  assert.equal(trail.sink === null || typeof trail.sink === 'function', true);
  assert.equal(studio.sink, null);
  assert.equal(lookOf(ctx), before, 'every number of the look, the camera, the settings and the bike root is back');
  assert.equal(sim.mode, 'stand', 'the mode of before the visit is back');
  // at full speed, as the reference rode
  app.set('timeScale', 1);
  assert.deepStrictEqual(studioRide(sim), ref, 'the studio rides exactly as it did before the visit');

  // a second visit reuses the prepared scene; a switch asked for during another waits its turn, and the last one asked wins
  const again = scenes.go('trail', { at: 250 });
  const home = scenes.go('trail');
  const last = scenes.go('studio');
  assert.equal(await again, trail);
  assert.equal(await home, studio, 'a request overtaken while it waited resolves with the scene that won');
  assert.equal(await last, studio);
  assert.equal(scenes.current, studio);
  assert.equal(space.identity, true);
  await assert.rejects(scenes.go('nowhere'), /no scene named nowhere/);
});

test('trail scenes: the trail starts on the tier of the device the page runs on, unless the address names one', async () => {
  const kept = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const hadWindow = 'window' in globalThis;
  // the tier the trail scene reports after a first entry with these globals in place
  const tierOn = async (device, page, options) => {
    const { ctx, scenes } = fakeApp();
    Object.defineProperty(globalThis, 'navigator', { value: device, configurable: true, writable: true });
    globalThis.window = page;
    try {
      await scenes.go('trail', options);
      const tier = ctx.app.trail.stats.tier;
      await scenes.go('studio');
      return tier;
    } finally {
      if (kept) Object.defineProperty(globalThis, 'navigator', kept);
      else delete globalThis.navigator;
      if (!hadWindow) delete globalThis.window;
    }
  };
  const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  const weak = { userAgent: android, maxTouchPoints: 5, deviceMemory: 4, hardwareConcurrency: 8 };
  const strong = { userAgent: android, maxTouchPoints: 5, deviceMemory: 8, hardwareConcurrency: 8 };
  const phone = { innerWidth: 393, innerHeight: 851 };
  assert.equal(await tierOn(weak, phone, {}), 'low', 'a 4 GB Android phone');
  assert.equal(await tierOn(strong, phone, {}), 'phone', 'a flagship Android phone');
  assert.equal(await tierOn(weak, phone, { tier: 'desktop' }), 'desktop', 'the address wins over the device');
  assert.equal(await tierOn({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0, deviceMemory: 4, hardwareConcurrency: 4 }, { innerWidth: 1440, innerHeight: 900 }, {}), 'desktop', 'a laptop');
  assert.equal(globalThis.navigator === weak || 'window' in globalThis !== hadWindow, false, 'the globals of the process are back');
});

test('trail scenes: a scene that cannot be entered gives way to the studio', async () => {
  const { ctx, scenes } = fakeApp();
  const before = lookOf(ctx);
  const errors = [];
  scenes.on('error', (data) => errors.push(data.name));
  let left = 0;
  scenes.register('broken', () => ({
    name: 'broken', modes: null, terrain: ctx.studioTerrain, prepare: async () => {},
    async enter() {
      ctx.stage.camera.far = 999;
      throw new Error('no entry');
    },
    exit() { left++; },
    spawn: null, beforeStep() {}, pose: (state) => state, camera: () => false, present() {}, groundHeight: () => 0, groundRef: () => 0, quality: null, sink: null,
  }));
  await assert.rejects(scenes.go('broken'), /no entry/);
  assert.equal(scenes.current.name, 'studio');
  assert.equal(scenes.busy, false);
  assert.equal(scenes.switching, false);
  assert.equal(left, 1);
  assert.deepEqual(errors, ['broken']);
  assert.equal(lookOf(ctx), before);
  // a loader that fails leaves the studio untouched and can be tried again
  scenes.register('missing', () => Promise.reject(new Error('offline')));
  await assert.rejects(scenes.go('missing'), /offline/);
  assert.equal(scenes.current.name, 'studio');
  assert.equal(lookOf(ctx), before);
});

// ------------------------------------------------- a hand on the riding bike

// A stand-in for the pointer tools that leaves real forces on the sim, as a pin does.
function fakeHand(sim) {
  return {
    pins: [], dragging: false, let: 0,
    get holding() { return this.dragging || this.pins.length > 0; },
    get pinCount() { return this.pins.length; },
    leave(body, force) { this.pins.push(sim.addForce({ body, point: [0, 0, 0], force })); },
    cancel() { this.dragging = false; },
    clearPins() {
      if (this.pins.length) this.let++;
      for (const pin of this.pins) sim.removeForce(pin);
      this.pins.length = 0;
    },
    // the sim dropped its forces with a reset
    forget() { this.pins.length = 0; },
  };
}

test('trail scenes: a force left on the riding bike never hauls it up the trail: it lets go and the ride goes on', async (t) => {
  const { ctx, scenes } = fakeApp();
  const { sim, app } = ctx;
  const hand = fakeHand(sim);
  ctx.interaction = hand;
  const trail = await scenes.go('trail', { at: 0, tier: 'desktop' });
  const { session, course } = app.trail;
  const state = { poses: sim.poses, time: 0, dt: 0 };
  const anchor = new THREE.Vector3();
  const where = () => 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
  const heard = [];
  for (const name of ['stall', 'push', 'crash', 'respawn']) session.on(name, () => heard.push(name));
  // [spawn station, where the force goes on, the force on the saddle]: the long pin of the check, one before the ledge, one that lifts as it pulls
  for (const [station, at, force] of [[40, 62, [-399, 29, 4]], [592, 606, [-400, 0, 0]], [244, 256, [-300, 260, 0]]]) {
    trail.spawn({ at: station });
    heard.length = 0;
    hand.let = 0;
    for (let i = 0; i < 1800 && !(where() >= at && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
    assert.ok(where() >= at, `the bike rides to ${at} m`);
    hand.leave('saddle', force);
    let back = Infinity;
    let fastest = 0;
    let gone = -1;
    // a minute with nobody touching anything
    for (let i = 0; i < 3600; i++) {
      loop(ctx, trail, state, anchor);
      back = Math.min(back, where());
      fastest = Math.min(fastest, sim.telemetry.speed);
      if (gone < 0 && !hand.holding) gone = (i + 1) * FRAME_DT;
      assert.ok(stateNumbers(sim).every(Number.isFinite));
    }
    t.diagnostic(`${force} N at ${at} m: let go after ${gone.toFixed(2)} s, furthest back ${back.toFixed(1)} m, fastest backwards ${(-fastest).toFixed(1)} m/s, then ${heard.join(' ') || 'no event'}; ${session.phase} at ${where().toFixed(0)} m`);
    assert.equal(hand.let, 1, 'the force was let go once');
    assert.ok(gone > 0 && gone < 8, `let go after ${gone} s`);
    assert.ok(back > at - 12 && back > course.sMin, `the bike got back to ${back.toFixed(1)} m`);
    assert.ok(fastest > -4, `it went backwards at ${-fastest} m/s`);
    assert.ok(session.phase === 'riding' || session.phase === 'finished', `a minute later the phase is ${session.phase}`);
    assert.ok(where() > at + 50, `and the bike is at ${where().toFixed(0)} m`);
  }

  // a force that pushes the bike on is nobody's trouble and stays
  trail.spawn({ at: 40 });
  hand.let = 0;
  for (let i = 0; i < 1800 && !(where() >= 62 && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
  hand.leave('saddle', [250, -200, 0]);
  for (let i = 0; i < 600; i++) loop(ctx, trail, state, anchor);
  assert.equal(hand.pins.length, 1);
  assert.equal(hand.let, 0);
  assert.ok(where() > 100, `pushed on, the bike is at ${where().toFixed(0)} m`);
  hand.clearPins();

  // pushed on to the end, the force lets go where the last metres begin: the rider stops the bike on the course and the run counts
  const finished = [];
  session.on('finish', (e) => finished.push(e));
  trail.spawn({ at: 592 });
  for (let i = 0; i < 1800 && !(where() >= 606 && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
  hand.let = 0;
  hand.leave('saddle', [400, 0, 0]);
  let quickest = 0;
  let letAt = NaN;
  for (let i = 0; i < 3600 && session.phase !== 'finished'; i++) {
    loop(ctx, trail, state, anchor);
    quickest = Math.max(quickest, sim.telemetry.speed);
    if (letAt !== letAt && !hand.holding) letAt = where();
  }
  t.diagnostic(`400 N forward from 606 m: up to ${quickest.toFixed(1)} m/s, let go at ${letAt.toFixed(2)} m, ${session.phase} at ${where().toFixed(2)} m`);
  assert.equal(hand.let, 1, 'the force that pushed on was let go once');
  assert.ok(letAt >= course.finish - 12 && letAt < course.finish - 11.5, `it let go at ${letAt} m`);
  assert.equal(session.phase, 'finished');
  assert.equal(finished.length, 1);
  assert.ok(where() < course.length, `the bike rests at ${where().toFixed(2)} m of ${course.length}`);

  // a drag may take the riding bike up to the line, not over it
  trail.spawn({ at: 684 });
  for (let i = 0; i < 1800 && !(where() >= 694 && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
  hand.let = 0;
  hand.dragging = true;
  hand.leave('saddle', [450, 0, 0]);
  letAt = NaN;
  for (let i = 0; i < 3600 && session.phase !== 'finished'; i++) {
    loop(ctx, trail, state, anchor);
    if (letAt !== letAt && !hand.holding) letAt = where();
  }
  t.diagnostic(`a drag forward from 694 m: let go at ${letAt.toFixed(2)} m, ${session.phase} at ${where().toFixed(2)} m`);
  assert.ok(letAt >= course.finish && letAt < course.finish + 0.5, `the drag let go at ${letAt} m`);
  assert.equal(session.phase, 'finished');
  assert.equal(finished.length, 2);
  assert.ok(where() < course.length, `the bike rests at ${where().toFixed(2)} m of ${course.length}`);
  hand.clearPins();

  // a drag is the owner's doing: it may take the bike back, as far as the reach and no further
  trail.spawn({ at: 114 });
  for (let i = 0; i < 1800 && !(where() >= 130 && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
  hand.let = 0;
  hand.dragging = true;
  hand.leave('saddle', [-450, 0, 0]);
  let furthest = where();
  let back = Infinity;
  let held = 0;
  let backwards = 0;
  for (let i = 0; i < 1800 && hand.holding; i++) {
    loop(ctx, trail, state, anchor);
    furthest = Math.max(furthest, where());
    back = Math.min(back, where());
    held = (i + 1) * FRAME_DT;
    if (sim.telemetry.speed < -1) backwards += FRAME_DT;
  }
  t.diagnostic(`a drag backwards: held ${held.toFixed(2)} s, ${backwards.toFixed(2)} s of it faster than 1 m/s backwards, from ${furthest.toFixed(1)} m back to ${back.toFixed(1)} m`);
  assert.equal(hand.holding, false, 'the drag was let go');
  assert.ok(backwards > 1.5, `the drag took the bike backwards for ${backwards} s, longer than a force left behind may`);
  assert.ok(back > furthest - 10.5 && back < furthest - 9.5, `back to ${back.toFixed(1)} m from ${furthest.toFixed(1)} m`);
  await scenes.go('studio');
});

test('trail scenes: the fork travel ring is where the studio left it after a visit to the trail', async () => {
  const { ctx, scenes } = fakeApp();
  // the real fork under the bike root, with stand-ins for its materials and its canvas art
  const SPEC = await import('../src/spec.js');
  const U = await import('../src/model/util.js');
  const fork = await import('../src/model/fork.js');
  const plain = new THREE.MeshStandardMaterial();
  const mats = new Proxy({}, { get: (made, key) => (key === 'custom' ? () => plain : plain) });
  const bodies = {};
  for (const body of SPEC.BODIES) ctx.bike.root.add((bodies[body.name] = new THREE.Group()));
  const model = fork.build({ THREE, SPEC, mats, U: { ...U, artTexture: () => new THREE.Texture() }, bodies, world: new THREE.Group() });
  let ring = null;
  ctx.bike.root.traverse((o) => {
    if (o.userData.label === 'Travel indicator O-ring') ring = o;
  });
  assert.ok(ring, 'the fork has its travel ring');
  // what a frame of the page does to the fork with this much travel
  const draw = (travel) => model.update({ q: { forkLower: travel } });
  draw(0.03);
  const left = ring.position.y;
  draw(0.01);
  assert.equal(ring.position.y, left, 'the ring stays where the deepest travel pushed it');
  assert.ok(ring.userData.latch, 'the fork lets its ring be read and put back');
  assert.equal(ring.userData.latch.get(), left);

  await scenes.go('trail', { tier: 'desktop' });
  draw(0.12);
  assert.ok(Math.abs(ring.position.y - left - 0.09) < 1e-12, 'a landing on the trail pushes the ring up');
  await scenes.go('studio');
  assert.equal(ring.position.y, left, 'back in the studio the ring is where the studio left it');
  draw(0.02);
  assert.equal(ring.position.y, left, 'less travel than the studio had seen does not move it');
  draw(0.05);
  assert.ok(Math.abs(ring.position.y - left - 0.02) < 1e-12, 'and more travel pushes it on from there, not from where the trail had it');

  // twice more, the second time with nothing pushed on the trail
  await scenes.go('trail');
  draw(0.14);
  await scenes.go('studio');
  await scenes.go('trail');
  await scenes.go('studio');
  assert.ok(Math.abs(ring.position.y - left - 0.02) < 1e-12);
  assert.equal(ring.userData.latch.get(), ring.position.y);
});

test('trail scenes: the scene says so when it lets a force go, with the reason and what it let go', async () => {
  const { ctx, events, scenes } = fakeApp();
  const { sim, app } = ctx;
  const hand = fakeHand(sim);
  ctx.interaction = hand;
  const trail = await scenes.go('trail', { at: 0, tier: 'desktop' });
  const { session } = app.trail;
  const state = { poses: sim.poses, time: 0, dt: 0 };
  const anchor = new THREE.Vector3();
  const where = () => 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
  const told = () => events.filter(([name]) => name === 'letgo').map(([, data]) => data);
  // what the hand still held when the event came
  let heldThen = null;
  const emit = ctx.emit;
  ctx.emit = (name, data) => {
    if (name === 'letgo') heldThen = [hand.pins.length, hand.dragging];
    emit(name, data);
  };
  const rideTo = (station, at) => {
    trail.spawn({ at: station });
    for (let i = 0; i < 1800 && !(where() >= at && session.phase === 'riding'); i++) loop(ctx, trail, state, anchor);
    assert.ok(where() >= at, `the bike rides to ${at} m`);
  };
  const until = (done, frames = 3600) => {
    for (let i = 0; i < frames && !done(); i++) loop(ctx, trail, state, anchor);
  };

  // two forces left behind that haul the bike back
  rideTo(40, 62);
  hand.leave('saddle', [-300, 20, 0]);
  hand.leave('frame', [-100, 0, 0]);
  until(() => !hand.holding);
  assert.deepEqual(told(), [{ reason: 'back', pins: 2, drag: false }]);
  assert.deepEqual(heldThen, [2, false], 'the event comes before the forces go');

  // a drag that takes the bike back as far as the reach
  rideTo(114, 130);
  hand.dragging = true;
  hand.leave('saddle', [-450, 0, 0]);
  until(() => !hand.holding);
  assert.deepEqual(told()[1], { reason: 'reach', pins: 1, drag: true });

  // a force that pushes the bike on, let go where the last metres begin
  rideTo(672, 690);
  hand.leave('saddle', [400, 0, 0]);
  until(() => !hand.holding);
  assert.deepEqual(told()[2], { reason: 'finish', pins: 1, drag: false });

  // a hand the owner takes away is not the scene's doing
  rideTo(40, 62);
  hand.leave('saddle', [-200, 0, 0]);
  until(() => false, 20);
  hand.clearPins();
  until(() => false, 120);
  assert.equal(told().length, 3, 'one event for each time the scene let go, and none else');
  await scenes.go('studio');
});

// The pointer tools of the app on the trail: the real interaction, sim, session and pose, a stub canvas, one marker per body under a root that
// the space carries (unless carried is false), and a camera that stands beside the bike and travels with it. The frames run in the order of main.js.
async function handOn(w, tool, carried = true) {
  const { createInteraction } = await import('../src/app/interact.js');
  const { sim, session, pose, intent } = w;
  const W = 1280, H = 720;
  const MARKS = { frame: [0.3, 0.45, 0.02], saddle: [0, 0.1, 0] };
  const space = createSpace();
  const listeners = {};
  const canvas = {
    style: {},
    addEventListener: (type, fn) => { listeners[type] = fn; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    setPointerCapture: () => {},
  };
  const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 400);
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  const bodies = {};
  for (const body of Object.keys(MARKS)) {
    bodies[body] = new THREE.Group();
    const mark = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), new THREE.MeshBasicMaterial());
    mark.position.fromArray(MARKS[body]);
    mark.userData.body = body;
    bodies[body].add(mark);
    root.add(bodies[body]);
  }
  const settings = { tool, force: 400, impulse: 10 };
  const saved = { window: globalThis.window, document: globalThis.document };
  globalThis.window = { addEventListener: () => {} };
  globalThis.document = { activeElement: null, body: {} };
  const interaction = createInteraction({
    canvas, camera, sim, bike: { root, bodies }, settings, space,
    rig: { orbit: () => {}, pan: () => {}, dolly: () => {} },
    parts: { info: (o) => ({ part: o.userData.body, label: o.userData.body, body: o.userData.body }), nearestBody: () => 'frame', setHovered: () => {} },
    emit: () => {}, onTap: () => {}, onDoubleTap: () => {},
  });
  const v = new THREE.Vector3();
  const eye = new THREE.Vector3();
  // the picture of a frame: the bike where the pose puts it, the camera 4 m off its drive side
  function draw() {
    if (carried) {
      const p = pose.update(FRAME_DT, intent.held);
      space.set(p.matrix, p);
      root.matrix.fromArray(p.matrix);
    }
    for (const body of Object.keys(bodies)) {
      bodies[body].position.fromArray(sim.poses[body].p);
      bodies[body].quaternion.fromArray(sim.poses[body].q);
    }
    root.updateMatrixWorld(true);
    const at = sim.pointWorld('frame', [0.16, 0.2, 0]);
    camera.position.copy(space.toWorld(eye.set(at[0], at[1] + 0.3, at[2] + 4)));
    camera.lookAt(space.toWorld(v.set(at[0], at[1], at[2])));
    camera.updateMatrixWorld(true);
  }
  // client pixel of a point of sim space, as the picture shows it
  const screen = (p) => {
    space.toWorld(v.set(p[0], p[1], p[2])).project(camera);
    return { clientX: (v.x * 0.5 + 0.5) * W, clientY: (0.5 - v.y * 0.5) * H };
  };
  let clock = 0;
  const pointer = (type, at) => listeners[type]({ type, pointerType: 'mouse', pointerId: 1, button: 0, timeStamp: clock, ...at });
  draw();
  return {
    interaction, space, settings,
    press: (body) => pointer('pointerdown', screen(sim.pointWorld(body, MARKS[body]))),
    // the pointer goes to a point of sim space, then one frame of the app
    frame(p) {
      clock += 1000 * FRAME_DT;
      if (p) pointer('pointermove', screen(p));
      interaction.update(performance.now());
      intent.held = interaction.holding;
      session.beforeStep(FRAME_DT, intent);
      sim.step(FRAME_DT);
      draw();
    },
    release: (p) => pointer('pointerup', screen(p)),
    grabbed: (body) => sim.pointWorld(body, MARKS[body]),
    close() {
      globalThis.window = saved.window;
      globalThis.document = saved.document;
    },
  };
}

test('trail tools: a force left on the riding, leaning bike points where the pointer pulled, not back along the trail', async () => {
  // metres in sim space from the grabbed point to the pointer: ahead, ahead and up, straight up, back and down
  for (const [body, pull] of [['frame', [0.3, 0, 0]], ['frame', [0.25, 0.2, 0]], ['saddle', [0, 0.3, 0]], ['saddle', [-0.2, -0.2, 0]], ['frame', [0.04, 0.03, 0]]]) {
    const w = setup({ at: 244 });
    const hand = await handOn(w, 'pin');
    try {
      const { sim, session } = w;
      const s = () => 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
      for (let i = 0; i < 1200 && !(s() >= 256 && session.phase === 'riding'); i++) hand.frame();
      assert.ok(sim.telemetry.speed > 5 && Math.abs(hand.space.lean) > 15 * DEG, `riding at ${sim.telemetry.speed.toFixed(1)} m/s, leaning ${(hand.space.lean / DEG).toFixed(0)} degrees`);
      hand.press(body);
      // a quick pull: the pointer leads the grabbed point by the same stretch for a fifth of a second, while the bike rides on
      const lead = () => hand.grabbed(body).map((x, k) => x + pull[k]);
      for (let i = 0; i < 12; i++) hand.frame(lead());
      assert.ok(sim.telemetry.speed > 3, `still riding at ${sim.telemetry.speed.toFixed(1)} m/s when the force is left`);
      hand.release(lead());
      const pins = hand.interaction.pinList();
      assert.equal(pins.length, 1, `${body} ${pull}: one force is left`);
      const f = pins[0].force;
      const stretch = Math.hypot(...pull);
      // the drag's spring reaches its cap of 400 N at 0.25 m of stretch
      const expected = Math.min(400, (400 / 0.25) * stretch);
      const along = (f[0] * pull[0] + f[1] * pull[1] + f[2] * pull[2]) / (pins[0].newtons * stretch);
      assert.ok(Math.acos(Math.min(1, along)) < 6 * DEG, `${body} pulled ${pull}: the force left is ${f.map((x) => x.toFixed(0))} N, ${(Math.acos(Math.min(1, along)) / DEG).toFixed(1)} degrees off the pull`);
      assert.ok(Math.abs(pins[0].newtons - expected) < 0.08 * expected + 4, `${body} pulled ${pull}: ${pins[0].newtons.toFixed(0)} N for a stretch of ${stretch.toFixed(2)} m`);
      assert.equal(hand.interaction.holding, true);
    } finally {
      hand.close();
    }
  }
});

test('trail tools: without a scene transform a force left on a moving bike is the last force of the drag, as it always was', async () => {
  const w = setup({ at: 244 });
  const hand = await handOn(w, 'pin', false);
  try {
    const { sim, session } = w;
    const s = () => 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    for (let i = 0; i < 1200 && !(s() >= 256 && session.phase === 'riding'); i++) hand.frame();
    assert.equal(hand.space.identity, true);
    let spring = null;
    const real = sim.addSpring;
    sim.addSpring = (o) => (spring = real(o));
    hand.press('frame');
    const lead = () => hand.grabbed('frame').map((x, k) => x + [0.3, 0, 0][k]);
    for (let i = 0; i < 12; i++) hand.frame(lead());
    const last = spring.force.slice();
    hand.release(lead());
    const pins = hand.interaction.pinList();
    assert.equal(pins.length, 1);
    assert.deepStrictEqual(pins[0].force, last);
    // at this speed that is the damper of the drag: it points back although the pointer pulled ahead
    assert.ok(last[0] < -300, `the last force of the drag was ${last.map((x) => x.toFixed(0))} N`);
  } finally {
    hand.close();
  }
});

test('trail scenes: a switch asked back while its scene loads changes nothing, and the scene stays ready', async () => {
  const { ctx, events, scenes } = fakeApp();
  const before = lookOf(ctx);
  let loads = 0;
  let enters = 0;
  let open = null;
  const gate = new Promise((resolve) => { open = resolve; });
  scenes.register('slow', async () => {
    loads++;
    await gate;
    return {
      name: 'slow', modes: null, terrain: ctx.studioTerrain, prepare: async () => {},
      async enter() { enters++; },
      exit() {},
      spawn: null, beforeStep() {}, pose: (state) => state, camera: () => false, present() {}, groundHeight: () => 0, groundRef: () => 0, quality: null, sink: null,
    };
  });
  const heard = [];
  for (const event of ['start', 'scene', 'cancel', 'error']) scenes.on(event, (data) => heard.push(`${event} ${data.name}`));
  const there = scenes.go('slow');
  const back = scenes.go('studio');
  open();
  assert.equal((await there).name, 'studio', 'the request that was overtaken resolves with the scene that won');
  assert.equal((await back).name, 'studio');
  assert.equal(scenes.current.name, 'studio');
  assert.equal(scenes.busy, false);
  assert.equal(enters, 0, 'the scene was never entered');
  assert.deepEqual(heard, ['start slow', 'cancel slow']);
  assert.equal(events.length, 0, 'the app heard of no reset and no switch');
  assert.equal(lookOf(ctx), before);
  // the next visit enters the scene that was loaded then
  assert.equal((await scenes.go('slow')).name, 'slow');
  assert.deepEqual([loads, enters], [1, 1]);
  await scenes.go('studio');
  assert.equal(lookOf(ctx), before);
});

test('trail scenes: a preparation that fails is tried again on the same scene, which starts over and leaves nothing behind', async () => {
  const { ctx, events, scenes } = fakeApp();
  const before = lookOf(ctx);
  // the model's bodies cannot be read at the first try: the trail fails after its course, terrain, rider and forest are made
  let fails = 1;
  ctx.bike = {
    root: ctx.bike.root,
    get bodies() {
      if (fails-- > 0) throw new Error('no bodies yet');
      return undefined;
    },
  };
  let made = 0;
  let trail = null;
  scenes.register('trail', () => {
    made++;
    trail = createTrailScene(ctx);
    return trail;
  });
  const heard = [];
  for (const event of ['start', 'scene', 'cancel', 'error']) scenes.on(event, (data) => heard.push(`${event} ${data.name}`));
  await assert.rejects(scenes.go('trail', { tier: 'desktop' }), /no bodies yet/);
  assert.equal(scenes.current.name, 'studio');
  assert.equal(scenes.busy, false);
  assert.equal(lookOf(ctx), before, 'the studio is untouched');
  assert.equal(trail.terrain, null, 'the scene kept nothing of the try that failed');
  assert.equal(events.length, 0);

  const second = await scenes.go('trail', { tier: 'desktop' });
  assert.equal(made, 1, 'the scene was made once');
  assert.equal(second, trail, 'and the second try prepared the same one');
  assert.deepEqual(heard, ['start trail', 'error trail', 'start trail', 'scene trail']);
  const state = { poses: ctx.sim.poses, time: 0, dt: 0 };
  const anchor = new THREE.Vector3();
  for (let i = 0; i < 240; i++) loop(ctx, trail, state, anchor);
  assert.ok(ctx.space.sRef > 5, `the bike rides: ${ctx.space.sRef.toFixed(1)} m after four seconds`);
  await scenes.go('studio');
  assert.equal(lookOf(ctx), before);

  // a scene of another kind that fails twice: still one scene, prepared three times
  let loads = 0;
  let tries = 0;
  scenes.register('flaky', () => {
    loads++;
    return {
      name: 'flaky', modes: null, terrain: ctx.studioTerrain,
      async prepare() {
        if (++tries < 3) throw new Error('not yet');
      },
      async enter() {}, exit() {},
      spawn: null, beforeStep() {}, pose: (s) => s, camera: () => false, present() {}, groundHeight: () => 0, groundRef: () => 0, quality: null, sink: null,
    };
  });
  await assert.rejects(scenes.go('flaky'), /not yet/);
  await assert.rejects(scenes.go('flaky'), /not yet/);
  assert.equal((await scenes.go('flaky')).name, 'flaky');
  assert.deepEqual([loads, tries], [1, 3]);
  await scenes.go('studio');
  assert.equal(lookOf(ctx), before);
});

test('trail scenes: a load that is called off leaves the scene ready and tells it to hand back what only a scene on screen needs', async () => {
  const { ctx, scenes } = fakeApp();
  const calls = [];
  scenes.register('slow', () => ({
    name: 'slow', modes: null, terrain: ctx.studioTerrain,
    async prepare() {
      calls.push('prepare');
      await new Promise((resolve) => setTimeout(resolve, 5));
    },
    async enter() { calls.push('enter'); },
    exit() { calls.push('exit'); },
    shelve() { calls.push('shelve'); },
    spawn: null, beforeStep() {}, pose: (s) => s, camera: () => false, present() {}, groundHeight: () => 0, groundRef: () => 0, quality: null, sink: null,
  }));
  const there = scenes.go('slow');
  const back = scenes.go('studio');
  assert.equal((await there).name, 'studio');
  assert.equal((await back).name, 'studio');
  assert.deepEqual(calls, ['prepare', 'shelve'], 'prepared, never entered, and told so');
  // the next visit enters the same scene without preparing it again; entering and leaving are the scene's own business
  await scenes.go('slow');
  await scenes.go('studio');
  assert.deepEqual(calls, ['prepare', 'shelve', 'enter', 'exit']);
});

test('trail scenery: release gives every buffer back once and keeps the scenery whole, and restore ends it', async () => {
  const { createScenery } = await import('../src/trail/scenery.js');
  const { buildScatter } = await import('../src/trail/scatter.js');
  const course = createCourse();
  // the plain look under a stand-in for the renderer: the stand-in ground and features, no textures
  const scenery = createScenery({ renderer: {}, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), course, scatter: buildScatter(course, { seed: course.seed }), tier: 'desktop', plain: true });
  for (const step of scenery.prepare()) void step;
  const freed = new Map();
  const sizes = new Map();
  scenery.group.traverse((o) => {
    if (!o.geometry || freed.has(o.geometry)) return;
    freed.set(o.geometry, 0);
    sizes.set(o.geometry, o.geometry.attributes.position.count);
    o.geometry.addEventListener('dispose', () => freed.set(o.geometry, freed.get(o.geometry) + 1));
  });
  assert.ok(freed.size > 3, `${freed.size} geometries in the plain scenery`);
  assert.equal(scenery.shelved, false);
  scenery.release();
  assert.equal(scenery.shelved, true);
  assert.ok([...freed.values()].every((n) => n === 1), 'every geometry was given back once');
  scenery.release();
  assert.ok([...freed.values()].every((n) => n === 1), 'and not again while it is away');
  for (const [geometry, count] of sizes) assert.equal(geometry.attributes.position.count, count, 'what the page holds is whole');
  assert.equal(scenery.group.children.length > 0, true);
  const progress = [...scenery.restore()];
  assert.equal(scenery.shelved, false);
  assert.ok(progress.every((v) => v >= 0 && v <= 1));
  scenery.dispose();
});

test('trail scenes: an address that names no scene is the studio, and the name leaves the address', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const calls = [];
  const location = { href: 'https://bike.test/bike/index.html?scene=moon&at=5&dpr=1', get search() { return new URL(this.href).search; } };
  const go = (kind) => (state, title, url) => {
    calls.push(`${kind} ${new URL(url).search}`);
    location.href = String(url);
  };
  globalThis.window = { location, history: { state: null, pushState: go('push'), replaceState: go('replace') }, addEventListener() {} };
  try {
    const { ctx, events, scenes } = fakeApp();
    const heard = [];
    for (const event of ['start', 'scene', 'error']) scenes.on(event, (data) => heard.push(`${event} ${data.name}`));
    assert.equal((await scenes.fromAddress()).name, 'studio');
    assert.deepEqual(calls, ['replace ?dpr=1'], 'the name and the options that came with it are gone, without a new history entry');
    assert.deepEqual(heard, []);
    assert.equal(events.length, 0);
    // the studio's own address asks for nothing
    assert.equal((await scenes.fromAddress()).name, 'studio');
    assert.equal(calls.length, 1);
    // a scene the address does name is gone to, and the address is left as it stands
    scenes.register('yard', () => ({
      name: 'yard', modes: null, terrain: ctx.studioTerrain, prepare: async () => {}, async enter() {}, exit() {},
      spawn: null, beforeStep() {}, pose: (state) => state, camera: () => false, present() {}, groundHeight: () => 0, groundRef: () => 0, quality: null, sink: null,
    }));
    location.href = 'https://bike.test/bike/index.html?dpr=1&scene=yard';
    assert.equal((await scenes.fromAddress()).name, 'yard');
    assert.equal(calls.length, 1);
    // leaving takes the name out of the address with a new entry, so Back returns
    await scenes.go('studio');
    assert.deepEqual(calls, ['replace ?dpr=1', 'push ?dpr=1']);
  } finally {
    if (had) Object.defineProperty(globalThis, 'window', had);
    else delete globalThis.window;
  }
});

test('trail scenes: an entry whose own work takes over 10 s starts the ride a tier down; a locked tier and a quick entry keep theirs', async () => {
  const { TIERS } = await import('../src/trail/tiers.js');
  const real = performance.now;
  // a device a few hundred times slower at the scene's work: the clock the pacers read runs that much faster while the trail loads
  const slowly = async (work) => {
    const t0 = real.call(performance);
    performance.now = () => t0 + (real.call(performance) - t0) * 400;
    try {
      return await work();
    } finally {
      performance.now = real;
    }
  };

  const quick = fakeApp();
  const before = lookOf(quick.ctx);
  const trail = await quick.scenes.go('trail');
  assert.ok(quick.ctx.app.trail.timings.own < 10000, `own work ${quick.ctx.app.trail.timings.own.toFixed(0)} ms`);
  assert.deepEqual([quick.ctx.app.trail.stats.tier, trail.quality.tier, trail.quality.rung], ['desktop', 'desktop', 0]);
  await quick.scenes.go('studio');

  const slow = fakeApp();
  const slowTrail = await slowly(() => slow.scenes.go('trail'));
  const { timings, stats } = slow.ctx.app.trail;
  assert.ok(timings.own > 10000, `own work ${timings.own.toFixed(0)} ms`);
  assert.equal(stats.tier, 'phone');
  assert.equal(slowTrail.quality.tier, 'phone');
  // node has no screen: the pixel ratio is 1
  assert.deepEqual(slowTrail.quality.state, { tier: 'phone', ...TIERS.phone, pixelRatio: 1 });
  // what the step settled on is in force: the shadow map of the phone tier
  assert.equal(slow.ctx.stage.sun.shadow.mapSize.x, TIERS.phone.shadow);
  await slow.scenes.go('studio');
  assert.equal(lookOf(slow.ctx), before, 'the studio is as it was');
  // the next entry builds nothing and keeps the tier it dropped to
  await slow.scenes.go('trail');
  assert.ok(slow.ctx.app.trail.timings.own < 10000);
  assert.equal(slow.ctx.app.trail.stats.tier, 'phone');
  await slow.scenes.go('studio');

  // a tier from the address locks the ladder, and a slow entry leaves it alone
  const locked = fakeApp();
  const lockedTrail = await slowly(() => locked.scenes.go('trail', { tier: 'desktop' }));
  assert.ok(locked.ctx.app.trail.timings.own > 10000);
  assert.deepEqual([locked.ctx.app.trail.stats.tier, lockedTrail.quality.tier, lockedTrail.quality.rung], ['desktop', 'desktop', 0]);
  await locked.scenes.go('studio');
});

test('trail bike shadow: one low mesh per body of the model, posed from the bodies and cast in the shadow pass only', async () => {
  const SPEC = await import('../src/spec.js');
  const { createBikeShadow } = await import('../src/trail/bike-shadow.js');
  const root = new THREE.Group();
  const bodies = {};
  for (const body of SPEC.BODIES) root.add((bodies[body.name] = new THREE.Group()));
  const proxy = createBikeShadow({ bike: { root, bodies } });
  assert.equal(proxy.calls, 10, 'every rigid body casts');
  assert.equal(proxy.group.children.length, proxy.calls);
  assert.equal(proxy.triangles, 984);
  assert.equal(proxy.group.visible, false, 'never in the picture');
  const box = new THREE.Box3();
  for (const mesh of proxy.group.children) {
    assert.equal(mesh.castShadow, true);
    assert.equal(mesh.matrixAutoUpdate, false);
    assert.ok(bodies[mesh.name.replace('trail-bike-shadow-', '')], `${mesh.name} belongs to a body`);
    box.setFromBufferAttribute(mesh.geometry.getAttribute('position'));
    for (const v of [box.min, box.max]) assert.ok(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) < 0.65, `${mesh.name} stays within the bike`);
  }
  // a wheel is a hoop of about the tyre's size in its own plane, thin across it
  for (const name of ['rearWheel', 'frontWheel']) {
    box.setFromBufferAttribute(proxy.group.getObjectByName(`trail-bike-shadow-${name}`).geometry.getAttribute('position'));
    assert.ok(box.max.x > 0.3 && box.max.x < 0.42 && box.max.y > 0.3 && box.max.y < 0.42 && box.max.z < 0.1, `${name}: ${box.max.toArray().map((x) => x.toFixed(2))}`);
  }
  // posed: each mesh takes its body's place in the world
  bodies.frame.position.set(1, 0.6, -2);
  bodies.frontWheel.position.set(1.6, 0.36, -2);
  bodies.frontWheel.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.2);
  root.position.set(5, 1, 0);
  root.updateMatrixWorld(true);
  proxy.update();
  for (const mesh of proxy.group.children) {
    const body = bodies[mesh.name.replace('trail-bike-shadow-', '')];
    assert.deepEqual(mesh.matrixWorld.elements, body.matrixWorld.elements, mesh.name);
  }
  proxy.show(true);
  assert.equal(proxy.group.visible, true, 'shown for the shadow pass');
  proxy.show(false);
  assert.equal(proxy.group.visible, false);
  // a model without some bodies casts what it has
  assert.equal(createBikeShadow({ bike: { root, bodies: { frame: bodies.frame } } }).calls, 1);
  assert.equal(createBikeShadow({ bike: null }).calls, 0);
  // release gives the buffers back and keeps the meshes; dispose lets go of all
  proxy.release();
  assert.equal(proxy.group.children.length, 10);
  proxy.dispose();
  assert.equal(proxy.group.children.length, 0);
  assert.equal(proxy.calls, 0);
});

test('trail scenes: a blow across the riding bike puts it down, drawn as a fall onto its side, and the ride goes on from the station behind', async (t) => {
  const { ctx, scenes } = fakeApp();
  const { sim, app, space } = ctx;
  const own = sim.applyImpulse;
  const trail = await scenes.go('trail', { at: 114, tier: 'desktop' });
  const { session } = app.trail;
  const state = { poses: sim.poses, time: 0, dt: 0 };
  const anchor = new THREE.Vector3();
  const where = () => 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
  const crashes = [];
  session.on('crash', (e) => crashes.push(e));
  for (let i = 0; i < 1200 && !(session.phase === 'riding' && where() > 125); i++) loop(ctx, trail, state, anchor);
  assert.ok(where() > 125, 'the bike rides past 125 m');
  // 60 N s across the saddle is 0.63 m/s for bike and rider: ridden out; 150 N s along the trail is the physics' alone
  sim.applyImpulse('frame', [0, 0.5, 0], [0, 0, 60]);
  sim.applyImpulse('frame', [0, 0.5, 0], [-150, 0, 0]);
  assert.equal(crashes.length, 0);
  for (let i = 0; i < 30; i++) loop(ctx, trail, state, anchor);
  assert.equal(session.phase, 'riding');
  assert.ok(Math.abs(space.lean) < 0.6, `the bike leans ${space.lean} rad`);
  // 120 N s across, to the bike's left: 1.26 m/s
  sim.applyImpulse('frame', [0, 0.5, 0], [0, 0, -120]);
  assert.deepEqual(crashes.map((e) => e.reason), ['knock']);
  const FALLEN = (65 * Math.PI) / 180;
  let down = -1;
  let widest = 0;
  for (let i = 0; i < 72; i++) {
    loop(ctx, trail, state, anchor);
    widest = Math.max(widest, Math.abs(space.lean));
    assert.ok(space.lean < 0.6, `frame ${i}: the bike falls to its left, lean ${space.lean}`);
    if (down < 0 && space.lean <= -FALLEN + 1e-9) down = (i + 1) * FRAME_DT;
  }
  t.diagnostic(`on its side ${down.toFixed(2)} s after the blow`);
  assert.ok(down > 0.2 && down < 1, `on its side after ${down} s`);
  assert.ok(widest <= FALLEN + 1e-9, `it lies at ${widest} rad and no further`);
  for (let i = 0; i < 600 && session.phase !== 'riding'; i++) loop(ctx, trail, state, anchor);
  assert.equal(session.phase, 'riding');
  assert.ok(where() < 125, `respawned behind, at ${where().toFixed(1)} m`);
  loop(ctx, trail, state, anchor);
  assert.ok(Math.abs(space.lean) <= (32 * Math.PI) / 180 + 1e-9, `upright again after the respawn, lean ${space.lean}`);
  await scenes.go('studio');
  assert.equal(sim.applyImpulse, own, 'the studio gets the sim as it was');
});

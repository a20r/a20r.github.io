// How the dog moves: planted paws stay put and on the ground, the legs keep their joints, nothing snaps at a change of gait, at any frame time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createCourse } from '../src/trail/course.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession } from '../src/trail/session.js';
import { createPose as createBikePose } from '../src/trail/pose.js';
import { buildScatter } from '../src/trail/scatter.js';
import { evaluate } from '../src/trail/shots.js';
import { createFollow } from '../src/trail/dog/follow.js';
import { BONES, createSkeleton, createPose, pointsFor, poseWorld } from '../src/trail/dog/skeleton.js';
import { createGait, FOLLOW, GAIT, LEGS } from '../src/trail/dog/gait.js';
import { createGaze } from '../src/trail/dog/gaze.js';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const DT = 1 / 60;
const LEDGE = 540;
const DRIFT = 0.02; // m a planted paw may move, the owner's limit
const QUIET = { ...FOLLOW, joy: { every: [1e9, 1e9] } }; // her happy moments off, so a case is the same every time

const course = createCourse();
const skeleton = createSkeleton();
const points = pointsFor(skeleton.dims);
const ix = skeleton.index;
const PADS = ['frontPadL', 'frontPadR', 'hindPadL', 'hindPadR'];
const LEG_BONES = [['upperArmL', 'forearmL', 'frontPawL'], ['upperArmR', 'forearmR', 'frontPawR'], ['thighL', 'shankL', 'hindPawL'], ['thighR', 'shankR', 'hindPawR']];
const FULL = [skeleton.lengths.upperArm + skeleton.lengths.forearm, skeleton.lengths.thigh + skeleton.lengths.shank];

const turned = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const zTurn = (q, b) => 2 * Math.atan2(q[b * 4 + 2], q[b * 4 + 3]);
const deg = (r) => (r * 180) / Math.PI;
const mm = (m) => `${(m * 1000).toFixed(1)} mm`;

// Per frame: how far her hips, withers and head are, at the most, from the middle of the places they have the frame before and the frame after.
const jolts = (w) => {
  const last = [];
  return () => {
    const pw = poseWorld(skeleton, w.pose), m = w.gait.world;
    const at = ['pelvis', 'chest', 'head'].map((n) => pw.wp[ix[n]]).map((p) => [0, 1, 2].map((c) => m[c] * p[0] + m[4 + c] * p[1] + m[8 + c] * p[2] + m[12 + c]));
    last.push(at);
    if (last.length < 3) return 0;
    const [a, b] = last.splice(0, 1).concat(last);
    return Math.max(...at.map((p, i) => Math.hypot(...p.map((x, c) => (a[i][c] + x) / 2 - b[i][c]))));
  };
};

// Her legs as a pose has them: each from its elbow or stifle by way of the wrist or the hock to its pad.
const legsOf = (pw) => LEG_BONES.map(([, lower, paw], k) => {
  const pt = points[PADS[k]], o = turned(pw.wq[ix[pt.bone]], pt.p);
  return [pw.wp[ix[lower]], pw.wp[ix[paw]], pw.wp[ix[pt.bone]].map((x, i) => x + o[i])];
});
// m from the middle of a forearm, a fore paw, a shank and a hind paw to its skin, as the figure's own test measures them
const THICK = [[0.0178, 0.0148], [0.0148, 0.0129]];
const between = (p1, q1, p2, q2) => {
  const d1 = q1.map((x, i) => x - p1[i]), d2 = q2.map((x, i) => x - p2[i]), r = p1.map((x, i) => x - p2[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (x) => Math.min(Math.max(x, 0), 1);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-12 ? unit((b * f - c * e) / den) : 0, u = (b * s + f) / e;
  if (u < 0) { u = 0; s = unit(-c / a); } else if (u > 1) { u = 1; s = unit((b - c) / a); }
  return Math.hypot(...r.map((x, i) => x + d1[i] * s - d2[i] * u));
};
// How far the skin of one leg is inside that of another, the deepest of them, and whose they are.
const crossing = (legs) => {
  let deep = -1, who = '';
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      for (let i = 0; i < 4; i++) {
        const d = THICK[a >> 1][i & 1] + THICK[b >> 1][i >> 1] - between(legs[a][i & 1], legs[a][(i & 1) + 1], legs[b][i >> 1], legs[b][(i >> 1) + 1]);
        if (d > deep) {
          deep = d;
          who = `${LEGS[a]} and ${LEGS[b]}`;
        }
      }
    }
  }
  return { deep, who };
};
// How far a forearm leans to the side against her chest, or a shank against her pelvis: the most of the four, radians.
const leaning = (pw, legs) => Math.max(...legs.map(([knee, ankle], k) => {
  const q = pw.wq[ix[k > 1 ? 'pelvis' : 'chest']], v = turned([-q[0], -q[1], -q[2], q[3]], ankle.map((x, i) => x - knee[i]));
  return Math.asin(Math.abs(v[2]) / Math.hypot(...v));
}));

// The follower and the gait behind a scripted bike: at(t) gives { s, speed } and, if not riding, the phase.
function behind(at, { ground = null, tune = QUIET, seed = 1, from = 0, gait: own = null } = {}) {
  const dog = createFollow({ course, tune, ground });
  const gait = createGait({ skeleton, surface: dog.surface, course, seed, tune: own });
  const pose = createPose(skeleton);
  const bike = { s: 0, speed: 0, phase: 'riding', lean: 0, air: false };
  const w = { dog, st: dog.state, gait, pose, bike, time: from };
  const put = (t) => {
    const b = at(t);
    Object.assign(bike, { s: b.s, speed: b.speed, phase: b.phase || 'riding' });
  };
  put(from);
  dog.place(bike);
  w.m = meter(w);
  w.frame = (dt = DT) => {
    w.time += dt;
    put(w.time);
    dog.update(dt, bike);
    // (what a case has her look at, in place of the follower's own looks)
    if (w.sees) w.sees();
    gait.update(dt, dog.state, pose);
    w.m.sample(dt);
  };
  w.run = (seconds, dt = DT, each = null) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      w.frame(dt);
      if (each) each(w);
    }
  };
  return w;
}

const steady = (v, s0 = 100) => (t) => ({ s: s0 + v * t, speed: v });
// how far a series rises and falls within `seconds`, on average over the run
const within = (a, seconds) => {
  const n = Math.round(seconds / DT);
  let sum = 0, count = 0;
  for (let i = 0; i + n <= a.length; i += n) {
    const part = a.slice(i, i + n);
    sum += Math.max(...part) - Math.min(...part);
    count++;
  }
  return sum / count;
};
const flat = () => 0;
const tilt = (grade) => (s) => grade * (s - 100);
const stopping = (t) => (t < 4 ? { s: 100 + 7 * t, speed: 7 } : t < 6 ? { s: 128 + 7 * (t - 4) - 1.75 * (t - 4) ** 2, speed: 7 - 3.5 * (t - 4) } : { s: 135, speed: 0, phase: 'settling' });
// a gallop long enough to leave her panting, then a stop
const winded = (t) => (t < 16 ? { s: 100 + 7 * t, speed: 7 } : t < 18 ? { s: 212 + 7 * (t - 16) - 1.75 * (t - 16) ** 2, speed: 7 - 3.5 * (t - 16) } : { s: 219, speed: 0, phase: 'settling' });
const starting = (t) => (t < 6 ? { s: 100, speed: 0, phase: 'settling' } : t < 9 ? { s: 100 + (7 / 6) * (t - 6) ** 2, speed: (7 / 3) * (t - 6) } : { s: 110.5 + 7 * (t - 9), speed: 7 });

// What every frame of any run is measured for. World metres, radians, seconds.
function meter(w) {
  const { st, pose, gait, dog } = w;
  const J = gait.tune.joint;
  const sd = [0, 0], g3 = new Float64Array(3);
  const m = {
    frames: 0, bad: 0, drift: 0, under: 0, off: 0, limit: 0, stretch: 0, speed: 0, change: 0, spring: 0, where: {},
    upper: [[0, 0], [0, 0]], downs: [0, 0, 0, 0, 0], duty: [0, 0, 0, 0], pairs: 0, eye: [Infinity, -Infinity], chest: [Infinity, -Infinity], eyes: [], chests: [], changes: [], lastChange: -9, since: 0,
  };
  const note = (key, value, extra = '') => {
    if (value > m[key]) {
      m[key] = value;
      m.where[key] = `${w.time.toFixed(2)} s, ${st.s.toFixed(1)} m, ${st.mode}${extra}`;
    }
  };
  const planted = [null, null, null, null];
  let prevQ = null, placed = -1, mode = '';
  m.sample = (dt) => {
    m.frames++;
    for (const a of [pose.q, pose.p, pose.tongue, gait.feet, gait.eye, gait.world, gait.springs]) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) m.bad++;
    for (let b = 0; b < skeleton.count; b++) {
      const o = b * 4;
      if (Math.abs(Math.hypot(pose.q[o], pose.q[o + 1], pose.q[o + 2], pose.q[o + 3]) - 1) > 1e-6) m.bad++;
    }
    if (st.mode !== mode) {
      if (mode) m.changes.push(`${mode}>${st.mode}`);
      mode = st.mode;
      m.lastChange = w.time;
    }
    const fresh = st.placed !== placed;
    placed = st.placed;
    const pw = poseWorld(skeleton, pose);
    const c = Math.cos(st.heading), s = Math.sin(st.heading);
    const sitting = st.mode === 'sit' || st.last === 'sit';
    let down = 0;
    for (let k = 0; k < 4; k++) {
      const hind = k > 1;
      const pt = points[PADS[k]];
      const b = ix[pt.bone];
      const o = turned(pw.wq[b], pt.p);
      const f = [pw.wp[b][0] + o[0], pw.wp[b][1] + o[1], pw.wp[b][2] + o[2]];
      const pad = [st.x + f[0] * c + f[2] * s, st.y + f[1], st.z - f[0] * s + f[2] * c];
      if (gait.down[k]) {
        down++;
        m.duty[k]++;
      }
      // while the pad lies flat on its print, before the paw rolls over its toes: where the skeleton has it against where the gait says it is, and against where it first stood
      if (gait.feet[k * 4 + 3] === 1) {
        note('off', Math.hypot(pad[0] - gait.feet[k * 4], pad[1] - gait.feet[k * 4 + 1], pad[2] - gait.feet[k * 4 + 2]), ` leg ${k}`);
        const from = planted[k], went = from ? Math.hypot(pad[0] - from[0], pad[1] - from[1], pad[2] - from[2]) : 0;
        // (a hitch can hold the end of one stance and the start of the next, a stride on)
        const next = dt > 0.1 && Math.abs(went - st.stride) < 0.15 * st.stride;
        if (!from || fresh || next) planted[k] = pad;
        else note('drift', went, ` leg ${k}`);
      } else planted[k] = null;
      if (!(hind && sitting)) {
        course.fromWorld(pad[0], pad[2], sd, st.s);
        dog.surface(sd[0], sd[1], g3);
        note('under', g3[0] - pad[1], ` leg ${k}`);
        const knee = zTurn(pose.q, ix[LEG_BONES[k][1]]), paw = zTurn(pose.q, ix[LEG_BONES[k][2]]);
        const [lo1, hi1] = hind ? J.stifle : J.elbow;
        const [lo2, hi2] = hind ? J.hock : [-J.wrist[1], -J.wrist[0]];
        note('limit', Math.max(lo1 - knee, knee - hi1, lo2 - paw, paw - hi2), ` leg ${k} knee ${knee.toFixed(2)} paw ${paw.toFixed(2)}`);
        const up = pw.wp[ix[LEG_BONES[k][0]]], lo = pw.wp[ix[LEG_BONES[k][2]]];
        note('stretch', Math.hypot(lo[0] - up[0], lo[1] - up[1], lo[2] - up[2]) / FULL[k >> 1], ` leg ${k}`);
        // the upper bone's turn from rest against the bone it hangs from
        const b0 = ix[LEG_BONES[k][0]], par = skeleton.bones[b0].parentIndex;
        const a = 2 * Math.atan2(pw.wq[b0][2], pw.wq[b0][3]) - 2 * Math.atan2(pw.wq[par][2], pw.wq[par][3]);
        const turn = Math.atan2(Math.sin(a), Math.cos(a));
        const r = m.upper[k >> 1];
        r[0] = Math.min(r[0], turn);
        r[1] = Math.max(r[1], turn);
      }
    }
    m.downs[down]++;
    if (gait.down[0] === gait.down[3]) m.pairs++;
    if (prevQ && !fresh && dt > 0 && dt < 0.1) {
      for (let b = 0; b < skeleton.count; b++) {
        const o = b * 4;
        const dot = Math.abs(prevQ[o] * pose.q[o] + prevQ[o + 1] * pose.q[o + 1] + prevQ[o + 2] * pose.q[o + 2] + prevQ[o + 3] * pose.q[o + 3]);
        const sp = (2 * Math.acos(Math.min(1, dot))) / dt;
        note('speed', sp, ` ${skeleton.bones[b].name}`);
        if (w.time - m.lastChange < 0.3) note('change', sp, ` ${skeleton.bones[b].name}`);
      }
    }
    prevQ = Float64Array.from(pose.q);
    for (let i = 0; i < gait.springs.length; i++) note('spring', Math.abs(gait.springs[i]), ` spring ${i}`);
    if (w.time >= m.since) {
      const e = gait.eye[1] - st.y, ch = pw.wp[ix.chest][1];
      m.eye = [Math.min(m.eye[0], e), Math.max(m.eye[1], e)];
      m.chest = [Math.min(m.chest[0], ch), Math.max(m.chest[1], ch)];
      m.eyes.push(e);
      m.chests.push(ch);
    }
  };
  // what holds on any ground at any gait
  m.check = (what, { drift = DRIFT, under = 0.002, speed = 100 } = {}) => {
    assert.equal(m.bad, 0, `${what}: every number finite, every turn a unit quaternion`);
    assert.ok(m.drift <= drift, `${what}: a planted paw moved ${mm(m.drift)} (${m.where.drift})`);
    assert.ok(m.off <= drift, `${what}: a planted pad is ${mm(m.off)} from where the gait has it (${m.where.off})`);
    assert.ok(m.under <= under, `${what}: a pad ${mm(m.under)} under the ground (${m.where.under})`);
    assert.ok(m.limit <= 1e-3, `${what}: a joint ${m.limit.toFixed(3)} rad past its limit (${m.where.limit})`);
    assert.ok(m.stretch <= 0.99, `${what}: a leg stretched to ${(100 * m.stretch).toFixed(1)} % of its length (${m.where.stretch})`);
    assert.ok(m.upper[0][0] >= J.upperArm[0] - J.planted - 0.02 && m.upper[0][1] <= J.upperArm[1] + J.planted + 0.02, `${what}: upper arm ${deg(m.upper[0][0]).toFixed(0)} to ${deg(m.upper[0][1]).toFixed(0)} deg`);
    assert.ok(m.upper[1][0] >= J.thigh[0] - J.planted - 0.02 && m.upper[1][1] <= J.thigh[1] + J.planted + 0.02, `${what}: thigh ${deg(m.upper[1][0]).toFixed(0)} to ${deg(m.upper[1][1]).toFixed(0)} deg`);
    assert.ok(m.speed <= speed, `${what}: a joint at ${m.speed.toFixed(0)} rad/s (${m.where.speed})`);
    assert.ok(m.change <= speed, `${what}: a joint at ${m.change.toFixed(0)} rad/s by a change of gait (${m.where.change})`);
    assert.ok(m.spring <= 2, `${what}: a spring at ${m.spring.toFixed(2)} (${m.where.spring})`);
  };
  m.line = () => `drift ${mm(m.drift)}, under ${mm(m.under)}, stretch ${(100 * m.stretch).toFixed(1)} %, upper arm ${deg(m.upper[0][0]).toFixed(0)} to ${deg(m.upper[0][1]).toFixed(0)} deg, thigh ${deg(m.upper[1][0]).toFixed(0)} to ${deg(m.upper[1][1]).toFixed(0)} deg, joints ${m.speed.toFixed(0)} rad/s (${m.change.toFixed(0)} by a change), springs ${m.spring.toFixed(2)}`;
  return m;
}

// ------------------------------------------------------------------ the interface

test('trail dog gait: the factory, the pose it writes and the outputs for the wiring', () => {
  assert.deepEqual(LEGS, ['frontL', 'frontR', 'hindL', 'hindR']);
  assert.deepEqual(GAIT.beat[2], [0.5, 0, 0, 0.5], 'the trot lands diagonal pairs together');
  const w = behind(steady(7), { ground: flat });
  assert.deepEqual(Object.keys(w.gait).sort(), ['down', 'eye', 'feet', 'reset', 'sight', 'springs', 'tune', 'update', 'world'].sort());
  assert.equal(w.gait.update(DT, w.st, w.pose), w.pose, 'update returns the pose it was given');
  assert.equal(w.pose.q.length, BONES.length * 4);
  assert.equal(w.gait.world.length, 16);
  assert.equal(w.gait.feet.length, 16);
  assert.equal(w.gait.eye.length, 3);
  w.run(2);
  // the figure stands at the follower's place, turned by its heading about +Y only
  const m = w.gait.world, c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
  for (const [i, v] of [[0, c], [1, 0], [2, -s], [3, 0], [4, 0], [5, 1], [6, 0], [7, 0], [8, s], [9, 0], [10, c], [11, 0], [12, w.st.x], [13, w.st.y], [14, w.st.z], [15, 1]]) assert.ok(Math.abs(m[i] - v) < 1e-12, `world[${i}]`);
  // the eye point sits in her head, over the ground in front of her shoulders
  const e = w.gait.eye;
  const ahead = (e[0] - w.st.x) * c - (e[2] - w.st.z) * s;
  assert.ok(ahead > 0.15 && ahead < 0.45 && e[1] - w.st.y > 0.2 && e[1] - w.st.y < 0.45, `eye ${ahead.toFixed(2)} m ahead, ${(e[1] - w.st.y).toFixed(2)} m up`);
  // a tune of the caller's goes over the defaults key by key
  const g = createGait({ skeleton, tune: { tail: { wag: [0.1, 0.1, 0.1, 0.8] } } });
  assert.deepEqual(g.tune.tail.wag, [0.1, 0.1, 0.1, 0.8]);
  assert.deepEqual(g.tune.tail.rate, GAIT.tail.rate);
  assert.deepEqual(g.tune.duty, GAIT.duty);
});

// ------------------------------------------------------------------ hand-made cases

test('trail dog gait: a gallop on flat ground at 5, 7 and 9 m/s keeps its paws planted, its joints whole and has both flights', (t) => {
  for (const v of [5, 7, 9]) {
    const w = behind(steady(v), { ground: flat });
    w.m.since = 4;
    w.run(8);
    const m = w.m;
    const what = `gallop ${v} m/s`;
    assert.equal(w.st.mode, 'gallop', what);
    m.check(what, { drift: 0.002, under: 0.001, speed: 90 });
    // rotary gallop: no more than two paws down at once for long, and a share of every stride with none
    assert.ok(m.downs[0] / m.frames > 0.1, `${what}: in the air ${(100 * m.downs[0] / m.frames).toFixed(0)} % of the time`);
    assert.equal(m.downs[4], 0, `${what}: never all four paws down`);
    // a small dog stands on each paw for a quarter of a stride at 5 m/s and a fifth at 7; here a paw counts as up from when it lets go, a little before its toes leave the ground
    const share = m.duty.reduce((sum, d) => sum + d, 0) / 4 / m.frames, [stands, flies] = { 5: [0.215, 0.24], 7: [0.165, 0.39], 9: [0.13, 0.5] }[v];
    assert.ok(share > stands && m.downs[0] / m.frames < flies, `${what}: each paw down for ${share.toFixed(3)} of a stride, none for ${(m.downs[0] / m.frames).toFixed(3)}`);
    for (let k = 0; k < 4; k++) assert.ok(m.duty[k] / m.frames > 0.08 && m.duty[k] / m.frames < 0.4, `${what}: ${LEGS[k]} down ${(100 * m.duty[k] / m.frames).toFixed(0)} % of the time`);
    // her head rides steadier than her chest: within a stride, for over the whole run it also turns to what she looks at
    const eye = within(m.eyes, 0.2), chest = within(m.chests, 0.2);
    assert.ok(eye < 0.03 && eye < chest, `${what}: her eye rises and falls ${mm(eye)}, her chest ${mm(chest)}`);
    t.diagnostic(`${what}: ${m.line()}; eye ${mm(eye)}, chest ${mm(chest)}; in the air ${(100 * m.downs[0] / m.frames).toFixed(0)} %, each paw down for ${share.toFixed(3)} of a stride`);
  }
});

test('trail dog gait: a trot moves diagonal pairs together and a walk always has two paws or more on the ground', (t) => {
  const trot = behind(steady(2.2), { ground: flat });
  trot.run(2);
  const from = trot.m.frames, pairs = trot.m.pairs;
  trot.run(6);
  assert.equal(trot.st.mode, 'trot');
  trot.m.check('trot 2.2 m/s', { drift: 0.002, under: 0.001, speed: 60 });
  const together = (trot.m.pairs - pairs) / (trot.m.frames - from);
  assert.ok(together > 0.85, `trot: left fore and right hind are down or up together ${(100 * together).toFixed(0)} % of the time`);
  t.diagnostic(`trot: ${trot.m.line()}; diagonal pair together ${(100 * together).toFixed(0)} %`);

  const walk = behind(steady(0.7), { ground: flat });
  walk.run(3);
  const before = [...walk.m.downs];
  walk.run(6);
  assert.equal(walk.st.mode, 'walk');
  walk.m.check('walk 0.7 m/s', { drift: 0.002, under: 0.001, speed: 60 });
  const d = walk.m.downs.map((n, i) => n - before[i]);
  assert.equal(d[0] + d[1], 0, `walk: fewer than two paws down in ${d[0] + d[1]} frames`);
  // a brisk walk: each paw down for about six tenths of a stride, so two paws and three paws by turns
  const mean = (2 * d[2] + 3 * d[3] + 4 * d[4]) / (d[2] + d[3] + d[4]);
  assert.ok(mean > 2.2 && mean < 3.2 && d[3] > 0, `walk: ${mean.toFixed(2)} paws down on average, three down in ${d[3]} frames`);
  t.diagnostic(`walk: ${walk.m.line()}; paws down 2/3/4: ${d[2]}/${d[3]}/${d[4]} frames`);
});

test('trail dog gait: uphill and downhill her body lies along the slope and her paws stay on it', (t) => {
  for (const [grade, v] of [[0.15, 6], [-0.2, 7], [0.15, 2.2]]) {
    const w = behind(steady(v), { ground: tilt(grade) });
    w.run(3);
    let pitch = 0, n = 0;
    w.run(4, DT, () => {
      const pw = poseWorld(skeleton, w.pose);
      const sh = pw.wp[ix.chest], hip = pw.wp[ix.pelvis];
      pitch += Math.atan2(sh[1] - hip[1], sh[0] - hip[0]);
      n++;
    });
    const what = `${grade > 0 ? 'up' : 'down'} ${Math.abs(grade * 100)} % at ${v} m/s`;
    w.m.check(what, { drift: 0.003, under: 0.002, speed: 95 });
    const level = behind(steady(v), { ground: flat });
    level.run(3);
    let base = 0;
    level.run(4, DT, () => {
      const pw = poseWorld(skeleton, level.pose);
      base += Math.atan2(pw.wp[ix.chest][1] - pw.wp[ix.pelvis][1], pw.wp[ix.chest][0] - pw.wp[ix.pelvis][0]);
    });
    const lies = pitch / n - base / n;
    assert.ok(Math.abs(lies - Math.atan(grade)) < 0.05, `${what}: her back lies ${deg(lies).toFixed(1)} deg from level, the ground ${deg(Math.atan(grade)).toFixed(1)}`);
    t.diagnostic(`${what}: ${w.m.line()}; back ${deg(lies).toFixed(1)} deg, ground ${deg(Math.atan(grade)).toFixed(1)} deg`);
  }
});

test('trail dog gait: a stop from a gallop ends in a sit, and a start gets her up, with no snap at any change of gait', (t) => {
  const stop = behind(stopping, { ground: flat });
  stop.run(3);
  const high = stop.pose.p[1];
  stop.run(9);
  assert.equal(stop.st.mode, 'sit');
  assert.ok(['gallop>trot', 'trot>walk', 'walk>stand', 'stand>sit'].every((c) => stop.m.changes.includes(c)), `the stop went ${stop.m.changes.join(' ')}`);
  stop.m.check('a stop', { drift: 0.005, under: 0.001, speed: 90 });
  // sitting: hips down, front paws on the ground under her, and the hind paws on it with their whole sole, from the hock on
  assert.ok(stop.pose.p[1] < 0.6 * high, `hips at ${stop.pose.p[1].toFixed(3)} m sitting, ${high.toFixed(3)} m running`);
  assert.equal(stop.gait.feet[11] + stop.gait.feet[15], 2);
  t.diagnostic(`stop: ${stop.m.changes.join(' ')}; ${stop.m.line()}`);

  const start = behind(starting, { ground: flat });
  start.run(5);
  assert.equal(start.st.mode, 'sit');
  const low = start.pose.p[1];
  start.run(7);
  assert.equal(start.st.mode, 'gallop');
  assert.ok(['sit>stand', 'stand>walk', 'walk>trot', 'trot>gallop'].every((c) => start.m.changes.includes(c)), `the start went ${start.m.changes.join(' ')}`);
  start.m.check('a start', { drift: 0.005, under: 0.001, speed: 90 });
  assert.ok(start.pose.p[1] > 1.6 * low, `hips at ${start.pose.p[1].toFixed(3)} m running, ${low.toFixed(3)} m sitting`);
  t.diagnostic(`start: ${start.m.changes.join(' ')}; ${start.m.line()}`);
});

test('trail dog gait: waiting in a sit after a long run she pants until she has cooled down, then keeps her mouth shut; she swallows and taps her front paws now and then, by her seed', (t) => {
  const count = (seed) => {
    const w = behind(winded, { ground: flat, seed });
    w.run(20.5);
    let taps = 0, swallows = 0, was = [1, 1], jaw = 1, open = 0, n = 0, late = 0;
    const times = [];
    w.run(50, DT, () => {
      for (let k = 0; k < 2; k++) {
        const d = w.gait.feet[k * 4 + 3];
        if (was[k] && !d) {
          taps++;
          times.push(w.time.toFixed(2));
        }
        was[k] = d;
      }
      const j = w.gait.springs[13];
      if (jaw > 0.3 && j <= 0.3) swallows++;
      jaw = j;
      if (n < 15 / DT) open += w.pose.tongue[0] * (DT / 15);
      if (n > 35 / DT) late = Math.max(late, j);
      n++;
    });
    assert.equal(w.st.mode, 'sit');
    w.m.check(`waiting, seed ${seed}`, { drift: 0.005, under: 0.001, speed: 90 });
    return { taps, swallows, late, tongue: open, times: times.join(' ') };
  };
  const a = count(1), b = count(1), c = count(7);
  assert.deepEqual(a, b, 'the same seed waits the same way');
  assert.notEqual(a.times, c.times, 'another seed taps at other times');
  // rare: a fit of three or four taps or two and a handful of swallows in 50 s
  assert.ok(a.taps + c.taps >= 3 && Math.max(a.taps, c.taps) <= 8, `${a.taps} and ${c.taps} taps in 50 s`);
  assert.ok(a.swallows >= 2 && a.swallows <= 8, `her mouth shuts ${a.swallows} times in 50 s`);
  assert.ok(a.tongue > 0.6, `her tongue is out ${(100 * a.tongue).toFixed(0)} % of the first 15 s`);
  assert.ok(a.late < 0.03, `cooled down she opens her mouth by ${a.late.toFixed(3)}`);
  t.diagnostic(`50 s waiting: ${a.taps} taps, ${a.swallows} swallows, tongue out ${(100 * a.tongue).toFixed(0)} % of the first 15 s`);
});

test('trail dog gait: she sets out with her mouth shut; warm from a run her tongue is out at a trot and at a gallop and its blade hangs, moving with her breath and never flapping', (t) => {
  const cool = behind(steady(2.2), { ground: flat });
  let shut = 0;
  cool.run(8, DT, () => { shut = Math.max(shut, cool.gait.springs[13]); });
  assert.ok(shut < 0.03, `at a trot, not warm yet, she opens her mouth by ${shut.toFixed(3)}`);
  for (const [name, v] of [['trot', 2.2], ['gallop', 7]]) {
    const w = behind((t) => (t < 14 ? { s: 100 + 7 * t, speed: 7 } : { s: 198 + v * (t - 14), speed: v }), { ground: flat });
    const b = ix.tongue2 * 4;
    w.run(18);
    let lo = Infinity, hi = -Infinity, out = Infinity, open = 0, n = 0;
    w.run(4, DT, () => {
      // the blade's turn from the way it hangs in the figure as made
      const a = 2 * Math.acos(Math.min(1, Math.abs(w.pose.q[b + 3])));
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
      out = Math.min(out, w.pose.tongue[0]);
      open += w.gait.springs[13];
      n++;
    });
    assert.ok(out > 0.9, `at a ${name} her tongue is out ${out.toFixed(2)} at least`);
    assert.ok(open / n > 0.45, `at a ${name} her jaw is ${(open / n).toFixed(2)} open`);
    assert.ok(hi < 0.6, `at a ${name} the blade turns ${hi.toFixed(2)} rad from its hang at most: it never lies straight out`);
    assert.ok(hi - lo > 0.02, `at a ${name} the blade moves ${(hi - lo).toFixed(3)} rad with her breath`);
    t.diagnostic(`${name}: jaw ${(open / n).toFixed(2)} open, tongue ${out.toFixed(2)} out at least, blade ${lo.toFixed(2)} to ${hi.toFixed(2)} rad from its hang`);
  }
});

test('trail dog gait: the leap down the ledge has every paw off the ground and lands without a slide and without a jolt', (t) => {
  const w = behind(steady(7, LEDGE - 25)), jolt = jolts(w), lands = [0, 0];
  let air = 0, held = 0, hard = 0, when = 0, long = 9, off = 0;
  w.run(6, DT, () => {
    const j = jolt(), pw = poseWorld(skeleton, w.pose), legs = legsOf(pw);
    // m from her hips to her hind pads in the air, and when her fore and her hind paws land after it
    if (w.st.leap.on) {
      off = w.time;
      for (const k of [2, 3]) long = Math.min(long, Math.hypot(...legs[k][2].map((x, c) => x - pw.wp[ix[LEG_BONES[k][0]]][c])));
    } else if (off) for (const g of [0, 1]) if (!lands[g] && (w.gait.down[g * 2] || w.gait.down[g * 2 + 1])) lands[g] = w.time;
    if (j > hard) {
      hard = j;
      when = w.time;
    }
    if (!w.st.leap.on) return;
    air++;
    if (w.gait.feet[3] + w.gait.feet[7] + w.gait.feet[11] + w.gait.feet[15] > 0 && w.st.leap.t > 0.08) held++;
  });
  assert.equal(w.st.leap.count, 1);
  assert.ok(air > 15, `${air} frames in the air`);
  assert.equal(held, 0, 'no paw counted as planted once she has left the lip');
  // the drawn ground of the trail: its small stones round a pad's edge by a millimetre or two
  w.m.check('the leap', { under: 0.004 });
  assert.ok(w.m.downs[0] > air - 6);
  assert.ok(hard < 0.012, `a jolt of ${mm(hard)} in a frame at ${when.toFixed(2)} s`);
  // she draws her hind legs in under her on the way, and has them down soon after the fore ones
  const after = lands[1] - lands[0], said = `her hind pads come to ${mm(long)} from her hips in the air and are down ${(1000 * after).toFixed(0)} ms after the fore ones`;
  assert.ok(long < 0.21 && after > 0 && after < 0.19, said);
  t.diagnostic(`leap: ${air} frames in the air; the hardest jolt ${mm(hard)} in a frame; ${said}; ${w.m.line()}`);
});

test('trail dog gait: a hitch of a quarter of a second and frames from 1/144 s to 1/12 s leave her whole', (t) => {
  const w = behind(steady(7), { ground: flat });
  w.run(3);
  w.frame(0.25);
  w.run(3);
  w.m.check('a hitch of 0.25 s', { drift: 0.002, under: 0.001, speed: 90 });
  t.diagnostic(`hitch: ${w.m.line()}`);
  // over the rock garden, where the ground is rough
  for (const dt of [1 / 144, 1 / 30, 1 / 20, 1 / 12]) {
    const r = behind(steady(6, 300));
    r.run(8, dt);
    r.m.check(`frames of 1/${Math.round(1 / dt)} s over the rocks`, { under: 0.004, speed: dt < DT ? 180 : 100 });
    t.diagnostic(`1/${Math.round(1 / dt)} s: ${r.m.line()}`);
  }
  // a paused frame holds the pose
  const before = Float64Array.from(w.pose.q);
  w.gait.update(0, w.st, w.pose);
  for (let i = 0; i < before.length; i++) assert.ok(Math.abs(before[i] - w.pose.q[i]) < 1e-9, `a frame of no time moved turn ${i}`);
});

// ------------------------------------------------------------------ head, mouth and all that swings

test('trail dog gait: her head turns to the point the follower gives, within its limits, and her mouth is open at a gallop', () => {
  const w = behind(stopping, { ground: flat });
  w.run(9);
  assert.equal(w.st.mode, 'sit');
  const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
  const nose = () => turned(poseWorld(skeleton, w.pose).wq[ix.head], [1, 0, 0]);
  // a point two metres to her left at the height of her head, then one to her right, then one behind her
  for (const [side, back] of [[-1, 0], [1, 0], [-1, 3]]) {
    const f = [0.2 - back, 0.3, 2 * side];
    w.st.look[0] = w.st.x + f[0] * c + f[2] * s;
    w.st.look[1] = w.st.y + f[1];
    w.st.look[2] = w.st.z - f[0] * s + f[2] * c;
    for (let i = 0; i < 90; i++) w.gait.update(DT, w.st, w.pose);
    const n = nose();
    const yaw = Math.atan2(n[2], n[0]);
    assert.ok(yaw * side > 0.6, `her nose points ${deg(yaw).toFixed(0)} deg to the ${side < 0 ? 'left' : 'right'}`);
    assert.ok(Math.abs(yaw) < 1.45, `her head turned ${deg(yaw).toFixed(0)} deg: no further than a dog's neck goes`);
    assert.ok(n[1] > -0.4 && n[1] < 0.75, `her nose pitched ${n[1].toFixed(2)}`);
  }
  const run = behind(steady(7), { ground: flat });
  run.run(14);
  let open = 0, n = 0, back = 0;
  run.run(2, DT, () => {
    open += run.gait.springs[13];
    back += run.gait.springs[3];
    n++;
  });
  assert.ok(open / n > 0.7 && run.pose.tongue[0] > 0.9, `jaw ${(open / n).toFixed(2)} open at a gallop, tongue ${run.pose.tongue[0].toFixed(2)} out`);
  assert.ok(back / n > 0.4, `her ears stream back ${(back / n).toFixed(2)} rad at a gallop`);
});

test('trail dog gait: her head keeps still while her eyes reach what she looks at, and comes after them when they do not: soon, not at once, and a little short of it', () => {
  const w = behind(stopping, { ground: flat, gait: { vary: { amount: 0 } } });
  w.run(9);
  const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
  // degrees her nose points to her right after so many s of looking at a point three metres off, at the height of her eyes
  const nose = (at, seconds) => {
    const e = Float64Array.from(w.gait.eye), x = 3 * Math.cos(at / 57.2958), z = 3 * Math.sin(at / 57.2958);
    w.st.look.set([e[0] + x * c + z * s, e[1], e[2] - x * s + z * c]);
    w.st.lookAt = 'rider';
    for (let i = 0; i < Math.round(seconds / DT); i++) w.gait.update(DT, w.st, w.pose);
    const n = turned(poseWorld(skeleton, w.pose).wq[ix.head], [1, 0, 0]);
    return deg(Math.atan2(n[2], n[0]));
  };
  nose(40, 2);
  const from = nose(0, 6);
  const near = nose(8, 2);
  assert.ok(Math.abs(near - from) < 1.5, `for a point 8 degrees aside her head turns ${(near - from).toFixed(1)}`);
  const soon = nose(50, 0.06), then = nose(50, 1.4);
  assert.ok(Math.abs(soon - near) < 1, `0.06 s after a point far aside comes up her head has turned ${(soon - near).toFixed(1)} degrees already`);
  assert.ok(then > 36 && then < 49, `it stops ${then.toFixed(0)} degrees round for a point at 50`);
});

test('trail dog gait: a small move of what she looks at stays with her eyes for good, and her head comes after one that is a strain for them', () => {
  // degrees her nose goes round in six seconds after a point she has looked at for six moves so far aside
  const comes = (by, kind = 'rider') => {
    const w = behind(stopping, { ground: flat, gait: { vary: { amount: 0 } } });
    w.run(9);
    const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading), nose = [];
    for (const at of [0, by]) {
      const e = Float64Array.from(w.gait.eye), x = 3 * Math.cos(at / 57.2958), z = 3 * Math.sin(at / 57.2958);
      w.st.look.set([e[0] + x * c + z * s, e[1], e[2] - x * s + z * c]);
      w.st.lookAt = kind;
      for (let i = 0; i < 6 / DT; i++) w.gait.update(DT, w.st, w.pose);
      const n = turned(poseWorld(skeleton, w.pose).wq[ix.head], [1, 0, 0]);
      nose.push(deg(Math.atan2(n[2], n[0])));
    }
    return nose[1] - nose[0];
  };
  for (const kind of ['rider', 'camera']) {
    for (const by of [4, 6, 8]) assert.ok(Math.abs(comes(by, kind)) < 1, `a point moves ${by} degrees: her head has come ${comes(by, kind).toFixed(1)} after it (${kind})`);
    assert.ok(comes(20, kind) > 10, `a point moves 20 degrees: her head has come ${comes(20, kind).toFixed(1)} after it (${kind})`);
  }
});

test('trail dog gait: her tail wags in bursts through a run and through a wait, and rides the stride at a gallop', (t) => {
  // the tail's second bone second by second: how far it sweeps from side to side, how often it turns back in the seconds it wags, how far it rises and falls
  const sweep = (w, seconds) => {
    const ys = [], ups = [];
    w.run(seconds, DT, () => {
      const v = turned(poseWorld(skeleton, w.pose).wq[ix.tail2], [-1, 0, 0]);
      ys.push(v[2]);
      ups.push(v[1]);
    });
    let wags = 0, rests = 0, turns = 0;
    for (let i = 60; i <= ys.length; i += 60) {
      const part = ys.slice(i - 60, i);
      const reach = Math.max(...part) - Math.min(...part);
      const mean = part.reduce((s, v) => s + v, 0) / 60;
      if (reach < 0.2) rests++;
      if (reach < 0.35) continue;
      wags++;
      for (let j = 1; j < 60; j++) if (part[j] > mean !== part[j - 1] > mean) turns++;
    }
    return { reach: Math.max(...ys) - Math.min(...ys), wags, rests, rate: turns / 2 / Math.max(1, wags), lift: within(ups, 0.2) };
  };
  const run = behind(steady(7), { ground: flat });
  run.run(3);
  const a = sweep(run, 24);
  assert.ok(a.reach > 0.25 && a.wags >= 3 && a.rate > 3 && a.rate < 9, `at a gallop her tail swings ${a.reach.toFixed(2)} across, wagging in ${a.wags} of 24 seconds, ${a.rate.toFixed(1)} times a second`);
  assert.ok(a.rests >= 3, `at a gallop her tail is carried without a wag in ${a.rests} of 24 seconds`);
  assert.ok(a.lift > 0.04, `within a stride her tail rises and falls ${a.lift.toFixed(3)}`);
  const sit = behind(stopping, { ground: flat });
  sit.run(9);
  const b = sweep(sit, 24);
  assert.ok(b.reach > 0.25 && b.wags >= 5 && b.rests >= 3 && b.rate > 1.5 && b.rate < 6, `sitting her tail sweeps ${b.reach.toFixed(2)} across in ${b.wags} of 24 seconds and lies still in ${b.rests}, ${b.rate.toFixed(1)} times a second`);
  t.diagnostic(`gallop: reach ${a.reach.toFixed(2)}, wags ${a.wags} s, rests ${a.rests} s, ${a.rate.toFixed(1)} /s, lift ${a.lift.toFixed(3)}; sitting: reach ${b.reach.toFixed(2)}, wags ${b.wags} s, rests ${b.rests} s, ${b.rate.toFixed(1)} /s`);
});

// ------------------------------------------------------------------ no two strides alike

const spread = (a) => {
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
  let near = 0;
  for (let i = 1; i < a.length; i++) near += Math.abs(a[i] - a[i - 1]) / (a.length - 1);
  return { mean, sd, cv: sd / mean, near: near / mean };
};
// how alike a series is to itself `lag` samples on: 1 for a loop
const alike = (a, lag) => {
  const n = a.length - lag;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] / n;
    mb += a[i + lag] / n;
  }
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (a[i + lag] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (a[i + lag] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
};
const SAME = { vary: { amount: 0 } }; // every stride alike, for the follower and for the gait

// A gallop at 7 m/s on flat ground measured stride by stride: where and when each paw lands in her own frame, how high it was carried, one paw's height every frame.
function strides(seconds, options, dt = DT) {
  const w = behind(steady(7), { ground: flat, ...options });
  w.run(4);
  const land = [[], [], [], []], top = [[], [], [], []], when = [[], [], [], []], height = [];
  const was = [1, 1, 1, 1], peak = [0, 0, 0, 0];
  w.run(seconds, dt, () => {
    const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
    for (let k = 0; k < 4; k++) {
      const on = w.gait.feet[k * 4 + 3] === 1;
      if (on && !was[k]) {
        const dx = w.gait.feet[k * 4] - w.st.x, dz = w.gait.feet[k * 4 + 2] - w.st.z;
        land[k].push([dx * c - dz * s, dx * s + dz * c]);
        top[k].push(peak[k]);
        when[k].push(w.time);
        peak[k] = 0;
      }
      if (!on) peak[k] = Math.max(peak[k], w.gait.feet[k * 4 + 1] - w.st.y);
      was[k] = on ? 1 : 0;
    }
    height.push(w.gait.feet[1] - w.st.y);
  });
  const periods = when[2].slice(1).map((v, i) => v - when[2][i]);
  // which paw of a pair lands second, stride by stride: the lead
  const lead = (a, b) => when[a].map((ta) => {
    const tb = when[b].reduce((best, v) => (Math.abs(v - ta) < Math.abs(best - ta) ? v : best), Infinity);
    return tb > ta ? 1 : -1;
  });
  const fore = lead(0, 1), hind = lead(2, 3);
  const changes = (a) => a.reduce((n, v, i) => n + (i && v !== a[i - 1] ? 1 : 0), 0);
  const n = Math.min(fore.length, hind.length);
  let rotary = 0;
  for (let i = 0; i < n; i++) if (fore[i] !== hind[i]) rotary++;
  return { w, land, top, when, height, periods, fore: changes(fore), hind: changes(hind), rotary: rotary / n };
}

test('trail dog gait: no two strides are alike: every stride has its own time, each paw its own place and lift, the leads change, and a stride on she is not where she was', (t) => {
  const r = strides(30);
  r.w.m.check('30 s of gallop', { drift: 0.002, under: 0.001, speed: 90 });
  const p = spread(r.periods);
  // each stride's time: a spread of 6 to 12 % is the aim, and neighbours near each other but not the same
  assert.ok(p.cv > 0.04 && p.cv < 0.14, `stride times spread ${(100 * p.cv).toFixed(1)} % about ${p.mean.toFixed(3)} s`);
  assert.ok(p.near > 0.02 && p.near < p.cv * 1.3, `neighbouring strides differ ${(100 * p.near).toFixed(1)} % in time: more than nothing, less than strangers would`);
  for (let k = 0; k < 4; k++) {
    const x = spread(r.land[k].map((v) => v[0] + 1)), z = spread(r.land[k].map((v) => v[1] + 1)), lift = spread(r.top[k]);
    assert.ok(x.sd > 0.006 && x.sd < 0.05, `${LEGS[k]} lands ${mm(x.sd)} about its place along her`);
    assert.ok(z.sd > 0.003 && z.sd < 0.03, `${LEGS[k]} lands ${mm(z.sd)} about its place across her`);
    assert.ok(lift.cv > 0.05 && lift.cv < 0.4, `${LEGS[k]} is carried ${mm(lift.mean)} high, spread ${(100 * lift.cv).toFixed(0)} %`);
  }
  // the gallop is rotary most of the time; the leads change every few strides, the hind after the fore
  assert.ok(r.fore >= 3 && r.hind >= 3, `the fore lead changes ${r.fore} times in 30 s, the hind ${r.hind} times`);
  assert.ok(r.rotary > 0.6 && r.rotary < 0.98, `${(100 * r.rotary).toFixed(0)} % of her strides are rotary`);
  // one stride on, a paw is not where it was: a loop would give 1
  const lag = Math.round(p.mean / DT);
  const loop = alike(r.height, lag);
  assert.ok(loop < 0.9, `a front paw's height is ${loop.toFixed(3)} alike one stride on`);
  // with her variation off it is a loop: so it is the variation that breaks it (in short frames: in whole ones a stride of 17 and a half is now 17 of them, now 18)
  const same = strides(12, { tune: { ...QUIET, ...SAME }, gait: SAME }, DT / 4);
  const q = spread(same.periods);
  const again = alike(same.height, Math.round(q.mean / (DT / 4)));
  assert.ok(q.cv < 0.02 && again > 0.93 && same.fore === 0, `without variation: stride times spread ${(100 * q.cv).toFixed(2)} %, a paw ${again.toFixed(3)} alike a stride on, ${same.fore} changes of lead`);
  t.diagnostic(`stride ${p.mean.toFixed(3)} s cv ${(100 * p.cv).toFixed(1)} %, neighbours ${(100 * p.near).toFixed(1)} %; leads ${r.fore}/${r.hind}, rotary ${(100 * r.rotary).toFixed(0)} %; paw alike a stride on ${loop.toFixed(3)} (off: ${again.toFixed(3)})`);
});

test('trail dog gait: on the trail itself, with her whims and her variation, no paw jumps: in her own frame a pad moves no faster than a swing takes it', (t) => {
  const w = behind(steady(7), { tune: FOLLOW });
  w.run(2);
  const dt = 1 / 240;
  let last = null, most = 0, where = '';
  w.run(25, dt, () => {
    const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
    const now = [];
    for (let k = 0; k < 4; k++) {
      const dx = w.gait.feet[k * 4] - w.st.x, dz = w.gait.feet[k * 4 + 2] - w.st.z;
      now.push([dx * c - dz * s, w.gait.feet[k * 4 + 1] - w.st.y, dx * s + dz * c]);
      if (!last) continue;
      const v = Math.hypot(now[k][0] - last[k][0], now[k][1] - last[k][1], now[k][2] - last[k][2]) / dt;
      if (v > most) {
        most = v;
        where = `${LEGS[k]} at ${w.st.s.toFixed(1)} m, ${w.st.mode} ${w.st.event}`;
      }
    }
    last = now;
  });
  // the drawn ground: its small stones round a pad's edge by a millimetre or two; frames this short see a joint's quickest moment
  w.m.check('the trail at 7 m/s', { under: 0.004, speed: 180 });
  // a swing at this speed takes a pad about 20 m/s at its quickest; a paw thrown back into its swing shows as 30 and more
  assert.ok(most < 26, `a pad moves ${most.toFixed(1)} m/s in her own frame (${where})`);
  t.diagnostic(`the trail at 7 m/s: ${w.m.line()}; quickest pad ${most.toFixed(1)} m/s (${where})`);
});

test('trail dog gait: a step in the ground under her throws no paw she has in the air up or down: it goes on as it was going', (t) => {
  // slabs three metres long and 60 mm high, with as much between them
  const slabs = (s) => (Math.floor((s - 100) / 3.1) % 2 ? 0.06 : 0);
  // how far off the middle of its neighbouring frames a lifted paw is, up or down, in all but one frame of a hundred
  const jolt = (v, ground) => {
    const w = behind(steady(v, 101), { ground });
    w.run(3);
    const off = [], past = [[], [], [], []];
    w.run(24, DT, () => {
      past.forEach((y, k) => {
        if (w.gait.down[k]) y.length = 0;
        else if (y.push(w.gait.feet[k * 4 + 1]) > 2) off.push(Math.abs(y.at(-2) - 0.5 * (y.at(-3) + y.at(-1))));
      });
    });
    return off.sort((p, q) => p - q)[Math.floor(0.99 * off.length)];
  };
  // and how far her withers go up or down in a frame, with the trail or as she runs
  const lifted = (v, ground) => {
    const w = behind(steady(v, 101), { ground });
    w.run(3);
    let last = null, most = 0;
    w.run(24, DT, () => {
      const y = w.st.y + poseWorld(skeleton, w.pose).wp[ix.chest][1];
      if (last !== null) most = Math.max(most, Math.abs(y - last));
      last = y;
    });
    return most;
  };
  for (const v of [1.8, 5, 7]) {
    const up = lifted(v, slabs), own = lifted(v, flat);
    t.diagnostic(`${v} m/s: her shoulders go up or down by ${mm(up)} in a frame at the most over the slabs, ${mm(own)} on the flat`);
    assert.ok(up < own + 0.0125, `${v} m/s: a slab under her lifts her shoulders ${mm(up)} in one frame, her own stride ${mm(own)}`);
    const even = jolt(v, flat), over = jolt(v, slabs);
    t.diagnostic(`${v} m/s: a lifted paw is ${mm(even)} off the middle of its neighbouring frames on the flat, ${mm(over)} over the slabs`);
    // (an easy trot this smooth on the flat is held to the millimetres a shorter stride of hers has there)
    assert.ok(over < 1.25 * Math.max(even, 0.0058), `${v} m/s: over a step in the ground a lifted paw is ${mm(over)} off its way in a frame, ${mm(even)} on the flat`);
  }
});

test('trail dog gait: her seed gives her strides: the same seed the same ones, another seed others, behind the same follower', () => {
  const a = strides(8, { seed: 3 }), b = strides(8, { seed: 3 }), c = strides(8, { seed: 4 });
  assert.deepEqual(a.land, b.land);
  assert.deepEqual(a.top, b.top);
  let far = 0;
  for (let i = 0; i < Math.min(a.land[0].length, c.land[0].length); i++) far = Math.max(far, Math.abs(a.land[0][i][0] - c.land[0][i][0]));
  assert.ok(far > 0.005, `another seed puts a front paw down up to ${mm(far)} from where this one does`);
});

test('trail dog gait: a slow trot hardly leaves the ground, a fast one flies, and her paws are down for nearly half a stride at a slow trot and more at a walk', (t) => {
  const share = (v, mode) => {
    const w = behind(steady(v), { ground: flat });
    w.run(4);
    const before = [...w.m.downs], duty = [...w.m.duty], frames = w.m.frames;
    w.run(6);
    assert.equal(w.st.mode, mode, `${v} m/s`);
    w.m.check(`${mode} ${v} m/s`, { drift: 0.002, under: 0.001 });
    const n = w.m.frames - frames;
    return { air: (w.m.downs[0] - before[0]) / n, duty: w.m.duty.map((d, k) => (d - duty[k]) / n), stride: w.st.stride };
  };
  const slow = share(1.3, 'trot'), brisk = share(1.8, 'trot'), fast = share(2.3, 'trot'), walk = share(0.6, 'walk');
  // small dogs at a slow trot stand on a fore paw for 0.47 of a stride and on a hind paw for 0.42, and are in the air for 12 ms after each pair; here a paw counts as up from when it lets
  // go of the ground, and as it goes up off its toes it still touches it for about 0.05 of a stride
  assert.ok(slow.air < 0.1 && Math.min(slow.duty[0], slow.duty[1]) > 0.42 && Math.min(slow.duty[2], slow.duty[3]) > 0.4, `a trot at 1.3 m/s: no paw down ${(100 * slow.air).toFixed(0)} % of the time, paws down ${slow.duty.map((d) => d.toFixed(2)).join(' ')} of a stride`);
  // and half a metre a second on her fore paws still stand as long a share of it: she reaches further, and does not hop
  assert.ok(brisk.air < 0.17 && Math.min(brisk.duty[0], brisk.duty[1]) > 0.41 && Math.min(brisk.duty[2], brisk.duty[3]) > 0.37, `a trot at 1.8 m/s: no paw down ${(100 * brisk.air).toFixed(0)} % of the time, paws down ${brisk.duty.map((d) => d.toFixed(2)).join(' ')}`);
  assert.ok(fast.air > 0.04 && Math.min(...fast.duty) > 0.33, `a trot at 2.3 m/s: no paw down ${(100 * fast.air).toFixed(0)} % of the time, paws down ${fast.duty.map((d) => d.toFixed(2)).join(' ')}`);
  assert.ok(Math.min(...walk.duty) > 0.55, `a walk at 0.6 m/s: paws down ${walk.duty.map((d) => d.toFixed(2)).join(' ')} of a stride`);
  // strides as long as dogs of her weight take them, within a tenth: about 2.4 a second at 1.3 m/s and 3.0 at 2.3
  assert.ok(Math.abs(slow.stride / 0.545 - 1) < 0.1 && Math.abs(fast.stride / 0.762 - 1) < 0.1, `trot strides ${slow.stride.toFixed(2)} and ${fast.stride.toFixed(2)} m`);
  t.diagnostic(`trot 1.3: air ${(100 * slow.air).toFixed(0)} %, duty ${slow.duty.map((d) => d.toFixed(2)).join(' ')}; trot 1.8: air ${(100 * brisk.air).toFixed(0)} %, duty ${brisk.duty.map((d) => d.toFixed(2)).join(' ')}; trot 2.3: air ${(100 * fast.air).toFixed(0)} %, duty ${fast.duty.map((d) => d.toFixed(2)).join(' ')}; walk 0.6: duty ${walk.duty.map((d) => d.toFixed(2)).join(' ')}`);
});

test('trail dog gait: over the stones of the rock garden her toes lie up on what is ahead of her paw, or go over it: they do not go into it', (t) => {
  const sd = [0, 0], g3 = new Float64Array(3), told = [];
  // m from the joint of the toes to their ends with their hair, [fore, hind]: her paws are small
  const REACH = [0.013, 0.018];
  for (const v of [2, 5, 7]) {
    let deep = 0, where = '', frames = 0, often = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const w = behind(steady(v, 312), { seed, tune: FOLLOW });
      w.run(66 / v, DT, () => {
        const pw = poseWorld(skeleton, w.pose), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
        TOES.forEach((b, k) => {
          const [x, y, z] = turned(pw.wq[b], [REACH[k >> 1], -skeleton.dims[k > 1 ? 'hindToes' : 'frontToes'][1], 0]).map((p, i) => p + pw.wp[b][i]);
          course.fromWorld(w.st.x + x * c + z * s, w.st.z - x * s + z * c, sd, w.st.s);
          w.dog.surface(sd[0], sd[1], g3);
          const under = g3[0] - w.st.y - y;
          frames++;
          if (under > 0.006) often++;
          if (under > deep) [deep, where] = [under, `seed ${seed}, ${LEGS[k]}, ${w.st.mode} at ${w.st.s.toFixed(1)} m`];
        });
      });
    }
    told.push(`${v} m/s: ${mm(deep)} at the most (${where}), over 6 mm in ${((1000 * often) / frames).toFixed(1)} of 1000`);
    // (a stone that stands up just ahead of a paw as it leaves the ground is still touched, for a frame or two)
    assert.ok(deep < 0.021 && (1000 * often) / frames < 2.2, told[told.length - 1]);
  }
  t.diagnostic(told.join('; '));
});

// ------------------------------------------------------------------ her stride: a small dog's, without a tremble, the same at any frame rate

// RMS of what a series taken `rate` times a second holds over `from` Hz, seen through a Hann window
const over = (a, from, rate) => {
  const n = a.length, mean = a.reduce((sum, v) => sum + v, 0) / n;
  let sum = 0;
  for (let b = Math.ceil((from * n) / rate); b < n / 2; b++) {
    const turn = (2 * Math.PI * b) / n, c = 2 * Math.cos(turn);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = (a[i] - mean) * (1 - Math.cos((2 * Math.PI * i) / n)) + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    sum += s1 * s1 + s2 * s2 - c * s1 * s2;
  }
  return Math.sqrt((4 * sum) / 3) / n;
};

test('trail dog gait: at every speed her strides are as many as those of dogs as tall as she is, and a trot is no faster than an easy one', (t) => {
  const line = [];
  // strides a second, from films of dogs of many sizes scaled to the height of her withers
  for (const [v, hz] of [[0.7, 1.65], [0.92, 1.9], [1.39, 2.28], [1.66, 2.49], [2.03, 2.69], [2.4, 2.87], [2.77, 2.91], [4.62, 3.14], [6.47, 3.32]]) {
    const w = behind(steady(v), { ground: flat });
    w.run(3);
    const from = w.st.strides;
    w.run(20);
    const rate = (w.st.strides - from) / 20;
    assert.ok(Math.abs(rate / hz - 1) < 0.06, `${v} m/s: ${rate.toFixed(2)} strides a second, for ${hz}`);
    line.push(`${v} m/s ${rate.toFixed(2)}`);
  }
  t.diagnostic(`strides a second: ${line.join(', ')}`);
});

test('trail dog gait: her trunk, neck and head swing with the stride and do not tremble', (t) => {
  for (const [what, v, most, quick] of [['walk', 0.7, 0.0004, 0.00015], ['trot', 1.8, 0.0008, 0.0004], ['gallop', 7, 0.001, 0.0006]]) {
    const w = behind(steady(v), { ground: flat });
    w.run(4, 1 / 120);
    const names = ['pelvis', 'loin', 'chest', 'neck', 'head'], place = names.map(() => [[], [], []]);
    w.run(20, 1 / 120, () => {
      const pw = poseWorld(skeleton, w.pose);
      names.forEach((n, i) => { for (let c = 0; c < 3; c++) place[i][c].push(pw.wp[ix[n]][c]); });
    });
    // faster than 8 times a second the eye takes a swing for a tremble; under a millimetre it is less than the pixel of a phone she is drawn on
    const shake = place.map((axes) => Math.hypot(...axes.map((a) => over(a, 8, 120))));
    names.forEach((n, i) => assert.ok(shake[i] < most, `${what}: her ${n} trembles by ${mm(shake[i])}`));
    // and what she does more than three times a stride is no part of the stride
    const spill = place.map((axes) => Math.hypot(...axes.map((a) => over(a, 3.5 * w.st.cadence, 120))));
    names.forEach((n, i) => assert.ok(spill[i] < quick, `${what}: her ${n} moves by ${mm(spill[i])} more than three times a stride`));
    t.diagnostic(`${what}, ${names.join(' ')}: over 8 Hz ${shake.map((x) => (1000 * x).toFixed(2)).join(' ')} mm, over three times a stride ${spill.map((x) => (1000 * x).toFixed(2)).join(' ')} mm`);
  }
});

test('trail dog gait: thirty to two hundred and forty frames a second and uneven ones show the same stride, and as lively a one', (t) => {
  const UNEVEN = [1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 120, 1 / 45, 1 / 60, 1 / 25];
  for (const [what, v] of [['trot', 1.8], ['gallop', 7]]) {
    const seen = [[1 / 30], [1 / 60], [1 / 120], UNEVEN, [1 / 240]].map((frames) => {
      const w = behind(steady(v), { ground: flat });
      let i = 0;
      const until = (time, each) => { while (w.time < time - 1e-9) { const dt = frames[i++ % frames.length]; w.frame(dt); if (each) each(dt); } };
      until(4);
      const from = w.st.strides, start = w.time, sums = [0, 0, 0, 0], duty = [0, 0], last = [null, null, null, null], ways = [[], [], [], []];
      until(34, (dt) => {
        const pw = poseWorld(skeleton, w.pose);
        ['chest', 'pelvis'].forEach((n, j) => {
          sums[j] += pw.wp[ix[n]][1] * dt;
          sums[j + 2] += pw.wp[ix[n]][1] ** 2 * dt;
        });
        for (let k = 0; k < 4; k++) {
          duty[k >> 1] += (w.gait.down[k] * dt) / 2;
          // how far on from its last place each paw comes down: the frame a landing falls in is not in that
          if (!w.gait.down[k]) { if (last[k]) last[k].up = true; } else if (!last[k] || last[k].up) {
            const at = [w.gait.feet[k * 4], w.gait.feet[k * 4 + 2]], way = last[k] ? Math.hypot(at[0] - last[k].at[0], at[1] - last[k].at[1]) : 0;
            // (a stance of a gallop is as short as the longest frame here: one that begins and ends within a frame is not seen, and the way over it is two)
            if (last[k]) ways[k].push(...(way > 1.5 * w.st.stride ? [way / 2, way / 2] : [way]));
            last[k] = { at, up: false };
          }
        }
      });
      const T = w.time - start, off = ways.flatMap((a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return a.map((x) => (x - m) ** 2); });
      return { rate: (w.st.strides - from) / T, rise: [0, 1].map((j) => Math.sqrt(sums[j + 2] / T - (sums[j] / T) ** 2)), duty: duty.map((d) => d / T), vary: Math.sqrt(off.reduce((x, y) => x + y, 0) / off.length) };
    });
    const ref = seen[2];
    seen.forEach((a, i) => {
      const at = `${what}, ${['30 a second', '60 a second', '120 a second', 'uneven', '240 a second'][i]}`;
      assert.ok(Math.abs(a.rate / ref.rate - 1) < 0.01, `${at}: ${a.rate.toFixed(3)} strides a second, for ${ref.rate.toFixed(3)}`);
      a.rise.forEach((r, j) => assert.ok(Math.abs(r / ref.rise[j] - 1) < 0.1, `${at}: her ${j ? 'hips' : 'chest'} rise and fall by ${mm(r)} RMS, for ${mm(ref.rise[j])}`));
      a.duty.forEach((d, j) => assert.ok(Math.abs(d - ref.duty[j]) < 0.03, `${at}: a ${j ? 'hind' : 'fore'} paw is down for ${d.toFixed(3)} of a stride, for ${ref.duty[j].toFixed(3)}`));
      assert.ok(Math.abs(a.vary / ref.vary - 1) < 0.15, `${at}: one step differs from the next by ${mm(a.vary)} RMS, for ${mm(ref.vary)}`);
    });
    t.diagnostic(`${what}: ${seen.map((a) => `${a.rate.toFixed(2)} Hz, chest ${mm(a.rise[0])}, hips ${mm(a.rise[1])}, down ${a.duty.map((d) => d.toFixed(2)).join('/')}, steps vary ${mm(a.vary)}`).join(' | ')}`);
  }
});

test('trail dog gait: over two hundred strides of trot and of gallop, along the bends of the trail, no leg goes through another, and none is thrown aside to keep clear', (t) => {
  for (const v of [1.8, 2.2, 4, 7]) {
    const w = behind(steady(v), { ground: flat }), last = LEGS.map(() => []);
    w.run(3);
    const from = w.st.strides;
    let deepest = -1, where = '', far = 0, thrown = '';
    while (w.st.strides - from < 200) {
      w.frame();
      const legs = legsOf(poseWorld(skeleton, w.pose)), { deep, who } = crossing(legs);
      if (deep > deepest) {
        deepest = deep;
        where = `${who}, ${w.time.toFixed(2)} s`;
      }
      // how far to the side of the middle of its places a frame before and a frame after a lifted paw is
      legs.forEach((leg, k) => {
        if (w.gait.down[k]) last[k].length = 0;
        else last[k].push(leg[2][2]);
        if (last[k].length < 3) return;
        const [a, b, c] = last[k], off = Math.abs((a + c) / 2 - b);
        last[k].shift();
        if (off > far) {
          far = off;
          thrown = `${LEGS[k]}, ${w.time.toFixed(2)} s`;
        }
      });
    }
    assert.ok(deepest < 0, `${v} m/s: one leg is ${mm(deepest)} into another (${where})`);
    assert.ok(far < 0.015, `${v} m/s: a paw jumps ${mm(far)} to the side in a frame (${thrown})`);
    t.diagnostic(`${v} m/s: the closest two legs come is ${mm(-deepest)} between their skins (${where}), the most a paw jumps to the side in a frame ${mm(far)} (${thrown})`);
  }
});

// ------------------------------------------------------------------ how a paw leaves the ground, comes back to it and stands on it

const TOES = ['frontToesL', 'frontToesR', 'hindToesL', 'hindToesR'].map((n) => ix[n]);

test('trail dog gait: a paw goes up off its toes in one go: as it leaves the ground it does not fall back, is not jerked, and its toes do not whip', (t) => {
  for (const v of [0.7, 1.8, 2.2]) {
    const w = behind(steady(v), { ground: flat }), dt = 1 / 240, most = { back: 0, jerk: 0, whip: 0 };
    w.dog.setSlot({ wander: false });
    w.run(4);
    // per paw: how high its pad is and how fast it goes up, how its toes are bent, s since it let go, and how far it has fallen back since its heel came up
    const now = TOES.map(() => null);
    w.run(20, dt, () => {
      const pw = poseWorld(skeleton, w.pose);
      TOES.forEach((b, k) => {
        const flatOn = w.gait.feet[k * 4 + 3] === 1, pt = points[PADS[k]], j = ix[pt.bone], y = w.st.y + pw.wp[j][1] + turned(pw.wq[j], pt.p)[1], turn = zTurn(w.pose.q, b), was = now[k];
        const up = was ? (y - was.y) / dt : 0, free = w.gait.down[k] ? 0 : was ? was.free + dt : 1, back = flatOn || !was || (w.gait.down[k] && was.free > 0) ? 0 : was.back + Math.max(was.y - y, 0);
        now[k] = { y, up, turn, free, back };
        if (!was || free > 0.04 || flatOn) return;
        for (const [key, value] of [['back', back], ['jerk', Math.abs(up - was.up)], ['whip', free > 0 ? Math.abs(turn - was.turn) / dt : 0]]) most[key] = Math.max(most[key], value);
      });
    });
    assert.ok(most.back < 0.0015, `${v} m/s: a paw falls back by ${mm(most.back)} as it leaves the ground`);
    assert.ok(most.jerk < 2, `${v} m/s: a paw is jerked by ${most.jerk.toFixed(2)} m/s in a frame as it leaves the ground`);
    assert.ok(most.whip < 32, `${v} m/s: a paw whips its toes at ${most.whip.toFixed(0)} rad/s as it leaves the ground`);
    t.diagnostic(`${v} m/s: as it leaves the ground a paw falls back by ${mm(most.back)}, is jerked by ${most.jerk.toFixed(2)} m/s, turns its toes at ${most.whip.toFixed(0)} rad/s, at the most`);
  }
});

test('trail dog gait: a paw comes in to land level with the ground, its toes a little up: she does not show her soles before she sets it down', (t) => {
  for (const v of [0.7, 1.8, 2.2, 3, 5, 7]) {
    const w = behind(steady(v), { ground: flat });
    w.run(4);
    // per paw: how far its toes point up from the ground in each frame since it left it
    const swing = TOES.map(() => null), most = [-9, -9], least = [9, 9];
    w.run(12, 1 / 240, () => {
      const pw = poseWorld(skeleton, w.pose);
      TOES.forEach((b, k) => {
        const [x, y, z] = turned(pw.wq[b], [1, 0, 0]);
        if (!w.gait.down[k]) {
          if (swing[k]) swing[k].push(Math.atan2(y, Math.hypot(x, z)));
          return;
        }
        for (const up of (swing[k] || []).slice(Math.ceil((swing[k] || []).length * 0.8))) {
          most[k >> 1] = Math.max(most[k >> 1], up);
          least[k >> 1] = Math.min(least[k >> 1], up);
        }
        swing[k] = [];
      });
    });
    const said = [0, 1].map((g) => `a ${g ? 'hind' : 'fore'} paw comes down with its toes ${deg(least[g]).toFixed(0)} to ${deg(most[g]).toFixed(0)} deg up`);
    said.forEach((line, g) => assert.ok(deg(most[g]) < 25 && deg(least[g]) > -14, `${v} m/s: ${line}`));
    t.diagnostic(`${v} m/s: ${said.join(', ')}`);
  }
});

test('trail dog gait: the toes of a paw are on the ground and not in it, while it stands flat, while it rolls over them and as it goes up off them, at any frame rate', (t) => {
  for (const v of [0.7, 1.8, 2.2, 3, 5, 7]) {
    const low = [[9, 9], [9, 9]]; // of the fore and the hind paws, on the ground and just off it
    for (const dt of [1 / 40, 1 / 60, 1 / 120]) {
      const w = behind(steady(v), { ground: flat }), free = TOES.map(() => 9);
      w.run(4);
      w.run(12, dt, () => {
        const pw = poseWorld(skeleton, w.pose);
        TOES.forEach((b, k) => {
          free[k] = w.gait.down[k] ? 0 : free[k] + dt;
          if (free[k] > 0.1) return;
          // the sole under her knuckles, as far under the bone as the ground is when she stands, and under her claws, and from there the round end of the toes
          const under = -skeleton.dims[k > 1 ? 'hindToes' : 'frontToes'][1];
          const round = free[k] > 0 ? [[0, under], [0.01, under + 0.002], [0.02, under / 2], [0.025, 0]] : [[0, under], [0.022, under]];
          for (const [x, y] of round) low[k >> 1][free[k] > 0 ? 1 : 0] = Math.min(low[k >> 1][free[k] > 0 ? 1 : 0], w.st.y + pw.wp[b][1] + turned(pw.wq[b], [x, y, 0])[1]);
        });
      });
    }
    const said = low.map(([on, off], g) => `${g ? 'hind' : 'fore'} ${mm(-on)} on the ground, ${mm(-off)} as it goes up`).join('; ');
    assert.ok(Math.min(...low.flat()) > -0.007, `${v} m/s: the toes of a paw are in the ground: ${said}`);
    t.diagnostic(`${v} m/s: the furthest the toes of a paw go into the ground: ${said}`);
  }
});

test('trail dog gait: at a gallop a leg meets the ground a little short of straight, with its paw coming back: it folds as it takes her, and does not snap shut', (t) => {
  for (const v of [3, 5, 7]) {
    const w = behind(steady(v), { ground: flat }), dt = 1 / 240;
    w.run(4);
    const most = [0, 0], came = [[], []];
    // per leg: how its elbow or stifle is turned, where its pad is in her own space, how fast that goes back, frames since it landed
    const now = LEGS.map(() => null);
    w.run(16, dt, () => {
      const pw = poseWorld(skeleton, w.pose);
      LEG_BONES.forEach(([, knee], k) => {
        const pt = points[PADS[k]], j = ix[pt.bone], x = pw.wp[j][0] + turned(pw.wq[j], pt.p)[0], turn = zTurn(w.pose.q, ix[knee]), was = now[k];
        const landed = was && !was.down && w.gait.down[k], since = landed ? 0 : was ? was.since + 1 : 99;
        now[k] = { down: w.gait.down[k], turn, x, back: was ? (was.x - x) / dt : 0, since };
        if (landed) came[k >> 1].push(was.back / v);
        if (since < 6) most[k >> 1] = Math.max(most[k >> 1], Math.abs(turn - was.turn) / dt);
      });
    });
    most.forEach((m, g) => assert.ok(m < 17 * v, `${v} m/s: ${g ? 'a stifle' : 'an elbow'} snaps shut as the paw lands, at ${m.toFixed(0)} rad/s`));
    // a paw that hung in the air would be snatched back by the ground
    const middle = came.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
    middle.forEach((m, g) => assert.ok(m > 0.25, `${v} m/s: the ${g ? 'hind' : 'fore'} paws come down at ${m.toFixed(2)} of the ground's speed`));
    t.diagnostic(`${v} m/s: as a paw lands an elbow turns at ${most[0].toFixed(0)}, a stifle at ${most[1].toFixed(0)} rad/s at the most, and it comes back at ${middle.map((m) => m.toFixed(2)).join(' and ')} of the ground's speed`);
  }
});

test('trail dog gait: she takes the same steps at every frame rate: at a trot each paw comes down as far from where it last stood, whatever the time between two frames', (t) => {
  // straight on, for when she goes over to a tree or the other side is drawn frame by frame
  const tune = { ...QUIET, vary: { side: [0, 5, 0.3], woods: 0 } };
  for (const v of [1.8, 2.2]) {
    // each step of each paw: how far it is from the last, and when in her count of strides it came down
    const walked = (dt) => {
      const w = behind(steady(v), { ground: flat, tune }), steps = LEGS.map(() => []), last = LEGS.map(() => null), stood = LEGS.map(() => 1);
      w.dog.setSlot({ wander: false });
      w.run(4, dt);
      w.run(24, dt, () => LEGS.forEach((leg, k) => {
        if (w.gait.down[k] && !stood[k]) {
          const at = [w.gait.feet[k * 4], w.gait.feet[k * 4 + 2]];
          if (last[k]) steps[k].push({ far: Math.hypot(at[0] - last[k][0], at[1] - last[k][1]), when: w.st.strides });
          last[k] = at;
        }
        stood[k] = w.gait.down[k];
      }));
      return steps;
    };
    const fine = walked(1 / 240);
    for (const rate of [60, 120]) {
      const off = walked(1 / rate).flatMap((steps, k) => steps.map((s) => Math.abs(s.far - fine[k].reduce((p, q) => (Math.abs(q.when - s.when) < Math.abs(p.when - s.when) ? q : p)).far))).sort((p, q) => p - q);
      const most = off[off.length - 1], nine = off[Math.floor(off.length * 0.9)];
      assert.ok(nine < 0.002, `${v} m/s at ${rate} Hz: one step in ten is ${mm(nine)} or more longer or shorter than at 240 Hz`);
      assert.ok(most < 0.006, `${v} m/s at ${rate} Hz: a step is ${mm(most)} longer or shorter than at 240 Hz`);
      t.diagnostic(`${v} m/s: a step at ${rate} Hz is within ${mm(nine)} of the same one at 240 Hz nine times in ten, and within ${mm(most)} always`);
    }
  }
});

test('trail dog gait: running she is nearly as tall as she stands, and her withers and her croup rise and fall as a small dog\'s do', (t) => {
  const stands = poseWorld(skeleton, createPose(skeleton)), CROUP = [0, 0.055, 0], tall = (pw) => [pw.wp[ix.chest][1] + turned(pw.wq[ix.chest], points.withers.p)[1], pw.wp[ix.pelvis][1] + turned(pw.wq[ix.pelvis], CROUP)[1]];
  const still = tall(stands);
  // m the withers and the croup go up and down in a stride: half and one and a half times what films of dogs of her size give
  for (const [v, bounce] of [[1.8, [[0.004, 0.012], [0.0065, 0.0195]]], [5, [[0.017, 0.051], [0.02, 0.06]]], [7, [[0.019, 0.057], [0.022, 0.068]]]]) {
    const w = behind(steady(v), { ground: flat }), seen = [[], []];
    w.run(4);
    w.run(20, DT, () => tall(poseWorld(skeleton, w.pose)).forEach((y, i) => seen[i].push(w.st.y + y)));
    seen.forEach((a, i) => {
      const what = `${v} m/s: her ${i ? 'croup' : 'withers'}`, rise = within(a, 1 / w.st.cadence), mean = a.reduce((x, y) => x + y, 0) / a.length;
      assert.ok(rise > bounce[i][0] && rise < bounce[i][1], `${what} rises and falls by ${mm(rise)} in a stride`);
      assert.ok(mean > 0.88 * still[i], `${what} is at ${mm(mean)}, for ${mm(still[i])} standing`);
      t.diagnostic(`${what} is at ${mm(mean)}, for ${mm(still[i])} standing, and rises and falls by ${mm(rise)} in a stride`);
    });
  }
});

test('trail dog gait: she carries her neck as she does at ease while she waits and at a trot, and lower and ahead of her at a gallop', (t) => {
  // degrees up from the foot of her neck to the joint of her head, over the ground, on average
  const up = (w) => {
    const { wp } = poseWorld(skeleton, w.pose), [foot, top] = [wp[ix.neck], wp[ix.head]];
    return (Math.atan2(top[1] - foot[1], top[0] - foot[0]) * 180) / Math.PI;
  };
  const means = [];
  for (const [v, least, most] of [[0, 42, 62], [1.8, 38, 52], [7, 30, 47]]) {
    const w = behind(steady(v), { ground: flat }), seen = [];
    w.run(6);
    w.run(12, DT, () => seen.push(up(w)));
    const mean = seen.reduce((x, y) => x + y, 0) / seen.length;
    t.diagnostic(`${v} m/s: her neck stands ${mean.toFixed(0)} degrees up, ${Math.min(...seen).toFixed(0)} to ${Math.max(...seen).toFixed(0)}`);
    assert.ok(mean > least && mean < most, `${v} m/s: her neck stands ${mean.toFixed(0)} degrees up`);
    means.push(mean);
  }
  assert.ok(means[2] < means[1] - 3, `at a gallop it is ${means[2].toFixed(0)} degrees up, for ${means[1].toFixed(0)} at a trot`);
});

// ------------------------------------------------------------------ swinging clear, keeping her line, stopping, sitting, getting up and walking slowly

// The points of her legs in the world: of each leg the elbow or the stifle, the wrist or the hock, the pad and the end of the toes.
const limbsAt = (w) => {
  const pw = poseWorld(skeleton, w.pose), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
  const out = ([x, y, z]) => [w.st.x + x * c + z * s, w.st.y + y, w.st.z - x * s + z * c];
  return legsOf(pw).map((leg, k) => [...leg, turned(pw.wq[TOES[k]], [0.025, 0, 0]).map((x, i) => x + pw.wp[TOES[k]][i])].map(out));
};
// A bike that goes at `v`, brakes to a stand at `t0`, and goes on after `wait` seconds.
const pausing = (v, t0, wait = Infinity) => (t) => {
  const brake = v / 3.5, gone = t0 + brake + wait, b = Math.min(Math.max(t - t0, 0), brake), g = Math.max(t - gone, 0), up = Math.min(g, v / 2.5);
  return { s: 100 + v * Math.min(t, t0) + v * b - 1.75 * b * b + 1.25 * up * up + v * (g - up), speed: t < gone ? v - 3.5 * b : 2.5 * up, phase: t > t0 + brake && t < gone ? 'settling' : 'riding' };
};

test('trail dog gait: at a walk her paws swing clear of the ground and do not drag along it', (t) => {
  const w = behind(steady(0.7), { ground: flat }), dt = 1 / 240;
  w.run(6);
  // per paw: the frames it has been off the ground, those of them with its sole on it all the same, and how far it slides from landing to landing
  const air = [0, 0], low = [0, 0], slid = [[], []], now = TOES.map(() => ({ sum: 0, down: 1 }));
  w.run(24, dt, () => {
    const pw = poseWorld(skeleton, w.pose);
    TOES.forEach((b, k) => {
      const under = -skeleton.dims[k > 1 ? 'hindToes' : 'frontToes'][1], pt = points[PADS[k]], j = ix[pt.bone], g = k >> 1, was = now[k], down = w.gait.down[k];
      const sole = [[b, [0, under, 0]], [b, [0.01, under + 0.002, 0]], [b, [0.02, under / 2, 0]], [b, [0.025, 0, 0]], [j, pt.p]].map(([i, p]) => turned(pw.wq[i], p).map((x, c) => x + pw.wp[i][c]));
      const at = sole.map((p) => [p[0] + w.st.travel, w.st.y + p[1]]);
      const least = Math.min(...at.map((p) => p[1]));
      if (!down) {
        air[g]++;
        if (least < 0.0015) low[g]++;
      }
      // (the point of the sole that moves the least of those on the ground: the others roll over it)
      const moved = was.at ? Math.min(...at.map((p, i) => (p[1] < 0.0015 && was.at[i][1] < 0.0015 ? Math.abs(p[0] - was.at[i][0]) : 9))) : 9;
      let sum = was.sum + (moved < 9 ? moved : 0);
      if (down && !was.down) {
        if (was.whole) slid[g].push(sum);
        sum = 0;
      }
      now[k] = { at, sum, down, whole: was.whole || (down && !was.down) };
    });
  });
  const said = [0, 1].map((g) => `a ${g ? 'hind' : 'fore'} paw is on the ground for ${((100 * low[g]) / air[g]).toFixed(0)} % of its swing and slides ${mm(Math.max(...slid[g]))} in a step at the most`);
  said.forEach((line, g) => assert.ok(low[g] < 0.15 * air[g] && Math.max(...slid[g]) < 0.025, line));
  t.diagnostic(said.join('; '));
});

test('trail dog gait: her hind paws come down beside the prints of her fore paws and swing past them close by, and do not straddle', (t) => {
  for (const [v, least, most] of [[1.8, 0.03, [0.06, 0.068]], [7, 0.034, [0.076, 0.096]]]) {
    const w = behind(steady(v), { ground: flat });
    w.dog.setSlot({ wander: false });
    w.run(4);
    // m from her midline: of each print, and of a paw at its furthest out in each swing
    const print = [[], []], out = [[], []], now = LEGS.map(() => ({ down: 1, far: 0 }));
    w.run(40, DT, () => {
      const c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
      LEGS.forEach((leg, k) => {
        const side = ((w.gait.feet[k * 4] - w.st.x) * s + (w.gait.feet[k * 4 + 2] - w.st.z) * c) * (k & 1 ? 1 : -1), was = now[k], down = w.gait.down[k];
        if (down && !was.down) {
          print[k >> 1].push(side);
          out[k >> 1].push(was.far);
        }
        now[k] = { down, far: down ? 0 : Math.max(was.far, side) };
      });
    });
    const middle = (a) => [...a].sort((p, q) => p - q)[a.length >> 1], [fore, hind, wide] = [print[0], print[1], out[1]].map(middle);
    const said = `${v} m/s: from her midline the fore paws come down at ${mm(fore)}, the hind paws at ${mm(hind)}, and swing out to ${mm(wide)}`;
    // a hind paw comes down by the fore paw of its side or ahead of it: it needs the width of a paw beside it, and no more
    assert.ok(hind > fore + least && hind < most[0], said);
    assert.ok(wide < most[1], said);
    t.diagnostic(said);
  }
});

test('trail dog gait: as she comes to a stop from any pace, sits and waits, no leg is thrown: each joint goes on as it was going', (t) => {
  for (const v of [0.7, 1.8, 7]) {
    let far = 0, where = '';
    for (let run = 0; run < 8; run++) {
      // the bike brakes at another moment of her stride each time
      const w = behind(pausing(v, 4 + 0.047 * run), { ground: flat, seed: run + 1 }), last = [];
      w.run(4);
      w.run(v / 3.5 + 5 + (run ? 0 : 20), DT, () => {
        last.push(limbsAt(w));
        if (Math.abs(w.st.speed) > 0.6) last.length = 0;
        if (last.length < 3) return;
        const [a, b, c] = last;
        last.shift();
        b.forEach((leg, k) => leg.forEach((p, j) => {
          const off = Math.hypot(...p.map((x, i) => (a[k][j][i] + c[k][j][i]) / 2 - x));
          if (off > far) {
            far = off;
            where = `${LEGS[k]}, ${['knee', 'ankle', 'pad', 'toes'][j]}, run ${run}, ${w.time.toFixed(2)} s, ${w.st.mode}`;
          }
        }));
      });
      assert.equal(w.st.mode, 'sit');
    }
    assert.ok(far < 0.015, `a stop from ${v} m/s: a leg is thrown ${mm(far)} off its way in a frame (${where})`);
    t.diagnostic(`a stop from ${v} m/s: a point of a leg is ${mm(far)} off its way in a frame at the most (${where})`);
  }
});

test('trail dog gait: she sits down onto her own paws and gets up off them: the hind ones step in under her and stay there, her hips take their time, and no leg goes into another, on the level and on a slope', (t) => {
  for (const grade of [0, 0.12, -0.12]) {
    const w = behind(pausing(3, 3, 6), { ground: tilt(grade) }), sd = [0, 0], g3 = new Float64Array(3);
    const slid = { sit: [0, 0], up: [0, 0] }, hips = { sit: [], up: [] };
    let last = null, deep = -1, where = '', part = '';
    w.run(16, DT, () => {
      if (w.st.mode === 'stand' && Math.abs(w.st.speed) < 0.02 && !part) part = 'sit';
      if (part === 'sit' && w.time > 8 && w.st.mode !== 'sit') part = 'up';
      if (part === 'up' && w.st.mode === 'trot') part = 'gone';
      if (!hips[part]) return;
      const legs = legsOf(poseWorld(skeleton, w.pose)), { deep: d, who } = crossing(legs);
      if (d > deep) {
        deep = d;
        where = `${who}, ${w.time.toFixed(2)} s, ${w.st.mode}`;
      }
      hips[part].push(w.pose.p[1]);
      const pads = limbsAt(w).map(([, , p], k) => {
        course.fromWorld(p[0], p[2], sd, w.st.s);
        w.dog.surface(sd[0], sd[1], g3);
        return [...p, p[1] - g3[0], w.gait.down[k]];
      });
      // over the ground while it stands on it, until she walks off: a wobble of less than 0.05 mm a frame is no step
      if (last && w.st.mode !== 'walk') for (let g = 0; g < 2; g++) {
        const a = last[g + 2], b = pads[g + 2], far = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (a[4] && b[4] && a[3] < 0.003 && b[3] < 0.003 && far > 5e-5) slid[part][g] += far;
      }
      last = pads;
    });
    // s from a tenth to nine tenths of the way
    const takes = (a) => {
      const lo = Math.min(...a), way = Math.max(...a) - lo, at = (q) => a.findIndex((y, i) => i && (y - lo - q * way) * (a[i - 1] - lo - q * way) <= 0);
      return Math.abs(at(0.9) - at(0.1)) * DT;
    };
    const fast = (a) => Math.max(...a.slice(1).map((y, i) => Math.abs(y - a[i]) / DT));
    const what = `on a grade of ${grade}`;
    assert.ok(Math.max(...slid.sit, ...slid.up) < 0.008, `${what}: her hind paws slide ${slid.sit.map(mm).join(' and ')} as she sits, ${slid.up.map(mm).join(' and ')} as she gets up`);
    assert.ok(takes(hips.sit) > 0.3 && takes(hips.up) > 0.3 && Math.max(fast(hips.sit), fast(hips.up)) < 0.6, `${what}: her hips go down in ${takes(hips.sit).toFixed(2)} s at up to ${fast(hips.sit).toFixed(2)} m/s, up in ${takes(hips.up).toFixed(2)} s at up to ${fast(hips.up).toFixed(2)} m/s`);
    assert.ok(deep < 0, `${what}: one leg is ${mm(deep)} into another (${where})`);
    t.diagnostic(`grade ${grade}: hind paws slide ${slid.sit.map(mm).join(' and ')} as she sits, ${slid.up.map(mm).join(' and ')} as she gets up; her hips go down in ${takes(hips.sit).toFixed(2)} s at up to ${fast(hips.sit).toFixed(2)} m/s, up in ${takes(hips.up).toFixed(2)} s at up to ${fast(hips.up).toFixed(2)} m/s; legs ${mm(-deep)} apart at the least (${where})`);
  }
});

test('trail dog gait: put down beside a bike that stands she sits there from the first picture on: no leg of hers has still to find its place', (t) => {
  for (const grade of [0, 0.12, -0.12]) {
    const w = behind(() => ({ s: 100, speed: 0, phase: 'settling' }), { ground: tilt(grade) });
    let last = null, most = 0, where = '';
    w.run(0.4, DT, () => {
      const at = limbsAt(w);
      if (last) at.forEach((leg, k) => leg.forEach((p, i) => {
        const d = Math.hypot(p[0] - last[k][i][0], p[1] - last[k][i][1], p[2] - last[k][i][2]);
        if (d > most) {
          most = d;
          where = `${LEGS[k]}, ${w.time.toFixed(3)} s`;
        }
      }));
      last = at;
    });
    assert.equal(w.st.mode, 'sit');
    // she breathes, and her weight shifts
    assert.ok(most < 0.001, `on a grade of ${grade}: a joint of a leg moves ${mm(most)} in a frame (${where})`);
    t.diagnostic(`grade ${grade}: a joint of a leg moves ${mm(most)} in a frame at the most (${where})`);
  }
});

test('trail dog gait: seated on a slope, across a bank or on a hump she rests on the ground there as she does on the level: her hips over it, each hind paw on it', (t) => {
  const sd = [0, 0], g3 = new Float64Array(3);
  // how high the middle of her hips and the pads of her hind paws are over the ground under each
  const over = (ground) => {
    const w = behind(() => ({ s: 100, speed: 0, phase: 'settling' }), { ground });
    w.run(1);
    assert.equal(w.st.mode, 'sit');
    const pw = poseWorld(skeleton, w.pose), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading), legs = legsOf(pw);
    const [l, r] = ['thighL', 'thighR'].map((n) => pw.wp[ix[n]]);
    const heights = [l.map((x, i) => (x + r[i]) / 2), legs[2][2], legs[3][2]].map(([x, y, z]) => {
      course.fromWorld(w.st.x + x * c + z * s, w.st.z - x * s + z * c, sd, w.st.s);
      w.dog.surface(sd[0], sd[1], g3);
      return w.st.y + y - g3[0];
    });
    return { heights, at: w.st.s };
  };
  const level = over(flat);
  const hump = (s) => 0.05 * Math.max(0, 1 - Math.abs(s - level.at) / 0.15);
  for (const [what, ground] of [['down a slope', tilt(-0.12)], ['up a slope', tilt(0.12)], ['across a bank', (s, d) => 0.25 * d], ['on a hump of 50 mm', hump]]) {
    const off = over(ground).heights.map((x, i) => x - level.heights[i]);
    assert.ok(Math.max(...off.map(Math.abs)) < 0.004, `${what}: hips, left and right hind paw ${off.map(mm).join(', ')} off the ground they rest on`);
    t.diagnostic(`${what}: hips, left and right hind paw ${off.map(mm).join(', ')} off the height they have over level ground`);
  }
});

test('trail dog gait: on a high ridge or across a steep bank she sits with her hind paws on the ground and not in it: each lies from its hock to its pad, and a leg folded as far as it goes holds her hips up', (t) => {
  const sd = [0, 0], g3 = new Float64Array(3);
  // she stops and sits: once both her hind paws are in under her, how deep a pad of them is in the ground at the most, and when; how high her hips rest over it at the end, and how far along the trail those pads are
  const sits = (ground) => {
    const w = behind(slowing(1.35, 0, 3), { ground });
    const over = ([x, y, z]) => {
      course.fromWorld(x, z, sd, w.st.s);
      w.dog.surface(sd[0], sd[1], g3);
      return y - g3[0];
    };
    let deep = -1, when = 0, since = 0;
    w.run(8, DT, () => {
      since = w.st.mode === 'sit' ? since + DT : 0;
      if (since > 0.5) limbsAt(w).forEach(([, , pad], k) => {
        const d = k > 1 && w.gait.down[k] ? -over(pad) : -1;
        if (d > deep) [deep, when] = [d, since];
      });
    });
    assert.equal(w.st.mode, 'sit');
    const legs = limbsAt(w), pw = poseWorld(skeleton, w.pose), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading), [x, y, z] = pw.wp[ix.pelvis];
    const paws = [2, 3].map((k) => (over(legs[k][2]), sd[0]));
    return { deep, when, hips: over([w.st.x + x * c + z * s, w.st.y + y, w.st.z - x * s + z * c]), paws: (paws[0] + paws[1]) / 2 };
  };
  const level = sits(flat), cases = [-0.08, -0.06, 0, 0.06, 0.08].map((off) => [`on a ridge 100 mm high, its top ${off * 100} cm ahead of where her hind pads would be`, (s) => 0.1 * Math.max(0, 1 - Math.abs(s - level.paws - off) / 0.12)]);
  for (const bank of [0.9, -0.9]) cases.push([`across a bank of ${bank}`, (s, d) => bank * d]);
  for (const [what, ground] of cases) {
    const { deep, when, hips } = sits(ground), up = hips - level.hips;
    const said = `${what}: a hind pad gets ${mm(deep)} into the ground (${when.toFixed(2)} s after she began to sit), and her hips rest ${mm(up)} higher over it than on the level`;
    assert.ok(deep < 0.006 && up < 0.04, said);
    t.diagnostic(said);
  }
});

test('trail dog gait: beside a bike that crawls, stops and goes on she walks where she faces, and no leg goes into another', (t) => {
  for (const [what, speed] of [['a crawling bike', (t) => 1.1 + 0.9 * Math.sin(0.35 * t) + 0.15 * Math.sin(2.1 * t)], ['a bike that stops and goes on', (t) => Math.max(0, 1.6 * Math.sin(0.55 * t))]]) {
    let s = 100, clock = 0;
    const at = (t) => {
      s += speed(t) * (t - clock);
      clock = t;
      return { s, speed: speed(t) };
    };
    const w = behind(at, { ground: flat }), aside = [];
    let deep = -1, where = '', was = null;
    w.run(120, DT, () => {
      const { deep: d, who } = crossing(legsOf(poseWorld(skeleton, w.pose)));
      if (d > deep) {
        deep = d;
        where = `${who}, ${w.time.toFixed(2)} s, ${w.st.mode}`;
      }
      const c = Math.cos(w.st.heading), n = Math.sin(w.st.heading);
      if (was && w.st.mode === 'walk' && w.st.speed > 0.2) aside.push(Math.abs((w.st.x - was[0]) * n + (w.st.z - was[1]) * c) / DT / w.st.cadence);
      was = [w.st.x, w.st.z];
    });
    aside.sort((a, b) => a - b);
    assert.ok(deep < 0, `beside ${what}: one leg is ${mm(deep)} into another (${where})`);
    assert.ok(aside[Math.floor(0.95 * aside.length)] < 0.15, `beside ${what}: she walks ${mm(aside[Math.floor(0.95 * aside.length)])} to the side in a stride`);
    t.diagnostic(`beside ${what}: legs ${mm(-deep)} apart at the least (${where}); walking she goes ${mm(aside[Math.floor(0.95 * aside.length)])} aside in a stride or less in 95 of 100 frames, ${mm(aside[aside.length - 1])} at the most`);
  }
});

test('trail dog gait: sitting out of breath she is never still: she shifts her weight, looks round, pants at a changing rate and wags in bursts, and her hips and paws stay where they are', (t) => {
  const w = behind(winded, { ground: flat });
  w.run(21);
  assert.equal(w.st.mode, 'sit');
  const turn = (b) => 2 * Math.atan2(w.pose.q[b * 4 + 1], w.pose.q[b * 4 + 3]);
  const chest = [], head = [], jaw = [], tail = [], hips = [], poses = [];
  w.run(24, DT, () => {
    chest.push(turn(ix.chest) + turn(ix.loin));
    head.push(turned(poseWorld(skeleton, w.pose).wq[ix.head], [1, 0, 0]));
    jaw.push(-zTurn(w.pose.q, ix.jaw) / skeleton.dims.jawOpen);
    tail.push(turned(poseWorld(skeleton, w.pose).wq[ix.tail2], [-1, 0, 0])[2]);
    hips.push([w.pose.p[0], w.pose.p[1], w.pose.p[2]]);
    poses.push(Float64Array.from(w.pose.q));
  });
  w.m.check('sitting', { drift: 0.002 });
  const range = (a) => Math.max(...a) - Math.min(...a);
  // in every second her chest, neck or head turns: no pose is held
  let still = 0;
  for (let i = 60; i < poses.length; i += 60) {
    let most = 0;
    for (const b of [ix.chest, ix.neck, ix.head]) {
      const o = b * 4, a = poses[i - 60], q = poses[i];
      most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(a[o] * q[o] + a[o + 1] * q[o + 1] + a[o + 2] * q[o + 2] + a[o + 3] * q[o + 3]))));
    }
    if (most < 0.004) still++;
  }
  assert.equal(still, 0, `${still} of 24 seconds with chest, neck and head as they were`);
  assert.ok(range(chest) > 0.04, `her chest turns ${range(chest).toFixed(3)} rad as her weight shifts`);
  const yaw = head.map((n) => Math.atan2(n[2], n[0]));
  assert.ok(range(yaw) > 0.3 && range(head.map((n) => n[1])) > 0.1, `her head turns ${range(yaw).toFixed(2)} rad and nods ${range(head.map((n) => n[1])).toFixed(2)}`);
  // her hips and the hind paws under them stay where they are, but for the sway of her wag
  for (let c = 0; c < 3; c++) assert.ok(range(hips.map((h) => h[c])) < 0.004, `her hips move ${mm(range(hips.map((h) => h[c])))}`);
  // panting: the time from one breath to the next changes, and she pants as fast as small dogs do, four to six times a second
  const beats = [];
  for (let i = 1; i < jaw.length - 1; i++) {
    const [a, b, c] = jaw.slice(i - 1, i + 2);
    if (b > a && b >= c && b > 0.5) beats.push((i + (0.5 * (a - c)) / (a - 2 * b + c)) * DT);
  }
  const breath = spread(beats.slice(1).map((v, i) => v - beats[i]).filter((v) => v < 0.5));
  assert.ok(breath.cv > 0.05 && breath.mean > 0.17 && breath.mean < 0.25, `she pants every ${breath.mean.toFixed(2)} s, spread ${(100 * breath.cv).toFixed(0)} %`);
  // the tail sweeps in bursts: seconds with a sweep and seconds without
  let wags = 0, rests = 0;
  for (let i = 60; i <= tail.length; i += 60) {
    if (range(tail.slice(i - 60, i)) > 0.35) wags++;
    else if (range(tail.slice(i - 60, i)) < 0.2) rests++;
  }
  assert.ok(wags >= 5 && rests >= 3, `her tail sweeps in ${wags} of 24 seconds and lies still in ${rests}`);
  t.diagnostic(`sitting 24 s: chest ${range(chest).toFixed(3)} rad, head yaw ${range(yaw).toFixed(2)} rad, breath ${breath.mean.toFixed(2)} s cv ${(100 * breath.cv).toFixed(0)} %, tail sweeps ${wags} s, still ${rests} s`);
});

test('trail dog gait: a shake rolls her head and throws her ears, a grin shows in her face and leaves her mouth shut, a dash bends her further, and a figure with a face gets her blinks', () => {
  // (without cocking her head, which rolls it as well)
  const w = behind(stopping, { ground: flat, gait: { head: { cock: [1e9, 1e9, 1, 2, 0.4, 1.2] } } });
  w.pose.face = new Float64Array(4);
  w.run(9);
  const face = w.pose.face;
  const roll = () => -Math.asin(turned(poseWorld(skeleton, w.pose).wq[ix.head], [0, 0, 1])[1]);
  // sitting: she blinks now and then, and her eyes are open between
  let blinks = 0, shut = 0, frames = 0, was = 0;
  w.run(10, DT, () => {
    for (const v of face) assert.ok(v >= 0 && v <= 1, `a face value of ${v}`);
    if (face[0] > 0.9 && was <= 0.9) blinks++;
    if (face[0] > 0.05) shut++;
    was = face[0];
    frames++;
  });
  assert.ok(blinks >= 1 && blinks <= 8 && shut / frames < 0.2, `${blinks} blinks in 10 s, lids moving ${(100 * shut / frames).toFixed(0)} % of the time`);
  // the events are the follower's: played here by hand on a state that stands still
  const play = (event, seconds, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      w.st.event = event;
      w.st.eventTime = i * DT;
      w.gait.update(DT, w.st, w.pose);
      w.m.sample(DT);
      each();
    }
    w.st.event = '';
    w.st.eventTime = 0;
  };
  let lo = 0, hi = 0, ears = 0;
  play('shake', 0.7, () => {
    lo = Math.min(lo, roll());
    hi = Math.max(hi, roll());
    ears = Math.max(ears, w.gait.springs[4], w.gait.springs[7]);
  });
  assert.ok(lo < -0.1 && hi > 0.1 && hi - lo > 0.5, `a shake rolls her head ${lo.toFixed(2)} to ${hi.toFixed(2)} rad`);
  assert.ok(ears > 0.4, `her ears fly ${ears.toFixed(2)} rad out`);
  for (let i = 0; i < 60; i++) w.gait.update(DT, w.st, w.pose);
  assert.ok(Math.abs(roll()) < 0.2, `after the shake her head is level again: ${roll().toFixed(2)} rad`);
  // one that is broken off while her head is far over, as the bike sets off: it runs out, and her head does not jump level from one frame to the next
  let at = roll(), step = 0;
  const steps = () => { step = Math.max(step, Math.abs(roll() - at)); at = roll(); };
  play('shake', 0.38, steps);
  const over = at;
  for (let i = 0; i < 15; i++) { w.gait.update(DT, w.st, w.pose); steps(); }
  assert.ok(Math.abs(over) > 0.3 && step < 0.26 && Math.abs(at) < 0.1, `broken off at ${over.toFixed(2)} rad, it turns by ${step.toFixed(2)} a frame at the most and ends at ${at.toFixed(2)}`);
  let jaw = 0, grin = 0;
  play('grin', 1.2, () => {
    jaw = Math.max(jaw, w.gait.springs[13]);
    grin = Math.max(grin, face[3]);
  });
  assert.ok(jaw < 0.03 && grin > 0.9, `at a grin her mouth opens by ${jaw.toFixed(3)}, the face's grin ${grin.toFixed(2)}`);
  w.m.check('events sitting', { drift: 0.002 });
  // a dash: the same gallop with and without it
  const arch = (dash) => {
    const g = behind(steady(7), { ground: flat });
    g.run(4);
    let least = Infinity, most = -Infinity;
    for (let i = 0; i < 30; i++) {
      g.time += DT;
      Object.assign(g.bike, { s: 100 + 7 * g.time, speed: 7 });
      g.dog.update(DT, g.bike);
      if (dash) {
        g.st.event = 'dash';
        g.st.eventTime = i * DT;
      }
      g.gait.update(DT, g.st, g.pose);
      g.m.sample(DT);
      const bend = zTurn(g.pose.q, ix.loin) + zTurn(g.pose.q, ix.chest);
      least = Math.min(least, bend);
      most = Math.max(most, bend);
    }
    g.m.check(dash ? 'a dash' : 'no dash', { drift: 0.002, under: 0.001, speed: 90 });
    return most - least;
  };
  const plain = arch(false), dash = arch(true);
  assert.ok(dash > plain * 1.08, `her back bends ${dash.toFixed(3)} rad through a dash, ${plain.toFixed(3)} without`);
  // a pose without a face is left without one
  const bare = behind(steady(7), { ground: flat });
  delete bare.pose.face;
  bare.run(1);
  assert.ok(!('face' in bare.pose));
  bare.m.check('a pose without a face', { drift: 0.002, under: 0.001, speed: 90 });
});

// ------------------------------------------------------------------ joints, trunk, head and eyes as a real dog has them go

const middle = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
// how a bone is turned, by its turn in the world of a pose: to her right, nose up, and over to her right, radians
const turnsOf = (q) => {
  const f = turned(q, [1, 0, 0]), r = turned(q, [0, 0, 1]);
  return [Math.atan2(f[2], f[0]), Math.asin(f[1]), -Math.asin(r[1])];
};
// How many degrees each of some angles goes through in a stride, the middle one of the strides of so many seconds. angles: gives them in radians for a pose
const inStride = (w, seconds, angles) => {
  const all = [];
  let least = null, most = null, last = w.st.phase;
  w.run(seconds, DT, () => {
    const a = angles(poseWorld(skeleton, w.pose));
    if (w.st.phase < last - 0.5) {
      if (least) all.push(least.map((x, i) => deg(most[i] - x)));
      least = most = null;
    }
    last = w.st.phase;
    least = least ? least.map((x, i) => Math.min(x, a[i])) : a;
    most = most ? most.map((x, i) => Math.max(x, a[i])) : a;
  });
  return all[0].map((_, i) => middle(all.map((s) => s[i])));
};
// A bike that stands until `t0` and then speeds up to `v`, and one that goes at `v` and from `t0` on slows to `to`.
const setting = (v, t0) => (t) => {
  const g = Math.max(t - t0, 0), up = Math.min(g, v / 3);
  return { s: 100 + 1.5 * up * up + v * (g - up), speed: 3 * up, phase: t < t0 ? 'settling' : 'riding' };
};
const slowing = (v, to, t0, s0 = 100) => (t) => {
  const g = Math.max(t - t0, 0), by = Math.min(g, (v - to) / 4);
  return { s: s0 + v * Math.min(t, t0) + v * by - 2 * by * by + to * (g - by), speed: v - 4 * by };
};
// A point she is to look at: so many degrees to her right and up, and m off, seen from her eyes.
const lookAt = (w, right, up, far, kind) => {
  const a = right / 57.2958, b = up / 57.2958, x = far * Math.cos(b) * Math.cos(a), z = far * Math.cos(b) * Math.sin(a), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading), e = w.gait.eye;
  w.st.look.set([e[0] + x * c + z * s, e[1] + far * Math.sin(b), e[2] - x * s + z * c]);
  w.st.lookAt = kind;
};
const waits = () => ({ s: 100, speed: 0, phase: 'settling' });

test('trail dog gait: at a trot the joints of her legs go about as far as those of trotting dogs do: none is thrown', (t) => {
  // degrees in a stride at the trot dogs of her size settle into, and how far off that she may be
  const REAL = [['shoulder', 33, 21], ['elbow', 68, 10], ['carpus', 152, 42], ['stifle', 55, 14], ['hock', 60, 14]];
  // (the blade slides on her ribs, and the shoulder joint with it)
  const shoulder = (pw) => {
    const [a, b, c] = ['scapulaL', 'upperArmL', 'forearmL'].map((n) => pw.wp[ix[n]]), u = a.map((x, i) => x - b[i]), v = c.map((x, i) => x - b[i]);
    return Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v)));
  };
  for (const v of [1.35, 1.8]) {
    const w = behind(steady(v), { ground: flat });
    w.run(4);
    const far = inStride(w, 12, (pw) => [shoulder(pw), ...['forearmL', 'frontPawL', 'shankL', 'hindPawL'].map((n) => zTurn(w.pose.q, ix[n]))]);
    const said = `a trot at ${v} m/s: ${REAL.map(([joint, real], i) => `${joint} ${far[i].toFixed(0)} deg (${real})`).join(', ')}`;
    assert.ok(REAL.every(([, real, off], i) => Math.abs(far[i] - real) < off), said);
    t.diagnostic(said);
  }
});

test('trail dog gait: at a gallop her hips and her shoulders turn and roll with the legs that lead, her tail streams out behind her, and her head nods a little with her neck', (t) => {
  for (const v of [5, 7]) {
    const w = behind(steady(v), { ground: flat });
    w.run(4);
    let tail = 0, end = 0, n = 0;
    const far = inStride(w, 15, (pw) => {
      const hips = turnsOf(pw.wq[ix.pelvis]), chest = turnsOf(pw.wq[ix.chest]), b = pw.wp[ix.tail2], a = pw.wp[ix.tail1];
      tail += Math.asin((b[1] - a[1]) / Math.hypot(...b.map((x, i) => x - a[i])));
      end += Math.asin(turned(pw.wq[ix.tail3], [...skeleton.dims.tailTip, 0])[1] / Math.hypot(...skeleton.dims.tailTip));
      n++;
      return [hips[0], hips[2], chest[0], turnsOf(pw.wq[ix.head])[1], zTurn(w.pose.q, ix.jaw)];
    });
    const up = deg(tail / n), said = `${v} m/s: her hips turn ${far[0].toFixed(1)} deg and roll ${far[1].toFixed(1)} in a stride, her shoulders turn ${far[2].toFixed(1)}, her head nods ${far[3].toFixed(1)}, her jaw goes ${far[4].toFixed(1)} with her breath; her tail points ${up.toFixed(0)} deg up, its white end ${deg(end / n).toFixed(0)}`;
    assert.ok(far[0] > 3.5 && far[0] < 10 && far[1] > 3.5 && far[1] < 8 && far[2] > 3 && far[2] < 8, said);
    // (it is made with a curve up to its end: the wind of her speed lays that back too, or its white hair stands up where the rest streams)
    assert.ok(Math.abs(up) < 16 && Math.abs(deg(end / n)) < 24, said);
    assert.ok(far[3] > 1.5 && far[3] < 8 && far[4] > 3, said);
    t.diagnostic(said);
  }
});

test('trail dog gait: as she sets out at a trot her paws find its beat in turn: the two fore ones do not come down together', (t) => {
  const gaps = [];
  for (let i = 0; i < 24; i++) {
    const t0 = 4 + (i % 7) * 0.137, w = behind(setting(1.35, t0), { ground: flat, seed: 5 + i }), falls = [[], []], was = [1, 1];
    w.run(t0);
    w.run(3, 1 / 120, () => {
      for (let k = 0; k < 2; k++) {
        if (w.gait.down[k] && !was[k]) falls[k].push(w.time);
        was[k] = w.gait.down[k];
      }
    });
    // share of a stride between two landings of theirs, the least of this start
    gaps.push(Math.min(...falls[0].flatMap((a) => falls[1].map((b) => Math.abs(a - b) * w.st.cadence))));
  }
  const together = gaps.filter((g) => g < 0.15).length;
  assert.ok(together <= 1, `in ${together} of 24 starts her two fore paws land within 0.15 of a stride`);
  t.diagnostic(`24 starts: her two fore paws land ${Math.min(...gaps).toFixed(2)} of a stride apart at the least, ${middle(gaps).toFixed(2)} in the middle one`);
});

test('trail dog gait: as she slows from a gallop to a trot she gathers first: she does not tip over her fore legs with her rump in the air', (t) => {
  const rows = [];
  let gathered = 0;
  for (let i = 0; i < 16; i++) {
    const t0 = 4 + (i % 11) * 0.0613, w = behind(slowing(5, 1.35, t0), { ground: flat, seed: 5 + i });
    w.run(t0);
    let nose = 0, rump = -1, mode = 'gallop';
    w.run(3, DT, () => {
      // (the change itself comes as her hind paws are about to land)
      if (mode === 'gallop' && w.st.mode === 'trot' && (w.st.phase > 0.9 || w.st.phase < 0.27)) gathered++;
      mode = w.st.mode;
      const pw = poseWorld(skeleton, w.pose);
      nose = Math.min(nose, deg(turnsOf(pw.wq[ix.chest])[1]));
      rump = Math.max(rump, pw.wp[ix.pelvis][1] + turned(pw.wq[ix.pelvis], [0, 0.045, 0])[1] - pw.wp[ix.chest][1] - turned(pw.wq[ix.chest], points.withers.p)[1]);
    });
    assert.equal(w.st.mode, 'trot');
    rows.push([nose, rump]);
  }
  const nose = rows.map((r) => r[0]), rump = rows.map((r) => r[1]), said = `16 times: her chest points ${middle(nose).toFixed(1)} deg down at the most, ${Math.min(...nose).toFixed(1)} the worst time, her croup is ${mm(middle(rump))} over her withers, ${mm(Math.max(...rump))} the worst time`;
  assert.ok(middle(nose) > -14.6 && Math.min(...nose) > -18 && Math.max(...rump) < 0.034, said);
  assert.ok(gathered >= 15, `${gathered} of 16 changes come as her hind paws are about to land`);
  t.diagnostic(said);
});

test('trail dog gait: as she slows on the slopes of the trail no paw that stands hangs over the ground for longer than the eye sees', (t) => {
  const spells = [], sd = [0, 0], g3 = new Float64Array(3);
  for (let i = 0; i < 24; i++) {
    const t0 = 2 + (i % 11) * 0.0613, w = behind(slowing(i % 2 ? 7 : 5, i % 3 ? 0 : 1.35, t0, 40 + 27 * i), { seed: 5 + i }), up = [0, 0, 0, 0];
    w.run(t0);
    w.run(3, DT, () => {
      const pw = poseWorld(skeleton, w.pose), c = Math.cos(w.st.heading), s = Math.sin(w.st.heading);
      legsOf(pw).forEach(([, , pad], k) => {
        // (neither its pad nor the sole of its toes is on it)
        const under = -skeleton.dims[k > 1 ? 'hindToes' : 'frontToes'][1];
        const over = [pad, ...[0, 0.022].map((x) => turned(pw.wq[TOES[k]], [x, under, 0]).map((v, i) => v + pw.wp[TOES[k]][i]))].map(([x, y, z]) => {
          course.fromWorld(w.st.x + x * c + z * s, w.st.z - x * s + z * c, sd, w.st.s);
          w.dog.surface(sd[0], sd[1], g3);
          return w.st.y + y - g3[0];
        });
        const hangs = w.st.mode !== 'sit' && w.gait.down[k] && Math.min(...over) > 0.004;
        if (!hangs && up[k]) spells.push(up[k]);
        up[k] = hangs ? up[k] + DT * 1000 : 0;
      });
    });
  }
  spells.sort((a, b) => b - a);
  const long = spells.filter((s) => s > 60).length, said = `24 times: a standing paw hangs more than 4 mm over the ground ${spells.length} times, ${(spells[0] || 0).toFixed(0)} ms at the longest, ${long} times for more than 60 ms`;
  t.diagnostic(said);
  assert.ok(!long && spells.length < 55, said);
});

test('trail dog gait: at rest somebody behind her gets a look over her shoulder now and then, and she looks ahead again between two: her head is not held round for him', (t) => {
  const w = behind(waits, { ground: flat, seed: 3 });
  w.run(5);
  w.sees = () => lookAt(w, 160, 10, 4, 'camera');
  const spells = [];
  let last = null, fast = 0, far = 0;
  w.run(60, DT, () => {
    if (w.gait.sight.lookAt !== (spells.at(-1) || [])[0]) spells.push([w.gait.sight.lookAt, 0]);
    spells.at(-1)[1] += DT;
    const yaw = deg(turnsOf(poseWorld(skeleton, w.pose).wq[ix.head])[0]);
    if (last !== null) fast = Math.max(fast, Math.abs(yaw - last) / DT);
    last = yaw;
    far = Math.max(far, Math.abs(yaw));
  });
  const at = (kind) => spells.slice(1, -1).filter((s) => s[0] === kind).map((s) => s[1]), over = at('camera'), ahead = at('ahead');
  const said = `in a minute she looks round ${over.length} times, for ${over.map((s) => s.toFixed(1)).join(', ')} s, and ahead for ${ahead.map((s) => s.toFixed(1)).join(', ')} s between; her head goes ${far.toFixed(0)} deg round at up to ${fast.toFixed(0)} deg/s`;
  assert.ok(over.length >= 3 && Math.max(...over) < 2.5 && Math.min(...ahead) > 4, said);
  assert.ok(far > 50 && far < 100 && fast < 420, said);
  // and one who comes round in front of her she looks at, and goes on looking at
  w.sees = () => lookAt(w, 20, 10, 4, 'camera');
  w.run(6);
  assert.equal(w.gait.sight.lookAt, 'camera');
  assert.deepEqual([...w.gait.sight.look], [...w.st.look]);
  t.diagnostic(said);
});

// Her nose and her eyes for so many seconds, in degrees up, averages: the way from her eyes to what she looks at, her nose, and how far off it her eyes are
const carried = (w, seconds, kind = null) => {
  const gaze = createGaze(5), sum = [0, 0, 0];
  let n = 0;
  w.run(seconds, DT, () => {
    const q = poseWorld(skeleton, w.pose).wq[ix.head], m = w.gait.world, { look, lookAt: what } = w.gait.sight;
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => {
      const a = turned(q, v), b = [0, 1, 2].map((c) => m[c] * a[0] + m[4 + c] * a[1] + m[8 + c] * a[2]), l = Math.hypot(...b);
      return b.map((x) => x / l);
    });
    const to = look.map((x, c) => x - w.gait.eye[c]), aim = axes.map((a) => 20 * (a[0] * to[0] + a[1] * to[1] + a[2] * to[2]));
    const [x, y] = gaze.step(DT, aim, what, [...axes[0], 0, ...axes[1], 0, ...axes[2], 0, 0, 0, 0, 1]).gaze;
    if (w.time < w.from || (kind && what !== kind)) return;
    const up = Math.cos(y) * Math.cos(x) * axes[0][1] + Math.sin(y) * axes[1][1] + Math.cos(y) * Math.sin(x) * axes[2][1], sight = Math.asin(to[1] / Math.hypot(...to));
    [sight, Math.asin(axes[0][1]), Math.asin(up) - sight].forEach((v, i) => (sum[i] += deg(v)));
    n++;
  });
  return sum.map((v) => v / n);
};

test('trail dog gait: before a lens she carries her nose under the line of her sight, the less so the steeper she looks up, and her eyes find it all the same', (t) => {
  // the lens stands still, as a person does, so many metres from where her eyes are as she comes to sit
  for (const far of [0.6, 3]) {
    let last = Infinity;
    for (const [up, least, most] of [[0, 8, 16], [12, 8, 16], [24, 6, 16], [45, 0, 12], [62, -3, 10]]) {
      const w = behind(waits, { ground: flat });
      w.run(3);
      lookAt(w, 10, up, far, 'camera');
      const at = Float64Array.from(w.st.look);
      w.sees = () => {
        w.st.look.set(at);
        w.st.lookAt = 'camera';
      };
      w.from = w.time + 3;
      const [sight, nose, off] = carried(w, 12), under = sight - nose, said = `a lens ${far} m off and ${up} deg over her: her nose is ${under.toFixed(1)} deg under the way to it, her eyes ${off.toFixed(1)} off`;
      t.diagnostic(said);
      assert.ok(under > least && under < most && Math.abs(off) < 2, said);
      assert.ok(under < last + 3, said);
      last = under;
    }
  }
  // out of breath after a run, with her mouth open, she holds it higher than once she has got it back, before the same lens
  const w = behind(winded, { ground: flat });
  w.run(20);
  w.sees = () => lookAt(w, 10, 12, 1.5, 'camera');
  const held = [0, 0].map((_, i) => {
    w.run(i ? 16 : 2);
    w.from = w.time;
    const jaw = w.gait.springs[13], [sight, nose, off] = carried(w, 10), said = `her mouth open by ${jaw.toFixed(2)}: her nose is ${(sight - nose).toFixed(1)} deg under the way to a lens, her eyes ${off.toFixed(1)} off`;
    t.diagnostic(said);
    assert.ok(i ? jaw < 0.05 : jaw > 0.5, said);
    assert.ok(Math.abs(off) < 2, said);
    return sight - nose;
  });
  assert.ok(held[0] > 1 && held[0] < held[1] - 2, `panting her nose is ${held[0].toFixed(1)} deg under the way to a lens, and ${held[1].toFixed(1)} with her mouth shut`);
});

test('trail dog gait: on her way she carries her nose a little below level and at a gallop no higher, and for what stands higher her eyes do the more of it the faster she goes', (t) => {
  let was = Infinity;
  for (const v of [0.9, 1.8, 7]) {
    const ahead = behind(steady(v), { ground: flat });
    ahead.sees = () => lookAt(ahead, 0, 0, 6, 'ahead');
    ahead.from = 4;
    const [, nose, off] = carried(ahead, 16), up = behind(steady(v), { ground: flat });
    up.sees = () => lookAt(up, 10, 12, 3, 'camera');
    up.from = 4;
    const [, high, miss] = carried(up, 16);
    const said = `${v} m/s: looking ahead her nose is ${nose.toFixed(1)} deg up and her eyes are ${off.toFixed(1)} off, for a lens 12 deg up ${high.toFixed(1)} and ${miss.toFixed(1)}`;
    t.diagnostic(said);
    assert.ok(nose < -5 && nose > -18 && nose < was + 1.5 && Math.abs(off) < 2, said);
    assert.ok(high < 5 && high > nose + 4 && Math.abs(miss) < 3, said);
    was = nose;
  }
});

test('trail dog gait: sitting she looks up at somebody who stands over her, with her neck up, and running she does not throw her head back', (t) => {
  const up = (w, seconds) => {
    let sum = 0, n = 0;
    w.sees = () => lookAt(w, 15, 50, 1.6, 'camera');
    w.run(seconds, DT, () => {
      if (++n > 90) sum += deg(turnsOf(poseWorld(skeleton, w.pose).wq[ix.head])[1]);
    });
    return sum / (n - 90);
  };
  const sits = behind(waits, { ground: flat }), runs = behind(steady(5), { ground: flat });
  sits.run(5);
  runs.run(5);
  const a = up(sits, 5), b = up(runs, 5), said = `for somebody 50 deg up her nose points ${a.toFixed(0)} deg up sitting and ${b.toFixed(0)} running`;
  // (her nose lies under the line of her sight, and her eyes, which go 22 degrees up at the most, make that good)
  const whole = a + deg(GAIT.head.carry.low[0]);
  assert.ok(whole > 42 && whole < 58 && 50 - a < 18 && b < 32, said);
  t.diagnostic(said);
});

test('trail dog gait: cool and waiting she holds still: her nose stays where it is for seconds at a time, and now and then she swallows, cocks her head or taps', (t) => {
  let quiet = 0, frames = 0, longest = 0, gulps = 0, cocks = 0, taps = 0;
  for (const seed of [1, 2, 3]) {
    const w = behind(waits, { ground: flat, seed });
    w.sees = () => lookAt(w, 12, 8, 4, 'camera');
    w.run(10);
    let last = null, still = 0, cocked = 0, was = [1, 1];
    const nod = [];
    w.run(120, DT, () => {
      const pw = poseWorld(skeleton, w.pose), nose = turned(pw.wq[ix.head], [0.1, 0, 0]).map((x, i) => x + pw.wp[ix.head][i]);
      still = last && Math.hypot(...nose.map((x, i) => x - last[i])) / DT < 0.002 ? still + DT : 0;
      last = nose;
      if (still) quiet++;
      frames++;
      longest = Math.max(longest, still);
      // a swallow with her mouth shut: two degrees down in a tenth of a second and up again in less than half a second
      nod.push(deg(w.gait.springs[1]));
      const i = nod.length - 25;
      if (i > 6 && nod[i] < nod[i - 1] && nod[i] <= nod[i + 1] && nod[i - 6] - nod[i] > 1.2 && nod[i + 24] - nod[i] > 1) gulps++;
      const tilt = Math.abs(w.gait.springs[2]) > 0.06;
      if (tilt && !cocked) cocks++;
      cocked = tilt;
      for (let k = 0; k < 2; k++) {
        if (was[k] && !w.gait.down[k]) taps++;
        was[k] = w.gait.down[k];
      }
    });
    assert.equal(w.st.mode, 'sit');
  }
  const said = `six minutes: her nose goes less than 2 mm/s ${(100 * quiet / frames).toFixed(0)} % of the time, ${longest.toFixed(1)} s on end; ${gulps} swallows, ${cocks} cocks of her head, ${taps} taps of her front paws`;
  assert.ok(quiet / frames > 0.2 && longest > 1.5, said);
  assert.ok(gulps >= 3 && gulps <= 24 && cocks >= 4 && cocks <= 24 && taps >= 3 && taps <= 48, said);
  t.diagnostic(said);
});

test('trail dog gait: her mouth comes open once a gallop has made her warm, and when she has panted enough it shuts and stays shut', (t) => {
  const w = behind((s) => (s < 1.7 ? { s: 100 + 1.5 * s * s, speed: 3 * s } : { s: 100 + 1.5 * 1.7 * 1.7 + 5.1 * (s - 1.7), speed: 5.1 }), { ground: flat });
  let opens = 0, ajar = 0;
  w.run(12, DT, () => {
    const jaw = w.gait.springs[13];
    if (!opens && jaw > 0.3) opens = w.time;
    if (jaw > 0.06 && w.pose.tongue[0] < 0.9) ajar += DT;
  });
  const p = behind(winded, { ground: flat, seed: 1 });
  p.run(20);
  let shut = 0, last = 0, again = 0;
  p.run(60, DT, () => {
    const open = p.gait.springs[13] > 0.06;
    if (open && shut > 4) again++;
    if (open) last = p.time;
    shut = open ? 0 : shut + DT;
  });
  const said = `from a stand her mouth comes open after ${opens.toFixed(1)} s, and is open without her tongue out for ${ajar.toFixed(1)}; stopped from 16 s of gallop she pants until ${(last - 18).toFixed(0)} s after it`;
  assert.ok(opens > 1.3 && opens < 4 && ajar < 1, said);
  assert.ok(again === 0 && last > 30 && last < 55, `${said}, and opens it ${again} times more`);
  t.diagnostic(said);
});

test('trail dog gait: her flanks go out and in with her breath while she rests, and her hind paws lie flat as she sits', (t) => {
  const w = behind(waits, { ground: flat }), flank = [];
  w.run(8);
  const beats = [];
  w.run(20, DT, () => {
    const f = w.pose.flesh[9];
    flank.push(f);
    const n = flank.length;
    if (n > 2 && flank[n - 2] > flank[n - 3] && flank[n - 2] >= f && flank[n - 2] > 0.3) beats.push(w.time);
  });
  const range = Math.max(...flank) - Math.min(...flank), said = `her flanks go ${range.toFixed(2)} with ${beats.length} breaths in 20 s`;
  assert.ok(range > 1 && range < 2 && beats.length >= 6 && beats.length <= 11, said);
  const pw = poseWorld(skeleton, w.pose);
  for (const k of [2, 3]) {
    const [, hock, pad] = legsOf(pw)[k], under = -skeleton.dims.hindToes[1], tip = turned(pw.wq[TOES[k]], [0.022, under, 0])[1] + pw.wp[TOES[k]][1];
    assert.ok(Math.abs(pad[1]) < 0.004 && Math.abs(tip) < 0.004 && hock[1] > 0.01 && hock[1] < 0.03, `${LEGS[k]} sitting: hock ${mm(hock[1])}, pad ${mm(pad[1])}, toes ${mm(tip)} over the ground`);
  }
  t.diagnostic(said);
});

test('trail dog gait: sitting her knees keep clear of her fore legs, wherever those came to stand as she stopped and whichever way she looks', (t) => {
  let deep = -1, where = '';
  for (let i = 0; i < 30; i++) {
    const v = [0.7, 1.35, 5][i % 3], t0 = 4 + (i % 11) * 0.0613, w = behind(slowing(v, 0, t0), { ground: flat, seed: 5 + i });
    w.run(t0 + v / 4 + 0.5);
    w.sees = () => lookAt(w, i % 2 ? 80 : -80, 0, 3, 'camera');
    w.run(4, DT, () => {
      const at = crossing(legsOf(poseWorld(skeleton, w.pose)));
      if (at.deep > deep) [deep, where] = [at.deep, `${at.who}, stop ${i}, ${(w.time - t0).toFixed(2)} s after it began, ${w.st.mode}`];
    });
    assert.equal(w.st.mode, 'sit');
  }
  const said = `30 stops: her legs come as near to one another as ${mm(-deep)} (${where})`;
  assert.ok(deep < -0.006, said);
  t.diagnostic(said);
});

test('trail dog gait: for a joyful bound she goes down first and then up, and her paws still stand nearly as long', (t) => {
  const rows = [[], []], stands = [[], []];
  const [plain, bound] = [0, 1].map(() => behind(steady(5), { ground: flat, seed: 1 }));
  for (const w of [plain, bound]) w.run(6.1);
  for (const [i, w] of [plain, bound].entries()) {
    const on = [0, 0, 0, 0];
    for (let n = 0; n < 48; n++) {
      w.time += DT;
      Object.assign(w.bike, { s: 100 + 5 * w.time, speed: 5 });
      w.dog.update(DT, w.bike);
      if (i && n < 30) {
        w.st.event = 'bound';
        w.st.eventTime = n * DT;
      } else if (i) w.st.event = '';
      w.gait.update(DT, w.st, w.pose);
      w.m.sample(DT);
      rows[i].push(poseWorld(skeleton, w.pose).wp[ix.chest][1]);
      for (let k = 0; k < 4; k++) {
        if (w.gait.down[k]) on[k]++;
        else {
          if (on[k]) stands[i].push(on[k]);
          on[k] = 0;
        }
      }
    }
    w.m.check(i ? 'a bound' : 'no bound', { drift: 0.005, under: 0.001, speed: 90 });
  }
  const over = rows[1].map((y, n) => y - rows[0][n]), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, low = Math.min(...over), high = Math.max(...over);
  const said = `a bound takes her shoulders ${mm(-low)} down and then ${mm(high)} up, and a paw stands ${(100 * mean(stands[1]) / mean(stands[0])).toFixed(0)} % as long`;
  assert.ok(low < -0.005 && low > -0.016 && high > 0.014 && high < 0.032 && over.indexOf(low) < over.indexOf(high) && mean(stands[1]) > 0.82 * mean(stands[0]), said);
  t.diagnostic(said);
});

// ------------------------------------------------------------------ the same run twice, a new run, a bad state

test('trail dog gait: the same states give the same poses, reset starts her again, and a state that is not finite is left out', () => {
  // the follower's states of one run, kept
  const src = behind(stopping, { ground: flat });
  const states = [];
  src.run(10, DT, () => states.push({ ...src.st, look: Float64Array.from(src.st.look), leap: { ...src.st.leap } }));
  const play = (gait, pose) => {
    const out = [];
    for (const st of states) {
      gait.update(DT, st, pose);
      out.push(Float64Array.from(pose.q), Float64Array.from(pose.p), Float64Array.from(gait.feet));
    }
    return out;
  };
  const a = createGait({ skeleton, seed: 3 }), b = createGait({ skeleton, seed: 3 });
  const pa = createPose(skeleton), pb = createPose(skeleton);
  const first = play(a, pa);
  assert.deepEqual(play(b, pb), first, 'two gaits with one seed');
  // after any other run, reset and the same states give the same poses again
  const other = behind(steady(4), { ground: flat });
  other.run(1, DT, () => b.update(DT, other.st, pb));
  b.reset();
  assert.deepEqual(play(b, pb), first, 'after reset');
  // a state with a number that is not finite changes nothing
  const kept = Float64Array.from(pa.q), feet = Float64Array.from(a.feet);
  for (const key of ['x', 'y', 'z', 'heading']) {
    a.update(DT, { ...states[states.length - 1], [key]: NaN }, pa);
    assert.deepEqual(pa.q, kept, key);
    assert.deepEqual(a.feet, feet, key);
  }
  a.update(DT, states[states.length - 1], pa);
  for (const x of pa.q) assert.ok(Number.isFinite(x));
});

// ------------------------------------------------------------------ cost

// Runs in its own process: the heap of a test run is shared with everything else it has loaded.
function cost() {
  const code = `
    import { createCourse } from ${JSON.stringify(new URL('../src/trail/course.js', import.meta.url).href)};
    import { buildScatter } from ${JSON.stringify(new URL('../src/trail/scatter.js', import.meta.url).href)};
    import { createFollow } from ${JSON.stringify(new URL('../src/trail/dog/follow.js', import.meta.url).href)};
    import { createSkeleton, createPose } from ${JSON.stringify(new URL('../src/trail/dog/skeleton.js', import.meta.url).href)};
    import { createGait, FOLLOW } from ${JSON.stringify(new URL('../src/trail/dog/gait.js', import.meta.url).href)};
    const course = createCourse();
    const scatter = buildScatter(course);
    const skeleton = createSkeleton();
    function count(fn) {
      for (let i = 0; i < 30000; i++) fn(i);
      const calls = 4000;
      let least = Infinity;
      for (let run = 0; run < 7; run++) {
        const before = process.memoryUsage().heapUsed;
        for (let i = 0; i < calls; i++) fn(i);
        const grown = process.memoryUsage().heapUsed - before;
        if (grown >= 0 && grown < least) least = grown;
      }
      return least / calls;
    }
    const out = { bytes: {}, us: {}, modes: [] };
    // laps of a stretch of the real trail at each speed, the follower and the gait every frame
    for (const [name, from, to, v] of [['gallop', 100, 300, 7], ['rocks', 300, 420, 6], ['trot', 100, 700, 1.8], ['walk', 100, 700, 0.7]]) {
      const dog = createFollow({ course, scatter, tune: FOLLOW });
      for (const p of dog.prepare()) void p;
      const gait = createGait({ skeleton, surface: dog.surface, course });
      const pose = createPose(skeleton);
      const bike = { s: from, speed: v, phase: 'riding', lean: 0, air: false };
      dog.place(bike);
      const step = () => {
        bike.s += v / 60;
        if (bike.s > to) { bike.s = from; dog.place(bike); }
        dog.update(1 / 60, bike);
        gait.update(1 / 60, dog.state, pose);
      };
      out.bytes[name] = count(step);
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < 20000; i++) step();
      out.us[name] = Number(process.hrtime.bigint() - t0) / 1e3 / 20000;
      out.modes.push(dog.state.mode);
    }
    console.log(JSON.stringify(out));
  `;
  // compiled on this thread, so a measure never runs on code still waiting for the optimiser
  return JSON.parse(execFileSync(process.execPath, ['--no-concurrent-recompilation', '--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail dog gait: the follower and the gait together allocate nothing after warm-up and take a few microseconds a frame', (t) => {
  const r = cost();
  assert.deepEqual(r.modes, ['gallop', 'gallop', 'trot', 'walk']);
  // one boxed number a frame would be 16 bytes
  for (const [name, b] of Object.entries(r.bytes)) assert.ok(b < 4, `${name}: ${b.toFixed(2)} bytes a frame`);
  // the budget is 300 microseconds for her whole update
  for (const [name, us] of Object.entries(r.us)) assert.ok(us < 100, `${name}: ${us.toFixed(1)} microseconds a frame`);
  t.diagnostic(`bytes a frame: ${Object.entries(r.bytes).map(([k, b]) => `${k} ${b.toFixed(2)}`).join(', ')}; microseconds a frame: ${Object.entries(r.us).map(([k, u]) => `${k} ${u.toFixed(1)}`).join(', ')}`);
});

// ------------------------------------------------------------------ the whole ride

// The real bike, rider and session with the dog behind them and the gait on her, as the scene will run them.
function ride(cruise, dt = DT) {
  const scatter = buildScatter(course);
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points: course.profilePoints(), features: course.features }) });
  sim.controls.riderMass = 80;
  const rider = createRider({ sim, course });
  rider.cruise = cruise;
  const session = createSession({ sim, course, rider });
  const bikePose = createBikePose({ sim, course });
  const dog = createFollow({ course, scatter, tune: FOLLOW });
  const gait = createGait({ skeleton, surface: dog.surface, course });
  const pose = createPose(skeleton);
  const w = { dog, st: dog.state, gait, pose, time: 0, bike: { s: 0, speed: 0, phase: 'settling', lean: 0, air: false }, cam: { position: [0, 0, 0], target: [0, 0, 0], fov: 50 } };
  w.m = meter(w);
  session.spawn({ at: 0 });
  bikePose.snap();
  const intent = (w.intent = { brake: false, pedal: false, held: false });
  w.frame = () => {
    // the sim keeps its own step whatever her frame is
    const n = Math.max(1, Math.round(dt / DT));
    let p = null;
    for (let i = 0; i < n; i++) {
      session.beforeStep(dt / n, intent);
      sim.step(dt / n);
      p = bikePose.update(dt / n, false);
    }
    w.time += dt;
    const tyre = sim.telemetry.tyre;
    Object.assign(w.bike, { s: p.sRef, speed: p.speed, phase: session.phase, lean: p.lean, air: !tyre.front.active && !tyre.rear.active });
    evaluate('director', p, course, 16 / 9, w.time, w.cam);
    dog.setAvoid(0, w.cam.position[0], w.cam.position[1], w.cam.position[2], 0.8);
    dog.update(dt, w.bike);
    gait.update(dt, dog.state, pose);
    w.m.sample(dt);
  };
  return w;
}

test('trail dog gait, slow: whole rides at cruise 5, 7 and 9, and at 20 and 144 frames a second, with her paws on the trail all the way, no leg through another and none lying on its side', { skip: SLOW }, (t) => {
  for (const [cruise, dt] of [[5, DT], [7, DT], [9, DT], [7, 1 / 20], [7, 1 / 144]]) {
    const w = ride(cruise, dt);
    const what = `cruise ${cruise} at ${Math.round(1 / dt)} frames a second`;
    let deepest = -1, through = '', lean = 0, side = '';
    for (let i = 0; i < 400 / dt && !(w.bike.phase === 'finished' && w.st.mode === 'sit' && w.st.modeTime > 3); i++) {
      w.frame();
      const pw = poseWorld(skeleton, w.pose), legs = legsOf(pw), { deep, who } = crossing(legs), at = `${w.st.mode} at ${w.st.s.toFixed(1)} m`;
      // (in the sit her paws touch)
      assert.ok(deep < 0.001, `${what}: one leg is ${mm(deep)} into another (${who}, ${at})`);
      if (deep > deepest) [deepest, through] = [deep, `${who}, ${at}`];
      const l = w.st.mode === 'sit' || w.st.last === 'sit' ? 0 : leaning(pw, legs);
      if (l > lean) [lean, side] = [l, at];
    }
    // over rocks a paw is drawn up as high as its joint, and there a leg reached across for it lay down on its side
    assert.ok(deg(lean) < 45, `${what}: a leg leans ${deg(lean).toFixed(0)} degrees to the side against her trunk (${side})`);
    assert.ok(w.bike.s > 711.5 && w.bike.s < 712, `${what}: the ride ends at ${w.bike.s.toFixed(2)} m`);
    assert.equal(w.st.mode, 'sit', what);
    assert.equal(w.st.placed, 1, `${what}: never put back`);
    assert.equal(w.st.leap.count, 1, `${what}: one leap, at the ledge`);
    // the drawn ground: its small stones round a pad's edge by a millimetre or two
    w.m.check(what, { under: 0.004, speed: dt < DT ? 180 : 100 });
    t.diagnostic(`${what}: ${w.time.toFixed(1)} s, ${w.m.frames} frames; ${w.m.line()}; one leg into another ${mm(deepest)} (${through}), a leg leans ${deg(lean).toFixed(0)} degrees (${side})`);
  }
});

test('trail dog gait, slow: with a stop every forty-eight metres of the trail, on its slopes and among its stones, no leg is thrown and none goes into another', { skip: SLOW }, (t) => {
  let far = 0, where = '', deepest = -1, through = '', stops = 0;
  for (const first of [38, 54, 70]) {
    const w = ride(7), last = [];
    let next = first, hold = 0;
    for (let i = 0; i < 400 / DT && w.bike.phase !== 'finished'; i++) {
      if (next < 700 && w.bike.s > next && w.bike.phase === 'riding') {
        hold = 3.4;
        next += 48;
        stops++;
      }
      w.intent.brake = hold > 0;
      hold -= DT;
      w.frame();
      const at = `${w.st.mode} at ${w.st.s.toFixed(1)} m, ${w.time.toFixed(2)} s, stops from ${first} m`;
      const { deep, who } = crossing(legsOf(poseWorld(skeleton, w.pose)));
      if (deep > deepest) [deepest, through] = [deep, `${who}, ${at}`];
      last.push(limbsAt(w));
      if (Math.abs(w.st.speed) > 0.6) last.length = 0;
      if (last.length < 3) continue;
      const [a, b, c] = last;
      last.shift();
      b.forEach((leg, k) => leg.forEach((p, j) => {
        const off = Math.hypot(...p.map((x, n) => (a[k][j][n] + c[k][j][n]) / 2 - x));
        if (off > far) [far, where] = [off, `${LEGS[k]}, ${['knee', 'ankle', 'pad', 'toes'][j]}, ${at}`];
      }));
    }
    assert.equal(w.st.placed, 1, `stops from ${first} m: never put back`);
  }
  assert.ok(far < 0.02, `a leg is thrown ${mm(far)} off its way in a frame (${where})`);
  assert.ok(deepest < 0.005, `one leg is ${mm(deepest)} into another (${through})`);
  t.diagnostic(`${stops} stops: a point of a leg is ${mm(far)} off its way in a frame at the most (${where}); one leg into another ${mm(deepest)} (${through})`);
});

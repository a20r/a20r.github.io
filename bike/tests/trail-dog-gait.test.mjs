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

// The follower and the gait behind a scripted bike: at(t) gives { s, speed } and, if not riding, the phase.
function behind(at, { ground = null, tune = QUIET, seed = 1, from = 0 } = {}) {
  const dog = createFollow({ course, tune, ground });
  const gait = createGait({ skeleton, surface: dog.surface, course, seed });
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
const flat = () => 0;
const tilt = (grade) => (s) => grade * (s - 100);
const stopping = (t) => (t < 4 ? { s: 100 + 7 * t, speed: 7 } : t < 6 ? { s: 128 + 7 * (t - 4) - 1.75 * (t - 4) ** 2, speed: 7 - 3.5 * (t - 4) } : { s: 135, speed: 0, phase: 'settling' });
const starting = (t) => (t < 6 ? { s: 100, speed: 0, phase: 'settling' } : t < 9 ? { s: 100 + (7 / 6) * (t - 6) ** 2, speed: (7 / 3) * (t - 6) } : { s: 110.5 + 7 * (t - 9), speed: 7 });

// What every frame of any run is measured for. World metres, radians, seconds.
function meter(w) {
  const { st, pose, gait, dog } = w;
  const J = gait.tune.joint;
  const sd = [0, 0], g3 = new Float64Array(3);
  const m = {
    frames: 0, bad: 0, drift: 0, under: 0, off: 0, limit: 0, stretch: 0, speed: 0, change: 0, spring: 0, where: {},
    upper: [[0, 0], [0, 0]], downs: [0, 0, 0, 0, 0], duty: [0, 0, 0, 0], pairs: 0, eye: [Infinity, -Infinity], chest: [Infinity, -Infinity], changes: [], lastChange: -9, since: 0,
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
      const on = gait.feet[k * 4 + 3] === 1;
      if (on) {
        down++;
        m.duty[k]++;
        // the skeleton's pad against where the gait says it is, and against where it first stood
        note('off', Math.hypot(pad[0] - gait.feet[k * 4], pad[1] - gait.feet[k * 4 + 1], pad[2] - gait.feet[k * 4 + 2]), ` leg ${k}`);
        if (!planted[k] || fresh) planted[k] = pad;
        note('drift', Math.hypot(pad[0] - planted[k][0], pad[1] - planted[k][1], pad[2] - planted[k][2]), ` leg ${k}`);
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
    if (gait.feet[3] === gait.feet[15]) m.pairs++;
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
  assert.deepEqual(Object.keys(w.gait).sort(), ['down', 'eye', 'feet', 'reset', 'springs', 'tune', 'update', 'world'].sort());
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
    for (let k = 0; k < 4; k++) assert.ok(m.duty[k] / m.frames > 0.08 && m.duty[k] / m.frames < 0.4, `${what}: ${LEGS[k]} down ${(100 * m.duty[k] / m.frames).toFixed(0)} % of the time`);
    // her head rides steadier than her chest
    const eye = m.eye[1] - m.eye[0], chest = m.chest[1] - m.chest[0];
    assert.ok(eye < 0.03 && eye < chest, `${what}: her eye rises and falls ${mm(eye)}, her chest ${mm(chest)}`);
    t.diagnostic(`${what}: ${m.line()}; eye ${mm(eye)}, chest ${mm(chest)}; in the air ${(100 * m.downs[0] / m.frames).toFixed(0)} %`);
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
  // sitting: hips down, front paws on the ground under her, the hind paws no longer counted as planted
  assert.ok(stop.pose.p[1] < 0.6 * high, `hips at ${stop.pose.p[1].toFixed(3)} m sitting, ${high.toFixed(3)} m running`);
  assert.equal(stop.gait.feet[11] + stop.gait.feet[15], 0);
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

test('trail dog gait: waiting in a sit she pants, taps her front paws now and then and swallows, by her seed', (t) => {
  const count = (seed) => {
    const w = behind(stopping, { ground: flat, seed });
    w.run(8);
    let taps = 0, swallows = 0, was = [1, 1], jaw = 1, open = 0, n = 0;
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
      open += w.pose.tongue[0];
      n++;
    });
    assert.equal(w.st.mode, 'sit');
    w.m.check(`waiting, seed ${seed}`, { drift: 0.005, under: 0.001, speed: 90 });
    return { taps, swallows, tongue: open / n, times: times.join(' ') };
  };
  const a = count(1), b = count(1), c = count(7);
  assert.deepEqual(a, b, 'the same seed waits the same way');
  assert.notEqual(a.times, c.times, 'another seed taps at other times');
  // rare: a few fits of three or four taps and a handful of swallows in 50 s
  assert.ok(a.taps >= 6 && a.taps <= 40, `${a.taps} taps in 50 s`);
  assert.ok(a.swallows >= 2 && a.swallows <= 8, `${a.swallows} swallows in 50 s`);
  assert.ok(a.tongue > 0.8, `her tongue is out ${(100 * a.tongue).toFixed(0)} % of the wait`);
  t.diagnostic(`50 s waiting: ${a.taps} taps, ${a.swallows} swallows, tongue out ${(100 * a.tongue).toFixed(0)} %`);
});

test('trail dog gait: the leap down the ledge has every paw off the ground and lands without a slide', (t) => {
  const w = behind(steady(7, LEDGE - 25));
  let air = 0, held = 0;
  w.run(6, DT, () => {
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
  t.diagnostic(`leap: ${air} frames in the air; ${w.m.line()}`);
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

test('trail dog gait: her head turns to the point the follower gives, within its limits, and her mouth is open at a run', () => {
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
  run.run(4);
  let open = 0, n = 0, back = 0;
  run.run(2, DT, () => {
    open += run.gait.springs[13];
    back += run.gait.springs[3];
    n++;
  });
  assert.ok(open / n > 0.7 && run.pose.tongue[0] > 0.9, `jaw ${(open / n).toFixed(2)} open at a gallop, tongue ${run.pose.tongue[0].toFixed(2)} out`);
  assert.ok(back / n > 0.4, `her ears stream back ${(back / n).toFixed(2)} rad at a gallop`);
});

test('trail dog gait: her tail wags through a run and through a wait', () => {
  // the tail's first bone swings side to side about its mean
  const swing = (w, seconds) => {
    let lo = Infinity, hi = -Infinity, turns = 0, last = 0, mean = 0, n = 0;
    const ys = [];
    w.run(seconds, DT, () => ys.push(turned(poseWorld(skeleton, w.pose).wq[ix.tail2], [-1, 0, 0])[2]));
    for (const y of ys) mean += y / ys.length;
    for (const y of ys) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
      const side = y > mean ? 1 : -1;
      if (side !== last) turns++;
      last = side;
      n++;
    }
    return { reach: hi - lo, rate: turns / 2 / seconds };
  };
  const run = behind(steady(7), { ground: flat });
  run.run(3);
  const a = swing(run, 3);
  assert.ok(a.reach > 0.25 && a.rate > 3 && a.rate < 9, `at a gallop her tail swings ${a.reach.toFixed(2)} across, ${a.rate.toFixed(1)} times a second`);
  const sit = behind(stopping, { ground: flat });
  sit.run(9);
  const b = swing(sit, 4);
  assert.ok(b.reach > 0.25 && b.rate > 1.5 && b.rate < 6, `sitting her tail sweeps ${b.reach.toFixed(2)} across, ${b.rate.toFixed(1)} times a second`);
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
  const intent = { brake: false, pedal: false, held: false };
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

test('trail dog gait, slow: whole rides at cruise 5, 7 and 9, and at 20 and 144 frames a second, with her paws on the trail all the way', { skip: SLOW }, (t) => {
  for (const [cruise, dt] of [[5, DT], [7, DT], [9, DT], [7, 1 / 20], [7, 1 / 144]]) {
    const w = ride(cruise, dt);
    const what = `cruise ${cruise} at ${Math.round(1 / dt)} frames a second`;
    for (let i = 0; i < 400 / dt && !(w.bike.phase === 'finished' && w.st.mode === 'sit' && w.st.modeTime > 3); i++) w.frame();
    assert.ok(w.bike.s > 711.5 && w.bike.s < 712, `${what}: the ride ends at ${w.bike.s.toFixed(2)} m`);
    assert.equal(w.st.mode, 'sit', what);
    assert.equal(w.st.placed, 1, `${what}: never put back`);
    assert.equal(w.st.leap.count, 1, `${what}: one leap, at the ledge`);
    // the drawn ground: its small stones round a pad's edge by a millimetre or two
    w.m.check(what, { under: 0.004, speed: dt < DT ? 180 : 100 });
    t.diagnostic(`${what}: ${w.time.toFixed(1)} s, ${w.m.frames} frames; ${w.m.line()}`);
  }
});

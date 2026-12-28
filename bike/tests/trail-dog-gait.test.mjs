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
    // her head rides steadier than her chest: within a stride, for over the whole run it also turns to what she looks at
    const eye = within(m.eyes, 0.2), chest = within(m.chests, 0.2);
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

test('trail dog gait: panting at a trot and at a gallop her tongue is out and its blade hangs, moving with her breath and never flapping', (t) => {
  for (const [name, v] of [['trot', 2.2], ['gallop', 7]]) {
    const w = behind(steady(v), { ground: flat });
    const b = ix.tongue2 * 4;
    w.run(4);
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
function strides(seconds, options) {
  const w = behind(steady(7), { ground: flat, ...options });
  w.run(4);
  const land = [[], [], [], []], top = [[], [], [], []], when = [[], [], [], []], height = [];
  const was = [1, 1, 1, 1], peak = [0, 0, 0, 0];
  w.run(seconds, DT, () => {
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
  // with her variation off it is a loop: so it is the variation that breaks it
  const same = strides(12, { tune: { ...QUIET, ...SAME }, gait: SAME });
  const q = spread(same.periods);
  const again = alike(same.height, Math.round(q.mean / DT));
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

test('trail dog gait: her seed gives her strides: the same seed the same ones, another seed others, behind the same follower', () => {
  const a = strides(8, { seed: 3 }), b = strides(8, { seed: 3 }), c = strides(8, { seed: 4 });
  assert.deepEqual(a.land, b.land);
  assert.deepEqual(a.top, b.top);
  let far = 0;
  for (let i = 0; i < Math.min(a.land[0].length, c.land[0].length); i++) far = Math.max(far, Math.abs(a.land[0][i][0] - c.land[0][i][0]));
  assert.ok(far > 0.005, `another seed puts a front paw down up to ${mm(far)} from where this one does`);
});

test('trail dog gait: a slow trot keeps a paw on the ground, a fast one flies, and her paws are down for half a stride at a slow trot and more at a walk', (t) => {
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
  const slow = share(1.3, 'trot'), fast = share(2.3, 'trot'), walk = share(0.6, 'walk');
  assert.ok(slow.air < 0.02 && Math.min(...slow.duty) > 0.44, `a trot at 1.3 m/s: no paw down ${(100 * slow.air).toFixed(0)} % of the time, paws down ${slow.duty.map((d) => d.toFixed(2)).join(' ')} of a stride`);
  assert.ok(fast.air > 0.04 && Math.min(...fast.duty) > 0.34, `a trot at 2.3 m/s: no paw down ${(100 * fast.air).toFixed(0)} % of the time, paws down ${fast.duty.map((d) => d.toFixed(2)).join(' ')}`);
  assert.ok(Math.min(...walk.duty) > 0.55, `a walk at 0.6 m/s: paws down ${walk.duty.map((d) => d.toFixed(2)).join(' ')} of a stride`);
  // strides her legs can take: no longer than twice her height at the shoulder at a trot
  assert.ok(slow.stride < 0.5 && fast.stride < 0.62, `trot strides ${slow.stride.toFixed(2)} and ${fast.stride.toFixed(2)} m`);
  t.diagnostic(`trot 1.3: air ${(100 * slow.air).toFixed(0)} %, duty ${slow.duty.map((d) => d.toFixed(2)).join(' ')}; trot 2.3: air ${(100 * fast.air).toFixed(0)} %, duty ${fast.duty.map((d) => d.toFixed(2)).join(' ')}; walk 0.6: duty ${walk.duty.map((d) => d.toFixed(2)).join(' ')}`);
});

test('trail dog gait: sitting she is never still: she shifts her weight, looks round, pants at a changing rate and wags in bursts, and her hips and paws stay where they are', (t) => {
  const w = behind(stopping, { ground: flat });
  w.run(9);
  assert.equal(w.st.mode, 'sit');
  const turn = (b) => 2 * Math.atan2(w.pose.q[b * 4 + 1], w.pose.q[b * 4 + 3]);
  const chest = [], head = [], jaw = [], tail = [], hips = [], poses = [];
  w.run(24, DT, () => {
    chest.push(turn(ix.chest) + turn(ix.loin));
    head.push(turned(poseWorld(skeleton, w.pose).wq[ix.head], [1, 0, 0]));
    jaw.push(w.gait.springs[13]);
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
  // panting: the time from one breath to the next changes
  const beats = [];
  for (let i = 1; i < jaw.length - 1; i++) if (jaw[i] > jaw[i - 1] && jaw[i] >= jaw[i + 1] && jaw[i] > 0.5) beats.push(i * DT);
  const breath = spread(beats.slice(1).map((v, i) => v - beats[i]).filter((v) => v < 1));
  assert.ok(breath.cv > 0.05 && breath.mean > 0.2 && breath.mean < 0.5, `she pants every ${breath.mean.toFixed(2)} s, spread ${(100 * breath.cv).toFixed(0)} %`);
  // the tail sweeps in bursts: seconds with a sweep and seconds without
  let wags = 0, rests = 0;
  for (let i = 60; i <= tail.length; i += 60) {
    if (range(tail.slice(i - 60, i)) > 0.35) wags++;
    else if (range(tail.slice(i - 60, i)) < 0.2) rests++;
  }
  assert.ok(wags >= 5 && rests >= 3, `her tail sweeps in ${wags} of 24 seconds and lies still in ${rests}`);
  t.diagnostic(`sitting 24 s: chest ${range(chest).toFixed(3)} rad, head yaw ${range(yaw).toFixed(2)} rad, breath ${breath.mean.toFixed(2)} s cv ${(100 * breath.cv).toFixed(0)} %, tail sweeps ${wags} s, still ${rests} s`);
});

test('trail dog gait: a shake rolls her head and throws her ears, a grin opens her mouth, a dash bends her further, and a figure with a face gets her blinks', () => {
  const w = behind(stopping, { ground: flat });
  w.pose.face = new Float64Array(4);
  w.run(9);
  const face = w.pose.face;
  const roll = () => 2 * Math.atan2(w.pose.q[ix.head * 4], w.pose.q[ix.head * 4 + 3]);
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
  const jaw0 = w.gait.springs[13];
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
  let jaw = 0, grin = 0;
  play('grin', 1.2, () => {
    jaw = Math.max(jaw, w.gait.springs[13]);
    grin = Math.max(grin, face[3]);
  });
  assert.ok(jaw > jaw0 + 0.08 && grin > 0.9, `a grin opens her mouth from ${jaw0.toFixed(2)} to ${jaw.toFixed(2)}, the face's grin ${grin.toFixed(2)}`);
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

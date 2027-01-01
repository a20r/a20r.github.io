// How large Fiona is in the scene: at size 1 nothing of her changes, number by number. Larger she is the same dog, slower by the root of her size: on the
// same ground, clear of the same bike, and whatever reads of her in the scene has her as large as she is drawn.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';

// the scene imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + 'addons/' + s.slice(13), shortCircuit: true }; return n(s, c); }`)}`);
const { Box3, Matrix4, PerspectiveCamera, Vector3 } = await import('three');
const { createCourse } = await import('../src/trail/course.js');
const { buildScatter } = await import('../src/trail/scatter.js');
const { createDogView, dogSteps } = await import('../src/trail/dog.js');
const { createFollow, TUNE } = await import('../src/trail/dog/follow.js');
const { createBreeze } = await import('../src/trail/dog/fur.js');
const { createGait, FOLLOW } = await import('../src/trail/dog/gait.js');
const { createSkeleton, createPose, pointsFor, poseWorld } = await import('../src/trail/dog/skeleton.js');
const { SIZE, createSizedBreeze, createSizedGait, followTune } = await import('../src/trail/dog/size.js');
const { settle } = await import('../src/app/studio-dog.js');
const { createStudioMat } = await import('../src/app/studio-mat.js');
const { createPace } = await import('../src/app/studio-pace.js');

const DT = 1 / 60;
const LARGE = 1.17; // the size the tests hold her to, whatever the page draws
const SIZES = [...new Set([LARGE, SIZE])];
const DRIFT = 0.02; // m a planted paw may move at most
const PADS = ['frontPadL', 'frontPadR', 'hindPadL', 'hindPadR'];

const course = createCourse();
const scatter = buildScatter(course);
const skeleton = createSkeleton();
const points = pointsFor(skeleton.dims);
const ix = skeleton.index;
const mm = (m) => `${(m * 1000).toFixed(2)} mm`;

const flat = (o, out = []) => {
  if (o === null || o === undefined || typeof o === 'function') return out;
  if (typeof o !== 'object') out.push(o);
  else for (const v of ArrayBuffer.isView(o) ? o : Object.values(o)) flat(v, out);
  return out;
};
// Bit for bit, or within `by`: a deep comparison would print every number.
function same(a, b, what, by = 0) {
  const x = flat(a), y = flat(b);
  assert.equal(x.length, y.length, `${what}: as many numbers`);
  for (let i = 0; i < x.length; i++) if (!Object.is(x[i], y[i]) && !(Math.abs(x[i] - y[i]) <= by)) assert.fail(`${what}: ${x[i]} became ${y[i]} (number ${i} of ${x.length})`);
  return x.length;
}
const grownBy = (a, k) => Array.from(a, (v) => v * k);

const turned = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
// A point of one of her bones in the scene, through the pose and the matrix that places her.
function placed(pose, m, name) {
  const pw = poseWorld(skeleton, pose), pt = points[name], b = ix[pt.bone];
  const o = turned(pw.wq[b], pt.p), f = pw.wp[b].map((x, c) => x + o[c]);
  return [0, 1, 2].map((c) => m[c] * f[0] + m[4 + c] * f[1] + m[8 + c] * f[2] + m[12 + c]);
}

// her whims off, and her strides all alike: where a case is about her steps and not about her moods
const quiet = (tune) => ({ ...tune, joy: { ...tune.joy, every: [1e9, 1e9] }, vary: { ...tune.vary, amount: 0 } });

// The follower and the gait behind a scripted bike, on the trail or, on one side all the way, on a level course with nothing on it. size: null for the two of them by themselves,
// without the layer.
function behind(at, { size = null, level = null, tune = (t) => t, wind = null } = {}) {
  const bare = size === null;
  const on = level || course;
  const dog = createFollow({ course: on, scatter: level ? null : scatter, ground: level ? () => 0 : null, tune: bare ? FOLLOW : tune(followTune(size)) });
  const gait = bare ? createGait({ skeleton, surface: dog.surface, course: on }) : createSizedGait({ skeleton, surface: dog.surface, course: on, size });
  const breeze = bare ? createBreeze(skeleton) : createSizedBreeze(createBreeze(skeleton, size), size);
  if (level) dog.setSlot({ wander: false });
  const pose = createPose(skeleton);
  const bike = { s: 0, speed: 0, phase: 'riding', lean: 0, air: false };
  const w = { dog, st: dog.state, gait, breeze, pose, bike, time: 0 };
  const put = () => Object.assign(bike, { phase: 'riding' }, at(w.time));
  put();
  dog.place(bike);
  w.frame = (dt = DT) => {
    w.time += dt;
    put();
    dog.update(dt, bike);
    gait.update(dt, dog.state, pose);
    breeze.update(dt, pose, gait.world, wind, w.time);
  };
  w.run = (seconds, each = null) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      w.frame();
      if (each) each(i);
    }
    return w;
  };
  return w;
}
const steady = (s0, v) => (t) => ({ s: s0 + v * t, speed: v });
// from a stand by the bike to a gallop, and back to a stand
const errand = (s0, top = 7) => (t) => {
  const ramp = (x) => Math.min(Math.max(x, 0), top / 3.5);
  const go = ramp(t - 2), stop = ramp(t - 9);
  const ran = (x, since) => 1.75 * x * x + top * Math.max(0, t - since - top / 3.5);
  const speed = 3.5 * (go - stop);
  return { s: s0 + ran(go, 2) - ran(stop, 9), speed, phase: speed > 0 ? 'riding' : 'settling' };
};

// ------------------------------------------------------------------ size 1

test('trail dog size: at size 1 the layer gives back what it was given, every number of it, on a start, at a gallop over stones and down the ledge, and at a stop', (t) => {
  same({ ...TUNE, ...FOLLOW, stride: { ...TUNE.stride, ...FOLLOW.stride } }, followTune(1), 'the numbers of the follower');
  let count = 0, leaps = 0;
  for (const [what, at, seconds] of [['a start and a stop', errand(60), 15], ['over stones', steady(300, 6), 10], ['down the ledge', steady(515, 6.5), 7], ['at a walk', steady(120, 0.7), 5]]) {
    const a = behind(at), b = behind(at, { size: 1 });
    for (let i = 0; i < seconds * 60; i++) {
      // no two frames alike, as in the page
      const dt = DT * (1 + 0.3 * Math.sin(1.7 * i));
      a.frame(dt);
      b.frame(dt);
      const where = `${what}, frame ${i}`;
      count += same(a.st, b.st, `${where}, the follower`);
      count += same(a.pose, b.pose, `${where}, her pose`);
      for (const k of ['world', 'feet', 'eye', 'down', 'springs']) count += same(a.gait[k], b.gait[k], `${where}, ${k}`);
      for (const k of Object.keys(a.breeze.uniforms)) count += same(a.breeze.uniforms[k].value, b.breeze.uniforms[k].value, `${where}, ${k}`);
      if (a.st.leap.on) leaps++;
    }
  }
  assert.ok(leaps > 10, 'she leapt the ledge in both');
  t.diagnostic(`${count} numbers the same bit for bit`);
});

// ------------------------------------------------------------------ units

// The fields of the follower's state by what becomes of them in a larger body, apart from the module's own list of them.
const GROWS = ['s', 'd', 'x', 'y', 'z', 'ground', 'stride', 'travel', 'gap'];
const SLOWS = ['speed', 'modeTime', 'landed', 'eventTime'];
const BEATS = ['turn', 'cadence'];
const STAYS = ['heading', 'accel', 'mode', 'last', 'goal', 'phase', 'slope', 'bank', 'lookAt', 'excitement', 'side', 'lookSide', 'strides', 'rough', 'surface', 'event', 'placed'];
function larger(st, size) {
  const root = Math.sqrt(size), out = {};
  for (const k of Object.keys(st)) {
    if (GROWS.includes(k)) out[k] = st[k] * size;
    else if (SLOWS.includes(k)) out[k] = st[k] * root;
    else if (BEATS.includes(k)) out[k] = st[k] / root;
    else if (STAYS.includes(k)) out[k] = st[k];
    else if (k === 'look') out.look = grownBy(st.look, size);
    else if (k === 'leap') {
      const { on, u, count, t, time, from, to, apex, drop, length, peak, ...rest } = st.leap;
      assert.deepEqual(rest, {}, 'every field of her leap has its unit here and in size.js');
      out.leap = { on, u, count, t: t * root, time: time * root, from: grownBy(from, size), to: grownBy(to, size), apex: apex * size, drop: drop * size, length: length * size, peak: peak * size };
    } else assert.fail(`the follower's state has a new field, ${k}: give it its unit in size.js and here`);
  }
  return out;
}

test('trail dog size: four times as large she is the same dog in twice the time, bit for bit, and at any size to the last digits', (t) => {
  for (const size of [4, ...SIZES]) {
    const root = Math.sqrt(size);
    // four and its root lose no digit
    const by = size === 4 ? 0 : 1e-7;
    for (const [what, at, seconds] of [['a start and a stop', errand(60), 15], ['down the ledge', steady(515, 6.5), 7]]) {
      const still = [0, 0, 0];
      const small = behind(at, { wind: still });
      // the same ground and the same bends, as much larger
      const surface = (s, d, out) => {
        small.dog.surface(s / size, d / size, out);
        out[0] *= size;
      };
      const bends = { sMin: course.sMin * size, ds: course.ds * size, n: course.n, tables: { psi: course.tables.psi, kappa: Float64Array.from(course.tables.kappa, (k) => k / size) } };
      const gait = createSizedGait({ skeleton, surface, course: bends, size });
      const breeze = createSizedBreeze(createBreeze(skeleton, size), size);
      const pose = createPose(skeleton);
      for (let i = 0; i < seconds * 60; i++) {
        small.frame();
        gait.update(DT * root, larger(small.st, size), pose);
        breeze.update(DT * root, pose, gait.world, still, small.time * root);
        const where = `${size} times as large, ${what}, frame ${i}`, m = small.gait.world;
        same(small.pose, pose, `${where}, her pose`, by);
        same([...grownBy(m.subarray(0, 12), size), ...grownBy(m.subarray(12, 15), size), 1], gait.world, `${where}, her place`, 100 * by);
        same(grownBy(small.gait.eye, size), gait.eye, `${where}, the point between her eyes`, 100 * by);
        same(Array.from(small.gait.feet, (v, k) => (k % 4 === 3 ? v : v * size)), gait.feet, `${where}, her paws`, 100 * by);
        for (const k of Object.keys(breeze.uniforms)) same(small.breeze.uniforms[k].value, breeze.uniforms[k].value, `${where}, ${k}`, 1e4 * by);
      }
    }
  }
  t.diagnostic(`sizes 4, ${SIZES.join(' and ')}`);
});

test('trail dog size: every number of the follower grows with her body, or is known to be the trail\'s, the bike\'s or no measure at all', () => {
  const one = followTune(1), four = followTune(4);
  const kept = [
    'gap', 'side', 'wander', 'lane', 'shoulder', 'narrow', 'rocks', 'slab', 'clear', 'bike', 'tall', 'accel', 'brake', 'hard', 'ease', 'calm', 'jump', 'vary', 'step', 'yaw',
    'halt.0', 'swerve.1', 'swerve.3', 'drift.0', 'aside.0', 'aside.3', 'heel.0', 'heel.1', 'heel.2', 'sit.back', 'sit.behind', 'sit.tuck', 'sit.push', 'sit.start', 'sit.still', 'sit.leave.0',
    'leap.phase', 'leap.lock', 'leap.trim.0', 'leap.trim.1', 'look.bike', 'look.rider', 'look.own', 'look.run', 'look.stop', 'joy.every', 'joy.rest', 'joy.retry', 'joy.lean', 'look.ahead.1',
    'near.3', 'near.4', 'sees.0', 'falls.0', 'falls.1', 'look.back',
  ];
  const walk = (a, b, path) => {
    if (typeof a === 'object') {
      for (const k of Object.keys(a)) walk(a[k], b[k], path ? `${path}.${k}` : k);
      return;
    }
    const stays = kept.some((k) => path === k || path.startsWith(`${k}.`));
    if (path === 'sit.side') assert.ok(Math.abs(b - a - 3 * one.body[2]) < 1e-12, 'seated, her near side stays as far from the wheel');
    else if (path === 'ledge') assert.ok(Math.abs(a - b - 3 * one.body[2]) < 1e-12, 'on a ledge her far side stays as far from the blocks along its lip');
    else if (stays) assert.equal(a, b, `${path} is not hers`);
    else assert.ok([4, 2, 0.5].some((k) => Math.abs(b - k * a) < 1e-12), `${path} is ${a} and, for a dog four times as large, ${b}: give it its unit in size.js, or name it here`);
  };
  walk(one, four, '');
  assert.deepEqual([four.body[0], four.run, four.stride.trot[0], four.stride.trot[1], four.leap.hop, four.leap.step].map((v, i) => v / [one.body[0], one.run, one.stride.trot[0], one.stride.trot[1], one.leap.hop, one.leap.step][i]), [4, 2, 4, 2, 2, 4]);
});

// ------------------------------------------------------------------ her steps

test('trail dog size: at a given Froude number she has the same gait, strides as long for her legs, and fewer of them a second by the root', (t) => {
  const said = [], level = createPace().course;
  for (const size of SIZES) {
    const root = Math.sqrt(size);
    // (between 1.4 and 2.2 m/s she is on her way up to the bike's wheel or back from it, by the bike's own speed)
    for (const v of [0.5, 0.8, 1.2, 2.3, 3.2, 5, 7]) {
      const one = behind(steady(1040, v), { size: 1, level, tune: quiet }).run(12).st;
      const her = behind(steady(1040, v * root), { size, level, tune: quiet }).run(12 * root).st;
      assert.ok(Math.abs(her.speed / root / one.speed - 1) < 1e-3, `at ${v} m/s: ${her.speed.toFixed(3)} m/s against ${one.speed.toFixed(3)}`);
      assert.equal(her.mode, one.mode, `at ${v} m/s`);
      assert.ok(Math.abs(her.stride / size / one.stride - 1) < 1e-3, `at ${v} m/s: strides of ${her.stride.toFixed(3)} m against ${one.stride.toFixed(3)}`);
      assert.ok(Math.abs((her.cadence * root) / one.cadence - 1) < 1e-3, `at ${v} m/s: ${her.cadence.toFixed(3)} strides a second against ${one.cadence.toFixed(3)}`);
      if (size === SIZE) said.push(`${one.mode} at ${v} and ${(v * root).toFixed(2)} m/s: ${one.cadence.toFixed(2)} and ${her.cadence.toFixed(2)} a second`);
    }
  }
  t.diagnostic(said.join('; '));
});

// What her planted paws do on the drawn ground, stance by stance: how far over or under it each is at the most, and how far it goes. m of the scene.
function paws(size, v, s0, seconds) {
  const w = behind(steady(s0, v), { size });
  const all = [], stood = [null, null, null, null];
  const sd = [0, 0], g3 = new Float64Array(3);
  w.run(2);
  w.run(seconds, () => {
    PADS.forEach((name, k) => {
      if (w.gait.feet[k * 4 + 3] !== 1) {
        stood[k] = null;
        return;
      }
      const p = placed(w.pose, w.gait.world, name);
      if (!stood[k]) all.push((stood[k] = { p, over: 0, went: 0, off: 0 }));
      const it = stood[k];
      course.fromWorld(p[0], p[2], sd, w.st.s);
      w.dog.surface(sd[0], sd[1], g3);
      it.over = Math.max(it.over, Math.abs(p[1] - g3[0]));
      it.went = Math.max(it.went, Math.hypot(...p.map((x, c) => x - it.p[c])));
      it.off = Math.max(it.off, Math.hypot(p[0] - w.gait.feet[k * 4], p[1] - w.gait.feet[k * 4 + 1], p[2] - w.gait.feet[k * 4 + 2]));
    });
  });
  return { mode: w.st.mode, over: all.map((it) => it.over), off: all.map((it) => it.off), went: all.map((it) => it.went) };
}

// The same of several runs, each from its own place on the trail: where she sets off says which stones her paws meet.
function stances(size, v, from, seconds) {
  const runs = from.map((s0) => paws(size, v, s0, seconds)), sorted = (key) => runs.flatMap((run) => run[key]).sort((x, y) => x - y);
  const over = sorted('over'), off = sorted('off'), share = (a, x) => a[Math.min(a.length - 1, Math.floor(x * a.length))];
  return { mode: runs.every((run) => run.mode === runs[0].mode) ? runs[0].mode : 'mixed', n: over.length, off: (x) => share(off, x), went: sorted('went').at(-1), at: (x) => share(over, x) };
}

test('trail dog size: her paws stand on the scene\'s ground within a millimetre of what they do at size 1, and do not slide', (t) => {
  for (const [what, v, from, seconds] of [['walk', 0.7, [120], 8], ['trot', 1.8, [200], 8], ['gallop', 7, [100, 103, 106, 110], 12], ['gallop', 6, [300], 14]]) {
    const one = stances(1, v, from, seconds), s0 = from[0];
    for (const size of SIZES) {
      const her = stances(size, v, from, seconds);
      const where = `${what} at ${v} m/s from ${s0} m, size ${size}`;
      assert.ok(her.mode === what && one.mode === what && her.n > 20, `${where}: ${her.mode}, ${her.n} stances`);
      // among stones the worst is the one that stands as steep as a wall, and which one she meets is chance: there nine stances of ten are held to it
      const most = s0 === 300 ? 0.9 : 1;
      for (const share of [0.5, most]) assert.ok(her.at(share) < one.at(share) + 0.001, `${where}: ${mm(her.at(share))} off the ground, ${mm(one.at(share))} at size 1`);
      assert.ok(her.at(1) < 0.006, `${where}: ${mm(her.at(1))} off the ground`);
      // (at a gallop over a stone a paw has begun to roll over its toes, or cannot lie as steep as it, in a frame that still counts as planted: before the rock garden in one stance of fifty)
      assert.ok(her.off(1) < (what === 'gallop' ? 0.004 : 1e-6) && (s0 === 300 || her.off(0.98) < 0.001), `${where}: a planted pad is ${mm(her.off(1))} from where the gait says it is, in all but one of fifty stances ${mm(her.off(0.98))}`);
      assert.ok(her.went < DRIFT, `${where}: a planted paw moves ${mm(her.went)}`);
      t.diagnostic(`${where}: off the ground ${mm(her.at(0.5))} in the middle and ${mm(her.at(1))} at the most (${mm(one.at(0.5))} and ${mm(one.at(1))} at 1), a stance moves ${mm(her.went)} (${mm(one.went)})`);
    }
  }
});

test('trail dog size: seated, off with the bike, beside it and at its stop she keeps as clear of it as the follower asks', (t) => {
  for (const size of SIZES) {
    const [front, rear, half] = followTune(size).body;
    let least = Infinity, seated = Infinity;
    for (const [at, seconds] of [[errand(60), 16], [errand(330, 5), 16], [steady(100, 1.2), 14], [steady(505, 6.5), 9]]) {
      const w = behind(at, { size });
      const sd = [0, 0];
      w.run(seconds, () => {
        // her body a line from her rump to her nose with half her width round it, the bike in plan as the follower has it
        let near = Infinity;
        for (let i = 0; i <= 12; i++) {
          const along = -rear + ((front + rear) * i) / 12;
          course.fromWorld(w.st.x + along * Math.cos(w.st.heading), w.st.z - along * Math.sin(w.st.heading), sd, w.st.s);
          const a = sd[0] - w.bike.s;
          for (const [from, to, wide] of TUNE.bike) near = Math.min(near, Math.hypot(Math.max(from - a, 0, a - to), Math.max(Math.abs(sd[1]) - wide, 0)) - half);
        }
        least = Math.min(least, near);
        if (w.st.mode === 'sit') seated = Math.min(seated, near);
      });
    }
    assert.ok(least > TUNE.clear - 0.02, `size ${size}: ${least.toFixed(3)} m from the bike`);
    t.diagnostic(`size ${size}: ${least.toFixed(3)} m from the bike at the least, ${seated.toFixed(3)} m seated`);
  }
});

test('trail dog size: behind a stopped bike, where she has no more room than a smaller dog, she comes round to the side of the camera and is seated as soon', (t) => {
  const p = [0, 0, 0], said = [];
  for (const size of [1, ...SIZES]) {
    const sat = [];
    // the bike slows by this many m/s^2 with her on its right and the camera on its left, and the side she is to sit on, as in the follower's own test
    for (const [brake, side] of [[3, -1], [4, -1], [8, 1], [10, 1], [14, 1]]) {
      const v = (x) => Math.max(6 - brake * Math.max(x - 3, 0), 0);
      const w = behind((x) => ({ s: 100 + 6 * Math.min(x, 3) + (x > 3 ? (36 - v(x) ** 2) / (2 * brake) : 0), speed: v(x) }), { size, tune: quiet });
      w.dog.setSlot({ wander: false });
      w.run(3);
      w.dog.setSlot();
      let down = 0;
      w.run(8, () => {
        course.toWorld(w.bike.s + 1, -3, p);
        w.dog.setAvoid(0, p[0], p[1] + 1.2, p[2], 0.8);
        if (w.st.mode === 'sit' && !down) down = w.time - 3 - 6 / brake;
      });
      const what = `size ${size}, the bike slowing by ${brake} m/s^2`;
      assert.ok(w.st.mode === 'sit' && Math.sign(w.st.d) === side, `${what}: ${w.st.mode} at ${w.st.d.toFixed(2)} m`);
      assert.ok(down < 3.2, `${what}: she sits ${down.toFixed(1)} s after it stands`);
      sat.push(down.toFixed(1));
    }
    said.push(`size ${size}: ${sat.join(', ')} s`);
  }
  t.diagnostic(said.join('; '));
});

// ------------------------------------------------------------------ what is drawn of her and read of her

const make = (size, tier = 'low') => {
  const steps = dogSteps({ course, tier, size, rooms: [500, 6000], view: createDogView() });
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
};
const dogs = new Map();
const dogOf = (size) => {
  if (!dogs.has(size)) dogs.set(size, make(size));
  return dogs.get(size);
};

test('trail dog size: what the cameras, the shadow and the shade read of her is as large as she is drawn', (t) => {
  const trunk = new Set(['pelvis', 'loin', 'chest', 'neck', 'head'].map((name) => ix[name]));
  const outside = (size) => {
    const dog = dogOf(size);
    const bike = { s: 100, speed: 7, phase: 'riding', lean: 0, air: false };
    const camera = new Vector3(0, 50, 0);
    dog.follow.reset(null);
    dog.follow.place(bike);
    const { mesh, group } = dog.figure;
    const index = mesh.geometry.attributes.skinIndex, weight = mesh.geometry.attributes.skinWeight;
    const v = new Vector3(), e = new Vector3();
    const out = { skin: -Infinity, all: 0, least: Infinity, most: 0, eye: 0 };
    for (let i = 0; i < 180; i++) {
      bike.s += 7 * DT;
      dog.update(DT, bike, camera, i * DT);
      if (i < 120 || i % 3) continue;
      group.updateMatrixWorld(true);
      const { view } = dog;
      for (const k of [0, 1, 2]) assert.ok(Math.abs(e.setFromMatrixColumn(group.matrixWorld, k).length() - size) < 1e-9, 'her place in the scene carries her size');
      // the point between her eyes as her bones have it
      const pt = points.eye, bone = dog.figure.bones[ix[pt.bone]];
      out.eye = Math.max(out.eye, e.set(...pt.p).applyMatrix4(bone.matrixWorld).distanceTo(v.set(...view.eye)));
      for (let n = 0; n < index.count; n += 3) {
        if (!trunk.has(index.getX(n)) || weight.getX(n) < 0.6) continue;
        mesh.getVertexPosition(n, v).applyMatrix4(mesh.matrixWorld);
        let d = Infinity;
        for (let k = 0; k < view.spheres.length; k += 4) d = Math.min(d, e.fromArray(view.spheres, k).distanceTo(v) - view.spheres[k + 3]);
        out.skin = Math.max(out.skin, d);
        out.all = Math.max(out.all, e.set(...view.centre).distanceTo(v) - view.radius);
      }
      for (let k = 3; k < view.spheres.length; k += 4) out.most = Math.max(out.most, view.spheres[k]);
    }
    const m = dog.shade.matrix.elements;
    out.shade = [Math.hypot(m[0], m[1], m[2]), Math.hypot(m[8], m[9], m[10])];
    out.head = e.fromArray(dog.view.eye).y - dog.follow.state.y;
    return out;
  };
  const one = outside(1);
  assert.equal(dogOf(1).size, 1);
  for (const size of SIZES) {
    const her = outside(size);
    assert.ok(her.eye < 1e-9 && one.eye < 1e-9, `the point between her eyes is ${mm(her.eye)} from where her bones have it`);
    // the spheres are larger with her and hold as much of her
    assert.ok(Math.abs(her.most / one.most - size) < 1e-9);
    assert.ok(her.skin < size * one.skin + 0.003, `size ${size}: her skin stands ${mm(her.skin)} out of the spheres, ${mm(one.skin)} at size 1`);
    assert.ok(her.skin < 0.1, 'and is inside what a camera keeps from them');
    assert.ok(her.all <= 0, `size ${size}: ${mm(her.all)} out of the sphere round all of her trunk and head`);
    for (const k of [0, 1]) assert.ok(Math.abs(her.shade[k] / one.shade[k] - size) < 1e-6, 'the shade under her');
    const { strands } = dogOf(size).dress;
    assert.equal(strands.uniforms.uSize.value, size);
    t.diagnostic(`size ${size}: skin of trunk and head ${mm(her.skin)} out of the spheres (${mm(one.skin)} at 1), her eyes ${her.head.toFixed(3)} m over the ground (${one.head.toFixed(3)})`);
  }
});

test('trail dog size: a larger dog so much farther away is the same picture: as many strands, as wide in it, and as near by she has more of them', () => {
  const pose = createPose(skeleton);
  const shot = (size, away) => {
    const dog = dogOf(size);
    const { strands } = dog.dress;
    dog.figure.setPose(pose, new Matrix4().makeScale(size, size, size));
    dog.group.updateMatrixWorld(true);
    const camera = new PerspectiveCamera(30, 1, 0.05, 200);
    camera.position.set(0, 0.3 * away, 3 * away);
    camera.lookAt(0, 0.2 * away, 0);
    camera.updateMatrixWorld(true);
    strands.state.fixed = null;
    strands.aim(camera, 900, 900);
    const u = strands.uniforms;
    return { share: strands.state.share.coat, drawn: strands.state.drawn, level: [...u.uCoatLevel.value], px: u.uLens.value.x / (3 * away) };
  };
  const one = shot(1, 1);
  assert.ok(one.share < 1, 'far enough away that some are left out');
  for (const size of SIZES) {
    const her = shot(size, size);
    assert.ok(Math.abs(her.share - one.share) < 1e-9 && Math.abs(her.drawn - one.drawn) < 2, `${her.drawn} strands against ${one.drawn}`);
    assert.ok(Math.abs(her.px / one.px - 1) < 1e-9, 'pixels for a metre of hers');
    const near = shot(size, 1);
    assert.ok(Math.abs(near.share / one.share - size) < 0.03, `${near.share.toFixed(3)} of them as near as before, ${one.share.toFixed(3)} at size 1`);
  }
});

// ------------------------------------------------------------------ the studio

test('trail dog size: in the studio she holds her spot, her paws stay on the ground that moves under her and on her mat, and her paces are faster by the root', (t) => {
  const at = [0.65, 0.78];
  for (const size of SIZES) {
    const pace = createPace({ seed: 7, at, size }), one = createPace({ seed: 7, at });
    settle(pace.follow, size);
    const gait = createSizedGait({ skeleton, surface: pace.follow.surface, course: pace.course, seed: 7, size });
    const pose = createPose(skeleton);
    const mat = createStudioMat({ at, size });
    mat.group.updateMatrixWorld(true);
    const sheet = new Box3().setFromObject(mat.group);
    const said = [];
    for (const name of ['rest', 'walk', 'trot', 'gallop', 'rest']) {
      assert.equal(pace.set(name), name);
      one.set(name);
      assert.ok(Math.abs(pace.speed - one.speed * Math.sqrt(size)) < 1e-12);
      const stood = [null, null, null, null];
      let worst = 0, off = -Infinity;
      for (let i = 0; i < 60 * 12; i++) {
        pace.update(DT, gait, pose, { x: 3.1, y: 1.9, z: 3.7 });
        assert.ok(pace.world[12] === at[0] && pace.world[14] === at[1], 'on her spot to the last digit');
        PADS.forEach((pad, k) => {
          if (gait.feet[k * 4 + 3] !== 1) {
            stood[k] = null;
            return;
          }
          const p = placed(pose, pace.world, pad);
          off = Math.max(off, sheet.min.x - p[0], p[0] - sheet.max.x, sheet.min.z - p[2], p[2] - sheet.max.z);
          if (stood[k]) {
            stood[k][0] += pace.beltX;
            stood[k][2] += pace.beltZ;
            worst = Math.max(worst, Math.hypot(...p.map((x, c) => x - stood[k][c])));
          } else stood[k] = p;
        });
      }
      assert.equal(pace.state.mode, name === 'rest' ? 'sit' : name);
      assert.ok(Math.abs(pace.state.speed - pace.speed) < 0.12 * pace.speed + 0.05, `${name}: ${pace.state.speed.toFixed(2)} m/s`);
      assert.ok(worst < DRIFT, `${name}: a planted paw moves ${mm(worst)} against the ground`);
      assert.ok(off < 0, `${name}: a paw stands ${mm(off)} off the mat`);
      said.push(`${name} ${mm(worst)}`);
    }
    t.diagnostic(`size ${size}: a planted paw against the ground under her: ${said.join(', ')}`);
  }
});

// ------------------------------------------------------------------ cost

// Runs in its own process: the heap of a test run is shared with everything else it has loaded.
function cost(size) {
  const url = (path) => JSON.stringify(new URL(path, import.meta.url).href);
  const code = `
    import { createCourse } from ${url('../src/trail/course.js')};
    import { buildScatter } from ${url('../src/trail/scatter.js')};
    import { createFollow } from ${url('../src/trail/dog/follow.js')};
    import { createSkeleton, createPose } from ${url('../src/trail/dog/skeleton.js')};
    import { createBreeze } from ${url('../src/trail/dog/fur.js')};
    import { createSizedBreeze, createSizedGait, followTune } from ${url('../src/trail/dog/size.js')};
    const size = ${size};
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
    for (const [name, from, to, v] of [['gallop', 100, 300, 7], ['rocks', 300, 420, 6], ['trot', 100, 700, 1.8], ['walk', 100, 700, 0.7]]) {
      const dog = createFollow({ course, scatter, tune: followTune(size) });
      for (const p of dog.prepare()) void p;
      const gait = createSizedGait({ skeleton, surface: dog.surface, course, size });
      const breeze = createSizedBreeze(createBreeze(skeleton, size), size);
      const pose = createPose(skeleton);
      const bike = { s: from, speed: v, phase: 'riding', lean: 0, air: false };
      dog.place(bike);
      // whole seconds for the clock: a fraction made here would be this loop's number
      const step = (i) => {
        bike.s += v / 60;
        if (bike.s > to) { bike.s = from; dog.place(bike); }
        dog.update(1 / 60, bike);
        gait.update(1 / 60, dog.state, pose);
        breeze.update(1 / 60, pose, gait.world, null, i);
      };
      out.bytes[name] = count(step);
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < 20000; i++) step(i);
      out.us[name] = Number(process.hrtime.bigint() - t0) / 1e3 / 20000;
      out.modes.push(dog.state.mode);
    }
    console.log(JSON.stringify(out));
  `;
  // compiled on this thread, so a measure never runs on code still waiting for the optimiser
  return JSON.parse(execFileSync(process.execPath, ['--no-concurrent-recompilation', '--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail dog size: the follower, the gait and the springs of her hair through the layer allocate nothing after warm-up and take a few microseconds a frame', (t) => {
  const r = cost(SIZE);
  assert.deepEqual(r.modes, ['gallop', 'gallop', 'trot', 'walk']);
  // one boxed number a frame would be 16 bytes
  for (const [name, b] of Object.entries(r.bytes)) assert.ok(b < 4, `${name}: ${b.toFixed(2)} bytes a frame`);
  // the budget is 300 microseconds for her whole update
  for (const [name, us] of Object.entries(r.us)) assert.ok(us < 130, `${name}: ${us.toFixed(1)} microseconds a frame`);
  t.diagnostic(`bytes a frame: ${Object.entries(r.bytes).map(([k, b]) => `${k} ${b.toFixed(2)}`).join(', ')}; microseconds a frame: ${Object.entries(r.us).map(([k, u]) => `${k} ${u.toFixed(1)}`).join(', ')}`);
});

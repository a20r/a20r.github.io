// Fiona in the studio: her driver has her run on the spot with the trail's own follower and gait, her paws hold the ground that moves under
// her, nothing is allocated per frame, and her switch builds her only when she is shown in the studio.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createSkeleton, createPose, pointsFor, poseWorld } from '../src/trail/dog/skeleton.js';
import { createGait } from '../src/trail/dog/gait.js';
import { createGaze } from '../src/trail/dog/gaze.js';
import { createPace, PACES } from '../src/app/studio-pace.js';
import { createFiona, FIONA_SHOWN, PACES as OFFERED } from '../src/app/fiona.js';

// studio-dog.js imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + 'addons/' + s.slice(13), shortCircuit: true }; return n(s, c); }`)}`);
const { settle } = await import('../src/app/studio-dog.js');

const DT = 1 / 60;
const SPOT = [0.65, 0.78];
const DRIFT = 0.02; // m a planted paw may move against the ground, the owner's limit on the trail
const REACH = 0.75; // m from her spot that no paw and no eye of hers goes, at any pace
const LENS = { x: 3.1, y: 1.9, z: 3.7 }; // where the studio's opening view is taken from
const PADS = ['frontPadL', 'frontPadR', 'hindPadL', 'hindPadR'];

const skeleton = createSkeleton();
const points = pointsFor(skeleton.dims);
const ix = skeleton.index;
const mm = (m) => `${(m * 1000).toFixed(1)} mm`;

const turned = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};

// Her driver with the trail's gait on it, as studio-dog.js runs them.
function studio({ seed = 7, at = SPOT } = {}) {
  const pace = createPace({ seed, at });
  const gait = createGait({ skeleton, surface: pace.follow.surface, course: pace.course, seed });
  const pose = createPose(skeleton);
  const w = { pace, gait, pose, time: 0 };
  w.frame = (dt = DT, lens = LENS) => {
    w.time += dt;
    pace.update(dt, gait, pose, lens);
  };
  w.run = (seconds, each = null) => {
    for (let i = 0, n = Math.round(seconds / DT); i < n; i++) {
      w.frame();
      if (each) each();
    }
  };
  // a point of a bone where the studio draws it: through the pose and the matrix the figure is given
  w.at = (bone, p) => {
    const pw = poseWorld(skeleton, pose);
    const b = ix[bone];
    const o = turned(pw.wq[b], p);
    const f = [pw.wp[b][0] + o[0], pw.wp[b][1] + o[1], pw.wp[b][2] + o[2]];
    const m = pace.world;
    return [m[0] * f[0] + m[4] * f[1] + m[8] * f[2] + m[12], m[1] * f[0] + m[5] * f[1] + m[9] * f[2] + m[13], m[2] * f[0] + m[6] * f[1] + m[10] * f[2] + m[14]];
  };
  w.pad = (k) => w.at(points[PADS[k]].bone, points[PADS[k]].p);
  return w;
}

test('studio dog: each pace of the control is a gait of the trail, and rest ends in a sit', () => {
  assert.deepEqual(PACES, ['rest', 'walk', 'trot', 'gallop']);
  assert.deepEqual(OFFERED, PACES, 'the switch offers the paces the driver has');
  const w = studio();
  assert.equal(w.pace.pace, 'rest');
  assert.equal(w.pace.set('canter'), 'rest', 'a pace it does not have changes nothing');
  w.run(4);
  assert.ok(['sit', 'stand'].includes(w.pace.state.mode), `at rest she is in a ${w.pace.state.mode}`);
  for (const [name, lo, hi] of [['walk', 0.4, 1.0], ['trot', 1.2, 1.5], ['gallop', 4.5, 5.5]]) {
    assert.equal(w.pace.set(name), name);
    w.run(8);
    assert.equal(w.pace.state.mode, name, `${name}: she is in a ${w.pace.state.mode} at ${w.pace.state.speed.toFixed(2)} m/s`);
    assert.ok(w.pace.state.speed > lo && w.pace.state.speed < hi, `${name}: ${w.pace.state.speed.toFixed(2)} m/s`);
  }
  w.pace.set('rest');
  w.run(10);
  assert.equal(w.pace.state.mode, 'sit', 'back at rest she sits');
  assert.ok(Math.abs(w.pace.state.speed) < 0.05);
});

test('studio dog: she holds her place while the stride advances, at every pace and through every change of pace', (t) => {
  const w = studio();
  const said = [];
  for (const name of ['rest', 'walk', 'trot', 'gallop', 'rest', 'gallop', 'walk']) {
    w.pace.set(name);
    const from = w.pace.travel;
    let steps = 0, down = w.gait.feet[3] === 1, far = 0, high = 0;
    w.run(8, () => {
      const m = w.pace.world;
      // the figure's own place is the spot, to the bit: only her pose moves her
      assert.equal(m[12], SPOT[0], `${name}: her place along the floor at ${w.time.toFixed(2)} s`);
      assert.equal(m[14], SPOT[1], `${name}: her place across the floor at ${w.time.toFixed(2)} s`);
      for (let k = 0; k < 16; k++) assert.ok(Number.isFinite(m[k]));
      for (let k = 0; k < 4; k++) {
        const p = w.pad(k);
        far = Math.max(far, Math.hypot(p[0] - SPOT[0], p[2] - SPOT[1]));
        high = Math.max(high, p[1]);
      }
      far = Math.max(far, Math.hypot(w.pace.eye[0] - SPOT[0], w.pace.eye[2] - SPOT[1]));
      const on = w.gait.feet[3] === 1;
      if (on && !down) steps++;
      down = on;
    });
    const went = w.pace.travel - from;
    said.push(`${name} ${went.toFixed(1)} m in ${steps} steps`);
    assert.ok(far < REACH, `${name}: a paw or her eyes ${far.toFixed(2)} m from her spot`);
    assert.ok(high < 0.6, `${name}: a paw ${high.toFixed(2)} m up`);
    if (name === 'rest') continue;
    // the ground went by under her and her left front paw came down on it again and again
    const least = { walk: 2, trot: 6, gallop: 30 }[name];
    assert.ok(went > least, `${name}: ${went.toFixed(1)} m of ground went by`);
    assert.ok(steps >= 6, `${name}: ${steps} steps of her left front paw`);
  }
  t.diagnostic(said.join('; '));
});

test('studio dog: her planted paws do not slide against the ground that moves under her', (t) => {
  const worst = {};
  for (const name of ['walk', 'trot', 'gallop']) {
    const w = studio();
    w.pace.set(name);
    // what a planted paw stood on, carried along with the ground each frame
    const ground = [null, null, null, null];
    let placed = w.pace.state.placed, drift = 0, where = '', planted = 0, belt = 0, frames = 0;
    w.run(14, () => {
      const fresh = w.pace.state.placed !== placed;
      placed = w.pace.state.placed;
      for (let k = 0; k < 4; k++) {
        if (w.gait.feet[k * 4 + 3] !== 1) {
          ground[k] = null;
          continue;
        }
        const p = w.pad(k);
        if (!ground[k] || fresh) ground[k] = p;
        else {
          ground[k][0] += w.pace.beltX;
          ground[k][2] += w.pace.beltZ;
          const d = Math.hypot(p[0] - ground[k][0], p[1] - ground[k][1], p[2] - ground[k][2]);
          planted++;
          if (d > drift) {
            drift = d;
            where = `${w.time.toFixed(2)} s, paw ${k}, ${w.pace.state.mode}`;
          }
        }
      }
      if (w.time > 8) {
        belt += w.pace.beltX;
        frames++;
      }
    });
    worst[name] = drift;
    assert.ok(planted > 200, `${name}: ${planted} frames of a planted paw looked at`);
    assert.ok(drift <= DRIFT, `${name}: a planted paw slid ${mm(drift)} on the moving ground (${where})`);
    // the ground runs back under her as fast as she runs, along the floor's X
    const speed = -belt / (frames * DT);
    assert.ok(Math.abs(speed - w.pace.speed) < 0.15 * w.pace.speed + 0.05, `${name}: the ground goes by at ${speed.toFixed(2)} m/s for a bike at ${w.pace.speed} m/s`);
    assert.ok(Math.abs(w.pace.beltZ) < 0.01, `${name}: the ground slips ${mm(Math.abs(w.pace.beltZ))} sideways in a frame`);
  }
  t.diagnostic(`most a planted paw moved on the ground: ${Object.entries(worst).map(([k, d]) => `${k} ${mm(d)}`).join(', ')}`);
});

// Her legs from the elbow or the stifle by way of the wrist or the hock to the pad, and m from the middle of each piece to its skin.
const LEGS = [['forearmL', 'frontPawL'], ['forearmR', 'frontPawR'], ['shankL', 'hindPawL'], ['shankR', 'hindPawR']];
const THICK = [[0.0178, 0.0148], [0.0148, 0.0129]];
const between = (p1, q1, p2, q2) => {
  const d1 = q1.map((x, i) => x - p1[i]), d2 = q2.map((x, i) => x - p2[i]), r = p1.map((x, i) => x - p2[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (x) => Math.min(Math.max(x, 0), 1);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-12 ? unit((b * f - c * e) / den) : 0, u = (b * s + f) / e;
  if (u < 0) { u = 0; s = unit(-c / a); } else if (u > 1) { u = 1; s = unit((b - c) / a); }
  return Math.hypot(...r.map((x, i) => x + d1[i] * s - d2[i] * u));
};

// The buttons of her pace pressed at random moments, at the place the page gives her: how deep a leg is in another, and the hardest jolt of her hips,
// chest and head, as how much further one of them goes up or down in a sixtieth of a second than in the one before.
function presses({ seed, seconds, dt = DT }) {
  const w = studio();
  settle(w.pace.follow);
  let n = seed, now = 0, left = 4, count = 0, deep = -1, who = '', jolt = 0, where = '';
  const rnd = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  // (over the same time at any frame rate, a sixtieth of a second or a longer frame)
  const high = [[], [], []], span = Math.max(Math.round(DT / dt), 1), over = 3600 * (span * dt) ** 2;
  while (w.time < seconds) {
    left -= dt;
    if (left < 0) {
      const next = Math.floor(rnd() * 4);
      now = next === now ? (next + 1) % 4 : next;
      w.pace.set(PACES[now]);
      left = 0.4 + rnd() * rnd() * 9;
      count++;
    }
    w.frame(dt);
    const pw = poseWorld(skeleton, w.pose), at = `${w.pace.state.mode} at ${w.time.toFixed(2)} s, ${PACES[now]} asked for`;
    const legs = LEGS.map(([lower, paw], k) => {
      const pt = points[PADS[k]], o = turned(pw.wq[ix[pt.bone]], pt.p);
      return [pw.wp[ix[lower]], pw.wp[ix[paw]], pw.wp[ix[pt.bone]].map((x, i) => x + o[i])];
    });
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        for (let i = 0; i < 4; i++) {
          const d = THICK[a >> 1][i & 1] + THICK[b >> 1][i >> 1] - between(legs[a][i & 1], legs[a][(i & 1) + 1], legs[b][i >> 1], legs[b][(i >> 1) + 1]);
          if (d > deep) {
            deep = d;
            who = `${LEGS[a][0]} and ${LEGS[b][0]}, ${at}`;
          }
        }
      }
    }
    ['pelvis', 'chest', 'head'].forEach((name, i) => {
      const y = high[i];
      y.push(pw.wp[ix[name]][1]);
      if (y.length <= 2 * span) return;
      const j = Math.abs(y[2 * span] - 2 * y[span] + y[0]) / over;
      y.shift();
      if (j > jolt) {
        jolt = j;
        where = `${name}, ${at}`;
      }
    });
  }
  return { count, deep, who, jolt, where };
}

test('studio dog: whenever her pace is changed, no leg goes into another and her body does not jolt', (t) => {
  const r = presses({ seed: 11, seconds: 240 });
  assert.ok(r.count > 60, `${r.count} changes looked at`);
  assert.ok(r.deep < 0, `a leg is ${mm(r.deep)} into another: ${r.who}`);
  // 10 mm in a sixtieth of a second is 3.7 times her weight, about what a gallop has at its hardest
  assert.ok(r.jolt < 0.01, `a jolt of ${mm(r.jolt)}: ${r.where}`);
  t.diagnostic(`${r.count} changes: legs ${mm(-r.deep)} apart at the least, the hardest jolt ${mm(r.jolt)} (${r.where})`);
});

test('studio dog, slow: the same for half an hour of changes, at thirty, sixty and a hundred and twenty frames a second', { skip: process.env.TRAIL_SLOW !== '1' }, (t) => {
  for (const [seed, fps] of [[23, 60], [31, 30], [61, 60], [71, 120]]) {
    const r = presses({ seed, seconds: 450, dt: 1 / fps });
    assert.ok(r.deep < 0.001, `seed ${seed}, ${fps} a second: a leg is ${mm(r.deep)} into another: ${r.who}`);
    assert.ok(r.jolt < 0.01, `seed ${seed}, ${fps} a second: a jolt of ${mm(r.jolt)}: ${r.where}`);
    t.diagnostic(`seed ${seed}, ${fps} a second, ${r.count} changes: legs ${mm(-r.deep)} apart at the least, the hardest jolt ${mm(r.jolt)} (${r.where})`);
  }
});

test('studio dog: from every pace she comes to a stop without a step back, sits, and no leg of hers is thrown up', (t) => {
  for (const name of ['walk', 'trot', 'gallop']) {
    const w = studio(), names = LEGS.flatMap(([lower, paw], k) => [[lower, [0, 0, 0]], [paw, [0, 0, 0]], [points[PADS[k]].bone, points[PADS[k]].p]]);
    settle(w.pace.follow);
    let back = 0, far = 0, where = '';
    for (let run = 0; run < 8; run++) {
      w.pace.set(name);
      w.run(4.5 + 0.037 * run);
      w.pace.set('rest');
      const from = w.time, last = [];
      let went = 0;
      w.run(5, () => {
        const speed = w.pace.state.speed;
        went += Math.max(-speed, 0) * DT;
        last.push(names.map(([bone, p]) => w.at(bone, p)));
        if (speed > 0.6) last.length = 0;
        if (last.length < 3) return;
        const [a, b, c] = last;
        last.shift();
        b.forEach((p, i) => {
          const off = Math.hypot(...p.map((x, j) => (a[i][j] + c[i][j]) / 2 - x));
          if (off > far) {
            far = off;
            where = `${names[i][0]}, stop ${run}, ${(w.time - from).toFixed(2)} s after, ${w.pace.state.mode}`;
          }
        });
      });
      assert.equal(w.pace.state.mode, 'sit', `${name}: 5 s after a stop she is in a ${w.pace.state.mode}`);
      back = Math.max(back, went);
    }
    assert.ok(back < 0.005, `${name} to rest: she goes back ${mm(back)}`);
    assert.ok(far < 0.015, `${name} to rest: a leg is thrown ${mm(far)} off its way in a frame (${where})`);
    t.diagnostic(`${name} to rest: she goes back ${mm(back)}, a point of a leg is ${mm(far)} off its way in a frame at the most (${where})`);
  }
});

test('studio dog: at a change of pace her legs swing through, and none snaps from behind her to in front of her', (t) => {
  for (const [from, to] of [['gallop', 'walk'], ['trot', 'gallop'], ['walk', 'gallop'], ['gallop', 'trot'], ['trot', 'walk'], ['gallop', 'rest']]) {
    const w = studio();
    settle(w.pace.follow);
    let most = 0, where = '';
    for (let run = 0; run < 8; run++) {
      w.pace.set(from);
      w.run(4 + 0.071 * run);
      w.pace.set(to);
      const start = w.time;
      let last = null;
      w.run(1.8, () => {
        const now = LEGS.map(([, paw]) => w.at(paw, [0, 0, 0])[0]);
        if (last) now.forEach((x, k) => {
          const v = (x - last[k]) / DT;
          if (v > most) {
            most = v;
            where = `${LEGS[k][1]}, change ${run}, ${(w.time - start).toFixed(2)} s after`;
          }
        });
        last = now;
      });
    }
    // an ordinary swing at a trot is over in 0.2 s and takes a paw past her at 2 to 3 m/s
    assert.ok(most < 5, `${from} to ${to}: a paw snaps past her at ${most.toFixed(1)} m/s (${where})`);
    t.diagnostic(`${from} to ${to}: a paw goes forward past her at ${most.toFixed(1)} m/s at the most (${where})`);
  }
});

test('studio dog: at rest she looks at the lens, on whichever side it is', () => {
  const side = (lens) => {
    const w = studio();
    for (let i = 0; i < 60 * 6; i++) w.frame(DT, lens);
    assert.equal(w.pace.state.lookAt, 'camera');
    // the point she is given is the lens, in the course she runs on
    const st = w.pace.state;
    assert.ok(Math.abs(st.look[0] - st.x + SPOT[0] - lens.x) < 1e-9 && Math.abs(st.look[1] - lens.y) < 1e-9 && Math.abs(st.look[2] - st.z + SPOT[1] - lens.z) < 1e-9);
    // her nose from between her eyes, in the studio
    const nose = w.at('head', [0.1, 0, 0]);
    const head = w.at('head', [0, 0, 0]);
    return nose[2] - head[2];
  };
  const right = side({ x: 2.5, y: 1.2, z: 4 });
  const left = side({ x: 2.5, y: 1.2, z: -4 });
  assert.ok(right > 0.02 && left < -0.02, `her nose points ${right.toFixed(3)} and ${left.toFixed(3)} m to the side of the lens`);
});

// A lens so many degrees to her right, m from her and m over the floor.
const lensAt = (deg, far = 2.4, up = 0.5) => ({ x: SPOT[0] + far * Math.cos((deg * Math.PI) / 180), y: up, z: SPOT[1] + far * Math.sin((deg * Math.PI) / 180) });

test('studio dog: at a pace she looks where she runs, now and then at a lens that is before her, and never at a rider or a bike that are not there', (t) => {
  for (const pace of ['walk', 'trot', 'gallop']) {
    const share = (deg) => {
      const sees = {}, lens = lensAt(deg, 4, 0.9);
      let n = 0, up = 0;
      for (const seed of [1, 2, 3]) {
        const w = studio({ seed });
        w.pace.set(pace);
        for (let i = 0; i < 60 * 65; i++) {
          w.frame(DT, lens);
          if (i < 300) continue;
          const st = w.pace.state;
          sees[st.lookAt] = (sees[st.lookAt] || 0) + 1;
          up += Math.atan2(st.look[1] - 0.36, Math.hypot(st.look[0] - st.x, st.look[2] - st.z));
          n++;
        }
      }
      for (const k of Object.keys(sees)) sees[k] /= n;
      return { camera: 0, ...sees, up: (up / n) * (180 / Math.PI) };
    };
    const before = share(40), behind = share(150), said = `${pace}: ahead ${(100 * before.ahead).toFixed(0)} % of the time, at a lens before her ${(100 * before.camera).toFixed(0)} %, at one behind her ${(100 * behind.camera).toFixed(0)} %, ${before.up.toFixed(1)} deg up on average`;
    for (const s of [before, behind]) assert.ok(!s.rider && !s.bike && s.ahead > 0.55, said);
    assert.ok(before.camera > 0.02 && before.camera < 0.35 && behind.camera === 0 && Math.abs(before.up) < 4, said);
    t.diagnostic(said);
  }
});

test('studio dog: before a lens that keeps still something beside it takes her eye now and then, and a lens that moves has all of it', (t) => {
  const share = (way) => {
    let off = 0, n = 0;
    for (const seed of [1, 2, 3]) {
      const w = studio({ seed });
      for (let i = 0; i < 60 * 125; i++) {
        w.frame(DT, lensAt(way(i * DT)));
        if (i < 300) continue;
        if (w.pace.state.lookAt !== 'camera') off++;
        n++;
      }
    }
    return off / n;
  };
  const still = share(() => 20), moves = share((s) => 20 * Math.sin(0.5 * s)), said = `she looks beside a lens that keeps still ${(100 * still).toFixed(1)} % of the time, beside one that moves ${(100 * moves).toFixed(1)} %`;
  assert.ok(still > 0.02 && still < 0.15 && moves < 0.005, said);
  t.diagnostic(said);
});

test('studio dog: as the lens swings round her, her eyes are off after it first, and her head comes after them', (t) => {
  const lates = [];
  [[-30, 35], [40, -20], [0, 50], [10, -45], [-50, 10], [25, -40], [-10, 45], [50, -10]].forEach(([from, to], i) => {
    const w = studio({ seed: 7 + i }), gaze = createGaze(7 + i);
    // where her nose and her eyes point, in degrees to her right
    const sees = (deg) => {
      w.frame(DT, lensAt(deg));
      const o = w.at('head', [0, 0, 0]), axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => w.at('head', a).map((x, k) => x - o[k]));
      const { look, lookAt } = w.gait.sight, to = o.map((x, k) => look[k] + w.pace.world[12 + k] - w.gait.world[12 + k] - x);
      const [a, b] = gaze.step(DT, axes.map((e) => e[0] * to[0] + e[1] * to[1] + e[2] * to[2]), lookAt, [...axes[0], 0, ...axes[1], 0, ...axes[2], 0, ...o, 1]).gaze;
      const way = [0, 2].map((k) => Math.cos(b) * Math.cos(a) * axes[0][k] + Math.sin(b) * axes[1][k] + Math.cos(b) * Math.sin(a) * axes[2][k]);
      return [Math.atan2(axes[0][2], axes[0][0]), Math.atan2(way[1], way[0])].map((x) => (x * 180) / Math.PI);
    };
    let was;
    for (let s = 0; s < 6; s += DT) was = sees(from);
    const off = [0, 0];
    for (let n = 1; n <= 90; n++) {
      const u = Math.min(1, (n * DT) / 0.25), at = sees(from + (to - from) * u * u * (3 - 2 * u));
      for (const k of [0, 1]) if (!off[k] && Math.sign(to - from) * (at[k] - was[k]) > 4) off[k] = n * DT;
    }
    assert.ok(off[0] && off[1], `from ${from} to ${to} degrees: ${off}`);
    lates.push(Math.round(1000 * (off[0] - off[1])));
  });
  const said = `her head comes ${lates.join(', ')} ms after her eyes`;
  assert.ok(Math.min(...lates) >= 30 && Math.max(...lates) <= 300, said);
  t.diagnostic(said);
});

test('studio dog: the end of her course is not seen: she holds her place and her gallop through it', () => {
  const w = studio();
  w.pace.set('gallop');
  let wraps = 0, last = w.pace.bike.s, since = Infinity, step = 0;
  w.run(420, () => {
    if (w.pace.bike.s < last) {
      wraps++;
      since = 0;
    }
    last = w.pace.bike.s;
    since++;
    step = Math.max(step, Math.abs(w.pace.beltX));
    assert.equal(w.pace.world[12], SPOT[0]);
    assert.equal(w.pace.world[14], SPOT[1]);
    assert.ok(w.pace.bike.s >= w.pace.course.sMin && w.pace.bike.s <= w.pace.course.sMax);
    if (since > 60 && since < 600) assert.equal(w.pace.state.mode, 'gallop', `${(since * DT).toFixed(1)} s after the end of the course`);
  });
  assert.ok(wraps >= 1, 'seven minutes at a gallop reach the end of the course');
  assert.ok(step < 0.2, `the ground never jumps: ${step.toFixed(3)} m in a frame at the most`);
});

test('studio dog: the same seed gives the same run, another seed another, and a reset starts her again', () => {
  const run = (seed) => {
    const w = studio({ seed });
    for (const name of ['rest', 'trot', 'gallop']) {
      w.pace.set(name);
      w.run(3);
    }
    return w;
  };
  const a = run(7), b = run(7), c = run(8);
  assert.deepEqual(Array.from(a.pose.q), Array.from(b.pose.q));
  assert.deepEqual(Array.from(a.pace.world), Array.from(b.pace.world));
  assert.notDeepEqual(Array.from(a.pose.q), Array.from(c.pose.q));
  a.pace.reset();
  a.gait.reset();
  assert.equal(a.pace.pace, 'rest');
  assert.equal(a.pace.travel, 0);
  a.run(3);
  assert.ok(Math.abs(a.pace.state.speed) < 0.05, 'after a reset she rests');
  a.pace.place(-1, 0.5);
  a.frame();
  assert.equal(a.pace.world[12], -1);
  assert.equal(a.pace.world[14], 0.5);
});

// Runs in its own process: the heap of a test run is shared with everything else it has loaded, and a measure follows what ran before it.
// what: a pace of her driver, or 'alone' for the follower and the gait by a standing bike without her driver.
function cost(what) {
  const code = `
    import { createSkeleton, createPose } from ${JSON.stringify(new URL('../src/trail/dog/skeleton.js', import.meta.url).href)};
    import { createGait, FOLLOW } from ${JSON.stringify(new URL('../src/trail/dog/gait.js', import.meta.url).href)};
    import { createFollow } from ${JSON.stringify(new URL('../src/trail/dog/follow.js', import.meta.url).href)};
    import { createPace } from ${JSON.stringify(new URL('../src/app/studio-pace.js', import.meta.url).href)};
    const what = ${JSON.stringify(what)};
    const skeleton = createSkeleton();
    const lens = { x: 3.1, y: 1.9, z: 3.7 };
    const pace = createPace({ seed: 7, at: [0.65, 0.78] });
    const dog = what === 'alone' ? createFollow({ course: pace.course, seed: 7, tune: FOLLOW, ground: () => 0 }) : pace.follow;
    const gait = createGait({ skeleton, surface: dog.surface, course: pace.course, seed: 7 });
    const pose = createPose(skeleton);
    const bike = { s: pace.bike.s, speed: 0, phase: 'settling', lean: 0, air: false };
    if (what === 'alone') dog.place(bike);
    else pace.set(what);
    const step = what === 'alone' ? () => { dog.update(1 / 60, bike); gait.update(1 / 60, dog.state, pose); } : () => pace.update(1 / 60, gait, pose, lens);
    for (let i = 0; i < 30000; i++) step();
    const calls = 4000;
    let least = Infinity;
    for (let run = 0; run < 7; run++) {
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < calls; i++) step();
      const grown = process.memoryUsage().heapUsed - before;
      if (grown >= 0 && grown < least) least = grown;
    }
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 20000; i++) step();
    console.log(JSON.stringify({ bytes: least / calls, us: Number(process.hrtime.bigint() - t0) / 1e3 / 20000, mode: dog.state.mode }));
  `;
  // compiled on this thread, so a measure never runs on code still waiting for the optimiser
  return JSON.parse(execFileSync(process.execPath, ['--no-concurrent-recompilation', '--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('studio dog: her driver allocates nothing per frame, and with the follower and the gait takes a few microseconds', (t) => {
  const said = [];
  for (const name of ['walk', 'trot', 'gallop']) {
    const r = cost(name);
    assert.equal(r.mode, name);
    // one boxed number a frame would be 16 bytes
    assert.ok(r.bytes < 4, `${name}: ${r.bytes.toFixed(2)} bytes a frame`);
    // the budget is 300 microseconds for her whole update
    assert.ok(r.us < 100, `${name}: ${r.us.toFixed(1)} microseconds a frame`);
    said.push(`${name} ${r.bytes.toFixed(2)} bytes and ${r.us.toFixed(1)} us`);
  }
  // at rest she sits, and what the follower and the gait of a sitting dog take is theirs: the driver adds nothing to it
  const rest = cost('rest'), alone = cost('alone');
  assert.equal(rest.mode, 'sit');
  assert.equal(alone.mode, 'sit');
  assert.ok(rest.bytes - alone.bytes < 4, `at rest: ${rest.bytes.toFixed(2)} bytes a frame with her driver, ${alone.bytes.toFixed(2)} without`);
  assert.ok(rest.us < 100, `at rest: ${rest.us.toFixed(1)} microseconds a frame`);
  said.push(`rest ${rest.bytes.toFixed(2)} bytes and ${rest.us.toFixed(1)} us, of which the follower and the gait alone ${alone.bytes.toFixed(2)} bytes`);
  t.diagnostic(`a frame: ${said.join('; ')}`);
});

// ------------------------------------------------------------------ her switch

// What studio-dog.js hands the switch, without a renderer: every call is noted.
function fakeDog(calls) {
  return {
    size: 1,
    point: { x: 0.8, y: 0.36, z: 0.8 },
    show: (on) => calls.push(`show ${on}`),
    update: (dt) => calls.push(`update ${dt}`),
    setPace: (name) => calls.push(`pace ${name}`),
    release: () => calls.push('release'),
    restored: () => calls.push('restored'),
    dispose: () => calls.push('dispose'),
  };
}

// The switch with a module that builds her when the test says so.
function switched({ asked = null, fail = false } = {}) {
  const calls = [];
  const events = [];
  const builds = [];
  const rig = { retarget: () => calls.push('retarget'), frame: (r) => calls.push(`frame ${r}`) };
  const load = async () => ({
    createStudioDog({ job, onProgress }) {
      calls.push('build');
      return new Promise((resolve, reject) => {
        builds.push({
          job, onProgress,
          finish: () => (fail ? reject(new Error('no dog')) : resolve(job.cancelled ? null : fakeDog(calls))),
          late: () => resolve(fakeDog(calls)),
        });
      });
    },
  });
  const quiet = { count: 0 };
  const fiona = createFiona({
    stage: { camera: {} }, rig, asked, load, emit: (name, f) => events.push(`${name} ${f.status}`), toBike: () => calls.push('to bike'), quiet: () => quiet.count++,
  });
  return { fiona, calls, events, builds, quiet, settle: () => new Promise((resolve) => setTimeout(resolve, 0)) };
}

test('studio dog: one default for both scenes, hidden for now, and hidden she is not built or loaded', async () => {
  assert.equal(FIONA_SHOWN, false, 'the shared default is hidden for now');
  const w = switched();
  assert.equal(w.fiona.shown, false);
  assert.equal(w.fiona.status, 'hidden');
  w.fiona.enter();
  w.fiona.present(DT);
  await w.settle();
  assert.deepEqual(w.calls, [], 'hidden, nothing of hers is asked for');
  assert.equal(w.fiona.lookAt('fiona'), 'bike', 'there is nobody to look at');
  assert.equal(w.fiona.subject({ copy() { throw new Error('the orbit is the bike\'s'); } }), false);
  // the address shows her: built once the studio stands, never before
  const asked = switched({ asked: true });
  assert.equal(asked.fiona.shown, true);
  await asked.settle();
  assert.deepEqual(asked.calls, [], 'an address for the trail builds her there alone');
  asked.fiona.enter();
  assert.equal(asked.fiona.status, 'coming');
  await asked.settle();
  assert.deepEqual(asked.calls, ['build']);
  assert.equal(switched({ asked: false }).fiona.shown, false);
});

test('studio dog: shown for the first time she is on her way, then shown; hidden again she is kept, and her pace and the look at her are hers', async () => {
  const w = switched();
  w.fiona.enter();
  assert.equal(w.fiona.setPace('trot'), 'trot', 'a pace chosen before she is there waits for her');
  assert.equal(w.fiona.show(true), true);
  assert.equal(w.fiona.status, 'coming');
  await w.settle();
  assert.equal(w.quiet.count, 0);
  w.builds[0].onProgress(0.4);
  assert.equal(w.fiona.progress, 0.4);
  assert.equal(w.fiona.dog, null);
  assert.equal(w.quiet.count, 1, 'a slice of her building is no measure of the frame rate');
  w.builds[0].finish();
  await w.settle();
  assert.equal(w.quiet.count, 2, 'nor is the frame she arrives in');
  assert.equal(w.fiona.status, 'shown');
  assert.deepEqual(w.calls, ['build', 'pace trot', 'show true']);
  assert.ok(w.events.includes('fiona coming') && w.events.at(-1) === 'fiona shown', 'the interface is told of each state');
  w.fiona.present(DT);
  assert.equal(w.calls.at(-1), `update ${DT}`);
  // the orbit goes to her face and back
  assert.equal(w.fiona.lookAt('fiona'), 'fiona');
  assert.ok(w.calls.includes('retarget') && w.calls.some((c) => c.startsWith('frame ')));
  const out = { copy(p) { this.p = p; } };
  assert.equal(w.fiona.subject(out), true);
  assert.equal(out.p, w.fiona.dog.point);
  w.fiona.bikeTaken();
  assert.equal(w.fiona.look, 'bike', 'a view of the bike takes the orbit back');
  w.fiona.lookAt('fiona');
  assert.equal(w.fiona.setPace('gallop'), 'gallop');
  assert.equal(w.fiona.setPace('fly'), 'gallop');
  // hidden: not drawn and not moved, the orbit back on the bike, and she is not built a second time
  w.calls.length = 0;
  assert.equal(w.fiona.show(false), false);
  assert.equal(w.fiona.status, 'hidden');
  assert.equal(w.fiona.look, 'bike');
  w.fiona.present(DT);
  assert.deepEqual(w.calls, ['show false', 'to bike']);
  w.fiona.show(true);
  await w.settle();
  assert.equal(w.fiona.status, 'shown');
  assert.equal(w.builds.length, 1);
});

test('studio dog: leaving for the trail lets her go, the switch goes along, and back in the studio she is built again', async () => {
  const w = switched({ asked: true });
  w.fiona.enter();
  await w.settle();
  w.builds[0].finish();
  await w.settle();
  w.fiona.lookAt('fiona');
  w.calls.length = 0;
  w.fiona.leave();
  assert.deepEqual(w.calls, ['dispose']);
  assert.equal(w.fiona.dog, null);
  assert.equal(w.fiona.status, 'hidden');
  assert.equal(w.fiona.look, 'bike');
  assert.equal(w.fiona.shown, true, 'the switch is the trail\'s now');
  // the trail's own switch writes it
  w.fiona.shown = false;
  w.fiona.enter();
  await w.settle();
  assert.equal(w.builds.length, 1, 'hidden on the trail, she is not built on the way back');
  w.fiona.leave();
  w.fiona.shown = true;
  w.fiona.enter();
  assert.equal(w.fiona.status, 'coming');
  await w.settle();
  assert.equal(w.builds.length, 2);
  // the studio is left while she is being built: the build is given up, and one that ends anyway is let go
  w.fiona.leave();
  assert.equal(w.builds[1].job.cancelled, true);
  w.calls.length = 0;
  w.builds[1].late();
  await w.settle();
  assert.deepEqual(w.calls, ['dispose']);
  assert.equal(w.fiona.dog, null);
  w.fiona.enter();
  await w.settle();
  w.builds[2].finish();
  await w.settle();
  assert.equal(w.fiona.status, 'shown');
  // a lost context: her buffers are let go, and she is told when the renderer is back
  w.calls.length = 0;
  w.fiona.lost();
  w.fiona.restored();
  assert.deepEqual(w.calls, ['release', 'restored']);
});

test('studio dog: a build that fails is said once, the switch goes back, and the next press tries again', async (t) => {
  const w = switched({ fail: true });
  const said = t.mock.method(console, 'error', () => {});
  w.fiona.enter();
  w.fiona.show(true);
  await w.settle();
  w.builds[0].finish();
  await w.settle();
  assert.equal(w.fiona.status, 'failed');
  assert.equal(w.fiona.shown, false);
  assert.equal(said.mock.callCount(), 1);
  w.fiona.show(true);
  await w.settle();
  assert.equal(w.builds.length, 2);
});

test('studio dog: the studio never loads a file of hers: the app reaches her through import() alone', () => {
  const seen = new Map();
  const walk = (url) => {
    if (seen.has(url.href)) return;
    const text = readFileSync(url, 'utf8');
    seen.set(url.href, text);
    // static imports and re-exports; import() is left out
    for (const m of text.matchAll(/^\s*(?:import|export)\s[^'"()]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const spec = m[1] || m[2];
      if (spec.startsWith('.')) walk(new URL(spec, url));
    }
  };
  walk(new URL('../src/app/main.js', import.meta.url));
  walk(new URL('../src/app/ui/index.js', import.meta.url));
  assert.ok(seen.size > 20, `${seen.size} files of the studio looked through`);
  for (const href of seen.keys()) {
    assert.ok(!href.includes('/src/trail/'), `the studio loads ${href}`);
    assert.ok(!/studio-(dog|pace)\.js$/.test(href), `the studio loads ${href}`);
  }
  const own = [...seen.keys()].find((href) => href.endsWith('/src/app/fiona.js'));
  assert.ok(own, 'her switch is part of the studio');
  assert.ok(!/^\s*import\s/m.test(seen.get(own)), 'her switch imports nothing');
  assert.match(seen.get(own), /import\('\.\/studio-dog\.js'\)/);
});

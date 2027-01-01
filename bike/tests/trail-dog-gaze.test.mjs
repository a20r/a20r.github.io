// How Fiona's eyes live: they hold a point while her head moves, jump from spot to spot, never turn farther than an eye can, blink as often as a dog
// blinks, and do all of it again the same after a reset.

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAZE, createGaze } from '../src/trail/dog/gaze.js';

const DEG = Math.PI / 180;
const H = 1 / 60;
// a point so far off, seen from her head, in degrees to her right and up
const seen = (right, up, far = 30) => [far * Math.cos(up * DEG) * Math.cos(right * DEG), far * Math.sin(up * DEG), far * Math.cos(up * DEG) * Math.sin(right * DEG)];
const deg = (out) => [out.gaze[0] / DEG, out.gaze[1] / DEG];
// her head turned so many degrees to her right and up: the matrix that takes its frame to the world, and a way in the world as that head sees it
const headed = (right, up) => {
  const f = seen(right, up, 1), u = [-Math.sin(up * DEG) * Math.cos(right * DEG), Math.cos(up * DEG), -Math.sin(up * DEG) * Math.sin(right * DEG)];
  const r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  return { turn: [...f, 0, ...u, 0, ...r, 0, 0, 0, 0, 1], from: (w) => [f, u, r].map((a) => a[0] * w[0] + a[1] * w[1] + a[2] * w[2]) };
};

test('her eyes stay on a point while her head nods and turns under them', () => {
  const gaze = createGaze(3);
  let last = null;
  let still = 0;
  let worst = 0;
  for (let i = 0; i < 60 * 60; i++) {
    const t = i * H;
    const turn = 5 * Math.sin(2 * Math.PI * 1.9 * t);
    const nod = 4 * Math.sin(2 * Math.PI * 2.7 * t + 1);
    const head = headed(turn, nod);
    const [x, y] = deg(gaze.step(H, head.from(seen(2, 3)), 'rider', head.turn));
    const at = [x + turn, y + nod];
    const move = last ? Math.hypot(at[0] - last[0], at[1] - last[1]) : 0;
    // between two jumps
    if (last && move < 0.4) {
      still++;
      worst = Math.max(worst, move);
    }
    last = at;
  }
  assert.ok(still > 0.7 * 60 * 60, `they rest on a spot for ${still} of ${60 * 60} frames`);
  assert.ok(worst < 0.4, `at rest they slip by ${worst.toFixed(2)} degrees a frame`);
});

test('what moves they follow a little late and catch up with by jumps, and they are on it before her head is', () => {
  const gaze = createGaze(9);
  for (let i = 0; i < 90; i++) gaze.step(H, seen(-15, 0), 'trail');
  let jumps = 0, behind = 0, was = null, late = 0;
  for (let i = 1; i <= 45; i++) {
    const at = -15 + 40 * i * H;
    const [x] = deg(gaze.step(H, seen(at, 0), 'trail'));
    if (was !== null && x - was > 1.5) jumps++;
    behind = Math.max(behind, Math.abs(at - x));
    late += (at - x) / 45;
    was = x;
  }
  assert.ok(jumps >= 1, `${jumps} jumps after a point that moves 40 degrees a second`);
  assert.ok(behind < 12 && Math.abs(late) < 6, `${behind.toFixed(1)} degrees off at the most, ${late.toFixed(1)} behind on average`);
});

test('they jump as eyes do: soon, quickly, and to the point', () => {
  const gaze = createGaze(5);
  for (let i = 0; i < 90; i++) gaze.step(H, seen(-12, 0), 'trail');
  let there = 0;
  for (let i = 1; i <= 60 && !there; i++) {
    const [x] = deg(gaze.step(H, seen(12, 0), 'trail'));
    if (Math.abs(x - 12) < 5.5) there = i * H;
  }
  assert.ok(there > 0.03 && there < 0.35, `from one point to the other in ${there} s`);
});

test('no eye turns farther than it can, and a point behind her is given up for the way ahead', () => {
  const gaze = createGaze(7);
  for (let i = 0; i < 60 * 40; i++) {
    const [x, y] = deg(gaze.step(H, seen(48 * Math.sin(i * 0.013), 40 * Math.sin(i * 0.007)), 'trail'));
    assert.ok(Math.abs(x) <= GAZE.most[0] + 0.2 && y >= -GAZE.most[1] - 0.2 && y <= GAZE.up + 0.2, `${x}, ${y} degrees`);
  }
  let sum = 0;
  for (let i = 0; i < 60 * 40; i++) sum += deg(gaze.step(H, seen(150, 10), 'trail'))[0];
  assert.ok(Math.abs(sum / 2400) < 4, `with the point behind her she looks ${sum / 2400} degrees aside`);
});

test('what is out of their reach they go to the end of it for, on its side, and wait for her head to bring them there; only what stays out of it they give up', () => {
  const gaze = createGaze(4);
  for (let i = 0; i < 90; i++) gaze.step(H, seen(-8, 0), 'camera');
  const at = [];
  for (let i = 0; i < 60 * 5; i++) at.push(deg(gaze.step(H, seen(64, 0), 'camera'))[0]);
  const wait = at.slice(15, 120), later = at.slice(240);
  assert.ok(Math.min(...wait) > 0.8 * GAZE.most[0], `for a point 64 degrees to her right they are ${Math.min(...wait).toFixed(0)} degrees round`);
  assert.ok(Math.max(...later.map(Math.abs)) < 12, `after ${GAZE.patience} s they look ahead: ${Math.max(...later.map(Math.abs)).toFixed(0)} degrees`);
  // her head comes round: in its frame the point comes back, and they are on it all the way
  for (let i = 0; i < 90; i++) gaze.step(H, seen(-8, 0), 'camera');
  let off = 0;
  for (let i = 0; i < 60; i++) {
    const turn = 60 * Math.min(i / 30, 1), head = headed(turn, 0), [x] = deg(gaze.step(H, head.from(seen(70, 0)), 'camera', head.turn));
    // (from where it lies as far out as they turn)
    if (70 - turn <= GAZE.most[0]) off = Math.max(off, Math.abs(x + turn - 70));
  }
  assert.ok(off < 4, `as her head comes round they are ${off.toFixed(1)} degrees off it`);
});

test('after a point that runs away from them they jump again at once', () => {
  const gaze = createGaze(9);
  for (let i = 0; i < 90; i++) gaze.step(H, seen(-25, 0), 'camera');
  let behind = 0;
  for (let i = 1; i <= 30; i++) {
    const at = -25 + 100 * i * H, [x] = deg(gaze.step(H, seen(at, 0), 'camera'));
    if (i > 12) behind = Math.max(behind, at - x);
  }
  assert.ok(behind < 12, `a point that goes 100 degrees a second is ${behind.toFixed(1)} degrees ahead of them at the most`);
});

test('from a person who moves they do not look away; from one who keeps still they do now and then', (ctx) => {
  const away = (speed) => {
    const gaze = createGaze(6);
    let n = 0, out = 0;
    for (let i = 0; i < 60 * 180; i++) {
      const at = speed ? 12 * Math.sin((speed / 12) * i * H) : 0, [x] = deg(gaze.step(H, seen(at, 0), 'camera'));
      out = Math.abs(x - at) > 6.5 ? out + 1 : 0;
      if (out === 9) n++;
    }
    return n;
  };
  const still = away(0), moves = away(14);
  assert.ok(still >= 6 && moves === 0, `in three minutes they look away from a person ${still} times while he keeps still and ${moves} times while he moves`);
  ctx.diagnostic(`in three minutes they look away from a person ${still} times while he keeps still and ${moves} times while he moves`);
});

test('she blinks about as often as a dog, mostly not all the way, and her lids and pupils stay in range', (ctx) => {
  const gaze = createGaze(11);
  const minutes = 30;
  let blinks = 0;
  let whole = 0;
  let top = 0;
  let was = 0;
  for (let i = 0; i < minutes * 60 * 60; i++) {
    const { blink, pupil, brow, near } = gaze.step(H, seen(3, 4, 40), 'camera');
    assert.ok(blink[0] >= 0 && blink[0] <= 1 && blink[1] === blink[0], `lids ${blink}`);
    assert.ok(pupil > 0.4 && pupil < 0.6 && brow >= 0 && brow <= 1 && near >= 0 && near < 0.2, `pupil ${pupil}, brow ${brow}, near ${near}`);
    if (blink[0] > 0.1 && was <= 0.1) top = 0;
    top = Math.max(top, blink[0]);
    if (blink[0] <= 0.1 && was > 0.1) {
      blinks++;
      if (top > 0.95) whole++;
    }
    was = blink[0];
  }
  ctx.diagnostic(`${(blinks / minutes).toFixed(1)} blinks a minute, ${(100 * whole / blinks).toFixed(0)} % of them whole`);
  assert.ok(blinks / minutes > 7 && blinks / minutes < 18, `${blinks / minutes} blinks a minute`);
  assert.ok(whole / blinks > 0.2 && whole / blinks < 0.55, `${whole} of ${blinks} shut her eyes`);
});

test('with every big turn of her eyes goes a blink, and now and then one comes twice', (ctx) => {
  const gaze = createGaze(21);
  const from = [];
  let was = 0;
  let t = 0;
  const go = (s, right, kind) => {
    const first = from.length;
    for (let i = 0; i < s * 60; i++, t += H) {
      const [lid] = gaze.step(H, seen(right, 2), kind).blink;
      if (lid > 0.1 && was <= 0.1) from.push(t);
      was = lid;
    }
    return from.length - first;
  };
  go(2, -12, 'trail');
  let big = 0;
  for (let k = 0; k < 60; k++) {
    // one that is on its way already does for the turn, and a spot on the near side of the point makes it a small one
    const due = t - (from.at(-1) ?? -9) < 0.6;
    const [stood] = deg(gaze.out);
    const blinks = go(0.2, k % 2 ? -12 : 12, 'trail');
    const turned = Math.abs(deg(gaze.out)[0] - stood);
    if (turned > GAZE.blink.turn + 1 && !due) {
      big++;
      assert.ok(blinks >= 1, `a turn of ${turned.toFixed(0)} degrees without a blink`);
    }
    go(1.5, k % 2 ? -12 : 12, 'trail');
  }
  assert.ok(big > 15, `${big} big turns`);
  from.length = 0;
  go(1800, 3, 'camera');
  const twice = from.slice(1).filter((x, i) => x - from[i] < 0.55).length / from.length;
  ctx.diagnostic(`${(100 * twice).toFixed(0)} % of ${from.length} blinks come right after another`);
  assert.ok(twice > 0.06 && twice < 0.3, `${twice}`);
});

test('she raises her brow for a person more often than for the trail', (ctx) => {
  const lifts = (kind) => {
    const gaze = createGaze(13);
    let n = 0;
    let up = false;
    for (let i = 0; i < 60 * 60 * 20; i++) {
      const { brow } = gaze.step(H, seen(0, 0), kind);
      if (!up && brow > 0.4) n++;
      up = brow > (up ? 0.2 : 0.4);
    }
    return n / 20;
  };
  const [person, trail] = [lifts('camera'), lifts('trail')];
  ctx.diagnostic(`${person} times a minute for a person, ${trail} for the trail`);
  assert.ok(person > 3 && person < 7 && person > 2 * trail, `${person} and ${trail} times a minute`);
});

test('a step of no time changes nothing, a reset brings the same looks again, another seed brings others', () => {
  const run = (gaze) => Array.from({ length: 900 }, (_, i) => {
    const out = gaze.step(H, seen(5 * Math.sin(i / 50), 3), i % 400 < 200 ? 'rider' : 'trail');
    return [...out.gaze, ...out.blink, out.pupil, out.brow];
  });
  const gaze = createGaze(17);
  const first = run(gaze);
  const held = [...gaze.step(0, seen(0, 0), 'rider').gaze];
  assert.deepEqual(held, first.at(-1).slice(0, 2));
  gaze.reset();
  assert.deepEqual(run(gaze), first);
  assert.notDeepEqual(run(createGaze(18)), first);
  assert.ok(first.flat().every((x) => x - x === 0));
});

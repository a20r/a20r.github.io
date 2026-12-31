// What moves Fiona's hair: finite through every pose and any air, springs that trail, swing through and settle, an update that allocates nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';

// skeleton.js imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const { Matrix4 } = await import('three');
const { LIMITS, POSES, createSkeleton, createPose, setPose } = await import('../src/trail/dog/skeleton.js');
const { FUR, REGIONS, boneRegions, createBreeze } = await import('../src/trail/dog/fur.js');

const skeleton = createSkeleton();
const breeze = createBreeze(skeleton);
const IDENT = new Matrix4().elements;
const uniforms = (fur) => fur.uniforms;
const finite = (a) => a.every((x) => x - x === 0);
const region = (name) => REGIONS.indexOf(name);
// the lean of a region as the shader reads it
const lean = (fur, name) => Array.from(uniforms(fur).uFurLag.value.subarray(region(name) * 4, region(name) * 4 + 3));
const standing = () => setPose(skeleton, POSES.stand, createPose(skeleton));
// a world matrix: the figure at x along the scene's X, turned by yaw about Y
const placed = (x, y = 0, yaw = 0, out = new Float64Array(16)) => {
  out.fill(0);
  out[0] = Math.cos(yaw);
  out[2] = -Math.sin(yaw);
  out[5] = 1;
  out[8] = Math.sin(yaw);
  out[10] = Math.cos(yaw);
  out[12] = x;
  out[13] = y;
  out[15] = 1;
  return out;
};
function wild(rnd, out) {
  const most = Math.max(LIMITS.earLift, LIMITS.elbow[1], LIMITS.wrist[1], LIMITS.hock[1], -LIMITS.stifle[0]);
  for (let b = 0; b < skeleton.count; b++) {
    const ang = (rnd() * 2 - 1) * most;
    let x = rnd() * 2 - 1;
    let y = rnd() * 2 - 1;
    let z = rnd() * 2 - 1;
    const l = Math.hypot(x, y, z) || 1;
    const s = Math.sin(ang / 2) / l;
    out.q.set([x * s, y * s, z * s, Math.cos(ang / 2)], b * 4);
  }
  out.p.set([rnd() * 0.2 - 0.1, 0.2 + rnd() * 0.3, rnd() * 0.2 - 0.1]);
  return out;
}

test('every bone has a region, and what hangs from an ear, a leg or the tail moves with it', () => {
  const of = boneRegions(skeleton);
  assert.equal(of.length, skeleton.bones.length);
  const name = (bone) => REGIONS[of[skeleton.index[bone]]];
  for (const [bone, want] of [['head', 'head'], ['jaw', 'head'], ['ear1L', 'earL'], ['ear2R', 'earR'], ['neck', 'neck'], ['chest', 'chest'], ['pelvis', 'body'], ['forearmL', 'foreL'], ['shankR', 'hindR'], ['tail2', 'tail']]) assert.equal(name(bone), want, bone);
});

test('finite through every pose, any air and any step of time', () => {
  const fur = breeze;
  const u = uniforms(fur);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pose = createPose(skeleton);
  const world = new Float64Array(16);
  const check = (label) => {
    assert.ok(finite(u.uFurLag.value) && finite(u.uFurAir.value) && finite(u.uFurClock.value), `${label}: uniforms`);
    for (let r = 0; r < REGIONS.length; r++) {
      const l = Math.hypot(u.uFurLag.value[r * 4], u.uFurLag.value[r * 4 + 1], u.uFurLag.value[r * 4 + 2]);
      assert.ok(l <= FUR.maxLean + 1e-6, `${label}: ${REGIONS[r]} leans ${l}`);
      assert.ok(u.uFurLag.value[r * 4 + 3] >= 0 && u.uFurLag.value[r * 4 + 3] <= 1, `${label}: ${REGIONS[r]} flutters ${u.uFurLag.value[r * 4 + 3]}`);
    }
    // the air has a direction, or there is none and it ripples nothing
    const dir = Math.hypot(u.uFurAir.value[0], u.uFurAir.value[1], u.uFurAir.value[2]);
    assert.ok(Math.abs(dir - 1) < 1e-4 || (dir === 0 && u.uFurClock.value[1] === 0), `${label}: the air's direction is ${dir} long`);
    assert.ok(u.uFurClock.value[1] >= 0 && u.uFurClock.value[1] <= FUR.rippleMost + 1e-6);
  };
  // the named poses, standing still in the trail's breeze
  for (const name of Object.keys(POSES)) {
    setPose(skeleton, POSES[name], pose);
    fur.reset();
    for (let k = 0; k < 30; k++) fur.update(1 / 60, pose, IDENT, null, k / 60);
    check(name);
  }
  // wild poses thrown about the scene in a gale, at every length of frame
  const steps = [0, 1e-6, 1 / 240, 1 / 60, 1 / 20, 0.2, 0.26, 3, 1 / 60, 1 / 60];
  let time = 0;
  for (let k = 0; k < 400; k++) {
    wild(rnd, pose);
    const dt = steps[k % steps.length];
    time += dt;
    placed(rnd() * 40 - 20, rnd() * 3, rnd() * 6.3, world);
    const wind = k % 3 === 0 ? null : [rnd() * 60 - 30, rnd() * 10 - 5, rnd() * 60 - 30];
    fur.update(dt, pose, k % 2 ? world : { elements: world }, wind, time);
    if (k % 20 === 0) check(`wild ${k}`);
  }
  // dead air and a figure that does not move: nothing to divide by
  fur.reset();
  setPose(skeleton, POSES.stand, pose);
  for (let k = 0; k < 10; k++) fur.update(1 / 60, pose, IDENT, [0, 0, 0], 0);
  check('dead air');
  fur.reset();
});

test('the hair trails when she runs, swings through when she stops, and settles', () => {
  const fur = breeze;
  const pose = standing();
  const world = new Float64Array(16);
  const still = [0, 0, 0];
  fur.reset();
  // at rest in still air: nothing leans
  for (let k = 0; k < 120; k++) fur.update(1 / 60, pose, placed(0, 0, 0, world), still, k / 60);
  for (const name of REGIONS) assert.ok(Math.hypot(...lean(fur, name)) < 1e-3, `${name} at rest leans ${lean(fur, name)}`);
  // running along +X, her forward, at 7 m/s: every region trails behind, the ears and the plume most
  let x = 0;
  let t = 2;
  for (let k = 0; k < 180; k++) {
    x += 7 / 60;
    t += 1 / 60;
    fur.update(1 / 60, pose, placed(x, 0, 0, world), still, t);
  }
  for (const name of REGIONS) assert.ok(lean(fur, name)[0] < -0.02, `${name} trails: ${lean(fur, name)}`);
  const trail = lean(fur, 'earL')[0];
  assert.ok(trail < lean(fur, 'body')[0] * 1.5, `the ears trail more than the short coat: ${trail} against ${lean(fur, 'body')[0]}`);
  assert.ok(lean(fur, 'tail')[0] < lean(fur, 'body')[0] * 1.5);
  assert.ok(uniforms(fur).uFurLag.value[region('earL') * 4 + 3] > 0.5, 'the hair flutters at speed');
  // settled in the run: the lean no longer changes
  const before = lean(fur, 'earL');
  x += 7 / 60;
  fur.update(1 / 60, pose, placed(x, 0, 0, world), still, t + 1 / 60);
  assert.ok(Math.abs(lean(fur, 'earL')[0] - before[0]) < 2e-3, 'steady in a steady run');
  // she brakes to a stand in one second: the ears and the plume swing forward past rest, then come back
  let most = -Infinity;
  let at = 0;
  let v = 7;
  for (let k = 0; k < 300; k++) {
    v = Math.max(0, v - 7 / 60);
    x += v / 60;
    fur.update(1 / 60, pose, placed(x, 0, 0, world), still, t + k / 60);
    const l = lean(fur, 'earL')[0];
    if (l > most) {
      most = l;
      at = k / 60;
    }
  }
  assert.ok(most > 0.1, `the ears swing through by ${most}`);
  assert.ok(at > 0.3 && at < 1.5, `${at} s after she began to brake`);
  // she stops dead from a run: the hair goes to the end of its reach and no farther, and comes back
  for (let k = 0; k < 60; k++) fur.update(1 / 60, pose, placed((x += 7 / 60), 0, 0, world), still, k / 60);
  fur.update(1 / 60, pose, placed(x, 0, 0, world), still, 1);
  assert.ok(lean(fur, 'earL')[0] > 0.5 && Math.hypot(...lean(fur, 'earL')) <= FUR.maxLean + 1e-6, `a dead stop throws the ears forward: ${lean(fur, 'earL')}`);
  for (let k = 0; k < 240; k++) fur.update(1 / 60, pose, placed(x, 0, 0, world), still, 1 + k / 60);
  for (const name of REGIONS) assert.ok(Math.hypot(...lean(fur, name)) < 5e-3, `${name} settles: ${lean(fur, name)}`);
  assert.ok(uniforms(fur).uFurLag.value[region('earL') * 4 + 3] < 0.05, 'and stops fluttering');
  // a wind from her side leans every region with it, in her own frame whichever way she faces
  for (let k = 0; k < 240; k++) fur.update(1 / 60, pose, placed(x, 0, Math.PI / 2, world), [0, 0, 6], k / 60);
  const side = lean(fur, 'earL');
  // facing -Z after a quarter turn about Y, a wind toward +Z blows from her nose to her tail
  assert.ok(side[0] < -0.05 && Math.abs(side[2]) < 0.02, `a head wind leans the ears back: ${side}`);
  // put somewhere else in one frame: no kick, the hair is at once where the air of the new place holds it
  fur.update(1 / 60, pose, placed(x + 50, 0, Math.PI / 2, world), [0, 0, 6], 5);
  const moved = lean(fur, 'earL');
  assert.ok(moved[0] < -0.05 && Math.hypot(...moved) <= FUR.maxLean + 1e-6, `after a jump of 50 m the ears lean ${moved}`);
  fur.update(1 / 60, pose, placed(x + 50, 0, Math.PI / 2, world), [0, 0, 6], 5 + 1 / 60);
  const next = lean(fur, 'earL');
  assert.ok(Math.hypot(next[0] - moved[0], next[1] - moved[1], next[2] - moved[2]) < 0.03, `and do not swing: ${moved} then ${next}`);
  fur.reset();
  assert.ok(uniforms(fur).uFurLag.value.every((v) => v === 0), 'reset stills every region');
});

test('an update allocates nothing and is quick', (ctx) => {
  const fur = breeze;
  const pose = standing();
  const world = placed(0, 0, 0.3);
  const wind = [3, 0, 2];
  const N = 20000;
  const DT = 1 / 60;
  // whole seconds for the clock: a fraction made here would be a number allocated by this loop, not by the update
  const run = () => {
    for (let k = 0; k < N; k++) {
      world[12] = (k % 600) * 0.1;
      fur.update(DT, pose, world, k & 1 ? wind : null, k);
    }
  };
  run();
  let bytes = Infinity;
  let us = Infinity;
  for (let round = 0; round < 6; round++) {
    const h0 = getHeapStatistics().used_heap_size;
    const t0 = performance.now();
    run();
    const t1 = performance.now();
    const grown = getHeapStatistics().used_heap_size - h0;
    if (grown >= 0) bytes = Math.min(bytes, grown / N);
    us = Math.min(us, ((t1 - t0) * 1000) / N);
  }
  ctx.diagnostic(`breeze.update: ${us.toFixed(2)} us, ${bytes.toFixed(2)} bytes of heap an update`);
  assert.ok(bytes < 2, `${bytes.toFixed(2)} bytes an update`);
  // FIONA2.md 6 gives the whole of her 300 us a frame; the springs take a small share
  assert.ok(us < 30, `an update takes ${us.toFixed(2)} us`);
  fur.reset();
});

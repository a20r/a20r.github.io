// Terrain profile: shape of every feature and consistency of the queries.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain } from '../src/physics/terrain.js';

const terrain = createTerrain();
const feature = (type) => terrain.features.find((f) => f.type === type);
const maxHeight = (f, step = 0.002) => {
  let m = -Infinity;
  for (let x = f.x0; x <= f.x1; x += step) m = Math.max(m, terrain.height(x, 0));
  return m;
};

test('profile is periodic over about 48 m and depends on x only', () => {
  assert.ok(Math.abs(terrain.period - 48) < 1);
  for (let x = -30; x < 60; x += 0.37) {
    const h = terrain.height(x, 0);
    assert.ok(Number.isFinite(h) && h >= 0 && h <= 0.36);
    assert.equal(terrain.height(x, 5), h);
    assert.ok(Math.abs(terrain.height(x + terrain.period, 0) - h) < 1e-9);
    assert.ok(Math.abs(terrain.height(x - 2 * terrain.period, -3) - h) < 1e-9);
  }
});

test('ground is flat around the origin', () => {
  const n = [0, 0, 0];
  for (let x = -4; x <= 4; x += 0.05) {
    assert.equal(terrain.height(x, 0), 0);
    terrain.normal(x, 0, n);
    assert.deepEqual(n, [0, 1, 0]);
  }
});

test('features are listed in order with type, extent and label', () => {
  assert.deepEqual(terrain.features.map((f) => f.type), ['rollers', 'kerb', 'rocks', 'table', 'washboard']);
  let last = 4;
  for (const f of terrain.features) {
    assert.ok(f.x0 >= last && f.x1 > f.x0 && f.x1 < terrain.period - 4, `${f.type} extent`);
    assert.ok(typeof f.label === 'string' && f.label.length > 0);
    assert.ok(maxHeight(f) > 0.015, `${f.type} is not flat`);
    last = f.x1;
  }
  // flat between the features
  for (let i = 0; i + 1 < terrain.features.length; i++) {
    const mid = (terrain.features[i].x1 + terrain.features[i + 1].x0) / 2;
    assert.equal(terrain.height(mid, 0), 0);
  }
});

test('rollers: four 70 mm bumps 1.2 m apart', () => {
  const f = feature('rollers');
  assert.ok(Math.abs(f.x1 - f.x0 - 4 * 1.2) < 1e-9);
  for (let k = 0; k < 4; k++) {
    assert.ok(Math.abs(terrain.height(f.x0 + 1.2 * (k + 0.5), 0) - 0.07) < 1e-3, `crest ${k}`);
    assert.ok(terrain.height(f.x0 + 1.2 * k, 0) < 1e-3, `trough ${k}`);
  }
});

test('kerb: 100 mm step up with a 45 degree chamfer, then a square step down', () => {
  const f = feature('kerb');
  const n = [0, 0, 0];
  assert.ok(Math.abs(terrain.height(f.x0 + 0.05, 0) - 0.05) < 1e-6, 'chamfer rises 1:1');
  terrain.normal(f.x0 + 0.05, 0, n);
  assert.ok(Math.abs(n[0] + Math.SQRT1_2) < 1e-6 && Math.abs(n[1] - Math.SQRT1_2) < 1e-6 && n[2] === 0);
  assert.ok(Math.abs(terrain.height((f.x0 + f.x1) / 2, 0) - 0.1) < 1e-9);
  assert.ok(Math.abs(terrain.height(f.x1 - 1e-4, 0) - 0.1) < 1e-9);
  assert.ok(terrain.height(f.x1 + 1e-4, 0) < 1e-9, 'vertical face down');
});

test('rock garden: bumps of 20 to 60 mm, the same on every build', () => {
  const f = feature('rocks');
  const peaks = [];
  let prev = 0, rising = false;
  for (let x = f.x0; x <= f.x1 + 0.01; x += 0.001) {
    const h = terrain.height(x, 0);
    if (h < prev && rising) peaks.push(prev);
    rising = h > prev;
    prev = h;
  }
  assert.ok(peaks.length >= 10, `${peaks.length} rocks`);
  for (const p of peaks) assert.ok(p > 0.0195 && p < 0.0605, `rock height ${p}`);
  assert.ok(Math.max(...peaks) - Math.min(...peaks) > 0.01, 'heights vary');
  const again = createTerrain();
  for (let x = f.x0; x <= f.x1; x += 0.013) assert.equal(again.height(x, 0), terrain.height(x, 0));
});

test('table: ramp to 0.35 m, flat top, sharp drop', () => {
  const f = feature('table');
  assert.ok(Math.abs(maxHeight(f) - 0.35) < 1e-9);
  let prev = 0;
  for (let x = f.x0; x < f.x1; x += 0.01) {
    const h = terrain.height(x, 0);
    assert.ok(h >= prev - 1e-12, 'never descends before the drop');
    prev = h;
  }
  assert.ok(Math.abs(terrain.height(f.x1 - 1e-4, 0) - 0.35) < 1e-9);
  assert.ok(terrain.height(f.x1 + 1e-4, 0) < 1e-9);
});

test('washboard: regular small ripples', () => {
  const f = feature('washboard');
  const top = maxHeight(f, 0.001);
  assert.ok(top > 0.015 && top < 0.04, `ripple height ${top}`);
  let crests = 0, prev = 0, rising = false;
  for (let x = f.x0; x <= f.x1 + 0.01; x += 0.001) {
    const h = terrain.height(x, 0);
    if (h < prev && rising && prev > 0.5 * top) crests++;
    rising = h > prev;
    prev = h;
  }
  assert.ok(crests >= 8, `${crests} ripples`);
});

test('normals are unit length, point up and match the slope', () => {
  const n = [0, 0, 0];
  for (let x = 0; x < terrain.period; x += 0.0173) {
    const out = terrain.normal(x, 0, n);
    assert.equal(out, n);
    assert.ok(Math.abs(Math.hypot(n[0], n[1], n[2]) - 1) < 1e-9);
    assert.ok(n[1] > 0 && n[2] === 0);
  }
  // on the smooth rollers the normal follows the finite-difference slope
  const f = feature('rollers');
  for (let x = f.x0 + 0.05; x < f.x1; x += 0.11) {
    terrain.normal(x, 0, n);
    const slope = (terrain.height(x + 0.02, 0) - terrain.height(x - 0.02, 0)) / 0.04;
    assert.ok(Math.abs(-n[0] / n[1] - slope) < 0.03, `slope at ${x}`);
  }
});

test('sample and profile describe the same surface as height', () => {
  const s = terrain.sample(5, 12, 141);
  assert.equal(s.length, 141);
  for (let i = 0; i < 141; i++) assert.ok(Math.abs(s[i] - terrain.height(5 + (7 * i) / 140, 0)) < 1e-6);
  const kerb = feature('kerb');
  const p = terrain.profile(kerb.x0 - 0.5, kerb.x1 + 0.5);
  assert.ok(p.length >= 12 && p.length % 2 === 0);
  let vertical = false;
  for (let i = 0; i + 3 < p.length; i += 2) {
    assert.ok(p[i + 2] >= p[i], 'x never decreases');
    if (p[i + 2] === p[i] && Math.abs(p[i + 3] - p[i + 1]) > 0.09) vertical = true;
  }
  assert.ok(vertical, 'the kerb face is exact');
});

test('signed distance agrees with the height field and sees vertical faces', () => {
  const out = [0, 0, 0, 0];
  assert.ok(Math.abs(terrain.sdf(1, 0.3, 1, out) - 0.3) < 1e-12);
  assert.ok(Math.abs(terrain.sdf(1, -0.01, 1, out) + 0.01) < 1e-12, 'negative below the surface');
  // 20 mm in front of the table drop, half way up: the face is the closest surface
  const f = feature('table');
  const d = terrain.sdf(f.x1 + 0.02, 0.175, 0.5, out);
  assert.ok(Math.abs(d - 0.02) < 1e-9, `distance ${d}`);
  assert.ok(Math.abs(out[0] - 1) < 1e-9 && Math.abs(out[1]) < 1e-9, 'normal points out of the face');
  assert.ok(Math.abs(out[2] - f.x1) < 1e-9 && Math.abs(out[3] - 0.175) < 1e-9, 'closest point is on the face');
});

test('a flat terrain option exists for controlled experiments', () => {
  const flat = createTerrain({ flat: true });
  for (let x = -50; x < 50; x += 0.7) assert.equal(flat.height(x, 0), 0);
  assert.equal(flat.features.length, 0);
});

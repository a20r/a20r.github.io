// Contact spheres against the parts they stand for: every sphere must stay
// inside the envelope of its part and reach the faces that touch the ground.

import test from 'node:test';
import assert from 'node:assert/strict';
import { WHEEL, PT, DRIVE, TUBE, GRIP, BODIES } from '../src/spec.js';
import { contactSpheres } from '../src/physics/contact-points.js';
import { makeSim, run } from './helpers.mjs';

const spheres = contactSpheres();
const pick = (body, label) => spheres.filter((s) => s.body === body && s.label === label);
const MM = 1e-3;

test('every sphere sits on a body of the tree, with a finite centre and a positive radius', () => {
  const names = new Set(BODIES.map((b) => b.name));
  assert.ok(spheres.length > 0 && spheres.length <= 96, `${spheres.length} spheres fit the contact telemetry`);
  for (const s of spheres) {
    assert.ok(names.has(s.body), s.body);
    assert.ok(s.p.length === 3 && s.p.every(Number.isFinite) && s.r > 0 && s.mu > 0, s.label);
  }
  const sim = makeSim('free');
  assert.equal(sim.debug.spheres.length, spheres.length);
});

test('pedals: six spheres inside the Mallet E body, reaching its ends and both faces', () => {
  const P = DRIVE.pedal;
  for (const [body, side] of [['pedalR', 1], ['pedalL', -1]]) {
    const list = pick(body, 'pedal');
    assert.equal(list.length, 6);
    let front = 0, rear = 0, outer = 0, inner = Infinity;
    for (const s of list) {
      const w = side * s.p[2] - P.qFactor; // outboard of the platform centre
      assert.ok(Math.abs(s.p[0]) + s.r <= P.bodyLength / 2 + 1e-9, 'inside the length');
      assert.ok(Math.abs(w) + s.r <= P.bodyWidth / 2 + 1e-9, 'inside the width');
      assert.ok(side * s.p[2] - s.r > 0, 'outboard of the crank face');
      assert.ok(Math.abs(s.p[1]) < 1e-12 && Math.abs(s.r - P.bodyThickness / 2) < 1e-12, 'flush with both faces');
      front = Math.max(front, s.p[0] + s.r);
      rear = Math.min(rear, s.p[0] - s.r);
      outer = Math.max(outer, w + s.r);
      inner = Math.min(inner, w - s.r);
    }
    assert.ok(Math.abs(front - P.bodyLength / 2) < 1e-9 && Math.abs(rear + P.bodyLength / 2) < 1e-9, `${body} is ${((front - rear) / MM).toFixed(1)} mm long`);
    assert.ok(Math.abs(outer - P.bodyWidth / 2) < 1e-9 && Math.abs(inner + P.bodyWidth / 2) < 1e-9, `${body} is ${((outer - inner) / MM).toFixed(1)} mm wide`);
  }
});

test('bar: grip spheres on the bar axis, bar-end spheres flush with the closed grip ends of the 825 mm bar', () => {
  const S = PT.steer;
  const axis = [S.barEnd[0] - S.gripCentre[0], S.barEnd[1] - S.gripCentre[1], S.barEnd[2] - S.gripCentre[2]];
  const length = Math.hypot(...axis);
  const ends = pick('steer', 'bar end'), grips = pick('steer', 'grip');
  assert.equal(ends.length, 2);
  assert.equal(grips.length, 2);
  for (const s of ends) {
    const side = Math.sign(s.p[2]);
    const rel = [s.p[0] - S.barEnd[0], s.p[1] - S.barEnd[1], side * s.p[2] - S.barEnd[2]];
    const along = (rel[0] * axis[0] + rel[1] * axis[1] + rel[2] * axis[2]) / length;
    const off = Math.hypot(rel[0] - (along * axis[0]) / length, rel[1] - (along * axis[1]) / length, rel[2] - (along * axis[2]) / length);
    assert.ok(off < 1e-9, 'on the bar axis');
    assert.ok(Math.abs(along + s.r - GRIP.endBeyondBar) < 1e-9, 'flush with the end face of the grip');
    assert.ok(Math.abs(s.r - GRIP.endBandDia / 2) < 1e-12);
  }
  for (const s of grips) {
    assert.deepEqual([s.p[0], s.p[1], Math.abs(s.p[2])], S.gripCentre);
    assert.ok(Math.abs(s.r - GRIP.bodyDia / 2) < 1e-12);
  }
  const width = ends[0].p[2] - ends[1].p[2] + 2 * ends[0].r;
  assert.ok(width > 0.825 && width < 0.840, `overall width ${(width / MM).toFixed(1)} mm`);
});

test('stem: a sphere under the top cap on the steering axis and one on the bar clamp', () => {
  const S = PT.steer;
  const [stem] = pick('steer', 'stem'), [clamp] = pick('steer', 'bar clamp');
  assert.ok(stem && clamp);
  assert.ok(stem.p[0] === 0 && stem.p[2] === 0, 'on the steering axis');
  const top = stem.p[1] + stem.r;
  assert.ok(top > S.stemClamp[1] + 0.015 && top < S.stemClamp[1] + 0.025, `top cap ${((top - S.headTubeTop[1]) / MM).toFixed(1)} mm above the head tube`);
  assert.ok(Math.abs(stem.p[1] - S.stemClamp[1]) < stem.r, 'encloses the clamp centre');
  assert.deepEqual(clamp.p, S.barClamp);
  assert.ok(clamp.r >= TUBE.barClamp / 2 && clamp.r < TUBE.barClamp / 2 + 0.004);
  // upside down the bike stands on its grips, not on the stem
  assert.ok(top < S.gripCentre[1] && clamp.p[1] + clamp.r < S.gripCentre[1]);
});

test('saddle: nose, tail and wings span 260 x 140 mm in the tilted rail frame', () => {
  const D = PT.saddle;
  const a = D.levelAngle + D.railTilt, c = Math.cos(a), s = Math.sin(a);
  // back from body coordinates to (along the rails, above the rails) from the clamp
  const rail = (p) => [(p[0] - D.railClamp[0]) * c + (p[1] - D.railClamp[1]) * s, -(p[0] - D.railClamp[0]) * s + (p[1] - D.railClamp[1]) * c];
  const [nose] = pick('saddle', 'saddle nose'), [tail] = pick('saddle', 'saddle tail');
  const wings = pick('saddle', 'saddle wing');
  assert.ok(nose && tail && wings.length === 2);
  const tip = rail(nose.p)[0] + nose.r, end = rail(tail.p)[0] - tail.r;
  assert.ok(Math.abs(tip - D.clampToNose) < 1e-9, `nose tip ${(tip / MM).toFixed(1)} mm ahead of the clamp`);
  assert.ok(Math.abs(tip - end - D.saddleLength) < 1e-9, `length ${((tip - end) / MM).toFixed(1)} mm`);
  const width = Math.abs(wings[0].p[2] - wings[1].p[2]) + wings[0].r + wings[1].r;
  assert.ok(Math.abs(width - D.saddleWidth) < 1e-9, `width ${(width / MM).toFixed(1)} mm`);
  assert.ok(nose.p[2] === 0 && tail.p[2] === 0);
  for (const sp of [nose, tail, ...wings]) {
    const [x, y] = rail(sp.p);
    assert.ok(x - sp.r >= end - 1e-9 && x + sp.r <= tip + 1e-9, 'inside the length');
    // the padding rises from the nose to the tail around the stack height at the clamp
    assert.ok(y + sp.r > D.stack - 0.015 && y + sp.r < D.stack + 0.020, `${sp.label} top ${((y + sp.r) / MM).toFixed(1)} mm above the rails`);
    assert.ok(y - sp.r > 0, 'above the rails');
  }
  // widest behind the clamp, and the tail stands higher than the nose
  assert.ok(rail(wings[0].p)[0] < 0 && rail(tail.p)[1] + tail.r > rail(nose.p)[1] + nose.r);
});

test('swingarm: one sphere per trunnion housing, none across the gap where the shock head sits', () => {
  const A = PT.swingarm;
  const list = pick('swingarm', 'trunnion housing');
  assert.equal(list.length, 2);
  assert.equal(pick('swingarm', 'cross tube').length, 0);
  assert.ok(Math.sign(list[0].p[2]) === -Math.sign(list[1].p[2]));
  for (const s of list) {
    assert.deepEqual([s.p[0], s.p[1]], [A.shockEye[0], A.shockEye[1]]);
    assert.ok(Math.abs(s.r - TUBE.crossTube / 2) < 1e-12);
    assert.ok(Math.abs(Math.abs(s.p[2]) + s.r - A.crossTubeHalfLength) < 1e-9, 'flush with the outer face');
    assert.ok(Math.abs(s.p[2]) - s.r > A.trunnionHousingInnerZ - 0.002, 'clear of the shock head');
    assert.ok(Math.abs(s.p[2]) > A.trunnionHousingInnerZ && Math.abs(s.p[2]) < A.crossTubeHalfLength, 'centred inside its housing');
  }
});

test('wheels: sidewall rings and axle ends use the size of their own wheel', () => {
  for (const [body, w] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
    const rings = pick(body, 'tyre sidewall');
    assert.equal(rings.length, 24);
    for (const s of rings) {
      assert.ok(s.ring);
      assert.ok(Math.abs(Math.hypot(s.p[0], s.p[1]) - (w.tyreRadius - w.tyreSection / 2)) < 1e-12, 'on the centre circle of the tyre');
      assert.ok(Math.abs(Math.abs(s.p[2]) + s.r - w.tyreSection / 2) < 1e-12, 'flush with the sidewall');
      assert.ok(Math.hypot(s.p[0], s.p[1]) + s.r < w.tyreRadius && Math.hypot(s.p[0], s.p[1]) - s.r > w.rimOuterRadius - 0.01);
    }
  }
  const [front] = pick('forkLower', 'front axle'), [rear] = pick('swingarm', 'rear axle');
  assert.ok(Math.abs(front.p[2]) > WHEEL.front.hubWidth / 2 && Math.abs(rear.p[2]) > WHEEL.rear.hubWidth / 2);
  assert.deepEqual([rear.p[0], rear.p[1]], [PT.swingarm.rearAxle[0], PT.swingarm.rearAxle[1]]);
});

test('lying on its left side the bike rests on bar, pedal and saddle with every sphere on or above the ground', () => {
  const sim = makeSim('upright');
  sim.settle(1);
  sim.setMode('free');
  sim.applyImpulse('frame', [0, 0.6, 0], [0, 0, -6]);
  run(sim, 8);
  const t = sim.telemetry;
  const touching = new Set();
  for (let i = 0; i < t.contactCount; i++) touching.add(t.contacts[i].body);
  assert.ok(touching.has('steer') && touching.has('pedalL') && touching.has('saddle'), `rests on ${[...touching].join(', ')}`);
  for (const s of sim.debug.spheres) {
    const p = sim.pointWorld(s.body, s.p);
    assert.ok(p[1] - s.r > -0.003, `${s.body} ${s.label} is ${((s.r - p[1]) / MM).toFixed(1)} mm into the ground`);
  }
  assert.equal(sim.faults, 0);
});

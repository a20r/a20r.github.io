// The rider's figure: one skinned mesh in two materials per tier within the triangle budgets, skin that follows its bones, the hands
// closed round the grip and the cleats on the soles, the head hidden without another draw call, posing without allocation, and a
// dispose that lets everything go.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { PerformanceObserver, constants } from 'node:perf_hooks';

// the figure imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const { Group, Matrix4, SkinnedMesh, Vector3, Quaternion } = await import('three');
const { createSkeleton, pointsFor, restWorld } = await import('../src/trail/rider/skeleton.js');
const { createSolver, createTargets, createPose } = await import('../src/trail/rider/solver.js');
const { buildShape } = await import('../src/trail/rider/shape.js');
const { createFigure, figureSteps, SHADOW_LAYER } = await import('../src/trail/rider/figure.js');

const BUDGET = { desktop: 12000, phone: 12000, low: 6000 }; // RIDER2.md 4
const GRIP_R = 0.0164; // the grip's rubber
const skeleton = createSkeleton();
const P = pointsFor(skeleton.dims);
const figures = {};
for (const tier of ['desktop', 'phone', 'low']) figures[tier] = createFigure({ skeleton, tier });

// the skinned position of vertex i in the group's space
const v3 = new Vector3();
function skinned(fig, i, out = new Vector3()) {
  fig.group.updateMatrixWorld(true);
  fig.mesh.getVertexPosition(i, out);
  return out;
}
// a vertex's strongest bone
const strongest = (fig, i) => {
  const si = fig.mesh.geometry.attributes.skinIndex.array;
  const sw = fig.mesh.geometry.attributes.skinWeight.array;
  let m = 0;
  for (let k = 1; k < 4; k++) if (sw[i * 4 + k] > sw[i * 4 + m]) m = k;
  return skeleton.bones[si[i * 4 + m]].name;
};
// a pose with the bones at the bind pose of the shape
function bindOut(tier) {
  const out = createPose(skeleton);
  out.q.set(buildShape({ skeleton, tier }).bind);
  out.p.set(skeleton.rest.pelvis.offset);
  return out;
}
// a point given in a bone's space, in the group's space, from the three.js bones
function boneToGroup(fig, bone, p) {
  fig.group.updateMatrixWorld(true);
  return new Vector3(...p).applyMatrix4(fig.bones[skeleton.index[bone]].matrixWorld);
}

test('one skinned mesh, two materials, triangles within each tier budget; on desktop a small proxy casts the shadow', () => {
  for (const [tier, fig] of Object.entries(figures)) {
    // drawn by the view cameras (layer 0): the one mesh; the shadow proxy is on its own layer
    let meshes = 0;
    fig.group.traverse((o) => { if (o.isMesh && o.layers.isEnabled(0)) meshes++; });
    assert.equal(meshes, 1, `${tier}: meshes`);
    assert.equal(fig.mesh.castShadow, false, 'the full mesh never goes into the shadow pass');
    if (tier === 'desktop') {
      const proxy = fig.shadowMesh;
      assert.ok(proxy instanceof SkinnedMesh && proxy.parent === fig.group);
      assert.ok(proxy.castShadow && !proxy.layers.isEnabled(0) && proxy.layers.isEnabled(SHADOW_LAYER));
      assert.equal(proxy.skeleton, fig.mesh.skeleton, 'one skeleton for both');
      const st = proxy.geometry.index.count / 3;
      assert.equal(fig.counts.shadowTriangles, st);
      assert.ok(st <= 3000, `shadow proxy: ${st} triangles`);
    } else assert.equal(fig.shadowMesh, null, `${tier}: no shadow proxy by default`);
    assert.ok(fig.mesh instanceof SkinnedMesh);
    assert.ok(fig.group instanceof Group);
    assert.equal(fig.materials.length, 2);
    assert.equal(fig.counts.materials, 2);
    for (const m of fig.materials) {
      assert.ok(m.isMeshStandardMaterial, 'lit, so the scenery hooks take it');
      assert.equal(m.vertexColors, true);
    }
    const g = fig.mesh.geometry;
    assert.equal(g.groups.length, 2);
    assert.equal(g.groups[0].start, 0);
    assert.equal(g.groups[0].count + g.groups[1].count, g.index.count);
    assert.equal(g.groups[1].start, g.groups[0].count);
    const tris = g.index.count / 3;
    assert.equal(fig.counts.triangles, tris);
    assert.ok(tris <= BUDGET[tier], `${tier}: ${tris} triangles`);
    assert.ok(tris >= BUDGET[tier] * 0.4, `${tier}: ${tris} triangles is too few to read as a person`);
    assert.equal(fig.bones.length, skeleton.count);
    fig.bones.forEach((b, i) => assert.equal(b.name, skeleton.bones[i].name));
  }
  assert.ok(figures.desktop.counts.triangles > figures.phone.counts.triangles);
  assert.ok(figures.phone.counts.triangles > figures.low.counts.triangles);
});

test('attributes are whole: weights sum to one, indices in range, normals of unit length, colours in range', () => {
  for (const [tier, fig] of Object.entries(figures)) {
    const a = fig.mesh.geometry.attributes;
    const n = a.position.count;
    for (const name of ['position', 'normal', 'color', 'skinWeight']) for (const v of a[name].array) assert.ok(Number.isFinite(v), `${tier} ${name}`);
    for (let i = 0; i < n; i++) {
      const w = a.skinWeight.array;
      const s = w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3];
      assert.ok(Math.abs(s - 1) < 1e-4, `${tier} weights of ${i} sum to ${s}`);
      for (let k = 0; k < 4; k++) assert.ok(a.skinIndex.array[i * 4 + k] < skeleton.count);
      const l = Math.hypot(a.normal.array[i * 3], a.normal.array[i * 3 + 1], a.normal.array[i * 3 + 2]);
      assert.ok(Math.abs(l - 1) < 1e-3, `${tier} normal ${i} length ${l}`);
      for (let k = 0; k < 3; k++) assert.ok(a.color.array[i * 3 + k] >= 0 && a.color.array[i * 3 + k] <= 1);
    }
    for (const v of fig.mesh.geometry.index.array) assert.ok(v < n);
  }
});

test('the skin follows its bones: the bind pose gives the mesh as built, and a turned forearm carries the glove rigidly', () => {
  const fig = figures.phone;
  fig.setPose(bindOut('phone'));
  const pos = fig.mesh.geometry.attributes.position;
  let worst = 0;
  for (let i = 0; i < pos.count; i += 7) {
    skinned(fig, i, v3);
    worst = Math.max(worst, Math.hypot(v3.x - pos.getX(i), v3.y - pos.getY(i), v3.z - pos.getZ(i)));
  }
  assert.ok(worst < 1e-5, `bind pose moves the skin by ${worst} m`);
  // the glove's vertices, held in the right hand's space, stay put when the elbow turns
  const glove = [];
  for (let i = 0; i < pos.count; i++) if (['handR', 'fingersR', 'indexR', 'thumbR'].includes(strongest(fig, i))) glove.push(i);
  assert.ok(glove.length > 100);
  const inHand = (i) => {
    skinned(fig, i, v3);
    const inv = new Matrix4().copy(fig.bones[skeleton.index.handR].matrixWorld).invert();
    return v3.clone().applyMatrix4(inv);
  };
  const before = glove.map(inHand);
  const out = bindOut('phone');
  const e = skeleton.index.forearmR * 4;
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.6).multiply(new Quaternion().fromArray(out.q, e));
  turn.toArray(out.q, e);
  fig.setPose(out);
  let moved = 0;
  let rigid = 0;
  glove.forEach((i, k) => {
    const after = inHand(i);
    const d = after.distanceTo(before[k]);
    if (strongest(fig, i) !== 'handR') return;
    rigid++;
    moved = Math.max(moved, d);
  });
  assert.ok(rigid > 20);
  // the cuff of the glove blends into the forearm; the palm and fingers are held by the hand
  const palmMoved = glove.filter((i) => {
    const p = inHand(i);
    return p.x > 0.02;
  }).map((i, k) => i);
  assert.ok(palmMoved.length > 50);
  let palmWorst = 0;
  for (const i of palmMoved) palmWorst = Math.max(palmWorst, inHand(i).distanceTo(before[glove.indexOf(i)]));
  assert.ok(palmWorst < 1e-4, `the palm moved ${palmWorst} m in the hand's space`);
  fig.setPose(bindOut('phone'));
});

test('the three.js bones put every joint where the solver says', () => {
  const solver = createSolver(skeleton);
  const t = createTargets();
  const out = createPose(skeleton);
  // a seated rider over the bottom bracket at the origin of sim space
  t.pelvis.p.set([-0.17, 0.74, 0]);
  new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.24).toArray(t.pelvis.q);
  new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.75).toArray(t.chest.q);
  t.look.set([8, 0.6, 0]);
  t.hands[0].p.set([0.37, 0.69, -0.35]);
  t.hands[1].p.set([0.37, 0.69, 0.35]);
  t.feet[0].p.set([0.12, 0.03, -0.14]);
  t.feet[1].p.set([-0.12, 0.0, 0.14]);
  solver.solve(t, out);
  const fig = figures.low;
  const world = new Matrix4().makeTranslation(3, 1, -2);
  fig.setPose(out, world);
  fig.group.updateMatrixWorld(true);
  let worst = 0;
  for (let i = 0; i < skeleton.count; i++) {
    const w = new Vector3().setFromMatrixPosition(fig.bones[i].matrixWorld);
    worst = Math.max(worst, Math.hypot(w.x - 3 - out.wp[i * 3], w.y - 1 - out.wp[i * 3 + 1], w.z + 2 - out.wp[i * 3 + 2]));
  }
  assert.ok(worst < 1e-6, `bones are ${worst} m from the solver's joints`);
  // a rooted pose takes its own matrix
  out.rooted = 1;
  new Matrix4().makeTranslation(0, 5, 0).toArray(out.root);
  fig.setPose(out, world);
  fig.group.updateMatrixWorld(true);
  const pel = new Vector3().setFromMatrixPosition(fig.bones[skeleton.index.pelvis].matrixWorld);
  assert.ok(Math.abs(pel.y - 5 - out.p[1]) < 1e-9);
  out.rooted = 0;
  fig.group.matrix.identity();
  fig.setPose(bindOut('low'));
});

test('the hands close round the 33 mm grip and the index finger is free', () => {
  for (const tier of ['desktop', 'low']) {
    const fig = figures[tier];
    fig.setPose(bindOut(tier));
    fig.group.updateMatrixWorld(true);
    const inv = new Matrix4().copy(fig.bones[skeleton.index.handR].matrixWorld).invert();
    const g = P.gripR.p;
    const pos = fig.mesh.geometry.attributes.position;
    let inside = 0;
    let least = Infinity;
    const local = [];
    for (let i = 0; i < pos.count; i++) {
      const b = strongest(fig, i);
      if (!['handR', 'fingersR', 'thumbR'].includes(b)) {
        local.push(null);
        continue;
      }
      const p = skinned(fig, i, new Vector3()).applyMatrix4(inv);
      local.push(p);
      if (Math.abs(p.z - g[2]) > 0.045) continue;
      const r = Math.hypot(p.x - g[0], p.y - g[1]);
      least = Math.min(least, r);
      if (r < GRIP_R - 0.002) inside++;
    }
    assert.equal(inside, 0, `${tier}: glove vertices inside the grip`);
    assert.ok(least < GRIP_R + 0.004, `${tier}: the palm stands ${((least - GRIP_R) * 1000).toFixed(1)} mm off the grip`);
    // rays out from the grip's axis, every 10 degrees round it, in planes across the hand: a ray that meets the glove within 3 cm of
    // the rubber is covered
    const index = fig.mesh.geometry.index.array;
    const tris = [];
    for (let t = 0; t < index.length; t += 3) {
      const abc = [local[index[t]], local[index[t + 1]], local[index[t + 2]]];
      if (abc.every((p) => p)) tris.push(abc);
    }
    let covered = 0;
    for (let k = 0; k < 36; k++) {
      const th = (k * Math.PI) / 18;
      const dir = new Vector3(Math.cos(th), Math.sin(th), 0);
      let hit = false;
      for (const z of [0.0, 0.01, 0.02, 0.03]) {
        const o = new Vector3(g[0], g[1], z);
        for (const [a, b, c] of tris) {
          const e1 = b.clone().sub(a);
          const e2 = c.clone().sub(a);
          const pv = dir.clone().cross(e2);
          const det = e1.dot(pv);
          if (Math.abs(det) < 1e-14) continue;
          const tv = o.clone().sub(a);
          const u = tv.dot(pv) / det;
          if (u < 0 || u > 1) continue;
          const qv = tv.cross(e1);
          const v = dir.dot(qv) / det;
          if (v < 0 || u + v > 1) continue;
          if (e2.dot(qv) / det < GRIP_R + 0.03) hit = true;
          if (hit) break;
        }
        if (hit) break;
      }
      if (hit) covered++;
    }
    assert.ok(covered >= 34, `${tier}: the hand wraps ${covered * 10} degrees of the grip`);
    // the index finger's tip is in front of the grip, off the bar, where the lever blade is
    let tip = null;
    for (let i = 0; i < pos.count; i++) {
      if (strongest(fig, i) !== 'indexR') continue;
      const p = skinned(fig, i, new Vector3()).applyMatrix4(inv);
      if (!tip || p.x - p.y > tip.x - tip.y) tip = p;
    }
    assert.ok(tip.x - g[0] > GRIP_R + 0.005, `${tier}: the index reaches ${((tip.x - g[0]) * 1000).toFixed(1)} mm in front of the grip axis`);
  }
});

test('the cleats are on the soles', () => {
  for (const tier of ['desktop', 'low']) {
    const fig = figures[tier];
    fig.setPose(bindOut(tier));
    fig.group.updateMatrixWorld(true);
    const pos = fig.mesh.geometry.attributes.position;
    const index = fig.mesh.geometry.index.array;
    for (const side of ['L', 'R']) {
      const inv = new Matrix4().copy(fig.bones[skeleton.index['foot' + side]].matrixWorld).invert();
      const c = P['cleat' + side].p;
      const local = [];
      for (let i = 0; i < pos.count; i++) local.push(strongest(fig, i) === 'foot' + side ? skinned(fig, i, new Vector3()).applyMatrix4(inv) : null);
      // the lowest crossing of the vertical line through the cleat point with the shoe's triangles
      let low = Infinity;
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, e] = [local[index[t]], local[index[t + 1]], local[index[t + 2]]];
        if (!a || !b || !e) continue;
        const det = (b.x - a.x) * (e.z - a.z) - (e.x - a.x) * (b.z - a.z);
        if (Math.abs(det) < 1e-12) continue;
        const u = ((c[0] - a.x) * (e.z - a.z) - (e.x - a.x) * (c[2] - a.z)) / det;
        const w = ((b.x - a.x) * (c[2] - a.z) - (c[0] - a.x) * (b.z - a.z)) / det;
        if (u < 0 || w < 0 || u + w > 1) continue;
        low = Math.min(low, a.y + u * (b.y - a.y) + w * (e.y - a.y));
      }
      assert.ok(Math.abs(low - c[1]) < 0.002, `${tier} ${side}: the sole under the cleat is ${((low - c[1]) * 1000).toFixed(1)} mm from the cleat point`);
    }
  }
});

test('showHead(false) folds the head, helmet and glasses away in the same draw calls', () => {
  const fig = figures.low;
  fig.setPose(bindOut('low'));
  const pos = fig.mesh.geometry.attributes.position;
  const head = [];
  for (let i = 0; i < pos.count; i++) if (strongest(fig, i) === 'head') head.push(i);
  assert.ok(head.length > 50);
  const crown = boneToGroup(fig, 'head', P.crown.p);
  const box = () => {
    let span = 0;
    const a = skinned(fig, head[0], new Vector3());
    for (const i of head) span = Math.max(span, skinned(fig, i, v3).distanceTo(a));
    return span;
  };
  assert.ok(box() > 0.15);
  fig.showHead(false);
  assert.equal(fig.headShown, false);
  // what the head still weighs on folds to within a few centimetres of the neck's top; nothing stands where the crown was
  let highest = -Infinity;
  for (const i of head) highest = Math.max(highest, skinned(fig, i, v3).y);
  assert.ok(highest < crown.y - 0.12, 'the helmet is gone from the eye view');
  let meshes = 0;
  fig.group.traverse((o) => { if (o.isMesh) meshes++; });
  assert.equal(meshes, 1);
  assert.equal(fig.mesh.geometry.groups.length, 2);
  fig.showHead(true);
  assert.ok(box() > 0.15);
});

test('posing allocates nothing and is quick', (ctx) => {
  const fig = figures.desktop;
  const solver = createSolver(skeleton);
  const t = createTargets();
  const out = createPose(skeleton);
  t.pelvis.p.set([-0.17, 0.74, 0]);
  t.hands[0].p.set([0.37, 0.69, -0.35]);
  t.hands[1].p.set([0.37, 0.69, 0.35]);
  t.feet[0].p.set([0.12, 0.03, -0.14]);
  t.feet[1].p.set([-0.12, 0.0, 0.14]);
  solver.solve(t, out);
  const world = new Matrix4();
  const N = 100000;
  for (let i = 0; i < 2000; i++) {
    fig.setPose(out, world);
    fig.group.updateMatrixWorld();
  }
  // only the collections that start while the loop runs count: the test runner's own work may collect around it
  const minor = [];
  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if ((e.detail ? e.detail.kind : e.kind) === constants.NODE_PERFORMANCE_GC_MINOR) minor.push(e.startTime);
  });
  obs.observe({ entryTypes: ['gc'] });
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    out.p[1] = 0.74 + (i % 7) * 1e-4;
    fig.setPose(out, world);
  }
  const t1 = performance.now();
  const us = ((t1 - t0) * 1000) / N;
  return new Promise((resolve) => setTimeout(() => {
    obs.disconnect();
    const young = minor.filter((t) => t >= t0 && t <= t1).length;
    ctx.diagnostic(`setPose: ${us.toFixed(2)} us, ${young} young collections in ${N} poses`);
    assert.equal(young, 0, `${young} young collections over ${N} poses`);
    assert.ok(us < 20, `setPose takes ${us.toFixed(2)} us`);
    resolve();
  }, 50));
});

test('built in steps: yields often, returns the same figure, and a second build of a tier reuses the first', () => {
  const dims = JSON.parse(JSON.stringify(skeleton.dims));
  const sk = createSkeleton(dims);
  const it = figureSteps({ skeleton: sk, tier: 'low' });
  let steps = 0;
  let r;
  const t0 = performance.now();
  do {
    r = it.next();
    steps++;
  } while (!r.done);
  const ms = performance.now() - t0;
  const fig = r.value;
  assert.ok(steps >= Math.floor(ms / 8), `${steps} steps in ${ms.toFixed(0)} ms`);
  assert.equal(fig.counts.triangles, figures.low.counts.triangles);
  const again = figureSteps({ skeleton: sk, tier: 'low' });
  let n = 0;
  let a;
  do {
    a = again.next();
    n++;
  } while (!a.done);
  assert.ok(n <= 2, 'the second build takes the arrays already made');
  assert.equal(a.value.mesh.geometry.attributes.position.array, fig.mesh.geometry.attributes.position.array);
  fig.dispose();
  a.value.dispose();
  // the shadow follows the tier unless asked: on desktop the proxy casts it
  assert.equal(figures.desktop.shadowMesh.castShadow, true);
  assert.equal(figures.phone.shadowMesh, null);
  assert.equal(figures.low.shadowMesh, null);
});

test('dispose lets the geometry, materials and bone texture go and leaves the scene', () => {
  const fig = createFigure({ skeleton, tier: 'low', shadow: true });
  const parent = new Group();
  parent.add(fig.group);
  const gone = [];
  fig.mesh.geometry.addEventListener('dispose', () => gone.push('geometry'));
  fig.shadowMesh.geometry.addEventListener('dispose', () => gone.push('shadow geometry'));
  fig.shadowMesh.customDepthMaterial.addEventListener('dispose', () => gone.push('riderDepth'));
  for (const m of fig.materials) m.addEventListener('dispose', () => gone.push(m.name));
  fig.skeleton.computeBoneTexture();
  let textureGone = false;
  fig.skeleton.boneTexture.addEventListener('dispose', () => { textureGone = true; });
  fig.dispose();
  assert.deepEqual(gone.sort(), ['geometry', 'riderDepth', 'riderHard', 'riderSoft', 'shadow geometry']);
  assert.ok(textureGone);
  assert.equal(parent.children.length, 0);
  assert.ok(restWorld(skeleton).head[1] > 1.5);
});

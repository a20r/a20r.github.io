// Fiona's coat of hair cards: the same for a seed, inside the budget on every tier, every hair rooted on her skin and carried by her bones,
// finite through every pose and any air, an update that allocates nothing, springs that trail, swing through and settle, and a dispose that lets go.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';

// the coat imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const { CustomBlending, Matrix4, OneFactor, ShaderLib, SkinnedMesh, ZeroFactor } = await import('three');
const { LIMITS, POSES, createSkeleton, createPose, setPose } = await import('../src/trail/dog/skeleton.js');
const { PART, ZONES, hairAt } = await import('../src/trail/dog/shape.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { FUR, REGIONS, bendPoint, createFur, furSteps, strandSteps } = await import('../src/trail/dog/fur.js');

const BUDGET = { desktop: 5000, phone: 5000, low: 1000 }; // FIONA2.md 6
const SLICE_MS = 8; // the trail's pacer; the coat aims at a quarter of it
const TIERS = ['desktop', 'phone', 'low'];
const skeleton = createSkeleton();
const figures = {};
const furs = {};
for (const tier of TIERS) {
  figures[tier] = createFigure({ skeleton, tier });
  furs[tier] = createFur({ figure: figures[tier], tier, seed: 1 });
}
const IDENT = new Matrix4().elements;
const HEAD_HAIR_OFF = 0.008; // m: how far a vertex of a card of her head may stand outside her skin at rest
const WHISKER_OFF = 0.028; // m: the same for a whisker
const attr = (fur, name) => fur.mesh.geometry.attributes[name].array;
const uniforms = (fur) => fur.material.userData.fur;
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

test('one mesh, one material, one pattern, inside the budget on every tier', (ctx) => {
  for (const tier of TIERS) {
    const fur = furs[tier];
    const g = fur.mesh.geometry;
    assert.ok(fur.mesh instanceof SkinnedMesh);
    assert.equal(fur.mesh.name, 'dogFur');
    assert.equal(fur.materials.length, 1);
    assert.equal(fur.materials[0], fur.material);
    assert.equal(fur.mesh.material, fur.material);
    assert.equal(fur.counts.drawCalls, 1);
    assert.equal(fur.counts.programs, 1);
    assert.equal(g.groups.length, 0, 'one draw call');
    assert.equal(fur.counts.triangles, g.index.count / 3);
    assert.equal(fur.counts.vertices, g.attributes.position.count);
    assert.ok(fur.counts.triangles <= BUDGET[tier], `${tier}: ${fur.counts.triangles} triangles`);
    assert.ok(fur.counts.triangles >= BUDGET[tier] * 0.8, `${tier}: ${fur.counts.triangles} triangles is a thin coat`);
    assert.ok(g.attributes.position.count <= 65535, 'the index is 16 bit');
    assert.ok(g.index.array.every((i) => i < g.attributes.position.count));
    assert.deepEqual([fur.texture.image.width, fur.texture.image.height], [512, 512]);
    assert.equal(fur.texture.image.data.length, 512 * 512 * 4);
    // every card knows its root's place in the figure's texture layout, its shade and its frost; the checks are in trail-dog-atlas.test.mjs
    assert.equal(g.attributes.furCoat.itemSize, 4);
    assert.equal(g.attributes.furCoat.count, g.attributes.position.count);
    assert.equal(fur.roots.tri.length, fur.counts.cards);
    assert.equal(fur.roots.uv.length, fur.counts.cards * 2);
    // the figure's own rig: nothing of it is made twice
    assert.equal(fur.mesh.skeleton, figures[tier].skeleton);
    assert.equal(fur.mesh.parent, figures[tier].group);
    assert.equal(fur.mesh.castShadow, false);
    assert.equal(fur.material.transparent, false, 'drawn with the solid things: no sorting');
    assert.ok(fur.material.alphaTest > 0);
    ctx.diagnostic(`${tier}: ${fur.counts.cards} cards, ${fur.counts.triangles} triangles, ${fur.counts.vertices} vertices, ${JSON.stringify(fur.counts.zones)}`);
  }
  // the long hair that makes her outline is on every tier
  for (const zone of ['ear', 'bib', 'ruff', 'plume', 'foreFeather', 'breeches']) assert.ok(furs.low.counts.zones[zone] >= 12, `low keeps ${zone}`);
  assert.ok(furs.desktop.counts.zones.ear >= 120);
  assert.ok(furs.desktop.counts.zones.whisker >= 8);
  assert.deepEqual(furs.phone.counts.zones, furs.desktop.counts.zones);
});

test('the same coat for a seed, another for another', () => {
  const again = createFur({ figure: createFigure({ skeleton, tier: 'low' }), tier: 'low', seed: 1 });
  for (const name of Object.keys(furs.low.mesh.geometry.attributes)) assert.deepEqual(attr(again, name), attr(furs.low, name), name);
  assert.deepEqual(again.mesh.geometry.index.array, furs.low.mesh.geometry.index.array);
  assert.deepEqual(again.texture.image.data, furs.low.texture.image.data);
  const other = createFur({ figure: createFigure({ skeleton, tier: 'low' }), tier: 'low', seed: 2 });
  assert.equal(other.counts.triangles, furs.low.counts.triangles);
  assert.notDeepEqual(attr(other, 'furRoot'), attr(furs.low, 'furRoot'));
  again.dispose();
  other.dispose();
});

test('the strand pattern: built from the seed alone, every tile has strands with a root at its top', () => {
  const run = (seed) => {
    const it = strandSteps(seed);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  };
  const a = run(1);
  assert.deepEqual(run(1), a);
  assert.notDeepEqual(run(2), a);
  assert.deepEqual(furs.desktop.texture.image.data, a);
  // every column of tiles: covered near the root, thinner toward the bottom of the pattern's long tiles
  for (let col = 0; col < 8; col++) {
    let top = 0;
    let all = 0;
    for (let y = 0; y < 512; y++) for (let x = col * 64; x < col * 64 + 64; x++) {
      const cover = a[(y * 512 + x) * 4];
      all += cover;
      if (y % 64 < 6) top += cover;
    }
    assert.ok(all > 0, `column ${col} has strands`);
    assert.ok(top > 0, `column ${col} has roots`);
  }
  // the edges of a tile are clear: a card never shows its neighbour
  for (let y = 0; y < 512; y++) for (let col = 0; col < 8; col++) assert.equal(a[(y * 512 + col * 64) * 4], 0, `left edge of column ${col} at row ${y}`);
});

test('every hair is rooted on her coat and carried by the bones under it', () => {
  for (const tier of ['desktop', 'low']) {
    const fur = furs[tier];
    const fig = figures[tier];
    const P = fig.mesh.geometry.attributes.position.array;
    const I = fig.mesh.geometry.index.array;
    const LOOK = fig.mesh.geometry.attributes.dogLook.array;
    const SI = fig.mesh.geometry.attributes.skinIndex.array;
    const root = attr(fur, 'furRoot');
    const pos = attr(fur, 'position');
    const card = attr(fur, 'furCard');
    const bend = attr(fur, 'furBend');
    const si = attr(fur, 'skinIndex');
    const sw = attr(fur, 'skinWeight');
    const n = pos.length / 3;
    const H = new Float64Array(4);
    let worst = 0;
    let checked = 0;
    for (let v = 0; v < n; v++) {
      // weights of a whole, on bones of the rig
      const sum = sw[v * 4] + sw[v * 4 + 1] + sw[v * 4 + 2] + sw[v * 4 + 3];
      assert.ok(Math.abs(sum - 1) < 1e-5, `vertex ${v} weighs ${sum}`);
      for (let k = 0; k < 4; k++) assert.ok(si[v * 4 + k] < skeleton.count);
      assert.ok(card[v * 4] >= 0 && card[v * 4] <= 1);
      assert.ok(card[v * 4 + 2] >= 0 && card[v * 4 + 2] < REGIONS.length && Number.isInteger(card[v * 4 + 2]));
      // a hair is as long as it says, and starts at its root
      const reach = Math.hypot(pos[v * 3] - root[v * 3], pos[v * 3 + 1] - root[v * 3 + 1], pos[v * 3 + 2] - root[v * 3 + 2]);
      // a hair starts a millimetre off the skin, so that its root never fights the skin for the pixel
      if (card[v * 4] === 0) assert.ok(reach < 0.0011, `vertex ${v} starts ${reach} m off its root`);
      assert.ok(reach <= bend[v * 3 + 1] * 1.001 + 0.0011, `vertex ${v} reaches ${reach} of ${bend[v * 3 + 1]}`);
      // the shortest hair is the fuzz of her muzzle, 3 to 5 mm
      assert.ok(bend[v * 3 + 1] > 0.003 && bend[v * 3 + 1] < 0.13, `a hair of ${bend[v * 3 + 1]} m`);
      if (card[v * 4] !== 0 || card[v * 4 + 1] > 0) continue;
      // the root lies on a triangle of her skin, on coat, and shares a bone with it
      const x = root[v * 3];
      const y = root[v * 3 + 1];
      const z = root[v * 3 + 2];
      let best = Infinity;
      let tri = -1;
      for (let t = 0; t < I.length; t += 3) {
        const d = toTriangle(x, y, z, P, I[t], I[t + 1], I[t + 2]);
        if (d < best) {
          best = d;
          tri = t;
        }
      }
      worst = Math.max(worst, best);
      const part = LOOK[I[tri] * 4];
      assert.ok(part === PART.fur || part === PART.ear, `root ${v} on part ${part}`);
      hairAt(fig.source.coat, x, y, z, part, H);
      assert.ok(H[0] > 0, `root ${v} on bare skin (${ZONES[H[3]]})`);
      const bones = new Set();
      for (let c = 0; c < 3; c++) for (let k = 0; k < 4; k++) bones.add(SI[I[tri + c] * 4 + k]);
      assert.ok(bones.has(si[v * 4]), `root ${v} rides a bone its skin does not`);
      checked++;
    }
    assert.ok(worst < 2e-5, `${tier}: a root ${worst} m off the skin`);
    assert.equal(checked, fur.counts.cards);
  }
});

// the distance from a point to a triangle of a position array
function toTriangle(px, py, pz, P, a, b, c) {
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
  const abx = P[b * 3] - ax, aby = P[b * 3 + 1] - ay, abz = P[b * 3 + 2] - az;
  const acx = P[c * 3] - ax, acy = P[c * 3 + 1] - ay, acz = P[c * 3 + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  const d00 = abx * abx + aby * aby + abz * abz;
  const d01 = abx * acx + aby * acy + abz * acz;
  const d11 = acx * acx + acy * acy + acz * acz;
  const den = d00 * d11 - d01 * d01 || 1e-30;
  let u = (d11 * d1 - d01 * d2) / den;
  let w = (d00 * d2 - d01 * d1) / den;
  if (u < 0 || w < 0 || u + w > 1) {
    // outside: the nearest of the three edges
    let best = Infinity;
    for (const [ox, oy, oz, ex, ey, ez] of [[ax, ay, az, abx, aby, abz], [ax, ay, az, acx, acy, acz], [ax + abx, ay + aby, az + abz, acx - abx, acy - aby, acz - abz]]) {
      const t = Math.min(1, Math.max(0, ((px - ox) * ex + (py - oy) * ey + (pz - oz) * ez) / (ex * ex + ey * ey + ez * ez || 1e-30)));
      best = Math.min(best, Math.hypot(px - ox - ex * t, py - oy - ey * t, pz - oz - ez * t));
    }
    return best;
  }
  return Math.hypot(apx - abx * u - acx * w, apy - aby * u - acy * w, apz - abz * u - acz * w);
}

// a pose with every joint turned at random up to its limit: more than the gait ever asks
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

test('the hair of her head lies on her head: no card of the face, the crown or the muzzle stands far off the skin', (ctx) => {
  // a card that stands off the skull reads as a flat blade beside the lips or a comb over the brow; the ears' hair hangs and is not held to this
  for (const tier of ['desktop', 'low']) {
    const fur = furs[tier];
    const fig = figures[tier];
    const P = fig.mesh.geometry.attributes.position.array;
    const I = fig.mesh.geometry.index.array;
    const pos = attr(fur, 'position');
    const card = attr(fur, 'furCard');
    const n = pos.length / 3;
    // her head's triangles alone: the ones near the hair
    const near = [];
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < n; v++) {
      if (card[v * 4 + 2] !== region('head')) continue;
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], pos[v * 3 + k]);
        hi[k] = Math.max(hi[k], pos[v * 3 + k]);
      }
    }
    for (let t = 0; t < I.length; t += 3) {
      let inside = false;
      for (let c = 0; c < 3 && !inside; c++) {
        const i = I[t + c];
        inside = [0, 1, 2].every((k) => P[i * 3 + k] > lo[k] - 0.02 && P[i * 3 + k] < hi[k] + 0.02);
      }
      if (inside) near.push(t);
    }
    let worst = 0;
    let whisker = 0;
    let count = 0;
    let where = '';
    const root = attr(fur, 'furRoot');
    for (let v = 0; v < n; v++) {
      if (card[v * 4 + 2] !== region('head')) continue;
      let best = Infinity;
      let at = -1;
      for (const t of near) {
        const d = toTriangle(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], P, I[t], I[t + 1], I[t + 2]);
        if (d < best) {
          best = d;
          at = t;
        }
      }
      // under the skin it is not seen: only what stands outside counts
      const a = I[at] * 3, b = I[at + 1] * 3, c = I[at + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
      const out = (uy * wz - uz * wy) * (pos[v * 3] - P[a]) + (uz * wx - ux * wz) * (pos[v * 3 + 1] - P[a + 1]) + (ux * wy - uy * wx) * (pos[v * 3 + 2] - P[a + 2]);
      if (out < 0) best = 0;
      // a whisker is a hair's width and stands out by design
      if (Math.abs(card[v * 4 + 1]) < 0.001) whisker = Math.max(whisker, best);
      else {
        if (best > worst) where = [root[v * 3], root[v * 3 + 1], root[v * 3 + 2]].map((q) => (q * 1000).toFixed(0)).join(', ');
        if (process.env.DOG_CARDS && best > 0.007 && card[v * 4] === 1) console.log('far', (best * 1000).toFixed(1), [root[v * 3], root[v * 3 + 1], root[v * 3 + 2]].map((q) => (q * 1000).toFixed(0)).join(' '));
        worst = Math.max(worst, best);
        count++;
      }
    }
    assert.ok(count > 100, `${tier}: ${count} vertices of head hair`);
    assert.ok(worst < HEAD_HAIR_OFF, `${tier}: a card of her head stands ${(worst * 1000).toFixed(1)} mm off the skin, rooted at ${where} mm`);
    assert.ok(whisker < WHISKER_OFF, `${tier}: a whisker stands ${(whisker * 1000).toFixed(1)} mm off the skin`);
    ctx.diagnostic(`${tier}: head hair at most ${(worst * 1000).toFixed(1)} mm off the skin, whiskers ${(whisker * 1000).toFixed(1)} mm`);
  }
});

test('finite through every pose, any air and any step of time, and never longer than it grew', () => {
  const fur = furs.desktop;
  const fig = figures.desktop;
  const u = uniforms(fur);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pose = createPose(skeleton);
  const world = new Float64Array(16);
  const pos = attr(fur, 'position');
  const root = attr(fur, 'furRoot');
  const tan = attr(fur, 'furTan');
  const nor = attr(fur, 'normal');
  const card = attr(fur, 'furCard');
  const bend = attr(fur, 'furBend');
  const n = pos.length / 3;
  const out = new Float64Array(6);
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
    // the bend as the shader makes it, with the skin left where it grew: the hair keeps its length and stays out of its skin
    for (let v = 0; v < n; v += 7) {
      const grown = [pos[v * 3] - root[v * 3], pos[v * 3 + 1] - root[v * 3 + 1], pos[v * 3 + 2] - root[v * 3 + 2]];
      const axis = [tan[v * 3], tan[v * 3 + 1], tan[v * 3 + 2]];
      const normal = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
      const r = card[v * 4 + 2];
      bendPoint(out, grown, grown, axis, axis, normal, card[v * 4], bend[v * 3], bend[v * 3 + 1], card[v * 4 + 3], u.uFurLag.value.subarray(r * 4, r * 4 + 4), u.uFurAir.value, u.uFurClock.value,
        root[v * 3] * u.uFurAir.value[0] + root[v * 3 + 1] * u.uFurAir.value[1] + root[v * 3 + 2] * u.uFurAir.value[2]);
      assert.ok(finite(out), `${label}: vertex ${v}`);
      const was = Math.hypot(grown[0], grown[1], grown[2]);
      const is = Math.hypot(out[0], out[1], out[2]);
      if (was > 1e-5) assert.ok(Math.abs(is - was) < 1e-6 + was * 1e-6, `${label}: vertex ${v} went from ${was} to ${is} m`);
      assert.ok(out[0] * normal[0] + out[1] * normal[1] + out[2] * normal[2] > -1e-6 - was * 0.02, `${label}: vertex ${v} bent into its skin`);
      assert.ok(Math.abs(Math.hypot(out[3], out[4], out[5]) - 1) < 1e-6, `${label}: vertex ${v} has no direction`);
    }
  };
  // the named poses, standing still in the trail's breeze
  for (const name of Object.keys(POSES)) {
    setPose(skeleton, POSES[name], pose);
    fig.setPose(pose);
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
  const fur = furs.desktop;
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
  const fur = furs.desktop;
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
  ctx.diagnostic(`fur.update: ${us.toFixed(2)} us, ${bytes.toFixed(2)} bytes of heap an update`);
  assert.ok(bytes < 2, `${bytes.toFixed(2)} bytes an update`);
  // FIONA2.md 6 gives the whole of her 300 us a frame; the springs take a small share
  assert.ok(us < 30, `an update takes ${us.toFixed(2)} us`);
  fur.reset();
});

test('built in steps no longer than a slice', (ctx) => {
  // the best of three builds: another process on the machine can hold one step up
  let longest = Infinity;
  let count = 0;
  let total = 0;
  for (let round = 0; round < 3; round++) {
    const figure = createFigure({ skeleton, tier: 'desktop' });
    const it = furSteps({ figure, tier: 'desktop', seed: 1 });
    let worst = 0;
    let steps = 0;
    const t0 = performance.now();
    let mark = t0;
    for (;;) {
      const r = it.next();
      const now = performance.now();
      worst = Math.max(worst, now - mark);
      mark = now;
      steps++;
      if (r.done) {
        assert.deepEqual(attr(r.value, 'furRoot'), attr(furs.desktop, 'furRoot'), 'the build in steps is the build in one go');
        r.value.dispose();
        break;
      }
    }
    if (worst < longest) {
      longest = worst;
      count = steps;
      total = performance.now() - t0;
    }
  }
  ctx.diagnostic(`desktop coat: ${count} steps, longest ${longest.toFixed(2)} ms, ${total.toFixed(0)} ms in all`);
  assert.ok(longest < SLICE_MS, `a step of ${longest.toFixed(2)} ms`);
  assert.ok(count > 20);
});

test('the material: the trail can hang its light and fog on it, and the hooks found their places', () => {
  const fur = furs.desktop;
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} };
  fur.material.onBeforeCompile(shader);
  for (const name of ['uFurMap', 'uFurLag', 'uFurAir', 'uFurClock']) assert.equal(shader.uniforms[name], uniforms(fur)[name], name);
  assert.equal(uniforms(fur).uFurMap.value, fur.texture);
  // a hair's edge is cover for the samples, never alpha in the picture: the canvas has an alpha channel and the page would show through
  assert.equal(fur.material.transparent, false);
  assert.equal(fur.material.alphaToCoverage, true);
  assert.equal(fur.material.blending, CustomBlending);
  assert.deepEqual([fur.material.blendSrc, fur.material.blendDst, fur.material.blendSrcAlpha, fur.material.blendDstAlpha], [OneFactor, ZeroFactor, ZeroFactor, OneFactor]);
  assert.equal(uniforms(fur).uFurLag.value.length, REGIONS.length * 4);
  assert.ok(shader.vertexShader.includes('uFurLag[ ' + REGIONS.length + ' ]'));
  assert.ok(!shader.vertexShader.includes('#include <project_vertex>'), 'the ribbon is widened where the vertex is projected');
  assert.ok(shader.vertexShader.includes('furBent'), 'the bend follows the skinning');
  assert.ok(shader.vertexShader.indexOf('#include <skinning_vertex>') < shader.vertexShader.indexOf('furBent'));
  assert.ok(!shader.fragmentShader.includes('#include <map_fragment>'), 'the strands cut the card');
  assert.ok(!shader.fragmentShader.includes('#include <normal_fragment_begin>'));
  assert.ok(shader.fragmentShader.includes('uFurMap'));
  // the baked coat: the figure's own uniform, read once a vertex at the card's root, and the strands shade what it gives
  assert.equal(shader.uniforms.uDogAtlas, figures.desktop.atlas.uniform);
  assert.equal(uniforms(fur).uDogAtlas, figures.desktop.atlas.uniform);
  assert.ok(shader.vertexShader.includes('textureLod( uDogAtlas, furCoat.xy'));
  assert.ok(!shader.fragmentShader.includes('uDogAtlas'), 'no texture read a pixel for the baked coat');
  assert.ok(shader.vertexShader.indexOf('vColor.rgb += ( mix( furA.rgb') > shader.vertexShader.indexOf('#include <color_vertex>'), 'the baked colour takes the painted colour\'s place after it is set');
  // what the trail's own hooks look for is still there
  assert.ok(shader.vertexShader.includes('#include <common>') && shader.fragmentShader.includes('#include <common>'));
  assert.ok(shader.fragmentShader.includes('#include <lights_fragment_begin>'));
  assert.ok(shader.fragmentShader.includes('#include <fog_fragment>') && shader.fragmentShader.includes('#include <tonemapping_fragment>'));
  // the hair's edge is the coat's own: a soft one where the canvas is multisampled, a cut where it is not; the stock alpha test would sharpen it again
  assert.ok(!shader.fragmentShader.includes('#include <alphatest_fragment>'));
  assert.ok(shader.fragmentShader.includes('#define FUR_SAMPLES') && shader.fragmentShader.includes('#ifdef FUR_SAMPLES'));
  const cut = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} };
  fur.material.onBeforeCompile(cut, { getContextAttributes: () => ({ antialias: false }) });
  assert.ok(!cut.fragmentShader.includes('#define FUR_SAMPLES') && cut.fragmentShader.includes('diffuseColor.a < 0.5'));
  // the same hook on every tier: one program however many coats
  assert.equal(String(furs.low.material.onBeforeCompile), String(fur.material.onBeforeCompile));
});

test('release and dispose let go of everything and leave her rig alone', () => {
  const figure = createFigure({ skeleton, tier: 'low' });
  const fur = createFur({ figure, tier: 'low', seed: 1 });
  const freed = [];
  fur.mesh.geometry.addEventListener('dispose', () => freed.push('geometry'));
  fur.material.addEventListener('dispose', () => freed.push('material'));
  fur.texture.addEventListener('dispose', () => freed.push('texture'));
  let rig = 0;
  const dispose = figure.skeleton.dispose.bind(figure.skeleton);
  figure.skeleton.dispose = () => {
    rig++;
    dispose();
  };
  fur.release();
  assert.deepEqual(freed.sort(), ['geometry', 'material', 'texture']);
  assert.equal(fur.mesh.parent, figure.group, 'released, she still wears it');
  // and it still works: the buffers go to the renderer again at the next draw
  fur.update(1 / 60, standing(), IDENT, null, 0);
  freed.length = 0;
  fur.dispose();
  assert.deepEqual(freed.sort(), ['geometry', 'material', 'texture']);
  assert.equal(fur.mesh.parent, null);
  assert.ok(!figure.group.children.includes(fur.mesh));
  assert.equal(rig, 0, 'the skeleton is the figure\'s to dispose');
  assert.equal(figure.mesh.skeleton, figure.skeleton);
  fur.dispose();
});

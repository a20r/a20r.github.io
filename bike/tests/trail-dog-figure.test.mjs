// Fiona's figure: one skinned mesh in one material per tier inside the budgets, a build that is the same every time and yields often, skin that follows
// its bones, named points on the coat, the coat's patches where they belong, posing without allocation, and a dispose that lets everything go.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';

// the figure imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const { Group, Matrix4, SkinnedMesh, Vector3 } = await import('three');
const { BONES, DIMS, POSES, createSkeleton, createPose, pointsFor, poseWorld, restWorld, setPose } = await import('../src/trail/dog/skeleton.js');
const { PART, TONES, LIN, bindPose, buildShape, coatAt, compileCoat, surfacesOf } = await import('../src/trail/dog/shape.js');
const { createFigure, figureSteps } = await import('../src/trail/dog/figure.js');
const { compile, field } = await import('../src/trail/rider/sdf.js');

const BUDGET = { desktop: 6000, phone: 6000, low: 3000 }; // FIONA.md 10
const OUTLINE = 300;
const SLICE_MS = 8; // the trail's pacer; a step that starts late may run to 12
const skeleton = createSkeleton();
const P = pointsFor(skeleton.dims);
const rest = restWorld(skeleton);
const figures = {};
for (const tier of ['desktop', 'phone', 'low']) figures[tier] = createFigure({ skeleton, tier, outline: tier === 'desktop' });

// a named point in the figure's space at the rest pose
const at = (name) => {
  const { bone, p } = P[name];
  return [rest[bone][0] + p[0], rest[bone][1] + p[1], rest[bone][2] + p[2]];
};
// the skinned position of vertex i in the group's space
function skinned(fig, i, out = new Vector3()) {
  fig.group.updateMatrixWorld(true);
  fig.mesh.getVertexPosition(i, out);
  return out;
}
// the vertices a bone holds with at least this weight
function heldBy(fig, name, least = 0.5) {
  const b = skeleton.index[name];
  const si = fig.mesh.geometry.attributes.skinIndex.array;
  const sw = fig.mesh.geometry.attributes.skinWeight.array;
  const out = [];
  for (let i = 0; i < si.length / 4; i++) for (let k = 0; k < 4; k++) if (si[i * 4 + k] === b && sw[i * 4 + k] >= least) out.push(i);
  return out;
}
const pose = (fig, table) => {
  const out = setPose(skeleton, table, createPose(skeleton));
  fig.setPose(out);
  return out;
};

test('the skeleton: 26 bones, parents first, sides that mirror, paws on the ground', () => {
  assert.equal(BONES.length, 26);
  assert.equal(skeleton.count, 26);
  for (const b of skeleton.bones) assert.ok(b.parentIndex < b.index, `${b.name} comes after its parent`);
  for (const b of skeleton.bones) {
    if (!/R$/.test(b.name)) continue;
    const l = b.name.replace(/R$/, 'L');
    assert.ok(skeleton.index[l] !== undefined, `${b.name} has ${l}`);
    assert.ok(Math.abs(rest[b.name][2] + rest[l][2]) < 1e-12 && Math.abs(rest[b.name][1] - rest[l][1]) < 1e-12, `${b.name} mirrors ${l}`);
  }
  for (const n of ['frontPadL', 'frontPadR', 'hindPadL', 'hindPadR']) assert.ok(Math.abs(at(n)[1]) < 1e-9, `${n} is on the ground`);
  // compact: a little longer than tall, the elbow near half the height, short legs
  const nose = at('nose')[0];
  const tail = rest.tail1[0];
  assert.ok((nose - tail) / DIMS.height > 1.4 && (nose - tail) / DIMS.height < 1.7, 'nose to tail root over the height');
  assert.ok(Math.abs(DIMS.elbow[1] / DIMS.height - 0.47) < 0.04, 'the elbow near half the height');
  assert.ok(at('crown')[1] / DIMS.height > 1.15 && at('crown')[1] / DIMS.height < 1.25, 'the crown a fifth of the height over the withers');
});

test('each tier is one skinned mesh in one material inside its budget', () => {
  for (const tier of ['desktop', 'phone', 'low']) {
    const fig = figures[tier];
    assert.ok(fig.counts.triangles <= BUDGET[tier], `${tier}: ${fig.counts.triangles} triangles`);
    assert.ok(fig.counts.triangles > BUDGET[tier] * 0.7, `${tier}: ${fig.counts.triangles} triangles use the budget`);
    assert.equal(fig.mesh.geometry.index.count / 3, fig.counts.triangles);
    assert.ok(fig.mesh instanceof SkinnedMesh);
    let meshes = 0;
    fig.group.traverse((o) => { if (o.isMesh) meshes++; });
    assert.equal(meshes, 1, 'one draw call');
    assert.equal(fig.materials.length, 1);
    assert.equal(fig.counts.materials, 1);
    assert.equal(fig.bones.length, 26);
    assert.equal(fig.mesh.castShadow, false);
    assert.equal(fig.mesh.frustumCulled, false);
    // the head and the ears keep their share on the low tier
    const parts = fig.counts.parts;
    assert.ok((parts.head + parts.ear) / fig.counts.triangles > 0.5, `${tier}: head and ears ${parts.head + parts.ear}`);
    assert.equal(parts.eye, 120);
  }
  assert.equal(figures.phone.counts.triangles, figures.desktop.counts.triangles);
  const outline = figures.desktop.outline;
  assert.ok(outline.counts.triangles <= OUTLINE && outline.counts.triangles > 200, `outline ${outline.counts.triangles}`);
  assert.equal(figures.desktop.counts.shadowTriangles, outline.counts.triangles);
  assert.equal(figures.low.outline, null);
  // what the trail's shadow caster reads
  for (const k of ['position', 'skinIndex', 'skinWeight', 'index']) assert.ok(outline[k].length > 0, `outline ${k}`);
});

test('no bad numbers, weights that sum to one, every bone holding skin', () => {
  for (const tier of ['desktop', 'low']) {
    const g = figures[tier].mesh.geometry;
    for (const name of ['position', 'normal', 'color', 'dogLook', 'dogFlow', 'skinWeight']) {
      const a = g.attributes[name].array;
      for (let i = 0; i < a.length; i++) assert.ok(Number.isFinite(a[i]), `${tier} ${name}[${i}]`);
    }
    const si = g.attributes.skinIndex.array;
    const sw = g.attributes.skinWeight.array;
    const most = new Float64Array(26);
    for (let i = 0; i < sw.length / 4; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        assert.ok(si[i * 4 + k] < 26 && sw[i * 4 + k] >= 0);
        sum += sw[i * 4 + k];
        most[si[i * 4 + k]] = Math.max(most[si[i * 4 + k]], sw[i * 4 + k]);
      }
      assert.ok(Math.abs(sum - 1) < 1e-5, `${tier} vertex ${i} weights ${sum}`);
    }
    for (const b of skeleton.bones) assert.ok(most[b.index] > 0.4, `${tier}: ${b.name} holds ${most[b.index].toFixed(2)} at most`);
    const n = g.attributes.normal.array;
    for (let i = 0; i < n.length; i += 3) assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 1e-3, 'unit normal');
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i++) assert.ok(idx[i] < g.attributes.position.count);
  }
});

test('the same build every time', () => {
  const a = buildShape({ skeleton: createSkeleton(JSON.parse(JSON.stringify(DIMS))), tier: 'low' });
  const b = buildShape({ skeleton: createSkeleton(JSON.parse(JSON.stringify(DIMS))), tier: 'low' });
  assert.notEqual(a.position, b.position);
  for (const k of ['position', 'normal', 'color', 'look', 'flow', 'skinIndex', 'skinWeight', 'index']) assert.deepEqual(a[k], b[k], k);
});

test('her size: paws on the ground, the crown at 0.41 m, nose to tail tip 0.70 m, ears the widest part', () => {
  for (const tier of ['desktop', 'low']) {
    const p = figures[tier].mesh.geometry.attributes.position.array;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]);
      hi[k] = Math.max(hi[k], p[i + k]);
    }
    assert.ok(Math.abs(lo[1]) < 0.004, `${tier}: lowest ${lo[1]}`);
    assert.ok(hi[1] > 0.395 && hi[1] < 0.42, `${tier}: highest ${hi[1]}`);
    assert.ok(hi[0] > 0.325 && hi[0] < 0.345, `${tier}: nose at ${hi[0]}`);
    assert.ok(lo[0] < -0.35 && lo[0] > -0.385, `${tier}: tail tip at ${lo[0]}`);
    assert.ok(hi[2] > 0.09 && hi[2] < 0.115 && Math.abs(hi[2] + lo[2]) < 0.004, `${tier}: half width ${hi[2]}`);
  }
});

test('named points lie on the coat', () => {
  const made = surfacesOf(skeleton);
  const bind = bindPose(skeleton);
  const { F } = compile(made.skin, skeleton, bind, null, 0);
  const f = (n) => field(F, ...at(n), null);
  // the bind pose has the mouth open: nothing here is on the jaw
  for (const n of ['eyeL', 'eyeR']) assert.ok(Math.abs(f(n)) < 0.0015, `${n} ${f(n)}`);
  for (const n of ['nose', 'crown', 'withers', 'tailTip', 'frontPadL', 'frontPadR', 'hindPadL', 'hindPadR']) assert.ok(Math.abs(f(n)) < 0.004, `${n} ${f(n)}`);
  // joints and the collar's centre are inside her
  for (const n of ['shoulderL', 'shoulderR', 'hipL', 'hipR', 'collar', 'sitL', 'sitR']) assert.ok(f(n) < -0.008, `${n} ${f(n)}`);
  // the eye caps sit on the eye points, the ear tips and the tongue tip in their surfaces
  const fig = figures.desktop;
  const pos = fig.mesh.geometry.attributes.position.array;
  const look = fig.mesh.geometry.attributes.dogLook.array;
  const nearest = (n, part) => {
    const w = at(n);
    let best = Infinity;
    for (let i = 0; i < pos.length / 3; i++) {
      if (part !== undefined && Math.round(look[i * 4]) !== part) continue;
      best = Math.min(best, Math.hypot(pos[i * 3] - w[0], pos[i * 3 + 1] - w[1], pos[i * 3 + 2] - w[2]));
    }
    return best;
  };
  for (const n of ['eyeL', 'eyeR']) assert.ok(nearest(n, PART.eye) < 0.0025, `${n} cap ${nearest(n, PART.eye)}`);
  for (const n of ['earTipL', 'earTipR']) assert.ok(nearest(n, PART.ear) < 0.02, `${n} ${nearest(n, PART.ear)}`);
  // the tongue's tip, in the tongue bone's own space: the mesh is made with the jaw dropped
  const tb = skeleton.index.tongue;
  const inv = fig.skeleton.boneInverses[tb];
  const si = fig.mesh.geometry.attributes.skinIndex.array;
  const sw = fig.mesh.geometry.attributes.skinWeight.array;
  const v = new Vector3();
  let tip = Infinity;
  for (let i = 0; i < pos.length / 3; i++) {
    if (si[i * 4] !== tb || sw[i * 4] < 0.9) continue;
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(inv);
    tip = Math.min(tip, Math.hypot(v.x - P.tongueTip.p[0], v.y - P.tongueTip.p[1], v.z - P.tongueTip.p[2]));
  }
  assert.ok(tip < 0.006, `the tongue's tip ${tip}`);
  // eyes forward and wide, level, low on the skull; ears set above them and hanging past the jaw
  const eye = at('eyeR');
  assert.ok(eye[2] > 0.028 && eye[2] < 0.04);
  const pe = fig.mesh.geometry.attributes.position.array;
  let earLow = Infinity;
  let earHigh = -Infinity;
  for (const i of [...heldBy(fig, 'ear1R', 0.3), ...heldBy(fig, 'ear2R', 0.3)]) {
    earLow = Math.min(earLow, pe[i * 3 + 1]);
    earHigh = Math.max(earHigh, pe[i * 3 + 1]);
  }
  assert.ok(earHigh > eye[1] + 0.01 && earHigh < at('crown')[1], `ear set at ${earHigh}`);
  assert.ok(earLow < at('mouth')[1] - 0.02, `ear hangs to ${earLow}`);
  assert.ok(earHigh - earLow > 0.11 && earHigh - earLow < 0.16, `ear length ${earHigh - earLow}`);
});

test('the coat: black saddle, skull and ears; white muzzle, bib, legs and tail tip; tan behind the thighs', () => {
  const coat = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  const luma = (x, y, z, part = PART.fur) => {
    coatAt(coat, x, y, z, part, out);
    return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  };
  const hj = rest.head;
  const dark = [[0, 0.335, 0, 'back'], [-0.1, 0.33, 0.03, 'croup'], [0.05, 0.25, 0.086, 'flank'], [hj[0] + 0.03, hj[1] + 0.07, 0, 'skull'], [-0.22, 0.3, 0, 'tail root'], [at('nose')[0] - 0.004, at('nose')[1], 0, 'nose']];
  const light = [[0.2, 0.2, 0, 'bib'], [0.12, 0.08, 0.058, 'foreleg'], [0.13, 0.01, 0.058, 'paw'], [-0.36, 0.345, 0, 'tail tip'], [0.02, 0.15, 0, 'belly'], [hj[0] + 0.15, hj[1] - 0.02, 0.015, 'muzzle']];
  for (const [x, y, z, n] of dark) assert.ok(luma(x, y, z) < 0.03, `${n} is dark: ${luma(x, y, z)}`);
  for (const [x, y, z, n] of light) assert.ok(luma(x, y, z) > 0.45, `${n} is white: ${luma(x, y, z)}`);
  assert.ok(luma(0.2, 0.25, 0.09, PART.ear) < 0.03, 'an ear is black whatever lies under it');
  // both sides of the saddle and the legs match; the white band of the neck is on her left only
  assert.ok(Math.abs(luma(0.05, 0.25, 0.086) - luma(0.05, 0.25, -0.086)) < 1e-9);
  assert.ok(luma(0.15, 0.345, -0.05) > luma(0.15, 0.345, 0.05) + 0.2, 'white on the left of the neck');
  // pale tan behind the thigh: warmer than white, lighter than black
  coatAt(coat, -0.185, 0.15, 0.05, PART.fur, out);
  assert.ok(out[0] > out[2] * 1.5 && out[0] > 0.15 && out[0] < 0.7, `tan ${out.slice(0, 3)}`);
  for (const t of Object.keys(TONES)) assert.ok(LIN[t].every((v) => v >= 0 && v <= 1), t);
});

test('the material draws the coat per pixel from the bind pose in one program', () => {
  const m = figures.desktop.materials[0];
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: ['common', 'color_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment', 'lights_fragment_end'].map((c) => `#include <${c}>`).join('\n'),
  };
  m.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('vDogBind = position'));
  assert.ok(!shader.fragmentShader.includes('#include <roughnessmap_fragment>') && !shader.fragmentShader.includes('#include <metalnessmap_fragment>'));
  for (const word of ['dogEll', 'dogHeight', 'dogCatch', 'diffuseColor.rgb = dogC', 'float roughnessFactor = dogRough']) assert.ok(shader.fragmentShader.includes(word), word);
  assert.ok(!/NaN|undefined|Infinity/.test(shader.fragmentShader));
  // every painted layer is in the text once, in order
  const coat = compileCoat(skeleton);
  assert.equal((shader.fragmentShader.match(/dogC = mix\( dogC,/g) || []).length, coat.length);
  // the tiers share the text, so the low tier compiles no second program
  const low = { uniforms: {}, vertexShader: shader.vertexShader, fragmentShader: ['common', 'color_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment', 'lights_fragment_end'].map((c) => `#include <${c}>`).join('\n') };
  figures.low.materials[0].onBeforeCompile(low);
  assert.equal(low.fragmentShader, shader.fragmentShader);
  assert.equal(m.vertexColors, true);
});

test('the skin follows the bones: head, jaw, ears and tail swing from their roots, the paws stay with the legs', () => {
  const fig = figures.desktop;
  const v = new Vector3();
  const w = new Vector3();
  pose(fig, POSES.stand);
  // the rest pose puts every vertex where it was built but the jaw, which was built open
  const p = fig.mesh.geometry.attributes.position.array;
  const jaw = new Set([...heldBy(fig, 'jaw', 1e-12), ...heldBy(fig, 'tongue', 1e-12)]);
  for (let i = 0; i < p.length / 3; i += 7) {
    if (jaw.has(i)) continue;
    skinned(fig, i, v);
    assert.ok(Math.hypot(v.x - p[i * 3], v.y - p[i * 3 + 1], v.z - p[i * 3 + 2]) < 1e-5, `vertex ${i} rests where it was built`);
  }
  // the mouth: the chin drops as it opens
  const chin = heldBy(fig, 'jaw', 0.9).reduce((a, b) => (p[a * 3] > p[b * 3] ? a : b));
  const shut = skinned(fig, chin, new Vector3()).y;
  pose(fig, { mouth: 1 });
  assert.ok(shut - skinned(fig, chin, v).y > 0.015, `the chin drops ${shut - v.y}`);
  // an ear: its tip swings out, its root stays on the skull
  const ear = [...heldBy(fig, 'ear1R', 0.3), ...heldBy(fig, 'ear2R', 0.3)];
  const tip = ear.reduce((a, b) => (p[a * 3 + 1] < p[b * 3 + 1] ? a : b));
  const root = ear.reduce((a, b) => (p[a * 3 + 1] > p[b * 3 + 1] ? a : b));
  pose(fig, POSES.stand);
  const tip0 = skinned(fig, tip, new Vector3());
  const root0 = skinned(fig, root, new Vector3());
  pose(fig, { ear1R: [-40, 0, 0], ear1L: [0, 0, 0] });
  assert.ok(skinned(fig, tip, v).distanceTo(tip0) > 0.05, 'the ear tip swings');
  assert.ok(v.z > tip0.z + 0.04, 'outward');
  assert.ok(skinned(fig, root, w).distanceTo(root0) < 0.02, `the ear root stays: ${w.distanceTo(root0)}`);
  // the left ear did not move
  const lear = heldBy(fig, 'ear2L', 0.9)[0];
  assert.ok(skinned(fig, lear, v).distanceTo(new Vector3(p[lear * 3], p[lear * 3 + 1], p[lear * 3 + 2])) < 1e-5);
  // the tail: the tip lifts, the croup stays
  const tailTip = heldBy(fig, 'tail3', 0.5).reduce((a, b) => (p[a * 3] < p[b * 3] ? a : b));
  pose(fig, POSES.stand);
  const t0 = skinned(fig, tailTip, new Vector3());
  pose(fig, { tail1: [0, 0, -30], tail2: [0, 0, -20], tail3: [0, 0, -20] });
  assert.ok(skinned(fig, tailTip, v).y - t0.y > 0.06, `the tail lifts ${v.y - t0.y}`);
  const croup = heldBy(fig, 'pelvis', 0.5)[0];
  assert.ok(skinned(fig, croup, v).distanceTo(new Vector3(p[croup * 3], p[croup * 3 + 1], p[croup * 3 + 2])) < 0.004);
  // a paw goes where its leg takes it: the lowest vertex of the paw stays within a paw's size of the pad point
  for (const name of ['gallopExtended', 'gallopGathered', 'sit']) {
    const out = pose(fig, POSES[name]);
    const world = poseWorld(skeleton, out);
    for (const pad of ['frontPadR', 'hindPadL']) {
      const b = skeleton.index[P[pad].bone];
      const [x, y, z, ww] = world.wq[b];
      const q = P[pad].p;
      // the pad point carried by its bone
      const tx = 2 * (y * q[2] - z * q[1]);
      const ty = 2 * (z * q[0] - x * q[2]);
      const tz = 2 * (x * q[1] - y * q[0]);
      const at3 = new Vector3(world.wp[b][0] + q[0] + ww * tx + y * tz - z * ty, world.wp[b][1] + q[1] + ww * ty + z * tx - x * tz, world.wp[b][2] + q[2] + ww * tz + x * ty - y * tx);
      let best = Infinity;
      for (const i of heldBy(fig, P[pad].bone, 0.6)) best = Math.min(best, skinned(fig, i, v).distanceTo(at3));
      assert.ok(best < 0.02, `${name}: ${pad} is ${best.toFixed(3)} m from its paw`);
    }
  }
  // no pose pulls her skin into spikes: the webs behind the elbow and in the flank stretch most, by about 3 cm in the extended gallop
  const idx = fig.mesh.geometry.index.array;
  for (const name of Object.keys(POSES)) {
    pose(fig, POSES[name]);
    const now = new Float32Array(p.length);
    for (let i = 0; i < p.length / 3; i++) skinned(fig, i, v).toArray(now, i * 3);
    let worst = 0;
    for (let t = 0; t < idx.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = idx[t + k];
        const b = idx[t + ((k + 1) % 3)];
        if (jaw.has(a) || jaw.has(b)) continue;
        const l0 = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
        const l1 = Math.hypot(now[a * 3] - now[b * 3], now[a * 3 + 1] - now[b * 3 + 1], now[a * 3 + 2] - now[b * 3 + 2]);
        worst = Math.max(worst, l1 - 3 * l0);
      }
    }
    assert.ok(worst < 0.03, `${name}: an edge stretches ${worst.toFixed(3)} m past three times its length`);
  }
  pose(fig, POSES.stand);
});

test('the hand-set poses: unit turns, the tongue drawn in with the mouth shut, the world matrix taken', () => {
  const fig = figures.low;
  for (const [name, table] of Object.entries(POSES)) {
    const out = setPose(skeleton, table, createPose(skeleton));
    for (let i = 0; i < skeleton.count; i++) {
      const l = Math.hypot(out.q[i * 4], out.q[i * 4 + 1], out.q[i * 4 + 2], out.q[i * 4 + 3]);
      assert.ok(Math.abs(l - 1) < 1e-9, `${name}: ${skeleton.bones[i].name} turn ${l}`);
    }
    assert.ok(out.p.every(Number.isFinite));
  }
  // sitting, the four paws and the rump rest on the ground: nothing floats and nothing is sunk past the depth of the coat
  pose(fig, POSES.sit);
  const pos = fig.mesh.geometry.attributes.position.array;
  const v = new Vector3();
  const lowest = {};
  for (const name of ['frontPawR', 'frontPawL', 'hindPawR', 'hindPawL', 'pelvis', 'thighR', 'tail3']) {
    lowest[name] = Infinity;
    for (const i of heldBy(fig, name, 0.5)) lowest[name] = Math.min(lowest[name], skinned(fig, i, v).y);
  }
  for (const name of ['frontPawR', 'frontPawL', 'hindPawR', 'hindPawL']) assert.ok(Math.abs(lowest[name]) < 0.008, `sit: ${name} at ${lowest[name].toFixed(3)}`);
  // she sits on her thighs: the few vertices the pelvis holds alone are over them
  assert.ok(Math.abs(lowest.thighR) < 0.01 && lowest.pelvis < 0.05, `sit: the thigh at ${lowest.thighR.toFixed(3)}, the rump at ${lowest.pelvis.toFixed(3)}`);
  let floor = Infinity;
  for (let i = 0; i < pos.length / 3; i++) floor = Math.min(floor, skinned(fig, i, v).y);
  assert.ok(floor > -0.012, `sit: lowest skin at ${floor.toFixed(3)}`);
  assert.ok(lowest.tail3 > 0 && lowest.tail3 < 0.05, `sit: the tail lies low at ${lowest.tail3.toFixed(3)}`);
  const tongue = fig.bones[skeleton.index.tongue];
  pose(fig, POSES.mouthClosed);
  assert.ok(tongue.scale.x < 1e-3, 'the tongue is drawn in');
  pose(fig, POSES.happy);
  assert.equal(tongue.scale.x, 1);
  const out = setPose(skeleton, POSES.stand, createPose(skeleton));
  const world = new Matrix4().makeTranslation(3, 1, -2);
  fig.setPose(out, world);
  assert.deepEqual(fig.group.matrix.elements.slice(12, 15), [3, 1, -2]);
  fig.setPose(out, new Matrix4().elements);
  assert.deepEqual(fig.group.matrix.elements.slice(12, 15), [0, 0, 0]);
  assert.equal(fig.group.matrixAutoUpdate, false);
});

test('posing allocates nothing and takes a few microseconds', (ctx) => {
  const fig = figures.desktop;
  const out = setPose(skeleton, POSES.gallopExtended, createPose(skeleton));
  const world = new Matrix4();
  const N = 20000;
  // the values come from a table: arithmetic on doubles in the test's own loop would be counted against her
  const amounts = new Float64Array(100).map((_, i) => i / 100);
  const run = () => {
    for (let i = 0; i < N; i++) {
      out.tongue[0] = amounts[i % 100];
      out.p[1] = amounts[(i * 7) % 100];
      fig.setPose(out, world);
    }
  };
  run();
  run();
  // the heap's growth over a run with no collection in it: a number boxed per pose would show as 16 bytes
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
  ctx.diagnostic(`setPose: ${us.toFixed(2)} us, ${bytes.toFixed(2)} bytes of heap a pose`);
  assert.ok(bytes < 2, `${bytes.toFixed(2)} bytes a pose`);
  assert.ok(us < 20, `setPose takes ${us.toFixed(2)} us`);
  // the tongue's amount lives in an array: a number field would be boxed anew at each change
  assert.ok(createPose(skeleton).tongue instanceof Float64Array);
});

test('built in steps no longer than a slice, and a second build of a tier reuses the first', (ctx) => {
  // the best of three builds: another process on the machine can hold one step up
  let longest = Infinity;
  let fig = null;
  let sk = null;
  for (let round = 0; round < 3 && longest > SLICE_MS; round++) {
    if (fig) fig.dispose();
    sk = createSkeleton(JSON.parse(JSON.stringify(DIMS)));
    const it = figureSteps({ skeleton: sk, tier: 'desktop', outline: true });
    let steps = 0;
    let worst = 0;
    let r;
    const t0 = performance.now();
    do {
      const a = performance.now();
      r = it.next();
      worst = Math.max(worst, performance.now() - a);
      steps++;
    } while (!r.done);
    const ms = performance.now() - t0;
    fig = r.value;
    assert.ok(steps >= Math.floor(ms / SLICE_MS), `${steps} steps in ${ms.toFixed(0)} ms`);
    longest = Math.min(longest, worst);
    ctx.diagnostic(`desktop with its outline: ${ms.toFixed(0)} ms in ${steps} steps, longest ${worst.toFixed(1)} ms`);
  }
  assert.ok(longest <= 12, `the longest step took ${longest.toFixed(1)} ms`);
  assert.equal(fig.counts.triangles, figures.desktop.counts.triangles);
  assert.ok(fig.counts.longestStep > 0 && fig.counts.buildMs > 0);
  const again = figureSteps({ skeleton: sk, tier: 'desktop', outline: true });
  let n = 0;
  let a;
  do {
    a = again.next();
    n++;
  } while (!a.done);
  assert.ok(n <= 3, `the second build takes the arrays already made: ${n} steps`);
  assert.equal(a.value.mesh.geometry.attributes.position.array, fig.mesh.geometry.attributes.position.array);
  fig.dispose();
  a.value.dispose();
});

test('dispose lets the geometry, the material and the bone texture go and leaves the scene', () => {
  const fig = createFigure({ skeleton, tier: 'low' });
  const parent = new Group();
  parent.add(fig.group);
  const gone = [];
  fig.mesh.geometry.addEventListener('dispose', () => gone.push('geometry'));
  for (const m of fig.materials) m.addEventListener('dispose', () => gone.push(m.name));
  fig.skeleton.computeBoneTexture();
  let textureGone = false;
  fig.skeleton.boneTexture.addEventListener('dispose', () => { textureGone = true; });
  fig.release();
  assert.deepEqual(gone.sort(), ['dogCoat', 'geometry']);
  assert.ok(textureGone);
  assert.equal(parent.children.length, 1, 'release keeps her in the scene');
  fig.dispose();
  assert.equal(parent.children.length, 0);
  // the skeleton the figures share is untouched
  assert.ok(restWorld(skeleton).head[1] > 0.3);
});

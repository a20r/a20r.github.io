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
const { BONES, DIMS, HEAD_SCALE, POSES, createSkeleton, createPose, pointsFor, poseWorld, restWorld, setPose } = await import('../src/trail/dog/skeleton.js');
const { COLLAR, EYE, FRINGE, HAIR, NOSTRIL, PART, TONES, LIN, ZONES, bindPose, buildShape, coatAt, collarAt, collarRing, compileCoat, eyeAt, eyeBall, eyeFrame, fringeAt, hairAt, surfacesOf } = await import('../src/trail/dog/shape.js');
const { createFigure, figureSteps } = await import('../src/trail/dog/figure.js');
const { compile, field } = await import('../src/trail/rider/sdf.js');

// FIONA.md 10, and the bare parts of the open mouth on top of it: a tongue with a blade that hangs and six lower front teeth
const BUDGET = { desktop: 6400, phone: 6400, low: 3150 };
const OUTLINE = 300;
const HOLE_PIXELS = 0; // lines of sight of a view of 128 by 128 over 0.18 m that may see the inside of her head
const HOLE_DEPTH = 0.005; // m: a drawn surface this close behind the back of a triangle is a fold of the skin, not a view of the inside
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

test('the skeleton: 33 bones, parents first, sides that mirror, paws on the ground', () => {
  // the twenty-six of the first figure in their order, and the blade of the tongue appended after them
  assert.equal(BONES.length, 33);
  assert.equal(skeleton.count, 33);
  assert.equal(BONES[26].name, 'tongue2');
  assert.equal(BONES[25].name, 'hindPawR');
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
    assert.equal(fig.bones.length, 33);
    assert.equal(fig.mesh.castShadow, false);
    assert.equal(fig.mesh.frustumCulled, false);
    // the head and the ears keep their share on the low tier
    const parts = fig.counts.parts;
    assert.ok((parts.head + parts.ear) / fig.counts.triangles > 0.5, `${tier}: head and ears ${parts.head + parts.ear}`);
    // twenty segments round each eye where the budget allows: the ball and the lids' edge show no corners from the side
    assert.equal(parts.eye, tier === 'low' ? 72 : 280);
    assert.ok(parts.teeth > 30, `${tier}: teeth ${parts.teeth}`);
  }
  assert.equal(figures.phone.counts.triangles, figures.desktop.counts.triangles);
  const outline = figures.desktop.outline;
  assert.ok(outline.counts.triangles <= OUTLINE && outline.counts.triangles > 200, `outline ${outline.counts.triangles}`);
  assert.equal(figures.desktop.counts.shadowTriangles, outline.counts.triangles);
  assert.equal(figures.low.outline, null);
  // what the trail's shadow caster reads
  for (const k of ['position', 'skinIndex', 'skinWeight', 'index']) assert.ok(outline[k].length > 0, `outline ${k}`);
  // her shadow keeps what is thin: the tail to its tip, the four legs to the ground
  let back = Infinity;
  let low = Infinity;
  for (let i = 0; i < outline.position.length; i += 3) {
    back = Math.min(back, outline.position[i]);
    low = Math.min(low, outline.position[i + 1]);
  }
  assert.ok(back < -0.33 && low < 0.02, `the outline reaches back to ${back.toFixed(3)} and down to ${low.toFixed(3)}`);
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
    const most = new Float64Array(33);
    for (let i = 0; i < sw.length / 4; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        assert.ok(si[i * 4 + k] < 33 && sw[i * 4 + k] >= 0);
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

test('her size: paws on the ground, the crown at 0.41 m, nose to tail tip 0.69 m, ribs and ears the widest parts', () => {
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
    assert.ok(hi[0] > 0.305 && hi[0] < 0.325, `${tier}: nose at ${hi[0]}`);
    assert.ok(lo[0] < -0.35 && lo[0] > -0.385, `${tier}: tail tip at ${lo[0]}`);
    assert.ok(hi[2] > 0.07 && hi[2] < 0.09 && Math.abs(hi[2] + lo[2]) < 0.004, `${tier}: half width ${hi[2]}`);
  }
});

test('named points lie on the coat', () => {
  const made = surfacesOf(skeleton);
  const bind = bindPose(skeleton);
  const { F } = compile(made.skin, skeleton, bind, null, 0);
  const f = (n) => field(F, ...at(n), null);
  // the bind pose has the mouth open: nothing here is on the jaw
  // an eye point lies on the ball, under the lids by their thickness
  for (const n of ['eyeL', 'eyeR']) assert.ok(Math.abs(f(n) + EYE.lid) < 0.0015, `${n} ${f(n)}`);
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
  // the tongue's tip, in the space of the bone that carries the blade: the mesh is made with the jaw dropped and the blade hanging
  const tb = skeleton.index.tongue2;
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
  assert.ok(eye[2] > 0.028 * HEAD_SCALE && eye[2] < 0.04 * HEAD_SCALE);
  const pe = fig.mesh.geometry.attributes.position.array;
  let earLow = Infinity;
  let earHigh = -Infinity;
  for (const i of [...heldBy(fig, 'ear1R', 0.3), ...heldBy(fig, 'ear2R', 0.3)]) {
    earLow = Math.min(earLow, pe[i * 3 + 1]);
    earHigh = Math.max(earHigh, pe[i * 3 + 1]);
  }
  assert.ok(earHigh > eye[1] + 0.01 && earHigh < at('crown')[1], `ear set at ${earHigh}`);
  assert.ok(earLow < at('mouth')[1] - 0.02, `ear hangs to ${earLow}`);
  assert.ok(earHigh - earLow > 0.11 * HEAD_SCALE && earHigh - earLow < 0.16 * HEAD_SCALE, `ear length ${earHigh - earLow}`);
});

test('the coat: black saddle, skull and ears; white muzzle, bib, legs and tail tip; tan behind the thighs', () => {
  const coat = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  const luma = (x, y, z, part = PART.fur) => {
    coatAt(coat, x, y, z, part, out);
    return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  };
  const hj = rest.head;
  const dark = [[0, 0.335, 0, 'back'], [-0.1, 0.33, 0.03, 'croup'], [0.05, 0.25, 0.086, 'flank'], [hj[0] + 0.03 * HEAD_SCALE, hj[1] + 0.07 * HEAD_SCALE, 0, 'skull'], [-0.22, 0.3, 0, 'tail root'], [at('nose')[0] - 0.004, at('nose')[1], 0, 'nose']];
  const light = [[0.2, 0.2, 0, 'bib'], [0.12, 0.08, 0.058, 'foreleg'], [0.13, 0.01, 0.058, 'paw'], [-0.36, 0.345, 0, 'tail tip'], [0.02, 0.15, 0, 'belly'], [hj[0] + 0.15 * HEAD_SCALE, hj[1] - 0.02 * HEAD_SCALE, 0.015 * HEAD_SCALE, 'muzzle']];
  for (const [x, y, z, n] of dark) assert.ok(luma(x, y, z) < 0.03, `${n} is dark: ${luma(x, y, z)}`);
  for (const [x, y, z, n] of light) assert.ok(luma(x, y, z) > 0.45, `${n} is white: ${luma(x, y, z)}`);
  assert.ok(luma(0.2, 0.25, 0.09, PART.ear) < 0.03, 'an ear is black whatever lies under it');
  // both sides of the saddle and the legs match; the white of the neck runs up under her left ear, and is black under her right one
  assert.ok(Math.abs(luma(0.05, 0.25, 0.086) - luma(0.05, 0.25, -0.086)) < 1e-9);
  assert.ok(luma(0.15, 0.345, -0.05) > luma(0.15, 0.345, 0.05) + 0.2, 'white under the left ear');
  // pale cream to light tan in the white feathering behind the thigh, taken over a patch as it is mixed hair by hair: warmer than the white, far lighter than black
  const patch = [0, 0, 0];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    coatAt(coat, -0.185, 0.15 + i * 0.003, 0.045 + j * 0.003, PART.fur, out);
    for (let k = 0; k < 3; k++) patch[k] += out[k] / 25;
  }
  const white = coatAt(coat, 0.2, 0.2, 0, PART.fur, [0, 0, 0, 0, 0]);
  assert.ok(patch[0] / patch[2] > 1.25 * (white[0] / white[2]) && patch[0] > 0.45 && patch[0] < 0.8, `pale tan ${patch}`);
  for (const t of Object.keys(TONES)) assert.ok(LIN[t].every((v) => v >= 0 && v <= 1), t);
});

// measured on the skin at rest, leaving out the hair of a fringe beyond its mean reach
function restSkin(fig) {
  const pos = fig.mesh.geometry.attributes.position.array;
  const look = fig.mesh.geometry.attributes.dogLook.array;
  const si = fig.mesh.geometry.attributes.skinIndex.array;
  const sw = fig.mesh.geometry.attributes.skinWeight.array;
  const out = [];
  for (let i = 0; i < pos.length / 3; i++) {
    let m = 0;
    for (let k = 1; k < 4; k++) if (sw[i * 4 + k] > sw[i * 4 + m]) m = k;
    const fringe = look[i * 4] < 1.5 ? look[i * 4 + 2] : 0;
    if (fringe > 0.65) continue;
    out.push({ x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2], bone: skeleton.bones[si[i * 4 + m]].name, part: Math.round(look[i * 4]) });
  }
  return out;
}

test('she is trim: ribs the widest of the trunk, a waist, a belly that tucks up, slim legs, a thin tail, a neck narrower than the skull', () => {
  for (const tier of ['desktop', 'low']) {
    const skin = restSkin(figures[tier]);
    const H = DIMS.height;
    const trunk = (v) => ['chest', 'loin', 'pelvis'].includes(v.bone);
    const most = (f, k = 'z') => Math.max(...skin.filter(f).map((v) => Math.abs(v[k])));
    const least = (f) => Math.min(...skin.filter(f).map((v) => v.y));
    const ribs = 2 * most((v) => trunk(v) && v.x > 0.02 && v.x < 0.1);
    const waist = 2 * most((v) => trunk(v) && v.x > -0.075 && v.x < -0.045);
    const hips = 2 * most((v) => /thigh|pelvis/.test(v.bone) && v.x < -0.08 && v.y > 0.15);
    assert.ok(ribs / H > 0.4 && ribs / H < 0.5, `${tier}: ribs ${(ribs / H).toFixed(2)} H`);
    assert.ok(hips < ribs, `${tier}: hips ${(hips / H).toFixed(2)} H under ribs ${(ribs / H).toFixed(2)} H`);
    assert.ok(waist < ribs * 0.86, `${tier}: waist ${(waist / H).toFixed(2)} H`);
    // the belly line rises from the brisket to the loin by a tenth of her height
    const mid = (v) => trunk(v) && Math.abs(v.z) < 0.035;
    const brisket = least((v) => mid(v) && v.x > 0.06 && v.x < 0.12);
    const loin = least((v) => mid(v) && v.x > -0.08 && v.x < -0.03);
    assert.ok(loin - brisket > 0.08 * H && loin - brisket < 0.18 * H, `${tier}: tuck ${((loin - brisket) / H).toFixed(2)} H`);
    assert.ok(brisket / H > 0.34 && brisket / H < 0.45, `${tier}: clearance ${(brisket / H).toFixed(2)} H`);
    const span = (bone, y0, y1, k) => {
      const a = skin.filter((v) => v.bone === bone && v.y >= y0 && v.y < y1).map((v) => v[k]);
      return Math.max(...a) - Math.min(...a);
    };
    assert.ok(span('forearmR', 0.09, 0.125, 'x') < 0.15 * H, `${tier}: forearm ${(span('forearmR', 0.09, 0.125, 'x') / H).toFixed(2)} H from the side`);
    assert.ok(span('forearmR', 0.09, 0.125, 'z') < 0.12 * H, `${tier}: forearm ${(span('forearmR', 0.09, 0.125, 'z') / H).toFixed(2)} H from the front`);
    assert.ok(span('hindPawR', 0.04, 0.065, 'x') < 0.13 * H, `${tier}: metatarsus ${(span('hindPawR', 0.04, 0.065, 'x') / H).toFixed(2)} H`);
    const root = skin.filter((v) => /tail/.test(v.bone) && v.x < -0.22 && v.x > -0.25).map((v) => v.y);
    assert.ok(Math.max(...root) - Math.min(...root) < 0.1 * H, `${tier}: tail root ${((Math.max(...root) - Math.min(...root)) / H).toFixed(2)} H thick`);
    const skull = 2 * most((v) => (v.bone === 'head') && v.part === PART.fur && v.y > 0.34);
    const neck = 2 * most((v) => v.bone === 'neck' && v.part === PART.fur);
    assert.ok(neck < skull && skull / H < 0.36, `${tier}: neck ${(neck / H).toFixed(2)} H, skull ${(skull / H).toFixed(2)} H`);
  }
});

test('long hair is a fringe on the outline: marked per vertex from 0 at the body to 1 at its reach, on the legs, belly, tail and ears only', () => {
  const fig = figures.desktop;
  const pos = fig.mesh.geometry.attributes.position.array;
  const look = fig.mesh.geometry.attributes.dogLook.array;
  const zones = { foreleg: 0, belly: 0, breeches: 0, tail: 0, ear: 0 };
  for (let i = 0; i < look.length / 4; i++) {
    const part = Math.round(look[i * 4]);
    if (part !== PART.fur && part !== PART.ear) continue;
    const f = look[i * 4 + 2];
    assert.ok(f >= 0 && f <= 1, `fringe ${f}`);
    if (f < 0.3) continue;
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    if (part === PART.ear) zones.ear++;
    else if (x < -0.2 && y > 0.24) zones.tail++;
    else if (x < -0.13 && y > 0.12) zones.breeches++;
    else if (x > 0.07 && x < 0.13 && y < 0.17 && Math.abs(pos[i * 3 + 2]) > 0.03) zones.foreleg++;
    else if (x > -0.08 && x < 0.15 && y < 0.2) zones.belly++;
    else assert.fail(`a fringe at ${x.toFixed(3)}, ${y.toFixed(3)}, ${pos[i * 3 + 2].toFixed(3)}`);
  }
  for (const [n, c] of Object.entries(zones)) assert.ok(c >= 6, `${n}: ${c} vertices of fringe`);
  // the hair's reach: between the least and the most of the rule, different from lock to lock
  const seen = new Set();
  for (let k = 0; k < 40; k++) {
    const r = fringeAt(0.01 * k, 0.15, 0.02, 0, -1, 0);
    assert.ok(r >= FRINGE.base && r <= FRINGE.base + FRINGE.locks + FRINGE.strands);
    seen.add(r.toFixed(2));
  }
  assert.ok(seen.size > 8);
});

test('the collar: a band flat round the neck, black webbing with a golden ribbon on it, a close row of dark suns', () => {
  const fig = figures.desktop;
  const pos = fig.mesh.geometry.attributes.position.array;
  const look = fig.mesh.geometry.attributes.dogLook.array;
  const ring = collarRing(skeleton);
  let band = 0;
  for (let i = 0; i < look.length / 4; i++) {
    if (Math.round(look[i * 4]) !== PART.band) continue;
    const q = [pos[i * 3] - ring.c[0], pos[i * 3 + 1] - ring.c[1], pos[i * 3 + 2]];
    assert.ok(Math.abs(q[0] * ring.a[0] + q[1] * ring.a[1]) < COLLAR.half + 0.002, 'the band keeps to its width');
    // what is left of its ends inside the neck is nearer the middle; the face of the band is on the ring
    const r = Math.hypot(q[0] * ring.b[0] + q[1] * ring.b[1], q[2]);
    assert.ok(r < COLLAR.rx + 0.004, `the band stays in the ring: ${r}`);
    if (r > COLLAR.rz - 0.006) band++;
  }
  assert.ok(band > 20, `${band} vertices on the face of the band`);
  // the band lies on the modelled neck at its sides and sinks into her coat behind it and at the throat, by less than the hair there is long;
  // the neck under the fitted head is drawn in below it (strand-coat.js neckSteps), and its own test holds that
  const made = surfacesOf(skeleton);
  const { F } = compile(made.skin, skeleton, bindPose(skeleton), null, 0);
  for (const deg of [70, 80, 90, 105, 120, 150, 180, 210, 240, 255, 270, 280, 290]) {
    const a = (deg * Math.PI) / 180;
    const r = [COLLAR.rx * Math.cos(a), COLLAR.rz * Math.sin(a)];
    const f = field(F, ring.c[0] + ring.b[0] * r[0], ring.c[1] + ring.b[1] * r[0], r[1], null);
    const side = Math.abs(Math.sin(a)) > 0.96;
    assert.ok(f > (side ? 0.001 : -0.0095) && f < 0.012, `the ring is ${f.toFixed(4)} m off the coat at ${deg} degrees`);
  }
  // the strap is as high as a finger is wide, and the suns stand close on it: a gap between two is less than a quarter of one
  assert.ok(COLLAR.half * 2 > 0.021 && COLLAR.half * 2 < 0.025 && COLLAR.half - COLLAR.ribbon > 0.002 && COLLAR.half - COLLAR.ribbon < 0.004, 'black shows along both edges of the ribbon');
  const pitch = (Math.PI * (COLLAR.rx + COLLAR.rz)) / COLLAR.count;
  assert.ok(pitch > 2 * COLLAR.emblem[0] && pitch < 2.5 * COLLAR.emblem[0], `a sun every ${(pitch * 1000).toFixed(1)} mm`);
  assert.ok(COLLAR.emblem[1] > 0.8 * COLLAR.ribbon && COLLAR.emblem[1] < COLLAR.ribbon, 'a sun nearly fills the height of the ribbon');
  // the pattern on her left, where no hair is painted over it: where an emblem is centred, between two emblems, and at the edge
  const at2 = (turns, h, px = 0) => {
    const a = Math.PI + ((turns + 4) * 2 * Math.PI) / COLLAR.count;
    const r = COLLAR.rx;
    return collarAt(ring, ring.c[0] + ring.b[0] * r * Math.cos(a) + ring.a[0] * h, ring.c[1] + ring.b[1] * r * Math.cos(a) + ring.a[1] * h, r * Math.sin(a), px, [0, 0, 0]);
  };
  const near = (c, t) => Math.hypot(c[0] - LIN[t][0], c[1] - LIN[t][1], c[2] - LIN[t][2]) < 0.02;
  assert.ok(Math.hypot(...at2(0, 0).map((v, k) => v - 0.4 * LIN.sun[k] - 0.6 * LIN.flame[k])) < 0.02 && at2(0, 0.2 * COLLAR.emblem[1])[1] < 0.5 * LIN.collar[1], 'a golden disc in a dark ring at the centre of an emblem');
  assert.ok(near(at2(0.5, 0), 'collar') && near(at2(0.5, 0.006), 'collar') && near(at2(0.5, -0.006), 'collar'), 'the ribbon between two emblems');
  assert.ok(near(at2(0.5, COLLAR.half - 0.0005), 'webbing') && near(at2(0.5, -COLLAR.half + 0.0005), 'webbing'), 'the webbing at both edges');
  assert.ok(LIN.collar[0] > 0.5 && LIN.collar[1] > 0.6 * LIN.collar[0] && LIN.collar[1] < 0.75 * LIN.collar[0] && LIN.collar[2] < 0.02, 'the ribbon is a deep golden yellow');
  // the suns are dark and cover a good part of the ribbon, and the strap keeps its brightness from close by to far off, where one is a dark dot
  const over = (px) => {
    const sum = [0, 0, 0];
    let dark = 0;
    let all = 0;
    for (let i = 0; i < 60; i++) for (let j = -20; j <= 20; j++) {
      const h = (j / 20) * COLLAR.half;
      const c = at2(i / 30, h, px);
      for (let k = 0; k < 3; k++) sum[k] += c[k] / (60 * 41);
      if (Math.abs(h) > COLLAR.ribbon - 0.0004) continue;
      all++;
      if (c[1] < 0.5 * LIN.collar[1]) dark++;
    }
    return { sum, dark: dark / all };
  };
  const close = over(0);
  assert.ok(close.dark > 0.33 && close.dark < 0.6, `dark over ${close.dark.toFixed(2)} of the ribbon`);
  for (const px of [0.0005, 0.002, 0.005, 0.01]) {
    const c = over(px).sum;
    assert.ok(Math.abs(c[0] / close.sum[0] - 1) < 0.12 && Math.abs(c[1] / close.sum[1] - 1) < 0.12, `the strap at ${px * 1000} mm a pixel: ${c.map((v) => v.toFixed(3))}`);
    assert.ok(c[1] > 0.55 * c[0] && c[2] < 0.05 * c[0], 'and stays yellow');
  }
  const dot = at2(0, 0, 0.01).slice();
  const gap = at2(0.5, 0, 0.01);
  assert.ok(dot[1] < 0.3 * gap[1] && dot[0] > 1.5 * dot[1], `a warm dark dot ${dot} on yellow ${gap}`);
});

test('the hindquarters: black over the thighs and down their outside, white down the front edge, a narrow light strip under the tail with tan at its top, tan behind the hocks, a black patch at her right hock', () => {
  const coat = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  const c = (x, y, z) => coatAt(coat, x, y, z, PART.fur, out).slice(0, 3);
  const luma = (x, y, z) => { const v = c(x, y, z); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  for (const s of [1, -1]) {
    assert.ok(luma(-0.12, 0.2, 0.07 * s) < 0.03 && luma(-0.1, 0.18, 0.07 * s) < 0.03, 'black over the thigh');
    for (const [x, y] of [[-0.165, 0.23], [-0.165, 0.19], [-0.16, 0.15], [-0.135, 0.12]]) assert.ok(luma(x, y, 0.07 * s) < 0.03, `black down the outside of the leg, ${y} m up`);
    // seen from behind, the light hair is a strip beside the tail: half of it is as wide as a finger is thick
    for (const y of [0.21, 0.19]) assert.ok(luma(-0.19, y, 0.01 * s) > 0.45 && luma(-0.19, y, 0.034 * s) < 0.05, `a narrow light strip ${y} m up`);
    assert.ok(luma(-0.1, 0.16, 0.025 * s) > 0.45 && luma(-0.13, 0.14, 0.025 * s) > 0.45, 'white inside the thigh');
    assert.ok(luma(-0.075, 0.17, 0.07 * s) > 0.45 && luma(-0.07, 0.15, 0.06 * s) > 0.45, 'white down the front edge of the hind leg');
    assert.ok(luma(-0.14, 0.03, 0.05 * s) > 0.45, 'white on the lower hind leg');
    // pale, and mixed hair by hair with white: taken over a patch
    const t = [0, 0, 0];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const v = c(-0.185, 0.15 + i * 0.003, (0.04 + j * 0.003) * s);
      for (let k = 0; k < 3; k++) t[k] += v[k] / 25;
    }
    assert.ok(t[0] > t[2] * 1.4 && t[0] > 0.45, `pale tan behind the thigh ${t}`);
  }
  // tan at the top of the strip, close under the root of the tail
  const top = [0, 0, 0];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const v = c(-0.19, 0.252 + i * 0.003, j * 0.004);
    for (let k = 0; k < 3; k++) top[k] += v[k] / 25;
  }
  assert.ok(top[0] > 1.3 * top[2] && top[0] > 0.4, `tan under the tail ${top}`);
  // the tail is black over its first third and white from there to its end
  for (const x of [-0.235, -0.25, -0.262]) assert.ok(luma(x, 0.285, 0) < 0.03, `the tail is black at ${x}`);
  for (const [x, y] of [[-0.29, 0.297], [-0.32, 0.31], [-0.36, 0.34]]) assert.ok(luma(x, y, 0) > 0.45, `the tail is white at ${x}`);
  assert.ok(luma(-0.158, 0.088, 0.062) < 0.03 && luma(-0.158, 0.088, -0.062) > 0.1, 'the black patch is at her right hock only');
});

test('the neck and the shoulders: a white wedge up the nape on both sides of its middle, with a few flecks; black shoulders beside a white breast, on her right down to the elbow', () => {
  const coat = compileCoat(skeleton);
  const ring = collarRing(skeleton);
  const out = [0, 0, 0, 0, 0];
  const luma = (x, y, z) => { const v = coatAt(coat, x, y, z, PART.fur, out); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  // a place on the nape, so far over the middle of the collar and to her right
  const nape = (up, z) => {
    const back = 0.058 * Math.sqrt(Math.max(0, 1 - (z / 0.066) ** 2));
    return luma(ring.c[0] + ring.a[0] * up - ring.b[0] * back, ring.c[1] + ring.a[1] * up - ring.b[1] * back, z);
  };
  // how much of the nape between 5 cm to her left and to her right is white at a height
  const white = (up) => {
    let n = 0;
    for (let i = -50; i <= 50; i++) if (nape(up, i / 1000) > 0.4) n++;
    return n / 101;
  };
  for (const z of [-0.03, -0.017, -0.01, 0.01, 0.017, 0.03]) assert.ok(nape(0.018, z) > 0.45, `white over the collar at ${z}`);
  assert.ok(nape(-0.01, 0) < 0.03 && nape(0, 0) < 0.03, 'black under it');
  assert.ok(white(0.02) > 0.7 && white(0.052) < 0.9 * white(0.02) && white(0.06) < 0.35, `it narrows to a point: ${white(0.02).toFixed(2)}, ${white(0.052).toFixed(2)}, ${white(0.06).toFixed(2)}`);
  // small flecks: darker than the white round them, and no wider than a pea
  const fleck = (up, z) => nape(up, z) < 0.6 && nape(up, z - 0.005) > 0.7 && nape(up, z + 0.005) > 0.7;
  assert.ok(fleck(0.021, 0.006) && fleck(0.03, -0.014) && fleck(0.036, -0.004), 'flecks on the nape');
  for (const s of [1, -1]) {
    for (const [x, y, z] of [[0.16, 0.25, 0.08], [0.11, 0.2, 0.08]]) assert.ok(luma(x, y, z * s) < 0.03, 'a black shoulder');
    for (const [x, y, z] of [[0.19, 0.22, 0.03], [0.195, 0.25, 0.03], [0.2, 0.3, 0.04], [0.2, 0.3, 0]]) assert.ok(luma(x, y, z * s) > 0.45, 'white breast and throat');
    assert.ok(luma(0.19, 0.25, 0.058 * s) < 0.03, 'the black begins beside the breast');
  }
  assert.ok(luma(0.122, 0.135, 0.075) < 0.03 && luma(0.122, 0.135, -0.075) > 0.45, 'the patch at the elbow is on her right only');
  assert.ok([0.15, 0.165, 0.18, 0.195].every((y) => luma(0.128, y, 0.08) < 0.03), 'and runs into her shoulder: alone it is a black disc');
  assert.ok(luma(0.165, 0.21, 0.07) < 0.03 && luma(0.165, 0.21, -0.07) > 0.45, 'white sweeps over the point of her left shoulder only');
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
  // the skin of her back lies under where its hair grows, her coat is still painted where it was, and the collar, its ring and the claws keep their place
  assert.ok(shader.vertexShader.indexOf('vDogBind = position') < shader.vertexShader.indexOf('transformed -= normal * dogLower'));
  assert.match(shader.vertexShader, /if \( dogLook\.x < 0\.5 \) \{\s+float dogLower = /);
  assert.ok(!shader.fragmentShader.includes('#include <roughnessmap_fragment>') && !shader.fragmentShader.includes('#include <metalnessmap_fragment>'));
  for (const word of ['dogEll', 'dogHeight', 'dogCatch', 'diffuseColor.rgb = dogC', 'float roughnessFactor = dogRough', 'float metalnessFactor = dogMetal']) assert.ok(shader.fragmentShader.includes(word), word);
  assert.ok(!/NaN|undefined|Infinity/.test(shader.fragmentShader));
  // every painted layer is in the text once, in order
  const coat = compileCoat(skeleton);
  assert.equal((shader.fragmentShader.match(/dogC = mix\( dogC,/g) || []).length, coat.length);
  // the marks lie over the baked coat, and under the strands they are as calm as it is
  assert.equal((shader.fragmentShader.match(/dogOwn = mix\( dogOwn,/g) || []).length, coat.filter((l) => l.own).length);
  const [calm, over] = ['dogCalm = max( dogCalm, uDogCalm * dogOwn );', 'dogCover *= 1.0 - dogOwn;'].map((line) => shader.fragmentShader.indexOf(line));
  assert.ok(calm > 0 && over > calm, 'the marks over the baked coat');
  // the ribbon keeps its yellow under the trail's tone curve, and the studio, which has no such fog, does without
  const gold = shader.fragmentShader.indexOf('float dogGold = abs( vDogLook.x - ');
  assert.ok(gold > 0 && shader.fragmentShader.lastIndexOf('#ifdef FOG_EXP2', gold) > shader.fragmentShader.lastIndexOf('#endif', gold), 'on the trail only');
  // the tiers share the text, so the low tier compiles no second program
  const low = { uniforms: {}, vertexShader: shader.vertexShader, fragmentShader: ['common', 'color_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment', 'lights_fragment_end'].map((c) => `#include <${c}>`).join('\n') };
  figures.low.materials[0].onBeforeCompile(low);
  assert.equal(low.fragmentShader, shader.fragmentShader);
  // where fewer strands lie over the black skin it shines more, by a number and not by another text
  assert.ok(low.uniforms.uDogBare.value > shader.uniforms.uDogBare.value && shader.uniforms.uDogBare.value === 1, 'the bare skin of the low tier shines more');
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
  const lear = heldBy(fig, 'ear2L', 0.5)[0];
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
    for (const i of heldBy(fig, name, name === 'thighR' ? 0.35 : 0.5)) lowest[name] = Math.min(lowest[name], skinned(fig, i, v).y);
  }
  for (const name of ['frontPawR', 'frontPawL', 'hindPawR', 'hindPawL']) assert.ok(Math.abs(lowest[name]) < 0.008, `sit: ${name} at ${lowest[name].toFixed(3)}`);
  // she sits on her rump, her thighs folded beside it: the skin at the back of them is held by the pelvis, so it is that skin which is on the ground
  assert.ok(Math.abs(lowest.pelvis) < 0.01 && lowest.thighR > -0.01 && lowest.thighR < 0.035, `sit: the thigh at ${lowest.thighR.toFixed(3)}, the rump at ${lowest.pelvis.toFixed(3)}`);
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

test('her face: no orange anywhere on it, frost in the black of the brows, a pale blaze between the eyes, a white muzzle that has gone grey round the nose', () => {
  const coat = compileCoat(skeleton);
  const hj = restWorld(skeleton).head;
  const out = [0, 0, 0, 0, 0];
  const mean = (x, y, z, r = 0.004) => {
    const m = [0, 0, 0];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      // places on the head are given at the size the head is written at
      coatAt(coat, hj[0] + x * HEAD_SCALE, hj[1] + (y + (i * r) / 2) * HEAD_SCALE, (z + (j * r) / 2) * HEAD_SCALE, PART.fur, out);
      for (let k = 0; k < 3; k++) m[k] += out[k] / 25;
    }
    return m;
  };
  // every point of the head's skin: nowhere bright, far redder than blue and greener than blue at once (the taupe under the eyes is dark, the mouth is pink)
  const g = figures.desktop.mesh.geometry.attributes;
  let seen = 0;
  for (let i = 0; i < g.position.count; i++) {
    if (g.dogLook.getX(i) > PART.fur + 0.5) continue;
    const [x, y, z] = [g.position.getX(i), g.position.getY(i), g.position.getZ(i)];
    if (x < hj[0] - 0.01 * HEAD_SCALE || y < hj[1] - 0.06 * HEAD_SCALE) continue;
    coatAt(coat, x, y, z, PART.fur, out);
    seen++;
    assert.ok(out[0] < 0.12 || out[0] < out[2] * 2.6 || out[1] < out[2], `orange at ${[x, y, z].map((v) => v.toFixed(3))}: ${out.slice(0, 3).map((v) => v.toFixed(3))}`);
  }
  assert.ok(seen > 400, `${seen} points of the face`);
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const skull = luma(mean(0.02, 0.06, 0.03));
  const brow = luma(mean(0.094, 0.052, 0.02));
  const blaze = luma(mean(0.108, 0.05, 0));
  const beside = luma(mean(0.1, 0.05, 0.016));
  const muzzle = luma(mean(0.15, -0.02, 0.016));
  assert.ok(skull < 0.03, `skull ${skull}`);
  assert.ok(brow > skull + 0.01 && brow < 0.25, `frost on the brow ${brow}`);
  assert.ok(blaze > beside + 0.08 && blaze < 0.75, `blaze ${blaze} beside ${beside}`);
  assert.ok(muzzle > 0.45, `muzzle ${muzzle}`);
});

test('her eyes: dark brown under lids that close, a dark rim, a catch light, the coat outside the lids', () => {
  const c = eyeBall(skeleton);
  const { n, a, u } = eyeFrame();
  const R = EYE.ball + EYE.lift;
  const at = (du, dv, lids) => {
    const w = Math.sqrt(R * R - du * du - dv * dv);
    return eyeAt(skeleton, c[0] + n[0] * w + a[0] * du + u[0] * dv, c[1] + n[1] * w + a[1] * du + u[1] * dv, c[2] + n[2] * w + a[2] * du + u[2] * dv, new Array(7).fill(0), lids);
  };
  const iris = at(EYE.iris * 0.7, -0.001, null);
  assert.ok(iris[5] > 0.95, 'open at the iris');
  // brown, not orange: red leads, yet the whole is dark
  assert.ok(iris[0] > iris[2] && iris[0] < 0.1 && 0.2126 * iris[0] + 0.7152 * iris[1] + 0.0722 * iris[2] < 0.05, `iris ${iris.slice(0, 3)}`);
  const pupil = at(0, -0.001, null);
  assert.ok(pupil[0] < 0.01, `pupil ${pupil.slice(0, 3)}`);
  assert.ok(at(0, EYE.open[1] + 0.003, null)[5] < 0.05, 'the upper lid covers the ball above the opening');
  assert.ok(at(0, EYE.open[1] + 0.0006, null)[6] > 0.5, 'a dark rim along the lid');
  let glint = 0;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) glint = Math.max(glint, at(i * 0.0006, j * 0.0006, null)[4]);
  assert.ok(glint > 0.9, `catch light ${glint}`);
  // lids: [upper, lower] as shares of the opening; shut, nothing of the eye shows
  assert.ok(at(0, 0.001, [0, 0])[5] < 0.05 && at(0, -0.001, [0, 0])[5] < 0.05, 'shut');
  assert.ok(at(0, -EYE.open[2] * 0.8, [1, 0.4])[5] < 0.05 && at(0, -EYE.open[2] * 0.8, [1, 1])[5] > 0.5, 'a squint lifts the lower lid');
  // a lid that has closed is her short black coat, plain: the mean colour of a shut eye is close to the coat round it and is not
  // the eye's own brown, with one thin line where the lashes meet. The figure's shader mixes the same numbers in the same order.
  const long = (du, dv, lids) => {
    const w = Math.sqrt(R * R - du * du - dv * dv);
    return eyeAt(skeleton, c[0] + n[0] * w + a[0] * du + u[0] * dv, c[1] + n[1] * w + a[1] * du + u[1] * dv, c[2] + n[2] * w + a[2] * du + u[2] * dv, new Array(9).fill(0), lids);
  };
  const mean = [0, 0, 0];
  let count = 0, covered = 0;
  for (let i = -10; i <= 10; i++) {
    for (let j = -10; j <= 10; j++) {
      const du = (i / 10) * EYE.open[0], dv = (j / 10) * Math.max(EYE.open[1], EYE.open[2]);
      const e = long(du, dv, [0, 0]);
      if (e[7] < 0.5) continue;
      assert.ok(e[5] < 0.05, 'nothing of the eye shows through a shut lid');
      for (let k = 0; k < 3; k++) mean[k] += EYE.shut[k] + (LIN.lid[k] - EYE.shut[k]) * e[8];
      covered += e[8];
      count++;
    }
  }
  for (let k = 0; k < 3; k++) mean[k] /= count;
  assert.ok(count > 150, `${count} samples under the shut lids`);
  // the coat round the eye: the black of her mask beside the cap at the bind pose, which is the darker half of twelve points round
  // it (toward the blaze the painted coat is frosted with grey)
  const ring = [0, 0, 0];
  const coat = compileCoat(skeleton);
  const round = [];
  for (let k = 0; k < 12; k++) {
    const phi = (k / 12) * 2 * Math.PI, r = EYE.cap * 1.25, w = Math.sqrt(Math.max(0, R * R - r * r));
    round.push(coatAt(coat, c[0] + n[0] * w + (a[0] * Math.cos(phi) + u[0] * Math.sin(phi)) * r, c[1] + n[1] * w + (a[1] * Math.cos(phi) + u[1] * Math.sin(phi)) * r, c[2] + n[2] * w + (a[2] * Math.cos(phi) + u[2] * Math.sin(phi)) * r, PART.fur, new Float64Array(5)));
  }
  round.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2]);
  for (const p of round.slice(0, 6)) for (let q = 0; q < 3; q++) ring[q] += p[q] / 6;
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(mean[k] - ring[k]) < 0.02, `a shut eye ${mean.map((v) => v.toFixed(4))} against the coat round it ${ring.map((v) => v.toFixed(4))}`);
  // red leads in her iris by more than two to one over blue; in a lid it does not lead
  assert.ok(mean[0] < 1.2 * mean[2] && LIN.eye[0] > 2 * LIN.eye[2], `a shut eye is not brown: ${mean.map((v) => v.toFixed(4))}, her iris ${LIN.eye.map((v) => v.toFixed(4))}`);
  assert.ok(long(0, 0.0001, [0, 0])[8] > 0.9 && long(0, 4 * EYE.lash, [0, 0])[8] < 0.01, 'one thin line where the lashes meet');
  assert.ok(covered / count < 0.25, `the lash line is thin: ${(100 * covered / count).toFixed(0)} % of the shut eye`);
  assert.ok(long(0, 0.001, [1, 1])[7] < 0.01 && long(0, 0.001, [1, 1])[8] < 0.01, 'an open eye has no lid over it');
  const half = long(0, EYE.open[1] * 0.8, [0.5, 0.5]);
  assert.ok(half[7] > 0.9 && half[8] < 0.01, 'a half shut lid covers the top of the eye in plain coat, without a lash line across it');
  // the figure closes them from pose.face: [blink, squint]; an open mouth narrows them a little
  const fig = figures.low;
  const lids = fig.materials[0].userData.dog.lids.value;
  const p = createPose(skeleton);
  setPose(skeleton, POSES.mouthClosed, p);
  fig.setPose(p);
  assert.ok(lids.x === 1 && lids.y === 1, `at rest ${lids.x} ${lids.y}`);
  p.face[0] = 1;
  fig.setPose(p);
  assert.ok(lids.x === 0 && lids.y === 0, 'a blink shuts them');
  p.face[0] = 0;
  p.face[1] = 1;
  fig.setPose(p);
  assert.ok(lids.y < 0.5 && lids.x > lids.y && lids.x < 1, `a squint ${lids.x} ${lids.y}`);
  p.face[1] = 0;
  setPose(skeleton, POSES.happy, p);
  fig.setPose(p);
  // more than a little: with the mouth wide open the lower lid stands over a third to two thirds of its half of the opening
  assert.ok(lids.y < 0.7 && lids.y > 0.35 && lids.x < 0.85 && lids.x > lids.y, `the open mouth narrows them ${lids.x} ${lids.y}`);
  pose(fig, POSES.stand);
});

test('the mouth: the lower canines, black lips round a dark pink inside, the tongue lying in the lower jaw', () => {
  const made = surfacesOf(skeleton);
  const teeth = made.list.find((sf) => sf.name === 'teeth');
  assert.ok(teeth && teeth.shapes.length === 2 && teeth.shapes.every((f) => f.bone === 'jaw'), 'two tips of teeth on the jaw');
  const lum = (n) => 0.2126 * LIN[n][0] + 0.7152 * LIN[n][1] + 0.0722 * LIN[n][2];
  assert.ok(lum('lip') < 0.01 && lum('tooth') > 0.6, 'black lips, pale teeth');
  assert.ok(LIN.mouth[0] > LIN.mouth[2] && lum('mouth') > 0.03 && lum('mouth') < lum('tongue'), 'the inside is dark pink, darker than the tongue');
  // the body of the tongue lies in the lower jaw: its front is behind the nose with the mouth open as the mesh is made (its blade hangs)
  const fig = figures.desktop;
  pose(fig, POSES.happy);
  const v = new Vector3();
  let front = -Infinity;
  for (const i of heldBy(fig, 'tongue', 0.5)) front = Math.max(front, skinned(fig, i, v).x);
  let nose = -Infinity;
  for (const i of heldBy(fig, 'head', 0.5)) nose = Math.max(nose, skinned(fig, i, v).x);
  assert.ok(front < nose - 0.004 && front > nose - 0.04, `the tongue's tip ${front.toFixed(3)} behind the nose ${nose.toFixed(3)}`);
  pose(fig, POSES.stand);
});

test('the happy face: the mouth open wide and deep, the blade of the tongue over the lower lip, nostrils that are openings', (ctx) => {
  const hj = rest.head;
  const k = 0.001 * HEAD_SCALE;
  // a place given in the head bone's frame at the design size, millimetres, as the forms of the head are written
  const at = (x, y, z) => [hj[0] + x * k, hj[1] + y * k, z * k];
  const made = surfacesOf(skeleton);
  const F = compile(made.skin, skeleton, bindPose(skeleton), null, 0).F;
  const air = (x, y, z) => field(F, ...at(x, y, z), null) > 0;
  // the mesh is made with the jaw dropped by DIMS.jawOpen: at that angle the hollow is wide from cheek to cheek, deep from the lips
  // back toward the throat, and the lips stand far apart in front
  // measured above the edge of the upper lips, where the flews wall the hollow in
  let wide = 0;
  while (wide < 40 && air(100, -33, wide + 1) && air(100, -33, -wide - 1)) wide++;
  assert.ok(2 * wide * HEAD_SCALE >= 30 && wide < 40, `the open mouth is ${(2 * wide * HEAD_SCALE).toFixed(0)} mm wide inside`);
  let deep = 0;
  while (deep < 80 && air(124 - deep - 1, -42, 0)) deep++;
  assert.ok(deep * HEAD_SCALE >= 34, `the open mouth is ${(deep * HEAD_SCALE).toFixed(0)} mm deep`);
  let gap = 0;
  while (gap < 80 && air(113, -36 - gap - 1, 0)) gap++;
  assert.ok(gap * HEAD_SCALE >= 20, `the lips stand ${(gap * HEAD_SCALE).toFixed(0)} mm apart in front`);
  // a nostril is an opening in the leather, with leather round it
  for (const s of [1, -1]) {
    assert.ok(air(NOSTRIL.c[0] - 2.5, NOSTRIL.c[1], s * NOSTRIL.c[2]), 'a nostril is open 2.5 mm into the leather');
    assert.ok(!air(NOSTRIL.c[0] - 9, NOSTRIL.c[1], s * NOSTRIL.c[2]) && !air(NOSTRIL.c[0] - 4.5, NOSTRIL.c[1] + NOSTRIL.r[1] + 3.5, s * NOSTRIL.c[2]), 'leather behind and above a nostril');
  }
  // panting at a trot's opening the blade of the tongue lies over the lower lip and hangs below its rim
  const fig = figures.desktop;
  pose(fig, { mouth: 0.6, tongueOut: 1 });
  const v = new Vector3();
  let tipY = Infinity, tipX = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const i of heldBy(fig, 'tongue2', 0.6)) {
    skinned(fig, i, v);
    if (v.y < tipY) { tipY = v.y; tipX = v.x; }
    z0 = Math.min(z0, v.z);
    z1 = Math.max(z1, v.z);
  }
  let lipX = -Infinity;
  for (const i of heldBy(fig, 'jaw', 0.9)) lipX = Math.max(lipX, skinned(fig, i, v).x);
  let rimY = -Infinity;
  for (const i of heldBy(fig, 'jaw', 0.9)) if (Math.abs(skinned(fig, i, v).z) < 0.006 && v.x > lipX - 0.008) rimY = Math.max(rimY, v.y);
  assert.ok(tipX > lipX - 0.001, `the tongue's tip ${tipX.toFixed(4)} reaches the front of the lower lip ${lipX.toFixed(4)}`);
  assert.ok(tipY < rimY - 0.01, `the tongue hangs ${((rimY - tipY) * 1000).toFixed(1)} mm below the lip's rim`);
  assert.ok(z1 - z0 > 0.018, `the blade is ${((z1 - z0) * 1000).toFixed(1)} mm wide`);
  ctx.diagnostic(`open mouth ${(2 * wide * HEAD_SCALE).toFixed(0)} mm wide, ${(deep * HEAD_SCALE).toFixed(0)} mm deep, lips ${(gap * HEAD_SCALE).toFixed(0)} mm apart; tongue ${((rimY - tipY) * 1000).toFixed(1)} mm below the rim, ${((tipX - lipX) * 1000).toFixed(1)} mm past the lip, ${((z1 - z0) * 1000).toFixed(1)} mm wide`);
  pose(fig, POSES.stand);
});

test('her look: the iris shows whole with a corner each side, the inner corner drawn out; no leg wears the marks of another; toes and nails show', () => {
  assert.ok(EYE.inner > EYE.open[0] + 0.0005, 'the opening is drawn out toward the nose');
  assert.ok(EYE.iris < EYE.open[0] - 0.001 && EYE.iris < EYE.inner - 0.002 && EYE.iris <= EYE.open[2], 'the iris is smaller than the opening: a corner shows each side of it');
  assert.ok(EYE.pupil < 0.6 * EYE.iris, 'a ring of brown round the pupil');
  const coat = compileCoat(skeleton);
  const out = new Array(8).fill(0);
  const lum = (x, y, z) => {
    coatAt(coat, x, y, z, PART.fur, out);
    return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  };
  // the bars across each foreleg: dark where one is, pale at the same place of the other leg, and pale over and under it on its own
  for (const [x, y, z] of [[0.125, 0.112, -0.064], [0.126, 0.079, -0.063], [0.12, 0.107, 0.064], [0.116, 0.095, 0.065]]) {
    assert.ok(lum(x, y, z) < 0.12 && lum(x, y, -z) > 0.3, `a bar ${y} m up is on one leg only`);
    assert.ok(Math.max(lum(x, y + 0.0075, z), lum(x, y - 0.0075, z)) > 0.3, 'and is lower than a finger');
  }
  // a brown spot on each wrist
  for (const [x, y, z] of [[0.134, 0.061, -0.053], [0.133, 0.052, 0.056]]) {
    assert.ok(lum(x, y, z) < 0.25 && lum(x, y, -z) > 0.3, 'a spot on the wrist');
    lum(x, y, z);
    assert.ok(out[0] > 1.15 * out[2], 'which is brown');
  }
  // four nails and three partings on every paw
  const { frontPad, hindPad } = skeleton.dims;
  for (const pad of [frontPad, hindPad]) for (const s of [1, -1]) {
    for (const k of [-1.5, -0.5, 0.5, 1.5]) assert.ok(lum(pad[0] + (Math.abs(k) > 1 ? 0.0255 : 0.033), 0.0045, (pad[2] + k * 0.0088) * s) < 0.12, 'a nail');
    for (const k of [-1, 0, 1]) assert.ok(lum(pad[0] + 0.036, 0.0095, (pad[2] + k * 0.0092) * s) < 0.7 * lum(pad[0] + 0.03, 0.013, (pad[2] + (k + 0.5) * 0.0092) * s), 'a parting between two toes');
  }
});

test('no hole in her head: from twenty-one directions round her face nothing is seen of the inside of the skin', (ctx) => {
  // the skin is drawn one sided, so the back of a triangle is not drawn: where a line of sight meets the back of a triangle of her
  // head and nothing drawn lies close behind it, the eye looks into her head and sees through it
  const fig = figures.desktop;
  const I = fig.mesh.geometry.index.array;
  const n = fig.mesh.geometry.attributes.position.count;
  const SI = fig.mesh.geometry.attributes.skinIndex.array;
  const SW = fig.mesh.geometry.attributes.skinWeight.array;
  const face = new Uint8Array(n);
  for (const name of ['head', 'jaw', 'tongue']) for (const i of heldBy(fig, name, 0.5)) face[i] = 1;
  // the ears are leaves with a root inside the skull: their own edges are not the skin of her head
  const LOOK = fig.mesh.geometry.attributes.dogLook.array;
  for (let i = 0; i < n; i++) if (LOOK[i * 4] === PART.ear) face[i] = 0;
  assert.ok(SI.length === n * 4 && SW.length === n * 4);
  const S = 128;
  const HALF = 0.09;
  const depth = new Float64Array(S * S);
  const inside = new Float64Array(S * S);
  const any = new Uint8Array(S * S);
  const P = new Float64Array(n * 3);
  const v = new Vector3();
  let worst = 0;
  let seen = 0;
  for (const name of ['stand', 'happy']) {
    pose(fig, POSES[name]);
    let cx = 0, cy = 0, cz = 0, m = 0;
    for (let i = 0; i < n; i++) {
      skinned(fig, i, v);
      P[i * 3] = v.x;
      P[i * 3 + 1] = v.y;
      P[i * 3 + 2] = v.z;
      if (!face[i]) continue;
      cx += v.x;
      cy += v.y;
      cz += v.z;
      m++;
    }
    cx /= m;
    cy /= m;
    cz /= m;
    for (const yaw of [-100, -65, -30, 0, 30, 65, 100]) {
      for (const pitch of [-30, 0, 30]) {
        const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180;
        // toward the eye, to its right and up
        const d = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
        const r = [-Math.sin(a), 0, Math.cos(a)];
        const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
        depth.fill(-Infinity);
        inside.fill(-Infinity);
        any.fill(0);
        const px = (i, e) => (((P[i * 3] - cx) * e[0] + (P[i * 3 + 1] - cy) * e[1] + (P[i * 3 + 2] - cz) * e[2]) / HALF) * 0.5 * S + 0.5 * S;
        const dz = (i) => (P[i * 3] - cx) * d[0] + (P[i * 3 + 1] - cy) * d[1] + (P[i * 3 + 2] - cz) * d[2];
        for (let t = 0; t < I.length; t += 3) {
          const ia = I[t], ib = I[t + 1], ic = I[t + 2];
          const ax = px(ia, r), ay = px(ia, u), bx = px(ib, r), by = px(ib, u), qx = px(ic, r), qy = px(ic, u);
          const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
          if (area === 0) continue;
          const za = dz(ia), zb = dz(ib), zc = dz(ic);
          const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), x1 = Math.min(S - 1, Math.ceil(Math.max(ax, bx, qx)));
          const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), y1 = Math.min(S - 1, Math.ceil(Math.max(ay, by, qy)));
          // the nearest drawn surface, and the nearest back of a triangle of her face
          const into = area > 0 ? depth : face[ia] && face[ib] && face[ic] ? inside : null;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const fx = x + 0.5, fy = y + 0.5;
            const w0 = ((bx - fx) * (qy - fy) - (by - fy) * (qx - fx)) / area;
            const w1 = ((qx - fx) * (ay - fy) - (qy - fy) * (ax - fx)) / area;
            const w2 = 1 - w0 - w1;
            // a line of sight on the edge two triangles share belongs to both: rounding must not leave it to neither
            if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
            const z = w0 * za + w1 * zb + w2 * zc;
            any[y * S + x] = 1;
            if (into && z > into[y * S + x]) into[y * S + x] = z;
          }
        }
        let holes = 0;
        for (let k = 0; k < S * S; k++) {
          if (depth[k] > -Infinity) seen++;
          if (!(inside[k] > depth[k] + HOLE_DEPTH)) continue;
          // the rim of a piece that shows past her outline is not drawn and takes nothing from her: a hole has her all round it
          const x = k % S, y = (k - x) / S;
          let ringed = x > 0 && y > 0 && x < S - 1 && y < S - 1;
          for (let j = 0; j < 9 && ringed; j++) ringed = any[(y + Math.floor(j / 3) - 1) * S + x + (j % 3) - 1] === 1;
          if (ringed) holes++;
        }
        worst = Math.max(worst, holes);
        assert.ok(holes <= HOLE_PIXELS, `${name}, from ${yaw} deg round and ${pitch} deg up: ${holes} of ${S * S} lines of sight look into her head`);
      }
    }
  }
  pose(fig, POSES.stand);
  assert.ok(seen > 42 * S * S * 0.2, 'the views are on her head');
  ctx.diagnostic(`worst view: ${worst} lines of sight on the inside of the skin`);
});

test('a shut mouth is shut: from sixty-six directions no line of sight reaches the tongue, a tooth or the inside of the mouth', (ctx) => {
  // with the mouth at 0 the upper lip lies over the lower one; what is seen between them is lip, never the dark pink inside, a tooth or the tongue
  const fig = figures.desktop;
  const g = fig.mesh.geometry;
  const I = g.index.array;
  const n = g.attributes.position.count;
  const B = g.attributes.position.array;
  const LOOK = g.attributes.dogLook.array;
  const coat = compileCoat(skeleton);
  const paint = [0, 0, 0, 0, 0];
  // the plain parts of her head are the tongue and the teeth; the collar's buckle is plain as well and hangs on her neck
  const face = new Uint8Array(n);
  for (const name of ['head', 'jaw', 'tongue']) for (const i of heldBy(fig, name, 0.5)) face[i] = 1;
  const S = 160;
  const HALF = 0.06;
  const depth = new Float64Array(S * S);
  const kind = new Uint8Array(S * S);
  const P = new Float64Array(n * 3);
  const v = new Vector3();
  pose(fig, POSES.stand);
  for (let i = 0; i < n; i++) {
    skinned(fig, i, v);
    P[i * 3] = v.x;
    P[i * 3 + 1] = v.y;
    P[i * 3 + 2] = v.z;
  }
  // the views turn about the front of the muzzle
  const lips = at('mouth');
  const cx = lips[0], cy = lips[1], cz = 0;
  let worst = 0;
  let where = '';
  let seen = 0;
  for (const yaw of [-100, -80, -60, -40, -20, 0, 20, 40, 60, 80, 100]) {
    for (const pitch of [-45, -30, -15, 0, 15, 30]) {
      const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180;
      const d = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
      const r = [-Math.sin(a), 0, Math.cos(a)];
      const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
      depth.fill(-Infinity);
      kind.fill(0);
      const px = (i, e) => (((P[i * 3] - cx) * e[0] + (P[i * 3 + 1] - cy) * e[1] + (P[i * 3 + 2] - cz) * e[2]) / HALF) * 0.5 * S + 0.5 * S;
      const dz = (i) => (P[i * 3] - cx) * d[0] + (P[i * 3 + 1] - cy) * d[1] + (P[i * 3 + 2] - cz) * d[2];
      for (let t = 0; t < I.length; t += 3) {
        const ia = I[t], ib = I[t + 1], ic = I[t + 2];
        const ax = px(ia, r), ay = px(ia, u), bx = px(ib, r), by = px(ib, u), qx = px(ic, r), qy = px(ic, u);
        const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
        // the skin is drawn one sided
        if (area <= 0) continue;
        const za = dz(ia), zb = dz(ib), zc = dz(ic);
        const part = Math.round(LOOK[ia * 4]);
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), x1 = Math.min(S - 1, Math.ceil(Math.max(ax, bx, qx)));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), y1 = Math.min(S - 1, Math.ceil(Math.max(ay, by, qy)));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const fx = x + 0.5, fy = y + 0.5;
          const w0 = ((bx - fx) * (qy - fy) - (by - fy) * (qx - fx)) / area;
          const w1 = ((qx - fx) * (ay - fy) - (qy - fy) * (ax - fx)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * za + w1 * zb + w2 * zc;
          if (z <= depth[y * S + x]) continue;
          depth[y * S + x] = z;
          // 1 coat, lip or leather; 2 the tongue or a tooth; 3 the inside of the mouth
          let k = 1;
          if (part === PART.plain) k = face[ia] ? 2 : 1;
          else if (part === PART.fur) {
            coatAt(coat, w0 * B[ia * 3] + w1 * B[ib * 3] + w2 * B[ic * 3], w0 * B[ia * 3 + 1] + w1 * B[ib * 3 + 1] + w2 * B[ic * 3 + 1], w0 * B[ia * 3 + 2] + w1 * B[ib * 3 + 2] + w2 * B[ic * 3 + 2], part, paint);
            if (paint[4] < 0.5 && paint[0] > 0.5 * LIN.mouth[0] && paint[0] > 2 * paint[1]) k = 3;
          }
          kind[y * S + x] = k;
        }
      }
      let inside = 0;
      for (let k = 0; k < S * S; k++) {
        if (kind[k]) seen++;
        if (kind[k] > 1) inside++;
      }
      if (inside > worst) {
        worst = inside;
        where = `${yaw} deg round and ${pitch} deg up`;
      }
    }
  }
  assert.ok(seen > 66 * S * S * 0.2, 'the views are on her muzzle');
  assert.equal(worst, 0, `from ${where}: ${worst} of ${S * S} lines of sight reach the inside of her shut mouth`);
  ctx.diagnostic(`shut mouth: ${worst} lines of sight on the tongue, a tooth or the inside, of ${seen} on her`);
});

test('the sit is compact and upright: a rounded back, the hips close behind forelegs that stand straight under the chest', () => {
  const p = setPose(skeleton, POSES.sit, createPose(skeleton));
  const w = poseWorld(skeleton, p);
  const ix = skeleton.index;
  const pitch = (i) => (2 * Math.atan2(w.wq[i][2], w.wq[i][3]) * 180) / Math.PI;
  const hip = w.wp[ix.thighR];
  const shoulder = w.wp[ix.upperArmR];
  const wrist = w.wp[ix.frontPawR];
  assert.ok(shoulder[0] - hip[0] < 0.215, `hips ${(shoulder[0] - hip[0]).toFixed(3)} m behind the shoulders`);
  assert.ok(pitch(ix.pelvis) - pitch(ix.chest) > 15, `the back rounds by ${(pitch(ix.pelvis) - pitch(ix.chest)).toFixed(1)}`);
  assert.ok(Math.abs(pitch(ix.forearmR)) < 8 && Math.abs(shoulder[0] - wrist[0]) < 0.05, `the forelegs are upright: ${pitch(ix.forearmR).toFixed(1)} deg, wrist ${(shoulder[0] - wrist[0]).toFixed(3)} m behind the shoulder`);
  assert.ok(Math.abs(shoulder[1] - restWorld(skeleton).upperArmR[1]) < 0.01, 'the shoulders stay at standing height');
});

test('hair for the fur layer: a zone, a length, a wave and frost at every point of the coat', () => {
  const coat = compileCoat(skeleton);
  const out = [0, 0, 0, 0];
  const hj = restWorld(skeleton).head;
  const at = (x, y, z, part = PART.fur) => hairAt(coat, x, y, z, part, out).slice();
  const g = figures.desktop.mesh.geometry.attributes;
  const zones = new Set();
  for (let i = 0; i < g.position.count; i += 3) {
    const part = Math.round(g.dogLook.getX(i));
    if (part > PART.ear) continue;
    const h = at(g.position.getX(i), g.position.getY(i), g.position.getZ(i), part);
    assert.ok(h.every(Number.isFinite) && h[0] >= 0 && h[0] < 0.12 && Number.isInteger(h[3]) && ZONES[h[3]], `hair ${h}`);
    zones.add(ZONES[h[3]]);
  }
  for (const z of ['body', 'muzzle', 'crown', 'ear', 'bib', 'paw', 'plume']) assert.ok(zones.has(z), z);
  const muzzle = at(hj[0] + 0.15 * HEAD_SCALE, hj[1] - 0.02 * HEAD_SCALE, 0.016 * HEAD_SCALE);
  const bib = at(0.172, 0.212, 0);
  const back = at(0, 0.3, 0);
  assert.equal(ZONES[muzzle[3]], 'muzzle');
  assert.ok(muzzle[0] < back[0] + 1e-9 && bib[0] > back[0] * 2, `muzzle ${muzzle[0]} back ${back[0]} bib ${bib[0]}`);
  assert.ok(back[0] > 0.5 * HAIR.len, 'the coat of the back has length');
});

// The bones of the blades and the toes came after the figure was made: they are at the end of the list, and the mesh as built is the mesh
// that was there before them, vertex for vertex. Only weights and the number of bones may differ.
test('the blade and toe bones are appended and the bind mesh is unchanged: positions, uv and index hash as before on every tier', async () => {
  const { createHash } = await import('node:crypto');
  const before = ['pelvis', 'loin', 'chest', 'neck', 'head', 'jaw', 'tongue', 'ear1L', 'ear2L', 'ear1R', 'ear2R', 'tail1', 'tail2', 'tail3', 'upperArmL', 'forearmL', 'frontPawL', 'upperArmR', 'forearmR', 'frontPawR', 'thighL', 'shankL', 'hindPawL', 'thighR', 'shankR', 'hindPawR', 'tongue2'];
  assert.deepEqual(BONES.slice(0, 27).map((b) => b.name), before);
  assert.deepEqual(BONES.slice(27).map((b) => b.name), ['scapulaL', 'scapulaR', 'frontToesL', 'frontToesR', 'hindToesL', 'hindToesR']);
  for (const b of BONES.slice(27)) assert.ok(before.includes(b.parent), `${b.name} hangs from a bone that was there`);
  for (const b of BONES.slice(0, 27)) assert.ok(!b.parent || before.includes(b.parent), `${b.name} keeps a parent that was there`);
  const md5 = (a) => createHash('md5').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
  // renewed three times since, each time the collar was set lower or its band was changed (COLLAR, skeleton.js collar): no corner of her skin farther
  // than 34 mm from it moved
  const was = {
    desktop: { vertices: 3887, position: 'bfe9c6757dad579ee525ec65d2e23cb0', uv: '0b607e999eaa3739ee459f5c92f92460', index: '3e33e73e792c6fd888befa50e394ddee' },
    phone: { vertices: 3887, position: 'bfe9c6757dad579ee525ec65d2e23cb0', uv: '0b607e999eaa3739ee459f5c92f92460', index: '3e33e73e792c6fd888befa50e394ddee' },
    low: { vertices: 1945, position: 'f2ede211c4cd61b1ed2147f95b7449bd', uv: 'da8c622f6570d98d5c4bc5e139173c3c', index: '43e385d0d2d4a45f68d7bc99304f8412' },
  };
  for (const [tier, w] of Object.entries(was)) {
    const g = figures[tier].mesh.geometry;
    assert.equal(g.attributes.position.count, w.vertices, tier);
    assert.equal(md5(g.attributes.position.array), w.position, `${tier} positions`);
    assert.equal(md5(g.attributes.uv.array), w.uv, `${tier} uv`);
    assert.equal(md5(g.index.array), w.index, `${tier} index`);
  }
});

// A pose carries the slide of each blade on the ribs and how hard the big muscles work; the figure hands both to the bones and to the shader.
test('a pose moves the blades over the ribs and shows the muscles: the bones take the slide, the uniform takes the twelve numbers', () => {
  const fig = figures.low;
  const out = setPose(skeleton, POSES.stand, createPose(skeleton));
  assert.equal(out.blade.length, 8);
  assert.equal(out.flesh.length, 12);
  fig.setPose(out);
  const rest = fig.bones[skeleton.index.scapulaL].position.clone();
  out.blade[1] = 0.012;
  out.flesh.fill(0.5);
  fig.setPose(out);
  assert.ok(Math.abs(fig.bones[skeleton.index.scapulaL].position.y - rest.y - 0.012) < 1e-9, 'the left blade slid up');
  assert.ok(Math.abs(fig.bones[skeleton.index.scapulaR].position.y - fig.bones[skeleton.index.scapulaL].position.y + 0.012) < 1e-9, 'the right one did not');
  const u = fig.flesh.value;
  assert.equal(u.length, 12);
  for (const c of u) assert.ok(Math.abs(c - 0.5) < 1e-6);
  out.blade.fill(0);
  out.flesh.fill(0);
  fig.setPose(out);
  pose(fig, POSES.stand);
});

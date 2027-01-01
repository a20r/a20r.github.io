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
const { BONES, CREST, DIMS, HEAD_SCALE, POSES, createSkeleton, createPose, pointsFor, poseWorld, restWorld, setPose } = await import('../src/trail/dog/skeleton.js');
const { COLLAR, EYE, FRINGE, HAIR, NOSTRIL, PART, TONES, LIN, ZONES, bindPose, buildShape, coatAt, collarAt, collarRing, compileCoat, eyeAt, eyeBall, eyeFrame, fringeAt, hairAt, neckLine, surfacesOf } = await import('../src/trail/dog/shape.js');
const { createFigure, figureSteps } = await import('../src/trail/dog/figure.js');
const { compile, field } = await import('../src/trail/rider/sdf.js');
const { GAIT } = await import('../src/trail/dog/gait.js');

// FIONA.md 10, and the bare parts of the open mouth on top of it: a tongue with a blade that hangs and six lower front teeth
const BUDGET = { desktop: 6400, phone: 6400, low: 3150 };
const OUTLINE = 300;
const HOLE_PIXELS = 0; // lines of sight of a view of 128 by 128 over 0.18 m that may see the inside of her head
const HOLE_DEPTH = 0.005; // m: a drawn surface this close behind the back of a triangle is a fold of the skin, not a view of the inside
const SLICE_MS = 8; // the trail's pacer; a step that starts late may run to 12
const skeleton = createSkeleton();
const P = pointsFor(skeleton.dims);
const rest = restWorld(skeleton);
const { hock } = skeleton.dims;
const mix = (a, b, t) => a + (b - a) * t;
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

test('the skeleton: 34 bones, parents first, sides that mirror, paws on the ground', () => {
  // the twenty-six of the first figure in their order, and the blade of the tongue appended after them
  assert.equal(BONES.length, 34);
  assert.equal(skeleton.count, 34);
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
  assert.ok(at('crown')[1] / DIMS.height > 1.23 && at('crown')[1] / DIMS.height < 1.33, 'the crown more than a quarter of the height over the withers');
});

test('her head and her neck are in the proportion of her body: the eyes, the neck and the tail as shares of her height at the withers', () => {
  const H = DIMS.height;
  const share = (v) => +(v / H).toFixed(4);
  // from the middle of one eye to that of the other, and from the foot of her neck to the joint of her head
  assert.ok(Math.abs(share(2 * DIMS.eye[2]) - 0.16) < 0.003, `her eyes stand ${share(2 * DIMS.eye[2])} of her height apart`);
  const [x, y] = [DIMS.head[0] - DIMS.neck[0], DIMS.head[1] - DIMS.neck[1]];
  assert.ok(Math.abs(share(Math.hypot(x, y)) - 0.344) < 0.018, `her neck is ${share(Math.hypot(x, y))} of her height long`);
  // at rest it stands between how she carries it at ease, 43 degrees up, and how she does when she looks out, 61 degrees up
  const up = (Math.atan2(y, x) * 180) / Math.PI;
  assert.ok(up > 45 && up < 58, `her neck stands ${up.toFixed(0)} degrees up`);
  const tail = [...DIMS.tailStep, DIMS.tailTip].reduce((sum, step) => sum + Math.hypot(...step), 0);
  assert.ok(Math.abs(share(tail) - 0.62) < 0.02, `her tail is ${share(tail)} of her height long`);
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
    assert.equal(fig.bones.length, 34);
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
    const most = new Float64Array(34);
    for (let i = 0; i < sw.length / 4; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        assert.ok(si[i * 4 + k] < 34 && sw[i * 4 + k] >= 0);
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

test('her size: paws on the ground, the crown at 0.44 m, nose to tail tip 0.71 m, ribs and ears the widest parts', () => {
  for (const tier of ['desktop', 'low']) {
    const p = figures[tier].mesh.geometry.attributes.position.array;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]);
      hi[k] = Math.max(hi[k], p[i + k]);
    }
    assert.ok(Math.abs(lo[1]) < 0.004, `${tier}: lowest ${lo[1]}`);
    assert.ok(hi[1] > 0.425 && hi[1] < 0.45, `${tier}: highest ${hi[1]}`);
    assert.ok(hi[0] > 0.308 && hi[0] < 0.328, `${tier}: nose at ${hi[0]}`);
    assert.ok(lo[0] < -0.375 && lo[0] > -0.405, `${tier}: tail tip at ${lo[0]}`);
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
  for (const n of ['nose', 'crown', 'tailTip', 'frontPadL', 'frontPadR', 'hindPadL', 'hindPadR']) assert.ok(Math.abs(f(n)) < 0.004, `${n} ${f(n)}`);
  // the withers are the top of her coat there: her skin lies under it by the hair
  assert.ok(f('withers') > 0 && f('withers') < 0.011, `withers ${f('withers')}`);
  // joints and the collar's centre are inside her
  for (const n of ['shoulderL', 'shoulderR', 'hipL', 'hipR', 'collar']) assert.ok(f(n) < -0.008, `${n} ${f(n)}`);
  // what she sits on is the underside of her thighs with its hair
  for (const n of ['sitL', 'sitR']) assert.ok(f(n) < 0.004, `${n} ${f(n)}`);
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

test('the coat: black saddle, skull and ears; white muzzle, bib, legs and tail tip; cream beside the root of the tail', () => {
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
  // both sides of the saddle and the legs match; her neck is black down both sides under her ears, and white at the throat between them
  assert.ok(Math.abs(luma(0.05, 0.25, 0.086) - luma(0.05, 0.25, -0.086)) < 1e-9);
  const line = neckLine(skeleton);
  for (const z of [-0.042, 0.042]) assert.ok(luma(...line.at(0.085, 0.005, z)) < 0.03, `black beside her neck at ${z}`);
  assert.ok(luma(...line.at(0.08, 0.055)) > 0.45, 'her throat is white');
  // cream in the white hair beside the root of her tail, taken over a patch as it is mixed hair by hair: warmer than the white, far lighter than black
  const patch = [0, 0, 0];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    coatAt(coat, -0.18, 0.2415 + i * 0.003, -0.0118 + j * 0.003, PART.fur, out);
    for (let k = 0; k < 3; k++) patch[k] += out[k] / 25;
  }
  const white = coatAt(coat, 0.2, 0.2, 0, PART.fur, [0, 0, 0, 0, 0]);
  assert.ok(patch[0] / patch[2] > 1.25 * (white[0] / white[2]) && patch[0] > 0.45 && patch[0] < 0.85, `cream ${patch}`);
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

test('she is trim: broad ribs and broad thighs, hardly a waist between them, a belly that tucks up, slim legs, a thin tail, a neck narrower than the skull', () => {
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
    // both are as wide
    assert.ok(hips / H > 0.43 && hips / H < 0.5 && hips < 1.18 * ribs, `${tier}: hips ${(hips / H).toFixed(2)} H beside ribs ${(ribs / H).toFixed(2)} H`);
    assert.ok(waist < ribs * 1.02 && waist > ribs * 0.9 && waist < hips, `${tier}: waist ${(waist / H).toFixed(2)} H`);
    // the belly line rises from the brisket to the loin by a tenth of her height
    const mid = (v) => trunk(v) && Math.abs(v.z) < 0.035;
    const brisket = least((v) => mid(v) && v.x > 0.03 && v.x < 0.13);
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
    // her neck is slim behind the ears and widens into the shoulders: how wide it is so far up it from its foot
    const line = neckLine(skeleton);
    const [foot, along] = [line.at(0, 0), line.at(1, 0)];
    const wide = (up) => 2 * most((v) => v.part === PART.fur && Math.abs((v.x - foot[0]) * (along[0] - foot[0]) + (v.y - foot[1]) * (along[1] - foot[1]) - up) < 0.008 && (v.x - foot[0]) * (along[1] - foot[1]) - (v.y - foot[1]) * (along[0] - foot[0]) < 0.06);
    const neck = wide(0.085);
    assert.ok(neck < 0.95 * skull && skull / H < 0.3, `${tier}: neck ${(neck / H).toFixed(2)} H, skull ${(skull / H).toFixed(2)} H`);
    // the smallest tier has too few corners to tell but at its foot
    assert.ok(tier === 'low' ? wide(0.02) > 1.5 * neck : wide(0.04) > 1.15 * neck && wide(0.03) > 1.5 * neck, `${tier}: and ${(wide(0.04) / H).toFixed(2)} H, ${(wide(0.03) / H).toFixed(2)} H toward her shoulders`);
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
    else if (x < -0.11 && y > 0.12) zones.breeches++;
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

test('the collar: a band flat round the neck, a greenish yellow ribbon to both its edges with a line of stitches inside each, and a close row of suns with curling flames', () => {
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
  // the ribbon is the whole band, as high as its suns are apart, and the suns stand close on it with clear yellow between two
  assert.ok(COLLAR.half * 2 > 0.0175 && COLLAR.half * 2 < 0.021 && COLLAR.half - COLLAR.ribbon < 0.0006, 'yellow to both edges');
  const pitch = (Math.PI * (COLLAR.rx + COLLAR.rz)) / COLLAR.count;
  assert.ok(Math.abs(pitch - 2 * COLLAR.half) < 0.0015, `a sun every ${(pitch * 1000).toFixed(1)} mm on a ribbon ${(COLLAR.half * 2000).toFixed(1)} mm high`);
  assert.ok(pitch > 2.2 * COLLAR.emblem[0] && pitch < 2.6 * COLLAR.emblem[0], 'a gap between two suns is a good part of one');
  assert.ok(COLLAR.emblem[1] > 0.75 * COLLAR.ribbon && COLLAR.emblem[1] < COLLAR.half - COLLAR.stitch[0] + 0.0006, 'a sun stands between the two lines of stitches');
  // the pattern behind her, where no hair is painted over it: where an emblem is centred, between two emblems, and at the edge
  const at2 = (turns, h, px = 0) => {
    const a = Math.PI + (turns * 2 * Math.PI) / COLLAR.count;
    const r = COLLAR.rx;
    return collarAt(ring, ring.c[0] + ring.b[0] * r * Math.cos(a) + ring.a[0] * h, ring.c[1] + ring.b[1] * r * Math.cos(a) + ring.a[1] * h, r * Math.sin(a), px, [0, 0, 0]);
  };
  const near = (c, t) => Math.hypot(c[0] - LIN[t][0], c[1] - LIN[t][1], c[2] - LIN[t][2]) < 0.02;
  // a place on a sun as it is seen from outside, in its own radii: so far to the right and so far up
  const sun = (u, v, px = 0) => at2((-u * COLLAR.count * COLLAR.emblem[0]) / (2 * Math.PI * COLLAR.rx), v * COLLAR.emblem[1], px).slice();
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const yellow = luma(LIN.collar);
  assert.ok(near(sun(-0.3, -0.05), 'sun') && luma(sun(-0.06, 0.42)) < 0.4 * yellow && luma(sun(-0.42, 0.06)) < 0.4 * yellow, 'a golden disc in a dark line');
  // round it ten flames, the same way round each: outside the disc a dark line starts and ends every one of them
  const ring2 = (rho) => Array.from({ length: 720 }, (_, i) => sun(rho * Math.cos((i * Math.PI) / 360), rho * Math.sin((i * Math.PI) / 360)));
  const runs = (list, is) => list.filter((c, i) => is(c) && !is(list[(i + 719) % 720])).length;
  const clear = (c) => luma(c) > 0.85 * yellow;
  const [out1, far1] = [ring2(0.85), ring2(1.12)];
  assert.ok(runs(out1, (c) => !clear(c)) >= COLLAR.flames && out1.filter(clear).length > 720 * 0.15, 'flames with clear yellow between them');
  // over and under a sun run the stitches
  assert.ok(far1.every((c, i) => Math.abs(Math.sin((i * Math.PI) / 360)) > 0.7 || clear(c)), 'and nothing of them in the yellow between two suns');
  const red = (c) => c[0] > 3 * c[1] && c[0] > 0.05;
  assert.ok(runs(out1, red) >= COLLAR.flames && runs(ring2(0.45), red) < COLLAR.flames, 'red brown along the curl and gold by the disc');
  // turned over left to right a sun is another: its flames all curl one way
  let same = 0;
  for (let i = 0; i < 720; i++) if (clear(out1[i]) === clear(out1[(360 - i + 720) % 720])) same++;
  assert.ok(same < 720 * 0.75, `${same} of 720 places the same when mirrored`);
  for (const h of [0, 0.006, -0.006]) assert.ok(near(at2(0.42, h), 'collar'), 'the ribbon between two emblems');
  // the stitches: a dotted line along the ribbon inside both edges; and the edge itself is worn: darker here and there, never black
  const along = (h) => Array.from({ length: 160 }, (_, i) => luma(at2(0.4 + i / 800, h)) / yellow);
  for (const s of [1, -1]) {
    const dots = along(s * (COLLAR.half - COLLAR.stitch[0]));
    assert.ok(Math.min(...dots) < 0.45 && dots.filter((v) => v > 0.8).length > 40, `stitches ${Math.min(...dots).toFixed(2)}`);
    const rim = along(s * (COLLAR.half - 0.0002));
    assert.ok(Math.min(...rim) > 0.25 && Math.max(...rim) - Math.min(...rim) > 0.2, `a worn edge, ${Math.min(...rim).toFixed(2)} to ${Math.max(...rim).toFixed(2)} of its yellow`);
  }
  assert.ok(LIN.collar[1] > 0.8 * LIN.collar[0] && LIN.collar[1] < 0.95 * LIN.collar[0] && LIN.collar[2] > 0.1 * LIN.collar[1] && LIN.collar[2] < 0.25 * LIN.collar[1], 'the ribbon is a greenish yellow, a little pale');
  // the dark of the suns covers a part of the ribbon, and the strap keeps its brightness from close by to far off, where one is a warm dot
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
  assert.ok(close.dark > 0.15 && close.dark < 0.35, `dark over ${close.dark.toFixed(2)} of the ribbon`);
  for (const px of [0.0005, 0.002, 0.005, 0.01]) {
    const c = over(px).sum;
    assert.ok(Math.abs(c[0] / close.sum[0] - 1) < 0.12 && Math.abs(c[1] / close.sum[1] - 1) < 0.12, `the strap at ${px * 1000} mm a pixel: ${c.map((v) => v.toFixed(3))}`);
    assert.ok(c[1] > 0.55 * c[0] && c[2] < 0.13 * c[0], 'and stays yellow');
  }
  const dot = at2(0, 0, 0.01).slice();
  const gap = at2(0.5, 0, 0.01);
  assert.ok(dot[1] < 0.7 * gap[1] && dot[0] > 1.4 * dot[1] && gap[0] < 1.25 * gap[1], `a warm darker dot ${dot} on yellow ${gap}`);
  // between her throat and her left ear the black hair of her neck is painted over it, and nowhere else: how much of it, so many degrees round from her throat
  const hidden = (deg) => {
    const a = (deg * Math.PI) / 180;
    let n = 0;
    for (let j = -10; j <= 10; j++) {
      const h = (j / 10) * 0.9 * COLLAR.ribbon;
      const c = collarAt(ring, ring.c[0] + ring.b[0] * COLLAR.rx * Math.cos(a) + ring.a[0] * h, ring.c[1] + ring.b[1] * COLLAR.rx * Math.cos(a) + ring.a[1] * h, COLLAR.rz * Math.sin(a), 0.01, [0, 0, 0]);
      if (Math.max(...c) < 0.03) n++;
    }
    return n / 21;
  };
  for (const deg of [-62, -70, -78]) assert.ok(hidden(deg) > 0.9, `black hair over it ${-deg} degrees round to her left`);
  for (const deg of [-90, -120, -150, -50, -25, 0, 25, 58, 65, 90, 120, 150, 180]) assert.equal(hidden(deg), 0, `none ${deg} degrees round`);
});

test('the hindquarters: black thighs, the left one behind a white front edge; left of the tail a horseshoe of pale hair under a golden peak round a dark hollow, with a lock down the thigh; a lower patch on the right; tan down the back of both legs; white below, but for a black patch at her right hock', () => {
  const coat = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  // the mean of the coat in a round patch so wide, as hair of several colours lies there side by side
  const c = (x, y, z, wide = 0.0015) => {
    const mean = [0, 0, 0];
    let n = 0;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      if (i * i + j * j > 9) continue;
      coatAt(coat, x, y + (i / 3) * wide, z + (j / 3) * wide, PART.fur, out);
      for (let k = 0; k < 3; k++) mean[k] += out[k];
      n++;
    }
    return mean.map((v) => v / n);
  };
  const luma = (...a) => { const v = c(...a); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const warm = (...a) => { const v = c(...a); return v[0] / v[2]; };
  for (const s of [1, -1]) {
    assert.ok(luma(-0.12, 0.2, 0.07 * s) < 0.03 && luma(-0.1, 0.18, 0.07 * s) < 0.03, 'black over the thigh');
    for (const [x, y, z] of [[-0.165, 0.25, 0.05], [-0.165, 0.23, 0.07], [-0.165, 0.215, 0.064], [-0.16, 0.15, 0.07]]) assert.ok(luma(x, y, z * s) < 0.03, `black down the outside of the thigh, ${y} m up`);
    assert.ok(luma(-0.1, 0.16, 0.025 * s) > 0.45, 'white inside the thigh');
    assert.ok(luma(-0.07, 0.15, 0.06 * s) > 0.45, 'white before the hind leg');
    assert.ok(luma(-0.14, 0.03, 0.05 * s) > 0.45, 'white on the lower hind leg');
    // the back of the shank: tan, darker than cream and lighter than brown
    const shank = [hock[0] + 0.008, hock[1] + 0.052, 0.038 * s, 0.006];
    assert.ok(warm(...shank) > 1.7 && luma(...shank) > 0.08 && luma(...shank) < 0.5, `tan down the back of the leg ${c(...shank)}`);
  }
  assert.ok(luma(-0.075, 0.17, -0.07) > 0.45 && luma(-0.075, 0.17, 0.07) < 0.6 * luma(-0.075, 0.17, -0.07), 'the white front edge is broad on her left leg only');
  // the curled lock left of the tail: golden at its peak and along its outer side, cream all round a dark hollow, and a pale lock from its foot down the
  // thigh; black above it and outside
  for (const [y, z] of [[0.25, -0.0165], [0.2455, -0.0315]]) assert.ok(warm(-0.175, y, z) > 2.4 && luma(-0.175, y, z) > 0.25, `golden ${y} m up`);
  for (const [x, y, z] of [[-0.165, 0.2405, -0.0245], [-0.165, 0.2385, -0.0215], [-0.165, 0.2185, -0.0095], [-0.165, 0.2265, -0.034], [-0.18, 0.2415, -0.0118]]) assert.ok(luma(x, y, z) > 0.33 && warm(x, y, z) > 1.15 && warm(x, y, z) < 2.3, `cream ${y} m up`);
  assert.ok(luma(-0.176, 0.2125, -0.021, 0.001) < 0.03 && luma(-0.17, 0.219, -0.0205, 0.001) < 0.1, 'the dark hollow');
  assert.ok(luma(-0.143, 0.188, -0.0365) > 0.35 && luma(-0.15, 0.2, -0.05) < 0.03, 'the lock down her thigh');
  // her right buttock: nothing so high, a narrower cream lock lower down, grey in its middle and tan on its outer side
  for (const [y, z] of [[0.2565, 0.0175], [0.2405, 0.0245], [0.25, 0.03]]) assert.ok(luma(-0.165, y, z) < 0.05, `black where the other side is pale, ${y} m up`);
  const lock = luma(-0.165, 0.2265, 0.0355);
  assert.ok(lock > 0.5 && luma(-0.165, 0.2, 0.0365, 0.005) < 0.85 * lock && luma(-0.165, 0.2, 0.0365, 0.005) > 0.2, 'the lock on her right');
  assert.ok(warm(-0.165, 0.2035, 0.05) > 2.4, 'and its tan side');
  assert.ok(luma(hock[0] - 0.008, hock[1] - 0.001, 0.055) < 0.06 && luma(hock[0] - 0.008, hock[1] - 0.001, -0.055) > 0.45, 'the black patch is at her right hock only');
});

// The marks of the tail follow its bones, whatever their length.
test('the tail: black from its root into its second bone with a golden strip under its root, then white to its end, with a soft grey streak along it', () => {
  for (const longer of [1, 1.3]) {
    const kit = createSkeleton({ ...DIMS, tailStep: DIMS.tailStep.map((step) => step.map((v) => v * longer)), tailTip: DIMS.tailTip.map((v) => v * longer) });
    const coat = compileCoat(kit);
    const way = restWorld(kit);
    const joints = [way.tail1, way.tail2, way.tail3];
    joints.push([0, 1].map((k) => joints[2][k] + kit.dims.tailTip[k]));
    const out = [0, 0, 0, 0, 0];
    const luma = (i, share, up = 0, z = 0) => {
      const p = [0, 1].map((k) => mix(joints[i][k], joints[i + 1][k], share));
      coatAt(coat, p[0], p[1] + up, z, PART.fur, out);
      return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    };
    for (const [i, share] of [[0, 0.3], [0, 0.6], [0, 0.95], [1, 0.15], [1, 0.25]]) assert.ok(luma(i, share) < 0.03, `black at ${share} of bone ${i + 1}`);
    for (const [i, share] of [[1, 0.65], [1, 0.8], [2, 0.3], [2, 0.6], [2, 0.9]]) assert.ok(luma(i, share) > 0.45, `white at ${share} of bone ${i + 1}: ${luma(i, share)}`);
    luma(0, 0.33, -0.0165);
    assert.ok(out[0] > 1.8 * out[2] && out[0] > 0.2, `golden under its root ${out.slice(0, 3)}`);
    const [streak, beside] = [-0.007, 0].map((z) => luma(2, 0.65, 0.006, z));
    assert.ok(streak < beside - 0.02 && streak > 0.7 * beside, `a soft streak ${streak.toFixed(3)} beside ${beside.toFixed(3)}`);
  }
});

test('the neck and the shoulders: a white wedge up the nape that narrows to a point, with a few fine strokes, black down both sides of the neck to the collar, and a narrow white band behind it all the way round; black shoulders beside a white breast, on her right down to the elbow', () => {
  const coat = compileCoat(skeleton);
  const ring = collarRing(skeleton);
  const out = [0, 0, 0, 0, 0];
  const luma = (x, y, z) => { const v = coatAt(coat, x, y, z, PART.fur, out); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  // a place on the nape, so far over the middle of the collar and to her right
  const nape = (up, z) => {
    const back = (COLLAR.rx + 0.003) * Math.sqrt(Math.max(0, 1 - (z / (COLLAR.rz + 0.006)) ** 2));
    return luma(ring.c[0] + ring.a[0] * up - ring.b[0] * back, ring.c[1] + ring.a[1] * up - ring.b[1] * back, z);
  };
  // how much of the nape between 5 cm to her left and to her right is white at a height
  const white = (up) => {
    let n = 0;
    for (let i = -50; i <= 50; i++) if (nape(up, i / 1000) > 0.4) n++;
    return n / 101;
  };
  // its two sides run straight from both ends of the collar to a point between her ears, under the height of their roots
  const wedge = [0.012, 0.02, 0.028, 0.034, 0.042].map(white);
  assert.ok(wedge[0] > 0.65 && wedge.every((w, i) => !i || w < wedge[i - 1]), `it narrows all the way: ${wedge.map((w) => w.toFixed(2)).join(', ')}`);
  assert.ok(wedge[2] > 0.3 * wedge[0] && wedge[2] < 0.7 * wedge[0] && wedge[4] < 0.12 * wedge[0] && white(0.05) < 0.03, 'to a point, and evenly');
  for (const z of [-0.03, -0.017, -0.01, 0.01, 0.017, 0.03]) for (const up of z > -0.02 ? [0.014, 0, -0.011, -0.014] : [0, -0.011, -0.014]) assert.ok(nape(up, z) > 0.45, `white on both sides of the collar and under it, at ${up}, ${z}`);
  // the white comes out from under the collar and ends in a fringe; on her right it reaches a little farther, over the root of her shoulder
  for (let i = -5; i <= 5; i++) for (const up of i < 4 ? [-0.022, -0.03, -0.036] : [-0.027, -0.03, -0.036]) assert.ok(nape(up, i / 100) < 0.03, `her withers are black close behind it, at ${up}, ${i / 100}`);
  // over the collar the black of her neck comes down both sides to it behind her ears, and her throat is white between the two
  const round = (up, deg, far = COLLAR.rx - 0.001) => {
    const a = (deg * Math.PI) / 180;
    const ahead = far * Math.cos(a);
    return luma(ring.c[0] + ring.a[0] * up + ring.b[0] * ahead, ring.c[1] + ring.a[1] * up + ring.b[1] * ahead, far * (COLLAR.rz / COLLAR.rx) * Math.sin(a));
  };
  for (const deg of [80, 95, 110]) assert.ok(round(0.014, deg) < 0.03 && round(0.014, -deg) < 0.03, `black ${deg} degrees round from her throat`);
  for (const deg of [-50, -25, 0, 25, 35]) assert.ok(round(0.014, deg) > 0.45, `white ${deg} degrees round`);
  for (const deg of [60, 80, 95, 110, -130]) assert.ok(round(-0.012, deg) > 0.45, `white under the collar ${deg} degrees round`);
  // a few fine strokes down its middle: a little darker than the white beside them, and no wider than a grain of rice
  const stroke = (up, z) => nape(up, z) < nape(up, z - 0.0025) - 0.1 && nape(up, z) < nape(up, z + 0.0025) - 0.1;
  assert.ok(stroke(0.023, 0.0104) && stroke(0.026, 0.0084) && stroke(0.017, 0.0092), 'strokes on the nape');
  for (const s of [1, -1]) {
    for (const [x, y, z] of [[0.16, 0.25, 0.08], [0.15, 0.25, 0.08], [0.11, 0.235, 0.08]]) assert.ok(luma(x, y, z * s) < 0.03, 'a black shoulder');
    for (const [x, y, z] of [[0.19, 0.22, 0.03], [0.195, 0.25, 0.03], [0.2, 0.3, 0]]) assert.ok(luma(x, y, z * s) > 0.45, 'white breast and throat');
  }
  // the black comes in beside the breast from both sides and leaves it narrow; on her left it comes down to the collar, and low down the white reaches
  // round the point of that shoulder and up over her upper arm
  assert.ok(luma(0.19, 0.25, 0.058) < 0.03 && luma(0.19, 0.25, -0.058) < 0.03, 'a narrow white breast between two black shoulders');
  assert.ok(luma(0.2, 0.3, 0.04) > 0.45, 'her right side');
  assert.ok(luma(0.187, 0.299, -0.039) < 0.03 && luma(0.17, 0.27, -0.075) < 0.03, 'black by the collar on her left');
  assert.ok(luma(0.165, 0.19, -0.07) > 0.45 && luma(0.128, 0.195, -0.08) > 0.45 && luma(0.158, 0.238, -0.078) < 0.03, 'white round to her left shoulder and over her upper arm, and black between the two');
  assert.ok(luma(0.122, 0.135, 0.075) < 0.03 && luma(0.122, 0.135, -0.075) > 0.45, 'the patch at the elbow is on her right only');
  assert.ok([0.15, 0.165, 0.18, 0.195].every((y) => luma(0.128, y, 0.08) < 0.03), 'and runs into her shoulder: alone it is a black disc');
  assert.ok(luma(0.128, 0.19, 0.078) < 0.03 && luma(0.128, 0.19, -0.078) > 0.45, 'white climbs over her left upper arm only');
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
  assert.ok(Math.abs(lowest.pelvis) < 0.01 && lowest.thighR > -0.01 && lowest.thighR < 0.042, `sit: the thigh at ${lowest.thighR.toFixed(3)}, the rump at ${lowest.pelvis.toFixed(3)}`);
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
  // measured above the edge of the upper lips, where the flews wall the hollow in, in millimetres of the design size
  let wide = 0;
  while (wide < 40 && air(100, -33, wide + 1) && air(100, -33, -wide - 1)) wide++;
  assert.ok(2 * wide >= 33 && wide < 40, `the open mouth is ${(2 * wide * HEAD_SCALE).toFixed(0)} mm wide inside`);
  let deep = 0;
  while (deep < 80 && air(124 - deep - 1, -42, 0)) deep++;
  assert.ok(deep >= 38, `the open mouth is ${(deep * HEAD_SCALE).toFixed(0)} mm deep`);
  let gap = 0;
  while (gap < 80 && air(113, -36 - gap - 1, 0)) gap++;
  assert.ok(gap >= 22, `the lips stand ${(gap * HEAD_SCALE).toFixed(0)} mm apart in front`);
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

test('her look: the iris shows whole with a corner each side, the inner corner drawn out; no leg wears the marks of another', () => {
  assert.ok(EYE.inner > EYE.open[0] + 0.00055 * HEAD_SCALE, 'the opening is drawn out toward the nose');
  assert.ok(EYE.iris < EYE.open[0] - 0.0011 * HEAD_SCALE && EYE.iris < EYE.inner - 0.0022 * HEAD_SCALE && EYE.iris <= EYE.open[2], 'the iris is smaller than the opening: a corner shows each side of it');
  assert.ok(EYE.pupil < 0.6 * EYE.iris, 'a ring of brown round the pupil');
  const coat = compileCoat(skeleton);
  const out = new Array(8).fill(0);
  const lum = (x, y, z) => {
    coatAt(coat, x, y, z, PART.fur, out);
    return 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  };
  // the soft flecks down her left foreleg and a thin bar across her right one: darker where one is, white at the same place of the other leg, and white
  // over and under it
  for (const [x, y, z, most] of [[0.1215, 0.102, -0.065, 0.42], [0.126, 0.087, -0.06, 0.42], [0.1275, 0.1, 0.0625, 0.55]]) {
    assert.ok(lum(x, y, z) < most && lum(x, y, -z) > 0.6, `a mark ${y} m up is on one leg only`);
    assert.ok(lum(x, y + 0.006, z) > 0.6 && lum(x, y - 0.006, z) > 0.6, 'and is lower than a finger');
  }
  // a brown spot on each wrist
  for (const [x, y, z] of [[0.134, 0.061, -0.053], [0.133, 0.052, 0.056]]) {
    assert.ok(lum(x, y, z) < 0.25 && lum(x, y, -z) > 0.3, 'a spot on the wrist');
    lum(x, y, z);
    assert.ok(out[0] > 1.15 * out[2], 'which is brown');
  }
});

test('her legs: as thick as the gait takes them for where one passes another', (ctx) => {
  const at = figures.desktop.mesh.geometry.attributes.position, d = skeleton.dims, told = [];
  const parts = [['forearm', d.elbow, d.wrist, GAIT.pass.thick[0][0]], ['fore paw', d.wrist, d.frontPad, GAIT.pass.thick[0][1]], ['shank', d.stifle, d.hock, GAIT.pass.thick[1][0]], ['hind paw', d.hock, d.hindPad, GAIT.pass.thick[1][1]]];
  for (const [name, a, b, thick] of parts) {
    // to the side only: fore and aft a leg is thicker, and there its muscles and its hair are
    const wide = [], way = b.map((x, i) => x - a[i]), long = way.reduce((sum, x) => sum + x * x, 0);
    for (let i = 0; i < at.count; i++) {
      const p = [at.getX(i), at.getY(i), at.getZ(i)], t = way.reduce((sum, x, k) => sum + x * (p[k] - a[k]), 0) / long;
      const off = p.map((x, k) => x - a[k] - way[k] * t), far = Math.hypot(...off);
      if (p[2] > 0.012 && t > 0.3 && t < 0.97 && far < 0.045 && Math.abs(off[2]) > 0.8 * far) wide.push(far);
    }
    const skin = wide.sort((x, y) => x - y)[wide.length >> 1], held = 0.5 * (thick[0] + thick[1]);
    told.push(`${name} ${(1000 * skin).toFixed(1)} mm, taken for ${(1000 * held).toFixed(1)}`);
    assert.ok(wide.length > 4 && Math.abs(held - skin) < 0.0025, told[told.length - 1]);
  }
  ctx.diagnostic(told.join('; '));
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
  // aimed at the middle of what her head alone holds, whatever her neck is made of
  const sure = new Uint8Array(n);
  for (const i of heldBy(fig, 'head', 0.97)) sure[i] = face[i];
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
      if (!sure[i]) continue;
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

// The bones of the blades, the toes and the crest came after the figure was made: they are at the end of the list, and the mesh as built is the mesh
// that was there before them, vertex for vertex. Only weights and the number of bones may differ.
test('the blade, toe and crest bones are appended and the bind mesh is unchanged: positions, uv and index hash as before on every tier', async () => {
  const { createHash } = await import('node:crypto');
  const before = ['pelvis', 'loin', 'chest', 'neck', 'head', 'jaw', 'tongue', 'ear1L', 'ear2L', 'ear1R', 'ear2R', 'tail1', 'tail2', 'tail3', 'upperArmL', 'forearmL', 'frontPawL', 'upperArmR', 'forearmR', 'frontPawR', 'thighL', 'shankL', 'hindPawL', 'thighR', 'shankR', 'hindPawR', 'tongue2'];
  assert.deepEqual(BONES.slice(0, 27).map((b) => b.name), before);
  assert.deepEqual(BONES.slice(27).map((b) => b.name), ['scapulaL', 'scapulaR', 'frontToesL', 'frontToesR', 'hindToesL', 'hindToesR', 'crest']);
  for (const b of BONES.slice(27)) assert.ok(before.includes(b.parent), `${b.name} hangs from a bone that was there`);
  for (const b of BONES.slice(0, 27)) assert.ok(!b.parent || before.includes(b.parent), `${b.name} keeps a parent that was there`);
  const md5 = (a) => createHash('md5').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
  // renewed seven times since: four times when the collar was set lower or its band was changed (COLLAR, skeleton.js collar), once when her head, her neck
  // and her tail took the measure of her body, once when her trunk, her legs and her paws took theirs, and once when her rump and her shoulders did
  const was = {
    desktop: { vertices: 3951, position: '7e2aca1431e9ab37ba28b8aaf8c8d52e', uv: '43b7dc0a72123844d93f4af8bcd2c524', index: 'ebfaac4576c5506c927c7bf564fe068c' },
    phone: { vertices: 3951, position: '7e2aca1431e9ab37ba28b8aaf8c8d52e', uv: '43b7dc0a72123844d93f4af8bcd2c524', index: 'ebfaac4576c5506c927c7bf564fe068c' },
    low: { vertices: 1945, position: '7d3777924babf3e605070f77dc5e2319', uv: 'e5aa25b63a910d76b66facb3cfa8781c', index: '20ee6fce722d8e7f5fac48539f414a99' },
  };
  for (const [tier, w] of Object.entries(was)) {
    const g = figures[tier].mesh.geometry;
    assert.equal(g.attributes.position.count, w.vertices, tier);
    assert.equal(md5(g.attributes.position.array), w.position, `${tier} positions`);
    assert.equal(md5(g.attributes.uv.array), w.uv, `${tier} uv`);
    assert.equal(md5(g.index.array), w.index, `${tier} index`);
  }
});

// The crest is the skin between her withers and her collar. No gait sets it: the figure and poseWorld lay it where the neck's turn wants it.
test('the crest goes half the way of her neck: at rest where her neck is straight, else half turned and after the back of the collar', () => {
  const fig = figures.low;
  const ix = skeleton.index;
  const at = (neck) => {
    const out = setPose(skeleton, { neck }, createPose(skeleton));
    fig.setPose(out);
    fig.group.updateMatrixWorld(true);
    const bone = fig.bones[ix.crest];
    const world = poseWorld(skeleton, out);
    const p = new Vector3().setFromMatrixPosition(bone.matrixWorld);
    assert.ok(Math.hypot(...world.wp[ix.crest].map((x, k) => x - p.getComponent(k))) < 1e-9, 'the figure and poseWorld lay it alike');
    const chest = fig.bones[ix.chest];
    return { place: bone.position.clone(), turn: bone.quaternion.angleTo(chest.quaternion.clone().identity()) * (180 / Math.PI), neck: fig.bones[ix.neck] };
  };
  const rest = at([0, 0, 0]);
  assert.ok(rest.place.distanceTo(new Vector3(...skeleton.rest.crest.offset)) < 1e-9 && rest.turn < 1e-6, 'straight it lies at rest');
  // the back of her collar, in the neck's space
  const nape = (n) => new Vector3(...CREST.nape, 0).applyQuaternion(n.quaternion);
  // less of it as her neck rises: the skin gathers at the collar then
  for (const neck of [[0, 0, -30], [0, 0, -12], [0, 0, 15], [0, 50, -7], [0, -50, -7]]) {
    const { place, turn, neck: bone } = at(neck);
    const whole = (2 * Math.acos(Math.min(1, Math.abs(bone.quaternion.w))) * 180) / Math.PI;
    assert.ok(Math.abs(turn - whole / 2) < 1, `neck ${neck}: turned ${turn.toFixed(1)} of ${whole.toFixed(1)} degrees`);
    const went = place.clone().sub(rest.place);
    const way = nape(bone).sub(new Vector3(...CREST.nape, 0));
    assert.ok(went.dot(way) > (neck[2] > 0 ? 0.15 : 0.3) * way.lengthSq() && went.length() < 0.9 * way.length(), `neck ${neck}: it goes ${(went.length() * 1000).toFixed(1)} mm where the collar goes ${(way.length() * 1000).toFixed(1)}`);
  }
  // one that turns the other way round is the same turn
  const out = setPose(skeleton, { neck: [0, 20, -20] }, createPose(skeleton));
  fig.setPose(out);
  const [place, turn] = [fig.bones[ix.crest].position.clone(), fig.bones[ix.crest].quaternion.clone()];
  for (let k = 0; k < 4; k++) out.q[ix.neck * 4 + k] *= -1;
  fig.setPose(out);
  assert.ok(fig.bones[ix.crest].position.distanceTo(place) < 1e-12 && fig.bones[ix.crest].quaternion.angleTo(turn) < 1e-6);
  pose(fig, POSES.stand);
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

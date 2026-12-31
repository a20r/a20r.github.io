// Fiona's eyes, nose and mouth: the part of her head's file that holds them is read as it was written, what is made of it is whole, the nose and the
// mouth follow the jaw and the tongue, the eyes and their lids do what they are told, the lids turn as the hair on them does, and all of it is let go
// of again. What they look like is not judged here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

// the dog imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const THREE = await import('three');
const { createEyes } = await import('../src/trail/dog/eyes.js');
const { createFace, readFace, smileOf } = await import('../src/trail/dog/face.js');
const { dressSteps } = await import('../src/trail/dog/dress.js');
const { expressionSteps } = await import('../src/trail/dog/expression.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { createSkeleton } = await import('../src/trail/dog/skeleton.js');
const { STRANDS } = await import('../src/trail/dog/strands.js');
const { HEAD, lidsOf, parseHead, unpack } = await import('../src/trail/dog/strand-head.js');

const DOG = new URL('../src/trail/dog/', import.meta.url);
const FILE = parseHead(await unpack(readFileSync(new URL(HEAD.file, DOG))));
const META = JSON.parse(readFileSync(new URL(HEAD.meta, DOG), 'utf8'));
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} for ${b}`);
const finite = (a) => a.every((x) => x - x === 0);

// The block by hand: numbers that are told apart, every part filled up to four bytes.
function written({ count = 5, triangles = 3 } = {}) {
  const parts = [];
  const add = (Type, list) => {
    const bytes = new Uint8Array(Type.from(list).buffer);
    parts.push(bytes, new Uint8Array((4 - (bytes.length % 4)) % 4).fill(99));
  };
  const run = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  add(Uint8Array, [...'FACE'].map((c) => c.charCodeAt(0)));
  add(Uint32Array, [count, triangles]);
  add(Int16Array, run(count * 3, (i) => ((i * i * i + 3) % 19) * 400 - 4000));
  add(Int16Array, run(count * 3, (i) => i * 10 - 70));
  add(Uint8Array, run(count * 3, (i) => 100 + i));
  add(Uint8Array, run(count, (i) => 50 * i));
  add(Uint8Array, run(count, (i) => i % 4));
  add(Uint8Array, run(count, (i) => 20 + i));
  add(Uint8Array, run(count, (i) => 30 + i));
  add(Uint8Array, run(count, (i) => 200 + i));
  add(Uint8Array, run(count, (i) => 210 + i));
  add(Uint16Array, [0, 1, 2, 1, 3, 2, 2, 3, 4].slice(0, triangles * 3));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// All the steps of a part, in one go.
function drain(it) {
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// The texts of a material as the renderer would get them, and the uniforms it hangs beside them.
function compiled(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  for (const [text, was] of [[shader.vertexShader, vertexShader], [shader.fragmentShader, fragmentShader]]) {
    assert.notEqual(text, was, `${material.name} has a text of its own`);
    assert.ok(!/NaN|undefined|Infinity|\[object/.test(text), `${material.name}: a number is missing in its text`);
  }
  return shader;
}

// Every mesh below an object: numbers that are numbers, triangles between points that are there.
function whole(object) {
  const meshes = [];
  object.updateMatrixWorld(true);
  object.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const { name, geometry, matrixWorld } of meshes) {
    const n = geometry.attributes.position.count;
    assert.ok(n > 0 && geometry.index.count > 0 && geometry.index.count % 3 === 0, name);
    assert.ok(geometry.index.array.every((v) => v < n), `${name}: a triangle without its corner`);
    for (const [key, a] of Object.entries(geometry.attributes)) {
      assert.equal(a.count, n, `${name} ${key}`);
      assert.ok(finite(a.array), `${name} ${key}`);
    }
    // a triangle without an area, as at the pole of a ball, is never drawn: its corners need no normal
    const index = geometry.index.array;
    const [a, b, c, n0] = Array.from({ length: 4 }, () => new THREE.Vector3());
    for (let t = 0; t < index.length; t += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(geometry.attributes.position, index[t + k]));
      if (b.sub(a).cross(c.sub(a)).length() < 1e-10) continue;
      for (let k = 0; k < 3; k++) near(n0.fromBufferAttribute(geometry.attributes.normal, index[t + k]).length(), 1, 0.02, `${name}: a normal`);
    }
    assert.ok(finite(matrixWorld.elements), `${name}: its place`);
  }
  return meshes;
}

function heard(things) {
  const gone = [];
  for (const [name, thing] of things) thing.addEventListener('dispose', () => gone.push(name));
  return gone;
}

test('the block of her face is read as it was written, wherever it lies in its buffer; other bytes are none', () => {
  const raw = written();
  const { parts, bytes } = readFace(raw);
  assert.equal(bytes, raw.length, 'all of it is read');
  assert.equal(parts.count, 5);
  assert.deepEqual([parts.position[14], parts.push[14], parts.colour[14], parts.share[4], parts.kind[3], parts.blade[4], parts.wet[4], parts.light[0][4], parts.light[1][4]], [400, 70, 114, 200, 3, 24, 34, 204, 214]);
  assert.deepEqual(Array.from(parts.index), [0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const more = new Uint8Array(raw.length + 9);
  more.set(raw, 3);
  const moved = readFace(more.subarray(3));
  assert.equal(moved.bytes, raw.length, 'what follows it is left to others');
  for (const name of ['position', 'push', 'colour', 'share', 'kind', 'blade', 'wet', 'index']) assert.deepEqual(Array.from(moved.parts[name]), Array.from(parts[name]), name);
  for (const none of [null, new Uint8Array(4), new Uint8Array(64), raw.subarray(4)]) assert.equal(readFace(none), null);
});

test('the block in her file is one: every point with a bone, a kind and a place on her head', () => {
  const { parts, bytes } = readFace(FILE.extra);
  assert.ok(bytes <= FILE.extra.length);
  assert.ok(parts.index.every((v) => v < parts.count));
  assert.ok(parts.kind.every((k) => k < 4), 'lips and gums, tongue, teeth, nose');
  for (const kind of [0, 1, 2, 3]) assert.ok(parts.kind.includes(kind), `kind ${kind}`);
  // eye spacings from the point midway between her eyes: ahead of her ears, no farther than her nose and her tongue reach
  for (let i = 0; i < parts.count; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => parts.position[i * 3 + k] / 8192);
    assert.ok(x > -1.2 && x < 2 && y > -1.6 && y < 0.3 && Math.abs(z) < 0.8, `a point at ${[x, y, z].map((v) => v.toFixed(2))}`);
  }
});

test('her nose and her mouth: one mesh, whole, that takes the jaw, its hinge and the tongue, and gives everything back', () => {
  for (const parts of [readFace(written()).parts, readFace(FILE.extra).parts]) {
    const face = createFace(parts);
    const [mesh, ...others] = whole(face.mesh);
    assert.ok(mesh === face.mesh && !others.length, 'one draw call');
    assert.equal(mesh.material, face.material);
    assert.equal(mesh.geometry.index.count, parts.index.length);
    assert.ok(!face.material.transparent && face.material.depthWrite, 'drawn before the hair, which it hides');
    const { uniforms } = compiled(face.material);
    const [jaw, tongue] = [uniforms.uJaw.value, uniforms.uTongue.value];
    face.update({ jaw: 0.25, hinge: [-0.7, -0.3], tongue: { out: 0.6, aside: 0.1, up: -0.2 } });
    assert.deepEqual([jaw.x, jaw.y, jaw.z, jaw.w], [0.25, -0.7, -0.3, smileOf(0.25)], 'her smile comes with the jaw');
    assert.ok(smileOf(0.25) > 0.2 && smileOf(0.25) < 0.45, 'and comes late: half open her lips hardly lift');
    assert.deepEqual([tongue.x, tongue.y, tongue.z], [0.6, 0.1, -0.2]);
    const dim = tongue.w;
    face.update({ jaw: 0.6, tongue: { out: 1 } });
    assert.deepEqual([jaw.x, jaw.y, jaw.w, tongue.x, tongue.y, tongue.z], [0.6, -0.7, smileOf(0.6), 1, 0, 0], 'the hinge stays where it was');
    assert.ok(tongue.w > dim, 'the wider her mouth, the more light falls in');
    face.update({});
    assert.deepEqual([jaw.x, jaw.w, tongue.x], [0, 0, 0], 'shut');
    const textures = Object.entries(uniforms).filter(([, u]) => u.value && u.value.isTexture).map(([name, u]) => [name, u.value]);
    const gone = heard([['geometry', mesh.geometry], ['material', face.material], ...textures]);
    face.release();
    assert.equal(gone.length, 2 + textures.length, `${gone} let go of`);
  }
});

test('her eyes: two balls and their lids, each the mirror of the other, whole', () => {
  const eyes = createEyes(META.eyes);
  const meshes = whole(eyes.group);
  assert.deepEqual(meshes.map((o) => o.name).sort(), ['eyeL', 'eyeR', 'lidsL', 'lidsR']);
  assert.deepEqual([...new Set(meshes.map((o) => o.material))].sort((a, b) => a.id - b.id), eyes.materials.slice().sort((a, b) => a.id - b.id));
  assert.ok(eyes.shut.isVector4 && eyes.materials.includes(eyes.lids));
  for (const material of eyes.materials) {
    assert.ok(!material.transparent && material.depthWrite, 'drawn before the hair, which it hides');
    compiled(material);
  }
  const by = Object.fromEntries(meshes.map((o) => [o.name, o]));
  const place = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const [right, left] = [place(by.eyeR), place(by.eyeL)];
  near(right.x, left.x, 1e-9, 'as far ahead');
  near(right.y, left.y, 1e-9, 'as high');
  near(right.z, -left.z, 1e-9, 'on both sides');
  META.eye.forEach((x, k) => near(right.getComponent(k), x, 1e-3, 'the ball sits where the file says'));
  // the lids lie on the ball of their own side
  for (const [name, side] of [['lidsR', 1], ['lidsL', -1]]) {
    const { array } = by[name].geometry.attributes.position;
    for (let i = 0; i < array.length; i += 3) {
      assert.ok(array[i + 2] * side > 0, `${name}: a corner on the other side`);
      const far = Math.hypot(array[i] - right.x, array[i + 1] - right.y, array[i + 2] - side * right.z);
      assert.ok(far > META.eyeRadius * 0.8 && far < META.eyeRadius * 2.6, `${name}: ${far.toFixed(3)} from the middle of the ball`);
    }
  }
  eyes.release();
});

test('her eyes do what they are told: blink one by one, look about, and the lids ride on her gaze', () => {
  const eyes = createEyes(META.eyes);
  const { shut } = eyes;
  const told = (x) => {
    eyes.update(x);
    assert.ok(finite([shut.x, shut.y, shut.z, shut.w]));
    return [shut.x, shut.y, shut.z, shut.w];
  };
  const open = told({});
  assert.ok(open[0] < 0.6 && open[1] < 0.8 && open[0] === open[2] && open[1] === open[3], 'awake, both alike');
  assert.deepEqual(told({ blink: [1, 1] }), [1, 1, 1, 1], 'right upper, right lower, left upper, left lower');
  const wink = told({ blink: [1, 0] });
  assert.deepEqual(wink, [1, 1, open[2], open[3]], 'her right eye alone');
  const half = told({ blink: [0.5, 0.5] });
  for (let k = 0; k < 4; k++) near(half[k], (open[k] + 1) / 2, 1e-9, 'half way');
  assert.ok(told({ soft: 1 })[1] > told({ soft: 0 })[1], 'content, her lower lids rise');
  assert.ok(told({ gaze: [0, 0.3] })[0] < told({ gaze: [0, -0.3] })[0], 'looking down, the upper lids follow');
  // where the pupils point
  const way = (gaze) => {
    told({ gaze });
    eyes.group.updateMatrixWorld(true);
    return ['eyeR', 'eyeL'].map((name) => new THREE.Vector3().setFromMatrixColumn(eyes.group.getObjectByName(name).matrixWorld, 2));
  };
  const [r0, l0] = way([0, 0]);
  near(r0.z, -l0.z, 1e-9, 'straight ahead: the axes are mirrored');
  assert.ok(r0.x > 0.8 && r0.x < 1);
  const [r1, l1] = way([0.3, 0]);
  assert.ok(r1.z > r0.z && l1.z > l0.z, 'to her right, both of them');
  const [r2, l2] = way([0, 0.3]);
  assert.ok(r2.y > r0.y && l2.y > l0.y, 'up');
  near(r2.length(), 1, 1e-9, 'a turn, no stretch');
  // what else the page says of the frame
  told({ gaze: [0.1, -0.1], blink: [0.2, 0], soft: 0.4, pupil: 0.3, camera: new THREE.Vector3(5, 1, 2), light: new THREE.Vector3(0, 1, 0), jaw: 0.3 });
  for (const material of eyes.materials) for (const u of Object.values(compiled(material).uniforms)) {
    const v = u.value;
    if (typeof v === 'number') assert.ok(Number.isFinite(v));
    else if (v && v.toArray) assert.ok(finite(v.toArray()));
  }
  eyes.release();
});

test('the hair on her lids turns with them: about the same line, by the same angles', () => {
  const lids = lidsOf(META);
  const eyes = createEyes(META.eyes);
  const { vertexShader } = compiled(eyes.lids);
  const text = /float dogLidAngle[^}]*?shut\.x \* ([\d.]+)[^}]*?shut\.y \* ([\d.]+)/.exec(vertexShader);
  // a hair's share of the turn is kept as a part of the most there is, 2.6 times that of the lid's middle
  near(2.6 * Number(text[1]), lids.upper, 1e-3, 'the upper lid, rad');
  near(2.6 * Number(text[2]), lids.lower, 1e-3, 'the lower lid, rad');
  const axis = /vec3 k = vec3\( - ([\d.]+), ([\d.]+), side > 0\.0 \? ([\d.]+)/.exec(vertexShader);
  [-axis[1], Number(axis[2]), Number(axis[3])].forEach((x, k) => near(META.lidAxis[k], x, 1e-4, 'the line through the corners of the eye'));
  assert.deepEqual(META.eyes.C.map((x) => +x.toFixed(4)), META.eye.map((x) => +x.toFixed(4)), 'about the middle of the ball');
  eyes.release();
});

test('where she is small in the picture her bare parts are drawn with fewer triangles, which keep to their shape', (ctx) => {
  const skeleton = createSkeleton();
  const figure = createFigure({ skeleton, tier: 'low' });
  const dress = drain(dressSteps({ figure, tier: 'low', head: { file: FILE, meta: META }, rooms: [100, 100] }));
  const renderer = { getCurrentViewport: (v) => v.set(0, 0, 800, 800) };
  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 100);
  figure.group.updateMatrixWorld(true);
  const head = new THREE.Vector3().setFromMatrixPosition(figure.bones[skeleton.index.head].matrixWorld);
  // from how far an eye spacing is so many pixels
  const see = (mesh, pixels) => {
    camera.position.set(head.x + (0.5 * camera.projectionMatrix.elements[5] * 800 * HEAD.unit) / pixels, head.y, head.z);
    camera.lookAt(head);
    camera.updateMatrixWorld();
    mesh.onBeforeRender(renderer, null, camera, mesh.geometry, mesh.material, null);
    return mesh.geometry.drawRange;
  };
  const { eyes } = dress.look.eyes;
  let few = 0;
  for (const mesh of [dress.skull, dress.look.face.mesh, ...eyes.flatMap((e) => [e.mesh, e.rim])]) {
    const { geometry } = mesh;
    const [own, less] = geometry.userData.sets;
    few += less;
    assert.equal(geometry.index.count, (own + less) * 3, mesh.name);
    assert.deepEqual({ ...see(mesh, HEAD.small * 1.05) }, { start: 0, count: own * 3 }, `${mesh.name} near`);
    assert.deepEqual({ ...see(mesh, HEAD.small * 0.95) }, { start: own * 3, count: less * 3 }, `${mesh.name} far`);
    const { start, count } = see(mesh, HEAD.tiny * 0.95);
    if (mesh.name.startsWith('lids')) assert.ok(start > geometry.index.count, 'no call for a rim thinner than a pixel');
    else assert.deepEqual({ start, count }, { start: own * 3, count: less * 3 }, `${mesh.name} very far`);
    assert.ok(less > 20 && less < own * 0.4, `${mesh.name}: ${less} of ${own} triangles`);
    // the box round them hardly shrinks, and no triangle joins two parts
    const P = geometry.attributes.position;
    const kind = geometry.attributes.faceKind;
    const box = [0, own * 3].map((from) => {
      const b = new THREE.Box3();
      const v = new THREE.Vector3();
      for (let k = from; k < from + (from ? less : own) * 3; k++) b.expandByPoint(v.fromBufferAttribute(P, geometry.index.getX(k)));
      return b;
    });
    const wide = box[0].getSize(new THREE.Vector3()).length();
    for (const end of ['min', 'max']) assert.ok(box[0][end].distanceTo(box[1][end]) < wide * 0.05, `${mesh.name}: ${end} off by ${box[0][end].distanceTo(box[1][end])} of ${wide}`);
    // her mouth stays open: no triangle of the skin spans from the skull's lip to the jaw's
    if (mesh === dress.skull) {
      const jaw = geometry.attributes.skinWeight;
      const spans = (t) => {
        const share = [0, 1, 2].map((k) => jaw.getY(geometry.index.getX(t * 3 + k)));
        return Math.max(...share) - Math.min(...share) > 0.45;
      };
      const across = [0, own].map((from) => Array.from({ length: from ? less : own }, (_, t) => t + from).filter(spans).length);
      ctx.diagnostic(`${across[0]} triangles of the skin span the lips, ${across[1]} of the merged ones`);
      assert.ok(across[0] <= 4 && across[1] <= across[0], `${across[0]} triangles close her lips, ${across[1]} of the merged ones`);
    }
    if (kind) for (let t = 0; t < less; t++) assert.equal(new Set([0, 1, 2].map((k) => kind.getY(geometry.index.getX((own + t) * 3 + k)))).size, 1, 'teeth, tongue, lips and nose stay apart');
  }
  assert.ok(few < 7000, `${few} triangles in all`);
  dress.dispose();
  figure.dispose();
});

test('under trees her eyes and her mouth keep no more of the sun than the hair round them, the balls least', () => {
  const skeleton = createSkeleton();
  const figure = createFigure({ skeleton, tier: 'low' });
  const look = drain(expressionSteps({ file: FILE, meta: META, figure, strands: { uniforms: { uLids: { value: null } }, sun: new THREE.Vector3(), eye: new THREE.Vector3() } }));
  const kept = Object.fromEntries(look.materials.map((material) => [material.name, material.userData.shaded]));
  assert.deepEqual(Object.keys(kept).sort(), ['dogEye', 'dogFace', 'dogLids']);
  assert.equal(kept.dogFace, STRANDS.shaded);
  assert.equal(kept.dogLids, STRANDS.shaded);
  assert.ok(kept.dogEye > 0 && kept.dogEye < 0.5 * STRANDS.shaded, `${kept.dogEye}`);
  look.dispose();
  assert.equal(look.group.parent, null);
  figure.dispose();
});

test('her eyes give everything back', () => {
  const eyes = createEyes(META.eyes);
  const things = new Map();
  eyes.group.traverse((o) => { if (o.isMesh) things.set(o.geometry, `geometry of ${o.name}`).set(o.material, `material of ${o.name}`); });
  for (const material of eyes.materials) for (const [name, u] of Object.entries(compiled(material).uniforms)) if (u.value && u.value.isTexture) things.set(u.value, name);
  const gone = heard([...things].map(([thing, name]) => [name, thing]));
  eyes.release();
  assert.deepEqual(gone.sort(), [...things.values()].sort());
});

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
const { EYE, createEyes, lidEdge, lidShare } = await import('../src/trail/dog/eyes.js');
const { FACE, createFace, readFace, smileOf } = await import('../src/trail/dog/face.js');
const { dressSteps } = await import('../src/trail/dog/dress.js');
const { expressionSteps } = await import('../src/trail/dog/expression.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { createPose, createSkeleton } = await import('../src/trail/dog/skeleton.js');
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

// Her mouth from far off in one direction (rad), as a small picture of how near things are. draw() lays triangles into it, over() tells how far a point
// stands out before them, and with about = 1 before what lies round it too. In the units of the file, eye spacings; each pixel is half a millimetre.
function looked(yaw, pitch) {
  const S = 200;
  const [ca, sa, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const axes = [[-sa, 0, ca], [-sb * ca, cb, -sb * sa], [cb * ca, sb, cb * sa]];
  const near = new Float32Array(S * S).fill(-9);
  const at = (p, i, [back, down] = [0, 0]) => {
    const d = [p[i * 3] / 8192 - back - 0.35, p[i * 3 + 1] / 8192 - down + 0.5, p[i * 3 + 2] / 8192];
    const [x, y, z] = axes.map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]);
    return [(x / 1.7 + 0.5) * S, (y / 1.7 + 0.5) * S, z];
  };
  const draw = (p, index, wanted) => {
    for (let t = 0; t < index.length; t += 3) {
      if (!wanted(index[t])) continue;
      const [a, b, c] = [0, 1, 2].map((k) => at(p, index[t + k]));
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-9) continue;
      const [x0, x1, y0, y1] = [0, 1].flatMap((k) => [Math.max(0, Math.ceil(Math.min(a[k], b[k], c[k]) - 0.5)), Math.min(S - 1, Math.floor(Math.max(a[k], b[k], c[k]) - 0.5))]);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / area;
        const v = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) near[y * S + x] = Math.max(near[y * S + x], a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
      }
    }
  };
  const over = (p, i, sunk, about = 0) => {
    const [x, y, z] = at(p, i, sunk);
    if (x < about || y < about || x >= S - about || y >= S - about) return 0;
    let most = -9;
    for (let v = -about; v <= about; v++) for (let u = -about; u <= about; u++) most = Math.max(most, near[(Math.floor(y) + v) * S + Math.floor(x) + u]);
    return z - most;
  };
  return { draw, over };
}

test('her mouth shut shows nothing of its inside, from no side', () => {
  const { parts } = readFace(FILE.extra);
  const { skin } = FILE;
  for (const [yaw, pitch] of [[0, 0], [35, 0], [-35, 0], [75, 0], [-75, 0], [0, 30], [0, -35], [40, -35], [-40, -35], [0, -60]]) {
    const view = looked((yaw * Math.PI) / 180, (pitch * Math.PI) / 180);
    view.draw(skin.position, skin.index, () => true);
    view.draw(parts.position, parts.index, (i) => parts.kind[i] === 3);
    // her lips lie behind the skin as long: between thin hair they would show as black specks
    for (let i = 0; i < parts.count; i++) if (parts.kind[i] === 0) {
      const out = view.over(parts.position, i, [0, 0], 1);
      assert.ok(out < 0.012, `from ${yaw}, ${pitch}: a lip stands out by ${out} at ${[0, 1, 2].map((k) => (parts.position[i * 3 + k] / 8192).toFixed(3))}`);
    }
    view.draw(parts.position, parts.index, (i) => parts.kind[i] === 0);
    for (let i = 0; i < parts.count; i++) if (parts.kind[i] === 1 || parts.kind[i] === 2) {
      // shut, the lower teeth stand lower in the jaw and farther back: face.js, facePose
      const out = view.over(parts.position, i, FACE.sunk.slice(0, 2).map((v) => (parts.kind[i] === 2 ? (v * parts.share[i]) / 255 : 0)));
      // the short hairs of her lips hide what stands out less than half a millimetre
      assert.ok(out < 0.008, `from ${yaw}, ${pitch}: ${parts.kind[i] === 1 ? 'her tongue' : 'a tooth'} stands out by ${out} at ${[0, 1, 2].map((k) => (parts.position[i * 3 + k] / 8192).toFixed(3))}`);
    }
  }
});

test('each point of her nose knows how far it is from where her hair begins', () => {
  const { parts } = readFace(FILE.extra);
  const nose = Array.from({ length: parts.count }, (_, i) => i).filter((i) => parts.kind[i] === 3);
  const way = (i) => (parts.light[1][i] / 255) * 0.2 - 0.08; // as face.js unpacks it
  const place = (i) => [0, 1, 2].map((k) => parts.position[i * 3 + k] / 8192);
  // the ground goes on under the hair, and between the nostrils she is bare
  const under = nose.filter((i) => way(i) < -0.02);
  assert.ok(under.length > 100, `${under.length} points under the hair`);
  const tip = nose.reduce((a, b) => (place(a)[0] > place(b)[0] ? a : b));
  assert.ok(way(tip) > 0.1, `${way(tip)} at the tip of her nose`);
  // along an edge it grows by no more than the edge is long, but where two borders are as near
  let edges = 0;
  let steep = 0;
  for (let t = 0; t < parts.index.length; t += 3) if (parts.kind[parts.index[t]] === 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [parts.index[t + k], parts.index[t + ((k + 1) % 3)]];
    const [p, q] = [place(a), place(b)];
    edges += 1;
    if (Math.abs(way(a) - way(b)) > 1.1 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) + 0.0016) steep += 1;
  }
  assert.ok(steep < 0.01 * edges, `${steep} of ${edges} edges`);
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
    const look = by[name].geometry.attributes.eyeLook;
    for (let i = 0; i < array.length; i += 3) {
      assert.ok(array[i + 2] * side > 0, `${name}: a corner on the other side`);
      if (look.getY(i / 3) === 0 && look.getZ(i / 3) === 9) continue; // the walls behind the eyes
      const far = Math.hypot(array[i] - right.x, array[i + 1] - right.y, array[i + 2] - side * right.z);
      assert.ok(far > META.eyeRadius * 0.8 && far < META.eyeRadius * 2.6, `${name}: ${far.toFixed(3)} from the middle of the ball`);
    }
  }
  eyes.release();
});

test('nobody sees through her head beside her eyes: behind each inner corner stands a wall', () => {
  const eyes = createEyes(META.eyes);
  eyes.group.updateMatrixWorld(true);
  const lids = ['lidsR', 'lidsL'].map((name) => eyes.group.getObjectByName(name));
  const ray = new THREE.Raycaster();
  let through = 0;
  // from both sides, from before her to square to her, from below and from above, past the corner where her skin is open
  // (higher on the bridge, at 0.2, 0.04, her own skin stands before the look: the walls are lower there on purpose, or they draw a line through her thin hair)
  for (const side of [1, -1]) for (let turn = 55; turn <= 92; turn += 6) for (let high = -8; high <= 64; high += 9) for (const [x, y, z] of [[0.12, 0.05, 0.3], [0.16, 0.0, 0.3], [0.2, 0.0, 0.3], [0.14, -0.06, 0.3], [0.27, -0.05, 0.37]]) {
    const [a, b] = [(turn * Math.PI) / 180, (high * Math.PI) / 180];
    const from = new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b), side * Math.sin(a) * Math.cos(b));
    const at = new THREE.Vector3(x, y, side * z);
    ray.set(at.clone().addScaledVector(from, 5), from.clone().negate());
    if (!ray.intersectObjects(lids, false).some((hit) => hit.distance > 4.7)) through++;
  }
  assert.equal(through, 0, `${through} looks go through her head`);
  // nor from before her over a lid that has gone down: there stands the wall behind the ball
  let over = 0;
  for (const side of [1, -1]) for (let turn = -20; turn <= 40; turn += 10) for (const y of [0.13, 0.16, 0.2]) {
    const a = (turn * Math.PI) / 180;
    const from = new THREE.Vector3(Math.cos(a), 0, side * Math.sin(a));
    ray.set(new THREE.Vector3(0.05, y, side * 0.4).addScaledVector(from, 5), from.clone().negate());
    if (!ray.intersectObjects(lids, false).some((hit) => hit.distance > 5.15)) over++;
  }
  assert.equal(over, 0, `${over} looks go over her lids and through her head`);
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

test('the lens her eyes are seen through comes out of the matrix they are drawn with, not from a frame ago', () => {
  const eyes = createEyes(META.eyes);
  const { uniforms, vertexShader } = compiled(eyes.eyes[0].material);
  assert.ok(/vBallView = [^;]*modelViewMatrix/.test(vertexShader));
  assert.ok(!Object.keys(uniforms).some((name) => /camera/i.test(name)), 'when the picture cuts to another place a lens told beforehand is the old one');
  eyes.release();
});

test('at rest the upper lids lie on the iris; glad she looks out of narrow eyes under level lids, and the lower ones come up to meet them', (ctx) => {
  const eyes = createEyes(META.eyes);
  // over the middle of the pupil: how much of the iris each lid covers, seen from before it
  const high = (own, upper, u) => lidEdge(own, u, true) - upper * (1 + EYE.lean * (2 * u - 1) * (1 - upper)) * lidShare(own, u)[0] * EYE.shut[0];
  const covered = (own, [upper, lower], pitch) => {
    const u = (own.sight[0] - own.corner[0]) / (own.corner[2] - own.corner[0]);
    const b = lidShare(own, u)[1];
    const low = lidEdge(own, u, false) + lower * b * EYE.shut[1];
    const at = (deg) => (Math.hypot(EYE.cornea, EYE.centre) * Math.sin(((deg - pitch) * Math.PI) / 180)) / (2 * EYE.cornea);
    return [0.5 - at(high(own, upper, u)), 0.5 + at(low)];
  };
  const look = (soft, pitch = 0) => {
    eyes.update({ soft, gaze: [0, (pitch * Math.PI) / 180] });
    const { x, y, z, w } = eyes.shut;
    return [covered(META.eyes.right, [x, y], pitch), covered(META.eyes.left, [z, w], pitch)];
  };
  for (const [k, side] of ['right', 'left'].entries()) {
    for (const pitch of [-10, 0, 10]) {
      const [over] = look(0.25, pitch)[k];
      assert.ok(over > 0.06 && over < 0.24, `looking ${pitch} degrees up the lid covers ${over.toFixed(2)} of her ${side} iris`);
    }
    const [rest, glad] = [look(0.2)[k], look(0.85)[k]];
    ctx.diagnostic(`${side}: at rest ${rest.map((x) => x.toFixed(2))} of the iris under the lids, glad ${glad.map((x) => x.toFixed(2))}`);
    assert.ok(glad[0] + glad[1] > rest[0] + rest[1] + 0.15, `her ${side} eye narrows`);
    // as she looks when she pants: the upper lid far down on the iris, the lower one pushed up a little, no more than two thirds of the eye left open
    assert.ok(glad[0] > 0.28 && glad[0] < 0.45, `her ${side} upper lid lies on ${glad[0].toFixed(2)} of the iris`);
    assert.ok(glad[1] - rest[1] > 0.05, `her ${side} cheek comes up with it`);
    assert.ok(1 - glad[0] - glad[1] < 0.7 * (1 - rest[0] - rest[1]), `her ${side} eye is far narrower than at rest`);
    assert.ok(glad[0] + glad[1] < 0.65, `and still sees: ${glad}`);
  }
  // a lid that slants down to the temple makes a narrow eye sly, one that slants to the nose makes it cross; hers runs level over the pupil
  eyes.update({ soft: 0.9, gaze: [0, (3 * Math.PI) / 180] });
  const { x, z } = eyes.shut;
  for (const [side, own, upper] of [['right', META.eyes.right, x], ['left', META.eyes.left, z]]) {
    const mid = (own.sight[0] - own.corner[0]) / (own.corner[2] - own.corner[0]);
    const slant = high(own, upper, mid - 0.14) - high(own, upper, mid + 0.14);
    ctx.diagnostic(`${side}: the edge of the narrow eye's upper lid falls by ${slant.toFixed(1)} degrees from the nose's side of the pupil to the temple's`);
    assert.ok(Math.abs(slant) < 8, `her ${side} upper lid slants by ${slant}`);
  }
  eyes.release();
});

test('panting she looks out of narrow soft eyes, soon and for a while after, and her lids keep still while her jaw goes up and down', (ctx) => {
  const skeleton = createSkeleton();
  const figure = createFigure({ skeleton, tier: 'low' });
  const strands = { uniforms: { uLids: { value: null }, uBrow: { value: [new THREE.Vector4(), new THREE.Vector4()] } }, sun: new THREE.Vector3(), eye: new THREE.Vector3() };
  const look = drain(expressionSteps({ file: FILE, meta: META, figure, strands }));
  const out = createPose(skeleton);
  const soft = [];
  const { update } = look.eyes;
  look.eyes.update = (told) => { soft.push(told.soft); update(told); };
  const H = 1 / 60;
  let t = 0;
  const live = (s, jaw) => {
    soft.length = 0;
    for (let i = 0; i < s / H; i++, t += H) {
      look.pose(out, jaw(t), H, [30, 1, 0], 'trail');
      const up = strands.uniforms.uBrow.value[1].w;
      // panting glad it goes up farther than a raised brow does
      assert.ok(up >= 0 && up <= 2.5, `her brow ${up} of its way up`);
    }
    return soft.reduce((a, b) => a + b, 0) / soft.length;
  };
  const rest = live(6, () => 0);
  assert.ok(rest > 0.08 && rest < 0.35, `at rest ${rest}`);
  const pant = (time) => 0.5 + 0.09 * Math.sin(time * 2 * Math.PI * 3.4);
  live(1.5, pant);
  const glad = live(4, pant);
  ctx.diagnostic(`how soft she looks: ${rest.toFixed(2)} at rest, ${glad.toFixed(2)} panting`);
  assert.ok(glad > 0.6 && glad < 0.9, `panting ${glad}`);
  const quick = Math.max(...soft.slice(1).map((x, i) => Math.abs(x - soft[i])));
  assert.ok(quick < 0.06, `her lids tremble by ${quick} a frame`);
  const after = live(0.5, () => 0);
  assert.ok(after > 0.45 * glad && after > rest + 0.1, `the look stays a little when her mouth shuts: ${after}`);
  live(4, () => 0);
  assert.ok(live(2, () => 0) < 0.4, 'and goes');
  // glad with her mouth shut: softer than at rest, not as narrow as panting, and with her brow up
  out.face[3] = 1;
  const quiet = live(2, () => 0);
  ctx.diagnostic(`glad with her mouth shut ${quiet.toFixed(2)}`);
  assert.ok(quiet > rest + 0.1 && quiet < glad - 0.1, `glad with her mouth shut ${quiet}`);
  assert.ok(strands.uniforms.uBrow.value[1].w > 0.7, 'her brow goes up with it');
  look.dispose();
  figure.dispose();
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

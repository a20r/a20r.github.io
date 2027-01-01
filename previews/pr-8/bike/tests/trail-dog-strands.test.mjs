// Fiona's coat of strands: the file of her head is read as it was written, a strand falls on the picture where the renderer it was fitted with puts it,
// the farthest strand is drawn first, fewer strands cover what all of them cover, she keeps to the room a frame leaves her, her lids turn by what
// eyes.js says, her smile draws the skin along with its hair, the neck of the figure meets the fitted head, the collar lies half buried in her hair,
// the hair of her chest lies in waves and wears the marks of her coat, and dressing her leaves nothing unset and lets everything go again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';
import { gzipSync } from 'node:zlib';

// the dog imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const THREE = await import('three');
const { POSES, createPose, createSkeleton, restWorld, setPose } = await import('../src/trail/dog/skeleton.js');
const { ATLAS, SURFACES } = await import('../src/trail/dog/atlas.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { FUR, REGIONS } = await import('../src/trail/dog/fur.js');
const { COLLAR, LIN, PART, coatAt, coatLayers, bandRing, compileCoat, coverOf } = await import('../src/trail/dog/shape.js');
const { HEAD, jawTurn, lengthOf, lidsOf, loadHead, octIn, octOut, parseHead, placeStrands, skinOf, unpack, widthOf } = await import('../src/trail/dog/strand-head.js');
const { COAT, growSteps, neckSteps } = await import('../src/trail/dog/strand-coat.js');
const { STRANDS, createPool, createSorter, groupByBone, levelAt, packStrand, project, shareAt } = await import('../src/trail/dog/strands.js');
const { dressSteps } = await import('../src/trail/dog/dress.js');
const { expressionSteps } = await import('../src/trail/dog/expression.js');
const { FACE, jawOf, smileOf } = await import('../src/trail/dog/face.js');

const DOG = new URL('../src/trail/dog/', import.meta.url);
const SLICE_MS = 12; // the trail's pacer lets a step run this long
const skeleton = createSkeleton();
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} for ${b}`);
const finite = (a) => a.every((x) => x - x === 0);
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

// A strand file by hand: strands and a skin of numbers that are told apart, each block padded to four bytes.
function written({ kind = 3, count = 5, vertices = 5, triangles = 3, extra = null } = {}) {
  const parts = [];
  const add = (Type, list) => {
    const block = Type.from(list);
    const bytes = new Uint8Array(block.buffer);
    parts.push(bytes, new Uint8Array((4 - (bytes.length % 4)) % 4).fill(99));
  };
  const run = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  add(Uint8Array, [...`STR${kind}`].map((c) => c.charCodeAt(0)));
  add(Uint32Array, [count, vertices, triangles]);
  add(Int16Array, run(count * 3, (i) => i * 100 - 500));
  add(Int8Array, run(count * 2, (i) => i * 9 - 40));
  add(Int8Array, run(count * 2, (i) => 40 - i * 9));
  add(Uint8Array, run(count, (i) => 10 + i));
  add(Uint8Array, run(count, (i) => 20 + i));
  add(Uint8Array, run(count, (i) => 30 + i));
  add(Uint8Array, run(count * 3, (i) => 40 + i));
  add(Int8Array, run(count, (i) => i - 2));
  add(Uint8Array, run(count, (i) => 60 + i));
  add(Int8Array, run(count * 3, (i) => i - 7));
  if (kind > 1) {
    add(Int8Array, run(count, (i) => 2 - i));
    add(Uint8Array, run(count, (i) => 70 + i));
  }
  add(Int16Array, run(vertices * 3, (i) => i * 50));
  add(Uint8Array, run(vertices * 3, (i) => 80 + i));
  add(Int8Array, run(vertices, (i) => 3 - i));
  add(Uint8Array, run(vertices, (i) => 90 + i));
  if (kind > 2) add(Int8Array, run(vertices * 3, (i) => 9 - i));
  add(Uint16Array, run(triangles * 3, (i) => i % vertices));
  if (extra) parts.push(extra);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const HEAD_FILE = parseHead(await unpack(readFileSync(new URL(HEAD.file, DOG))));
const HEAD_META = JSON.parse(readFileSync(new URL(HEAD.meta, DOG), 'utf8'));

// What do() returns and how long it took (ms): by the clock or by the work of this process, the less of the two, since the clock runs on while
// another process has the machine.
function timed(does) {
  const work = process.cpuUsage();
  const start = performance.now();
  const out = does();
  const clock = performance.now() - start;
  const { user, system } = process.cpuUsage(work);
  return [out, Math.min(clock, (user + system) / 1000)];
}

// Dresses a new figure and keeps what the steps said on the way.
function dressed({ tier = 'low', head = { file: HEAD_FILE, meta: HEAD_META }, rooms = null } = {}) {
  const figure = createFigure({ skeleton, tier, outline: true });
  const before = figure.counts.triangles;
  const it = dressSteps({ figure, tier, head, rooms, seed: 3 });
  const said = [];
  let longest = 0;
  for (;;) {
    const [r, took] = timed(() => it.next());
    longest = Math.max(longest, took);
    if (r.done) return { figure, dress: r.value, said, longest, before };
    said.push(r.value);
  }
}
const low = dressed();

// All the steps of a part, in one go.
function drain(it) {
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// Her neck fitted to her head on a figure of its own, and the coat the page grows on it on a tier, strand by strand: all of them or those to keep.
// tied: how much of one goes with the neck's bone.
function regrown(tier = 'low', keep = () => true, seed = 3) {
  const figure = createFigure({ skeleton, tier });
  const own = figure.mesh.geometry.attributes.position.array.slice();
  const skin = tier === 'low' ? low.dress.skin : skinOf(HEAD_FILE, HEAD_META, skeleton, tier);
  const neck = drain(neckSteps(figure, skin));
  const strands = [];
  const put = (i, s) => {
    if (!keep(s)) return;
    const tied = s.si.reduce((sum, bone, k) => sum + (bone === skeleton.index.neck ? s.sw[k] : 0), 0);
    strands.push({ p: [...s.p], d: [...s.d], n: [...s.n], uv: [...s.uv], colour: [...s.colour], length: s.length, width: s.width, opacity: s.opacity, band: s.band, held: s.held, one: s.one, shade: s.shade, gloss: s.gloss, tied, si: [...s.si], sw: [...s.sw] });
  };
  const { locks } = drain(growSteps({ figure, neck, room: STRANDS.coat[tier], seed, put }));
  const place = neck.attributes.position[0];
  const look = neck.attributes.dogLook[0];
  figure.dispose();
  return { own, neck, skin, strands, locks, place, look };
}
const coat = regrown();
const dense = regrown('desktop');
const phone = regrown('phone', (s) => s.band !== 0);
const collars = { low: coat, phone, desktop: dense };
const ring = bandRing(skeleton);
// a place by the collar: how high along the neck, how far toward the throat, and how far out as a share of the band there
const byRing = (x, y, z) => {
  const high = (x - ring.c[0]) * ring.a[0] + (y - ring.c[1]) * ring.a[1];
  const front = (x - ring.c[0]) * ring.b[0] + (y - ring.c[1]) * ring.b[1];
  const wider = COAT.collar.wider * high;
  return { high, front, out: Math.hypot(front / (COLLAR.rx - wider), z / (COLLAR.rz - wider)) };
};
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const painted = (s) => s.uv[0] === ATLAS.none[0] && s.uv[1] === ATLAS.none[1];
const linear = (byte) => (byte / 255 <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4);
const middleOf = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];

test('a strand file is read as it was written: every block in its place, all three kinds, and what follows the last block handed on', async () => {
  const extra = Uint8Array.from([1, 2, 3, 4, 5]);
  const f = parseHead(written({ extra }));
  assert.equal(f.version, 3);
  assert.equal(f.count, 5);
  assert.deepEqual(Array.from(f.position).slice(-2), [800, 900]);
  assert.deepEqual([f.direction[9], f.normal[9]], [41, -41]);
  assert.deepEqual([f.length[4], f.width[4], f.opacity[4], f.colour[14], f.ear[4], f.jaw[4], f.smile[14], f.lid[4], f.gloss[4]], [14, 24, 34, 54, 2, 64, 7, -2, 74]);
  assert.deepEqual([f.skin.vertices, f.skin.triangles], [5, 3]);
  assert.deepEqual([f.skin.position[14], f.skin.colour[14], f.skin.ear[4], f.skin.jaw[4], f.skin.smile[14], f.skin.index[8]], [700, 94, -1, 94, -5, 3]);
  assert.deepEqual(Array.from(f.extra), [1, 2, 3, 4, 5], 'the rest belongs to face.js');
  const two = parseHead(written({ kind: 2 }));
  assert.equal(two.version, 2);
  assert.deepEqual([two.lid[4], two.gloss[4], two.skin.smile, two.skin.index[8], two.extra], [-2, 74, null, 3, null], 'the skin has no smile of its own yet');
  const one = parseHead(written({ kind: 1 }));
  assert.equal(one.version, 1);
  assert.deepEqual([one.lid, one.gloss, one.skin.smile, one.extra], [null, null, null, null]);
  assert.equal(one.skin.index[8], 3);
  // at an odd place in its buffer, and gzipped
  const raw = written();
  const shifted = new Uint8Array(raw.length + 1);
  shifted.set(raw, 1);
  assert.deepEqual(Array.from(parseHead(shifted.subarray(1)).position), Array.from(f.position));
  assert.deepEqual(Array.from(await unpack(new Uint8Array(gzipSync(raw)))), Array.from(raw));
  assert.equal(await unpack(raw), raw, 'a raw file is passed through');
  // a file that is none is refused
  assert.throws(() => parseHead(raw.subarray(0, raw.length - 24)), /cut short/);
  assert.throws(() => parseHead(raw.subarray(0, 8)), /too short/);
  assert.throws(() => parseHead(new Uint8Array(64).fill(65)), /unknown kind/);
  assert.equal(await loadHead(), null, 'without a page there is nothing to fetch, and she keeps the modelled head');
});

test('directions keep their way through the two numbers they are stored in', () => {
  const v = [0, 0, 0];
  const e = [0, 0];
  for (let k = 0; k < 2000; k++) {
    const d = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const l = Math.hypot(...d) || 1;
    octIn(d[0], d[1], d[2], e);
    assert.ok(Math.abs(e[0]) <= 1 && Math.abs(e[1]) <= 1);
    octOut(e[0], e[1], v);
    for (let i = 0; i < 3; i++) near(v[i], d[i] / l, 1e-9, 'a direction');
    // in bytes, as the file and the texture hold it
    octOut(Math.round(e[0] * 127) / 127, Math.round(e[1] * 127) / 127, v);
    assert.ok((v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l > 0.9998, 'within a degree or so');
  }
});

test('a strand falls on the picture where the renderer that fitted it puts it', () => {
  // place (m, from the lens), direction, length and width (sigmas, m), focal lengths (px) and what that renderer made of them with a filter of 0.25 px²:
  // the variances of the ellipse, the share of the opacity that is left, the middle
  const cases = [
    [[0.183, 0.1848, 1.273], [0.345673031, 0.934010083, 0.090196008], 0.00549, 0.000236, 907.3, 925.4, [1.970525, 4.776412, 13.762975, 0.3179427, 130.42883, 134.339293]],
    [[0.0914, -0.1593, 1.1524], [0.676039888, 0.085721986, -0.731861879], 0.00532, 0.000594, 2288.7, 2248.5, [61.057774, -1.243005, 1.644287, 0.917636, 181.523065, -310.817468]],
    [[0.0334, -0.1371, 1.8195], [-0.53720423, 0.37334116, 0.756325323], 0.0035, 0.000916, 2718.8, 2666.4, [9.86181, -5.928288, 6.600242, 0.9298681, 49.908173, -200.914229]],
    [[0.1245, -0.2993, 1.255], [-0.26215203, -0.902668105, -0.34127204], 0.00987, 0.000453, 1127.9, 1136.9, [4.50972, 17.77654, 77.681071, 0.6348358, 111.891275, -271.134797]],
    [[-0.0309, 0.1794, 0.8533], [0.239696062, -0.970411252, 0.029117008], 0.00657, 0.000389, 832, 846.4, [2.764238, -9.781479, 40.763233, 0.6030257, -30.128677, 177.949326]],
    [[-0.2485, 0.207, 1.0518], [-0.772491253, -0.232871076, -0.590786193], 0.00712, 0.000392, 2431.1, 2448.1, [225.731645, 28.877597, 4.837241, 0.8813769, -574.375689, 481.799487]],
    [[0.1105, -0.0217, 0.8328], [-0.049694984, 0.958299696, -0.281410911], 0.00799, 0.000501, 2556.8, 2525.5, [2.74901, -6.964547, 531.403061, 0.9515737, 339.248799, -65.806136]],
    [[-0.0657, 0.1788, 1.0707], [-0.48078801, 0.49791401, -0.721751015], 0.01191, 0.000779, 2579.5, 2543.7, [229.802485, -262.547071, 308.669174, 0.9658099, -158.282572, 424.781507]],
  ];
  const out = new Float64Array(6);
  for (const [p, d, length, width, fx, fy, want] of cases) {
    project(p, d, length, width, fx, fy, 0.25, out);
    want.forEach((x, k) => near(out[k], x, 2e-5 + 2e-6 * Math.abs(x), `number ${k} of the strand at ${p}`));
  }
  // the shader's lines are those of project(): the ellipse, the filter, the opacity
  const text = shaderOf(low.dress.strands).vertexShader;
  for (const line of ['float a = e * ax.x * ax.x + w2 * j.x * j.x * ( 1.0 + uv.x * uv.x );', 'float b = e * ax.x * ax.y + w2 * j.x * j.y * uv.x * uv.y;', 'a += 0.12', 'opacity *= sqrt( max( ownArea, 0.0 ) / area );']) assert.ok(text.includes(line), line);
});

// The program's texts as the renderer would get them.
function shaderOf(strands, toneMapping = THREE.ACESFilmicToneMapping) {
  const shader = { uniforms: { ...strands.material.uniforms }, vertexShader: strands.material.vertexShader, fragmentShader: strands.material.fragmentShader };
  strands.material.onBeforeCompile(shader, { toneMapping });
  return shader;
}

test('the farthest strand comes first, by the lens as each bone sees it; what lies past the share, behind her or outside the picture is left out', (ctx) => {
  const N = 60000;
  const BONES = 6;
  const pool = createPool(N, 10);
  pool.head.count = N;
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 3; k++) {
      pool.position[i * 3 + k] = rnd() - 0.5;
      pool.normal[i * 3 + k] = 0;
    }
    pool.bone[i] = Math.floor(rnd() * BONES);
    // a third of them face one way, the rest are never left out
    if (i % 3 === 0) pool.normal[i * 3] = 1;
  }
  const group = groupByBone(pool, pool.head, BONES);
  assert.equal(group.from[BONES], N);
  const seen = new Uint8Array(N);
  for (let b = 0; b < BONES; b++) for (let q = group.from[b]; q < group.from[b + 1]; q++) {
    const slot = group.slots[q];
    seen[slot]++;
    assert.equal(pool.bone[slot], b);
    assert.ok(q === group.from[b] || slot > group.slots[q - 1], 'the slots of a bone rise');
    for (let k = 0; k < 3; k++) assert.equal(group.place[q * 6 + k], pool.position[slot * 3 + k]);
  }
  assert.ok(seen.every((n) => n === 1), 'every strand is in one group, once');

  const view = { eye: new Float32Array(BONES * 3), turn: new Float32Array(BONES).fill(-0.2), seen: new Uint8Array(BONES).fill(1), near: 0, far: 0 };
  for (let b = 0; b < BONES; b++) view.eye.set([1.4 + 0.1 * b, 0.3, -0.2 * b], b * 3);
  view.seen[4] = 0;
  const distance = (slot) => {
    const e = pool.bone[slot] * 3;
    return Math.hypot(...[0, 1, 2].map((k) => view.eye[e + k] - pool.position[slot * 3 + k]));
  };
  let lo = Infinity;
  let hi = 0;
  for (let i = 0; i < N; i++) {
    lo = Math.min(lo, distance(i));
    hi = Math.max(hi, distance(i));
  }
  view.near = lo;
  view.far = hi;
  const sort = createSorter(pool.capacity);
  const out = new Uint32Array(pool.capacity);
  const end = 41000;
  const n = sort([group, null], [end, 0], view, out);
  const want = [];
  for (let i = 0; i < end; i++) {
    const b = pool.bone[i];
    if (b === 4) continue;
    if (pool.normal[i * 3] * (view.eye[b * 3] - pool.position[i * 3]) < view.turn[b]) continue;
    want.push(i);
  }
  assert.equal(n, want.length);
  assert.deepEqual(Array.from(out.subarray(0, n)).sort((a, b) => a - b), want, 'the same strands, each once');
  let worst = 0;
  for (let k = 1; k < n; k++) worst = Math.max(worst, distance(out[k]) - distance(out[k - 1]));
  // one bucket of the squared distance
  const step = (hi * hi - lo * lo) / 16383 / (2 * lo);
  ctx.diagnostic(`a strand is drawn before one that is farther by at most ${(worst * 1000).toFixed(3)} mm, a bucket is ${(step * 1000).toFixed(3)} mm`);
  assert.ok(worst <= step * 1.01, `${worst} m out of order`);
  // nothing in view, nothing drawn
  view.seen.fill(0);
  assert.equal(sort([group, null], [end, 0], view, out), 0);
});

test('putting her strands in order is quick and allocates nothing', (ctx) => {
  const N = 180000;
  const BONES = 28;
  const pool = createPool(N, 10);
  pool.head.count = N;
  for (let i = 0; i < N * 3; i++) pool.position[i] = rnd() * 0.6 - 0.3;
  for (let i = 0; i < N; i++) pool.bone[i] = Math.floor(rnd() * BONES);
  const group = groupByBone(pool, pool.head, BONES);
  const view = { eye: new Float32Array(BONES * 3).fill(1), turn: new Float32Array(BONES).fill(-1), seen: new Uint8Array(BONES).fill(1), near: 1, far: 2.4 };
  const sort = createSorter(pool.capacity);
  const out = new Uint32Array(pool.capacity);
  const groups = [group, null];
  const ends = [N, 0];
  const times = [];
  for (let k = 0; k < 20; k++) sort(groups, ends, view, out);
  let bytes = Infinity;
  for (let k = 0; k < 40; k++) {
    const h = getHeapStatistics().used_heap_size;
    const t = performance.now();
    assert.equal(sort(groups, ends, view, out), N);
    times.push(performance.now() - t);
    const grown = getHeapStatistics().used_heap_size - h;
    if (grown >= 0) bytes = Math.min(bytes, grown);
  }
  times.sort((a, b) => a - b);
  ctx.diagnostic(`${N} strands: ${times[0].toFixed(2)} ms at best, ${times[20].toFixed(2)} ms in the middle, ${bytes} bytes`);
  assert.ok(times[0] < 6, `${times[0].toFixed(2)} ms at best`);
  assert.ok(bytes < 4096, `${bytes} bytes a sort`);
});

test('fewer strands cover what all of them cover, the last ones fade, and none is asked for that is not there', () => {
  const level = [0, 0, 0, 0];
  for (const n of [1, 40, 5000, 120000]) {
    for (const share of [0.02, 0.05, 0.3, 0.77, 0.86, 1]) {
      const [end, slope, area, drawn] = levelAt(n, share, level);
      assert.ok(drawn >= 1 && drawn <= n, `${drawn} of ${n}`);
      let sum = 0;
      let last = 2;
      for (let i = 0; i < drawn; i++) {
        const w = Math.min(1, Math.max(0, (end - i) * slope));
        assert.ok(w <= last, 'the weight never rises along the slots');
        last = w;
        sum += w;
      }
      if (n >= 5000) near((sum * area) / n, 1, 0.01, `the area ${n} strands cover at a share of ${share}`);
      assert.ok(area >= 1 - 1e-9);
    }
  }
  assert.deepEqual(levelAt(100, 0, level).slice(), [0, 0, 1, 0]);
  assert.deepEqual(levelAt(0, 1, level).slice(), [0, 0, 1, 0]);
  for (const kind of ['head', 'coat']) {
    const [full, least] = STRANDS.full[kind];
    assert.equal(shareAt(kind, full * 2), 1);
    assert.equal(shareAt(kind, 1), least);
    assert.ok(shareAt(kind, full / 2) === 0.5);
  }
});

test('what is packed for the shader is what was handed in, to the step of its bytes', () => {
  const pool = createPool(4, 4);
  const u = { p: [0.21, 0.37, -0.03], d: [0.6, -0.8, 0], n: [0, 0, 1], length: 0.0042, width: 0.0004, opacity: 0.7, colour: [10, 20, 30], si: [3, 9, 1, 0], sw: [0.2, 0.7, 0.1, 0], region: 4, sway: [0.004, 0.5], shade: 0.9, gloss: 0.25, uv: [0.4, 0.6] };
  packStrand(pool, 5, u);
  const w = pool.data.subarray(40, 48);
  near((w[0] & 65535) / 65535 - 0.5, 0.21, 1e-5, 'x');
  near((w[0] >>> 16) / 65535 - 0.5, 0.37, 1e-5, 'y');
  near((w[1] & 65535) / 65535 - 0.5, -0.03, 1e-5, 'z');
  near(0.0003 * 100 ** (((w[1] >>> 16) & 255) / 255), 0.0042, 0.0042 * 0.01, 'length');
  near(0.00005 * 60 ** ((w[1] >>> 24) / 255), 0.0004, 0.0004 * 0.01, 'width');
  assert.deepEqual([w[3] & 255, (w[3] >>> 8) & 255, (w[3] >>> 16) & 255, w[3] >>> 24], [10, 20, 30, 179]);
  // the heaviest bone first, the last one's share is what the others leave
  assert.deepEqual([w[4] & 255, (w[4] >>> 8) & 255, (w[4] >>> 16) & 255], [9, 3, 1]);
  assert.deepEqual([w[5] & 255, (w[5] >>> 8) & 255, (w[5] >>> 16) & 255, w[5] >>> 24], [179, 51, 26, 115]);
  near((w[6] & 65535) / 65535, 0.4, 1e-5, 'u');
  near((w[6] >>> 16) / 65535, 0.6, 1e-5, 'v');
  assert.equal(w[7] & 15, 4);
  assert.equal(w[7] & 16, 16, 'a strand of her body');
  // on which side of the collar it grows: neither, under it, over it
  assert.deepEqual([0, -1, 1].map((band) => (packStrand(pool, 6, { ...u, band }), pool.data[6 * 8 + 7] & 96)), [0, 32, 64]);
  assert.equal(pool.bone[5], 9);
  assert.deepEqual(Array.from(pool.normal.subarray(15, 18)), [0, 0, 1]);
  packStrand(pool, 1, { ...u, uv: null, smile: [0.001, 0, -0.002], lid: -0.5, long: true });
  const h = pool.data.subarray(8, 16);
  assert.equal(h[7] & 16, 0, 'a strand of her head');
  near(((h[6] >> 24) / 127), -0.5, 0.005, 'the lid');
  near((((h[6] << 24) >> 24) / 127) * 0.5 * HEAD.unit, 0.001, 0.0002, 'the smile');
  assert.deepEqual(Array.from(pool.normal.subarray(3, 6)), [0, 0, 0], 'long hair is never left out for facing away');
});

test('dressed on the low tier: inside its room, every number set, on her own bones, the modelled head gone', (ctx) => {
  const { figure, dress, said, longest, before } = low;
  const { pool } = dress.strands;
  assert.ok(said.every((x, i) => Number.isFinite(x) && x >= 0 && x <= 1 && (i === 0 || x >= said[i - 1])), 'the progress never falls');
  assert.ok(said.length > 100);
  ctx.diagnostic(`${pool.head.count} strands of the head, ${pool.coat.count} of the body, skin ${dress.skin.index.length / 3} triangles, body ${before} to ${figure.counts.triangles}, longest step ${longest.toFixed(1)} ms`);
  assert.equal(pool.head.count, Math.min(HEAD_FILE.count, STRANDS.head.low));
  assert.ok(pool.coat.count > STRANDS.coat.low * 0.8 && pool.coat.count <= STRANDS.coat.low);
  assert.ok(figure.counts.triangles < before * 0.7, 'the old head is cut off the figure');
  assert.equal(figure.mesh.geometry.index.count / 3, figure.counts.triangles);
  // her skin, that of the head with it, hides what is behind it, and is drawn over the shade on the ground (dog.js, order -1) and under the hair
  const skins = figure.group.children.filter((m) => m.material === figure.mesh.material);
  assert.equal(skins.length, 2);
  for (const m of skins) assert.ok(m.renderOrder > -1 && m.renderOrder < dress.strands.mesh.renderOrder && m.material.transparent && m.material.depthWrite && m.material.blending === THREE.NoBlending, m.name);
  const bones = skeleton.bones.length;
  const names = new Set();
  for (const g of dress.strands.groups) {
    assert.ok(finite(g.place), 'the places the sorting reads');
    for (let b = 0; b < bones; b++) if (g === dress.strands.groups[0] && g.from[b + 1] > g.from[b]) names.add(skeleton.bones[b].name);
  }
  assert.ok([...names].every((name) => /^(head|jaw|ear[12][LR])$/.test(name)), `the head hangs on ${[...names]}`);
  for (const kind of ['head', 'coat']) {
    const span = pool[kind];
    for (let i = span.start; i < span.start + span.count; i++) {
      const w = pool.data;
      const o = i * 8;
      for (let k = 0; k < 4; k++) assert.ok(((w[o + 4] >>> (8 * k)) & 255) < bones, 'a bone she has');
      assert.ok((w[o + 5] & 255) + ((w[o + 5] >>> 8) & 255) + ((w[o + 5] >>> 16) & 255) <= 257, 'shares of one whole');
      assert.ok((w[o + 7] & 15) < REGIONS.length);
      assert.equal((w[o + 7] & 16) !== 0, kind === 'coat');
      // 1/65535 of a metre from the edge of what can be said would be a strand that was clamped
      for (const x of [w[o] & 65535, w[o] >>> 16, w[o + 1] & 65535]) assert.ok(x > 0 && x < 65535, 'inside the space the numbers span');
    }
  }
  // the skin under the strands: whole triangles, shares that add up, no normal without a way
  const { skin } = dress;
  const n = skin.position.length / 3;
  assert.ok(skin.index.every((v) => v < n));
  // in the pose she is made in, a normal that turns with a part of the jaw is as long as it takes to be one long once the bones have moved it
  const { rest } = jawTurn(skeleton);
  const way = [0, 0, 0];
  for (let v = 0; v < n; v++) {
    near(skin.skinWeight[v * 4] + skin.skinWeight[v * 4 + 1] + skin.skinWeight[v * 4 + 2] + skin.skinWeight[v * 4 + 3], 1, 1e-5, 'the shares of a corner');
    for (let k = 0; k < 3; k++) way[k] = skin.normal[v * 3 + k];
    assert.equal(skin.skinIndex[v * 4 + 1], skeleton.index.jaw);
    rest(skin.skinWeight[v * 4 + 1], [0, 0, 0], null, way);
    near(Math.hypot(...way), 1, 1e-3, 'a normal');
  }
  assert.ok(finite(skin.position) && finite(skin.color) && finite(skin.rest) && finite(skin.cover));
  for (const name of ['position', 'normal', 'color', 'uv', 'skinIndex', 'skinWeight', 'dogLook', 'dogFlow']) {
    const a = figure.mesh.geometry.attributes[name];
    assert.equal(a.count, figure.mesh.geometry.attributes.position.count, name);
    assert.ok(finite(a.array), name);
  }
});

test('built in steps no longer than the pacer allows, but for the two calls that make her eyes and her face', (ctx) => {
  // the best of some builds: another process on the machine can hold one step up
  const calm = { file: { ...HEAD_FILE, extra: null }, meta: { ...HEAD_META, eyes: null } };
  let best = Infinity;
  for (let k = 0; k < 5 && best > SLICE_MS; k++) {
    const made = dressed({ tier: 'desktop', head: calm, rooms: [30000, 30000] });
    assert.equal(made.dress.look.group, null, 'a file without them gives her neither');
    best = Math.min(best, made.longest);
    made.dress.dispose();
    made.figure.dispose();
  }
  ctx.diagnostic(`longest step ${best.toFixed(1)} ms`);
  assert.ok(best < SLICE_MS, `a step of ${best.toFixed(1)} ms`);
  // eyes.js and face.js each work in one go, longer than a step may last: one frame each while she loads, and no more than that
  const figure = createFigure({ skeleton, tier: 'low' });
  const strands = { uniforms: { uLids: { value: null } }, sun: new THREE.Vector3(), eye: new THREE.Vector3() };
  const long = [Infinity, Infinity, Infinity];
  for (let k = 0; k < 4; k++) {
    const it = expressionSteps({ file: HEAD_FILE, meta: HEAD_META, figure, strands });
    let rest = 0;
    for (let part = 0; ; part++) {
      const [r, took] = timed(() => it.next());
      if (part < 2) long[part] = Math.min(long[part], took);
      else rest = Math.max(rest, took);
      if (r.done) {
        assert.ok(part > 2);
        r.value.dispose();
        break;
      }
    }
    long[2] = Math.min(long[2], rest);
  }
  ctx.diagnostic(`her eyes ${long[0].toFixed(1)} ms, her face ${long[1].toFixed(1)} ms, the longest step after them ${long[2].toFixed(1)} ms`);
  assert.ok(Math.max(long[0], long[1]) < 60, `${long.map((x) => x.toFixed(1))} ms in one go`);
  assert.ok(long[2] < SLICE_MS, `a step of ${long[2].toFixed(1)} ms`);
  figure.dispose();
});

test('the strands of her body grow out of her skin and take its colour from the place they grow at: the baked one, or the painted one where a mark lies over it', (ctx) => {
  const { pool } = low.dress.strands;
  // the skin she wears
  const UV = coat.neck.attributes.uv[0];
  const P = coat.place;
  const I = coat.neck.index;
  // the triangles by the cells of the atlas they lie in
  const CELLS = 64;
  const cells = Array.from({ length: CELLS * CELLS }, () => []);
  for (let t = 0; t < I.length / 3; t++) {
    const us = [0, 1, 2].map((k) => UV[I[t * 3 + k] * 2] * CELLS);
    const vs = [0, 1, 2].map((k) => UV[I[t * 3 + k] * 2 + 1] * CELLS);
    for (let y = Math.max(0, Math.floor(Math.min(...vs))); y <= Math.min(CELLS - 1, Math.floor(Math.max(...vs))); y++) for (let x = Math.max(0, Math.floor(Math.min(...us))); x <= Math.min(CELLS - 1, Math.floor(Math.max(...us))); x++) cells[y * CELLS + x].push(t);
  }
  const none = (ATLAS.none[0] + ATLAS.pad / ATLAS.base) / 2;
  let read = 0;
  let plain = 0;
  let lost = 0;
  let off = 0;
  let farthest = 0;
  const { start, count } = pool.coat;
  for (let i = start; i < start + count; i += 5) {
    const w = pool.data;
    const o = i * 8;
    const u = (w[o + 6] & 65535) / 65535;
    const v = (w[o + 6] >>> 16) / 65535;
    if (Math.max(u, v) < none) {
      plain++;
      continue;
    }
    const p = [(w[o] & 65535) / 65535 - 0.5, (w[o] >>> 16) / 65535 - 0.5, (w[o + 1] & 65535) / 65535 - 0.5];
    const length = 0.0003 * 100 ** (((w[o + 1] >>> 16) & 255) / 255);
    let least = Infinity;
    for (const t of cells[Math.min(CELLS - 1, Math.floor(v * CELLS)) * CELLS + Math.min(CELLS - 1, Math.floor(u * CELLS))]) {
      const [a, b, c] = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
      const det = (UV[b * 2] - UV[a * 2]) * (UV[c * 2 + 1] - UV[a * 2 + 1]) - (UV[c * 2] - UV[a * 2]) * (UV[b * 2 + 1] - UV[a * 2 + 1]);
      if (Math.abs(det) < 1e-12) continue;
      const s = ((u - UV[a * 2]) * (UV[c * 2 + 1] - UV[a * 2 + 1]) - (UV[c * 2] - UV[a * 2]) * (v - UV[a * 2 + 1])) / det;
      const r = ((UV[b * 2] - UV[a * 2]) * (v - UV[a * 2 + 1]) - (u - UV[a * 2]) * (UV[b * 2 + 1] - UV[a * 2 + 1])) / det;
      if (s < -0.02 || r < -0.02 || s + r > 1.02) continue;
      least = Math.min(least, Math.hypot(...[0, 1, 2].map((k) => P[a * 3 + k] * (1 - s - r) + P[b * 3 + k] * s + P[c * 3 + k] * r - p[k])));
    }
    if (least === Infinity) lost++;
    else {
      read++;
      // its middle stands off its root by half its length, four sigmas from end to end, or lies farther along a long hair, which is a chain of them
      if (least > 2.5 * length + 0.012) off++;
      farthest = Math.max(farthest, least);
    }
  }
  ctx.diagnostic(`${read} strands read the coat at their root, ${plain} keep the painted colour, ${lost} read outside every triangle, ${off} are far from where they read, the farthest ${(farthest * 1000).toFixed(0)} mm`);
  assert.ok(read > 600 && plain > read, 'the front half wears the baked coat, the rear half its own marks');
  assert.ok(lost / read < 0.01, `${lost} strands read where there is no skin`);
  assert.ok(off / read < 0.06, `${off} strands stand off the place they read`);
  assert.ok(farthest < 1.4 * Math.max(...COAT.locks.long), `one lies ${(farthest * 1000).toFixed(0)} mm from the place it reads`);
  // the painted ones: white where the marks are white and dark where they are dark, but for the hair that lies over a border
  const marks = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  let same = 0;
  let all = 0;
  for (const s of dense.strands) {
    if (!painted(s)) continue;
    const here = luma(coatAt(marks, ...s.p, PART.fur, out));
    if (here > 0.05 && here < 0.45) continue;
    all++;
    if (here > 0.2 === luma(s.colour.map(linear)) > 0.2) same++;
  }
  ctx.diagnostic(`${all} painted strands, ${(100 * same / all).toFixed(1)} % of them as light as the coat is where they lie`);
  assert.ok(all > 30000 && same / all > 0.9, `${same} of ${all}`);
});

test('a lens that stands still or only turns leaves the order alone; one that moves puts it right', () => {
  const { dress, figure } = low;
  const { strands } = dress;
  const pose = setPose(skeleton, POSES.stand, createPose(skeleton));
  figure.setPose(pose);
  figure.group.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const look = (x, y, z, up = 0.2) => {
    camera.position.set(x, y, z);
    camera.lookAt(0, up, 0);
    camera.updateMatrixWorld(true);
  };
  look(1.6, 0.5, 0.9);
  assert.equal(strands.aim(camera, 700, 700), true);
  const n = strands.state.drawn;
  assert.ok(n > 1000 && n <= strands.pool.head.count + strands.pool.coat.count);
  assert.equal(strands.uniforms.uCount.value, n);
  assert.equal(strands.geometry.instanceCount, Math.ceil(n / 64));
  assert.equal(strands.aim(camera, 700, 700), false, 'nothing moved');
  look(1.6, 0.5, 0.9, 0.23);
  assert.equal(strands.aim(camera, 700, 700), false, 'the lens only turned a little');
  look(1.6002, 0.5, 0.9);
  assert.equal(strands.aim(camera, 700, 700), false, 'a fifth of a millimetre');
  const was = strands.uniforms.uOrder.value;
  look(1.5, 0.6, 1);
  assert.equal(strands.aim(camera, 700, 700), true);
  assert.notEqual(strands.uniforms.uOrder.value, was, 'the order the graphics chip may still read is not written over');
  // farthest first, all of her
  const order = strands.uniforms.uOrder.value.image.data;
  const of = new Map();
  for (const g of strands.groups) for (let q = 0; q < g.slots.length; q++) of.set(g.slots[q], g.place.subarray(q * 6, q * 6 + 3));
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const bone = new Uint8Array(strands.pool.capacity);
  for (const g of strands.groups) for (let b = 0; b < skeleton.bones.length; b++) for (let q = g.from[b]; q < g.from[b + 1]; q++) bone[g.slots[q]] = b;
  let last = Infinity;
  for (let k = 0; k < strands.state.drawn; k += 1) {
    const slot = order[k];
    const b = bone[slot];
    p.fromArray(of.get(slot)).applyMatrix4(m.multiplyMatrices(figure.skeleton.bones[b].matrixWorld, figure.skeleton.boneInverses[b]));
    const d = p.distanceTo(camera.position);
    assert.ok(d < last + 0.0004, `strand ${k} is ${((d - last) * 1000).toFixed(2)} mm farther than the one before it`);
    last = Math.min(last, d);
  }
  // far away a few stand for all, near by all of them are there
  look(16, 5, 9);
  strands.aim(camera, 700, 700);
  const few = strands.state.drawn;
  assert.ok(few < n / 4, `${few} strands far away`);
  assert.ok(strands.uniforms.uHeadLevel.value.z > 4, 'each stands for several');
  strands.state.cap = 500;
  look(1.5, 0.6, 1);
  strands.aim(camera, 700, 700);
  assert.ok(strands.state.drawn <= 500 * (1 + STRANDS.fade) * (1 + STRANDS.spare) + 2, `${strands.state.drawn} strands under a cap of 500`);
  strands.state.cap = 0;
});

test('she takes what the frame has left: less at once, more little by little, never fewer than the least', () => {
  const { strands } = low.dress;
  const { state } = strands;
  strands.fit(100000);
  assert.equal(state.cap, 0, 'without a budget there is no cap');
  state.budget = 600000;
  strands.fit(300000);
  assert.equal(state.cap, 600000 - STRANDS.after - 300000, 'a triangle a strand');
  strands.fit(500000);
  assert.equal(state.cap, 600000 - STRANDS.after - 500000, 'at once');
  const tight = state.cap;
  strands.fit(300000);
  near(state.cap, tight * 1.03, 1e-6, 'a little more');
  for (let k = 0; k < 200; k++) strands.fit(300000);
  assert.ok(state.cap > 0.9 * 260000 && state.cap <= 260000, `${state.cap} in the end`);
  strands.fit(900000);
  assert.equal(state.cap, state.least);
  state.budget = state.cap = 0;
});

test('her lids turn about the line through the corners of the eye, by the shares eyes.js gives', () => {
  const meta = { eye: [-0.052, -0.012, 0.462], eyeRadius: 0.142, lidAxis: [-0.309017, 0, 0.951057], lidUpper: 1.46608, lidLower: 0.174533 };
  const lids = lidsOf(meta);
  near(lids.radius, 0.142 * HEAD.unit, 1e-9, 'radius');
  near(Math.hypot(...lids.axis), 1, 1e-9, 'axis');
  near(lids.centre[2], 0.462 * HEAD.unit, 1e-9, 'her right eye is on the right');
  assert.deepEqual([lids.upper, lids.lower], [1.46608, 0.174533]);
  assert.ok(finite(lidsOf(null).centre), 'a file without them has eyes that never shut');
  const { strands, eyes } = low.dress;
  assert.equal(strands.uniforms.uLids.value, eyes.shut, 'the shader reads the shares in the same instant');
  assert.ok(eyes.shut.isVector4 && eyes.group.isObject3D && Array.isArray(eyes.materials));
  const text = shaderOf(strands).vertexShader;
  assert.ok(text.includes('( p.z < 0.0 ? uLids.zw : uLids.xy ) * uLidTurn'), 'right upper, right lower, left upper, left lower');
  assert.ok(text.includes('more.w > 0.0 ? shut.x : shut.y'));
  // a pose tells her eyes how far the jaw hangs and how content she looks
  const told = [];
  const update = eyes.update;
  eyes.update = (x) => told.push({ ...x, blink: [...x.blink] });
  const pose = createPose(skeleton);
  if (pose.face) pose.face.set([0.6, 0, 0, 0.9]);
  low.dress.pose(pose);
  eyes.update = update;
  assert.equal(told.length, 1);
  assert.equal(told[0].gaze, null);
  if (pose.face) assert.deepEqual([told[0].blink.map((x) => +x.toFixed(3)), +told[0].soft.toFixed(3)], [[0.6, 0.6], 0.9]);
  near(told[0].light.length(), 1, 1e-6, 'the way to the sun');
  assert.ok(told[0].jaw >= 0 && Number.isFinite(told[0].camera.x));
});

test('one draw call, blended over what is there, lit by the scene; the trail hangs its shade on her and takes it off again', () => {
  const { strands } = low.dress;
  const { material, mesh } = strands;
  assert.equal(strands.materials.length, 1);
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert.equal(material.depthTest, true);
  assert.equal(material.lights && material.fog, true);
  assert.deepEqual([material.blending, material.blendSrc, material.blendDst, material.blendSrcAlpha, material.blendDstAlpha], [THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, THREE.ZeroFactor, THREE.OneFactor], 'the picture\'s own alpha stays');
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.skeleton, low.figure.skeleton, 'her own bones: no second rig');
  for (const tone of [THREE.ACESFilmicToneMapping, THREE.CustomToneMapping, THREE.NoToneMapping]) {
    const shader = shaderOf(strands, tone);
    for (const text of [shader.vertexShader, shader.fragmentShader]) assert.ok(!/NaN|undefined|Infinity|\[object/.test(text));
    assert.ok(!shader.vertexShader.includes('STRAND_FOG'), 'the scene\'s own fog');
    assert.ok(!shader.vertexShader.includes('trailSunAt( vec3'), 'no canopy in the studio');
  }
  const key = material.customProgramCacheKey();
  const version = material.version;
  const sun = { glsl: 'float trailSunAt( vec3 p ) { return 1.0; }', uniforms: { uTrailCookie: { value: null } } };
  const way = { value: new THREE.Vector3(0, 1, 0) };
  material.userData.takeSun(sun, 0.35, way);
  assert.ok(material.version > version);
  assert.notEqual(material.customProgramCacheKey(), key);
  const hung = shaderOf(strands, THREE.CustomToneMapping);
  assert.ok(hung.vertexShader.includes('float trailSunAt( vec3 p ) { return 1.0; }'));
  assert.equal(hung.uniforms.uTrailCookie, sun.uniforms.uTrailCookie);
  assert.equal(hung.uniforms.uTrailFogSun, way);
  near(hung.uniforms.uTrailFloor.value, 0.35 * STRANDS.shaded, 1e-9, 'the least sun she keeps');
  const again = material.version;
  material.userData.takeSun(sun, 0.35, way);
  assert.equal(material.version, again, 'hung already: no new program');
  material.userData.takeSun(null);
  assert.equal(material.customProgramCacheKey(), key);
  assert.deepEqual(material.defines, {});
});

test('without the file she grows strands on the modelled head, whole', () => {
  const { figure, dress, before } = dressed({ head: null, rooms: [0, 6000] });
  assert.equal(dress.skull, null);
  assert.equal(dress.eyes, null);
  assert.equal(figure.counts.triangles, before, 'nothing is cut off her');
  assert.equal(dress.strands.pool.head.count, 0);
  assert.ok(dress.strands.pool.coat.count > 4000);
  assert.equal(dress.calls, 1);
  assert.equal(dress.outlined(figure.outline), figure.outline);
  const pose = createPose(skeleton);
  figure.setPose(pose);
  dress.pose(pose);
  dress.dispose();
  figure.dispose();
});

test('release hands the renderer everything back and keeps her coat on; dispose takes it off her; a build given up leaves nothing', () => {
  const { figure, dress } = dressed({ rooms: [4000, 4000] });
  const { strands, skull, eyes, look } = dress;
  const joint = figure.bones[skeleton.index.head];
  assert.ok(strands.mesh.parent === figure.group && skull.parent === figure.group && eyes.group.parent === joint && look.face.mesh.parent === eyes.group);
  // one draw call for the strands, one for the skin of her head, one for every part of her face
  const parts = [];
  eyes.group.traverse((o) => { if (o.isMesh) parts.push(o); });
  assert.equal(dress.calls, 2 + parts.length);
  assert.deepEqual([...new Set(parts.map((o) => o.material))].sort((a, b) => a.id - b.id), look.materials.slice().sort((a, b) => a.id - b.id), 'the trail hangs its shade on every one of them');
  const gone = new Set();
  for (const thing of new Set(parts.flatMap((o) => [o.geometry, o.material]))) thing.addEventListener('dispose', () => gone.add(thing));
  const heard = [];
  for (const [name, thing] of [['geometry', strands.geometry], ['material', strands.material], ['strands', strands.pool.texture], ['order', strands.orders[0]], ['order 2', strands.orders[1]], ['skull', skull.geometry]]) thing.addEventListener('dispose', () => heard.push(name));
  dress.release();
  assert.deepEqual(heard.sort(), ['geometry', 'material', 'order', 'order 2', 'skull', 'strands']);
  assert.equal(gone.size, new Set(parts.flatMap((o) => [o.geometry, o.material])).size, 'her eyes and her face too');
  assert.ok(strands.mesh.parent === figure.group, 'she keeps it on');
  // the next draw sends everything again
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  camera.position.set(1.5, 0.5, 0.8);
  camera.lookAt(0, 0.2, 0);
  camera.updateMatrixWorld(true);
  figure.group.updateMatrixWorld(true);
  assert.equal(strands.aim(camera, 500, 500), true);
  assert.ok(strands.state.drawn > 500);
  dress.dispose();
  assert.equal(strands.mesh.parent, null);
  assert.equal(skull.parent, null);
  assert.equal(eyes.group.parent, null);
  figure.dispose();
  // given up at three places on the way
  for (const stop of [40, 150, 260]) {
    const f = createFigure({ skeleton, tier: 'low' });
    const children = f.group.children.length;
    const it = dressSteps({ figure: f, tier: 'low', head: { file: HEAD_FILE, meta: HEAD_META }, rooms: [40000, 4000] });
    for (let k = 0; k < stop; k++) assert.equal(it.next().done, false, `step ${k}`);
    it.return();
    assert.equal(f.group.children.length, children, `after ${stop} steps`);
    assert.equal(f.bones[skeleton.index.head].children.filter((o) => !o.isBone).length, 0);
    f.dispose();
  }
});

test('a file with more strands than there is room for: those that are taken cover what all of them cover', (ctx) => {
  const { pool } = low.dress.strands;
  assert.ok(HEAD_FILE.count > pool.head.count, 'the low tier takes a part of them');
  const own = HEAD.fit[1] / HEAD.fit[0] ** 2;
  let all = 0;
  for (let i = 0; i < HEAD_FILE.count; i++) all += Math.hypot(lengthOf(HEAD_FILE.length[i]), Math.sqrt(own)) * Math.hypot(widthOf(HEAD_FILE.width[i]), Math.sqrt(own)) * HEAD_FILE.opacity[i];
  let taken = 0;
  for (let i = pool.head.start; i < pool.head.start + pool.head.count; i++) {
    const w = pool.data[i * 8 + 1];
    taken += 0.0003 * 100 ** (((w >>> 16) & 255) / 255) * 0.00005 * 60 ** ((w >>> 24) / 255) * (pool.data[i * 8 + 3] >>> 24);
  }
  const share = taken / (all * HEAD.unit ** 2);
  ctx.diagnostic(`${pool.head.count} of ${HEAD_FILE.count} strands cover ${(share * 100).toFixed(1)} % of what all of them cover`);
  near(share, 1, 0.06, 'the area');
});

test('her smile draws the skin along with the hair on it, and the skin comes back to where it was', () => {
  const { dress, figure } = low;
  const { skin, skull, strands } = dress;
  const at = skull.geometry.attributes.position.array;
  const pose = createPose(skeleton);
  const jaw = skeleton.index.jaw * 4;
  const open = (angle) => {
    pose.q[jaw + 2] = -Math.sin(angle / 2);
    pose.q[jaw + 3] = Math.cos(angle / 2);
    figure.setPose(pose);
    dress.pose(pose);
  };
  open(skeleton.dims.jawOpen);
  const full = strands.uniforms.uMouth.value;
  near(full, smileOf(jawOf(skeleton.dims.jawOpen)), 1e-6, 'the hair takes the same share');
  near(full, 0.9, 0.1, 'most of her smile: her jaw hangs less far than the pose asks');
  let moved = 0;
  for (let v = 0; v < at.length; v += 3) {
    const far = Math.hypot(skin.smile[v], skin.smile[v + 1], skin.smile[v + 2]);
    if (far > HEAD.still) moved++;
    for (let k = v; k < v + 3; k++) near(at[k], skin.position[k] + (far > HEAD.still ? full * skin.smile[k] : 0), 1e-7, 'a corner of the smile');
    assert.ok(far < 0.036, `the smile takes a corner ${(far * 1000).toFixed(0)} mm`);
  }
  assert.ok(moved > 50 && moved < at.length / 3, `${moved} corners move`);
  open(skeleton.dims.jawOpen / 2);
  near(strands.uniforms.uMouth.value, smileOf(jawOf(skeleton.dims.jawOpen / 2)), 1e-6, 'half open');
  open(0);
  assert.equal(strands.uniforms.uMouth.value, 0);
  assert.deepEqual(at, skin.position, 'her mouth is shut: every corner is where it was');
});

test('her jaw hangs as far as the pose asks while she pants softly, and less and less far beyond', () => {
  let last = 0;
  for (let asked = 0; asked <= 0.6; asked += 0.01) {
    const open = jawOf(asked);
    if (asked <= FACE.hangs[0]) assert.equal(open, asked, 'a soft pant is the pose its own');
    else assert.ok(open > last && open < asked, `${open.toFixed(3)} for ${asked.toFixed(2)}`);
    last = open;
  }
});

test('her mouth follows the pose: the jaw, and the tongue no farther than the teeth let it', () => {
  const { face } = low.dress.look;
  const told = [];
  const { update } = face;
  face.update = (x) => told.push({ jaw: x.jaw, ...x.tongue });
  const pose = createPose(skeleton);
  const jaw = skeleton.index.jaw * 4;
  const say = (angle, out) => {
    pose.q[jaw + 2] = -Math.sin(angle / 2);
    pose.q[jaw + 3] = Math.cos(angle / 2);
    pose.tongue[0] = out;
    low.dress.pose(pose);
    return told.at(-1);
  };
  assert.equal(say(0, 1).out, 0, 'the mouth is shut');
  near(told.at(-1).jaw, 0, 1e-6, 'the jaw');
  let last = 0;
  for (const angle of [0.1, 0.2, 0.3, 0.4, 0.5]) {
    const { jaw: open, out, aside, up } = say(angle, 1);
    near(open, jawOf(angle), 1e-6, 'the jaw');
    assert.ok(out >= last && out <= 1 && finite([aside, up]));
    last = out;
  }
  assert.equal(last, 1, 'wide open all of it is out');
  near(say(0.5, 0.3).out, 0.3, 1e-6, 'as far as the pose wants it');
  face.update = update;
});

test('the neck of the figure runs into the fitted head: nothing of the old face stands out, and behind her ears black hair closes the room between them and her neck', (ctx) => {
  const { skin } = low.dress;
  const { neck, place, look, own } = coat;
  let roots = Infinity;
  let lowest = Infinity;
  for (let i = 0; i < skin.ear.length; i++) {
    const ear = Math.abs(skin.ear[i]);
    if (ear <= 0.05) lowest = Math.min(lowest, skin.rest[i * 3 + 1]);
    else if (ear < 0.3) roots = Math.min(roots, skin.rest[i * 3]);
  }
  const corners = own.length / 3;
  let left = 0;
  let ahead = -Infinity;
  for (const v of new Set(neck.index)) {
    if (v >= corners || look[v * 4] === PART.band || !(neck.over[v] > 0.002) || place[v * 3] < 0.1 || place[v * 3 + 1] < lowest + 0.004) continue;
    left++;
    ahead = Math.max(ahead, place[v * 3] - roots);
  }
  ctx.diagnostic(`${left} corners of the neck stand beside the fitted head, the foremost ${(ahead * 1000).toFixed(1)} mm ahead of the roots of her ears`);
  assert.ok(left > 20, 'she has a neck behind her head');
  assert.ok(ahead < 0.006, `old skin ${(ahead * 1000).toFixed(1)} mm ahead of the roots of her ears`);
  // where the flaps grow out of her head it is as black as they are
  let black = 0;
  for (let v = 0; v < corners; v++) if (neck.dark[v] > 0.999) {
    for (let k = 0; k < 3; k++) near(neck.hair.tone[v * 3 + k], COAT.ears.colour[k], 1e-4, 'the tone under a flap');
    black++;
  }
  assert.ok(black > 0);
  // behind them the neck stands out to its sides, and is clothed in long hair
  const { at, reach, by, off } = COAT.beneath;
  const close = (x, y, far) => Math.hypot((x - at[0]) / reach[0], (y - at[1]) / reach[1]) < far;
  let most = 0;
  let long = 0;
  for (let v = 0; v < corners; v++) if (close(own[v * 3], own[v * 3 + 1], 0.7) && neck.over[v] > off[1]) {
    most = Math.max(most, Math.abs(place[v * 3 + 2]) - Math.abs(own[v * 3 + 2]));
    long = Math.max(long, neck.hair.lay[v * 4 + 3]);
  }
  ctx.diagnostic(`beneath her ears the neck stands out ${(most * 1000).toFixed(1)} mm farther, its hair is up to ${(long * 1000).toFixed(0)} mm long`);
  assert.ok(most > 0.004 && most < by, `${most} m`);
  assert.ok(long > 0.7 * COAT.beneath.hair, `${long} m of hair`);
  // it is black there on both sides, and stands out to its own side
  const there = dense.strands.filter((s) => close(s.p[0], s.p[1], 0.8) && Math.abs(s.p[2]) > 0.034);
  const sides = [there.filter((s) => s.p[2] > 0), there.filter((s) => s.p[2] < 0)];
  const dark = (list) => list.filter((s) => Math.max(...s.colour) < 60);
  const out = dark(there).reduce((sum, s) => sum + s.d[2] * Math.sign(s.p[2]), 0) / dark(there).length;
  ctx.diagnostic(`${sides[0].length} strands behind her right ear, ${dark(sides[0]).length} dark; ${sides[1].length} behind her left, ${dark(sides[1]).length} dark; they lean out by ${out.toFixed(2)}`);
  for (const list of sides) assert.ok(list.length > 200 && dark(list).length > 0.85 * list.length, 'black behind each ear');
  assert.ok(out > 0.25, `they lean out by ${out}`);
});

test('the black locks behind the corners of her jaw hang from under her ears: none of them goes with the head alone and stands off her throat when she looks up', (ctx) => {
  const skeleton = createSkeleton();
  const ears = new Set(['ear1L', 'ear2L', 'ear1R', 'ear2R'].map((name) => skeleton.index[name]));
  let locks = 0;
  let stiff = 0;
  for (const _ of placeStrands(HEAD_FILE, HEAD_META, skeleton, (i, s) => {
    const own = Math.abs(HEAD_FILE.ear[i] / 127);
    // a strand that lets nearly all light through is one the file keeps in reserve
    if (HEAD_FILE.opacity[i] < 8 || !own || own >= HEAD.lock.ear || HEAD_FILE.position[i * 3 + 1] / 8192 > HEAD.lock.down[1]) return;
    locks++;
    if (s.si.reduce((sum, bone, k) => sum + (ears.has(bone) ? s.sw[k] : 0), 0) < 0.99) stiff++;
  }));
  ctx.diagnostic(`${locks} strands in the two locks`);
  assert.ok(locks > 500, `${locks} strands`);
  assert.equal(stiff, 0, 'a lock goes with the head');
});

test('the collar lies low on her neck: a round band that goes with the neck alone, with a buckle on her left and a steel ring at her throat, few triangles on every tier', (ctx) => {
  const { thick, wider } = COAT.collar;
  const MOST = { desktop: 600, phone: 300, low: 120 };
  for (const [tier, { neck, place, look, skin }] of Object.entries(collars)) {
    const normal = neck.attributes.normal[0];
    const bone = neck.attributes.skinIndex[0];
    const weight = neck.attributes.skinWeight[0];
    const colour = neck.attributes.color[0];
    const held = (v) => [0, 1, 2, 3].reduce((sum, k) => sum + (bone[v * 4 + k] === skeleton.index.neck ? weight[v * 4 + k] : 0), 0);
    const at = (v) => place.subarray(v * 3, v * 3 + 3);
    const sides = COAT.sides[tier];
    // the modelled hoop is gone; the ribbon's own corners lie on its two edges, on its face or as far behind it as it is thick
    const parts = (part) => new Set(Array.from(neck.index).filter((v) => look[v * 4] === part));
    const band = parts(PART.band);
    const fittings = parts(PART.fitting);
    assert.equal(band.size, sides.band * (tier === 'low' ? 3 : 4));
    assert.equal(fittings.size, sides.buckle[0] * sides.buckle[1] + (sides.ring ? sides.ring[0] * sides.ring[1] : 0));
    const back = 1 - (1.2 * thick) / (COLLAR.rz - wider * COLLAR.half);
    let highest = -Infinity;
    let face = 0;
    for (const v of band) {
      const { high, front, out } = byRing(...at(v));
      near(Math.abs(high), COLLAR.half, thick / 2, 'by one of its edges');
      if (Math.abs(out - 1) < 1e-4) {
        near(Math.abs(high), COLLAR.half, 1e-5, 'on one of its edges');
        face++;
      }
      assert.ok(out < 1 + 1e-4 && out > back, `a corner at ${out} of its radius`);
      if (front > 0.03) highest = Math.max(highest, place[v * 3 + 1]);
    }
    assert.equal(face, sides.band * 2);
    for (const v of [...band, ...fittings]) {
      near(held(v), 1, 1e-6, 'it goes with the neck alone');
      near(Math.hypot(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]), 1, 1e-5, 'a normal of the collar');
    }
    let chin = Infinity;
    for (let i = 0; i < skin.ear.length; i++) if (Math.abs(skin.ear[i]) <= 0.05) chin = Math.min(chin, skin.rest[i * 3 + 1]);
    assert.ok(highest < chin - 0.01, `at the throat it reaches up to ${highest.toFixed(3)} m, her head down to ${chin.toFixed(3)} m`);
    // every triangle of it is one, and faces the way its corners do
    let made = 0;
    for (let t = 0; t < neck.index.length; t += 3) {
      const three = [0, 1, 2].map((k) => neck.index[t + k]);
      if (!three.every((v) => band.has(v) || fittings.has(v))) continue;
      made++;
      const [a, b, c] = three.map(at);
      const [u, w] = [b, c].map((q) => [q[0] - a[0], q[1] - a[1], q[2] - a[2]]);
      const way = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const out = [0, 1, 2].map((k) => three.reduce((sum, v) => sum + normal[v * 3 + k], 0));
      assert.ok(Math.hypot(...way) > 1e-8, `a triangle without an area on ${tier}`);
      assert.ok(way[0] * out[0] + way[1] * out[1] + way[2] * out[2] > 0, `a triangle turned inside out on ${tier}`);
    }
    ctx.diagnostic(`${tier}: ${made} triangles`);
    assert.ok(made <= MOST[tier], `${made} triangles on ${tier}`);
    // the buckle: black, on her left, round the band and no thicker than a finger
    const steel = [...fittings].filter((v) => look[v * 4 + 1] > 0);
    const buckle = [...fittings].filter((v) => look[v * 4 + 1] === 0).map((v) => [...at(v)]);
    assert.equal(buckle.length, sides.buckle[0] * sides.buckle[1]);
    for (const p of buckle) {
      const { high, out } = byRing(...p);
      assert.ok(p[2] < -0.028 && Math.abs(high) < 0.0135 && out > 0.98 && out < 1.16, `a corner of the buckle at ${p}`);
    }
    const long = Math.max(...buckle.map((p) => Math.max(...buckle.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])))));
    assert.ok(long > 0.017 && long < 0.03, `the buckle is ${(long * 1000).toFixed(0)} mm long`);
    // the ring: steel, hanging from the band at the middle of her throat, whole before it and lower than it; no wider than a dot on the smallest tier, so left out
    if (!sides.ring) {
      assert.equal(steel.length, 0);
      continue;
    }
    for (const v of steel) for (let k = 0; k < 3; k++) near(colour[v * 3 + k], LIN.steel[k], 1e-6, 'its colour');
    const loop = steel.map((v) => ({ p: [...at(v)], ...byRing(...at(v)) }));
    const across = Math.max(...loop.map((o) => o.p[1])) - Math.min(...loop.map((o) => o.p[1]));
    assert.ok(loop.every((o) => o.front > 0.9 * COLLAR.rx && Math.abs(o.p[2]) < 0.018 && o.out > 0.95) && Math.max(...loop.map((o) => o.out)) > 1.1, `it hangs before the band at her throat, none of it in her neck: ${Math.min(...loop.map((o) => o.out)).toFixed(2)} to ${Math.max(...loop.map((o) => o.out)).toFixed(2)} of its radius`);
    const [foot, head] = [Math.min(...loop.map((o) => o.high)), Math.max(...loop.map((o) => o.high))];
    assert.ok(foot < -COLLAR.half - 0.003 && head > 0 && head < COLLAR.half, `from the upper half of the band to under its lower edge: ${head}, ${foot}`);
    assert.ok(across > 0.024 && across < 0.034, `the ring is ${(across * 1000).toFixed(0)} mm across`);
  }
  // the skin of the neck by it: close behind, no fold in it, on the bone that moves the band, and most of it so just under and just over the band
  const { neck, place, look } = coat;
  const normal = neck.attributes.normal[0];
  const bone = neck.attributes.skinIndex[0];
  const weight = neck.attributes.skinWeight[0];
  const held = (v) => [0, 1, 2, 3].reduce((sum, k) => sum + (bone[v * 4 + k] === skeleton.index.neck ? weight[v * 4 + k] : 0), 0);
  let behind = 0;
  let beside = 0;
  let farthest = 0;
  for (const v of new Set(neck.index)) {
    if (look[v * 4] >= PART.band) continue;
    const { high, front, out } = byRing(...place.subarray(v * 3, v * 3 + 3));
    const off = Math.abs(high) - COLLAR.half;
    // right at its lower edge her neck widens already, and lies closer behind it
    if (off <= 0 && out > COAT.collar.under - 1e-3 && out < (off < -0.0005 ? COAT.collar.under + 1e-3 : 0.98)) {
      behind++;
      assert.ok(front * (normal[v * 3] * ring.b[0] + normal[v * 3 + 1] * ring.b[1]) + place[v * 3 + 2] * normal[v * 3 + 2] > 0, 'it faces out of the ring');
      near(held(v), 1, 1e-6, 'it moves with the band');
    } else if (off > 0 && off < 0.008 && out < 1.3) {
      beside++;
      // behind her under it her withers rise close to it, and they stay with her chest
      assert.ok(held(v) > (high < 0 && front < 0 ? 0.8 : 0.85), `${held(v)} of the skin beside the band goes with it`);
      // behind her the roll of her withers stands up under it, and no higher than the hair there hides
      if (high < 0 && front < -0.02) assert.ok(out < 1.18, `the roll behind it stands out to ${out.toFixed(3)} of its radius`);
      else if (high < 0) farthest = Math.max(farthest, out);
    }
  }
  ctx.diagnostic(`${behind} corners of skin behind the band, ${beside} beside it; under it they stand out to ${farthest.toFixed(3)} of its radius`);
  assert.ok(behind > 30 && beside > 20, `${behind} corners behind the band, ${beside} beside it`);
  assert.ok(farthest < 1.02, 'the skin of her chest stands before the band');
});

test('the collar is half buried in her hair: it falls over the upper edge, stands up over the lower one, goes with the neck there; the band lies open behind her and under black hair on her left, on every tier', (ctx) => {
  const { lap, shown, over, ruff, held } = COAT.collar;
  for (const [tier, { strands }] of Object.entries(collars)) {
    const by = strands.filter((s) => s.band).map((s) => ({ ...s, ...byRing(...s.p), reach: 1.8 * s.length * Math.abs(s.d[0] * ring.a[0] + s.d[1] * ring.a[1]) }));
    const under = by.filter((s) => s.band < 0);
    const above = by.filter((s) => s.band > 0);
    const top = (list) => Math.max(...list.map((s) => s.high + s.reach));
    const [front, beside, back] = [under.filter((s) => s.front > 0.02), under.filter((s) => s.front < 0.01 && s.front > -0.025), under.filter((s) => s.front < -0.03)];
    const fallen = above.filter((s) => s.high - s.reach < COLLAR.half - lap[1] - 5e-4).length;
    // behind her the hair over it is short and ends close under the edge
    const laps = [[above.filter((s) => s.front > 0.03), lap[0]], [above.filter((s) => s.front < -0.03), shown[0]]].map(([list, least]) => list.filter((s) => s.high - s.reach < COLLAR.half - least && s.out > 0.97).length);
    ctx.diagnostic(`${tier}: ${under.length} strands from under it, up to ${((top(front) + COLLAR.half) * 1000).toFixed(1)} mm over its lower edge in front, ${((top(beside) + COLLAR.half) * 1000).toFixed(1)} at her sides, ${((top(back) + COLLAR.half) * 1000).toFixed(1)} behind; ${above.length} from over it, ${fallen} end too low; ${laps[0]} lap over its edge at the throat, ${laps[1]} at the nape`);
    assert.ok(under.length > 500 && above.length > 500);
    // their length varies: a few of thousands stand higher than the others, none as high as the middle of the band
    const tall = front.filter((s) => s.high + s.reach + COLLAR.half > over[1] + 0.0015).length;
    assert.ok(tall < front.length * 0.005 && top(front) < 0, `in front its suns stay free of the hair from below: ${tall} of ${front.length} stand high`);
    assert.ok(top(beside) + COLLAR.half > 0.4 * ruff.over[1] && top(beside) < COLLAR.half + 0.004, 'at her sides the hair of her shoulders stands up over it, and hardly past it');
    assert.ok(top(back) + COLLAR.half > ruff.over[0] && top(back) < -0.1 * COLLAR.half, 'behind her it hides the edge and no more');
    assert.ok(fallen <= 0.002 * above.length, `${fallen} strands from over the band hang down past it`);
    assert.ok(laps[0] > 60 && laps[1] > 60, `${laps} strands fall over its upper edge`);
    // what lies on it goes with it in every pose
    const loose = by.filter((s) => (s.band > 0 ? s.high - COLLAR.half < held[0] : s.held > 0) && s.tied < (s.band > 0 ? 0.99 : 0.49)).length;
    assert.equal(loose, 0, 'hair on the band that would slide over it');
    // hair that faces into her would hang dark by the band
    const near2 = by.filter((q) => Math.abs(q.high) < COLLAR.half + 0.01 && q.out < 1.5);
    const inward = near2.filter((q) => q.front * (q.n[0] * ring.b[0] + q.n[1] * ring.b[1]) + q.p[2] * q.n[2] < 0).length;
    assert.ok(inward < near2.length * 0.01, `${inward} of ${near2.length} strands face into her`);
    // the coat's picture has the dark edge of a band there: hair that grows right by this one wears the painted tone
    assert.ok(under.filter(painted).length > 50, 'strands under the band wear the painted tone');
    // how much of its face is seen, square on, at so many degrees round it from her throat and so high
    const cells = Array.from({ length: 72 }, () => []);
    for (const s of by) if (Math.abs(s.high) < COLLAR.half + 0.015) cells[Math.floor((((Math.atan2(s.p[2], s.front) * 180) / Math.PI + 360) % 360) / 5)].push(s);
    const seen = (deg, high) => {
      const a = (deg * Math.PI) / 180;
      const [rx, rz] = [COLLAR.rx - COAT.collar.wider * high, COLLAR.rz - COAT.collar.wider * high];
      const q = [ring.c[0] + ring.a[0] * high + ring.b[0] * rx * Math.cos(a), ring.c[1] + ring.a[1] * high + ring.b[1] * rx * Math.cos(a), rz * Math.sin(a)];
      const m = Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz);
      const n = [(ring.b[0] * Math.cos(a)) / rx / m, (ring.b[1] * Math.cos(a)) / rx / m, Math.sin(a) / rz / m];
      let left = 1;
      for (let k = -4; k <= 4; k++) for (const s of cells[(Math.floor(deg / 5) + k + 72) % 72]) {
        const r = [0, 1, 2].map((i) => s.p[i] - q[i]);
        const out = r[0] * n[0] + r[1] * n[1] + r[2] * n[2];
        if (out < -0.001) continue;
        const tilt = s.d[0] * n[0] + s.d[1] * n[1] + s.d[2] * n[2];
        const flat = Math.sqrt(Math.max(1e-6, 1 - tilt * tilt));
        const along = [0, 1, 2].reduce((sum, i) => sum + (r[i] - n[i] * out) * (s.d[i] - n[i] * tilt), 0) / flat;
        const aside = Math.max(0, r[0] ** 2 + r[1] ** 2 + r[2] ** 2 - out * out - along * along);
        left *= 1 - s.opacity * Math.exp(-0.5 * ((along * along) / ((s.length * flat) ** 2 + s.width ** 2) + aside / s.width ** 2));
      }
      return left;
    };
    const HIGH = [-0.0095, -0.0057, -0.0019, 0.0019, 0.0057, 0.0095];
    // what the hair painted on the band there leaves of it
    const bare = (deg) => 1 - coverOf(Math.cos((deg * Math.PI) / 180), COLLAR.rz * Math.sin((deg * Math.PI) / 180));
    const column = (deg) => (bare(deg) * HIGH.reduce((sum, h) => sum + seen(deg, h), 0)) / HIGH.length;
    const around = Array.from({ length: 72 }, (_, i) => column(i * 5 + 2.5));
    const part = (from, to) => { const list = around.filter((_, i) => i * 5 >= from && i * 5 < to); return list.reduce((x, y) => x + y, 0) / list.length; };
    const [whole, throat, right, left, covered] = [part(0, 360), (part(0, 45) + part(315, 360)) / 2, part(130, 180), part(180, 230), part(285, 295)];
    ctx.diagnostic(`${tier}: ${(whole * 100).toFixed(0)} % of the band is seen, ${(throat * 100).toFixed(0)} % at her throat, behind her ${(right * 100).toFixed(0)} % on her right and ${(left * 100).toFixed(0)} % on her left, ${(covered * 100).toFixed(0)} % between her throat and her left ear`);
    assert.ok(whole > 0.4 && whole < 0.68, `${whole.toFixed(2)} of the band is seen`);
    // and from ahead, row by row
    const rows = HIGH.map((h) => [-35, -25, -15, -5, 5, 15, 25, 35].reduce((sum, deg) => sum + seen((deg + 360) % 360, h), 0) / 8);
    ctx.diagnostic(`${tier}: seen from ahead, from its lower edge up: ${rows.map((v) => v.toFixed(2)).join(' ')}`);
    assert.ok(throat > 0.45 && throat < 0.85 && rows.filter((v) => v > 0.4).length > 3 && Math.min(rows[2], rows[3]) > 0.9, `from ahead two thirds of its height lie free: ${rows}`);
    assert.ok(Math.min(left, right) > 0.42 && Math.max(left, right) < 0.8 && Math.abs(left - right) < 0.15, `behind her its middle lies open: ${left.toFixed(2)} on her left, ${right.toFixed(2)} on her right`);
    assert.ok(covered < 0.1, `${covered.toFixed(2)} of it is seen under the black hair of her neck on her left`);
  }
});

test('from ahead her throat is as light as her breast, and no hair from under the ribbon stands before it', (ctx) => {
  for (const [tier, { strands }] of [['low', coat], ['desktop', dense]]) {
    const ahead = strands.filter(isPale).map((s) => ({ ...s, ...byRing(...s.p) })).filter((s) => s.front > 0.02 && s.n[0] > 0.4 && Math.abs(s.p[2]) < 0.03);
    const [throat, breast] = [[0.0096, 0.035], [-0.1, -0.03]].map(([from, to]) => ahead.filter((s) => s.high > from && s.high < to).map((s) => s.shade));
    const share = meanOf(throat) / meanOf(breast);
    ctx.diagnostic(`${tier}: the hair over the ribbon has ${share.toFixed(2)} of the light of her breast (${throat.length} and ${breast.length} strands)`);
    assert.ok(throat.length > 60 && breast.length > 200 && share > 0.85 && share < 1.25, `${share}`);
  }
});

test('white and black hair part on a line: past it a hair of her body carries its colour but so far, and it runs out on her tail alone', (ctx) => {
  const painter = compileCoat(skeleton);
  const out = [0, 0, 0, 0, 0];
  const light = (s, back) => { coatAt(painter, ...s.p.map((v, k) => v - s.d[k] * back), PART.fur, out); return luma(out); };
  // the flank over her white belly and the back of her shoulders: everywhere so far back along it a pale strand lies on black
  const pale = dense.strands.filter((s) => isPale(s) && !s.band && s.p[0] > -0.09 && s.p[0] < 0.1 && s.p[1] > 0.16);
  const far = pale.filter((s) => [-0.001, 0, 0.002, 0.004, 0.006, 0.008, 0.01].every((back) => light(s, back) < 0.05)).length;
  ctx.diagnostic(`${far} of ${pale.length} white strands of her trunk lie farther than a centimetre out on the black`);
  assert.ok(COAT.carry > 0.002 && COAT.carry < 0.01);
  assert.ok(pale.length > 1000 && far < 0.01 * pale.length, `${far} of ${pale.length}`);
});

test('her locks leave strands over: fewer are grown than there is room for, and still they cover her', () => {
  for (const [tier, { strands }] of [['low', coat], ['desktop', dense]]) {
    assert.ok(COAT.grown < 1 && strands.length <= Math.round(COAT.grown * STRANDS.coat[tier]), `${strands.length} on ${tier}`);
    assert.ok(strands.length > 0.8 * STRANDS.coat[tier], `${strands.length} on ${tier}`);
  }
});

test('the hair of her chest lies in locks that wave together, and on her throat it hangs in the middle and sweeps out to both sides', (ctx) => {
  const { strands, locks } = coat;
  assert.ok(locks > 700, `${locks} locks`);
  const seen = strands.map((s) => ({ ...s, ...byRing(...s.p) }));
  // how far (degrees) the hairs lie from each other's way, by how far apart they are
  const chest = seen.filter((s) => s.high < -0.035 && s.high > -0.12 && s.p[0] > 0.17 && Math.abs(s.p[2]) < 0.045);
  const angle = { near: [0, 0], far: [0, 0] };
  for (let i = 0; i < chest.length; i++) for (let j = i + 1; j < chest.length; j++) {
    const [a, b] = [chest[i], chest[j]];
    const d = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]);
    const at = d < 0.003 ? angle.near : d > 0.012 && d < 0.03 ? angle.far : null;
    if (!at) continue;
    at[0] += Math.acos(Math.min(1, Math.abs(a.d[0] * b.d[0] + a.d[1] * b.d[1] + a.d[2] * b.d[2]))) * (180 / Math.PI);
    at[1]++;
  }
  const [close, apart] = [angle.near, angle.far].map(([sum, n]) => sum / n);
  ctx.diagnostic(`${chest.length} strands on her chest: ${close.toFixed(1)} degrees between neighbours, ${apart.toFixed(1)} from lock to lock`);
  // the hair of a lock curls: along it one lies another way than the next
  assert.ok(close < 32, `neighbours lie ${close.toFixed(1)} degrees apart: hair without any order would lie 45`);
  assert.ok(apart > 38 && apart > 1.5 * close, `one lock lies another way than the next: ${apart.toFixed(1)} degrees`);
  // her throat, where most strands grow
  const throat = dense.strands.map((s) => ({ ...s, ...byRing(...s.p) })).filter((s) => s.high > 0.008 && s.high < 0.035 && s.front > 0.03 && s.out < 1.5);
  const between = (from, to) => throat.filter((s) => Math.abs(s.p[2]) >= from && Math.abs(s.p[2]) < to);
  const beside = between(0.01, 0.05);
  const out = beside.filter((s) => s.d[2] * s.p[2] > 0).length / beside.length;
  const across = (list) => list.reduce((sum, s) => sum + Math.abs(s.d[2]), 0) / list.length;
  const steps = [[0, 0.004], [0.006, 0.01], [0.01, 0.019], [0.019, 0.03]].map(([from, to]) => across(between(from, to)));
  const outer = between(0.03, 0.05);
  const rising = outer.filter((s) => s.d[1] > 0).length / outer.length;
  ctx.diagnostic(`${throat.length} strands on her throat: ${(out * 100).toFixed(0)} % lie to their own side, ${(rising * 100).toFixed(0)} % of the outer ones rise; so far aside from the middle out: ${steps.map((x) => x.toFixed(2)).join(', ')}`);
  assert.ok(out > 0.9, 'out from the middle line');
  const middle = (steps[0] + steps[1]) / 2;
  assert.ok(middle < 0.7 * steps[3] && middle < steps[2] && steps[3] > 0.4, `in the middle it hangs, and turns out from there: ${steps}`);
  assert.ok(rising < 0.35, 'far out it still falls, over the collar');
});

// The share k of a list from its least on, the mean of one, and how much of two ways is one.
const shareOf = (list, k) => list.slice().sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(k * list.length))];
const meanOf = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const along = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const apart = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]);
const isDark = (s) => Math.max(...s.colour) < 60;
const isPale = (s) => Math.min(...s.colour) > 110;
// the black hair on top of her, from the withers to the loin
const onBack = ({ strands }) => strands.filter((s) => !s.band && isDark(s) && s.p[0] > -0.1 && s.p[0] < 0.06 && s.p[1] > 0.28);

test('her black coat lies back in locks that wave: near hairs go one way, those a lock farther on another, out to both sides from her spine and round a whorl over her withers', (ctx) => {
  for (const [tier, one] of [['desktop', dense], ['low', coat]]) {
    const back = onBack(one);
    // how far two hairs turn from each other that lie so far apart (degrees)
    const turned = (from, to) => {
      const all = [];
      for (let i = 0; i < back.length; i += Math.max(1, back.length >> 9)) {
        for (const other of back) {
          const d = apart(back[i], other);
          if (d > from && d < to) all.push((Math.acos(Math.min(1, along(back[i].d, other.d))) * 180) / Math.PI);
        }
      }
      return middleOf(all);
    };
    const turns = [turned(0.002, 0.004), turned(0.009, 0.011), turned(0.019, 0.021)];
    const sides = [1, -1].map((side) => meanOf(back.filter((s) => s.p[0] < -0.005 && s.p[2] * side > 0.018 && s.p[2] * side < 0.045).map((s) => s.d[2] * side)));
    const [wx, wz, reach] = COAT.whorl;
    const round = back.map((s) => ({ s, x: s.p[0] - wx, z: s.p[2] - wz })).filter(({ x, z }) => Math.hypot(x, z) > 0.004 && Math.hypot(x, z) < 0.55 * reach);
    const away = ({ s, x, z }) => (s.d[0] * x + s.d[2] * z) / Math.hypot(x, z);
    // some sixty strands lie round it: too few to tell it from chance in one coat, so seven are asked
    if (tier === 'desktop') for (const seed of [4, 5, 6, 7, 8, 9]) round.push(...onBack(regrown('desktop', (s) => Math.hypot(s.p[0] - wx, s.p[2] - wz) < 0.55 * reach, seed)).map((s) => ({ s, x: s.p[0] - wx, z: s.p[2] - wz })).filter(({ x, z }) => Math.hypot(x, z) > 0.004 && Math.hypot(x, z) < 0.55 * reach));
    const out = meanOf(round.map(away));
    ctx.diagnostic(`${tier}: ${back.length} strands on her back turn ${turns.map((x) => x.toFixed(1)).join(', ')} degrees over 3, 10 and 20 mm, lie out to her sides by ${sides.map((x) => x.toFixed(2)).join(' and ')}, and by ${out.toFixed(2)} from the whorl (${round.length})`);
    assert.ok(back.length > (tier === 'low' ? 800 : 4000));
    assert.ok(turns[2] > 18 && turns[1] > 1.15 * turns[0] && turns[2] > 1.35 * turns[0], 'no combed velvet');
    assert.ok(Math.min(...sides) > 0.3 && sides[0] + sides[1] > 1, 'from her spine it lies out to the sides, farther on one than on the other');
    if (tier === 'desktop') assert.ok(round.length > 30 && out > 0.2, 'from the whorl it lies away to all sides');
  }
});

test('her black is deep: near hairs share their light and their sheen, which lie on the crests of the waves, and dark creases cross her shoulders', (ctx) => {
  for (const [tier, one] of [['desktop', dense], ['low', coat]]) {
    const back = onBack(one);
    const shared = (of) => {
      const middle = meanOf(back.map(of));
      let sum = 0;
      let n = 0;
      for (let i = 0; i < back.length; i += Math.max(1, back.length >> 10)) {
        for (const other of back) {
          if (other === back[i] || apart(back[i], other) > 0.003) continue;
          sum += (of(back[i]) - middle) * (of(other) - middle);
          n++;
        }
      }
      return sum / n / meanOf(back.map((s) => (of(s) - middle) ** 2));
    };
    const alike = [shared((s) => s.shade), shared((s) => s.gloss)];
    const gloss = [0.05, 0.5, 0.95].map((k) => shareOf(back.map((s) => s.gloss), k));
    // beside the line of a crease and well off every one of them
    const { back: lines } = COAT.creases;
    const off = (x, z) => Math.min(...lines.map(([ax, az, bx, bz, wide]) => {
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) / wide;
    }));
    const top = one.strands.filter((s) => !s.band && isDark(s) && s.n[1] > 0.5 && s.p[0] > -0.05 && s.p[0] < 0.08 && s.p[1] > 0.27).map((s) => [off(s.p[0], s.p[2]), s.shade]);
    const [inside, outside] = [top.filter(([d]) => d < 0.3), top.filter(([d]) => d > 1.6)].map((list) => meanOf(list.map(([, x]) => x)));
    ctx.diagnostic(`${tier}: near hairs share ${alike.map((x) => (x * 100).toFixed(0)).join(' and ')} % of their shade and sheen, the sheen goes from ${gloss.map((x) => x.toFixed(2)).join(' over ')}, a crease has ${((100 * inside) / outside).toFixed(0)} % of the light beside it`);
    for (const x of alike) assert.ok(x > 0.35, 'one light for a lock, no glitter of single hairs');
    assert.ok(gloss[2] > 1.35 * gloss[1] && gloss[0] < 0.6 * gloss[1], 'it runs in soft bands');
    // on the low tier a strand is wider than a crease
    assert.ok(inside < (tier === 'low' ? 0.75 : 0.55) * outside, 'the creases are dark');
  }
});

test('the long black hair of her trunk, her neck and her tail is drawn in wisps, pale hair and the marks on her legs never are', (ctx) => {
  const { strands } = dense;
  const wisps = strands.filter((s) => s.one);
  const back = onBack(dense);
  const tail = strands.filter((s) => s.p[0] < -0.2 && isDark(s));
  const legs = strands.filter((s) => s.p[1] < 0.13 && s.p[0] > 0.06 && isDark(s));
  ctx.diagnostic(`${wisps.length} of ${strands.length} strands are wisps, ${back.filter((s) => s.one).length} of ${back.length} on her back, ${tail.filter((s) => s.one).length} of ${tail.length} dark ones of her tail, ${legs.filter((s) => s.one).length} of ${legs.length} on her forelegs`);
  assert.ok(back.every((s) => s.one));
  assert.ok(tail.length > 200 && tail.filter((s) => s.one).length > 0.95 * tail.length);
  assert.ok(legs.length > 50 && legs.every((s) => !s.one));
  assert.ok(wisps.every((s) => middleOf(s.colour) < 155), 'no white one');
});

test('her legs and her belly: white hair lies in tufts with shade between them and on the inner side of a leg, close in front and loose behind, and her belly ends in a fringe', (ctx) => {
  for (const [tier, one] of [['desktop', dense], ['low', coat]]) {
    const legs = one.strands.filter((s) => isPale(s) && s.p[0] > 0.08 && s.p[0] < 0.14 && s.p[1] > 0.06 && s.p[1] < 0.12);
    const light = [0.1, 0.5, 0.9].map((k) => shareOf(legs.map((s) => s.shade), k));
    const facing = (s) => s.n[2] * Math.sign(s.p[2]);
    const [inner, outer] = [legs.filter((s) => facing(s) < -0.6), legs.filter((s) => facing(s) > 0.6)].map((list) => meanOf(list.map((s) => s.shade)));
    const [front, behind] = [legs.filter((s) => s.n[0] > 0.6), legs.filter((s) => s.n[0] < -0.5)].map((list) => middleOf(list.map((s) => s.length)) * 1000);
    // how far the hair under her belly hangs below the lowest skin there
    const lowest = (x) => {
      let y = Infinity;
      for (let v = 0; v < one.own.length; v += 3) if (one.own[v + 1] > 0.11 && Math.abs(one.own[v] - x) < 0.025 && Math.abs(one.own[v + 2]) < 0.04) y = Math.min(y, one.own[v + 1]);
      return y;
    };
    const belly = Array.from({ length: 10 }, (_, k) => lowest(-0.045 + 0.01 * k));
    const fringe = one.strands.filter((s) => Math.abs(s.p[0]) < 0.05 && Math.abs(s.p[2]) < 0.05 && s.p[1] > 0.1 && s.p[1] < 0.19).map((s) => (belly[Math.min(9, Math.floor((s.p[0] + 0.05) * 100))] - s.p[1] - 1.5 * s.length * s.d[1]) * 1000);
    const hangs = [0.5, 0.9, 0.99].map((k) => shareOf(fringe, k));
    ctx.diagnostic(`${tier}: her belly's hair (${fringe.length}) hangs ${hangs.map((x) => x.toFixed(1)).join(', ')} mm under it`);
    ctx.diagnostic(`${tier}: ${legs.length} strands on her forelegs, shade ${light.map((x) => x.toFixed(2)).join(', ')}, ${inner.toFixed(2)} inside and ${outer.toFixed(2)} outside, half length ${front.toFixed(1)} mm in front and ${behind.toFixed(1)} mm behind`);
    assert.ok(light[0] < 0.75 * light[1] && light[2] > 1.25 * light[1], 'light and shade between the tufts');
    assert.ok(inner < 0.85 * outer, 'the light falls off round her legs');
    assert.ok(front < 0.75 * behind, 'close in front, loose behind');
    if (tier === 'desktop') assert.ok(hangs[1] > 4.2 && hangs[2] > 9.5 && hangs[2] < 15.5, 'a fringe about a centimetre long');
  }
});

test('no hair stands far out of her outline: none is far longer than the others of its kind, and on her shoulders and legs none stands far off her skin', (ctx) => {
  for (const [tier, { strands }] of [['low', coat], ['desktop', dense]]) {
    const back = strands.filter((s) => !s.band && s.p[0] > -0.1 && s.p[0] < 0.02 && s.p[1] > 0.29 && Math.max(...s.colour) < 60).map((s) => s.length);
    const [middle, longest] = [middleOf(back), Math.max(...back)];
    ctx.diagnostic(`${tier}: ${back.length} strands on her back, sigma along ${(middle * 1000).toFixed(1)} mm in the middle, ${(longest * 1000).toFixed(1)} mm at the most`);
    assert.ok(back.length > 500 && longest < 0.0105 && longest < 2.2 * middle, `${longest} m where most have ${middle} m`);
  }
  const cell = 0.02;
  const [skin, here, nearest] = [new THREE.Triangle(), new THREE.Vector3(), new THREE.Vector3()];
  for (const [tier, { strands, neck, place }] of [['low', coat], ['desktop', dense]]) {
    // the triangles of her skin by the cells of space they reach into
    const cells = new Map();
    for (const t of neck.furry) {
      const corners = [0, 1, 2].map((k) => neck.index[t * 3 + k] * 3);
      const [lo, hi] = [Math.min, Math.max].map((end) => [0, 1, 2].map((a) => Math.floor(end(...corners.map((o) => place[o + a])) / cell)));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        const at = `${x},${y},${z}`;
        if (!cells.has(at)) cells.set(at, []);
        cells.get(at).push(corners);
      }
    }
    // but for the long hair under her chest, which hangs free, and what lies over the collar
    const seen = strands.filter((s) => !(s.band > 0) && s.p[0] > -0.15 && (s.p[1] < 0.16 || (s.p[0] > 0.03 && s.p[0] < 0.135)) && !(s.p[0] > -0.02 && s.p[1] < 0.16 && Math.abs(s.p[2]) < 0.045));
    const farOff = (s) => {
      const [x, y, z] = here.fromArray(s.p).toArray().map((v) => Math.floor(v / cell));
      let least = Infinity;
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) for (const [a, b, c] of cells.get(`${x + i},${y + j},${z + k}`) || []) {
        skin.a.fromArray(place, a);
        skin.b.fromArray(place, b);
        skin.c.fromArray(place, c);
        least = Math.min(least, skin.closestPointToPoint(here, nearest).distanceTo(here));
      }
      return least;
    };
    const off = seen.map(farOff);
    // what comes out from under the collar lies on its face first, and there the skin is farther down
    const [free, under] = [0, -1].map((band) => off.filter((d, i) => (seen[i].band || 0) === band));
    const [most, least] = [free, under].map((list) => Math.max(...list));
    const [some, many] = [free, under].map((list) => list.filter((d) => d > 0.012).length);
    ctx.diagnostic(`${tier}: of ${free.length} strands on her shoulders and legs ${some} lie more than 12 mm off her skin, the farthest ${(most * 1000).toFixed(1)} mm; ${many} of ${under.length} at the collar do, the farthest ${(least * 1000).toFixed(1)} mm`);
    assert.ok(free.length > 5000 && most < (tier === 'low' ? 0.0165 : 0.0135) && some < 0.0005 * free.length, `${some} of ${free.length} stand off her skin, one by ${most} m`);
    // nor does one of her black coat where her shoulders curve away under it
    const round = strands.filter((s) => s.p[0] > 0.09 && s.p[0] < 0.15 && s.p[1] > 0.26 && s.p[1] < 0.3 && Math.abs(s.p[2]) > 0.05 && Math.max(...s.colour) < 60).map(farOff);
    ctx.diagnostic(`${tier}: of ${round.length} on her shoulders the farthest stands ${(Math.max(...round) * 1000).toFixed(1)} mm off her skin`);
    assert.ok(round.length > 100 && Math.max(...round) < 0.0065, 'no dash hangs beside her shoulder');
    assert.ok(under.length > 1000 && least < 0.025 && many < 0.0015 * under.length, `${many} of ${under.length} at the collar stand off her skin, one by ${least} m`);
  }
});

// what shows from above: every strand near the back of the collar by how high over the band's middle it is and how far to her right (m)
test('her nape and the white behind the collar, hair by hair: fine and straight, running out to both sides like a fan, white close under the band all round her back, and the withers behind it stand up as a low roll', (ctx) => {
  const { roll } = COAT.collar;
  for (const [tier, { strands }] of Object.entries(collars)) {
    const back = strands.filter((s) => !s.long).map((s) => ({ ...s, ...byRing(...s.p), dark: Math.max(...s.colour) < 110, white: Math.min(...s.colour) > 140 })).filter((s) => s.front < -0.02 && Math.abs(s.p[2]) < 0.032);
    const share = (list, is) => list.filter(is).length / Math.max(1, list.length);
    const under = back.filter((s) => s.high < -COLLAR.half - 0.001 && s.high > -0.0155);
    const behind = back.filter((s) => s.high < -0.03 && s.high > -0.045);
    const wedge = back.filter((s) => s.high > 0.013 && s.high < 0.02 && Math.abs(s.p[2] - 0.009) < 0.01);
    const tip = back.filter((s) => s.high > 0.046 && s.high < 0.056);
    ctx.diagnostic(`${tier}: ${(share(under, (s) => s.dark) * 100).toFixed(1)} % of ${under.length} strands right under the band are dark, ${(share(behind, (s) => s.dark) * 100).toFixed(0)} % of ${behind.length} on her withers, ${(share(wedge, (s) => s.white) * 100).toFixed(0)} % of ${wedge.length} in the wedge are white, ${(share(tip, (s) => s.dark) * 100).toFixed(0)} % of ${tip.length} over it dark`);
    assert.ok(under.length > 60 && share(under, (s) => s.dark) < 0.08, 'white all along under the band: no dark hair breaks it');
    assert.ok(behind.length > 60 && share(behind, (s) => s.dark) > 0.95, 'her withers are black');
    assert.ok(wedge.length > 10 && share(wedge, (s) => s.white) > 0.8 && share(tip, (s) => s.dark) > 0.9, 'a white wedge, and black over its point');
    // the fan: on both sides of its middle the hair runs out to that side, and the farther out the more
    const way = (from, to) => { const list = under.filter((s) => s.p[2] > from && s.p[2] < to); return list.reduce((sum, s) => sum + s.d[2] * (s.d[1] < 0 ? 1 : -1), 0) / Math.max(1, list.length); };
    const [right, left] = [way(0.016, 0.032), way(-0.032, -0.004)];
    if (tier === 'low') {
      // the smallest tier has too few corners of skin there to turn all of it on her right, and too few strands to tell it from chance: over four coats
      for (const seed of [4, 5, 6]) under.push(...regrown('low', (s) => s.p[2] > 0.016 && s.p[2] < 0.032 && !s.long, seed).strands.map((s) => ({ ...s, ...byRing(...s.p) })).filter((s) => s.front < -0.02 && s.high < -COLLAR.half - 0.001 && s.high > -0.0155));
      assert.ok(under.length > 150 && way(0.016, 0.032) > -0.1 && left < -0.2, `it fans out: ${way(0.016, 0.032).toFixed(2)} to her right, ${left.toFixed(2)} to her left`);
      continue;
    }
    assert.ok(right > 0.2 && left < -0.2, `it fans out: ${right.toFixed(2)} to her right, ${left.toFixed(2)} to her left`);
  }
  // the roll: the skin of her withers stands over where the figure had it, most in the middle of it, and nowhere by more than it is high
  const { own, place, neck } = coat;
  let most = 0;
  for (const v of new Set(neck.index)) {
    if (v * 3 >= own.length) continue;
    const [was, is] = [own, place].map((P) => byRing(...P.subarray(v * 3, v * 3 + 3)));
    if (was.front > -0.02 || was.high > -roll.over[1] || was.high < -roll.over[3] || Math.abs(own[v * 3 + 2]) > 0.03) continue;
    most = Math.max(most, Math.hypot(...[0, 1, 2].map((k) => place[v * 3 + k] - own[v * 3 + k])));
  }
  assert.ok(most > 0.4 * roll.by && most < 1.3 * roll.by, `the roll is ${(most * 1000).toFixed(1)} mm high`);
});

// A place of the bind pose where the figure's bones take it: m, a matrix for every bone; si, sw: its four bones and their shares from o on.
const posed = (m, x, y, z, si, sw, o) => [0, 1, 2].map((r) => [0, 1, 2, 3].reduce((sum, k) => sum + (sw[o + k] > 0 ? sw[o + k] * (m[si[o + k]][r] * x + m[si[o + k]][4 + r] * y + m[si[o + k]][8 + r] * z + m[si[o + k]][12 + r]) : 0), 0));
const turned = (figure, neck) => {
  const pose = setPose(skeleton, { neck }, createPose(skeleton));
  figure.setPose(pose);
  figure.group.updateMatrixWorld(true);
  return figure.bones.map((bone, i) => bone.matrixWorld.clone().multiply(figure.skeleton.boneInverses[i]).elements);
};

test('the line of her neck runs over the withers into her back however she carries it: no notch behind the collar and no hump after it', (ctx) => {
  const figure = createFigure({ skeleton, tier: 'desktop' });
  const { index, attributes: { position: [P], skinIndex: [SI], skinWeight: [SW] } } = dense.neck;
  const STEP = 0.002;
  const edge = ring.c.map((x, k) => x - ring.b[k] * COLLAR.rx - ring.a[k] * COLLAR.half); // the lower edge of the band at her back
  const crown = dense.strands.map((s) => ({ ...s, ...byRing(...s.p) })).filter((s) => s.high < -COLLAR.half && s.high > -0.07 && s.front < -0.03 && Math.abs(s.p[2]) < 0.02);
  // from her neck as it is carried at a gallop and with her nose down, to her head held up, and turned aside
  for (const neck of [[0, 0, -35], [0, 0, -24], [0, 0, -14], [0, 0, -7], [0, 0, 0], [0, 0, 12], [0, 40, -14], [0, -40, -14]]) {
    const m = turned(figure, neck);
    const [from] = posed(m, ...edge, [skeleton.index.neck, 0, 0, 0], [1, 0, 0, 0], 0);
    const top = new Float64Array(40).fill(-1); // the highest of her skin, a column every two millimetres back from there
    const at = new Map();
    const place = (v) => at.get(v) || at.set(v, posed(m, P[v * 3], P[v * 3 + 1], P[v * 3 + 2], SI, SW, v * 4)).get(v);
    for (let t = 0; t < index.length; t += 3) {
      if (dense.look[index[t] * 4] >= PART.band) continue;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [place(index[t + k]), place(index[t + ((k + 1) % 3)])].sort((p, q) => q[0] - p[0]);
        for (let c = Math.max(0, Math.ceil((from - a[0]) / STEP)); c < 40 && from - c * STEP >= b[0]; c++) {
          const y = a[0] - b[0] > 1e-9 ? a[1] + ((b[1] - a[1]) * (a[0] - from + c * STEP)) / (a[0] - b[0]) : a[1];
          if (y > top[c]) top[c] = y;
        }
      }
    }
    // how far it rises again on its way back
    let least = Infinity;
    let hump = 0;
    for (const y of top) {
      least = Math.min(least, y);
      hump = Math.max(hump, y - least);
    }
    // and how far over it the ends of the hair stand there
    const ends = [];
    for (const s of crown) {
      const end = posed(m, ...[0, 1, 2].map((k) => s.p[k] + 1.6 * s.length * s.d[k]), s.si, s.sw, 0);
      const c = Math.round((from - end[0]) / STEP);
      if (c >= 0 && c < 40) ends.push(end[1] - top[c]);
    }
    const stands = shareOf(ends, 0.98);
    ctx.diagnostic(`neck turned ${neck}: behind the collar her back rises again by ${(hump * 1000).toFixed(1)} mm, and of ${ends.length} hairs one in fifty stands more than ${(stands * 1000).toFixed(1)} mm over it`);
    assert.ok(Math.min(...top) > 0, 'her skin is whole there');
    assert.ok(hump < (neck[2] < -20 ? 0.0055 : 0.0025), `neck turned ${neck}: a hump of ${(hump * 1000).toFixed(1)} mm behind the collar`);
    assert.ok(ends.length > 500 && stands < 0.0055, `neck turned ${neck}: a crown of hair ${(stands * 1000).toFixed(1)} mm high behind the collar`);
  }
  figure.dispose();
});

// how far out of a mark's middle a strand lies, 1 on its edge; side -1: of the same mark on the other side of her
const outOf = (e, s, side = 1) => {
  const t = ((e.rot || 0) * Math.PI) / 180;
  const [x, y, z] = [s.p[0] - e.c[0], s.p[1] - e.c[1], s.p[2] - e.c[2] * side];
  return Math.hypot((x * Math.cos(t) + y * Math.sin(t)) / e.r[0], (y * Math.cos(t) - x * Math.sin(t)) / e.r[1], z / e.r[2]);
};
const within = (shapes, side = 1) => dense.strands.filter((s) => shapes.some((e) => outOf(e, s, side) < 1.1));
const darker = (list, most) => list.filter((s) => Math.max(...s.colour) < most).length / Math.max(1, list.length);

test('the marks are on the hair itself: flecks down her left foreleg and bars across her right one, a patch at her right elbow, brown spots on her wrists, each leg its own, and all of them short', (ctx) => {
  const marks = coatLayers(skeleton).filter((l) => l.own && l.fine);
  const { strands } = dense;
  const spotted = marks.find((l) => l.a > 0.9).shapes;
  const small = marks.flatMap((l) => l.shapes).filter((e) => e.c[1] < 0.15);
  const elbow = { c: [0.122, 0.138, 0.074], r: [0.018, 0.013, 0.02] };
  for (const [leg, z] of [['right', 1], ['left', -1]]) {
    const bars = small.filter((e) => e.c[2] * z > 0 && !spotted.includes(e) && outOf(elbow, { p: e.c }) > 1.9);
    // the other leg has marks of its own, and hair hangs down out of the patch at her elbow: only the places between them tell
    const [there, other] = [within(bars), within(bars, -1).filter((s) => outOf(elbow, s) > 1.9 && !small.some((e) => outOf(e, s) < 1.5))];
    const round = strands.filter((s) => bars.some((e) => outOf(e, s) > 2.2 && outOf(e, s) < 4) && !small.some((e) => outOf(e, s) < 2));
    ctx.diagnostic(`${(darker(there, 110) * 100).toFixed(0)} % of ${there.length} strands in the marks on her ${leg} foreleg are dark, ${(darker(round, 110) * 100).toFixed(0)} % round them, ${(darker(other, 110) * 100).toFixed(0)} % of ${other.length} at the same places on the other`);
    // those on her right are so thin and faint that few hairs of one are dark
    const least = z > 0 ? 0.1 : 0.3;
    assert.ok(bars.length > (z > 0 ? 0 : 3) && there.length > (z > 0 ? 5 : 18) && darker(there, 110) > least, 'dark marks');
    assert.ok(darker(round, 110) < 0.2 && darker(round, 110) < 0.45 * darker(there, 110), 'on white');
    assert.ok(other.length > 3 && darker(other, 110) < 0.25 * darker(there, 110), 'not on both legs');
    // at its full length a hair would draw one out down the leg
    const long = there.filter((s) => Math.max(...s.colour) < 110 && bars.some((e) => outOf(e, s) < 0.8)).map((s) => s.length).sort((p, q) => p - q);
    assert.ok(long[Math.floor(0.9 * long.length)] <= COAT.mark[0] + 1e-9, `${long} m`);
  }
  assert.ok(darker(within([elbow]), 110) > 0.95 && darker(within([elbow], -1), 110) < 0.35, 'the patch at her right elbow alone');
  const [brown, clean] = [within(spotted), within(spotted, -1)];
  ctx.diagnostic(`${(darker(brown, 160) * 100).toFixed(0)} % of ${brown.length} strands in the spots on her wrists are brown, ${(darker(clean, 160) * 100).toFixed(0)} % of ${clean.length} at the same places on the other`);
  assert.ok(darker(brown, 160) > 0.45 && darker(clean, 160) < 0.1, 'brown spots on her wrists, elsewhere on each');
  // black up to its white, with no tan but at the underside of its root
  const tail = [[-0.268, -0.235], [-0.4, -0.32]].map(([from, to]) => darker(strands.filter((s) => s.p[0] > from && s.p[0] < to), 110));
  ctx.diagnostic(`${tail.map((x) => (x * 100).toFixed(0)).join(' and ')} % of the strands of her tail are dark, before its white and in it`);
  assert.ok(tail[0] > 0.95 && tail[1] < 0.04, 'her tail');
});

test('her paws: four toes with shade between them and a brown nail at the end of each, and no hair under the ground', (ctx) => {
  const { toes } = COAT;
  const brown = toes.nail.colour.map((v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  const rest = restWorld(skeleton);
  const nails = dense.strands.filter((s) => Math.abs(s.length - toes.nail.long) < 1e-9 && s.colour.every((v, k) => Math.abs(v - brown[k]) < 2.5));
  assert.ok(nails.length > 24 && nails.length < 150, `${nails.length} strands are nail`);
  // from behind they are white down to the ground
  const heels = dense.strands.filter((s) => s.p[1] < 0.03 && (s.p[0] < -0.14 || (s.p[0] > 0.08 && s.p[0] < 0.118)));
  assert.ok(heels.length > 200 && darker(heels, 60) < 0.005, `${darker(heels, 60)} of ${heels.length} strands at her heels are black`);
  let shown = 0;
  for (const name of ['frontToesL', 'frontToesR', 'hindToesL', 'hindToesR']) {
    const hind = name[0] === 'h';
    const z = rest[name][2];
    const paw = dense.strands.filter((s) => s.p[1] < 0.03 && s.p[2] * z > 0 && (hind ? s.p[0] < -0.07 : s.p[0] > 0.09) && Math.abs(s.p[2] - z) < 0.03);
    const mine = nails.filter((s) => s.p[2] * z > 0 && (hind ? s.p[0] < 0 : s.p[0] > 0));
    // the place the toes fan out from: so far behind the nail that lies foremost, one of a middle toe or of an outer one
    const far = mine.reduce((m, s) => (s.p[0] > m.p[0] ? s : m));
    const outer = Math.abs(far.p[2] - z) > 0.0075;
    const from = far.p[0] - (outer ? toes.nail.out[1] * Math.cos(toes.wide[0] + 0.45 * toes.wide[1]) : toes.nail.out[0] * Math.cos(toes.wide[0] / 2)) - 0.0005;
    const round = (s) => Math.atan2(s.p[2] - z, s.p[0] - from);
    const ends = [0, 0, 0, 0];
    for (const s of mine) ends[round(s) < -toes.wide[0] ? 0 : round(s) < 0 ? 1 : round(s) < toes.wide[0] ? 2 : 3]++;
    shown += ends.filter((n) => n > 0).length;
    assert.ok(ends.filter((n) => n > 0).length > 1, `${name}: ${ends} strands in its four nails`);
    // the light on a toe and between two
    const over = [[], []];
    for (const s of paw) {
      const far = Math.hypot(s.p[0] - from, s.p[2] - z);
      if (far < toes.out[1] || s.p[1] > toes.up[1] || s.p[0] < from || Math.min(...s.colour) < 110) continue;
      const a = Math.abs(round(s));
      const gap = Math.min(a, Math.abs(a - toes.wide[0]));
      if (gap < 0.03) over[1].push(s.shade);
      else if (a < toes.wide[0] && gap > 0.09) over[0].push(s.shade);
    }
    const light = over.map((list) => list.reduce((sum, v) => sum + v, 0) / list.length);
    ctx.diagnostic(`${name}: ${ends} strands in its nails, light ${light.map((v) => v.toFixed(2))} on ${over[0].length} strands over its toes and on ${over[1].length} between them`);
    assert.ok(over[1].length > 8 && light[1] < 0.72 * light[0], `${name}: ${light}`);
  }
  // the tufts hide one or the other
  assert.ok(shown > 10, `${shown} nails show`);
  for (const { strands } of [coat, dense]) assert.ok(strands.every((s) => s.p[1] > -0.002), 'above the ground');
});

test('her rear half wears her own marks and none of the baked image: a pale curled lock with a dark hollow left of the tail, a lower one on the right, tan shanks, a black hock, white below', (ctx) => {
  const { strands } = dense;
  const none = (ATLAS.none[0] + ATLAS.pad / ATLAS.base) / 2;
  const rear = strands.filter((s) => s.p[0] < -0.135 && s.p[1] > 0.02);
  const baked = rear.filter((s) => Math.max(...s.uv) > none).length / rear.length;
  ctx.diagnostic(`${(baked * 100).toFixed(1)} % of ${rear.length} strands behind her hips read the baked image`);
  assert.ok(baked < 0.03, `${baked}`);
  const mean = (x, y, z, wide) => {
    const list = strands.filter((s) => s.p[0] < x && Math.hypot(s.p[1] - y, s.p[2] - z) < wide);
    assert.ok(list.length > 12, `${list.length} strands at ${y}, ${z}`);
    return [0, 1, 2].map((k) => list.reduce((sum, s) => sum + s.colour[k], 0) / list.length);
  };
  const pale = mean(-0.13, 0.239, -0.0215, 0.005);
  const hollow = mean(-0.14, 0.2125, -0.021, 0.0035);
  const across = mean(-0.13, 0.25, 0.0175, 0.005);
  ctx.diagnostic(`the curled lock ${pale.map(Math.round)}, its hollow ${hollow.map(Math.round)}, the same place on her right ${across.map(Math.round)}`);
  assert.ok(pale[1] > 150 && hollow[1] < 0.35 * pale[1] && across[1] < 0.5 * pale[1]);
  for (const z of [-0.042, 0.042]) {
    const shank = mean(-0.12, 0.132, z, 0.008);
    assert.ok(shank[0] > 1.25 * shank[2] && shank[0] > 80 && shank[0] < 225, `her shank ${shank}`);
    const low = mean(-0.12, 0.045, z, 0.008);
    assert.ok(Math.min(...low) > 180, `white over the paw ${low}`);
  }
  assert.ok(Math.max(...mean(-0.15, 0.078, 0.053, 0.007)) < 80 && Math.min(...mean(-0.15, 0.072, -0.053, 0.007)) > 180, 'her right hock alone is black');
});

test('the strands are finer where the marks are small: beside the root of her tail and on her legs, and their number stays', (ctx) => {
  for (const [tier, { strands }] of [['low', coat], ['desktop', dense]]) {
    const room = STRANDS.coat[tier];
    assert.ok(strands.length <= room && strands.length > 0.88 * room, `${tier}: ${strands.length} of ${room}`);
    const sizes = (list) => [middleOf(list.map((s) => s.length)), middleOf(list.map((s) => s.width))];
    const whites = strands.filter((s) => Math.min(...s.colour) > 150 && !s.band);
    const belly = sizes(whites.filter((s) => s.p[0] > -0.03 && s.p[0] < 0.06 && s.p[1] < 0.2));
    const leg = sizes(whites.filter((s) => s.p[0] < -0.12 && s.p[1] > 0.03 && s.p[1] < 0.09));
    const seat = sizes(whites.filter((s) => s.p[0] < -0.14 && s.p[1] > 0.2 && s.p[1] < 0.25));
    ctx.diagnostic(`${tier}: sigma along and across ${[belly, leg, seat].map((x) => x.map((v) => (v * 1000).toFixed(2)).join(' by ')).join(' mm, ')} mm under her belly, on a hind leg and beside her tail`);
    assert.ok(leg[0] < 0.85 * belly[0] && seat[0] < 0.75 * belly[0] && seat[1] < 0.8 * belly[1], 'finer');
  }
});

test('the hair of her legs runs in waves that go through it: it leans to both sides, and what lies close together leans to the same', (ctx) => {
  // how far a hair on the outside of her legs leans out of the way down, ahead or behind
  const list = dense.strands.filter((s) => s.p[0] < -0.1 && s.p[1] > 0.1 && s.p[1] < 0.15 && Math.abs(s.p[2]) > 0.045);
  const lean = list.map((s) => s.d[0] - s.d[1] * -0.3);
  const middle = middleOf(lean);
  const wide = Math.sqrt(lean.reduce((sum, v) => sum + (v - middle) ** 2, 0) / lean.length);
  let [same, pairs] = [0, 0];
  for (let i = 0; i < list.length; i += 3) for (let j = i + 1; j < list.length; j += 2) {
    const d = Math.hypot(...[0, 1, 2].map((k) => list[i].p[k] - list[j].p[k]));
    if (d > 0.005 || d < 0.0015) continue;
    pairs++;
    same += ((lean[i] - middle) * (lean[j] - middle)) / (wide * wide);
  }
  ctx.diagnostic(`${list.length} strands on her hind legs lean by ${wide.toFixed(2)} about the middle, ${pairs} pairs 1.5 to 5 mm apart by ${(same / pairs).toFixed(2)} alike`);
  assert.ok(wide > 0.12 && same / pairs > 0.3, `${wide}, ${same / pairs}`);
});

test('the hair of her tail lies along it on every side, whichever way she carries it, and runs out past the end of its skin in a tuft', (ctx) => {
  const rest = restWorld(skeleton);
  const tip = skeleton.dims.tailTip;
  const line = [rest.tail2, rest.tail3, [rest.tail3[0] + tip[0], rest.tail3[1] + tip[1]]];
  const [first, last] = [0, 1].map((k) => {
    const way = [line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]];
    return way.map((x) => x / Math.hypot(...way));
  });
  for (const [tier, { strands }] of [['low', coat], ['desktop', dense]]) {
    const sides = [[], [], []]; // over it, beside it and under it: the cosine between a strand and the tail
    let past = 0;
    for (const s of strands) {
      if (!(s.p[0] < line[0][0])) continue;
      const [from, way] = s.p[0] > line[1][0] ? [line[0], first] : [line[1], last];
      const up = (s.p[0] - from[0]) * way[1] - (s.p[1] - from[1]) * way[0];
      sides[Math.min(2, Math.floor(Math.abs(Math.atan2(s.p[2], up)) / (Math.PI / 3)))].push(s.d[0] * way[0] + s.d[1] * way[1]);
      past = Math.max(past, (s.p[0] + 2 * s.length * s.d[0] - line[2][0]) * last[0] + (s.p[1] + 2 * s.length * s.d[1] - line[2][1]) * last[1]);
    }
    const across = sides.map((list) => list.filter((x) => x < 0.5).length / list.length);
    ctx.diagnostic(`${tier}: ${sides.map((list) => list.length)} strands over, beside and under it, the cosine ${sides.map((list) => middleOf(list).toFixed(2))} in the middle; ${across.map((x) => (x * 100).toFixed(1))} % lie across it; they reach ${(past * 1000).toFixed(1)} mm past its end`);
    assert.ok(sides.every((list) => list.length > 40 && middleOf(list) > 0.8) && Math.max(...across) < 0.1, 'along it');
    // the farthest hair of a few hundred on the low tier, of a few thousand on the desktop
    assert.ok(past > (tier === 'low' ? 0.002 : 0.004) && past < 0.02, `${past} m`);
  }
});

test('white hair on her body is under half a millimetre thick, and a hair is finer at its tip than at its root', (ctx) => {
  const head = [];
  for (let i = 0; i < HEAD_FILE.count; i++) head.push(widthOf(HEAD_FILE.width[i]) * HEAD.unit);
  const list = dense.strands;
  const white = list.filter((s) => Math.min(...s.colour) > 110);
  const [fitted, grown] = [middleOf(head), middleOf(white.map((s) => s.width))];
  ctx.diagnostic(`sigma across ${(fitted * 1000).toFixed(3)} mm on her head, ${(grown * 1000).toFixed(3)} mm in ${white.length} white strands of ${list.length} on her body`);
  assert.ok(white.length > 5000);
  assert.ok(grown < 0.00048, `${(grown * 1000).toFixed(2)} mm thick`);
  assert.ok(COAT.taper[1] < 0.7 * COAT.taper[0], 'it tapers');
});

test('her forelegs are drawn in round their bones, more fore and aft than across, and the paws less; her tail is a slim tube, and nothing else of her moves', (ctx) => {
  const g = createFigure({ skeleton, tier: 'desktop' }).mesh.geometry;
  const { place, own, neck, look } = dense;
  const legs = new Set(['forearmL', 'forearmR', 'frontPawL', 'frontPawR', 'frontToesL', 'frontToesR'].map((name) => skeleton.index[name]));
  const toes = new Set(['frontToesL', 'frontToesR'].map((name) => skeleton.index[name]));
  const [SI, SW] = [g.attributes.skinIndex.array, g.attributes.skinWeight.array];
  const used = new Set(neck.index);
  const slim = [];
  const paw = [];
  const tail = [];
  let still = 0;
  for (let v = 0; v < own.length / 3; v++) {
    const [x, y, z] = own.subarray(v * 3, v * 3 + 3);
    let share = 0;
    let bent = 0; // the toes' share: they bend by themselves and keep their length
    let heavy = 0;
    for (let k = 0; k < 4; k++) {
      if (legs.has(SI[v * 4 + k])) share += SW[v * 4 + k];
      if (toes.has(SI[v * 4 + k])) bent += SW[v * 4 + k];
      if (SW[v * 4 + k] > SW[v * 4 + heavy]) heavy = k;
    }
    const bone = skeleton.bones[SI[v * 4 + heavy]].name;
    const by3 = [0, 1, 2].map((k) => place[v * 3 + k] - own[v * 3 + k]);
    const moved = Math.hypot(...by3);
    if (share > 0.55 && z < 0 && y > 0.075 && y < 0.115) slim.push(v);
    if (share - bent > 0.95 && z < 0 && y < 0.03) paw.push(v);
    if (/^tail[23]$/.test(bone)) tail.push(v);
    if (!used.has(v) || share >= COAT.foreleg.from[0] || /^tail[23]$/.test(bone)) continue;
    const { high, front } = byRing(x, y, z);
    if (Math.abs(high) < COLLAR.half + COAT.collar.lead[0] || (high > 0 && x > 0.1)) continue; // by the collar and the fitted head
    if (front < 0 && high > -COAT.collar.roll.over[3]) continue; // the roll of her withers behind it
    assert.ok(moved < 1e-4, `a corner of ${bone} at ${[x, y, z]} moved ${moved} m`);
    still++;
  }
  assert.ok(still > 200 && slim.length > 6 && paw.length > 6, `${still} corners stay, ${slim.length} between elbow and wrist, ${paw.length} on a paw`);
  const kept = (list, k) => {
    const across = (P) => Math.max(...list.map((v) => P[v * 3 + k])) - Math.min(...list.map((v) => P[v * 3 + k]));
    return across(place) / across(own);
  };
  near(kept(slim, 0), COAT.foreleg.thick, 0.1, 'the thickness of the forearm fore and aft');
  near(kept(slim, 2), COAT.foreleg.wide, 0.08, 'its thickness across');
  near(kept(paw, 0), COAT.foreleg.paw, 0.08, 'the length of the paw');
  near(kept(paw, 2), 1, 0.05, 'its width');
  // the tail from its second joint on: round its bones, thinner toward its tip, where it runs to a point
  const rest = restWorld(skeleton);
  const tip = skeleton.dims.tailTip;
  const line = [rest.tail2, rest.tail3, [rest.tail3[0] + tip[0], rest.tail3[1] + tip[1], 0]];
  const off = tail.map((v) => {
    const q = place.subarray(v * 3, v * 3 + 3);
    let best = [Infinity, 0];
    for (let k = 0; k < 2; k++) {
      const way = [0, 1].map((i) => line[k + 1][i] - line[k][i]);
      const t = Math.min(1, Math.max(0, ((q[0] - line[k][0]) * way[0] + (q[1] - line[k][1]) * way[1]) / (way[0] ** 2 + way[1] ** 2)));
      const d = Math.hypot(q[0] - line[k][0] - way[0] * t, q[1] - line[k][1] - way[1] * t, q[2]);
      if (d < best[0]) best = [d, k + t];
    }
    return best;
  }).filter(([, along]) => along > 0.35);
  const farthest = (from, to) => Math.max(...off.filter(([, along]) => along >= from && along <= to).map(([d]) => d));
  const [thick, thin, end] = COAT.tail.skin;
  ctx.diagnostic(`${off.length} corners of her tail, ${[[0.35, 1], [1, 1.6], [1.6, 1.95], [1.95, 2]].map((x) => (farthest(...x) * 1000).toFixed(1)).join(', ')} mm from its bones`);
  assert.ok(off.length > 20 && farthest(0.35, 2) <= thick + 1e-5 && farthest(1.6, 2) <= 1.05 * thin && farthest(1.95, 2) < 2 * end, 'a slim tube that runs to a point');
  // strands draw her outline: no fringe is cut out of the skin under them
  for (const v of used) if (look[v * 4] === PART.fur) assert.equal(look[v * 4 + 2], 0);
});

test('the shader keeps to what the coat was grown with: how far hair comes over the band, black hair without a tint but in the tan of her head, a broad soft sheen on her body, silk but for her wisps', () => {
  const { strands } = low.dress;
  const [, half, reach, way] = strands.uniforms.uBand.value;
  const { lap, ruff, wider } = COAT.collar;
  assert.deepEqual([half.w, reach.x, reach.y, reach.z, reach.w, way.w].map((x) => +x.toFixed(6)), [COLLAR.half, lap[1], COLLAR.half - ruff.over[1], COLLAR.rx, COLLAR.rz, wider].map((x) => +x.toFixed(6)));
  const text = shaderOf(strands).vertexShader;
  // each of the three has a value for her head and one that her coat sets before it is lit, that of the sky one in the woods and one elsewhere
  const both = (name) => [...text.matchAll(new RegExp(`\\b${name} = vec3\\( ([\\d., e+-]+) \\)`, 'g'))].map((m) => ({ at: m.index, v: m[1].split(',').map(Number) }));
  const [ink, gloss, sky] = ['strandInk', 'strandGloss', 'strandSky'].map(both);
  for (const list of [ink, gloss, sky]) {
    assert.equal(list.length, list === sky ? 3 : 2);
    for (const { at } of list.slice(1)) assert.ok(text.slice(text.lastIndexOf('if ( coat ) {', at), at).split('}').length === 1 && at < text.lastIndexOf('strandLight('), 'set for her coat alone, before it is lit');
  }
  for (const { v } of ink) assert.ok(Math.max(...v) <= 0.02 && Math.max(...v) < 1.5 * Math.min(...v), `light comes through black hair as ${v}`);
  // her black is black: brown light stays in the dark hairs of her tan alone, and none of it is blue
  assert.ok(ink[0].v[0] < 1.2 * ink[0].v[2] && ink[0].v[2] <= ink[0].v[0], 'neutral on her head');
  assert.ok(ink[1].v[0] >= ink[1].v[2], 'not blue on her body');
  const tan = text.match(/\} else \{[^{}]*strandInk = mix\( strandInk, vec3\( ([\d., ]+) \), smoothstep\( ([\d.]+), ([\d.]+), tone\.r/);
  const brown = tan[1].split(',').map(Number);
  assert.ok(brown[0] > 3 * brown[2] && Number(tan[2]) > 1.1 && tan.index < text.lastIndexOf('strandLight('), 'brown in her tan only');
  assert.match(text, /strandInk = vec3\( [\d., ]+ \) \* min\( 1\.0, float\( B\.y >> 24u \) \/ 128\.0 \);/, 'and none where the hair lies in shade');
  assert.ok(gloss[1].v[0] > 1.5 * gloss[0].v[0] && gloss[1].v[2] < gloss[0].v[2], 'the sheen of her body is broader and softer than that of her head');
  const [, woods, room] = sky.map(({ v }) => v);
  assert.match(text, /#ifdef FOG_EXP2\s+(\/\/[^\n]*\s+)*strandSky = [^;]+;\s+#else\s+strandSky = [^;]+;\s+#endif/);
  assert.ok(room[0] < 0.5 * room[1] && room[2] < 10, 'it comes from above and has an upper end');
  assert.ok(woods[1] < 0.5 * room[1] && woods[0] > 0.7 * woods[1] && woods[2] < 10, 'under the pale sky of the woods less of it does, and no grey patches lie on her back');
  assert.ok(new RegExp(`min\\( rim, coat \\? ${String(STRANDS.silk).replace('.', '\\.')}`).test(text), 'the hairs of a strand show but faintly on white hair of her body');
  // from far off a strand grows by less than it stands for, and lets so much less through
  assert.ok(STRANDS.grow > 0.2 && STRANDS.grow < 0.6);
  assert.match(text, new RegExp(`float grow = pow\\( level\\.z, ${String(STRANDS.grow).replace('.', '\\.')}0* \\);\\s+opacity = 1\\.0 - pow\\( 1\\.0 - opacity, level\\.z / grow \\);`));
});

test('the black of her body is the black of her head, and neither is blue', (ctx) => {
  const dark = (list) => list.filter((c) => Math.max(...c) < 40).map((c) => c.map(linear));
  const head = [];
  for (let i = 0; i < HEAD_FILE.count; i++) head.push(Array.from(HEAD_FILE.colour.subarray(i * 3, i * 3 + 3)));
  const tones = [dark(coat.strands.map((s) => s.colour)), dark(head)].map((list) => [0, 1, 2].map((k) => middleOf(list.map((c) => c[k]))));
  ctx.diagnostic(`body ${tones[0].map((x) => x.toFixed(4))}, head ${tones[1].map((x) => x.toFixed(4))}`);
  for (const tone of [...tones, FUR.black]) assert.ok(tone[2] <= tone[0] * 1.02 && tone[2] <= tone[1] * 1.05, `${tone} is blue`);
  for (let k = 0; k < 3; k++) assert.ok(tones[0][k] / tones[1][k] > 0.7 && tones[0][k] / tones[1][k] < 1.9, `channel ${k}: ${tones[0][k]} for ${tones[1][k]}`);
});

test('the fitted skin sits where the model keeps her head, both eyes at one height, and merging its triangles moves no part of it far', () => {
  const skin = skinOf(HEAD_FILE, HEAD_META, skeleton, 'low');
  const whole = { ...HEAD_FILE.skin };
  const joint = restWorld(skeleton).head;
  let far = 0;
  for (let v = 0; v < skin.rest.length; v += 3) far = Math.max(far, Math.hypot(skin.rest[v] - joint[0], skin.rest[v + 1] - joint[1], skin.rest[v + 2] - joint[2]));
  assert.ok(far > 0.08 && far < 0.25, `the farthest point of her head is ${far.toFixed(3)} m from its joint`);
  let left = 0;
  let right = 0;
  for (let v = 2; v < skin.rest.length; v += 3) {
    left = Math.min(left, skin.rest[v]);
    right = Math.max(right, skin.rest[v]);
  }
  assert.ok(left < -0.04 && right > 0.04 && Math.abs(left + right) < 0.03, `from ${left} to ${right} m across`);
  assert.ok(skin.index.length <= whole.index.length);
  assert.ok(SURFACES.includes('body'));
});

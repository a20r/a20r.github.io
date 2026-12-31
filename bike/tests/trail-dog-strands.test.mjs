// Fiona's coat of strands: the file of her head is read as it was written, a strand falls on the picture where the renderer it was fitted with puts it,
// the farthest strand is drawn first, fewer strands cover what all of them cover, she keeps to the room a frame leaves her, her lids turn by what
// eyes.js says, her smile draws the skin along with its hair, the neck of the figure meets the fitted head, the hair of her chest lies in waves,
// and dressing her leaves nothing unset and lets everything go again.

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
const { COLLAR, PART, collarRing } = await import('../src/trail/dog/shape.js');
const { HEAD, jawTurn, lengthOf, lidsOf, loadHead, octIn, octOut, parseHead, skinOf, unpack, widthOf } = await import('../src/trail/dog/strand-head.js');
const { COAT, growSteps, neckSteps } = await import('../src/trail/dog/strand-coat.js');
const { STRANDS, createPool, createSorter, groupByBone, levelAt, packStrand, project, shareAt } = await import('../src/trail/dog/strands.js');
const { dressSteps } = await import('../src/trail/dog/dress.js');
const { expressionSteps } = await import('../src/trail/dog/expression.js');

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

// Her neck fitted to her head on a figure of its own, and the coat grown on it, strand by strand.
function regrown(room = 36000) {
  const figure = createFigure({ skeleton, tier: 'low' });
  const own = figure.mesh.geometry.attributes.position.array.slice();
  const neck = drain(neckSteps(figure, low.dress.skin));
  const strands = [];
  const put = (i, s) => strands.push({ p: [...s.p], d: [...s.d], n: [...s.n], uv: [...s.uv], colour: [...s.colour], length: s.length, width: s.width, band: s.band });
  const { locks } = drain(growSteps({ figure, neck, room, seed: 3, put }));
  const place = neck.attributes.position[0];
  const look = neck.attributes.dogLook[0];
  figure.dispose();
  return { own, neck, strands, locks, place, look };
}
const coat = regrown();
const dense = regrown(120000);
const ring = collarRing(skeleton);
// a place by the collar: how high along the neck, how far toward the throat, and how far out as a share of the band there
const byRing = (x, y, z) => {
  const high = (x - ring.c[0]) * ring.a[0] + (y - ring.c[1]) * ring.a[1];
  const front = (x - ring.c[0]) * ring.b[0] + (y - ring.c[1]) * ring.b[1];
  const wider = COAT.collar.wider * high;
  return { high, front, out: Math.hypot(front / (COLLAR.rx - wider), z / (COLLAR.rz - wider)) };
};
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
  for (const line of ['float a = e * ax.x * ax.x + w2 * j.x * j.x * ( 1.0 + uv.x * uv.x );', 'float b = e * ax.x * ax.y + w2 * j.x * j.y * uv.x * uv.y;', 'a += 0.25', 'opacity *= sqrt( max( ownArea, 0.0 ) / area );']) assert.ok(text.includes(line), line);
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

test('the strands of her body grow out of her skin and take its colour from the place they grow at', (ctx) => {
  const { dress } = low;
  const { pool } = dress.strands;
  // the figure as it was built: the neck's triangles of the dressed one are moved
  const figure = createFigure({ skeleton, tier: 'low' });
  const g = figure.mesh.geometry;
  const UV = g.attributes.uv.array;
  const P = g.attributes.position.array;
  const I = g.index.array;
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
      // its middle stands off its root by half its length, four sigmas from end to end
      if (least > 2.5 * length + 0.012) off++;
    }
  }
  ctx.diagnostic(`${read} strands read the coat at their root, ${plain} keep the painted colour, ${lost} read outside every triangle, ${off} are far from where they read`);
  assert.ok(read > 5000);
  assert.ok(lost / read < 0.01, `${lost} strands read where there is no skin`);
  // the neck was drawn toward the fitted head, so a few there stand farther off
  assert.ok(off / read < 0.03, `${off} strands stand off the place they read`);
  figure.dispose();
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
  assert.equal(strands.uniforms.uMouth.value, 1, 'the hair takes the same share');
  let moved = 0;
  for (let v = 0; v < at.length; v += 3) {
    const far = Math.hypot(skin.smile[v], skin.smile[v + 1], skin.smile[v + 2]);
    if (far > HEAD.still) moved++;
    for (let k = v; k < v + 3; k++) near(at[k], skin.position[k] + (far > HEAD.still ? skin.smile[k] : 0), 1e-7, 'a corner of the smile');
    assert.ok(far < 0.03, `the smile takes a corner ${(far * 1000).toFixed(0)} mm`);
  }
  assert.ok(moved > 50 && moved < at.length / 3, `${moved} corners move`);
  open(skeleton.dims.jawOpen / 2);
  near(strands.uniforms.uMouth.value, 0.5, 1e-6, 'half open');
  open(0);
  assert.equal(strands.uniforms.uMouth.value, 0);
  assert.deepEqual(at, skin.position, 'her mouth is shut: every corner is where it was');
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
    near(open, angle, 1e-6, 'the jaw');
    assert.ok(out >= last && out <= 1 && finite([aside, up]));
    last = out;
  }
  assert.equal(last, 1, 'wide open all of it is out');
  near(say(0.5, 0.3).out, 0.3, 1e-6, 'as far as the pose wants it');
  face.update = update;
});

test('the neck of the figure runs into the fitted head: nothing of the old face stands out, and under her ears she is black', (ctx) => {
  const { skin } = low.dress;
  const { neck, place, look, own, strands } = coat;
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
  // where the flaps hang over it her neck is as black as they are
  const { down, side, behind, soft } = COAT.ears;
  const over = (x) => Math.min(1, Math.max(0, x / soft)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, x / soft)));
  const beneath = ([x, y, z]) => over(y - skin.eyes[1] + down) * over(Math.abs(z) - side) * over(x - roots + behind);
  let black = 0;
  for (let v = 0; v < corners; v++) if (neck.dark[v] > 0.999) {
    for (let k = 0; k < 3; k++) near(neck.hair.tone[v * 3 + k], COAT.ears.colour[k], 1e-4, 'the tone under a flap');
    black++;
  }
  assert.ok(black > 0);
  const hidden = dense.strands.filter((s) => beneath(s.p) > 0.6);
  const pale = hidden.filter((s) => Math.max(...s.colour) > 60).length;
  ctx.diagnostic(`${hidden.length} strands under her ears, ${pale} of them pale`);
  assert.ok(hidden.length > 20 && pale < hidden.length * 0.3, `${pale} of ${hidden.length} strands under her ears are pale`);
});

test('the collar lies low on her neck: a round ribbon that goes with the neck alone, hair over its upper edge and none over the rest', (ctx) => {
  const { place, look, strands, neck } = coat;
  const normal = neck.attributes.normal[0];
  const bone = neck.attributes.skinIndex[0];
  const weight = neck.attributes.skinWeight[0];
  const { around, thick, wider, lap } = COAT.collar;
  const held = (v) => [0, 1, 2, 3].reduce((sum, k) => sum + (bone[v * 4 + k] === skeleton.index.neck ? weight[v * 4 + k] : 0), 0);
  const at = (v) => place.subarray(v * 3, v * 3 + 3);
  // the modelled hoop is gone; the ribbon's own corners lie on its two edges, on its face or as far behind it as it is thick
  const band = new Set(Array.from(neck.index).filter((v) => look[v * 4] === PART.band));
  assert.equal(band.size, around * 4);
  const back = 1 - (1.01 * thick) / (COLLAR.rz - wider * COLLAR.half);
  let highest = -Infinity;
  for (const v of band) {
    const { high, front, out } = byRing(...at(v));
    near(Math.abs(high), COLLAR.half, 1e-5, 'on one of its edges');
    assert.ok(out < 1 + 1e-4 && out > back, `a corner at ${out} of its radius`);
    near(held(v), 1, 1e-6, 'it goes with the neck alone');
    near(Math.hypot(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]), 1, 1e-5, 'a normal of the band');
    if (front > 0.03) highest = Math.max(highest, place[v * 3 + 1]);
  }
  for (let t = 0; t < neck.index.length; t += 3) {
    const three = [0, 1, 2].map((k) => neck.index[t + k]);
    if (!three.every((v) => band.has(v))) continue;
    const [a, b, c] = three.map(at);
    const [u, w] = [b, c].map((q) => [q[0] - a[0], q[1] - a[1], q[2] - a[2]]);
    const way = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    // seen from inside the ribbon, halfway up it
    const mid = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    const { front } = byRing(...mid);
    const inner = 1 - (3 * thick) / COLLAR.rz;
    const from = [ring.c[0] + ring.b[0] * front * inner, ring.c[1] + ring.b[1] * front * inner, mid[2] * inner];
    assert.ok(way[0] * (mid[0] - from[0]) + way[1] * (mid[1] - from[1]) + way[2] * (mid[2] - from[2]) > 0, 'a triangle turned inside out');
  }
  // the skin of the neck by it: close behind, no fold in it, on the bone that moves the band, and most of it so just under and just over the band
  let behind = 0;
  let beside = 0;
  let farthest = 0;
  for (const v of new Set(neck.index)) {
    if (band.has(v)) continue;
    const { high, front, out } = byRing(...at(v));
    const off = Math.abs(high) - COLLAR.half;
    if (off <= 0 && Math.abs(out - COAT.collar.under) < 1e-3) {
      behind++;
      assert.ok(front * (normal[v * 3] * ring.b[0] + normal[v * 3 + 1] * ring.b[1]) + place[v * 3 + 2] * normal[v * 3 + 2] > 0, 'it faces out of the ring');
      near(held(v), 1, 1e-6, 'it moves with the band');
    } else if (off > 0 && off < 0.008 && out < 1.3) {
      beside++;
      assert.ok(held(v) > 0.85, `${held(v)} of the skin beside the band goes with it`);
      if (high < 0) farthest = Math.max(farthest, out);
    }
  }
  ctx.diagnostic(`${behind} corners of skin behind the band, ${beside} beside it; under it they stand out to ${farthest.toFixed(3)} of its radius`);
  assert.ok(behind > 40 && beside > 20, `${behind} corners behind the band, ${beside} beside it`);
  assert.ok(farthest < 1.02, 'the skin of her chest stands before the band');
  let chin = Infinity;
  for (let i = 0; i < low.dress.skin.ear.length; i++) if (Math.abs(low.dress.skin.ear[i]) <= 0.05) chin = Math.min(chin, low.dress.skin.rest[i * 3 + 1]);
  assert.ok(highest < chin - 0.01, `at the throat it reaches up to ${highest.toFixed(3)} m, her head down to ${chin.toFixed(3)} m`);
  // hair from under the band begins at its lower edge, hair from over it ends on its upper part
  const by = strands.map((s) => ({ ...s, ...byRing(...s.p), reach: 1.8 * s.length * Math.abs(s.d[0] * ring.a[0] + s.d[1] * ring.a[1]) }));
  const under = by.filter((s) => s.band < 0);
  const over = by.filter((s) => s.band > 0);
  const risen = under.filter((s) => s.high + s.reach > -COLLAR.half + 5e-4).length;
  const fallen = over.filter((s) => s.high - s.reach < COLLAR.half - lap[1] - 5e-4).length;
  const strays = by.filter((s) => !s.band && s.high - s.reach < COLLAR.half && s.high + s.reach > -COLLAR.half && s.out < 1.4).length;
  const laps = [over.filter((s) => s.front > 0.03), over.filter((s) => s.front < -0.03)].map((list) => list.filter((s) => s.high - s.reach < COLLAR.half - lap[0] && s.out > 0.97).length);
  ctx.diagnostic(`${under.length} strands from under it, ${risen} begin on it; ${over.length} from over it, ${fallen} end too low; ${strays} others cross it; ${laps[0]} lap over its edge at the throat, ${laps[1]} at the nape`);
  assert.ok(under.length > 500 && risen === 0, `${risen} of ${under.length} strands from under the band stand before it`);
  assert.ok(over.length > 500 && fallen === 0, `${fallen} of ${over.length} strands from over the band hang down over its suns`);
  assert.equal(strays, 0, 'every strand by the band knows on which side of it it grows');
  assert.ok(laps[0] > 60 && laps[1] > 20, `${laps} strands fall over its upper edge`);
  // hair that faces into her would hang dark by the band
  const near2 = by.filter((q) => Math.abs(q.high) < COLLAR.half + 0.01 && q.out < 1.5);
  const inward = near2.filter((q) => q.front * (q.n[0] * ring.b[0] + q.n[1] * ring.b[1]) + q.p[2] * q.n[2] < 0).length;
  assert.ok(inward < near2.length * 0.01, `${inward} of ${near2.length} strands face into her`);
  // the coat's picture has the dark edge of a band there: hair that grows right by this one wears the painted tone
  const painted = under.filter((q) => q.uv[0] === ATLAS.none[0] && q.uv[1] === ATLAS.none[1]).length;
  ctx.diagnostic(`${painted} of the strands from under it wear the painted tone`);
  assert.ok(painted > 50, `${painted} strands under the band wear the painted tone`);
});

test('the hair of her chest lies in locks that wave together, and on her throat it hangs in the middle and falls out to both sides', (ctx) => {
  const { strands, locks } = coat;
  assert.ok(locks > 300, `${locks} locks`);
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
  assert.ok(close < 17, `neighbours lie ${close.toFixed(1)} degrees apart`);
  assert.ok(apart > 1.7 * close, 'one lock lies another way than the next');
  const throat = seen.filter((s) => s.high > 0.008 && s.high < 0.035 && s.front > 0.03 && s.out < 1.5);
  const beside = throat.filter((s) => Math.abs(s.p[2]) > 0.006);
  const out = beside.filter((s) => s.d[2] * s.p[2] > 0).length / beside.length;
  const across = (list) => list.reduce((sum, s) => sum + Math.abs(s.d[2]), 0) / list.length;
  const middle = across(throat.filter((s) => Math.abs(s.p[2]) < 0.004));
  const outer = throat.filter((s) => Math.abs(s.p[2]) > 0.03);
  const rising = outer.filter((s) => s.d[1] > 0).length / outer.length;
  ctx.diagnostic(`${throat.length} strands on her throat: ${(out * 100).toFixed(0)} % lie to their own side, ${(rising * 100).toFixed(0)} % of the outer ones rise`);
  assert.ok(out > 0.8, 'out from the middle line');
  assert.ok(middle < 0.6 * across(beside), 'on the middle line it hangs');
  assert.ok(rising < 0.35, 'far out it still falls, over the collar');
});

test('white hair on her body is no thicker than twice the hair of her head, and a hair is finer at its tip than at its root', (ctx) => {
  const head = [];
  for (let i = 0; i < HEAD_FILE.count; i++) head.push(widthOf(HEAD_FILE.width[i]) * HEAD.unit);
  const list = dense.strands;
  const white = list.filter((s) => Math.min(...s.colour) > 110);
  const [fitted, grown] = [middleOf(head), middleOf(white.map((s) => s.width))];
  ctx.diagnostic(`sigma across ${(fitted * 1000).toFixed(3)} mm on her head, ${(grown * 1000).toFixed(3)} mm in ${white.length} white strands of ${list.length} on her body`);
  assert.ok(white.length > 5000);
  assert.ok(grown < 2.6 * fitted, `${(grown / fitted).toFixed(2)} times as thick`);
  assert.ok(COAT.taper[1] < 0.7 * COAT.taper[0], 'it tapers');
});

test('her forelegs are drawn in round their bones, the paws less, and nothing else of her is', () => {
  const g = createFigure({ skeleton, tier: 'low' }).mesh.geometry;
  const { place, own } = coat;
  const legs = new Set(['forearmL', 'forearmR', 'frontPawL', 'frontPawR', 'frontToesL', 'frontToesR'].map((name) => skeleton.index[name]));
  const [SI, SW] = [g.attributes.skinIndex.array, g.attributes.skinWeight.array];
  const slim = [];
  for (let v = 0; v < own.length / 3; v++) {
    let share = 0;
    for (let k = 0; k < 4; k++) if (legs.has(SI[v * 4 + k])) share += SW[v * 4 + k];
    const moved = Math.hypot(place[v * 3] - own[v * 3], place[v * 3 + 1] - own[v * 3 + 1], place[v * 3 + 2] - own[v * 3 + 2]);
    if (share < COAT.foreleg.from[0] && own[v * 3 + 1] < 0.1) assert.ok(moved < 1e-6, `a corner of no foreleg moved ${moved} m`);
    const y = own[v * 3 + 1];
    if (share > 0.55 && own[v * 3 + 2] < 0 && y > 0.075 && y < 0.115) slim.push(v);
  }
  assert.ok(slim.length > 6, `${slim.length} corners between elbow and wrist`);
  for (const k of [0, 2]) {
    const across = (P) => Math.max(...slim.map((v) => P[v * 3 + k])) - Math.min(...slim.map((v) => P[v * 3 + k]));
    near(across(place) / across(own), COAT.foreleg.thick, 0.08, `the thickness of the forearm along ${'xyz'[k]}`);
  }
});

test('the black of her body is the black of her head, and neither is blue', (ctx) => {
  const dark = (list) => list.filter((c) => Math.max(...c) < 40).map((c) => c.map(linear));
  const head = [];
  for (let i = 0; i < HEAD_FILE.count; i++) head.push(Array.from(HEAD_FILE.colour.subarray(i * 3, i * 3 + 3)));
  const tones = [dark(coat.strands.map((s) => s.colour)), dark(head)].map((list) => [0, 1, 2].map((k) => middleOf(list.map((c) => c[k]))));
  ctx.diagnostic(`body ${tones[0].map((x) => x.toFixed(4))}, head ${tones[1].map((x) => x.toFixed(4))}`);
  for (const tone of [...tones, FUR.black]) assert.ok(tone[2] <= tone[0] * 1.02 && tone[2] <= tone[1] * 1.05, `${tone} is blue`);
  for (let k = 0; k < 3; k++) assert.ok(tones[0][k] / tones[1][k] > 0.7 && tones[0][k] / tones[1][k] < 1.4, `channel ${k}: ${tones[0][k]} for ${tones[1][k]}`);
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

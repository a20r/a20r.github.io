// The files that lie beside Fiona's modules: the two images of her baked coat hold picture data in the layout's size and nothing else, the file of
// her head holds the numbers of its strands and nothing else, and the text of her modules says of their source only what it may. And the loader
// that fetches a coat: when it asks, when it asks again, what a build that is given up leaves behind.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { ATLAS } = await import('../src/trail/dog/atlas.js');
const { createCourse } = await import('../src/trail/course.js');
const { dogSteps } = await import('../src/trail/dog.js');
const { PELT } = await import('../src/trail/dog/pelt.js');
const { HEAD, parseHead, unpack } = await import('../src/trail/dog/strand-head.js');
const { readFace } = await import('../src/trail/dog/face.js');

const DOG = new URL('../src/trail/dog/', import.meta.url);
// bytes: more than this and a file has been written without compression or holds something else beside the coat
const MOST = { 1024: 262144, 512: 131072 };

// The chunks of a WebP file in the order they lie in it: [name, offset of the payload, length of the payload].
function chunksOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  assert.equal(name(0), 'RIFF');
  assert.equal(name(8), 'WEBP');
  // the container's own length is the whole file: nothing is appended behind it
  assert.equal(view.getUint32(4, true), bytes.length - 8, 'the size field is the length of the file less 8');
  const out = [];
  let o = 12;
  while (o < bytes.length) {
    assert.ok(o + 8 <= bytes.length, 'a chunk header is whole');
    const size = view.getUint32(o + 4, true);
    out.push([name(o), o + 8, size]);
    // a chunk of odd length is followed by one byte of padding
    o += 8 + size + (size & 1);
  }
  assert.equal(o, bytes.length, 'the chunks fill the file to its last byte');
  return out;
}

test('the baked coat files hold picture data only: colour, cover and the header that says so, in the sizes the layout names', () => {
  const sizes = [...new Set(Object.values(ATLAS.size))].sort((a, b) => b - a);
  assert.deepEqual(sizes, [1024, 512]);
  for (const size of sizes) {
    const file = ATLAS.file(size);
    assert.match(file, /^coat-\d+\.webp$/, 'a name that says nothing of its source');
    const bytes = readFileSync(new URL(file, DOG));
    assert.ok(bytes.length < MOST[size], `${file}: ${bytes.length} bytes`);
    const chunks = chunksOf(bytes);
    // no chunk for a colour profile, for camera data or for text, no animation and nothing unknown
    assert.deepEqual(chunks.map((c) => c[0]), ['VP8X', 'ALPH', 'VP8 '], file);
    const [, at, length] = chunks[0];
    assert.equal(length, 10);
    // of the header's flags only the one for an alpha channel is set: the others announce a profile, camera data, text or frames
    assert.equal(bytes[at], 0x10, `${file}: flags ${bytes[at].toString(2)}`);
    assert.deepEqual([bytes[at + 1], bytes[at + 2], bytes[at + 3]], [0, 0, 0]);
    const wide = 1 + bytes[at + 4] + (bytes[at + 5] << 8) + (bytes[at + 6] << 16);
    const high = 1 + bytes[at + 7] + (bytes[at + 8] << 8) + (bytes[at + 9] << 16);
    assert.deepEqual([wide, high], [size, size]);
    // the colour's own frame header agrees: a key frame of the same size, with the start code in its place
    const [, vp8] = chunks[2];
    assert.equal(bytes[vp8] & 1, 0, 'a key frame');
    assert.deepEqual([bytes[vp8 + 3], bytes[vp8 + 4], bytes[vp8 + 5]], [0x9d, 0x01, 0x2a]);
    assert.equal((bytes[vp8 + 6] | (bytes[vp8 + 7] << 8)) & 0x3fff, size);
    assert.equal((bytes[vp8 + 8] | (bytes[vp8 + 9] << 8)) & 0x3fff, size);
    // nowhere in the file a block of text: the marks of the three kinds of metadata a picture file can carry
    const text = bytes.toString('latin1');
    for (const mark of ['Exif', 'http', '<x:', 'ICC_PROFILE', 'acsp', 'XML:']) assert.ok(!text.includes(mark), `${file} holds "${mark}"`);
  }
  // and beside her modules lie the two coats, the two sizes of the picture of her face, the two files of her head and nothing else
  const others = readdirSync(DOG).filter((name) => !name.endsWith('.js'));
  assert.deepEqual(others.sort(), [...sizes.map((size) => ATLAS.file(size)), ...new Set(Object.values(PELT.size).map(PELT.file)), HEAD.file, HEAD.meta].sort());
});

test('the file of her head holds numbers only: strands, the skin under them, her face, from its first byte to its last', async () => {
  const packed = readFileSync(new URL(HEAD.file, DOG));
  if (packed[0] === 0x1f && packed[1] === 0x8b) {
    // a gzip header can carry a name, a remark and an extra field: this one has none of them
    assert.equal(packed[2], 8);
    assert.equal(packed[3], 0, `flags ${packed[3].toString(2)}`);
  }
  const bytes = await unpack(packed);
  const file = parseHead(bytes);
  // the blocks of the format, one after the other, are the whole file: nothing lies between them or behind them
  const fill = (n) => (n + 3) & ~3;
  const { count: n, version } = file;
  const { vertices: v, triangles: t } = file.skin;
  const strands = [6, 2, 2, 1, 1, 1, 3, 1, 1, 3, ...(version > 1 ? [1, 1] : [])].reduce((sum, size) => sum + fill(n * size), 0);
  const skin = [6, 3, 1, 1, ...(version > 2 ? [3] : [])].reduce((sum, size) => sum + fill(v * size), 0) + fill(t * 6);
  const face = file.extra ? readFace(file.extra) : null;
  assert.ok(!file.extra || face, 'what follows the skin is her face');
  assert.equal(16 + strands + skin + (face ? face.bytes : 0), bytes.length);
  // the numbers that go with it: names of measures, one word for the unit and one line on the axes, and else numbers
  const meta = JSON.parse(readFileSync(new URL(HEAD.meta, DOG), 'utf8'));
  const words = [];
  const walk = (x, name) => {
    if (typeof x === 'number') assert.ok(Number.isFinite(x), name);
    else if (x && typeof x === 'object') for (const [key, value] of Object.entries(x)) walk(value, Array.isArray(x) ? name : key);
    else words.push([name, x]);
  };
  walk(meta, 'meta');
  assert.deepEqual(words.map(([name]) => name).sort(), ['frame', 'unit']);
  assert.equal(meta.unit, 'eye spacing');
  assert.match(meta.frame, /^x forward, y up, z her right, origin midway between the eyes$/);
});

test('her modules and their tests say of the coat\'s source that it was baked from reference photographs of the dog, and no more', () => {
  const here = fileURLToPath(import.meta.url);
  const tests = new URL('./', import.meta.url);
  const files = [
    new URL('../src/trail/dog.js', import.meta.url),
    ...readdirSync(DOG).filter((name) => name.endsWith('.js')).map((name) => new URL(name, DOG)),
    ...readdirSync(tests).filter((name) => /^trail-dog-.*\.mjs$/.test(name)).map((name) => new URL(name, tests)),
  ].filter((url) => fileURLToPath(url) !== here);
  assert.ok(files.length >= 24);
  const said = 'baked from reference photographs of the dog';
  let mentions = 0;
  for (const url of files) {
    const lines = readFileSync(url, 'utf8').split('\n');
    lines.forEach((line, n) => {
      // a photograph is named only in the one sentence that may name it; no file of one, no camera's record of one
      const rest = line.split(said).join('');
      if (rest.length < line.length) mentions++;
      assert.ok(!/photo|snapshot|selfie/i.test(rest), `${url.pathname.split('/').pop()}:${n + 1} speaks of a photograph`);
      assert.ok(!/\.(jpe?g|heic|png|dng|tiff?)\b/i.test(rest), `${url.pathname.split('/').pop()}:${n + 1} names an image file`);
      assert.ok(!/\b(exif|xmp|gps)\b/i.test(rest), `${url.pathname.split('/').pop()}:${n + 1} speaks of a camera's record`);
    });
  }
  assert.ok(mentions >= 1);
});

// The page as far as the loader looks at it: a document, a fetch that is counted and fails, and a clock the test moves.
async function offline(run) {
  const real = { fetch: globalThis.fetch, document: globalThis.document, now: performance.now, warn: console.warn };
  const world = { asked: [], clock: 1000 };
  globalThis.document = {};
  globalThis.fetch = async (address) => {
    world.asked.push(String(address));
    throw new Error('offline');
  };
  performance.now = () => world.clock;
  console.warn = () => {};
  try {
    await run(world);
  } finally {
    globalThis.fetch = real.fetch;
    if (real.document === undefined) delete globalThis.document;
    else globalThis.document = real.document;
    performance.now = real.now;
    console.warn = real.warn;
  }
}

function built(tier) {
  const course = createCourse();
  const steps = dogSteps({ course, tier });
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

test('the baked coat is asked for when she is first shown, not when she is built, and after a failed load again from the frame once it has waited', async () => {
  await offline(async (world) => {
    const dog = built('low');
    const bike = { s: 30, speed: 0, phase: 0, lean: 0, air: false };
    const camera = { x: 0, y: 2, z: 5 };
    const frame = () => dog.update(1 / 60, bike, camera, 0);
    assert.equal(world.asked.length, 0, 'built and hidden she fetches nothing');
    assert.equal(dog.coat.state, 'none');
    dog.restart(bike, camera);
    frame();
    assert.equal(world.asked.length, 0, 'a frame of a hidden dog asks for nothing');
    dog.show(true);
    assert.equal(world.asked.length, 1);
    assert.ok(world.asked[0].endsWith(`/src/trail/dog/${ATLAS.file(512)}`), world.asked[0]);
    assert.equal(dog.coat.state, 'loading');
    assert.equal(await dog.coat.ready, false);
    assert.equal(dog.coat.state, 'none', 'a failed load is not the end of her coat');
    // not at once: the frames of the next seconds ask for nothing
    frame();
    world.clock += 4000;
    frame();
    assert.equal(world.asked.length, 1);
    world.clock += 1500;
    frame();
    assert.equal(world.asked.length, 2, 'in view, the frame asks again after the wait');
    assert.equal(await dog.coat.ready, false);
    // hidden she does not ask; shown again she does, for the last time
    dog.show(false);
    world.clock += 6000;
    frame();
    assert.equal(world.asked.length, 2);
    dog.show(true);
    assert.equal(world.asked.length, 3);
    assert.equal(await dog.coat.ready, false);
    assert.equal(dog.coat.state, 'failed');
    world.clock += 60000;
    frame();
    dog.show(false);
    dog.show(true);
    assert.equal(world.asked.length, 3, 'three tries and she keeps the painted coat');
    dog.dispose();
  });
});

test('a build that is given up half way hands back what it had made, and one that was never started leaves nothing', () => {
  const real = THREE.BufferGeometry.prototype.dispose;
  let let_go = 0;
  THREE.BufferGeometry.prototype.dispose = function dispose() {
    let_go++;
    return real.call(this);
  };
  try {
    const course = createCourse();
    // never started: nothing was made
    dogSteps({ course, tier: 'low' }).return();
    assert.equal(let_go, 0);
    // given up while her hair is grown: the figure is there, and it is let go
    const steps = dogSteps({ course, tier: 'low' });
    let last = 0;
    let n = 0;
    for (;;) {
      const step = steps.next();
      assert.ok(!step.done);
      n++;
      if (step.value > last && last >= 0.6) break;
      last = step.value;
    }
    // the shape of a tier is kept from the dog made before, so the figure can be there after two steps
    assert.ok(n >= 2 && last >= 0.6, `given up after ${n} steps at ${last}`);
    const end = steps.return();
    assert.ok(end.done);
    assert.ok(let_go >= 1, 'the figure\'s geometry is disposed');
    // a build that runs to its end keeps all of it
    let_go = 0;
    const dog = built('low');
    assert.equal(let_go, 0);
    dog.dispose();
    assert.ok(let_go >= 2);
  } finally {
    THREE.BufferGeometry.prototype.dispose = real;
  }
});

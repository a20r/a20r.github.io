// The picture of her own coat that lies over the front of her head: the page finds every place of it where the one that made it laid it, with her mouth
// shut or open; every hair of her face lands inside; its numbers mean the light they are said to; its files are pictures and no more; and as long as
// it is not there, or cannot be had, her hairs keep the colours of their own.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';

// the dog imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const THREE = await import('three');
const { createSkeleton } = await import('../src/trail/dog/skeleton.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { HEAD, headPlace, parseHead, placeStrands, unpack } = await import('../src/trail/dog/strand-head.js');
const { PELT, PELT_PARS, peltAt, peltPlace } = await import('../src/trail/dog/pelt.js');
const { dressSteps } = await import('../src/trail/dog/dress.js');
const { createDogCoat, createDogPelt } = await import('../src/trail/dog.js');

const DOG = new URL('../src/trail/dog/', import.meta.url);
const skeleton = createSkeleton();
const file = parseHead(await unpack(readFileSync(new URL(HEAD.file, DOG))));
const meta = JSON.parse(readFileSync(new URL(HEAD.meta, DOG), 'utf8'));
const place = peltPlace(meta, skeleton);

// Where the picture's maker laid places of her head (the file's frame, mouth shut; eye spacings): its own numbers, across and down.
const LAID = [
  [[0.7, -0.05, 0], [0.5, 0.55122]], [[0.5, 0.02, 0.09], [0.46822, 0.510593]], [[0.5, 0.02, -0.09], [0.53178, 0.510593]], [[0.14, 0.22, 0.04], [0.481137, 0.356925]],
  [[-0.06, 0.59, 0.04], [0.48642, 0.254455]], [[-0.6, 0.6, 0], [0.5, 0.137622]], [[0.09, 0.28, 0.32], [0.36795, 0.343638]], [[0.09, 0.28, -0.32], [0.63205, 0.343638]],
  [[0.5, -0.23, 0.38], [0.366802, 0.589935]], [[0.84, -0.43, 0], [0.5, 0.651621]], [[0.53, -0.81, 0], [0.5, 0.766706]], [[0.1, -0.41, 0.6], [0.215126, 0.619013]],
  [[0.1, -0.41, -0.6], [0.784874, 0.619013]], [[-0.35, -0.3, 0.72], [0.102117, 0.478333]],
];
// the same in a few words: equal shares of sight about a point inside her head get equal shares of the picture, whose middle looks a little up
function laid([x, y, z]) {
  const a = (PELT.tilt * Math.PI) / 180;
  const d = [x - PELT.at[0], y - PELT.at[1], z - PELT.at[2]];
  const ahead = Math.cos(a) * d[0] + Math.sin(a) * d[1];
  const up = Math.cos(a) * d[1] - Math.sin(a) * d[0];
  const r = Math.hypot(...d);
  const k = 0.5 / Math.sqrt(2 * r * (r + ahead));
  return [0.5 - k * d[2], 0.5 - k * up];
}
// a place of the file where it stands at the rest pose
function stands([x, y, z]) {
  const { c, s, at, unit } = headPlace(meta);
  return [at[0] + unit * (c * x - s * y), at[1] + unit * (s * x + c * y), at[2] + unit * z];
}

test('a place of her head lies in the picture where the picture\'s maker laid it', () => {
  const out = [0, 0];
  for (const [p, want] of LAID) {
    const mine = laid(p);
    peltAt(place, stands(p), 0, out);
    for (let k = 0; k < 2; k++) {
      assert.ok(Math.abs(mine[k] - want[k]) < 2e-6, `${p}: ${mine} for ${want}`);
      assert.ok(Math.abs(out[k] - want[k]) < 2e-6, `${p} on her: ${out} for ${want}`);
    }
  }
});

test('every hair of her face lands inside the picture, clear of the corner that holds its depth, and those of her jaw where they lie with her mouth shut', (ctx) => {
  const out = [0, 0];
  const corner = PELT.deep.corner + 0.01;
  let worn = 0;
  let jaws = 0;
  let far = 0;
  for (const _ of placeStrands(file, meta, skeleton, (i, s) => {
    let jaw = 0;
    let skull = 0;
    for (let k = 0; k < 4; k++) {
      if (s.si[k] === skeleton.index.jaw) jaw += s.sw[k];
      if (s.si[k] === skeleton.index.head) skull += s.sw[k];
    }
    if (jaw + skull < 0.9) return;
    worn++;
    peltAt(place, s.p, jaw, out);
    assert.ok(out[0] > 0 && out[0] < 1 && out[1] > 0 && out[1] < 1 && !(out[0] < corner && out[1] < corner), `strand ${i} at ${out}`);
    if (jaw > 0.5) jaws++;
    const want = laid([0, 1, 2].map((k) => file.position[i * 3 + k] / 8192));
    far = Math.max(far, Math.hypot(out[0] - want[0], out[1] - want[1]) * PELT.size.desktop);
  }));
  ctx.diagnostic(`${worn} of ${file.count} strands, ${jaws} of them on her jaw, at most ${far.toFixed(3)} texels from where the file has them`);
  assert.ok(worn > file.count * 0.5 && jaws > 2000);
  assert.ok(far < 0.5, `${far} texels`);
});

test('the picture\'s numbers are what a hair shows in the light they are kept in, and a parabola through three of them carries that light over to another', () => {
  // the tone curve of the page and the print curve of her coat (tint.js), for light over the curve's 0.6
  const film = (v) => {
    const d = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
    const t = Math.min(Math.max((d - 0.05) / 0.35, 0), 1);
    const k = t * t * (3 - 2 * t);
    return d * (1 - k) + (1 - (1 - d) ** 1.7) * k;
  };
  const shown = (x) => (x < 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  PELT.sends.forEach((a, i) => assert.ok(Math.abs(shown(film(a * PELT.light)) - PELT.shows[i]) < 2e-3, `${a} shows as ${shown(film(a * PELT.light))}`));
  // the shader's short way back from a number to how much light the hair sends back
  const text = PELT_PARS.match(/return exp\( - ([\d.]+) \+ ([\d.]+) \* log\( c \) \+ c \* \( ([\d.]+) - ([\d.]+) \* c \) \+ ([\d.]+) \* e \* e \);/);
  assert.ok(text, 'peltSends as it is known here');
  const [k0, k1, k2, k3, k4] = text.slice(1).map(Number);
  const sends = (c) => Math.exp(-k0 + k1 * Math.log(c) + c * (k2 - k3 * c) + k4 * c ** 8);
  for (let c = 0.05; c <= 0.951; c += 0.05) assert.ok(Math.abs(shown(film(sends(c) * PELT.light)) - c) < 0.02, `${c} comes back as ${shown(film(sends(c) * PELT.light))}`);
  // in more and in less light: three values are looked up, the rest lie on the parabola. It may miss a middle grey in half the light by a shade; her
  // black, where the eye sees every step, it may not
  const through = (ys, x) => PELT.shows.reduce((sum, xi, i) => sum + ys[i] * PELT.shows.reduce((w, xk, k) => (k === i ? w : (w * (x - xk)) / (xi - xk)), 1), 0);
  for (const [light, most] of [[0.5, 0.1], [0.7, 0.055], [0.8, 0.035], [1, 0.01], [1.25, 0.025], [1.4, 0.035], [2, 0.055]]) {
    const ys = PELT.sends.map((a) => shown(film(a * PELT.light * light)));
    for (let c = 0.03; c <= 0.971; c += 0.01) {
      const want = shown(film(sends(c) * PELT.light * light));
      const off = Math.abs(through(ys, c) - want);
      assert.ok(off < (c < 0.155 ? Math.min(most, 0.03) : most), `${c.toFixed(2)} in ${light} of the light: ${through(ys, c)} for ${want}`);
    }
  }
});

test('the files are pictures and no more: colour and cover in the sizes of the tiers, small enough to fetch with her head, no word in them', () => {
  const sizes = [...new Set(Object.values(PELT.size))];
  assert.deepEqual(Object.keys(PELT.size).sort(), ['desktop', 'low', 'phone']);
  assert.ok(PELT.size.low < PELT.size.desktop, 'the low tier has a smaller one');
  assert.deepEqual(readdirSync(DOG).filter((name) => /^pelt-/.test(name)).sort(), sizes.map(PELT.file).sort());
  for (const size of sizes) {
    const bytes = readFileSync(new URL(PELT.file(size), DOG));
    assert.ok(bytes.length < 700 * 1024, `${bytes.length} bytes`);
    const name = (at) => bytes.toString('latin1', at, at + 4);
    assert.deepEqual([name(0), name(8)], ['RIFF', 'WEBP']);
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8, 'nothing is appended');
    const chunks = [];
    for (let at = 12; at < bytes.length; at += 8 + bytes.readUInt32LE(at + 4) + (bytes.readUInt32LE(at + 4) & 1)) chunks.push([name(at), at + 8]);
    assert.deepEqual(chunks.map((c) => c[0]), ['VP8X', 'ALPH', 'VP8 ']);
    const at = chunks[0][1];
    assert.equal(bytes[at], 0x10, 'a cover, and no profile, no camera\'s record, no text, no frames');
    assert.deepEqual([bytes.readUIntLE(at + 4, 3) + 1, bytes.readUIntLE(at + 7, 3) + 1], [size, size]);
  }
});

test('she wears it on the hair of her head by a uniform alone: no mesh, no material and no program more, and without it each hair has its own colour', () => {
  const figure = createFigure({ skeleton, tier: 'low' });
  const it = dressSteps({ figure, tier: 'low', head: { file, meta }, seed: 3 });
  let r = it.next();
  while (!r.done) r = it.next();
  const dress = r.value;
  const { material, uniforms } = dress.strands;
  const none = uniforms.uPelt.value;
  assert.equal(none.image.width, 1);
  assert.equal(none.image.data[3], 0, 'worn nowhere');
  const before = [material.version, dress.materials.length, figure.group.children.length];
  const texture = new THREE.Texture();
  dress.wear(texture);
  assert.equal(uniforms.uPelt.value, texture);
  dress.wear(null);
  assert.equal(uniforms.uPelt.value, none);
  assert.deepEqual([material.version, dress.materials.length, figure.group.children.length], before);
  // the numbers the shader lays it by are those of the test above
  assert.deepEqual(uniforms.uPeltAt.value.toArray().map(Math.fround), place.at.map(Math.fround));
  assert.deepEqual(uniforms.uPeltShut.value.toArray().map(Math.fround), place.shut.map(Math.fround));
  assert.equal(uniforms.uPeltJaw.value, skeleton.index.jaw);
  dress.dispose();
  figure.dispose();
});

test('it is asked for with the baked coat, the veil waits for both, a load that fails is tried again later and does not keep the coat off her', async (ctx) => {
  const figure = createFigure({ skeleton, tier: 'low' });
  const worn = [];
  assert.equal(createDogPelt(() => {}, 'low').size, PELT.size.low);
  assert.equal(createDogPelt(() => {}, 'phone').size, PELT.size.phone);
  // under node there is nothing to load with
  const still = createDogPelt((t) => worn.push(t), 'low');
  assert.deepEqual([still.load(), still.state, still.texture], [null, 'none', null]);
  // a page whose server has neither file
  const asked = [];
  ctx.mock.method(console, 'warn', () => {});
  const before = [globalThis.document, globalThis.fetch];
  globalThis.document = {};
  globalThis.fetch = async (url) => (asked.push(String(url).split('/').pop()), { ok: false, status: 404 });
  try {
    const coat = createDogCoat(figure, 'low');
    const pelt = createDogPelt((t) => worn.push(t), 'low');
    coat.also = pelt;
    assert.equal(await coat.load(), false);
    assert.deepEqual(asked.sort(), ['coat-512.webp', PELT.file(PELT.size.low)].sort());
    assert.deepEqual([pelt.state, pelt.texture, await pelt.ready], ['none', null, false]);
    await pelt.load();
    assert.equal(asked.length, 2, 'not at once again');
    assert.deepEqual(worn, [], 'nothing was put on her');
    pelt.release();
    pelt.dispose();
    assert.deepEqual(worn, [null], 'and she is left without it');
    coat.dispose();
  } finally {
    [globalThis.document, globalThis.fetch] = before;
  }
  figure.dispose();
});

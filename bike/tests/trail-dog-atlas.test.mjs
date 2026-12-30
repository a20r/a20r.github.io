// Fiona's texture layout: every triangle of her coat has a place in one atlas, no chart folds or lies over another, the density of every
// chart is as stated, the hair cards root inside their charts, she looks as before while no atlas is there, and nothing of it costs a frame.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';

// the dog imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + 'addons/' + s.slice(13), shortCircuit: true }; return n(s, c); }`)}`, import.meta.url);

const { DataTexture, Matrix4, ShaderLib } = await import('three');
const { POSES, createSkeleton, createPose, setPose } = await import('../src/trail/dog/skeleton.js');
const { PART, buildShape } = await import('../src/trail/dog/shape.js');
const { createFigure, CALM } = await import('../src/trail/dog/figure.js');
const { createFur } = await import('../src/trail/dog/fur.js');
const { createDogCoat } = await import('../src/trail/dog.js');
const { ATLAS, CHARTS, CHART, MAPS, PLACE, atlasFrame, atlasGlsl, atlasUv, chartRect, layoutOf, surfacesOf } = await import('../src/trail/dog/atlas.js');

const TIERS = ['desktop', 'phone', 'low'];
const SURFACES = ['head', 'body', 'earR', 'earL', 'eyeR', 'eyeL', 'tongue', 'teeth', 'collar'];
const HEAD_CHARTS = [CHART.face, CHART.jaw, CHART.nape, CHART.nose];
const skeleton = createSkeleton();
const F = atlasFrame(skeleton);
const figures = {};
const furs = {};
const shapes = {};
const layouts = {};
for (const tier of TIERS) {
  figures[tier] = createFigure({ skeleton, tier });
  furs[tier] = createFur({ figure: figures[tier], tier, seed: 1 });
  shapes[tier] = buildShape({ skeleton, tier });
  layouts[tier] = layoutOf(F, shapes[tier]);
}
const B = ATLAS.base;

// every triangle of a layout: its corners in the atlas (texels at the base size), its area on her (m2) and its chart
function* triangles(tier) {
  const L = layouts[tier];
  const P = shapes[tier].position;
  const src = shapes[tier].index;
  for (let t = 0; t < L.chart.length; t++) {
    const i = [L.index[t * 3], L.index[t * 3 + 1], L.index[t * 3 + 2]];
    const o = [src[t * 3] * 3, src[t * 3 + 1] * 3, src[t * 3 + 2] * 3];
    const ux = P[o[1]] - P[o[0]], uy = P[o[1] + 1] - P[o[0] + 1], uz = P[o[1] + 2] - P[o[0] + 2];
    const vx = P[o[2]] - P[o[0]], vy = P[o[2] + 1] - P[o[0] + 1], vz = P[o[2] + 2] - P[o[0] + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const uv = i.map((k) => [L.uv[k * 2] * B, L.uv[k * 2 + 1] * B]);
    const signed = 0.5 * ((uv[1][0] - uv[0][0]) * (uv[2][1] - uv[0][1]) - (uv[2][0] - uv[0][0]) * (uv[1][1] - uv[0][1]));
    // the body's skin inside the head reads the head's charts and owns no texel
    const second = SURFACES[L.surface[t]] === 'body' && HEAD_CHARTS.includes(L.chart[t]);
    yield { t, chart: L.chart[t], surface: SURFACES[L.surface[t]], area, uv, signed, second };
  }
}

test('one atlas for the whole dog: 1024 on desktop and phone, 512 on low, a file for each size, every chart placed inside it', () => {
  assert.deepEqual(ATLAS.size, { desktop: 1024, phone: 1024, low: 512 });
  assert.equal(ATLAS.file(1024), 'coat-1024.webp');
  assert.equal(ATLAS.file(512), 'coat-512.webp');
  assert.deepEqual(CHARTS, ['face', 'jaw', 'nape', 'nose', 'eyeR', 'eyeL', 'earOutR', 'earOutL', 'earInR', 'earInL', 'back', 'chest', 'belly', 'legFR', 'legFL', 'legHR', 'legHL', 'tail']);
  let most = 0;
  for (let c = 0; c < CHARTS.length; c++) {
    const r = chartRect(c);
    assert.ok(r, CHARTS[c]);
    assert.ok(r.x >= ATLAS.pad && r.y >= ATLAS.pad && r.x + r.w <= B - ATLAS.pad && r.y + r.h <= B - ATLAS.pad, `${CHARTS[c]} lies inside the atlas with its padding`);
    assert.ok(r.texelsPerMm[0] > 0 && r.texelsPerMm[0] <= r.density && r.density <= r.texelsPerMm[1], `${CHARTS[c]} states its density`);
    if (c !== CHART.face) most = Math.max(most, r.w * r.h);
  }
  const face = chartRect(CHART.face);
  assert.ok(face.w * face.h > 2 * most, 'the face has the most texels by far');
  assert.ok(face.density > 2.5, 'the face has more than two and a half texels to the millimetre');
  for (const name of ['nose', 'eyeR', 'eyeL']) assert.ok(chartRect(CHART[name]).density > face.density, `${name} is a tile of its own, finer than the face`);
});

test('every triangle of her surface has a place: a chart, or the empty corner for what the code draws', (ctx) => {
  for (const tier of TIERS) {
    const L = layouts[tier];
    assert.equal(L.index.length, shapes[tier].index.length, 'the cut keeps every triangle');
    assert.equal(L.chart.length, L.index.length / 3);
    for (let i = 0; i < L.uv.length; i++) assert.ok(Number.isFinite(L.uv[i]) && L.uv[i] > 0 && L.uv[i] < 1);
    const none = {};
    const all = {};
    for (const tri of triangles(tier)) {
      all[tri.surface] = (all[tri.surface] || 0) + tri.area;
      if (tri.chart < 0) {
        none[tri.surface] = (none[tri.surface] || 0) + tri.area;
        for (const p of tri.uv) assert.ok(Math.abs(p[0] - ATLAS.none[0] * B) < 1e-3 && Math.abs(p[1] - ATLAS.none[1] * B) < 1e-3, 'no chart: the empty corner');
        continue;
      }
      const r = chartRect(tri.chart);
      for (const p of tri.uv) assert.ok(p[0] >= r.x - 0.5 && p[0] <= r.x + r.w + 0.5 && p[1] >= r.y - 0.5 && p[1] <= r.y + r.h + 0.5, `${tier} ${CHARTS[tri.chart]}: a corner outside its chart`);
      // a chart belongs to its surface
      const home = tri.chart <= CHART.nose ? ['head', 'body'] : tri.chart <= CHART.eyeL ? ['eyeR', 'eyeL'] : tri.chart <= CHART.earInL ? ['earR', 'earL'] : ['body'];
      assert.ok(home.includes(tri.surface), `${CHARTS[tri.chart]} on ${tri.surface}`);
    }
    // the ears and the eye caps are charted whole; the head keeps the inside of the mouth and the skin under the eye caps for the code,
    // the body its soles, the ends of its tubes and what lies inside the head; tongue, teeth and collar are drawn in code
    // (a sliver that would lie under its neighbour in the atlas may lose its place: under a fiftieth of the surface)
    // the rim of an eye cap dips under the lid, where the code's black is all there is to see
    for (const s of ['eyeR', 'eyeL']) assert.ok((none[s] || 0) / all[s] < 0.2, `${tier} ${s}: ${(100 * (none[s] || 0) / all[s]).toFixed(1)} % has no chart`);
    for (const s of ['earR', 'earL']) assert.ok((none[s] || 0) / all[s] < 0.03, `${tier} ${s}: ${(100 * (none[s] || 0) / all[s]).toFixed(1)} % has no chart`);
    assert.ok(none.head / all.head < 0.2, `${tier}: ${(100 * none.head / all.head).toFixed(1)} % of the head has no chart`);
    assert.ok(none.body / all.body < 0.06, `${tier}: ${(100 * none.body / all.body).toFixed(1)} % of the body has no chart`);
    for (const s of ['tongue', 'teeth', 'collar']) assert.equal(none[s], all[s], s);
    ctx.diagnostic(`${tier}: ${L.from.length} vertices after the cut (${shapes[tier].position.length / 3} before), no chart on ${(100 * none.head / all.head).toFixed(1)} % of the head and ${(100 * none.body / all.body).toFixed(1)} % of the body`);
  }
});

test('the function from the rest position to the atlas is the one the mesh carries, and a seam doubles its vertices', () => {
  const out = [0, 0];
  for (const tier of ['desktop', 'low']) {
    const L = layouts[tier];
    const P = shapes[tier].position;
    for (let v = 0; v < L.from.length; v++) {
      const o = L.from[v] * 3;
      atlasUv(F, L.chartOfVertex[v], P[o], P[o + 1], P[o + 2], L.turn[v], out);
      assert.ok(Math.abs(out[0] - L.uv[v * 2]) < 1e-6 && Math.abs(out[1] - L.uv[v * 2 + 1]) < 1e-6);
    }
    // no triangle spans two charts: its three corners are vertices of its own chart
    for (let t = 0; t < L.chart.length; t++) for (let k = 0; k < 3; k++) assert.equal(L.chartOfVertex[L.index[t * 3 + k]], L.chart[t]);
    assert.ok(L.from.length > P.length / 3, 'vertices on a seam are there once for each side');
    assert.ok(L.from.length < 1.45 * (P.length / 3), 'and the cut adds less than half as many again');
  }
});

test('no chart folds, and no two pieces of her surface share texels beyond a few on a seam', (ctx) => {
  for (const tier of TIERS) {
    const size = ATLAS.size[tier];
    const k = size / B;
    const count = new Uint8Array(size * size);
    const owner = new Int8Array(size * size).fill(-1);
    let mixed = 0;
    for (const tri of triangles(tier)) {
      if (tri.chart < 0) continue;
      assert.ok(tri.signed > 0, `${tier} ${CHARTS[tri.chart]}: triangle ${tri.t} is turned over in the atlas`);
      if (tri.second) continue;
      const [a, b, c] = tri.uv.map((p) => [p[0] * k, p[1] * k]);
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const l1 = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / d;
        const l2 = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / d;
        if (l1 > 1e-6 && l2 > 1e-6 && l1 + l2 < 1 - 1e-6) {
          const at = y * size + x;
          if (count[at] && owner[at] !== tri.chart) mixed++;
          if (count[at] < 255) count[at]++;
          owner[at] = tri.chart;
        }
      }
    }
    let one = 0;
    let shared = 0;
    for (let i = 0; i < count.length; i++) {
      if (count[i] === 1) one++;
      else if (count[i] > 1) shared++;
    }
    assert.equal(mixed, 0, `${tier}: no texel belongs to two charts`);
    assert.ok(shared / (one + shared) < 0.002, `${tier}: ${shared} texels of ${one + shared} are shared by two triangles of a chart`);
    assert.ok((one + shared) / count.length > 0.4, `${tier}: ${((100 * (one + shared)) / count.length).toFixed(0)} % of the atlas is used`);
    // the empty corner stays empty, and clear of every chart by the padding
    const edge = Math.ceil(2 * ATLAS.pad * k);
    for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) assert.equal(count[y * size + x], 0, 'the empty corner');
    // between two charts there are at least pad texels at the base size: the nearest texels of two charts, by a walk outwards
    let gap = Infinity;
    const reach = Math.ceil(ATLAS.pad * k);
    for (let y = 0; y < size && gap >= reach; y++) for (let x = 0; x < size; x++) {
      const c = owner[y * size + x];
      if (c < 0) continue;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const o = owner[yy * size + xx];
        if (o >= 0 && o !== c) gap = Math.min(gap, Math.max(Math.abs(dx), Math.abs(dy)) - 1);
      }
    }
    assert.ok(gap >= reach, `${tier}: two charts come within ${gap} texels of each other`);
    ctx.diagnostic(`${tier} at ${size}: ${one + shared} texels in use (${((100 * (one + shared)) / count.length).toFixed(0)} %), ${shared} shared within a chart, charts at least ${reach} texels apart`);
  }
});

test('the density of every chart is as stated, and the face is nearly free of stretch', (ctx) => {
  for (const tier of ['desktop', 'low']) {
    const by = CHARTS.map(() => []);
    for (const tri of triangles(tier)) {
      if (tri.chart < 0 || tri.second || !(tri.area > 0)) continue;
      // texels to the millimetre: the root of the area in the atlas over the area on her
      by[tri.chart].push([Math.sqrt(tri.signed / tri.area) / 1000, tri.area, tri]);
    }
    for (let c = 0; c < CHARTS.length; c++) {
      const r = chartRect(c);
      const total = by[c].reduce((s, e) => s + e[1], 0);
      const sorted = by[c].slice().sort((a, b) => a[0] - b[0]);
      let acc = 0;
      let median = 0;
      let inside = 0;
      for (const e of sorted) {
        if (acc < total / 2 && acc + e[1] >= total / 2) median = e[0];
        acc += e[1];
        if (e[0] >= r.texelsPerMm[0] / 1.2 && e[0] <= r.texelsPerMm[1] * 1.2) inside += e[1];
      }
      assert.ok(median >= r.texelsPerMm[0] && median <= r.texelsPerMm[1], `${tier} ${CHARTS[c]}: median ${median.toFixed(2)} texels to the millimetre, stated ${r.texelsPerMm.map((x) => x.toFixed(2))}`);
      assert.ok(inside / total > 0.93, `${tier} ${CHARTS[c]}: ${(100 * inside / total).toFixed(0)} % of its area within the stated density`);
      if (tier === 'desktop') ctx.diagnostic(`${CHARTS[c].padEnd(8)} ${Math.round(r.w)} x ${Math.round(r.h)} texels, ${r.density.toFixed(2)} texels to the millimetre (${r.texelsPerMm[0].toFixed(2)} to ${r.texelsPerMm[1].toFixed(2)}), median on the mesh ${median.toFixed(2)}`);
    }
  }
  // stretch: the longer over the shorter side of what a square of her skin becomes in the atlas
  const stretched = (tier, chart) => {
    const P = shapes[tier].position;
    const src = shapes[tier].index;
    let over = 0;
    let total = 0;
    for (const tri of triangles(tier)) {
      if (tri.chart !== chart || tri.second) continue;
      const o = [src[tri.t * 3] * 3, src[tri.t * 3 + 1] * 3, src[tri.t * 3 + 2] * 3];
      const e1 = [P[o[1]] - P[o[0]], P[o[1] + 1] - P[o[0] + 1], P[o[1] + 2] - P[o[0] + 2]];
      const e2 = [P[o[2]] - P[o[0]], P[o[2] + 1] - P[o[0] + 1], P[o[2] + 2] - P[o[0] + 2]];
      const l1 = Math.hypot(...e1);
      const x2 = (e2[0] * e1[0] + e2[1] * e1[1] + e2[2] * e1[2]) / l1;
      const y2 = Math.sqrt(Math.max(1e-18, e2[0] ** 2 + e2[1] ** 2 + e2[2] ** 2 - x2 * x2));
      // the map's matrix from the triangle's own plane to the atlas, and its two stretches
      const a = (tri.uv[1][0] - tri.uv[0][0]) / l1, c = (tri.uv[1][1] - tri.uv[0][1]) / l1;
      const b = (tri.uv[2][0] - tri.uv[0][0] - a * x2) / y2, d = (tri.uv[2][1] - tri.uv[0][1] - c * x2) / y2;
      const s = a * a + b * b + c * c + d * d;
      const det = Math.abs(a * d - b * c);
      const big = Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * det * det))) / 2);
      const ratio = big / Math.max(1e-12, det / big);
      total += tri.area;
      if (ratio > 1.5) over += tri.area;
    }
    return over / total;
  };
  const face = stretched('desktop', CHART.face);
  ctx.diagnostic(`face: ${(100 * face).toFixed(1)} % of its area is stretched more than 1.5 to 1 (the root of the muzzle and the corners of the mouth)`);
  assert.ok(face < 0.05, `${(100 * face).toFixed(1)} % of the face is stretched more than 1.5 to 1`);
  for (const name of ['nape', 'earOutR', 'earOutL', 'earInR', 'earInL', 'back', 'chest']) {
    const s = stretched('desktop', CHART[name]);
    // the chest's map was fitted to a rounder chest and gives a little at its sides
    assert.ok(s < (name === 'chest' ? 0.1 : 0.05), `${name}: ${(100 * s).toFixed(1)} % stretched more than 1.5 to 1`);
  }
  // the walls of the nostrils turn away from the tile's plane; the tile is half again as fine as the face, so what is stretched there still holds as much
  assert.ok(stretched('desktop', CHART.nose) < 0.18, `nose: ${(100 * stretched('desktop', CHART.nose)).toFixed(1)} % stretched more than 1.5 to 1`);
  // an eye cap is part of a ball: its rim, which lies under the lids, cannot lie flat, and the middle that shows does
  for (const name of ['eyeR', 'eyeL']) assert.ok(stretched('desktop', CHART[name]) < 0.3, `${name}: ${(100 * stretched('desktop', CHART[name])).toFixed(1)} % stretched more than 1.5 to 1`);
  // the belly and the legs are coarse tubes with their seams inside: stretched more, and stated so
  for (const name of ['jaw', 'belly', 'legFR', 'legFL', 'legHR', 'legHL', 'tail']) assert.ok(stretched('desktop', CHART[name]) < 0.45, `${name}: ${(100 * stretched('desktop', CHART[name])).toFixed(1)} % stretched more than 1.5 to 1`);
});

test('the figure carries the layout: texture coordinates on a mesh cut along the seams, and a second figure shares the cut', () => {
  for (const tier of TIERS) {
    const fig = figures[tier];
    const g = fig.mesh.geometry;
    const L = layouts[tier];
    assert.equal(g.attributes.uv.itemSize, 2);
    assert.equal(g.attributes.uv.count, g.attributes.position.count);
    assert.equal(g.attributes.position.count, L.from.length);
    assert.equal(fig.counts.vertices, L.from.length);
    assert.deepEqual(Array.from(g.attributes.uv.array), Array.from(L.uv));
    assert.deepEqual(Array.from(g.index.array), Array.from(L.index));
    assert.deepEqual(Array.from(fig.layout.chart), Array.from(L.chart));
    for (const name of ['normal', 'color', 'dogLook', 'dogFlow', 'skinIndex', 'skinWeight']) assert.equal(g.attributes[name].count, L.from.length, name);
    // a doubled vertex is the same point with the same normal and the same bones: the light and the pose see no seam
    const P = shapes[tier].position;
    for (let v = 0; v < L.from.length; v += 7) for (let k = 0; k < 3; k++) assert.equal(g.attributes.position.array[v * 3 + k], P[L.from[v] * 3 + k]);
  }
  const again = createFigure({ skeleton, tier: 'desktop' });
  assert.equal(again.mesh.geometry.attributes.uv.array, figures.desktop.mesh.geometry.attributes.uv.array);
  assert.equal(again.mesh.geometry.attributes.position.array, figures.desktop.mesh.geometry.attributes.position.array);
  again.dispose();
});

test('with no atlas she looks as before: an empty texture stands in from the first compile, and the atlas arrives as a value', () => {
  const fig = figures.desktop;
  const fur = furs.desktop;
  const none = fig.atlas.none;
  assert.ok(none instanceof DataTexture);
  assert.deepEqual([none.image.width, none.image.height, Array.from(none.image.data)], [1, 1, [0, 0, 0, 0]], 'one texel with no cover');
  assert.equal(fig.atlas.uniform.value, none);
  assert.equal(fig.atlas.calm.value, CALM);
  assert.ok(CALM > 0 && CALM <= 1);
  // both programs read the same uniform object, and have it from their first compile
  const coat = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  fig.materials[0].onBeforeCompile(coat);
  const hair = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  fur.material.onBeforeCompile(hair);
  assert.equal(coat.uniforms.uDogAtlas, fig.atlas.uniform);
  assert.equal(hair.uniforms.uDogAtlas, fig.atlas.uniform);
  assert.equal(coat.uniforms.uDogCalm, fig.atlas.calm);
  assert.ok(coat.vertexShader.includes('vDogUv = uv'));
  assert.ok(coat.fragmentShader.includes('texture2D( uDogAtlas, vDogUv )'));
  // the cover is the atlas' alpha, and nothing where there is no chart; with no cover every term of the baked coat is nought
  assert.ok(/float dogCover = smoothstep\( [\d.]+, [\d.]+, dogA\.a \) \* step\( [\d.]+, max\( vDogUv\.x, vDogUv\.y \) \);/.test(coat.fragmentShader));
  assert.ok(coat.fragmentShader.includes('dogC += ( dogA.rgb - dogC ) * dogCover'));
  assert.ok(coat.fragmentShader.includes('dogCalm = uDogCalm * dogCover'));
  assert.ok(coat.fragmentShader.indexOf('dogC += ( dogA.rgb - dogC ) * dogCover') < coat.fragmentShader.indexOf('diffuseColor.rgb = dogC'));
  // the collar is drawn after the baked coat is read and never takes it
  const band = coat.fragmentShader.indexOf(`vDogLook.x > ${(PART.plain + 0.5).toFixed(1)}`);
  assert.ok(band > coat.fragmentShader.indexOf('dogCalm = uDogCalm * dogCover') && band < coat.fragmentShader.indexOf('if ( ! dogEye ) dogC +='));
  assert.ok(hair.vertexShader.includes('textureLod( uDogAtlas, furCoat.xy'));
  // the colour is swapped in the vertex shader, before the card's own colour reaches the strands: the hair's fragment shader is the one it had
  assert.ok(hair.vertexShader.includes('vColor.rgb += ( furA.rgb * furCoat.z'));
  assert.ok(!hair.fragmentShader.includes('uDogAtlas'));
  for (const text of [coat.vertexShader, coat.fragmentShader, hair.vertexShader, hair.fragmentShader]) assert.ok(!/NaN|undefined|Infinity/.test(text));
  // handing the atlas in changes a value and nothing else: no material is marked for a new program
  const versions = [fig.materials[0].version, fur.material.version];
  const atlas = new DataTexture(new Uint8Array(4 * 4 * 4).fill(255), 4, 4);
  fig.setAtlas(atlas);
  assert.equal(fig.atlas.uniform.value, atlas);
  assert.equal(hair.uniforms.uDogAtlas.value, atlas, 'the hair reads it in the same instant');
  fig.setAtlas(null);
  assert.equal(fig.atlas.uniform.value, none);
  assert.deepEqual([fig.materials[0].version, fur.material.version], versions);
  atlas.dispose();
});

test('under node nothing is loaded and nothing is asked for', async () => {
  const fig = createFigure({ skeleton, tier: 'low' });
  const coat = createDogCoat(fig, 'low');
  assert.equal(coat.size, 512);
  assert.equal(createDogCoat(fig, 'phone').size, 1024);
  assert.equal(coat.load(), null);
  assert.equal(coat.state, 'none');
  assert.equal(coat.texture, null);
  coat.release();
  coat.dispose();
  assert.equal(fig.atlas.uniform.value, fig.atlas.none);
  fig.dispose();
});

test('every hair card reads the atlas at its root: inside the chart of the triangle it grows from, whiskers nowhere', (ctx) => {
  for (const tier of TIERS) {
    const fig = figures[tier];
    const fur = furs[tier];
    const g = fig.mesh.geometry;
    const UV = g.attributes.uv.array;
    const I = g.index.array;
    const coat = fur.mesh.geometry.attributes.furCoat;
    assert.equal(coat.itemSize, 4);
    assert.equal(coat.count, fur.mesh.geometry.attributes.position.count);
    const n = fur.roots.tri.length;
    assert.equal(n, fur.counts.cards);
    let charted = 0;
    let bare = 0;
    for (let i = 0; i < n; i++) {
      const t = fur.roots.tri[i];
      const c = fig.layout.chart[t];
      const u = fur.roots.uv[i * 2] * B;
      const v = fur.roots.uv[i * 2 + 1] * B;
      const isNone = Math.abs(u - ATLAS.none[0] * B) < 1e-3 && Math.abs(v - ATLAS.none[1] * B) < 1e-3;
      if (c < 0) {
        assert.ok(isNone, 'a root on skin with no chart reads the empty corner');
        bare++;
        continue;
      }
      if (isNone) {
        // a whisker keeps its own white
        bare++;
        continue;
      }
      charted++;
      const r = chartRect(c);
      assert.ok(u >= r.x && u <= r.x + r.w && v >= r.y && v <= r.y + r.h, `${tier}: a root outside the chart ${CHARTS[c]}`);
      // inside its own triangle in the atlas
      const a = [UV[I[t * 3] * 2] * B, UV[I[t * 3] * 2 + 1] * B], b = [UV[I[t * 3 + 1] * 2] * B, UV[I[t * 3 + 1] * 2 + 1] * B], d = [UV[I[t * 3 + 2] * 2] * B, UV[I[t * 3 + 2] * 2 + 1] * B];
      const det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      const l1 = ((u - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (v - a[1])) / det;
      const l2 = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / det;
      assert.ok(l1 > -1e-3 && l2 > -1e-3 && l1 + l2 < 1 + 1e-3, `${tier}: a root outside its triangle`);
    }
    const drawn = n - fur.counts.zones.whisker;
    assert.ok(charted / drawn > 0.9, `${tier}: ${charted} of ${drawn} cards of the coat read the atlas`);
    // every vertex of a card carries the card's root, its shade and its frost
    const A = coat.array;
    const pos = fur.mesh.geometry.attributes.furRoot.array;
    for (let v = 1; v < coat.count; v++) {
      const same = pos[v * 3] === pos[v * 3 - 3] && pos[v * 3 + 1] === pos[v * 3 - 2] && pos[v * 3 + 2] === pos[v * 3 - 1];
      if (same) for (let k = 0; k < 4; k++) assert.equal(A[v * 4 + k], A[v * 4 - 4 + k]);
      assert.ok(A[v * 4 + 2] > 0 && A[v * 4 + 2] <= 1 && A[v * 4 + 3] >= 0 && A[v * 4 + 3] <= 1);
    }
    ctx.diagnostic(`${tier}: ${charted} of ${n} cards read the atlas at their root, ${bare} keep the painted colour`);
  }
});

test('the layout costs nothing a frame: a pose and an update allocate nothing', (ctx) => {
  const fig = figures.desktop;
  const fur = furs.desktop;
  const pose = createPose(skeleton);
  setPose(skeleton, POSES.stand, pose);
  const world = new Matrix4().elements;
  const N = 5000;
  const DT = 1 / 60;
  // whole seconds for the clock: a fraction made here would be a number allocated by this loop, not by her
  const run = () => {
    for (let i = 0; i < N; i++) {
      fig.setPose(pose);
      fur.update(DT, pose, world, null, i);
    }
  };
  run();
  let bytes = Infinity;
  for (let round = 0; round < 6; round++) {
    const h0 = getHeapStatistics().used_heap_size;
    run();
    const grown = getHeapStatistics().used_heap_size - h0;
    if (grown >= 0) bytes = Math.min(bytes, grown / N);
  }
  ctx.diagnostic(`a pose and a coat update: ${bytes.toFixed(2)} bytes of heap a frame`);
  assert.ok(bytes < 2, `${bytes.toFixed(2)} bytes a frame`);
  // one texture more and nothing else: the same two materials, the same draw calls
  assert.equal(fig.materials.length, 1);
  assert.equal(fur.materials.length, 1);
  assert.equal(fur.counts.drawCalls, 1);
  assert.equal(fur.counts.programs, 1);
  fur.reset();
});

test('the same function as shader text: every chart, the tables of the page, nothing left open', () => {
  const text = atlasGlsl(F);
  assert.ok(text.includes('vec2 dogAtlasUv( int chart, vec3 p, float turn )'));
  for (let c = 0; c < CHARTS.length; c++) assert.ok(text.includes(`if ( chart == ${c} )`), CHARTS[c]);
  for (const name of Object.keys(MAPS)) assert.ok(text.includes(`dogFlat_${name}( vec3 q )`), name);
  assert.ok(!/NaN|undefined|Infinity/.test(text));
  assert.equal(Object.keys(PLACE).length, CHARTS.length);
  assert.deepEqual(Array.from(surfacesOf(shapes.low)).length, shapes.low.index.length / 3);
});

test('release and dispose hand the empty texture back with the rest', () => {
  const fig = createFigure({ skeleton, tier: 'low' });
  let gone = 0;
  fig.atlas.none.addEventListener('dispose', () => gone++);
  fig.release();
  assert.equal(gone, 1);
  fig.dispose();
  assert.equal(gone, 2);
});

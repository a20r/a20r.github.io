// Fiona's pelt: the layers of her short coat. The counts on every tier against the room in the frame budget, bare skin with no hair, a lay
// that lies in the skin, strands that are the same strand on every layer, a level of detail that never jumps and allocates nothing, and a
// release and a dispose that let everything go.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getHeapStatistics } from 'node:v8';

// the pelt imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const { CustomBlending, OneFactor, PerspectiveCamera, ShaderLib, ZeroFactor } = await import('three');
const { createSkeleton } = await import('../src/trail/dog/skeleton.js');
const { PART, coatAt, hairAt } = await import('../src/trail/dog/shape.js');
const { createFigure } = await import('../src/trail/dog/figure.js');
const { PELTED, REGIONS, createFur } = await import('../src/trail/dog/fur.js');
const { PELT, coverAt, createPelt, layerPoint, layersAt, peltSteps, strandAt } = await import('../src/trail/dog/pelt.js');

// FIONA4.md 4: the triangles each tier's worst frame has to spare, which the pelt at its most must fit into
const DEEP_ROOM = 12000; // triangles of the cards over a deep pelt
const ROOM = { desktop: 23000, phone: 144000, low: 17375 };
// The room at a ride's worst frame, which is fuller than the worst of the census views: what a wide shot may add on any screen.
const WIDE_ROOM = { desktop: 10000, phone: 144000, low: 5000 };
const SLICE_MS = 8; // the trail's pacer
const LIFT_MOST = PELT.lift[0] + PELT.lift[2]; // the steepest a hair leaves the skin (sine)
const TIERS = ['desktop', 'phone', 'low'];
const skeleton = createSkeleton();
const made = {};
for (const tier of TIERS) {
  const figure = createFigure({ skeleton, tier });
  const fur = createFur({ figure, tier, seed: 1, pelt: true });
  made[tier] = { figure, fur, pelt: createPelt({ figure, fur, tier }) };
}
const compiled = (material) => {
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};
const lens = (distance, fov = 50) => {
  const camera = new PerspectiveCamera(fov, 390 / 844, 0.1, 200);
  camera.position.set(0, 0.3, distance);
  camera.updateMatrixWorld(true);
  return camera;
};

test('pelt: on every tier one call, one program, no texture, and at its most inside the room of the frame budget', () => {
  for (const tier of TIERS) {
    const { figure, pelt } = made[tier];
    const c = pelt.counts;
    assert.equal(c.layers, PELT.layers[tier]);
    assert.equal(c.perLayer, pelt.geometry.index.count / 3);
    assert.equal(c.triangles, c.layers * c.perLayer);
    assert.ok(c.triangles <= ROOM[tier], `${tier}: ${c.triangles} triangles at most, room for ${ROOM[tier]}`);
    assert.ok(c.perLayer < figure.counts.triangles, 'a layer is less than the skin: bare parts carry none');
    assert.deepEqual([c.drawCalls, c.programs, c.textures], [1, 1, 0]);
    assert.equal(pelt.geometry.instanceCount, c.layers, 'before the first frame it stands at its most, so the program compiles with every layer in view');
    // the skin's own buffers are drawn again: nothing of her is stored twice
    for (const name of ['position', 'normal', 'uv', 'dogLook', 'skinIndex', 'skinWeight']) assert.equal(pelt.geometry.attributes[name], figure.mesh.geometry.attributes[name], name);
    assert.equal(pelt.mesh.skeleton, figure.skeleton, 'skinned by her own bones');
    assert.equal(pelt.mesh.parent, figure.group);
    assert.equal(pelt.mesh.castShadow, false);
    assert.equal(pelt.mesh.frustumCulled, false);
    // a strand's cover goes to the pixel's samples and the picture's own alpha stays, as with the cards
    const m = pelt.material;
    assert.equal(m.alphaToCoverage, true);
    assert.deepEqual([m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha], [CustomBlending, OneFactor, ZeroFactor, ZeroFactor, OneFactor]);
    assert.equal(m.transparent, false);
  }
  assert.ok(made.desktop.pelt.counts.layers <= made.phone.pelt.counts.layers, 'the desktop has less room and draws fewer layers');
});

test('pelt: bare parts have no hair and no layer, and hair shortens to nothing toward them', () => {
  const hair = [0, 0, 0, 0];
  const paint = [0, 0, 0, 0, 0];
  for (const tier of TIERS) {
    const { figure, pelt } = made[tier];
    const g = pelt.geometry;
    const P = g.attributes.position.array;
    const LOOK = g.attributes.dogLook.array;
    const LAY = g.attributes.peltLay.array;
    const n = P.length / 3;
    let bare = 0;
    let haired = 0;
    let most = 0;
    for (let i = 0; i < n; i++) {
      const part = Math.round(LOOK[i * 4]);
      hairAt(figure.source.coat, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], part, hair);
      coatAt(figure.source.coat, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], part, paint);
      const len = LAY[i * 4 + 3];
      assert.ok(Number.isFinite(len) && len >= 0 && len <= PELT.len[1] + 1e-6, `length ${len}`);
      if ((part !== PART.fur && part !== PART.ear) || hair[0] === 0 || paint[4] <= 0.5) {
        assert.equal(len, 0, `${tier}: bare skin at vertex ${i} (part ${part}) has length ${len}`);
        bare++;
      } else if (len > 0) haired++;
      most = Math.max(most, len);
    }
    assert.ok(bare > 50 && haired > n / 2, `${tier}: ${bare} bare, ${haired} haired of ${n}`);
    assert.ok(most > 0.02 && most <= PELT.len[1] + 1e-6, `the longest pelt hair is ${(most * 1000).toFixed(1)} mm`);
    // no layer triangle touches an eye, the collar or anything else that is not coat, and each carries hair somewhere
    const index = g.index.array;
    for (let t = 0; t < index.length; t += 3) {
      let any = 0;
      for (let k = 0; k < 3; k++) {
        const part = Math.round(LOOK[index[t + k] * 4]);
        assert.ok(part === PART.fur || part === PART.ear, `triangle ${t / 3} has a corner of part ${part}`);
        any = Math.max(any, LAY[index[t + k] * 4 + 3]);
      }
      assert.ok(any > 0, `triangle ${t / 3} carries no hair`);
    }
  }
});

test('pelt: where there is hair the lay is a unit vector in the skin, and every number of a vertex is in range', () => {
  for (const tier of TIERS) {
    const g = made[tier].pelt.geometry;
    const N = g.attributes.normal.array;
    const LAY = g.attributes.peltLay.array;
    const AT = g.attributes.peltAt.array;
    const TONE = g.attributes.peltTone.array;
    let worstLen = 0;
    let worstDot = 0;
    for (let i = 0; i < LAY.length / 4; i++) {
      for (let k = 0; k < 3; k++) assert.ok(TONE[i * 3 + k] >= 0 && TONE[i * 3 + k] <= 1.001);
      if (LAY[i * 4 + 3] === 0) continue;
      const l = Math.hypot(LAY[i * 4], LAY[i * 4 + 1], LAY[i * 4 + 2]);
      const d = LAY[i * 4] * N[i * 3] + LAY[i * 4 + 1] * N[i * 3 + 1] + LAY[i * 4 + 2] * N[i * 3 + 2];
      worstLen = Math.max(worstLen, Math.abs(l - 1));
      worstDot = Math.max(worstDot, Math.abs(d));
      assert.ok(Number.isInteger(AT[i * 4]) && AT[i * 4] >= 0 && AT[i * 4] < REGIONS.length, `region ${AT[i * 4]}`);
      assert.ok(AT[i * 4 + 1] > 0.05 && AT[i * 4 + 1] < 0.6, `lift ${AT[i * 4 + 1]}`);
      assert.ok(AT[i * 4 + 2] > 0 && AT[i * 4 + 2] <= 0.6, `flex ${AT[i * 4 + 2]}`);
      assert.ok(AT[i * 4 + 3] >= 0 && AT[i * 4 + 3] < 1);
    }
    assert.ok(worstLen < 1e-4, `${tier}: lay off unit length by ${worstLen}`);
    assert.ok(worstDot < 2e-3, `${tier}: lay out of the skin by ${worstDot}`);
  }
});

test('pelt: a strand is the same strand on every layer above a skin point, tapers to its own length, and the layers stand off the skin in order', () => {
  const g = made.desktop.pelt.geometry;
  const P = g.attributes.position.array;
  const N = g.attributes.normal.array;
  const LAY = g.attributes.peltLay.array;
  const AT = g.attributes.peltAt.array;
  // the question takes the skin point alone: no layer goes in
  assert.ok(strandAt.length <= 3, 'strandAt asks with a point, never with a layer');
  const s = [0, 0, 0];
  const again = [0, 0, 0];
  const at = [0, 0, 0];
  const up = [0, 0, 0];
  let alive = 0;
  let checked = 0;
  for (let i = 0; i < P.length / 3; i += 7) {
    if (LAY[i * 4 + 3] === 0) continue;
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    const lay = [LAY[i * 4], LAY[i * 4 + 1], LAY[i * 4 + 2]];
    strandAt(p[0], p[1], p[2], s);
    assert.ok(s[0] >= 0 && s[1] >= 0 && s[1] < 1 && s[2] >= PELT.life - 1e-9 && s[2] <= 1 + 1e-9, `strand ${s}`);
    let before = Infinity;
    let height = -1;
    for (const count of [2, 3.4, 5, 15]) {
      before = Infinity;
      height = -1;
      const layers = layersAt(count).reverse();
      assert.equal(layers[0], PELT.base, 'the undercoat is the lowest layer');
      for (const t of layers) {
        // asked again for this layer, the point gives the same strand
        strandAt(p[0], p[1], p[2], again);
        assert.deepEqual(again, s);
        const cover = coverAt(s, t);
        assert.ok(cover <= before + 1e-9, 'a strand never thickens toward its tip');
        if (t >= s[2]) assert.equal(cover, 0, 'past its own length a strand is gone');
        before = cover;
        // the layer stands over this skin point, higher than the one under it, and along the lay
        layerPoint(at, p, n, lay, LAY[i * 4 + 3], AT[i * 4 + 1], t);
        for (let k = 0; k < 3; k++) up[k] = at[k] - p[k];
        const h = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
        const along = up[0] * lay[0] + up[1] * lay[1] + up[2] * lay[2];
        assert.ok(h > height && h > 0, `height ${h} over ${height}`);
        assert.ok(along > 0 && Math.hypot(...up) <= LAY[i * 4 + 3] * 1.3 + 1e-9);
        height = h;
      }
    }
    if (coverAt(s, PELT.base) > 0) alive++;
    checked++;
  }
  assert.ok(checked > 300 && alive > checked * 0.1, `${alive} of ${checked} points lie inside a strand at the root`);
  // the shader asks the same way: the strand's function takes a point of the bind pose, and no layer number reaches it
  const { fragmentShader, vertexShader } = compiled(made.desktop.pelt.material);
  const body = fragmentShader.slice(fragmentShader.indexOf('vec2 peltStrand( vec3 p, float grain )'), fragmentShader.indexOf('float peltId'));
  assert.ok(body.length > 100 && !/\bpeltT\b|vPeltLay|uPelt|gl_/.test(body), 'the strand depends on the bind point alone');
  const calls = fragmentShader.match(/peltStrand\( [^;]+;/g).filter((c) => !c.startsWith('peltStrand( vec3'));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith('peltStrand( vDogBind + peltStep') && !/\bpeltT\b/.test(calls[0]), calls[0]);
  assert.ok(/vDogBind = position;/.test(vertexShader), 'the bind point is the skin vertex, not the layer above it');
});

test('pelt: the hooks find every chunk they replace, and the layers lean with the springs and the air of the cards', () => {
  for (const tier of TIERS) {
    const { figure, fur, pelt } = made[tier];
    const stock = ShaderLib.standard;
    for (const chunk of ['common', 'skinning_vertex', 'project_vertex']) assert.ok(stock.vertexShader.includes(`#include <${chunk}>`), chunk);
    for (const chunk of ['common', 'map_fragment', 'alphatest_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps', 'lights_fragment_end', 'lights_fragment_begin']) assert.ok(stock.fragmentShader.includes(`#include <${chunk}>`), chunk);
    const shader = compiled(pelt.material);
    assert.ok(shader.vertexShader.includes('gl_InstanceID') && shader.vertexShader.includes('uFurLag[ int( peltAt.x + 0.5 ) ]'));
    // a strand is looked for at the tier's number of places along its lay, more where the layers are few
    assert.equal(pelt.material.defines.PELT_TAPS, PELT.taps[tier]);
    assert.ok(shader.fragmentShader.includes('i < PELT_TAPS') && shader.vertexShader.includes('uPeltReach') && shader.uniforms.uPeltReach.value.length === 3);
    assert.ok(!shader.fragmentShader.includes('#include <map_fragment>') && !shader.fragmentShader.includes('#include <alphatest_fragment>'));
    // the trail's canopy shade hooks the light loop: it has to be there still (atmosphere.js attach)
    assert.ok(shader.fragmentShader.includes('#include <lights_fragment_begin>') && shader.fragmentShader.includes('#include <common>'));
    const shared = fur.material.userData.fur;
    assert.equal(shader.uniforms.uFurLag, shared.uFurLag);
    assert.equal(shader.uniforms.uFurAir, shared.uFurAir);
    assert.equal(shader.uniforms.uFurClock, shared.uFurClock);
    assert.equal(shader.uniforms.uDogAtlas, figure.atlas.uniform, 'the baked coat arrives as the figure hands it in: no second program');
    assert.equal(shader.uniforms.uPelt.value.length, 4);
  }
  // with a pelt the short cards that stood for the coat at the outline are not grown; without one the coat of cards is as it was
  const plain = createFur({ figure: made.desktop.figure, tier: 'desktop', seed: 1 });
  for (const zone of PELTED) {
    assert.equal(made.desktop.fur.counts.zones[zone], 0, zone);
    assert.ok(plain.counts.zones[zone] > 0, zone);
  }
  assert.ok(made.desktop.fur.counts.zones.ear > 0 && made.desktop.fur.counts.zones.bib > 0 && made.desktop.fur.counts.triangles < plain.counts.triangles);
  plain.dispose();
});

test('pelt: over a deep pelt the cards are the strands of her outline: on her back and limbs, none on the skull, the face or the soles', () => {
  const figure = made.phone.figure;
  const deep = createFur({ figure, tier: 'phone', seed: 1, pelt: 'deep' });
  for (const zone of ['body', 'hock', 'paw', 'ear', 'bib', 'belly', 'breeches', 'foreFeather', 'tail', 'plume']) assert.ok(deep.counts.zones[zone] > 40, `${zone}: ${deep.counts.zones[zone]}`);
  for (const zone of ['crown', 'face']) assert.equal(deep.counts.zones[zone], 0, zone);
  assert.ok(deep.counts.triangles < DEEP_ROOM, `${deep.counts.triangles} triangles`);
  // where they stand the skin of the body is seen edge-on: facing the lens they are not there
  const bend = deep.mesh.geometry.attributes.furBend;
  assert.ok(Array.from({ length: bend.count }, (_, i) => bend.getZ(i)).filter((fin) => fin === 1).length > bend.count / 2);
  // the low tier has few layers and no such cards
  const low = createFur({ figure: made.low.figure, tier: 'low', seed: 1, pelt: 'deep' });
  assert.ok(low.counts.triangles < deep.counts.triangles / 3);
  deep.dispose();
  low.dispose();
});

test('pelt: on a limb a layer is drawn nearer by as much as it stands off, and the coat file gives every point its colour', () => {
  const { vertexShader, fragmentShader } = compiled(made.desktop.pelt.material);
  // the depth alone moves: the picture of a layer stays where it is, and on the trunk it moves by the undercoat's share only
  assert.ok(/float peltPull = peltLen \* length\( peltOff \) \* mix\( min\( 1\.0, [\d.]+ \/ peltT \), 1\.0, dogLimb \);/.test(vertexShader));
  assert.ok(vertexShader.includes('gl_Position.z = peltNear.z / peltNear.w * gl_Position.w;'));
  assert.ok(vertexShader.indexOf('dogLimb = ') > 0 && vertexShader.indexOf('dogLimb = ') < vertexShader.indexOf('float peltPull'));
  // the tone of a vertex serves only until the file is there, and where a surface has no place in it: the cover does not come into it
  const has = fragmentShader.match(/float peltHas = [^;]+;/)[0];
  assert.ok(has.includes('textureSize( uDogAtlas, 0 )') && !has.includes('peltBaked.a'), has);
});

test('pelt: layers follow her size in the picture without a jump, stop at the tier\'s most, and are gone far away', () => {
  for (const tier of TIERS) {
    const { pelt } = made[tier];
    const most = PELT.layers[tier];
    let lod = -1;
    let layers = -1;
    let far = false;
    let full = false;
    // a long lens from 60 m in to 0.4 m in steps of 1 %
    for (let d = 60; d > 0.4; d *= 0.99) {
      pelt.aim(lens(d, 20), 844);
      const s = pelt.state;
      const u = pelt.material.userData.pelt.uPelt.value;
      assert.ok(s.layers >= 0 && s.layers <= most && Number.isInteger(s.layers), `${s.layers} layers`);
      assert.equal(s.triangles, s.layers * pelt.counts.perLayer);
      assert.equal(pelt.geometry.instanceCount, s.layers);
      assert.ok(s.layers >= layers, 'never fewer layers as the lens comes in');
      if (s.layers === 0) far = true;
      else {
        assert.ok(s.lod >= PELT.least[tier] && s.lod <= most - 1 && s.layers === Math.ceil(s.lod) + 1);
        // the count of strand layers moves by a small share of a layer for 1 % of distance: no layer arrives in one step
        if (lod > 0) assert.ok(Math.abs(s.lod - lod) < 0.2, `${lod} to ${s.lod} at ${d.toFixed(2)} m`);
        assert.equal(u[3], s.layers - 1, 'the undercoat is the last instance');
        assert.ok(u[1] >= 0 && u[1] <= 1 && u[2] >= 0 && u[2] < 1);
        // what these layers can show of a hair: while they follow the lens no hair is drawn shorter than it is on the phone; a tier that
        // counts fewer layers a pixel draws its longest, most lifted hair shorter by that share at the most
        const reach = pelt.material.userData.pelt.uPeltReach.value;
        assert.ok(reach.length === 3 && reach[2] >= 0 && reach[0] > 0.003 && reach[1] > 0.0015 && Number.isFinite(reach[0]) && Number.isFinite(reach[1]), `reach ${reach}`);
        if (s.lod < most - 1 && s.lod >= Math.max(PELT.least[tier], s.px * PELT.rise * PELT.perPixel[tier]) - 1e-9) assert.ok(Math.min(reach[0], reach[1] / LIFT_MOST) >= PELT.len[1] * (PELT.perPixel[tier] / PELT.perPixel.phone), `${tier} at ${d.toFixed(2)} m: reach ${reach}`);
        if (layers === 0) assert.ok(u[1] < 0.1 && u[2] > 0.9, 'it comes in thin and drawn in, not in one frame');
        lod = s.lod;
      }
      if (s.layers === most) full = true;
      layers = s.layers;
    }
    assert.ok(far && full, `${tier}: gone far away, all ${most} layers close`);
    // closer than its layers can follow, a tier with few of them draws the hair shorter instead of in beads and terraces
    const reach = pelt.material.userData.pelt.uPeltReach.value;
    if (most <= 6) assert.ok(Math.min(reach[0], reach[1] / LIFT_MOST) < PELT.len[1] * 0.8, `${tier} close: reach ${reach}`);
    // held for a picture, then given back to the distance
    pelt.hold(2);
    pelt.aim(lens(0.5, 20), 844);
    assert.equal(pelt.state.layers, 3);
    pelt.hold(null);
    pelt.aim(lens(0.5, 20), 844);
    assert.equal(pelt.state.layers, most);
  }
  // her body 60 to 100 px tall on the phone (the chase view): the least layers or one more, inside the room of a frame
  for (const tier of TIERS) {
    const { pelt } = made[tier];
    pelt.aim(lens(6), 844);
    assert.ok(pelt.state.layers >= PELT.least[tier] + 1 && pelt.state.layers <= PELT.least[tier] + 2, `${tier}: ${pelt.state.layers} layers`);
    assert.ok(pelt.state.triangles <= ROOM[tier]);
    // the same shot on a screen with four times the pixels: no more than a wide shot's layers, so the trail's triangles hold on any screen
    pelt.aim(lens(6), 3376);
    assert.ok(pelt.state.layers <= Math.min(PELT.layers[tier], PELT.wide[tier] + 1), `${tier}: ${pelt.state.layers} layers in a wide shot`);
    assert.ok(pelt.state.triangles <= WIDE_ROOM[tier], `${tier}: ${pelt.state.triangles} triangles in a wide shot`);
  }
});

test('pelt: setting the layers for a frame allocates nothing', (ctx) => {
  const { pelt } = made.phone;
  const cameras = [lens(1), lens(3), lens(9), lens(40)];
  const renderer = { getRenderTarget: () => null, domElement: { height: 844 } };
  const N = 200000;
  const run = () => {
    for (let k = 0; k < N; k++) pelt.mesh.onBeforeRender(renderer, null, cameras[k & 3]);
  };
  run();
  let bytes = Infinity;
  for (let pass = 0; pass < 5; pass++) {
    const h0 = getHeapStatistics().used_heap_size;
    run();
    // a collection in the middle of a pass makes the heap smaller: that pass says nothing
    const grown = getHeapStatistics().used_heap_size - h0;
    if (grown >= 0) bytes = Math.min(bytes, grown / N);
  }
  ctx.diagnostic(`${bytes.toFixed(3)} bytes a frame`);
  assert.ok(bytes < 1, `${bytes.toFixed(2)} bytes a frame`);
  const t0 = performance.now();
  run();
  const ms = (performance.now() - t0) / N;
  ctx.diagnostic(`${(ms * 1000).toFixed(3)} microseconds a frame`);
  assert.ok(ms < 0.01, `${ms} ms a frame`);
});

test('pelt: built in steps inside the pacer\'s slice, the same every time', () => {
  const figure = createFigure({ skeleton, tier: 'desktop' });
  const steps = peltSteps({ figure, tier: 'desktop' });
  let longest = 0;
  let pelt = null;
  let count = 0;
  for (;;) {
    const t0 = performance.now();
    const r = steps.next();
    longest = Math.max(longest, performance.now() - t0);
    count++;
    if (r.done) {
      pelt = r.value;
      break;
    }
  }
  assert.ok(count > 5, `${count} steps`);
  assert.ok(longest < SLICE_MS, `a step of ${longest.toFixed(2)} ms`);
  // without the cards it hangs still on uniforms of its own
  const u = pelt.material.userData.pelt;
  assert.equal(u.uFurLag.value.length, REGIONS.length * 4);
  assert.deepEqual(Array.from(pelt.geometry.attributes.peltLay.array), Array.from(made.desktop.pelt.geometry.attributes.peltLay.array));
  assert.deepEqual(Array.from(pelt.geometry.index.array), Array.from(made.desktop.pelt.geometry.index.array));
  pelt.dispose();
});

test('pelt: a release hands the renderer everything back and keeps her coat on; a dispose takes it off her', () => {
  const figure = createFigure({ skeleton, tier: 'low' });
  const fur = createFur({ figure, tier: 'low', seed: 1, pelt: true });
  const pelt = createPelt({ figure, fur, tier: 'low' });
  const gone = [];
  pelt.geometry.addEventListener('dispose', () => gone.push('geometry'));
  pelt.material.addEventListener('dispose', () => gone.push('material'));
  // a lost context or a leave: the buffers and the program go, the mesh stays on her and is sent again at the next draw
  pelt.release();
  assert.deepEqual(gone.sort(), ['geometry', 'material']);
  assert.equal(pelt.mesh.parent, figure.group);
  assert.equal(pelt.mesh.geometry, pelt.geometry);
  assert.equal(pelt.mesh.material, pelt.material);
  assert.equal(typeof pelt.material.onBeforeCompile, 'function');
  // it owns no texture and no uniform of the cards or the figure: theirs to let go
  assert.equal(pelt.counts.textures, 0);
  assert.equal(pelt.material.map, null);
  gone.length = 0;
  pelt.dispose();
  assert.deepEqual(gone.sort(), ['geometry', 'material']);
  assert.equal(pelt.mesh.parent, null);
  assert.equal(figure.group.getObjectByName('dogPelt'), undefined);
  // the figure and the cards are untouched by it
  assert.ok(figure.group.getObjectByName('dogBody') && figure.group.getObjectByName('dogFur'));
  fur.dispose();
  figure.dispose();
});

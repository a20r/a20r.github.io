// Fiona in the trail scene: hidden by default for now, built and let go with the trail, shown by the address and the toggle, beside the bike and
// never in it or in the camera, and the cameras as they are taken with her.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { FRAME_DT } from './helpers.mjs';

// the scene imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { createSpace } = await import('../src/app/space.js');
const { createCameraRig } = await import('../src/app/camera.js');
const { createSceneTerrain } = await import('../src/app/scene-terrain.js');
const { createScenes, readAddress } = await import('../src/app/scenes.js');
const { createTrailScene } = await import('../src/trail/index.js');
const { createCourse } = await import('../src/trail/course.js');
const { SHOTS, DIRECTOR, evaluate } = await import('../src/trail/shots.js');
const { createDogView } = await import('../src/trail/dog.js');
const { WHEELBASE } = await import('../src/trail/course-data.js');
const { BUDGETS } = await import('../src/trail/tiers.js');

const BODY_CLEAR = 0.15; // m every camera keeps from her body
const KEEP = 0.5; // m she keeps from the camera at the least on a ride; the follower aims at 0.8
// triangles of her body with the shade under her, of the skin of her fitted head, of her strands at the most, of her outline; draw calls in the
// picture: her body, the shade and the strands, and with the fitted head its skin, two eyes with their lids and one for nose and mouth. The head's
// file is fetched by the page: without one, as here, she keeps the modelled head and grows strands on it
const BUDGET = { desktop: 9000, phone: 9000, low: 3500, strands: { desktop: 335000, phone: 230000, low: 76000 }, outline: 300, calls: 3 };

// The app around the scenes as far as they reach into it, without a renderer.
function fakeApp() {
  const studioTerrain = createTerrain();
  const ground = createSceneTerrain(studioTerrain);
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  const settings = { tool: 'drag', timeScale: 1, showRider: true, paused: false };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe3e8);
  scene.fog = new THREE.Fog(scene.background, 30, 95);
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.02, 200);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8478, 0.35);
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.6);
  sun.castShadow = true;
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.6);
  const studioGround = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  scene.add(hemi, sun, sun.target, fill, studioGround, root);
  let scenes = null;
  const rig = createCameraRig(camera, {
    groundHeight: (x, z) => (scenes ? scenes.current.groundHeight(x, z) : studioTerrain.height(x, z)),
    groundRef: () => (scenes ? scenes.current.groundRef() : 0),
  });
  rig.resize(1280, 720);
  const app = {
    stats: { stepMs: 0 },
    set(key, value) {
      settings[key] = value;
      if (key === 'timeScale') sim.controls.timeScale = value;
      return true;
    },
    reset({ x = 0, mode = sim.mode } = {}) {
      if (scenes.current.spawn) scenes.current.spawn({});
      else {
        sim.reset({ mode, x });
        sim.settle(1.2);
      }
    },
  };
  const interaction = { holding: false, cancel() {}, clearPins() {}, forget() {} };
  const ctx = {
    app, sim, ground, studioTerrain, space: createSpace(), settings,
    stage: { scene, camera, renderer: null, sun, hemi, fill },
    rig, bike: { root }, parts: null, overlays: null, interaction, keyboard: null, quality: null,
    emit() {}, applyTheme() {}, fit() {}, terrainView: { mesh: studioGround },
  };
  scenes = createScenes(ctx);
  scenes.register('trail', () => createTrailScene(ctx));
  return { ctx, scenes };
}

// One frame in the order of the app's loop; returns the state the model is drawn from.
function frame(ctx, scene, state) {
  const { sim } = ctx;
  if (!ctx.settings.paused) {
    scene.beforeStep(FRAME_DT);
    sim.step(FRAME_DT);
  }
  state.dt = sim.time - state.time;
  state.time = sim.time;
  const drawn = scene.pose(state, FRAME_DT);
  const anchor = new THREE.Vector3().fromArray(sim.pointWorld('frame', [0.16, 0.2, 0]));
  ctx.space.toWorld(anchor);
  if (!scene.camera(FRAME_DT, anchor)) ctx.rig.update(FRAME_DT, anchor);
  scene.present(FRAME_DT, state.dt);
  return drawn;
}

const named = (scene, name) => scene.children.find((o) => o.name === name) || null;
const stateOf = (sim) => ({ poses: sim.poses, act: { brakeFront: 0, brakeRear: 0, dropperLever: 0 }, time: sim.time, dt: 0 });

// The least distance from a point to the surface of her spheres, and whether any sphere of hers is in the bike: within its tyres' width of the
// plane of the wheels, between the ends of the tyres and under the bars.
function gapTo(view, p) {
  const sp = view.spheres;
  let least = Infinity;
  for (let k = 0; k < sp.length; k += 4) least = Math.min(least, Math.hypot(p.x - sp[k], p.y - sp[k + 1], p.z - sp[k + 2]) - sp[k + 3]);
  return least;
}
const local = new THREE.Vector3();
const inverse = new THREE.Matrix4();
function inBike(view, root) {
  const sp = view.spheres;
  inverse.copy(root.matrix).invert();
  for (let k = 0; k < sp.length; k += 4) {
    local.set(sp[k], sp[k + 1], sp[k + 2]).applyMatrix4(inverse);
    if (Math.abs(local.z) < 0.04 + sp[k + 3] && Math.abs(local.x) < 0.98 + sp[k + 3] && local.y < 1.1 + sp[k + 3]) return true;
  }
  return false;
}

test('trail dog: the address parameter fiona=1 or fiona=0 asks for the trail with or without Fiona and leaves with the scene', () => {
  assert.equal(readAddress('?scene=trail&fiona=0').options.fiona, false);
  assert.equal(readAddress('?scene=trail&fiona=1').options.fiona, true);
  assert.equal('fiona' in readAddress('?scene=trail&at=30').options, false, 'no parameter, no option: the trail keeps its own choice');
  assert.equal(readAddress('?scene=trail&rider=1&fiona=1').options.rider, true);
});

test('trail dog: hidden by default, built with the trail all the same, and the ride without her is framed as before', async () => {
  const { ctx, scenes } = fakeApp();
  const { sim, stage, app } = ctx;
  const children = stage.scene.children.length;
  const progress = [];
  scenes.on('progress', (data) => progress.push(data.value));
  const trail = await scenes.go('trail', { at: 0, cruise: 7, tier: 'desktop', cam: 'chase' });
  assert.ok(progress.length > 2 && progress.every((v, i) => v >= 0 && v <= 1 && (i === 0 || v >= progress[i - 1])) && progress[progress.length - 1] === 1, 'the progress with her share never falls and ends at 1');
  assert.equal(app.trail.fionaShown, false, 'hidden by default');
  const figure = named(stage.scene, 'dog');
  assert.ok(figure, 'she is in the scene, hidden: her programs compile behind the veil');
  assert.equal(figure.visible, false);
  assert.equal(named(stage.scene, 'dogShade').visible, false);
  assert.equal(named(stage.scene, 'trail-dog-shadow').visible, false);
  const view = app.trail.fionaView;
  const state = stateOf(sim);
  const before = figure.matrix.clone();
  for (let i = 0; i < 60 * 6; i++) frame(ctx, trail, state);
  assert.equal(view.shown, false);
  assert.ok(figure.matrix.equals(before), 'hidden, she is not posed');
  // the chase as it was before she came: 2.7 m and 0.2 s behind the bike, 1.95 m over the rail
  const course = app.trail.course;
  const cam = stage.camera.position;
  const plain = evaluate('chase', { sRef: ctx.space.sRef, speed: sim.telemetry.speed, heading: 0, slope: 0, lean: 0 }, course, 16 / 9, 0);
  assert.ok(Math.hypot(cam.x - plain.position[0], cam.z - plain.position[2]) < 0.3 && Math.abs(cam.y - plain.position[1]) < 0.05, 'the chase camera stands where it stood without her');
  assert.equal(app.trail.cameras.slot, SHOTS.chase.slot);
  await scenes.go('studio');
  assert.equal(named(stage.scene, 'dog'), null);
  assert.equal(stage.scene.children.length, children);
});

test('trail dog: shown, she waits sitting by the rear wheel, springs up as the bike rolls and runs behind it, beside the bike and never in it or in the camera', async () => {
  const { ctx, scenes } = fakeApp();
  const { sim, stage, space, bike, app } = ctx;
  const trail = await scenes.go('trail', { at: 0, cruise: 7, tier: 'desktop', fiona: true, cam: 'chase' });
  assert.equal(app.trail.fionaShown, true, 'shown when the address asks for it');
  assert.equal(app.trail.riderShown, false, 'the rider keeps its own default');
  const figure = named(stage.scene, 'dog');
  assert.equal(figure.parent, stage.scene, 'beside the bike, not under it: picking and highlighting walk the bike root');
  assert.equal(bike.root.getObjectByName('dog'), undefined);
  assert.equal(figure.visible, true);
  assert.equal(named(stage.scene, 'dogShade').visible, true);
  const dog = app.trail.fiona;
  const view = app.trail.fionaView;
  const state = stateOf(sim);
  const count = stage.scene.children.length;
  // the first frames: the bike settles at the trailhead and she sits beside its rear wheel
  for (let i = 0; i < 3; i++) frame(ctx, trail, state);
  assert.equal(view.shown, true);
  assert.equal(dog.state.mode, 'sit', 'she waits sitting');
  const sat = dog.state.gap;
  assert.ok(sat > 0.2 && sat < 1.2 && Math.abs(dog.state.d) > 0.4, `sitting ${sat.toFixed(2)} m behind the rear axle, ${dog.state.d.toFixed(2)} m off the centre line`);
  assert.ok(view.spheres.every(Number.isFinite) && view.eye.every(Number.isFinite) && view.radius > 0.15 && view.radius < 0.8, `her sphere ${view.radius.toFixed(2)} m`);
  let up = -1;
  let least = Infinity;
  let far = 0;
  let frames = 0;
  const modes = new Set();
  while (space.sRef < 130 && frames < 60 * 40) {
    frame(ctx, trail, state);
    frames++;
    if (up < 0 && dog.state.mode !== 'sit') up = space.sRef;
    modes.add(dog.state.mode);
    const where = `at ${space.sRef.toFixed(1)} m, ${dog.state.mode}`;
    assert.equal(stage.scene.children.length, count, `${where}: nothing comes or goes in the scene`);
    assert.ok(!inBike(view, bike.root), `${where}: she is in the bike`);
    const gap = gapTo(view, stage.camera.position);
    least = Math.min(least, gap);
    assert.ok(gap >= BODY_CLEAR, `${where}: the camera ${gap.toFixed(2)} m from her`);
    far = Math.max(far, dog.state.gap);
    assert.ok(Math.abs(figure.matrix.elements[12] - dog.state.x) < 1e-9 && Math.abs(figure.matrix.elements[14] - dog.state.z) < 1e-9, `${where}: drawn where the follower has her`);
    assert.ok(named(stage.scene, 'dogShade').matrix.elements.every(Number.isFinite));
  }
  assert.ok(space.sRef >= 130, `${space.sRef.toFixed(1)} m along`);
  assert.ok(up >= 0 && up < 3, `she was up by ${up.toFixed(2)} m`);
  assert.ok(modes.has('gallop'), `she ran: ${[...modes].join(', ')}`);
  assert.ok(least >= KEEP, `the camera came within ${least.toFixed(2)} m of her`);
  assert.ok(far < 8, `never more than ${far.toFixed(2)} m behind the rear axle`);
  // in the chase she runs in its slot and the camera stands behind her
  assert.equal(app.trail.cameras.slot, SHOTS.chase.slot);
  assert.ok(Math.abs(dog.state.gap - SHOTS.chase.slot.gap) < 0.6, `gap ${dog.state.gap.toFixed(2)} m`);
  await scenes.go('studio');
});

test('trail dog: the toggle hides her and shows her again by the bike, and leaving the trail lets every part of her go', async () => {
  const { ctx, scenes } = fakeApp();
  const { sim, stage, space, app } = ctx;
  const children = stage.scene.children.length;
  const trail = await scenes.go('trail', { at: 60, cruise: 7, tier: 'desktop', fiona: true, rider: true });
  const dog = app.trail.fiona;
  const view = app.trail.fionaView;
  const figure = named(stage.scene, 'dog');
  const state = stateOf(sim);
  for (let i = 0; i < 60 * 5; i++) frame(ctx, trail, state);
  assert.equal(view.shown, true);
  assert.equal(app.trail.riderView.shown, true, 'the rider rides with her behind');
  assert.equal(app.trail.showFiona(false), false);
  assert.equal(app.trail.fionaShown, false);
  const held = figure.matrix.clone();
  const coat = dog.breeze.uniforms;
  const leant = Array.from(coat.uFurLag.value);
  for (let i = 0; i < 60 * 2; i++) frame(ctx, trail, state);
  assert.equal(figure.visible, false);
  assert.deepEqual(Array.from(coat.uFurLag.value), leant, 'hidden, her coat is not moved');
  assert.equal(named(stage.scene, 'dogShade').visible, false);
  assert.equal(view.shown, false);
  assert.ok(figure.matrix.equals(held), 'hidden, she stays where she was');
  assert.equal(app.trail.riderView.shown, true, 'the rider is not hers to hide');
  // shown again she starts by the bike as it stands, not where she was hidden
  assert.equal(app.trail.showFiona(true), true);
  assert.ok(coat.uFurLag.value.every((v) => v === 0), 'shown again her hair hangs still: no kick from the move');
  frame(ctx, trail, state);
  assert.equal(figure.visible, true);
  assert.equal(view.shown, true);
  assert.ok(dog.state.gap > -0.5 && dog.state.gap < 3 && space.sRef - dog.state.s < 4.5, `${dog.state.gap.toFixed(2)} m behind the rear axle`);
  for (let i = 0; i < 60; i++) frame(ctx, trail, state);

  // what she draws, against her budgets
  const mesh = figure.getObjectByName('dogBody');
  const strands = figure.getObjectByName('dogStrands');
  assert.ok(strands && strands.parent === figure, 'her coat of strands rides on her figure');
  assert.equal(strands.skeleton, mesh.skeleton, 'the strands hang on her own bones: no second rig');
  assert.equal(strands.castShadow, false);
  assert.ok(dog.materials.includes(strands.material) && dog.materials.includes(mesh.material), 'both materials take the light of the trail');
  assert.ok(dog.counts.strandTriangles > 0 && dog.counts.strandTriangles <= BUDGET.strands.desktop, `${dog.counts.strandTriangles} triangles of hair at the most`);
  assert.equal(dog.counts.strandTriangles, dog.strands.pool.head.count + dog.strands.pool.coat.count, 'a triangle a strand');
  assert.equal(dog.counts.calls, BUDGET.calls);
  // she keeps to what the rest of the frame leaves her of the tier's budget
  assert.equal(dog.strands.state.budget, BUDGETS.desktop[1]);
  // the hair trails her run: the springs have leaned the hair of her ears, and nothing in them is unset
  const lag = coat.uFurLag.value;
  assert.equal(strands.material.uniforms.uFurLag, coat.uFurLag, 'the strands read what the springs write');
  assert.ok(lag.every(Number.isFinite), 'the lean of every region is a number');
  assert.ok(Math.hypot(lag[4], lag[5], lag[6]) > 0.02 && Math.hypot(lag[8], lag[9], lag[10]) > 0.02, `her ears lean ${Math.hypot(lag[4], lag[5], lag[6]).toFixed(3)} and ${Math.hypot(lag[8], lag[9], lag[10]).toFixed(3)} as she runs`);
  assert.ok(coat.uFurClock.value[0] > 0, 'the coat keeps a clock');
  const shade = named(stage.scene, 'dogShade');
  const outline = named(stage.scene, 'trail-dog-shadow');
  assert.ok(outline && outline.visible === false, 'her outline is in the scene and drawn in the shadow pass only');
  let meshes = 0;
  figure.traverse((o) => { if (o.isMesh) meshes++; });
  assert.ok(meshes + 1 <= BUDGET.calls, `${meshes} of her and the shade under her`);
  assert.ok(mesh.geometry.index.count / 3 + shade.geometry.index.count / 3 <= BUDGET.desktop, `${mesh.geometry.index.count / 3} triangles`);
  assert.ok(outline.children.length === 1 && outline.children[0].geometry.index.count / 3 <= BUDGET.outline);
  assert.equal(dog.counts.triangles, mesh.geometry.index.count / 3 + shade.geometry.index.count / 3);
  assert.equal(dog.counts.shadowTriangles, outline.children[0].geometry.index.count / 3);

  const gone = new Set();
  mesh.geometry.addEventListener('dispose', () => gone.add('geometry'));
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.addEventListener('dispose', () => gone.add(m.name));
  shade.geometry.addEventListener('dispose', () => gone.add('shade'));
  shade.material.addEventListener('dispose', () => gone.add(shade.material.name));
  strands.geometry.addEventListener('dispose', () => gone.add('corners'));
  strands.material.addEventListener('dispose', () => gone.add(strands.material.name));
  dog.strands.pool.texture.addEventListener('dispose', () => gone.add('strands'));
  dog.strands.orders.forEach((order, k) => order.addEventListener('dispose', () => gone.add(`order ${k}`)));
  outline.children[0].geometry.addEventListener('dispose', () => gone.add('outline'));
  await scenes.go('studio');
  assert.deepEqual([...gone].sort(), ['corners', 'dogCoat', 'dogShade', 'dogStrands', 'geometry', 'order 0', 'order 1', 'outline', 'shade', 'strands']);
  for (const name of ['dog', 'dogShade', 'trail-dog-shadow']) assert.equal(named(stage.scene, name), null, `${name} left the scene`);
  assert.equal(stage.scene.children.length, children);
  assert.equal(app.trail, undefined);

  // the address's fiona=0 over a shown default would hide her; here it leaves her hidden, and the next entry builds nothing again
  const again = await scenes.go('trail', { at: 0, tier: 'desktop', fiona: false });
  assert.equal(app.trail.fionaShown, false);
  assert.equal(named(stage.scene, 'dog'), figure, 'the same figure is sent again');
  assert.equal(figure.getObjectByName('dogStrands'), strands, 'with the same coat');
  assert.equal(figure.visible, false);
  frame(ctx, again, state);
  assert.equal(app.trail.fionaView.shown, false);
  await scenes.go('studio');
  assert.equal(stage.scene.children.length, children);
});

test('trail dog: on the low tier she has no outline to cast with and half the triangles; a still at 100 m has her running in her slot', async () => {
  const { ctx, scenes } = fakeApp();
  const { sim, stage, space, app } = ctx;
  const trail = await scenes.go('trail', { freeze: 100, cruise: 7, tier: 'low', fiona: true, cam: 'chase' });
  const dog = app.trail.fiona;
  const figure = named(stage.scene, 'dog');
  assert.equal(named(stage.scene, 'trail-dog-shadow'), null, 'no shadow map, no outline');
  assert.equal(dog.cast, false, 'the shade under her is all that plants her');
  assert.ok(figure.getObjectByName('dogBody').geometry.index.count / 3 <= BUDGET.low, `${figure.getObjectByName('dogBody').geometry.index.count / 3} triangles`);
  const hair = dog.counts.strandTriangles;
  assert.ok(hair > 0 && hair <= BUDGET.strands.low, `${hair} triangles of hair at the most on the low tier`);
  const state = stateOf(sim);
  for (let i = 0; i < 5; i++) frame(ctx, trail, state);
  assert.equal(ctx.settings.paused, true);
  assert.ok(Math.abs(space.sRef - 100) < 1);
  assert.equal(app.trail.fionaView.shown, true);
  assert.equal(dog.state.mode, 'gallop');
  assert.ok(dog.state.gap > 0.4 && dog.state.gap < 2.5, `${dog.state.gap.toFixed(2)} m behind the rear axle at the still`);
  // the spheres the cameras keep out of hold her from the withers over the neck to the head, with no gap between them
  const view = app.trail.fionaView;
  figure.updateWorldMatrix(true, true);
  const [foot, top] = ['neck', 'head'].map((name) => new THREE.Vector3().setFromMatrixPosition(figure.getObjectByName('dogBody').skeleton.bones.find((b) => b.name === name).matrixWorld));
  for (let k = 0; k <= 4; k++) {
    const gap = gapTo(view, foot.clone().lerp(top, k / 4));
    assert.ok(gap < -0.02, `${k} quarters up her neck she is ${(-1000 * gap).toFixed(0)} mm inside her spheres`);
  }
  const held = figure.matrix.clone();
  for (let i = 0; i < 5; i++) frame(ctx, trail, state);
  assert.ok(figure.matrix.equals(held), 'paused, she stands as the still has her');
  await scenes.go('studio');
});

test('trail dog shots: with her shown the chase stands back for her, the director has a shot of her, and without her every shot is as it was', () => {
  const course = createCourse();
  const pose = (s, v = 7) => ({ sRef: s, speed: v, heading: course.heading(s), slope: course.slope(s), lean: 0 });
  const view = createDogView();
  const put = (s, d) => {
    const p = course.toWorld(s, d);
    view.at[0] = p[0];
    view.at[1] = p[1];
    view.at[2] = p[2];
    view.at[4] = s;
    view.at[5] = d;
    view.eye[0] = p[0];
    view.eye[1] = p[1] + 0.3;
    view.eye[2] = p[2];
  };
  const rows = DIRECTOR.filter((row) => row.dog);
  assert.deepEqual(rows.map((row) => [row.from, row.shot, row.dog]), [[460, 'chase', 'fiona']]);
  assert.equal(SHOTS.fiona.kind, 'dog');
  for (const id in SHOTS) {
    const slot = SHOTS[id].slot;
    assert.ok(slot.gap >= 0.5 && slot.gap <= 3 && Math.abs(slot.side) >= 0.4 && Math.abs(slot.side) <= 0.9, `${id}: her slot ${slot.gap} m behind, ${slot.side} m to the side`);
  }
  for (const aspect of [16 / 9, 390 / 844]) {
    for (const s of [30, 100, 250, 480, 650]) {
      for (const id of Object.keys(SHOTS)) {
        // hidden, or no view of her at all: the shot of before
        view.shown = false;
        put(s - 2, 0.5);
        const plain = evaluate(id, pose(s), course, aspect, 0);
        const hidden = evaluate(id, pose(s), course, aspect, 0, undefined, view);
        assert.deepEqual([hidden.position, hidden.target, hidden.fov], [plain.position, plain.target, plain.fov], `${id} at ${s} m with her hidden`);
      }
      view.shown = true;
      // in her slot behind the rear axle, then well behind it: the chase camera keeps behind her, by 3 m more than its own place at the most
      const own = evaluate('chase', pose(s), course, aspect, 0, undefined, null).position.slice();
      for (const back of [SHOTS.chase.slot.gap, 3, 9]) {
        const at = s - WHEELBASE / 2 - back;
        put(at, 0.5);
        const out = evaluate('chase', pose(s), course, aspect, 0, undefined, view);
        const cam = course.fromWorld(out.position[0], out.position[2]);
        const behind = aspect < 1 ? SHOTS.chase.dog.portrait.behind : SHOTS.chase.dog.behind;
        if (back < 5) assert.ok(at - cam[0] >= behind - 0.05, `chase at ${s} m, she ${back} m back: the camera ${(at - cam[0]).toFixed(2)} m behind her`);
        assert.ok(s - cam[0] < 12, `the camera ${(s - cam[0]).toFixed(2)} m behind the bike`);
        assert.ok(out.position[1] > own[1], 'and higher than without her');
      }
      // her own shot: beside the rear wheel on the side she does not run on, low, looking at her
      put(s - WHEELBASE / 2 - SHOTS.fiona.slot.gap, SHOTS.fiona.slot.side);
      const out = evaluate('fiona', pose(s), course, aspect, 0, undefined, view);
      const cam = course.fromWorld(out.position[0], out.position[2]);
      assert.ok(Math.abs(cam[0] - (s - WHEELBASE / 2 + SHOTS.fiona.ahead)) < 0.05 && Math.abs(cam[1] + SHOTS.fiona.out) < 0.02, `fiona at ${s} m: the camera at ${cam[0].toFixed(2)} m, ${cam[1].toFixed(2)} m off the centre line`);
      // a tall picture tilts the view until she sits low in it; what the shot frames is her either way
      assert.deepEqual(out.subject, Array.from(view.eye));
      if (aspect > 1) assert.deepEqual(out.target, Array.from(view.eye));
      const reach = Math.hypot(out.position[0] - view.eye[0], out.position[1] - view.eye[1], out.position[2] - view.eye[2]);
      assert.ok(reach > 1.5 && reach < 3.5, `${reach.toFixed(2)} m from her`);
      assert.ok(out.position[1] - course.groundY(out.position[0], out.position[2]) > 0.15, 'over the ground');
    }
  }
});

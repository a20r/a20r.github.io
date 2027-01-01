// The rider in the trail scene: hidden by default for now, beside the bike's root and never under it, the address and the toggle hide it and the
// ride is then drawn as before it had one, and leaving the trail lets every part of it go.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { FRAME_DT } from './helpers.mjs';
import { DROPPER } from '../src/spec.js';

// the scene imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { createSpace } = await import('../src/app/space.js');
const { createCameraRig } = await import('../src/app/camera.js');
const { createSceneTerrain } = await import('../src/app/scene-terrain.js');
const { createScenes, readAddress } = await import('../src/app/scenes.js');
const { createTrailScene } = await import('../src/trail/index.js');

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
    // the reset of main.js, as far as the scenes need it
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
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-12);

test('trail rider: the address parameter rider=0 asks for the trail without a rider and leaves with the scene', () => {
  assert.equal(readAddress('?scene=trail&rider=0').options.rider, false);
  assert.equal(readAddress('?scene=trail&rider=1').options.rider, true);
  assert.equal('rider' in readAddress('?scene=trail&at=30').options, false, 'no parameter, no option: the trail keeps its own choice');
});

test('trail rider: drawn beside the bike, hidden by the toggle and the address, and the ride without it is drawn as before', async () => {
  const { ctx, scenes } = fakeApp();
  const { sim, stage, space, bike, app } = ctx;
  const children = stage.scene.children.length;
  await scenes.go('trail', { at: 0, cruise: 7, tier: 'desktop' });
  assert.equal(app.trail.riderShown, false, 'hidden by default');
  assert.equal(named(stage.scene, 'rider').visible, false);
  await scenes.go('studio');
  const trail = await scenes.go('trail', { at: 0, cruise: 7, tier: 'desktop', rider: true });
  const state = { poses: sim.poses, act: { brakeFront: 0, brakeRear: 0, dropperLever: 0 }, time: sim.time, dt: 0 };
  assert.equal(app.trail.riderShown, true, 'shown when the address asks for it');
  const figure = named(stage.scene, 'rider');
  assert.ok(figure, 'the rider stands in the scene');
  assert.equal(figure.parent, stage.scene, 'beside the bike, not under it: picking and highlighting walk the bike root');
  assert.equal(bike.root.getObjectByName('rider'), undefined);
  assert.equal(figure.visible, true);
  const view = app.trail.riderView;

  // standing at the trailhead with a foot down: the drawn bike leans onto it, the physics' bike does not
  let drawn = frame(ctx, trail, state);
  assert.equal(view.shown, true);
  assert.ok(!same(bike.root.matrix.elements, space.matrix.elements), 'the bike drawn tipped onto the planted foot');
  assert.ok(view.eye.every(Number.isFinite) && view.radius > 0.5 && view.radius < 1.5, `the body's sphere ${view.radius.toFixed(2)} m`);
  const eyeUp = view.eye[1] - space.matrix.elements[13];
  assert.ok(eyeUp > 1.2, `the eyes ${eyeUp.toFixed(2)} m over the bike's origin`);

  // riding on past the point where the post goes down: the drawn saddle is not the physics' one
  for (let i = 0; i < 60 * 12; i++) drawn = frame(ctx, trail, state);
  assert.ok(space.sRef > 45, `${space.sRef.toFixed(1)} m along`);
  assert.notEqual(drawn.poses.saddle, sim.poses.saddle);
  assert.ok(drawn.poses.saddle.p[1] < sim.poses.saddle.p[1] - 0.1, 'the dropper is down under the rider, in the picture');
  // the drawn bike of one frame is not read back as the physics' in the next: the saddle no lower than the post goes, the pedals
  // turned under the soles where the cranks have them
  for (let i = 0; i < 60 * 3; i++) {
    drawn = frame(ctx, trail, state);
    const drop = sim.poses.saddle.p[1] - drawn.poses.saddle.p[1];
    assert.ok(drop <= DROPPER.travel + 1e-3, `the drawn saddle ${(drop * 1000).toFixed(0)} mm down, the post goes ${DROPPER.travel * 1000}`);
    for (const name of ['pedalL', 'pedalR']) assert.deepEqual([...drawn.poses[name].p], [...sim.poses[name].p], `${name} where the crank has it`);
  }
  assert.ok(view.spheres.every(Number.isFinite));

  // the toggle hides it: no rider, the bike as the physics has it, the levers as the controls set them
  assert.equal(app.trail.showRider(false), false);
  assert.equal(app.trail.riderShown, false);
  drawn = frame(ctx, trail, state);
  assert.equal(figure.visible, false);
  assert.equal(view.shown, false);
  for (const name of ['saddle', 'pedalL', 'pedalR']) assert.equal(drawn.poses[name], sim.poses[name], `${name} drawn as the physics has it`);
  assert.equal(drawn.act.dropperLever, state.act.dropperLever);
  assert.ok(same(bike.root.matrix.elements, space.matrix.elements), 'the bike drawn where the pose puts it');
  for (let i = 0; i < 30; i++) frame(ctx, trail, state);
  // and shows it again, from the bike as it stands
  assert.equal(app.trail.showRider(true), true);
  drawn = frame(ctx, trail, state);
  assert.equal(figure.visible, true);
  assert.equal(view.shown, true);
  assert.notEqual(drawn.poses.saddle, sim.poses.saddle);

  // leaving lets every part of it go: buffers, programs and its shadow
  const gone = new Set();
  const mesh = figure.getObjectByName('riderBody');
  mesh.geometry.addEventListener('dispose', () => gone.add('geometry'));
  for (const m of mesh.material) m.addEventListener('dispose', () => gone.add(m.name));
  const outline = named(stage.scene, 'trail-rider-shadow');
  assert.ok(outline, 'the outline that casts the rider\'s shadow is in the scene');
  outline.children[0].geometry.addEventListener('dispose', () => gone.add('outline'));
  await scenes.go('studio');
  assert.deepEqual([...gone].sort(), ['geometry', 'outline', 'riderHard', 'riderSoft']);
  assert.equal(named(stage.scene, 'rider'), null);
  assert.equal(named(stage.scene, 'trail-rider-shadow'), null);
  assert.equal(stage.scene.children.length, children);

  // the address's rider=0: hidden from the first frame, the drawn bike untouched by it
  const again = await scenes.go('trail', { at: 0, tier: 'desktop', rider: false });
  assert.equal(app.trail.riderShown, false);
  assert.equal(named(stage.scene, 'rider').visible, false);
  drawn = frame(ctx, again, state);
  assert.ok(same(bike.root.matrix.elements, space.matrix.elements), 'no foot down to tip the bike onto');
  for (const name of ['saddle', 'pedalL', 'pedalR']) assert.equal(drawn.poses[name], sim.poses[name]);
  await scenes.go('studio');
  assert.equal(stage.scene.children.length, children);
});

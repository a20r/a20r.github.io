// Entry point: stage, simulation, model, frame loop and the app API for the UI layer (also at window.bikeApp).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SPEC } from '../spec.js';
import { shockState, measureGeometry, fk, restBase } from '../kinematics.js';
import { buildBike } from '../model/bike.js';
import { createBikeSim, RIDER_COM } from '../physics/bike-sim.js';
import { createTerrain } from '../physics/terrain.js';
import { createStage } from './stage.js';
import { createTerrainView } from './terrain-view.js';
import { createCameraRig } from './camera.js';
import { createParts } from './parts.js';
import { createOverlays, forceWeight, forceLength } from './overlays.js';
import { createInteraction } from './interact.js';
import { createKeyboard } from './keyboard.js';
import { createActions } from './actions.js';
import { createAudio } from './audio.js';
import { createQuality } from './quality.js';
import { createSceneTerrain } from './scene-terrain.js';
import { createSpace } from './space.js';
import { createScenes } from './scenes.js';
import { createFiona } from './fiona.js';

const MODES = ['stand', 'upright', 'free'];
const TOOLS = ['drag', 'pin', 'impulse', 'orbit'];
const HOME = [0.16, 0.2, 0]; // middle of the bike in frame coordinates; the camera follows it
const SETTLE = 1.2; // s of simulation run after a reset so the bike starts at rest
const TELEMETRY_MS = 1000 / 12;
const TYRE_COLOR = 0x12b886;
const CONTACT_COLOR = 0xd6336c;
const MAX_CONTACT_ARROWS = 24;
const WHEELS = [['front', 'frontWheel'], ['rear', 'rearWheel']];
const SPIN_FADE = 60; // rpm, cadence where the pedalling torque starts to drop
const SPIN_OUT = 120; // rpm, cadence where it reaches zero
const BRAKE_REAR = 0.6; // lever pull of the brake control
const BRAKE_FRONT = [0.12, 0.4]; // without a rider, and with 60 kg or more aboard
const ORIGIN = [0, 0, 0];
const STEP_CAP = 320; // substeps the sim runs in one frame at most

const query = new URLSearchParams(location.search);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ------------------------------------------------------------------- events
const listeners = new Map();

function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => off(event, fn);
}

function off(event, fn) {
  const set = listeners.get(event);
  if (set) set.delete(fn);
}

function emit(event, data) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of [...set]) {
    try {
      fn(data);
    } catch (err) {
      // a faulty listener must not stop the frame loop
      console.error(err);
    }
  }
}

// ------------------------------------------------------------ app state
// one terrain object for the life of the sim; a scene changes the ground behind it
const studioTerrain = createTerrain();
const ground = createSceneTerrain(studioTerrain);
const sim = createBikeSim({ mode: 'upright', terrain: ground });
// sim space to render space: the identity until a scene bends the track
const space = createSpace();
const audio = createAudio();
const settings = {
  tool: 'drag', // 'drag' | 'pin' | 'impulse' | 'orbit'
  force: 400, // N, cap of the drag spring
  impulse: 10, // N s per tap with the impulse tool
  showForces: false, // ground reaction arrows
  showRider: true, // marker at the rider's centre of mass while riderMass > 0
  timeScale: 1,
  paused: false,
  sound: false,
};
const follow = { body: 'frame', local: HOME.slice() };
const stats = { fps: 0, frameMs: 0, stepMs: 0, substeps: 0, calls: 0, triangles: 0, pixelRatio: 1 };
const tick = {
  telemetry: sim.telemetry, geometry: null, level: null,
  q: sim.q, qd: sim.qd, controls: sim.controls, base: sim.base,
  mode: sim.mode, time: 0, feature: null, pins: 0, faults: 0, stats,
};
const state = {
  q: sim.q, qd: sim.qd, poses: sim.poses,
  act: { brakeFront: 0, brakeRear: 0, dropperLever: 0 },
  shock: shockState(sim.q.swingarm),
  time: 0, dt: 0,
};
const air = { front: { t: 0, vy: 0 }, rear: { t: 0, vy: 0 } };
const anchor = new THREE.Vector3();
const centre = new THREE.Vector3();
const box = new THREE.Box3();
const w3 = [0, 0, 0];

let stage = null;
let rig = null;
let parts = null;
let overlays = null;
let interaction = null;
let keyboard = null;
let actions = null;
let quality = null;
let terrainView = null;
let scenes = null;
let fiona = null; // the dog's switch for both scenes, and Fiona in the studio once she is shown (fiona.js)
let sink = null; // where the keyboard reports the ride keys, when a scene listens
let hud = null;
let canvas = null;
let studioEnvironment = null; // the studio's environment map, made on the GPU by the stage
let selection = null;
let raf = 0;
let last = 0;
let lastSimTime = 0;
let lastTick = 0;
let lastHud = 0;
let lastClicks = 0;

// Nobody sits on a bike in the work stand.
const riderLoad = () => (sim.mode === 'stand' ? 0 : clamp(+sim.controls.riderMass || 0, 0, 250));

// Crank torque of a rider right now: about 1.5 m/s^2 from rest, fading to nothing as the legs spin out.
// `base` replaces the torque from rest (N m), for a control that sets its own effort.
function pedalTorque(base) {
  const spin = clamp((SPIN_OUT - Math.abs(sim.telemetry.cadence)) / (SPIN_OUT - SPIN_FADE), 0, 1);
  return (base > 0 ? +base : clamp(0.93 * (19 + riderLoad()), 10, 160)) * spin;
}

// Lever pulls for a firm stop; an unladen bike pitches over its front wheel far sooner than a ridden one.
function brakeLevers() {
  const k = clamp(riderLoad() / 60, 0, 1);
  return { front: BRAKE_FRONT[0] + (BRAKE_FRONT[1] - BRAKE_FRONT[0]) * k, rear: BRAKE_REAR };
}

// ----------------------------------------------------------------- settings
function set(key, value) {
  let v = value;
  if (key === 'tool') {
    if (!TOOLS.includes(v)) return false;
  } else if (key === 'force') {
    v = clamp(+v, 10, 3000);
  } else if (key === 'impulse') {
    v = clamp(+v, 1, 500);
  } else if (key === 'timeScale') {
    v = clamp(+v, 0, 4);
  } else if (key === 'showForces' || key === 'showRider' || key === 'paused' || key === 'sound') {
    v = !!v;
  } else {
    return false;
  }
  if (v !== v) return false;
  if (settings[key] === v) return true;
  settings[key] = v;
  if (key === 'timeScale') sim.controls.timeScale = v;
  if (key === 'tool' && interaction) interaction.cancel();
  if (key === 'sound') {
    audio.setEnabled(v);
    // only inside a user gesture, or the browser refuses and logs a warning
    if (v && (!navigator.userActivation || navigator.userActivation.isActive)) audio.unlock();
    lastClicks = sim.telemetry.freewheel.clicks;
  }
  emit('settings', { key, value: v, settings });
  return true;
}

// ---------------------------------------------------------------- selection
function select(part, detail = null) {
  if (!parts) return false;
  const id = part && parts.has(part) ? part : null;
  parts.setSelected(id);
  selection = id ? { part: id, label: (detail && detail.label) || null, body: (detail && detail.body) || parts.bodyOf(id) } : null;
  emit('select', selection);
  return id !== null || !part;
}

// Frame one part with the camera and keep following it. A falsy id goes back to the whole bike.
function focusPart(part) {
  if (!parts) return false;
  if (fiona) fiona.bikeTaken();
  if (!part || !parts.worldBox(part, box) || box.isEmpty()) {
    follow.body = 'frame';
    follow.local = HOME.slice();
    rig.retarget();
    rig.frameBike();
    return !part;
  }
  // the box is in render space; the simulation wants the point in its own
  space.toSim(box.getCenter(centre));
  follow.body = parts.bodyOf(part);
  follow.local = sim.worldToLocal(follow.body, [centre.x, centre.y, centre.z]);
  rig.retarget();
  rig.frame(box.getBoundingSphere(new THREE.Sphere()).radius);
  return true;
}

function view(name) {
  if (!rig || !rig.views.includes(name)) return false;
  if (fiona) fiona.bikeTaken();
  follow.body = 'frame';
  follow.local = HOME.slice();
  rig.retarget();
  return rig.view(name);
}

// Background and ground colours come from the page's CSS (--scene-bg, --scene-ground), so the scene follows the colour scheme.
function applyTheme() {
  // another scene has its own colours; the studio's are applied again when it comes back
  if (!stage || (scenes && scenes.current.name !== 'studio')) return;
  const css = getComputedStyle(document.documentElement);
  const bg = css.getPropertyValue('--scene-bg').trim();
  const ground = css.getPropertyValue('--scene-ground').trim();
  if (bg) {
    stage.scene.background.set(bg);
    if (stage.scene.fog) stage.scene.fog.color.set(bg);
  }
  if (ground && terrainView) terrainView.mesh.material.color.set(ground);
}

// ----------------------------------------------------------- mode and reset
function setMode(mode) {
  if (!MODES.includes(mode)) return false;
  // a scene may offer fewer modes than the studio
  const offered = scenes ? scenes.current.modes : null;
  if (offered && !offered.includes(mode)) return false;
  if (mode === sim.mode) return true;
  sim.setMode(mode);
  emit('mode', mode);
  return true;
}

// Rest pose at world x in the given mode, already settled on its suspension.
function place(mode, x) {
  const c = sim.controls;
  const torque = c.crankTorque;
  c.crankTorque = 0;
  // free mode settles in the upright plane first, or it would start leaning over
  sim.reset({ mode: mode === 'free' ? 'upright' : mode, x });
  if (typeof sim.settle === 'function') sim.settle(SETTLE);
  if (mode === 'free') sim.setMode('free');
  c.crankTorque = torque;
}

function reset({ x = 0, mode = sim.mode } = {}) {
  if (!MODES.includes(mode)) return false;
  const before = sim.mode;
  const scene = scenes ? scenes.current : null;
  if (actions) actions.cancel();
  // a scene with a course of its own puts the bike back where its session says
  if (scene && scene.spawn) {
    scene.spawn({});
    mode = sim.mode;
    x = sim.base.p[0];
  } else {
    place(mode, +x || 0);
  }
  // the simulation dropped every user force with the reset
  if (interaction) interaction.forget();
  air.front.t = air.rear.t = 0;
  if (mode !== before) emit('mode', mode);
  emit('reset', { mode, x: +x || 0 });
  return true;
}

function clearPins() {
  if (interaction) interaction.clearPins();
}

// Escape: let go of a drag, or else clear the selection.
function cancel() {
  if (!interaction) return;
  if (interaction.dragging) interaction.cancel();
  else if (selection) select(null);
}

// Advance the simulation by a fixed time, also while paused (frame stepping).
function stepOnce(seconds = 1 / 60) {
  const s = clamp(+seconds || 0, 0, 1);
  // the scene's rider and session act before every step, also a single one
  if (scenes) scenes.current.beforeStep(s);
  if (typeof sim.settle === 'function') sim.settle(s);
  if (actions) actions.update();
}

// ---------------------------------------------------------------- telemetry
function featureAt(x) {
  const t = sim.terrain;
  const xm = x - Math.floor(x / t.period) * t.period;
  for (const f of t.features || []) if (xm >= f.x0 && xm <= f.x1) return f;
  return null;
}

// Geometry as sprung right now but stood on level ground with the bars straight: what a shop would measure.
function levelGeometry() {
  const q = { swingarm: sim.q.swingarm, forkLower: sim.q.forkLower, saddle: sim.q.saddle, steer: 0 };
  return measureGeometry(fk(q, restBase(q)));
}

function sendTelemetry() {
  tick.geometry = measureGeometry(sim.poses);
  tick.level = levelGeometry();
  tick.mode = sim.mode;
  tick.time = sim.time;
  tick.feature = featureAt(sim.base.p[0]);
  tick.pins = interaction.pinCount;
  tick.faults = sim.faults || 0;
  emit('telemetry', tick);
}

// ------------------------------------------------------------------- frame
function drawGroundForces() {
  const t = sim.telemetry;
  for (const [key] of WHEELS) {
    const c = t.tyre[key];
    if (!c.active) continue;
    const n = Math.hypot(c.force[0], c.force[1], c.force[2]);
    if (n < 1) continue;
    const k = forceLength(n) / n;
    const bx = c.point[0] + c.force[0] * k;
    const by = c.point[1] + c.force[1] * k;
    const bz = c.point[2] + c.force[2] * k;
    overlays.arrow(c.point[0], c.point[1], c.point[2], bx, by, bz, forceWeight(n), n, TYRE_COLOR);
    overlays.label(bx, by, bz, c.point[0], c.point[1], c.point[2], `${Math.round(n)} N`, 'ground', 18);
  }
  const count = Math.min(t.contactCount, MAX_CONTACT_ARROWS);
  for (let i = 0; i < count; i++) {
    const c = t.contacts[i];
    const n = Math.hypot(c.force[0], c.force[1], c.force[2]);
    if (n < 1) continue;
    const k = forceLength(n) / n;
    overlays.arrow(c.point[0], c.point[1], c.point[2], c.point[0] + c.force[0] * k, c.point[1] + c.force[1] * k, c.point[2] + c.force[2] * k, forceWeight(n), n, CONTACT_COLOR);
  }
}

function sounds(dtSim, dtReal) {
  const clicks = sim.telemetry.freewheel.clicks;
  if (settings.sound) {
    audio.clicks(clicks - lastClicks, dtReal);
    for (const [key, body] of WHEELS) {
      const a = air[key];
      if (sim.telemetry.tyre[key].active) {
        if (a.t > 0.08 && a.vy < -0.4) audio.thud(-a.vy / 4);
        a.t = 0;
      } else {
        a.t += dtSim;
        a.vy = sim.pointVelocity(body, ORIGIN, w3)[1];
      }
    }
  }
  lastClicks = clicks;
}

// Pose the model from the simulation, move the camera and draw.
function present(dtReal, now) {
  const c = sim.controls;
  state.time = sim.time;
  state.dt = Math.max(0, sim.time - lastSimTime);
  lastSimTime = sim.time;
  state.act.brakeFront = clamp(+c.brakeFront || 0, 0, 1);
  state.act.brakeRear = clamp(+c.brakeRear || 0, 0, 1);
  state.act.dropperLever = clamp(+c.dropperLever || 0, 0, 1);
  state.shock = shockState(sim.q.swingarm);
  const scene = scenes ? scenes.current : null;
  // the scene places the bike in the world and may hand back a state posed for the picture only
  app.bike.apply(scene ? scene.pose(state, dtReal) : state);

  // Fiona lives on the simulation's clock, so a pause and slow motion are hers too
  if (fiona) fiona.present(state.dt);
  space.toWorld(anchor.fromArray(sim.pointWorld(follow.body, follow.local, w3)));
  // while the owner looks at her, the orbit is centred on her face
  if (fiona) fiona.subject(anchor);
  if (!scene || !scene.camera(dtReal, anchor)) rig.update(dtReal, anchor);
  terrainView.update(sim.base.p[0], sim.base.p[2]);
  stage.follow(space.toWorld(centre.fromArray(sim.pointWorld('frame', HOME, w3))));
  if (scene) scene.present(dtReal, state.dt);

  parts.update(now);
  overlays.begin();
  interaction.draw(overlays, now);
  if (settings.showForces) drawGroundForces();
  overlays.end();
  const rider = +c.riderMass || 0;
  overlays.setRider(settings.showRider && rider > 0, sim.pointWorld('frame', RIDER_COM, w3), rider);

  sounds(state.dt, dtReal);
  stage.renderer.render(stage.scene, stage.camera);
  stats.calls = stage.renderer.info.render.calls;
  stats.triangles = stage.renderer.info.render.triangles;
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const elapsed = Math.max(0, (now - last) / 1000);
  const dtReal = Math.min(elapsed, 0.25);
  last = now;
  // between two scenes there is no whole scene to step or draw
  if (scenes.switching) return;
  const scene = scenes.current;
  (scene.quality || quality).sample(elapsed);
  if (elapsed > 0 && elapsed < 2) {
    stats.frameMs = stats.frameMs ? stats.frameMs + (elapsed * 1000 - stats.frameMs) * 0.1 : elapsed * 1000;
    stats.fps = 1000 / stats.frameMs;
  }
  if (scene.sink !== sink) {
    // the ride keys go to the scene's rider while it listens
    sink = scene.sink;
    keyboard.setSink(sink);
  }
  interaction.update(now);
  keyboard.update(dtReal);
  stats.substeps = 0;
  if (!settings.paused) {
    const t0 = performance.now();
    // told the time the step below covers: at most 0.05 s of a frame times the time scale, and never more than the sim's cap
    scene.beforeStep(Math.min(Math.min(dtReal, 0.05) * settings.timeScale, STEP_CAP * sim.fixedDt));
    stats.substeps = sim.step(dtReal);
    stats.stepMs += (performance.now() - t0 - stats.stepMs) * 0.1;
    actions.update();
  }
  present(dtReal, now);
  if (now - lastTick >= TELEMETRY_MS) {
    lastTick = now;
    sendTelemetry();
  }
  if (hud && now - lastHud > 250) {
    lastHud = now;
    hud.textContent = `${stats.fps.toFixed(0)} fps  ${stats.frameMs.toFixed(1)} ms\nstep ${stats.stepMs.toFixed(2)} ms  ${stats.substeps} substeps\n${stats.calls} calls  ${(stats.triangles / 1000).toFixed(0)}k tris\npixel ratio ${stats.pixelRatio}  faults ${sim.faults || 0}`;
  }
}

function start() {
  if (raf || document.hidden) return;
  last = performance.now();
  ((scenes && scenes.current.quality) || quality).rest();
  raf = requestAnimationFrame(frame);
}

function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function fit() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  stage.resize(w, h);
  rig.resize(w, h);
}

// --------------------------------------------------------------------- boot
function showMessage(text) {
  const el = document.getElementById('message');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
}

function hasWebGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}

// After a lost context an environment map, which lives on the GPU only, is black: the studio's is drawn again into its own target, the one the scene manager keeps.
function contextRestored() {
  const make = THREE.PMREMGenerator.prototype._allocateTarget;
  if (studioEnvironment && typeof make === 'function') {
    const pmrem = new THREE.PMREMGenerator(stage.renderer);
    // a target like the one the stage drew into, around the same texture
    pmrem._allocateTarget = function () {
      const target = make.call(this);
      target.texture = studioEnvironment;
      return target;
    };
    const room = new RoomEnvironment();
    pmrem.fromScene(room, 0.03);
    pmrem.dispose();
    room.dispose();
  }
  const scene = scenes ? scenes.current : null;
  if (scene && scene.restored) scene.restored();
  if (fiona) fiona.restored();
}

// The scene on screen lets its own objects go while the old context is gone, where deleting them is silent.
function contextLost() {
  const scene = scenes ? scenes.current : null;
  if (scene && scene.lost) scene.lost();
  if (fiona) fiona.lost();
}

async function boot() {
  canvas = document.getElementById('scene');
  if (!hasWebGL()) throw Object.assign(new Error('WebGL 2 is not available'), { code: 'no-webgl' });

  const fixedRatio = parseFloat(query.get('dpr')) || null;
  stage = createStage(canvas, { pixelRatio: fixedRatio || Math.min(window.devicePixelRatio || 1, 2) });
  app.stage = stage;
  studioEnvironment = stage.scene.environment;
  // after the renderer's own listener, which sets the context up again
  canvas.addEventListener('webglcontextrestored', contextRestored);
  canvas.addEventListener('webglcontextlost', contextLost);
  stage.scene.fog = new THREE.Fog(stage.scene.background, 30, 95);
  quality = createQuality({
    renderer: stage.renderer,
    sun: stage.sun,
    fixedRatio,
    onChange: (l) => {
      stats.pixelRatio = l.ratio;
      if (rig) fit();
    },
  });
  stats.pixelRatio = quality.ratio;

  terrainView = createTerrainView(studioTerrain);
  stage.scene.add(terrainView.mesh);
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  rig = createCameraRig(stage.camera, {
    groundHeight: (x, z) => (scenes ? scenes.current.groundHeight(x, z) : studioTerrain.height(x, z)),
    groundRef: () => (scenes ? scenes.current.groundRef() : 0),
  });
  app.camera = rig;
  fit();
  new ResizeObserver(fit).observe(canvas);
  window.addEventListener('resize', fit);

  place('upright', 0);
  anchor.fromArray(sim.pointWorld('frame', HOME, w3));
  rig.view('three-quarter', { instant: true });
  rig.update(0, anchor);
  stage.follow(anchor);
  // the empty track shows while the model builds
  stage.renderer.render(stage.scene, stage.camera);

  const bike = await buildBike();
  // decals and other meshes their modules marked as too thin to cast a shadow
  bike.root.traverse((o) => {
    if (o.userData.noShadow) o.traverse((m) => { m.castShadow = false; });
  });
  stage.scene.add(bike.root);
  app.bike = bike;
  parts = createParts(bike);
  app.parts = parts;

  const layer = document.getElementById('overlay') || document.body;
  overlays = createOverlays({ scene: stage.scene, camera: stage.camera, layer, rig, space });
  interaction = createInteraction({
    canvas, camera: stage.camera, sim, bike, rig, parts, settings, emit, space,
    onTap: (hit) => select(hit && hit.part, hit),
    onDoubleTap: (hit) => focusPart(hit && hit.part),
  });
  actions = createActions({ sim, toGround: () => sim.mode === 'stand' && setMode('upright'), pedalTorque, emit });
  Object.assign(app.actions, { drop: actions.drop, push: actions.push, hop: actions.hop, spinCranks: actions.spinCranks, spinWheel: actions.spinWheel, bounce: actions.bounce });
  keyboard = createKeyboard({ sim, app });
  // made before the scenes, which tell her when the studio is left and entered; nothing of hers is fetched until she is shown
  fiona = createFiona({
    stage, rig, emit,
    asked: query.has('fiona') ? query.get('fiona') !== '0' : null,
    tier: query.get('tier'),
    toBike: () => focusPart(null),
    quiet: () => quality.rest(),
  });
  app.fiona = fiona;
  scenes = createScenes({
    app, sim, ground, studioTerrain, stage, rig, bike, parts, overlays, interaction, keyboard, quality, space, settings, emit, applyTheme, fit, terrainView,
  });
  app.scenes = scenes;
  // fetched on the first visit: the studio never asks for a file of the trail
  scenes.register('trail', async (ctx) => (await import('../trail/index.js')).createTrailScene(ctx));

  if (query.has('debug')) {
    hud = document.createElement('pre');
    hud.style.cssText = 'position:absolute;left:8px;top:8px;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,0.6);border-radius:4px;pointer-events:none';
    layer.appendChild(hud);
  }

  window.addEventListener('pointerdown', audio.unlock, true);
  window.addEventListener('keydown', audio.unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
      keyboard.release();
      interaction.cancel();
      audio.suspend();
    } else {
      start();
    }
  });

  if (stage.renderer.extensions.has('KHR_parallel_shader_compile')) {
    try {
      // compiles the shaders off the main thread; elsewhere the first frame does it
      await stage.renderer.compileAsync(stage.scene, stage.camera);
    } catch {
      // not fatal: the first frame compiles whatever is missing
    }
  }
  lastSimTime = sim.time;
  present(0, performance.now());
  sendTelemetry();
  start();
  emit('ready', app);
  return app;
}

export const app = {
  sim,
  spec: SPEC,
  riderCom: RIDER_COM,
  bike: null,
  stage: null,
  camera: null,
  parts: null,
  scenes: null,
  fiona: null,
  space,
  settings,
  stats,
  modes: MODES,
  tools: TOOLS,
  ready: null,
  on, off, set,
  select, focusPart, view, setMode, reset, clearPins, cancel, stepOnce, pedalTorque, brakeLevers, applyTheme,
  drive: (control, down = true) => (keyboard ? keyboard.press(control, down) : false),
  // let go of the bars: they ease back to straight first, then the steering target is cleared
  releaseSteering: () => { if (keyboard) keyboard.straighten(); },
  removePin: (index) => interaction && interaction.removePin(index),
  pins: () => (interaction ? interaction.pinList() : []),
  setInsets: (insets) => rig && rig.setInsets(insets),
  get selection() { return selection; },
  get scene() { return scenes ? scenes.current : null; },
  get hover() { return interaction ? interaction.hover : null; },
  // filled in once the bike is built; until then they do nothing
  actions: { drop() {}, push() {}, hop() {}, spinCranks() {}, spinWheel() {}, bounce() {} },
};

window.bikeApp = app;
app.ready = boot();
// The scene the address asks for. Asked first, it is entered after the interface has laid out the studio it will come back to.
// Fiona is built for the studio only once it is known to be the scene that stands: an address for the trail builds her there alone.
app.ready.then(() => scenes.fromAddress().catch((err) => console.error(err)).then(() => scenes.current.name === 'studio' && fiona.enter()), () => {});
app.ready.catch((err) => {
  if (err && err.code === 'no-webgl') {
    showMessage('This page needs WebGL 2, which is not available in this browser.');
  } else {
    showMessage('The bike viewer could not start.');
    console.error(err);
  }
  emit('error', err);
});

export default app;

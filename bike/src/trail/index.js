// Owner: W3 until W10 takes it over. The trail scene: the course, its terrain, the rider, the session and the pose under the plain look, with the chase and the free camera.

import { createCourse } from './course.js';
import { createProfileTerrain } from './profile-terrain.js';
import { createRider } from './rider.js';
import { createSession } from './session.js';
import { createPose } from './pose.js';
import { scatterSteps } from './scatter.js';
import { deviceTier, createLadder } from './tiers.js';
import { createScenery } from './scenery.js';
import { createCameras } from './cameras.js';
import { SHOTS } from './shots.js';
import { createStats, createDebug } from './debug.js';

const RIDER_MASS = 80; // kg, the rider nobody sees
const FLOOR = 0.25; // m the camera floor lies above the ground
const FREE = { maxDist: 30, maxEl: 75 }; // m and degrees: the free camera stays by the bike and out of a view straight down
const LENS_TIME = 0.4; // s for the lens to ease to the free camera's
const FREEZE_LEAD = 15; // m before a frozen position where the bike starts riding
const FREEZE_STEP = 1 / 60; // s
const FREEZE_LIMIT = 90; // s of riding after which a freeze gives up
const SLICE_MS = 12; // ms of building before the page gets a frame
const SCATTER_SHARE = 0.1; // of the progress line: planting the forest, before the scenery builds
const TURNED = ['steer', 'forkLower', 'frontWheel']; // the bodies the bars carry
// the plain look has nothing for the ladder of tiers.js to take away; until the drawing layers are in, the studio's ladder keeps the frame rate
const OWN_LADDER = false;

const DEG = Math.PI / 180;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ctx: what createScenes was given
export function createTrailScene(ctx) {
  const { app, sim, studioTerrain, stage, rig, bike, space, settings } = ctx;
  const intent = { brake: false, pedal: false, held: false };
  const frame = { heading: 0, vy: 0 }; // what the rig is told about the trail each frame
  const hooked = new Set(); // bike materials the scenery has its hooks on
  let course = null;
  let terrain = null;
  let rider = null;
  let session = null;
  let pose = null;
  let scenery = null;
  let cameras = null;
  let ladder = null;
  let stats = null;
  let debug = null;
  let now = null; // pose of the frame being drawn
  let shown = null; // the state the model is drawn from: the sim's, with the bars turned for the picture
  let shownFrom = null;
  let free = false; // the rig has the camera
  let chosen = ''; // camera name the flags below belong to
  let commands = 0; // rig commands seen so far
  let rail = NaN; // height of the grade line under the bike last frame
  let outside = false; // a spawn asked for by the app, which announces the reset itself
  let chrome = null; // the interface element hidden for a capture

  async function prepare(onProgress = () => {}, options = {}) {
    if (course) return;
    let t0 = Date.now();
    // the page gets a frame whenever a slice is used up
    const frame = async () => {
      if (Date.now() - t0 < SLICE_MS) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      t0 = Date.now();
    };
    course = createCourse();
    // the trail terrain works through the io array the sim captured from the studio terrain
    terrain = createProfileTerrain({ points: course.profilePoints(), features: course.features, io: studioTerrain.io });
    rider = createRider({ sim, course });
    session = createSession({ sim, course, rider });
    pose = createPose({ sim, course });
    const tier = deviceTier(typeof navigator === 'undefined' ? null : navigator, typeof window === 'undefined' ? null : window, options.tier || null);
    // runs a building generator to its end and returns what it returns
    const inSlices = async (steps, report) => {
      for (;;) {
        await frame();
        const step = steps.next();
        if (step.done) return step.value;
        report(+step.value || 0);
      }
    };
    const scatter = await inSlices(scatterSteps(course, { seed: course.seed }), (done) => onProgress(SCATTER_SHARE * done));
    scenery = createScenery({ renderer: stage.renderer, scene: stage.scene, camera: stage.camera, course, scatter, tier });
    cameras = createCameras({ camera: stage.camera, rig, course, scenery });
    ladder = createLadder({ tier, apply: (state) => scenery.apply(state), locked: !!options.tier });
    stats = createStats();
    stats.tier = tier;
    debug = createDebug({ trail: { course, session, rider, cameras, stats }, scenery });
    session.on('spawn', (e) => {
      pose.snap();
      now = pose.update(0, false);
      rail = NaN;
      if (outside) return;
      // a respawn of the session's own: the sim dropped every user force, as on a reset from the app
      if (ctx.interaction) ctx.interaction.forget();
      if (ctx.emit) ctx.emit('reset', { mode: sim.mode, x: e.station });
    });
    await inSlices(scenery.prepare(), (done) => onProgress(SCATTER_SHARE + (1 - SCATTER_SHARE) * done));
    onProgress(1);
  }

  // The fog, lights, tone mapping and camera planes of the scenery; the scene manager puts the studio's back.
  function install(look) {
    const { renderer, scene, camera, sun, hemi, fill } = stage;
    scene.background = look.background;
    if (look.fog) scene.fog = look.fog;
    if (look.environment) scene.environment = look.environment;
    sun.color.copy(look.sun.color);
    sun.intensity = look.sun.intensity;
    hemi.color.copy(look.hemi.sky);
    hemi.groundColor.copy(look.hemi.ground);
    hemi.intensity = look.hemi.intensity;
    fill.intensity = look.fill.intensity;
    const box = sun.shadow.camera;
    box.left = box.bottom = -look.shadow.half;
    box.right = box.top = look.shadow.half;
    box.near = look.shadow.near;
    box.far = look.shadow.far;
    box.updateProjectionMatrix();
    sun.shadow.bias = look.shadow.bias;
    sun.shadow.normalBias = look.shadow.normalBias;
    sun.shadow.radius = look.shadow.radius;
    if (renderer) {
      renderer.toneMapping = look.toneMapping;
      renderer.toneMappingExposure = look.exposure;
    }
    camera.near = look.near;
    camera.far = look.far;
    camera.updateProjectionMatrix();
  }

  // Rides from the station before `at` up to it without drawing, then pauses there: the same still from the same address.
  function freeze(at) {
    spawn({ at: Math.max(at - FREEZE_LEAD, 0) });
    for (let t = 0; t < FREEZE_LIMIT && now.sRef < at && session.phase !== 'finished'; t += FREEZE_STEP) {
      beforeStep(FREEZE_STEP);
      sim.settle(FREEZE_STEP);
      now = pose.update(FREEZE_STEP, false);
    }
    app.set('paused', true);
  }

  // options: { at, freeze, cam, cruise, auto, assist, tier, ui, debug }; the scene manager has switched the terrain already
  async function enter(options = {}) {
    sim.controls.riderMass = RIDER_MASS;
    if (options.cruise !== undefined) rider.cruise = options.cruise;
    if (options.auto !== undefined) rider.auto = options.auto;
    if (options.assist !== undefined) rider.assist = options.assist;
    if (!cameras.set(options.cam || 'chase')) cameras.set('chase');
    chosen = '';
    commands = rig.inputs;
    bike.root.matrixAutoUpdate = false;
    stage.scene.add(scenery.group);
    debug.group.visible = !!options.debug;
    stage.scene.add(debug.group);
    install(scenery.look);
    bike.root.traverse((o) => {
      if (!o.material) return;
      for (const material of Array.isArray(o.material) ? o.material : [o.material]) hooked.add(material);
    });
    for (const material of hooked) scenery.attach(material);
    scenery.apply(ladder.state);
    ladder.rest();
    rig.limits(FREE);
    app.set('tool', 'orbit');
    app.set('showRider', false);
    app.set('paused', false);
    if (stage.renderer && ladder.state.pixelRatio < stage.renderer.getPixelRatio()) {
      stage.renderer.setPixelRatio(ladder.state.pixelRatio);
      if (ctx.fit) ctx.fit();
    }
    if (options.ui === false && typeof document !== 'undefined') {
      // no chrome, for captures; the whole picture is the view then
      chrome = document.getElementById('ui');
      if (chrome) chrome.style.visibility = 'hidden';
      rig.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    }
    app.trail = { course, session, rider, cameras, stats };
    if (options.freeze !== undefined) freeze(options.freeze);
    else spawn({ at: +options.at || 0 });
  }

  // Undoes what the scene manager does not save: the scene's own objects, hooks and marks.
  function exit() {
    stage.scene.remove(scenery.group);
    stage.scene.remove(debug.group);
    for (const material of hooked) scenery.detach(material);
    hooked.clear();
    space.reset();
    intent.brake = false;
    intent.pedal = false;
    intent.held = false;
    if (chrome) chrome.style.visibility = '';
    chrome = null;
    free = false;
    delete app.trail;
  }

  function spawn(options) {
    outside = true;
    try {
      session.spawn(options);
    } finally {
      outside = false;
    }
  }

  function beforeStep(dt) {
    intent.held = !!(ctx.interaction && ctx.interaction.holding);
    session.beforeStep(dt, intent);
  }

  function place(state, dtReal) {
    now = pose.update(dtReal, intent.held || !!settings.paused);
    space.set(now.matrix, now);
    bike.root.matrix.fromArray(now.matrix);
    bike.root.matrixWorldNeedsUpdate = true;
    if (shownFrom !== state) {
      // inherits everything from the app's state; only the three turned bodies are its own
      shownFrom = state;
      shown = Object.create(state);
      shown.poses = Object.create(state.poses);
      for (const name of TURNED) shown.poses[name] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
    }
    pose.turned(state.poses, shown.poses);
    return shown;
  }

  function lens(dtReal) {
    const view = stage.camera;
    const shot = view.aspect < 1 ? SHOTS.orbit.portrait : SHOTS.orbit;
    if (Math.abs(view.fov - shot.fov) < 0.01) return;
    const wide = Math.tan((view.fov * DEG) / 2);
    view.fov += (shot.fov - view.fov) * (dtReal > 0 ? 1 - Math.exp(-dtReal / LENS_TIME) : 0);
    view.updateProjectionMatrix();
    // the camera backs off as the lens narrows, so the bike keeps its size and a view asked for under the old lens still fits
    rig.dolly(wide / Math.tan((view.fov * DEG) / 2));
    commands = rig.inputs;
  }

  // The rig runs every frame. While a shot has the camera the rig takes on the shot's view after each frame,
  // so a command to it (a drag, a pinch, a view) starts from the picture on screen and hands the camera to the owner.
  function camera(dtReal, anchor) {
    const line = course.gradeLine(now.sRef);
    frame.heading = now.heading;
    // the follow point sinks with the trail; told so, the rig does not lag behind it
    frame.vy = dtReal > 0 && rail === rail ? clamp((line - rail) / dtReal, -30, 30) : 0;
    rail = line;
    if (cameras.name !== chosen) {
      chosen = cameras.name;
      free = false;
      commands = rig.inputs;
    } else if (rig.inputs !== commands) {
      commands = rig.inputs;
      if (!free) {
        free = true;
        cameras.set('orbit');
        chosen = cameras.name;
      }
    }
    rig.update(dtReal, anchor, frame);
    if (free) {
      lens(dtReal);
      return true;
    }
    cameras.update(dtReal, now, session);
    rig.adopt();
    // chosen by name, the free camera starts from its own shot
    if (chosen === 'orbit') free = true;
    return true;
  }

  function present(dtReal, dtScene) {
    const { sun, renderer } = stage;
    const look = scenery.look;
    // the app has put the sun's target on the bike; the light comes from the trail's sun
    sun.position.copy(sun.target.position).addScaledVector(look.sun.direction, look.shadow.distance);
    const t0 = performance.now();
    scenery.update(dtScene, now, stage.camera);
    stats.sceneMs += (performance.now() - t0 - stats.sceneMs) * 0.1;
    stats.rung = ladder.rung;
    stats.stepMs = app.stats ? app.stats.stepMs : 0;
    if (!renderer) return;
    // the counts of the frame before this one
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.programs = renderer.info.programs ? renderer.info.programs.length : 0;
    stats.geometries = renderer.info.memory.geometries;
    stats.textures = renderer.info.memory.textures;
  }

  function sink({ pedal, brake }) {
    intent.pedal = !!pedal;
    intent.brake = !!brake;
  }

  return {
    name: 'trail',
    modes: ['upright'],
    get terrain() { return terrain; },
    prepare, enter, exit, spawn, beforeStep,
    pose: place,
    camera, present,
    groundHeight: (x, z) => scenery.groundHeight(x, z) + FLOOR,
    groundRef: () => course.gradeLine(now.sRef),
    get quality() { return OWN_LADDER ? ladder : null; },
    // the keyboard reports ride keys here while the automatic rider is on
    get sink() { return rider && rider.auto ? sink : null; },
  };
}

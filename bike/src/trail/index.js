// Owner: W10. The trail scene: the course, its terrain, the rider, the session and the pose, the scenery with its look installed on the page's renderer and lights, the ladder, and the shot and free cameras.
// The rider on the bike: its figure, posed every frame by the motion and the solver of src/trail/rider/.

import { Object3D, Vector3 } from 'three';
import { createCourse } from './course.js';
import { createProfileTerrain } from './profile-terrain.js';
import { createRider } from './rider.js';
import { createSession } from './session.js';
import { createPose, tyreGround } from './pose.js';
import { WHEEL, MASS } from '../spec.js';
import { scatterSteps } from './scatter.js';
import { deviceTier, createLadder } from './tiers.js';
import { createScenery } from './scenery.js';
import { createCameras, CAMERA_NAMES } from './cameras.js';
import { createBikeShadow, createRiderShadow } from './bike-shadow.js';
import { createStats, createDebug } from './debug.js';
import { createSkeleton, pointsFor } from './rider/skeleton.js';
import { createSolver } from './rider/solver.js';
import { figureSteps } from './rider/figure.js';
import { buildShapeSteps } from './rider/shape.js';
import { createMotion } from './rider/motion.js';
import { dogFollow, dogSteps, createDogView } from './dog.js';
import { loadHead } from './dog/strand-head.js';

const RIDER_MASS = 80; // kg, the rider nobody sees
const FLOOR = 0.25; // m the camera floor lies above the ground
const FREE = { maxDist: 30, maxEl: 75 }; // m and degrees: the free camera stays by the bike and out of a view straight down
const FREEZE_LEAD = 15; // m before a frozen position where the bike starts riding
const FREEZE_STEP = 1 / 60; // s
const FREEZE_LIMIT = 90; // s of riding after which a freeze gives up
const SLICE_MS = 8; // ms of building before the page gets a frame; a step that starts late may run it to 12
const STEP_MS = 4; // ms a building step is given: a slice stops taking steps this long before its end
const SLOW_PAGE = 50; // ms: a page that takes longer than this for its turn between two slices is not animating anyway
const STRETCH_MS = 250; // ms a slice may then take, at most
const SCATTER_SHARE = 0.1; // of the progress line: planting the forest, before the scenery builds
const RIDER_SHARE = 0.06; // of the progress line: the rider, after the scenery
const OUTLINE_SHARE = 0.2; // of the rider's share: the outline that casts its shadow
const DOG_SHARE = 0.05; // of the progress line: Fiona, after the rider
const FIONA_SHOWN = false; // Fiona is hidden by default while she is built; the switch, the key F and fiona=1 show her
const DOG_PLACED = 2; // frames after a spawn in which she is put by the bike again: the camera she sits toward has moved there by the second
const TURNED = ['steer', 'forkLower', 'frontWheel']; // the bodies the bars carry
const COMPILE_LIMIT = 30000; // ms the shaders get behind the veil; after that the first frames compile what is left
const COUNT_EVERY = 30; // frames between two readings of what the layers say they draw
const FREEZE_REST = 3; // s a still past the finish line gives Fiona to come up and sit
const STILL_FRAMES = 3; // frames drawn after a freeze before the still counts as on the canvas
const HAUL_SPEED = 1; // m/s backwards, the most a force left on the bike may drag it at
const HAUL_TIME = 0.5; // s of that before the force lets go
const HAUL_REACH = 10; // m back from the furthest point of a hold that any hand may take the bike
const HAUL_END = 12; // m before the finish line where a force left behind lets go of a bike that rides on
const TYRE_REACH = 0.03; // m past a tyre's radius that its pressing reaches, for the knobs
const BIKE_MASS = Object.values(MASS).reduce((sum, part) => sum + part.m, 0); // kg, for the speed a blow gives the bike and rider
const SLOW_ENTRY = 10000; // ms of the scene's own work in an entry, building and compiling, after which the ride starts a tier down; the page's frames between slices are not counted

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// The rider's body as spheres for the cameras to keep out of: bone, centre in the bone's space (m), radius (m).
const BODY = [
  ['pelvis', [-0.02, 0, 0], 0.17], ['spine1', [0, 0.1, 0], 0.16], ['spine2', [0, 0.14, 0], 0.2], ['head', [0.02, 0.09, 0], 0.16],
  ['upperArmL', [0, -0.15, 0], 0.075], ['upperArmR', [0, -0.15, 0], 0.075], ['forearmL', [0.13, 0, 0], 0.065], ['forearmR', [0.13, 0, 0], 0.065],
  ['handL', [0.07, -0.01, 0], 0.06], ['handR', [0.07, -0.01, 0], 0.06], ['thighL', [0, -0.21, 0], 0.1], ['thighR', [0, -0.21, 0], 0.1],
  ['shinL', [0, -0.2, 0], 0.08], ['shinR', [0, -0.2, 0], 0.08], ['footL', [0.06, -0.05, 0], 0.08], ['footR', [0.06, -0.05, 0], 0.08],
];

// What the address says beyond the options the scene manager reads: the layers to build, the plain look, a fixed pixel ratio.
function extras(options) {
  const query = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const layers = options.layers !== undefined ? options.layers : query.get('layers');
  return {
    layers: layers === null ? null : (Array.isArray(layers) ? layers : String(layers).split(',')).map((name) => name.trim()).filter(Boolean),
    plain: options.plain !== undefined ? !!options.plain : query.get('plain') === '1',
    ratio: +options.dpr || parseFloat(query.get('dpr')) || 0,
  };
}

// Hands the page a frame between two slices of building. A message comes back at once; a timer waits 4 ms after a few in a row.
// Node handles its messages in a row without a turn for its timers, and has setImmediate for this.
function createPacer() {
  const direct = typeof setImmediate === 'function' ? setImmediate : null;
  const channel = direct || typeof MessageChannel === 'undefined' ? null : new MessageChannel();
  let wake = null;
  if (channel) channel.port1.onmessage = () => wake && wake();
  let t0 = performance.now();
  let room = SLICE_MS; // ms the slice under way may take
  const note = (used) => {
    if (room > SLICE_MS) pacer.stretched = Math.max(pacer.stretched, used);
    else pacer.slice = Math.max(pacer.slice, used);
    if (room === SLICE_MS && used > SLICE_MS) pacer.late++;
    pacer.slices++;
    pacer.work += used;
  };
  const pacer = {
    slice: 0, // ms, the longest the page went without a frame while it kept up
    stretched: 0, // ms, the longest slice on a page that did not
    slices: 0,
    late: 0, // slices that ran over SLICE_MS because one step was long
    work: 0, // ms of building in all
    // resolves at once while the slice has room for another step
    async turn() {
      const used = performance.now() - t0;
      if (used < room - STEP_MS) return;
      note(used);
      await new Promise((resolve) => {
        wake = resolve;
        if (channel) channel.port2.postMessage(0);
        else (direct || setTimeout)(resolve, 0);
      });
      const away = performance.now() - t0 - used;
      t0 += used + away;
      // where the page's own frame takes many slices, the building gets a third of the time and the wait is not drawn out
      room = away > SLOW_PAGE ? Math.min(away / 2, STRETCH_MS) : SLICE_MS;
    },
    close() {
      note(performance.now() - t0);
      // an open port would keep a node process alive
      if (channel) channel.port1.close();
    },
  };
  return pacer;
}

// ctx: what createScenes was given
export function createTrailScene(ctx) {
  const { app, sim, studioTerrain, stage, rig, bike, space, settings } = ctx;
  const intent = { brake: false, pedal: false, held: false };
  const frame = { heading: 0, vy: 0, still: false }; // what the rig is told about the trail each frame
  const hooked = new Set(); // bike materials the scenery has its hooks on
  const flags = new Map(); // bike mesh -> the castShadow it came with
  const lit = [null, null]; // the selected and the hovered part when the bike's materials were last looked through
  const centre = new Vector3();
  const tyreMaterials = new Set(); // the materials of the tyres' meshes, pressed flat on the ground
  const contact = new Float64Array(6); // the ground under a tyre: tyreGround
  const nothing = new Object3D(); // what relight() hands the renderer to compile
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
  let proxy = null; // the low casters that stand in for the bike in the shadow pass
  let proxied = false; // they cast in place of the bike
  let built = null; // what the scenery is made from: { scatter, tier, layers, plain }
  let rail = NaN; // height of the grade line under the bike last frame
  let outside = false; // a spawn asked for by the app, which announces the reset itself
  let chrome = null; // the interface element hidden for a capture
  let fixedRatio = 0; // a pixel ratio the address asked for, which the ladder leaves alone
  let shadowPass = null; // the renderer's own shadow pass while the scene counts what it draws
  let sunCast = true; // whether the studio's sun cast a shadow when the page came in
  let frames = 0; // drawn since the page entered
  let froze = false; // the bike stands where a freeze put it
  let still = 0; // frames to draw before that still is on the canvas
  let reached = NaN; // m along the trail, the furthest the bike got in the hold under way
  let hauled = 0; // s a force left on the bike has dragged it backwards
  let entryWork = 0; // ms of building since the last entry ended, as the pacers count it
  let lostOn = false; // the scenery was let go when the context went, and waits for it to come back
  let ownImpulse = null; // the sim's applyImpulse, while the trail reads the blows given through it
  let figure = null; // the rider drawn on the bike: figure.js, built once with the trail and sent to the renderer at each entry
  let motion = null; // its targets each frame: motion.js
  let solver = null;
  let riderPose = null; // the solved pose: solver.js createPose
  let riderShadow = null; // its outline in the shadow pass, where the sun casts
  let riderShown = false; // hidden by default while the figure is rebuilt; the toggle, the key R and rider=1 show it
  let riderClock = 0; // sim time the rider was last posed at
  let frozenPoses = null; // the drawn poses of the freeze loop, the bars turned
  const riderInput = { poses: null, q: null, telemetry: null, controls: null, pose: null, rider: null, phase: 'settling', crash: '', side: 0 }; // motion.js, CONTRACTS
  const riderDrawn = { saddle: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalL: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalR: { p: [0, 0, 0], q: [0, 0, 0, 1] } };
  const tilted = new Float64Array(16); // the drawn matrix tipped onto a planted foot
  let drawnMatrix = null; // the matrix the bike and the rider are drawn with this frame
  const bodyBone = new Int32Array(BODY.length);
  const bodyAt = Float64Array.from(BODY.flatMap(([, p]) => p));
  const eyeAt = new Float64Array(3); // the point between the eyes, head space
  // For the cameras, world space, filled every frame the rider is drawn: the body as spheres (x, y, z, r), a sphere round all of it,
  // the eye point and the head's forward and up; showHead(false) hides head, helmet and glasses for a view from the eyes.
  const riderView = {
    shown: false,
    spheres: new Float64Array(BODY.length * 4),
    centre: new Float64Array(3),
    radius: 0,
    eye: new Float64Array(3),
    forward: new Float64Array(3),
    up: new Float64Array(3),
    showHead: (on) => figure && figure.showHead(on),
  };
  for (let k = 0; k < BODY.length; k++) riderView.spheres[k * 4 + 3] = BODY[k][2];
  let dog = null; // Fiona: dog.js, built once with the trail and sent to the renderer at each entry
  let dogShown = FIONA_SHOWN;
  let dogFresh = 0; // frames left in which she is put by the bike as it stands
  const dogView = createDogView(); // for the cameras, filled every frame she is drawn
  const dogBike = { s: 0, speed: 0, phase: 'settling', lean: 0, air: false }; // what she follows: the drawn bike
  // ms: all of prepare() by the clock and the building in it, its longest stretch without a frame (and on a page too slow to animate, where slices are longer),
  // the longest single step of a building generator and whose it was, the parts that cannot be cut, the last enter() and its shader compile; slices and late are counts
  const timings = { prepare: 0, work: 0, slice: 0, stretched: 0, slices: 0, late: 0, step: [0, ''], blocks: {}, enter: 0, compile: 0, own: 0 };

  async function prepare(onProgress = () => {}, options = {}) {
    if (course) return;
    const started = performance.now();
    const pacer = createPacer();
    // one piece of work that cannot be cut into steps, with a frame for the page after it
    const block = async (name, work) => {
      const t0 = performance.now();
      const made = work();
      timings.blocks[name] = performance.now() - t0;
      await pacer.turn();
      return made;
    };
    // runs a building generator to its end and returns what it returns
    const inSlices = async (name, steps, report) => {
      for (;;) {
        await pacer.turn();
        const t0 = performance.now();
        const step = steps.next();
        const ms = performance.now() - t0;
        if (ms > timings.step[0]) timings.step = [ms, name];
        if (step.done) return step.value;
        report(+step.value || 0);
      }
    };
    try {
      const asked = extras(options);
      fixedRatio = asked.ratio;
      course = await block('course', () => createCourse());
      const points = await block('polyline', () => course.profilePoints());
      // the trail terrain works through the io array the sim captured from the studio terrain
      terrain = await block('terrain', () => createProfileTerrain({ points, features: course.features, io: studioTerrain.io }));
      rider = createRider({ sim, course });
      session = createSession({ sim, course, rider });
      pose = createPose({ sim, course });
      const page = typeof window === 'undefined' ? null : window;
      const tier = deviceTier(typeof navigator === 'undefined' ? null : navigator, page, options.tier || null);
      const scatter = await inSlices('scatter', scatterSteps(course, { seed: course.seed }), (done) => onProgress(SCATTER_SHARE * done));
      // without a renderer there is nothing to draw the look with: the plain one stands in, as it does when the address asks for it
      built = { scatter, tier, layers: asked.layers, plain: asked.plain || !stage.renderer };
      ladder = createLadder({ tier, apply: settle, locked: !!options.tier, deviceRatio: fixedRatio || (page && page.devicePixelRatio) || 1 });
      stats = createStats();
      stats.tier = tier;
      proxy = createBikeShadow({ bike });
      await block('scenery', dress);
      session.on('crash', (e) => {
        riderInput.crash = e && e.reason ? e.reason : 'crash';
      });
      session.on('spawn', (e) => {
        pose.snap();
        now = pose.update(0, false);
        rail = NaN;
        // the rider starts again from the bike as it stands
        if (motion) motion.reset();
        dogFresh = DOG_PLACED;
        riderInput.crash = '';
        riderInput.side = 0;
        if (outside) return;
        // a respawn of the session's own: the sim dropped every user force, as on a reset from the app
        if (ctx.interaction) ctx.interaction.forget();
        if (ctx.emit) ctx.emit('reset', { mode: sim.mode, x: e.station });
      });
      await inSlices('scenery', scenery.prepare(), (done) => onProgress(SCATTER_SHARE + (1 - SCATTER_SHARE - RIDER_SHARE - DOG_SHARE) * done));
      // the scenery times its own steps and knows which layer each belongs to
      const longest = scenery.timings ? scenery.timings.longest : [0, ''];
      if (longest[0] >= timings.step[0] - 0.5) timings.step = [longest[0], longest[1]];
      // from where the scenery's line ended, to the last digit, so the progress never falls
      const from = SCATTER_SHARE + (1 - SCATTER_SHARE - RIDER_SHARE - DOG_SHARE);
      await dressRider(inSlices, (done) => onProgress(Math.min(from + RIDER_SHARE * done, 1 - DOG_SHARE)));
      await dressDog(block, inSlices, (done) => onProgress(Math.min(1 - DOG_SHARE + DOG_SHARE * done, 1)));
    } catch (error) {
      scrap();
      throw error;
    } finally {
      pacer.close();
      timings.slice = pacer.slice;
      timings.stretched = pacer.stretched;
      timings.slices = pacer.slices;
      timings.late = pacer.late;
      timings.work = pacer.work;
      timings.prepare = performance.now() - started;
    }
    entryWork = timings.work;
    onProgress(1);
  }

  // The rider: skeleton, solver and motion, the figure for the tier, and where the sun casts, the outline for its shadow. A rider that
  // cannot be made is told of once and the trail is ridden without one.
  async function dressRider(inSlices, report) {
    try {
      const skeleton = createSkeleton();
      // the desktop frame at its worst (the chase after the rock garden) has room for the phone's figure, not for the desktop's
      const look = built.tier === 'desktop' ? 'phone' : built.tier;
      const made = await inSlices('rider', figureSteps({ skeleton, tier: look, shadow: false }), (done) => report((1 - OUTLINE_SHARE) * done));
      // the low tier has no shadow map and its ladder only steps down
      const outline = built.tier === 'low' ? null : await inSlices('rider', buildShapeSteps({ skeleton, tier: 'shadow' }), (done) => report(1 - OUTLINE_SHARE + OUTLINE_SHARE * done));
      solver = createSolver(skeleton);
      riderPose = solver.createPose();
      motion = createMotion({ skeleton, course });
      riderShadow = outline ? createRiderShadow({ outline, skeleton: made.skeleton }) : null;
      for (let k = 0; k < BODY.length; k++) bodyBone[k] = skeleton.index[BODY[k][0]];
      const eye = pointsFor(skeleton.dims).eye.p;
      eyeAt[0] = eye[0];
      eyeAt[1] = eye[1];
      eyeAt[2] = eye[2];
      figure = made;
    } catch (error) {
      console.error(error);
      figure = motion = solver = riderPose = riderShadow = null;
    }
  }

  // Fiona, after the rider and in the same slices. A dog that cannot be made is told of once and the trail is ridden without her.
  async function dressDog(block, inSlices, report) {
    try {
      const follow = await block('fiona', () => dogFollow({ course, scatter: built.scatter }));
      const head = await loadHead();
      dog = await inSlices('fiona', dogSteps({ course, tier: built.tier, head, view: dogView, follow }), report);
    } catch (error) {
      console.error(error);
      dog = null;
    }
  }

  // A preparation that failed leaves nothing half built behind: the next try on this scene starts from the tables again.
  function scrap() {
    for (const thing of [debug, scenery, proxy, figure, riderShadow, dog]) {
      try {
        if (thing) thing.dispose();
      } catch (error) {
        console.error(error);
      }
    }
    course = terrain = rider = session = pose = scenery = cameras = ladder = stats = debug = proxy = built = null;
    figure = motion = solver = riderPose = riderShadow = dog = null;
  }

  // The scenery with what hangs on it, the cameras and the overlay: at the first entry, and again after an exit that gave it up.
  function dress() {
    scenery = createScenery({ renderer: stage.renderer, scene: stage.scene, camera: stage.camera, course, scatter: built.scatter, tier: built.tier, layers: built.layers, plain: built.plain });
    cameras = createCameras({ camera: stage.camera, rig, course, scenery, sim, parts: () => ctx.parts, rider: riderView, dog: dogView });
    debug = createDebug({ trail: { course, session, rider, cameras, stats }, scenery, stage, bike, app });
  }

  // A step of the ladder, and its state on entry: the layers take the settings, the canvas its pixel ratio, the sun its shadow map.
  function settle(state) {
    scenery.apply(state);
    cameras.apply(state);
    const { renderer, sun } = stage;
    const ratio = fixedRatio || state.pixelRatio;
    if (renderer && Math.abs(renderer.getPixelRatio() - ratio) > 0.001) {
      renderer.setPixelRatio(ratio);
      if (ctx.fit) ctx.fit();
    }
    if (renderer && app.stats) app.stats.pixelRatio = ratio;
    const casts = state.shadow > 0 && state.casters !== 'none';
    // where the sun casts no shadow of her, the shade under her is all that plants her
    if (dog) dog.cast = casts;
    if (sun.castShadow !== casts) {
      sun.castShadow = casts;
      relight();
    }
    if (state.shadow > 0 && sun.shadow.mapSize.x !== state.shadow) {
      sun.shadow.mapSize.set(state.shadow, state.shadow);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    // the scenery moves the light in whole texels of this map
    if (state.shadow > 0) scenery.look.shadow.mapSize = state.shadow;
    // the reduced casters are the proxy: flags alone left 75 calls and 289,000 triangles in the shadow pass
    proxied = casts && state.casters === 'reduced' && proxy.calls > 0;
    for (const [mesh, was] of flags) mesh.castShadow = was && !proxied;
  }

  // Has the renderer read the lights again. Its shadow pass works from the lights of the frame before, and a light that has started
  // or stopped casting since then would give the depth materials a second set of programs, which nothing ever releases.
  function relight() {
    const { renderer, scene, camera } = stage;
    if (renderer) renderer.compile(nothing, camera, scene);
  }

  // Every material under the bike, also the tinted copies the parts module has swapped in. attach: hook the ones not seen before.
  function hookBike(attach) {
    if (attach) {
      tyreMaterials.clear();
      bike.root.traverse((o) => {
        if (o.userData.part !== 'tires') return;
        o.traverse((m) => {
          if (m.material) for (const material of Array.isArray(m.material) ? m.material : [m.material]) tyreMaterials.add(material);
        });
      });
    }
    bike.root.traverse((o) => {
      if (!o.material) return;
      for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
        if (hooked.has(material)) continue;
        hooked.add(material);
        if (!attach) continue;
        // the studio's programs of this material go now, not at exit: the trail compiles its own, and exit() disposes it again either way
        if (!scenery.plain) material.dispose();
        scenery.attach(material, { tyre: tyreMaterials.has(material) });
      }
    });
  }

  // The shadow pass is the first thing a frame draws: what the renderer has counted when it ends is its cost.
  function watchShadows(on) {
    const map = stage.renderer && stage.renderer.shadowMap;
    if (!map) return;
    if (!on) {
      if (shadowPass) map.render = shadowPass;
      shadowPass = null;
      return;
    }
    if (shadowPass) return;
    const pass = map.render;
    const counted = stage.renderer.info.render;
    shadowPass = pass;
    map.render = function (lights, scene, camera) {
      // the proxy is in the scene for this pass only, so the picture never draws it
      if (proxied) proxy.show(true);
      // the rider's outline follows the bones the renderer has just posed for this frame
      if (riderShadow && riderView.shown) {
        riderShadow.update();
        riderShadow.show(true);
      }
      if (dog && dog.shadow && dogView.shown) {
        dog.shadow.update();
        dog.shadow.show(true);
      }
      pass.call(this, lights, scene, camera);
      proxy.show(false);
      if (riderShadow) riderShadow.show(false);
      if (dog && dog.shadow) dog.shadow.show(false);
      // switched off while the debug overlay counts the layers one by one
      if (!this.autoUpdate) return;
      stats.shadowCalls = counted.calls;
      stats.shadowTriangles = counted.triangles;
    };
  }

  // Compiles what the first frame draws while the scene manager still holds the frames back.
  async function compile() {
    const { renderer, scene, camera } = stage;
    if (!renderer) return;
    const t0 = performance.now();
    // the camera and the layers stand where the first frame finds them
    cameras.update(0, now, session);
    scenery.update(0, now, camera);
    try {
      // the renderer compiles hidden objects too: the studio's own ground is left out, and the shadow proxy, which only the depth material draws;
      // a hidden rider is compiled all the same, so showing it later needs no program; so is Fiona with the shade under her
      const roots = scene.children.filter((o) => o !== proxy.group && (o.visible || (figure && o === figure.group) || (dog && (o === dog.group || o === dog.shade))));
      const all = async () => {
        // off the main thread where the browser can; elsewhere the programs are made here and the first frame waits for the driver
        if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.race([Promise.all(roots.map((o) => renderer.compileAsync(o, camera, scene))), new Promise((resolve) => setTimeout(resolve, COMPILE_LIMIT))]);
        else for (const o of roots) renderer.compile(o, camera, scene);
      };
      await all();
      // a ladder that may still step takes the sun's shadow away on its last rung, and every lit material then needs other programs: they are made now too
      if (!ladder.locked && stage.sun.castShadow) {
        stage.sun.castShadow = false;
        relight();
        try {
          await all();
        } finally {
          stage.sun.castShadow = true;
          relight();
        }
      }
    } catch {
      // not fatal: the first frame compiles whatever is missing
    }
    timings.compile = performance.now() - t0;
  }

  // From the top again, announced the way the app announces a reset.
  function replay() {
    spawn({ at: 0 });
    froze = false;
    if (ctx.interaction) ctx.interaction.forget();
    if (ctx.emit) ctx.emit('reset', { mode: sim.mode, x: 0 });
    app.set('paused', false);
  }

  // The sky colour, fog, environment, lights, shadow box, tone mapping and camera planes of the scenery; the scene manager puts the studio's back.
  function install(look) {
    const { renderer, scene, camera, sun, hemi, fill } = stage;
    scene.background = look.background;
    if (look.fog) scene.fog = look.fog;
    if (look.environment) scene.environment = look.environment;
    if (look.environmentIntensity !== undefined) scene.environmentIntensity = look.environmentIntensity;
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
    // a still asked for past the finish line with Fiona shown waits while she comes up to the stopped bike and sits
    let rest = dog && dogShown ? FREEZE_REST : 0;
    for (let t = 0; t < FREEZE_LIMIT && now.sRef < at && (session.phase !== 'finished' || (rest -= FREEZE_STEP) > 0); t += FREEZE_STEP) {
      beforeStep(FREEZE_STEP);
      sim.settle(FREEZE_STEP);
      now = pose.update(FREEZE_STEP, false);
      if (figure && riderShown) {
        if (!frozenPoses) {
          frozenPoses = Object.create(sim.poses);
          for (const name of TURNED) frozenPoses[name] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
        }
        pose.turned(sim.poses, frozenPoses);
        ride(FREEZE_STEP, frozenPoses);
      }
      if (dog && dogShown) run(FREEZE_STEP);
      // the camera and the scenery ride along: the still has the clock, the light and the trees of a ride to this place
      cameras.update(FREEZE_STEP, now, session);
      scenery.update(FREEZE_STEP, now, stage.camera);
    }
    app.set('paused', true);
    riderClock = sim.time;
    froze = true;
    still = STILL_FRAMES;
  }

  // options: { at, freeze, cam, cruise, auto, assist, tier, ui, debug }; the scene manager has switched the terrain already
  async function enter(options = {}) {
    const started = performance.now();
    sim.controls.riderMass = RIDER_MASS;
    if (options.cruise !== undefined) rider.cruise = options.cruise;
    if (options.auto !== undefined) rider.auto = options.auto;
    if (options.assist !== undefined) rider.assist = options.assist;
    if (!scenery) await redress();
    else if (scenery.shelved) await paced(scenery.restore());
    if (!cameras.set(options.cam || 'director')) cameras.set('director');
    bike.root.matrixAutoUpdate = false;
    stage.scene.add(scenery.group);
    stage.scene.add(proxy.group);
    stage.scene.add(debug.group);
    debug.show(!!options.debug, typeof document === 'undefined' ? null : document.getElementById('overlay'));
    install(scenery.look);
    bike.root.traverse((o) => {
      if (o.isMesh) flags.set(o, o.castShadow);
    });
    hookBike(true);
    if (figure) {
      stage.scene.add(figure.group);
      if (riderShadow) stage.scene.add(riderShadow.group);
      for (const material of figure.materials) scenery.attach(material);
      if (options.rider !== undefined) riderShown = options.rider !== false;
      figure.group.visible = riderShown;
      riderClock = sim.time;
    }
    if (dog) {
      stage.scene.add(dog.group);
      stage.scene.add(dog.shade);
      if (dog.shadow) stage.scene.add(dog.shadow.group);
      for (const material of dog.materials) scenery.attach(material);
      if (app.fiona) dogShown = app.fiona.shown; // studio: one switch for both scenes (src/app/fiona.js), as it was left in the studio
      if (options.fiona !== undefined) dogShown = options.fiona !== false;
      if (app.fiona) app.fiona.shown = dogShown; // studio: and what the address says here is the studio's too
      dog.show(dogShown);
      riderClock = sim.time;
    }
    sunCast = stage.sun.castShadow;
    if (!ownImpulse) {
      ownImpulse = sim.applyImpulse;
      sim.applyImpulse = blow;
    }
    lit[0] = ctx.parts ? ctx.parts.selected : null;
    lit[1] = ctx.parts ? ctx.parts.hovered : null;
    settle(ladder.state);
    ladder.rest();
    watchShadows(true);
    froze = false;
    still = 0;
    rig.limits(FREE);
    app.set('tool', 'orbit');
    app.set('showRider', false);
    app.set('paused', false);
    // the studio's slow motion would play the ride slowed with the Slow chip off; scenes.js puts it back on exit
    app.set('timeScale', 1);
    if (options.ui === false && typeof document !== 'undefined') {
      // no chrome, for captures; the whole picture is the view then
      chrome = document.getElementById('ui');
      if (chrome) chrome.style.visibility = 'hidden';
      rig.setInsets({ top: 0, right: 0, bottom: 0, left: 0 });
    }
    app.trail = {
      course, session, rider, cameras, stats, scenery, timings,
      // the cameras the chip steps through, and the one that has the picture
      cameraNames: CAMERA_NAMES,
      get camera() { return cameras.name; },
      setCamera: (name) => cameras.set(name),
      get cruise() { return rider.cruise; },
      // one of 5, 7 and 9 m/s; gives back the speed now in force
      setCruise(v) {
        rider.cruise = v;
        return rider.cruise;
      },
      get auto() { return rider.auto; },
      setAuto(on) {
        rider.auto = !!on;
        return rider.auto;
      },
      get assist() { return rider.assist; },
      setAssist(on) {
        rider.assist = !!on;
        return rider.assist;
      },
      // the rider drawn on the bike; hidden, the ride is drawn as before it had one
      get riderShown() { return !!figure && riderShown; },
      showRider,
      riderView,
      // Fiona, who runs behind the bike; hidden, the ride is drawn and framed as before it had her
      get fionaShown() { return !!dog && dogShown; },
      showFiona,
      fionaView: dogView,
      // for tools and tests: dog.js, with her follower's state and what she draws
      get fiona() { return dog; },
      replay,
      // for tools: the bike put at `at` metres as the address parameter does it, optionally under another camera
      freeze(at, cam) {
        if (cam) cameras.set(cam);
        freeze(+at || 0);
      },
      // true once the still of a freeze is on the canvas with nothing left to build
      get frozen() { return froze && still === 0; },
      // for tools: what each layer costs, drawn alone; see debug.js
      measure: () => debug.measure(),
    };
    if (options.freeze !== undefined) freeze(options.freeze);
    else spawn({ at: +options.at || 0 });
    await compile();
    // DESIGN 10.5: a slow entry starts the ride a tier down, judged by the scene's own work; a software renderer is slow at drawing the page, not at this
    timings.own = entryWork + timings.compile;
    entryWork = 0;
    if (timings.own > SLOW_ENTRY && ladder.drop()) stats.tier = ladder.tier;
    timings.enter = performance.now() - started;
  }

  // Runs a building generator to its end in slices, behind the scene manager's hold on the frames.
  async function paced(steps) {
    const pacer = createPacer();
    try {
      for (;;) {
        await pacer.turn();
        if (steps.next().done) break;
      }
    } finally {
      pacer.close();
      entryWork += pacer.work;
    }
  }

  // The scenery again after the low tier gave it up on exit: built like the first time.
  async function redress() {
    dress();
    await paced(scenery.prepare());
  }

  // The scene is ready and off the screen: the renderer gets its memory back. Everywhere but on the low tier the scenery stays in the page's
  // memory and is sent again at the next entry; the weakest devices give all of it up and make it again from the tables.
  function shelve() {
    if (!scenery) return;
    if (built.tier === 'low' && !scenery.plain) {
      debug.dispose();
      scenery.dispose();
      scenery = null;
      cameras = null;
      debug = null;
      return;
    }
    if (!stage.renderer) return;
    debug.dispose();
    proxy.release();
    scenery.release();
  }

  // The WebGL context went with the scenery on screen: its objects are let go now, while a delete is a silent no-op, not in the new context.
  function lost() {
    if (!scenery || scenery.shelved || scenery.plain || !stage.renderer) return;
    scenery.release();
    // the rider's buffers and bone texture too: let go at exit they would be deleted in the new context, which warns
    if (figure) figure.release();
    if (riderShadow) riderShadow.release();
    if (dog) dog.release();
    lostOn = true;
  }

  // The WebGL context came back: what lives on the GPU only, the environment map of the look, is made again as at the next entry.
  function restored() {
    if (!scenery || scenery.plain || !stage.renderer) return;
    if (!scenery.shelved) scenery.release();
    else if (!lostOn) return;
    lostOn = false;
    for (const step of scenery.restore()) void step;
    if (scenery.look.environment) stage.scene.environment = scenery.look.environment;
  }

  // Undoes what the scene manager does not save: the scene's own objects, hooks and marks.
  function exit() {
    stage.scene.remove(scenery.group);
    stage.scene.remove(proxy.group);
    stage.scene.remove(debug.group);
    debug.show(false);
    watchShadows(false);
    // the copies swapped in since the last frame
    hookBike(false);
    for (const material of hooked) {
      scenery.detach(material);
      // the programs compiled under the trail's look go, also from a material that is not in the scene now
      if (!scenery.plain) material.dispose();
    }
    hooked.clear();
    if (figure) {
      for (const material of figure.materials) scenery.detach(material);
      // out of the scene with its buffers, programs and bone texture; the same objects are sent again at the next entry
      figure.dispose();
      if (riderShadow) {
        stage.scene.remove(riderShadow.group);
        riderShadow.release();
      }
      riderView.shown = false;
    }
    if (dog) {
      for (const material of dog.materials) scenery.detach(material);
      // out of the scene like the rider; hidden for the cameras until the next entry shows her
      dog.leave();
    }
    for (const [mesh, was] of flags) mesh.castShadow = was;
    flags.clear();
    // the scene manager puts the sun back as well; the renderer has to see it before the studio's first shadow pass
    if (stage.sun.castShadow !== sunCast) {
      stage.sun.castShadow = sunCast;
      relight();
    }
    froze = false;
    space.reset();
    if (ownImpulse) {
      sim.applyImpulse = ownImpulse;
      ownImpulse = null;
    }
    intent.brake = false;
    intent.pedal = false;
    intent.held = false;
    if (chrome) chrome.style.visibility = '';
    chrome = null;
    proxied = false;
    delete app.trail;
    lostOn = false;
    shelve();
  }

  function spawn(options) {
    outside = true;
    try {
      session.spawn(options);
    } finally {
      outside = false;
    }
  }

  // A hand may stop the bike and pull it back a little, not drag it up the trail or over the line: it lets go, and the session's rules ride on from there.
  function letGo(dt) {
    const hand = ctx.interaction;
    if (!intent.held) {
      reached = NaN;
      hauled = 0;
      return;
    }
    const s = 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    if (!(s <= reached)) reached = s;
    // a drag is the owner's doing while it lasts; a force left behind has nobody watching it
    hauled = !hand.dragging && sim.telemetry.speed < -HAUL_SPEED ? hauled + dt : 0;
    // the last metres are the rider's, to stop at the line: a force left behind lets go where they begin, a drag at the line
    const over = sim.telemetry.speed > HAUL_SPEED && s >= course.finish - (hand.dragging ? 0 : HAUL_END);
    if (hauled < HAUL_TIME && s > reached - HAUL_REACH && !over) return;
    // told before the forces go, so a listener can still read them
    if (ctx.emit) ctx.emit('letgo', { reason: over ? 'finish' : hauled >= HAUL_TIME ? 'back' : 'reach', pins: hand.pinCount || 0, drag: !!hand.dragging });
    hand.cancel();
    hand.clearPins();
    intent.held = false;
    reached = NaN;
    hauled = 0;
  }

  function beforeStep(dt) {
    intent.held = !!(ctx.interaction && ctx.interaction.holding);
    letGo(dt);
    session.beforeStep(dt, intent);
  }

  function place(state, dtReal) {
    now = pose.update(dtReal, intent.held || !!settings.paused);
    space.set(now.matrix, now);
    if (shownFrom !== state) {
      // inherits everything from the app's state; the three turned bodies, the saddle, the pedals and the levers are its own
      shownFrom = state;
      shown = Object.create(state);
      shown.poses = Object.create(state.poses);
      for (const name of TURNED) shown.poses[name] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
      if (state.act) shown.act = Object.create(state.act);
    }
    pose.turned(state.poses, shown.poses);
    // the motion reads the physics' saddle and pedals: last frame's drawn ones would lower the saddle again every frame
    const poses = shown.poses;
    poses.saddle = state.poses.saddle;
    poses.pedalL = state.poses.pedalL;
    poses.pedalR = state.poses.pedalR;
    // the rider's clock is the sim's: still while paused, slowed with the time scale
    const dt = sim.time > riderClock ? sim.time - riderClock : 0;
    riderClock = sim.time;
    const on = !!figure && riderShown;
    let matrix = now.matrix;
    if (on) {
      ride(dt, shown.poses);
      if (motion.state.tilt !== 0) matrix = motion.tilt(now.matrix, tilted);
      figure.setPose(riderPose, matrix);
      seen(matrix);
    }
    riderView.shown = on;
    if (dog && dogShown) run(dt);
    drawnMatrix = matrix;
    // the drawn saddle on the drawn dropper and the pedals turned under the soles; the sim's own while no rider is drawn
    if (on) {
      poses.saddle = riderDrawn.saddle;
      poses.pedalL = riderDrawn.pedalL;
      poses.pedalR = riderDrawn.pedalR;
    }
    if (state.act) {
      const lever = state.act.dropperLever;
      shown.act.dropperLever = on && motion.targets.thumb > lever ? motion.targets.thumb : lever;
    }
    bike.root.matrix.fromArray(matrix);
    bike.root.matrixWorldNeedsUpdate = true;
    const tyre = sim.telemetry.tyre;
    press(0, tyre.rear, shown.poses.rearWheel.p, WHEEL.rear.tyreRadius);
    press(1, tyre.front, shown.poses.frontWheel.p, WHEEL.front.tyreRadius);
    return shown;
  }

  // The drawn tyre of wheel i goes flat on the ground where the physics presses it in, by as much as the physics has it sink.
  function press(i, tyre, hub, radius) {
    const { trailTyreHub, trailTyreAt, trailTyreUp } = scenery.tyres;
    const reach = trailTyreHub.value[i];
    const m = drawnMatrix;
    if (!tyre.active || !tyreGround(course, m, tyre.point, contact)) {
      reach.w = 0;
      return;
    }
    reach.set(
      m[0] * hub[0] + m[4] * hub[1] + m[8] * hub[2] + m[12],
      m[1] * hub[0] + m[5] * hub[1] + m[9] * hub[2] + m[13],
      m[2] * hub[0] + m[6] * hub[1] + m[10] * hub[2] + m[14],
      radius + TYRE_REACH);
    trailTyreAt.value[i].set(contact[0], contact[1], contact[2]);
    trailTyreUp.value[i].set(contact[3], contact[4], contact[5]);
  }

  // One frame of the rider: the motion's targets from the drawn bike, the pose solved for them, the drawn saddle and pedals.
  function ride(dt, poses) {
    const input = riderInput;
    input.poses = poses;
    input.q = sim.q;
    input.telemetry = sim.telemetry;
    input.controls = sim.controls;
    input.pose = now;
    input.rider = rider.state;
    input.phase = session.phase;
    motion.update(dt, input);
    solver.solve(motion.targets, riderPose);
    motion.drawn(poses, sim.q, riderDrawn);
  }

  // One frame of Fiona: she follows the bike as it is drawn, keeps clear of where the camera stood last frame and runs in the slot of its shot.
  function run(dt) {
    const tyre = sim.telemetry.tyre;
    dogBike.s = now.sRef;
    dogBike.speed = now.speed;
    dogBike.phase = session.phase;
    dogBike.lean = now.lean;
    dogBike.air = !tyre.front.active && !tyre.rear.active;
    const camera = stage.camera.position;
    if (dogFresh > 0) {
      dogFresh--;
      dog.restart(dogBike, camera);
    }
    dog.frame(cameras.slot);
    // her coat sways by the clock the foliage sways by; the plain look has none and she keeps her own
    const air = scenery.env.atmosphere;
    dog.update(dt, dogBike, camera, air ? air.uniforms.uTime.value : undefined);
  }

  // The point of bone k's sphere (BODY) or of the eye (k = -1) in the world, into out at o: through the solved pose and the drawn matrix,
  // or the crash frame while the rider is off the bike.
  function worldPoint(m, k, out, o) {
    const b = k < 0 ? bodyBone[3] : bodyBone[k];
    const at = k < 0 ? eyeAt : bodyAt;
    const i = k < 0 ? 0 : k * 3;
    const ox = at[i], oy = at[i + 1], oz = at[i + 2];
    const wp = riderPose.wp, wq = riderPose.wq;
    const qx = wq[b * 4], qy = wq[b * 4 + 1], qz = wq[b * 4 + 2], qw = wq[b * 4 + 3];
    const tx = 2 * (qy * oz - qz * oy), ty = 2 * (qz * ox - qx * oz), tz = 2 * (qx * oy - qy * ox);
    const x = wp[b * 3] + ox + qw * tx + (qy * tz - qz * ty);
    const y = wp[b * 3 + 1] + oy + qw * ty + (qz * tx - qx * tz);
    const z = wp[b * 3 + 2] + oz + qw * tz + (qx * ty - qy * tx);
    out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }

  // Where the rider is in the world this frame, for the cameras (riderView).
  function seen(matrix) {
    const m = riderPose.rooted ? riderPose.root : matrix;
    const view = riderView;
    const sp = view.spheres;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < BODY.length; k++) {
      worldPoint(m, k, sp, k * 4);
      const r = sp[k * 4 + 3];
      x0 = Math.min(x0, sp[k * 4] - r);
      x1 = Math.max(x1, sp[k * 4] + r);
      y0 = Math.min(y0, sp[k * 4 + 1] - r);
      y1 = Math.max(y1, sp[k * 4 + 1] + r);
      z0 = Math.min(z0, sp[k * 4 + 2] - r);
      z1 = Math.max(z1, sp[k * 4 + 2] + r);
    }
    view.centre[0] = 0.5 * (x0 + x1);
    view.centre[1] = 0.5 * (y0 + y1);
    view.centre[2] = 0.5 * (z0 + z1);
    view.radius = 0.5 * Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0));
    worldPoint(m, -1, view.eye, 0);
    // the head's own axes: +X where the face looks, +Y up through the crown
    const h = bodyBone[3] * 4;
    const wq = riderPose.wq;
    const qx = wq[h], qy = wq[h + 1], qz = wq[h + 2], qw = wq[h + 3];
    const fx = 1 - 2 * (qy * qy + qz * qz), fy = 2 * (qx * qy + qz * qw), fz = 2 * (qx * qz - qy * qw);
    const ux = 2 * (qx * qy - qz * qw), uy = 1 - 2 * (qx * qx + qz * qz), uz = 2 * (qy * qz + qx * qw);
    view.forward[0] = m[0] * fx + m[4] * fy + m[8] * fz;
    view.forward[1] = m[1] * fx + m[5] * fy + m[9] * fz;
    view.forward[2] = m[2] * fx + m[6] * fy + m[10] * fz;
    view.up[0] = m[0] * ux + m[4] * uy + m[8] * uz;
    view.up[1] = m[1] * ux + m[5] * uy + m[9] * uz;
    view.up[2] = m[2] * ux + m[6] * uy + m[10] * uz;
  }

  // Shows or hides the rider; shown again it starts from the bike as it stands. Returns what is shown.
  function showRider(on) {
    const want = !!on;
    if (figure && want && !riderShown) motion.reset();
    riderShown = want;
    if (figure) figure.group.visible = want;
    return !!figure && riderShown;
  }

  // Shows or hides Fiona; shown again she starts by the bike as it stands. Returns what is shown.
  function showFiona(on) {
    const want = !!on;
    if (dog && want && !dogShown) dogFresh = DOG_PLACED;
    dogShown = want;
    if (app.fiona) app.fiona.shown = want; // studio: the trail's switch is the studio's on the way back
    if (dog) dog.show(want);
    return !!dog && dogShown;
  }

  // An impulse from the owner's tools. The physics keeps the bike upright, so a blow across the trail that would put it down is the
  // session's to call a crash, and the pose draws the fall; the part along the trail and up is the physics' alone.
  function blow(body, point, impulse, options) {
    ownImpulse(body, point, impulse, options);
    const dv = impulse[2] / (BIKE_MASS + sim.controls.riderMass);
    if (session.knock(dv)) {
      pose.fall(dv);
      riderInput.side = dv > 0 ? 1 : -1;
    }
  }

  // The cameras run the rig: under a shot it takes on the shot's view after each frame, so a command to it (a drag, a pinch, a view)
  // starts from the picture on screen and hands the camera to the owner, and a director left alone takes it back.
  function camera(dtReal, anchor) {
    const line = course.gradeLine(now.sRef);
    frame.heading = now.heading;
    // the follow point sinks with the trail; told so, the rig does not lag behind it
    frame.vy = dtReal > 0 && rail === rail ? clamp((line - rail) / dtReal, -30, 30) : 0;
    // a paused ride stands: the rig keeps its lag behind the bike, so the picture holds and a view asked for starts from it
    frame.still = !!settings.paused;
    rail = line;
    return cameras.update(dtReal, now, session, anchor, frame);
  }

  function present(dtReal, dtScene) {
    const { sun, renderer } = stage;
    const parts = ctx.parts;
    if (parts && (parts.selected !== lit[0] || parts.hovered !== lit[1])) {
      // the highlight moved: the parts module has swapped tinted copies of the materials in or out
      lit[0] = parts.selected;
      lit[1] = parts.hovered;
      hookBike(true);
    }
    const t0 = performance.now();
    scenery.update(dtScene, now, stage.camera);
    const ms = performance.now() - t0;
    if (proxied) proxy.update();
    // the app has put the sun's target on the bike; the light comes from the trail's sun
    scenery.aim(sun, centre.copy(sun.target.position));
    stats.sceneMs += (ms - stats.sceneMs) * 0.1;
    // the worst of the last seconds: a window of trees or ground filled again shows here
    stats.refillMs = Math.max(ms, stats.refillMs * 0.99);
    stats.rung = ladder.rung;
    stats.planRung = ladder.planRung;
    stats.tooSlow = ladder.tooSlow;
    stats.stepMs = app.stats ? app.stats.stepMs : 0;
    if (frames++ % COUNT_EVERY === 0) {
      const counts = scenery.counts();
      stats.treesDrawn = counts.trees;
      stats.layers = counts.layers;
    }
    if (still > 0 && settings.paused && !scenery.busy) still--;
    if (renderer) {
      // the exposure follows the place
      renderer.toneMappingExposure = scenery.look.exposure;
      // the counts of the frame before this one
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      stats.programs = renderer.info.programs ? renderer.info.programs.length : 0;
      stats.geometries = renderer.info.memory.geometries;
      stats.textures = renderer.info.memory.textures;
    }
    debug.update(now);
  }

  function sink({ pedal, brake }) {
    intent.pedal = !!pedal;
    intent.brake = !!brake;
  }

  return {
    name: 'trail',
    modes: ['upright'],
    get terrain() { return terrain; },
    prepare, enter, exit, shelve, lost, restored, spawn, beforeStep,
    pose: place,
    camera, present,
    groundHeight: (x, z) => scenery.groundHeight(x, z) + FLOOR,
    groundRef: () => course.gradeLine(now.sRef),
    // the ladder of tiers.js; the studio's is not sampled on the trail, so its level is as it was on return
    get quality() { return ladder; },
    // the keyboard reports ride keys here while the automatic rider is on
    get sink() { return rider && rider.auto ? sink : null; },
  };
}

// Owner: studio dog. Fiona in the studio: the trail's dog, built here in steps on a level course of her own and drawn on the spot beside the bike,
// on a mat that goes back under her, under the studio's lights, with her outline in the studio's shadow pass. Fetched when she is first shown: the studio alone asks for no file of hers.

import { Vector3 } from 'three';
import { dogSteps, createDogView } from '../trail/dog.js';
import { loadHead } from '../trail/dog/strand-head.js';
import { buildShapeSteps } from '../trail/dog/shape.js';
import { SIZE } from '../trail/dog/size.js';
import { createRiderShadow } from '../trail/bike-shadow.js';
import { SEED } from '../trail/course-data.js';
import { deviceTier } from '../trail/tiers.js';
import { createPace } from './studio-pace.js';
import { createStudioMat, THICK } from './studio-mat.js';

const SPOT = [0.65, 0.78]; // m on the studio's floor, x and z: on the drive side ahead of the cranks, clear of the drivetrain in the opening view and in the side view
const SLICE_MS = 8; // ms of building before the page gets a turn
const SLOW_PAGE = 50; // ms: a page that takes longer than this for its turn is not animating anyway
const STRETCH_MS = 200; // ms a slice may then take, at most
const BUILD = 0.9; // of her progress line: the building; her coat's image and her shaders have the rest
const COAT_WAIT = 8000; // ms her baked coat is waited for before she shows in the painted one
const COMPILE_WAIT = 20000; // ms her shaders get before the first frame of her compiles what is left
const FOLLOW_S = 0.4; // s, how slowly the point the orbit centres on goes after her face
// the most strands of her head and body, where the tier's own numbers leave room for a forest: here a phone is held close to her face
const ROOMS = { phone: [250000, 126500], low: [120000, 35300] };
// so many frames slower than this on average (s) take that share of her strands off, never under so many; where that gains less than the last
// share of the time, they come back
const THIN = { frames: 24, slow: 1 / 45, keep: 0.6, least: 60000, gain: 0.08 };
const STILL_AIR = new Float64Array(3); // the studio has no breeze: her coat moves with her alone

const AHEAD = 0.1; // m she sits and walks ahead of where she runs: she starts at an easy trot and falls back to it, and does not dash after it
const SPOT_ON = 0.6; // m from there within which she sits down where she has come to a stop: with nothing beside her to say where her place is, a step back to it would be a slide

// Settles her follower into the studio. With no bike to go round she keeps to her side and runs straight on: every turn is a swing round on the spot. And
// she sits and walks near where she runs, not up at the bike's wheel: on the way from the one place to the other she would brake and step aside on the spot.
// Nobody sees her fall behind here, so she makes up for it at her ease. size: as for the driver.
export function settle(follow, size = 1) {
  const { tune } = follow;
  follow.setSlot({ wander: false });
  tune.vary.side = [0.05, 8, tune.vary.side[2]];
  tune.vary.woods = 0.03;
  tune.sit.back = tune.gap - AHEAD * size;
  tune.sit.side = tune.side;
  tune.sit.spot = [SPOT_ON * size, tune.sit.spot[1]];
  tune.sit.leave = [0.2, 1.5 * SPOT_ON * size];
  tune.back = [tune.back[0], 0];
  tune.hold = 1 / Math.sqrt(size);
  tune.accel = 4.5;
}

// Runs a building generator to its end in slices with a turn of the page between two. job.cancelled ends it early: the generator
// hands back what it had made, and null comes back. report: its progress, 0 to 1.
async function inSlices(steps, job, report) {
  const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
  let wake = null;
  if (channel) channel.port1.onmessage = () => wake && wake();
  let t0 = performance.now();
  let room = SLICE_MS;
  try {
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
      report(+step.value || 0);
      const used = performance.now() - t0;
      if (used < room) continue;
      await new Promise((resolve) => {
        wake = resolve;
        if (channel) channel.port2.postMessage(0);
        else setTimeout(resolve, 0);
      });
      if (job.cancelled) {
        steps.return();
        return null;
      }
      const away = performance.now() - t0 - used;
      t0 += used + away;
      // where the page's own frame takes many slices, the building gets a third of the time
      room = away > SLOW_PAGE ? Math.min(away / 2, STRETCH_MS) : SLICE_MS;
    }
  } finally {
    if (channel) channel.port1.close();
  }
}

// A device that does not keep up draws fewer of her strands, before the quality ladder takes pixels off the whole picture. Fed the time of every
// frame she is in (ms). locked: a tier given by hand stays as it is.
export function createThinning({ state, pool }, locked = false) {
  let then = 0;
  let sum = 0;
  let n = 0;
  let before = 0; // s a frame took before the last step, 0 while none is on trial
  let was = 0;
  let done = locked;
  return (now) => {
    const took = (now - then) / 1000;
    then = now;
    // the first frame, a hidden page, a shader still compiling
    if (done || !(took > 0) || took > 0.2) return;
    sum += took;
    if (++n < THIN.frames) return;
    const mean = sum / n;
    sum = n = 0;
    if (before > 0 && mean > before * (1 - THIN.gain)) {
      state.cap = was;
      done = true;
      return;
    }
    before = 0;
    if (mean < THIN.slow) return;
    const drawn = state.share.head * pool.head.count + state.share.coat * pool.coat.count;
    if (drawn * THIN.keep < THIN.least) return;
    was = state.cap;
    before = mean;
    state.cap = drawn * THIN.keep;
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms, false));

// stage: the app's ({ renderer, scene, camera }); tier: a tier name from the address, or null for the device's; job: { cancelled }, set to give the
// build up; onProgress(0..1). Resolves with her, in the scene and hidden, or with null when the build was given up.
export async function createStudioDog({ stage, tier = null, job = { cancelled: false }, onProgress = () => {} }) {
  const { renderer, scene, camera } = stage;
  const kind = deviceTier(typeof navigator === 'undefined' ? null : navigator, typeof window === 'undefined' ? null : window, tier);
  const pace = createPace({ seed: SEED, at: SPOT, size: SIZE });
  settle(pace.follow, SIZE);
  const head = await loadHead();
  if (job.cancelled) return null;
  // no forest to draw: here she wears all her strands
  const dog = await inSlices(dogSteps({ course: pace.course, tier: kind, head, budget: 0, rooms: ROOMS[kind] || null, view: createDogView(), size: SIZE, follow: pace.follow }), job, (done) => onProgress(BUILD * done));
  if (!dog) return null;
  // the studio's sun casts on every tier: where the trail's dog has no outline, hers is made here
  let outline = null;
  if (!dog.shadow) {
    const shape = await inSlices(buildShapeSteps({ skeleton: dog.skeleton, tier: 'shadow' }), job, () => {});
    if (!shape) {
      dog.dispose();
      return null;
    }
    outline = createRiderShadow({ outline: dog.dress.outlined(shape), skeleton: dog.figure.skeleton, name: 'studio-dog-shadow' });
  }
  const shadow = dog.shadow || outline;
  const group = dog.group;
  const mat = createStudioMat({ at: SPOT, size: SIZE });
  const point = new Vector3(SPOT[0], dog.skeleton.dims.head[1] * SIZE, SPOT[1]);
  let pass = null; // the renderer's own shadow pass while hers is in it
  let clock = 0;
  let gone = false;
  const thin = createThinning(dog.dress.strands, tier !== null);

  // Her outline is in the scene for the shadow pass only, posed from the bones the renderer has just set for this frame.
  function watch(on) {
    const map = renderer && renderer.shadowMap;
    if (!map) return;
    if (!on) {
      if (pass) map.render = pass;
      pass = null;
      return;
    }
    if (pass) return;
    const own = map.render;
    pass = own;
    map.render = function (lights, drawn, lens) {
      const casts = group.visible && group.parent === drawn;
      if (casts) {
        shadow.update();
        shadow.show(true);
      }
      own.call(this, lights, drawn, lens);
      if (casts) shadow.show(false);
    };
  }

  // One frame. dt: s of the simulation, so the studio's pause and slow motion are hers too; lens: the camera, which she looks at while she rests.
  function update(dt, lens) {
    if (gone) return;
    if (group.visible) thin(performance.now());
    pace.update(dt, dog.gait, dog.pose, lens.position);
    // the mat takes the ground's own step, and she stands on it
    mat.update(pace.beltX, pace.beltZ, dt);
    pace.world[13] += THICK;
    dog.place(pace.world, dt);
    clock += dt > 0 ? dt : 0;
    // her hair is thrown about on the course she runs, through air that stands still: at a gallop it streams as on the trail
    dog.breeze.update(dt, dog.pose, dog.gait.world, STILL_AIR, clock);
    // the orbit's centre eases after her face, so a stride does not shake a close view
    const ease = dt > 0 ? 1 - Math.exp(-dt / FOLLOW_S) : 0;
    point.x += (pace.eye[0] - point.x) * ease;
    point.y += (pace.eye[1] - point.y) * ease;
    point.z += (pace.eye[2] - point.z) * ease;
    // a baked coat whose load failed is asked for again while she is in view, after its wait: the loader counts the tries
    if (dog.coat.state === 'none' && group.visible) dog.coat.load();
  }

  function show(on) {
    if (gone) return;
    dog.show(on);
    mat.group.visible = group.visible;
  }

  // The context went: her buffers, programs and textures are let go while a delete is silent; they are sent again when she is next drawn.
  function release() {
    dog.release();
    if (outline) outline.release();
    mat.release();
    // the shadow map of the old context goes with it
    pass = null;
  }

  function dispose() {
    if (gone) return;
    gone = true;
    watch(false);
    if (shadow.group.parent) shadow.group.parent.remove(shadow.group);
    dog.dispose();
    if (outline) outline.dispose();
    if (mat.group.parent) mat.group.parent.remove(mat.group);
    mat.release();
  }

  // out of sight until her switch shows her: the trail's dog is made in view, and her coat and her shaders are still to come
  group.visible = mat.group.visible = false;
  scene.add(group);
  scene.add(mat.group);
  scene.add(shadow.group);
  // posed once, so her shaders compile on the bones and the place she is first drawn with
  update(0, camera);
  point.set(pace.eye[0], pace.eye[1], pace.eye[2]);
  // the baked coat first, then her programs and the mat's, off the main thread where the browser can: she is not shown in the painted coat or with a hitch
  onProgress(BUILD);
  await Promise.race([dog.coat.load(), wait(COAT_WAIT)]);
  if (!job.cancelled && renderer) {
    onProgress(BUILD + 0.5 * (1 - BUILD));
    try {
      if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.race([Promise.all([renderer.compileAsync(group, camera, scene), renderer.compileAsync(mat.group, camera, scene)]), wait(COMPILE_WAIT)]);
      else for (const it of [group, mat.group]) renderer.compile(it, camera, scene);
    } catch {
      // not fatal: her first frame compiles whatever is missing
    }
  }
  if (job.cancelled) {
    dispose();
    return null;
  }
  watch(true);
  onProgress(1);

  return {
    // size: m of the studio in one metre of hers
    group, tier: kind, size: SIZE, point, show, update, release, dispose,
    // after a lost context came back: the renderer has a new shadow pass
    restored: () => watch(true),
    get shown() { return group.visible; },
    // 'rest' | 'walk' | 'trot' | 'gallop'
    setPace: (name) => pace.set(name),
    get pace() { return pace.pace; },
    // for tools and tests: the trail's dog (dog.js), her driver (studio-pace.js) and what she draws
    dog, driver: pace, mat,
    counts: { ...dog.counts, shadowTriangles: shadow.triangles, shadowCalls: 1, matTriangles: mat.triangles, matCalls: 2 },
  };
}

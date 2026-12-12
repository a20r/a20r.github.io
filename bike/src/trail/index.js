// Owner: W10. Placeholder: the trail scene wired from the placeholder modules; it rides the straight course under the chase camera.

import { createCourse } from './course.js';
import { createProfileTerrain } from './profile-terrain.js';
import { createRider } from './rider.js';
import { createSession } from './session.js';
import { createPose } from './pose.js';
import { buildScatter } from './scatter.js';
import { pickTier, createLadder } from './tiers.js';
import { createScenery } from './scenery.js';
import { createCameras } from './cameras.js';
import { createStats } from './debug.js';

const RIDER_MASS = 80; // kg, the rider nobody sees
const FLOOR = 0.25; // m the camera floor lies above the ground

// ctx: what createScenes was given
export function createTrailScene(ctx) {
  const { app, sim, studioTerrain, stage, rig, bike, space, settings } = ctx;
  const intent = { brake: false, pedal: false, held: false };
  let course = null;
  let terrain = null;
  let rider = null;
  let session = null;
  let pose = null;
  let scenery = null;
  let cameras = null;
  let ladder = null;
  let stats = null;
  let now = null; // pose of the frame being drawn
  let saved = null;

  async function prepare(onProgress = () => {}) {
    if (course) return;
    course = createCourse();
    // the trail terrain works through the io array the sim captured from the studio terrain
    terrain = createProfileTerrain({ points: course.profilePoints(), features: course.features, io: studioTerrain.io });
    rider = createRider({ sim, course });
    session = createSession({ sim, course, rider });
    pose = createPose({ sim, course });
    const tier = pickTier({});
    const scatter = buildScatter(course, { seed: course.seed });
    scenery = createScenery({ renderer: stage.renderer, scene: stage.scene, camera: stage.camera, course, scatter, tier });
    cameras = createCameras({ camera: stage.camera, rig, course, scenery });
    ladder = createLadder({ tier, apply: (state) => scenery.apply(state), locked: false });
    stats = createStats();
    for (const progress of scenery.prepare()) {
      onProgress(+progress || 0);
      // give the page a frame between slices
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    onProgress(1);
  }

  // options: { at, freeze, cam, cruise, auto, assist, tier, ui, debug }; the scene manager has switched the terrain already
  async function enter(options = {}) {
    saved = { riderMass: sim.controls.riderMass, matrixAutoUpdate: bike.root.matrixAutoUpdate };
    sim.controls.riderMass = RIDER_MASS;
    if (options.cruise !== undefined) rider.cruise = options.cruise;
    if (options.auto !== undefined) rider.auto = options.auto;
    if (options.assist !== undefined) rider.assist = options.assist;
    if (options.cam) cameras.set(options.cam);
    bike.root.matrixAutoUpdate = false;
    stage.scene.add(scenery.group);
    scenery.apply(ladder.state);
    ladder.rest();
    spawn({ at: +options.at || 0 });
    app.trail = { course, session, rider, cameras, stats };
  }

  function exit() {
    stage.scene.remove(scenery.group);
    bike.root.matrix.identity();
    bike.root.matrixAutoUpdate = saved.matrixAutoUpdate;
    bike.root.matrixWorldNeedsUpdate = true;
    space.reset();
    sim.controls.riderMass = saved.riderMass;
    intent.brake = false;
    intent.pedal = false;
    saved = null;
    delete app.trail;
  }

  function spawn(options) {
    session.spawn(options);
    pose.snap();
    now = pose.update(0, false);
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
    return state;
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
    camera: (dtReal, anchor) => cameras.update(dtReal, now, session),
    present(dtReal, dtScene) {
      scenery.update(dtScene, now, stage.camera);
      stats.rung = ladder.rung;
    },
    groundHeight: (x, z) => scenery.groundHeight(x, z) + FLOOR,
    groundRef: () => course.gradeLine(now.sRef),
    get quality() { return ladder; },
    // the keyboard reports ride keys here while the automatic rider is on
    get sink() { return rider && rider.auto ? sink : null; },
  };
}

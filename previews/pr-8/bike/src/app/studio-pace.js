// Owner: studio dog. Fiona on the spot: the trail's follower behind a bike that is not there, on a straight level course of its own, and
// where the studio draws that run, so she holds her place while the ground of the course moves under her. Pure logic: no three.js, nothing
// allocated per frame, the same inputs give the same run. The course runs along the studio's +X, as the bike stands.

import { createFollow } from '../trail/dog/follow.js';
import { FOLLOW } from '../trail/dog/gait.js';

export const PACES = ['rest', 'walk', 'trot', 'gallop'];
const SPEED = [0, 0.7, 1.8, 7]; // m/s of the bike she follows at each pace: inside the walk and the trot of her follower, and the trail's middle cruise
const GAIN = 3; // m/s^2 the bike speeds up with
const LOSS = 4; // m/s^2 it slows with
const FROM = 1000; // m, where the course begins: past every bridge of the trail, whose decks the follower knows by their stations
const LENGTH = 2000; // m of course
const START = 40; // m into the course, where the bike first stands
const END = 60; // m before the end of the course, where the run goes back to the start
const WIDTH = 1.2; // m, half the tread: she has her whole lane
const STILL = 0.3; // m/s, under which she counts as at rest and looks at the lens
const LONGEST = 0.25; // s, the longest frame taken as one, as the follower and the gait have it

// A straight level course as far as the follower and the gait read one.
function straight(seed) {
  const n = LENGTH + 1;
  const zero = new Float64Array(n);
  const X = new Float64Array(n);
  for (let i = 0; i < n; i++) X[i] = FROM + i;
  return {
    seed, sMin: FROM, sMax: FROM + LENGTH, ds: 1, n,
    tables: { psi: zero, kappa: zero, X, Z: zero, halfWidth: new Float64Array(n).fill(WIDTH) },
    features: [], steps: [], surfaceKind: () => 'floor', macro: () => 0,
  };
}

const level = () => 0;

// seed: for her strides and her whims. at: where she stands in the studio, [x, z] on its floor.
export function createPace({ seed = 1, at = [0, 0] } = {}) {
  const course = straight(seed);
  const follow = createFollow({ course, seed, tune: FOLLOW, ground: level });
  const state = follow.state;
  const bike = { s: FROM + START, speed: 0, phase: 'settling', lean: 0, air: false };
  const world = new Float64Array(16); // the figure in the studio this frame, column major
  const eye = new Float64Array(3); // the point between her eyes in the studio
  // every number that lasts between frames in one array, as the follower keeps its own: a number in a closure variable is boxed at every write
  const mem = new Float64Array(9);
  const PX = 0, PZ = 1, BELT_X = 2, BELT_Z = 3, TRAVEL = 4, LAST_X = 5, LAST_Z = 6, S = 7, V = 8; // S, V: the bike's place on the course and its speed
  mem[PX] = at[0];
  mem[PZ] = at[1];
  mem[S] = bike.s;
  world[0] = world[5] = world[10] = world[15] = 1;
  let pace = 0;
  let placed = false;

  // Back at the start of the course, as the bike moves now. Her strides start again: once at the first frame, and after about 2 km of running.
  function restart() {
    bike.s = mem[S] = FROM + START;
    bike.phase = pace === 0 && mem[V] === 0 ? 'settling' : 'riding';
    follow.place(bike);
    mem[LAST_X] = state.x;
    mem[LAST_Z] = state.z;
    placed = true;
  }

  // One frame. dt: s; gait, pose: createGait and createPose of the trail's glue, made on this course; camera: where the picture is taken from in
  // the studio ({ x, y, z }), which she looks at while she rests, or null.
  function update(dt, gait, pose, camera = null) {
    const h = dt > 0 ? (dt < LONGEST ? dt : LONGEST) : 0;
    if (!placed) restart();
    const goal = SPEED[pace];
    const v = mem[V];
    const next = v < goal ? Math.min(goal, v + GAIN * h) : Math.max(goal, v - LOSS * h);
    const step = 0.5 * (v + next) * h;
    // the bike's own numbers are written only when they change: a standing bike costs nothing
    if (next !== v) bike.speed = mem[V] = next;
    if (step !== 0) bike.s = mem[S] += step;
    bike.phase = goal === 0 && next === 0 ? 'settling' : 'riding';
    if (mem[S] > FROM + LENGTH - END) restart();
    follow.update(h, bike);
    // the lens in the course's own space: at rest she looks at it, at a run her looks are the follower's
    if (camera && pace === 0 && Math.abs(state.speed) < STILL) {
      state.look[0] = camera.x - mem[PX] + state.x;
      state.look[1] = camera.y;
      state.look[2] = camera.z - mem[PZ] + state.z;
      state.lookAt = 'camera';
    }
    gait.update(h, state, pose);
    // her place on the course is her place in the studio: what she ran this frame, the ground under her went back
    mem[BELT_X] = -(state.x - mem[LAST_X]);
    mem[BELT_Z] = -(state.z - mem[LAST_Z]);
    mem[TRAVEL] += state.x - mem[LAST_X];
    mem[LAST_X] = state.x;
    mem[LAST_Z] = state.z;
    const g = gait.world;
    for (let k = 0; k < 16; k++) world[k] = g[k];
    // the small difference first: her place in the studio keeps every digit however far she has run
    world[12] = mem[PX] + (g[12] - state.x);
    world[14] = mem[PZ] + (g[14] - state.z);
    eye[0] = mem[PX] + (gait.eye[0] - state.x);
    eye[1] = gait.eye[1];
    eye[2] = mem[PZ] + (gait.eye[2] - state.z);
    return world;
  }

  return {
    course, follow, state, bike, world, eye, update,
    // 'rest' | 'walk' | 'trot' | 'gallop'; gives back the pace now in force
    set(name) {
      const i = PACES.indexOf(name);
      if (i >= 0) pace = i;
      return PACES[pace];
    },
    get pace() { return PACES[pace]; },
    // m/s the bike she follows is to reach
    get speed() { return SPEED[pace]; },
    // where she stands on the studio's floor
    place(x, z) {
      mem[PX] = x;
      mem[PZ] = z;
    },
    get x() { return mem[PX]; },
    get z() { return mem[PZ]; },
    // how far the ground under her moved this frame in the studio (m along X and Z), and how far she has run in all
    get beltX() { return mem[BELT_X]; },
    get beltZ() { return mem[BELT_Z]; },
    get travel() { return mem[TRAVEL]; },
    // From the start of the course and of her seed, at rest.
    reset() {
      pace = 0;
      bike.speed = mem[V] = 0;
      mem[TRAVEL] = 0;
      follow.reset(null);
      placed = false;
    },
  };
}

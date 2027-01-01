// Owner: studio dog. Fiona on the spot: the trail's follower behind a bike that is not there, on a straight level course of its own, and
// where the studio draws that run, so she holds her place while the ground of the course moves under her. Pure logic: no three.js, nothing
// allocated per frame, the same inputs give the same run. The course runs along the studio's +X, as the bike stands.

import { createFollow } from '../trail/dog/follow.js';
import { followTune } from '../trail/dog/size.js';
import { lcg } from '../trail/rng.js';

export const PACES = ['rest', 'walk', 'trot', 'gallop'];
const SPEED = [0, 0.7, 1.35, 5]; // m/s of the bike she follows at each pace: a walk, the trot a dog of her size settles into by herself, and a gallop she keeps up with ease
const GAIN = 3; // m/s^2 the bike speeds up with
const LOSS = 4; // m/s^2 it slows with
const FROM = 1000; // m, where the course begins: past every bridge of the trail, whose decks the follower knows by their stations
const LENGTH = 2000; // m of course
const START = 40; // m into the course, where the bike first stands
const END = 60; // m before the end of the course, where the run goes back to the start
const WIDTH = 1.2; // m, half the tread: she has her whole lane
const STILL = 0.3; // m/s, under which she counts as at rest and looks at the lens
// At a pace a look of the follower's at the rider or his bike has nobody to go to here. often: how many of them go to the lens instead, if it is no more than round (rad)
// off the way she runs and no more than up (rad) over her; the others go to a point so far ahead of her and so high (m), where she runs
const PASSING = { often: 0.3, round: 1.05, up: 0.6, ahead: [7, 0.25] };
// At rest something beside the lens takes her eye now and then. calm: s the lens has to have stood still, and m it may move in a frame and still do; every, last: s from one
// such look to the next and s it lasts, from and to; off: rad beside the lens, far: m from her, high: m up, from and to
const BESIDE = { calm: [3, 0.002], every: [15, 40], last: [1, 3], off: [0.44, 0.87], far: [1.5, 3], high: [0, 0.6] };
const EYE = 0.36; // m of her own her eyes are over the floor, about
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

// seed: for her strides and her whims. at: where she stands in the studio, [x, z] on its floor. size: m of the studio in one metre of hers (size.js), as
// her gait has it: the paces below are those of a dog of size 1, and a larger one goes faster by the root.
export function createPace({ seed = 1, at = [0, 0], size = 1 } = {}) {
  const course = straight(seed);
  const root = Math.sqrt(size);
  const follow = createFollow({ course, seed, tune: followTune(size), ground: level });
  const state = follow.state;
  const bike = { s: FROM + START, speed: 0, phase: 'settling', lean: 0, air: false };
  const world = new Float64Array(16); // the figure in the studio this frame, column major
  const eye = new Float64Array(3); // the point between her eyes in the studio
  // every number that lasts between frames in one array, as the follower keeps its own: a number in a closure variable is boxed at every write
  const mem = new Float64Array(19);
  const PX = 0, PZ = 1, BELT_X = 2, BELT_Z = 3, TRAVEL = 4, LAST_X = 5, LAST_Z = 6, S = 7, V = 8; // S, V: the bike's place on the course and its speed
  const LX = 9, LY = 10, LZ = 11, CALM = 12, NEXT = 13, LEFT = 14, AX = 15, AY = 16, AZ = 17, DT = 18; // the lens a frame ago and the s it has stood still, the s of that to her next look beside it, what is left of one, and its point; s of this frame
  let rnd; // for her looks in the studio, so that she runs as she would without them
  let meant; // what the follower has her look at
  let passing; // and whether a look at the absent rider goes to the lens
  mem[PX] = at[0];
  mem[PZ] = at[1];
  mem[S] = bike.s;
  world[0] = world[5] = world[10] = world[15] = 1;
  let pace = 0;
  let placed = false;
  calmly();

  // her own looks from their beginning: the first one beside the lens is as far off as any
  function calmly() {
    rnd = lcg(seed + 3);
    meant = '';
    passing = false;
    mem.fill(0, LX);
    mem[NEXT] = BESIDE.every[0] + (BESIDE.every[1] - BESIDE.every[0]) * rnd();
  }

  // Back at the start of the course, as the bike moves now. Her strides start again: once at the first frame, and after about 2 km of running.
  function restart() {
    bike.s = mem[S] = FROM + START;
    bike.phase = pace === 0 && mem[V] === 0 ? 'settling' : 'riding';
    follow.place(bike);
    mem[LAST_X] = state.x;
    mem[LAST_Z] = state.z;
    placed = true;
  }

  const from = (range) => range[0] + (range[1] - range[0]) * rnd();

  // The point she looks at, in the course's own space: at rest the lens, with a look beside it now and then; at a pace what the follower says, which is not at anybody.
  function looks(camera) {
    const to = state.lookAt, absent = to === 'rider' || to === 'bike', rests = pace === 0 && Math.abs(state.speed) < STILL * root;
    if (to !== meant) {
      meant = to;
      passing = absent && rnd() < PASSING.often;
    }
    let x = PASSING.ahead[0], y = PASSING.ahead[1], z = 0, kind = absent ? 'ahead' : '';
    if (camera) {
      const dx = camera.x - mem[PX], dz = camera.z - mem[PZ];
      if (rests) {
        const mx = camera.x - mem[LX], my = camera.y - mem[LY], mz = camera.z - mem[LZ];
        mem[LX] = camera.x;
        mem[LY] = camera.y;
        mem[LZ] = camera.z;
        mem[CALM] = mx * mx + my * my + mz * mz > BESIDE.calm[1] * BESIDE.calm[1] ? 0 : mem[CALM] + mem[DT];
        // (a lens that moves has her eyes at once)
        mem[LEFT] = mem[CALM] > 0 ? mem[LEFT] - mem[DT] : 0;
        if (mem[CALM] >= BESIDE.calm[0]) mem[NEXT] -= mem[DT];
        if (mem[NEXT] <= 0) {
          mem[NEXT] = from(BESIDE.every);
          mem[LEFT] = from(BESIDE.last);
          const at = Math.atan2(dz, dx) + from(BESIDE.off) * (rnd() < 0.5 ? -1 : 1), far = from(BESIDE.far);
          mem[AX] = far * Math.cos(at);
          mem[AY] = from(BESIDE.high);
          mem[AZ] = far * Math.sin(at);
        }
        kind = mem[LEFT] > 0 ? 'aside' : 'camera';
      } else if (passing && Math.abs(Math.atan2(dz, dx)) < PASSING.round && Math.atan2(camera.y - EYE * size, Math.sqrt(dx * dx + dz * dz)) < PASSING.up) kind = 'camera';
      if (kind === 'camera') {
        x = dx;
        y = camera.y;
        z = dz;
      } else if (kind === 'aside') {
        x = mem[AX];
        y = mem[AY];
        z = mem[AZ];
      }
    }
    if (!rests) mem[CALM] = mem[LEFT] = 0;
    if (kind === '') return;
    state.look[0] = state.x + x;
    state.look[1] = y;
    state.look[2] = state.z + z;
    state.lookAt = kind;
  }

  // One frame. dt: s; gait, pose: createGait and createPose of the trail's glue, made on this course; camera: where the picture is taken from in
  // the studio ({ x, y, z }), which she looks at while she rests and now and then at a pace, or null.
  function update(dt, gait, pose, camera = null) {
    const h = dt > 0 ? (dt < LONGEST ? dt : LONGEST) : 0;
    if (!placed) restart();
    const goal = SPEED[pace] * root;
    const v = mem[V];
    const next = v < goal ? Math.min(goal, v + GAIN * h) : Math.max(goal, v - LOSS * h);
    const step = 0.5 * (v + next) * h;
    // the bike's own numbers are written only when they change: a standing bike costs nothing
    if (next !== v) bike.speed = mem[V] = next;
    if (step !== 0) bike.s = mem[S] += step;
    bike.phase = goal === 0 && next === 0 ? 'settling' : 'riding';
    if (mem[S] > FROM + LENGTH - END) restart();
    follow.update(h, bike);
    mem[DT] = h;
    looks(camera);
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
    get speed() { return SPEED[pace] * root; },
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
      calmly();
      follow.reset(null);
      placed = false;
    },
  };
}

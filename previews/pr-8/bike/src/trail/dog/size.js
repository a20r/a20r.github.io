// Owner: fiona size. How large Fiona is in the scene, and the thin layer that stands between her and it. All of her (bones, skin, strands, gait,
// muscles, the springs of her hair) lives in metres and seconds of her own, in which her withers stand 0.34 high and every number of her modules is
// true. Two bodies of one shape move alike when lengths go with their size and times with its root: gravity is then the same number in both. A speed
// goes with the root as a time does, a turn or a beat per second against it; angles, phases, shares, slopes and accelerations are what they are.
// Pure logic: no three.js, nothing allocated per frame.

import { TUNE } from './follow.js';
import { FUR } from './fur.js';
import { createGait, FOLLOW } from './gait.js';

export const SIZE = 1.17; // m of the scene in one metre of hers

// The follower runs in the scene. What of its numbers belongs to her body and her legs, as a power of the root of her size: 2 a length, 1 a speed or a
// time, -1 a rate. What is not named stays as it is: her place in the picture, the lane and the steps of the trail, how near she comes to the bike and
// how fast that goes, how soon she turns into a step across (behind a standing bike she has no more room to come round), when she has a whim, and all
// accelerations, shares and phases.
const HERS = {
  body: 2, bark: 2, deck: 2, far: 2, run: 1, top: 1, back: 1, fall: [1, 2, -1], halt: [0, -1], hold: -1, burst: 1, dwell: 1, gait: 1, stands: 2,
  near: [1, 1, 1, 0, 0, 1], sees: [0, 1, 1, 1, 1], falls: [0, 0, 1],
  swerve: [1, 0, 1, 0, 1], drift: [0, 1, -1], aside: [0, 1, -1, 0],
  stride: { walk: [2, 1, 2], trot: [2, 1], gallop: [2, 1, -1], time: 1 },
  heel: [0, 0, 0, 1],
  sit: { wait: 1, rise: 1, spot: 2, leave: [0, 2] },
  leap: { step: 2, lead: [2, 1], hop: 1, speed: 1, least: 1, commit: 2, keep: 2, trim: [0, 0, 1] },
  look: { ahead: 2, aside: 2 },
  joy: { bound: 1, glance: 1, sprint: 1, dash: 1, shake: 1, grin: 1, from: 1, wide: 2, calm: 1 },
};

function grown(value, power, size) {
  const of = (key) => (power && typeof power === 'object' ? power[key] : power);
  if (Array.isArray(value)) return value.map((v, i) => grown(v, of(i), size));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, grown(v, of(key), size)]));
  return power === 2 ? value * size : power === 1 ? value * Math.sqrt(size) : power === -1 ? value / Math.sqrt(size) : value;
}

// The numbers of the follower (follow.js TUNE, with the gait's own strides over them) for a dog of this size.
export function followTune(size = SIZE) {
  const tune = { ...TUNE };
  for (const key in FOLLOW) tune[key] = Array.isArray(FOLLOW[key]) ? FOLLOW[key] : { ...tune[key], ...FOLLOW[key] };
  const out = grown(tune, HERS, size);
  // her side, and not her middle, keeps its distance from the wheel where she sits, and from the blocks along the lip of a ledge
  const wider = (size - 1) * TUNE.body[2];
  out.sit.side += wider;
  out.ledge -= wider;
  return out;
}

// A time of the scene in her seconds. The last one is kept: the calls of a frame share one number, and even frames make no new one. (Kept in an array
// that holds more than numbers: in one of numbers alone, or in a field, each time it is handed on it would be made anew.)
const kept = ['', 0, 1, 0]; // the time, the root, what came of them
export function herSeconds(time, root) {
  if (time !== kept[1] || root !== kept[2]) {
    kept[1] = time;
    kept[2] = root;
    kept[3] = time / root;
  }
  return kept[3];
}

// The gait (gait.js createGait) in the scene: the same calls and the same numbers out, in the scene's metres and seconds. It takes the follower's state
// as the follower gives it, and its world carries her size: whatever hangs on that matrix is drawn as large as she is. own: the gait itself, in hers.
export function createSizedGait({ skeleton, surface = null, course = null, seed = 1, tune = null, size = SIZE }) {
  const root = Math.sqrt(size);
  const gait = createGait({
    skeleton, seed, tune,
    // the ground she asks for, and of the course what the gait reads
    surface: surface && ((s, d, out) => {
      surface(s * size, d * size, out);
      out[0] /= size;
    }),
    course: course && { sMin: course.sMin / size, ds: course.ds / size, n: course.n, tables: { psi: course.tables.psi, kappa: course.tables.kappa.map((k) => k * size) } },
  });
  const world = Float64Array.from(gait.world);
  const feet = new Float64Array(16);
  const eye = new Float64Array(3);
  const sight = { look: new Float64Array(3), lookAt: gait.sight.lookAt };
  const st = {
    s: 0, d: 0, x: 0, y: 0, z: 0, ground: 0, heading: 0, speed: 0, accel: 0, turn: 0,
    mode: '', last: '', modeTime: 0, goal: '',
    phase: 0, stride: 0, cadence: 0, travel: 0,
    slope: 0, bank: 0,
    look: new Float64Array(3), lookAt: '',
    excitement: 0,
    gap: 0, side: 0, lookSide: 0, strides: 0,
    leap: { on: false, t: 0, time: 0, u: 0, from: new Float64Array(3), to: new Float64Array(3), apex: 0, drop: 0, length: 0, peak: 0, count: 0 },
    landed: 0, rough: 0, surface: '', event: '', eventTime: 0, placed: 0,
  };
  let given = null; // the state the names below were read from
  let others = []; // what it has that is not known here goes over as it is

  // The follower's state in her own units, name by name: in a loop over them every number would be made anew.
  function take(w) {
    if (w !== given) {
      given = w;
      others = Object.keys(w).filter((key) => !(key in st) || others.includes(key));
    }
    st.s = w.s / size;
    st.d = w.d / size;
    st.x = w.x / size;
    st.y = w.y / size;
    st.z = w.z / size;
    st.ground = w.ground / size;
    st.stride = w.stride / size;
    st.travel = w.travel / size;
    st.gap = w.gap / size;
    st.speed = w.speed / root;
    st.modeTime = w.modeTime / root;
    st.landed = w.landed / root;
    st.eventTime = w.eventTime / root;
    st.turn = w.turn * root;
    st.cadence = w.cadence * root;
    st.accel = w.accel;
    st.heading = w.heading;
    st.slope = w.slope;
    st.bank = w.bank;
    st.phase = w.phase;
    st.strides = w.strides;
    st.excitement = w.excitement;
    st.rough = w.rough;
    st.side = w.side;
    st.lookSide = w.lookSide;
    st.placed = w.placed;
    st.mode = w.mode;
    st.last = w.last;
    st.goal = w.goal;
    st.lookAt = w.lookAt;
    st.surface = w.surface;
    st.event = w.event;
    const a = st.leap, b = w.leap;
    a.on = b.on;
    a.u = b.u;
    a.count = b.count;
    a.t = b.t / root;
    a.time = b.time / root;
    a.apex = b.apex / size;
    a.drop = b.drop / size;
    a.length = b.length / size;
    a.peak = b.peak / size;
    for (let k = 0; k < 3; k++) {
      st.look[k] = w.look[k] / size;
      a.from[k] = b.from[k] / size;
      a.to[k] = b.to[k] / size;
    }
    for (let i = 0; i < others.length; i++) st[others[i]] = w[others[i]];
  }

  // dt: s of the scene; state: the follower's; pose: createPose(skeleton), written in place, in her own metres.
  function update(dt, state, pose) {
    take(state);
    gait.update(herSeconds(dt, root), st, pose);
    const m = gait.world, f = gait.feet;
    for (let k = 0; k < 11; k++) world[k] = m[k] * size;
    // the follower's place to its last digit, unless the gait left out a state that is not finite
    world[12] = m[12] === st.x ? state.x : m[12] * size;
    world[13] = m[13] === st.y ? state.y : m[13] * size;
    world[14] = m[14] === st.z ? state.z : m[14] * size;
    for (let k = 0; k < 16; k += 4) {
      feet[k] = f[k] * size;
      feet[k + 1] = f[k + 1] * size;
      feet[k + 2] = f[k + 2] * size;
      feet[k + 3] = f[k + 3];
    }
    for (let k = 0; k < 3; k++) {
      eye[k] = gait.eye[k] * size;
      sight.look[k] = gait.sight.look[k] * size;
    }
    sight.lookAt = gait.sight.lookAt;
    return pose;
  }

  return { update, reset: gait.reset, world, feet, eye, sight, tune: gait.tune, down: gait.down, springs: gait.springs, body: gait.body, model: gait.model, own: gait, state: st };
}

// The springs of her hair (fur.js createBreeze, made with the same size) in the scene: her place, the air and the frame in the scene's metres and seconds.
export function createSizedBreeze(breeze, size = SIZE) {
  const root = Math.sqrt(size);
  const own = new Float64Array(16);
  const air = new Float64Array(3);
  return {
    uniforms: breeze.uniforms,
    reset: breeze.reset,
    update(dt, pose, world, wind, time) {
      const m = world.elements || world, w = wind || FUR.breeze;
      for (let k = 0; k < 15; k++) own[k] = m[k] / size;
      own[15] = 1;
      for (let k = 0; k < 3; k++) air[k] = w[k] / root;
      breeze.update(herSeconds(dt, root), pose, own, air, time);
    },
  };
}

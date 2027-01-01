// Owner: fiona follow. Where the dog runs: a follower in course coordinates that keeps a slot behind the bike, with her own speed, gaits, leaps and stops.
// Pure logic: no three.js, nothing allocated per frame, and the same inputs give the same run. She is not part of the physics.

import { G, WHEELBASE, FEATURES } from '../course-data.js';
import { groundAt, sectionAt } from '../ground-data.js';
import { lcg } from '../rng.js';

export const MODES = ['sit', 'stand', 'walk', 'trot', 'gallop', 'leap'];
export const GOALS = ['follow', 'heel', 'wait']; // in her slot; at the rear wheel of a bike that slows or stands; behind a bike that has crashed
export const LOOKS = ['bike', 'rider', 'camera', 'ahead', 'aside']; // aside: at the woods beside the trail
export const EVENTS = ['', 'bound', 'glance', 'sprint', 'dash', 'shake', 'grin']; // dash: two strides flat out as she comes back up; shake: of her head; grin: up at the rider or back at the camera
export const AVOID = 4; // points the scene may ask her to keep clear of, 4 numbers each: x, y, z in the world and the radius in m; the active camera goes first

// Distances in m, speeds in m/s, times in s. A scene or a test overrides any of them through createFollow({ tune }).
export const TUNE = {
  gap: 1.9, // from the rear axle back to her middle, at speed
  side: 0.45, // off the centre line
  wander: [8, 19], // s between two changes of side while the scene leaves the side to her
  lane: 0.76, // off the centre line at the most
  shoulder: 0.46, // past the edge of the tread at the most
  bark: 0.3, // her middle keeps this far from a trunk, a boulder or a wall stone
  narrow: 0.12, // the lane narrows by this per m of trail at the most
  rocks: 0.05, // lane in a rock garden: single file on the wheel line, where the drawn rocks are the ones the tyres ride
  slab: 0.28, // on the rock slab, inside its whalebacks
  ledge: 0.38, // round a step, inside the blocks along its lip
  deck: 0.14, // inside the edge of the bridge deck
  clear: 0.5, // between her and the bike
  body: [0.32, 0.22, 0.11, 0.46], // from her middle to her nose and to her rump, half her width, the top of her head over the ground
  bike: [[-0.95, 0.97, 0.04], [-0.62, -0.56, 0.1], [-0.4, 0.06, 0.18], [0.25, 0.55, 0.4]], // the bike in plan, [from, to, half width] from its middle: tyres, rear axle ends, cranks and pedals, bars
  tall: 0.9, // a leaning bike reaches this far to its low side per unit of sin(lean)
  accel: 6, // m/s^2, speeding up
  brake: 6, // m/s^2, slowing down
  halt: [1.5, 3], // the same at a walk, where it takes her a step to stop, and to set off beside a slow bike: m/s^2 from a stand, and more per m/s of her speed
  hard: 9, // m/s^2, slowing down to stay off the bike
  ease: 3.5, // m/s^2 she closes on her slot with
  fall: [1.5, 1.5, 1], // m/s slower than the bike at the most, falling back to her slot; more than this many m ahead of it, slower still by this many m/s per m
  // as the bike slows her place comes up to its rear wheel, by the share of its speed that is gone: s it takes her to get used to a lower speed, s the whole way takes beside a bike that hardly moves, m/s it has lost when she no longer falls back
  // how far up, 0 to 1, she changes to the side the camera is on, behind a bike that slows by no more than this many m/s^2; m per m/s of the bike that she keeps off its wheel where the trail has her right behind it
  near: [3, 0.8, 1.5, 0.25, 3.7, 0.12],
  calm: [0.15, 0.4], // s of smoothing on the speed of the bike she matches, as it shakes on rocks and she does not; never more than this many m/s from its true speed
  hold: 2.5, // 1/s, how firmly she holds the slot once she is near it
  run: 8.5, // an easy gallop
  top: 11, // flat out
  far: [0.8, 3], // behind her slot by this much she starts to run harder, and by this much flat out
  back: [1, 0.6], // backwards: out of the way of a bike that rolls back, and the last step onto her place at a stop
  swerve: [1.4, 4, 3.5, 14, 1.4], // sideways speed and m/s^2, then both when she has to get out of the way; s ahead she starts round a point in her line
  drift: [0.45, 0.6, 4], // sideways speed as a share of her speed, plus this; 1/s toward the line she wants
  // she does not walk sideways: the most of it at a slow walk, where she turns and goes where she faces, and as she stands, where she steps aside; m/s^2 of it per m/s of her speed, plus this
  aside: [0.4, 0.06, 1.5, 0.3],
  yaw: [0.2, 0.2, 2.2], // she turns into a move across the trail as if she went this fast along it at the least; s of smoothing on that turn; she turns back as her line is less than one part in this of a second away
  gait: [0.25, 0.12, 1.3, 1.05, 3.2, 2.6], // walk from and down to, trot from and down to, gallop from and down to
  dwell: 0.18, // s in a moving gait at the least
  stands: 0.14, // m ahead of her middle and behind it her paws stand
  sees: [1, 0.16, 0.3, 0.1, 0.5], // m/s^2 past which she slows hard; then she changes to a walk and to a trot this many s before she is down to it, so that each gait still gets its stride; s in which it is known that she slows, and that she no longer does
  falls: [0, 1, 0], // from and up to which share of a stride a gallop goes over into a trot, and m/s slower at which it does at any
  burst: 1.5, // short of the speed she wants by this much, she goes straight into a gallop
  stride: { walk: [0.3, 0.3, 0.66], trot: [0.43, 0.19], gallop: [0.55, 0.1214, 5.5], time: 0.12 }, // per gait: m at no speed and m per m/s; the longest walk stride; gallop strides per s at the most; s of low-pass
  heel: [1.4, 2.2, 0.3, 3], // the bike under this speed has her come up to its rear wheel, over this she is back in her slot; m/s^2 of a bike pulling away that sends her back sooner; the trot she comes up at
  // back, side: where she sits, behind the rear axle and off the centre line; behind, tuck: the same where the lane is narrow; wait: s settled before she sits
  // rise: s to get up; push: m/s^2 she moves off with meanwhile, so that her hips come up over her hind paws, which are well in under her as she sits
  // start: the stride phase she walks off with: her left fore paw has come down by then, and her right hind paw is the next to go
  // still: the bike under this speed is standing; spot: how near her place along and across before she settles; leave: the bike over this speed, or her place this far off, gets her up
  sit: { back: 0.5, side: 0.7, behind: 1.45, tuck: 0.3, wait: 0.35, rise: 0.55, push: 1.15, start: 0.27, still: 0.3, spot: [0.12, 0.1], leave: [0.45, 0.3] },
  // step: the least drop she leaps; lead: launch this far before the lip, plus s of travel; hop: m/s upward at the launch; speed: the most she takes to the lip; least: the least she leaps with
  // commit: within this of the launch she no longer slows under `least`; phase: the stride phase at the launch and at the landing; keep: no stopping from this far before a lip to this far after it
  // lock: strides before the launch over which the stride length is trimmed to meet the launch phase; trim: by this share at the most, and the s of smoothing on the stride while it is trimmed
  leap: { step: 0.12, lead: [0.25, 0.03], hop: 0.8, speed: 7.5, least: 1.8, commit: 1.5, phase: [0.33, 0.44], keep: [0.7, 1], lock: 5, trim: [0.8, 1.28, 0.03] },
  jump: 15, // the bike moves this far in one frame and she is put in her place at once
  // bike, rider: [m ahead of the middle of the bike, m up]; ahead, aside: [m ahead of her, m to the side, m up]; own: how often an aside is at the woods on her own side
  // run, stop: per look in LOOKS order, how likely it is the next one and the s it lasts, from and to
  look: {
    bike: [-0.3, 0.7], rider: [0.05, 1.55], ahead: [7, 0, 0.25], aside: [5, 4.5, 0.6], own: 0.75,
    run: [[0.26, 1.1, 3.2], [0.2, 0.7, 1.9], [0.06, 0.6, 1.2], [0.33, 1.4, 4.5], [0.15, 0.7, 1.9]],
    stop: [[0.08, 1, 3], [0.5, 4, 14], [0.22, 3, 9], [0.08, 1.5, 4], [0.12, 1, 4]],
    back: 0.1, // a camera farther behind her than this share of its distance is at a stop worth no more than the woods: she looks over her shoulder for a moment
  },
  // s between two happy moments running and at rest, s to the next try, how long each lasts, her least speed for one, m of wide lane a sprint needs, the speed over which she does not shake her head
  joy: { every: [6, 14], rest: [14, 50], retry: [2, 4], bound: 0.5, glance: 0.8, sprint: 2.2, dash: 0.5, shake: 0.7, grin: 1.4, from: 3, wide: 24, calm: 7.5, lean: 0.2 },
  // her own variation, smooth noise from the seed. amount: a share of all of it, 0 for none. stride: share its length swings by over many strides and over few, strides per knot of each,
  // and how much of that a walk and a trot have: they are the steadier gaits; gap: m her slot moves along the trail, s per knot
  // ease: m she drops back now and then before she comes up again in a rush, s each such spell takes, how many of them she takes, the bike's speed from which she does and at which in full
  // side: m her line moves across the trail, s per knot, the least she keeps off the centre line; pace: m/s her speed swings by at this speed of the bike and over, s per knot; woods: m she drifts toward what she looks at beside the trail
  vary: { amount: 1, stride: [0.095, 0.06, 4.5, 1.7, 0.66], gap: [0.2, 4.5], ease: [0.55, 5.5, 0.4, 3.5, 5.5], side: [0.15, 5, 0.3], pace: [0.25, 2.2, 6], woods: 0.13 },
  step: 1 / 60, // s, the longest step her motion is integrated in
};

const LONGEST = 0.25; // s, the longest frame taken in one update
const CELL = 0.25; // m of trail per knot of the lane tables
const ROW = 0.1; // m of trail per row of the cached ground
const SUB = 5; // samples per row of what stands on the wheel line: roots, rocks, the log
const COLS = [-1.15, -0.85, -0.6, -0.35, -0.15, 0, 0.15, 0.35, 0.6, 0.85, 1.15]; // the ground mesh's own columns near the trail, m to the right
const NC = COLS.length;
const BAND = [0.15, 0.3]; // m from the wheel line within which a bump is the section the physics rides, and where it is gone
const NEAR = 16; // m beyond its radius within which a point to avoid is looked at
const AXLE = WHEELBASE / 2;
const [SIT, STAND, WALK, TROT, GALLOP, LEAP] = [0, 1, 2, 3, 4, 5];
const [FOLLOW, HEEL, WAIT] = [0, 1, 2];
const [BOUND, GLANCE, SPRINT, DASH, SHAKE, GRIN] = [1, 2, 3, 4, 5, 6];
const [RIDER, CAMERA, AHEAD, ASIDE] = [1, 2, 3, 4];
// channels of her noise: one per quantity that varies
const N_STRIDE = 0, N_STEP = 1, N_GAP = 2, N_EASE = 3, N_SIDE = 4, N_PACE = 5, NOISE = 6;

// every number that lasts from one frame to the next lives in one array: a number kept in a closure variable is boxed at every write
// her own motion
const S = 0, D = 1, V = 2, VD = 3, Y = 4, HEAD = 5, PHASE = 6, STRIDE = 7, TRAVEL = 8, CLOCK = 9, MODE_T = 10, SLOPE = 11, BANK = 12, TURN = 13, SIDE = 14, JOY = 15;
// timers
const SETTLED = 16, RISE = 17, LANDED = 18, WANDER_AT = 19, EVENT_AT = 20, EVENT_T = 21, LOOK_AT = 22;
// the bike: where it is in this step, at the last frame, its speed, acceleration and lean
const BS = 23, BS_LAST = 24, BV = 25, BA = 26, BL = 27;
// the slot the scene set
const SLOT_GAP = 28, SLOT_SIDE = 29;
// arguments and results of the functions below: a number handed to a function or returned by one is boxed on the heap
const AT = 30, AD = 31, GY = 32, GS = 33, GD = 34, GF = 35, LANE_L = 36, LANE_R = 37, WIDE_L = 38, WIDE_R = 39, NEED = 40, BAR = 41, H = 42, GOAL_S = 43, GOAL_D = 44, WANT = 45;
// the course at her station and at the bike's: heading, curvature, centre line
const PSI = 46, KAPPA = 47, CX = 48, CZ = 49, B_PSI = 50, B_KAPPA = 51, B_X = 52, B_Z = 53;
// the leap under way
const L_T = 54, L_TIME = 55, L_Y0 = 56, L_VY = 57, L_PH0 = 58, L_DPH = 59, L_PEAK = 60;
const X = 61, Z = 62, LAST_SPEED = 63, LAST_HEAD = 64, DT = 65, BV_CALM = 66, YAW = 67, LEFT = 68;
// her variation: strides run, the stride's share now, how free it is of a leap's measure, her slot's wander along and across, her pace, the side she looks aside to, a rush under way and a frame ago
const COUNT = 69, VARY = 70, FREE = 71, W_GAP = 72, W_SIDE = 73, W_PACE = 74, LOOK_SIDE = 75, RUSH = 76, RUSHED = 77;
const L_AT = 78; // the count of strides at which she launches, while her strides are measured to a lip
const FACE = 79; // m/s across the trail that she turns for
const HAD = 80, UP = 81; // the speed the bike had before it slowed, and how far up to its rear wheel her place has come, 0 to 1
const EBB = 82; // m/s^2 she slows down by, smoothed
const SLOTS = 83;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// TUNE with the caller's values over it; a group of values is merged key by key.
function settings(tune) {
  const out = JSON.parse(JSON.stringify(TUNE));
  for (const key in tune || {}) {
    if (!(key in out)) throw new Error(`follow: no tunable named ${key}`);
    const v = tune[key];
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out[key], v);
    else out[key] = Array.isArray(v) ? v.slice() : v;
  }
  return out;
}

// How far off the centre line she may go on each side, per CELL m of trail, and how wide that stays over the next stretch.
function buildLanes(course, scatter, T) {
  const { sMin, sMax, ds, tables } = course;
  const n = Math.round((sMax - sMin) / CELL) + 1;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const knot = (s) => clamp(Math.round((s - sMin) / CELL), 0, n - 1);
  for (let i = 0; i < n; i++) {
    const hw = tables.halfWidth[Math.min(course.n - 1, Math.round((i * CELL) / ds))];
    left[i] = right[i] = Math.min(T.lane, hw + T.shoulder);
  }
  const cap = (list, a, b, w) => {
    for (let i = knot(a), e = knot(b); i <= e; i++) if (list[i] > w) list[i] = Math.max(0, w);
  };
  const both = (a, b, w) => {
    cap(left, a, b, w);
    cap(right, a, b, w);
  };
  for (const f of course.features) {
    if (f.type === 'rocks') both(f.x0 - 1.5, f.x1 + 1.5, T.rocks);
    if (f.type === 'slab') both(f.x0 - 0.5, f.x1 + 0.5, T.slab);
  }
  for (const st of course.steps) both(st.s - 2, st.s + 3.2, T.ledge);
  for (const f of FEATURES) if (f.kind === 'bridge') both(f.s0 - f.ramp - 0.3, f.s1 + f.ramp + 0.3, f.width / 2 - T.deck);
  // what stands beside the trail: trunks, boulders, fallen trunks, wall stones
  if (scatter) {
    const near = [0, 0];
    const { X, Z } = tables;
    const stand = (x, z, r) => {
      // the knot of the centre line with this X, which rises along the whole course: far from it along Z is far from the trail
      let lo = 0;
      let hi = course.n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (X[m] <= x) lo = m;
        else hi = m;
      }
      if (Math.abs(z - Z[lo]) > 4 * (T.lane + r + T.bark) + 4) return;
      course.fromWorld(x, z, near);
      const room = Math.abs(near[1]) - r - T.bark;
      if (room < T.lane) cap(near[1] < 0 ? left : right, near[0] - r - 0.5, near[0] + r + 0.5, room);
    };
    const c = scatter.colliders || [];
    for (let i = 0; i < c.length; i += 3) stand(c[i], c[i + 1], c[i + 2]);
    const stones = (scatter.props && scatter.props.wallStones) || [];
    for (let o = 0; o < stones.length; o += 8) stand(stones[o], stones[o + 2], 0.6 * stones[o + 4]);
  }
  // a lane narrows and widens gradually, so she has the trail to move over in
  const grow = T.narrow * CELL;
  for (const list of [left, right]) {
    for (let i = 1; i < n; i++) if (list[i] > list[i - 1] + grow) list[i] = list[i - 1] + grow;
    for (let i = n - 2; i >= 0; i--) if (list[i] > list[i + 1] + grow) list[i] = list[i + 1] + grow;
  }
  // the narrowest the lane gets over the next stretch: what a place beside the bike has to fit into
  const span = Math.round(T.joy.wide / CELL);
  const ahead = (list) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let w = list[i];
      for (let j = i + 1, e = Math.min(n - 1, i + span); j <= e; j++) if (list[j] < w) w = list[j];
      out[i] = w;
    }
    return out;
  };
  // how rough the tread is and what it is made of
  const rough = new Float32Array(n);
  for (const f of course.features) {
    const r = f.type === 'rocks' ? 1 : f.type === 'roots' ? 0.6 : f.type === 'waterbar' || f.type === 'wall' || f.type === 'ripples' ? 0.3 : 0;
    for (let i = knot(f.x0), e = knot(f.x1); r > 0 && i <= e; i++) if (rough[i] < r) rough[i] = r;
  }
  for (let i = 1; i < n; i++) if (rough[i] < rough[i - 1] - 0.5 * CELL) rough[i] = rough[i - 1] - 0.5 * CELL;
  for (let i = n - 2; i >= 0; i--) if (rough[i] < rough[i + 1] - 0.5 * CELL) rough[i] = rough[i + 1] - 0.5 * CELL;
  const surfaces = [];
  const surface = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const name = course.surfaceKind(sMin + i * CELL);
    if (!surfaces.includes(name)) surfaces.push(name);
    surface[i] = surfaces.indexOf(name);
  }
  return { n, left, right, wideLeft: ahead(left), wideRight: ahead(right), rough, surface, surfaces };
}

// the row of a look in its table: the camera's behind her at a stop is the one of the woods
const row = (t, look, back) => t[look === CAMERA && back ? ASIDE : look];

// course: the trail's course. scatter: optional, the forest's records (scatter.js), so the lane keeps off trunks, boulders and wall stones.
// seed: for her side, her glances and her happy moments. tune: values over TUNE. ground: optional, (s, d) -> height in m, in place of the drawn ground.
export function createFollow({ course, scatter = null, seed = course.seed, tune = null, ground = null } = {}) {
  const T = settings(tune);
  const S0 = course.sMin;
  const DS = course.ds;
  const LAST = course.n - 1.000001;
  const psiT = course.tables.psi;
  const kappaT = course.tables.kappa;
  const xT = course.tables.X;
  const zT = course.tables.Z;
  const lanesT = buildLanes(course, scatter, T);
  const LANES = lanesT.n - 1.000001;
  const [FRONT, REAR, RADIUS, TOP] = T.body;
  const KEEP = T.clear + RADIUS; // m between her middle line and the side of the bike
  const zones = Float64Array.from(T.bike.flat());
  const BEHIND = zones[0] - KEEP - FRONT - 0.05; // m from the middle of the bike: behind this she can cross from one side to the other
  // the steps she leaps down, in order along the trail
  const drops = course.steps.filter((st) => st.h >= T.leap.step).sort((a, b) => a.s - b.s);
  const dropS = Float64Array.from(drops.map((st) => st.s));
  // every step, for the cached ground: a face is not a slope
  const faces = Float64Array.from(course.steps.map((st) => st.s));
  const decks = FEATURES.filter((f) => f.kind === 'bridge').map((f) => [f.s0, f.s1, f.width / 2]);
  // the drawn ground near the trail, a row when it is first asked for; the planks of a bridge and what stands on the wheel line beside it
  const rows = Math.floor((course.sMax - S0) / ROW) + 1;
  const grid = new Float32Array(rows * NC);
  const filled = new Uint8Array(rows);
  const deckTop = new Float32Array(rows);
  const deckHalf = new Float32Array(rows);
  const bump = new Float32Array(rows * SUB + 1);
  const mem = new Float64Array(SLOTS);
  const avoid = new Float64Array(AVOID * 4);
  const spots = new Float64Array(AVOID * 5); // the points to avoid on the course: s, d, the reach in plan (0: it does not matter now), its speed along the trail, its s a frame ago
  const wave = new Float64Array(NOISE); // each channel of her noise as last asked for
  const salt = Math.imul((seed | 0) + 1, 0x2545f491) | 0;
  let rnd = lcg(seed);
  let eyes = lcg(seed + 2); // for what she looks at, so that where she runs and what she does stay the same whatever her eyes are on
  let mode = STAND;
  let last = STAND;
  let goal = FOLLOW;
  let look = 0;
  let event = 0;
  let placed = false;
  let leaping = false;
  let forced = false; // the scene chose her side
  let wander = true;
  let sprinting = false;
  let phase = '';

  const state = {
    s: 0, d: 0, x: 0, y: 0, z: 0, ground: 0, heading: 0, speed: 0, accel: 0, turn: 0,
    mode: MODES[STAND], last: MODES[STAND], modeTime: 0, goal: GOALS[FOLLOW],
    phase: 0, stride: T.stride.walk[0], cadence: 0, travel: 0,
    slope: 0, bank: 0,
    look: new Float64Array(3), lookAt: LOOKS[0],
    excitement: 0.5,
    gap: 0, side: 1, lookSide: 1, strides: 0,
    leap: { on: false, t: 0, time: 0, u: 0, from: new Float64Array(3), to: new Float64Array(3), apex: 0, drop: 0, length: 0, peak: 0, count: 0 },
    landed: 99, rough: 0, surface: lanesT.surfaces[0], event: EVENTS[0], eventTime: 0, placed: 0,
  };

  function fillRow(k) {
    const s = S0 + k * ROW;
    filled[k] = 1;
    for (let c = 0; c < NC; c++) grid[k * NC + c] = ground ? ground(s, COLS[c]) : groundAt(course, s, COLS[c]);
    if (ground) return;
    for (const [a, b, half] of decks) {
      if (s < a - 1e-6 || s > b + 1e-6) continue;
      deckHalf[k] = half;
      deckTop[k] = course.macro(s);
    }
    // on the wheel line the drawn section is the one the tyres ride; planks are no bump
    for (let j = 0; j < SUB; j++) {
      const at = s + (j * ROW) / SUB;
      const over = deckHalf[k] > 0 ? 0 : sectionAt(course, at) - groundAt(course, at, 0);
      bump[k * SUB + j] = over > 0.002 ? over : 0;
    }
  }

  // The ground at mem[AT], mem[AD]: its height into mem[GY], its rise per m along the trail into mem[GS] and per m to the right into mem[GD]; mem[GF] is 1 at the face of a step.
  function read() {
    const s = mem[AT];
    const u = Math.min(Math.max((s - S0) / ROW, 0), rows - 1.000001);
    const k = Math.floor(u);
    let f = u - k;
    if (!filled[k]) fillRow(k);
    if (!filled[k + 1]) fillRow(k + 1);
    const x = Math.min(Math.max(mem[AD], COLS[0]), COLS[NC - 1]);
    let c = 0;
    while (c < NC - 2 && COLS[c + 1] <= x) c++;
    const span = COLS[c + 1] - COLS[c];
    const w = (x - COLS[c]) / span;
    const o = k * NC + c;
    let a = grid[o] + (grid[o + 1] - grid[o]) * w;
    let b = grid[o + NC] + (grid[o + NC + 1] - grid[o + NC]) * w;
    let tilt = ((grid[o + 1] - grid[o]) * (1 - f) + (grid[o + NC + 1] - grid[o + NC]) * f) / span;
    // on a bridge the plank tops are the ground
    const wide = x < 0 ? -x : x;
    if (deckHalf[k] > 0 && wide <= deckHalf[k]) {
      a = deckTop[k];
      tilt = 0;
    }
    if (deckHalf[k + 1] > 0 && wide <= deckHalf[k + 1]) {
      b = deckTop[k + 1];
      tilt = 0;
    }
    let rise = (b - a) / ROW;
    mem[GF] = 0;
    // a step between two rows: the height of the side she is on, not a ramp
    for (let i = 0; i < faces.length; i++) {
      if (faces[i] > S0 + k * ROW && faces[i] <= S0 + (k + 1) * ROW) {
        f = s < faces[i] ? 0 : 1;
        rise = 0;
        mem[GF] = 1;
      }
    }
    mem[GY] = a + (b - a) * f;
    mem[GS] = rise;
    mem[GD] = tilt;
  }

  // The course at mem[AT]: heading, curvature and the centre line, into mem[o] to mem[o + 3].
  function sample(o) {
    const u = Math.min(Math.max((mem[AT] - S0) / DS, 0), LAST);
    const i = Math.floor(u);
    const f = u - i;
    mem[o] = psiT[i] + (psiT[i + 1] - psiT[i]) * f;
    mem[o + 1] = kappaT[i] + (kappaT[i + 1] - kappaT[i]) * f;
    mem[o + 2] = xT[i] + (xT[i + 1] - xT[i]) * f;
    mem[o + 3] = zT[i] + (zT[i + 1] - zT[i]) * f;
  }

  // The lane at mem[AT]: how far left and right she may go there, and how wide that stays over the next stretch.
  function lanes() {
    const u = Math.min(Math.max((mem[AT] - S0) / CELL, 0), LANES);
    const i = Math.floor(u);
    const f = u - i;
    mem[LANE_L] = lanesT.left[i] + (lanesT.left[i + 1] - lanesT.left[i]) * f;
    mem[LANE_R] = lanesT.right[i] + (lanesT.right[i + 1] - lanesT.right[i]) * f;
    mem[WIDE_L] = Math.min(lanesT.wideLeft[i], lanesT.wideLeft[i + 1]);
    mem[WIDE_R] = Math.min(lanesT.wideRight[i], lanesT.wideRight[i + 1]);
  }

  // How far off the centre line her middle has to be at mem[AT] m from the middle of the bike (negative behind it), into mem[NEED]; 0 where she is clear of it at any offset.
  function beside() {
    const a = mem[AT] - REAR;
    const b = mem[AT] + FRONT;
    let need = 0;
    for (let o = 0; o < zones.length; o += 3) {
      const g = a > zones[o + 1] ? a - zones[o + 1] : b < zones[o] ? zones[o] - b : 0;
      if (g >= KEEP) continue;
      const side = zones[o + 2] + Math.sqrt(KEEP * KEEP - g * g);
      if (side > need) need = side;
    }
    mem[NEED] = need;
  }

  // How far forward she may come from behind at mem[AD] m off the middle line of the bike, as m from the middle of the bike, into mem[BAR].
  function barrier() {
    const d = mem[AD];
    let bar = 1e9;
    for (let o = 0; o < zones.length; o += 3) {
      const m = d - zones[o + 2];
      if (m >= KEEP) continue;
      const lim = zones[o] - Math.sqrt(KEEP * KEEP - (m > 0 ? m * m : 0)) - FRONT - 0.03;
      if (lim < bar) bar = lim;
    }
    mem[BAR] = bar;
  }

  // Where the points to avoid are on the course, once per frame: only the ones near her are worked out.
  function locate() {
    for (let k = 0; k < AVOID; k++) {
      const o = k * 4;
      const r = avoid[o + 3];
      const q = k * 5;
      const before = spots[q + 4];
      spots[q + 2] = 0;
      spots[q + 4] = NaN;
      if (!(r > 0)) continue;
      const px = avoid[o] - mem[X];
      const pz = avoid[o + 2] - mem[Z];
      if (!(px * px + pz * pz < (r + NEAR) * (r + NEAR))) continue;
      // foot of the perpendicular on the centre line, by Newton from her own station
      let s = mem[S];
      let d = 0;
      for (let pass = 0; pass < 8; pass++) {
        const u = Math.min(Math.max((s - S0) / DS, 0), LAST);
        const i = Math.floor(u);
        const f = u - i;
        const h = psiT[i] + (psiT[i + 1] - psiT[i]) * f;
        const qx = avoid[o] - (xT[i] + (xT[i + 1] - xT[i]) * f);
        const qz = avoid[o + 2] - (zT[i] + (zT[i + 1] - zT[i]) * f);
        const along = qx * Math.cos(h) - qz * Math.sin(h);
        d = qx * Math.sin(h) + qz * Math.cos(h);
        const den = 1 + (kappaT[i] + (kappaT[i + 1] - kappaT[i]) * f) * d;
        if (Math.abs(along) < 1e-4 || den < 0.05) break;
        s += Math.min(Math.max(along / den, -6), 6);
      }
      // a camera that rides with the bike moves along the trail: what matters is how fast she closes on it
      spots[q + 3] = before === before ? Math.min(Math.max((s - before) / mem[DT], -20), 20) : mem[BV];
      spots[q + 4] = s;
      mem[AT] = s;
      mem[AD] = d;
      read();
      // a point over her head keeps her out of a smaller circle on the ground; on a slope her head is the higher of where she is and where it is
      const over = avoid[o + 1] - Math.max(mem[GY], mem[Y]) - TOP;
      if (over >= r) continue;
      spots[q] = s;
      spots[q + 1] = d;
      spots[q + 2] = (over > 0 ? Math.sqrt(r * r - over * over) : r) + RADIUS;
    }
  }

  // The stride length of the gait at her speed over the ground, along the trail and across it, into mem[WANT].
  function stride() {
    const v = Math.sqrt(mem[V] * mem[V] + mem[VD] * mem[VD]);
    const t = T.stride;
    if (mode === GALLOP || mode === LEAP) mem[WANT] = Math.max(v / t.gallop[2], t.gallop[0] + t.gallop[1] * v);
    else if (mode === TROT) mem[WANT] = t.trot[0] + t.trot[1] * v;
    else mem[WANT] = Math.min(t.walk[0] + t.walk[1] * v, t.walk[2]);
  }

  function setMode(next) {
    if (next === mode) return;
    last = mode;
    mode = next;
    mem[MODE_T] = 0;
  }

  // Channel c of her noise at mem[AT] on its own axis, -1 to 1, into wave[c]: seeded values a unit apart, eased from one to the next without a kink.
  function noise(c) {
    const i = Math.floor(mem[AT]);
    const f = mem[AT] - i;
    const k = Math.imul(c + 1, 0x632be5ab) ^ salt;
    let a = Math.imul(i ^ k, 0x9e3779b1);
    a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
    a = (a ^ (a >>> 13)) & 0xffff;
    let b = Math.imul((i + 1) ^ k, 0x9e3779b1);
    b = Math.imul(b ^ (b >>> 15), 0x85ebca6b);
    b = (b ^ (b >>> 13)) & 0xffff;
    wave[c] = (a + (b - a) * f * f * f * (f * (f * 6 - 15) + 10)) / 32767.5 - 1;
  }

  // Her variation on her own clock: how far her slot has moved along and across the trail, and the pace she adds.
  function vary() {
    const R = T.vary;
    const t = mem[CLOCK];
    mem[AT] = t / R.gap[1];
    noise(N_GAP);
    // a spell in which she eases off and drops back, then comes up again in a rush
    const u = t / R.ease[1] + 0.37;
    const i = Math.floor(u);
    const f = u - i;
    mem[AT] = i;
    noise(N_EASE);
    const back = wave[N_EASE] > 1 - 2 * R.ease[2] ? Math.min(Math.max(f / 0.66, 0), 1) : 0;
    const up = Math.min(Math.max((f - 0.76) / 0.14, 0), 1);
    // at a trot she keeps her place: a rush from there would be a gallop of three strides
    const fast = R.amount * Math.min(Math.max((mem[BV] - R.ease[3]) / (R.ease[4] - R.ease[3]), 0), 1);
    mem[W_GAP] = R.amount * R.gap[0] * wave[N_GAP] + fast * R.ease[0] * back * back * (3 - 2 * back) * (1 - up * up * (3 - 2 * up));
    mem[RUSH] = fast > 0.5 && back > 0 && up > 0 && up < 1 ? 1 : 0;
    mem[AT] = t / R.side[1] + 11.3;
    noise(N_SIDE);
    mem[W_SIDE] = R.amount * R.side[0] * wave[N_SIDE];
    mem[AT] = t / R.pace[1] + 5.1;
    noise(N_PACE);
    mem[W_PACE] = R.amount * R.pace[0] * wave[N_PACE] * Math.min(Math.max(mem[BV] / R.pace[2], 0), 1);
  }

  // The share of its length this stride has, into mem[VARY]: each stride its own, neighbours alike; mem[FREE] is 0 while her strides are measured to a lip.
  function swing() {
    const R = T.vary;
    const n = mem[COUNT];
    mem[AT] = n / R.stride[2];
    noise(N_STRIDE);
    mem[AT] = n / R.stride[3] + 7.7;
    noise(N_STEP);
    const m = (R.stride[0] * wave[N_STRIDE] + R.stride[1] * wave[N_STEP]) * (mode === WALK || mode === TROT ? R.stride[4] : 1);
    mem[VARY] = 1 + m * mem[FREE] * R.amount;
  }

  // Index of the next step she leaps that lies ahead of mem[AT], or -1.
  function dropAhead() {
    for (let i = 0; i < dropS.length; i++) if (dropS[i] > mem[AT]) return i;
    return -1;
  }

  // A place to stand at mem[GOAL_S] keeps off a lip, on the side of it she is on: she waits above it, and does not climb back up it.
  function offLip() {
    for (let i = 0; i < dropS.length; i++) {
      const below = mem[S] > dropS[i];
      if (below && mem[GOAL_S] < dropS[i] + T.leap.keep[1] && mem[GOAL_S] > dropS[i] - 6) mem[GOAL_S] = dropS[i] + T.leap.keep[1];
      else if (!below && mem[GOAL_S] > dropS[i] - T.leap.keep[0] && mem[GOAL_S] < dropS[i] + T.leap.keep[1]) mem[GOAL_S] = dropS[i] - T.leap.keep[0];
    }
  }

  // Where she wants to be in this step: mem[GOAL_S] along the trail and mem[GOAL_D] across it.
  function aim() {
    const rear = mem[BS] - AXLE;
    const side = mem[SIDE];
    let gap = mem[SLOT_GAP] + mem[W_GAP];
    let out = Math.abs(mem[SLOT_SIDE]);
    if (out > 0.05) {
      // her line moves in and out, and toward the woods she looks at
      out += mem[W_SIDE] + (look === ASIDE ? T.vary.amount * T.vary.woods * mem[LOOK_SIDE] * side : 0);
      if (out < T.vary.side[2]) out = T.vary.side[2];
    }
    // at a stop, and in a sprint, her place is by its rear wheel. It comes up there bit by bit as the bike slows: she runs up while it brakes, and does not brake with it first and run up then
    const up = sprinting ? 1 : mem[UP];
    gap += (T.sit.back - gap) * up;
    // (out to the side first, for she gets no nearer the wheel than she is out of its way)
    out += (T.sit.side - out) * Math.min(1.7 * up, 1);
    // no further out than the lane lets her be: over the stretch she is about to run, or where she is going to stand
    let room = 1e9;
    const ahead = goal === FOLLOW ? 1 + 1.2 * Math.abs(mem[V]) : 0;
    for (let k = 0; k <= 4; k++) {
      mem[AT] = goal === FOLLOW ? mem[S] + 0.25 * k * ahead : rear - gap;
      lanes();
      const w = side < 0 ? mem[LANE_L] : mem[LANE_R];
      if (w < room) room = w;
    }
    if (out > room) out = room;
    if (goal === WAIT) {
      gap = T.sit.behind;
      if (out > T.sit.tuck) out = T.sit.tuck;
    }
    // and no nearer the bike than that offset allows
    mem[AD] = out - (mem[BL] * side > 0 ? T.tall * Math.abs(Math.sin(mem[BL])) : 0);
    barrier();
    // (right behind its wheel that is only once it stands: before that she would run into it at its next wobble)
    mem[GOAL_S] = Math.min(rear - gap, mem[BS] + mem[BAR] - 0.05 - T.near[5] * Math.min(Math.max(mem[BV_CALM], 0), 3) * Math.min(Math.max(2 - (2 * out) / T.sit.side, 0), 1));
    mem[GOAL_D] = side * out;
    if (goal !== FOLLOW) offLip();
  }

  // One step of her motion, mem[H] s long, with the bike at mem[BS].
  function advance() {
    const h = mem[H];
    mem[CLOCK] += h;
    mem[MODE_T] += h;
    mem[LANDED] += h;
    mem[EVENT_T] += h;
    const vB = mem[BV];

    if (leaping) {
      // in the air: nothing to push against
      mem[L_T] += h;
      mem[AT] = mem[S];
      sample(PSI);
      mem[S] += (mem[V] * h) / (1 + mem[KAPPA] * mem[D]);
      mem[TRAVEL] += mem[V] * h;
      const u = Math.min(mem[L_T] / mem[L_TIME], 1);
      const ph = mem[L_PH0] + mem[L_DPH] * u;
      mem[PHASE] = ph - Math.floor(ph);
      mem[Y] = mem[L_Y0] + mem[L_VY] * mem[L_T] - 0.5 * G * mem[L_T] * mem[L_T];
      if (u >= 1) {
        leaping = false;
        mem[LANDED] = 0;
        mem[JOY] = 1;
        setMode(mem[V] >= T.gait[5] ? GALLOP : TROT);
      }
      return;
    }

    aim();
    const xr = mem[S] - mem[BS];
    const lean = mem[BL];
    // to the other side of the bike she goes round behind it
    if (mem[GOAL_D] * mem[D] < 0 && mem[GOAL_S] > mem[BS] + BEHIND) mem[GOAL_S] = mem[BS] + BEHIND;

    // ---- across the trail: the lane over the stretch she is about to run, the points to avoid, then the bike
    const reach = 0.5 + 0.7 * Math.abs(mem[V]);
    let laneL = 1e9;
    let laneR = 1e9;
    for (let k = 0; k <= 4; k++) {
      mem[AT] = mem[S] + 0.25 * k * reach;
      lanes();
      if (mem[LANE_L] < laneL) laneL = mem[LANE_L];
      if (mem[LANE_R] < laneR) laneR = mem[LANE_R];
    }
    let goalD = Math.min(Math.max(mem[GOAL_D], -laneL), laneR);
    let urgent = false;
    let safe = 1e9; // the speed that still stops her short of what she cannot pass
    let floor = -1e9; // the speed that keeps her ahead of what comes up behind her
    for (let k = 0; k < AVOID; k++) {
      const r = spots[k * 5 + 2];
      if (!(r > 0)) continue;
      // where it is as the step begins: it was located where it is at the end of the frame
      const sC = spots[k * 5] - spots[k * 5 + 3] * mem[LEFT];
      const dC = spots[k * 5 + 1];
      const a = mem[S] - REAR;
      const b = mem[S] + FRONT;
      const g = a > sC ? a - sC : b < sC ? sC - b : 0;
      // she starts round it early enough to be past its edge when she gets there
      const ahead = b < sC ? Math.max(sC - b - T.swerve[4] * Math.max(mem[V] - spots[k * 5 + 3], 0), 0) : g;
      if (ahead >= r) continue;
      // a place inside the circle of a point that rides along is no place: she takes the nearest one ahead of it or behind it
      const wide = Math.abs(goalD - dC);
      if (wide < r && Math.abs(vB - spots[k * 5 + 3]) < 1) {
        const reach = Math.sqrt(r * r - wide * wide);
        if (mem[GOAL_S] > sC - reach - FRONT && mem[GOAL_S] < sC + reach + REAR) mem[GOAL_S] = mem[S] >= sC ? sC + reach + REAR : sC - reach - FRONT;
      }
      // past it on the side she is on, where the lane has the room
      const out = (ahead > 0 ? Math.sqrt(r * r - ahead * ahead) : r) + 0.03;
      if (Math.abs(goalD - dC) >= out) continue;
      const off = Math.abs(mem[D] - dC);
      const dir = mem[D] >= dC ? 1 : -1;
      let pass = dC + dir * out;
      if (pass > laneR || pass < -laneL) {
        // the other side where the lane has the room, else as far out on her own side as it lets her
        const other = dC - dir * out;
        pass = other <= laneR && other >= -laneL ? other : Math.min(Math.max(pass, -laneL), laneR);
      }
      goalD = pass;
      if (g < r && off < out) urgent = true;
      if (off >= r) continue;
      // until she is past its edge she stays behind it, or ahead of it when it comes up from behind
      const chord = Math.sqrt(r * r - off * off);
      if (mem[S] < sC) {
        const lim = sC - chord - b;
        const most = spots[k * 5 + 3] + (lim > 0 ? Math.min(6 * lim, Math.sqrt(2 * T.hard * lim)) : Math.max(6 * lim, -T.back[0]));
        if (most < safe) safe = most;
      } else {
        const lim = a - sC - chord;
        const least = spots[k * 5 + 3] - (lim > 0 ? Math.min(6 * lim, Math.sqrt(2 * T.brake * lim)) : Math.max(6 * lim, -2));
        if (least > floor) floor = least;
      }
    }
    // the bike: beside it she keeps her distance, on the side she is on
    const mine = mem[D] > 0.02 ? 1 : mem[D] < -0.02 ? -1 : mem[SIDE];
    const low = lean * mine > 0 ? T.tall * Math.abs(Math.sin(lean)) : 0;
    mem[AT] = xr;
    beside();
    if (mem[NEED] > 0 && Math.abs(goalD) < mem[NEED] + low) {
      goalD = mine * (mem[NEED] + low);
      if (Math.abs(mem[D]) < mem[NEED] + low - 0.03) urgent = true;
    }
    // and from behind she comes no closer than her offset allows
    mem[AD] = Math.abs(mem[D]) - low;
    barrier();
    if (mem[BAR] < 1e8 && xr < mem[BAR] + 1) {
      const lim = mem[BAR] - xr;
      const most = mem[BV] + (lim > 0 ? Math.min(6 * lim, Math.sqrt(2 * T.hard * lim)) : Math.max(6 * lim, -T.back[0]));
      if (most < safe) safe = most;
    }

    const rising = mem[RISE] > 0;
    if (rising) mem[RISE] -= h;
    const sat = mode === SIT;
    const sw = T.swerve;
    // (what is sideways goes by the way she faces: turned across the trail she walks over it forward, and does not shuffle)
    const cos = Math.cos(mem[YAW]);
    const sin = goalD > mem[D] ? Math.sin(mem[YAW]) : -Math.sin(mem[YAW]);
    const going = Math.max(Math.abs(mem[V]), mem[V] * cos - mem[VD] * Math.sin(mem[YAW]));
    const turned = cos + T.aside[0] * sin;
    const faced = turned > 0.05 ? (mem[V] * (T.aside[0] * cos - sin) + T.aside[1]) / turned : 1e9;
    const vdMost = urgent ? sw[2] : Math.min(sw[0], T.drift[0] * Math.abs(mem[V]) + T.drift[1], Math.max(T.aside[0] * Math.abs(mem[V]) + T.aside[1], faced));
    const vdWant = sat || rising ? 0 : Math.min(Math.max((goalD - mem[D]) * T.drift[2] * (urgent ? 2.5 : 1), -vdMost), vdMost);
    // moving across faster than she can stop on her line at the easy rate, she stops at the quick one
    const easy = Math.min(sw[1], T.aside[2] * going + T.aside[3]);
    const quick = urgent || mem[VD] * mem[VD] > 2 * easy * Math.abs(goalD - mem[D]) + 0.01;
    // (and she stops going across as she stops on the trail, or she would glide on sideways when she has no way on her any more)
    const slows = vdWant * mem[VD] < mem[VD] * mem[VD];
    const vdStep = (quick ? sw[3] : slows ? Math.max(easy, T.halt[0] + T.halt[1] * Math.abs(mem[VD])) : easy) * h;
    mem[VD] += Math.min(Math.max(vdWant - mem[VD], -vdStep), vdStep);
    if (sat || rising) mem[VD] = 0;
    mem[D] += mem[VD] * h;
    // (she faces that way until she is nearly over there, and is back in line as she comes to it)
    mem[FACE] = Math.min(Math.max(mem[VD], -T.yaw[2] * Math.abs(goalD - mem[D])), T.yaw[2] * Math.abs(goalD - mem[D]));

    // ---- along the trail
    const e = mem[GOAL_S] - mem[S];
    const closing = Math.sqrt(2 * T.ease * Math.abs(e));
    mem[BV_CALM] += (vB - mem[BV_CALM]) * (1 - Math.exp(-h / T.calm[0]));
    mem[BV_CALM] = Math.min(Math.max(mem[BV_CALM], vB - T.calm[1]), vB + T.calm[1]);
    mem[HAD] = Math.max(mem[HAD] + (mem[BV_CALM] - mem[HAD]) * (1 - Math.exp(-h / T.near[0])), mem[BV_CALM]);
    const gone = mem[HAD] > 0.1 ? 1 - Math.max(mem[BV_CALM], 0) / mem[HAD] : 1;
    mem[UP] = goal === FOLLOW ? gone : Math.max(gone, Math.min(mem[UP] + h / T.near[1], 1));
    // (near its wheel she has to, all the same, or she runs on past it)
    const room = Math.min(mem[BAR], Math.max(-AXLE - T.sit.back, mem[GOAL_S] - mem[BS])) - xr;
    const fall = T.fall[0] * Math.max(1 - Math.min(mem[HAD] - mem[BV_CALM], T.near[2]) / T.near[2], Math.min(1 - room / 0.6, 1)) + (e < -T.fall[1] ? T.fall[2] * (-e - T.fall[1]) : 0);
    let want = mem[BV_CALM] + Math.min(Math.max((event === DASH ? 2 : 1) * T.hold * e, -Math.min(closing, fall)), closing);
    if (goal === FOLLOW) want += mem[W_PACE];
    // it brakes as she comes up fast: she slows as hard as it takes not to run on past its wheel, reckoned to where they go at one speed, or to where she stands when the bike stands before that
    const quicker = mem[V] - vB;
    const left = Math.max(room, 0.05);
    const ebb = Math.max(-mem[BA], 0.1);
    const need = quicker <= 0 ? 0 : (2 * left) / quicker < vB / ebb ? (quicker * quicker) / (2 * left) + ebb : (mem[V] * mem[V]) / (2 * left + (vB * vB) / ebb);
    const rush = need > T.brake ? Math.min(need, T.hard) : 0;
    if (rush) want = Math.min(want, vB);
    // flat out only when she is far behind
    const far = Math.min(Math.max((e - T.far[0]) / (T.far[1] - T.far[0]), 0), 1);
    const most = T.run + (T.top - T.run) * far * far * (3 - 2 * far);
    if (want > most) want = most;
    // she comes up to a slow bike at a trot
    if (goal === HEEL && want > Math.max(vB + 0.8, T.heel[3])) want = Math.max(vB + 0.8, T.heel[3]);
    // she backs up out of the way of a bike that rolls back at her, and a step onto her place at a stop
    const back = vB < -0.2 ? T.back[0] : goal === FOLLOW ? 0 : T.back[1];
    if (want < -back) want = -back;
    // a lip ahead: slow enough to leap it, and once committed fast enough
    mem[AT] = mem[S];
    const next = dropAhead();
    let launch = 1e9;
    let over = false;
    if (next >= 0) {
      launch = dropS[next] - T.leap.lead[0] - T.leap.lead[1] * Math.abs(mem[V]) - mem[S];
      // her place is beyond the lip, or a bike that rides on is about to take it there
      over = mem[GOAL_S] + (goal === FOLLOW ? Math.max(vB, 0) : 0) > dropS[next] + T.leap.keep[1] - 0.01;
      if (over && launch > 0) {
        const cap = Math.sqrt(T.leap.speed * T.leap.speed + 2 * T.ease * launch);
        if (want > cap) want = cap;
      }
      if (over && launch < T.leap.commit && want < T.leap.least) want = T.leap.least;
      // short of the lip she stops well before it
      if (!over) {
        const room = dropS[next] - T.leap.keep[0] - mem[S];
        const most = room > 0 ? Math.min(6 * room, Math.sqrt(2 * T.hard * room)) : 0;
        if (most < safe) safe = most;
      }
    }
    // never back over a lip
    if (want < 0) for (let i = 0; i < dropS.length; i++) if (dropS[i] <= mem[S] && dropS[i] > mem[S] - T.leap.keep[1] - 0.3) want = 0;
    if (want < floor) want = floor;
    // what she cannot pass
    let hard = false;
    if (want > safe) {
      want = safe;
      hard = mem[V] - safe > 0.3;
    }
    if (sat || (rising && want < 0)) want = 0;
    // (getting up she gives up speed as gently as she gathers it: the place she runs to is not the one she sat at)
    // (beside a bike that hardly moves she sets off as she stops, step by step: how near it lets her come changes with every wobble of it)
    const step = T.halt[0] + T.halt[1] * Math.abs(mem[V]);
    const up = (rising ? T.sit.push : goal === FOLLOW || want === floor ? T.accel : Math.min(step, T.accel)) * h;
    const had = mem[V];
    const down = (hard ? T.hard : rising ? T.sit.push : rush || (want < safe ? Math.min(step, T.brake) : T.brake)) * h;
    mem[V] += Math.min(Math.max(want - mem[V], -down), up);
    const ebbs = Math.max((had - mem[V]) / h, 0);
    mem[EBB] += (ebbs - mem[EBB]) * (1 - Math.exp(-h / T.sees[ebbs > mem[EBB] ? 3 : 4]));
    // she comes to rest on her place and does not creep onto it
    if (goal !== FOLLOW && Math.abs(vB) < T.sit.still && Math.abs(mem[V]) < 0.1 && Math.abs(e) < T.sit.spot[0]) mem[V] = 0;
    const before = mem[S];
    mem[AT] = mem[S];
    sample(PSI);
    mem[S] += (mem[V] * h) / (1 + mem[KAPPA] * mem[D]);

    // ---- stride: the phase goes with the ground she covers
    mem[AT] = mem[S];
    mem[AD] = mem[D];
    read();
    const run = Math.sqrt(mem[V] * mem[V] + mem[VD] * mem[VD]) * h * Math.sqrt(1 + mem[GS] * mem[GS]);
    stride();
    let lag = T.stride.time;
    // her strides are measured to the launch from as far back as she needs for them, when the bike will have taken her place past the lip by then
    const soon = next >= 0 && mem[GOAL_S] + (goal === FOLLOW ? Math.max(vB, 0) * Math.max(1, (T.leap.lock * mem[WANT]) / Math.max(mem[V], 1)) : 0) > dropS[next] + T.leap.keep[1] - 0.01;
    if (soon && launch > 0.05 && launch < T.leap.lock * mem[WANT] && mem[V] > 0) {
      // trimmed over the last strides, so the hind paws push off at the launch; never quicker than a gallop goes
      const ph0 = T.leap.phase[0];
      const t = T.stride;
      const vNow = Math.abs(mem[V]);
      // how many strides of her usual length the way to the launch is, at the speeds she will have on it: she slows for the lip
      let usual = 0;
      for (let k = 0; k < 6; k++) {
        const vAt = Math.min(vNow, Math.sqrt(T.leap.speed * T.leap.speed + (2 * T.ease * launch * (k + 0.5)) / 6));
        usual += launch / 6 / (mode === TROT ? t.trot[0] + t.trot[1] * vAt : mode === WALK ? Math.min(t.walk[0] + t.walk[1] * vAt, t.walk[2]) : Math.max(vAt / t.gallop[2], t.gallop[0] + t.gallop[1] * vAt));
      }
      const least = Math.max(T.leap.trim[0], vNow / t.gallop[2] / mem[WANT]);
      // the strides still to run are counted once and kept: counted at every step, the count flips where it is near a half and she gets nowhere
      let left = mem[L_AT] - mem[COUNT];
      if (!(mem[L_AT] > 0) || left < 0.05 || left > T.leap.lock + 2) {
        left = Math.round(mem[PHASE] + usual - ph0) + ph0 - mem[PHASE];
        if (left < 0.05) left += 1;
        mem[L_AT] = mem[COUNT] + left;
      }
      // a stride fewer or more when the strides she can take no longer fit, and the other count fits better
      const most = T.leap.trim[1];
      const share = usual / left;
      if (share < least && left > 1.05 && usual / (left - 1) - most < least - share) {
        left -= 1;
        mem[L_AT] -= 1;
      } else if (share > most && least - usual / (left + 1) < share - most) {
        left += 1;
        mem[L_AT] += 1;
      }
      mem[WANT] *= Math.min(Math.max(usual / left, least), most);
      lag = T.leap.trim[2];
    } else mem[L_AT] = 0;
    mem[STRIDE] += (mem[WANT] - mem[STRIDE]) * (1 - Math.exp(-h / lag));
    // each stride has its own length, but not the ones she measures to a lip
    mem[FREE] += ((lag === T.stride.time ? 1 : 0) - mem[FREE]) * (1 - Math.exp(-h / 0.12));
    swing();
    let turn = run / (mem[STRIDE] * mem[VARY]);
    // (while she gets up her paws step by themselves, and the phase comes round to where her walk begins)
    if (rising) {
      const round = T.sit.start - mem[PHASE];
      turn = ((round - Math.floor(round)) * h) / (mem[RISE] > 0 ? mem[RISE] + h : h);
    }
    // (it runs back only as she backs up herself: turned across the trail she walks forward, whichever way that takes her along it)
    const ph = mem[PHASE] + (mem[V] * Math.cos(mem[YAW]) < mem[VD] * Math.sin(mem[YAW]) ? -turn : turn);
    mem[PHASE] = ph - Math.floor(ph);
    mem[COUNT] += turn;
    mem[TRAVEL] += run;

    // ---- the leap begins where she crosses the launch point with her place beyond the lip
    if (next >= 0 && over && mem[V] > 0 && mem[S] >= before + launch && mem[S] < dropS[next] + 0.2) {
      takeOff();
      return;
    }

    // ---- gait, by the speed over the ground: a step across the trail is a walk too
    const v = Math.sqrt(mem[V] * mem[V] + mem[VD] * mem[VD]);
    const g = T.gait;
    if (mode === SIT) {
      const moved = Math.abs(e) > T.sit.leave[1] || Math.abs(goalD - mem[D]) > T.sit.leave[1];
      if (goal === FOLLOW || Math.abs(vB) > T.sit.leave[0] || moved) {
        setMode(STAND);
        mem[RISE] = T.sit.rise;
        mem[SETTLED] = 0;
        mem[JOY] = 1;
      }
      return;
    }
    const there = goal !== FOLLOW && Math.abs(vB) < T.sit.still && v < 0.1 && Math.abs(e) < T.sit.spot[0] && Math.abs(goalD - mem[D]) < T.sit.spot[1];
    mem[SETTLED] = there && !rising ? mem[SETTLED] + h : 0;
    if (mem[SETTLED] >= T.sit.wait) {
      setMode(SIT);
      mem[V] = 0;
      mem[VD] = 0;
      return;
    }
    let to = mode;
    // (only where the bike is slower than the gait she leaves: behind one that goes on at a trot she would walk a step and trot again)
    const hurry = Math.max(mem[EBB] - T.sees[0], 0), toWalk = vB < g[3] ? T.sees[1] * hurry : 0, toTrot = vB < g[5] ? T.sees[2] * hurry : 0;
    if (mode === STAND) to = v > g[0] && !rising ? WALK : STAND;
    else if (mode === WALK) to = v > g[2] + toWalk ? TROT : v < g[1] ? STAND : WALK;
    else if (mode === TROT) to = v > g[4] + toTrot ? GALLOP : v < g[3] + toWalk ? WALK : TROT;
    else if (mode === GALLOP) {
      // (she breaks into a trot as she gathers, her hind paws about to come down: with her hind end still in the air she would stand on one fore leg, her rump thrown up)
      const f = T.falls, at = mem[PHASE] - Math.floor(mem[PHASE]), now = f[0] > f[1] ? at >= f[0] || at <= f[1] : at >= f[0] && at <= f[1];
      to = v < g[5] + toTrot - (now ? 0 : f[2]) ? TROT : GALLOP;
    }
    // from a slow gait straight into a gallop when she wants much more speed than she has
    if (goal === FOLLOW && !rising && to !== GALLOP && mode !== GALLOP && want >= g[4] && want - v > T.burst && v > g[0]) to = GALLOP;
    if (to !== mode && (mem[MODE_T] >= T.dwell || mode === STAND || to === STAND)) setMode(to);
  }

  // The launch: the arc from her speed, the slope she leaves and a hop, down to where it meets the ground again.
  function takeOff() {
    if (mem[V] < T.leap.least) mem[V] = T.leap.least;
    mem[VD] = 0;
    mem[AT] = mem[S];
    mem[AD] = mem[D];
    read();
    const y0 = mem[GY];
    const vy = mem[V] * Math.tan(mem[SLOPE]) + T.leap.hop;
    sample(PSI);
    const rate = mem[V] / (1 + mem[KAPPA] * mem[D]);
    // 20 ms at a time along the arc until it is under the ground, then between the last two points
    let t = 0;
    let gapLast = 0;
    let peak = 0;
    let time = 1.5;
    for (let i = 1; i <= 75; i++) {
      t = 0.02 * i;
      mem[AT] = mem[S] + rate * t;
      read();
      const over = y0 + vy * t - 0.5 * G * t * t - mem[GY];
      if (over <= 0 && i > 2) {
        time = gapLast - over > 0 ? t - 0.02 + (0.02 * gapLast) / (gapLast - over) : t;
        break;
      }
      if (over > peak) peak = over;
      gapLast = over > 0 ? over : 0;
    }
    leaping = true;
    setMode(LEAP);
    mem[L_T] = 0;
    mem[L_TIME] = time;
    mem[L_Y0] = y0;
    mem[L_VY] = vy;
    mem[L_PEAK] = peak;
    mem[L_PH0] = mem[PHASE];
    // on to the landing phase, the next time it comes round
    let turn = T.leap.phase[1] - mem[PHASE];
    turn -= Math.floor(turn);
    mem[L_DPH] = turn < 0.08 ? turn + 1 : turn;
    mem[Y] = y0;
    mem[JOY] = 1;
    const jump = state.leap;
    mem[AT] = mem[S];
    world();
    jump.from[0] = mem[X];
    jump.from[1] = y0;
    jump.from[2] = mem[Z];
    mem[AT] = mem[S] + rate * time;
    read();
    const landing = mem[GY];
    world();
    jump.to[0] = mem[X];
    jump.to[1] = landing;
    jump.to[2] = mem[Z];
    jump.time = time;
    jump.apex = vy > 0 ? (vy * vy) / (2 * G) : 0;
    jump.drop = y0 - landing;
    jump.length = Math.hypot(jump.to[0] - jump.from[0], jump.to[2] - jump.from[2]);
    jump.peak = peak;
    jump.count++;
  }

  // The point of the course at mem[AT] along and mem[AD] to the right, into mem[X], mem[Z]; the course there stays in mem[PSI] on.
  function world() {
    sample(PSI);
    mem[X] = mem[CX] + mem[AD] * Math.sin(mem[PSI]);
    mem[Z] = mem[CZ] + mem[AD] * Math.cos(mem[PSI]);
  }

  // Which side of the bike the first point to avoid, the active camera, is on: 1 right, -1 left, 0 without one or with it on the line.
  function cameraSide() {
    if (!(avoid[3] > 0)) return 0;
    mem[AT] = mem[BS];
    sample(B_PSI);
    const off = (avoid[0] - mem[B_X]) * Math.sin(mem[B_PSI]) + (avoid[2] - mem[B_Z]) * Math.cos(mem[B_PSI]);
    return off > 0.4 ? 1 : off < -0.4 ? -1 : 0;
  }

  // Puts her where she belongs with the bike as it is: sitting at its rear wheel when it stands, in her slot at its speed when it rides.
  function put(bike) {
    const sB = +bike.s;
    const vB = +bike.speed || 0;
    if (!(sB - sB === 0)) return;
    phase = bike.phase || 'riding';
    mem[BS] = sB;
    mem[BS_LAST] = sB;
    mem[BV] = vB;
    mem[BV_CALM] = vB;
    mem[BA] = 0;
    mem[EBB] = 0;
    mem[BL] = +bike.lean || 0;
    const crashed = phase === 'tumbling' || phase === 'fading';
    const still = Math.abs(vB) < T.heel[0] || phase === 'settling' || phase === 'finished';
    goal = crashed ? WAIT : still ? HEEL : FOLLOW;
    mem[HAD] = vB;
    mem[UP] = goal === FOLLOW ? 0 : 1;
    forced = mem[SLOT_SIDE] !== 0 && !wander;
    const camera = cameraSide();
    if (goal !== FOLLOW && camera !== 0) mem[SIDE] = camera;
    else if (mem[SLOT_SIDE] !== 0) mem[SIDE] = mem[SLOT_SIDE] < 0 ? -1 : 1;
    leaping = false;
    sprinting = false;
    event = 0;
    vary();
    mem[S] = sB - AXLE - mem[SLOT_GAP];
    aim();
    mem[S] = mem[GOAL_S];
    mem[AT] = mem[S];
    lanes();
    mem[D] = Math.min(Math.max(mem[GOAL_D], -mem[LANE_L]), mem[LANE_R]);
    mem[VD] = 0;
    mem[V] = goal === FOLLOW ? Math.min(Math.max(vB, 0), T.top) : 0;
    mem[RISE] = 0;
    mem[SETTLED] = 0;
    mem[LANDED] = 99;
    last = STAND;
    mode = goal !== FOLLOW ? SIT : mem[V] > T.gait[4] ? GALLOP : mem[V] > T.gait[2] ? TROT : mem[V] > T.gait[0] ? WALK : STAND;
    mem[MODE_T] = 0;
    stride();
    mem[STRIDE] = mem[WANT];
    mem[FREE] = 1;
    swing();
    // (which leaves mem[AT] elsewhere)
    mem[AT] = mem[S];
    mem[AD] = mem[D];
    read();
    mem[Y] = mem[GY];
    mem[SLOPE] = mem[GF] ? 0 : Math.atan(mem[GS]);
    mem[BANK] = Math.atan(mem[GD]);
    sample(PSI);
    mem[YAW] = 0;
    mem[HEAD] = mem[PSI];
    mem[LAST_HEAD] = mem[PSI];
    mem[LAST_SPEED] = mem[V];
    mem[TURN] = 0;
    mem[JOY] = 0.6;
    placed = true;
    state.placed++;
    state.leap.on = false;
    mem[DT] = 0;
    fill();
  }

  // What the frame gives to the outside, from the numbers above; mem[DT]: the s this frame took.
  function fill() {
    const dt = mem[DT];
    mem[AT] = mem[S];
    mem[AD] = mem[D];
    world();
    read();
    const blend = dt > 0 ? 1 - Math.exp(-dt / 0.08) : 0;
    // the slope she runs on is that between the ground under her fore paws and under her hind paws, not that of the one spot between them: a plank or a ridge there would pitch her about.
    // (Not with the face of a step between the two: her paws take that one by one)
    if (!leaping) {
      let face = false;
      for (let i = 0; i < faces.length; i++) if (faces[i] > mem[S] - T.stands && faces[i] <= mem[S] + T.stands) face = true;
      if (!face) {
        const gy = mem[GY], gd = mem[GD];
        mem[AT] = mem[S] + T.stands;
        read();
        const ahead = mem[GY];
        mem[AT] = mem[S] - T.stands;
        read();
        mem[SLOPE] += (Math.atan((ahead - mem[GY]) / (2 * T.stands)) - mem[SLOPE]) * blend;
        mem[AT] = mem[S];
        mem[GY] = gy;
        mem[GD] = gd;
      }
    }
    if (!leaping) mem[BANK] += (Math.atan(mem[GD]) - mem[BANK]) * blend;
    if (!leaping) mem[Y] = mem[GY];
    // she faces the way she moves; standing, the way the trail runs
    const along = Math.abs(mem[V]) * (1 + mem[KAPPA] * mem[D]);
    mem[YAW] += (-Math.atan(mem[FACE] / Math.max(along, T.yaw[0])) - mem[YAW]) * (dt > 0 ? 1 - Math.exp(-dt / T.yaw[1]) : 0);
    mem[HEAD] = mem[PSI] + mem[YAW];
    // (her way forward, by where she faces: she crosses the trail forward wherever that takes her along it, and a step aside is neither forward nor back)
    const speed = mem[V] * Math.cos(mem[YAW]) - mem[VD] * Math.sin(mem[YAW]);
    if (dt > 0) {
      state.accel = (speed - mem[LAST_SPEED]) / dt;
      mem[TURN] += ((mem[HEAD] - mem[LAST_HEAD]) / dt - mem[TURN]) * (1 - Math.exp(-dt / 0.1));
    }
    mem[LAST_SPEED] = speed;
    mem[LAST_HEAD] = mem[HEAD];
    state.s = mem[S];
    state.d = mem[D];
    state.x = mem[X];
    state.y = mem[Y];
    state.z = mem[Z];
    state.ground = mem[GY];
    state.heading = mem[HEAD];
    state.speed = speed;
    state.turn = mem[TURN];
    state.mode = MODES[mode];
    state.last = MODES[last];
    state.modeTime = mem[MODE_T];
    state.goal = GOALS[goal];
    state.phase = mem[PHASE];
    state.stride = mem[STRIDE] * mem[VARY];
    state.cadence = Math.sqrt(mem[V] * mem[V] + mem[VD] * mem[VD]) / state.stride; // (as her phase runs: a step aside is a step)
    state.strides = mem[COUNT];
    state.lookSide = mem[LOOK_SIDE];
    state.travel = mem[TRAVEL];
    state.slope = mem[SLOPE];
    state.bank = mem[BANK];
    state.gap = mem[BS] - AXLE - mem[S];
    state.side = mem[SIDE];
    state.landed = mem[LANDED];
    const jump = state.leap;
    jump.on = leaping;
    if (leaping) {
      jump.t = mem[L_T];
      jump.u = Math.min(mem[L_T] / mem[L_TIME], 1);
    }
    const u = Math.min(Math.max((mem[S] - S0) / CELL, 0), LANES);
    const i = Math.floor(u);
    state.rough = lanesT.rough[i] + (lanesT.rough[i + 1] - lanesT.rough[i]) * (u - i);
    state.surface = lanesT.surfaces[lanesT.surface[Math.round(u)]];
    state.event = EVENTS[event];
    state.eventTime = event ? mem[EVENT_T] : 0;

    // where she looks: the bike, the rider's head, the camera, down the trail ahead of her, or the woods beside it
    state.lookAt = LOOKS[look];
    const eye = state.look;
    if (look === CAMERA && avoid[3] > 0) {
      eye[0] = avoid[0];
      eye[1] = avoid[1];
      eye[2] = avoid[2];
    } else if (look === AHEAD || look === ASIDE) {
      const at = look === AHEAD ? T.look.ahead : T.look.aside;
      mem[AT] = mem[S] + at[0];
      sample(B_PSI);
      mem[AD] = mem[D] + at[1] * mem[LOOK_SIDE];
      read();
      eye[0] = mem[B_X] + mem[AD] * Math.sin(mem[B_PSI]);
      eye[1] = mem[GY] + at[2];
      eye[2] = mem[B_Z] + mem[AD] * Math.cos(mem[B_PSI]);
    } else {
      const at = look === RIDER ? T.look.rider : T.look.bike;
      mem[AT] = mem[BS] + at[0];
      sample(B_PSI);
      mem[AD] = 0;
      read();
      eye[0] = mem[B_X];
      eye[1] = mem[GY] + at[1];
      eye[2] = mem[B_Z];
    }

    // how happy she shows: more with speed, most at a start, a leap, a sprint and when the bike has just stopped
    const joy = goal === FOLLOW ? 0.5 + 0.3 * Math.min(Math.abs(speed) / T.run, 1) : goal === WAIT ? 0.75 : 0.6;
    const high = event === BOUND || event === SPRINT || event === DASH || event === GRIN ? 1 : joy;
    mem[JOY] += (high - mem[JOY]) * (dt > 0 ? 1 - Math.exp(-dt / (high > mem[JOY] ? 0.15 : 1.2)) : 0);
    state.excitement = mem[JOY];
  }

  // Her glances, her changes of side and her happy moments, from her own clock and the seed.
  function whims() {
    const vB = mem[BV];
    const now = mem[CLOCK];
    const moving = goal === FOLLOW && !leaping;
    // the side: the scene's, the camera's at a stop, else her own now and then
    if (forced) mem[SIDE] = mem[SLOT_SIDE] < 0 ? -1 : 1;
    else if (moving && mem[UP] < T.near[3] && now >= mem[WANDER_AT]) {
      mem[WANDER_AT] = now + T.wander[0] + (T.wander[1] - T.wander[0]) * rnd();
      mem[AT] = mem[S];
      lanes();
      const other = mem[SIDE] > 0 ? mem[WIDE_L] : mem[WIDE_R];
      // she crosses behind the bike, where the trail stays wide enough on the other side
      if (other >= T.side && !sprinting) mem[SIDE] = -mem[SIDE];
    }
    // the look: each lasts its own time, and the next is drawn by how likely it is
    const seen = avoid[3] > 0;
    const cx = avoid[0] - state.x, cz = avoid[2] - state.z;
    const back = !moving && seen && cx * Math.cos(state.heading) - cz * Math.sin(state.heading) < -T.look.back * Math.sqrt(cx * cx + cz * cz);
    if (event === GLANCE) look = CAMERA;
    else if (event !== GRIN && (now >= mem[LOOK_AT] || (look === CAMERA && !seen))) {
      const t = moving ? T.look.run : T.look.stop;
      let sum = 0;
      for (let i = 0; i < t.length; i++) if (i !== look && (i !== CAMERA || seen)) sum += row(t, i, back)[0];
      let pick = sum * eyes();
      let next = look;
      for (let i = 0; i < t.length; i++) {
        if (i === look || (i === CAMERA && !seen)) continue;
        next = i;
        pick -= row(t, i, back)[0];
        if (pick < 0) break;
      }
      look = next;
      const lasts = row(t, look, back);
      mem[LOOK_AT] = now + lasts[1] + (lasts[2] - lasts[1]) * eyes();
      if (look === ASIDE) mem[LOOK_SIDE] = (eyes() < T.look.own ? 1 : -1) * mem[SIDE];
    }
    // a happy moment ends, or the next one begins
    const J = T.joy;
    const resting = mode === SIT && mem[MODE_T] > 1.5;
    mem[AT] = mem[S];
    const near = dropAhead();
    const clear = moving && mem[V] >= J.from && mem[UP] < T.near[3] && mem[BA] > -T.heel[2] && !(near >= 0 && dropS[near] - mem[S] < 30);
    const rush = mem[RUSH] > 0 && mem[RUSHED] === 0;
    mem[RUSHED] = mem[RUSH];
    if (event) {
      const lasts = event === BOUND ? J.bound : event === GLANCE ? J.glance : event === SPRINT ? J.sprint : event === DASH ? J.dash : event === SHAKE ? J.shake : J.grin;
      // beside a bike that tips into a bend is no place to be: she drops back behind it
      if (mem[EVENT_T] >= lasts || !(moving || ((event === SHAKE || event === GRIN) && mode === SIT)) || (event === SPRINT && Math.abs(mem[BL]) > T.joy.lean)) {
        if (event === GLANCE || event === GRIN) mem[LOOK_AT] = now;
        // the rush back up to her place is not one of her moments: the next of those comes when it was due
        if (event !== DASH) mem[EVENT_AT] = now + (moving ? J.every[0] + (J.every[1] - J.every[0]) * rnd() : J.rest[0] + (J.rest[1] - J.rest[0]) * rnd());
        event = 0;
        sprinting = false;
      }
    } else if (rush && clear && state.rough < 0.3) {
      event = DASH;
      mem[EVENT_T] = 0;
    } else if (now >= mem[EVENT_AT]) {
      const pick = rnd();
      mem[AT] = mem[S];
      lanes();
      const wide = mem[SIDE] < 0 ? mem[WIDE_L] : mem[WIDE_R];
      const calm = clear && state.rough < 0.05 && Math.abs(mem[BL]) < 0.12;
      let next = 0;
      if (resting) next = pick < 0.5 ? GRIN : pick < 0.62 ? SHAKE : 0;
      else if (calm && pick < 0.28) next = BOUND;
      else if (calm && pick < 0.46) next = GRIN;
      else if (calm && pick < 0.58) next = mem[V] < J.calm ? SHAKE : BOUND;
      else if (calm && pick < 0.74) next = seen ? GLANCE : GRIN;
      else if (calm && wide >= T.sit.side && vB < T.run - 1) next = SPRINT;
      if (next) {
        event = next;
        mem[EVENT_T] = 0;
        sprinting = next === SPRINT;
        if (next === GRIN) {
          // up at the rider, or back at whoever watches
          look = seen && !back && eyes() < (moving ? 0.3 : 0.5) ? CAMERA : RIDER;
          mem[LOOK_AT] = now + J.grin;
        }
      } else mem[EVENT_AT] = now + J.retry[0] + (J.retry[1] - J.retry[0]) * rnd();
    }
  }

  // dt: s of the sim this frame (0 while paused). bike: { s, speed, phase, lean, air }, see the contract. Returns state, the same object every frame.
  function update(dt, bike) {
    const sB = +bike.s;
    const vB = +bike.speed;
    // a bike whose state is not finite leaves her where she is
    if (!(sB - sB === 0 && vB - vB === 0)) return state;
    const now = bike.phase || 'riding';
    const moved = Math.abs(sB - mem[BS_LAST]);
    if (!placed || moved > T.jump || (now === 'settling' && phase !== 'settling' && moved > 1)) {
      put(bike);
      return state;
    }
    const step = dt > 0 ? Math.min(dt, LONGEST) : 0;
    mem[DT] = step;
    const lean = +bike.lean;
    mem[BL] = lean - lean === 0 ? lean : 0;
    if (step > 0) mem[BA] += ((vB - mem[BV]) / step - mem[BA]) * (1 - Math.exp(-step / 0.25));
    mem[BV] = vB;
    phase = now;
    // what she is doing about the bike
    // a bike that fades out after a stall has not crashed: she stays where she sat
    const crashed = now === 'tumbling' || (now === 'fading' && goal === WAIT);
    const still = now === 'settling' || now === 'finished' || now === 'fading';
    const was = goal;
    if (crashed) goal = WAIT;
    else if (still) goal = HEEL;
    else if (goal === WAIT) goal = Math.abs(vB) < T.heel[0] ? HEEL : FOLLOW;
    else if (goal === HEEL) {
      if (vB > T.heel[1] || (vB > 0.5 && mem[BA] > T.heel[2])) goal = FOLLOW;
    } else if (Math.abs(vB) < T.heel[0] && mem[BA] < 0.5 * T.heel[2]) goal = HEEL;
    if (goal !== was) {
      sprinting = false;
      if (goal === HEEL) {
        // at a stop she sits on the side the camera is on, when she comes to a stand far enough back to get round the bike to it; else on the side she is on
        const camera = cameraSide();
        const halt = mem[S] + (mem[V] * mem[V]) / (2 * T.brake);
        if (camera !== 0) mem[SIDE] = halt - sB < BEHIND + 0.4 ? camera : mem[D] < 0 ? -1 : 1;
      } else if (goal === WAIT && Math.abs(mem[BL]) > 0.3) mem[SIDE] = mem[BL] > 0 ? -1 : 1;
      if (was !== FOLLOW && goal === FOLLOW) {
        mem[JOY] = 1;
        mem[HAD] = T.heel[1]; // (it sets off: she drops back to her slot as it gathers speed, and takes no step back for it)
      }
    } else if (goal === FOLLOW && mem[UP] > T.near[3] && mem[BA] > -T.near[4]) {
      // (it is about to stop: she goes over there while she still has way on her, for it is a long walk round at a stand)
      const camera = cameraSide();
      if (camera !== 0 && mem[S] - sB < BEHIND) mem[SIDE] = camera;
    }
    // too far from her place to run to it: she is put there, as after a respawn
    mem[BS] = sB;
    aim();
    if (Math.abs(mem[GOAL_S] - mem[S]) > T.jump) {
      put(bike);
      return state;
    }
    if (step > 0) {
      vary();
      whims();
      locate();
      const n = Math.max(1, Math.ceil(step / T.step - 1e-9));
      mem[H] = step / n;
      const from = mem[BS_LAST];
      for (let k = 0; k < n; k++) {
        // where the bike is as the step begins: her place and its place are compared at the same moment
        mem[BS] = from + ((sB - from) * k) / n;
        mem[LEFT] = (n - k) * mem[H];
        advance();
      }
    }
    mem[BS] = sB;
    mem[BS_LAST] = sB;
    fill();
    return state;
  }

  // gap: m from the rear axle back to her (under about 1.3 she is beside the bike, and falls in behind it where the lane is narrow);
  // side: m off the centre line, positive to the right, negative to the left; wander: true lets her change sides now and then, false keeps the side given.
  function setSlot({ gap = T.gap, side = T.side, wander: free = true } = {}) {
    mem[SLOT_GAP] = Math.min(Math.max(+gap || 0, -0.5), 8);
    mem[SLOT_SIDE] = Math.min(Math.max(+side || 0, -T.lane), T.lane);
    wander = !!free;
    forced = !wander && mem[SLOT_SIDE] !== 0;
    if (forced) mem[SIDE] = mem[SLOT_SIDE] < 0 ? -1 : 1;
  }

  // Point i to keep clear of: x, y, z in the world and the radius in m; a radius of 0 takes it away. Point 0 is the active camera.
  function setAvoid(i, x, y, z, r) {
    const o = (i | 0) * 4;
    if (!(o >= 0 && o < avoid.length)) return;
    avoid[o] = x;
    avoid[o + 1] = y;
    avoid[o + 2] = z;
    avoid[o + 3] = r > 0 ? r : 0;
  }

  // A new run: her clock and her seed start again, and she is put by the bike.
  function reset(bike) {
    rnd = lcg(seed);
    eyes = lcg(seed + 2);
    mem.fill(0);
    setSlot({ gap: T.gap, side: T.side, wander: true });
    mem[SIDE] = rnd() < 0.5 ? -1 : 1;
    mem[WANDER_AT] = T.wander[0] + (T.wander[1] - T.wander[0]) * rnd();
    mem[EVENT_AT] = T.joy.every[0] + (T.joy.every[1] - T.joy.every[0]) * rnd();
    mem[LOOK_AT] = T.look.stop[RIDER][1];
    mem[STRIDE] = T.stride.walk[0];
    mem[VARY] = 1;
    mem[FREE] = 1;
    mem[LOOK_SIDE] = mem[SIDE];
    look = RIDER;
    event = 0;
    placed = false;
    state.leap.count = 0;
    state.placed = 0;
    if (bike) put(bike);
  }

  // The drawn surface under a paw at s along the trail and d to the right of it: out[0] the height, out[1] its rise per m along the trail, out[2] per m to the right.
  // With the roots, rocks and the log where the tyres cross them, which the ground under her body leaves out; what they do further out is not known here.
  function surface(s, d, out) {
    mem[AT] = s;
    mem[AD] = d;
    read();
    out[0] = mem[GY];
    out[1] = mem[GS];
    out[2] = mem[GD];
    const a = d < 0 ? -d : d;
    if (a < BAND[1]) {
      const u = Math.min(Math.max((s - S0) / ROW, 0), rows - 1.000001) * SUB;
      const i = Math.floor(u);
      const fade = a <= BAND[0] ? 1 : (BAND[1] - a) / (BAND[1] - BAND[0]);
      out[0] += (bump[i] + (bump[i + 1] - bump[i]) * (u - i)) * fade;
      out[1] += (((bump[i + 1] - bump[i]) * SUB) / ROW) * fade;
    }
    return out;
  }

  // Fills the cached ground for the whole course in small pieces, for a loading screen; without it a row is filled when she first comes to it.
  function* prepare(slice = 400) {
    for (let k = 0; k < rows; k++) {
      if (!filled[k]) fillRow(k);
      if (k % slice === slice - 1) yield k / rows;
    }
    yield 1;
  }

  // How far left and right of the centre line she may go at s, both positive: out[0], out[1].
  function lane(s, out) {
    mem[AT] = s;
    lanes();
    out[0] = mem[LANE_L];
    out[1] = mem[LANE_R];
    return out;
  }

  reset(null);
  return {
    state, tune: T, avoid,
    update, setSlot, setAvoid, place: put, reset, surface, lane, prepare,
  };
}

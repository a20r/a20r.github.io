// Owner: W8. Camera math for the trail: where each camera stands, where it looks and its lens for a pose on the course, and the director's table of shots by position.

import { CAMERAS, MASKS, WHEELBASE, HILL_FALL } from './course-data.js';
import { SIZE } from './dog/size.js';

const DEG = Math.PI / 180;
const STEP_RUN = 3; // m to either side of a step over which the camera rail takes its height
const TIGHT = 14; // m, bend radius from which a rail camera is fully to the outside
const SUBJECT = 0.9; // m above the rail: the middle of the bike and its rider, which the shots frame
const PORTRAIT_FRAME = 0.3; // share of the frame height, from the bottom, where the subject sits in portrait
const FAR = 10; // m from the bar camera to its target
const LANE_SLACK = 3; // m past the end of a lane where a side camera still keeps to it
const LANE_JOIN = 8; // m of riding over which a side camera held by name comes onto a lane and off it again
const BESIDE_GRID = 0.25; // m between the cached heights of the ground beside the tread
const FIXED_HOLD = 0.5; // share of the half width of the picture that a locked-off camera lets the bike run ahead of its pan
const BIKE_REACH = 1.1; // m from the middle of the bike to past the end of either tyre
const DOG_REACH = 3; // m at the most a rail camera falls back behind its place to keep Fiona in the picture
const DOG_EYE = 0.3 * SIZE; // m over the ground: her head, where a shot of her looks while no view of her is given

// Distances in m, lenses in degrees of vertical field of view, times in s; portrait: what changes when the view is taller than wide; rush: degrees the lens opens at speed
export const SHOTS = {
  // pass: a lead shot, `ahead` of the bike and `right` of the centre line, looking back at the bike and its rider coming on; it rises from `up` to `rise` above the rail by `until` m,
  // where the director cuts to `then`; at the edge of the cleared corridor: the hillside keeps no other ground free of trunks at the start
  opening: { kind: 'pass', ahead: 3.2, right: 0.65, up: 0.55, rise: 1.0, until: 12, then: 'chase', fov: 40, portrait: { fov: 52, frame: 0.38 } },
  // rail: on the centre line `back` behind the bike plus `lag` seconds of travel, `up` above the rail, `out` toward the outside of a bend; looks `ahead` of the bike, `look` above the rail
  // high enough that the trail ahead reads over the rider's shoulders
  chase: { kind: 'rail', back: 2.7, up: 1.95, out: 0.25, lag: 0.2, ahead: 3.5, look: 1.1, fov: 60, rush: 4, portrait: { back: 3.3, up: 2.2, fov: 75 } },
  chaseLow: { kind: 'rail', back: 3.1, up: 0.85, out: 0.25, lag: 0.3, ahead: 2.5, look: 0.7, fov: 60, rush: 4, portrait: { back: 3.8, up: 1.05, fov: 75 } },
  chaseHigh: { kind: 'rail', back: 4.2, up: 2.0, out: 0.25, lag: 0.3, ahead: 2.5, look: 0.9, fov: 50, rush: 4, portrait: { back: 4.9, up: 2.3, fov: 63 } },
  chaseOver: { kind: 'rail', back: 6, up: 3.2, out: 0, lag: 0.35, ahead: 1.5, look: 0.7, fov: 55, rush: 0, portrait: { back: 6.6, up: 3.5, fov: 68 } },
  // fallback: the shot used in its place where the drone is off
  // a crane under the crown base, looking down the berms past the bike: seen from above, the leaf cards of the crowns read as paper
  // roll (optional): degrees a wide picture turns, so the trail runs across it and not straight up it
  drone: { kind: 'rail', back: 9, up: 5.5, out: 0, lag: 0, ahead: 2.5, look: 1.0, fov: 50, rush: 0, fallback: 'chaseOver', portrait: { back: 9, up: 6, fov: 64 } },
  // where the orbit rig starts from when it is chosen by name, and its lens
  orbit: { kind: 'rail', back: 4.2, up: 1.9, out: 0, lag: 0, ahead: 0, look: 0.85, fov: 40, rush: 0, portrait: { back: 4.2, up: 1.9, fov: 52 } },
  // bar: `ahead` of the middle of the bike, `up` above the tread, pitched by `pitch` degrees, taking `follow` of the slope and the lean; `smooth`: the low-pass the caller gives both
  // eye: with a rider on the bike, the view from its eyes (eyeView): `pitch` degrees under where the head looks, the head's turn low-passed by `turn` s
  bar: { kind: 'bar', ahead: -0.5, up: 1.6, pitch: -13, follow: 0.3, smooth: 0.2, fov: 76, rush: 4, eye: { pitch: -8, turn: 0.15 }, portrait: { fov: 88 } },
  // wheel: `ahead` of the front axle and `out` to one side, `up` above the ground there and never under `level` above the tread; looks at a point `back` behind the axle and `look` above the tread,
  // low beside the front wheel with the rider over it in the picture; inside the cleared corridor, so no trunk can stand in it
  wheel: { kind: 'wheel', ahead: 1.5, out: 0.65, side: 1, up: 0.45, level: 0.2, back: 0.35, look: 0.85, fov: 62, rush: 0, portrait: { fov: 74, frame: 0.36 } },
  // side: `out` to one side (1 is downhill), `up` above the hillside there, level with the bike
  // 0.6 m inside the 7 m lanes, more than a trunk radius
  side: { kind: 'side', side: 1, out: 6.4, up: 1.2, ahead: 0, fov: 35, rush: 0, portrait: { fov: 47 } },
  sideUphill: { kind: 'side', side: -1, out: 6.4, up: 1.2, ahead: 0, fov: 35, rush: 0, portrait: { fov: 47 } },
  // the wide view of a crash; no lane is kept for it, so the caller pushes it out of trunks
  crash: { kind: 'side', side: 1, out: 6, up: 1.5, ahead: 0, fov: 55, rush: 0, portrait: { fov: 68 } },
};
// fixed, the locked-off cameras: the authored position `spot` and lens of course-data; pans with the bike, `lag` seconds behind it
CAMERAS.forEach((c, spot) => {
  // portrait: the bike at the top of the lower 40 percent, so a camera near the ground is tipped up into the sky 3 degrees less
  SHOTS[c.id] = { kind: 'fixed', spot, lag: 0.15, fov: c.fov, rush: 0, portrait: { fov: c.fov + 15, frame: c.frame || 0.35 } };
});
// dog: beside the rear wheel, `ahead` of the rear axle and `out` on the side Fiona does not run on, `up` above the tread; looks back at her coming on, the tyre in the edge of a wide picture
SHOTS.fiona = { kind: 'dog', ahead: 0.1, out: 0.62, up: 0.4, fov: 42, rush: 0, portrait: { fov: 54, frame: 0.42 } };
// portrait.frame: how far up the picture the subject sits in portrait, the same for every shot that does not say
for (const id in SHOTS) if (!(SHOTS[id].portrait.frame > 0)) SHOTS[id].portrait.frame = PORTRAIT_FRAME;

// With Fiona shown. slot: where she runs under a shot, `gap` m behind the rear axle and `side` m off the centre line (positive to the right; `wander` false keeps her on that side).
// The rest replaces the shot's own values: a rail camera stands back and looks down far enough to have her whole in the picture over the controls at its bottom edge,
// and at least `behind` m behind her wherever she runs; a tall picture from the side is too narrow for bike and dog, so it looks `aim` m along the trail from the bike (she is behind it) through a wider lens.
const SLOT = { gap: 1, side: 0.5, wander: true };
const WITH_DOG = {
  // by the wheel at the start she is at the edge of a tall picture: it looks `toward` her, this share of the way from the bike, through a wider lens
  opening: { slot: { gap: 1.2, side: 0.6, wander: false }, portrait: { frame: 0.44, toward: 0.5, fov: 58 } },
  chase: { slot: SLOT, back: 3.3, up: 2.3, ahead: 1.5, look: 0.6, behind: 3, portrait: { back: 3.3, up: 2.3, frame: 0.4, behind: 3 } },
  chaseLow: { slot: { gap: 1.6, side: 0.5, wander: false }, portrait: { frame: 0.36 } },
  fiona: { slot: { gap: 1.9, side: 0.5, wander: false } },
  wheel: { slot: { gap: 1.2, side: 0.7, wander: false }, portrait: { frame: 0.42 } },
  side: { slot: { gap: 1, side: 0.5, wander: false }, portrait: { aim: -0.9, fov: 66 } },
  sideUphill: { slot: { gap: 1, side: -0.5, wander: false }, portrait: { aim: -0.9, fov: 66 } },
};
// the locked-off cameras see her on their own side of the bike
CAMERAS.forEach((c) => {
  WITH_DOG[c.id] = { slot: { gap: 1.2, side: c.d < 0 ? -0.5 : 0.5, wander: false }, portrait: { aim: -0.9, fov: c.fov + 34 } };
});
// shot.dog: the shot as it is taken with her shown, whole, so the camera math reads one object; shot.slot: her slot under it
for (const id in SHOTS) {
  const shot = SHOTS[id];
  const { slot = SLOT, portrait = null, ...wide } = WITH_DOG[id] || {};
  shot.slot = slot;
  shot.dog = { ...shot, ...wide, portrait: { ...shot.portrait, ...portrait } };
}

// chase and bar: the lens opens by `rush` degrees between these speeds, and the camera shakes by up to `amplitude` m at `hz`
export const MOTION = { from: 5, to: 9, amplitude: 0.004, hz: 9 };

// where the director cuts to each moving shot, m along the course; no row is shorter than 2.5 s at cruise 9
// a third name: the shot while the rider is shown, where the eye view would show neither its hands nor the bar
// a fourth: the shot while Fiona is shown, where the picture is hers
const MOVES = [
  [-Infinity, 'opening'], [SHOTS.opening.until, 'chase'], [40, 'side'], [75, 'chaseLow'], [137, 'bar', 'chaseLow'], [190, 'drone'], [266, 'chase'], [315, 'wheel'], [338, 'chase'],
  [394, 'bar', 'chaseHigh'], [460, 'chase', '', 'fiona'], [494, 'chaseHigh'], [555, 'chase'], [600, 'sideUphill'], [638, 'chase'],
];
// rows of { from, to, shot, ridden, dog } in rising order: the shot is on from `from` up to `to`, `ridden` in its place with the rider shown, `dog` (where a row has one) with Fiona shown
export const DIRECTOR = [...MOVES.map(([from, shot, ridden, dog]) => ({ from, shot, ridden: ridden || shot, dog: dog || '' })), ...CAMERAS.map((c) => ({ from: c.from, shot: c.id, ridden: c.id, dog: '' }))]
  .sort((a, b) => a.from - b.from)
  .map((row, i, rows) => ({ from: row.from, to: i + 1 < rows.length ? rows[i + 1].from : Infinity, shot: row.shot, ridden: row.ridden, dog: row.dog }));

// Every number that passes between the functions below lives in this array: a number handed to a function or returned by one is boxed on the heap.
const mem = new Float64Array(20);
// the pose and the view, set by evaluate
const S = 0, V = 1, LEAN = 2, SLOPE = 3, ASPECT = 4, FRAME = 5;
// AT is the station sample() reads; the rest is what it finds there
const AT = 6, SX = 7, SZ = 8, PSI = 9, KAPPA = 10, RAIL = 11, TREAD = 12, GRADE = 13, BANK = 14;
// Fiona's station, NaN while no view of her is given, and the point between her eyes
const DOG_S = 15, DOG_X = 16, DOG_Y = 17, DOG_Z = 18;

function rowAt() {
  const s = mem[S];
  for (let i = DIRECTOR.length - 1; i > 0; i--) if (s >= DIRECTOR[i].from) return DIRECTOR[i];
  return DIRECTOR[0];
}

// The row of the director's table for a position.
export function directorRow(s) {
  mem[S] = s;
  return rowAt();
}

// drone false: the tier has no drone, and its fallback is named instead.
export function directorShot(s, drone = true) {
  const id = directorRow(s).shot;
  return drone ? id : withoutDrone(id);
}

export function withoutDrone(id) {
  const shot = SHOTS[id];
  return shot && shot.fallback ? shot.fallback : id;
}

// RAIL is the grade line and TREAD the ground line with rollers and the bridge deck, both with every step spread out so no camera drops with a ledge.
function sample(course) {
  const t = course.tables;
  const s = mem[AT];
  const u = Math.min(Math.max((s - course.sMin) / course.ds, 0), course.n - 1.000001);
  const i = Math.floor(u);
  const f = u - i;
  let drop = 0;
  const steps = course.steps;
  for (let k = 0; k < steps.length; k++) {
    const q = Math.min(Math.max((s - steps[k].s + STEP_RUN) / (2 * STEP_RUN), 0), 1);
    drop += steps[k].h * q * q * (3 - 2 * q);
  }
  mem[SX] = t.X[i] + (t.X[i + 1] - t.X[i]) * f;
  mem[SZ] = t.Z[i] + (t.Z[i + 1] - t.Z[i]) * f;
  mem[PSI] = t.psi[i] + (t.psi[i + 1] - t.psi[i]) * f;
  mem[KAPPA] = t.kappa[i] + (t.kappa[i + 1] - t.kappa[i]) * f;
  mem[RAIL] = t.gradeLine[i] + (t.gradeLine[i + 1] - t.gradeLine[i]) * f - drop;
  mem[TREAD] = t.smooth[i] + (t.smooth[i + 1] - t.smooth[i]) * f - drop;
  mem[GRADE] = (t.gradeLine[i] - t.gradeLine[i + 1]) / course.ds;
  mem[BANK] = t.bank[i] + (t.bank[i + 1] - t.bank[i]) * f;
}

function rail(shot, tall, course, out) {
  const view = tall ? shot.portrait : shot;
  const p = out.position;
  const q = out.target;
  mem[AT] = mem[S] - view.back - shot.lag * mem[V];
  // with Fiona behind her slot the camera falls back with her, so far and no further
  if (view.behind > 0 && mem[DOG_S] === mem[DOG_S]) mem[AT] = Math.max(Math.min(mem[AT], mem[DOG_S] - view.behind), mem[AT] - DOG_REACH);
  sample(course);
  // kappa is positive in a left bend, whose outside is the right
  const d = shot.out * Math.min(Math.max(mem[KAPPA] * TIGHT, -1), 1);
  p[0] = mem[SX] + d * Math.sin(mem[PSI]);
  p[1] = mem[RAIL] + view.up;
  p[2] = mem[SZ] + d * Math.cos(mem[PSI]);
  mem[AT] = mem[S] + shot.ahead;
  sample(course);
  q[0] = mem[SX];
  q[1] = mem[RAIL] + shot.look;
  q[2] = mem[SZ];
  out.fov = view.fov;
  // a wide picture from high over the trail turns by `roll` degrees, so the trail runs across it and not up it
  if (shot.roll && !tall) {
    const hx = q[0] - p[0];
    const hz = q[2] - p[2];
    const flat = Math.sqrt(hx * hx + hz * hz);
    if (flat > 1e-6) {
      const a = shot.roll * DEG;
      out.up[0] = (-hz / flat) * Math.sin(a);
      out.up[1] = Math.cos(a);
      out.up[2] = (hx / flat) * Math.sin(a);
    }
  }
}

function pass(shot, tall, course, out) {
  const view = tall ? shot.portrait : shot;
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  // the camera keeps its distance as the bike comes on, so the rider never runs into it nor out of the picture
  const u = Math.min(Math.max(mem[S] / shot.until, 0), 1);
  mem[AT] = Math.max(mem[S], 0) + shot.ahead;
  sample(course);
  p[0] = mem[SX] + shot.right * Math.sin(mem[PSI]);
  p[1] = mem[RAIL] + shot.up + (shot.rise - shot.up) * u * u * (3 - 2 * u);
  p[2] = mem[SZ] + shot.right * Math.cos(mem[PSI]);
  q[0] = b[0];
  q[1] = b[1];
  q[2] = b[2];
  if (view.toward > 0 && mem[DOG_S] === mem[DOG_S]) {
    q[0] += (mem[DOG_X] - q[0]) * view.toward;
    q[2] += (mem[DOG_Z] - q[2]) * view.toward;
  }
  out.fov = view.fov;
}

function bar(shot, tall, course, out) {
  const p = out.position;
  const q = out.target;
  const up = out.up;
  // a positive lean tips the top of the bike to the rider's right
  const roll = shot.follow * mem[LEAN];
  const pitch = shot.pitch * DEG + shot.follow * mem[SLOPE];
  // evaluate has just sampled the course at the bike: the camera points where the bike points
  const ch = Math.cos(mem[PSI]);
  const sh = Math.sin(mem[PSI]);
  mem[AT] = mem[S] + shot.ahead;
  sample(course);
  const across = shot.up * Math.sin(roll);
  p[0] = mem[SX] + across * sh;
  p[1] = mem[TREAD] + shot.up * Math.cos(roll);
  p[2] = mem[SZ] + across * ch;
  const level = FAR * Math.cos(pitch);
  q[0] = p[0] + level * ch;
  q[1] = p[1] + FAR * Math.sin(pitch);
  q[2] = p[2] - level * sh;
  up[0] = Math.sin(roll) * sh;
  up[1] = Math.cos(roll);
  up[2] = Math.sin(roll) * ch;
  out.fov = tall ? shot.portrait.fov : shot.fov;
}

// The rider's view, into out as evaluate fills it: from the eye point along the head's forward turned SHOTS.bar.eye.pitch degrees down about its right, with the head's up.
// eye, forward, up: world [x, y, z]; forward and up need not be of unit length nor square to each other, as low-passed axes are not.
export function eyeView(eye, forward, up, aspect, out) {
  const shot = SHOTS.bar;
  if (!out.up) out.up = [0, 1, 0];
  if (!out.subject) out.subject = [0, 0, 0];
  const p = out.position;
  const q = out.target;
  const u = out.up;
  let fl = Math.sqrt(forward[0] * forward[0] + forward[1] * forward[1] + forward[2] * forward[2]);
  if (!(fl > 1e-9)) fl = 1;
  const fx = forward[0] / fl, fy = forward[1] / fl, fz = forward[2] / fl;
  // the up square to the forward
  const along = up[0] * fx + up[1] * fy + up[2] * fz;
  let ux = up[0] - along * fx, uy = up[1] - along * fy, uz = up[2] - along * fz;
  let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
  if (!(ul > 1e-9)) {
    ux = 0;
    uy = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const a = shot.eye.pitch * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  p[0] = eye[0];
  p[1] = eye[1];
  p[2] = eye[2];
  q[0] = p[0] + FAR * (fx * c + ux * s);
  q[1] = p[1] + FAR * (fy * c + uy * s);
  q[2] = p[2] + FAR * (fz * c + uz * s);
  u[0] = ux * c - fx * s;
  u[1] = uy * c - fy * s;
  u[2] = uz * c - fz * s;
  out.subject[0] = q[0];
  out.subject[1] = q[1];
  out.subject[2] = q[2];
  out.fov = aspect < 1 ? shot.portrait.fov : shot.fov;
  out.shot = 'bar';
  return out;
}

// course -> { d, off }: the height of the ground `d` beside the centre line above the ground line, every BESIDE_GRID m from half a cell in
const besides = new WeakMap();
function besideOf(course, shot) {
  const d = shot.side * shot.out;
  let c = besides.get(course);
  if (!c || c.d !== d) {
    c = { d, off: new Float64Array(Math.ceil((course.sMax - course.sMin) / BESIDE_GRID) + 1).fill(NaN) };
    besides.set(course, c);
  }
  return c;
}
// A cell is measured the first time a camera comes by; half a cell in keeps the stations off the steps, where the ground has two heights.
const spot3 = [0, 0, 0];
function measure(course, c, k) {
  const s = course.sMin + (k + 0.5) * BESIDE_GRID;
  course.toWorld(s, c.d, spot3);
  c.off[k] = course.groundY(spot3[0], spot3[2]) - course.macro(s);
}

function wheel(shot, tall, course, out) {
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  const c = besideOf(course, shot);
  const off = c.off;
  mem[AT] = mem[S] + WHEELBASE / 2 + shot.ahead;
  sample(course);
  const u = Math.min(Math.max((mem[AT] - course.sMin) / BESIDE_GRID - 0.5, 0), off.length - 1.000001);
  const k = Math.floor(u);
  if (off[k] !== off[k]) measure(course, c, k);
  if (off[k + 1] !== off[k + 1]) measure(course, c, k + 1);
  // the ground line here gives up the height of a step only after the lip, so the camera never dips toward one
  let ground = mem[TREAD] + off[k] + (off[k + 1] - off[k]) * (u - k);
  const steps = course.steps;
  for (let j = 0; j < steps.length; j++) {
    const before = Math.min(Math.max((mem[AT] - steps[j].s + STEP_RUN) / (2 * STEP_RUN), 0), 1);
    const after = Math.min(Math.max((mem[AT] - steps[j].s) / (2 * STEP_RUN), 0), 1);
    ground += steps[j].h * (before * before * (3 - 2 * before) - after * after * (3 - 2 * after));
  }
  p[0] = mem[SX] + c.d * Math.sin(mem[PSI]);
  p[1] = Math.max(ground + shot.up, mem[TREAD] + shot.level);
  p[2] = mem[SZ] + c.d * Math.cos(mem[PSI]);
  mem[AT] = mem[S] + WHEELBASE / 2 - shot.back;
  sample(course);
  const tip = shot.look * Math.sin(mem[LEAN]);
  q[0] = mem[SX] + tip * Math.sin(mem[PSI]);
  q[1] = mem[TREAD] + shot.look * Math.cos(mem[LEAN]);
  q[2] = mem[SZ] + tip * Math.cos(mem[PSI]);
  // this shot frames the front of the bike and the rider over it, not the middle of the bike
  b[0] = q[0];
  b[1] = q[1];
  b[2] = q[2];
  out.fov = tall ? shot.portrait.fov : shot.fov;
}

function side(shot, tall, course, out) {
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  const s = mem[S];
  const aim = (tall ? shot.portrait.aim : shot.aim) || 0;
  let at = s + shot.ahead + aim;
  let reach = shot.out;
  // in a lane the camera keeps inside it by the clearance the scatter leaves around a camera
  for (let k = 0; k < MASKS.lanes.length; k++) {
    const lane = MASKS.lanes[k];
    const lo = lane.s0 + MASKS.cameraClear;
    const hi = lane.s1 - MASKS.cameraClear;
    const off = lane.s1 + LANE_SLACK;
    if (lane.side !== shot.side || s <= lane.s0 - LANE_JOIN || s >= off + LANE_JOIN) continue;
    // held by name it runs onto the lane ahead of the bike, waits at the far end and then catches the bike up, with no step anywhere
    if (s < lane.s0) at += ((lo - lane.s0) * (s - lane.s0 + LANE_JOIN)) / LANE_JOIN;
    else if (s > off) at = hi + shot.ahead + ((off + LANE_JOIN - hi) * (s - off)) / LANE_JOIN;
    else at = Math.min(Math.max(at, lo), hi);
    reach = Math.min(reach, lane.reach - MASKS.cameraClear);
  }
  mem[AT] = at;
  sample(course);
  const d = shot.side * reach;
  // the hillside falls toward +Z, so across the trail it falls by this much per metre to the right
  const fall = HILL_FALL / Math.cos(mem[PSI]) + mem[GRADE] * Math.tan(mem[PSI]);
  p[0] = mem[SX] + d * Math.sin(mem[PSI]);
  p[1] = mem[RAIL] - fall * d + shot.up;
  p[2] = mem[SZ] + d * Math.cos(mem[PSI]);
  q[0] = b[0];
  q[1] = b[1];
  q[2] = b[2];
  if (aim !== 0) {
    mem[AT] = s + aim;
    sample(course);
    q[0] = mem[SX];
    q[2] = mem[SZ];
  }
  out.fov = tall ? shot.portrait.fov : shot.fov;
}

// course -> Float64Array, 3 per authored camera: built once, the cameras never move
const spots = new WeakMap();
function spotsOf(course) {
  const at = new Float64Array(CAMERAS.length * 3);
  const p = [0, 0, 0];
  CAMERAS.forEach((c, k) => {
    course.toWorld(c.s, c.d, p);
    at[k * 3] = p[0];
    at[k * 3 + 1] = course.groundY(p[0], p[2]) + c.h;
    at[k * 3 + 2] = p[2];
  });
  spots.set(course, at);
  return at;
}

function fixed(shot, tall, course, out) {
  const at = spots.get(course) || spotsOf(course);
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  const fov = tall ? shot.portrait.fov : shot.fov;
  p[0] = at[shot.spot * 3];
  p[1] = at[shot.spot * 3 + 1];
  p[2] = at[shot.spot * 3 + 2];
  // the pan trails the bike by `lag` seconds of travel, but never lets it out of the middle of the picture, nor a tyre out of the picture where the whole bike fits
  mem[AT] = mem[S] - shot.lag * mem[V] + ((tall ? shot.portrait.aim : shot.aim) || 0);
  sample(course);
  const lx = mem[SX] - p[0];
  const lz = mem[SZ] - p[2];
  const bx = b[0] - p[0];
  const bz = b[2] - p[2];
  const toBike = Math.atan2(bz, bx);
  let turn = Math.atan2(lz, lx) - toBike;
  turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
  const half = Math.atan(mem[ASPECT] * Math.tan((fov * DEG) / 2));
  // the middle of bike and rider leans with the bike over the tyres, which stay on the ground
  const reach = BIKE_REACH + SUBJECT * Math.abs(Math.sin(mem[LEAN]));
  const most = Math.min(FIXED_HOLD * half, Math.max(half - Math.atan(reach / Math.sqrt(bx * bx + bz * bz)), 0));
  turn = Math.min(Math.max(turn, -most), most);
  const flat = Math.sqrt(lx * lx + lz * lz);
  q[0] = p[0] + flat * Math.cos(toBike + turn);
  q[1] = mem[RAIL] + SUBJECT;
  q[2] = p[2] + flat * Math.sin(toBike + turn);
  out.fov = fov;
}

// The shot of Fiona: the camera rides with the bike, beside its rear wheel on the side she does not run on, and looks at her; with no view of her given, at where her slot is.
function fiona(shot, tall, course, out) {
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  const far = shot.slot.side < 0 ? 1 : -1;
  mem[AT] = mem[S] - WHEELBASE / 2 + shot.ahead;
  sample(course);
  const d = far * shot.out;
  p[0] = mem[SX] + d * Math.sin(mem[PSI]);
  p[1] = mem[TREAD] + d * Math.tan(mem[BANK]) + shot.up;
  p[2] = mem[SZ] + d * Math.cos(mem[PSI]);
  if (mem[DOG_S] === mem[DOG_S]) {
    q[0] = mem[DOG_X];
    q[1] = mem[DOG_Y];
    q[2] = mem[DOG_Z];
  } else {
    mem[AT] = mem[S] - WHEELBASE / 2 - shot.slot.gap;
    sample(course);
    q[0] = mem[SX] + shot.slot.side * Math.sin(mem[PSI]);
    q[1] = mem[TREAD] + shot.slot.side * Math.tan(mem[BANK]) + DOG_EYE;
    q[2] = mem[SZ] + shot.slot.side * Math.cos(mem[PSI]);
  }
  // this shot frames her, not the bike
  b[0] = q[0];
  b[1] = q[1];
  b[2] = q[2];
  out.fov = tall ? shot.portrait.fov : shot.fov;
}

// Tilts the view up in portrait until the subject sits mem[FRAME] of the way up the picture; the heading of the view stays.
function frameLow(out) {
  const p = out.position;
  const q = out.target;
  const b = out.subject;
  let hx = q[0] - p[0];
  let hz = q[2] - p[2];
  const flat = Math.sqrt(hx * hx + hz * hz);
  if (flat < 1e-6) return;
  hx /= flat;
  hz /= flat;
  const along = (b[0] - p[0]) * hx + (b[2] - p[2]) * hz;
  if (along < 0.05) return;
  const rise = q[1] - p[1];
  const reach = Math.sqrt(flat * flat + rise * rise);
  const pitch = Math.atan2(b[1] - p[1], along) + Math.atan((1 - 2 * mem[FRAME]) * Math.tan((out.fov * DEG) / 2));
  const level = reach * Math.cos(pitch);
  q[0] = p[0] + level * hx;
  q[1] = p[1] + reach * Math.sin(pitch);
  q[2] = p[2] + level * hz;
}

const number = (x) => (x - x === 0 ? x : 0);

// id: a key of SHOTS or 'director' (the table's shot at pose.sRef), else the chase; aspect: width over height; t is for shake() only. out: position, target, up and subject as world [x, y, z], fov, and the shot with its span from and to.
// dog: optional, Fiona's view (dog.js createDogView); while she is shown the shot is taken as SHOTS[id].dog has it.
export function evaluate(id, pose, course, aspect, t, out = { position: [0, 0, 0], target: [0, 0, 0], fov: 0 }, dog = null) {
  mem[S] = number(pose.sRef);
  mem[V] = Math.min(Math.max(number(pose.speed), 0), 15);
  mem[LEAN] = number(pose.lean);
  mem[SLOPE] = number(pose.slope);
  mem[ASPECT] = aspect > 0 ? aspect : 1;
  let from = -Infinity;
  let to = Infinity;
  if (id === 'director') {
    const row = rowAt();
    id = row.shot;
    from = row.from;
    to = row.to;
  }
  let shot = SHOTS[id];
  if (!shot) {
    id = 'chase';
    shot = SHOTS.chase;
  }
  mem[DOG_S] = NaN;
  if (dog && dog.shown) {
    shot = shot.dog;
    mem[DOG_S] = dog.at[4];
    mem[DOG_X] = dog.eye[0];
    mem[DOG_Y] = dog.eye[1];
    mem[DOG_Z] = dog.eye[2];
  }
  if (!out.up) out.up = [0, 1, 0];
  if (!out.subject) out.subject = [0, 0, 0];
  const tall = aspect < 1;
  const up = out.up;
  const b = out.subject;
  up[0] = 0;
  up[1] = 1;
  up[2] = 0;
  // the middle of the bike leans with it; a positive lean is to the rider's right
  mem[AT] = mem[S];
  sample(course);
  const tip = SUBJECT * Math.sin(mem[LEAN]);
  b[0] = mem[SX] + tip * Math.sin(mem[PSI]);
  b[1] = mem[RAIL] + SUBJECT * Math.cos(mem[LEAN]);
  b[2] = mem[SZ] + tip * Math.cos(mem[PSI]);
  const kind = shot.kind;
  if (kind === 'rail') rail(shot, tall, course, out);
  else if (kind === 'pass') pass(shot, tall, course, out);
  else if (kind === 'bar') bar(shot, tall, course, out);
  else if (kind === 'wheel') wheel(shot, tall, course, out);
  else if (kind === 'side') side(shot, tall, course, out);
  else if (kind === 'dog') fiona(shot, tall, course, out);
  else fixed(shot, tall, course, out);
  if (tall && kind !== 'bar') {
    mem[FRAME] = shot.portrait.frame;
    frameLow(out);
  }
  out.shot = id;
  out.from = from;
  out.to = to;
  return out;
}

// Degrees the lens opens with speed on the shots that have a rush; off when the system asks for reduced motion (the caller's choice).
export function rush(id, speed) {
  const shot = SHOTS[id];
  if (!shot || !shot.rush) return 0;
  return shot.rush * Math.min(Math.max((speed - MOTION.from) / (MOTION.to - MOTION.from), 0), 1);
}

// Camera shake in m for the same shots, into out3: two sines per axis so it does not read as a hum.
export function shake(id, speed, t, out3 = [0, 0, 0]) {
  const shot = SHOTS[id];
  const k = shot && shot.rush ? MOTION.amplitude * Math.min(Math.max((speed - MOTION.from) / (MOTION.to - MOTION.from), 0), 1) : 0;
  const w = 2 * Math.PI * MOTION.hz * t;
  out3[0] = k > 0 ? k * 0.5 * (Math.sin(w) + Math.sin(1.31 * w + 1.7)) : 0;
  out3[1] = k > 0 ? k * 0.5 * (Math.sin(1.13 * w + 0.6) + Math.sin(0.83 * w + 2.9)) : 0;
  out3[2] = k > 0 ? k * 0.5 * (Math.sin(0.91 * w + 4.1) + Math.sin(1.47 * w + 0.3)) : 0;
  return out3;
}

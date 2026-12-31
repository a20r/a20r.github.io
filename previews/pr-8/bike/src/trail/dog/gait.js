// Owner: fiona gait. How the dog moves: from the follower's state to a pose of her skeleton every frame, with her paws planted by leg IK.
// Figure space as skeleton.js (+X forward, +Y up, +Z to her right); the figure stands at the follower's x, y, z turned by its heading (world).

import { G } from '../course-data.js';
import { lcg } from '../rng.js';
import { LIMITS, POSES, TONGUE_HANG, pointsFor, createPose, setPose, poseWorld } from './skeleton.js';
import { createBody, IO } from './muscle.js';

export const LEGS = ['frontL', 'frontR', 'hindL', 'hindR']; // the order of every per-leg list here
// Values for the follower's tune that suit her short legs: she trots from 1.1 m/s and gallops from 2.5, with shorter, quicker walk and trot strides.
// Optional: createFollow({ tune: FOLLOW }). Without them a walk and a trot have her paws down for less of each stride.
// The last of heel keeps her at a trot as she comes up to the rear wheel. Her gallop is four strides a second at 7 m/s, not five: longer strides.
export const FOLLOW = { gait: [0.25, 0.12, 1.1, 0.9, 2.5, 2.1], stride: { walk: [0.2, 0.13, 0.36], trot: [0.26, 0.13], gallop: [0.49, 0.18, 4.4] }, heel: [1.4, 2.2, 0.3, 2.3] };

// Metres, seconds, radians. A list of four is one value per gait: standing, walk, trot, gallop. A pair [fore, hind] is one per pair of legs.
export const GAIT = {
  shoulder: [0.234, 0.227, 0.221, 0.222], // height of the shoulder joints over the ground
  hip: [0.241, 0.239, 0.236, 0.229], // height of the hip joints
  duty: [0.7, 0.62, 0.44, 0.28], // share of a stride a paw is down, before her reach shortens it
  reach: [[0.12, 0.19, 0.215, 0.3], [0.14, 0.22, 0.25, 0.3]], // the most a planted paw travels under her in one stance
  centre: [[0, 0.02, 0.03, 0], [0, 0.01, 0.015, 0.02]], // the middle of a stance lies this far ahead of the paw's rest place
  track: [[1, 0.85, 0.72, 0.55], [1, 0.9, 0.85, 0.95]], // share of the rest width between left and right paws
  lift: [[0.02, 0.026, 0.045, 0.08], [0.02, 0.022, 0.04, 0.085]], // how high a swinging paw clears the ground
  arc: { up: [0.25, 0.25], down: [0.5, 0.5] }, // shares of a swing over which a paw is lifted, the hind paw sooner, and set down: it leaves the ground and comes to it level
  neck: [0.12, 0.05, 0, -0.12], // the neck's carriage: up when she stands, stretched forward when she runs
  // when each paw lands, as a share of the stride, in LEGS order; walk: four beats, left hind first; trot: diagonal pairs; gallop: rotary, both hinds then both fores
  beat: [[0.25, 0.75, 0, 0.5], [0.25, 0.75, 0, 0.5], [0.5, 0, 0, 0.5], [0.55, 0.45, 0, 0.08]],
  shift: 3, // strides per s a paw's beat may move when the gait changes
  blend: 0.09, // s between two gaits
  // Her shoulders and her hips rise and fall as a body under gravity does between these footfalls (rhythm, below): no drawn curve.
  // flex: the spine's mean arch and its swing, arch: the phase it is most arched; from: m/s over which all of it grows; lead: rad/s of turn that changes the lead, s to change it
  // swap: strides between two changes of lead on a whim, from and to, and strides after which the hind lead follows the fore, from and to
  gallop: { flex: [0.05, 0.36], arch: 0.92, from: [2.2, 6.5], lead: [0.3, 0.3], swap: [6, 16, 0.3, 1.2] },
  // m of bounce, the phase of mid stance, rad the hips and shoulders turn, rad of roll; duty: a slow trot has no flight: the share a paw is down below the first speed, easing to the gait's own at the second
  trot: { bounce: 0.008, low: 0.21, sway: 0.05, roll: 0.03, duty: [0.54, 1, 2.2] },
  walk: { bounce: 0.003, sway: 0.08, roll: 0.04, shift: 0.006 }, // the same for the walk; shift: m her weight moves off a lifted hind paw
  spine: { loin: 0.55 }, // share of the spine's bend the loin takes
  // the shoulder blade: share of the fore limb's swing it takes, s it lags; toes: rad they curl while the paw is carried, rad they open before it lands, s they lag carried and planted
  blade: { turn: 0.7, ease: 0.012 },
  toes: { curl: 0.55, open: 0.15, ease: 0.025, down: 0.006 },
  // her body as masses moved by muscles (muscle.js) while she walks, trots and gallops: s over which it takes her over and lets her go;
  // after: s after a landing before it does; land: shares of a swing between which a lifted paw goes from where its muscles have it to where it lands;
  // paw: rad a planted paw's pastern gives under her weight at the most, give: rad/s it does so at the most, slack: m short of the leg's full
  // length over which it gives none; flesh: s over which what her muscles show follows what they do; arch: rad of bend that shows as all
  // of the round or the hollow of her back (flesh.js)
  // turn: m/s2 the stride turns an end of her about with at the most; carry: share of an end's weight the other pair's push carries while this end flies in a gallop
  // use: 0 no muscles, 1 they work and show in her flesh only, 2 they move her: the bend of her back, her roll, the slide of her blades under
  // load (her chest sinks between them), the give of her pasterns; height: the share of the heights of her two ends that is theirs too, the
  // rest being the rise and fall of the footfalls (rhythm); swing: the share of a lifted paw's path that is where its own muscles swing the leg
  body: { blend: 0.15, out: 0.05, after: 0.3, land: [0.72, 1], paw: 0.25, give: 14, slack: 0.03, flesh: 0.04, arch: 0.45, turn: 70, carry: 0.85, swing: 0, height: 0, use: 2 },
  // crouch, deep: m her body may sink so a planted paw stays planted, late and early in its stance; back, sink: m/s it comes up again and goes down; flat: a leg nearer the ground than this lets go
  // slack: share of a leg's full length a planted paw may be from its joint; room: m her shoulders and hips stay under the height her stride lets the legs reach from
  stretch: { crouch: 0.03, deep: 0.08, back: 0.3, sink: 1.2, flat: 0.07, slack: 0.985, room: 0.004 },
  // when she stands: a paw further than `off` from its place steps back to it in `time` s; ahead: s of her speed the step leads by
  step: { off: 0.05, time: 0.15, ahead: 0.12, tap: 0.012 },
  // clear: m over the ground at the least; s of smoothing on the ground under a paw, on where it aims, on a late paw; least: s a whole swing takes when it has to catch up
  // trail, reach: shares of a swing over which a lifted paw gives up the ground's speed as it leaves and takes it up before it lands, [fore, hind]
  swing: { clear: 0.006, graze: 0.001, smooth: 0.03, aim: 0.035, catch: 0.05, least: 0.1, trail: [0.05, 0.06], reach: [0.04, 0.04], tuck: [0.115, 0.135] },
  // the legs' joints: skeleton.js LIMITS, but the stifle and the hock open as far as its extended gallop pose has them
  // the upper arm and the thigh keep within these turns from rest, where the coat still holds its shape
  // open: the elbow and the stifle open no further than this: near straight a hair of reach is a great turn of the knee, which is what snaps;
  // land: and no further than this where a paw lands, so the leg that reaches for the ground has still to open, not to shut
  joint: { elbow: LIMITS.elbow, wrist: LIMITS.wrist, stifle: [LIMITS.stifle[0], 0.6], hock: [-0.75, LIMITS.hock[1]], upperArm: [-1.05, 1.05], thigh: [-1.2, 1.25], planted: 0.3, open: [0, 0.45], land: [0.35, 0.3] },
  // A paw keeps its turn against the upper bone of its leg, as the tendons that tie hock to stifle and wrist to elbow have it: the leg folds as one.
  // fold: rad a lifted paw folds back from that; toe: rad the toes lift before it lands; trail: share of the swing the hind paw trails; slope: rad of ground pitch the toes lie along at the most
  paw: { fold: [0.3, 0.35], toe: [0.2, 0.1], trail: 0.55, slope: 0.45 },
  // sit: s to sit down and to spring up; hop: m the shoulders rise as she springs up; fold: share of the sit after which the hind legs fold under her
  sit: { down: 0.5, up: 0.2, hop: 0.012, fold: 0.5 },
  // leap: share of the arc's slope her body takes, the most of it, s to turn into it and out of it; sag: m her paws hang under her in the air; land: m she sinks on landing and the s it lasts
  // ears, tail: rad her ears float up and out and her tail lifts while she is in the air
  leap: { pitch: 0.8, most: 0.6, turn: [0.05, 0.1], sag: 0.02, land: [0.03, 0.08], ears: 0.5, tail: 0.3 },
  bound: { hop: 0.035, more: 1.6 }, // a joyful bound: m of extra spring and how much more she rocks
  // step: s over which a step in the ground under her is taken up, the most of it; rock: share of the height of what her paws stand on, s of smoothing
  // lean: share of the slope by which the middle of a stance moves up the hill, far: m of it at the most
  ground: { step: 0.07, most: 0.15, rock: [0.5, 0.08], lean: 1, far: 0.07 },
  lean: { turn: 0.7, bank: 0.5, most: 0.4, bend: 0.12, curl: 0.2 }, // share of the turn's lean and of the ground's bank she takes, the most; spine bend per rad/s of turn, the most
  // head: yaw and pitch she may turn it running and at rest; rate: 1/s of the turn (and of a glance); steady: share of the shoulders' bounce the neck takes up
  // tilt: rad her head tilts at the camera; air: share of a leap's pitch the head takes
  // drift: rad her head wanders about what she looks at: yaw slow and quick, pitch, tilt, and the neck's carriage; shake: rad of roll, turns per s, rad of yaw, s it lasts; grin: rad her head lifts with it
  head: { yaw: [0.6, 1], pitch: [-0.2, 0.42, 0.62], rate: [9, 14], steady: 0.6, neck: 0.3, tilt: 0.2, share: 0.45, air: 0.5, eye: [0.08, 0.06], drift: [0.13, 0.05, 0.07, 0.06, 0.05], shake: [0.45, 4.6, 0.12, 0.7], grin: 0.12 },
  // ear: wind [rad back, rad out] at full speed, speed [m/s of half of it]; kick: how a change of speed forward and of the shoulders' rise throws them back, and of the rise throws them out
  // spring: [rad/s, damping, rad/s per m/s of speed] at the root, [rad/s, damping] at the tip; tip: share of the root's swing the tip adds
  // gust: share the wind on each ear comes and goes; fly: rad they fly out in a shake; turn: how a quick turn of the head throws them; twitch: s between two flicks of an ear at rest, from and to, and rad/s of one
  ear: { wind: [1.05, 0.5], speed: 5.5, kick: [0.5, 5, 9], spring: [13, 0.35, 3], tipSpring: [17, 0.3], tip: 0.5, most: [-0.6, 1.7], gust: 0.2, fly: 0.9, turn: 1.2, twitch: [2.5, 7, 4] },
  // tail: world pitch of its three bones (up is negative) running, standing; wag: rad of swing running, standing, sitting, and the lag from bone to bone; rate: wags per s sitting, standing, running, and more with joy
  // drift: rad its carriage wanders up and down and to the side; burst: she wags when her noise is over this at a run and at rest, share its rate and its width vary
  // stride: rad the root and each further bone swing with a gallop stride, the phase the root is lowest, the lag from bone to bone
  tail: { run: [-0.4, -0.2, -0.15], stand: [-0.42, -0.22, -0.14], wag: [0.26, 0.38, 0.42, 0.8], rate: [2.8, 4, 5.2, 1.2], kick: 2.2, spring: [11, 0.3], hips: 0.045, drift: [0.14, 0.1], burst: [0.45, 0, 0.25, 0.3], stride: [0.16, 0.12, 0.3, 0.14] },
  // mouth: how far open standing and running, more with joy; pant: its swing and beats per s at rest; tongue: rad to one side, kick and spring of its bounce
  // drift: how far its opening wanders; grin: more open in a grin; side: s between two changes of the side the tongue hangs on; rate: share the panting quickens and slows
  // out: the opening at which all of the tongue is out; sit: how much less she opens sitting; blade: the tip's swing with her breath (rad), how much of
  // the tongue's bounce it takes, how much farther to the side it hangs than the tongue turns, and the share the tongue slides in at each breath; gallop: how much more she opens at a gallop
  mouth: { open: [0.5, 0.62, 0.1], gallop: 0.16, pant: [0.08, 3.2], spring: [18, 0.8], tongue: [0.05, 9, 22, 0.25, 0.1], swallow: [7, 13, 0.4], drift: 0.07, grin: 0.16, side: [5, 12], rate: 0.3,
    out: 0.26, sit: 0.1, hang: [0.62, 0.74], blade: [0.1, 1.4, 4, 0.05] },
  joy: { taps: [5, 10, 3] }, // s between two fits of tapping her front paws while she waits sitting, and how many taps
  dash: { time: 0.5, more: 0.25, neck: 0.1, ears: 0.3 }, // a dash to catch up: s it lasts, how much more she rocks and bends, rad her neck stretches down, how much further back her ears lie
  // at rest: rad her chest turns and rolls as her weight shifts, m her hips sway standing; rad her head nods with each breath; look: how much more her head wanders
  rest: { shift: [0.09, 0.06, 0.005], breath: 0.02, look: 0.8 },
  // her face, where the figure has one: s between two blinks, from and to, and s one lasts; squint with her speed, a grin and joy; brow raised looking up at rest and the s it takes; grin with joy
  face: { blink: [1.5, 6, 0.14], squint: [0.35, 0.5, 0.25], brow: [0.7, 0.15], grin: 0.3 },
  kick: 1.5, // m/s, the most change of speed in a frame that the springs feel
  // no two strides alike, by her seed; amount: 0 makes every stride the same. land: m a paw comes down off its place, along and across; lift, reach, rock, bounce, flex: share
  // beat: share of a stride a paw is early or late; centre: m; when: share of a stride the spine's arch comes early or late
  // foothold: m ahead and behind a paw looks for flatter ground, half the length it measures over, m of step it prefers its own place by
  vary: { amount: 1, land: [0.02, 0.014], lift: 0.25, beat: 0.015, reach: 0.08, centre: 0.012, rock: 0.35, bounce: 0.45, flex: 0.3, when: 0.035, foothold: [0.035, 0.025, 0.004] },
};

const TAU = 2 * Math.PI;
const LONGEST = 0.25; // s, the longest frame taken as one
const [STAND, WALK, TROT, GALLOP] = [0, 1, 2, 3];

// every number that lasts from one frame to the next lives in one array: a number kept in a closure variable is boxed at every write
// the frame and where she is
const DT = 0, OX = 1, OY = 2, OZ = 3, CH = 4, SH = 5, CY = 6, SY = 7, ARC = 8, S_AT = 9, D_AT = 10, GROUND = 11, SLOPE = 12, BANK = 13;
// arguments and results of ground(): a point in figure space, the height there and the pitch of the ground along her
const QX = 14, QZ = 15, GY = 16, GP = 17;
// her stride
const PHASE = 18, PHASE_LAST = 19, DPHI = 20, LAMBDA = 21, SPEED = 22, JOY = 23, LEAD = 24, BETA = 25, CENTRE = 27, TRACK = 29, LIFT = 31;
// states that ease: sitting, in the air, the pitch of the arc, a step taken up, what her paws stand on, how far she sinks to keep a paw down
const SIT = 33, SITS = 34, AIR = 35, AIR_PITCH = 36, STEP_Y = 37, ROCK = 38, DROP = 39, Y_LAST = 41, S_LAST = 42, RISING = 43;
// the trunk asked for and found
const XC = 44, HIP_Y = 45, SH_Y = 46, FLEX = 47, ROLL = 48, YAW = 49, BEND = 50, P_ROLL = 51, SWAY = 52, REF = 53, PITCH_P = 54, PITCH_C = 55, BOB = 56, HIP_X = 57, SH_X = 58;
// clocks
const WAG = 59, SLOW = 60, PANT = 61, IDLE = 62, SWALLOW_AT = 63, SWALLOW = 64, TAP_AT = 65, TAPS = 66, TAP_T = 67, CLOCK = 68;
// what the springs feel: heights and speeds a frame ago
const C_Y = 69, C_V = 70, H_Y = 71, H_V = 72, E_Y = 73, E_V = 74, V_LAST = 75, DVC = 76, DVH = 77, DVE = 78, DVX = 79, CAP = 80, LEAN = 82;
// what varies: strides run, the leads of fore and hind paws, when the next change of lead is due and when the hind lead follows
const COUNT = 84, LEAD_F = 85, LEAD_H = 86, LEAD_AT = 87, H_AT = 88;
// the chest's own turn and roll at rest, how far into a dash, a shake and a grin she is, the head's turning speed a frame ago, and the clocks of tongue, lids, brow and ears
const C_YAW = 89, C_ROLL = 90, DASH = 91, SHAKE = 92, GRIN = 93, YAW_V = 94, TONGUE_AT = 95, BLINK_AT = 96, BLINK = 97, BROW = 98, TWITCH_AT = 99;
const MODEL = 100; // how much her muscles are in charge of her trunk and of her lifted legs
const RZ = 101, RV = 103; // how far under her mean height, and the speed upward, the stride has her shoulders and her hips leave the ground at; RV + 2: how long each still stands
const ASKED = 107; // the heights the stride wants her shoulders and hips at and the ground under her, as handed to her muscles: 107 to 109
const SHOWN = 110; // whether her muscles ran last frame: they are set to rest once when they stop
const RO = 111; // where in that rise and fall her shoulders and her hips are now, about their mean height: 111, 112
const SLOTS = 113;

// her smooth noise, one channel per thing that varies so no two move together; the first TIMED run on strides, the rest on seconds
const N_LAND = 0, N_SIDE = 4, N_LIFT = 8, N_BEAT = 12, N_REACH = 16, N_CENTRE = 18, N_ROCK = 20, N_BOUNCE = 22, N_FLEX = 23, N_WHEN = 24, N_TAIL_S = 27, TIMED = 28;
const N_HEAD_Y = 28, N_HEAD_Y2 = 29, N_HEAD_P = 30, N_HEAD_T = 31, N_NECK = 32, N_TAIL_P = 33, N_TAIL_Y = 34, N_WAG = 35, N_WAG_RATE = 36, N_EAR = 37, N_JAW = 39, N_PANT = 40, N_SHIFT = 41, N_SHIFT_R = 42, N_WAG_W = 43, NOISE = 44;
// how fast each channel changes: per stride or per second, so neighbouring strides are alike but never the same
const RATE = Float64Array.of(
  0.61, 0.61, 0.61, 0.61, 0.53, 0.53, 0.53, 0.53, 0.47, 0.47, 0.47, 0.47, 0.41, 0.41, 0.41, 0.41, 0.37, 0.37, 0.31, 0.31, 0.43, 0.43, 0.39, 0.45, 0.35, 0.35, 0.35, 0.5,
  0.9, 2.6, 1.1, 0.6, 0.7, 0.45, 0.6, 0.55, 0.5, 1.6, 1.6, 0.5, 0.37, 0.3, 0.36, 0.7,
);

// springs: value, speed, goal, stiffness in rad/s, damping
const HEAD_YAW = 0, HEAD_PITCH = 1, HEAD_TILT = 2, EAR = 3, TAIL_P = 9, TAIL_Y = 10, TONGUE_P = 11, TONGUE_S = 12, JAW = 13, SPRINGS = 14;
const BACK = 0, OUT = 1, TIP = 2; // an ear's three springs, left ear first

// scratch quaternions and vectors
const QB = 0, QT = 4, QU = 8, QP = 12, QL = 16, QC = 20, QN = 24, QH = 28, V0 = 32, V1 = 36;

// Helpers take arrays and whole-number offsets and leave results in arrays, so no number crosses a call.
// o[oi] = a[ai] * b[bi]; o may be a or b
function mul(a, ai, b, bi, o, oi) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = conj(a[ai]) * b[bi]
function mulConj(a, ai, b, bi, o, oi) {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = q[qi] applied to v[vi]
function rotate(q, qi, v, vi, o, oi) {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3];
  const vx = v[vi], vy = v[vi + 1], vz = v[vi + 2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  o[oi] = vx + w * tx + (y * tz - z * ty);
  o[oi + 1] = vy + w * ty + (z * tx - x * tz);
  o[oi + 2] = vz + w * tz + (x * ty - y * tx);
}

// o[oi] = the turn by a[0] about Y, then a[1] about Z, then a[2] about X, each in the frame the one before left
const BLADE_UP = (TONGUE_HANG * Math.PI) / 180; // rad that lay the tongue's blade straight
function turns(a, o, oi) {
  const cy = Math.cos(0.5 * a[0]), sy = Math.sin(0.5 * a[0]);
  const cz = Math.cos(0.5 * a[1]), sz = Math.sin(0.5 * a[1]);
  const cx = Math.cos(0.5 * a[2]), sx = Math.sin(0.5 * a[2]);
  o[oi] = cy * cz * sx + sy * sz * cx;
  o[oi + 1] = sy * cz * cx + cy * sz * sx;
  o[oi + 2] = cy * sz * cx - sy * cz * sx;
  o[oi + 3] = cy * cz * cx - sy * sz * sx;
}

// GAIT with the caller's values over it; a group of values is merged key by key.
function settings(tune) {
  const out = JSON.parse(JSON.stringify(GAIT));
  for (const key in tune || {}) {
    if (!(key in out)) throw new Error(`gait: no tunable named ${key}`);
    const v = tune[key];
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out[key], v);
    else out[key] = Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v;
  }
  return out;
}

// skeleton: createSkeleton(); surface: the follower's surface(s, d, out), or null for the plane the state describes;
// course: the course, for its heading and curvature tables, or null on a straight one; seed: for her idle moments.
export function createGait({ skeleton, surface = null, course = null, seed = 1, tune = null } = {}) {
  const T = settings(tune);
  const dims = skeleton.dims;
  const rest = skeleton.rest;
  const ix = skeleton.index;
  const points = pointsFor(dims);
  const psiT = course ? course.tables.psi : null;
  const kappaT = course ? course.tables.kappa : null;
  const S0 = course ? course.sMin : 0;
  const DS = course ? course.ds : 1;
  const LAST = course ? course.n - 1.000001 : 0;

  // ---- the skeleton's own numbers
  const oL = Float64Array.from(rest.loin.offset);
  const oC = Float64Array.from(rest.chest.offset);
  const oN = Float64Array.from(rest.neck.offset);
  const oHead = Float64Array.from(rest.head.offset);
  const oEye = Float64Array.from(points.eye.p);
  const oHip = rest.thighR.offset;
  const oSh = rest.upperArmR.offset;
  const joint = new Float64Array(12); // the four leg joints in the space of their bone, chest or pelvis
  for (let k = 0; k < 4; k++) {
    const o = k < 2 ? oSh : oHip;
    joint[k * 3] = o[0];
    joint[k * 3 + 1] = o[1];
    joint[k * 3 + 2] = (k & 1 ? 1 : -1) * o[2];
  }
  // per pair of legs: the two long bones in the leg's plane, the paw's own vector, how far the paw stands out of the joint's plane
  const L1 = new Float64Array(2), L2 = new Float64Array(2), A1 = new Float64Array(2), A2 = new Float64Array(2);
  const PVX = new Float64Array(2), PVY = new Float64Array(2), ZOFF = new Float64Array(2), PV0 = new Float64Array(2);
  const PLO = new Float64Array(2), PHI = new Float64Array(2), HOME = new Float64Array(2), JOINT_X = new Float64Array(2), JOINT_Y = new Float64Array(2), PR = new Float64Array(2), RMAX = new Float64Array(2), RLAND = new Float64Array(2);
  const ULO = new Float64Array(2), UHI = new Float64Array(2), KLO = new Float64Array(2), KHI = new Float64Array(2);
  const TRACK0 = dims.frontPad[2];
  for (let g = 0; g < 2; g++) {
    const u = g ? rest.shankR.offset : rest.forearmR.offset;
    const l = g ? rest.hindPawR.offset : rest.frontPawR.offset;
    const p = g ? points.hindPadR.p : points.frontPadR.p;
    L1[g] = Math.hypot(u[0], u[1]);
    L2[g] = Math.hypot(l[0], l[1]);
    A1[g] = Math.atan2(u[1], u[0]);
    A2[g] = Math.atan2(l[1], l[0]);
    PVX[g] = p[0];
    PVY[g] = p[1];
    ZOFF[g] = u[2] + l[2] + p[2];
    PLO[g] = g ? T.joint.hock[0] : -T.joint.wrist[1];
    PHI[g] = g ? T.joint.hock[1] : -T.joint.wrist[0];
    PR[g] = Math.hypot(PVX[g], PVY[g]);
    PV0[g] = Math.atan2(PVY[g], PVX[g]);
    ULO[g] = g ? T.joint.thigh[0] : T.joint.upperArm[0];
    UHI[g] = g ? T.joint.thigh[1] : T.joint.upperArm[1];
    KLO[g] = g ? T.joint.stifle[0] : Math.max(T.joint.elbow[0], T.joint.open[0]);
    KHI[g] = g ? Math.min(T.joint.stifle[1], T.joint.open[1]) : T.joint.elbow[1];
    // the furthest the pad gets from the joint: the knee as open as it goes, the paw as it hangs
    {
      const open = g ? KHI[g] : KLO[g];
      const x = L1[g] * Math.cos(A1[g]) + L2[g] * Math.cos(A2[g] + open) + PVX[g];
      const y = L1[g] * Math.sin(A1[g]) + L2[g] * Math.sin(A2[g] + open) + PVY[g];
      RMAX[g] = T.stretch.slack * Math.hypot(x, y);
      const land = g ? T.joint.land[1] : T.joint.land[0];
      RLAND[g] = Math.hypot(L1[g] * Math.cos(A1[g]) + L2[g] * Math.cos(A2[g] + land) + PVX[g], L1[g] * Math.sin(A1[g]) + L2[g] * Math.sin(A2[g] + land) + PVY[g]);
    }
    HOME[g] = g ? dims.hindPad[0] : dims.frontPad[0];
    JOINT_X[g] = g ? dims.hip[0] : dims.shoulder[0];
    JOINT_Y[g] = g ? dims.hip[1] : dims.shoulder[1];
  }
  const HS_X = oL[0] - oHip[0]; // from the hips to the loin's joint, in the pelvis
  const HS_Y = oL[1] - oHip[1];
  const XC0 = 0.5 * (dims.hip[0] + dims.shoulder[0]);
  const NECK = Math.hypot(oHead[0], oHead[1]);
  // the shoulder blades: where each turns on the ribs, and from there to the shoulder joint, in the chest
  const oBl = rest.scapulaR.offset;
  const pivot = Float64Array.of(oBl[0], oBl[1], -oBl[2], oBl[0], oBl[1], oBl[2]);
  const BVX = oSh[0] - oBl[0], BVY = oSh[1] - oBl[1];
  const BLADE0 = Math.atan2(dims.frontPad[0] - dims.scapula[0], dims.scapula[1]); // the fore limb's lean at rest
  const scapula = [ix.scapulaL, ix.scapulaR];
  const toes = [ix.frontToesL, ix.frontToesR, ix.hindToesL, ix.hindToesR];
  const upper = [ix.upperArmL, ix.upperArmR, ix.thighL, ix.thighR];
  const lower = [ix.forearmL, ix.forearmR, ix.shankL, ix.shankR];
  const paw = [ix.frontPawL, ix.frontPawR, ix.hindPawL, ix.hindPawR];
  const ear1 = [ix.ear1L, ix.ear1R];
  const ear2 = [ix.ear2L, ix.ear2R];

  // ---- the sit, read from the look engineer's pose: where hips and shoulders rest, the spine's bend, the folded hind legs, the tail on the ground
  const sit = new Float64Array(8);
  const sitLegs = new Float64Array(24);
  {
    const p = setPose(skeleton, POSES.sit, createPose(skeleton));
    const w = poseWorld(skeleton, p);
    const pitch = (i) => 2 * Math.atan2(w.wq[i][2], w.wq[i][3]);
    const hipAt = w.wp[ix.thighR];
    const shAt = w.wp[ix.upperArmR];
    const o = w.rot(w.wq[ix.frontPawR], points.frontPadR.p);
    const pad = w.wp[ix.frontPawR][0] + o[0];
    sit[0] = hipAt[1]; // hip height
    sit[1] = shAt[1]; // shoulder height
    sit[2] = pitch(ix.pelvis) - pitch(ix.chest); // arch
    sit[3] = 0.5 * (hipAt[0] + shAt[0]) + HOME[0] - pad; // her middle, with the front paws left where they stand
    sit[4] = pitch(ix.tail1);
    sit[5] = 2 * Math.atan2(p.q[ix.tail2 * 4 + 2], p.q[ix.tail2 * 4 + 3]);
    sit[6] = 2 * Math.atan2(p.q[ix.tail3 * 4 + 2], p.q[ix.tail3 * 4 + 3]);
    const bones = [ix.thighL, ix.shankL, ix.hindPawL, ix.thighR, ix.shankR, ix.hindPawR];
    for (let i = 0; i < 6; i++) for (let c = 0; c < 4; c++) sitLegs[i * 4 + c] = p.q[bones[i] * 4 + c];
  }

  // ---- state
  const mem = new Float64Array(SLOTS);
  const wt = new Float64Array(4); // how much of each gait she is in
  const beat = new Float64Array(4); // when each paw lands in the stride
  const psi = new Float64Array(4); // each paw's own phase: 0 as it lands
  const W = new Float64Array(4); // how far through its swing a lifted paw is
  const down = new Uint8Array(4);
  const AX = new Float64Array(4), AY = new Float64Array(4), AZ = new Float64Array(4), AP = new Float64Array(4); // where a planted paw stands in the world, and the ground's pitch there
  const X0 = new Float64Array(4), Z0 = new Float64Array(4), LA = new Float64Array(4); // where a lifted paw left the ground, in figure space, and its turn then
  const X1 = new Float64Array(4), Z1 = new Float64Array(4); // where a lifted paw lands, in figure space
  const LX = new Float64Array(4), LZ = new Float64Array(4), LL = new Float64Array(4); // each paw's own step: m off its place along and across, and its lift's share
  const wave = new Float64Array(NOISE); // her noise this frame, each channel -1 to 1
  const salt = Math.imul((seed | 0) + 1, 0x2545f491) | 0;
  const tapping = new Uint8Array(4); // a paw that lifts to come down where it was
  const PE = new Float64Array(4); // each paw's turn against the upper bone of its leg, from where the leg's tendons alone would have it
  const fit = new Float64Array(4); // for clearOf: the leg's turn and fold, in and out, its paw's turn and its tilt (numbers handed over as arguments would be allocated)
  const PG = new Float64Array(4); // the give of each planted paw's pastern under her weight, as her muscles have it
  const held = new Uint8Array(4); // a planted paw that hangs over its place this frame
  const GS = new Float64Array(4); // the ground under a lifted paw, smoothed
  const CL = new Float64Array(4); // a lifted paw's height over the ground under it
  const PX = new Float64Array(4), PY = new Float64Array(4), PZ = new Float64Array(4), PA = new Float64Array(4); // each pad's place in figure space this frame and the paw's turn
  const JX = new Float64Array(4), JY = new Float64Array(4), JZ = new Float64Array(4); // the four leg joints in figure space
  const SX = new Float64Array(SPRINGS), SV = new Float64Array(SPRINGS), SG = new Float64Array(SPRINGS), SK = new Float64Array(SPRINGS), SZ = new Float64Array(SPRINGS);
  const BT = new Float64Array(2), BS = new Float64Array(2), BL = new Float64Array(2), BX = new Float64Array(2), BY = new Float64Array(2); // each blade's turn and slide up the ribs, and where it turns, in figure space
  const TOE = new Float64Array(4); // each paw's toes against the paw
  const body = createBody();
  const io = body.io;
  const was = new Uint8Array(4); // the paws that were down before this frame's steps
  const FL = new Float64Array(12); // what her muscles show, as skeleton.js pose.flesh
  const V = new Float64Array(40);
  const E = new Float64Array(3);
  const out3 = new Float64Array(3);
  const world = new Float64Array(16);
  const feet = new Float64Array(16); // per paw: the pad's place in the world and 1 while it is planted
  const eye = new Float64Array(3); // the point between her eyes in the world
  world[5] = 1;
  world[15] = 1;
  let rnd = lcg(seed);
  let fresh = true;
  let placed = -1;
  let clocked = false;
  let seated = false;
  let tongueSide = 1;
  let tiltSide = 1;
  let Q = null; // the pose being written
  let ST = null; // the follower's state this frame

  // The ground at figure point mem[QX], mem[QZ]: its height over her origin into mem[GY], its rise per m forward into mem[GP].
  function ground() {
    const fx = mem[QX], fz = mem[QZ];
    if (!surface) {
      mem[GP] = Math.tan(mem[SLOPE]);
      mem[GY] = mem[GROUND] - mem[OY] + fx * mem[GP] + fz * Math.tan(mem[BANK]);
      return;
    }
    const along = fx * mem[CY] + fz * mem[SY];
    const right = fz * mem[CY] - fx * mem[SY];
    surface(mem[S_AT] + along / mem[ARC], mem[D_AT] + right, out3);
    mem[GY] = out3[0] - mem[OY];
    mem[GP] = (out3[1] * mem[CY]) / mem[ARC] - out3[2] * mem[SY];
  }

  // A turn by E[0] about axis k (0 X, 1 Y, 2 Z) into V at o.
  function about(k, o) {
    const h = 0.5 * E[0];
    V[o] = 0;
    V[o + 1] = 0;
    V[o + 2] = 0;
    V[o + k] = Math.sin(h);
    V[o + 3] = Math.cos(h);
  }

  // Paw k stands at figure point mem[QX], mem[QZ]: its place in the world, the ground's height and pitch there.
  function plant(k) {
    ground();
    AX[k] = mem[OX] + mem[QX] * mem[CH] + mem[QZ] * mem[SH];
    AZ[k] = mem[OZ] - mem[QX] * mem[SH] + mem[QZ] * mem[CH];
    AY[k] = mem[GY] + mem[OY];
    AP[k] = Math.min(Math.max(Math.atan(mem[GP]), -T.paw.slope), T.paw.slope); // the face of a step is not a slope to stand on
    down[k] = 1;
    tapping[k] = 0;
  }

  // Paw k leaves the ground where it stands; its swing is drawn in her own frame from there.
  function liftOff(k) {
    const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
    X0[k] = dx * mem[CH] - dz * mem[SH];
    Z0[k] = dx * mem[SH] + dz * mem[CH];
    LA[k] = PE[k];
    PG[k] = 0;
    GS[k] = AY[k] - mem[OY];
    W[k] = 0;
    down[k] = 0;
  }

  // Her noise this frame: values at whole strides or seconds from the seed, eased between, so the same seed moves her the same way at any frame time.
  function waves() {
    for (let c = 0; c < NOISE; c++) {
      const t = mem[c < TIMED ? COUNT : CLOCK] * RATE[c];
      const i = Math.floor(t);
      const f = t - i;
      const k = Math.imul(c + 1, 0x632be5ab) ^ salt;
      let a = Math.imul(i ^ k, 0x9e3779b1);
      a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
      a = (a ^ (a >>> 13)) & 0xffff;
      let b = Math.imul((i + 1) ^ k, 0x9e3779b1);
      b = Math.imul(b ^ (b >>> 15), 0x85ebca6b);
      b = (b ^ (b >>> 13)) & 0xffff;
      wave[c] = (a + (b - a) * f * f * f * (f * (f * 6 - 15) + 10)) / 32767.5 - 1;
    }
  }

  // Where paw k lands, in figure space, into mem[QX], mem[QZ]: half a stance ahead of its place while she runs, at its place while she stands.
  function aim(k) {
    const g = k >> 1;
    mem[QX] = HOME[g] + mem[CENTRE + g] + (clocked ? 0.5 * mem[BETA + g] * mem[LAMBDA] + LX[k] : T.step.ahead * mem[SPEED]);
    mem[QZ] = (k & 1 ? 1 : -1) * TRACK0 * mem[TRACK + g] + (clocked ? LZ[k] : 0);
  }

  // The step paw k has just begun is its own: where it comes down, a little off its place and on the flattest ground near it, and how high it is carried.
  function draw(k) {
    const g = k >> 1;
    const a = T.vary.amount * (1 - wt[STAND]);
    LX[k] = a * T.vary.land[0] * wave[N_LAND + k];
    LZ[k] = a * T.vary.land[1] * wave[N_SIDE + k];
    LL[k] = 1 + a * T.vary.lift * wave[N_LIFT + k];
    if (!surface || !(a > 0)) return;
    // where it will come down, seen from where she is now: the ground there, and a little behind and ahead of it
    aim(k);
    const at = mem[QX] + (1 - W[k]) * (1 - mem[BETA + g]) * mem[LAMBDA];
    const far = T.vary.foothold[0], half = T.vary.foothold[1];
    const lie = 2 * half * Math.tan(mem[SLOPE]);
    let best = 0, least = 1e9;
    for (let i = -1; i <= 1; i++) {
      mem[QX] = at + i * far - half;
      ground();
      const y0 = mem[GY];
      mem[QX] = at + i * far + half;
      ground();
      const step = Math.abs(mem[GY] - y0 - lie) + (i ? T.vary.foothold[2] : 0);
      if (step < least) {
        least = step;
        best = i;
      }
    }
    LX[k] += best * far;
  }

  // 1 while both paws of pair g are lifted and early in their swing.
  function early(g) {
    const a = g * 2, b = a + 1;
    return !down[a] && !down[b] && W[a] > 0.05 && W[a] < 0.45 && W[b] > 0.05 && W[b] < 0.45 ? 1 : 0;
  }

  // Every paw where the beat has it now: after she is placed, and after a frame longer than half a stride.
  function seedLegs() {
    for (let k = 0; k < 4; k++) {
      const g = k >> 1;
      const b = mem[BETA + g];
      aim(k);
      X1[k] = mem[QX];
      Z1[k] = mem[QZ];
      if (clocked && psi[k] >= b) {
        // in the air: it left the ground a stance length behind where it lands
        X0[k] = mem[QX] -= b * mem[LAMBDA];
        Z0[k] = Z1[k];
        ground();
        GS[k] = mem[GY];
        W[k] = (psi[k] - b) / (1 - b);
        LA[k] = 0;
        down[k] = 0;
        tapping[k] = 0;
      } else {
        if (clocked) mem[QX] -= psi[k] * mem[LAMBDA];
        plant(k);
      }
    }
  }

  // Which paws are down: lifts and landings on the beat while she runs, single steps back under her while she stands.
  function steps() {
    const h = mem[DT];
    const f = 1 - Math.exp(-h / T.swing.aim);
    const late = 1 - Math.exp(-h / T.swing.catch);
    for (let k = 0; k < 4; k++) {
      const g = k >> 1;
      const b = mem[BETA + g];
      // where it lands moves gently when the gait changes
      aim(k);
      X1[k] += (mem[QX] - X1[k]) * f;
      Z1[k] += (mem[QZ] - Z1[k]) * f;
      if (clocked && !down[k] && h > 0) {
        // and no further ahead than the leg finds the ground still folded for the landing, from the height its joint is at
        const up = JY[k] - GS[k], far = RLAND[g] * RLAND[g] - up * up;
        const most = JX[k] + (far > 0 ? Math.sqrt(far) : 0);
        if (X1[k] > most) X1[k] = most;
      }
      if (clocked) {
        const p = psi[k];
        const ideal = (p - b) / (1 - b);
        if (down[k]) {
          if (p >= b && ideal < 0.8) {
            // within the frame: it left the ground where the beat had it lift, not where this frame finds it
            const part = Math.min(p - b, mem[DPHI]);
            liftOff(k);
            X0[k] += part * mem[LAMBDA];
            W[k] = part / (1 - b);
            draw(k);
          }
        } else {
          // with the beat; a paw the beat has left behind catches up, but never in a snap
          let dw = mem[DPHI] / (1 - b);
          // a paw early in its swing that a longer stance now has down goes on with its swing
          const gap = (p < b ? (W[k] > 0.5 ? 1.02 : 0) : ideal) - W[k] - dw;
          if (gap > 0) dw += Math.min(gap * late, h / T.swing.least);
          else if (p >= b && gap < -0.02) dw *= Math.max(0.4, 1 + 3 * gap); // ahead of a beat that has moved later, it takes its time
          W[k] += dw;
          if (W[k] >= 1) {
            // within the frame: the ground has gone back under her since it landed
            mem[QX] = X1[k] - Math.min(W[k] - 1, mem[DPHI] / (1 - b)) * (1 - b) * mem[LAMBDA];
            mem[QZ] = Z1[k];
            plant(k);
          }
        }
      } else if (down[k]) {
        // standing: a paw too far from its place steps back to it, one of a pair at a time
        const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
        const ox = dx * mem[CH] - dz * mem[SH] - X1[k], oz = dx * mem[SH] + dz * mem[CH] - Z1[k];
        const off = Math.sqrt(ox * ox + oz * oz);
        const tap = g === 0 && mem[TAPS] > 0 && mem[TAP_T] <= 0 && (mem[TAPS] & 1) === (k & 1);
        if ((off > T.step.off || tap) && down[k ^ 1] && down[k ^ 2]) {
          liftOff(k);
          if (tap) {
            tapping[k] = 1;
            mem[TAPS] -= 1;
            mem[TAP_T] = T.step.time * 1.15;
          }
        }
      } else {
        W[k] += h / T.step.time;
        if (W[k] >= 1) {
          mem[QX] = tapping[k] ? X0[k] : X1[k];
          mem[QZ] = tapping[k] ? Z0[k] : Z1[k];
          plant(k);
        }
      }
    }
  }

  // Each pad's place in figure space and its paw's turn this frame; the joints are those of the trunk as last solved.
  function place() {
    const h = mem[DT];
    for (let k = 0; k < 4; k++) {
      const g = k >> 1;
      if (down[k]) {
        const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
        PX[k] = dx * mem[CH] - dz * mem[SH];
        PZ[k] = dx * mem[SH] + dz * mem[CH];
        PY[k] = AY[k] - mem[OY];
        PE[k] = 0;
        continue;
      }
      const w = W[k] > 1 ? 1 : W[k];
      const e = w * w * (3 - 2 * w);
      // a curve in her own frame from where it lifted to where it lands. It leaves the ground at the ground's speed and meets it at the
      // ground's speed: a short way back with the ground as it lifts, and ahead of its place, coming back, before it lands
      const run = clocked ? (1 - mem[BETA + g]) * mem[LAMBDA] : mem[SPEED] * T.step.time;
      const t0 = T.swing.trail[g], t1 = T.swing.reach[g];
      const back = t0 * (1 - Math.exp(-w / t0)) * (1 - w) * (1 - w), fore = t1 * (1 - Math.exp((w - 1) / t1)) * w * w;
      const tx = tapping[k] ? X0[k] : X1[k], tz = tapping[k] ? Z0[k] : Z1[k];
      PX[k] = mem[QX] = X0[k] + (tx - X0[k]) * e - run * (back - fore);
      PZ[k] = mem[QZ] = Z0[k] + (tz - Z0[k]) * e;
      ground();
      GS[k] += (mem[GY] - GS[k]) * (h > 0 ? 1 - Math.exp(-h / T.swing.smooth) : 0);
      // the arc: up early, the hind paw sooner, level on top, and down late; level too where it leaves the ground and where it comes to it
      const rise = clocked ? mem[LIFT + g] * LL[k] : tapping[k] ? T.step.tap : T.lift[g][STAND];
      const up = Math.min(w / T.arc.up[g], 1), dn = Math.min((1 - w) / T.arc.down[g], 1);
      let y = GS[k] + rise * up * up * (3 - 2 * up) * dn * dn * (3 - 2 * dn);
      // passing under its joint a paw keeps its distance: a leg folded tighter than this whips round
      const by = PX[k] - JX[k], room = T.swing.tuck[g] * T.swing.tuck[g] - by * by;
      if (room > 0 && y > JY[k] - Math.sqrt(room)) y = JY[k] - Math.sqrt(room);
      const least = mem[GY] + T.swing.clear * Math.sin(Math.PI * w);
      if (y < least) y = least;
      // in the air her paws hang under her on the line of her body, until the ground comes up to them
      const hang = PX[k] * Math.tan(mem[REF]) - T.leap.sag;
      if (hang > y) y += (hang - y) * mem[AIR];
      PY[k] = y;
      CL[k] = y - mem[GY];
      // the paw folds back as it is carried, the hind paw trails early in its swing, and the toes lift as it reaches for the ground
      const much = clocked ? Math.min(Math.max(mem[LIFT + g] / T.lift[g][GALLOP], 0.25), 1) : 0.25;
      const s0 = Math.min(w / 0.25, 1), s1 = Math.min(Math.max((w - 0.6) / 0.4, 0), 1), toe = Math.sin(Math.PI * s1);
      let fold = 0;
      if (g) fold = Math.sin(Math.PI * Math.min(w / T.paw.trail, 1));
      else {
        const a = Math.min(w / 0.35, 1), b = Math.min((1 - w) / 0.45, 1);
        fold = Math.sqrt(a * a * (3 - 2 * a) * b * b * (3 - 2 * b));
      }
      PE[k] = LA[k] * (1 - s0 * s0 * (3 - 2 * s0)) - T.paw.fold[g] * much * fold * fold + T.paw.toe[g] * much * toe * toe;
    }
  }

  // The spine from the heights of hips and shoulders, her middle and the spine's arch: pelvis, loin and chest, then the four leg joints.
  function trunk() {
    const flex = mem[FLEX];
    const fl = T.spine.loin * flex;
    const c1 = Math.cos(fl), s1 = -Math.sin(fl), c2 = Math.cos(flex), s2 = -Math.sin(flex);
    // from hips to shoulders in the pelvis's frame
    const vx = HS_X + oC[0] * c1 - oC[1] * s1 + oSh[0] * c2 - oSh[1] * s2;
    const vy = HS_Y + oC[0] * s1 + oC[1] * c1 + oSh[0] * s2 + oSh[1] * c2;
    const len = Math.sqrt(vx * vx + vy * vy);
    const lie = Math.asin(Math.min(Math.max((mem[SH_Y] - mem[HIP_Y]) / len, -0.95), 0.95));
    const tp = lie - Math.atan2(vy, vx);
    const hx = mem[XC] - 0.5 * len * Math.cos(lie);
    const cp = Math.cos(tp), sp = Math.sin(tp);
    mem[PITCH_P] = tp;
    mem[PITCH_C] = tp - flex;
    mem[HIP_X] = hx;
    mem[SH_X] = hx + len * Math.cos(lie);
    // the whole body turned and leant about the ground under her
    E[0] = mem[YAW];
    E[1] = 0;
    E[2] = mem[ROLL];
    turns(E, V, QB);
    V[V0] = hx - (oHip[0] * cp - oHip[1] * sp);
    V[V0 + 1] = mem[HIP_Y] - (oHip[0] * sp + oHip[1] * cp);
    V[V0 + 2] = mem[SWAY];
    rotate(V, QB, V, V0, Q.p, 0);
    // pelvis, then loin and chest, which undo half the bend each and carry the spine's turn
    E[0] = tp;
    about(2, QT);
    E[0] = -0.5 * mem[BEND];
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = mem[P_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, V, QT);
    mul(V, QB, V, QT, V, QP);
    E[0] = -fl;
    about(2, QT);
    E[0] = 0.5 * (mem[BEND] + mem[C_YAW]);
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = -mem[P_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, Q.q, ix.loin * 4);
    mul(V, QP, Q.q, ix.loin * 4, V, QL);
    E[0] = fl - flex;
    about(2, QT);
    E[0] = 0.5 * (mem[BEND] + mem[C_YAW]);
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = mem[C_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, Q.q, ix.chest * 4);
    mul(V, QL, Q.q, ix.chest * 4, V, QC);
    for (let c = 0; c < 4; c++) Q.q[ix.pelvis * 4 + c] = V[QP + c];
    // the chest's joint, then the leg joints
    rotate(V, QP, oL, 0, V, V0);
    rotate(V, QL, oC, 0, V, V1);
    V[V1] += Q.p[0] + V[V0];
    V[V1 + 1] += Q.p[1] + V[V0 + 1];
    V[V1 + 2] += Q.p[2] + V[V0 + 2];
    for (let k = 0; k < 4; k++) {
      rotate(V, k < 2 ? QC : QP, joint, k * 3, V, V0);
      JX[k] = (k < 2 ? V[V1] : Q.p[0]) + V[V0];
      JY[k] = (k < 2 ? V[V1 + 1] : Q.p[1]) + V[V0 + 1];
      JZ[k] = (k < 2 ? V[V1 + 2] : Q.p[2]) + V[V0 + 2];
      if (k > 1) continue;
      rotate(V, QC, pivot, k * 3, V, V0);
      BX[k] = V[V1] + V[V0];
      BY[k] = V[V1 + 1] + V[V0 + 1];
    }
  }

  // The shoulder blades: each turns on the ribs with its limb, lower end forward as the paw reaches, and carries the shoulder joint with it.
  // By the limb's lean as last solved, so the trunk and the legs of this frame are solved once.
  function blades(ease) {
    const f = !ease ? 0 : fresh ? 1 : 1 - Math.exp(-mem[DT] / T.blade.ease);
    for (let k = 0; k < 2; k++) {
      BT[k] += (Math.min(Math.max(T.blade.turn * BL[k], LIMITS.scapula[0]), LIMITS.scapula[1]) - BT[k]) * f;
      const c = Math.cos(BT[k]), sn = Math.sin(BT[k]);
      const mx = BVX * c - BVY * sn - BVX, my = BVX * sn + BVY * c - BVY + BS[k];
      joint[k * 3] = oSh[0] + mx;
      joint[k * 3 + 1] = oSh[1] + my;
      let o = scapula[k] * 4;
      Q.q[o] = 0;
      Q.q[o + 1] = 0;
      Q.q[o + 2] = Math.sin(0.5 * BT[k]);
      Q.q[o + 3] = Math.cos(0.5 * BT[k]);
      if (!Q.blade) continue;
      o = k * 4;
      Q.blade[o] = 0;
      Q.blade[o + 1] = BS[k];
      Q.blade[o + 2] = mx;
      Q.blade[o + 3] = my;
    }
  }

  // How far each fore limb leans from where its blade turns to its pad, against the chest: what the blades turn by next.
  function leans() {
    for (let k = 0; k < 2; k++) BL[k] = Math.atan2(PX[k] - BX[k], Math.max(0.05, BY[k] - PY[k])) - mem[PITCH_C] - BLADE0;
  }

  // What the stride asks of end g of her (0 shoulders, 1 hips), about its mean height. It falls free while neither paw of its pair stands, and
  // while one does it is turned about and thrown up for just the flight that follows: where it is in that now, the height and the speed
  // upward it should leave the ground with, and how long its pair still stands. So her rise and fall are those of a body under gravity with
  // these footfalls, whatever the gait: none in a walk, next to none in a trot, a bound at each end in a gallop. Read off the clock alone.
  function rhythm(g) {
    const a = g * 2, beta = mem[BETA + g];
    let z = 0, v = 0, rem = 0, off = 0;
    if (clocked && !fresh && ST.cadence > 0.2) {
      const stride = 1 / ST.cadence;
      const pa = psi[a], pb = psi[a + 1];
      // the other paw of the pair lands this share of a stride after the first: near enough and the two stand as one support
      const d = (pa - pb + 1) % 1;
      const joined = Math.min(d, 1 - d) < beta;
      const first = joined ? (d < 0.5 ? pa : pb) : pa < pb ? pa : pb;
      const held = joined ? Math.min(d, 1 - d) + beta : beta;
      const flight = joined ? 1 - held : pa < pb ? d - beta : 1 - d - beta;
      if (first < held) rem = (held - first) * stride;
      if (flight > 0) {
        // in a gallop the other pair stands while this one flies, and she is one body: its push carries a part of this end
        const fall = G * (1 - T.body.carry * wt[GALLOP]);
        const H = held * stride;
        const F = Math.min(flight * stride, (T.body.turn * H) / fall);
        // she leaves the ground a little under her mean height, so that over the whole stride she is at it
        z = -(fall * F * (F - H)) / 12;
        v = 0.5 * fall * F;
        // a dip while the pair stands, an arc while it flies
        const s = first / held, f = Math.min((first - held) / flight, 1);
        off = first < held ? z - 0.5 * fall * F * H * s * (1 - s) : z + 0.5 * fall * F * F * f * (1 - f);
      }
    }
    mem[RZ + g] = z;
    mem[RV + g] = v;
    mem[RV + 2 + g] = rem;
    mem[RO + g] = off;
  }

  // Her muscles (muscle.js): the stride as planned goes in, and what the forces make of it comes back: the heights of her two ends, the
  // bend of her back, her roll, the slide of her blades, and where each lifted leg's own muscles have swung it. on: whether the muscles may be in charge.
  function muscles(on) {
    const zs = mem[ASKED], zh = mem[ASKED + 1], lift = mem[ASKED + 2];
    const h = mem[DT];
    const tanRef = Math.tan(mem[REF]);
    const es = lift + mem[SH_X] * tanRef, eh = lift + mem[HIP_X] * tanRef;
    // use 1: her muscles work to the stride and show in her flesh, and her bones keep to the stride as planned; use 2: her trunk is theirs
    // (shown only, they work on through a leap and a landing: every stop and start of them is a cold path)
    const live = T.body.use > 1 ? on : T.body.use > 0 && clocked && mem[SITS] < 0.02;
    mem[MODEL] = live && T.body.use > 1 ? Math.min(mem[MODEL] + h / T.body.blend, 1 - mem[AIR]) : Math.max(mem[MODEL] - h / T.body.out, 0);
    if (!(mem[MODEL] > 0)) mem[MODEL] = 0;
    io[IO.DT] = h;
    io[IO.ON] = live ? 1 : 0;
    io[IO.RUN] = mem[DPHI] * mem[LAMBDA];
    io[IO.DPHI] = mem[DPHI];
    io[IO.Z0] = zs - mem[DROP];
    io[IO.Z0 + 1] = zh - mem[DROP + 1];
    io[IO.LEAD] = T.body.height > 0 ? 0 : 1;
    io[IO.ZP] = mem[SH_Y] - es;
    io[IO.ZP + 1] = mem[HIP_Y] - eh;
    for (let g = 0; g < 2; g++) {
      io[IO.ZR + g] = io[IO.Z0 + g] + mem[RZ + g];
      io[IO.VR + g] = mem[RV + g];
      io[IO.REM + g] = mem[RV + 2 + g];
    }
    io[IO.DUTY] = mem[BETA];
    io[IO.DUTY + 1] = mem[BETA + 1];
    io[IO.PITCH] = 0.5 * (mem[PITCH_P] + mem[PITCH_C]);
    io[IO.BEND] = mem[FLEX];
    for (let k = 0; k < 4; k++) {
      const g = k >> 1, e = g ? eh : es;
      io[IO.JX + k] = g ? JX[k] : BX[k];
      io[IO.JY + k] = g ? JY[k] - mem[HIP_Y] : BY[k] - mem[SH_Y];
      io[IO.PX + k] = PX[k];
      io[IO.PY + k] = PY[k] - e;
      io[IO.PA + k] = PE[k];
      io[IO.PSI + k] = psi[k];
      io[IO.SIDE + k] = PZ[k];
      io[IO.ON0 + k] = was[k];
      io[IO.ON1 + k] = down[k];
      // when in the frame it lifted or landed
      const b = mem[BETA + g];
      io[IO.AT + k] = was[k] !== down[k] && mem[DPHI] > 1e-9 ? 1 - Math.min(Math.max(((down[k] ? W[k] - 1 : W[k]) * (1 - b)) / mem[DPHI], 0), 1) : -1;
      if (down[k] || was[k]) {
        const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
        io[IO.GX + k] = dx * mem[CH] - dz * mem[SH];
        io[IO.GY + k] = AY[k] - mem[OY] - e;
      }
    }
    if (live) {
      if (h > 0 && body.advance()) mem[MODEL] = 0;
      mem[SHOWN] = 1;
    } else if (mem[SHOWN] > 0) {
      body.hold();
      mem[SHOWN] = 0;
    }
    // the bend of her back shows along its whole length: rounded as she gathers, hollow as she stretches (flesh.js)
    const bend = T.body.use > 0 ? mem[FLEX] / T.body.arch : 0;
    io[IO.FLESH + 10] = Math.min(Math.max(bend, 0), 1);
    io[IO.FLESH + 11] = Math.min(Math.max(-bend, 0), 1);
    const show = h > 0 ? 1 - Math.exp(-h / T.body.flesh) : 0;
    const flesh = Q.flesh;
    for (let i = 0; i < 12; i++) {
      FL[i] += (io[IO.FLESH + i] - FL[i]) * show;
      if (flesh) flesh[i] = FL[i];
    }
    const m = mem[MODEL] * mem[MODEL] * (3 - 2 * mem[MODEL]);
    BS[0] = io[IO.SLIDE] * m;
    BS[1] = io[IO.SLIDE + 1] * m;
    if (!(m > 0)) {
      PG.fill(0);
      return;
    }
    // her chest hangs between her blades: where a blade has slid up the ribs under its leg's push, it is the chest that has sunk
    mem[SH_Y] += (io[IO.Z] + es - mem[SH_Y]) * m * T.body.height - Math.max(BS[0], BS[1]);
    mem[HIP_Y] += (io[IO.Z + 1] + eh - mem[HIP_Y]) * m * T.body.height;
    mem[FLEX] += (io[IO.FLEX] - mem[FLEX]) * m;
    mem[ROLL] += io[IO.ROLL] * m;
    blades(false);
    trunk();
    for (let k = 0; k < 4; k++) {
      // a planted paw's pastern gives as its muscles have it under her weight: no more than paw, and no faster than give lets it
      const want = down[k] ? Math.min(Math.max(io[IO.PAW + k] - PE[k], -T.body.paw), T.body.paw) * m : 0;
      PG[k] += Math.min(Math.max(want - PG[k], -T.body.give * h), T.body.give * h);
      // a leg near its full length has no slack for it
      const jx = PX[k] - JX[k], jy = PY[k] - JY[k], jz = PZ[k] - JZ[k];
      const room = Math.min(Math.max((RMAX[k >> 1] - Math.sqrt(jx * jx + jy * jy + jz * jz)) / T.body.slack, 0), 1);
      PE[k] += PG[k] * room * room * (3 - 2 * room);
      if (down[k] || !(T.body.swing > 0)) continue;
      // a lifted leg is where its muscles have swung it; over the last of its swing it comes to where the stride lands it
      const g = k >> 1;
      const w = W[k] > 1 ? 1 : W[k];
      const t = Math.min(Math.max((w - T.body.land[0]) / (T.body.land[1] - T.body.land[0]), 0), 1);
      const share = T.body.swing * m * (1 - t * t * (3 - 2 * t));
      const len = io[IO.LEN + k], a = io[IO.TURN + k];
      const x = PX[k] + ((g ? JX[k] : BX[k]) + len * Math.sin(a) - PX[k]) * share;
      let y = PY[k] + ((g ? JY[k] : BY[k] + BS[k]) - len * Math.cos(a) - PY[k]) * share;
      mem[QX] = x;
      mem[QZ] = PZ[k];
      ground();
      const least = mem[GY] + T.swing.clear * Math.sin(Math.PI * w);
      if (y < least) y = least;
      PX[k] = x;
      PY[k] = y;
      CL[k] = y - mem[GY];
    }
  }

  // A planted paw must stay in reach: her body sinks a little for it, and a paw too far gone lets go. Returns 1 when the trunk has to be solved again.
  function reach() {
    let needS = 0, needH = 0;
    const hind = mem[SITS] < 0.02;
    for (let k = 0; k < 4; k++) {
      if (!down[k] || (k > 1 && !hind)) continue;
      const g = k >> 1;
      const zo = (k & 1 ? 1 : -1) * ZOFF[g];
      const dx = PX[k] - JX[k], dz = PZ[k] - JZ[k];
      const far = RMAX[g] * RMAX[g] - dx * dx - dz * dz + zo * zo;
      const over = far > T.stretch.flat * T.stretch.flat ? JY[k] - PY[k] - Math.sqrt(far) : 1;
      // a paw that has just landed is worth a deeper sink than one about to lift, and one that lifts with the next frame none; one that came down a moment before its beat has just landed too
      const p = psi[k] > 0.9 ? psi[k] - 1 : psi[k];
      // at a gallop a leg at its full length behind her has done its work and lets go: her body is not pulled down after it
      if (over > (!clocked ? T.stretch.crouch : p < 0.5 * mem[BETA + g] ? T.stretch.deep : T.stretch.crouch + (T.stretch.room - T.stretch.crouch) * wt[GALLOP])) {
        liftOff(k);
        if (clocked) W[k] = Math.min(Math.max((p - mem[BETA + g]) / (1 - mem[BETA + g]), 0), 0.5);
      } else if (g) {
        if (over > needH) needH = over;
      } else if (over > needS) needS = over;
    }
    // she sinks no faster than `sink`: for a frame or two the leg is at full stretch and the pad a few mm off its place
    const sink = fresh ? 1 : T.stretch.sink * mem[DT];
    if (needS > sink) needS = sink;
    if (needH > sink) needH = sink;
    mem[DROP] += needS;
    mem[DROP + 1] += needH;
    if (needS <= 1e-6 && needH <= 1e-6) return 0;
    mem[SH_Y] -= needS;
    mem[HIP_Y] -= needH;
    return 1;
  }

  // A planted paw her leg cannot reach yet hangs over its place at full stretch until her body has come down to it.
  function hang() {
    const hind = mem[SITS] < 0.02;
    for (let k = 0; k < 4; k++) {
      held[k] = 0;
      if (!down[k] || (k > 1 && !hind)) continue;
      const g = k >> 1;
      const zo = (k & 1 ? 1 : -1) * ZOFF[g];
      const dx = PX[k] - JX[k], dz = PZ[k] - JZ[k];
      const far = RMAX[g] * RMAX[g] - dx * dx - dz * dz + zo * zo;
      if (far <= 0) continue;
      const over = JY[k] - PY[k] - Math.sqrt(far);
      if (over > 1e-4) {
        PY[k] += over;
        held[k] = 1;
      }
    }
  }

  // A lifted leg that falls short comes down elsewhere than its path was laid over the ground for, and a stone's edge may be there: it turns
  // at its upper joint, and past that joint's limit folds or opens, until its pad is clear of the ground under it.
  function clearOf(k) {
    const g = k >> 1, eps = fit[2], tilt = fit[3], zo = (k & 1 ? 1 : -1) * ZOFF[g];
    const gp = mem[GP], gy = mem[GY], bend = mem[g ? PITCH_P : PITCH_C];
    const fx = L1[g] * Math.cos(A1[g]) + PR[g] * Math.cos(PV0[g] + eps), fy = L1[g] * Math.sin(A1[g]) + PR[g] * Math.sin(PV0[g] + eps);
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let i = 0; i < 6; i++) {
      const t1 = fit[0], kn = fit[1], c = Math.cos(t1), s = Math.sin(t1);
      const x = fx + L2[g] * Math.cos(A2[g] + kn), y = fy + L2[g] * Math.sin(A2[g] + kn);
      const px = x * c - y * s, py = x * s + y * c;
      mem[QX] = JX[k] + px;
      mem[QZ] = JZ[k] + py * st + zo * ct;
      ground();
      const short = mem[GY] + T.swing.graze - (JY[k] + py * ct - zo * st);
      if (short <= 0) break;
      const rel = t1 - bend - TAU * Math.round((t1 - bend) / TAU);
      const by = Math.abs(px) < 0.02 ? 0 : Math.min(Math.max(short / (ct * px), -0.2), 0.2);
      const turn = Math.min(Math.max(rel + by, ULO[g]), UHI[g]) - rel;
      if (by * turn > 0 && Math.abs(turn) > 1e-4) {
        fit[0] = t1 + turn;
        continue;
      }
      // a leg swept back lifts its paw by opening, one under her by folding
      const rise = ct * L2[g] * Math.cos(t1 + A2[g] + kn);
      if (Math.abs(rise) < 0.02) break;
      fit[1] = Math.min(Math.max(kn + Math.min(Math.max(short / rise, -0.2), 0.2), KLO[g]), KHI[g]);
      if (fit[1] === kn) break;
    }
    mem[GP] = gp;
    mem[GY] = gy;
  }

  // Leg k from its joint to its pad, tilted to reach across. The paw keeps its turn against the upper bone but for PE: the two of them are
  // one piece and the lower bone the other, so one fold opens and shuts the whole leg and no two bones can come straight in a line.
  function solve(k) {
    const g = k >> 1;
    const zo = (k & 1 ? 1 : -1) * ZOFF[g];
    const dx = PX[k] - JX[k], dy = PY[k] - JY[k], dz = PZ[k] - JZ[k];
    let py = dy * dy + dz * dz - zo * zo;
    py = -Math.sqrt(py > 1e-6 ? py : 1e-6);
    let tilt = Math.atan2(dz, dy) - Math.atan2(zo, py);
    tilt -= TAU * Math.round(tilt / TAU);
    const a = L1[g], b = L2[g], d2 = dx * dx + py * py;
    let eps = PE[k], kn = 0, t1 = 0;
    // three times at the most: the paw's own joint may hold its turn back, which changes the length the fold has to make up
    for (let pass = 0; pass < 3; pass++) {
      const fx = a * Math.cos(A1[g]) + PR[g] * Math.cos(PV0[g] + eps), fy = a * Math.sin(A1[g]) + PR[g] * Math.sin(PV0[g] + eps);
      const f2 = fx * fx + fy * fy;
      const c = (d2 - f2 - b * b) / (2 * b * Math.sqrt(f2));
      // the elbow folds the forearm forward of that piece, the stifle the shank back of it
      kn = Math.atan2(fy, fx) + (g ? -1 : 1) * Math.acos(c < -1 ? -1 : c > 1 ? 1 : c) - A2[g];
      kn = Math.min(Math.max(kn, KLO[g]), KHI[g]);
      t1 = Math.atan2(py, dx) - Math.atan2(fy + b * Math.sin(A2[g] + kn), fx + b * Math.cos(A2[g] + kn));
      const turn = eps - kn;
      if (pass > 1) break;
      if (turn < PLO[g]) eps = PLO[g] + kn;
      else if (turn > PHI[g]) eps = PHI[g] + kn;
      else break;
    }
    t1 -= TAU * Math.round(t1 / TAU);
    // the upper bone turns only so far from rest: past that the leg falls short, which only a paw in the air asks for
    let rel = t1 - mem[g ? PITCH_P : PITCH_C];
    rel -= TAU * Math.round(rel / TAU);
    // a planted paw is worth a little more turn than one in the air: it must stay where it stands
    const more = down[k] ? T.joint.planted : 0;
    const past = rel < ULO[g] - more || rel > UHI[g] + more;
    if (past) t1 += Math.min(Math.max(rel, ULO[g] - more), UHI[g] + more) - rel;
    if (!down[k] && clocked && (past || d2 > RMAX[g] * RMAX[g])) {
      fit[0] = t1;
      fit[1] = kn;
      fit[2] = eps;
      fit[3] = tilt;
      clearOf(k);
      t1 = fit[0];
      kn = fit[1];
    }
    const t2 = t1 + kn;
    let th = t1 + eps;
    if (th < t2 + PLO[g]) th = t2 + PLO[g];
    else if (th > t2 + PHI[g]) th = t2 + PHI[g];
    PA[k] = th;
    // the upper bone in the leg's tilted plane, seen from its parent; the two below it turn in that plane
    const ca = Math.cos(0.5 * tilt), sa = Math.sin(0.5 * tilt), ct = Math.cos(0.5 * t1), st = Math.sin(0.5 * t1);
    V[QT] = sa * ct;
    V[QT + 1] = -sa * st;
    V[QT + 2] = ca * st;
    V[QT + 3] = ca * ct;
    mulConj(V, k < 2 ? QC : QP, V, QT, Q.q, upper[k] * 4);
    let o = lower[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * (t2 - t1));
    Q.q[o + 3] = Math.cos(0.5 * (t2 - t1));
    o = paw[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * (th - t2));
    Q.q[o + 3] = Math.cos(0.5 * (th - t2));
    // the toes stay flat on the ground while the paw rolls over them; carried, they curl, and open again before they land
    const w = W[k] > 1 ? 1 : W[k];
    const shut = Math.min(Math.max(w / 0.15, 0), 1) * (1 - Math.min(Math.max((w - 0.55) / 0.3, 0), 1));
    // (over the last of the swing they come to lie as the ground will have them, so that landing moves them by nothing)
    const flat = Math.min(Math.max((w - 0.75) / 0.25, 0), 1), lie = (down[k] ? AP[k] : Math.min(Math.max(Math.atan(mem[GP]), -T.paw.slope), T.paw.slope)) - th;
    const want = down[k] ? lie : -T.toes.curl * shut * shut * (3 - 2 * shut) + (T.toes.open * Math.min(Math.max((w - 0.7) / 0.2, 0), 1) * (1 - flat) + lie * flat) * flat * (3 - 2 * flat) + T.toes.open * Math.min(Math.max((w - 0.7) / 0.2, 0), 1) * (1 - flat * flat * (3 - 2 * flat));
    TOE[k] += (Math.min(Math.max(want, LIMITS.toes[0]), LIMITS.toes[1]) - TOE[k]) * (fresh ? 1 : 1 - Math.exp(-mem[DT] / (down[k] ? T.toes.down : T.toes.ease)));
    const tt = k > 1 ? TOE[k] * (1 - mem[SITS]) : TOE[k];
    o = toes[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * tt);
    Q.q[o + 3] = Math.cos(0.5 * tt);
  }

  // The hind legs fold into the sit: each bone's turn eased from the leg as solved to the sitting pose.
  function fold() {
    // her hips come down over planted hind paws first; the legs take the sit's fold only over the last of it
    const s = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max((mem[SITS] - T.sit.fold) / (1 - T.sit.fold), 0), 1));
    for (let i = 0; i < 6; i++) {
      const k = 2 + (i >= 3 ? 1 : 0);
      const o = (i % 3 === 0 ? upper[k] : i % 3 === 1 ? lower[k] : paw[k]) * 4;
      const q = Q.q;
      const dot = q[o] * sitLegs[i * 4] + q[o + 1] * sitLegs[i * 4 + 1] + q[o + 2] * sitLegs[i * 4 + 2] + q[o + 3] * sitLegs[i * 4 + 3];
      const f = dot < 0 ? -s : s;
      const x = q[o] * (1 - s) + sitLegs[i * 4] * f, y = q[o + 1] * (1 - s) + sitLegs[i * 4 + 1] * f;
      const z = q[o + 2] * (1 - s) + sitLegs[i * 4 + 2] * f, w = q[o + 3] * (1 - s) + sitLegs[i * 4 + 3] * f;
      const n = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      q[o] = x * n;
      q[o + 1] = y * n;
      q[o + 2] = z * n;
      q[o + 3] = w * n;
    }
  }

  // Springs i0 to i1 run on to the end of the frame: the exact motion of a damped spring, so any frame time is stable.
  function springs(i0, i1) {
    const h = mem[DT];
    for (let i = i0; i < i1; i++) {
      const w = SK[i], z = SZ[i];
      const wd = w * Math.sqrt(1 - z * z);
      const e = Math.exp(-z * w * h);
      const c = Math.cos(wd * h), s = Math.sin(wd * h);
      const y = SX[i] - SG[i], v = SV[i];
      SX[i] = SG[i] + e * (y * c + ((v + z * w * y) / wd) * s);
      SV[i] = e * (v * c - ((z * w * v + w * w * y) / wd) * s);
    }
  }

  // Neck and head: the head looks at the follower's point within limits and keeps its own level while the body rocks under it.
  function head() {
    const st = ST;
    const run = wt[TROT] + wt[GALLOP];
    const sits = mem[SITS];
    // the neck's foot and, roughly, the head
    rotate(V, QC, oN, 0, V, V0);
    const nx = V[V1] + V[V0], ny = V[V1 + 1] + V[V0 + 1], nz = V[V1 + 2] + V[V0 + 2];
    const dx = st.look[0] - mem[OX], dz = st.look[2] - mem[OZ];
    const lx = dx * mem[CH] - dz * mem[SH] - (nx + T.head.eye[0]);
    const ly = st.look[1] - mem[OY] - (ny + T.head.eye[1]);
    const lz = dx * mem[SH] + dz * mem[CH] - nz;
    const far = Math.sqrt(lx * lx + lz * lz);
    const most = T.head.yaw[0] + (T.head.yaw[1] - T.head.yaw[0]) * (1 - run);
    const up = T.head.pitch[1] + (T.head.pitch[2] - T.head.pitch[1]) * Math.max(sits, wt[STAND] * 0.6);
    let yaw = 0, pitch = 0;
    if (far - far === 0 && ly - ly === 0 && far > 0.05) {
      yaw = Math.min(Math.max(Math.atan2(-lz, lx), -most), most);
      pitch = Math.min(Math.max(Math.atan2(ly, far), T.head.pitch[0]), up);
    }
    const camera = st.lookAt === 'camera';
    // her head has a life of its own: it wanders about what she looks at, never with the stride
    const va = T.vary.amount * (1 + T.rest.look * wt[STAND]), hv = T.head.drift; // at rest she has more time to look about
    SG[HEAD_YAW] = Math.min(Math.max(yaw + va * (hv[0] * wave[N_HEAD_Y] + hv[1] * wave[N_HEAD_Y2]), -most), most);
    SG[HEAD_PITCH] = Math.min(Math.max(pitch + va * hv[2] * wave[N_HEAD_P] + T.head.grin * mem[GRIN], T.head.pitch[0]), up);
    SG[HEAD_TILT] = (camera && run < 0.5 ? T.head.tilt * tiltSide : 0) + va * hv[3] * wave[N_HEAD_T];
    SK[HEAD_YAW] = SK[HEAD_PITCH] = SK[HEAD_TILT] = camera ? T.head.rate[1] : T.head.rate[0];
    springs(HEAD_YAW, HEAD_TILT + 1);
    // a shake rolls her head one way and the other, quicker than any spring of hers
    const shake = T.head.shake[0] * mem[SHAKE] * Math.sin(TAU * T.head.shake[1] * st.eventTime);
    const swing = T.head.shake[2] * mem[SHAKE] * Math.cos(TAU * T.head.shake[1] * st.eventTime);
    // in a leap the head follows the body's dive part of the way
    const dive = mem[AIR_PITCH] * mem[AIR] * T.head.air;
    const hp = SX[HEAD_PITCH] + dive;
    // the neck: its carriage for the gait, part of the head's turn, and against the bounce of the shoulders so the head rides level
    let carry = wt[STAND] * T.neck[STAND] + wt[WALK] * T.neck[WALK] + wt[TROT] * T.neck[TROT] + wt[GALLOP] * T.neck[GALLOP];
    carry += T.head.neck * hp + dive - Math.min(Math.max((T.head.steady * mem[BOB]) / NECK, -0.3), 0.3);
    // the neck's carriage wanders, stretches down in a dash, and nods with her breath at rest
    carry += va * hv[4] * wave[N_NECK] - T.dash.neck * mem[DASH] + T.rest.breath * wt[STAND] * Math.sin(mem[PANT]);
    const np = Math.min(Math.max(carry, mem[PITCH_C] + LIMITS.neckPitch[0] * 0.7), mem[PITCH_C] + LIMITS.neckPitch[1] * 0.7);
    E[0] = T.head.share * SX[HEAD_YAW] + 0.5 * mem[BEND];
    E[1] = np;
    E[2] = 0.3 * (SX[HEAD_TILT] + shake);
    turns(E, V, QN);
    mulConj(V, QC, V, QN, Q.q, ix.neck * 4);
    E[0] = SX[HEAD_YAW] + 0.5 * mem[BEND] + swing;
    E[1] = Math.min(Math.max(hp, np - 0.6), np + 0.7);
    E[2] = SX[HEAD_TILT] + shake;
    turns(E, V, QH);
    mulConj(V, QN, V, QH, Q.q, ix.head * 4);
    // the point between the eyes, for the springs and for whoever frames her
    rotate(V, QN, oHead, 0, V, V0);
    const hx = nx + V[V0], hy = ny + V[V0 + 1], hz = nz + V[V0 + 2];
    rotate(V, QH, oEye, 0, V, V0);
    const ex = hx + V[V0], ez = hz + V[V0 + 2];
    eye[0] = mem[OX] + ex * mem[CH] + ez * mem[SH];
    eye[1] = mem[OY] + hy + V[V0 + 1];
    eye[2] = mem[OZ] - ex * mem[SH] + ez * mem[CH];
  }

  // What the springs feel this frame: how the speed of the chest, the hips and the head changed.
  function felt() {
    const h = mem[DT];
    const cy = mem[OY] + V[V1 + 1], hy = mem[OY] + Q.p[1], ey = eye[1];
    if (fresh || !(h > 0)) {
      mem[DVC] = mem[DVH] = mem[DVE] = mem[DVX] = 0;
      if (fresh) mem[C_V] = mem[H_V] = mem[E_V] = 0;
    } else {
      const k = T.kick;
      const cv = (cy - mem[C_Y]) / h, hv = (hy - mem[H_Y]) / h, ev = (ey - mem[E_Y]) / h;
      mem[DVC] = Math.min(Math.max(cv - mem[C_V], -k), k);
      mem[DVH] = Math.min(Math.max(hv - mem[H_V], -k), k);
      mem[DVE] = Math.min(Math.max(ev - mem[E_V], -k), k);
      mem[DVX] = Math.min(Math.max(mem[SPEED] - mem[V_LAST], -k), k);
      mem[C_V] = cv;
      mem[H_V] = hv;
      mem[E_V] = ev;
    }
    mem[C_Y] = cy;
    mem[H_Y] = hy;
    mem[E_Y] = ey;
    mem[V_LAST] = mem[SPEED];
  }

  // Ears, tail, jaw and tongue: hung on springs that the body's motion throws about, with the wind of her speed and the wag on top.
  function loose() {
    const h = mem[DT];
    const v = mem[SPEED] < 0 ? 0 : mem[SPEED];
    const wind = (v * v) / (v * v + T.ear.speed * T.ear.speed);
    const joy = Math.min(Math.max((mem[JOY] - 0.5) * 2, 0), 1);
    const sits = mem[SITS];
    const run = wt[WALK] + wt[TROT] + wt[GALLOP];
    const hp = SX[HEAD_PITCH] + mem[AIR_PITCH] * mem[AIR] * T.head.air;
    const va = T.vary.amount;
    // how the head's turning changed this frame: a quick turn leaves the ears behind
    const flung = Math.min(Math.max(SV[HEAD_YAW] - mem[YAW_V], -T.kick), T.kick);
    mem[YAW_V] = SV[HEAD_YAW];
    // ---- ears: they hang plumb whatever the head does, stream back with speed, and fly at each bound
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      const lop = (e ? 1.1 : 0.92) * (1 + va * T.ear.gust * wave[N_EAR + e]); // the two are never quite alike, and the wind on each comes and goes
      SG[i + BACK] = hp + T.ear.wind[0] * wind * lop + T.dash.ears * mem[DASH] + T.leap.ears * mem[AIR];
      SG[i + OUT] = T.ear.wind[1] * wind * lop + T.ear.fly * mem[SHAKE] + T.leap.ears * mem[AIR];
      SV[i + OUT] += (e ? 1 : -1) * T.ear.turn * flung;
      SG[i + TIP] = T.ear.tip * (SX[i + BACK] - hp);
      SK[i + BACK] = SK[i + OUT] = Math.sqrt(T.ear.spring[0] * T.ear.spring[0] + T.ear.spring[2] * T.ear.spring[2] * v * v);
      SK[i + TIP] = T.ear.tipSpring[0];
      SV[i + BACK] += (T.ear.kick[0] * mem[DVX] - T.ear.kick[1] * mem[DVC]) * lop;
      SV[i + OUT] -= T.ear.kick[2] * mem[DVC] * (2 - lop);
    }
    SG[TAIL_P] = 0;
    SV[TAIL_P] += T.tail.kick * mem[DVH];
    SG[TAIL_Y] = Math.min(Math.max(-0.25 * ST.turn, -0.4), 0.4) + va * T.tail.drift[1] * wave[N_TAIL_Y];
    // the tongue hangs out of one side of her mouth for a while, then the other
    if (va > 0 && mem[CLOCK] >= mem[TONGUE_AT]) {
      tongueSide = -tongueSide;
      mem[TONGUE_AT] = mem[CLOCK] + T.mouth.side[0] + (T.mouth.side[1] - T.mouth.side[0]) * rnd();
    }
    SG[TONGUE_P] = 0;
    SV[TONGUE_P] -= T.mouth.tongue[1] * mem[DVE];
    SG[TONGUE_S] = 0.85 * T.mouth.tongue[0] * tongueSide;
    // the mouth: open and panting, wider with joy and at a run; shut for a moment when she swallows at rest
    mem[PANT] += h * TAU * T.mouth.pant[1] * (1 + va * T.mouth.rate * wave[N_PANT]);
    if (mem[PANT] > 1e4) mem[PANT] -= TAU * Math.floor(mem[PANT] / TAU);
    const pant = (run > 0.5 && wt[GALLOP] > 0.5 ? Math.cos(TAU * (mem[PHASE] - 0.6)) : Math.sin(mem[PANT])) * (1 + va * 0.4 * wave[N_JAW]);
    let open = T.mouth.open[0] - T.mouth.sit * sits * (1 - run) + (T.mouth.open[1] - T.mouth.open[0]) * run + T.mouth.gallop * wt[GALLOP] + T.mouth.open[2] * joy + T.mouth.pant[0] * pant + va * T.mouth.drift * wave[N_JAW] + T.mouth.grin * mem[GRIN];
    if (mem[SWALLOW] > 0) open = 0;
    SG[JAW] = Math.min(Math.max(open, 0), 1);
    if (h > 0) springs(EAR, SPRINGS);
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      if (SX[i + OUT] < 0) {
        SX[i + OUT] = 0;
        if (SV[i + OUT] < 0) SV[i + OUT] = 0;
      }
      SX[i + OUT] = SX[i + OUT] > LIMITS.earLift ? LIMITS.earLift : SX[i + OUT];
      SX[i + BACK] = Math.min(Math.max(SX[i + BACK], T.ear.most[0]), T.ear.most[1]);
      // out is a turn about X that differs in sign left and right; a tilted head lets them hang plumb, but never into the skull
      const side = e ? -1 : 1;
      let lift = side * SX[i + OUT] - SX[HEAD_TILT];
      if (lift * side < -0.08) lift = -0.08 * side;
      const cz = Math.cos(-0.5 * SX[i + BACK]), sz = Math.sin(-0.5 * SX[i + BACK]);
      const cx = Math.cos(0.5 * lift), sx = Math.sin(0.5 * lift);
      let o = ear1[e] * 4;
      Q.q[o] = cz * sx;
      Q.q[o + 1] = sz * sx;
      Q.q[o + 2] = sz * cx;
      Q.q[o + 3] = cz * cx;
      const tip = Math.min(Math.max(SX[i + TIP], -0.8), 0.9);
      o = ear2[e] * 4;
      Q.q[o] = 0;
      Q.q[o + 1] = 0;
      Q.q[o + 2] = Math.sin(-0.5 * tip);
      Q.q[o + 3] = Math.cos(-0.5 * tip);
    }
    // ---- tail: carried up, wagging on its own clock, a wave that runs out to the tip; on the ground and sweeping when she sits
    const rate = (T.tail.rate[0] * sits + (1 - sits) * (T.tail.rate[1] * (1 - run) + T.tail.rate[2] * run)) + T.tail.rate[3] * joy;
    mem[WAG] += h * TAU * rate * (1 + va * T.tail.burst[2] * wave[N_WAG_RATE]);
    mem[SLOW] += h * 1.3;
    if (mem[WAG] > 1e4) mem[WAG] -= TAU * Math.floor(mem[WAG] / TAU);
    // she wags in bursts, each with its own rate and width; joy brings them on
    const over = Math.min(Math.max((wave[N_WAG] - T.tail.burst[0] * run - T.tail.burst[1] * (1 - run) + 0.4 * joy) / 0.3, 0), 1);
    const burst = va > 0 ? 1 - va + va * over * over * (3 - 2 * over) : 1;
    const swing = (T.tail.wag[0] * run + (1 - run) * (T.tail.wag[1] * (1 - sits) + T.tail.wag[2] * sits)) * (0.55 + 0.6 * joy) * (0.82 + 0.18 * Math.sin(mem[SLOW])) * burst * (1 + va * T.tail.burst[3] * wave[N_WAG_W]);
    const lag = TAU * T.tail.wag[3] * 0.16;
    // at a gallop the tail rides the stride: down as her hips drive, up as they gather, a wave that runs out to the tip
    const drive = wt[GALLOP] * Math.min(v / T.gallop.from[1], 1) * (1 + va * 0.35 * wave[N_TAIL_S]);
    const base = T.tail.run[0] * run + T.tail.stand[0] * (1 - run) + va * T.tail.drift[0] * (1 - sits) * wave[N_TAIL_P] - T.leap.tail * mem[AIR];
    E[0] = swing * Math.sin(mem[WAG]) + SX[TAIL_Y];
    E[1] = base + (sit[4] - base) * sits + 0.4 * SX[TAIL_P] + T.tail.stride[0] * drive * Math.cos(TAU * (mem[PHASE] - T.tail.stride[2]));
    E[2] = 0;
    turns(E, V, QT);
    mulConj(V, QP, V, QT, Q.q, ix.tail1 * 4);
    for (let j = 1; j < 3; j++) {
      const carry = T.tail.run[j] * run + T.tail.stand[j] * (1 - run);
      E[0] = 0.9 * swing * Math.sin(mem[WAG] - j * lag) + 0.5 * SX[TAIL_Y];
      E[1] = Math.min(Math.max(carry + (sit[4 + j] - carry) * sits + 0.3 * SX[TAIL_P] + T.tail.stride[1] * drive * Math.cos(TAU * (mem[PHASE] - T.tail.stride[2] - j * T.tail.stride[3])), LIMITS.tail[0]), LIMITS.tail[1]);
      E[2] = 0;
      turns(E, Q.q, (j === 1 ? ix.tail2 : ix.tail3) * 4);
    }
    // ---- jaw and tongue
    const jaw = Math.min(Math.max(SX[JAW], 0), 1);
    let o = ix.jaw * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(-0.5 * dims.jawOpen * jaw);
    Q.q[o + 3] = Math.cos(-0.5 * dims.jawOpen * jaw);
    // the tongue comes out as the mouth opens and slides in a little at each breath
    Q.tongue[0] = (0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max((jaw - 0.08) / (T.mouth.out - 0.08), 0), 1))) * (1 - T.mouth.blade[3] * (0.5 + 0.5 * Math.sin(mem[PANT] + 1)));
    // no further to a side than her lower teeth let it lie
    E[0] = Math.min(Math.max(SX[TONGUE_S], -T.mouth.tongue[0]), T.mouth.tongue[0]);
    E[1] = Math.min(Math.max(SX[TONGUE_P], -T.mouth.tongue[4]), T.mouth.tongue[4]);
    E[2] = 0.6 * E[0];
    turns(E, Q.q, ix.tongue * 4);
    // its blade lies straight on the lower teeth until it is out past them, then hangs over the lip, to the side the tongue lies on;
    // it swings with her bounds and with her breath
    // the blade hangs while the tongue is out; drawn in for a swallow it sinks behind the lower lip before it straightens, so it never
    // pokes out stiffly and never flaps with a breath
    const hung = Math.min(Math.max((Q.tongue[0] - T.mouth.hang[0]) / (T.mouth.hang[1] - T.mouth.hang[0]), 0), 1);
    const hang = hung * hung * (3 - 2 * hung);
    E[0] *= T.mouth.blade[2] * hang;
    E[1] = BLADE_UP * (1 - hang) + hang * Math.min(Math.max(T.mouth.blade[1] * SX[TONGUE_P] + T.mouth.blade[0] * Math.sin(mem[PANT] + 0.5), -0.45), 0.45);
    E[2] = 0.5 * E[0];
    turns(E, Q.q, ix.tongue2 * 4);
    // ---- her face: she blinks by her own clock, whether or not the figure has lids to show it
    if (mem[BLINK] > 0) mem[BLINK] -= h;
    if (mem[CLOCK] >= mem[BLINK_AT]) {
      mem[BLINK] = T.face.blink[2];
      mem[BLINK_AT] = mem[CLOCK] + T.face.blink[0] + (T.face.blink[1] - T.face.blink[0]) * rnd();
    }
    const up = ST.lookAt === 'rider' || ST.lookAt === 'camera' ? T.face.brow[0] * wt[STAND] : 0;
    mem[BROW] += (up - mem[BROW]) * (h > 0 ? 1 - Math.exp(-h / T.face.brow[1]) : 0);
    const f = Q.face;
    if (f) {
      // blink, squint, brow, grin, wince, each 0 to 1
      f[0] = Math.max(mem[BLINK] > 0 ? Math.sin(Math.PI * (1 - mem[BLINK] / T.face.blink[2])) : 0, mem[SHAKE]);
      f[1] = Math.min(T.face.squint[0] * wind + T.face.squint[1] * mem[GRIN] + T.face.squint[2] * joy, 1);
      f[2] = mem[BROW];
      f[3] = Math.min(mem[GRIN] + T.face.grin * joy, 1);
      f[4] = mem[SHAKE];
    }
  }

  // Her idle moments at rest, from her own clock and the seed: she swallows now and then, and taps her front paws while she waits sitting.
  function whims(resting) {
    const h = mem[DT];
    if (mem[SWALLOW] > 0) mem[SWALLOW] -= h;
    if (mem[TAP_T] > 0) mem[TAP_T] -= h;
    if (!resting) {
      mem[IDLE] = 0;
      mem[TAPS] = 0;
      return;
    }
    mem[IDLE] += h;
    if (mem[IDLE] >= mem[SWALLOW_AT]) {
      mem[SWALLOW] = T.mouth.swallow[2];
      mem[SWALLOW_AT] = mem[IDLE] + T.mouth.swallow[0] + (T.mouth.swallow[1] - T.mouth.swallow[0]) * rnd();
    }
    // an ear flicks
    if (mem[IDLE] >= mem[TWITCH_AT]) {
      const i = EAR + (rnd() < 0.5 ? 0 : 3);
      SV[i + BACK] += T.ear.twitch[2];
      SV[i + TIP] -= T.ear.twitch[2];
      mem[TWITCH_AT] = mem[IDLE] + T.ear.twitch[0] + (T.ear.twitch[1] - T.ear.twitch[0]) * rnd();
    }
    if (mem[IDLE] >= mem[TAP_AT] && mem[SITS] > 0.98) {
      mem[TAPS] = T.joy.taps[2] + (rnd() < 0.5 ? 1 : 0);
      mem[TAP_AT] = mem[IDLE] + T.joy.taps[0] + (T.joy.taps[1] - T.joy.taps[0]) * rnd();
      tiltSide = rnd() < 0.5 ? -1 : 1;
    }
  }

  // dt: s of the sim this frame, the same the follower was given (0 while paused holds the pose). state: the follower's. pose: createPose(skeleton), written in place.
  function update(dt, state, pose) {
    const x = +state.x, y = +state.y, z = +state.z, hd = +state.heading;
    // a state that is not finite leaves the pose as it was
    if (!(x - x === 0 && y - y === 0 && z - z === 0 && hd - hd === 0)) return pose;
    Q = pose;
    ST = state;
    const h = dt > 0 ? (dt < LONGEST ? dt : LONGEST) : 0;
    if (state.placed !== placed) fresh = true;
    placed = state.placed;
    mem[DT] = h;
    mem[OX] = x;
    mem[OY] = y;
    mem[OZ] = z;
    mem[CH] = Math.cos(hd);
    mem[SH] = Math.sin(hd);
    mem[S_AT] = state.s;
    mem[D_AT] = state.d;
    mem[GROUND] = state.ground;
    mem[BANK] = state.bank;
    mem[SPEED] = state.speed;
    mem[JOY] = state.excitement;
    mem[LAMBDA] = state.stride > 0.05 ? state.stride : 0.05;
    // how she is turned against the trail, for the ground under each paw
    let yaw = 0;
    mem[ARC] = 1;
    if (psiT) {
      const u = Math.min(Math.max((state.s - S0) / DS, 0), LAST);
      const i = Math.floor(u);
      yaw = hd - (psiT[i] + (psiT[i + 1] - psiT[i]) * (u - i));
      yaw -= TAU * Math.round(yaw / TAU);
      mem[ARC] = Math.max(0.5, 1 + (kappaT[i] + (kappaT[i + 1] - kappaT[i]) * (u - i)) * state.d);
    }
    mem[CY] = Math.cos(yaw);
    mem[SY] = Math.sin(yaw);
    const leap = state.leap.on;
    const name = state.mode;
    const gait = name === 'gallop' || name === 'leap' ? GALLOP : name === 'trot' ? TROT : name === 'walk' ? WALK : STAND;
    const sitting = name === 'sit';

    // ---- the stride: how far the phase ran this frame, by the shortest way round and the whole strides a long frame hides
    mem[PHASE] = state.phase;
    let dphi = state.phase - mem[PHASE_LAST];
    dphi -= Math.round(dphi);
    if (!leap) dphi += Math.round(state.cadence * h * (state.speed < 0 ? -1 : 1) - dphi);
    mem[PHASE_LAST] = state.phase;
    mem[DPHI] = dphi > 0 ? dphi : 0;
    clocked = gait !== STAND && dphi >= 0 && state.speed >= 0;
    // her own two clocks for all that varies: strides run and seconds gone
    mem[COUNT] += mem[DPHI];
    mem[CLOCK] += h;
    waves();
    const va = T.vary.amount;
    const reseed = fresh || dphi > 0.45 || dphi < -0.45;

    // ---- the gaits she is in, the sit, the air
    const f = fresh ? 1 : 1 - Math.exp(-h / T.blend);
    for (let i = 0; i < 4; i++) wt[i] += ((i === gait ? 1 : 0) - wt[i]) * f;
    const sat = mem[SIT];
    mem[SIT] = fresh ? (sitting ? 1 : 0) : Math.min(Math.max(sat + (sitting ? h / T.sit.down : -h / T.sit.up), 0), 1);
    mem[RISING] = mem[SIT] < sat ? 1 : mem[SIT] > sat ? 0 : mem[RISING];
    mem[SITS] = mem[SIT] * mem[SIT] * (3 - 2 * mem[SIT]);
    const sits = mem[SITS];
    mem[AIR] = fresh ? (leap ? 1 : 0) : mem[AIR] + ((leap ? 1 : 0) - mem[AIR]) * (1 - Math.exp(-h / T.leap.turn[leap ? 0 : 1]));
    if (leap) {
      const jump = state.leap;
      const vy = (0.5 * G * jump.time * jump.time - jump.drop) / Math.max(jump.time, 0.05) - G * jump.t;
      mem[AIR_PITCH] = Math.min(Math.max(T.leap.pitch * Math.atan2(vy, Math.max(Math.abs(state.speed), 1)), -T.leap.most), T.leap.most);
    }
    if (!leap) mem[SLOPE] = state.slope;
    mem[REF] = mem[SLOPE] + (mem[AIR_PITCH] - mem[SLOPE]) * mem[AIR];

    // ---- the beat of each paw: the gait's own, eased when the gait changes; the gallop's lead goes to the inside of a turn
    const inside = state.turn > 0 ? 1 : -1;
    const bend = Math.abs(state.turn) > T.gallop.lead[0];
    if (bend) mem[LEAD] += (inside - mem[LEAD]) * (1 - Math.exp(-h / T.gallop.lead[1]));
    if (gait === GALLOP && clocked && !leap) {
      // on a bend that has lasted the fore lead is the inside paw; on the straight she changes it on a whim every few strides
      let want = mem[LEAD_F];
      if (bend) {
        if (mem[LEAD] * inside > 0) want = inside;
      } else if (va > 0 && mem[COUNT] >= mem[LEAD_AT]) want = -want;
      // a pair changes while both its paws are early in their swing, so neither has to hurry or wait on the ground
      if (want !== mem[LEAD_F] && early(0)) {
        mem[LEAD_F] = want;
        mem[LEAD_AT] = mem[COUNT] + T.gallop.swap[0] + (T.gallop.swap[1] - T.gallop.swap[0]) * rnd();
        mem[H_AT] = mem[COUNT] + (va > 0 ? T.gallop.swap[2] + (T.gallop.swap[3] - T.gallop.swap[2]) * rnd() : 0);
      }
      // the hind lead follows a stride or two on: for that long her gallop is transverse, then rotary again
      if (mem[LEAD_H] !== mem[LEAD_F] && mem[COUNT] >= mem[H_AT] && early(1)) mem[LEAD_H] = mem[LEAD_F];
    }
    for (let k = 0; k < 4; k++) {
      // the gallop mirrored for the other lead: the left and right paws of a pair change beats
      let goal = gait === GALLOP && mem[k < 2 ? LEAD_F : LEAD_H] < 0 ? T.beat[GALLOP][k ^ 1] : T.beat[gait === STAND ? WALK : gait][k];
      // no paw keeps perfect time
      if (gait !== STAND) goal += va * T.vary.beat * wave[N_BEAT + k];
      let gap = goal - beat[k];
      gap -= Math.round(gap);
      beat[k] = fresh ? goal : beat[k] + Math.min(Math.max(gap, -T.shift * h), T.shift * h);
      psi[k] = state.phase - beat[k];
      psi[k] -= Math.floor(psi[k]);
    }
    for (let g = 0; g < 2; g++) {
      const slow = Math.min(Math.max((T.trot.duty[2] - Math.abs(state.speed)) / (T.trot.duty[2] - T.trot.duty[1]), 0), 1);
      const duty = wt[0] * T.duty[0] + wt[1] * T.duty[1] + wt[2] * (T.duty[2] + (T.trot.duty[0] - T.duty[2]) * slow) + wt[3] * T.duty[3];
      const far = (wt[0] * T.reach[g][0] + wt[1] * T.reach[g][1] + wt[2] * T.reach[g][2] + wt[3] * T.reach[g][3]) * (1 + va * T.vary.reach * wave[N_REACH + g]);
      mem[BETA + g] = Math.min(Math.max(Math.min(duty, far / mem[LAMBDA]), 0.08), 0.9);
      // on a slope her legs work about the line square to it, as her body lies along it
      mem[LEAN + g] = Math.min(Math.max(T.ground.lean * JOINT_Y[g] * Math.tan(mem[SLOPE]), -T.ground.far), T.ground.far);
      mem[CENTRE + g] = wt[0] * T.centre[g][0] + wt[1] * T.centre[g][1] + wt[2] * T.centre[g][2] + wt[3] * T.centre[g][3] + mem[LEAN + g] + va * T.vary.centre * (1 - wt[0]) * wave[N_CENTRE + g];
      mem[TRACK + g] = wt[0] * T.track[g][0] + wt[1] * T.track[g][1] + wt[2] * T.track[g][2] + wt[3] * T.track[g][3];
      mem[LIFT + g] = wt[0] * T.lift[g][0] + wt[1] * T.lift[g][1] + wt[2] * T.lift[g][2] + wt[3] * T.lift[g][3];
    }
    const bound = state.event === 'bound' ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / 0.5, 0), 1)) : 0;
    // how far into a dash, a shake of the head and a grin she is
    mem[DASH] = state.event === 'dash' ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / T.dash.time, 0), 1)) : 0;
    mem[SHAKE] = state.event === 'shake' ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / T.head.shake[3], 0), 1)) : 0;
    mem[GRIN] = fresh ? 0 : mem[GRIN] + ((state.event === 'grin' ? 1 : 0) - mem[GRIN]) * (1 - Math.exp(-h / 0.2));
    if (bound > 0) {
      mem[LIFT] *= 1 + 0.3 * bound;
      mem[LIFT + 1] *= 1 + 0.3 * bound;
    }

    // ---- paws
    for (let k = 0; k < 4; k++) was[k] = down[k];
    whims((sitting || name === 'stand') && !leap);
    if (reseed) seedLegs();
    else steps();

    // ---- the trunk: heights of shoulders and hips over the ground under each, the arch of the spine, lean and turn
    const v = Math.abs(state.speed);
    const ph = state.phase;
    const joy = Math.min(Math.max((state.excitement - 0.5) * 2, 0), 1);
    const gal = wt[GALLOP] * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max((v - T.gallop.from[0]) / (T.gallop.from[1] - T.gallop.from[0]), 0), 1))) * (0.8 + 0.4 * joy) * (1 + (T.bound.more - 1) * bound) * (1 + T.dash.more * mem[DASH]);
    // every stride has its own size: how far she rises and falls, how deep her back bends, and when
    const big = 1 + va * T.vary.bounce * wave[N_BOUNCE];
    rhythm(0);
    rhythm(1);
    const lively = wt[GALLOP] * (0.8 + 0.4 * joy) * (1 + (T.bound.more - 1) * bound) * (1 + T.dash.more * mem[DASH]);
    let rockS = mem[RO] * lively * (1 + va * T.vary.rock * wave[N_ROCK]);
    let rockH = mem[RO + 1] * lively * (1 + va * T.vary.rock * wave[N_ROCK + 1]);
    let bounce = -T.trot.bounce * wt[TROT] * big * (0.7 + 0.6 * joy) * Math.min(Math.max(v / T.trot.duty[2], 0.4), 1) * Math.cos(2 * TAU * (ph - T.trot.low));
    bounce -= T.walk.bounce * wt[WALK] * Math.cos(2 * TAU * (ph - 0.15));
    bounce += T.bound.hop * bound;
    // a landing is taken up by the front, then the back
    const land = state.landed < 1 ? T.leap.land[0] * Math.exp(-state.landed / T.leap.land[1]) * Math.sin(Math.min(1, state.landed / 0.03) * Math.PI * 0.5) : 0;
    rockS -= land;
    rockH -= 0.4 * land;
    // a step in the ground under her is taken up over a few frames, and half of what her paws stand on lifts her
    const ds = (state.s - mem[S_LAST]) * mem[ARC];
    if (fresh || leap || h <= 0) mem[STEP_Y] *= fresh ? 0 : Math.exp(-h / T.ground.step);
    else mem[STEP_Y] = Math.min(Math.max((mem[STEP_Y] + (y - mem[Y_LAST]) - Math.tan(mem[SLOPE]) * ds * mem[CY]) * Math.exp(-h / T.ground.step), -T.ground.most), T.ground.most);
    mem[Y_LAST] = y;
    mem[S_LAST] = state.s;
    let on = 0, n = 0;
    for (let k = 0; k < 4; k++) {
      if (!down[k]) continue;
      const dx = AX[k] - x, dz = AZ[k] - z;
      on += AY[k] - y - (dx * mem[CH] - dz * mem[SH]) * Math.tan(mem[REF]);
      n++;
    }
    mem[ROCK] = fresh ? 0 : mem[ROCK] + ((n ? (T.ground.rock[0] * on) / n : 0) * (1 - mem[AIR]) - mem[ROCK]) * (1 - Math.exp(-h / T.ground.rock[1]));
    const common = bounce - mem[STEP_Y] + mem[ROCK];
    const still = wt[STAND];
    const wagS = Math.sin(mem[WAG]);
    let base = still * T.shoulder[0] + wt[1] * T.shoulder[1] + wt[2] * T.shoulder[2] + wt[3] * T.shoulder[3];
    let baseH = still * T.hip[0] + wt[1] * T.hip[1] + wt[2] * T.hip[2] + wt[3] * T.hip[3];
    const tanRef = Math.tan(mem[REF]);
    // no higher than the legs reach from at both ends of a stance: where a paw lands the leg has still to open, where it lifts it is as long as it gets
    for (let g = 0; g < 2; g++) {
      const half = 0.5 * mem[BETA + g] * mem[LAMBDA], lean = HOME[g] + mem[CENTRE + g] - JOINT_X[g] - JOINT_Y[g] * Math.tan(mem[SLOPE]);
      let most = 1;
      for (let e = -1; e < 2; e += 2) {
        let x = lean + e * half, up = 0;
        if (!g) {
          // the fore limb hangs from its blade, which turns with it and carries the shoulder joint toward the paw
          const from = (mem[CAP] > 0.1 ? mem[CAP] : T.shoulder[GALLOP]) - BVY;
          const bt = Math.min(Math.max(T.blade.turn * (Math.atan2(x + BVX, from) - BLADE0), LIMITS.scapula[0]), LIMITS.scapula[1]);
          const c = Math.cos(bt), sn = Math.sin(bt);
          x -= BVX * c - BVY * sn - BVX;
          up = BVX * sn + BVY * c - BVY;
        }
        const r = e > 0 ? RLAND[g] : RMAX[g];
        most = Math.min(most, Math.sqrt(Math.max(0.01, r * r - x * x)) - up);
      }
      most -= T.stretch.room + mem[RZ + g] * lively;
      mem[CAP + g] = fresh ? most : mem[CAP + g] + (most - mem[CAP + g]) * (1 - Math.exp(-h / T.blend));
    }
    if (base > mem[CAP] + still) base = mem[CAP] + still;
    if (baseH > mem[CAP + 1] + still) baseH = mem[CAP + 1] + still;
    const hop = mem[RISING] > 0 ? T.sit.hop * Math.sin(Math.PI * mem[SIT]) : 0;
    mem[BOB] = rockS + bounce + hop;
    mem[XC] = XC0 + (sit[3] - XC0) * sits;
    // what she sank for a stretched leg comes back before it is used, so a frame of no time finds her where she was
    const back = T.stretch.back * h;
    mem[DROP] = mem[DROP] > back ? mem[DROP] - back : 0;
    mem[DROP + 1] = mem[DROP + 1] > back ? mem[DROP + 1] - back : 0;
    mem[SH_Y] = base + (sit[1] - base) * sits + rockS + hop + common + mem[SH_X] * tanRef - mem[DROP];
    mem[HIP_Y] = baseH + (sit[0] - baseH) * sits + rockH * (1 - sits) + common * (1 - sits) + mem[HIP_X] * tanRef - mem[DROP + 1];
    const arch = T.gallop.flex[0] * wt[GALLOP] + T.gallop.flex[1] * gal * (1 + va * T.vary.flex * wave[N_FLEX]) * Math.cos(TAU * (ph - T.gallop.arch - va * T.vary.when * wave[N_WHEN + 2]));
    mem[FLEX] = arch + (sit[2] - arch) * sits;
    // lean into a turn and with the bank of the ground; the spine curls into the turn; hips and shoulders turn with the legs in walk and trot
    mem[ROLL] = Math.min(Math.max(-T.lean.bank * state.bank - T.lean.turn * Math.atan((v * state.turn) / G), -T.lean.most), T.lean.most) * (1 - sits);
    mem[ROLL] += T.trot.roll * wt[TROT] * Math.sin(TAU * ph);
    const curl = Math.min(Math.max(T.lean.bend * state.turn, -T.lean.curl), T.lean.curl);
    const hipsW = -T.walk.sway * wt[WALK] * Math.cos(TAU * ph) - T.trot.sway * wt[TROT] * Math.cos(TAU * ph) - T.tail.hips * (still + wt[WALK]) * wagS * (0.4 + 0.6 * joy);
    const chestW = -T.walk.sway * wt[WALK] * Math.cos(TAU * (ph - 0.25)) + T.trot.sway * wt[TROT] * Math.cos(TAU * ph);
    mem[YAW] = 0.5 * (hipsW + chestW);
    mem[BEND] = chestW - hipsW + curl;
    mem[P_ROLL] = -T.walk.roll * wt[WALK] * Math.cos(TAU * (ph - 0.8));
    mem[SWAY] = T.walk.shift * wt[WALK] * Math.cos(TAU * (ph - 0.8));
    // at rest she is never still: her weight shifts from side to side through her chest, and standing through her hips
    mem[C_YAW] = va * still * T.rest.shift[0] * wave[N_SHIFT];
    mem[C_ROLL] = va * still * T.rest.shift[1] * wave[N_SHIFT_R];
    mem[SWAY] += va * still * (1 - sits) * T.rest.shift[2] * wave[N_SHIFT_R];
    if (fresh) {
      mem[DROP] = mem[DROP + 1] = 0;
      mem[HIP_X] = JOINT_X[1];
      mem[SH_X] = JOINT_X[0];
      mem[SH_Y] = base + (sit[1] - base) * sits + mem[SH_X] * tanRef;
      mem[HIP_Y] = baseH + (sit[0] - baseH) * sits + mem[HIP_X] * tanRef;
    }
    blades(true);
    trunk();
    place();
    if (fresh) {
      // placed afresh: the blades take their turn at once
      leans();
      blades(true);
      trunk();
      mem[MODEL] = 0;
    }
    if (reseed) mem[MODEL] = 0;
    // (handed over in mem: a number passed to a function is made anew at every call)
    mem[ASKED] = base;
    mem[ASKED + 1] = baseH;
    mem[ASKED + 2] = common - bounce;
    muscles(clocked && !leap && !reseed && !(sits > 0) && !(state.landed < T.body.after));
    if (reach()) trunk();
    hang();
    leans();

    // ---- legs
    for (let k = 0; k < 4; k++) solve(k);
    if (sits > 0) {
      fold();
      // once she is down her hind paws belong under her, so she rises onto them there
      if (sits > 0.98 && !seated) {
        for (let k = 2; k < 4; k++) {
          aim(k);
          X1[k] = mem[QX];
          Z1[k] = mem[QZ];
          plant(k);
        }
      }
    }
    seated = sits > 0.98;

    // ---- head, then all that hangs and swings
    head();
    felt();
    loose();

    // ---- out: where the figure stands, where each pad is
    world[0] = mem[CH];
    world[2] = -mem[SH];
    world[8] = mem[SH];
    world[10] = mem[CH];
    world[12] = x;
    world[13] = y;
    world[14] = z;
    for (let k = 0; k < 4; k++) {
      feet[k * 4] = x + PX[k] * mem[CH] + PZ[k] * mem[SH];
      feet[k * 4 + 1] = y + PY[k];
      feet[k * 4 + 2] = z - PX[k] * mem[SH] + PZ[k] * mem[CH];
      feet[k * 4 + 3] = down[k] && !held[k] && (k < 2 || sits < 0.02) ? 1 : 0;
    }
    fresh = false;
    return pose;
  }

  // A new run: her clocks and her seed start again; the next update places every paw afresh.
  function reset() {
    rnd = lcg(seed);
    mem.fill(0);
    wt.fill(0);
    wt[STAND] = 1;
    SX.fill(0);
    SV.fill(0);
    SG.fill(0);
    for (let i = 0; i < SPRINGS; i++) {
      SK[i] = T.head.rate[0];
      SZ[i] = 0.9;
    }
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      SK[i + BACK] = SK[i + OUT] = T.ear.spring[0];
      SZ[i + BACK] = SZ[i + OUT] = T.ear.spring[1];
      SK[i + TIP] = T.ear.tipSpring[0];
      SZ[i + TIP] = T.ear.tipSpring[1];
    }
    SK[TAIL_P] = SK[TAIL_Y] = T.tail.spring[0];
    SZ[TAIL_P] = SZ[TAIL_Y] = T.tail.spring[1];
    SK[TONGUE_P] = SK[TONGUE_S] = T.mouth.tongue[2];
    SZ[TONGUE_P] = SZ[TONGUE_S] = T.mouth.tongue[3];
    SK[JAW] = T.mouth.spring[0];
    SZ[JAW] = T.mouth.spring[1];
    SX[JAW] = T.mouth.open[0];
    mem[LEAD] = rnd() < 0.5 ? -1 : 1;
    tongueSide = rnd() < 0.5 ? -1 : 1;
    tiltSide = rnd() < 0.5 ? -1 : 1;
    mem[SWALLOW_AT] = T.mouth.swallow[0] + (T.mouth.swallow[1] - T.mouth.swallow[0]) * rnd();
    mem[TAP_AT] = 1.5 + T.joy.taps[0] * rnd();
    mem[WAG] = TAU * rnd();
    mem[LEAD_F] = mem[LEAD_H] = mem[LEAD];
    mem[LEAD_AT] = T.gallop.swap[0] + (T.gallop.swap[1] - T.gallop.swap[0]) * rnd();
    mem[TONGUE_AT] = T.mouth.side[0] + (T.mouth.side[1] - T.mouth.side[0]) * rnd();
    mem[BLINK_AT] = T.face.blink[1] * rnd();
    mem[TWITCH_AT] = 1 + T.ear.twitch[0] * rnd();
    LX.fill(0);
    LZ.fill(0);
    LL.fill(1);
    body.reset();
    FL.fill(0);
    BT.fill(0);
    BS.fill(0);
    BL.fill(0);
    TOE.fill(0);
    fresh = true;
    placed = -1;
    clocked = false;
    seated = false;
  }

  reset();
  const out = { update, reset, world, feet, eye, tune: T, down, springs: SX };
  // for tests and tools, not for the glue: her muscles, and how much they are in charge
  Object.defineProperty(out, 'body', { value: body });
  Object.defineProperty(out, 'model', { value: () => mem[MODEL] });
  return out;
}

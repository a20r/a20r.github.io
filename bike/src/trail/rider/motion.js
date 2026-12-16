// Owner: rider:motion. How the rider rides: one set of targets for the solver per frame, from the bike, the course and the session.

import { PT, BODIES, DROPPER, DRIVE } from '../../spec.js';
import { groundAt } from '../ground-data.js';
import { pointsFor, LIMITS } from './skeleton.js';
import { ANKLE_LOADED } from './solver.js';

const DEG = Math.PI / 180;

// every change of mode eases over one of these
const SEAT_TIME = 0.6; // s to sit down or to stand up: the back leans over the bars as the hips reach the saddle, arms not yanked straight
const FOOT_TIME = 0.35; // s for a foot between its pedal and the ground
const FOOT_WAIT = 0.8; // of the way down, where a foot waits for the hips to bring the ground within the leg's reach
const HANG_OK = 0.002; // m short of the ground that still lets it on
const PEDAL_TIME = 0.3; // s between the heels-down stance and the pedalling stroke
const LET_GO_TIME = 0.25; // s for hands and feet to leave the bike in a crash
// the body rides on the legs and arms as on springs: what the bike does faster than these, the limbs take
const BODY_W = 4.5; // rad/s, up and down
const STAND_W = 7; // rad/s, up and down with a foot on its way to or on the ground, which waits for the hips
const FORE_W = 5; // rad/s, fore and aft and to the side
const TRUNK_W = 6; // rad/s
const SPEED_TIME = 0.15; // s, the speed the body carries along
const TRACK_TIME = 0.4; // s, how soon that carried position comes back to the bike
const SLACK = 0.12; // m the body may fall behind or run ahead of the bike before it is pulled along
const LAG = 0.2; // m the body may lag the bike up or down before it is pulled along
const SWELL = 2.2; // m of rollers averaged, centred, into the height the body follows: it rises with a roller it sees coming
const SLACK_LO = -SLACK, LAG_LO = -LAG;

// the ready position, in a level frame at the bottom bracket
const READY_X = -0.206; // of thigh plus shin: hips back behind the bottom bracket, so the rear shin stands up and its heel can drop
const READY_Y = 0.958; // of thigh plus shin: as high as the front leg's reach lets them, well above the dropped saddle, not a squat
const READY_TRUNK = 27 * DEG; // the back this far above level: chest low toward the bar
const PELVIS_SHARE = 0.85; // of the trunk's bend that the pelvis takes, hinging at the hips: a flat back rather than a hunch
const SHOULDER_BACK = 0.13; // m the shoulders keep behind the grips on level ground, so the head is not out over the bar
const LIFT_LEAN = 0.3; // rad of lean by which that is gone: in a bend the chest stays low and the inside thigh off the nose
const SEAT_TRUNK = 33 * DEG; // with the pelvis rolled, the back about 44 degrees up seated: leaning over the bars, elbows bent
const SEAT_PELVIS = -28 * DEG; // relative to the frame: the pelvis rolls forward on the saddle
const SEAT_LIFT = 0.04; // m the hips rise on their way onto or off the saddle
const PUSH_X = 0.0; // m: pedalling out of the saddle, the hips come over the bottom bracket
const PUSH_Y = 0.7; // low enough that the leg reaches the bottom of the stroke
const PUSH_TRUNK = 38 * DEG;
const STAND_X = 0.17; // m: a foot on the ground, the rider stands astride in front of the saddle's nose
const STAND_Y = 0.55; // until the ground under the planted foot is known
const STAND_LEG = 0.91; // of thigh plus shin from the hip to the planted ankle: the standing leg nearly straight, short of the give
const STAND_LO = 0.4, STAND_HI = 0.7; // m of the stance's hips over the ride line
const STAND_Z = -0.03; // m toward the planted foot, in the tipped bike's plane
const STAND_TRUNK = 86 * DEG; // upright at a stop: a lower chest crowds the arms, which push the hips up off the planted foot

// weight with the terrain
const STEEP_X = 0.4; // m back per radian of downhill slope
const STEEP_Y = 0.15; // m lower per radian
const MOMENT_X = 0.0004; // m back per N m of the couple that lifts the front: the picture shows the body movement the physics models
const MOMENT_MAX = 250; // N m
const BRAKE_X = 0.012; // m back per m/s^2 of braking
const BRAKE_Y = 0.006;
const BRAKE_MAX = 6; // m/s^2 counted
const ROUGH_X = 0.04; // m forward through roots and rocks: the rear knee less folded, the hips still over the rear wheel
const ROUGH_Y = 0.02; // m higher there: a tall loose stance with the chest above the bar and the legs free to give, not a crouch
const ROUGH_AHEAD = 1; // s of travel ahead that counts as rough
const SEPARATION = 0.3; // the body leans this share less than the bike in a bend
const SEP_PEDAL = 0.6; // less of it while pedalling, which keeps the hips over the cranks and the inside thigh off the saddle
const LEAN_HEIGHT = 0.35; // m of the hips' side shift per radian the body leans less than the bike: more brings the inside thigh onto the nose as its pedal goes down
const KNEE_BASE = 0.12; // the knees' poles a little out: more turns the shin, and the heel in against the ankle's twist limit
const KNEE_PEDAL = [0.2, 0.05]; // the pedal knee's pole out with the other foot down, a little more as its pedal comes forward: out twists the heel in, onto the chainstay with the pedal back and over the crank arm with it forward
const KNEE_OUT = 0.25; // more on the inside knee per radian of lean
const ELBOW_POLE = [-0.8, -0.25, 0.5]; // elbows back and out and a little down: a few cm outside the grips, not tucked to the ribs nor winging out past the bar ends
const STAND_POLE = [-0.8, -0.6, 0.3]; // astride at a stop the bent arms hang down by the sides, not back and out like a hand on the hip
const ELBOW_OUT = 0.5;
const ROCK = 2.5 * DEG; // roll of the hips with each pedal stroke on the saddle
const BOB = 0.008; // m the hips rise and fall with each stroke out of the saddle

// feet
const HEEL = 10 * DEG; // heels below the toes against the bike, standing
const HEEL_STEEP = 0.5; // more per radian of slope
const HEEL_BRAKE = 1.5 * DEG; // more per m/s^2 of braking
const HEEL_MAX = 25 * DEG;
const ANKLE_MEAN = 15 * DEG; // ankling through the stroke: toes down by MEAN - SWING sin(angle past the top)
const ANKLE_SWING = 11 * DEG;
const SPIN = 8; // rpm of the cranks from which the feet pedal rather than stand
const PLATFORM_UP = DRIVE.pedal.bodyThickness / 2; // the sole rests on the top face of the platform
const PLATFORM_OUT = DRIVE.pedal.qFactor + 0.004; // the cleat 4 mm outboard of the platform's centre, so the heel clears its own crank arm
const ANKLE_FREE = -LIMITS.ankleFlex[0]; // rad the ankle bends toes up by itself; under the rider's weight on a pedal, ANKLE_LOADED
const FLEX_UP = ANKLE_LOADED - 0.05; // rad a loaded ankle bends toes up at most, short of the solver's limit
const FLEX_FREE = ANKLE_FREE - 0.05; // the same with a foot down or off the bike: the pedal foot turns toes down, its heel off the crank
const FLEX_GIVE = 0.12; // rad over which the sole gives way to it

// a drop: preload, extend at the lip, neutral in the air, absorb on the landing
const DROP_H = 0.1; // m, a step at least this high is ridden as a drop
const PRELOAD = [0.7, 0.35, 0.35]; // s before the front wheel reaches the lip: sinking starts, is deepest, gives way to the push
const PRELOAD_Y = 0.07;
const LIP_TIME = 0.4; // s from the deepest preload to the full push, one movement so the head is not jerked
const LIP_X = -0.12; // m: at the lip the hips go back and the arms push the bike out in front
const LIP_Y = -0.03; // m: and stay low, so the body does not stand up tall over the lip
const LIP_AFTER = 0.3; // s after the lip that the push lasts
const ABSORB_Y = 0.12;
const ABSORB_X = -0.03;
const ABSORB_TIME = 0.55; // s
const AIR_MIN = 0.06; // s of both tyres off the ground that make a landing
const LAND_SOFT = 0.3; // m/s down onto the ground's line that the tyres and fork take alone
const LAND_HARD = 1; // m/s more for the whole absorb
const RISE = 0.33; // of the absorb spent going down
const ABSORB_W = 25; // rad/s: a landing that comes while the last is still taken carries on from the body's speed, not with a jolt

// stopping
const STOP_SPEED = 0.3; // m/s
const STOP_TIME = 0.4; // s under STOP_SPEED before a foot goes down
const GO_SPEED = 0.35; // m/s at which the foot goes back on its pedal
const TILT = 8 * DEG; // the bike leans onto the planted foot, in the picture only
const STAND_ROLL = 6 * DEG; // and the pelvis with it, which lifts the pedal side's hip off the top tube
const STEP_UP = 0.1; // m a foot lifts on its way between ground and pedal
const FOOT_OUT = 0.33; // m from the centre plane to the planted cleat
const FOOT_AHEAD = 0.25; // m ahead of the bottom bracket: the ball of the foot under the hip of the stance
const PLANT_UP = 0.006; // m the planted sole stands above the drawn ground, which grass and litter hide a little of
const REPLANT = 0.3; // m the bike can move from a planted foot before the foot is set down afresh beside it
const SIDE_PICK = 0.02; // m the right's ground stands above the left's for the right foot to go down: the uphill foot
const TOE_OUT = 12 * DEG;

// the dropper, drawn only: the sim has no rider weight on its saddle
const DROP_AFTER = 0.8; // s of coasting before the post goes down
const DROP_SPEED = 3; // m/s
const DROP_LATEST = 40; // m along the trail where the post is down whatever
const PRESS = 0.15; // s for the thumb to press the trigger
const POST_TIME = 0.45; // s for the post to go down under the rider

// head
const LOOK_TIME = 2; // s of travel ahead the eyes are on
const LOOK_MIN = 12.5; // m of trail ahead of the bottom bracket's place, eased: the eyes on the trail 10 m off or more, not on the front wheel
const LOOK_MAX = 16.5; // m: 15 off
const LOOK_UP = 0.2; // m above the grade line
const LOOK_ROUGH = 0.5; // s less ahead through roots and rocks, down to LOOK_MIN
const LOOK_EASE = 0.25; // s

// reach: the body gives way before a limb would have to straighten or fold up
const LEG_MAX = 0.985; // of thigh plus shin: the knee never locks
const LEG_MIN = 0.4;
const ARM_MAX = 0.975;
const ARM_MIN = 0.38;
const GIVE = 0.05; // m over which a limb's reach starts to move the body, short of its limit
const GIVE_IN = 0.1; // m on the bent side, where the bike can come up at the body fast
const SADDLE_CLEAR = 0.035; // m between the sit points and the saddle top while standing
const SADDLE_DEPTH = 0.09; // m of saddle and clamp under its top
const WRIST_UP = 26 * DEG; // the knuckles ride above the shoulder-to-grip line, in line with the forearm, so the fingers wrap the grip from above

// crash
const OVER = 1, SIDE = 2; // over the bars; to the side with the bike
const FLIGHT = 0.55; // s over the bars
const FLIGHT_UP = 0.4; // m
const FLIGHT_ROLL = 270 * DEG; // a forward roll that lands on the back
const SLIDE = 0.4; // m the body slides on after landing
const SLIDE_TIME = 0.3; // s
const SIDE_FALL = 0.45; // s from leaving the bike to lying on the ground
const SIDE_ROLL = 85 * DEG; // the body ends on its side
const LET_GO = 45 * DEG; // the drawn lean at which the rider leaves a bike that falls over
const LET_GO_LATE = 0.5; // s, or this long into the fall
const LIE = 0.13; // m from the pelvis to the ground it lies on, its seat or its back
const LIE_HEAD = 0.1;
const LIE_HAND = 0.045; // m from the grip to the back of the closed fist
const LIE_HIP = 0.095; // m round the hip joint the thigh fills
const LIE_KNEE = 0.08; // m from the knee joint to the front of its pad
const SOLE_HALF = 0.05; // m from the sole's middle to its edge
const TIP = [0.06, -0.01, 0.027]; // the index fingertip from the grip centre, hand space, inboard of a right hand at -Z
const LIE_ELBOW = 0.05;
const POLE_UP = 0.25; // the least upward part of a lying knee's or elbow's bend, so neither bends into the ground
const LIE_NX = 29, LIE_NZ = 13, LIE_STEP = 0.2; // the ground under a fall, sampled once when the rider leaves the bike

// saddle and bars of the bike
const SADDLE = BODIES.find((b) => b.name === 'saddle');
const ROT0 = Float64Array.from(SADDLE.rot0);
const SIT_BACK = 0.205; // m behind the nose where the sit bones rest, the rear third of the 260 mm saddle
const SIT_UP = 0.039; // m above the rail axis there, 55 mm off the centre line (the cover in seat.js)
const NOSE_UP = 0.019;
const TAIL_BACK = 0.25;
const GRIP = PT.steer.gripCentre;
const BAR_END = PT.steer.barEnd;
const BEND = PT.steer.barUpperBend;

// the saddle's sit point, nose and tail in the saddle body, made once: rail frame turned by the tilt of the rails, raised to the clamp
const RAIL_TILT = PT.saddle.levelAngle + PT.saddle.railTilt;
const railPoint = (back, up) => {
  const x = PT.saddle.clampToNose - back;
  return [Math.cos(RAIL_TILT) * x - Math.sin(RAIL_TILT) * up, PT.saddle.railClamp[1] + Math.sin(RAIL_TILT) * x + Math.cos(RAIL_TILT) * up];
};
const SIT = railPoint(SIT_BACK, SIT_UP);
const NOSE = railPoint(0, NOSE_UP);
const TAIL = railPoint(TAIL_BACK, SIT_UP);

// the bar's direction at the grip, outward on the right: the hand's grip axis follows it
const BAR = (() => {
  const x = BAR_END[0] - BEND[0], y = BAR_END[1] - BEND[1], z = BAR_END[2] - BEND[2];
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

// ---- small helpers on arrays: numbers stay in the arrays, so nothing is boxed

// out[o..o+3] = a[ao..] * b[bo..], quaternions [x, y, z, w]
function qmul(a, ao, b, bo, out, o) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3];
  const bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// out[o..o+2] = q[qo..] turning v[vo..]
function qrot(q, qo, v, vo, out, o) {
  const x = q[qo], y = q[qo + 1], z = q[qo + 2], w = q[qo + 3];
  const vx = v[vo], vy = v[vo + 1], vz = v[vo + 2];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  out[o] = vx + w * tx + y * tz - z * ty;
  out[o + 1] = vy + w * ty + z * tx - x * tz;
  out[o + 2] = vz + w * tz + x * ty - y * tx;
}

// out[o..o+3] = the turn by v[ao + 3] radians about the unit axis v[ao..ao+2]
function qaxis(v, ao, out, o) {
  const h = 0.5 * v[ao + 3];
  const s = Math.sin(h);
  out[o] = v[ao] * s;
  out[o + 1] = v[ao + 1] * s;
  out[o + 2] = v[ao + 2] * s;
  out[o + 3] = Math.cos(h);
}

// out[o..o+3] = a blend of a and b by v[t], the shorter way, normalised
function qblend(a, ao, b, bo, v, t, out, o) {
  const w = v[t];
  const k = a[ao] * b[bo] + a[ao + 1] * b[bo + 1] + a[ao + 2] * b[bo + 2] + a[ao + 3] * b[bo + 3] < 0 ? -w : w;
  const x = (1 - w) * a[ao] + k * b[bo], y = (1 - w) * a[ao + 1] + k * b[bo + 1];
  const z = (1 - w) * a[ao + 2] + k * b[bo + 2], q = (1 - w) * a[ao + 3] + k * b[bo + 3];
  const l = Math.sqrt(x * x + y * y + z * z + q * q);
  out[o] = x / l;
  out[o + 1] = y / l;
  out[o + 2] = z / l;
  out[o + 3] = q / l;
}

// out[o..o+3] = the rotation whose columns are the unit vectors v[xo..], v[yo..], v[zo..]
function qframe(v, xo, yo, zo, out, o) {
  const m00 = v[xo], m10 = v[xo + 1], m20 = v[xo + 2];
  const m01 = v[yo], m11 = v[yo + 1], m21 = v[yo + 2];
  const m02 = v[zo], m12 = v[zo + 1], m22 = v[zo + 2];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  const l = Math.sqrt(x * x + y * y + z * z + w * w);
  out[o] = x / l;
  out[o + 1] = y / l;
  out[o + 2] = z / l;
  out[o + 3] = w / l;
}

// a critically damped spring toward v[t] over dt v[d], solved exactly: m[i] position, m[i + 1] its speed; w in rad/s
function spring(m, i, v, t, d, w) {
  const dt = v[d];
  const e = m[i] - v[t];
  const b = m[i + 1] + w * e;
  const k = Math.exp(-w * dt);
  m[i] = v[t] + (e + b * dt) * k;
  m[i + 1] = (m[i + 1] - w * b * dt) * k;
}

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const unit = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (c) => c * c * (3 - 2 * c);
// in two parts, each small enough that the compiler always inlines it: a call that is not inlined boxes the number it returns
const smooth = (x) => ease(unit(x));
// the inverse of smooth on [0, 1]
const unsmooth = (y) => (y <= 0 ? 0 : y >= 1 ? 1 : 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3));
// the depth of an absorb a of the way through, 0 to 1 and back
const rise = (a) => smooth(a / RISE);
const fall = (a) => 1 - smooth((a - RISE) / (1 - RISE));
const absorbing = (a) => rise(a) * fall(a);

// state in one array: a number kept in a closure variable is boxed at every write
const SNAP = 0, VS = 1, XR = 2, HY = 3, OX = 5, OY = 7, OZ = 9, TR = 11, SEAT = 13, FOOT = 14, PEDW = 15, POST = 16, THUMB = 17;
const STILL = 18, PLANT = 19, COAST = 20, DSEQ = 21, LOWER = 22, AIR = 23, LAND = 24, LOOKX = 25, LOOKY = 26, LOOKZ = 27;
const BL = 28, BR = 29, ACC = 30, VLAST = 31, CRASH = 32, CT = 33, CSIDE = 34, OFF = 35, LASTX = 36, PHASE = 37, ROUGH = 38;
const TILTED = 39, AX = 40, AY = 41, UX = 42, UY = 43, STANDY = 44, CAUGHT = 45, ABSA = 46, LASTY = 47, RUN = 48, HANG = 49;
const GW = 50, GOK = 53, GSIDE = 54; // the planted spot in the world, whether it is held, and for which side
const GX0 = 55, GZ0 = 56; // the corner of the ground sampled under a fall, root space
const ABS = 57; // the absorb's depth on its spring, and its speed
const CHEST = 59; // the chest's lift at the waist that keeps the shoulders behind the grips, and its speed
const MEM = 61;
// phases by number
const SETTLING = 1, RIDING = 2, PUSHING = 3, TUMBLING = 4, FADING = 5, FINISHED = 6;

// skeleton: createSkeleton() of skeleton.js; course: createCourse() of course.js
export function createMotion({ skeleton, course }) {
  const dims = skeleton.dims;
  const points = pointsFor(dims);
  const HIP = dims.hipWidth / 2;
  const LEG = dims.thigh + dims.shin;
  const ARM = dims.upperArm + dims.forearm;
  const LEG_LO = LEG_MIN * LEG, LEG_HI = LEG_MAX * LEG, ARM_LO = ARM_MIN * ARM, ARM_HI = ARM_MAX * ARM;
  const readyX = READY_X * LEG, readyY = READY_Y * LEG; // m: the ready position scales with the legs
  const sit = points.sitR.p; // pelvis space; the left one is its mirror
  const cleat = dims.cleat; // foot space
  const grip = dims.grip; // hand space
  const shoulder = points.shoulderR.p; // spine2 space
  const lumbar = dims.lumbar, spine = dims.spine;
  const neckTop = [dims.chest[0] + dims.neck[0], dims.chest[1] + dims.neck[1]]; // spine2 to the head joint

  const S0 = course.sMin;
  const DS = course.ds;
  const LAST = course.n - 1.000001;
  const lineT = course.tables.gradeLine;
  // the rollers' rise over the grade line, averaged over SWELL m round each point: the legs and arms take only what is left, and
  // the body moves with the bike rather than after it
  const swell = new Float64Array(lineT.length);
  {
    const dev = new Float64Array(lineT.length);
    for (const f of course.features) {
      if (f.type !== 'rollers') continue;
      // over a straight line between the ends, so the rise starts and ends with the rollers
      const i0 = Math.max(Math.floor((f.x0 - S0) / DS), 0), i1 = Math.min(Math.ceil((f.x1 - S0) / DS), dev.length - 1);
      const e0 = course.profile(S0 + i0 * DS) - lineT[i0], e1 = course.profile(S0 + i1 * DS) - lineT[i1];
      for (let i = i0; i <= i1; i++) dev[i] = course.profile(S0 + i * DS) - lineT[i] - e0 - ((e1 - e0) * (i - i0)) / (i1 - i0);
    }
    const k = Math.round(SWELL / 2 / DS);
    let sum = 0;
    for (let j = 0; j <= k && j < dev.length; j++) sum += dev[j];
    for (let i = 0; i < dev.length; i++) {
      const a = i - k - 1, b = i + k;
      if (i > 0 && b < dev.length) sum += dev[b];
      if (a >= 0) sum -= dev[a];
      swell[i] = sum / (Math.min(b, dev.length - 1) - Math.max(i - k, 0) + 1);
    }
  }
  const xT = course.tables.X;
  const zT = course.tables.Z;
  const drops = [];
  for (const st of course.steps) if (st.h >= DROP_H) drops.push(st.s);
  const dropAt = Float64Array.from(drops);
  const spans = [];
  for (const f of course.features) if (f.type === 'roots' || f.type === 'rocks') spans.push(f.x0, f.x1);
  const rough = Float64Array.from(spans);

  const m = new Float64Array(MEM);
  // scratch: vectors and quaternions by offset
  const v = new Float64Array(168);
  const T = 0, D = 1, ANG = 2, LIFT = 3; // a scalar target, a time step, an angle and a rise for the helpers
  const AXIS = 4; // axis and angle for qaxis, 4
  const FQ = 8, PQ = 12, PQS = 16, CQ = 20, Q1 = 24, Q2 = 28, SQ = 32; // quaternions
  const P = 40, PS = 43, SP = 46, V1 = 49, V2 = 52, V3 = 55, V4 = 58, HIPS = 61, ANK = 67, SHO = 73, WRI = 79;
  const HX = 91, HY_ = 94, HZ = 97, S1 = 100, S2 = 103, GS = 106, WX = 118, WY = 121, WZ = 124;
  const FX = 127, FY = 130, FZ = 133, CC = 136, CN = 139, SIT_ = 142, LOCAL = 145, CRQ = 148, ROOTV = 152;
  const DXYZ = 36; // the pelvis's move in a reach pass, for the sit points' clearance
  const REF = 158, PROG = 160; // the body's reference point, and the drop programme's offsets x, y and trunk, from track to torso
  const QT = 164; // a target's quaternion worked on here: the helpers then only ever see typed arrays, and box nothing
  const spot = [0, 0];
  const lie = new Float64Array(LIE_NX * LIE_NZ); // heights of the ground under a fall over root's level, on a grid in root's x and z
  const root = new Float64Array(16); // the crash frame, sim world to world: level, at the bottom bracket where the rider left the bike
  const base = new Float64Array(48); // the pose the rider left the bike in, root space
  const B_PP = 0, B_PQ = 3, B_CQ = 7, B_H = 11, B_F = 25, B_LEAN = 39, B_PIV = 40, B_LAND = 43; // pelvis p and q, chest q, hands and feet p and q, lean, pivot, landing height
  const tipMatrix = new Float64Array(16); // the drawn matrix tipped onto a planted foot
  // the sole's corners in foot space, toe and heel at either edge: read from here, a sum made in the frame would be boxed
  const bones2 = Float64Array.from([dims.upperArm, dims.forearm, dims.thigh, dims.shin]); // the two bones of an arm, then a leg
  const corners = Float64Array.from([dims.toeTip, cleat[1], SOLE_HALF, -dims.heel, cleat[1], SOLE_HALF, dims.toeTip, cleat[1], -SOLE_HALF, -dims.heel, cleat[1], -SOLE_HALF]);

  const targets = {
    pelvis: { p: [0.5, 0.5, 0.5], q: [0.5, 0.5, 0.5, 0.5] },
    chest: { q: [0.5, 0.5, 0.5, 0.5] },
    look: [0.5, 0.5, 0.5],
    hands: [{ p: [0.5, 0.5, 0.5], q: [0.5, 0.5, 0.5, 0.5] }, { p: [0.5, 0.5, 0.5], q: [0.5, 0.5, 0.5, 0.5] }],
    brake: [0.5, 0.5],
    thumb: 0,
    feet: [{ p: [0.5, 0.5, 0.5], q: [0.5, 0.5, 0.5, 0.5] }, { p: [0.5, 0.5, 0.5], q: [0.5, 0.5, 0.5, 0.5] }],
    knees: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5]],
    elbows: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5]],
    root: null,
    // world up carried into target space, so the head stays level while the bike leans (the solver's headUp)
    headUp: [0.5, 0.5, 0.5],
    // rad each ankle may bend toes up this frame (the solver's ankleUp): more on a loaded pedal than off it
    ankleUp: [0.5, 0.5],
  };
  const state = {
    seat: 0, // 1 seated
    foot: 0, // 1 with a foot on the ground
    footSide: -1, // which: -1 the left, 1 the right
    pedalling: 0, // 1 with the feet in the pedalling stroke
    post: 0, // the drawn dropper, 1 up
    dropper: 0, // m, the drawn saddle joint (sim q.saddle)
    pedals: [0.5, 0.5], // rad, the drawn platforms' turn about their spindles relative to the frame, L then R
    tilt: 0, // rad, the drawn bike's extra lean onto the planted foot, positive to the right
    crash: '', // '', 'over' or 'side'
    off: false, // the rider has left the bike and the targets are in root's space
    head: [0.5, 0.5, 0.5], // the head joint as the motion places it, target space
  };

  function reset() {
    m[SNAP] = 1;
  }
  m[SNAP] = 1;

  // a target's quaternion q into v[o..o+3] and back, by hand: the quaternion helpers then only ever see typed arrays
  function take(q, o) {
    v[o] = q[0]; v[o + 1] = q[1]; v[o + 2] = q[2]; v[o + 3] = q[3];
  }
  function put(o, q) {
    q[0] = v[o]; q[1] = v[o + 1]; q[2] = v[o + 2]; q[3] = v[o + 3];
  }

  // v[o] kept inside [lo, hi] by a give of width w at each end that starts with the slope of v[o] itself, so nothing is struck; in
  // place, where a call that is not inlined would box the number on the way in and out
  function softAt(o, lo, hi, w) {
    const x = v[o];
    if (x > hi - w) v[o] = hi - w + w * Math.tanh((x - hi + w) / w);
    else if (x < lo + w) v[o] = lo + w - w * Math.tanh((lo + w - x) / w);
  }

  // ---- geometry of the bike in sim space

  // the drawn saddle body for the post at share `post` of its travel: frame * origin * rot0 * (0, q, 0), into v[SP..] and v[SQ..]
  function saddle(frame) {
    const q = DROPPER.travel * m[POST];
    // rot0 is a turn about Z: its +Y is (-sin a, cos a)
    const c = 1 - 2 * SADDLE.rot0[2] * SADDLE.rot0[2];
    v[V1] = SADDLE.origin[0] - 2 * SADDLE.rot0[2] * SADDLE.rot0[3] * q;
    v[V1 + 1] = SADDLE.origin[1] + c * q;
    v[V1 + 2] = 0;
    take(frame.q, QT);
    qrot(v, QT, v, V1, v, SP);
    v[SP] += frame.p[0];
    v[SP + 1] += frame.p[1];
    v[SP + 2] += frame.p[2];
    qmul(v, QT, ROT0, 0, v, SQ);
  }

  // the point v[LOCAL..] in the drawn saddle body into sim space at v[o..]
  function onSaddle(o) {
    qrot(v, SQ, v, LOCAL, v, o);
    v[o] += v[SP];
    v[o + 1] += v[SP + 1];
    v[o + 2] += v[SP + 2];
  }

  // the line the bike leans about: the lower tangent of the two tyre circles, as pose.js has it
  function leanLine(poses) {
    const rear = poses.rearWheel.p, front = poses.frontWheel.p;
    const rr = 0.355 - 0.0305, rf = 0.376 - 0.03175;
    const dx = front[0] - rear[0], dy = front[1] - rear[1];
    const dist = Math.sqrt(dx * dx + dy * dy);
    const al = (rr - rf) / dist;
    const flat = !(al * al < 1) || !(dist > 0);
    const be = flat ? 0 : Math.sqrt(1 - al * al);
    const nx = flat ? 0 : (al * dx + be * dy) / dist;
    const ny = flat ? -1 : (al * dy - be * dx) / dist;
    m[AX] = rear[0] + rr * nx;
    m[AY] = rear[1] + rr * ny;
    m[UX] = -ny;
    m[UY] = nx;
  }

  // out = matrix * the turn by m[TILTED] about the lean line: the drawn bike tipped further, column-major 4 by 4
  function tipped(matrix, out) {
    const angle = m[TILTED];
    const ux = m[UX], uy = m[UY], ax = m[AX], ay = m[AY];
    const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
    const l00 = c + ux * ux * k, l01 = ux * uy * k, l02 = uy * s;
    const l10 = ux * uy * k, l11 = c + uy * uy * k, l12 = -ux * s;
    const l20 = -uy * s, l21 = ux * s, l22 = c;
    const tx = ax - (l00 * ax + l01 * ay), ty = ay - (l10 * ax + l11 * ay), tz = -(l20 * ax + l21 * ay);
    for (let r = 0; r < 3; r++) {
      const a0 = matrix[r], a1 = matrix[4 + r], a2 = matrix[8 + r], a3 = matrix[12 + r];
      out[r] = a0 * l00 + a1 * l10 + a2 * l20;
      out[4 + r] = a0 * l01 + a1 * l11 + a2 * l21;
      out[8 + r] = a0 * l02 + a1 * l12 + a2 * l22;
      out[12 + r] = a0 * tx + a1 * ty + a2 * tz + a3;
    }
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }

  // world point of sim point v[o..] through matrix mx, into v[out..]
  function toWorld(mx, o, out) {
    const x = v[o], y = v[o + 1], z = v[o + 2];
    v[out] = mx[0] * x + mx[4] * y + mx[8] * z + mx[12];
    v[out + 1] = mx[1] * x + mx[5] * y + mx[9] * z + mx[13];
    v[out + 2] = mx[2] * x + mx[6] * y + mx[10] * z + mx[14];
  }

  // sim point of world point v[o..] through the inverse of the rigid matrix mx, into v[out..]
  function toSim(mx, o, out) {
    const x = v[o] - mx[12], y = v[o + 1] - mx[13], z = v[o + 2] - mx[14];
    v[out] = mx[0] * x + mx[1] * y + mx[2] * z;
    v[out + 1] = mx[4] * x + mx[5] * y + mx[6] * z;
    v[out + 2] = mx[8] * x + mx[9] * y + mx[10] * z;
  }

  // height of the drawn ground under world point v[o..]
  function groundUnder(o) {
    course.fromWorld(v[o], v[o + 2], spot);
    return groundAt(course, spot[0], spot[1]);
  }

  // ---- the body

  // hips into v[HIPS..] (L then R) for pelvis p at v[P..] and q at v[PQ..]
  function hips() {
    for (let i = 0; i < 2; i++) {
      v[LOCAL] = 0;
      v[LOCAL + 1] = 0;
      v[LOCAL + 2] = (i === 0 ? -1 : 1) * HIP;
      qrot(v, PQ, v, LOCAL, v, HIPS + 3 * i);
      v[HIPS + 3 * i] += v[P];
      v[HIPS + 3 * i + 1] += v[P + 1];
      v[HIPS + 3 * i + 2] += v[P + 2];
    }
  }

  // shoulders into v[SHO..] and the head joint into state.head, for pelvis v[P], v[PQ] and chest v[CQ]; spine1 takes half the chest's turn, as the solver spreads it
  function shoulders() {
    v[LOCAL] = lumbar[0];
    v[LOCAL + 1] = lumbar[1];
    v[LOCAL + 2] = 0;
    qrot(v, PQ, v, LOCAL, v, S1);
    v[ANG] = 0.5;
    qblend(v, PQ, v, CQ, v, ANG, v, Q1);
    v[LOCAL] = spine[0];
    v[LOCAL + 1] = spine[1];
    qrot(v, Q1, v, LOCAL, v, S2);
    for (let k = 0; k < 3; k++) v[S2 + k] += v[S1 + k] + v[P + k];
    for (let i = 0; i < 2; i++) {
      v[LOCAL] = shoulder[0];
      v[LOCAL + 1] = shoulder[1];
      v[LOCAL + 2] = (i === 0 ? -1 : 1) * shoulder[2];
      qrot(v, CQ, v, LOCAL, v, SHO + 3 * i);
      for (let k = 0; k < 3; k++) v[SHO + 3 * i + k] += v[S2 + k];
    }
    v[LOCAL] = neckTop[0];
    v[LOCAL + 1] = neckTop[1];
    v[LOCAL + 2] = 0;
    qrot(v, CQ, v, LOCAL, v, V4);
    for (let k = 0; k < 3; k++) state.head[k] = v[V4 + k] + v[S2 + k];
  }

  // foot i on its pedal with the sole turned v[ANG] from the frame (v[FQ]): the cleat over the platform's centre on its top face
  function onPedal(i, pedal) {
    const a = v[ANG];
    state.pedals[i] = a;
    const f = targets.feet[i];
    v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = a;
    qaxis(v, AXIS, v, Q1, 0);
    qmul(v, FQ, v, Q1, v, QT);
    put(QT, f.q);
    v[LOCAL] = -Math.sin(a) * PLATFORM_UP;
    v[LOCAL + 1] = Math.cos(a) * PLATFORM_UP;
    v[LOCAL + 2] = (i === 0 ? -1 : 1) * PLATFORM_OUT;
    qrot(v, FQ, v, LOCAL, v, V1);
    f.p[0] = pedal.p[0] + v[V1];
    f.p[1] = pedal.p[1] + v[V1 + 1];
    f.p[2] = pedal.p[2] + v[V1 + 2];
  }

  // corner c of shoe i's sole into v[V2..], from its ankle in v[ANK + 3i..]
  function sole(i, c) {
    v[LOCAL] = corners[3 * c];
    v[LOCAL + 1] = corners[3 * c + 1];
    v[LOCAL + 2] = corners[3 * c + 2];
    take(targets.feet[i].q, QT);
    qrot(v, QT, v, LOCAL, v, V2);
    for (let k = 0; k < 3; k++) v[V2 + k] += v[ANK + 3 * i + k];
  }

  // where the solver's two-bone chain from v[o..] to v[e..] bends toward pole, an arm (kind 0) or a leg (1), into v[V3..]
  function bend(o, e, pole, kind) {
    const a = bones2[2 * kind], b = bones2[2 * kind + 1];
    let ux = v[e] - v[o], uy = v[e + 1] - v[o + 1], uz = v[e + 2] - v[o + 2];
    const dist = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-6;
    ux /= dist;
    uy /= dist;
    uz /= dist;
    const dd = Math.min(Math.max(dist, Math.abs(a - b) + 0.01), a + b);
    const k = pole[0] * ux + pole[1] * uy + pole[2] * uz;
    let wx = pole[0] - k * ux, wy = pole[1] - k * uy, wz = pole[2] - k * uz;
    const wl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
    wx /= wl;
    wy /= wl;
    wz /= wl;
    const ca = Math.min(Math.max((a * a + dd * dd - b * b) / (2 * a * dd), -1), 1);
    const sa = Math.sqrt(1 - ca * ca);
    v[V3] = v[o] + a * (ca * ux + sa * wx);
    v[V3 + 1] = v[o + 1] + a * (ca * uy + sa * wy);
    v[V3 + 2] = v[o + 2] + a * (ca * uz + sa * wz);
  }

  // ankle of foot i into v[ANK + 3i..] from the cleat target and the sole's turn
  function ankle(i) {
    const f = targets.feet[i];
    v[LOCAL] = cleat[0];
    v[LOCAL + 1] = cleat[1];
    v[LOCAL + 2] = cleat[2];
    take(f.q, QT);
    qrot(v, QT, v, LOCAL, v, V1);
    v[ANK + 3 * i] = f.p[0] - v[V1];
    v[ANK + 3 * i + 1] = f.p[1] - v[V1 + 1];
    v[ANK + 3 * i + 2] = f.p[2] - v[V1 + 2];
  }

  // the hand on grip i: its turn from the bar's axis and the forearm's line from the shoulder, and the wrist into v[WRI + 3i..]
  function hand(i, steer) {
    const h = targets.hands[i];
    const sg = i === 0 ? -1 : 1;
    v[LOCAL] = sg * BAR[0];
    v[LOCAL + 1] = sg * BAR[1];
    v[LOCAL + 2] = BAR[2];
    take(steer.q, QT);
    qrot(v, QT, v, LOCAL, v, HZ);
    // knuckles along the line from the shoulder to the grip, square to the bar
    let fx = h.p[0] - v[SHO + 3 * i], fy = h.p[1] - v[SHO + 3 * i + 1], fz = h.p[2] - v[SHO + 3 * i + 2];
    const along = fx * v[HZ] + fy * v[HZ + 1] + fz * v[HZ + 2];
    fx -= along * v[HZ];
    fy -= along * v[HZ + 1];
    fz -= along * v[HZ + 2];
    let l = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (!(l > 1e-6)) {
      fx = 1;
      fy = 0;
      fz = 0;
      l = 1;
    }
    v[HX] = fx / l;
    v[HX + 1] = fy / l;
    v[HX + 2] = fz / l;
    // y = z cross x
    v[HY_] = v[HZ + 1] * v[HX + 2] - v[HZ + 2] * v[HX + 1];
    v[HY_ + 1] = v[HZ + 2] * v[HX] - v[HZ] * v[HX + 2];
    v[HY_ + 2] = v[HZ] * v[HX + 1] - v[HZ + 1] * v[HX];
    const c = Math.cos(WRIST_UP), s = Math.sin(WRIST_UP);
    for (let k = 0; k < 3; k++) {
      const x = v[HX + k], y = v[HY_ + k];
      v[HX + k] = c * x + s * y;
      v[HY_ + k] = c * y - s * x;
    }
    qframe(v, HX, HY_, HZ, v, QT);
    put(QT, h.q);
    v[LOCAL] = grip[0];
    v[LOCAL + 1] = grip[1];
    v[LOCAL + 2] = grip[2];
    qrot(v, QT, v, LOCAL, v, V1);
    v[WRI + 3 * i] = h.p[0] - v[V1];
    v[WRI + 3 * i + 1] = h.p[1] - v[V1 + 1];
    v[WRI + 3 * i + 2] = h.p[2] - v[V1 + 2];
  }

  // moves the pelvis (and the chest with it) so that every limb can reach; returns the move's length
  function reach() {
    const standing = 1 - state.seat;
    for (let pass = 0; pass < 3; pass++) {
      hips();
      let dx = 0, dy = 0, dz = 0;
      for (let i = 0; i < 2; i++) {
        const ex = v[HIPS + 3 * i] - v[ANK + 3 * i], ey = v[HIPS + 3 * i + 1] - v[ANK + 3 * i + 1], ez = v[HIPS + 3 * i + 2] - v[ANK + 3 * i + 2];
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        v[ANG] = d;
        softAt(ANG, LEG_LO, 1e9, GIVE_IN);
        softAt(ANG, -1e9, LEG_HI, GIVE);
        const k = d > 1e-6 ? v[ANG] / d - 1 : 0;
        // the larger correction of the two legs wins on each axis
        if (Math.abs(k * ex) > Math.abs(dx)) dx = k * ex;
        if (Math.abs(k * ey) > Math.abs(dy)) dy = k * ey;
        if (Math.abs(k * ez) > Math.abs(dz)) dz = k * ez;
      }
      shoulders();
      for (let i = 0; i < 2; i++) {
        const ex = v[SHO + 3 * i] + dx - v[WRI + 3 * i], ey = v[SHO + 3 * i + 1] + dy - v[WRI + 3 * i + 1], ez = v[SHO + 3 * i + 2] + dz - v[WRI + 3 * i + 2];
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        v[ANG] = d;
        softAt(ANG, ARM_LO, 1e9, GIVE_IN);
        softAt(ANG, -1e9, ARM_HI, GIVE);
        const k = d > 1e-6 ? v[ANG] / d - 1 : 0;
        dx += k * ex;
        dy += k * ey;
        dz += k * ez;
      }
      if (standing > 0) {
        v[DXYZ] = dx;
        v[DXYZ + 1] = dy;
        v[DXYZ + 2] = dz;
        sitClear();
        dy = v[DXYZ + 1];
      }
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(l > 1e-5)) break;
      v[P] += dx;
      v[P + 1] += dy;
      v[P + 2] += dz;
    }
  }

  // the sit points clear of the saddle's top while standing, for the pelvis moved by v[DXYZ..]: any push up goes into v[DXYZ + 1]
  function sitClear() {
    const standing = 1 - state.seat;
    for (let i = 0; i < 2; i++) {
      v[LOCAL] = sit[0];
      v[LOCAL + 1] = sit[1];
      v[LOCAL + 2] = (i === 0 ? -1 : 1) * sit[2];
      qrot(v, PQ, v, LOCAL, v, V1);
      const sx = v[P] + v[DXYZ] + v[V1] - v[SP], sy = v[P + 1] + v[DXYZ + 1] + v[V1 + 1] - v[SP + 1], sz = v[P + 2] + v[DXYZ + 2] + v[V1 + 2] - v[SP + 2];
      // in the saddle's own axes
      v[V2] = sx;
      v[V2 + 1] = sy;
      v[V2 + 2] = sz;
      v[Q2] = -v[SQ];
      v[Q2 + 1] = -v[SQ + 1];
      v[Q2 + 2] = -v[SQ + 2];
      v[Q2 + 3] = v[SQ + 3];
      qrot(v, Q2, v, V2, v, V3);
      // the top runs from the tail's height to the nose's; the push fades past the ends and below the saddle's depth, where the
      // body is beside or in front of the saddle rather than on it
      const u = clamp((v[V3] - TAIL[0]) / (NOSE[0] - TAIL[0]), 0, 1);
      const top = TAIL[1] + (NOSE[1] - TAIL[1]) * u;
      const fade = smooth((NOSE[0] + 0.03 - v[V3]) / 0.04) * smooth((v[V3] - TAIL[0] + 0.04) / 0.04) * smooth((v[V3 + 1] - top + SADDLE_DEPTH + 0.03) / 0.03);
      if (fade > 0) {
        const under = (top + SADDLE_CLEAR - v[V3 + 1]) * standing * fade;
        // straight up: along the saddle's own up the push would also drive the hips back off a nose they stand in front of
        if (under > 0) v[DXYZ + 1] += under;
      }
    }
  }

  // ---- riding

  // In five parts, each small enough for the compiler to inline its helpers: a call left standing boxes the numbers it hands over.
  function ride(input) {
    track(input);
    posture(input);
    torso(input);
    limbs(input);
    finish(input);
  }

  // where the body rides: the trail line, the body's lag behind the bike, the roots ahead and the drop programme, into v[REF..], v[PROG..]
  function track(input) {
    const dt = v[D];
    const poses = input.poses;
    const frame = poses.frame;
    const pose = input.pose;
    const t = input.telemetry;
    const speed = t.speed;
    const bx = frame.p[0], by = frame.p[1];

    // the trail line under the bottom bracket, read by hand
    // Math.min and max for a bound read from a closure: a conditional between it and a computed number would box the number
    let u = Math.min(Math.max((bx - S0) / DS, 0), LAST);
    let i0 = Math.floor(u);
    const line = lineT[i0] + (lineT[i0 + 1] - lineT[i0]) * (u - i0);

    // the speed the body carries, and the braking it feels
    const ks = dt > 0 ? 1 - Math.exp(-dt / SPEED_TIME) : 0;
    if (dt > 0) m[ACC] += ((m[VLAST] - speed) / dt - m[ACC]) * ks;
    m[VLAST] = speed;
    m[VS] += (speed - m[VS]) * ks;
    const vy = dt > 0 ? (by - m[LASTY]) / dt : 0;
    m[LASTY] = by;

    // where the bottom bracket would be on a smooth ride: the body follows that, and the limbs take the rest
    // carried on at the body's speed, then drawn back toward the bike: integrated the other way round it would lead by a frame
    m[XR] += m[VS] * dt;
    m[XR] += (bx - m[XR]) * (dt > 0 ? 1 - Math.exp(-dt / TRACK_TIME) : 0);
    m[XR] = clamp(m[XR], bx - 2 * SLACK, bx + 2 * SLACK);
    const sw = swell[i0] + (swell[i0 + 1] - swell[i0]) * (u - i0);
    v[T] = by - line - sw;
    spring(m, HY, v, T, D, BODY_W);
    m[HY] = clamp(m[HY], v[T] - 2 * LAG, v[T] + 2 * LAG);
    v[ANG] = m[XR] - bx;
    softAt(ANG, SLACK_LO, SLACK, SLACK);
    const refX = bx + v[ANG];
    v[ANG] = m[HY] - v[T];
    softAt(ANG, LAG_LO, LAG, LAG);
    const refY = line + v[T] + v[ANG] + sw;

    // roots and rocks ahead
    const sRef = pose.sRef;
    let r = 0;
    for (let k = 0; k < rough.length; k += 2) if (sRef + ROUGH_AHEAD * speed >= rough[k] && sRef <= rough[k + 1]) r = 1;
    m[ROUGH] += (r - m[ROUGH]) * (dt > 0 ? 1 - Math.exp(-dt / 0.3) : 0);

    // the drop programme: preload, push at the lip, then absorb when the bike lands
    const frontX = poses.frontWheel.p[0];
    let progX = 0, progY = 0, progTrunk = 0;
    for (let k = 0; k < dropAt.length; k++) {
      const tau = (dropAt[k] - frontX) / Math.max(speed, 1);
      if (tau > PRELOAD[0] || tau < -LIP_AFTER - 0.3) continue;
      const sink = smooth((PRELOAD[0] - tau) / (PRELOAD[0] - PRELOAD[1]));
      const push = smooth((PRELOAD[2] - tau) / LIP_TIME);
      const lip = push * smooth((tau + LIP_AFTER) / 0.3);
      progY += -PRELOAD_Y * sink * (1 - push) + LIP_Y * lip;
      progX += LIP_X * lip;
      progTrunk += 6 * DEG * lip;
    }
    // a landing is the rear tyre's: on a roll-down the front is already down when the rear drops off and hits
    const airborne = !t.tyre.rear.active;
    if (airborne) m[AIR] += dt;
    else {
      if (m[AIR] >= AIR_MIN) {
        // as deep as the bike comes down hard onto the line; a landing while the last is still taken carries on from the depth reached
        const hit = smooth((speed * (lineT[i0 + 1] - lineT[i0]) / DS - vy - LAND_SOFT) / LAND_HARD);
        const was = m[LAND] < ABSORB_TIME ? m[ABSA] * absorbing(m[LAND] / ABSORB_TIME) : 0;
        if (hit > was) {
          m[ABSA] = hit;
          m[LAND] = ABSORB_TIME * RISE * unsmooth(was / hit);
        }
      }
      m[AIR] = 0;
    }
    if (m[LAND] < ABSORB_TIME) m[LAND] += dt;
    v[T] = m[LAND] < ABSORB_TIME ? m[ABSA] * absorbing(m[LAND] / ABSORB_TIME) : 0;
    spring(m, ABS, v, T, D, ABSORB_W);
    progY -= ABSORB_Y * m[ABS];
    progX += ABSORB_X * m[ABS];

    v[REF] = refX;
    v[REF + 1] = refY;
    v[PROG] = progX;
    v[PROG + 1] = progY;
    v[PROG + 2] = progTrunk;
  }

  // the body's place over the bike: ready, weight with the slope and the brakes, out of the saddle, astride a foot down; on its springs
  function posture(input) {
    const poses = input.poses;
    const pose = input.pose;
    const lean = pose.lean;
    const slope = pose.slope;
    const seat = state.seat;
    const foot = state.foot;
    const pedw = state.pedalling * (1 - foot);
    const push = pedw * (1 - seat);
    const braking = Math.min(Math.max(m[ACC], 0), BRAKE_MAX);
    const refX = v[REF], refY = v[REF + 1];

    // the ready position with the weight placed by the slope, the brakes and the couple
    const moment = Math.min(Math.max(input.rider.moment, -MOMENT_MAX), MOMENT_MAX);
    let ox = readyX + STEEP_X * slope - MOMENT_X * moment - BRAKE_X * braking + ROUGH_X * m[ROUGH];
    let oy = readyY + STEEP_Y * slope - BRAKE_Y * braking + ROUGH_Y * m[ROUGH];
    let trunk = READY_TRUNK;
    // out of the saddle on the pedals
    ox += (PUSH_X - ox) * push;
    oy += (PUSH_Y - oy) * push;
    trunk += (PUSH_TRUNK - trunk) * push;
    // a foot down: astride in front of the saddle, the hips as high as the leg to the ground allows (planned in plant); the drawn
    // bike tips onto it
    m[TILTED] = m[CRASH] > 0 ? 0 : TILT * foot * state.footSide;
    state.tilt = m[TILTED];
    leanLine(poses);
    if (foot > 0) groundSpot(input);
    else m[GOK] = 0;
    const sep = SEPARATION * (1 - SEP_PEDAL * pedw);
    let oz = -sep * lean * LEAN_HEIGHT;
    // forward over the top tube first, then down onto the leg; back up clear of the nose before back over it on the way to the pedal
    // the stance is in front of the nose in the bike's frame: a bike pitched down a slope moves the nose back under level hips
    ox += (STAND_X - STAND_Y * slope - ox) * smooth(foot / 0.15);
    oy += (m[STANDY] - oy) * smooth((foot - 0.4) / 0.5);
    oz += (state.footSide * -STAND_Z - oz) * foot;
    trunk += (STAND_TRUNK - trunk) * foot;
    trunk += (SEAT_TRUNK - trunk) * seat;
    v[T] = ox;
    spring(m, OX, v, T, D, FORE_W);
    v[T] = oy;
    if (foot > 0) spring(m, OY, v, T, D, STAND_W);
    else spring(m, OY, v, T, D, BODY_W);
    v[T] = oz;
    spring(m, OZ, v, T, D, FORE_W);
    v[T] = trunk;
    spring(m, TR, v, T, D, TRUNK_W);
  }

  // the pelvis standing or seated, and the chest
  function torso(input) {
    const frame = input.poses.frame;
    const lean = input.pose.lean;
    const seat = state.seat;
    const foot = state.foot;
    const pedw = state.pedalling * (1 - foot);
    const push = pedw * (1 - seat);
    const sep = SEPARATION * (1 - SEP_PEDAL * pedw);
    const refX = v[REF], refY = v[REF + 1];
    const progX = v[PROG], progY = v[PROG + 1], progTrunk = v[PROG + 2];

    // pedal phase: the right crank points up at q = -pi/2 and turns forward
    const crank = input.q.crank;
    const stroke = Math.sin(2 * (crank + Math.PI / 2));

    // the standing pelvis: on the body's own spring, turned forward at the hips and leaning less than the bike
    v[P] = refX + m[OX] + progX;
    v[P + 1] = refY + m[OY] + progY + BOB * push * stroke;
    v[P + 2] = m[OZ];
    const trunkNow = m[TR] + progTrunk;
    const bend = trunkNow - Math.PI / 2;
    v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = PELVIS_SHARE * bend;
    qaxis(v, AXIS, v, Q1, 0);
    // the body stays upright while the drawn bike tips onto a planted foot
    v[AXIS] = 1; v[AXIS + 1] = 0; v[AXIS + 2] = 0; v[AXIS + 3] = -sep * lean - m[TILTED] + STAND_ROLL * foot * state.footSide;
    qaxis(v, AXIS, v, Q2, 0);
    qmul(v, Q2, v, Q1, v, PQ);

    // the seated pelvis: sit points on the saddle's rear third, turned with the frame, rocking a little with the stroke
    saddle(frame);
    v[FQ] = frame.q[0]; v[FQ + 1] = frame.q[1]; v[FQ + 2] = frame.q[2]; v[FQ + 3] = frame.q[3];
    v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = SEAT_PELVIS;
    qaxis(v, AXIS, v, Q1, 0);
    qmul(v, FQ, v, Q1, v, Q2);
    v[AXIS] = 1; v[AXIS + 1] = 0; v[AXIS + 2] = 0; v[AXIS + 3] = ROCK * Math.sin(crank) * state.pedalling;
    qaxis(v, AXIS, v, Q1, 0);
    qmul(v, Q2, v, Q1, v, PQS);
    v[LOCAL] = SIT[0];
    v[LOCAL + 1] = SIT[1];
    v[LOCAL + 2] = 0;
    onSaddle(SIT_);
    v[LOCAL] = sit[0];
    v[LOCAL + 1] = sit[1];
    v[LOCAL + 2] = 0;
    qrot(v, PQS, v, LOCAL, v, V1);
    v[PS] = v[SIT_] - v[V1];
    v[PS + 1] = v[SIT_ + 1] - v[V1 + 1];
    v[PS + 2] = v[SIT_ + 2] - v[V1 + 2];
    if (seat > 0) seatBlend();

    // the shoulders behind the grips: the chest comes up at the waist and the pelvis keeps its angle, so the thighs keep their room
    let raise = 0;
    const away = (1 - foot) * (1 - seat) * (1 - Math.min(Math.abs(lean) / LIFT_LEAN, 1));
    if (away > 0) {
      // the grips in the frame, turned level by the slope rather than the bike's pitch, so the chest does not pump over rollers
      const steer = input.poses.steer, fq = frame.q, slope = input.pose.slope;
      v[LOCAL] = GRIP[0];
      v[LOCAL + 1] = GRIP[1];
      v[LOCAL + 2] = 0;
      take(steer.q, QT);
      qrot(v, QT, v, LOCAL, v, V1);
      for (let k = 0; k < 3; k++) v[V2 + k] = steer.p[k] + v[V1 + k] - frame.p[k];
      v[Q2] = -fq[0];
      v[Q2 + 1] = -fq[1];
      v[Q2 + 2] = -fq[2];
      v[Q2 + 3] = fq[3];
      qrot(v, Q2, v, V2, v, V3);
      const room = v[V3] * Math.cos(slope) - v[V3 + 1] * Math.sin(slope) - SHOULDER_BACK - m[OX] - progX;
      // the shoulder ahead of the hips for a chest bend b over a pelvis that keeps PELVIS_SHARE of the trunk's: Newton steps on b
      const b1 = PELVIS_SHARE * bend;
      const low = lumbar[0] * Math.cos(b1) - lumbar[1] * Math.sin(b1);
      for (let k = 0; k < 3; k++) {
        const b = bend + raise, b2 = 0.5 * (b1 + b);
        const c2 = Math.cos(b2), s2 = Math.sin(b2), c3 = Math.cos(b), s3 = Math.sin(b);
        const x = low + spine[0] * c2 - spine[1] * s2 + shoulder[0] * c3 - shoulder[1] * s3;
        const dx = -0.5 * (spine[0] * s2 + spine[1] * c2) - (shoulder[0] * s3 + shoulder[1] * c3);
        if (x <= room || !(dx < -1e-6)) break;
        raise += (room - x) / dx;
      }
      raise *= away;
    }
    // on the trunk's own spring, so a foot going down or the seat taken does not snap the chest up or down
    v[T] = raise;
    spring(m, CHEST, v, T, D, TRUNK_W);

    // the chest: the trunk's angle above level, leaning less than the bike
    v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = bend + m[CHEST];
    qaxis(v, AXIS, v, Q1, 0);
    v[AXIS] = 1; v[AXIS + 1] = 0; v[AXIS + 2] = 0; v[AXIS + 3] = -sep * 1.15 * lean - m[TILTED];
    qaxis(v, AXIS, v, Q2, 0);
    qmul(v, Q2, v, Q1, v, CQ);
  }

  // the pelvis eased onto the saddle with the seat's weight: up to the saddle's height before back onto it, and forward off it
  // before down, so the path stays above the nose
  function seatBlend() {
    const seat = state.seat;
    const wy = smooth(seat / 0.6), wx = smooth((seat - 0.25) / 0.75);
    v[P] += (v[PS] - v[P]) * wx;
    v[P + 1] += (v[PS + 1] - v[P + 1]) * wy + SEAT_LIFT * Math.sin(Math.PI * seat);
    v[P + 2] += (v[PS + 2] - v[P + 2]) * wx;
    v[ANG] = seat;
    qblend(v, PQ, v, PQS, v, ANG, v, PQ);
  }

  // the limbs: feet on the pedals or one on the ground, hands on the grips, the body given way where a limb could not reach
  function limbs(input) {
    const poses = input.poses;
    const frame = poses.frame;
    const slope = input.pose.slope;
    const seat = state.seat;
    const foot = state.foot;
    const braking = Math.min(Math.max(m[ACC], 0), BRAKE_MAX);
    const crank = input.q.crank;

    // feet on the pedals: the cleat over the spindle on the platform's top face, the platform turned with the sole
    const heel = Math.min(Math.max(HEEL - HEEL_STEEP * slope + HEEL_BRAKE * braking, 0), HEEL_MAX);
    const pitch = 2 * Math.atan2(frame.q[2], frame.q[3]);
    for (let i = 0; i < 2; i++) {
      const sg = i === 0 ? -1 : 1;
      const pedal = i === 0 ? poses.pedalL : poses.pedalR;
      // angle of this foot's crank past the top, forward
      const past = crank + Math.PI / 2 + (i === 0 ? Math.PI : 0);
      const toe = ANKLE_MEAN - ANKLE_SWING * Math.sin(past);
      const stand = heel;
      const pedalling = -toe - pitch;
      let a = stand + (pedalling - stand) * state.pedalling;
      // a foot on the ground leaves its pedal level in the frame
      if (state.footSide === sg) a *= 1 - foot;
      v[ANG] = a;
      onPedal(i, pedal);
    }

    // a foot to the ground
    if (foot > 0) plant(input);

    // hands on the grips of the turned bars
    const steer = poses.steer;
    for (let i = 0; i < 2; i++) {
      const h = targets.hands[i];
      v[LOCAL] = GRIP[0];
      v[LOCAL + 1] = GRIP[1];
      v[LOCAL + 2] = (i === 0 ? -1 : 1) * GRIP[2];
      take(steer.q, QT);
      qrot(v, QT, v, LOCAL, v, V1);
      h.p[0] = steer.p[0] + v[V1];
      h.p[1] = steer.p[1] + v[V1 + 1];
      h.p[2] = steer.p[2] + v[V1 + 2];
    }

    // reach: the body gives way where a limb could not, and its springs carry on from there
    for (let i = 0; i < 2; i++) ankle(i);
    shoulders();
    for (let i = 0; i < 2; i++) hand(i, steer);
    const p0 = v[P], p1 = v[P + 1], p2 = v[P + 2];
    reach();
    if (seat < 1) {
      const w = 1 - seat;
      m[OX] += (v[P] - p0) * w;
      m[OY] += (v[P + 1] - p1) * w;
      m[OZ] += (v[P + 2] - p2) * w;
    }
    shoulders();
    for (let i = 0; i < 2; i++) hand(i, steer);
  }

  // the ankles' limit, the poles, the targets out, the fingers and the eyes
  function finish(input) {
    const dt = v[D];
    const poses = input.poses;
    const c = input.controls;
    const lean = input.pose.lean;
    const seat = state.seat;
    const foot = state.foot;

    // a shin leaning further forward than the ankle bends turns the sole and its platform toes down, so the solver need not hold it;
    // with a foot going down the weight comes off the pedals and the limit comes down to FLEX_FREE
    const free = Math.min(2 * foot, 1);
    targets.ankleUp[0] = targets.ankleUp[1] = ANKLE_LOADED + (ANKLE_FREE - ANKLE_LOADED) * free;
    hips();
    for (let i = 0; i < 2; i++) {
      const f = targets.feet[i];
      ankle(i);
      const hx = v[HIPS + 3 * i] - v[ANK + 3 * i], hy = v[HIPS + 3 * i + 1] - v[ANK + 3 * i + 1], hz = v[HIPS + 3 * i + 2] - v[ANK + 3 * i + 2];
      const d = Math.sqrt(hx * hx + hy * hy + hz * hz);
      const shinLean = Math.atan2(hx, hy) + Math.acos(clamp((dims.shin * dims.shin + d * d - dims.thigh * dims.thigh) / (2 * dims.shin * d), -1, 1));
      const qx = f.q[0], qy = f.q[1], qz = f.q[2], qw = f.q[3];
      // the bend counted higher by what the limit came down, so FLEX_UP stands for both
      const up = Math.atan2(2 * (qx * qy + qw * qz), 1 - 2 * (qy * qy + qz * qz)) + shinLean + (FLEX_UP - FLEX_FREE) * free;
      if (up <= FLEX_UP - FLEX_GIVE) continue;
      v[ANG] = up;
      softAt(ANG, -10, FLEX_UP, FLEX_GIVE);
      const turn = v[ANG] - up;
      if (foot > 0 && state.footSide === (i === 0 ? -1 : 1)) {
        // a foot on its way to the ground turns about its cleat
        v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = turn;
        qaxis(v, AXIS, v, Q1, 0);
        take(f.q, QT);
        qmul(v, QT, v, Q1, v, QT);
        put(QT, f.q);
      } else {
        v[ANG] = state.pedals[i] + turn;
        onPedal(i, i === 0 ? poses.pedalL : poses.pedalR);
      }
    }

    // poles: knees forward and a little out, the inside one further out in a bend; elbows back and out
    for (let i = 0; i < 2; i++) {
      const sg = i === 0 ? -1 : 1;
      const inside = Math.max(0, sg * lean);
      const k = targets.knees[i];
      k[0] = 1;
      k[1] = 0.1;
      const fwd = Math.sin(input.q.crank + Math.PI / 2 + (i === 0 ? Math.PI : 0));
      const pedalOut = KNEE_PEDAL[0] + KNEE_PEDAL[1] * (fwd > 0 ? fwd : 0);
      k[2] = sg * (KNEE_BASE * (1 - 0.5 * seat) + KNEE_OUT * inside + (state.footSide === sg ? 0.3 : pedalOut) * foot);
      const e = targets.elbows[i];
      e[0] = ELBOW_POLE[0] + (STAND_POLE[0] - ELBOW_POLE[0]) * foot;
      e[1] = ELBOW_POLE[1] + (STAND_POLE[1] - ELBOW_POLE[1]) * foot;
      e[2] = sg * (ELBOW_POLE[2] + (STAND_POLE[2] - ELBOW_POLE[2]) * foot + ELBOW_OUT * inside);
    }

    // pelvis and chest out
    for (let k = 0; k < 3; k++) targets.pelvis.p[k] = v[P + k];
    for (let k = 0; k < 4; k++) {
      targets.pelvis.q[k] = v[PQ + k];
      targets.chest.q[k] = v[CQ + k];
    }

    // fingers on the levers as the bike draws the blades; thumb on the dropper trigger
    const ease = dt > 0 ? 1 - Math.exp(-dt * 30) : 1;
    m[BL] += (clamp(+c.brakeFront || 0, 0, 1) - m[BL]) * ease;
    m[BR] += (clamp(+c.brakeRear || 0, 0, 1) - m[BR]) * ease;
    targets.brake[0] = m[BL];
    targets.brake[1] = m[BR];
    targets.thumb = m[THUMB];

    look(input);
  }

  // the uphill foot goes down: the side whose ground beside the bike stands higher, the left unless the right is clearly higher
  function chooseSide(input) {
    const frame = input.poses.frame;
    const mx = input.pose.matrix;
    for (let i = 0; i < 2; i++) {
      v[GS] = frame.p[0] + FOOT_AHEAD;
      v[GS + 1] = frame.p[1] - 0.3;
      v[GS + 2] = (i === 0 ? -1 : 1) * FOOT_OUT;
      toWorld(mx, GS, V3);
      v[V2 + i] = groundUnder(V3);
    }
    state.footSide = v[V2 + 1] > v[V2] + SIDE_PICK ? 1 : -1;
  }

  // the spot on the drawn ground beside the bike for the foot on side state.footSide, through the tipped matrix, into v[GS..]; found
  // once and held in the world, so a planted foot does not slide with the bike and the ground is not asked again every frame
  function groundSpot(input) {
    const frame = input.poses.frame;
    const mx = tipped(input.pose.matrix, tipMatrix);
    v[GS] = frame.p[0] + FOOT_AHEAD;
    v[GS + 1] = frame.p[1] - 0.3;
    v[GS + 2] = state.footSide * FOOT_OUT;
    toWorld(mx, GS, V3);
    const dx = v[V3] - m[GW], dz = v[V3 + 2] - m[GW + 2];
    if (m[GOK] === 0 || m[GSIDE] !== state.footSide || dx * dx + dz * dz > REPLANT * REPLANT) {
      for (let pass = 0; pass < 2; pass++) {
        if (pass > 0) toWorld(mx, GS, V3);
        v[V3 + 1] = groundUnder(V3) + PLANT_UP;
        toSim(mx, V3, GS);
      }
      m[GW] = v[V3];
      m[GW + 1] = v[V3 + 1];
      m[GW + 2] = v[V3 + 2];
      m[GOK] = 1;
      m[GSIDE] = state.footSide;
    }
    v[V3] = m[GW];
    v[V3 + 1] = m[GW + 1];
    v[V3 + 2] = m[GW + 2];
    toSim(mx, V3, GS);
  }

  // the foot on side state.footSide to the ground spot, weight w; it reaches no further than the leg does, so the hips lead the way down
  function plant(input) {
    const w = state.foot;
    const i = state.footSide < 0 ? 0 : 1;
    const f = targets.feet[i];
    const mx = tipMatrix;
    for (let k = 0; k < 3; k++) v[V2 + k] = v[GS + k];
    // the sole flat on the ground along the slope, toes along the bike's heading and turned out a little
    let hx = mx[0], hz = mx[2];
    const hl = Math.sqrt(hx * hx + hz * hz) || 1;
    hx /= hl;
    hz /= hl;
    const tc = Math.cos(TOE_OUT), ts = state.footSide * Math.sin(TOE_OUT);
    const cx = tc * hx - ts * hz, cz = tc * hz + ts * hx;
    const cs = Math.cos(input.pose.slope), ss = Math.sin(input.pose.slope);
    v[WX] = cs * cx; v[WX + 1] = ss; v[WX + 2] = cs * cz;
    v[WZ] = -cz; v[WZ + 1] = 0; v[WZ + 2] = cx;
    // up = right cross forward
    v[WY] = v[WZ + 1] * v[WX + 2] - v[WZ + 2] * v[WX + 1];
    v[WY + 1] = v[WZ + 2] * v[WX] - v[WZ] * v[WX + 2];
    v[WY + 2] = v[WZ] * v[WX + 1] - v[WZ + 1] * v[WX];
    // into sim axes: the transpose of the matrix's turn
    worldAxes(mx, WX, FX);
    worldAxes(mx, WY, FY);
    worldAxes(mx, WZ, FZ);
    qframe(v, FX, FY, FZ, v, Q1);
    // the hips' height over the planted ankle for the leg at its stance reach, for the posture's next frame
    v[LOCAL] = cleat[0];
    v[LOCAL + 1] = cleat[1];
    v[LOCAL + 2] = cleat[2];
    qrot(v, Q1, v, LOCAL, v, V1);
    hips();
    const gx = v[HIPS + 3 * i] - v[V2] + v[V1], gz = v[HIPS + 3 * i + 2] - v[V2 + 2] + v[V1 + 2];
    const reachLeg = STAND_LEG * LEG;
    const up = Math.sqrt(Math.max(0, reachLeg * reachLeg - gx * gx - gz * gz));
    m[STANDY] = Math.min(Math.max(v[V2 + 1] - v[V1 + 1] + up - v[HIPS + 3 * i + 1] + v[P + 1] - v[REF + 1] - v[PROG + 1], STAND_LO), STAND_HI);
    // how far the ground is out of the leg's reach from where the hips are now: the foot waits on its way down for this
    const gy = v[HIPS + 3 * i + 1] - v[V2 + 1] + v[V1 + 1];
    m[HANG] = Math.sqrt(gx * gx + gy * gy + gz * gz) - (LEG_HI - GIVE);
    // from the pedal to the ground through an arc that clears both
    for (let k = 0; k < 3; k++) f.p[k] += (v[V2 + k] - f.p[k]) * w;
    f.p[1] += STEP_UP * Math.sin(Math.PI * w);
    v[ANG] = w;
    take(f.q, QT);
    qblend(v, QT, v, Q1, v, ANG, v, QT);
    put(QT, f.q);
    // no further than the leg reaches short of its give: the foot hangs toward the ground until the hips come down on their spring,
    // where a reach into the give would pull them down a step every frame
    hips();
    ankle(i);
    const ex = v[ANK + 3 * i] - v[HIPS + 3 * i], ey = v[ANK + 3 * i + 1] - v[HIPS + 3 * i + 1], ez = v[ANK + 3 * i + 2] - v[HIPS + 3 * i + 2];
    const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d > LEG_HI - GIVE) {
      const k = (LEG_HI - GIVE) / d - 1;
      f.p[0] += k * ex;
      f.p[1] += k * ey;
      f.p[2] += k * ez;
    }
  }

  // world direction v[o..] into sim axes through the transpose of the matrix's turn, into v[out..]
  function worldAxes(mx, o, out) {
    const x = v[o], y = v[o + 1], z = v[o + 2];
    v[out] = mx[0] * x + mx[1] * y + mx[2] * z;
    v[out + 1] = mx[4] * x + mx[5] * y + mx[6] * z;
    v[out + 2] = mx[8] * x + mx[9] * y + mx[10] * z;
  }

  // eyes on the trail about LOOK_TIME of travel ahead, 10 to 15 m, carried from the world into target space through the drawn matrix
  function look(input) {
    const dt = v[D];
    const ahead = Math.min(Math.max(LOOK_MIN, (LOOK_TIME - LOOK_ROUGH * m[ROUGH]) * Math.abs(input.telemetry.speed)), LOOK_MAX);
    const mx = state.tilt !== 0 ? tipped(input.pose.matrix, tipMatrix) : input.pose.matrix;
    const s = input.pose.sRef + ahead;
    const u = Math.min(Math.max((s - S0) / DS, 0), LAST);
    const i = Math.floor(u);
    const f = u - i;
    v[V1] = xT[i] + (xT[i + 1] - xT[i]) * f;
    v[V1 + 1] = lineT[i] + (lineT[i + 1] - lineT[i]) * f + LOOK_UP * (1 - m[ROUGH]);
    v[V1 + 2] = zT[i] + (zT[i + 1] - zT[i]) * f;
    toSim(mx, V1, V2);
    const k = dt > 0 ? 1 - Math.exp(-dt / LOOK_EASE) : 0;
    if (m[SNAP] > 0) {
      m[LOOKX] = v[V2];
      m[LOOKY] = v[V2 + 1];
      m[LOOKZ] = v[V2 + 2];
    } else {
      m[LOOKX] += (v[V2] - m[LOOKX]) * k;
      m[LOOKY] += (v[V2 + 1] - m[LOOKY]) * k;
      m[LOOKZ] += (v[V2 + 2] - m[LOOKZ]) * k;
    }
    targets.look[0] = m[LOOKX];
    targets.look[1] = m[LOOKY];
    targets.look[2] = m[LOOKZ];
    // world up in target space: the transposed matrix's second row
    targets.headUp[0] = mx[1];
    targets.headUp[1] = mx[5];
    targets.headUp[2] = mx[9];
  }

  // ---- modes and their timers

  function modes(input, phase) {
    const dt = v[D];
    const t = input.telemetry;
    const speed = Math.abs(t.speed);
    const sRef = input.pose.sRef;
    // a foot goes down after a stop and comes back on the pedal when the bike moves off
    m[STILL] = speed < STOP_SPEED ? m[STILL] + dt : 0;
    if (m[STILL] >= STOP_TIME && m[PLANT] === 0) {
      if (m[FOOT] === 0) chooseSide(input);
      m[PLANT] = 1;
    }
    if (speed > GO_SPEED && phase !== FINISHED) m[PLANT] = 0;
    // on its way down the foot waits short of the ground until the hips bring it within reach, and is never lifted back for it
    let top = Math.max(FOOT_WAIT, m[FOOT]);
    if (m[HANG] < HANG_OK) top = 1;
    if (m[PLANT] > 0) m[FOOT] = Math.min(m[FOOT] + dt / FOOT_TIME, top);
    else m[FOOT] = Math.max(m[FOOT] - dt / FOOT_TIME, 0);
    // the stroke while the cranks turn, heels down while they stand
    const spinning = Math.abs(t.cadence) > SPIN;
    m[PEDW] = clamp(m[PEDW] + (spinning ? dt : -dt) / PEDAL_TIME, 0, 1);
    // the post: up at the trailhead for the pedalling, down once the rider coasts at speed
    const pedal = input.rider.pedal > 0.01 || (+input.controls.crankTorque || 0) > 0.5;
    m[COAST] = pedal ? 0 : m[COAST] + dt;
    if (m[POST] > 0 && m[LOWER] === 0 && ((m[COAST] >= DROP_AFTER && speed > DROP_SPEED) || sRef > DROP_LATEST)) {
      m[LOWER] = 1;
      m[DSEQ] = 0;
    }
    if (m[LOWER] > 0) {
      m[DSEQ] += dt;
      const s = m[DSEQ];
      m[THUMB] = smooth(s / PRESS) * (1 - smooth((s - PRESS - POST_TIME) / PRESS));
      m[POST] = 1 - smooth((s - PRESS) / POST_TIME);
      if (s >= 2 * PRESS + POST_TIME) {
        m[LOWER] = 0;
        m[THUMB] = 0;
        m[POST] = 0;
      }
    }
    // seated while the post is up, never with a foot on the ground; the rider rises off it as the trigger goes, so no stroke is
    // turned on a saddle on its way down
    const sitting = m[POST] > 0 && m[LOWER] === 0 && m[PLANT] === 0;
    m[SEAT] = clamp(m[SEAT] + (sitting ? dt : -dt) / SEAT_TIME, 0, 1);
    state.seat = smooth(m[SEAT]);
    state.foot = smooth(m[FOOT]);
    state.pedalling = smooth(m[PEDW]);
    state.post = m[POST];
    state.dropper = DROPPER.travel * m[POST];
  }

  // the motion's state from the bike as it stands now: after a spawn nothing swings in from the last place
  function snap(input, phase) {
    const frame = input.poses.frame;
    const t = input.telemetry;
    const bx = frame.p[0], by = frame.p[1];
    const u = clamp((bx - S0) / DS, 0, LAST);
    const i = Math.floor(u);
    const line = lineT[i] + (lineT[i + 1] - lineT[i]) * (u - i);
    m[VS] = t.speed;
    m[VLAST] = t.speed;
    m[ACC] = 0;
    m[XR] = bx;
    m[HY] = by - line - (swell[i] + (swell[i + 1] - swell[i]) * (u - i));
    m[HY + 1] = 0;
    const still = Math.abs(t.speed) < STOP_SPEED;
    m[PLANT] = still ? 1 : 0;
    m[FOOT] = m[PLANT];
    m[STILL] = still ? STOP_TIME : 0;
    m[PEDW] = Math.abs(t.cadence) > SPIN ? 1 : 0;
    // the post is up for the trailhead's pedalling only
    m[POST] = input.pose.sRef < 2 ? 1 : 0;
    m[LOWER] = 0;
    m[DSEQ] = 0;
    m[THUMB] = 0;
    m[COAST] = 0;
    m[SEAT] = m[POST] > 0 && m[PLANT] === 0 ? 1 : 0;
    m[AIR] = 0;
    m[LAND] = ABSORB_TIME;
    m[ABSA] = 0;
    m[ABS] = 0;
    m[ABS + 1] = 0;
    m[CHEST] = 0;
    m[CHEST + 1] = 0;
    m[HANG] = 0;
    m[GOK] = 0;
    m[LASTY] = input.poses.frame.p[1];
    m[ROUGH] = 0;
    m[CRASH] = 0;
    m[CT] = 0;
    m[OFF] = 0;
    m[BL] = clamp(+input.controls.brakeFront || 0, 0, 1);
    m[BR] = clamp(+input.controls.brakeRear || 0, 0, 1);
    state.footSide = -1;
    if (m[PLANT] > 0) chooseSide(input);
    state.crash = '';
    state.off = false;
    targets.root = null;
    // the springs start at rest where the ride would put them
    v[D] = 0;
    modes(input, phase);
    const lean = input.pose.lean;
    const foot = smooth(m[FOOT]);
    m[OX] = readyX + STEEP_X * input.pose.slope + (STAND_X - (STAND_Y + STEEP_X) * input.pose.slope - readyX) * foot;
    m[OY] = readyY + STEEP_Y * input.pose.slope + (STAND_Y - readyY - STEEP_Y * input.pose.slope) * foot;
    m[OZ] = -SEPARATION * lean * LEAN_HEIGHT * (1 - foot) + state.footSide * -STAND_Z * foot;
    m[TR] = READY_TRUNK + (STAND_TRUNK - READY_TRUNK) * foot;
    m[TR] += (SEAT_TRUNK - m[TR]) * smooth(m[SEAT]);
    m[OX + 1] = 0;
    m[OY + 1] = 0;
    m[OZ + 1] = 0;
    m[TR + 1] = 0;
    // a stance from the start: one still pass finds the hips' height over the planted foot, so the foot is not left hanging
    if (foot > 0) {
      ride(input);
      m[OY] += (m[STANDY] - m[OY]) * foot;
    }
  }

  // ---- off the bike

  function crash(input) {
    const dt = v[D];
    m[CT] += dt;
    if (m[OFF] === 0) {
      // to the side: the rider goes down with the bike and puts a foot out until the bike is well over, then leaves it
      const lean = input.pose.lean;
      if (m[CRASH] === SIDE && Math.abs(lean) < LET_GO && m[CT] < LET_GO_LATE) {
        if (m[CSIDE] === 0 && Math.abs(lean) > 5 * DEG) m[CSIDE] = lean > 0 ? 1 : -1;
        state.footSide = m[CSIDE] === 0 ? -1 : m[CSIDE];
        m[PLANT] = 1;
        m[FOOT] = clamp(m[FOOT] + dt / FOOT_TIME, 0, 1);
        const fo = m[FOOT];
        state.foot = fo * fo * (3 - 2 * fo);
        ride(input);
        return;
      }
      leave(input);
    }
    m[CAUGHT] += dt;
    targets.ankleUp[0] = targets.ankleUp[1] = ANKLE_FREE;
    const tc = m[CAUGHT];
    // eased by hand here: this function is too big for the compiler to inline every call, and a call left out boxes its number
    const go = tc < LET_GO_TIME ? tc / LET_GO_TIME : 1;
    const out = go * go * (3 - 2 * go);
    if (m[CRASH] === OVER) {
      // over the bars: a forward roll through the air, a landing on the back and a short slide
      const a = clamp(tc / FLIGHT, 0, 1);
      v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = -FLIGHT_ROLL * a * a * (3 - 2 * a);
      qaxis(v, AXIS, v, CRQ, 0);
      const slide = tc > FLIGHT ? SLIDE * (1 - Math.exp(-(tc - FLIGHT) / SLIDE_TIME)) : 0;
      for (let k = 0; k < 3; k++) v[CC + k] = base[B_PP + k];
      v[CN] = base[B_PP] + m[RUN] * a + slide;
      v[CN + 1] = base[B_PP + 1] + (base[B_LAND] - base[B_PP + 1]) * a * a + FLIGHT_UP * 4 * a * (1 - a);
      v[CN + 2] = base[B_PP + 2];
    } else {
      // to the side: on round the bike's line on the ground, faster as it goes, until the body lies on its side
      const a = clamp(tc / SIDE_FALL, 0, 1);
      v[AXIS] = 1; v[AXIS + 1] = 0; v[AXIS + 2] = 0; v[AXIS + 3] = m[CSIDE] * Math.max(SIDE_ROLL - base[B_LEAN], 0) * a * a;
      qaxis(v, AXIS, v, CRQ, 0);
      for (let k = 0; k < 3; k++) {
        v[CC + k] = base[B_PIV + k];
        v[CN + k] = base[B_PIV + k];
      }
    }
    withBody(B_PP);
    for (let k = 0; k < 3; k++) v[P + k] = v[V4 + k];
    qmul(v, CRQ, base, B_PQ, v, PQ);
    qmul(v, CRQ, base, B_CQ, v, CQ);
    shoulders();
    hips();
    for (let i = 0; i < 2; i++) {
      const sg = i === 0 ? -1 : 1;
      // hands let go and reach out for the ground: beside the shoulders over the bars, ahead and down on the side the body falls to
      const h = targets.hands[i];
      withBody(B_H + 7 * i);
      for (let k = 0; k < 3; k++) h.p[k] = v[V4 + k];
      if (m[CRASH] === SIDE) {
        v[V1] = 0.3;
        v[V1 + 1] = -0.45;
        v[V1 + 2] = m[CSIDE] * 0.25 + sg * 0.12;
      } else {
        v[LOCAL] = 0.25;
        v[LOCAL + 1] = -0.05;
        v[LOCAL + 2] = sg * 0.42;
        qrot(v, CQ, v, LOCAL, v, V1);
      }
      for (let k = 0; k < 3; k++) h.p[k] += (v[SHO + 3 * i + k] + v[V1 + k] - h.p[k]) * out;
      qmul(v, CRQ, base, B_H + 7 * i + 3, v, Q1);
      // on the side the hand turns palm down to the ground it reaches for, so the fingers do not point into it
      if (m[CRASH] === SIDE) {
        v[Q2] = 0;
        v[Q2 + 1] = 0;
        v[Q2 + 2] = 0;
        v[Q2 + 3] = 1;
        v[ANG] = out;
        qblend(v, Q1, v, Q2, v, ANG, v, Q1);
      }
      for (let k = 0; k < 4; k++) h.q[k] = v[Q1 + k];
      // feet off the pedals, the legs bent below the hips
      const f = targets.feet[i];
      withBody(B_F + 7 * i);
      for (let k = 0; k < 3; k++) f.p[k] = v[V4 + k];
      v[LOCAL] = 0.3;
      v[LOCAL + 1] = -0.6;
      v[LOCAL + 2] = sg * 0.08;
      qrot(v, PQ, v, LOCAL, v, V1);
      for (let k = 0; k < 3; k++) f.p[k] += (v[HIPS + 3 * i + k] + v[V1 + k] - f.p[k]) * out;
      qmul(v, CRQ, base, B_F + 7 * i + 3, v, Q1);
      // and the sole turns from the pedal's angle to square under the shin, inside the ankle's reach
      v[ANG] = out;
      qblend(v, Q1, v, PQ, v, ANG, v, Q1);
      for (let k = 0; k < 4; k++) f.q[k] = v[Q1 + k];
      v[LOCAL] = 1;
      v[LOCAL + 1] = 0;
      v[LOCAL + 2] = sg * 0.3;
      qrot(v, PQ, v, LOCAL, v, V1);
      for (let k = 0; k < 3; k++) targets.knees[i][k] = v[V1 + k];
      v[LOCAL] = -0.5;
      v[LOCAL + 1] = 0;
      v[LOCAL + 2] = sg;
      qrot(v, CQ, v, LOCAL, v, V1);
      for (let k = 0; k < 3; k++) targets.elbows[i][k] = v[V1 + k];
      // on the side the down knee and elbow bend up off the ground; over the bars the roll keeps its tuck
      if (m[CRASH] === SIDE) {
        if (targets.knees[i][1] < POLE_UP) targets.knees[i][1] = POLE_UP;
        if (targets.elbows[i][1] < POLE_UP) targets.elbows[i][1] = POLE_UP;
      }
    }
    // nothing under the ground: the body rises by its deepest part, hands and feet each by their own
    clearOf(P, LIE);
    let lift = v[LIFT];
    for (let k = 0; k < 3; k++) v[V3 + k] = state.head[k];
    clearOf(V3, LIE_HEAD);
    if (v[LIFT] > lift) lift = v[LIFT];
    clearOf(SHO, LIE);
    if (v[LIFT] > lift) lift = v[LIFT];
    clearOf(SHO + 3, LIE);
    if (v[LIFT] > lift) lift = v[LIFT];
    clearOf(HIPS, LIE_HIP);
    if (v[LIFT] > lift) lift = v[LIFT];
    clearOf(HIPS + 3, LIE_HIP);
    if (v[LIFT] > lift) lift = v[LIFT];
    v[P + 1] += lift;
    state.head[1] += lift;
    for (let i = 0; i < 2; i++) {
      v[HIPS + 3 * i + 1] += lift;
      v[SHO + 3 * i + 1] += lift;
      const h = targets.hands[i];
      h.p[1] += lift;
      for (let k = 0; k < 3; k++) v[V3 + k] = h.p[k];
      clearOf(V3, LIE_HAND);
      let rise = v[LIFT];
      v[LOCAL] = TIP[0];
      v[LOCAL + 1] = TIP[1];
      v[LOCAL + 2] = i === 0 ? TIP[2] : -TIP[2];
      take(h.q, QT);
      qrot(v, QT, v, LOCAL, v, V3);
      for (let k = 0; k < 3; k++) v[V3 + k] += h.p[k];
      clearOf(V3, 0.012);
      if (v[LIFT] > rise) rise = v[LIFT];
      h.p[1] += rise;
      // the foot by its cleat, ankle, toe and heel, whichever way up the roll has left it
      const f = targets.feet[i];
      f.p[1] += lift;
      for (let k = 0; k < 3; k++) v[V3 + k] = f.p[k];
      ankle(i);
      clearOf(V3, 0.01);
      let up = v[LIFT];
      clearOf(ANK + 3 * i, 0.05);
      if (v[LIFT] > up) up = v[LIFT];
      for (let c = 0; c < 4; c++) {
        sole(i, c);
        clearOf(V2, 0.01);
        if (v[LIFT] > up) up = v[LIFT];
      }
      f.p[1] += up;
      v[ANK + 3 * i + 1] += up;
    }
    // then the knees and elbows where the solver will bend them: the whole body rises by the deeper, so hands and feet stay clear
    lift = 0;
    for (let i = 0; i < 2; i++) {
      bend(HIPS + 3 * i, ANK + 3 * i, targets.knees[i], 1);
      clearOf(V3, LIE_KNEE);
      if (v[LIFT] > lift) lift = v[LIFT];
      const h = targets.hands[i];
      v[LOCAL] = grip[0];
      v[LOCAL + 1] = grip[1];
      v[LOCAL + 2] = grip[2];
      take(h.q, QT);
      qrot(v, QT, v, LOCAL, v, V4);
      for (let k = 0; k < 3; k++) v[V4 + k] = h.p[k] - v[V4 + k];
      bend(SHO + 3 * i, V4, targets.elbows[i], 0);
      clearOf(V3, LIE_ELBOW);
      if (v[LIFT] > lift) lift = v[LIFT];
    }
    v[P + 1] += lift;
    state.head[1] += lift;
    for (let i = 0; i < 2; i++) {
      targets.hands[i].p[1] += lift;
      targets.feet[i].p[1] += lift;
    }
    for (let k = 0; k < 3; k++) targets.pelvis.p[k] = v[P + k];
    for (let k = 0; k < 4; k++) {
      targets.pelvis.q[k] = v[PQ + k];
      targets.chest.q[k] = v[CQ + k];
    }
    targets.brake[0] = 0;
    targets.brake[1] = 0;
    targets.thumb = 0;
    // eyes on the ground ahead of the head
    targets.look[0] = state.head[0] + 2;
    targets.look[1] = state.head[1] - 0.5;
    targets.look[2] = state.head[2];
    targets.headUp[0] = 0;
    targets.headUp[1] = 1;
    targets.headUp[2] = 0;
    state.pedals[0] *= 1 - out;
    state.pedals[1] *= 1 - out;
  }

  // base point at offset o carried with the body: the new centre plus the body's turn of its offset from the old one, into v[V4..]
  function withBody(o) {
    v[V4] = base[o] - v[CC];
    v[V4 + 1] = base[o + 1] - v[CC + 1];
    v[V4 + 2] = base[o + 2] - v[CC + 2];
    qrot(v, CRQ, v, V4, v, V4);
    v[V4] += v[CN];
    v[V4 + 1] += v[CN + 1];
    v[V4 + 2] += v[CN + 2];
  }

  // how far root-space point v[o..] must rise to be `clear` above the ground sampled under the fall, into v[LIFT]; a number handed
  // back from a call would be boxed
  function clearOf(o, clear) {
    lieAt(o);
    const d = v[LIFT] + clear - v[o + 1];
    v[LIFT] = d > 0 ? d : 0;
  }

  // the height of the ground sampled under the fall at root-space point v[o..], into v[LIFT]
  function lieAt(o) {
    const x = Math.min(Math.max((v[o] - m[GX0]) / LIE_STEP, 0), LIE_NX - 1.000001);
    const z = Math.min(Math.max((v[o + 2] - m[GZ0]) / LIE_STEP, 0), LIE_NZ - 1.000001);
    const a = Math.floor(x), b = Math.floor(z);
    const fx = x - a, fz = z - b;
    const k = a * LIE_NZ + b;
    const g0 = lie[k] + (lie[k + 1] - lie[k]) * fz;
    const g1 = lie[k + LIE_NZ] + (lie[k + LIE_NZ + 1] - lie[k + LIE_NZ]) * fz;
    v[LIFT] = g0 + (g1 - g0) * fx;
  }

  // the ground under the fall into lie[], once: the course is asked here and not frame by frame
  function sampleLie() {
    m[GX0] = m[CRASH] === OVER ? -0.8 : -1.6;
    m[GZ0] = m[CRASH] === OVER ? -1.2 : m[CSIDE] < 0 ? -2 : m[CSIDE] > 0 ? -0.4 : -1.2;
    for (let a = 0; a < LIE_NX; a++) {
      for (let b = 0; b < LIE_NZ; b++) {
        v[ROOTV] = m[GX0] + a * LIE_STEP;
        v[ROOTV + 1] = 0;
        v[ROOTV + 2] = m[GZ0] + b * LIE_STEP;
        toWorld(root, ROOTV, ROOTV + 3);
        lie[a * LIE_NZ + b] = groundUnder(ROOTV + 3) - root[13];
      }
    }
  }

  // a sim-space pose (p, q) of the last frame carried into root space at base[o..]: p through the matrix and root, q turned by v[Q2..]
  function carry(mx, p, q, o) {
    for (let k = 0; k < 3; k++) v[V1 + k] = p[k];
    toWorld(mx, V1, V2);
    toSim(root, V2, V3);
    base[o] = v[V3];
    base[o + 1] = v[V3 + 1];
    base[o + 2] = v[V3 + 2];
    if (q) {
      take(q, QT);
      qmul(v, Q2, v, QT, base, o + 3);
    }
  }

  // The rider leaves the bike: a level frame at the bottom bracket becomes the root, and the pose of this moment is kept in its space.
  function leave(input) {
    const mx = input.pose.matrix;
    const frame = input.poses.frame;
    v[V1] = frame.p[0];
    v[V1 + 1] = frame.p[1];
    v[V1 + 2] = frame.p[2];
    toWorld(mx, V1, V2);
    let hx = mx[0], hz = mx[2];
    const hl = Math.sqrt(hx * hx + hz * hz) || 1;
    hx /= hl;
    hz /= hl;
    root[0] = hx; root[1] = 0; root[2] = hz; root[3] = 0;
    root[4] = 0; root[5] = 1; root[6] = 0; root[7] = 0;
    root[8] = -hz; root[9] = 0; root[10] = hx; root[11] = 0;
    root[12] = v[V2]; root[13] = v[V2 + 1]; root[14] = v[V2 + 2]; root[15] = 1;
    // the turn from sim axes into root axes: each column of the matrix seen from root
    v[WX] = mx[0] * hx + mx[2] * hz; v[WX + 1] = mx[1]; v[WX + 2] = -mx[0] * hz + mx[2] * hx;
    v[WY] = mx[4] * hx + mx[6] * hz; v[WY + 1] = mx[5]; v[WY + 2] = -mx[4] * hz + mx[6] * hx;
    v[WZ] = mx[8] * hx + mx[10] * hz; v[WZ + 1] = mx[9]; v[WZ + 2] = -mx[8] * hz + mx[10] * hx;
    qframe(v, WX, WY, WZ, v, Q2);
    carry(mx, targets.pelvis.p, targets.pelvis.q, B_PP);
    take(targets.chest.q, QT);
    qmul(v, Q2, v, QT, base, B_CQ);
    for (let i = 0; i < 2; i++) {
      carry(mx, targets.hands[i].p, targets.hands[i].q, B_H + 7 * i);
      carry(mx, targets.feet[i].p, targets.feet[i].q, B_F + 7 * i);
    }
    base[B_LEAN] = Math.abs(input.pose.lean);
    // to the side: the pivot is the bike's lean line on the ground, abreast of the pelvis
    const px = targets.pelvis.p[0];
    v[V4] = px;
    v[V4 + 1] = m[AY] + (Math.abs(m[UX]) > 1e-6 ? (m[UY] / m[UX]) * (px - m[AX]) : 0);
    v[V4 + 2] = 0;
    toWorld(mx, V4, V2);
    toSim(root, V2, V3);
    for (let k = 0; k < 3; k++) base[B_PIV + k] = v[V3 + k];
    // over the bars: the flight grows with the speed and lands on the ground ahead
    m[RUN] = clamp(0.35 * Math.abs(input.telemetry.speed) + 1, 1.2, 3);
    v[V3] = base[B_PP] + m[RUN];
    v[V3 + 1] = base[B_PP + 1];
    v[V3 + 2] = base[B_PP + 2];
    sampleLie();
    lieAt(V3);
    base[B_LAND] = v[LIFT] + LIE;
    m[OFF] = 1;
    m[CAUGHT] = 0;
    state.off = true;
    targets.root = root;
    state.tilt = 0;
    m[TILTED] = 0;
  }

  // dt: sim seconds of this frame (0 when paused); input: see CONTRACTS.md, "Decisions by rider:motion"
  function update(dt, input) {
    const poses = input.poses;
    const frame = poses.frame;
    const bx = frame.p[0], by = frame.p[1], bz = frame.p[2];
    const pose = input.pose;
    // a state that is not finite keeps the last targets
    if (!(bx - bx === 0 && by - by === 0 && bz - bz === 0 && pose.sRef - pose.sRef === 0 && pose.lean - pose.lean === 0 && input.telemetry.speed - input.telemetry.speed === 0)) return targets;
    dt = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;
    const name = input.phase;
    const phase = name === 'settling' ? SETTLING : name === 'riding' ? RIDING : name === 'pushing' ? PUSHING
      : name === 'tumbling' ? TUMBLING : name === 'fading' ? FADING : name === 'finished' ? FINISHED : RIDING;
    // a spawn, or a bike moved further than a frame could take it
    if ((phase === SETTLING && m[PHASE] !== SETTLING) || Math.abs(bx - m[LASTX]) > 1.5) m[SNAP] = 1;
    m[PHASE] = phase;
    m[LASTX] = bx;
    if (m[SNAP] > 0) snap(input, phase);
    const down = phase === TUMBLING || phase === FADING;
    if (down && m[CRASH] === 0) {
      m[CRASH] = input.crash === 'knock' ? SIDE : OVER;
      m[CT] = 0;
      m[CSIDE] = input.side > 0 ? 1 : input.side < 0 ? -1 : 0;
      state.crash = m[CRASH] === SIDE ? 'side' : 'over';
    }
    // the frame's step for the helpers, in the array: a number handed to a call that is not inlined is boxed
    v[D] = dt;
    if (m[CRASH] > 0) crash(input);
    else {
      modes(input, phase);
      ride(input);
    }
    m[SNAP] = 0;
    return targets;
  }

  // The drawn bodies the motion changes, for the picture only: the saddle at the drawn post, the pedals turned with the soles.
  // poses: the drawn poses (frame, pedalL, pedalR read); q: sim.q; out: { saddle, pedalL, pedalR }, each { p, q }, filled.
  function drawn(poses, q, out) {
    const frame = poses.frame;
    saddle(frame);
    for (let k = 0; k < 3; k++) out.saddle.p[k] = v[SP + k];
    for (let k = 0; k < 4; k++) out.saddle.q[k] = v[SQ + k];
    for (let i = 0; i < 2; i++) {
      const from = i === 0 ? poses.pedalL : poses.pedalR;
      const to = i === 0 ? out.pedalL : out.pedalR;
      // keep the sim's half turn of the platform, which is the same either way up
      let rel = -(q.crank + (i === 0 ? q.pedalL : q.pedalR));
      rel = Math.PI * Math.round(rel / Math.PI);
      v[AXIS] = 0; v[AXIS + 1] = 0; v[AXIS + 2] = 1; v[AXIS + 3] = rel + state.pedals[i];
      qaxis(v, AXIS, v, Q1, 0);
      take(frame.q, QT);
      qmul(v, QT, v, Q1, v, QT);
      put(QT, to.q);
      to.p[0] = from.p[0];
      to.p[1] = from.p[1];
      to.p[2] = from.p[2];
    }
    return out;
  }

  // The drawn bike's matrix with the tilt onto a planted foot: matrix times the turn about the tyres' line; out is a Float64Array(16).
  function tilt(matrix, out) {
    return tipped(matrix, out);
  }

  return { update, targets, state, reset, drawn, tilt };
}

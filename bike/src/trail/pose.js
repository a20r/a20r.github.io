// Owner: W2. The pose of the bike on the course: where it is along the trail, its lean and bar turn, and the sim-to-world matrix.

import { WHEEL, BODIES } from '../spec.js';
import { G } from './course-data.js';
import { gradeTable } from './rider.js';
import { groundAt } from './ground-data.js';

const LEAN_TIME = 0.25; // s, low-pass of the lean
const LEAN_MAX = (32 * Math.PI) / 180;
const STEER_TIME = 0.15; // s, low-pass of the bar turn and the time it takes to ease out under the owner's hand
const FALL_HEIGHT = 1; // m from the tyres to the mass centre of the bike and rider, for a fall after a blow from the side
const FALL_LEAN = (65 * Math.PI) / 180; // where a bike on its side comes to rest on a bar end and a pedal
// centre circle of each tyre tube: the bike leans about the line both circles stand on
const RC_REAR = WHEEL.rear.tyreRadius - WHEEL.rear.tyreSection / 2;
const RC_FRONT = WHEEL.front.tyreRadius - WHEEL.front.tyreSection / 2;
const STEER_AXIS = BODIES.find((b) => b.name === 'steer').joint.axis;
const TURNED = ['steer', 'forkLower', 'frontWheel'];

const SLOPE_STEP = 0.05; // m either side of a contact over which the drawn ground's tilt is read
const ROWS_REACH = 4; // m from the centre line that the stored rows of the drawn ground cover
const ON_FEATURE = 0.005; // m the physics' contact stands above the drawn ground on a root, a rock or a plank
const STEEP = 0.8; // the least upward share of the ground's normal a tyre is pressed against: past it a contact is at a step's edge
const spot = [0, 0];

// Height of the drawn ground at world (x, z): the mesh as stored near the trail, the course's ground beyond it.
function drawnY(course, x, z) {
  course.fromWorld(x, z, spot);
  return Math.abs(spot[1]) <= ROWS_REACH ? groundAt(course, spot[0], spot[1]) : course.groundY(x, z);
}

// The ground a drawn tyre is pressed flat against, in world space: through the sim's contact point carried into the world, or the drawn ground
// where that lies higher, tilted as the drawn ground there. False on a root, a rock, a plank or the edge of a step, whose round or broken top no plane follows: the tyre is left round.
// m: the sim-to-world matrix, column-major; point: the contact in sim space; out: [x, y, z, nx, ny, nz], filled.
export function tyreGround(course, m, point, out) {
  const x = point[0], y = point[1], z = point[2];
  const px = m[0] * x + m[4] * y + m[8] * z + m[12];
  const py = m[1] * x + m[5] * y + m[9] * z + m[13];
  const pz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const drawn = drawnY(course, px, pz);
  if (py - drawn > ON_FEATURE) return false;
  out[0] = px; out[2] = pz;
  const gx = (drawnY(course, px + SLOPE_STEP, pz) - drawnY(course, px - SLOPE_STEP, pz)) / (2 * SLOPE_STEP);
  const gz = (drawnY(course, px, pz + SLOPE_STEP) - drawnY(course, px, pz - SLOPE_STEP)) / (2 * SLOPE_STEP);
  const k = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
  if (k < STEEP) return false;
  out[1] = py > drawn ? py : drawn;
  out[3] = -gx * k; out[4] = k; out[5] = -gz * k;
  return true;
}

// What the tyre's vertex hook does, for a point in world space: within reach of the hub and below the ground, it goes onto the ground along the normal.
// p: [x, y, z], moved in place; hub: [x, y, z, reach]; ground: what tyreGround gives.
export function pressFlat(p, hub, ground) {
  const below = (p[0] - ground[0]) * ground[3] + (p[1] - ground[1]) * ground[4] + (p[2] - ground[2]) * ground[5];
  if (!(below < 0)) return p;
  const dx = p[0] - hub[0], dy = p[1] - hub[1], dz = p[2] - hub[2];
  if (dx * dx + dy * dy + dz * dz >= hub[3] * hub[3]) return p;
  p[0] -= ground[3] * below;
  p[1] -= ground[4] * below;
  p[2] -= ground[5] * below;
  return p;
}

// filter states live in one array: a number kept in a closure variable is boxed at every write
const LEAN = 0, STEER = 1, EASE = 2, LEAN_GOAL = 3, STEER_GOAL = 4;
// what the course tables give at sRef, read by hand: a call that is not inlined would box the number
const KAPPA = 5, PSI = 6, X0 = 7, Z0 = 8, SLOPE = 9;
// a fall after a blow from the side: its side, 1, -1 or 0 for none, and the rate of the lean
const FALL = 10, RATE = 11;

export function createPose({ sim, course }) {
  const t = sim.telemetry;
  const rear = sim.poses.rearWheel.p;
  const front = sim.poses.frontWheel.p;
  const places = course.places;
  const S0 = course.sMin;
  const DS = course.ds;
  const LAST = course.n - 1.000001;
  const kappaT = course.tables.kappa;
  const psiT = course.tables.psi;
  const xT = course.tables.X;
  const zT = course.tables.Z;
  const gradeT = gradeTable(course);
  const mem = new Float64Array(12);
  mem[EASE] = 1;
  // one object for the life of the scene, filled again at every update
  const pose = { sRef: 0, speed: 0, heading: 0, slope: 0, lean: 0, steer: 0, place: null, matrix: new Float64Array(16) };

  // The course at sRef, and the lean and bar turn a rider would hold there at this speed; false when the state is not finite.
  function goals() {
    const s = 0.5 * (rear[0] + front[0]);
    const v = t.speed;
    if (!(s - s === 0 && v - v === 0)) return false;
    const u = Math.min(Math.max((s - S0) / DS, 0), LAST);
    const i = Math.floor(u);
    const f = u - i;
    const kappa = kappaT[i] + (kappaT[i + 1] - kappaT[i]) * f;
    mem[KAPPA] = kappa;
    mem[PSI] = psiT[i] + (psiT[i + 1] - psiT[i]) * f;
    mem[X0] = xT[i] + (xT[i + 1] - xT[i]) * f;
    mem[Z0] = zT[i] + (zT[i + 1] - zT[i]) * f;
    mem[SLOPE] = -Math.atan(gradeT[i] + (gradeT[i + 1] - gradeT[i]) * f);
    // the lean lags its goal by LEAN_TIME, so it aims at the bend that far ahead and does not lean out where a bend turns over
    const ua = Math.min(Math.max((s + v * LEAN_TIME - S0) / DS, 0), LAST);
    const ia = Math.floor(ua);
    const ahead = kappaT[ia] + (kappaT[ia + 1] - kappaT[ia]) * (ua - ia);
    // kappa is positive in a left bend, and a positive lean tips the bike to the right
    mem[LEAN_GOAL] = Math.min(Math.max(-Math.atan((v * v * ahead) / G), -LEAN_MAX), LEAN_MAX);
    mem[STEER_GOAL] = Math.atan((front[0] - rear[0]) * kappa);
    return true;
  }

  function fill() {
    const s = 0.5 * (rear[0] + front[0]);
    const lean = mem[LEAN];
    const psi = mem[PSI];
    let place = null;
    for (let i = 0; i < places.length; i++) if (s >= places[i].s0 && s < places[i].s1) place = places[i];
    pose.sRef = s;
    pose.speed = t.speed;
    pose.heading = psi;
    pose.slope = mem[SLOPE];
    pose.lean = lean;
    pose.steer = mem[STEER] * mem[EASE];
    pose.place = place;
    // the lower common tangent of the two tube circles, from a under the rear axle along the unit vector (ux, uy)
    const dx = front[0] - rear[0];
    const dy = front[1] - rear[1];
    const dist = Math.sqrt(dx * dx + dy * dy);
    const al = (RC_REAR - RC_FRONT) / dist;
    const be = Math.sqrt(1 - al * al);
    const flat = !(al * al < 1);
    const nx = flat ? 0 : (al * dx + be * dy) / dist;
    const ny = flat ? -1 : (al * dy - be * dx) / dist;
    const ax = rear[0] + RC_REAR * nx;
    const ay = rear[1] + RC_REAR * ny;
    const ux = -ny;
    const uy = nx;
    // rotation by the lean about that line: the tyres roll on their round section and their lowest points stay put
    const c = flat ? 1 : Math.cos(lean);
    const sn = flat ? 0 : Math.sin(lean);
    const k = 1 - c;
    const l00 = c + ux * ux * k, l01 = ux * uy * k, l02 = uy * sn;
    const l11 = c + uy * uy * k, l12 = -ux * sn;
    const lx = ax - (l00 * ax + l01 * ay);
    const ly = ay - (l01 * ax + l11 * ay);
    const lz = l02 * ax + l12 * ay;
    // matrix = T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, side) * lean, column-major; Ry(psi) maps sim +X to (cos psi, 0, -sin psi)
    const ch = Math.cos(psi);
    const sh = Math.sin(psi);
    // the physics has both tyres on the centre line, which a bend takes off the bike's straight line: the bike moves over by the mean of the two
    const ur = Math.min(Math.max((ax - S0) / DS, 0), LAST);
    const ir = Math.floor(ur);
    const uf = Math.min(Math.max((front[0] + RC_FRONT * nx - S0) / DS, 0), LAST);
    const jf = Math.floor(uf);
    const side = 0.5 * (
      (xT[ir] + (xT[ir + 1] - xT[ir]) * (ur - ir) + xT[jf] + (xT[jf + 1] - xT[jf]) * (uf - jf) - 2 * mem[X0]) * sh
      + (zT[ir] + (zT[ir + 1] - zT[ir]) * (ur - ir) + zT[jf] + (zT[jf + 1] - zT[jf]) * (uf - jf) - 2 * mem[Z0]) * ch);
    const m = pose.matrix;
    m[0] = ch * l00 - sh * l02; m[1] = l01; m[2] = -sh * l00 - ch * l02; m[3] = 0;
    m[4] = ch * l01 - sh * l12; m[5] = l11; m[6] = -sh * l01 - ch * l12; m[7] = 0;
    m[8] = ch * l02 + sh * c; m[9] = l12; m[10] = -sh * l02 + ch * c; m[11] = 0;
    m[12] = ch * (lx - s) + sh * (lz + side) + mem[X0]; m[13] = ly; m[14] = -sh * (lx - s) + ch * (lz + side) + mem[Z0]; m[15] = 1;
  }

  // hold: true while the owner holds a part, has a pin placed or has paused; the bar turn eases out so the picture matches the sim
  function update(dtReal, hold) {
    // a state that is not finite keeps the last pose
    if (!goals()) return pose;
    const dt = dtReal > 0 ? dtReal : 0;
    if (mem[FALL] === 0) mem[LEAN] += (mem[LEAN_GOAL] - mem[LEAN]) * (1 - Math.exp(-dt / LEAN_TIME));
    else if (!hold) tip(dt);
    mem[STEER] += (mem[STEER_GOAL] - mem[STEER]) * (1 - Math.exp(-dt / STEER_TIME));
    // the sign as a whole number: a choice between -dt and dt would be boxed
    mem[EASE] = Math.min(Math.max(mem[EASE] + (hold ? -1 : 1) * (dt / STEER_TIME), 0), 1);
    fill();
    return pose;
  }

  // A fall tips the bike as a stick tips over its foot, away from the lean the bend asks for, until it lies on its side.
  function tip(dt) {
    mem[RATE] += (G / FALL_HEIGHT) * Math.sin(mem[LEAN] - mem[LEAN_GOAL]) * dt;
    mem[LEAN] += mem[RATE] * dt;
    if (Math.abs(mem[LEAN]) >= FALL_LEAN) {
      mem[LEAN] = Math.sign(mem[LEAN]) * FALL_LEAN;
      mem[RATE] = 0;
    }
  }

  // A blow from the side has put the bike down: dv is the speed across the trail it gave, in m/s, positive to the bike's right.
  function fall(dv) {
    if (!(dv - dv === 0) || dv === 0) return;
    mem[FALL] = Math.sign(dv);
    mem[RATE] = dv / FALL_HEIGHT;
  }

  // After a spawn: lean and bar turn start at what the new place asks for and do not swing in from the old one.
  function snap() {
    mem[FALL] = 0;
    mem[RATE] = 0;
    if (!goals()) return;
    mem[LEAN] = mem[LEAN_GOAL];
    mem[STEER] = mem[STEER_GOAL];
    mem[EASE] = 1;
    fill();
  }

  // The three bodies the bars carry, turned by pose.steer about the steering axis, for the picture only.
  // poses: sim.poses; out: { steer, forkLower, frontWheel }, each { p, q }, filled and returned.
  function turned(poses, out) {
    const pivot = poses.steer.p;
    const q = poses.steer.q;
    // the steering axis in sim space: the joint axis carried by the steer body
    const vx = STEER_AXIS[0], vy = STEER_AXIS[1], vz = STEER_AXIS[2];
    const tx = 2 * (q[1] * vz - q[2] * vy), ty = 2 * (q[2] * vx - q[0] * vz), tz = 2 * (q[0] * vy - q[1] * vx);
    const axx = vx + q[3] * tx + q[1] * tz - q[2] * ty;
    const axy = vy + q[3] * ty + q[2] * tx - q[0] * tz;
    const axz = vz + q[3] * tz + q[0] * ty - q[1] * tx;
    const h = Math.sin(pose.steer / 2);
    const rx = axx * h, ry = axy * h, rz = axz * h, rw = Math.cos(pose.steer / 2);
    for (let i = 0; i < TURNED.length; i++) {
      const from = poses[TURNED[i]];
      const to = out[TURNED[i]];
      const px = from.p[0] - pivot[0], py = from.p[1] - pivot[1], pz = from.p[2] - pivot[2];
      const cx = 2 * (ry * pz - rz * py), cy = 2 * (rz * px - rx * pz), cz = 2 * (rx * py - ry * px);
      to.p[0] = pivot[0] + px + rw * cx + ry * cz - rz * cy;
      to.p[1] = pivot[1] + py + rw * cy + rz * cx - rx * cz;
      to.p[2] = pivot[2] + pz + rw * cz + rx * cy - ry * cx;
      const fx = from.q[0], fy = from.q[1], fz = from.q[2], fw = from.q[3];
      to.q[0] = rw * fx + rx * fw + ry * fz - rz * fy;
      to.q[1] = rw * fy - rx * fz + ry * fw + rz * fx;
      to.q[2] = rw * fz + rx * fy - ry * fx + rz * fw;
      to.q[3] = rw * fw - rx * fx - ry * fy - rz * fz;
    }
    return out;
  }

  snap();
  return { update, snap, turned, fall };
}

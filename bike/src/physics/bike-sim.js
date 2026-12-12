// Real-time rigid multibody simulation of the bike.
//
// Formulation: the ten bodies of spec.BODIES in reduced coordinates (floating
// base with a quaternion plus nine one-DOF joints), so joints cannot drift.
// Each fixed substep builds the joint-space inertia matrix (composite rigid
// body) and the bias forces (recursive Newton-Euler), adds the force elements,
// and solves for the velocity change with a dense Cholesky factorization over
// the unlocked DOF only. Stiff elements (contacts, bumpers, dampers, friction
// bristles, drag springs) are linearised implicitly: their stiffness and
// damping are added to the system matrix, which keeps them stable at any
// stiffness. Velocities live at half steps (leapfrog) and the bias forces are
// re-evaluated once at the mid-step velocity, which makes the smooth dynamics
// second order.

import { BODIES, JOINT_NAMES, WHEEL, DRIVE, FORK, SHOCK, DROPPER, PT, MASS } from '../spec.js';
import { designQ, restBase, swingarmAngleForStroke } from '../kinematics.js';
import { createTree, NB, ND, BODY_NAMES, BODY_INDEX } from './dynamics.js';
import { createTerrain } from './terrain.js';
import { createTyreProbe, PATCH } from './tyre.js';
import { contactSpheres } from './contact-points.js';

// Rider centre of mass in frame coordinates.
export const RIDER_COM = [0.0, 0.62, 0];
// Squared radii of gyration of a crouched rider about x (roll), y (yaw), z (pitch), m^2.
const RIDER_K2 = [0.075, 0.035, 0.085];

export const MODES = ['stand', 'upright', 'free'];

export const PARAMS = {
  substep: 1 / 1800,
  standLift: 0.25,
  fork: {
    F0: 330, Lp: 0.19, Ln: 0.045, gamma: 1.2,
    cComp: 220, cReb: 330, knee: 0.5, hi: 0.45, knobRange: 3,
    friction: 10, frictionSpeed: 0.02,
    lockC: 5e4, lockBlowoff: 1500,
  },
  forkStop: { k: 2e7, c: 3e4 },
  // short Lp (volume spacers): the leverage rises from 1.64 to 2.21, so the spring has to ramp up to hold the end of the travel
  shock: {
    F0: 1420, Lp: 0.051, Ln: 0.04, gamma: 1.2,
    cComp: 1650, cReb: 3100, knee: 0.2, hi: 0.45, knobRange: 3,
    friction: 15, frictionSpeed: 0.01,
    lockC: 3e5, lockBlowoff: 4000,
  },
  shockStop: { k: 4e7, c: 8e4 },
  headset: { cap: 0.2, k: 100, c: 2 },
  steer: {
    viscous: 0.05,
    softZone: (5 * Math.PI) / 180, kSoft: 30, cSoft: 3, kHard: 1.5e5, cHard: 150,
    kp: 60, kd: 5, maxTorque: 30,
  },
  wheel: { viscous: 0.003, coulomb: 0.015, coulombSpeed: 0.5 },
  brake: { maxTorque: 350, k: 2e4, c: 60 },
  crankBearing: { cap: 0.25, k: 300, c: 0.5 },
  // spinStart..spinEnd: crank speed band (rad/s) over which the rider's torque fades to zero
  crank: { viscous: 0.02, maxTorque: 400, spinStart: 20, spinEnd: 26 },
  pedal: { viscous: 1.5e-4, coulomb: 0.003, coulombSpeed: 1 },
  // feet: hold the pedals level in the frame while someone is on them
  foot: { k: 6, c: 0.25, maxTorque: 4 },
  freewheel: { pawls: 36, k: 2e4, c: 8, drag: 0.04, dragSpeed: 1 },
  dropper: { gas: 250, gasRise: 0.2, c: 600 },
  // above about 8e6 N/m the 0.5 kg saddle chatters on its top stop at this substep
  dropperStop: { k: 5e6, c: 5000 },
  // k20 is the front tyre at 20 psi; the rim strikes once rimPen of the tyre's height above the rim is used up
  // rolling resistance is a bristle so that a standing wheel holds: full after crrAngle (rad) of rolling, damping crr * load * radius / crrSpeed
  tyre: {
    k20: 110e3, c: 250, rimPen: 0.8, kRim: 1.5e6,
    kt: 1.3e5, ct: 250, mu: 0.9, crr: 0.006, crrSpeed: 0.006, crrAngle: 0.001,
  },
  contact: { k: 1.5e5, c: 600, kt: 1e5, ct: 300 },
  aero: { cdaBike: 0.15, cdaRider: 0.4, rho: 1.2, point: [0.1, 0.5, 0] },
  // last-resort speed limits; nothing sensible reaches them
  limits: { v: 60, w: 60, wheel: 250, crank: 80, pedal: 300, steer: 60, swingarm: 60, prismatic: 30 },
};

const FRAME = BODY_INDEX.frame;
const SWINGARM = BODY_INDEX.swingarm;
const REARWHEEL = BODY_INDEX.rearWheel;
const STEER = BODY_INDEX.steer;
const FORKLOWER = BODY_INDEX.forkLower;
const FRONTWHEEL = BODY_INDEX.frontWheel;
const CRANK = BODY_INDEX.crank;
const PEDALR = BODY_INDEX.pedalR;
const PEDALL = BODY_INDEX.pedalL;
const SADDLE = BODY_INDEX.saddle;
const dSW = 5 + SWINGARM, dRW = 5 + REARWHEEL, dST = 5 + STEER, dFK = 5 + FORKLOWER, dFW = 5 + FRONTWHEEL;
const dCR = 5 + CRANK, dPR = 5 + PEDALR, dPL = 5 + PEDALL, dSD = 5 + SADDLE;

const MAX_CONTACTS = 96;
const MAX_SUBSTEPS = 320;

const clampRange = (x, lo, hi, def) => (x >= lo ? (x <= hi ? x : hi) : x < lo ? lo : def);

function mergeParams(over) {
  const out = {};
  for (const k in PARAMS) {
    const v = PARAMS[k];
    out[k] = typeof v === 'object' ? { ...v, ...(over && over[k]) } : over && k in over ? over[k] : v;
  }
  return out;
}

// Front and rear numbers of the telemetry. A class of its own so that the
// fields stay plain doubles and writing them every substep allocates nothing.
class Pair {
  constructor() {
    this.front = 0;
    this.rear = 0;
  }
}

export function createBikeSim(opts = {}) {
  const terrain = opts.terrain || createTerrain();
  const prm = mergeParams(opts.params);
  const H = prm.substep;
  const tree = createTree();
  const { pos, quat, q, u, R, P, V, W, AX } = tree;
  const TX = tree.X, TF = tree.F;
  tree.par[1] = H;
  const tyreProbe = createTyreProbe(terrain);
  const pin = tyreProbe.pin, patches = tyreProbe.out;
  const tio = terrain.io;

  // ---- solver storage
  const A = new Float64Array(ND * ND);
  const tau = new Float64Array(ND);
  const bias = new Float64Array(ND);
  const rhs = new Float64Array(ND);
  const du = new Float64Array(ND);
  const umid = new Float64Array(ND);
  const act = new Int32Array(ND);
  let nact = 0;
  const tmp2 = new Float64Array(2);
  const snapshot = new Float64Array(3 + 4 + NB);
  const momentum = new Float64Array(6); // linear, then angular about the world origin
  // Doubles handed between the functions of a substep go through these arrays
  // instead of arguments and return values, which V8 would box on the heap.
  const ctl = new Float64Array(16); // sanitised controls and per-substep values
  const C_BF = 0, C_BR = 1, C_CRANK = 2, C_STEER = 3, C_RIDER = 4, C_FP = 5, C_SP = 6;
  const C_FR = 7, C_FC = 8, C_SR = 9, C_SC = 10, C_FLOCK = 11, C_SLOCK = 12, C_KTYRE = 13, C_G = 14, C_CEIL = 15;
  const reg = new Float64Array(8); // joint helpers, see jointFriction and jointStop
  const cin = new Float64Array(16); // pointContact input
  const K_X = 0, K_N = 3, K_PEN = 6, K_KN = 7, K_CN = 8, K_KEXTRA = 9, K_PENEXTRA = 10, K_SCALE = 11, K_KT = 12, K_CT = 13, K_MU = 14;
  const cout = new Float64Array(4); // pointContact output: normal force, total force
  const clock = new Float64Array(2); // simulated time, unsimulated remainder
  // scratch of relJac (point Jacobian without its base columns) and of addSpinWeight (spin gradient)
  const relJ = new Float64Array(NB * 3);
  const relDof = new Int32Array(NB);
  let relN = 0;
  const spinS = new Float64Array(3 + NB);
  const spinDof = new Int32Array(3 + NB);

  // ---- element state
  const frictionZ = new Float64Array(4); // bristle angles: front brake, rear brake, crank, headset
  const tyreS = new Float64Array(6); // tyre bristle deflection, front then rear
  const rollZ = new Float64Array(2); // rolling resistance bristle angle, front then rear
  const fwState = new Float64Array(1); // freewheel: cog angle at which the pawls engage
  const spheres = contactSpheres();
  const NS = spheres.length;
  const sphBody = new Int32Array(NS);
  const sphP = new Float64Array(NS * 3);
  const sphR = new Float64Array(NS);
  const sphMu = new Float64Array(NS);
  const sphRing = new Uint8Array(NS);
  const sphS = new Float64Array(NS * 3);
  const sphOn = new Uint8Array(NS);
  spheres.forEach((s, i) => {
    sphBody[i] = BODY_INDEX[s.body];
    sphP.set(s.p, i * 3);
    sphR[i] = s.r;
    sphMu[i] = s.mu;
    sphRing[i] = s.ring ? 1 : 0;
  });
  const userForces = [];
  const frameI6 = new Float64Array(6);
  const frameCom = [0, 0, 0];
  const massState = new Float64Array([-1]); // rider mass currently folded into the frame
  let elementsOn = true;
  let mode = 'upright';
  let faults = 0;
  let dropperWasLocked = true;

  // the air share of a tyre's stiffness grows with its contact patch, as sqrt(wheel radius * section); front, then rear
  const patchScale = new Float64Array(2);
  patchScale[0] = 1;
  patchScale[1] = Math.sqrt((WHEEL.rear.tyreRadius * WHEEL.rear.tyreSection) / (WHEEL.front.tyreRadius * WHEEL.front.tyreSection));

  const qTop = swingarmAngleForStroke(0);
  const axleYTop = -PT.swingarm.rearAxle[0] * Math.sin(qTop) + PT.swingarm.rearAxle[1] * Math.cos(qTop);
  const cogRadius = (DRIVE.cogTeeth * DRIVE.chainPitch) / (2 * Math.PI);
  const pawlPitch = (2 * Math.PI) / prm.freewheel.pawls;
  const rateLimit = new Float64Array(NB);
  {
    const l = prm.limits;
    rateLimit[SWINGARM] = l.swingarm; rateLimit[STEER] = l.steer; rateLimit[CRANK] = l.crank;
    rateLimit[REARWHEEL] = l.wheel; rateLimit[FRONTWHEEL] = l.wheel;
    rateLimit[PEDALR] = l.pedal; rateLimit[PEDALL] = l.pedal;
    rateLimit[FORKLOWER] = l.prismatic; rateLimit[SADDLE] = l.prismatic;
  }
  const steerMin = BODIES[STEER].joint.min;
  const steerMax = BODIES[STEER].joint.max;
  // mechanical range of every joint that has one; the swingarm's comes from the shock stroke
  const jointMin = new Float64Array(NB).fill(-Infinity);
  const jointMax = new Float64Array(NB).fill(Infinity);
  for (let i = 1; i < NB; i++) {
    const j = BODIES[i].joint;
    if (j.min !== undefined) jointMin[i] = j.min;
    if (j.max !== undefined) jointMax[i] = j.max;
  }
  jointMin[SWINGARM] = qTop;
  jointMax[SWINGARM] = swingarmAngleForStroke(SHOCK.stroke);

  // ---- public state objects
  const qOut = {};
  const qdOut = {};
  for (const n of JOINT_NAMES) {
    qOut[n] = 0;
    qdOut[n] = 0;
  }
  const base = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0] };
  const poses = {};
  for (const n of BODY_NAMES) poses[n] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  const telemetry = {
    forkTravel: 0, shockStroke: 0, shockLength: SHOCK.eyeToEye, rearWheelTravel: 0,
    forkForce: 0, shockForce: 0,
    speed: 0,
    wheelSpeed: new Pair(), cadence: 0,
    wheelLoad: new Pair(),
    tyre: {
      front: { active: false, point: [0, 0, 0], force: [0, 0, 0] },
      rear: { active: false, point: [0, 0, 0], force: [0, 0, 0] },
    },
    contacts: Array.from({ length: MAX_CONTACTS }, () => ({ body: '', point: [0, 0, 0], force: [0, 0, 0] })),
    contactCount: 0,
    brakeTorque: new Pair(), chainTension: 0,
    freewheel: { engaged: false, clicks: 0 },
    energy: { kinetic: 0, potential: 0 },
  };
  const controls = {
    brakeFront: 0, brakeRear: 0,
    crankTorque: 0,
    steerTarget: null,
    dropperLever: 0,
    riderMass: 0,
    forkPressure: 1, shockPressure: 1,
    forkRebound: 0.5, forkCompression: 0.5, shockRebound: 0.5, shockCompression: 0.5,
    forkLockout: false, shockLockout: false,
    tirePressure: 22,
    gravity: 9.81,
    timeScale: 1,
  };

  // Shock length and its derivative with respect to the swingarm angle, into
  // tmp2 (same geometry as kinematics.shockState).
  function shockGeometry() {
    const c = Math.cos(q[SWINGARM]), s = Math.sin(q[SWINGARM]);
    const ex = SHOCK.swingarmEye[0], ey = SHOCK.swingarmEye[1];
    const X = ex * c + ey * s, Y = -ex * s + ey * c;
    const dx = X - SHOCK.frameMount[0], dy = Y - SHOCK.frameMount[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    tmp2[0] = len;
    tmp2[1] = (dx * Y - dy * X) / len;
  }

  // ------------------------------------------------------------- mass, modes
  // Fold the rider lump (mass ctl[C_RIDER] at RIDER_COM) into the frame body.
  function applyRiderMass() {
    const mr = ctl[C_RIDER];
    if (mr === massState[0]) return;
    massState[0] = mr;
    const f = MASS.frame;
    const m = f.m + mr;
    for (let k = 0; k < 3; k++) frameCom[k] = (f.m * f.com[k] + mr * RIDER_COM[k]) / m;
    const ax = f.com[0] - frameCom[0], ay = f.com[1] - frameCom[1], az = f.com[2] - frameCom[2];
    const bx = RIDER_COM[0] - frameCom[0], by = RIDER_COM[1] - frameCom[1], bz = RIDER_COM[2] - frameCom[2];
    frameI6[0] = f.I[0] + f.m * (ay * ay + az * az) + mr * (RIDER_K2[0] + by * by + bz * bz);
    frameI6[1] = -f.m * ax * ay - mr * bx * by;
    frameI6[2] = -f.m * ax * az - mr * bx * bz;
    frameI6[3] = f.I[1] + f.m * (ax * ax + az * az) + mr * (RIDER_K2[1] + bx * bx + bz * bz);
    frameI6[4] = -f.m * ay * az - mr * by * bz;
    frameI6[5] = f.I[2] + f.m * (ax * ax + ay * ay) + mr * (RIDER_K2[2] + bx * bx + by * by);
    tree.setBodyMass(FRAME, m, frameCom, frameI6);
  }

  function buildActive(dropperLocked) {
    nact = 0;
    if (mode === 'free') {
      for (let k = 0; k < 6; k++) act[nact++] = k;
    } else if (mode === 'upright') {
      act[nact++] = 0;
      act[nact++] = 1;
      act[nact++] = 5;
      u[2] = 0; u[3] = 0; u[4] = 0;
    } else {
      for (let k = 0; k < 6; k++) u[k] = 0;
    }
    for (let i = 1; i < NB; i++) {
      if (i === SADDLE && dropperLocked) {
        u[dSD] = 0;
        continue;
      }
      act[nact++] = 5 + i;
    }
  }

  // ---------------------------------------------------------------- controls
  // Copy the controls into ctl with every value made finite and in range.
  function readControls(c) {
    const pf = prm.fork, ps = prm.shock;
    ctl[C_BF] = clampRange(c.brakeFront, 0, 1, 0);
    ctl[C_BR] = clampRange(c.brakeRear, 0, 1, 0);
    ctl[C_CRANK] = clampRange(c.crankTorque, -prm.crank.maxTorque, prm.crank.maxTorque, 0);
    const st = c.steerTarget;
    ctl[C_STEER] = typeof st === 'number' ? clampRange(st, steerMin, steerMax, NaN) : NaN;
    ctl[C_RIDER] = clampRange(c.riderMass, 0, 250, 0);
    ctl[C_FP] = clampRange(c.forkPressure, 0.3, 2, 1);
    ctl[C_SP] = clampRange(c.shockPressure, 0.3, 2, 1);
    // damper knobs 0..1 scale the mid setting from 1 / knobRange to knobRange
    ctl[C_FR] = pf.cReb * Math.pow(pf.knobRange, 2 * clampRange(c.forkRebound, 0, 1, 0.5) - 1);
    ctl[C_FC] = pf.cComp * Math.pow(pf.knobRange, 2 * clampRange(c.forkCompression, 0, 1, 0.5) - 1);
    ctl[C_SR] = ps.cReb * Math.pow(ps.knobRange, 2 * clampRange(c.shockRebound, 0, 1, 0.5) - 1);
    ctl[C_SC] = ps.cComp * Math.pow(ps.knobRange, 2 * clampRange(c.shockCompression, 0, 1, 0.5) - 1);
    ctl[C_FLOCK] = c.forkLockout ? 1 : 0;
    ctl[C_SLOCK] = c.shockLockout ? 1 : 0;
    // air share of the tyre stiffness as a multiple of k20; tyreContact adds the casing share
    ctl[C_KTYRE] = 0.035 * clampRange(c.tirePressure, 5, 60, 22);
    ctl[C_G] = clampRange(c.gravity, -50, 50, 9.81);
  }

  // ---------------------------------------------------------- joint elements
  // Elastic stick-slip friction on one joint: a bristle spring that saturates
  // at the capacity reg[0], so a held joint does not creep. Torque in reg[1].
  function jointFriction(slot, dof, p) {
    const cap = reg[0];
    if (!(cap > 0)) {
      frictionZ[slot] = 0;
      reg[1] = 0;
      return;
    }
    const v = u[dof], k = p.k;
    let z = frictionZ[slot] + H * v;
    let t = -k * (z + H * v) - p.c * v;
    if (t > cap || t < -cap) {
      t = t > 0 ? cap : -cap;
      z = -t / k;
    } else {
      A[dof * ND + dof] += H * (H * k + p.c);
    }
    frictionZ[slot] = z;
    tau[dof] += t;
    reg[1] = t;
  }

  // Unilateral spring-damper stop on one joint coordinate. reg[0] and reg[1]
  // are the penetration past the stop and its rate, reg[2] the squared
  // Jacobian from the stop coordinate to the joint. The force (dir = +1 pushes
  // the coordinate up) is added to reg[3]. Evaluated at the predicted
  // position so the stop engages in time.
  function jointStop(dof, dir, p) {
    const rate = reg[1];
    const pred = reg[0] + H * rate;
    if (pred <= 0) return;
    const f = p.k * pred + p.c * rate;
    if (f <= 0) return;
    A[dof * ND + dof] += H * (H * p.k + p.c) * reg[2];
    reg[3] += dir * f;
  }

  function viscousCoulomb(dof, p) {
    const v = u[dof];
    const cc = p.coulomb / Math.sqrt(v * v + p.coulombSpeed * p.coulombSpeed);
    tau[dof] -= (p.viscous + cc) * v;
    A[dof * ND + dof] += H * (p.viscous + cc);
  }

  // Spring, damper and seal friction of the fork or the shock for travel
  // reg[4] and rate reg[5]. Resisting force in reg[6], its slope with respect
  // to the rate in reg[7].
  function strut(p, isFork) {
    const x = reg[4], v = reg[5];
    // Air spring with a self-equalised negative chamber: zero net force at
    // top-out, a steep first few millimetres while the negative chamber
    // expands, a flatter middle and a progressive end.
    const xp = x < 0.96 * p.Lp ? x : 0.96 * p.Lp;
    const xn = x > -0.8 * p.Ln ? x : -0.8 * p.Ln;
    const fs = p.F0 * ctl[isFork ? C_FP : C_SP] * (Math.pow(1 - xp / p.Lp, -p.gamma) - Math.pow(1 + xn / p.Ln, -p.gamma));
    // Digressive damper: slope c up to the knee speed, hi * c beyond it. A
    // lockout is a very stiff compression circuit with a blow-off.
    const cr = ctl[isFork ? C_FR : C_SR];
    const locked = ctl[isFork ? C_FLOCK : C_SLOCK] > 0;
    let c = cr, knee = p.knee, hi = p.hi;
    if (v >= 0) {
      if (locked) {
        c = p.lockC;
        knee = p.lockBlowoff / c;
        hi = p.cComp / c;
      } else {
        c = ctl[isFork ? C_FC : C_SC];
      }
    }
    const a = v < 0 ? -v : v;
    let fd = c * v, slope = c;
    if (a > knee) {
      fd = c * knee + hi * c * (a - knee);
      if (v < 0) fd = -fd;
      slope = hi * c;
    }
    // near zero speed the stiffer side governs the implicit term
    if (v >= 0 && !locked && v < p.frictionSpeed && slope < cr) slope = cr;
    const fr = p.friction / Math.sqrt(v * v + p.frictionSpeed * p.frictionSpeed);
    reg[6] = fs + fd + fr * v;
    reg[7] = slope + fr;
    if (isFork) telemetry.forkForce = fs + fd;
    else telemetry.shockForce = fs + fd;
  }

  function suspension() {
    // fork
    let x = q[FORKLOWER], v = u[dFK];
    reg[4] = x; reg[5] = v;
    strut(prm.fork, true);
    reg[3] = -reg[6];
    A[dFK * ND + dFK] += H * reg[7];
    reg[2] = 1;
    reg[0] = -x; reg[1] = -v;
    jointStop(dFK, 1, prm.forkStop);
    reg[0] = x - FORK.travel; reg[1] = v;
    jointStop(dFK, -1, prm.forkStop);
    tau[dFK] += reg[3];

    // shock, through the swingarm angle
    shockGeometry();
    const j = -tmp2[1]; // d(stroke)/d(angle)
    x = SHOCK.eyeToEye - tmp2[0];
    v = j * u[dSW];
    reg[4] = x; reg[5] = v;
    strut(prm.shock, false);
    reg[3] = -reg[6];
    A[dSW * ND + dSW] += H * reg[7] * j * j;
    reg[2] = j * j;
    reg[0] = -x; reg[1] = -v;
    jointStop(dSW, 1, prm.shockStop);
    reg[0] = x - SHOCK.stroke; reg[1] = v;
    jointStop(dSW, -1, prm.shockStop);
    tau[dSW] += reg[3] * j;
  }

  function steering() {
    const p = prm.steer;
    const x = q[STEER], v = u[dST];
    let t = -p.viscous * v;
    let w = H * p.viscous;
    // end stops: a soft zone before each limit, then a hard stop
    const over = x > 0 ? x - steerMax : steerMin - x;
    const out = x > 0 ? v : -v;
    if (over > -p.softZone) {
      const dir = x > 0 ? -1 : 1;
      const f = p.kSoft * (over + p.softZone + H * out) + p.cSoft * out;
      if (f > 0) {
        t += dir * f;
        w += H * (H * p.kSoft + p.cSoft);
      }
      if (over + H * out > 0) {
        const g = p.kHard * (over + H * out) + p.cHard * out;
        if (g > 0) {
          t += dir * g;
          w += H * (H * p.kHard + p.cHard);
        }
      }
    }
    const goal = ctl[C_STEER];
    if (goal === goal) {
      const s = p.kp * (goal - x - H * v) - p.kd * v;
      if (s > p.maxTorque) t += p.maxTorque;
      else if (s < -p.maxTorque) t -= p.maxTorque;
      else {
        t += s;
        w += H * (H * p.kp + p.kd);
      }
    }
    tau[dST] += t;
    A[dST * ND + dST] += w;
    reg[0] = prm.headset.cap;
    jointFriction(3, dST, prm.headset);
  }

  function drivetrain() {
    const pb = prm.brake, pc = prm.crank, pf = prm.freewheel;
    viscousCoulomb(dFW, prm.wheel);
    viscousCoulomb(dRW, prm.wheel);
    viscousCoulomb(dPR, prm.pedal);
    viscousCoulomb(dPL, prm.pedal);
    reg[0] = pb.maxTorque * ctl[C_BF];
    jointFriction(0, dFW, pb);
    telemetry.brakeTorque.front = reg[1];
    reg[0] = pb.maxTorque * ctl[C_BR];
    jointFriction(1, dRW, pb);
    telemetry.brakeTorque.rear = reg[1];

    // crank: bearing friction and the rider's torque, which fades out as the
    // cranks spin faster than legs can follow
    let drive = ctl[C_CRANK];
    const along = drive > 0 ? u[dCR] : -u[dCR];
    if (along > pc.spinStart) {
      if (along < pc.spinEnd) {
        const band = pc.spinEnd - pc.spinStart;
        A[dCR * ND + dCR] += (H * (drive > 0 ? drive : -drive)) / band;
        drive *= (pc.spinEnd - along) / band;
      } else {
        drive = 0;
      }
    }
    tau[dCR] += drive - pc.viscous * u[dCR];
    A[dCR * ND + dCR] += H * pc.viscous;
    reg[0] = prm.crankBearing.cap;
    jointFriction(2, dCR, prm.crankBearing);

    // chain and freewheel: phi is how far the cog has turned ahead of the hub
    const gr = DRIVE.ratio;
    const phi = gr * (q[CRANK] - q[SWINGARM]) - q[REARWHEEL];
    const phid = gr * (u[dCR] - u[dSW]) - u[dRW];
    const slack = fwState[0] - phi;
    if (slack > pawlPitch) {
      const n = Math.floor(slack / pawlPitch);
      fwState[0] -= n * pawlPitch;
      telemetry.freewheel.clicks += n;
    }
    const pred = phi - fwState[0] + H * phid;
    let torque = pred > 0 ? pf.k * pred + pf.c * phid : 0;
    let w;
    if (torque > 0) {
      w = H * (H * pf.k + pf.c);
      telemetry.freewheel.engaged = true;
      telemetry.chainTension = torque / cogRadius;
    } else {
      const cd = pf.drag / Math.sqrt(phid * phid + pf.dragSpeed * pf.dragSpeed);
      torque = cd * phid;
      w = H * cd;
      telemetry.freewheel.engaged = false;
      telemetry.chainTension = 0;
    }
    tau[dCR] -= torque * gr;
    tau[dSW] += torque * gr;
    tau[dRW] += torque;
    const wg = w * gr, wgg = wg * gr;
    A[dCR * ND + dCR] += wgg;
    A[dSW * ND + dSW] += wgg;
    A[dRW * ND + dRW] += w;
    A[dCR * ND + dSW] -= wgg;
    A[dSW * ND + dCR] -= wgg;
    A[dCR * ND + dRW] -= wg;
    A[dRW * ND + dCR] -= wg;
    A[dSW * ND + dRW] += wg;
    A[dRW * ND + dSW] += wg;
  }

  // The rider's feet, or the hand that turns the cranks, hold both pedals level
  // in the frame: a capped spring-damper on the platform angle q_crank + q_pedal.
  function feet() {
    const p = prm.foot;
    const present = ctl[C_CRANK] !== 0 || (ctl[C_RIDER] > 0 && mode !== 'stand');
    if (!present || !(p.maxTorque > 0)) return;
    for (let side = 0; side < 2; side++) {
      const body = side === 0 ? PEDALR : PEDALL, d = 5 + body;
      // the platform is the same either way up
      let a = q[CRANK] + q[body];
      a -= Math.PI * Math.round(a / Math.PI);
      const v = u[dCR] + u[d];
      let t = -p.k * (a + H * v) - p.c * v;
      if (t > p.maxTorque) t = p.maxTorque;
      else if (t < -p.maxTorque) t = -p.maxTorque;
      else {
        const w = H * (H * p.k + p.c);
        A[dCR * ND + dCR] += w;
        A[d * ND + d] += w;
        A[dCR * ND + d] += w;
        A[d * ND + dCR] += w;
      }
      tau[dCR] += t;
      tau[d] += t;
    }
  }

  function dropper() {
    const p = prm.dropper;
    const x = q[SADDLE], v = u[dSD];
    reg[3] = p.gas * (1 + p.gasRise * (1 - x / DROPPER.travel)) - p.c * v;
    A[dSD * ND + dSD] += H * p.c;
    reg[2] = 1;
    reg[0] = -x; reg[1] = -v;
    jointStop(dSD, 1, prm.dropperStop);
    reg[0] = x - DROPPER.travel; reg[1] = v;
    jointStop(dSD, -1, prm.dropperStop);
    tau[dSD] += reg[3];
  }

  // ---------------------------------------------------- reduced Jacobians
  // Joint columns of the point Jacobian of `body` at the world point TX, the
  // base columns left out. That is the Jacobian of the point relative to the
  // frame point it coincides with: J_body - J_frame, since J_frame is exactly
  // the six base columns of J_body. A force F on the body with -F on the frame
  // at the same point therefore has the generalized force relJ^T F: nothing on
  // the base rows, so it adds no net force and no net moment to the bike.
  function relJac(body) {
    const x = TX[0], y = TX[1], z = TX[2];
    const n = tree.chainLen[body], o = body * NB;
    for (let c = 0; c < n; c++) {
      const b = tree.chain[o + c], b3 = b * 3, c3 = c * 3;
      const ax = AX[b3], ay = AX[b3 + 1], az = AX[b3 + 2];
      if (tree.jtype[b] === 1) {
        const dx = x - P[b3], dy = y - P[b3 + 1], dz = z - P[b3 + 2];
        relJ[c3] = ay * dz - az * dy;
        relJ[c3 + 1] = az * dx - ax * dz;
        relJ[c3 + 2] = ax * dy - ay * dx;
      } else {
        relJ[c3] = ax; relJ[c3 + 1] = ay; relJ[c3 + 2] = az;
      }
      relDof[c] = 5 + b;
    }
    relN = n;
  }

  // out += relJ^T TF[0..2] for the last relJac.
  function relApply(out) {
    const fx = TF[0], fy = TF[1], fz = TF[2];
    for (let c = 0; c < relN; c++) {
      const c3 = c * 3;
      out[relDof[c]] += relJ[c3] * fx + relJ[c3 + 1] * fy + relJ[c3 + 2] * fz;
    }
  }

  // A += TF[3] relJ^T relJ for the last relJac.
  function relAddJWJ() {
    const w = TF[3];
    for (let a = 0; a < relN; a++) {
      const a3 = a * 3, row = relDof[a] * ND;
      const jx = w * relJ[a3], jy = w * relJ[a3 + 1], jz = w * relJ[a3 + 2];
      for (let c = 0; c < relN; c++) {
        const c3 = c * 3;
        A[row + relDof[c]] += jx * relJ[c3] + jy * relJ[c3 + 1] + jz * relJ[c3 + 2];
      }
    }
  }

  // A += TF[3] s s^T, where s is the gradient of the spin of `body` about the
  // unit world axis TF[0..2] with respect to u (the row tree.applyTorque uses).
  function addSpinWeight(body) {
    const nx = TF[0], ny = TF[1], nz = TF[2], w = TF[3];
    spinS[0] = nx; spinS[1] = ny; spinS[2] = nz;
    spinDof[0] = 3; spinDof[1] = 4; spinDof[2] = 5;
    let m = 3;
    const n = tree.chainLen[body], o = body * NB;
    for (let c = 0; c < n; c++) {
      const b = tree.chain[o + c], b3 = b * 3;
      if (tree.jtype[b] !== 1) continue;
      spinS[m] = AX[b3] * nx + AX[b3 + 1] * ny + AX[b3 + 2] * nz;
      spinDof[m++] = 5 + b;
    }
    for (let a = 0; a < m; a++) {
      const row = spinDof[a] * ND, sa = w * spinS[a];
      for (let c = 0; c < m; c++) A[row + spinDof[c]] += sa * spinS[c];
    }
  }

  // ---------------------------------------------------------------- contact
  // Normal and friction force at one contact point of a body, described in
  // cin. s holds the bristle deflection (3 numbers at offset so). Writes the
  // normal force to cout[0] (0 if the contact is open) and the total force to
  // cout[1..3].
  function pointContact(body, s, so, friction) {
    const b3 = body * 3;
    const x = cin[K_X], y = cin[K_X + 1], z = cin[K_X + 2];
    const nx = cin[K_N], ny = cin[K_N + 1], nz = cin[K_N + 2];
    const rx = x - P[b3], ry = y - P[b3 + 1], rz = z - P[b3 + 2];
    const vx = V[b3] + W[b3 + 1] * rz - W[b3 + 2] * ry;
    const vy = V[b3 + 1] + W[b3 + 2] * rx - W[b3] * rz;
    const vz = V[b3 + 2] + W[b3] * ry - W[b3 + 1] * rx;
    const vn = vx * nx + vy * ny + vz * nz;
    const pred = cin[K_PEN] - H * vn;
    cout[0] = 0;
    if (pred <= 0) return;
    const cn = cin[K_CN], scale = cin[K_SCALE];
    let k = cin[K_KN];
    let N = k * pred - cn * vn;
    if (pred > cin[K_PENEXTRA]) {
      N += cin[K_KEXTRA] * (pred - cin[K_PENEXTRA]);
      k += cin[K_KEXTRA];
    }
    N *= scale;
    if (N <= 0) return;
    let fx = N * nx, fy = N * ny, fz = N * nz;
    let wt = 0;
    if (friction) {
      const kt = cin[K_KT], ct = cin[K_CT];
      const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz;
      let sx = s[so] + H * tx, sy = s[so + 1] + H * ty, sz = s[so + 2] + H * tz;
      const sn = sx * nx + sy * ny + sz * nz;
      sx -= sn * nx; sy -= sn * ny; sz -= sn * nz;
      let gx = -kt * (sx + H * tx) - ct * tx;
      let gy = -kt * (sy + H * ty) - ct * ty;
      let gz = -kt * (sz + H * tz) - ct * tz;
      const g = Math.sqrt(gx * gx + gy * gy + gz * gz);
      const cap = cin[K_MU] * N;
      if (g > cap) {
        const r = cap / g;
        gx *= r; gy *= r; gz *= r;
        sx = -gx / kt; sy = -gy / kt; sz = -gz / kt;
      } else {
        wt = H * (H * kt + ct);
      }
      s[so] = sx; s[so + 1] = sy; s[so + 2] = sz;
      fx += gx; fy += gy; fz += gz;
    }
    TX[0] = x; TX[1] = y; TX[2] = z;
    tree.pointJac(body);
    TF[0] = fx; TF[1] = fy; TF[2] = fz;
    tree.applyJ(tau);
    TF[3] = wt; TF[4] = H * (H * k + cn) * scale;
    TF[5] = nx; TF[6] = ny; TF[7] = nz;
    tree.addJWJ(A);
    cout[0] = N; cout[1] = fx; cout[2] = fy; cout[3] = fz;
  }

  function tyreContact(body, dims, slot, tel, isFront) {
    const pt = prm.tyre;
    const b3 = body * 3, b9 = body * 9;
    const rt = dims.tyreSection / 2;
    const ax = R[b9 + 2], ay = R[b9 + 5], az = R[b9 + 8];
    let load = 0, fx = 0, fy = 0, fz = 0;
    let gripped = false;
    tel.active = false;
    if (P[b3 + 1] - dims.tyreRadius - 0.02 < ctl[C_CEIL]) {
      pin[0] = P[b3]; pin[1] = P[b3 + 1]; pin[2] = P[b3 + 2];
      pin[3] = ax; pin[4] = ay; pin[5] = az;
      pin[6] = dims.tyreRadius - rt; pin[7] = rt;
      const n = tyreProbe.probe();
      // hand over to the sidewall spheres as the wheel lies down
      const fade = (Math.sqrt(1 - ay * ay) - 0.1) / 0.15;
      cin[K_KN] = pt.k20 * (0.3 + ctl[C_KTYRE] * patchScale[slot]); cin[K_CN] = pt.c;
      cin[K_KEXTRA] = pt.kRim; cin[K_PENEXTRA] = pt.rimPen * (dims.tyreRadius - dims.rimOuterRadius);
      cin[K_SCALE] = fade > 0 ? (fade < 1 ? fade : 1) : 0;
      cin[K_KT] = pt.kt; cin[K_CT] = pt.ct; cin[K_MU] = pt.mu;
      for (let k = 0; k < n; k++) {
        const o = k * PATCH;
        cin[K_PEN] = patches[o];
        cin[K_X] = patches[o + 1]; cin[K_X + 1] = patches[o + 2]; cin[K_X + 2] = patches[o + 3];
        cin[K_N] = patches[o + 4]; cin[K_N + 1] = patches[o + 5]; cin[K_N + 2] = patches[o + 6];
        pointContact(body, tyreS, slot * 3, k === 0);
        if (cout[0] > 0) {
          if (!tel.active) {
            tel.active = true;
            tel.point[0] = patches[o + 1]; tel.point[1] = patches[o + 2]; tel.point[2] = patches[o + 3];
          }
          if (k === 0) gripped = true;
          load += cout[0];
          fx += cout[1]; fy += cout[2]; fz += cout[3];
        }
      }
    }
    if (!gripped) {
      tyreS[slot * 3] = 0; tyreS[slot * 3 + 1] = 0; tyreS[slot * 3 + 2] = 0;
    }
    // Rolling resistance: a moment about the axle opposing the spin. It is a
    // bristle that saturates at the rolling value crr * load * radius, so a
    // standing wheel holds against a small torque such as the freewheel's drag
    // instead of creeping, and a rolling wheel feels what it always did.
    const cap = pt.crr * load * dims.tyreRadius;
    if (cap > 0 && pt.crrAngle > 0 && pt.crrSpeed > 0) {
      const spin = W[b3] * ax + W[b3 + 1] * ay + W[b3 + 2] * az;
      const k = cap / pt.crrAngle, c = cap / pt.crrSpeed;
      // the bristle yields only by rolling past crrAngle, so a quick rock within it springs back to where it was
      let z = rollZ[slot] + H * spin;
      if (z > pt.crrAngle) z = pt.crrAngle;
      else if (z < -pt.crrAngle) z = -pt.crrAngle;
      rollZ[slot] = z;
      let m = -k * (z + H * spin) - c * spin;
      if (m > cap) m = cap;
      else if (m < -cap) m = -cap;
      else {
        TF[0] = ax; TF[1] = ay; TF[2] = az;
        TF[3] = H * (H * k + c);
        addSpinWeight(body);
      }
      TF[0] = m * ax; TF[1] = m * ay; TF[2] = m * az;
      tree.applyTorque(tau, body);
    } else {
      rollZ[slot] = 0;
    }
    tel.force[0] = fx; tel.force[1] = fy; tel.force[2] = fz;
    if (isFront) telemetry.wheelLoad.front = load;
    else telemetry.wheelLoad.rear = load;
  }

  function sphereContacts() {
    const pc = prm.contact;
    const ceil = ctl[C_CEIL];
    let count = 0;
    // sidewall rings only matter once a wheel leans well over
    const leanF = R[FRONTWHEEL * 9 + 5], leanR = R[REARWHEEL * 9 + 5];
    const ringF = leanF > 0.5 || leanF < -0.5, ringR = leanR > 0.5 || leanR < -0.5;
    cin[K_KN] = pc.k; cin[K_CN] = pc.c;
    cin[K_KEXTRA] = 0; cin[K_PENEXTRA] = Infinity; cin[K_SCALE] = 1;
    cin[K_KT] = pc.kt; cin[K_CT] = pc.ct;
    for (let i = 0; i < NS; i++) {
      const body = sphBody[i];
      const i3 = i * 3, b3 = body * 3, b9 = body * 9;
      const r = sphR[i];
      let hit = false;
      if (!sphRing[i] || (body === FRONTWHEEL ? ringF : ringR)) {
        const lx = sphP[i3], ly = sphP[i3 + 1], lz = sphP[i3 + 2];
        const y = P[b3 + 1] + R[b9 + 3] * lx + R[b9 + 4] * ly + R[b9 + 5] * lz;
        if (y - r - 0.004 < ceil) {
          const x = P[b3] + R[b9] * lx + R[b9 + 1] * ly + R[b9 + 2] * lz;
          const z = P[b3 + 2] + R[b9 + 6] * lx + R[b9 + 7] * ly + R[b9 + 8] * lz;
          tio[0] = x; tio[1] = y; tio[2] = r + 0.004;
          terrain.sdfIO();
          const sd = tio[3];
          if (sd < r + 0.004) {
            const nx = tio[4], ny = tio[5];
            const px = x - sd * nx, py = y - sd * ny;
            cin[K_X] = px; cin[K_X + 1] = py; cin[K_X + 2] = z;
            cin[K_N] = nx; cin[K_N + 1] = ny; cin[K_N + 2] = 0;
            cin[K_PEN] = r - sd;
            cin[K_MU] = sphMu[i];
            pointContact(body, sphS, i3, true);
            if (cout[0] > 0) {
              hit = true;
              if (count < MAX_CONTACTS) {
                const e = telemetry.contacts[count++];
                e.body = BODY_NAMES[body];
                e.point[0] = px; e.point[1] = py; e.point[2] = z;
                e.force[0] = cout[1]; e.force[1] = cout[2]; e.force[2] = cout[3];
              }
            }
          }
        }
      }
      if (!hit && sphOn[i]) {
        sphS[i3] = 0; sphS[i3 + 1] = 0; sphS[i3 + 2] = 0;
      }
      sphOn[i] = hit ? 1 : 0;
    }
    telemetry.contactCount = count;
  }

  // A constant force TF[0..2] and a damper TF[3] (N s/m) on the world point TX
  // of a body. Reacted, the damper works against the same point carried by the
  // frame and its implicit matrix is relJ^T w relJ; else against the world.
  // The numbers come in TF because a fraction passed as an argument is boxed.
  function dampedPoint(body, reacted) {
    const c = TF[3];
    let fx = TF[0], fy = TF[1], fz = TF[2];
    let vx = 0, vy = 0, vz = 0;
    if (reacted) {
      relJac(body);
      for (let j = 0; j < relN; j++) {
        const j3 = j * 3, rate = u[relDof[j]];
        vx += relJ[j3] * rate; vy += relJ[j3 + 1] * rate; vz += relJ[j3 + 2] * rate;
      }
    } else {
      const b3 = body * 3;
      const rx = TX[0] - P[b3], ry = TX[1] - P[b3 + 1], rz = TX[2] - P[b3 + 2];
      vx = V[b3] + W[b3 + 1] * rz - W[b3 + 2] * ry;
      vy = V[b3 + 1] + W[b3 + 2] * rx - W[b3] * rz;
      vz = V[b3 + 2] + W[b3] * ry - W[b3 + 1] * rx;
    }
    fx -= c * vx; fy -= c * vy; fz -= c * vz;
    if (!(fx - fx === 0 && fy - fy === 0 && fz - fz === 0)) return;
    TF[0] = fx; TF[1] = fy; TF[2] = fz;
    TF[3] = H * c;
    if (reacted) {
      relApply(tau);
      relAddJWJ();
    } else {
      tree.pointJac(body);
      tree.applyJ(tau);
      TF[4] = TF[3]; TF[5] = 0; TF[6] = 1; TF[7] = 0;
      tree.addJWJ(A);
    }
  }

  // Forces from the user. One with relativeTo 'frame' is reacted by the frame
  // at the point where it acts, as a rider's push on a pedal is: it goes
  // through relJac instead of the full point Jacobian.
  function userForceElements() {
    for (let i = 0; i < userForces.length; i++) {
      const f = userForces[i];
      const body = f.index, b3 = body * 3, b9 = body * 9;
      const lx = +f.point[0], ly = +f.point[1], lz = +f.point[2];
      const x = P[b3] + R[b9] * lx + R[b9 + 1] * ly + R[b9 + 2] * lz;
      const y = P[b3 + 1] + R[b9 + 3] * lx + R[b9 + 4] * ly + R[b9 + 5] * lz;
      const z = P[b3 + 2] + R[b9 + 6] * lx + R[b9 + 7] * ly + R[b9 + 8] * lz;
      if (!(x - x === 0 && y - y === 0 && z - z === 0)) continue;
      TX[0] = x; TX[1] = y; TX[2] = z;
      const reacted = f.relativeTo === 'frame';
      const c = f.damping > 0 ? +f.damping : 0;
      const constant = f.kind === 'force';
      if (constant) {
        const fx = +f.force[0], fy = +f.force[1], fz = +f.force[2];
        if (!(fx - fx === 0 && fy - fy === 0 && fz - fz === 0)) continue;
        // no damper, or one that is not a number: the plain force
        if (c === 0 || c === Infinity) {
          TF[0] = fx; TF[1] = fy; TF[2] = fz;
          if (reacted) {
            relJac(body);
            relApply(tau);
          } else {
            tree.pointJac(body);
            tree.applyJ(tau);
          }
          continue;
        }
        // The damper steadies the point against whatever reacts the force. The
        // handle keeps showing the constant force alone.
        TF[0] = fx; TF[1] = fy; TF[2] = fz;
        TF[3] = c;
        dampedPoint(body, reacted);
        continue;
      }
      let vx = 0, vy = 0, vz = 0;
      if (reacted) {
        // The spring is carried by the frame, so it stretches and damps at the
        // velocity of the point relative to the frame. The force then depends
        // on the joint rates alone and its implicit matrix is relJ^T w relJ.
        relJac(body);
        for (let j = 0; j < relN; j++) {
          const j3 = j * 3, rate = u[relDof[j]];
          vx += relJ[j3] * rate; vy += relJ[j3 + 1] * rate; vz += relJ[j3 + 2] * rate;
        }
      } else {
        const rx = x - P[b3], ry = y - P[b3 + 1], rz = z - P[b3 + 2];
        vx = V[b3] + W[b3 + 1] * rz - W[b3 + 2] * ry;
        vy = V[b3 + 1] + W[b3 + 2] * rx - W[b3] * rz;
        vz = V[b3 + 2] + W[b3] * ry - W[b3 + 1] * rx;
      }
      // The pull of the spring is capped first and the damping acts on top,
      // so a saturated spring still brakes the body it is hauling in.
      const k = f.stiffness > 0 ? +f.stiffness : 0;
      const cap = f.maxForce >= 0 ? +f.maxForce : Infinity;
      let fx = k * (f.target[0] - x - H * vx);
      let fy = k * (f.target[1] - y - H * vy);
      let fz = k * (f.target[2] - z - H * vz);
      let mag = Math.sqrt(fx * fx + fy * fy + fz * fz);
      let w = H * H * k;
      if (mag > cap) {
        const r = cap / mag;
        fx *= r; fy *= r; fz *= r;
        w *= r;
      }
      fx -= c * vx; fy -= c * vy; fz -= c * vz;
      w += H * c;
      mag = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (!(mag - mag === 0)) {
        f.force[0] = 0; f.force[1] = 0; f.force[2] = 0;
        f.magnitude = 0;
        continue;
      }
      if (mag > cap) {
        const r = cap / mag;
        fx *= r; fy *= r; fz *= r;
        w *= r;
        mag = cap;
      }
      TF[0] = fx; TF[1] = fy; TF[2] = fz;
      TF[3] = w;
      if (reacted) {
        relApply(tau);
        relAddJWJ();
      } else {
        tree.pointJac(body);
        tree.applyJ(tau);
        TF[4] = w; TF[5] = 0; TF[6] = 1; TF[7] = 0;
        tree.addJWJ(A);
      }
      f.force[0] = fx; f.force[1] = fy; f.force[2] = fz;
      f.magnitude = mag;
      // A second damper on another point of the body steadies it where the
      // spring's own cannot reach. It is no part of the pull the handle shows.
      const cs = f.steadyDamping > 0 ? +f.steadyDamping : 0;
      const sp = f.steadyPoint;
      if (cs > 0 && cs !== Infinity && sp) {
        const sx = +sp[0], sy = +sp[1], sz = +sp[2];
        TX[0] = P[b3] + R[b9] * sx + R[b9 + 1] * sy + R[b9 + 2] * sz;
        TX[1] = P[b3 + 1] + R[b9 + 3] * sx + R[b9 + 4] * sy + R[b9 + 5] * sz;
        TX[2] = P[b3 + 2] + R[b9 + 6] * sx + R[b9 + 7] * sy + R[b9 + 8] * sz;
        TF[0] = 0; TF[1] = 0; TF[2] = 0;
        TF[3] = cs;
        if (TX[0] - TX[0] === 0 && TX[1] - TX[1] === 0 && TX[2] - TX[2] === 0) dampedPoint(body, reacted);
      }
    }
  }

  function aeroDrag() {
    const p = prm.aero;
    const lx = p.point[0], ly = p.point[1], lz = p.point[2];
    const rx = R[0] * lx + R[1] * ly + R[2] * lz;
    const ry = R[3] * lx + R[4] * ly + R[5] * lz;
    const rz = R[6] * lx + R[7] * ly + R[8] * lz;
    const vx = V[0] + W[1] * rz - W[2] * ry;
    const vy = V[1] + W[2] * rx - W[0] * rz;
    const vz = V[2] + W[0] * ry - W[1] * rx;
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const kd = -0.5 * p.rho * (p.cdaBike + (ctl[C_RIDER] > 0 ? p.cdaRider : 0)) * sp;
    TX[0] = P[0] + rx; TX[1] = P[1] + ry; TX[2] = P[2] + rz;
    tree.pointJac(FRAME);
    TF[0] = kd * vx; TF[1] = kd * vy; TF[2] = kd * vz;
    tree.applyJ(tau);
  }

  // ---------------------------------------------------------------- substep
  function clampVelocities() {
    const lim = prm.limits;
    const v2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    if (v2 > lim.v * lim.v) {
      const s = lim.v / Math.sqrt(v2);
      u[0] *= s; u[1] *= s; u[2] *= s;
    }
    const w2 = u[3] * u[3] + u[4] * u[4] + u[5] * u[5];
    if (w2 > lim.w * lim.w) {
      const s = lim.w / Math.sqrt(w2);
      u[3] *= s; u[4] *= s; u[5] *= s;
    }
    for (let i = 1; i < NB; i++) {
      const m = rateLimit[i];
      const d = 5 + i;
      if (u[d] > m) u[d] = m;
      else if (u[d] < -m) u[d] = -m;
    }
  }

  // One fixed step. Returns false if the state went non-finite.
  function substep(wantEnergy) {
    const c = sim.controls;
    readControls(c);
    applyRiderMass();
    tree.par[0] = ctl[C_G];
    const dropperLocked = !(c.dropperLever > 0.5);
    if (dropperLocked && !dropperWasLocked) {
      // lock at a position inside the travel so the stop springs carry nothing
      q[SADDLE] = q[SADDLE] < 0 ? 0 : q[SADDLE] > DROPPER.travel ? DROPPER.travel : q[SADDLE];
    }
    dropperWasLocked = dropperLocked;
    buildActive(dropperLocked);

    tree.kinematics();
    tree.velocities(u);
    tree.massMatrix(A);
    tree.inverseDynamics(null, bias);
    tau.fill(0);

    if (elementsOn) {
      suspension();
      steering();
      drivetrain();
      feet();
      if (!dropperLocked) dropper();
      tio[0] = pos[0] - 1.5; tio[1] = pos[0] + 1.5;
      terrain.ceilingIO();
      ctl[C_CEIL] = tio[3];
      tyreContact(FRONTWHEEL, WHEEL.front, 0, telemetry.tyre.front, true);
      tyreContact(REARWHEEL, WHEEL.rear, 1, telemetry.tyre.rear, false);
      sphereContacts();
      aeroDrag();
    }
    userForceElements();

    for (let k = 0; k < ND; k++) rhs[k] = H * (tau[k] - bias[k]);
    if (!tree.factor(A, act, nact)) return false;
    tree.solve(rhs, du, act, nact);
    // corrector: bias forces at the mid-step velocity
    for (let k = 0; k < ND; k++) umid[k] = u[k] + 0.5 * du[k];
    tree.velocities(umid);
    tree.inverseDynamics(null, bias);
    for (let k = 0; k < ND; k++) rhs[k] = H * (tau[k] - bias[k]);
    tree.solve(rhs, du, act, nact);
    if (wantEnergy) {
      for (let k = 0; k < ND; k++) umid[k] = u[k] + 0.5 * du[k];
      tree.velocities(umid);
      tree.energy();
      tree.momentum(momentum);
      telemetry.energy.kinetic = tree.out[0];
      telemetry.energy.potential = tree.out[1];
    }
    let check = 0;
    for (let k = 0; k < ND; k++) {
      u[k] += du[k];
      check += u[k];
    }
    if (!(check - check === 0)) return false;
    clampVelocities();
    tree.integrate();
    clock[0] += H;
    return true;
  }

  // ----------------------------------------------------------------- output
  const rot0 = BODIES.map((b) => (b.parent ? b.rot0 : [0, 0, 0, 1]));
  function refresh() {
    tree.kinematics();
    tree.velocities(u);
    for (let k = 0; k < 3; k++) {
      base.p[k] = pos[k];
      base.v[k] = u[k];
      base.w[k] = u[3 + k];
    }
    for (let k = 0; k < 4; k++) base.q[k] = quat[k];
    for (let i = 0; i < NB; i++) {
      const name = BODY_NAMES[i];
      const o = poses[name];
      o.p[0] = P[i * 3]; o.p[1] = P[i * 3 + 1]; o.p[2] = P[i * 3 + 2];
      if (i === 0) {
        o.q[0] = quat[0]; o.q[1] = quat[1]; o.q[2] = quat[2]; o.q[3] = quat[3];
        continue;
      }
      // parent * rot0 * joint rotation, as in kinematics.localPose
      const a = poses[BODY_NAMES[tree.parent[i]]].q;
      const b = rot0[i];
      let lx = b[0], ly = b[1], lz = b[2], lw = b[3];
      if (tree.jtype[i] === 1) {
        const ax = tree.axisL[i * 3], ay = tree.axisL[i * 3 + 1], az = tree.axisL[i * 3 + 2];
        const s = Math.sin(q[i] / 2), cw = Math.cos(q[i] / 2);
        const jx = ax * s, jy = ay * s, jz = az * s;
        const tx = lw * jx + lx * cw + ly * jz - lz * jy;
        const ty = lw * jy - lx * jz + ly * cw + lz * jx;
        const tz = lw * jz + lx * jy - ly * jx + lz * cw;
        const tw = lw * cw - lx * jx - ly * jy - lz * jz;
        lx = tx; ly = ty; lz = tz; lw = tw;
      }
      o.q[0] = a[3] * lx + a[0] * lw + a[1] * lz - a[2] * ly;
      o.q[1] = a[3] * ly - a[0] * lz + a[1] * lw + a[2] * lx;
      o.q[2] = a[3] * lz + a[0] * ly - a[1] * lx + a[2] * lw;
      o.q[3] = a[3] * lw - a[0] * lx - a[1] * ly - a[2] * lz;
    }
    // written out by name: a store through a computed key would box each number
    qOut.swingarm = q[SWINGARM]; qdOut.swingarm = u[dSW];
    qOut.rearWheel = q[REARWHEEL]; qdOut.rearWheel = u[dRW];
    qOut.steer = q[STEER]; qdOut.steer = u[dST];
    qOut.forkLower = q[FORKLOWER]; qdOut.forkLower = u[dFK];
    qOut.frontWheel = q[FRONTWHEEL]; qdOut.frontWheel = u[dFW];
    qOut.crank = q[CRANK]; qdOut.crank = u[dCR];
    qOut.pedalR = q[PEDALR]; qdOut.pedalR = u[dPR];
    qOut.pedalL = q[PEDALL]; qdOut.pedalL = u[dPL];
    qOut.saddle = q[SADDLE]; qdOut.saddle = u[dSD];
    const t = telemetry;
    t.forkTravel = q[FORKLOWER];
    shockGeometry();
    t.shockLength = tmp2[0];
    t.shockStroke = SHOCK.eyeToEye - tmp2[0];
    t.rearWheelTravel = -PT.swingarm.rearAxle[0] * Math.sin(q[SWINGARM]) + PT.swingarm.rearAxle[1] * Math.cos(q[SWINGARM]) - axleYTop;
    const hx = R[0], hz = R[6];
    const hl = Math.sqrt(hx * hx + hz * hz);
    t.speed = hl > 1e-9 ? (u[0] * hx + u[2] * hz) / hl : 0;
    t.wheelSpeed.front = u[dFW];
    t.wheelSpeed.rear = u[dRW];
    t.cadence = (u[dCR] * 60) / (2 * Math.PI);
  }

  function clearElementState() {
    frictionZ.fill(0);
    tyreS.fill(0);
    rollZ.fill(0);
    sphS.fill(0);
    sphOn.fill(0);
    syncFreewheel(0.3 * pawlPitch);
    const t = telemetry;
    t.forkForce = 0; t.shockForce = 0;
    t.wheelLoad.front = 0; t.wheelLoad.rear = 0;
    t.tyre.front.active = false; t.tyre.rear.active = false;
    t.contactCount = 0;
    t.brakeTorque.front = 0; t.brakeTorque.rear = 0;
    t.chainTension = 0;
    t.freewheel.engaged = false;
  }

  // Place the pawls `gap` behind engagement for the current joint angles.
  function syncFreewheel(gap) {
    fwState[0] = DRIVE.ratio * (q[CRANK] - q[SWINGARM]) - q[REARWHEEL] + gap;
  }

  // ------------------------------------------------------------- placement
  function jointObject() {
    const o = {};
    for (let i = 1; i < NB; i++) o[BODY_NAMES[i]] = q[i];
    return o;
  }

  function pitchBase(angle) {
    const s = Math.sin(angle / 2), c = Math.cos(angle / 2);
    const x = quat[0], y = quat[1], z = quat[2], w = quat[3];
    quat[0] = c * x - s * y;
    quat[1] = c * y + s * x;
    quat[2] = c * z + s * w;
    quat[3] = c * w - s * z;
  }

  // Vertical clearance under a tyre, measured along its lower arc.
  function tyreClearance(body, dims) {
    const b3 = body * 3, b9 = body * 9;
    const rt = dims.tyreSection / 2, rc = dims.tyreRadius - rt;
    let best = Infinity;
    for (let k = -30; k <= 30; k++) {
      const a = (k * Math.PI) / 90;
      const lx = rc * Math.sin(a), ly = -rc * Math.cos(a);
      // the arc is laid out in world axes; the wheel is upright during placement
      const gap = P[b3 + 1] + ly - rt - terrain.height(P[b3] + lx);
      if (gap < best) best = gap;
    }
    return R[b9 + 8] > 0.5 ? best : P[b3 + 1] - dims.tyreRadius - terrain.height(P[b3]);
  }

  // Upright, in the plane z = 0, both tyres just touching the ground at world x.
  function placeOnGround(x) {
    const rb = restBase(jointObject());
    pos[0] = x; pos[1] = rb.p[1] + terrain.ceiling(x - 1.3, x + 1.3); pos[2] = 0;
    quat[0] = rb.q[0]; quat[1] = rb.q[1]; quat[2] = rb.q[2]; quat[3] = rb.q[3];
    for (let it = 0; it < 30; it++) {
      tree.kinematics();
      const gr = tyreClearance(REARWHEEL, WHEEL.rear);
      const gf = tyreClearance(FRONTWHEEL, WHEEL.front);
      if (Math.abs(gr) < 1e-9 && Math.abs(gf) < 1e-9) break;
      const xr = P[REARWHEEL * 3], xf = P[FRONTWHEEL * 3];
      const dp = -(gf - gr) / (xf - xr);
      pos[1] += -gr - dp * (xr - pos[0]);
      pitchBase(dp);
    }
    u.fill(0);
  }

  function standPose(x) {
    const rb = restBase(designQ());
    pos[0] = x; pos[1] = rb.p[1] + prm.standLift + Math.max(0, terrain.ceiling(x - 1.3, x + 1.3)); pos[2] = 0;
    quat[0] = rb.q[0]; quat[1] = rb.q[1]; quat[2] = rb.q[2]; quat[3] = rb.q[3];
    for (let k = 0; k < 6; k++) u[k] = 0;
  }

  // Raise the bike until neither tyre nor any contact sphere is below the ground.
  function liftClear() {
    for (let it = 0; it < 4; it++) {
      tree.kinematics();
      let deep = 0;
      for (const [body, dims] of [[FRONTWHEEL, WHEEL.front], [REARWHEEL, WHEEL.rear]]) {
        const b3 = body * 3, b9 = body * 9;
        const rt = dims.tyreSection / 2;
        pin[0] = P[b3]; pin[1] = P[b3 + 1]; pin[2] = P[b3 + 2];
        pin[3] = R[b9 + 2]; pin[4] = R[b9 + 5]; pin[5] = R[b9 + 8];
        pin[6] = dims.tyreRadius - rt; pin[7] = rt;
        const n = tyreProbe.probe();
        for (let k = 0; k < n; k++) deep = Math.max(deep, patches[k * PATCH]);
        deep = Math.max(deep, terrain.height(P[b3]) + rt - P[b3 + 1]);
      }
      for (let i = 0; i < NS; i++) {
        const b3 = sphBody[i] * 3, b9 = sphBody[i] * 9, i3 = i * 3;
        const x = P[b3] + R[b9] * sphP[i3] + R[b9 + 1] * sphP[i3 + 1] + R[b9 + 2] * sphP[i3 + 2];
        const y = P[b3 + 1] + R[b9 + 3] * sphP[i3] + R[b9 + 4] * sphP[i3 + 1] + R[b9 + 5] * sphP[i3 + 2];
        deep = Math.max(deep, terrain.height(x) + sphR[i] - y);
      }
      if (deep < 1e-6) break;
      pos[1] += deep;
    }
  }

  function setMode(next) {
    if (!MODES.includes(next)) throw new Error(`unknown mode "${next}"`);
    if (next === mode) return;
    const from = mode;
    mode = next;
    if (next === 'stand') {
      standPose(pos[0]);
    } else if (from === 'stand') {
      placeOnGround(pos[0]);
      clearElementState();
    } else if (next === 'upright') {
      // keep the rotation about world Z (the twist of the orientation) and drop the rest
      const n = Math.hypot(quat[2], quat[3]);
      quat[0] = 0; quat[1] = 0;
      quat[2] = n > 1e-6 ? quat[2] / n : 0;
      quat[3] = n > 1e-6 ? quat[3] / n : 1;
      pos[2] = 0;
      u[2] = 0; u[3] = 0; u[4] = 0;
      liftClear();
      tyreS.fill(0);
      rollZ.fill(0);
      sphS.fill(0);
    }
    refresh();
  }

  function reset({ mode: m = mode, x = 0 } = {}) {
    if (!MODES.includes(m)) throw new Error(`unknown mode "${m}"`);
    if (!(x - x === 0)) x = 0;
    mode = m;
    const dq = designQ();
    for (let i = 1; i < NB; i++) q[i] = dq[BODY_NAMES[i]];
    u.fill(0);
    clock[1] = 0;
    userForces.length = 0;
    readControls(sim.controls);
    applyRiderMass();
    if (m === 'stand') standPose(x);
    else placeOnGround(x);
    clearElementState();
    dropperWasLocked = true;
    refresh();
    // the energy of the new pose, so a paused display does not keep the old one
    tree.par[0] = ctl[C_G];
    tree.energy();
    telemetry.energy.kinetic = tree.out[0];
    telemetry.energy.potential = tree.out[1];
  }

  // ------------------------------------------------------------------- step
  function saveSnapshot() {
    snapshot.set(pos, 0);
    snapshot.set(quat, 3);
    snapshot.set(q, 7);
  }

  function restoreSnapshot() {
    for (let k = 0; k < 3; k++) pos[k] = snapshot[k];
    for (let k = 0; k < 4; k++) quat[k] = snapshot[3 + k];
    for (let k = 0; k < NB; k++) q[k] = snapshot[7 + k];
    u.fill(0);
    clearElementState();
    faults++;
  }

  function step(dt) {
    const c = sim.controls;
    const d = dt > 0 ? (dt < 0.05 ? dt : 0.05) : 0;
    let carry = clock[1] + d * clampRange(c.timeScale, 0, 4, 1);
    let n = Math.floor(carry / H + 1e-9);
    if (n > MAX_SUBSTEPS) {
      n = MAX_SUBSTEPS;
      carry = 0;
    } else {
      carry -= n * H;
      if (carry < 0) carry = 0;
    }
    clock[1] = carry;
    saveSnapshot();
    for (let i = 0; i < n; i++) {
      if (!substep(i === n - 1)) {
        restoreSnapshot();
        break;
      }
    }
    refresh();
    return n;
  }

  // ------------------------------------------------------------- public API
  function bodyIndex(name) {
    const i = BODY_INDEX[name];
    if (i === undefined) throw new Error(`unknown body "${name}"`);
    return i;
  }

  function pointWorld(body, local, out = [0, 0, 0]) {
    const i = bodyIndex(body), i3 = i * 3, i9 = i * 9;
    const x = local[0], y = local[1], z = local[2];
    out[0] = P[i3] + R[i9] * x + R[i9 + 1] * y + R[i9 + 2] * z;
    out[1] = P[i3 + 1] + R[i9 + 3] * x + R[i9 + 4] * y + R[i9 + 5] * z;
    out[2] = P[i3 + 2] + R[i9 + 6] * x + R[i9 + 7] * y + R[i9 + 8] * z;
    return out;
  }

  function pointVelocity(body, local, out = [0, 0, 0]) {
    const i = bodyIndex(body), i3 = i * 3, i9 = i * 9;
    const x = local[0], y = local[1], z = local[2];
    const rx = R[i9] * x + R[i9 + 1] * y + R[i9 + 2] * z;
    const ry = R[i9 + 3] * x + R[i9 + 4] * y + R[i9 + 5] * z;
    const rz = R[i9 + 6] * x + R[i9 + 7] * y + R[i9 + 8] * z;
    out[0] = V[i3] + W[i3 + 1] * rz - W[i3 + 2] * ry;
    out[1] = V[i3 + 1] + W[i3 + 2] * rx - W[i3] * rz;
    out[2] = V[i3 + 2] + W[i3] * ry - W[i3 + 1] * rx;
    return out;
  }

  function worldToLocal(body, world, out = [0, 0, 0]) {
    const i = bodyIndex(body), i3 = i * 3, i9 = i * 9;
    const x = world[0] - P[i3], y = world[1] - P[i3 + 1], z = world[2] - P[i3 + 2];
    out[0] = R[i9] * x + R[i9 + 3] * y + R[i9 + 6] * z;
    out[1] = R[i9 + 1] * x + R[i9 + 4] * y + R[i9 + 7] * z;
    out[2] = R[i9 + 2] * x + R[i9 + 5] * y + R[i9 + 8] * z;
    return out;
  }

  function setJoint(name, value, rate = 0) {
    const i = bodyIndex(name);
    if (i === 0) throw new Error('the frame has no joint; use reset() or setMode()');
    if (!(value - value === 0) || !(rate - rate === 0)) return;
    // a teleport past a stop would load its spring and fling the bike
    q[i] = value < jointMin[i] ? jointMin[i] : value > jointMax[i] ? jointMax[i] : value;
    u[5 + i] = rate;
    // a teleport must not wind up the ratchet or the friction bristles
    const phi = DRIVE.ratio * (q[CRANK] - q[SWINGARM]) - q[REARWHEEL];
    if (phi > fwState[0]) fwState[0] = phi;
    else fwState[0] -= Math.floor((fwState[0] - phi) / pawlPitch) * pawlPitch;
    frictionZ.fill(0);
    refresh();
  }

  // What reacts a user force: 'world' (the default) is a hand from outside the
  // bike; 'frame' is a rider on the bike, who pushes back on the frame.
  function reaction(relativeTo) {
    if (relativeTo === undefined || relativeTo === null || relativeTo === 'world') return 'world';
    if (relativeTo === 'frame') return 'frame';
    throw new Error(`unknown relativeTo "${relativeTo}"`);
  }

  // damping (N s/m, default none) resists the velocity of the point against whatever reacts the force
  function addForce({ body, point = [0, 0, 0], force = [0, 0, 0], relativeTo, damping = 0 }) {
    const h = {
      kind: 'force', body, index: bodyIndex(body), point: [point[0], point[1], point[2]], force: [force[0], force[1], force[2]],
      relativeTo: reaction(relativeTo), damping,
    };
    userForces.push(h);
    return h;
  }

  // steadyDamping (N s/m, default none) is a second damper on the same body at steadyPoint, against whatever reacts the spring
  function addSpring({ body, point = [0, 0, 0], target, stiffness = 2000, damping, maxForce = Infinity, relativeTo, steadyPoint, steadyDamping = 0 }) {
    const index = bodyIndex(body);
    const p = [point[0], point[1], point[2]];
    const h = {
      kind: 'spring', body, index, point: p,
      target: target ? [target[0], target[1], target[2]] : pointWorld(body, p),
      stiffness,
      damping: damping === undefined ? 2 * Math.sqrt(Math.max(0, stiffness)) : damping,
      maxForce,
      force: [0, 0, 0],
      magnitude: 0,
      relativeTo: reaction(relativeTo),
      steadyPoint: steadyPoint ? [steadyPoint[0], steadyPoint[1], steadyPoint[2]] : null,
      steadyDamping,
    };
    userForces.push(h);
    return h;
  }

  function removeForce(handle) {
    const i = userForces.indexOf(handle);
    if (i >= 0) userForces.splice(i, 1);
  }

  function clearForces() {
    userForces.length = 0;
  }

  function applyImpulse(body, point, impulse, options) {
    const i = bodyIndex(body);
    const reacted = reaction(options ? options.relativeTo : undefined) === 'frame';
    if (!(impulse[0] - impulse[0] === 0 && impulse[1] - impulse[1] === 0 && impulse[2] - impulse[2] === 0)) return;
    if (!(point[0] - point[0] === 0 && point[1] - point[1] === 0 && point[2] - point[2] === 0)) return;
    readControls(sim.controls);
    applyRiderMass();
    buildActive(!(sim.controls.dropperLever > 0.5));
    tree.kinematics();
    tree.massMatrix(A);
    pointWorld(body, point, TX);
    tau.fill(0);
    TF[0] = impulse[0]; TF[1] = impulse[1]; TF[2] = impulse[2];
    if (reacted) {
      relJac(i);
      relApply(tau);
    } else {
      tree.pointJac(i);
      tree.applyJ(tau);
    }
    if (!tree.factor(A, act, nact)) return;
    tree.solve(tau, du, act, nact);
    for (let k = 0; k < ND; k++) u[k] += du[k];
    clampVelocities();
    refresh();
  }

  // Advance by a fixed number of seconds regardless of timeScale (for settling after a reset).
  function settle(seconds = 2) {
    const n = Math.round(seconds / H);
    saveSnapshot();
    for (let i = 0; i < n; i++) {
      if (!substep(i === n - 1)) {
        restoreSnapshot();
        break;
      }
    }
    refresh();
  }

  const sim = {
    step, reset, setMode, settle,
    get time() { return clock[0]; },
    get mode() { return mode; },
    get faults() { return faults; },
    fixedDt: H,
    q: qOut, qd: qdOut, base, poses,
    pointWorld, pointVelocity, worldToLocal, setJoint,
    addForce, addSpring, removeForce, clearForces, applyImpulse,
    controls, telemetry, terrain,
    // for tests and tuning; not part of the app contract
    debug: {
      tree, params: prm, spheres, momentum,
      set forceElements(on) { elementsOn = !!on; },
      get forceElements() { return elementsOn; },
      setBase(p, qn, v = [0, 0, 0], w = [0, 0, 0]) {
        for (let k = 0; k < 3; k++) {
          pos[k] = p[k];
          u[k] = v[k];
          u[3 + k] = w[k];
        }
        const n = Math.hypot(qn[0], qn[1], qn[2], qn[3]);
        for (let k = 0; k < 4; k++) quat[k] = qn[k] / n;
        clearElementState();
        refresh();
      },
    },
  };

  reset({ mode: MODES.includes(opts.mode) ? opts.mode : 'upright', x: 0 });
  return sim;
}

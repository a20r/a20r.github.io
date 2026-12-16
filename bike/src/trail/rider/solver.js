// Owner: rider:figure. The rider's inverse kinematics: from the motion's Targets (sim space) to the local turn of every bone, without allocating.

import { LIMITS } from './skeleton.js';

const BLADE_CURL = 0.32; // rad the index finger bends between a free lever and one pulled to the grip
const FOREARM_TWIST = 0.5; // share of the hand's roll the forearm takes, so the wrist does not wring
const NECK_SHARE = 0.7; // share of the head's turn the neck takes: the neck stands up from the shoulders, the head not out on a long neck
const ROUNDS = 3; // passes to put a hand or foot back on its target after the wrist or ankle reached a limit
const EPS = 1e-9;

// Helpers take arrays and whole-number offsets only and leave results in arrays: a double passed to or returned from a call that is
// not inlined is boxed, and the solve must not allocate.

// limits for clampSwingTwist: [twist min, max, first swing axis min, max, second swing axis min, max]
const limitsOf = (t, s1, s2) => Float64Array.of(t[0], t[1], s1[0], s1[1], s2[0], s2[1]);
// the spine bends forward about -Z; the head pitches down about -Z; a foot points its toes down about -Z
const SPINE = limitsOf([-LIMITS.spineTwist, LIMITS.spineTwist], [-LIMITS.spineFlex[1], -LIMITS.spineFlex[0]], [-LIMITS.spineSide, LIMITS.spineSide]);
const NECK = limitsOf([-LIMITS.neckYaw, LIMITS.neckYaw], [-LIMITS.neckPitch[1], -LIMITS.neckPitch[0]], [-LIMITS.neckRoll, LIMITS.neckRoll]);
const HAND = limitsOf([-1.3, 1.3], [-LIMITS.wristDeviation[1], -LIMITS.wristDeviation[0]], [-LIMITS.wristFlex[1], -LIMITS.wristFlex[0]]);
// rad the ankle bends toes up under the rider's weight (targets.ankleUp), past its own reach: a heel dropped 5 to 10 degrees behind
// a shin leaning 40 needs 45 to 50
export const ANKLE_LOADED = 0.85;
const ANKLE_FREE = -LIMITS.ankleFlex[0];
const FOOT = limitsOf([-LIMITS.ankleRoll, LIMITS.ankleRoll], [-LIMITS.ankleFlex[1], ANKLE_FREE], [-LIMITS.ankleRoll, LIMITS.ankleRoll]);
const SHARE = Float64Array.of(1, 0.5, NECK_SHARE);
const ALL = 0;
const HALF = 1;
const NECK_PART = 2;

const Q = new Float64Array(4); // the quaternion a helper leaves
const B = new Float64Array(9); // a basis by columns, X Y Z, for fromBasis
const W = new Float64Array(12); // vectors handed to helpers

// o[oi] = a[ai] * b[bi]; o may be a or b
function mul(a, ai, b, bi, o, oi) {
  const ax = a[ai];
  const ay = a[ai + 1];
  const az = a[ai + 2];
  const aw = a[ai + 3];
  const bx = b[bi];
  const by = b[bi + 1];
  const bz = b[bi + 2];
  const bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = conj(a[ai]) * b[bi]
function mulConj(a, ai, b, bi, o, oi) {
  const ax = -a[ai];
  const ay = -a[ai + 1];
  const az = -a[ai + 2];
  const aw = a[ai + 3];
  const bx = b[bi];
  const by = b[bi + 1];
  const bz = b[bi + 2];
  const bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = q[qi] applied to v[vi] (conj: the inverse turn)
function rotate(q, qi, conj, v, vi, o, oi) {
  const s = conj ? -1 : 1;
  const x = q[qi] * s;
  const y = q[qi + 1] * s;
  const z = q[qi + 2] * s;
  const w = q[qi + 3];
  const vx = v[vi];
  const vy = v[vi + 1];
  const vz = v[vi + 2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  o[oi] = vx + w * tx + (y * tz - z * ty);
  o[oi + 1] = vy + w * ty + (z * tx - x * tz);
  o[oi + 2] = vz + w * tz + (x * ty - y * tx);
}

// Q = the turn by the rotation vector v[vi] (axis times angle)
function fromVec(v, vi) {
  const x = v[vi];
  const y = v[vi + 1];
  const z = v[vi + 2];
  const a = Math.sqrt(x * x + y * y + z * z);
  const s = a < EPS ? 0.5 : Math.sin(a * 0.5) / a;
  Q[0] = x * s;
  Q[1] = y * s;
  Q[2] = z * s;
  Q[3] = a < EPS ? 1 : Math.cos(a * 0.5);
}

// Q = the turn whose columns are the unit vectors in B
function fromBasis() {
  const xx = B[0];
  const xy = B[1];
  const xz = B[2];
  const yx = B[3];
  const yy = B[4];
  const yz = B[5];
  const zx = B[6];
  const zy = B[7];
  const zz = B[8];
  const tr = xx + yy + zz;
  let x;
  let y;
  let z;
  let w;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s;
    x = (yz - zy) * s;
    y = (zx - xz) * s;
    z = (xy - yx) * s;
  } else if (xx > yy && xx > zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz);
    w = (yz - zy) / s;
    x = 0.25 * s;
    y = (yx + xy) / s;
    z = (zx + xz) / s;
  } else if (yy > zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz);
    w = (zx - xz) / s;
    x = (yx + xy) / s;
    y = 0.25 * s;
    z = (zy + yz) / s;
  } else {
    const s = 2 * Math.sqrt(1 + zz - xx - yy);
    w = (xy - yx) / s;
    x = (zx + xz) / s;
    y = (zy + yz) / s;
    z = 0.25 * s;
  }
  const n = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  Q[0] = x * n;
  Q[1] = y * n;
  Q[2] = z * n;
  Q[3] = w * n;
}

// B = the basis with X along (W[0..2]) and Z the unit hinge W[3..5] (lowerX), or -Y along W[0..2] and Z the hinge; W[0..2] is unit
function basisAlong(lowerX) {
  const ax = W[0];
  const ay = W[1];
  const az = W[2];
  const hx = W[3];
  const hy = W[4];
  const hz = W[5];
  if (lowerX) {
    B[0] = ax;
    B[1] = ay;
    B[2] = az;
    B[3] = hy * az - hz * ay;
    B[4] = hz * ax - hx * az;
    B[5] = hx * ay - hy * ax;
  } else {
    // Y is the reverse of the bone's direction
    B[3] = -ax;
    B[4] = -ay;
    B[5] = -az;
    B[0] = -ay * hz + az * hy;
    B[1] = -az * hx + ax * hz;
    B[2] = -ax * hy + ay * hx;
  }
  B[6] = hx;
  B[7] = hy;
  B[8] = hz;
}

// Splits Q into a twist about axis k (0 X, 1 Y, 2 Z) and a swing about the other two, scales both by SHARE[share], keeps them inside
// `lim` and puts the result back in Q. Returns 1 when a limit held it.
function clampSwingTwist(k, lim, share) {
  const f0 = SHARE[share];
  let x = Q[0];
  let y = Q[1];
  let z = Q[2];
  let w = Q[3];
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const t = k === 0 ? x : k === 1 ? y : z;
  const tl = Math.sqrt(t * t + w * w);
  let tw = 0;
  let sx = x;
  let sy = y;
  let sz = z;
  let sw = w;
  if (tl > EPS) {
    const ct = w / tl;
    const st = -t / tl;
    tw = -2 * Math.atan2(st, ct);
    // swing = q * conj(twist)
    const bx = k === 0 ? st : 0;
    const by = k === 1 ? st : 0;
    const bz = k === 2 ? st : 0;
    sx = w * bx + x * ct + y * bz - z * by;
    sy = w * by - x * bz + y * ct + z * bx;
    sz = w * bz + x * by - y * bx + z * ct;
    sw = w * ct - x * bx - y * by - z * bz;
  }
  if (sw < 0) {
    sx = -sx;
    sy = -sy;
    sz = -sz;
    sw = -sw;
  }
  const sv = Math.sqrt(sx * sx + sy * sy + sz * sz);
  const ang = 2 * Math.atan2(sv, sw);
  const f = sv > EPS ? (ang / sv) * f0 : 2 * f0;
  let vx = sx * f;
  let vy = sy * f;
  let vz = sz * f;
  tw *= f0;
  let held = 0;
  const twc = Math.min(Math.max(tw, lim[0]), lim[1]);
  if (twc !== tw) held = 1;
  // the two swing components in the order (k + 1) % 3, (k + 2) % 3
  const a1 = k === 0 ? vy : k === 1 ? vz : vx;
  const a2 = k === 0 ? vz : k === 1 ? vx : vy;
  const c1 = Math.min(Math.max(a1, lim[2]), lim[3]);
  const c2 = Math.min(Math.max(a2, lim[4]), lim[5]);
  if (c1 !== a1 || c2 !== a2) held = 1;
  if (k === 0) {
    vx = 0;
    vy = c1;
    vz = c2;
  } else if (k === 1) {
    vy = 0;
    vz = c1;
    vx = c2;
  } else {
    vz = 0;
    vx = c1;
    vy = c2;
  }
  // swing from its rotation vector, then times the twist
  const a = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const s = a < EPS ? 0.5 : Math.sin(a * 0.5) / a;
  const qx = vx * s;
  const qy = vy * s;
  const qz = vz * s;
  const qw = a < EPS ? 1 : Math.cos(a * 0.5);
  const hs = Math.sin(twc * 0.5);
  const hc = Math.cos(twc * 0.5);
  const bx = k === 0 ? hs : 0;
  const by = k === 1 ? hs : 0;
  const bz = k === 2 ? hs : 0;
  Q[0] = qw * bx + qx * hc + qy * bz - qz * by;
  Q[1] = qw * by - qx * bz + qy * hc + qz * bx;
  Q[2] = qw * bz + qx * by - qy * bx + qz * hc;
  Q[3] = qw * hc - qx * bx - qy * by - qz * bz;
  return held;
}

// A Targets object as the solver reads it, made once; the motion may make its own of the same shape.
export function createTargets() {
  const pq = () => ({ p: new Float64Array(3), q: Float64Array.of(0, 0, 0, 1) });
  return {
    pelvis: pq(),
    chest: { q: Float64Array.of(0, 0, 0, 1) },
    look: Float64Array.of(10, 1.6, 0),
    hands: [pq(), pq()],
    brake: new Float64Array(2),
    thumb: 0,
    feet: [pq(), pq()],
    knees: [Float64Array.of(1, 0, -0.15), Float64Array.of(1, 0, 0.15)],
    elbows: [Float64Array.of(-0.3, -0.5, -1), Float64Array.of(-0.3, -0.5, 1)],
    root: null,
    headUp: null, // optional: the up the head keeps level with, sim space; null keeps sim +Y
    ankleUp: null, // optional [2]: rad each ankle may bend toes up, up to ANKLE_LOADED; null or less keeps the skeleton's limit
  };
}

// What solve() writes. q: local quaternion per bone; p: the pelvis bone's position; residual: what is left between the grip and cleat
// points and their targets after the solve [armL, armR, legL, legR]; wp, wq: every bone's position and turn in sim space (in the
// space of `root` when rooted is 1); root: copy of targets.root.
export function createPose(skeleton) {
  const n = skeleton.count;
  const q = new Float64Array(n * 4);
  const wq = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) q[i * 4 + 3] = wq[i * 4 + 3] = 1;
  return { q, p: new Float64Array(3), residual: new Float64Array(4), wp: new Float64Array(n * 3), wq, rooted: 0, root: new Float64Array(16) };
}

export function createSolver(skeleton) {
  const n = skeleton.count;
  const I = skeleton.index;
  const d = skeleton.dims;
  const parent = new Int32Array(n);
  const off = new Float64Array(n * 3);
  for (const b of skeleton.bones) {
    parent[b.index] = b.parentIndex;
    off.set(skeleton.rest[b.name].offset, b.index * 3);
  }
  const PELVIS = I.pelvis;
  const SPINE1 = I.spine1;
  const SPINE2 = I.spine2;
  const NECKB = I.neck;
  const HEAD = I.head;
  const THUMBL = I.thumbL;
  // per limb, L then R
  const CLAV = Int32Array.of(I.clavicleL, I.clavicleR);
  const UPPER = Int32Array.of(I.upperArmL, I.upperArmR);
  const FORE = Int32Array.of(I.forearmL, I.forearmR);
  const HANDB = Int32Array.of(I.handL, I.handR);
  const INDEX = Int32Array.of(I.indexL, I.indexR);
  const THIGH = Int32Array.of(I.thighL, I.thighR);
  const SHIN = Int32Array.of(I.shinL, I.shinR);
  const FOOTB = Int32Array.of(I.footL, I.footR);
  const span = (a, b, flex) => Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(flex));
  // per chain kind (0 arm, 1 leg): [upper, lower, least reach, most reach]
  const LEN = Float64Array.of(
    d.upperArm, d.forearm, span(d.upperArm, d.forearm, LIMITS.elbow[1]), span(d.upperArm, d.forearm, LIMITS.elbow[0]),
    d.thigh, d.shin, span(d.thigh, d.shin, LIMITS.knee[1]), span(d.thigh, d.shin, LIMITS.knee[0]));
  // the grip and cleat points; the eye; the clavicle and lever constants
  const K = Float64Array.of(d.grip[0], d.grip[1], d.grip[2], d.cleat[0], d.cleat[1], d.cleat[2], d.eye[0], d.eye[1], 0);
  const GRIP = 0;
  const CLEAT = 3;
  const driven = new Uint8Array(n);
  for (const list of [CLAV, UPPER, FORE, HANDB, INDEX, THIGH, SHIN, FOOTB]) for (const i of list) driven[i] = 1;
  for (const i of [PELVIS, SPINE1, SPINE2, NECKB, HEAD, THUMBL]) driven[i] = 1;

  const T = new Float64Array(4); // the hand's or foot's goal turn during its limb pass
  const V = new Float64Array(3);
  const C = new Float64Array(12); // chain: end target 0..2, pole 3..5, fallback pole 6..8, what is left 9, a miss 10
  let wp = null;
  let wq = null;
  let lq = null;

  // bone i's position from its parent's pose
  function place(i) {
    const p = parent[i];
    rotate(wq, p * 4, false, off, i * 3, V, 0);
    wp[i * 3] = wp[p * 3] + V[0];
    wp[i * 3 + 1] = wp[p * 3 + 1] + V[1];
    wp[i * 3 + 2] = wp[p * 3 + 2] + V[2];
  }
  // bone i takes the local turn in Q; its world turn and position follow
  function setLocal(i) {
    const o = i * 4;
    lq[o] = Q[0];
    lq[o + 1] = Q[1];
    lq[o + 2] = Q[2];
    lq[o + 3] = Q[3];
    mul(wq, parent[i] * 4, lq, o, wq, o);
    place(i);
  }
  // bone i takes the world turn in Q
  function setWorld(i) {
    mulConj(wq, parent[i] * 4, Q, 0, Q, 0);
    setLocal(i);
  }
  function unitT(q) {
    const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
    T[0] = q[0] / l;
    T[1] = q[1] / l;
    T[2] = q[2] / l;
    T[3] = q[3] / l;
  }

  // Two-bone chain from root bone r (placed) through mid bone m toward C's end target with C's pole. kind 0 arm (hinge v x u, the
  // lower bone along +X at rest), 1 leg (hinge u x v, the lower bone along -Y). Leaves what is left of the reach in C[9].
  function chain(r, m, kind) {
    const a = LEN[kind * 4];
    const b = LEN[kind * 4 + 1];
    const sx = wp[r * 3];
    const sy = wp[r * 3 + 1];
    const sz = wp[r * 3 + 2];
    let ux = C[0] - sx;
    let uy = C[1] - sy;
    let uz = C[2] - sz;
    const dist = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (dist < EPS) {
      ux = 0;
      uy = -1;
      uz = 0;
    } else {
      ux /= dist;
      uy /= dist;
      uz /= dist;
    }
    const dd = Math.min(Math.max(dist, LEN[kind * 4 + 2]), LEN[kind * 4 + 3]);
    // the pole square to the chain's line; a pole along the line gives way to the fallback
    let k = C[3] * ux + C[4] * uy + C[5] * uz;
    let vx = C[3] - k * ux;
    let vy = C[4] - k * uy;
    let vz = C[5] - k * uz;
    let vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vl < 1e-4) {
      k = C[6] * ux + C[7] * uy + C[8] * uz;
      vx = C[6] - k * ux;
      vy = C[7] - k * uy;
      vz = C[8] - k * uz;
      vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
    }
    vx /= vl;
    vy /= vl;
    vz /= vl;
    const ca = Math.min(Math.max((a * a + dd * dd - b * b) / (2 * a * dd), -1), 1);
    const sa = Math.sqrt(1 - ca * ca);
    const jx = a * (ca * ux + sa * vx);
    const jy = a * (ca * uy + sa * vy);
    const jz = a * (ca * uz + sa * vz);
    const sgn = kind === 0 ? -1 : 1;
    W[3] = sgn * (uy * vz - uz * vy);
    W[4] = sgn * (uz * vx - ux * vz);
    W[5] = sgn * (ux * vy - uy * vx);
    W[0] = jx / a;
    W[1] = jy / a;
    W[2] = jz / a;
    basisAlong(false);
    fromBasis();
    setWorld(r);
    const bx = dd * ux - jx;
    const by = dd * uy - jy;
    const bz = dd * uz - jz;
    const bl = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
    W[0] = bx / bl;
    W[1] = by / bl;
    W[2] = bz / bl;
    basisAlong(kind === 0);
    fromBasis();
    setWorld(m);
    C[9] = dist - dd;
  }

  // the end target of a limb: goal point g less the hand's or foot's point (K at ki) turned by T
  function endTarget(g, ki) {
    rotate(T, 0, false, K, ki, V, 0);
    C[0] = g[0] - V[0];
    C[1] = g[1] - V[1];
    C[2] = g[2] - V[2];
  }
  // C[10] = how far the point K at ki of bone e is from g
  function miss(e, ki, g) {
    rotate(wq, e * 4, false, K, ki, V, 0);
    const ex = wp[e * 3] + V[0] - g[0];
    const ey = wp[e * 3 + 1] + V[1] - g[1];
    const ez = wp[e * 3 + 2] + V[2] - g[2];
    C[10] = Math.sqrt(ex * ex + ey * ey + ez * ez);
  }
  function takeT(e) {
    const o = e * 4;
    T[0] = wq[o];
    T[1] = wq[o + 1];
    T[2] = wq[o + 2];
    T[3] = wq[o + 3];
  }

  function arm(i, t, pose) {
    const side = i === 0 ? -1 : 1;
    const c = CLAV[i];
    const u = UPPER[i];
    const f = FORE[i];
    const h = HANDB[i];
    const g = t.hands[i].p;
    unitT(t.hands[i].q);
    // clavicle: a share of the turn that would point it at the wrist, a little more near the arm's length, so a pushed arm straightens
    place(c);
    endTarget(g, GRIP);
    rotate(wq, SPINE2 * 4, false, off, u * 3, W, 6);
    const rx = W[6];
    const ry = W[7];
    const rz = W[8];
    const rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
    let ax = C[0] - wp[c * 3];
    let ay = C[1] - wp[c * 3 + 1];
    let az = C[2] - wp[c * 3 + 2];
    const fx = ax - rx;
    const fy = ay - ry;
    const fz = az - rz;
    const reach = Math.sqrt(fx * fx + fy * fy + fz * fz) / (LEN[0] + LEN[1]);
    const al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    ax /= al;
    ay /= al;
    az /= al;
    let nx = (ry * az - rz * ay) / rl;
    let ny = (rz * ax - rx * az) / rl;
    let nz = (rx * ay - ry * ax) / rl;
    const sn = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const ang = Math.atan2(sn, (rx * ax + ry * ay + rz * az) / rl);
    const share = 0.12 + 0.15 * Math.min(Math.max((reach - 0.86) / 0.14, 0), 1);
    const kk = sn > EPS ? (ang * share) / sn : 0;
    W[0] = nx * kk;
    W[1] = ny * kk;
    W[2] = nz * kk;
    rotate(wq, SPINE2 * 4, true, W, 0, V, 0);
    const lift = Math.min(Math.max(-side * V[0], LIMITS.clavicleLift[0]), LIMITS.clavicleLift[1]);
    const fwd = Math.min(Math.max(side * V[1], LIMITS.clavicleReach[0]), LIMITS.clavicleReach[1]);
    W[0] = -side * lift;
    W[1] = side * fwd;
    W[2] = 0;
    fromVec(W, 0);
    setLocal(c);
    place(u);
    // the arm, then the hand, again while the wrist limit moves the grip off its target
    const pole = t.elbows[i];
    C[3] = pole[0];
    C[4] = pole[1];
    C[5] = pole[2];
    C[6] = -0.4;
    C[7] = -0.6;
    C[8] = side;
    let left = 0;
    for (let round = 0; round < ROUNDS; round++) {
      endTarget(g, GRIP);
      chain(u, f, 0);
      // the hand's turn from the forearm; the forearm rolls by part of it
      mulConj(wq, f * 4, T, 0, W, 0);
      const rw = W[3] < 0 ? -W[3] : W[3];
      const rxq = W[3] < 0 ? -W[0] : W[0];
      const roll = Math.atan2(rxq, rw) * FOREARM_TWIST;
      W[4] = Math.sin(roll);
      W[5] = 0;
      W[6] = 0;
      W[7] = Math.cos(roll);
      mul(lq, f * 4, W, 4, Q, 0);
      setLocal(f);
      place(h);
      mulConj(wq, f * 4, T, 0, Q, 0);
      const held = clampSwingTwist(0, HAND, ALL);
      setLocal(h);
      miss(h, GRIP, g);
      left = C[10];
      if (held === 0) break;
      takeT(h);
    }
    pose.residual[i] = left;
    // the index finger follows the lever blade
    W[0] = 0;
    W[1] = 0;
    W[2] = -BLADE_CURL * Math.min(Math.max(t.brake[i], 0), 1);
    fromVec(W, 0);
    setLocal(INDEX[i]);
  }

  function leg(i, t, pose) {
    const side = i === 0 ? -1 : 1;
    const r = THIGH[i];
    const m = SHIN[i];
    const f = FOOTB[i];
    const g = t.feet[i].p;
    unitT(t.feet[i].q);
    place(r);
    // the toes-up limit this frame: the skeleton's own, or more for a foot the motion has loaded on its pedal
    const up = t.ankleUp ? t.ankleUp[i] : 0;
    FOOT[3] = up > ANKLE_FREE ? (up < ANKLE_LOADED ? up : ANKLE_LOADED) : ANKLE_FREE;
    const pole = t.knees[i];
    C[3] = pole[0];
    C[4] = pole[1];
    C[5] = pole[2];
    C[6] = 1;
    C[7] = 0;
    C[8] = 0.15 * side;
    let left = 0;
    for (let round = 0; round < ROUNDS; round++) {
      endTarget(g, CLEAT);
      chain(r, m, 1);
      place(f);
      mulConj(wq, m * 4, T, 0, Q, 0);
      const held = clampSwingTwist(1, FOOT, ALL);
      setLocal(f);
      miss(f, CLEAT, g);
      left = C[10];
      if (held === 0) break;
      takeT(f);
    }
    pose.residual[2 + i] = left;
  }

  function solve(t, pose) {
    wp = pose.wp;
    wq = pose.wq;
    lq = pose.q;
    if (t.root) {
      pose.rooted = 1;
      for (let k = 0; k < 16; k++) pose.root[k] = t.root[k];
    } else pose.rooted = 0;
    // pelvis
    const pp = t.pelvis.p;
    unitT(t.pelvis.q);
    for (let k = 0; k < 3; k++) pose.p[k] = wp[PELVIS * 3 + k] = pp[k];
    for (let k = 0; k < 4; k++) lq[PELVIS * 4 + k] = wq[PELVIS * 4 + k] = T[k];
    // spine: the chest's turn from the pelvis, half to each spine bone
    mulConj(T, 0, t.chest.q, 0, W, 8);
    Q[0] = W[8];
    Q[1] = W[9];
    Q[2] = W[10];
    Q[3] = W[11];
    clampSwingTwist(1, SPINE, HALF);
    setLocal(SPINE1);
    mulConj(lq, SPINE1 * 4, W, 8, Q, 0);
    clampSwingTwist(1, SPINE, ALL);
    setLocal(SPINE2);
    // neck and head: the eyes' line at the look point, the head's up near the given up
    place(NECKB);
    W[0] = off[HEAD * 3] + K[6];
    W[1] = off[HEAD * 3 + 1] + K[7];
    W[2] = off[HEAD * 3 + 2];
    rotate(wq, SPINE2 * 4, false, W, 0, V, 0);
    const lk = t.look;
    let fx = lk[0] - (wp[NECKB * 3] + V[0]);
    let fy = lk[1] - (wp[NECKB * 3 + 1] + V[1]);
    let fz = lk[2] - (wp[NECKB * 3 + 2] + V[2]);
    let fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (fl < 1e-3) {
      W[0] = 1;
      W[1] = 0;
      W[2] = 0;
      rotate(wq, SPINE2 * 4, false, W, 0, V, 0);
      fx = V[0];
      fy = V[1];
      fz = V[2];
      fl = 1;
    }
    fx /= fl;
    fy /= fl;
    fz /= fl;
    const up = t.headUp;
    let upx = up ? up[0] : 0;
    let upy = up ? up[1] : 1;
    let upz = up ? up[2] : 0;
    const kd = upx * fx + upy * fy + upz * fz;
    upx -= kd * fx;
    upy -= kd * fy;
    upz -= kd * fz;
    const ul = Math.sqrt(upx * upx + upy * upy + upz * upz);
    if (ul < 1e-4) {
      W[0] = 0;
      W[1] = 1;
      W[2] = 0;
      rotate(wq, SPINE2 * 4, false, W, 0, V, 0);
      upx = V[0];
      upy = V[1];
      upz = V[2];
    } else {
      upx /= ul;
      upy /= ul;
      upz /= ul;
    }
    B[0] = fx;
    B[1] = fy;
    B[2] = fz;
    B[3] = upx;
    B[4] = upy;
    B[5] = upz;
    B[6] = fy * upz - fz * upy;
    B[7] = fz * upx - fx * upz;
    B[8] = fx * upy - fy * upx;
    fromBasis();
    mulConj(wq, SPINE2 * 4, Q, 0, Q, 0);
    clampSwingTwist(1, NECK, ALL);
    W[8] = Q[0];
    W[9] = Q[1];
    W[10] = Q[2];
    W[11] = Q[3];
    clampSwingTwist(1, NECK, NECK_PART);
    setLocal(NECKB);
    mulConj(lq, NECKB * 4, W, 8, Q, 0);
    setLocal(HEAD);
    arm(0, t, pose);
    arm(1, t, pose);
    leg(0, t, pose);
    leg(1, t, pose);
    W[0] = 0;
    W[1] = LIMITS.thumbPress * Math.min(Math.max(t.thumb, 0), 1);
    W[2] = 0;
    fromVec(W, 0);
    setLocal(THUMBL);
    // the bones the solver does not drive keep their rest turn and follow their parents
    Q[0] = Q[1] = Q[2] = 0;
    for (let i = 0; i < n; i++) {
      if (driven[i] === 1) continue;
      Q[3] = 1;
      setLocal(i);
    }
    wp = wq = lq = null;
  }

  return { solve, createPose: () => createPose(skeleton), reach: { arm: LEN[3], leg: LEN[7] } };
}

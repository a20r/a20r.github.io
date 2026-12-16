// Reduced-coordinate rigid multibody dynamics for the bike tree in spec.js.
//
// Generalized velocity u (ND = 15): [0..2] world velocity of the frame origin
// (the BB), [3..5] world angular velocity of the frame, [5 + i] joint rate of
// body i (i = 1..9, BODIES order). All vectors are in world axes. Rotation
// matrices are row-major 3x3, symmetric 3x3 are packed [xx, xy, xz, yy, yz, zz].

import { BODIES, MASS } from '../spec.js';

export const NB = BODIES.length;
export const ND = NB + 5;
export const BODY_NAMES = BODIES.map((b) => b.name);
export const BODY_INDEX = Object.fromEntries(BODY_NAMES.map((n, i) => [n, i]));

const REV = 1;
const PRI = 2;

function quatToMat(q, out, o) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  out[o] = 1 - 2 * (y * y + z * z);
  out[o + 1] = 2 * (x * y - z * w);
  out[o + 2] = 2 * (x * z + y * w);
  out[o + 3] = 2 * (x * y + z * w);
  out[o + 4] = 1 - 2 * (x * x + z * z);
  out[o + 5] = 2 * (y * z - x * w);
  out[o + 6] = 2 * (x * z - y * w);
  out[o + 7] = 2 * (y * z + x * w);
  out[o + 8] = 1 - 2 * (x * x + y * y);
}

export function createTree() {
  const parent = new Int32Array(NB).fill(-1);
  const jtype = new Uint8Array(NB);
  const axisL = new Float64Array(NB * 3); // joint axis in the child frame
  const axisP = new Float64Array(NB * 3); // joint axis in the parent frame
  const originL = new Float64Array(NB * 3);
  const R0 = new Float64Array(NB * 9);
  const mass = new Float64Array(NB);
  const comL = new Float64Array(NB * 3);
  const inL = new Float64Array(NB * 6);
  const chainLen = new Int32Array(NB);
  const chain = new Int32Array(NB * NB); // chain[b * NB + k]: body b, then its ancestors, base excluded

  for (let i = 0; i < NB; i++) {
    const b = BODIES[i];
    const mp = MASS[b.name];
    mass[i] = mp.m;
    comL.set(mp.com, i * 3);
    inL[i * 6] = mp.I[0];
    inL[i * 6 + 3] = mp.I[1];
    inL[i * 6 + 5] = mp.I[2];
    if (!b.parent) continue;
    parent[i] = BODY_INDEX[b.parent];
    jtype[i] = b.joint.type === 'revolute' ? REV : PRI;
    axisL.set(b.joint.axis, i * 3);
    originL.set(b.origin, i * 3);
    quatToMat(b.rot0, R0, i * 9);
    for (let r = 0; r < 3; r++) {
      axisP[i * 3 + r] = R0[i * 9 + r * 3] * axisL[i * 3] + R0[i * 9 + r * 3 + 1] * axisL[i * 3 + 1] + R0[i * 9 + r * 3 + 2] * axisL[i * 3 + 2];
    }
  }
  for (let i = 1; i < NB; i++) {
    let n = 0;
    for (let k = i; k > 0; k = parent[k]) chain[i * NB + n++] = k;
    chainLen[i] = n;
  }

  // ---- state
  const pos = new Float64Array(3);
  const quat = new Float64Array([0, 0, 0, 1]);
  const q = new Float64Array(NB); // q[i] is the joint value of body i; q[0] is unused
  const u = new Float64Array(ND);

  // ---- kinematic quantities, world axes
  const R = new Float64Array(NB * 9);
  const P = new Float64Array(NB * 3); // body origins
  const C = new Float64Array(NB * 3); // centres of mass
  const AX = new Float64Array(NB * 3); // joint axes
  const IW = new Float64Array(NB * 6); // inertia about the centre of mass
  const W = new Float64Array(NB * 3); // angular velocities
  const V = new Float64Array(NB * 3); // velocities of the body origins

  // ---- scratch
  const cm = new Float64Array(NB);
  const ch = new Float64Array(NB * 3);
  const cI = new Float64Array(NB * 6);
  const SW = new Float64Array(NB * 3);
  const SV = new Float64Array(NB * 3);
  const AL = new Float64Array(NB * 3);
  const AP = new Float64Array(NB * 3);
  const FF = new Float64Array(NB * 3);
  const NN = new Float64Array(NB * 3);
  // Doubles passed between functions go through these arrays instead of
  // arguments and return values, which V8 would box on the heap.
  const X = new Float64Array(3); // world point for pointJac
  const F = new Float64Array(8); // [0..2] force or torque; [3] wt, [4] wn, [5..7] normal for addJWJ
  const par = new Float64Array(2); // [0] gravity along -Y, [1] step for integrate
  const out = new Float64Array(2); // energy(): [0] kinetic, [1] potential
  const J = new Float64Array(ND * 3); // point Jacobian columns of the last pointJac call
  const JB = new Float64Array(ND * 3);
  const jdof = new Int32Array(ND);
  let jn = 0;
  const L = new Float64Array(ND * ND);
  const yv = new Float64Array(ND);
  let rates = u; // joint rates of the last velocities() call, read by inverseDynamics

  // Replace the mass properties of one body (used to add the rider to the frame).
  function setBodyMass(i, m, com, I6) {
    mass[i] = m;
    comL[i * 3] = com[0];
    comL[i * 3 + 1] = com[1];
    comL[i * 3 + 2] = com[2];
    for (let k = 0; k < 6; k++) inL[i * 6 + k] = I6[k];
  }

  function kinematics() {
    quatToMat(quat, R, 0);
    P[0] = pos[0];
    P[1] = pos[1];
    P[2] = pos[2];
    for (let i = 1; i < NB; i++) {
      const i3 = i * 3, i9 = i * 9, p3 = parent[i] * 3, p9 = parent[i] * 9;
      const a0 = R[p9], a1 = R[p9 + 1], a2 = R[p9 + 2], a3 = R[p9 + 3], a4 = R[p9 + 4], a5 = R[p9 + 5], a6 = R[p9 + 6], a7 = R[p9 + 7], a8 = R[p9 + 8];
      const b0 = R0[i9], b1 = R0[i9 + 1], b2 = R0[i9 + 2], b3 = R0[i9 + 3], b4 = R0[i9 + 4], b5 = R0[i9 + 5], b6 = R0[i9 + 6], b7 = R0[i9 + 7], b8 = R0[i9 + 8];
      const ax = axisL[i3], ay = axisL[i3 + 1], az = axisL[i3 + 2];
      let l0, l1, l2, l3, l4, l5, l6, l7, l8;
      let tx = originL[i3], ty = originL[i3 + 1], tz = originL[i3 + 2];
      if (jtype[i] === REV) {
        const c = Math.cos(q[i]), s = Math.sin(q[i]), t = 1 - c;
        const j0 = t * ax * ax + c, j1 = t * ax * ay - s * az, j2 = t * ax * az + s * ay;
        const j3 = t * ax * ay + s * az, j4 = t * ay * ay + c, j5 = t * ay * az - s * ax;
        const j6 = t * ax * az - s * ay, j7 = t * ay * az + s * ax, j8 = t * az * az + c;
        l0 = b0 * j0 + b1 * j3 + b2 * j6; l1 = b0 * j1 + b1 * j4 + b2 * j7; l2 = b0 * j2 + b1 * j5 + b2 * j8;
        l3 = b3 * j0 + b4 * j3 + b5 * j6; l4 = b3 * j1 + b4 * j4 + b5 * j7; l5 = b3 * j2 + b4 * j5 + b5 * j8;
        l6 = b6 * j0 + b7 * j3 + b8 * j6; l7 = b6 * j1 + b7 * j4 + b8 * j7; l8 = b6 * j2 + b7 * j5 + b8 * j8;
      } else {
        l0 = b0; l1 = b1; l2 = b2; l3 = b3; l4 = b4; l5 = b5; l6 = b6; l7 = b7; l8 = b8;
        tx += axisP[i3] * q[i];
        ty += axisP[i3 + 1] * q[i];
        tz += axisP[i3 + 2] * q[i];
      }
      const r0 = a0 * l0 + a1 * l3 + a2 * l6, r1 = a0 * l1 + a1 * l4 + a2 * l7, r2 = a0 * l2 + a1 * l5 + a2 * l8;
      const r3 = a3 * l0 + a4 * l3 + a5 * l6, r4 = a3 * l1 + a4 * l4 + a5 * l7, r5 = a3 * l2 + a4 * l5 + a5 * l8;
      const r6 = a6 * l0 + a7 * l3 + a8 * l6, r7 = a6 * l1 + a7 * l4 + a8 * l7, r8 = a6 * l2 + a7 * l5 + a8 * l8;
      R[i9] = r0; R[i9 + 1] = r1; R[i9 + 2] = r2;
      R[i9 + 3] = r3; R[i9 + 4] = r4; R[i9 + 5] = r5;
      R[i9 + 6] = r6; R[i9 + 7] = r7; R[i9 + 8] = r8;
      P[i3] = P[p3] + a0 * tx + a1 * ty + a2 * tz;
      P[i3 + 1] = P[p3 + 1] + a3 * tx + a4 * ty + a5 * tz;
      P[i3 + 2] = P[p3 + 2] + a6 * tx + a7 * ty + a8 * tz;
      AX[i3] = r0 * ax + r1 * ay + r2 * az;
      AX[i3 + 1] = r3 * ax + r4 * ay + r5 * az;
      AX[i3 + 2] = r6 * ax + r7 * ay + r8 * az;
    }
    for (let i = 0; i < NB; i++) {
      const i3 = i * 3, i9 = i * 9, i6 = i * 6;
      const r0 = R[i9], r1 = R[i9 + 1], r2 = R[i9 + 2], r3 = R[i9 + 3], r4 = R[i9 + 4], r5 = R[i9 + 5], r6 = R[i9 + 6], r7 = R[i9 + 7], r8 = R[i9 + 8];
      const cx = comL[i3], cy = comL[i3 + 1], cz = comL[i3 + 2];
      C[i3] = P[i3] + r0 * cx + r1 * cy + r2 * cz;
      C[i3 + 1] = P[i3 + 1] + r3 * cx + r4 * cy + r5 * cz;
      C[i3 + 2] = P[i3 + 2] + r6 * cx + r7 * cy + r8 * cz;
      const a = inL[i6], b = inL[i6 + 1], c = inL[i6 + 2], d = inL[i6 + 3], e = inL[i6 + 4], f = inL[i6 + 5];
      const t00 = r0 * a + r1 * b + r2 * c, t01 = r0 * b + r1 * d + r2 * e, t02 = r0 * c + r1 * e + r2 * f;
      const t10 = r3 * a + r4 * b + r5 * c, t11 = r3 * b + r4 * d + r5 * e, t12 = r3 * c + r4 * e + r5 * f;
      const t20 = r6 * a + r7 * b + r8 * c, t21 = r6 * b + r7 * d + r8 * e, t22 = r6 * c + r7 * e + r8 * f;
      IW[i6] = t00 * r0 + t01 * r1 + t02 * r2;
      IW[i6 + 1] = t00 * r3 + t01 * r4 + t02 * r5;
      IW[i6 + 2] = t00 * r6 + t01 * r7 + t02 * r8;
      IW[i6 + 3] = t10 * r3 + t11 * r4 + t12 * r5;
      IW[i6 + 4] = t10 * r6 + t11 * r7 + t12 * r8;
      IW[i6 + 5] = t20 * r6 + t21 * r7 + t22 * r8;
    }
  }

  // Body velocities for a generalized velocity vector (kinematics must be current).
  function velocities(uu) {
    rates = uu;
    V[0] = uu[0]; V[1] = uu[1]; V[2] = uu[2];
    W[0] = uu[3]; W[1] = uu[4]; W[2] = uu[5];
    for (let i = 1; i < NB; i++) {
      const i3 = i * 3, p3 = parent[i] * 3;
      const wx = W[p3], wy = W[p3 + 1], wz = W[p3 + 2];
      const rx = P[i3] - P[p3], ry = P[i3 + 1] - P[p3 + 1], rz = P[i3 + 2] - P[p3 + 2];
      const qd = uu[5 + i];
      let vx = V[p3] + wy * rz - wz * ry;
      let vy = V[p3 + 1] + wz * rx - wx * rz;
      let vz = V[p3 + 2] + wx * ry - wy * rx;
      if (jtype[i] === REV) {
        W[i3] = wx + AX[i3] * qd;
        W[i3 + 1] = wy + AX[i3 + 1] * qd;
        W[i3 + 2] = wz + AX[i3 + 2] * qd;
      } else {
        W[i3] = wx; W[i3 + 1] = wy; W[i3 + 2] = wz;
        vx += AX[i3] * qd;
        vy += AX[i3 + 1] * qd;
        vz += AX[i3 + 2] * qd;
      }
      V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
    }
  }

  // Joint-space inertia matrix by the composite-rigid-body method, with the
  // composite inertias taken about the frame origin in world axes.
  function massMatrix(M) {
    M.fill(0);
    const ox = P[0], oy = P[1], oz = P[2];
    for (let i = 0; i < NB; i++) {
      const i3 = i * 3, i6 = i * 6, m = mass[i];
      const rx = C[i3] - ox, ry = C[i3 + 1] - oy, rz = C[i3 + 2] - oz;
      cm[i] = m;
      ch[i3] = m * rx; ch[i3 + 1] = m * ry; ch[i3 + 2] = m * rz;
      cI[i6] = IW[i6] + m * (ry * ry + rz * rz);
      cI[i6 + 1] = IW[i6 + 1] - m * rx * ry;
      cI[i6 + 2] = IW[i6 + 2] - m * rx * rz;
      cI[i6 + 3] = IW[i6 + 3] + m * (rx * rx + rz * rz);
      cI[i6 + 4] = IW[i6 + 4] - m * ry * rz;
      cI[i6 + 5] = IW[i6 + 5] + m * (rx * rx + ry * ry);
    }
    for (let i = NB - 1; i > 0; i--) {
      const p = parent[i], i3 = i * 3, p3 = p * 3, i6 = i * 6, p6 = p * 6;
      cm[p] += cm[i];
      ch[p3] += ch[i3]; ch[p3 + 1] += ch[i3 + 1]; ch[p3 + 2] += ch[i3 + 2];
      for (let k = 0; k < 6; k++) cI[p6 + k] += cI[i6 + k];
    }
    const m0 = cm[0], hx = ch[0], hy = ch[1], hz = ch[2];
    M[0] = m0; M[ND + 1] = m0; M[2 * ND + 2] = m0;
    M[0 * ND + 4] = hz; M[0 * ND + 5] = -hy;
    M[1 * ND + 3] = -hz; M[1 * ND + 5] = hx;
    M[2 * ND + 3] = hy; M[2 * ND + 4] = -hx;
    M[4 * ND + 0] = hz; M[5 * ND + 0] = -hy;
    M[3 * ND + 1] = -hz; M[5 * ND + 1] = hx;
    M[3 * ND + 2] = hy; M[4 * ND + 2] = -hx;
    M[3 * ND + 3] = cI[0]; M[3 * ND + 4] = cI[1]; M[3 * ND + 5] = cI[2];
    M[4 * ND + 3] = cI[1]; M[4 * ND + 4] = cI[3]; M[4 * ND + 5] = cI[4];
    M[5 * ND + 3] = cI[2]; M[5 * ND + 4] = cI[4]; M[5 * ND + 5] = cI[5];
    for (let i = 1; i < NB; i++) {
      const i3 = i * 3, i6 = i * 6;
      const ax = AX[i3], ay = AX[i3 + 1], az = AX[i3 + 2];
      let wx = 0, wy = 0, wz = 0, vx = ax, vy = ay, vz = az;
      if (jtype[i] === REV) {
        const dx = P[i3] - ox, dy = P[i3 + 1] - oy, dz = P[i3 + 2] - oz;
        wx = ax; wy = ay; wz = az;
        vx = dy * az - dz * ay;
        vy = dz * ax - dx * az;
        vz = dx * ay - dy * ax;
      }
      SW[i3] = wx; SW[i3 + 1] = wy; SW[i3 + 2] = wz;
      SV[i3] = vx; SV[i3 + 1] = vy; SV[i3 + 2] = vz;
      const m = cm[i], gx = ch[i3], gy = ch[i3 + 1], gz = ch[i3 + 2];
      // momentum of the composite body for a unit joint rate
      const px = m * vx + wy * gz - wz * gy;
      const py = m * vy + wz * gx - wx * gz;
      const pz = m * vz + wx * gy - wy * gx;
      const lx = cI[i6] * wx + cI[i6 + 1] * wy + cI[i6 + 2] * wz + gy * vz - gz * vy;
      const ly = cI[i6 + 1] * wx + cI[i6 + 3] * wy + cI[i6 + 4] * wz + gz * vx - gx * vz;
      const lz = cI[i6 + 2] * wx + cI[i6 + 4] * wy + cI[i6 + 5] * wz + gx * vy - gy * vx;
      const di = 5 + i;
      M[di * ND + di] = wx * lx + wy * ly + wz * lz + vx * px + vy * py + vz * pz;
      for (let k = parent[i]; k > 0; k = parent[k]) {
        const k3 = k * 3, dk = 5 + k;
        const val = SW[k3] * lx + SW[k3 + 1] * ly + SW[k3 + 2] * lz + SV[k3] * px + SV[k3 + 1] * py + SV[k3 + 2] * pz;
        M[di * ND + dk] = val;
        M[dk * ND + di] = val;
      }
      M[di] = px; M[ND + di] = py; M[2 * ND + di] = pz;
      M[3 * ND + di] = lx; M[4 * ND + di] = ly; M[5 * ND + di] = lz;
      M[di * ND] = px; M[di * ND + 1] = py; M[di * ND + 2] = pz;
      M[di * ND + 3] = lx; M[di * ND + 4] = ly; M[di * ND + 5] = lz;
    }
  }

  // Recursive Newton-Euler inverse dynamics: generalized forces that produce
  // the accelerations ud (null for zero) at the velocities of the last
  // velocities() call, under gravity par[0] along -Y.
  function inverseDynamics(ud, tau) {
    const g = par[0];
    AL[0] = ud ? ud[3] : 0; AL[1] = ud ? ud[4] : 0; AL[2] = ud ? ud[5] : 0;
    AP[0] = ud ? ud[0] : 0; AP[1] = (ud ? ud[1] : 0) + g; AP[2] = ud ? ud[2] : 0;
    for (let i = 0; i < NB; i++) {
      const i3 = i * 3, i6 = i * 6;
      if (i > 0) {
        const p3 = parent[i] * 3;
        const wx = W[p3], wy = W[p3 + 1], wz = W[p3 + 2];
        const bx = AL[p3], by = AL[p3 + 1], bz = AL[p3 + 2];
        const rx = P[i3] - P[p3], ry = P[i3 + 1] - P[p3 + 1], rz = P[i3 + 2] - P[p3 + 2];
        const ax = AX[i3], ay = AX[i3 + 1], az = AX[i3 + 2];
        const qd = rates[5 + i], qdd = ud ? ud[5 + i] : 0;
        // w x r
        const cx = wy * rz - wz * ry, cy = wz * rx - wx * rz, cz = wx * ry - wy * rx;
        let px = AP[p3] + by * rz - bz * ry + wy * cz - wz * cy;
        let py = AP[p3 + 1] + bz * rx - bx * rz + wz * cx - wx * cz;
        let pz = AP[p3 + 2] + bx * ry - by * rx + wx * cy - wy * cx;
        // w x axis
        const ex = wy * az - wz * ay, ey = wz * ax - wx * az, ez = wx * ay - wy * ax;
        if (jtype[i] === REV) {
          AL[i3] = bx + ax * qdd + ex * qd;
          AL[i3 + 1] = by + ay * qdd + ey * qd;
          AL[i3 + 2] = bz + az * qdd + ez * qd;
        } else {
          AL[i3] = bx; AL[i3 + 1] = by; AL[i3 + 2] = bz;
          px += 2 * ex * qd + ax * qdd;
          py += 2 * ey * qd + ay * qdd;
          pz += 2 * ez * qd + az * qdd;
        }
        AP[i3] = px; AP[i3 + 1] = py; AP[i3 + 2] = pz;
      }
      const wx = W[i3], wy = W[i3 + 1], wz = W[i3 + 2];
      const bx = AL[i3], by = AL[i3 + 1], bz = AL[i3 + 2];
      const rx = C[i3] - P[i3], ry = C[i3 + 1] - P[i3 + 1], rz = C[i3 + 2] - P[i3 + 2];
      const cx = wy * rz - wz * ry, cy = wz * rx - wx * rz, cz = wx * ry - wy * rx;
      const m = mass[i];
      const fx = m * (AP[i3] + by * rz - bz * ry + wy * cz - wz * cy);
      const fy = m * (AP[i3 + 1] + bz * rx - bx * rz + wz * cx - wx * cz);
      const fz = m * (AP[i3 + 2] + bx * ry - by * rx + wx * cy - wy * cx);
      const hx = IW[i6] * wx + IW[i6 + 1] * wy + IW[i6 + 2] * wz;
      const hy = IW[i6 + 1] * wx + IW[i6 + 3] * wy + IW[i6 + 4] * wz;
      const hz = IW[i6 + 2] * wx + IW[i6 + 4] * wy + IW[i6 + 5] * wz;
      FF[i3] = fx; FF[i3 + 1] = fy; FF[i3 + 2] = fz;
      // moment about the body origin
      NN[i3] = IW[i6] * bx + IW[i6 + 1] * by + IW[i6 + 2] * bz + wy * hz - wz * hy + ry * fz - rz * fy;
      NN[i3 + 1] = IW[i6 + 1] * bx + IW[i6 + 3] * by + IW[i6 + 4] * bz + wz * hx - wx * hz + rz * fx - rx * fz;
      NN[i3 + 2] = IW[i6 + 2] * bx + IW[i6 + 4] * by + IW[i6 + 5] * bz + wx * hy - wy * hx + rx * fy - ry * fx;
    }
    for (let i = NB - 1; i > 0; i--) {
      const i3 = i * 3, p3 = parent[i] * 3;
      const fx = FF[i3], fy = FF[i3 + 1], fz = FF[i3 + 2];
      const nx = NN[i3], ny = NN[i3 + 1], nz = NN[i3 + 2];
      const ax = AX[i3], ay = AX[i3 + 1], az = AX[i3 + 2];
      tau[5 + i] = jtype[i] === REV ? ax * nx + ay * ny + az * nz : ax * fx + ay * fy + az * fz;
      const rx = P[i3] - P[p3], ry = P[i3 + 1] - P[p3 + 1], rz = P[i3 + 2] - P[p3 + 2];
      FF[p3] += fx; FF[p3 + 1] += fy; FF[p3 + 2] += fz;
      NN[p3] += nx + ry * fz - rz * fy;
      NN[p3 + 1] += ny + rz * fx - rx * fz;
      NN[p3 + 2] += nz + rx * fy - ry * fx;
    }
    tau[0] = FF[0]; tau[1] = FF[1]; tau[2] = FF[2];
    tau[3] = NN[0]; tau[4] = NN[1]; tau[5] = NN[2];
  }
  // Jacobian of the velocity of the material point of `body` at the world point X.
  function pointJac(body) {
    const x = X[0], y = X[1], z = X[2];
    const rx = x - P[0], ry = y - P[1], rz = z - P[2];
    J[0] = 1; J[1] = 0; J[2] = 0;
    J[3] = 0; J[4] = 1; J[5] = 0;
    J[6] = 0; J[7] = 0; J[8] = 1;
    // e_k x r
    J[9] = 0; J[10] = -rz; J[11] = ry;
    J[12] = rz; J[13] = 0; J[14] = -rx;
    J[15] = -ry; J[16] = rx; J[17] = 0;
    for (let k = 0; k < 6; k++) jdof[k] = k;
    jn = 6;
    const n = chainLen[body], o = body * NB;
    for (let c = 0; c < n; c++) {
      const b = chain[o + c], b3 = b * 3, c3 = jn * 3;
      const ax = AX[b3], ay = AX[b3 + 1], az = AX[b3 + 2];
      if (jtype[b] === REV) {
        const dx = x - P[b3], dy = y - P[b3 + 1], dz = z - P[b3 + 2];
        J[c3] = ay * dz - az * dy;
        J[c3 + 1] = az * dx - ax * dz;
        J[c3 + 2] = ax * dy - ay * dx;
      } else {
        J[c3] = ax; J[c3 + 1] = ay; J[c3 + 2] = az;
      }
      jdof[jn++] = 5 + b;
    }
  }

  // tau += J^T F[0..2] for the last pointJac.
  function applyJ(tau) {
    const fx = F[0], fy = F[1], fz = F[2];
    for (let c = 0; c < jn; c++) {
      const c3 = c * 3;
      tau[jdof[c]] += J[c3] * fx + J[c3 + 1] * fy + J[c3 + 2] * fz;
    }
  }

  // A += J^T (wt I + (wn - wt) n n^T) J for the last pointJac, with wt = F[3],
  // wn = F[4] and n = F[5..7].
  function addJWJ(A) {
    const wt = F[3], nx = F[5], ny = F[6], nz = F[7];
    const dw = F[4] - wt;
    for (let c = 0; c < jn; c++) {
      const c3 = c * 3;
      const jx = J[c3], jy = J[c3 + 1], jz = J[c3 + 2];
      const s = dw * (jx * nx + jy * ny + jz * nz);
      JB[c3] = wt * jx + s * nx;
      JB[c3 + 1] = wt * jy + s * ny;
      JB[c3 + 2] = wt * jz + s * nz;
    }
    for (let a = 0; a < jn; a++) {
      const a3 = a * 3, row = jdof[a] * ND;
      const jx = J[a3], jy = J[a3 + 1], jz = J[a3 + 2];
      for (let c = 0; c < jn; c++) {
        const c3 = c * 3;
        A[row + jdof[c]] += jx * JB[c3] + jy * JB[c3 + 1] + jz * JB[c3 + 2];
      }
    }
  }

  // Generalized force of the pure world torque F[0..2] on a body.
  function applyTorque(tau, body) {
    const tx = F[0], ty = F[1], tz = F[2];
    tau[3] += tx; tau[4] += ty; tau[5] += tz;
    const n = chainLen[body], o = body * NB;
    for (let c = 0; c < n; c++) {
      const b = chain[o + c], b3 = b * 3;
      if (jtype[b] === REV) tau[5 + b] += AX[b3] * tx + AX[b3 + 1] * ty + AX[b3 + 2] * tz;
    }
  }

  // Kinetic energy at the velocities of the last velocities() call and
  // gravitational potential energy, into out[0] and out[1].
  function energy() {
    let e = 0;
    for (let i = 0; i < NB; i++) {
      const i3 = i * 3, i6 = i * 6;
      const wx = W[i3], wy = W[i3 + 1], wz = W[i3 + 2];
      const rx = C[i3] - P[i3], ry = C[i3 + 1] - P[i3 + 1], rz = C[i3 + 2] - P[i3 + 2];
      const vx = V[i3] + wy * rz - wz * ry, vy = V[i3 + 1] + wz * rx - wx * rz, vz = V[i3 + 2] + wx * ry - wy * rx;
      e += 0.5 * mass[i] * (vx * vx + vy * vy + vz * vz);
      e += 0.5 * (IW[i6] * wx * wx + IW[i6 + 3] * wy * wy + IW[i6 + 5] * wz * wz) + IW[i6 + 1] * wx * wy + IW[i6 + 2] * wx * wz + IW[i6 + 4] * wy * wz;
    }
    out[0] = e;
    let pe = 0;
    for (let i = 0; i < NB; i++) pe += mass[i] * C[i * 3 + 1];
    out[1] = pe * par[0];
  }

  // Linear momentum and angular momentum about the world origin, into out[0..5].
  function momentum(out) {
    let px = 0, py = 0, pz = 0, lx = 0, ly = 0, lz = 0;
    for (let i = 0; i < NB; i++) {
      const i3 = i * 3, i6 = i * 6, m = mass[i];
      const wx = W[i3], wy = W[i3 + 1], wz = W[i3 + 2];
      const rx = C[i3] - P[i3], ry = C[i3 + 1] - P[i3 + 1], rz = C[i3 + 2] - P[i3 + 2];
      const vx = m * (V[i3] + wy * rz - wz * ry), vy = m * (V[i3 + 1] + wz * rx - wx * rz), vz = m * (V[i3 + 2] + wx * ry - wy * rx);
      px += vx; py += vy; pz += vz;
      lx += C[i3 + 1] * vz - C[i3 + 2] * vy + IW[i6] * wx + IW[i6 + 1] * wy + IW[i6 + 2] * wz;
      ly += C[i3 + 2] * vx - C[i3] * vz + IW[i6 + 1] * wx + IW[i6 + 3] * wy + IW[i6 + 4] * wz;
      lz += C[i3] * vy - C[i3 + 1] * vx + IW[i6 + 2] * wx + IW[i6 + 4] * wy + IW[i6 + 5] * wz;
    }
    out[0] = px; out[1] = py; out[2] = pz; out[3] = lx; out[4] = ly; out[5] = lz;
  }

  // Cholesky factorization of the rows and columns of A listed in act[0..n).
  // Returns false if the reduced matrix is not positive definite.
  function factor(A, act, n) {
    for (let i = 0; i < n; i++) {
      const ri = act[i] * ND, li = i * ND;
      for (let j = 0; j <= i; j++) {
        const lj = j * ND;
        let s = A[ri + act[j]];
        for (let k = 0; k < j; k++) s -= L[li + k] * L[lj + k];
        if (i === j) {
          if (!(s > 0)) return false;
          L[li + i] = Math.sqrt(s);
        } else {
          L[li + j] = s / L[lj + j];
        }
      }
    }
    return true;
  }

  // Solve with the last factorization: x[act[i]] for rhs b[act[i]]; other entries of x are zeroed.
  function solve(b, x, act, n) {
    for (let i = 0; i < n; i++) {
      let s = b[act[i]];
      const li = i * ND;
      for (let k = 0; k < i; k++) s -= L[li + k] * yv[k];
      yv[i] = s / L[li + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = yv[i];
      for (let k = i + 1; k < n; k++) s -= L[k * ND + i] * yv[k];
      yv[i] = s / L[i * ND + i];
    }
    x.fill(0);
    for (let i = 0; i < n; i++) x[act[i]] = yv[i];
  }

  // Advance the configuration by par[1] with the current u (exact rotation of the base).
  function integrate() {
    const h = par[1];
    pos[0] += h * u[0];
    pos[1] += h * u[1];
    pos[2] += h * u[2];
    const wx = u[3], wy = u[4], wz = u[5];
    const wn = Math.sqrt(wx * wx + wy * wy + wz * wz);
    if (wn > 0) {
      const half = 0.5 * wn * h;
      const s = half > 1e-6 ? Math.sin(half) / wn : 0.5 * h;
      const dx = wx * s, dy = wy * s, dz = wz * s, dw = Math.cos(half);
      const x = quat[0], y = quat[1], z = quat[2], w = quat[3];
      let nx = dw * x + dx * w + dy * z - dz * y;
      let ny = dw * y - dx * z + dy * w + dz * x;
      let nz = dw * z + dx * y - dy * x + dz * w;
      let nw = dw * w - dx * x - dy * y - dz * z;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
      quat[0] = nx * inv; quat[1] = ny * inv; quat[2] = nz * inv; quat[3] = nw * inv;
    }
    for (let i = 1; i < NB; i++) q[i] += h * u[5 + i];
  }

  return {
    parent, jtype, axisL, mass, comL, inL, chain, chainLen,
    pos, quat, q, u,
    R, P, C, AX, IW, W, V, X, F, par, out,
    setBodyMass, kinematics, velocities, massMatrix, inverseDynamics,
    pointJac, applyJ, addJWJ, applyTorque,
    energy, momentum, factor, solve, integrate,
  };
}

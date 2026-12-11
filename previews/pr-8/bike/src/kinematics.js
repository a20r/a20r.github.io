// Forward kinematics for the bike tree in spec.js. Plain arrays, no dependencies,
// so it runs in node and in the browser. Quaternions are [x, y, z, w].

import { BODIES, WHEEL, FORK, SHOCK, CAD, DRIVE } from './spec.js';

export function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function qaxis(axis, angle) {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

export function qconj(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}

export function qrot(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

// Pose = { p: [x, y, z], q: [x, y, z, w] }.
export function compose(a, b) {
  const r = qrot(a.q, b.p);
  return { p: [a.p[0] + r[0], a.p[1] + r[1], a.p[2] + r[2]], q: qmul(a.q, b.q) };
}

export function invert(a) {
  const qi = qconj(a.q);
  const r = qrot(qi, a.p);
  return { p: [-r[0], -r[1], -r[2]], q: qi };
}

export function apply(pose, v) {
  const r = qrot(pose.q, v);
  return [pose.p[0] + r[0], pose.p[1] + r[1], pose.p[2] + r[2]];
}

// Pose of a body relative to its parent for joint value q.
export function localPose(body, q) {
  const j = body.joint;
  if (j.type === 'revolute') {
    return { p: body.origin.slice(), q: qmul(body.rot0, qaxis(j.axis, q)) };
  }
  const d = qrot(body.rot0, [j.axis[0] * q, j.axis[1] * q, j.axis[2] * q]);
  return { p: [body.origin[0] + d[0], body.origin[1] + d[1], body.origin[2] + d[2]], q: body.rot0.slice() };
}

export function designQ() {
  const q = {};
  for (const b of BODIES) if (b.parent) q[b.name] = b.joint.qDesign;
  return q;
}

// World pose of every body for joint values `q` (missing joints use the design
// value) and the world pose of the frame body.
export function fk(q = {}, base = { p: [0, 0, 0], q: [0, 0, 0, 1] }) {
  const out = { frame: { p: base.p.slice(), q: base.q.slice() } };
  for (const b of BODIES) {
    if (!b.parent) continue;
    const qi = q[b.name] ?? b.joint.qDesign;
    out[b.name] = compose(out[b.parent], localPose(b, qi));
  }
  return out;
}

// Frame pose that rests both tyres on flat ground (y = 0), upright, with the
// bottom bracket above x = 0. Rigid tyres; ignores gravity sag.
export function restBase(q = {}) {
  const rel = fk(q);
  const cr = rel.rearWheel.p;
  const cf = rel.frontWheel.p;
  const rr = WHEEL.rear.tyreRadius;
  const rf = WHEEL.front.tyreRadius;
  // pitch t about +Z so that both contact heights match
  const dx = cf[0] - cr[0];
  const dy = cf[1] - cr[1];
  const L = Math.hypot(dx, dy);
  const t = Math.asin((rf - rr) / L) - Math.atan2(dy, dx);
  const s = Math.sin(t);
  const c = Math.cos(t);
  const yRear = s * cr[0] + c * cr[1];
  return { p: [0, rr - yRear, 0], q: qaxis([0, 0, 1], t) };
}

// Shock eye positions in frame coordinates and the eye-to-eye length for a
// swingarm angle.
export function shockState(qSwingarm = 0) {
  const a = -qSwingarm; // rotation about +Z
  const e = SHOCK.swingarmEye;
  const eye = [e[0] * Math.cos(a) - e[1] * Math.sin(a), e[0] * Math.sin(a) + e[1] * Math.cos(a), 0];
  const m = SHOCK.frameMount;
  const length = Math.hypot(eye[0] - m[0], eye[1] - m[1]);
  return { mount: m.slice(), eye, length, stroke: SHOCK.eyeToEye - length };
}

// Swingarm angle at which the shock has a given stroke (0 = topped out).
export function swingarmAngleForStroke(stroke) {
  let lo = -0.5;
  let hi = 0.5;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (shockState(mid).stroke < stroke) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Geometry numbers a bike shop would quote, measured from world poses.
export function measureGeometry(poses) {
  const P = (name, v) => apply(poses[name], v);
  const bb = poses.frame.p;
  const fa = poses.frontWheel.p;
  const ra = poses.rearWheel.p;
  const steerUp = qrot(poses.steer.q, [0, 1, 0]);
  const seatUp = qrot(poses.saddle.q, [0, 1, 0]);
  const fwd = [fa[0] - ra[0], 0, fa[2] - ra[2]];
  const fl = Math.hypot(fwd[0], fwd[2]) || 1;
  fwd[0] /= fl;
  fwd[2] /= fl;
  const along = (v) => v[0] * fwd[0] + v[2] * fwd[2];
  const ht = P('steer', [0, FORK.lowerCupStack + CAD.headTubeLength, 0]);
  const axleLine = (ra[1] + fa[1]) / 2;
  return {
    headAngle: Math.atan2(steerUp[1], -along(steerUp)),
    seatAngle: Math.atan2(seatUp[1], -along(seatUp)),
    reach: along([ht[0] - bb[0], 0, ht[2] - bb[2]]),
    stack: ht[1] - bb[1],
    bbHeight: bb[1],
    bbDrop: axleLine - bb[1],
    wheelbase: Math.hypot(fa[0] - ra[0], fa[2] - ra[2]),
    frontCentre: Math.hypot(fa[0] - bb[0], fa[1] - bb[1], fa[2] - bb[2]),
    chainstay: Math.hypot(ra[0] - bb[0], ra[1] - bb[1], ra[2] - bb[2]),
    trail: (() => {
      // ground intersection of the steering axis minus the contact point
      const c = P('steer', [0, 0, 0]);
      const t = -c[1] / steerUp[1];
      const hit = [c[0] + steerUp[0] * t, 0, c[2] + steerUp[2] * t];
      return along([hit[0] - fa[0], 0, hit[2] - fa[2]]);
    })(),
  };
}

export const gearRatio = DRIVE.ratio;

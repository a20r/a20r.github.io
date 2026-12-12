// Orbit camera that follows a moving point; every value eases toward its goal, which gives damping and animated views.

import * as THREE from 'three';

const DEG = Math.PI / 180;
// azimuth (0 = looking at the drive side, 90 = from the front), elevation, in degrees
const VIEWS = {
  drive: [0, 6],
  nondrive: [180, 6],
  front: [90, 8],
  rear: [-90, 8],
  top: [0, 88],
  'three-quarter': [38, 16],
};
// Half extents of the whole bike about its follow point, in frame axes.
const BIKE_HALF = [0.99, 0.56, 0.4];
const FAST = 0.07; // s, smoothing while the user drives the camera
const SLOW = 0.2; // s, smoothing of view() and focus() moves
const MIN_DIST = 0.25;
const MAX_DIST = 16;
const MAX_EL = 88.5 * DEG;
const MAX_PAN = 2.5;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export function createCameraRig(camera, { groundHeight = () => 0 } = {}) {
  const cur = { az: 0, el: 6 * DEG, dist: 3, pan: new THREE.Vector3() };
  const goal = { az: 0, el: 6 * DEG, dist: 3, pan: new THREE.Vector3() };
  const anchor = new THREE.Vector3();
  const anchorVel = new THREE.Vector3();
  const lastTarget = new THREE.Vector3();
  const target = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const size = { w: 1, h: 1 };
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  const shift = { x: 0, y: 0 };
  let tau = FAST;
  let started = false;
  let retargeted = false;

  const tanHalf = () => Math.tan((camera.fov * DEG) / 2);
  // tangent of the half angles of the part of the view the insets leave free
  const tanV = () => tanHalf() * Math.max(0.2, (size.h - inset.top - inset.bottom) / size.h);
  const tanH = () => tanHalf() * (size.w / size.h) * Math.max(0.2, (size.w - inset.left - inset.right) / size.w);

  function basis(az, el) {
    const ce = Math.cos(el);
    const se = Math.sin(el);
    dir.set(ce * Math.sin(az), se, ce * Math.cos(az));
    right.set(Math.cos(az), 0, -Math.sin(az));
    up.set(-se * Math.sin(az), ce, -se * Math.cos(az));
  }

  // Distance at which a box of the given half extents fills the free view: the nearest that keeps all eight corners in it.
  function fitDistance(half, az, el) {
    basis(az, el);
    const th = tanH();
    const tv = tanV();
    let d = 0;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? half[0] : -half[0];
      const y = i & 2 ? half[1] : -half[1];
      const z = i & 4 ? half[2] : -half[2];
      // a corner nearer the camera than the centre needs the camera that much further back
      const depth = x * dir.x + y * dir.y + z * dir.z;
      const across = Math.abs(x * right.x + y * right.y + z * right.z) / th;
      const upward = Math.abs(x * up.x + y * up.y + z * up.z) / tv;
      d = Math.max(d, depth + Math.max(across, upward) * 1.06);
    }
    return clamp(d, MIN_DIST, MAX_DIST);
  }

  function applyShift() {
    if (Math.abs(shift.x) < 0.25 && Math.abs(shift.y) < 0.25) {
      if (camera.view) camera.clearViewOffset();
    } else {
      camera.setViewOffset(size.w, size.h, -shift.x, -shift.y, size.w, size.h);
    }
  }

  function resize(w, h) {
    size.w = Math.max(1, w);
    size.h = Math.max(1, h);
    applyShift();
  }

  // Screen area covered by panels, in CSS pixels. The subject is centred in what is left.
  function setInsets({ top = 0, right: r = 0, bottom = 0, left = 0 } = {}) {
    inset.top = top;
    inset.right = r;
    inset.bottom = bottom;
    inset.left = left;
  }

  function minElevation() {
    const y = anchor.y + goal.pan.y;
    return Math.max(-20 * DEG, Math.asin(clamp((0.06 - y) / goal.dist, -1, 1)));
  }

  function orbit(dx, dy) {
    const k = (2 * Math.PI) / size.h;
    goal.az -= dx * k;
    goal.el = clamp(goal.el + dy * k, minElevation(), MAX_EL);
    tau = FAST;
  }

  function pan(dx, dy) {
    basis(cur.az, cur.el);
    const k = (2 * cur.dist * tanHalf()) / size.h;
    goal.pan.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    if (goal.pan.length() > MAX_PAN) goal.pan.setLength(MAX_PAN);
    goal.pan.y = Math.max(goal.pan.y, 0.03 - anchor.y);
    tau = FAST;
  }

  function dolly(scale) {
    goal.dist = clamp(goal.dist * scale, MIN_DIST, MAX_DIST);
    goal.el = Math.max(goal.el, minElevation());
    tau = FAST;
  }

  function turnTo(az) {
    // take the short way round
    const d = az - goal.az;
    goal.az += d - Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
  }

  // Animate to a named view of the whole bike. Returns false for an unknown name.
  function view(name, { instant = false } = {}) {
    const v = VIEWS[name];
    if (!v) return false;
    turnTo(v[0] * DEG);
    goal.el = v[1] * DEG;
    goal.dist = fitDistance(BIKE_HALF, goal.az, goal.el);
    goal.pan.set(0, 0, 0);
    tau = SLOW;
    if (instant) snap();
    return true;
  }

  // Frame a sphere of the given radius around the follow point, keeping the view direction.
  function frame(radius) {
    const r = Math.max(radius, 0.03);
    goal.dist = clamp((r / Math.sin(Math.atan(Math.min(tanV(), tanH())))) * 1.15, MIN_DIST, MAX_DIST);
    goal.pan.set(0, 0, 0);
    goal.el = Math.max(goal.el, minElevation());
    tau = SLOW;
  }

  function frameBike() {
    goal.dist = fitDistance(BIKE_HALF, goal.az, goal.el);
    goal.pan.set(0, 0, 0);
    tau = SLOW;
  }

  function snap() {
    cur.az = goal.az;
    cur.el = goal.el;
    cur.dist = goal.dist;
    cur.pan.copy(goal.pan);
  }

  // Tell the rig that the follow point itself changed, so the jump is not read as bike speed.
  function retarget() {
    retargeted = true;
  }

  function follow(dt, point) {
    if (!started) {
      anchor.copy(point);
      lastTarget.copy(point);
      started = true;
    }
    const dx = point.x - lastTarget.x;
    const dy = point.y - lastTarget.y;
    const dz = point.z - lastTarget.z;
    if (dx * dx + dy * dy + dz * dz > 2.25) {
      // a teleport (reset): move with it and forget the speed
      anchor.x += dx;
      anchor.y += dy;
      anchor.z += dz;
      anchorVel.set(0, 0, 0);
    } else if (dt > 0) {
      // the anchor keeps pace horizontally but only drifts vertically, so suspension motion and hops stay visible
      if (!retargeted) {
        const a = 1 - Math.exp(-dt / 0.25);
        anchorVel.x += (dx / dt - anchorVel.x) * a;
        anchorVel.z += (dz / dt - anchorVel.z) * a;
      }
      anchor.x += anchorVel.x * dt;
      anchor.z += anchorVel.z * dt;
      const b = 1 - Math.exp(-dt / 0.3);
      anchor.x += (point.x - anchor.x) * b;
      anchor.z += (point.z - anchor.z) * b;
      anchor.y += (point.y - anchor.y) * (1 - Math.exp(-dt / 0.55));
    }
    retargeted = false;
    lastTarget.copy(point);
  }

  function update(dt, point) {
    follow(dt, point);
    const k = dt > 0 ? 1 - Math.exp(-dt / tau) : 1;
    cur.az += (goal.az - cur.az) * k;
    cur.el += (goal.el - cur.el) * k;
    cur.dist += (goal.dist - cur.dist) * k;
    cur.pan.lerp(goal.pan, k);
    if (tau !== FAST && Math.abs(goal.az - cur.az) < 1e-3 && Math.abs(goal.el - cur.el) < 1e-3 && Math.abs(goal.dist - cur.dist) < 1e-3) tau = FAST;

    const gx = (inset.left - inset.right) / 2;
    const gy = (inset.top - inset.bottom) / 2;
    if (Math.abs(gx - shift.x) > 0.1 || Math.abs(gy - shift.y) > 0.1) {
      const s = dt > 0 ? 1 - Math.exp(-dt / 0.15) : 1;
      shift.x += (gx - shift.x) * s;
      shift.y += (gy - shift.y) * s;
      applyShift();
    }

    target.copy(anchor).add(cur.pan);
    basis(cur.az, cur.el);
    camera.position.copy(target).addScaledVector(dir, cur.dist);
    // never under the ground, also over a raised part of the track
    const floor = groundHeight(camera.position.x, camera.position.z) + 0.05;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  // World size of one CSS pixel at a given distance from the camera.
  const worldPerPixel = (distance) => (2 * distance * tanHalf()) / size.h;

  return {
    update, resize, setInsets, orbit, pan, dolly, view, frame, frameBike, retarget, snap, worldPerPixel,
    views: Object.keys(VIEWS),
    target,
    // the object setInsets fills, for placing things in the area the panels leave free
    insets: inset,
    get azimuth() { return cur.az; },
    get elevation() { return cur.el; },
    get distance() { return cur.dist; },
  };
}

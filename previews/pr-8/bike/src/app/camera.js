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
const MAX_EL_DEG = 88.5;
const MAX_EL = MAX_EL_DEG * DEG;
const MAX_PAN = 2.5;
const HEADING_TIME = 0.4; // s, low-pass of the heading a scene adds to the azimuth
const ADOPT_TIME = 0.8; // s for a view taken over from another camera to turn onto the follow point
const TURN = 2 * Math.PI;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// groundRef: height of the ground under the follow point, for the elevation and pan limits on ground that is not at y = 0
export function createCameraRig(camera, { groundHeight = () => 0, groundRef = () => 0 } = {}) {
  const cur = { az: 0, el: 6 * DEG, dist: 3, pan: new THREE.Vector3() };
  const goal = { az: 0, el: 6 * DEG, dist: 3, pan: new THREE.Vector3() };
  const anchor = new THREE.Vector3();
  const anchorVel = new THREE.Vector3();
  const lastTarget = new THREE.Vector3();
  const target = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const aim = new THREE.Quaternion(); // what turns the orbit's view into one taken over, in the camera's own axes
  const turn = new THREE.Quaternion();
  const size = { w: 1, h: 1 };
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  const shift = { x: 0, y: 0 };
  let tau = FAST;
  let started = false;
  let retargeted = false;
  let maxDist = MAX_DIST;
  let maxEl = MAX_EL;
  let head = 0; // heading of the scene's frame, added to the azimuth; stays 0 while update() is given no frame
  let headed = false;
  let told = 0; // the heading update() was last given
  let inputs = 0; // commands taken so far, so a scene can tell that the user or the app asked for a view
  let blend = -1; // s since a view taken over began to turn onto the follow point; negative while none does
  let landing = false; // a restored view: the shift of the projection settles exactly on its goal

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
    return clamp(d, MIN_DIST, maxDist);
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
    const y = anchor.y + goal.pan.y - groundRef();
    return Math.max(-20 * DEG, Math.asin(clamp((0.06 - y) / goal.dist, -1, 1)));
  }

  function orbit(dx, dy) {
    const k = (2 * Math.PI) / size.h;
    goal.az -= dx * k;
    goal.el = clamp(goal.el + dy * k, minElevation(), maxEl);
    tau = FAST;
    inputs++;
  }

  function pan(dx, dy) {
    basis(cur.az + head, cur.el);
    const k = (2 * cur.dist * tanHalf()) / size.h;
    goal.pan.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    if (goal.pan.length() > MAX_PAN) goal.pan.setLength(MAX_PAN);
    goal.pan.y = Math.max(goal.pan.y, 0.03 - (anchor.y - groundRef()));
    tau = FAST;
    inputs++;
  }

  function dolly(scale) {
    goal.dist = clamp(goal.dist * scale, MIN_DIST, maxDist);
    goal.el = Math.max(goal.el, minElevation());
    tau = FAST;
    inputs++;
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
    inputs++;
    if (instant) snap();
    return true;
  }

  // Frame a sphere of the given radius around the follow point, keeping the view direction.
  function frame(radius) {
    const r = Math.max(radius, 0.03);
    goal.dist = clamp((r / Math.sin(Math.atan(Math.min(tanV(), tanH())))) * 1.15, MIN_DIST, maxDist);
    goal.pan.set(0, 0, 0);
    goal.el = Math.max(goal.el, minElevation());
    tau = SLOW;
    inputs++;
  }

  function frameBike() {
    goal.dist = fitDistance(BIKE_HALF, goal.az, goal.el);
    goal.pan.set(0, 0, 0);
    tau = SLOW;
    inputs++;
  }

  function snap() {
    cur.az = goal.az;
    cur.el = goal.el;
    cur.dist = goal.dist;
    cur.pan.copy(goal.pan);
    blend = -1;
  }

  // Tell the rig that the follow point itself changed, so the jump is not read as bike speed.
  function retarget() {
    retargeted = true;
  }

  // vy: vertical speed of the ground under the point, so a steady descent leaves no lag. held: the lag stays as it is. Returns true when the point jumped.
  function follow(dt, point, vy, held) {
    if (!started) {
      anchor.copy(point);
      lastTarget.copy(point);
      started = true;
    }
    const dx = point.x - lastTarget.x;
    const dy = point.y - lastTarget.y;
    const dz = point.z - lastTarget.z;
    const jumped = dx * dx + dy * dy + dz * dz > 2.25;
    if (jumped) {
      // a teleport (reset): move with it and forget the speed
      anchor.x += dx;
      anchor.y += dy;
      anchor.z += dz;
      anchorVel.set(0, 0, 0);
    } else if (held) {
      anchor.x += dx;
      anchor.y += dy;
      anchor.z += dz;
      // another point to follow is eased onto through the pan, which the command that chose it sends to zero
      if (retargeted) cur.pan.set(cur.pan.x - dx, cur.pan.y - dy, cur.pan.z - dz);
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
      if (vy) anchor.y += vy * dt;
      anchor.y += (point.y - anchor.y) * (1 - Math.exp(-dt / 0.55));
    }
    retargeted = false;
    lastTarget.copy(point);
    return jumped;
  }

  // The heading eases along the shortest arc; the first one, and one after a jump of the point, is taken as it is. held: it turns with the trail and keeps its lag.
  function turnHead(dt, heading, now, held) {
    if (now || !headed || (!held && !(dt > 0))) {
      head = heading;
    } else if (held) {
      const d = heading - told;
      head += d - Math.round(d / TURN) * TURN;
    } else {
      const d = heading - head;
      head += (d - Math.round(d / TURN) * TURN) * (1 - Math.exp(-dt / HEADING_TIME));
    }
    told = heading;
    headed = true;
  }

  // frame: { heading, vy, still } of a scene whose ground turns and falls away (still: its clock stands, so the rig keeps its lag and the view does not drift); without it the rig works in the axes of the studio.
  function update(dt, point, frame) {
    const still = !!(frame && frame.still);
    const jumped = follow(dt, point, frame ? +frame.vy || 0 : 0, still);
    if (frame) {
      turnHead(dt, +frame.heading || 0, jumped, still);
    } else if (headed) {
      head = 0;
      headed = false;
    }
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
      // back from another scene the last step lands on the goal: stopping short by the deadband leaves the picture a fraction of a pixel off the one it had
      if (landing && Math.abs(gx - shift.x) <= 0.1 && Math.abs(gy - shift.y) <= 0.1) {
        shift.x = gx;
        shift.y = gy;
        landing = false;
      }
      applyShift();
    }

    target.copy(anchor).add(cur.pan);
    basis(cur.az + head, cur.el);
    camera.position.copy(target).addScaledVector(dir, cur.dist);
    // never under the ground, also over a raised part of the track
    const floor = groundHeight(camera.position.x, camera.position.z) + 0.05;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(target);
    if (blend >= 0) {
      // a view taken over turns onto the follow point from rest; its first frame is the view as it was
      const x = blend / ADOPT_TIME;
      if (x < 1) {
        camera.quaternion.multiply(turn.identity().slerp(aim, 1 - x * x * (3 - 2 * x)));
        blend += dt > 0 ? dt : 0;
      } else {
        blend = -1;
      }
    }
    camera.updateMatrixWorld();
  }

  // World size of one CSS pixel at a given distance from the camera.
  const worldPerPixel = (distance) => (2 * distance * tanHalf()) / size.h;

  // Furthest distance and highest elevation (degrees) the user can reach; no argument gives the studio's.
  function limits({ maxDist: d = MAX_DIST, maxEl: e = MAX_EL_DEG } = {}) {
    maxDist = Math.max(MIN_DIST, +d || MAX_DIST);
    maxEl = clamp(+e || 0, 0, 90) * DEG;
    goal.dist = clamp(goal.dist, MIN_DIST, maxDist);
    goal.el = Math.min(goal.el, maxEl);
  }

  // Take over from a camera something else has placed: the orbit starts where the camera stands, and only its view turns, onto the follow point.
  function adopt() {
    // the orbit about the follow point that has the camera where it is; a pan would carry the camera along as it eased out
    dir.copy(camera.position).sub(anchor);
    cur.pan.set(0, 0, 0);
    goal.pan.set(0, 0, 0);
    cur.dist = dir.length();
    if (cur.dist > 1e-9) dir.multiplyScalar(1 / cur.dist);
    else dir.set(0, 0, 1);
    cur.el = Math.asin(clamp(dir.y, -1, 1));
    cur.az = Math.atan2(dir.x, dir.z) - head;
    goal.az = cur.az;
    goal.dist = clamp(cur.dist, MIN_DIST, maxDist);
    goal.el = clamp(cur.el, minElevation(), maxEl);
    // what turns the view of that orbit into the one the camera has, roll included; update() lets it go
    turn.copy(camera.quaternion);
    camera.lookAt(anchor);
    aim.copy(camera.quaternion).invert().multiply(turn);
    camera.quaternion.copy(turn);
    blend = 0;
    tau = SLOW;
  }

  // The view as it stands, for a scene that takes the camera away and gives it back.
  function save() {
    return { az: cur.az, el: cur.el, dist: cur.dist, pan: cur.pan.clone(), goalAz: goal.az, goalEl: goal.el, goalDist: goal.dist, goalPan: goal.pan.clone(), tau, shift: { ...shift } };
  }

  // Back to a saved view; the follow point starts afresh at the next update.
  function restore(v) {
    cur.az = v.az;
    cur.el = v.el;
    cur.dist = v.dist;
    cur.pan.copy(v.pan);
    goal.az = v.goalAz;
    goal.el = v.goalEl;
    goal.dist = v.goalDist;
    goal.pan.copy(v.goalPan);
    tau = v.tau;
    blend = -1;
    if (v.shift) {
      shift.x = v.shift.x;
      shift.y = v.shift.y;
      applyShift();
    }
    landing = true;
    anchorVel.set(0, 0, 0);
    started = false;
    retargeted = false;
    head = 0;
    headed = false;
  }

  return {
    update, resize, setInsets, orbit, pan, dolly, view, frame, frameBike, retarget, snap, worldPerPixel, limits, adopt, save, restore,
    views: Object.keys(VIEWS),
    target,
    // the object setInsets fills, for placing things in the area the panels leave free
    insets: inset,
    get azimuth() { return cur.az; },
    get elevation() { return cur.el; },
    get distance() { return cur.dist; },
    // heading of the frame the azimuth is counted from, as update() last eased it
    get heading() { return head; },
    get inputs() { return inputs; },
  };
}

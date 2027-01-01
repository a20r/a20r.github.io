// The orbit rig under a scene: with no option and no frame it is the studio camera to the last bit; with a ground
// reference, a heading and a vertical speed it orbits a bike that turns and descends; adopt() takes over a placed camera.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createCourse } from '../src/trail/course.js';

// camera.js imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { createCameraRig } = await import('../src/app/camera.js');

const DEG = Math.PI / 180;
const HOME = [0.16, 0.54, 0];
const UP = new THREE.Vector3(0, 1, 0);
const CRUISE = 7; // m/s
const INSTANT = 1e-7; // s, a frame too short for anything to ease

// One fixed run of everything the studio does to the rig; returns the camera position and quaternion of every sixth frame, then the view offset, azimuth, elevation and distance at the end.
function drive(feed = (rig, dt, point) => rig.update(dt, point)) {
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.02, 200);
  const rig = createCameraRig(camera, { groundHeight: (x) => 0.12 * Math.sin(0.9 * x) });
  const point = new THREE.Vector3();
  const out = [];
  rig.resize(1280, 720);
  rig.setInsets({ top: 48, right: 320, bottom: 96, left: 0 });
  rig.view('three-quarter', { instant: true });
  let x = 0;
  for (let i = 0; i < 240; i++) {
    const dt = i % 7 === 3 ? 0.033 : i % 11 === 5 ? 0.25 : 1 / 60;
    x += i < 150 ? 0.045 + 0.0004 * i : 0.01;
    if (i === 150) x = 0;
    const hop = i > 60 && i < 80 ? 0.3 * Math.sin(((i - 60) / 20) * Math.PI) : 0;
    point.set(HOME[0] + x, HOME[1] + hop + 0.02 * Math.sin(0.7 * i), 0.05 * Math.sin(0.05 * i));
    if (i >= 10 && i < 30) rig.orbit(7, i < 20 ? -9 : 5);
    if (i === 34) rig.pan(40, -25);
    if (i >= 40 && i < 46) rig.dolly(1.12);
    if (i === 50) rig.view('front');
    if (i >= 84 && i < 100) rig.orbit(-11, -14);
    if (i === 104) rig.pan(-300, 500);
    if (i === 110) rig.dolly(0.2);
    if (i === 118) {
      rig.retarget();
      rig.frame(0.18);
    }
    if (i === 130) rig.setInsets({ top: 48, right: 0, bottom: 96, left: 280 });
    if (i === 140) rig.frameBike();
    if (i === 160) rig.view('top');
    if (i >= 170 && i < 176) rig.dolly(1.6);
    if (i === 186) rig.view('rear');
    if (i === 200) rig.resize(390, 844);
    if (i === 204) rig.view('drive');
    if (i >= 215 && i < 222) rig.orbit(3, -30);
    feed(rig, dt, point);
    if (i % 6 === 5) out.push(...camera.position.toArray(), ...camera.quaternion.toArray());
  }
  const v = camera.view;
  out.push(v && v.enabled ? v.offsetX : 0, v && v.enabled ? v.offsetY : 0, rig.azimuth, rig.elevation, rig.distance);
  return out;
}

function makeRig(options) {
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  const rig = createCameraRig(camera, options);
  rig.resize(1280, 720);
  return { camera, rig };
}

// A bike riding down the course at a steady speed: its follow point 0.85 m above the grade line, and the frame of the trail there.
function descent(course, s0, options, fed = true) {
  const ride = { s: s0, point: new THREE.Vector3(), frame: { heading: 0, vy: 0 }, ...makeRig(options(() => ride.s)) };
  const p = [0, 0, 0];
  const place = () => {
    course.toWorld(ride.s, 0, p);
    ride.point.set(p[0], course.gradeLine(ride.s) + 0.85, p[2]);
    ride.frame.heading = course.heading(ride.s);
    ride.frame.vy = fed ? -course.grade(ride.s) * CRUISE : 0;
  };
  ride.run = (frames, framed = true) => {
    for (let i = 0; i < frames; i++) {
      ride.s += CRUISE / 60;
      place();
      ride.rig.update(1 / 60, ride.point, framed ? ride.frame : undefined);
    }
  };
  place();
  return ride;
}

const turnedY = (v, angle) => v.clone().applyAxisAngle(UP, angle);
const forward = (camera) => camera.getWorldDirection(new THREE.Vector3());

// ------------------------------------------------------------- the studio

test('trail rig: with default options the rig reproduces the studio camera of the recorded sequence exactly', () => {
  const now = drive();
  assert.equal(now.length, RECORDED.length);
  assert.deepStrictEqual(now, RECORDED);
});

test('trail rig: a frame of no heading and no vertical speed changes nothing, and neither does a ground reference of zero', () => {
  const still = { heading: 0, vy: 0 };
  assert.deepStrictEqual(drive((rig, dt, point) => rig.update(dt, point, still)), RECORDED);
  // frames that stop coming leave no heading behind
  const mixed = drive((rig, dt, point) => {
    rig.update(dt, point, still);
    assert.equal(rig.heading, 0);
  });
  assert.deepStrictEqual(mixed, RECORDED);
});

test('trail rig: every command is counted, so a scene can tell that a view was asked for', () => {
  const { rig } = makeRig();
  const point = new THREE.Vector3(...HOME);
  rig.update(0, point);
  let seen = rig.inputs;
  for (const command of [() => rig.orbit(3, 1), () => rig.pan(2, 2), () => rig.dolly(1.1), () => rig.view('front'), () => rig.frame(0.3), () => rig.frameBike()]) {
    command();
    assert.equal(rig.inputs, seen + 1);
    seen = rig.inputs;
  }
  // what is no command: following, resizing, insets, an unknown view
  rig.update(1 / 60, point);
  rig.resize(800, 600);
  rig.setInsets({ top: 10 });
  rig.retarget();
  assert.equal(rig.view('nowhere'), false);
  assert.equal(rig.inputs, seen);
});

// ------------------------------------------------------------ the descent

test('trail rig: on a 13.5 percent descent the elevation and pan limits work from the ground under the bike', () => {
  const course = createCourse({ seed: 7 });
  assert.ok(course.grade(340) > 0.125 && course.grade(340) < 0.145, `grade at 340 m is ${course.grade(340)}`);
  const floor = (x, z) => course.groundY(x, z) + 0.25;
  const ride = descent(course, 320, (s) => ({ groundHeight: floor, groundRef: () => course.gradeLine(s()) }));
  const { rig, camera } = ride;
  rig.view('rear', { instant: true });
  ride.run(60);
  assert.ok(ride.point.y < -25, `the bike is ${(-ride.point.y).toFixed(1)} m below the start`);
  const el0 = rig.elevation;

  // a small orbit moves the view a little and no more
  rig.orbit(4, 2);
  ride.run(60);
  assert.ok(Math.abs(rig.elevation - el0 - (2 * 2 * Math.PI) / 720) < 1e-3, `elevation went from ${el0 / DEG} to ${rig.elevation / DEG} degrees`);

  // pulled down as far as it goes, the view stops where the camera would be 0.06 m above the ground under the bike
  rig.orbit(0, -400);
  ride.run(90);
  const y = rig.target.y - course.gradeLine(ride.s);
  assert.ok(Math.abs(y - 0.85) < 0.02, `the follow point rides ${y.toFixed(3)} m above the grade line`);
  assert.ok(Math.abs(rig.elevation - Math.asin((0.06 - y) / rig.distance)) < 2e-3, `lowest elevation ${rig.elevation / DEG} degrees`);
  assert.ok(rig.elevation > -20 * DEG && rig.elevation < 0);
  // and the floor keeps the camera out of the slope that rises behind the bike
  let lowest = Infinity;
  for (let i = 0; i < 120; i++) {
    ride.run(1);
    lowest = Math.min(lowest, camera.position.y - floor(camera.position.x, camera.position.z));
  }
  assert.ok(lowest >= 0.05 - 1e-9, `camera ${lowest.toFixed(3)} m above the floor`);

  // a small pan moves the look point a little; a long one down stops 0.03 m above the ground under the bike
  rig.orbit(0, 60);
  ride.run(60);
  rig.pan(0, 10);
  ride.run(60);
  const lift = rig.target.y - ride.point.y;
  assert.ok(lift > 0.005 && lift < 0.2, `a pan of 10 pixels lifts the look point ${lift.toFixed(3)} m`);
  rig.pan(0, -4000);
  ride.run(90);
  const low = rig.target.y - course.gradeLine(ride.s);
  assert.ok(Math.abs(low - 0.03) < 0.02, `the look point stops ${low.toFixed(3)} m above the ground`);
  assert.ok(rig.target.distanceTo(ride.point) < 2.5 + 0.02);

  // without the reference the same two moves fail, which is what the option is for
  const blind = descent(course, 320, () => ({ groundHeight: floor }));
  blind.rig.view('rear', { instant: true });
  blind.run(60);
  blind.rig.orbit(4, 2);
  blind.run(60);
  assert.ok(blind.rig.elevation > 80 * DEG, 'a small orbit throws the view to the top');
  blind.rig.pan(0, 10);
  blind.run(60);
  assert.ok(blind.rig.target.y - blind.point.y > 10, 'a small pan lifts the look point by the depth of the descent');
});

test('trail rig: the vertical speed of the frame removes the lag of the follow point on a steady descent', () => {
  const course = createCourse({ seed: 7 });
  const fed = descent(course, 320, () => ({}));
  const unfed = descent(course, 320, () => ({}), false);
  fed.rig.view('rear', { instant: true });
  unfed.rig.view('rear', { instant: true });
  let worst = 0;
  for (let i = 0; i < 300; i++) {
    fed.run(1);
    unfed.run(1);
    if (i > 120) worst = Math.max(worst, Math.abs(fed.rig.target.y - fed.point.y));
  }
  assert.ok(worst < 0.02, `with the vertical speed the follow point is within ${worst.toFixed(4)} m`);
  const lag = unfed.rig.target.y - unfed.point.y;
  assert.ok(lag > 0.4 && lag < 0.65, `without it the follow point hangs ${lag.toFixed(2)} m above the bike`);
});

// ------------------------------------------------------------ the heading

test('trail rig: the heading of the frame turns the whole orbit about the follow point', () => {
  const point = new THREE.Vector3(12, -3, 4);
  for (const heading of [0.3, -0.7, 2.9]) {
    const plain = makeRig();
    const turned = makeRig();
    const frame = { heading, vy: 0 };
    for (const r of [plain, turned]) r.rig.view('three-quarter', { instant: true });
    plain.rig.update(0, point);
    turned.rig.update(0, point, frame);
    const moves = [(rig) => rig.orbit(40, -12), (rig) => rig.pan(30, 18), (rig) => rig.dolly(1.3), (rig) => rig.view('rear'), (rig) => rig.pan(-25, 40), (rig) => rig.view('drive')];
    for (const move of moves) {
      move(plain.rig);
      move(turned.rig);
      for (let i = 0; i < 20; i++) {
        plain.rig.update(1 / 60, point);
        turned.rig.update(1 / 60, point, frame);
        const want = turnedY(plain.camera.position.clone().sub(point), heading).add(point);
        assert.ok(turned.camera.position.distanceTo(want) < 1e-9, `heading ${heading}: the camera is ${turned.camera.position.distanceTo(want)} m off`);
        assert.ok(forward(turned.camera).distanceTo(turnedY(forward(plain.camera), heading)) < 1e-9);
        assert.ok(turned.rig.target.distanceTo(turnedY(plain.rig.target.clone().sub(point), heading).add(point)) < 1e-9);
      }
      // the azimuth itself stays the one of the view: the drive side is the drive side whichever way the trail points
      assert.ok(Math.abs(turned.rig.azimuth - plain.rig.azimuth) < 1e-12);
    }
    assert.equal(turned.rig.heading, heading);
  }
});

test('trail rig: a new heading eases in over 0.4 s along the shortest arc; a jump of the bike takes it at once', () => {
  const { rig } = makeRig();
  const point = new THREE.Vector3(0, 0.5, 0);
  const frame = { heading: 170 * DEG, vy: 0 };
  rig.update(0, point, frame);
  assert.equal(rig.heading, 170 * DEG);
  // from 170 to -170 degrees is 20 degrees further round, through 180
  frame.heading = -170 * DEG;
  let last = rig.heading;
  for (let i = 0; i < 24; i++) {
    rig.update(1 / 60, point, frame);
    assert.ok(rig.heading > last && rig.heading < 190 * DEG, `step ${i}: ${rig.heading / DEG} degrees`);
    last = rig.heading;
  }
  const left = (190 * DEG - rig.heading) / (20 * DEG);
  assert.ok(Math.abs(left - Math.exp(-1)) < 1e-9, `after 0.4 s ${(left * 100).toFixed(1)} percent of the turn is left`);
  // a respawn: the point jumps and the heading with it
  point.x += 40;
  frame.heading = 0.5;
  rig.update(1 / 60, point, frame);
  assert.equal(rig.heading, 0.5);
  // no frame: the studio again
  rig.update(1 / 60, point);
  assert.equal(rig.heading, 0);
});

// ------------------------------------------------- limits, adopt, save

test('trail rig: limits() sets the furthest distance and the highest elevation, and gives the studio values back', () => {
  const { rig } = makeRig();
  const point = new THREE.Vector3(...HOME);
  const reach = () => {
    for (let i = 0; i < 40; i++) rig.dolly(1.5);
    rig.orbit(0, 2000);
    for (let i = 0; i < 400; i++) rig.update(1 / 30, point);
    return [rig.distance, rig.elevation / DEG];
  };
  rig.update(0, point);
  let [dist, el] = reach();
  assert.ok(Math.abs(dist - 16) < 1e-6 && Math.abs(el - 88.5) < 1e-6, `studio: ${dist} m, ${el} degrees`);
  rig.limits({ maxDist: 30, maxEl: 75 });
  for (let i = 0; i < 400; i++) rig.update(1 / 30, point);
  assert.ok(Math.abs(rig.elevation / DEG - 75) < 1e-6, 'a view above the new limit comes down to it');
  [dist, el] = reach();
  assert.ok(Math.abs(dist - 30) < 1e-6 && Math.abs(el - 75) < 1e-6, `trail: ${dist} m, ${el} degrees`);
  rig.limits();
  for (let i = 0; i < 400; i++) rig.update(1 / 30, point);
  assert.ok(Math.abs(rig.distance - 16) < 1e-6, 'a distance beyond the studio limit comes back inside it');
  [dist, el] = reach();
  assert.ok(Math.abs(dist - 16) < 1e-6 && Math.abs(el - 88.5) < 1e-6);
});

test('trail rig: adopt() is continuous: the orbit starts where a placed camera stands and its look eases onto the bike', () => {
  const course = createCourse({ seed: 7 });
  const p = [0, 0, 0];
  for (const s of [30, 256, 345, 541]) {
    const ride = descent(course, s, (at) => ({ groundHeight: (x, z) => course.groundY(x, z) + 0.25, groundRef: () => course.gradeLine(at()) }));
    const { rig, camera } = ride;
    rig.limits({ maxDist: 30, maxEl: 75 });
    rig.view('three-quarter', { instant: true });
    ride.run(90);
    // a chase camera: 4.6 m back on the trail, 1.6 m up, looking at a point 2.5 m ahead of the bike
    course.toWorld(ride.s - 4.6, 0, p);
    camera.position.set(p[0], course.gradeLine(ride.s - 4.6) + 1.6, p[2]);
    course.toWorld(ride.s + 2.5, 0, p);
    camera.lookAt(p[0], course.gradeLine(ride.s + 2.5) + 0.9, p[2]);
    const placed = camera.position.clone();
    const looked = forward(camera);
    rig.adopt();
    // a frame with next to no time in it: the bike has not moved, so nothing else may
    rig.update(INSTANT, ride.point, ride.frame);
    assert.ok(camera.position.distanceTo(placed) < 1e-5, `at ${s} m the camera moves ${camera.position.distanceTo(placed)} m`);
    assert.ok(forward(camera).angleTo(looked) < 1e-5, `at ${s} m the view turns ${forward(camera).angleTo(looked) / DEG} degrees`);
    assert.ok(rig.distance > 4 && rig.distance < 6);
    // seen from behind: the azimuth of the rear view, whichever way the trail points there
    assert.ok(Math.abs(rig.azimuth / DEG + 90) < 20, `azimuth ${rig.azimuth / DEG} degrees against the heading`);
    // the next frames carry on from there with no step, and the look point settles on the bike
    let step = 0;
    let before = camera.position.clone();
    for (let i = 0; i < 180; i++) {
      ride.run(1);
      step = Math.max(step, camera.position.distanceTo(before));
      before = camera.position.clone();
    }
    assert.ok(step < (1.6 * CRUISE) / 60, `largest move in one frame ${step.toFixed(3)} m`);
    assert.ok(rig.target.distanceTo(ride.point) < 0.3, `look point ${rig.target.distanceTo(ride.point).toFixed(3)} m from the bike`);
    const off = forward(camera).angleTo(rig.target.clone().sub(camera.position));
    assert.ok(off < 1e-6, `at ${s} m the view ends ${off / DEG} degrees off the look point`);
  }
});

// angle between two orientations, roll included
const apart = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));

test('trail rig: the first frame after adopt() is the view that was taken over; then the view alone turns onto the bike, from rest', () => {
  const course = createCourse({ seed: 7 });
  const p = [0, 0, 0];
  // m back, up, ahead and up of the point looked at, roll: the chase shot wide and tall with the lag of its rail, one that looks well past the bike, one rolled like a bar camera
  const PLACED = [[6.9, 1.6, 2.5, 0.9, 0], [7.5, 1.9, 2.5, 0.9, 0], [7.5, 1.9, 9, 2.6, 0], [1.2, 1.3, 6, 0.4, 25 * DEG]];
  for (const s of [100, 256]) {
    for (const [back, up, ahead, look, roll] of PLACED) {
      for (const dt of [1 / 60, 1 / 20]) {
        const ride = descent(course, s, (at) => ({ groundHeight: (x, z) => course.groundY(x, z) + 0.25, groundRef: () => course.gradeLine(at()) }));
        const { rig, camera } = ride;
        const where = `at ${s} m, ${back} m back, frames of ${dt.toFixed(3)} s`;
        rig.limits({ maxDist: 30, maxEl: 75 });
        rig.view('three-quarter', { instant: true });
        ride.run(90);
        // the bike stands, as under a pause: the ground under it sinks no more, and the follow point and the heading settle on it
        ride.frame.vy = 0;
        for (let i = 0; i < 300; i++) rig.update(1 / 60, ride.point, ride.frame);
        course.toWorld(ride.s - back, 0, p);
        camera.position.set(p[0], course.gradeLine(ride.s - back) + up, p[2]);
        course.toWorld(ride.s + ahead, 0, p);
        camera.lookAt(p[0], course.gradeLine(ride.s + ahead) + look, p[2]);
        if (roll) camera.rotateZ(roll);
        const placed = camera.position.clone();
        const held = camera.quaternion.clone();
        const onBike = () => forward(camera).angleTo(ride.point.clone().sub(camera.position));
        const offset = onBike();
        assert.ok(offset > 2 * DEG, `${where}: the placed camera looks ${offset / DEG} degrees past the bike`);
        rig.adopt();
        // a command that asks for nothing, as a finger that has not moved yet; it makes the rig quick
        rig.orbit(0, 0);
        rig.update(dt, ride.point, ride.frame);
        // the limits of the interaction test: 5 mm and 0.05 degrees
        assert.ok(camera.position.distanceTo(placed) < 0.005, `${where}: the first frame moves the camera ${camera.position.distanceTo(placed) * 1000} mm`);
        assert.ok(apart(camera.quaternion, held) < 0.05 * DEG, `${where}: the first frame turns the view ${apart(camera.quaternion, held) / DEG} degrees`);
        let most = 0;
        let second = 0;
        for (let i = 0; i < Math.ceil(1.2 / dt); i++) {
          const before = camera.quaternion.clone();
          rig.update(dt, ride.point, ride.frame);
          const turned = apart(camera.quaternion, before);
          if (i === 0) second = turned;
          most = Math.max(most, turned);
          assert.ok(camera.position.distanceTo(placed) < 0.005, `${where}: the camera moves ${camera.position.distanceTo(placed) * 1000} mm while its view turns`);
        }
        const whole = apart(held, camera.quaternion);
        // starts gently, never quicker than the ease's peak of 1.5 times the mean rate over 0.8 s
        assert.ok(second < 0.2 * most + 1e-9, `${where}: the second frame turns ${second / DEG} of at most ${most / DEG} degrees a frame`);
        assert.ok(most < ((1.5 * whole) / 0.8) * dt * 1.02 + 1e-9, `${where}: ${most / DEG} degrees in one frame of ${whole / DEG} in all`);
        assert.ok(onBike() < 1e-6, `${where}: the view ends ${onBike() / DEG} degrees off the bike`);
        const level = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y;
        assert.ok(Math.abs(level) < 1e-6, `${where}: the view ends rolled, its right side ${level} up`);
      }
    }
  }
});

test('trail rig: while the trail stands the rig keeps its lag behind the bike: nothing drifts, a view taken over two frames into a pause starts where it was, and the ride goes on from there', () => {
  const course = createCourse({ seed: 7 });
  const p = [0, 0, 0];
  for (const s of [100, 256]) {
    const ride = descent(course, s, (at) => ({ groundHeight: (x, z) => course.groundY(x, z) + 0.25, groundRef: () => course.gradeLine(at()) }));
    const { rig, camera } = ride;
    const where = `at ${s} m`;
    rig.limits({ maxDist: 30, maxEl: 75 });
    rig.view('three-quarter', { instant: true });
    ride.run(180);
    const lag = rig.target.clone().sub(ride.point);
    assert.ok(lag.length() > 0.01, `${where}: the follow point is ${lag.length()} m from the riding bike`);
    // the chase shot as the scene places it after every frame of the rig, a little behind its rail
    const shot = () => {
      course.toWorld(ride.s - 6.9, 0, p);
      camera.position.set(p[0], course.gradeLine(ride.s - 6.9) + 1.6, p[2]);
      course.toWorld(ride.s + 2.5, 0, p);
      camera.lookAt(p[0], course.gradeLine(ride.s + 2.5) + 0.9, p[2]);
      rig.adopt();
    };
    // the pause falls between two frames: the bike stands where it was, the rig still behind it
    ride.frame.vy = 0;
    ride.frame.still = true;
    for (let i = 0; i < 2; i++) {
      rig.update(1 / 60, ride.point, ride.frame);
      shot();
    }
    assert.ok(rig.target.clone().sub(ride.point).distanceTo(lag) < 1e-9, `${where}: the lag of the follow point changes by ${rig.target.clone().sub(ride.point).distanceTo(lag)} m under a pause`);
    const placed = camera.position.clone();
    const held = camera.quaternion.clone();
    rig.orbit(0, 0);
    rig.update(1 / 60, ride.point, ride.frame);
    assert.ok(camera.position.distanceTo(placed) < 0.005, `${where}: two frames into a pause the first frame moves the camera ${camera.position.distanceTo(placed) * 1000} mm`);
    assert.ok(apart(camera.quaternion, held) < 0.05 * DEG, `${where}: two frames into a pause the first frame turns the view ${apart(camera.quaternion, held) / DEG} degrees`);
    // the view turns onto the bike and then nothing moves, however long the pause
    for (let i = 0; i < 120; i++) rig.update(1 / 60, ride.point, ride.frame);
    assert.ok(camera.position.distanceTo(placed) < 0.005, `${where}: the camera drifts ${camera.position.distanceTo(placed) * 1000} mm in two seconds of a pause`);
    const stood = camera.position.clone();
    const looked = camera.quaternion.clone();
    for (let i = 0; i < 120; i++) rig.update(1 / 60, ride.point, ride.frame);
    assert.ok(camera.position.distanceTo(stood) < 1e-9 && apart(camera.quaternion, looked) < 1e-6, `${where}: a settled view moves ${camera.position.distanceTo(stood)} m under a pause`);

    // another part chosen under the pause: the view glides to it, and the lag behind the bike is kept
    const part = ride.point.clone().add(new THREE.Vector3(0.3, 0.2, 0.1));
    const from = rig.target.clone();
    rig.retarget();
    rig.frame(0.3);
    rig.update(1 / 60, part, ride.frame);
    assert.ok(rig.target.distanceTo(from) < 0.5 * part.distanceTo(ride.point), `${where}: the look point jumps ${rig.target.distanceTo(from)} m to a part chosen under a pause`);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, part, ride.frame);
    assert.ok(rig.target.distanceTo(part.clone().add(lag)) < 1e-3, `${where}: the look point ends ${rig.target.distanceTo(part.clone().add(lag))} m from the part chosen`);
    rig.retarget();
    rig.update(1 / 60, ride.point, ride.frame);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, ride.point, ride.frame);

    // resumed, the rig rides on at the speed it had: no lurch on the first frame
    ride.frame.still = false;
    const before = camera.position.clone();
    ride.run(1);
    const step = camera.position.distanceTo(before);
    assert.ok(step > 0.5 * (CRUISE / 60) && step < 1.5 * (CRUISE / 60), `${where}: the first frame after the pause moves the camera ${step} m, the bike ${CRUISE / 60} m`);
  }
});

test('trail rig: adopt() keeps the place of a camera that looks far from the bike, and of one that looks away from it', () => {
  const { rig, camera } = makeRig();
  const point = new THREE.Vector3(3, 1, -2);
  rig.update(0, point);
  for (const [from, at] of [[[9, 3, 4], [3, 9, -2]], [[4, 1.5, -2], [30, 1, -2]], [[3, 1, 8], [3, 1, -2]]]) {
    camera.position.set(...from);
    camera.lookAt(...at);
    const placed = camera.position.clone();
    rig.adopt();
    rig.update(INSTANT, point);
    assert.ok(camera.position.distanceTo(placed) < 1e-5, `the camera moves ${camera.position.distanceTo(placed)} m`);
    // the look point starts within the pan limit of the bike
    assert.ok(rig.target.distanceTo(point) <= 2.5 + 1e-9);
    for (let i = 0; i < 240; i++) rig.update(1 / 60, point);
    assert.ok(rig.target.distanceTo(point) < 1e-3);
  }
});

test('trail rig: save() and restore() give the view back to the bit after another camera had it', () => {
  const { rig, camera } = makeRig({ groundHeight: () => 0 });
  const point = new THREE.Vector3(...HOME);
  rig.view('three-quarter', { instant: true });
  rig.orbit(25, -8);
  rig.pan(12, 9);
  for (let i = 0; i < 7; i++) rig.update(1 / 60, point);
  const kept = rig.save();
  // the view as the next frame would have drawn it, the bike standing still
  rig.update(1 / 60, point);
  const position = camera.position.toArray();
  const quaternion = camera.quaternion.toArray();

  const far = new THREE.Vector3(300, -40, 12);
  const frame = { heading: 0.6, vy: -0.9 };
  rig.restore(kept);
  rig.limits({ maxDist: 30, maxEl: 75 });
  rig.view('top');
  rig.dolly(8);
  for (let i = 0; i < 90; i++) rig.update(1 / 60, far, frame);
  camera.position.set(280, -30, 20);
  camera.lookAt(far);
  rig.adopt();
  for (let i = 0; i < 30; i++) rig.update(1 / 60, far, frame);

  rig.limits();
  rig.restore(kept);
  rig.update(1 / 60, point);
  assert.deepStrictEqual(camera.position.toArray(), position);
  assert.deepStrictEqual(camera.quaternion.toArray(), quaternion);
  assert.equal(rig.heading, 0);
});

// Position and quaternion of the camera on every sixth frame of drive(), then the view offset, azimuth, elevation and
// distance at the end, recorded from camera.js as it was before it knew of scenes (commit 8f98d0f).
const RECORDED = [
  3.0030328964386643, 1.7514699637018754, 3.343132285507157, -0.131590752181501, 0.3223997475580458, 0.04531032962964804, 0.9363168538180159,
  3.044324661090714, 1.5108093243315137, 3.5123485157013503, -0.1058382871469806, 0.30281116972093164, 0.033858760290369196, 0.9465501765979624,
  1.9087123238015464, 0.16870500613723685, 4.308300846296954, 0.04116693946965565, 0.10804924584537974, -0.004478137604508927, 0.993282734094649,
  1.1095612473022376, 0.39265703846047384, 4.4384583924906345, 0.016138689601188187, -0.004551434675324062, 7.346452050416783e-05, 0.9998594009876174,
  -0.32822622962150216, 1.6875552128228175, 3.8394904433797796, -0.12826599777621206, -0.2299400873845576, -0.030587608820610273, 0.9642301531349724,
  -0.3788393761074482, 1.8750796103604028, 3.616175588392438, -0.15189432318710738, -0.26404694159924624, -0.042149756557882286, 0.9515412367510544,
  -0.3179114988351044, 1.9810778131632403, 3.810370445155767, -0.1562904533673518, -0.27043028631675503, -0.04454062603381067, 0.9489240681220925,
  -1.4003270602277778, 2.9133588160018284, 6.112084921121119, -0.15712138421120894, -0.27163829377800897, -0.04500135735938334, 0.9484199416992132,
  4.087369066566002, 2.343781689068401, 6.77022203418401, -0.1314337345723319, 0.0815590778884101, 0.01085085940329964, 0.9879046254981154,
  7.3286873521231275, 1.7123555253123914, 4.004389273999667, -0.09658480375774021, 0.3803395238047296, 0.03997626906611223, 0.9189206278164747,
  8.115509701835164, 1.2207233193686382, 0.6453987584441343, -0.057828973924993504, 0.6508208048402796, 0.049824032970434425, 0.7553844421884754,
  8.513709441182108, 1.2671211813388057, 0.08714460429324908, -0.050778311884122775, 0.6961562253546764, 0.04948292603111541, 0.7143805099339755,
  8.742118878832974, 1.2775497945400074, 0.032355542552985464, -0.05013595099297725, 0.7002404668583457, 0.04941701692906607, 0.7104277819946713,
  9.331141231358123, 1.2032095941845613, -0.03141301122382999, -0.04946610395557164, 0.704491573098614, 0.04934190208270323, 0.7062648969695137,
  9.43904864964296, 0.30704076731852964, -1.381436512419794, 0.021575599287744888, 0.8137602539010113, -0.030270760264576764, 0.5800107100384794,
  8.310782083906517, 0.1616926299720357, -3.5240020201196174, 0.013965709652717337, 0.9615111701318797, -0.0497595509851146, 0.2698614751150655,
  7.236602678128666, 0.07732892195582983, -4.0622110351454115, 0.005086212157945277, 0.994658394424656, -0.060719339015122685, 0.08331848964075537,
  6.365548834380382, 1.6344397935873338, -4.4267581331076435, 0.0011413292808407816, 0.9978296644319323, -0.06333504325479067, 0.01798139157695378,
  6.6705347715825205, 1.9057944969386573, -2.4261245082231904, 0.0011122669638910707, 0.997837996073625, -0.06333239152592597, 0.017524401204613026,
  7.296407121716113, 1.7737257628870673, -1.4523980566308832, 0.0011072205256364392, 0.9978394215455655, -0.06333192969068611, 0.01744504382260948,
  8.226310835001067, 1.1791173340270709, -1.2147845862631148, 0.0011064441304966476, 0.9978396402963969, -0.06333185860093138, 0.017432834557086538,
  9.308739292491918, 0.5599328041547496, -0.9608189723789159, 0.0011056314094632842, 0.9978398691226492, -0.06333178417465297, 0.01742005401070447,
  10.17266163599784, 0.4563348219384193, -0.899937308611827, 0.0011054899443585361, 0.9978399089362907, -0.06333177121866582, 0.017417829379823006,
  10.568391750611317, 0.3460318996776298, -1.6478895027932163, 0.0011054767956440983, 0.9978399126365861, -0.06333177001443324, 0.017417622607672066,
  11.38419847700733, 0.1809161008304515, -2.829534908159606, 0.001105463278528558, 0.9978399164405122, -0.06333176877645753, 0.017417410042162594,
  0.20744445067392675, 0.1574121399153322, -2.9501413622179333, 0.0011054618903526398, 0.9978399168311638, -0.06333176864932019, 0.017417388212185036,
  1.7586181028456658, 0.936527252524671, -2.6807782659282595, -0.016250312231964995, 0.9654353423514398, 0.06210531473230427, 0.25261325573517185,
  2.5911826318911784, 2.7009023228370346, 0.2820292017791057, -0.271441743399071, 0.6240652905178933, 0.2453589535037764, 0.6904063130119987,
  0.36930196442288765, 9.998580304358569, 0.438437960552726, -0.6920273535981627, 0.004894831369876847, 0.00469267410861767, 0.7218394290335588,
  0.41387643449385636, 15.286103929121449, 0.5665529715706463, -0.6941622105430088, 0.0009263114313651226, 0.0008932964681847992, 0.719817455625102,
  0.48879501441917267, 16.524771082647256, 0.5730149414216844, -0.6946550163747899, 6.26709264336018e-06, 6.052004544591187e-06, 0.7193430392722496,
  -3.084593114786748, 9.978924942960102, 5.0905630385693845, -0.4510608434276766, -0.2678773104222742, -0.14400234243563886, 0.8390763895261806,
  -5.139989318354689, 5.219997736245776, 3.367272085723357, -0.2619724361137849, -0.4729964864737048, -0.14969003920447785, 0.8277908302603388,
  -3.9737259203221216, 1.594688001261714, 0.4002802449519489, -0.08188132846333628, -0.6694391370599068, -0.07462232600291621, 0.7345598670520198,
  -6.332505718037128, 2.188461812102429, 6.465807652472112, -0.07788764720750566, -0.3999991925709429, -0.034140157977461484, 0.9125615650290927,
  -1.1101043547120724, 1.8269167491639964, 14.838797557729686, -0.042929249113825584, -0.06385950103375726, -0.0027496030780200325, 0.9970313352052462,
  -1.092213021836286, 0.4130330765480156, 15.651831370223022, 0.0038285405862772143, -0.061305642995115706, 0.00023515519305975546, 0.9981116696622527,
  -1.566711717927293, 0.06845087260050153, 15.747682893117078, 0.014715691461364177, -0.07796596981656442, 0.0011509524037289587, 0.9968467441306818,
  -1.5326974199454848, 0.06517991724223665, 15.751433691346287, 0.014772036229238788, -0.07805223006950959, 0.0011566463516154782, 0.9968391537735842,
  -1.458910084059131, 0.07181132080974412, 15.763364371495193, 0.014789674867605197, -0.07807923379111144, 0.0011584308586625066, 0.9968367754080149,
  -139.93490565716252, 23.9999985884682, -0.15633480986716014, -0.02967103578820067, 15.99999805469048,
];

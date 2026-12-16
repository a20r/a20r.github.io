// The trail cameras: the director's table and how long its shots last, where each camera stands and looks,
// that no camera is ever in the ground or in a tree, and the cameras module that places them, cuts between them
// and hands the camera to the orbit rig and back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { createCourse } from '../src/trail/course.js';
import { CAMERAS, MASKS, G, WHEELBASE } from '../src/trail/course-data.js';
import { buildScatter, eachCollider, pushOut, RECORD } from '../src/trail/scatter.js';
import { SHOTS, DIRECTOR, MOTION, directorShot, directorRow, withoutDrone, evaluate, eyeView, rush, shake } from '../src/trail/shots.js';

// cameras.js and the rig import three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);
const { createCameraRig } = await import('../src/app/camera.js');
const { createCameras, CAMERA_NAMES } = await import('../src/trail/cameras.js');

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const DEG = Math.PI / 180;
const WIDE = 16 / 9;
const TALL = 9 / 19.5;
const MIN_SHOT = 2.5; // s, the shortest shot the plan allows at cruise 9
const CLEARANCE = 0.3; // m, the least height of a camera above the ground
const RAIL_CLEAR = 0.5; // m, the least distance from the chase rail to a trunk
const LENS_CLEAR = 0.05; // m kept between a camera and a collider: the near plane
const PUSH_CLEAR = 0.25; // m the scenery keeps a camera from a collider when it pushes it out
// measured with the real rider: top speed 9.71 m/s at cruise 9 and 7.57 m/s at cruise 7, and 0.88 m/s^2 over the first 4 m
const OVERSHOOT = 1.1;
const ACCEL = 1.2; // m/s^2, more than the bike gains from rest
// points of the settled bike: m ahead of the axle midpoint, above the ground, to the right
const GRIP = [0.2, 1.01, 0.35];
const TYRE_TOP = [0.59, 0.75, 0];
// the middle of the bike and its rider, which the shots frame
const MIDDLE = [0, 0.9, 0];

const course = createCourse();
const scatter = buildScatter(course);
// a second draw of the forest on the same course, so no check leans on where one seed happens to plant
const SCATTERS = [['seed 7', scatter], ['seed 3', buildScatter(course, { seed: 3 })]];
const FIXED = CAMERAS.map((c) => c.id);
const RAILS = Object.keys(SHOTS).filter((id) => SHOTS[id].kind === 'rail');
// cameras the owner can hold anywhere on the course, all inside the cleared corridor
const ANYWHERE = [...RAILS, 'bar', 'wheel'];

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const fmt = (v) => `[${Array.from(v, (x) => x.toFixed(2)).join(', ')}]`;

// The pose the bike has at s and speed v: the lean a bend asks for, capped as the pose module caps it.
function poseAt(s, v = 7, lean = null) {
  return {
    sRef: s, speed: v, heading: course.heading(s), slope: course.slope(s),
    lean: lean === null ? clamp(-Math.atan((v * v * course.curvature(s)) / G), -32 * DEG, 32 * DEG) : lean,
    steer: 0, place: null, matrix: null,
  };
}

// A point of the bike in world space: ahead of sRef, above the tread and to the right, leaning with the bike about the ground line.
function bikePoint(pose, [ahead, up, right]) {
  const [X, Z] = course.position(pose.sRef);
  const psi = course.heading(pose.sRef);
  const r = right * Math.cos(pose.lean) + up * Math.sin(pose.lean);
  const h = up * Math.cos(pose.lean) - right * Math.sin(pose.lean);
  return [X + ahead * Math.cos(psi) + r * Math.sin(psi), course.macro(pose.sRef) + ahead * Math.tan(course.slope(pose.sRef)) + h, Z - ahead * Math.sin(psi) + r * Math.cos(psi)];
}

// Where a pinhole camera sees a point: x and y from -1 to 1 across the picture, depth in m along the view.
function project(view, aspect, point) {
  const { position: p, target: q, up } = view;
  let zx = p[0] - q[0], zy = p[1] - q[1], zz = p[2] - q[2];
  const zl = Math.hypot(zx, zy, zz);
  zx /= zl; zy /= zl; zz /= zl;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  const xl = Math.hypot(xx, xy, xz);
  xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const vx = point[0] - p[0], vy = point[1] - p[1], vz = point[2] - p[2];
  const depth = -(vx * zx + vy * zy + vz * zz);
  const half = Math.tan((view.fov * DEG) / 2);
  return { x: (vx * xx + vy * xy + vz * xz) / (depth * half * aspect), y: (vx * yx + vy * yy + vz * yz) / (depth * half), depth };
}

// the height of the camera rail: the grade line with every step spread over 3 m to either side
function railY(s) {
  let y = course.gradeLine(s);
  for (const st of course.steps) {
    const q = clamp((s - st.s + 3) / 6, 0, 1);
    y -= st.h * q * q * (3 - 2 * q);
  }
  return y;
}

// Seconds the bike needs from a to b at cruise, at the least: the schedule with the rider's overshoot, and no faster than ACCEL from rest at 0 m allows.
function rideTime(a, b, cruise) {
  const ds = 0.05;
  let time = 0;
  for (let s = a; s < b - 1e-9; s += ds) {
    const scheduled = ds / (OVERSHOOT * Math.min(cruise, course.speedLimit(s + ds / 2)));
    const fromRest = Math.sqrt((2 * (s + ds)) / ACCEL) - Math.sqrt((2 * s) / ACCEL);
    time += Math.max(scheduled, fromRest);
  }
  return time;
}

// A grid over [X, Z, r] colliders, built here so the checks do not lean on the scatter's own grid.
function gridOf(colliders) {
  const cell = 4;
  const cells = new Map();
  let widest = 0;
  for (let i = 0; i < colliders.length; i += 3) {
    const key = `${Math.floor(colliders[i] / cell)},${Math.floor(colliders[i + 1] / cell)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
    widest = Math.max(widest, colliders[i + 2]);
  }
  // the least distance from (x, z) to the surface of any collider within reach of it; Infinity when there is none
  const gap = (x, z, reach) => {
    let least = Infinity;
    const r = reach + widest;
    for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) {
      for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) {
        for (const o of cells.get(`${i},${j}`) || []) least = Math.min(least, Math.hypot(colliders[o] - x, colliders[o + 1] - z) - colliders[o + 2]);
      }
    }
    return least;
  };
  return { gap, widest, count: colliders.length / 3 };
}

// Every position the cameras take on a run and when held by name: fn(id, out, pose, aspect).
// The director's rows are swept over their own span and 2 m more, since a cut waits while the bike is in the air.
function eachCameraPosition(fn) {
  const out = evaluate('chase', poseAt(0), course, WIDE, 0);
  for (const row of DIRECTOR) {
    const from = Math.max(row.from, 0);
    const to = Math.min(row.to, course.finish) + 2;
    const kind = SHOTS[row.shot].kind;
    // the opening is ridden from rest; every other shot at any speed up to the fastest measured
    const speeds = kind === 'pass' ? [0, 2.5, 5] : [0, 5, 9.7];
    for (const id of new Set([row.shot, withoutDrone(row.shot)])) {
      for (let s = from; s <= to; s += 0.25) {
        for (const v of speeds) {
          for (const aspect of [WIDE, TALL]) {
            const pose = poseAt(s, v);
            fn(id, evaluate(id, pose, course, aspect, 0.4, out), pose, aspect);
          }
        }
      }
    }
  }
  for (const id of ANYWHERE) {
    for (let s = 0; s <= course.length; s += 0.25) {
      for (const v of [0, 9.7]) {
        for (const aspect of [WIDE, TALL]) {
          const pose = poseAt(s, v);
          fn(id, evaluate(id, pose, course, aspect, 0.4, out), pose, aspect);
        }
      }
    }
  }
}

// -------------------------------------------------------------- director

test('trail shots: the director table rises along the course, names known shots and takes the locked-off cuts from the course data', () => {
  assert.equal(DIRECTOR[0].from, -Infinity, 'the first shot is on from the start');
  assert.equal(DIRECTOR[0].shot, 'opening');
  assert.equal(DIRECTOR[DIRECTOR.length - 1].to, Infinity, 'the last shot holds to the end');
  for (let i = 0; i < DIRECTOR.length; i++) {
    const row = DIRECTOR[i];
    assert.ok(SHOTS[row.shot], `row ${i} names a shot: ${row.shot}`);
    assert.ok(row.to > row.from);
    if (i > 0) {
      assert.equal(row.from, DIRECTOR[i - 1].to, 'rows meet');
      assert.notEqual(row.shot, DIRECTOR[i - 1].shot, 'a cut changes the shot');
    }
  }
  for (const c of CAMERAS) {
    const rows = DIRECTOR.filter((row) => row.shot === c.id);
    assert.equal(rows.length, 1, `${c.id} is used once`);
    assert.equal(rows[0].from, c.from, `${c.id} is cut to where the course data says`);
    assert.ok(c.s > rows[0].from - 60 && c.s < rows[0].to + 60, `${c.id} stands near its shot`);
    assert.equal(SHOTS[c.id].kind, 'fixed');
    assert.equal(SHOTS[c.id].fov, c.fov);
  }
  // the plan's sequence: twenty shots, the chase between the set pieces
  assert.equal(DIRECTOR.length, 20);
  assert.deepEqual(DIRECTOR.map((row) => row.shot), [
    'opening', 'chase', 'side', 'chaseLow', 'wall', 'bar', 'drone', 'berm3', 'chase', 'wheel', 'chase', 'bar', 'brook', 'chase', 'chaseHigh', 'ledge',
    'chase', 'sideUphill', 'chase', 'field',
  ]);
});

test('trail shots: directorShot gives the row of a position, and the fallback where the drone is off', () => {
  for (const row of DIRECTOR) {
    const inside = [Math.max(row.from, course.sMin), Math.min(row.to, course.sMax) - 1e-6, (Math.max(row.from, -10) + Math.min(row.to, 730)) / 2];
    for (const s of inside) {
      assert.equal(directorShot(s), row.shot, `at ${s} m`);
      assert.equal(directorRow(s), row);
    }
  }
  assert.equal(directorShot(NaN), 'opening');
  assert.equal(directorShot(228), 'drone');
  assert.equal(directorShot(228, false), 'chaseOver');
  assert.equal(directorShot(300, false), 'chase');
  assert.equal(withoutDrone('drone'), 'chaseOver');
  assert.equal(withoutDrone('bar'), 'bar');
  assert.equal(withoutDrone('nothing'), 'nothing');
  assert.equal(SHOTS.chaseOver.kind, 'rail');
});

test('trail shots: every director shot lasts 2.5 s or more at cruise 9', () => {
  const lines = [];
  for (const row of DIRECTOR) {
    // the first shot starts with the bike at rest at 0 m; the last one holds until the bike has stopped
    const a = Math.max(row.from, 0);
    const b = Math.min(row.to, course.finish);
    for (const cruise of [7, 9]) {
      const time = rideTime(a, b, cruise);
      assert.ok(time >= MIN_SHOT, `${row.shot} from ${a} to ${b} m lasts ${time.toFixed(2)} s at cruise ${cruise}`);
      if (cruise === 9) lines.push(`${row.shot} ${time.toFixed(2)}`);
    }
  }
  // no shot outside the finish straight is so long that the picture goes stale: 56 m is the longest stretch the plan gives one shot
  for (const row of DIRECTOR.slice(1, -1)) assert.ok(row.to - row.from <= 62, `${row.shot} runs ${row.to - row.from} m`);
  assert.equal(lines.length, DIRECTOR.length);
});

// --------------------------------------------------------- the cameras

test('trail shots: evaluate fills position, target, up, subject, lens and span for every shot, and does not depend on the clock', () => {
  const ids = [...Object.keys(SHOTS), 'director'];
  for (const id of ids) {
    for (const aspect of [WIDE, TALL, 1]) {
      for (const s of [0.2, 3, 60, 122, 228, 256, 326, 435, 508, 541, 620, 700, 716]) {
        const pose = poseAt(s, 6.5);
        const out = { position: [0, 0, 0], target: [0, 0, 0], fov: 0 };
        assert.equal(evaluate(id, pose, course, aspect, 0.5, out), out, 'the out object is returned');
        for (const key of ['position', 'target', 'up', 'subject']) {
          assert.ok(Array.isArray(out[key]) && out[key].length === 3 && out[key].every(Number.isFinite), `${id} at ${s}: ${key}`);
        }
        assert.ok(out.fov >= 30 && out.fov <= 95, `${id} lens ${out.fov}`);
        assert.ok(Math.abs(Math.hypot(...out.up) - 1) < 1e-9, 'up has length 1');
        assert.ok(Math.hypot(out.position[0] - out.target[0], out.position[1] - out.target[1], out.position[2] - out.target[2]) > 0.5, 'the target is away from the camera');
        if (id === 'director') {
          const row = directorRow(s);
          assert.deepEqual([out.shot, out.from, out.to], [row.shot, row.from, row.to]);
        } else {
          assert.deepEqual([out.shot, out.from, out.to], [id, -Infinity, Infinity]);
        }
        const again = evaluate(id, pose, course, aspect, 17.3);
        assert.deepEqual(again.position, out.position, 'the clock moves nothing');
        assert.deepEqual(again.target, out.target);
        assert.equal(again.fov, out.fov);
      }
    }
  }
  const pose = poseAt(100);
  assert.deepEqual(evaluate('nothing', pose, course, WIDE, 0).position, evaluate('chase', pose, course, WIDE, 0).position, 'an unknown id is the chase');
  assert.equal(evaluate('nothing', pose, course, WIDE, 0).shot, 'chase');
  // a pose that is not finite still gives a camera
  const broken = evaluate('chase', { sRef: NaN, speed: NaN, heading: NaN, slope: NaN, lean: NaN }, course, NaN, 0);
  assert.ok(broken.position.every(Number.isFinite) && broken.target.every(Number.isFinite) && Number.isFinite(broken.fov));
});

test('trail shots: the chase rides the centre line 2.7 m and 0.2 s behind, 1.95 m up, toward the outside of a bend', () => {
  const near = [0, 0];
  const C = SHOTS.chase;
  // close enough that bike and rider are the subject, high enough that the trail ahead reads over the rider's shoulders
  assert.deepEqual([C.back, C.lag, C.up, C.ahead, C.look, C.fov], [2.7, 0.2, 1.95, 3.5, 1.1, 60]);
  for (const v of [0, 5, 7, 9]) {
    for (let s = 10; s <= 700; s += 3.7) {
      const out = evaluate('chase', poseAt(s, v), course, WIDE, 0);
      course.fromWorld(out.position[0], out.position[2], near);
      const at = s - C.back - C.lag * v;
      assert.ok(Math.abs(near[0] - at) < 0.02, `station ${near[0].toFixed(2)} for ${at.toFixed(2)} at ${v} m/s`);
      assert.ok(Math.abs(near[1]) <= 0.25 + 1e-6, `${near[1].toFixed(3)} m off the centre line at ${s}`);
      // kappa is positive in a left bend, whose outside is the right: d and kappa share their sign
      const kappa = course.curvature(at);
      if (Math.abs(kappa) > 1 / 14) assert.ok(Math.abs(near[1] - 0.25 * Math.sign(kappa)) < 1e-3, `fully outside in a tight bend at ${s}: ${near[1].toFixed(3)}`);
      if (Math.abs(kappa) < 1e-4) assert.ok(Math.abs(near[1]) < 0.01, 'on the centre line on a straight');
      assert.ok(Math.abs(out.position[1] - (railY(at) + C.up)) < 1e-9, '1.95 m above the rail');
      const [X, Z] = course.position(s + C.ahead);
      assert.ok(Math.hypot(out.target[0] - X, out.target[2] - Z) < 1e-9 && Math.abs(out.target[1] - (railY(s + C.ahead) + C.look)) < 1e-9, 'looks 3.5 m ahead of the bike, 1.1 m up');
      assert.equal(out.fov, C.fov);
    }
  }
  const tall = evaluate('chase', poseAt(100, 0), course, TALL, 0);
  const wide = evaluate('chase', poseAt(100, 0), course, WIDE, 0);
  assert.deepEqual([C.portrait.back, C.portrait.up, C.portrait.fov], [3.3, 2.2, 75]);
  assert.equal(tall.fov, 75);
  assert.ok(Math.abs(course.fromWorld(tall.position[0], tall.position[2])[0] - (100 - 3.3)) < 0.02, 'portrait stands 3.3 m back');
  assert.ok(Math.abs(tall.position[1] - wide.position[1] - (railY(100 - 3.3) + 2.2 - railY(100 - 2.7) - 1.95)) < 1e-9, 'and 2.2 m up');
  // the rail does not drop with the ledge: across the 0.3 m step it moves by less than a tenth of that per metre
  for (let s = 530; s < 560; s += 0.05) assert.ok(Math.abs(railY(s + 0.05) - railY(s)) < 0.02);
  // the other rail cameras
  for (const [id, back, up, fov] of [['chaseHigh', 4.2, 2.0, 50], ['chaseOver', 6, 3.2, 55], ['chaseLow', 3.1, 0.85, 60]]) {
    const out = evaluate(id, poseAt(505, 0), course, WIDE, 0);
    assert.ok(Math.abs(course.fromWorld(out.position[0], out.position[2])[0] - (505 - back)) < 0.02, `${id} stands ${back} m back`);
    assert.ok(Math.abs(out.position[1] - railY(505 - back) - up) < 1e-9, `${id} is ${up} m up`);
    assert.equal(out.fov, fov);
  }
});

test('trail shots: the opening leads the bike, ahead and to the right of it inside the cleared corridor, and looks back at bike and rider as it rises', () => {
  const { ahead, right, up, rise, until } = SHOTS.opening;
  assert.deepEqual([ahead, up, rise, SHOTS.opening.fov, SHOTS.opening.portrait.fov], [3.2, 0.55, 1.0, 40, 52], 'the first picture of the plan');
  // push-out starts 0.25 m from a trunk, and no trunk surface is nearer the centre line than the corridor mask
  assert.ok(right > 0.5 && right <= MASKS.corridor - 0.25 + 1e-9, `${right} m to the right`);
  const rest = poseAt(0, 0);
  const start = evaluate('opening', rest, course, WIDE, 0);
  const local = course.fromWorld(start.position[0], start.position[2]);
  assert.ok(Math.abs(local[0] - ahead) < 1e-6 && Math.abs(local[1] - right) < 1e-6, `ahead and to the right: ${fmt(local)}`);
  assert.ok(Math.abs(start.position[1] - (railY(ahead) + up)) < 1e-9, '0.55 m above the trail');
  assert.equal(start.fov, 40);
  assert.equal(evaluate('opening', rest, course, TALL, 0).fov, 52);
  const seen = project(start, WIDE, bikePoint(rest, MIDDLE));
  assert.ok(Math.abs(seen.x) < 0.05 && Math.abs(seen.y) < 0.05 && seen.depth > 3, 'it looks back at the bike and its rider');
  // the sun stands ahead and to the right, so the camera has it behind; on the ground, since the camera looks up at the rider
  const sun = [0.72, 0.604];
  const view = [start.target[0] - start.position[0], start.target[2] - start.position[2]];
  assert.ok(view[0] * sun[0] + view[1] * sun[1] < -0.85 * Math.hypot(...view) * Math.hypot(...sun), 'the opening is front lit');

  // the speed the bike has from rest: 0.9 m/s^2 at first, measured 4.4 m/s at 8.4 m
  const speedAt = (s) => Math.sqrt(2 * 1.1 * Math.max(s, 0));
  // the top of the helmet and the ground under the tyres, either end of the bike: the whole rider and bike stay in the picture
  const ends = [[0, 1.85, 0], [0.6, 0, 0], [-0.6, 0, 0]];
  for (const aspect of [WIDE, TALL]) {
    let last = null;
    for (let s = 0; s <= until + 1e-9; s += 0.05) {
      const pose = poseAt(s, speedAt(s));
      const out = evaluate('opening', pose, course, aspect, 0);
      const d = course.fromWorld(out.position[0], out.position[2]);
      assert.ok(Math.abs(d[0] - s - ahead) < 0.02, `it keeps ${ahead} m ahead of the bike: ${(d[0] - s).toFixed(3)} at ${s.toFixed(2)}`);
      assert.ok(Math.abs(d[1] - right) < 1e-3, `inside the corridor, at its edge: ${d[1].toFixed(3)} at ${s.toFixed(2)}`);
      const height = out.position[1] - railY(d[0]);
      assert.ok(height >= up - 1e-9 && height <= rise + 1e-9, `${height.toFixed(3)} m up at ${s.toFixed(2)}`);
      assert.equal(out.fov, aspect > 1 ? 40 : 52);
      const middle = project(out, aspect, bikePoint(pose, MIDDLE));
      if (aspect > 1) assert.ok(Math.abs(middle.x) < 1e-6 && Math.abs(middle.y) < 1e-6, 'bike and rider dead centre');
      else assert.ok(Math.abs(middle.x) < 1e-6 && Math.abs((middle.y + 1) / 2 - SHOTS.opening.portrait.frame) < 1e-6, 'in portrait low in the picture, where the frame says');
      for (const end of ends) {
        const at = project(out, aspect, bikePoint(pose, end));
        assert.ok(at.depth > 2 && Math.abs(at.x) < 1 && Math.abs(at.y) < 1, `${fmt(end)} in the picture at ${at.x.toFixed(2)}, ${at.y.toFixed(2)} at ${s.toFixed(2)}`);
      }
      if (last) {
        assert.ok(height >= last.height - 1e-9, 'it never sinks');
        // the bike covers 0.05 m between samples: the camera never moves more than twice that
        assert.ok(Math.hypot(out.position[0] - last.position[0], out.position[1] - last.position[1], out.position[2] - last.position[2]) < 0.1, `no jump at ${s.toFixed(2)}`);
      }
      last = { position: [...out.position], height };
    }
  }
  assert.equal(directorRow(until - 0.01).shot, 'opening');
  assert.equal(directorRow(until - 0.01).to, until, 'the move is complete where the table cuts');
  assert.equal(directorRow(until).shot, SHOTS.opening.then);
});

test('trail shots: with no rider shown, the bar camera shows the bar and the front tyre and rolls with 30 percent of the lean', () => {
  for (const [s, lean] of [[100, 0], [150, 0], [256, 26 * DEG], [230, -26 * DEG], [505, 0]]) {
    const pose = poseAt(s, 7, lean);
    const out = evaluate('bar', pose, course, WIDE, 0);
    for (const point of [GRIP, [GRIP[0], GRIP[1], -GRIP[2]], TYRE_TOP]) {
      const seen = project(out, WIDE, bikePoint(pose, point));
      assert.ok(seen.depth > 0.3 && Math.abs(seen.x) < 0.95 && seen.y > -1 && seen.y < -0.5, `at ${s} m, lean ${(lean / DEG).toFixed(0)}: ${fmt(point)} lands at ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)}`);
    }
    // 1.6 m above the tread, on the bike's own plane at 30 percent of its lean
    const right = [Math.sin(pose.heading), 0, Math.cos(pose.heading)];
    assert.ok(Math.abs(out.up[0] * right[0] + out.up[2] * right[2] - Math.sin(0.3 * lean)) < 1e-9, 'up tips with the lean');
    assert.ok(Math.abs(out.up[1] - Math.cos(0.3 * lean)) < 1e-9);
    const d = course.fromWorld(out.position[0], out.position[2]);
    assert.ok(Math.abs(d[0] - (s - 0.5)) < 0.02 && Math.abs(d[1] - 1.6 * Math.sin(0.3 * lean)) < 0.01, `stands over the bike: ${fmt(d)}`);
    // straight ahead, 13 degrees down plus 30 percent of the slope
    const fall = (out.position[1] - out.target[1]) / Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2]);
    assert.ok(Math.abs(Math.atan(fall) - (13 * DEG - 0.3 * pose.slope)) < 1e-9, 'pitch');
    const ahead = [Math.cos(pose.heading), -Math.sin(pose.heading)];
    const flat = Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2]);
    assert.ok(((out.target[0] - out.position[0]) * ahead[0] + (out.target[2] - out.position[2]) * ahead[1]) / flat > 0.9995, 'looks along the heading');
    assert.equal(out.fov, 76);
    assert.equal(evaluate('bar', pose, course, TALL, 0).fov, 88);
  }
  // the horizon stays in the upper half of the picture on the steepest grade
  const steep = poseAt(350, 7);
  const out = evaluate('bar', steep, course, WIDE, 0);
  const far = project(out, WIDE, [out.position[0] + 1000 * Math.cos(steep.heading), out.position[1], out.position[2] - 1000 * Math.sin(steep.heading)]);
  assert.ok(far.y > 0.1 && far.y < 0.6, `horizon at ${far.y.toFixed(2)}`);
});

test('trail shots: the rider view stands at the eye point and looks where the head looks, 8 degrees lower, with the head up', () => {
  assert.equal(SHOTS.bar.eye.pitch, -8);
  const out = { position: [0, 0, 0], target: [0, 0, 0], fov: 0 };
  for (const [yaw, nod, roll] of [[0, 0, 0], [40, -15, 0], [-120, -30, 12], [200, 10, -20]]) {
    const cy = Math.cos(yaw * DEG), sy = Math.sin(yaw * DEG), cp = Math.cos(nod * DEG), sp = Math.sin(nod * DEG);
    const forward = [cp * cy, sp, -cp * sy];
    // up square to forward, rolled about it
    const level = [-sp * cy, cp, sp * sy];
    const side = [forward[1] * level[2] - forward[2] * level[1], forward[2] * level[0] - forward[0] * level[2], forward[0] * level[1] - forward[1] * level[0]];
    const up = level.map((x, k) => x * Math.cos(roll * DEG) + side[k] * Math.sin(roll * DEG));
    const eye = [12.5, 3.4, -7.25];
    // the axes as the low-pass leaves them: neither of unit length nor quite square
    eyeView(eye, forward.map((x) => 0.9 * x), up.map((x, k) => 1.1 * x + 0.05 * forward[k]), WIDE, out);
    assert.deepEqual(out.position, eye);
    const look = [out.target[0] - eye[0], out.target[1] - eye[1], out.target[2] - eye[2]];
    const length = Math.hypot(...look);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    assert.ok(Math.abs(dot(look, forward) / length - Math.cos(8 * DEG)) < 1e-9, '8 degrees off where the head looks');
    assert.ok(Math.abs(dot(look, up) / length + Math.sin(8 * DEG)) < 1e-9, 'and under it');
    assert.ok(Math.abs(Math.hypot(...out.up) - 1) < 1e-9 && Math.abs(dot(out.up, look)) < 1e-9 * length, 'up square to the view');
    assert.ok(dot(out.up, up) > Math.cos(8 * DEG) - 1e-9, 'the head rolls the picture');
    assert.deepEqual(out.subject, out.target);
    assert.equal(out.fov, 76);
    assert.equal(out.shot, 'bar');
    assert.equal(eyeView(eye, forward, up, TALL, out).fov, 88);
  }
});

test('trail shots: the wheel camera stays inside the cleared corridor, low beside the front wheel, and frames the front of the bike with the rider over it', () => {
  const W = SHOTS.wheel;
  assert.deepEqual([W.ahead, W.back, W.look, W.fov, W.portrait.fov], [1.5, 0.35, 0.85, 62, 74]);
  const near = [0, 0];
  for (const v of [0, 7.5]) {
    for (let s = 0; s <= 712; s += 0.5) {
      const pose = poseAt(s, v);
      const out = evaluate('wheel', pose, course, WIDE, 0);
      course.fromWorld(out.position[0], out.position[2], near);
      // push-out starts 0.25 m from a trunk, and no trunk surface is nearer the centre line than the corridor mask
      assert.ok(Math.abs(near[1]) <= MASKS.corridor - 0.25 + 1e-6 && near[1] > 0.5, `${near[1].toFixed(3)} m to the downhill side at ${s}`);
      assert.ok(Math.abs(near[0] - (s + WHEELBASE / 2 + W.ahead)) < 0.02, 'ahead of the front axle');
      // it looks at a point behind the front axle and over it, leaning with the bike: between the front wheel and the rider's chest
      const at = s + WHEELBASE / 2 - W.back;
      const [X, Z] = course.position(at);
      const tip = W.look * Math.sin(pose.lean);
      const aim = [X + tip * Math.sin(pose.heading), course.macro(at) + W.look * Math.cos(pose.lean), Z + tip * Math.cos(pose.heading)];
      const seen = project(out, WIDE, aim);
      // the camera aims at the tread with each step spread out, so across the ledge the point moves in the picture
      const slack = course.steps.some((st) => Math.abs(at - st.s) < 3.5) ? 0.35 : 0.03;
      assert.ok(Math.abs(seen.x) < 0.03 && Math.abs(seen.y) < slack, `aim at ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)} at ${s}`);
      assert.ok(seen.depth > 1.7 && seen.depth < 2.4, `2 m from it: ${seen.depth.toFixed(2)}`);
      const above = out.position[1] - course.groundY(out.position[0], out.position[2]);
      assert.ok(above >= 0.4 && out.position[1] - course.macro(near[0]) < 1.0, `low: ${above.toFixed(2)} m over its ground at ${s}`);
      // the front tyre top to bottom, both grips, and the top of the helmet over the bar
      if (slack > 0.03) continue;
      for (const point of [[WHEELBASE / 2, 0, 0], [WHEELBASE / 2, 0.75, 0], GRIP, [GRIP[0], GRIP[1], -GRIP[2]], [0, 1.85, 0]]) {
        const p = project(out, WIDE, bikePoint(pose, point));
        assert.ok(p.depth > 0.5 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1, `${fmt(point)} in the picture at ${p.x.toFixed(2)}, ${p.y.toFixed(2)} at ${s}`);
      }
    }
  }
  // beside the bridge it holds its height over the tread and does not sink into the brook
  const out = evaluate('wheel', poseAt(433, 7), course, WIDE, 0);
  const s = course.fromWorld(out.position[0], out.position[2])[0];
  assert.ok(out.position[1] - course.macro(s) > 0.05, 'level with the deck');
  assert.equal(out.fov, 62);
});

test('trail shots: the side cameras ride their lanes, inside them by the camera clearance', () => {
  const near = [0, 0];
  for (const [id, lane] of [['side', MASKS.lanes[0]], ['sideUphill', MASKS.lanes[1]]]) {
    const row = DIRECTOR.find((r) => r.shot === id);
    assert.equal(SHOTS[id].side, lane.side);
    assert.ok(row.from >= lane.s0 && row.to <= lane.s1, `${id} is on from ${row.from} to ${row.to}, the lane runs from ${lane.s0} to ${lane.s1}`);
    // 2 m past the cut too: the camera waits at the end of its lane
    for (let s = row.from; s <= row.to + 2; s += 0.25) {
      const pose = poseAt(s, 9);
      const out = evaluate(id, pose, course, WIDE, 0);
      course.fromWorld(out.position[0], out.position[2], near);
      assert.ok(near[0] >= lane.s0 + MASKS.cameraClear - 1e-6 && near[0] <= lane.s1 - MASKS.cameraClear + 1e-6, `station ${near[0].toFixed(2)} at ${s}`);
      assert.ok(near[1] * lane.side > MASKS.corridor && Math.abs(near[1]) <= lane.reach - MASKS.cameraClear + 1e-6, `${near[1].toFixed(2)} m out at ${s}`);
      assert.equal(course.density(out.position[0], out.position[2]), 0, 'nothing grows where the camera rides');
      if (s <= row.to) {
        assert.ok(Math.abs(near[0] - s) <= MASKS.cameraClear + 1e-6, 'level with the bike');
        const seen = project(out, WIDE, bikePoint(pose, MIDDLE));
        assert.ok(Math.abs(seen.x) < 0.1 && Math.abs(seen.y) < 0.25 && seen.depth > 5.5 && seen.depth < 7.5, `the bike at ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)}, ${seen.depth.toFixed(1)} m away`);
      }
    }
    assert.equal(evaluate(id, poseAt(row.from + 5), course, WIDE, 0).fov, 35);
  }
  // the downhill camera has the sun behind it, the uphill one looks into the light
  const sun = [0.72, 0.604];
  for (const [id, s, sign] of [['side', 55, -1], ['sideUphill', 620, 1]]) {
    const out = evaluate(id, poseAt(s), course, WIDE, 0);
    const toward = (out.target[0] - out.position[0]) * sun[0] + (out.target[2] - out.position[2]) * sun[1];
    assert.ok(toward * sign > 0, `${id} ${sign < 0 ? 'has the sun behind' : 'looks toward the sun'}`);
  }
});

test('trail shots: the drone is a crane under the crown base, 5.5 m up and 9 m back, looking down the berms past the bike', () => {
  for (let s = 190; s <= 246; s += 2) {
    const pose = poseAt(s, 7);
    const out = evaluate('drone', pose, course, WIDE, 0);
    const at = course.fromWorld(out.position[0], out.position[2]);
    assert.ok(Math.abs(at[0] - (s - 9)) < 0.02 && Math.abs(at[1]) < 1e-6, 'on the centre line 9 m back');
    assert.ok(Math.abs(out.position[1] - railY(s - 9) - 5.5) < 1e-9);
    const down = Math.atan2(out.position[1] - out.target[1], Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2])) / DEG;
    assert.ok(down > 18 && down < 40, `${down.toFixed(1)} degrees down at ${s}`);
    const seen = project(out, WIDE, bikePoint(pose, MIDDLE));
    assert.ok(Math.abs(seen.x) < 0.5 && Math.abs(seen.y) < 0.5, `the bike is in the middle half at ${s}: ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)}`);
    assert.equal(out.fov, 50);
    assert.deepEqual(out.up, [0, 1, 0], 'a picture from under the crowns is level');
    const tall = evaluate('drone', pose, course, TALL, 0);
    assert.deepEqual(tall.up, [0, 1, 0]);
    assert.equal(tall.fov, 64);
    assert.ok(Math.abs(tall.position[1] - railY(s - 9) - 6) < 1e-9, '6 m up in a tall picture');
    const middle = project(tall, TALL, bikePoint(pose, MIDDLE));
    assert.ok(Math.abs(middle.x) < 0.5, `the bike is in a tall picture too at ${s}: ${middle.x.toFixed(2)}`);
  }
  assert.equal(SHOTS.drone.fallback, 'chaseOver');
});

test('trail shots: the locked-off cameras stand on the authored spots and pan with the bike', () => {
  for (const c of CAMERAS) {
    const row = DIRECTOR.find((r) => r.shot === c.id);
    const spot = course.toWorld(c.s, c.d, [0, 0, 0]);
    spot[1] = course.groundY(spot[0], spot[2]) + c.h;
    assert.equal(course.density(spot[0], spot[2]), 0, `${c.id}: the course keeps the spot clear`);
    for (const aspect of [WIDE, TALL]) {
      for (const v of [0, 5, 9.7]) {
        for (let s = Math.max(row.from, 0); s <= Math.min(row.to, course.finish); s += 0.25) {
          const pose = poseAt(s, v);
          const out = evaluate(c.id, pose, course, aspect, 0);
          assert.deepEqual(out.position, spot, `${c.id} does not move`);
          const seen = project(out, aspect, out.subject);
          assert.ok(seen.depth > 0.5 && Math.abs(seen.x) < 0.6, `${c.id} at ${s} m and ${v} m/s: the bike is ${seen.x.toFixed(2)} of the way to the edge`);
          if (v === 0) assert.ok(Math.abs(seen.x) < 1e-6, 'a standing bike is dead centre');
          // where the whole bike fits in the picture the pan does not let a tyre out of it
          const away = Math.hypot(out.subject[0] - spot[0], out.subject[2] - spot[2]);
          if (Math.atan(1.1 / away) >= Math.atan(aspect * Math.tan((out.fov * DEG) / 2))) continue;
          for (const end of [TYRE_TOP[0] + TYRE_TOP[1] / 2, -TYRE_TOP[0] - TYRE_TOP[1] / 2]) {
            const tyre = project(out, aspect, bikePoint(poseAt(s, v, 0), [end, TYRE_TOP[1] / 2, 0]));
            assert.ok(Math.abs(tyre.x) <= 1, `${c.id} at ${s} m and ${v} m/s, ${away.toFixed(1)} m away: a tyre is ${tyre.x.toFixed(2)} of the way to the edge`);
          }
        }
      }
    }
  }
});

test('trail shots: in portrait every lens is 10 to 15 degrees wider and the bike sits in the lower 40 percent of the picture', () => {
  for (const id of Object.keys(SHOTS)) {
    const wide = evaluate(id, poseAt(228), course, WIDE, 0).fov;
    const tall = evaluate(id, poseAt(228), course, TALL, 0).fov;
    assert.ok(tall - wide >= 10 - 1e-9 && tall - wide <= 15 + 1e-9, `${id}: ${wide} to ${tall}`);
  }
  let checked = 0;
  eachCameraPosition((id, out, pose, aspect) => {
    if (aspect !== TALL || SHOTS[id].kind === 'bar') return;
    // the wheel shot frames the axle; every other shot the middle of the bike
    const point = SHOTS[id].kind === 'wheel' ? out.subject : bikePoint(pose, MIDDLE);
    const seen = project(out, aspect, point);
    if (seen.depth < 0.8) return;
    const share = (seen.y + 1) / 2;
    // the bike rides macro and the cameras frame the smoothed rail: a roller or the ledge moves it a little in the picture
    assert.ok(share > 0.05 && share < 0.4, `${id} at ${pose.sRef} m: the bike is ${share.toFixed(2)} of the way up`);
    checked++;
  });
  assert.ok(checked > 10000);
});

test('trail shots: the lens opens by up to 4 degrees and the camera shakes by up to 4 mm with speed, on chase and bar only', () => {
  for (const id of ['chase', 'chaseLow', 'chaseHigh', 'bar']) {
    assert.equal(rush(id, 4), 0);
    assert.equal(rush(id, 5), 0);
    assert.ok(Math.abs(rush(id, 7) - 2) < 1e-12);
    assert.equal(rush(id, 9), 4);
    assert.equal(rush(id, 12), 4);
  }
  for (const id of ['drone', 'wheel', 'side', 'wall', 'opening', 'nothing']) {
    assert.equal(rush(id, 9), 0);
    assert.deepEqual(shake(id, 9, 0.3), [0, 0, 0]);
  }
  const out = [0, 0, 0];
  let most = 0;
  let flips = 0;
  let last = 0;
  for (let t = 0; t < 2; t += 1 / 240) {
    assert.equal(shake('chase', 9, t, out), out);
    most = Math.max(most, Math.abs(out[0]), Math.abs(out[1]), Math.abs(out[2]));
    if (out[0] * last < 0) flips++;
    last = out[0] || last;
  }
  assert.ok(most <= MOTION.amplitude && most > 0.7 * MOTION.amplitude, `largest offset ${(most * 1000).toFixed(2)} mm`);
  // about 9 Hz: two flips of sign per cycle
  assert.ok(flips >= 28 && flips <= 48, `${flips} flips in 2 s`);
  assert.deepEqual(shake('chase', 5, 0.3), [0, 0, 0]);
  assert.ok(Math.abs(shake('bar', 7, 0.3)[1]) <= 0.002);
});

// --------------------------------------------- out of the ground and out of the trees

test('trail shots: every camera position is 0.3 m or more above the ground', () => {
  let least = Infinity;
  let where = '';
  let count = 0;
  eachCameraPosition((id, out, pose, aspect) => {
    const above = out.position[1] - course.groundY(out.position[0], out.position[2]);
    if (above < least) {
      least = above;
      where = `${id} at ${pose.sRef} m, ${pose.speed} m/s, ${aspect > 1 ? 'landscape' : 'portrait'}`;
    }
    count++;
  });
  assert.ok(count > 60000);
  assert.ok(least >= CLEARANCE, `lowest camera: ${least.toFixed(3)} m above the ground, ${where}`);
});

// A forest as hostile as the masks allow: a trunk of 0.45 m radius on every point of a 0.4 m lattice where the course lets one grow.
function hostileForest() {
  const r = 0.45;
  const list = [];
  const p = [0, 0, 0];
  for (let s = course.sMin + 0.2; s < course.sMax; s += 0.4) {
    for (let d = -7.8; d <= 7.8; d += 0.4) {
      // the corridor mask is measured to the bark, not to the heart of the trunk
      if (Math.abs(d) < MASKS.corridor + r) continue;
      course.toWorld(s, d, p);
      if (course.density(p[0], p[2]) > 0) list.push(p[0], p[2], r);
    }
  }
  return Float32Array.from(list);
}

test('trail shots: by the masks of the course alone, no camera can stand in a trunk', () => {
  const forest = gridOf(hostileForest());
  assert.ok(forest.count > 20000, `${forest.count} trunks`);
  // the check itself: a trunk on the centre line is found
  const [X, Z] = course.position(100);
  assert.ok(gridOf(Float32Array.of(X, Z, 0.3)).gap(X + 0.1, Z, 1) < 0);
  let least = Infinity;
  let where = '';
  let count = 0;
  eachCameraPosition((id, out, pose) => {
    const gap = forest.gap(out.position[0], out.position[2], 1);
    if (gap < least) {
      least = gap;
      where = `${id} at ${pose.sRef} m`;
    }
    count++;
  });
  assert.ok(count > 60000);
  assert.ok(least >= LENS_CLEAR, `nearest trunk surface: ${least.toFixed(3)} m, ${where}`);
  // the chase rail: the band the rail cameras ride, a quarter metre to either side of the centre line
  const p = [0, 0, 0];
  let rail = Infinity;
  for (let s = course.sMin + 1; s <= course.length; s += 0.2) {
    for (const d of [-0.25, 0, 0.25]) {
      course.toWorld(s, d, p);
      rail = Math.min(rail, forest.gap(p[0], p[2], 1));
    }
  }
  assert.ok(rail >= RAIL_CLEAR, `the rail comes within ${rail.toFixed(3)} m of a trunk`);
});

test('trail shots: with the real scatter, every camera position is outside every collider and the chase rail keeps 0.5 m from the trunks', (t) => {
  if (scatter.colliders.length === 0) return t.skip('the scatter has no colliders yet');
  const forests = SCATTERS.map(([, drawn]) => gridOf(drawn.colliders));
  const hits = new Map();
  const least = forests.map(() => Infinity);
  eachCameraPosition((id, out, pose, aspect) => {
    forests.forEach((forest, k) => {
      const gap = forest.gap(out.position[0], out.position[2], 1);
      least[k] = Math.min(least[k], gap);
      const key = `${SCATTERS[k][0]} ${id} ${Math.round(pose.sRef)}`;
      if (gap < LENS_CLEAR && !hits.has(key)) hits.set(key, `${SCATTERS[k][0]}: ${id} at ${pose.sRef} m (${aspect > 1 ? 'landscape' : 'portrait'}, ${pose.speed} m/s): ${gap.toFixed(3)} m`);
    });
  });
  assert.deepEqual([...hits.values()].slice(0, 12), [], `${hits.size} camera positions in or against a collider`);
  const p = [0, 0, 0];
  forests.forEach((forest, k) => {
    let rail = Infinity;
    let where = 0;
    for (let s = course.sMin + 1; s <= course.length; s += 0.2) {
      for (const d of [-0.25, 0, 0.25]) {
        course.toWorld(s, d, p);
        const gap = forest.gap(p[0], p[2], 1);
        if (gap < rail) {
          rail = gap;
          where = s;
        }
      }
    }
    assert.ok(rail >= RAIL_CLEAR, `${SCATTERS[k][0]}: the rail comes within ${rail.toFixed(3)} m of a collider at ${where.toFixed(1)} m`);
    t.diagnostic(`${SCATTERS[k][0]}: ${forest.count} colliders; nearest to a camera ${least[k].toFixed(2)} m, nearest to the rail ${rail.toFixed(2)} m`);
  });
});

test('trail shots: a side camera or the crash view held anywhere on the course is clear of every collider once pushed out', (t) => {
  // no lane is kept for these outside the director's own spans, so the push-out of the scatter has to clear them
  const out = evaluate('side', poseAt(0), course, WIDE, 0);
  const before = [0, 0, 0];
  for (const [name, drawn] of SCATTERS) {
    const forest = gridOf(drawn.colliders);
    assert.equal(drawn.grid.widest, forest.widest, 'the grid knows its widest collider');
    for (const id of ['side', 'sideUphill', 'crash']) {
      let inside = 0;
      let positions = 0;
      let furthest = 0;
      let least = Infinity;
      for (let s = 0; s <= course.length; s += 0.25) {
        for (const lean of [null, -32 * DEG, 32 * DEG]) {
          for (const aspect of [WIDE, TALL]) {
            const pose = poseAt(s, lean === null ? 7 : 3, lean);
            const p = evaluate(id, pose, course, aspect, 0.4, out).position;
            before[0] = p[0];
            before[1] = p[1];
            before[2] = p[2];
            positions++;
            if (forest.gap(p[0], p[2], 1) < LENS_CLEAR) inside++;
            assert.equal(pushOut(drawn, p, PUSH_CLEAR), true, `${name}: ${id} at ${s} m finds a way out`);
            const gap = forest.gap(p[0], p[2], 1);
            least = Math.min(least, gap);
            assert.ok(gap >= PUSH_CLEAR - 1e-4, `${name}: ${id} at ${s} m is ${gap.toFixed(3)} m from a collider after the push`);
            assert.equal(p[1], before[1], 'the push is level');
            const moved = Math.hypot(p[0] - before[0], p[2] - before[2]);
            furthest = Math.max(furthest, moved);
            assert.ok(p[1] - course.groundY(p[0], p[2]) >= CLEARANCE, `${name}: ${id} at ${s} m is ${(p[1] - course.groundY(p[0], p[2])).toFixed(2)} m above the ground after a push of ${moved.toFixed(2)} m`);
          }
        }
      }
      assert.ok(inside > 0, `${name}: ${id} never stands in a collider, so this checks nothing`);
      assert.ok(furthest <= forest.widest + PUSH_CLEAR + 1, `${name}: ${id} is pushed ${furthest.toFixed(2)} m`);
      t.diagnostic(`${name}, ${id}: ${inside} of ${positions} positions in or against a collider before the push, none after; least gap ${least.toFixed(3)} m, longest push ${furthest.toFixed(2)} m`);
    }
  }
  // a point already clear is left where it is, and one at the very centre of a collider still gets out
  const clear = course.toWorld(100, 0, [0, 0, 0]);
  const kept = [...clear];
  assert.equal(pushOut(scatter, clear, PUSH_CLEAR), true);
  assert.deepEqual(clear, kept);
  const centre = [scatter.colliders[0], 5, scatter.colliders[1]];
  assert.equal(pushOut(scatter, centre, PUSH_CLEAR), true);
  assert.ok(gridOf(scatter.colliders).gap(centre[0], centre[2], 1) >= PUSH_CLEAR - 1e-4);
});

test('trail shots: eachCollider of the scatter finds what a plain search finds around the cameras', (t) => {
  if (scatter.colliders.length === 0) return t.skip('the scatter has no colliders yet');
  const { colliders } = scatter;
  const forest = gridOf(colliders);
  const reach = 2 + forest.widest;
  for (const row of DIRECTOR) {
    for (let s = Math.max(row.from, 0); s <= Math.min(row.to, course.finish); s += 7) {
      const out = evaluate(row.shot, poseAt(s), course, WIDE, 0);
      const [x, , z] = out.position;
      const seen = new Set();
      eachCollider(scatter, x, z, reach, (X, Z, r, index) => {
        assert.ok(!seen.has(index), 'no collider twice');
        assert.deepEqual([X, Z, r], [colliders[index * 3], colliders[index * 3 + 1], colliders[index * 3 + 2]]);
        seen.add(index);
      });
      for (let i = 0; i < colliders.length; i += 3) {
        if (Math.hypot(colliders[i] - x, colliders[i + 1] - z) <= reach) assert.ok(seen.has(i / 3), `collider ${i / 3} near ${row.shot} at ${s} m was not visited`);
      }
    }
  }
});

// ---------------------------------------------------------------- cameras

const FRAME = 1 / 60;
const ADOPT_MM = 1; // mm the first frame of the free camera may stand from the shot it took over
const ADOPT_DEG = 0.05; // and degrees it may look away from it
const RESUME = 10; // s without a command after which a paused director takes the camera back
const forest = gridOf(scatter.colliders);

// The page's camera, the orbit rig and the cameras as the trail scene wires them, over a scenery that pushes out of the real scatter.
// sim, session: the real ones of a ride; without them stand-ins whose tyres are on the ground and whose clock runs with the frames.
// rider: a stand-in for the scene's view of the rider (riderOf), or none.
function stageOf({ aspect = WIDE, tier = 'desktop', reduced = false, sim = null, session = null, parts = null, rider = null } = {}) {
  const camera = new THREE.PerspectiveCamera(40, aspect, 0.05, 400);
  let at = 0;
  const rig = createCameraRig(camera, { groundHeight: (x, z) => course.groundY(x, z) + 0.25, groundRef: () => course.gradeLine(at) });
  rig.resize(aspect > 1 ? 1280 : 390, aspect > 1 ? 720 : 844);
  rig.limits({ maxDist: 30, maxEl: 75 });
  const spot = [0, 0, 0];
  const uniforms = { uCutA: { value: new THREE.Vector3() }, uCutB: { value: new THREE.Vector3() } };
  const scenery = {
    env: { tier, scatter, atmosphere: { uniforms } },
    groundHeight: (x, z) => course.groundY(x, z),
    pushOut(v) {
      spot[0] = v.x;
      spot[2] = v.z;
      pushOut(scatter, spot, PUSH_CLEAR);
      v.x = spot[0];
      v.z = spot[2];
      return v;
    },
  };
  const tyre = { front: { active: true }, rear: { active: true } };
  // the cameras ask for the system setting once, when they are made
  const asked = globalThis.matchMedia;
  if (reduced) globalThis.matchMedia = () => ({ matches: true });
  const cameras = createCameras({ camera, rig, course, scenery, sim: sim || { telemetry: { tyre } }, parts, rider });
  globalThis.matchMedia = asked;
  const timed = !session;
  if (timed) session = { phase: 'riding', clock: 0, station: 0 };
  const anchor = new THREE.Vector3();
  const frame = { heading: 0, vy: 0, still: false };
  const v = new THREE.Vector3();
  let rail = NaN;
  return {
    camera, rig, cameras, uniforms, session, tyre,
    // one frame of the page's loop with the bike at a pose; still: the page is paused; centre: the point the rig follows
    step(pose, dt = FRAME, still = false, centre = bikePoint(pose, MIDDLE)) {
      at = pose.sRef;
      if (timed && !still) session.clock += dt;
      const line = course.gradeLine(at);
      anchor.fromArray(centre);
      frame.heading = pose.heading;
      frame.vy = dt > 0 && rail === rail ? clamp((line - rail) / dt, -30, 30) : 0;
      frame.still = still;
      rail = line;
      cameras.update(dt, pose, session, anchor, frame);
    },
    // the same frame where the scene runs the rig itself and only asks for the shot
    place(pose, dt = FRAME) {
      session.clock += dt;
      cameras.update(dt, pose, session);
    },
    // where a world point is in the picture: x and y from -1 to 1 across it, depth in m
    see(point) {
      v.fromArray(point).applyMatrix4(camera.matrixWorldInverse);
      const depth = -v.z;
      v.applyMatrix4(camera.projectionMatrix);
      return { x: v.x, y: v.y, depth };
    },
    above: () => camera.position.y - course.groundY(camera.position.x, camera.position.z),
    gap: () => forest.gap(camera.position.x, camera.position.z, 1),
  };
}

// A rider on the bike as the scene describes it to the cameras: its body as spheres, its eye and the head's axes, in the world.
// The body in the bike's own terms, [ahead, up, right, radius] in m from the axle midpoint on the ground, in the order of the scene's.
const BODY = [
  [-0.12, 1.0, 0, 0.15], [0, 1.17, 0, 0.15], [0.14, 1.32, 0, 0.16], [0.3, 1.58, 0, 0.13],
  [0.2, 1.3, -0.2, 0.06], [0.2, 1.3, 0.2, 0.06], [0.22, 1.12, -0.3, 0.05], [0.22, 1.12, 0.3, 0.05],
  [0.2, 1.01, -0.35, 0.05], [0.2, 1.01, 0.35, 0.05], [-0.05, 0.8, -0.12, 0.08], [-0.05, 0.8, 0.12, 0.08],
  [0, 0.5, -0.14, 0.06], [0, 0.5, 0.14, 0.06], [0, 0.3, -0.15, 0.06], [0, 0.3, 0.15, 0.06],
];
const HEAD = 3;
const EYE = [0.4, 1.6, 0];
const BODY_CLEAR = 0.15; // m every camera but the rider's own keeps from the rider's body

// at(pose, nod, shift): the rider on the bike at the pose, the head nodded `nod` degrees down, the whole body moved by `shift` [ahead, up, right] m.
// head: the head as the cameras last set it (true shown), calls: how often they set it.
function riderOf() {
  const rider = {
    shown: true, spheres: new Float64Array(BODY.length * 4), centre: new Float64Array(3), radius: 0,
    eye: new Float64Array(3), forward: new Float64Array(3), up: new Float64Array(3), head: true, calls: 0,
    showHead(on) {
      rider.head = on;
      rider.calls++;
    },
    at(pose, nod = 15, shift = [0, 0, 0]) {
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      BODY.forEach(([a, u, r, radius], k) => {
        const p = bikePoint(pose, [a + shift[0], u + shift[1], r + shift[2]]);
        for (let i = 0; i < 3; i++) {
          rider.spheres[k * 4 + i] = p[i];
          lo[i] = Math.min(lo[i], p[i] - radius);
          hi[i] = Math.max(hi[i], p[i] + radius);
        }
        rider.spheres[k * 4 + 3] = radius;
      });
      for (let i = 0; i < 3; i++) rider.centre[i] = (lo[i] + hi[i]) / 2;
      rider.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
      rider.eye.set(bikePoint(pose, [EYE[0] + shift[0], EYE[1] + shift[1], EYE[2] + shift[2]]));
      const c = Math.cos(nod * DEG);
      const sn = Math.sin(nod * DEG);
      const h = [Math.cos(pose.heading), 0, -Math.sin(pose.heading)];
      rider.forward.set([h[0] * c, -sn, h[2] * c]);
      rider.up.set([h[0] * sn, c, h[2] * sn]);
      return rider;
    },
  };
  return rider;
}

// m from a point to the surface of the rider's body: negative inside it. skip: a sphere not counted.
function bodyGap(rider, p, skip = -1) {
  let least = Infinity;
  for (let k = 0; k < rider.spheres.length; k += 4) {
    if (k / 4 === skip) continue;
    least = Math.min(least, Math.hypot(p.x - rider.spheres[k], p.y - rider.spheres[k + 1], p.z - rider.spheres[k + 2]) - rider.spheres[k + 3]);
  }
  return least;
}

// A ride from a to b, one pose per frame: from rest at a (or already at speed), then at the cruise speed or the course's limit, whichever is lower.
function* rideOf(cruise, a = 0, b = course.finish, rolling = false) {
  let s = a;
  let v = rolling ? Math.min(cruise, course.speedLimit(a)) : 0;
  // the limit falls to nothing at the finish, where the ride ends as the bike comes to rest
  while (s < b && (v >= 0.3 || s < a + 1)) {
    v = Math.min(v + ACCEL * FRAME, cruise, course.speedLimit(s));
    s += v * FRAME;
    yield poseAt(s, v);
  }
}

// degrees between the views of two quaternions
const turned = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) / DEG;

test('trail cameras: on a ride at 5, 7 and 9 m/s the director shows every row of its table, keeps every shot 2.5 s, the camera 0.3 m above the ground and out of every collider, and the bike in the middle of the picture', () => {
  const share = {};
  for (const cruise of [5, 7, 9]) {
    for (const aspect of [WIDE, TALL]) {
      const stage = stageOf({ aspect });
      assert.equal(stage.cameras.set('director'), true);
      const shown = [];
      let since = 0;
      for (const pose of rideOf(cruise)) {
        stage.step(pose);
        const id = stage.cameras.shot;
        const where = `cruise ${cruise}, aspect ${aspect.toFixed(2)}, ${id} at ${pose.sRef.toFixed(1)} m`;
        if (id !== shown[shown.length - 1]) {
          if (shown.length > 1) assert.ok(stage.session.clock - since >= MIN_SHOT - 1e-9, `${where}: the shot before lasted ${(stage.session.clock - since).toFixed(2)} s`);
          // the hold of the director never had to keep a shot of the plan: every cut is at its place in the table
          assert.equal(id, directorRow(pose.sRef).shot, where);
          assert.ok(pose.sRef - Math.max(directorRow(pose.sRef).from, 0) <= pose.speed * FRAME + 1e-9, `${where}: the cut is late`);
          shown.push(id);
          since = stage.session.clock;
        }
        assert.ok(stage.above() >= CLEARANCE - 1e-6, `${where}: ${stage.above().toFixed(3)} m above the ground`);
        assert.ok(stage.gap() >= PUSH_CLEAR - 1e-4, `${where}: ${stage.gap().toFixed(3)} m from a collider`);
        const p = stage.see(bikePoint(pose, MIDDLE));
        const tally = share[id] || (share[id] = [0, 0]);
        tally[0]++;
        if (p.depth > 0 && Math.abs(p.x) <= 0.8 && Math.abs(p.y) <= 0.8) tally[1]++;
        assert.equal(stage.cameras.name, 'director');
      }
      assert.deepEqual(shown, DIRECTOR.map((row) => row.shot), `cruise ${cruise}`);
    }
  }
  for (const id in share) {
    // the bar camera sits on the bike and looks ahead of it: its own test says what it shows
    if (SHOTS[id].kind === 'bar') continue;
    assert.ok(share[id][1] >= 0.99 * share[id][0], `${id}: the middle of the bike is in the middle 80 percent of the picture in ${((100 * share[id][1]) / share[id][0]).toFixed(1)} percent of ${share[id][0]} frames`);
  }
});

test('trail cameras: held by name, every camera stays above the ground and out of the colliders along the whole course, and only the drone opens the leaves between it and the bike', () => {
  for (const name of ['chase', 'bar', 'wheel', 'side', 'drone']) {
    for (const aspect of [WIDE, TALL]) {
      const stage = stageOf({ aspect });
      assert.equal(stage.cameras.set(name), true);
      const { uCutA, uCutB } = stage.uniforms;
      let inside = 0;
      let frames = 0;
      for (const pose of rideOf(9)) {
        stage.step(pose);
        const where = `${name}, aspect ${aspect.toFixed(2)}, at ${pose.sRef.toFixed(1)} m`;
        assert.equal(stage.cameras.name, name, where);
        assert.equal(stage.cameras.shot, name, where);
        assert.ok(stage.above() >= CLEARANCE - 1e-6, `${where}: ${stage.above().toFixed(3)} m above the ground`);
        assert.ok(stage.gap() >= PUSH_CLEAR - 1e-4, `${where}: ${stage.gap().toFixed(3)} m from a collider`);
        assert.ok(uCutA.value.distanceTo(stage.camera.position) < 1e-9, `${where}: the cut-away starts at the camera`);
        const middle = bikePoint(pose, MIDDLE);
        if (name === 'drone') assert.ok(Math.hypot(uCutB.value.x - middle[0], uCutB.value.y - middle[1], uCutB.value.z - middle[2]) < 1.5, `${where}: the cut-away ends at the bike`);
        else assert.ok(uCutB.value.equals(uCutA.value), `${where}: no cut-away`);
        const p = stage.see(middle);
        frames++;
        if (p.depth > 0 && Math.abs(p.x) <= 0.8 && Math.abs(p.y) <= 0.8) inside++;
      }
      // the wheel camera frames the front axle; in portrait the middle of the bike is at the edge of the picture through the tight bends
      if (name !== 'bar') assert.ok(inside >= (name === 'wheel' ? 0.95 : 0.99) * frames, `${name}: the bike is in the middle of the picture in ${((100 * inside) / frames).toFixed(1)} percent of the frames`);
    }
  }
});

test('trail cameras: set takes the five names of the cycle and the two of the address, cycle steps through the five, and the name is the camera that has the picture', () => {
  const stage = stageOf();
  assert.deepEqual(CAMERA_NAMES, ['director', 'chase', 'bar', 'wheel', 'orbit']);
  for (const name of [...CAMERA_NAMES, 'side', 'drone']) {
    assert.equal(stage.cameras.set(name), true, name);
    assert.equal(stage.cameras.name, name);
  }
  for (const name of ['opening', 'crash', 'wall', '', undefined]) assert.equal(stage.cameras.set(name), false, String(name));
  assert.equal(stage.cameras.name, 'drone', 'an unknown name changes nothing');
  stage.cameras.set('director');
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(stage.cameras.cycle());
  assert.deepEqual(seen, ['chase', 'bar', 'wheel', 'orbit', 'director']);
});

test('trail cameras: where the drone is off, by the tier or by the ladder, the high chase flies in its place', () => {
  const low = stageOf({ tier: 'low' });
  low.cameras.set('drone');
  low.step(poseAt(220, 7));
  assert.equal(low.cameras.shot, 'chaseOver');
  assert.ok(low.uniforms.uCutB.value.equals(low.uniforms.uCutA.value), 'and no leaves give way');
  low.cameras.set('director');
  low.step(poseAt(220, 7));
  assert.equal(low.cameras.shot, 'chaseOver');
  const stage = stageOf();
  stage.cameras.set('director');
  stage.step(poseAt(220, 7));
  assert.equal(stage.cameras.shot, 'drone');
  stage.cameras.apply({ drone: false });
  stage.step(poseAt(220.1, 7));
  assert.equal(stage.cameras.shot, 'chaseOver');
  stage.cameras.apply({ drone: true });
  stage.step(poseAt(220.2, 7));
  assert.equal(stage.cameras.shot, 'drone');
});

test('trail cameras: the director holds a shot 2.5 s whatever the bike does, does not cut back for a bike that rolls back over a cut, and waits up to 1.5 s for a bike in the air', () => {
  // a bike far faster than any ride crosses the wall's span in under a second: the shot before stays its 2.5 s, then the cut goes to where the bike is
  const fast = stageOf();
  fast.cameras.set('director');
  let pose = poseAt(100, 30);
  fast.step(pose);
  assert.equal(fast.cameras.shot, 'chaseLow');
  const began = fast.session.clock;
  const shown = new Set();
  while (fast.cameras.shot === 'chaseLow') {
    pose = poseAt(pose.sRef + 30 * FRAME, 30);
    fast.step(pose);
    shown.add(fast.cameras.shot);
  }
  assert.ok(fast.session.clock - began >= MIN_SHOT - 1e-9 && fast.session.clock - began < MIN_SHOT + 2 * FRAME, `held ${(fast.session.clock - began).toFixed(3)} s`);
  assert.equal(fast.cameras.shot, directorRow(pose.sRef).shot);
  assert.ok(!shown.has('wall'), 'the shot it rode through is never shown');

  // over the cut at 112 m, then back
  const back = stageOf();
  back.cameras.set('director');
  for (const p of rideOf(7, 90, 113, true)) back.step(p);
  assert.equal(back.cameras.shot, 'wall');
  for (let i = 0; i < 240; i++) back.step(poseAt(111.4, 0.01 * (i % 2)));
  assert.equal(back.cameras.shot, 'wall', 'half a metre behind the cut the picture stays');
  for (let i = 0; i < 4; i++) back.step(poseAt(110.5 - 0.01 * i, 0.5));
  assert.equal(back.cameras.shot, 'chaseLow', 'further back it cuts');

  // in the air over the same cut
  for (const landsAfter of [0.5, 5]) {
    const air = stageOf();
    air.cameras.set('director');
    for (const p of rideOf(7, 90, 111.9, true)) air.step(p);
    air.tyre.front.active = air.tyre.rear.active = false;
    let flown = 0;
    let s = 111.9;
    while (air.cameras.shot === 'chaseLow' && flown < 10) {
      if (flown >= landsAfter) air.tyre.front.active = true;
      s += 7 * FRAME;
      air.step(poseAt(s, 7));
      flown += FRAME;
    }
    const waited = Math.min(landsAfter, 1.5);
    assert.ok(flown >= waited - 1e-9 && flown <= waited + 3 * FRAME, `landing after ${landsAfter} s: the cut came after ${flown.toFixed(3)} s`);
    assert.equal(air.cameras.shot, directorRow(s).shot);
  }
});

test('trail cameras: a command to the rig hands it the camera as it stands, within 1 mm and 0.05 degrees on the first frame, from every shot', () => {
  const places = [['director', 6], ['director', 30], ['director', 55], ['director', 90], ['director', 121], ['director', 160], ['director', 228], ['director', 256], ['director', 326], ['director', 405],
    ['director', 435], ['director', 506], ['director', 541], ['director', 622], ['director', 700], ['chase', 300], ['bar', 256], ['wheel', 326], ['side', 55], ['side', 300], ['drone', 228]];
  const before = new THREE.Vector3();
  const view = new THREE.Quaternion();
  for (const aspect of [WIDE, TALL]) {
    for (const [name, at] of places) {
      for (const paused of [true, false]) {
        const stage = stageOf({ aspect });
        stage.cameras.set(name);
        let pose = null;
        for (pose of rideOf(7, Math.max(at - 30, 0), at, at > 30)) stage.step(pose);
        const shot = stage.cameras.shot;
        // two frames into a pause, or in the middle of the ride with a frame too short for anything to move
        if (paused) for (let i = 0; i < 2; i++) stage.step(pose, FRAME, true);
        before.copy(stage.camera.position);
        view.copy(stage.camera.quaternion);
        stage.rig.orbit(0, 0);
        stage.step(pose, paused ? FRAME : 1e-7, paused);
        const where = `${name} at ${at} m (${shot}), aspect ${aspect.toFixed(2)}, ${paused ? 'paused' : 'riding'}`;
        assert.equal(stage.cameras.name, 'orbit', where);
        assert.equal(stage.cameras.shot, 'orbit', where);
        assert.equal(stage.cameras.paused, name === 'director', where);
        const moved = stage.camera.position.distanceTo(before) * 1000;
        assert.ok(moved < ADOPT_MM, `${where}: the camera moved ${moved.toFixed(3)} mm`);
        assert.ok(turned(stage.camera.quaternion, view) < ADOPT_DEG, `${where}: the view turned ${turned(stage.camera.quaternion, view).toFixed(4)} degrees`);
        // and from there nothing jumps: the rig lifts a low camera to its lowest orbit from rest, and backs off as the lens narrows
        let worst = 0;
        for (let i = 0; i < 90; i++) {
          before.copy(stage.camera.position);
          stage.step(pose, FRAME, true);
          worst = Math.max(worst, stage.camera.position.distanceTo(before));
          assert.ok(stage.above() >= CLEARANCE - 1e-6 && stage.gap() >= PUSH_CLEAR - 1e-4, `${where}: free camera ${stage.above().toFixed(3)} m up, ${stage.gap().toFixed(3)} m from a collider`);
        }
        const lens = aspect < 1 ? SHOTS.orbit.portrait.fov : SHOTS.orbit.fov;
        assert.ok(Math.abs(stage.camera.fov - lens) < 1, `${where}: the lens is ${stage.camera.fov.toFixed(1)} after 1.5 s, the free camera's is ${lens}`);
      }
    }
  }
});

test('trail cameras: a paused director takes the camera back after 10 s without a command; a camera chosen by name does not come back', () => {
  const stage = stageOf();
  stage.cameras.set('director');
  const ride = rideOf(5, 100, course.finish, true);
  const next = () => ride.next().value;
  for (let i = 0; i < 120; i++) stage.step(next());
  stage.rig.orbit(40, -10);
  stage.step(next());
  assert.equal(stage.cameras.paused, true);
  let pose = null;
  for (let t = FRAME; t < 6; t += FRAME) stage.step((pose = next()));
  assert.equal(stage.cameras.name, 'orbit');
  // a pause is the owner's time, and a command starts the wait again
  for (let i = 0; i < 600; i++) stage.step(pose, FRAME, true);
  stage.rig.dolly(1.1);
  let waited = 0;
  while (stage.cameras.name === 'orbit' && waited < 20) {
    stage.step((pose = next()));
    waited += FRAME;
  }
  assert.ok(Math.abs(waited - RESUME) < 3 * FRAME, `the director came back after ${waited.toFixed(2)} s`);
  assert.equal(stage.cameras.name, 'director');
  assert.equal(stage.cameras.paused, false);
  assert.equal(stage.cameras.shot, directorRow(pose.sRef).shot);

  for (const name of ['chase', 'orbit']) {
    const held = stageOf();
    held.cameras.set(name);
    const on = rideOf(5, 100, course.finish, true);
    for (let i = 0; i < 60; i++) held.step(on.next().value);
    held.rig.orbit(40, -10);
    for (let t = 0; t < 14; t += FRAME) held.step(on.next().value);
    assert.equal(held.cameras.name, 'orbit', name);
    assert.equal(held.cameras.paused, false, name);
    // the resume the interface offers
    held.cameras.resume();
    held.step(on.next().value);
    assert.equal(held.cameras.name, 'director');
  }
});

test('trail cameras: a selected part hands the camera to the owner, and the director waits until it is let go', () => {
  // the parts module comes to the page after the scene is made
  let parts = null;
  const stage = stageOf({ parts: () => parts });
  stage.cameras.set('director');
  const ride = rideOf(5, 100, course.finish, true);
  for (let i = 0; i < 60; i++) stage.step(ride.next().value);
  parts = { selected: null };
  for (let i = 0; i < 60; i++) stage.step(ride.next().value);
  assert.equal(stage.cameras.name, 'director');
  parts.selected = 'fork';
  stage.step(ride.next().value);
  assert.equal(stage.cameras.name, 'orbit');
  assert.equal(stage.cameras.paused, true);
  for (let t = 0; t < 15; t += FRAME) stage.step(ride.next().value);
  assert.equal(stage.cameras.name, 'orbit', 'the part is still under inspection');
  parts.selected = null;
  let waited = 0;
  while (stage.cameras.name === 'orbit' && waited < 20) {
    stage.step(ride.next().value);
    waited += FRAME;
  }
  assert.ok(Math.abs(waited - RESUME) < 3 * FRAME, `the director came back ${waited.toFixed(2)} s after the part was let go`);
});

test('trail cameras: a crash takes the wide view whatever camera was on, and the respawn gives the camera back as it was', () => {
  for (const name of ['director', 'bar', 'orbit']) {
    const stage = stageOf();
    stage.cameras.set(name);
    let pose = null;
    for (pose of rideOf(7, 280, 300, true)) stage.step(pose);
    if (name === 'orbit') {
      stage.rig.orbit(200, -40);
      for (let i = 0; i < 60; i++) stage.step(pose, FRAME, true);
    }
    const before = stage.cameras.shot;
    const orbit = [stage.rig.azimuth, stage.rig.elevation, stage.rig.distance];
    stage.session.phase = 'tumbling';
    for (let i = 0; i < 72; i++) {
      stage.step(pose);
      assert.equal(stage.cameras.shot, 'crash', name);
      assert.ok(stage.above() >= CLEARANCE - 1e-6 && stage.gap() >= PUSH_CLEAR - 1e-4, `${name}: crash view ${stage.above().toFixed(3)} m up, ${stage.gap().toFixed(3)} m from a collider`);
      const p = stage.see(bikePoint(pose, MIDDLE));
      assert.ok(p.depth > 0 && Math.abs(p.x) < 0.8 && Math.abs(p.y) < 0.8, `${name}: the bike is in the crash view`);
    }
    assert.equal(stage.cameras.name, name, 'the name of the camera chosen stays');
    stage.session.phase = 'fading';
    for (let i = 0; i < 24; i++) stage.step(pose);
    assert.equal(stage.cameras.shot, 'crash');
    // the session puts the bike back at its station
    stage.session.phase = 'settling';
    pose = poseAt(250, 0);
    stage.step(pose);
    stage.session.phase = 'riding';
    stage.step(pose);
    assert.equal(stage.cameras.name, name);
    assert.equal(stage.cameras.shot, name === 'director' ? directorRow(250).shot : before, name);
    if (name === 'orbit') {
      for (let i = 0; i < 30; i++) stage.step(pose, FRAME, true);
      const now = [stage.rig.azimuth, stage.rig.elevation, stage.rig.distance];
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(now[k] - orbit[k]) < 1e-3, `the owner's view is back: ${fmt(now)} against ${fmt(orbit)}`);
    }
  }
});

test('trail cameras: the crash view sees the bike, with no trunk on the first 80 percent of its line to it, all along the course', (t) => {
  const blocked = [];
  let views = 0;
  let slid = 0;
  for (let s0 = 10; s0 < course.finish - 8; s0 += 6) {
    const stage = stageOf();
    let pose = null;
    for (pose of rideOf(7, s0, s0 + 2, true)) stage.step(pose);
    stage.session.phase = 'tumbling';
    stage.step(pose);
    assert.equal(stage.cameras.shot, 'crash');
    views++;
    const from = stage.camera.position;
    const to = bikePoint(pose, MIDDLE);
    const plain = evaluate('crash', pose, course, WIDE, 0).position;
    if (Math.hypot(plain[0] - from.x, plain[2] - from.z) > 0.3) slid++;
    for (let k = 1; k <= 16; k++) {
      const u = (0.8 * k) / 16;
      const gap = forest.gap(from.x + (to[0] - from.x) * u, from.z + (to[2] - from.z) * u, 1);
      if (gap < 0) {
        blocked.push(`${s0} m: ${(-gap).toFixed(2)} m into a collider ${(100 * u).toFixed(0)} percent of the way to the bike`);
        break;
      }
    }
  }
  assert.deepEqual(blocked, [], `${blocked.length} of ${views} crash views look through a trunk`);
  t.diagnostic(`${views} crash views from 10 to ${course.finish - 8} m, ${slid} moved off their plain spot to see the bike`);
});

test('trail cameras: no sapling stem or trunk crosses the middle of the bike in the crash view, all along the course', (t) => {
  const stems = scatter.cover.sapling;
  const { colliders } = scatter;
  const crossed = [];
  let views = 0;
  for (let s0 = 10; s0 < course.finish - 8; s0 += 6) {
    const stage = stageOf();
    let pose = null;
    for (pose of rideOf(7, s0, s0 + 2, true)) stage.step(pose);
    stage.session.phase = 'tumbling';
    stage.step(pose);
    views++;
    const from = stage.camera.position;
    const to = bikePoint(pose, MIDDLE);
    const lx = to[0] - from.x;
    const lz = to[2] - from.z;
    const length = Math.hypot(lx, lz);
    for (let o = 0; o < stems.length; o += RECORD) {
      const u = ((stems[o] - from.x) * lx + (stems[o + 2] - from.z) * lz) / (length * length);
      if (u <= 0 || u >= 0.8) continue;
      // a sapling whose top is under the line there hides nothing of the bike
      if (stems[o + 1] + stems[o + 4] < from.y + (to[1] - from.y) * u - 0.4) continue;
      const off = Math.abs(((stems[o] - from.x) * -lz + (stems[o + 2] - from.z) * lx) / length);
      // the middle 1.2 m of the bike, seen from the camera, and the stem's own width
      if (off < 0.6 * u + 0.1) crossed.push(`${s0} m: a sapling ${stems[o + 4].toFixed(1)} m tall ${off.toFixed(2)} m off the line ${(100 * u).toFixed(0)} percent of the way to the bike`);
    }
    // a trunk or a boulder: its edge, not its centre
    for (let o = 0; o < colliders.length; o += 3) {
      const u = ((colliders[o] - from.x) * lx + (colliders[o + 1] - from.z) * lz) / (length * length);
      if (u <= 0 || u >= 0.8) continue;
      const off = Math.abs(((colliders[o] - from.x) * -lz + (colliders[o + 1] - from.z) * lx) / length) - colliders[o + 2];
      if (off < 0.6 * u) crossed.push(`${s0} m: a collider of radius ${colliders[o + 2].toFixed(2)} m ${off.toFixed(2)} m off the line ${(100 * u).toFixed(0)} percent of the way to the bike`);
    }
  }
  assert.deepEqual(crossed, [], `${crossed.length} of ${views} crash views have a sapling or a trunk across the bike`);
});

test('trail cameras: with a rider on the bike the bar camera is its eyes, its head hidden in that view only, the picture steadier than the head', () => {
  for (const aspect of [WIDE, TALL]) {
    const rider = riderOf();
    const stage = stageOf({ aspect, reduced: true, rider });
    const look = new THREE.Vector3();
    stage.cameras.set('bar');
    let t = 0;
    let lowest = Infinity;
    let highest = -Infinity;
    let frames = 0;
    for (const pose of rideOf(7, 100, 125, true)) {
      t += FRAME;
      // the head nods 6 degrees either way 8 times a second over its 15 degrees down
      const nod = 15 + 6 * Math.sin(2 * Math.PI * 8 * t);
      rider.at(pose, nod);
      stage.step(pose);
      frames++;
      assert.equal(stage.cameras.shot, 'bar');
      assert.equal(rider.head, false, 'the head is hidden in its own view');
      const p = stage.camera.position;
      assert.ok(Math.hypot(p.x - rider.eye[0], p.y - rider.eye[1], p.z - rider.eye[2]) < 1e-9, 'at the eye point');
      assert.equal(stage.camera.fov, aspect > 1 ? 76 : 88);
      stage.camera.getWorldDirection(look);
      const h = [Math.cos(pose.heading), -Math.sin(pose.heading)];
      const pitch = Math.atan2(look.y, look.x * h[0] + look.z * h[1]) / DEG;
      assert.ok(Math.abs(look.x * h[1] - look.z * h[0]) < 0.02, 'it looks along the trail');
      if (frames > 30) {
        lowest = Math.min(lowest, pitch);
        highest = Math.max(highest, pitch);
      }
    }
    // the head swings 12 degrees; the low-pass leaves well under half of that, around its 15 degrees and 8 more
    assert.ok(highest - lowest < 4, `the picture swings ${(highest - lowest).toFixed(1)} degrees`);
    assert.ok(Math.abs((highest + lowest) / 2 + 23) < 1.5, `and looks ${(-(highest + lowest) / 2).toFixed(1)} degrees down`);
    assert.equal(rider.calls, 1, 'the head is set once, not every frame');
    // any other camera shows the head again and stands out of the body
    const pose = poseAt(126, 7);
    stage.cameras.set('chase');
    rider.at(pose);
    stage.step(pose);
    assert.equal(rider.head, true);
    assert.ok(bodyGap(rider, stage.camera.position) >= BODY_CLEAR - 1e-6);
    // the rider hidden: the bar camera is the bar camera of the bike alone, and the head is left shown
    stage.cameras.set('bar');
    rider.at(pose);
    stage.step(pose);
    assert.equal(rider.head, false);
    rider.shown = false;
    stage.step(pose, FRAME);
    assert.equal(rider.head, true);
    const plain = evaluate('bar', pose, course, aspect, 0);
    const p = stage.camera.position;
    assert.ok(Math.hypot(p.x - plain.position[0], p.y - plain.position[1], p.z - plain.position[2]) < 0.05, 'over the bike, as with no rider');
  }
  // with the rider shown the director does not cut to its eyes, which show neither hands nor bar: the bar's row takes its ridden shot;
  // with the rider hidden it cuts to the bar camera as before; a crash takes the head back into the picture
  const rider = riderOf();
  const stage = stageOf({ rider });
  let eyes = 0;
  let ridden = 0;
  let pose = null;
  for (pose of rideOf(7, 120, 200, true)) {
    rider.at(pose);
    stage.step(pose);
    assert.equal(rider.head, true, `the head at ${pose.sRef.toFixed(1)} m in the ${stage.cameras.shot}`);
    if (stage.cameras.shot === 'bar') eyes++;
    if (stage.cameras.shot === 'chaseLow' && pose.sRef > 140) ridden++;
  }
  assert.ok(eyes === 0 && ridden > 60, `${eyes} frames from the eyes, ${ridden} in the low chase in their place`);
  {
    const hidden = riderOf();
    hidden.shown = false;
    const plain = stageOf({ rider: hidden });
    let bars = 0;
    for (const p of rideOf(7, 120, 200, true)) {
      hidden.at(p);
      plain.step(p);
      if (plain.cameras.shot === 'bar') bars++;
    }
    assert.ok(bars > 60, `with the rider hidden ${bars} frames from the bar camera`);
  }
  for (pose of rideOf(7, 200, 205, true)) {
    rider.at(pose);
    stage.step(pose);
  }
  stage.cameras.set('bar');
  rider.at(pose);
  stage.step(pose);
  assert.equal(rider.head, false);
  stage.session.phase = 'tumbling';
  rider.at(pose);
  stage.step(pose);
  assert.equal(stage.cameras.shot, 'crash');
  assert.equal(rider.head, true, 'the crash view shows the head');
});

test('trail cameras: no camera stands in the rider: each keeps 0.15 m from the body, also where its shot would put it inside', () => {
  for (const name of ['director', 'chase', 'wheel', 'side', 'drone', 'orbit']) {
    const rider = riderOf();
    const stage = stageOf({ rider });
    stage.cameras.set(name);
    let least = Infinity;
    for (const pose of rideOf(9)) {
      rider.at(pose);
      stage.step(pose);
      const shot = stage.cameras.shot;
      if (shot === 'bar') continue;
      least = Math.min(least, bodyGap(rider, stage.camera.position));
      assert.ok(least >= BODY_CLEAR - 1e-6, `${name} in the ${shot} at ${pose.sRef.toFixed(1)} m: ${least.toFixed(3)} m from the body`);
    }
  }
  // the rider's head right where the chase would stand: the camera goes round it, and stays over the ground; the shake left out, as it comes after
  for (const s of [60, 230, 505]) {
    const rider = riderOf();
    const stage = stageOf({ rider, reduced: true });
    stage.cameras.set('chase');
    const pose = poseAt(s, 7);
    rider.at(pose);
    const plan = evaluate('chase', pose, course, WIDE, 0).position;
    const k = HEAD * 4;
    rider.spheres.set([plan[0] + 0.05, plan[1] - 0.1, plan[2], 0.3], k);
    rider.radius = Math.hypot(plan[0] - rider.centre[0], plan[1] - rider.centre[1], plan[2] - rider.centre[2]) + 0.3;
    stage.step(pose, FRAME, false, bikePoint(pose, MIDDLE));
    const p = stage.camera.position;
    assert.ok(bodyGap(rider, p) >= BODY_CLEAR - 1e-6, `${bodyGap(rider, p).toFixed(3)} m from the body at ${s} m`);
    assert.ok(stage.above() >= CLEARANCE - 1e-6);
  }
});

test('trail cameras: the crash view stands still and keeps the bike and the rider thrown off it in the picture', () => {
  for (const aspect of [WIDE, TALL]) {
    for (const s0 of [60, 280, 446, 600]) {
      const rider = riderOf();
      const stage = stageOf({ aspect, rider });
      let pose = null;
      for (pose of rideOf(7, s0 - 2, s0, true)) {
        rider.at(pose);
        stage.step(pose);
      }
      stage.session.phase = 'tumbling';
      let place = null;
      let lens = 0;
      let moves = 0;
      for (let i = 0; i < 72; i++) {
        // thrown 3 m on and 1.5 m to the side over the first second, and down onto the ground
        const u = Math.min(i / 60, 1);
        rider.at(pose, 15, [3 * u, -0.8 * u, 1.5 * u]);
        stage.step(pose);
        assert.equal(stage.cameras.shot, 'crash');
        const p = stage.camera.position;
        if (place && p.distanceTo(place) > 1e-9) moves++;
        place = p.clone();
        assert.ok(stage.camera.fov >= lens - 1e-9 && stage.camera.fov <= (aspect > 1 ? 80 : 95) + 1e-9, `the lens only opens: ${stage.camera.fov.toFixed(1)}`);
        lens = stage.camera.fov;
        for (const [what, point] of [['bike', bikePoint(pose, MIDDLE)], ['rider', [...rider.centre]]]) {
          const q = stage.see(point);
          assert.ok(q.depth > 1 && Math.abs(q.x) < 0.9 && Math.abs(q.y) < 0.9, `the ${what} in the crash view at ${s0} m: ${q.x.toFixed(2)}, ${q.y.toFixed(2)}`);
        }
        assert.ok(stage.above() >= CLEARANCE - 1e-6 && stage.gap() >= PUSH_CLEAR - 1e-4 && bodyGap(rider, stage.camera.position) >= BODY_CLEAR - 1e-6);
      }
      // it stands, unless a trunk comes between and it moves round it once or twice
      assert.ok(moves <= 2, `${moves} moves at ${s0} m`);
    }
  }
});

test('trail cameras: with reduced motion nothing shakes and no lens opens; on a paused page the picture stands', () => {
  const calm = stageOf({ reduced: true });
  const lively = stageOf();
  const out = evaluate('chase', poseAt(0), course, WIDE, 0);
  calm.cameras.set('chase');
  lively.cameras.set('chase');
  let apart = 0;
  let pose = null;
  for (let s = 300; s < 380; s += 9 * FRAME) {
    pose = poseAt(s, 9);
    calm.step(pose);
    lively.step(pose);
    evaluate('chase', pose, course, WIDE, 0, out);
    assert.equal(calm.camera.fov, SHOTS.chase.fov);
    assert.ok(Math.hypot(calm.camera.position.x - out.position[0], calm.camera.position.y - out.position[1], calm.camera.position.z - out.position[2]) < 1e-9, `at ${s.toFixed(1)} m the calm camera is on its rail`);
    apart = Math.max(apart, calm.camera.position.distanceTo(lively.camera.position));
  }
  assert.ok(apart > 0.5 * MOTION.amplitude && apart <= 2 * MOTION.amplitude, `the shake moved the other camera by up to ${(apart * 1000).toFixed(2)} mm`);
  assert.ok(lively.camera.fov > SHOTS.chase.fov + 3 && lively.camera.fov <= SHOTS.chase.fov + SHOTS.chase.rush + 1e-9, `its lens opened to ${lively.camera.fov.toFixed(2)}`);

  // the same pose again and again, as the page gives it while paused: also the shake stands
  const at = lively.camera.position.clone();
  const view = lively.camera.quaternion.clone();
  for (let i = 0; i < 30; i++) {
    lively.step(pose, FRAME, true);
    assert.ok(lively.camera.position.equals(at) && lively.camera.quaternion.equals(view), `paused frame ${i}`);
  }
  // and where the scene runs the rig itself, by the pose alone
  const plain = stageOf();
  plain.cameras.set('side');
  for (const p of rideOf(9, 280, 300, true)) plain.place((pose = p));
  at.copy(plain.camera.position);
  for (let i = 0; i < 30; i++) {
    plain.place(pose);
    assert.ok(plain.camera.position.equals(at), `frame ${i} of the pose that stands`);
  }
});

test('trail cameras: where the scene runs the rig itself, the take-over leaves the camera to it and the name is the free camera', () => {
  const stage = stageOf();
  stage.cameras.set('chase');
  let pose = null;
  for (pose of rideOf(7, 280, 300, true)) stage.place(pose);
  assert.equal(stage.cameras.shot, 'chase');
  stage.cameras.takeOver();
  assert.equal(stage.cameras.name, 'orbit');
  const at = stage.camera.position.clone();
  stage.place(poseAt(300.2, 7));
  assert.ok(stage.camera.position.equals(at), 'the camera is the rig\'s');
  assert.equal(stage.cameras.shot, 'orbit');
  assert.equal(stage.cameras.set('chase'), true);
  stage.place(poseAt(300.4, 7));
  assert.equal(stage.cameras.shot, 'chase');
  assert.ok(!stage.camera.position.equals(at));
});

test('trail cameras: a side camera held by name moves without a step along the whole course, lanes included', () => {
  const out = evaluate('side', poseAt(0), course, WIDE, 0);
  for (const id of ['side', 'sideUphill']) {
    let last = null;
    let worst = 0;
    for (let s = 0; s <= course.finish; s += 0.05) {
      evaluate(id, poseAt(s, 7), course, WIDE, 0, out);
      if (last) worst = Math.max(worst, Math.hypot(out.position[0] - last[0], out.position[1] - last[1], out.position[2] - last[2]));
      last = out.position.slice();
    }
    assert.ok(worst < 0.25, `${id}: ${worst.toFixed(3)} m in 0.05 m of riding`);
  }
});

test('trail cameras: a side camera held by name passes the trunks in its way without leaps', () => {
  const stage = stageOf();
  stage.cameras.set('side');
  const last = new THREE.Vector3();
  let leaps = 0;
  let worst = 0;
  let frames = 0;
  for (const pose of rideOf(9)) {
    last.copy(stage.camera.position);
    stage.step(pose);
    if (frames++ === 0) continue;
    const more = stage.camera.position.distanceTo(last) - pose.speed * FRAME * 1.5;
    if (more > 0.15) leaps++;
    worst = Math.max(worst, more);
  }
  assert.ok(leaps <= 12 && worst < 2.5, `${leaps} moves of more than 0.15 m beyond the ride's own, the largest ${worst.toFixed(2)} m, in ${frames} frames`);
});

// ------------------------------------------------------------ allocation

// Bytes of heap per evaluate call, measured in a process of its own: the least over several runs, per shot, in both orientations.
function heapPerCall() {
  const code = `
    import { createCourse } from ${JSON.stringify(new URL('../src/trail/course.js', import.meta.url).href)};
    import { SHOTS, evaluate, eyeView } from ${JSON.stringify(new URL('../src/trail/shots.js', import.meta.url).href)};
    // two courses and many poses, so nothing is compiled for one object alone
    const courses = [createCourse(), createCourse({ seed: 3 })];
    const poses = [];
    for (let i = 0; i < 512; i++) poses.push({ sRef: 2 + i * 1.3871, speed: 5 + (i % 9) * 0.511, heading: 0.01 * i, slope: -0.05 - (i % 5) * 0.0113, lean: ((i % 13) - 6) * 0.071, steer: 0, place: null, matrix: null });
    const out = evaluate('chase', poses[0], courses[0], 1.5, 0);
    const ids = [...Object.keys(SHOTS), 'director', 'eye'];
    // the rider's eye and head axes as the scene keeps them
    const eye = new Float64Array([3, 1.6, -2]);
    const forward = new Float64Array([0.95, -0.26, 0.1]);
    const up = new Float64Array([0.26, 0.96, 0]);
    function run(id, aspect, n, course) {
      let sum = 0;
      if (id === 'eye') for (let i = 0; i < n; i++) sum += eyeView(eye, forward, up, aspect, out).fov;
      else for (let i = 0; i < n; i++) sum += evaluate(id, poses[i & 511], course, aspect, 0.5, out).fov;
      return sum;
    }
    // warm-up: every shot on both courses, which also fills the wheel camera's table of the ground beside the tread
    for (let pass = 0; pass < 2; pass++) for (const id of ids) for (const aspect of [1.78, 0.46]) for (const course of courses) run(id, aspect, 20000, course);
    const calls = 4000;
    const bytes = {};
    for (const id of ids) {
      let worst = 0;
      for (const aspect of [1.78, 0.46]) {
        let least = Infinity;
        for (let k = 0; k < 8; k++) {
          const before = process.memoryUsage().heapUsed;
          run(id, aspect, calls, courses[k & 1]);
          const grown = process.memoryUsage().heapUsed - before;
          // a collection in the middle of a run makes it negative; such a run says nothing
          if (grown >= 0 && grown < least) least = grown;
        }
        worst = Math.max(worst, least / calls);
      }
      bytes[id] = worst;
    }
    console.log(JSON.stringify(bytes));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail shots: evaluate and the rider view allocate nothing after warm-up', () => {
  const bytes = heapPerCall();
  assert.equal(Object.keys(bytes).length, Object.keys(SHOTS).length + 2);
  // one boxed number per call would be 16 bytes; reading the heap size itself costs a few hundred bytes per run
  for (const id in bytes) assert.ok(bytes[id] < 2, `${id}: ${bytes[id] === null ? 'no clean run' : bytes[id].toFixed(2)} bytes per call`);
});

// ------------------------------------------------------------------ slow

test('trail shots, slow: on a real ride at cruise 9 every director shot lasts 2.5 s or more, and no less than the schedule says', { skip: SLOW }, async () => {
  const { createBikeSim } = await import('../src/physics/bike-sim.js');
  const { createProfileTerrain } = await import('../src/trail/profile-terrain.js');
  const { createRider } = await import('../src/trail/rider.js');
  const { createSession } = await import('../src/trail/session.js');
  const { createPose } = await import('../src/trail/pose.js');
  for (const cruise of [9, 7, 5]) {
    const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points: course.profilePoints(), features: course.features }) });
    sim.controls.riderMass = 80;
    const rider = createRider({ sim, course });
    rider.cruise = cruise;
    const session = createSession({ sim, course, rider });
    const pose = createPose({ sim, course });
    const intent = { brake: false, pedal: false, held: false };
    session.spawn({ at: 0 });
    pose.snap();
    // seconds since the spawn at which each row begins; the last entry is the stop
    const began = new Map();
    let time = 0;
    let fastest = 0;
    let lowest = Infinity;
    const out = evaluate('chase', poseAt(0), course, WIDE, 0);
    while (session.phase !== 'finished' && time < 300) {
      session.beforeStep(1 / 60, intent);
      sim.step(1 / 60);
      const p = pose.update(1 / 60, false);
      const row = directorRow(p.sRef);
      if (!began.has(row)) began.set(row, time);
      time += 1 / 60;
      fastest = Math.max(fastest, p.speed);
      // the cameras of the run itself, with the pose the real bike has
      for (const aspect of [WIDE, TALL]) {
        evaluate('director', p, course, aspect, time - began.get(row), out);
        lowest = Math.min(lowest, out.position[1] - course.groundY(out.position[0], out.position[2]));
      }
    }
    assert.equal(session.phase, 'finished', `cruise ${cruise}`);
    assert.equal(began.size, DIRECTOR.length, 'every shot was on');
    assert.ok(lowest >= CLEARANCE, `lowest camera of the run: ${lowest.toFixed(3)} m`);
    // at cruise 5 the bike coasts faster than its cruise down the steep grades, so the quick test's schedule says nothing there
    const scheduled = cruise >= 7;
    if (scheduled) assert.ok(fastest <= OVERSHOOT * cruise, `cruise ${cruise}: top speed ${fastest.toFixed(2)} m/s is inside the overshoot the quick test allows`);
    for (let i = 0; i < DIRECTOR.length; i++) {
      const row = DIRECTOR[i];
      const lasted = (i + 1 < DIRECTOR.length ? began.get(DIRECTOR[i + 1]) : time) - began.get(row);
      assert.ok(lasted >= MIN_SHOT, `cruise ${cruise}: ${row.shot} from ${row.from} m lasted ${lasted.toFixed(2)} s`);
      const least = scheduled ? rideTime(Math.max(row.from, 0), Math.min(row.to, course.finish), cruise) : 0;
      assert.ok(lasted >= least - 0.05, `cruise ${cruise}: ${row.shot} lasted ${lasted.toFixed(2)} s, the quick test counted on ${least.toFixed(2)} s`);
    }
  }
});

test('trail cameras, slow: on a real ride at cruise 5, 7 and 9 the cameras keep 0.3 m above the ground and out of every collider, the bike stays in the middle of the picture and no shot is shorter than 2.5 s', { skip: SLOW }, async () => {
  const { createBikeSim } = await import('../src/physics/bike-sim.js');
  const { createProfileTerrain } = await import('../src/trail/profile-terrain.js');
  const { createRider } = await import('../src/trail/rider.js');
  const { createSession } = await import('../src/trail/session.js');
  const { createPose } = await import('../src/trail/pose.js');
  const HOME = [0.16, 0.2, 0]; // the point of the frame the rig follows
  const m = new THREE.Matrix4();
  const centre = new THREE.Vector3();
  for (const cruise of [9, 7, 5]) {
    const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points: course.profilePoints(), features: course.features }) });
    sim.controls.riderMass = 80;
    const rider = createRider({ sim, course });
    rider.cruise = cruise;
    const session = createSession({ sim, course, rider });
    const pose = createPose({ sim, course });
    const intent = { brake: false, pedal: false, held: false };
    session.spawn({ at: 0 });
    pose.snap();
    // the director in both orientations, and every camera the owner can hold by name
    const stages = [['director', WIDE], ['director', TALL], ['chase', WIDE], ['bar', WIDE], ['wheel', WIDE], ['side', WIDE], ['drone', WIDE]].map(([name, aspect]) => {
      const stage = stageOf({ aspect, sim, session });
      stage.cameras.set(name);
      return { name, stage, shown: [], since: 0, share: {} };
    });
    let time = 0;
    while (session.phase !== 'finished' && time < 300) {
      session.beforeStep(FRAME, intent);
      sim.step(FRAME);
      const p = pose.update(FRAME, false);
      time += FRAME;
      m.fromArray(p.matrix);
      const middle = centre.fromArray(sim.pointWorld('frame', HOME)).applyMatrix4(m).toArray();
      for (const run of stages) {
        const { stage } = run;
        stage.step(p, FRAME, false, middle);
        const id = stage.cameras.shot;
        const where = `cruise ${cruise}, ${run.name}, ${id} at ${p.sRef.toFixed(1)} m`;
        if (id !== run.shown[run.shown.length - 1]) {
          if (run.shown.length > 1) assert.ok(time - run.since >= MIN_SHOT - 1e-9, `${where}: the shot before lasted ${(time - run.since).toFixed(2)} s`);
          run.shown.push(id);
          run.since = time;
        }
        assert.ok(stage.above() >= CLEARANCE - 1e-6, `${where}: ${stage.above().toFixed(3)} m above the ground`);
        assert.ok(stage.gap() >= PUSH_CLEAR - 1e-4, `${where}: ${stage.gap().toFixed(3)} m from a collider`);
        const seen = stage.see(middle);
        const tally = run.share[id] || (run.share[id] = [0, 0]);
        tally[0]++;
        if (seen.depth > 0 && Math.abs(seen.x) <= 0.8 && Math.abs(seen.y) <= 0.8) tally[1]++;
      }
    }
    assert.equal(session.phase, 'finished', `cruise ${cruise}`);
    for (const run of stages) {
      if (run.name === 'director') assert.deepEqual(run.shown, DIRECTOR.map((row) => row.shot), `cruise ${cruise}`);
      else assert.deepEqual(run.shown, [run.name]);
      for (const id in run.share) {
        if (SHOTS[id].kind === 'bar') continue;
        assert.ok(run.share[id][1] >= 0.99 * run.share[id][0], `cruise ${cruise}, ${run.name}, ${id}: the bike is in the middle 80 percent of the picture in ${((100 * run.share[id][1]) / run.share[id][0]).toFixed(1)} percent of ${run.share[id][0]} frames`);
      }
    }
  }
});

test('trail cameras, slow: on a real ride with the rider, every shot but its own eyes keeps the whole rider in the picture and stands out of its body; its eyes have the head hidden', { skip: SLOW }, async () => {
  const { createBikeSim } = await import('../src/physics/bike-sim.js');
  const { createTerrain } = await import('../src/physics/terrain.js');
  const { createSceneTerrain } = await import('../src/app/scene-terrain.js');
  const { createSpace } = await import('../src/app/space.js');
  const { createScenes } = await import('../src/app/scenes.js');
  const { createTrailScene } = await import('../src/trail/index.js');
  for (const [name, aspect] of [['director', WIDE], ['director', TALL], ['wheel', TALL], ['side', WIDE]]) {
    // the app around the trail scene as far as it reaches into it, without a renderer
    const studioTerrain = createTerrain();
    const ground = createSceneTerrain(studioTerrain);
    const sim = createBikeSim({ mode: 'upright', terrain: ground });
    const settings = { tool: 'drag', timeScale: 1, showRider: true, paused: false };
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, aspect, 0.02, 200);
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    const studioGround = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
    const root = new THREE.Group();
    scene.add(sun, sun.target, studioGround, root);
    let scenes = null;
    const rig = createCameraRig(camera, {
      groundHeight: (x, z) => (scenes ? scenes.current.groundHeight(x, z) : studioTerrain.height(x, z)),
      groundRef: () => (scenes ? scenes.current.groundRef() : 0),
    });
    rig.resize(aspect > 1 ? 1280 : 390, aspect > 1 ? 720 : 844);
    const app = { stats: { stepMs: 0 }, set(key, value) { settings[key] = value; return true; }, reset() { scenes.current.spawn({}); } };
    const ctx = {
      app, sim, ground, studioTerrain, space: createSpace(), settings,
      stage: { scene, camera, renderer: null, sun, hemi: new THREE.HemisphereLight(), fill: new THREE.DirectionalLight() },
      rig, bike: { root }, parts: null, overlays: null, interaction: { holding: false, cancel() {}, clearPins() {}, forget() {} }, keyboard: null, quality: null,
      emit() {}, applyTheme() {}, fit() {}, terrainView: { mesh: studioGround },
    };
    scenes = createScenes(ctx);
    scenes.register('trail', () => createTrailScene(ctx));
    const trail = await scenes.go('trail', { at: 0, cruise: 7, tier: 'desktop', cam: name, rider: true });
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const view = app.trail.riderView;
    let head = true;
    const show = view.showHead;
    view.showHead = (on) => {
      head = on;
      return show(on);
    };
    const state = { poses: sim.poses, act: { brakeFront: 0, brakeRear: 0, dropperLever: 0 }, time: sim.time, dt: 0 };
    const anchor = new THREE.Vector3();
    const v = new THREE.Vector3();
    const tan = () => Math.tan((camera.fov * DEG) / 2);
    const frames = {};
    let worst = Infinity;
    for (let i = 0; i < 60 * 240 && app.trail.session.phase !== 'finished'; i++) {
      trail.beforeStep(FRAME);
      sim.step(FRAME);
      state.dt = sim.time - state.time;
      state.time = sim.time;
      trail.pose(state, FRAME);
      ctx.space.toWorld(anchor.fromArray(sim.pointWorld('frame', [0.16, 0.2, 0])));
      if (!trail.camera(FRAME, anchor)) rig.update(FRAME, anchor);
      trail.present(FRAME, state.dt);
      camera.updateMatrixWorld();
      const shot = app.trail.cameras.shot;
      const where = `${name} ${aspect > 1 ? 'wide' : 'tall'}, ${shot} at ${ctx.space.sRef.toFixed(1)} m`;
      frames[shot] = (frames[shot] || 0) + 1;
      const p = camera.position;
      if (shot === 'bar') {
        assert.ok(Math.hypot(p.x - view.eye[0], p.y - view.eye[1], p.z - view.eye[2]) < 0.01, `${where}: at the eyes`);
        assert.equal(head, false, `${where}: the head hidden`);
        continue;
      }
      assert.equal(head, true, `${where}: the head shown`);
      const sp = view.spheres;
      for (let k = 0; k < sp.length; k += 4) {
        // the shake comes after the keep-out: 4 mm at most
        const gap = Math.hypot(p.x - sp[k], p.y - sp[k + 1], p.z - sp[k + 2]) - sp[k + 3];
        worst = Math.min(worst, gap);
        assert.ok(gap >= BODY_CLEAR - 0.005, `${where}: ${gap.toFixed(3)} m from the body`);
        v.set(sp[k], sp[k + 1], sp[k + 2]).applyMatrix4(camera.matrixWorldInverse);
        const depth = -v.z;
        v.applyMatrix4(camera.projectionMatrix);
        const ry = sp[k + 3] / (depth * tan());
        assert.ok(depth > 0.3 && Math.abs(v.x) + ry / camera.aspect <= 1 && Math.abs(v.y) + ry <= 1, `${where}: sphere ${k / 4} of the body at ${v.x.toFixed(2)}, ${v.y.toFixed(2)} is not all in the picture`);
      }
    }
    assert.equal(app.trail.session.phase, 'finished', name);
    if (name === 'director') assert.ok(!frames.bar && frames.chaseLow > 300 && frames.chaseHigh > 300, 'with the rider shown the director takes the ridden shots where the eye view was');
    assert.ok(worst >= BODY_CLEAR - 0.005, `${worst.toFixed(3)} m`);
  }
});

test('trail cameras, slow: knocked off the bike in the real scene, the crash view cuts at most twice and a trunk hides the rider for no more than its wait', { skip: SLOW }, async () => {
  const { createBikeSim } = await import('../src/physics/bike-sim.js');
  const { createTerrain } = await import('../src/physics/terrain.js');
  const { createSceneTerrain } = await import('../src/app/scene-terrain.js');
  const { createSpace } = await import('../src/app/space.js');
  const { createScenes } = await import('../src/app/scenes.js');
  const { createTrailScene } = await import('../src/trail/index.js');
  // 645: a trunk stands between the first place and where the rider lands, not between it and the middle of bike and rider
  for (const at of [345, 470, 645]) {
    const studioTerrain = createTerrain();
    const ground = createSceneTerrain(studioTerrain);
    const sim = createBikeSim({ mode: 'upright', terrain: ground });
    const settings = { tool: 'drag', timeScale: 1, showRider: true, paused: false };
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, WIDE, 0.02, 200);
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    const studioGround = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
    const root = new THREE.Group();
    scene.add(sun, sun.target, studioGround, root);
    let scenes = null;
    const rig = createCameraRig(camera, {
      groundHeight: (x, z) => (scenes ? scenes.current.groundHeight(x, z) : studioTerrain.height(x, z)),
      groundRef: () => (scenes ? scenes.current.groundRef() : 0),
    });
    rig.resize(1280, 720);
    const app = { stats: { stepMs: 0 }, set(key, value) { settings[key] = value; return true; }, reset() { scenes.current.spawn({}); } };
    const ctx = {
      app, sim, ground, studioTerrain, space: createSpace(), settings,
      stage: { scene, camera, renderer: null, sun, hemi: new THREE.HemisphereLight(), fill: new THREE.DirectionalLight() },
      rig, bike: { root }, parts: null, overlays: null, interaction: { holding: false, cancel() {}, clearPins() {}, forget() {} }, keyboard: null, quality: null,
      emit() {}, applyTheme() {}, fit() {}, terrainView: { mesh: studioGround },
    };
    scenes = createScenes(ctx);
    scenes.register('trail', () => createTrailScene(ctx));
    const trail = await scenes.go('trail', { at: at - 30, cruise: 7, tier: 'desktop', cam: 'director', rider: true });
    camera.aspect = WIDE;
    camera.updateProjectionMatrix();
    const view = app.trail.riderView;
    const colliders = buildScatter(app.trail.course).colliders;
    // a trunk or a boulder on the first 80 percent of the line from the camera to (x, z), as the crash view itself asks
    const hides = (x, z) => {
      const p = camera.position;
      const lx = x - p.x, lz = z - p.z;
      const l2 = lx * lx + lz * lz;
      for (let o = 0; o < colliders.length; o += 3) {
        const u = ((colliders[o] - p.x) * lx + (colliders[o + 1] - p.z) * lz) / l2;
        if (u > 0 && u < 0.8 && Math.abs((colliders[o] - p.x) * -lz + (colliders[o + 1] - p.z) * lx) / Math.sqrt(l2) < colliders[o + 2]) return true;
      }
      return false;
    };
    const state = { poses: sim.poses, act: { brakeFront: 0, brakeRear: 0, dropperLever: 0 }, time: sim.time, dt: 0 };
    const anchor = new THREE.Vector3();
    const v = new THREE.Vector3();
    const last = new THREE.Vector3();
    let knocked = false;
    let n = 0, hidden = 0, cuts = 0;
    for (let i = 0; i < 60 * 30; i++) {
      trail.beforeStep(FRAME);
      sim.step(FRAME);
      state.dt = sim.time - state.time;
      state.time = sim.time;
      trail.pose(state, FRAME);
      ctx.space.toWorld(anchor.fromArray(sim.pointWorld('frame', [0.16, 0.2, 0])));
      if (!trail.camera(FRAME, anchor)) rig.update(FRAME, anchor);
      trail.present(FRAME, state.dt);
      camera.updateMatrixWorld();
      if (!knocked && ctx.space.sRef >= at) {
        knocked = true;
        sim.applyImpulse('frame', sim.pointWorld('frame', [0, 0.25, 0]), [0, 0, 150]);
      }
      if (app.trail.cameras.shot !== 'crash') {
        if (n) break;
        continue;
      }
      const where = `knocked at ${at} m, crash frame ${n}`;
      if (n && camera.position.distanceTo(last) > 0.3) cuts++;
      last.copy(camera.position);
      n++;
      if (hides(view.centre[0], view.centre[2])) hidden++;
      for (const [what, point] of [['bike', ctx.space.toWorld(v.fromArray(sim.pointWorld('frame', [0, 0.3, 0]))).toArray()], ['rider', [...view.centre]]]) {
        v.fromArray(point).project(camera);
        assert.ok(v.z < 1 && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95, `${where}: the ${what} at ${v.x.toFixed(2)}, ${v.y.toFixed(2)}`);
      }
    }
    assert.ok(n > 60, `${at} m: ${n} frames of the crash view`);
    assert.ok(cuts <= 2, `${at} m: ${cuts} cuts in the crash`);
    // the view waits 0.3 s behind a trunk before it moves: up to a quarter of a crash of 1.6 s
    assert.ok(hidden <= 0.25 * n, `${at} m: the rider behind a trunk in ${hidden} of ${n} frames`);
  }
});

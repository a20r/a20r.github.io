// The trail cameras: the director's table and how long its shots last, where each camera stands and looks,
// and that no camera is ever in the ground or in a tree.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createCourse } from '../src/trail/course.js';
import { CAMERAS, MASKS, G, WHEELBASE } from '../src/trail/course-data.js';
import { buildScatter, eachCollider, pushOut } from '../src/trail/scatter.js';
import { SHOTS, DIRECTOR, MOTION, directorShot, directorRow, withoutDrone, evaluate, rush, shake } from '../src/trail/shots.js';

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
const MIDDLE = [0, 0.6, 0];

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

test('trail shots: the chase rides the centre line 4.6 m and 0.35 s behind, 1.6 m up, toward the outside of a bend', () => {
  const near = [0, 0];
  for (const v of [0, 5, 7, 9]) {
    for (let s = 10; s <= 700; s += 3.7) {
      const out = evaluate('chase', poseAt(s, v), course, WIDE, 0);
      course.fromWorld(out.position[0], out.position[2], near);
      const at = s - 4.6 - 0.35 * v;
      assert.ok(Math.abs(near[0] - at) < 0.02, `station ${near[0].toFixed(2)} for ${at.toFixed(2)} at ${v} m/s`);
      assert.ok(Math.abs(near[1]) <= 0.25 + 1e-6, `${near[1].toFixed(3)} m off the centre line at ${s}`);
      // kappa is positive in a left bend, whose outside is the right: d and kappa share their sign
      const kappa = course.curvature(at);
      if (Math.abs(kappa) > 1 / 14) assert.ok(Math.abs(near[1] - 0.25 * Math.sign(kappa)) < 1e-3, `fully outside in a tight bend at ${s}: ${near[1].toFixed(3)}`);
      if (Math.abs(kappa) < 1e-4) assert.ok(Math.abs(near[1]) < 0.01, 'on the centre line on a straight');
      assert.ok(Math.abs(out.position[1] - (railY(at) + 1.6)) < 1e-9, '1.6 m above the rail');
      const [X, Z] = course.position(s + 2.5);
      assert.ok(Math.hypot(out.target[0] - X, out.target[2] - Z) < 1e-9 && Math.abs(out.target[1] - (railY(s + 2.5) + 0.9)) < 1e-9, 'looks 2.5 m ahead of the bike, 0.9 m up');
      assert.equal(out.fov, 60);
    }
  }
  const tall = evaluate('chase', poseAt(100, 0), course, TALL, 0);
  const wide = evaluate('chase', poseAt(100, 0), course, WIDE, 0);
  assert.equal(tall.fov, 75);
  assert.ok(Math.abs(course.fromWorld(tall.position[0], tall.position[2])[0] - (100 - 5.2)) < 0.02, 'portrait stands 5.2 m back');
  assert.ok(Math.abs(tall.position[1] - wide.position[1] - (railY(100 - 5.2) + 1.9 - railY(100 - 4.6) - 1.6)) < 1e-9, 'and 1.9 m up');
  // the rail does not drop with the ledge: across the 0.3 m step it moves by less than a tenth of that per metre
  for (let s = 530; s < 560; s += 0.05) assert.ok(Math.abs(railY(s + 0.05) - railY(s)) < 0.02);
  // the other rail cameras
  for (const [id, back, up, fov] of [['chaseHigh', 5, 2.2, 50], ['chaseOver', 6, 3.2, 55], ['chaseLow', 3.8, 0.9, 60]]) {
    const out = evaluate(id, poseAt(505, 0), course, WIDE, 0);
    assert.ok(Math.abs(course.fromWorld(out.position[0], out.position[2])[0] - (505 - back)) < 0.02, `${id} stands ${back} m back`);
    assert.ok(Math.abs(out.position[1] - railY(505 - back) - up) < 1e-9, `${id} is ${up} m up`);
    assert.equal(out.fov, fov);
  }
});

test('trail shots: the opening stands ahead and to the right of the bike inside the cleared corridor, pans with it and ends exactly on the chase', () => {
  const { ahead, right, up, hold, until } = SHOTS.opening;
  assert.deepEqual([ahead, up, SHOTS.opening.fov, SHOTS.opening.portrait.fov], [3.2, 0.5, 38, 50], 'the first picture of the plan');
  // push-out starts 0.25 m from a trunk, and no trunk surface is nearer the centre line than the corridor mask
  assert.ok(right > 0.5 && right <= MASKS.corridor - 0.25 + 1e-9, `${right} m to the right`);
  const rest = poseAt(0, 0);
  const start = evaluate('opening', rest, course, WIDE, 0);
  const local = course.fromWorld(start.position[0], start.position[2]);
  assert.ok(Math.abs(local[0] - ahead) < 1e-6 && Math.abs(local[1] - right) < 1e-6, `ahead and to the right: ${fmt(local)}`);
  assert.ok(Math.abs(start.position[1] - (railY(ahead) + up)) < 1e-9, '0.5 m above the trail');
  assert.equal(start.fov, 38);
  assert.equal(evaluate('opening', rest, course, TALL, 0).fov, 50);
  const seen = project(start, WIDE, bikePoint(rest, MIDDLE));
  assert.ok(Math.abs(seen.x) < 0.05 && Math.abs(seen.y) < 0.05 && seen.depth > 3, 'it looks back at the bike');
  // the sun stands ahead and to the right, so the camera has it behind
  const sun = [0.72, 0.342, 0.604];
  const view = [start.target[0] - start.position[0], start.target[1] - start.position[1], start.target[2] - start.position[2]];
  assert.ok(view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2] < -0.8 * Math.hypot(...view), 'the opening is front lit');

  // the speed the bike has from rest: 0.9 m/s^2 at first, measured 4.4 m/s at 8.4 m
  const speedAt = (s) => Math.sqrt(2 * 1.1 * Math.max(s, 0));
  for (const aspect of [WIDE, TALL]) {
    let last = null;
    for (let s = 0; s <= until + 1e-9; s += 0.05) {
      const pose = poseAt(s, speedAt(s));
      const out = evaluate('opening', pose, course, aspect, 0);
      const d = course.fromWorld(out.position[0], out.position[2]);
      assert.ok(Math.abs(d[1]) <= right + 1e-6 && d[1] > -1e-6, `inside the corridor, never left of the centre line: ${d[1].toFixed(3)} at ${s.toFixed(2)}`);
      const middle = bikePoint(pose, MIDDLE);
      const gap = Math.hypot(out.position[0] - middle[0], out.position[1] - middle[1], out.position[2] - middle[2]);
      assert.ok(gap > 0.6, `${gap.toFixed(2)} m from the middle of the bike at ${s.toFixed(2)}`);
      if (s <= hold) {
        assert.deepEqual(out.position, start.position, 'it stands still until the bike has gone by');
        assert.equal(out.fov, aspect > 1 ? 38 : 50);
        if (aspect > 1) {
          const at = project(out, aspect, out.subject);
          assert.ok(Math.abs(at.x) < 1e-6 && Math.abs(at.y) < 1e-6, 'the bike is dead centre');
        }
      } else {
        const at = project(out, aspect, middle);
        assert.ok(at.depth > 0.5 && Math.abs(at.x) < 0.3 && at.y > -0.85 && at.y < 0.3, `the bike stays in the picture: ${at.x.toFixed(2)}, ${at.y.toFixed(2)} at ${s.toFixed(2)}`);
      }
      if (last) {
        assert.ok(d[0] >= last.station - 1e-6, `it never rolls back: ${d[0].toFixed(3)} after ${last.station.toFixed(3)}`);
        assert.ok(out.position[1] - railY(d[0]) >= last.height - 1e-6, 'it never sinks');
        assert.ok(out.fov >= last.fov - 1e-9 && out.fov <= (aspect > 1 ? 60 : 75) + 1e-9, 'the lens only opens');
        // the bike covers 0.05 m between samples: the camera never moves more than twice that
        assert.ok(Math.hypot(out.position[0] - last.position[0], out.position[1] - last.position[1], out.position[2] - last.position[2]) < 0.1, `no jump at ${s.toFixed(2)}`);
      }
      last = { position: [...out.position], fov: out.fov, station: d[0], height: out.position[1] - railY(d[0]) };
    }
  }
  // where the director cuts to the chase the cut shows nothing, at any speed and in both orientations
  for (const v of [0, 2.8, 4.6, 6, 9]) {
    for (const aspect of [WIDE, TALL]) {
      for (const s of [until, until + 0.5, 300]) {
        const a = evaluate('opening', poseAt(s, v), course, aspect, 3.4);
        const b = evaluate('chase', poseAt(s, v), course, aspect, 0);
        for (let k = 0; k < 3; k++) {
          assert.ok(Math.abs(a.position[k] - b.position[k]) < 1e-9, `position ${k} at ${v} m/s`);
          assert.ok(Math.abs(a.target[k] - b.target[k]) < 1e-9, `target ${k} at ${v} m/s`);
        }
        assert.ok(Math.abs(a.fov - b.fov) < 1e-9);
      }
    }
  }
  assert.equal(directorRow(until - 0.01).shot, 'opening');
  assert.equal(directorRow(until - 0.01).to, until, 'the move is complete where the table cuts');
  assert.equal(directorRow(until).shot, SHOTS.opening.then);
});

test('trail shots: the bar camera shows the bar and the front tyre and rolls with 30 percent of the lean', () => {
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
    assert.ok(Math.abs(d[0] - (s - 0.4)) < 0.02 && Math.abs(d[1] - 1.6 * Math.sin(0.3 * lean)) < 0.01, `stands over the bike: ${fmt(d)}`);
    // straight ahead, 14 degrees down plus 30 percent of the slope
    const fall = (out.position[1] - out.target[1]) / Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2]);
    assert.ok(Math.abs(Math.atan(fall) - (14 * DEG - 0.3 * pose.slope)) < 1e-9, 'pitch');
    const ahead = [Math.cos(pose.heading), -Math.sin(pose.heading)];
    const flat = Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2]);
    assert.ok(((out.target[0] - out.position[0]) * ahead[0] + (out.target[2] - out.position[2]) * ahead[1]) / flat > 0.9995, 'looks along the heading');
    assert.equal(out.fov, 80);
    assert.equal(evaluate('bar', pose, course, TALL, 0).fov, 90);
  }
  // the horizon stays in the upper half of the picture on the steepest grade
  const steep = poseAt(350, 7);
  const out = evaluate('bar', steep, course, WIDE, 0);
  const far = project(out, WIDE, [out.position[0] + 1000 * Math.cos(steep.heading), out.position[1], out.position[2] - 1000 * Math.sin(steep.heading)]);
  assert.ok(far.y > 0.1 && far.y < 0.6, `horizon at ${far.y.toFixed(2)}`);
});

test('trail shots: the wheel camera stays inside the cleared corridor, low beside the tread, and frames the front axle', () => {
  const near = [0, 0];
  for (const v of [0, 7.5]) {
    for (let s = 0; s <= 712; s += 0.5) {
      const pose = poseAt(s, v);
      const out = evaluate('wheel', pose, course, WIDE, 0);
      course.fromWorld(out.position[0], out.position[2], near);
      // push-out starts 0.25 m from a trunk, and no trunk surface is nearer the centre line than the corridor mask
      assert.ok(Math.abs(near[1]) <= MASKS.corridor - 0.25 + 1e-6 && near[1] > 0.5, `${near[1].toFixed(3)} m to the downhill side at ${s}`);
      assert.ok(Math.abs(near[0] - (s + WHEELBASE / 2 + 1.1)) < 0.02, 'ahead of the front axle');
      // the front axle: 0.37 m above the tread under it, leaning with the bike
      const [X, Z] = course.position(s + WHEELBASE / 2);
      const tip = 0.37 * Math.sin(pose.lean);
      const axle = [X + tip * Math.sin(pose.heading), course.macro(s + WHEELBASE / 2) + 0.37 * Math.cos(pose.lean), Z + tip * Math.cos(pose.heading)];
      const seen = project(out, WIDE, axle);
      // the camera aims at the tread with each step spread out, so across the ledge the axle moves in the picture
      const slack = course.steps.some((st) => Math.abs(s + WHEELBASE / 2 - st.s) < 3.5) ? 0.35 : 0.03;
      assert.ok(Math.abs(seen.x) < 0.03 && Math.abs(seen.y) < slack, `axle at ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)} at ${s}`);
      assert.ok(seen.depth > 1.1 && seen.depth < 1.6, `1.3 m from the axle: ${seen.depth.toFixed(2)}`);
      const above = out.position[1] - course.groundY(out.position[0], out.position[2]);
      assert.ok(above >= 0.4 && out.position[1] - course.macro(near[0]) < 1.0, `low: ${above.toFixed(2)} m over its ground at ${s}`);
    }
  }
  // beside the bridge it holds its height over the tread and does not sink into the brook
  const out = evaluate('wheel', poseAt(433, 7), course, WIDE, 0);
  const s = course.fromWorld(out.position[0], out.position[2])[0];
  assert.ok(out.position[1] - course.macro(s) > 0.05, 'level with the deck');
  assert.equal(out.fov, 45);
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

test('trail shots: the drone looks down at about 55 degrees from 12 m up and 8 m back', () => {
  for (let s = 190; s <= 246; s += 2) {
    const pose = poseAt(s, 7);
    const out = evaluate('drone', pose, course, WIDE, 0);
    const at = course.fromWorld(out.position[0], out.position[2]);
    assert.ok(Math.abs(at[0] - (s - 8)) < 0.02 && Math.abs(at[1]) < 1e-6, 'on the centre line 8 m back');
    assert.ok(Math.abs(out.position[1] - railY(s - 8) - 12) < 1e-9);
    const down = Math.atan2(out.position[1] - out.target[1], Math.hypot(out.target[0] - out.position[0], out.target[2] - out.position[2])) / DEG;
    assert.ok(down > 52 && down < 58, `${down.toFixed(1)} degrees down at ${s}`);
    const seen = project(out, WIDE, bikePoint(pose, MIDDLE));
    assert.ok(Math.abs(seen.x) < 0.12 && Math.abs(seen.y) < 0.12, 'the bike is in the middle');
    assert.equal(out.fov, 50);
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

// ------------------------------------------------------------ allocation

// Bytes of heap per evaluate call, measured in a process of its own: the least over several runs, per shot, in both orientations.
function heapPerCall() {
  const code = `
    import { createCourse } from ${JSON.stringify(new URL('../src/trail/course.js', import.meta.url).href)};
    import { SHOTS, evaluate } from ${JSON.stringify(new URL('../src/trail/shots.js', import.meta.url).href)};
    // two courses and many poses, so nothing is compiled for one object alone
    const courses = [createCourse(), createCourse({ seed: 3 })];
    const poses = [];
    for (let i = 0; i < 512; i++) poses.push({ sRef: 2 + i * 1.3871, speed: 5 + (i % 9) * 0.511, heading: 0.01 * i, slope: -0.05 - (i % 5) * 0.0113, lean: ((i % 13) - 6) * 0.071, steer: 0, place: null, matrix: null });
    const out = evaluate('chase', poses[0], courses[0], 1.5, 0);
    const ids = [...Object.keys(SHOTS), 'director'];
    function run(id, aspect, n, course) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += evaluate(id, poses[i & 511], course, aspect, 0.5, out).fov;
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

test('trail shots: evaluate allocates nothing after warm-up', () => {
  const bytes = heapPerCall();
  assert.equal(Object.keys(bytes).length, Object.keys(SHOTS).length + 1);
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

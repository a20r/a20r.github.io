// Owner: W8. The trail cameras: places the director's shots and the cameras held by name on the page's camera, cuts between them, keeps them out of trunks and off the ground, and hands the camera to the orbit rig and back.

import { Quaternion, Vector3 } from 'three';
import { SHOTS, MOTION, directorRow, withoutDrone, evaluate, eyeView, rush, shake } from './shots.js';
import { TIERS } from './tiers.js';
import { RECORD } from './scatter.js';

export const CAMERA_NAMES = ['director', 'chase', 'bar', 'wheel', 'orbit']; // the order cycle() steps through
const BY_NAME_ONLY = ['side', 'drone']; // reachable through set(), as the address parameter needs

const DEG = Math.PI / 180;
const MIN_SHOT = 2.5; // s of riding the director holds a shot at the least
const CUT_BACK = 1; // m a bike rolling backwards has to be behind a cut before the director cuts back
const AIR_WAIT = 1.5; // s at most a cut waits for a tyre to land
const JUMP = 3; // m along the trail in one frame: the bike was put somewhere else, or the cameras were not asked for a while
const SPEED_TIME = SHOTS.chase.lag; // s, low-pass of the speed that sets how far back a rail camera stands
const BAR_TIME = SHOTS.bar.smooth; // s, low-pass of the lean and the slope the bar camera follows
const RUSH_TIME = 1; // s, low-pass of the speed the lens opens with: slow, so the lens does not breathe with every brake
const PUSH_TIME = 0.2; // s, low-pass of the way a camera is moved out of a trunk
const STUCK = 1.6; // m further from its place than the shortest way out, and a camera held up by a row of colliders jumps it
const LENS_TIME = 0.4; // s for the lens to ease to the free camera's
const RESUME_AFTER = 10; // s without a camera command after which a paused director takes the camera back
const CLEARANCE = 0.3; // m a camera keeps above the ground
const CRASH_HOLD = 4; // s at most the crash view stays when no respawn follows
const SIGHT = { points: 16, reach: 0.8, rounds: 10, margin: 1.25, least: 0.1 }; // the crash view's line to the bike: points tested on it, the share of the line they span, tries, how much further than needed it slides, and m it slides at the least
const NO_RECORDS = new Float32Array(0);
const STEMS = { bike: 1, stem: 0.15, under: 0.4 }; // the wedge to the bike: m of bike either side of the line at its end, m kept from a stem or trunk, and m a sapling's top may stand under the line and still hide nothing
const LONGEST = 0.25; // s, the longest frame the filters take in one step
const RIG_FLOOR = 0.06; // m over the scene's reference line: lower than this the rig's orbit does not stand
const RIG_LOWEST = -20 * DEG; // and it does not look up at the bike more steeply than this
const BODY_CLEAR = 0.15; // m every camera but the rider's own keeps from the rider's body
const EYE_SNAP = 0.5; // the low-passed head axes start again from the head's own where they differ by more than this (about 30 degrees)
const CRASH_ROOM = 0.6; // m of the picture kept round the bike and round the rider in the crash view
const CRASH_WIDEST = 80; // degrees, the widest the crash view's lens opens to keep both in the picture
const BIKE_HALF = 1.1; // m from the middle of the bike to past the end of either tyre
const CRASH_BLOCKED = 0.3; // s a trunk may stand between the crash view and the crash before the view moves round it
const SLOT_LEAD = 10; // m before a cut of the director from which Fiona is sent to her slot under the shot to come

// filter states and timers live in one array: a number kept in a closure variable is boxed at every write
const LAST_S = 0, LAST_V = 1, SPEED = 2, RUSH = 3, LEAN = 4, SLOPE = 5, OFF_X = 6, OFF_Z = 7, HELD = 8, AIR = 9, CLOCK = 10, TIME = 11, IDLE = 12, CRASHED = 13, RISE = 14, RISE_EL = 15, LENS = 16, SIDE_X = 17, SIDE_Z = 18, CRASH_FOV = 19, HOLD_X = 20, HOLD_Y = 21, HOLD_Z = 22, BLOCKED = 23;

const number = (x) => (x - x === 0 ? x : 0);

// sim: optional, for the tyres' contact (a cut waits while both are in the air). parts: optional, the parts module or a function that returns it once it is there (a selected part hands the camera to the owner).
// rider: optional, the rider's view of index.js (shown, spheres, centre, radius, eye, forward, up, showHead): the bar camera becomes its eyes, every other camera keeps out of its body and the crash view keeps it in the picture.
// dog: optional, Fiona's view of dog.js (shown, spheres, centre, radius, eye, at): the shots are taken as they are with her, the director takes its shot of her, and every camera keeps out of her body.
export function createCameras({ camera, rig, course, scenery, sim = null, parts = null, rider = null, dog = null }) {
  const shot = { position: [0, 0, 0], target: [0, 0, 0], fov: camera.fov, up: [0, 1, 0], subject: [0, 0, 0], shot: '', from: 0, to: 0 };
  // the pose the shots are given: the speed low-passed, and for the bar camera the lean and the slope
  const view = { sRef: 0, speed: 0, heading: 0, slope: 0, lean: 0, steer: 0, place: null, matrix: null };
  const mem = new Float64Array(24);
  mem[RISE] = LENS_TIME;
  mem[LAST_S] = NaN;
  mem[CLOCK] = NaN;
  const spot = new Vector3();
  const near = new Vector3();
  const probe = new Vector3(); // a place the crash view tries, apart from near, which the line tests move
  const turn = new Quaternion();
  const aim = new Quaternion();
  const jolt = [0, 0, 0];
  // the head's axes as the eye view follows them, low-passed
  const ahead = new Float64Array(3);
  const above = new Float64Array(3);
  let eyes = false; // the eye view has the head's axes to start from
  let headless = -1; // the rider's head as the cameras last set it: 1 hidden for the eye view, 0 shown, -1 not yet set
  const tyres = sim && sim.telemetry ? sim.telemetry.tyre : null;
  // asked once; its answer is read every frame, so a change of the system setting shows at once
  const reduce = typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const tier = scenery.env ? scenery.env.tier : null;
  let drone = !(TIERS[tier] && TIERS[tier].drone === false); // false: the high chase stands in for the drone
  let chosen = 'director'; // the camera asked for by name
  let free = false; // the owner has the camera, through the rig
  let first = false; // the next frame is the first of the free camera
  let kept = false; // the free camera starts from the picture on screen, not from its own shot
  let driven = false; // the last update ran the rig from here
  let row = null; // the director's row on screen
  let on = ''; // id of the shot on screen, 'orbit' while the rig has the camera
  let next = ''; // id of the director's shot to come, from SLOT_LEAD m before its cut
  let fresh = true; // the next shot placed is a cut: nothing eases into it
  let crashed = false;
  let saved = null; // the owner's view while the crash view has the camera
  let seen = rig ? rig.inputs : 0; // commands to the rig taken note of
  let phase = ''; // the session's at the last frame
  let looking = false; // the picture is the rider's own eye view this frame
  const selected = () => {
    const p = typeof parts === 'function' ? parts() : parts;
    return p ? p.selected : null;
  };
  let picked = selected(); // the part selected at the last frame
  let cutA = null; // the two ends of the cut-away line, shared with every leaf card
  let cutB = null;

  const name = () => (free ? 'orbit' : chosen);
  const airborne = () => !!tyres && !tyres.front.active && !tyres.rear.active;

  function set(next) {
    if (!CAMERA_NAMES.includes(next) && !BY_NAME_ONLY.includes(next)) return false;
    chosen = next;
    free = false;
    kept = false;
    row = null;
    fresh = true;
    if (rig) seen = rig.inputs;
    return true;
  }

  function cycle() {
    set(CAMERA_NAMES[(CAMERA_NAMES.indexOf(name()) + 1) % CAMERA_NAMES.length]);
    return name();
  }

  // The owner touched the camera: free orbit from the picture on screen. A director that was on is paused and comes back by itself.
  function takeOver() {
    mem[IDLE] = 0;
    if (free || crashed) return;
    // where the scene runs the rig nothing could give a paused director the camera back, so there the choice becomes the free camera
    if (!driven || chosen !== 'director') chosen = 'orbit';
    row = null;
    if (!driven) {
      kept = true;
      return;
    }
    free = true;
    first = true;
    mem[RISE] = sunk() ? 0 : LENS_TIME;
    mem[RISE_EL] = rig.elevation;
    // the rig has taken on the place the camera was moved to, so nothing is left to add to it
    mem[OFF_X] = 0;
    mem[OFF_Z] = 0;
  }

  // Back to the director at the shot for the present position.
  function resume() {
    set('director');
  }

  // The wide view of a crash, whatever camera was chosen; the camera of before returns with the respawn.
  function crashView() {
    if (crashed) return;
    crashed = true;
    mem[CRASHED] = 0;
    fresh = true;
    saved = free && rig ? rig.save() : null;
    mem[LENS] = camera.fov;
    mem[CRASH_FOV] = 0;
  }

  function endCrash() {
    crashed = false;
    fresh = true;
    row = null;
    // the owner's view around the bike, wherever the bike now stands
    if (saved) {
      rig.restore(saved);
      // a cut back, lens included
      camera.fov = mem[LENS];
      camera.updateProjectionMatrix();
    }
    saved = null;
    first = free;
    mem[RISE] = LENS_TIME;
    mem[OFF_X] = 0;
    mem[OFF_Z] = 0;
    if (rig) seen = rig.inputs;
  }

  // The settings of the ladder in tiers.js; only the drone is read.
  function apply(state) {
    drone = !state || state.drone !== false;
  }

  // The director's shot for the bike at s; tick: s of riding since the last frame.
  function direct(s, tick) {
    const want = directorRow(s);
    if (!row) {
      row = want;
      mem[HELD] = 0;
      mem[AIR] = 0;
      fresh = true;
    } else if (want !== row) {
      // a bike that rolls back over a cut does not flip the picture
      const back = want.from < row.from && s > row.from - CUT_BACK;
      const air = airborne() && mem[AIR] < AIR_WAIT;
      if (air) mem[AIR] += tick;
      if (!back && !air && mem[HELD] >= MIN_SHOT) {
        row = want;
        mem[HELD] = 0;
        mem[AIR] = 0;
        fresh = true;
      }
    }
    mem[HELD] += tick;
    // the row after this one, once the bike is near its cut
    const soon = directorRow(s + SLOT_LEAD);
    next = soon !== row && soon.from > row.from ? shotOf(soon) : '';
    return shotOf(row);
  }

  // A row's shot as the ride is shown: Fiona's where the row has one and she is shown, else the one for a ridden bike, else the plain one.
  function shotOf(r) {
    if (dog && dog.shown && r.dog) return r.dog;
    return rider && rider.shown ? r.ridden : r.shot;
  }

  // Moves a wanted camera place out of trunks and boulders and off the ground, in place. hold: the picture stands, and so does the way out.
  function clear(p, dt, hold) {
    const x = p.x;
    const z = p.z;
    if (fresh) {
      mem[OFF_X] = 0;
      mem[OFF_Z] = 0;
    } else if (!hold) {
      // what moved it last frame eases out; back on its own place in the end, to the last bit
      const k = Math.exp(-dt / PUSH_TIME);
      mem[OFF_X] = Math.abs(mem[OFF_X]) < 1e-4 ? 0 : mem[OFF_X] * k;
      mem[OFF_Z] = Math.abs(mem[OFF_Z]) < 1e-4 ? 0 : mem[OFF_Z] * k;
    }
    // the shortest way out of whatever stands on its place
    scenery.pushOut(p);
    if (mem[OFF_X] !== 0 || mem[OFF_Z] !== 0 || p.x !== x || p.z !== z) {
      // and the way out from where it stood: it keeps to the side of a trunk it took and slides round it
      near.set(x + mem[OFF_X], 0, z + mem[OFF_Z]);
      scenery.pushOut(near);
      const away = Math.hypot(near.x - x, near.z - z);
      // behind a fallen trunk that way never ends: then it lets go and takes the short one
      if (away <= Math.hypot(p.x - x, p.z - z) + STUCK) {
        p.x = near.x;
        p.z = near.z;
      }
      mem[OFF_X] = p.x - x;
      mem[OFF_Z] = p.z - z;
    }
    keepOff(p);
    const floor = scenery.groundHeight(p.x, p.z) + CLEARANCE;
    if (p.y < floor) p.y = floor;
  }

  // Moves a camera place out of the rider's body and out of Fiona's, in place. The eye view stands in the rider's head by design.
  function keepOff(p) {
    if (rider && rider.shown && !looking) outOf(p, rider);
    if (dog && dog.shown) outOf(p, dog);
  }

  // Straight out of every sphere of a body the place is in.
  function outOf(p, body) {
    const c = body.centre;
    const reach = body.radius + BODY_CLEAR;
    const cx = p.x - c[0], cy = p.y - c[1], cz = p.z - c[2];
    if (!(cx * cx + cy * cy + cz * cz < reach * reach)) return;
    const sp = body.spheres;
    // spheres overlap, so out of one can be into the next: a few rounds
    for (let round = 0; round < 4; round++) {
      let moved = false;
      for (let k = 0; k + 3 < sp.length; k += 4) {
        const dx = p.x - sp[k], dy = p.y - sp[k + 1], dz = p.z - sp[k + 2];
        const r = sp[k + 3] + BODY_CLEAR;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (!(d2 < r * r)) continue;
        const d = Math.sqrt(d2);
        if (d < 1e-6) p.y = sp[k + 1] + r;
        else {
          p.x = sp[k] + (dx * r) / d;
          p.y = sp[k + 1] + (dy * r) / d;
          p.z = sp[k + 2] + (dz * r) / d;
        }
        moved = true;
      }
      if (!moved) return;
    }
  }

  // The rider's head, helmet and glasses are hidden in its own eye view and only there.
  function head(hide) {
    if (!rider || typeof rider.showHead !== 'function') return;
    const want = hide ? 1 : 0;
    if (headless === want) return;
    headless = want;
    rider.showHead(!hide);
  }

  // The head's axes low-passed by the riding clock: the head moves less than the bike and this takes out the rest; a cut or a far jump starts again from the head.
  function follow(tick) {
    const f = rider.forward;
    const u = rider.up;
    const fx = f[0] - ahead[0], fy = f[1] - ahead[1], fz = f[2] - ahead[2];
    const ux = u[0] - above[0], uy = u[1] - above[1], uz = u[2] - above[2];
    if (fresh || !eyes || !(fx * fx + fy * fy + fz * fz + ux * ux + uy * uy + uz * uz < EYE_SNAP * EYE_SNAP)) {
      for (let k = 0; k < 3; k++) {
        ahead[k] = f[k];
        above[k] = u[k];
      }
      eyes = true;
      return;
    }
    if (!(tick > 0)) return;
    const w = 1 - Math.exp(-tick / SHOTS.bar.eye.turn);
    for (let k = 0; k < 3; k++) {
      ahead[k] += (f[k] - ahead[k]) * w;
      above[k] += (u[k] - above[k]) * w;
    }
  }

  // Where the crash view stands from now on: its plain place in spot, slid until it sees the bike, or the bike and the rider thrown off it.
  function hold() {
    const b = shot.subject;
    const bx = b[0], by = b[1], bz = b[2];
    const body = !!rider && rider.shown;
    // with a rider the line to the middle of the two, else to the rider, else to the bike: the first place that sees both, as a trunk can hide one and not the middle
    let sx = 0, sz = 0;
    for (let k = 0; k < (body ? 3 : 1); k++) {
      const w = k === 0 ? 0.5 : k === 1 ? 1 : 0;
      if (body) {
        b[0] = bx + (rider.centre[0] - bx) * w;
        b[1] = by + (rider.centre[1] - by) * w;
        b[2] = bz + (rider.centre[2] - bz) * w;
      }
      sight(spot);
      b[0] = bx;
      b[1] = by;
      b[2] = bz;
      if (k === 0) {
        sx = mem[SIDE_X];
        sz = mem[SIDE_Z];
      }
      if (!body) break;
      probe.set(spot.x + mem[SIDE_X], spot.y, spot.z + mem[SIDE_Z]);
      if (!hidden(probe)) {
        sx = mem[SIDE_X];
        sz = mem[SIDE_Z];
        break;
      }
    }
    mem[HOLD_X] = spot.x + sx;
    mem[HOLD_Y] = spot.y;
    mem[HOLD_Z] = spot.z + sz;
  }

  // True where a trunk or a boulder stands on the first 80 percent of the line from p to the bike, or to the rider.
  function hidden(p) {
    const b = shot.subject;
    return blocked(p, b[0], b[2]) || (!!rider && rider.shown && blocked(p, rider.centre[0], rider.centre[2]));
  }

  // a point of the line the push-out moves is in or beside a trunk
  function blocked(p, x, z) {
    for (let k = 1; k <= SIGHT.points; k++) {
      const t = (SIGHT.reach * k) / SIGHT.points;
      const ax = p.x + (x - p.x) * t;
      const az = p.z + (z - p.z) * t;
      near.set(ax, p.y, az);
      scenery.pushOut(near);
      if (near.x !== ax || near.z !== az) return true;
    }
    return false;
  }

  // The crash view with the rider off the bike: it looks between the two and opens its lens, never closing it again in one crash, until both are in the picture.
  function both(p) {
    const b = shot.subject;
    const c = rider.centre;
    const bx = b[0] - p.x, by = b[1] - p.y, bz = b[2] - p.z;
    const rx = c[0] - p.x, ry = c[1] - p.y, rz = c[2] - p.z;
    const db = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
    const dr = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
    const apart = Math.acos(Math.min(Math.max((bx * rx + by * ry + bz * rz) / (db * dr), -1), 1));
    const half = apart / 2 + Math.max(Math.atan((BIKE_HALF + CRASH_ROOM) / db), Math.atan((rider.radius + CRASH_ROOM) / dr));
    const wide = Math.min(camera.aspect, 1);
    const need = (2 * Math.atan(Math.tan(Math.min(half, 1.5)) / wide)) / DEG;
    mem[CRASH_FOV] = Math.min(Math.max(mem[CRASH_FOV], need), CRASH_WIDEST + (camera.aspect < 1 ? 15 : 0));
    shot.target[0] = 0.5 * (b[0] + c[0]);
    shot.target[1] = 0.5 * (b[1] + c[1]);
    shot.target[2] = 0.5 * (b[2] + c[2]);
  }

  // The crash view has no lane of its own. Where a trunk or a boulder stands on its line to the bike, the camera slides sideways until the line is clear:
  // asked at the cut, so the picture stands while the bike tumbles, and again only where a trunk comes between.
  function sight(p) {
    mem[SIDE_X] = 0;
    mem[SIDE_Z] = 0;
    // the side it first slides to, kept: a trunk square on the line would otherwise send it back and forth
    let way = 0;
    for (let round = 0; round < SIGHT.rounds; round++) {
      let worst = 0;
      // from where the push-out will leave the camera, or the line it clears is not the line it sees along
      near.set(p.x + mem[SIDE_X], p.y, p.z + mem[SIDE_Z]);
      scenery.pushOut(near);
      const ax = near.x;
      const az = near.z;
      mem[SIDE_X] = ax - p.x;
      mem[SIDE_Z] = az - p.z;
      const lx = shot.subject[0] - ax;
      const lz = shot.subject[2] - az;
      const length = Math.hypot(lx, lz) || 1;
      for (let k = 1; k <= SIGHT.points; k++) {
        // not the last stretch: what the bike lies against is part of the picture
        const t = (SIGHT.reach * k) / SIGHT.points;
        const x = ax + lx * t;
        const z = az + lz * t;
        near.set(x, p.y + (shot.subject[1] - p.y) * t, z);
        scenery.pushOut(near);
        if (near.x === x && near.z === z) continue;
        // only the way across the line helps, and the camera end has to move further than the point on it; never by less than SIGHT.least,
        // or a point at the edge of the push-out is never quite cleared
        const across = ((near.x - x) * -lz + (near.z - z) * lx) / length;
        if (!way) way = across < 0 ? -1 : 1;
        worst = Math.max(worst, (Math.max(Math.abs(across), Math.hypot(near.x - x, near.z - z), SIGHT.least) * SIGHT.margin) / (1 - t));
      }
      // a stem or a trunk beside the line but inside the wedge from the camera to the ends of the bike still crosses the bike in the picture
      const wedge = (x, z, reach, top) => {
        const t = ((x - ax) * lx + (z - az) * lz) / (length * length);
        if (t <= 0 || t >= SIGHT.reach) return;
        if (top < p.y + (shot.subject[1] - p.y) * t - STEMS.under) return;
        const off = ((x - ax) * -lz + (z - az) * lx) / length;
        const room = STEMS.bike * t + reach;
        if (Math.abs(off) >= room) return;
        if (!way) way = off < 0 ? 1 : -1;
        // the line at t moves by (1 - t) of the camera's slide, and has to pass the stem by `room` on the far side
        worst = Math.max(worst, (Math.max(way * off + room, SIGHT.least) * SIGHT.margin) / (1 - t));
      };
      const x0 = Math.min(ax, ax + lx * SIGHT.reach) - STEMS.bike;
      const x1 = Math.max(ax, ax + lx * SIGHT.reach) + STEMS.bike;
      const stems = saplings();
      for (let o = firstFrom(stems, x0); o < stems.length && stems[o] <= x1; o += RECORD) wedge(stems[o], stems[o + 2], STEMS.stem, stems[o + 1] + stems[o + 4]);
      const scatter = scenery.env && scenery.env.scatter;
      if (scatter && scatter.grid && scatter.colliders) {
        const { colliders, grid } = scatter;
        const z0 = Math.min(az, az + lz * SIGHT.reach) - STEMS.bike;
        const z1 = Math.max(az, az + lz * SIGHT.reach) + STEMS.bike;
        const i0 = Math.max(0, Math.floor((x0 - grid.widest - grid.x0) / grid.cell));
        const i1 = Math.min(grid.nx - 1, Math.floor((x1 + grid.widest - grid.x0) / grid.cell));
        const j0 = Math.max(0, Math.floor((z0 - grid.widest - grid.z0) / grid.cell));
        const j1 = Math.min(grid.nz - 1, Math.floor((z1 + grid.widest - grid.z0) / grid.cell));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const c = j * grid.nx + i;
            for (let k = grid.start[c]; k < grid.start[c + 1]; k++) {
              const o = grid.items[k] * 3;
              wedge(colliders[o], colliders[o + 1], colliders[o + 2] + STEMS.stem, Infinity);
            }
          }
        }
      }
      if (!worst) return;
      mem[SIDE_X] += (-lz / length) * way * worst;
      mem[SIDE_Z] += (lx / length) * way * worst;
    }
  }

  // the scatter's saplings, sorted by X; none where the scenery was made without a scatter
  function saplings() {
    const scatter = scenery.env && scenery.env.scatter;
    return scatter && scatter.cover && scatter.cover.sapling ? scatter.cover.sapling : NO_RECORDS;
  }

  // the offset of the first record at or past x in a list sorted by X
  function firstFrom(list, x) {
    let lo = 0;
    let hi = list.length / RECORD;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid * RECORD] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo * RECORD;
  }

  // The line from the camera to the bike along which leaf cards give way; with both ends on one point the cut is off.
  function cutAway(open) {
    if (!cutA) {
      const shared = scenery.env && scenery.env.atmosphere ? scenery.env.atmosphere.uniforms : null;
      if (!shared || !shared.uCutA || !shared.uCutB) return;
      cutA = shared.uCutA.value;
      cutB = shared.uCutB.value;
    }
    cutA.copy(camera.position);
    if (open) cutB.set(shot.subject[0], shot.subject[1], shot.subject[2]);
    else cutB.copy(cutA);
  }

  // True where the rig would lift a shot it takes over: its orbit does not go as low as some shots stand.
  function sunk() {
    return camera.position.y < course.gradeLine(mem[LAST_S]) + RIG_FLOOR || rig.elevation < RIG_LOWEST;
  }

  // The rig lifts such a camera in a few frames from the first one on. Shown here, the lift starts from rest and takes as long as the lens.
  function rise(dt) {
    const x = mem[RISE] / LENS_TIME;
    mem[RISE] += dt;
    const el = rig.elevation + (mem[RISE_EL] - rig.elevation) * (1 - x * x * (3 - 2 * x));
    const az = rig.azimuth + rig.heading;
    const flat = Math.cos(el) * rig.distance;
    // the turn the rig keeps from the shot's view stays on the view from the lower place
    turn.copy(camera.quaternion);
    camera.lookAt(rig.target);
    aim.copy(camera.quaternion).invert().multiply(turn);
    camera.position.set(rig.target.x + Math.sin(az) * flat, rig.target.y + Math.sin(el) * rig.distance, rig.target.z + Math.cos(az) * flat);
    camera.lookAt(rig.target);
    camera.quaternion.multiply(aim);
  }

  // The lens of the free camera eases to its own; the rig backs off as it narrows, so the bike keeps its size.
  function lens(dt) {
    const goal = camera.aspect < 1 ? SHOTS.orbit.portrait.fov : SHOTS.orbit.fov;
    if (Math.abs(camera.fov - goal) < 0.01) return;
    const wide = Math.tan((camera.fov * DEG) / 2);
    camera.fov += (goal - camera.fov) * (1 - Math.exp(-dt / LENS_TIME));
    camera.updateProjectionMatrix();
    rig.dolly(wide / Math.tan((camera.fov * DEG) / 2));
    // a command of the scene's own, not the owner's
    seen = rig.inputs;
  }

  // Places the camera for this frame and returns true: the app's own rig call is not wanted.
  // anchor, frame: the follow point and { heading, vy, still } for the rig. With them the rig is run from here and the hand-over is done here; without them the scene does both.
  function update(dtReal, pose, session, anchor = null, frame = null) {
    const dt = dtReal > 0 ? Math.min(dtReal, LONGEST) : 0;
    const s = number(pose.sRef);
    const v = number(pose.speed);
    const now = session ? session.phase : '';
    const spawned = now === 'settling' && phase !== 'settling';
    const jumped = spawned || !(Math.abs(s - mem[LAST_S]) < JUMP);
    // the ride stands: paused, or the bike at rest to the last bit
    const still = !!(frame && frame.still);
    const stands = !jumped && (still || (s === mem[LAST_S] && v === mem[LAST_V]));
    // s of riding since the last frame: by the session's clock where it runs, so slow motion slows the cuts, the filters and the shake with the ride
    const clock = session ? +session.clock : NaN;
    const ran = clock - mem[CLOCK];
    const tick = stands ? 0 : ran > 0 && ran < 1 ? ran : dt;
    mem[CLOCK] = clock;
    mem[LAST_S] = s;
    mem[LAST_V] = v;
    phase = now;
    driven = !!(rig && anchor);
    next = '';

    if (jumped) {
      mem[SPEED] = v;
      // the lens opens from rest
      mem[RUSH] = Math.min(v, MOTION.from);
      mem[LEAN] = number(pose.lean);
      mem[SLOPE] = number(pose.slope);
      row = null;
      fresh = true;
    } else if (tick > 0) {
      mem[SPEED] += (v - mem[SPEED]) * (1 - Math.exp(-tick / SPEED_TIME));
      mem[RUSH] += (v - mem[RUSH]) * (1 - Math.exp(-tick / RUSH_TIME));
      const k = 1 - Math.exp(-tick / BAR_TIME);
      mem[LEAN] += (number(pose.lean) - mem[LEAN]) * k;
      mem[SLOPE] += (number(pose.slope) - mem[SLOPE]) * k;
    }
    mem[TIME] += tick;

    if (now === 'tumbling') crashView();
    else if (crashed && (spawned || (mem[CRASHED] += dt) > CRASH_HOLD)) endCrash();

    if (parts && selected() !== picked) {
      picked = selected();
      if (picked) takeOver();
    }
    if (driven) {
      if (rig.inputs !== seen) {
        seen = rig.inputs;
        takeOver();
      }
      if (free && chosen === 'director' && !crashed) {
        // a paused ride and a part under inspection are the owner's time
        // by the wall clock, also on a page too slow for the filters to follow
        if (!still && !picked) mem[IDLE] += dtReal > 0 ? Math.min(dtReal, 1) : 0;
        if (mem[IDLE] >= RESUME_AFTER) resume();
      }
      // every frame, also under a shot: the rig's follow point keeps up with the bike
      rig.update(dtReal, anchor, frame);
      if (free && !crashed) {
        looking = false;
        eyes = false;
        head(false);
        if (first) first = false;
        else lens(dt);
        if (mem[RISE] < LENS_TIME) rise(dt);
        clear(camera.position, dt, false);
        fresh = false;
        camera.updateMatrixWorld();
        cutAway(false);
        on = 'orbit';
        return true;
      }
    }

    let id = chosen;
    if (crashed) id = 'crash';
    else if (chosen === 'director') id = direct(s, tick);
    else if (chosen === 'orbit' && kept && !driven) {
      // the scene's rig takes the picture over as it stands
      looking = false;
      eyes = false;
      head(false);
      cutAway(false);
      on = 'orbit';
      return true;
    }
    if (!drone) id = withoutDrone(id);

    const onBar = SHOTS[id].kind === 'bar';
    // with a rider on the bike the bar camera is its eyes
    looking = onBar && !!rider && !!rider.shown;
    if (!looking) eyes = false;
    head(looking);
    view.sRef = s;
    view.speed = mem[SPEED];
    view.heading = number(pose.heading);
    view.lean = onBar ? mem[LEAN] : number(pose.lean);
    view.slope = onBar ? mem[SLOPE] : number(pose.slope);
    if (looking) {
      follow(tick);
      eyeView(rider.eye, ahead, above, camera.aspect, shot);
    } else evaluate(id, view, course, camera.aspect, mem[TIME], shot, dog);
    spot.set(shot.position[0], shot.position[1], shot.position[2]);
    if (id === 'crash') {
      // the crash view stands where it first stood and turns with the bike: riding along beside it, it would pass behind trunks
      if (fresh) hold();
      spot.set(mem[HOLD_X], mem[HOLD_Y], mem[HOLD_Z]);
      // the crash went on behind a trunk: a cut to where it is seen again
      mem[BLOCKED] = hidden(spot) ? mem[BLOCKED] + tick : 0;
      if (mem[BLOCKED] > CRASH_BLOCKED) {
        spot.set(shot.position[0], shot.position[1], shot.position[2]);
        hold();
        spot.set(mem[HOLD_X], mem[HOLD_Y], mem[HOLD_Z]);
        mem[BLOCKED] = 0;
        fresh = true;
      }
    }
    clear(spot, dt, stands);
    let fov = shot.fov;
    if (id === 'crash' && rider && rider.shown) {
      both(spot);
      if (mem[CRASH_FOV] > fov) fov = mem[CRASH_FOV];
    }
    if (!(reduce && reduce.matches)) {
      shake(id, mem[SPEED], mem[TIME], jolt);
      spot.x += jolt[0];
      spot.y += jolt[1];
      spot.z += jolt[2];
      fov += rush(id, mem[RUSH]);
    }
    // a cut takes its lens exactly; within a shot a change too small to see is not worth a new projection
    if (fresh ? camera.fov !== fov : Math.abs(camera.fov - fov) > 0.002) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(spot);
    // the bar camera rolls with the bike; the roll stays in the quaternion and the up vector goes back for the rig
    camera.up.set(shot.up[0], shot.up[1], shot.up[2]);
    camera.lookAt(shot.target[0], shot.target[1], shot.target[2]);
    camera.up.set(0, 1, 0);
    camera.updateMatrixWorld();
    cutAway(id === 'drone');
    on = id;
    fresh = false;
    if (driven) {
      // the rig takes on the shot's view after every frame, so a command to it starts from the picture on screen
      rig.adopt();
      if (chosen === 'orbit' && !crashed) {
        // chosen by name, the free camera starts from its own shot
        free = true;
        first = true;
        mem[RISE] = LENS_TIME;
        mem[OFF_X] = 0;
        mem[OFF_Z] = 0;
      }
    }
    return true;
  }

  return {
    // the camera that has the picture: the one chosen by name, or 'orbit' once the owner has taken it
    get name() { return name(); },
    // id of the shot on screen (a key of SHOTS), 'orbit' while the rig has the camera
    get shot() { return on; },
    // true while the owner has the camera and the director waits to take it back
    get paused() { return free && chosen === 'director'; },
    // where Fiona runs under the shot on screen, or under the director's next one just before its cut: SHOTS[id].slot; null leaves her to her own slot
    get slot() {
      const shown = SHOTS[drone ? next || on : withoutDrone(next || on)];
      return shown ? shown.slot : null;
    },
    set, cycle, update, takeOver, resume, crashView, apply,
  };
}

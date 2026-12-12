// Owner: W2. The automatic rider: holds a speed on the brakes, pedals gently on easy ground, keeps the cranks level and shifts its weight.

import { MASS } from '../spec.js';
import { G, ROUGH } from './course-data.js';

const CRUISES = [5, 7, 9]; // m/s
const BIKE_MASS = Object.values(MASS).reduce((sum, body) => sum + body.m, 0);
const LOOK = 0.3; // s of travel ahead at which the speed limit is read
const BOOST = 2; // m/s over the cruise while Pedal is held
const TOP = 9.5; // m/s, the most a boost asks for
const KP = 70; // N m of brake torque per m/s over the target
const KI = 45; // N m per m/s per second
const INTEG_MAX = 200; // N m
const TORQUE_MAX = 700; // N m
const LEVER_TORQUE = 350; // N m of wanted torque that a share of 1 turns into a full lever
const FRONT_SHARE = 0.4;
const FRONT_CAP = 0.25; // the front lever stays low so a root cannot tuck the wheel
const REAR_CAP = 0.6;
const HOLD_FRONT = 0.3; // levers while Brake is held
const HOLD_REAR = 0.8;
const LOAD_REAR = 0.2; // share of the weight each tyre must carry before the rider pedals
const LOAD_FRONT = 0.07;
const GENTLE = 0.1; // grade under which pedalling may start
const PEDAL_ON = -1.2; // m/s under the target
const PEDAL_OFF = -0.4;
const PEDAL_GAIN = 30; // N m per m/s
const PEDAL_UP = 120; // N m per second
const PEDAL_DOWN = 400;
const CADENCE_TOP = 110; // rpm at which the rider stops pushing
const CADENCE_BAND = 40;
const LEVEL_K = 6; // N m per rad, holds the cranks level while coasting
const LEVEL_C = 0.6; // N m s per rad
const LEVEL_MAX = 4; // N m
const COUPLE_K = 700; // N m per rad of pitch away from the riding attitude
const COUPLE_C = 220; // N m s per rad
const COUPLE_MAX = 250; // N m
const ARM = 0.5; // m from the frame origin to each force of the couple
const FADE = 0.3; // s for the couple to let go and to come back

// integrators and filters live in one array: a number kept in a closure variable is boxed at every write.
// For the same reason every clamp below is written out with Math.min and Math.max: a helper that the engine does
// not inline boxes its arguments, which it does as soon as a page or a test makes a second rider.
const INTEG = 0, DRIVE = 1, REST = 2, GAIN = 3, STEP = 4, SLOPE = 5;

const IDLE = { brake: false, pedal: false, held: false };

// The grade at every knot of the course grid, made once per course. Rider, session and pose read it by hand
// every frame, because a call that the engine does not inline boxes the number it is given and the one it returns.
const grades = new WeakMap();
export function gradeTable(course) {
  let table = grades.get(course);
  if (!table) {
    table = new Float64Array(course.n);
    for (let i = 0; i < course.n; i++) table[i] = course.grade(course.sMin + i * course.ds);
    grades.set(course, table);
  }
  return table;
}

export function createRider({ sim, course }) {
  const c = sim.controls;
  const t = sim.telemetry;
  const base = sim.base;
  const rearAxle = sim.poses.rearWheel.p;
  const frontAxle = sim.poses.frontWheel.p;
  const state = { s: 0, target: 0, limit: 0, torque: 0, pedal: 0, moment: 0 };
  const mem = new Float64Array(6);
  const S0 = course.sMin;
  const DS = course.ds;
  const LAST = course.n - 1.000001;
  const limitT = course.tables.limit;
  const gradeT = gradeTable(course);
  let auto = true;
  let assist = true;
  let cruise = 7;
  let pedalling = false;
  let rested = false;
  let up = null; // the two forces of the couple, at +ARM and -ARM along the frame
  let down = null;

  // momentum rule: the rider carries speed into roots and rocks, where a slow wheel hangs up
  const spans = [];
  for (const f of course.features) if (f.type === 'roots' || f.type === 'rocks') spans.push(f.x0 - ROUGH.before, f.x1 + ROUGH.after);
  const rough = Float64Array.from(spans);

  function drop() {
    if (up) {
      sim.removeForce(up);
      sim.removeForce(down);
    }
    up = null;
    down = null;
  }

  // After every sim.reset(), which drops all forces: the couple comes back at the next update.
  function arm() {
    drop();
    mem[INTEG] = 0;
    mem[DRIVE] = 0;
    mem[GAIN] = assist ? 1 : 0;
    pedalling = false;
    rested = false;
    state.torque = 0;
    state.pedal = 0;
    state.moment = 0;
  }

  // Body movement: a pure couple on the frame toward the attitude the bike had on its spawn.
  function couple(held) {
    const dt = mem[STEP];
    const pitch = 2 * Math.atan2(base.q[2], base.q[3]);
    const slope = mem[SLOPE];
    if (!rested) {
      mem[REST] = pitch - slope;
      rested = true;
    }
    const want = assist && !held ? 1 : 0;
    mem[GAIN] += Math.min(Math.max(want - mem[GAIN], -dt / FADE), dt / FADE);
    if (assist && !up) {
      up = sim.addForce({ body: 'frame', point: [ARM, 0, 0] });
      down = sim.addForce({ body: 'frame', point: [-ARM, 0, 0] });
    }
    if (!up) {
      state.moment = 0;
      return;
    }
    const m = mem[GAIN] * Math.min(Math.max(-COUPLE_K * (pitch - slope - mem[REST]) - COUPLE_C * base.w[2], -COUPLE_MAX), COUPLE_MAX);
    // the forces are vertical, so their lever arm shortens as the frame pitches
    const f = m / (2 * ARM * Math.max(0.3, Math.cos(pitch)));
    up.force[1] = f;
    down.force[1] = -f;
    state.moment = m;
  }

  // intent: { brake, pedal, held }, all boolean
  function update(dt, intent = IDLE) {
    const s = 0.5 * (rearAxle[0] + frontAxle[0]);
    const v = t.speed;
    // a state that is not finite is the session's to handle
    if (!(s - s === 0 && v - v === 0 && dt >= 0)) return;
    let u = Math.min(Math.max((s + LOOK * v - S0) / DS, 0), LAST);
    let i = Math.floor(u);
    const limit = limitT[i] + (limitT[i + 1] - limitT[i]) * (u - i);
    u = Math.min(Math.max((s - S0) / DS, 0), LAST);
    i = Math.floor(u);
    const grade = gradeT[i] + (gradeT[i + 1] - gradeT[i]) * (u - i);
    let target = Math.min(cruise + (intent.pedal ? BOOST : 0), TOP, limit);
    for (let k = 0; k < rough.length; k += 2) {
      if (s >= rough[k] && s <= rough[k + 1]) {
        target = Math.min(Math.max(target, ROUGH.floor), limit);
        break;
      }
    }
    state.s = s;
    state.limit = limit;
    state.target = target;
    mem[STEP] = dt;
    mem[SLOPE] = -Math.atan(grade);
    couple(intent.held);
    if (!auto) {
      mem[INTEG] = 0;
      mem[DRIVE] = 0;
      pedalling = false;
      state.torque = 0;
      state.pedal = 0;
      return;
    }

    // brakes: PI on the speed over the target, braking only
    const err = v - target;
    mem[INTEG] = Math.min(Math.max(mem[INTEG] + KI * err * dt, 0), INTEG_MAX);
    const torque = Math.min(Math.max(KP * err + mem[INTEG], 0), TORQUE_MAX);
    let front = Math.min(Math.max((FRONT_SHARE * torque) / LEVER_TORQUE, 0), FRONT_CAP);
    let rear = Math.min(Math.max(((1 - FRONT_SHARE) * torque) / LEVER_TORQUE, 0), REAR_CAP);
    if (intent.brake) {
      front = Math.max(front, HOLD_FRONT);
      rear = Math.max(rear, HOLD_REAR);
    }
    c.brakeFront = front;
    c.brakeRear = rear;

    // pedalling with hysteresis, only with both tyres loaded and never against the owner's brake
    const mass = Math.min(Math.max(+c.riderMass || 0, 0), 250);
    const weight = (BIKE_MASS + mass) * G;
    const loaded = t.wheelLoad.rear > LOAD_REAR * weight && t.wheelLoad.front > LOAD_FRONT * weight;
    if (!pedalling && torque === 0 && loaded && !intent.brake && err < PEDAL_ON && grade < GENTLE) pedalling = true;
    if (pedalling && (torque > 0 || !loaded || intent.brake || err > PEDAL_OFF)) pedalling = false;
    const spin = Math.min(Math.max((CADENCE_TOP - Math.abs(t.cadence)) / CADENCE_BAND, 0), 1);
    const most = Math.min(Math.max(0.5 * (19 + mass), 8), 45);
    const want = pedalling ? Math.min(Math.max(PEDAL_GAIN * (-err - 0.2), 0), most) * spin : 0;
    mem[DRIVE] += Math.min(Math.max(want - mem[DRIVE], -PEDAL_DOWN * dt), PEDAL_UP * dt);
    if (mem[DRIVE] > 0.01) {
      c.crankTorque = mem[DRIVE];
    } else {
      // cranks level, so a pedal does not hang down into the rocks; under the freewheel speed this turns the cranks only
      let a = sim.q.crank;
      a -= Math.PI * Math.round(a / Math.PI);
      c.crankTorque = Math.min(Math.max(-LEVEL_K * a - LEVEL_C * sim.qd.crank, -LEVEL_MAX), LEVEL_MAX);
    }
    state.torque = torque;
    state.pedal = mem[DRIVE];
  }

  return {
    get auto() { return auto; },
    set auto(v) {
      // handing over: the owner starts from free brakes and still cranks
      if (auto && !v) {
        c.brakeFront = 0;
        c.brakeRear = 0;
        c.crankTorque = 0;
      }
      auto = !!v;
    },
    get assist() { return assist; },
    set assist(v) { assist = !!v; },
    get cruise() { return cruise; },
    set cruise(v) { if (CRUISES.includes(+v)) cruise = +v; },
    arm, update, state,
  };
}

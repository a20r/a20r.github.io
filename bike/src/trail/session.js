// Owner: W2. The ride session: spawn and release, stall and push, crash and respawn, the progress watchdog and the finish.

import { gradeTable } from './rider.js';

export const PHASES = ['settling', 'riding', 'pushing', 'tumbling', 'fading', 'finished'];
export const EVENTS = ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'place', 'finish'];

const SPAWN_LEVERS = [0.4, 0.6]; // front, rear: holds the bike on any grade of the course during the settle
const FINISH_LEVERS = [0.3, 0.8];
const LIMP_LEVERS = [0.3, 0.6]; // while the bike tumbles and the veil closes
const SETTLE = 1.2; // s of simulation after a reset
const RELEASE = 0.4; // s from a spawn to the brakes letting go
const FINISH_ZONE = 12; // m before course.finish where stalls end and the finish test begins
const REST_SPEED = 0.3; // m/s
const REST_TIME = 0.5; // s under REST_SPEED that ends the run
const PEDAL_TIME = 2; // s instead, while the rider is pedalling
const STALL_TIME = 2; // s under REST_SPEED that count as a stall
const OWNER_LEVER = 0.02; // a lever above this with the rider off is the owner braking
const PUSH_FIRST = 300; // N along the trail
const PUSH_SECOND = 450; // N, for the stalls the first stage leaves in the rock gardens
const PUSH_RAMP = 0.4; // s
const PUSH_RAISE = 1.2; // s into a push at which the second stage starts
const PUSH_LIMIT = 2.5; // s after which a push has failed
const PUSH_DONE = 1.5; // m/s
const CRASH_PITCH = Math.PI / 3; // rad away from the local slope
const PITCH_TIME = 0.2; // s
const CONTACT_TIME = 0.3; // s of a part other than a tyre on the ground
const TUMBLE = 1.2; // s the physics plays a crash out
const KNOCK = 1; // m/s across the trail that a blow gives the bike and rider: a rider takes less in a step of the bars, more puts them down
const FADE = 0.4; // s for the veil to close before a respawn
const BEHIND = 5; // m, a crash respawns at the last station at least this far back
const AGAIN = 30; // m, a second stall or crash this close to the last one respawns ahead
const WATCH_GAIN = 20; // m
const WATCH_TIME = 15; // s without WATCH_GAIN of progress count as a stall
const LONGEST = 0.2; // s, more than the sim advances in one frame at any time scale; a longer frame would run several timers out at once

// timers and marks live in one array: a number kept in a closure variable is boxed at every write
const CLOCK = 0, TOTAL = 1, WAIT = 2, STILL = 3, PITCHED = 4, TOUCHING = 5, MARK_S = 6, MARK_T = 7, PUSH_T = 8, TROUBLE = 9, FROM = 10, REST = 11;

const LIMP = { brake: false, pedal: false, held: true };
const IDLE = { brake: false, pedal: false, held: false };

export function createSession({ sim, course, rider }) {
  const c = sim.controls;
  const t = sim.telemetry;
  const base = sim.base;
  const stations = course.stations;
  const places = course.places;
  const last = stations.length - 1;
  const finishZone = course.finish - FINISH_ZONE;
  const S0 = course.sMin;
  const DS = course.ds;
  const LAST = course.n - 1.000001;
  const gradeT = gradeTable(course);
  const listeners = new Map();
  const mem = new Float64Array(12);
  let phase = 'settling';
  let index = 0; // of the last station passed
  let target = 0; // station index a pending respawn goes to
  let ahead = false; // whether the pending respawn skips forward
  let why = ''; // 'crash' or 'stall', the cause of the pending respawn
  let respawns = 0; // since the last spawn from outside
  let faults = sim.faults;
  let place = null;
  let push = null; // force handle while pushing
  let raised = false;

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }

  function emit(event, data) {
    const set = listeners.get(event);
    if (set && set.size) for (const fn of [...set]) fn(data);
  }

  function hold(levers) {
    c.brakeFront = Math.max(+c.brakeFront || 0, levers[0]);
    c.brakeRear = Math.max(+c.brakeRear || 0, levers[1]);
  }

  function placeAt(s) {
    for (let i = 0; i < places.length; i++) if (s >= places[i].s0 && s < places[i].s1) return places[i];
    return null;
  }

  function endPush() {
    if (push) sim.removeForce(push);
    push = null;
  }

  function put(i, fromOutside, skipped) {
    endPush();
    index = i < 0 ? 0 : i > last ? last : i;
    c.crankTorque = 0;
    c.brakeFront = SPAWN_LEVERS[0];
    c.brakeRear = SPAWN_LEVERS[1];
    sim.reset({ mode: 'upright', x: stations[index] });
    sim.settle(SETTLE);
    rider.arm();
    phase = 'settling';
    faults = sim.faults;
    mem[CLOCK] = 0;
    mem[WAIT] = RELEASE;
    mem[STILL] = 0;
    mem[PITCHED] = 0;
    mem[TOUCHING] = 0;
    mem[REST] = 0;
    mem[MARK_S] = stations[index];
    mem[MARK_T] = 0;
    if (fromOutside) {
      mem[TOTAL] = 0;
      mem[TROUBLE] = -Infinity;
      respawns = 0;
      // a new run announces its place again
      place = null;
    }
    emit('spawn', { station: stations[index], ahead: skipped });
  }

  // at: metres, the spawn is at the station at or before it; null means the last station passed. ahead: one station further.
  function spawn(options) {
    const { at = null, ahead: skip = false } = options || {};
    let i = index;
    if (at !== null && at - at === 0) {
      i = 0;
      while (i < last && stations[i + 1] <= at) i++;
    }
    if (skip && i < last) i++;
    put(i, true, !!skip);
  }

  // The station a respawn from s goes to: the next one ahead, or the last one at least BEHIND back.
  function stationFor(s, forward) {
    let i = 0;
    if (forward) {
      while (i < last && stations[i] <= s) i++;
    } else {
      while (i < last && stations[i + 1] <= s - BEHIND) i++;
    }
    return i;
  }

  // A stall or a crash at s: decides where the respawn goes and remembers the spot.
  function trouble(s, cause, forward) {
    const again = forward || Math.abs(s - mem[TROUBLE]) < AGAIN;
    why = cause;
    target = stationFor(s, again);
    // past the last station nothing lies ahead, and the respawn says so
    ahead = stations[target] > s;
    mem[TROUBLE] = again ? -Infinity : s;
    mem[FROM] = s;
  }

  function fade() {
    endPush();
    phase = 'fading';
    mem[WAIT] = FADE;
    emit('respawn', { from: mem[FROM], station: stations[target], ahead, reason: why, place: placeAt(stations[target]) });
  }

  function crash(s, reason, finite) {
    endPush();
    // a state that is not finite has no place: it counts as a crash just past the last station
    trouble(finite ? s : stations[index] + BEHIND, 'crash', false);
    phase = 'tumbling';
    // and it leaves nothing to watch: straight to the veil
    mem[WAIT] = finite ? TUMBLE : 0;
    emit('crash', { s: mem[FROM], reason, place });
  }

  // A blow from the side, dv the speed across the trail it gives the bike and rider in m/s. The physics holds the bike upright,
  // so the session calls a blow that would put it down a crash; true when it did.
  function knock(dv) {
    if ((phase !== 'riding' && phase !== 'pushing') || !(Math.abs(dv) >= KNOCK)) return false;
    const s = 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    crash(s, 'knock', s - s === 0);
    return true;
  }

  function stall(s, reason) {
    if (Math.abs(s - mem[TROUBLE]) < AGAIN) {
      trouble(s, 'stall', true);
      emit('stall', { s, reason });
      if (phase !== 'settling') fade();
      return;
    }
    mem[TROUBLE] = s;
    phase = 'pushing';
    mem[PUSH_T] = 0;
    raised = false;
    push = sim.addForce({ body: 'frame', point: [0, 0, 0] });
    emit('stall', { s, reason });
    if (phase === 'pushing') emit('push', { s, stage: 1, force: PUSH_FIRST });
  }

  function limp(dt) {
    // the couple lets go; the levers keep a bike that has come to rest from rolling off
    rider.update(dt, LIMP);
    c.crankTorque = 0;
    c.brakeFront = LIMP_LEVERS[0];
    c.brakeRear = LIMP_LEVERS[1];
  }

  // true when a part other than a tyre rests on the ground
  function touching() {
    for (let k = 0; k < t.contactCount; k++) {
      const body = t.contacts[k].body;
      if (body !== 'frontWheel' && body !== 'rearWheel') return true;
    }
    return false;
  }

  // intent: { brake, pedal, held }, all boolean
  function beforeStep(dt, intent = IDLE) {
    if (!(dt >= 0)) return;
    if (dt > LONGEST) dt = LONGEST;
    if (phase === 'settling') {
      mem[WAIT] -= dt;
      if (mem[WAIT] > 0) {
        c.crankTorque = 0;
        hold(SPAWN_LEVERS);
        return;
      }
      phase = 'riding';
      // with the rider off nobody else lets the levers go
      if (!rider.auto) {
        c.brakeFront = 0;
        c.brakeRear = 0;
      }
      emit('release', { station: stations[index] });
      if (phase !== 'riding') return;
    } else if (phase === 'tumbling') {
      limp(dt);
      mem[WAIT] -= dt;
      if (mem[WAIT] <= 0) fade();
      return;
    } else if (phase === 'fading') {
      limp(dt);
      mem[WAIT] -= dt;
      if (mem[WAIT] <= 0) {
        respawns++;
        put(target, false, ahead);
      }
      return;
    }

    rider.update(dt, intent);
    if (phase === 'finished') {
      c.crankTorque = 0;
      hold(FINISH_LEVERS);
      return;
    }
    mem[CLOCK] += dt;
    mem[TOTAL] += dt;
    const s = 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    const v = t.speed;
    const pitch = 2 * Math.atan2(base.q[2], base.q[3]);
    if (!(s - s === 0 && v - v === 0 && pitch - pitch === 0 && base.p[1] - base.p[1] === 0)) {
      crash(s, 'state', false);
      return;
    }
    while (index < last && s >= stations[index + 1]) index++;
    let now = null;
    for (let i = 0; i < places.length; i++) if (s >= places[i].s0 && s < places[i].s1) now = places[i];
    if (now !== place) {
      place = now;
      if (now) emit('place', now);
      // a listener may have asked for a spawn
      if (phase === 'settling') return;
    }

    // ---- crash detectors
    if (sim.faults > faults) {
      faults = sim.faults;
      crash(s, 'fault', true);
      return;
    }
    // the slope from the grid by hand: a call that is not inlined would box s
    const u = Math.min(Math.max((s - S0) / DS, 0), LAST);
    const i = Math.floor(u);
    const slope = -Math.atan(gradeT[i] + (gradeT[i + 1] - gradeT[i]) * (u - i));
    let lean = pitch - slope;
    lean -= 2 * Math.PI * Math.round(lean / (2 * Math.PI));
    mem[PITCHED] = Math.abs(lean) > CRASH_PITCH ? mem[PITCHED] + dt : 0;
    mem[TOUCHING] = touching() ? mem[TOUCHING] + dt : 0;
    if (mem[PITCHED] >= PITCH_TIME || mem[TOUCHING] >= CONTACT_TIME) {
      crash(s, mem[PITCHED] >= PITCH_TIME ? 'pitch' : 'contact', true);
      return;
    }

    // ---- the finish
    if (s >= finishZone) {
      endPush();
      phase = 'riding';
      if (!rider.auto) {
        // without the rider nobody follows the speed schedule, so the session stops the bike
        c.crankTorque = 0;
        hold(FINISH_LEVERS);
      }
      // a bike the owner has stopped short of the line has not finished
      const stopped = Math.abs(v) < REST_SPEED && !intent.held && !(rider.auto && intent.brake);
      mem[REST] = stopped ? mem[REST] + dt : 0;
      // nor has one the rider is pedalling away from such a stop, unless it gets nowhere
      const pedalling = rider.auto && rider.state.pedal > 0;
      if (mem[REST] >= (pedalling ? PEDAL_TIME : REST_TIME)) {
        phase = 'finished';
        emit('finish', { s, time: mem[CLOCK], total: mem[TOTAL], respawns });
      }
      return;
    }

    // ---- stall, watchdog and push; all of it waits while the owner holds or brakes the bike
    const owner = intent.held || intent.brake || (!rider.auto && (c.brakeFront > OWNER_LEVER || c.brakeRear > OWNER_LEVER));
    if (owner) {
      endPush();
      phase = 'riding';
      mem[STILL] = 0;
      mem[MARK_S] = s;
      mem[MARK_T] = 0;
      // what follows a stop by the owner is no repeat of an earlier failure
      mem[TROUBLE] = -Infinity;
      return;
    }
    if (phase === 'pushing') {
      mem[PUSH_T] += dt;
      const late = mem[PUSH_T] >= PUSH_RAISE;
      if (late && !raised) {
        raised = true;
        emit('push', { s, stage: 2, force: PUSH_SECOND });
      }
      const f = late ? PUSH_SECOND : PUSH_FIRST * Math.min(1, mem[PUSH_T] / PUSH_RAMP);
      push.force[0] = f * Math.cos(slope);
      push.force[1] = f * Math.sin(slope);
      if (v > PUSH_DONE) {
        endPush();
        phase = 'riding';
        mem[STILL] = 0;
        mem[MARK_S] = s;
        mem[MARK_T] = 0;
      } else if (mem[PUSH_T] > PUSH_LIMIT) {
        trouble(s, 'stall', true);
        fade();
      }
      return;
    }
    mem[STILL] = v < REST_SPEED ? mem[STILL] + dt : 0;
    mem[MARK_T] += dt;
    if (s - mem[MARK_S] >= WATCH_GAIN) {
      mem[MARK_S] = s;
      mem[MARK_T] = 0;
    }
    if (mem[STILL] >= STALL_TIME) stall(s, 'still');
    else if (mem[MARK_T] >= WATCH_TIME) stall(s, 'progress');
  }

  return {
    get phase() { return phase; },
    // metres along the course of the last station passed
    get station() { return stations[index]; },
    // sim seconds since the brakes released
    get clock() { return mem[CLOCK]; },
    spawn, beforeStep, knock, on,
  };
}

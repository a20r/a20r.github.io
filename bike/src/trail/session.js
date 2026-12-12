// Owner: W2. Placeholder: spawn with the brakes held, release, ride, stop at the finish. No stall, crash or push handling.

export const PHASES = ['settling', 'riding', 'pushing', 'tumbling', 'fading', 'finished'];
export const EVENTS = ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'place', 'finish'];

const SPAWN_LEVERS = [0.4, 0.6]; // front, rear: holds the bike on any grade of the course during the settle
const FINISH_LEVERS = [0.3, 0.8];
const SETTLE = 1.2; // s of simulation after a reset
const RELEASE = 0.4; // s from a spawn to the brakes letting go
const FINISH_ZONE = 12; // m before course.finish where the finish brake and the finish test begin
const REST_SPEED = 0.3; // m/s
const REST_TIME = 0.5; // s

export function createSession({ sim, course, rider }) {
  const stations = course.stations;
  const listeners = new Map();
  let phase = 'settling';
  let index = 0; // of the last station passed
  let clock = 0;
  let wait = 0;
  let still = 0;
  let place = null;

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }

  function emit(event, data) {
    const set = listeners.get(event);
    if (set) for (const fn of [...set]) fn(data);
  }

  function hold(levers) {
    const c = sim.controls;
    c.brakeFront = Math.max(+c.brakeFront || 0, levers[0]);
    c.brakeRear = Math.max(+c.brakeRear || 0, levers[1]);
  }

  // at: metres, the spawn is at the station at or before it; null means the last station passed. ahead: one station further.
  function spawn({ at = null, ahead = false } = {}) {
    if (at !== null) {
      index = 0;
      while (index < stations.length - 1 && stations[index + 1] <= at) index++;
    }
    if (ahead && index < stations.length - 1) index++;
    const c = sim.controls;
    c.crankTorque = 0;
    c.brakeFront = SPAWN_LEVERS[0];
    c.brakeRear = SPAWN_LEVERS[1];
    sim.reset({ mode: 'upright', x: stations[index] });
    sim.settle(SETTLE);
    rider.arm();
    phase = 'settling';
    wait = RELEASE;
    clock = 0;
    still = 0;
    emit('spawn', { station: stations[index], ahead });
  }

  // intent: { brake, pedal, held }, all boolean
  function beforeStep(dt, intent) {
    if (phase === 'finished') {
      hold(FINISH_LEVERS);
      return;
    }
    if (phase === 'settling') {
      wait -= dt;
      if (wait > 0) {
        hold(SPAWN_LEVERS);
        return;
      }
      phase = 'riding';
      emit('release', { station: stations[index] });
    }
    clock += dt;
    rider.update(dt, intent);
    const s = rider.state.s;
    while (index < stations.length - 1 && s >= stations[index + 1]) index++;
    let now = null;
    for (const p of course.places) if (s >= p.s0 && s < p.s1) now = p;
    if (now !== place) {
      place = now;
      if (now) emit('place', now);
    }
    if (s >= course.finish - FINISH_ZONE) {
      // the finish brake applies whatever the rider or the owner does
      sim.controls.crankTorque = 0;
      hold(FINISH_LEVERS);
      still = sim.telemetry.speed < REST_SPEED ? still + dt : 0;
      if (still >= REST_TIME) {
        phase = 'finished';
        emit('finish', { s, time: clock });
      }
    }
  }

  return {
    get phase() { return phase; },
    // metres along the course of the last station passed
    get station() { return stations[index]; },
    // sim seconds since the brakes released
    get clock() { return clock; },
    spawn, beforeStep, on,
  };
}

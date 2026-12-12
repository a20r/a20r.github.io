// Owner: W2. Placeholder: a rider that holds the brakes off and does not pedal, in the shape of the automatic rider.

const CRUISES = [5, 7, 9]; // m/s

export function createRider({ sim, course }) {
  const state = { s: 0, target: 0, limit: 0, torque: 0, pedal: 0, moment: 0 };
  let auto = true;
  let assist = true;
  let cruise = 7;

  // After every sim.reset(): the real rider adds the two forces of its couple again and clears its integrators.
  function arm() {
    state.torque = 0;
    state.pedal = 0;
    state.moment = 0;
  }

  // intent: { brake, pedal, held }, all boolean
  function update(dt, intent) {
    const s = 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    state.s = s;
    state.limit = course.speedLimit(s + 0.3 * sim.telemetry.speed);
    state.target = Math.min(cruise, state.limit);
    if (!auto) return;
    const c = sim.controls;
    c.brakeFront = 0;
    c.brakeRear = 0;
    c.crankTorque = 0;
  }

  return {
    get auto() { return auto; },
    set auto(v) { auto = !!v; },
    get assist() { return assist; },
    set assist(v) { assist = !!v; },
    get cruise() { return cruise; },
    set cruise(v) { if (CRUISES.includes(+v)) cruise = +v; },
    arm, update, state,
  };
}

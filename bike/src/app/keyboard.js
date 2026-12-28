// Ride controls: W/S/A/D or arrows (and on-screen buttons through press()), Space hops, R resets, 1/2/3 modes, P pauses.

const DRIVE = {
  KeyW: 'pedal', ArrowUp: 'pedal',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const MODE_KEYS = { Digit1: 'stand', Digit2: 'upright', Digit3: 'free', Numpad1: 'stand', Numpad2: 'upright', Numpad3: 'free' };
const STEER_MAX = 0.6; // rad
const STEER_RATE = 2.4; // rad/s
const STRAIGHT = 0.035; // rad, the bars count as straight within about 2 degrees
const STRAIGHT_RATE = 0.5; // rad/s, and as settled below this
const STRAIGHT_WAIT = 1.5; // s of simulated time to wait for them before letting go anyway

// True when a key press belongs to the focused control and not to the bike.
function claimed(target, code) {
  if (!target || !target.tagName) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const widgetKey = code === 'Space' || code === 'Enter' || code.startsWith('Arrow');
  if (tag === 'INPUT') {
    const widget = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(target.type);
    return widget ? widgetKey : true;
  }
  return (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') && widgetKey;
}

export function createKeyboard({ sim, app }) {
  const held = new Set(); // key codes
  const pressed = new Set(); // controls held by on-screen buttons
  const on = { pedal: false, brake: false, left: false, right: false };
  let steer = 0;
  let steering = false;
  let wrote = null; // the steering target as this module last set it
  let waitFrom = -1; // simulated time since which the target has been straight ahead
  let sink = null; // a scene's rider that takes the ride keys in place of the simulation's controls

  // Take the bars where they are: at the angle they are held at, or else where they have come to rest.
  function takeBars() {
    const target = sim.controls.steerTarget;
    steer = typeof target === 'number' ? target : sim.q.steer;
    wrote = sim.controls.steerTarget = steer;
    waitFrom = -1;
    steering = true;
  }

  function refresh() {
    const next = { pedal: false, brake: false, left: false, right: false };
    for (const code of held) next[DRIVE[code]] = true;
    for (const name of pressed) next[name] = true;
    if (sink) {
      // the sink's owner rides: the keys are reported and no control is written
      const changed = next.pedal !== on.pedal || next.brake !== on.brake;
      Object.assign(on, next);
      if (changed) sink({ pedal: on.pedal, brake: on.brake });
      return;
    }
    const c = sim.controls;
    // controls are only written when a key changes, so a slider can own them in between
    if (next.pedal !== on.pedal) c.crankTorque = next.pedal ? app.pedalTorque() : 0;
    if (next.brake !== on.brake) {
      const levers = app.brakeLevers();
      c.brakeFront = next.brake ? levers.front : 0;
      c.brakeRear = next.brake ? levers.rear : 0;
    }
    if ((next.left || next.right) && !steering) takeBars();
    Object.assign(on, next);
  }

  function down(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || claimed(e.target, e.code)) return;
    const code = e.code;
    if (DRIVE[code]) {
      e.preventDefault();
      if (!held.has(code)) {
        held.add(code);
        refresh();
      }
      return;
    }
    if (e.repeat) return;
    if (code === 'Space') {
      e.preventDefault();
      app.actions.hop();
    } else if (code === 'KeyR') {
      // on the trail R alone shows or hides the rider (scene-ui.js) and Shift R goes back to the last station
      if (e.shiftKey || !app.trail) app.reset();
    } else if (MODE_KEYS[code]) {
      app.setMode(MODE_KEYS[code]);
    } else if (code === 'KeyF') {
      // on the trail the key is the trail's (scene-ui.js); here it shows and hides her in the studio
      if (!app.trail && app.fiona) app.fiona.show(!app.fiona.shown);
    } else if (code === 'KeyP') {
      app.set('paused', !app.settings.paused);
    } else if (code === 'Escape') {
      app.cancel();
    }
  }

  function up(e) {
    if (held.delete(e.code)) refresh();
  }

  // Hold or let go of a ride control from the UI: 'pedal' | 'brake' | 'left' | 'right'.
  function press(name, down = true) {
    if (!(name in on)) return false;
    if (down) pressed.add(name);
    else pressed.delete(name);
    refresh();
    return true;
  }

  function release() {
    if (!held.size && !pressed.size) return;
    held.clear();
    pressed.clear();
    refresh();
  }

  // Hand the ride keys to fn({ pedal, brake }), or back to the simulation's controls with null.
  function setSink(fn) {
    const next = typeof fn === 'function' ? fn : null;
    if (next === sink) return;
    // the last owner hears that every key is up
    if (sink) sink({ pedal: false, brake: false });
    sink = next;
    if (next) {
      // what the keys had written is zeroed, and the bars are let go
      const c = sim.controls;
      if (on.pedal) c.crankTorque = 0;
      if (on.brake) c.brakeFront = c.brakeRear = 0;
      if (steering) wrote = c.steerTarget = null;
      steering = false;
      next({ pedal: on.pedal, brake: on.brake });
    } else {
      // the keys still held act on the controls as if pressed now
      const any = on.pedal || on.brake || on.left || on.right;
      on.pedal = on.brake = on.left = on.right = false;
      if (any) refresh();
    }
  }

  // Steering eases to the held side and back to centre, then lets go of the bars.
  function update(dt) {
    if (sink) return;
    const c = sim.controls;
    // the torque follows the cadence while the pedal is held, so the rider spins out
    if (on.pedal) c.crankTorque = app.pedalTorque();
    if (!steering) return;
    // the steering slider or a reset has set the bars since the last frame: they are no longer this module's to straighten
    if (!on.left && !on.right && c.steerTarget !== wrote) {
      steering = false;
      return;
    }
    const goal = ((on.left ? 1 : 0) - (on.right ? 1 : 0)) * STEER_MAX;
    const step = STEER_RATE * dt;
    steer += Math.max(-step, Math.min(step, goal - steer));
    if (goal !== 0 || Math.abs(steer) > 1e-4) {
      waitFrom = -1;
    } else {
      steer = 0;
      if (waitFrom < 0) waitFrom = sim.time;
      // the bars lag the target, and let go while still turned the front wheel flops over to the steering stop
      if ((Math.abs(sim.q.steer) < STRAIGHT && Math.abs(sim.qd.steer) < STRAIGHT_RATE) || sim.time - waitFrom > STRAIGHT_WAIT) {
        steering = false;
        wrote = c.steerTarget = null;
        return;
      }
    }
    wrote = c.steerTarget = steer;
  }

  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', release);

  // straighten: let go of the bars the way a released steer key does, back to straight first
  return { update, release, press, setSink, straighten: () => { if (!sink) takeBars(); } };
}

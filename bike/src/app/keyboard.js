// Desktop keyboard: W / S / A / D or the arrow keys ride the bike, Space hops,
// R resets, 1 / 2 / 3 pick the mode, P pauses, Escape drops a drag or the selection.

const DRIVE = {
  KeyW: 'pedal', ArrowUp: 'pedal',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const MODE_KEYS = { Digit1: 'stand', Digit2: 'upright', Digit3: 'free', Numpad1: 'stand', Numpad2: 'upright', Numpad3: 'free' };
const STEER_MAX = 0.6; // rad
const STEER_RATE = 2.4; // rad/s
// Lever pull for the brake key: firm, but short of pitching a rider over the bars.
const BRAKE_FRONT = 0.4;
const BRAKE_REAR = 0.6;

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
  const on = { pedal: false, brake: false, left: false, right: false };
  let steer = 0;
  let steering = false;

  function refresh() {
    const next = { pedal: false, brake: false, left: false, right: false };
    for (const code of held) next[DRIVE[code]] = true;
    const c = sim.controls;
    // controls are only written when a key changes, so a slider can own them in between
    if (next.pedal !== on.pedal) c.crankTorque = next.pedal ? app.pedalTorque() : 0;
    if (next.brake !== on.brake) {
      c.brakeFront = next.brake ? BRAKE_FRONT : 0;
      c.brakeRear = next.brake ? BRAKE_REAR : 0;
    }
    if (next.left || next.right) steering = true;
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
      app.reset();
    } else if (MODE_KEYS[code]) {
      app.setMode(MODE_KEYS[code]);
    } else if (code === 'KeyP') {
      app.set('paused', !app.settings.paused);
    } else if (code === 'Escape') {
      app.cancel();
    }
  }

  function up(e) {
    if (held.delete(e.code)) refresh();
  }

  function release() {
    if (!held.size) return;
    held.clear();
    refresh();
  }

  // Steering eases to the held side and back to centre, then lets go of the bars.
  function update(dt) {
    if (!steering) return;
    const goal = ((on.left ? 1 : 0) - (on.right ? 1 : 0)) * STEER_MAX;
    const step = STEER_RATE * dt;
    steer += Math.max(-step, Math.min(step, goal - steer));
    if (goal === 0 && Math.abs(steer) < 1e-4) {
      steer = 0;
      steering = false;
      sim.controls.steerTarget = null;
    } else {
      sim.controls.steerTarget = steer;
    }
  }

  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', release);

  return { update, release };
}

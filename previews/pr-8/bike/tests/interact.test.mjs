// The pointer tools of the app against the real simulation, with a stub canvas
// and marker meshes: a grab on the cranks or a pedal is reacted by the frame,
// a grab on any other part pulls from outside as it always did.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { DRIVE } from '../src/spec.js';

// interact.js imports three by its bare name, which the page's import map points at the vendored build
const threeUrl = new URL('../vendor/three.module.js', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(threeUrl)}, shortCircuit: true } : n(s, c); }`)}`);
const THREE = await import(threeUrl);
const { createInteraction } = await import('../src/app/interact.js');

const DT = 1 / 60;
const W = 800, H = 600;
// one grabbable marker per body, at a point of that body
const MARKS = { pedalR: [0, 0, 0.05], crank: [0.08, 0, 0.075], frame: [0.3, 0.45, 0], saddle: [0, 0.1, 0], rearWheel: [0, 0, 0.07] };

// The app around interact.js: a canvas that only records listeners, a camera
// square on to the drive side, and the simulation with its force calls recorded.
function rigUp(tool = 'drag') {
  const sim = createBikeSim({ mode: 'upright', terrain: createTerrain({ flat: true }) });
  sim.settle(2);
  const calls = { addSpring: [], addForce: [], applyImpulse: [], removeForce: [] };
  for (const name of Object.keys(calls)) {
    const real = sim[name];
    sim[name] = (...args) => {
      const result = real(...args);
      calls[name].push({ args, result });
      return result;
    };
  }
  const listeners = {};
  const canvas = {
    style: {},
    addEventListener: (type, fn) => { listeners[type] = fn; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    setPointerCapture: () => {},
  };
  const camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 100);
  camera.position.set(0.2, 0.5, 4);
  camera.lookAt(0.2, 0.5, 0);
  camera.updateMatrixWorld(true);
  const root = new THREE.Group();
  const marks = {};
  for (const body of Object.keys(MARKS)) {
    marks[body] = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 8), new THREE.MeshBasicMaterial());
    marks[body].userData.body = body;
    root.add(marks[body]);
  }
  const events = [];
  const settings = { tool, force: 400, impulse: 10 };
  const saved = { window: globalThis.window, document: globalThis.document };
  globalThis.window = { addEventListener: () => {} };
  globalThis.document = { activeElement: null, body: {} };
  const interaction = createInteraction({
    canvas, camera, sim, bike: { root }, settings,
    rig: { orbit: () => {}, pan: () => {}, dolly: () => {} },
    parts: { info: (o) => ({ part: o.userData.body, label: o.userData.body, body: o.userData.body }), nearestBody: () => 'frame', setHovered: () => {} },
    emit: (name, data) => events.push([name, data]),
    onTap: () => {}, onDoubleTap: () => {},
  });
  const v = new THREE.Vector3();
  // client pixel of a world point
  const screen = (p) => {
    v.set(p[0], p[1], p[2]).project(camera);
    return { clientX: (v.x * 0.5 + 0.5) * W, clientY: (0.5 - v.y * 0.5) * H };
  };
  let clock = 0;
  const pointer = (type, at, extra = {}) => listeners[type]({ type, pointerType: 'mouse', pointerId: 1, button: 0, timeStamp: clock, ...at, ...extra });
  const api = {
    sim, calls, events, settings, interaction,
    // press on a body's marker; returns the world point under the pointer
    press(body) {
      for (const b of Object.keys(MARKS)) marks[b].position.fromArray(sim.pointWorld(b, MARKS[b]));
      root.updateMatrixWorld(true);
      const p = sim.pointWorld(body, MARKS[body]);
      pointer('pointerdown', screen(p));
      return p;
    },
    // move the pointer to a world point, then run one frame the way main.js does
    frame(p) {
      clock += 1000 * DT;
      if (p) pointer('pointermove', screen(p));
      interaction.update(performance.now());
      sim.step(DT);
    },
    release(p) {
      pointer('pointerup', screen(p));
    },
    // what the force readout would show this frame
    readout() {
      const seen = { arrows: [], labels: [] };
      interaction.draw({ arrow: (...a) => seen.arrows.push(a), label: (...a) => seen.labels.push(a) }, performance.now());
      return seen;
    },
    close() {
      globalThis.window = saved.window;
      globalThis.document = saved.document;
    },
  };
  return api;
}

test('drag tool: a backward circle traced on a pedal spins the cranks and the bike stays put', () => {
  const app = rigUp();
  try {
    const { sim } = app;
    const x0 = sim.base.p[0], crank0 = sim.q.crank, wheel0 = sim.q.rearWheel, clicks0 = sim.telemetry.freewheel.clicks;
    const grab = app.press('pedalR');
    const a0 = Math.atan2(-(grab[1] - sim.base.p[1]), grab[0] - sim.base.p[0]);
    let maxShift = 0, maxNewtons = 0, label = '';
    for (let i = 1; i <= 240; i++) {
      // counter-clockwise seen from the drive side: backward
      const a = a0 - 4 * i * DT, c = sim.base.p;
      app.frame([c[0] + DRIVE.crankLength * Math.cos(a), c[1] - DRIVE.crankLength * Math.sin(a), grab[2]]);
      maxShift = Math.max(maxShift, Math.abs(sim.base.p[0] - x0));
      if (i === 120) {
        const seen = app.readout();
        assert.equal(seen.arrows.length, 1, 'one force arrow');
        label = seen.labels[0][6];
        assert.equal(seen.labels[0][7], 'drag');
      }
      // the grab becomes a drag once the pointer has left the tap radius, a few frames in
      if (app.calls.addSpring.length) maxNewtons = Math.max(maxNewtons, app.calls.addSpring[0].result.magnitude);
    }
    assert.equal(app.calls.addSpring.length, 1);
    const spring = app.calls.addSpring[0];
    assert.equal(spring.args[0].body, 'pedalR');
    assert.equal(spring.args[0].relativeTo, 'frame');
    assert.equal(spring.result.relativeTo, 'frame');
    assert.ok(maxShift < 1e-3, `the bike moved ${(1000 * maxShift).toFixed(3)} mm`);
    assert.ok(sim.q.crank - crank0 < -13, `the cranks turned ${sim.q.crank - crank0} rad`);
    assert.ok(Math.abs(sim.q.rearWheel - wheel0) < 1.5e-3, `the rear wheel turned ${sim.q.rearWheel - wheel0} rad`);
    assert.ok(sim.telemetry.freewheel.clicks - clicks0 > 120, `${sim.telemetry.freewheel.clicks - clicks0} clicks`);
    // the readout still shows what the hand applies
    assert.ok(maxNewtons > 10, `largest pull ${maxNewtons} N`);
    assert.match(label, /^\d+ N$/);
    assert.ok(app.events.some(([name, d]) => name === 'drag' && d.active && d.body === 'pedalR'));
    app.release(grab);
    assert.equal(app.calls.removeForce.length, 1);
    assert.equal(app.calls.removeForce[0].args[0], spring.result);
    assert.equal(app.calls.addForce.length, 0, 'the drag tool leaves no force behind');
  } finally {
    app.close();
  }
});

test('drag tool: a forward push on a pedal drives the bike through the chain', () => {
  const app = rigUp();
  try {
    const { sim } = app;
    const x0 = sim.base.p[0];
    const grab = app.press('pedalR');
    let tension = 0;
    for (let i = 1; i <= 45; i++) {
      // the pedal starts level in front of the BB: pull it down and round
      const a = Math.min(Math.PI / 2, 3 * i * DT), c = sim.base.p;
      app.frame([c[0] + DRIVE.crankLength * Math.cos(a), c[1] - DRIVE.crankLength * Math.sin(a) - 0.08, grab[2]]);
      tension = Math.max(tension, sim.telemetry.chainTension);
    }
    assert.equal(app.calls.addSpring[0].args[0].relativeTo, 'frame');
    assert.ok(tension > 100, `chain tension ${tension} N`);
    assert.ok(sim.base.p[0] - x0 > 0.2 && sim.base.v[0] > 0.5, `the bike went ${sim.base.p[0] - x0} m and rolls at ${sim.base.v[0]} m/s`);
  } finally {
    app.close();
  }
});

test('drag tool: the cranks are reacted by the frame too, every other part is pulled from outside', () => {
  const crank = rigUp();
  try {
    const x0 = crank.sim.base.p[0];
    const grab = crank.press('crank');
    for (let i = 1; i <= 90; i++) crank.frame([grab[0] - Math.min(0.4, i * 0.02), grab[1], grab[2]]);
    assert.equal(crank.calls.addSpring[0].args[0].body, 'crank');
    assert.equal(crank.calls.addSpring[0].args[0].relativeTo, 'frame');
    assert.ok(Math.abs(crank.sim.base.p[0] - x0) < 1e-3, `a pull on the crank arm moved the bike ${crank.sim.base.p[0] - x0} m`);
  } finally {
    crank.close();
  }
  for (const body of ['frame', 'saddle', 'rearWheel']) {
    const app = rigUp();
    try {
      const x0 = app.sim.base.p[0];
      const grab = app.press(body);
      for (let i = 1; i <= 120; i++) app.frame([grab[0] - Math.min(0.4, i * 0.02), grab[1], grab[2]]);
      assert.equal(app.calls.addSpring[0].args[0].body, body);
      assert.equal(app.calls.addSpring[0].args[0].relativeTo, 'world');
      // the camera of this rig stands still, so the bike follows the pointer the whole 0.4 m
      assert.ok(Math.abs(app.sim.base.p[0] - x0 + 0.4) < 0.01, `${body}: the bike moved ${app.sim.base.p[0] - x0} m`);
    } finally {
      app.close();
    }
  }
});

test('pin tool: a force left on a pedal is reacted by the frame, one left on the saddle is not', () => {
  for (const [body, relativeTo] of [['pedalR', 'frame'], ['crank', 'frame'], ['saddle', 'world']]) {
    const app = rigUp('pin');
    try {
      const { sim } = app;
      const x0 = sim.base.p[0], crank0 = sim.q.crank;
      const grab = app.press(body);
      // straight forward: along the crank, which starts level with the pedal in front of the BB
      const to = [grab[0] + 0.12, grab[1], grab[2]];
      for (let i = 1; i <= 4; i++) app.frame(to);
      app.release(to);
      assert.equal(app.calls.addForce.length, 1, `${body}: one pinned force`);
      const pin = app.calls.addForce[0];
      assert.equal(pin.args[0].body, body);
      assert.equal(pin.args[0].relativeTo, relativeTo);
      assert.equal(pin.result.relativeTo, relativeTo);
      assert.ok(Math.hypot(...pin.result.force) > 20, `${body}: pinned ${pin.result.force}`);
      assert.equal(app.interaction.pinList().length, 1);
      const seen = app.readout();
      assert.match(seen.labels[0][6], /^\d+ N$/);
      assert.equal(seen.labels[0][7], 'pin');
      for (let i = 0; i < 180; i++) app.frame(null);
      const dx = sim.base.p[0] - x0;
      // a pin along the crank goes straight into the frame and moves nothing; the same pin on the saddle rides the bike away
      if (relativeTo === 'frame') assert.ok(Math.abs(dx) < 1e-3 && Math.abs(sim.base.v[0]) < 1e-3 && Math.abs(sim.q.crank - crank0) < 0.1, `${body}: the pinned force moved the bike ${dx} m, crank ${sim.q.crank - crank0} rad`);
      else assert.ok(dx > 1, `${body}: the pinned force moved the bike ${dx} m`);
    } finally {
      app.close();
    }
  }
});

test('impulse tool: a strike on a pedal or the cranks is reacted by the frame, any other strike comes from outside', () => {
  for (const [body, relativeTo] of [['pedalR', 'frame'], ['crank', 'frame'], ['saddle', 'world'], ['rearWheel', 'world']]) {
    const app = rigUp('impulse');
    try {
      const grab = app.press(body);
      app.release(grab);
      assert.equal(app.calls.applyImpulse.length, 1, `${body}: one strike`);
      const [hitBody, , impulse, options] = app.calls.applyImpulse[0].args;
      assert.equal(hitBody, body);
      assert.ok(Math.abs(Math.hypot(...impulse) - 10) < 1e-9, `${body}: impulse ${impulse}`);
      assert.deepEqual(options, { relativeTo });
      assert.ok(app.events.some(([name, d]) => name === 'impulse' && d.body === body));
    } finally {
      app.close();
    }
  }
});

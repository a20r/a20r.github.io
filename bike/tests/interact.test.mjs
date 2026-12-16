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
// a corner of the right pedal's platform, off its axle: a pull there tips the pedal as well
const PEDAL_EDGE = [0.035, 0.006, 0.06];
// where the camera stands: azimuth and elevation in degrees as camera.js counts them, 'three-quarter' being the view the app opens in
const VIEWS = { drive: [0, 0], 'three-quarter': [38, 16] };
const PAWL_AT_CRANK = (2 * Math.PI) / 36 / DRIVE.ratio;

// The app around interact.js: a canvas that only records listeners, a camera
// square on to the drive side unless another view is asked for, and the
// simulation with its force calls recorded. The camera stands still unless
// it is told to follow the bike, as the app's does.
function rigUp(tool = 'drag', { force = 400, timeScale = 1, rider = 0, view = 'drive', follow = false } = {}) {
  const sim = createBikeSim({ mode: 'upright', terrain: createTerrain({ flat: true }) });
  sim.controls.riderMass = rider;
  sim.settle(2);
  sim.controls.timeScale = timeScale;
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
  const az = (VIEWS[view][0] * Math.PI) / 180, el = (VIEWS[view][1] * Math.PI) / 180;
  camera.position.set(0.2 + 4 * Math.sin(az) * Math.cos(el), 0.5 + 4 * Math.sin(el), 4 * Math.cos(az) * Math.cos(el));
  camera.lookAt(0.2, 0.5, 0);
  camera.updateMatrixWorld(true);
  const stood = { camera: camera.position.x, bike: sim.base.p[0] };
  const root = new THREE.Group();
  const marks = {};
  for (const body of Object.keys(MARKS)) {
    marks[body] = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 8), new THREE.MeshBasicMaterial());
    marks[body].userData.body = body;
    root.add(marks[body]);
  }
  const events = [];
  const settings = { tool, force, impulse: 10 };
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
    if (follow) {
      camera.position.x = stood.camera + sim.base.p[0] - stood.bike;
      camera.updateMatrixWorld(true);
    }
    v.set(p[0], p[1], p[2]).project(camera);
    return { clientX: (v.x * 0.5 + 0.5) * W, clientY: (0.5 - v.y * 0.5) * H };
  };
  let clock = 0;
  const pointer = (type, at, extra = {}) => listeners[type]({ type, pointerType: 'mouse', pointerId: 1, button: 0, timeStamp: clock, ...at, ...extra });
  const api = {
    sim, calls, events, settings, interaction,
    // press on a body's marker, moved to `local` if given; returns the world point under the pointer
    press(body, local = MARKS[body]) {
      for (const b of Object.keys(MARKS)) marks[b].position.fromArray(sim.pointWorld(b, b === body ? local : MARKS[b]));
      root.updateMatrixWorld(true);
      const p = sim.pointWorld(body, local);
      pointer('pointerdown', screen(p));
      return p;
    },
    // move the pointer to a world point, then run one frame the way main.js does; `steered` runs between the pointer and the physics
    frame(p, steered) {
      clock += 1000 * DT;
      if (p) pointer('pointermove', screen(p));
      interaction.update(performance.now());
      if (steered) steered();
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

// ------------------------------------------------- circles a hand would trace
// Trace a circle on a grabbed point of the cranks the way a hand does: from
// the point itself, up to speed over a third of a second, round a centre `off`
// from the crank axle at `radius` times the starting distance, then a stop
// and a rest. rev is in turns per second of the hand, negative for backward.
function traceCircle(app, { body = 'pedalR', local, rev, seconds = 3, rest = 1, off = [0, 0], radius = 1, steered } = {}) {
  const { sim } = app;
  const grab = app.press(body, local);
  const c0 = sim.pointWorld('crank', [0, 0, 0]);
  const r0 = Math.hypot(grab[0] - c0[0] - off[0], grab[1] - c0[1] - off[1]);
  const a0 = Math.atan2(-(grab[1] - c0[1] - off[1]), grab[0] - c0[0] - off[0]);
  const start = { x: sim.base.p[0], crank: sim.q.crank, wheel: sim.q.rearWheel, clicks: sim.telemetry.freewheel.clicks };
  const out = { grab, maxShift: 0, forward: 0, maxTension: 0, maxNewtons: 0 };
  let was = sim.q.crank, at = grab;
  const frames = Math.round((seconds + rest) / DT);
  for (let i = 1; i <= frames; i++) {
    const t = Math.min(i * DT, seconds);
    const a = a0 + 2 * Math.PI * rev * (t < 0.3 ? (t * t) / 0.6 : t - 0.15);
    const r = r0 * (1 + (radius - 1) * Math.min(1, t));
    // the camera of the app follows the bike, so the circle is traced about the axle where it is now
    const c = sim.pointWorld('crank', [0, 0, 0]);
    at = [c[0] + off[0] + r * Math.cos(a), c[1] + off[1] - r * Math.sin(a), grab[2]];
    app.frame(at, steered);
    if (sim.q.crank > was) out.forward += sim.q.crank - was;
    was = sim.q.crank;
    out.maxShift = Math.max(out.maxShift, Math.abs(sim.base.p[0] - start.x));
    out.maxTension = Math.max(out.maxTension, sim.telemetry.chainTension);
    if (app.calls.addSpring.length) out.maxNewtons = Math.max(out.maxNewtons, app.calls.addSpring[0].result.magnitude);
  }
  app.release(at);
  out.dx = sim.base.p[0] - start.x;
  out.crank = sim.q.crank - start.crank;
  out.wheel = sim.q.rearWheel - start.wheel;
  out.clicks = sim.telemetry.freewheel.clicks - start.clicks;
  out.turned = 2 * Math.PI * rev * (seconds - 0.15);
  return out;
}

// The cranks went backward only, the freewheel clicked, and nothing reached the rear wheel or the ground.
function assertBackPedalled(r, name, leastCrank) {
  assert.ok(r.maxShift < 1e-3, `${name}: the bike moved ${(1000 * r.maxShift).toFixed(3)} mm`);
  assert.ok(r.forward < 0.1 * PAWL_AT_CRANK, `${name}: the cranks came forward ${r.forward} rad on the way`);
  assert.ok(r.crank < leastCrank, `${name}: the cranks turned ${r.crank} rad of the ${r.turned} rad traced`);
  assert.ok(Math.abs(r.wheel) < 2e-3, `${name}: the rear wheel turned ${r.wheel} rad`);
  assert.ok(r.maxTension < 1, `${name}: chain tension ${r.maxTension} N`);
  assert.ok(r.clicks > 20, `${name}: ${r.clicks} clicks`);
}

test('drag tool: a backward circle faster than the cranks can follow never comes round to drive the bike', () => {
  // the cranks keep up to about 2.5 turns a second at 400 N and lag behind a faster hand, a lighter pull or a slowed clock
  const cases = [
    ['1.5 rev/s', { rev: -1.5 }, {}, -25],
    ['2 rev/s', { rev: -2 }, {}, -33],
    ['2.5 rev/s', { rev: -2.5 }, {}, -40],
    ['2.5 rev/s with a rider aboard', { rev: -2.5 }, { rider: 80 }, -40],
    ['100 N, 1 rev/s', { rev: -1 }, { force: 100 }, -16],
    ['100 N, 2.5 rev/s', { rev: -2.5 }, { force: 100 }, -10],
    ['10 N, 0.5 rev/s', { rev: -0.5 }, { force: 10 }, -3],
    ['10 N, 2.5 rev/s', { rev: -2.5 }, { force: 10 }, -3],
    ['quarter speed, 1.5 rev/s', { rev: -1.5 }, { timeScale: 0.25 }, -8],
    ['tenth speed, 1.5 rev/s', { rev: -1.5 }, { timeScale: 0.1 }, -3],
    ['tenth speed, 2.5 rev/s', { rev: -2.5 }, { timeScale: 0.1 }, -3],
  ];
  for (const [name, gesture, options, leastCrank] of cases) {
    const app = rigUp('drag', options);
    try {
      assertBackPedalled(traceCircle(app, gesture), name, leastCrank);
    } finally {
      app.close();
    }
  }
});

test('drag tool: an off-centre circle, a grab on the edge of a pedal or on the crank arm back-pedal the same', () => {
  const cases = [
    ['centre 4 cm off, growing to 1.3 times the crank', { rev: -2, off: [0.03, -0.025], radius: 1.3 }, -33],
    ['edge of the pedal', { rev: -2, local: PEDAL_EDGE }, -33],
    ['edge of the pedal, centre 3.6 cm off, 2.5 rev/s', { rev: -2.5, local: PEDAL_EDGE, off: [-0.02, 0.03], radius: 1.2 }, -40],
    ['crank arm', { rev: -2, body: 'crank', local: [0.1, 0, 0.075] }, -25],
  ];
  for (const [name, gesture, leastCrank] of cases) {
    const app = rigUp();
    try {
      assertBackPedalled(traceCircle(app, gesture), name, leastCrank);
    } finally {
      app.close();
    }
  }
});

test('drag tool: in the three-quarter view the pull stays in the plane the cranks turn in', () => {
  const cases = [['1 rev/s', { rev: -1 }, -16], ['2 rev/s', { rev: -2 }, -33], ['2 rev/s on the edge of the pedal', { rev: -2, local: PEDAL_EDGE }, -33]];
  for (const [name, gesture, leastCrank] of cases) {
    const app = rigUp('drag', { view: 'three-quarter' });
    try {
      let offPlane = 0;
      const r = traceCircle(app, {
        ...gesture,
        steered: () => {
          // held upright the cranks turn in a plane of constant z: a pull aimed out of it could not go round the axle with the pointer
          const spring = app.calls.addSpring[0];
          if (spring) offPlane = Math.max(offPlane, Math.abs(spring.result.target[2] - app.sim.pointWorld('pedalR', spring.args[0].point)[2]));
        },
      });
      assert.ok(offPlane < 1e-9, `${name}: the pull left the plane of the cranks by ${offPlane} m`);
      assertBackPedalled(r, name, leastCrank);
    } finally {
      app.close();
    }
  }
});

test('drag tool: the pull never runs more than 100 degrees round the axle ahead of the pedal', () => {
  // 100 N cannot turn the cranks at 2.5 turns a second: the pointer laps the pedal again and again
  const app = rigUp('drag', { force: 100 });
  try {
    const { sim } = app;
    let most = -Infinity, least = Infinity, frame = 0;
    const r = traceCircle(app, {
      rev: -2.5,
      steered: () => {
        const spring = app.calls.addSpring[0];
        if (!spring || ++frame < 3) return;
        const o = sim.pointWorld('crank', [0, 0, 0]), g = sim.pointWorld('pedalR', spring.args[0].point), t = spring.result.target;
        // how far round the axle the pull is ahead of the pedal, counted backward (counter-clockwise from the drive side)
        let lead = Math.atan2(t[1] - o[1], t[0] - o[0]) - Math.atan2(g[1] - o[1], g[0] - o[0]);
        lead -= 2 * Math.PI * Math.round(lead / (2 * Math.PI));
        most = Math.max(most, lead);
        least = Math.min(least, lead);
      },
    });
    assert.ok(most < (100 * Math.PI) / 180 + 1e-6, `the pull ran ${(most * 180) / Math.PI} degrees ahead`);
    assert.ok(most > (99 * Math.PI) / 180, `the pointer never outran the pedal: ${(most * 180) / Math.PI} degrees at most`);
    assert.ok(least > -0.02, `the pull fell ${(-least * 180) / Math.PI} degrees behind the pedal, which turns the cranks forward`);
    assert.ok(r.crank < -10 && r.crank > 0.6 * r.turned, `the cranks lagged: ${r.crank} rad of ${r.turned} rad`);
    assertBackPedalled(r, '100 N, 2.5 rev/s', -10);
  } finally {
    app.close();
  }
});

test('drag tool: a forward circle the cranks cannot keep up with goes on driving the bike', () => {
  for (const view of ['drive', 'three-quarter']) {
    const app = rigUp('drag', { view, follow: true });
    try {
      const r = traceCircle(app, { rev: 2.5, seconds: 2 });
      // the hand goes round faster than the chain lets the cranks turn: they still only ever go forward
      assert.ok(r.crank > 8 && r.forward - r.crank < 0.05, `${view}: the cranks turned ${r.crank} rad, ${r.forward} rad of it forward`);
      assert.ok(r.dx > 5 && r.maxTension > 300, `${view}: the bike went ${r.dx} m, chain tension ${r.maxTension} N`);
    } finally {
      app.close();
    }
  }
});

test('drag tool: the damping of a pull on the cranks is sized for the cranks, and for a pedal most of it acts at the pedal axle', () => {
  const I = 0.02, k = 400 / 0.25;
  for (const [body, local] of [['pedalR', MARKS.pedalR], ['pedalR', PEDAL_EDGE], ['crank', MARKS.crank], ['saddle', MARKS.saddle]]) {
    const app = rigUp();
    try {
      const { sim } = app;
      const grab = app.press(body, local);
      let o = null, held = null, axle = null;
      for (let i = 1; i <= 4; i++) {
        app.frame([grab[0] - 0.02 * i, grab[1] + 0.01 * i, grab[2]], () => {
          // where things are when the pull is steered
          const spring = app.calls.addSpring[0];
          if (!spring) return;
          o = sim.pointWorld('crank', [0, 0, 0]);
          held = sim.pointWorld(body, spring.args[0].point);
          if (spring.result.steadyPoint) axle = sim.pointWorld(body, spring.result.steadyPoint);
        });
      }
      const spring = app.calls.addSpring[0].result;
      assert.equal(spring.stiffness, k);
      if (body === 'saddle') {
        // every other part keeps the damping of a pull on the whole bike
        assert.ok(Math.abs(spring.damping - 2 * Math.sqrt(k * 5)) < 1e-9, `saddle: damping ${spring.damping}`);
        assert.equal(spring.steadyPoint, null);
        assert.equal(spring.steadyDamping, 0);
        continue;
      }
      // critical damping of the spring against what a hand at p feels of the cranks: their inertia over the square of its distance from the axle
      const critical = (p) => 2 * Math.sqrt(k * Math.min(5, I / ((p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2)));
      const atGrab = spring.damping / critical(held);
      if (body === 'crank') {
        assert.ok(Math.abs(atGrab - 1.5) < 1e-9, `crank arm: damping ratio ${atGrab}`);
        assert.equal(spring.steadyPoint, null);
        assert.equal(spring.steadyDamping, 0);
      } else {
        assert.ok(Math.abs(atGrab - 0.5) < 1e-9, `pedal at ${local}: damping ratio ${atGrab} at the grabbed point`);
        assert.deepEqual(spring.steadyPoint, [0, 0, app.calls.addSpring[0].args[0].point[2]]);
        const atAxle = spring.steadyDamping / critical(axle);
        assert.ok(Math.abs(atAxle - 1) < 1e-9, `pedal at ${local}: damping ratio ${atAxle} at the pedal axle`);
        assert.ok(Math.abs(spring.steadyDamping - 2 * Math.sqrt((k * I) / DRIVE.crankLength ** 2)) < 1e-3, `pedal at ${local}: ${spring.steadyDamping} N s/m at the pedal axle`);
      }
    } finally {
      app.close();
    }
  }
});

test('drag tool: a pedal yanked up by its edge and held does not bounce back and tick the freewheel', () => {
  for (const pull of [[0, 0.12], [-0.1, 0.1], [-0.3, 0.05]]) {
    const app = rigUp();
    try {
      const { sim } = app;
      const x0 = sim.base.p[0], crank0 = sim.q.crank;
      const grab = app.press('pedalR', PEDAL_EDGE);
      let maxShift = 0, tension = 0, forward = 0, was = crank0;
      for (let i = 1; i <= 90; i++) {
        app.frame([grab[0] + pull[0], grab[1] + pull[1], grab[2]]);
        maxShift = Math.max(maxShift, Math.abs(sim.base.p[0] - x0));
        tension = Math.max(tension, sim.telemetry.chainTension);
        if (sim.q.crank > was) forward += sim.q.crank - was;
        was = sim.q.crank;
      }
      assert.ok(sim.q.crank - crank0 < -0.3, `pull ${pull}: the cranks turned ${sim.q.crank - crank0} rad`);
      assert.ok(forward < 1e-3, `pull ${pull}: the cranks swung back ${forward} rad`);
      assert.ok(maxShift < 2e-4 && tension < 1, `pull ${pull}: the bike moved ${(1000 * maxShift).toFixed(3)} mm, chain tension ${tension} N`);
    } finally {
      app.close();
    }
  }
});

// ------------------------------------------------------------------ pin tool
// Drag a grabbed point by `move` over a few frames, let go with the pin tool, and watch what the force left behind does.
function pinAndWatch(app, { body = 'pedalR', local, move, frames = 6, seconds = 10 }) {
  const { sim } = app;
  const start = { x: sim.base.p[0], crank: sim.q.crank };
  const grab = app.press(body, local);
  const to = [grab[0] + move[0], grab[1] + move[1], grab[2]];
  for (let i = 1; i <= frames; i++) app.frame(to);
  // the arrow of the drag as it is let go: from the grabbed point to where the pull aims
  const spring = app.calls.addSpring[0];
  const from = sim.pointWorld(body, spring.args[0].point), aim = spring.result.target.slice();
  app.release(to);
  const out = { pin: app.calls.addForce[0], arrow: [aim[0] - from[0], aim[1] - from[1], aim[2] - from[2]], maxShift: 0, peakRate: 0, maxTension: 0 };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    app.frame(null);
    out.maxShift = Math.max(out.maxShift, Math.abs(sim.base.p[0] - start.x));
    out.peakRate = Math.max(out.peakRate, Math.abs(sim.qd.crank));
    out.maxTension = Math.max(out.maxTension, sim.telemetry.chainTension);
  }
  out.dx = sim.base.p[0] - start.x;
  out.crank = sim.q.crank - start.crank;
  return out;
}

test('pin tool: a backward pull left on a pedal or the crank arm swings the cranks to it and the bike stays put', () => {
  const cases = [
    ['pedal, back', { move: [-0.12, 0] }, {}],
    ['pedal, back, 100 N', { move: [-0.12, 0] }, { force: 100 }],
    ['pedal, back, rider aboard', { move: [-0.12, 0] }, { rider: 80 }],
    ['edge of the pedal, back and up, let go at once', { move: [-0.1, 0.1], local: PEDAL_EDGE, frames: 3 }, {}],
    ['edge of the pedal, up, let go at once', { move: [0, 0.12], local: PEDAL_EDGE }, {}],
    ['crank arm, back and up', { move: [-0.1, 0.1], body: 'crank', local: [0.1, 0, 0.075] }, {}],
    ['crank arm, up, let go at once', { move: [0, 0.2], body: 'crank', local: [0.1, 0, 0.075], frames: 2 }, {}],
    ['pedal, up, let go at once', { move: [0, 0.2], frames: 2 }, {}],
  ];
  for (const [name, gesture, options] of cases) {
    const app = rigUp('pin', options);
    try {
      const { sim } = app;
      const r = pinAndWatch(app, gesture);
      assert.equal(app.calls.addForce.length, 1, `${name}: one pinned force`);
      const given = r.pin.args[0];
      assert.equal(given.relativeTo, 'frame');
      assert.ok(Math.hypot(...r.pin.result.force) > 20, `${name}: pinned ${r.pin.result.force}`);
      // what stays is the pull along the arrow, REACH (0.25 m) of stretch for the whole force setting, without the damper of the drag
      const k = app.settings.force / 0.25, F = r.pin.result.force;
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(F[i] - k * r.arrow[i]) < 1e-6, `${name}: pinned ${F}, the arrow was ${r.arrow.map((v) => k * v)}`);
      // the hand that leaves the force also steadies the cranks: without that they whirl in it and the bike rides away
      assert.ok(given.damping > 10 && given.damping < 1000, `${name}: damping ${given.damping} N s/m`);
      if (given.body === 'crank') assert.deepEqual(given.point, app.calls.addSpring[0].args[0].point);
      else assert.deepEqual(given.point, [0, 0, app.calls.addSpring[0].args[0].point[2]], `${name}: the force goes through the pedal axle`);
      assert.ok(r.maxShift < 1e-3, `${name}: the bike moved ${(1000 * r.maxShift).toFixed(3)} mm in 10 s`);
      assert.ok(r.maxTension < 1, `${name}: chain tension ${r.maxTension} N`);
      assert.ok(r.peakRate < 30, `${name}: the cranks reached ${r.peakRate} rad/s`);
      assert.ok(Math.abs(sim.qd.crank) < 1e-3 && Math.abs(sim.base.v[0]) < 1e-4, `${name}: cranks at ${sim.qd.crank} rad/s, bike at ${sim.base.v[0]} m/s after 10 s`);
      assert.ok(r.crank < -0.3, `${name}: the cranks swung ${r.crank} rad`);
      // at rest the point of the cranks that carries the force lies downstream of the axle along it
      const o = sim.pointWorld('crank', [0, 0, 0]), p = sim.pointWorld(given.body, given.point);
      const arm = [p[0] - o[0], p[1] - o[1]], along = (arm[0] * F[0] + arm[1] * F[1]) / Math.hypot(arm[0], arm[1]) / Math.hypot(F[0], F[1]);
      assert.ok(along > 0.99, `${name}: the cranks rest ${(Math.acos(Math.min(1, along)) * 180) / Math.PI} degrees off the line of the force`);
    } finally {
      app.close();
    }
  }
});

test('pin tool: a downward push left on the forward pedal drives the bike, and a pin on any other part has no damper', () => {
  for (const [force, least] of [[400, 3], [100, 1.2]]) {
    const app = rigUp('pin', { force });
    try {
      const r = pinAndWatch(app, { move: [0, -0.12], seconds: 4 });
      assert.equal(r.pin.args[0].relativeTo, 'frame');
      assert.ok(r.pin.result.force[1] < -30, `${force} N: pinned ${r.pin.result.force}`);
      assert.ok(r.dx > least && r.maxTension > 50, `${force} N: the bike went ${r.dx} m, chain tension ${r.maxTension} N`);
      assert.ok(r.crank > 1.2 && r.crank < 2, `${force} N: the cranks turned ${r.crank} rad, the pedal to the bottom`);
    } finally {
      app.close();
    }
  }
  const app = rigUp('pin');
  try {
    const r = pinAndWatch(app, { body: 'saddle', move: [0.12, 0], seconds: 3 });
    assert.equal(r.pin.args[0].relativeTo, 'world');
    assert.equal(r.pin.args[0].damping, 0);
    assert.deepEqual(r.pin.args[0].point, app.calls.addSpring[0].args[0].point);
    assert.ok(r.dx > 1, `the pinned force moved the bike ${r.dx} m`);
  } finally {
    app.close();
  }
});

// The contracts of the trail scene: which new modules stay free of three.js and the DOM, the shapes every
// module returns, and the forwarding terrain that lets the one simulation change ground.
// A module whose first line still says Placeholder is also called here; once it is real it may need a browser,
// and the tests that call it are skipped.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { createTerrain } from '../src/physics/terrain.js';
import { createSceneTerrain } from '../src/app/scene-terrain.js';
import { FRAME_DT, stateNumbers } from './helpers.mjs';

// modules that use three.js import it by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
const THREE = await import(`${vendor}three.module.js`);

const SRC = new URL('../src/', import.meta.url);
// no three.js and no DOM anywhere in them: they decide shape or behaviour and run under node
const PURE = [
  'app/scene-terrain.js',
  'trail/rng.js', 'trail/course-data.js', 'trail/course.js', 'trail/profile-terrain.js',
  'trail/rider.js', 'trail/session.js', 'trail/pose.js',
  'trail/ground-data.js', 'trail/scatter.js', 'trail/shots.js', 'trail/tiers.js',
];
// no three.js, and the DOM only inside functions
const NO_THREE = ['app/ui/scene-ui.js'];
const WITH_THREE = [
  'app/space.js', 'app/scenes.js',
  'trail/textures.js', 'trail/atmosphere.js', 'trail/ground.js', 'trail/features.js', 'trail/foliage.js', 'trail/trees.js',
  'trail/cover.js', 'trail/props.js', 'trail/particles.js', 'trail/cameras.js', 'trail/scenery.js', 'trail/index.js', 'trail/debug.js',
];
const load = (file) => import(new URL(file, SRC).href);

const { createProfileTerrain } = await load('trail/profile-terrain.js');
const { createCourse } = await load('trail/course.js');
const { createSpace } = await load('app/space.js');

// False while every file is a placeholder, else the reason to skip a test that calls them in node.
function real(...files) {
  const made = files.filter((file) => !/^\/\/ Owner: W\d+\. Placeholder/.test(readFileSync(new URL(file, SRC), 'utf8')));
  return made.length ? `${made.join(', ')} no longer a placeholder: checked in the browser` : false;
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec = (v, n) => (Array.isArray(v) || ArrayBuffer.isView(v)) && v.length === n && Array.from(v).every(isNumber);
const functions = (object, names, where) => {
  for (const name of names) assert.equal(typeof object[name], 'function', `${where}.${name} is a function`);
};
const has = (object, names, where) => {
  for (const name of names) assert.ok(name in object, `${where}.${name}`);
};

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// Every file a module reaches through its imports, with the specifiers that are not relative paths.
function importGraph(file) {
  const files = new Map();
  const outside = [];
  const computed = [];
  const visit = (url) => {
    if (files.has(url.href)) return;
    const code = stripComments(readFileSync(url, 'utf8'));
    files.set(url.href, code);
    if (/\bimport\s*\(\s*[^'"\s)]/.test(code)) computed.push(url.href);
    const found = [...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g), ...code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g), ...code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)];
    for (const [, spec] of found) {
      if (spec.startsWith('./') || spec.startsWith('../')) visit(new URL(spec, url));
      else outside.push(spec);
    }
  };
  visit(new URL(file, SRC));
  return { files, outside, computed };
}

// The app around a scene, as far as the placeholder scene needs it.
function fakeApp() {
  const studioTerrain = createTerrain();
  const ground = createSceneTerrain(studioTerrain);
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  const app = {
    reset({ x = 0, mode = sim.mode } = {}) {
      sim.reset({ mode, x });
      sim.settle(1.2);
    },
  };
  const events = [];
  const ctx = {
    app, sim, ground, studioTerrain, space: createSpace(), settings: { paused: false },
    stage: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400), renderer: null },
    rig: null, bike: { root: new THREE.Group() }, parts: null, overlays: null, interaction: { holding: false }, keyboard: null,
    quality: null, emit: (name, data) => events.push([name, data]), applyTheme() {}, fit() {},
  };
  return { ctx, events };
}

// A fixed studio ride: pedal over the rollers, coast, brake. Returns every number of the public state.
// The sim clock is left out because a reset does not rewind it.
function studioRide(sim, mode, frames = 360) {
  const c = sim.controls;
  c.riderMass = mode === 'stand' ? 0 : 80;
  c.brakeFront = 0;
  c.brakeRear = 0;
  c.crankTorque = 0;
  sim.reset({ mode, x: 5 });
  sim.settle(1.2);
  for (let i = 0; i < frames; i++) {
    c.crankTorque = i < 180 ? 60 : 0;
    c.brakeRear = i >= 300 ? 0.4 : 0;
    sim.step(FRAME_DT);
  }
  return [sim.faults, ...stateNumbers(sim)];
}

// ---------------------------------------------------------------- imports

test('trail contract: the pure modules reach no three.js, no package and no DOM', async () => {
  for (const file of PURE) {
    const { files, outside, computed } = importGraph(file);
    assert.deepEqual(outside, [], `${file} imports only relative files`);
    assert.deepEqual(computed, [], `${file} has no import with a computed name`);
    for (const [href, code] of files) {
      assert.ok(!href.includes('/vendor/'), `${file} reaches ${href}`);
      const dom = code.match(/\b(?:document|window|navigator|localStorage)\s*[.[]/);
      assert.equal(dom, null, `${file} touches the DOM in ${href}`);
    }
    assert.equal(typeof (await load(file)), 'object', `${file} imports in node`);
  }
});

test('trail contract: the scene interface module imports without three.js and without a DOM', async () => {
  for (const file of NO_THREE) {
    const { outside } = importGraph(file);
    assert.deepEqual(outside, [], `${file} imports only relative files`);
    const mod = await load(file);
    assert.equal(typeof mod.createSceneUI, 'function');
  }
});

test('trail contract: every module that draws imports in node once three resolves', async () => {
  const factories = {
    'app/space.js': 'createSpace', 'app/scenes.js': 'createScenes',
    'trail/textures.js': 'createTextures', 'trail/atmosphere.js': 'createAtmosphere', 'trail/ground.js': 'createGround',
    'trail/features.js': 'createFeatures', 'trail/foliage.js': 'createFoliage', 'trail/trees.js': 'createTrees',
    'trail/cover.js': 'createCover', 'trail/props.js': 'createProps', 'trail/particles.js': 'createParticles',
    'trail/cameras.js': 'createCameras', 'trail/scenery.js': 'createScenery', 'trail/index.js': 'createTrailScene',
    'trail/debug.js': 'createDebug',
  };
  for (const file of WITH_THREE) {
    const mod = await load(file);
    assert.equal(typeof mod[factories[file]], 'function', `${file} exports ${factories[file]}`);
    const { outside } = importGraph(file);
    assert.deepEqual(outside.filter((s) => s !== 'three' && !s.startsWith('three/addons/')), [], `${file} imports nothing from outside but three`);
  }
});

test('trail contract: the studio never loads a trail module', () => {
  // the app reaches the trail only through import() in main.js, so nothing under src/app may import it statically
  for (const file of ['app/scene-terrain.js', 'app/space.js', 'app/scenes.js', 'app/ui/scene-ui.js']) {
    const { files } = importGraph(file);
    for (const href of files.keys()) assert.ok(!href.includes('/src/trail/'), `${file} reaches ${href}`);
  }
});

// ------------------------------------------------------------ scene terrain

test('trail contract: the scene terrain has the terrain interface plus use and current', () => {
  const first = createTerrain();
  const ground = createSceneTerrain(first);
  assert.deepEqual(Object.keys(ground).sort(), [...Object.keys(first), 'use', 'current'].sort());
  for (const name of Object.keys(first)) assert.equal(typeof ground[name], typeof first[name], name);
  assert.equal(ground.io, first.io);
  assert.equal(ground.current, first);
  assert.equal(ground.period, first.period);
  assert.equal(ground.features, first.features);
  // every query answers as the active terrain does
  const out = [0, 0, 0, 0];
  const ref = [0, 0, 0, 0];
  for (const x of [0.3, 6.7, 14.05, 17.0, 21.3, 30.1, 32.5, 47.9, 55.2]) {
    assert.equal(ground.height(x), first.height(x));
    assert.deepEqual(ground.normal(x, 0), first.normal(x, 0));
    assert.equal(ground.sdf(x, 0.05, 0.1, out), first.sdf(x, 0.05, 0.1, ref));
    assert.deepEqual(out, ref);
    assert.equal(ground.ceiling(x - 1.3, x + 1.3), first.ceiling(x - 1.3, x + 1.3));
  }
  assert.deepEqual(ground.sample(0, 48, 97), first.sample(0, 48, 97));
  assert.deepEqual(ground.profile(0, 48), first.profile(0, 48));
});

test('trail contract: use() takes a terrain on the same io array and refuses any other', () => {
  const first = createTerrain();
  const ground = createSceneTerrain(first);
  const points = Float64Array.of(-10, 0, 0, 0, 100, -9, 140, -9);
  const features = [{ type: 'rocks', label: 'Somewhere', x0: 20, x1: 30 }];
  assert.throws(() => ground.use(createTerrain()), /io/);
  assert.throws(() => ground.use(createProfileTerrain({ points, features })), /io/);
  assert.throws(() => ground.use(null));
  assert.equal(ground.current, first, 'a refused terrain changes nothing');

  const trail = createProfileTerrain({ points, features, io: first.io });
  ground.use(trail);
  assert.equal(ground.current, trail);
  assert.equal(ground.io, first.io);
  assert.equal(ground.period, trail.period);
  assert.equal(ground.features, features);
  assert.equal(ground.height(50), trail.height(50));
  assert.ok(Math.abs(ground.height(50) + 4.5) < 1e-12);
  ground.io[0] = 49;
  ground.io[1] = 51;
  ground.ceilingIO();
  assert.equal(ground.io[3], trail.ceiling(49, 51));
  ground.use(first);
  assert.equal(ground.height(50), first.height(50));
  assert.equal(ground.period, first.period);
});

for (const mode of ['stand', 'upright']) {
  test(`trail contract: in ${mode} mode a run on the scene terrain is bit-identical to one on the plain terrain`, () => {
    const plain = createBikeSim({ mode, terrain: createTerrain() });
    const ground = createSceneTerrain(createTerrain());
    const switched = createBikeSim({ mode, terrain: ground });
    assert.equal(switched.terrain, ground);
    const ref = studioRide(plain, mode);
    assert.ok(ref.every(Number.isFinite));
    if (mode === 'upright') assert.ok(plain.base.p[0] > 8, `the ride reaches the rollers, x = ${plain.base.p[0]}`);
    assert.deepStrictEqual(studioRide(switched, mode), ref);
    assert.equal(switched.time, plain.time);
  });
}

test('trail contract: after a visit to another terrain the studio run is still bit-identical', () => {
  const ref = studioRide(createBikeSim({ mode: 'upright', terrain: createTerrain() }), 'upright');
  const studio = createTerrain();
  const ground = createSceneTerrain(studio);
  const sim = createBikeSim({ mode: 'upright', terrain: ground });
  const course = createCourse();
  ground.use(createProfileTerrain({ points: course.profilePoints(), features: course.features, io: studio.io }));
  sim.controls.riderMass = 80;
  sim.controls.brakeRear = 0.2;
  sim.reset({ mode: 'upright', x: 100 });
  sim.settle(0.5);
  for (let i = 0; i < 120; i++) sim.step(FRAME_DT);
  assert.ok(sim.base.p[1] < -5, 'the bike is on the descent');
  ground.use(studio);
  assert.deepStrictEqual(studioRide(sim, 'upright'), ref);
});

// ---------------------------------------------------------- profile terrain

test('trail contract: the profile terrain has the members of the studio terrain, with the same arguments', () => {
  const studio = createTerrain();
  const trail = createProfileTerrain({ points: Float64Array.of(0, 0, 10, -1, 10, -1.3, 20, -2), features: [] });
  assert.deepEqual(Object.keys(trail).sort(), Object.keys(studio).sort());
  for (const name of Object.keys(studio)) {
    assert.equal(typeof trail[name], typeof studio[name], name);
    if (typeof studio[name] === 'function') assert.equal(trail[name].length, studio[name].length, `arguments of ${name}`);
  }
  assert.ok(trail.io instanceof Float64Array && trail.io.length === studio.io.length);
  assert.notEqual(trail.io, studio.io);
  assert.equal(trail.period, 1e9);
  const shared = createProfileTerrain({ points: Float64Array.of(0, 0, 10, -1), io: studio.io, period: 500 });
  assert.equal(shared.io, studio.io);
  assert.equal(shared.period, 500);
  assert.deepEqual(shared.features, []);
  // a vertical face is two points with the same x
  assert.ok(Math.abs(trail.height(5) + 0.5) < 1e-12);
  assert.ok(Math.abs(trail.height(9.999) + 0.9999) < 1e-9);
  assert.ok(Math.abs(trail.height(10.001) + 1.30007) < 1e-9);
});

// ------------------------------------------------------------------ course

test('trail contract: the course object has the shape of the plan', async () => {
  const data = await load('trail/course-data.js');
  const course = createCourse({ seed: 7 });
  assert.equal(course.seed, 7);
  assert.equal(course.name, 'Sap Run');
  assert.deepEqual([course.length, course.finish, course.sMin, course.sMax, course.ds, course.n], [720, 712, -40, 800, 0.05, 16801]);
  assert.equal(createCourse().seed, 7, 'the default seed');

  has(course.tables, ['kappa', 'psi', 'X', 'Z', 'gradeLine', 'smooth', 'bank', 'halfWidth', 'limit'], 'tables');
  for (const name in course.tables) {
    assert.ok(course.tables[name] instanceof Float64Array, `tables.${name}`);
    assert.equal(course.tables[name].length, course.n, `tables.${name}`);
    assert.ok(course.tables[name].every(Number.isFinite), `tables.${name} is finite`);
  }

  assert.ok(Array.isArray(course.steps));
  for (const step of course.steps) assert.ok(isNumber(step.s) && step.h > 0);
  assert.ok(course.bumps instanceof Float64Array && course.bumps.length % 5 === 0);
  for (let i = 4; i < course.bumps.length; i += 5) assert.ok(data.BUMP_KINDS[course.bumps[i]], 'bump kind');
  assert.ok(Array.isArray(course.features));
  for (const f of course.features) {
    assert.ok(typeof f.type === 'string' && typeof f.label === 'string' && isNumber(f.x0) && f.x1 >= f.x0);
  }

  assert.equal(course.places.length, 8);
  let edge = 0;
  for (const p of course.places) {
    assert.ok(typeof p.id === 'string' && typeof p.label === 'string');
    assert.equal(p.s0, edge, `${p.id} starts where the place before it ends`);
    assert.ok(p.s1 > p.s0);
    assert.ok(course.zones[p.zone], `${p.id} names a zone`);
    edge = p.s1;
  }
  assert.equal(edge, course.length);
  for (const id in course.zones) {
    const z = course.zones[id];
    assert.ok(z.openness >= 0 && z.openness <= 1 && z.fogDensity > 0 && z.exposure > 0, `zone ${id}`);
  }

  assert.ok(course.stations instanceof Float64Array && course.stations.length >= 2);
  assert.equal(course.stations[0], 0);
  for (let i = 1; i < course.stations.length; i++) {
    const gap = course.stations[i] - course.stations[i - 1];
    assert.ok(gap > 0 && gap <= 40, `station ${i} is ${gap} m after the one before`);
  }
  assert.ok(course.stations[course.stations.length - 1] < 700);

  functions(course, [
    'heading', 'curvature', 'position', 'toWorld', 'fromWorld',
    'gradeLine', 'macro', 'profile', 'grade', 'slope', 'profilePoints',
    'surface', 'groundY', 'density', 'zoneAt', 'surfaceKind', 'speedLimit', 'simToWorld',
  ], 'course');
});

test('trail contract: the course functions return what the plan says', () => {
  const course = createCourse();
  const out2 = [0, 0];
  const out3 = [0, 0, 0];
  let lastX = -Infinity;
  for (const s of [-30, -3, 0, 9.5, 110, 256.5, 345, 432, 509.9, 540, 600, 712, 720, 790]) {
    for (const name of ['heading', 'curvature', 'gradeLine', 'macro', 'profile', 'grade', 'slope', 'speedLimit']) {
      assert.ok(isNumber(course[name](s)), `${name}(${s})`);
    }
    assert.ok(Math.abs(course.slope(s) + Math.atan(course.grade(s))) < 1e-12, 'slope is -atan(grade)');
    assert.equal(course.position(s, out2), out2);
    assert.ok(isVec(out2, 2));
    assert.ok(out2[0] > lastX, 'world X rises along the course');
    lastX = out2[0];
    // d is positive to the right of travel, and the right of heading psi is (sin psi, cos psi) in (X, Z)
    const h = course.heading(s);
    assert.equal(course.toWorld(s, 1.5, out3), out3);
    assert.ok(Math.abs(out3[0] - (out2[0] + 1.5 * Math.sin(h))) < 1e-9 && Math.abs(out3[2] - (out2[1] + 1.5 * Math.cos(h))) < 1e-9);
    assert.ok(Math.abs(out3[1] - course.surface(s, 1.5)) < 1e-12);
    assert.ok(Math.abs(course.surface(s, 0) - course.macro(s)) < 1e-12, 'on the centre line the surface is macro(s)');
    const sd = course.fromWorld(out3[0], out3[2], [0, 0]);
    assert.ok(Math.abs(sd[0] - s) < 1e-3 && Math.abs(sd[1] - 1.5) < 1e-3, `fromWorld(toWorld(${s}, 1.5)) gives ${sd}`);
    assert.ok(isNumber(course.groundY(out3[0], out3[2])));
    const density = course.density(out3[0], out3[2] + 6);
    assert.ok(density >= 0 && density <= 1);
    assert.equal(course.density(out2[0], out2[1]), 0, 'no trees on the centre line');
    assert.ok(['leaves', 'loam', 'rock', 'plank', 'grass'].includes(course.surfaceKind(s)));
    const zone = {};
    assert.equal(course.zoneAt(s, zone), zone);
    assert.ok(isNumber(zone.openness) && zone.fogDensity > 0 && zone.exposure > 0);
  }
  assert.ok(course.speedLimit(100) > 0);
  assert.ok(Math.abs(course.speedLimit(course.finish)) < 1e-6, 'the limit is zero at the finish');
  assert.ok(Math.abs(course.speedLimit(course.finish + 5)) < 1e-9);
  assert.ok(course.gradeLine(course.length) < course.gradeLine(0) - 50, 'the course descends');

  const points = course.profilePoints();
  assert.ok(points instanceof Float64Array && points.length >= 4 && points.length % 2 === 0);
  assert.ok(points[0] <= course.sMin && points[points.length - 2] >= course.sMax - 1e-9, 'the polyline spans the tables');
  for (let i = 2; i < points.length; i += 2) assert.ok(points[i] >= points[i - 2], 's never decreases along the polyline');
  const terrain = createProfileTerrain({ points, features: course.features });
  for (const s of [-20, 0.4, 55, 250.25, 471.6, 700, 715]) {
    assert.ok(Math.abs(terrain.height(s) - course.profile(s)) < 2e-3, `the polyline is the profile at ${s}`);
  }
});

test('trail contract: simToWorld is the rigid transform of the plan, column-major', () => {
  const course = createCourse();
  const out = new Float64Array(16);
  for (const sRef of [0, 97.3, 256.5, 430, 705]) {
    const pos = course.position(sRef, [0, 0]);
    const psi = course.heading(sRef);
    for (const lean of [0, 0.3, -0.48]) {
      assert.equal(course.simToWorld(sRef, lean, out), out);
      assert.deepEqual([out[3], out[7], out[11], out[15]], [0, 0, 0, 1]);
      // a rotation: orthonormal columns and a right-handed frame
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          const dot = out[a * 4] * out[b * 4] + out[a * 4 + 1] * out[b * 4 + 1] + out[a * 4 + 2] * out[b * 4 + 2];
          assert.ok(Math.abs(dot - (a === b ? 1 : 0)) < 1e-12);
        }
      }
      const det = new THREE.Matrix4().fromArray(out).determinant();
      assert.ok(Math.abs(det - 1) < 1e-12);
    }
    // upright: sim +X goes to (cos psi, 0, -sin psi), world Y is sim y, and the point at sRef lands on the centre line
    course.simToWorld(sRef, 0, out);
    assert.ok(Math.abs(out[0] - Math.cos(psi)) < 1e-12 && Math.abs(out[1]) < 1e-12 && Math.abs(out[2] + Math.sin(psi)) < 1e-12);
    assert.ok(Math.abs(out[4]) < 1e-12 && Math.abs(out[5] - 1) < 1e-12 && Math.abs(out[6]) < 1e-12);
    const y = 0.7;
    const wx = out[0] * sRef + out[4] * y + out[12];
    const wy = out[1] * sRef + out[5] * y + out[13];
    const wz = out[2] * sRef + out[6] * y + out[14];
    assert.ok(Math.abs(wx - pos[0]) < 1e-9 && Math.abs(wy - y) < 1e-9 && Math.abs(wz - pos[1]) < 1e-9);
    // a positive lean tips the top of the bike to the rider's right
    course.simToWorld(sRef, 0.3, out);
    const right = [Math.sin(psi), 0, Math.cos(psi)];
    assert.ok(out[4] * right[0] + out[6] * right[2] > 0.2);
  }
  assert.ok(course.simToWorld(10, 0) instanceof Float64Array, 'without an out array it makes one');
});

// ---------------------------------------------------- rider, session, pose

test('trail contract: rider, session and pose have the interfaces of the plan', async () => {
  const { createRider } = await load('trail/rider.js');
  const { createSession } = await load('trail/session.js');
  const { createPose } = await load('trail/pose.js');
  const course = createCourse();
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points: course.profilePoints(), features: course.features }) });
  sim.controls.riderMass = 80;

  const rider = createRider({ sim, course });
  assert.equal(typeof rider.auto, 'boolean');
  assert.equal(typeof rider.assist, 'boolean');
  assert.ok([5, 7, 9].includes(rider.cruise));
  rider.cruise = 9;
  assert.equal(rider.cruise, 9);
  rider.cruise = 7;
  rider.assist = false;
  assert.equal(rider.assist, false);
  rider.assist = true;
  functions(rider, ['arm', 'update'], 'rider');
  has(rider.state, ['s', 'target', 'limit', 'torque', 'pedal', 'moment'], 'rider.state');

  const session = createSession({ sim, course, rider });
  functions(session, ['spawn', 'beforeStep', 'on'], 'session');
  const heard = [];
  for (const event of ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'place', 'finish']) session.on(event, () => heard.push(event));
  session.spawn({ at: 45 });
  assert.equal(session.phase, 'settling');
  assert.equal(sim.mode, 'upright');
  assert.ok(course.stations.includes(session.station) && session.station <= 45, `spawned at the station at or before 45 m: ${session.station}`);
  assert.ok(Math.abs(sim.base.p[0] - session.station) < 1, 'the bike stands at the station');
  assert.ok(sim.controls.brakeFront > 0 && sim.controls.brakeRear > 0, 'the brakes hold the bike during the settle');
  assert.ok(Math.abs(sim.telemetry.speed) < 0.05);
  assert.equal(session.clock, 0);
  assert.ok(heard.includes('spawn'));

  const pose = createPose({ sim, course });
  functions(pose, ['update', 'snap'], 'pose');
  const intent = { brake: false, pedal: false, held: false };
  let p = null;
  for (let i = 0; i < 90; i++) {
    session.beforeStep(FRAME_DT, intent);
    sim.step(FRAME_DT);
    p = pose.update(FRAME_DT, false);
  }
  assert.equal(session.phase, 'riding');
  assert.ok(heard.includes('release'));
  assert.ok(session.clock > 0 && session.clock < 1.5);
  assert.ok(stateNumbers(sim).every(Number.isFinite));
  for (const name of ['s', 'target', 'limit', 'torque', 'pedal', 'moment']) assert.ok(isNumber(rider.state[name]), `rider.state.${name}`);
  for (const name of ['brakeFront', 'brakeRear']) assert.ok(sim.controls[name] >= 0 && sim.controls[name] <= 1, name);
  assert.ok(isNumber(sim.controls.crankTorque));

  for (const name of ['sRef', 'speed', 'heading', 'slope', 'lean', 'steer']) assert.ok(isNumber(p[name]), `pose.${name}`);
  assert.ok(p.matrix instanceof Float64Array && p.matrix.length === 16 && p.matrix.every(Number.isFinite));
  assert.ok(p.place === null || course.places.includes(p.place));
  assert.ok(Math.abs(p.sRef - 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0])) < 1e-9, 'sRef is midway between the axles');
  pose.snap();

  // manual riding: the rider leaves the three ride controls alone
  rider.auto = false;
  sim.controls.brakeRear = 0.37;
  sim.controls.crankTorque = 11;
  rider.update(FRAME_DT, intent);
  assert.equal(sim.controls.brakeRear, 0.37);
  assert.equal(sim.controls.crankTorque, 11);
  rider.arm();
});

// ---------------------------------------------- ground, scatter, shots, tiers

test('trail contract: ground chunks and scatter records have the layouts of the plan', async () => {
  const { buildGroundChunk, sectionAt } = await load('trail/ground-data.js');
  const { buildScatter, eachCollider, CELL } = await load('trail/scatter.js');
  const course = createCourse();
  for (const k of [0, 7, 39]) {
    const chunk = buildGroundChunk(course, k);
    has(chunk, ['position', 'normal', 'weight', 'uv', 'index'], 'chunk');
    assert.ok(chunk.position instanceof Float32Array && chunk.position.length > 0 && chunk.position.length % 3 === 0);
    const vertices = chunk.position.length / 3;
    assert.ok(chunk.normal instanceof Float32Array && chunk.normal.length === vertices * 3);
    assert.ok(chunk.uv instanceof Float32Array && chunk.uv.length === vertices * 2);
    assert.ok(ArrayBuffer.isView(chunk.weight) && chunk.weight.length > 0 && chunk.weight.length % vertices === 0);
    assert.ok((chunk.index instanceof Uint16Array || chunk.index instanceof Uint32Array) && chunk.index.length > 0 && chunk.index.length % 3 === 0);
    assert.ok(chunk.index.every((i) => i < vertices));
    assert.ok(chunk.position.every(Number.isFinite) && chunk.normal.every(Number.isFinite));
    // world space: the chunk lies where the course puts that span
    const x0 = course.position(course.sMin + k * 20, [0, 0])[0];
    const x1 = course.position(course.sMin + (k + 1) * 20, [0, 0])[0];
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < chunk.position.length; i += 3) {
      lo = Math.min(lo, chunk.position[i]);
      hi = Math.max(hi, chunk.position[i]);
    }
    assert.ok(lo < x0 + 10 && hi > x1 - 10 && lo > x0 - 120 && hi < x1 + 120, `chunk ${k} spans X ${lo} to ${hi}`);
  }
  assert.ok(Math.abs(sectionAt(course, 100) - course.profile(100)) < 0.003);

  const scatter = buildScatter(course, { seed: 7 });
  assert.ok(scatter.trees instanceof Float32Array && scatter.trees.length % 8 === 0);
  assert.ok(scatter.treeKind instanceof Uint8Array && scatter.treeKind.length === scatter.trees.length / 8);
  for (let i = 8; i < scatter.trees.length; i += 8) assert.ok(scatter.trees[i] >= scatter.trees[i - 8], 'trees are sorted by X');
  for (const kind of ['fern', 'sapling', 'leafPile', 'boulder', 'log']) {
    assert.ok(scatter.cover[kind] instanceof Float32Array && scatter.cover[kind].length % 8 === 0, `cover.${kind}`);
  }
  for (const kind of ['sapPosts', 'wallStones', 'blazes']) assert.ok(scatter.props[kind] instanceof Float32Array, `props.${kind}`);
  assert.ok(scatter.colliders instanceof Float32Array && scatter.colliders.length % 3 === 0);
  assert.equal(CELL, 4);
  // the grid query visits every collider near a point, each once
  const near = course.toWorld(300, 6, [0, 0, 0]);
  const seen = new Set();
  eachCollider(scatter, near[0], near[2], 6, (X, Z, r, index) => {
    assert.ok(isNumber(X) && isNumber(Z) && r > 0 && !seen.has(index));
    seen.add(index);
  });
  for (let i = 0; i < scatter.colliders.length; i += 3) {
    const reach = Math.hypot(scatter.colliders[i] - near[0], scatter.colliders[i + 1] - near[2]);
    if (reach <= 6) assert.ok(seen.has(i / 3), `collider ${i / 3} at ${reach} m was not visited`);
  }
});

test('trail contract: shots and tiers have the interfaces of the plan', async () => {
  const shots = await load('trail/shots.js');
  const tiers = await load('trail/tiers.js');
  const course = createCourse();
  assert.equal(typeof shots.SHOTS, 'object');
  assert.equal(typeof shots.DIRECTOR, 'object');
  const pose = { sRef: 120, speed: 7, heading: course.heading(120), slope: course.slope(120), lean: 0, steer: 0, place: null, matrix: course.simToWorld(120, 0) };
  for (const s of [-40, 0, 3, 50, 256, 435, 520, 716]) {
    const id = shots.directorShot(s);
    assert.ok(shots.SHOTS[id], `directorShot(${s}) names a shot: ${id}`);
    pose.sRef = s;
    for (const aspect of [16 / 9, 9 / 19.5]) {
      const out = { position: [0, 0, 0], target: [0, 0, 0], fov: 0 };
      assert.equal(shots.evaluate(id, pose, course, aspect, 0.5, out), out);
      assert.ok(isVec(out.position, 3) && isVec(out.target, 3));
      assert.ok(out.fov > 10 && out.fov < 120);
      assert.ok(Math.hypot(out.position[0] - out.target[0], out.position[1] - out.target[1], out.position[2] - out.target[2]) > 0.1);
    }
  }
  assert.ok(isVec(shots.evaluate(shots.directorShot(100), pose, course, 1.5, 0).position, 3), 'without an out object it makes one');

  for (const name of ['desktop', 'phone', 'low']) {
    assert.equal(tiers.pickTier({ touch: true, minSide: 390, deviceMemory: 4, hardwareConcurrency: 4, override: name }), name);
  }
  assert.ok(['desktop', 'phone', 'low'].includes(tiers.pickTier({ touch: false, minSide: 900, deviceMemory: 8, hardwareConcurrency: 8, override: null })));
  const applied = [];
  const ladder = tiers.createLadder({ tier: 'phone', apply: (state) => applied.push(state), locked: true });
  assert.ok(Number.isInteger(ladder.rung) && ladder.rung >= 0);
  assert.equal(typeof ladder.state, 'object');
  functions(ladder, ['sample', 'rest'], 'ladder');
  const rung = ladder.rung;
  ladder.rest();
  for (let i = 0; i < 400; i++) ladder.sample(0.05);
  assert.equal(ladder.rung, rung, 'a locked ladder never steps');
});

// ------------------------------------------------------------------- space

test('trail contract: space is the identity until set, converts both ways and resets', () => {
  const space = createSpace();
  assert.equal(space.identity, true);
  assert.ok(space.matrix.isMatrix4 && space.inverse.isMatrix4);
  assert.deepEqual([space.sRef, space.heading, space.lean], [0, 0, 0]);
  functions(space, ['set', 'reset', 'toWorld', 'toSim', 'dirToWorld', 'dirToSim'], 'space');
  const v = new THREE.Vector3(1.25, -0.5, 0.75);
  for (const name of ['toWorld', 'toSim', 'dirToWorld', 'dirToSim']) {
    assert.equal(space[name](v), v, `${name} returns its vector`);
    assert.deepEqual(v.toArray(), [1.25, -0.5, 0.75], `${name} is the identity in the studio`);
  }

  const course = createCourse();
  const sRef = 256.5;
  const lean = -0.47;
  const elements = course.simToWorld(sRef, lean);
  space.set(elements, { sRef, heading: 0.6, lean });
  assert.equal(space.identity, false);
  assert.deepEqual([space.sRef, space.heading, space.lean], [sRef, 0.6, lean]);
  assert.deepEqual(space.matrix.elements, Array.from(elements));
  const product = new THREE.Matrix4().multiplyMatrices(space.matrix, space.inverse);
  const eye = new THREE.Matrix4();
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(product.elements[i] - eye.elements[i]) < 1e-9, `matrix * inverse, element ${i}`);

  const p = new THREE.Vector3(sRef + 0.4, course.macro(sRef) + 0.9, 0.2);
  const want = p.clone().applyMatrix4(space.matrix);
  assert.equal(space.toWorld(p), p);
  assert.ok(p.distanceTo(want) < 1e-12);
  space.toSim(p);
  assert.ok(p.distanceTo(new THREE.Vector3(sRef + 0.4, course.macro(sRef) + 0.9, 0.2)) < 1e-9, 'toSim undoes toWorld');
  // a direction turns with the frame, is not moved, and keeps its length
  const d = new THREE.Vector3(3, -4, 12);
  const turned = d.clone().transformDirection(space.matrix).multiplyScalar(13);
  assert.equal(space.dirToWorld(d), d);
  assert.ok(d.distanceTo(turned) < 1e-9);
  assert.ok(Math.abs(d.length() - 13) < 1e-12);
  space.dirToSim(d);
  assert.ok(d.distanceTo(new THREE.Vector3(3, -4, 12)) < 1e-9);

  // a transform that cannot be inverted is refused and the last one stays
  const before = space.matrix.elements.slice();
  const bad = Array.from(elements);
  bad[13] = NaN;
  assert.equal(space.set(bad, { sRef: 1, heading: 1, lean: 1 }), false);
  assert.equal(space.set(new Array(16).fill(0), { sRef: 1, heading: 1, lean: 1 }), false);
  assert.deepEqual(space.matrix.elements, before);
  assert.equal(space.sRef, sRef);

  space.reset();
  assert.equal(space.identity, true);
  assert.deepEqual(space.matrix.elements, eye.elements);
  assert.deepEqual(space.inverse.elements, eye.elements);
  assert.deepEqual([space.sRef, space.heading, space.lean], [0, 0, 0]);
});

// ------------------------------------------------- scenery, cameras, layers

const samplePose = (course, s) => ({
  sRef: s, speed: 7, heading: course.heading(s), slope: course.slope(s), lean: 0, steer: 0, place: course.places[0], matrix: course.simToWorld(s, 0),
});

test('trail contract: the scenery placeholder has the interface of the plan', { skip: real('trail/scenery.js') }, async () => {
  const { createScenery } = await load('trail/scenery.js');
  const { buildScatter } = await load('trail/scatter.js');
  const course = createCourse();
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  const scenery = createScenery({ renderer: null, scene: new THREE.Scene(), camera, course, scatter: buildScatter(course, { seed: 7 }), tier: 'desktop' });
  assert.ok(scenery.group.isObject3D);
  functions(scenery, ['prepare', 'update', 'apply', 'groundHeight', 'pushOut', 'attach', 'detach', 'counts', 'dispose'], 'scenery');
  const look = scenery.look;
  assert.ok(look.fog.isFogExp2);
  assert.ok(look.sun.color.isColor && isNumber(look.sun.intensity) && look.sun.direction.isVector3);
  assert.ok(Math.abs(look.sun.direction.length() - 1) < 1e-9);
  assert.ok(look.hemi.sky.isColor && look.hemi.ground.isColor && isNumber(look.hemi.intensity));
  assert.ok(isNumber(look.toneMapping) && isNumber(look.exposure) && look.near > 0 && look.far > look.near);
  const building = scenery.prepare();
  assert.equal(typeof building.next, 'function');
  for (const progress of building) assert.ok(progress === undefined || (progress >= 0 && progress <= 1));
  scenery.update(1 / 60, samplePose(course, 60), camera);
  scenery.apply({ tier: 'desktop' });
  assert.ok(Math.abs(scenery.groundHeight(60, 3) - course.groundY(60, 3)) < 0.05);
  const eye = new THREE.Vector3(60, course.groundY(60, 3) + 1, 3);
  assert.equal(scenery.pushOut(eye), eye);
  const material = new THREE.MeshStandardMaterial();
  const hook = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  scenery.attach(material);
  scenery.detach(material);
  assert.equal(material.onBeforeCompile, hook, 'detach puts the compile hook back');
  assert.equal(material.customProgramCacheKey, key, 'detach puts the cache key back');
  const counts = scenery.counts();
  assert.ok(isNumber(counts.calls) && isNumber(counts.triangles));
  scenery.dispose();
});

test('trail contract: the cameras placeholder has the interface of the plan', { skip: real('trail/cameras.js', 'trail/scenery.js') }, async () => {
  const { createScenery } = await load('trail/scenery.js');
  const { createCameras, CAMERA_NAMES } = await load('trail/cameras.js');
  const { buildScatter } = await load('trail/scatter.js');
  const course = createCourse();
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  const scenery = createScenery({ renderer: null, scene: new THREE.Scene(), camera, course, scatter: buildScatter(course, { seed: 7 }), tier: 'desktop' });
  const cameras = createCameras({ camera, rig: null, course, scenery });
  assert.equal(typeof cameras.name, 'string');
  functions(cameras, ['set', 'cycle', 'update', 'takeOver', 'resume', 'crashView'], 'cameras');
  for (const name of ['director', 'chase', 'bar', 'wheel', 'side', 'drone', 'orbit']) {
    cameras.set(name);
    assert.equal(cameras.name, name, `set('${name}')`);
  }
  cameras.set('nowhere');
  assert.equal(cameras.name, 'orbit', 'an unknown name changes nothing');
  cameras.set('director');
  const seen = new Set();
  for (let i = 0; i < CAMERA_NAMES.length; i++) {
    seen.add(cameras.name);
    cameras.cycle();
  }
  assert.deepEqual([...seen].sort(), ['bar', 'chase', 'director', 'orbit', 'wheel'], 'cycle steps through the five cameras of the chip');
  assert.equal(cameras.name, 'director');
  cameras.set('chase');
  assert.equal(cameras.update(1 / 60, samplePose(course, 60), { phase: 'riding', station: 40, clock: 1 }), true);
  assert.ok(camera.position.toArray().every(Number.isFinite) && camera.quaternion.toArray().every(Number.isFinite));
  assert.ok(camera.position.y > course.groundY(camera.position.x, camera.position.z) + 0.3, 'the camera is above the ground');
});

const SHARED = ['trail/textures.js', 'trail/atmosphere.js', 'trail/foliage.js'];
const LAYERS = { ground: 'createGround', features: 'createFeatures', trees: 'createTrees', cover: 'createCover', props: 'createProps', particles: 'createParticles' };

// What the scenery hands every drawing layer, built from the placeholders.
async function layerEnv() {
  const { buildScatter } = await load('trail/scatter.js');
  const course = createCourse();
  const env = { renderer: null, course, scatter: buildScatter(course, { seed: 7 }), tier: 'desktop' };
  env.textures = (await load('trail/textures.js')).createTextures({ size: 512 });
  env.atmosphere = (await load('trail/atmosphere.js')).createAtmosphere(env);
  env.foliage = (await load('trail/foliage.js')).createFoliage(env);
  return env;
}

test('trail contract: the texture, atmosphere and foliage placeholders have their interfaces', { skip: real(...SHARED) }, async () => {
  const env = await layerEnv();
  for (const name of ['atlas', 'litter', 'dirt', 'rock', 'cookie', 'noise', 'sign']) assert.ok(env.textures[name].isTexture, `textures.${name}`);
  for (const name of ['maple', 'beech', 'birch', 'conifer']) assert.ok(env.textures.bark[name].isTexture, `textures.bark.${name}`);
  for (const name of ['uTime', 'uSunDir', 'uBikePos', 'uCamPos', 'uCutA', 'uCutB']) assert.ok('value' in env.atmosphere.uniforms[name], `uniforms.${name}`);
  functions(env.atmosphere, ['attach', 'detach', 'prepare', 'update', 'apply', 'counts', 'dispose'], 'atmosphere');
  assert.ok(env.atmosphere.group.isObject3D);
  assert.equal(typeof env.atmosphere.look, 'object');
  assert.ok(env.foliage.material().isMaterial && env.foliage.card().isBufferGeometry);
  env.foliage.dispose();
  env.atmosphere.dispose();
  env.textures.dispose();
});

for (const file in LAYERS) {
  test(`trail contract: the ${file} placeholder has the layer interface`, { skip: real(...SHARED, `trail/${file}.js`) }, async () => {
    const env = await layerEnv();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
    const layer = (await load(`trail/${file}.js`))[LAYERS[file]](env);
    assert.ok(layer.group.isObject3D, `${file}.group`);
    functions(layer, ['prepare', 'update', 'apply', 'counts', 'dispose'], file);
    for (const step of layer.prepare()) assert.ok(step === undefined || isNumber(step));
    layer.update(1 / 60, samplePose(env.course, 60), camera);
    layer.apply({ tier: 'desktop' });
    assert.ok(isNumber(layer.counts().calls) && isNumber(layer.counts().triangles));
    layer.dispose();
  });
}

test('trail contract: the stats object has the fields the page publishes', async () => {
  const { createStats } = await load('trail/debug.js');
  has(createStats(), [
    'tier', 'rung', 'calls', 'triangles', 'shadowCalls', 'shadowTriangles', 'treesDrawn', 'programs', 'geometries', 'textures', 'stepMs', 'sceneMs', 'refillMs',
  ], 'stats');
});

test('trail contract: the debug placeholder has the interface of the plan', { skip: real('trail/debug.js', 'trail/scenery.js') }, async () => {
  const { createScenery } = await load('trail/scenery.js');
  const { createDebug } = await load('trail/debug.js');
  const { buildScatter } = await load('trail/scatter.js');
  const course = createCourse();
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  const scenery = createScenery({ renderer: null, scene: new THREE.Scene(), camera, course, scatter: buildScatter(course, { seed: 7 }), tier: 'desktop' });
  const debug = createDebug({ trail: { course }, scenery });
  assert.ok(debug.group.isObject3D);
  functions(debug, ['update', 'dispose'], 'debug');
  debug.update(samplePose(course, 60));
  debug.dispose();
});

// ------------------------------------------------------- scenes and the trail

const SCENE_FUNCTIONS = ['prepare', 'enter', 'exit', 'beforeStep', 'pose', 'camera', 'present', 'groundHeight', 'groundRef'];
const SCENE_KEYS = ['name', 'modes', 'terrain', 'spawn', 'quality', 'sink', ...SCENE_FUNCTIONS];

test('trail contract: the studio scene does nothing and has every member of the scene contract', { skip: real('app/scenes.js') }, async () => {
  const { createScenes } = await load('app/scenes.js');
  const { ctx } = fakeApp();
  const scenes = createScenes(ctx);
  functions(scenes, ['register', 'go', 'on'], 'scenes');
  assert.equal(scenes.busy, false);
  const studio = scenes.current;
  for (const key of SCENE_KEYS) assert.ok(key in studio, `studio.${key}`);
  functions(studio, SCENE_FUNCTIONS, 'studio');
  assert.equal(studio.name, 'studio');
  assert.equal(studio.modes, null);
  assert.equal(studio.terrain, ctx.studioTerrain);
  assert.equal(studio.spawn, null);
  assert.equal(studio.quality, null);
  assert.equal(studio.sink, null);
  const state = { poses: ctx.sim.poses };
  assert.equal(studio.pose(state, 1 / 60), state);
  assert.equal(studio.camera(1 / 60, new THREE.Vector3()), false);
  assert.equal(studio.groundRef(), 0);
  assert.equal(studio.groundHeight(14.05, 0), ctx.studioTerrain.height(14.05));
  assert.equal(studio.beforeStep(1 / 60), undefined);
  assert.equal(studio.present(1 / 60, 1 / 60), undefined);
  assert.equal(await scenes.go('studio'), studio);
  await assert.rejects(scenes.go('nowhere'));
  assert.equal(scenes.current, studio);
});

const TRAIL_PARTS = ['app/scenes.js', 'trail/index.js', 'trail/scenery.js', 'trail/cameras.js', 'trail/debug.js'];

test('trail contract: the trail scene meets the scene contract and gives the studio back', { skip: real(...TRAIL_PARTS) }, async () => {
  const { createScenes } = await load('app/scenes.js');
  const { createTrailScene } = await load('trail/index.js');
  const ref = studioRide(createBikeSim({ mode: 'upright', terrain: createTerrain() }), 'upright');
  const { ctx, events } = fakeApp();
  const { sim, ground, studioTerrain, space, app } = ctx;
  sim.setMode('stand');
  sim.controls.riderMass = 62;
  const scenes = createScenes(ctx);
  const heard = [];
  scenes.on('scene', (data) => heard.push(data.name));
  scenes.register('trail', () => createTrailScene(ctx));

  const progress = [];
  scenes.on('progress', (data) => progress.push(data.value));
  const pending = scenes.go('trail', { at: 0, cruise: 9 });
  assert.equal(scenes.busy, true);
  const trail = await pending;
  assert.equal(scenes.busy, false);
  assert.equal(scenes.current, trail);
  assert.deepEqual(heard, ['trail']);
  assert.ok(events.some(([name, data]) => name === 'scene' && data.name === 'trail'), 'the app hears the switch');
  assert.ok(progress.length > 0 && progress.every((v) => v >= 0 && v <= 1) && progress[progress.length - 1] === 1);

  for (const key of SCENE_KEYS) assert.ok(key in trail, `trail.${key}`);
  functions(trail, [...SCENE_FUNCTIONS, 'spawn', 'sink'], 'trail');
  assert.equal(trail.name, 'trail');
  assert.deepEqual(trail.modes, ['upright']);
  assert.equal(trail.terrain.io, studioTerrain.io, 'the trail terrain works through the io array the sim captured');
  assert.equal(ground.current, trail.terrain);
  functions(trail.quality, ['sample', 'rest'], 'trail.quality');

  has(app.trail, ['course', 'session', 'rider', 'cameras', 'stats'], 'app.trail');
  assert.equal(app.trail.rider.cruise, 9);
  assert.equal(app.trail.session.phase, 'settling');
  assert.equal(sim.mode, 'upright');
  assert.equal(sim.controls.riderMass, 80);

  // one second of frames, in the order of the app's loop
  const state = { poses: sim.poses };
  trail.sink({ pedal: false, brake: false });
  for (let i = 0; i < 60; i++) {
    trail.quality.sample(FRAME_DT);
    trail.beforeStep(FRAME_DT);
    sim.step(FRAME_DT);
    assert.equal(trail.pose(state, FRAME_DT), state);
    assert.equal(typeof trail.camera(FRAME_DT, new THREE.Vector3()), 'boolean');
    trail.present(FRAME_DT, FRAME_DT);
  }
  assert.equal(space.identity, false);
  assert.deepEqual(ctx.bike.root.matrix.elements, space.matrix.elements);
  assert.equal(ctx.bike.root.matrixAutoUpdate, false);
  assert.ok(Math.abs(space.sRef - 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0])) < 1e-9);
  const course = app.trail.course;
  assert.ok(Math.abs(trail.groundRef() - course.gradeLine(space.sRef)) < 1e-9);
  assert.ok(trail.groundHeight(space.sRef, 0) >= course.groundY(space.sRef, 0) + 0.25 - 1e-9, 'the camera floor is above the ground');
  assert.ok(stateNumbers(sim).every(Number.isFinite));
  trail.spawn({ at: 300 });
  assert.equal(app.trail.session.phase, 'settling');
  assert.ok(sim.base.p[0] > 250 && sim.base.p[0] <= 301);

  const studio = await scenes.go('studio');
  assert.equal(studio.name, 'studio');
  assert.deepEqual(heard, ['trail', 'studio']);
  assert.equal(ground.current, studioTerrain);
  assert.equal(space.identity, true);
  assert.equal(ctx.bike.root.matrixAutoUpdate, true);
  assert.deepEqual(ctx.bike.root.matrix.elements, new THREE.Matrix4().elements);
  assert.ok(ctx.stage.scene.children.every((child) => !child.visible), 'nothing of the trail is drawn in the studio');
  assert.equal('trail' in app, false);
  assert.equal(sim.mode, 'stand', 'the mode of before the visit is back');
  assert.equal(sim.controls.riderMass, 62);
  assert.deepStrictEqual(studioRide(sim, 'upright'), ref, 'the studio rides exactly as it did before the visit');

  // a second visit reuses the prepared scene
  assert.equal(await scenes.go('trail'), trail);
  await scenes.go('studio');
});

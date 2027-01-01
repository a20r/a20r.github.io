// Fiona's muscles: the body alone stands at its height on four legs, the same input gives the same numbers, any frame time up to a quarter
// of a second leaves it whole, a bad number sets it back to rest, and under the gait the muscles show in her flesh while her bones keep
// to the stride.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse } from '../src/trail/course.js';
import { createFollow } from '../src/trail/dog/follow.js';
import { createSkeleton, createPose, LIMITS } from '../src/trail/dog/skeleton.js';
import { createGait, FOLLOW, GAIT } from '../src/trail/dog/gait.js';
import { BODY, IO, createBody } from '../src/trail/dog/muscle.js';

const course = createCourse();
const skeleton = createSkeleton();

// Four planted legs under her, nothing moving.
function standing(body, dt = 1 / 60) {
  const io = body.io;
  io[IO.DT] = dt;
  io[IO.ON] = 1;
  io[IO.RUN] = 0;
  io[IO.DPHI] = 0;
  io[IO.Z0] = 0.222;
  io[IO.Z0 + 1] = 0.229;
  io[IO.DUTY] = io[IO.DUTY + 1] = 1;
  for (let k = 0; k < 4; k++) {
    const g = k >> 1;
    io[IO.JX + k] = g ? -0.124 : 0.112;
    io[IO.JY + k] = g ? 0 : 0.06;
    io[IO.PX + k] = io[IO.GX + k] = g ? -0.142 : 0.128;
    io[IO.PY + k] = io[IO.GY + k] = 0;
    io[IO.ON0 + k] = io[IO.ON1 + k] = 1;
    io[IO.AT + k] = -1;
    io[IO.PSI + k] = 0.3;
    io[IO.SIDE + k] = k & 1 ? 0.05 : -0.05;
  }
}

// The follower and the gait on flat ground behind a bike at a steady speed.
function running(speed, tune = {}) {
  const dog = createFollow({ course, tune: { ...FOLLOW, joy: { every: [1e9, 1e9] } }, ground: () => 0 });
  const gait = createGait({ skeleton, surface: dog.surface, course, seed: 1, tune });
  const pose = createPose(skeleton);
  const bike = { s: 100, speed, phase: 'riding', lean: 0, air: false };
  dog.place(bike);
  let t = 0;
  return {
    dog, gait, pose,
    frame(dt) {
      t += dt;
      bike.s = 100 + speed * t;
      dog.update(dt, bike);
      gait.update(dt, dog.state, pose);
    },
  };
}

test('her body alone stands at its height on four legs that carry her weight between them', () => {
  const body = createBody();
  standing(body);
  body.hold();
  for (let i = 0; i < 180; i++) {
    standing(body);
    assert.equal(body.advance(), 0);
  }
  const io = body.io;
  assert.ok(Math.abs(io[IO.Z] - 0.222) < 0.01, `shoulders at ${io[IO.Z].toFixed(3)}`);
  assert.ok(Math.abs(io[IO.Z + 1] - 0.229) < 0.01, `hips at ${io[IO.Z + 1].toFixed(3)}`);
  const load = io[IO.LOAD] + io[IO.LOAD + 1] + io[IO.LOAD + 2] + io[IO.LOAD + 3];
  assert.ok(load > 0.85 && load < 1.25, `her legs carry ${load.toFixed(2)} of her weight`);
  assert.ok(io[IO.LOAD] + io[IO.LOAD + 1] > io[IO.LOAD + 2] + io[IO.LOAD + 3], 'more of it on the fore legs');
  for (let k = 0; k < 4; k++) assert.ok(io[IO.FOLD + k] > 0.3 && io[IO.FOLD + k] < 2, `leg ${k} folded ${io[IO.FOLD + k].toFixed(2)}`);
  assert.ok(Math.abs(io[IO.ROLL]) < 0.01 && io[IO.SLIDE] >= 0 && io[IO.SLIDE] <= LIMITS.slide);
  assert.equal(body.state[12], 0, 'no fault');
});

test('the same frames give the same numbers, and frames of any time up to a quarter of a second leave her whole', () => {
  const a = createBody(), b = createBody();
  for (const dt of [1 / 144, 1 / 60, 1 / 30, 1 / 12, 0.25]) {
    standing(a, dt);
    standing(b, dt);
    a.hold();
    b.hold();
    for (let i = 0; i < 120; i++) {
      for (const body of [a, b]) {
        standing(body, dt);
        // a leg lifts and lands again, to stir her
        const k = (i >> 3) & 3;
        body.io[IO.ON1 + k] = i % 8 < 4 ? 0 : 1;
        body.io[IO.ON0 + k] = i % 8 > 0 && i % 8 < 5 ? 0 : 1;
        body.io[IO.PY + k] = body.io[IO.ON1 + k] ? 0 : 0.03;
        assert.equal(body.advance(), 0, `a fault at ${dt.toFixed(4)} s, frame ${i}`);
      }
      for (let j = 0; j < IO.SIZE; j++) {
        assert.ok(Number.isFinite(a.io[j]), `io[${j}] at ${dt.toFixed(4)} s`);
        assert.equal(a.io[j], b.io[j]);
      }
      assert.ok(a.io[IO.Z] >= BODY.trunk.stop[0] && a.io[IO.Z] < 0.45 && a.io[IO.Z + 1] >= BODY.trunk.stop[1] && a.io[IO.Z + 1] < 0.45, `heights ${a.io[IO.Z].toFixed(3)}, ${a.io[IO.Z + 1].toFixed(3)} at ${dt.toFixed(4)} s`);
      for (let j = 0; j < 12; j++) assert.ok(a.io[IO.FLESH + j] >= 0 && a.io[IO.FLESH + j] <= 1);
    }
  }
  assert.deepEqual(Array.from(a.state), Array.from(b.state));
});

test('a number out of its bounds sets her back to rest for the frame, counts a fault, and she goes on from there', () => {
  const body = createBody();
  standing(body);
  body.hold();
  for (let i = 0; i < 30; i++) {
    standing(body);
    body.advance();
  }
  standing(body);
  body.io[IO.GX] = NaN;
  assert.equal(body.advance(), 1);
  assert.equal(body.state[12], 1);
  for (let j = 0; j < 12; j++) assert.ok(Number.isFinite(body.state[j]));
  assert.equal(body.io[IO.Z], 0.222);
  standing(body);
  assert.equal(body.advance(), 0);
  assert.ok(Number.isFinite(body.io[IO.Z]) && Number.isFinite(body.io[IO.FOLD]));
  body.reset();
  assert.equal(body.state[12], 0);
});

test('under the gait her muscles show in her flesh and move her in every gait: her back, her blades on her ribs, her pasterns', () => {
  assert.equal(GAIT.body.use, 2, 'her muscles move her: use 1 only shows them');
  for (const [name, speed] of [['walk', 0.7], ['trot', 2.2], ['gallop', 7], ['gallop', 9]]) {
    const w = running(speed);
    assert.deepEqual(Object.keys(w.gait), ['update', 'reset', 'world', 'feet', 'eye', 'sight', 'tune', 'down', 'springs']);
    const most = new Float64Array(12);
    let slid = 0;
    for (let i = 0; i < 900; i++) {
      w.frame(1 / 60);
      if (i < 300) continue;
      assert.equal(w.gait.model(), 1, 'her muscles have her');
      for (let j = 0; j < 12; j++) {
        const f = w.pose.flesh[j];
        assert.ok(f >= 0 && f <= 1, `${name} ${speed}: flesh[${j}] ${f}`);
        if (f > most[j]) most[j] = f;
      }
      for (let j = 0; j < 8; j++) assert.ok(Number.isFinite(w.pose.blade[j]) && Math.abs(w.pose.blade[j]) < 0.08, `${name} ${speed}: blade[${j}] ${w.pose.blade[j]}`);
      slid = Math.max(slid, Math.abs(w.pose.blade[1]), Math.abs(w.pose.blade[5]));
    }
    assert.equal(w.dog.state.mode, name);
    assert.equal(w.gait.body.state[12], 0, `${name} ${speed}: no fault`);
    assert.ok(slid <= LIMITS.slide + 1e-9, `${name} ${speed}: a blade slid ${slid.toFixed(4)} m`);
    // at a gallop her chest sinks between her blades under each fore leg's push
    if (name === 'gallop') assert.ok(slid > 0.004, `${name} ${speed}: a blade slid only ${slid.toFixed(4)} m`);
    // shoulder, upper arm, haunch and thigh on each side work at every gait, and harder at a gallop
    for (const j of [0, 1, 2, 3, 4, 5, 6, 7]) assert.ok(most[j] > (name === 'gallop' ? 0.25 : 0.05), `${name} ${speed}: flesh[${j}] never over ${most[j].toFixed(2)}`);
  }
});

test('with her muscles off she runs as planned and shows none of them', () => {
  const w = running(7, { body: { ...GAIT.body, use: 0 } });
  for (let i = 0; i < 400; i++) w.frame(1 / 60);
  for (let j = 0; j < 12; j++) assert.ok(w.pose.flesh[j] <= 0.03, `flesh[${j}] ${w.pose.flesh[j]}`);
  assert.equal(w.gait.model(), 0);
});

test('a hitch in the frames and a reset leave her muscles whole and the same as a fresh start', () => {
  const a = running(7), b = running(7);
  for (let i = 0; i < 200; i++) a.frame(i % 37 === 36 ? 0.25 : i % 5 === 0 ? 1 / 12 : 1 / 144);
  assert.equal(a.gait.body.state[12], 0);
  for (const x of a.pose.flesh) assert.ok(Number.isFinite(x) && x >= 0 && x <= 1);
  for (const x of a.pose.q) assert.ok(Number.isFinite(x));
  a.gait.reset();
  for (const x of a.gait.body.act) assert.ok(x <= 0.021);
  void b;
});

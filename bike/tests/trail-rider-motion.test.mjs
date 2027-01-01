// The rider's riding on the real physics, solved each frame as the page does: contacts held, joints in range, limbs clear of the bike
// and the ground, the head smoother than the bike, a foot down at a stop, a crash and its respawn, the same targets from the same ride
// and nothing allocated per frame. Full rides at three cruises when TRAIL_SLOW=1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createBikeSim } from '../src/physics/bike-sim.js';
import { PT } from '../src/spec.js';
import { createCourse } from '../src/trail/course.js';
import { createProfileTerrain } from '../src/trail/profile-terrain.js';
import { createRider } from '../src/trail/rider.js';
import { createSession } from '../src/trail/session.js';
import { createPose } from '../src/trail/pose.js';
import { groundAt } from '../src/trail/ground-data.js';
import { createSkeleton } from '../src/trail/rider/skeleton.js';
import { createSolver } from '../src/trail/rider/solver.js';
import { createMotion } from '../src/trail/rider/motion.js';

const SLOW = process.env.TRAIL_SLOW === '1' ? false : 'set TRAIL_SLOW=1 to run';
const DT = 1 / 60;
const MM = 0.001;
const DEG = Math.PI / 180;
const TURNED = ['steer', 'forkLower', 'frontWheel'];
const RESIDUAL = 3 * MM; // a hand or foot this far off its contact reads as off it
const KNEE = [2, 140]; // degrees of bend a knee or elbow takes
const ELBOW = [2, 150];
const SADDLE_CLEAR = 25 * MM; // the pelvis above the saddle's top while standing
const PLANT_UP = 6 * MM; // the planted cleat stands this far over the drawn ground, which grass and litter hide a little of
const SOLE = 3 * MM; // and this close to that
const FINISH = 711.9;
// m: shoe, thigh, knee and hand against the bike, as capsules round the bones (a thigh 85 mm at the hip to 55 at the knee, a shin 55,
// a shoe sole 105 mm wide); the bike's tubes by their radii
const CLEAR = { crank: -1 * MM, stay: 0, thigh: 0, lean: -5 * MM, kneeBar: 50 * MM, barEnd: 10 * MM };
const SHOE = [-0.08, -0.04, 0, 0.05, 0.1, 0.15, 0.2];

const course = createCourse();
const points = course.profilePoints();
const skeleton = createSkeleton();
const I = skeleton.index;
const D = skeleton.dims;

// the saddle's top in its own body space, from the nose back to the tail
const RAIL_TILT = PT.saddle.levelAngle + PT.saddle.railTilt;
const railPoint = (back, up) => {
  const x = PT.saddle.clampToNose - back;
  return [Math.cos(RAIL_TILT) * x - Math.sin(RAIL_TILT) * up, PT.saddle.railClamp[1] + Math.sin(RAIL_TILT) * x + Math.cos(RAIL_TILT) * up];
};
const NOSE = railPoint(0, 0.019);
const TAIL = railPoint(0.25, 0.039);
// the saddle's half width, m, by distance back from the nose: a point further out than this is beside it
const HALF_WIDTH = [[0, 0.005], [0.013, 0.017], [0.052, 0.02], [0.078, 0.023], [0.104, 0.027], [0.13, 0.035], [0.156, 0.048], [0.182, 0.065], [0.208, 0.07], [0.26, 0.07]];
function halfWidth(back) {
  for (let i = 1; i < HALF_WIDTH.length; i++) {
    const [b0, w0] = HALF_WIDTH[i - 1], [b1, w1] = HALF_WIDTH[i];
    if (back <= b1) return w0 + ((w1 - w0) * Math.max(0, back - b0)) / (b1 - b0);
  }
  return HALF_WIDTH[HALF_WIDTH.length - 1][1];
}

const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b))));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const toLocal = (body, p) => qrot([-body.q[0], -body.q[1], -body.q[2], body.q[3]], sub(p, body.p));
const toSim = (body, p) => add(qrot(body.q, p), body.p);
// distance from p to the segment ab
function pointSeg(p, a, b) {
  const u = sub(b, a);
  const t = Math.min(Math.max(dot(sub(p, a), u) / (dot(u, u) || 1), 0), 1);
  return Math.hypot(...sub(p, add(a, scale(u, t))));
}
// distance between the segments ab and cd, and the share along ab of the nearest point
function segSeg(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c);
  const A = dot(u, u), B = dot(u, v), C = dot(v, v), D2 = dot(u, w), E = dot(v, w);
  const den = A * C - B * B;
  let s = den > 1e-12 ? Math.min(Math.max((B * E - C * D2) / den, 0), 1) : 0;
  let t = C > 1e-12 ? (B * s + E) / C : 0;
  if (t < 0) {
    t = 0;
    s = Math.min(Math.max(-D2 / A, 0), 1);
  } else if (t > 1) {
    t = 1;
    s = Math.min(Math.max((B - D2) / A, 0), 1);
  }
  return [Math.hypot(...sub(add(a, scale(u, s)), add(c, scale(v, t)))), s];
}
const mat = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

// The page's frame in order: session, physics, pose, turned bars, then the motion and the solver.
function makeRig({ cruise = 7, at = 0 } = {}) {
  const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
  sim.controls.riderMass = 80;
  const rider = createRider({ sim, course });
  rider.cruise = cruise;
  const session = createSession({ sim, course, rider });
  const pose = createPose({ sim, course });
  const solver = createSolver(skeleton);
  const sp = solver.createPose();
  const motion = createMotion({ skeleton, course });
  const shown = Object.create(sim.poses);
  for (const n of TURNED) shown[n] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  const drawn = { saddle: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalL: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalR: { p: [0, 0, 0], q: [0, 0, 0, 1] } };
  const intent = { brake: false, pedal: false, held: false };
  const input = { poses: shown, q: sim.q, telemetry: sim.telemetry, controls: sim.controls, pose: null, rider: rider.state, phase: 'settling', crash: '', side: 0 };
  const rig = { sim, rider, session, pose, motion, solver, sp, shown, drawn, intent, input, now: null, tilt: new Float64Array(16), force: null, events: [] };
  for (const name of ['spawn', 'stall', 'push', 'crash', 'respawn', 'finish']) {
    session.on(name, (e) => {
      rig.events.push(name);
      if (name === 'spawn') {
        pose.snap();
        motion.reset();
        input.crash = '';
        input.side = 0;
      }
      if (name === 'crash') input.crash = e.reason;
    });
  }
  session.spawn({ at });
  pose.snap();
  let last = sim.time;
  rig.frame = () => {
    session.beforeStep(DT, intent);
    if (rig.force) rig.force(sim);
    sim.step(DT);
    rig.now = pose.update(DT, intent.held);
    pose.turned(sim.poses, shown);
    const dt = Math.max(0, sim.time - last);
    last = sim.time;
    input.pose = rig.now;
    input.phase = session.phase;
    motion.update(dt, input);
    solver.solve(motion.targets, sp);
    motion.drawn(shown, sim.q, drawn);
    motion.tilt(rig.now.matrix, rig.tilt);
    rig.dt = dt;
  };
  rig.knock = (dv) => {
    if (!session.knock(dv)) return false;
    pose.fall(dv);
    input.side = Math.sign(dv);
    return true;
  };
  return rig;
}

const bone = (sp, name) => [sp.wp[I[name] * 3], sp.wp[I[name] * 3 + 1], sp.wp[I[name] * 3 + 2]];
const boneQ = (sp, name) => [sp.wq[I[name] * 4], sp.wq[I[name] * 4 + 1], sp.wq[I[name] * 4 + 2], sp.wq[I[name] * 4 + 3]];
const pointOf = (sp, name, p) => {
  const q = qrot(boneQ(sp, name), p);
  const o = bone(sp, name);
  return [o[0] + q[0], o[1] + q[1], o[2] + q[2]];
};

// every number the motion hands on, and the solved joints
function finite(rig) {
  const t = rig.motion.targets;
  const parts = [t.pelvis.p, t.pelvis.q, t.chest.q, t.look, t.headUp, t.hands[0].p, t.hands[0].q, t.hands[1].p, t.hands[1].q, t.feet[0].p, t.feet[0].q,
    t.feet[1].p, t.feet[1].q, t.knees[0], t.knees[1], t.elbows[0], t.elbows[1], t.brake, rig.sp.wp, rig.sp.q];
  for (const a of parts) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return Number.isFinite(t.thumb);
}

// the lowest body point above the drawn ground, m: through the tipped matrix while riding, the crash's own root off the bike
function lowest(rig) {
  const mx = rig.sp.rooted ? rig.sp.root : rig.tilt;
  const near = [0, 0];
  let low = Infinity;
  for (const b of skeleton.bones) {
    if (/^(index|fingers|thumb|toe)/.test(b.name)) continue;
    const w = mat(mx, bone(rig.sp, b.name));
    course.fromWorld(w[0], w[2], near);
    low = Math.min(low, w[1] - groundAt(course, near[0], near[1]));
  }
  return low;
}

// the lowest outside of the limbs off the bike, m: hips, knee pads and elbows by their reach round the joint, and the sole's corners
const REACH = { thighL: 0.09, thighR: 0.09, shinL: 0.075, shinR: 0.075, forearmL: 0.045, forearmR: 0.045 };
function outside(rig) {
  const mx = rig.sp.root;
  const near = [0, 0];
  let low = Infinity;
  const at = (w, r) => {
    course.fromWorld(w[0], w[2], near);
    low = Math.min(low, w[1] - r - groundAt(course, near[0], near[1]));
  };
  for (const name in REACH) at(mat(mx, bone(rig.sp, name)), REACH[name]);
  for (const foot of ['footL', 'footR']) {
    for (const x of [D.toeTip, -D.heel]) for (const z of [-0.045, 0.045]) at(mat(mx, pointOf(rig.sp, foot, [x, D.cleat[1], z])), 0);
  }
  return low;
}

// the sole of a planted foot against the ground under its cleat
function soleGap(rig, i) {
  const w = mat(rig.tilt, pointOf(rig.sp, i === 0 ? 'footL' : 'footR', D.cleat.map((x, k) => (k === 2 && i === 0 ? -x : x))));
  const near = [0, 0];
  course.fromWorld(w[0], w[2], near);
  return w[1] - groundAt(course, near[0], near[1]);
}

// what a stretch of riding shows, frame by frame
function meter(rig) {
  const m = {
    frames: 0, finite: true, residual: 0, residualAt: '', knee: [Infinity, 0], elbow: [Infinity, 0], saddle: Infinity, low: Infinity,
    head: [], bb: [], pelvisStep: 0, planted: [], footDown: 0, crank: Infinity, stay: Infinity, thigh: Infinity, lean: Infinity, kneeBar: Infinity, barEnd: Infinity, at: {},
  };
  const low = (k, x) => {
    if (x < m[k]) {
      m[k] = x;
      m.at[k] = rig.now.sRef.toFixed(1);
    }
  };
  let prevRel = null;
  m.sample = () => {
    const { motion, sp, session } = rig;
    const st = motion.state;
    m.frames++;
    m.finite = m.finite && finite(rig);
    if (st.off || session.phase === 'tumbling' || session.phase === 'fading' || session.phase === 'settling') {
      prevRel = null;
      return;
    }
    for (let k = 0; k < 4; k++) {
      if (sp.residual[k] > m.residual) {
        m.residual = sp.residual[k];
        m.residualAt = `limb ${k} at ${rig.now.sRef.toFixed(1)} m`;
      }
    }
    for (const sd of ['L', 'R']) {
      const hip = bone(sp, 'thigh' + sd), knee = bone(sp, 'shin' + sd), ank = bone(sp, 'foot' + sd);
      const kb = angle(sub(knee, hip), sub(ank, knee)) / DEG;
      m.knee = [Math.min(m.knee[0], kb), Math.max(m.knee[1], kb)];
      const sh = bone(sp, 'upperArm' + sd), el = bone(sp, 'forearm' + sd), wr = bone(sp, 'hand' + sd);
      const eb = angle(sub(el, sh), sub(wr, el)) / DEG;
      m.elbow = [Math.min(m.elbow[0], eb), Math.max(m.elbow[1], eb)];
    }
    if (st.seat < 0.02) {
      const sad = rig.drawn.saddle;
      const inv = [-sad.q[0], -sad.q[1], -sad.q[2], sad.q[3]];
      for (const sd of [-1, 1]) {
        for (const lp of [[D.sit[0], D.sit[1], sd * D.sit[2]], [-0.11, -0.03, sd * 0.07], [-0.09, -0.085, sd * 0.065], [0.03, -0.095, 0]]) {
          const p = qrot(inv, sub(pointOf(sp, 'pelvis', lp), sad.p));
          if (p[0] < TAIL[0] || p[0] > NOSE[0] || Math.abs(p[2]) > halfWidth(NOSE[0] - p[0])) continue;
          const top = TAIL[1] + ((NOSE[1] - TAIL[1]) * (p[0] - TAIL[0])) / (NOSE[0] - TAIL[0]);
          // below the saddle's top by more than its depth is in front of it or beside it, for the thighs to clear
          if (p[1] < top - 0.12) continue;
          m.saddle = Math.min(m.saddle, p[1] - top);
        }
      }
    }
    m.low = Math.min(m.low, lowest(rig));
    const fr = rig.shown.frame, steer = rig.shown.steer, sw = rig.shown.swingarm;
    // standing, the thighs clear the saddle's nose and the top tube; with a foot down the other thigh may lean on the tube
    if (st.seat < 0.02) {
      const sad = rig.drawn.saddle;
      const nose = toSim(sad, [NOSE[0], NOSE[1] - 0.01, 0]), noseBack = toSim(sad, [NOSE[0] - 0.07, NOSE[1] - 0.01, 0]);
      const tt0 = toSim(fr, PT.frame.topTubeAtSeatTube), tt1 = toSim(fr, PT.frame.topTubeAtHeadTube);
      for (const sd of ['L', 'R']) {
        const key = st.foot < 0.01 ? 'thigh' : st.footSide === (sd === 'L' ? -1 : 1) ? '' : 'lean';
        if (!key) continue;
        const hip = bone(sp, 'thigh' + sd), knee = bone(sp, 'shin' + sd);
        const [dn, sn] = segSeg(hip, knee, nose, noseBack);
        low(key, dn - (0.085 - 0.03 * sn) - 0.022);
        const [dt, stt] = segSeg(hip, knee, tt0, tt1);
        low(key, dt - (0.085 - 0.03 * stt) - 0.016);
      }
    }
    // shoes beside the crank arms and the chainstays, the knees off the bar, the hands inside the bar ends
    for (const [i, sd] of [[0, 'L'], [1, 'R']]) {
      if (st.foot > 0.01 && st.footSide === (i === 0 ? -1 : 1)) continue;
      const inner = i === 0 ? 1 : -1;
      const ped = toLocal(fr, (i === 0 ? rig.drawn.pedalL : rig.drawn.pedalR).p);
      for (const x of SHOE) {
        const pw = pointOf(sp, 'foot' + sd, [x, -0.078, inner * 0.0525]);
        const pf = toLocal(fr, pw);
        if (pointSeg([pf[0], pf[1], 0], [0, 0, 0], [ped[0], ped[1], 0]) < 0.025) low('crank', Math.abs(pf[2]) - 0.083);
        // the stay's round section on that side against the sole's bottom across its width and the shoe's inner wall
        const axle = PT.swingarm.rearAxle;
        const a = toLocal(sw, pointOf(sp, 'foot' + sd, [x, -0.078, -0.0525]));
        const b = toLocal(sw, pointOf(sp, 'foot' + sd, [x, -0.078, 0.0525]));
        const w = toLocal(sw, pointOf(sp, 'foot' + sd, [x, -0.03, inner * 0.045]));
        const mx = (a[0] + b[0]) / 2;
        if (mx < 0 && mx > axle[0]) {
          const u = mx / axle[0];
          const c = [mx, axle[1] * u, -inner * (0.036 + (0.0725 - 0.036) * u)];
          const inside = toLocal(sw, pw);
          low('stay', Math.min(pointSeg(c, a, b), pointSeg(c, inside, w)) - (0.012 - 0.004 * u));
        }
      }
    }
    for (const [i, sd] of [[0, 'L'], [1, 'R']]) {
      const sg = i === 0 ? -1 : 1;
      const knee = bone(sp, 'shin' + sd);
      const bar = [PT.steer.barEnd, PT.steer.gripCentre, PT.steer.barUpperBend, PT.steer.barLowerBend, PT.steer.barClamp].map((p) => toSim(steer, [p[0], p[1], sg * p[2]]));
      let best = Infinity;
      for (let k = 0; k + 1 < bar.length; k++) best = Math.min(best, pointSeg(knee, bar[k], bar[k + 1]));
      low('kneeBar', best - 0.055 - 0.011);
      const g = pointOf(sp, 'hand' + sd, D.grip.map((x, k) => (k === 2 && i === 0 ? -x : x)));
      const end = bar[0], ax = sub(end, bar[1]);
      low('barEnd', dot(sub(end, g), ax) / Math.hypot(...ax) - 0.045);
    }
    if (rig.dt > 0) {
      m.head.push(mat(rig.tilt, bone(sp, 'head'))[1], rig.dt);
      m.bb.push(mat(rig.tilt, rig.shown.frame.p)[1]);
      const p = motion.targets.pelvis.p, b = rig.shown.frame.p;
      const rel = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
      if (prevRel) m.pelvisStep = Math.max(m.pelvisStep, Math.hypot(...sub(rel, prevRel)) / rig.dt);
      prevRel = rel;
    }
    if (st.foot > 0.999) {
      m.footDown++;
      if (Math.abs(rig.sim.telemetry.speed) < 0.05) m.planted.push(soleGap(rig, st.footSide < 0 ? 0 : 1));
    }
  };
  // rms and largest vertical acceleration of the head and of the bottom bracket, world, over the frames sampled
  m.accel = () => {
    const out = { head: [0, 0], bb: [0, 0], n: 0 };
    for (let i = 4; i < m.bb.length; i++) {
      const h0 = m.head[(i - 2) * 2], h1 = m.head[(i - 1) * 2], h2 = m.head[i * 2];
      const b0 = m.bb[i - 2], b1 = m.bb[i - 1], b2 = m.bb[i];
      const dt = m.head[i * 2 + 1];
      const ah = Math.abs(h2 - 2 * h1 + h0) / (dt * dt), ab = Math.abs(b2 - 2 * b1 + b0) / (dt * dt);
      out.head[0] += ah * ah;
      out.bb[0] += ab * ab;
      out.head[1] = Math.max(out.head[1], ah);
      out.bb[1] = Math.max(out.bb[1], ab);
      out.n++;
    }
    out.head[0] = Math.sqrt(out.head[0] / out.n);
    out.bb[0] = Math.sqrt(out.bb[0] / out.n);
    return out;
  };
  return m;
}

function ride(rig, m, until, limit = 120 / DT) {
  for (let i = 0; i < limit && !until(rig); i++) {
    rig.frame();
    if (m) m.sample();
  }
}

const stopped = (seconds) => {
  let t = 0;
  return (rig) => {
    t = rig.session.phase === 'finished' && Math.abs(rig.sim.telemetry.speed) < 0.05 ? t + DT : 0;
    return t >= seconds;
  };
};

function checkRiding(m, label) {
  assert.ok(m.finite, `${label}: a target or joint is not finite`);
  assert.ok(m.residual <= RESIDUAL, `${label}: a hand or foot ${(m.residual / MM).toFixed(1)} mm off its contact (${m.residualAt})`);
  assert.ok(m.knee[0] >= KNEE[0] && m.knee[1] <= KNEE[1], `${label}: knees bend ${m.knee[0].toFixed(1)} to ${m.knee[1].toFixed(1)} degrees`);
  assert.ok(m.elbow[0] >= ELBOW[0] && m.elbow[1] <= ELBOW[1], `${label}: elbows bend ${m.elbow[0].toFixed(1)} to ${m.elbow[1].toFixed(1)} degrees`);
  assert.ok(m.saddle >= SADDLE_CLEAR, `${label}: the standing pelvis ${(m.saddle / MM).toFixed(1)} mm above the saddle`);
  assert.ok(m.low > 0, `${label}: a body point ${(m.low / MM).toFixed(1)} mm above the ground`);
  // the body rides on its legs: its place in the frame moves no faster than a quick rider moves it
  assert.ok(m.pelvisStep < 3, `${label}: the pelvis moves ${m.pelvisStep.toFixed(2)} m/s in the frame`);
  for (const k of Object.keys(CLEAR)) {
    assert.ok(m[k] === Infinity || m[k] >= CLEAR[k], `${label}: ${k} clearance ${(m[k] / MM).toFixed(1)} mm at ${m.at[k]} m`);
  }
}

// The attack position, standing on both pedals past the start: back low, chest down, hips back and up off the saddle, heels down,
// eyes well ahead; and how high the chest rides seated, to compare
const SIT_TOP = [...railPoint(0.205, 0.039), 0]; // the saddle's top under the sit bones
const LEVEL = 0.2; // the cranks count as level within this sine of their angle
function stance(rig) {
  const s = { n: 0, seated: [], torso: { desc: [], flat: [] }, chest: { desc: [], flat: [] }, back: { desc: [], flat: [] }, sit: [], knee: [[], []], elbow: [], elbowDown: [], heel: [[], []], look: [] };
  s.sample = () => {
    const { sp, motion, session } = rig;
    const st = motion.state;
    const fr = rig.shown.frame;
    if (session.phase !== 'riding' || st.off || st.foot > 0.01) return;
    const chest = bone(sp, 'neck')[1] - fr.p[1];
    if (st.seat > 0.99) s.seated.push(chest);
    if (st.seat > 0.01 || st.pedalling > 0.05 || rig.now.sRef < 35) return;
    s.n++;
    const slope = rig.now.slope;
    const pitch = 2 * Math.atan2(fr.q[2], fr.q[3]);
    const hip = bone(sp, 'pelvis');
    const sl = bone(sp, 'upperArmL'), sr = bone(sp, 'upperArmR');
    const torso = Math.atan2((sl[1] + sr[1]) / 2 - hip[1], (sl[0] + sr[0]) / 2 - hip[0]) / DEG;
    const kind = slope < -0.05 ? 'desc' : slope > -0.02 ? 'flat' : '';
    if (kind) {
      s.torso[kind].push(torso);
      s.chest[kind].push(chest);
      s.back[kind].push(fr.p[0] - hip[0]);
    }
    const top = toSim(rig.drawn.saddle, SIT_TOP)[1];
    for (const sd of [-1, 1]) s.sit.push(pointOf(sp, 'pelvis', [D.sit[0], D.sit[1], sd * D.sit[2]])[1] - top);
    // the leg whose pedal is ahead, then the one behind
    const leftAhead = Math.sin(rig.sim.q.crank + 1.5 * Math.PI) > 0;
    for (const [i, sd] of [[0, 'L'], [1, 'R']]) {
      const k = (i === 0) === leftAhead ? 0 : 1;
      const hp = bone(sp, 'thigh' + sd), kn = bone(sp, 'shin' + sd), an = bone(sp, 'foot' + sd);
      if (Math.abs(Math.sin(rig.sim.q.crank)) < LEVEL) s.knee[k].push(angle(sub(kn, hp), sub(an, kn)) / DEG);
      // the sole against the bike, heel below the toes counted up
      const toe = qrot(boneQ(sp, 'foot' + sd), [1, 0, 0]);
      if (kind === 'desc') s.heel[k].push((Math.atan2(toe[1], Math.hypot(toe[0], toe[2])) - pitch) / DEG);
      const sh = bone(sp, 'upperArm' + sd), el = bone(sp, 'forearm' + sd), wr = bone(sp, 'hand' + sd);
      s.elbow.push(angle(sub(el, sh), sub(wr, el)) / DEG);
      s.elbowDown.push(sh[1] - el[1]);
    }
    const eye = pointOf(sp, 'head', [D.eye[0], D.eye[1], 0]);
    const look = motion.targets.look;
    s.look.push(Math.hypot(look[0] - eye[0], look[2] - eye[2]));
  };
  return s;
}

const share = (a, p) => {
  const b = Float64Array.from(a).sort();
  return b[Math.round(p * (b.length - 1))];
};
const within = (x, lo, hi) => x >= lo && x <= hi;

function checkStance(s, label) {
  const mid = (a) => share(a, 0.5);
  assert.ok(s.n > 1000 && s.seated.length > 100, `${label}: ${s.n} frames standing, ${s.seated.length} seated`);
  for (const k of ['desc', 'flat']) {
    // the back 30 to 45 degrees above level, the chest low over the bottom bracket and lower than seated, where the rider leans over
    // the bars too, the hips well behind the bottom bracket
    assert.ok(within(mid(s.torso[k]), 30, 45), `${label}: the back ${mid(s.torso[k]).toFixed(1)} degrees above level (${k})`);
    const low = mid(s.seated) - mid(s.chest[k]);
    assert.ok(mid(s.chest[k]) < 1.1 && low > 0.03, `${label}: the chest ${(mid(s.chest[k]) / MM).toFixed(0)} mm over the bottom bracket, ${(low / MM).toFixed(0)} mm lower than seated (${k})`);
    assert.ok(mid(s.back[k]) > (k === 'desc' ? 0.15 : 0.1), `${label}: the hips ${(mid(s.back[k]) / MM).toFixed(0)} mm behind the bottom bracket (${k})`);
  }
  // up off the dropped saddle, not sitting on it
  assert.ok(share(s.sit, 0.05) > 0.1, `${label}: the sit bones ${(share(s.sit, 0.05) / MM).toFixed(0)} mm over the saddle`);
  // at level cranks the front knee bent 30 to 60 degrees; the rear one a little more, the hips low enough for the rollers
  assert.ok(within(mid(s.knee[0]), 30, 60) && within(mid(s.knee[1]), 30, 70), `${label}: knees ${mid(s.knee[0]).toFixed(0)} and ${mid(s.knee[1]).toFixed(0)} degrees`);
  // elbows bent and down, not locked and not up at the shoulders
  assert.ok(within(mid(s.elbow), 60, 110) && share(s.elbowDown, 0.05) > 0.1, `${label}: elbows ${mid(s.elbow).toFixed(0)} degrees, ${(share(s.elbowDown, 0.05) / MM).toFixed(0)} mm under the shoulders`);
  // heels dropped 5 to 15 degrees against the bike going down, the rear one too
  for (const k of [0, 1]) assert.ok(within(mid(s.heel[k]), 5, 15), `${label}: the ${k ? 'rear' : 'front'} heel ${mid(s.heel[k]).toFixed(1)} degrees down`);
  // the eyes 10 to 15 m up the trail
  assert.ok(within(mid(s.look), 10, 15), `${label}: the eyes ${mid(s.look).toFixed(1)} m ahead`);
}

const stanceNote = (s) =>
  `back ${['desc', 'flat'].map((k) => share(s.torso[k], 0.5).toFixed(1)).join('/')} deg, chest ${['desc', 'flat'].map((k) => ((share(s.seated, 0.5) - share(s.chest[k], 0.5)) / MM).toFixed(0)).join('/')} mm under seated, hips ${['desc', 'flat'].map((k) => (share(s.back[k], 0.5) / MM).toFixed(0)).join('/')} mm back, sit bones ${(share(s.sit, 0.05) / MM).toFixed(0)} mm up, knees ${share(s.knee[0], 0.5).toFixed(0)}/${share(s.knee[1], 0.5).toFixed(0)}, elbows ${share(s.elbow, 0.5).toFixed(0)}, heels ${share(s.heel[0], 0.5).toFixed(1)}/${share(s.heel[1], 0.5).toFixed(1)} deg, eyes ${share(s.look, 0.5).toFixed(1)} m ahead`;

test('trail rider motion: standing, the rider is low over the bike with the hips back and up, heels down and the eyes ahead', (t) => {
  const rig = makeRig({ cruise: 7 });
  const s = stance(rig);
  ride(rig, s, (r) => r.session.phase === 'finished', 200 / DT);
  assert.equal(rig.session.phase, 'finished');
  checkStance(s, 'cruise 7');
  t.diagnostic(stanceNote(s));
});

test('trail rider motion: through the ledge and the field to a stop with a foot down', (t) => {
  const rig = makeRig({ cruise: 7, at: 500 });
  const m = meter(rig);
  ride(rig, m, stopped(1.5), 70 / DT);
  assert.equal(rig.session.phase, 'finished');
  assert.ok(rig.now.sRef > FINISH - 0.5, `stopped at ${rig.now.sRef.toFixed(1)} m`);
  checkRiding(m, 'ledge to finish');
  const a = m.accel();
  // the body takes what the bike does: over the ledge, the field and the stop the head is shaken less than the bottom bracket
  assert.ok(a.head[0] < a.bb[0], `head ${a.head[0].toFixed(2)} against bottom bracket ${a.bb[0].toFixed(2)} m/s^2 rms`);
  assert.ok(a.head[1] < 1.2 * a.bb[1], `largest head ${a.head[1].toFixed(1)} against bottom bracket ${a.bb[1].toFixed(1)} m/s^2`);
  const st = rig.motion.state;
  assert.ok(st.foot > 0.999 && m.footDown > 30, `a foot down at the stop: weight ${st.foot.toFixed(3)}, ${m.footDown} frames`);
  assert.ok(m.planted.length > 30 && m.planted.every((g) => Math.abs(g - PLANT_UP) < SOLE), `planted cleat ${(Math.min(...m.planted) / MM).toFixed(1)} to ${(Math.max(...m.planted) / MM).toFixed(1)} mm over the ground`);
  assert.ok(st.tilt * st.footSide > 0, 'the drawn bike tips onto the planted foot');
  assert.equal(rig.motion.targets.root, null);
  t.diagnostic(`residual ${(m.residual / MM).toFixed(2)} mm, knees ${m.knee.map((x) => x.toFixed(0)).join('-')}, elbows ${m.elbow.map((x) => x.toFixed(0)).join('-')}, saddle ${(m.saddle / MM).toFixed(1)} mm, lowest ${(m.low / MM).toFixed(0)} mm, head ${a.head.map((x) => x.toFixed(1)).join('/')} bb ${a.bb.map((x) => x.toFixed(1)).join('/')} m/s^2 rms/max`);
});

test('trail rider motion: over the rollers the head is shaken less than the bike', (t) => {
  const rig = makeRig({ cruise: 7, at: 110 });
  ride(rig, null, (r) => r.now && r.now.sRef > 128);
  const m = meter(rig);
  ride(rig, m, (r) => r.now.sRef > 160, 20 / DT);
  checkRiding(m, 'rollers');
  const a = m.accel();
  assert.ok(a.head[0] < 0.7 * a.bb[0], `head ${a.head[0].toFixed(2)} against bottom bracket ${a.bb[0].toFixed(2)} m/s^2 rms`);
  assert.ok(a.head[1] < a.bb[1], `largest head ${a.head[1].toFixed(1)} against bottom bracket ${a.bb[1].toFixed(1)} m/s^2`);
  t.diagnostic(`head ${a.head.map((x) => x.toFixed(1)).join('/')} bb ${a.bb.map((x) => x.toFixed(1)).join('/')} m/s^2 rms/max`);
});

test('trail rider motion: through the rock garden and the roots', (t) => {
  const rig = makeRig({ cruise: 7, at: 300 });
  const m = meter(rig);
  ride(rig, m, (r) => r.now && r.now.sRef > 420, 40 / DT);
  checkRiding(m, 'rocks and roots');
  const a = m.accel();
  assert.ok(a.head[0] < a.bb[0], `head ${a.head[0].toFixed(2)} against bottom bracket ${a.bb[0].toFixed(2)} m/s^2 rms`);
  t.diagnostic(`residual ${(m.residual / MM).toFixed(2)} mm, head ${a.head[0].toFixed(1)} bb ${a.bb[0].toFixed(1)} m/s^2 rms`);
});

// Seated from the standstill at the start the rider leans over the bars: the back about 45 degrees above level, the elbows bent and
// out past the shoulders, the knees following the cranks and the thighs clear of the top tube
test('trail rider motion: seated from the start, the rider leans forward with the elbows bent and out', (t) => {
  const rig = makeRig({ cruise: 7 });
  const m = meter(rig);
  const s = { torso: [], elbow: [], out: [], knee: [], tube: Infinity };
  const sample = () => {
    m.sample();
    const { sp, session } = rig;
    const st = rig.motion.state;
    if (session.phase !== 'riding' || st.off || st.foot > 0.01 || st.seat < 0.99) return;
    const hip = bone(sp, 'pelvis');
    const sl = bone(sp, 'upperArmL'), sr = bone(sp, 'upperArmR');
    s.torso.push(Math.atan2((sl[1] + sr[1]) / 2 - hip[1], (sl[0] + sr[0]) / 2 - hip[0]) / DEG);
    const fr = rig.shown.frame;
    const tt0 = toSim(fr, PT.frame.topTubeAtSeatTube), tt1 = toSim(fr, PT.frame.topTubeAtHeadTube);
    for (const [sd, sg] of [['L', -1], ['R', 1]]) {
      const sh = bone(sp, 'upperArm' + sd), el = bone(sp, 'forearm' + sd), wr = bone(sp, 'hand' + sd);
      s.elbow.push(angle(sub(el, sh), sub(wr, el)) / DEG);
      s.out.push(sg * (el[2] - sh[2]));
      const hp = bone(sp, 'thigh' + sd), kn = bone(sp, 'shin' + sd), an = bone(sp, 'foot' + sd);
      s.knee.push(angle(sub(kn, hp), sub(an, kn)) / DEG);
      const [dt, stt] = segSeg(hp, kn, tt0, tt1);
      s.tube = Math.min(s.tube, dt - (0.085 - 0.03 * stt) - 0.016);
    }
  };
  ride(rig, { sample }, (r) => r.now && r.now.sRef > 30, 30 / DT);
  assert.ok(s.torso.length > 300, `${s.torso.length} frames seated`);
  checkRiding(m, 'seated start');
  const mid = (a) => share(a, 0.5);
  assert.ok(within(mid(s.torso), 42, 52), `the back ${mid(s.torso).toFixed(1)} degrees above level`);
  assert.ok(within(mid(s.elbow), 75, 110), `elbows ${mid(s.elbow).toFixed(0)} degrees`);
  assert.ok(share(s.out, 0.05) > 0, `elbows ${(share(s.out, 0.05) / MM).toFixed(0)} mm out past the shoulders`);
  assert.ok(share(s.knee, 0.02) < 50 && share(s.knee, 0.98) > 95, `knees ${share(s.knee, 0.02).toFixed(0)} to ${share(s.knee, 0.98).toFixed(0)} degrees over the stroke`);
  assert.ok(s.tube >= 0, `a thigh ${(s.tube / MM).toFixed(1)} mm off the top tube`);
  t.diagnostic(`back ${mid(s.torso).toFixed(1)} deg, elbows ${mid(s.elbow).toFixed(0)} deg and ${(mid(s.out) / MM).toFixed(0)} mm out, knees ${share(s.knee, 0.02).toFixed(0)}-${share(s.knee, 0.98).toFixed(0)} deg, thigh ${(s.tube / MM).toFixed(1)} mm off the top tube`);
});

// Through the rock garden the rider stands tall and loose rather than folded down: the chest well above the bar, the front knee 30 to
// 60 degrees bent at level cranks and the rear one a little more, both legs and arms working, the head steadier than the bike
test('trail rider motion: through the rock garden, an attack stance with the legs and arms working', (t) => {
  const rig = makeRig({ cruise: 7, at: 300 });
  const s = { torso: [], chest: [], knee: [[], []], elbow: [], acc: [0, 0], n: 0, last: -2, run: [] };
  let frame = 0;
  const sample = () => {
    frame++;
    const { sp, session } = rig;
    const st = rig.motion.state;
    const at = rig.now.sRef;
    if (at < 318 || at > 336 || session.phase !== 'riding' || st.off || st.foot > 0.01 || st.seat > 0.01) return;
    const hip = bone(sp, 'pelvis');
    const sl = bone(sp, 'upperArmL'), sr = bone(sp, 'upperArmR');
    s.torso.push(Math.atan2((sl[1] + sr[1]) / 2 - hip[1], (sl[0] + sr[0]) / 2 - hip[0]) / DEG);
    s.chest.push(bone(sp, 'neck')[1] - (bone(sp, 'handL')[1] + bone(sp, 'handR')[1]) / 2);
    const leftAhead = Math.sin(rig.sim.q.crank + 1.5 * Math.PI) > 0;
    for (const [i, sd] of [[0, 'L'], [1, 'R']]) {
      const hp = bone(sp, 'thigh' + sd), kn = bone(sp, 'shin' + sd), an = bone(sp, 'foot' + sd);
      if (Math.abs(Math.sin(rig.sim.q.crank)) < LEVEL) s.knee[(i === 0) === leftAhead ? 0 : 1].push(angle(sub(kn, hp), sub(an, kn)) / DEG);
      const sh = bone(sp, 'upperArm' + sd), el = bone(sp, 'forearm' + sd), wr = bone(sp, 'hand' + sd);
      s.elbow.push(angle(sub(el, sh), sub(wr, el)) / DEG);
    }
    // the head and the bottom bracket up and down in the physics' own space, over unbroken runs of frames
    if (frame !== s.last + 1) s.run.length = 0;
    s.last = frame;
    s.run.push([bone(sp, 'head')[1], rig.shown.frame.p[1]]);
    if (s.run.length >= 3) {
      const [a, b, c] = s.run.slice(-3);
      for (const k of [0, 1]) s.acc[k] += ((c[k] - 2 * b[k] + a[k]) / (DT * DT)) ** 2;
      s.n++;
    }
  };
  ride(rig, { sample }, (r) => r.now && r.now.sRef > 336, 20 / DT);
  assert.ok(s.torso.length > 120 && s.knee[0].length > 20 && s.knee[1].length > 20, `${s.torso.length} frames standing, ${s.knee[0].length} at level cranks`);
  const mid = (a) => share(a, 0.5);
  const spread = (a) => share(a, 0.95) - share(a, 0.05);
  assert.ok(within(mid(s.torso), 26, 45), `the back ${mid(s.torso).toFixed(1)} degrees above level`);
  assert.ok(mid(s.chest) > 0.33, `the chest ${(mid(s.chest) / MM).toFixed(0)} mm above the hands`);
  assert.ok(within(mid(s.knee[0]), 30, 60) && within(mid(s.knee[1]), 30, 78), `knees ${mid(s.knee[0]).toFixed(0)} and ${mid(s.knee[1]).toFixed(0)} degrees at level cranks`);
  assert.ok(spread(s.knee[0]) > 8 && spread(s.elbow) > 8, `the front knee working ${spread(s.knee[0]).toFixed(0)} degrees, the elbows ${spread(s.elbow).toFixed(0)}`);
  const head = Math.sqrt(s.acc[0] / s.n), bb = Math.sqrt(s.acc[1] / s.n);
  assert.ok(head < 0.5 * bb, `head ${head.toFixed(2)} against bottom bracket ${bb.toFixed(2)} m/s^2 rms`);
  t.diagnostic(`back ${mid(s.torso).toFixed(1)} deg, chest ${(mid(s.chest) / MM).toFixed(0)} mm over the hands, knees ${mid(s.knee[0]).toFixed(0)}/${mid(s.knee[1]).toFixed(0)} deg working ${spread(s.knee[0]).toFixed(0)}/${spread(s.knee[1]).toFixed(0)}, elbows ${mid(s.elbow).toFixed(0)} working ${spread(s.elbow).toFixed(0)} deg, head ${head.toFixed(1)} bb ${bb.toFixed(1)} m/s^2 rms`);
});

test('trail rider motion: a stall puts a foot down and the push takes it back to its pedal', () => {
  const rig = makeRig({ cruise: 7, at: 140 });
  ride(rig, null, (r) => r.now && r.now.sRef > 150);
  let braking = true;
  rig.force = (sim) => {
    if (!braking) return;
    sim.controls.brakeFront = 1;
    sim.controls.brakeRear = 1;
    sim.controls.crankTorque = 0;
  };
  const m = meter(rig);
  ride(rig, m, (r) => r.session.phase === 'pushing', 40 / DT);
  assert.equal(rig.session.phase, 'pushing');
  assert.ok(rig.events.includes('stall'));
  assert.ok(rig.motion.state.foot > 0.99, `foot weight ${rig.motion.state.foot}`);
  braking = false;
  let frames = 0;
  ride(rig, m, (r) => r.motion.state.foot < 0.01 || frames++ > 3 / DT);
  assert.ok(frames < 1.5 / DT, `the foot back on its pedal ${(frames * DT).toFixed(2)} s after the push`);
  checkRiding(m, 'stall');
});

test('trail rider motion: a blow from the side throws the rider off, and the respawn puts them back on', () => {
  const rig = makeRig({ cruise: 7, at: 240 });
  ride(rig, null, (r) => r.now && r.now.sRef > 250);
  assert.ok(rig.knock(2), 'the knock is taken');
  let off = false, low = Infinity, ok = true;
  ride(rig, null, (r) => {
    off = off || r.motion.state.off;
    ok = ok && finite(r);
    low = Math.min(low, lowest(r));
    return r.events.includes('spawn') && r.session.phase === 'riding';
  }, 20 / DT);
  assert.ok(ok, 'a target or joint is not finite');
  assert.ok(off, 'the rider leaves the bike');
  assert.equal(rig.motion.state.crash, '');
  assert.ok(low > 0, `a body point ${(low / MM).toFixed(1)} mm above the ground in the fall`);
  assert.equal(rig.motion.state.off, false);
  assert.equal(rig.motion.targets.root, null);
  const m = meter(rig);
  ride(rig, m, (r) => r.now.sRef > 262);
  checkRiding(m, 'after the respawn');
});

test('trail rider motion: thrown off to either side, hips, knees, elbows and soles stay out of the ground', () => {
  for (const [at, side] of [[320, -1], [320, 1], [600, -1], [600, 1]]) {
    const rig = makeRig({ cruise: 7, at: at - 15 });
    ride(rig, null, (r) => r.now && r.now.sRef > at);
    assert.ok(rig.knock(2 * side), `the knock at ${at} m is taken`);
    rig.events.length = 0;
    let low = Infinity, off = 0;
    ride(rig, null, (r) => {
      if (r.motion.state.off) {
        off++;
        low = Math.min(low, outside(r));
      }
      return r.events.includes('spawn');
    }, 20 / DT);
    assert.ok(off > 30, `the rider off the bike for ${off} frames`);
    assert.ok(low > -12 * MM, `at ${at} m to the ${side < 0 ? 'left' : 'right'} a limb ${(-low / MM).toFixed(1)} mm into the ground`);
  }
});

test('trail rider motion: the same ride gives the same targets', () => {
  const a = makeRig({ cruise: 9, at: 120 });
  const b = makeRig({ cruise: 9, at: 120 });
  const flat = (r) => JSON.stringify([r.motion.targets, r.motion.state, Array.from(r.sp.q)]);
  for (let i = 0; i < 900; i++) {
    a.frame();
    b.frame();
    if (i % 30 === 0) assert.equal(flat(a), flat(b), `frame ${i}`);
  }
  assert.equal(flat(a), flat(b));
});

// Heap growth per call in a child process: three motions, one riding, one with a foot down at the finish, one off the bike in a
// crash, so the closures see every branch; the state is held between calls and a short step keeps each branch in play.
function heapPerCall() {
  const code = `
    import { createBikeSim } from ${JSON.stringify(new URL('../src/physics/bike-sim.js', import.meta.url).href)};
    import { createCourse } from ${JSON.stringify(new URL('../src/trail/course.js', import.meta.url).href)};
    import { createProfileTerrain } from ${JSON.stringify(new URL('../src/trail/profile-terrain.js', import.meta.url).href)};
    import { createRider } from ${JSON.stringify(new URL('../src/trail/rider.js', import.meta.url).href)};
    import { createSession } from ${JSON.stringify(new URL('../src/trail/session.js', import.meta.url).href)};
    import { createPose } from ${JSON.stringify(new URL('../src/trail/pose.js', import.meta.url).href)};
    import { createSkeleton } from ${JSON.stringify(new URL('../src/trail/rider/skeleton.js', import.meta.url).href)};
    import { createMotion } from ${JSON.stringify(new URL('../src/trail/rider/motion.js', import.meta.url).href)};
    const DT = 1 / 60;
    const course = createCourse();
    const points = course.profilePoints();
    const skeleton = createSkeleton();
    const intent = { brake: false, pedal: false, held: false };
    function make(at, until) {
      const sim = createBikeSim({ mode: 'upright', terrain: createProfileTerrain({ points, features: course.features }) });
      sim.controls.riderMass = 80;
      const rider = createRider({ sim, course });
      const session = createSession({ sim, course, rider });
      const pose = createPose({ sim, course });
      const motion = createMotion({ skeleton, course });
      const shown = Object.create(sim.poses);
      for (const n of ['steer', 'forkLower', 'frontWheel']) shown[n] = { p: [0, 0, 0], q: [0, 0, 0, 1] };
      const input = { poses: shown, q: sim.q, telemetry: sim.telemetry, controls: sim.controls, pose: null, rider: rider.state, phase: '', crash: '', side: 0 };
      const out = { saddle: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalL: { p: [0, 0, 0], q: [0, 0, 0, 1] }, pedalR: { p: [0, 0, 0], q: [0, 0, 0, 1] } };
      const m16 = new Float64Array(16);
      session.on('crash', (e) => { input.crash = e.reason; });
      session.spawn({ at });
      pose.snap();
      const w = { sim, session, pose, motion, input, shown, out, m16 };
      w.frame = (dt) => {
        session.beforeStep(dt, intent);
        sim.step(dt);
        input.pose = pose.update(dt, false);
        pose.turned(sim.poses, shown);
        input.phase = session.phase;
        motion.update(dt, input);
        // the page's other calls each frame, so the helpers see every caller they have there
        motion.drawn(shown, sim.q, out);
        motion.tilt(input.pose.matrix, m16);
      };
      for (let i = 0; i < 6000 && !until(w); i++) w.frame(DT);
      return w;
    }
    const riding = make(300, (w) => w.input.pose && w.input.pose.sRef > 330);
    let still = 0;
    const down = make(700, (w) => (still = w.session.phase === 'finished' && Math.abs(w.sim.telemetry.speed) < 0.05 ? still + 1 : 0) > 120);
    const off = make(240, (w) => w.input.pose && w.input.pose.sRef > 250);
    if (off.session.knock(2)) { off.pose.fall(2); off.input.side = 1; }
    for (let i = 0; i < 40; i++) off.frame(DT);
    const made = [riding, down, off];
    function count(fn) {
      for (let i = 0; i < 20000; i++) fn(i);
      const calls = 4000;
      let least = Infinity;
      for (let run = 0; run < 7; run++) {
        const before = process.memoryUsage().heapUsed;
        for (let i = 0; i < calls; i++) fn(i);
        const grown = process.memoryUsage().heapUsed - before;
        if (grown >= 0 && grown < least) least = grown;
      }
      return least / calls;
    }
    const bytes = {};
    for (const [name, w] of [['riding', riding], ['down', down], ['off', off]]) {
      // a constant at each call site: a number picked at run time would be boxed here, on the caller's side
      bytes[name] = count((i) => {
        if (i & 1) w.motion.update(1e-6, w.input);
        else w.motion.update(0, w.input);
      });
    }
    bytes.drawn = count((i) => made[i % 3].motion.drawn(made[i % 3].shown, made[i % 3].sim.q, made[i % 3].out));
    bytes.tilt = count((i) => made[i % 3].motion.tilt(made[i % 3].input.pose.matrix, made[i % 3].m16));
    console.log(JSON.stringify({ bytes, foot: down.motion.state.foot, off: off.motion.state.off, phase: [riding.session.phase, down.session.phase, off.session.phase] }));
  `;
  // compiled on this thread, so a measure never runs on code still waiting for the optimiser
  return JSON.parse(execFileSync(process.execPath, ['--no-concurrent-recompilation', '--input-type=module', '-e', code], { encoding: 'utf8' }));
}

test('trail rider motion: update, drawn and tilt allocate nothing after warm-up', (t) => {
  const r = heapPerCall();
  assert.equal(r.phase[0], 'riding');
  assert.ok(r.foot > 0.99, `the stopped rider has a foot down: ${r.foot}`);
  assert.ok(r.off, 'the knocked rider is off the bike');
  // one boxed number per call would be 16 bytes; reading the heap size itself costs a few hundred bytes per run
  for (const [name, b] of Object.entries(r.bytes)) assert.ok(b < 2, `${name}: ${b.toFixed(2)} bytes per call`);
  t.diagnostic(`bytes per call: ${Object.entries(r.bytes).map(([k, b]) => `${k} ${b.toFixed(2)}`).join(', ')}`);
});

test('trail rider motion, slow: whole rides at cruise 5, 7 and 9', { skip: SLOW }, (t) => {
  for (const cruise of [5, 7, 9]) {
    const rig = makeRig({ cruise });
    const m = meter(rig);
    const s = stance(rig);
    ride(rig, { sample: () => (m.sample(), s.sample()) }, stopped(1.5), 200 / DT);
    assert.equal(rig.session.phase, 'finished', `cruise ${cruise}`);
    assert.ok(!rig.events.includes('crash') && !rig.events.includes('stall'), `cruise ${cruise}: ${rig.events.join(' ')}`);
    checkRiding(m, `cruise ${cruise}`);
    const a = m.accel();
    // over a whole ride the head is shaken no more than the bike under it; at the fastest the rollers ask more of the arms
    assert.ok(a.head[0] < (cruise < 9 ? 1 : 1.1) * a.bb[0], `cruise ${cruise}: head ${a.head[0].toFixed(2)} against bottom bracket ${a.bb[0].toFixed(2)} m/s^2 rms`);
    assert.ok(a.head[1] < 1.5 * a.bb[1], `cruise ${cruise}: largest head ${a.head[1].toFixed(1)} against bottom bracket ${a.bb[1].toFixed(1)} m/s^2`);
    assert.ok(rig.motion.state.foot > 0.999 && m.planted.every((g) => Math.abs(g - PLANT_UP) < SOLE), `cruise ${cruise}: a foot down at the finish`);
    checkStance(s, `cruise ${cruise}`);
    t.diagnostic(`cruise ${cruise}: ${stanceNote(s)}`);
    t.diagnostic(`cruise ${cruise}: residual ${(m.residual / MM).toFixed(2)} mm, knees ${m.knee.map((x) => x.toFixed(0)).join('-')}, elbows ${m.elbow.map((x) => x.toFixed(0)).join('-')}, saddle ${(m.saddle / MM).toFixed(1)} mm, lowest ${(m.low / MM).toFixed(0)} mm, pelvis ${m.pelvisStep.toFixed(2)} m/s, head ${a.head.map((x) => x.toFixed(1)).join('/')} bb ${a.bb.map((x) => x.toFixed(1)).join('/')} m/s^2 rms/max, clear ${Object.keys(CLEAR).map((k) => `${k} ${(m[k] / MM).toFixed(1)}`).join(', ')} mm`);
  }
});

// One-shot actions for buttons and keys, built on the simulation's public
// API. Timed ones (a pedal stroke, a suspension bounce) run on simulated time,
// so they pause and slow down with the simulation.

import { MASS, FORK, PT } from '../spec.js';
import { qrot } from '../kinematics.js';
import { RIDER_COM } from '../physics/bike-sim.js';

const HOP_HEIGHT = 0.22; // m
const BOUNCE_HOLD = 0.28; // s
// Squeeze force between axle and chassis in newtons. A loaded bike already
// sits deep in its travel, so it needs less: tuned to peak near 55 % of travel.
const BOUNCE = { fork: { base: 450, perRiderKg: -1.5, min: 250 }, shock: { base: 1100, perRiderKg: -8, min: 450 } };
const BACKPEDAL = { speed: -10, gain: 0.3, limit: 3, seconds: 0.9 }; // rad/s, N m s/rad, N m, s
const AXLE = PT.swingarm.rearAxle;
// Direction the rear axle moves when the suspension compresses, in swingarm axes.
const AXLE_TANGENT = (() => {
  const l = Math.hypot(AXLE[0], AXLE[1]);
  return [AXLE[1] / l, -AXLE[0] / l, 0];
})();

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export function createActions({ sim, toGround, pedalTorque, emit }) {
  const running = new Map(); // key -> { until, tick, end }
  const com = [0, 0, 0];
  const p = [0, 0, 0];
  const local = [0, 0, 0];

  const riderMass = () => clamp(+sim.controls.riderMass || 0, 0, 250);

  // Total mass; the centre of mass goes to `com` in world coordinates.
  function massProps() {
    let m = 0;
    com[0] = com[1] = com[2] = 0;
    const add = (body, point, mass) => {
      sim.pointWorld(body, point, p);
      m += mass;
      for (let k = 0; k < 3; k++) com[k] += mass * p[k];
    };
    for (const name in MASS) add(name, MASS[name].com, MASS[name].m);
    if (riderMass() > 0) add('frame', RIDER_COM, riderMass());
    for (let k = 0; k < 3; k++) com[k] /= m;
    return m;
  }

  // Impulse through the centre of mass, so the bike is not set spinning.
  function shove(ix, iy, iz) {
    sim.worldToLocal('frame', com, local);
    sim.applyImpulse('frame', local, [ix, iy, iz]);
  }

  function run(key, seconds, tick, end) {
    stop(key);
    running.set(key, { until: sim.time + seconds, tick, end });
    if (tick) tick();
  }

  function stop(key) {
    const a = running.get(key);
    if (!a) return;
    running.delete(key);
    a.end();
  }

  // Once per frame after the simulation has stepped.
  function update() {
    for (const [key, a] of running) {
      if (sim.time >= a.until) stop(key);
      else if (a.tick) a.tick();
    }
  }

  function cancel() {
    for (const key of [...running.keys()]) stop(key);
  }

  // Lift the bike and let it fall. In the stand it is taken down first.
  function drop(height = 0.5) {
    toGround();
    const h = clamp(+height || 0, 0, 3);
    const b = sim.base;
    if (sim.debug && typeof sim.debug.setBase === 'function') {
      sim.debug.setBase([b.p[0], b.p[1] + h, b.p[2]], b.q, [b.v[0], 0, b.v[2]], [0, 0, 0]);
    } else {
      // no way to place the frame: throw it up to the same height instead
      const m = massProps();
      shove(0, m * Math.sqrt(2 * Math.abs(sim.controls.gravity || 9.81) * h), 0);
    }
    emit('action', { name: 'drop', height: h });
  }

  // Shove along the heading; negative pushes backward.
  function push(newtonSeconds = 60) {
    toGround();
    const j = clamp(+newtonSeconds || 0, -2000, 2000);
    const f = qrot(sim.base.q, [1, 0, 0]);
    const l = Math.hypot(f[0], f[2]);
    massProps();
    if (l > 1e-3) shove((f[0] / l) * j, 0, (f[2] / l) * j);
    else shove(j, 0, 0);
    emit('action', { name: 'push', newtonSeconds: j });
  }

  function hop() {
    toGround();
    const m = massProps();
    const g = Math.abs(sim.controls.gravity);
    shove(0, m * Math.sqrt(2 * (g > 1 ? g : 1) * HOP_HEIGHT), 0);
    emit('action', { name: 'hop' });
  }

  // A pedal stroke: forward drives the wheel, backward lets the freewheel click.
  function spinCranks(direction = 1) {
    const back = direction < 0;
    const stand = sim.mode === 'stand';
    let torque = stand ? 5 : pedalTorque();
    // The bare cranks are so light that a fixed torque would whip them round;
    // going backward the torque tracks a hand-speed instead.
    const track = () => {
      torque = clamp(BACKPEDAL.gain * (BACKPEDAL.speed - sim.qd.crank), -BACKPEDAL.limit, BACKPEDAL.limit);
      sim.controls.crankTorque = torque;
    };
    sim.controls.crankTorque = torque;
    run('cranks', back ? BACKPEDAL.seconds : stand ? 1.0 : 1.5, back ? track : null, () => {
      // leave the control alone if something else has taken it over meanwhile
      if (sim.controls.crankTorque === torque) sim.controls.crankTorque = 0;
    });
    emit('action', { name: 'spinCranks', direction: back ? -1 : 1 });
  }

  // Flick a wheel: adds `speed` rad/s to its spin.
  function spinWheel(which = 'rear', speed = 15) {
    const name = which === 'front' ? 'frontWheel' : 'rearWheel';
    sim.setJoint(name, sim.q[name], sim.qd[name] + clamp(+speed || 0, -200, 200));
    emit('action', { name: 'spinWheel', which: which === 'front' ? 'front' : 'rear' });
  }

  // Squeeze one end of the suspension and let go, like a bounce test in the
  // shop. The force acts between the axle and the chassis, so it works on the
  // ground and in the stand alike.
  function bounce(which = 'fork', newtons) {
    const end = which === 'shock' ? 'shock' : 'fork';
    const cfg = BOUNCE[end];
    // in the stand the suspension hangs at top-out whatever the rider weighs
    const load = sim.mode === 'stand' ? 0 : riderMass();
    const f = clamp(+newtons || Math.max(cfg.min, cfg.base + cfg.perRiderKg * load), 0, 6000);
    const up = sim.addForce({ body: end === 'fork' ? 'forkLower' : 'swingarm', point: end === 'fork' ? [0, 0, 0] : AXLE });
    const down = sim.addForce({ body: end === 'fork' ? 'steer' : 'frame', point: end === 'fork' ? [FORK.offset, 0, 0] : [0, 0, 0] });
    const aim = () => {
      // follow the suspension axis as the bike moves
      const d = end === 'fork' ? qrot(sim.poses.steer.q, [0, 1, 0]) : qrot(sim.poses.swingarm.q, AXLE_TANGENT);
      for (let k = 0; k < 3; k++) {
        up.force[k] = f * d[k];
        down.force[k] = -f * d[k];
      }
      if (end === 'shock') sim.worldToLocal('frame', sim.pointWorld('swingarm', AXLE, p), down.point);
    };
    run(`bounce:${end}`, BOUNCE_HOLD, aim, () => {
      sim.removeForce(up);
      sim.removeForce(down);
    });
    emit('action', { name: 'bounce', which: end, newtons: f });
  }

  return { drop, push, hop, spinCranks, spinWheel, bounce, update, cancel, get busy() { return running.size > 0; } };
}

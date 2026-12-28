// Every control the UI offers, defined once and bound to the simulation, so the parts card and the Controls
// panel build the same widget. Each factory returns a fresh { el, sync }.

import { qrot } from '../../kinematics.js';
import { slider, toggle, segmented, button, hold, stat } from './widgets.js';
import { h, fixed, setText, setAttr } from './dom.js';

const DEG = Math.PI / 180;
const RPM = 60 / (2 * Math.PI);
const TORQUE_MAX = 60; // N m at the crank
const POST_PUSH = 500; // N, a hand leaning on the saddle; the gas spring pushes back with 250 to 300
const POST_TIMEOUT = 2.5; // s of simulated time before a post move gives up
const ORIGIN = [0, 0, 0];

const GRAVITY = [
  { value: 9.81, label: 'Earth' },
  { value: 1.62, label: 'Moon' },
  { value: 3.71, label: 'Mars' },
  { value: 0, label: 'Zero' },
];

// as fiona.js has them
const PACES = [
  { value: 'rest', label: 'Rest' },
  { value: 'walk', label: 'Walk' },
  { value: 'trot', label: 'Trot' },
  { value: 'gallop', label: 'Gallop' },
];
const LOOKS = [{ value: 'bike', label: 'Bike' }, { value: 'fiona', label: 'Fiona' }];

const percent = (x) => `${Math.round(x * 100)}%`;
const damping = (x) => (x <= 0.005 ? 'open' : x >= 0.995 ? 'closed' : percent(x));
const mm = (x) => fixed(x * 1000);

export function createKit(app) {
  // A choice that is hers in the studio: its buttons work while she stands there.
  const studioDog = (widget) => ({
    el: widget.el,
    sync() {
      widget.sync();
      const off = !(app.fiona && app.fiona.status === 'shown');
      for (const button of widget.buttons) button.disabled = off;
    },
  });
  const sim = app.sim;
  const c = sim.controls;
  const { FORK, SHOCK, DROPPER, BODIES } = app.spec;
  // the steering slider reaches both joint stops, so it can show any angle the bars come to rest at
  const steerStop = BODIES.find((b) => b.name === 'steer').joint;
  // torque the pedal slider asks for; the cadence fade of app.pedalTorque() is applied on top every tick
  const ride = { torque: 0 };
  const w = [0, 0, 0];
  let post = null; // dropper move in progress

  const bound = (key, opts) => slider({ get: () => c[key], set: (v) => { c[key] = v; }, ...opts });

  // ---- dropper: thumb on the lever, and for the way down a hand on the saddle
  function aimPost() {
    if (!post.push) return;
    const axis = qrot(sim.poses.saddle.q, [0, 1, 0]);
    for (let k = 0; k < 3; k++) {
      post.push.force[k] = -POST_PUSH * axis[k];
      post.react.force[k] = POST_PUSH * axis[k];
    }
    // the reaction goes into the frame at the same place, so the pair moves the post and nothing else
    sim.worldToLocal('frame', sim.pointWorld('saddle', ORIGIN, w), post.react.point);
  }

  function endPost() {
    if (!post) return;
    if (post.push) {
      sim.removeForce(post.push);
      sim.removeForce(post.react);
    }
    post = null;
    c.dropperLever = 0;
  }

  const postIsUp = () => sim.q.saddle > DROPPER.travel / 2;

  function movePost() {
    const down = post ? !post.down : postIsUp();
    endPost();
    post = { down, until: sim.time + POST_TIMEOUT, push: null, react: null };
    if (down) {
      post.push = sim.addForce({ body: 'saddle', point: ORIGIN });
      post.react = sim.addForce({ body: 'frame', point: ORIGIN });
    }
    c.dropperLever = 1;
    aimPost();
  }

  function tick() {
    if (ride.torque > 0) c.crankTorque = app.pedalTorque(ride.torque);
    if (!post) return;
    const x = sim.q.saddle;
    if (sim.time > post.until || (post.down ? x < 0.002 : x > DROPPER.travel - 0.002)) endPost();
    else aimPost();
  }

  // A reset puts the bike back at rest: let go of every ride input, keep the setup.
  function release() {
    ride.torque = 0;
    c.crankTorque = 0;
    c.brakeFront = 0;
    c.brakeRear = 0;
    c.steerTarget = null;
    // the simulation dropped the forces of a post move along with all others
    post = null;
    c.dropperLever = 0;
  }

  // ---- steering: the slider holds the bars at an angle until released; let go, it shows where they are
  function steer() {
    const s = slider({
      label: 'Steering', min: -Math.round(steerStop.max / DEG), max: -Math.round(steerStop.min / DEG), step: 1, centred: true,
      // slider to the left turns the bars to the left, which is the positive joint direction
      get: () => -Math.round((typeof c.steerTarget === 'number' ? c.steerTarget : sim.q.steer) / DEG),
      set: (v) => { c.steerTarget = -v * DEG; },
      keep: () => c.steerTarget,
      restore: (target) => { c.steerTarget = target; },
      format: (v) => (v === 0 ? 'straight' : `${Math.abs(v)}° ${v < 0 ? 'left' : 'right'}`),
    });
    // straight first and then let go: bars let go while turned flop over to the stop, where the front wheel blocks the bike
    const free = button({ label: 'Release', onClick: () => app.releaseSteering() });
    const el = h('div', { class: 'inline' }, s.el, free.el);
    return {
      el,
      sync() {
        s.sync();
        free.el.disabled = typeof c.steerTarget !== 'number';
      },
    };
  }

  function dropperToggle() {
    const b = button({ label: 'Drop', onClick: movePost });
    return { el: b.el, sync: () => setText(b.el, (post ? post.down : !postIsUp()) ? 'Raise' : 'Drop') };
  }

  const kit = {
    tick, release,

    // ride
    pedalHold: () => hold({ label: 'Hold to pedal', down: () => app.drive('pedal', true), up: () => app.drive('pedal', false) }),
    brakeHold: () => hold({ label: 'Hold to brake', down: () => app.drive('brake', true), up: () => app.drive('brake', false) }),
    torque: () => slider({
      label: 'Pedal torque', min: 0, max: TORQUE_MAX, step: 1,
      get: () => ride.torque,
      set: (v) => {
        ride.torque = v;
        c.crankTorque = v > 0 ? app.pedalTorque(v) : 0;
      },
      format: (v) => (v > 0 ? `${v} N m` : 'off'),
    }),
    spinCranks: () => button({ label: 'Spin cranks', onClick: () => app.actions.spinCranks(1) }),
    backPedal: () => button({ label: 'Back-pedal', onClick: () => app.actions.spinCranks(-1) }),
    cadence: () => stat({ label: 'Cadence', read: (t) => `${fixed(t.telemetry.cadence)} rpm` }),
    chainTension: () => stat({ label: 'Chain tension', read: (t) => `${fixed(t.telemetry.chainTension)} N` }),
    brakeFront: () => bound('brakeFront', { label: 'Front brake lever', min: 0, max: 1, step: 0.01, format: percent }),
    brakeRear: () => bound('brakeRear', { label: 'Rear brake lever', min: 0, max: 1, step: 0.01, format: percent }),
    brakeTorque: () => stat({
      label: 'Brake torque, front / rear',
      read: (t) => `${fixed(Math.abs(t.telemetry.brakeTorque.front))} / ${fixed(Math.abs(t.telemetry.brakeTorque.rear))} N m`,
    }),
    steer,

    // suspension
    forkPressure: () => bound('forkPressure', { label: 'Air pressure', min: 0.5, max: 1.5, step: 0.01, format: percent }),
    forkRebound: () => bound('forkRebound', { label: 'Rebound', min: 0, max: 1, step: 0.01, format: damping }),
    forkCompression: () => bound('forkCompression', { label: 'Compression', min: 0, max: 1, step: 0.01, format: damping }),
    forkLockout: () => toggle({ label: 'Lockout', get: () => c.forkLockout, set: (v) => { c.forkLockout = v; } }),
    shockPressure: () => bound('shockPressure', { label: 'Air pressure', min: 0.5, max: 1.5, step: 0.01, format: percent }),
    shockRebound: () => bound('shockRebound', { label: 'Rebound', min: 0, max: 1, step: 0.01, format: damping }),
    shockCompression: () => bound('shockCompression', { label: 'Compression', min: 0, max: 1, step: 0.01, format: damping }),
    shockLockout: () => toggle({ label: 'Lockout', get: () => c.shockLockout, set: (v) => { c.shockLockout = v; } }),
    bounceFork: () => button({ label: 'Bounce fork', onClick: () => app.actions.bounce('fork') }),
    bounceShock: () => button({ label: 'Bounce shock', onClick: () => app.actions.bounce('shock') }),
    forkTravel: () => stat({
      label: 'Fork travel',
      read: (t) => `${mm(t.telemetry.forkTravel)} of ${mm(FORK.travel)} mm`,
    }),
    shockStroke: () => stat({
      label: 'Shock stroke',
      read: (t) => `${mm(t.telemetry.shockStroke)} of ${mm(SHOCK.stroke)} mm`,
    }),

    // rider, tires, dropper
    riderMass: () => bound('riderMass', { label: 'Rider mass', min: 0, max: 120, step: 1, format: (v) => (v > 0 ? `${v} kg` : 'no rider') }),
    showRider: () => toggle({ label: 'Show centre of mass', get: () => app.settings.showRider, set: (v) => app.set('showRider', v) }),
    tirePressure: () => bound('tirePressure', { label: 'Tire pressure', min: 12, max: 40, step: 1, format: (v) => `${v} psi` }),
    spinFront: () => button({ label: 'Spin front', onClick: () => app.actions.spinWheel('front') }),
    spinRear: () => button({ label: 'Spin rear', onClick: () => app.actions.spinWheel('rear') }),
    wheelSpeed: () => stat({
      label: 'Wheel speed, front / rear',
      read: (t) => `${fixed(t.telemetry.wheelSpeed.front * RPM)} / ${fixed(t.telemetry.wheelSpeed.rear * RPM)} rpm`,
    }),
    dropperHold: () => hold({ label: 'Hold lever', down: () => { endPost(); c.dropperLever = 1; }, up: () => { c.dropperLever = 0; } }),
    dropperToggle,
    dropperHeight: () => stat({ label: 'Post height', read: (t) => `${mm(t.q.saddle)} of ${mm(DROPPER.travel)} mm` }),

    // actions
    drop: () => button({ label: 'Drop', onClick: () => app.actions.drop(0.5) }),
    push: () => button({ label: 'Push', onClick: () => app.actions.push(60) }),
    hop: () => button({ label: 'Hop', onClick: () => app.actions.hop() }),

    // view and world
    showForces: () => toggle({ label: 'Show ground forces', get: () => app.settings.showForces, set: (v) => app.set('showForces', v) }),
    sound: () => toggle({ label: 'Sound', get: () => app.settings.sound, set: (v) => app.set('sound', v) }),
    // Fiona, the dog. One switch for the studio and the trail; in the studio it says so while she is being built.
    fionaShow: () => {
      const dog = () => app.fiona;
      const widget = toggle({
        label: 'Fiona',
        get: () => (app.trail ? !!app.trail.fionaShown : !!dog() && dog().shown),
        set: (v) => (app.trail ? app.trail.showFiona(v) : dog() && dog().show(v)),
      });
      const text = widget.el.firstChild;
      const sync = () => {
        widget.sync();
        const status = dog() && !app.trail ? dog().status : 'hidden';
        setText(text, status === 'coming' ? `Fiona, on her way ${percent(dog().progress)}` : status === 'failed' ? 'Fiona could not be shown' : 'Fiona');
        setAttr(widget.el, 'aria-busy', status === 'coming' ? 'true' : null);
      };
      return { el: widget.el, sync };
    },
    // the two below work on her in the studio, once she stands there
    fionaLook: () => studioDog(segmented({
      label: 'Look at', options: LOOKS,
      get: () => (app.fiona ? app.fiona.look : 'bike'),
      set: (v) => app.fiona && app.fiona.lookAt(v),
    })),
    fionaPace: () => studioDog(segmented({
      label: 'Fiona\'s pace', options: PACES,
      get: () => (app.fiona ? app.fiona.pace : 'rest'),
      set: (v) => app.fiona && app.fiona.setPace(v),
    })),
    gravity: () => segmented({
      label: 'Gravity', options: GRAVITY,
      get: () => c.gravity,
      set: (v) => { c.gravity = v; },
      same: (a, b) => Math.abs(a - b) < 0.01,
    }),
    gravityValue: () => stat({ label: 'Acceleration', read: (t) => `${fixed(t.controls.gravity, 2)} m/s²` }),
  };
  return kit;
}

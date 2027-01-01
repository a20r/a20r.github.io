// Owner: W9. The scene interface: the switch between studio and trail with its veil, and on the trail the ride strip, readout, settings, toasts, end card, keys and chrome that steps aside.

import { h, icon, setText, setAttr, setVar, fixed, clamp } from './dom.js';
import { segmented, toggle, hold } from './widgets.js';

const TRAIL_NAME = 'Sap Run'; // for the veil, which is up before any file of the trail is
const MPH = 2.23694; // per m/s
const CRUISES = [5, 7, 9]; // m/s
const SLOW = 0.2; // time scale while Slow is held
const VEIL_MS = 250; // the veil closes for this long before a switch is asked for
const LIFT_MS = 500;
const LIFT_FRAMES = 3; // drawn by the new scene before the veil lifts
const IDLE_MS = 4000; // without input, then the chrome steps aside
const STIR_MS = 400; // a moving pointer keeps the chrome up, noted this often
const TOAST_MS = 3600;
const CARD_MS = 3500; // the last shot holds before the end card
const REPLAY_S = 6; // s the end card is left alone before the run starts again
const ERROR_MS = 6000;
const LOADED = 0.9; // share of the progress line that building takes; entering has the rest
const LEAF_COLOURS = ['#c8642a', '#d09a34', '#a83a22', '#7a3324', '#b0702c']; // sugar maple orange, gold, scarlet, maroon, rust
const LEAVES = 9; // drifting over the veil while the trail loads

// bar is the rider's own eyes; a longer name than 'Rider' wraps the ride strip on a 390 px phone
const CAMERAS = { director: 'Director', chase: 'Chase', bar: 'Rider', wheel: 'Wheel', orbit: 'Orbit', side: 'Side', drone: 'Drone' };
// labels of the studio controls the trail writes over: it steers, and while the automatic rider is on it also pedals and brakes
const STEERED = ['Steering'];
const RIDDEN = ['Pedal torque', 'Front brake lever', 'Rear brake lever', 'Spin cranks', 'Back-pedal'];
const KEYS = [
  ['C', 'Next camera'],
  ['[ and ]', 'Cruise speed'],
  ['Q', 'Auto rider'],
  ['X', 'Slow motion while held'],
  ['R', 'Show or hide the rider'],
  ['F', 'Show or hide Fiona'],
  ['Shift R', 'Back to the last station'],
];
const LET_GO = {
  back: 'Force released: it was pulling the bike back up the trail.',
  reach: 'Force released: the bike was 10 m back up the trail.',
  finish: 'Force released for the finish.',
};
const SHAPES = {
  play: 'M8.5 5.5v13l10-6.5z',
  top: 'M6.5 5.5v13M18 6v12l-8.5-6z',
  sliders: 'M4.5 8h8M16.5 8h3M4.5 16h3M11.5 16h8M14.5 5.5v5M9.5 13.5v5',
  trail: 'M12 3.5 7 11h3l-4 6h12l-4-6h3zM12 17v3.5',
};

// An icon of dom.js with another outline, so stroke and size stay the page's.
function glyph(name, size) {
  const svg = icon('pause', size);
  svg.firstChild.setAttribute('d', SHAPES[name]);
  return svg;
}

// 109.3 s reads 1:49.3
function clock(seconds) {
  const t = Math.round(Math.max(0, +seconds || 0) * 10) / 10;
  const m = Math.floor(t / 60);
  return `${m}:${fixed(t - 60 * m, 1).padStart(4, '0')}`;
}

// A sugar maple leaf in a 100 by 100 box: five lobes with a few teeth, round sinuses and a stem; seed changes the lobes a little.
function maple(seed) {
  let x = seed * 9301 + 49297;
  const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const cx = 50, cy = 56;
  const lobes = [[-118, 25], [-55, 38], [0, 44], [55, 38], [118, 25]].map(([a, l]) => [a + (rand() - 0.5) * 8, l * (0.92 + 0.16 * rand())]);
  const at = (deg, r) => {
    const t = (deg * Math.PI) / 180;
    return `${(cx + r * Math.sin(t)).toFixed(1)} ${(cy - r * Math.cos(t)).toFixed(1)}`;
  };
  let d = `M${at(180, 9)}`;
  for (let i = 0; i < lobes.length; i++) {
    const [a, l] = lobes[i];
    const before = i === 0 ? -165 : (lobes[i - 1][0] + a) / 2;
    const after = i === lobes.length - 1 ? 165 : (a + lobes[i + 1][0]) / 2;
    // a round sinus, then up the lobe past one tooth on each side to its point
    d += ` Q${at(before, 9)} ${at(before + 6, 16)}`;
    d += ` L${at(a - 17, l * 0.58)} L${at(a - 24, l * 0.72)} L${at(a - 7, l * 0.74)} L${at(a, l)}`;
    d += ` L${at(a + 7, l * 0.74)} L${at(a + 24, l * 0.72)} L${at(a + 17, l * 0.58)} L${at(after - 6, 16)}`;
  }
  return `${d} Q${at(180, 9)} ${at(180, 9)}Z M${at(180, 6)} L${at(176, 34)}`;
}

// The veil's leaves: a few maple leaves drifting down at the sides, from fixed seeds so every load shows the same ones.
function leaves() {
  const svg = 'http://www.w3.org/2000/svg';
  const out = [];
  for (let i = 0; i < LEAVES; i++) {
    const f = (k) => (((i + 1) * 7919 * (k + 3)) % 997) / 997;
    const el = document.createElementNS(svg, 'svg');
    el.setAttribute('viewBox', '0 0 100 100');
    el.setAttribute('class', 'veil-leaf');
    const path = document.createElementNS(svg, 'path');
    path.setAttribute('d', maple(i + 1));
    el.append(path);
    const side = i % 2 ? 0.7 + 0.26 * f(1) : 0.03 + 0.24 * f(1);
    const vars = {
      '--x': `${(side * 100).toFixed(1)}%`, '--y': `${(8 + 80 * f(2)).toFixed(1)}%`, '--s': `${Math.round(26 + 30 * f(3))}px`,
      '--r': `${Math.round(360 * f(4))}deg`, '--spin': `${Math.round(120 + 200 * f(5)) * (i % 3 ? 1 : -1)}deg`, '--drift': `${Math.round(-40 + 80 * f(6))}px`,
      '--t': `${(11 + 7 * f(7)).toFixed(1)}s`, '--d': `${(-18 * f(8)).toFixed(1)}s`, '--c': LEAF_COLOURS[i % LEAF_COLOURS.length], '--o': (0.32 + 0.26 * f(9)).toFixed(2),
    };
    for (const k in vars) el.style.setProperty(k, vars[k]);
    out.push(el);
  }
  return out;
}

// The tick the studio panes show: on the ride the speed is a magnitude, as on the readout, so a tumble or a roll back never reads as a negative speed.
export function paneTick(tick, riding) {
  return riding && tick && tick.speed < 0 ? { ...tick, speed: -tick.speed } : tick;
}

// True when a key press belongs to a field that takes text and not to the ride; a slider keeps only its arrows, as in keyboard.js.
function typing(target) {
  if (!target || !target.tagName) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(target.type);
}

// root: the #ui element. bar goes into the top bar, help(touch) into its menu; mount(note) puts the rest on the page.
export function createSceneUI(app, root) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const offs = []; // removers of the listeners on the trail's session
  const undo = []; // removers of every other listener
  const marked = new Map(); // studio control -> whether it was inert before the trail
  const folded = []; // studio panes the trail folded on a desktop
  let active = false; // the trail is the scene and its chrome is up
  let bare = false; // the page was asked for without chrome, for captures
  let target = null; // the scene a switch is heading for
  let waiting = 0; // timer: the veil closes, then the switch is asked for
  let dropped = false; // a load the owner cancelled goes on behind the open studio
  let drawn = 0; // counts the veil's closings, so a lift that waited for an earlier one stays away
  let liftTimer = 0;
  let hideTimer = 0;
  let idleTimer = 0;
  let toastTimer = 0;
  let cardTimer = 0;
  let countTimer = 0;
  let replayAt = 0; // time stamp at which the end card starts the run again; 0 when it will not
  let top = 0; // m/s, the fastest of the run
  let from = 0; // m, the station the run started at
  let respawning = false; // the next spawn is the session's own
  let done = null; // what the finish reported
  let slowed = null; // the time scale from before Slow
  let dragging = false; // a force tool has the bike
  let rode = null; // whether the automatic rider was on when the studio controls were last gone through
  let stirred = 0; // time stamp of the last pointer move taken note of
  let tooled = false; // the studio's tools and panels are out on the trail

  const here = () => (app.scene ? app.scene.name : 'studio');
  const listen = (node, type, fn, options) => {
    node.addEventListener(type, fn, options);
    undo.push(() => node.removeEventListener(type, fn, options));
  };
  // a listener that throws must not stop the physics step the session calls it from
  const safe = (fn) => (e) => {
    try {
      fn(e);
    } catch (err) {
      console.error(err);
    }
  };

  // ---- the switch: both scenes in the top bar, and a chip for phones, where the studio's bar is full
  const bar = segmented({
    label: 'Scene',
    options: [{ value: 'studio', label: 'Studio' }, { value: 'trail', label: 'Trail' }],
    get: () => target || here(),
    set: (name) => go(name),
  });
  bar.el.classList.add('scene-seg');
  bar.buttons[0].title = 'Back to the studio (T)';
  bar.buttons[1].title = 'Ride the trail (T)';
  const chip = h('button', { type: 'button', class: 'chip glass scene-chip' }, glyph('trail', 16), 'Ride the trail');
  chip.addEventListener('click', () => go('trail'));
  // the row puts the chip at the left above the dock, under the other notes
  const chipRow = h('div', { class: 'scene-chip-row' }, chip);

  // The switch shows both scenes where the bar has room for them, else only the one to go to.
  function fit() {
    const top = bar.el.parentElement;
    if (!top) return;
    bar.el.classList.remove('is-tight');
    if (top.scrollWidth > top.clientWidth) bar.el.classList.add('is-tight');
  }

  // ---- veil
  const veilName = h('h2', { class: 'veil-name' }, TRAIL_NAME);
  const veilLine = h('p', { class: 'veil-line', role: 'status' });
  const veilBar = h('div', { class: 'veil-bar', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('span'));
  const veilBtn = h('button', { type: 'button', class: 'btn' }, 'Cancel');
  const veil = h('div', { class: 'veil', hidden: true }, h('div', { class: 'veil-leaves', 'aria-hidden': 'true' }, leaves()), h('div', { class: 'veil-box' }, veilName, veilLine, veilBar, veilBtn));

  // value: 0 to 1, or null while nothing reports how far the work is
  function progress(value) {
    const open = value === null;
    veilBar.classList.toggle('is-open', open);
    setVar(veilBar, '--f', open ? '0' : clamp(value, 0, 1).toFixed(3));
    setAttr(veilBar, 'aria-valuenow', open ? null : String(Math.round(clamp(value, 0, 1) * 100)));
  }

  // kind: 'load' on the way to the trail, 'leave' to the studio, 'again' for a run from the top, 'error'
  function drawVeil(kind, line = '', { instant = false, cancel = true } = {}) {
    clearTimeout(liftTimer);
    clearTimeout(hideTimer);
    drawn++;
    veil.dataset.kind = kind;
    setText(veilName, kind === 'leave' ? 'Studio' : TRAIL_NAME);
    setText(veilLine, line);
    veilBar.hidden = kind !== 'load';
    veilBtn.hidden = !cancel || (kind !== 'load' && kind !== 'error');
    veilBtn.disabled = false;
    setText(veilBtn, kind === 'error' ? 'Close' : 'Cancel');
    if (kind === 'load') progress(null);
    const shown = !veil.hidden;
    veil.hidden = false;
    veil.classList.remove('is-lifting');
    veil.classList.toggle('is-instant', instant);
    // the open state has to be laid out before the fade can start from it
    if (!shown) void veil.offsetWidth;
    veil.classList.add('is-on');
  }

  function liftVeil() {
    clearTimeout(liftTimer);
    clearTimeout(hideTimer);
    if (veil.hidden) return;
    veil.classList.remove('is-on', 'is-instant');
    veil.classList.add('is-lifting');
    hideTimer = setTimeout(() => {
      veil.hidden = true;
      veil.classList.remove('is-lifting');
      wake();
    }, reduced.matches ? 0 : LIFT_MS);
  }

  // Lifts once the scene has drawn its first frames under the veil.
  function liftSoon() {
    const mark = drawn;
    let frames = LIFT_FRAMES;
    const step = () => {
      if (mark !== drawn) return;
      if (--frames > 0) requestAnimationFrame(step);
      else liftVeil();
    };
    requestAnimationFrame(step);
  }

  // The veil closes first: a switch holds the frames back, and a standing picture would show through.
  function go(name) {
    const scenes = app.scenes;
    if (!scenes || waiting) return;
    // during a switch only a load the owner cancelled can be asked for again
    if (scenes.busy ? !(dropped && name === 'trail') : name === here()) return;
    target = name;
    dropped = false;
    bar.sync();
    hush();
    drawVeil(name === 'trail' ? 'load' : 'leave', name === 'trail' ? 'Loading' : '');
    waiting = setTimeout(() => {
      waiting = 0;
      // the veil says that it failed; the console gets the reason
      scenes.go(name).catch((err) => console.error(err));
    }, reduced.matches ? 30 : VEIL_MS);
  }

  veilBtn.addEventListener('click', () => {
    const scenes = app.scenes;
    if (veil.dataset.kind === 'error' || !scenes) {
      liftVeil();
      return;
    }
    if (waiting) {
      clearTimeout(waiting);
      waiting = 0;
    } else if (scenes.busy) {
      scenes.go('studio').catch((err) => console.error(err));
      if (scenes.switching) {
        // the trail is being entered: it is left again as soon as it stands
        veilBtn.disabled = true;
        setText(veilLine, 'Going back');
        return;
      }
      // the studio never stopped under the veil; the load ends behind it
      dropped = true;
    } else if (veil.dataset.kind === 'load' && here() === 'trail') {
      // the press waited behind a quick entry: the trail stands now, so the owner is taken back
      go('studio');
      return;
    }
    target = null;
    bar.sync();
    liftVeil();
  });

  function onStart({ name }) {
    target = name;
    bar.sync();
    hush();
    if (!dropped) drawVeil(name === 'trail' ? 'load' : 'leave', name === 'trail' ? 'Loading' : '');
  }

  function onProgress({ value }) {
    if (dropped || veil.hidden || veil.dataset.kind !== 'load') return;
    progress(value * LOADED);
    setText(veilLine, value < 1 ? 'Building the forest' : 'Starting the ride');
  }

  function onScene() {
    target = null;
    dropped = false;
    apply();
    // a switch that waited starts within this turn, and the veil stays closed for it
    clearTimeout(liftTimer);
    liftTimer = setTimeout(() => {
      if (!app.scenes.busy) liftSoon();
    }, 0);
  }

  function onCancel() {
    target = null;
    dropped = false;
    bar.sync();
    liftVeil();
  }

  function onError({ name }) {
    const quiet = dropped;
    target = null;
    dropped = false;
    apply();
    // the owner had gone back to the studio already: nothing to tell
    if (quiet) return;
    drawVeil('error', name === 'trail' ? 'The trail could not be loaded' : 'The scene could not be loaded');
    liftTimer = setTimeout(liftVeil, ERROR_MS);
  }

  // ---- readout
  const speedEl = h('span', { class: 'num ride-speed' }, '0');
  const distEl = h('span', { class: 'num ride-dist' });
  const placeEl = h('div', { class: 'ride-place' });
  const forkFill = h('span', { class: 'meter-fill' });
  const shockFill = h('span', { class: 'meter-fill' });
  const slowEl = h('p', { class: 'ride-slow', hidden: true }, 'Running slowly on this device');
  const progressEl = h('span', { class: 'ride-progress' });
  // two lines: the speed over its unit at the left, the place, then the suspension and the distance
  const readout = h('div', { class: 'ride-readout glass', role: 'group', 'aria-label': 'Ride data' },
    h('div', { class: 'ride-now' }, speedEl, h('span', { class: 'dim' }, 'mph')),
    placeEl,
    h('div', { class: 'ride-travel' }, 'Fork', h('span', { class: 'meter-track' }, forkFill), 'Shock', h('span', { class: 'meter-track' }, shockFill), distEl),
    slowEl, progressEl);

  function read(tick) {
    const trail = app.trail;
    if (!active || !trail) return;
    const t = tick.telemetry;
    const { course, session } = trail;
    const v = Math.abs(t.speed) || 0;
    // a tumble or a respawn is not riding
    if ((session.phase === 'riding' || session.phase === 'pushing') && v > top) top = v;
    setText(speedEl, fixed(v * MPH));
    const s = clamp(+app.space.sRef || 0, 0, course.length);
    setText(distEl, `${fixed(s)} m`);
    setVar(progressEl, '--f', (s / course.length).toFixed(3));
    let place = course.places[course.places.length - 1];
    for (let k = course.places.length - 1; k >= 0; k--) if (s < course.places[k].s1) place = course.places[k];
    setText(placeEl, place.label);
    setVar(forkFill, '--f', clamp(t.forkTravel / app.spec.FORK.travel, 0, 1).toFixed(2));
    setVar(shockFill, '--f', clamp(t.shockStroke / app.spec.SHOCK.stroke, 0, 1).toFixed(2));
    slowEl.hidden = !trail.stats.tooSlow;
  }

  // ---- ride strip
  const brake = hold({ label: 'Brake', down: () => app.drive('brake', true), up: () => app.drive('brake', false) });
  const pedal = hold({ label: 'Pedal', down: () => app.drive('pedal', true), up: () => app.drive('pedal', false) });
  brake.el.classList.add('glass', 'ride-thumb', 'is-brake');
  brake.el.title = 'Brake while held (S)';
  pedal.el.classList.add('glass', 'ride-thumb', 'is-pedal');
  pedal.el.title = 'Pedal harder while held (W)';
  const slowBtn = hold({ label: 'Slow', down: () => slow(true), up: () => slow(false) });
  slowBtn.el.classList.add('ride-chip');
  slowBtn.el.title = 'Slow motion while held (X)';

  const again = h('button', { type: 'button', class: 'btn ride-restart' }, glyph('top', 16), 'Restart from the top');
  again.addEventListener('click', () => {
    shut(false);
    if (app.trail) app.trail.replay();
  });
  const pauseIcon = icon('pause');
  const playIcon = glyph('play');
  const pause = h('button', { type: 'button', class: 'btn is-icon ride-chip', 'aria-label': 'Pause', 'aria-pressed': 'false' }, pauseIcon);
  pause.addEventListener('click', () => app.set('paused', !app.settings.paused));

  // A chip that names what it changes above the value it is at.
  function pick(kind, label, onClick) {
    const head = h('span', { class: 'ride-pick-label', 'aria-hidden': 'true' }, label);
    const value = h('span', { class: 'ride-pick-value', 'aria-hidden': 'true' });
    const el = h('button', { type: 'button', class: `btn ride-chip ride-pick is-${kind}` }, head, value);
    el.addEventListener('click', onClick);
    return { el, head, value };
  }
  const cam = pick('cam', 'Camera', () => nextCamera());
  cam.el.title = 'Next camera (C)';
  const cruise = pick('cruise', 'Cruise', () => stepCruise(1, true));
  cruise.el.title = 'Cruise speed ([ and ])';
  const gear = h('button', { type: 'button', class: 'btn is-icon ride-chip', 'aria-label': 'Ride settings', title: 'Ride settings', 'aria-expanded': 'false', 'aria-controls': 'ride-sheet' }, glyph('sliders'));
  gear.addEventListener('click', () => (sheet.hidden ? open() : shut(true)));
  const toolsBtn = h('button', { type: 'button', class: 'btn ride-chip is-tools', 'aria-pressed': 'false', title: 'Force tools and panels' }, 'Tools');
  toolsBtn.addEventListener('click', () => setTools(!tooled));
  const strip = h('div', { class: 'ride-strip glass', role: 'toolbar', 'aria-label': 'Ride' }, pause, cam.el, cruise.el, slowBtn.el, toolsBtn, gear);
  // in the order a keyboard reaches them: left thumb, the chips, right thumb
  const ride = h('div', { class: 'ride' }, brake.el, strip, pedal.el);

  // The next camera of the scene's list. From the owner's own orbit that is the director again.
  function nextCamera() {
    const trail = app.trail;
    if (!trail) return;
    const names = trail.cameraNames;
    trail.setCamera(names[(names.indexOf(trail.camera) + 1) % names.length]);
    sync();
  }

  // by: one step up or down the cruise speeds; a chip goes round, the keys stop at the ends
  function stepCruise(by, round = false) {
    const trail = app.trail;
    if (!trail) return;
    const i = CRUISES.indexOf(trail.cruise) + by;
    trail.setCruise(CRUISES[round ? (i + CRUISES.length) % CRUISES.length : clamp(i, 0, CRUISES.length - 1)]);
    sync();
  }

  function showRider(on, tell = false) {
    const trail = app.trail;
    if (!trail || !trail.showRider) return;
    trail.showRider(on);
    sync();
    if (tell) say(trail.riderShown ? 'Rider shown.' : 'Rider hidden.');
  }

  function showFiona(on, tell = false) {
    const trail = app.trail;
    if (!trail || !trail.showFiona) return;
    trail.showFiona(on);
    sync();
    if (tell) say(trail.fionaShown ? 'Fiona shown.' : 'Fiona hidden.');
  }

  function setAuto(on, tell = false) {
    const trail = app.trail;
    if (!trail) return;
    trail.setAuto(on);
    sync();
    if (tell) say(trail.auto ? 'Auto rider on.' : 'Auto rider off. Pedal and Brake act directly.');
  }

  // Slow motion while a key or the button is held; the time scale from before comes back.
  function slow(on) {
    if (on === (slowed !== null)) return;
    if (on) {
      slowed = app.settings.timeScale;
      app.set('timeScale', SLOW);
    } else {
      const was = slowed;
      slowed = null;
      app.set('timeScale', was);
    }
    slowBtn.el.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  // The studio's force tools, its panes and its sheet stand aside for the ride until asked for; folding them closes what is open in them.
  function setTools(on) {
    tooled = !!on;
    toolsBtn.setAttribute('aria-pressed', tooled ? 'true' : 'false');
    if (!active) return;
    root.toggleAttribute('data-tools', tooled);
    if (!tooled) {
      if (root.dataset.layout === 'desktop') {
        for (const toggle of root.querySelectorAll('.panel > .pane:not(.is-collapsed) .pane-toggle')) toggle.click();
      } else {
        const grip = root.querySelector('.sheet .grip');
        // a tap on the grip steps the sheet down one stop; the state it shows changes only once the slide ends
        const stops = { half: 1, full: 2 }[root.dataset.sheet] || 0;
        for (let i = 0; i < stops && grip; i++) grip.click();
      }
    }
    wake();
  }

  // A pane or the sheet opened another way, from the note of a selected part, brings the tools out with it.
  const opened = new MutationObserver(() => {
    if (!active || tooled) return;
    const desk = root.dataset.layout === 'desktop';
    if (desk ? root.querySelector('.panel > .pane:not(.is-collapsed)') : root.dataset.sheet && root.dataset.sheet !== 'closed') setTools(true);
  });

  // ---- ride settings
  const autoSw = toggle({ label: 'Auto rider', get: () => !!(app.trail && app.trail.auto), set: (v) => setAuto(v) });
  const assistSw = toggle({ label: 'Rider body movement', get: () => !!(app.trail && app.trail.assist), set: (v) => app.trail && app.trail.setAssist(v) });
  // a director the owner's orbit has paused is still the choice
  const directed = () => !!app.trail && (app.trail.camera === 'director' || app.trail.cameras.paused);
  const directorSw = toggle({ label: 'Director', get: directed, set: (v) => app.trail && app.trail.setCamera(v ? 'director' : 'chase') });
  const riderSw = toggle({ label: 'Show rider', get: () => !!(app.trail && app.trail.riderShown), set: (v) => showRider(v) });
  const fionaSw = toggle({ label: 'Fiona', get: () => !!(app.trail && app.trail.fionaShown), set: (v) => showFiona(v) });
  const sheetClose = h('button', { type: 'button', class: 'btn is-icon is-quiet', 'aria-label': 'Close', title: 'Close' }, icon('close'));
  sheetClose.addEventListener('click', () => shut(true));
  const sheet = h('div', { class: 'ride-sheet glass', id: 'ride-sheet', role: 'dialog', 'aria-label': 'Ride settings', hidden: true },
    h('div', { class: 'ride-sheet-head' }, h('p', { class: 'label' }, 'Ride settings'), sheetClose),
    autoSw.el, assistSw.el, directorSw.el, riderSw.el, fionaSw.el, again,
    h('p', { class: 'fine' }, 'With the auto rider off, Pedal and Brake act directly.'));

  function open() {
    sync();
    sheet.hidden = false;
    gear.setAttribute('aria-expanded', 'true');
    autoSw.el.focus({ preventScroll: true });
  }

  // refocus: the focus goes back to the chip that opened the sheet, when it was inside
  function shut(refocus) {
    if (sheet.hidden) return;
    const inside = sheet.contains(document.activeElement);
    sheet.hidden = true;
    gear.setAttribute('aria-expanded', 'false');
    if (refocus && inside) gear.focus({ preventScroll: true });
    wake();
  }

  // ---- toasts
  const toast = h('div', { class: 'ride-toast glass', role: 'status' });

  function say(text) {
    if (!active || bare) return;
    clearTimeout(toastTimer);
    // written afresh, so the same line twice is read out twice
    toast.textContent = '';
    toast.textContent = text;
    toast.classList.add('is-on');
    toastTimer = setTimeout(() => toast.classList.remove('is-on'), TOAST_MS);
  }

  // ---- end card
  const cardSub = h('p', { class: 'ride-card-sub' });
  const cardTime = h('dd', { class: 'num' });
  const cardTop = h('dd', { class: 'num' });
  const cardNote = h('p', { class: 'ride-card-note', role: 'status' });
  const rideAgain = h('button', { type: 'button', class: 'btn is-primary' }, 'Ride again');
  rideAgain.addEventListener('click', () => rerun());
  const toStudio = h('button', { type: 'button', class: 'btn' }, 'Studio');
  toStudio.addEventListener('click', () => go('studio'));
  const cardClose = h('button', { type: 'button', class: 'btn is-icon is-quiet', 'aria-label': 'Close', title: 'Close' }, icon('close'));
  cardClose.addEventListener('click', () => hideCard());
  const card = h('div', { class: 'ride-card glass', role: 'dialog', 'aria-labelledby': 'ride-card-title', hidden: true },
    h('div', { class: 'ride-card-head' }, h('p', { class: 'label' }, 'Finished'), cardClose),
    h('h2', { class: 'ride-card-title', id: 'ride-card-title' }, TRAIL_NAME),
    cardSub,
    h('dl', { class: 'stats' }, h('div', null, h('dt', null, 'Time'), cardTime), h('div', null, h('dt', null, 'Top speed'), cardTop)),
    h('div', { class: 'btn-row' }, rideAgain, toStudio),
    cardNote);

  function showCard() {
    const trail = app.trail;
    if (!active || bare || !trail || !done || trail.session.phase !== 'finished') return;
    const { course } = trail;
    const drop = course.gradeLine(0) - course.gradeLine(course.length);
    const parts = [`${fixed(course.length)} m`, `${fixed(drop)} m down`];
    if (from > 0) parts.push(`from ${fixed(from)} m`);
    if (done.respawns > 0) parts.push(done.respawns === 1 ? '1 respawn' : `${done.respawns} respawns`);
    setText(cardSub, parts.join(', '));
    setText(cardTime, clock(done.total));
    setText(cardTop, `${fixed(top * MPH)} mph`);
    shut(false);
    card.hidden = false;
    // the stylesheet clears what the card would cover
    root.dataset.card = '';
    wake();
    rideAgain.focus({ preventScroll: true });
    // left alone under the director, the page rides again
    replayAt = directed() ? Date.now() + 1000 * REPLAY_S : 0;
    count();
  }

  // Counts by the clock, so a page that draws slowly does not ride again late.
  function count() {
    clearTimeout(countTimer);
    const left = replayAt ? Math.ceil((replayAt - Date.now()) / 1000) : 0;
    if (replayAt && left <= 0) {
      rerun();
      return;
    }
    setText(cardNote, left > 0 ? `Rides again in ${left} s` : '');
    if (left > 0) countTimer = setTimeout(count, replayAt - 1000 * (left - 1) - Date.now());
  }

  function hideCard() {
    clearTimeout(countTimer);
    replayAt = 0;
    if (card.hidden) return;
    card.hidden = true;
    delete root.dataset.card;
    wake();
  }

  // From the top behind the veil, so the cut to the start is not seen.
  function rerun() {
    if (!app.trail) return;
    hideCard();
    drawVeil('again');
    const mark = drawn;
    liftTimer = setTimeout(() => {
      if (mark !== drawn) return;
      if (app.trail) app.trail.replay();
      liftSoon();
    }, reduced.matches ? 30 : VEIL_MS);
  }

  // ---- the session's events
  function onSpawn(e) {
    clearTimeout(cardTimer);
    hideCard();
    done = null;
    if (respawning) {
      respawning = false;
      return;
    }
    // a run of its own: from the top, or from where the owner reset it
    from = e.station;
    top = 0;
  }

  function onRespawn(e) {
    respawning = true;
    const at = `${fixed(e.station)} m`;
    if (e.reason === 'crash') say(e.ahead ? `Second crash here. On from ${at}.` : `Back on the trail at ${at}.`);
    else say(e.ahead ? `Stuck. On from ${at}.` : `Stuck. Back at ${at}.`);
  }

  function onFinish(e) {
    done = e;
    clearTimeout(cardTimer);
    cardTimer = setTimeout(showCard, CARD_MS);
    wake();
  }

  // ---- studio controls the trail writes over step aside, and come back as they were
  function mark() {
    const trail = app.trail;
    if (!active || !trail) return;
    rode = trail.auto;
    const names = rode ? STEERED.concat(RIDDEN) : STEERED;
    const found = new Set();
    for (const el of root.querySelectorAll('.pane .ctl > label, .pane .btn-row > .btn')) {
      if (!names.includes(el.textContent)) continue;
      const ctl = el.tagName === 'LABEL' ? el.parentElement : el;
      // the steering slider shares its row with Release
      const row = ctl.parentElement.classList.contains('inline') ? ctl.parentElement : ctl;
      found.add(row);
      if (marked.has(row)) continue;
      marked.set(row, !!row.inert);
      row.inert = true;
      row.classList.add('is-ridden');
    }
    for (const [row, was] of marked) if (!found.has(row)) unmark(row, was);
  }

  function unmark(row, was) {
    row.inert = was;
    row.classList.remove('is-ridden');
    marked.delete(row);
  }

  // ---- what the controls show
  function sync() {
    const trail = app.trail;
    if (!active || !trail) return;
    const paused = !!app.settings.paused;
    setAttr(pause, 'aria-pressed', paused ? 'true' : 'false');
    setAttr(pause, 'title', paused ? 'Resume (P)' : 'Pause (P)');
    const shape = paused ? playIcon : pauseIcon;
    if (pause.firstChild !== shape) pause.replaceChildren(shape);
    const held = !!trail.cameras.paused;
    const name = CAMERAS[trail.camera] || trail.camera;
    setText(cam.head, held ? 'Director' : 'Camera');
    setText(cam.value, held ? 'Resume' : name);
    setAttr(cam.el, 'aria-label', held ? 'Director paused. Resume' : `Camera: ${name}. Next camera`);
    if (cam.el.classList.contains('is-waiting') !== held) cam.el.classList.toggle('is-waiting', held);
    const mph = `${fixed(trail.cruise * MPH)} mph`;
    setText(cruise.value, mph);
    setAttr(cruise.el, 'aria-label', `Cruise speed ${mph}. Change`);
    autoSw.sync();
    assistSw.sync();
    directorSw.sync();
    riderSw.sync();
    fionaSw.sync();
    if (trail.auto !== rode) mark();
  }

  // ---- the chrome steps aside while the ride is left alone
  const pressed = () => [brake.el, pedal.el, slowBtn.el].some((el) => el.getAttribute('aria-pressed') === 'true');

  // True while nothing on screen needs the chrome: the ride runs by itself and no panel, menu or card is open.
  function restful() {
    const trail = app.trail;
    if (!active || bare || !trail || !trail.auto || app.settings.paused || dragging || pressed()) return false;
    if (!sheet.hidden || !card.hidden || !veil.hidden) return false;
    if (root.dataset.layout !== 'desktop' && root.dataset.sheet && root.dataset.sheet !== 'closed') return false;
    const menu = root.querySelector('.menu');
    if (menu && !menu.hidden) return false;
    const focus = document.activeElement;
    // a control reached with the keyboard stays where the keyboard can see it
    return !(focus && root.contains(focus) && focus.matches(':focus-visible'));
  }

  function rest() {
    idleTimer = 0;
    if (restful()) root.classList.add('is-idle');
    else wake();
  }

  // Any touch or key: the chrome is back and the wait starts again.
  function wake() {
    root.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = active && !bare ? setTimeout(rest, IDLE_MS) : 0;
  }

  // Input from the owner: the chrome wakes, and an end card about to ride again stays.
  function stir() {
    if (replayAt) {
      replayAt = 0;
      count();
    }
    if (active) wake();
  }

  // Everything of the trail that is open or held lets go: before a switch, and when the trail is left.
  function hush() {
    shut(false);
    clearTimeout(cardTimer);
    hideCard();
    clearTimeout(toastTimer);
    toast.classList.remove('is-on');
    clearTimeout(idleTimer);
    root.classList.remove('is-idle');
    slow(false);
    brake.release();
    pedal.release();
    slowBtn.release();
  }

  // Desktop: the studio's open panes fold to their headings for the ride, so the forest has the window; a click on one opens it as in the studio.
  function fold() {
    if (root.dataset.layout !== 'desktop') return;
    for (const pane of root.querySelectorAll('.panel > .pane:not(.is-collapsed)')) {
      const toggle = pane.querySelector('.pane-toggle');
      if (!toggle) continue;
      toggle.click();
      folded.push(pane);
    }
  }

  // The panes the trail folded open again, unless they were opened on the way.
  function unfold() {
    for (const pane of folded.splice(0)) {
      const toggle = pane.querySelector('.pane-toggle');
      if (toggle && pane.classList.contains('is-collapsed')) toggle.click();
    }
  }

  function arrive(trail) {
    active = true;
    root.dataset.scene = 'trail';
    fold();
    root.toggleAttribute('data-tools', tooled);
    const { session } = trail;
    from = session.station;
    top = 0;
    respawning = false;
    done = null;
    offs.push(
      session.on('spawn', safe(onSpawn)),
      session.on('crash', safe(() => say('Crash.'))),
      session.on('push', safe((e) => e.stage === 1 && say('Stalled. A push gets it going.'))),
      session.on('respawn', safe(onRespawn)),
      session.on('finish', safe(onFinish)));
    mark();
    sync();
    wake();
  }

  function depart() {
    active = false;
    delete root.dataset.scene;
    root.removeAttribute('data-tools');
    for (const off of offs.splice(0)) off();
    for (const [row, was] of marked) unmark(row, was);
    rode = null;
    unfold();
    hush();
    // the studio's root had no class attribute before the trail gave it one
    if (!root.classList.length) root.removeAttribute('class');
  }

  // The interface follows the scene that stands, also after a switch that failed.
  function apply() {
    const trail = here() === 'trail' ? app.trail || null : null;
    bare = root.style.visibility === 'hidden';
    if (!!trail !== active) (trail ? arrive : depart)(trail);
    bar.sync();
    fit();
  }

  // ---- keys and pointers
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    stir();
    if (e.repeat || typing(e.target)) return;
    const code = e.code;
    if (code === 'KeyT') {
      go(here() === 'trail' ? 'studio' : 'trail');
      return;
    }
    const trail = active && veil.hidden ? app.trail : null;
    if (!trail) return;
    if (code === 'KeyC') nextCamera();
    else if (code === 'KeyQ') setAuto(!trail.auto, true);
    // Shift R is the app's: back to the last station
    else if (code === 'KeyR' && !e.shiftKey) showRider(!trail.riderShown, true);
    else if (code === 'KeyF') showFiona(!trail.fionaShown, true);
    else if (code === 'BracketLeft') stepCruise(-1);
    else if (code === 'BracketRight') stepCruise(1);
    else if (code === 'KeyX') slow(true);
    else if (code === 'Escape') shut(true);
  }

  function onPress(e) {
    stir();
    // a press anywhere else closes the settings
    if (!sheet.hidden && !sheet.contains(e.target) && !gear.contains(e.target)) shut(false);
  }

  function onMove(e) {
    if (!active || e.timeStamp - stirred < STIR_MS) return;
    stirred = e.timeStamp;
    stir();
  }

  // The scene manager exists once the bike is built.
  function wire() {
    const scenes = app.scenes;
    if (!scenes) return;
    undo.push(scenes.on('start', onStart), scenes.on('progress', onProgress), scenes.on('scene', onScene), scenes.on('cancel', onCancel), scenes.on('error', onError));
    apply();
  }

  // The trail's own keys, for the menu of a page with a keyboard.
  function help(touch) {
    if (touch) return null;
    return h('div', { class: 'menu-section is-trail' }, h('p', { class: 'label' }, 'Trail keys'),
      h('dl', { class: 'keys' }, KEYS.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
  }

  // note: the row of notes above the dock, where the chip for phones goes
  function mount(note) {
    if (note) note.append(chipRow);
    // right after the top bar, so the keyboard reaches the ride before the studio's panes
    const topbarEl = root.querySelector(':scope > .topbar');
    if (topbarEl) topbarEl.after(readout, ride);
    else root.append(readout, ride);
    root.append(toast, sheet, card, veil);
    opened.observe(root, { attributes: true, attributeFilter: ['data-sheet', 'class'], subtree: true });
    undo.push(() => opened.disconnect());
    const fitted = new ResizeObserver(fit);
    fitted.observe(root);
    // the notes stand on the ride strip, however many rows it takes
    const measured = new ResizeObserver(() => {
      const height = `${ride.offsetHeight}px`;
      if (root.style.getPropertyValue('--ride-h') !== height) root.style.setProperty('--ride-h', height);
    });
    measured.observe(ride);
    undo.push(() => fitted.disconnect(), () => measured.disconnect());
    listen(window, 'keydown', onKey);
    listen(window, 'keyup', (e) => e.code === 'KeyX' && slow(false));
    listen(window, 'blur', () => slow(false));
    listen(window, 'pointerdown', onPress, true);
    listen(window, 'pointermove', onMove, { capture: true, passive: true });
    listen(window, 'wheel', stir, { capture: true, passive: true });
    undo.push(
      app.on('telemetry', (tick) => {
        read(tick);
        sync();
      }),
      app.on('settings', ({ key }) => {
        if (key !== 'paused' || !active) return;
        sync();
        wake();
      }),
      // the parts pane has built the card of the selected part by the next turn
      app.on('select', () => active && setTimeout(mark, 0)),
      app.on('drag', (d) => { dragging = !!d.active; }),
      // the scene let go of a force the owner had left on the bike
      app.on('letgo', (e) => say(LET_GO[e && e.reason] || LET_GO.back)),
      // the page could not start: nothing is coming
      app.on('error', () => liftVeil()));
    if (app.scenes) wire();
    else undo.push(app.on('ready', wire));
    // an address that names the trail opens on the veil; it can be cancelled once the switch has started
    if (new URLSearchParams(location.search).get('scene') === 'trail') drawVeil('load', 'Loading', { instant: true, cancel: false });
  }

  return {
    // true while the trail chrome is on screen
    get active() { return active; },
    bar: bar.el,
    chip, help, mount,
    dispose() {
      if (active) depart();
      for (const off of undo.splice(0)) off();
      for (const el of [chipRow, readout, ride, toast, sheet, card, veil, bar.el]) el.remove();
      clearTimeout(waiting);
      clearTimeout(liftTimer);
      clearTimeout(hideTimer);
    },
  };
}

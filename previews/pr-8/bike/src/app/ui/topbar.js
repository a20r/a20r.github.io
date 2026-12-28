// Top bar: title, home link, mode, reset, pause, slow motion and view presets. What does not fit goes into the menu.

import { h, icon, setAttr } from './dom.js';
import { segmented } from './widgets.js';

const VIEWS = [
  { name: 'three-quarter', label: 'Three-quarter', short: '3/4' },
  { name: 'drive', label: 'Drive side', short: 'Drive' },
  { name: 'nondrive', label: 'Non-drive side', short: 'Non-drive' },
  { name: 'front', label: 'Front', short: 'Front' },
  { name: 'rear', label: 'Rear', short: 'Rear' },
  { name: 'top', label: 'Top', short: 'Top' },
];
const KEYS = [
  ['W or Up', 'Pedal'],
  ['S or Down', 'Brake'],
  ['A, D or Left, Right', 'Steer'],
  ['Space', 'Hop'],
  ['R', 'Reset'],
  ['1, 2, 3', 'Stand, held upright, free'],
  ['P', 'Pause'],
  ['F', 'Show or hide Fiona'],
  ['T', 'Trail and back'],
  ['Esc', 'Let go, or clear the selection'],
];
const MOUSE = [
  ['Drag a part', 'Pull on it'],
  ['Drag empty space', 'Orbit'],
  ['Right drag, Shift drag', 'Pan'],
  ['Wheel', 'Zoom'],
  ['Click', 'Select a part'],
  ['Double click', 'Zoom to a part'],
];
const TOUCH = [
  ['Drag a part', 'Pull on it'],
  ['Drag empty space', 'Orbit'],
  ['Two fingers', 'Zoom and pan'],
  ['Tap', 'Select a part'],
  ['Double tap', 'Zoom to a part'],
];

const list = (rows) => h('dl', { class: 'keys' }, rows.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
const section = (title, ...content) => h('div', { class: 'menu-section' }, h('p', { class: 'label' }, title), content);

// scene: the scene interface, for its switch in the bar and its keys in the menu
export function createTopbar({ app, view, scene = null }) {
  const home = h('a', { class: 'btn is-icon is-quiet home', href: '../', 'aria-label': 'Home page', title: 'Home page' }, icon('back'));
  const homeRow = h('a', { class: 'btn', href: '../' }, icon('back', 16), 'Home page');
  // the Fraunces subset cannot place a macron over the e, so the page draws the bar itself
  const title = h('h1', { class: 'title', 'aria-label': 'Monē Hijole' },
    h('span', { 'aria-hidden': 'true' }, 'Mon', h('span', { class: 'macron' }, 'e'), ' Hijole'));

  const mode = segmented({
    label: 'Mode',
    options: [
      { value: 'stand', label: 'Stand' },
      { value: 'upright', label: 'Held upright', short: 'Upright' },
      { value: 'free', label: 'Free' },
    ],
    get: () => app.sim.mode,
    set: (v) => app.setMode(v),
  });
  // the stylesheet takes the mode control out of the bar where the scene sets the mode itself
  mode.el.classList.add('mode-seg');
  const swap = scene ? [scene.bar] : [];

  const reset = h('button', { type: 'button', class: 'btn reset', 'aria-label': 'Reset', title: 'Back to the start, at rest' }, icon('reset', 16), h('span', { class: 'txt' }, 'Reset'));
  reset.addEventListener('click', () => app.reset());

  const pause = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false' }, icon('pause', 16), 'Pause');
  pause.addEventListener('click', () => {
    app.set('paused', !app.settings.paused);
    // in the compact layouts this button is in the menu, which would cover the Paused chip and its Resume
    close();
  });

  const speed = segmented({
    label: 'Simulation speed',
    options: [{ value: 1, label: '1x' }, { value: 0.25, label: '1/4' }, { value: 0.1, label: '1/10' }],
    get: () => app.settings.timeScale,
    set: (v) => app.set('timeScale', v),
    same: (a, b) => Math.abs(a - b) < 1e-6,
  });

  const viewButton = (v, text) => {
    const b = h('button', { type: 'button', class: 'btn', 'aria-label': `${v.label} view` }, text);
    b.addEventListener('click', () => {
      view(v.name);
      close();
    });
    return b;
  };
  const viewsInline = h('div', { class: 'group-inline views', role: 'group', 'aria-label': 'View' }, VIEWS.map((v) => viewButton(v, v.short)));
  const viewsGrid = h('div', { class: 'menu-views', role: 'group', 'aria-label': 'View' }, VIEWS.map((v) => viewButton(v, v.short)));

  const menu = h('div', { class: 'menu glass', id: 'menu', hidden: true });
  const menuBtn = h('button', { type: 'button', class: 'btn is-quiet menu-btn', 'aria-expanded': 'false', 'aria-controls': 'menu', 'aria-label': 'Menu' },
    icon('menu'), h('span', { class: 'txt' }, 'Menu'));
  const el = h('header', { class: 'topbar glass' });
  const grow = () => h('span', { class: 'grow' });
  const rule = () => h('span', { class: 'rule', 'aria-hidden': 'true' });
  const time = h('div', { class: 'group-inline' });
  const timeRow = h('div', { class: 'menu-row' });

  function open() {
    menu.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
  }
  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }
  menuBtn.addEventListener('click', () => (menu.hidden ? open() : close()));
  // a press anywhere else closes the menu, and so does Escape
  window.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) close();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !menu.hidden) {
      close();
      menuBtn.focus();
    }
  });

  // 'wide' shows everything in the bar, 'desktop' moves the views into the menu, 'compact' keeps mode and reset only.
  function setLayout(kind, touch) {
    const help = [touch ? section('Touch', list(TOUCH)) : [section('Keys', list(KEYS)), section('Mouse', list(MOUSE))]].flat();
    // last in the menu, so the studio's sections keep their order
    const ride = [scene && scene.help(touch)].filter(Boolean);
    (kind === 'compact' ? timeRow : time).replaceChildren(pause, speed.el);
    if (kind === 'wide') {
      el.replaceChildren(home, title, ...swap, grow(), mode.el, rule(), reset, time, rule(), viewsInline, menuBtn);
      menu.replaceChildren(...help, ...ride);
    } else if (kind === 'desktop') {
      el.replaceChildren(home, title, ...swap, grow(), mode.el, rule(), reset, time, grow(), menuBtn);
      menu.replaceChildren(section('View', viewsGrid), ...help, ...ride);
    } else {
      // the home link is in the menu here; the one in the bar shows only when the page could not start
      el.replaceChildren(home, title, ...swap, grow(), mode.el, reset, menuBtn);
      menu.replaceChildren(section('View', viewsGrid), section('Time', timeRow), ...help, h('div', { class: 'menu-section menu-row' }, homeRow), ...ride);
    }
    close();
  }

  function sync() {
    mode.sync();
    speed.sync();
    setAttr(pause, 'aria-pressed', app.settings.paused ? 'true' : 'false');
    // a scene with a course resets to the station it last passed
    setAttr(reset, 'title', app.scene && app.scene.spawn ? 'Back to the last station passed' : 'Back to the start, at rest');
  }

  return { el, menu, setLayout, sync };
}

// Tool picker with the force slider, and the line of notes above it: first-load hint, tool hints, selection, pins, pause.

import { h, setText, fixed } from './dom.js';
import { segmented, slider } from './widgets.js';

const HINT = 'Drag any part to pull on it. Drag empty space to orbit.';
const TOOLS = [
  { value: 'drag', label: 'Drag', icon: 'drag', hint: HINT },
  { value: 'pin', label: 'Pin', icon: 'pin', hint: 'Drag a part and let go. The force stays on until you clear it.' },
  { value: 'impulse', label: 'Impulse', icon: 'impulse', hint: 'Tap a part to strike it along the line of sight.' },
  { value: 'orbit', label: 'Orbit', icon: 'orbit', hint: 'Drag anywhere to orbit, also on the bike.' },
];
const FADE_MS = 600;

// Two significant digits, so the read-out moves in steps a hand can set.
function nice(v) {
  const unit = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.round(v / unit) * unit;
}
const newtons = (v) => `${fixed(v)} N`;
const newtonSeconds = (v) => `${fixed(v, v < 10 ? 1 : 0)} N s`;

export function createToolbar({ app, describe, showParts }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const tools = segmented({
    label: 'Tool',
    options: TOOLS,
    get: () => app.settings.tool,
    set: (v) => {
      app.set('tool', v);
      say(TOOLS.find((t) => t.value === v).hint);
    },
  });

  // a slider row laid out on one line: label, track, value
  const line = (s, extra) => h('div', { class: 'force' }, s.el.querySelector('label'), s.input, s.out, extra);
  const force = slider({
    label: 'Force', min: 10, max: 3000, log: true, round: nice,
    get: () => app.settings.force, set: (v) => app.set('force', v), format: newtons,
  });
  const impulse = slider({
    label: 'Impulse', min: 1, max: 500, log: true, round: nice,
    get: () => app.settings.impulse, set: (v) => app.set('impulse', v), format: newtonSeconds,
  });
  const live = h('output', { class: 'num is-live', hidden: true, 'aria-label': 'Force applied now' });
  const forceRow = line(force, live);
  const impulseRow = line(impulse);
  const el = h('div', { class: 'dock glass', role: 'toolbar', 'aria-label': 'Force tools' }, tools.el, forceRow, impulseRow);

  // ---- notes
  const text = h('span', { class: 'note-text glass', hidden: true });
  const selChip = h('button', { type: 'button', class: 'chip glass', hidden: true });
  selChip.addEventListener('click', () => showParts());
  const pinText = h('span', { class: 'num' });
  const pinClear = h('button', { type: 'button' }, 'Clear');
  pinClear.addEventListener('click', () => app.clearPins());
  const pinChip = h('span', { class: 'chip glass', hidden: true }, pinText, pinClear);
  const resume = h('button', { type: 'button' }, 'Resume');
  resume.addEventListener('click', () => app.set('paused', false));
  const step = h('button', { type: 'button', title: 'Advance one frame, 1/60 s' }, 'Step');
  step.addEventListener('click', () => app.stepOnce());
  const pauseChip = h('span', { class: 'chip glass', hidden: true }, 'Paused', step, resume);
  const note = h('div', { class: 'note' }, text, selChip, pinChip, pauseChip);

  let message = 'Building the model.';
  let sticky = true; // the loading line stays until the bike is there
  let intro = false; // the first-load hint is up
  let hover = '';
  let selection = null;
  let partsShown = true;
  let fadeTimer = 0;

  function render() {
    const shown = message || hover;
    text.hidden = !shown;
    if (shown) setText(text, shown);
    selChip.hidden = !selection || partsShown;
    if (selection) setText(selChip, describe(selection));
  }

  // Show a line until the next interaction with the scene.
  function say(msg, keep = false) {
    clearTimeout(fadeTimer);
    fadeTimer = 0;
    text.classList.remove('is-fading');
    message = msg;
    sticky = keep;
    intro = false;
    render();
  }

  function dismiss() {
    if (!message || sticky || fadeTimer) return;
    const done = () => {
      fadeTimer = 0;
      text.classList.remove('is-fading');
      message = '';
      render();
    };
    if (reduced.matches) {
      done();
      return;
    }
    text.classList.add('is-fading');
    fadeTimer = setTimeout(done, FADE_MS);
  }

  function syncTool() {
    tools.sync();
    const tool = app.settings.tool;
    forceRow.hidden = tool === 'impulse';
    impulseRow.hidden = tool !== 'impulse';
    force.setDisabled(tool === 'orbit');
    force.sync();
    impulse.sync();
  }

  function onDrag(d) {
    live.hidden = !d.active;
    force.out.hidden = d.active;
    if (d.active) setText(live, `${fixed(d.newtons)} / ${fixed(app.settings.force)} N`);
  }

  function setPins(count) {
    pinChip.hidden = count === 0;
    if (count) setText(pinText, count === 1 ? '1 pinned force' : `${count} pinned forces`);
  }

  render();
  syncTool();

  return {
    el, note, dismiss, onDrag, setPins, syncTool,
    ready() {
      say(HINT);
      intro = true;
    },
    // The first-load hint goes with the first interaction of any kind; a tool's hint waits for the scene.
    dismissIntro() {
      if (intro) dismiss();
    },
    setPaused: (paused) => { pauseChip.hidden = !paused; },
    setSelection(sel) {
      selection = sel;
      render();
    },
    setHover(hit) {
      hover = hit ? describe(hit) : '';
      render();
    },
    setPartsShown(shown) {
      partsShown = shown;
      render();
    },
  };
}

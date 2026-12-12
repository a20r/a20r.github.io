// Form widgets. Each returns { el, sync }: sync() reads the bound value again, so two widgets on one control stay in step.

import { h, uid, icon, setText, setAttr, setVar } from './dom.js';

// Collects the sync functions of the widgets built into one part of the page.
export function createScope() {
  const syncs = [];
  return {
    add(widget) {
      if (widget.sync) syncs.push(widget.sync);
      return widget.el;
    },
    sync(tick) {
      for (let i = 0; i < syncs.length; i++) syncs[i](tick);
    },
    clear() {
      syncs.length = 0;
    },
  };
}

const LOG_STEPS = 100; // positions on a log slider, so one arrow key press is a few percent

// Labelled range input. `log` spreads min..max over the travel logarithmically; `centred` draws no fill.
// `keep` and `restore` snapshot the bound state where get() and set() are not a round trip.
export function slider({ label, min, max, step = 1, get, set, format, log = false, centred = false, round = (v) => v, keep = get, restore = set }) {
  const id = uid('range');
  const lo = log ? 0 : min;
  const hi = log ? LOG_STEPS : max;
  const toPos = (v) => (log ? Math.round((LOG_STEPS * Math.log(v / min)) / Math.log(max / min)) : v);
  const fromPos = (p) => (log ? round(min * Math.pow(max / min, p / LOG_STEPS)) : p);
  // a value this close to the thumb is the thumb's own, rounded; writing it back would make the thumb twitch
  const slack = log ? 1.5 : step * 0.51;
  const input = h('input', { type: 'range', id, min: lo, max: hi, step: log ? 1 : step, class: centred ? 'is-centred' : null });
  const out = h('output', { class: 'num', for: id });
  const el = h('div', { class: 'ctl' }, h('label', { for: id }, label), out, input);
  let shown = NaN;

  function show(v, fromUser) {
    if (v === shown) return;
    shown = v;
    const pos = Math.min(hi, Math.max(lo, toPos(v)));
    if (!fromUser && Math.abs(pos - +input.value) > slack) input.value = pos;
    if (!centred) setVar(input, '--fill', `${(((fromUser ? +input.value : pos) - lo) / (hi - lo) * 100).toFixed(1)}%`);
    const text = format(v);
    setText(out, text);
    setAttr(input, 'aria-valuetext', text);
  }

  input.addEventListener('input', () => {
    set(fromPos(+input.value));
    shown = NaN;
    show(get(), true);
  });
  // A touch that turns into a scroll of the pane is cancelled, but its first contact has already moved the thumb.
  let touched = false;
  let kept;
  input.addEventListener('pointerdown', (e) => {
    touched = e.pointerType === 'touch';
    if (touched) kept = keep();
  });
  input.addEventListener('pointercancel', () => {
    if (!touched) return;
    touched = false;
    restore(kept);
    shown = NaN;
    show(get());
  });
  show(get());
  return {
    el, input, out,
    sync: () => show(get()),
    setDisabled(off) {
      input.disabled = !!off;
    },
  };
}

// On/off button drawn as a switch.
export function toggle({ label, get, set }) {
  const btn = h('button', { type: 'button', class: 'switch', 'aria-pressed': 'false' },
    h('span', null, label),
    h('span', { class: 'switch-track', 'aria-hidden': 'true' }, h('span', { class: 'switch-thumb' })));
  const sync = () => setAttr(btn, 'aria-pressed', get() ? 'true' : 'false');
  btn.addEventListener('click', () => {
    set(!get());
    sync();
  });
  sync();
  return { el: btn, sync };
}

// One-of-many choice. options: [{ value, label, short, icon }]; `short` replaces the label in the compact layouts.
export function segmented({ label, options, get, set, same = (a, b) => a === b }) {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const buttons = options.map((o) => {
    const text = o.short
      ? [h('span', { class: 'lbl-long' }, o.label), h('span', { class: 'lbl-short', 'aria-hidden': 'true' }, o.short)]
      : o.label;
    const btn = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': o.short ? o.label : null }, o.icon ? icon(o.icon, 16) : null, text);
    btn.addEventListener('click', () => {
      set(o.value);
      sync();
    });
    el.append(btn);
    return btn;
  });
  function sync() {
    const v = get();
    for (let i = 0; i < options.length; i++) setAttr(buttons[i], 'aria-pressed', same(options[i].value, v) ? 'true' : 'false');
  }
  sync();
  return { el, sync, buttons };
}

export function button({ label, onClick, icon: glyph = null, quiet = false, title = null }) {
  const iconOnly = glyph && title;
  const el = h('button', {
    type: 'button',
    class: `btn${iconOnly ? ' is-icon' : ''}${quiet ? ' is-quiet' : ''}`,
    'aria-label': iconOnly ? title : null,
    title: iconOnly ? title : null,
  }, glyph ? icon(glyph) : null, iconOnly ? null : label);
  el.addEventListener('click', onClick);
  return { el };
}

// Button that acts while it is held: pointer, Space or Enter. Letting go, losing focus or a cancelled touch all release.
export function hold({ label, down, up }) {
  const el = h('button', { type: 'button', class: 'btn is-hold', 'aria-pressed': 'false' }, label);
  let held = false;
  function press() {
    if (held) return;
    held = true;
    el.setAttribute('aria-pressed', 'true');
    down();
  }
  function release() {
    if (!held) return;
    held = false;
    el.setAttribute('aria-pressed', 'false');
    up();
  }
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone; pointerup will not come, so do not start
      return;
    }
    press();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) el.addEventListener(type, release);
  el.addEventListener('keydown', (e) => {
    if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) press();
  });
  el.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') release();
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return { el, release };
}

// Label and live value on one line. read(tick) returns the text.
export function stat({ label, read }) {
  const value = h('span', { class: 'num' });
  const el = h('div', { class: 'stat' }, h('span', null, label), value);
  return { el, sync: (tick) => tick && setText(value, read(tick)) };
}

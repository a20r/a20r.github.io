// Sliding sheet with snap positions: up from the bottom in portrait, in from the right edge in short landscape.
// Only a transform changes while it is dragged; sizes are written once per snap.

import { clamp } from './dom.js';

const SLOP = 6; // px of travel before a press becomes a drag
const FLICK = 0.12; // s of the release speed added when the snap position is chosen
const SETTLE_MS = 300;

export function createSheet({ root, sheet, grip, handles, axis, snaps, headSize, onSettle }) {
  let stops = [0, 0];
  let index = 0;
  let extent = 0;
  let drag = null;
  let timer = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const px = (v) => `${Math.round(v)}px`;
  const setExtent = (v) => {
    extent = v;
    root.style.setProperty('--sheet-ext', px(v));
  };
  const setBody = (v) => root.style.setProperty('--sheet-body', px(Math.max(0, v - headSize())));

  function settle() {
    timer = 0;
    setBody(extent);
    onSettle();
  }

  // Go to a snap position. The body grows at once and shrinks after the slide, so it never shows a gap.
  function go(i, animate = true) {
    index = clamp(i, 0, stops.length - 1);
    const from = extent;
    setExtent(stops[index]);
    clearTimeout(timer);
    grip.setAttribute('aria-expanded', index > 0 ? 'true' : 'false');
    if (extent >= from || !animate || reduced.matches) settle();
    else {
      setBody(from);
      timer = setTimeout(settle, SETTLE_MS);
    }
  }

  // Read the snap positions again after a resize or a layout change.
  function refresh() {
    stops = snaps();
    root.style.setProperty('--sheet-full', px(stops[stops.length - 1]));
    sheet.classList.add('is-dragging');
    go(Math.min(index, stops.length - 1), false);
    // the class comes off after the new position is painted, so a resize does not animate
    requestAnimationFrame(() => sheet.classList.remove('is-dragging'));
  }

  const along = (e) => (axis() === 'y' ? e.clientY : e.clientX);

  function onDown(e) {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, start: along(e), from: extent, moved: false, last: along(e), time: e.timeStamp, speed: 0, target: e.currentTarget };
  }

  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const pos = along(e);
    if (!drag.moved) {
      if (Math.abs(pos - drag.start) < SLOP) return;
      drag.moved = true;
      clearTimeout(timer);
      try {
        drag.target.setPointerCapture(e.pointerId);
      } catch {
        // without capture the drag still follows while the pointer stays over the handle
      }
      sheet.classList.add('is-dragging');
      setBody(stops[stops.length - 1]);
    }
    const dt = e.timeStamp - drag.time;
    if (dt > 0) drag.speed = (0.6 * (drag.last - pos)) / (dt / 1000) + 0.4 * drag.speed;
    drag.last = pos;
    drag.time = e.timeStamp;
    setExtent(clamp(drag.from + drag.start - pos, stops[0], stops[stops.length - 1]));
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    sheet.classList.remove('is-dragging');
    // the click that follows a drag must not press the tab or the grip under the finger
    const swallow = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    d.target.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => d.target.removeEventListener('click', swallow, { capture: true }), 0);
    const aim = extent + (e.type === 'pointerup' ? d.speed * FLICK : 0);
    let best = 0;
    for (let i = 1; i < stops.length; i++) if (Math.abs(stops[i] - aim) < Math.abs(stops[best] - aim)) best = i;
    go(best);
  }

  for (const el of handles) {
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }
  // a tap or the keyboard: open from collapsed, otherwise step down
  grip.addEventListener('click', () => go(index === 0 ? 1 : index - 1));

  return {
    go, refresh,
    get index() { return index; },
    get extent() { return extent; },
    get count() { return stops.length; },
  };
}

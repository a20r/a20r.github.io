// The globe on the page: showing and hiding the canvas, render on demand, gestures and the degree labels.
// The shell owns every listener and the only requestAnimationFrame. The engine draws when asked.
import { S } from './strings.js';

const RAD = Math.PI / 180;
const KM_PER_DEGREE = 111.195;
// Labels nearer the limb than this hang off a small globe, so they are dropped.
const MIN_FACING = 0.5;
const POOL = 36;

export function createGlobeView({ engine, canvas, frameEl, labelsEl }) {
  const globe = engine.globe;
  let shown = false;
  let raf = 0;
  let engineBusy = false;
  let timeline = null;
  let reduced = false;
  let lastFrames = globe.frames();
  let lastCamera = engine.camera();
  let lastLayout = '';
  let frameBox = { x: 0, y: 0, w: 0, h: 0 };
  let markers = [];
  let obstacles = [];
  let targetLabels = null;
  let touched = false;
  const frameTimes = [];
  // Target cross-lines are optional in the engine. Their labels are only placed when it can draw the lines.
  const crossLines = typeof globe.set_cross_lines === 'function';

  // ----- Scheduler: at most one pending frame, and none while the globe is hidden.
  function schedule() {
    if (raf || !shown) return;
    raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    raf = 0;
    if (!shown) return;
    const began = performance.now();
    const timelineBusy = timeline ? timeline(now) === true : false;
    engineBusy = globe.frame(now);
    const frames = globe.frames();
    if (frames !== lastFrames) {
      lastFrames = frames;
      placeLabels();
      frameTimes.push(performance.now() - began);
      if (frameTimes.length > 120) frameTimes.shift();
    }
    if (engineBusy || timelineBusy) schedule();
  }

  // ----- Layout: the canvas is full-bleed, and CSS owns the box the globe must fit in.
  function layout(duration = 0) {
    if (!shown) return false;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 1 || h < 1) return false;
    const f = frameEl.getBoundingClientRect();
    // A frame squeezed to nothing by a tall card still gets a usable box around its centre.
    const fw = Math.max(f.width, 80);
    const fh = Math.max(f.height, 80);
    const fx = f.left + (f.width - fw) / 2 - canvas.offsetLeft;
    const fy = f.top + (f.height - fh) / 2 - canvas.offsetTop;
    const dpr = window.devicePixelRatio || 1;
    const size = [w, h, dpr].join(',');
    const key = [size, fx, fy, fw, fh].join(',');
    if (key === lastLayout) return false;
    const resized = !lastLayout.startsWith(`${size},`);
    if (resized) globe.resize(w, h, dpr);
    lastLayout = key;
    globe.set_frame(fx, fy, fw, fh, reduced ? 0 : duration);
    frameBox = { x: fx, y: fy, w: fw, h: fh };
    if (resized) {
      // Sizing a canvas clears it, so it is redrawn now and never reaches the screen empty.
      if (raf) cancelAnimationFrame(raf);
      tick(performance.now());
    } else {
      schedule();
    }
    return true;
  }

  function show() {
    if (shown) {
      layout(0);
      return;
    }
    shown = true;
    touched = false;
    canvas.hidden = false;
    labelsEl.hidden = false;
    lastLayout = '';
    // A hidden canvas has no size, so it is measured only after it is displayed.
    layout(0);
    globe.set_active(true);
    schedule();
  }

  function hide() {
    if (!shown) return;
    lastCamera = engine.camera();
    shown = false;
    globe.set_active(false);
    canvas.hidden = true;
    labelsEl.hidden = true;
    globe.clear_legs();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    engineBusy = false;
    timeline = null;
    markers = [];
    targetLabels = null;
    endGestures();
    for (const slot of pool) slot.el.hidden = true;
  }

  // ----- Degree labels: DOM text placed from the engine's projection after each drawn frame.
  const pool = [];
  for (let i = 0; i < POOL; i += 1) {
    const el = document.createElement('span');
    el.className = 'globe-label';
    el.hidden = true;
    labelsEl.append(el);
    pool.push({ el, text: '', x: NaN, y: NaN, target: false });
  }

  const degree = (v, pos, neg) => (v === 0 || Math.abs(v) === 180 ? S.degree(Math.abs(v)) : S.degree(Math.abs(v), v < 0 ? neg : pos));
  const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

  // The designer's rule: the label step follows the zoom, meridians are named where they cross a parallel
  // halfway between two labelled ones near the view centre, and parallels likewise, so labels never share a spot.
  function labelCandidates() {
    const cam = engine.camera();
    const radius = 0.46 * Math.min(frameBox.w, frameBox.h) * cam.zoom;
    const step = [15, 30, 60, 90].find((d) => radius * Math.sin(d * RAD) >= 110) || 90;
    const half = step / 2;
    const refLat = Math.max(-90 + half, Math.min(90 - half, Math.round((cam.lat - half) / step) * step + half));
    const refLon = Math.round((cam.lon - half) / step) * step + half;
    const list = [];
    if (targetLabels) {
      const spanDeg = globe.span_km() / KM_PER_DEGREE;
      const { lat, lon, latText, lonText } = targetLabels;
      const north = lat + spanDeg * 0.3;
      if (north < 89) list.push({ lat: north, lon, text: lonText, target: true });
      const cos = Math.cos(lat * RAD);
      if (cos > 0.05) list.push({ lat, lon: lon + (spanDeg * 0.3) / cos, text: latText, target: true });
    }
    const lons = [];
    for (let lon = -180 + step; lon <= 180; lon += step) lons.push(lon);
    lons.sort((a, b) => Math.abs(wrap(a - cam.lon)) - Math.abs(wrap(b - cam.lon)));
    for (const lon of lons) list.push({ lat: refLat, lon, text: degree(lon, 'E', 'W') });
    const lats = [];
    for (let lat = -90 + step; lat < 90; lat += step) lats.push(lat);
    lats.sort((a, b) => Math.abs(a - cam.lat) - Math.abs(b - cam.lat));
    for (const lat of lats) list.push({ lat, lon: refLon, text: degree(lat, 'N', 'S') });
    return list;
  }

  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  function placeLabels() {
    const list = labelCandidates();
    const flat = new Float64Array((markers.length + list.length) * 2);
    markers.forEach((m, i) => {
      flat[i * 2] = m.lat;
      flat[i * 2 + 1] = m.lon;
    });
    list.forEach((c, i) => {
      flat[(markers.length + i) * 2] = c.lat;
      flat[(markers.length + i) * 2 + 1] = c.lon;
    });
    const out = globe.project_many(flat);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    // Markers claim their ground first, so no label sits on a guess or a target.
    const taken = obstacles.slice();
    markers.forEach((m, i) => {
      if (out[i * 3 + 2] > 0) taken.push({ x: out[i * 3] - 14, y: out[i * 3 + 1] - 14, w: 28, h: 28 });
    });
    const placed = [];
    list.forEach((c, j) => {
      const i = markers.length + j;
      const x = out[i * 3];
      const y = out[i * 3 + 1];
      if (!(out[i * 3 + 2] >= MIN_FACING) || placed.length === POOL) return;
      const width = c.text.length * 6.7 + 8;
      const box = { x: x - width / 2 - 4, y: y - 11, w: width + 8, h: 22 };
      if (box.x < 4 || box.y < 4 || box.x + box.w > w - 4 || box.y + box.h > h - 4 || taken.some((b) => overlaps(b, box))) return;
      taken.push(box);
      placed.push({ x, y, text: c.text, target: c.target === true });
    });
    pool.forEach((slot, i) => {
      const p = placed[i];
      if (!p) {
        if (!slot.el.hidden) slot.el.hidden = true;
        return;
      }
      if (slot.text !== p.text) {
        slot.text = p.text;
        slot.el.textContent = p.text;
      }
      if (slot.target !== p.target) {
        slot.target = p.target;
        slot.el.classList.toggle('globe-label--target', p.target);
      }
      // Written this way round so a slot that has never been placed (NaN) is always positioned.
      if (!(Math.abs(slot.x - p.x) <= 0.2 && Math.abs(slot.y - p.y) <= 0.2)) {
        slot.x = p.x;
        slot.y = p.y;
        slot.el.style.left = `${p.x.toFixed(1)}px`;
        slot.el.style.top = `${p.y.toFixed(1)}px`;
      }
      if (slot.el.hidden) slot.el.hidden = false;
    });
  }

  // ----- Gestures. Positions are CSS px from the canvas corner, corrected for any CSS scale on the canvas.
  const pointers = new Map();
  let pinch = 0;
  let gestureScale = 1;

  function at(e) {
    const r = canvas.getBoundingClientRect();
    const sx = r.width ? canvas.clientWidth / r.width : 1;
    const sy = r.height ? canvas.clientHeight / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }

  function pinchState() {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function endGestures() {
    if (pointers.size) globe.drag_end();
    pointers.clear();
    pinch = 0;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!shown || (e.pointerType === 'mouse' && e.button !== 0) || pointers.size >= 2) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a convenience. The drag still works without it.
    }
    const p = at(e);
    pointers.set(e.pointerId, p);
    touched = true;
    if (pointers.size === 1) {
      globe.drag_start(p.x, p.y);
    } else {
      globe.drag_end();
      pinch = pinchState().d;
    }
    schedule();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!shown || !pointers.has(e.pointerId)) return;
    const p = at(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      globe.drag_move(p.x, p.y);
    } else {
      const s = pinchState();
      if (pinch > 0 && s.d > 0) globe.zoom_at(s.d / pinch, s.x, s.y);
      pinch = s.d;
    }
    schedule();
  });

  function release(e) {
    if (!pointers.delete(e.pointerId) || !shown) return;
    pinch = 0;
    if (pointers.size === 1) {
      // One finger left after a pinch: it becomes the drag.
      const [p] = [...pointers.values()];
      globe.drag_start(p.x, p.y);
    } else if (pointers.size === 0) {
      globe.drag_end();
    }
    schedule();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);

  // Keeps keyboard focus on the primary button while the globe is dragged with a mouse.
  canvas.addEventListener('mousedown', (e) => e.preventDefault());

  canvas.addEventListener('wheel', (e) => {
    if (!shown) return;
    // The page must never scroll or zoom under the pointer on the globe.
    e.preventDefault();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= canvas.clientHeight;
    dy = Math.max(-300, Math.min(300, dy));
    // A trackpad pinch arrives as a wheel event with ctrlKey and small deltas.
    const p = at(e);
    touched = true;
    globe.zoom_at(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
    schedule();
  }, { passive: false });

  // Safari reports trackpad pinches as gesture events. Touch pinches already arrive as pointers.
  canvas.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    gestureScale = 1;
  });
  canvas.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (!shown || pointers.size > 0 || !(e.scale > 0)) return;
    const p = at(e);
    touched = true;
    globe.zoom_at(e.scale / gestureScale, p.x, p.y);
    gestureScale = e.scale;
    schedule();
  });
  canvas.addEventListener('gestureend', (e) => e.preventDefault());

  let lost = false;
  let onContext = null;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
    globe.context_lost();
    if (onContext) onContext();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    globe.context_restored();
    if (onContext) onContext();
    schedule();
  });

  // Arrow keys turn the globe by a tenth of the view, and plus and minus zoom about the frame centre.
  function key(k) {
    if (!shown) return false;
    const cx = frameBox.x + frameBox.w / 2;
    const cy = frameBox.y + frameBox.h / 2;
    if (k === 'ArrowLeft') globe.nudge(-0.1, 0);
    else if (k === 'ArrowRight') globe.nudge(0.1, 0);
    else if (k === 'ArrowUp') globe.nudge(0, 0.1);
    else if (k === 'ArrowDown') globe.nudge(0, -0.1);
    else if (k === '+' || k === '=') globe.zoom_at(1.25, cx, cy);
    else if (k === '-' || k === '_') globe.zoom_at(0.8, cx, cy);
    else return false;
    touched = true;
    schedule();
    return true;
  }

  return {
    globe,
    show,
    hide,
    layout,
    schedule,
    key,
    shown: () => shown,
    // True once the player has moved the globe since it was last shown or since clearTouched().
    touched: () => touched,
    clearTouched() {
      touched = false;
    },
    setTimeline(fn) {
      timeline = fn;
      if (fn) schedule();
    },
    setMarkers(points) {
      markers = points;
      lastFrames = -1;
      schedule();
    },
    // Boxes in canvas CSS px that labels keep clear of: the plate and the card.
    setObstacles(boxes) {
      obstacles = boxes;
      if (shown) placeLabels();
    },
    setTargetLabels(spec) {
      targetLabels = spec;
      if (shown) placeLabels();
    },
    setReducedMotion(on) {
      reduced = on;
      globe.set_reduced_motion(on);
      schedule();
    },
    reduced: () => reduced,
    hasCrossLines: () => crossLines,
    // True while the WebGL context is lost. The shell uses it to fall back to the summary without a globe.
    lost: () => lost,
    onContextChange(fn) {
      onContext = fn;
    },
    setCrossLines(on) {
      if (!crossLines) return;
      globe.set_cross_lines(on);
      schedule();
    },
    animating: () => shown && (timeline !== null || engineBusy),
    camera: () => (shown ? engine.camera() : lastCamera),
    lookAt(lat, lon) {
      const cam = engine.camera();
      globe.fly_to(lat, lon, cam.zoom, 0);
      lastCamera = engine.camera();
      schedule();
    },
    frames: () => globe.frames(),
    frameMs() {
      if (!frameTimes.length) return 0;
      const sorted = [...frameTimes].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    },
  };
}

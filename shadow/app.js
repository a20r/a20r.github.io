// UMBRA front end. Sections: config, engine, stage, HUD, frame loop, camera, status, panel, audio, hard copy, controls, lifecycle, rain, boot.

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const flag = (name) => query.has(name) && query.get(name) !== '0';
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
// A probability never reads as certainty: 0.995 and up shows as 0.99, so the label keeps its 0.xx form.
const fmtScore = (v) => clamp(v, 0, 0.99).toFixed(2);

// ---------------------------------------------------------------- config

const WASM_ABI = 1;
const DET_STRIDE = 12;
const MAX_DETS = 8;
const STATS_LEN = 16;
const INFO_LEN = 16;
const CROP = 48;
const SPOT_RADIUS = 0.47;
const RES_STEPS = [480, 384, 320];
const SLOW_MS = 22;
const SLOW_HOLD_MS = 3000;
const FAST_MS = 12;
const FAST_HOLD_MS = 10000;
const SIM_FRAME_MS = 29;
const CAM_FRAME_MS = 29;
const WARMUP_FRAMES = 12;
const THUMB = 96;
const THUMB_COLS = 8;
const THUMB_ROWS = 5;

const ST = { BOOT: 0, NO_LIGHT: 1, CLEAR: 2, UNKNOWN: 3, HAND: 4, OVERLOAD: 5, FAULT: 7, LINK: 8, PAUSED: 9, TAP: 10 };
// Engine stats slot 12: why no hand is reported, when the engine can tell.
const HINT = { NONE: 0, SMALL_LIGHT: 1, BUSY: 2 };

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const DISPLAY = '"Barlow Condensed", "DIN Condensed", "Avenir Next Condensed", "Arial Narrow", sans-serif';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const PALETTES = {
  2019: {
    param: 0,
    bg: '#05090b',
    hud: '168, 244, 255',
    under: 0.42,
    sign: '255, 79, 139',
    rain: '150, 214, 232',
    shadow: [7, 10, 15],
    surround: [30, 40, 52],
    lit: [207, 224, 242],
  },
  2049: {
    param: 1,
    bg: '#0d0704',
    hud: '255, 198, 112',
    under: 0.85,
    sign: '255, 106, 43',
    rain: '255, 186, 120',
    shadow: [20, 10, 5],
    surround: [52, 31, 15],
    lit: [250, 190, 118],
  },
};

// Every message stays on two lines down to a 320 px screen, a third line would move the controls under the thumb.
const STATUS_COPY = {
  [ST.BOOT]: ['Standby', 'Calibrating the light field.'],
  [ST.NO_LIGHT]: ['No light', 'Too dark for a shadow. Aim at a lit wall, a window or a screen.'],
  [ST.CLEAR]: ['Field clear', 'Light is good. Show a hand. Faint shadow? Raise Sensitivity.'],
  [ST.UNKNOWN]: ['Unknown shadow', 'Not a hand on record. Spread your fingers, show the wrist.'],
  [ST.HAND]: ['Hand confirmed', 'Hand shadow recognised. Hold still and take a hard copy.'],
  [ST.OVERLOAD]: ['Overload', 'Too much shadow. Pull back until light shows around the hand.'],
  [ST.FAULT]: ['Unit fault', 'The picture loop stopped. Press Restart on the picture.'],
  [ST.LINK]: ['Linking', 'Waiting for a picture from the camera.'],
  [ST.PAUSED]: ['Feed paused', 'The system paused the camera. Waiting for it to come back.'],
  [ST.TAP]: ['Tap to resume', 'Tap Resume camera on the picture.'],
};

// A hint from the engine replaces the copy of the status it comes with.
const HINT_COPY = {
  [HINT.SMALL_LIGHT]: ['Low light', 'Too little light in view. Centre the light and move closer.'],
  [HINT.BUSY]: ['Busy view', 'Not a plain backdrop. Aim at a lit wall, a window or a screen.'],
};

const SIM_HINT = 'Simulated shadows. Start the camera to try your own hand.';

const CAMERA_COPY = {
  insecure: 'The camera needs a secure (https) page. The simulation is running instead.',
  nomedia: 'This browser gives pages no camera. Open the page in Safari. The simulation is running instead.',
  NotAllowedError: 'Camera access was refused. Press Retry camera and choose Allow, or allow the camera for this site in the browser settings. The simulation is running.',
  blocked: 'The camera is blocked and no prompt appeared. Allow the camera for this browser or app in Settings. In an in-app browser, open the page in Safari. The simulation is running.',
  SecurityError: 'Camera access is blocked for this page. The simulation is running instead.',
  NotFoundError: 'No camera was found on this device. The simulation is running instead.',
  OverconstrainedError: 'No camera on this device fits the request. The simulation is running instead.',
  NotReadableError: 'The camera is busy or failed to start. Close other apps that use it, then retry.',
  AbortError: 'The camera failed to start. Retry in a moment. The simulation is running.',
  unknown: 'The camera could not be started in this browser. The simulation is running instead.',
  stalled: 'The camera stopped sending pictures. The simulation is running instead.',
  waiting: 'Still waiting for the camera. If no prompt appeared, open this page in Safari.',
};

// ---------------------------------------------------------------- elements and state

const el = {
  root: document.documentElement,
  app: $('app'),
  boot: $('boot'),
  bootState: $('bootState'),
  btnBootCam: $('btnBootCam'),
  btnBootSim: $('btnBootSim'),
  video: $('cam'),
  rain: $('rain'),
  stage: $('stage'),
  view: $('view'),
  hud: $('hud'),
  flash: $('flash'),
  toast: $('toast'),
  resume: $('resume'),
  resumeText: $('resumeText'),
  btnResume: $('btnResume'),
  fault: $('fault'),
  faultText: $('faultText'),
  faultDetail: $('faultDetail'),
  btnRestart: $('btnRestart'),
  tray: $('tray'),
  trayImg: $('trayImg'),
  trayText: $('trayText'),
  trayLink: $('trayLink'),
  btnShare: $('btnShare'),
  btnTrayClose: $('btnTrayClose'),
  notice: $('notice'),
  noticeText: $('noticeText'),
  btnNotice: $('btnNotice'),
  say: $('say'),
  status: $('status'),
  statusGlyph: $('statusGlyph'),
  statusSrc: $('statusSrc'),
  statusCode: $('statusCode'),
  statusMsg: $('statusMsg'),
  statusScore: $('statusScore'),
  spill: $('spill'),
  btnCopy: $('btnCopy'),
  btnFlip: $('btnFlip'),
  btnSound: $('btnSound'),
  btnCam: $('btnCam'),
  btnSim: $('btnSim'),
  btnP2019: $('btnP2019'),
  btnP2049: $('btnP2049'),
  sens: $('sens'),
  sensOut: $('sensOut'),
  debug: $('debug'),
  panel: $('panel'),
  standIn: $('standIn'),
  thumbs: $('thumbs'),
  capCounts: $('capCounts'),
  capScores: $('capScores'),
  capParams: $('capParams'),
  crop: $('crop'),
  cropScore: $('cropScore'),
  cropBar: $('cropBar'),
  cropVerdict: $('cropVerdict'),
};

const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

const S = {
  x: null,
  buf: null,
  u8: null,
  slots: { stats: { ptr: 0, view: null }, dets: { ptr: 0, view: null } },
  outImage: null,
  outPtr: 0,
  w: 0,
  h: 0,
  resStep: 0,
  seed: Math.max(1, parseInt(query.get('seed'), 10) || 1),
  mode: 'sim',
  booting: true,
  fault: false,
  palette: query.get('palette') === '2049' ? '2049' : '2019',
  sensitivity: 0,
  debug: flag('debug'),
  reducedMotion: !!(motionQuery && motionQuery.matches),
  viewCtx: null,
  hudCtx: null,
  spillCtx: null,
  work: null,
  workCtx: null,
  workFails: 0,
  hud: { cssW: 0, cssH: 0, dpr: 1 },
  layoutQueued: false,
  vis: { stage: true, status: true, crop: true },
  simRaf: 0,
  simLast: 0,
  simT: 0,
  seen: new Map(),
  shown: { fps: 0, ms: 0, at: 0, score: '' },
  status: { shown: -1, hint: 0, pending: -1, since: 0 },
  lastHandAt: 0,
  lastChimeAt: 0,
};

const perf = { frames: 0, counted: 0, ema: 0, total: 0, fps: 0, winStart: 0, winFrames: 0, at: 0, slow: 0, fast: 0, quietUntil: 0, upAt: -1e9, upWait: FAST_HOLD_MS, bounces: 0 };

// Test hook, mutated in place every frame.
const pub = {
  mode: 'sim',
  status: 0,
  dets: [],
  labels: [],
  stats: [],
  fps: 0,
  ms: 0,
  msAvg: 0,
  frames: 0,
  size: Object.assign([0, 0], { w: 0, h: 0 }),
  boot: true,
  ready: false,
  facing: null,
  palette: S.palette,
  error: null,
};
window.__umbra = pub;

// ---------------------------------------------------------------- engine (wasm loader and memory views)

function unitError(message) {
  const err = new Error(message);
  err.unit = true;
  return err;
}

async function loadEngine() {
  // Lockdown Mode removes WebAssembly entirely.
  if (typeof WebAssembly !== 'object' || typeof WebAssembly.instantiate !== 'function') {
    throw unitError('WebAssembly is switched off in this browser. On iPhone, Lockdown Mode does that. UMBRA cannot run without it.');
  }
  const url = new URL('umbra.wasm', import.meta.url).href;
  let instance = null;
  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      instance = (await WebAssembly.instantiateStreaming(fetch(url), {})).instance;
    } catch (err) {
      instance = null;
    }
  }
  if (!instance) {
    // A consumed Response cannot be reused, so the fallback fetches again.
    let bytes;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      bytes = await res.arrayBuffer();
    } catch (err) {
      throw unitError('The engine file did not load. Check the connection and reload.');
    }
    try {
      instance = (await WebAssembly.instantiate(bytes, {})).instance;
    } catch (err) {
      throw unitError('This browser cannot run the engine. It needs iOS 15 or later, or a current desktop browser.');
    }
  }
  const x = instance.exports;
  if (!x.memory || typeof x.umbra_process !== 'function' || x.umbra_version() !== WASM_ABI) {
    throw unitError('The engine file does not match this page. Reload to fetch both again.');
  }
  return x;
}

// Memory growth detaches the old buffer, every cached view dies with it.
function adoptBuffer() {
  const b = S.x.memory.buffer;
  if (b === S.buf) return;
  S.buf = b;
  S.u8 = new Uint8Array(b);
  S.outImage = null;
}

function f32View(slot, ptr, len) {
  if (slot.view === null || slot.ptr !== ptr || slot.view.buffer !== S.buf) {
    slot.ptr = ptr;
    slot.view = new Float32Array(S.buf, ptr, len);
  }
  return slot.view;
}

function applyParams() {
  S.x.umbra_set_param(1, PALETTES[S.palette].param);
  S.x.umbra_set_param(2, S.sensitivity);
}

function resetEngine() {
  S.x.umbra_init(S.seed);
  adoptBuffer();
  applyParams();
  S.seen.clear();
}

// ---------------------------------------------------------------- stage (canvases and layout)

function makeWorkCanvas() {
  if (S.work) {
    S.work.width = 0;
    S.work.height = 0;
  }
  const c = document.createElement('canvas');
  c.width = S.w || RES_STEPS[0];
  c.height = S.h || RES_STEPS[0];
  S.work = c;
  S.workCtx = c.getContext('2d', { willReadFrequently: true });
}

// Safari keeps a 2D context dead after one failed allocation, so a broken canvas is swapped for a new element.
function replaceCanvas(key) {
  const old = el[key];
  const fresh = document.createElement('canvas');
  for (const attr of Array.from(old.attributes)) fresh.setAttribute(attr.name, attr.value);
  old.replaceWith(fresh);
  old.width = 0;
  old.height = 0;
  el[key] = fresh;
  return fresh;
}

function acquireContexts(rebuild) {
  if (rebuild) {
    replaceCanvas('view');
    replaceCanvas('hud');
    S.hud.cssW = 0;
  }
  S.viewCtx = el.view.getContext('2d', { alpha: false });
  S.hudCtx = el.hud.getContext('2d');
  S.spillCtx = el.spill.getContext('2d');
  makeWorkCanvas();
  if (!S.viewCtx || !S.hudCtx || !S.workCtx) throw unitError('This browser refused to create a drawing surface. Close other tabs and reload.');
}

function setWorkSize(w, h) {
  S.w = w;
  S.h = h;
  if (el.view.width !== w) el.view.width = w;
  if (el.view.height !== h) el.view.height = h;
  if (S.work.width !== w) S.work.width = w;
  if (S.work.height !== h) S.work.height = h;
  // Grow wasm memory now, not in the middle of a frame.
  S.x.umbra_input_ptr(w, h);
  adoptBuffer();
  S.outImage = null;
  // The first frames at a new size pay for allocation and say nothing about steady cost.
  perf.quietUntil = performance.now() + 2000;
  pub.size[0] = pub.size.w = w;
  pub.size[1] = pub.size.h = h;
}

function layoutStage() {
  S.layoutQueued = false;
  if (!S.x) return;
  const rect = el.stage.getBoundingClientRect();
  const cssW = Math.round(rect.width);
  const cssH = Math.round(rect.height);
  if (cssW < 8 || cssH < 8) return;
  let dpr = Math.min(window.devicePixelRatio || 1, 3);
  // Stay far below the iOS canvas area limit.
  while (dpr > 1 && cssW * cssH * dpr * dpr > 8e6) dpr -= 0.5;
  const pw = Math.round(cssW * dpr);
  const ph = Math.round(cssH * dpr);
  // Assigning width clears and reallocates, so only touch it on a real change.
  if (el.hud.width !== pw) el.hud.width = pw;
  if (el.hud.height !== ph) el.hud.height = ph;
  S.hud.cssW = cssW;
  S.hud.cssH = cssH;
  S.hud.dpr = dpr;
  const long = RES_STEPS[S.resStep];
  const wide = cssW / cssH > 1.15;
  const w = long;
  const h = wide ? Math.round((long * 3) / 4) : long;
  if (w !== S.w || h !== S.h) setWorkSize(w, h);
}

function requestLayout() {
  if (S.layoutQueued) return;
  S.layoutQueued = true;
  requestAnimationFrame(layoutStage);
}

// Boxes and labels of a picture that is no longer coming must not stay on the stage or in the test hook.
function clearHud() {
  pub.dets.length = 0;
  pub.labels.length = 0;
  if (!S.hudCtx) return;
  S.hudCtx.setTransform(1, 0, 0, 1, 0, 0);
  S.hudCtx.clearRect(0, 0, el.hud.width, el.hud.height);
}

function clearStage() {
  if (!S.viewCtx) return;
  S.viewCtx.fillStyle = `rgb(${PALETTES[S.palette].shadow.join(',')})`;
  S.viewCtx.fillRect(0, 0, el.view.width, el.view.height);
  // The reflection under the stage is a copy of the old picture too.
  if (S.spillCtx) {
    S.spillCtx.setTransform(1, 0, 0, 1, 0, 0);
    S.spillCtx.clearRect(0, 0, el.spill.width, el.spill.height);
  }
  clearHud();
}

// ---------------------------------------------------------------- HUD renderer

// One frame of box and label geometry, reused so the frame loop does not allocate for it.
const hudBoxes = Array.from({ length: MAX_DETS }, () => ({ x0: 0, y0: 0, x1: 0, y1: 0, a: 0, label: '', tw: 0, lx: 0, ly: 0 }));

function drawHud(now, count, dets, stats) {
  const g = S.hudCtx;
  const W = S.hud.cssW;
  const H = S.hud.cssH;
  const dpr = S.hud.dpr;
  if (!g || !W) return;
  const pal = PALETTES[S.palette];
  const ink = (a) => `rgba(${pal.hud}, ${a})`;
  const m = Math.min(W, H);
  const cx = W / 2;
  const cy = H / 2;

  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.setLineDash([]);
  g.lineCap = 'butt';

  // Calibration ticks sit just outside the spotlight rim the engine uses.
  const r0 = SPOT_RADIUS * m + Math.max(4, m * 0.012);
  g.lineWidth = 1;
  g.strokeStyle = ink(0.26);
  g.beginPath();
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36;
    const len = i % 18 === 0 ? 0 : i % 6 === 0 ? 6 : 2.5;
    if (!len) continue;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    g.moveTo(cx + ca * r0, cy + sa * r0);
    g.lineTo(cx + ca * (r0 + len), cy + sa * (r0 + len));
  }
  g.stroke();

  // Frame corners.
  const inset = 8.5;
  const arm = Math.max(12, m * 0.035);
  g.strokeStyle = ink(0.6);
  g.lineWidth = 1;
  g.beginPath();
  for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const px = sx ? W - inset : inset;
    const py = sy ? H - inset : inset;
    g.moveTo(px, py + (sy ? -arm : arm));
    g.lineTo(px, py);
    g.lineTo(px + (sx ? -arm : arm), py);
  }
  g.stroke();

  const small = clamp(Math.round(m / 50), 11, 13);
  const lh = small + 3;
  const tx = inset + 7;
  const ty = inset + 6;
  const fs = clamp(Math.round(m / 29), 13, 17);
  // Behind the boot card the disc and the shadow stay, text would ghost through it.
  const text = !S.booting;

  // Detections, geometry first: labels, size tags and corner readouts must keep out of each other's way.
  pub.labels.length = 0;
  g.font = `${fs}px ${MONO}`;
  for (let i = 0; i < count; i++) {
    const o = i * DET_STRIDE;
    const b = hudBoxes[i];
    const id = dets[o] | 0;
    let rec = S.seen.get(id);
    if (!rec) {
      rec = { first: now, last: now };
      S.seen.set(id, rec);
    }
    rec.last = now;

    // Lock-on: the box closes in on a new track over a quarter of a second.
    const k = S.reducedMotion ? 1 : clamp((now - rec.first) / 260, 0, 1);
    const ease = 1 - (1 - k) * (1 - k) * (1 - k);
    const grow = (1 - ease) * 18;
    b.a = 0.3 + 0.7 * ease;
    b.x0 = Math.round(dets[o + 2] * W - grow) + 0.5;
    b.y0 = Math.round(dets[o + 3] * H - grow) + 0.5;
    b.x1 = Math.round(dets[o + 4] * W + grow) + 0.5;
    b.y1 = Math.round(dets[o + 5] * H + grow) + 0.5;

    // The exhibit label, above the top-left corner.
    b.label = `hand (${fmtScore(dets[o + 1])})`;
    pub.labels.push(b.label);
    b.tw = g.measureText(b.label).width;
    b.lx = clamp(b.x0 - 0.5, 3, Math.max(3, W - b.tw - 12));
    b.ly = b.y0 - 8;
    if (b.ly < fs + 3) b.ly = b.y0 + fs + 5;
  }
  // True when the rectangle meets the label plate of any detection other than skip.
  const onLabel = (x, y, w, h, skip) => {
    for (let i = 0; i < count; i++) {
      const b = hudBoxes[i];
      if (i !== skip && x < b.lx + b.tw + 8 && b.lx - 1 < x + w && y < b.ly + 5 && b.ly - fs - 1 < y + h) return true;
    }
    return false;
  };

  for (let i = 0; i < count; i++) {
    const o = i * DET_STRIDE;
    const b = hudBoxes[i];
    const coasting = ((dets[o + 11] | 0) & 2) !== 0;
    // An unsure box (under 0.8) is drawn lighter: thinner line, no corner ticks. Its text stays readable.
    const weak = dets[o + 1] < 0.8;
    const line = b.a * (weak ? 0.8 : 1);
    const bw = b.x1 - b.x0;
    const bh = b.y1 - b.y0;

    // Dark underlay keeps the line readable on the lit disc, amber on amber needs a stronger one.
    if (coasting) g.setLineDash([6, 4]);
    g.lineWidth = weak ? 2.5 : 3;
    g.strokeStyle = `rgba(3, 8, 12, ${pal.under * b.a})`;
    g.strokeRect(b.x0, b.y0, bw, bh);
    g.lineWidth = weak ? 1 : 1.25;
    g.strokeStyle = ink(line);
    g.strokeRect(b.x0, b.y0, bw, bh);
    g.setLineDash([]);

    if (!weak) {
      const tick = Math.min(12, bw / 4, bh / 4);
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(b.x0, b.y0 + tick); g.lineTo(b.x0, b.y0); g.lineTo(b.x0 + tick, b.y0);
      g.moveTo(b.x1 - tick, b.y0); g.lineTo(b.x1, b.y0); g.lineTo(b.x1, b.y0 + tick);
      g.moveTo(b.x1, b.y1 - tick); g.lineTo(b.x1, b.y1); g.lineTo(b.x1 - tick, b.y1);
      g.moveTo(b.x0 + tick, b.y1); g.lineTo(b.x0, b.y1); g.lineTo(b.x0, b.y1 - tick);
      g.stroke();
    }

    // Palm centre from the engine.
    const px = dets[o + 8] * W;
    const py = dets[o + 9] * H;
    g.lineWidth = 1;
    g.strokeStyle = ink(0.75 * line);
    g.beginPath();
    g.moveTo(px - 5, py); g.lineTo(px + 5, py);
    g.moveTo(px, py - 5); g.lineTo(px, py + 5);
    g.stroke();

    if (!text) continue;
    g.font = `${fs}px ${MONO}`;
    g.fillStyle = `rgba(3, 8, 12, ${0.78 * b.a})`;
    g.fillRect(b.lx - 1, b.ly - fs - 1, b.tw + 9, fs + 6);
    g.fillStyle = ink(b.a * (weak ? 0.85 : 1));
    g.fillText(b.label, b.lx + 3.5, b.ly);

    // Track id and box size in working pixels, under the box when there is room and no other label sits there.
    if (bw > 96 && b.y1 + small + 12 < H) {
      const meta = `T${String(dets[o] | 0).padStart(2, '0')} ${Math.round((dets[o + 4] - dets[o + 2]) * S.w)}×${Math.round((dets[o + 5] - dets[o + 3]) * S.h)}`;
      g.font = `${small}px ${MONO}`;
      const mw = g.measureText(meta).width;
      if (!onLabel(b.x0 - 1, b.y1 + 4, mw + 8, small + 6, i)) {
        g.fillStyle = `rgba(3, 8, 12, ${0.72 * b.a})`;
        g.fillRect(b.x0 - 1, b.y1 + 4, mw + 8, small + 6);
        g.fillStyle = ink(0.85 * b.a);
        g.fillText(meta, b.x0 + 3, b.y1 + small + 6);
      }
    }
  }

  if (S.seen.size > count) {
    for (const [id, rec] of S.seen) if (now - rec.last > 1200) S.seen.delete(id);
  }
  if (!text) return;

  // Corner readouts, all from live engine values. A line gives way when a detection label lands on it.
  g.font = `${small}px ${MONO}`;
  g.textBaseline = 'alphabetic';
  const readout = (str, right, y, pad) => {
    const w = g.measureText(str).width + pad;
    if (onLabel(right ? W - tx - w : tx, y - small, w, small + 3, -1)) return false;
    g.fillStyle = ink(0.82);
    g.textAlign = right ? 'right' : 'left';
    g.fillText(str, right ? W - tx : tx + pad, y);
    return true;
  };
  const top = ty + small - 1;
  const live = S.mode === 'camera';
  if (readout(live ? (cam.facing === 'user' ? 'CAM FRONT' : 'CAM REAR') : W < 360 ? 'SIM' : 'SIMULATION', false, top, 11)) {
    const dotOn = !live || S.reducedMotion || Math.floor(now / 600) % 2 === 0;
    g.beginPath();
    g.arc(tx + 3, ty + small - 4.5, 3, 0, Math.PI * 2);
    if (live) {
      g.fillStyle = `rgba(${pal.sign}, ${dotOn ? 1 : 0.25})`;
      g.fill();
    } else {
      g.strokeStyle = ink(0.8);
      g.lineWidth = 1;
      g.stroke();
    }
  }
  readout(`${S.w}×${S.h}`, false, top + lh, 0);
  readout(`${S.shown.fps ? S.shown.fps.toFixed(0) : '--'} FPS`, true, top, 0);
  readout(`${S.shown.ms.toFixed(1)} MS`, true, top + lh, 0);
  readout(`THR ${stats[1].toFixed(2)}`, false, H - ty - lh - 1, 0);
  readout(`CON ${stats[2].toFixed(2)}`, false, H - ty - 1, 0);
  readout(`SHADOW ${(stats[3] * 100).toFixed(0)}%`, true, H - ty - lh - 1, 0);
  readout(`BLOBS ${stats[5] | 0}`, true, H - ty - 1, 0);
  g.textAlign = 'left';
}

// ---------------------------------------------------------------- frame loop

// Focus moves for keyboard and screen reader users, the page must not scroll under everyone else.
function focusQuiet(node) {
  try {
    node.focus({ preventScroll: true });
  } catch (err) {
    // focus is a courtesy
  }
}

function fault(err) {
  if (S.fault) return;
  S.fault = true;
  cancelAnimationFrame(S.simRaf);
  cam.loopGen++;
  const text = err && err.message ? err.message : String(err);
  pub.error = text;
  // Plain words first. The raw message stays on screen under them: a phone has no console to read it from.
  el.faultText.textContent = 'The picture loop stopped. Press Restart.';
  el.faultDetail.textContent = text;
  el.fault.hidden = false;
  el.btnCopy.disabled = true;
  if (!S.booting) focusQuiet(el.btnRestart);
  forceStatus();
  console.error('UMBRA fault', err);
}

// A thrown error must surface as a visible fault, never a frozen stage.
function guard(fn) {
  if (S.fault) return;
  try {
    fn();
  } catch (err) {
    fault(err);
  }
}

function restartUnit() {
  const held = document.activeElement === el.btnRestart;
  el.fault.hidden = true;
  pub.error = null;
  try {
    acquireContexts(true);
    S.fault = false;
    el.btnCopy.disabled = false;
    S.w = 0;
    S.h = 0;
    S.workFails = 0;
    resetEngine();
    layoutStage();
    if (cam.wanted) startCamera(cam.facing, 'resume');
    else enterSim();
    // The button that held the focus is hidden again.
    if (held) focusQuiet(el.btnCopy);
  } catch (err) {
    S.fault = false;
    fault(err);
  }
}

function present() {
  const x = S.x;
  const outPtr = x.umbra_output_ptr();
  if (!S.outImage || outPtr !== S.outPtr || S.outImage.width !== S.w || S.outImage.height !== S.h) {
    S.outPtr = outPtr;
    S.outImage = new ImageData(new Uint8ClampedArray(S.buf, outPtr, S.w * S.h * 4), S.w, S.h);
  }
  S.viewCtx.putImageData(S.outImage, 0, 0);
  // Tiny mirrored copy of the lower stage, stretched by CSS into a soft reflection.
  const sp = S.spillCtx;
  if (sp) {
    const sw = el.spill.width;
    const sh = el.spill.height;
    sp.setTransform(1, 0, 0, -1, 0, sh);
    sp.drawImage(el.view, 0, S.h * 0.5, S.w, S.h * 0.5, 0, 0, sw, sh);
  }
}

function trackPerf(now, ms, busy) {
  perf.frames++;
  const dt = Math.min(now - perf.at, 500);
  perf.at = now;
  // The first frames pay for compilation and say nothing about steady cost.
  if (perf.frames > WARMUP_FRAMES) {
    perf.total += ms;
    perf.counted++;
    perf.ema = perf.ema ? perf.ema + (ms - perf.ema) * 0.1 : ms;
  }
  if (!perf.winStart) {
    perf.winStart = now;
    perf.winFrames = 0;
  }
  perf.winFrames++;
  const span = now - perf.winStart;
  if (span >= 500) {
    perf.fps = ((perf.winFrames - 1) * 1000) / span;
    perf.winStart = now;
    perf.winFrames = 1;
  }
  // Step down on measured cost, never on fps: Low Power Mode caps fps by design.
  const cost = perf.ema || ms;
  if (now < perf.quietUntil) {
    // The first two seconds after a size change, a camera start or a return to the page pay one-off costs and are not judged.
  } else if (cost > SLOW_MS) {
    // A crawl (no JIT, about 2 fps) cannot wait three seconds per step, it goes straight to the smallest size.
    const crawl = cost > 100;
    perf.fast = 0;
    // Three or more scored shapes cost the same at every size, a smaller picture would not win that time back.
    if (!busy || crawl) perf.slow += dt;
    if (perf.slow >= (crawl ? 1500 : SLOW_HOLD_MS) && S.resStep < RES_STEPS.length - 1) {
      S.resStep = crawl ? RES_STEPS.length - 1 : S.resStep + 1;
      // Slow again right after a step up: wait twice as long before the next try, and stop after three.
      if (now - perf.upAt < 20000) {
        perf.upWait *= 2;
        perf.bounces++;
      }
      perf.slow = 0;
      perf.ema = 0;
      requestLayout();
      toast(`Working size lowered to ${RES_STEPS[S.resStep]} to keep up.`);
    }
  } else {
    perf.slow = 0;
    // The way back up: a long calm spell well under the limit, one size at a time and without a toast.
    if (S.resStep > 0 && perf.ema > 0 && perf.ema < FAST_MS && perf.bounces < 3) perf.fast += dt;
    else perf.fast = 0;
    if (perf.fast >= perf.upWait) {
      S.resStep--;
      perf.fast = 0;
      perf.ema = 0;
      perf.upAt = now;
      requestLayout();
    }
  }
  if (now - S.shown.at > 250) {
    S.shown.at = now;
    S.shown.fps = perf.fps;
    S.shown.ms = perf.ema || ms;
    if (S.debug) renderDebug();
  }
}

function publish(count, dets, stats, ms) {
  const list = pub.dets;
  list.length = count;
  for (let i = 0; i < count; i++) {
    const o = i * DET_STRIDE;
    const d = Array.prototype.slice.call(dets, o, o + DET_STRIDE);
    d.id = d[0] | 0;
    d.score = d[1];
    d.box = [d[2], d[3], d[4], d[5]];
    d.raw = d[6];
    d.age = d[7] | 0;
    d.flags = d[11] | 0;
    d.label = pub.labels[i];
    list[i] = d;
  }
  if (pub.stats.length !== STATS_LEN) pub.stats = new Array(STATS_LEN).fill(0);
  for (let i = 0; i < STATS_LEN; i++) pub.stats[i] = stats[i];
  pub.mode = S.mode;
  pub.status = stats[0] | 0;
  pub.ms = perf.ema || ms;
  pub.msAvg = perf.counted ? perf.total / perf.counted : ms;
  pub.fps = perf.fps;
  pub.frames = perf.frames;
}

// Runs the engine on whatever is in the input buffer, then draws everything in the same callback.
function runFrame(t, t0, now) {
  const x = S.x;
  const count = x.umbra_process(t);
  if (x.memory.buffer !== S.buf) adoptBuffer();
  present();
  const stats = f32View(S.slots.stats, x.umbra_stats_ptr(), STATS_LEN);
  const dets = f32View(S.slots.dets, x.umbra_dets_ptr(), MAX_DETS * DET_STRIDE);
  const n = Math.min(count, MAX_DETS);
  drawHud(now, n, dets, stats);
  const ms = performance.now() - t0;
  publish(n, dets, stats, ms);
  trackPerf(now, ms, stats[6] >= 3);
  const status = stats[0] | 0;
  tickStatus(now, status, stats[12] | 0);
  // Every frame, so the large number never disagrees with the label drawn in the same frame.
  renderScore();
  tickPanel(now, stats);
  if (status === ST.HAND) {
    if (now - S.lastHandAt > 700 && now - S.lastChimeAt > 1500) {
      S.lastChimeAt = now;
      chime();
    }
    S.lastHandAt = now;
  }
}

// Scrolled out of view, the engine only keeps its tracks warm: the gap between frames in ms, 0 for full rate.
function idleGap() {
  if (S.vis.stage) return 0;
  return S.vis.status || S.vis.crop ? 110 : 480;
}

function simTick(now) {
  if (S.mode !== 'sim' || S.fault) return;
  S.simRaf = requestAnimationFrame(simTick);
  const dt = now - S.simLast;
  if (dt < Math.max(SIM_FRAME_MS, idleGap())) return;
  S.simLast = now;
  // The clock only advances while frames are drawn, so a hidden tab resumes where it stopped.
  S.simT += Math.min(dt, 100);
  guard(() => {
    if (!S.w) return;
    const t0 = performance.now();
    S.x.umbra_demo_frame(S.w, S.h, S.simT);
    if (S.x.memory.buffer !== S.buf) adoptBuffer();
    runFrame(S.simT, t0, now);
  });
}

function enterSim() {
  cam.loopGen++;
  S.mode = 'sim';
  pub.mode = 'sim';
  pub.facing = null;
  if (S.x && !S.fault) {
    resetEngine();
    S.simT = 0;
    S.simLast = 0;
    cancelAnimationFrame(S.simRaf);
    S.simRaf = requestAnimationFrame(simTick);
  }
  reflectControls();
  forceStatus();
}

// A fingerprint of about 2000 pixels spread over the frame, enough to tell a new picture from a repeat.
function frameSum(data) {
  const step = (Math.floor(data.length / 4 / 2039) || 1) * 4;
  let h = 2166136261;
  for (let i = 0; i < data.length; i += step) {
    h = Math.imul(h ^ ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]), 16777619);
  }
  return h;
}

function cameraFrame(now, viaRvfc) {
  const video = el.video;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  // Size comes from the element at draw time, track settings lag behind rotation on iOS.
  if (!vw || !vh || !S.w) return;
  const t0 = performance.now();
  const gap = idleGap();
  if (gap && cam.firstFrame && t0 - cam.ranAt < gap) {
    if (viaRvfc || !cam.recover) cam.lastFrameAt = t0;
    return;
  }
  cam.ranAt = t0;
  const w = S.w;
  const h = S.h;
  const scale = Math.max(w / vw, h / vh);
  const sw = w / scale;
  const sh = h / scale;
  let img;
  try {
    const g = S.workCtx;
    if (cam.mirror) g.setTransform(-1, 0, 0, 1, w, 0);
    else g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
    img = g.getImageData(0, 0, w, h);
  } catch (err) {
    // One bad draw can be a frame in transition, repeated ones mean the canvas is dead.
    if (++S.workFails > 5) throw err;
    makeWorkCanvas();
    return;
  }
  S.workFails = 0;
  const x = S.x;
  const inPtr = x.umbra_input_ptr(w, h);
  if (x.memory.buffer !== S.buf) adoptBuffer();
  S.u8.set(img.data, inPtr);
  const sum = frameSum(img.data);
  const changed = sum !== cam.sum;
  cam.sum = sum;
  if (changed) cam.changedAt = t0;
  // A video frame callback is proof of a new frame. A display tick is not, there only a changed picture counts.
  const fresh = viaRvfc || changed;
  if (fresh || !cam.recover) cam.lastFrameAt = t0;
  // One frame after a recovery step proves little: the ladder starts over only once frames flow again.
  if (fresh && ++cam.fresh >= 30) cam.recover = 0;
  if (!cam.firstFrame) {
    cam.firstFrame = true;
    forceStatus();
  }
  // Frames from a playing, unmuted feed mean the cover has nothing left to ask for.
  if (!el.resume.hidden && !video.paused && cam.track && !cam.track.muted) hideResume();
  runFrame(t0, t0, now);
}

// Each arm starts a new generation so a callback left over from a replaced stream stops itself.
function armCameraLoop() {
  const video = el.video;
  const gen = ++cam.loopGen;
  const alive = () => gen === cam.loopGen && S.mode === 'camera';
  const hasRvfc = typeof video.requestVideoFrameCallback === 'function';
  if (!hasRvfc) cam.useRaf = true;
  if (hasRvfc) {
    let lastTick = -1;
    let heard = false;
    let run = 0;
    let runStart = 0;
    const onFrame = (now, meta) => {
      if (!alive()) return;
      video.requestVideoFrameCallback(onFrame);
      heard = true;
      const tick = meta && typeof meta.presentedFrames === 'number' ? meta.presentedFrames : null;
      if (tick !== null && tick === lastTick) return;
      lastTick = tick;
      if (!cam.useRaf) {
        guard(() => cameraFrame(now, true));
        return;
      }
      // On the fallback this callback only listens: 20 callbacks inside two seconds hand the loop back to it.
      if (now - runStart > 2000) {
        run = 0;
        runStart = now;
      }
      if (++run >= 20) cam.useRaf = false;
    };
    video.requestVideoFrameCallback(onFrame);
    // Some builds have the callback and never call it. A ready, playing video that stays silent goes to the fallback at once.
    let hits = 0;
    const probe = () => {
      if (!alive() || cam.useRaf || cam.firstFrame || heard) return;
      const ready = !document.hidden && !video.paused && video.readyState >= 2 && video.videoWidth > 0 && cam.track && !cam.track.muted;
      hits = ready ? hits + 1 : 0;
      if (hits >= 2) {
        cam.useRaf = true;
        armCameraLoop();
        return;
      }
      setTimeout(probe, 400);
    };
    if (!cam.useRaf) setTimeout(probe, 400);
  }
  if (cam.useRaf) {
    let last = -1e9;
    const onRaf = (now) => {
      if (!alive() || !cam.useRaf) return;
      requestAnimationFrame(onRaf);
      // A paused or muted feed has no new picture, staying quiet lets the watchdog and the covers act.
      if (video.paused || (cam.track && cam.track.muted)) return;
      // Display ticks are not camera frames (currentTime follows the clock in WebKit), so hold the camera rate.
      if (now - last < CAM_FRAME_MS) return;
      last = now;
      guard(() => cameraFrame(now, false));
    };
    requestAnimationFrame(onRaf);
  }
}

// ---------------------------------------------------------------- camera

const cam = {
  stream: null,
  track: null,
  facing: 'environment',
  mirror: false,
  wanted: false,
  pending: false,
  seq: 0,
  firstFrame: false,
  attachedAt: 0,
  lastFrameAt: 0,
  ranAt: 0,
  fresh: 0,
  sum: -1,
  changedAt: 0,
  stillAt: -1e9,
  mutedAt: 0,
  recover: 0,
  loopGen: 0,
  useRaf: false,
  watchdog: 0,
  mutedTimer: 0,
  restarts: [],
  wake: null,
  wakeWanted: false,
  wakeRetry: false,
  wakeBusy: false,
};

function cameraConstraints(facing) {
  // Landscape numbers in every orientation: Safari picks the sensor preset and rotates the frames itself.
  return {
    audio: false,
    video: {
      facingMode: { ideal: facing },
      // The engine works on 480 pixels at most, a larger preset only makes every frame dearer to draw.
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30 },
    },
  };
}

function stopTracks(stream) {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch (err) {
      // already stopped
    }
  }
}

// Old tracks must stop and the element must be emptied before the next getUserMedia on iOS.
function releaseStream() {
  clearTimeout(cam.mutedTimer);
  if (cam.track) {
    cam.track.removeEventListener('mute', onTrackMute);
    cam.track.removeEventListener('unmute', onTrackUnmute);
    cam.track.removeEventListener('ended', onTrackEnded);
  }
  if (cam.stream) stopTracks(cam.stream);
  cam.stream = null;
  cam.track = null;
  cam.firstFrame = false;
  if (el.video.srcObject) el.video.srcObject = null;
}

function playVideo() {
  const video = el.video;
  let p;
  try {
    p = video.play();
  } catch (err) {
    return;
  }
  if (!p || typeof p.catch !== 'function') return;
  const seq = cam.seq;
  p.catch((err) => {
    if (seq !== cam.seq || S.mode !== 'camera') return;
    // Low Power Mode rejects scripted play, a tap fixes it.
    if (err && err.name === 'NotAllowedError') {
      showResume('The camera feed needs a tap to start.');
    } else {
      setTimeout(() => {
        if (seq === cam.seq && S.mode === 'camera' && video.paused && !document.hidden) showResume('The camera feed is paused.');
      }, 400);
    }
  });
}

function attachStream(stream, facing) {
  const video = el.video;
  const track = stream.getVideoTracks()[0];
  cam.stream = stream;
  cam.track = track;
  cam.facing = facing;
  let reported = '';
  try {
    reported = (track.getSettings && track.getSettings().facingMode) || '';
  } catch (err) {
    reported = '';
  }
  // Safari delivers front camera frames unmirrored.
  cam.mirror = (reported || facing) === 'user';
  track.addEventListener('mute', onTrackMute);
  track.addEventListener('unmute', onTrackUnmute);
  track.addEventListener('ended', onTrackEnded);
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  cam.firstFrame = false;
  cam.attachedAt = performance.now();
  cam.lastFrameAt = 0;
  cam.fresh = 0;
  cam.sum = -1;
  cam.changedAt = cam.attachedAt;
  cam.mutedAt = 0;
  perf.quietUntil = cam.attachedAt + 2000;
  cancelAnimationFrame(S.simRaf);
  S.mode = 'camera';
  pub.mode = 'camera';
  pub.facing = facing;
  resetEngine();
  // Until the first camera frame nothing has been read: the last reading of the old picture must not stand in.
  pub.status = ST.BOOT;
  clearStage();
  playVideo();
  armCameraLoop();
  if (!cam.watchdog) cam.watchdog = setInterval(watchdog, 1000);
  hideNotice();
  hideResume();
  reflectControls();
  forceStatus();
  leaveBoot();
}

async function startCamera(facing, why) {
  const seq = ++cam.seq;
  cam.wanted = true;
  // A start the person asked for begins a fresh recovery ladder, the watchdog's own restart continues its climb.
  if (why !== 'stall') cam.recover = 0;
  hideNotice();
  hideResume();
  const md = navigator.mediaDevices;
  if (!window.isSecureContext || !md || typeof md.getUserMedia !== 'function') {
    cameraFailed(window.isSecureContext ? 'nomedia' : 'insecure', why);
    return false;
  }
  releaseStream();
  cam.pending = true;
  reflectControls();
  if (S.mode === 'camera') forceStatus();
  requestWake();
  // In-app browsers can leave this promise hanging with no prompt at all.
  const slow = setTimeout(() => {
    if (seq !== cam.seq || !cam.pending) return;
    if (S.booting) setBootState(CAMERA_COPY.waiting, false);
    else showNotice(CAMERA_COPY.waiting, 'Stay in simulation', cancelCamera);
  }, 10000);
  let stream = null;
  let error = null;
  let askedAt = performance.now();
  try {
    stream = await md.getUserMedia(cameraConstraints(facing));
  } catch (err) {
    error = err;
    if (err && err.name === 'OverconstrainedError') {
      askedAt = performance.now();
      try {
        stream = await md.getUserMedia({ audio: false, video: { facingMode: { ideal: facing } } });
      } catch (err2) {
        error = err2;
      }
    }
  }
  clearTimeout(slow);
  // err.name, not instanceof: OverconstrainedError was not a DOMException before Safari 27.
  let reason = (error && error.name) || 'unknown';
  // Nobody answers a prompt this fast: the refusal came from a setting, so Retry and Allow would be the wrong advice.
  if (reason === 'NotAllowedError' && performance.now() - askedAt < 800) reason = 'blocked';
  if (!stream && reason === 'OverconstrainedError' && seq === cam.seq) {
    // WebKit answers a request on a device with no camera at all with this error.
    try {
      const devices = await md.enumerateDevices();
      if (!devices.some((d) => d.kind === 'videoinput')) reason = 'NotFoundError';
    } catch (err) {
      // keep the reason the browser gave
    }
  }
  if (seq !== cam.seq) {
    if (stream) stopTracks(stream);
    return false;
  }
  cam.pending = false;
  if (!stream || !stream.getVideoTracks().length) {
    if (stream) stopTracks(stream);
    cameraFailed(reason, why);
    return false;
  }
  attachStream(stream, facing);
  return true;
}

function cameraFailed(reason, why) {
  cam.pending = false;
  cam.wanted = false;
  releaseStream();
  releaseWake();
  let text = CAMERA_COPY[reason] || CAMERA_COPY.unknown;
  const standalone = navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  // The blocked text names Safari already.
  if (standalone && reason !== 'insecure' && reason !== 'blocked') text += ' Home Screen apps can fail here, try the page in Safari.';
  enterSim();
  showNotice(text, why === 'resume' || why === 'stall' ? 'Resume camera' : 'Retry camera', () => startCamera(cam.facing, 'retry'));
  leaveBoot();
}

function cancelCamera() {
  cam.seq++;
  cam.pending = false;
  cam.wanted = false;
  releaseStream();
  releaseWake();
  hideNotice();
  hideResume();
  if (S.mode !== 'sim') enterSim();
  else reflectControls();
}

function restartCamera() {
  if (cam.pending || !cam.wanted) return;
  const now = performance.now();
  cam.restarts = cam.restarts.filter((t) => now - t < 30000);
  // A camera that keeps dying is handed back to the person instead of looping.
  if (cam.restarts.length >= 3) {
    cameraFailed('stalled', 'resume');
    return;
  }
  cam.restarts.push(now);
  startCamera(cam.facing, 'stall');
}

async function flipCamera() {
  if (cam.pending || S.mode !== 'camera') return;
  const prev = cam.facing;
  const next = prev === 'user' ? 'environment' : 'user';
  const ok = await startCamera(next, 'flip');
  if (!ok) cam.facing = prev;
}

function onTrackMute() {
  if (this !== cam.track) return;
  cam.mutedAt = performance.now();
  clearHud();
  forceStatus();
}

function onTrackUnmute() {
  if (this !== cam.track) return;
  hideResume();
  cam.attachedAt = performance.now();
  if (el.video.paused) playVideo();
  armCameraLoop();
  forceStatus();
}

function onTrackEnded() {
  if (this !== cam.track) return;
  // A hidden page cannot reopen the camera, the return path handles it.
  if (!document.hidden) restartCamera();
}

function reattachVideo(forceRaf) {
  const video = el.video;
  const stream = cam.stream;
  const seq = cam.seq;
  if (forceRaf) cam.useRaf = true;
  video.srcObject = null;
  setTimeout(() => {
    if (seq !== cam.seq || cam.stream !== stream || !stream || S.mode !== 'camera') return;
    video.srcObject = stream;
    playVideo();
    armCameraLoop();
  }, 100);
}

function recoverFeed() {
  const step = cam.recover++;
  cam.fresh = 0;
  cam.attachedAt = performance.now();
  if (step === 0 && !cam.firstFrame) {
    playVideo();
    armCameraLoop();
  } else if (step <= 1) {
    reattachVideo(false);
  } else if (step === 2) {
    reattachVideo(true);
  } else if (step === 3) {
    restartCamera();
  } else {
    cameraFailed('stalled', 'resume');
  }
}

// Runs on a timer, not from the frame chain: the bug it covers is the frame chain going quiet.
function watchdog() {
  if (S.mode !== 'camera' || document.hidden || cam.pending || S.fault) return;
  const track = cam.track;
  if (!track) return;
  if (track.readyState === 'ended') {
    restartCamera();
    return;
  }
  const now = performance.now();
  if (track.muted) {
    // The pause may be the person's own choice in Safari, so no restart: after a while the way back is one tap.
    if (el.resume.hidden && now - Math.max(cam.mutedAt, cam.attachedAt) > 4000) showResume('The camera is paused. Tap to resume.');
    return;
  }
  if (el.video.paused) playVideo();
  // While the resume cover is up the feed waits for a tap, escalating would only throw the stream away.
  if (!el.resume.hidden) return;
  // On display ticks a frozen feed still draws: an unchanging picture gets one fresh attach a minute, which only a live feed survives.
  if (cam.useRaf && cam.firstFrame && !cam.recover && now - Math.max(cam.changedAt, cam.attachedAt) > 4000 && now - cam.stillAt > 60000) {
    cam.stillAt = now;
    cam.attachedAt = now;
    reattachVideo(false);
    return;
  }
  if (now - Math.max(cam.lastFrameAt, cam.attachedAt) <= (cam.firstFrame ? 2000 : 3000)) return;
  // The boxes of the last picture are not a reading of this moment.
  if (cam.firstFrame && S.status.shown !== ST.LINK) {
    clearHud();
    forceStatus();
  }
  recoverFeed();
}

function requestWake() {
  cam.wakeWanted = true;
  // One request at a time: a second sentinel would replace the first, which then could never be released.
  if (!('wakeLock' in navigator) || cam.wake || cam.wakeBusy || document.hidden) return;
  let p;
  try {
    p = navigator.wakeLock.request('screen');
  } catch (err) {
    cam.wakeRetry = true;
    return;
  }
  cam.wakeBusy = true;
  p.then((sentinel) => {
    cam.wakeBusy = false;
    if (!cam.wakeWanted || cam.wake) {
      sentinel.release().catch(() => {});
      return;
    }
    cam.wake = sentinel;
    cam.wakeRetry = false;
    sentinel.addEventListener('release', () => {
      if (cam.wake === sentinel) cam.wake = null;
    });
  }, () => {
    cam.wakeBusy = false;
    // Safari 16.4 to 16.6 rejects the re-request after a return, the next tap retries.
    cam.wakeRetry = true;
  });
}

function releaseWake() {
  cam.wakeWanted = false;
  cam.wakeRetry = false;
  const sentinel = cam.wake;
  cam.wake = null;
  if (sentinel) sentinel.release().catch(() => {});
}

// ---------------------------------------------------------------- status line, notices, toasts

function currentStatus(engineStatus) {
  if (S.fault) return ST.FAULT;
  if (S.mode === 'camera') {
    // The cover asks for a tap, the line under the picture has to ask for the same thing.
    if (!el.resume.hidden) return ST.TAP;
    if (cam.track && cam.track.muted) return ST.PAUSED;
    // Two seconds without a picture is not a reading, and a recovery is over only when frames flow again.
    if (!cam.firstFrame || cam.recover || performance.now() - cam.lastFrameAt > 2000) return ST.LINK;
  }
  return engineStatus;
}

function renderStatus(code, engineHint = 0) {
  const copy = HINT_COPY[engineHint] || STATUS_COPY[code] || STATUS_COPY[ST.BOOT];
  const sim = S.mode === 'sim';
  const hint = sim && code >= ST.NO_LIGHT && code <= ST.OVERLOAD ? SIM_HINT : copy[1];
  S.status.shown = code;
  S.status.hint = engineHint;
  el.status.dataset.state = String(code);
  el.statusSrc.textContent = sim ? 'SIM' : 'CAM';
  el.statusCode.textContent = copy[0];
  el.statusMsg.textContent = hint;
  el.statusGlyph.textContent = code === ST.HAND ? '手' : '影';
  renderScore();
}

// A change must hold for a moment before it is shown, except a hand, which shows at once.
function tickStatus(now, engineStatus, engineHint = 0) {
  const code = currentStatus(engineStatus);
  // A hint only goes with the camera status it explains.
  const hinted = S.mode === 'camera' && code === engineStatus && (code === ST.CLEAR || code === ST.UNKNOWN || code === ST.OVERLOAD);
  const hint = hinted && HINT_COPY[engineHint] ? engineHint : 0;
  const key = code + 16 * hint;
  const st = S.status;
  if (code === st.shown && hint === st.hint) {
    st.pending = -1;
    return;
  }
  if (key !== st.pending) {
    st.pending = key;
    st.since = now;
  }
  if (code === ST.HAND || st.shown < 0 || now - st.since > 280) renderStatus(code, hint);
}

// The large number beside the status: the best reported track, or the best candidate when none is reported.
function renderScore() {
  const shown = S.status.shown;
  let text = '-.--';
  if (shown === ST.HAND) {
    let best = -1;
    for (const d of pub.dets) if (d.score > best) best = d.score;
    if (best >= 0) text = fmtScore(best);
  } else if (shown >= ST.CLEAR && shown <= ST.OVERLOAD && pub.stats[11] > 0.5) {
    // No hand reported: show how close the best candidate came.
    text = fmtScore(pub.stats[10]);
  }
  // Called every frame, the page is only touched when the digits change.
  if (text === S.shown.score) return;
  S.shown.score = text;
  el.statusScore.textContent = text;
}

function forceStatus() {
  S.status.pending = -1;
  renderStatus(currentStatus(Math.max(pub.status, 0)));
}

// One live region that is always rendered: text put into a node that is hidden at that moment is not spoken.
function say(text) {
  el.say.textContent = text;
}

let noticeAction = null;

function showNotice(text, label, action) {
  el.noticeText.textContent = text;
  el.btnNotice.textContent = label;
  noticeAction = action;
  el.notice.hidden = false;
  say(text);
}

function hideNotice() {
  el.notice.hidden = true;
  noticeAction = null;
  say('');
}

function showResume(text) {
  el.resumeText.textContent = text;
  if (!el.resume.hidden) return;
  el.resume.hidden = false;
  // The cover hides the picture, so its boxes go, and the status line has to agree with the cover.
  clearHud();
  forceStatus();
}

function hideResume() {
  if (el.resume.hidden) return;
  el.resume.hidden = true;
  if (S.mode === 'camera') forceStatus();
}

let toastTimer = 0;

function toast(text, ms) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, ms || 3200);
}

function renderDebug() {
  const s = pub.stats;
  const lines = [
    `mode ${S.mode}  size ${S.w}x${S.h}  dpr ${S.hud.dpr}  hud ${el.hud.width}x${el.hud.height}`,
    `fps ${perf.fps.toFixed(1)}  ms ${perf.ema.toFixed(2)}  avg ${pub.msAvg.toFixed(2)}  frames ${perf.frames}`,
    `status ${s[0]}  thr ${num(s[1])}  contrast ${num(s[2])}  shadow ${num(s[3])}  light ${num(s[4])}`,
    `blobs ${s[5]}  scored ${s[6]}  grid ${s[7]}x${s[8]}  best ${num(s[10])}  crop ${s[11]}`,
    `video ${el.video.videoWidth}x${el.video.videoHeight}  facing ${cam.facing}  mirror ${cam.mirror}  raf ${cam.useRaf}  mem ${(S.buf.byteLength / 1048576).toFixed(1)}MB`,
  ];
  for (const d of pub.dets) lines.push(`det ${d.id}  ${d.label}  raw ${num(d.raw)}  age ${d.age}  box ${d.box.map(num).join(' ')}  flags ${d.flags}`);
  el.debug.textContent = lines.join('\n');
}

function num(v) {
  return typeof v === 'number' ? v.toFixed(3) : String(v);
}

// ---------------------------------------------------------------- training panel

const panel = {
  lut: null,
  tile: null,
  thumbCtx: null,
  cropCtx: null,
  cropImage: null,
  seeds: [],
  nextSeed: 100,
  visible: true,
  lastCropAt: 0,
  timer: 0,
};

// Thumbnails arrive as grey levels, the lookup tints them with the stage colours.
function buildLut() {
  const p = PALETTES[S.palette];
  const lut = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) {
    const lo = v < 128 ? p.shadow : p.surround;
    const hi = v < 128 ? p.surround : p.lit;
    const k = v < 128 ? v / 128 : (v - 128) / 127;
    for (let c = 0; c < 3; c++) lut[v * 3 + c] = Math.round(lo[c] + (hi[c] - lo[c]) * k);
  }
  panel.lut = lut;
}

function tint(src, dst, count) {
  const lut = panel.lut;
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    const v = src[i] * 3;
    dst[o] = lut[v];
    dst[o + 1] = lut[v + 1];
    dst[o + 2] = lut[v + 2];
    dst[o + 3] = 255;
  }
}

function drawSample(ctx, kind, seed, dx, dy) {
  const ptr = S.x.umbra_sample_ptr(kind, seed, THUMB);
  adoptBuffer();
  if (!panel.tile) panel.tile = new ImageData(THUMB, THUMB);
  tint(S.u8.subarray(ptr, ptr + THUMB * THUMB), panel.tile.data, THUMB * THUMB);
  ctx.putImageData(panel.tile, dx, dy);
  // Hairline so neighbouring tiles read as separate pictures.
  ctx.strokeStyle = PALETTES[S.palette].bg;
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, THUMB, THUMB);
}

function renderThumbs() {
  const ctx = panel.thumbCtx;
  for (let i = 0; i < panel.seeds.length; i++) {
    drawSample(ctx, 0, panel.seeds[i], (i % THUMB_COLS) * THUMB, Math.floor(i / THUMB_COLS) * THUMB);
  }
  for (const c of el.panel.querySelectorAll('.ex canvas')) {
    drawSample(c.getContext('2d'), Number(c.dataset.kind), Number(c.dataset.seed), 0, 0);
  }
}

// One tile is redrawn now and then, the set of possible poses has no end.
function cycleThumb() {
  if (S.reducedMotion || document.hidden || !panel.visible || S.fault || S.booting) return;
  const i = Math.floor(Math.random() * panel.seeds.length);
  panel.seeds[i] = panel.nextSeed++;
  drawSample(panel.thumbCtx, 0, panel.seeds[i], (i % THUMB_COLS) * THUMB, Math.floor(i / THUMB_COLS) * THUMB);
}

function fillModelInfo() {
  const info = new Float32Array(S.buf, S.x.umbra_model_info_ptr(), INFO_LEN);
  const int = (v) => Math.round(v).toLocaleString('en-US');
  const pct = (v) => `${(v * 100).toFixed(1)}%`;
  const [, params, hands, others, synth, real, , recall, fpr] = info;

  el.standIn.hidden = params > 0;

  const counts = [];
  if (hands > 0) {
    const parts = [];
    if (synth > 0) parts.push(`${int(synth)} drawn in code`);
    if (real > 0) parts.push(`${int(real)} traced from pictures of hands`);
    counts.push(`${int(hands)} hand shadows${parts.length ? ` (${parts.join(', ')})` : ''}`);
  }
  if (others > 0) counts.push(`${int(others)} shapes that are not hands`);
  el.capCounts.hidden = counts.length === 0;
  el.capCounts.textContent = counts.length ? `The training set holds ${counts.join(' and ')}.` : '';

  // Two plain rates. The balanced score in slot 6 is their mean, printing it beside them read as a third result.
  const scores = [];
  if (recall > 0) scores.push(`found ${pct(recall)} of the hands`);
  if (fpr > 0) scores.push(`called ${pct(fpr)} of other shapes a hand`);
  el.capScores.hidden = scores.length === 0;
  el.capScores.textContent = scores.length ? `In tests on pictures it had never seen, it ${scores.join(' and ')}.` : '';

  el.capParams.hidden = !(params > 0);
  el.capParams.textContent = params > 0 ? `The network is ${int(params)} numbers, adjusted during training.` : '';
}

function initPanel() {
  panel.thumbCtx = el.thumbs.getContext('2d');
  panel.cropCtx = el.crop.getContext('2d');
  panel.cropImage = new ImageData(CROP, CROP);
  for (let i = 0; i < THUMB_COLS * THUMB_ROWS; i++) panel.seeds.push(i + 1);
  buildLut();
  renderThumbs();
  fillModelInfo();
  panel.timer = setInterval(cycleThumb, 1300);
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) panel.visible = entry.isIntersecting;
    });
    io.observe(el.panel);
  }
}

function tickPanel(now, stats) {
  if (!panel.visible || !panel.cropCtx || now - panel.lastCropAt < 110) return;
  panel.lastCropAt = now;
  const valid = stats[11] > 0.5;
  const ptr = S.x.umbra_crop_ptr();
  tint(S.u8.subarray(ptr, ptr + CROP * CROP), panel.cropImage.data, CROP * CROP);
  panel.cropCtx.putImageData(panel.cropImage, 0, 0);
  const score = valid ? clamp(stats[10], 0, 1) : 0;
  el.cropScore.textContent = valid ? fmtScore(score) : '-.--';
  el.cropBar.style.transform = `scaleX(${score.toFixed(3)})`;
  el.cropVerdict.textContent = !valid ? 'no shadow' : score >= 0.5 ? 'reads as: hand' : 'reads as: not hand';
}

// ---------------------------------------------------------------- audio

const audio = { ctx: null, master: null, on: false, offTimer: 0 };

function buildAudio(ctx) {
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  // Drone: a low fifth through a slowly breathing filter.
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 190;
  tone.Q.value = 2.5;
  const droneGain = ctx.createGain();
  droneGain.gain.value = 0.2;
  tone.connect(droneGain);
  droneGain.connect(master);
  for (const [freq, type, level] of [[49, 'sawtooth', 0.5], [49.35, 'sawtooth', 0.5], [73.6, 'triangle', 0.4], [98.2, 'sine', 0.25]]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = level;
    osc.connect(g);
    g.connect(tone);
    osc.start();
  }
  const sweep = ctx.createOscillator();
  sweep.frequency.value = 0.045;
  const sweepDepth = ctx.createGain();
  sweepDepth.gain.value = 80;
  sweep.connect(sweepDepth);
  sweepDepth.connect(tone.frequency);
  sweep.start();

  // A thin high pad that fades in and out.
  const air = ctx.createGain();
  air.gain.value = 0.012;
  air.connect(master);
  const swell = ctx.createOscillator();
  swell.frequency.value = 0.08;
  const swellDepth = ctx.createGain();
  swellDepth.gain.value = 0.01;
  swell.connect(swellDepth);
  swellDepth.connect(air.gain);
  swell.start();
  for (const freq of [392.4, 588.1]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(air);
    osc.start();
  }

  // Rain: looped noise, high-passed.
  const len = Math.floor(ctx.sampleRate * 2);
  const noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1700;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 4300;
  bp.Q.value = 0.35;
  const rainGain = ctx.createGain();
  rainGain.gain.value = 0.05;
  src.connect(hp);
  hp.connect(bp);
  bp.connect(rainGain);
  rainGain.connect(master);
  src.start();

  audio.ctx = ctx;
  audio.master = master;
  ctx.addEventListener('statechange', () => {
    reflectSound();
    // A resume() that completes after the page was hidden must not leave sound playing in the background.
    if (document.hidden && ctx.state === 'running') ctx.suspend().catch(() => {});
  });
}

function chime() {
  const ctx = audio.ctx;
  if (!audio.on || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  for (const [freq, peak, delay] of [[659.3, 0.07, 0], [987.8, 0.04, 0.09]]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + delay);
    g.gain.linearRampToValueAtTime(peak, t + delay + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 1.1);
    osc.connect(g);
    g.connect(audio.master);
    osc.start(t + delay);
    osc.stop(t + delay + 1.2);
  }
}

// Called inside the click handler: iOS only starts audio from a user gesture.
function toggleSound() {
  if (!audio.on) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      toast('This browser has no audio engine.');
      return;
    }
    try {
      if (!audio.ctx) buildAudio(new AC());
      const p = audio.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    } catch (err) {
      toast('Sound could not start.');
      return;
    }
    clearTimeout(audio.offTimer);
    audio.on = true;
    audio.master.gain.setTargetAtTime(0.9, audio.ctx.currentTime, 0.5);
    toast('Sound on. The Silent switch on an iPhone mutes it.');
  } else {
    audio.on = false;
    audio.master.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.12);
    clearTimeout(audio.offTimer);
    audio.offTimer = setTimeout(() => {
      if (!audio.on && audio.ctx) audio.ctx.suspend().catch(() => {});
    }, 700);
  }
  reflectSound();
}

function reflectSound() {
  el.btnSound.setAttribute('aria-pressed', audio.on ? 'true' : 'false');
  el.btnSound.dataset.stalled = audio.on && audio.ctx && audio.ctx.state !== 'running' ? '1' : '0';
}

// iOS parks the context in "interrupted" after calls, locks and tab switches and can stay silent.
function reviveAudio() {
  const ctx = audio.ctx;
  if (!audio.on || !ctx || ctx.state === 'running' || document.hidden) return;
  const again = () => {
    if (audio.on && !document.hidden && ctx.state !== 'running') ctx.suspend().then(() => ctx.resume()).catch(() => {});
  };
  try {
    ctx.resume().then(again, again);
  } catch (err) {
    // very old WebKit returns nothing from resume()
  }
}

// ---------------------------------------------------------------- hard copy

const copy = { canvas: null, url: '', file: null, name: '', busy: false, since: 0, token: 0 };

function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return {
    file: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`,
    line: `${p(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

function composeCopy(when) {
  const pal = PALETTES[S.palette];
  // Two device pixels per CSS pixel is all a phone screen shows, a larger PNG only freezes the page longer.
  const k = Math.min(1, (2 * S.hud.cssW) / el.hud.width, 1600 / Math.max(el.hud.width, el.hud.height));
  const W = Math.round(el.hud.width * k);
  const H = Math.round(el.hud.height * k);
  const band = Math.max(40, Math.round(Math.min(W, H) * 0.075));
  if (!copy.canvas) copy.canvas = document.createElement('canvas');
  const c = copy.canvas;
  if (c.width !== W) c.width = W;
  if (c.height !== H + band) c.height = H + band;
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = pal.bg;
  g.fillRect(0, 0, W, H + band);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(el.view, 0, 0, W, H);
  g.drawImage(el.hud, 0, 0, W, H);
  g.fillStyle = `rgba(${pal.hud}, 0.5)`;
  g.fillRect(0, H, W, 1);
  const fs = Math.round(band * 0.42);
  const base = H + band / 2 + fs * 0.36;
  const padX = Math.round(band * 0.4);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = `rgb(${pal.hud})`;
  g.font = `700 ${fs}px ${DISPLAY}`;
  g.fillText('U M B R A', padX, base);
  g.textAlign = 'right';
  g.font = `${Math.round(fs * 0.72)}px ${MONO}`;
  g.fillStyle = `rgba(${pal.hud}, 0.8)`;
  g.fillText(`LOS ANGELES ${when.line}`, W - padX, base);
  return c;
}

// Built synchronously so navigator.share still sees the tap as a live user activation.
function pngBlob(canvas) {
  const url = canvas.toDataURL('image/png');
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

function canShareFile(file) {
  try {
    return !!file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch (err) {
    return false;
  }
}

// A share that never settles (iOS 15) must not lock hard copy for good: a tap this long after it began proves the sheet is gone.
function shareLocked() {
  if (copy.busy && performance.now() - copy.since < 1500) return true;
  copy.busy = false;
  return false;
}

function shareCopy(fromTray) {
  if (shareLocked() || !copy.file) return;
  copy.busy = true;
  copy.since = performance.now();
  // A late answer from an older share must not touch the state of a newer one.
  const token = ++copy.token;
  let p;
  try {
    p = navigator.share({ files: [copy.file] });
  } catch (err) {
    p = Promise.reject(err);
  }
  p.then(() => {
    if (token !== copy.token) return;
    copy.busy = false;
    if (fromTray) closeTray();
  }, (err) => {
    if (token !== copy.token) return;
    copy.busy = false;
    // AbortError is the person closing the sheet. Anything else leaves the tray as the way out.
    if (err && err.name === 'AbortError') return;
    showTray('The share sheet did not open. Tap Share, or press and hold the picture to save it.');
  });
}

function showTray(text) {
  el.trayImg.src = copy.url;
  el.trayLink.href = copy.url;
  el.trayLink.download = copy.name;
  el.btnShare.hidden = !canShareFile(copy.file);
  el.trayText.textContent = text;
  el.tray.hidden = false;
  say(text);
}

function closeTray() {
  el.tray.hidden = true;
  say('');
  el.trayImg.removeAttribute('src');
  el.trayLink.setAttribute('href', '#');
  if (copy.url) URL.revokeObjectURL(copy.url);
  copy.url = '';
  copy.file = null;
}

function hardCopy() {
  if (shareLocked() || !S.x || S.fault) return;
  const when = stamp(new Date());
  let blob;
  try {
    blob = pngBlob(composeCopy(when));
  } catch (err) {
    toast('The hard copy could not be made.');
    return;
  }
  if (copy.url) URL.revokeObjectURL(copy.url);
  copy.name = `umbra-${when.file}.png`;
  copy.url = URL.createObjectURL(blob);
  try {
    copy.file = new File([blob], copy.name, { type: 'image/png' });
  } catch (err) {
    copy.file = null;
  }
  if (!S.reducedMotion) {
    el.flash.classList.remove('is-on');
    void el.flash.offsetWidth;
    el.flash.classList.add('is-on');
  }
  if (canShareFile(copy.file)) {
    el.tray.hidden = true;
    shareCopy(false);
    return;
  }
  // No share sheet: a download link, with the picture itself as the fallback for in-app browsers.
  showTray('Hard copy saved as a file. If nothing was saved, press and hold the picture.');
  try {
    el.trayLink.click();
  } catch (err) {
    el.trayText.textContent = 'Hard copy ready. Press and hold the picture to save it.';
  }
}

// ---------------------------------------------------------------- controls

function setPalette(name) {
  S.palette = name === '2049' ? '2049' : '2019';
  pub.palette = S.palette;
  el.root.dataset.palette = S.palette;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', PALETTES[S.palette].bg);
  el.btnP2019.setAttribute('aria-pressed', S.palette === '2019' ? 'true' : 'false');
  el.btnP2049.setAttribute('aria-pressed', S.palette === '2049' ? 'true' : 'false');
  if (S.x) {
    S.x.umbra_set_param(1, PALETTES[S.palette].param);
    if (panel.thumbCtx) {
      buildLut();
      renderThumbs();
      panel.lastCropAt = 0;
    }
  }
}

function setSensitivity(v) {
  S.sensitivity = clamp(Number(v) || 0, -1, 1);
  el.sensOut.textContent = S.sensitivity === 0 ? 'AUTO' : `${S.sensitivity > 0 ? '+' : ''}${S.sensitivity.toFixed(2)}`;
  if (S.x) S.x.umbra_set_param(2, S.sensitivity);
}

function reflectControls() {
  const camera = S.mode === 'camera';
  el.btnCam.setAttribute('aria-pressed', camera ? 'true' : 'false');
  el.btnSim.setAttribute('aria-pressed', camera ? 'false' : 'true');
  el.btnCam.disabled = cam.pending;
  el.btnCam.textContent = cam.pending ? 'Wait' : 'Camera';
  el.btnFlip.disabled = !camera || cam.pending;
}

function bindControls() {
  el.btnCopy.addEventListener('click', hardCopy);
  el.btnShare.addEventListener('click', () => shareCopy(true));
  el.btnTrayClose.addEventListener('click', closeTray);
  el.trayLink.addEventListener('click', (e) => {
    if (!copy.url) e.preventDefault();
  });
  el.btnFlip.addEventListener('click', flipCamera);
  el.btnSound.addEventListener('click', toggleSound);
  el.btnCam.addEventListener('click', () => {
    if (S.mode !== 'camera' && !cam.pending) startCamera(cam.facing, 'switch');
  });
  el.btnSim.addEventListener('click', cancelCamera);
  el.btnP2019.addEventListener('click', () => setPalette('2019'));
  el.btnP2049.addEventListener('click', () => setPalette('2049'));
  el.sens.addEventListener('input', () => setSensitivity(el.sens.value));
  el.btnNotice.addEventListener('click', () => {
    const action = noticeAction;
    if (action) action();
  });
  el.btnResume.addEventListener('click', () => {
    hideResume();
    const track = cam.track;
    // A paused (muted) track comes back with a new request made inside this tap.
    if (!track || track.readyState === 'ended' || track.muted) {
      startCamera(cam.facing, 'resume');
      return;
    }
    cam.attachedAt = performance.now();
    playVideo();
    armCameraLoop();
  });
  el.btnRestart.addEventListener('click', restartUnit);
  el.btnBootCam.addEventListener('click', () => {
    el.btnBootCam.disabled = true;
    setBootState('Waiting for the camera.', false);
    startCamera('environment', 'boot');
  });
  el.btnBootSim.addEventListener('click', () => {
    if (!S.x) {
      location.reload();
      return;
    }
    cancelCamera();
    leaveBoot();
  });
  // Recoveries that need a user gesture ride on the next tap anywhere.
  document.addEventListener('pointerdown', () => {
    reviveAudio();
    if (cam.wakeRetry && cam.wakeWanted) requestWake();
  }, { passive: true });
}

// ---------------------------------------------------------------- lifecycle

function onVisible() {
  startRain();
  if (audio.on && audio.ctx) reviveAudio();
  // Coming back from another app is the one sure sign that a share sheet is closed.
  copy.busy = false;
  if (S.fault || !S.x) return;
  perf.quietUntil = performance.now() + 2000;
  if (S.mode === 'sim') {
    cancelAnimationFrame(S.simRaf);
    S.simLast = 0;
    S.simRaf = requestAnimationFrame(simTick);
    return;
  }
  if (!cam.wanted) return;
  const track = cam.track;
  if (!track || track.readyState === 'ended') {
    restartCamera();
    return;
  }
  cam.attachedAt = performance.now();
  if (el.video.paused) playVideo();
  armCameraLoop();
  requestWake();
  clearTimeout(cam.mutedTimer);
  // Short trips to the background can leave the track muted for good.
  cam.mutedTimer = setTimeout(() => {
    if (!document.hidden && cam.track === track && track.readyState === 'live' && track.muted) restartCamera();
  }, 1500);
}

function onHidden() {
  stopRain();
  if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend().catch(() => {});
}

function bindLifecycle() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onHidden();
    else onVisible();
  });
  // visibilitychange does not fire on navigation, pagehide and pageshow cover the back-forward cache.
  window.addEventListener('pagehide', () => {
    onHidden();
    if (cam.stream) {
      cam.seq++;
      cam.pending = false;
      releaseStream();
    }
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && !document.hidden) onVisible();
  });
  window.addEventListener('resize', () => {
    requestLayout();
    resizeRain();
  });
  window.addEventListener('orientationchange', requestLayout);
  if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
    window.screen.orientation.addEventListener('change', requestLayout);
  }
  el.video.addEventListener('resize', requestLayout);
  // A feed that plays again on its own leaves the resume cover with nothing to ask for.
  el.video.addEventListener('playing', () => {
    if (cam.track && cam.track.readyState === 'live' && !cam.track.muted) hideResume();
  });
  if ('ResizeObserver' in window) new ResizeObserver(requestLayout).observe(el.stage);
  if ('IntersectionObserver' in window) {
    // What is scrolled out of view sets the frame rate, see idleGap.
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) S.vis[entry.target.id] = entry.isIntersecting;
    });
    io.observe(el.stage);
    io.observe(el.status);
    io.observe(el.crop);
  }
  if (motionQuery) {
    const onMotion = () => {
      S.reducedMotion = motionQuery.matches;
      if (S.reducedMotion) stopRain();
      else startRain();
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotion);
    else if (motionQuery.addListener) motionQuery.addListener(onMotion);
  }
}

// ---------------------------------------------------------------- rain

const rain = { ctx: null, drops: [], w: 0, h: 0, raf: 0, last: 0, on: false };

function newDrop(anywhere) {
  const depth = Math.random();
  return {
    x: Math.random() * (rain.w + 120),
    y: anywhere ? Math.random() * rain.h : -40 - Math.random() * 80,
    len: 10 + depth * 26,
    v: 520 + depth * 760,
    layer: depth < 0.45 ? 0 : depth < 0.85 ? 1 : 2,
  };
}

function resizeRain() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Toolbar collapse changes the height by a little on iOS, not worth a reallocation.
  if (w === rain.w && Math.abs(h - rain.h) < 140) return;
  rain.w = w;
  rain.h = h;
  el.rain.width = w;
  el.rain.height = h;
  const count = clamp(Math.round((w * h) / 12000), 60, 130);
  rain.drops = [];
  for (let i = 0; i < count; i++) rain.drops.push(newDrop(true));
  if (!rain.on) drawRain(0);
}

function drawRain(step) {
  const g = rain.ctx;
  if (!g) return;
  const color = PALETTES[S.palette].rain;
  g.clearRect(0, 0, rain.w, rain.h);
  g.lineWidth = 1.2;
  for (let layer = 0; layer < 3; layer++) {
    g.strokeStyle = `rgba(${color}, ${[0.14, 0.24, 0.4][layer]})`;
    g.beginPath();
    for (const d of rain.drops) {
      if (d.layer !== layer) continue;
      d.y += d.v * step;
      d.x -= d.v * step * 0.14;
      if (d.y - d.len > rain.h) Object.assign(d, newDrop(false));
      g.moveTo(d.x, d.y);
      g.lineTo(d.x + d.len * 0.14, d.y - d.len);
    }
    g.stroke();
  }
}

function rainTick(now) {
  if (!rain.on) return;
  rain.raf = requestAnimationFrame(rainTick);
  const dt = now - rain.last;
  if (dt < 40) return;
  rain.last = now;
  drawRain(Math.min(dt, 90) / 1000);
}

function startRain() {
  if (rain.on || S.reducedMotion || document.hidden || !rain.ctx) return;
  rain.on = true;
  rain.last = performance.now();
  rain.raf = requestAnimationFrame(rainTick);
}

function stopRain() {
  rain.on = false;
  cancelAnimationFrame(rain.raf);
}

// ---------------------------------------------------------------- boot

function setBootState(text, isError) {
  el.bootState.textContent = text;
  el.bootState.classList.toggle('is-error', !!isError);
}

function leaveBoot() {
  if (!S.booting) return;
  S.booting = false;
  pub.boot = false;
  el.app.inert = false;
  el.root.classList.remove('is-booting');
  el.boot.classList.add('is-leaving');
  setTimeout(() => {
    el.boot.hidden = true;
  }, S.reducedMotion ? 0 : 340);
  // The button that was pressed is about to disappear, the focus goes to the next thing to do.
  focusQuiet(el.notice.hidden ? el.btnCopy : el.btnNotice);
}

function fillDateline() {
  const now = new Date();
  const text = `${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  for (const node of document.querySelectorAll('[data-dateline]')) node.textContent = text;
}

async function main() {
  fillDateline();
  setPalette(S.palette);
  el.debug.hidden = !S.debug;
  const skipBoot = flag('sim') || flag('cam');
  // The module is running, so the card goes back to its normal state if the inline fallback already spoke.
  setBootState('Loading the engine.', false);
  el.btnBootCam.hidden = false;
  el.btnBootSim.disabled = true;
  el.btnBootSim.textContent = 'Run simulation';
  if (skipBoot) {
    S.booting = false;
    pub.boot = false;
    el.boot.hidden = true;
    el.root.classList.remove('is-booting');
  } else {
    el.app.inert = true;
  }
  bindControls();
  bindLifecycle();
  rain.ctx = el.rain.getContext('2d');
  resizeRain();
  startRain();

  try {
    S.x = await loadEngine();
    S.x.umbra_init(S.seed);
    adoptBuffer();
    applyParams();
    acquireContexts(false);
    layoutStage();
    initPanel();
  } catch (err) {
    const text = err && err.unit ? err.message : `The unit failed to start: ${err && err.message ? err.message : err}`;
    pub.error = text;
    S.x = null;
    el.app.inert = false;
    el.boot.hidden = false;
    el.boot.classList.remove('is-leaving');
    // With ?sim=1 or ?cam=1 the page text was already let through, so hide it again behind the card.
    el.root.classList.add('is-booting');
    setBootState(text, true);
    el.btnBootCam.hidden = true;
    el.btnBootSim.disabled = false;
    el.btnBootSim.textContent = 'Reload';
    if (!err || !err.unit) console.error('UMBRA start failed', err);
    return;
  }

  pub.ready = true;
  enterSim();
  if (flag('cam')) {
    startCamera('environment', 'auto');
  } else if (S.booting) {
    el.btnBootCam.disabled = false;
    el.btnBootSim.disabled = false;
    setBootState('Engine ready.', false);
  }
}

main();

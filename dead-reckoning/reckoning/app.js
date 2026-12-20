// Dead Reckoning shell: phases, the answer field, the reader, the reveal and the summary.
// The wasm engine owns rules and drawing. This file owns the page and carries plain values between them.
import { PROXY_URL } from './config.js';
import { S, lookup } from './js/strings.js';
import { group, km, plus, span, population } from './js/format.js';
import { createStorage } from './js/storage.js';
import { loadEngine } from './js/engine.js';
import { createReader, validateReading } from './js/reader.js';
import { createGlobeView } from './js/globe.js';
import { createReveal } from './js/reveal.js';
import { installDebug } from './js/debug.js';

const MAX_CHARS = 200;
const COUNTER_FROM = 160;
const SLOW_MS = 5000;
const TIMEOUT_MS = 12000;
const LEAVE_MS = 300;
const FOLD_MS = 300;
const LEG_MS = 600;
const TOAST_MS = 1600;
const MODES = ['landfall', 'ports', 'open'];

const params = new URLSearchParams(window.location.search);
const debug = params.get('debug') === '1';

const byId = (id) => document.getElementById(id);
const byTest = (id) => document.querySelector(`[data-testid="${id}"]`);

const els = {
  status: byId('status'),
  canvas: byId('globe'),
  frame: byId('globe-frame'),
  labels: byId('globe-labels'),
  plate: byId('plate'),
  round: byTest('round'),
  pips: [...byId('pips').children],
  total: byTest('total'),
  quit: byTest('quit'),
  coords: byTest('coords'),
  dailyLabel: byId('daily-label'),
  entry: byId('entry'),
  entryN: byId('entry-n'),
  answer: byId('answer'),
  counter: byId('counter'),
  helper: byId('answer-help'),
  interp: byId('interp-status'),
  submit: byId('submit'),
  recover: byId('recover'),
  retry: byTest('retry'),
  useOffline: byTest('use-offline'),
  reveal: byId('reveal'),
  toggle: byId('reveal-toggle'),
  yourAnswer: byTest('your-answer'),
  readAs: byTest('read-as'),
  distance: byTest('distance'),
  points: byTest('points'),
  precision: byTest('precision'),
  place: byTest('place'),
  placeDetail: byTest('place-detail'),
  verdict: byTest('verdict'),
  remark: byTest('remark'),
  remarkText: byId('remark-text'),
  readerNotice: byTest('reader-notice'),
  next: byTest('next'),
  start: byTest('start'),
  daily: byTest('daily'),
  dailyHelper: byId('daily-helper'),
  modeDesc: byId('mode-desc'),
  modeInputs: [...document.querySelectorAll('input[name="mode"]')],
  startBest: byTest('start-best'),
  startBestRow: byId('start-best-row'),
  aiNotice: byTest('ai-notice'),
  readerStatus: byTest('reader-status'),
  kicker: byId('summary-kicker'),
  finalTotal: byTest('final-total'),
  rank: byTest('rank'),
  rankLine: byTest('rank-line'),
  best: byTest('best'),
  bestRow: byId('best-row'),
  newBest: byId('new-best'),
  ledger: byId('ledger'),
  ledgerNote: byId('ledger-note'),
  copy: byTest('copy-result'),
  playAgain: byTest('play-again'),
  changeSettings: byTest('change-settings'),
  summarySheet: document.querySelector('.sheet--summary'),
  startSheet: document.querySelector('.sheet[data-view="start"]'),
  announce: byId('announce'),
  toast: byId('toast'),
};

// The strings module is the one source of copy. The markup carries the same text only so the first paint is not blank.
for (const el of document.querySelectorAll('[data-s]')) {
  const text = lookup(el.dataset.s);
  if (text !== undefined) el.textContent = text;
}
for (const el of document.querySelectorAll('[data-s-aria]')) {
  const text = lookup(el.dataset.sAria);
  if (text !== undefined) el.setAttribute('aria-label', text);
}

// Optional lines leave the document entirely when they do not apply, and return to the same place.
const anchors = new WeakMap();
function mount(el, on) {
  let anchor = anchors.get(el);
  if (!anchor) {
    anchor = document.createComment('');
    anchors.set(el, anchor);
  }
  if (on && !el.isConnected) anchor.replaceWith(el);
  else if (!on && el.isConnected) el.replaceWith(anchor);
}

function fail(kind) {
  els.status.textContent = kind === 'webgl' ? S.system.webgl : S.system.data;
  els.status.classList.add('is-error');
  els.status.hidden = false;
}

function utcDate() {
  return new Date().toISOString().slice(0, 10);
}

function randomSeed() {
  try {
    return window.crypto.getRandomValues(new Uint32Array(1))[0];
  } catch {
    return Math.floor(Math.random() * 0x100000000) >>> 0;
  }
}

const cleanText = (value) => value.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);

// The ?proxy= override is for local development. A shared link must never send a player's answers to another host.
function loopbackUrl(value) {
  try {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return local && (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
  } catch {
    return '';
  }
}

function boot(engine) {
  const storage = createStorage();
  const view = createGlobeView({ engine, canvas: els.canvas, frameEl: els.frame, labelsEl: els.labels });
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ----- Readers. The choice is made once at load. "Use offline reader" lasts for one game.
  const proxyUrl = (debug && loopbackUrl(params.get('proxy') || '')) || PROXY_URL || '';
  const wanted = params.get('llm');
  const pageKind = wanted === 'offline' ? 'offline' : proxyUrl ? 'proxy' : 'offline';
  const offlineReader = createReader('offline', { engine });
  const pageReader = pageKind === 'proxy' ? createReader('proxy', { proxyUrl, engine }) : offlineReader;

  // ----- State.
  let phase = 'start';
  let mode = MODES.includes(params.get('mode')) ? params.get('mode') : storage.mode();
  let forcedSeed = /^\d+$/.test(params.get('seed') || '') ? Number(params.get('seed')) >>> 0 : null;
  let game = null;
  let round = 0;
  let rounds = [];
  let dailyDate = null;
  let gameReader = pageReader;
  let job = null;
  let scored = false;
  let locked = false;
  let lastReading = null;
  let outcome = null;
  let summary = null;
  let revealAt = 0;
  let frameEase = 0;
  let toastTimer = 0;
  const waiters = [];

  const reveal = createReveal({
    view,
    els: { card: els.reveal, distance: els.distance, points: els.points, total: els.total },
    onTarget: showTargetLabels,
  });

  function setPhase(next) {
    phase = next;
    document.body.dataset.phase = next;
    syncGlobeFallback();
  }

  // The summary has a layout without the globe. It is used while the WebGL context is lost, never a dead canvas.
  function syncGlobeFallback() {
    const off = phase === 'summary' && view.lost();
    const was = document.body.dataset.globe === 'off';
    if (off) document.body.dataset.globe = 'off';
    else delete document.body.dataset.globe;
    if (was && !off && phase === 'summary') relayout();
  }
  view.onContextChange(syncGlobeFallback);

  function announce(text) {
    els.announce.textContent = text;
  }

  // Resolves the debug hook's answer() once the page has reacted to a submission.
  function settleWaiters() {
    while (waiters.length) waiters.shift()();
  }

  // ----- Measured heights feed the CSS that places the globe frame.
  function measure() {
    const plate = els.plate.offsetHeight;
    const card = els.reveal.offsetHeight;
    if (plate) root.style.setProperty('--h-plate', `${plate}px`);
    if (card) root.style.setProperty('--h-reveal', `${card}px`);
    // Degree labels stay off the plate and the card. Offsets, not rects, so a card still rising counts where it lands.
    const boxes = [];
    if (phase === 'reveal') {
      for (const el of [els.plate, els.reveal]) {
        if (el.offsetWidth) boxes.push({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
      }
    }
    view.setObstacles(boxes);
  }

  function relayout() {
    measure();
    const duration = frameEase;
    frameEase = 0;
    if (view.layout(duration) && duration && phase === 'reveal' && !view.touched()) {
      // The folded card frees room, so the leg is framed again in the new box.
      view.globe.frame_leg(0, view.reduced() ? 0 : duration);
      view.schedule();
    }
  }
  const observer = new ResizeObserver(relayout);
  observer.observe(els.plate);
  observer.observe(els.reveal);
  observer.observe(root);
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

  view.setReducedMotion(motion.matches);
  motion.addEventListener('change', () => {
    view.setReducedMotion(motion.matches);
    if (motion.matches) reveal.settle();
  });

  // ----- Leaving the globe: it goes dark and stops rendering before anything about the next screen is written.
  function leaveGlobe(then, primeField) {
    reveal.settle();
    if (!view.shown() || view.reduced()) {
      view.hide();
      then();
      return;
    }
    locked = true;
    document.body.classList.add('is-leaving');
    if (primeField) {
      // Phones only open the keyboard for a focus made inside the tap or key press, so the field is focused now, unseen.
      document.body.classList.add('is-priming');
      els.answer.disabled = false;
      els.answer.value = '';
      els.answer.focus({ preventScroll: true });
    }
    window.setTimeout(() => {
      view.hide();
      document.body.classList.remove('is-leaving', 'is-priming');
      locked = false;
      then();
    }, LEAVE_MS);
  }

  // ----- Start screen.
  function refreshStart() {
    for (const input of els.modeInputs) input.checked = input.value === mode;
    els.modeDesc.textContent = S.modes[mode].desc;
    const best = storage.best(mode);
    els.startBest.textContent = best === null ? '' : group(best);
    // No best yet: the row keeps its space so the buttons do not jump when one appears.
    els.startBestRow.style.visibility = best === null ? 'hidden' : '';
    mount(els.aiNotice, pageKind === 'proxy');
    mount(els.readerStatus, pageKind !== 'proxy');
    const replay = replayDaily(utcDate());
    const done = replay !== null;
    if (replay) replay.game.free();
    els.daily.textContent = done ? S.buttons.dailyDone : S.buttons.daily;
    els.dailyHelper.hidden = !done;
  }

  function enterStart(focus) {
    abortJob();
    setGame(null);
    rounds = [];
    dailyDate = null;
    summary = null;
    lastReading = null;
    setPhase('start');
    refreshStart();
    els.startSheet.scrollTop = 0;
    if (focus) els.start.focus({ preventScroll: true });
  }

  for (const input of els.modeInputs) {
    input.addEventListener('change', () => {
      if (!input.checked || !MODES.includes(input.value)) return;
      mode = input.value;
      storage.setMode(mode);
      refreshStart();
    });
  }

  // ----- A game.
  function newGame(seed, gameMode, date) {
    setGame(engine.createGame(seed, gameMode));
    rounds = [];
    dailyDate = date;
    gameReader = pageReader;
    outcome = null;
    summary = null;
    startRound(0);
  }

  // The wasm side owns each game's memory, so the one being replaced is released.
  function setGame(next) {
    if (game && game !== next) game.free();
    game = next;
  }

  function startNormal() {
    if (locked || phase !== 'start') return;
    const seed = forcedSeed === null ? randomSeed() : forcedSeed;
    forcedSeed = null;
    leaveGlobe(() => newGame(seed, mode, null), true);
  }

  function startDaily() {
    if (locked || phase !== 'start') return;
    const date = utcDate();
    const stored = replayDaily(date);
    if (stored) {
      setGame(stored.game);
      rounds = stored.rounds;
      dailyDate = date;
      enterSummary(buildSummary(false));
      return;
    }
    const [y, m, d] = date.split('-').map(Number);
    newGame(engine.dailySeed(y, m, d), 'landfall', date);
  }

  // Rebuilds a finished daily from the stored readings. Returns null when nothing valid is stored for the date.
  function replayDaily(date) {
    const record = storage.daily(date);
    if (!record) return null;
    let replay = null;
    try {
      const [y, m, d] = date.split('-').map(Number);
      replay = engine.createGame(engine.dailySeed(y, m, d), 'landfall');
      const list = record.rounds.map((r, i) => {
        const target = replay.target(i);
        if (Math.abs(target.lat - r.target_lat) > 0.006 || Math.abs(target.lon - r.target_lon) > 0.006) throw new Error('targets changed');
        const result = replay.score(i, r.guess_lat, r.guess_lon, r.radius_km);
        const reading = { status: 'ok', label: r.label, lat: r.guess_lat, lon: r.guess_lon, radius_km: r.radius_km, remark: '', reader: r.reader };
        return { text: r.answer, reading, result };
      });
      return { game: replay, rounds: list };
    } catch {
      if (replay) replay.free();
      return null;
    }
  }

  function setCoords(text) {
    // The readout is built from spans so the hemisphere letters can be brass. Its text is exactly the string.
    const m = /^(\S+) ([NS]), (\S+) ([EW])$/.exec(text);
    els.coords.textContent = m ? '' : text;
    if (!m) return;
    const part = (className, value) => {
      const el = document.createElement('span');
      el.className = className;
      el.textContent = value;
      return el;
    };
    els.coords.append(part('coords__num', m[1]), ' ', part('coords__hemi', m[2]), ', ', part('coords__num', m[3]), ' ', part('coords__hemi', m[4]));
  }

  function startRound(index) {
    round = index;
    scored = false;
    lastReading = null;
    const target = game.target(round);
    const coords = engine.formatCoords(target.lat, target.lon);
    setPhase('guessing');
    els.round.textContent = S.round(round + 1, game.rounds);
    els.pips.forEach((pip, i) => {
      pip.classList.toggle('pip--done', i < round);
      pip.classList.toggle('pip--current', i === round);
    });
    els.total.textContent = group(game.total());
    setCoords(coords);
    els.dailyLabel.hidden = dailyDate === null;
    els.dailyLabel.textContent = dailyDate === null ? '' : S.daily(dailyDate);
    els.entryN.textContent = String(round + 1);
    els.answer.placeholder = S.placeholders[round % S.placeholders.length];
    els.answer.value = '';
    setBusy(false);
    setStatus('');
    mount(els.recover, false);
    fieldChanged();
    measure();
    els.answer.focus({ preventScroll: true });
    announce(`${S.round(round + 1, game.rounds)}. ${coords}`);
  }

  // ----- The answer field.
  function fieldChanged() {
    const length = els.answer.value.length;
    els.counter.hidden = length < COUNTER_FROM;
    els.counter.textContent = S.counter(length, MAX_CHARS);
    els.counter.classList.toggle('is-full', length >= MAX_CHARS);
    els.submit.disabled = job !== null || cleanText(els.answer.value) === '';
  }

  function setStatus(text) {
    els.interp.textContent = text;
    els.helper.hidden = text !== '';
  }

  function setBusy(on) {
    if (on) els.entry.setAttribute('aria-busy', 'true');
    else els.entry.removeAttribute('aria-busy');
    els.answer.disabled = on;
    // While it is being read the answer shows from its first word, not from where the caret was.
    if (on) els.answer.scrollLeft = 0;
    els.submit.disabled = on || cleanText(els.answer.value) === '';
  }

  function refocusField() {
    els.answer.disabled = false;
    els.answer.focus({ preventScroll: true });
    els.answer.select();
  }

  function abortJob() {
    if (!job) return;
    const j = job;
    job = null;
    window.clearTimeout(j.slow);
    window.clearTimeout(j.hard);
    j.controller.abort();
  }

  function canSubmit() {
    return phase === 'guessing' && job === null && !scored && !locked && game !== null;
  }

  function submit(reader) {
    if (!canSubmit()) return false;
    const text = cleanText(els.answer.value);
    if (!text) return false;
    read(text, reader || gameReader);
    return true;
  }

  function read(text, reader) {
    const controller = new AbortController();
    const j = { controller, slow: 0, hard: 0 };
    job = j;
    mount(els.recover, false);
    setBusy(true);
    setStatus(S.status.reading);
    const finish = (reading) => {
      if (job !== j) return;
      job = null;
      window.clearTimeout(j.slow);
      window.clearTimeout(j.hard);
      setBusy(false);
      if (reading) applyReading(reading, text);
      else showFailure();
    };
    j.slow = window.setTimeout(() => {
      if (job === j) setStatus(S.status.slow);
    }, SLOW_MS);
    // The hard limit ends the wait here even if the request never settles.
    j.hard = window.setTimeout(() => {
      controller.abort();
      finish(null);
    }, TIMEOUT_MS);
    Promise.resolve().then(() => reader.interpret(text, { signal: controller.signal })).then(finish, (err) => {
      if (debug) console.info(`reader failed: ${err && err.message}`);
      finish(null);
    });
  }

  function showFailure() {
    setStatus(S.status.failed);
    mount(els.recover, true);
    refocusField();
    fieldChanged();
    settleWaiters();
  }

  // The single entry point for a reading, whether it came from a reader or from the debug hook.
  function applyReading(reading, text) {
    lastReading = reading;
    if (reading.status !== 'ok') {
      const offline = reading.reader === 'offline';
      setStatus(reading.status === 'coordinates' ? S.status.coordinates : offline ? S.status.unclearOffline : S.status.unclear);
      refocusField();
      fieldChanged();
      settleWaiters();
      return;
    }
    let result;
    try {
      result = game.score(round, reading.lat, reading.lon, reading.radius_km);
    } catch (err) {
      if (debug) console.info(`score failed: ${err && err.message}`);
      showFailure();
      return;
    }
    scored = true;
    const previousTotal = result.total - result.points;
    rounds.push({ text, reading, result });
    if (rounds.length === game.rounds) recordGame();
    enterReveal(rounds[rounds.length - 1], previousTotal);
    settleWaiters();
  }

  // ----- Words for a scored round.
  function placeHeading(r) {
    return r.heading_kind === 2 || !r.heading ? S.openWater : r.heading;
  }

  function placeDetail(r) {
    const place = r.city_country ? `${r.city}, ${r.city_country}` : r.city;
    if (r.detail_kind === 2) return S.detailPopulation(r.city_country, population(r.population));
    if (!r.city) return '';
    if (r.detail_kind === 1) return S.detailAt(place);
    return S.detailNear(group(r.city_km), S.compass[r.bearing] || S.compass[0], place);
  }

  function verdictText(r) {
    const table = r.verdict_kind === 2 ? S.hints : r.verdict_kind === 1 ? S.areas : S.bands;
    return table[r.verdict] || '';
  }

  // ----- Reveal.
  function enterReveal(entry, previousTotal) {
    const { text, reading, result: r } = entry;
    const last = round + 1 >= game.rounds;
    els.yourAnswer.textContent = text;
    els.yourAnswer.parentElement.title = text;
    els.readAs.textContent = reading.label;
    els.distance.textContent = km(r.km);
    els.points.textContent = plus(r.points);
    els.total.textContent = group(r.total);
    mount(els.precision, r.precision === true);
    els.precision.textContent = S.precision(span(r.radius_km), group(r.cost));
    els.place.textContent = placeHeading(r);
    const detail = placeDetail(r);
    els.placeDetail.textContent = detail;
    els.placeDetail.hidden = detail === '';
    els.verdict.textContent = verdictText(r);
    els.verdict.classList.toggle('is-hint', r.verdict_kind === 2);
    mount(els.remark, reading.remark !== '');
    els.remarkText.textContent = reading.remark;
    mount(els.readerNotice, reading.reader === 'offline');
    els.next.textContent = last ? S.buttons.results : S.buttons.next;
    setFolded(false);
    els.reveal.scrollTop = 0;

    setPhase('reveal');
    measure();
    revealAt = performance.now();
    view.show();
    view.globe.set_areas_visible(true);
    view.setCrossLines(true);
    view.globe.set_leg(0, r.guess_lat, r.guess_lon, r.radius_km, r.target_lat, r.target_lon);
    view.globe.frame_guess(0, 0);
    view.setMarkers([{ lat: r.guess_lat, lon: r.guess_lon }, { lat: r.target_lat, lon: r.target_lon }]);
    view.schedule();
    reveal.start({ km: r.km, points: r.points, previousTotal });
    els.next.focus({ preventScroll: true });
    announce(S.announce([
      `${S.labels.readAs} ${reading.label}.`,
      `${S.labels.distance} ${km(r.km)}.`,
      `${S.labels.points} ${plus(r.points)}.`,
      `${placeHeading(r)}.`,
      detail,
      verdictText(r),
    ]));
  }

  // The target's own two numbers, set beside its cross-lines when the engine draws them.
  function showTargetLabels() {
    if (phase !== 'reveal' || !view.hasCrossLines() || !rounds.length) return;
    const r = rounds[rounds.length - 1].result;
    const [latText, lonText] = engine.formatCoords(r.target_lat, r.target_lon).split(', ');
    view.setTargetLabels({ lat: r.target_lat, lon: r.target_lon, latText, lonText });
  }

  function setFolded(on) {
    els.reveal.classList.toggle('is-collapsed', on);
    els.toggle.textContent = on ? S.buttons.showDetails : S.buttons.hideDetails;
    els.toggle.setAttribute('aria-expanded', on ? 'false' : 'true');
  }

  els.toggle.addEventListener('click', () => {
    if (phase !== 'reveal') return;
    reveal.settle();
    setFolded(!els.reveal.classList.contains('is-collapsed'));
    frameEase = FOLD_MS;
    relayout();
  });

  // The primary action of the reveal. The first press during the animation only skips it.
  function primary(event) {
    if (phase !== 'reveal' || locked) return;
    // The second click of a double click on Submit can land on this button. It must not advance.
    if (event && event.detail > 1 && performance.now() - revealAt < 600) return;
    if (reveal.active()) {
      reveal.settle();
      return;
    }
    if (round + 1 < game.rounds) leaveGlobe(() => startRound(round + 1), true);
    else leaveGlobe(() => enterSummary(buildSummary(true)), false);
  }

  // ----- End of game: best score and the daily record are written when round five is scored.
  function recordGame() {
    const total = game.total();
    const previous = storage.best(game.mode);
    const isNew = storage.offerBest(game.mode, total);
    outcome = { best: Math.max(previous || 0, total), newBest: isNew };
    if (dailyDate !== null) {
      storage.setDaily({
        date: dailyDate,
        total,
        rounds: rounds.map(({ text, reading, result: r }) => ({
          target_lat: r.target_lat,
          target_lon: r.target_lon,
          answer: text,
          label: reading.label,
          guess_lat: r.guess_lat,
          guess_lon: r.guess_lon,
          radius_km: r.radius_km,
          km: r.km,
          points: r.points,
          reader: reading.reader,
        })),
      });
    }
  }

  function buildSummary(fresh) {
    const total = game.total();
    const best = fresh && outcome ? outcome.best : storage.best(game.mode) || 0;
    return {
      kicker: dailyDate === null ? S.modes[game.mode].name : S.daily(dailyDate),
      total,
      rank: S.ranks[engine.rankFor(total)] || S.ranks[S.ranks.length - 1],
      best,
      newBest: fresh && outcome ? outcome.newBest : false,
      anyOffline: rounds.some((entry) => entry.reading.reader === 'offline'),
      rows: rounds.map(({ text, reading, result: r }) => ({
        coords: engine.formatCoords(r.target_lat, r.target_lon),
        text,
        label: reading.label,
        place: placeHeading(r),
        km: r.km,
        points: r.points,
        leg: r,
      })),
    };
  }

  function cell(tag, className, text) {
    const el = document.createElement(tag);
    el.setAttribute('role', tag === 'th' ? 'rowheader' : 'cell');
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  // Searches view centres on a 5 degree grid for the one facing the most points. A point well clear of the limb
  // counts in full, and how squarely it faces the viewer breaks ties.
  function widestView(points) {
    const D = Math.PI / 180;
    const unit = (p) => [Math.cos(p.lat * D) * Math.cos(p.lon * D), Math.cos(p.lat * D) * Math.sin(p.lon * D), Math.sin(p.lat * D)];
    const pts = points.map(unit);
    let best = { lat: 0, lon: 0, score: -1 };
    for (let lat = -35; lat <= 35; lat += 5) {
      for (let lon = -180; lon < 180; lon += 5) {
        const c = unit({ lat, lon });
        let score = 0;
        for (const p of pts) {
          const facing = c[0] * p[0] + c[1] * p[1] + c[2] * p[2];
          score += (facing >= 0.35 ? 10 : 0) + Math.min(facing, 0.8);
        }
        if (score > best.score) best = { lat, lon, score };
      }
    }
    return best;
  }

  function enterSummary(data) {
    summary = data;
    round = game.rounds - 1;
    els.kicker.textContent = data.kicker;
    els.finalTotal.textContent = group(data.total);
    els.rank.textContent = data.rank.title;
    els.rankLine.textContent = data.rank.line;
    els.best.textContent = data.best > 0 ? group(data.best) : '';
    els.bestRow.style.visibility = data.best > 0 ? '' : 'hidden';
    els.newBest.hidden = !data.newBest;
    els.ledger.textContent = '';
    data.rows.forEach((row, i) => {
      const tr = document.createElement('tr');
      tr.setAttribute('role', 'row');
      tr.dataset.testid = 'ledger-row';
      tr.style.setProperty('--p', (Math.max(0, Math.min(5000, row.points)) / 5000).toFixed(3));
      const head = cell('th', '', String(i + 1));
      head.scope = 'row';
      const answer = cell('td', 'c-answer', row.text);
      answer.title = row.text;
      const read = cell('td', 'c-read', '');
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = S.labels.readAs;
      read.append(label, ` ${row.label}`);
      read.title = row.label;
      tr.append(head, cell('td', 'c-place', row.place), cell('td', 'c-points', group(row.points)),
        cell('td', 'c-coords', row.coords), cell('td', 'c-distance', km(row.km)), answer, read);
      els.ledger.append(tr);
    });
    els.ledgerNote.hidden = !data.anyOffline;

    setPhase('summary');
    els.summarySheet.scrollTop = 0;
    measure();
    view.show();
    const globe = view.globe;
    globe.clear_legs();
    // Five washes would bury the map, so the summary shows markers and arcs only.
    globe.set_areas_visible(false);
    view.setCrossLines(false);
    const markers = [];
    data.rows.forEach((row, i) => {
      const r = row.leg;
      globe.set_leg(i, r.guess_lat, r.guess_lon, r.radius_km, r.target_lat, r.target_lon);
      globe.set_leg_arc(i, 1);
      globe.show_target(i, false);
      markers.push({ lat: r.guess_lat, lon: r.guess_lon }, { lat: r.target_lat, lon: r.target_lon });
    });
    // Opening view: the whole globe, turned to the side that shows the most guesses and targets.
    const centre = widestView(markers);
    globe.fly_to(centre.lat, centre.lon, 1, 0);
    view.setTargetLabels(null);
    view.setMarkers(markers);
    view.schedule();
    els.playAgain.focus({ preventScroll: true });
    announce(`${group(data.total)} ${S.labels.outOf}. ${data.rank.title}. ${data.rank.line}`);
  }

  // ----- Copy result (no answers or labels, so a shared daily spoils nothing).
  function shareText() {
    const lines = [S.share.head(summary.kicker), S.share.total(group(summary.total), summary.rank.title)];
    summary.rows.forEach((row, i) => {
      const filled = Math.max(0, Math.min(10, Math.round(row.points / 500)));
      lines.push(S.share.row(i + 1, '\u2588'.repeat(filled) + '\u2591'.repeat(10 - filled), group(row.points), km(row.km)));
    });
    lines.push(window.location.origin + window.location.pathname);
    return lines.join('\n');
  }

  async function copyResult() {
    if (!summary) return;
    const text = shareText();
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      // Older browsers and insecure origins: fall back to a selection copy.
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.className = 'visually-hidden';
      document.body.append(area);
      area.select();
      try {
        done = document.execCommand('copy');
      } catch {
        done = false;
      }
      area.remove();
      els.copy.focus({ preventScroll: true });
    }
    if (!done) return;
    els.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      els.toast.hidden = true;
    }, TOAST_MS);
  }

  // ----- Wiring.
  els.start.addEventListener('click', startNormal);
  els.daily.addEventListener('click', startDaily);
  els.next.addEventListener('click', primary);
  els.copy.addEventListener('click', copyResult);

  els.quit.addEventListener('click', () => {
    if (locked) return;
    abortJob();
    settleWaiters();
    leaveGlobe(() => enterStart(true), false);
  });

  els.playAgain.addEventListener('click', () => {
    if (locked || phase !== 'summary') return;
    // A finished daily leads on to an ordinary Landfall game.
    const nextMode = game ? game.mode : mode;
    const seed = randomSeed();
    leaveGlobe(() => newGame(seed, nextMode, null), true);
  });

  // A click on a ledger row turns the globe to that round's leg.
  els.ledger.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest('tr') : null;
    const index = row ? [...els.ledger.children].indexOf(row) : -1;
    if (phase !== 'summary' || locked || index < 0 || view.lost()) return;
    view.globe.frame_leg(index, view.reduced() ? 0 : LEG_MS);
    view.schedule();
  });

  els.changeSettings.addEventListener('click', () => {
    if (locked || phase !== 'summary') return;
    leaveGlobe(() => enterStart(true), false);
  });

  els.entry.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  els.retry.addEventListener('click', () => {
    if (!submit()) refocusField();
  });
  els.useOffline.addEventListener('click', () => {
    if (!canSubmit()) return;
    // The player chose the offline reader knowingly. It stays for the rest of this game.
    gameReader = offlineReader;
    if (!submit()) refocusField();
  });

  els.answer.addEventListener('input', () => {
    // A note about the last answer stops being true once the answer is edited. A failure keeps its line and buttons.
    if (job === null && els.interp.textContent !== '' && els.recover.isConnected === false) setStatus('');
    fieldChanged();
  });
  let composing = false;
  els.answer.addEventListener('compositionstart', () => {
    composing = true;
  });
  els.answer.addEventListener('compositionend', () => {
    composing = false;
  });
  els.answer.addEventListener('keydown', (e) => {
    // Enter that confirms an IME composition belongs to the IME, never to the form.
    if (e.key === 'Enter' && (composing || e.isComposing || e.keyCode === 229)) e.preventDefault();
  });

  const isTextField = (el) => el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'TEXTAREA'
    || (el.tagName === 'INPUT' && !['radio', 'checkbox', 'button', 'submit'].includes(el.type)));
  const activates = (el) => el instanceof HTMLElement && (['BUTTON', 'A', 'SUMMARY', 'SELECT'].includes(el.tagName) || el.tagName === 'INPUT');

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.repeat) {
      // A held Enter must not submit, skip and advance in one go.
      e.preventDefault();
      return;
    }
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return;
      // A focused button fires its own click, so the global key only acts when none has focus.
      if (phase === 'reveal' && !activates(e.target)) {
        e.preventDefault();
        primary();
      }
      return;
    }
    if ((phase === 'reveal' || phase === 'summary') && !locked && !isTextField(e.target) && view.key(e.key)) e.preventDefault();
  }, true);

  // A hidden tab gets no frames, so a running reveal is settled rather than left half done.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reveal.settle();
    else view.schedule();
  });

  if (debug) {
    installDebug({
      engine,
      view,
      state: () => {
        const target = game && phase !== 'start' ? game.target(Math.min(round, game.rounds - 1)) : null;
        const g = lastReading;
        return {
          phase,
          interpreting: job !== null,
          round: phase === 'start' || !game ? 0 : round + 1,
          seed: game ? game.seed : null,
          mode: game ? game.mode : mode,
          reader: game ? gameReader.kind : pageReader.kind,
          target,
          guess: g ? { status: g.status, label: g.label, lat: g.lat, lon: g.lon, radius_km: g.radius_km } : null,
          camera: view.camera(),
          total: game ? game.total() : 0,
          animating: view.animating(),
        };
      },
      answer(text) {
        if (!canSubmit()) return Promise.resolve();
        els.answer.value = String(text).slice(0, MAX_CHARS);
        fieldChanged();
        return new Promise((resolve) => {
          waiters.push(resolve);
          if (!submit()) settleWaiters();
        });
      },
      interpretAs(raw, text) {
        if (!canSubmit()) return Promise.resolve();
        const typed = cleanText(String(text === undefined ? els.answer.value : text)) || 'injected reading';
        els.answer.value = typed;
        fieldChanged();
        let reading;
        try {
          reading = validateReading(raw, raw && raw.reader === 'offline' ? 'offline' : 'injected');
        } catch {
          showFailure();
          return Promise.resolve();
        }
        applyReading(reading, typed);
        return Promise.resolve();
      },
    });
  }

  els.status.hidden = true;
  enterStart(false);
}

loadEngine(els.canvas).then(boot).catch((err) => {
  fail(err && err.kind);
  if (debug) console.info(`start-up failed: ${err && err.message}`);
});

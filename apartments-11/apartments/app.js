'use strict';

// Swipe through the apartment shortlist. Data: listings.json (snapshot built
// from Notion by tools/build_listings.py). Swipes live in localStorage only.

const STORE_KEY = 'a20r-apartments-v1';
const STATUSES = ['To contact', 'Interested', 'Contacted', 'Toured', 'Applied', 'Got it', 'Not available 😤', 'Not pursuing'];
const OPEN_STATUSES = ['To contact', 'Interested', 'Contacted', 'Toured', 'Applied', 'Got it'];
const STATUS_CLASS = {
  'To contact': 'st-todo', Interested: 'st-active', Contacted: 'st-active', Toured: 'st-active', Applied: 'st-active',
  'Got it': 'st-won', 'Not available 😤': 'st-done', 'Not pursuing': 'st-done',
};
const MAP_ZOOM = 15;
const SWIPE_AT = 110;

const $ = (sel) => document.querySelector(sel);
const fmt = (n) => (n == null ? '' : '$' + Math.round(n).toLocaleString('en-US'));

let listings = [];
let state = load();
let view = 'swipe';
let rentBounds = [3000, 7000];

function defaults() {
  return {
    decisions: {},
    history: [],
    filters: { statuses: OPEN_STATUSES.slice(), maxRent: null, minBeds: 0, dogs: 'any', hoods: null, showSeen: false },
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.decisions) return { ...defaults(), ...s, filters: { ...defaults().filters, ...s.filters } };
  } catch (_) { /* fall through */ }
  return defaults();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* private mode */ }
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== '') n.append(kid);
  return n;
}

// ── Filtering ──
function hoodOf(l) { return l.neighborhood || 'Unknown area'; }
function allHoods() { return [...new Set(listings.map(hoodOf))].sort(); }

function passesFilters(l, ignoreSeen = false) {
  const f = state.filters;
  if (!f.statuses.includes(l.status)) return false;
  if (f.maxRent != null && l.rent != null && l.rent > f.maxRent) return false;
  if (f.minBeds && (l.beds == null || l.beds < f.minBeds)) return false;
  if (f.dogs === 'yes' && l.dogClass !== 'yes') return false;
  if (f.dogs === 'notno' && l.dogClass === 'no') return false;
  if (f.hoods && !f.hoods.includes(hoodOf(l))) return false;
  if (!ignoreSeen && !f.showSeen && state.decisions[l.id]) return false;
  return true;
}

function deck() {
  const rank = (l) => (l.rank == null ? 99 : l.rank);
  const open = (l) => (OPEN_STATUSES.includes(l.status) ? 0 : 1);
  return listings
    .filter((l) => passesFilters(l))
    .sort((a, b) => open(a) - open(b) || rank(a) - rank(b) || (a.rent || 0) - (b.rent || 0));
}

// ── Map tiles (OpenStreetMap, slippy-map maths) ──
function worldPx(lat, lng, z) {
  const size = 256 * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
}
function mapFor(l) {
  const box = el('div', { class: 'map' });
  if (l.lat == null || l.lng == null) {
    box.append(el('div', { class: 'nomap' }, el('span', {}, hoodOf(l), el('small', { text: 'no map pin saved' }))));
    return box;
  }
  const [px, py] = worldPx(l.lat, l.lng, MAP_ZOOM);
  const tiles = el('div', { class: 'tiles' });
  const tx0 = Math.floor(px / 256), ty0 = Math.floor(py / 256);
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const tx = tx0 + dx, ty = ty0 + dy;
      const img = el('img', {
        alt: '', loading: 'lazy', decoding: 'async', draggable: 'false',
        src: `https://tile.openstreetmap.org/${MAP_ZOOM}/${tx}/${ty}.png`,
      });
      img.style.left = `${tx * 256 - px}px`;
      img.style.top = `${ty * 256 - py}px`;
      tiles.append(img);
    }
  }
  box.append(tiles, el('div', { class: 'pin', 'aria-hidden': 'true' }),
    el('a', { class: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener', text: '© OpenStreetMap' }));
  return box;
}

// ── Cards ──
function layoutLine(l) {
  const bits = [];
  if (l.beds != null) bits.push(`${l.beds} bd`);
  if (l.baths != null) bits.push(`${l.baths} ba`);
  if (l.sqft) bits.push(`${l.sqft.toLocaleString('en-US')} sq ft`);
  return bits.length ? bits.join(' · ') : l.layout;
}

// Photos are hotlinked from each listing site; links that fail to load are skipped.
const photoIdx = new Map();
const badPhotos = new Set();
function photosOf(l) { return (l.photos || []).filter((u) => !badPhotos.has(u)); }
function isTour(l) { return /matterport\.com/.test(l.listing || ''); }
function slideCount(l) { return photosOf(l).length + 1; } // last slide is the map

function photoImg(src, eager) {
  return el('img', {
    class: 'photo', referrerpolicy: 'no-referrer', alt: '', draggable: 'false', decoding: 'async',
    loading: eager ? 'eager' : 'lazy', src,
  });
}

function preload(src) {
  const i = new Image();
  i.referrerPolicy = 'no-referrer';
  i.onerror = () => badPhotos.add(src);
  i.src = src;
}

function showSlide(c, l, idx) {
  const photos = photosOf(l);
  const n = photos.length + 1;
  idx = Math.max(0, Math.min(n - 1, idx));
  photoIdx.set(l.id, idx);
  const frame = c.querySelector('.frame');
  if (idx < photos.length) {
    const img = photoImg(photos[idx], true);
    img.addEventListener('error', () => {
      badPhotos.add(photos[idx]);
      showSlide(c, l, Math.min(idx, photosOf(l).length));
    });
    frame.replaceChildren(img);
    if (photos[idx + 1]) preload(photos[idx + 1]);
  } else {
    frame.replaceChildren(mapFor(l));
  }
  c.querySelectorAll('.bars i').forEach((b, i) => b.classList.toggle('on', i === idx));
  const bars = c.querySelector('.bars');
  if (bars.children.length !== n) bars.replaceChildren(...Array.from({ length: n }, (_, i) => el('i', { class: i === idx ? 'on' : '' })));
  c.querySelector('.count').textContent = idx < photos.length ? `${idx + 1} / ${photos.length}` : (photos.length ? 'Map' : 'No photos');
  c.classList.toggle('on-map', idx >= photos.length);
}

function stepSlide(c, l, dir) {
  const n = slideCount(l);
  const cur = photoIdx.get(l.id) || 0;
  const next = cur + dir;
  if (next < 0 || next >= n) {
    c.classList.remove('nudge-l', 'nudge-r');
    void c.offsetWidth;
    c.classList.add(dir > 0 ? 'nudge-r' : 'nudge-l');
    return;
  }
  showSlide(c, l, next);
}

function card(l) {
  const facts = el('dl', { class: 'facts' });
  for (const [label, key] of [['Available', 'available'], ['Dogs', 'dogs'], ['Parking', 'parking'], ['Outdoor', 'outdoor'], ['Bikes', 'bikes'], ['Open house', 'openHouse']]) {
    if (l[key]) facts.append(el('div', { class: 'fact' }, el('dt', { text: label }), el('dd', { text: l[key], title: l[key] })));
  }
  const decided = state.decisions[l.id];
  const n = slideCount(l);
  const eyebrow = [l.neighborhood, l.rank != null ? `Rank ${l.rank}` : null].filter(Boolean).join(' · ');
  const c = el('article', { class: 'card', 'data-id': l.id, 'aria-label': l.address },
    el('div', { class: 'gallery' },
      el('div', { class: 'frame' }),
      el('div', { class: 'bars', 'aria-hidden': 'true' }, Array.from({ length: n }, () => el('i'))),
      el('div', { class: 'chips-top' },
        el('span', { class: `status ${STATUS_CLASS[l.status] || ''}`, text: l.status }),
        decided ? el('span', { class: `status decided-${decided.d}`, text: decided.d === 'keep' ? 'Kept' : 'Passed' }) : null,
        el('span', { class: 'spacer' }),
        isTour(l) ? el('span', { class: 'tag', text: '3D tour' }) : null,
        el('span', { class: 'count tag' })),
      el('button', { class: 'tap prev', 'aria-label': 'Previous photo', tabindex: '-1' }, el('span', { text: '‹' })),
      el('button', { class: 'tap next', 'aria-label': 'Next photo', tabindex: '-1' }, el('span', { text: '›' })),
      el('div', { class: 'shade', 'aria-hidden': 'true' }),
      el('div', { class: 'overlay' },
        eyebrow ? el('p', { class: 'eyebrow', text: eyebrow }) : null,
        el('h2', { class: 'addr', text: l.address }),
        el('p', { class: 'price-row' },
          el('span', { class: 'price' }, fmt(l.rent), el('small', { text: ' /mo' })),
          el('span', { class: 'layout', text: layoutLine(l) })))),
    el('div', { class: 'stamp keep', text: 'Keep' }),
    el('div', { class: 'stamp pass', text: 'Pass' }),
    el('div', { class: 'body' },
      facts,
      l.listing ? el('a', { class: 'open', href: l.listing, target: '_blank', rel: 'noopener noreferrer', text: isTour(l) ? 'Open the 3D tour →' : 'Open the listing →' }) : null));
  showSlide(c, l, photoIdx.get(l.id) || 0);
  return c;
}

function renderStack() {
  const stack = $('#stack');
  stack.replaceChildren();
  const d = deck();
  $('#left').textContent = d.length === 1 ? '1 place left' : `${d.length} places left`;
  $('#btn-keep').disabled = $('#btn-pass').disabled = d.length === 0;
  $('#btn-undo').disabled = state.history.length === 0;
  if (!d.length) {
    const anyMatch = listings.some((l) => passesFilters(l, true));
    stack.append(el('div', { class: 'empty' }, el('div', {},
      el('strong', { text: anyMatch ? 'All caught up' : 'Nothing matches' }),
      el('span', { text: anyMatch ? 'You have swiped every place that fits your filters.' : 'Loosen the filters to see more places.' }),
      el('br'),
      el('button', { class: 'pill grad', text: anyMatch ? 'See what you kept' : 'Open filters', onclick: () => (anyMatch ? setView('keep') : toggleFilters(true)) }))));
    return;
  }
  d.slice(0, 3).reverse().forEach((l, i, arr) => {
    const depth = arr.length - 1 - i;
    const c = card(l);
    if (depth === 0) { c.classList.add('top'); attachDrag(c, l); }
    else c.classList.add(`under-${depth}`);
    stack.append(c);
  });
}

// ── Swiping ──
function decide(l, d) {
  state.decisions[l.id] = { d, t: Date.now() };
  state.history = state.history.filter((id) => id !== l.id).concat(l.id).slice(-200);
  save();
}

function fling(c, l, dir) {
  c.classList.remove('dragging');
  c.style.transform = `translate(${dir * window.innerWidth}px, 40px) rotate(${dir * 30}deg)`;
  c.style.opacity = '0';
  decide(l, dir > 0 ? 'keep' : 'pass');
  updateCounts();
  setTimeout(renderStack, 220);
}

function swipeTop(dir) {
  const c = $('#stack .card.top');
  if (!c) return;
  const l = listings.find((x) => x.id === c.dataset.id);
  fling(c, l, dir);
}

function undo() {
  const id = state.history.pop();
  if (!id) return;
  delete state.decisions[id];
  save();
  updateCounts();
  renderStack();
}

function attachDrag(c, l) {
  let start = null, last = null, downOn = null;
  const keep = c.querySelector('.stamp.keep'), pass = c.querySelector('.stamp.pass');
  c.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a') || e.button > 0) return;
    start = last = { x: e.clientX, y: e.clientY, t: performance.now() };
    downOn = e.target;
    c.setPointerCapture(e.pointerId);
    c.classList.add('dragging');
  });
  c.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    last = { x: e.clientX, y: e.clientY, t: performance.now(), dx };
    c.style.transform = `translate(${dx}px, ${dy * 0.35}px) rotate(${dx / 18}deg)`;
    keep.style.opacity = Math.max(0, Math.min(1, dx / SWIPE_AT));
    pass.style.opacity = Math.max(0, Math.min(1, -dx / SWIPE_AT));
  });
  const end = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dt = Math.max(1, performance.now() - start.t);
    const fast = Math.abs(dx) > 40 && Math.abs(dx) / dt > 0.6;
    const moved = Math.hypot(dx, e.clientY - start.y);
    start = null;
    if (Math.abs(dx) > SWIPE_AT || fast) { fling(c, l, Math.sign(dx)); return; }
    if (moved < 8 && dt < 500 && downOn && downOn.closest('.gallery')) {
      const r = c.getBoundingClientRect();
      stepSlide(c, l, e.clientX - r.left < r.width * 0.4 ? -1 : 1);
    }
    c.classList.remove('dragging');
    c.style.transform = '';
    keep.style.opacity = pass.style.opacity = '0';
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}

// ── Lists ──
function updateCounts() {
  const n = { keep: 0, pass: 0 };
  for (const l of listings) { const d = state.decisions[l.id]; if (d) n[d.d]++; }
  $('#count-keep').textContent = n.keep;
  $('#count-pass').textContent = n.pass;
}

function listed(kind) {
  return listings
    .filter((l) => state.decisions[l.id] && state.decisions[l.id].d === kind)
    .sort((a, b) => (a.rent || 0) - (b.rent || 0));
}

function renderList() {
  const items = listed(view);
  const ol = $('#list');
  ol.replaceChildren();
  $('#list-empty').textContent = items.length ? `${items.length} ${view === 'keep' ? 'kept' : 'passed'}, cheapest first` : `Nothing ${view === 'keep' ? 'kept' : 'passed'} yet.`;
  $('#btn-copy').hidden = !items.length;
  for (const l of items) {
    const other = view === 'keep' ? 'pass' : 'keep';
    const thumb = photosOf(l)[0];
    ol.append(el('li', {},
      thumb ? el('img', { class: 'l-thumb', referrerpolicy: 'no-referrer', alt: '', loading: 'lazy', src: thumb, onerror: (e) => e.target.remove() }) : el('div', { class: 'l-thumb none', text: '⌂' }),
      el('div', { class: 'l-top' }, el('span', { class: 'l-addr', text: l.address }), el('span', { class: 'l-price', text: fmt(l.rent) })),
      el('div', { class: 'l-sub', text: [l.neighborhood, layoutLine(l), l.status].filter(Boolean).join(' · ') }),
      el('div', { class: 'l-act' },
        l.listing ? el('a', { href: l.listing, target: '_blank', rel: 'noopener noreferrer', text: 'Listing ↗' }) : null,
        el('button', { class: 'link', text: other === 'keep' ? 'Move to kept' : 'Move to passed', onclick: () => { decide(l, other); updateCounts(); renderList(); } }),
        el('button', { class: 'link', text: 'Swipe again', onclick: () => { delete state.decisions[l.id]; state.history = state.history.filter((id) => id !== l.id); save(); updateCounts(); renderList(); } }))));
  }
}

async function copyList() {
  const text = listed(view).map((l) => `${l.address}, ${fmt(l.rent)}/mo, ${[layoutLine(l), l.neighborhood].filter(Boolean).join(', ')}${l.listing ? `\n${l.listing}` : ''}`).join('\n\n');
  const btn = $('#btn-copy');
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
  catch (_) { btn.textContent = 'Copy failed'; }
  setTimeout(() => (btn.textContent = 'Copy list'), 1500);
}

function setView(v) {
  view = v;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  $('#view-swipe').hidden = v !== 'swipe';
  $('#view-list').hidden = v === 'swipe';
  if (v === 'swipe') renderStack(); else renderList();
}

// ── Filter UI ──
function toggleFilters(open) {
  const f = $('#filters');
  const show = open == null ? f.hidden : open;
  f.hidden = !show;
  $('#filter-toggle').setAttribute('aria-expanded', String(show));
  if (show) renderFilters();
}

function chip(label, pressed, onclick, count) {
  return el('button', { 'aria-pressed': String(pressed), onclick }, label, count != null ? el('span', { class: 'n', text: count }) : null);
}

function renderFilters() {
  const f = state.filters;
  const byStatus = {}, byHood = {};
  for (const l of listings) { byStatus[l.status] = (byStatus[l.status] || 0) + 1; byHood[hoodOf(l)] = (byHood[hoodOf(l)] || 0) + 1; }
  $('#f-status').replaceChildren(...STATUSES.filter((s) => byStatus[s]).map((s) =>
    chip(s, f.statuses.includes(s), () => {
      f.statuses = f.statuses.includes(s) ? f.statuses.filter((x) => x !== s) : f.statuses.concat(s);
      changed();
    }, byStatus[s])));

  const r = $('#f-rent');
  r.min = rentBounds[0]; r.max = rentBounds[1];
  r.value = f.maxRent == null ? rentBounds[1] : f.maxRent;
  $('#f-rent-out').textContent = f.maxRent == null ? 'any' : `${fmt(f.maxRent)}`;

  document.querySelectorAll('#f-beds button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === f.minBeds)));
  document.querySelectorAll('#f-dogs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === f.dogs)));

  const hoods = allHoods();
  $('#f-hood').replaceChildren(...hoods.map((h) =>
    chip(h, !f.hoods || f.hoods.includes(h), () => {
      const cur = f.hoods || hoods.slice();
      f.hoods = cur.includes(h) ? cur.filter((x) => x !== h) : cur.concat(h);
      if (f.hoods.length === hoods.length) f.hoods = null;
      changed();
    }, byHood[h])));
  $('#f-seen').checked = f.showSeen;
}

function changed() {
  save();
  renderFilters();
  if (view === 'swipe') renderStack();
}

function wireFilters() {
  $('#filter-toggle').addEventListener('click', () => toggleFilters());
  $('#f-done').addEventListener('click', () => toggleFilters(false));
  $('#f-rent').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    state.filters.maxRent = v >= rentBounds[1] ? null : v;
    changed();
  });
  $('#f-beds').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.filters.minBeds = Number(b.dataset.v); changed(); } });
  $('#f-dogs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.filters.dogs = b.dataset.v; changed(); } });
  $('#f-hood-all').addEventListener('click', () => { state.filters.hoods = null; changed(); });
  $('#f-hood-none').addEventListener('click', () => { state.filters.hoods = []; changed(); });
  $('#f-seen').addEventListener('change', (e) => { state.filters.showSeen = e.target.checked; changed(); });
  $('#f-reset').addEventListener('click', () => { state.filters = defaults().filters; changed(); });
}

// ── Boot ──
async function main() {
  wireFilters();
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $('#btn-keep').addEventListener('click', () => swipeTop(1));
  $('#btn-pass').addEventListener('click', () => swipeTop(-1));
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-copy').addEventListener('click', copyList);
  $('#btn-clear').addEventListener('click', () => {
    if (!window.confirm('Clear every keep and pass in this browser?')) return;
    state.decisions = {}; state.history = []; save(); updateCounts(); setView(view);
  });
  document.addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.closest('input, textarea, select');
    if (view !== 'swipe' || typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') swipeTop(1);
    else if (e.key === 'ArrowLeft') swipeTop(-1);
    else if (e.key === 'z' || e.key === 'Backspace') undo();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ') {
      const c = $('#stack .card.top');
      if (!c) return;
      e.preventDefault();
      stepSlide(c, listings.find((x) => x.id === c.dataset.id), e.key === 'ArrowUp' ? -1 : 1);
    }
  });

  try {
    const res = await fetch('listings.json', { cache: 'no-cache' });
    const data = await res.json();
    listings = data.listings || [];
    const rents = listings.map((l) => l.rent).filter((n) => n != null);
    if (rents.length) rentBounds = [Math.floor(Math.min(...rents) / 100) * 100, Math.ceil(Math.max(...rents) / 100) * 100];
    const when = data.updated ? new Date(data.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    $('#meta').textContent = `San Francisco · ${listings.length} places${when ? ` · ${when}` : ''}`;
  } catch (err) {
    $('#meta').textContent = 'Could not load listings.json';
  }
  updateCounts();
  setView('swipe');
}

main();

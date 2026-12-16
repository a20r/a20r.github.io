// Owner: W10. The tier a device starts on, the settings of each tier as data, and the ladder that takes settings away while frames stay slow.

export const TIER_NAMES = ['desktop', 'phone', 'low'];

// pixelRatio is a cap on the device ratio; far and lod in m; density, cards, cardSize and cover are factors; leaves, spray and dust are counts;
// shadow is the map size (0 for none, contact ellipses only); casters: 'all' | 'reduced' | 'none'; drone false: the high chase stands in for it
export const TIERS = {
  desktop: { pixelRatio: 2, far: 125, lod: 30, density: 1, cards: 1, cardSize: 1, cover: 1, shafts: true, mist: true, leaves: 140, spray: 96, dust: 12, shadow: 2048, casters: 'all', drone: true, textureSize: 1024 },
  phone: { pixelRatio: 2, far: 80, lod: 28, density: 1, cards: 0.6, cardSize: 1, cover: 1, shafts: true, mist: true, leaves: 100, spray: 64, dust: 8, shadow: 1024, casters: 'reduced', drone: true, textureSize: 1024 },
  low: { pixelRatio: 1.25, far: 60, lod: 24, density: 0.7, cards: 0.5, cardSize: 1.15, cover: 0.6, shafts: false, mist: false, leaves: 60, spray: 32, dust: 0, shadow: 0, casters: 'none', drone: false, textureSize: 512 },
};

// the most a whole frame may cost, all passes: [draw calls, triangles]
export const BUDGETS = { desktop: [310, 1050000], phone: [260, 800000], low: [215, 600000] };

const PHONE_SIDE = 600; // CSS px: a touch device whose shorter side is under this is a phone
const LOW_MEMORY = 4; // GB, as the browser reports it
const LOW_CORES = 4;

// touch: the device has a touch screen. shortSide: the shorter side of the window in CSS px (minSide is the same). android: the platform.
// A value the browser does not report counts for nothing. override: a tier name from the address, which wins.
export function pickTier({ touch = false, shortSide, minSide, android = false, deviceMemory, hardwareConcurrency, override = null } = {}) {
  if (TIER_NAMES.includes(override)) return override;
  // a weak Android phone is both; the low tier is the one made for it
  if (android && ((deviceMemory > 0 && deviceMemory <= LOW_MEMORY) || (hardwareConcurrency > 0 && hardwareConcurrency <= LOW_CORES))) return 'low';
  const side = shortSide === undefined ? minSide : shortSide;
  if (touch && side > 0 && side < PHONE_SIDE) return 'phone';
  return 'desktop';
}

// The tier of the device the page runs on. device: the browser's navigator or an object shaped like it, page: its window; either may be missing, as in node.
export function deviceTier(device, page, override = null) {
  const d = device || {};
  // the platform is read here because the five values the plan hands pickTier cannot tell an Android device from another
  const android = /Android/i.test(d.userAgent || '') || (!!d.userAgentData && d.userAgentData.platform === 'Android');
  return pickTier({
    touch: d.maxTouchPoints > 0,
    minSide: page ? Math.min(page.innerWidth, page.innerHeight) : undefined,
    android,
    deviceMemory: d.deviceMemory,
    hardwareConcurrency: d.hardwareConcurrency,
    override,
  });
}

// the detector of src/app/quality.js
const WINDOW = 30; // frames per measurement
const WINDOW_S = 3; // s, a measurement also ends here so a very slow device is not kept waiting
const MIN_FRAMES = 6;
const SLOW = 1 / 42; // s, average frame time that counts as slow
const HICCUP = 0.2; // s, a frame this long is a stall unless several come in a row
const STALLS = 3;
const GAIN = 0.08; // a step that shortens the frame by less than this share is undone, and the next rung is tried in its place
const FLOOR = 1 / 30; // s, slower than this on the last rung and the readout says so
const NEAR = 0.05; // a step that would lower the pixel ratio by no more than this is not worth taking
const CASTERS = ['none', 'reduced', 'all']; // cheapest first

// The rungs of the plan in order; a rung the plan takes in two steps has two rows.
// done: the settings already hold what the step would bring, so it is skipped. set: the step. device: the pixel ratio of the screen.
const RUNGS = [
  { rung: 1, done: (s) => s.pixelRatio <= 1.5 + NEAR, set: (s) => { s.pixelRatio = 1.5; } },
  { rung: 2, done: (s) => !s.shafts && !s.mist && s.dust === 0, set: (s) => { s.shafts = false; s.mist = false; s.dust = 0; } },
  { rung: 3, done: (s) => s.cards <= 0.6 && s.far <= 80, set: (s) => { s.cards = Math.min(s.cards, 0.6); s.far = Math.min(s.far, 80); s.lod = Math.min(s.lod, 28); } },
  { rung: 4, done: (s) => s.casters !== 'all', set: (s) => { s.casters = 'reduced'; } },
  { rung: 5, done: (s) => s.pixelRatio <= 1.25 + NEAR, set: (s) => { s.pixelRatio = 1.25; } },
  // falling leaves are halved, never switched off
  { rung: 6, done: (s) => s.cover <= 0.6, set: (s) => { s.cover = 0.6; s.spray = Math.ceil(s.spray / 2); s.leaves = Math.ceil(s.leaves / 2); } },
  { rung: 7, done: (s) => s.far <= 60 && s.density <= 0.7 && s.cards <= 0.5, set: (s) => { s.far = 60; s.lod = 24; s.density = 0.7; s.cards = 0.5; s.cardSize = 1.15; } },
  { rung: 8, done: (s) => s.shadow <= 512, set: (s) => { s.shadow = 512; } },
  { rung: 8, done: (s) => s.shadow === 0, set: (s) => { s.shadow = 0; s.casters = 'none'; } },
  { rung: 9, done: (s) => s.pixelRatio <= 1 + NEAR, set: (s) => { s.pixelRatio = 1; } },
  { rung: 9, done: (s, device) => s.pixelRatio <= 0.75 * Math.min(1, device) + NEAR, set: (s, device) => { s.pixelRatio = 0.75 * Math.min(1, device); } },
];

// apply(state) is called after every step down or back, never at creation: the caller installs ladder.state itself on entry. locked: a tier forced from the address, which never steps.
// deviceRatio: the pixel ratio of the screen; with it state.pixelRatio is the ratio to render at and steps that would not lower it are skipped, without it a cap.
export function createLadder({ tier = 'desktop', apply = () => {}, locked = false, deviceRatio = Infinity } = {}) {
  const name = TIER_NAMES.includes(tier) ? tier : 'desktop';
  const device = deviceRatio > 0 ? deviceRatio : Infinity;
  // the settings in force, one object per step so what was applied earlier still reads as it did; kept[0] is the tier preset
  const kept = [{ tier: name, ...TIERS[name] }];
  kept[0].pixelRatio = Math.min(kept[0].pixelRatio, device);
  const numbers = [0];
  let next = 0; // the first row of RUNGS not yet tried
  let frames = 0;
  let sum = 0;
  let stalls = 0;
  let skip = 2; // windows to ignore: start-up and the frames right after a change
  let slow = 0;
  let trial = 0; // the frame time before the step under trial, 0 while none is
  const stopped = !!locked;
  let tooSlow = false;

  // the next row that would change the settings in force, or RUNGS.length
  function pending() {
    const state = kept[kept.length - 1];
    while (next < RUNGS.length && RUNGS[next].done(state, device)) next++;
    return next;
  }

  function settle() {
    skip = 1;
    apply(kept[kept.length - 1]);
  }

  // elapsed: real seconds since the last frame
  function sample(elapsed) {
    if (stopped || !(elapsed >= 0) || elapsed === Infinity) return;
    if (elapsed > HICCUP) {
      // one long frame is a shader compile or a collected heap; a run of them is the frame rate
      if (++stalls < STALLS) return;
    } else {
      stalls = 0;
    }
    sum += elapsed;
    if (++frames < WINDOW && (sum < WINDOW_S || frames < MIN_FRAMES)) return;
    const avg = sum / frames;
    frames = 0;
    sum = 0;
    if (skip > 0) {
      skip--;
      return;
    }
    if (trial > 0) {
      const gained = avg <= trial * (1 - GAIN);
      trial = 0;
      slow = 0;
      if (!gained) {
        // this step bought nothing: back to what was there, and the next slow windows try the rung after it
        kept.pop();
        numbers.pop();
        settle();
      }
      tooSlow = pending() === RUNGS.length && avg > FLOOR;
      return;
    }
    const left = pending() < RUNGS.length;
    tooSlow = !left && avg > FLOOR;
    slow = avg > SLOW ? slow + 1 : 0;
    if (slow >= 2 && left) {
      const row = RUNGS[next++];
      const state = { ...kept[kept.length - 1] };
      row.set(state, device);
      kept.push(state);
      numbers.push(row.rung);
      trial = avg;
      settle();
    }
  }

  // One tier down at once for a device whose entry was too slow (DESIGN 10.5): the next preset, kept cheaper where the settings already were; false when locked or lowest.
  function drop() {
    const now = kept[kept.length - 1];
    const at = TIER_NAMES.indexOf(now.tier);
    if (stopped || at < 0 || at >= TIER_NAMES.length - 1) return false;
    const lower = TIER_NAMES[at + 1];
    const state = { tier: lower, ...TIERS[lower] };
    for (const key of Object.keys(state)) {
      const was = now[key];
      if (typeof was === 'number' && key !== 'cardSize' && was < state[key]) state[key] = was;
      else if (was === false) state[key] = false;
    }
    if (now.cards < TIERS[lower].cards) state.cardSize = now.cardSize;
    if (CASTERS.indexOf(now.casters) < CASTERS.indexOf(state.casters)) state.casters = now.casters;
    state.pixelRatio = Math.min(state.pixelRatio, device);
    kept.push(state);
    numbers.push(0);
    next = 0;
    trial = 0;
    slow = 0;
    settle();
    return true;
  }

  // After the tab was hidden or the scene entered, the next frames say nothing about speed.
  function rest() {
    frames = 0;
    sum = 0;
    stalls = 0;
    skip = Math.max(skip, 1);
  }

  return {
    // 0 is the tier preset; each step down that is in force adds one
    get rung() { return kept.length - 1; },
    // the number the plan gives the last step in force, 1 to 9; 0 on the tier preset
    get planRung() { return numbers[numbers.length - 1]; },
    get state() { return kept[kept.length - 1]; },
    // the tier whose preset the settings in force started from: the device's, or a lower one after drop()
    get tier() { return kept[kept.length - 1].tier; },
    // no rung is left to try below this one
    get bottom() { return pending() === RUNGS.length; },
    // forced from the address: such a ladder never steps
    get locked() { return stopped; },
    // every rung has been tried and the scene still runs under 30 frames per second
    get tooSlow() { return tooSlow; },
    sample,
    rest,
    drop,
  };
}

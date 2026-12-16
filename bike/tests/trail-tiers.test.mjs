// The trail's tiers: which tier a device starts on, the settings of each tier, and the ladder that steps them down while frames stay slow.

import test from 'node:test';
import assert from 'node:assert/strict';
import { TIER_NAMES, TIERS, pickTier, deviceTier, createLadder } from '../src/trail/tiers.js';

const FRAMES = 30; // frames in a measurement at ordinary frame rates
const QUICK = 1 / 60;
const SLUGGISH = 1 / 30;

// n frames of dt seconds
function feed(ladder, dt, n = FRAMES) {
  for (let i = 0; i < n; i++) ladder.sample(dt);
}

// A ladder with a record of every apply call.
function make(options = {}) {
  const applied = [];
  const ladder = createLadder({ ...options, apply: (state) => applied.push(state) });
  return { ladder, applied };
}

// A device that stays slow whatever is taken away: every step down shortens the frame by `gain`, from 0.15 s.
// Walks the ladder to the bottom and returns the plan's number and the state of every step.
function descend(options, gain = 0.1) {
  const { ladder, applied } = make(options);
  const frame = () => 0.15 * (1 - gain) ** ladder.rung;
  const path = [];
  for (let guard = 0; guard < 400 && !ladder.bottom && !ladder.locked; guard++) {
    const before = ladder.rung;
    feed(ladder, frame());
    if (ladder.rung !== before) path.push({ rung: ladder.planRung, state: ladder.state });
  }
  // the windows after the last step: its trial, and enough more to show nothing else moves
  for (let i = 0; i < 6; i++) feed(ladder, frame());
  return { ladder, applied, path };
}

// the keys of b that differ from a
function changes(a, b) {
  const out = {};
  for (const key of Object.keys(b)) if (a[key] !== b[key]) out[key] = b[key];
  return out;
}

// ------------------------------------------------------------- the tiers

test('trail tiers: the three presets hold the values of the plan', () => {
  assert.deepEqual(TIER_NAMES, ['desktop', 'phone', 'low']);
  assert.deepEqual(Object.keys(TIERS), TIER_NAMES);
  // rows of the plan's table: pixel ratio, far and level-of-detail distance, tree density, crown cards and their size, cover range,
  // shafts, mist, dust, falling leaves, spray, shadow map, casters, drone, texture size
  const table = {
    desktop: [2, 125, 30, 1, 1, 1, 1, true, true, 12, 140, 96, 2048, 'all', true, 1024],
    phone: [2, 80, 28, 1, 0.6, 1, 1, true, true, 8, 100, 64, 1024, 'reduced', true, 1024],
    low: [1.25, 60, 24, 0.7, 0.5, 1.15, 0.6, false, false, 0, 60, 32, 0, 'none', false, 512],
  };
  const keys = ['pixelRatio', 'far', 'lod', 'density', 'cards', 'cardSize', 'cover', 'shafts', 'mist', 'dust', 'leaves', 'spray', 'shadow', 'casters', 'drone', 'textureSize'];
  for (const name of TIER_NAMES) {
    assert.deepEqual(Object.keys(TIERS[name]).sort(), [...keys].sort(), `${name} has every setting and no other`);
    assert.deepEqual(keys.map((key) => TIERS[name][key]), table[name], name);
  }
  // each tier is no heavier than the one before it
  for (const key of ['pixelRatio', 'far', 'lod', 'density', 'cards', 'cover', 'dust', 'leaves', 'spray', 'shadow', 'textureSize']) {
    assert.ok(TIERS.desktop[key] >= TIERS.phone[key] && TIERS.phone[key] >= TIERS.low[key], key);
  }
});

test('trail tiers: pickTier gives the tier of the plan for representative devices', () => {
  const devices = [
    ['a laptop', { touch: false, shortSide: 800, android: false, deviceMemory: 8, hardwareConcurrency: 8 }, 'desktop'],
    ['a desktop browser that reports no memory', { touch: false, shortSide: 1080, android: false, hardwareConcurrency: 12 }, 'desktop'],
    ['an old laptop with 4 GB and 2 cores', { touch: false, shortSide: 768, android: false, deviceMemory: 4, hardwareConcurrency: 2 }, 'desktop'],
    ['a laptop with a touch screen', { touch: true, shortSide: 900, android: false, deviceMemory: 8, hardwareConcurrency: 8 }, 'desktop'],
    ['a narrow desktop window', { touch: false, shortSide: 400, android: false, deviceMemory: 8, hardwareConcurrency: 8 }, 'desktop'],
    ['an iPhone, which reports neither memory nor platform', { touch: true, shortSide: 390, android: false, hardwareConcurrency: 6 }, 'phone'],
    ['an iPhone with 4 cores reported', { touch: true, shortSide: 375, android: false, hardwareConcurrency: 4 }, 'phone'],
    ['an iPad', { touch: true, shortSide: 820, android: false, hardwareConcurrency: 8 }, 'desktop'],
    ['a flagship Android phone', { touch: true, shortSide: 412, android: true, deviceMemory: 8, hardwareConcurrency: 8 }, 'phone'],
    ['a mid-range Android phone with 4 GB', { touch: true, shortSide: 393, android: true, deviceMemory: 4, hardwareConcurrency: 8 }, 'low'],
    ['an Android phone with 2 GB', { touch: true, shortSide: 360, android: true, deviceMemory: 2, hardwareConcurrency: 8 }, 'low'],
    ['an Android phone with 4 cores', { touch: true, shortSide: 360, android: true, deviceMemory: 8, hardwareConcurrency: 4 }, 'low'],
    ['an Android tablet with 4 GB', { touch: true, shortSide: 800, android: true, deviceMemory: 4, hardwareConcurrency: 8 }, 'low'],
    ['an Android tablet with 8 GB', { touch: true, shortSide: 800, android: true, deviceMemory: 8, hardwareConcurrency: 8 }, 'desktop'],
    ['an Android browser that reports nothing', { touch: true, shortSide: 412, android: true }, 'phone'],
    ['a phone held sideways: its shorter side counts', { touch: true, shortSide: 390, android: false }, 'phone'],
    ['a touch device exactly 600 wide', { touch: true, shortSide: 600, android: false }, 'desktop'],
    ['a touch device 599 wide', { touch: true, shortSide: 599, android: false }, 'phone'],
  ];
  for (const [what, device, tier] of devices) assert.equal(pickTier(device), tier, what);
  // the address wins over the device and an unknown name is no override
  for (const name of TIER_NAMES) {
    assert.equal(pickTier({ touch: true, shortSide: 360, android: true, deviceMemory: 2, hardwareConcurrency: 4, override: name }), name);
    assert.equal(pickTier({ override: name }), name);
  }
  for (const override of ['ultra', '', 'Desktop', null, undefined, 3]) {
    assert.equal(pickTier({ touch: true, shortSide: 390, override }), 'phone', `override ${override}`);
  }
  // minSide is the name the contract gives the shorter side
  assert.equal(pickTier({ touch: true, minSide: 390 }), 'phone');
  assert.equal(pickTier({ touch: true, minSide: 900 }), 'desktop');
  assert.equal(pickTier({ touch: true, shortSide: 390, minSide: 900 }), 'phone', 'shortSide wins');
  // nothing known, or nothing usable: the full scene, and the ladder sorts it out
  assert.equal(pickTier(), 'desktop');
  assert.equal(pickTier({}), 'desktop');
  assert.equal(pickTier({ touch: true }), 'desktop');
  assert.equal(pickTier({ touch: true, shortSide: NaN, android: true, deviceMemory: NaN, hardwareConcurrency: null }), 'desktop');
  assert.equal(pickTier({ touch: true, shortSide: null, android: true, deviceMemory: null, hardwareConcurrency: 0 }), 'desktop');
});

test('trail tiers: deviceTier reads the tier from what a browser reports, the platform included', () => {
  const chrome = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  const firefox = 'Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0';
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  const devices = [
    ['a 4 GB Android phone', { userAgent: chrome, maxTouchPoints: 5, deviceMemory: 4, hardwareConcurrency: 8 }, { innerWidth: 393, innerHeight: 851 }, 'low'],
    ['a 2 GB Android phone held sideways', { userAgent: chrome, maxTouchPoints: 5, deviceMemory: 2, hardwareConcurrency: 4 }, { innerWidth: 800, innerHeight: 360 }, 'low'],
    ['an Android phone in a browser that reports no memory, with 4 cores', { userAgent: firefox, maxTouchPoints: 5, hardwareConcurrency: 4 }, { innerWidth: 360, innerHeight: 760 }, 'low'],
    ['an Android phone known by its platform alone', { userAgent: '', userAgentData: { platform: 'Android' }, maxTouchPoints: 5, deviceMemory: 4, hardwareConcurrency: 8 }, { innerWidth: 393, innerHeight: 851 }, 'low'],
    ['a flagship Android phone', { userAgent: chrome, maxTouchPoints: 5, deviceMemory: 8, hardwareConcurrency: 8 }, { innerWidth: 412, innerHeight: 915 }, 'phone'],
    ['an Android phone that reports nothing else', { userAgent: firefox, maxTouchPoints: 5 }, { innerWidth: 412, innerHeight: 915 }, 'phone'],
    ['an Android tablet with 8 GB', { userAgent: chrome, maxTouchPoints: 5, deviceMemory: 8, hardwareConcurrency: 8 }, { innerWidth: 1280, innerHeight: 800 }, 'desktop'],
    ['an iPhone with 4 cores reported', { userAgent: safari, maxTouchPoints: 5, hardwareConcurrency: 4 }, { innerWidth: 390, innerHeight: 844 }, 'phone'],
    ['a laptop', { userAgent: mac, maxTouchPoints: 0, deviceMemory: 8, hardwareConcurrency: 8 }, { innerWidth: 1440, innerHeight: 900 }, 'desktop'],
    ['an old laptop with 4 GB and 2 cores', { userAgent: mac, maxTouchPoints: 0, deviceMemory: 4, hardwareConcurrency: 2 }, { innerWidth: 1280, innerHeight: 720 }, 'desktop'],
    ['a laptop on Linux, whose name the Android pattern must not match', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', userAgentData: { platform: 'Linux' }, maxTouchPoints: 0, deviceMemory: 4, hardwareConcurrency: 4 }, { innerWidth: 1280, innerHeight: 720 }, 'desktop'],
  ];
  for (const [what, device, page, tier] of devices) {
    assert.equal(deviceTier(device, page), tier, what);
    // the address wins over the device, and a name that is no tier does not
    for (const name of TIER_NAMES) assert.equal(deviceTier(device, page, name), name, `${what}, ${name} asked for`);
    for (const other of ['ultra', '', undefined, null]) assert.equal(deviceTier(device, page, other), tier, `${what}, ${other} asked for`);
  }
  // node has no window and may have no navigator: the full scene
  assert.equal(deviceTier(null, null), 'desktop');
  assert.equal(deviceTier(undefined, undefined, 'low'), 'low');
  assert.equal(deviceTier({ userAgent: chrome, maxTouchPoints: 5, deviceMemory: 4 }, null), 'low', 'a weak Android device is low whatever its window');
  assert.equal(deviceTier({ userAgent: safari, maxTouchPoints: 5 }, null), 'desktop', 'no window, no shorter side');
  assert.equal(deviceTier({ userAgent: safari, maxTouchPoints: 5 }, { innerWidth: NaN, innerHeight: 0 }), 'desktop');
});

// ------------------------------------------------------------ the ladder

test('trail tiers: a new ladder holds the tier preset and has called nothing', () => {
  for (const name of TIER_NAMES) {
    const { ladder, applied } = make({ tier: name });
    assert.deepEqual(ladder.state, { tier: name, ...TIERS[name] });
    assert.equal(ladder.rung, 0);
    assert.equal(ladder.planRung, 0);
    assert.equal(ladder.locked, false);
    assert.equal(ladder.bottom, false);
    assert.equal(ladder.tooSlow, false);
    assert.equal(applied.length, 0, 'the caller installs the first state itself');
    assert.notEqual(ladder.state, TIERS[name], 'the preset itself is not handed out');
  }
  assert.equal(createLadder().state.tier, 'desktop');
  assert.equal(createLadder({ tier: 'nothing' }).state.tier, 'desktop');
  // with the pixel ratio of the screen, the state holds the ratio to render at
  assert.equal(createLadder({ tier: 'desktop', deviceRatio: 3 }).state.pixelRatio, 2);
  assert.equal(createLadder({ tier: 'desktop', deviceRatio: 1 }).state.pixelRatio, 1);
  assert.equal(createLadder({ tier: 'low', deviceRatio: 1 }).state.pixelRatio, 1);
  assert.equal(createLadder({ tier: 'low', deviceRatio: 2.6 }).state.pixelRatio, 1.25);
  for (const deviceRatio of [NaN, 0, -1, undefined, null]) assert.equal(createLadder({ tier: 'phone', deviceRatio }).state.pixelRatio, 2);
});

test('trail tiers: the ladder steps down after two slow windows, once the two windows of start-up are over', () => {
  const { ladder, applied } = make({ tier: 'desktop' });
  feed(ladder, SLUGGISH, 2 * FRAMES);
  assert.equal(ladder.rung, 0, 'the first two windows are start-up');
  feed(ladder, SLUGGISH);
  assert.equal(ladder.rung, 0, 'one slow window is not enough');
  feed(ladder, SLUGGISH, FRAMES - 1);
  assert.equal(ladder.rung, 0);
  ladder.sample(SLUGGISH);
  assert.equal(ladder.rung, 1, 'the second one steps down');
  assert.equal(ladder.planRung, 1);
  assert.equal(applied.length, 1);
  assert.equal(applied[0], ladder.state, 'apply is handed the new state');
  assert.deepEqual(changes({ tier: 'desktop', ...TIERS.desktop }, ladder.state), { pixelRatio: 1.5 });

  // a quick window between two slow ones starts the count again
  const other = make({ tier: 'desktop' });
  feed(other.ladder, SLUGGISH, 3 * FRAMES);
  feed(other.ladder, QUICK);
  feed(other.ladder, SLUGGISH);
  assert.equal(other.ladder.rung, 0);
  feed(other.ladder, SLUGGISH);
  assert.equal(other.ladder.rung, 1);

  // slow means an average frame above 1/42 s
  for (const [dt, steps] of [[1 / 43, false], [1 / 41, true], [QUICK, false]]) {
    const made = make({ tier: 'desktop' });
    feed(made.ladder, dt, 4 * FRAMES);
    assert.equal(made.ladder.rung, steps ? 1 : 0, `frames of 1/${Math.round(1 / dt)} s`);
    feed(made.ladder, dt, 60 * FRAMES);
    assert.equal(made.applied.length, steps ? 22 : 0, 'frames that never get shorter: every step is tried and undone');
    assert.equal(made.ladder.rung, 0);
  }
});

test('trail tiers: a window is 30 frames, or 3 s with 6 frames at the least, and single long frames are left out', () => {
  // the frame at which the first step comes: two windows of start-up and two slow ones
  const firstStep = (dt) => {
    const { ladder } = make({ tier: 'desktop' });
    for (let n = 1; n <= 1000; n++) {
      ladder.sample(dt);
      if (ladder.rung > 0) return n;
    }
    return Infinity;
  };
  assert.equal(firstStep(SLUGGISH), 4 * 30);
  assert.equal(firstStep(1 / 20), 4 * 30);
  // 16 frames of 0.19 s are 3.04 s
  assert.equal(firstStep(0.19), 4 * 16);
  // frames of 0.7 s are stalls: the first two are dropped, and five of them pass 3 s but a window needs six
  assert.equal(firstStep(0.7), 2 + 4 * 6);

  // one frame of a second in every thirty would make the average slow if it counted
  const { ladder, applied } = make({ tier: 'desktop' });
  for (let i = 0; i < 40; i++) {
    feed(ladder, 1 / 50, FRAMES - 1);
    ladder.sample(1);
  }
  assert.equal(ladder.rung, 0);
  // two in a row are still stalls; three in a row are the frame rate
  for (let i = 0; i < 40; i++) {
    feed(ladder, 1 / 50, FRAMES - 2);
    feed(ladder, 1, 2);
  }
  assert.equal(ladder.rung, 0);
  assert.equal(applied.length, 0);
  // times that are no times are left out too
  for (const bad of [NaN, -1, Infinity, undefined]) feed(ladder, bad, 10 * FRAMES);
  assert.equal(ladder.rung, 0);
});

test('trail tiers: a step that gained under 8 percent is undone and the next rung is tried; one that gained more is kept', () => {
  for (const [after, kept] of [[0.95, false], [0.93, false], [0.91, true], [0.5, true], [1.2, false]]) {
    const { ladder, applied } = make({ tier: 'desktop' });
    const before = 0.04;
    feed(ladder, before, 4 * FRAMES);
    assert.equal(ladder.rung, 1);
    // the window right after the change is not measured, however it went
    feed(ladder, 0.09);
    assert.equal(ladder.rung, 1);
    assert.equal(ladder.locked, false);
    feed(ladder, before * after);
    assert.equal(ladder.rung, kept ? 1 : 0, `frames ${after} as long as before`);
    assert.equal(ladder.locked, false, 'only the address locks a ladder');
    assert.equal(applied.length, kept ? 1 : 2);
    if (kept) continue;
    assert.equal(applied[1], ladder.state, 'the undo is applied');
    assert.deepEqual(ladder.state, { tier: 'desktop', ...TIERS.desktop });
    assert.equal(ladder.planRung, 0);
    assert.equal(ladder.bottom, false, 'ten more steps are left to try');
    // the window after the undo is not measured, then two slow windows try the rung after the one that failed, not the same one again
    feed(ladder, before, 2 * FRAMES);
    assert.equal(ladder.rung, 0);
    feed(ladder, before);
    assert.equal(ladder.rung, 1);
    assert.equal(ladder.planRung, 2, 'rung 1 is not tried twice');
    assert.deepEqual(changes({ tier: 'desktop', ...TIERS.desktop }, ladder.state), { shafts: false, mist: false, dust: 0 });
  }
  // a device nothing helps: every step is tried once and undone, then the ladder rests on the preset and says the scene is slow
  const stuck = make({ tier: 'desktop' });
  feed(stuck.ladder, 0.1, 60 * FRAMES);
  assert.equal(stuck.ladder.rung, 0);
  assert.equal(stuck.ladder.bottom, true);
  assert.equal(stuck.ladder.tooSlow, true);
  assert.equal(stuck.ladder.locked, false);
  assert.equal(stuck.applied.length, 22, 'eleven steps and eleven undos');
  for (let i = 1; i < 22; i += 2) assert.equal(stuck.applied[i], stuck.ladder.state, 'every undo puts the preset back');
  assert.deepEqual(stuck.ladder.state, { tier: 'desktop', ...TIERS.desktop });
  assert.deepEqual(changes(stuck.ladder.state, stuck.applied[20]), { pixelRatio: 0.75 }, 'each step is tried by itself on the settings in force');
  feed(stuck.ladder, 0.1, 40 * FRAMES);
  stuck.ladder.rest();
  feed(stuck.ladder, 0.1, 40 * FRAMES);
  assert.equal(stuck.applied.length, 22, 'and nothing is tried again');
  feed(stuck.ladder, QUICK, 2 * FRAMES);
  assert.equal(stuck.ladder.tooSlow, false);
  // a kept step needs two more slow windows before the next
  const { ladder } = make({ tier: 'desktop' });
  feed(ladder, 0.04, 4 * FRAMES);
  feed(ladder, 0.03, 2 * FRAMES);
  assert.equal(ladder.rung, 1, 'the window after the change and the trial');
  feed(ladder, 0.03);
  assert.equal(ladder.rung, 1);
  feed(ladder, 0.03);
  assert.equal(ladder.rung, 2);
  // and it stays where the frames are quick again
  feed(ladder, QUICK, 40 * FRAMES);
  assert.equal(ladder.rung, 2, 'the ladder never climbs');
});

test('trail tiers: the desktop ladder takes the nine rungs of the plan in order, eleven steps in all', () => {
  const { ladder, applied, path } = descend({ tier: 'desktop' });
  assert.deepEqual(path.map((p) => p.rung), [1, 2, 3, 4, 5, 6, 7, 8, 8, 9, 9]);
  assert.equal(ladder.rung, 11);
  assert.equal(ladder.bottom, true);
  assert.equal(ladder.locked, false);
  assert.equal(applied.length, 11);
  const steps = [{ tier: 'desktop', ...TIERS.desktop }, ...path.map((p) => p.state)];
  const diffs = steps.slice(1).map((state, i) => changes(steps[i], state));
  assert.deepEqual(diffs, [
    { pixelRatio: 1.5 },
    { shafts: false, mist: false, dust: 0 },
    { far: 80, lod: 28, cards: 0.6 },
    { casters: 'reduced' },
    { pixelRatio: 1.25 },
    { cover: 0.6, leaves: 70, spray: 48 },
    { far: 60, lod: 24, density: 0.7, cards: 0.5, cardSize: 1.15 },
    { shadow: 512 },
    { shadow: 0, casters: 'none' },
    { pixelRatio: 1 },
    { pixelRatio: 0.75 },
  ]);
  // the states are not one object changed in place: what was applied earlier still reads as it did
  assert.equal(applied[0].pixelRatio, 1.5);
  assert.equal(applied[0].shafts, true);
  assert.equal(new Set(applied).size, 11);
  // at the bottom the forest of the low tier, with the desktop's textures and drone
  const { pixelRatio, leaves, spray, drone, textureSize, tier, ...rest } = ladder.state;
  const { pixelRatio: p, leaves: l, spray: s, drone: d, textureSize: t, ...low } = TIERS.low;
  assert.deepEqual(rest, low);
  assert.deepEqual([tier, drone, textureSize], ['desktop', true, 1024]);
});

test('trail tiers: rungs the preset already satisfies are skipped, and so are pixel ratios the screen does not have', () => {
  const rungs = (options) => descend(options).path.map((p) => p.rung);
  // the phone starts with the cards, the far distance and the casters of rungs 3 and 4
  assert.deepEqual(rungs({ tier: 'phone' }), [1, 2, 5, 6, 7, 8, 8, 9, 9]);
  // the low tier is rungs 1 to 8 already: only the pixel ratio is left
  assert.deepEqual(rungs({ tier: 'low' }), [9, 9]);
  const phone = descend({ tier: 'phone' });
  assert.deepEqual(changes({ tier: 'phone', ...TIERS.phone }, phone.path[0].state), { pixelRatio: 1.5 });
  assert.deepEqual(changes(phone.path[2].state, phone.path[3].state), { cover: 0.6, leaves: 50, spray: 32 });
  assert.deepEqual(changes(phone.path[4].state, phone.path[5].state), { shadow: 512 });
  const low = descend({ tier: 'low' });
  assert.deepEqual(low.path.map((p) => changes({ tier: 'low', ...TIERS.low }, p.state)), [{ pixelRatio: 1 }, { pixelRatio: 0.75 }]);

  // a screen of ratio 1 has nothing to give on rungs 1, 5 and the first half of 9
  assert.deepEqual(rungs({ tier: 'desktop', deviceRatio: 1 }), [2, 3, 4, 6, 7, 8, 8, 9]);
  assert.deepEqual(rungs({ tier: 'low', deviceRatio: 1 }), [9]);
  assert.equal(descend({ tier: 'desktop', deviceRatio: 1 }).ladder.state.pixelRatio, 0.75);
  // a screen of ratio 1.5 skips rung 1 only; ratios of 2 and more take every rung
  assert.deepEqual(rungs({ tier: 'desktop', deviceRatio: 1.5 }), [2, 3, 4, 5, 6, 7, 8, 8, 9, 9]);
  assert.deepEqual(rungs({ tier: 'desktop', deviceRatio: 2 }), [1, 2, 3, 4, 5, 6, 7, 8, 8, 9, 9]);
  assert.deepEqual(rungs({ tier: 'phone', deviceRatio: 3 }), [1, 2, 5, 6, 7, 8, 8, 9, 9]);
  // below 1 the last step is three quarters of what the screen has
  const small = descend({ tier: 'desktop', deviceRatio: 0.8 });
  assert.deepEqual(small.path.map((p) => p.rung), [2, 3, 4, 6, 7, 8, 8, 9]);
  assert.ok(Math.abs(small.ladder.state.pixelRatio - 0.6) < 1e-12);
  // every step lowers the ratio it renders at or leaves it alone
  for (const deviceRatio of [0.8, 1, 1.25, 1.5, 2, 3, undefined]) {
    for (const tier of TIER_NAMES) {
      let last = createLadder({ tier, deviceRatio }).state.pixelRatio;
      for (const { state } of descend({ tier, deviceRatio }).path) {
        assert.ok(state.pixelRatio <= last, `${tier} at ratio ${deviceRatio}`);
        last = state.pixelRatio;
      }
    }
  }
});

test('trail tiers: no rung drops what the plan says is never dropped', () => {
  const keys = Object.keys({ tier: '', ...TIERS.desktop }).sort();
  let checked = 0;
  for (const tier of TIER_NAMES) {
    for (const deviceRatio of [undefined, 1, 2, 3]) {
      const { path, ladder } = descend({ tier, deviceRatio });
      assert.equal(ladder.bottom, true);
      for (const { state, rung } of path) {
        // fog, the cookie, the sky, the grade, tread leaves, windrows, sap lines, the walls and the bridge have no setting at all
        assert.deepEqual(Object.keys(state).sort(), keys, 'no rung adds a switch');
        assert.ok(state.leaves >= 30, `falling leaves stay: ${state.leaves} on rung ${rung}`);
        assert.ok(state.leaves >= TIERS[tier].leaves / 2 && state.spray >= TIERS[tier].spray / 2, 'halved once, no more');
        assert.ok(state.density >= 0.7 && state.cards >= 0.5 && state.cover >= 0.6 && state.far >= 60 && state.lod >= 24, 'the forest thins no further than the low tier');
        assert.equal(state.textureSize, TIERS[tier].textureSize, 'nothing is rebuilt');
        assert.equal(state.drone, TIERS[tier].drone);
        assert.equal(state.tier, tier);
        assert.ok(state.pixelRatio >= 0.75 * Math.min(1, deviceRatio || 1) - 1e-12);
        // each setting only ever goes down
        for (const key of ['pixelRatio', 'far', 'lod', 'density', 'cards', 'cover', 'dust', 'leaves', 'spray', 'shadow']) {
          assert.ok(state[key] <= TIERS[tier][key], `${key} on rung ${rung}`);
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 60);
});

test('trail tiers: a locked ladder never steps, and rest() throws away the running window and the next', () => {
  const { ladder, applied } = make({ tier: 'phone', locked: true });
  assert.equal(ladder.locked, true);
  feed(ladder, 0.1, 60 * FRAMES);
  ladder.rest();
  feed(ladder, 0.1, 60 * FRAMES);
  assert.equal(ladder.rung, 0);
  assert.equal(applied.length, 0);
  assert.equal(ladder.tooSlow, false);
  assert.deepEqual(ladder.state, { tier: 'phone', ...TIERS.phone });

  const open = make({ tier: 'desktop' });
  feed(open.ladder, SLUGGISH, 3 * FRAMES);
  feed(open.ladder, SLUGGISH, 20);
  open.ladder.rest();
  // without the rest, ten more frames would have ended the second slow window
  feed(open.ladder, SLUGGISH, FRAMES);
  assert.equal(open.ladder.rung, 0, 'the window after a rest is not measured');
  feed(open.ladder, SLUGGISH, FRAMES - 1);
  assert.equal(open.ladder.rung, 0);
  open.ladder.sample(SLUGGISH);
  assert.equal(open.ladder.rung, 1);
  // a rest during a trial does not end the trial
  open.ladder.rest();
  feed(open.ladder, SLUGGISH);
  feed(open.ladder, SLUGGISH);
  assert.equal(open.ladder.rung, 0, 'the step gained nothing');
  assert.equal(open.ladder.locked, false);
});

test('trail tiers: where only the far distance and the crown cards help, the ladder finds those rungs and keeps nothing else', () => {
  // a device held up by its triangle count: the frame follows the trees drawn and nothing else
  const { ladder, applied } = make({ tier: 'desktop' });
  const frame = () => 0.02 + 0.07 * (ladder.state.far / 125) * ladder.state.cards * ladder.state.density;
  const kept = [];
  // until no rung is left, and then through the trial of the last one
  for (let guard = 0, after = 0; guard < 400 && after < 6; guard++) {
    const last = ladder.rung;
    feed(ladder, frame());
    if (ladder.rung > last) kept.push(ladder.planRung);
    else if (ladder.rung < last) kept.pop();
    if (ladder.bottom) after++;
  }
  assert.equal(ladder.bottom, true);
  assert.deepEqual(kept, [3, 7], 'the two rungs that take trees away');
  assert.equal(ladder.rung, 2);
  assert.equal(ladder.planRung, 7);
  assert.deepEqual(changes({ tier: 'desktop', ...TIERS.desktop }, ladder.state), { far: 60, lod: 24, density: 0.7, cards: 0.5, cardSize: 1.15 });
  assert.equal(applied.length, 2 + 2 * 9, 'nine steps tried and undone, two kept');
  // 0.02 + 0.07 * 0.48 * 0.5 * 0.7 is 0.0318 s: slow enough to try every rung, quicker than 30 frames a second, so the readout stays quiet
  assert.equal(ladder.tooSlow, false);
  // the same device four times as slow ends on the same settings and says so
  const slow = make({ tier: 'desktop' });
  const slower = () => 4 * (0.02 + 0.07 * (slow.ladder.state.far / 125) * slow.ladder.state.cards * slow.ladder.state.density);
  // frame by frame: at this pace a window is nine frames, and the frame after a step already has its new length
  for (let i = 0; i < 4000; i++) slow.ladder.sample(slower());
  assert.equal(slow.ladder.bottom, true);
  assert.deepEqual(slow.ladder.state, ladder.state);
  assert.equal(slow.ladder.tooSlow, true);
});

test('trail tiers: on the last rung the ladder says when the scene still runs under 30 frames per second', () => {
  const { ladder, applied } = descend({ tier: 'low' });
  assert.equal(ladder.bottom, true);
  assert.equal(ladder.tooSlow, true, 'the walk down ended at 0.12 s a frame');
  const count = applied.length;
  feed(ladder, 1 / 40, 2 * FRAMES);
  assert.equal(ladder.tooSlow, false, 'slow, but above 30');
  feed(ladder, 1 / 25, FRAMES);
  assert.equal(ladder.tooSlow, true);
  feed(ladder, QUICK, FRAMES);
  assert.equal(ladder.tooSlow, false);
  assert.equal(applied.length, count, 'and nothing more is applied');
  assert.equal(ladder.locked, false);
  // above the last rung it says nothing
  const { ladder: top } = make({ tier: 'desktop' });
  feed(top, 1 / 10, 3 * FRAMES);
  assert.equal(top.tooSlow, false);
});

test('trail tiers: drop() puts the next tier in force at once, keeps whatever was cheaper already, and leaves the rungs below it to try', () => {
  const { ladder, applied } = make({ tier: 'desktop', deviceRatio: 2 });
  assert.equal(ladder.tier, 'desktop');
  assert.equal(ladder.drop(), true);
  assert.equal(ladder.tier, 'phone');
  assert.deepEqual(ladder.state, { tier: 'phone', ...TIERS.phone });
  assert.deepEqual([ladder.rung, ladder.planRung, applied.length], [1, 0, 1]);
  assert.equal(applied[0], ladder.state);
  // the first window after it is not measured; then the ladder steps on from the phone preset, pixel ratio first
  feed(ladder, SLUGGISH, 3 * FRAMES);
  assert.deepEqual([ladder.rung, ladder.planRung, ladder.state.pixelRatio, ladder.tier], [2, 1, 1.5, 'phone']);
  assert.equal(ladder.drop(), true);
  assert.deepEqual(ladder.state, { tier: 'low', ...TIERS.low });
  assert.equal(ladder.drop(), false, 'nothing below the low tier');
  assert.equal(ladder.tier, 'low');

  // at the bottom of the desktop ladder every setting is cheaper than the phone preset already: only the name changes
  const { ladder: walked } = descend({ tier: 'desktop', deviceRatio: 2 });
  const bottom = walked.state;
  assert.equal(walked.drop(), true);
  assert.deepEqual(walked.state, { ...bottom, tier: 'phone' });
  assert.equal(walked.bottom, true);

  // a ladder the address locked never drops
  const { ladder: locked, applied: none } = make({ tier: 'desktop', locked: true });
  assert.equal(locked.drop(), false);
  assert.deepEqual([locked.tier, locked.rung, none.length], ['desktop', 0, 0]);
});

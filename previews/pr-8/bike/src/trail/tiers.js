// Owner: W10. Placeholder: the tier presets as data, a tier picker that only honours the override, and a ladder that never steps.

export const TIER_NAMES = ['desktop', 'phone', 'low'];

// pixelRatio is a cap on the device ratio; far and lod in m; density, cards, cardSize and cover are factors; leaves, spray and dust are counts;
// shadow is the map size (0 for none); casters: 'all' | 'reduced' | 'none'
export const TIERS = {
  desktop: { pixelRatio: 2, far: 125, lod: 30, density: 1, cards: 1, cardSize: 1, cover: 1, shafts: true, leaves: 140, spray: 96, dust: 12, shadow: 2048, casters: 'all', drone: true, textureSize: 1024 },
  phone: { pixelRatio: 2, far: 80, lod: 28, density: 1, cards: 0.6, cardSize: 1, cover: 1, shafts: true, leaves: 100, spray: 64, dust: 8, shadow: 1024, casters: 'reduced', drone: true, textureSize: 1024 },
  low: { pixelRatio: 1.25, far: 60, lod: 24, density: 0.7, cards: 0.5, cardSize: 1.15, cover: 0.6, shafts: false, leaves: 60, spray: 32, dust: 0, shadow: 0, casters: 'none', drone: false, textureSize: 512 },
};

export function pickTier({ touch = false, minSide = Infinity, deviceMemory = 8, hardwareConcurrency = 8, override = null } = {}) {
  return TIER_NAMES.includes(override) ? override : 'desktop';
}

// apply(state) is called with the new settings after every step; the caller installs ladder.state itself on entry.
// locked: the ladder never steps (a tier forced from the address).
export function createLadder({ tier = 'desktop', apply = () => {}, locked = false } = {}) {
  const state = { tier, ...TIERS[tier] };
  return {
    // 0 is the tier preset; each step down adds one
    get rung() { return 0; },
    state,
    // elapsed: real seconds since the last frame
    sample(elapsed) {},
    // after the tab was hidden or the scene entered: the next frames say nothing about speed
    rest() {},
  };
}

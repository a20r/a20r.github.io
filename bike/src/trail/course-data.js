// Owner: W1. The authored tables of the Sap Run course. No other module holds a trail number.

export const NAME = 'Sap Run';
export const SEED = 7;
export const LENGTH = 720; // m along the trail, start board to the far side of the field
export const FINISH = 712; // m, where the bike comes to rest
export const S_MIN = -40; // m, start of the trailhead pad
export const S_MAX = 800; // m, end of the level overshoot
export const DS = 0.05; // m, spacing of every table
export const PROFILE_END = 760; // m, the physics polyline is level from here to S_MAX
export const G = 9.81;
export const REACH = 8; // m to either side of the centre line where fromWorld is the exact inverse of toWorld

// the physics polyline: point spacing in m, and how far the finer spacings reach around what needs them
// fine around bumps and steps, DS on rollers, ramps and near a grade change, coarse elsewhere
export const POLYLINE = { fine: 0.005, coarse: 0.25, bump: 0.02, step: 0.05, wave: 0.2, grade: 2 };

// place: id, label, span in m, zone preset
export const PLACES = [
  { id: 'sugarbush', label: 'Sugarbush', s0: 0, s1: 110, zone: 'sugarbush' },
  { id: 'wall', label: 'Stone wall and rollers', s0: 110, s1: 190, zone: 'hardwood' },
  { id: 'birch', label: 'Birch berms', s0: 190, s1: 300, zone: 'birch' },
  { id: 'rocks', label: 'Roots and rocks', s0: 300, s1: 390, zone: 'hardwood' },
  { id: 'ravine', label: 'Hemlock ravine and bridge', s0: 390, s1: 480, zone: 'hemlock' },
  { id: 'ledge', label: 'Ledge and vista', s0: 480, s1: 560, zone: 'ledge' },
  { id: 'flow', label: 'Flow', s0: 560, s1: 660, zone: 'hardwood' },
  { id: 'field', label: 'Hayfield', s0: 660, s1: 720, zone: 'field' },
];

// plan: [length m, heading change in degrees, positive to the left]; the first arc starts at s = 0
export const ARCS = [
  [14, 0], [30, 18], [36, -30], [30, 22], // sugarbush, ends at 110
  [20, -10], [30, 0], [30, 25], // wall and rollers, ends at 190
  [10, 0], [11, -65], [14, 0], [12, 75], [14, 0], [11, -70], [12, 0], [12, 50], [14, -15], // birch berms, ends at 300
  [20, 20], [25, -35], [25, 30], [20, -15], // roots and rocks, ends at 390
  [25, -20], [20, 0], [25, 35], [20, -15], // ravine, ends at 480
  [22, -40], [10, 0], [22, 55], [12, 0], [14, -15], // ledge, ends at 560
  [25, 35], [30, -60], [25, 45], [20, -20], // flow, ends at 660
  [30, -12], [30, 12], // field, ends at 720
];
export const KAPPA_SMOOTH = 4; // m, moving average over the curvature of the arcs

// elevation: [s0, s1, grade as fall over run]
export const GRADES = [
  [-40, 0, 0], [0, 6, 0.04], [6, 110, 0.09], [110, 190, 0.08], [190, 300, 0.07], [300, 390, 0.135],
  [390, 422, 0.11], [422, 444, 0.03], [444, 480, 0.09],
  [480, 504, 0.11], [504, 510, 0.30], [510, 540, 0.11], [540, 543.5, 0.20], [543.5, 560, 0.10],
  [560, 660, 0.065], [660, 690, 0.05], [690, 720, 0.015], [720, 800, 0],
];
export const GRADE_SMOOTH = 3; // m, moving average over the grade spans

// The order of this list and of the draws per bump (centre, half width, height, skew) fixes what a seed gives.
// span: the range reported in terrain.features when it differs from the shape itself
export const FEATURES = [
  { kind: 'roots', type: 'roots', s0: 9, s1: 11.5, count: 5, label: 'First roots' },
  { kind: 'roots', type: 'roots', s0: 58, s1: 62, count: 7, label: 'Roots' },
  { kind: 'dip', type: 'dip', s0: 82, s1: 89, depth: 0.25, label: 'Dip' },
  { kind: 'sill', type: 'wall', s: 122, hw: 0.16, h: 0.04, span: [121, 123], label: 'Stone wall gap' },
  { kind: 'rollers', type: 'rollers', s0: 134, count: 3, wavelength: 5, height: 0.2, label: 'Rollers' },
  { kind: 'ripples', type: 'ripples', s0: 192, count: 6, pitch: 0.45, hw: 0.12, h: 0.02, span: [192, 194.5], label: 'Braking bumps' },
  { kind: 'berm', type: 'berm', s0: 200, s1: 211, label: 'Berm, right' },
  { kind: 'berm', type: 'berm', s0: 225, s1: 237, label: 'Berm, left' },
  { kind: 'berm', type: 'berm', s0: 251, s1: 262, label: 'Berm, right' },
  { kind: 'roots', type: 'roots', s0: 306, s1: 310, count: 8, label: 'Root web' },
  { kind: 'rocks', type: 'rocks', s0: 322, s1: 331, count: 12, label: 'Rock garden' },
  { kind: 'log', type: 'waterbar', s: 345, hw: 0.07, h: 0.065, span: [344.8, 345.2], label: 'Log water bar' },
  { kind: 'roots', type: 'roots', s0: 356, s1: 360, count: 6, label: 'Roots' },
  { kind: 'rocks', type: 'rocks', s0: 370, s1: 377, count: 9, label: 'Rock garden' },
  { kind: 'roots', type: 'roots', s0: 400, s1: 403, count: 5, label: 'Hemlock roots' },
  { kind: 'bridge', type: 'bridge', s0: 432, s1: 438, h: 0.1, ramp: 0.6, width: 0.9, span: [431.4, 438.6], label: 'Plank bridge' },
  { kind: 'slab', type: 'slab', s0: 504, s1: 510, label: 'Rock slab' },
  { kind: 'step', s: 510, h: 0.05 },
  { kind: 'step', type: 'drop', s: 540, h: 0.3, span: [539.5, 543.5], label: 'Ledge drop' },
  { kind: 'rollers', type: 'rollers', s0: 600, count: 3, wavelength: 5, height: 0.2, label: 'Rollers' },
];

// roots and rocks: value = base + spread * draw, in m and rad; a root's centre is s0 + (s1 - s0) * (i + 0.2 + 0.6 * draw) / count
export const ROOT = { hw: [0.03, 0.03], h: [0.02, 0.019], skew: [-0.55, 1.1] };
export const ROCK = { hw: [0.09, 0.11], h: [0.04, 0.038], skew: [0, 6.283] };
// index of a bump's kind in course.bumps
export const BUMP_KINDS = ['root', 'rock', 'log', 'sill', 'ripple'];

// speed schedule
export const LEAN_TARGET = 25; // degrees of lean a bend is ridden at
export const DECEL = 1.8; // m/s^2, the most the schedule asks of the brakes
export const CAPS = [[496, 511, 6.0], [530, 542, 6.5], [318, 380, 7.5]]; // [s0, s1, m/s] from features, not bends
export const ROUGH = { before: 3, after: 1, floor: 6 }; // m around roots and rocks, and the least speed carried through, m/s

// respawn stations by rule: one at 0, then no feature from `behind` to `ahead` of one, at most `gap` apart, candidates every `step` from `first` to `last`
export const STATION_RULE = { behind: 2.5, ahead: 6, gap: 40, first: 4, step: 2, last: 690 };

// the sim-to-world mapping: nominal axle spacing of the bike and the height of the lean axis above the ground line
export const WHEELBASE = 1.182;
export const LEAN_LIFT = 0.03;

// tread and hillside
export const TREAD_HALF = 0.3; // m, half width of the tread
export const TREAD_SPANS = [[318, 380, 0.225], [200, 262, 0.45]]; // [s0, s1, half width]: rock section, berms
export const TREAD_SMOOTH = 4; // m, moving average over the half width
// bank: this share of the lean at the speed limit, capped in degrees; speed: the fastest the rider goes where no bend limits it, m/s
export const BANK = { share: 0.6, max: 15, speed: 9.5, smooth: 3 };
// berm wall on the outside of a bend: begins under `radius`, full height from `full` (m), rises over `run` m from the tread edge; taper: m of moving average along the trail
export const BERM = { radius: 14, full: 10, height: 0.6, run: 0.75, taper: 3 };
// the tread is a bench: a soft shoulder uphill (height range, over cutRun m) and a fill slope downhill; wave: m between highs of the shoulder; none from `end`
export const BENCH = { cut: [0.05, 0.16], cutRun: 1.1, fill: 0.1, fillRun: 1.0, wave: 9, end: [652, 664] };
export const HILL_FALL = 0.2; // the hillside falls toward +Z at this grade
// blend: |d| over which the cross-section gives way to the hillside; noise: [amplitude, wavelength] in m, fading in over `fade` m from the trail
// stepRun: the hillside takes the height of a step over this distance to either side of it
export const HILL = { blend: [0.6, 2.5], noise: [[0.35, 18], [0.12, 5]], fade: [2.5, 6], stepRun: 3 };
export const BROOK = { s: 435, depth: 1.0, width: 3, bed: 0.8 }; // bed: m of level floor in the middle of the channel
// what the tread is made of, by feature type and for the pad before the start; leaf litter elsewhere, grass in the field zone
export const SURFACES = { pad: 'loam', bridge: 'plank', slab: 'rock', drop: 'rock', berm: 'loam', rollers: 'loam', ripples: 'loam', dip: 'loam', rocks: 'loam' };
export const ZONE_BLEND = 15; // m over which neighbouring zone presets blend

// zone presets: stems per hectare, spacing, canopy height and first branch in m, openness, fog as [transmittance, at metres], exposure, species by stem share, cover (canopy density before the masks); null where the plan gives words only
const SLOPE_MIX = { sugarMaple: 0.45, beech: 0.20, yellowBirch: 0.15, redMaple: 0.08, ash: 0.05, paperBirch: 0.04, hemlock: 0.03 };
export const ZONES = {
  sugarbush: {
    label: 'Sugarbush', stems: [300, 500], spacing: [4.5, 6], canopy: [22, 28], firstBranch: [9, 14], openness: 0.40, cover: 0.60, fog: [0.45, 46], exposure: 1.16,
    species: { sugarMaple: 0.80, beech: 0.10, yellowBirch: 0.05, ash: 0.05 },
  },
  hardwood: {
    label: 'Hardwood slope', stems: [800, 1500], spacing: [2.5, 3.5], canopy: [16, 22], firstBranch: null, openness: 0.35, cover: 0.65, fog: [0.45, 42], exposure: 1.16,
    species: SLOPE_MIX,
  },
  birch: {
    label: 'Birch stand', stems: [400, 400], spacing: null, canopy: null, firstBranch: null, openness: 0.55, cover: 0.65, fog: [0.45, 46], exposure: 1.08,
    species: { paperBirch: 0.50, redMaple: 0.20, sugarMaple: 0.10, aspen: 0.10, pine: 0.10 },
  },
  hemlock: {
    label: 'Hemlock ravine', stems: null, spacing: null, canopy: null, firstBranch: null, openness: 0.12, cover: 0.88, fog: [0.45, 27], exposure: 1.22,
    species: { hemlock: 0.60, yellowBirch: 0.15, sugarMaple: 0.10, beech: 0.10, spruce: 0.05 },
  },
  ledge: {
    label: 'Ledge', stems: [800, 1500], spacing: [2.5, 3.5], canopy: [16, 22], firstBranch: null, openness: 0.80, cover: 0.65, fog: [0.80, 60], exposure: 0.90,
    species: SLOPE_MIX,
  },
  field: {
    label: 'Field', stems: null, spacing: null, canopy: null, firstBranch: null, openness: 1.0, cover: 0.5, fog: [0.85, 60], exposure: 0.85,
    species: null,
  },
};

// locked-off cameras: s and d on the course (d positive to the right), h above the ground there, lens in degrees; from: where the director cuts to it
// starting values that the plan does not give: every fov, h of wall, the side of wall and field, and s, d and h of berm3
export const CAMERAS = [
  { id: 'wall', from: 112, s: 127, d: 3.2, h: 0.9, fov: 46 }, // 5 m below the wall line, so it runs across the picture instead of end on
  { id: 'berm3', from: 246, s: 256, d: -2.5, h: 0.6, fov: 50 }, // far enough for the berm wall and the lean
  { id: 'brook', from: 433, s: 435, d: 5, h: 0.75, fov: 40, frame: 0.37 }, // from 433 the water and the deck are in the first frame
  { id: 'ledge', from: 532, s: 540, d: -4, h: 0.5, fov: 40 }, // from 520 a trunk stood between it and the bike
  { id: 'field', from: 696, s: 708, d: -3.4, h: 0.9, fov: 36 }, // uphill of the tread: the bike comes out of the woods, passes, and stops with the valley behind it
];

// where the canopy density is forced down; the spans of field and birch are read from the place table, not stated as masks in the plan
export const MASKS = {
  corridor: 0.9, // m from the centre line, plus the trunk radius
  cameraClear: 0.6, // m around every authored camera position
  lanes: [{ s0: 40, s1: 75, side: 1, reach: 7 }, { s0: 600, s1: 644, side: -1, reach: 7 }], // side 1 is downhill
  // keep: the share of the canopy an opening leaves; reach: m to either side of the trail, the whole hillside without it
  openings: [
    { id: 'vista', s0: 490, s1: 545, side: 1, keep: 0 }, // no trees on the downhill side
    { id: 'field', s0: 662, s1: S_MAX, side: 0, keep: 0 },
    { id: 'birch', s0: 190, s1: 300, side: 0, keep: 0.7, reach: 20 }, // thinned to the birch preset over the berms
  ],
};

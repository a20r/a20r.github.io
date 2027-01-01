// Owner: W6. Records of everything that stands on the hillside: trees, cover, prop anchors, and the circles the cameras keep out of. The same seed gives the same arrays.

import { MASKS, CAMERAS, BROOK, FEATURES } from './course-data.js';
import { CHUNK, CHUNKS } from './ground-data.js';
import { hash2, noise2, lcg } from './rng.js';

export const RECORD = 8; // floats per tree or cover item: X, Y, Z, yaw, scale, lean, tint, priority
export const ARCHETYPES = ['maple', 'pole', 'beech', 'birch', 'conifer']; // index stored in treeKind
export const SPECIES = ['sugarMaple', 'redMaple', 'ash', 'beech', 'yellowBirch', 'paperBirch', 'aspen', 'hemlock', 'spruce', 'pine']; // index stored in treeSpecies
export const TINTS = ['gold', 'orange', 'scarlet', 'green', 'yellow', 'copper', 'conifer', 'rust', 'pale', 'maroon']; // whole part of a tint; its fraction is the shade
export const FLAGS = { snag: 1, gate: 2, sapPost: 4, blaze: 8, board: 16 }; // bits of treeFlags
export const CELL = 4; // m, side of a collider grid cell
export const PROP = 5; // floats per sap post, blaze or board: X, Y, Z of the foot of the trunk, its radius, and the index of its tree

// what scale and lean hold, by kind of record; X, Y, Z is the point on the ground with Y = course.groundY, yaw turns about +Y, and a density keeps the priorities under it
export const FIELDS = {
  tree: ['height over SIZES[kind].height', 'rad, the trunk tips toward (cos yaw, 0, -sin yaw)'],
  fern: ['height in m', 0],
  sapling: ['height in m', 0],
  leafPile: ['size of the leaf in m', 0],
  boulder: ['radius in m', 'height over the radius'],
  log: ['length in m, along (cos yaw, 0, -sin yaw)', 'radius in m'],
  wallStone: ['size in m', 'tilt in rad'], // and Y is the centre of the stone, tint the share of moss on it
};
export const BOULDER_SINK = 0.45; // share of its radius a boulder is drawn sunk into the ground

// each archetype at scale 1: height in m; then the range of trunk radius at chest height and of scale that records are drawn from
export const SIZES = [
  { height: 24, radius: [0.2, 0.35], scale: [0.9, 1.15] },
  { height: 18, radius: [0.05, 0.175], scale: [0.68, 1.18] },
  { height: 16, radius: [0.07, 0.2], scale: [0.72, 1.15] },
  { height: 17, radius: [0.06, 0.15], scale: [0.75, 1.12] },
  { height: 18, radius: [0.08, 0.25], scale: [0.5, 1.2] },
];

// the count of a record without its mesh, and so the most its mesh may hold; a snag draws its wood only
export const TRIANGLES = {
  wood: [[336, 24], [240, 24], [292, 24], [240, 24], [108, 24]], // per archetype at the [near, far] level
  cards: [[96, 40], [78, 32], [84, 36], [56, 24], [120, 36]], // leaf cards of two triangles; a tier's card share is a draw range, so a crown draws ceil(cards * share) of them
  cover: { fern: 56, sapling: 48, leafPile: 2, boulder: 120, log: 80 },
};
// what a refill with the bike at a point draws
export const DRAWN = {
  behind: 60, // trees with X from this many m behind the bike to the tier's far distance ahead, at the near level within the tier's lod distance of it
  range: { fern: 42, sapling: 50, leafPile: 24, boulder: 90, log: 90 }, // cover within this many m of the bike
  scaled: ['fern', 'sapling', 'leafPile'], // the kinds whose range the tier's cover factor shortens
};
// triangles the trees, the cover and the ground may draw in one frame: the enforced total of plan 10.2 less the bike in both passes and the row for features and props
export const BUDGET = { desktop: 254000, phone: 163000, low: 121000 };

// stems: per hectare where the canopy is whole; grid: m, the cell that holds one clump; vary: clump sizes spread around the mean; reach: m from the centre of a clump to its stems
export const STANDS = {
  sugarbush: { stems: 400, grid: 5.5, block: 1, vary: 0, reach: [1.7, 2.4], gaps: 0.25, mature: 1 }, // gaps: share of the gap lattice that opens here; mature: share of the sugar maples that are the maple archetype
  hardwood: { stems: 870, grid: 6, block: 1, vary: 1, reach: [0.8, 1.9], gaps: 1, mature: 0.12 },
  birch: { stems: 850, open: 400, grid: 6, block: 2, vary: 0, reach: [0.8, 1.8], gaps: 0.5, mature: 0.12 }, // open: stems per hectare where an opening keeps part of the canopy, one clump to `block` cells
  hemlock: { stems: 950, grid: 6, block: 1, vary: 1, reach: [0.8, 1.9], gaps: 0.3, mature: 0.12 },
  ledge: { stems: 870, grid: 6, block: 1, vary: 1, reach: [0.8, 1.9], gaps: 1, mature: 0.12 },
  field: { stems: 500, grid: 5.5, block: 1, vary: 0, reach: [1.7, 2.4], gaps: 0, mature: 1 },
};
// the stand is whole to `full` m from the trail along Z, then thins: [m, share] at the knee and at the end, none beyond
export const BAND = { full: 30, knee: [38, 0.2], end: [56, 0.05] };
const FILL = 1.04; // makes up for the stems that fall too close to a neighbour
const SPACING = 0.8; // m of clear ground between two trunks
const VARY = [2 / 3, 1, 4 / 3];
// openings in the canopy: one to a lattice cell of `cell` m with this chance, `radius` m across its half
const GAPS = { cell: 20, chance: 0.75, radius: [3, 5] };
const GAP_SHARE = (GAPS.chance * Math.PI * (GAPS.radius[0] ** 2 + GAPS.radius[0] * GAPS.radius[1] + GAPS.radius[1] ** 2)) / 3 / GAPS.cell ** 2;
const FIELD_EDGE = { redMaple: 0.4, paperBirch: 0.3, sugarMaple: 0.3 }; // the plan names these for the edge of the field and gives no shares
const KIND_OF = { sugarMaple: 1, redMaple: 1, ash: 1, beech: 2, yellowBirch: 3, paperBirch: 3, aspen: 3, hemlock: 4, spruce: 4, pine: 4 };
// crown colour by species: [index into TINTS, share]
const CROWNS = {
  sugarMaple: [[0, 0.42], [1, 0.3], [4, 0.13], [3, 0.15]], // mostly gold to yellow at peak, orange in fewer crowns
  redMaple: [[2, 0.7], [1, 0.15], [3, 0.15]],
  ash: [[9, 0.4], [0, 0.2], [4, 0.1], [3, 0.3]], // white ash goes purple and bronze
  beech: [[5, 0.55], [4, 0.33], [3, 0.12]],
  yellowBirch: [[4, 0.85], [3, 0.15]],
  paperBirch: [[4, 0.85], [3, 0.15]],
  aspen: [[4, 0.9], [0, 0.1]],
  hemlock: [[6, 1]],
  spruce: [[6, 1]],
  pine: [[6, 1]],
};
const CONIFER_CLEAR = 5; // m from the centre line with no conifer: its boughs come down to head height
const LEANERS = [0.08, 0.08, 0.08, 0.25, 0.03]; // share of each archetype that leans 5 to 15 degrees
const UPRIGHT = 6; // m from the centre line within which nothing leans
const SNAGS = 0.043; // one standing dead tree in 23 or so
// trunk gates, pairs of large stems the trail passes between
export const GATES = {
  first: 3, // m of trail to the first, as the spacing counts
  start: 0.2, // m of trail where the first pair stands: it flanks the bike at the start, and the opening shot looks back at it
  gap: [12, 20], // m between gates
  edge: [1.2, 2], // m from the tread edge to the trunk
  stagger: 1.5, // m the two stems may be apart along the trail
  clear: 0.15, // least m from the corridor to the bark
  camera: [2, 8], // m before a locked-off camera turns on and after its position that stay open on its side
  avoid: ['berm', 'bridge', 'slab', 'drop'],
};
// sap lines: posts are mature maples of the first place within `reach` m of the trail; a line runs to the nearest post further downhill within `span` m
const SAP = { reach: 25, span: 14, crossing: 46, keep: 1.2 };
const BLAZES = { first: 40, every: 80, window: 15, reach: [1.2, 6], radius: 0.09 };
// stone walls cross the trail at the wall feature and at the edge of the field: m to either side, the gap between the stones for the trail, the size of the wall and of its stones
export const WALL = { reach: 40, gap: 2, height: 0.76, width: 0.96, stone: [0.2, 0.6], perMetre: 6, tumbled: 0.08, clear: 1.2 };
export const SUGARHOUSE = { s: 70, d: -30, clear: 6, radius: 3.5 }; // 30 m uphill at 70 m
// cover: per metre of trail unless noted
const FERNS = { edge: 1.1, drift: 1.2, patch: 0.08, zones: { sugarbush: 0.25, hardwood: 1, birch: 1, hemlock: 0.08, ledge: 0.35, field: 0 }, low: [0.18, 0.4], tall: [0.25, 0.6] };
const THICKETS = { every: [20, 40], stems: [10, 40], out: [4, 16], zones: ['hardwood'] };
const SAPLINGS = { perArea: 4, reach: 16, height: [0.3, 3], striped: [30, 50], seedlings: 0.25, shrubs: 0.35, hobblebush: 24, edge: 1.2 };
// young trees in the eye-level band away from the tread, stems per metre of trail in clumps: without them a side view is a colonnade; edge: more of them where the wood meets the field
const UNDERSTORY = { zones: { sugarbush: 0.9, hardwood: 1, birch: 0.9, ledge: 0.5, hemlock: 0.1, field: 0 }, out: [3, 24], clump: [2, 4], height: [1.2, 3], edge: [24, 2.5], tints: [[5, 0.3], [4, 0.22], [3, 0.16], [7, 0.14], [1, 0.12], [2, 0.06]] };
// the wood meets the field along its wall in a band of shrubs and young trees, deeper in some places than in others: m along the wall between stems,
// m out into the field [least, most], m back into the wood, heights; tints [index into TINTS, share]: sumac scarlet, young maple orange, dogwood and bracken rust
// clump: m of wall a clump of shrubs in front covers, gap: m of open wall between clumps, so the edge is no planted hedge; few reds, more gold and faded yellow
const FIELD_EDGE_SCRUB = { every: 0.22, out: [0.9, 5.5], back: [0.9, 7], low: [0.45, 1], high: [1.6, 3], clump: [0.9, 2.6], gap: [3, 8], front: [[0, 0.24], [4, 0.2], [7, 0.18], [8, 0.14], [2, 0.1], [1, 0.08], [3, 0.06]], wood: [[1, 0.35], [0, 0.2], [3, 0.18], [2, 0.15], [7, 0.12]] };
const LEAVES = { perMetre: 5, beyond: 0.5, size: [0.09, 0.16] };
const BOULDERS = { beside: 0.3, places: ['rocks', 'ledge'], elsewhere: 0.04, radius: [0.25, 1.15], edge: 1 };
export const LOGS = { every: 50, length: [6, 13], radius: [0.12, 0.24], out: [4, 18], tries: 40, pitch: 0.5 }; // pitch: m between the collider circles along a fallen trunk

const PIECE = 12; // m of trail a cover loop plants between two yields of scatterSteps
const TAU = 2 * Math.PI;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const thin = (a) => {
  if (a <= BAND.full) return 1;
  if (a <= BAND.knee[0]) return 1 + ((BAND.knee[1] - 1) * (a - BAND.full)) / (BAND.knee[0] - BAND.full);
  if (a <= BAND.end[0]) return BAND.knee[1] + ((BAND.end[1] - BAND.knee[1]) * (a - BAND.knee[0])) / (BAND.end[0] - BAND.knee[0]);
  return 0;
};
const pick = (table, u) => {
  for (let k = 0; k < table.length - 1; k++) {
    if (u < table[k][1]) return table[k][0];
    u -= table[k][1];
  }
  return table[table.length - 1][0];
};

// colliders: [X, Z, r] per trunk, boulder, piece of a fallen trunk and for the sugarhouse. grid lists them by the cell that holds their centre: cell (i, j) has
// items[start[j * nx + i]] up to items[start[j * nx + i + 1]], with i = floor((X - x0) / cell) and j = floor((Z - z0) / cell).
export function buildScatter(course, options) {
  const steps = scatterSteps(course, options);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// The same build in pieces of a millisecond or so, for a page that draws frames meanwhile: yields its progress from 0 to 1 between them and returns the scatter.
export function* scatterSteps(course, { seed = course.seed } = {}) {
  const { sMin, ds, n, tables } = course;
  const { X: TX, Z: TZ } = tables;
  const last = n - 1.000001;
  const lerp = (a, s) => {
    const u = clamp((s - sMin) / ds, 0, last);
    const i = Math.floor(u);
    return a[i] + (a[i + 1] - a[i]) * (u - i);
  };
  const H = (ix, iz, k) => hash2(ix, iz, Math.imul(seed | 0, 9973) + k);
  const stream = (k) => lcg((Math.imul(seed | 0, 9973) + k) >>> 0);
  // the station whose centre line point has this X: zones and openings go by it, as in course.density
  const stationOfX = (x) => {
    if (!(x > TX[0])) return sMin;
    if (x >= TX[n - 1]) return sMin + (n - 1) * ds;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (TX[m] <= x) lo = m;
      else hi = m;
    }
    return sMin + (lo + (x - TX[lo]) / (TX[hi] - TX[lo])) * ds;
  };
  let turned = 0;
  let zLo = Infinity;
  let zHi = -Infinity;
  for (let i = 0; i < n; i++) {
    turned = Math.max(turned, Math.abs(tables.psi[i]));
    zLo = Math.min(zLo, TZ[i]);
    zHi = Math.max(zHi, TZ[i]);
  }
  const cosMax = Math.cos(Math.min(turned, 1.5));
  const end = sMin + CHUNK * CHUNKS; // the ground is drawn to here
  const xMin = TX[0] + 1.5;
  const xMax = lerp(TX, end) - 1.5;
  const brookX = lerp(TX, BROOK.s);
  const fieldEdge = (MASKS.openings.find((o) => o.id === 'field') || { s0: end }).s0;
  const P3 = [0, 0, 0];
  const near = [0, 0];
  const ZONE = {};
  const groundAt = (x, z) => Math.fround(course.groundY(x, z));

  // ---- what stands where before any tree: camera spots, walls, the sugarhouse
  const spots = CAMERAS.map((c) => course.toWorld(c.s, c.d, [0, 0, 0]));
  const lanesReach = MASKS.lanes.reduce((m, lane) => Math.max(m, lane.reach), MASKS.corridor) + MASKS.cameraClear + 1.5;
  const walls = [...FEATURES.filter((f) => f.type === 'wall').map((f) => f.s), fieldEdge].filter((s) => s < end).map((s) => {
    const h = course.heading(s);
    return { s, x: lerp(TX, s), z: lerp(TZ, s), sin: Math.sin(h), cos: Math.cos(h) };
  });
  const onWall = (x, z, by) => walls.some((w) => Math.abs((x - w.x) * w.cos - (z - w.z) * w.sin) < by && Math.abs((x - w.x) * w.sin + (z - w.z) * w.cos) < WALL.reach + by);
  course.toWorld(SUGARHOUSE.s, SUGARHOUSE.d, P3);
  const house = [P3[0], groundAt(P3[0], P3[2]), P3[2], -course.heading(SUGARHOUSE.s)];
  const atHouse = (x, z, by) => Math.hypot(x - house[0], z - house[2]) < SUGARHOUSE.clear + by;
  const inBrook = (x, by) => Math.abs(x - brookX) < BROOK.width / 2 + by;

  // true where a circle may not stand: no canopy (if it needs one), the corridor plus `margin`, or within MASKS.cameraClear of a lane or an authored camera; leaves s and d in `near`, d = Infinity far from the trail
  function masked(x, z, r, margin, canopy) {
    near[1] = Infinity;
    if (canopy && !(course.density(x, z) > 0)) return true;
    const keep = MASKS.cameraClear + r + 0.02;
    for (const spot of spots) if (Math.hypot(x - spot[0], z - spot[2]) < keep) return true;
    if (Math.abs(z - lerp(TZ, stationOfX(x))) * cosMax > lanesReach) return false;
    course.fromWorld(x, z, near);
    const a = Math.abs(near[1]);
    if (a < MASKS.corridor + r + margin) return true;
    for (const lane of MASKS.lanes) {
      if (near[0] > lane.s0 - 1.5 * keep && near[0] < lane.s1 + 1.5 * keep && near[1] * lane.side > 0 && a < lane.reach + keep) return true;
    }
    return false;
  }

  // ---- gaps in the canopy, one to a lattice cell at most
  const gapCache = new Map();
  function gapOf(gx, gz) {
    const key = gx * 4096 + gz;
    let gap = gapCache.get(key);
    if (gap !== undefined) return gap;
    gap = null;
    const x = (gx + 0.2 + 0.6 * H(gx, gz, 1)) * GAPS.cell;
    const z = (gz + 0.2 + 0.6 * H(gx, gz, 2)) * GAPS.cell;
    course.zoneAt(stationOfX(x), ZONE);
    const share = (STANDS[ZONE.a] || STANDS.hardwood).gaps;
    if (H(gx, gz, 3) < GAPS.chance * share) gap = { x, z, r: GAPS.radius[0] + (GAPS.radius[1] - GAPS.radius[0]) * H(gx, gz, 4) };
    gapCache.set(key, gap);
    return gap;
  }
  function inGap(x, z) {
    const gx = Math.floor(x / GAPS.cell);
    const gz = Math.floor(z / GAPS.cell);
    for (let i = gx - 1; i <= gx + 1; i++) {
      for (let j = gz - 1; j <= gz + 1; j++) {
        const gap = gapOf(i, j);
        if (gap && (x - gap.x) * (x - gap.x) + (z - gap.z) * (z - gap.z) < gap.r * gap.r) return true;
      }
    }
    return false;
  }

  // ---- trees
  const tree = { x: [], z: [], yaw: [], scale: [], lean: [], tint: [], priority: [], kind: [], species: [], flags: [], radius: [] };
  const buckets = new Map(); // trunks by 3 m cell, to keep them apart
  const bucketOf = (x, z) => (Math.floor(x / 3) + 2048) * 4096 + Math.floor(z / 3) + 2048;
  // the nearest bark to a point, less `r`: negative when something of that radius would touch a trunk
  function trunkGap(x, z, r) {
    let best = Infinity;
    const bx = Math.floor(x / 3);
    const bz = Math.floor(z / 3);
    for (let i = bx - 1; i <= bx + 1; i++) {
      for (let j = bz - 1; j <= bz + 1; j++) {
        const list = buckets.get((i + 2048) * 4096 + j + 2048);
        if (!list) continue;
        for (const t of list) best = Math.min(best, Math.hypot(x - tree.x[t], z - tree.z[t]) - tree.radius[t] - r);
      }
    }
    return best;
  }
  function addTree(x, z, kind, species, radius, scale, lean, yaw, tint, priority, flags) {
    const t = tree.x.length;
    tree.x.push(Math.fround(x));
    tree.z.push(Math.fround(z));
    tree.yaw.push(yaw);
    tree.scale.push(scale);
    tree.lean.push(lean);
    tree.tint.push(tint);
    tree.priority.push(priority);
    tree.kind.push(kind);
    tree.species.push(species);
    tree.flags.push(flags);
    tree.radius.push(radius);
    const key = bucketOf(x, z);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
    return t;
  }
  const mixes = {};
  const mixOf = (id) => {
    if (!mixes[id]) {
      const shares = (course.zones[id] && course.zones[id].species) || FIELD_EDGE;
      mixes[id] = Object.keys(shares).map((name) => [SPECIES.indexOf(name), shares[name]]);
    }
    return mixes[id];
  };
  // size of a stem from one draw: many thin poles and few big trees, except the mature maples
  const sized = (kind, u, jitter) => {
    const size = SIZES[kind];
    const share = kind === 0 ? u : u * u;
    return [size.radius[0] + (size.radius[1] - size.radius[0]) * share, size.scale[0] + (size.scale[1] - size.scale[0]) * Math.sqrt(share) + 0.08 * (jitter - 0.5)];
  };

  // the circle a camera keeps out of: the flare of the trunk, moved and widened by what its lean does up to head height
  const circle = [0, 0, 0];
  const collider = (x, z, radius, lean, yaw) => {
    const tip = Math.tan(lean);
    circle[0] = x + tip * Math.cos(yaw);
    circle[1] = z - tip * Math.sin(yaw);
    circle[2] = 1.3 * radius + tip;
    return circle;
  };
  // the circle too stays out of the corridor, the lanes and the camera positions
  const standsClear = (x, z, radius, lean, yaw) => {
    collider(x, z, radius, lean, yaw);
    return !masked(circle[0], circle[1], circle[2], 0, false);
  };

  // gates first, so the stand grows around them
  const cameraSide = (s, side) => CAMERAS.some((c) => c.d * side > 0 && s > c.from - GATES.camera[0] && s < c.s + GATES.camera[1]);
  const featureSpan = (s) => course.features.some((f) => GATES.avoid.includes(f.type) && s > f.x0 - 3 && s < f.x1 + 3);
  for (let s = GATES.first, g = 0; s < fieldEdge - 6; s += GATES.gap[0] + (GATES.gap[1] - GATES.gap[0]) * H(g, 0, 10), g++) {
    if (g % 8 === 7) yield 0.01;
    if (g > 0 && (featureSpan(s) || onWall(lerp(TX, s), lerp(TZ, s), 4))) continue;
    course.zoneAt(s, ZONE);
    const birches = (ZONE.t > 0.5 ? ZONE.b : ZONE.a) === 'birch';
    for (const side of [-1, 1]) {
      const q = g * 2 + (side > 0 ? 1 : 0);
      if (cameraSide(s, side)) continue;
      const kind = birches ? 3 : 0;
      const [radius, scale] = sized(kind, 0.6 + 0.4 * H(q, 1, 11), H(q, 1, 12));
      const at = (g ? s : GATES.start) + GATES.stagger * (H(q, 1, 13) - 0.5);
      course.toWorld(at, side * (lerp(tables.halfWidth, at) + GATES.edge[0] + (GATES.edge[1] - GATES.edge[0]) * H(q, 1, 19)), P3);
      const lean = 0.03 * H(q, 1, 16);
      const yaw = TAU * H(q, 1, 17);
      if (masked(P3[0], P3[2], radius, GATES.clear, true) || !standsClear(P3[0], P3[2], radius, lean, yaw)) continue;
      if (inBrook(P3[0], radius + 0.3) || trunkGap(P3[0], P3[2], radius) < SPACING) continue;
      const species = birches ? SPECIES.indexOf('paperBirch') : 0;
      const tint = pick(CROWNS[SPECIES[species]], H(q, 1, 14)) + 0.999 * H(q, 1, 15);
      addTree(P3[0], P3[2], kind, species, radius, scale, lean, yaw, tint, 0.5 * H(q, 1, 18), FLAGS.gate);
    }
  }
  yield 0.02;

  // the share of the canopy the openings leave at a station, dz m downhill of the trail
  const opening = (sx, dz) => {
    let keep = 1;
    for (const o of MASKS.openings) if (sx >= o.s0 && sx <= o.s1 && dz * o.side >= 0 && Math.abs(dz) <= (o.reach || Infinity)) keep *= o.keep;
    return keep;
  };

  // one stem of the stand `id`, drawn from the cell (qx, qz) with the hash keys from k; open: the cell was planted at the rate of an opening
  function plant(x, z, qx, qz, id, k, open) {
    if (x < xMin || x > xMax) return;
    const sx = stationOfX(x);
    const dz = z - lerp(TZ, sx);
    const a = Math.abs(dz);
    if (a > BAND.end[0] || inGap(x, z) || inBrook(x, 0.5) || onWall(x, z, WALL.clear) || atHouse(x, z, 0)) return;
    const stand = STANDS[id];
    // a stem of the whole stand that lands in an opening is thinned to the opening's rate
    const keep = opening(sx, dz);
    if (!open && keep < 1 && H(qx, qz, k + 32) >= (stand.open || stand.stems * keep) / stand.stems) return;
    let species = pick(mixOf(id), H(qx, qz, k + 21));
    let kind = KIND_OF[SPECIES[species]];
    if (species === 0 && H(qx, qz, k + 22) < stand.mature) kind = 0;
    // where it stands, before its size is known
    if (masked(x, z, 0, MASKS.cameraClear, true)) return;
    const d = Math.abs(near[1]);
    if (kind === 4 && d < CONIFER_CLEAR) {
      species = SPECIES.indexOf('yellowBirch');
      kind = 3;
    }
    // far from the trail fewer and larger trees hold the skyline
    const u = H(qx, qz, k + 23);
    const [radius, scale] = sized(kind, a > BAND.full ? 0.5 + 0.5 * u : u, H(qx, qz, k + 24));
    if (masked(x, z, radius, MASKS.cameraClear, true) || trunkGap(x, z, radius) < SPACING) return;
    const leans = d > UPRIGHT && H(qx, qz, k + 25) < LEANERS[kind];
    const lean = ((leans ? 5 + 10 * H(qx, qz, k + 26) : 2.6 * H(qx, qz, k + 26)) * Math.PI) / 180;
    const yaw = TAU * H(qx, qz, k + 29);
    if (!standsClear(x, z, radius, lean, yaw)) return;
    const tint = pick(CROWNS[SPECIES[species]], H(qx, qz, k + 27)) + 0.999 * H(qx, qz, k + 28);
    addTree(x, z, kind, species, radius, scale, lean, yaw, tint, H(qx, qz, k + 30), H(qx, qz, k + 31) < SNAGS ? FLAGS.snag : 0);
  }

  // each stand on its own lattice: a cell owes a number of stems by its zone's share there and plants them as one clump; an opening that keeps part of the canopy gets fewer, fuller clumps
  const standIds = Object.keys(STANDS);
  for (let index = 0; index < standIds.length; index++) {
    const id = standIds[index];
    const stand = STANDS[id];
    const size = stand.grid;
    const k = 100 * (index + 1);
    const first = Math.floor(xMin / size);
    const columns = Math.floor(xMax / size) - first + 1;
    for (let ix = first; ix < first + columns; ix++) {
      const sx = stationOfX((ix + 0.5) * size);
      course.zoneAt(sx, ZONE);
      const weight = (ZONE.a === id ? 1 - ZONE.t : 0) + (ZONE.b === id ? ZONE.t : 0);
      if (weight <= 0) continue;
      const zc = lerp(TZ, sx);
      for (let iz = Math.floor((zc - BAND.end[0]) / size) - 1; iz <= Math.floor((zc + BAND.end[0]) / size) + 1; iz++) {
        const dz = (iz + 0.5) * size - zc;
        const share = thin(Math.abs(dz));
        const keep = opening(sx, dz);
        if (share <= 0 || keep <= 0) continue;
        const open = keep < 1;
        let mean = ((open ? stand.open || stand.stems * keep : stand.stems) * size * size * 1e-4 * share * weight * FILL) / (1 - GAP_SHARE * stand.gaps);
        const block = open ? stand.block : 1;
        if (block > 1) {
          const bx = Math.floor(ix / block);
          if (ix - bx * block !== Math.floor(H(bx, iz, k + 40) * block)) continue;
          mean *= block;
        }
        // small, middling and large clumps take turns, so a stretch of trail holds its share of each
        const count = Math.floor(mean * (stand.vary && share === 1 ? VARY[(((ix + 2 * iz) % 3) + 3) % 3] : 1) + H(ix, iz, k + 42));
        if (!count) continue;
        const ox = (ix + 0.25 + 0.5 * H(ix, iz, k + 43)) * size;
        const oz = (iz + 0.25 + 0.5 * H(ix, iz, k + 44)) * size;
        const turn = H(ix, iz, k + 45);
        for (let j = 0; j < count; j++) {
          const q = ix * 8 + j;
          const angle = TAU * (turn + (j + 0.5 * H(q, iz, k + 46)) / count);
          const reach = count === 1 ? stand.reach[0] * H(q, iz, k + 47) : stand.reach[0] + (stand.reach[1] - stand.reach[0]) * H(q, iz, k + 47);
          plant(ox + reach * Math.cos(angle), oz + reach * Math.sin(angle), q, iz, id, k, open);
        }
      }
      yield 0.02 + (0.5 * (index + (ix - first + 1) / columns)) / standIds.length;
    }
  }

  // sorted by X, as the window of the instance buffers wants them
  const count = tree.x.length;
  const order = Array.from({ length: count }, (_, i) => i).sort((p, q) => tree.x[p] - tree.x[q] || tree.z[p] - tree.z[q] || p - q);
  const trees = new Float32Array(count * RECORD);
  const treeKind = new Uint8Array(count);
  const treeSpecies = new Uint8Array(count);
  const treeFlags = new Uint8Array(count);
  const treeRadius = new Float32Array(count);
  const collide = []; // X, Z, r
  for (let i = 0; i < count; i++) {
    if (i % 512 === 511) yield 0.53;
    const t = order[i];
    const o = i * RECORD;
    trees[o] = tree.x[t];
    trees[o + 1] = groundAt(tree.x[t], tree.z[t]);
    trees[o + 2] = tree.z[t];
    trees[o + 3] = tree.yaw[t];
    trees[o + 4] = tree.scale[t];
    trees[o + 5] = tree.lean[t];
    trees[o + 6] = tree.tint[t];
    trees[o + 7] = tree.priority[t];
    treeKind[i] = tree.kind[t];
    treeSpecies[i] = tree.species[t];
    treeFlags[i] = tree.flags[t];
    treeRadius[i] = tree.radius[t];
    collider(tree.x[t], tree.z[t], tree.radius[t], tree.lean[t], tree.yaw[t]);
    collide.push(circle[0], circle[1], circle[2]);
  }
  yield 0.54;
  // buckets now by sorted index, for the cover that keeps off the trunks
  const place = new Int32Array(count);
  for (let i = 0; i < count; i++) place[order[i]] = i;
  const treeX = (i) => trees[i * RECORD];
  const treeZ = (i) => trees[i * RECORD + 2];

  // ---- prop anchors on trees
  const prop = (i) => [treeX(i), trees[i * RECORD + 1], treeZ(i), treeRadius[i], i];
  const firstPlace = course.places[0];
  const posts = [];
  const postAt = []; // s, d of each post
  let board = -1;
  const sapX = [lerp(TX, firstPlace.s0) - SAP.reach, lerp(TX, firstPlace.s1) + SAP.reach];
  for (let i = 0; i < count; i++) {
    if (i % 512 === 511) yield 0.55;
    if (treeKind[i] !== 0 || treeSpecies[i] !== 0 || treeX(i) < sapX[0] || treeX(i) > sapX[1]) continue;
    course.fromWorld(treeX(i), treeZ(i), near);
    // the board hangs on the uphill tree of the first gate, which the opening shot has in its picture
    if ((treeFlags[i] & FLAGS.gate) && board < 0 && near[1] < 0) board = i;
    if (near[0] < firstPlace.s0 || near[0] > firstPlace.s1 || Math.abs(near[1]) > SAP.reach || (treeFlags[i] & FLAGS.snag)) continue;
    treeFlags[i] |= FLAGS.sapPost;
    trees[i * RECORD + 7] *= 0.5;
    posts.push(i);
    postAt.push(near[0], near[1]);
  }
  if (board < 0) board = posts.length ? posts[0] : -1;
  if (board >= 0) treeFlags[board] |= FLAGS.board;
  // a line stays on its own side of the trail and clear of the corridor
  const crosses = (p, q) => {
    for (let k = 1; k < 8; k++) {
      const x = treeX(posts[p]) + ((treeX(posts[q]) - treeX(posts[p])) * k) / 8;
      const z = treeZ(posts[p]) + ((treeZ(posts[q]) - treeZ(posts[p])) * k) / 8;
      course.fromWorld(x, z, near);
      if (near[1] * postAt[p * 2 + 1] < 0 || Math.abs(near[1]) < SAP.keep) return true;
    }
    return false;
  };
  const lines = [];
  for (let p = 0; p < posts.length; p++) {
    if (p % 16 === 15) yield 0.56;
    let best = -1;
    let reach = SAP.span;
    for (let q = 0; q < posts.length; q++) {
      if (q === p || postAt[q * 2 + 1] * postAt[p * 2 + 1] < 0 || treeZ(posts[q]) <= treeZ(posts[p]) + 0.5) continue;
      const far = Math.hypot(treeX(posts[q]) - treeX(posts[p]), treeZ(posts[q]) - treeZ(posts[p]));
      if (far < reach && !crosses(p, q)) {
        reach = far;
        best = q;
      }
    }
    if (best >= 0) lines.push(p, best);
  }
  // the one line over the trail: between the posts nearest the crossing on either side
  const crossing = [];
  for (const side of [-1, 1]) {
    let best = -1;
    let reach = Infinity;
    for (let p = 0; p < posts.length; p++) {
      const far = Math.hypot(postAt[p * 2] - SAP.crossing, postAt[p * 2 + 1]);
      if (postAt[p * 2 + 1] * side > 0 && far < reach) {
        reach = far;
        best = p;
      }
    }
    if (best >= 0) crossing.push(best);
  }
  if (crossing.length < 2) crossing.length = 0;
  yield 0.57;
  const blazes = [];
  for (let s = BLAZES.first; s < fieldEdge; s += BLAZES.every) {
    let best = -1;
    let reach = Infinity;
    const x = lerp(TX, s);
    for (let i = 0; i < count; i++) {
      if (treeX(i) < x - BLAZES.window - BLAZES.reach[1]) continue;
      if (treeX(i) > x + BLAZES.window + BLAZES.reach[1]) break;
      if (treeRadius[i] < BLAZES.radius || (treeFlags[i] & FLAGS.snag)) continue;
      course.fromWorld(treeX(i), treeZ(i), near);
      const a = Math.abs(near[1]);
      if (Math.abs(near[0] - s) > BLAZES.window || a < BLAZES.reach[0] || a > BLAZES.reach[1]) continue;
      if (a + 0.1 * Math.abs(near[0] - s) < reach) {
        reach = a + 0.1 * Math.abs(near[0] - s);
        best = i;
      }
    }
    if (best < 0) continue;
    treeFlags[best] |= FLAGS.blaze;
    if (trees[best * RECORD + 7] >= 0.5) trees[best * RECORD + 7] *= 0.5;
    blazes.push(...prop(best));
  }

  yield 0.59;

  // ---- stone walls
  const stones = [];
  const rs = stream(50);
  for (const w of walls) {
    for (const side of [-1, 1]) {
      for (let m = 0; m < (WALL.reach - WALL.gap / 2) * WALL.perMetre; m++) {
        const slot = (m + rs()) / WALL.perMetre;
        const course3 = m % 3; // two face stones low, one on top
        const fallen = rs() < WALL.tumbled;
        const size = course3 === 2 ? WALL.stone[0] + 0.25 * rs() : 0.35 + (WALL.stone[1] - 0.35) * rs();
        // the gap is clear between the stones, not between their centres: a stone keeps half its diagonal back from it
        const along = side * (WALL.gap / 2 + Math.max(slot, size * Math.SQRT1_2));
        let across = course3 === 2 ? 0.4 * (rs() - 0.5) : (course3 === 0 ? -1 : 1) * (WALL.width - size) / 2;
        let lift = course3 === 2 ? WALL.height - 0.45 * size : 0.45 * size;
        if (fallen) {
          across = (rs() < 0.5 ? -1 : 1) * (WALL.width / 2 + 0.2 + 0.7 * rs());
          lift = 0.35 * size;
        }
        // `across` is along the trail: negative is the side the rider comes from
        const x = Math.fround(w.x + along * w.sin + across * w.cos);
        const z = Math.fround(w.z + along * w.cos - across * w.sin);
        // moss and leaves gather on the uphill side
        const moss = along < 0 ? 0.4 + 0.5 * rs() : 0.3 * rs();
        stones.push(x, course.groundY(x, z) + lift, z, TAU * rs(), size, 0.5 * (rs() - 0.5), moss, rs());
      }
      yield 0.6;
    }
  }

  // ---- cover
  const cover = { fern: [], sapling: [], leafPile: [], boulder: [], log: [] };
  const put = (kind, x, z, yaw, scale, lean, tint, priority) => {
    const fx = Math.fround(x);
    const fz = Math.fround(z);
    cover[kind].push(fx, groundAt(fx, fz), fz, yaw, scale, lean, tint, priority);
  };
  // trunks near a point, by sorted index
  const sortedBuckets = new Map();
  for (const [key, list] of buckets) sortedBuckets.set(key, list.map((t) => place[t]));
  const barkGap = (x, z, r) => {
    let best = Infinity;
    const bx = Math.floor(x / 3);
    const bz = Math.floor(z / 3);
    for (let i = bx - 1; i <= bx + 1; i++) {
      for (let j = bz - 1; j <= bz + 1; j++) {
        const list = sortedBuckets.get((i + 2048) * 4096 + j + 2048);
        if (!list) continue;
        for (const t of list) best = Math.min(best, Math.hypot(x - treeX(t), z - treeZ(t)) - treeRadius[t] - r);
      }
    }
    return best;
  };
  const halfWidth = (s) => lerp(tables.halfWidth, s);
  const decks = FEATURES.filter((f) => f.kind === 'bridge');
  const onDeck = (s, by) => decks.some((d) => s > d.s0 - d.ramp - by && s < d.s1 + d.ramp + by);
  const zoneShare = (table, s) => {
    course.zoneAt(s, ZONE);
    const a = table[ZONE.a] || 0;
    return a + ((table[ZONE.b] || 0) - a) * ZONE.t;
  };
  const zoneIs = (list, s) => {
    course.zoneAt(s, ZONE);
    return list.includes(ZONE.t > 0.5 ? ZONE.b : ZONE.a);
  };
  const whole = (mean, r) => Math.floor(mean + r());
  // a point d to the right of the trail at s, into P3
  const beside = (s, d) => {
    const h = course.heading(s);
    P3[0] = lerp(TX, s) + d * Math.sin(h);
    P3[2] = lerp(TZ, s) + d * Math.cos(h);
  };

  // ferns: low colonies along the tread edges, taller in drifts and gaps further out; none on the tread, on bare dirt or rock, or in front of a camera
  const rf = stream(60);
  const fernTint = (u) => (u < 0.45 ? 0 : u < 0.8 ? 7 : u < 0.9 ? 8 : 3);
  const behind = (s) => (s - sMin) / (fieldEdge - sMin); // share of the wooded trail behind s
  for (let s0 = sMin + 2, m = 1; s0 < fieldEdge - 1; s0++, m++) {
    if (m % PIECE === 0) yield 0.6 + 0.1 * behind(s0);
    const share = zoneShare(FERNS.zones, s0);
    for (const side of [-1, 1]) {
      // a colony stands thick for some metres of one edge, then the edge is bare
      const colony = clamp((noise2(s0 * FERNS.patch, side * 37.5, seed + 62) - 0.38) * 6, 0, 2.4);
      const edge = whole(0.5 * FERNS.edge * share * colony, rf);
      const drift = whole(0.5 * FERNS.drift * share, rf);
      for (let k = 0; k < edge + drift; k++) {
        const s = s0 + rf();
        const hw = halfWidth(s);
        const lowOne = k < edge;
        const out = lowOne ? 0.3 + 3.2 * rf() ** 2 : 3.5 + 18 * rf();
        const tall = out < 1 ? FERNS.low : FERNS.tall;
        const height = tall[0] + (tall[1] - tall[0]) * rf();
        const yaw = TAU * rf();
        const tint = fernTint(rf()) + 0.999 * rf();
        const priority = rf();
        beside(s, side * (hw + out));
        const x = P3[0];
        const z = P3[2];
        if (!lowOne && !inGap(x, z) && noise2(x * 0.12, z * 0.12, seed + 61) < 0.5) continue;
        if (x < xMin || x > xMax || inBrook(x, 0) || onWall(x, z, 0.8) || atHouse(x, z, -2) || (onDeck(s, 0.5) && out < 1.2)) continue;
        if (spots.some((spot) => Math.hypot(x - spot[0], z - spot[2]) < 1.5)) continue;
        if (course.surfaceKind(s) === 'rock' && out < 2.5) continue;
        const bend = course.curvature(s);
        if (bend * side > 0 && Math.abs(bend) > 1 / 14 && out < 1.3) continue;
        if (barkGap(x, z, 0.1) < 0) continue;
        // by the nearest point of the line, not the station it was set beside, and clear of the wheels where the tread is narrow
        course.fromWorld(x, z, near);
        if (Math.abs(near[1]) < Math.max(halfWidth(near[0]) + 0.25, 0.62)) continue;
        put('fern', x, z, yaw, height, 0, tint, priority);
      }
    }
  }

  // saplings: nothing taller than 0.4 m within SAPLINGS.edge of the tread, none in a camera lane, none against a trunk
  const rp = stream(70);
  function sapling(x, z, height, tint, canopy) {
    const yaw = TAU * rp();
    const shade = 0.999 * rp();
    const priority = rp();
    if (x < xMin || x > xMax || inBrook(x, 0.2) || onWall(x, z, 0.8) || atHouse(x, z, -1.5)) return;
    if (masked(x, z, 0.05, 0.2, canopy)) return;
    if (near[1] !== Infinity && Math.abs(near[1]) < halfWidth(near[0]) + SAPLINGS.edge + 0.2) return;
    if (barkGap(x, z, 0.3) < 0) return;
    // none between a locked-off camera and the tread it watches the bike come along, sprays included
    if (height > 0.5 && CAMERAS.some((c) => near[0] > c.from && near[0] < c.s && near[1] * c.d > 0 && Math.abs(near[1]) < Math.min(Math.abs(c.d), (Math.abs(c.d) * (near[0] - c.from)) / (c.s - c.from) + 0.3 + 0.35 * height))) return;
    put('sapling', x, z, yaw, height, 0, tint + shade, priority);
  }
  // beech thickets, copper, beside the trail in the hardwoods
  for (let s = sMin + 10 + 20 * rp(); s < fieldEdge - 5; s += THICKETS.every[0] + (THICKETS.every[1] - THICKETS.every[0]) * rp()) {
    const side = rp() < 0.5 ? -1 : 1;
    const out = THICKETS.out[0] + (THICKETS.out[1] - THICKETS.out[0]) * rp();
    const stems = Math.round(THICKETS.stems[0] + (THICKETS.stems[1] - THICKETS.stems[0]) * rp() ** 2);
    const wide = 1.2 + 0.07 * stems;
    yield 0.7 + 0.03 * behind(s);
    if (!zoneIs(THICKETS.zones, s)) continue;
    beside(s, side * out);
    const cx = P3[0];
    const cz = P3[2];
    for (let k = 0; k < stems; k++) {
      const reach = wide * Math.sqrt(rp());
      const angle = TAU * rp();
      const height = 0.8 + 2.2 * rp() ** 2;
      sapling(cx + reach * Math.cos(angle), cz + reach * Math.sin(angle), height, 5, true);
    }
  }
  // maple saplings where a gap lets the light in, one to SAPLINGS.perArea square metres
  for (let gx = Math.floor(xMin / GAPS.cell); gx <= Math.floor(xMax / GAPS.cell); gx++) {
    yield 0.73 + (0.03 * (gx * GAPS.cell - xMin)) / (xMax - xMin);
    for (let gz = Math.floor((zLo - SAPLINGS.reach) / GAPS.cell) - 1; gz <= Math.floor((zHi + SAPLINGS.reach) / GAPS.cell) + 1; gz++) {
      const gap = gapOf(gx, gz);
      if (!gap || Math.abs(gap.z - lerp(TZ, stationOfX(gap.x))) > SAPLINGS.reach) continue;
      const stems = Math.round((Math.PI * gap.r * gap.r) / SAPLINGS.perArea);
      for (let k = 0; k < stems; k++) {
        const reach = gap.r * Math.sqrt(rp());
        const angle = TAU * rp();
        const height = SAPLINGS.height[0] + (SAPLINGS.height[1] - SAPLINGS.height[0]) * rp() ** 2;
        sapling(gap.x + reach * Math.cos(angle), gap.z + reach * Math.sin(angle), height, rp() < 0.8 ? 4 : 0, true);
      }
    }
  }
  // striped maple, few and pale; seedlings in the sugarbush; low shrubs on the ledge
  for (let s = 20 + 30 * rp(); s < fieldEdge - 5; s += SAPLINGS.striped[0] + (SAPLINGS.striped[1] - SAPLINGS.striped[0]) * rp()) {
    const side = rp() < 0.5 ? -1 : 1;
    beside(s, side * (2.5 + 6 * rp()));
    const height = 1.5 + 1.5 * rp();
    if (zoneIs(['hardwood', 'birch', 'ledge'], s)) sapling(P3[0], P3[2], height, 8, true);
  }
  for (let s0 = sMin + 2, m = 1; s0 < fieldEdge - 1; s0++, m++) {
    if (m % PIECE === 0) yield 0.76 + 0.04 * behind(s0);
    const seedlings = whole(SAPLINGS.seedlings * zoneShare({ sugarbush: 1 }, s0), rp);
    const shrubs = whole(SAPLINGS.shrubs * zoneShare({ ledge: 1 }, s0), rp);
    for (let k = 0; k < seedlings + shrubs; k++) {
      const shrub = k >= seedlings;
      const side = rp() < 0.5 ? -1 : 1;
      beside(s0 + rp(), side * (1.5 + (shrub ? 10 : 14) * rp()));
      const height = shrub ? 0.3 + 0.5 * rp() : 0.3 + 0.4 * rp();
      sapling(P3[0], P3[2], height, shrub ? 7 : 4, !shrub);
    }
  }
  // hobblebush on the banks of the brook, and nowhere else
  for (let k = 0; k < SAPLINGS.hobblebush; k++) {
    const bank = rp() < 0.5 ? -1 : 1;
    const x = brookX + bank * (BROOK.width / 2 + 0.3 + 1.2 * rp());
    const z = lerp(TZ, BROOK.s) + (rp() < 0.5 ? -1 : 1) * (2 + 14 * rp());
    const height = 0.6 + rp();
    sapling(x, z, height, 9, false);
  }

  const ru = stream(71);
  for (let s0 = sMin + 4, m = 1; s0 < fieldEdge - 1; s0++, m++) {
    if (m % PIECE === 0) yield 0.8;
    const edge = s0 > fieldEdge - UNDERSTORY.edge[0] ? UNDERSTORY.edge[1] : 1;
    let left = whole(zoneShare(UNDERSTORY.zones, s0) * edge, ru);
    while (left > 0) {
      const side = ru() < 0.5 ? -1 : 1;
      beside(s0 + ru(), side * (UNDERSTORY.out[0] + (UNDERSTORY.out[1] - UNDERSTORY.out[0]) * ru()));
      const cx = P3[0];
      const cz = P3[2];
      const tint = pick(UNDERSTORY.tints, ru());
      const stems = Math.min(left, UNDERSTORY.clump[0] + Math.floor((UNDERSTORY.clump[1] - UNDERSTORY.clump[0] + 1) * ru()));
      for (let k = 0; k < stems; k++, left--) {
        const reach = 1.4 * Math.sqrt(ru());
        const angle = TAU * ru();
        const x = cx + reach * Math.cos(angle);
        const z = cz + reach * Math.sin(angle);
        const height = UNDERSTORY.height[0] + (UNDERSTORY.height[1] - UNDERSTORY.height[0]) * ru() ** 0.7;
        // its sprays reach about half its height sideways: none hangs over the tread
        course.fromWorld(x, z, near);
        if (Math.abs(near[1]) < halfWidth(near[0]) + 0.6 * height) continue;
        // copper is young beech, which keeps to the hardwoods; under the sugar maples it is a maple seedling still green
        sapling(x, z, height, tint === 5 && (near[0] < 100 || !zoneIs(['hardwood', 'ledge', 'birch', 'hemlock'], near[0])) ? 3 : tint, true);
      }
    }
  }

  // the edge of the field: shrubs out in front of the wall to an uneven line, young trees behind it under the lowered crowns
  const edgeWall = walls.find((w) => w.s === fieldEdge);
  if (edgeWall) {
    const rf = stream(72);
    const phase = [TAU * rf(), TAU * rf()];
    const rc = stream(73);
    const clumps = [];
    for (let u = -WALL.reach + FIELD_EDGE_SCRUB.gap[0] * rc(); u < WALL.reach; ) {
      const long = FIELD_EDGE_SCRUB.clump[0] + (FIELD_EDGE_SCRUB.clump[1] - FIELD_EDGE_SCRUB.clump[0]) * rc();
      clumps.push(u, u + long);
      u += long + FIELD_EDGE_SCRUB.gap[0] + (FIELD_EDGE_SCRUB.gap[1] - FIELD_EDGE_SCRUB.gap[0]) * rc();
    }
    const inClump = (u) => {
      for (let k = 0; k < clumps.length; k += 2) if (u >= clumps[k] && u < clumps[k + 1]) return true;
      return false;
    };
    for (let u = -WALL.reach; u < WALL.reach; u += FIELD_EDGE_SCRUB.every * (0.5 + rf())) {
      const front = rf() < 0.5;
      const wave = 0.5 + 0.5 * Math.sin(0.19 * u + phase[0]) * (0.6 + 0.4 * Math.sin(0.61 * u + phase[1]));
      const depth = front ? FIELD_EDGE_SCRUB.out[0] + (FIELD_EDGE_SCRUB.out[1] - FIELD_EDGE_SCRUB.out[0]) * wave * rf() : -(FIELD_EDGE_SCRUB.back[0] + (FIELD_EDGE_SCRUB.back[1] - FIELD_EDGE_SCRUB.back[0]) * rf());
      const tint = pick(front ? FIELD_EDGE_SCRUB.front : FIELD_EDGE_SCRUB.wood, rf());
      // bracken and the outer shrubs are low; the tallest stand back against the wall and the trees
      const tall = tint === 7 && front ? 0 : front ? 1 - 0.7 * (depth / FIELD_EDGE_SCRUB.out[1]) : 1;
      const height = tall ? FIELD_EDGE_SCRUB.high[0] + (FIELD_EDGE_SCRUB.high[1] - FIELD_EDGE_SCRUB.high[0]) * tall * rf() ** 0.6 : FIELD_EDGE_SCRUB.low[0] + (FIELD_EDGE_SCRUB.low[1] - FIELD_EDGE_SCRUB.low[0]) * rf();
      const x = edgeWall.x + depth * edgeWall.cos + u * edgeWall.sin;
      const z = edgeWall.z - depth * edgeWall.sin + u * edgeWall.cos;
      // the draws above are made either way, so the young trees behind the wall stand where they did
      if (front && !inClump(u)) continue;
      sapling(x, z, Math.max(SAPLINGS.height[0], height), tint, false);
    }
  }

  // single leaves lying on the tread and its shoulders
  const rl = stream(80);
  const leafTint = [1, 0, 2, 5, 4];
  for (let s0 = sMin + 1, m = 1; s0 < fieldEdge - 1; s0++, m++) {
    if (m % PIECE === 0) yield 0.8 + 0.08 * behind(s0);
    for (let k = 0; k < LEAVES.perMetre; k++) {
      const s = s0 + rl();
      const d = (2 * rl() - 1) * (halfWidth(s) + LEAVES.beyond);
      const size = LEAVES.size[0] + (LEAVES.size[1] - LEAVES.size[0]) * rl();
      const yaw = TAU * rl();
      const tint = leafTint[Math.floor(rl() * leafTint.length)] + 0.999 * rl();
      const priority = rl();
      if (decks.some((deck) => s > deck.s0 - 0.1 && s < deck.s1 + 0.1)) continue;
      beside(s, d);
      put('leafPile', P3[0], P3[2], yaw, size, 0, tint, priority);
    }
  }

  // boulders beside the tread in the rock places, a few erratics elsewhere; a boulder keeps a camera out like a trunk does
  const rb = stream(90);
  const rocks = []; // x, z, r, to keep them apart
  for (let s0 = sMin + 5, m = 1; s0 < fieldEdge - 2; s0++, m++) {
    if (m % PIECE === 0) yield 0.88 + 0.04 * behind(s0);
    const placeId = (course.places.find((p) => s0 >= p.s0 && s0 < p.s1) || firstPlace).id;
    const close = BOULDERS.places.includes(placeId);
    const many = whole(close ? BOULDERS.beside : BOULDERS.elsewhere, rb);
    for (let k = 0; k < many; k++) {
      const s = s0 + rb();
      const side = rb() < 0.5 ? -1 : 1;
      const r = BOULDERS.radius[0] + (BOULDERS.radius[1] - BOULDERS.radius[0]) * rb() ** 2;
      const squash = 0.55 + 0.35 * rb();
      const out = close ? BOULDERS.edge + r + 6 * rb() ** 2 : 3 + r + 22 * rb();
      const yaw = TAU * rb();
      const moss = 0.999 * rb();
      const priority = rb();
      beside(s, side * (halfWidth(s) + out));
      const x = P3[0];
      const z = P3[2];
      if (x < xMin || x > xMax || onWall(x, z, r + 0.6) || atHouse(x, z, r) || masked(x, z, r, 0.2, false)) continue;
      if (barkGap(x, z, r) < 0.15 || rocks.some((q, j) => j % 3 === 0 && Math.hypot(x - rocks[j], z - rocks[j + 1]) < 0.8 * (r + rocks[j + 2]))) continue;
      put('boulder', x, z, yaw, r, squash, moss, priority);
      rocks.push(x, z, r);
    }
  }

  // fallen trunks: one to LOGS.every metres of trail, never across the corridor, a lane, a camera or a standing trunk
  const rg = stream(100);
  // the circles that cover a fallen trunk, LOGS.pitch apart along its axis: fn(x, z, r)
  const alongLog = (cx, cz, yaw, length, r, fn) => {
    const pieces = Math.ceil(length / LOGS.pitch);
    const girth = Math.hypot(r, length / pieces / 2);
    for (let j = 0; j <= pieces; j++) fn(cx + (j / pieces - 0.5) * length * Math.cos(yaw), cz - (j / pieces - 0.5) * length * Math.sin(yaw), girth);
  };
  for (let s0 = sMin + 10; s0 < fieldEdge - 10; s0 += LOGS.every) {
    yield 0.92 + 0.05 * behind(s0);
    for (let k = 0; k < LOGS.tries; k++) {
      const s = s0 + LOGS.every * rg();
      const side = rg() < 0.5 ? -1 : 1;
      const out = LOGS.out[0] + (LOGS.out[1] - LOGS.out[0]) * rg();
      const yaw = Math.fround(TAU * rg());
      const length = Math.fround(LOGS.length[0] + (LOGS.length[1] - LOGS.length[0]) * rg());
      const r = Math.fround(LOGS.radius[0] + (LOGS.radius[1] - LOGS.radius[0]) * rg());
      const shade = 0.999 * rg();
      const priority = rg();
      beside(s, side * out);
      let free = true;
      alongLog(Math.fround(P3[0]), Math.fround(P3[2]), yaw, length, r, (x, z, girth) => {
        free = free && x > xMin && x < xMax && !inBrook(x, r + 0.3) && !onWall(x, z, r + 0.6) && !atHouse(x, z, r) && !masked(x, z, girth, 0.2, true) && barkGap(x, z, r) > 0.1;
      });
      if (!free) continue;
      put('log', P3[0], P3[2], yaw, length, r, 5 + shade, priority);
      break;
    }
  }

  // cover sorted by X too
  const packed = {};
  for (const kind in cover) {
    yield 0.97;
    const list = cover[kind];
    const items = list.length / RECORD;
    const by = Array.from({ length: items }, (_, i) => i).sort((p, q) => list[p * RECORD] - list[q * RECORD] || list[p * RECORD + 2] - list[q * RECORD + 2] || p - q);
    const out = new Float32Array(list.length);
    for (let i = 0; i < items; i++) for (let j = 0; j < RECORD; j++) out[i * RECORD + j] = list[by[i] * RECORD + j];
    packed[kind] = out;
  }

  yield 0.99;
  // ---- colliders and their grid: trees, then boulders, then the pieces of the fallen trunks, each in the order of its records, then the sugarhouse
  const ranges = { trees: [0, count] };
  for (let o = 0; o < packed.boulder.length; o += RECORD) collide.push(packed.boulder[o], packed.boulder[o + 2], packed.boulder[o + 4]);
  ranges.boulders = [count, collide.length / 3];
  for (let o = 0; o < packed.log.length; o += RECORD) {
    alongLog(packed.log[o], packed.log[o + 2], packed.log[o + 3], packed.log[o + 4], packed.log[o + 5], (x, z, girth) => collide.push(x, z, girth));
  }
  ranges.logs = [ranges.boulders[1], collide.length / 3];
  ranges.props = [ranges.logs[1], ranges.logs[1] + 1];
  collide.push(house[0], house[2], SUGARHOUSE.radius);
  const colliders = Float32Array.from(collide);
  const total = colliders.length / 3;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  let widest = 0;
  for (let i = 0; i < colliders.length; i += 3) {
    x0 = Math.min(x0, colliders[i]);
    x1 = Math.max(x1, colliders[i]);
    z0 = Math.min(z0, colliders[i + 1]);
    z1 = Math.max(z1, colliders[i + 1]);
    widest = Math.max(widest, colliders[i + 2]);
  }
  const nx = Math.floor((x1 - x0) / CELL) + 1;
  const nz = Math.floor((z1 - z0) / CELL) + 1;
  const start = new Uint32Array(nx * nz + 1);
  const cellOf = (i) => Math.floor((colliders[i * 3 + 1] - z0) / CELL) * nx + Math.floor((colliders[i * 3] - x0) / CELL);
  for (let i = 0; i < total; i++) start[cellOf(i) + 1]++;
  for (let c = 0; c < nx * nz; c++) start[c + 1] += start[c];
  const fill = start.slice(0, nx * nz);
  const items = new Uint32Array(total);
  for (let i = 0; i < total; i++) items[fill[cellOf(i)]++] = i;

  return {
    seed,
    trees, treeKind, treeSpecies, treeFlags, treeRadius,
    cover: packed,
    props: {
      sapPosts: Float32Array.from(posts.flatMap(prop)),
      sapLines: Uint16Array.from(lines),
      sapCrossing: Uint16Array.from(crossing),
      blazes: Float32Array.from(blazes),
      board: Float32Array.from(board >= 0 ? prop(board) : []),
      wallStones: Float32Array.from(stones),
      sugarhouse: Float32Array.from(house),
    },
    colliders, ranges,
    grid: { cell: CELL, x0, z0, nx, nz, start, items, widest }, // widest: the largest collider radius, which a search has to reach past
  };
}

// Calls fn(X, Z, r, index) once for every collider whose centre is in a cell within reach of the point; reach has to include the collider radius.
export function eachCollider(scatter, x, z, reach, fn) {
  const { colliders, grid } = scatter;
  const i0 = Math.max(0, Math.floor((x - reach - grid.x0) / grid.cell));
  const i1 = Math.min(grid.nx - 1, Math.floor((x + reach - grid.x0) / grid.cell));
  const j0 = Math.max(0, Math.floor((z - reach - grid.z0) / grid.cell));
  const j1 = Math.min(grid.nz - 1, Math.floor((z + reach - grid.z0) / grid.cell));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const c = j * grid.nx + i;
      for (let k = grid.start[c]; k < grid.start[c + 1]; k++) {
        const o = grid.items[k] * 3;
        fn(colliders[o], colliders[o + 1], colliders[o + 2], grid.items[k]);
      }
    }
  }
}

const PUSH_PASSES = 8; // leaving one circle can enter its neighbour; a few rounds settle it
const PUSH_PAST = 1 + 1e-6; // a hair beyond the circle, so rounding does not leave the point inside

// Moves p = [X, Y, Z] out of every collider it is in or within `margin` of, in place and by the shortest way; Y stays. False if it is still not clear after PUSH_PASSES rounds.
export function pushOut(scatter, p, margin = 0) {
  const { colliders, grid } = scatter;
  const reach = grid.widest + margin;
  for (let pass = 0; pass < PUSH_PASSES; pass++) {
    const i0 = Math.max(0, Math.floor((p[0] - reach - grid.x0) / grid.cell));
    const i1 = Math.min(grid.nx - 1, Math.floor((p[0] + reach - grid.x0) / grid.cell));
    const j0 = Math.max(0, Math.floor((p[2] - reach - grid.z0) / grid.cell));
    const j1 = Math.min(grid.nz - 1, Math.floor((p[2] + reach - grid.z0) / grid.cell));
    let moved = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = j * grid.nx + i;
        for (let k = grid.start[c]; k < grid.start[c + 1]; k++) {
          const o = grid.items[k] * 3;
          const keep = colliders[o + 2] + margin;
          const dx = p[0] - colliders[o];
          const dz = p[2] - colliders[o + 1];
          const d = Math.sqrt(dx * dx + dz * dz);
          if (d >= keep) continue;
          // from the very centre every way out is as short: along +X
          p[0] = colliders[o] + (d > 1e-9 ? dx / d : 1) * keep * PUSH_PAST;
          p[2] = colliders[o + 1] + (d > 1e-9 ? dz / d : 0) * keep * PUSH_PAST;
          moved = true;
        }
      }
    }
    if (!moved) return true;
  }
  return false;
}

// First record of a list sorted by X whose X is not under x.
function firstFrom(list, x) {
  let lo = 0;
  let hi = list.length / RECORD;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (list[m * RECORD] < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

// The X from which trees are drawn with the bike at x: once it is out in the field the wood behind it stays as it was at the edge.
export function drawnFrom(scatter, x) {
  const { trees } = scatter;
  const edge = trees.length ? trees[trees.length - RECORD] : x;
  return Math.min(x, edge) - DRAWN.behind;
}

// What a refill with the bike at (x, z) draws under a tier state { far, lod, density, cards, cover }, by TRIANGLES and DRAWN; kinds: trees per archetype at [near, far] level.
export function countDrawn(scatter, state, x, z) {
  const { trees, treeKind, treeFlags } = scatter;
  const out = { trees: 0, near: 0, wood: 0, cards: 0, kinds: ARCHETYPES.map(() => [0, 0]), cover: {}, treeTriangles: 0, coverTriangles: 0, triangles: 0 };
  for (let i = firstFrom(trees, drawnFrom(scatter, x)), e = firstFrom(trees, x + state.far); i < e; i++) {
    const o = i * RECORD;
    if (!(trees[o + 7] < state.density)) continue;
    const level = Math.hypot(trees[o] - x, trees[o + 2] - z) < state.lod ? 0 : 1;
    out.trees++;
    out.kinds[treeKind[i]][level]++;
    if (level === 0) out.near++;
    out.wood += TRIANGLES.wood[treeKind[i]][level];
    if (!(treeFlags[i] & FLAGS.snag)) out.cards += Math.ceil(TRIANGLES.cards[treeKind[i]][level] * state.cards);
  }
  out.treeTriangles = out.wood + 2 * out.cards;
  for (const kind in DRAWN.range) {
    const list = scatter.cover[kind];
    const range = DRAWN.range[kind] * (DRAWN.scaled.includes(kind) ? state.cover : 1);
    let items = 0;
    for (let i = firstFrom(list, x - range), e = firstFrom(list, x + range); i < e; i++) {
      if (Math.hypot(list[i * RECORD] - x, list[i * RECORD + 2] - z) <= range) items++;
    }
    out.cover[kind] = items;
    out.coverTriangles += items * TRIANGLES.cover[kind];
  }
  out.triangles = out.treeTriangles + out.coverTriangles;
  return out;
}

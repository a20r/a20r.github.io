// Owner: W6. The trees: five archetypes built in code at two levels of detail, instanced from the scatter records and refilled around the bike.

import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, ShaderChunk, Vector3 } from 'three';
import { ARCHETYPES, DRAWN, FLAGS, RECORD, SIZES, SPECIES, TINTS, TRIANGLES, drawnFrom } from './scatter.js';
import { ATLAS, TILE, tileUV } from './textures.js';
import { TIERS } from './tiers.js';
import { lcg } from './rng.js';
import { LEAF, SWAP, SWAP_GLSL, SWAP_VERTEX, WIND_GLSL } from './foliage.js';

const STEP = 5; // m the bike rides between refills; a tree changes its level of detail only then
const HOLD = 2; // m past the lod line a tree keeps the level it has, so one standing on the line does not change back and forth
const EDGE = [15, 5]; // m inside the far distance over which a tree rises out of the ground
const SUNK = 0.4; // m the foot of a trunk starts under the ground, so a slope shows no gap

// what a species does to the grey of its bark texture
// sugar maple warm grey and plated, red maple paler and smoother, beech silver grey, yellow birch bronze, hemlock dark red-brown
const BARK = {
  sugarMaple: 0xbcc0c6, redMaple: 0xccd2da, ash: 0xc0beb8, beech: 0xd6e0ea, yellowBirch: 0xd9b074, paperBirch: 0xffffff, aspen: 0xe0e4cc, hemlock: 0xa08c88, spruce: 0x9c9c9c, pine: 0xbcaca0,
};
// per archetype: [dark base and marks of a birch, plate contrast, moss on the uphill foot]
const BARK_LOOK = { maple: [0, 1, 1], pole: [0, 0.75, 0.8], beech: [0, 0.25, 0.7], birch: [1, 0.35, 0.5], conifer: [0, 1.1, 0.9] };

// The shape of each broadleaf archetype, in m for a tree of the height in SIZES. bole: where the trunk forks and where the last limbs leave; stems: how many
// leaders it forks into and how far they lean out (degrees); rise: degrees above level at which a limb starts and how far it turns up along its length;
// ball: centre height and radii of the crown; flat: how much the leaf cards lie level.
const SHAPES = {
  maple: { bark: 'maple', tiles: 'maple', chest: 0.275, sides: 8, bole: [8.6, 12.4], top: 19.5, stems: 3, stemSides: 5, spread: [20, 32], limbs: 5, limbSides: 3, reach: [6.2, 7.6], rise: [30, 40], twigs: 5, ball: [16.6, 6.4, 7.6], card: 2.0, flat: 0.3, sway: 0.2, stubs: 0, low: [0.5, 0.74, 1.3], lowCards: 0.1, sprouts: 0.03 },
  pole: { bark: 'maple', tiles: 'oval', chest: 0.11, sides: 7, bole: [10.2, 13.6], top: 16.6, stems: 2, stemSides: 4, spread: [12, 22], limbs: 4, limbSides: 3, reach: [3.5, 4.7], rise: [52, 18], twigs: 3, ball: [14.3, 3.9, 4.3], card: 1.65, flat: 0.25, sway: 0.3, stubs: 0, low: [0.42, 0.68, 1], lowCards: 0.12, sprouts: 0.04 },
  beech: { bark: 'beech', tiles: 'oval', chest: 0.135, sides: 8, bole: [4.4, 11], top: 14.2, stems: 2, stemSides: 4, spread: [26, 40], limbs: 6, limbSides: 3, reach: [4.2, 5.4], rise: [12, 18], twigs: 4, ball: [9.8, 5.0, 6.2], card: 1.7, flat: 0.5, sway: 0.2, stubs: 1, sprouts: 0.02 },
  birch: { bark: 'birch', tiles: 'oval', chest: 0.105, sides: 7, bole: [8.6, 12.8], top: 15.6, stems: 1, stemSides: 4, spread: [3, 8], limbs: 4, limbSides: 3, reach: [3.9, 5.0], rise: [58, -34], twigs: 6, ball: [13.4, 4.3, 4.8], card: 1.8, flat: 0.25, sway: 0.6, bow: 0.9, stubs: 0, sprouts: 0.04 },
};
// stubs: knots where the stand pruned a limb off the bole; low: [from, to] share of the bole height and reach factor of one live limb low on the trunk,
// which takes lowCards of the leaves; sprouts: share of the leaves in small sprouts hugging the bole between SPROUTS m
const SPROUTS = [3.2, 6.2];
const PALE = { paperBirch: 1.5, aspen: 1.15 }; // bark that is brighter than a texture times white can be
const CONIFER = { bark: 'conifer', chest: 0.165, tiers: [[4.2, 3.1, 6], [6, 3.3, 7], [8, 2.9, 7], [10.2, 2.4, 6], [12.5, 1.8, 5], [14.7, 1.2, 4]], top: 18, stubs: 8 };

// The stand beyond the band of the records, m uphill of the trail: without it the forest is a strip and ends in sky. tints: [index into TINTS, share]
// A tree with open ground beside it grows its crown lower and wider: share of the samples ring [m] around it that find the canopy under `cover`
const EDGE_TREE = { ring: [8, 14, 21], cover: 0.12, wider: 0.34, lower: 0.42, keep: 4.5 }; // keep: m from the centre line inside which it keeps its height, so no leaf drops into the headroom
const BEYOND = { from: 42, to: 84, field: 68, perMetre: 1.1, scale: [0.8, 1.25], tints: [[0, 0.38], [1, 0.25], [4, 0.17], [3, 0.1], [5, 0.07], [2, 0.03]] };
const BEYOND_DRAWN = [180, 320]; // m of X behind and ahead of the bike in which the stand is drawn: past that the fog has all but a few faint trunks, in every bound view

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, t) => a + (b - a) * t;
const RAD = Math.PI / 180;

// A tube along a path. A vertex is its point on the axis plus an offset, so each tree can have its own girth without a wider crown.
function tube(wood, path, radii, sides, { around = 1, tone = 1, flare = 0 } = {}) {
  const first = wood.position.length / 3;
  const whole = unit(add(path[path.length - 1], path[0], -1));
  const ref = Math.abs(whole[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0];
  let run = 0;
  for (let i = 0; i < path.length; i++) {
    const along = unit(add(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)], -1));
    const u = unit(cross(ref, along));
    const w = cross(along, u);
    if (i) run += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
    // bark is darker and greener at the foot, where it stays damp
    const damp = Math.min(1, Math.max(0, (path[i][1] + SUNK) / 1.6));
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * 2 * Math.PI;
      const n = add([u[0] * Math.cos(a), u[1] * Math.cos(a), u[2] * Math.cos(a)], w, Math.sin(a));
      // roots: the foot is wider where a root leaves it, and the ring above it still shows them
      const r = radii[i] * (i < 2 ? 1 + flare * (i ? 0.4 : 1) * (0.55 + 0.45 * Math.cos(3 * a + 1)) : 1);
      wood.position.push(path[i][0], path[i][1], path[i][2]);
      wood.out.push(n[0] * r, n[1] * r, n[2] * r);
      wood.normal.push(n[0], n[1], n[2]);
      wood.uv.push((around * j) / sides, run / TILE.bark[1]);
      wood.color.push(tone * mix(0.58, 1, damp), tone * mix(0.66, 1, damp), tone * mix(0.5, 1, damp));
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = first + i * (sides + 1) + j;
      const b = a + sides + 1;
      wood.index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
}

// One leaf card. centre, and the half extents right and up; `up` runs from the stem of the tile to its tip. ball: [centre, radii] of the crown it is in.
function card(cards, centre, right, up, tile, ball, rng, free = null) {
  const [u0, v0, u1, v1] = tile;
  const flip = rng() < 0.5;
  const seed = rng();
  const quad = [];
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = [centre[0] + sx * right[0] + sy * up[0], centre[1] + sx * right[1] + sy * up[1], centre[2] + sx * right[2] + sy * up[2]];
    // where in the ball of leaves the corner is: the shell is lit and the core is dark
    const d = [(p[0] - ball[0][0]) / ball[1][0], (p[1] - ball[0][1]) / ball[1][1], (p[2] - ball[0][2]) / ball[1][2]];
    const n = unit([d[0], d[1] + 0.2, d[2]]);
    quad.push(...p, ...n, (sx < 0) !== flip ? u0 : u1, sy < 0 ? v1 : v0, ...centre, seed, Math.min(1, Math.hypot(d[0], d[1], d[2])), free ? (sy < 0 ? free[0] : free[1]) : 0.5 + 0.5 * rng());
  }
  cards.push(quad);
}

function geometryOf(wood, cards, rng) {
  const timber = new BufferGeometry();
  timber.setAttribute('position', new BufferAttribute(new Float32Array(wood.position), 3));
  timber.setAttribute('aOut', new BufferAttribute(new Float32Array(wood.out), 3));
  timber.setAttribute('normal', new BufferAttribute(new Float32Array(wood.normal), 3));
  timber.setAttribute('uv', new BufferAttribute(new Float32Array(wood.uv), 2));
  timber.setAttribute('color', new BufferAttribute(new Float32Array(wood.color), 3));
  timber.setIndex(wood.index);
  // cards in random order, so a share of a crown is a draw range
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const n = cards.length;
  const data = { position: new Float32Array(n * 12), normal: new Float32Array(n * 12), uv: new Float32Array(n * 8), aCard: new Float32Array(n * 16), aShade: new Float32Array(n * 8) };
  const index = [];
  cards.forEach((quad, c) => {
    for (let v = 0; v < 4; v++) {
      const o = v * 14;
      data.position.set(quad.slice(o, o + 3), (c * 4 + v) * 3);
      data.normal.set(quad.slice(o + 3, o + 6), (c * 4 + v) * 3);
      data.uv.set(quad.slice(o + 6, o + 8), (c * 4 + v) * 2);
      data.aCard.set(quad.slice(o + 8, o + 12), (c * 4 + v) * 4);
      data.aShade.set(quad.slice(o + 12, o + 14), (c * 4 + v) * 2);
    }
    index.push(c * 4, c * 4 + 1, c * 4 + 2, c * 4, c * 4 + 2, c * 4 + 3);
  });
  const leaves = new BufferGeometry();
  leaves.setAttribute('position', new BufferAttribute(data.position, 3));
  leaves.setAttribute('normal', new BufferAttribute(data.normal, 3));
  leaves.setAttribute('uv', new BufferAttribute(data.uv, 2));
  leaves.setAttribute('aCard', new BufferAttribute(data.aCard, 4));
  leaves.setAttribute('aShade', new BufferAttribute(data.aShade, 2));
  leaves.setIndex(index);
  return { wood: timber, cards: leaves, woodTriangles: wood.index.length / 3, cardCount: n };
}

const emptyWood = () => ({ position: [], out: [], normal: [], uv: [], color: [], index: [] });

// A maple, a pole, a beech or a birch: a bole with a flared foot that forks into leaders, limbs that leave the leaders and turn up, side branches
// off the limbs, and leaf cards on the outer half of every limb. level 0 is the tree beside the trail, level 1 the same tree far away.
export function broadleaf(kind, level, seed = 7) {
  const shape = SHAPES[kind];
  const rng = lcg(seed * 977 + ARCHETYPES.indexOf(kind) * 131 + 5);
  const k = ARCHETYPES.indexOf(kind);
  const H = SIZES[k].height;
  const R = shape.chest;
  const wood = emptyWood();
  const cards = [];
  // a card shows four clusters of the atlas at once: leaves half as large as one tile to a card would make them
  const tiles = [tileUV([0, 0, 2, 2]), tileUV([2, 0, 2, 2])];
  const ball = [[0, shape.ball[0], 0], [shape.ball[1], shape.ball[2], shape.ball[1]]];
  const around = Math.max(1, Math.round((2 * Math.PI * R) / TILE.bark[0]));
  const bow = shape.bow || 0;
  // the axis of the trunk: it wanders a little, and a birch bows
  const axis = (y) => {
    const t = y / H;
    return [bow * Math.sin(Math.PI * t) + 0.12 * Math.sin(5.1 * t + 1), y, 0.5 * bow * t * t + 0.1 * Math.sin(4.3 * t + 2)];
  };
  const fork = shape.bole[0];
  const girth = (y) => R * mix(1, 0.62, (y - 1.3) / (fork - 1.3));
  const turn = rng() * 2 * Math.PI;

  // leaders from the fork: each leans out and turns back toward the light above, so the crown is a vase and not a pole with sticks
  const stems = [];
  for (let s = 0; s < shape.stems; s++) {
    const a = turn + (s * 2 * Math.PI) / shape.stems + (rng() - 0.5) * 0.7;
    const top = shape.top * (s ? mix(0.84, 0.95, rng()) : 1);
    const lean = Math.tan(mix(shape.spread[0], shape.spread[1], rng()) * RAD) * (top - fork) * 0.5;
    const at = (t) => {
      const p = axis(mix(fork, top, t));
      const d = lean * (1 - (1 - t) * (1 - t));
      return [p[0] + d * Math.cos(a), p[1], p[2] + d * Math.sin(a)];
    };
    stems.push({ a, top, at, r: girth(fork) * (shape.stems > 2 ? 0.64 : shape.stems > 1 ? 0.76 : 0.9) });
  }

  if (level === 1) {
    // far away the bole is three faces to the fork and each of two leaders one more: a fork reads as a tree, a pole as a post
    if (stems.length > 1) tube(wood, [-SUNK, fork * 0.5, fork].map(axis), [R * 1.2, girth(fork * 0.5), girth(fork)], 3, { around });
    else tube(wood, [-SUNK, fork, shape.top].map(axis), [R * 1.2, girth(fork), R * 0.08], 3, { around });
    if (stems.length > 1) for (const st of stems.slice(0, 2)) tube(wood, [st.at(0), st.at(1)], [st.r, R * 0.06], 3, { around, tone: 0.8 });
  } else {
    // the flare of the roots ends a hand above the ground; the bole swells and narrows a little, as no trunk is a turned column
    const mid = [mix(1.3, fork, 0.3), mix(1.3, fork, 0.68)];
    const ys = [-SUNK, 0.12, 0.6, mid[0], mid[1], fork];
    tube(wood, ys.map(axis), [R * 1.45, R * 1.17, R * 1.04, girth(mid[0]) * 1.02, girth(mid[1]) * 0.98, girth(fork)], shape.sides, { around, flare: 0.45 });
    for (const st of stems) tube(wood, [0, 0.35, 0.7, 1].map(st.at), [st.r, st.r * 0.7, st.r * 0.42, R * 0.04], shape.stemSides, { around, tone: 0.86 });
    // knots where the stand pruned a limb off: a short swelling, not a spike
    for (let s = 0; s < shape.stubs; s++) {
      const a = rng() * 2 * Math.PI;
      const y = mix(3, fork - 0.8, rng());
      const l = mix(0.08, 0.2, rng()) + girth(y);
      const from = axis(y);
      tube(wood, [from, [from[0] + Math.cos(a) * l, y + 0.05, from[2] + Math.sin(a) * l]], [girth(y) * 0.3, girth(y) * 0.12], 3, { around, tone: 0.62 });
    }
  }
  // one live limb low on the trunk: leaves at 4 to 8 m, where a rider looks, and not only a ceiling of them
  let low = null;
  if (shape.low) {
    const y0 = fork * mix(shape.low[0], shape.low[1], rng());
    const a = rng() * 2 * Math.PI;
    const l = mix(1.5, 2.4, rng()) * shape.low[2];
    const base = axis(y0);
    low = { path: [base, [base[0] + Math.cos(a) * l * 0.55, y0 + 0.08 * l, base[2] + Math.sin(a) * l * 0.55], [base[0] + Math.cos(a + 0.35) * l, y0 + 0.42 * l, base[2] + Math.sin(a + 0.35) * l]], dir: [Math.cos(a), 0, Math.sin(a)] };
    if (level === 0) tube(wood, low.path, [girth(y0) * 0.2, girth(y0) * 0.1, R * 0.025], 3, { around, tone: 0.7 });
  }

  // limbs: leave the leader that faces their way, head out and turn up (or droop, for a birch)
  const limbs = [];
  for (let l = 0; l < shape.limbs; l++) {
    const y0 = mix(shape.bole[0], shape.bole[1], shape.limbs > 1 ? l / (shape.limbs - 1) : 0);
    const azimuth = turn + l * 2.399 + (rng() - 0.5) * 0.5;
    const dir = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    let stem = stems[0];
    for (const st of stems) if (Math.cos(st.a - azimuth) > Math.cos(stem.a - azimuth)) stem = st;
    const length = mix(shape.reach[0], shape.reach[1], rng()) * mix(1, 0.72, (y0 - shape.bole[0]) / Math.max(1, shape.bole[1] - shape.bole[0]));
    const path = [stem.at(Math.min(1, (y0 - fork) / (stem.top - fork)))];
    const steps = 8;
    let slope = (shape.rise[0] + (rng() - 0.5) * 16) * RAD;
    const bend = ((rng() - 0.5) * 0.5) / steps;
    let heading = azimuth;
    for (let i = 1; i <= steps; i++) {
      // a limb grows toward the light it finds: no two stretches of it run the same way
      slope += (shape.rise[1] * RAD) / steps + (rng() - 0.5) * 0.3;
      heading += bend + (rng() - 0.5) * 0.42;
      const p = path[i - 1];
      const d = length / steps;
      path.push([p[0] + d * Math.cos(slope) * Math.cos(heading), p[1] + d * Math.sin(slope), p[2] + d * Math.cos(slope) * Math.sin(heading)]);
    }
    limbs.push({ path, dir, length });
    if (level === 0) {
      const r0 = Math.min(stem.r * 0.7, R * mix(0.4, 0.28, l / shape.limbs));
      const picks = [0, 3, 5, 8];
      tube(wood, picks.map((i) => path[i]), picks.map((i) => r0 * mix(1, 0.12, (i / steps) ** 0.8)), shape.limbSides, { around, tone: 0.66 });
    }
  }
  if (level === 1 && stems.length === 1) for (const l of [0, 2]) tube(wood, [limbs[l % limbs.length].path[0], limbs[l % limbs.length].path[5]], [R * 0.32, R * 0.08], 3, { around, tone: 0.8 });
  // side branches off the limbs, two segments each, that turn up toward the light
  if (level === 0) {
    for (let t = 0; t < shape.twigs; t++) {
      const limb = limbs[t % limbs.length];
      const at = limb.path[3 + 2 * (Math.floor(t / limbs.length) % 2)];
      const side = unit(cross(limb.dir, [0, 1, 0]));
      const sign = t % 2 ? 1 : -1;
      const reach = mix(0.3, 0.42, rng()) * limb.length;
      const mid = [at[0] + sign * side[0] * reach * 0.5 + limb.dir[0] * reach * 0.3, at[1] + reach * 0.18, at[2] + sign * side[2] * reach * 0.5 + limb.dir[2] * reach * 0.3];
      const end = [at[0] + sign * side[0] * reach * 0.85 + limb.dir[0] * reach * 0.55, at[1] + reach * 0.62, at[2] + sign * side[2] * reach * 0.85 + limb.dir[2] * reach * 0.55];
      tube(wood, [at, mid, end], [R * 0.14, R * 0.08, R * 0.02], 3, { around, tone: 0.6 });
      limb.twigs = (limb.twigs || []).concat([[at, mid, end]]);
    }
  }

  // leaf cards: most hang on the outer half of a limb and its side branches, the rest close the top over the leaders
  const count = TRIANGLES.cards[k][level];
  // a far crown has fewer cards and the same leaf area
  const size = shape.card * Math.sqrt(TRIANGLES.cards[k][0] / count);
  const onTop = Math.round(count * 0.34);
  const onLow = low ? Math.round(count * shape.lowCards) : 0;
  const onSprout = onLow + Math.round(count * (shape.sprouts || 0));
  for (let c = 0; c < count; c++) {
    let centre;
    let out;
    let small = 1;
    let flat = level === 0 ? shape.flat : 0;
    if (c >= onLow && c < onSprout) {
      // sprouts on the bole itself, where a trunk in sun puts out a few leaves
      const a = rng() * 2 * Math.PI;
      const y = mix(SPROUTS[0], SPROUTS[1], rng());
      const r = girth(y) + mix(0.12, 0.45, rng());
      const p = axis(y);
      centre = [p[0] + r * Math.cos(a), y, p[2] + r * Math.sin(a)];
      out = [Math.cos(a), 0, Math.sin(a)];
      small = 0.5;
    } else if (c < onLow) {
      // a spray along the outer part of the low limb, smaller than the leaves of the crown
      const t = mix(0.35, 1, rng());
      const p = t < 0.5 ? add(low.path[0], add(low.path[1], low.path[0], -1), 2 * t) : add(low.path[1], add(low.path[2], low.path[1], -1), 2 * t - 1);
      const spread = size * mix(0.15, 0.4, rng());
      const a = rng() * 2 * Math.PI;
      centre = [p[0] + Math.cos(a) * spread, p[1] + Math.sin(a) * spread * 0.5, p[2] + Math.sin(a + 1) * spread];
      out = low.dir;
      small = 0.7;
    } else if (c < count - onTop) {
      const limb = limbs[c % limbs.length];
      const twig = limb.twigs && rng() < 0.4 ? limb.twigs[Math.floor(rng() * limb.twigs.length)] : null;
      let p;
      if (twig) {
        // the outer part of a side branch
        const t = mix(0.4, 1, rng());
        p = add(twig[1], add(twig[2], twig[1], -1), t);
      } else {
        // leaves come in clumps along a limb with sky between them, not as an even coat
        const t = [0.56, 0.8, 1.02][Math.floor(rng() * 3)] + (rng() - 0.5) * 0.18;
        const f = Math.min(7.999, t * 8);
        const i = Math.floor(f);
        p = add(limb.path[i], add(limb.path[i + 1], limb.path[i], -1), f - i);
      }
      const spread = size * mix(0.2, 0.6, rng());
      const a = rng() * 2 * Math.PI;
      const side = unit(cross(limb.dir, [0, 1, 0]));
      centre = [p[0] + side[0] * Math.cos(a) * spread, p[1] + Math.sin(a) * spread * 0.7, p[2] + side[2] * Math.cos(a) * spread];
      out = limb.dir;
    } else {
      // the top: over the leaders, and lying open to the sky, so a crown seen from above is a crown
      const st = stems[c % stems.length];
      const a = st.a + (rng() - 0.5) * 2.6;
      const lift = mix(0.2, 1, rng());
      const r = Math.sqrt(1 - lift * lift) * mix(0.3, 0.95, rng());
      const tip = st.at(1);
      centre = [tip[0] * 0.6 + r * ball[1][0] * Math.cos(a), ball[0][1] + lift * ball[1][1] * 0.92, tip[2] * 0.6 + r * ball[1][2] * Math.sin(a)];
      out = [Math.cos(a), 0, Math.sin(a)];
      flat = level === 0 ? 0.68 : 0.6;
      small = 1.35;
    }
    // a card lies near level like a spray of leaves, or stands, so the crown has leaves from every side
    const lying = rng() < flat;
    const face = unit(lying
      ? [out[0] * 0.45 + (rng() - 0.5) * 0.6, 1, out[2] * 0.45 + (rng() - 0.5) * 0.6]
      : [out[0] + (rng() - 0.5) * 1.6, (rng() - 0.3) * 0.9, out[2] + (rng() - 0.5) * 1.6]);
    const spin = rng() * 2 * Math.PI;
    const e1 = unit(cross(face, Math.abs(face[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const e2 = cross(face, e1);
    const h = 0.5 * size * small * mix(0.85, 1.15, rng());
    const right = [(e1[0] * Math.cos(spin) + e2[0] * Math.sin(spin)) * h, (e1[1] * Math.cos(spin) + e2[1] * Math.sin(spin)) * h, (e1[2] * Math.cos(spin) + e2[2] * Math.sin(spin)) * h];
    const up = cross(face, right);
    const pick = rng();
    const tile = pick < (level === 1 ? 0.35 : 0.55) ? tiles[0] : tiles[1];
    card(cards, centre, right, up, tile, ball, rng);
  }
  return geometryOf(wood, cards, rng);
}

// The hemlock: a straight trunk to the tip with dead stubs low down, and tiers of flat boughs that droop, each with needles hanging under it.
export function conifer(level, seed = 7) {
  const rng = lcg(seed * 977 + 4 * 131 + 5);
  const H = SIZES[4].height;
  const R = CONIFER.chest;
  const wood = emptyWood();
  const cards = [];
  const bough = tileUV(ATLAS.hemlock);
  const droop = tileUV(ATLAS.hemlockDroop);
  const around = 1;
  const axis = (y) => [0.08 * Math.sin(0.5 * y), y, 0.06 * Math.sin(0.4 * y + 1)];
  if (level === 1) {
    tube(wood, [-SUNK, 2.5, 9, H - 1].map(axis), [R * 1.4, R * 0.95, R * 0.55, R * 0.08], 4, { around });
  } else {
    tube(wood, [-SUNK, 0.1, 0.6, 6, 12, H - 0.5].map(axis), [R * 1.4, R * 1.15, R * 1.03, R * 0.74, R * 0.42, R * 0.05], 6, { around, flare: 0.35 });
    // dead stubs below the first live tier
    for (let s = 0; s < CONIFER.stubs; s++) {
      const a = rng() * 2 * Math.PI;
      const y = mix(2.6, 7.5, (s + rng()) / CONIFER.stubs);
      const l = mix(0.7, 1.8, rng());
      tube(wood, [axis(y), [Math.cos(a) * l, y - 0.15 * l, Math.sin(a) * l]], [R * 0.12, R * 0.03], 3, { around, tone: 0.75 });
    }
  }
  const count = TRIANGLES.cards[4][level];
  const tiers = CONIFER.tiers;
  // the cards a tier gets: by its share of all boughs
  const boughs = tiers.reduce((n, t) => n + t[2], 0);
  let left = count - 2;
  tiers.forEach(([y, reach, n], t) => {
    const gap = (t + 1 < tiers.length ? tiers[t + 1][0] : CONIFER.top) - y;
    // the top of a tier takes the light and its underside is dark
    const ball = [axis(y - 0.3 * gap), [reach * 1.1, gap * 1.6, reach * 1.1]];
    const mine = t === tiers.length - 1 ? left : Math.round(((count - 2) * n) / boughs);
    left -= mine;
    const many = level === 1 ? Math.max(2, Math.round(mine / 2)) : n;
    const turn = rng() * 2 * Math.PI;
    // no two boughs of a tier leave at the same height, reach as far or hang as steeply: the outline is ragged
    const arms = [];
    for (let i = 0; i < many; i++) arms.push({ a: turn + (i / many) * 2 * Math.PI + (rng() - 0.5) * 0.7, y: y + (rng() - 0.5) * 0.8 * gap, length: reach * mix(0.6, 1.15, rng()) * (level === 1 ? 1.15 : 1), fall: mix(0.3, 0.75, rng()) });
    for (let c = 0; c < mine; c++) {
      const arm = arms[c % many];
      const part = level === 1 ? c % 2 : Math.floor(c / many) % 4;
      // the second bough of an arm leaves between two arms, lower, shorter and steeper
      const under = part === 3;
      // near, a bough is two sprays: the outer one bends down, so a tier droops instead of standing out as a fan
      const outer = level === 0 && part === 1;
      const a = arm.a + (under ? Math.PI / many : 0);
      const dir = [Math.cos(a), 0, Math.sin(a)];
      const side = [-dir[2], 0, dir[0]];
      const along = unit([dir[0], -(arm.fall + (under ? 0.2 : 0)), dir[2]]);
      const l = arm.length * (under ? 0.78 : 1);
      const base = axis(arm.y - (under ? 0.4 * gap : 0));
      const point = (k) => [base[0] + along[0] * k * l, base[1] + along[1] * k * l, base[2] + along[2] * k * l];
      if (part === 0 || outer || under) {
        // the flat bough: out from the trunk and down toward its tip, rolled a little about its own length
        const w = l * mix(0.24, 0.32, rng()) * (level === 1 ? 1.3 : outer ? 0.85 : 1);
        const roll = (rng() - 0.5) * 0.7;
        if (level === 1 || under) card(cards, point(0.5), [side[0] * w, roll * w, side[2] * w], [along[0] * 0.5 * l, along[1] * 0.5 * l, along[2] * 0.5 * l], bough, ball, rng, [0, 1]);
        else if (!outer) card(cards, point(0.3), [side[0] * w, roll * w, side[2] * w], [along[0] * 0.32 * l, along[1] * 0.32 * l, along[2] * 0.32 * l], bough, ball, rng, [0, 0.6]);
        else {
          const tip = unit([dir[0], -(arm.fall + 0.6), dir[2]]);
          const from = point(0.54);
          card(cards, [from[0] + tip[0] * 0.24 * l, from[1] + tip[1] * 0.24 * l, from[2] + tip[2] * 0.24 * l], [side[0] * w, roll * w, side[2] * w], [tip[0] * 0.26 * l, tip[1] * 0.26 * l, tip[2] * 0.26 * l], bough, ball, rng, [0.5, 1]);
        }
      } else {
        // needles hang from the bough: a curtain under its length, and one across near its end
        const across = part === 3;
        const hang = mix(0.9, 1.6, rng()) * Math.min(1, 0.5 + reach / 3.5) * (level === 1 ? 1.5 : 1);
        const top = point(across ? mix(0.6, 0.85, rng()) : 0.58);
        const run = across ? [side[0] * 0.42 * l, 0, side[2] * 0.42 * l] : [along[0] * 0.42 * l, along[1] * 0.42 * l, along[2] * 0.42 * l];
        const fold = across ? dir : side;
        const tilt = (rng() - 0.5) * 0.5 * hang;
        card(cards, [top[0] + fold[0] * tilt * 0.5, top[1] + 0.1 - 0.5 * hang, top[2] + fold[2] * tilt * 0.5], run, [-fold[0] * tilt * 0.5, 0.5 * hang, -fold[2] * tilt * 0.5], droop, ball, rng, [1, 0]);
      }
    }
  });
  // the leader: two crossed cards make the spire
  const tip = [axis(16.4), [1, 2.2, 1]];
  for (let c = 0; c < 2; c++) {
    const a = c * 1.57 + 0.4;
    card(cards, axis(16.3), [Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9], [0, 1.7, 0], droop, tip, rng, [0.3, 0]);
  }
  return geometryOf(wood, cards, rng);
}

// A tree of the stand beyond the records: a thin trunk under three broad cards that face the trail.
function beyondTree(seed) {
  const rng = lcg(seed * 977 + 6 * 131 + 5);
  const wood = emptyWood();
  const cards = [];
  const tiles = [tileUV([0, 0, 2, 2]), tileUV([2, 0, 2, 2])];
  tube(wood, [[0, -SUNK, 0], [0.2, 10, 0.1], [0, 16.5, -0.2]], [0.2, 0.13, 0.03], 3);
  const ball = [[0, 13, 0], [5, 5.5, 5]];
  for (let c = 0; c < 3; c++) {
    const a = (c / 3 + 0.2 * rng()) * 2 * Math.PI;
    const yaw = (rng() - 0.5) * 0.9;
    const h = 4.6 * mix(0.85, 1.15, rng());
    card(cards, [2.2 * Math.cos(a), 11 + 2.4 * c, 2.2 * Math.sin(a)], [h * Math.cos(yaw), 0, h * Math.sin(yaw)], [0, h, 0], tiles[c % 2], ball, rng);
  }
  return geometryOf(wood, cards, rng);
}

// first record whose X is not under x
// Marks the first n numbers of an instance buffer for the next upload.
function sent(attribute, n) {
  // one range an attribute, kept: a refill makes nothing new
  let range = RANGES.get(attribute);
  if (!range) RANGES.set(attribute, (range = { start: 0, count: 0 }));
  range.start = 0;
  range.count = n;
  attribute.updateRanges.length = 0;
  attribute.updateRanges.push(range);
  attribute.needsUpdate = true;
}
const RANGES = new WeakMap();

function firstFrom(trees, x) {
  let lo = 0;
  let hi = trees.length / RECORD;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trees[mid * RECORD] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// the vertex stages of the bark material: the girth of the tree, its sway and its rise at the edge of what is drawn
function timberShader(shader, uniforms) {
  Object.assign(shader.uniforms, { uBark: PLAIN_BARK }, uniforms);
  // a trunk far off is drawn a little wider and keeps more of its own colour in the haze: a pixel-thin bright line is not a tree
  const fog = ShaderChunk.fog_vertex.includes('vTrailFog') ? '\n\t#ifdef FOG_EXP2\n\t\tvTrailFog *= 1.0 - 0.16 * vTrailAway;\n\t#endif' : '';
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec3 aOut;\nattribute float aGirth;\nuniform float uTime;\nuniform vec3 uBikePos;\nuniform vec3 uWindow;\nattribute vec2 aSwap;\nvarying vec2 vTrailSwap;\nvarying float vTrailRoot;\nvarying float vTrailAway;\nvarying float vTrailMoss;\nvarying float vTrailThin;\nvarying vec3 vTrailWorld;\n${WIND_GLSL}`)
    .replace('#include <begin_vertex>', `vec3 transformed = position + aOut * aGirth;
	vTrailRoot = position.y;
	// limbs and twigs: thin wood is dark against the sky and in the shade of the crown, not grey
	vTrailThin = 1.0 - smoothstep( ${THIN[0].toFixed(3)}, ${THIN[1].toFixed(3)}, length( aOut ) * aGirth );
	vTrailSwap = ${SWAP_VERTEX};
	vTrailAway = 0.0;
	vTrailMoss = 0.0;
	#ifdef USE_INSTANCING
		vTrailAway = smoothstep( 18.0, 70.0, distance( ( modelMatrix * instanceMatrix[ 3 ] ).xyz, cameraPosition ) );
		transformed += aOut * aGirth * 0.55 * vTrailAway;
		// moss on the uphill side of the foot, where litter and water lie against it
		vTrailMoss = smoothstep( - 0.3, 0.8, - normalize( mat3( instanceMatrix ) * normal ).z );
	#endif`)
    .replace('#include <fog_vertex>', `#include <fog_vertex>${fog}`)
    .replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		mvPosition = instanceMatrix * mvPosition;
	#endif
	mvPosition = modelMatrix * mvPosition;
	#ifdef USE_INSTANCING
		vec3 trailFoot = ( modelMatrix * instanceMatrix[ 3 ] ).xyz;
		vec3 trailFromBike = trailFoot - uBikePos;
		float trailGrown = ( 1.0 - smoothstep( uWindow.x, uWindow.y, length( trailFromBike.xz ) ) ) * smoothstep( - uWindow.z, 10.0 - uWindow.z, trailFromBike.x );
		mvPosition.xyz = trailFoot + ( mvPosition.xyz - trailFoot ) * trailGrown;
		mvPosition.xyz += trailBend( trailFoot, mvPosition.y - trailFoot.y );
		mvPosition.xyz += trailSway( trailFoot, mvPosition.y - trailFoot.y, uTime );
	#endif
	vTrailWorld = mvPosition.xyz;
	mvPosition = viewMatrix * mvPosition;
	gl_Position = projectionMatrix * mvPosition;`);
  // furrowed bark shades itself in the sun, and a trunk under a lit canopy stands in light from all round
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec2 vTrailSwap;\nvarying float vTrailRoot;\nvarying float vTrailAway;\nvarying float vTrailMoss;\nvarying float vTrailThin;\nvarying vec3 vTrailWorld;\nuniform vec3 uBark;\nuniform vec3 uCutA;\nuniform vec3 uCutB;\n${SWAP_GLSL}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
	if ( trailSwapped( vTrailSwap ) ) discard;
	// the drone's line to the bike: a limb that lies across it gives way, as the leaves do, but not within reach of the bike
	vec3 trailCut = uCutB - uCutA;
	float trailCutLength = dot( trailCut, trailCut );
	if ( trailCutLength > 0.01 && distance( vTrailWorld, uCutB ) > ${LIMB_CUT[1].toFixed(2)} && ( distance( vTrailWorld, uCutA ) < ${LIMB_CUT[2].toFixed(2)} || distance( vTrailWorld, uCutA + trailCut * clamp( dot( vTrailWorld - uCutA, trailCut ) / trailCutLength, 0.0, 1.0 ) ) < ${LIMB_CUT[0].toFixed(2)} ) ) discard;`)
    // bark in broad patches as well as furrows, and leaves and soil against the foot instead of a line where the trunk meets the ground
    .replace('#include <color_fragment>', `#include <color_fragment>
	#ifdef USE_MAP
		float trailPatch = texture2D( map, vMapUv * vec2( 0.37, 0.21 ) + 0.4 ).g / max( texture2D( map, vMapUv, 9.0 ).g, 0.05 );
		diffuseColor.rgb *= mix( 1.0, trailPatch, 0.5 * uBark.y );
		// a birch is black and rough for a hand or two above the roots
		diffuseColor.rgb *= mix( 1.0, mix( 0.22, 1.0, smoothstep( 0.25, 1.3, vTrailRoot + 0.5 * ( trailPatch - 1.0 ) ) ), uBark.x );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.1, 0.045 ) * ( 0.7 + 0.5 * trailPatch ), clamp( vTrailMoss * uBark.z * ( 0.5 + trailPatch ) * ( 1.0 - smoothstep( 0.15, 0.9, vTrailRoot + 0.5 * ( trailPatch - 1.0 ) ) ), 0.0, 0.65 ) );
		diffuseColor.rgb = mix( vec3( 0.085, 0.052, 0.028 ), diffuseColor.rgb, smoothstep( 0.0, 0.16, vTrailRoot + 0.2 * ( trailPatch - 1.0 ) ) );
		diffuseColor.rgb *= mix( 0.5, 1.0, smoothstep( 0.0, 0.55, vTrailRoot ) );
	#endif
	diffuseColor.rgb *= ( 1.0 - 0.3 * vTrailAway ) * mix( 1.0, ${THIN[2].toFixed(2)}, vTrailThin );`)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= 0.62;\n\treflectedLight.indirectDiffuse *= 1.5;');
}
const PLAIN_BARK = { value: new Vector3(0, 1, 1) };
const THIN = [0.02, 0.075, 0.5]; // m of radius under which wood darkens, over which it keeps its bark colour, and the share of it a twig keeps
const LIMB_CUT = [1.1, 2.2, 2.5]; // m: wood this near the drone's line to the bike is not drawn, except this near the bike; and wood this near the drone itself

// No two crowns of a tint turn alike: a sugar maple runs from orange to red-orange, some crowns are still half green and some are past their best
const TURN = { flame: [0.28, 0.25, 0.6], green: [0.2, 0.25, 0.55], rust: [0.1, 0.3, 0.55], light: [0.84, 1.16] }; // [share, least, most] of the mix
function turned(leaf, tint, species, priority, tints) {
  const a = (priority * 7919.31) % 1;
  const b = (priority * 3307.77) % 1;
  const toward = (k, t) => {
    const c = tints[k][1];
    leaf[0] = mix(leaf[0], c.r, t);
    leaf[1] = mix(leaf[1], c.g, t);
    leaf[2] = mix(leaf[2], c.b, t);
  };
  const name = TINTS[tint];
  if (name === 'conifer') return;
  if (species === 'sugarMaple' && name === 'orange' && a < TURN.flame[0]) toward(TINTS.indexOf('scarlet'), mix(TURN.flame[1], TURN.flame[2], b));
  else if (name !== 'green' && a > 1 - TURN.green[0]) toward(TINTS.indexOf('green'), mix(TURN.green[1], TURN.green[2], b));
  else if (name !== 'green' && a < TURN.rust[0]) toward(TINTS.indexOf('rust'), mix(TURN.rust[1], TURN.rust[2], b));
  const light = mix(TURN.light[0], TURN.light[1], (a * 13.7) % 1);
  for (let c = 0; c < 3; c++) leaf[c] *= light;
}

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createTrees(env) {
  const { scatter, textures, atmosphere, foliage } = env;
  const group = new Group();
  group.name = 'trail-trees';
  const { trees, treeKind, treeSpecies, treeFlags, treeRadius } = scatter;
  const total = trees.length / RECORD;
  const base = TIERS[env.tier] || TIERS.desktop;
  const state = { far: base.far, lod: base.lod, density: base.density, cards: base.cards, cardSize: base.cardSize };
  const window = { value: new Vector3(base.far - EDGE[0], base.far - EDGE[1], DRAWN.behind) };
  let past = 0; // m the bike is beyond the last tree
  const shared = atmosphere ? atmosphere.uniforms : { uTime: { value: 0 }, uBikePos: { value: new Vector3() } };
  const cut = { uCutA: shared.uCutA || { value: new Vector3() }, uCutB: shared.uCutB || { value: new Vector3() } };
  const timberUniforms = { uTime: shared.uTime, uBikePos: shared.uBikePos, uWindow: window, ...cut };
  // one text for every hook: materials that differ only in their uniforms then share a program
  const hookOf = (uniforms) => (shader) => timberShader(shader, uniforms);

  // per record: where it stands, the colour of its leaves and of its bark, and its girth against the archetype's
  const matrices = new Float32Array(total * 16);
  const leafTint = new Float32Array(total * 3);
  const barkTint = new Float32Array(total * 3);
  const girths = new Float32Array(total);
  const slots = []; // per archetype and level: { wood, cards, woodTriangles, cardCount, capacity }
  const beyond = { count: 0, triangles: 0 }; // the far stand: drawn within BEYOND_DRAWN of the bike, and the window of the tier does not close on it
  const disposables = [];
  let drawn = 0;
  const at = [0, 0, 0];
  let lastCell = null;
  let dirty = true;

  const near2 = [0, 0];
  // 0 for a tree inside the stand, 1 for one at the edge of a field, the vista or a clearing; the trail itself is not an opening
  function openness(x, z) {
    const { course } = env;
    if (!course || !course.density || !course.fromWorld) return 0;
    let open = 0;
    let seen = 0;
    for (const r of EDGE_TREE.ring) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * 2 * Math.PI + r;
        const px = x + r * Math.cos(a);
        const pz = z + r * Math.sin(a);
        course.fromWorld(px, pz, near2);
        if (Math.abs(near2[1]) < 3) continue;
        seen++;
        if (course.density(px, pz) < EDGE_TREE.cover) open++;
      }
    }
    return seen ? Math.min(1, (3 * open) / seen) : 0;
  }

  function* prepare() {
    const tints = TINTS.map((name) => LEAF[name].map((hex) => new Color(hex)));
    const barks = SPECIES.map((name) => new Color(BARK[name]));
    for (let i = 0; i < total; i++) {
      const o = i * RECORD;
      const yaw = trees[o + 3];
      const s = trees[o + 4];
      const lean = trees[o + 5];
      const open = openness(trees[o], trees[o + 2]);
      const h = 1 + EDGE_TREE.wider * open;
      if (open && env.course.fromWorld) env.course.fromWorld(trees[o], trees[o + 2], near2);
      const v = 1 - EDGE_TREE.lower * (open && Math.abs(near2[1]) > EDGE_TREE.keep ? open : 0);
      const cy = Math.cos(yaw) * s;
      const sy = Math.sin(yaw) * s;
      const cl = Math.cos(lean);
      const sl = Math.sin(lean);
      // turn about Y by the yaw after tipping the trunk toward its own +X; an edge tree is squat
      matrices.set([cy * cl * h, -sl * s * h, -sy * cl * h, 0, cy * sl * v, cl * s * v, -sy * sl * v, 0, sy * h, 0, cy * h, 0, trees[o], trees[o + 1], trees[o + 2], 1], i * 16);
      const tint = trees[o + 6];
      const pair = tints[Math.min(tints.length - 1, Math.floor(tint))];
      const shade = tint - Math.floor(tint);
      const leaf = [mix(pair[0].r, pair[1].r, shade), mix(pair[0].g, pair[1].g, shade), mix(pair[0].b, pair[1].b, shade)];
      turned(leaf, Math.floor(tint), SPECIES[treeSpecies[i]], trees[o + 7], tints);
      leafTint.set(leaf, i * 3);
      const bark = barks[treeSpecies[i]] || barks[0];
      // one trunk is a little darker than the next
      const tone = (0.7 + 0.22 * trees[o + 7]) * (PALE[SPECIES[treeSpecies[i]]] || 1);
      barkTint.set([bark.r * tone, bark.g * tone, bark.b * tone], i * 3);
      const chest = treeKind[i] === 4 ? CONIFER.chest : SHAPES[ARCHETYPES[treeKind[i]]].chest;
      girths[i] = treeRadius[i] / (chest * s * h);
      if (i % 100 === 99) yield 0.3 * (i / total);
    }
    // the most of each archetype and level a refill can hold on this tier
    const most = new Uint16Array(ARCHETYPES.length * 2);
    const tally = new Uint16Array(ARCHETYPES.length * 2);
    let scanned = 0;
    const span = scatter.ranges && scatter.ranges.x ? scatter.ranges.x : [trees[0], trees[(total - 1) * RECORD]];
    for (let x = span[0]; x <= span[1]; x += STEP) {
      tally.fill(0);
      for (let i = firstFrom(trees, x - DRAWN.behind), e = firstFrom(trees, x + base.far); i < e; i++) {
        const near = Math.abs(trees[i * RECORD] - x) < base.lod + STEP;
        tally[treeKind[i] * 2 + 1]++;
        if (near) tally[treeKind[i] * 2]++;
      }
      for (let s = 0; s < most.length; s++) most[s] = Math.max(most[s], tally[s]);
      if (++scanned % 20 === 0) yield 0.3 + 0.1 * ((x - span[0]) / (span[1] - span[0] || 1));
    }
    yield 0.4;
    const timbers = [];
    for (let k = 0; k < ARCHETYPES.length; k++) {
      const kind = ARCHETYPES[k];
      const shape = k === 4 ? CONIFER : SHAPES[kind];
      const timber = new MeshLambertMaterial({ map: textures.bark[shape.bark], vertexColors: true });
      timbers.push(timber);
      timber.name = `trail-bark-${kind}`;
      timber.onBeforeCompile = hookOf({ ...timberUniforms, uBark: { value: new Vector3(...BARK_LOOK[kind]) } });
      if (atmosphere) atmosphere.attach(timber);
      disposables.push(timber);
      for (let level = 0; level < 2; level++) {
        const built = k === 4 ? conifer(level, scatter.seed) : broadleaf(kind, level, scatter.seed);
        yield 0.4 + 0.6 * ((k * 2 + level + 0.5) / (ARCHETYPES.length * 2));
        // room for the trees held a little past the line and for the copies drawn while a tree changes level
        const capacity = Math.max(8, Math.ceil(most[k * 2 + level] * 1.2) + 16);
        built.wood.setAttribute('aGirth', new InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1).setUsage(DynamicDrawUsage));
        for (const part of [built.wood, built.cards]) part.setAttribute('aSwap', new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage));
        const leaf = foliage.material({ crown: true, wind: true, clear: level === 0, edge: level === 0, grow: true, through: k === 4 ? 0.3 : 0.9, front: k === 4 ? 0.75 : 0.6, shade: k === 4 ? 1.1 : 1.7, flutter: k === 4 ? 0.03 : 0.05, soft: level === 1 && k !== 4 ? 0.7 : 0 });
        leaf.uniforms.uWindow = window;
        const slot = { ...built, capacity, level, kind: k, leaf };
        for (const [part, geometry, material] of [['wood', built.wood, timber], ['cards', built.cards, leaf]]) {
          const mesh = new InstancedMesh(geometry, material, capacity);
          mesh.name = `trail-${kind}-${part}-${level}`;
          mesh.instanceMatrix.setUsage(DynamicDrawUsage);
          mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3).setUsage(DynamicDrawUsage);
          mesh.frustumCulled = false;
          mesh.count = 0;
          // near cards before far crowns, and all of them after the solid things in front of them
          mesh.renderOrder = part === 'wood' ? 0 : 2 + level;
          slot[`${part}Mesh`] = mesh;
          group.add(mesh);
          disposables.push(geometry, mesh);
        }
        slots.push(slot);
        yield 0.4 + 0.6 * ((k * 2 + level + 1) / (ARCHETYPES.length * 2));
      }
    }
    yield* plantBeyond(tints, timbers);
    setCards();
  }

  // The far stand is not in the records: nothing rides into it and nothing collides with it.
  function* plantBeyond(tints, timbers) {
    const { course } = env;
    if (!course || !course.density) return;
    const rng = lcg(scatter.seed * 31 + 77);
    const P = [0, 0, 0];
    const zone = {};
    const spots = [];
    let steps = 0;
    for (let s = course.sMin; s < course.sMax; s += 1 / BEYOND.perMetre) {
      const out = mix(BEYOND.from, BEYOND.to, rng() ** 0.8);
      const draws = [rng(), rng(), rng(), rng(), rng(), rng()];
      course.toWorld(s, 0, P);
      const x = P[0] + (draws[0] - 0.5) * 3;
      const z = P[2] - out;
      course.zoneAt(s, zone);
      const field = (zone.a === 'field' ? 1 - zone.t : 0) + (zone.b === 'field' ? zone.t : 0);
      // above the field the stand is the tree line along its top edge
      if (draws[1] < field) spots.push(x, course.groundY(x, P[2] - BEYOND.field), P[2] - BEYOND.field - 0.3 * (out - BEYOND.from), draws[2], draws[3], draws[4], draws[5]);
      else if (course.density(x, z) >= 0.3) spots.push(x, course.groundY(x, z), z, draws[2], draws[3], draws[4], draws[5]);
      if (++steps % 60 === 0) yield 0.99;
    }
    const n = spots.length / 7;
    if (!n) return;
    const built = beyondTree(scatter.seed);
    built.wood.setAttribute('aGirth', new InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
    for (const part of [built.wood, built.cards]) part.setAttribute('aSwap', new InstancedBufferAttribute(new Float32Array(n * 2), 2));
    // the same options and the same hook as a far tree, so the stand adds no program; its window never closes: over the field the air is clear
    // and the hillside is seen from further than the trees of the records are drawn
    const leaf = foliage.material({ crown: true, wind: true, grow: true, through: 0.9, front: 0.6, shade: 1, flutter: 0.03, soft: 1 });
    const timber = timbers[1].clone();
    timber.name = 'trail-bark-beyond';
    const open = { uTime: shared.uTime, uBikePos: shared.uBikePos, uWindow: { value: new Vector3(1e6, 2e6, 1e6) }, uBark: { value: new Vector3(...BARK_LOOK.pole) }, ...cut };
    timber.onBeforeCompile = hookOf(open);
    if (atmosphere) atmosphere.attach(timber);
    disposables.push(timber);
    const meshes = [new InstancedMesh(built.wood, timber, n), new InstancedMesh(built.cards, leaf, n)];
    for (const mesh of meshes) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
    }
    // the whole stand is kept here; refillBeyond() draws the part near the bike
    const all = new Float32Array(n * 16);
    const kept = [new Float32Array(n * 3), new Float32Array(n * 3)];
    const m = new Float32Array(16);
    for (let i = 0; i < n; i++) {
      const o = i * 7;
      // the cards keep facing the trail: a tree turns a little, or half way round
      const yaw = (spots[o + 3] - 0.5) * 0.8 + (spots[o + 4] < 0.5 ? Math.PI : 0);
      const size = mix(BEYOND.scale[0], BEYOND.scale[1], spots[o + 5]);
      const c = Math.cos(yaw) * size;
      const sn = Math.sin(yaw) * size;
      m.set([c, 0, -sn, 0, 0, size, 0, 0, sn, 0, c, 0, spots[o], spots[o + 1], spots[o + 2], 1]);
      let pick = spots[o + 6];
      let k = 0;
      while (k < BEYOND.tints.length - 1 && pick >= BEYOND.tints[k][1]) pick -= BEYOND.tints[k++][1];
      const pair = tints[BEYOND.tints[k][0]];
      const shade = spots[o + 4];
      const tone = 0.62 + 0.2 * spots[o + 3];
      all.set(m, i * 16);
      kept[0].set([0.86 * tone, 0.88 * tone, 0.92 * tone], i * 3);
      kept[1].set([mix(pair[0].r, pair[1].r, shade), mix(pair[0].g, pair[1].g, shade), mix(pair[0].b, pair[1].b, shade)], i * 3);
    }
    meshes.forEach((mesh, part) => {
      mesh.name = `trail-beyond-${part ? 'cards' : 'wood'}`;
      mesh.frustumCulled = false;
      mesh.renderOrder = part ? 3 : 0;
      group.add(mesh);
      disposables.push(mesh.geometry, mesh);
    });
    Object.assign(beyond, { all, tints: kept, meshes, total: n, per: built.woodTriangles + 2 * built.cardCount, count: 0, triangles: 0 });
    dirty = true;
  }

  function setWindow() {
    window.value.set(state.far - EDGE[0] + past, state.far - EDGE[1] + past, DRAWN.behind + past);
  }

  function setCards() {
    for (const slot of slots) {
      slot.cardsDrawn = Math.ceil(slot.cardCount * state.cards);
      slot.cards.setDrawRange(0, 6 * slot.cardsDrawn);
      slot.leaf.uniforms.uCard.value.x = state.cardSize;
    }
  }

  // Fills the instance buffers with the trees around the bike: X from DRAWN.behind m behind it to the far distance ahead, the near level within lod.
  // A tree that crosses the lod line is drawn at both levels for SWAP s, dithered from one to the other, and keeps its level until it is HOLD m past the line.
  const shown = new Int8Array(total).fill(-1); // the level the last refill drew a tree at, -1 if it did not
  const going = new Int8Array(total).fill(-1); // the level a tree is leaving, -1 if it is not changing
  const since = new Float32Array(total); // scene time its change began
  let span = [0, 0]; // records the last refill went through
  let settles = Infinity; // scene time the last change ends

  function place(i, level, dir, t0) {
    const slot = slots[treeKind[i] * 2 + level];
    if (slot.trees >= slot.capacity) return;
    const n = slot.trees++;
    const m = slot.woodMesh.instanceMatrix.array;
    const c = slot.woodMesh.instanceColor.array;
    for (let j = 0; j < 16; j++) m[n * 16 + j] = matrices[i * 16 + j];
    for (let j = 0; j < 3; j++) c[n * 3 + j] = barkTint[i * 3 + j];
    slot.wood.attributes.aGirth.array[n] = girths[i];
    slot.wood.attributes.aSwap.array[n * 2] = t0;
    slot.wood.attributes.aSwap.array[n * 2 + 1] = dir;
    if (treeFlags[i] & FLAGS.snag) return;
    const l = slot.leafy++;
    const lm = slot.cardsMesh.instanceMatrix.array;
    const lc = slot.cardsMesh.instanceColor.array;
    for (let j = 0; j < 16; j++) lm[l * 16 + j] = matrices[i * 16 + j];
    for (let j = 0; j < 3; j++) lc[l * 3 + j] = leafTint[i * 3 + j];
    slot.cards.attributes.aSwap.array[l * 2] = t0;
    slot.cards.attributes.aSwap.array[l * 2 + 1] = dir;
  }

  // settle: finish every change at once, as when the scene stands still
  function refill(x, z, settle = false) {
    if (!slots.length) return;
    for (const slot of slots) slot.trees = slot.leafy = 0;
    drawn = 0;
    const now = shared.uTime.value;
    const start = firstFrom(trees, drawnFrom(scatter, x));
    const end = firstFrom(trees, x + state.far);
    // a tree the window has left starts again from nothing
    for (let i = span[0]; i < span[1]; i++) if (i < start || i >= end) shown[i] = going[i] = -1;
    span = [start, end];
    settles = Infinity;
    for (let i = start; i < end; i++) {
      const o = i * RECORD;
      if (!(trees[o + 7] < state.density)) continue;
      const d = Math.hypot(trees[o] - x, trees[o + 2] - z);
      const was = shown[i];
      const level = d < state.lod + (was === 0 ? HOLD : was === 1 ? -HOLD : 0) ? 0 : 1;
      if (was >= 0 && was !== level) {
        going[i] = was;
        since[i] = now;
      }
      shown[i] = level;
      if (going[i] >= 0 && (settle || now - since[i] >= SWAP)) going[i] = -1;
      drawn++;
      if (going[i] < 0) {
        place(i, level, 0, 0);
        continue;
      }
      place(i, level, 1, since[i]);
      place(i, going[i], -1, since[i]);
      settles = Math.min(settles, since[i] + SWAP);
    }
    for (const slot of slots) {
      slot.woodMesh.count = slot.trees;
      slot.cardsMesh.count = slot.leafy;
      slot.woodMesh.visible = slot.trees > 0;
      slot.cardsMesh.visible = slot.leafy > 0;
      sent(slot.woodMesh.instanceMatrix, slot.trees * 16);
      sent(slot.woodMesh.instanceColor, slot.trees * 3);
      sent(slot.cardsMesh.instanceMatrix, slot.leafy * 16);
      sent(slot.cardsMesh.instanceColor, slot.leafy * 3);
      sent(slot.wood.attributes.aGirth, slot.trees);
      sent(slot.wood.attributes.aSwap, slot.trees * 2);
      sent(slot.cards.attributes.aSwap, slot.leafy * 2);
    }
    refillBeyond(x);
  }

  // The far stand within BEYOND_DRAWN of the bike, from the matrices and tints kept by plantBeyond().
  function refillBeyond(x) {
    if (!beyond.meshes) return;
    const { all, tints, meshes, total } = beyond;
    const wm = meshes[0].instanceMatrix.array;
    const cm = meshes[1].instanceMatrix.array;
    const wc = meshes[0].instanceColor.array;
    const cc = meshes[1].instanceColor.array;
    let n = 0;
    for (let i = 0; i < total; i++) {
      const ix = all[i * 16 + 12];
      if (ix < x - BEYOND_DRAWN[0] || ix > x + BEYOND_DRAWN[1]) continue;
      for (let j = 0; j < 16; j++) wm[n * 16 + j] = cm[n * 16 + j] = all[i * 16 + j];
      for (let j = 0; j < 3; j++) {
        wc[n * 3 + j] = tints[0][i * 3 + j];
        cc[n * 3 + j] = tints[1][i * 3 + j];
      }
      n++;
    }
    for (const mesh of meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
      sent(mesh.instanceMatrix, n * 16);
      sent(mesh.instanceColor, n * 3);
    }
    beyond.count = n;
    beyond.triangles = n * beyond.per;
  }

  return {
    group,
    prepare,
    update(dtScene, pose, camera) {
      if (!pose || !Number.isFinite(pose.sRef)) return;
      // where the bike is in the world: the pose matrix places the bike's own coordinates, which run along the course
      env.course.toWorld(pose.sRef, 0, at);
      // out in the field the window stretches back to the wood: what stood at the edge stays standing
      past = at[0] - DRAWN.behind - drawnFrom(scatter, at[0]);
      setWindow();
      if (!atmosphere) shared.uTime.value += dtScene;
      const cell = Math.floor(at[0] / STEP);
      // a change of level that has run its time is put away; once the scene stands still every one is
      const still = dtScene === 0 && settles < Infinity;
      if (cell === lastCell && !dirty && !still && shared.uTime.value < settles) return;
      lastCell = cell;
      dirty = false;
      refill(at[0], at[2], dtScene === 0);
    },
    // state: the settings of the ladder in tiers.js; far, lod, density, cards and cardSize are the ones the trees follow
    apply(next = {}) {
      const preset = TIERS[next.tier] || base;
      for (const key of ['far', 'lod', 'density', 'cards', 'cardSize']) state[key] = Number.isFinite(next[key]) ? next[key] : preset[key];
      // a new ladder rung draws every tree at its level at once
      shown.fill(-1);
      going.fill(-1);
      setWindow();
      setCards();
      dirty = true;
    },
    counts() {
      let calls = 0;
      let triangles = 0;
      for (const slot of slots) {
        if (slot.trees > 0) {
          calls++;
          triangles += slot.trees * slot.woodTriangles;
        }
        if (slot.leafy > 0) {
          calls++;
          triangles += slot.leafy * slot.cardsDrawn * 2;
        }
      }
      if (beyond.count) {
        calls += 2;
        triangles += beyond.triangles;
      }
      return { calls, triangles, trees: drawn };
    },
    dispose() {
      for (const item of disposables) item.dispose();
      disposables.length = 0;
      slots.length = 0;
      group.clear();
    },
  };
}

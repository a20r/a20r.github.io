// Owner: W5. The ground as plain arrays: chunk meshes built from the course, and the section the picture shows on the wheel line.

import { FEATURES, HILL, BROOK, BERM, BENCH } from './course-data.js';
import { noise2 } from './rng.js';

export const CHUNK = 20; // m of trail per chunk
export const CHUNKS = 40; // from course.sMin to 760 m
// order of the splat weights: the first seven sum to 1, windrow brightens the litter on top of them
export const WEIGHTS = ['litter', 'loam', 'leafDust', 'moss', 'rock', 'needleDuff', 'grass', 'windrow'];
export const INNER = [0, 0.15, 0.35, 0.6, 0.85, 1.15, 1.6, 2.6, 4]; // m from the centre line: columns in trail coordinates, mirrored; five of them across the shoulder of the bench
export const OUTER = [2, 5, 10, 18, 30, 50, 80]; // m along world Z beyond the 4 m edge, on each side
export const COLS = 2 * (INNER.length + OUTER.length) - 1;
// m between rows: coarse, then fine, then finest wherever a chord of macro(s) between two rows would miss a table knot by more than the tolerance;
// fine rows also over every roller and dip, and for `brook` m of trail to either side of the brook, so the channel keeps its banks
export const ROWS = { coarse: 0.5, fine: 0.25, finest: 0.05, tolerance: 0.0015, brook: 3.5 };
// the bridge deck: planks per bridge, m between planks, m of plank thickness, and m the ground lies under the plank tops
export const PLANKS = { count: 30, gap: 0.02, thick: 0.04, sink: 0.16 };
// chunks kept drawn: from this far behind the bike to this far past the tier's far distance, m of trail; along: the share of a level look down the trail that counts as all of it
export const KEPT = { behind: 40, ahead: 10, along: 0.8 };

const [LITTER, LOAM, DUST, MOSS, ROCK, DUFF, GRASS, WINDROW] = [0, 1, 2, 3, 4, 5, 6, 7];
const MIX = 7; // weights that share the ground between them
const DUST_SHARE = 0.25; // of the riding line that is pale leaf dust
const PATCH = 0.65; // of a patch that is its own material: the rest stays the floor around it, so leaves lie on grass and on rock
// the cut uphill of the tread: m from the tread edge over which its slope is read, the rise per m at which soil begins to show and at which it is all soil, m from the edge the bare soil reaches
export const CUT = { run: 0.55, slope: [0.22, 0.36], reach: [0.05, 0.3, 0.75, 1.35] };
export const RIM_MOSS = 0.5; // share of the rim of the brook that is moss where it grows at all: it grows in patches
// the floor of each zone: its material, a second one that lies in patches and its share of the floor, how readily moss grows, and how much of a patch
// is its own material where that is not PATCH: under birches the grass comes up through the leaves and is no lawn
const FLOORS = {
  sugarbush: [LITTER, LITTER, 0, 0.4],
  hardwood: [LITTER, LITTER, 0, 0.5],
  birch: [LITTER, GRASS, 0.25, 0.3, 0.6],
  hemlock: [DUFF, LITTER, 0.15, 1],
  ledge: [LITTER, ROCK, 0.25, 0.6],
  field: [GRASS, GRASS, 0, 0],
};
// what the tread is made of, by course.surfaceKind: [litter, loam, leaf dust, moss, rock, needle duff, grass]
const TREADS = {
  leaves: [0.4, 0.6, 0, 0, 0, 0, 0],
  loam: [0, 1, 0, 0, 0, 0, 0],
  rock: [0, 0, 0, 0, 1, 0, 0],
  plank: [0, 1, 0, 0, 0, 0, 0],
  grass: [0, 0.45, 0, 0, 0, 0, 0.55],
};

const EDGE = INNER.length - 1; // columns from the centre line to the 4 m edge
const MID = EDGE + OUTER.length; // the column on the centre line
const colD = new Float64Array(COLS); // d of a column; the edge it starts from for a column beyond it
const colOff = new Float64Array(COLS); // m along world Z beyond that edge
for (let c = 0; c < COLS; c++) {
  const m = Math.abs(c - MID);
  colD[c] = Math.sign(c - MID) * INNER[Math.min(m, EDGE)];
  colOff[c] = m > EDGE ? Math.sign(c - MID) * OUTER[m - EDGE - 1] : 0;
}
const STRIDE = COLS * 3;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// w becomes this share of one material
const pure = (w, i, share) => {
  for (let j = 0; j < MIX; j++) w[j] *= 1 - share;
  w[i] += share;
};

// Rows are laid out once for the whole course, so neighbouring chunks share a row and every normal sees the same neighbours.
const plans = new WeakMap();
function planOf(course) {
  let plan = plans.get(course);
  if (!plan) plans.set(course, (plan = makePlan(course)));
  return plan;
}

function makePlan(course) {
  const { sMin, ds } = course;
  const knots = Math.round((CHUNKS * CHUNK) / ds);
  const knotOf = (s) => Math.round((s - sMin) / ds);
  const decks = FEATURES.filter((f) => f.kind === 'bridge').map((f) => ({ s0: f.s0, s1: f.s1, i0: knotOf(f.s0), i1: knotOf(f.s1), half: f.width / 2 }));
  // a face is drawn at a table knot: the steps, where the ground loses height, and both ends of a deck, where it drops away under the planks
  const exact = new Map(); // knot -> the station as the course states it
  const drop = new Map(); // knot -> m lost at a step there
  for (const st of course.steps) {
    const i = knotOf(st.s);
    if (i <= 0 || i >= knots) continue;
    exact.set(i, st.s);
    drop.set(i, (drop.get(i) || 0) + st.h);
  }
  for (const d of decks) {
    if (!exact.has(d.i0)) exact.set(d.i0, d.s0);
    if (!exact.has(d.i1)) exact.set(d.i1, d.s1);
  }
  const station = (i) => (exact.has(i) ? exact.get(i) : sMin + i * ds);

  const keep = new Uint8Array(knots + 1);
  const coarse = Math.round(ROWS.coarse / ds);
  const fine = Math.round(ROWS.fine / ds);
  for (let i = 0; i <= knots; i += coarse) keep[i] = 1;
  for (const i of exact.keys()) keep[i] = 1;
  const fineOver = (a, b) => {
    for (let i = Math.max(0, knotOf(a)); i <= Math.min(knots, knotOf(b)); i++) if (i % fine === 0) keep[i] = 1;
  };
  fineOver(BROOK.s - ROWS.brook, BROOK.s + ROWS.brook);
  for (const f of course.features) if (f.type === 'rollers' || f.type === 'dip') fineOver(f.x0, f.x1);
  // does the chord from the foot of a to the lip of b leave macro(s) at a knot between them
  const misses = (a, b) => {
    const ya = course.macro(station(a));
    const yb = course.macro(station(b)) + (drop.get(b) || 0);
    for (let i = a + 1; i < b; i++) if (Math.abs(course.macro(station(i)) - (ya + ((yb - ya) * (i - a)) / (b - a))) > ROWS.tolerance) return true;
    return false;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0, b = 1; b <= knots; b++) {
      if (!keep[b]) continue;
      if (b - a > 1 && misses(a, b)) for (let i = a + 1; i < b; i++) if (b - a <= fine || i % fine === 0) keep[i] = 1;
      a = b;
    }
  }

  // link: what joins a row to the next one. 0 a strip of ground, 1 nothing (the same points again), 2 a vertical face
  const s = [];
  const knot = [];
  const side = [];
  const link = [];
  const face = [];
  const push = (i, sd, ln, fc) => {
    s.push(station(i));
    knot.push(i);
    side.push(sd);
    link.push(ln);
    face.push(fc);
  };
  const perChunk = Math.round(CHUNK / ds);
  const edge = new Int32Array(CHUNKS + 1);
  for (let i = 0; i <= knots; i++) {
    if (!keep[i]) continue;
    if (i % perChunk === 0) edge[i / perChunk] = s.length;
    if (exact.has(i)) {
      // before the face with the normal of the ground, both sides with the normal of the face, after it with the normal of the ground
      const fc = drop.has(i) ? 1 : 2;
      push(i, -1, 1, 0);
      push(i, -1, 2, fc);
      push(i, 1, 1, fc);
      push(i, 1, 0, 0);
    } else push(i, 0, 0, 0);
  }
  return {
    s: Float64Array.from(s), knot: Int32Array.from(knot), side: Int8Array.from(side), link: Uint8Array.from(link), face: Uint8Array.from(face),
    edge, decks, drop, brookX: course.position(BROOK.s)[0],
    centre: null, inner: null, frames: null, planks: null,
  };
}

const P2 = [0, 0];
const P3 = [0, 0, 0];
const NEAR = [0, 0];

// World position of the vertices of row i in doubles, 3 per column: columns c0 up to c1, each at its own place in out.
function fillRow(course, plan, i, out, o, c0 = 0, c1 = COLS) {
  const s = plan.s[i];
  const side = plan.side[i];
  const k = plan.knot[i];
  course.position(s, P2);
  const h = course.heading(s);
  const sin = Math.sin(h);
  const cos = Math.cos(h);
  const drop = side !== 0 ? plan.drop.get(k) || 0 : 0;
  let deck = null;
  for (const d of plan.decks) if ((k > d.i0 && k < d.i1) || (k === d.i0 && side > 0) || (k === d.i1 && side < 0)) deck = d;
  o += c0 * 3;
  for (let c = c0; c < c1; c++, o += 3) {
    const d = colD[c];
    const x = P2[0] + d * sin;
    const z = P2[1] + d * cos + colOff[c];
    let y = course.groundY(x, z);
    if (colOff[c] === 0) {
      const a = Math.abs(d);
      if (drop && a < HILL.blend[1]) {
        // at a step groundY takes whichever side a hair of s gives it: move the point to the side this row is on
        course.fromWorld(x, z, NEAR);
        const share = 1 - smoothstep(HILL.blend[0], HILL.blend[1], Math.abs(NEAR[1]));
        const foot = NEAR[0] >= s;
        if (side > 0 && !foot) y -= drop * share;
        else if (side < 0 && foot) y += drop * share;
      }
      // room for planks and stringers, so the plank tops are the only surface at deck height
      if (deck) y -= PLANKS.sink * (1 - smoothstep(deck.half - 0.1, deck.half + 0.15, a));
    }
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
  }
}

const ZONE = {};
const FA = new Float64Array(MIX);
const FB = new Float64Array(MIX);
const WT = new Float64Array(WEIGHTS.length);
function floorOf(id, x, z, out) {
  const f = FLOORS[id] || FLOORS.hardwood;
  out.fill(0);
  // two sizes of noise, so a patch has a ragged outline and not an oval one
  const patch = f[2] > 0 ? PATCH * (f[4] || 1) * smoothstep(1 - f[2] - 0.12, 1 - f[2] + 0.12, noise2(x / 7, z / 7, 26) + 0.3 * (noise2(x / 1.6, z / 1.6, 27) - 0.5)) : 0;
  out[f[0]] = 1 - patch;
  out[f[1]] += patch;
  return f[3];
}

// Splat weights of the ground at (x, z), which is at s along the trail and d to the right of it. face: 0 ground, 1 a step face, 2 a face under a deck end.
function weigh(course, plan, s, d, x, z, face, out, o) {
  const w = WT;
  const a = Math.abs(d);
  const right = d > 0;
  course.zoneAt(s, ZONE);
  const mossA = floorOf(ZONE.a, x, z, FA);
  const mossB = floorOf(ZONE.b, x, z, FB);
  for (let j = 0; j < MIX; j++) w[j] = FA[j] + (FB[j] - FA[j]) * ZONE.t;
  const leafy = w[LITTER] + w[DUFF];
  const u = clamp((s - course.sMin) / course.ds, 0, course.n - 1.000001);
  const iu = Math.floor(u);
  const hw = course.tables.halfWidth[iu] + (course.tables.halfWidth[iu + 1] - course.tables.halfWidth[iu]) * (u - iu);
  const kind = course.surfaceKind(s);
  const tread = TREADS[kind] || TREADS.leaves;
  const bare = kind === 'leaves' || kind === 'loam';
  // the tread, its edge frayed along the trail
  const worn = 1 - smoothstep(hw * 0.85, hw * 1.5 + 0.1, a + (noise2(s * 1.3, right ? 3.1 : 7.7, 21) - 0.5) * 0.2);
  for (let j = 0; j < MIX; j++) w[j] += (tread[j] - w[j]) * worn;
  // bedrock shows around the slab and the ledge
  if (kind === 'rock') pure(w, ROCK, 1 - smoothstep(1.2, 2.8, a + (noise2(x * 0.6, z * 0.6, 22) - 0.5) * 1.2));
  // bare soil on the cut bank, uphill of the tread: in places anywhere, and all along where the cut is steep
  if (!right && a > hw) {
    const steep = smoothstep(CUT.slope[0], CUT.slope[1], (course.surface(s, -hw - CUT.run) - course.surface(s, -hw)) / CUT.run);
    const band = smoothstep(hw + CUT.reach[0], hw + CUT.reach[1], a) * (1 - smoothstep(hw + CUT.reach[2], hw + CUT.reach[3], a + 0.3 * (noise2(s * 1.1, 9.2, 28) - 0.5)));
    pure(w, LOAM, Math.max(0.7 * noise2(s * 0.5, 1.7, 23), 0.92 * steep) * band * (1 - smoothstep(BENCH.end[0], BENCH.end[1], s)));
  }
  // packed dirt on a berm wall, outside a tight bend
  const k = course.curvature(s);
  if (k * d > 0 && Math.abs(k) > 1 / BERM.radius) pure(w, LOAM, smoothstep(1 / BERM.radius, 1 / BERM.full, Math.abs(k)) * (1 - smoothstep(hw + BERM.run, hw + BERM.run + 0.5, a)));
  // cobbles in the brook bed, moss on its banks and in blotches away from the tread
  const across = Math.abs(x - plan.brookX);
  const bed = 1 - smoothstep(BROOK.bed / 2, BROOK.width / 2, across);
  pure(w, ROCK, 0.8 * bed);
  let moss = RIM_MOSS * (1 - bed) * (1 - smoothstep(BROOK.width / 2, BROOK.width / 2 + 1.2, across)) * smoothstep(0.35, 0.6, noise2(x * 0.7, z * 0.7, 29));
  if (a > 1.2) moss = Math.max(moss, 0.7 * (mossA + (mossB - mossA) * ZONE.t) * smoothstep(0.74, 0.84, noise2(x * 0.11, z * 0.11, 24)));
  pure(w, MOSS, moss);
  if (face) pure(w, face === 1 ? ROCK : LOAM, 1);
  // the pale strip on the riding line, the lightest thing under the bike
  else if (bare) pure(w, DUST, DUST_SHARE * (1 - smoothstep(0.15, 0.35, a)));
  // leaves heaped along both tread edges
  w[WINDROW] = bare && !face ? leafy * Math.exp(-(((a - hw - 0.42) / 0.28) ** 2)) * (0.4 + 0.6 * noise2(s * 0.7, right ? 0.3 : 5.9, 25)) : 0;
  for (let j = 0; j < WEIGHTS.length; j++) out[o + j] = w[j];
}

// Splat weights of the ground at s along the trail and d to the right of it, WEIGHTS.length of them from out[o]: what a ground vertex there would carry.
export function weightsAt(course, s, d, out = new Float32Array(WEIGHTS.length), o = 0) {
  course.toWorld(s, d, P3);
  weigh(course, planOf(course), s, d, P3[0], P3[2], 0, out, o);
  return out;
}

// Chunk k covers CHUNK m from sMin + k * CHUNK and shares its end rows with its neighbours; vertex r * cols + c is row r (station s[r]), column c toward +Z.
export function buildGroundChunk(course, k) {
  const plan = planOf(course);
  const i0 = plan.edge[k];
  const i1 = plan.edge[k + 1];
  const last = plan.s.length - 1;
  const rows = i1 - i0 + 1;
  const lead = i0 > 0 ? 1 : 0;
  const tail = i1 < last ? 1 : 0;
  const P = new Float64Array((rows + lead + tail) * STRIDE);
  for (let r = -lead; r < rows + tail; r++) fillRow(course, plan, i0 + r, P, (r + lead) * STRIDE);

  const nw = WEIGHTS.length;
  const position = new Float32Array(rows * STRIDE);
  const normal = new Float32Array(rows * STRIDE);
  const uv = new Float32Array(rows * COLS * 2);
  const weight = new Float32Array(rows * COLS * nw);
  const box = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let r = 0; r < rows; r++) {
    const i = i0 + r;
    const at = (r + lead) * STRIDE;
    const s = plan.s[i];
    // a face looks along the trail toward its low side; ground takes its normal from the rows and columns around it, and only from its own side of a face
    const faced = plan.face[i];
    const h = course.heading(s);
    const mate = plan.side[i] < 0 ? at + STRIDE : at - STRIDE;
    const before = plan.side[i] < 0 ? at : mate;
    const ahead = faced && P[before + MID * 3 + 1] < P[before + STRIDE + MID * 3 + 1] ? -1 : 1;
    const up = i > 0 && plan.link[i - 1] === 0 ? at - STRIDE : at;
    const down = i < last && plan.link[i] === 0 ? at + STRIDE : at;
    for (let c = 0; c < COLS; c++) {
      const v = r * COLS + c;
      const p = at + c * 3;
      const x = P[p];
      const y = P[p + 1];
      const z = P[p + 2];
      position[v * 3] = x;
      position[v * 3 + 1] = y;
      position[v * 3 + 2] = z;
      uv[v * 2] = x;
      uv[v * 2 + 1] = z;
      for (let j = 0; j < 3; j++) {
        const q = position[v * 3 + j];
        if (q < box[j]) box[j] = q;
        if (q > box[j + 3]) box[j + 3] = q;
      }
      if (faced) {
        normal[v * 3] = ahead * Math.cos(h);
        normal[v * 3 + 2] = -ahead * Math.sin(h);
      } else {
        const l = at + (c > 0 ? c - 1 : c) * 3;
        const g = at + (c < COLS - 1 ? c + 1 : c) * 3;
        const cx = P[g] - P[l];
        const cy = P[g + 1] - P[l + 1];
        const cz = P[g + 2] - P[l + 2];
        const rx = P[down + c * 3] - P[up + c * 3];
        const ry = P[down + c * 3 + 1] - P[up + c * 3 + 1];
        const rz = P[down + c * 3 + 2] - P[up + c * 3 + 2];
        const nx = cy * rz - cz * ry;
        const ny = cz * rx - cx * rz;
        const nz = cx * ry - cy * rx;
        const len = Math.hypot(nx, ny, nz);
        normal[v * 3] = nx / len;
        normal[v * 3 + 1] = ny / len;
        normal[v * 3 + 2] = nz / len;
      }
      if (colOff[c] === 0) weigh(course, plan, s, colD[c], x, z, faced, weight, v * nw);
      else {
        course.fromWorld(x, z, NEAR);
        weigh(course, plan, NEAR[0], NEAR[1], x, z, 0, weight, v * nw);
      }
    }
  }

  const index = new Uint16Array((rows - 1) * (COLS - 1) * 6);
  let n = 0;
  for (let r = 0; r < rows - 1; r++) {
    const ln = plan.link[i0 + r];
    if (ln === 1) continue;
    for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c;
      const b = a + COLS;
      // a face exists only where the two sides differ in height
      if (ln === 2 && position[a * 3 + 1] === position[b * 3 + 1] && position[a * 3 + 4] === position[b * 3 + 4]) continue;
      index[n++] = a; index[n++] = a + 1; index[n++] = b;
      index[n++] = b; index[n++] = a + 1; index[n++] = b + 1;
    }
  }
  // position and normal: 3 per vertex in world space; uv: world X and Z in m; weight: WEIGHTS.length per vertex; index: triangles counter-clockwise from above
  return { position, normal, weight, uv, index: index.slice(0, n), rows, cols: COLS, s: plan.s.slice(i0, i1 + 1), box };
}

// Row stations of the whole course, in order. side: -1 before a face, 1 after it, 0 where there is none; a face holds four rows at one station.
export function groundRows(course) {
  const plan = planOf(course);
  return { s: plan.s, side: plan.side, edge: plan.edge };
}

// The chunks kept drawn with the bike at s and the tier's far distance: [first, last].
// look: how far the camera looks down the trail, 1 along it, -1 back up it; the kept stretch keeps its length and slides the way the camera looks.
export function chunksKept(course, s, far, look = 1, out = [0, 0]) {
  const t = (clamp(look / KEPT.along, -1, 1) + 1) / 2;
  const ahead = KEPT.behind + (far + KEPT.ahead - KEPT.behind) * t;
  const first = Math.floor((s - (KEPT.behind + far + KEPT.ahead - ahead) - course.sMin) / CHUNK);
  const end = Math.floor((s + ahead - course.sMin) / CHUNK);
  out[0] = clamp(first, 0, CHUNKS - 1);
  out[1] = clamp(end, 0, CHUNKS - 1);
  return out;
}

// Where each bump mesh stands, 7 per bump: c, hw, h, skew, kind as in course.bumps, then the height under its centre and the rise per metre of its base.
// The mesh is the raised cosine of the bump on that base line, sheared and not rotated, so on the wheel line its top is base + bump at every s.
export function bumpFrames(course) {
  const plan = planOf(course);
  if (plan.frames) return plan.frames;
  const { bumps } = course;
  const frames = new Float64Array((bumps.length / 5) * 7);
  for (let j = 0, o = 0; j < bumps.length; j += 5, o += 7) {
    const c = bumps[j];
    const hw = bumps[j + 1];
    for (let q = 0; q < 5; q++) frames[o + q] = bumps[j + q];
    frames[o + 5] = course.macro(c);
    const stepped = course.steps.some((st) => st.s > c - hw && st.s <= c + hw);
    frames[o + 6] = stepped ? -course.grade(c) : (course.macro(c + hw) - course.macro(c - hw)) / (2 * hw);
  }
  plan.frames = frames;
  return frames;
}

// The planks of every bridge, 4 per plank: where it begins and ends along the trail and the height of its top at both ends.
export function planks(course) {
  const plan = planOf(course);
  if (plan.planks) return plan.planks;
  const out = [];
  for (const d of plan.decks) {
    const pitch = (d.s1 - d.s0) / PLANKS.count;
    for (let j = 0; j < PLANKS.count; j++) {
      const a = d.s0 + j * pitch + PLANKS.gap / 2;
      const b = d.s0 + (j + 1) * pitch - PLANKS.gap / 2;
      out.push(a, b, course.macro(a), course.macro(b));
    }
  }
  plan.planks = Float64Array.from(out);
  return plan.planks;
}

// The last row at or before s: the row after a face when s is on one.
function rowAt(plan, s) {
  const rs = plan.s;
  let lo = 0;
  let hi = rs.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (rs[m] <= s) lo = m;
    else hi = m - 1;
  }
  return lo;
}

const SPAN = 2 * EDGE + 1; // columns within 4 m of the centre line
const ROW = new Float64Array(STRIDE);
// Where the heights of row i within 4 m of the centre line begin in plan.inner; a row is worked out when it is first asked for.
function innerRow(course, plan, i) {
  if (!plan.inner) plan.inner = new Float32Array(plan.s.length * SPAN).fill(NaN);
  const o = i * SPAN;
  if (plan.inner[o] !== plan.inner[o]) {
    fillRow(course, plan, i, ROW, 0, MID - EDGE, MID + EDGE + 1);
    for (let c = 0; c < SPAN; c++) plan.inner[o + c] = ROW[(MID - EDGE + c) * 3 + 1];
  }
  return o;
}

// Height of the drawn ground at s along the trail and d to the right of it, for |d| up to 4 m: the mesh as stored, read on the triangle that holds the point.
// What stands on the ground beside the wheel line takes its foot from here, so it neither floats nor sinks where the mesh cuts a corner of groundY.
export function groundAt(course, s, d) {
  const plan = planOf(course);
  const rs = plan.s;
  const i = rowAt(plan, s);
  const x = clamp(d, -INNER[EDGE], INNER[EDGE]);
  // the column at or before x and the one after it, counted from the -4 m edge
  let c = 0;
  while (c < SPAN - 2 && colD[MID - EDGE + c + 1] <= x) c++;
  const w = (x - colD[MID - EDGE + c]) / (colD[MID - EDGE + c + 1] - colD[MID - EDGE + c]);
  const o = innerRow(course, plan, i) + c;
  const a = plan.inner[o];
  const a1 = plan.inner[o + 1];
  if (!(i < rs.length - 1 && rs[i + 1] > rs[i] && s > rs[i])) return a + (a1 - a) * w;
  const u = (s - rs[i]) / (rs[i + 1] - rs[i]);
  const p = innerRow(course, plan, i + 1) + c;
  const b = plan.inner[p];
  const b1 = plan.inner[p + 1];
  // a quad is cut from its far corner on this row to its near corner on the next, as buildGroundChunk indexes it
  return u + w <= 1 ? a + (b - a) * u + (a1 - a) * w : b1 + (a1 - b1) * (1 - u) + (b - b1) * (1 - w);
}

// Height of the drawn surface on the wheel line: the upper envelope of the ground rows as stored, the bump meshes and the plank tops.
export function sectionAt(course, s) {
  const plan = planOf(course);
  if (!plan.centre) {
    const row = new Float64Array(STRIDE);
    plan.centre = new Float32Array(plan.s.length);
    for (let i = 0; i < plan.s.length; i++) {
      fillRow(course, plan, i, row, 0);
      plan.centre[i] = row[MID * 3 + 1];
    }
  }
  const rs = plan.s;
  const lo = rowAt(plan, s);
  let y = plan.centre[lo];
  if (lo < rs.length - 1 && rs[lo + 1] > rs[lo] && s > rs[lo]) y += ((plan.centre[lo + 1] - y) * (s - rs[lo])) / (rs[lo + 1] - rs[lo]);

  const frames = bumpFrames(course);
  for (let o = 0; o < frames.length; o += 7) {
    const t = (s - frames[o]) / frames[o + 1];
    if (t > -1 && t < 1) y = Math.max(y, frames[o + 5] + frames[o + 6] * (s - frames[o]) + 0.5 * frames[o + 2] * (1 + Math.cos(Math.PI * t)));
  }
  const decking = planks(course);
  for (let o = 0; o < decking.length; o += 4) {
    if (s >= decking[o] && s <= decking[o + 1]) y = Math.max(y, decking[o + 2] + ((decking[o + 3] - decking[o + 2]) * (s - decking[o])) / (decking[o + 1] - decking[o]));
  }
  return y;
}

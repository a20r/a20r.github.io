// Owner: fiona face. Her eyes: a ball with the flat clear cornea of a dog, the iris behind it seen and lit through the bend of the light, lids that lie on
// the ball, the line of tears between them. All in the frame of the head's file (eye spacings; x ahead, y up, z to her right). The ball turns with
// her gaze, the lids with her blinks, and the coat's hairs on the lids take the same turn (shut, LID_TURN).

import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Matrix3, Mesh, MeshStandardMaterial, RGBAFormat, RepeatWrapping, UnsignedByteType, Vector2, Vector3, Vector4 } from 'three';
import { tinted } from './tint.js';

const DEG = Math.PI / 180;
export const EYE = {
  // The surface in millimetres of an average dog's eye, z out through the pupil, z = 0 in the plane where cornea and white meet:
  // x² + y² + k z² + 2 centre z = cornea², k = flat ahead of that plane and 1 behind it
  mm: 0.014621, // the file's units a millimetre: her cornea measures 13.7 mm across where the average is 14.5
  cornea: 7.25,
  centre: 6.463,
  flat: 0.56,
  iris: 7,
  pupil: 0.54, // of the iris, in soft light; through the cornea it looks a tenth wider
  // linear colours
  gold: [0.113, 0.077, 0.046], // her iris is patches of these two,
  rust: [0.126, 0.066, 0.042],
  outer: [1.12, 1.08, 1.10], // lightest in its outer half
  own: [[0.98, 0.88, 0.90], [0.86, 0.89, 0.94]], // her left iris is the browner one, more olive than red
  temple: 0.9, // and so much lighter on the side of the temple, where the sky is open to it, than lids and brow would leave it
  frill: [0.05, 0.031, 0.023], // the pupil's own edge
  ring: [0.020, 0.0120, 0.0094], // the dark rim
  hole: [0.0110, 0.0090, 0.0092], // the pupil: a breath of haze in the lens, all else in it is mirrored
  haze: [0.006, 0.0062, 0.0092], // what the lens of a grown dog gives back of a sun that shines into it
  // the ball beside the iris: no white shows in her, it is brown under a wet skin; towards the nose, on the outer side, and right beside the iris
  white: [0.030, 0.0195, 0.0160],
  far: [0.0200, 0.0135, 0.0112],
  rim: [0.0070, 0.0046, 0.0040],
  // the third lid in the inner corner: there, before its free edge and at that edge, which is pigmented; and where across it one turns into the next.
  // In her right eye it is pale up to the corner, in her left only a narrow band of it is, the rest dark
  third: [
    [[0.126, 0.090, 0.083], [0.098, 0.067, 0.060], [0.0112, 0.0070, 0.0058], [0.1, 0.5, 0.90, 1.0]],
    [[0.0110, 0.0082, 0.0080], [0.062, 0.045, 0.042], [0.0112, 0.0070, 0.0058], [0.50, 0.74, 0.84, 0.99]],
  ],
  // the edges of the lids, black over the eye and hardly lighter under it, and the skin past them between its folds: over the eye, under it and round the inner corner
  lid: [[0.0050, 0.0042, 0.0043], [0.0115, 0.0088, 0.0086]],
  crease: [[0.0064, 0.0052, 0.0052], [0.024, 0.0175, 0.0163]],
  // the folds that run along a lid: millimetres past its edge, for the upper and for the lower; how wide and how deep each is
  folds: [[0.9, 2.1, 3.4], [1.45, 2.35, 3.4]],
  fold: [0.16, 0.085],
  outward: 24, // degrees each eye's axis lies outside the line to what she looks at
  shut: [84, 14], // degrees the upper and the lower lid travel in a blink where the eye is widest
  meet: 2, // degrees the shut lids overlap
  level: 14, // degrees up she looks where the lids lie as measured, in a dog that is all attention
  follow: 0.84, // how much of her gaze's rise the upper lid takes along: what it covers of the iris stays much the same
  // how far the lids close on her eyes as she softens, from attention (0) to bliss (1): the upper one sinks by so many degrees; the lower one is pushed
  // up by the cheek, when she is glad as high as in a blink: of its way, at once and with the square
  sink: 40,
  cheek: [0.02, 1.25],
  lean: -0.06, // the upper lid sinks as far by the nose as on the side of the temple: if it sank more there, it would slant and she scowl; shut it is shut everywhere
  lift: [6, 0.05], // looking up past so many degrees she takes the lower one along, so much of its way a degree
  clear: 2, // degrees of the ball that the third lid leaves free beside the iris as that turns to it,
  keeps: 0.52, // but never less than this share of itself: then the iris goes under its edge
  steep: 26, // degrees above her line of sight in which its edge leaves the round of the iris and runs straight up
  glint: 36, // degrees about the pupil that a window's picture in the cornea never leaves
  // indoors, that picture is a few small panes: half the size of one, how soft its edge is, in radians of the cornea's own turn. Measured on the cornea
  // and not on what it mirrors, or the picture would spread over the whole of an eye seen from the side
  pane: [0.027, 0.034],
  // on the trail: how much of the sun the iris takes, and how that falls as the sun grows stronger (the lids narrow, the lashes shade); of the sky in the mirror, there and indoors
  sun: [0.10, 0.8],
  sky: [0.7, 0.36],
  // the bright sky in the gaps of the leaves, as the eye mirrors it: how much brighter than the leaves, and how high the leaves hang (m), so that it runs over the eye as she runs
  gaps: [2.3, 7],
  // indoors the eye mirrors a room one cannot name: a light upper half over a darker lower one, with an uneven soft line between the two: how high the
  // line stands, how far it goes up and down, how soft it is
  line: [0.06, 0.34, 0.11],
  // how much of the light round her brow and lids let through to the iris, indoors and under the sky
  room: [0.72, 1.22],
  tears: [0.15, 0.036], // how brightly the line of tears along the lower lid mirrors a lamp, and all the light round her
};

const NU = 44; // steps from the inner corner to the outer
const THIRD = [22, 7]; // steps of the third lid up and across
const IRIS = Math.atan(EYE.cornea / EYE.centre); // how far from the pupil the iris ends, seen from the ball's middle
const LAP = 0.35; // degrees the upper lid laps over the lower at the corners
const EDGE = [2, 1]; // which of a lid's rows is its edge: the one farthest in, for the lower the line where it touches the ball
// the walls behind her eyes: in the middle of her skull, across it below them and behind the balls. The skin has only an outer side, and beside the inner
// corner, or over a lid gone down, one saw through her head to what stood behind it. Their corners in the file's frame, 5 mm under her skin, and their colour
const WALLS = [
  [[-0.25, -0.22, 0.09], [-0.25, 0.17, 0.02], [0.03, 0.17, 0.02], [0.08, 0.12, 0.025], [0.13, 0.10, 0.03], [0.20, 0.055, 0.035], [0.30, 0.0, 0.045], [0.40, -0.03, 0.055], [0.40, -0.22, 0.09]],
  [[-0.25, -0.22, 0.09], [0.40, -0.22, 0.09], [0.40, -0.24, 0.365], [0.25, -0.24, 0.405], [0.05, -0.24, 0.51], [-0.25, -0.24, 0.60]],
  [[-0.22, -0.23, 0.09], [-0.22, 0.34, 0.02], [-0.22, 0.34, 0.42], [-0.22, 0.20, 0.57], [-0.22, -0.23, 0.62]],
];
const HOLLOW = [0.0040, 0.0032, 0.0028];
const WET = [[1, 0.7, 0.35, 0.12, 0.05], [1, 1, 0.8, 0.45, 0.2, 0.05]]; // how wet each row is, upper and lower

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// An eye's own shape (e) is told in angles about the ball's middle: beta beside the line of sight, minus towards the nose, and theta up about the
// line from corner to corner, so that the turn of a lid only adds to theta.

// Theta of a lid's edge in degrees at u from the inner corner (0) to the outer (1): an arch over the line between the corners, each end as round as it is.
export function lidEdge(e, u, upper) {
  const [high, inner, outer, lean] = upper ? e.upper : e.lower;
  return lerp(e.corner[1], e.corner[3], u) + high * Math.pow(Math.max(0, 4 * u * (1 - u)), lerp(inner, outer, u)) * (1 + lean * (2 * u - 1));
}
// degrees between the lids where they are farthest apart
function widest(e) {
  let most = 0;
  for (let i = 1; i < 100; i++) most = Math.max(most, lidEdge(e, i / 100, true) - lidEdge(e, i / 100, false));
  return most;
}
// The share of its travel each lid makes at u: nothing at the corners, and shut they meet everywhere.
export function lidShare(e, u, most = widest(e)) {
  const gap = lidEdge(e, u, true) - lidEdge(e, u, false);
  return [(gap - (EYE.shut[1] * gap) / most + EYE.meet) / EYE.shut[0], gap / most];
}
// The free edge of the third lid runs round the iris, as far from it as measured, and higher up straight on behind the upper lid: beta there at theta,
// all in radians. The ball's shader has the same.
function thirdEdge(e, theta) {
  const [b, t] = e.sight.map((x) => x * DEG);
  const rise = theta - t;
  const x = Math.cos(b) * Math.cos(rise > 0 ? EYE.steep * DEG * Math.tanh(rise / (EYE.steep * DEG)) : rise);
  return Math.atan2(Math.sin(b), x) - Math.acos(Math.min(1, Math.cos((e.sight[0] - e.third) * DEG) / Math.hypot(Math.sin(b), x)));
}

// Both lids of one eye and the third in its inner corner. The file holds the lids as rows of points along the edge, from the ball over the lid's rim to
// the skin and under it.
function lidGeometry(m, e, side) {
  const pos = [];
  const col = [];
  const look = [];
  const idx = [];
  const most = widest(e);
  const along = m.along;
  const n = e.up.length / 3 / along;
  const at = [0, 0, 0];
  // the point of row j at i of NU: a smooth line through those of the file
  const point = (rows, i, j) => {
    const t = (i / NU) * (along - 1);
    const k = Math.min(along - 2, Math.floor(t));
    const f1 = t - k;
    const g = (q, c) => rows[(j * along + Math.min(along - 1, Math.max(0, q))) * 3 + c];
    for (let c = 0; c < 3; c++) {
      const [p0, p1, p2, p3] = [g(k - 1, c), g(k, c), g(k + 1, c), g(k + 2, c)];
      at[c] = (p1 + 0.5 * f1 * (p2 - p0 + f1 * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f1 * (3 * (p1 - p2) + p3 - p0)))) * 1e-4;
    }
    return at;
  };
  for (const upper of [true, false]) {
    const s = upper ? 1 : -1;
    const base = pos.length / 3;
    const rows = upper ? e.up : e.low;
    for (let i = 0; i <= NU; i++) {
      const way = [0]; // millimetres from the first row to each
      const last = [...point(rows, i, 0)];
      for (let j = 1; j < n; j++) {
        point(rows, i, j);
        way.push(way[j - 1] + Math.hypot(at[0] - last[0], at[1] - last[1], at[2] - last[2]) / EYE.mm);
        for (let c = 0; c < 3; c++) last[c] = at[c];
      }
      const run = (1 - Math.cos((i / NU) * Math.PI)) / 2;
      const own = smooth(0, 0.12, run) * smooth(0, 0.12, 1 - run); // towards the corners both lids have one colour, and one measure of what lies past the edge
      const edge = lerp(way[EDGE[0]], way[EDGE[upper ? 0 : 1]], own);
      // the skin travels with the piece of the edge it hangs from: past a corner, where both lids are sewn together, hardly at all
      point(rows, i, EDGE[upper ? 0 : 1]);
      const d0 = [0, 1, 2].map((c) => at[c] - m.C[c]);
      const hangs = clamp01((Math.asin((d0[0] * m.O[0] + d0[1] * m.O[1] + d0[2] * m.O[2]) / Math.hypot(...d0)) / DEG - e.corner[0]) / (e.corner[2] - e.corner[0]));
      const travel = lidShare(e, i === 0 || i === NU ? 0 : hangs, most)[upper ? 0 : 1];
      for (let j = 0; j < n; j++) {
        point(rows, i, j);
        const gone = way[j] - edge; // millimetres past the lid's edge
        const d = [0, 1, 2].map((c) => at[c] - m.C[c]);
        const [a, h, o] = [m.A0, m.U, m.O].map((v) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2]);
        const r = Math.hypot(a, h, o);
        const beta = Math.asin(o / r) / DEG;
        const u = clamp01((beta - e.corner[0]) / (e.corner[2] - e.corner[0]));
        const beyond = Math.max(0, e.corner[0] - beta, beta - e.corner[2]);
        const past = Math.hypot(Math.max(0, s * (Math.atan2(h, a) / DEG - lidEdge(e, u, upper))), beyond);
        const w = clamp01(1 - past / m.fade);
        const goes = travel * w * w * (3 - 2 * w) * clamp01((0.42 - r) / 0.12);
        // where the lids end in one another the upper one reaches a little over the lower, or a turn would open a gap there
        const laps = upper && (i === 0 || i === NU) ? -LAP * DEG * r : 0;
        for (let c = 0; c < 3; c++) at[c] += laps * m.U[c];
        pos.push(at[0], at[1], at[2] * side);
        const skin = smooth(0.3, 1.3, gone - (upper ? 0 : 0.9 * own));
        const light = upper ? 1 - smooth(0.06, 0.32, u) : 1 - smooth(0.6, 0.9, u);
        const rim = upper ? 0.15 * light : light * smooth(0.04, 0.24, u);
        const deep = 1 - 0.85 * smooth(3.5, 6, gone); // what lies under the hair round the eye is black like that hair
        for (let c = 0; c < 3; c++) col.push(deep * lerp(lerp(EYE.lid[0][c], EYE.lid[1][c], rim), lerp(EYE.crease[0][c], EYE.crease[1][c], upper ? 0.2 * light : light * lerp(0.2, 1, smooth(0.02, 0.26, u))), skin));
        const wet = lerp(0.18 * (1 - smooth(-0.2, 1, gone)), WET[upper ? 0 : 1][j] ?? 0, own) * (1 - 0.8 * smooth(0.72, 0.92, u));
        // how far it goes along with a blink (minus: the lower lid), how wet it is, millimetres past its edge, and u (minus: the lower lid)
        look.push(s * goes, wet, gone, s * (0.001 + run));
      }
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < n - 1; j++) {
      const a = base + i * n + j;
      const b = a + n;
      if ((s > 0) === (side > 0)) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // The third lid: a sheet on the ball that climbs to the corner behind the edges of the other two, its free edge as thick as a rim
  const base = pos.length / 3;
  const [rows3, cols3] = THIRD;
  for (let i = 0; i <= rows3; i++) for (let j = 0; j <= cols3; j++) {
    const t = Math.min(1, j / (cols3 - 2)); // the last two steps go round the edge and down to the ball
    const over = Math.max(0, j - (cols3 - 2));
    let [theta, beta, low, high, u] = [0, 0, 0, 0, 0];
    // two rows lie under the lower lid and two behind the upper one, the others between the edges of the two as they are there
    for (let k = 0; k < 5; k++) {
      beta = lerp((e.corner[0] - 1.5) * DEG, thirdEdge(e, theta), t) + [0, 1.4, 1.7][over] * DEG;
      u = clamp01((beta / DEG - e.corner[0]) / (e.corner[2] - e.corner[0]));
      [low, high] = [lidEdge(e, u, false), lidEdge(e, u, true)];
      theta = (lerp(low, high, clamp01((i - 2) / (rows3 - 4))) + ([-15, -5][i] ?? 0) + ([24, 9][rows3 - i] ?? 0)) * DEG;
    }
    const r = [m.R + 0.0058 + (e.r[0] - 0.013 - m.R - 0.0058) * (1 - t) ** 1.5, m.R + 0.0032, m.R - 0.0012][over];
    const [a, h, o] = [Math.cos(beta) * Math.cos(theta), Math.cos(beta) * Math.sin(theta), Math.sin(beta)];
    for (let c = 0; c < 3; c++) pos.push((m.C[c] + r * (m.A0[c] * a + m.U[c] * h + m.O[c] * o)) * (c === 2 ? side : 1));
    col.push(1, 1, 1);
    // the third lid: how far it gives way to the eye, how wet, how far its foot goes along with the lower lid, and in place of u 2 and more: how near its free edge
    look.push(t, side > 0 ? lerp(0.75, 0.3, smooth(0.3, 1, t)) : 0.3, -lidShare(e, u, most)[1] * (1 - smooth(0, 0.8, clamp01((theta / DEG - low) / Math.max(1, high - low)))), 2 + t);
  }
  for (let i = 0; i < rows3; i++) for (let j = 0; j < cols3; j++) {
    const a = base + i * (cols3 + 1) + j;
    const b = a + cols3 + 1;
    if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
    else idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  for (const wall of WALLS) {
    const first = pos.length / 3;
    for (const [x, y, z] of wall) {
      pos.push(x, y, z * side);
      col.push(...HOLLOW);
      look.push(0, 0, 9, 0.5); // they keep still, dry and far from any edge
    }
    for (let i = 2; i < wall.length; i++) idx.push(first, first + i - 1, first + i);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('eyeLook', new BufferAttribute(new Float32Array(look), 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // towards the corners, where the two lids meet, both take one normal, or the seam shows
  const N = g.attributes.normal;
  const half = (NU + 1) * n;
  const at0 = [0, 0, 0];
  for (const end of [0, NU]) for (let j = 0; j < n; j++) {
    for (let k = 0; k < 3; k++) at0[k] = N.array[(end * n + j) * 3 + k] + N.array[(end * n + j + half) * 3 + k];
    const l = Math.hypot(...at0) || 1;
    for (let i = 0; i <= NU / 2; i++) {
      const own = smooth(0, 0.09, (1 - Math.cos((i / NU) * Math.PI)) / 2);
      if (own === 1) break;
      for (const q of [Math.abs(end - i) * n + j, Math.abs(end - i) * n + j + half]) {
        const v = at0.map((x, k) => lerp(x / l, N.array[q * 3 + k], own));
        const m2 = Math.hypot(...v) || 1;
        N.setXYZ(q, v[0] / m2, v[1] / m2, v[2] / m2);
      }
    }
  }
  return g;
}

// The ball about its own middle, z out through the pupil; the normals come from the surface's equation in the shader.
function ballGeometry() {
  const rings = 26;
  const turns = 44;
  const { cornea: A, centre: Z, flat, mm } = EYE;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = (i / rings) ** 0.9 * 118 * DEG;
    const s = Math.sin(t);
    const c = Math.cos(t);
    // along the ray (s, c) from the middle: s² r² + k (c r - Z)² + 2 Z (c r - Z) = A²
    let r = Math.hypot(A, Z);
    if (r * c > Z) {
      const a = s * s + flat * c * c;
      const b = Z * c * (1 - flat);
      r = (-b + Math.sqrt(b * b - a * (Z * Z * (flat - 2) - A * A))) / a;
    }
    for (let k = 0; k <= turns; k++) pos.push(r * s * Math.cos((k / turns) * 2 * Math.PI) * mm, r * s * Math.sin((k / turns) * 2 * Math.PI) * mm, r * c * mm);
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < turns; k++) {
    const a = i * (turns + 1) + k;
    const b = a + turns + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The iris laid flat: across, the angle round the pupil; up, from the pupil to the rim. Red: how light it is, green: its folds, blue: gold (0) or rust (1),
// alpha: how far in the pupil's edge reaches. A brown eye is velvet: broad soft patches, threads that hardly show.
function irisTexture() {
  const W = 512;
  const H = 64;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // smooth noise with nx cells round the pupil and ny from pupil to rim
  const noise = (nx, ny) => {
    const t = Array.from({ length: nx * (ny + 1) }, rnd);
    return (a, r) => {
      const x = (a - Math.floor(a)) * nx;
      const y = clamp01(r) * ny;
      const i = Math.floor(x) % nx;
      const j = Math.min(ny - 1, Math.floor(y));
      const u = x - Math.floor(x);
      const v = y - j;
      const s = u * u * (3 - 2 * u);
      const w = v * v * (3 - 2 * v);
      const k = (i + 1) % nx;
      return lerp(lerp(t[j * nx + i], t[j * nx + k], s), lerp(t[(j + 1) * nx + i], t[(j + 1) * nx + k], s), w);
    };
  };
  const [patch, patch2, hue, hue2, thread, thread2, nap, fold, edge] = [[7, 2], [17, 4], [5, 1], [13, 3], [150, 3], [83, 4], [190, 26], [19, 9], [23, 1]].map((n) => noise(...n));
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = x / W;
    const r = y / (H - 1);
    const sway = 0.012 * (patch2(a + 0.5, r) - 0.5) * r;
    const broad = 0.62 * (patch(a, r) - 0.5) + 0.5 * (patch2(a, r) - 0.5);
    const fine = 0.17 * (thread(a + sway, r) - 0.5) + 0.2 * (thread2(a - sway, r) - 0.5) + 0.17 * (nap(a + sway, r) - 0.5);
    const o = (y * W + x) * 4;
    data[o] = 255 * clamp01(0.5 + 0.62 * broad + fine);
    // two furrows run round the pupil, broken and never quite round
    const ring = (at, k) => Math.exp(-(((r - at - 0.09 * (patch2(a + k, 0.5) - 0.5)) / 0.028) ** 2)) * smooth(0.35, 0.75, edge(a + k, 0.3));
    data[o + 1] = 255 * clamp01(0.5 + 0.55 * (fold(a + sway * 3, r) - 0.5) + 0.3 * (thread2(a + sway + 0.21, r) - 0.5) - 0.42 * (ring(0.52, 0.13) + ring(0.74, 0.57)));
    data[o + 2] = 255 * clamp01(0.5 + 1.15 * (hue(a, r) - 0.5) + 0.75 * (hue2(a, r) - 0.5));
    data[o + 3] = 255 * clamp01(0.5 + 0.8 * (edge(a, r) - 0.5) + 0.5 * (thread2(a, r) - 0.5));
  }
  const t = new DataTexture(data, W, H, RGBAFormat, UnsignedByteType);
  t.name = 'dogIris';
  t.wrapS = RepeatWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const f = (x) => { const s = Number(x).toFixed(6); return s.includes('.') ? s : `${s}.0`; };
const g3 = (a) => `vec3( ${f(a[0])}, ${f(a[1])}, ${f(a[2])} )`;

const NOISE = /* glsl */ `
float eyeHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float eyeNoise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p );
	f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
	vec4 a = vec4( eyeHash( i ), eyeHash( i + vec3( 1.0, 0.0, 0.0 ) ), eyeHash( i + vec3( 0.0, 1.0, 0.0 ) ), eyeHash( i + vec3( 1.0, 1.0, 0.0 ) ) );
	vec4 b = vec4( eyeHash( i + vec3( 0.0, 0.0, 1.0 ) ), eyeHash( i + vec3( 1.0, 0.0, 1.0 ) ), eyeHash( i + vec3( 0.0, 1.0, 1.0 ) ), eyeHash( i + vec3( 1.0, 1.0, 1.0 ) ) );
	a = mix( a, b, f.z );
	a.xy = mix( a.xy, a.zw, f.y );
	return mix( a.x, a.y, f.x );
}
`;

// How much more or less than in its middle the upper lid has sunk at u.
const LID_LEAN = `
float lidLean( float u, float shut ) { return 1.0 + ${f(EYE.lean)} * ( 2.0 * u - 1.0 ) * ( 1.0 - shut ); }`;

// Millimetres on the ball from the way h (out of the eye's middle, as if it were the right eye) to the upper and to the lower lid, and the share of the way
// from the inner corner; the lids as in lidEdge(), shut as in lidShare().
const LID_GAP = (m) => /* glsl */ `${LID_LEAN}
vec3 eyeLidGap( vec3 h, vec4 ends, vec4 up, vec4 low, float wide, vec2 shut ) {
	h = normalize( h );
	float o = clamp( dot( h, ${g3(m.O)} ), - 1.0, 1.0 );
	float beta = asin( o ) * 57.2957795;
	float theta = atan( dot( h, ${g3(m.U)} ), dot( h, ${g3(m.A0)} ) ) * 57.2957795;
	float u = clamp( ( beta - ends.x ) / ( ends.z - ends.x ), 0.0, 1.0 ), x = max( 4.0 * u * ( 1.0 - u ), 1e-4 );
	vec2 e = mix( ends.y, ends.w, u ) + vec2( up.x, low.x ) * pow( vec2( x ), mix( vec2( up.y, low.y ), vec2( up.z, low.z ), u ) ) * ( 1.0 + vec2( up.w, low.w ) * ( 2.0 * u - 1.0 ) );
	float open = e.x - e.y, rise = ${f(EYE.shut[1])} * open / wide;
	e += vec2( - shut.x * lidLean( u, shut.x ) * ( open - rise + ${f(EYE.meet)} ), shut.y * rise );
	return vec3( vec2( e.x - theta, theta - e.y ) * ( 0.0174532925 * ${f(m.R / EYE.mm)} * sqrt( 1.0 - o * o ) ), u );
}
`;

// The line of tears along the lower lid, d millimetres above the lid's edge where a pixel is so many wide: how much of the pixel it fills (where it is
// thinner than one it is as much fainter), how it tilts along the lid, for it is never even, and how much of the pixel the drops in it fill.
const TEARS = /* glsl */ `
vec3 eyeTears( float d, float pixel, float u ) {
	float slow = eyeNoise( vec3( u * 13.0, 3.0, 1.0 ) ), fine = eyeNoise( vec3( u * 34.0, 21.0, 3.0 ) );
	float high = 0.060 + 0.110 * slow, thick = max( high, 0.75 * pixel ), at = ( d - 0.5 * high ) / thick;
	float run = smoothstep( 0.56, 0.90, 0.60 * fine + 0.45 * slow + 0.10 * smoothstep( 0.22, 0.10, u ) ), bead = high * ( 0.4 + 0.6 * run ), round = max( bead, 0.75 * pixel ), up = ( d - 0.8 * bead ) / round;
	// the water gathers in the inner corner, and along the lid only single drops of it catch the light
	float foot = mix( 0.45, 1.0, smoothstep( 0.02, 0.10, u ) ) * mix( 1.0, 0.40, smoothstep( 0.16, 0.36, u ) ) * ( 1.0 - smoothstep( 0.66, 0.92, u ) );
	return vec3( exp( - at * at ) * high / thick * ( 0.14 + 0.62 * smoothstep( 0.25, 0.80, 0.6 * slow + 0.4 * fine ) ) * foot, eyeNoise( vec3( u * 19.0, 5.0, 2.0 ) ) - 0.5, run * exp( - up * up ) * bead / round * foot );
}
// what it mirrors of a lamp: the drops that stand square to the middle between lamp and eye; up: away from the lid, along: from corner to corner
float eyeTearLamp( vec3 tear, vec3 l, vec3 v, vec3 n, vec3 up ) {
	vec3 h = normalize( l + v );
	float square = dot( normalize( cross( up, n ) ), h ) + 0.45 * tear.y;
	return tear.z * exp( - square * square / 0.40 ) * smoothstep( - 0.25, 0.1, dot( h, up ) ) * smoothstep( - 0.2, 0.2, dot( l, n + up ) );
}
`;

// What the standard material's light loop calls for an eye instead of its own functions: every lamp, shadow, sky and fog of the page reaches it as it does
// anything else. The bend of the lamp's light into the iris is solved for one unknown, the sine of the angle at which it enters (a sphere stands in for
// the cornea), in two Newton steps.
const EYE_PARS = (m) => {
  const { cornea: A, centre: Z, flat, iris, mm } = EYE;
  const apex = (Math.sqrt(Z * Z + flat * A * A) - Z) / flat;
  const sphere = (9.05 / 8.668) * Math.sqrt(Z * Z + flat * A * A);
  return /* glsl */ `
uniform mat3 normalMatrix;
uniform mat3 uBallToHead;
uniform sampler2D uIris;
uniform float uPupil;
uniform vec3 uEye; // side (1 her right), turn of the upper lid, of the lower lid
uniform vec3 uThird; // the third lid's edge: beta and theta of what it runs round, and how far from there
uniform vec4 uLidEnds; // beta and theta of the inner and of the outer corner
uniform vec4 uLidUp; // the arch of the upper lid: how high, how round within and without, how far it leans
uniform vec4 uLidLow;
uniform float uLidWide; // degrees between the two where they are farthest apart
// how much of a window the brightest light is: the studio has one, the trail, which alone has fog, has the sun
#ifdef FOG_EXP2
#define EYE_ROOM 0.0
#else
#define EYE_ROOM 1.0
#endif
varying vec3 vBall;
varying vec3 vBallView;
const float EA = ${f(A)}, EC = ${f(Z)}, EK = ${f(flat)}, EI = ${f(iris)}, ER = ${f(sphere)}, EZ = ${f(apex - sphere)}, EN = 1.336, EF = 0.0207, EB = ${f(Math.hypot(A, Z))};
${NOISE}${TEARS}
vec3 eyeN, eyeV, eyeQ, eyeIris, eyeIrisN, eyeBody, eyeBodyN, eyeUp, eyeSky, eyeRay, eyeAO, eyeEdgeUp, eyeTear;
float eyeHole, eyeWin, eyeOpen, eyeFres, eyeShade, eyePix, eyeSpark, eyeLash, eyeLidOver;

float eyeFresnel( float c ) { return EF + ( 1.0 - EF ) * pow( 1.0 - clamp( c, 0.0, 1.0 ), 5.0 ); }
${LID_GAP(m)}
// the same for a place on the ball or in it, in the ball's own frame
vec3 eyeGap( vec3 p ) {
	vec3 h = uBallToHead * p;
	h.z *= uEye.x;
	return eyeLidGap( h, uLidEnds, uLidUp, uLidLow, uLidWide, uEye.yz );
}
// how much of the light reaches the iris so many millimetres below the edge of the upper lid
float eyeLidShade( float d ) { return 0.16 + 0.84 * smoothstep( - 0.6, 6.4, d ); }
// the iris is thickest at its collar, a quarter of the way out
float irisHeight( float r ) {
	float p = uPupil * EI, u = clamp( ( r - p ) / ( EI - p ), 0.0, 1.0 );
	return mix( - 0.05, 0.20, smoothstep( 0.0, 0.28, u ) ) - 0.30 * smoothstep( 0.28, 1.0, u );
}
float irisRho( float s, float a ) {
	float ci = sqrt( max( 1.0 - s * s, 1e-6 ) ), ct = sqrt( 1.0 - s * s / ( EN * EN ) );
	return ER * s - ( ER * ci - a ) * s * ( ct - ci / EN ) / ( ci * ct + s * s / EN );
}
// a lamp's light where it reaches the iris at q, 1 for a surface facing the lamp; rl: its way inside the eye; pe: where it came in
float irisLight( vec3 q, vec3 l, out vec3 rl, out vec3 pe ) {
	vec3 mid = vec3( 0.0, 0.0, EZ ), v = q - mid;
	float a = dot( v, l );
	vec3 w = v - a * l;
	float rho = max( length( w ), 0.02 );
	vec3 side = w / rho;
	float s = clamp( EN * rho / max( ER + ( EN - 1.0 ) * a, 0.5 ), 0.001, 0.97 ), d = ER;
	for ( int i = 0; i < 3; i ++ ) {
		float hi = min( s + 0.002, 0.9999 ), lo = max( s - 0.002, 0.0 );
		d = max( ( irisRho( hi, a ) - irisRho( lo, a ) ) / ( hi - lo ), 0.05 * ER );
		if ( i < 2 ) s = clamp( s - ( irisRho( s, a ) - rho ) / d, 0.001, 0.999 );
	}
	float ci = sqrt( 1.0 - s * s ), ti = s / EN, ct = sqrt( 1.0 - ti * ti );
	rl = - ( ci * ct + s * ti ) * l - ( s * ct - ci * ti ) * side;
	pe = mid + ER * ( s * side + ci * l );
	// light that comes in nearly flat would gather in a hairline on the pupil's edge: lids and lashes keep it out
	float lit = smoothstep( - 0.15, 0.15, EA - length( pe.xy ) ) * ( 1.0 - smoothstep( 0.86, 0.975, s ) );
	return min( ( 1.0 - eyeFresnel( ci ) ) * ER * ER * s / ( rho * d ) / ( ci * ct + s * ti ), 2.6 ) * lit;
}
// the short hairs and lashes that hang over the eye from the lid above, d millimetres below its edge: how much of the view they leave
float eyeComb( float u, float d, float pixel ) {
	float all = 1.0;
	for ( int i = 0; i < 2; i ++ ) {
		float n = i == 0 ? 31.0 : 47.0, at = u * n + d * ( i == 0 ? 0.20 : - 0.16 ) + 0.5 * eyeNoise( vec3( u * 9.0, d * 0.5, 31.0 + float( i ) ) ), cell = floor( at );
		float own = eyeHash( vec3( cell, 3.0 + float( i ), 7.0 ) ), far = 0.25 + 1.7 * own * own * own, thick = 0.5 * ( 1.0 - d / max( far, 0.01 ) );
		float wide = 0.24 + 0.9 * pixel * n / 20.0;
		all *= 1.0 - 0.42 * smoothstep( - wide, wide, 0.42 * thick - abs( fract( at ) - 0.5 ) ) * step( d, far );
	}
	return all;
}

void eyeLook() {
	vec3 p = vBall / ${f(mm)} - vec3( 0.0, 0.0, EC );
	eyeV = normalize( vBallView );
	eyeN = normalize( vec3( p.xy, EC + p.z * ( p.z > 0.0 ? EK : 1.0 ) ) );
	float r = length( p.xy );
	vec3 gap = eyeGap( p + vec3( 0.0, 0.0, EC ) );
	float u = gap.z;
	eyeLidOver = gap.x;
	vec3 upHead = ${g3(m.U)};
	upHead.z *= uEye.x;
	eyeUp = upHead * uBallToHead;
	eyeSky = normalize( viewMatrix[ 1 ].xyz * normalMatrix );
	// the cornea's edge is no line: clear and ball run into one another over a millimetre
	eyeWin = 1.0 - smoothstep( EA - 0.62, EA + 0.42, r );
	eyeWin *= step( 0.0, p.z + 1.0 );

	// through the cornea to the iris: the flat plane first, then two steps onto its relief
	vec3 b = refract( - eyeV, eyeN, 1.0 / EN );
	float iz = 1.0 / max( - b.z, 0.05 );
	vec3 q = p + b * ( p.z * iz );
	for ( int i = 0; i < 2; i ++ ) q = p + b * ( ( p.z - irisHeight( length( q.xy ) ) ) * iz );
	float rq = length( q.xy ), x = rq / EI, w = clamp( fwidth( rq ), 0.02, 1.5 );
	eyeQ = q;
	float slope = ( irisHeight( rq + 0.06 ) - irisHeight( rq - 0.06 ) ) / 0.12;
	float k = clamp( ( x - uPupil ) / ( 1.0 - uPupil ), 0.0, 1.0 );
	// the angle jumps from one end of the picture to the other: of its two readings the one that does not jump here
	float turnA = atan( q.y, q.x ) * 0.15915494, turnB = fract( turnA ), own = 0.17 * uEye.x; // no two eyes have the same patches
	float turn = fwidth( turnA ) <= fwidth( turnB ) + 1e-4 ? turnA : turnB;
	vec4 tex = texture2D( uIris, vec2( turn + own, k ) ), nap = texture2D( uIris, vec2( 3.0 * turn + 0.31, 0.12 + 0.72 * k ) ); // the same picture three times round for threads that show close by
	eyeIrisN = normalize( vec3( - slope * q.xy / max( rq, 0.01 ), 1.0 ) );
	// from the pupil out: a dark frill, the light ring with its patches, the dark rim that begins two thirds of the way out
	vec3 c = mix( ${g3(EYE.gold)}, ${g3(EYE.rust)}, tex.b ) * mix( vec3( 1.0 ), ${g3(EYE.outer)}, smoothstep( 0.45, 1.0, k ) );
	c *= ( 0.40 + 1.16 * ( tex.r + 0.42 * ( nap.r - 0.5 ) ) ) * ( 0.80 + 0.40 * mix( tex.g, nap.g, 0.35 ) );
	c = mix( ${g3(EYE.frill)} * ( 0.45 + 1.1 * mix( tex.r, nap.r, 0.6 ) ), c, smoothstep( - 0.14, 0.58, k + 0.20 * ( tex.a - 0.5 ) ) );
	c = mix( c, ${g3(EYE.ring)}, 0.42 * smoothstep( 0.78, 0.98, x + 0.06 * ( tex.r - 0.5 ) ) + 0.56 * smoothstep( 0.90, 1.03, x ) );
	// the pupil's edge lies behind the lens of whoever looks, and is never sharp
	eyeHole = 1.0 - smoothstep( - 0.34 - w, 0.30 + w, rq + 0.16 * ( tex.a - 0.5 ) - uPupil * EI );
	c = mix( c, ${g3(EYE.hole)}, eyeHole );
	vec3 aside = ${g3(m.O)};
	aside.z *= uEye.x;
	c *= 1.0 + ${f(EYE.temple)} * mix( 0.5, 1.0, EYE_ROOM ) * ( 1.0 - eyeHole ) * smoothstep( 0.05, 0.85, dot( q, aside * uBallToHead ) / EI );
	c *= mix( uEye.x > 0.0 ? ${g3(EYE.own[0])} : ${g3(EYE.own[1])}, vec3( 1.0 ), eyeHole );
	eyeIris = c * ( 1.0 - eyeFresnel( dot( eyeN, eyeV ) ) ) * mix( ${f(EYE.room[1])}, ${f(EYE.room[0])}, EYE_ROOM );

	// the ball beside the cornea: the end of the dark ring, then brown with a few veins towards the nose, darker on the outer side
	float vein = 1.0 - abs( 2.0 * eyeNoise( vec3( u * 9.0, gap.y * 1.1 + 1.4 * eyeNoise( vec3( u * 16.0, gap.y * 0.8, 4.0 ) ), 9.0 ) ) - 1.0 );
	vec3 white = mix( ${g3(EYE.white)} * mix( vec3( 1.0 ), vec3( 1.02, 0.86, 0.84 ), smoothstep( 0.72, 1.0, vein ) ), ${g3(EYE.far)}, smoothstep( 0.34, 0.50, u ) );
	vec2 fine = vec2( u * 60.0 + 3.0 * eyeNoise( vec3( u * 7.0, gap.y * 0.5, 21.0 ) ), gap.y );
	white *= 0.72 + 0.36 * eyeNoise( vec3( fine * vec2( 0.55, 0.60 ), 15.0 ) ) + 0.20 * eyeNoise( vec3( fine * vec2( 1.9, 2.6 ), 19.0 ) );
	eyeBody = mix( ${g3(EYE.rim)}, white, smoothstep( 0.5, 3.2, r - EA ) );
	eyeBodyN = eyeN;

	// lids, lashes and brow take light from the ball and more from the iris behind it
	vec3 inHead = normalize( uBallToHead * vBall );
	inHead.z *= uEye.x;
	float climb = atan( dot( inHead, ${g3(m.U)} ), dot( inHead, ${g3(m.A0)} ) ) - uThird.y;
	vec2 to = vec2( sin( uThird.x ), cos( uThird.x ) * cos( climb > 0.0 ? ${f(EYE.steep * DEG)} * tanh( climb / ${f(EYE.steep * DEG)} ) : climb ) );
	// millimetres from the third lid
	float beside = ( asin( clamp( dot( inHead, ${g3(m.O)} ), - 1.0, 1.0 ) ) - atan( to.x, to.y ) + acos( min( 1.0, cos( uThird.z ) / length( to ) ) ) ) * EB;
	float ao = smoothstep( - 0.5, 3.4, gap.x ) * smoothstep( - 0.35, 1.5, gap.y ) * mix( 0.45, 1.0, smoothstep( 0.0, 1.4, beside ) );
	eyeAO = pow( vec3( ao ), vec3( 0.91, 0.97, 0.98 ) ) * mix( 0.4, 1.0, smoothstep( 0.0, 0.12, 1.0 - u ) );
	vec3 gq = eyeGap( q + vec3( 0.0, 0.0, EC ) );
	// brow, lashes and muzzle leave the iris about half of the light the open coat has, and its upper third lies in the shade of the lid
	eyeShade = 0.62 * eyeLidShade( gq.x ) * mix( 0.5, 1.0, smoothstep( 0.0, 2.2, gq.y ) );
	eyeLash = eyeComb( u, max( gap.x, 0.0 ), fwidth( u ) * 20.0 );

	// the wet surface: sharp on the cornea, a little uneven beside it
	vec3 n = normalize( eyeN + 0.05 * ( 1.0 - eyeWin ) * ( vec3( eyeNoise( vBall * 260.0 ), eyeNoise( vBall * 260.0 + 31.0 ), 0.5 ) - 0.5 ) );
	vec3 up = normalize( eyeUp - eyeN * dot( eyeUp, eyeN ) );
	eyeEdgeUp = up;
	eyeTear = eyeTears( gap.y, fwidth( gap.y ), u );
	// what shines under a lid would show along its edge
	// nor in the slit of an eye that is all but shut: in a blink that was a pale fleck
	eyeSpark = smoothstep( - 0.3, 0.05, min( gap.x, gap.y ) ) * smoothstep( 1.0, 3.2, gap.x + gap.y );
	eyeTear.xz *= smoothstep( 0.6, 2.2, gap.x + gap.y );
	eyeRay = reflect( - eyeV, n );
	eyePix = max( length( dFdx( eyeRay ) ), length( dFdy( eyeRay ) ) );
	float face = clamp( dot( n, eyeV ), 0.0, 1.0 );
	// seen flat a cornea mirrors what lies behind it, and that is her own face: it never turns into a mirror of the room
	eyeFres = eyeFresnel( face );
	eyeFres /= 1.0 + 7.0 * ( eyeFres - EF );
	// what the mirrored ray must clear: the lid's edge and, above, thinly, the lashes
	float out1 = max( dot( eyeRay, eyeN ), 0.0 ), rise = dot( eyeRay, up );
	float lash = 1.5 + 1.3 * eyeNoise( vec3( u * 27.0, 7.0, 2.0 ) );
	eyeOpen = smoothstep( 0.35, 1.55, max( gap.x, 0.0 ) * out1 / ( max( rise, 0.0 ) * lash + 0.02 ) ) * smoothstep( 0.55, 1.35, max( gap.y, 0.3 ) * out1 / ( max( - rise, 0.0 ) * 0.7 + 0.001 ) );
	// and the face itself: nothing shines into the eye from behind brow and temple
	vec3 way = uBallToHead * eyeRay;
	way.z *= uEye.x;
	// what runs across her face meets the bridge of the muzzle and the other brow
	eyeOpen *= 1.0 - 0.94 * smoothstep( 0.30, 0.70, - way.z ) * ( 1.0 - smoothstep( 0.35, 0.72, way.y ) );
	eyeOpen *= smoothstep( - 0.30, 0.15, dot( way, ${g3(m.A0)} ) ) * smoothstep( 0.10, 0.60, face );
}

#ifdef FOG_EXP2
// the mirror picture of the sun: a point with a breath of glare. It is far smaller than what a pixel mirrors: the wider that is, the less of it the pixel shows
float eyeGlint( vec3 l ) {
	float sd = distance( eyeRay, l ), spot = 0.012 + 1.6 * eyePix, few = 1.0 / ( spot * spot );
	return min( 14.0, 0.06 * few ) * ( 1.0 - smoothstep( 0.012, spot, sd ) ) + 0.55 * min( 1.0, 0.0022 * few ) * exp( - sd * sd / 0.0022 ) + 0.03 * exp( - sd * sd / 0.03 );
}
#else
// The studio's window follows whoever looks. Where on the cornea its picture lies: between the ways to the window and to the lens, and never far from
// the pupil, for a window is wide and seldom alone: where one would shine from the rim of the iris the next one shines from beside the pupil
vec3 eyeWindowAt( vec3 l ) {
	l = normalize( l + 0.50 * ( eyeV - eyeSky * dot( eyeV, eyeSky ) ) + 0.98 * eyeSky );
	vec3 h = normalize( l + eyeV );
	float turn = acos( clamp( h.z, - 1.0, 1.0 ) ), kept = ${f(EYE.glint * DEG)} * tanh( turn / ${f(EYE.glint * DEG)} );
	return turn > 1e-3 ? vec3( normalize( h.xy ) * sin( kept ), cos( kept ) ) : h;
}
float eyePane( vec2 at, vec2 size, float soft ) {
	vec2 d = max( abs( at ) - size, 0.0 );
	return 1.0 - smoothstep( - 0.35 * soft, 1.65 * soft, length( d ) );
}
// That picture: four small panes, no two alike, one of them the brightest; the cornea is never quite round, nor the window ever straight before it. across: 1 in the eye on the
// far side of her face, where the bridge of the muzzle and the brow let little of the window in: a spark, or it would be all one sees of that eye
vec3 eyeWindow( vec3 h, float across ) {
	vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ) * normalMatrix, h ) ), top = cross( h, side ); // upright for whoever looks, from above too
	float less = 1.0 + 0.7 * across;
	vec2 at = vec2( dot( eyeN, side ), dot( eyeN, top ) ) * less / max( dot( eyeN, h ), 0.2 );
	at.y += 0.25 * smoothstep( 0.26, 0.50, uEye.y ) * ( 1.0 - smoothstep( 0.62, 0.80, uEye.y ) ); // under a lid that has sunk it lies lower, or a glad eye had no light in it
	float off = dot( at, at ), glow = 0.030 * exp( - 50.0 * off ) + 0.005 * exp( - 8.0 * off ), soft = ${f(EYE.pane[1])} + 0.55 * eyePix * less;
	at = mat2( 1.0, 0.10, - 0.15, 1.0 ) * at * ( 1.0 + 1.2 * dot( at, at ) );
	at += 0.022 * ( vec2( eyeNoise( vec3( at * 13.0, 3.0 ) ), eyeNoise( vec3( at * 13.0, 8.0 ) ) ) - 0.5 );
	vec2 one = vec2( ${f(EYE.pane[0])} );
	vec4 each = uEye.x > 0.0 ? vec4( 1.0, 0.46, 0.34, 0.08 ) : vec4( 0.90, 0.30, 0.50, 0.16 );
	at += uEye.x > 0.0 ? vec2( 0.0, 0.0 ) : vec2( 0.010, - 0.006 );
	float lit = each.x * eyePane( at - vec2( - 0.068, 0.068 ), one * vec2( 0.92, 1.12 ), soft ) + each.y * eyePane( at - vec2( 0.066, 0.066 ), one * vec2( 0.84, 1.06 ), soft )
		+ each.z * eyePane( at - vec2( - 0.070, - 0.066 ), one * vec2( 0.96, 0.82 ), soft ) + each.w * eyePane( at - vec2( 0.064, - 0.062 ), one * vec2( 0.80, 0.90 ), soft );
	lit *= 0.55 + 0.90 * eyeNoise( vec3( at * 26.0, 5.0 ) ); // what stands before it out there
	// and far to one side a lamp of the same room, narrow, dim and warm
	float lamp = 0.15 * eyePane( at - vec2( - 0.285, - 0.075 ), one * vec2( 0.30, 1.50 ), 1.5 * soft );
	return ( vec3( 0.84, 0.98, 1.16 ) * ( lit + glow ) + vec3( 1.15, 0.92, 0.62 ) * lamp * ( 1.0 - across ) ) * ( 1.0 - 0.7 * across ) * smoothstep( 0.12, 0.45, dot( h, eyeV ) );
}
#endif

void RE_Direct_Eye( const in IncidentLight light, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	vec3 l = normalize( light.direction * normalMatrix ), e = light.color * RECIPROCAL_PI, rl, pe;
	float nl = clamp( ( dot( eyeBodyN, l ) + 0.35 ) / 1.35, 0.0, 1.0 );
	float s = irisLight( eyeQ, l, rl, pe ) * max( dot( eyeIrisN, - rl ), 0.0 );
	// the shadow of the upper lid lies where the ray came in through the cornea
	vec3 np = normalize( pe - vec3( 0.0, 0.0, EZ ) );
	s *= smoothstep( - 0.3, 1.3, eyeGap( pe + vec3( 0.0, 0.0, EC ) ).x * max( dot( l, np ), 0.0 ) - 1.7 * max( dot( l, normalize( eyeUp - np * dot( eyeUp, np ) ) ), 0.0 ) );
	float under = eyeGap( eyeQ + vec3( 0.0, 0.0, EC ) ).x;
	s *= mix( ${f(EYE.sun[0])} / ( 1.0 + ${f(EYE.sun[1])} * dot( e, vec3( 0.2126, 0.7152, 0.0722 ) ) ) * smoothstep( - 2.0, 5.2, under ), 0.16 * eyeLidShade( under ), EYE_ROOM ); // indoors most of it comes by the window; of the sun the brow takes some
	refl.directDiffuse += eyeLash * e * ( ( eyeIris * mix( vec3( 1.28, 1.46, 1.90 ) * ( 1.0 - 0.75 * eyeHole ), vec3( 1.0 ), EYE_ROOM ) + eyeHole * ( 1.0 - EYE_ROOM ) * ${g3(EYE.haze)} ) * s * eyeWin + eyeBody * eyeAO * nl * nl * mix( 0.24, 0.80, EYE_ROOM ) * ( 1.0 - eyeWin ) );
#ifdef FOG_EXP2
	refl.directSpecular += e * eyeGlint( l ) * eyeLash * eyeOpen * eyeSpark * min( eyeFres / EF, 3.0 ) * mix( 0.12, 1.0, eyeWin ); // seen edge on, the haze round a lamp would draw a line along the lid
#endif
	refl.directSpecular += e * ( ${f(EYE.tears[0])} * eyeTearLamp( eyeTear, l, eyeV, eyeN, eyeEdgeUp ) );
}
void RE_IndirectDiffuse_Eye( const in vec3 irradiance, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	refl.indirectDiffuse += eyeLash * irradiance * RECIPROCAL_PI * ( eyeIris * eyeShade * eyeWin + eyeBody * eyeAO * ( 1.0 - eyeWin ) );
}
void RE_IndirectSpecular_Eye( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	refl.indirectDiffuse += eyeLash * irradiance * RECIPROCAL_PI * ( eyeIris * eyeShade * eyeWin + eyeBody * eyeAO * ( 1.0 - eyeWin ) );
	vec3 sky = radiance, tears = vec3( 0.0 );
#if ! defined( FOG_EXP2 ) && NUM_DIR_LIGHTS > 0
	// the window: here and not among the lamps, for it stands beside whoever looks and the shade of her own head does not reach it
	vec3 e = directionalLights[ 0 ].color * RECIPROCAL_PI, h = eyeWindowAt( normalize( directionalLights[ 0 ].direction * normalMatrix ) );
	float across = smoothstep( 0.28, 0.66, - uEye.x * ( uBallToHead * eyeV ).z );
	refl.directSpecular += e * 1.3 * eyeWindow( h, across ) * eyeLash * smoothstep( 0.0, 1.9, eyeLidOver ) * eyeSpark * mix( 0.05, 1.0, eyeWin );
	// its light is bent by the cornea and gathers on the iris on the side away from it, low down: there her eyes glow
	vec3 from = 2.0 * dot( h, eyeV ) * h - eyeV;
	float high = max( length( from.xy ), 0.02 ), far = - dot( eyeQ.xy, from.xy ) / ( EI * high ), away = smoothstep( - 0.80, 1.00, far );
	refl.directDiffuse += eyeLash * e * eyeIris * eyeWin * eyeLidShade( eyeGap( eyeQ + vec3( 0.0, 0.0, EC ) ).x ) * mix( 0.22, 0.10 + 0.38 * away * away, smoothstep( 0.0, 0.45, high ) );
#endif
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
	vec3 way = transformDirectionByInverseViewMatrix( normalize( normalMatrix * eyeRay ), viewMatrix );
#ifdef FOG_EXP2
	sky = textureLod( envMap, envMapRotation * way, clamp( log2( eyePix * float( textureSize( envMap, 0 ).x ) * 0.64 ), 0.0, 4.0 ) ).rgb * envMapIntensity;
#else
	// the room, dim and soft: a light upper half, a darker warmer lower one, large things between that one cannot name
	vec2 round = normalize( way.xz + 1e-4 );
	float line = ${f(EYE.line[0])} + ${f(EYE.line[1])} * ( 0.62 * eyeNoise( vec3( round * 2.3, 3.0 ) ) + 0.38 * eyeNoise( vec3( round * 6.1, 8.0 ) ) - 0.5 );
	float things = smoothstep( 0.30, 0.72, 0.62 * eyeNoise( way * vec3( 3.4, 2.1, 3.4 ) + 5.0 ) + 0.38 * eyeNoise( way * vec3( 8.3, 5.2, 8.3 ) + 11.0 ) );
	sky = irradiance * RECIPROCAL_PI * mix( vec3( 0.52, 0.42, 0.44 ) * mix( 0.45, 1.25, things ), vec3( 0.84, 0.96, 1.16 ) * mix( 0.14, 1.25, things ), smoothstep( - ${f(EYE.line[2])} - eyePix, ${f(EYE.line[2])} + eyePix, way.y - line ) );
#endif
	// the line of tears shows all that lies above and before her in one narrow stripe
	vec3 over = transformDirectionByInverseViewMatrix( normalize( normalMatrix * reflect( - eyeV, normalize( eyeN + 0.9 * eyeEdgeUp ) ) ), viewMatrix );
	tears = textureLod( envMap, envMapRotation * over, 4.0 ).rgb * envMapIntensity * ( ${f(EYE.tears[1])} * eyeTear.x );
#ifdef FOG_EXP2
	// the sky between the leaves is many times brighter than they are: the page's small picture of the woods has not that range
	vec3 eyeAt = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
	vec2 leaf = way.xz / max( way.y, 0.16 ) + eyeAt.xz / ${f(EYE.gaps[1])};
	float gap = 0.70 * eyeNoise( vec3( leaf * 1.9, 5.0 ) ) + 0.30 * eyeNoise( vec3( leaf * 4.6, 9.0 ) );
	gap = mix( smoothstep( 0.46, 0.76, gap ), 0.30, smoothstep( 0.06, 0.30, eyePix ) ) * smoothstep( 0.16, 0.55, way.y );
	sky += vec3( 0.90, 0.90, 0.92 ) * ( ${f(EYE.gaps[0])} * gap );
#endif
#endif
	// what the lids and lashes hide from the mirror is dark fur in the same light; beside the cornea the ball is no mirror
	refl.indirectSpecular += eyeFres * eyeLash * mix( irradiance * RECIPROCAL_PI * 0.035, sky * mix( ${f(EYE.sky[0])}, ${f(EYE.sky[1])}, EYE_ROOM ) * mix( 0.10, 1.0, eyeWin ), eyeOpen ) * ( 1.0 - 0.7 * eyeTear.x );
	refl.indirectSpecular += tears;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Eye
#undef RE_IndirectDiffuse
#define RE_IndirectDiffuse RE_IndirectDiffuse_Eye
#undef RE_IndirectSpecular
#define RE_IndirectSpecular RE_IndirectSpecular_Eye
`;
};

function ballMaterial(m) {
  const material = new MeshStandardMaterial({ name: 'dogEye', roughness: 0.045, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBall;\nvarying vec3 vBallView; // to the lens: out of the matrix it is drawn with, for one told beforehand is a frame late, and blind when the picture cuts')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tmat3 ballTurn = mat3( modelViewMatrix );\n\tvBall = position;\n\tvBallView = - ( modelViewMatrix[ 3 ].xyz * ballTurn ) / dot( ballTurn[ 0 ], ballTurn[ 0 ] ) - position;');
    shader.fragmentShader = tinted(shader.fragmentShader, 'eyeWin * mix( 0.35, 1.0, eyeHole )')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${EYE_PARS(m)}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\teyeLook();\n\tnormal = normalize( normalMatrix * eyeN );\n\tnonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => 'dogEye';
  return material;
}

// The skin of the lids: black, bare for half a millimetre, then with folds that run along the edge and wander a little; pores between them. All of it a
// bump that fades where it would be finer than a pixel. The third lid is smooth and wet, streaked along its free edge, in the shade of the
// other two; where it goes under the lower one stands the line of tears.
const SKIN = (m) => {
  const v = (a) => `vec3( ${a.map(f).join(', ')} )`;
  const v4 = (a) => `vec4( ${a.map(f).join(', ')} )`;
  const [wide, deep] = EYE.fold;
  const flesh = ([corner, pale, edge, [a, b, c, d]]) => `mix( mix( ${v(corner)}, ${v(pale)}, smoothstep( ${f(a)}, ${f(b)}, near ) ), ${v(edge)}, smoothstep( ${f(c)}, ${f(d)}, near ) )`;
  const gap = (e, shut) => `eyeLidGap( h, ${v4(e.corner)}, ${v4(e.upper)}, ${v4(e.lower)}, ${f(widest(e))}, ${shut} )`;
  return /* glsl */ `
${NOISE}${TEARS}${LID_GAP(m)}
vec3 lidGap; // of the third lid: millimetres to the upper and to the lower lid, u
float lidGapPixel;
void lidPlace() {
	vec3 h = vLidNow * vec3( 1.0, 1.0, vLidAt.z > 0.0 ? 1.0 : - 1.0 );
	lidGap = vLidAt.z > 0.0 ? ${gap(m.right, 'uShut.xy')} : ${gap(m.left, 'uShut.zw')};
	lidGapPixel = fwidth( lidGap.y );
}
// how deep in a fold a place is that lies so many millimetres past the edge, and how steeply that changes
vec2 lidFold( float gone, float u, float low ) {
	vec3 sway = vec3( eyeNoise( vec3( u * 8.0, 1.5, low ) ), eyeNoise( vec3( u * 6.0, 5.5, low ) ), eyeNoise( vec3( u * 7.0, 9.5, low ) ) ) - 0.5;
	vec3 much = 0.45 + 0.75 * vec3( eyeNoise( vec3( u * 5.0, 3.5, low ) ), eyeNoise( vec3( u * 9.0, 7.5, low ) ), eyeNoise( vec3( u * 7.0, 11.5, low ) ) );
	vec3 d = ( gone - mix( ${v(EYE.folds[0])}, ${v(EYE.folds[1])}, low ) - sway * vec3( 0.5, 0.8, 1.0 ) ) / ( ${f(wide)} * vec3( 1.0, 1.3, 1.7 ) );
	vec3 e = much * exp( - d * d ) * smoothstep( 0.0, 0.08, u ) * smoothstep( 0.0, 0.10, 1.0 - u );
	return vec2( dot( e, vec3( 1.0 ) ), dot( e * d / vec3( 1.0, 1.3, 1.7 ), vec3( - 2.0 / ${f(wide)} ) ) );
}
float lidDrops = 0.0; // how much of a drop a place is
vec3 lidSkin( vec3 n, vec3 at, vec3 view, float gone, float u, float wet, inout vec3 colour ) {
	vec3 ax = dFdx( at ), ay = dFdy( at ), px = dFdx( view ), py = dFdy( view );
	vec2 steps = vec2( dFdx( gone ), dFdy( gone ) );
	float size = max( length( ax ), length( ay ) ) / ${f(EYE.mm)}, big = length( px ) / max( length( ax ), 1e-9 ) * ${f(EYE.mm)}; // a pixel in millimetres, a millimetre in the page
	float h, hx, hy;
	if ( u > 1.5 ) {
		vec3 q = normalize( vec3( at.xy, abs( at.z ) ) - ${v(m.C)} );
		vec2 run = vec2( asin( clamp( dot( q, ${v(m.O)} ), - 1.0, 1.0 ) ) * 57.3, atan( dot( q, ${v(m.U)} ), dot( q, ${v(m.A0)} ) ) * 57.3 );
		run.x += 5.0 * eyeNoise( vec3( run * vec2( 0.06, 0.05 ), sign( at.z ) ) ) + 0.12 * run.y;
		float streak = 0.5 * eyeNoise( vec3( run / vec2( 3.4, 27.0 ), 5.0 + sign( at.z ) ) ) + 0.3 * eyeNoise( vec3( ( run.x + 0.10 * run.y ) / 1.9, run.y / 19.0, 9.0 ) ) + 0.2 * eyeNoise( vec3( ( run.x - 0.08 * run.y ) / 1.1, run.y / 15.0, 13.0 ) );
		float near = u - 2.0 + 0.16 * ( streak - 0.5 ) * ( 1.0 - smoothstep( 0.8, 1.0, u - 2.0 ) );
		colour = at.z > 0.0 ? ${flesh(EYE.third[0])} : ${flesh(EYE.third[1])};
		// its grain: fine wrinkles across the streaks, finer vessels between them
		float grain = 0.6 * eyeNoise( vec3( run * vec2( 0.62, 0.40 ), 17.0 ) ) + 0.4 * eyeNoise( vec3( run * vec2( 1.5, 0.9 ), 23.0 ) );
		colour *= mix( 1.0, ( 0.44 + 1.12 * streak ) * ( 0.80 + 0.40 * grain ), 1.0 - smoothstep( 0.15, 0.6, size ) );
		float shade = mix( 0.12, 1.0, smoothstep( - 0.4, 5.0, lidGap.x ) ) * mix( 0.35, 1.0, smoothstep( 0.0, 2.2, lidGap.y ) );
		colour *= pow( vec3( shade ), vec3( 0.86, 1.0, 1.0 ) ); // what light gets between the lids has been on red flesh before
#ifdef FOG_EXP2
		colour *= vec3( 1.12, 0.92, 0.74 ); // under the leaves the light in the corner is as warm as on the hair beside it
#endif
		vec3 g = vec3( 48.0, 30.0, 48.0 );
		h = 0.05 * eyeNoise( at * g );
		hx = 0.05 * eyeNoise( ( at + ax ) * g ) - h;
		hy = 0.05 * eyeNoise( ( at + ay ) * g ) - h;
		size *= 0.4;
	} else {
		vec2 fold = lidFold( gone, abs( u ), step( u, 0.0 ) ) * ( 1.0 - smoothstep( 0.12, 0.40, size ) );
		vec3 g = vec3( 210.0 );
		float dry = ( 1.0 - 0.7 * wet ) * smoothstep( 0.0, 0.6, gone ), pore = 0.07 * dry * ( 1.0 - smoothstep( 0.08, 0.22, size ) );
		h = pore * eyeNoise( at * g );
		// drops and wet tips of hair before the lower lid, most of them towards the inner corner
		float drops = step( u, 0.0 ) * smoothstep( 0.1, 0.5, gone ) * ( 1.0 - smoothstep( 1.6, 3.2, gone + 1.6 * abs( u ) ) ) * ( 1.0 - 0.85 * smoothstep( 0.42, 0.75, abs( u ) ) ) * ( 1.0 - smoothstep( 0.10, 0.35, size ) );
		vec3 b = vec3( 105.0 );
		float e = drops * 0.34 * eyeNoise( at * b );
		hx = pore * eyeNoise( ( at + ax ) * g ) - h - ${f(deep)} * fold.y * steps.x + drops * 0.34 * eyeNoise( ( at + ax ) * b ) - e;
		hy = pore * eyeNoise( ( at + ay ) * g ) - h - ${f(deep)} * fold.y * steps.y + drops * 0.34 * eyeNoise( ( at + ay ) * b ) - e;
		lidDrops = drops * smoothstep( 0.50, 0.68, eyeNoise( at * b + 7.0 ) );
		colour *= 1.0 - 0.72 * min( fold.x, 1.0 );
		// its pigment is mottled
		colour *= mix( 1.0, 0.55 + 0.9 * ( 0.6 * eyeNoise( at * 150.0 + 3.0 ) + 0.4 * eyeNoise( at * 410.0 + 11.0 ) ), dry * ( 1.0 - smoothstep( 0.25, 0.8, size ) ) );
	}
	vec3 r1 = cross( py, n ), r2 = cross( n, px );
	float det = dot( px, r1 );
	return normalize( abs( det ) * n - sign( det ) * big * ( 1.0 - smoothstep( 0.2, 0.6, size ) ) * ( hx * r1 + hy * r2 ) );
}
`;
};

const THIRD_TEARS = `
	if ( vLid.z > 1.5 ) {
		vec3 tear = eyeTears( lidGap.y - 0.14 * smoothstep( 0.0, 0.2, 3.0 - vLid.z ), lidGapPixel, lidGap.z ), away = normalize( vViewPosition ), up = normalize( viewMatrix[ 1 ].xyz - normal * dot( viewMatrix[ 1 ].xyz, normal ) );
#if NUM_DIR_LIGHTS > 0 && ! defined( FOG_EXP2 )
		reflectedLight.directSpecular += directionalLights[ 0 ].color * ( RECIPROCAL_PI * ${f(EYE.tears[0])} * eyeTearLamp( tear, directionalLights[ 0 ].direction, away, normal, up ) );
#endif
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
		reflectedLight.indirectSpecular += getIBLRadiance( away, normalize( normal + 0.9 * up ), 0.7 ) * ( ${f(EYE.tears[1])} * tear.x );
#endif
	}`;

function lidMaterial(m, uniforms) {
  // both sides, or the room behind her shines through between lid and ball
  const material = new MeshStandardMaterial({ name: 'dogLids', vertexColors: true, roughness: 0.4, metalness: 0, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 eyeLook;\nuniform vec4 uShut;\nuniform vec2 uGive; // how far each third lid gives way to the eye, rad\nvarying vec3 vLid;\nvarying vec3 vLidAt;\nvarying vec3 vLidNow;\n${LID_TURN}${LID_LEAN}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n\tfloat lidThird = step( 1.5, eyeLook.w );\n\tvec2 lidShut = position.z > 0.0 ? uShut.xy : uShut.zw;\n\tfloat lidA = dogLidAngle( mix( eyeLook.x * ( eyeLook.x > 0.0 ? lidLean( eyeLook.w, lidShut.x ) : 1.0 ), eyeLook.z, lidThird ), lidShut );\n\tfloat lidB = lidThird * eyeLook.x * ( position.z > 0.0 ? uGive.x : - uGive.y );\n\tobjectNormal = dogLidTurn( objectNormal, lidA, position.z );')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvLid = eyeLook.yzw;\n\tvLidAt = position;\n\tvec3 lidC = vec3( ${f(m.C[0])}, ${f(m.C[1])}, position.z > 0.0 ? ${f(m.C[2])} : ${f(-m.C[2])} );\n\ttransformed = dogLidTurn( transformed - lidC, lidA, position.z );\n\ttransformed.xz = mat2( cos( lidB ), sin( lidB ), - sin( lidB ), cos( lidB ) ) * transformed.xz;\n\tvLidNow = transformed;\n\ttransformed += lidC;`);
    shader.fragmentShader = tinted(shader.fragmentShader, '1.0')
      .replace('#include <common>', `#include <common>\nuniform vec4 uShut;\nvarying vec3 vLid; // how wet, millimetres past the edge, u from the inner corner (minus: the lower lid); of the third lid 2 and more, how near its free edge\nvarying vec3 vLidAt;\nvarying vec3 vLidNow; // from the eye's middle, as the lids lie now\n#ifdef FOG_EXP2\n#define LID_WET 0.30\n#define LID_THIRD 0.7\n#else\n#define LID_WET 0.45\n#define LID_THIRD 0.55\n#endif\n${SKIN(m)}`)
      .replace('#include <roughnessmap_fragment>', 'float lidFree = smoothstep( 2.5, 2.9, vLid.z );\n\tfloat roughnessFactor = vLid.z > 1.5 ? mix( 0.40, 0.6, lidFree ) : mix( 0.72, 0.32, vLid.x );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tlidPlace();\n\tnormal = lidSkin( normal, vLidAt, - vViewPosition, vLid.y, vLid.z, vLid.x, diffuseColor.rgb );\n\tnonPerturbedNormal = normal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n\tfloat lidShine = vLid.z > 1.5 ? LID_WET * mix( LID_THIRD, 0.5, lidFree ) * ( vLidAt.z > 0.0 ? 1.0 : mix( 0.12, 1.0, smoothstep( 2.55, 2.85, vLid.z ) ) ) : mix( 0.18, LID_WET, vLid.x );\n\tlidShine = mix( lidShine, 1.7, lidDrops );\n\tmaterial.roughness = mix( material.roughness, 0.16, lidDrops );\n\tmaterial.specularColor *= lidShine;\n\tmaterial.specularColorBlended *= lidShine;\n\tmaterial.specularF90 = 0.12; // or a rim seen edge on would mirror the room in full, as a white line')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\t// brow and cheek keep half of the sky from the lids, and in the woods the lashes most of the sun\n#ifdef FOG_EXP2\n\treflectedLight.directDiffuse *= 0.3;\n\treflectedLight.directSpecular *= 0.15;\n#endif\n\treflectedLight.indirectDiffuse *= 0.6;\n\treflectedLight.indirectSpecular *= 0.45;' + THIRD_TEARS);
  };
  material.customProgramCacheKey = () => 'dogLids';
  return material;
}

// The turn of a lid about the line from corner to corner: shared with the coat, whose hair on the lids goes along.
export const LID_TURN = /* glsl */ `
float dogLidAngle( float w, vec2 shut ) { return ( w > 0.0 ? - shut.x * ${f(EYE.shut[0] * DEG)} : - shut.y * ${f(EYE.shut[1] * DEG)} ) * w; }
vec3 dogLidTurn( vec3 v, float a, float side ) {
	vec3 k = vec3( - 0.309017, 0.0, side > 0.0 ? 0.951057 : - 0.951057 );
	float s = side > 0.0 ? sin( a ) : - sin( a );
	float c = cos( a );
	return v * c + cross( k, v ) * s + k * dot( k, v ) * ( 1.0 - c );
}
`;

// meta: the eye block that goes with the head's data file. The group belongs in the file's frame, where the strands of her head are.
export function createEyes(meta) {
  const m = meta;
  const group = new Group();
  group.name = 'dogEyes';
  const texture = irisTexture();
  const ball = ballGeometry();
  const shut = new Vector4(0, 0, 0, 0);
  const give = new Vector2(0, 0);
  const lids = lidMaterial(m, { uShut: { value: shut }, uGive: { value: give } });
  const eyes = [1, -1].map((side) => {
    const own = side > 0 ? m.right : m.left;
    const material = ballMaterial(m);
    const sight = own.sight.map((x) => x * DEG);
    const u = {
      uIris: { value: texture }, uPupil: { value: EYE.pupil }, uEye: { value: new Vector3(side, 0, 0) }, uBallToHead: { value: new Matrix3() },
      uThird: { value: new Vector3(sight[0], sight[1], (own.sight[0] - own.third) * DEG) }, uLidEnds: { value: new Vector4(...own.corner) }, uLidUp: { value: new Vector4(...own.upper) }, uLidLow: { value: new Vector4(...own.lower) }, uLidWide: { value: widest(own) },
    };
    material.userData.uniforms = u;
    const mesh = new Mesh(ball, material);
    mesh.name = side > 0 ? 'eyeR' : 'eyeL';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const rim = new Mesh(lidGeometry(m, own, side), lids);
    rim.name = side > 0 ? 'lidsR' : 'lidsL';
    rim.receiveShadow = true;
    group.add(mesh, rim);
    return { side, mesh, rim, u, material, sight, round: (own.sight[0] - own.third) * DEG, gives: (EYE.keeps - 1) * (own.third - own.corner[0]) * DEG };
  });
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  const at = new Vector3();

  // gaze: [yaw to her right, pitch up] in radians from straight ahead; blink: [right, left], 0 open to 1 shut; soft: 0 alert to 1 content; pupil: its
  // share of the iris
  function update({ gaze = null, near = 0, blink = null, soft = 0.3, pupil = null } = {}) {
    const yaw = gaze ? gaze[0] : 0;
    const pitch = gaze ? gaze[1] : 0;
    // the upper lid rides on the ball: it rises and falls with her gaze; the lower one follows less, and lifts when she is content
    const deg = pitch / DEG;
    const upper = Math.min(0.66, Math.max(-0.08, ((EYE.level - deg) * EYE.follow + EYE.sink * soft) / EYE.shut[0]));
    const lower = Math.min(1.4, Math.max(-0.5, deg < 0 ? deg * 0.025 : Math.max(0, deg - EYE.lift[0]) * EYE.lift[1]) + (EYE.cheek[0] + EYE.cheek[1] * soft) * soft);
    const right = blink ? blink[0] : 0;
    const left = blink ? blink[1] : 0;
    shut.set(lerp(upper, 1, right), lerp(lower, 1, right), lerp(upper, 1, left), lerp(lower, 1, left));
    for (const e of eyes) {
      const turn = yaw + e.side * (EYE.outward * DEG - near);
      z.set(Math.cos(pitch) * Math.cos(turn), Math.sin(pitch), Math.cos(pitch) * Math.sin(turn));
      x.set(0, 1, 0).cross(z).normalize();
      y.crossVectors(z, x);
      at.set(m.C[0], m.C[1], m.C[2] * e.side);
      e.mesh.matrix.makeBasis(x, y, z).setPosition(at);
      e.mesh.matrixWorldNeedsUpdate = true;
      e.u.uBallToHead.value.setFromMatrix4(e.mesh.matrix);
      e.u.uPupil.value = pupil === null ? EYE.pupil : pupil;
      e.u.uEye.value.set(e.side, e.side > 0 ? shut.x : shut.z, e.side > 0 ? shut.y : shut.w);
      // the third lid gives way where the iris turns to it
      const beta = Math.asin(Math.min(1, z.x * m.O[0] + z.y * m.O[1] + z.z * e.side * m.O[2]));
      const back = Math.max(e.gives, Math.min(0, beta + e.round - IRIS - EYE.clear * DEG - e.sight[0]));
      e.u.uThird.value.x = e.sight[0] + back;
      if (e.side > 0) give.x = back;
      else give.y = back;
    }
  }
  update();

  // hands the renderer its buffers, picture and programs back; they are sent again at the next draw
  function release() {
    ball.dispose();
    texture.dispose();
    lids.dispose();
    for (const e of eyes) {
      e.material.dispose();
      e.rim.geometry.dispose();
    }
  }
  return { group, eyes, lids, materials: [...eyes.map((e) => e.material), lids], shut, update, release };
}

// Owner: fiona strands. The coat behind her fitted head: strands grown at load on the figure's skin from what the repository already has of her,
// the hair zones and the painted coat of shape.js, the flow of figure.js, the charts of the baked coat. Their sizes, their cover and how much one
// differs from the next are those of the fitted strands, so head and body read as one coat. And the neck: the modelled skin is drawn in to meet
// the fitted skull.

import { ATLAS, SURFACES } from './atlas.js';
import { boneRegions } from './fur.js';
import { jawTurn } from './strand-head.js';
import { COLLAR, PART, ZONES, coatAt, collarRing, hairAt } from './shape.js';
import { restWorld } from './skeleton.js';

export const COAT = {
  // The neck, by how far its skin stands from the fitted skull (m): up to the first it is drawn in by all of the second, from the third on by nothing
  neck: [0.014, 0.0155, 0.045],
  // the share of the jaw's bone from which the old skin is her chin and goes with the old face
  chin: 0.35,
  // Old skin is neck where it lies behind the fitted skull, or no more than the last before its back: that is looked for within the first above and
  // under it and the second to its sides (m). Beside the skull it is neck behind the roots of her ears, and under the skull all of it is
  behind: [0.009, 0.011, 0.004],
  // Under the flaps of her ears the neck is black, as they are: from the roots down to so far under the line of her eyes, no nearer to the middle
  // than the second and no further behind the roots than the third (m), and over the last of them it gives way to the coat's own colour
  ears: { down: 0.039, side: 0.021, behind: 0.02, soft: 0.013, colour: [0.0092, 0.0087, 0.0084] },
  // m the old skin keeps under the fitted one, how far in a sleeve of it stays, and how deep its open edge ends
  deep: 0.004,
  sleeve: 0.02,
  into: 0.012,
  // a hair is grown on the neck only where it stands this far over the fitted skin (m), or that has fewer layers of strands than the second
  over: [0.002, 0.7],
  // hair: the length of shape.js hairAt that shows as such, by zone (the rest: whole)
  trim: { body: 0.95, bib: 0.55, belly: 0.75, foreFeather: 0.65, breeches: 0.75, hock: 0.55, paw: 0.45, tail: 0.6, plume: 0.6, ruff: 0.6, ear: 0.32, crown: 0.6, face: 0.5, muzzle: 0.6 },
  // toward bare skin and the collar it shortens to nothing over this distance (m); shorter than the second it is not grown
  bare: [0.006, 0.0025],
  // The collar lies on a neck that grows wider downward: how much its band widens a metre, and at which share of the band's radius the skin lies under
  // it. Where the band touches the skin no hair grows under it but at its lower edge (from this height over its middle down, m), where hair comes out
  // from under it. Beside it a hair is this much of its length, over this distance (m). The bake holds the dark edge of a band there: hair rooted under
  // it, or no farther beside it than this (m), wears so much of the painted coat's tone instead. What grows over the band falls over its upper edge
  // and ends between the two of lap under it (m), so far off the band as the two of off say; what grows under it begins at its lower edge. Hair that
  // grows no farther from it than about (m) keeps to that in every pose, and the skin so near it as lead goes along with it. The band has so
  // many sides and is so thick (m)
  collar: { wider: 0.6, under: 0.94, edge: -0.0075, short: 0.8, beside: 0.006, hidden: 0.002, tone: 0.75, lap: [0.001, 0.0085], off: [0.0006, 0.002], about: 0.06, lead: 0.04, around: 72, thick: 0.0016 },
  // Her forelegs are slender: how much of its thickness the skin keeps from the elbow's end to the paw, over which part of the way down it gets there,
  // and how much of its length the short hair on them keeps
  foreleg: { thick: 0.7, from: [0.1, 0.45], paw: 0.86, hair: 0.5 },
  // a strand covers this much of a hair (m): a longer hair is a chain of them; a strand's sigma as a share of its piece
  piece: 0.0125,
  sigma: 0.4,
  // the sigma across (m), and by how much one strand's sizes differ from the next's (as a standard deviation of the logarithm)
  width: 0.00036,
  spread: [0.28, 0.3],
  // layers of strands over the skin, whatever their number: their width gives way
  cover: 3.2,
  opacity: [0.38, 0.72],
  // the sine of the angle a hair leaves the skin at: lying hair, what loose long hair adds, what one hair differs from the next; it lies down
  // along its length by the last (share)
  lift: [0.2, 0.2, 0.09, 0.8],
  // gravity's share in the lay: short hair, long hair
  droop: [0.12, 0.5],
  // locks: how wide one is on short and on long hair (m), how far its hairs lean together at their tips, how far one lock turns from the next
  // (rad), how far a hair turns from its lock, how far a lock's face tilts to the light
  lock: [0.0075, 0.013],
  gather: [0.3, 0.62],
  turn: [0.22, 0.4],
  stray: 0.11,
  tilt: 0.32,
  // a lock keeps the colour of its roots and lies up to so far to the side of them, a hair so far beside its lock (m): no colour ends on a line
  beside: [0.004, 0.0012],
  // Wavy hair lies in broad locks, each a ribbon that winds along its way, stands higher toward its middle and its end, and lies over the next ones
  // there: the zones that have them and how much each has of the numbers below
  wavy: { bib: 1, ruff: 1, breeches: 0.55, foreFeather: 0.5, hock: 0.4 },
  // How long one wave is (least, most) and how far it goes to either side; how wide and how long a lock is, how high it stands and how much higher
  // than the next it may lie (m); the share of its width that is drawn together at its end, how far one turns from the next and a hair from its
  // lock (rad), the shade in its valleys and on its crest
  curl: { wave: [0.045, 0.06], aside: 0.006, wide: 0.021, long: 0.036, high: 0.005, over: 0.0045, gather: 0.62, turn: 0.42, stray: 0.05, shade: [0.62, 1.1] },
  // On her throat the locks are thin and lie in order: down at the middle line, farther out more and more to both sides, over the collar and under it.
  // How far the hair has turned in the end, over the collar and under it (rad), over how much of the way from the middle (m), how far from straight
  // ahead the throat may face (a cosine), how far over the collar's middle it begins and how far under it the last such lock lies among those of the
  // chest (m), and the radius of the neck it bends round (m)
  swirl: { turn: [0.9, 0.95], over: 0.017, face: -0.05, from: [0.004, -0.04], round: 0.05 },
  thin: { aside: 0.001, wide: 0.0075, long: 0.03, high: 0.0022, over: 0.0018, gather: 0.35, turn: 0.13, stray: 0.045, shade: [0.72, 1.08] },
  // White and wavy hair is what the eye rests on: how much of such a hair one strand covers (m), how much finer it is, and what is left of the
  // difference between one and the next; in its place the hairs along one line share a tone: so far apart are the lines (m), so strong is it (a
  // logarithm). From which grey on hair is white in this (linear)
  fine: [0.006, 0.5, 0.4],
  line: [0.0008, 0.28],
  white: [0.1, 0.3],
  // how much of its width a hair has at its root and at its tip
  taper: [1.12, 0.6],
  // under her chin the hair lies in the shade: how dark, and how far from her fitted head that ends (m)
  under: [0.55, 0.03],
  // from the breastbone the hair of her chest parts to both sides: how strongly, and how near the middle it hangs straight (m)
  part: [0.8, 0.018],
  // light and dark: the shade at a hair's root and over its tip, the standard deviation of the logarithm of one strand's tone about the coat's on
  // black, on tan and on white hair, and the share of it that a whole lock has in common
  root: [0.62, 1.12],
  vary: [0.62, 0.34, 0.15],
  common: 0.35,
  // how wet it looks: black hair, white hair
  gloss: [0.34, 0],
  // the lean it takes from the springs and the air of fur.js: short hair, what long hair adds
  flex: [0.03, 0.59],
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const lum = (r, g, b) => (r + g + b) / 3;
const srgb = (x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
const LONG = new Set(['bib', 'breeches', 'plume', 'ruff', 'foreFeather', 'belly', 'ear'].map((z) => ZONES.indexOf(z)));

// A stream of numbers from 0 to 1 that is the same at every load.
function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// four numbers of a cell
function cellHash(x, y, z, out) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  for (let k = 0; k < 4; k++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    out[k] = (h >>> 0) / 4294967296;
  }
  return out;
}

// ------------------------------------------------------------------ the neck

// Draws the skin of her forelegs in toward their bones, and shortens the short hair on them. position: the skin's, at the bind pose, changed in place.
function slender(skeleton, position, skinIndex, skinWeight, hair) {
  const { thick, from, paw, hair: keep } = COAT.foreleg;
  const rest = restWorld(skeleton);
  for (const side of ['L', 'R']) {
    const upper = skeleton.index[`forearm${side}`];
    const lower = skeleton.index[`frontPaw${side}`];
    const elbow = rest[`forearm${side}`];
    const wrist = rest[`frontPaw${side}`];
    const way = [0, 1, 2].map((k) => wrist[k] - elbow[k]);
    const long = way[0] * way[0] + way[1] * way[1] + way[2] * way[2];
    for (let v = 0; v < position.length / 3; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === upper || skinIndex[v * 4 + k] === lower) w += skinWeight[v * 4 + k];
      if (w < 0.01) continue;
      const p = [0, 1, 2].map((k) => position[v * 3 + k] - elbow[k]);
      const t = Math.max(0, (p[0] * way[0] + p[1] * way[1] + p[2] * way[2]) / long);
      const much = w * smooth(from[0], from[1], t);
      const by = mix(1, mix(thick, paw, smooth(0.9, 1.15, t)), much);
      const on = Math.min(1, t);
      for (let k = 0; k < 3; k++) position[v * 3 + k] = elbow[k] + way[k] * on + (p[k] - way[k] * on) * by;
      if (!(hair.loose[v] > 0) && !(hair.wavy[v] > 0)) hair.lay[v * 4 + 3] *= mix(1, keep, much);
    }
  }
}

// Fits the figure's neck to the fitted skull and lays her collar on it, in steps. The skull is a closed body: the skin of the old head that comes near it is drawn in and
// moves with the skull's bones there, what was her face and her chin goes, and the edge that is left open is carried on into the skull, so that
// the neck runs into the head whatever its shape. skin: skinOf of strand-head.js. Returns the skin she wears from then on, with own arrays (name:
// [array, numbers a vertex]), its triangles, those of them that may grow hair, the hair of every vertex (hairSteps), and over, how far a
// vertex stands off the fitted skin (m, minus inside it), and under, the layers of fitted strands there.
export function* neckSteps(figure, skin) {
  const hair = yield* hairSteps(figure);
  const { skeleton } = figure.source;
  const { index, surface } = figure.layout;
  const g = figure.mesh.geometry;
  const from = (name) => g.attributes[name].array;
  const position = Array.from(from('position'));
  const normal = Array.from(from('normal'));
  const skinIndex = Array.from(from('skinIndex'));
  const skinWeight = Array.from(from('skinWeight'));
  const n = position.length / 3;
  slender(skeleton, position, skinIndex, skinWeight, hair);
  const { head: headBone, jaw } = skeleton.index;
  const turn = jawTurn(skeleton);
  const { rest, normal: skinNormal, ear, cover, eyes } = skin;
  yield 0;
  // the skull alone: an ear hangs beside the neck and is no part of it
  const skull = [];
  const middle = [0, 0, 0];
  for (let i = 0; i < ear.length; i++) {
    if (Math.abs(ear[i]) > 0.05) continue;
    skull.push(i);
    for (let k = 0; k < 3; k++) middle[k] += rest[i * 3 + k];
  }
  for (let k = 0; k < 3; k++) middle[k] /= skull.length || 1;
  let round = 0;
  let lowest = Infinity;
  for (const i of skull) {
    round = Math.max(round, Math.hypot(rest[i * 3] - middle[0], rest[i * 3 + 1] - middle[1], rest[i * 3 + 2] - middle[2]));
    lowest = Math.min(lowest, rest[i * 3 + 1]);
  }
  let roots = Infinity; // how far back the roots of her ears reach
  for (let i = 0; i < ear.length; i++) if (Math.abs(ear[i]) > 0.05 && Math.abs(ear[i]) < 0.3) roots = Math.min(roots, rest[i * 3]);
  // whether a place outside the skull lies behind it
  const [above, beside, before] = COAT.behind;
  const behind = (x, y, z) => {
    if (y < lowest) return true;
    let back = Infinity;
    for (let q = 0; q < skull.length; q++) {
      const s = skull[q] * 3;
      if (rest[s] < back && Math.abs(rest[s + 1] - y) < above && Math.abs(rest[s + 2] - z) < beside) back = rest[s];
    }
    return x < (back === Infinity ? roots : back) + before;
  };
  const over = new Array(n).fill(1);
  const under = new Array(n).fill(0);
  const nearest = new Int32Array(n).fill(-1);
  const chin = new Float32Array(n);
  const mine = new Uint8Array(n); // a vertex of the old head or of the body
  const HEAD_SKIN = SURFACES.indexOf('head');
  const BODY = SURFACES.indexOf('body');
  for (let t = 0; t < surface.length; t++) if (surface[t] === HEAD_SKIN || surface[t] === BODY) for (let k = 0; k < 3; k++) mine[index[t * 3 + k]] = 1;
  const p = [0, 0, 0];
  const m = [0, 0, 0];
  const [near, most, gone] = COAT.neck;
  const placed = new Float32Array(position.length); // at rest
  for (let v = 0; v < n; v++) {
    if (!mine[v]) continue;
    // at rest the old jaw is shut, and there the neck is fitted; from then on only the fitted skin says what moves with the jaw
    for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === jaw) {
      chin[v] += skinWeight[v * 4 + k];
      skinIndex[v * 4 + k] = headBone;
    }
    for (let k = 0; k < 3; k++) {
      p[k] = position[v * 3 + k];
      m[k] = normal[v * 3 + k];
    }
    turn.rest(chin[v], p, m, null);
    for (let k = 0; k < 3; k++) {
      placed[v * 3 + k] = position[v * 3 + k] = p[k];
      normal[v * 3 + k] = m[k];
    }
    if (Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]) > round + gone) continue;
    let best = Infinity;
    let i = 0;
    for (let q = 0; q < skull.length; q++) {
      const s = skull[q] * 3;
      const x = p[0] - rest[s];
      const y = p[1] - rest[s + 1];
      const z = p[2] - rest[s + 2];
      const d = x * x + y * y + z * z;
      if (d < best) {
        best = d;
        i = skull[q];
      }
    }
    if ((v & 15) === 15) yield v / n;
    nearest[v] = i;
    const at = i * 3;
    const d = Math.sqrt(best);
    const inside = (p[0] - rest[at]) * skinNormal[at] + (p[1] - rest[at + 1]) * skinNormal[at + 1] + (p[2] - rest[at + 2]) * skinNormal[at + 2] < 0;
    under[v] = cover[i];
    const close = inside ? 1 : 1 - smooth(near, gone, d);
    if (close <= 0) {
      over[v] = d;
      continue;
    }
    if (inside) {
      // no nearer the fitted skin than this from within, or it would show through
      if (d < COAT.deep) for (let a = 0; a < 3; a++) p[a] = rest[at + a] - skinNormal[at + a] * COAT.deep;
      over[v] = -Math.max(COAT.deep, d);
    } else {
      const by = most * close;
      const k = by / Math.max(d, 1e-5);
      for (let a = 0; a < 3; a++) p[a] += (rest[at + a] - p[a]) * k;
      over[v] = d - by;
    }
    // the closer the two lie, the more it takes that skin's own way too
    let l = 0;
    for (let a = 0; a < 3; a++) {
      m[a] = mix(m[a], skinNormal[at + a], close * 0.8);
      l += m[a] * m[a];
    }
    l = Math.sqrt(l) || 1;
    blend(skinIndex, skinWeight, v, skin.skinIndex, skin.skinWeight, i, close);
    for (let a = 0; a < 3; a++) {
      placed[v * 3 + a] = position[v * 3 + a] = p[a];
      normal[v * 3 + a] = m[a] / l;
    }
  }
  yield 1;
  // black under the flaps of her ears: 0 to 1 at every corner
  const dark = new Array(n).fill(0);
  const flap = COAT.ears;
  for (let v = 0; v < n; v++) {
    if (!mine[v]) continue;
    const [x, y, z] = [placed[v * 3], placed[v * 3 + 1], Math.abs(placed[v * 3 + 2])];
    const d = smooth(0, flap.soft, y - eyes[1] + flap.down) * smooth(0, flap.soft, z - flap.side) * smooth(0, flap.soft, x - roots + flap.behind);
    dark[v] = d;
    for (let k = 0; k < 3; k++) hair.tone[v * 3 + k] = mix(hair.tone[v * 3 + k], flap.colour[k], d);
  }
  // what stays of the old head: fur that is no chin, outside the fitted skin or within the sleeve's reach of what is
  const open = [];
  for (let v = 0; v < n; v++) if (mine[v] && over[v] > -0.002) open.push(v * 3);
  const held = new Uint8Array(n);
  const reach = COAT.sleeve * COAT.sleeve;
  for (let v = 0; v < n; v++) {
    if (!mine[v] || !(hair.lay[v * 4 + 3] > 0) || chin[v] > COAT.chin) continue;
    if (nearest[v] >= 0 && !behind(placed[v * 3], placed[v * 3 + 1], placed[v * 3 + 2])) continue;
    held[v] = over[v] > -0.002 ? 1 : 0;
    for (let q = 0; q < open.length && !held[v]; q++) {
      const x = placed[v * 3] - placed[open[q]];
      const y = placed[v * 3 + 1] - placed[open[q] + 1];
      const z = placed[v * 3 + 2] - placed[open[q] + 2];
      if (x * x + y * y + z * z < reach) held[v] = 1;
    }
    if ((v & 63) === 63) yield 1;
  }
  // by place, since a seam of the coat's image has two vertices at one place
  const spot = new Map();
  const place = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const key = `${Math.round(placed[v * 3] * 2e4)},${Math.round(placed[v * 3 + 1] * 2e4)},${Math.round(placed[v * 3 + 2] * 2e4)}`;
    if (!spot.has(key)) spot.set(key, v);
    place[v] = spot.get(key);
  }
  yield 1;
  // a scrap cut off from the rest of the old neck goes too
  const root = Int32Array.from({ length: n }, (_, v) => v);
  const top = (v) => {
    while (root[v] !== v) v = root[v] = root[root[v]];
    return v;
  };
  const old = [];
  for (let t = 0; t < surface.length; t++) if (surface[t] === HEAD_SKIN && held[index[t * 3]] && held[index[t * 3 + 1]] && held[index[t * 3 + 2]]) old.push(t);
  for (const t of old) for (let k = 1; k < 3; k++) root[top(place[index[t * 3 + k]])] = top(place[index[t * 3]]);
  const share = new Int32Array(n);
  for (const t of old) share[top(place[index[t * 3]])]++;
  const main = share.indexOf(Math.max(...share));
  const neck = new Set(old.filter((t) => top(place[index[t * 3]]) === main));
  const faces = [];
  const collar = SURFACES.indexOf('collar');
  const furry = []; // of the faces above, those that may grow hair
  for (let t = 0; t < surface.length; t++) {
    const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    if (surface[t] !== BODY && surface[t] !== collar && !neck.has(t)) continue;
    if (surface[t] !== collar) furry.push(faces.length / 3);
    faces.push(a, b, c);
  }
  yield 1;
  // The edges left open: a side of one triangle only
  const sides = new Map();
  for (const f of furry) for (let k = 0; k < 3; k++) {
    const a = faces[f * 3 + k];
    const b = faces[f * 3 + ((k + 1) % 3)];
    const [x, y] = place[a] < place[b] ? [place[a], place[b]] : [place[b], place[a]];
    if (x === y) continue;
    const key = x * n + y;
    if (sides.has(key)) sides.set(key, null);
    else sides.set(key, [a, b]);
  }
  yield 1;
  // each is carried on to a point under the fitted skin
  const arrays = {};
  for (const name of ['color', 'dogLook', 'dogFlow', 'uv']) arrays[name] = [Array.from(from(name)), g.attributes[name].itemSize];
  Object.assign(arrays, { position: [position, 3], normal: [normal, 3], skinIndex: [skinIndex, 4], skinWeight: [skinWeight, 4] });
  const grown = { lay: [Array.from(hair.lay), 4], loose: [Array.from(hair.loose), 1], region: [Array.from(hair.region), 1], tone: [Array.from(hair.tone), 3], wavy: [Array.from(hair.wavy), 1] };
  let count = n;
  const copy = (v) => {
    for (const [array, size] of [...Object.values(arrays), ...Object.values(grown)]) for (let k = 0; k < size; k++) array.push(array[v * size + k]);
    // painted by its vertices: what the coat's painter works out for a place in here is lips and mouth
    arrays.dogLook[0].splice(count * 4, 3, PART.plain, 0, 0.9);
    arrays.color[0].splice(count * 3, 3, ...hair.tone.subarray(v * 3, v * 3 + 3));
    over.push(over[v]);
    under.push(under[v]);
    dark.push(dark[v]);
    return count++;
  };
  const outer = new Map();
  const inner = new Map();
  const plain = (v) => {
    if (!outer.has(v)) outer.set(v, copy(v));
    return outer.get(v);
  };
  const carried = (v) => {
    if (inner.has(v)) return inner.get(v);
    const c = copy(v);
    const i = nearest[v];
    for (let k = 0; k < 3; k++) position[c * 3 + k] = rest[i * 3 + k] - skinNormal[i * 3 + k] * COAT.into;
    blend(skinIndex, skinWeight, c, skin.skinIndex, skin.skinWeight, i, 1);
    over[c] = -COAT.into;
    under[c] = cover[i];
    inner.set(v, c);
    return c;
  };
  const edge = new Uint8Array(n);
  for (const side of sides.values()) {
    if (!side) continue;
    const [a, b] = side;
    if (nearest[a] < 0 || nearest[b] < 0 || Math.max(over[a], over[b]) > gone || Math.max(over[a], over[b]) < -COAT.deep) continue;
    edge[place[a]] = edge[place[b]] = 1;
    furry.push(faces.length / 3, faces.length / 3 + 1);
    faces.push(plain(b), plain(a), carried(a), plain(b), carried(a), carried(b));
  }
  for (const f of furry) {
    const three = [faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]];
    if (three.some((v) => v < n) && three.some((v) => v < n && (edge[place[v]] || chin[v] > 0.02 || dark[v] > 0.02))) three.forEach((v, k) => (faces[f * 3 + k] = v < n ? plain(v) : v));
  }
  yield 1;
  // The collar anew, a ribbon that lies on the neck: round, where the modelled hoop has corners, and wider downward as the neck is. Four rows of
  // points, from the back of its upper edge over its face to the back of its lower one
  const ring = collarRing(skeleton);
  const neckBone = skeleton.index.neck;
  const look = arrays.dogLook[0];
  const { wider, around, thick } = COAT.collar;
  const pattern = look.findIndex((x, k) => k % 4 === 0 && x === PART.band) / 4;
  const bandLook = look.slice(pattern * 4 + 1, pattern * 4 + 3);
  // the hoop itself becomes skin, and closes the neck behind the ribbon
  for (let v = 0; v < n; v++) {
    if (look[v * 4] !== PART.band) continue;
    mine[v] = 1;
    look.splice(v * 4, 3, PART.plain, 0, 0.9);
    arrays.color[0].splice(v * 3, 3, ...hair.tone.subarray(v * 3, v * 3 + 3));
  }
  const ribbon = count;
  for (let i = 0; i < around * 4; i++) {
    const angle = (2 * Math.PI * Math.floor(i / 4)) / around;
    const row = i % 4;
    const high = row < 2 ? COLLAR.half : -COLLAR.half;
    const back = row === 0 || row === 3 ? thick : 0;
    const rx = COLLAR.rx - wider * high - back;
    const rz = COLLAR.rz - wider * high - back;
    const [cs, sn] = [Math.cos(angle), Math.sin(angle)];
    const v = copy(pattern);
    look.splice(v * 4, 4, PART.band, ...bandLook, 1);
    const l = Math.hypot(cs / rx, sn / rz);
    const m = [cs / rx / l, sn / rz / l, back ? Math.sign(high) : wider];
    const w = Math.hypot(...m);
    for (let k = 0; k < 2; k++) {
      position[v * 3 + k] = ring.c[k] + ring.a[k] * high + ring.b[k] * rx * cs;
      normal[v * 3 + k] = (ring.b[k] * m[0] + ring.a[k] * m[2]) / w;
    }
    position[v * 3 + 2] = rz * sn;
    normal[v * 3 + 2] = m[1] / w;
    skinIndex.splice(v * 4, 4, neckBone, neckBone, neckBone, neckBone);
    skinWeight.splice(v * 4, 4, 1, 0, 0, 0);
    if (row === 3) continue;
    const [a, b] = [v, ribbon + ((i + 4) % (around * 4))];
    faces.push(a + 1, a, b + 1, a, b, b + 1);
  }
  yield 1;
  // and the skin under it lies close behind and moves with it: the folds of the model there would open as dark slits where her neck stretches
  const sunk = new Set(inner.values());
  const bandBone = [neckBone, neckBone, neckBone, neckBone];
  const whole = [1, 0, 0, 0];
  for (let v = 0; v < count; v++) {
    if (look[v * 4] === PART.band || (v < n && !mine[v]) || sunk.has(v)) continue;
    const at = v * 3;
    const high = (position[at] - ring.c[0]) * ring.a[0] + (position[at + 1] - ring.c[1]) * ring.a[1];
    // the skin next to it goes with the band as well, less the farther off: the chest would come through it when she bends her neck, and the hair
    // over its upper edge would slide off it
    const share = 1 - smooth(0.001, COAT.collar.lead, Math.abs(high) - COLLAR.half);
    if (share <= 0) continue;
    const rb = (position[at] - ring.c[0]) * ring.b[0] + (position[at + 1] - ring.c[1]) * ring.b[1];
    const wide = COAT.collar.wider * Math.max(-COLLAR.half - 0.001, Math.min(COLLAR.half, high));
    let by = COAT.collar.under / Math.max(0.1, Math.hypot(rb / (COLLAR.rx - wide), position[at + 2] / (COLLAR.rz - wide)));
    if (by < 0.55) continue;
    if (high > COLLAR.half + 0.001) {
      blend(skinIndex, skinWeight, v, bandBone, whole, 0, share);
      continue;
    }
    if (share < 1) by = mix(1, Math.min(1, by), share);
    const far = Math.hypot(rb, position[at + 2]) || 1;
    for (let k = 0; k < 2; k++) {
      position[at + k] += ring.b[k] * rb * (by - 1);
      normal[at + k] = (ring.b[k] * rb) / far;
    }
    normal[at + 2] = position[at + 2] / far;
    position[at + 2] *= by;
    blend(skinIndex, skinWeight, v, bandBone, whole, 0, share);
  }
  yield 1;
  // back to the pose the figure was made in, where the jaw hangs open
  for (let v = 0; v < count; v++) {
    if (v < n && !mine[v]) continue;
    let share = 0;
    for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === jaw) share += skinWeight[v * 4 + k];
    for (let k = 0; k < 3; k++) {
      p[k] = position[v * 3 + k];
      m[k] = normal[v * 3 + k];
    }
    turn.back(share, p, m, null);
    for (let k = 0; k < 3; k++) {
      position[v * 3 + k] = p[k];
      normal[v * 3 + k] = m[k];
    }
  }
  yield 1;
  const typed = (set) => Object.fromEntries(Object.entries(set).map(([name, [array, size]]) => [name, [name === 'skinIndex' ? new Uint16Array(array) : name === 'region' ? new Uint8Array(array) : new Float32Array(array), size]]));
  const own = typed(grown);
  return {
    attributes: typed(arrays), index: new (count > 65535 ? Uint32Array : Uint16Array)(faces), furry,
    hair: { lay: own.lay[0], loose: own.loose[0], region: own.region[0], tone: own.tone[0], wavy: own.wavy[0] }, over: new Float32Array(over), under: new Float32Array(under), dark: new Float32Array(dark),
  };
}

const bone8 = new Int16Array(8);
const share8 = new Float64Array(8);
// Mixes the bones of vertex b of one skin into those of vertex a of another by t, keeping the four heaviest.
function blend(SI, SW, a, si, sw, b, t) {
  let used = 0;
  for (let from = 0; from < 2; from++) for (let k = 0; k < 4; k++) {
    const bone = from ? si[b * 4 + k] : SI[a * 4 + k];
    const w = from ? sw[b * 4 + k] * t : SW[a * 4 + k] * (1 - t);
    if (!(w > 0)) continue;
    let q = 0;
    while (q < used && bone8[q] !== bone) q++;
    if (q === used) {
      bone8[used] = bone;
      share8[used++] = 0;
    }
    share8[q] += w;
  }
  let whole = 0;
  for (let k = 0; k < 4; k++) {
    let m = -1;
    for (let q = 0; q < used; q++) if (share8[q] > 0 && (m < 0 || share8[q] > share8[m])) m = q;
    SI[a * 4 + k] = m < 0 ? 0 : bone8[m];
    SW[a * 4 + k] = m < 0 ? 0 : share8[m];
    whole += SW[a * 4 + k];
    if (m >= 0) share8[m] = 0;
  }
  for (let k = 0; k < 4; k++) SW[a * 4 + k] /= whole || 1;
}

// ------------------------------------------------------------------ the hair at every vertex

// What grows at every vertex of the figure: lay, the way it lies (a unit vector in the skin) and its length (m, 0 for bare skin); loose, 0 for
// lying hair to 1 for long; region, that of fur.js whose spring leans it; tone, the painted coat's colour (linear).
export function* hairSteps(figure) {
  const { skeleton, coat } = figure.source;
  const g = figure.mesh.geometry;
  const P = g.attributes.position.array;
  const N = g.attributes.normal.array;
  const LOOK = g.attributes.dogLook.array;
  const FLOW = g.attributes.dogFlow.array;
  const SI = g.attributes.skinIndex.array;
  const SW = g.attributes.skinWeight.array;
  const n = P.length / 3;
  const lay = new Float32Array(n * 4);
  const loose = new Float32Array(n);
  const region = new Uint8Array(n);
  const tone = new Float32Array(n * 3);
  const wavy = new Float32Array(n);
  const regions = boneRegions(skeleton);
  const hair = [0, 0, 0, 0];
  const paint = [0, 0, 0, 0, 0];
  const bare = [];
  for (let i = 0; i < n; i++) {
    const x = P[i * 3];
    const y = P[i * 3 + 1];
    const z = P[i * 3 + 2];
    const part = Math.round(LOOK[i * 4]);
    hairAt(coat, x, y, z, part, hair);
    coatAt(coat, x, y, z, part, paint);
    for (let k = 0; k < 3; k++) tone[i * 3 + k] = paint[k];
    let most = 0;
    for (let k = 0; k < 4; k++) {
      if (SW[i * 4 + k] <= most) continue;
      most = SW[i * 4 + k];
      region[i] = regions[SI[i * 4 + k]];
    }
    if (!(hair[0] > 0 && paint[4] > 0.5)) {
      bare.push(x, y, z);
      continue;
    }
    const zone = hair[3];
    lay[i * 4 + 3] = hair[0] * (COAT.trim[ZONES[zone]] || 1);
    loose[i] = LONG.has(zone) ? smooth(0.011, 0.02, hair[0]) : 0;
    wavy[i] = COAT.wavy[ZONES[zone]] || 0;
    if ((i & 63) === 63) yield 0;
  }
  const [reach, least] = COAT.bare;
  for (let i = 0; i < n; i++) {
    if (lay[i * 4 + 3] === 0) continue;
    let near = reach * reach;
    for (let b = 0; b < bare.length; b += 3) {
      const dx = P[i * 3] - bare[b];
      const dy = P[i * 3 + 1] - bare[b + 1];
      const dz = P[i * 3 + 2] - bare[b + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < near) near = d;
    }
    lay[i * 4 + 3] *= smooth(0, reach, Math.sqrt(near));
    if (lay[i * 4 + 3] < least) lay[i * 4 + 3] = 0;
    // the coat's flow laid into the skin and drawn down by its own weight; where it stands on the skin the hair lies back along her
    const nx = N[i * 3];
    const ny = N[i * 3 + 1];
    const nz = N[i * 3 + 2];
    let fx = FLOW[i * 3];
    let fy = FLOW[i * 3 + 1] - mix(COAT.droop[0], COAT.droop[1], loose[i]);
    let fz = FLOW[i * 3 + 2];
    if (wavy[i] === 1) fz += Math.sign(P[i * 3 + 2]) * smooth(0, COAT.part[1], Math.abs(P[i * 3 + 2])) * COAT.part[0];
    let d = fx * nx + fy * ny + fz * nz;
    fx -= nx * d;
    fy -= ny * d;
    fz -= nz * d;
    let l = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (l < 0.15) {
      d = -nx - 0.3 * ny;
      fx = -1 - nx * d;
      fy = -0.3 - ny * d;
      fz = -nz * d;
      l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    }
    lay[i * 4] = fx / l;
    lay[i * 4 + 1] = fy / l;
    lay[i * 4 + 2] = fz / l;
    if ((i & 31) === 31) yield 0;
  }
  return { lay, loose, region, tone, wavy };
}

// ------------------------------------------------------------------ the strands

const pieceOf = (much) => mix(COAT.piece, COAT.fine[0], much);

// The locks of the wavy hair, scattered over the triangles that carry it (three corners each; ends: the running sum of their room), no two closer
// than most of a lock's size. at(p, nx, ny, nz) is the lock a hair rooted at p on skin that faces that way belongs to, or null.
function* lockField({ P, N, lay, wavy, tris, ends, ring, seed }) {
  const { curl, swirl, thin } = COAT;
  const rnd = stream(seed + 77);
  const wavier = [];
  let sum = 0;
  for (let t = 0; t < ends.length; t++) {
    if (wavy[tris[t * 3]] + wavy[tris[t * 3 + 1]] + wavy[tris[t * 3 + 2]] < 0.3) continue;
    sum += ends[t] - (t ? ends[t - 1] : 0);
    wavier.push([sum, t]);
  }
  const list = [];
  const cell = 0.02;
  const grid = new Map();
  const key = (x, y, z) => (Math.floor(x / cell) + 64) * 16384 + (Math.floor(y / cell) + 64) * 128 + Math.floor(z / cell) + 64;
  const far = (o, x, y, z, nx, ny, nz) => {
    if (o.n[0] * nx + o.n[1] * ny + o.n[2] * nz < 0.2) return Infinity;
    x -= o.p[0];
    y -= o.p[1];
    z -= o.p[2];
    const u = (x * o.g[0] + y * o.g[1] + z * o.g[2]) / (0.5 * o.long);
    const v = (x * o.b[0] + y * o.b[1] + z * o.b[2]) / (0.5 * o.wide);
    const h = (x * o.n[0] + y * o.n[1] + z * o.n[2]) / Math.max(o.wide, 0.015);
    return u * u + v * v + h * h;
  };
  const tries = Math.min(9000, Math.round((sum / (curl.wide * curl.long)) * 40));
  const way = [0, 0, 0];
  for (let i = 0; i < tries && sum > 0; i++) {
    if ((i & 63) === 63) yield 0;
    const place = rnd() * sum;
    let lo = 0;
    let hi = wavier.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (wavier[mid][0] < place) lo = mid + 1;
      else hi = mid;
    }
    const t = wavier[lo][1] * 3;
    const r1 = Math.sqrt(rnd());
    const r2 = rnd();
    const share = [1 - r1, r1 * (1 - r2), r1 * r2];
    const read = (A, size, k) => A[tris[t] * size + k] * share[0] + A[tris[t + 1] * size + k] * share[1] + A[tris[t + 2] * size + k] * share[2];
    const p = [0, 1, 2].map((k) => read(P, 3, k));
    const n = [0, 1, 2].map((k) => read(N, 3, k));
    const ln = Math.hypot(...n) || 1;
    for (let q = 0; q < 3; q++) n[q] /= ln;
    // the throat, over the collar or under it, and in front
    const high = (p[0] - ring.c[0]) * ring.a[0] + (p[1] - ring.c[1]) * ring.a[1];
    const throat = rnd() < smooth(swirl.from[1], swirl.from[0], high) && n[0] * ring.b[0] + n[1] * ring.b[1] > swirl.face ? (high > swirl.from[0] ? THROAT[0] : THROAT[1]) : null;
    const kind = throat ? thin : curl;
    for (let k = 0; k < 3; k++) way[k] = read(lay, 4, k);
    if (throat) swirlAt(throat, p, n, way);
    const angle = kind.turn * 2 * (rnd() - 0.5);
    const phase = 6.2831853 * rnd();
    const k = 6.2831853 / mix(curl.wave[0], curl.wave[1], rnd());
    const rank = rnd();
    let b = [n[1] * way[2] - n[2] * way[1], n[2] * way[0] - n[0] * way[2], n[0] * way[1] - n[1] * way[0]];
    const lb = Math.hypot(...b) || 1;
    b = b.map((x) => x / lb);
    const w = [b[1] * n[2] - b[2] * n[1], b[2] * n[0] - b[0] * n[2], b[0] * n[1] - b[1] * n[0]];
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const size = (0.65 + 0.35 * smooth(0.4, 1, read(wavy, 1, 0))) * (0.85 + 0.3 * rnd());
    const o = { p, n, g: w.map((x, q) => x * c + b[q] * s), b: b.map((x, q) => x * c - w[q] * s), kind, throat, angle, phase, k, rank, wide: kind.wide * size, long: kind.long * size };
    const close = grid.get(key(...p));
    if (close && close.some((other) => far(other, ...p, ...n) < 1.05 || far(o, ...other.p, ...other.n) < 1.05)) continue;
    list.push(o);
    const reach = 0.75 * o.long;
    const [x0, y0, z0] = p.map((x) => Math.floor((x - reach) / cell));
    const [x1, y1, z1] = p.map((x) => Math.floor((x + reach) / cell));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const at = (x + 64) * 16384 + (y + 64) * 128 + z + 64;
      if (!grid.has(at)) grid.set(at, []);
      grid.get(at).push(o);
    }
  }
  return {
    list,
    at(p, nx, ny, nz) {
      const near = grid.get(key(p[0], p[1], p[2]));
      let best = 9;
      let o = null;
      for (let i = 0; near && i < near.length; i++) {
        const d = far(near[i], p[0], p[1], p[2], nx, ny, nz);
        if (d < best) {
          best = d;
          o = near[i];
        }
      }
      return o;
    },
  };
}

// The throat over the collar and under it: how far the hair has turned out from straight down, so far from the middle line (m), and how far down
// its line it lies there: what is left of the height names the line.
const THROAT = COAT.swirl.turn.map((most) => {
  const turned = (a) => most * (1 - Math.exp(-a / COAT.swirl.over));
  const table = new Float32Array(61);
  for (let i = 1; i < 61; i++) table[i] = table[i - 1] + 0.001 / Math.tan(turned(0.0015 + 0.001 * (i - 0.5)));
  const fell = (a) => {
    const x = Math.min(59.99, Math.max(0, (a - 0.0015) * 1000));
    const i = Math.floor(x);
    return mix(table[i], table[i + 1], x - i);
  };
  return { turned, fell };
});

// One number from -1 to 1 for every line of hair, going softly over from one to the next.
function lineTone(x) {
  const i = Math.floor(x);
  const own = (k) => {
    const h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d);
    return (((h ^ (h >>> 15)) >>> 0) % 4096) / 2047.5 - 1;
  };
  return mix(own(i), own(i + 1), smooth(0, 1, x - i));
}

// The two ways laid into the skin at a point of her throat: down along it, and out from the middle to its own side.
function throatWays(p, n, down, out) {
  const d = -0.35 * n[0] - n[1];
  down[0] = -0.35 - n[0] * d;
  down[1] = -1 - n[1] * d;
  down[2] = -n[2] * d;
  const l = Math.hypot(down[0], down[1], down[2]) || 1;
  for (let k = 0; k < 3; k++) down[k] /= l;
  out[0] = n[1] * down[2] - n[2] * down[1];
  out[1] = n[2] * down[0] - n[0] * down[2];
  out[2] = n[0] * down[1] - n[1] * down[0];
  if (out[2] * p[2] < 0) for (let k = 0; k < 3; k++) out[k] = -out[k];
}

const DOWN = [0, 0, 0];
const OUT = [0, 0, 0];
function swirlAt(throat, p, n, way) {
  throatWays(p, n, DOWN, OUT);
  const a = throat.turned(Math.abs(p[2]));
  for (let k = 0; k < 3; k++) way[k] = DOWN[k] * Math.cos(a) + OUT[k] * Math.sin(a);
}

// Strand s where it meets the collar: side 1 grows over the band and falls over its upper edge, lying on it, side -1 grows under it and begins at its
// lower edge. any, own: a number from 0 to 1 of its lock and of its own.
function atCollar(s, ring, side, any, own) {
  const { a: up, b: ahead, c: mid } = ring;
  const { wider, lap, off } = COAT.collar;
  const x = s.p[0] - mid[0];
  const y = s.p[1] - mid[1];
  let high = x * up[0] + y * up[1];
  const slope = s.d[0] * up[0] + s.d[1] * up[1];
  const half = Math.abs(slope);
  let go = 0; // along itself
  if (side > 0) {
    const end = COLLAR.half - mix(lap[0], lap[1], 0.65 * any + 0.35 * own);
    if (high - 2 * s.length * half < end) {
      const less = Math.max(0.6, Math.min(1, (high - end) / (2 * half * s.length)));
      s.length *= less;
      s.width *= Math.sqrt(less);
      go = Math.max(0, end - high + 2 * s.length * half) / (Math.sign(slope) * Math.max(half, 0.3));
    }
  } else {
    const start = high + 1.8 * s.length * half;
    if (start < -COLLAR.half) return;
    if (half > 0.25) go = (-COLLAR.half - start) / slope;
    else for (let k = 0; k < 2; k++) s.p[k] -= up[k] * (start + 2 * s.width + COLLAR.half);
  }
  for (let k = 0; k < 3; k++) s.p[k] += s.d[k] * go;
  high += slope * go;
  if (side < 0 || high > COLLAR.half + 0.008) return;
  const rx = COLLAR.rx - wider * high;
  const rz = COLLAR.rz - wider * high;
  const b = (s.p[0] - mid[0]) * ahead[0] + (s.p[1] - mid[1]) * ahead[1];
  const z = s.p[2];
  const out = Math.hypot(b / rx, z / rz);
  const lift = (1 + mix(off[0], off[1], own) / rz) / Math.max(out, 1e-3) - 1;
  if (lift <= 0) return;
  // the nearer its edge the more it lies on the band
  const on = lift * smooth(COLLAR.half + 0.008, COLLAR.half + 0.002, high);
  s.p[0] += ahead[0] * b * on;
  s.p[1] += ahead[1] * b * on;
  s.p[2] += z * on;
  const l = Math.hypot(b / (rx * rx), z / (rz * rz)) || 1;
  const n = [(ahead[0] * b) / (rx * rx * l), (ahead[1] * b) / (rx * rx * l), z / (rz * rz * l)];
  const into = s.d[0] * n[0] + s.d[1] * n[1] + s.d[2] * n[2];
  if (into < 0) {
    for (let k = 0; k < 3; k++) s.d[k] -= n[k] * into;
    const m = Math.hypot(s.d[0], s.d[1], s.d[2]) || 1;
    for (let k = 0; k < 3; k++) s.d[k] /= m;
  }
}

// The strands of the coat, in steps: put(i, strand) takes them in the order of their slots, and any first part of that order is spread evenly
// over her. room: how many; the same seed grows the same coat. neck: neckSteps, when she wears the fitted head; without it the whole figure grows hair, the old head too.
export function* growSteps({ figure, neck = null, room, seed = 1, put }) {
  const { lay, loose, region, tone, wavy } = neck ? neck.hair : yield* hairSteps(figure);
  const g = figure.mesh.geometry;
  const read = (name) => (neck ? neck.attributes[name][0] : g.attributes[name].array);
  const P = read('position');
  const N = read('normal');
  const UV = read('uv');
  const SI = read('skinIndex');
  const SW = read('skinWeight');
  const index = neck ? neck.index : figure.layout.index;
  const { surface } = figure.layout;
  const grown = (v) => lay[v * 4 + 3] > 0 && (!neck || neck.over[v] > COAT.over[0] || neck.under[v] < COAT.over[1]);
  const fine = new Float32Array(wavy.length);
  for (let v = 0; v < fine.length; v++) fine[v] = Math.max(smooth(0.15, 0.5, wavy[v]), smooth(COAT.white[0], COAT.white[1], lum(tone[v * 3], tone[v * 3 + 1], tone[v * 3 + 2])));

  // every triangle that carries hair, by the room it gives: its area, and more under long hair, which is more than one strand deep
  const chosen = neck ? neck.furry : Array.from(surface.keys()).filter((t) => SURFACES[surface[t]] !== 'collar');
  const tris = [];
  const ends = [];
  let sum = 0;
  let skin = 0;
  for (const t of chosen) {
    const a = index[t * 3];
    const b = index[t * 3 + 1];
    const c = index[t * 3 + 2];
    if (!grown(a) && !grown(b) && !grown(c)) continue;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const much = (fine[a] + fine[b] + fine[c]) / 3;
    const deep = Math.max(1, (lay[a * 4 + 3] + lay[b * 4 + 3] + lay[c * 4 + 3]) / 3 / pieceOf(much)) / mix(1, COAT.fine[1], much);
    if (!(area > 0)) continue;
    skin += area * deep;
    sum += area * deep;
    tris.push(a, b, c);
    ends.push(sum);
  }
  yield 0;
  const ring = collarRing(figure.source.skeleton);
  const locks = yield* lockField({ P, N, lay, wavy, tris, ends, ring, seed });
  yield 0;

  // as many layers as asked for: what the number of strands leaves open their width closes
  const pieceArea = 2 * Math.PI * COAT.sigma * Math.min(COAT.piece, 0.0095) * COAT.width * 0.55;
  const wider = Math.min(3, Math.max(0.6, (COAT.cover * skin) / Math.max(room * pieceArea, 1e-9)));
  const width = COAT.width * Math.pow(wider, 0.7);
  const longer = Math.pow(wider, 0.3);
  const rnd = stream(seed);
  // a step through the slots near the golden section spreads any first part of them evenly
  let step = Math.max(1, Math.round(room * 0.6180339887));
  const gcd = (x, y) => (y ? gcd(y, x % y) : x);
  while (gcd(step, room) !== 1) step++;

  const s = {
    p: [0, 0, 0], d: [0, 0, 0], n: [0, 0, 0], length: 0, width: 0, opacity: 0, colour: [0, 0, 0], uv: [0, 0], si: [0, 0, 0, 0], sw: [0, 0, 0, 0],
    region: 0, sway: [0, 0], shade: 1, gloss: 0, long: false,
  };
  const cell = [0, 0, 0, 0];
  const lock = [0, 0, 0, 0];
  const axis = [0, 0, 0];
  const root = [0, 0, 0];
  const down = [0, 0, 0];
  const out = [0, 0, 0];
  const face = [0, 0, 0];
  const bones = new Int16Array(12);
  const weights = new Float32Array(12);
  // two numbers of a bell curve at a time
  let spare = null;
  const bell = () => {
    if (spare !== null) {
      const x = spare;
      spare = null;
      return x;
    }
    const r = Math.sqrt(-2 * Math.log(Math.max(1e-7, rnd())));
    const a = 6.2831853 * rnd();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };

  let put_ = 0;
  for (let slot = 0; slot < room && ends.length; slot++) {
    if ((slot & 511) === 511) yield slot / room;
    const place = ((((slot * step) % room) + rnd()) / room) * sum;
    let lo = 0;
    let hi = ends.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < place) lo = mid + 1;
      else hi = mid;
    }
    const a = tris[lo * 3];
    const b = tris[lo * 3 + 1];
    const c = tris[lo * 3 + 2];
    const r1 = Math.sqrt(rnd());
    const r2 = rnd();
    const wa = 1 - r1;
    const wb = r1 * (1 - r2);
    const wc = r1 * r2;
    const at = (A, size, k) => A[a * size + k] * wa + A[b * size + k] * wb + A[c * size + k] * wc;
    let length = at(lay, 4, 3);
    // fitted hair already lies here
    if (neck && at(neck.over, 1, 0) < COAT.over[0] && at(neck.under, 1, 0) > COAT.over[1]) length = 0;
    for (let k = 0; k < 3; k++) root[k] = at(P, 3, k);
    const rx = root[0] - ring.c[0];
    const ry = root[1] - ring.c[1];
    const rb = rx * ring.b[0] + ry * ring.b[1];
    let hidden = false;
    let band = 0; // 1: it grows over the collar, -1: under it
    const stands = rx * ring.a[0] + ry * ring.a[1];
    if (Math.hypot(rb, root[2]) < COLLAR.rx + 0.04 && Math.abs(stands) < COAT.collar.about) {
      const { edge, short, beside } = COAT.collar;
      const off = Math.abs(stands) - COLLAR.half;
      hidden = off < COAT.collar.hidden;
      if (off > 0) length *= mix(short, 1, smooth(0, beside, off));
      else if (stands > edge) continue;
      else length *= short;
      band = stands > 0 ? 1 : -1;
    }
    if (length < COAT.bare[1]) continue;
    const free = at(loose, 1, 0);
    let nx = at(N, 3, 0);
    let ny = at(N, 3, 1);
    let nz = at(N, 3, 2);
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    face[0] = nx;
    face[1] = ny;
    face[2] = nz;

    // the lock it belongs to: the nearest of the middles scattered in cells of space
    const size = mix(COAT.lock[0], COAT.lock[1], free);
    const cx = Math.floor(root[0] / size);
    const cy = Math.floor(root[1] / size);
    const cz = Math.floor(root[2] / size);
    let best = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      cellHash(cx + i, cy + j, cz + k, cell);
      const x = (cx + i + cell[0]) * size - root[0];
      const y = (cy + j + cell[1]) * size - root[1];
      const z = (cz + k + cell[2]) * size - root[2];
      const d = x * x + y * y + z * z;
      if (d >= best) continue;
      best = d;
      axis[0] = x;
      axis[1] = y;
      axis[2] = z;
      for (let q = 0; q < 4; q++) lock[q] = cell[q];
    }

    // the lay, turned about the skin's normal by the lock's angle and the hair's own
    let fx = at(lay, 4, 0);
    let fy = at(lay, 4, 1);
    let fz = at(lay, 4, 2);
    let d = fx * nx + fy * ny + fz * nz;
    fx -= nx * d;
    fy -= ny * d;
    fz -= nz * d;
    l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= l;
    fy /= l;
    fz /= l;
    const angle = mix(COAT.turn[0], COAT.turn[1], free) * 2 * (lock[3] - 0.5) + COAT.stray * bell();
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    let bx = ny * fz - nz * fy;
    let by = nz * fx - nx * fz;
    let bz = nx * fy - ny * fx;
    let gx = fx * ca + bx * sa;
    let gy = fy * ca + by * sa;
    let gz = fz * ca + bz * sa;
    // or the way of its lock, where the hair is wavy
    const curl = at(wavy, 1, 0);
    const wound = curl > 0.12 ? locks.at(root, nx, ny, nz) : null;
    const astray = wound ? wound.kind.stray * bell() : 0;
    if (wound) {
      const w = smooth(0.12, 0.45, curl);
      gx = mix(gx, wound.g[0], w);
      gy = mix(gy, wound.g[1], w);
      gz = mix(gz, wound.g[2], w);
      d = gx * nx + gy * ny + gz * nz;
      gx -= nx * d;
      gy -= ny * d;
      gz -= nz * d;
      l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
      gx /= l;
      gy /= l;
      gz /= l;
    }

    // Which piece of the hair this strand is. A hair leaves the skin at its angle and lies down along its length; long hair falls
    length *= Math.exp(0.16 * bell());
    const much = at(fine, 1, 0);
    const pieces = Math.max(1, Math.round(length / pieceOf(much)));
    const piece = Math.min(pieces - 1, Math.floor(rnd() * pieces));
    const t = (piece + 0.5) / pieces;
    const rise = Math.min(0.85, Math.max(0.05, COAT.lift[0] + COAT.lift[1] * free + COAT.lift[2] * bell()));
    const up = rise * (1 - COAT.lift[3] * t);
    const high = rise * (t - 0.5 * COAT.lift[3] * t * t);
    const flat = Math.sqrt(Math.max(0.05, 1 - up * up));
    const fall = free * 0.35 * t;
    // hairs of one lock lean together toward its middle line
    d = axis[0] * nx + axis[1] * ny + axis[2] * nz;
    const ax = axis[0] - nx * d;
    const ay = axis[1] - ny * d;
    const az = axis[2] - nz * d;
    const gather = mix(COAT.gather[0], COAT.gather[1], free);
    const lean = (gather * 1.3 * Math.pow(t, 0.3)) / length;
    s.d[0] = gx * flat + nx * up + ax * lean;
    s.d[1] = gy * flat + ny * up + ay * lean - fall;
    s.d[2] = gz * flat + nz * up + az * lean;
    l = Math.sqrt(s.d[0] * s.d[0] + s.d[1] * s.d[1] + s.d[2] * s.d[2]) || 1;
    const run = length * t * 0.97;
    const go = gather * Math.pow(t, 1.3);
    s.p[0] = root[0] + gx * run + nx * high * length + ax * go;
    s.p[1] = root[1] + gy * run + ny * high * length + ay * go - 0.5 * fall * run;
    s.p[2] = root[2] + gz * run + nz * high * length + az * go;
    for (let k = 0; k < 3; k++) s.d[k] /= l;
    bx = ny * gz - nz * gy;
    by = nz * gx - nx * gz;
    bz = nx * gy - ny * gx;
    const beside = COAT.beside[0] * 2 * (lock[2] - 0.5) + COAT.beside[1] * bell();
    s.p[0] += bx * beside;
    s.p[1] += by * beside;
    s.p[2] += bz * beside;
    let ta = COAT.tilt * 2 * (lock[1] - 0.5) + 0.12 * bell();
    let tb = COAT.tilt * 2 * (lock[2] - 0.5) + 0.12 * bell();
    let crest = 1;
    let line = 0;
    if (wound) {
      // Along its lock (u) and across it (v): its hairs draw together toward its end, and they rise from the skin to the ridge it makes, over the
      // lock beside it or under it
      const { kind, wide, long } = wound;
      const px = root[0] - wound.p[0];
      const py = root[1] - wound.p[1];
      const pz = root[2] - wound.p[2];
      const u0 = px * gx + py * gy + pz * gz;
      const v0 = px * bx + py * by + pz * bz;
      const u = u0 + run;
      const drawn = (x) => kind.gather * smooth(-0.5 * long, 0.6 * long, x);
      const along = (x) => 0.2 + 0.8 * smooth(-0.6 * long, 0.5 * long, x);
      const step = 0.001;
      const v = (v0 * (1 - drawn(u))) / (0.55 * wide);
      const ridge = Math.max(0, 1 - 0.75 * v * v);
      const top = (kind.high * along(u) * ridge + kind.over * wound.rank) * curl;
      const slope = (kind.high * curl * ridge * (along(u + step) - along(u))) / step;
      const flank = (-1.5 * kind.high * curl * along(u) * v) / (0.55 * wide);
      const ramp = 1 - (1 - t) * (1 - t);
      let go = -v0 * (drawn(u) - drawn(u0));
      let turn = astray - (v0 * (drawn(u + step) - drawn(u))) / step;
      if (wound.throat) {
        line = -(root[0] * 0.35 + root[1]) * 0.94 - wound.throat.fell(Math.abs(root[2])) + (root[2] < 0 ? 0.5 : 0);
        // out from the middle line, bent round the neck
        throatWays(root, face, down, out);
        const steps = 5;
        const from = Math.abs(root[2]);
        let away = from;
        let fell = 0;
        let way = 0;
        for (let i = 0; i <= steps; i++) {
          way = wound.throat.turned(away) + wound.angle + astray;
          if (i === steps) break;
          away = Math.max(0, away + (Math.sin(way) * run) / steps);
          fell += (Math.cos(way) * run) / steps;
        }
        away -= from;
        const bend = away / COAT.swirl.round;
        const climb = slope * ramp + (top * 2 * (1 - t)) / length - bend * Math.sin(way);
        const lift = top * ramp + 0.0008 - 0.5 * bend * away;
        for (let k = 0; k < 3; k++) {
          s.p[k] = root[k] + down[k] * fell + out[k] * away + face[k] * lift;
          s.d[k] = down[k] * Math.cos(way) + out[k] * Math.sin(way) + face[k] * climb;
        }
      } else {
        // the lock winds from side to side: what it does where the hair is rooted it has done already
        const { k, phase } = wound;
        const aside = kind.aside * curl;
        go += aside * (Math.sin(k * u + phase) - Math.sin(k * u0 + phase));
        turn += aside * k * Math.cos(k * u + phase);
        line = v0 - aside * Math.sin(k * u0 + phase) + 7.3 * wound.rank;
        const climb = slope * ramp + (top * 2 * (1 - t)) / length;
        const lift = top * ramp + 0.0008;
        s.p[0] = root[0] + gx * run + bx * go + nx * lift;
        s.p[1] = root[1] + gy * run + by * go + ny * lift;
        s.p[2] = root[2] + gz * run + bz * go + nz * lift;
        s.d[0] = gx + bx * turn + nx * climb;
        s.d[1] = gy + by * turn + ny * climb;
        s.d[2] = gz + bz * turn + nz * climb;
      }
      l = Math.sqrt(s.d[0] * s.d[0] + s.d[1] * s.d[1] + s.d[2] * s.d[2]) || 1;
      for (let q = 0; q < 3; q++) s.d[q] /= l;
      ta = ta * 0.4 - flank;
      tb = tb * 0.4 - slope;
      crest = mix(1, mix(kind.shade[0], kind.shade[1], smooth(0.05, 0.85, along(u) * ridge) * (0.7 + 0.3 * wound.rank)), Math.min(1, 1.4 * curl));
    }

    // the face it turns to the light: the skin's, tilted with its lock
    s.n[0] = nx + bx * ta + gx * tb;
    s.n[1] = ny + by * ta + gy * tb;
    s.n[2] = nz + bz * ta + gz * tb;
    l = Math.sqrt(s.n[0] * s.n[0] + s.n[1] * s.n[1] + s.n[2] * s.n[2]) || 1;
    for (let k = 0; k < 3; k++) s.n[k] /= l;

    s.length = COAT.sigma * (length / pieces) * longer * Math.exp(COAT.spread[0] * bell());
    s.width = width * Math.exp(COAT.spread[1] * bell()) * mix(COAT.taper[0], COAT.taper[1], t * t) * mix(1, COAT.fine[1], much);
    s.opacity = mix(COAT.opacity[0], COAT.opacity[1], rnd());
    s.band = band;
    if (band !== 0) atCollar(s, ring, band, lock[0], rnd());
    let grey = 0;
    const black = neck !== null && rnd() < at(neck.dark, 1, 0);
    for (let k = 0; k < 3; k++) {
      const x = black ? COAT.ears.colour[k] : at(tone, 3, k) * (hidden ? COAT.collar.tone : 1);
      grey += x / 3;
      s.colour[k] = srgb(x);
    }
    const pale = smooth(0.2, 0.5, grey);
    const vary = grey < 0.12 ? mix(COAT.vary[0], COAT.vary[1], smooth(0.03, 0.12, grey)) : mix(COAT.vary[1], COAT.vary[2], pale);
    const common = COAT.common * vary * 3.46 * (lock[0] - 0.5);
    const own = vary * Math.sqrt(1 - COAT.common * COAT.common) * bell() * mix(1, COAT.fine[2], much);
    if (wound) crest *= Math.exp(COAT.line[1] * lineTone(line / COAT.line[0]) * smooth(0.12, 0.6, curl));
    if (neck && curl > 0.6) crest *= mix(COAT.under[0], 1, smooth(0, COAT.under[1], at(neck.over, 1, 0)));
    // the mean of the tones stays the coat's
    s.shade = mix(mix(COAT.root[0], 1, 0.4 * pale), COAT.root[1], smooth(0, 0.8, t)) * Math.exp(common + own - 0.5 * vary * vary) * crest;
    s.gloss = mix(COAT.gloss[0], COAT.gloss[1], smooth(0.05, 0.3, grey));
    s.uv[0] = black || hidden ? ATLAS.none[0] : at(UV, 2, 0);
    s.uv[1] = black || hidden ? ATLAS.none[1] : at(UV, 2, 1);

    // the bones of the three corners, the four heaviest of them
    let used = 0;
    for (let v = 0; v < 3; v++) {
      const from = v === 0 ? a : v === 1 ? b : c;
      const w = v === 0 ? wa : v === 1 ? wb : wc;
      for (let k = 0; k < 4; k++) {
        const share = SW[from * 4 + k] * w;
        if (!(share > 0)) continue;
        const bone = SI[from * 4 + k];
        let q = 0;
        while (q < used && bones[q] !== bone) q++;
        if (q === used) {
          bones[used] = bone;
          weights[used++] = 0;
        }
        weights[q] += share;
      }
    }
    let whole = 0;
    for (let k = 0; k < 4; k++) {
      let m = -1;
      for (let q = 0; q < used; q++) if (weights[q] > 0 && (m < 0 || weights[q] > weights[m])) m = q;
      s.si[k] = m < 0 ? s.si[0] : bones[m];
      s.sw[k] = m < 0 ? 0 : weights[m];
      whole += s.sw[k];
      if (m >= 0) weights[m] = 0;
    }
    for (let k = 0; k < 4; k++) s.sw[k] /= whole || 1;

    const heavy = wa > wb && wa > wc ? a : wb > wc ? b : c;
    s.region = region[heavy];
    // a lean of one moves a hair's tip by its length: less near the root, and it turns there the more the farther out
    const flex = COAT.flex[0] + COAT.flex[1] * free;
    s.sway[0] = flex * length * t * t;
    s.sway[1] = flex * 2 * t;
    s.long = free > 0.5;
    put(put_++, s);
  }
  return { strands: put_, area: skin, width, triangles: ends.length, locks: locks.list.length };
}

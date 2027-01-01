// Owner: fiona strands. Her coat as tens of thousands of soft strands: each a Gaussian, long along the hair and round across it, drawn as one triangle,
// far ones first, and blended. The strands of her head come from a file (strand-head.js), those of her body are grown at load
// (strand-coat.js); both lie in one pool, so there is one draw call, one program and no border between them. A strand is lit once, in the vertex
// shader; the fragment shader is the Gaussian alone.

import {
  AddEquation, BufferAttribute, CustomBlending, DataTexture, Frustum, InstancedBufferGeometry, Matrix3, Matrix4, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, RGBAIntegerFormat, ShaderChunk,
  ShaderMaterial, SkinnedMesh, Sphere, UniformsLib, UniformsUtils, UnsignedIntType, Vector2, Vector3, Vector4, ZeroFactor,
  ACESFilmicToneMapping, AgXToneMapping, CineonToneMapping, CustomToneMapping, LinearToneMapping, NeutralToneMapping, ReinhardToneMapping,
} from 'three';
import { ATLAS } from './atlas.js';
import { FLESH_PARS } from './flesh.js';
import { COLLAR, DARK_MOST, bandRing } from './shape.js';
import { FUR, REGIONS } from './fur.js';
import { COAT as GROWN } from './strand-coat.js';
import { HEAD, browOf, lidsOf, mingleSteps, octIn, overOf, placeStrands } from './strand-head.js';
import { PELT, PELT_PARS, peltPlace } from './pelt.js';
import { TINT_PARS } from './tint.js';

export const STRANDS = {
  // the most strands a tier keeps of her head and of her body
  head: { desktop: 250000, phone: 120000, low: 40000 },
  coat: { desktop: 157000, phone: 126500, low: 35300 },
  // where a frame has a budget of triangles, she takes what it leaves: this much of it is kept for what is drawn after her, and she never has fewer
  // strands than the second
  after: 40000,
  least: { desktop: 10000, phone: 10000, low: 8000 },
  // A coat is drawn whole from this many pixels a metre up, and in proportion less below: its strands widen as they thin out, and here one is as
  // wide as the picture can show. Never less than the share after it
  full: { head: [148 / HEAD.unit, 0.05], coat: [2600, 0.05] },
  // the last of the strands that a share draws fade out over this part of it, so none ever pops
  fade: 0.2,
  // One that stands for so many widens by this power of them and lets the less through for the rest: were it to widen for all of them, her legs would
  // swell and her outline blur the farther off she is
  grow: 0.45,
  // variance of the pixel filter (px²): a strand is drawn this much softer than it is, and as much fainter as it grows by it
  filter: 0.12,
  // and softer still by this (sigma, m): nothing finer than this was fitted, and without it, seen from very close,
  // each strand would stand out as a stroke of a brush. A whisker is one hair and stays sharp
  soft: 0.00004,
  // and by what a small lens set to her eyes loses nearer and farther than they are: a sigma of this share of how far off a hair lies over how far
  // away the lens is, but for the first of it (m), and never more than the third (m)
  lens: [0.00105, 0.012, 0.0005],
  // no two tufts of her head are alike: here hair stands beside hair, there they lie together as one. How long such a place is (m), and how much of
  // the difference from one hair to the next is left in the quietest and in the most ruffled of them. Her white shows more of it over its picture: by the last
  tuft: [0.0095, 0.25, 1.45, 0.85],
  // how far a tuft turns out of the lie of the coat and one hair out of its tuft (radians), and how much less and more of its sheen a lock has
  stray: [0.15, 0.1],
  gleam: [0.45, 1.7],
  // a strand is drawn out to this many sigmas, or to where it falls under half a step of the display
  reach: 3,
  // a strand counts as this much nearer than it is (m) when the skin is asked whether it hides it: hair lies in the skin's own unevenness. Not
  // so inside an eyeball, or the hair of the socket would show through it
  nearer: 0.0032,
  // a strand whose skin faces further from the lens than this (sine under the horizon) is behind her and left out, but for long hair
  back: 0.5,
  // the strands are put in order again when one may have moved against another by this much toward the lens: m, or pixels where they are more
  stir: [0.0012, 0.5],
  // and so many more than are drawn are put in order, so that a lens that comes a little nearer needs no new order
  spare: 0.04,
  // her head keeps the light off her throat: so much of it for all that a ball of it hides of the sky about a hair, and never more than the second
  over: [1.6, 0.3],
  // the sheen of a coat at the gloss of black fur, as a share of what clean black dog fur was measured to give back: of the sun, of the studio's lamps,
  // of the sky over the woods, without which her shaded side has no hair to be seen
  sheen: [0.13, 0.07, 0.36],
  // of the least sun the bike keeps in the canopy's shade she keeps this share: that is meant for a dark frame, and white hair would glow
  shaded: 0.7,
  // a strand wider than the first (px, from its middle to its rim) shows the hairs it stands for, all of them from the second on
  hairs: [4, 9],
  // and a white one of her body no more of them than one of this width
  silk: 6.7,
  // how much darker that is for the shade between its hairs, which is not seen from far off (as displayed)
  dim: 0.03,
  // each of those so wide (m), but no narrower in the picture than this (px); no fewer and no more of them than these
  hair: [0.00015, 2.4, 3, 12],
  // how far one hair of a strand may differ in tone from the next: in black, tan and white hair. A grey patch of hers is black and pale hairs mixed
  mixed: [0.14, 0.5, 0.13],
  // A black one of her body is a wisp: from which width on its hairs show and from which all of them, how far they differ in tone, how far they bend to
  // both sides of its line (its widths), how much darker it is between them, and between which places along it they end in points (sigmas). Where they
  // are too fine to be seen it is as long as they are on the whole: how far back its middle lies then, and how much shorter it is (of its length)
  wisp: { hairs: [2.5, 6], tone: 0.5, bend: 0.16, gap: 0.45, ends: [-0.3, 2.1], whole: [0.33, 0.31] },
  // along it a strand of the head falls into hairs too, each seen for so long (m) before the next one covers it, from so many pixels up; how far they lie
  // beside its line and how far they turn from it (its own widths), and how far they differ in tone in black, tan and white hair
  run: [0.056 * HEAD.unit, 40, 90],
  ruffle: [0.9, 1.6],
  tones: [0.24, 0.42, 0.16],
  // where a strand of the head stands for more than so many, it takes their mean colour
  mingle: 1.6,
  // the hair of her cheeks is black at its root and pale at its tip: how much darker it is seen along it from behind than across it, between which
  // angles (cosines to the way back to the lens) that changes; how much darker where the cheek turns away; the tan of it
  cheek: [0.44, -0.7, 0.35, 0.18],
  tan: [1.03, 1.0, 0.95],
  // the light patches over her eyes, seen from high above, are a frown: from and to what sine of the lens's height they darken, and how far
  high: [0.55, 0.88, 0.48],
  // With her mouth shut her chin lies in the shade of the lips that hang over it. keeps: what is left of its light in the middle right under them, at
  // the sides and at its foot; deep: how far down that changes; line: how high the lips' line lies in the middle and how it falls to the sides (straight
  // and bowed); side: where the sides begin; fore: behind the first place none of it, before the second all (all in the file's frame, eye spacings);
  // tint: what came to it through pale hair; shut: how much of her smile ends it
  chin: { keeps: [0.42, 0.58, 0.41], deep: [0.05, 0.30], line: [-0.56, 0.3, 0.85], side: [0.10, 0.34], fore: [-0.28, 0.12], tint: [1.03, 1.0, 0.965], shut: [0.03, 0.24] },
  // on both sides of the dark between her shut lips the hair of the upper one lies in a broad soft shade: how far out that begins and ends, how high its
  // middle lies and how it falls to the sides, how wide and how dark it is
  hush: { out: [0.08, 0.18, 0.30, 0.42], at: [-0.69, 0.45], wide: 0.065, dark: 0.5 },
  // the hair of her ears is fine and glossy: how much one differs from the next (the log of its tone), from and to how wide it is in pixels
  glossy: [1.2, 0.1, 0.35],
  // and how much of its sheen: most hairs, and the few that catch the light
  catch: [0.3, 5.0],
  // open, her lower lip is black down to where the hair of her chin hangs out from under it in white tufts with the black between them: how far down
  // the lip that goes, how far to the sides, from tuft to tuft, what is left of the light between them
  tufts: { down: [0.05, 0.14], side: [0.22, 0.32], each: 0.040, dark: 0.06 },
  // a hair throws its shade on those it lies on: its light part is so much narrower than what it covers, and beside that it is so much darker (as
  // displayed), in black and in white hair
  core: [0.45, 0.62, 0.25, 0.22],
  // hair is black below the first tone and no longer above the second (linear)
  black: [0.015, 0.07],
  woods: 1.5, // how much more light her head's pale and tan hair takes on the trail
};

const BATCH = 64; // strands an instance: the graphics chip reads a few corners of many instances slower than many corners of a few
const ACROSS = 1024; // strands a row of the strand texture, and texels a row of the order's
const BUCKETS = 16384;
const SPAN = 1; // m of the bind space that a coordinate covers, about zero
const LEN = [0.0003, 100]; // m of the least length, and how many times that the most is
const WID = [0.00005, 60];
const COAT = 16; // flag: a strand of her body, which takes its colour from the coat's atlas
const UNDER = 32; // and two for hair that grows by the collar: under it and over it
const OVER = 64;
const ONE = 128; // a whisker or a lash: one hair, however wide it is seen; of her body a wisp of the long black coat

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : x.toPrecision(9)); // digits enough for the steps of a coordinate
const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Strand s standing for so many of its kind: it grows as the shader lets one grow, first across until it is round.
function widen(s, area) {
  const across = Math.min(area, s.length / s.width);
  const both = Math.sqrt(area / across);
  s.width *= across * both;
  s.length *= both;
}

// ------------------------------------------------------------------ the pool

const oct = [0, 0];
const byte = (x) => clamp(Math.round(x * 255), 0, 255);
const signed = (x) => clamp(Math.round(x * 127), -127, 127) & 255;
const q = (x) => clamp(Math.round((x / SPAN + 0.5) * 65535), 0, 65535);
const log = (x, range) => byte(Math.log(Math.max(x, range[0]) / range[0]) / Math.log(range[1]));
const OTHERS = [[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]]; // a strand's bones but the one

// Writes strand s into slot i: eight whole numbers for the shader, its place, its skin's normal and its main bone for the sorting.
// s: p, d, n (bind space), length and width (sigmas, m), opacity, colour (0 to 255, sRGB), si, sw, region, sway [m its middle goes, how far it
// turns, for a lean of one], shade, gloss, long (never left out for facing away), and uv for her body or smile (m) and lid for her head; band: 1
// where it grows over the collar, -1 under it.
export function packStrand(pool, i, s) {
  const { data, position, normal, bone } = pool;
  const o = i * 8;
  data[o] = q(s.p[0]) | (q(s.p[1]) << 16);
  data[o + 1] = q(s.p[2]) | (log(s.length, LEN) << 16) | (log(s.width, WID) << 24);
  octIn(s.d[0], s.d[1], s.d[2], oct);
  let word = signed(oct[0]) | (signed(oct[1]) << 8);
  octIn(s.n[0], s.n[1], s.n[2], oct);
  word |= (signed(oct[0]) << 16) | (signed(oct[1]) << 24);
  data[o + 2] = word;
  data[o + 3] = s.colour[0] | (s.colour[1] << 8) | (s.colour[2] << 16) | (byte(s.opacity) << 24);
  // the heaviest bone first: it is the one the strand is sorted by, and the last one's share is what the others leave
  let m = 0;
  for (let k = 1; k < 4; k++) if (s.sw[k] > s.sw[m]) m = k;
  const a = m;
  const b = OTHERS[m][0];
  const c = OTHERS[m][1];
  const d = OTHERS[m][2];
  data[o + 4] = s.si[a] | (s.si[b] << 8) | (s.si[c] << 16) | (s.si[d] << 24);
  data[o + 5] = byte(s.sw[a]) | (byte(s.sw[b]) << 8) | (byte(s.sw[c]) << 16) | (clamp(Math.round((s.shade === undefined ? 1 : s.shade) * 128), 0, 255) << 24);
  if (s.uv) data[o + 6] = clamp(Math.round(s.uv[0] * 65535), 0, 65535) | (clamp(Math.round(s.uv[1] * 65535), 0, 65535) << 16);
  else {
    const k = 1 / (0.5 * HEAD.unit);
    data[o + 6] = signed(s.smile[0] * k) | (signed(s.smile[1] * k) << 8) | (signed(s.smile[2] * k) << 16) | (signed(s.lid) << 24);
  }
  const sway = s.sway || [0, 0];
  data[o + 7] = (s.region & 15) | (s.uv ? COAT : 0) | (s.band ? (s.band < 0 ? UNDER : OVER) : 0) | (s.one ? ONE : 0) | (byte(sway[0] / 0.02) << 8) | (byte(sway[1] / 2) << 16) | (byte(s.gloss || 0) << 24);
  bone[i] = s.si[a];
  for (let k = 0; k < 3; k++) {
    position[i * 3 + k] = s.p[k];
    normal[i * 3 + k] = s.long ? 0 : s.n[k];
  }
}

// Room for the strands: her head's slots first, then her body's. The texture holds two texels of four whole numbers a strand.
export function createPool(headRoom, coatRoom) {
  const rows = Math.ceil((headRoom + coatRoom) / ACROSS);
  const capacity = rows * ACROSS;
  const data = new Uint32Array(capacity * 8);
  const texture = new DataTexture(data, ACROSS * 2, rows, RGBAIntegerFormat, UnsignedIntType);
  texture.internalFormat = 'RGBA32UI';
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.name = 'dogStrands';
  return {
    data, texture, capacity,
    position: new Float32Array(capacity * 3), normal: new Float32Array(capacity * 3), bone: new Uint8Array(capacity),
    // the two kinds of strand: the first slot, the room, how many there are
    head: { start: 0, room: headRoom, count: 0 }, coat: { start: headRoom, room: coatRoom, count: 0 },
  };
}

// The strands of one kind, bone by bone, for the sorting: from: where each bone's begin; slots: theirs, rising; place: six numbers each, its middle
// and its skin's normal in the bind space. Read in a row they cost a fraction of what they would by their slots.
export function groupByBone(pool, span, bones) {
  const from = new Uint32Array(bones + 1);
  const end = span.start + span.count;
  for (let i = span.start; i < end; i++) from[pool.bone[i] + 1]++;
  for (let b = 0; b < bones; b++) from[b + 1] += from[b];
  const next = from.slice();
  const slots = new Uint32Array(span.count);
  const place = new Float32Array(span.count * 6);
  for (let i = span.start; i < end; i++) {
    const q = next[pool.bone[i]]++;
    slots[q] = i;
    for (let k = 0; k < 3; k++) {
      place[q * 6 + k] = pool.position[i * 3 + k];
      place[q * 6 + 3 + k] = pool.normal[i * 3 + k];
    }
  }
  return { from, slots, place };
}

// ------------------------------------------------------------------ level of detail

// How much of a coat is drawn at so many pixels a metre: share 0 to 1.
export function shareAt(kind, pixels) {
  const [full, least] = STRANDS.full[kind];
  return clamp(pixels / full, least, 1);
}

// The strands drawn of n at a share, and what the shader needs to fade the last ones out and to widen the rest: out = [the slot where the fade
// has ended, one over its length, how much area each strand stands for, how many to draw].
export function levelAt(n, share, out) {
  if (!(n > 0) || !(share > 0)) {
    out[0] = out[1] = out[3] = 0;
    out[2] = 1;
    return out;
  }
  const length = Math.max(1, STRANDS.fade * share * n);
  const end = share * n * (1 + STRANDS.fade);
  const cut = Math.max(0, length - Math.max(0, end - n));
  const whole = end <= n ? end - length / 2 : n - (cut * cut) / (2 * length);
  out[0] = end;
  out[1] = 1 / length;
  out[2] = n / Math.max(whole, 1);
  out[3] = Math.min(n, Math.ceil(end));
  return out;
}

// ------------------------------------------------------------------ the order

// Puts the strands that can be seen in order, the farthest from the lens first, by counting them into buckets of distance: a lens that only turns
// leaves the order as it is. Nothing is allocated after it is made.
// groups: groupByBone, one for each kind; ends: the slot each kind is drawn up to; view: for every bone the lens as the bone's bind space sees it
// (eye), the least of a skin's facing that is still drawn (turn, m) and whether any of it is in the picture (seen); near, far: between them lies the
// distance of every strand. out: the slots in order. Returns how many there are.
export function createSorter(capacity) {
  const keys = new Uint16Array(capacity);
  const found = new Uint32Array(capacity);
  const starts = new Uint32Array(BUCKETS + 1);
  let n = 0;

  // the strands of one bone: slots and places from a to b
  function count(slots, place, a, b, ex, ey, ez, turn, far, scale) {
    let m = n;
    for (let i = a, j = a * 6; i < b; i++, j += 6) {
      const x = ex - place[j];
      const y = ey - place[j + 1];
      const z = ez - place[j + 2];
      if (place[j + 3] * x + place[j + 4] * y + place[j + 5] * z < turn) continue;
      let k = ((far - (x * x + y * y + z * z)) * scale) | 0;
      if (k < 0) k = 0;
      else if (k >= BUCKETS) k = BUCKETS - 1;
      keys[m] = k;
      found[m++] = slots[i];
      starts[k + 1]++;
    }
    n = m;
  }

  return function sort(groups, ends, view, out) {
    const { eye, turn, seen } = view;
    // the square of the distance sorts as the distance does
    const far = view.far * view.far;
    const scale = (BUCKETS - 1) / Math.max(far - view.near * view.near, 1e-9);
    starts.fill(0);
    n = 0;
    for (let g = 0; g < groups.length; g++) {
      const group = groups[g];
      if (!group) continue;
      const { from, slots, place } = group;
      for (let b = 0; b < seen.length; b++) {
        if (seen[b] === 0 || from[b] === from[b + 1]) continue;
        // the slots of a bone rise: the first one that is not drawn ends them
        let lo = from[b];
        let hi = from[b + 1];
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (slots[mid] < ends[g]) lo = mid + 1;
          else hi = mid;
        }
        count(slots, place, from[b], lo, eye[b * 3], eye[b * 3 + 1], eye[b * 3 + 2], turn[b], far, scale);
      }
    }
    for (let k = 1; k <= BUCKETS; k++) starts[k] += starts[k - 1];
    for (let i = 0; i < n; i++) out[starts[keys[i]]++] = found[i];
    return n;
  };
}

// ------------------------------------------------------------------ the projection in plain numbers

// What the vertex shader makes of a strand, for tests and tools. p: its middle seen from the lens (x right, y up, z ahead, m); d: its direction in
// the same axes; length, width: sigmas (m); fx, fy: focal lengths in pixels; filter: variance added (px²). out = [the variances a, b, c of the
// ellipse (px²), the share of its opacity that is left, the middle (px from the lens's axis)].
export function project(p, d, length, width, fx, fy, filter, out) {
  const iz = 1 / p[2];
  const u = p[0] * iz;
  const v = p[1] * iz;
  const jx = fx * iz;
  const jy = fy * iz;
  const ax = jx * (d[0] - u * d[2]);
  const ay = jy * (d[1] - v * d[2]);
  const w = width * width;
  const e = length * length - w;
  const a = e * ax * ax + w * jx * jx * (1 + u * u);
  const b = e * ax * ay + w * jx * jy * u * v;
  const c = e * ay * ay + w * jy * jy * (1 + v * v);
  const own = a * c - b * b;
  out[0] = a + filter;
  out[1] = b;
  out[2] = c + filter;
  out[3] = Math.sqrt(Math.max(own, 0) / (out[0] * out[2] - b * b));
  out[4] = fx * u;
  out[5] = fy * v;
  return out;
}

// ------------------------------------------------------------------ the shader

const NONE = (ATLAS.none[0] + ATLAS.pad / ATLAS.base) / 2;

const PARS = `
uniform highp usampler2D uStrands;
uniform highp usampler2D uOrder;
uniform int uCount;
uniform int uHeadRoom;
uniform vec4 uLens;
uniform float uSize;
uniform vec4 uHeadLevel;
uniform vec4 uCoatLevel;
uniform samplerCube uEnv;
uniform mat3 uEnvTurn;
uniform vec2 uEnvLook;
uniform sampler2D uDogAtlas;
uniform vec4 uFurLag[ ${REGIONS.length} ];
uniform vec3 uFurAir;
uniform vec2 uFurClock;
uniform vec4 uLids;
uniform float uMouth;
uniform vec4 uEyeAt;
uniform vec4 uBrow[ 2 ];
uniform vec4 uOver[ 2 ];
uniform float uSkull;
uniform vec3 uLidAxis;
uniform vec4 uBand[ 4 ];
uniform vec2 uLidTurn;
uniform float uFocus;
varying vec2 vStrandAt;
varying vec4 vStrand;
varying vec4 vStrandLock;
varying vec4 vStrandRun;
varying vec2 vStrandCore;
varying vec4 vPeltA;
varying vec4 vPeltB;
// vPeltA, vPeltB: where the strand lies in the picture of her coat (w), and how what it shows goes with the picture's value there and with its square
// vStrandRun: along the hair for its glints, its own number, how strong they are, in tone; vStrandCore: how much narrower its light part is, how dark beside it
// vStrandAt: a corner of the triangle in sigmas, along the hair and across it; vStrand: colour as displayed, opacity; vStrandLock: a number of its own, from
// the middle to its rim (px), how many hairs it falls into, how far they differ in tone. The last two are the same at all three corners, and not flat: some drivers rewrite the indices of a draw for a flat one.
// uEyeAt: the middle of her right eyeball in the bind space and its radius; uBrow: browOf, and how far it is up, 0 to 1; uBand: bandOf; uOver: overOf
// uFocus: how far ahead of the lens her eyes are (m)
// uLens: focal lengths (px) for her own metres, two over the picture's width and height (px); uSize: m of the scene in one of hers; uHeadLevel, uCoatLevel: levelAt of strands.js; uEnvLook: the level of
// the environment's irradiance and its strength; uLids: how far each lid is turned (eyes.js shut): her right eye's upper and lower, then her left's
vec4 strandBones;
vec4 strandShares;
vec3 strandOct( uint bits ) {
	vec2 e = vec2( float( int( bits << 24u ) >> 24 ), float( int( bits << 16u ) >> 24 ) ) / 127.0;
	vec3 n = vec3( e, 1.0 - abs( e.x ) - abs( e.y ) );
	float t = max( - n.z, 0.0 );
	n.xy += vec2( n.x >= 0.0 ? - t : t, n.y >= 0.0 ? - t : t );
	return normalize( n );
}
vec3 strandLinear( vec3 c ) { return mix( pow( c * 0.9478672986 + 0.0521327014, vec3( 2.4 ) ), c * 0.0773993808, vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) ); }
vec3 strandDisplay( vec3 c ) { return mix( pow( max( c, vec3( 0.0 ) ), vec3( 0.41666 ) ) * 1.055 - 0.055, c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) ); }
float strandHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
// two fields that run over her from tuft to tuft, 0 to 1
vec2 strandTuft( vec3 p ) {
	p *= ${f(2 * Math.PI / STRANDS.tuft[0])};
	p += 1.1 * sin( p.yzx * 0.43 + vec3( 1.3, 4.1, 2.2 ) );
	vec3 s = sin( p * 0.83 );
	vec3 t = sin( p.zxy * 1.31 + 1.4 * s.yzx );
	return clamp( 0.5 + 0.27 * vec2( s.x + t.y + s.z * t.x, s.y + t.z - t.x * s.x ), 0.0, 1.0 );
}
`;

const SHADOW_PARS = `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0
	struct DirectionalLightShadow {
		float shadowIntensity;
		float shadowBias;
		float shadowNormalBias;
		float shadowRadius;
		vec2 shadowMapSize;
	};
	uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
	uniform highp sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
	// one look at the shadow map a strand: which of the soft edge's places it takes is its own, so an edge falls apart into hairs
	float strandShadow( highp sampler2DShadow map, mat4 to, vec4 is, float bias, vec3 world, vec3 n, vec2 own ) {
		vec4 at = to * vec4( world + n * max( bias, 0.012 * uSize ), 1.0 );
		at.xyz /= at.w;
		at.z += is.y;
		if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0 ) return 1.0;
		float turn = own.y * PI2;
		return mix( 1.0, texture( map, vec3( at.xy + vec2( cos( turn ), sin( turn ) ) * ( sqrt( own.x ) * is.z / is.w ), at.z ) ), is.x );
	}
#endif
`;

// Light on one strand, a lock of hairs and not one of them: wide, weak lobes, and most of its colour from light scattered between the hairs. albedo:
// linear; n: the coat's normal; t: the strand's direction, root to tip, both seen from the lens (y up, z back); eye: to the lens; world: where it is;
// wet: its gloss, 0.25 for black fur; thick: its width in the picture (px); own: two numbers of its own.
const LIGHT = `
// what strandLight found: the light a white strand here would send back, and the sheen, which does not ask what colour it is
vec3 strandWash;
vec3 strandShine;
// how strongly the strand takes the light from all round and the sun
float strandTakes = 1.0;
vec3 strandLight( vec3 albedo, vec3 n, vec3 t, vec3 eye, vec3 world, float wet, float thick, vec2 own ) {
	vec3 worldN = transformNormalByInverseViewMatrix( n, viewMatrix );
	vec3 sky = ambientLightColor + PI * textureLod( uEnv, uEnvTurn * worldN, uEnvLook.x ).rgb * uEnvLook.y;
#if NUM_HEMI_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
		sky += getHemisphereLightIrradiance( hemisphereLights[ i ], n );
	}
	#pragma unroll_loop_end
#endif
	// she stands in her own shade: what looks down gets less light off the ground
	sky *= mix( 0.62, 1.16, smoothstep( - 1.0, 0.6, worldN.y ) );
	float lum = dot( albedo, vec3( 0.3333 ) );
	float pale = smoothstep( 0.12, 0.45, lum );
	// black, tan and white hair: how far light reaches round it, how wide its sheen is, how much one hair turns from the next
	float black = 1.0 - smoothstep( 0.03, 0.2, lum );
	vec3 kind = vec3( black, 1.0 - black - pale, pale );
	kind.y = max( kind.y, 0.0 );
	float wrap = dot( kind, vec3( 0.1, 0.3, 0.5 ) );
	float wide = mix( dot( kind, vec3( strandGloss.x, 0.24, 0.42 ) ), 0.08, smoothstep( 0.35, 0.9, wet ) );
	// a strand thinner than the pixels shines like its neighbours together, or the coat would sparkle as she moves
	float few = 1.0 - 0.8 * ( 1.0 - smoothstep( 0.7, 2.5, thick ) );
	float stray = dot( kind, vec3( 0.09, 0.11, 0.2 ) );
	wide = sqrt( wide * wide + 4.0 * stray * stray * ( 1.0 - few * few ) );
	float thin = dot( kind, vec3( 0.12, 0.2, 0.4 ) );
	// what is left of the light that went through the lock
	vec3 through = kind.x * strandInk + kind.y * vec3( 0.5, 0.4, 0.22 ) + kind.z * vec3( 0.55, 0.54, 0.52 );
	float sR = dot( t, eye );
	float cR = sqrt( max( 1.0e-4, 1.0 - sR * sR ) );
#ifdef FOG_EXP2
	// under the trees the light from all round is pink: pale hair takes it at its strength, in the tint of the leaves on the ground
	sky = mix( sky, dot( sky, vec3( 0.3333 ) ) * vec3( 1.12, 1.0, 0.78 ), pale );
#endif
	vec3 lit = vec3( 0.0 );
	vec3 shine = vec3( 0.0 );
	vec3 light;
	vec3 way;
#if NUM_DIR_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		light = directionalLights[ i ].color;
		way = directionalLights[ i ].direction;
	#if UNROLLED_LOOP_INDEX == 0 && defined( STRAND_SUN )
		light *= max( trailSunAt( world ), uTrailFloor );
	#endif
	#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS
		if ( dot( n, way ) > - 0.5 ) light *= strandShadow( directionalShadowMap[ i ], directionalShadowMatrix[ i ], vec4( directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, directionalLightShadows[ i ].shadowMapSize.x ), directionalLightShadows[ i ].shadowNormalBias, world, worldN, own );
	#endif
		strandLit( light, way, n, t, eye, wrap, wide, thin, sR, cR, wet, through, lit, shine );
	}
	#pragma unroll_loop_end
#endif
	vec3 sun = albedo * RECIPROCAL_PI * lit;
	// what the sun adds to black hair is held under a dark grey, as on the rest of her; its sheen is not
	float dark = 1.0 - smoothstep( 0.01, 0.1, lum );
	float held = mix( 1.0, min( 1.0, ${f(DARK_MOST)} / max( dot( sun, vec3( 0.3333 ) ), 1.0e-5 ) ), dark );
#ifdef FOG_EXP2
	// the grade of the woods lifts what is dark: with all of that sheen black turns grey in the sun
	shine *= mix( 1.0, 0.5, dark );
#endif
	// the sky in the hair: a hair's mirror follows the hair, not the skin
	if ( wet > 0.0 ) {
		vec3 back = eye - 2.0 * sR * t;
		float rough = mix( dot( kind, vec3( strandGloss.y, 0.7, 0.9 ) ), 0.25, smoothstep( 0.35, 0.9, wet ) );
		vec3 seen = textureLod( uEnv, uEnvTurn * transformNormalByInverseViewMatrix( back, viewMatrix ), uEnvLook.x * rough * ( 2.0 - rough ) ).rgb * uEnvLook.y;
		wet *= exp( min( 0.0, 6.0 * dot( n, back ) ) );
		seen *= mix( strandSky.x, strandSky.y, smoothstep( - 0.2, 0.9, transformNormalByInverseViewMatrix( back, viewMatrix ).y ) ) / ( 1.0 + dot( seen, vec3( 0.3333 ) ) / strandSky.z );
#ifdef FOG_EXP2
		shine += seen * ( ${f(4 * 0.07 * STRANDS.sheen[2])} * wet );
#else
		shine += seen * ( ${f(4 * 0.07 * STRANDS.sheen[1])} * wet );
#endif
	}
	strandWash = ( RECIPROCAL_PI * strandTakes ) * ( sky + lit * held );
	strandShine = shine;
	return albedo * strandWash + shine;
}
// a light as it is displayed: through the tone curve, the tint of what is black and the fog
vec3 strandSeen( vec3 light, float dark, vec3 view ) {
	vec3 raw = dogOpen( light );
	vec4 strandPaint = vec4( strandDisplay( dogTint( raw, strandTone( raw ), dark ) ), 1.0 );
#ifdef USE_FOG
	vFogDepth = - view.z;
	#ifdef FOG_EXP2
	vTrailFog = view;
	#endif
	STRAND_FOG
#endif
	return strandPaint.rgb;
}
`;

// One light: what it lights of the lock (lit, as a share of a wall that faces it) and what it adds as sheen and from behind (shine).
const LIT = `
// the light that comes through black hair: neutral on her head, a little warm in the closer coat of her body
vec3 strandInk = vec3( 0.0145, 0.014, 0.0137 );
// the sheen on black hair: how wide that of a light is, how rough the mirror of the sky, how much of the first there is
vec3 strandGloss = vec3( 0.15, 0.45, 1.0 );
// how much of the lamps about her stands in it from the side and from above, and where the brightest of them is held
vec3 strandSky = vec3( 1.0, 1.0, 1.0e4 );
void strandLit( vec3 light, vec3 way, vec3 n, vec3 t, vec3 eye, float wrap, float wide, float thin, float sR, float cR, float wet, vec3 through, inout vec3 lit, inout vec3 shine ) {
	float facing = dot( n, way );
	// the coat between the strand and a light that comes from behind it
	float free = exp( min( 0.0, 9.0 * facing ) );
	if ( free < 0.01 ) return;
	float sI = dot( t, way );
	float cI = sqrt( max( 1.0e-4, 1.0 - sI * sI ) );
	float toward = dot( way, eye );
	float round = clamp( ( toward - sI * sR ) / ( cI * cR ), - 1.0, 1.0 );
	float least = ( 1.0 + wrap ) * ( 1.0 + wrap );
	lit += light * ( free * ( 0.67 * max( 0.0, facing + wrap ) / least + 0.21 * cI ) / ( 0.67 * ( 1.0 + wrap ) / least + 0.21 ) );
	float x = ( sI + sR + 0.055 ) / wide;
	float edge = 1.0 - sqrt( max( 0.0, 0.5 + 0.5 * toward ) );
	float edge2 = edge * edge;
	float mirror = ( 0.055 + 0.945 * edge2 * edge2 * edge ) * 0.25 * sqrt( 0.5 + 0.5 * round ) * exp( - 0.5 * x * x ) / ( wide * 2.5066 );
	x = ( sI + sR - 0.028 ) / thin;
	float behind = exp( - 0.5 * x * x - 3.65 * round - 3.98 ) / ( thin * 2.5066 );
	shine += light * ( cI * free ) * ( vec3( mirror * wet * strandGloss.z * ${f(4 * STRANDS.sheen[0])} ) + through * behind );
}
`;

// The colour of a strand of her body: the coat's atlas at its root, as the skin under it wears it; until that is there, the painted coat's.
const COLOUR = `
vec3 strandCoat( vec3 tone, vec2 uv ) {
	vec4 baked = textureLod( uDogAtlas, uv, log2( float( textureSize( uDogAtlas, 0 ).x ) ) - ${f(Math.log2(ATLAS.base) - 1)} );
	// no hair of hers is blue: a cool cast in the baked coat is light
	baked.rgb = min( baked.rgb, baked.r * vec3( 1.0, 1.02, 1.0 ) );
	float has = step( 1.5, float( textureSize( uDogAtlas, 0 ).x ) ) * step( ${f(NONE)}, max( uv.x, uv.y ) );
	vec3 c = mix( tone, baked.rgb, has );
	float lum = dot( c, vec3( 0.3333 ) );
	float hue = ( max3( c ) - min( c.r, min( c.g, c.b ) ) ) / max( lum, 1.0e-3 );
	// a grey on black hair is light that lay on it when it was seen
	float ink = 1.0 - smoothstep( 0.02, 0.08, dot( tone, vec3( 0.3333 ) ) );
	c = mix( c, ${v3(FUR.black)}, ( 1.0 - smoothstep( mix( 0.1, 0.3, ink ), mix( 0.34, 0.6, ink ), lum ) ) * ( 1.0 - smoothstep( 0.35, 0.8, hue ) ) );
	c *= mix( vec3( 1.0 ), ${v3(FUR.white)}, smoothstep( 0.2, 0.6, lum ) );
	return max( c, vec3( 0.004 ) );
}
`;

const MAIN = `
void main() {
	int slot = gl_InstanceID * ${BATCH} + int( position.z );
	// what is not drawn folds to a point outside the picture
	gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
	vStrandAt = vec2( 0.0 );
	vStrand = vec4( 0.0 );
	vStrandLock = vec4( 0.0 );
	vStrandRun = vec4( 0.0 );
	vStrandCore = vec2( 0.0 );
	vPeltA = vPeltB = vec4( 0.0 );
	if ( slot >= uCount ) return;
	int id = int( texelFetch( uOrder, ivec2( ( slot >> 2 ) & ${ACROSS - 1}, slot >> ${2 + Math.log2(ACROSS)} ), 0 )[ slot & 3 ] );
	ivec2 at = ivec2( ( id & ${ACROSS - 1} ) << 1, id >> ${Math.log2(ACROSS)} );
	uvec4 A = texelFetch( uStrands, at, 0 );
	uvec4 B = texelFetch( uStrands, at + ivec2( 1, 0 ), 0 );
	bool coat = ( B.w & ${COAT}u ) != 0u;
	bool head = id < uHeadRoom;
	float opacity = float( A.w >> 24u ) / 255.0;
	vec4 level = head ? uHeadLevel : uCoatLevel;
	float grow = pow( level.z, ${f(STRANDS.grow)} );
	opacity = 1.0 - pow( 1.0 - opacity, level.z / grow );
	opacity *= clamp( ( level.x - float( head ? id : id - uHeadRoom ) ) * level.y, 0.0, 1.0 );
	if ( opacity < 0.004 ) return;
	vec3 bind = vec3( float( A.x & 65535u ), float( A.x >> 16u ), float( A.y & 65535u ) ) * ${f(SPAN / 65535)} - ${f(SPAN / 2)};
	float len = ${f(LEN[0])} * exp( float( ( A.y >> 16u ) & 255u ) * ${f(Math.log(LEN[1]) / 255)} );
	float wid = ${f(WID[0])} * exp( float( A.y >> 24u ) * ${f(Math.log(WID[1]) / 255)} );
	vec3 d = strandOct( A.z );
	vec3 n = strandOct( A.z >> 16u );
	vec3 tone = strandLinear( vec3( float( A.w & 255u ), float( ( A.w >> 8u ) & 255u ), float( ( A.w >> 16u ) & 255u ) ) / 255.0 );
	vec2 own = vec2( strandHash( float( id & 4095 ) + 0.5 ), strandHash( float( id >> 3 ) + 7.25 ) );
	vec3 p = bind;
	vec3 lies;
	float whole = 1.0; // shows as hairs when it is wide
	vec2 tuft = vec2( 0.5 );
	float nearer = ${f(STRANDS.nearer)} * uSize;
	if ( ! coat ) {
		vec4 more = vec4( float( int( B.z << 24u ) >> 24 ), float( int( B.z << 16u ) >> 24 ), float( int( B.z << 8u ) >> 24 ), float( int( B.z ) >> 24 ) ) / 127.0;
		vec3 flip = vec3( 1.0, 1.0, p.z < 0.0 ? - 1.0 : 1.0 );
		vec3 q = p * flip - uEyeAt.xyz;
		if ( dot( q, q ) < uEyeAt.w * uEyeAt.w ) nearer = 0.0;
		// a lid turns about the line through the eye's middle from its inner to its outer corner: the upper one down, the lower one up
		vec2 shut = ( p.z < 0.0 ? uLids.zw : uLids.xy ) * uLidTurn;
		float lid = more.w * ( more.w > 0.0 ? shut.x : shut.y );
		// the rim of a lid was fitted as one edge
		whole = 1.0 - smoothstep( 0.35, 0.8, abs( more.w ) );
		if ( ( B.w & ${ONE}u ) == 0u ) {
			tuft = strandTuft( bind );
			float turn = ( ${f(2 * STRANDS.stray[0])} * ( tuft.y - 0.5 ) + ${f(2 * STRANDS.stray[1])} * ( own.x - 0.5 ) ) * ( 1.0 - smoothstep( 0.0, 0.3, abs( more.w ) ) ) * smoothstep( 1.2, 1.9, length( q ) / uEyeAt.w );
			d = normalize( d + cross( n, d ) * turn );
		}
		lies = d;
		if ( lid != 0.0 ) {
			float cs = cos( lid );
			float sn = - sin( lid );
			p = ( uEyeAt.xyz + q * cs + cross( uLidAxis, q ) * sn + uLidAxis * ( dot( uLidAxis, q ) * ( 1.0 - cs ) ) ) * flip;
			q = d * flip;
			d = ( q * cs + cross( uLidAxis, q ) * sn + uLidAxis * ( dot( uLidAxis, q ) * ( 1.0 - cs ) ) ) * flip;
			q = n * flip;
			n = ( q * cs + cross( uLidAxis, q ) * sn + uLidAxis * ( dot( uLidAxis, q ) * ( 1.0 - cs ) ) ) * flip;
		}
		q = bind * flip - uBrow[ 0 ].xyz;
		p += uBrow[ 1 ].xyz * flip * ( uBrow[ 1 ].w * exp( - dot( q, q ) * uBrow[ 0 ].w ) );
		p += more.xyz * ( ${f(0.5 * HEAD.unit)} * uMouth );
	}
	strandBones = vec4( float( B.x & 255u ), float( ( B.x >> 8u ) & 255u ), float( ( B.x >> 16u ) & 255u ), float( B.x >> 24u ) );
	strandShares = vec4( float( B.y & 255u ), float( ( B.y >> 8u ) & 255u ), float( ( B.y >> 16u ) & 255u ), 0.0 ) / 255.0;
	strandShares.w = max( 0.0, 1.0 - strandShares.x - strandShares.y - strandShares.z );
	if ( strandShares.w < 0.006 ) strandShares.w = 0.0;
	mat4 skin = getBoneMatrix( strandBones.x ) * strandShares.x;
	if ( strandShares.y > 0.0 ) skin += getBoneMatrix( strandBones.y ) * strandShares.y;
	if ( strandShares.z > 0.0 ) skin += getBoneMatrix( strandBones.z ) * strandShares.z;
	if ( strandShares.w > 0.0 ) skin += getBoneMatrix( strandBones.w ) * strandShares.w;
	skin = bindMatrixInverse * skin * bindMatrix;
	p = ( skin * vec4( p, 1.0 ) ).xyz;
	d = normalize( ( skin * vec4( d, 0.0 ) ).xyz );
	n = normalize( ( skin * vec4( n, 0.0 ) ).xyz );
	if ( coat ) {
		p = dogFlesh( p, bind, n );
		n = normalize( mix( n, dogLie, dogLaid ) );
	}
	// the lean of the region's spring and the ripple the air runs along her, as fur.js makes them: a tip goes farther than a root
	vec2 sway = vec2( float( ( B.w >> 8u ) & 255u ) * ${f(0.02 / 255)}, float( ( B.w >> 16u ) & 255u ) * ${f(2 / 255)} );
	if ( sway.y > 0.0 ) {
		vec4 lag = uFurLag[ int( B.w & 15u ) ];
		// one field that runs along her, the same for neighbours: with a phase of its own for each strand the coat would tremble
		float phase = ${f(FUR.ripple.k)} * dot( bind, uFurAir );
		float ripple = sin( phase - ${f(FUR.ripple.w)} * uFurClock.x ) + ${f(FUR.ripple.gain)} * sin( ${f(FUR.ripple.k2)} * phase - ${f(FUR.ripple.w2)} * uFurClock.x );
		vec3 push = lag.xyz + uFurAir * ( uFurClock.y * ripple );
		// never back into the skin it grows from
		push -= n * min( 0.0, dot( push, n ) );
		p += push * sway.x;
		d = normalize( d + push * sway.y );
	}
	// The collar goes with the neck alone, the hair by it with the chest and the head too: whatever the pose, hair from under the band begins at its
	// lower edge and hair from over it ends on it. In the band's frame: how high, and out from the neck
	if ( ( B.w & ${UNDER | OVER}u ) != 0u ) {
		mat4 neck = bindMatrixInverse * getBoneMatrix( uBand[ 0 ].w ) * bindMatrix;
		mat3 turn = mat3( neck );
		vec3 q = ( p - neck[ 3 ].xyz ) * turn - uBand[ 0 ].xyz;
		vec3 up = uBand[ 1 ].xyz;
		float high = dot( q, up );
		float tall = 1.8 * len * abs( dot( d * turn, up ) );
		if ( ( B.w & ${UNDER}u ) != 0u ) {
			float miss = max( 0.0, high + tall + uBand[ 2 ].y );
			p -= turn * up * miss;
			opacity *= 1.0 - smoothstep( 0.012, 0.024, miss );
		} else {
			float miss = max( 0.0, uBand[ 1 ].w - uBand[ 2 ].x - high + tall );
			p += turn * up * miss;
			opacity *= 1.0 - smoothstep( 0.012, 0.03, miss );
			// an end that comes down on the band lies on its face, not behind it, and the strand is drawn at the depth of that end
			high += miss - tall;
			float on = smoothstep( uBand[ 1 ].w + 0.004, uBand[ 1 ].w, high );
			if ( on > 0.0 ) {
				float way = dot( d * turn, up ) > 0.0 ? - 1.8 * len : 1.8 * len;
				vec3 end = q + up * miss + d * turn * way;
				vec2 out2 = vec2( dot( end, uBand[ 3 ].xyz ), end.z );
				float in2 = 1.02 / max( 0.4, length( out2 / ( vec2( uBand[ 2 ].z, uBand[ 2 ].w ) - uBand[ 3 ].w * min( high, uBand[ 1 ].w ) ) ) ) - 1.0;
				vec3 lift = turn * ( uBand[ 3 ].xyz * out2.x + vec3( 0.0, 0.0, out2.y ) ) * ( 0.5 * on * max( 0.0, in2 ) );
				p += lift;
				vec3 half2 = d * way + lift;
				nearer += on * max( 0.0, dot( vec3( modelViewMatrix[ 0 ].z, modelViewMatrix[ 1 ].z, modelViewMatrix[ 2 ].z ), half2 ) );
				d = normalize( half2 ) * sign( way );
			}
		}
	}
	vec3 view = ( modelViewMatrix * vec4( p, 1.0 ) ).xyz;
	float ahead = - view.z;
	if ( ahead < 0.02 ) return;
	vec3 along = normalize( ( modelViewMatrix * vec4( d, 0.0 ) ).xyz );
	vec3 normalAt = normalize( ( modelViewMatrix * vec4( n, 0.0 ) ).xyz );
	bool wisp = coat && ( B.w & ${ONE}u ) != 0u;
	if ( wisp ) {
		float fine = 1.0 - smoothstep( ${f(STRANDS.wisp.hairs[0])}, ${f(STRANDS.wisp.hairs[1])}, 2.83 * wid * grow * uLens.y / ahead );
		view -= along * ( len * ${f(STRANDS.wisp.whole[0])} * fine );
		ahead = - view.z;
		len *= 1.0 - ${f(STRANDS.wisp.whole[1])} * fine;
	}
	// fewer strands stand for all of them: each grows, first across until it is round
	float across = min( grow, len / wid );
	wid *= across;
	across = sqrt( grow / across );
	wid *= across;
	len *= across;
	// the ellipse the Gaussian makes in the picture (px²), then the pixel's own filter
	vec2 uv = view.xy / ahead;
	vec2 j = uLens.xy / ahead;
	vec2 ax = j * ( along.xy + uv * along.z );
	float w2 = wid * wid;
	float e = len * len - w2;
	float a = e * ax.x * ax.x + w2 * j.x * j.x * ( 1.0 + uv.x * uv.x );
	float b = e * ax.x * ax.y + w2 * j.x * j.y * uv.x * uv.y;
	float c = e * ax.y * ax.y + w2 * j.y * j.y * ( 1.0 + uv.y * uv.y );
	float ownArea = a * c - b * b;
	a += ${f(STRANDS.filter)};
	c += ${f(STRANDS.filter)};
	float blur = min( max( abs( ahead - uFocus ) - ${f(STRANDS.lens[1])}, 0.0 ) / ahead * ${f(STRANDS.lens[0])}, ${f(STRANDS.lens[2])} );
	vec2 soft = coat || ( B.w & ${ONE}u ) == 0u ? j * sqrt( ${f(STRANDS.soft ** 2)} + blur * blur ) : vec2( 0.0 );
	a += soft.x * soft.x;
	c += soft.y * soft.y;
	float filtered = ${f(STRANDS.filter)} + 0.5 * dot( soft, soft );
	float area = a * c - b * b;
	opacity *= sqrt( max( ownArea, 0.0 ) / area );
	float reach = min( ${f(STRANDS.reach)}, sqrt( 2.0 * log( max( opacity * 510.0, 1.0 ) ) ) );
	if ( reach < 0.1 ) return;
	float mid = 0.5 * ( a + c );
	float most = mid + length( vec2( 0.5 * ( a - c ), b ) );
	vec2 way = abs( b ) > 1.0e-5 * most ? normalize( vec2( b, most - a ) ) : ( a >= c ? vec2( 1.0, 0.0 ) : vec2( 0.0, 1.0 ) );
	// from its root to its tip
	if ( dot( way, ax ) < 0.0 ) way = - way;
	float thick = sqrt( area / most );
	vec2 q = position.xy * reach;
	vec2 off = way * ( q.x * sqrt( most ) ) + vec2( - way.y, way.x ) * ( q.y * thick );
	vec4 clip = projectionMatrix * vec4( view, 1.0 );
	// the whole triangle lies at the depth of the strand's middle, brought a little toward the lens
	// hair seen edge on is not pulled forward: it would show through the lips
	vec4 front = projectionMatrix * vec4( view.xy, view.z + nearer * smoothstep( 0.0, 0.3, dot( normalAt, normalize( - view ) ) ), 1.0 );
	gl_Position = vec4( clip.xy + off * uLens.zw * clip.w, front.z / front.w * clip.w, clip.w );
	vStrandAt = q;
	vec3 colour = coat ? strandCoat( tone, vec2( float( B.z & 65535u ), float( B.z >> 16u ) ) / 65535.0 ) : tone;
	colour *= float( B.y >> 24u ) / 128.0;
	if ( coat && ! wisp && uOver[ 0 ].w > 0.0 && ( B.w & 15u ) == ${REGIONS.indexOf('neck')}u ) {
		mat4 skull = bindMatrixInverse * getBoneMatrix( uSkull ) * bindMatrix;
		float hides = 0.0;
		for ( int i = 0; i < 2; i ++ ) {
			vec3 to = ( skull * vec4( uOver[ i ].xyz, 1.0 ) ).xyz - p;
			float far = max( length( to ), uOver[ i ].w );
			float share = uOver[ i ].w / far;
			// light comes from above more than from the ground
			hides += share * share * max( 0.0, dot( normalize( n + vec3( 0.0, 0.7, 0.0 ) ), to ) / far );
		}
		// her throat lies under it, her nape behind it in the open
		hides = min( ${f(STRANDS.over[1])}, ${f(STRANDS.over[0])} * hides ) * ( 1.0 - smoothstep( 0.0, 0.45, n.y ) );
		// what light is left has been through pale hair
		colour *= ( 1.0 - hides ) * mix( vec3( 1.0 ), vec3( 1.05, 0.985, 0.95 ), hides );
	}
	float apart = coat ? 1.0 : mix( ${f(STRANDS.tuft[1])}, ${f(STRANDS.tuft[2])}, smoothstep( 0.2, 0.9, tuft.x ) );
	float worn = 0.0; // how far she wears the picture of her coat here
	float vary = 1.0;
	float catches = 1.0; // how much of its sheen this hair gives back
	vec3 pelt;
	vec3 lipShade = vec3( 1.0 ); // what the lips over it leave of the light on her chin
	if ( head && ( B.w & ${ONE}u ) == 0u ) {
		float jaw = dot( strandShares, vec4( equal( strandBones, vec4( uPeltJaw ) ) ) );
		// an ear hangs over the cheek and has the same place in the picture: only what goes with skull and jaw wears it
		float mine = jaw + dot( strandShares, vec4( equal( strandBones, vec4( uSkull ) ) ) );
		if ( mine < 0.5 ) {
			float fine = smoothstep( ${f(STRANDS.glossy[1])}, ${f(STRANDS.glossy[2])}, wid * j.y );
			float one = strandHash( float( id & 4095 ) + 2.31 );
			colour *= exp( ${f(STRANDS.glossy[0])} * fine * ( one - 0.5 ) );
			one *= one;
			catches = mix( 1.0, mix( ${f(STRANDS.catch[0])}, ${f(STRANDS.catch[1])}, one * one ), fine );
		}
		vec3 from = peltFrom( bind, jaw );
		float shut = 1.0 - smoothstep( ${f(STRANDS.chin.shut[0])}, ${f(STRANDS.chin.shut[1])}, uMouth );
		if ( shut > 0.0 || jaw > 0.5 ) {
			vec3 place = vec3( peltBack( from.xy ), from.z ) * ${f(1 / HEAD.unit)};
			float out1 = abs( place.z );
			float below = ${f(STRANDS.chin.line[0])} - ( ${f(STRANDS.chin.line[1])} + ${f(STRANDS.chin.line[2])} * out1 ) * out1 - place.y;
			// the same wave parts that hair in the file as she opens her mouth
			float hang = jaw * ( 1.0 - shut ) * ( 1.0 - smoothstep( ${f(STRANDS.tufts.down[0])}, ${f(STRANDS.tufts.down[1])}, below ) ) * ( 1.0 - smoothstep( ${f(STRANDS.tufts.side[0])}, ${f(STRANDS.tufts.side[1])}, out1 ) ) * smoothstep( 0.2, 0.4, place.x );
			float gap = 0.5 + 0.5 * sin( ${f(2 * Math.PI / STRANDS.tufts.each)} * place.z + 2.1 * sin( 23.0 * place.z ) );
			shut *= smoothstep( ${f(STRANDS.chin.fore[0])}, ${f(STRANDS.chin.fore[1])}, place.x );
			float keeps = mix( ${f(STRANDS.chin.keeps[0])}, ${f(STRANDS.chin.keeps[1])}, smoothstep( ${f(STRANDS.chin.side[0])}, ${f(STRANDS.chin.side[1])}, out1 ) );
			float foot = smoothstep( ${f(STRANDS.chin.deep[0])}, ${f(STRANDS.chin.deep[1])}, below );
			lipShade = mix( vec3( 1.0 ), mix( keeps, ${f(STRANDS.chin.keeps[2])}, foot ) * mix( vec3( 1.0 ), ${v3(STRANDS.chin.tint)}, 0.4 + 0.6 * foot ), jaw * shut );
			float side = smoothstep( ${f(STRANDS.hush.out[0])}, ${f(STRANDS.hush.out[1])}, out1 ) * ( 1.0 - smoothstep( ${f(STRANDS.hush.out[2])}, ${f(STRANDS.hush.out[3])}, out1 ) );
			float off = ( place.y - ${f(STRANDS.hush.at[0])} + ${f(STRANDS.hush.at[1])} * max( 0.0, out1 - 0.20 ) ) / ${f(STRANDS.hush.wide)};
			lipShade *= 1.0 - ${f(STRANDS.hush.dark)} * exp( - off * off ) * side * shut;
			lipShade *= mix( 1.0, mix( ${f(STRANDS.tufts.dark)}, 1.0, smoothstep( 0.35, 0.75, 1.0 - gap + 0.7 * smoothstep( 0.02, ${f(STRANDS.tufts.down[1])}, below ) ) ), hang );
		}
		vec2 mid2 = peltLie( from );
		vec4 mean = textureLod( uPelt, mid2, max( 0.0, log2( float( textureSize( uPelt, 0 ).x ) ) - 7.5 ) );
		worn = mean.a * smoothstep( 0.9, 1.0, mine );
		if ( worn > 0.0 ) {
			pelt = mean.rgb;
			vary = exp( ${f(PELT.vary)} * apart * ( strandHash( float( id & 4095 ) + 0.71 ) - 0.5 ) );
			colour = mix( colour, peltSends( pelt ) * vary, worn );
			// The strand is a window: every point of it shows what the picture has where the line of sight meets the outermost hair. The strand's own
			// axes, as they stood at rest and as they are seen, bring the sight back into the rest pose
			vec3 to = lies;
			vec3 face = strandOct( A.z >> 16u );
			vec3 side = normalize( cross( to, face ) + vec3( 1.0e-5, 0.0, 0.0 ) );
			vec3 seenSide = normalize( cross( along, normalAt ) + vec3( 1.0e-5, 0.0, 0.0 ) );
			mat3 rest = mat3( to, side, cross( side, to ) ) * transpose( mat3( along, seenSide, cross( seenSide, along ) ) );
			vec3 eye = peltTurn( rest * normalize( - view ), jaw );
			face = peltTurn( face, jaw );
			eye /= max( dot( eye, face ), ${f(PELT.deep.flat)} );
			from -= eye * peltHigh( from, mid2, face );
			mid2 = peltLie( from );
			// a sigma along the strand and across it, as they lie on that hair
			vec3 run = peltTurn( rest * vec3( way / j, 0.0 ), jaw ) * sqrt( most );
			run -= eye * dot( run, face );
			vec3 over = peltTurn( rest * vec3( - way.y / j.x, way.x / j.y, 0.0 ), jaw ) * thick;
			over -= eye * dot( over, face );
			mid2 += ( peltLie( from + 1.5 * run ) - peltLie( from - 1.5 * run ) ) * ( q.x / 3.0 ) + ( peltLie( from + 1.5 * over ) - peltLie( from - 1.5 * over ) ) * ( q.y / 3.0 );
			vPeltA.w = mid2.x;
			vPeltB.w = mid2.y;
		}
	}
	float rim = 2.83 * thick * whole;
	float lum = dot( colour, vec3( 0.3333 ) );
	vec3 dim = vec3( 1.0 );
	if ( ! coat ) {
		// the hair of her cheeks is black at its base and tan further out: seen from ahead, along it or where the cheek turns away, the black shows
		vec3 back = normalize( - view );
		vec3 c = ( bind * vec3( 1.0, 1.0, bind.z < 0.0 ? - 1.0 : 1.0 ) - uEyeAt.xyz ) * ${f(1 / HEAD.unit)};
		float cheek = smoothstep( - 0.07, 0.03, c.z ) * ( 1.0 - smoothstep( 0.48, 0.62, c.z ) ) * ( 1.0 - smoothstep( 0.22, 0.36, c.x ) ) * smoothstep( - 0.65, - 0.35, c.x ) * ( 1.0 - smoothstep( - 0.14, - 0.02, c.y ) );
		dim = mix( vec3( 1.0 ), ${v3(STRANDS.tan)}, cheek * smoothstep( 0.02, 0.08, lum ) );
		// her left cheek is cream: what is pale to the root has no black to show
		dim *= 1.0 - cheek * smoothstep( 0.015, 0.05, lum ) * ( 1.0 - 0.85 * smoothstep( 0.15, 0.32, lum ) ) * max( mix( ${f(STRANDS.cheek[0])}, ${f(PELT.cheek)}, worn ) * ( 1.0 - smoothstep( ${f(STRANDS.cheek[1])}, ${f(STRANDS.cheek[2])}, dot( along, back ) ) ), ${f(STRANDS.cheek[3])} * ( 1.0 - smoothstep( 0.2, 0.5, dot( normalAt, back ) ) ) );
		float brows = smoothstep( 0.08, 0.16, c.y ) * ( 1.0 - smoothstep( 0.46, 0.60, c.y ) ) * smoothstep( - 0.44, - 0.36, c.z ) * ( 1.0 - smoothstep( 0.26, 0.38, c.z ) ) * ( 1.0 - smoothstep( 0.20, 0.34, c.x ) );
		dim *= 1.0 - ${f(STRANDS.high[2])} * brows * smoothstep( ${f(STRANDS.high[0])}, ${f(STRANDS.high[1])}, dot( viewMatrix[ 1 ].xyz, back ) );
		dim *= lipShade;
		colour *= dim;
	}
	// what her coat's picture shows need not be made up: where she wears it one hair differs less from the next
	float plain = ( 1.0 - ${f(1 - PELT.hairs)} * worn * ( 1.0 - ${f(STRANDS.tuft[3])} * smoothstep( 0.2, 0.55, lum ) ) ) * apart;
	// in hairs: how many a sigma of its length holds, where they begin, how much of them there is to see
	float runs = coat || ( B.w & ${ONE}u ) != 0u ? 0.0 : whole * smoothstep( ${f(STRANDS.run[1])}, ${f(STRANDS.run[2])}, sqrt( most ) * ${f(STRANDS.run[0])} / len );
	vStrandRun = vec4( len * ${f(1 / STRANDS.run[0])}, 31.0 * own.y, runs, plain * runs * mix( mix( ${f(STRANDS.tones[0])}, ${f(STRANDS.tones[1])}, smoothstep( 0.02, 0.1, lum ) ), ${f(STRANDS.tones[2])}, smoothstep( 0.1, 0.42, lum ) ) );
	// white hair of her body is silk: its hairs show but faintly
	if ( wisp ) vStrandRun.z = - 1.0;
	vStrandLock = vec4( own.x, wisp ? ${f(STRANDS.hairs[0])} + ( rim - ${f(STRANDS.wisp.hairs[0])} ) * ${f((STRANDS.hairs[1] - STRANDS.hairs[0]) / (STRANDS.wisp.hairs[1] - STRANDS.wisp.hairs[0]))} : min( rim, coat ? ${f(STRANDS.silk)} : 1.0e4 ), clamp( min( wid * ${f(5.66 / STRANDS.hair[0])}, rim * ${f(2 / STRANDS.hair[1])} ), ${f(STRANDS.hair[2])}, ${f(STRANDS.hair[3])} ),
		plain * mix( mix( wisp ? ${f(STRANDS.wisp.tone)} : ${f(STRANDS.mixed[0])}, ${f(STRANDS.mixed[1])}, smoothstep( 0.02, 0.1, lum ) ), ${f(STRANDS.mixed[2])}, smoothstep( 0.1, 0.42, lum ) ) );
	vec3 world = ( modelMatrix * vec4( p, 1.0 ) ).xyz;
	if ( coat ) {
		strandInk = vec3( 0.02, 0.018, 0.015 ) * min( 1.0, float( B.y >> 24u ) / 128.0 );
		strandGloss = vec3( 0.3, 0.36, 0.4 );
#ifdef FOG_EXP2
		// the sky of the woods is pale all over: more of it from above would lie on her back in grey patches
		strandSky = vec3( 0.8, 0.9, 4.0 );
#else
		strandSky = vec3( 0.25, 2.3, 3.5 );
#endif
	} else {
		// in her tan the dark hairs are brown
		strandInk = mix( strandInk, vec3( 0.03, 0.018, 0.009 ), smoothstep( 1.12, 1.5, tone.r / max( tone.b, 1.0e-4 ) ) );
	}
	float ink = 1.0 - smoothstep( ${f(STRANDS.black[0])}, ${f(STRANDS.black[1])}, lum );
	// the sheen of black hair lies over its lock: which way each hair leans off the skin does not show in it
	vec3 lie = coat ? along : normalize( along - normalAt * ( dot( along, normalAt ) * ( 1.0 - smoothstep( 0.03, 0.2, lum ) ) ) );
#ifdef FOG_EXP2
	// her head was fitted to the light of a room: under the trees its pale and tan hair would be darker than the coat beside it
	if ( ! coat ) strandTakes = mix( 1.0, ${f(STRANDS.woods)}, smoothstep( 0.01, 0.04, dot( colour, vec3( 0.3333 ) ) ) );
#endif
	vStrand = vec4( strandSeen( strandLight( colour, normalAt, lie, normalize( - view ), world, float( B.w >> 24u ) / 255.0 * ( coat ? 1.0 : mix( ${f(STRANDS.gleam[0])}, ${f(STRANDS.gleam[1])}, tuft.y * tuft.y ) * catches ), 2.0 * thick, own ), ink, view ), opacity );
	// the hairs of pale hair lie in each other's shade: a little of it stays where they are too fine to be seen
	if ( coat && ! wisp ) vStrand.rgb *= 1.0 - ${f(STRANDS.dim)} * ( 1.0 - smoothstep( ${f(STRANDS.hairs[0])}, ${f(STRANDS.silk)}, vStrandLock.y ) );
	if ( worn > 0.0 ) {
		// every fragment asks the picture for itself: here is what its values come to in this light
		mat3 shown;
		for ( int i = 0; i < 3; i ++ ) {
			vec3 sends = PELT_SENDS[ i ] * vary * dim;
#ifdef FOG_EXP2
			// its pale hairs take the light of the woods as the strands' own do, whatever the colour of the strand that shows them
			sends *= mix( 1.0, ${f(STRANDS.woods)}, smoothstep( 0.01, 0.04, dot( sends, vec3( 0.3333 ) ) ) ) / strandTakes;
#endif
			shown[ i ] = strandSeen( strandWash * sends + strandShine, ink, view );
		}
		shown = peltShown( shown );
		vStrand.rgb = mix( vStrand.rgb, shown[ 0 ], worn );
		vPeltA.rgb = shown[ 1 ] * worn;
		vPeltB.rgb = shown[ 2 ] * worn;
	}
	// the light part of a hair goes through the pixel's filter by itself, so that from far off its mean tone stays
	float bare = max( ownArea, 0.0 ) / max( most - filtered, 1.0e-6 ), core = bare * ${f(STRANDS.core[0] ** 2)} + filtered;
	float shade = min( 0.8, coat || ( B.w & ${ONE}u ) != 0u ? 0.0 : mix( ${f(STRANDS.core[1])}, ${f(STRANDS.core[2])}, smoothstep( 0.25, 0.75, dot( vStrand.rgb + pelt * ( vPeltA.rgb + pelt * vPeltB.rgb ), vec3( 0.3333 ) ) ) ) * plain * whole * ( 0.4 + 0.6 * strandHash( float( id & 4095 ) + 0.37 ) ) * ( ( B.w & 15u ) > 0u ? ${f(STRANDS.core[3])} : 1.0 ) );
	vStrandCore = vec2( thick * thick / core - 1.0, shade );
	float lift = 1.0 / ( 1.0 - shade * ${f(1 - STRANDS.core[0])} );
	vStrand.rgb *= lift;
	vPeltA.rgb *= lift;
	vPeltB.rgb *= lift;
}
`;

// The Gaussian. Where a strand is wide in the picture it falls into hairs, closer together at the tip, each round and with its own width and tone; what it
// covers and its mean tone stay as they were.
const FRAGMENT = `
varying vec2 vStrandAt;
varying vec4 vStrand;
varying vec4 vStrandLock;
varying vec4 vStrandRun;
varying vec2 vStrandCore;
varying vec4 vPeltA;
varying vec4 vPeltB;
uniform sampler2D uPelt;
void main() {
	// what the picture of her coat has here; a strand that does not wear it takes nothing of it
	vec3 pelt = texture2D( uPelt, vec2( vPeltA.w, vPeltB.w ) ).rgb;
	vec3 base = vStrand.rgb + pelt * ( vPeltA.rgb + pelt * vPeltB.rgb );
	vec2 on = vStrandAt;
	float q = dot( on, on );
	float each = 1.0;
	float thin = 1.0;
	if ( vStrandRun.z > 0.0 ) {
		// one hair after another down the strand: each a little beside it, a little turned and of its own tone
		float x = on.x * vStrandRun.x + vStrandRun.y;
		float hair = floor( x );
		vec3 r = fract( sin( hair * vec3( 12.9898, 39.3468, 73.156 ) + vStrandRun.y * vec3( 78.233, 11.135, 27.417 ) ) * 437.5453 );
		x -= hair;
		on.y += vStrandRun.z * ( ${f(STRANDS.ruffle[0])} * ( r.x - 0.5 ) + ${f(STRANDS.ruffle[1])} * ( r.y - 0.5 ) * ( x - 0.5 ) );
		each = 1.0 + vStrandRun.w * ( 3.0 * r.z * r.z - 1.0 );
		// it comes out from under the one before and ends in a point, where the next one's tone is not seen to begin
		thin = mix( 1.0, 1.32 * smoothstep( - 0.04, 0.28, x ) * ( 1.0 - smoothstep( 0.62, 1.04, x ) ), 0.9 * vStrandRun.z );
	}
	float cover = thin * exp( - 0.5 * dot( on, on ) );
	float light = ${f(STRANDS.core[0])} * sqrt( 1.0 + vStrandCore.x ) * exp( - 0.5 * on.y * on.y * vStrandCore.x );
	vec3 colour = min( base * each * mix( 1.0, light, vStrandCore.y ), vec3( 1.0 ) );
	if ( vStrandLock.y > ${f(STRANDS.hairs[0])} ) {
		float show = smoothstep( ${f(STRANDS.hairs[0])}, ${f(STRANDS.hairs[1])}, vStrandLock.y );
		vec2 at = on * 0.3535;
		bool wisp = vStrandRun.z < 0.0;
		float x = ( at.y + ( wisp ? ${f(STRANDS.wisp.bend)} : 0.1 ) * sin( 2.5 * at.x + 40.0 * vStrandLock.x ) ) / ( 1.0 - 0.3 * at.x ) * 0.5 * vStrandLock.z + 17.0 * vStrandLock.x + 8.0;
		float hair = floor( x );
		float size = fract( sin( hair * 12.9898 + vStrandLock.x * 78.233 ) * 437.5453 );
		float tone = fract( sin( hair * 39.3468 + vStrandLock.x * 11.135 ) * 437.5453 );
		float side = clamp( ( fract( x ) - 0.5 - 0.24 * ( tone - 0.5 ) ) * 2.3, - 1.0, 1.0 );
		float left = wisp ? clamp( min( 1.2 * ( ${f(STRANDS.wisp.ends[0])} + ${f(STRANDS.wisp.ends[1] - STRANDS.wisp.ends[0])} * fract( 7.31 * size + tone ) - on.x ), 1.5 * on.x + 3.0 ), 0.0, 1.0 ) : 1.0;
		cover *= mix( 1.0, 1.725 * max( 0.0, left - side * side ) * ( 0.55 + 0.9 * size ), ( wisp ? 0.95 : 0.85 ) * show );
		colour = min( colour * mix( 1.0, ( wisp ? ${f(1.1 + 0.33 * STRANDS.wisp.gap)} - ${f(0.5 + STRANDS.wisp.gap)} * side * side : 1.1 - 0.5 * side * side ) * ( 1.0 + vStrandLock.w * ( 3.0 * tone * tone - 1.0 ) ), show ), vec3( 1.0 ) );
	}
	float a = q > ${f(STRANDS.reach * STRANDS.reach)} ? 0.0 : min( vStrand.a * cover, 0.995 );
	gl_FragColor = vec4( colour * a, a );
}
`;

const TONES = {
  [LinearToneMapping]: 'LinearToneMapping', [ReinhardToneMapping]: 'ReinhardToneMapping', [CineonToneMapping]: 'CineonToneMapping', [ACESFilmicToneMapping]: 'ACESFilmicToneMapping',
  [AgXToneMapping]: 'AgXToneMapping', [NeutralToneMapping]: 'NeutralToneMapping', [CustomToneMapping]: 'CustomToneMapping',
};

// The vertex shader, whole: what other materials do a pixel in their fragment shaders (light, tone mapping, the display's curve, fog) is done here a
// strand. The texts are three's own as they stand when the program is made, so the trail's grade and its height fog come along.
function look(shader, renderer) {
  const tone = TONES[renderer ? renderer.toneMapping : ACESFilmicToneMapping];
  const own = (text) => text.replace(/varying /g, '').replace(/gl_FragColor/g, 'strandPaint');
  const flesh = FLESH_PARS.replace(/skinIndex/g, 'strandBones').replace(/skinWeight/g, 'strandShares');
  const sun = this.userData.sun;
  if (sun) Object.assign(shader.uniforms, sun.uniforms);
  shader.vertexShader = [
    '#include <common>', PARS, '#include <skinning_pars_vertex>', flesh, '#include <lights_pars_begin>', SHADOW_PARS,
    sun ? `${sun.glsl}\nuniform float uTrailFloor;` : '',
    ShaderChunk.tonemapping_pars_fragment, `vec3 strandTone( vec3 c ) { return ${tone ? `${tone}( c )` : 'clamp( c, 0.0, 1.0 )'}; }`,
    own(ShaderChunk.fog_pars_fragment), TINT_PARS, PELT_PARS, COLOUR, LIT, LIGHT.replace('STRAND_FOG', () => own(ShaderChunk.fog_fragment)), MAIN,
  ].join('\n');
}

// The collar for the shader: its middle in the bind space and the bone it goes with; the way up the neck and half its height; how deep under its
// upper edge hair may end that falls over it, how far under its middle hair must end that stands over its lower edge, and its two radii; the way to
// the throat and how much it widens downward.
function bandOf(skeleton) {
  const { a, b, c } = bandRing(skeleton);
  const { lap, ruff, wider } = GROWN.collar;
  return [new Vector4(...c, skeleton.index.neck), new Vector4(...a, COLLAR.half), new Vector4(lap[1], COLLAR.half - ruff.over[1], COLLAR.rx, COLLAR.rz), new Vector4(...b, wider)];
}

// What stands for the picture of her coat until it is there: one texel that is worn nowhere.
function noPelt() {
  const texture = new DataTexture(new Uint8Array(4), 1, 1);
  texture.name = 'dogNoPelt';
  texture.needsUpdate = true;
  return texture;
}

const EMPTY_FLESH = { value: new Float32Array(12) };

// ------------------------------------------------------------------ the coat of strands

// The strands in steps, for the pacer. figure: figureSteps of figure.js; motion: the uniforms that move the hair (fur.js createBreeze) and its flesh;
// rooms: the most strands of the head and of the body, else the tier's; size: m of the scene in one metre of hers, for how large she is in a picture.
export function* strandSteps({ figure, motion = null, tier = 'desktop', rooms = null, size = 1 }) {
  const t0 = performance.now();
  const pool = createPool(rooms ? rooms[0] : STRANDS.head[tier], rooms ? rooms[1] : STRANDS.coat[tier]);
  yield 0;
  const sort = createSorter(pool.capacity);
  const orderRows = Math.ceil(pool.capacity / (4 * ACROSS));
  // two of them in turn: the graphics chip may still read the last one while the next is written
  const orders = [0, 1].map(() => {
    const order = new DataTexture(new Uint32Array(orderRows * ACROSS * 4), ACROSS, orderRows, RGBAIntegerFormat, UnsignedIntType);
    order.internalFormat = 'RGBA32UI';
    order.minFilter = order.magFilter = NearestFilter;
    order.name = 'dogOrder';
    return order;
  });
  let turnOf = 0;
  yield 0;
  const rowRanges = Array.from({ length: orderRows }, (_, r) => ({ start: r * ACROSS * 4, count: ACROSS * 4 }));

  const geometry = new InstancedBufferGeometry();
  // the triangle round a circle: a little more to fill than a square, but a corner less to work out and half the triangles
  const corners = new Float32Array(BATCH * 9);
  const side = Math.sqrt(3);
  for (let i = 0; i < BATCH; i++) corners.set([2, 0, i, -1, side, i, -1, -side, i], i * 9);
  geometry.setAttribute('position', new BufferAttribute(corners, 3));
  geometry.instanceCount = 0;

  const bare = noPelt();
  const u = {
    uStrands: { value: pool.texture }, uOrder: { value: orders[0] }, uCount: { value: 0 }, uHeadRoom: { value: pool.head.room },
    uLens: { value: new Vector4() }, uSize: { value: size }, uHeadLevel: { value: new Vector4() }, uCoatLevel: { value: new Vector4() },
    uEnv: { value: null }, uEnvTurn: { value: new Matrix3() }, uEnvLook: { value: new Vector2() },
    uLids: { value: new Vector4() }, uMouth: { value: 0 }, uEyeAt: { value: new Vector4() }, uLidAxis: { value: new Vector3(0, 0, 1) }, uLidTurn: { value: new Vector2() }, uFocus: { value: 1 }, uBrow: { value: [new Vector4(), new Vector4()] }, uOver: { value: [new Vector4(), new Vector4()] }, uSkull: { value: figure.source.skeleton.index.head },
    uBand: { value: bandOf(figure.source.skeleton) },
    uPelt: { value: bare }, uPeltAt: { value: new Vector4() }, uPeltShut: { value: new Vector4(1, 0, 0, 0) }, uPeltJaw: { value: -1 },
  };
  const still = { uFurLag: { value: new Float32Array(REGIONS.length * 4) }, uFurAir: { value: new Float32Array([1, 0, 0]) }, uFurClock: { value: new Float32Array(2) }, uDogAtlas: { value: null }, uDogFlesh: EMPTY_FLESH };
  const shared = motion || { ...still, uDogAtlas: figure.atlas ? figure.atlas.uniform : still.uDogAtlas, uDogFlesh: figure.flesh || EMPTY_FLESH };
  const material = new ShaderMaterial({
    name: 'dogStrands', lights: true, fog: true, transparent: true, depthWrite: false,
    uniforms: { ...UniformsUtils.merge([UniformsLib.lights, UniformsLib.fog]), ...u, ...shared },
    vertexShader: 'void main() {}', fragmentShader: FRAGMENT,
  });
  // colour that already carries its cover; the picture's own alpha stays as it is, or the page would show through her
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  material.onBeforeCompile = look;
  material.customProgramCacheKey = function () {
    return this.userData.sun ? 'dogStrands|sun' : 'dogStrands';
  };
  // The canopy's shade, for atmosphere.js: how much sun reaches a place, the least of it she keeps, the sun's way for the haze; null takes it off again.
  material.userData.takeSun = (sun, floor, way) => {
    if (!sun === !material.userData.sun) return;
    material.userData.sun = sun ? { glsl: sun.glsl, uniforms: { ...sun.uniforms, uTrailFloor: { value: floor * STRANDS.shaded }, uTrailFogSun: way } } : null;
    material.defines = sun ? { STRAND_SUN: '', TRAIL_FOG_SUN: '' } : {};
    material.needsUpdate = true;
  };

  yield 0;
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'dogStrands';
  // the pose moves every strand: a bounding sphere from the bind pose would cull her by mistake
  mesh.frustumCulled = false;
  // three sorts what is see-through by this ball and would work it out from the bones of corners that have none
  mesh.boundingSphere = new Sphere(new Vector3(0.05, 0.3, 0), 0.5);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  figure.group.add(mesh);
  mesh.bind(figure.skeleton, figure.mesh.bindMatrix);

  // ---- what is drawn: the shares, the order
  const bones = figure.skeleton.bones;
  const inverses = figure.skeleton.boneInverses;
  const nb = bones.length;
  const view = { eye: new Float32Array(nb * 3), turn: new Float32Array(nb), seen: new Uint8Array(nb), near: 0, far: 1 };
  // as it was when they were last put in order: for every bone the way from the middle of its strands to the lens and the distance, whether it was seen
  const last = { way: new Float32Array(nb * 4), seen: new Uint8Array(nb), head: -1, coat: -1, count: -1 };
  const ways = new Float32Array(nb * 4);
  // the ball round each bone's strands in the bind space: middle and radius; a radius under zero for none
  const balls = { head: new Float32Array(nb * 4), coat: new Float32Array(nb * 4), all: new Float32Array(nb * 4) };
  for (const b of Object.values(balls)) b.fill(-1);
  // budget: the triangles a whole frame may have, 0 for no limit; cap: the most strands drawn at once, 0 for all of them
  const state = { share: { head: 0, coat: 0 }, budget: 0, least: STRANDS.least[tier], cap: 0, drawn: 0, sorted: 0, sortMs: 0, headOn: true, coatOn: true, fixed: null };
  const groups = [null, null];
  const ends = [0, 0];
  const headLevel = [0, 0, 1, 0];
  const coatLevel = [0, 0, 1, 0];
  const port = new Vector4();
  const frustum = new Frustum();
  const both = new Matrix4();
  const boneAt = new Matrix4();
  const backAt = new Matrix4();
  const ball = new Sphere();
  const lens = new Vector3();
  const middle = new Vector3();
  // for her eyes, which are told before a frame is drawn: where the lens stood and the way to the sun when it was last drawn, in the scene; a
  // length of zero until then
  const eye = new Vector3();
  const sun = new Vector3();

  // The strands of each bone in a row and the balls round them, after strands were written.
  function* measure(kind) {
    const span = pool[kind];
    const own = balls[kind];
    yield 1;
    groups[kind === 'head' ? 0 : 1] = groupByBone(pool, span, nb);
    yield 1;
    own.fill(-1);
    const lo = new Float32Array(nb * 3).fill(9);
    const hi = new Float32Array(nb * 3).fill(-9);
    for (let i = span.start; i < span.start + span.count; i++) {
      const b = pool.bone[i] * 3;
      for (let k = 0; k < 3; k++) {
        const x = pool.position[i * 3 + k];
        if (x < lo[b + k]) lo[b + k] = x;
        if (x > hi[b + k]) hi[b + k] = x;
      }
    }
    for (let b = 0; b < nb; b++) {
      if (lo[b * 3] > hi[b * 3]) continue;
      const hx = (hi[b * 3] - lo[b * 3]) / 2;
      const hy = (hi[b * 3 + 1] - lo[b * 3 + 1]) / 2;
      const hz = (hi[b * 3 + 2] - lo[b * 3 + 2]) / 2;
      own[b * 4] = lo[b * 3] + hx;
      own[b * 4 + 1] = lo[b * 3 + 1] + hy;
      own[b * 4 + 2] = lo[b * 3 + 2] + hz;
      // strands reach past their middles, and the air moves them
      own[b * 4 + 3] = Math.sqrt(hx * hx + hy * hy + hz * hz) + 0.03;
    }
    // one ball round both, for the frustum and the depths
    for (let b = 0; b < nb; b++) {
      const h = b * 4;
      const p = balls.head[h + 3];
      const q = balls.coat[h + 3];
      const from = p >= q ? balls.head : balls.coat;
      const other = p >= q ? balls.coat : balls.head;
      for (let k = 0; k < 4; k++) balls.all[h + k] = from[h + k];
      if (other[h + 3] > 0) balls.all[h + 3] = Math.max(from[h + 3], Math.hypot(from[h] - other[h], from[h + 1] - other[h + 1], from[h + 2] - other[h + 2]) + other[h + 3]);
    }
    last.count = -1;
  }

  // Pixels a metre of hers at a bone, for a lens and a picture of so many pixels.
  function pixelsAt(bone, camera, focal) {
    const m = bone.matrixWorld.elements;
    const v = camera.matrixWorldInverse.elements;
    const z = -(v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14]);
    return focal / Math.max(z, 0.05);
  }

  const headBone = bones[figure.source.skeleton.index.head];
  const coatBone = bones[figure.source.skeleton.index.chest];

  // Whether an order of so many strands is too short for these, or much too long.
  const stale = (need, had) => need > had || need < had * (1 - 3 * STRANDS.spare);

  // Chooses how many strands this lens needs, and puts them in order if they have moved against each other. w, h: the picture in pixels.
  function aim(camera, w, h) {
    const P = camera.projectionMatrix.elements;
    // pixels for one metre of hers, one metre ahead
    const fx = 0.5 * P[0] * w * size;
    const fy = 0.5 * P[5] * h * size;
    u.uLens.value.set(fx, fy, 2 / w, 2 / h);
    middle.set(u.uEyeAt.value.x, u.uEyeAt.value.y, 0).applyMatrix4(boneAt.multiplyMatrices(headBone.matrixWorld, inverses[u.uSkull.value])).applyMatrix4(camera.matrixWorldInverse);
    u.uFocus.value = -middle.z;
    const pxHead = pixelsAt(headBone, camera, fy);
    const pxCoat = pixelsAt(coatBone, camera, fy);
    let head = state.headOn ? shareAt('head', pxHead) : 0;
    let coat = state.coatOn ? shareAt('coat', pxCoat) : 0;
    if (state.fixed) [head, coat] = state.fixed;
    // over the tier's room both give way alike
    const want = head * pool.head.count + coat * pool.coat.count;
    if (state.cap > 0 && want > state.cap) {
      head *= state.cap / want;
      coat *= state.cap / want;
    }
    state.share.head = head;
    state.share.coat = coat;
    levelAt(pool.head.count, head, headLevel);
    levelAt(pool.coat.count, coat, coatLevel);
    u.uHeadLevel.value.fromArray(headLevel);
    u.uCoatLevel.value.fromArray(coatLevel);

    // where the lens stands for every bone, and how far from its strands
    both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(both);
    lens.setFromMatrixPosition(camera.matrixWorld);
    let near = Infinity;
    let far = 0;
    let stirred = last.count < 0 || stale(headLevel[3], last.head) || stale(coatLevel[3], last.coat);
    const limit = Math.max(STRANDS.stir[0], STRANDS.stir[1] / Math.max(pxHead, pxCoat));
    let low = Infinity;
    let high = -Infinity;
    for (let b = 0; b < nb; b++) {
      const o = b * 4;
      const r = balls.all[o + 3];
      if (!(r > 0)) {
        view.seen[b] = 0;
        continue;
      }
      boneAt.multiplyMatrices(bones[b].matrixWorld, inverses[b]);
      ball.center.set(balls.all[o], balls.all[o + 1], balls.all[o + 2]).applyMatrix4(boneAt);
      ball.radius = r * size;
      view.seen[b] = frustum.intersectsSphere(ball) ? 1 : 0;
      if (view.seen[b] !== last.seen[b]) stirred = true;
      if (!view.seen[b]) continue;
      middle.copy(lens).applyMatrix4(backAt.copy(boneAt).invert());
      view.eye[b * 3] = middle.x;
      view.eye[b * 3 + 1] = middle.y;
      view.eye[b * 3 + 2] = middle.z;
      const x = middle.x - balls.all[o];
      const y = middle.y - balls.all[o + 1];
      const z = middle.z - balls.all[o + 2];
      const d = Math.max(1e-4, Math.sqrt(x * x + y * y + z * z));
      view.turn[b] = -STRANDS.back * d;
      near = Math.min(near, d - r);
      far = Math.max(far, d + r);
      ways[o] = x / d;
      ways[o + 1] = y / d;
      ways[o + 2] = z / d;
      ways[o + 3] = d;
      // how much nearer or farther its strands may be than when they were last in order: all of them alike, and by how far the lens went round them
      const moved = d - last.way[o + 3];
      const round = r * Math.hypot(ways[o] - last.way[o], ways[o + 1] - last.way[o + 1], ways[o + 2] - last.way[o + 2]);
      low = Math.min(low, moved - round);
      high = Math.max(high, moved + round);
    }
    if (high - low > limit) stirred = true;
    if (!stirred) return false;
    const t = performance.now();
    view.near = Math.max(0, near);
    view.far = far;
    last.head = Math.min(pool.head.count, Math.ceil(headLevel[3] * (1 + STRANDS.spare)));
    last.coat = Math.min(pool.coat.count, Math.ceil(coatLevel[3] * (1 + STRANDS.spare)));
    ends[0] = pool.head.start + last.head;
    ends[1] = pool.coat.start + last.coat;
    turnOf ^= 1;
    const order = orders[turnOf];
    const n = near < far ? sort(groups, ends, view, order.image.data) : 0;
    last.way.set(ways);
    last.seen.set(view.seen);
    last.count = n;
    // few strands: only the rows that hold them are sent
    const rows = Math.ceil(n / (4 * ACROSS));
    order.updateRanges.length = 0;
    if (rows <= 12) for (let r = 0; r < rows; r++) order.updateRanges.push(rowRanges[r]);
    if (n > 0) order.needsUpdate = true;
    u.uOrder.value = order;
    u.uCount.value = n;
    geometry.instanceCount = Math.ceil(n / BATCH);
    state.drawn = n;
    state.sorted++;
    state.sortMs = performance.now() - t;
    return true;
  }

  // The strands the frame has room for: what its budget leaves of all that is drawn already. Fewer at once, more little by little, or the coat would
  // pulse with the scenery.
  function fit(drawn) {
    if (!(state.budget > 0)) return;
    const free = Math.max(state.least, state.budget - STRANDS.after - drawn);
    if (free < state.cap || state.cap === 0) state.cap = free;
    else if (free > state.cap * 1.1) state.cap = Math.min(free, state.cap * 1.03);
  }

  // Runs the sorting a few times on what is there, a part at a time, so that the engine has compiled it before the first frame needs it.
  function* warm() {
    for (let b = 0; b < nb; b++) {
      view.seen[b] = 1;
      view.turn[b] = -1;
      view.eye[b * 3] = 1.2;
      view.eye[b * 3 + 1] = 0.4;
      view.eye[b * 3 + 2] = 0.8;
    }
    view.near = 0.2;
    view.far = 3;
    for (let k = 0; k < 10; k++) {
      ends[0] = pool.head.start + Math.round(pool.head.count * 0.15);
      ends[1] = pool.coat.start + Math.round(pool.coat.count * 0.15);
      sort(groups, ends, view, orders[0].image.data);
      yield k / 10;
    }
    last.count = -1;
    // what the sorting reads now lies bone by bone
    pool.position = pool.normal = pool.bone = null;
  }

  // The light from all round lives on the scene, which hands it to its own materials only.
  function surround(scene) {
    const env = scene.isScene ? scene.environment : null;
    u.uEnv.value = env;
    u.uEnvLook.value.set(env && env.mipmaps ? Math.max(0, env.mipmaps.length - 1) : 0, env ? scene.environmentIntensity : 0);
    if (env) u.uEnvTurn.value.setFromMatrix4(both.makeRotationFromEuler(scene.environmentRotation)).transpose();
  }

  mesh.onBeforeRender = (renderer, scene, camera) => {
    renderer.getCurrentViewport(port);
    fit(renderer.info.render.triangles);
    aim(camera, Math.max(1, port.z), Math.max(1, port.w));
    surround(scene);
    eye.copy(lens);
    // the first light is the one that casts: three puts those first
    const lights = material.uniforms.directionalLights.value;
    if (lights.length) sun.copy(lights[0].direction).transformDirection(camera.matrixWorld);
    material.uniformsNeedUpdate = true;
  };

  // Puts the fitted strands of a file (strand-head.js parseHead) in her head's slots, in steps.
  function* takeHead(file, meta) {
    const span = pool.head;
    const n = Math.min(file.count, span.room);
    const own = (meta && meta.first) || 0; // whiskers and lashes lie first in the file and stand for nobody else
    const each = (file.count - own) / Math.max(1, n - own); // a file with more strands than there is room for: the first of them stand for all
    const ear = [REGIONS.indexOf('earL'), REGIONS.indexOf('earR')];
    const mean = each > STRANDS.mingle ? yield* mingleSteps(file, n, own) : null;
    const it = placeStrands(file, meta, figure.source.skeleton, (i, s) => {
      if (i >= n) return;
      if (each > 1 && i >= own) widen(s, each);
      if (mean) for (let k = 0; k < 3; k++) s.colour[k] = mean[i * 3 + k];
      const e = Math.abs(s.ear);
      s.region = e > 0.2 ? ear[s.ear < 0 ? 0 : 1] : 0;
      // the hair of an ear hangs free and long, that of the skull lies close
      s.sway = [(0.003 + 0.121 * e) * HEAD.unit, 0.03 + 0.59 * e];
      s.long = e > 0.5;
      s.one = i < own;
      packStrand(pool, span.start + i, s);
    });
    for (;;) {
      const r = it.next();
      if (r.done) break;
      yield r.value;
    }
    span.count = n;
    const lids = lidsOf(meta);
    u.uEyeAt.value.set(...lids.centre, lids.radius);
    u.uLidAxis.value.fromArray(lids.axis);
    u.uLidTurn.value.set(lids.upper, lids.lower);
    const brow = browOf(meta);
    u.uBrow.value[0].set(...brow.at, brow.fade);
    u.uBrow.value[1].set(...brow.up, 0);
    overOf(meta).forEach((ball, i) => u.uOver.value[i].fromArray(ball));
    const lie = peltPlace(meta, figure.source.skeleton);
    u.uPeltAt.value.fromArray(lie.at);
    u.uPeltShut.value.fromArray(lie.shut);
    u.uPeltJaw.value = lie.jaw;
    pool.texture.needsUpdate = true;
    yield* measure('head');
  }

  // Puts grown strands (strand-coat.js) in her body's slots: steps that hand one strand at a time to put(i, strand).
  function* takeCoat(steps) {
    const span = pool.coat;
    let n = 0;
    const it = steps((i, s) => {
      if (i >= span.room) return;
      packStrand(pool, span.start + i, s);
      n = Math.max(n, i + 1);
    });
    for (;;) {
      const r = it.next();
      if (r.done) break;
      yield r.value;
    }
    span.count = n;
    pool.texture.needsUpdate = true;
    yield* measure('coat');
  }

  // The picture of her coat for the strands of her head (pelt.js), or null for none.
  function wear(texture) {
    u.uPelt.value = texture || bare;
  }

  // Hands the renderer its buffers, textures and program back and keeps the strands: they are sent again at the next draw.
  function release() {
    geometry.dispose();
    material.dispose();
    pool.texture.dispose();
    bare.dispose();
    for (const order of orders) order.dispose();
    u.uEnv.value = null;
    pool.texture.needsUpdate = true;
    last.count = -1;
  }

  function dispose() {
    if (mesh.parent) mesh.parent.remove(mesh);
    release();
  }

  return { mesh, material, materials: [material], geometry, pool, state, orders, groups, uniforms: u, eye, sun, aim, fit, takeHead, takeCoat, wear, warm, release, dispose, buildMs: performance.now() - t0 };
}

// The same in one go.
export function createStrands(options) {
  const it = strandSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

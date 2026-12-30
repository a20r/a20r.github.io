// Owner: fiona pelt. Her short and medium coat as real hair: the skin's own triangles drawn again in layers that stand off it, each layer
// showing the strands that reach that high. One draw call (the layers are instances), one program, no texture; the strands are anchored to
// the bind pose, so they stay put as she moves, and the layers lean with the springs and the air of fur.js. Long hair stays cards (fur.js).

import { AddEquation, BufferAttribute, CustomBlending, InstancedBufferGeometry, MeshStandardMaterial, OneFactor, SkinnedMesh, ZeroFactor } from 'three';
import { coatAt, hairAt, PART, ZONES } from './shape.js';
import { ATLAS } from './atlas.js';
import { FLESH_PARS, FLESH_VERTEX, fleshUniform } from './flesh.js';
import { FUR, REGIONS, boneRegions } from './fur.js';
import { SKYLIGHT } from './figure.js';

export const PELT = {
  // the most layers a tier draws, the undercoat among them: its room in the trail's triangle budget over the triangles of one layer
  layers: { desktop: 4, phone: 16, low: 6 },
  // layers of strands per pixel that the coat stands off the skin, and that standoff for the count (m); never fewer than `least` while it is drawn.
  // At chase size the desktop and the low tier draw one layer of strands over the undercoat: a ride's worst frame has no room for two.
  perPixel: { desktop: 1, phone: 2.4, low: 1 },
  rise: 0.006,
  least: { desktop: 1, phone: 2, low: 1 },
  // In a wide shot the whole trail is in the picture and its triangle budget is nearly spent, whatever the screen's pixels: there a tier
  // draws no more than `wide` strand layers. A shot is wide while a metre at her place is under the first share of the picture's height,
  // close over the second; between them the cap rises to the tier's most.
  wide: { desktop: 1, phone: 15, low: 1 },
  // a lone layer of strands stands this far down from the tips (in layers): low, where the strands are dense, or half the coat is undercoat
  // and the two shades speckle; from two layers on they stand half a layer down
  lone: 0.75,
  near: [0.3, 0.45],
  // the undercoat: one solid layer this far up the hair, so no skin shows between the roots
  base: 0.07,
  // a layer is drawn nearer by as much as it stands off this far up the hair, or the skin shows through in facets where her back is hollow
  pull: 0.25,
  // pixels per metre at her place: below the first the pelt is not drawn, up to the second its hair grows to full length; over the last
  // of the way out (`thin`, a share of the hair's drawing in) the pelt thins to nothing
  gone: 70,
  full: 170,
  thin: 0.7,
  // the pelt's hair from the coat's length of shape.js hairAt (m): the least, the most, the gain over the muzzle's length
  len: [0.007, 0.042, 1.4],
  short: 0.006,
  // the hair of her head is trimmed shorter than her body's, an ear's leather carries this much under its locks (m)
  head: 0.42,
  // and lies flatter: her skull is smooth
  sleek: 0.4,
  ear: 0.011,
  // hair thins out and shortens toward bare skin (nose, lips, lids, pads, the collar) over this distance (m)
  bare: 0.007,
  // the sine of the angle the hair leaves the skin at: short hair, the body's lying coat, what long fluffy hair adds
  lift: [0.4, 0.2, 0.16],
  // how far it bends over along its lay as it grows (share of its length at the tip), and the least height of a tip over the skin
  curve: 0.24,
  floor: 0.12,
  // the lean it takes from the springs and the air of fur.js: short hair, what long hair adds
  flex: [0.12, 0.45],
  // gravity's share in the lay: short hair, what long hair adds; the lay wanders this far (rad) over patches this wide (m)
  droop: [0.15, 0.5],
  swirl: [0.35, 0.03],
  // long wavy hair lies in tufts that sweep their own way, by as much more
  tufts: [2.4, 0.021],
  // a strand: the cell it lives in (m), its radius at the root (cells), the patches of unequal length (m), the least length (share),
  // the share of a strand's own number in its length, how far a strand is drawn out between two layers (share of their slide)
  cell: 0.001,
  // a strand is never drawn narrower than this many pixels: with distance the cells double, tuft by tuft, so her coat is hair at every size
  grain: 1.7,
  // the cosine between the skin and the lens at which the upper layers are gone, and whole
  turn: [0.18, 0.5],
  radius: 0.4,
  clump: 0.0045,
  // the share of a zone's hair the pelt grows: her paws and hocks are trimmed close
  trim: { paw: 0.4, hock: 0.5, body: 0.85, belly: 0.7, bib: 0.75, foreFeather: 0.6, breeches: 0.7, tail: 0.5, plume: 0.45, ruff: 0.65 },
  // an ear's hair grows longer toward its lower end by this much (m)
  earEnd: 0.024,
  life: 0.4,
  own: 0.18,
  // the cells are pushed about by the tufts' noise, this far (m) from one tuft to the next, so their rows do not show as a weave
  warp: 0.0022,
  // a strand is looked for at this many places along its lay, so the layers of a tier join into hairs: more where the layers are few
  taps: { desktop: 7, phone: 3, low: 5 },
  // where the layers cannot follow the lens (a tier at its most, close): the places of one strand lie no farther apart than this (m, a
  // strand's own width; while the phone's layers follow the lens this never shortens a hair), and
  // two layers stand no farther apart than this many pixels; the hair is drawn shorter there, at its own angle, instead of in beads and
  // terraces. (Pressed flat at its full length it would cut into the skin wherever her body is hollow.)
  // The first holds only where strands are seen one by one: from the second of these pixels a metre, not at all under the first.
  bead: 0.0008,
  gap: 2.4,
  seen: [700, 1700],
  // a second set of strands in cells this much wider, turned against the first, so no rows show; locks this wide (m) and this many times as long
  second: 1.37,
  lock: [0.0026, 4],
  // wavy hair swings this far to the side (share of its length), this many times along its length
  wave: [0.1, 1.5],
  // and lies in crimps: how long one is along the lay and how wide a lock that crimps as one (m), the shade in its trough, how much more its
  // crest glints on black hair
  crimp: [0.0165, 0.009, 0.5, 7],
  // cover of a layer once strands are finer than a pixel, at the reference count of layers
  dense: 0.5,
  // colour: the shade of the undercoat and of a strand's root under short and under long hair, from strand to strand, from lock to lock,
  // the tilt of light from strand to strand
  under: [0.8, 0.45],
  // pale hair passes light on between its strands: this share of the root's shade is lifted on white hair, none on black
  pale: 0.5,
  // off her head a grey in the baked coat is light that lay on black hair when it was seen: from the first of these (linear) down it is drawn to black,
  // from the second up it is left, and so is any colour. The coat gets its light from the scene
  grey: [0.1, 0.34],
  // from strand to strand black hair differs by this much in tone (linear): what little shows of it in the shade
  coal: 0.009,
  vary: 0.36,
  locks: 0.35,
  tilt: 0.5,
  // light: the sheen across the lay (exponent, strength on pale and on dark hair, of the sky's light), light through the tips at the outline
  sheen: [26, 0.05, 0.012, 0.9],
  // seen one by one, dark strands glint each at its own place and strength: the mean strength, and how far a strand's sheen is off its neighbour's
  glint: [0.026, 0.3],
  rim: 0.8,
};

const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(6)));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// the shader's hash and its value noise in plain numbers, single precision as the shader's
const fr = Math.fround;
const fract = (x) => x - Math.floor(x);
function hash3(x, y, z) {
  let a = fr(fract(fr(x * 0.3183099 + 0.1)) * 17);
  let b = fr(fract(fr(y * 0.3183099 + 0.1)) * 17);
  let c = fr(fract(fr(z * 0.3183099 + 0.1)) * 17);
  return fract(fr(fr(a * b) * c) * fr(a + b + c));
}
function noise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const at = (i, j, k) => hash3(ix + i, iy + j, iz + k);
  const x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * fx;
  const x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * fx;
  const x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * fx;
  const x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

// How far the lay turns about the skin's normal at a point of the bind pose (rad): short hair wanders a little, long hair lies in tufts.
export function layTurn(x, y, z, long) {
  const k = 1 / PELT.swirl[1];
  const t = 1 / PELT.tufts[1];
  return PELT.swirl[0] * (2 * noise3(x * k, y * k, z * k) - 1) + (long > 0 ? PELT.tufts[0] * long * (noise3(x * t, y * t, z * t) - 0.5) : 0);
}

// two turns of space, so the rows of cells follow no axis of her body and the two sets of strands follow none of each other's
const TURN = [
  [0.7071, -0.5, 0.5, 0.5, 0.8536, 0.1464, -0.5, 0.1464, 0.8536],
  [0.3536, 0.9268, -0.1268, -0.6124, 0.3348, 0.7147, 0.7071, -0.1768, 0.6830],
];
function cellAt(x, y, z, set, out) {
  const m = TURN[set];
  const k = 1 / (PELT.cell * (set ? PELT.second : 1));
  const qx = (m[0] * x + m[1] * y + m[2] * z) * k + 31 * set;
  const qy = (m[3] * x + m[4] * y + m[5] * z) * k;
  const qz = (m[6] * x + m[7] * y + m[8] * z) * k;
  const cx = Math.floor(qx);
  const cy = Math.floor(qy);
  const cz = Math.floor(qz);
  const h = hash3(cx, cy, cz);
  const ox = qx - cx - 0.5 - 0.28 * (h - 0.5);
  const oy = qy - cy - 0.5 - 0.28 * (fract(h * 57) - 0.5);
  const oz = qz - cz - 0.5 - 0.28 * (fract(h * 113) - 0.5);
  // a thinner strand is as much nearer its centre line
  out[0] = Math.sqrt(ox * ox + oy * oy + oz * oz) / (0.65 + 0.35 * fract(h * 29));
  out[1] = h;
  return out;
}

// The strand above a point of the bind pose: out = [distance from its centre line (cells), its number (0 to 1), its length (share of the
// coat's length there)]. It takes the skin point alone: every layer above that point asks the same question and gets the same strand.
// set: which of the two sets of strands (0 or 1); without it, the nearer of the two. grain: a half for every time the cells have doubled.
const OTHER = [0, 0];
// the slant the cells are pushed along: across every row of both sets
const WARP = [0.5196, 0.6295, 0.5778];
export function strandAt(x, y, z, out = [0, 0, 0], set = -1, grain = 1) {
  const c = 1 / PELT.clump;
  const tuft = noise3(x * c, y * c, z * c);
  // the cells are pushed along one slant of her body by the tuft's noise
  const push = (tuft - 0.5) * PELT.warp;
  const wx = (x + WARP[0] * push) * grain;
  const wy = (y + WARP[1] * push) * grain;
  const wz = (z + WARP[2] * push) * grain;
  cellAt(wx, wy, wz, set < 0 ? 0 : set, out);
  if (set < 0) {
    cellAt(wx, wy, wz, 1, OTHER);
    if (OTHER[0] < out[0]) {
      out[0] = OTHER[0];
      out[1] = OTHER[1];
    }
  }
  out[2] = PELT.life + (1 - PELT.life) * (PELT.own * out[1] + (1 - PELT.own) * tuft);
  return out;
}

// How much of a pixel a strand covers on the layer at t (0 root to 1 tip): its radius falls to nothing at its own length.
export function coverAt(strand, t, px = 0) {
  const r = PELT.radius * Math.sqrt(Math.max(0, 1 - t / strand[2]));
  return Math.min(1, Math.max(0, (r - strand[0]) / Math.max(px / PELT.cell, 0.05) + 0.5));
}

// The layer fractions for a count of strand layers (it may be fractional): outermost first, as the instances are drawn, the undercoat last.
export function layersAt(count, out = []) {
  out.length = 0;
  for (let i = 0; i < Math.ceil(count); i++) {
    const t = 1 - (i + PELT.lone + (0.5 - PELT.lone) * Math.min(1, Math.max(0, count - 1))) / count;
    if (t > PELT.base) out.push(t);
  }
  out.push(PELT.base);
  return out;
}

// Where the layer at t stands over a skin point in the bind pose with no lean: out = the point. p, n, lay: 3 numbers each; len, lift: numbers.
export function layerPoint(out, p, n, lay, len, lift, t) {
  const cos = Math.sqrt(1 - lift * lift);
  const bend = PELT.curve * t * t;
  let h = lift * t - 0.5 * bend;
  const along = cos * t + bend;
  h = Math.max(h, PELT.floor * t);
  for (let k = 0; k < 3; k++) out[k] = p[k] + len * (n[k] * h + lay[k] * along);
  return out;
}

const VERTEX_PARS = `
attribute vec4 dogLook;
attribute vec4 peltLay;
attribute vec4 peltAt;
attribute vec3 peltTone;
uniform vec4 uPelt;
uniform vec3 uPeltReach;
uniform vec4 uFurLag[ ${REGIONS.length} ];
uniform vec3 uFurAir;
uniform vec2 uFurClock;
varying float vPeltBody;
varying vec2 vDogUv;
varying vec3 vDogBind;
varying vec4 vPeltLay;
varying vec4 vPeltLook;
varying vec3 vPeltTone;
varying vec3 vPeltDir;
varying float vPeltRun;
varying float vPeltWave;
`;
// uPelt: the layers of strands (it may be fractional), how much of the pelt shows (1, less as it leaves with distance), how far the hair has
// drawn in with distance (0 to 1), the instance that is the undercoat.
// uPeltReach: the longest a hair is drawn along its lay and the highest it stands off the skin (m), for the layers there are; how many times
// over the cells of the strands have doubled.
// peltLay: the lay in the bind pose and the length (m); peltAt: the region of fur.js, the lift (sine), the flex, a number of the vertex's own.
const LAYER = `
	float peltBase = step( uPelt.w - 0.5, float( gl_InstanceID ) );
	float peltT = mix( 1.0 - ( float( gl_InstanceID ) + mix( ${f(PELT.lone)}, 0.5, clamp( uPelt.x - 1.0, 0.0, 1.0 ) ) ) / uPelt.x, ${f(PELT.base)}, peltBase );
	vec3 peltN = normalize( objectNormal );
	vec3 peltL = ( skinMatrix * vec4( peltLay.xyz, 0.0 ) ).xyz;
	peltL = normalize( peltL - peltN * dot( peltL, peltN ) + vec3( 1.0e-6 ) );
	float peltLen = peltLay.w * ( 1.0 - uPelt.z );
	// the lean of the region's spring and the ripple the air runs along her, as the cards of fur.js take them
	vec4 peltLag = uFurLag[ int( peltAt.x + 0.5 ) ];
	float peltPhase = ${f(FUR.ripple.k)} * dot( position, uFurAir ) + 6.2832 * peltAt.w;
	float peltRipple = sin( peltPhase - ${f(FUR.ripple.w)} * uFurClock.x ) + ${f(FUR.ripple.gain)} * sin( ${f(FUR.ripple.k2)} * peltPhase - ${f(FUR.ripple.w2)} * uFurClock.x );
	vec3 peltPush = ( peltLag.xyz + uFurAir * ( uFurClock.y * peltRipple ) ) * peltAt.z;
	// a hair leaves the skin at its lift and bends over along its lay as it grows
	vec3 peltDir = peltN * peltAt.y + peltL * sqrt( 1.0 - peltAt.y * peltAt.y );
	vec3 peltBend = ( peltL - 0.5 * peltN ) * ${f(PELT.curve)} + peltPush;
	vec3 peltOff = peltDir * peltT + peltBend * ( peltT * peltT );
	// wavy hair swings from side to side along its length, each lock in its own time; too few layers cannot show a wave
	peltOff += cross( peltN, peltL ) * ( dogLook.y * ${f(PELT.wave[0])} * smoothstep( 5.0, 9.0, uPelt.x ) * peltT * sin( 6.2832 * ( ${f(PELT.wave[1])} * peltT + peltAt.w ) ) );
	// never back into the skin it grows from
	peltOff += peltN * max( 0.0, ${f(PELT.floor)} * peltT - dot( peltOff, peltN ) );
	// too few layers for the hair's length: it is drawn shorter, so the layers still join along the lay and at the outline
	float peltFit = min( 1.0, min( uPeltReach.x, uPeltReach.y / peltAt.y ) / max( peltLay.w, 1.0e-5 ) );
	peltLen *= peltFit;
	transformed += peltOff * peltLen;
	vDogUv = uv;
	vDogBind = position;
	vPeltLay = vec4( peltLay.xyz, peltT );
	vPeltLook = vec4( dogLook.w, dogLook.x, peltBase, peltLay.w );
	vPeltTone = peltTone;
	vPeltBody = step( 0.5, peltAt.x );
	vPeltWave = dogLook.y;
	vPeltRun = peltLay.w * peltFit;
	vPeltDir = ( modelViewMatrix * vec4( peltDir + 2.0 * peltT * peltBend, 0.0 ) ).xyz;
`;
// a layer of strands that would stand under the undercoat is not drawn: its triangles fold to a point outside the picture
const FOLD = `
#include <project_vertex>
	// a limb the pose and the flesh have turned slopes otherwise than its hair was laid for, and the hair would dip under the skin in facets: on a limb
	// a layer's depth comes nearer by as much as it stands off, on the trunk by a share of it, so that no hair of hers is drawn over a leg
	float peltPull = peltLen * length( peltOff ) * mix( min( 1.0, ${f(PELT.pull)} / peltT ), 1.0, dogLimb );
	vec4 peltNear = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - min( 0.5, peltPull / length( mvPosition.xyz ) ) ), 1.0 );
	gl_Position.z = peltNear.z / peltNear.w * gl_Position.w;
	if ( peltT < ${f(PELT.base - 0.0001)} ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
`;
const FRAGMENT_PARS = `
uniform sampler2D uDogAtlas;
uniform vec4 uPelt;
uniform vec3 uPeltReach;
varying vec2 vDogUv;
varying vec3 vDogBind;
varying vec4 vPeltLay;
varying vec4 vPeltLook;
varying vec3 vPeltTone;
varying vec3 vPeltDir;
varying float vPeltRun;
varying float vPeltBody;
varying float vPeltWave;
float peltHash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float peltNoise( vec3 x ) {
	vec3 i = floor( x );
	vec3 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( peltHash( i ), peltHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( peltHash( i + vec3( 0, 1, 0 ) ), peltHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( peltHash( i + vec3( 0, 0, 1 ) ), peltHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( peltHash( i + vec3( 0, 1, 1 ) ), peltHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// The strand above a point of the bind pose (strandAt in numbers): its distance from the strand's centre line in cells, the strand's number.
// It is asked with the skin point alone, never with the layer, so a strand is the same strand on every layer.
const mat3 peltTurnA = mat3( 0.7071, 0.5, -0.5, -0.5, 0.8536, 0.1464, 0.5, 0.1464, 0.8536 );
const mat3 peltTurnB = mat3( 0.3536, -0.6124, 0.7071, 0.9268, 0.3348, -0.1768, -0.1268, 0.7147, 0.6830 );
vec2 peltCell( vec3 q ) {
	vec3 c = floor( q );
	float h = peltHash( c );
	vec3 o = q - c - 0.5 - 0.28 * ( vec3( h, fract( h * 57.0 ), fract( h * 113.0 ) ) - 0.5 );
	return vec2( length( o ) / ( 0.65 + 0.35 * fract( h * 29.0 ) ), h );
}
vec2 peltStrand( vec3 p, float grain ) {
	vec2 a = peltCell( peltTurnA * p * ( ${f(1 / PELT.cell)} * grain ) );
	vec2 b = peltCell( peltTurnB * p * ( ${f(1 / (PELT.cell * PELT.second))} * grain ) + vec3( 31.0, 0.0, 0.0 ) );
	return a.x < b.x ? a : b;
}
float peltId = 0.5;
float peltLock = 0.5;
float peltFar = 0.0;
float peltDeep = 0.0;
float peltCrest = 0.0;
`;
// Which strands reach this layer, and how much of the pixel they cover. Then the coat's colour at the root, shaded along the strand.
const NONE = (ATLAS.none[0] + ATLAS.pad / ATLAS.base) / 2;
const STRANDS = `
	float peltT = vPeltLay.w;
	float peltTuft = peltNoise( vDogBind * ${f(1 / PELT.clump)} );
	// strands finer than a pixel flicker, and drawn as an even veil they are no hair: the cells are as wide as the picture can show, one size for
	// all of her, and between two sizes each tuft changes over in its own time
	float peltGrain = exp2( - floor( uPeltReach.z + peltTuft ) );
	float peltPx = length( fwidth( vDogBind ) ) * ${f(1 / PELT.cell)} * peltGrain;
	// at the outline the skin turns away: a strand's edge stays an edge there
	float peltEdge = clamp( peltPx, 0.05, 0.7 );
	// locks: hair that lies together is lit together; they run along the lay
	vec3 peltWay = normalize( vPeltLay.xyz );
	peltLock = peltNoise( ( vDogBind - peltWay * ( dot( vDogBind, peltWay ) * ${f(1 - 1 / PELT.lock[1])} ) ) * ${f(1 / PELT.lock[0])} + 9.0 );
	float peltLockFar = smoothstep( 0.6, 1.8, peltPx * ${f(PELT.cell / PELT.lock[0])} );
	peltLock = mix( peltLock, 0.5, peltLockFar );
	float peltCover = 0.0;
	if ( peltFar < 1.0 ) {
		// a strand is drawn out along its lay over the slide between two layers, so the layers join into hairs
		vec3 peltStep = peltWay * ( vPeltRun / ( uPelt.x * float( PELT_TAPS ) ) );
		// the tufts push the cells about, so no rows show
		vec3 peltWarp = vec3( ${f(0.5196)}, ${f(0.6295)}, ${f(0.5778)} ) * ( ( peltTuft - 0.5 ) * ${f(PELT.warp)} );
		for ( int i = 0; i < PELT_TAPS; i ++ ) {
			vec2 peltS = peltStrand( vDogBind + peltStep * ( float( i ) - 0.5 * float( PELT_TAPS - 1 ) ) + peltWarp, peltGrain );
			float peltLife = ${f(PELT.life)} + ${f(1 - PELT.life)} * ( ${f(PELT.own)} * peltS.y + ${f(1 - PELT.own)} * ( 0.6 * peltTuft + 0.4 * peltLock ) );
			float peltR = ${f(PELT.radius)} * sqrt( max( 0.0, 1.0 - peltT / peltLife ) );
			float peltA = clamp( ( peltR - peltS.x ) / peltEdge + 0.5, 0.0, 1.0 );
			if ( peltA > peltCover ) {
				peltCover = peltA;
				peltId = peltS.y;
			}
		}
	}
	float peltMean = clamp( 1.0 - peltT / ( ${f(PELT.life)} + ${f(1 - PELT.life)} * ( ${f(PELT.own * 0.5)} + ${f(1 - PELT.own)} * peltTuft ) ), 0.0, 1.0 );
	peltMean = 1.0 - pow( 1.0 - ${f(PELT.dense)} * peltMean, 8.0 / uPelt.x );
	peltCover = mix( peltCover, peltMean, peltFar );
	// the undercoat is solid, so no skin shows between the roots
	peltDeep = step( 0.5, vPeltLook.z );
	peltCover = max( peltCover, peltDeep );
	// toward bare skin the hair thins out as well as shortens
	// seen edge-on a layer is a row of dots, not hair: toward the outline the upper layers thin out, and the cards of fur.js draw the strands there
	float peltFace = abs( dot( normalize( vViewPosition ), normalize( vNormal ) ) );
	peltCover *= mix( 1.0, smoothstep( ${f(PELT.turn[0])}, ${f(PELT.turn[1])}, peltFace ), smoothstep( 0.05, 0.4, peltT ) );
	diffuseColor.a = peltCover * smoothstep( 0.0, 0.0035, vPeltLook.w ) * uPelt.y;
#ifdef PELT_SAMPLES
	if ( diffuseColor.a < 0.04 ) discard;
#else
	if ( diffuseColor.a < 0.5 ) discard;
#endif
	// the coat at the root. The baked file holds the painted coat too, where the bake has no view (its alpha is the bake's cover alone): a tone from
	// the corners of a large triangle would draw a patch's edge as a wedge. Until the file is there, and on a surface with no chart, the corners' tone
	vec4 peltBaked = texture2D( uDogAtlas, vDogUv );
	// no hair of hers is blue: a cool cast in the baked coat is light
	peltBaked.rgb = min( peltBaked.rgb, peltBaked.r * vec3( 1.0, 1.02, 1.0 ) );
	float peltHas = step( 1.5, float( textureSize( uDogAtlas, 0 ).x ) ) * step( ${f(NONE)}, max( vDogUv.x, vDogUv.y ) );
	if ( vPeltLook.y > 0.5 ) {
		float peltEar = dot( peltBaked.rgb, vec3( 0.3333 ) );
		peltBaked.rgb *= min( 1.0, ( 0.018 + 0.6 * max( 0.0, peltEar - 0.018 ) ) / max( peltEar, 1.0e-4 ) );
	}
	vec3 peltC = vPeltTone + ( peltBaked.rgb - vPeltTone ) * peltHas;
	float peltLum = dot( peltC, vec3( 0.3333 ) );
	float peltHue = ( max( peltC.r, max( peltC.g, peltC.b ) ) - min( peltC.r, min( peltC.g, peltC.b ) ) ) / max( peltLum, 1.0e-3 );
	// where the painted coat is black too, a brighter grey is light as well
	float peltInk = 1.0 - smoothstep( 0.02, 0.08, dot( vPeltTone, vec3( 0.3333 ) ) );
	peltC = mix( peltC, ${v3(FUR.black)}, vPeltBody * ( 1.0 - smoothstep( mix( ${f(PELT.grey[0])}, 0.3, peltInk ), mix( ${f(PELT.grey[1])}, 0.6, peltInk ), peltLum ) ) * ( 1.0 - smoothstep( 0.35, 0.8, peltHue ) ) );
	peltC += ${f(PELT.coal)} * ( peltId * peltId * ( 1.0 - peltDeep ) * peltT + 0.5 * ( peltLock - 0.35 ) ) * ( 1.0 - smoothstep( 0.02, 0.1, peltLum ) );
	peltC = max( peltC, vec3( 0.004 ) );
	// long hair shades its own roots, short hair hardly; no two strands are one tone
	float peltLong = smoothstep( 0.003, 0.014, vPeltLook.w );
	float peltShade = mix( mix( ${f(PELT.under[0])}, ${f(PELT.under[1])}, peltLong ), 1.0, smoothstep( ${f(PELT.base)}, 0.75, peltT ) );
	peltShade = mix( peltShade, 1.0, ${f(PELT.pale)} * smoothstep( 0.12, 0.5, dot( peltC, vec3( 0.3333 ) ) ) );
	peltShade *= 1.0 + ${f(PELT.vary)} * ( peltId - 0.5 ) * ( 1.0 - peltFar ) * ( 1.0 - peltDeep );
	peltShade *= 1.0 + ${f(PELT.locks)} * ( peltLock - 0.5 ) * peltLong;
	if ( vPeltWave > 0.05 ) {
		// where this part of the hair lies, not where it is rooted: the layers over one place share one crest
		vec3 peltHere = vDogBind + peltWay * ( vPeltRun * peltT );
		float peltAlongIt = dot( peltHere, peltWay );
		float peltLockWide = peltNoise( ( peltHere - peltWay * ( peltAlongIt * 0.7 ) ) * ${f(1 / PELT.crimp[1])} + 21.0 );
		peltCrest = vPeltWave * sin( 6.2832 * ( peltAlongIt * ${f(1 / PELT.crimp[0])} + 2.6 * peltLockWide ) );
		peltCrest *= smoothstep( 0.45, 0.8, vPeltWave ) * smoothstep( 0.007, 0.018, vPeltLook.w );
		peltShade *= 1.0 + ${f(PELT.crimp[2])} * ( peltCrest - 0.3 * abs( peltCrest ) ) * ( 1.0 - 0.5 * peltDeep );
	}
	peltC *= mix( vec3( 1.0 ), ${v3(FUR.white)}, smoothstep( 0.2, 0.6, dot( peltC, vec3( 0.3333 ) ) ) );
	diffuseColor.rgb = peltC * vPeltLook.x * mix( peltShade, 1.0, uPelt.z );
`;
// light falls on a strand as on the coat it lies in, a little differently on each
const NORMAL = `
#include <normal_fragment_maps>
	vec3 peltAlong = normalize( vPeltDir );
	normal = normalize( normal + cross( normal, peltAlong ) * ( ${f(PELT.tilt)} * ( peltId - 0.5 ) * ( 1.0 - peltFar ) * ( 1.0 - peltDeep ) ) );
`;
// Hair scatters what a smooth coat would mirror: no broad highlight, a narrow sheen across the lay in the sun and under the sky, light
// through the tips at the outline. The sun's share is read back from the diffuse light, so shadow and canopy shade hold for the sheen too.
const SHINE = `
#include <lights_fragment_end>
${SKYLIGHT}	float peltDark = 1.0 - smoothstep( 0.01, 0.1, dot( diffuseColor.rgb, vec3( 0.3333 ) ) );
	float peltNear = ( 1.0 - peltFar ) * ( 1.0 - peltDeep );
	float peltGlint = mix( ${f(PELT.sheen[2])}, ${f(PELT.glint[0])} * mix( 1.0, 3.0 * peltId * peltId, 0.4 ), peltNear );
	// an ear is seen flat on: its strands glint less one by one, its waves carry the light
	peltGlint *= mix( 1.0, 0.55, step( 0.5, vPeltLook.y ) );
	peltGlint *= 1.0 + ${f(PELT.crimp[3])} * max( 0.0, peltCrest ) * max( 0.0, peltCrest );
	vec3 peltTint = mix( diffuseColor.rgb * ${f(PELT.sheen[1])} * 8.0 + vec3( ${f(PELT.sheen[1])} ), vec3( 0.84, 0.9, 1.0 ) * peltGlint, peltDark ) * ( 0.35 + 0.65 * vPeltLay.w ) * ( 1.0 - peltDeep );
	float peltShift = ( peltId - 0.5 ) * ${f(PELT.glint[1])} * peltNear;
	vec3 peltEye = normalize( vViewPosition );
	vec3 peltOut = reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 1.0e-4 ) );
	vec3 peltSky = reflectedLight.indirectDiffuse / max( diffuseColor.rgb, vec3( 1.0e-4 ) );
	reflectedLight.directSpecular = vec3( 0.0 );
	reflectedLight.indirectSpecular = vec3( 0.0 );
#if NUM_DIR_LIGHTS > 0
	float peltAcross = dot( peltAlong, normalize( directionalLights[ 0 ].direction + peltEye ) ) + peltShift;
	reflectedLight.directSpecular = peltOut * peltTint * ( 3.1416 * pow( max( 0.0, 1.0 - peltAcross * peltAcross ), ${f(PELT.sheen[0])} ) );
	// no hair is lit harder than the cards over it (fur.js): in a fleck of sun white hair keeps its strands
	vec3 peltSun = directionalLights[ 0 ].color;
	#if NUM_DIR_LIGHTS > 1
	peltSun = max( peltSun, directionalLights[ 1 ].color );
	#endif
	reflectedLight.directDiffuse = min( reflectedLight.directDiffuse, peltSun * diffuseColor.rgb * ${f(FUR.most)} );
#endif
	float peltUp = dot( peltAlong, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz + peltEye ) ) + peltShift;
	reflectedLight.indirectSpecular = peltSky * peltTint * ( ${f(PELT.sheen[3])} * 3.1416 * pow( max( 0.0, 1.0 - peltUp * peltUp ), ${f(PELT.sheen[0] * 0.5)} ) );
	float peltRim = 1.0 - abs( dot( peltEye, normal ) );
	reflectedLight.indirectDiffuse *= 1.0 + ${f(PELT.rim)} * peltRim * peltRim * peltRim * vPeltLay.w;
`;

function peltLook(shader, renderer) {
  Object.assign(shader.uniforms, this.userData.pelt);
  // a canvas without multisampling cannot show a strand's soft edge: the strand is cut at its edge there, as the cards are
  const sampled = !renderer || !renderer.getContextAttributes || renderer.getContextAttributes().antialias !== false;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${FLESH_PARS}`)
    .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${FLESH_VERTEX}\n${LAYER}`)
    .replace('#include <project_vertex>', FOLD);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${sampled ? '#define PELT_SAMPLES' : ''}\n${FRAGMENT_PARS}`)
    .replace('#include <map_fragment>', STRANDS)
    .replace('#include <alphatest_fragment>', '')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 1.0;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
    .replace('#include <normal_fragment_maps>', NORMAL)
    .replace('#include <lights_fragment_end>', SHINE);
}

// The pelt's own numbers for every vertex of the skin, the same for a figure: length, lay, lift, flex, region, tone. Bare skin has length 0.
function* coatSteps(figure) {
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
  const at = new Float32Array(n * 4);
  const tone = new Float32Array(n * 3);
  const regions = boneRegions(skeleton);
  const headBones = new Uint8Array(skeleton.bones.length);
  for (const b of skeleton.bones) {
    let up = b;
    while (up && up.name !== 'head') up = up.parentIndex < 0 ? null : skeleton.bones[up.parentIndex];
    headBones[b.index] = up ? 1 : 0;
  }
  const hair = [0, 0, 0, 0];
  const paint = [0, 0, 0, 0, 0];
  const bare = [];
  const long = new Float32Array(n);
  const tufty = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = P[i * 3];
    const y = P[i * 3 + 1];
    const z = P[i * 3 + 2];
    const part = Math.round(LOOK[i * 4]);
    hairAt(coat, x, y, z, part, hair);
    coatAt(coat, x, y, z, part, paint);
    for (let k = 0; k < 3; k++) tone[i * 3 + k] = paint[k];
    let head = 0;
    let best = 0;
    let bone = 0;
    for (let k = 0; k < 4; k++) {
      const w = SW[i * 4 + k];
      head += w * headBones[SI[i * 4 + k]];
      if (w > best) {
        best = w;
        bone = SI[i * 4 + k];
      }
    }
    const fur = hair[0] > 0 && paint[4] > 0.5;
    if (!fur) {
      bare.push(x, y, z);
      continue;
    }
    const grown = smooth(0.02, 0.04, hair[0]);
    let len = Math.min(PELT.len[1], Math.max(PELT.len[0], PELT.len[0] + (hair[0] - PELT.short) * PELT.len[2]));
    len *= 1 - (1 - PELT.head) * head;
    len *= PELT.trim[ZONES[hair[3]]] || 1;
    if (part === PART.ear) len = PELT.ear + PELT.earEnd * smooth(coat.ear[1], coat.ear[0], y) ** 1.5;
    long[i] = part === PART.ear ? 1 : grown;
    tufty[i] = hair[1] * smooth(0.012, 0.022, hair[0]) * (1 - head);
    lay[i * 4 + 3] = len;
    at[i * 4] = regions[bone];
    at[i * 4 + 1] = (PELT.lift[0] + (PELT.lift[1] - PELT.lift[0]) * smooth(PELT.short, 0.014, hair[0]) + PELT.lift[2] * long[i]) * (part === PART.ear ? 0.6 : 1 - (1 - PELT.sleek) * head);
    at[i * 4 + 2] = PELT.flex[0] + PELT.flex[1] * long[i];
    at[i * 4 + 3] = hash3(x * 977, y * 977, z * 977);
    // short steps: the first build runs before the engine has made this loop quick
    if ((i & 63) === 63) yield 0;
  }
  // toward bare skin the hair shortens to nothing: the nose, the lips and the lids keep their own edge
  const reach = PELT.bare * PELT.bare;
  for (let i = 0; i < n; i++) {
    if (lay[i * 4 + 3] === 0) continue;
    let near = reach;
    for (let b = 0; b < bare.length; b += 3) {
      const dx = P[i * 3] - bare[b];
      const dy = P[i * 3 + 1] - bare[b + 1];
      const dz = P[i * 3 + 2] - bare[b + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < near) near = d;
    }
    lay[i * 4 + 3] *= smooth(0.0015, PELT.bare, Math.sqrt(near));
    if ((i & 31) === 31) yield 0;
  }
  // the lay: the coat's flow laid into the skin, pulled down by its own weight, wandering a little from patch to patch
  for (let i = 0; i < n; i++) {
    if (lay[i * 4 + 3] === 0) continue;
    const nx = N[i * 3];
    const ny = N[i * 3 + 1];
    const nz = N[i * 3 + 2];
    const droop = PELT.droop[0] + PELT.droop[1] * long[i] + (Math.round(LOOK[i * 4]) === PART.ear ? 1 : 0);
    let fx = FLOW[i * 3];
    let fy = FLOW[i * 3 + 1] - droop;
    let fz = FLOW[i * 3 + 2];
    let d = fx * nx + fy * ny + fz * nz;
    fx -= nx * d;
    fy -= ny * d;
    fz -= nz * d;
    let l = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (l < 0.15) {
      // the flow stands on the skin here (a tip, a front): the hair lies back along her, or down
      fx = -1;
      fy = -0.3;
      fz = 0;
      d = fx * nx + fy * ny + fz * nz;
      fx -= nx * d;
      fy -= ny * d;
      fz -= nz * d;
      l = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (l < 0.05) {
        fx = ny;
        fy = -nx;
        fz = 0;
        l = Math.sqrt(fx * fx + fy * fy) || 1;
      }
    }
    fx /= l;
    fy /= l;
    fz /= l;
    // turned about the normal by the patch's angle
    const a = layTurn(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], Math.round(LOOK[i * 4]) === PART.ear ? 0 : tufty[i]);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const bx = ny * fz - nz * fy;
    const by = nz * fx - nx * fz;
    const bz = nx * fy - ny * fx;
    lay[i * 4] = fx * c + bx * s;
    lay[i * 4 + 1] = fy * c + by * s;
    lay[i * 4 + 2] = fz * c + bz * s;
    if ((i & 127) === 127) yield 0;
  }
  // a layer is the triangles that carry hair at any corner and are of the coat at every corner
  const index = g.index.array;
  const kept = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t];
    const b = index[t + 1];
    const c = index[t + 2];
    const pa = Math.round(LOOK[a * 4]);
    const pb = Math.round(LOOK[b * 4]);
    const pc = Math.round(LOOK[c * 4]);
    const coatOnly = (pa === PART.fur || pa === PART.ear) && (pb === PART.fur || pb === PART.ear) && (pc === PART.fur || pc === PART.ear);
    if (coatOnly && Math.max(lay[a * 4 + 3], lay[b * 4 + 3], lay[c * 4 + 3]) > 0) kept.push(a, b, c);
    if (t % 3072 === 3069) yield 0;
  }
  return { lay, at, tone, index: new index.constructor(kept) };
}

// The pelt in steps, for the trail's pacer: yields between a few ms of work, returns what createPelt returns.
// figure: figure.js; fur: fur.js, whose springs and air the layers lean with (without it the pelt hangs still); tier: desktop, phone or low.
export function* peltSteps({ figure, fur = null, tier = 'desktop' }) {
  const t0 = performance.now();
  const made = yield* coatSteps(figure);
  const skin = figure.mesh.geometry;
  // the skin's own buffers, drawn again: only the pelt's numbers and its list of triangles are new
  const geometry = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'dogLook', 'skinIndex', 'skinWeight']) geometry.setAttribute(name, skin.attributes[name]);
  geometry.setAttribute('peltLay', new BufferAttribute(made.lay, 4));
  geometry.setAttribute('peltAt', new BufferAttribute(made.at, 4));
  geometry.setAttribute('peltTone', new BufferAttribute(made.tone, 3));
  geometry.setIndex(new BufferAttribute(made.index, 1));
  const most = PELT.layers[tier] || PELT.layers.desktop;
  const least = PELT.least[tier] || PELT.least.desktop;
  const perPixel = PELT.perPixel[tier] || PELT.perPixel.desktop;
  const wide = Math.min(most - 1, PELT.wide[tier] || PELT.wide.desktop);
  geometry.instanceCount = most;
  // drawn a hair's breadth toward the lens: where the hair has drawn in to nothing the undercoat lies in the skin's own plane
  const material = new MeshStandardMaterial({ name: 'dogPelt', roughness: 1, metalness: 0, alphaTest: 0.5, alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 });
  // as the cards: a strand's cover goes to the samples of the pixel, and the alpha that is already in the picture stays
  material.defines.PELT_TAPS = PELT.taps[tier] || PELT.taps.desktop;
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = OneFactor;
  material.blendDst = ZeroFactor;
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
  const level = new Float32Array([most - 1, 1, 0, most - 1]);
  const reach = new Float32Array([1, 1, 0]);
  const taps = PELT.taps[tier] || PELT.taps.desktop;
  const shared = fur ? fur.material.userData.fur : null;
  material.userData.pelt = {
    uPelt: { value: level },
    uPeltReach: { value: reach },
    uDogAtlas: figure.atlas ? figure.atlas.uniform : { value: null },
    uDogFlesh: figure.flesh || fleshUniform(),
    uFurLag: shared ? shared.uFurLag : { value: new Float32Array(REGIONS.length * 4) },
    uFurAir: shared ? shared.uFurAir : { value: new Float32Array([1, 0, 0]) },
    uFurClock: shared ? shared.uFurClock : { value: new Float32Array(2) },
  };
  material.onBeforeCompile = peltLook;
  yield 0;
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'dogPelt';
  // as the body: the pose moves every vertex
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  figure.group.add(mesh);
  mesh.bind(figure.skeleton, figure.mesh.bindMatrix);
  const perLayer = made.index.length / 3;
  // what was last drawn: the layers, the strand layers asked for, the triangles, the pixels a metre at her place. Kept in an array of
  // numbers and read through the names: a fraction written to a field of an object is a number allocated every frame
  const said = new Float64Array([most, most - 1, most * perLayer, 0, -1]);
  const state = {
    get layers() { return said[0]; },
    get lod() { return said[1]; },
    get triangles() { return said[2]; },
    get px() { return said[3]; },
  };

  // The layers for a lens and a picture `height` pixels high: by how many pixels the coat stands off her skin. Numbers only.
  function aim(camera, height) {
    const c = camera.matrixWorld.elements;
    const m = mesh.matrixWorld.elements;
    const dx = c[12] - m[12];
    const dy = c[13] - m[13];
    const dz = c[14] - m[14];
    const p = camera.projectionMatrix.elements;
    // pixels per metre at her place; a lens without perspective has one scale everywhere
    const px = p[15] === 0 ? (p[5] * height * 0.5) / Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.05) : p[5] * height * 0.5;
    // the cap of a wide shot follows her share of the picture, not its pixels: a larger screen does not spend the trail's triangles
    let near = Math.min(1, Math.max(0, (px / height - PELT.near[0]) / (PELT.near[1] - PELT.near[0])));
    near = near * near * (3 - 2 * near);
    let lod = Math.min(wide + (most - 1 - wide) * near, Math.max(least, px * PELT.rise * perPixel));
    let far = 1 - Math.min(1, Math.max(0, (px - PELT.gone) / (PELT.full - PELT.gone)));
    far = far * far * (3 - 2 * far);
    // a held count is read from the array of numbers too: a value that may be null, mixed in here, makes the count a number on the heap
    if (said[4] >= 0) {
      lod = said[4];
      far = 0;
    }
    // the strand layers and the undercoat after them
    const count = far >= 1 || lod <= 0 ? 0 : Math.ceil(lod) + 1;
    lod = Math.max(lod, 1e-3);
    // written only when it changes: the field holds a fraction-capable number, and a write to it makes a new one
    if (geometry.instanceCount !== count) geometry.instanceCount = count;
    level[0] = lod;
    // over the last of the way out the pelt thins to nothing, so the skin under it is not uncovered in one frame
    level[1] = 1 - Math.min(1, Math.max(0, (far - PELT.thin) / (1 - PELT.thin)));
    level[2] = far;
    level[3] = count - 1;
    // what these layers can show of a hair: its places along the lay close enough to join, its layers close enough to merge
    let seen = Math.min(1, Math.max(0, (px - PELT.seen[0]) / (PELT.seen[1] - PELT.seen[0])));
    seen = seen * seen * (3 - 2 * seen);
    reach[0] = (PELT.bead * lod * taps) / Math.max(seen, 1e-3);
    reach[1] = (PELT.gap * lod) / Math.max(px, 1);
    reach[2] = Math.max(0, Math.log2(PELT.grain / (Math.max(px, 1) * PELT.cell)));
    said[0] = count;
    said[1] = lod;
    said[2] = count * perLayer;
    said[3] = px;
  }
  mesh.onBeforeRender = function (renderer, scene, camera) {
    const target = renderer.getRenderTarget();
    aim(camera, target ? target.height : renderer.domElement.height);
  };

  // Holds the count of strand layers (for pictures and tests); null gives it back to the distance.
  function hold(layers) {
    said[4] = layers === null || layers === undefined ? -1 : Math.min(most - 1, Math.max(0, layers));
  }

  // Hands the renderer its buffers and program back and keeps the pelt on her: they are sent again at the next draw.
  function release() {
    geometry.dispose();
    material.dispose();
  }

  function dispose() {
    if (mesh.parent) mesh.parent.remove(mesh);
    release();
  }

  const counts = { layers: most, perLayer, triangles: most * perLayer, vertices: made.lay.length / 4, drawCalls: 1, programs: 1, textures: 0, buildMs: performance.now() - t0 };
  return { mesh, material, materials: [material], geometry, state, counts, aim, hold, release, dispose };
}

// The same in one go.
export function createPelt(options) {
  const it = peltSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

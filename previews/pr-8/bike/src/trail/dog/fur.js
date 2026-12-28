// Owner: fiona fur. Fiona's coat as hair cards: ribbons rooted on the figure's skin and skinned with it, turned to the lens about their own length,
// cut by a strand pattern made here from a seeded generator, bent by the air and by springs that trail her motion.

import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RGBAFormat, SkinnedMesh, UnsignedByteType } from 'three';
import { lcg } from '../rng.js';
import { LIN, PART, ZONES, coatAt, hairAt } from './shape.js';

const SLICE_MS = 2; // a build step hands back once it has run this long
const SIZE = 512; // the strand pattern: columns of 64 texels, the root of a hair at the top of its tile
// Kinds of lock: the column, the height of a tile (as long for its width as the hair it is for, so strands stay as sharp along as across),
// the first tile down the column and how many there are to choose from.
const T = {
  curl: { col: 0, h: 256, at: 0, n: 2 },
  ringlet: { col: 1, h: 256, at: 0, n: 2 },
  wave: { col: 2, h: 256, at: 0, n: 2 },
  lock: { col: 3, h: 256, at: 0, n: 2 },
  feather: { col: 4, h: 128, at: 0, n: 4 },
  fringe: { col: 5, h: 128, at: 0, n: 4 },
  wisp: { col: 6, h: 64, at: 0, n: 4 },
  fuzz: { col: 6, h: 64, at: 4, n: 4 },
  tuft: { col: 7, h: 64, at: 0, n: 4 },
  sparse: { col: 7, h: 64, at: 4, n: 3 },
  line: { col: 7, h: 64, at: 7, n: 1 },
};
const TILE_W = 64;

export const REGIONS = ['head', 'earL', 'earR', 'neck', 'chest', 'body', 'foreL', 'foreR', 'hindL', 'hindR', 'tail'];
const REGION = Object.fromEntries(REGIONS.map((n, i) => [n, i]));

export const FUR = {
  budget: { desktop: 5000, phone: 5000, low: 1000 },
  // the trail's breeze in m/s, along the way the foliage sways
  breeze: [1.12, 0, 0.84],
  alpha: 0.42,
  roughness: 0.66,
  // the ripple that runs along her with the air: rad per m, rad per s, and its second, quicker part
  ripple: { k: 9, w: 5.2, k2: 2.3, w2: 9.1, gain: 0.5 },
  // flutter: rad per s and its spread from hair to hair, the lean it adds at full air
  flutter: { w: 26, spread: 14, gain: 0.16 },
  // long hair hangs as it was grown, whichever way the bone under it turns: the flex that starts at, how fast it grows with flex, its most
  hang: [0.4, 1.6, 0.9],
  // hair this limp is lit from above on its outer face, not from the skin it is rooted on
  limp: 0.65,
  // the gust of the foliage (foliage.js trailSway), as a share of the steady air
  gust: 0.6,
  // the most a spring may lean a hair (1 is 45 degrees at the tip), the air that gives full flutter (m/s), the ripple per m/s and its most
  maxLean: 1.25,
  fullAir: 8,
  ripplePer: 0.05,
  rippleMost: 0.3,
  // a step this far (m) or this long (s) is a jump: the springs start again
  jump: [1.5, 0.25],
};

// Per zone of shape.js ZONES: cards on the whole coat and on the low tier, segments on each, the hair's length as multiples of hairAt's, the card's
// half width (m), its lift off the skin (rad), how far it turns to hang (0..1), how far the air bends it, its sideways sway, spread of its heading,
// how far it hides where the skin under it faces the lens (short hair shows at the outline only), tiles.
const STYLE = {
  body: { n: [336, 0], segs: [1, 1], len: [1.2, 1.9], half: 0.006, lift: 0.16, droop: 0.12, flex: 0.3, sway: 0, yaw: 0.35, fin: 1, tiles: ['wisp', 'fuzz'] },
  face: { n: [100, 20], segs: [1, 1], len: [1, 1.7], half: 0.007, lift: 0.22, droop: 0.2, flex: 0.3, sway: 0, yaw: 0.4, fin: 0.8, tiles: ['fuzz', 'wisp'] },
  crown: { n: [112, 30], segs: [2, 1], len: [0.45, 0.8], half: 0.006, lift: 0.12, droop: 0.45, flex: 0.5, sway: 0.05, yaw: 0.45, fin: 0.8, tiles: ['wisp', 'wisp', 'sparse'] },
  ear: { n: [166, 60], segs: [4, 3], len: [0.85, 1.25], half: 0.013, lift: 0.16, droop: 1, flex: 1, sway: 0.1, yaw: 0.3, fin: 0, tiles: ['curl', 'curl', 'ringlet'] },
  ruff: { n: [80, 20], segs: [3, 2], len: [1, 1.6], half: 0.012, lift: 0.5, droop: 0.9, flex: 0.8, sway: 0.1, yaw: 0.45, fin: 0, tiles: ['wave', 'lock'] },
  bib: { n: [80, 30], segs: [3, 2], len: [1, 1.5], half: 0.013, lift: 0.5, droop: 0.9, flex: 0.85, sway: 0.1, yaw: 0.4, fin: 0, tiles: ['wave', 'lock', 'lock'] },
  belly: { n: [40, 0], segs: [2, 2], len: [0.9, 1.3], half: 0.01, lift: 0.3, droop: 1, flex: 0.7, sway: 0.06, yaw: 0.3, fin: 0, tiles: ['fringe', 'feather'] },
  foreFeather: { n: [52, 12], segs: [2, 2], len: [0.8, 1.2], half: 0.01, lift: 0.5, droop: 0.7, flex: 0.8, sway: 0.08, yaw: 0.3, fin: 0, tiles: ['feather', 'feather', 'fringe'] },
  breeches: { n: [60, 16], segs: [2, 2], len: [0.8, 1.2], half: 0.011, lift: 0.5, droop: 0.7, flex: 0.8, sway: 0.08, yaw: 0.35, fin: 0, tiles: ['feather', 'feather', 'fringe'] },
  hock: { n: [20, 0], segs: [1, 1], len: [0.9, 1.3], half: 0.007, lift: 0.4, droop: 0.5, flex: 0.5, sway: 0, yaw: 0.3, fin: 0.5, tiles: ['wisp'] },
  paw: { n: [56, 0], segs: [1, 1], len: [0.9, 1.4], half: 0.008, lift: 0.3, droop: 0.3, flex: 0.3, sway: 0, yaw: 0.5, fin: 0.6, tiles: ['tuft', 'fuzz'] },
  tail: { n: [40, 0], segs: [1, 1], len: [0.9, 1.4], half: 0.008, lift: 0.3, droop: 0.3, flex: 0.5, sway: 0, yaw: 0.35, fin: 0.7, tiles: ['wisp', 'fuzz'] },
  plume: { n: [70, 30], segs: [3, 2], len: [0.55, 0.9], half: 0.013, lift: 0.25, droop: 0.9, flex: 1, sway: 0.1, yaw: 0.35, fin: 0, tiles: ['lock', 'wave'] },
};
// whiskers are placed, not scattered: so many a side on the whole coat and on the low tier, their length (m)
const WHISKER = { n: [7, 4], segs: [3, 2], len: [0.03, 0.046], half: 0.0014, droop: 0.22, flex: 0.6 };

// The bone each region's hair hangs from and a point on it (m, the bone's frame), the reach of the hair there (m), the spring's frequency (Hz)
// and damping ratio, and the lean the air gives per m/s.
const SPRINGS = {
  head: { bone: 'head', at: [0.03, 0.03, 0], reach: 0.03, hz: 5, zeta: 0.5, air: 0.05 },
  earL: { bone: 'ear2L', at: [0, -0.04, 0], reach: 0.08, hz: 2.4, zeta: 0.28, air: 0.11 },
  earR: { bone: 'ear2R', at: [0, -0.04, 0], reach: 0.08, hz: 2.4, zeta: 0.28, air: 0.11 },
  neck: { bone: 'neck', at: [0.03, -0.03, 0], reach: 0.05, hz: 3.4, zeta: 0.35, air: 0.08 },
  chest: { bone: 'chest', at: [0.1, -0.08, 0], reach: 0.06, hz: 3, zeta: 0.32, air: 0.09 },
  body: { bone: 'loin', at: [0.04, 0, 0], reach: 0.025, hz: 5.5, zeta: 0.5, air: 0.04 },
  foreL: { bone: 'forearmL', at: [-0.015, -0.05, 0], reach: 0.035, hz: 4.2, zeta: 0.4, air: 0.07 },
  foreR: { bone: 'forearmR', at: [-0.015, -0.05, 0], reach: 0.035, hz: 4.2, zeta: 0.4, air: 0.07 },
  hindL: { bone: 'shankL', at: [-0.02, 0.02, 0], reach: 0.04, hz: 4, zeta: 0.4, air: 0.07 },
  hindR: { bone: 'shankR', at: [-0.02, 0.02, 0], reach: 0.04, hz: 4, zeta: 0.4, air: 0.07 },
  tail: { bone: 'tail2', at: [-0.03, -0.03, 0], reach: 0.07, hz: 2.2, zeta: 0.26, air: 0.12 },
};
// which region a bone's hair moves with; a bone not named here moves with its parent's
const BONE_REGION = {
  pelvis: 'body', loin: 'body', chest: 'chest', neck: 'neck', head: 'head', ear1L: 'earL', ear1R: 'earR', tail1: 'tail',
  upperArmL: 'foreL', upperArmR: 'foreR', thighL: 'hindL', thighR: 'hindR',
};
const ZONE_REGION = { ruff: 'neck', bib: 'chest', belly: 'body' };

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(6)));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Math.hypot makes an array of its arguments on every call: this is for the frame path
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

const VERTEX_PARS = `
attribute vec3 furRoot;
attribute vec3 furTan;
attribute vec4 furCard;
attribute vec3 furBend;
uniform vec4 uFurLag[ ${REGIONS.length} ];
uniform vec3 uFurAir;
uniform vec2 uFurClock;
varying vec2 vFurUv;
varying vec3 vFurT;
varying vec3 vFurW;
vec3 furDir;
float furShow;
`;
// furCard: how far along the hair (0 root to 1 tip), the signed half width (m), the region, a number of its own; furBend: flex, length (m), fin.
// Long hair keeps the way it was grown to hang, short hair turns with its skin; the lean turns it about its root; bendPoint is the same in numbers.
const BEND = `
	vec3 furBase = ( skinMatrix * vec4( furRoot, 1.0 ) ).xyz;
	vec3 furGrown = position - furRoot;
	float furHang = clamp( ( furBend.x - ${f(FUR.hang[0])} ) * ${f(FUR.hang[1])}, 0.0, ${f(FUR.hang[2])} ) * furCard.x;
	vec3 furAxis = normalize( mix( ( skinMatrix * vec4( furTan, 0.0 ) ).xyz, furTan, furHang ) );
	vec4 furLag = uFurLag[ int( furCard.z + 0.5 ) ];
	float furPhase = ${f(FUR.ripple.k)} * dot( furRoot, uFurAir ) + furCard.w;
	float furRipple = sin( furPhase - ${f(FUR.ripple.w)} * uFurClock.x ) + ${f(FUR.ripple.gain)} * sin( ${f(FUR.ripple.k2)} * furPhase - ${f(FUR.ripple.w2)} * uFurClock.x );
	float furShake = sin( ( ${f(FUR.flutter.w)} + ${f(FUR.flutter.spread)} * fract( furCard.w * 7.31 ) ) * uFurClock.x + 40.0 * furCard.w + 5.0 * furCard.x );
	vec3 furPush = furLag.xyz + uFurAir * ( uFurClock.y * furRipple ) + cross( furAxis, uFurAir ) * ( ${f(FUR.flutter.gain)} * furLag.w * furShake );
	vec3 furBent = mix( transformed - furBase, furGrown, furHang ) + furPush * ( furBend.x * furCard.x * furCard.x * furBend.y );
	// never back into the skin it grows from
	furBent -= objectNormal * min( 0.0, dot( furBent, objectNormal ) );
	furBent *= length( furGrown ) / max( length( furBent ), 1.0e-6 );
	furDir = normalize( furAxis + furPush * ( 2.0 * furBend.x * furCard.x ) );
	// short hair shows at the outline: where the skin under it faces the lens it draws back into the coat
	vec3 furSee = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( - ( modelViewMatrix * vec4( furBase, 1.0 ) ).xyz );
	furShow = 1.0 - step( 0.01, furBend.z ) * smoothstep( 1.1 - 0.9 * furBend.z, 1.45 - 0.9 * furBend.z, abs( dot( normalize( transformedNormal ), furSee ) ) );
	transformed = furBase + furBent * furShow;
	vNormal = normalize( vNormal + viewMatrix[ 1 ].xyz * ( 0.1 * step( ${f(FUR.limp)}, furBend.x ) * smoothstep( 0.03, 0.3, dot( color.rgb, vec3( 0.3333 ) ) ) ) );
	// a mass of hanging hair is lit as one face turned to the lens: lit lock by lock from the skin it grows on, it glitters
	vNormal = normalize( mix( vNormal, furSee, 0.6 * step( ${f(FUR.limp)}, furBend.x ) ) );
`;
// a ribbon has no side of its own: it is widened across the line of sight, and a hair that points at the lens has no side to show
const PROJECT = `
	vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
	vec3 furAlong = normalize( ( modelViewMatrix * vec4( furDir, 0.0 ) ).xyz );
	vec3 furEye = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( - mvPosition.xyz );
	vec3 furWide = cross( furAlong, furEye );
	float furTurn = length( furWide );
	furWide /= max( furTurn, 1.0e-4 );
	mvPosition.xyz += furWide * ( furCard.y * furShow * smoothstep( 0.05, 0.4, furTurn ) * length( modelViewMatrix[ 0 ].xyz ) );
	gl_Position = projectionMatrix * mvPosition;
	vFurUv = uv;
	vFurT = vec3( furCard.x, sign( furCard.y ), furShow );
	vFurW = furWide;
`;
const FRAGMENT_PARS = `
uniform sampler2D uFurMap;
varying vec2 vFurUv;
varying vec3 vFurT;
varying vec3 vFurW;
vec4 furTex;
`;
// strands while they are wider than a pixel, the lock they make once they are not; paler toward the tip, where the hair is thin
const STRANDS = `
	furTex = texture2D( uFurMap, vFurUv );
	float furPx = fwidth( vFurUv.x ) * ${f(SIZE)};
	float furFar = smoothstep( 0.9, 2.6, furPx );
	// a lock a few pixels wide is a blade of its own shape, since a pattern that small flickers; the sparse tiles (fine hairs, whiskers) thin out instead
	float furSparse = step( ${f(T.sparse.col * TILE_W / SIZE)}, vFurUv.x ) * step( ${f(T.sparse.at * T.sparse.h / SIZE)}, vFurUv.y );
	float furBlade = min( 1.0, 1.7 * ( 1.0 - vFurT.y * vFurT.y ) * ( 1.0 - vFurT.x * vFurT.x * vFurT.x ) );
	diffuseColor.a *= mix( mix( furTex.r, furTex.a, furFar * ( 1.0 - furSparse ) ), furBlade, smoothstep( 5.0, 11.0, furPx ) * ( 1.0 - furSparse ) ) * ( 1.0 - furSparse * smoothstep( 12.0, 22.0, furPx ) ) * smoothstep( 0.0, 0.6, vFurT.z );
	diffuseColor.rgb *= mix( 0.62, 1.0, mix( furTex.g, 0.85, furFar ) ) * mix( mix( 0.82, 1.0, vFurT.x ), 0.97, furFar );
	// hair stands in more light than the coat under it
	diffuseColor.rgb *= 0.86;
	furTex.a = 1.0 - furFar;
`;
// the skin's normal at the root, rounded across the lock and tipped along it by its waves: the sheen follows the strands
const NORMAL = `
	float faceDirection = 1.0;
	vec3 normal = normalize( vNormal );
	// a ribbon is seen from both sides: hair rooted on skin that faces away is lit as the hair beside it
	vec3 furToLens = normalize( vViewPosition );
	normal -= 2.0 * min( 0.0, dot( normal, furToLens ) ) * furToLens;
	vec3 furAcross = normalize( vFurW );
	normal = normalize( normal + ( furAcross * ( 0.3 * vFurT.y ) + cross( normalize( vViewPosition ), furAcross ) * ( 1.1 * ( furTex.b - 0.5 ) ) ) * furTex.a );
	vec3 nonPerturbedNormal = normal;
`;
// as the coat under it (figure.js): light at grazing angles, and black hair that stays black in a warm sun
const RIM = `
	float furRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
	totalEmissiveRadiance += diffuseColor.rgb * 0.07 * furRim * furRim * furRim;
`;
const MATTE = `
	float furDark = 1.0 - smoothstep( 0.01, 0.1, dot( diffuseColor.rgb, vec3( 0.3333 ) ) );
	vec3 furSheen = mix( 0.28, 0.36, furDark ) * mix( vec3( 1.0 ), vec3( 0.6, 0.75, 1.0 ), furDark ) * mix( 0.5, mix( 0.4, 1.8, furTex.g ), furTex.a );
	reflectedLight.directSpecular *= furSheen;
	reflectedLight.indirectSpecular *= furSheen;
#if NUM_DIR_LIGHTS > 0
	// hair scatters the sun: no lock is lit harder than a coat a third turned to it, so in a fleck of sun white hair keeps its strands
	vec3 furSun = directionalLights[ 0 ].color;
	#if NUM_DIR_LIGHTS > 1
	furSun = max( furSun, directionalLights[ 1 ].color );
	#endif
	reflectedLight.directDiffuse = min( reflectedLight.directDiffuse, furSun * diffuseColor.rgb * 0.1 );
#endif
`;

function furLook(shader) {
  Object.assign(shader.uniforms, this.userData.fur);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${BEND}`)
    .replace('#include <project_vertex>', PROJECT);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
    .replace('#include <map_fragment>', STRANDS)
    .replace('#include <normal_fragment_begin>', NORMAL)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${RIM}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${MATTE}`);
}

// The shader's bend in plain numbers, for tests and tools. carried: the point less its root, turned by the skin; grown: the same in the bind pose;
// axis, axisGrown: the hair's direction there, likewise; normal: the skin's at the root, turned; lag: 4 numbers of uFurLag; air: uFurAir; clock: uFurClock;
// rootDot: dot(root in the bind pose, air). out: the bent offset, then the direction (6 numbers).
export function bendPoint(out, carried, grown, axis, axisGrown, normal, t, flex, length, own, lag, air, clock, rootDot) {
  const R = FUR.ripple;
  const time = clock[0];
  const hang = clamp((flex - FUR.hang[0]) * FUR.hang[1], 0, FUR.hang[2]) * t;
  let ax = axis[0] + (axisGrown[0] - axis[0]) * hang;
  let ay = axis[1] + (axisGrown[1] - axis[1]) * hang;
  let az = axis[2] + (axisGrown[2] - axis[2]) * hang;
  const al = len3(ax, ay, az) || 1;
  ax /= al;
  ay /= al;
  az /= al;
  const phase = R.k * rootDot + own;
  const ripple = Math.sin(phase - R.w * time) + R.gain * Math.sin(R.k2 * phase - R.w2 * time);
  const shake = Math.sin((FUR.flutter.w + FUR.flutter.spread * ((own * 7.31) % 1)) * time + 40 * own + 5 * t);
  const side = FUR.flutter.gain * lag[3] * shake;
  const px = lag[0] + air[0] * clock[1] * ripple + (ay * air[2] - az * air[1]) * side;
  const py = lag[1] + air[1] * clock[1] * ripple + (az * air[0] - ax * air[2]) * side;
  const pz = lag[2] + air[2] * clock[1] * ripple + (ax * air[1] - ay * air[0]) * side;
  const go = flex * t * t * length;
  let x = carried[0] + (grown[0] - carried[0]) * hang + px * go;
  let y = carried[1] + (grown[1] - carried[1]) * hang + py * go;
  let z = carried[2] + (grown[2] - carried[2]) * hang + pz * go;
  const into = Math.min(0, x * normal[0] + y * normal[1] + z * normal[2]);
  x -= normal[0] * into;
  y -= normal[1] * into;
  z -= normal[2] * into;
  const k = len3(grown[0], grown[1], grown[2]) / Math.max(len3(x, y, z), 1e-6);
  out[0] = x * k;
  out[1] = y * k;
  out[2] = z * k;
  const turn = 2 * flex * t;
  x = ax + px * turn;
  y = ay + py * turn;
  z = az + pz * turn;
  const l = len3(x, y, z) || 1;
  out[3] = x / l;
  out[4] = y / l;
  out[5] = z / l;
  return out;
}

// ------------------------------------------------------------------ the strand pattern
// One strand down a tile (ox, oy, h): cover in R where it is the greater, its shade in G, the lean of its wave in B.
function strand(data, ox, oy, h, o) {
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    if (v > o.len) break;
    const s = v / o.len;
    const swing = o.amp * Math.pow(s, 0.7);
    const turn = o.phase + 6.2832 * o.freq * v * (1 + o.chirp * v);
    const cx = clamp(o.x0 + (o.x1 - o.x0) * Math.pow(s, o.bow) + swing * Math.sin(turn), 0.06, 0.94) * TILE_W;
    const lean = clamp(swing * Math.cos(turn) * o.freq * (1 + 2 * o.chirp * v) * 1.6, -1, 1);
    const hw = o.w * Math.pow(1 - s * s * s, 0.8);
    const shade = clamp(o.shade + o.sheen * Math.cos(turn + 0.6), 0, 1);
    const x1 = Math.min(TILE_W - 1, Math.ceil(cx + hw + 1));
    for (let x = Math.max(0, Math.floor(cx - hw - 1)); x <= x1; x++) {
      const cover = Math.round(255 * clamp(hw + 0.5 - Math.abs(x + 0.5 - cx), 0, 1));
      const i = ((oy + y) * SIZE + ox + x) * 4;
      if (cover <= data[i]) continue;
      data[i] = cover;
      data[i + 1] = Math.round(255 * shade);
      data[i + 2] = Math.round(127.5 + 127.5 * lean);
    }
  }
}

// The strands of one tile: each kind of lock its own gathering of them.
function tile(kind, rnd) {
  const r = (a, b) => a + (b - a) * rnd();
  const list = [];
  const one = (o) => list.push({ bow: 1, chirp: 0, sheen: 0.12, shade: r(0.45, 1), amp: 0, freq: 0, phase: 0, ...o });
  const phase = r(0, 6.2832);
  if (kind === 'curl') {
    // long waves that tighten toward the tip
    for (let i = 0; i < 15; i++) {
      const x0 = r(0.27, 0.73);
      one({ x0, x1: x0 + r(-0.1, 0.1), len: r(0.74, 1), w: r(2, 3.2), amp: r(0.09, 0.13), freq: r(2.5, 2.8), chirp: 0.6, phase: phase + r(-0.3, 0.3), sheen: 0.4 });
    }
  } else if (kind === 'ringlet') {
    // two ringlets side by side, tight to the end
    for (let i = 0; i < 14; i++) {
      const x0 = r(0.27, 0.73);
      one({ x0, x1: (i & 1 ? 0.34 : 0.66) + r(-0.05, 0.05), len: r(0.8, 1), w: r(2, 3.2), amp: r(0.1, 0.14), freq: r(3.6, 4.1), chirp: 0.7, phase: (i & 1 ? phase : phase + 2.4) + r(-0.25, 0.25), sheen: 0.4 });
    }
  } else if (kind === 'wave') {
    for (let i = 0; i < 13; i++) {
      const x0 = r(0.27, 0.73);
      one({ x0, x1: x0 + r(-0.12, 0.12), len: r(0.65, 1), w: r(1.8, 2.8), amp: r(0.07, 0.11), freq: r(2, 2.4), phase: phase + r(-0.45, 0.45), sheen: 0.3 });
    }
  } else if (kind === 'lock') {
    // one lock: its strands close in to a point
    for (let i = 0; i < 12; i++) {
      const x0 = r(0.28, 0.72);
      one({ x0, x1: 0.5 + (x0 - 0.5) * 0.25, len: r(0.8, 1), w: r(1.6, 2.4), amp: r(0.1, 0.14), freq: r(1.4, 1.7), phase: phase + r(-0.3, 0.3), sheen: 0.3 });
    }
  } else if (kind === 'feather') {
    for (let i = 0; i < 10; i++) {
      const x0 = r(0.3, 0.7);
      one({ x0, x1: x0 + r(-0.16, 0.16), len: r(0.6, 1), w: r(1.5, 2.3), amp: r(0.06, 0.1), freq: r(1.1, 1.4), phase: phase + r(-0.7, 0.7), sheen: 0.25 });
    }
  } else if (kind === 'fringe') {
    // hair that hangs apart
    for (let i = 0; i < 7; i++) {
      const x0 = 0.14 + 0.12 * i + r(-0.04, 0.04);
      one({ x0, x1: x0 + r(-0.1, 0.1), len: r(0.5, 1), w: r(1.4, 2.1), amp: r(0.03, 0.07), freq: r(0.8, 1.3), phase: r(0, 6.2832) });
    }
  } else if (kind === 'wisp') {
    for (let i = 0; i < 10; i++) {
      const x0 = r(0.3, 0.7);
      one({ x0, x1: x0 + r(-0.16, 0.16), len: r(0.55, 1), w: r(0.9, 1.5), amp: r(0, 0.03), freq: r(0.3, 0.6), phase: r(0, 6.2832) });
    }
  } else if (kind === 'fuzz') {
    // many fine hairs of unequal length, side by side: the soft edge of short coat
    for (let i = 0; i < 15; i++) {
      const x0 = r(0.14, 0.86);
      one({ x0, x1: x0 + r(-0.1, 0.1), len: r(0.4, 1), w: r(0.8, 1.3), amp: r(0, 0.02), freq: r(0.3, 0.6), phase: r(0, 6.2832) });
    }
  } else if (kind === 'tuft') {
    for (let i = 0; i < 14; i++) {
      const x0 = r(0.25, 0.75);
      one({ x0, x1: x0 + (x0 - 0.5) * 0.5 + r(-0.08, 0.08), len: r(0.45, 1), w: r(1, 1.6), amp: r(0, 0.03), freq: r(0.3, 0.6), phase: r(0, 6.2832), bow: r(1, 1.6) });
    }
  } else if (kind === 'sparse') {
    // a few fine hairs: the pale ones among the dark
    for (let i = 0; i < 4; i++) {
      const x0 = r(0.3, 0.7);
      one({ x0, x1: x0 + r(-0.3, 0.3), len: r(0.6, 1), w: r(1, 1.5), shade: r(0.7, 1) });
    }
  } else {
    // a whisker: one stiff hair, wide in its tile because its card is narrow
    one({ x0: 0.5, x1: 0.5, len: 1, w: 4.5, shade: 0.95, sheen: 0 });
  }
  return list;
}

// The lock a tile's strands make when they are finer than a pixel, in A: the cover spread over a few texels and raised.
function soften(data, ox, oy, h, gain, scratch) {
  const R = 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < TILE_W; x++) {
      let sum = 0;
      for (let k = Math.max(0, x - R); k <= Math.min(TILE_W - 1, x + R); k++) sum += data[((oy + y) * SIZE + ox + k) * 4];
      scratch[y * TILE_W + x] = sum / (2 * R + 1);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < TILE_W; x++) {
      let sum = 0;
      for (let k = Math.max(0, y - R); k <= Math.min(h - 1, y + R); k++) sum += scratch[k * TILE_W + x];
      data[((oy + y) * SIZE + ox + x) * 4 + 3] = Math.min(255, Math.round((sum / (2 * R + 1)) * gain));
    }
  }
}

// The whole pattern as bytes, the same for a seed on every engine; a step for every few strands painted and for each tile softened.
export function* strandSteps(seed = 1) {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const scratch = new Float32Array(TILE_W * 256);
  // B is the lean of a wave: flat where no strand is
  for (let row = 0; row < SIZE; row++) {
    for (let i = row * SIZE * 4 + 2, end = (row + 1) * SIZE * 4; i < end; i += 4) data[i] = 128;
    if ((row & 127) === 127) yield 0;
  }
  // the short tiles first: the painter is quick by the time it reaches the long ones
  for (let col = SIZE / TILE_W - 1; col >= 0; col--) {
    for (const kind of Object.keys(T)) {
      const t = T[kind];
      if (t.col !== col) continue;
      for (let k = 0; k < t.n; k++) {
        const oy = (t.at + k) * t.h;
        const strands = tile(kind, lcg(seed * 977 + col * 131 + (t.at + k) * 17 + 5));
        for (let i = 0; i < strands.length; i++) {
          strand(data, col * TILE_W, oy, t.h, strands[i]);
          if ((i & 3) === 3) yield 0;
        }
        yield 0;
        // a fine hair or a whisker seen small is gone, not a bar
        soften(data, col * TILE_W, oy, t.h, kind === 'line' || kind === 'sparse' ? 0.9 : 1.9, scratch);
        yield 0;
      }
    }
  }
  return data;
}

// where a tile lies in the pattern: u of its left and right edges, v of its root and tip, a texel inside its border
function tileRect(kind, k) {
  const t = T[kind];
  return [(t.col * TILE_W + 1) / SIZE, ((t.col + 1) * TILE_W - 1) / SIZE, ((t.at + k) * t.h + 1) / SIZE, ((t.at + k + 1) * t.h - 1) / SIZE];
}

// ------------------------------------------------------------------ the cards
const H = new Float64Array(4);
const C = new Float64Array(5);

// The coat's colour for a hair: the middle one of three places along its lie, so a lock is not the colour of the one tick it is rooted in.
const C3 = [new Float64Array(5), new Float64Array(5), new Float64Array(5)];
function tone(coat, root, fx, fy, fz, out) {
  for (let k = 0; k < 3; k++) coatAt(coat, root.p[0] + fx * 0.007 * (k - 1), root.p[1] + fy * 0.007 * (k - 1), root.p[2] + fz * 0.007 * (k - 1), root.part, C3[k]);
  const l = (c) => c[0] + c[1] + c[2];
  const a = l(C3[0]);
  const b = l(C3[1]);
  const c = l(C3[2]);
  const mid = (a - b) * (c - a) >= 0 ? C3[0] : (b - a) * (c - b) >= 0 ? C3[1] : C3[2];
  for (let k = 0; k < 5; k++) out[k] = mid[k];
  return out;
}

// The region of every bone: its own, or the nearest named bone above it.
function boneRegions(skeleton) {
  const out = new Uint8Array(skeleton.bones.length);
  for (const b of skeleton.bones) {
    let at = b;
    while (at && !BONE_REGION[at.name]) at = at.parentIndex < 0 ? null : skeleton.bones[at.parentIndex];
    out[b.index] = REGION[at ? BONE_REGION[at.name] : 'body'];
  }
  return out;
}

// The cards as plain arrays, the same for a seed: roots scattered evenly over each zone of the coat, a hair grown from each.
function* cardSteps({ figure, tier, seed }) {
  const low = tier === 'low' ? 1 : 0;
  const { skeleton, coat } = figure.source;
  const g = figure.mesh.geometry;
  const P = g.attributes.position.array;
  const N = g.attributes.normal.array;
  const LOOK = g.attributes.dogLook.array;
  const FLOW = g.attributes.dogFlow.array;
  const SI = g.attributes.skinIndex.array;
  const SW = g.attributes.skinWeight.array;
  const I = g.index.array;
  const regionOf = boneRegions(skeleton);
  yield 0;
  let mark = performance.now();

  // the triangles of each zone and their areas, summed along the list for the draw
  const lists = ZONES.map(() => ({ tris: [], sums: [], area: 0 }));
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t];
    const b = I[t + 1];
    const c = I[t + 2];
    const part = LOOK[a * 4];
    if ((part !== PART.fur && part !== PART.ear) || LOOK[b * 4] !== part || LOOK[c * 4] !== part) continue;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (!(area > 0)) continue;
    hairAt(coat, (P[a * 3] + P[b * 3] + P[c * 3]) / 3, (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3, part, H);
    if (!(H[0] > 0)) continue;
    const list = lists[H[3]];
    list.area += area;
    list.tris.push(t);
    list.sums.push(list.area);
    if (t % 24 === 0 && performance.now() - mark > SLICE_MS) {
      yield 0;
      mark = performance.now();
    }
  }

  const cards = [];
  const zones = {};
  const root = { p: [0, 0, 0], n: [0, 0, 0], f: [0, 0, 0], shade: 1, part: 0, tri: 0, w: [0, 0, 0] };
  // a point of a zone's skin, drawn by area
  const draw = (list, rnd) => {
    const want = rnd() * list.area;
    let lo = 0;
    let hi = list.sums.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list.sums[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    const t = list.tris[lo];
    const r1 = Math.sqrt(rnd());
    const r2 = rnd();
    root.tri = t;
    root.w[0] = 1 - r1;
    root.w[1] = r1 * (1 - r2);
    root.w[2] = r1 * r2;
    for (let k = 0; k < 3; k++) {
      root.p[k] = 0;
      root.n[k] = 0;
      root.f[k] = 0;
    }
    root.shade = 0;
    for (let j = 0; j < 3; j++) {
      const v = I[t + j];
      const w = root.w[j];
      for (let k = 0; k < 3; k++) {
        root.p[k] += w * P[v * 3 + k];
        root.n[k] += w * N[v * 3 + k];
        root.f[k] += w * FLOW[v * 3 + k];
      }
      root.shade += w * LOOK[v * 4 + 3];
    }
    root.part = LOOK[I[t] * 4];
    const l = Math.hypot(root.n[0], root.n[1], root.n[2]) || 1;
    for (let k = 0; k < 3; k++) root.n[k] /= l;
  };
  // the skin's weights at the root: the three corners' blended, the four heaviest kept
  const weights = (card) => {
    const acc = new Map();
    for (let j = 0; j < 3; j++) {
      const v = I[root.tri + j];
      for (let k = 0; k < 4; k++) {
        const w = SW[v * 4 + k] * root.w[j];
        if (w > 0) acc.set(SI[v * 4 + k], (acc.get(SI[v * 4 + k]) || 0) + w);
      }
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0) || 1;
    card.si = [0, 0, 0, 0];
    card.sw = [0, 0, 0, 0];
    top.forEach((e, k) => {
      card.si[k] = e[0];
      card.sw[k] = e[1] / sum;
    });
    return top.length ? top[0][0] : 0;
  };
  // a hair grown from the root: out along the lie of the coat and off the skin, turning to hang, never back into the skin it left
  const grow = (card, dir, length, segs, droop, sway, swing) => {
    const n = card.n;
    const sx = n[1] * dir[2] - n[2] * dir[1];
    const sy = n[2] * dir[0] - n[0] * dir[2];
    const sz = n[0] * dir[1] - n[1] * dir[0];
    const pts = [card.p[0] + n[0] * 0.001, card.p[1] + n[1] * 0.001, card.p[2] + n[2] * 0.001];
    for (let i = 0; i < segs; i++) {
      const s = (i + 0.5) / segs;
      const k = droop * s;
      const w = sway * Math.sin(3.1416 * s * 1.5 + swing);
      let x = dir[0] * (1 - k) + sx * w;
      let y = dir[1] * (1 - k) - k + sy * w;
      let z = dir[2] * (1 - k) + sz * w;
      const into = x * n[0] + y * n[1] + z * n[2];
      if (into < 0) {
        x -= n[0] * into;
        y -= n[1] * into;
        z -= n[2] * into;
      }
      const l = Math.hypot(x, y, z) || 1;
      const step = length / segs / l;
      pts.push(pts[i * 3] + x * step, pts[i * 3 + 1] + y * step, pts[i * 3 + 2] + z * step);
    }
    card.pts = pts;
    card.segs = segs;
    card.length = length;
  };

  for (let z = 1; z < ZONES.length; z++) {
    const name = ZONES[z];
    const style = STYLE[name];
    const list = lists[z];
    zones[name] = 0;
    if (!style || !style.n[low] || !list.tris.length) continue;
    const rnd = lcg(seed * 7919 + z * 104729 + 1);
    const first = cards.length;
    const side = [0, 0, 0];
    for (let made = 0, tries = 0; made < style.n[low] && tries < style.n[low] * 8; tries++) {
      // the best of three draws: the one farthest from the roots already in the zone
      let best = -1;
      let pick = null;
      for (let c = 0; c < 3; c++) {
        draw(list, rnd);
        // the face of an ear that lies against her cheek grows nothing that would be seen
        if (name === 'ear' && root.n[2] * Math.sign(root.p[2]) < -0.15) continue;
        // the side of her neck lies under an ear: a lock grown there would stand through the flap
        if (name === 'ruff' && Math.abs(root.p[2]) > 0.03 && root.p[1] > coat.ear[1]) continue;
        let near = Infinity;
        for (let k = first; k < cards.length; k++) {
          const o = cards[k].p;
          near = Math.min(near, (o[0] - root.p[0]) ** 2 + (o[1] - root.p[1]) ** 2 + (o[2] - root.p[2]) ** 2);
        }
        if (near > best) {
          best = near;
          pick = { p: root.p.slice(), n: root.n.slice(), f: root.f.slice(), shade: root.shade, part: root.part, tri: root.tri, w: root.w.slice() };
        }
      }
      if (!pick) continue;
      // the root goes back to the draw that won; the card keeps arrays of its own
      Object.assign(root, pick, { p: pick.p.slice(), n: pick.n.slice(), f: pick.f.slice(), w: pick.w.slice() });
      hairAt(coat, root.p[0], root.p[1], root.p[2], root.part, H);
      if (!(H[0] > 0.002)) continue;
      const card = { p: pick.p, n: pick.n, zone: name };
      const bone = weights(card);
      card.region = REGION[ZONE_REGION[name]] ?? regionOf[bone];
      // the lie of the coat, along the skin; where it has none the hair hangs
      const fn = root.f[0] * root.n[0] + root.f[1] * root.n[1] + root.f[2] * root.n[2];
      let fx = root.f[0] - root.n[0] * fn;
      let fy = root.f[1] - root.n[1] * fn;
      let fz = root.f[2] - root.n[2] * fn;
      let fl = Math.hypot(fx, fy, fz);
      if (fl < 0.2) {
        fx = root.n[0] * root.n[1];
        fy = root.n[1] * root.n[1] - 1;
        fz = root.n[2] * root.n[1];
        fl = Math.hypot(fx, fy, fz) || 1;
      }
      fx /= fl;
      fy /= fl;
      fz /= fl;
      // turned a little about the skin's normal, so neighbours do not comb into rows
      const yaw = (rnd() - 0.5) * 2 * style.yaw;
      side[0] = root.n[1] * fz - root.n[2] * fy;
      side[1] = root.n[2] * fx - root.n[0] * fz;
      side[2] = root.n[0] * fy - root.n[1] * fx;
      // long hair on an upward face lies along it and falls off the end; it does not stand
      const lift = style.lift * (0.7 + 0.6 * rnd()) * (style.droop >= 0.7 ? 1 - 0.8 * Math.max(0, root.n[1]) : 1);
      const cl = Math.cos(lift);
      const sl = Math.sin(lift);
      const cyaw = Math.cos(yaw);
      const syaw = Math.sin(yaw);
      const dir = [
        (fx * cyaw + side[0] * syaw) * cl + root.n[0] * sl,
        (fy * cyaw + side[1] * syaw) * cl + root.n[1] * sl,
        (fz * cyaw + side[2] * syaw) * cl + root.n[2] * sl,
      ];
      if (name === 'ear') {
        // an ear's hair falls, whatever way the leather under it runs
        dir[1] -= 0.6;
        const dl = Math.hypot(dir[0], dir[1], dir[2]);
        dir[0] /= dl;
        dir[1] /= dl;
        dir[2] /= dl;
      }
      let length = H[0] * (style.len[0] + (style.len[1] - style.len[0]) * rnd());
      // an ear's hair ends a little under the ear, wherever on it the hair is rooted
      if (name === 'ear') length = Math.max(0.025, Math.min(length, (root.p[1] - coat.ear[1] + 0.012 + 0.016 * rnd()) / 0.9));
      grow(card, dir, length, style.segs[low], style.droop, style.sway, rnd() * 6.2832);
      card.half = style.half * (0.85 + 0.4 * rnd());
      card.flex = style.flex;
      card.fin = style.fin;
      card.own = rnd();
      card.flip = rnd() < 0.5;
      card.tile = style.tiles[Math.floor(rnd() * style.tiles.length)];
      card.pick = Math.floor(rnd() * T[card.tile].n);
      // the coat's colour at the root, a little deeper than the lit skin for the shade between hairs; some strands of a dark coat are pale
      tone(coat, root, fx, fy, fz, C);
      const frost = T[card.tile].h === 64 && rnd() < 0.6 * H[2] ? 0.6 : 0;
      // the pale hairs among the dark are a few fine ones, not a lock
      if (frost && T[card.tile].h === 64) {
        card.tile = 'sparse';
        card.pick = Math.floor(rnd() * T.sparse.n);
      }
      const shade = style.droop >= 0.7 ? 0.75 + 0.25 * root.shade : 0.5 + 0.5 * root.shade;
      card.c = [(C[0] + (LIN.grey[0] - C[0]) * frost) * shade, (C[1] + (LIN.grey[1] - C[1]) * frost) * shade, (C[2] + (LIN.grey[2] - C[2]) * frost) * shade];
      cards.push(card);
      made++;
      zones[name]++;
      if (performance.now() - mark > SLICE_MS) {
        yield 0;
        mark = performance.now();
      }
    }
  }

  // whiskers: white, from the sides of the muzzle, out and a little down and forward
  zones.whisker = 0;
  yield 0;
  const pad = lists[ZONES.indexOf('muzzle')];
  if (pad.tris.length && WHISKER.n[low]) {
    const rnd = lcg(seed * 7919 + 15485863);
    for (const sgn of [-1, 1]) {
      const first = cards.length;
      for (let made = 0, tries = 0; made < WHISKER.n[low] && tries < WHISKER.n[low] * 40; tries++) {
        let best = -1;
        let pick = null;
        for (let c = 0; c < 4; c++) {
          draw(pad, rnd);
          if (root.n[2] * sgn < 0.55 || root.n[1] < -0.45) continue;
          let near = Infinity;
          for (let k = first; k < cards.length; k++) {
            const o = cards[k].p;
            near = Math.min(near, (o[0] - root.p[0]) ** 2 + (o[1] - root.p[1]) ** 2 + (o[2] - root.p[2]) ** 2);
          }
          if (near > best) {
            best = near;
            pick = { p: root.p.slice(), n: root.n.slice(), tri: root.tri, w: root.w.slice() };
          }
        }
        if (!pick) continue;
        Object.assign(root, pick, { p: pick.p.slice(), n: pick.n.slice(), w: pick.w.slice() });
        const card = { p: pick.p, n: pick.n, zone: 'whisker' };
        weights(card);
        card.region = REGION.head;
        const dx = 0.25 + 0.3 * (rnd() - 0.5);
        const dy = -0.35 + 0.45 * (rnd() - 0.5);
        const dz = sgn * 0.85;
        const dl = Math.hypot(dx, dy, dz);
        grow(card, [dx / dl, dy / dl, dz / dl], WHISKER.len[0] + (WHISKER.len[1] - WHISKER.len[0]) * rnd(), WHISKER.segs[low], WHISKER.droop, 0, 0);
        card.half = WHISKER.half;
        card.flex = WHISKER.flex;
        card.fin = 0;
        card.own = rnd();
        card.flip = false;
        card.tile = 'line';
        card.pick = 0;
        card.c = [LIN.white[0], LIN.white[1], LIN.white[2]];
        cards.push(card);
        made++;
        zones.whisker++;
        yield 0;
      }
    }
  }
  return { cards, zones };
}

// The cards as one geometry: two vertices at every point along each hair, both on its centre line; the shader gives the ribbon its width.
function* geometrySteps(cards) {
  let mark = performance.now();
  let vertices = 0;
  let triangles = 0;
  for (const c of cards) {
    vertices += (c.segs + 1) * 2;
    triangles += c.segs * 2;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const furRoot = new Float32Array(vertices * 3);
  const furTan = new Float32Array(vertices * 3);
  const furCard = new Float32Array(vertices * 4);
  const furBend = new Float32Array(vertices * 3);
  const skinIndex = new Uint16Array(vertices * 4);
  const skinWeight = new Float32Array(vertices * 4);
  const index = new Uint16Array(triangles * 3);
  yield 0;
  mark = performance.now();
  let v = 0;
  let t = 0;
  for (let k = 0; k < cards.length; k++) {
    const c = cards[k];
    if ((k & 15) === 0 && performance.now() - mark > SLICE_MS) {
      yield 0;
      mark = performance.now();
    }
    const rect = tileRect(c.tile, c.pick);
    for (let i = 0; i <= c.segs; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(c.segs, i + 1) * 3;
      let tx = c.pts[b] - c.pts[a];
      let ty = c.pts[b + 1] - c.pts[a + 1];
      let tz = c.pts[b + 2] - c.pts[a + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      const along = i / c.segs;
      for (let s = 0; s < 2; s++, v++) {
        position.set([c.pts[i * 3], c.pts[i * 3 + 1], c.pts[i * 3 + 2]], v * 3);
        normal.set(c.n, v * 3);
        color.set(c.c, v * 3);
        furRoot.set(c.p, v * 3);
        furTan.set([tx, ty, tz], v * 3);
        furCard.set([along, s ? c.half : -c.half, c.region, c.own], v * 4);
        furBend.set([c.flex, c.length, c.fin], v * 3);
        uv.set([(s === 1) === c.flip ? rect[0] : rect[1], rect[2] + (rect[3] - rect[2]) * along], v * 2);
        skinIndex.set(c.si, v * 4);
        skinWeight.set(c.sw, v * 4);
      }
      if (i < c.segs) {
        const o = v - 2;
        index.set([o, o + 1, o + 2, o + 1, o + 3, o + 2], t);
        t += 6;
      }
    }
  }
  yield 0;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('furRoot', new BufferAttribute(furRoot, 3));
  geometry.setAttribute('furTan', new BufferAttribute(furTan, 3));
  geometry.setAttribute('furCard', new BufferAttribute(furCard, 4));
  geometry.setAttribute('furBend', new BufferAttribute(furBend, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  geometry.setIndex(new BufferAttribute(index, 1));
  return { geometry, vertices, triangles };
}

// ------------------------------------------------------------------ the springs
// The hair of each region as a mass on a damped spring that hangs from a point of a bone: it trails when she moves off, swings through when she
// stops, and leans with the air past it. Plain numbers, so it runs the same in a test; nothing is allocated after it is made.
function createSprings(skeleton) {
  const count = REGIONS.length;
  const bones = skeleton.bones;
  for (const name of REGIONS) if (skeleton.index[SPRINGS[name].bone] === undefined) throw new Error(`dog fur: the skeleton has no bone ${SPRINGS[name].bone}`);
  // the bones the anchors hang from and the ones above them, parents first
  const need = new Set();
  for (const name of REGIONS) for (let b = bones[skeleton.index[SPRINGS[name].bone]]; b; b = b.parentIndex < 0 ? null : bones[b.parentIndex]) need.add(b.index);
  const order = [...need].sort((a, b) => a - b);
  const parent = order.map((i) => bones[i].parentIndex);
  const offset = new Float64Array(order.length * 3);
  order.forEach((i, k) => offset.set(skeleton.rest[bones[i].name].offset, k * 3));
  const wq = new Float64Array(bones.length * 4);
  const wp = new Float64Array(bones.length * 3);
  const anchor = new Int32Array(count);
  const at = new Float64Array(count * 3);
  const reach = new Float64Array(count);
  const omega = new Float64Array(count);
  const zeta = new Float64Array(count);
  const air = new Float64Array(count);
  REGIONS.forEach((name, r) => {
    const s = SPRINGS[name];
    anchor[r] = skeleton.index[s.bone];
    at.set(s.at, r * 3);
    reach[r] = s.reach;
    omega[r] = 6.2832 * s.hz;
    zeta[r] = s.zeta;
    air[r] = s.air;
  });
  const A = new Float64Array(count * 3);
  const B = new Float64Array(count * 3);
  const V = new Float64Array(count * 3);
  const E = new Float64Array(count * 3);
  const EV = new Float64Array(count * 3);
  const state = { fresh: true };
  const body = REGION.body;

  // lag: 4 numbers a region (uFurLag); airOut: 3 numbers (uFurAir); clock: 2 numbers (uFurClock); m: the figure's world matrix, 16 numbers
  function step(dt, pose, m, wind, time, lag, airOut, clock) {
    const q = pose.q;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const p = parent[k];
      const qx = q[i * 4];
      const qy = q[i * 4 + 1];
      const qz = q[i * 4 + 2];
      const qw = q[i * 4 + 3];
      if (p < 0) {
        wp[i * 3] = pose.p[0];
        wp[i * 3 + 1] = pose.p[1];
        wp[i * 3 + 2] = pose.p[2];
        wq[i * 4] = qx;
        wq[i * 4 + 1] = qy;
        wq[i * 4 + 2] = qz;
        wq[i * 4 + 3] = qw;
        continue;
      }
      const ax = wq[p * 4];
      const ay = wq[p * 4 + 1];
      const az = wq[p * 4 + 2];
      const aw = wq[p * 4 + 3];
      const ox = offset[k * 3];
      const oy = offset[k * 3 + 1];
      const oz = offset[k * 3 + 2];
      const tx = 2 * (ay * oz - az * oy);
      const ty = 2 * (az * ox - ax * oz);
      const tz = 2 * (ax * oy - ay * ox);
      wp[i * 3] = wp[p * 3] + ox + aw * tx + (ay * tz - az * ty);
      wp[i * 3 + 1] = wp[p * 3 + 1] + oy + aw * ty + (az * tx - ax * tz);
      wp[i * 3 + 2] = wp[p * 3 + 2] + oz + aw * tz + (ax * ty - ay * tx);
      wq[i * 4] = aw * qx + ax * qw + ay * qz - az * qy;
      wq[i * 4 + 1] = aw * qy - ax * qz + ay * qw + az * qx;
      wq[i * 4 + 2] = aw * qz + ax * qy - ay * qx + az * qw;
      wq[i * 4 + 3] = aw * qw - ax * qx - ay * qy - az * qz;
    }
    // the figure's axes in the scene, for turning the scene's directions into hers
    const i0 = 1 / (len3(m[0], m[1], m[2]) || 1);
    const i1 = 1 / (len3(m[4], m[5], m[6]) || 1);
    const i2 = 1 / (len3(m[8], m[9], m[10]) || 1);
    let jumped = state.fresh || dt > FUR.jump[1];
    for (let r = 0; r < count; r++) {
      const b = anchor[r];
      const ax = wq[b * 4];
      const ay = wq[b * 4 + 1];
      const az = wq[b * 4 + 2];
      const aw = wq[b * 4 + 3];
      const ox = at[r * 3];
      const oy = at[r * 3 + 1];
      const oz = at[r * 3 + 2];
      const tx = 2 * (ay * oz - az * oy);
      const ty = 2 * (az * ox - ax * oz);
      const tz = 2 * (ax * oy - ay * ox);
      const lx = wp[b * 3] + ox + aw * tx + (ay * tz - az * ty);
      const ly = wp[b * 3 + 1] + oy + aw * ty + (az * tx - ax * tz);
      const lz = wp[b * 3 + 2] + oz + aw * tz + (ax * ty - ay * tx);
      const x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      const y = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      const z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      // the new places wait in B: the old ones are still wanted for the speeds
      if (!jumped && len3(x - A[r * 3], y - A[r * 3 + 1], z - A[r * 3 + 2]) > FUR.jump[0]) jumped = true;
      B[r * 3] = x;
      B[r * 3 + 1] = y;
      B[r * 3 + 2] = z;
    }
    const wx = wind ? wind[0] : FUR.breeze[0];
    const wy = wind ? wind[1] : FUR.breeze[1];
    const wz = wind ? wind[2] : FUR.breeze[2];
    // the gust of the foliage where she stands
    const phase = 0.11 * m[12] + 0.17 * m[14];
    const gust = 1 + FUR.gust * (0.55 * Math.sin(0.83 * time + phase) + 0.3 * Math.sin(1.71 * time + 2.3 * phase) + 0.15 * Math.sin(3.1 * time + 4.1 * phase));
    for (let r = 0; r < count; r++) {
      const x = B[r * 3];
      const y = B[r * 3 + 1];
      const z = B[r * 3 + 2];
      let vx = 0;
      let vy = 0;
      let vz = 0;
      if (jumped) {
        EV[r * 3] = 0;
        EV[r * 3 + 1] = 0;
        EV[r * 3 + 2] = 0;
      } else if (dt > 0) {
        vx = (x - A[r * 3]) / dt;
        vy = (y - A[r * 3 + 1]) / dt;
        vz = (z - A[r * 3 + 2]) / dt;
        // the mass keeps its own speed when the anchor changes its speed: that is the lag
        EV[r * 3] -= vx - V[r * 3];
        EV[r * 3 + 1] -= vy - V[r * 3 + 1];
        EV[r * 3 + 2] -= vz - V[r * 3 + 2];
      } else {
        vx = V[r * 3];
        vy = V[r * 3 + 1];
        vz = V[r * 3 + 2];
      }
      // where the air past it would hold the hair
      let gx = (wx * gust - vx) * air[r];
      let gy = (wy * gust - vy) * air[r];
      let gz = (wz * gust - vz) * air[r];
      const gl = len3(gx, gy, gz);
      if (gl > FUR.maxLean) {
        gx *= FUR.maxLean / gl;
        gy *= FUR.maxLean / gl;
        gz *= FUR.maxLean / gl;
      }
      gx *= reach[r];
      gy *= reach[r];
      gz *= reach[r];
      if (jumped) {
        E[r * 3] = gx;
        E[r * 3 + 1] = gy;
        E[r * 3 + 2] = gz;
      } else if (dt > 0) {
        // the damped spring over the step, exactly: any step is stable
        const w = omega[r];
        const zw = zeta[r] * w;
        const wd = w * Math.sqrt(1 - zeta[r] * zeta[r]);
        const decay = Math.exp(-zw * dt);
        const c = Math.cos(wd * dt);
        const s = Math.sin(wd * dt);
        const k1 = decay * (c + (zw / wd) * s);
        const k2 = (decay * s) / wd;
        const k3 = (-decay * w * w * s) / wd;
        const k4 = decay * (c - (zw / wd) * s);
        const ex = E[r * 3] - gx;
        const ey = E[r * 3 + 1] - gy;
        const ez = E[r * 3 + 2] - gz;
        const ux = EV[r * 3];
        const uy = EV[r * 3 + 1];
        const uz = EV[r * 3 + 2];
        E[r * 3] = gx + k1 * ex + k2 * ux;
        E[r * 3 + 1] = gy + k1 * ey + k2 * uy;
        E[r * 3 + 2] = gz + k1 * ez + k2 * uz;
        EV[r * 3] = k3 * ex + k4 * ux;
        EV[r * 3 + 1] = k3 * ey + k4 * uy;
        EV[r * 3 + 2] = k3 * ez + k4 * uz;
        // hair cannot stretch: at the end of its reach it stops going out and is pulled back from there
        const most = FUR.maxLean * reach[r];
        const far = len3(E[r * 3], E[r * 3 + 1], E[r * 3 + 2]);
        if (far > most) {
          const back = most / far;
          E[r * 3] *= back;
          E[r * 3 + 1] *= back;
          E[r * 3 + 2] *= back;
          const out = (EV[r * 3] * E[r * 3] + EV[r * 3 + 1] * E[r * 3 + 1] + EV[r * 3 + 2] * E[r * 3 + 2]) / (most * most);
          if (out > 0) {
            EV[r * 3] -= E[r * 3] * out;
            EV[r * 3 + 1] -= E[r * 3 + 1] * out;
            EV[r * 3 + 2] -= E[r * 3 + 2] * out;
          }
        }
      }
      A[r * 3] = x;
      A[r * 3 + 1] = y;
      A[r * 3 + 2] = z;
      V[r * 3] = vx;
      V[r * 3 + 1] = vy;
      V[r * 3 + 2] = vz;
      // the lean, in her own axes
      const ex = E[r * 3] / reach[r];
      const ey = E[r * 3 + 1] / reach[r];
      const ez = E[r * 3 + 2] / reach[r];
      lag[r * 4] = (m[0] * ex + m[1] * ey + m[2] * ez) * i0;
      lag[r * 4 + 1] = (m[4] * ex + m[5] * ey + m[6] * ez) * i1;
      lag[r * 4 + 2] = (m[8] * ex + m[9] * ey + m[10] * ez) * i2;
      lag[r * 4 + 3] = Math.min(1, len3(wx * gust - vx, wy * gust - vy, wz * gust - vz) / FUR.fullAir);
    }
    state.fresh = false;
    // the air past her body, as a direction in her axes, and how strongly it ripples the coat
    const rx = wx * gust - V[body * 3];
    const ry = wy * gust - V[body * 3 + 1];
    const rz = wz * gust - V[body * 3 + 2];
    const rl = len3(rx, ry, rz);
    const k = rl > 1e-6 ? 1 / rl : 0;
    airOut[0] = (m[0] * rx + m[1] * ry + m[2] * rz) * i0 * k;
    airOut[1] = (m[4] * rx + m[5] * ry + m[6] * rz) * i1 * k;
    airOut[2] = (m[8] * rx + m[9] * ry + m[10] * rz) * i2 * k;
    // the time goes to the shader in an array: a number field would be boxed anew every frame
    clock[0] = time;
    clock[1] = Math.min(FUR.rippleMost, rl * FUR.ripplePer);
  }

  return {
    step,
    reset() {
      state.fresh = true;
    },
  };
}

// ------------------------------------------------------------------ the fur
// The coat in steps, for the trail's pacer: yields between a few ms of building, returns what createFur returns.
// figure: what figureSteps of figure.js returns; tier: 'desktop' | 'phone' | 'low'; seed: the same seed grows the same coat.
export function* furSteps({ figure, tier = 'desktop', seed = 1 }) {
  const t0 = performance.now();
  let longest = 0;
  let mark = t0;
  const lap = () => {
    const now = performance.now();
    longest = Math.max(longest, now - mark);
    mark = now;
  };
  const pattern = strandSteps(seed);
  let data;
  for (;;) {
    const r = pattern.next();
    lap();
    if (r.done) {
      data = r.value;
      break;
    }
    yield 0;
    mark = performance.now();
  }
  const grown = cardSteps({ figure, tier, seed });
  let cards;
  let zones;
  for (;;) {
    const r = grown.next();
    lap();
    if (r.done) {
      ({ cards, zones } = r.value);
      break;
    }
    yield 0;
    mark = performance.now();
  }
  const made = geometrySteps(cards);
  let geometry;
  let vertices;
  let triangles;
  for (;;) {
    const r = made.next();
    lap();
    if (r.done) {
      ({ geometry, vertices, triangles } = r.value);
      break;
    }
    yield 0;
    mark = performance.now();
  }
  yield 0;
  mark = performance.now();

  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.name = 'dogFurStrands';
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  // a hair seen along its length is finer across than along: without this the strands blur away
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  const lag = new Float32Array(REGIONS.length * 4);
  const air = new Float32Array([1, 0, 0]);
  const clock = new Float32Array(2);
  const material = new MeshStandardMaterial({ name: 'dogFur', vertexColors: true, roughness: FUR.roughness, metalness: 0, side: DoubleSide, alphaTest: FUR.alpha, alphaToCoverage: true });
  material.userData.fur = { uFurMap: { value: texture }, uFurLag: { value: lag }, uFurAir: { value: air }, uFurClock: { value: clock } };
  material.onBeforeCompile = furLook;
  lap();
  yield 0;
  mark = performance.now();
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'dogFur';
  // as the body: the pose moves every vertex, and the shader moves them again
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  figure.group.add(mesh);
  // the figure's own skeleton and the matrix it was bound with: nothing of the rig is made twice
  mesh.bind(figure.skeleton, figure.mesh.bindMatrix);
  const springs = createSprings(figure.source.skeleton);
  lap();

  // dt: seconds; pose: what figure.setPose was given; world: where the figure sits in the scene (16 numbers or a Matrix4);
  // wind: the air over the ground in m/s, scene axes, or null for the trail's breeze; time: the trail's clock in seconds
  function update(dt, pose, world, wind, time) {
    springs.step(dt, pose, world.elements || world, wind, time, lag, air, clock);
  }

  // After she is put somewhere else or shown again: the hair hangs still and takes no kick from the move.
  function reset() {
    springs.reset();
    lag.fill(0);
  }

  // Hands the renderer its buffers, program and pattern back and keeps the coat on her: they are sent again at the next draw.
  function release() {
    geometry.dispose();
    material.dispose();
    texture.dispose();
  }

  function dispose() {
    if (mesh.parent) mesh.parent.remove(mesh);
    release();
  }

  const counts = { cards: cards.length, triangles, vertices, zones, drawCalls: 1, programs: 1, texture: [SIZE, SIZE], buildMs: performance.now() - t0, longestStep: longest };
  return { mesh, material, materials: [material], texture, counts, update, reset, release, dispose };
}

// The same in one go.
export function createFur(options) {
  const it = furSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

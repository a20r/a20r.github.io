// Owner: W7. What makes the woods a Vermont sugarbush: sap lines from tree to tree, dry stone walls, the name board and the blazes, the brook, the sugarhouse, and the farms across the valley.

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3 } from 'three';
import { BROOK, CAMERAS, MASKS } from './course-data.js';
import { groundAt, groundRows, INNER, OUTER } from './ground-data.js';
import { lcg } from './rng.js';
import { ARCHETYPES, DRAWN, PROP, RECORD } from './scatter.js';
import { SIGN, TILE } from './textures.js';
import { TIERS } from './tiers.js';
import { broadleaf, conifer } from './trees.js';

const SLICE = 3; // ms of building before prepare() gives way
const EDGE = [15, 5]; // m inside the far distance over which the trees rise out of the ground: what hangs on a trunk or stands among them rises with them
const BIN = 96; // m of world X that share one mesh of standing props
const SMALL = 50; // m ahead at which a mesh that holds nothing but blazes is first drawn
// sap lines: m over the foot of a trunk, m of sag on a span of `span` m, m of tube as drawn, the least width in pixels on a screen 720 pixels high
const SAP = { height: 1.2, sag: 0.15, span: 5, lateral: 0.018, main: 0.03, thin: 1.5, tap: [1.65, 2.0], joint: 0.32, mainHeight: 0.85, band: [8.5, 22], hop: 16, over: 3.05, clear: 0.35 };
// stones by tier: sides, then rings as [degrees up from the middle, share of the radius, turn in sides]
const STONES = {
  desktop: { sides: 5, rings: [[40, 0.88, 0], [0, 1, 0.5], [-50, 0.84, 0]] },
  phone: { sides: 4, rings: [[40, 0.88, 0], [0, 1, 0.5], [-50, 0.84, 0]] },
  low: { sides: 4, rings: [[36, 0.9, 0], [-46, 0.92, 0.5]] },
};
// water-worn stones of the brook: rounder, in more rings, as they lie nearest a camera
const COBBLES = {
  desktop: { sides: 9, rings: [[58, 0.62, 0], [28, 0.93, 0.5], [-6, 1, 0], [-42, 0.86, 0.5]] },
  phone: { sides: 7, rings: [[52, 0.7, 0], [12, 0.98, 0.5], [-38, 0.88, 0]] },
  low: { sides: 6, rings: [[45, 0.8, 0], [-35, 0.92, 0.5]] },
};
// the heap of small stones and leaves a wall's fieldstones lie on: m between sections, then each point of a section as [m from the middle, m high]
const CORE = { step: 1, reach: 0.8, section: [[-0.92, 0], [-0.5, 0.11], [-0.25, 0.26], [0, 0.32], [0.25, 0.26], [0.5, 0.09], [0.78, 0]], clear: 0.35 };
// a laid wall: course heights from the foot up, m across at the foot and at the top, stone lengths and depths, caps [rise, rise, long, long],
// the gap between stones, the wall's height, m between tumbled stretches and their length, how far fallen stones lie, moss on faces and caps
// old fieldstone is dark grey-green with lichen and moss on it, not pale: the gain and the moss are for that
const LAID = { courses: [0.24, 0.2, 0.18, 0.16], base: 0.94, top: 0.58, long: [0.3, 0.66], deep: [0.26, 0.38], cap: [0.14, 0.22, 0.34, 0.56], joint: 0.035,
  high: [0.66, 0.9], tumble: [14, 1.2, 2], spill: 0.9, moss: [0.6, 0.95], gain: 0.42, warm: 1.04, join: 0.9 };
// fieldstones: rounded backs over steep sides, as frost and the plough left them
const FLATS = {
  desktop: { sides: 5, rings: [[58, 0.72, 0], [22, 1, 0.5], [-32, 0.97, 0]] },
  phone: { sides: 4, rings: [[58, 0.72, 0], [22, 1, 0.5], [-32, 0.97, 0]] },
  low: { sides: 4, rings: [[52, 0.86, 0], [-38, 0.96, 0.5]] },
};
// the name board on its two posts: m wide, high and thick, the middle of it over the ground; where it stands at the start (m along, m to the right),
// in front of the gate tree, so a wide opening shot has it right of the front tyre and level with the hub, clear of the chrome; the spot it faces, where that shot stands; m square of a post
const BOARD = { wide: 0.8, high: 0.533, thick: 0.04, up: 0.56, s: 0, d: -1.42, face: [3.2, 0.65], post: 0.08 };
// laterals the opening shot has in its picture: maples behind the start, m along, m off the centre line on either side (a line never crosses the tread), m apart
const OPENING_SAP = { s: [-21, -5], d: [1.8, 9], gap: [2.5, 8], spans: 8 };
const BLAZE = { wide: 0.07, high: 0.18, up: 1.65, ahead: 9 };
// the brook: m of it drawn up and down the hill from the trail, m between falls, m a fall runs, water over the bed at the head of a pool, how much a pool surface slopes
const WATER = { up: 26, down: 30, pool: [1.5, 2.9], fall: 0.42, skin: 0.07, slope: 0.03, half: 1.6, clear: 1.5, run: 0.55 };
// the valley as the sky draws it: [m away, m of crest over the floor, m of ups and downs, row of the noise, turns round the horizon]
const HILLS = { near: [330, 19, 30, 0.67, 2], far: [650, 23, 40, 0.47, 2] };
const VALLEY = { drawn: 0.46, haze: 0.55, size: 1.6 }; // share of the true distance the valley is drawn at, inside the camera's far plane; share of the far colour laid over it; how much larger than life a building is, to read at 650 m
const HOUSE = { long: 6.4, wide: 4.6, eaves: 2.5, ridge: 4.0, floor: 0.15, skirt: 1.4, shed: 2.3 };
// reflectance: the palette of the design is the lit picture, about 1.4 times these
const TINTS = {
  rock: [0x8d8f8c, 0x9d978d, 0x84847c], rockGain: [0.8, 1.2],
  board: 0x8c867a, boardDark: 0x5d5850, door: 0x4d463e, pane: 0x14171a, metal: 0x8f9698, rust: 0x6b4a38, firewood: 0xa3906f, bark: 0x4a3f35,
  sap: 0x2f7cc4, main: 0x0c0d0e, core: 0x4a4640,
};
// display colours of the valley, hazy by hand: they are drawn as they are
const FAR = { hay: 0x77744a, hayLit: 0x9b9060, barn: 0x6c3c32, barnLit: 0x92503f, roof: 0x5d5a56, white: 0xbcb8ad, whiteShade: 0xa3a7ad, slate: 0x55565c, hedge: 0x5a4a2c };

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// linear values of a display colour, for vertex colours the shaders light
const linear = (hex, gain = 1) => [16, 8, 0].map((n) => (((hex >> n) & 255) / 255) ** 2.2 * gain);
const display = (hex) => [16, 8, 0].map((n) => ((hex >> n) & 255) / 255);
const glsl = (v) => `vec3( ${v.map((x) => x.toFixed(4)).join(', ')} )`;

// ---------------------------------------------------------------- the drawn ground

const grounds = new WeakMap();

// Height of the ground as the ground layer draws it, anywhere: beyond 4 m from the trail its mesh is coarse and cuts corners of groundY, and what stands there must stand on the mesh.
function drawnGround(course) {
  let read = grounds.get(course);
  if (read) return read;
  const rows = groundRows(course).s;
  const reach = INNER[INNER.length - 1];
  const offs = [0, ...OUTER];
  const n = rows.length;
  // x and z of the edge vertex of every row, uphill and downhill
  const edge = [new Float64Array(n * 2), new Float64Array(n * 2)];
  const p = [0, 0];
  for (let i = 0; i < n; i++) {
    course.position(rows[i], p);
    const h = course.heading(rows[i]);
    for (let k = 0; k < 2; k++) {
      edge[k][i * 2] = p[0] + (k ? reach : -reach) * Math.sin(h);
      edge[k][i * 2 + 1] = p[1] + (k ? reach : -reach) * Math.cos(h);
    }
  }
  const near = [0, 0];
  const hint = [0, 0];
  // the strip between rows i and i + 1 on side k, if the point lies in it: its height there, or NaN
  function strip(k, i, x, z) {
    const e = edge[k];
    const x0 = e[i * 2];
    const x1 = e[i * 2 + 2];
    if (x0 === x1 || (x - x0) * (x - x1) > 0) return NaN;
    const side = k ? 1 : -1;
    const u = (x - x0) / (x1 - x0);
    const off = side * (z - mix(e[i * 2 + 1], e[i * 2 + 3], u));
    if (off < 0 || off > offs[offs.length - 1]) return NaN;
    let j = 0;
    while (j < offs.length - 2 && offs[j + 1] <= off) j++;
    const w = (off - offs[j]) / (offs[j + 1] - offs[j]);
    const ni = course.groundY(x0, e[i * 2 + 1] + side * offs[j]);
    const fi = course.groundY(x0, e[i * 2 + 1] + side * offs[j + 1]);
    const nj = course.groundY(x1, e[i * 2 + 3] + side * offs[j]);
    const fj = course.groundY(x1, e[i * 2 + 3] + side * offs[j + 1]);
    // the quad is cut as buildGroundChunk indexes it: from the far corner of this row downhill, from the near one uphill
    if (k) return u + w <= 1 ? ni + (nj - ni) * u + (fi - ni) * w : fj + (fi - fj) * (1 - u) + (nj - fj) * (1 - w);
    return w >= u ? ni + (fi - ni) * w + (fj - fi) * u : ni + (nj - ni) * u + (fj - nj) * w;
  }
  read = (x, z) => {
    course.fromWorld(x, z, near);
    if (Math.abs(near[1]) <= reach) return groundAt(course, near[0], near[1]);
    const k = near[1] > 0 ? 1 : 0;
    // most questions come from beside the last one
    for (let step = 0; step < n; step++) {
      for (const i of step ? [hint[k] - step, hint[k] + step] : [hint[k]]) {
        if (i < 0 || i > n - 2) continue;
        const y = strip(k, i, x, z);
        if (y === y) {
          hint[k] = i;
          return y;
        }
      }
    }
    return course.groundY(x, z);
  };
  grounds.set(course, read);
  return read;
}

// ---------------------------------------------------------------- the brook, shared with the spray

const brooks = new WeakMap();

// The brook as a staircase of pools: rows across the water from the top of the hill down, and the falls between them. A generator, so the layer that asks first can build it in slices.
// rows: { z, y, fall, left, right, depth }; falls: { x, y, z, drop }: the foot of each fall, where the spray rises.
export function* brookPlan(course) {
  const done = brooks.get(course);
  if (done) return done;
  const ground = drawnGround(course);
  const mid = course.position(BROOK.s, [0, 0]);
  const x = mid[0];
  const rnd = lcg(course.seed * 131 + 71);
  const step = 0.25;
  const z0 = mid[1] - WATER.up;
  const count = Math.round((WATER.up + WATER.down) / step) + 1;
  const bed = new Float64Array(count);
  let t0 = now();
  for (let i = 0; i < count; i++) {
    bed[i] = ground(x, z0 + i * step);
    if (now() - t0 > SLICE) {
      yield 0.3 * (i / count);
      t0 = now();
    }
  }
  const bedAt = (z) => {
    const u = clamp((z - z0) / step, 0, count - 1.001);
    const i = Math.floor(u);
    return bed[i] + (bed[i + 1] - bed[i]) * (u - i);
  };
  // the camera in the brook stands in the shallows at the head of a pool, with a fall in front of it
  const spot = CAMERAS.find((c) => c.id === 'brook');
  const keep = spot ? course.toWorld(spot.s, spot.d, [0, 0, 0])[2] : Infinity;
  const marks = []; // [z, level, how white]
  const falls = [];
  let z = z0;
  let level = bed[0] + WATER.skin;
  marks.push([z, level, 0]);
  while (z < z0 + WATER.up + WATER.down - 1) {
    let lip = z + mix(WATER.pool[0], WATER.pool[1], rnd());
    if (lip > keep - 1.7 && lip < keep + 1.3) lip = z < keep - 1.9 ? keep - 1.7 : keep + 1.3;
    const end = Math.min(lip + WATER.fall, z0 + (count - 1) * step);
    const half = (z + lip) / 2;
    marks.push([half, level - WATER.slope * (half - z), 0.03]);
    const top = level - WATER.slope * (lip - z);
    const foot = Math.min(top - 0.02, bedAt(end) + WATER.skin);
    marks.push([lip, top, 0.3], [end, foot, 1]);
    falls.push({ x, y: foot, z: end, drop: top - foot });
    // the white water runs out a little way into the next pool
    const out = Math.min(end + WATER.run, z0 + (count - 1) * step);
    if (out > end + 0.1) marks.push([out, foot - WATER.slope * (out - end), 0.22]);
    z = out;
    level = foot - WATER.slope * (out - end);
  }
  // where the water meets each bank, row by row
  const rows = [];
  for (const [at, y, fall] of marks) {
    const shore = [WATER.half, WATER.half];
    for (let k = 0; k < 2; k++) {
      let last = bedAt(at);
      for (let d = 0.2; d <= WATER.half; d += 0.2) {
        const g = ground(x + (k ? d : -d), at);
        if (g > y) {
          shore[k] = d - 0.2 + 0.2 * clamp((y - last) / Math.max(g - last, 1e-6), 0, 1);
          break;
        }
        last = g;
      }
    }
    rows.push({ z: at, y, fall, left: Math.max(shore[0], 0.25), right: Math.max(shore[1], 0.25), depth: Math.max(y - bedAt(at), 0) });
    if (now() - t0 > SLICE) {
      yield 0.3 + 0.7 * (rows.length / marks.length);
      t0 = now();
    }
  }
  const plan = { x, z: mid[1], rows, falls, bedAt, keep: spot ? course.toWorld(spot.s, spot.d, [0, 0, 0]) : null };
  brooks.set(course, plan);
  return plan;
}

// ---------------------------------------------------------------- shaders

const NO_SUN = 'vec2 trailOpenAt( vec3 p ) { return vec2( 1.0, 10.0 ); }\nfloat trailSunAt( vec3 p ) { return 1.0; }\n';
const GROWN = `
uniform vec3 uBikePos;
uniform vec3 uWindow;
// 1 where the trees stand whole, 0 where they are still in the ground: the same rule as theirs
float trailGrownAt( vec2 xz ) {
	vec2 fromBike = xz - uBikePos.xz;
	return ( 1.0 - smoothstep( uWindow.x, uWindow.y, length( fromBike ) ) ) * smoothstep( - uWindow.z, 10.0 - uWindow.z, fromBike.x );
}
`;

const PROP_VERTEX = `
attribute vec3 aTint;
attribute vec4 aMix; // what it is made of, moss, wet, and how open to the sky
attribute vec3 aFoot; // where it stands: it rises from there with the trees
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vMix;
#include <common>
#include <fog_pars_vertex>
${GROWN}
void main() {
	vec3 world = aFoot + ( position - aFoot ) * trailGrownAt( aFoot.xz );
	vWorld = world;
	vNormal = normal;
	vUv = uv;
	vTint = aTint;
	vMix = aMix;
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

// stone, the sign, boards and plain paint under the light of the trail; every pattern is divided by its mean, so the vertex colour is the colour
const PROP_FRAGMENT = (sunPars) => `
uniform sampler2D uRock;
uniform sampler2D uMoss;
uniform sampler2D uSign;
uniform sampler2D uPlank;
uniform sampler2D uNoise;
uniform sampler2D uLitter;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vMix;
#include <common>
#include <fog_pars_fragment>
${sunPars}
void main() {
	vec3 n = normalize( vNormal );
	if ( ! gl_FrontFacing ) n = - n;
	vec3 albedo = vTint;
	float gloss = 0.0;
	if ( vMix.x < 0.5 ) {
		// stone breaks along planes: its light comes partly from the facet under the pixel
		vec3 facet = normalize( cross( dFdx( vWorld ), dFdy( vWorld ) ) );
		// a stone the water has worn keeps its rounded normal (kind 0.25)
		n = normalize( mix( n, facet, vMix.x < 0.1 ? 0.55 : 0.0 ) );
		float mottle = texture2D( uNoise, vWorld.xz / 0.9 ).r;
		float grain = texture2D( uNoise, vUv * 2.3 ).g;
		vec3 rock = texture2D( uRock, vUv ).rgb / vec3( 0.254, 0.263, 0.248 );
		albedo *= mix( vec3( 1.0 ), rock, 0.85 ) * ( 0.62 + 0.76 * mottle );
		// moss keeps to the top and the shaded side, in cushions
		vec3 moss = texture2D( uMoss, vUv * 1.6 ).rgb;
		float lay = smoothstep( 0.55, 0.75, vMix.y * ( 0.45 + 0.55 * smoothstep( - 0.2, 0.7, n.y ) ) + 0.45 * ( grain - 0.5 ) + 0.2 * ( mottle - 0.5 ) );
		// lichen in grey-green patches on stone that has lain long and dry
		albedo = mix( albedo, vec3( 0.3, 0.32, 0.26 ) * ( 0.7 + 0.6 * grain ), 0.5 * ( 1.0 - max( vMix.z, 0.0 ) ) * smoothstep( 0.6, 0.7, texture2D( uNoise, vUv * 0.83 + 0.21 ).a ) );
		albedo = mix( albedo, moss * vec3( 0.85, 1.0, 0.7 ), lay );
		// leaves come to rest on the level parts
		vec3 litter = texture2D( uLitter, vWorld.xz / ${TILE.litter.toFixed(1)} ).rgb;
		float leaf = clamp( ( sqrt( dot( litter, vec3( 0.2126, 0.7152, 0.0722 ) ) ) - 0.14 ) / 0.42, 0.0, 1.0 );
		// a negative wetness is a share of leaves drifted over the stone
		float wet = max( vMix.z, 0.0 );
		float drift = max( - vMix.z, 0.0 );
		float cover = mix( 0.2 * ( 1.0 - wet ) * smoothstep( 0.6, 0.92, vNormal.y ) * ( 0.3 + 1.4 * texture2D( uNoise, vWorld.xz / 7.3 ).b ), 1.0, drift );
		albedo = mix( albedo, litter * vec3( 1.08, 1.0, 0.9 ), smoothstep( 1.0 - cover - 0.08, 1.0 - cover + 0.08, mix( 0.08, 0.92, leaf ) + 0.2 * ( grain - 0.5 ) ) );
		albedo *= mix( vec3( 1.0 ), vec3( 0.5, 0.44, 0.36 ), wet );
		gloss = 0.5 * wet * ( 1.0 - lay );
	} else if ( vMix.x < 1.5 ) {
		albedo *= texture2D( uSign, vUv ).rgb;
	} else if ( vMix.x < 2.5 ) {
		albedo *= texture2D( uPlank, vUv ).rgb / vec3( 0.754, 0.714, 0.617 );
		albedo *= 0.8 + 0.4 * texture2D( uNoise, vWorld.xy / 1.7 + vWorld.z / 2.3 ).r;
	} else {
		gloss = vMix.z;
	}
	float sun = trailSunAt( vWorld );
	// under a lit canopy the shade is full of light the leaves pass on, as it is for the trunks
	vec3 light = uSunLight * ( max( dot( n, uSunDir ), 0.0 ) * sun ) + ( mix( uGroundLight, uSkyLight, 0.5 + 0.5 * n.y ) * 1.5 + uSunLight * vec3( 0.07, 0.052, 0.028 ) ) * vMix.w;
	vec3 col = albedo * light;
	// wet stone and sheet metal throw the sky back
	vec3 view = normalize( cameraPosition - vWorld );
	float rim = pow( 1.0 - max( dot( n, view ), 0.0 ), 4.0 );
	col += gloss * ( mix( uGroundLight, uSkyLight, 0.6 ) * ( 0.05 + 0.5 * rim ) * vMix.w + uSunLight * ( sun * 0.5 * pow( max( dot( reflect( - view, n ), uSunDir ), 0.0 ), 30.0 ) ) );
	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;

// a line is a ribbon turned to the eye and never thinner than uThin pixels, so it does not break up into dots far away
const SAP_VERTEX = (sunPars) => `
attribute vec3 aOther; // the other end of the piece
attribute vec3 aLine; // which edge of the ribbon, m of tube, 1 for the black main line
attribute vec2 aFoot; // height of the ground under this end and under the other
uniform vec2 uView;
uniform float uThin;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec3 vColour;
#include <common>
#include <fog_pars_vertex>
${GROWN}
${sunPars}
void main() {
	vec3 a = position;
	vec3 b = aOther;
	a.y = aFoot.x + ( a.y - aFoot.x ) * trailGrownAt( a.xz );
	b.y = aFoot.y + ( b.y - aFoot.y ) * trailGrownAt( b.xz );
	vec4 va = viewMatrix * vec4( a, 1.0 );
	vec4 vb = viewMatrix * vec4( b, 1.0 );
	// an end behind the eye would turn the ribbon over: bring it to just in front
	float near = 0.06;
	if ( va.z > - near && vb.z < - near ) va = mix( va, vb, ( va.z + near ) / ( va.z - vb.z ) );
	if ( vb.z > - near && va.z < - near ) vb = mix( vb, va, ( vb.z + near ) / ( vb.z - va.z ) );
	vec4 pa = projectionMatrix * va;
	vec4 pb = projectionMatrix * vb;
	vec2 along = ( pb.xy / max( pb.w, 0.0001 ) - pa.xy / max( pa.w, 0.0001 ) ) * uView;
	float span = length( along );
	vec2 across = span > 0.0001 ? vec2( - along.y, along.x ) / span : vec2( 0.0, 1.0 );
	float wide = max( aLine.y * projectionMatrix[ 1 ][ 1 ] * 0.5 * uView.y / max( pa.w, 0.0001 ), uThin );
	pa.xy += across * ( aLine.x * wide * pa.w ) / uView;
	// tubing is clear plastic: it glows a little with the sun behind it and never goes black in the shade
	float sun = trailSunAt( a );
	vec3 light = uSunLight * ( 0.55 * sun ) + uSkyLight * 0.85 + uGroundLight * 0.35;
	vColour = mix( ${glsl(linear(TINTS.sap))} * ( light + uSunLight * 0.07 ), ${glsl(linear(TINTS.main))} * light, aLine.z );
	vec4 mvPosition = va;
	gl_Position = pa;
	#include <fog_vertex>
}
`;

const SAP_FRAGMENT = `
varying vec3 vColour;
#include <common>
#include <fog_pars_fragment>
void main() {
	gl_FragColor = vec4( vColour, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;

const WATER_VERTEX = `
attribute vec4 aFlow; // m down the brook, how white, across with 1 at the bank, m of water
varying vec3 vWorld;
varying vec4 vFlow;
#include <common>
#include <fog_pars_vertex>
void main() {
	vWorld = position;
	vFlow = aFlow;
	vec4 mvPosition = viewMatrix * vec4( position, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

// tea-dark water over cobbles: the misty wood and the crowns on its skin, white only where it drops
const WATER_FRAGMENT = (sunPars) => `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uDeck;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec3 vWorld;
varying vec4 vFlow;
#include <common>
#include <fog_pars_fragment>
${sunPars}
void main() {
	float fall = vFlow.y;
	// 1 on still water, 0 on the falls and the run below them
	float still = 1.0 - smoothstep( 0.04, 0.3, fall );
	float speed = mix( 1.5, 0.07, still );
	vec2 at = vec2( vWorld.x, vFlow.x );
	// the noise has 16 cells to a unit: swells of about a metre and a third of one, slow on a pool, and a chop of a few centimetres on the run
	vec4 r1 = texture2D( uNoise, at * vec2( 0.07, 0.055 ) + vec2( 0.02 * sin( 0.09 * uTime ), - uTime * speed * 0.025 ) );
	vec4 r2 = texture2D( uNoise, at * vec2( 0.19, 0.16 ) + vec2( 0.41 + 0.01 * sin( 0.13 * uTime ), - uTime * speed * 0.06 ) );
	vec4 r4 = texture2D( uNoise, at * vec2( 0.55, 0.38 ) + vec2( 0.13, - uTime * speed * 0.2 ) );
	// a pool is only stirred: strong swells there tile into a ripple pattern
	vec2 tilt = ( r1.rb - 0.5 ) * mix( 0.13, 0.07, still ) + ( r2.ga - 0.5 ) * mix( 0.08, 0.05, still ) + ( r4.rg - 0.5 ) * 0.22 * ( 1.0 - still );
	// the face of a fall leans toward the foot of the brook
	vec3 n = normalize( vec3( tilt.x, 1.0, tilt.y + 0.9 * smoothstep( 0.3, 1.0, fall ) ) );
	vec3 view = normalize( cameraPosition - vWorld );
	float facing = max( dot( n, view ), 0.0 );
	// dark water in shade throws back little: a strong mirror of the mist reads as grey glass
	float mirror = min( 0.02 + 0.98 * pow( 1.0 - facing, 5.0 ), mix( 0.34, 0.2, still ) );
	float sun = trailSunAt( vWorld );
	vec2 open = trailOpenAt( vWorld );
	vec3 ambient = mix( uGroundLight, uSkyLight, 0.85 );
	// what shows through: dark tea in the pools, a little amber where it runs shallow over the cobbles
	float depth = vFlow.w * ( 1.0 - 0.75 * smoothstep( 0.35, 1.0, abs( vFlow.z ) ) );
	vec3 body = mix( ${glsl(linear(0x3b2c1d, 0.55))}, ${glsl(linear(0x110c08, 0.7))}, smoothstep( 0.03, 0.28, depth ) );
	vec4 bed = texture2D( uNoise, vWorld.xz * 0.55 + n.xz * 0.02 );
	float cobble = smoothstep( 0.38, 0.6, bed.r ) * ( 0.6 + 0.8 * bed.g );
	float clear = 1.0 - smoothstep( 0.05, 0.35, depth );
	body *= mix( 1.0, 0.4 + 0.8 * cobble, 0.25 + 0.6 * clear );
	vec3 col = body * ( ambient + uSunLight * ( 0.4 * sun ) );
	// the skin throws back the wood: at eye level the mist with dark stems standing in it, higher up the crowns with the pale sky in their gaps
	vec3 r = reflect( - view, n );
	float up = max( r.y, 0.0 );
#ifdef USE_FOG
	vec3 mist = fogColor;
#else
	vec3 mist = ${glsl(linear(0xc9c2b4))};
#endif
	// 24 stems round the horizon, so the noise closes on itself
	float az = atan( r.z, r.x ) * 3.8197;
	float stems = smoothstep( 0.5, 0.75, texture2D( uNoise, vec2( az, 0.37 ) ).r + 0.25 * ( texture2D( uNoise, vec2( az * 3.0, 0.61 ) ).g - 0.5 ) );
	vec3 low = mist * mix( 0.45, 0.22, 0.8 * stems * smoothstep( 0.0, 0.05, up ) );
	vec3 crown = mix( ${glsl(linear(0x1a2016))}, ${glsl(linear(0x463a1e))}, texture2D( uNoise, r.xz / max( r.y, 0.25 ) * 0.03 ).a ) * ( ambient * 1.5 + uSunLight * 0.06 );
	crown = mix( crown, mist, 0.35 );
	float gap = open.x * smoothstep( 0.62, 0.86, texture2D( uNoise, r.xz / max( r.y, 0.25 ) * 0.022 + 0.3 ).g );
	vec3 high = mix( crown, mix( mist, ${glsl(linear(0xa9bedd))}, 0.4 ), gap );
	vec3 above = mix( low, high, smoothstep( 0.06, 0.4, up ) );
	// the banks and the deck over the water throw back their dark undersides
	float dark = max( smoothstep( 0.55, 1.0, abs( vFlow.z ) ), 1.0 - smoothstep( 0.4, 2.4, abs( vWorld.z - uDeck ) ) );
	above *= ( 1.0 - 0.75 * dark ) * vec3( 0.86, 0.8, 0.7 );
	col = mix( col, above, mirror * ( 0.3 + 0.7 * still ) );
	col += uSunLight * ( sun * 0.4 * pow( max( dot( r, uSunDir ), 0.0 ), 200.0 ) );
	// white water: a sheet down the face of a fall, white through and veined grey where it thins, then froth that drifts off in patches; never on a pool
	vec4 r3 = texture2D( uNoise, at * vec2( 0.9, 0.3 ) - vec2( 0.0, uTime * 0.11 ) );
	// a second, finer set of veins at a scale that does not divide the first, so the sheet does not read as a comb
	vec4 r7 = texture2D( uNoise, at * vec2( 2.3, 0.53 ) + vec2( 0.37, - uTime * 0.17 ) );
	vec4 r6 = texture2D( uNoise, at * vec2( 0.4, 0.05 ) + vec2( 0.7, 0.0 ) );
	float face = smoothstep( 0.55, 0.95, fall ) * ( 1.0 - 0.6 * smoothstep( 0.4, 1.0, abs( vFlow.z ) ) ) * smoothstep( 0.2, 0.5, r6.a );
	float sheet = face * mix( 0.5, 0.92, smoothstep( 0.25, 0.7, 0.6 * r3.g + 0.4 * r7.b + 0.3 * ( r2.r - 0.5 ) + 0.2 * face ) );
	vec4 r5 = texture2D( uNoise, at * vec2( 0.3, 0.22 ) - vec2( 0.0, uTime * 0.2 ) );
	float froth = smoothstep( 0.22, 0.7, fall ) * smoothstep( 0.62, 0.82, r5.b + 0.3 * fall - 0.15 ) * ( 1.0 - smoothstep( 0.6, 1.0, abs( vFlow.z ) ) );
	float foam = max( sheet, 0.6 * froth );
	vec3 white = vec3( 0.58, 0.61, 0.61 ) * ( ambient * 1.3 + uSunLight * ( 0.4 * sun ) ) + mist * 0.12;
	col = mix( col, white, foam );
	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;

// the farms stand where the sky draws its hills: at one bearing whatever the camera does, behind the first hill and in its mist
const VALLEY_VERTEX = `
attribute vec4 aColour;
uniform float uPlane;
uniform float uDrawn;
varying vec3 vDir;
varying vec4 vColour;
void main() {
	vDir = position + vec3( 0.0, uPlane - cameraPosition.y, 0.0 );
	vColour = aColour;
	gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + uDrawn * vDir, 1.0 );
}
`;

const VALLEY_FRAGMENT = `
uniform sampler2D uNoise;
uniform float uDrop;
uniform float uShow;
uniform vec3 uSunDir;
uniform vec3 uFar;
varying vec3 vDir;
varying vec4 vColour;
float skyline( float az, float row, float turns ) {
	return textureLod( uNoise, vec2( az * 0.159155 * turns, row ), 0.0 ).r - 0.5;
}
void main() {
	vec3 d = normalize( vDir );
	float az = atan( d.z, d.x );
	float el = asin( d.y );
	// the crest of the near hill and the mist behind it, as the sky has them
	float mean = ( ${HILLS.near[1].toFixed(1)} - uDrop ) / ${HILLS.near[0].toFixed(1)};
	float top = mean + ${HILLS.near[2].toFixed(1)} * ( skyline( az, 0.67, 2.0 ) + 0.3 * skyline( az, 0.84, 8.0 ) ) / ${HILLS.near[0].toFixed(1)};
	float level = mean + 0.034 * ( 0.3 + 2.4 * skyline( az + 2.0, 1.2, 2.0 ) + 0.5 * skyline( az, 1.08, 10.0 ) + 0.22 * skyline( az, 1.44, 38.0 ) );
	float toSun = max( dot( d, uSunDir ), 0.0 );
	vec3 tint = mix( vec3( 1.0 ), vec3( 1.049, 0.987, 0.821 ), toSun * toSun * toSun );
	// mown in swaths and grazed in patches: a field is not one flat green
	vec3 col = vColour.rgb * ( 0.86 + 0.28 * textureLod( uNoise, vec2( az * 7.0, el * 55.0 ), 0.0 ).g ) * ( 0.92 + 0.16 * textureLod( uNoise, vec2( az * 31.0, el * 9.0 ), 0.0 ).b );
	col = mix( col, uFar, ${VALLEY.haze.toFixed(2)} ) * tint;
	// the valley mist as the sky draws it over the hill behind: thin, in wisps, thinning upward a long way, so no edge is drawn
	float banks = 0.45 + 0.55 * smoothstep( - 0.2, 0.2, skyline( az + 1.3, 1.3, 22.0 ) );
	float lies = 1.0 - smoothstep( level - 0.0612, level + 0.0238, el );
	col = mix( col, mix( ${glsl(display(0xf0f2e8))} * tint, mix( ${glsl(display(0x797c8d))}, uFar, 0.1 ), 0.3 ), 0.6 * banks * lies * lies );
	float clear = smoothstep( top + 0.008, top + 0.016, el );
	gl_FragColor = vec4( col, vColour.a * uShow * clear );
}
`;

// ---------------------------------------------------------------- geometry in the making

// Standing props of one stretch of the trail in world space.
function createBatch() {
  const position = [];
  const normal = [];
  const uv = [];
  const tint = [];
  const mixes = [];
  const foot = [];
  const index = [];
  return {
    index,
    // world X from and to of the big things in it and of the blazes, which show only from near by
    big: [Infinity, -Infinity],
    small: [Infinity, -Infinity],
    mark(x, reach = 0, small = false) {
      const range = small ? this.small : this.big;
      range[0] = Math.min(range[0], x - reach);
      range[1] = Math.max(range[1], x + reach);
    },
    get count() {
      return position.length / 3;
    },
    // kind: 0 stone, 1 the sign, 2 boards, 3 plain; then moss, wet or gloss, and how open to the sky
    vertex(p, n, u, v, colour, kind, moss, wet, open, at) {
      position.push(p[0], p[1], p[2]);
      normal.push(n[0], n[1], n[2]);
      uv.push(u, v);
      tint.push(colour[0], colour[1], colour[2]);
      mixes.push(kind, moss, wet, open);
      foot.push(at[0], at[1], at[2]);
      return position.length / 3 - 1;
    },
    // four corners counter-clockwise from outside, with their texture coordinates
    face(corners, uvs, colour, kind, at, { gloss = 0, open = 1 } = {}) {
      const [a, b, c] = corners;
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      n[0] /= len; n[1] /= len; n[2] /= len;
      const first = position.length / 3;
      corners.forEach((p, i) => this.vertex(p, n, uvs[i][0], uvs[i][1], colour, kind, 0, gloss, open, at));
      for (let i = 1; i < corners.length - 1; i++) index.push(first, first + i, first + i + 1);
    },
    // triangles given by their corners, each turned so that it faces `out`
    faces(list, out) {
      for (let i = 0; i < list.length; i += 3) {
        const [a, b, c] = [list[i] * 3, list[i + 1] * 3, list[i + 2] * 3];
        const e1 = [position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]];
        const e2 = [position[c] - position[a], position[c + 1] - position[a + 1], position[c + 2] - position[a + 2]];
        const facing = (e1[1] * e2[2] - e1[2] * e2[1]) * out[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * out[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * out[2];
        if (facing >= 0) index.push(list[i], list[i + 1], list[i + 2]);
        else index.push(list[i], list[i + 2], list[i + 1]);
      }
    },
    geometry() {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      g.setAttribute('aTint', new BufferAttribute(new Float32Array(tint), 3));
      g.setAttribute('aMix', new BufferAttribute(new Float32Array(mixes), 4));
      g.setAttribute('aFoot', new BufferAttribute(new Float32Array(foot), 3));
      g.setIndex(position.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// One fieldstone: a lumpy block of a few rings, long along its yaw and open underneath, where nobody looks. centre: its middle; foot: where it rises from.
// smooth: worn round, drawn without facets; dark: share of its colour left at its foot, where it stays damp
function stone(batch, centre, yaw, size, tilt, moss, rnd, shape, { wet = 0, gain = 1, foot = null, closed = false, warm = 1, long = 0.5, high = 0.45, deep = 0.42, smooth = false, dark = 1 } = {}) {
  const a = size * (long + 0.1 * rnd());
  const b = size * (high + 0.07 * rnd());
  const c = size * (deep + 0.1 * rnd());
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const pick = TINTS.rock[Math.floor(rnd() * TINTS.rock.length) % TINTS.rock.length];
  const tone = linear(pick, gain * mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
  tone[2] *= warm;
  tone[1] *= 0.5 + 0.5 * warm;
  const at = foot || [centre[0], centre[1] - b, centre[2]];
  const u0 = rnd() * 7;
  const v0 = rnd() * 7;
  const first = batch.count;
  // the stone's own x, y, z to the world: tipped about its short level axis, then turned
  const place = (x, y, z, out) => {
    const tx = x * ct - y * st;
    const ty = x * st + y * ct;
    out[0] = tx * cy + z * sy;
    out[1] = ty;
    out[2] = -tx * sy + z * cy;
    return out;
  };
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  const put = (dx, dy, dz, lump, open) => {
    place(a * dx * lump, b * dy * lump, c * dz * lump, p);
    place(dx / a, dy / b, dz / c, n);
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const shade = (open < 0.6 ? 0.7 : 1) * mix(dark, 1, smoothstep(-0.7, 0.25, dy));
    batch.vertex([centre[0] + p[0], centre[1] + p[1], centre[2] + p[2]], [n[0] / len, n[1] / len, n[2] / len],
      u0 + (a * dx + 0.5 * b * dy) / TILE.rock, v0 + (c * dz + 0.5 * b * dy) / TILE.rock, [tone[0] * shade, tone[1] * shade, tone[2] * shade], smooth ? 0.25 : 0, moss, wet, open, at);
  };
  put(0, 1, 0, 0.82 + 0.2 * rnd(), 1);
  const sides = shape.sides;
  shape.rings.forEach(([up, share, turn], r) => {
    const el = (up * Math.PI) / 180;
    const open = up > 30 ? 0.97 : up > -20 ? 0.85 : 0.55;
    for (let j = 0; j < sides; j++) {
      const az = ((j + turn) / sides) * 2 * Math.PI;
      const flat = share / Math.cos(el);
      put(Math.cos(el) * Math.cos(az) * flat, Math.sin(el), Math.cos(el) * Math.sin(az) * flat, r === shape.rings.length - 1 ? 1 : 0.86 + 0.26 * rnd(), open);
    }
  });
  for (let j = 0; j < sides; j++) batch.index.push(first, first + 1 + ((j + 1) % sides), first + 1 + j);
  if (closed) {
    // a stone that may be seen from below gets its underside
    const last = first + 1 + (shape.rings.length - 1) * sides;
    put(0, -0.93, 0, 1, 0.45);
    for (let j = 0; j < sides; j++) batch.index.push(last + sides, last + j, last + ((j + 1) % sides));
  }
  for (let r = 0; r < shape.rings.length - 1; r++) {
    const upper = first + 1 + r * sides;
    const lower = upper + sides;
    // a ring half a side on from the one below meets it in triangles, not in skewed quads
    const off = shape.rings[r][2] > shape.rings[r + 1][2] ? 1 : 0;
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      batch.index.push(upper + j, upper + j1, lower + ((j + off) % sides), upper + j1, lower + ((j1 + off) % sides), lower + ((j + off) % sides));
    }
  }
}

// ---------------------------------------------------------------- the layer

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createProps(env) {
  const { course, scatter, textures, atmosphere } = env;
  const group = new Group();
  group.name = 'trail-props';
  const base = (typeof env.tier === 'string' ? TIERS[env.tier] : env.tier) || TIERS.desktop;
  const shape = STONES[env.tier] || STONES.desktop;
  const flats = FLATS[env.tier] || FLATS.desktop;
  const shared = atmosphere ? atmosphere.uniforms : {
    uTime: { value: 0 }, uSunDir: { value: new Vector3(0.72, 0.342, 0.604) }, uBikePos: { value: new Vector3() },
    uSunLight: { value: new Vector3(3.5, 2.4, 1.2) }, uSkyLight: { value: new Vector3(0.14, 0.19, 0.25) }, uGroundLight: { value: new Vector3(0.11, 0.05, 0.01) },
  };
  const sun = atmosphere && atmosphere.sun ? atmosphere.sun : { glsl: NO_SUN, uniforms: {} };
  const window = { value: new Vector3(base.far - EDGE[0], base.far - EDGE[1], DRAWN.behind) };
  const light = { uSunDir: shared.uSunDir, uSunLight: shared.uSunLight, uSkyLight: shared.uSkyLight, uGroundLight: shared.uGroundLight };
  const fogged = () => ({ ...UniformsUtils.clone(UniformsLib.fog), uTrailFogSun: shared.uSunDir });
  const defines = atmosphere ? { TRAIL_FOG_SUN: '' } : {};
  const disposables = [];
  const parts = []; // { mesh, big, small, triangles }: a mesh, and the stretches of world X its big things and its blazes stand on
  const at = [0, 0, 0];
  const near = [0, 0];
  const size = new Vector2();
  let far = base.far;
  let sap = null; // { mesh, mids, pieces }
  let water = null;
  let valley = null;
  let sky = null;
  let built = false;

  const { trees, treeKind, treeRadius } = scatter;
  const P = scatter.props || {};
  let trunks = null; // rings of the near trunk of each archetype, read from the trees' own geometry
  let ground = null; // the drawn ground, asked for when the building starts

  // ---- trunks

  // rings below 7 m as { y, x, z, out: 3 per side }, and the chest radius of the model
  function readTrunk(k) {
    const made = k === 4 ? conifer(0, scatter.seed) : broadleaf(ARCHETYPES[k], 0, scatter.seed);
    const p = made.wood.attributes.position.array;
    const o = made.wood.attributes.aOut.array;
    const rings = [];
    let i = 0;
    while (i < p.length / 3) {
      let j = i + 1;
      while (j < p.length / 3 && p[j * 3] === p[i * 3] && p[j * 3 + 1] === p[i * 3 + 1] && p[j * 3 + 2] === p[i * 3 + 2]) j++;
      if (rings.length && p[i * 3 + 1] <= rings[rings.length - 1].y) break;
      // the last vertex of a ring repeats the first
      rings.push({ y: p[i * 3 + 1], x: p[i * 3], z: p[i * 3 + 2], out: Array.from(o.subarray(i * 3, (j - 1) * 3)) });
      if (p[i * 3 + 1] > 7) break;
      i = j;
    }
    made.wood.dispose();
    made.cards.dispose();
    const chest = rings.find((r) => Math.abs(r.y - 1.3) < 0.01) || rings[Math.min(2, rings.length - 1)];
    return { rings, chest: Math.hypot(chest.out[0], chest.out[1], chest.out[2]) };
  }

  // The outline of tree i at h m over its foot, in the world: x and z per side, as the tree layer places and thickens the trunk.
  function sectionOf(i, h) {
    const trunk = trunks[treeKind[i]];
    const o = i * RECORD;
    const s = trees[o + 4];
    const cy = Math.cos(trees[o + 3]) * s;
    const sy = Math.sin(trees[o + 3]) * s;
    const cl = Math.cos(trees[o + 5]);
    const sl = Math.sin(trees[o + 5]);
    const girth = treeRadius[i] / (trunk.chest * s);
    const y = h / (s * cl);
    let r = 0;
    while (r < trunk.rings.length - 2 && trunk.rings[r + 1].y < y) r++;
    const lower = trunk.rings[r];
    const upper = trunk.rings[r + 1];
    const t = clamp((y - lower.y) / (upper.y - lower.y), 0, 1.5);
    const sides = Math.min(lower.out.length, upper.out.length) / 3;
    const outline = [];
    for (let j = 0; j < sides; j++) {
      const px = mix(lower.x + lower.out[j * 3] * girth, upper.x + upper.out[j * 3] * girth, t);
      const py = mix(lower.y + lower.out[j * 3 + 1] * girth, upper.y + upper.out[j * 3 + 1] * girth, t);
      const pz = mix(lower.z + lower.out[j * 3 + 2] * girth, upper.z + upper.out[j * 3 + 2] * girth, t);
      outline.push(trees[o] + cy * cl * px + cy * sl * py + sy * pz, trees[o + 2] - sy * cl * px - sy * sl * py + cy * pz);
    }
    return outline;
  }

  // The point of the bark of tree i at h m over its foot that faces (dx, dz), and the way the bark faces there: [x, y, z, nx, nz].
  function barkAt(i, h, dx, dz) {
    const outline = sectionOf(i, h);
    const sides = outline.length / 2;
    let cx = 0;
    let cz = 0;
    for (let j = 0; j < sides; j++) {
      cx += outline[j * 2] / sides;
      cz += outline[j * 2 + 1] / sides;
    }
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    let best = null;
    for (let j = 0; j < sides; j++) {
      const ax = outline[j * 2] - cx;
      const az = outline[j * 2 + 1] - cz;
      const bx = outline[((j + 1) % sides) * 2] - cx;
      const bz = outline[((j + 1) % sides) * 2 + 1] - cz;
      // where the ray from the middle crosses this side
      const ex = bx - ax;
      const ez = bz - az;
      const det = ux * ez - uz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = (ax * ez - az * ex) / det;
      const w = (ax * uz - az * ux) / det;
      if (t <= 0 || w < -0.001 || w > 1.001) continue;
      if (!best || t < best[0]) {
        let nx = ez;
        let nz = -ex;
        if (nx * ux + nz * uz < 0) {
          nx = -nx;
          nz = -nz;
        }
        const nl = Math.hypot(nx, nz) || 1;
        best = [t, nx / nl, nz / nl];
      }
    }
    const reach = best ? best[0] : treeRadius[i];
    return [cx + ux * reach, trees[i * RECORD + 1] + h, cz + uz * reach, best ? best[1] : ux, best ? best[2] : uz];
  }

  // ---- sap lines

  // true where a point is over the tread or in the lane a camera looks down
  function inTheWay(x, z) {
    course.fromWorld(x, z, near);
    if (Math.abs(near[1]) < MASKS.corridor + SAP.clear) return true;
    for (const lane of MASKS.lanes) {
      if (near[0] >= lane.s0 && near[0] <= lane.s1 && near[1] * lane.side > 0 && Math.abs(near[1]) <= lane.reach + SAP.clear) return true;
    }
    return false;
  }

  function* buildSap() {
    const posts = P.sapPosts;
    const lines = P.sapLines;
    if (!posts || !posts.length) return;
    const pieces = []; // ax, ay, az, foot, bx, by, bz, foot, width, black
    const strand = (points, width, black) => {
      for (let i = 0; i < points.length - 1; i++) pieces.push([...points[i], ...points[i + 1], width, black]);
    };
    const treeOf = (post) => posts[post * PROP + 4];
    const footOf = (post) => posts[post * PROP + 1];
    // a line from the bark of one post to the bark of another, h m over each foot, hanging a little
    const span = (pa, pb, ha, hb, sag, width, black, check = true) => {
      const dx = posts[pb * PROP] - posts[pa * PROP];
      const dz = posts[pb * PROP + 2] - posts[pa * PROP + 2];
      const a = barkAt(treeOf(pa), ha, dx, dz);
      const b = barkAt(treeOf(pb), hb, -dx, -dz);
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const cuts = length < 3 ? 2 : length < 7 ? 3 : 4;
      const hang = clamp(sag * (length / SAP.span) ** 1.5, 0.03, 0.4);
      const points = [];
      for (let i = 0; i <= cuts; i++) {
        const t = i / cuts;
        const x = mix(a[0], b[0], t);
        const z = mix(a[2], b[2], t);
        if (check && i > 0 && i < cuts && inTheWay(x, z)) return null;
        points.push([x, mix(a[1], b[1], t) - hang * 4 * t * (1 - t), z, mix(footOf(pa), footOf(pb), t)]);
      }
      strand(points, width, black);
      return { a, b, length, hang };
    };
    const rnd = lcg(scatter.seed * 53 + 17);
    const first = new Array(posts.length / PROP).fill(null);
    let t0 = now();
    for (let l = 0; l < lines.length; l += 2) {
      const made = span(lines[l], lines[l + 1], SAP.height, SAP.height, SAP.sag, SAP.lateral, 0);
      if (made) {
        if (!first[lines[l]]) first[lines[l]] = [made.a, made.b, made];
        if (!first[lines[l + 1]]) first[lines[l + 1]] = [made.b, made.a, made];
      }
      if (now() - t0 > SLICE) {
        yield 0.5 * (l / lines.length);
        t0 = now();
      }
    }
    // a lateral among the maples behind the start, so the first picture has the blue line in it
    const behind = [];
    for (let i = 0; i < trees.length / RECORD; i++) {
      if (!(scatter.treeSpecies && scatter.treeSpecies[i] <= 1)) continue;
      course.fromWorld(trees[i * RECORD], trees[i * RECORD + 2], near);
      if (near[0] > OPENING_SAP.s[0] && near[0] < OPENING_SAP.s[1] && Math.abs(near[1]) > OPENING_SAP.d[0] && Math.abs(near[1]) < OPENING_SAP.d[1]) behind.push([near[0], i, Math.sign(near[1])]);
    }
    behind.sort((a, b) => a[2] - b[2] || a[0] - b[0]);
    for (let k = 0, made = 0; k < behind.length - 1 && made < OPENING_SAP.spans; k++) {
      if (behind[k][2] !== behind[k + 1][2]) continue;
      const i = behind[k][1];
      const j = behind[k + 1][1];
      const dx = trees[j * RECORD] - trees[i * RECORD];
      const dz = trees[j * RECORD + 2] - trees[i * RECORD + 2];
      const length = Math.hypot(dx, dz);
      if (length < OPENING_SAP.gap[0] || length > OPENING_SAP.gap[1]) continue;
      const a = barkAt(i, SAP.height, dx, dz);
      const b = barkAt(j, SAP.height, -dx, -dz);
      const hang = clamp(SAP.sag * (length / SAP.span) ** 1.5, 0.03, 0.4);
      const fa = trees[i * RECORD + 1];
      const fb = trees[j * RECORD + 1];
      const points = [];
      for (let t = 0; t <= 1.001; t += 1 / 3) points.push([mix(a[0], b[0], t), mix(a[1], b[1], t) - hang * 4 * t * (1 - t), mix(a[2], b[2], t), mix(fa, fb, t)]);
      strand(points, SAP.lateral, 0);
      made++;
    }
    // the drop line of every tapped tree: from the spout down to its lateral
    for (let post = 0; post < first.length; post++) {
      const line = first[post];
      if (!line) continue;
      const [a, b, made] = line;
      const t = Math.min(0.45, SAP.joint / Math.max(made.length, 0.1));
      const joint = [mix(a[0], b[0], t), mix(a[1], b[1], t) - made.hang * 4 * t * (1 - t), mix(a[2], b[2], t)];
      const turn = (rnd() < 0.5 ? -1 : 1) * (0.5 + 0.7 * rnd());
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const tap = barkAt(treeOf(post), mix(SAP.tap[0], SAP.tap[1], rnd()), dx * Math.cos(turn) - dz * Math.sin(turn), dx * Math.sin(turn) + dz * Math.cos(turn));
      const foot = footOf(post);
      const belly = [mix(tap[0], joint[0], 0.35) + tap[3] * 0.05, mix(tap[1], joint[1], 0.62), mix(tap[2], joint[2], 0.35) + tap[4] * 0.05, foot];
      strand([[tap[0] + tap[3] * 0.01, tap[1], tap[2] + tap[4] * 0.01, foot], belly, [...joint, foot]], SAP.lateral, 0);
      if (now() - t0 > SLICE) {
        yield 0.5 + 0.3 * (post / first.length);
        t0 = now();
      }
    }
    // the one line over the trail, out of reach of a rider, and down each trunk to the laterals
    if (P.sapCrossing && P.sapCrossing.length >= 2) {
      const [pa, pb] = P.sapCrossing;
      let tread = -Infinity;
      for (let t = 0; t <= 1; t += 0.05) {
        course.fromWorld(mix(posts[pa * PROP], posts[pb * PROP], t), mix(posts[pa * PROP + 2], posts[pb * PROP + 2], t), near);
        if (Math.abs(near[1]) < MASKS.corridor + 0.6) tread = Math.max(tread, course.profile(near[0]));
      }
      if (tread > -Infinity) {
        const ha = tread + SAP.over - footOf(pa);
        const hb = tread + SAP.over - footOf(pb);
        const made = span(pa, pb, ha, hb, 0.07, SAP.lateral, 0, false);
        for (const [post, h, end, other] of [[pa, ha, made.a, made.b], [pb, hb, made.b, made.a]]) {
          const low = barkAt(treeOf(post), SAP.height, other[0] - end[0], other[2] - end[2]);
          const half = barkAt(treeOf(post), (h + SAP.height) / 2, other[0] - end[0], other[2] - end[2]);
          strand([[end[0], end[1], end[2], footOf(post)], [half[0] + half[3] * 0.01, half[1], half[2] + half[4] * 0.01, footOf(post)], [low[0], low[1], low[2], footOf(post)]], SAP.lateral, 0);
        }
      }
    }
    // the black main line along the downhill edge of the sugarbush, post to post
    const band = [];
    for (let post = 0; post < first.length; post++) {
      course.fromWorld(posts[post * PROP], posts[post * PROP + 2], near);
      if (near[1] > SAP.band[0] && near[1] < SAP.band[1]) band.push([near[0], near[1], post]);
    }
    band.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < band.length;) {
      let next = -1;
      let cost = Infinity;
      for (let j = i + 1; j < band.length && band[j][0] - band[i][0] < SAP.hop; j++) {
        const c = band[j][0] - band[i][0] + 0.8 * Math.abs(band[j][1] - band[i][1]);
        if (band[j][0] - band[i][0] > 2.5 && c < cost) {
          cost = c;
          next = j;
        }
      }
      if (next < 0) break;
      span(band[i][2], band[next][2], SAP.mainHeight, SAP.mainHeight, 0.22, SAP.main, 1);
      i = next;
    }
    yield 0.9;
    // pieces in order of X, so the stretch around the bike is one run of the index
    pieces.sort((a, b) => a[0] + a[4] - b[0] - b[4]);
    const count = pieces.length;
    const position = new Float32Array(count * 12);
    const other = new Float32Array(count * 12);
    const line = new Float32Array(count * 12);
    const foot = new Float32Array(count * 8);
    const index = new Uint16Array(count * 6);
    const mids = new Float32Array(count);
    pieces.forEach((piece, k) => {
      mids[k] = (piece[0] + piece[4]) / 2;
      // two vertices at each end; seen from the far end the ribbon's edges swap
      for (let v = 0; v < 4; v++) {
        const here = v < 2 ? 0 : 4;
        const there = v < 2 ? 4 : 0;
        position.set(piece.slice(here, here + 3), (k * 4 + v) * 3);
        other.set(piece.slice(there, there + 3), (k * 4 + v) * 3);
        line.set([v === 0 || v === 3 ? 1 : -1, piece[8], piece[9]], (k * 4 + v) * 3);
        foot.set([piece[here + 3], piece[there + 3]], (k * 4 + v) * 2);
      }
      index.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('aOther', new BufferAttribute(other, 3));
    geometry.setAttribute('aLine', new BufferAttribute(line, 3));
    geometry.setAttribute('aFoot', new BufferAttribute(foot, 2));
    geometry.setIndex(new BufferAttribute(index, 1));
    const material = new ShaderMaterial({
      name: 'trail-sap',
      defines,
      uniforms: { ...fogged(), ...light, ...sun.uniforms, uBikePos: shared.uBikePos, uWindow: window, uView: { value: new Vector2(1280, 720) }, uThin: { value: SAP.thin } },
      vertexShader: SAP_VERTEX(sun.glsl),
      fragmentShader: SAP_FRAGMENT,
      side: DoubleSide,
      fog: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = 'trail-sap';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    // the least width is in pixels of the picture being drawn, and a taller picture gets a thicker least line
    mesh.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(size);
      material.uniforms.uView.value.copy(size);
      material.uniforms.uThin.value = SAP.thin * Math.max(1, Math.min(size.x, size.y) / 720);
    };
    disposables.push(geometry, material);
    group.add(mesh);
    sap = { mesh, mids, count, drawn: 0 };
  }

  // ---- standing props: walls, the boards and blazes, the sugarhouse, the stones of the brook

  const bins = new Map();
  const binAt = (x) => {
    const k = Math.max(0, Math.floor(x / BIN));
    if (!bins.has(k)) bins.set(k, createBatch());
    return bins.get(k);
  };

  function* buildWalls() {
    const stones = P.wallStones;
    if (!stones || !stones.length) return;
    const rnd = lcg(scatter.seed * 37 + 3);
    let t0 = now();
    // the records of one wall, in the order the scatter laid them: two face stones, then one for the top
    const walls = []; // [x, z, offset of the record]
    for (let o = 0; o < stones.length; o += 8) {
      const last = walls[walls.length - 1];
      if (last && Math.hypot(stones[o] - last[last.length - 1][0], stones[o + 2] - last[last.length - 1][1]) < 2 * BIN) last.push([stones[o], stones[o + 2], o]);
      else walls.push([[stones[o], stones[o + 2], o]]);
    }
    // A New England wall is laid dry: two faces of flat fieldstones in rough courses that break joint, leaning in to a row of caps,
    // the middle filled with small stone and leaves. The records say where the wall stands and where it is left open.
    for (const wall of walls) {
      let lo = wall[0];
      let hi = wall[0];
      let cx = 0;
      let cz = 0;
      for (const p of wall) {
        if (p[1] < lo[1]) lo = p;
        if (p[1] > hi[1]) hi = p;
        cx += p[0] / wall.length;
        cz += p[1] / wall.length;
      }
      const length = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) || 1;
      const ux = (hi[0] - lo[0]) / length;
      const uz = (hi[1] - lo[1]) / length;
      const lie = Math.atan2(-uz, ux);
      // the stretches the records cover, along the wall from its middle
      const along = wall.map((p) => (p[0] - cx) * ux + (p[1] - cz) * uz).sort((a, b) => a - b);
      const runs = [];
      for (const t of along) {
        const last = runs[runs.length - 1];
        if (last && t - last[1] < LAID.join) last[1] = t;
        else runs.push([t, t]);
      }
      // tumbled stretches, where frost and roots have brought the wall down to its first course
      const tumbled = [];
      for (let t = along[0] + LAID.tumble[0] * rnd(); t < along[along.length - 1]; t += LAID.tumble[0] * (0.5 + rnd())) tumbled.push([t, t + LAID.tumble[1] + LAID.tumble[2] * rnd()]);
      const down = (t) => tumbled.some(([a, b]) => t > a && t < b);
      const phase = 7 * rnd();
      const high = (t) => mix(LAID.high[0], LAID.high[1], 0.5 + 0.3 * Math.sin(t * 0.83 + phase) + 0.2 * Math.sin(t * 2.3 + 2 * phase));
      // courses that fit under the cap at t
      const fits = (t) => {
        if (down(t)) return 1;
        let n = 0;
        let y = 0;
        while (n < LAID.courses.length && y + LAID.courses[n] + LAID.cap[1] <= high(t) + 0.04) y += LAID.courses[n++];
        return Math.max(n, 2);
      };
      const at = (t, off) => [cx + ux * t - uz * off, cz + uz * t + ux * off];
      const clear = (t, reach) => {
        for (const e of [t - reach, t + reach]) {
          const [x, z] = at(e, 0);
          course.fromWorld(x, z, near);
          if (Math.abs(near[1]) < MASKS.corridor + CORE.clear) return false;
        }
        return true;
      };
      const flat = (x, y, z, yaw, long, rise, deep, tilt, moss, wet, round) => {
        const batch = binAt(x);
        batch.mark(x, long);
        stone(batch, [x, y, z], yaw, 1, tilt, moss, rnd, round ? shape : flats, {
          warm: LAID.warm, gain: LAID.gain * (0.85 + 0.3 * rnd()), long: long / 2 - 0.05, high: rise / 2 - 0.035, deep: deep / 2 - 0.05, wet, foot: [x, ground(x, z), z],
        });
      };
      for (const [a, b] of runs) {
        for (const face of [-1, 1]) {
          let base = 0;
          for (let k = 0; k < LAID.courses.length; k++) {
            const rise = LAID.courses[k];
            // each course starts its own way along, so the joints do not line up
            let t = a - rnd() * LAID.long[1];
            while (t < b) {
              const long = mix(LAID.long[0], LAID.long[1], rnd()) * (k === 0 ? 1.15 : 1);
              const mid = t + long / 2;
              t += long + LAID.joint * (0.4 + rnd());
              if (mid < a || mid > b || k >= fits(mid) || !clear(mid, long / 2)) continue;
              const deep = mix(LAID.deep[0], LAID.deep[1], rnd());
              // the faces lean in as they rise
              const half = mix(LAID.base, LAID.top, base / LAID.high[1]) / 2;
              const [x, z] = at(mid, face * (half - deep / 2 + 0.03 * (rnd() - 0.5)));
              const r = rise * (0.82 + 0.18 * rnd());
              // leaves drift against the lowest course
              const wet = k === 0 ? -0.35 * rnd() : 0;
              flat(x, ground(x, z) + base + r / 2 - 0.04, z, lie + 0.12 * (rnd() - 0.5), long, r, deep, 0.1 * (rnd() - 0.5), LAID.moss[0] * rnd(), wet, false);
              if (now() - t0 > SLICE) {
                yield 0.8 * Math.min(1, (t - along[0]) / (along[along.length - 1] - along[0] + 1));
                t0 = now();
              }
            }
            base += rise;
          }
        }
        // the caps lie across the top, and where it has tumbled its stones lie spilled on either side
        let t = a - rnd() * 0.4;
        while (t < b) {
          const long = mix(LAID.cap[2], LAID.cap[3], rnd());
          const mid = t + long / 2;
          t += long + LAID.joint * rnd();
          if (mid < a || mid > b || !clear(mid, long / 2)) continue;
          if (down(mid)) {
            for (let j = 0; j < 2; j++) {
              const side = rnd() < 0.6 ? 1 : -1;
              const [x, z] = at(mid + 0.4 * (rnd() - 0.5), side * (LAID.base / 2 + 0.1 + LAID.spill * rnd()));
              const size = mix(LAID.long[0], LAID.long[1], rnd());
              flat(x, ground(x, z) + 0.06, z, 6.283 * rnd(), size, 0.18, 0.7 * size, 0.5 * (rnd() - 0.5), LAID.moss[1] * rnd(), -0.6 * rnd(), true);
            }
            continue;
          }
          const n = fits(mid);
          let top = 0;
          for (let k = 0; k < n; k++) top += LAID.courses[k];
          const rise = mix(LAID.cap[0], LAID.cap[1], rnd());
          const [x, z] = at(mid, 0.06 * (rnd() - 0.5));
          flat(x, ground(x, z) + top + rise / 2 - 0.05, z, lie + 0.25 * (rnd() - 0.5), long, rise, LAID.top + 0.12 + 0.1 * rnd(), 0.14 * (rnd() - 0.5), LAID.moss[1] * (0.3 + 0.7 * rnd()), 0, false);
        }
      }
    }
    // under the fieldstones: the heap of small stones and drifted leaves that makes them one wall
    for (const wall of walls) {
      // the wall runs straight: along the line through the two stones furthest apart in Z
      let lo = wall[0];
      let hi = wall[0];
      for (const p of wall) {
        if (p[1] < lo[1]) lo = p;
        if (p[1] > hi[1]) hi = p;
      }
      const length = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]);
      if (length < 2) continue;
      const ux = (hi[0] - lo[0]) / length;
      const uz = (hi[1] - lo[1]) / length;
      const batch = binAt((lo[0] + hi[0]) / 2);
      const tone = linear(TINTS.core);
      let before = -1;
      for (let t = 0; t <= length + 0.01; t += CORE.step) {
        // the middle of the stones around this section; none there is the gap for the trail or for a camera
        let mx = 0;
        let mz = 0;
        let count = 0;
        for (const p of wall) {
          if (Math.abs((p[0] - lo[0]) * ux + (p[1] - lo[1]) * uz - t) < CORE.reach) {
            mx += p[0];
            mz += p[1];
            count++;
          }
        }
        course.fromWorld(lo[0] + ux * t, lo[1] + uz * t, near);
        if (!count || Math.abs(near[1]) < MASKS.corridor + CORE.clear) {
          before = -1;
          continue;
        }
        mx /= count;
        mz /= count;
        const first = batch.count;
        const high = 0.8 + 0.4 * rnd();
        CORE.section.forEach(([off, h], k) => {
          const x = mx - uz * off;
          const z = mz + ux * off;
          const y = ground(x, z);
          batch.vertex([x, y + h * high, z], [-uz * off * 1.2, 0.8, ux * off * 1.2], x / TILE.rock, z / TILE.rock, tone, 0, 0.3, h > 0 ? -0.55 : -0.9, h > 0 ? 0.75 : 0.9, [x, y, z]);
          if (before >= 0 && k > 0) batch.faces([before + k - 1, before + k, first + k - 1, before + k, first + k, first + k - 1], [0, 1, 0]);
        });
        before = first;
      }
      if (now() - t0 > SLICE) {
        yield 0.9;
        t0 = now();
      }
    }
  }

  // the name board on two posts, facing the opening shot: its face carries the routed name, its edges, back and posts are weathered wood
  function board() {
    const c = course.toWorld(BOARD.s, BOARD.d, [0, 0, 0]);
    const to = course.toWorld(BOARD.face[0], BOARD.face[1], [0, 0, 0]);
    const g = ground(c[0], c[2]);
    const len = Math.hypot(to[0] - c[0], to[2] - c[2]) || 1;
    const n = [(to[0] - c[0]) / len, 0, (to[2] - c[2]) / len];
    const r = [n[2], 0, -n[0]];
    const foot = [c[0], g, c[2]];
    const batch = binAt(c[0]);
    const corner = (sx, sy, out) => [c[0] + r[0] * sx * BOARD.wide / 2 + n[0] * out, g + BOARD.up + sy * BOARD.high / 2, c[2] + r[2] * sx * BOARD.wide / 2 + n[2] * out];
    const back = -BOARD.thick / 2;
    const front = BOARD.thick / 2;
    const [u0, v0, u1, v1] = SIGN.board;
    const white = [1, 1, 1];
    batch.face([corner(-1, -1, front), corner(1, -1, front), corner(1, 1, front), corner(-1, 1, front)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], white, 1, foot);
    // end grain and the back from a plain corner of the picture, darker
    const plain = [[0.03, 0.05], [0.05, 0.05], [0.05, 0.08], [0.03, 0.08]];
    const dark = [0.5, 0.5, 0.5];
    batch.face([corner(1, -1, back), corner(-1, -1, back), corner(-1, 1, back), corner(1, 1, back)], plain, dark, 1, foot);
    batch.face([corner(-1, 1, front), corner(1, 1, front), corner(1, 1, back), corner(-1, 1, back)], plain, dark, 1, foot);
    batch.face([corner(-1, -1, back), corner(1, -1, back), corner(1, -1, front), corner(-1, -1, front)], plain, dark, 1, foot);
    batch.face([corner(1, -1, front), corner(1, -1, back), corner(1, 1, back), corner(1, 1, front)], plain, dark, 1, foot);
    batch.face([corner(-1, -1, back), corner(-1, -1, front), corner(-1, 1, front), corner(-1, 1, back)], plain, dark, 1, foot);
    // two posts behind the board, from a hand under the leaves to a little over its top
    const wood = linear(TINTS.boardDark, 0.8);
    const [bu, bv] = TILE.plank;
    for (const side of [-1, 1]) {
      const px = c[0] + r[0] * side * (BOARD.wide / 2 - 0.12) - n[0] * (BOARD.thick / 2 + BOARD.post / 2);
      const pz = c[2] + r[2] * side * (BOARD.wide / 2 - 0.12) - n[2] * (BOARD.thick / 2 + BOARD.post / 2);
      const y0 = ground(px, pz) - 0.1;
      const y1 = g + BOARD.up + BOARD.high / 2 + 0.07;
      const h = BOARD.post / 2;
      const q = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) => [px + r[0] * a + n[0] * b, pz + r[2] * a + n[2] * b]);
      for (let k = 0; k < 4; k++) {
        const a = q[k];
        const b = q[(k + 1) % 4];
        batch.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [[y0 / bu, 0], [y0 / bu, BOARD.post / bv], [y1 / bu, BOARD.post / bv], [y1 / bu, 0]], wood, 2, foot);
      }
      batch.face([[q[3][0], y1, q[3][1]], [q[2][0], y1, q[2][1]], [q[1][0], y1, q[1][1]], [q[0][0], y1, q[0][1]]], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], wood, 2, foot);
    }
    batch.mark(c[0], 1);
  }

  // a brushed rectangle of paint on the bark of tree i, facing up the trail
  function blaze(i) {
    const o = i * RECORD;
    course.fromWorld(trees[o], trees[o + 2], near);
    course.toWorld(near[0] - BLAZE.ahead, 0, at);
    const dx = at[0] - trees[o];
    const dz = at[2] - trees[o + 2];
    const turn = Math.atan2(BLAZE.wide / 2, Math.max(treeRadius[i], 0.05));
    const foot = [trees[o], trees[o + 1], trees[o + 2]];
    const batch = binAt(trees[o]);
    batch.mark(trees[o], 1, true);
    const [u0, v0, u1, v1] = SIGN.blaze;
    const first = batch.count;
    for (let row = 0; row < 2; row++) {
      for (let col = -1; col <= 1; col++) {
        const a = col * turn;
        const p = barkAt(i, BLAZE.up + (row - 0.5) * BLAZE.high, dx * Math.cos(a) - dz * Math.sin(a), dx * Math.sin(a) + dz * Math.cos(a));
        batch.vertex([p[0] + p[3] * 0.006, p[1], p[2] + p[4] * 0.006], [p[3], 0, p[4]], mix(u0, u1, (col + 1) / 2), row ? v1 : v0, [1, 1, 1], 1, 0, 0, 1, foot);
      }
    }
    batch.faces([first, first + 3, first + 1, first + 1, first + 3, first + 4, first + 1, first + 4, first + 2, first + 2, first + 4, first + 5], [dx, 0, dz]);
  }

  function buildSigns() {
    board();
    if (P.blazes) for (let b = 0; b < P.blazes.length; b += PROP) blaze(P.blazes[b + 4]);
  }

  // The sugarhouse: a board shed with a tin roof, a vent along the ridge, a stack, and firewood under a lean-to. No steam in October.
  function buildHouse() {
    const house = P.sugarhouse;
    if (!house || house.length < 4) return;
    const [hx, , hz, yaw] = house;
    const y0 = ground(hx, hz) + HOUSE.floor;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // the trail lies toward +Z of the house: its long front faces that way
    const front = course.fromWorld(hx, hz, near)[1] < 0 ? 1 : -1;
    const P3 = (x, y, z) => [hx + cy * x + sy * z * front, y0 + y, hz - sy * x + cy * z * front];
    const foot = [hx, y0 - HOUSE.floor, hz];
    const batch = binAt(hx);
    batch.mark(hx, HOUSE.long);
    const L = HOUSE.long / 2;
    const W = HOUSE.wide / 2;
    const wood = linear(TINTS.board);
    const dark = linear(TINTS.boardDark);
    const metal = linear(TINTS.metal);
    const [bu, bv] = TILE.plank;
    // boards run up a wall: u along the board, v across it
    const wall = (a, b, y1, y2, colour, kind = 2, opts) => {
      const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const lo = front > 0 ? [a, b] : [b, a];
      batch.face([P3(lo[0][0], y1, lo[0][1]), P3(lo[1][0], y1, lo[1][1]), P3(lo[1][0], y2, lo[1][1]), P3(lo[0][0], y2, lo[0][1])],
        [[y1 / bu, 0], [y1 / bu, w / bv], [y2 / bu, w / bv], [y2 / bu, 0]], colour, kind, foot, opts);
    };
    const corners = [[-L, W], [L, W], [L, -W], [-L, -W]];
    for (let k = 0; k < 4; k++) {
      const a = corners[k];
      const b = corners[(k + 1) % 4];
      wall(a, b, 0, HOUSE.eaves, wood);
      // fieldstone under the sill, more of it on the downhill side
      wall(a, b, -HOUSE.skirt, 0, linear(TINTS.rock[2], 0.5), 0, { open: 0.6 });
    }
    // the gables
    for (const side of [-1, 1]) {
      const tri = [P3(side * L, HOUSE.eaves, -side * W * front), P3(side * L, HOUSE.eaves, side * W * front), P3(side * L, HOUSE.ridge, 0)];
      batch.face(front > 0 ? [tri[1], tri[0], tri[2]] : tri, [[HOUSE.eaves / bu, 0], [HOUSE.eaves / bu, HOUSE.wide / bv], [HOUSE.ridge / bu, W / bv]], wood, 2, foot);
    }
    // a roof of two slopes, each seen from both sides
    const roof = (x0, x1, yr, ye, wz, colour, over = 0.4) => {
      const drop = ((yr - ye) / wz) * over;
      for (const side of [-1, 1]) {
        const quad = [P3(x0, ye - drop, side * (wz + over)), P3(x1, ye - drop, side * (wz + over)), P3(x1, yr, 0), P3(x0, yr, 0)];
        batch.face(side * front > 0 ? quad : [quad[1], quad[0], quad[3], quad[2]], [[0, 0], [0, 1], [1, 1], [1, 0]], colour, 3, foot, { gloss: 0.7 });
      }
    };
    roof(-L - 0.35, L + 0.35, HOUSE.ridge + 0.04, HOUSE.eaves, W, metal);
    // the vent along the ridge, where the steam leaves in March
    const vl = 1.25;
    const vw = 0.42;
    const vy = HOUSE.ridge - 0.3;
    const vent = [[-vl, vw], [vl, vw], [vl, -vw], [-vl, -vw]];
    for (let k = 0; k < 4; k++) wall(vent[k], vent[(k + 1) % 4], vy, vy + 0.75, dark);
    roof(-vl - 0.15, vl + 0.15, vy + 1.05, vy + 0.75, vw, metal, 0.18);
    // the stack of the evaporator
    const sx = L * 0.55;
    const sz = -W * 0.3;
    const sr = 0.14;
    const stack = [[sx - sr, sz + sr], [sx + sr, sz + sr], [sx + sr, sz - sr], [sx - sr, sz - sr]];
    for (let k = 0; k < 4; k++) wall(stack[k], stack[(k + 1) % 4], HOUSE.ridge - 0.9, HOUSE.ridge + 1.9, linear(TINTS.rust), 3, { gloss: 0.25 });
    // a double door and two windows on the front, a window in the far gable
    const proud = W + 0.03;
    wall([-0.3, proud], [1.3, proud], 0.02, 2.05, linear(TINTS.door));
    wall([-2.55, proud], [-1.7, proud], 1.05, 1.9, linear(TINTS.pane), 3, { gloss: 0.9 });
    wall([2.0, proud], [2.75, proud], 1.05, 1.9, linear(TINTS.pane), 3, { gloss: 0.9 });
    wall([L + 0.03, 0.45], [L + 0.03, -0.45], 1.1, 1.95, linear(TINTS.pane), 3, { gloss: 0.9 });
    // the lean-to on the end the trail comes from, and the split wood stacked under it
    const out = L + HOUSE.shed;
    const lean = [P3(-out, 1.8, -W + 0.2), P3(-out, 1.8, W - 0.2), P3(-L, 2.35, W - 0.2), P3(-L, 2.35, -W + 0.2)];
    batch.face(front > 0 ? lean : [lean[1], lean[0], lean[3], lean[2]], [[0, 0], [0, 1], [1, 1], [1, 0]], metal, 3, foot, { gloss: 0.7 });
    for (const pz of [-W + 0.3, W - 0.3]) {
      const post = [[-out + 0.07, pz + 0.07], [-out + 0.19, pz + 0.07], [-out + 0.19, pz - 0.07], [-out + 0.07, pz - 0.07]];
      for (let k = 0; k < 4; k++) wall(post[k], post[(k + 1) % 4], -HOUSE.skirt, 1.84, dark);
    }
    const pile = [[-out + 0.35, W - 0.5], [-L - 0.12, W - 0.5], [-L - 0.12, -W + 0.9], [-out + 0.35, -W + 0.9]];
    const ends = linear(TINTS.firewood);
    for (let k = 0; k < 4; k++) {
      const a = pile[k];
      const b = pile[(k + 1) % 4];
      const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const lo = front > 0 ? [a, b] : [b, a];
      // the cut ends face up and down the trail: pale wood, the plank picture many times over
      batch.face([P3(lo[0][0], -HOUSE.skirt, lo[0][1]), P3(lo[1][0], -HOUSE.skirt, lo[1][1]), P3(lo[1][0], 1.25, lo[1][1]), P3(lo[0][0], 1.25, lo[0][1])],
        [[0, 0], [w * 2.2, 0], [w * 2.2, 9], [0, 9]], k % 2 ? ends : linear(TINTS.bark, 1.2), 2, foot, { open: 0.7 });
    }
    const top = [P3(pile[0][0], 1.25, pile[0][1]), P3(pile[1][0], 1.25, pile[1][1]), P3(pile[2][0], 1.25, pile[2][1]), P3(pile[3][0], 1.25, pile[3][1])];
    batch.face(front > 0 ? top : [top[1], top[0], top[3], top[2]], [[0, 0], [3, 0], [3, 6], [0, 6]], linear(TINTS.bark, 1.1), 2, foot, { open: 0.6 });
  }

  function* buildBrook() {
    const steps = brookPlan(course);
    let step = steps.next();
    for (; !step.done; step = steps.next()) yield 0.4 * step.value;
    const plan = step.value;
    const rows = plan.rows;
    // the water: three vertices across each row, the outer two in the bank
    const position = new Float32Array(rows.length * 9);
    const flow = new Float32Array(rows.length * 12);
    const index = [];
    rows.forEach((row, r) => {
      const edge = [-(row.left + 0.3), 0, row.right + 0.3];
      for (let c = 0; c < 3; c++) {
        position.set([plan.x + edge[c], row.y, row.z], (r * 3 + c) * 3);
        flow.set([row.z - rows[0].z, row.fall, c === 1 ? 0 : edge[c] / (c ? row.right : row.left), row.depth], (r * 3 + c) * 4);
      }
      if (r < rows.length - 1) {
        const a = r * 3;
        const b = a + 3;
        // +Z is down the brook and +X to its right: counter-clockwise from above
        index.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('aFlow', new BufferAttribute(flow, 4));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    const material = new ShaderMaterial({
      name: 'trail-brook',
      defines,
      uniforms: { ...fogged(), ...light, ...sun.uniforms, uTime: shared.uTime, uNoise: { value: textures.noise }, uDeck: { value: plan.z } },
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT(sun.glsl),
      fog: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = 'trail-brook';
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    disposables.push(geometry, material);
    group.add(mesh);
    water = { mesh, x: plan.x, triangles: index.length / 3 };
    yield 0.5;

    // stones: a few across every lip, where the water breaks, and along both banks
    const rnd = lcg(scatter.seed * 91 + 29);
    const batch = binAt(plan.x);
    batch.mark(plan.x, WATER.half);
    const round = COBBLES[env.tier] || COBBLES.desktop;
    const lay = (x, z, big, sunk, moss, wet) => {
      if (plan.keep && Math.hypot(x - plan.keep[0], z - plan.keep[2]) < WATER.clear) return;
      // on a bank a stone lies on its low side, or it would hang in the air
      let low = ground(x, z);
      for (const [ox, oz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) low = Math.min(low, ground(x + ox * 0.3 * big, z + oz * 0.3 * big));
      const y = low + big * (0.5 - sunk - 0.12);
      course.fromWorld(x, z, near);
      // beside the deck a stone stays under the level of the tread
      if (Math.abs(near[1]) < MASKS.corridor + 0.6 && y + 0.6 * big > course.profile(near[0]) - 0.3) return;
      stone(batch, [x, y, z], rnd() * 6.283, big, (rnd() - 0.5) * 0.4, moss, rnd, round, { wet, gain: 0.24, warm: 0.9, closed: true, foot: [x, y - big * 0.5, z], smooth: true, dark: 0.45 });
    };
    let t0 = now();
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (row.fall > 0.25 && row.fall < 0.4) {
        const big = clamp((row.depth + 0.12) / 0.75, 0.3, 0.56);
        const gap = (rnd() - 0.5) * 0.5;
        for (const side of [-1, 1]) {
          lay(plan.x + gap + side * (0.28 + 0.5 * big + 0.1 * rnd()), row.z - 0.05 + 0.2 * rnd(), big * (0.85 + 0.3 * rnd()), 0.22, 0.22 * rnd(), 0.9);
          if (rnd() < 0.6) lay(plan.x + side * (row[side < 0 ? 'left' : 'right'] + 0.05), row.z + 0.3 * (rnd() - 0.5), 0.26 + 0.24 * rnd(), 0.3, 0.15 + 0.35 * rnd(), 0.65);
        }
      } else if (row.fall < 0.1 && rnd() < 0.7) {
        const side = rnd() < 0.5 ? -1 : 1;
        lay(plan.x + side * (row[side < 0 ? 'left' : 'right'] + 0.1 + 0.5 * rnd()), row.z + (rnd() - 0.5), 0.25 + 0.27 * rnd(), 0.32, 0.25 + 0.4 * rnd(), 0.6);
      }
      if (now() - t0 > SLICE) {
        yield 0.5 + 0.5 * (r / rows.length);
        t0 = now();
      }
    }
  }

  // ---- the valley

  // the noise the sky reads its hills from, read the same way: red, bilinear, wrapped
  function noiseAt(u, v) {
    const image = textures && textures.noise && textures.noise.image;
    if (!image || !image.data || !image.data.length) return 0.5;
    const w = image.width;
    const h = image.height;
    const x = u * w - 0.5;
    const y = v * h - 0.5;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const read = (i, j) => image.data[((((j % h) + h) % h) * w + (((i % w) + w) % w)) * 4] / 255;
    return mix(mix(read(ix, iy), read(ix + 1, iy), fx), mix(read(ix, iy + 1), read(ix + 1, iy + 1), fx), fy);
  }
  // m of crest over the valley floor of a hill at a bearing
  const crestAt = (hill, az) => hill[1] + hill[2] * (noiseAt(az * 0.159155 * hill[4], hill[3]) - 0.5 + 0.3 * (noiseAt(az * 0.159155 * 4 * hill[4], hill[3] + 0.17) - 0.5));

  function buildValley() {
    const hill = HILLS.far;
    const D = hill[0];
    const position = [];
    const colour = [];
    const index = [];
    const rnd = lcg(scatter.seed * 211 + 5);
    const RAD = Math.PI / 180;
    // a point of the far hill's face: bearing in degrees from +X toward +Z, m under the crest there, m toward the eye
    const on = (az, under, nearer = 0) => [(D - nearer) * Math.cos(az * RAD), crestAt(hill, az * RAD) - under, (D - nearer) * Math.sin(az * RAD)];
    const put = (p, c, a = 1) => {
      position.push(p[0], p[1], p[2]);
      colour.push(c[0], c[1], c[2], a);
      return position.length / 3 - 1;
    };
    const quad = (a, b, c, d) => index.push(a, b, c, a, c, d);
    // a hayfield: a strip of the hillside with soft ends and a frayed upper edge, a hedge along its foot
    const field = (az0, wide, top, bottom, c0, c1) => {
      const cuts = 8;
      const first = position.length / 3;
      for (let i = 0; i <= cuts; i++) {
        const t = i / cuts;
        const az = az0 + wide * (t - 0.5);
        const end = Math.sin(Math.PI * t) ** 0.5;
        const hi = mix(bottom, top, end) + 3 * (rnd() - 0.5);
        const lit = [mix(c0[0], c1[0], rnd()), mix(c0[1], c1[1], rnd()), mix(c0[2], c1[2], rnd())];
        put(on(az, hi - 2.5), lit, 0);
        put(on(az, hi), lit, i === 0 || i === cuts ? 0 : 1);
        put(on(az, bottom), c0, i === 0 || i === cuts ? 0 : 1);
        put(on(az, bottom + 2), display(FAR.hedge), i === 0 || i === cuts ? 0 : 0.9);
        put(on(az, bottom + 4.5), display(FAR.hedge), 0);
      }
      for (let i = 0; i < cuts; i++) for (let r = 0; r < 4; r++) quad(first + i * 5 + r, first + i * 5 + r + 1, first + (i + 1) * 5 + r + 1, first + (i + 1) * 5 + r);
    };
    // a building seen across the valley: walls under a roof that catches the sun. az: bearing of its middle; long, deep, eaves, ridge in m; turn: how far its front is turned from square to the eye;
    // gambrel: a barn's roof, steep below a knee and shallow above it
    const building = (az, under, long, deep, eaves, ridge, turn, wall, shade, roofTint, nearer = 6, gambrel = false) => {
      const base = on(az, under, nearer);
      const facing = az * RAD + Math.PI + turn;
      const fx = Math.cos(facing);
      const fz = Math.sin(facing);
      const rx = -fz;
      const rz = fx;
      const at3 = (x, y, z) => [base[0] + rx * x + fx * z, base[1] + y, base[2] + rz * x + fz * z];
      const grown = (x, y, z) => at3(x * VALLEY.size, y * VALLEY.size, z * VALLEY.size);
      const l = (long * VALLEY.size) / 2;
      const w = (deep * VALLEY.size) / 2;
      eaves *= VALLEY.size;
      ridge *= VALLEY.size;
      // the knee of a gambrel, or the middle of a plain slope
      const kw = gambrel ? 0.6 * w : 0.5 * w;
      const knee = gambrel ? eaves + 0.68 * (ridge - eaves) : eaves + 0.5 * (ridge - eaves);
      // weathered: siding is darker at its foot, where rain splashes and the grass grows against it
      const foot = (c) => [c[0] * 0.78, c[1] * 0.78, c[2] * 0.8];
      // drawn back to front, since nothing here writes depth: the end walls, the front, then the roof slope toward the eye
      let a = 0;
      for (const end of [-1, 1]) {
        a = put(at3(end * l, 0, -w), foot(shade));
        quad(a, put(at3(end * l, 0, w), foot(shade)), put(at3(end * l, eaves, w), shade), put(at3(end * l, eaves, -w), shade));
        const e0 = put(at3(end * l, eaves, -w), shade);
        const e1 = put(at3(end * l, eaves, w), shade);
        const k0 = put(at3(end * l, knee, -kw), shade);
        const k1 = put(at3(end * l, knee, kw), shade);
        const top = put(at3(end * l, ridge, 0), shade);
        index.push(e0, e1, k1, e0, k1, k0, k0, k1, top);
      }
      a = put(at3(-l, 0, w), foot(wall));
      quad(a, put(at3(l, 0, w), foot(wall)), put(at3(l, eaves, w), wall), put(at3(-l, eaves, w), wall));
      const upper = [roofTint[0] * 1.12, roofTint[1] * 1.12, roofTint[2] * 1.12];
      a = put(at3(-l - 0.4, eaves - 0.3, w + 0.5), roofTint);
      quad(a, put(at3(l + 0.4, eaves - 0.3, w + 0.5), roofTint), put(at3(l + 0.4, knee, kw), roofTint), put(at3(-l - 0.4, knee, kw), roofTint));
      a = put(at3(-l - 0.4, knee, kw), upper);
      quad(a, put(at3(l + 0.4, knee, kw), upper), put(at3(l + 0.4, ridge, 0), upper), put(at3(-l - 0.4, ridge, 0), upper));
      return grown;
    };
    const hay = display(FAR.hay);
    const hayLit = display(FAR.hayLit);
    field(58, 11, 9, 30, hay, hayLit);
    field(76, 9, 7, 24, hay, hayLit);
    field(93, 12, 6, 22, hay, hayLit);
    field(41, 8, 8, 22, hay, hayLit);
    field(116, 11, 7, 26, hay, hayLit);
    field(14, 10, 8, 24, hay, hayLit);
    // the farm: a red barn with a silo and a white house at the foot of a field
    const red = display(FAR.barn);
    const barn = building(56, 27, 18, 11, 7, 12.5, 0.45, red, display(FAR.barnLit), display(FAR.roof), 6, true);
    {
      const silo = [9.5, -1];
      const r = 2.2;
      const pale = display(FAR.white);
      const grey = display(FAR.whiteShade);
      const a = put(barn(silo[0] - r, 0, silo[1]), grey);
      quad(a, put(barn(silo[0] + r, 0, silo[1]), pale), put(barn(silo[0] + r, 14, silo[1]), pale), put(barn(silo[0] - r, 14, silo[1]), grey));
      index.push(put(barn(silo[0] - r, 14, silo[1]), display(FAR.slate)), put(barn(silo[0] + r, 14, silo[1]), display(FAR.slate)), put(barn(silo[0], 16.2, silo[1]), display(FAR.roof)));
    }
    building(60.4, 25, 10, 7, 5.5, 8, -0.4, display(FAR.whiteShade), display(FAR.white), display(FAR.slate));
    // the village: a white church with its steeple, and two houses
    const church = building(76.5, 21, 9, 16, 7.5, 11.5, 0.5, display(FAR.whiteShade), display(FAR.white), display(FAR.slate));
    {
      const t = 2.1;
      const pale = display(FAR.white);
      const grey = display(FAR.whiteShade);
      let a = put(church(-t, 0, 8.5), grey);
      quad(a, put(church(t, 0, 8.5), grey), put(church(t, 15, 8.5), pale), put(church(-t, 15, 8.5), pale));
      a = put(church(t, 0, 8.5), pale);
      quad(a, put(church(t, 0, 4.5), pale), put(church(t, 15, 4.5), pale), put(church(t, 15, 8.5), pale));
      index.push(put(church(-t - 0.3, 15, 8.5), grey), put(church(t + 0.3, 15, 8.5), pale), put(church(0, 26, 6.5), pale));
    }
    building(73.4, 22, 11, 7, 5.5, 8.5, -0.3, display(FAR.whiteShade), display(FAR.white), display(FAR.slate));
    building(79.4, 20, 9, 7, 5, 8, 0.3, display(FAR.barn), display(FAR.barnLit), display(FAR.roof));
    building(95, 21, 15, 9, 6, 10.5, -0.5, red, display(FAR.barnLit), display(FAR.roof), 6, true);
    building(118, 24, 16, 10, 6.5, 10.5, 0.4, red, display(FAR.barnLit), display(FAR.roof));
    building(13, 22, 12, 8, 5.5, 8.5, -0.3, display(FAR.whiteShade), display(FAR.white), display(FAR.slate));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('aColour', new BufferAttribute(new Float32Array(colour), 4));
    geometry.setIndex(index);
    sky = atmosphere && atmosphere.group ? atmosphere.group.getObjectByName('trail-sky') : null;
    const material = new ShaderMaterial({
      name: 'trail-valley',
      uniforms: {
        uNoise: { value: textures.noise }, uSunDir: shared.uSunDir, uPlane: { value: -70 }, uDrop: { value: 71.6 }, uShow: { value: 0 }, uDrawn: { value: VALLEY.drawn },
        uFar: sky ? sky.material.uniforms.uSkyFar : { value: new Vector3(0.44, 0.39, 0.34) },
      },
      vertexShader: VALLEY_VERTEX,
      fragmentShader: VALLEY_FRAGMENT,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = 'trail-valley';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    // over the sky, which is the last of the opaque things, and under the light shafts
    mesh.renderOrder = 1;
    mesh.onBeforeRender = (renderer, scene, camera) => {
      material.uniforms.uDrop.value = Math.max(camera.matrixWorld.elements[13] - material.uniforms.uPlane.value, 1);
    };
    disposables.push(geometry, material);
    group.add(mesh);
    valley = { mesh, material, triangles: index.length / 3 };
  }

  function* finishBins() {
    const material = new ShaderMaterial({
      name: 'trail-props',
      defines,
      uniforms: {
        ...fogged(), ...light, ...sun.uniforms, uBikePos: shared.uBikePos, uWindow: window,
        uRock: { value: textures.rock }, uMoss: { value: textures.moss }, uSign: { value: textures.sign }, uPlank: { value: textures.plank },
        uNoise: { value: textures.noise }, uLitter: { value: textures.litter },
      },
      vertexShader: PROP_VERTEX,
      fragmentShader: PROP_FRAGMENT(sun.glsl),
      side: DoubleSide,
      fog: true,
    });
    disposables.push(material);
    for (const [k, batch] of bins) {
      if (!batch.index.length) continue;
      const geometry = batch.geometry();
      const mesh = new Mesh(geometry, material);
      mesh.name = `trail-props-${k}`;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      disposables.push(geometry);
      group.add(mesh);
      parts.push({ mesh, big: batch.big, small: batch.small, triangles: batch.index.length / 3 });
      yield parts.length / bins.size;
    }
    bins.clear();
  }

  function* prepare() {
    if (built) return;
    ground = drawnGround(course);
    yield 0;
    trunks = [];
    for (let k = 0; k < ARCHETYPES.length; k++) {
      trunks.push(readTrunk(k));
      yield 0.03 * (k + 1);
    }
    for (const step of buildSap()) yield 0.15 + 0.25 * step;
    yield 0.4;
    for (const step of buildWalls()) yield 0.4 + 0.3 * step;
    buildSigns();
    yield 0.72;
    buildHouse();
    yield 0.75;
    if (textures) {
      for (const step of buildBrook()) yield 0.75 + 0.2 * step;
      buildValley();
      yield 0.96;
      for (const step of finishBins()) yield 0.96 + 0.04 * step;
    }
    built = true;
    yield 1;
  }

  return {
    group,
    prepare,
    update(dtScene, pose) {
      if (!built || !pose || !Number.isFinite(pose.sRef)) return;
      course.toWorld(pose.sRef, 0, at);
      const x = at[0];
      // a mesh is drawn while something in it stands whole: beyond that the trees around it are still in the ground
      for (const part of parts) {
        part.mesh.visible = (part.big[1] > x - DRAWN.behind && part.big[0] < x + far - EDGE[1]) || (part.small[1] > x - DRAWN.behind && part.small[0] < x + Math.min(far - EDGE[1], SMALL));
      }
      if (sap) {
        // the run of pieces between the trees behind the bike and the far distance ahead of it
        const { mids, count } = sap;
        let lo = 0;
        let hi = count;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (mids[m] < x - DRAWN.behind) lo = m + 1;
          else hi = m;
        }
        const from = lo;
        hi = count;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (mids[m] < x + far) lo = m + 1;
          else hi = m;
        }
        sap.drawn = lo - from;
        sap.mesh.visible = sap.drawn > 0;
        sap.mesh.geometry.setDrawRange(from * 6, sap.drawn * 6);
      }
      if (water) water.mesh.visible = water.x > x - DRAWN.behind && water.x < x + far - EDGE[1];
      if (valley) {
        const vista = sky ? sky.material.uniforms.uSkyVista.value : 0;
        valley.mesh.visible = vista > 0.4;
        valley.material.uniforms.uShow.value = smoothstep(0.4, 1, vista);
        if (sky) valley.material.uniforms.uPlane.value = sky.material.uniforms.uSkyPlane.value;
      }
    },
    // state: the settings of the ladder in tiers.js; the far distance is the one the props follow. Sap lines and walls are never dropped.
    apply(state = {}) {
      const preset = TIERS[state.tier] || base;
      far = Number.isFinite(state.far) ? state.far : preset.far;
      window.value.set(far - EDGE[0], far - EDGE[1], DRAWN.behind);
    },
    counts() {
      let calls = 0;
      let triangles = 0;
      for (const part of parts) {
        if (!part.mesh.visible) continue;
        calls++;
        triangles += part.triangles;
      }
      if (sap && sap.mesh.visible) {
        calls++;
        triangles += sap.drawn * 2;
      }
      for (const one of [water, valley]) {
        if (!one || !one.mesh.visible) continue;
        calls++;
        triangles += one.triangles;
      }
      return { calls, triangles };
    },
    dispose() {
      for (const item of disposables) item.dispose();
      disposables.length = 0;
      parts.length = 0;
      group.clear();
      sap = water = valley = null;
      built = false;
    },
  };
}

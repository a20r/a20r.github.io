// Owner: W4. The light of the trail: sky, height fog, colour grade, the sun cookie with its openness map, the environment map, light values and light shafts.

import {
  Color, FogExp2, Group, Vector2, Vector3, Vector4, Matrix4, Mesh, BufferGeometry, Float32BufferAttribute, ShaderMaterial, ShaderChunk,
  DataTexture, DataUtils, PMREMGenerator, CustomToneMapping, CustomBlending, OneMinusDstColorFactor, OneFactor, DoubleSide, RGBAFormat, HalfFloatType, UnsignedByteType,
  LinearFilter, ClampToEdgeWrapping, EquirectangularReflectionMapping, LinearSRGBColorSpace, SRGBColorSpace, NoColorSpace,
} from 'three';
import { TILE } from './textures.js';
import { TIERS } from './tiers.js';
import { hash2 } from './rng.js';

export const SUN_DIRECTION = [0.720, 0.342, 0.604]; // to the sun: 20 degrees up, 40 degrees from +X toward +Z
export const BIKE_MIN_SUN = 0.35; // share of the sun the bike keeps in full shade: attachBike(material)

const FOG = 0xf3ece0;
const FOG_TINT = 0xffe9b8; // haze on the sun's side
const RIDGE_FOOT = 0xa67e5e; // the foot of the nearest ridge of the sky, where its stands of colour run together
const VALLEY = 0x706357; // what distance ends in where the trees open over the valley: far forest in clear air, not mist
const VISTA = { ledge: 1, field: 1 }; // zones that look out over the valley
// valley mist: how much of what lies behind it it hides at most over the valley and seen from the woods, its wisps as least and added share, how far under and over its level it thins out, as shares of
// the depth of its hollow, and how much of the blue of distance it takes
const MIST = { most: 0.6, woods: 0.8, vista: 0.42, wisps: [0.45, 0.55], under: 1.8, over: 0.7, blue: 0.3 };
const FALLOFF = 0.055; // per m of height: the fog thins to a third 20 m up
const EYE = 1.6; // m above the ground at which a zone's fog density is meant
const HAZE = { gain: 1.9, most: 0.05, lie: 10 }; // a misty morning: the woods hold this much more fog than the zone table states, up to this density per m, in a layer lie m deep over the eye; over the valley the air stays as clear as stated
const FOLLOW = 1.5; // s, low-pass of fog, exposure and shafts when the zone changes
const SUN = 11; // sunlit litter comes out about five times as bright as shaded litter with the two below
const HEMI = 0.7;
const ENVIRONMENT = 0.6;
const ENVIRONMENT_CUBE = 128; // texels a side of the filtered environment cube
const SOFT = 0.15; // half width of the cookie edge, in cookie value: the sun is half a degree wide and the canopy is far above
const REACH = 8; // m toward the sun at which the canopy over a point is read
const POOL = [3.5, 0.85]; // m radius and openness of the sun pool on the bridge
const OPEN = { w: 256, h: 64, x0: -40, x1: 760, z0: -96, z1: 96 };
const SHAFTS = { sheets: 5, spacing: 7, first: 9, width: 60, length: 64, lift: 16, gain: 0.12 };
// how strongly each place shows shafts; the bridge is added on top
const SHAFT_PLACE = { sugarbush: 1, wall: 0.55, birch: 0.45, rocks: 0.55, ravine: 0.3, ledge: 0.12, flow: 1, field: 0 };
const CARPET = 16; // m below the trail of the canopy the sky draws under the horizon in the woods: the hillside 80 m down the slope
const VALLEY_DROP = 70; // m below the trail of the valley floor where the trees open
const SLICE = 3; // ms of work prepare() does between two yields
const clock = () => (typeof performance === 'undefined' ? 0 : performance.now());

// display values of a colour as GLSL and as a vector, and its linear values as numbers
const glsl = (hex) => `vec3( ${[16, 8, 0].map((n) => (((hex >> n) & 255) / 255).toFixed(4)).join(', ')} )`;
// the sun's side of the haze as a factor on the fog colour: the mist goes from FOG to FOG_TINT, a darker far colour only turns warm
const TINT = `vec3( ${[16, 8, 0].map((n) => (((FOG_TINT >> n) & 255) / ((FOG >> n) & 255)).toFixed(4)).join(', ')} )`;
const display = (hex) => new Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const linear = (hex, gain = 1) => [16, 8, 0].map((n) => (((hex >> n) & 255) / 255) ** 2.2 * gain);

// ---------------------------------------------------------------- shader text shared by every program

const FOG_FRAGMENT = `vec3 trailFogDir = ( vec4( vTrailFog, 0.0 ) * viewMatrix ).xyz;
		float trailFogRise = clamp( ${FALLOFF.toFixed(4)} * trailFogDir.y, - 8.0, 30.0 );
		float trailFogPath = fogDensity * length( vTrailFog ) * ( abs( trailFogRise ) < 0.001 ? 1.0 : ( 1.0 - exp( - trailFogRise ) ) / trailFogRise );
		vec3 trailFogColor = fogColor;
		#ifdef TRAIL_FOG_SUN
			float trailFogSun = max( dot( normalize( trailFogDir ), uTrailFogSun ), 0.0 );
			trailFogColor = fogColor * mix( vec3( 1.0 ), ${TINT}, trailFogSun * trailFogSun * trailFogSun );
		#endif
		gl_FragColor.rgb = mix( gl_FragColor.rgb, trailFogColor, 1.0 - exp( - trailFogPath * trailFogPath ) );
		float fogFactor = 0.0;`;

const GRADE = `vec3 CustomToneMapping( vec3 color ) {
	color = AgXToneMapping( color );
	float trailLuma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	color = max( mix( vec3( trailLuma ), color, 1.08 ), 0.0 );
	vec3 trailTone = pow( color, vec3( 0.4545 ) );
	trailTone = mix( trailTone, trailTone * trailTone * ( 3.0 - 2.0 * trailTone ), 0.22 );
	color = pow( trailTone, vec3( 2.2 ) );
	color *= mix( vec3( 0.95, 0.99, 1.06 ), vec3( 1.035, 1.0, 0.95 ), smoothstep( 0.02, 0.45, trailLuma ) );
	return clamp( color, 0.0, 1.0 );
}`;

const SUN_CALL = 'getDirectionalLightInfo( directionalLight, directLight );';

// [chunk, text that must be in it, what the text becomes]. The fog edits lie inside FOG_EXP2 and the grade is the body of CustomToneMapping:
// the studio uses linear fog and ACES, so its programs compute what they did before.
const EDITS = [
  ['fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\t#ifdef FOG_EXP2\n\t\tvarying vec3 vTrailFog;\n\t#endif'],
  ['fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\t#ifdef FOG_EXP2\n\t\tvTrailFog = mvPosition.xyz;\n\t#endif'],
  ['fog_pars_fragment', 'uniform float fogDensity;', 'uniform float fogDensity;\n\t\tvarying vec3 vTrailFog;\n\t\t#ifdef TRAIL_FOG_SUN\n\t\t\tuniform vec3 uTrailFogSun;\n\t\t#endif'],
  ['fog_fragment', 'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );', FOG_FRAGMENT],
  ['tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', GRADE],
];

// Runs once when the module loads. Every text is checked before any chunk changes, so a new three version fails loudly and whole.
function install() {
  if (ShaderChunk.fog_pars_vertex.includes('vTrailFog')) return;
  for (const [name, from] of EDITS) {
    if (!ShaderChunk[name] || !ShaderChunk[name].includes(from)) throw new Error(`trail atmosphere: shader chunk ${name} no longer has "${from}"`);
  }
  if (!ShaderChunk.lights_fragment_begin.includes(SUN_CALL)) throw new Error(`trail atmosphere: shader chunk lights_fragment_begin no longer has "${SUN_CALL}"`);
  for (const [name, from, to] of EDITS) ShaderChunk[name] = ShaderChunk[name].replace(from, to);
}
install();

// What a fragment shader needs to ask how much sun reaches a world point. The uniforms are atmosphere.sun.uniforms.
const SUN_PARS = `
uniform sampler2D uTrailCookie;
uniform sampler2D uTrailOpen;
uniform vec4 uTrailBox;
uniform vec2 uTrailGround;
uniform vec3 uTrailU;
uniform vec3 uTrailV;
uniform vec2 uTrailReach;
uniform vec4 uTrailPool;
// a vertex stage has no mip bias: it reads the level by name unless the program says otherwise
#ifndef TRAIL_COOKIE
	#define TRAIL_COOKIE( uv ) textureLod( uTrailCookie, uv, 1.6 ).r
#endif
// x: share of open sky over p, y: height of p above the ground
vec2 trailOpenAt( vec3 p ) {
	vec4 m = texture2D( uTrailOpen, ( p.xz + uTrailReach - uTrailBox.xy ) * uTrailBox.zw );
	float above = p.y - ( uTrailGround.x + m.g * uTrailGround.y );
	float open = mix( m.r, 1.0, smoothstep( 5.0, 16.0, above ) );
	float pool = 1.0 - smoothstep( 0.6, 1.0, distance( p.xz, uTrailPool.xy ) / uTrailPool.z );
	return vec2( max( open, pool * uTrailPool.w ), above );
}
// 0 in canopy shade, 1 in the sun
float trailSunAt( vec3 p ) {
	// a blurred mip: a fleck of sun has a penumbra a hand wide
	float c = TRAIL_COOKIE( vec2( dot( p, uTrailU ), dot( p, uTrailV ) ) );
	// a low sun crosses more canopy than the sky straight above shows: the lit share is the openness to the power 1.5
	float open = trailOpenAt( p ).x;
	float edge = mix( 1.0 + ${SOFT}, - ${SOFT}, open * sqrt( open ) );
	return smoothstep( edge - ${SOFT}, edge + ${SOFT}, c );
}
`;

const COMMON = '#include <common>';
const LIGHTS = '#include <lights_fragment_begin>';
// world position from the view position every lit program has
const SUN_AT_FRAGMENT = `vec3 trailWorld = ( ( vec4( - vViewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
	float trailSun = max( trailSunAt( trailWorld ), uTrailFloor );
`;
// the sun is the first directional light, because lights that cast shadows sort first
const SUN_SCALE = `${SUN_CALL}
		#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= trailSun;
		#endif`;

const isLit = (m) => !!m && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial);
const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);

// ---------------------------------------------------------------- sky

const SKY_VERTEX = `
uniform mat4 uSkyProjection;
uniform mat4 uSkyCamera;
varying vec3 vDir;
void main() {
	vec4 view = uSkyProjection * vec4( position.xy, 1.0, 1.0 );
	vDir = mat3( uSkyCamera ) * ( view.xyz / view.w );
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`;

// Display values, not tone mapped, so the sky meets the fog colour exactly; the land under the horizon takes the scene's fog, so nothing near is paler than what lies behind it.
const SKY_FRAGMENT = `
uniform vec3 uSunDir;
uniform vec3 uSkyEye;
uniform vec3 uSkyFar;
uniform float uSkyFog;
uniform float uSkyPlane;
uniform float uSkyVista;
uniform float uSkyPixel;
uniform sampler2D uNoise;
varying vec3 vDir;
float skyline( float az, float row, float turns ) {
	return textureLod( uNoise, vec2( az * 0.159155 * turns, row ), 0.0 ).r - 0.5;
}
// One crown of a hillside at q (crowns along, rows down) in the row asked: its light in x, how far inside it the pixel lies in y, its own numbers in is. Crowns are taller than a row, so each hides the foot of the one behind.
vec2 crownAt( vec2 q, float row, out vec4 is ) {
	float x = q.x + 0.5 * mod( row, 2.0 );
	is = textureLod( uNoise, ( vec2( floor( x ), row ) * vec2( 5.0, 3.0 ) + 0.5 ) / 128.0, 0.0 );
	// no two crowns the same size or in line: a wood has no rows
	vec2 off = vec2( fract( x ) - 0.5 - 0.6 * ( is.b - 0.5 ), q.y - row - 0.5 - 0.55 * ( is.a - 0.5 ) );
	float reach = length( off * vec2( 1.5, 1.05 ) ) / ( 0.55 + 1.0 * is.g );
	// lit from above: the cap is brighter than the foot, some crowns more than others
	return vec2( mix( 1.0 + 0.12 * is.r, 0.88, smoothstep( - 0.7, 0.45, off.y ) ), 1.0 - reach );
}
// A hill of the valley from the side. is: m away, m of crest above the near floor, m of ups and downs, depth of the mist behind it as an angle; sunIs: the sun to the right of the view, and ahead of it.
vec3 hillside( vec3 behind, float az, float el, float drop, vec4 is, float row, vec3 mist, vec3 blue, vec2 sunIs ) {
	// crowns 6 m apart all the way round: a multiple of the noise, so the lattice closes on itself
	float around = 128.0 * floor( 0.5 + is.x / 122.0 );
	float size = 6.2832 / around;
	float low = floor( 1.5 + is.x / 500.0 );
	float mean = ( is.y - drop ) / is.x;
	float top = mean + is.z * ( skyline( az, row, low ) + 0.3 * skyline( az, row + 0.17, 4.0 * low ) ) / is.x;
	// mist lies level in the hollow behind and its top billows; where the hollow holds little it sinks out of sight behind the crest
	float level = mean + is.w * ( 0.3 + 2.4 * skyline( az + 2.0, row + 0.53, low ) + 0.5 * skyline( az, row + 0.41, 5.0 * low ) + 0.22 * skyline( az, row + 0.77, 19.0 * low ) );
	// behind the far hills it lies in banks with clear air between them, so no line of it runs the width of the valley
	float banks = is.x > 500.0 ? 0.25 + 0.75 * smoothstep( - 0.14, 0.1, skyline( az + 0.7, row + 0.31, 3.0 * low ) ) : 1.0;
	// thin, in wisps, thickest down in the fold and thinning upward a long way, so the hill behind shows through it and no edge is drawn
	banks *= ${MIST.wisps[0].toFixed(2)} + ${MIST.wisps[1].toFixed(2)} * smoothstep( - 0.2, 0.2, skyline( az + 1.3, row + 0.63, 11.0 * low ) );
	float lies = 1.0 - smoothstep( level - ${MIST.under.toFixed(2)} * is.w, level + ${MIST.over.toFixed(2)} * is.w, el );
	behind = mix( behind, mix( mist, blue, ${MIST.blue.toFixed(2)} ), ${MIST.most.toFixed(2)} * banks * lies * lies );
	if ( el > top + 2.5 * size ) return behind;
	// rows of crowns below the crest, each row half a crown along from the last; the rows wander, so no contour lines show
	float depth = ( top - el ) / ( 0.6 * size );
	float turn = az * 0.159155 * around;
	vec4 wander = textureLod( uNoise, vec2( turn, depth ) / 32.0 + row, 0.0 );
	vec4 lump = textureLod( uNoise, vec2( turn, depth ) * 0.21 + row, 0.0 );
	vec2 q = vec2( turn + 1.6 * ( wander.b - 0.5 ) + 1.3 * ( lump.g - 0.5 ), depth + 2.4 * ( wander.g - 0.5 ) + 1.2 * ( lump.b - 0.5 ) );
	// the crown of the row in front hides this row's; a pixel neither covers is the dark between crowns
	float here = floor( q.y );
	// no row stands above the first
	if ( here < - 1.0 ) return behind;
	vec4 crownIs;
	vec2 crown = crownAt( q, here + 1.0, crownIs );
	if ( crown.y <= 0.0 && here >= 0.0 ) crown = crownAt( q, here, crownIs );
	// the edge of a crown is as soft as a pixel is wide
	float inside = smoothstep( 0.0, 0.1 + 1.6 * uSkyPixel / size, crown.y );
	// a crown smaller than a pixel or two shows only its mean
	float seen = 1.0 - smoothstep( 0.3, 0.9, uSkyPixel / size );
	// the first row is the tree line: sky shows between its crowns
	float solid = mix( smoothstep( - 0.3, 0.3, q.y ), max( inside, smoothstep( 0.1, 0.6, q.y ) ), seen );
	vec4 stand = textureLod( uNoise, q / 128.0 + row, 0.0 );
	// each crown has its own colour, leaning the way of its stand; conifers stand in groups
	float warm = 0.55 * stand.r + 0.45 * mix( 0.5, crownIs.r, seen );
	vec3 col = mix( ${glsl(0x8a4f24)}, ${glsl(0xb06a2a)}, smoothstep( 0.36, 0.52, warm ) );
	col = mix( col, ${glsl(0xb98a2e)}, smoothstep( 0.48, 0.62, 0.5 * stand.b + 0.5 * mix( 0.5, crownIs.b, seen ) ) );
	float green = smoothstep( 0.56, 0.66, stand.a + 0.2 * ( mix( 0.5, crownIs.a, seen ) - 0.5 ) );
	col = mix( col, ${glsl(0x3f4c32)}, 0.9 * green );
	// one crown in eight is at its peak
	col = mix( col, mix( ${glsl(0xd29a32)}, ${glsl(0xa8573a)}, step( 0.5, crownIs.a ) ), 0.8 * smoothstep( 0.66, 0.7, crownIs.r ) * seen * ( 1.0 - green ) );
	// the sunward side of a crown is brighter, and leaf masses break its light
	float lit = crown.x * ( 1.0 + 0.5 * sunIs.x * ( fract( q.x + 0.5 * mod( here, 2.0 ) ) - 0.5 ) ) * ( 0.8 + 0.4 * lump.r ) * ( 0.85 + 0.3 * crownIs.g );
	// crowns stand in masses: whole groups of them lighter or in shade, which the eye reads before any one crown
	lit *= 0.78 + 0.44 * smoothstep( 0.3, 0.7, stand.g );
	// the dark between two crowns is shade on leaves, not a line drawn round each
	float shade = mix( 0.86, mix( 0.8, lit, inside ), seen );
	// the crest is lit and the foot lies in the hill's own shade; a hill between the eye and the sun shows its shaded side
	col *= shade * mix( 0.66, 1.0, smoothstep( top - 2.0 * is.z / is.x, top, el ) ) * ( 0.96 - 0.14 * sunIs.y );
	// distance takes the colour: dusty brown first, then the blue of the ridges
	col = mix( col, ${glsl(VALLEY)}, 1.0 - exp( - is.x / 900.0 ) );
	col = mix( col, blue, 1.0 - exp( - is.x / 2600.0 ) );
	return mix( behind, col, solid );
}
void main() {
	vec3 d = normalize( vDir );
	float toSun = max( dot( d, uSunDir ), 0.0 );
	float glow = toSun * toSun * toSun;
	// the sky's own haze, and what the fog of this zone ends in: the two are one colour in the woods
	vec3 tint = mix( vec3( 1.0 ), ${TINT}, glow );
	vec3 haze = ${glsl(FOG)} * tint;
	vec3 far = uSkyFar * tint;
	float thick = 1.0 - uSkyVista;
	vec3 col;
	if ( d.y >= 0.0 ) {
		float el = asin( d.y );
		float az = atan( d.z, d.x );
		// under the trees the air is full of mist: the sky stays pale a long way up, and it is a clear blue only over the valley
		col = mix( haze, mix( ${glsl(0x4a85df)}, ${glsl(0x9dbbe6)}, 0.6 * thick ), 1.0 - exp( - mix( 2.2, 0.9, thick ) * d.y ) );
		// thin high cloud, drawn out along one direction
		vec2 q = d.xz / ( d.y + 0.14 );
		float cloud = 0.6 * texture2D( uNoise, q * vec2( 0.05, 0.13 ) + vec2( 0.13, 0.4 ) ).a + 0.4 * texture2D( uNoise, q * vec2( 0.17, 0.41 ) ).r;
		cloud = smoothstep( 0.5, 0.8, cloud ) * smoothstep( 0.03, 0.22, d.y );
		col = mix( col, vec3( 1.0, 0.975, 0.94 ) * tint, 0.55 * cloud );
		// higher up, mares' tails: fine streaks along the same wind, in fields with clear sky between them
		vec2 w = q + 0.25 * ( texture2D( uNoise, q * 0.23 + 0.3 ).gb - 0.5 );
		float wisp = 0.5 * texture2D( uNoise, w * vec2( 0.31, 1.7 ) + 0.27 ).g + 0.32 * texture2D( uNoise, w * vec2( 0.9, 4.3 ) ).b + 0.18 * texture2D( uNoise, w * vec2( 2.3, 8.6 ) + 0.6 ).r;
		float fields = smoothstep( 0.36, 0.6, texture2D( uNoise, q * vec2( 0.11, 0.19 ) + 0.71 ).r );
		col = mix( col, vec3( 1.0, 0.98, 0.95 ) * tint, 0.34 * smoothstep( 0.4, 0.8, wisp ) * fields * smoothstep( 0.1, 0.38, d.y ) );
		float aa = uSkyPixel * 1.2 + 0.0004;
		float farTop = 0.088 + 0.05 * skyline( az, 0.11, 1.0 ) + 0.007 * skyline( az, 0.37, 8.0 );
		float midTop = 0.058 + 0.056 * skyline( az + 1.7, 0.53, 1.0 ) + 0.008 * skyline( az, 0.71, 6.0 );
		// the nearest ridge has a tree line
		float nearTop = 0.03 + 0.044 * skyline( az + 4.1, 0.83, 2.0 ) + 0.02 * skyline( az, 0.23, 12.0 ) + 0.003 * skyline( az, 0.61, 56.0 );
		// a ridge is itself at the crest and hazier toward its foot, in thick air and toward the sun
		vec3 ridge = mix( ${glsl(0x9fafbe)}, haze, mix( 0.06, 0.45, thick ) + 0.1 * glow + 0.25 * ( 1.0 - smoothstep( 0.0, farTop, el ) ) );
		col = mix( col, ridge, smoothstep( farTop + aa, farTop - aa, el ) );
		ridge = mix( ${glsl(0x797c8d)}, haze, mix( 0.04, 0.32, thick ) + 0.1 * glow + 0.3 * ( 1.0 - smoothstep( 0.0, midTop, el ) ) );
		col = mix( col, ridge, smoothstep( midTop + aa, midTop - aa, el ) );
		// fall colour in stands on the nearest ridge
		vec4 stands = textureLod( uNoise, vec2( az * 0.159155 * 44.0, el * 7.0 ), 0.0 );
		ridge = mix( ${glsl(0xb58d6d)}, ${glsl(0xa0714e)}, smoothstep( 0.36, 0.64, stands.g ) );
		ridge = mix( ridge, ${glsl(0x85805f)}, 0.6 * smoothstep( 0.52, 0.7, stands.b ) ) * ( 0.9 + 0.2 * stands.r );
		// at its foot the stands run together into one colour, which the land under the horizon takes up
		ridge = mix( ${glsl(RIDGE_FOOT)}, ridge, smoothstep( 0.0, 0.014, el ) );
		ridge = mix( ridge, haze, mix( 0.02, 0.5, thick ) + 0.1 * glow + 0.3 * ( 1.0 - smoothstep( 0.0, nearTop, el ) ) );
		col = mix( col, ridge, smoothstep( nearTop + aa, nearTop - aa, el ) );
		// valley mist swallows the feet of the ridges: all of them where the air is thick, banks with lumpy tops and gaps between them where it is clear
		float bankTop = mix( 0.003 + 0.024 * ( skyline( az, 0.45, 7.0 ) + 0.5 ), 0.02 + 0.012 * ( skyline( az, 0.45, 7.0 ) + 0.5 ), thick ) + 0.008 * skyline( az, 0.3, 23.0 ) + 0.012 * skyline( az, 0.62, 61.0 );
		float bank = mix( 0.06 + 0.74 * smoothstep( - 0.1, 0.12, skyline( az + 1.0, 0.91, 5.0 ) ), 1.0, thick );
		float under = 1.0 - smoothstep( - 0.3 * bankTop, max( 1.6 * bankTop, 0.003 ), el );
		// over the open valley it is thin enough for the feet of the ridges to show through, and no whiter than the haze it rises into
		col = mix( col, mix( haze, ${glsl(0xf0f2e8)}, 0.25 * uSkyVista ), bank * mix( ${MIST.woods.toFixed(2)}, ${MIST.vista.toFixed(2)}, uSkyVista ) * under * under );
		float disc = smoothstep( 0.99996, 0.99999, dot( d, uSunDir ) );
		vec3 sun = min( vec3( 1.0, 0.9, 0.7 ) * ( 2.0 * disc + 0.5 * pow( toSun, 400.0 ) + 0.3 * pow( toSun, 50.0 ) + 0.15 * pow( toSun, 8.0 ) ), 1.0 );
		col = 1.0 - ( 1.0 - col ) * ( 1.0 - sun );
	} else {
		float drop = max( uSkyEye.y - uSkyPlane, 1.0 );
		float t = drop / max( - d.y, 0.0005 );
		vec2 p = uSkyEye.xz + d.xz * t;
		vec2 sunAz = normalize( uSunDir.xz );
		// m of the plane under one pixel: picks the mip and fades what is too small to show, with no derivative at the horizon
		float foot = t * uSkyPixel / sqrt( max( - d.y, 0.02 ) );
		float seen = 1.0 - smoothstep( 1.5, 5.0, foot );
		// stands of 60 m and more decide which colour rules; crowns of about 8 m each take their own and turn one side to the sun
		vec4 stand = textureLod( uNoise, p / 960.0, log2( max( foot / 7.5, 1.0 ) ) );
		// the lattice of crowns is turned off the compass and bent, so no rows show
		vec2 bend = textureLod( uNoise, p / 180.0, log2( max( foot / 1.4, 1.0 ) ) ).rg - 0.5;
		vec2 cq = ( vec2( 0.8 * p.x + 0.6 * p.y, 0.8 * p.y - 0.6 * p.x ) + 10.0 * bend ) / 8.0;
		vec4 crownIs = textureLod( uNoise, ( floor( cq ) * 5.0 + 0.5 ) / 128.0, 0.0 );
		vec2 off = fract( cq ) - 0.5 - 0.7 * ( crownIs.ba - 0.5 );
		float reach = 2.0 * length( off ) / ( 0.8 + 0.8 * crownIs.g );
		float crown = ( 1.0 - smoothstep( 0.55, 1.1, reach ) ) * seen;
		float side = clamp( 2.5 * dot( off, sunAz ), - 1.0, 1.0 );
		float warm = mix( 0.5, crownIs.r, seen ) + 0.9 * ( stand.r - 0.5 );
		// conifers stand in groups, not one by one
		float green = smoothstep( 0.6, 0.68, stand.g + 0.25 * ( mix( 0.5, crownIs.g, seen ) - 0.5 ) );
		col = mix( ${glsl(0x8f5a26)}, ${glsl(0xa3652b)}, smoothstep( 0.4, 0.46, warm ) );
		col = mix( col, ${glsl(0x8a6a2c)}, smoothstep( 0.54, 0.6, warm ) );
		col = mix( col, ${glsl(0x4b5636)}, 0.85 * green );
		col = mix( col, ${glsl(0xd29139)}, 0.6 * crown * smoothstep( 0.0, 0.9, side ) * ( 1.0 - green ) );
		// shade between crowns and on the side away from the sun; far away only the mean is left
		col *= mix( 0.78, mix( 0.68, mix( 0.76, 1.08, smoothstep( - 0.7, 0.6, side ) ), crown ) * ( 0.85 + 0.3 * crownIs.b ), seen );
		col *= 0.8 + 0.4 * textureLod( uNoise, p / 200.0, log2( max( foot / 1.56, 1.0 ) ) ).b;
		// hills of the valley floor: the slope that faces the low sun is lit
		float hill = textureLod( uNoise, p / 2600.0, 0.0 ).a - textureLod( uNoise, ( p + 70.0 * sunAz ) / 2600.0, 0.0 ).a;
		col *= mix( 1.0, mix( 0.5, 1.2, clamp( 0.5 + 3.5 * hill, 0.0, 1.0 ) ), uSkyVista );
		// in the woods the fog of the fog chunk, at this distance and this far below the eye
		float rise = clamp( - ${FALLOFF.toFixed(4)} * drop, - 8.0, - 0.001 );
		float path = uSkyFog * t * ( 1.0 - exp( - rise ) ) / rise;
		// over the valley the air is clear and distance takes the colour slowly
		float veil = mix( 1.0 - exp( - path * path ), 1.0 - exp( - t / 700.0 ), uSkyVista );
		col = mix( col, far, veil );
		vec3 blue = mix( ${glsl(0x797c8d)}, haze, 0.1 );
		// where the trees open the valley is hills one behind the other with mist between them; the floor shows only nearer than the first
		float el = asin( d.y );
		float first = ( 19.0 - drop ) / 330.0 - 0.24;
		if ( uSkyVista > 0.0 && el > first - 0.04 ) {
			float az = atan( d.z, d.x );
			vec3 mist = ${glsl(0xf0f2e8)} * tint;
			vec2 ahead = normalize( d.xz );
			vec2 sunIs = vec2( ahead.x * sunAz.y - ahead.y * sunAz.x, dot( ahead, sunAz ) );
			// the far side of the valley floor under the ridges: mist in the same banks as above the horizon, the blue of distance between them
			float lying = 0.06 + 0.74 * smoothstep( - 0.1, 0.12, skyline( az + 1.0, 0.91, 5.0 ) ) * smoothstep( - 0.006 - 0.03 * ( skyline( az + 2.3, 0.59, 7.0 ) + 0.5 ), 0.0, el );
			vec3 hills = mix( mix( ${glsl(RIDGE_FOOT)}, haze, 0.32 + 0.1 * glow ), mix( haze, mist, 0.5 ), lying );
			hills = hillside( hills, az, el, drop, vec4( 2600.0, 33.0, 45.0, 0.006 ), 0.07, mist, blue, sunIs );
			hills = hillside( hills, az, el, drop, vec4( 1300.0, 26.0, 50.0, 0.012 ), 0.27, mist, blue, sunIs );
			hills = hillside( hills, az, el, drop, vec4( 650.0, 23.0, 40.0, 0.022 ), 0.47, mist, blue, sunIs );
			hills = hillside( hills, az, el, drop, vec4( 330.0, 19.0, 30.0, 0.034 ), 0.67, mist, blue, sunIs );
			// they come out of the mist late, when the fog in front of them has all but cleared: nothing near is then paler than they are
			col = mix( col, hills, smoothstep( 0.4, 1.0, uSkyVista ) * smoothstep( first - 0.04, first, el ) );
		}
		// the haze at the horizon is one band only in the woods; over the valley it is the banks drawn above
		col = mix( col, haze, exp( d.y / 0.008 ) * ( 1.0 - 0.85 * smoothstep( 0.4, 1.0, uSkyVista ) ) );
	}
	gl_FragColor = vec4( col, 1.0 );
}`;

// the fog density drawn for a zone's own: thicker in the woods, as stated where the trees open; above: m the camera stands over the eye, out of the low mist
const hazeOf = (density, vista, above = 0) =>
  Math.min(density * (1 + (HAZE.gain - 1) * (1 - Math.min(1, Math.max(0, vista))) * Math.exp(-Math.max(0, above) / HAZE.lie)), Math.max(density, HAZE.most));

// ---------------------------------------------------------------- light shafts

const SHAFT_VERTEX = `
attribute vec2 aSheet;
varying vec2 vSheet;
varying vec3 vWorld;
void main() {
	vSheet = aSheet;
	vec4 world = modelMatrix * vec4( position, 1.0 );
	vWorld = world.xyz;
	gl_Position = projectionMatrix * viewMatrix * world;
}`;

const SHAFT_FRAGMENT = `
uniform sampler2D uNoise;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uShaft;
uniform vec3 uShaftFade;
varying vec2 vSheet;
varying vec3 vWorld;
${SUN_PARS}
void main() {
	vec2 cuv = vec2( dot( vWorld, uTrailU ), dot( vWorld, uTrailV ) );
	// a blurred mip: shafts are soft, and it hides the sheets
	float c = texture2D( uTrailCookie, cuv, 2.0 ).r;
	vec2 open = trailOpenAt( vWorld );
	float edge = mix( 1.15, - 0.15, open.x );
	// only under a canopy with gaps in it: none in a closed stand, none in an open lane or against open sky
	c = smoothstep( edge - 0.12, edge + 0.3, c ) * smoothstep( 0.0, 0.3, open.x ) * ( 1.0 - smoothstep( 0.55, 0.8, open.x ) );
	float border = ( 1.0 - smoothstep( 0.4, 1.0, abs( vSheet.x ) ) ) * ( 1.0 - smoothstep( 0.4, 1.0, abs( vSheet.y ) ) );
	float height = smoothstep( 0.2, 4.5, open.y ) * ( 1.0 - smoothstep( 11.0, 20.0, open.y ) );
	vec3 view = vWorld - cameraPosition;
	vec3 ray = normalize( view );
	// seen only when looking toward the sun
	float toward = max( dot( ray, uSunDir ), 0.0 );
	// a sheet seen along itself adds up to a bright straight line
	float tilt = smoothstep( 0.03, 0.2, abs( dot( ray, normalize( uTrailV ) ) ) );
	// distance through the stack of sheets: a sheet has faded out by the time it leaves the stack at either end
	float along = dot( view, uTrailV ) * uShaftFade.x;
	float stack = smoothstep( uShaftFade.y - ${SHAFTS.spacing.toFixed(1)}, uShaftFade.y, along ) * ( 1.0 - smoothstep( uShaftFade.z - ${SHAFTS.spacing.toFixed(1)}, uShaftFade.z, along ) );
	float close = smoothstep( 1.5, 6.0, length( view ) );
	float dust = 0.7 + 0.6 * texture2D( uNoise, cuv * 3.0 + vec2( uTime * 0.01, 0.0 ) ).r;
	gl_FragColor = vec4( vec3( 1.0, 0.87, 0.62 ) * ( c * border * height * toward * toward * toward * tilt * stack * close * dust * uShaft ), 1.0 );
}`;

// ---------------------------------------------------------------- environment map

// the steps of three's own fromEquirectangular (r187), called one a slice
const PMREM_STEPS = ['_setSize', '_allocateTarget', '_textureToCubemap', '_applyPMREM', '_renderCube'];
const LINK_WAIT = 3000; // ms prepare() waits at most for the driver to link a shader of the filter
const LINK_PAUSE = 40; // ms prepare() leaves a driver that cannot say when it is done to link a shader before the first draw with it
const STILL_YIELDS = 1000; // empty slices in a row with the clock standing still after which a wait gives up: the clock is not a real one

// Smooth value noise that repeats every `period` cells in x.
function ring(x, y, period, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = (x - ix) * (x - ix) * (3 - 2 * (x - ix));
  const ty = (y - iy) * (y - iy) * (3 - 2 * (y - iy));
  const at = (i, j) => hash2(((i % period) + period) % period, j, seed);
  const a = at(ix, iy);
  const b = at(ix + 1, iy);
  const c = at(ix, iy + 1);
  const d = at(ix + 1, iy + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

// What the bike's clear coat reflects, as a small equirectangular picture in linear light: sky, a warm canopy band with trunks, a brown floor.
function* environmentPixels(w, h, sun) {
  const data = new Uint16Array(w * h * 4);
  let t0 = clock();
  const haze = linear(FOG, 0.95);
  const zenith = linear(0x4a85df, 1.1);
  const warm = linear(0xffc76a, 1.5); // leaves with the sun behind them
  const dull = linear(0xa8642a, 0.5); // leaves seen from the lit side, in shade
  const floorLit = linear(0xa8804f, 1.0);
  const floorShade = linear(0x6b4a2c, 0.45);
  const one = [0, 0, 0];
  const mix = (a, b, t, out) => {
    for (let k = 0; k < 3; k++) out[k] = a[k] + (b[k] - a[k]) * t;
    return out;
  };
  const step = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const sunAz = Math.atan2(sun.z, sun.x);
  for (let j = 0; j < h; j++) {
    if (clock() - t0 >= SLICE) {
      yield;
      t0 = clock();
    }
    const el = ((j + 0.5) / h - 0.5) * Math.PI;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w;
      const az = (u - 0.5) * Math.PI * 2;
      const toSun = Math.max(0, Math.cos(el) * Math.cos(az - sunAz) * Math.hypot(sun.x, sun.z) + Math.sin(el) * sun.y);
      const side = 0.5 + 0.5 * Math.cos(az - sunAz); // 1 on the sun's side
      if (el >= 0) {
        mix(haze, zenith, 1 - Math.exp(-2.2 * Math.sin(el)), one);
        const glow = 1 + 2.2 * toSun ** 8;
        for (let k = 0; k < 3; k++) one[k] *= glow;
        // canopy: closed overhead with gaps, thinning to trunks and haze near the horizon
        const leaf = ring(u * 48, el * 9, 48, 11) * 0.6 + ring(u * 96, el * 20, 96, 12) * 0.4;
        const cover = step(0.05, 0.3, el) * step(0.32, 0.5, leaf + 0.2);
        const canopy = mix(dull, warm, side * side * (0.35 + 0.65 * leaf), [0, 0, 0]);
        mix(one, canopy, cover, one);
        // trunks stand dark against the haze
        const trunk = step(0.78, 0.86, ring(u * 150, 0, 150, 13)) * (1 - step(0.25, 0.6, el));
        for (let k = 0; k < 3; k++) one[k] *= 1 - 0.8 * trunk;
      } else {
        const patch = ring(u * 40, -el * 12, 40, 14);
        mix(floorShade, floorLit, step(0.45, 0.6, patch) * (0.35 + 0.65 * side), one);
        mix(one, haze, step(-0.16, 0, el) * 0.8, one);
      }
      const o = (j * w + i) * 4;
      data[o] = DataUtils.toHalfFloat(one[0]);
      data[o + 1] = DataUtils.toHalfFloat(one[1]);
      data[o + 2] = DataUtils.toHalfFloat(one[2]);
      data[o + 3] = DataUtils.toHalfFloat(1);
    }
  }
  return data;
}

// ---------------------------------------------------------------- the atmosphere

// env: { renderer, course, scatter, tier, textures }
export function createAtmosphere(env) {
  const { course, textures, renderer } = env;
  const preset = (typeof env.tier === 'string' ? TIERS[env.tier] : env.tier) || TIERS.desktop;
  const sunDir = new Vector3().fromArray(SUN_DIRECTION).normalize();
  // cookie axes: U is level and across the light, V is up as seen from the sun
  const axisU = new Vector3(0, 1, 0).cross(sunDir).normalize();
  const axisV = new Vector3().crossVectors(sunDir, axisU).normalize();
  const azimuth = new Vector2(sunDir.x, sunDir.z).normalize();
  const sunLight = new Color(0xffd9a0);
  const skyLight = new Color(0xb3ccea);
  const groundLight = new Color(0x9f6c31);
  const mist = display(FOG);
  const valley = display(VALLEY);
  const id = {}; // marks the hooks of this atmosphere

  // one object shared by reference by every trail material and set once per frame
  const uniforms = {
    uTime: { value: 0 }, // s of scene time
    uSunDir: { value: sunDir },
    uBikePos: { value: new Vector3() },
    uCamPos: { value: new Vector3() },
    uCutA: { value: new Vector3() }, // cut-away line of the drone shot: camera end
    uCutB: { value: new Vector3() }, // and bike end
    // radiance a white surface gets from each light, for materials that do their own lighting
    uSunLight: { value: sunLight.clone().multiplyScalar(SUN / Math.PI) },
    uSkyLight: { value: skyLight.clone().multiplyScalar(HEMI / Math.PI) },
    uGroundLight: { value: groundLight.clone().multiplyScalar(HEMI / Math.PI) },
  };

  // openness in red and ground height in green, filled by prepare(); open everywhere until then
  const openData = new Uint8Array(OPEN.w * OPEN.h * 4).fill(255);
  const openMap = new DataTexture(openData, OPEN.w, OPEN.h, RGBAFormat, UnsignedByteType);
  openMap.colorSpace = NoColorSpace;
  openMap.minFilter = openMap.magFilter = LinearFilter;
  openMap.wrapS = openMap.wrapT = ClampToEdgeWrapping;
  openMap.needsUpdate = true;
  const bridge = course.features.find((f) => f.type === 'bridge');
  const pool = bridge ? course.toWorld((bridge.x0 + bridge.x1) / 2, 0, [0, 0, 0]) : null;
  const sun = {
    glsl: SUN_PARS,
    uniforms: {
      uTrailCookie: { value: textures.cookie },
      uTrailOpen: { value: openMap },
      uTrailBox: { value: new Vector4(OPEN.x0, OPEN.z0, 1 / (OPEN.x1 - OPEN.x0), 1 / (OPEN.z1 - OPEN.z0)) },
      uTrailGround: { value: new Vector2(0, 1) }, // lowest ground and the span above it, in m
      uTrailU: { value: axisU.clone().divideScalar(TILE.cookie) },
      uTrailV: { value: axisV.clone().divideScalar(TILE.cookie) },
      uTrailReach: { value: azimuth.clone().multiplyScalar(REACH) },
      uTrailPool: { value: pool ? new Vector4(pool[0], pool[2], POOL[0], POOL[1]) : new Vector4(0, 0, 1, 0) },
    },
  };

  const zone = course.zoneAt(0);
  const fog = new FogExp2(FOG, zone.fogDensity);
  const look = {
    background: new Color(FOG),
    fog,
    environment: null, // made by prepare(); null keeps the studio environment
    environmentIntensity: ENVIRONMENT,
    sun: { color: sunLight, intensity: SUN, direction: sunDir },
    hemi: { sky: skyLight, ground: groundLight, intensity: HEMI },
    fill: { intensity: 0 },
    shadow: { half: 3.2, distance: 45, near: 1, far: 90, bias: -0.0004, normalBias: 0.03, radius: 2.5, mapSize: preset.shadow },
    toneMapping: CustomToneMapping,
    exposure: zone.exposure, // follows the zone: copy it to the renderer every frame
    near: 0.05,
    far: 400,
  };

  const group = new Group();
  group.name = 'trail-atmosphere';

  const triangle = new BufferGeometry();
  triangle.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const sky = new Mesh(triangle, new ShaderMaterial({
    uniforms: {
      uSunDir: uniforms.uSunDir,
      uNoise: { value: textures.noise },
      uSkyEye: { value: new Vector3() },
      uSkyFar: { value: mist.clone() }, // display values of the scene's fog colour
      uSkyFog: { value: zone.fogDensity }, // the density the fog chunk gets
      uSkyPlane: { value: -CARPET }, // world height of the land under the horizon
      uSkyVista: { value: 0 }, // 0 in the woods, 1 where the trees open over the valley
      uSkyPixel: { value: 0.0016 }, // radians of view one pixel covers
      uSkyProjection: { value: new Matrix4() },
      uSkyCamera: { value: new Matrix4() },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  }));
  sky.name = 'trail-sky';
  sky.frustumCulled = false;
  // after the other opaque things, so only the pixels they left are shaded
  sky.renderOrder = 1000;
  // read from the camera that is drawing, so the sky is right for any camera and any aspect
  const pixels = new Vector2();
  sky.onBeforeRender = (r, scene, camera) => {
    const u = sky.material.uniforms;
    u.uSkyProjection.value.copy(camera.projectionMatrixInverse);
    u.uSkyCamera.value.copy(camera.matrixWorld);
    u.uSkyEye.value.setFromMatrixPosition(camera.matrixWorld);
    u.uSkyPixel.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, r.getDrawingBufferSize(pixels).y));
  };
  group.add(sky);

  // Sheets that hold the sun direction show the cookie as streaks along the light. Each is a plane of constant cookie V.
  const rise = -axisV.dot(new Vector3(azimuth.x, 0, azimuth.y)); // m of V lost per m toward the sun
  const sheets = new BufferGeometry();
  {
    const position = [];
    const sheet = [];
    const index = [];
    const toSun = new Vector3(azimuth.x, 0, azimuth.y);
    for (let i = 0; i < SHAFTS.sheets; i++) {
      const centre = toSun.clone().multiplyScalar(SHAFTS.first + i * SHAFTS.spacing);
      const base = position.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = centre.clone().addScaledVector(axisU, (a * SHAFTS.width) / 2).addScaledVector(sunDir, (b * SHAFTS.length) / 2 + SHAFTS.lift);
        position.push(p.x, p.y, p.z);
        sheet.push(a, b);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    sheets.setAttribute('position', new Float32BufferAttribute(position, 3));
    sheets.setAttribute('aSheet', new Float32BufferAttribute(sheet, 2));
    sheets.setIndex(index);
  }
  const shafts = new Mesh(sheets, new ShaderMaterial({
    uniforms: {
      ...sun.uniforms,
      uNoise: { value: textures.noise },
      uSunDir: uniforms.uSunDir,
      uTime: uniforms.uTime,
      uShaft: { value: 0 },
      // V to m toward the sun, then where the stack begins and ends
      uShaftFade: { value: new Vector3(-TILE.cookie / rise, SHAFTS.first, SHAFTS.first + (SHAFTS.sheets - 1) * SHAFTS.spacing) },
    },
    vertexShader: SHAFT_VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    transparent: true,
    // screen, not add: a shaft shows against trunks and shade and all but vanishes against bright sky
    blending: CustomBlending,
    blendSrc: OneMinusDstColorFactor,
    blendDst: OneFactor,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
    fog: false,
  }));
  shafts.name = 'trail-shafts';
  shafts.frustumCulled = false;
  shafts.renderOrder = 10;
  let shaftsOn = !!preset.shafts;
  shafts.visible = false;
  // the ladder only takes shafts away: a tier that starts without them never draws them, and its compile leaves them out
  if (preset.shafts) group.add(shafts);

  let environment = null; // render target of the PMREM
  let making = null; // the filter, its picture and its target while the map is made over several slices
  // kept in the page for the next visit, which only sends the open map again and runs the filter again
  let opened = false;
  let picturePixels = null;
  // a map left half made, by a preparation that stopped or failed
  const letGo = () => {
    if (!making) return;
    making.pmrem.dispose();
    if (making.picture) making.picture.dispose();
    if (making.target) making.target.dispose();
    making = null;
  };
  const vistaOf = (z) => (VISTA[z.a] || 0) * (1 - z.t) + (VISTA[z.b] || 0) * z.t;
  const now = { fog: zone.fogDensity, exposure: zone.exposure, shaft: 0, vista: vistaOf(zone), s: NaN };
  const skipped = new Set(); // materials already warned about
  const p = [0, 0, 0];
  const v = new Vector3();

  // The strength of the shafts at s: by place, with a rise over the bridge.
  function shaftAt(s) {
    let k = 0;
    for (const place of course.places) if (s >= place.s0 && s < place.s1) k = SHAFT_PLACE[place.id] || 0;
    if (bridge) k = Math.max(k, 1 - Math.min(1, Math.abs(s - (bridge.x0 + bridge.x1) / 2) / 18));
    return k;
  }

  // Openness is the tree density blurred over about 6 m and inverted; green carries the ground height for the shafts and the canopy lift.
  function* fillOpen() {
    const { w, h } = OPEN;
    const dx = (OPEN.x1 - OPEN.x0) / w;
    const dz = (OPEN.z1 - OPEN.z0) / h;
    const dense = new Float32Array(w * h);
    const height = new Float32Array(w * h);
    let low = Infinity;
    let high = -Infinity;
    let t0 = clock();
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        // inside the row too: the first rows run before the course is compiled
        if ((i & 31) === 0 && clock() - t0 >= SLICE) {
          yield;
          t0 = clock();
        }
        const x = OPEN.x0 + (i + 0.5) * dx;
        const z = OPEN.z0 + (j + 0.5) * dz;
        // four samples a texel: the tread is narrower than a texel
        dense[j * w + i] = (course.density(x - dx / 4, z - dz / 4) + course.density(x + dx / 4, z - dz / 4) + course.density(x - dx / 4, z + dz / 4) + course.density(x + dx / 4, z + dz / 4)) / 4;
        const y = course.groundY(x, z);
        height[j * w + i] = y;
        if (y < low) low = y;
        if (y > high) high = y;
      }
    }
    yield;
    t0 = clock();
    const blur = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < h; j++) {
        // by rows: these loops run once, before they are compiled, and are slow
        if (clock() - t0 >= SLICE) {
          yield;
          t0 = clock();
        }
        for (let i = 0; i < w; i++) blur[j * w + i] = (dense[j * w + Math.max(0, i - 1)] + 2 * dense[j * w + i] + dense[j * w + Math.min(w - 1, i + 1)]) / 4;
      }
      for (let j = 0; j < h; j++) {
        if (clock() - t0 >= SLICE) {
          yield;
          t0 = clock();
        }
        for (let i = 0; i < w; i++) dense[j * w + i] = (blur[Math.max(0, j - 1) * w + i] + 2 * blur[j * w + i] + blur[Math.min(h - 1, j + 1) * w + i]) / 4;
      }
    }
    const span = Math.max(1, high - low);
    for (let k = 0; k < w * h; k++) {
      openData[k * 4] = Math.round(255 * Math.min(1, Math.max(0, 1 - dense[k])));
      openData[k * 4 + 1] = Math.round((255 * (height[k] - low)) / span);
    }
    sun.uniforms.uTrailGround.value.set(low, span);
    openMap.needsUpdate = true;
    opened = true;
  }

  // Slices of nothing for `ms` by the clock or until ready(); a clock that stands still, as on a page that pumps its own frames, ends them after STILL_YIELDS.
  function* idle(ms, ready = () => false) {
    const t0 = clock();
    let last = t0;
    let still = 0;
    while (!ready() && clock() - t0 < ms && still < STILL_YIELDS) {
      yield;
      const now = clock();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  }

  // Compiles a shader of the filter and waits for the driver to link it in slices of nothing, so the first draw with it does not wait on the link.
  function* linked(pmrem, material) {
    pmrem._boxMesh.material = material;
    if (!renderer.extensions.has('KHR_parallel_shader_compile')) {
      // no way to ask: the commands go to the driver now and it links while other slices run
      renderer.compile(pmrem._boxMesh, pmrem._cubeCamera.children[0]);
      renderer.getContext().flush();
      yield* idle(LINK_PAUSE);
      return;
    }
    let done = false;
    renderer.compileAsync(pmrem._boxMesh, pmrem._cubeCamera.children[0]).then(() => (done = true), () => (done = true));
    yield* idle(LINK_WAIT, () => done);
  }

  // three's filter is a renderer call for the picture onto a cube and one for each mip level of the cube filtered: a slice each. Its public call is the fallback.
  function* makeEnvironment(pmrem, data, w, h) {
    const picture = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
    picture.mapping = EquirectangularReflectionMapping;
    picture.colorSpace = LinearSRGBColorSpace;
    picture.minFilter = picture.magFilter = LinearFilter;
    picture.needsUpdate = true;
    making = { pmrem, picture, target: null };
    let target;
    if (PMREM_STEPS.every((step) => typeof pmrem[step] === 'function')) {
      pmrem._setSize(w / 4);
      // three makes the cube at least 256 texels a side; the paint, the clear coat and the spokes reflect a picture this blurred no worse from half that
      pmrem._cubeSize = Math.min(pmrem._cubeSize, ENVIRONMENT_CUBE);
      target = making.target = pmrem._allocateTarget();
      // the cube's storage and the picture's upload a slice, the draw of the picture onto the cube the next
      renderer.initRenderTarget(target);
      renderer.initTexture(picture);
      yield 0.82;
      pmrem._textureToCubemap(picture);
      yield 0.85;
      // the filter is a cube drawn for each mip level with uniforms of its own: noted first, then drawn a slice each, its shaders compiled a slice before
      const cubes = [];
      const draw = pmrem._renderCube;
      pmrem._renderCube = (into, lod, material) => cubes.push([into, lod, material, Object.fromEntries(Object.entries(material.uniforms).map(([k, u]) => [k, u.value]))]);
      try {
        pmrem._applyPMREM(target);
      } finally {
        pmrem._renderCube = draw;
      }
      const compiled = new Set();
      for (let i = 0; i < cubes.length; i++) {
        const [into, lod, material, values] = cubes[i];
        if (!compiled.has(material)) {
          // then a first draw into the smallest level, which its own draw later covers
          compiled.add(material);
          yield* linked(pmrem, material);
          for (const k in values) material.uniforms[k].value = values[k];
          draw.call(pmrem, into, into.texture.mipmaps.length - 1, material);
          yield 0.85 + (0.1 * i) / cubes.length;
        }
        for (const k in values) material.uniforms[k].value = values[k];
        draw.call(pmrem, into, lod, material);
        yield 0.85 + (0.1 * (i + 1)) / cubes.length;
      }
    } else target = pmrem.fromEquirectangular(picture);
    making = null;
    environment = target;
    look.environment = environment.texture;
    pmrem.dispose();
    picture.dispose();
  }

  function patch(shader, floor, material) {
    const fragment = shader.fragmentShader;
    // a material whose own hook already rewrote the light loop is left alone, and said so once: it gets no canopy shade
    if (!fragment.includes(COMMON) || !fragment.includes(LIGHTS)) {
      const name = (material && (material.name || material.type)) || 'material';
      if (!skipped.has(name)) console.warn(`trail atmosphere: ${name} has its own light loop and gets no canopy shade`);
      skipped.add(name);
      return;
    }
    Object.assign(shader.uniforms, sun.uniforms, { uTrailFloor: floor, uTrailFogSun: uniforms.uSunDir });
    shader.fragmentShader = `#define TRAIL_FOG_SUN\n${fragment
      .replace(COMMON, `${COMMON}\n#define TRAIL_COOKIE( uv ) texture2D( uTrailCookie, uv, 1.6 ).r\n${SUN_PARS}uniform float uTrailFloor;\n`)
      .replace(LIGHTS, SUN_AT_FRAGMENT + ShaderChunk.lights_fragment_begin.replace(SUN_CALL, SUN_SCALE))}`;
  }

  // Puts back the onBeforeCompile and customProgramCacheKey a material had, own or inherited as they were.
  function restore(material, info) {
    if (info.hadCompile) material.onBeforeCompile = info.compile;
    else delete material.onBeforeCompile;
    if (info.hadKey) material.customProgramCacheKey = info.key;
    else delete material.customProgramCacheKey;
    material.needsUpdate = true;
  }

  const api = {
    uniforms, look, group, sun,
    // Multiplies the sun of a lit material by the cookie and tints its fog on the sun's side; unlit materials need neither.
    // options.minSun: the least sun the material keeps in canopy shade. Attach first, draw after: a material drawn before it is hooked compiles twice.
    // A material that lights itself (the dog's strands, in the vertex stage) says so with userData.takeSun and is handed the shade instead; one that
    // keeps only a share of that least sun says how much with userData.shaded.
    attach(material, options = {}) {
      const minSun = options.minSun === undefined ? 0 : options.minSun;
      const take = material && material.userData && material.userData.takeSun;
      if (take) {
        take(sun, minSun, uniforms.uSunDir);
        return;
      }
      if (!isLit(material)) return;
      const was = material.onBeforeCompile && material.onBeforeCompile.trail;
      if (was && was.owner === id) {
        // hooked already: only the floor can change, and that is a uniform
        if (options.minSun !== undefined) was.floor.value = minSun * (material.userData.shaded === undefined ? 1 : material.userData.shaded);
        return;
      }
      // a hook left by another atmosphere carries that one's uniforms
      if (was) restore(material, was);
      const compile = material.onBeforeCompile;
      const key = material.customProgramCacheKey;
      const hadKey = own(material, 'customProgramCacheKey');
      const floor = { value: minSun * (material.userData.shaded === undefined ? 1 : material.userData.shaded) };
      const hook = function (shader, r) {
        compile.call(this, shader, r);
        patch(shader, floor, this);
      };
      // kept on the function, so a clone that was handed the hook can be put back as well
      hook.trail = { hadCompile: own(material, 'onBeforeCompile'), hadKey, compile, key, floor, owner: id };
      material.onBeforeCompile = hook;
      // the stock key is the hook's text, which is now the same for every material: keep what told two materials apart
      // made once: a transparent material drawn from both sides is looked up twice a frame
      const stock = hadKey ? '' : `${compile.toString()}|trail-sun`;
      material.customProgramCacheKey = function () {
        return stock || `${key.call(this)}|trail-sun`;
      };
      material.needsUpdate = true;
    },
    // The bike's materials: the dark frame keeps a third of its sun in canopy shade, or it is lost against the tread.
    attachBike(material) {
      api.attach(material, { minSun: BIKE_MIN_SUN });
    },
    // Undoes attach. The programs the hooked material compiled stay with the renderer until the material is disposed.
    detach(material) {
      if (material && material.userData && material.userData.takeSun) material.userData.takeSun(null);
      const info = material && material.onBeforeCompile && material.onBeforeCompile.trail;
      if (info) restore(material, info);
    },
    // Places a shadow light on the sun's line through `centre`, moved in whole texels so the shadow edge does not crawl.
    aim(light, centre) {
      const size = look.shadow.mapSize || 1024;
      const texel = (2 * look.shadow.half) / size;
      const u = Math.round(centre.dot(axisU) / texel) * texel;
      const w = Math.round(centre.dot(axisV) / texel) * texel;
      v.copy(sunDir).multiplyScalar(centre.dot(sunDir)).addScaledVector(axisU, u).addScaledVector(axisV, w);
      light.target.position.copy(v);
      light.position.copy(v).addScaledVector(sunDir, look.shadow.distance);
    },
    // Slices of about SLICE ms but for the last few: compiling a shader of the filter, the picture onto a cube and each mip level filtered are one renderer call each, as long as the driver needs.
    * prepare() {
      if (!opened) yield* fillOpen();
      yield 0.4;
      if (renderer && !environment) {
        const data = picturePixels || (picturePixels = yield* environmentPixels(192, 96, sunDir));
        yield 0.6;
        letGo();
        const pmrem = new PMREMGenerator(renderer);
        making = { pmrem, picture: null, target: null };
        pmrem.compileEquirectangularShader();
        yield 0.7;
        yield* linked(pmrem, pmrem._equirectMaterial);
        yield 0.8;
        yield* makeEnvironment(pmrem, data, 192, 96);
      }
      yield 1;
    },
    update(dtScene, pose, camera) {
      uniforms.uTime.value += dtScene;
      const s = pose.sRef;
      uniforms.uBikePos.value.fromArray(course.toWorld(s, 0, p));
      uniforms.uCamPos.value.copy(camera.position);
      course.zoneAt(s, zone);
      // a respawn moves the bike at once, and the light goes with it
      const k = Math.abs(s - now.s) < 20 ? 1 - Math.exp(-dtScene / FOLLOW) : 1;
      now.s = s;
      now.fog += (zone.fogDensity - now.fog) * k;
      now.exposure += (zone.exposure - now.exposure) * k;
      now.shaft += (shaftAt(s) - now.shaft) * k;
      now.vista += (vistaOf(zone) - now.vista) * k;
      const above = camera.position.y - course.groundY(camera.position.x, camera.position.z) - EYE;
      fog.density = hazeOf(now.fog, now.vista, above) * Math.exp(-FALLOFF * Math.min(40, Math.max(-2, above)));
      look.exposure = now.exposure;
      // one far colour for the ground, the trees and the land the sky draws behind them; it turns before the hills show
      const lead = Math.min(1, now.vista / 0.5);
      const far = sky.material.uniforms.uSkyFar.value.copy(mist).lerp(valley, lead * lead * (3 - 2 * lead));
      fog.color.setRGB(far.x, far.y, far.z, SRGBColorSpace);
      sky.material.uniforms.uSkyFog.value = fog.density;
      sky.material.uniforms.uSkyVista.value = now.vista;
      // the grade line, not the surface: a ledge under the wheels must not move the valley
      sky.material.uniforms.uSkyPlane.value = course.gradeLine(s) - CARPET - (VALLEY_DROP - CARPET) * now.vista;
      shafts.visible = shaftsOn && now.shaft > 0.01;
      if (shafts.visible) {
        shafts.material.uniforms.uShaft.value = SHAFTS.gain * now.shaft;
        // the stack follows the camera in steps of one sheet, so a sheet never leaves its plane
        const stepV = SHAFTS.spacing * rise;
        const camV = camera.position.dot(axisV);
        shafts.position.copy(camera.position).addScaledVector(axisV, Math.ceil(camV / stepV) * stepV - camV);
      }
    },
    apply(state) {
      shaftsOn = !!(state && state.shafts);
    },
    counts: () => ({ calls: shafts.visible ? 2 : 1, triangles: shafts.visible ? 1 + SHAFTS.sheets * 2 : 1 }),
    dispose() {
      triangle.dispose();
      sky.material.dispose();
      sheets.dispose();
      shafts.material.dispose();
      openMap.dispose();
      letGo();
      if (environment) environment.dispose();
      environment = null;
      look.environment = null;
    },
  };
  return api;
}

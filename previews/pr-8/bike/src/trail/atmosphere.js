// Owner: W4. The light of the trail: sky, height fog, colour grade, the sun cookie with its openness map, the environment map, light values and light shafts.

import {
  Color, FogExp2, Group, Vector2, Vector3, Vector4, Matrix4, Mesh, BufferGeometry, Float32BufferAttribute, ShaderMaterial, ShaderChunk,
  DataTexture, DataUtils, PMREMGenerator, CustomToneMapping, AdditiveBlending, DoubleSide, RGBAFormat, HalfFloatType, UnsignedByteType,
  LinearFilter, ClampToEdgeWrapping, EquirectangularReflectionMapping, LinearSRGBColorSpace, NoColorSpace,
} from 'three';
import { TILE } from './textures.js';
import { TIERS } from './tiers.js';
import { hash2 } from './rng.js';

export const SUN_DIRECTION = [0.720, 0.342, 0.604]; // to the sun: 20 degrees up, 40 degrees from +X toward +Z
export const BIKE_MIN_SUN = 0.35; // share of the sun the bike keeps in full shade: attach(material, { minSun: BIKE_MIN_SUN })

const FOG = 0xf3ece0;
const FOG_TINT = 0xffe9b8; // haze on the sun's side
const FALLOFF = 0.055; // per m of height: the fog thins to a third 20 m up
const EYE = 1.6; // m above the ground at which a zone's fog density is meant
const FOLLOW = 1.5; // s, low-pass of fog, exposure and shafts when the zone changes
const SUN = 11; // sunlit litter comes out about four times as bright as shaded litter with the two below
const HEMI = 0.95;
const ENVIRONMENT = 0.8;
const SOFT = 0.07; // half width of the cookie edge, in cookie value
const REACH = 8; // m toward the sun at which the canopy over a point is read
const POOL = [3.5, 0.85]; // m radius and openness of the sun pool on the bridge
const OPEN = { w: 256, h: 64, x0: -40, x1: 760, z0: -96, z1: 96 };
const SHAFTS = { sheets: 5, spacing: 7, first: 9, width: 60, length: 64, lift: 16 };
// how strongly each place shows shafts; the bridge is added on top
const SHAFT_PLACE = { sugarbush: 1, wall: 0.55, birch: 0.45, rocks: 0.55, ravine: 0.3, ledge: 0.12, flow: 1, field: 0 };
const CARPET = 16; // m below the eye of the canopy the sky draws under the horizon
const CARPET_FOG = 0.65; // share of the fog density that lies over that canopy

// display values of a colour as GLSL, and its linear values as numbers
const glsl = (hex) => `vec3( ${[16, 8, 0].map((n) => (((hex >> n) & 255) / 255).toFixed(4)).join(', ')} )`;
const linear = (hex, gain = 1) => [16, 8, 0].map((n) => (((hex >> n) & 255) / 255) ** 2.2 * gain);

// ---------------------------------------------------------------- shader text shared by every program

const FOG_FRAGMENT = `vec3 trailFogDir = ( vec4( vTrailFog, 0.0 ) * viewMatrix ).xyz;
		float trailFogRise = clamp( ${FALLOFF.toFixed(4)} * trailFogDir.y, - 8.0, 30.0 );
		float trailFogPath = fogDensity * length( vTrailFog ) * ( abs( trailFogRise ) < 0.001 ? 1.0 : ( 1.0 - exp( - trailFogRise ) ) / trailFogRise );
		vec3 trailFogColor = fogColor;
		#ifdef TRAIL_FOG_SUN
			float trailFogSun = max( dot( normalize( trailFogDir ), uTrailFogSun ), 0.0 );
			trailFogSun *= trailFogSun * trailFogSun;
			trailFogColor = mix( fogColor, ${glsl(FOG_TINT)}, trailFogSun * trailFogSun );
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
	float c = texture2D( uTrailCookie, vec2( dot( p, uTrailU ), dot( p, uTrailV ) ) ).r;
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

// colours are display values: the sky is not tone mapped, so the fog colour meets it exactly at the horizon
const SKY_FRAGMENT = `
uniform vec3 uSunDir;
uniform vec3 uSkyEye;
uniform float uSkyFog;
uniform sampler2D uNoise;
varying vec3 vDir;
float skyline( float az, float row, float turns ) {
	return texture2D( uNoise, vec2( az * 0.159155 * turns, row ) ).r - 0.5;
}
void main() {
	vec3 d = normalize( vDir );
	float toSun = max( dot( d, uSunDir ), 0.0 );
	float glow = toSun * toSun * toSun;
	vec3 haze = mix( ${glsl(FOG)}, ${glsl(FOG_TINT)}, glow * glow );
	float thick = smoothstep( ${(0.009 * CARPET_FOG).toFixed(5)}, ${(0.02 * CARPET_FOG).toFixed(5)}, uSkyFog );
	vec3 col;
	if ( d.y >= 0.0 ) {
		float el = asin( d.y );
		float az = atan( d.z, d.x );
		col = mix( haze, ${glsl(0x4a85df)}, 1.0 - exp( - 2.2 * d.y ) );
		// thin high cloud, drawn out along one direction
		vec2 q = d.xz / ( d.y + 0.14 );
		float cloud = 0.6 * texture2D( uNoise, q * vec2( 0.05, 0.13 ) + vec2( 0.13, 0.4 ) ).a + 0.4 * texture2D( uNoise, q * vec2( 0.17, 0.41 ) ).r;
		cloud = smoothstep( 0.5, 0.8, cloud ) * smoothstep( 0.03, 0.22, d.y );
		col = mix( col, mix( vec3( 1.0, 0.975, 0.94 ), ${glsl(FOG_TINT)}, glow ), 0.55 * cloud );
		float aa = fwidth( el ) * 1.2 + 0.0004;
		float far = 0.088 + 0.05 * skyline( az, 0.11, 1.0 ) + 0.007 * skyline( az, 0.37, 8.0 );
		float mid = 0.058 + 0.056 * skyline( az + 1.7, 0.53, 1.0 ) + 0.008 * skyline( az, 0.71, 6.0 );
		float near = 0.03 + 0.044 * skyline( az + 4.1, 0.83, 2.0 ) + 0.01 * skyline( az, 0.23, 12.0 );
		col = mix( col, mix( ${glsl(0x9fafbe)}, haze, 0.45 ), smoothstep( far + aa, far - aa, el ) );
		col = mix( col, mix( ${glsl(0x797c8d)}, haze, 0.32 ), smoothstep( mid + aa, mid - aa, el ) );
		col = mix( col, mix( ${glsl(0xb58d6d)}, haze, 0.2 ), smoothstep( near + aa, near - aa, el ) );
		// valley haze swallows the feet of the ridges where the air is thick, and is a thin line where it is clear
		col = mix( col, haze, mix( 0.5, 1.0, thick ) * ( 1.0 - smoothstep( 0.0, mix( 0.012, 0.024, thick ), el ) ) );
		float disc = smoothstep( 0.99986, 0.99996, dot( d, uSunDir ) );
		vec3 sun = min( vec3( 1.0, 0.95, 0.84 ) * ( disc + 0.5 * pow( toSun, 400.0 ) + 0.3 * pow( toSun, 50.0 ) + 0.15 * pow( toSun, 8.0 ) ), 1.0 );
		col = 1.0 - ( 1.0 - col ) * ( 1.0 - sun );
	} else {
		// a canopy seen from above on a plane below the eye, so no pale band lies under the horizon
		float t = ${CARPET.toFixed(1)} / max( - d.y, 0.0005 );
		vec2 p = uSkyEye.xz + d.xz * t;
		float patches = texture2D( uNoise, p / 110.0 ).r;
		float crowns = texture2D( uNoise, p / 26.0 ).g;
		float shade = texture2D( uNoise, p / 9.0 ).b;
		col = mix( ${glsl(0xb1882b)}, ${glsl(0xa3652b)}, smoothstep( 0.38, 0.62, patches ) );
		col = mix( col, ${glsl(0x475f3f)}, smoothstep( 0.6, 0.7, crowns ) * 0.85 );
		col *= 0.58 + 0.6 * shade;
		float f = t * uSkyFog;
		// far canopy takes the colour of the near ridge; it turns to fog only where the air is thick
		vec3 distant = mix( mix( ${glsl(0xb58d6d)}, haze, 0.2 ), haze, thick );
		col = mix( col, distant, 1.0 - exp( - f * f ) );
		col = mix( col, haze, 0.5 * exp( d.y / 0.01 ) );
	}
	gl_FragColor = vec4( col, 1.0 );
}`;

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
	c = smoothstep( edge - 0.12, edge + 0.3, c ) * 4.0 * open.x * ( 1.0 - open.x );
	float border = ( 1.0 - smoothstep( 0.4, 1.0, abs( vSheet.x ) ) ) * ( 1.0 - smoothstep( 0.4, 1.0, abs( vSheet.y ) ) );
	float height = smoothstep( 0.2, 4.5, open.y ) * ( 1.0 - smoothstep( 11.0, 20.0, open.y ) );
	vec3 view = vWorld - cameraPosition;
	// seen only when looking toward the sun
	float toward = max( dot( normalize( view ), uSunDir ), 0.0 );
	// distance through the stack of sheets: a sheet has faded out by the time it leaves the stack at either end
	float along = dot( view, uTrailV ) * uShaftFade.x;
	float stack = smoothstep( uShaftFade.y - ${SHAFTS.spacing.toFixed(1)}, uShaftFade.y, along ) * ( 1.0 - smoothstep( uShaftFade.z - ${SHAFTS.spacing.toFixed(1)}, uShaftFade.z, along ) );
	float close = smoothstep( 1.5, 6.0, length( view ) );
	float dust = 0.7 + 0.6 * texture2D( uNoise, cuv * 3.0 + vec2( uTime * 0.01, 0.0 ) ).r;
	gl_FragColor = vec4( vec3( 1.0, 0.87, 0.62 ) * ( c * border * height * toward * toward * stack * close * dust * uShaft ), 1.0 );
}`;

// ---------------------------------------------------------------- environment map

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
function environmentPixels(w, h, sun) {
  const data = new Uint16Array(w * h * 4);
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
      uSkyFog: { value: zone.fogDensity * CARPET_FOG },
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
  sky.onBeforeRender = (r, scene, camera) => {
    const u = sky.material.uniforms;
    u.uSkyProjection.value.copy(camera.projectionMatrixInverse);
    u.uSkyCamera.value.copy(camera.matrixWorld);
    u.uSkyEye.value.setFromMatrixPosition(camera.matrixWorld);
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
    blending: AdditiveBlending,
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
  group.add(shafts);

  let environment = null; // render target of the PMREM
  const now = { fog: zone.fogDensity, exposure: zone.exposure, shaft: 0, s: NaN };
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
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = OPEN.x0 + (i + 0.5) * dx;
        const z = OPEN.z0 + (j + 0.5) * dz;
        // four samples a texel: the tread is narrower than a texel
        dense[j * w + i] = (course.density(x - dx / 4, z - dz / 4) + course.density(x + dx / 4, z - dz / 4) + course.density(x - dx / 4, z + dz / 4) + course.density(x + dx / 4, z + dz / 4)) / 4;
        const y = course.groundY(x, z);
        height[j * w + i] = y;
        if (y < low) low = y;
        if (y > high) high = y;
      }
      if (j % 8 === 7) yield;
    }
    const blur = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) blur[j * w + i] = (dense[j * w + Math.max(0, i - 1)] + 2 * dense[j * w + i] + dense[j * w + Math.min(w - 1, i + 1)]) / 4;
      }
      for (let j = 0; j < h; j++) {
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
  }

  function makeEnvironment(pixels, w, h) {
    const picture = new DataTexture(pixels, w, h, RGBAFormat, HalfFloatType);
    picture.mapping = EquirectangularReflectionMapping;
    picture.colorSpace = LinearSRGBColorSpace;
    picture.minFilter = picture.magFilter = LinearFilter;
    picture.needsUpdate = true;
    const pmrem = new PMREMGenerator(renderer);
    environment = pmrem.fromEquirectangular(picture);
    look.environment = environment.texture;
    pmrem.dispose();
    picture.dispose();
  }

  function patch(shader, floor) {
    const fragment = shader.fragmentShader;
    // a material whose own hook already rewrote the light loop is left alone
    if (!fragment.includes(COMMON) || !fragment.includes(LIGHTS)) return;
    Object.assign(shader.uniforms, sun.uniforms, { uTrailFloor: floor, uTrailFogSun: uniforms.uSunDir });
    shader.fragmentShader = `#define TRAIL_FOG_SUN\n${fragment
      .replace(COMMON, `${COMMON}\n${SUN_PARS}uniform float uTrailFloor;\n`)
      .replace(LIGHTS, SUN_AT_FRAGMENT + ShaderChunk.lights_fragment_begin.replace(SUN_CALL, SUN_SCALE))}`;
  }

  return {
    uniforms, look, group, sun,
    // Multiplies the sun of a lit material by the cookie and tints its fog on the sun's side; unlit materials need neither.
    // options.minSun: the least sun the material keeps in canopy shade (the bike: BIKE_MIN_SUN).
    attach(material, { minSun = 0 } = {}) {
      if (!isLit(material) || (material.onBeforeCompile && material.onBeforeCompile.trail)) return;
      const compile = material.onBeforeCompile;
      const key = material.customProgramCacheKey;
      const hadKey = own(material, 'customProgramCacheKey');
      const floor = { value: minSun };
      const hook = function (shader, r) {
        compile.call(this, shader, r);
        patch(shader, floor);
      };
      // kept on the function, so a clone that was handed the hook can be put back as well
      hook.trail = { hadCompile: own(material, 'onBeforeCompile'), hadKey, compile, key };
      material.onBeforeCompile = hook;
      // the stock key is the hook's text, which is now the same for every material: keep what told two materials apart
      material.customProgramCacheKey = function () {
        return `${hadKey ? key.call(this) : compile.toString()}|trail-sun`;
      };
      material.needsUpdate = true;
    },
    // Puts back the onBeforeCompile and customProgramCacheKey the material had, own or inherited as they were.
    detach(material) {
      const info = material && material.onBeforeCompile && material.onBeforeCompile.trail;
      if (!info) return;
      if (info.hadCompile) material.onBeforeCompile = info.compile;
      else delete material.onBeforeCompile;
      if (info.hadKey) material.customProgramCacheKey = info.key;
      else delete material.customProgramCacheKey;
      material.needsUpdate = true;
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
    * prepare() {
      yield* fillOpen();
      yield 0.5;
      if (renderer && !environment) {
        const pixels = environmentPixels(192, 96, sunDir);
        yield 0.7;
        // one slice of its own: the renderer filters the picture into the mip chain it lights with
        makeEnvironment(pixels, 192, 96);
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
      const above = camera.position.y - course.groundY(camera.position.x, camera.position.z) - EYE;
      fog.density = now.fog * Math.exp(-FALLOFF * Math.min(40, Math.max(-2, above)));
      look.exposure = now.exposure;
      sky.material.uniforms.uSkyFog.value = now.fog * CARPET_FOG;
      shafts.visible = shaftsOn && now.shaft > 0.01;
      if (shafts.visible) {
        shafts.material.uniforms.uShaft.value = 0.2 * now.shaft;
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
      if (environment) environment.dispose();
      environment = null;
      look.environment = null;
    },
  };
}

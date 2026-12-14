// Owner: W6. The leaf card: one material and one quad shared by tree crowns, the understory, leaves on the tread and falling leaves.

import { BufferAttribute, BufferGeometry, Color, DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4 } from 'three';
import { ATLAS, tileUV } from './textures.js';

export const NEAR_CLEAR = [1.4, 2.8]; // m from the camera to the nearest point a card can reach: cards are gone inside the first and whole beyond the second
export const CUT_CLEAR = [1.6, 2.8]; // m from the line between the camera and the bike in the drone shot: a sight line, not a clearing
const ALPHA = 0.5; // coverage of the atlas at which a leaf ends

// Leaf colour of a record's tint as reflectance; the fraction of the tint moves it between the two. The low sun is warm and the grade lifts it further,
// so these are paler and greener than the colours of DESIGN 7.8 they come out as: fitted through the card light and the grade.
export const LEAF = {
  gold: [0xb09418, 0xd0ae22], orange: [0x9c6c14, 0xba8420], scarlet: [0x8e2612, 0xaa3a18], green: [0x4e5216, 0x62641c], yellow: [0xb8961a, 0xdab422],
  copper: [0x7c5424, 0x966a2c], conifer: [0x1c2e20, 0x27402c], rust: [0x76441f, 0x8c5426], pale: [0xb6b44d, 0xdad85e], maroon: [0x6e3038, 0x8c4a40],
};
export const FERN = 0xaa9049; // what a fern has turned to by October; its record's tint only leans it

// s a tree takes to change level: the copy that comes in and the one that goes are dithered across each other instead of one replacing the other; short, so the dither is not seen as a texture on the crown
export const SWAP = 0.3;
// a fragment of a tree changing level: aSwap holds the scene time the change began and +1 for the copy coming in, -1 for the one going, 0 for neither
export const SWAP_GLSL = `
bool trailSwapped( vec2 swap ) {
	float dither = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
	return swap.y != 0.0 && ( swap.y > 0.0 ) == ( dither >= swap.x );
}
`;
const SWAP_AT = (time) => `vec2( clamp( ( ${time} - aSwap.x ) * ${(1 / SWAP).toFixed(4)}, 0.0, 1.0 ), aSwap.y )`;
export const SWAP_VERTEX = SWAP_AT('uTime');

// Whole-plant sway for anything rooted at `foot`: grows with the square of the height, so trunks stand still at the ground.
// Shared with the wood of the trees, so a card stays on its branch.
export const WIND_GLSL = `
vec3 trailSway( vec3 foot, float height, float time ) {
	float phase = 0.11 * foot.x + 0.17 * foot.z;
	float push = 0.55 * sin( 0.83 * time + phase ) + 0.3 * sin( 1.71 * time + 2.3 * phase ) + 0.15 * sin( 3.1 * time + 4.1 * phase );
	float side = 0.5 * sin( 1.13 * time + 1.7 * phase );
	float reach = 0.00042 * height * height;
	return vec3( 0.8 * push - 0.6 * side, 0.0, 0.6 * push + 0.8 * side ) * reach;
}
// each tree has a curve of its own: nothing at the foot, a finger's width at chest height, up to a metre in the crown
vec3 trailBend( vec3 foot, float height ) {
	float seed = fract( 0.137 * foot.x + 0.291 * foot.z );
	float turn = 6.2832 * fract( 5.3 * seed );
	float h = max( height, 0.0 );
	float sweep = 0.0045 * h * h / ( 1.0 + 0.04 * h );
	float wave = 0.16 * sin( 0.33 * h + 9.0 * seed ) * smoothstep( 0.5, 5.0, h );
	return vec3( cos( turn ) * sweep - sin( turn ) * wave, 0.0, sin( turn ) * sweep + cos( turn ) * wave ) * ( 0.4 + 1.2 * fract( 7.7 * seed ) );
}
`;

const VERTEX = (sunPars) => `
attribute vec4 aCard; // centre of the card in the plant's space, and a random number
attribute vec2 aShade; // depth in the crown from 0 at the core to 1 at the shell, and how free the vertex is to flutter
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uBikePos;
uniform vec3 uCutA;
uniform vec3 uCutB;
uniform vec4 uCard; // size factor, flutter in m, self shade per crown radius, wake in m
uniform vec2 uFade;
uniform vec3 uWindow; // m from the bike at which a plant starts to sink and is gone, and m behind the bike that are drawn
uniform vec4 uRect;
uniform vec2 uSwitch; // clear and edge on (1) or off (0), for the materials compiled with them
#ifdef CROWN
	attribute vec2 aSwap;
	varying vec2 vSwap;
#endif
#ifdef PARTICLE_BOX
	attribute vec4 iSeed;
	uniform vec3 uBox;
	uniform vec4 uFall; // m/s down, m of drift, leaf size in m, spin rate
#endif
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vNormal;
varying vec3 vLight; // sun that reaches the card, sky that reaches it, how far the view looks into the sun
#ifdef EDGE
	varying vec3 vWorld;
#endif
#include <common>
#include <fog_pars_vertex>
${sunPars}
${WIND_GLSL}
void main() {
	vUv = uv;
	mat4 toWorld = modelMatrix;
	#ifdef USE_INSTANCING
		toWorld = modelMatrix * instanceMatrix;
	#endif
	vec3 tint = vec3( 1.0 );
	#ifdef USE_INSTANCING_COLOR
		tint = instanceColor;
	#endif
	float size = uCard.x;
	float depth = 0.0;
	#ifdef PARTICLE
		#ifdef PARTICLE_BOX
			// each leaf falls through a box that travels with the camera and comes back in at the top
			float turn = 6.2832 * iSeed.w;
			vec3 mid = cameraPosition + vec3( 0.0, 0.3 * uBox.y, 0.0 );
			vec3 centre = iSeed.xyz * uBox;
			centre.y -= uTime * uFall.x * ( 0.7 + 0.6 * iSeed.w );
			centre.xz += uFall.y * vec2( sin( uTime * ( 0.7 + iSeed.x ) + turn ), cos( uTime * ( 0.5 + iSeed.z ) + 1.7 * turn ) );
			vec3 inBox = mod( centre - mid + 0.5 * uBox, uBox ) / uBox - 0.5;
			centre = mid + inBox * uBox;
			size *= uFall.z * ( 0.7 + 0.6 * iSeed.y ) * ( 1.0 - smoothstep( 0.42, 0.5, max( abs( inBox.x ), max( abs( inBox.y ), abs( inBox.z ) ) ) ) );
			float a = uTime * uFall.w * ( 0.8 + 1.2 * iSeed.x ) + turn;
			float b = uTime * uFall.w * ( 0.45 + 0.85 * iSeed.y ) + 1.7 * turn;
			vec3 n = vec3( sin( a ), - cos( a ) * sin( b ), cos( a ) * cos( b ) );
			vec3 world = centre + size * vec3( position.x * cos( a ), position.y * cos( b ) + position.x * sin( a ) * sin( b ), position.y * sin( b ) - position.x * sin( a ) * cos( b ) );
			#ifndef USE_INSTANCING_COLOR
				tint = mix( vec3( 0.62, 0.3, 0.035 ), vec3( 0.5, 0.07, 0.02 ), step( 0.8, iSeed.x ) ) * ( 0.7 + 0.6 * iSeed.z );
			#endif
		#else
			vec3 centre = toWorld[ 3 ].xyz;
			vec3 world = ( toWorld * vec4( position, 1.0 ) ).xyz;
			vec3 n = normalize( mat3( toWorld ) * normal );
		#endif
		vec2 open = trailOpenAt( centre );
		// a falling leaf does not land on the lens
		float clear = smoothstep( 0.0, 0.25, open.y ) * smoothstep( 0.35, 0.9, distance( centre, cameraPosition ) );
		size *= clear;
		world = centre + ( world - centre ) * clear;
		float sun = trailSunAt( centre );
		float sky = 1.0;
	#else
		vec3 foot = toWorld[ 3 ].xyz;
		vec3 centre = ( toWorld * vec4( aCard.xyz, 1.0 ) ).xyz;
		vec3 world = ( toWorld * vec4( position, 1.0 ) ).xyz;
		vec3 n = normalize( mat3( toWorld ) * normal );
		#ifdef GROW
			// a plant at the edge of what is drawn rises out of the ground instead of appearing
			vec3 fromBike = foot - uBikePos;
			float grown = ( 1.0 - smoothstep( uWindow.x, uWindow.y, length( fromBike.xz ) ) ) * smoothstep( - uWindow.z, 10.0 - uWindow.z, fromBike.x );
			centre = foot + ( centre - foot ) * grown;
			world = foot + ( world - foot ) * grown;
		#endif
		float away = distance( centre, cameraPosition );
		#ifdef CLEAR
		if ( uSwitch.x > 0.5 ) {
			// by the nearest the card can come to the lens, so a large card whose centre is clear still does not sweep across it
			size *= smoothstep( ${NEAR_CLEAR[0].toFixed(2)}, ${NEAR_CLEAR[1].toFixed(2)}, away - distance( world, centre ) );
			vec3 cut = uCutB - uCutA;
			float cutLength = dot( cut, cut );
			if ( cutLength > 0.01 ) {
				vec3 onLine = uCutA + cut * clamp( dot( centre - uCutA, cut ) / cutLength, 0.0, 1.0 );
				size *= smoothstep( ${CUT_CLEAR[0].toFixed(2)}, ${CUT_CLEAR[1].toFixed(2)}, distance( centre, onLine ) );
			}
		}
		#endif
		#ifdef FADE
			size *= 1.0 - smoothstep( uFade.x, uFade.y, distance( centre.xz, uBikePos.xz ) );
		#endif
		world = centre + ( world - centre ) * size;
		#ifdef CROWN
			// the card rides the curve of its trunk
			vec3 bend = trailBend( foot, centre.y - foot.y );
			centre += bend;
			world += bend;
		#endif
		#ifdef WIND
			world += trailSway( foot, centre.y - foot.y, uTime );
			float beat = uTime * ( 2.1 + 1.9 * aCard.w ) + 6.2832 * aCard.w + 0.7 * centre.x;
			world += ( n + vec3( 0.0, 0.6, 0.0 ) ) * ( uCard.y * aShade.y * size * ( sin( beat ) + 0.5 * sin( 2.3 * beat + 1.0 ) ) );
		#endif
		#ifdef WAKE
			// plants beside the tread lean out of the way of the bike
			vec2 aside = world.xz - uBikePos.xz;
			world.xz += normalize( aside + 0.0001 ) * ( uCard.w * aShade.y * ( 1.0 - smoothstep( 0.3, 1.5, length( aside ) ) ) );
		#endif
		// one reading of the canopy shade per card: a card is lit or it is not
		float sun = trailSunAt( centre );
		#ifndef CROWN
			// under the canopy less of the sky and of the light between the leaves gets down, and the foot of a plant stands in its own shade
			float sky = mix( 0.5, 1.0, trailOpenAt( centre ).x ) * mix( 0.55, 1.0, aShade.y );
			sun *= mix( 0.65, 1.0, aShade.y );
		#else
			float sky = 1.0;
			// leaves between the card and the sun, as a share of the crown's radius, inside a ball of leaves
			float r = aShade.x;
			float toSun = dot( n, uSunDir );
			depth = - r * toSun + sqrt( max( r * r * toSun * toSun + 1.0 - r * r, 0.0 ) );
			sun *= exp( - uCard.z * depth );
			sky = mix( 0.4, 1.0, r * r ) * mix( 0.7, 1.0, 0.5 + 0.5 * n.y );
		#endif
		// each card is a little lighter or darker and leans toward orange or toward green
		float shade = 2.0 * aCard.w - 1.0;
		float lean = 2.0 * fract( 7.31 * aCard.w ) - 1.0;
		tint *= ( 1.0 + 0.16 * shade ) * vec3( 1.0 + 0.04 * lean, 1.0 - 0.13 * lean, 1.0 - 0.08 * lean );
	#endif
	#if defined( PARTICLE ) || defined( SINGLE )
		// one of the four single leaves of the atlas
		float pick = float( gl_InstanceID - 4 * ( gl_InstanceID / 4 ) );
		vUv = uRect.xy + ( vec2( mod( pick, 2.0 ), floor( 0.5 * pick ) ) + uv ) * 0.5 * uRect.zw;
	#endif
	vTint = tint;
	vNormal = n;
	#ifdef CROWN
		vSwap = ${SWAP_VERTEX};
	#endif
	vLight = vec3( sun, sky, max( dot( normalize( world - cameraPosition ), uSunDir ), 0.0 ) );
	#ifdef EDGE
		vWorld = world;
	#endif
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

const FRAGMENT = `
uniform sampler2D uAtlas;
uniform vec3 uSunDir;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
uniform vec4 uLeaf; // light off the lit face, light through the leaf, coverage at which a leaf ends, atlas size in texels
uniform float uSoft; // mip levels a far crown reads below its own, so it is a mass of leaves and not a few large ones
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vNormal;
varying vec3 vLight;
#ifdef EDGE
	uniform vec2 uSwitch;
	varying vec3 vWorld;
#endif
#ifdef CROWN
	varying vec2 vSwap;
	${SWAP_GLSL}
#endif
#include <common>
#include <fog_pars_fragment>
void main() {
	#ifdef CROWN
		if ( trailSwapped( vSwap ) ) discard;
	#endif
	vec4 leaf = texture2D( uAtlas, vUv, uSoft );
	// far cards read the small mips, where the mean coverage drops under the cut: lift it so a far crown keeps its leaves
	vec2 texel = vUv * uLeaf.w;
	float mip = max( 0.0, 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ) );
	float cover = leaf.a * ( 1.0 + 0.3 * ( mip + uSoft ) );
	#ifdef EDGE
	if ( uSwitch.y > 0.5 ) {
		// a flat card seen along its plane is a line: let it go
		vec3 face = normalize( cross( dFdx( vWorld ), dFdy( vWorld ) ) );
		cover *= smoothstep( 0.04, 0.3, abs( dot( face, normalize( vWorld - cameraPosition ) ) ) );
	}
	#endif
	#ifdef A2C
		float alpha = clamp( ( cover - uLeaf.z ) / max( fwidth( cover ), 0.0001 ) + 0.5, 0.0, 1.0 );
		if ( alpha <= 0.0 ) discard;
	#else
		float alpha = 1.0;
		if ( cover < uLeaf.z ) discard;
	#endif
	// the rim of a leaf is darker than its face, as a curled edge is
	vec3 albedo = leaf.rgb * vTint * mix( 0.55, 1.0, smoothstep( uLeaf.z, uLeaf.z + 0.4, leaf.a ) );
	vec3 n = normalize( vNormal );
	float wrap = 0.5 + 0.5 * dot( n, uSunDir );
	float back = vLight.z * vLight.z;
	// the lit face scatters the sun back; a leaf between the eye and the sun passes it on in its own hue and loses little, so a dark red leaf glows too
	float peak = max( albedo.r, max( albedo.g, albedo.b ) ) + 0.001;
	vec3 hue = albedo / peak;
	vec3 through = hue * sqrt( hue ) * ( 0.44 * sqrt( peak ) * uLeaf.y * ( 0.22 + 0.78 * back ) );
	vec3 sun = uSunLight * vLight.x * ( albedo * ( wrap * wrap * uLeaf.x * ( 1.0 - 0.5 * back ) ) + through );
	// a leaf takes the sky on both faces, and shade under a lit canopy is full of light that other leaves passed on
	vec3 sky = ( uSkyLight * ( 0.6 + 0.4 * n.y ) + uGroundLight * ( 0.6 - 0.4 * n.y ) + uSunLight * vec3( 0.28, 0.23, 0.12 ) ) * vLight.y;
	gl_FragColor = vec4( albedo * sky + sun, alpha );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;

// uniforms a card needs when there is no atmosphere to share them: flat light, no cookie
const lonely = () => ({
  uTime: { value: 0 },
  uSunDir: { value: new Vector3(0.72, 0.342, 0.604) },
  uBikePos: { value: new Vector3() },
  uCutA: { value: new Vector3() },
  uCutB: { value: new Vector3() },
  uSunLight: { value: new Color(3.5, 2.4, 1.2) },
  uSkyLight: { value: new Color(0.14, 0.19, 0.25) },
  uGroundLight: { value: new Color(0.11, 0.05, 0.01) },
});
const NO_SUN = 'vec2 trailOpenAt( vec3 p ) { return vec2( 1.0, 10.0 ); }\nfloat trailSunAt( vec3 p ) { return 1.0; }\n';

// env: { renderer, course, scatter, tier, textures, atmosphere }
export function createFoliage(env) {
  const { textures, atmosphere } = env;
  const made = [];
  const shared = atmosphere ? atmosphere.uniforms : lonely();
  const sun = atmosphere && atmosphere.sun ? atmosphere.sun : { glsl: NO_SUN, uniforms: {} };
  const vertex = VERTEX(sun.glsl);
  // a plain cut: coverage from alpha left a pale line wherever one card ended in front of another
  const smooth = false;
  const singles = tileUV(ATLAS.singles, 0);

  return {
    // The card material. Options, all off by default:
    //   crown: shade by depth in a crown (aShade.x and the normal say where in the ball of leaves the card is)
    //   wind: sway with the plant and flutter; wake: lean away from the bike (uCard.w in m, set by the caller)
    //   clear: give way near the camera and along the cut-away line of the drone shot
    //   fade: [from, to] in m from the bike, the card shrinks to nothing over that distance; edge: a card seen edge on lets go
    //   single: the card shows one of the four single leaves of the atlas, by its instance
    //   grow: the plant sinks into the ground at the edge of what is drawn (uWindow, set by the caller)
    //   front, through: share of the sun off the lit face and through the leaf; shade: self shade per crown radius; soft: mip levels of blur
    //   particle: a single leaf placed by the instance matrix; box: [x, y, z] in m makes it a falling leaf driven by iSeed
    material(options = {}) {
      const defines = {};
      if (smooth) defines.A2C = '';
      if (atmosphere) defines.TRAIL_FOG_SUN = '';
      // near and far crowns, and ferns and saplings, share one program a family: clear and edge are compiled in and switched by uSwitch
      const family = !!(options.crown || options.wake);
      // always in this order: the program is told apart by the order of its defines as well
      for (const [option, define] of [['crown', 'CROWN'], ['wind', 'WIND'], ['wake', 'WAKE'], ['clear', 'CLEAR'], ['fade', 'FADE'], ['edge', 'EDGE'], ['grow', 'GROW'], ['single', 'SINGLE'], ['particle', 'PARTICLE']]) {
        if (options[option] || (family && (define === 'CLEAR' || define === 'EDGE'))) defines[define] = '';
      }
      if (options.particle && options.box) defines.PARTICLE_BOX = '';
      const fade = options.fade || [1e6, 2e6];
      const box = options.box || [36, 14, 36];
      const material = new ShaderMaterial({
        name: options.particle ? 'trail-leaf' : 'trail-card',
        defines,
        uniforms: {
          ...UniformsUtils.clone(UniformsLib.fog),
          uTime: shared.uTime,
          uSunDir: shared.uSunDir,
          uBikePos: shared.uBikePos,
          uCutA: shared.uCutA,
          uCutB: shared.uCutB,
          uSunLight: shared.uSunLight,
          uSkyLight: shared.uSkyLight,
          uGroundLight: shared.uGroundLight,
          uTrailFogSun: shared.uSunDir,
          ...sun.uniforms,
          uAtlas: { value: textures.atlas },
          uCard: { value: new Vector4(1, options.flutter ?? 0.05, options.shade ?? 1.5, 0) },
          uLeaf: { value: new Vector4(options.front ?? 0.6, options.through ?? 0.9, ALPHA, textures.size || 1024) },
          uSoft: { value: options.soft ?? 0 },
          uFade: { value: new Vector2(fade[0], fade[1]) },
          uWindow: { value: new Vector3(1e6, 2e6, 1e6) },
          uRect: { value: new Vector4(singles[0], singles[1], singles[2] - singles[0], singles[3] - singles[1]) },
          uSwitch: { value: new Vector2(options.clear ? 1 : 0, options.edge ? 1 : 0) },
          uBox: { value: new Vector3(box[0], box[1], box[2]) },
          uFall: { value: new Vector4(1.1, 0.5, 0.14, 2) },
        },
        vertexShader: vertex,
        fragmentShader: FRAGMENT,
        side: DoubleSide,
        fog: true,
        alphaToCoverage: smooth,
      });
      made.push(material);
      return material;
    },
    // One card of unit size in the XY plane, facing +Z, with the attributes the material reads.
    card() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
      // the atlas is not flipped: v is 0 at the top of a tile
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
      geometry.setAttribute('aCard', new BufferAttribute(new Float32Array([0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5]), 4));
      geometry.setAttribute('aShade', new BufferAttribute(new Float32Array([1, 0, 1, 0, 1, 1, 1, 1]), 2));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      made.push(geometry);
      return geometry;
    },
    dispose() {
      for (const item of made) item.dispose();
      made.length = 0;
    },
  };
}

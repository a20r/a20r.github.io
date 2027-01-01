// Owner: W5. The ground of the trail: the chunks of the ground data under one splat material, and the shade under the tyres that it shares with the features.

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, Sphere, Vector3, Vector4 } from 'three';
import { WHEEL } from '../spec.js';
import { BROOK, WHEELBASE } from './course-data.js';
import { buildGroundChunk, chunksKept, CHUNKS, INNER, OUTER, WEIGHTS } from './ground-data.js';
import { ATLAS, TILE } from './textures.js';

// the shade under a tyre: m toward the sun and away from it and across, how dark, m of height over which it goes, m of wheel lift at which it is gone
const CONTACT = { toward: 0.16, away: 0.42, across: 0.13, shade: 0.5, alone: 0.68, reach: 0.22, lift: 0.3 };
const WHEEL_NAMES = ['body:rearWheel', 'body:frontWheel'];
const WHEEL_RADII = [WHEEL.rear.tyreRadius, WHEEL.front.tyreRadius];
const DUST = [0.2, 0.15, 0.085]; // leaf dust on the riding line, linear albedo
const SWEPT = [0.45, 0.03, 0.28]; // share of its leaves the riding line keeps, and m from the centre line over which the rest come back
const BANK = [0.62, 0.84]; // the cosine of the slope across the trail at which a bank is all bare soil, and at which leaves lie on it as anywhere
const RELIEF = { fine: 0.36, mid: 0.24, leaf: [0.4, 1.14], least: 0.22, most: 2.1 }; // slope of the hummocks of the floor at two sizes, the sun a gap between leaves and a leaf top get, and the limits of the whole
const LOOSE = { cell: 0.2, size: [0.5, 0.68], most: 0.62, shadow: 0.014, gone: [0.02, 0.06] }; // single fallen leaves: m of ground to a leaf, its size as a share of that, the share of the places that hold one at most, m its shadow is cast, m under a pixel over which it goes
const FIELD = { lie: 1.2, swath: 2.6, shade: 0.18, edge: [10, 26], straw: 0.6, rows: 0.16, from: [652, 664], path: [0.09, 0.24, 0.6], soil: [1.25, 1.02, 0.78] }; // the hayfield: rad from +X the mower ran, m a pass is wide, how much one pass differs from the next, m from the path over which mown grass gives way to standing hay, share of straw in the stubble, m between rows of stubble;
// from: m along the course over which the tread becomes the field's worn line; path: m from its middle to where the soil ends and where the flattened grass ends; soil: tint of the trodden soil on its grey
const CUT_BANK = [0.3, 0.5, 1.2, 1.7]; // m uphill of the centre line over which the soil of the cut begins and ends
const WATER_EDGE = { cobble: [0.7, 1.1], soil: [1.5, 2.1], wet: [0.55, 1.5] }; // m from the middle of the brook: where cobbles give way to soil, where bare soil gives way to the floor of the woods, and where the wet dries out
// bedrock on the ground: what the rock tile is scaled by, m between joints along the beds and across them, the colour of the lichen
// the leaf floor in patches: how much darker the wet leaves lie, the share of leaves a thin place loses, and the light of the leaves under and on top
const LITTER_PATCH = { damp: 0.7, bare: 0.45, depth: [0.5, 1.42] };
const ROCK_FACE = { tint: [0.72, 0.71, 0.68], joints: [1.7, 1.15], lichen: [0.21, 0.225, 0.18] };

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- the shade under the tyres

const CONTACT_PARS = `
uniform vec4 uTrailContact[ 2 ];
uniform vec4 uTrailContactAxes;
uniform vec3 uTrailContactSize;
// 0 in the open, up to the strength of the shade right under a tyre
float trailContactAt( vec3 p ) {
	float shade = 0.0;
	for ( int i = 0; i < 2; i ++ ) {
		vec3 q = p - uTrailContact[ i ].xyz;
		float along = dot( q.xz, uTrailContactAxes.xy );
		float across = dot( q.xz, uTrailContactAxes.zw ) * uTrailContactSize.z;
		along *= along > 0.0 ? uTrailContactSize.x : uTrailContactSize.y;
		float r = along * along + across * across;
		shade = max( shade, uTrailContact[ i ].w * ( 1.0 - smoothstep( 0.0, 1.0, r ) ) * ( 1.0 - smoothstep( ${(CONTACT.reach * 0.3).toFixed(3)}, ${CONTACT.reach.toFixed(3)}, abs( q.y ) ) ) );
	}
	return shade;
}
`;

// the way to the sun in world space: the atmosphere's own vector, or the direction of the design where there is none
export const sunOf = (env) => (env.atmosphere && env.atmosphere.uniforms ? env.atmosphere.uniforms.uSunDir.value : new Vector3(0.72, 0.342, 0.604));

const contacts = new WeakMap();
const SPOT = [0, 0, 0];
const NEAR = [0, 0];

// The two ellipses of shade under the tyres, one object per scenery: the ground and the features draw it and either may move it.
// glsl declares trailContactAt( worldPosition ); uniforms go into the shader that calls it.
export function contactOf(env) {
  let contact = contacts.get(env);
  if (contact) return contact;
  const { course } = env;
  const sun = sunOf(env);
  const flat = Math.hypot(sun.x, sun.z) || 1;
  const uniforms = {
    uTrailContact: { value: [new Vector4(0, -1e4, 0, 0), new Vector4(0, -1e4, 0, 0)] },
    // the long axis runs with the sun's azimuth: xy toward the sun, zw across it
    uTrailContactAxes: { value: new Vector4(sun.x / flat, sun.z / flat, -sun.z / flat, sun.x / flat) },
    uTrailContactSize: { value: new Vector3(1 / CONTACT.toward, 1 / CONTACT.away, 1 / CONTACT.across) },
  };
  const wheels = [null, null];
  let searched = null;
  let wait = 0;
  let strength = CONTACT.shade;

  // The wheel bodies of the bike model, found in the scene the layer hangs in; null while there is no bike in it, and looked for again now and then.
  function find(group) {
    let root = group;
    while (root.parent) root = root.parent;
    if (root === searched && (wheels[0] || wait-- > 0)) return;
    searched = root;
    wait = 90;
    for (let i = 0; i < 2; i++) wheels[i] = root === group ? null : root.getObjectByName(WHEEL_NAMES[i]) || null;
  }

  contact = {
    glsl: CONTACT_PARS,
    uniforms,
    // alone: no shadow map is drawn, so the ellipses are all that ties the bike to the ground
    set alone(on) {
      strength = on ? CONTACT.alone : CONTACT.shade;
    },
    // Puts the ellipses under the tyres. pose: the pose of the frame; group: an object in the scene the bike is drawn in.
    update(pose, group) {
      find(group);
      const m = pose.matrix;
      for (let i = 0; i < 2; i++) {
        const out = uniforms.uTrailContact.value[i];
        const wheel = wheels[i];
        let s = pose.sRef + (i ? 0.5 : -0.5) * WHEELBASE;
        let lift = 0;
        if (wheel && m) {
          // from the axle down the normal of the trail in the plane of the wheel, as the pose has leaned and turned it
          const e = wheel.matrixWorld.elements;
          const g = course.grade(s);
          const k = WHEEL_RADII[i] / Math.hypot(g, 1);
          const x = e[12] - (m[0] * g + m[4]) * k;
          const y = e[13] - (m[1] * g + m[5]) * k;
          const z = e[14] - (m[2] * g + m[6]) * k;
          course.fromWorld(x, z, NEAR);
          const ground = course.profile(NEAR[0]);
          if (x - x === 0 && y - y === 0 && z - z === 0 && ground - ground === 0) {
            lift = y - ground;
            out.set(x, ground, z, strength * (1 - smoothstep(0.02, CONTACT.lift, lift)));
            continue;
          }
        }
        // no bike to read: the tyres are taken to stand on the wheel line, one wheelbase apart
        course.toWorld(s, 0, SPOT);
        out.set(SPOT[0], course.profile(s), SPOT[2], strength);
      }
    },
  };
  contacts.set(env, contact);
  return contact;
}

// ---------------------------------------------------------------- single fallen leaves

// Leaves that lie one by one, on rock and wherever a carpet would be wrong: whole leaves of the card atlas, each with its shadow, and not cut out of the litter.
// glsl declares trailLooseLeaf( noise, atlas, p, px, py, share, sun, shade ): p in m on the ground, px and py its change over one pixel, share of the cells
// that hold a leaf, sun the way to the sun on the ground. It gives the leaf's colour and how much of the pixel it covers; shade is its shadow beside it.
export const LOOSE_LEAVES = `
vec4 trailLooseLeaf( sampler2D noise, sampler2D atlas, vec2 p, vec2 px, vec2 py, float share, vec2 sun, out float shade ) {
	shade = 0.0;
	float foot = max( length( px ), length( py ) );
	float seen = 1.0 - smoothstep( ${LOOSE.gone[0].toFixed(3)}, ${LOOSE.gone[1].toFixed(3)}, foot );
	if ( seen <= 0.0 || share <= 0.0 ) return vec4( 0.0 );
	vec2 id = floor( p / ${LOOSE.cell.toFixed(2)} );
	// one texel of the noise a cell, far enough apart to be unlike its neighbours; its bytes spread out to even numbers
	vec4 h = textureLod( noise, ( id * 7.0 + 0.5 ) / 128.0, 0.0 );
	vec4 k = fract( h * vec4( 19.0, 13.0, 11.0, 7.0 ) + h.gbar * vec4( 29.0, 31.0, 37.0, 41.0 ) );
	if ( k.a > ${LOOSE.most.toFixed(2)} * share ) return vec4( 0.0 );
	float size = ${LOOSE.cell.toFixed(2)} * mix( ${LOOSE.size[0].toFixed(2)}, ${LOOSE.size[1].toFixed(2)}, k.g );
	vec2 q = p - ( id + 0.5 + 0.3 * ( h.gb - 0.5 ) ) * ${LOOSE.cell.toFixed(2)};
	float turn = 6.2832 * fract( 5.3 * k.g + 3.1 * k.a );
	mat2 spin = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) / size;
	// one of the four single leaves of the atlas
	vec2 tile = vec2( ${(ATLAS.singles[0] / 4).toFixed(3)}, ${(ATLAS.singles[1] / 4).toFixed(3)} ) + 0.125 * vec2( step( 0.5, k.r ), step( 0.5, k.b ) );
	vec2 gx = spin * px * 0.125;
	vec2 gy = spin * py * 0.125;
	vec2 uv = spin * q;
	vec4 leaf = textureGrad( atlas, tile + 0.125 * ( clamp( uv, - 0.47, 0.47 ) + 0.5 ), gx, gy );
	float cover = smoothstep( 0.3, 0.6, leaf.a ) * step( max( abs( uv.x ), abs( uv.y ) ), 0.47 ) * seen;
	vec2 uc = spin * ( q + ${LOOSE.shadow.toFixed(3)} * sun );
	float fall = textureGrad( atlas, tile + 0.125 * ( clamp( uc, - 0.47, 0.47 ) + 0.5 ), gx, gy ).a * step( max( abs( uc.x ), abs( uc.y ) ), 0.47 );
	shade = smoothstep( 0.2, 0.7, fall ) * ( 1.0 - cover ) * seen;
	// gold, orange-tan, bleached, or an old brown one
	float kind = fract( 2.0 * k.b );
	vec3 tint = kind < 0.34 ? vec3( 0.6, 0.4, 0.09 ) : kind < 0.62 ? vec3( 0.5, 0.25, 0.06 ) : kind < 0.84 ? vec3( 0.56, 0.43, 0.2 ) : vec3( 0.2, 0.1, 0.04 );
	return vec4( tint * leaf.rgb * mix( 0.8, 1.15, fract( 2.0 * k.r ) ), cover );
}
`;

// ---------------------------------------------------------------- the splat material

const VERTEX_PARS = `
attribute vec2 aTrail;
attribute vec4 aSplatA;
attribute vec4 aSplatB;
attribute float aBank;
varying vec3 vGround;
varying vec2 vTrail;
varying vec4 vSplatA;
varying vec4 vSplatB;
varying float vBank;
`;

const VERTEX_MAIN = `
	vGround = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
	vTrail = aTrail;
	vSplatA = aSplatA;
	vSplatB = aSplatB;
	vBank = aBank;
`;

const FRAGMENT_PARS = `
uniform sampler2D uLitter;
uniform sampler2D uDirt;
uniform sampler2D uRock;
uniform sampler2D uMoss;
uniform sampler2D uDuff;
uniform sampler2D uGrass;
uniform sampler2D uCobble;
uniform sampler2D uGroundAtlas;
uniform sampler2D uGroundNoise;
uniform vec3 uGroundSun;
uniform float uGroundBrook;
varying vec3 vGround;
varying vec2 vTrail;
varying vec4 vSplatA;
varying vec4 vSplatB;
varying float vBank;
float groundLuma( vec3 c ) {
	return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
}
`;

// vSplatA: litter, loam, leaf dust, moss. vSplatB: rock, needle duff, grass, windrow.
const FRAGMENT_COLOUR = `
	vec2 gp = vGround.xz;
	vec2 gdx = dFdx( gp );
	vec2 gdy = dFdy( gp );
	// m of ground under one pixel: leaves keep their outlines near the eye and melt into a share of the colour far off
	float gFoot = max( length( gdx ), length( gdy ) );
	vec4 gBroad = texture2D( uGroundNoise, gp / 173.0 );
	vec4 gMid = texture2D( uGroundNoise, gp.yx / 37.0 + 0.31 );
	vec4 gFine = texture2D( uGroundNoise, gp / 4.1 + 0.67 );
	vec2 gSunAz = normalize( uGroundSun.xz );

	// leaf litter: the tile twice, at two sizes and turned; a patch of floor takes one of them, and where two patches meet the leaf that lies on top
	vec2 gq = mat2( 0.788, 0.616, - 0.616, 0.788 ) * gp;
	vec3 gLitA = texture2D( uLitter, gp / ${TILE.litter.toFixed(1)} ).rgb;
	vec3 gLitB = texture2D( uLitter, gq / ${(TILE.litter * 1.27).toFixed(2)} + 0.37 ).rgb;
	float gPick = smoothstep( - 0.05, 0.05, gMid.r - 0.5 + 0.15 * ( groundLuma( gLitB ) - groundLuma( gLitA ) ) );
	vec3 gLitter = mix( gLitA, gLitB, gPick );
	float gLuma = groundLuma( gLitter );
	float gLeaf = clamp( ( sqrt( gLuma ) - 0.14 ) / 0.42, 0.0, 1.0 );
	// the palest leaves are gold and not cream once the sun is on them
	gLitter = max( mix( vec3( gLuma ), gLitter, 0.96 + 0.5 * smoothstep( 0.15, 0.5, gLuma ) ), 0.0 ) * vec3( 1.04, 1.02, 0.94 );
	// the top leaves catch the light and the ones under them lie in their shade: few leaves of the floor are a middle brown
	gLitter *= mix( ${LITTER_PATCH.depth[0].toFixed(2)}, ${LITTER_PATCH.depth[1].toFixed(2)}, smoothstep( 0.06, 0.3, gLuma ) );
	// drifts: lighter and darker over metres, gold where the leaves fell last, brown where they have lain wet
	gLitter *= mix( 0.66, 1.22, 0.6 * gBroad.r + 0.4 * gMid.g );
	gLitter = mix( gLitter, gLitter * vec3( 1.16, 1.06, 0.66 ), 0.8 * smoothstep( 0.4, 0.72, gBroad.g ) );
	gLitter = mix( gLitter, gLitter * vec3( 0.78, 0.68, 0.6 ), 0.6 * smoothstep( 0.56, 0.86, gBroad.b ) );
	// the floor in patches of a few m: leaves lying wet and dark, thin places where the mould shows, moss, and gold where they fell last
	vec4 gPatch = texture2D( uGroundNoise, gp / 23.0 + 0.53 );
	float gDamp = smoothstep( 0.56, 0.7, gPatch.r + 0.2 * ( gFine.b - 0.5 ) );
	gLitter = mix( gLitter, gLitter * vec3( 0.46, 0.38, 0.32 ), ${LITTER_PATCH.damp.toFixed(2)} * gDamp );
	gLitter = mix( gLitter, gLitter * vec3( 1.12, 1.06, 0.82 ), 0.6 * smoothstep( 0.6, 0.74, gPatch.g ) * ( 1.0 - gDamp ) );
	// and in patches of a pace or two: lighter and darker, redder and yellower, so the tile is not read as one print across the frame
	vec4 gPace = texture2D( uGroundNoise, gp / 7.3 + 0.19 );
	gLitter *= mix( 0.72, 1.12, smoothstep( 0.25, 0.75, gPace.r + 0.3 * ( gFine.a - 0.5 ) ) );
	gLitter = mix( gLitter, gLitter * vec3( 1.06, 0.88, 0.74 ), 0.55 * smoothstep( 0.5, 0.78, gPace.g ) );
	float gBare = smoothstep( 0.62, 0.76, gPatch.b + 0.25 * ( gFine.g - 0.5 ) );
	float gMossy = smoothstep( 0.68, 0.78, gPatch.a + 0.3 * ( gFine.r - 0.5 ) ) * ( 1.0 - gBare );
	float gHeap = clamp( vSplatB.w * ( 0.55 + 0.9 * gFine.r ), 0.0, 1.0 );
	gLitter = mix( gLitter, gLitter * 1.2 + vec3( 0.03, 0.02, 0.006 ), gHeap );

	// the brook: how far the pixel is from its middle, the line the wet reaches frayed
	float gAcross = abs( vGround.x - uGroundBrook ) + 0.45 * ( gMid.g - 0.5 ) + 0.16 * ( gFine.b - 0.5 );
	float gWet = 1.0 - smoothstep( ${WATER_EDGE.wet[0].toFixed(2)}, ${WATER_EDGE.wet[1].toFixed(2)}, gAcross );
	float gStony = 1.0 - smoothstep( ${WATER_EDGE.cobble[0].toFixed(2)}, ${WATER_EDGE.cobble[1].toFixed(2)}, gAcross );
	float gScoured = 1.0 - smoothstep( ${WATER_EDGE.soil[0].toFixed(2)}, ${WATER_EDGE.soil[1].toFixed(2)}, gAcross );

	// what the leaves lie on
	vec3 gLoam = texture2D( uDirt, vTrail / ${TILE.dirt.toFixed(1)} + vec2( 0.0, 0.5 ) ).rgb;
	// on a steep bank the dirt is laid on its face and not stretched down it; damp, so darker
	vec2 gb = vec2( vTrail.x, vGround.y * 1.3 - vTrail.y * 0.6 ) / ${TILE.dirt.toFixed(1)};
	vec2 gbx = dFdx( gb );
	vec2 gby = dFdy( gb );
	if ( vBank > 0.02 ) gLoam = mix( gLoam, textureGrad( uDirt, gb, gbx, gby ).rgb * 0.8, vBank );
	gLoam *= mix( 0.7, 1.06, gMid.b ) * mix( 0.9, 1.06, gBroad.a );
	// tyres grind the leaves on the riding line to a pale dust, which also evens the dirt out
	float gDust = vSplatA.z / max( vSplatA.y + vSplatA.z, 0.001 );
	gLoam = mix( gLoam, vec3( ${DUST.map((v) => v.toFixed(3)).join(', ')} ) * ( 0.85 + 0.3 * gFine.g ), clamp( gDust * ( 0.8 + 1.2 * gFine.b ), 0.0, 1.0 ) );
	// by the water the soil is black with wet
	gLoam *= mix( 1.0, 0.4, gWet );
	// the cut uphill of the tread is soil the spade left: damp, and with the stones of the hill in it
	float gCut = vSplatA.y * smoothstep( ${CUT_BANK[0].toFixed(2)}, ${CUT_BANK[1].toFixed(2)}, - vTrail.y ) * ( 1.0 - smoothstep( ${CUT_BANK[2].toFixed(2)}, ${CUT_BANK[3].toFixed(2)}, - vTrail.y ) );
	vec3 gCobble = vec3( 0.0 );
	float gStone = 0.0;
	if ( gCut > 0.004 || gScoured > 0.004 ) {
		gCobble = textureGrad( uCobble, gp / ${TILE.cobble.toFixed(1)}, gdx / ${TILE.cobble.toFixed(1)}, gdy / ${TILE.cobble.toFixed(1)} ).rgb;
		gStone = groundLuma( gCobble );
	}
	if ( gCut > 0.004 ) {
		gLoam *= mix( 1.0, 0.74, gCut );
		gLoam = mix( gLoam, gCobble * vec3( 0.62, 0.55, 0.45 ), gCut * smoothstep( 0.09, 0.14, gStone ) * smoothstep( 0.5, 0.62, 0.6 * gFine.g + 0.4 * gMid.r ) );
	}
	vec3 gBase = gLoam * ( vSplatA.y + vSplatA.z );
	if ( vSplatA.w > 0.004 ) {
		// cushions at two sizes, so a bank of moss is not one flat green
		vec3 gMoss = textureGrad( uMoss, gp / ${TILE.moss.toFixed(1)}, gdx / ${TILE.moss.toFixed(1)}, gdy / ${TILE.moss.toFixed(1)} ).rgb;
		gMoss *= mix( 0.6, 1.25, gMid.g ) * mix( 0.8, 1.15, gFine.r );
		gMoss = mix( gMoss, gMoss * vec3( 1.25, 1.1, 0.6 ), 0.5 * smoothstep( 0.5, 0.8, gFine.a ) );
		// it is no lawn: leaf mould shows between the cushions, and in bare places a few steps across
		gMoss = mix( gMoss, gLoam * 0.75, 0.85 * max( smoothstep( 0.5, 0.66, 0.55 * gFine.g + 0.45 * gMid.r ), smoothstep( 0.46, 0.58, gMid.b ) ) );
		gBase += vSplatA.w * gMoss;
	}
	float gJoint = 0.0;
	if ( vSplatB.x > 0.004 ) {
		// bedrock lies in beds: the tile stretched along them
		vec2 gr = vec2( dot( gp, vec2( 0.94, 0.34 ) ), dot( gp, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec2 grx = vec2( dot( gdx, vec2( 0.94, 0.34 ) ), dot( gdx, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec2 gry = vec2( dot( gdy, vec2( 0.94, 0.34 ) ), dot( gdy, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec3 gRock = textureGrad( uRock, gr, grx, gry ).rgb;
		// a rock face on the bank shows its beds level and is not stretched down it
		if ( vBank > 0.02 ) gRock = mix( gRock, textureGrad( uRock, gb * 1.43, gbx * 1.43, gby * 1.43 ).rgb * 0.85, vBank );
		vec4 gSpot = texture2D( uGroundNoise, gp / 0.93 + 0.21 );
		// weathered: darker than fresh stone, darker again in the hollows where the damp stays, and stained down the fall of the slab where water runs
		gRock *= mix( 0.36, 0.84, gMid.a ) * mix( 0.72, 1.08, gFine.g ) * vec3( ${ROCK_FACE.tint.map((v) => v.toFixed(2)).join(', ')} );
		float gSeep = smoothstep( 0.5, 0.72, texture2D( uGroundNoise, vec2( vTrail.x / 2.6, vTrail.y / 11.0 ) + 0.13 ).g + 0.25 * ( gFine.b - 0.5 ) );
		gRock *= 1.0 - 0.45 * gSeep;
		// the joints of the bedrock: cracks along the beds and across them, a few cm wide, that wander and break off
		vec2 gj = vec2( dot( gp, vec2( 0.94, 0.34 ) ), dot( gp, vec2( - 0.34, 0.94 ) ) );
		float gJa = abs( fract( gj.y / ${ROCK_FACE.joints[0].toFixed(2)} + 0.4 * gMid.r + 0.06 * gFine.g ) - 0.5 ) * ${ROCK_FACE.joints[0].toFixed(2)};
		float gJb = abs( fract( gj.x / ${ROCK_FACE.joints[1].toFixed(2)} + 0.5 * gMid.g + 0.08 * gFine.b ) - 0.5 ) * ${ROCK_FACE.joints[1].toFixed(2)};
		float gJw = mix( 0.012, 0.05, gSpot.r );
		float gJs = gJw / ( gJw + gFoot );
		float gOpenA = smoothstep( 0.32, 0.42, gMid.b + 0.2 * ( gFine.a - 0.5 ) );
		float gOpenB = smoothstep( 0.45, 0.55, gFine.r + 0.3 * ( gMid.a - 0.5 ) );
		gJoint = max( ( 1.0 - smoothstep( gJw, gJw + 0.01 + gFoot, gJa ) ) * gOpenA, ( 1.0 - smoothstep( gJw * 0.7, gJw * 0.7 + 0.01 + gFoot, gJb ) ) * gOpenB ) * gJs;
		float gNear = max( ( 1.0 - smoothstep( 0.0, 0.16, gJa ) ) * gOpenA, ( 1.0 - smoothstep( 0.0, 0.12, gJb ) ) * gOpenB );
		// moss holds in the hollows and along the joints, and lichen greys the dry crowns in rosettes, with a few black crusts
		gRock = mix( gRock, vec3( 0.1, 0.13, 0.045 ) * mix( 0.7, 1.3, gFine.r ), 0.75 * max( 1.0 - smoothstep( 0.2, 0.42, gMid.a + 0.25 * ( gFine.b - 0.5 ) ), 0.8 * gNear * smoothstep( 0.45, 0.6, gSpot.b ) ) );
		gRock = mix( gRock, gRock * vec3( 0.88, 1.02, 0.76 ), 0.6 * smoothstep( 0.4, 0.75, gMid.r ) );
		float gLichen = smoothstep( 0.66, 0.74, gSpot.g + 0.25 * ( gFine.a - 0.5 ) ) * ( 1.0 - gSeep );
		gRock = mix( gRock, vec3( ${ROCK_FACE.lichen.map((v) => v.toFixed(2)).join(', ')} ) * mix( 0.8, 1.15, gFine.a ), 0.6 * gLichen );
		gRock *= 1.0 - 0.45 * smoothstep( 0.74, 0.79, gSpot.a ) * ( 1.0 - gLichen );
		// the tyres have worn a line down the slab, rubbed dark with the dirt they bring
		gRock = mix( gRock, vec3( ${DUST.map((v) => (v * 0.55).toFixed(3)).join(', ')} ), 0.55 * ( 1.0 - smoothstep( 0.05, 0.32, abs( vTrail.y ) + 0.08 * ( gFine.r - 0.5 ) ) ) * ( 1.0 - vBank ) );
		// soil, leaf mould and a leaf or two down in the joints
		vec3 gFill = mix( vec3( 0.05, 0.035, 0.02 ), gLitter * 0.55, smoothstep( 0.45, 0.7, gSpot.b ) );
		gRock = mix( gRock, gFill, gJoint );
		gJoint = gNear;
		gBase += vSplatB.x * gRock;
	}
	if ( vSplatB.z > 0.004 ) {
		// mown grass at two sizes, so it neither repeats nor smears into streaks far off
		vec3 gGrass = textureGrad( uGrass, gp / ${TILE.grass.toFixed(1)}, gdx / ${TILE.grass.toFixed(1)}, gdy / ${TILE.grass.toFixed(1)} ).rgb;
		float gBlade = groundLuma( gGrass );
		// the big size only where the small one would repeat: close to the eye it would blur the blades
		gGrass = mix( gGrass, textureGrad( uGrass, gq / ${(TILE.grass * 3.1).toFixed(2)}, gdx / ${(TILE.grass * 3.1).toFixed(2)}, gdy / ${(TILE.grass * 3.1).toFixed(2)} ).rgb, mix( 0.12, 0.45, smoothstep( 0.006, 0.05, gFoot ) ) );
		gGrass *= mix( 0.74, 1.22, gMid.g ) * mix( 0.84, 1.16, gFine.b );
		// swaths: the mower went up and down the field, and each pass lies the other way to the light
		vec2 gMow = vec2( ${Math.cos(FIELD.lie).toFixed(3)}, ${Math.sin(FIELD.lie).toFixed(3)} );
		float gPass = dot( gp, gMow ) / ${FIELD.swath.toFixed(1)} + 0.25 * ( gBroad.r - 0.5 );
		float gSwath = sin( 3.1416 * gPass );
		float gNear = 1.0 - smoothstep( 0.25, 1.4, gFoot );
		float gWay = sign( gSwath ) * smoothstep( 0.0, 0.5, abs( gSwath ) ) * gNear;
		gGrass *= ( 1.0 + ${FIELD.shade.toFixed(2)} * gWay ) * mix( vec3( 1.0 ), vec3( 1.04, 1.02, 0.9 ), 0.5 + 0.5 * gWay );
		// October, after the last cut: the stubble gone to straw, green coming back under it in rounds and in the wheel tracks
		gGrass = mix( gGrass, vec3( groundLuma( gGrass ) ) * vec3( 1.3, 1.1, 0.6 ), ${FIELD.straw.toFixed(2)} );
		gGrass = mix( gGrass, gGrass * vec3( 1.45, 1.2, 0.74 ), 0.85 * smoothstep( 0.3, 0.66, gBroad.b + 0.3 * ( gMid.a - 0.5 ) ) );
		gGrass *= mix( 0.72, 1.08, smoothstep( 0.3, 0.7, gFine.g ) );
		float gTrack = exp( - pow( ( abs( fract( gPass ) - 0.5 ) - 0.31 ) / 0.035, 2.0 ) );
		gGrass = mix( gGrass, gGrass * vec3( 0.7, 0.86, 0.6 ), 0.7 * max( smoothstep( 0.6, 0.76, gMid.r + 0.2 * ( gFine.a - 0.5 ) ), gTrack * gNear ) );
		// the stubble stands in the rows the cutter bar left, pale stalks over their shadows, close up
		float gRow = sin( 6.2832 * dot( gp, vec2( - gMow.y, gMow.x ) ) / ${FIELD.rows.toFixed(2)} + 2.0 * gFine.r );
		gGrass *= 1.0 + 0.16 * gRow * ( 1.0 - smoothstep( 0.004, 0.02, gFoot ) );
		// the raked rows of hay lay along the passes and left a paler strip
		gGrass = mix( gGrass, gGrass * vec3( 1.18, 1.12, 0.9 ), 0.5 * exp( - pow( ( fract( gPass * 0.5 ) - 0.5 ) / 0.07, 2.0 ) ) );
		// away from the path the hay was left standing: dry, pale and uneven with seed heads, and darker in its hollows
		float gTall = smoothstep( ${FIELD.edge[0].toFixed(1)}, ${FIELD.edge[1].toFixed(1)}, abs( vTrail.y ) + 9.0 * ( gBroad.a - 0.5 ) + 2.0 * ( gMid.b - 0.5 ) );
		vec3 gHay = mix( vec3( 0.3, 0.24, 0.12 ), vec3( 0.22, 0.15, 0.08 ), smoothstep( 0.55, 0.8, gMid.r ) ) * mix( 0.6, 1.25, 0.6 * gFine.g + 0.4 * gMid.a ) * clamp( 0.45 + 5.5 * gBlade, 0.5, 2.2 );
		gHay = mix( gHay, vec3( 0.42, 0.36, 0.22 ), 0.5 * smoothstep( 0.62, 0.7, texture2D( uGroundNoise, gp / 0.37 ).b ) );
		gGrass = mix( gGrass, gHay, 0.85 * gTall );
		// the worn line: a tyre's width trodden to grey soil, ragged where the stubble leans over it, and the grass flattened a pace either side
		float gFieldPath = smoothstep( ${FIELD.from[0].toFixed(1)}, ${FIELD.from[1].toFixed(1)}, vTrail.x );
		float gAside = abs( vTrail.y ) + 0.14 * ( gFine.r - 0.5 ) + 0.22 * ( gMid.b - 0.5 );
		float gWorn = 1.0 - smoothstep( ${FIELD.path[1].toFixed(2)}, ${FIELD.path[2].toFixed(2)}, gAside );
		gGrass = mix( gGrass, gGrass * vec3( 0.8, 0.86, 0.72 ), 0.55 * gWorn * smoothstep( 0.5, 0.9, vSplatB.z + vSplatA.y ) );
		float gTrod = 0.85 * ( 1.0 - smoothstep( ${FIELD.path[0].toFixed(2)}, ${FIELD.path[1].toFixed(2)}, gAside ) ) * ( 1.0 - 0.75 * smoothstep( 0.5, 0.7, gFine.a + 0.5 * ( gMid.g - 0.5 ) ) );
		vec3 gSoil = vec3( groundLuma( gLoam ) ) * vec3( ${FIELD.soil.map((v) => v.toFixed(2)).join(', ')} ) * mix( 0.8, 1.1, gFine.g );
		gGrass = mix( gGrass, gSoil, gTrod * smoothstep( 0.5, 0.9, vSplatB.z + vSplatA.y ) );
		// in the field the tread is the worn line and not a strip of forest loam
		gBase = mix( gBase + vSplatB.z * gGrass, gBase - gLoam * ( vSplatA.y + vSplatA.z ) + ( vSplatA.y + vSplatA.z + vSplatB.z ) * gGrass, gFieldPath );
	}
	float gLeafy = vSplatA.x + vSplatB.y;
	// under a full cover of leaves there is soil
	gBase = mix( gLoam, gBase / max( 1.0 - gLeafy, 0.001 ), smoothstep( 0.0, 0.08, 1.0 - gLeafy ) );
	// how much of what is not leaves is rock or moss
	float gRocky = clamp( ( vSplatB.x + vSplatA.w ) / max( 1.0 - gLeafy, 0.05 ), 0.0, 1.0 );
	if ( gScoured > 0.004 ) {
		// the brook has washed its banks: dark soil with stones in it, then cobbles and gravel down to the water and under it
		// gravel between the stones: the same tile a third the size
		vec3 gGravel = textureGrad( uCobble, gq / ${(TILE.cobble * 0.37).toFixed(2)}, gdx / ${(TILE.cobble * 0.37).toFixed(2)}, gdy / ${(TILE.cobble * 0.37).toFixed(2)} ).rgb;
		gCobble = mix( gGravel * 0.9, gCobble * 1.05, smoothstep( 0.3, 0.6, gFine.r + 2.0 * ( gStone - 0.07 ) ) ) * mix( 0.6, 1.15, gMid.b );
		// up the bank the stones are few and big, and stand out of the soil in ones and twos
		vec3 gBig = textureGrad( uCobble, gq / ${(TILE.cobble * 2.6).toFixed(2)} + 0.43, gdx / ${(TILE.cobble * 2.6).toFixed(2)}, gdy / ${(TILE.cobble * 2.6).toFixed(2)} ).rgb;
		float gOut = max( gStony, smoothstep( 0.06, 0.1, groundLuma( gBig ) ) * smoothstep( 0.45, 0.58, 0.5 * gFine.g + 0.5 * gMid.r ) );
		gCobble = mix( gBig * mix( 0.75, 1.15, gMid.b ), gCobble, gStony );
		// the cut of the bank: the black mould of the floor at its top, brown till with grit under it, dark with wet toward the water
		float gHigh = smoothstep( ${WATER_EDGE.cobble[1].toFixed(2)}, ${WATER_EDGE.soil[0].toFixed(2)}, gAcross + 0.2 * ( gFine.g - 0.5 ) );
		vec3 gTill = mix( vec3( 0.1, 0.07, 0.045 ), vec3( 0.04, 0.028, 0.018 ), gHigh ) * ( 0.6 + 4.0 * groundLuma( gGravel ) ) * mix( 0.6, 1.2, gMid.b ) * mix( 1.0, 0.55, gWet );
		// roots the water has bared run along the bank under its top, in and out of the soil
		float gRun = abs( fract( vGround.y * 2.7 + 1.1 * gMid.g + 0.35 * gFine.r ) - 0.5 ) / 2.7;
		float gRoot = ( 1.0 - smoothstep( 0.01, 0.022 + gFoot, gRun ) ) * smoothstep( 0.38, 0.5, gFine.b ) * smoothstep( 0.8, 1.2, gAcross ) * ( 1.0 - gHigh * 0.5 );
		gTill = mix( gTill, vec3( 0.12, 0.085, 0.06 ) * ( 0.8 + 0.5 * gFine.a ), gRoot );
		// moss keeps to the stones just clear of the water
		gCobble = mix( gCobble, vec3( 0.085, 0.12, 0.04 ) * mix( 0.6, 1.3, gFine.a ), 0.6 * smoothstep( 0.5, 0.68, gMid.a ) * gWet * ( 1.0 - gWet ) * 4.0 * smoothstep( 0.06, 0.14, gStone ) );
		// wet stones are dark, with a pale line of dried silt where the water stood a little higher
		float gLine = exp( - pow( ( gWet - 0.35 ) / 0.12, 2.0 ) ) * smoothstep( 0.4, 0.6, gFine.g );
		gCobble *= mix( 1.0, 0.5, gWet );
		gBase = mix( gBase, mix( gTill, gCobble, gOut ), gScoured );
		gBase = mix( gBase, gBase * 1.25 + vec3( 0.03, 0.028, 0.02 ), 0.6 * gLine * gScoured );
		gRocky = mix( gRocky, 1.0, gScoured );
	}
	vec3 gFloor = gLitter;
	if ( vSplatB.y > 0.004 ) {
		// needles lie in a mat, dark where they stay damp and paler where they have dried
		vec3 gDuff = textureGrad( uDuff, gp / ${TILE.duff.toFixed(1)}, gdx / ${TILE.duff.toFixed(1)}, gdy / ${TILE.duff.toFixed(1)} ).rgb * mix( 0.18, 0.8, 0.55 * gMid.b + 0.45 * gFine.g ) * mix( 0.66, 1.05, gBroad.r );
		// old needles are grey-brown, not rust
		gDuff = mix( vec3( groundLuma( gDuff ) ), gDuff, 0.62 ) * vec3( 0.96, 1.0, 1.06 );
		gDuff *= mix( 1.0, 0.5, gWet );
		// bright leaves have blown in on the needles and lie in drifts
		float gBlown = smoothstep( 0.44, 0.62, gLeaf + 0.6 * ( gMid.a - 0.5 ) + 0.3 * ( gBroad.g - 0.5 ) ) * ( 1.0 - 0.5 * smoothstep( 0.02, 0.12, gFoot ) );
		gFloor = mix( gLitter, mix( gDuff, gLitter, gBlown ), vSplatB.y / max( gLeafy, 0.001 ) );
	}

	// in the litter's own thin places and mossy hollows the mould and the moss show between the leaves
	float gLitterOnly = vSplatA.x * ( 1.0 - gScoured );
	if ( gMossy * gLitterOnly > 0.004 ) {
		vec3 gCushion = textureGrad( uMoss, gp / ${TILE.moss.toFixed(1)}, gdx / ${TILE.moss.toFixed(1)}, gdy / ${TILE.moss.toFixed(1)} ).rgb * mix( 0.55, 1.1, gFine.g );
		gBase = mix( gBase, gCushion, gMossy * gLitterOnly );
	}
	gBase = mix( gBase, gBase * vec3( 0.62, 0.58, 0.55 ), gBare * gLitterOnly );
	// leaves over the rest: a share of cover is that share of leaves, the top ones first, each with its own outline
	// the share of leaves a vertex states is frayed by noise, so a patch does not take the shape of the mesh
	float gShare = clamp( gLeafy + 1.5 * gLeafy * ( 1.0 - gLeafy ) * ( 0.6 * ( gMid.a - 0.5 ) + 0.6 * ( gFine.r - 0.5 ) ), 0.0, 1.0 );
	gShare *= 1.0 - gLitterOnly * ( ${LITTER_PATCH.bare.toFixed(2)} * gBare + 0.4 * gMossy );
	// on rock the leaves lie in drifts or not at all: a thin scatter cut from the carpet reads as leaves printed on the stone
	gShare = mix( gShare, smoothstep( 0.46, 0.7, gShare ), gRocky );
	// leaves do not lie on a bank as steep as the cut uphill of the tread: it shows its soil
	// the washed bank keeps its leaves only in drifts, caught in its hollows and on its top, and none in the wet
	float gDrift = smoothstep( 0.55, 0.72, gMid.r + 0.35 * ( gFine.g - 0.5 ) + 0.4 * ( smoothstep( ${WATER_EDGE.cobble[1].toFixed(2)}, ${WATER_EDGE.soil[1].toFixed(2)}, gAcross ) - 0.5 ) ) * ( 1.0 - gWet );
	float gCover = gShare * ( 1.0 - 0.94 * vBank ) * ( 1.0 - gScoured * ( 1.0 - gDrift ) ) * mix( ${SWEPT[0].toFixed(2)}, 1.0, smoothstep( ${SWEPT[1].toFixed(2)}, ${SWEPT[2].toFixed(2)}, abs( vTrail.y ) ) );
	float gEdge = clamp( 0.07 + 5.0 * gFoot, 0.07, 0.5 );
	float gTop = mix( gEdge, 1.0 - gEdge, clamp( gLeaf + 0.3 * ( gFine.a - 0.5 ), 0.0, 1.0 ) );
	float gMask = smoothstep( 1.0 - gCover - gEdge, 1.0 - gCover + gEdge, gTop );
	// a leaf on bare ground lies a little clear of it
	float gUnder = smoothstep( 1.0 - gCover - gEdge - 0.16, 1.0 - gCover + gEdge, gTop ) - gMask;
	vec3 gColour = mix( gBase * ( 1.0 - 0.45 * gUnder ), gFloor, gMask );
	if ( gRocky > 0.2 ) {
		// single leaves on the bare rock, more of them toward a drift and in the wet
		float gCast;
		// few on the washed bank of the brook, whose soil and roots show: a scatter there reads as stickers on a cushion
		float gThin = ( 0.05 + 0.5 * gLeafy + 0.25 * gWet + 0.5 * gJoint ) * smoothstep( 0.2, 0.6, gRocky ) * ( 1.0 - vBank ) * ( 0.5 + gMid.b ) * ( 1.0 - 0.75 * gScoured * ( 1.0 - gWet ) );
		vec4 gOne = trailLooseLeaf( uGroundNoise, uGroundAtlas, gp, gdx, gdy, gThin, gSunAz, gCast );
		gColour = mix( gColour * ( 1.0 - 0.5 * gCast * ( 1.0 - gMask ) ), gOne.rgb, gOne.a * ( 1.0 - gMask ) );
		// too far to tell one from another, they are a warm cast on the stone
		gColour = mix( gColour, vec3( 0.42, 0.27, 0.08 ), 0.16 * gThin * smoothstep( ${LOOSE.gone[0].toFixed(3)}, ${LOOSE.gone[1].toFixed(3)}, gFoot ) * ( 1.0 - gMask ) );
	}
	// the floor is not flat: hummocks a pace across lean to the low sun or away from it, and it does not reach down between the leaves
	vec2 gTilt = ${RELIEF.fine.toFixed(2)} * ( gFine.rg - 0.5 ) + ${RELIEF.mid.toFixed(2)} * ( gMid.ba - 0.5 );
	float gSmooth = clamp( vSplatA.y + vSplatA.z + vSplatB.x * ( 1.0 - gMask ), 0.0, 1.0 );
	float gCatch = 1.0 - dot( gTilt, gSunAz ) * mix( 1.0, 0.35, gSmooth ) * length( uGroundSun.xz ) / max( uGroundSun.y, 0.1 );
	gCatch *= mix( 1.0, mix( ${RELIEF.leaf[0].toFixed(2)}, ${RELIEF.leaf[1].toFixed(2)}, gLeaf ), gMask );
	gCatch = clamp( gCatch, ${RELIEF.least.toFixed(2)}, ${RELIEF.most.toFixed(2)} );
	diffuseColor.rgb = gColour * ( 1.0 - trailContactAt( vGround ) );
`;

// after the lights: the direct sun on the floor takes the relief worked out with the colour
const FRAGMENT_SUN = `
	reflectedLight.directDiffuse *= gCatch;
`;

function groundMaterial(env, contact) {
  const { textures, atmosphere } = env;
  const material = new MeshLambertMaterial({ color: 0xffffff });
  material.name = 'trail-ground';
  const uniforms = {
    uLitter: { value: textures.litter },
    uDirt: { value: textures.dirt },
    uRock: { value: textures.rock },
    uMoss: { value: textures.moss },
    uDuff: { value: textures.duff },
    uGrass: { value: textures.grass },
    uCobble: { value: textures.cobble },
    uGroundAtlas: { value: textures.atlas },
    uGroundNoise: { value: textures.noise },
    uGroundSun: { value: sunOf(env) },
    uGroundBrook: { value: env.course.position(BROOK.s)[0] },
    ...contact.uniforms,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}${contact.glsl}${LOOSE_LEAVES}`)
      .replace('#include <map_fragment>', FRAGMENT_COLOUR)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FRAGMENT_SUN}`);
  };
  material.customProgramCacheKey = () => 'trail-ground';
  // fog, grade and the canopy shade over the sun come with the hook of the atmosphere
  if (atmosphere) atmosphere.attach(material);
  return material;
}

const materials = new WeakMap();
// The splat material of a scenery, made once: the features draw what is ground on them with it.
export function groundMaterialOf(env) {
  let material = materials.get(env);
  if (!material) materials.set(env, (material = groundMaterial(env, contactOf(env))));
  return material;
}

// The vertex attributes the splat material reads beside position and normal. trail: s and d per vertex; weight: WEIGHTS.length per vertex, 0 to 1;
// bank: how much of a steep bank a vertex is, 0 to 1 per vertex, or nothing where there is none.
export function splatAttributes(geometry, trail, weight, bank = null) {
  const nw = WEIGHTS.length;
  const count = trail.length / 2;
  const a = new Uint8Array(count * 4);
  const b = new Uint8Array(count * 4);
  for (let v = 0; v < count; v++) {
    for (let j = 0; j < 4; j++) {
      a[v * 4 + j] = Math.round(255 * clamp(weight[v * nw + j], 0, 1));
      b[v * 4 + j] = Math.round(255 * clamp(weight[v * nw + 4 + j], 0, 1));
    }
  }
  geometry.setAttribute('aTrail', new BufferAttribute(trail, 2));
  geometry.setAttribute('aSplatA', new BufferAttribute(a, 4, true));
  geometry.setAttribute('aSplatB', new BufferAttribute(b, 4, true));
  const steep = new Uint8Array(count);
  if (bank) for (let v = 0; v < count; v++) steep[v] = Math.round(255 * clamp(bank[v], 0, 1));
  geometry.setAttribute('aBank', new BufferAttribute(steep, 1, true));
  return geometry;
}

// ---------------------------------------------------------------- the layer

const EDGE = INNER.length - 1;
const MID = EDGE + OUTER.length;

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createGround(env) {
  const { course } = env;
  const group = new Group();
  group.name = 'trail-ground';
  const contact = contactOf(env);
  const material = groundMaterialOf(env);
  const chunks = new Array(CHUNKS).fill(null);
  const forward = new Vector3();
  const kept = [0, 0]; // first and last chunk shown, filled each frame
  let far = 125;
  let shown = 0;
  let triangles = 0;

  function chunk(k) {
    const data = buildGroundChunk(course, k);
    const { rows, cols } = data;
    const trail = new Float32Array(rows * cols * 2);
    const bank = new Float32Array(rows * cols);
    const p = data.position;
    // the slope from vertex v to the next one in its row, as a rise over a run
    const slope = (v) => Math.abs(p[v * 3 + 4] - p[v * 3 + 1]) / Math.hypot(p[v * 3 + 3] - p[v * 3], p[v * 3 + 5] - p[v * 3 + 2]);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const m = Math.abs(c - MID);
        const v = r * cols + c;
        trail[v * 2] = data.s[r];
        // beyond the 4 m edge the columns run along world Z: far enough from the tread that the distance alone matters
        trail[v * 2 + 1] = Math.sign(c - MID) * (m > EDGE ? INNER[EDGE] + OUTER[m - EDGE - 1] : INNER[m]);
        // a bank is steep across the trail; taken from the row alone, so both chunks that share a row agree
        const steep = Math.max(c > 0 ? slope(v - 1) : 0, c < cols - 1 ? slope(v) : 0);
        bank[v] = 1 - smoothstep(BANK[0], BANK[1], 1 / Math.hypot(steep, 1));
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(data.position, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normal, 3));
    splatAttributes(geometry, trail, data.weight, bank);
    geometry.setIndex(new BufferAttribute(data.index, 1));
    const b = data.box;
    const centre = new Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
    geometry.boundingSphere = new Sphere(centre, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2);
    const mesh = new Mesh(geometry, material);
    mesh.name = `trail-ground-${k}`;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.userData.triangles = data.index.length / 3;
    chunks[k] = mesh;
    group.add(mesh);
  }

  return {
    group,
    // One chunk a step, a few ms each.
    prepare: function* () {
      for (let k = 0; k < CHUNKS; k++) {
        if (!chunks[k]) chunk(k);
        yield (k + 1) / CHUNKS;
      }
    },
    update(dtScene, pose, camera) {
      contact.update(pose, group);
      // the chunks kept reach `far` the way the camera looks: ahead in the chase, back up the trail when it looks back
      let look = 1;
      if (camera && camera.getWorldDirection) {
        camera.getWorldDirection(forward);
        look = clamp(forward.x * Math.cos(pose.heading) - forward.z * Math.sin(pose.heading), -1, 1);
      }
      chunksKept(course, pose.sRef, far, look, kept);
      const first = kept[0];
      const last = kept[1];
      shown = 0;
      triangles = 0;
      for (let k = 0; k < CHUNKS; k++) {
        const mesh = chunks[k];
        if (!mesh) continue;
        mesh.visible = k >= first && k <= last;
        if (!mesh.visible) continue;
        shown++;
        triangles += mesh.userData.triangles;
      }
    },
    // state: the settings of the ladder in tiers.js
    apply(state) {
      if (!state) return;
      if (state.far > 0) far = state.far;
      contact.alone = !(state.shadow > 0) || state.casters === 'none';
    },
    counts: () => ({ calls: shown, triangles }),
    dispose() {
      for (const mesh of chunks) if (mesh) mesh.geometry.dispose();
      chunks.fill(null);
      group.clear();
      material.dispose();
      materials.delete(env);
      shown = 0;
      triangles = 0;
    },
  };
}

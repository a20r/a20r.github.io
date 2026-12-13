// Owner: W5. The ground of the trail: the chunks of the ground data under one splat material, and the shade under the tyres that it shares with the features.

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, Sphere, Vector3, Vector4 } from 'three';
import { WHEEL } from '../spec.js';
import { WHEELBASE } from './course-data.js';
import { buildGroundChunk, chunksKept, CHUNKS, INNER, OUTER, WEIGHTS } from './ground-data.js';
import { TILE } from './textures.js';

// the shade under a tyre: m toward the sun and away from it and across, how dark, m of height over which it goes, m of wheel lift at which it is gone
const CONTACT = { toward: 0.16, away: 0.42, across: 0.13, shade: 0.5, alone: 0.68, reach: 0.22, lift: 0.3 };
const WHEEL_NAMES = ['body:rearWheel', 'body:frontWheel'];
const WHEEL_RADII = [WHEEL.rear.tyreRadius, WHEEL.front.tyreRadius];
const DUST = [0.2, 0.15, 0.085]; // leaf dust on the riding line, linear albedo
const SWEPT = [0.45, 0.03, 0.28]; // share of its leaves the riding line keeps, and m from the centre line over which the rest come back
const BANK = [0.62, 0.84]; // the cosine of the slope across the trail at which a bank is all bare soil, and at which leaves lie on it as anywhere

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

const contacts = new WeakMap();
const SPOT = [0, 0, 0];
const NEAR = [0, 0];

// The two ellipses of shade under the tyres, one object per scenery: the ground and the features draw it and either may move it.
// glsl declares trailContactAt( worldPosition ); uniforms go into the shader that calls it.
export function contactOf(env) {
  let contact = contacts.get(env);
  if (contact) return contact;
  const { course } = env;
  const sun = env.atmosphere && env.atmosphere.uniforms ? env.atmosphere.uniforms.uSunDir.value : new Vector3(0.72, 0.342, 0.604);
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
uniform sampler2D uGroundNoise;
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

	// leaf litter: the tile twice, at two sizes and turned; a patch of floor takes one of them, and where two patches meet the leaf that lies on top
	vec2 gq = mat2( 0.788, 0.616, - 0.616, 0.788 ) * gp;
	vec3 gLitA = texture2D( uLitter, gp / ${TILE.litter.toFixed(1)} ).rgb;
	vec3 gLitB = texture2D( uLitter, gq / ${(TILE.litter * 1.27).toFixed(2)} + 0.37 ).rgb;
	float gPick = smoothstep( - 0.05, 0.05, gMid.r - 0.5 + 0.15 * ( groundLuma( gLitB ) - groundLuma( gLitA ) ) );
	vec3 gLitter = mix( gLitA, gLitB, gPick );
	float gLuma = groundLuma( gLitter );
	float gLeaf = clamp( ( sqrt( gLuma ) - 0.14 ) / 0.42, 0.0, 1.0 );
	// the palest leaves are gold and not cream once the sun is on them
	gLitter = max( mix( vec3( gLuma ), gLitter, 0.94 + 0.5 * smoothstep( 0.15, 0.5, gLuma ) ), 0.0 ) * vec3( 1.04, 1.02, 0.96 );
	// drifts: lighter and darker over metres, gold where the leaves fell last, rust where they have lain wet
	gLitter *= mix( 0.5, 1.14, 0.6 * gBroad.r + 0.4 * gMid.g );
	gLitter = mix( gLitter, gLitter * vec3( 1.18, 1.03, 0.62 ), 0.75 * smoothstep( 0.45, 0.8, gBroad.g ) );
	gLitter = mix( gLitter, gLitter * vec3( 0.7, 0.57, 0.5 ), 0.8 * smoothstep( 0.42, 0.8, gBroad.b ) );
	float gHeap = clamp( vSplatB.w * ( 0.55 + 0.9 * gFine.r ), 0.0, 1.0 );
	gLitter = mix( gLitter, gLitter * 1.2 + vec3( 0.03, 0.02, 0.006 ), gHeap );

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
	vec3 gBase = gLoam * ( vSplatA.y + vSplatA.z );
	if ( vSplatA.w > 0.004 ) {
		gBase += vSplatA.w * textureGrad( uMoss, gp / ${TILE.moss.toFixed(1)}, gdx / ${TILE.moss.toFixed(1)}, gdy / ${TILE.moss.toFixed(1)} ).rgb * mix( 0.75, 1.2, gMid.g );
	}
	if ( vSplatB.x > 0.004 ) {
		// bedrock lies in beds: the tile stretched along them
		vec2 gr = vec2( dot( gp, vec2( 0.94, 0.34 ) ), dot( gp, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec2 grx = vec2( dot( gdx, vec2( 0.94, 0.34 ) ), dot( gdx, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec2 gry = vec2( dot( gdy, vec2( 0.94, 0.34 ) ), dot( gdy, vec2( - 0.34, 0.94 ) ) * 0.4 ) / ${(TILE.rock * 1.4).toFixed(2)};
		vec3 gRock = textureGrad( uRock, gr, grx, gry ).rgb;
		// a rock face on the bank shows its beds level and is not stretched down it
		if ( vBank > 0.02 ) gRock = mix( gRock, textureGrad( uRock, gb * 1.43, gbx * 1.43, gby * 1.43 ).rgb * 0.85, vBank );
		gRock *= mix( 0.5, 1.02, gMid.a ) * mix( 0.8, 1.06, gFine.g ) * vec3( 0.9, 0.87, 0.82 );
		// joints: bedrock is cracked into plates, and soil and needles lie in the cracks
		gRock *= 1.0 - 0.6 * smoothstep( 0.478, 0.5, gFine.a ) * ( 1.0 - smoothstep( 0.5, 0.522, gFine.a ) ) * ( 1.0 - smoothstep( 0.03, 0.09, gFoot ) );
		gRock = mix( gRock, vec3( 0.36, 0.4, 0.3 ) * gRock / 0.26, 0.4 * smoothstep( 0.6, 0.72, gMid.r ) );
		gBase += vSplatB.x * gRock;
	}
	if ( vSplatB.z > 0.004 ) {
		vec3 gGrass = textureGrad( uGrass, gp / ${TILE.grass.toFixed(1)}, gdx / ${TILE.grass.toFixed(1)}, gdy / ${TILE.grass.toFixed(1)} ).rgb * mix( 0.7, 1.2, gMid.g ) * mix( 0.76, 1.16, gFine.b );
		// October grass: duller than a lawn, gone to straw in drifts
		gGrass = mix( vec3( groundLuma( gGrass ) ), gGrass, 0.8 ) * vec3( 1.08, 1.0, 0.86 );
		gGrass = mix( gGrass, gGrass * vec3( 1.5, 1.22, 0.72 ), 0.6 * smoothstep( 0.35, 0.8, gBroad.b ) );
		gBase += vSplatB.z * gGrass;
	}
	float gLeafy = vSplatA.x + vSplatB.y;
	// under a full cover of leaves there is soil
	gBase = mix( gLoam, gBase / max( 1.0 - gLeafy, 0.001 ), smoothstep( 0.0, 0.08, 1.0 - gLeafy ) );
	vec3 gFloor = gLitter;
	if ( vSplatB.y > 0.004 ) {
		// needles lie in drifts, darker where they stay damp
		vec3 gDuff = textureGrad( uDuff, gp / ${TILE.duff.toFixed(1)}, gdx / ${TILE.duff.toFixed(1)}, gdy / ${TILE.duff.toFixed(1)} ).rgb * mix( 0.24, 0.92, 0.55 * gMid.b + 0.45 * gFine.g ) * mix( 0.62, 1.0, gBroad.r );
		// bright leaves have blown in on the needles
		float gBlown = smoothstep( 0.6, 0.76, gLeaf + 0.5 * ( gMid.a - 0.5 ) ) * ( 1.0 - 0.6 * smoothstep( 0.02, 0.12, gFoot ) );
		gFloor = mix( gLitter, mix( gDuff, gLitter, gBlown ), vSplatB.y / max( gLeafy, 0.001 ) );
	}

	// leaves over the rest: a share of cover is that share of leaves, the top ones first, each with its own outline
	// the share of leaves a vertex states is frayed by noise, so a patch does not take the shape of the mesh
	float gShare = clamp( gLeafy + 1.5 * gLeafy * ( 1.0 - gLeafy ) * ( 0.6 * ( gMid.a - 0.5 ) + 0.6 * ( gFine.r - 0.5 ) ), 0.0, 1.0 );
	// leaves do not lie on a bank as steep as the cut uphill of the tread: it shows its soil
	float gCover = gShare * ( 1.0 - 0.94 * vBank ) * mix( ${SWEPT[0].toFixed(2)}, 1.0, smoothstep( ${SWEPT[1].toFixed(2)}, ${SWEPT[2].toFixed(2)}, abs( vTrail.y ) ) );
	float gEdge = clamp( 0.07 + 5.0 * gFoot, 0.07, 0.5 );
	float gTop = mix( gEdge, 1.0 - gEdge, clamp( gLeaf + 0.3 * ( gFine.a - 0.5 ), 0.0, 1.0 ) );
	float gMask = smoothstep( 1.0 - gCover - gEdge, 1.0 - gCover + gEdge, gTop );
	// a leaf on bare ground lies a little clear of it
	float gUnder = smoothstep( 1.0 - gCover - gEdge - 0.16, 1.0 - gCover + gEdge, gTop ) - gMask;
	vec3 gColour = mix( gBase * ( 1.0 - 0.45 * gUnder ), gFloor, gMask );
	diffuseColor.rgb = gColour * ( 1.0 - trailContactAt( vGround ) );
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
    uGroundNoise: { value: textures.noise },
    ...contact.uniforms,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}${contact.glsl}`)
      .replace('#include <map_fragment>', FRAGMENT_COLOUR);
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

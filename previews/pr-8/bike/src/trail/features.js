// Owner: W5. What the tyres ride over and what frames the tread: roots, rocks, the log, the sill, the braking bumps, the bridge and the ledge blocks, on the wheel line exactly where the physics has them.

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, Vector2, Vector3 } from 'three';
import { FEATURES } from './course-data.js';
import { bumpFrames, planks, groundAt, weightsAt, PLANKS, WEIGHTS } from './ground-data.js';
import { contactOf, groundMaterialOf, splatAttributes, sunOf, LOOSE_LEAVES } from './ground.js';
import { lcg } from './rng.js';
import { TILE } from './textures.js';

const [ROOT, , LOG, SILL, RIPPLE] = [0, 1, 2, 3, 4]; // kinds of course.bumps; what is none of these is a rock
const [STONE, WOOD, PLANK] = [0, 1, 2]; // what a vertex is made of: the texture it takes
const EXACT = 0.15; // m to either side of the wheel line where a bump keeps the section the physics rides
const CHORD = 0.002; // m a straight piece of a bump section may cut under the raised cosine
const MAX_SKEW = 0.6; // rad a root lies off square
const GAP = 12; // m of trail without a bump that parts two meshes
const SLICE = 2; // ms of building before prepare() gives way
// m of trail around the bike in which bumps are drawn: behind, and ahead as a share of the tier's far distance within limits; a look back swaps the two
const SHOWN = { behind: 30, ahead: [0.55, 35, 70], along: 0.8, big: 40 };
const SPARE = 70; // m of far distance under which the stones beside the wheel line are left out
const LEAVES = { stone: 0.07, plank: 0.16 };
const FACET = 0.45; // share of a stone's light from the facet under the pixel // how thickly single fallen leaves lie on the level top of a stone and on the deck: rock shows as rock
const SKIRT = 0.2; // m over the ground at which no soil lies on a rock any more
const ROOTS = { reach: [0.55, 1.3], swing: 0.3, girth: [1.8, 0.6], step: 0.1, wave: [0.35, 0.6], branch: [0.3, 0.6], wander: [0.025, 0.8], least: 0.03 }; // m a root runs out to either side, m its end swings along the trail, its thickness toward the tree and away from it, m between its rings, m of a rise and fall out of the soil, m a fork runs, m and m of its wander along the trail, and m of radius it has at least
const LOGS = { reach: 0.95, lie: 0.3 }; // m the log runs out to either side, rad it lies off square
const SILLS = { reach: 0.8 };
// m a rock runs out to either side of the wheel line, how far it may lie off square, how much higher than the wheel line its high and its low side stand, and how much further the high side reaches
const ROCKS = { reach: [0.2, 0.36], lie: 0.45, high: [1.3, 2.1], low: [0.8, 1.2], wide: 1.8 };
const RIPPLES = { reach: [0.3, 0.52] }; // m from the wheel line where a braking bump starts to fall and where it is gone
// stones set in the ground beside the wheel line of a rock garden: per m, m from the centre line, m across, m before and after the garden; and the one or two
// stones a rock of the tread has beside it: m from the centre line, m across
const COBBLES = { each: 1.7, d: [0.24, 1.1], size: [0.07, 0.3], margin: 1.2, mates: [0.35, 0.85], mate: [0.16, 0.42] };
const STRINGER = { d: 0.27, r: 0.1, over: 0.12, sides: 8, each: 1 }; // the two logs under the deck: m from the centre line, radius, m past each end, sides, m per piece
const DECK = { end: 0.03, turn: 0.016 }; // m a plank end is off the line, rad a plank lies off square
// the ledge rocks: low backs of bedrock along the lip of each step, loose ones below a big drop, and whalebacks rising out of the rock slab; none nearer the wheel line than `from`
const BLOCKS = {
  lip: { from: 0.55, to: 3.2, wide: [0.8, 1.45], long: [1.0, 1.9], proud: 0.25, lift: [0.07, 0.2], turn: 0.22, big: 0.2 },
  loose: { count: 7, s: [0.6, 2.8], d: [1.0, 3.2], size: [0.2, 0.5], lift: [0.08, 0.22] },
  side: { d: [1.25, 2.4], wide: [1.0, 1.7], long: [2.2, 3.6], lift: [0.06, 0.14], count: [2, 1] }, // whalebacks: how many uphill and downhill of the slab
  sink: 0.14, // m under the ground the foot of a rock goes at most
};
// a rock is a dome of rings round an uneven outline: m of outline to a side by tier, the sides it has at least and at most, rings from ground to crown by tier
// for a rock of `big` m and over, the share of them a small stone keeps, and how uneven a ring is
const DOME = { seg: { desktop: 0.09, phone: 0.12, low: 0.19 }, sides: [8, 34], rings: { desktop: 8, phone: 7, low: 4 }, big: 0.9, small: 0.45, rough: 0.035 };
const TUBE = { desktop: 6, phone: 5, low: 4 }; // points on the upper arc of a root by tier
// albedo: the palette of the design is the lit picture, about 1.4 times these
const TINTS = {
  bark: 0x4a3c30, worn: 0x8a7660, rootGain: [0.85, 1.12], stain: 0x4b3a2c,
  logBark: 0x62574c, logWorn: 0x8a7c6c, endGrain: 0xa3906f,
  rock: [0x7b7e78, 0x86847a, 0x70746e, 0x7e7a70], rockGain: [0.5, 0.82], rockWorn: 1.12, moss: 0x4f5e33,
  plank: [0xa89c88, 0x7c7970], plankSide: 0.6,
};

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// quads along a raised cosine of height h, so that no chord cuts under it by more than CHORD; even, so one row is the top
const cells = (h) => Math.max(6, 2 * Math.ceil((Math.PI / 4) * Math.sqrt(h / CHORD)));

// ---------------------------------------------------------------- geometry in the making

// The vertices of one mesh in world space: position, normal, colour, and aFeature: two texture coordinates, what the vertex is made of, and how far it stands out of the ground.
function createBatch() {
  const position = [];
  const normal = [];
  const color = [];
  const feature = [];
  const index = [];
  const a = new Vector3();
  const b = new Vector3();
  const n = new Vector3();
  const batch = {
    position, normal, index,
    get count() {
      return position.length / 3;
    },
    // out: how far the point stands out of the ground, 0 at the ground and 1 from where no soil lies on it
    vertex(x, y, z, c, u, v, kind, nx = 0, ny = 1, nz = 0, out = 1) {
      position.push(x, y, z);
      normal.push(nx, ny, nz);
      color.push(c.r, c.g, c.b);
      feature.push(u, v, kind, out);
      return position.length / 3 - 1;
    },
    // Triangles and smooth normals for (rows + 1) by (cols + 1) vertices pushed row by row from `first`: rows toward +s, columns toward +d, so every triangle faces up.
    sheet(first, rows, cols) {
      const at = (r, c) => first + r * (cols + 1) + c;
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          const up = at(Math.max(r - 1, 0), c) * 3;
          const down = at(Math.min(r + 1, rows), c) * 3;
          const left = at(r, Math.max(c - 1, 0)) * 3;
          const right = at(r, Math.min(c + 1, cols)) * 3;
          a.set(position[down] - position[up], position[down + 1] - position[up + 1], position[down + 2] - position[up + 2]);
          b.set(position[right] - position[left], position[right + 1] - position[left + 1], position[right + 2] - position[left + 2]);
          n.crossVectors(b, a);
          if (n.lengthSq() < 1e-16) n.set(0, 1, 0);
          n.normalize();
          const o = at(r, c) * 3;
          normal[o] = n.x;
          normal[o + 1] = n.y;
          normal[o + 2] = n.z;
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = at(r, c);
          const w = at(r + 1, c);
          index.push(v, v + 1, w, w, v + 1, w + 1);
        }
      }
    },
    // A flat face with vertices and a normal of its own. corners: [x, y, z] in order, counter-clockwise seen from outside; c: one colour or one per corner;
    // uv: [u, v] per corner; out: how far each corner stands out of the ground, where soil may lie on the face.
    face(corners, c, uv, kind, out = null) {
      a.set(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1], corners[1][2] - corners[0][2]);
      b.set(corners[2][0] - corners[0][0], corners[2][1] - corners[0][1], corners[2][2] - corners[0][2]);
      n.crossVectors(a, b).normalize();
      const first = batch.count;
      for (let i = 0; i < corners.length; i++) batch.vertex(corners[i][0], corners[i][1], corners[i][2], Array.isArray(c) ? c[i] : c, uv[i][0], uv[i][1], kind, n.x, n.y, n.z, out ? out[i] : 1);
      for (let i = 1; i < corners.length - 1; i++) index.push(first, first + i, first + i + 1);
    },
    // A flat cap: triangles from the middle of `ring` to each of its sides, with the normal given. The ring turns counter-clockwise seen from where the normal points.
    cap(ring, nx, ny, nz, c, kind) {
      const first = batch.count;
      let x = 0;
      let y = 0;
      let z = 0;
      for (const p of ring) {
        x += p[0] / ring.length;
        y += p[1] / ring.length;
        z += p[2] / ring.length;
      }
      batch.vertex(x, y, z, c, 0.5, 0.5, kind, nx, ny, nz);
      for (let i = 0; i < ring.length; i++) batch.vertex(ring[i][0], ring[i][1], ring[i][2], c, 0.5 + 0.1 * Math.cos(i * 2.4), 0.5 + 0.1 * Math.sin(i * 2.4), kind, nx, ny, nz);
      for (let i = 0; i < ring.length; i++) index.push(first, first + 1 + i, first + 1 + ((i + 1) % ring.length));
    },
    // Smooth normals for the vertices from `from` on, out of the triangles from `fromIndex` on, each weighted by its area.
    smooth(from, fromIndex) {
      for (let v = from * 3; v < position.length; v++) normal[v] = 0;
      for (let t = fromIndex; t < index.length; t += 3) {
        const i0 = index[t] * 3;
        const i1 = index[t + 1] * 3;
        const i2 = index[t + 2] * 3;
        a.set(position[i1] - position[i0], position[i1 + 1] - position[i0 + 1], position[i1 + 2] - position[i0 + 2]);
        b.set(position[i2] - position[i0], position[i2 + 1] - position[i0 + 1], position[i2 + 2] - position[i0 + 2]);
        n.crossVectors(a, b);
        for (const o of [i0, i1, i2]) {
          normal[o] += n.x;
          normal[o + 1] += n.y;
          normal[o + 2] += n.z;
        }
      }
      for (let v = from * 3; v < position.length; v += 3) {
        const l = Math.hypot(normal[v], normal[v + 1], normal[v + 2]) || 1;
        normal[v] /= l;
        normal[v + 1] /= l;
        normal[v + 2] /= l;
      }
    },
    geometry() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
      geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(normal), 3));
      geometry.setAttribute('color', new BufferAttribute(Float32Array.from(color), 3));
      geometry.setAttribute('aFeature', new BufferAttribute(Float32Array.from(feature), 4));
      geometry.setIndex(new BufferAttribute(batch.count > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1));
      geometry.computeBoundingSphere();
      return geometry;
    },
  };
  return batch;
}

// ---------------------------------------------------------------- the material

const VERTEX_PARS = `
attribute vec4 aFeature;
varying vec4 vFeature;
varying vec3 vFeatureAt;
varying vec3 vFeatureN;
`;

const VERTEX_MAIN = `
	vFeature = aFeature;
	vFeatureAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
	vFeatureN = normalize( mat3( modelMatrix ) * objectNormal );
`;

// stone is rounded, not cut: its light bends over the grain, the beds and the joints worked out with its colour
const FRAGMENT_NORMAL = `
	vec3 fSx = dFdx( - vViewPosition );
	vec3 fSy = dFdy( - vViewPosition );
	vec3 fR1 = cross( fSy, normal );
	vec3 fR2 = cross( normal, fSx );
	float fDet = dot( fSx, fR1 );
	vec3 fGrad = sign( fDet ) * ( dFdx( fBump ) * fR1 + dFdy( fBump ) * fR2 );
	if ( fStone ) normal = normalize( abs( fDet ) * normal - fGrad );
	// schist breaks in planes: part of the light comes from the facet under the pixel, so a stone is not a smooth pillow
	vec3 fFacet = normalize( cross( fSx, fSy ) );
	if ( fStone ) normal = normalize( mix( normal, fFacet * sign( dot( fFacet, normal ) ), ${FACET.toFixed(2)} ) );
`;

const FRAGMENT_PARS = `
uniform sampler2D uFeatureRock;
uniform sampler2D uFeatureBark;
uniform sampler2D uFeaturePlank;
uniform sampler2D uFeatureNoise;
uniform sampler2D uFeatureAtlas;
uniform vec2 uFeatureSun;
varying vec4 vFeature;
varying vec3 vFeatureAt;
varying vec3 vFeatureN;
// a texture laid on a stone from the three sides, so a face is never smeared down: w the share of each side, scale per m
vec4 featureTri( sampler2D t, vec3 p, vec3 w, float scale ) {
	return texture2D( t, p.zy * scale ) * w.x + texture2D( t, p.xz * scale ) * w.y + texture2D( t, p.xy * scale ) * w.z;
}
`;

// every texture is divided by its mean, so it is a pattern around 1 and the vertex colour is the colour; a deck goes dark where tyres bring the dirt over it.
// vFeature.w is how far a point stands out of the ground, 0 to 1: low down, soil lies on a root or a stone, to a line the noise frays.
const FRAGMENT_COLOUR = `
	vec2 fAt = vFeatureAt.xz;
	vec2 fdx = dFdx( fAt );
	vec2 fdy = dFdy( fAt );
	float fMottle = texture2D( uFeatureNoise, fAt / 0.9 ).r;
	float fGrain = texture2D( uFeatureNoise, fAt / 0.21 + 0.4 ).g;
	vec4 fPatch = texture2D( uFeatureNoise, fAt / 2.3 + 0.19 );
	bool fStone = vFeature.z < 0.5;
	vec3 fN = normalize( vFeatureN );
	float fTop = smoothstep( 0.62, 0.9, fN.y );
	// stone: the rock tile from three sides with its grain level on a face, and noise at the size of the crusts and of the stains
	vec3 fW = pow( abs( fN ), vec3( 4.0 ) );
	fW /= fW.x + fW.y + fW.z;
	vec3 fP = vFeatureAt * vec3( 1.0, 1.5, 1.0 );
	vec3 fRock = featureTri( uFeatureRock, fP, fW, 1.0 ).rgb / vec3( 0.254, 0.263, 0.248 );
	vec3 fFine = featureTri( uFeatureRock, fP + 0.31, fW, 2.9 ).rgb / vec3( 0.254, 0.263, 0.248 );
	vec4 fCrust = featureTri( uFeatureNoise, vFeatureAt, fW, 1.0 / 2.2 );
	vec4 fStain = featureTri( uFeatureNoise, vFeatureAt * vec3( 1.0, 0.22, 1.0 ) + 0.47, fW, 1.0 / 3.1 );
	vec3 fBark = texture2D( uFeatureBark, vFeature.xy ).rgb / vec3( 0.18, 0.158, 0.126 );
	vec3 fPlank = texture2D( uFeaturePlank, vFeature.xy ).rgb / vec3( 0.754, 0.714, 0.617 );
	fPlank *= 1.0 - 0.32 * exp( - pow( ( vFeature.x - 0.5 ) / 0.16, 2.0 ) ) * ( 0.5 + fMottle );
	// the beds of the schist: a step every few cm round the faces, each bed a little proud of the one under it
	float fBed = smoothstep( 0.7, 0.95, fract( vFeatureAt.y / 0.07 + 0.25 * sin( 2.3 * vFeatureAt.x + 1.7 * vFeatureAt.z ) ) );
	float fBump = 0.0;
	if ( fStone ) {
		vec3 fGrey = mix( fRock, fFine, 0.35 );
		// swells and the steps of the beds for the light to bend over, from sines: the slope of a texture close up is a step at every texel
		vec3 fq = vFeatureAt;
		float fSwell = sin( dot( fq, vec3( 9.1, 5.3, 7.7 ) ) + 1.8 * sin( dot( fq, vec3( - 4.1, 6.7, 2.9 ) ) ) ) * sin( dot( fq, vec3( 5.9, - 8.3, 10.1 ) ) + 1.5 * sin( dot( fq, vec3( 2.3, 3.9, - 6.1 ) ) ) );
		fBump = ( 0.004 * fSwell + 0.004 * fBed * ( 1.0 - fW.y ) ) * ( 1.0 - smoothstep( 4.0, 14.0, length( vViewPosition ) ) );
		diffuseColor.rgb *= mix( vec3( 1.0 ), fGrey, 0.8 ) * ( 0.8 + 0.4 * fCrust.b );
		// damp on the faces and low down, dry and paler on the crowns
		diffuseColor.rgb *= mix( 0.78, 1.05, fTop ) * mix( 0.8, 1.0, smoothstep( 0.0, 0.7, vFeature.w ) );
		// water runs down the faces and leaves dark streaks; the bed under each step stays in its shade
		diffuseColor.rgb *= 1.0 - 0.38 * smoothstep( 0.55, 0.8, fStain.b ) * ( 1.0 - fTop );
		diffuseColor.rgb *= 1.0 - 0.22 * fBed * ( 1.0 - fW.y );
		// algae greens the damp faces in broad soft stains; pale lichen in small rosettes on the dry ones, and a few black crusts
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.86, 1.02, 0.74 ), 0.5 * smoothstep( 0.4, 0.75, fCrust.a ) * ( 1.0 - 0.5 * fTop ) );
		float fLichen = smoothstep( 0.64, 0.74, 0.6 * fGrain + 0.4 * fCrust.r ) * smoothstep( 0.2, 0.55, vFeature.w );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.27, 0.29, 0.24 ) * ( 0.85 + 0.3 * fGrey.g ), 0.55 * fLichen );
		diffuseColor.rgb *= 1.0 - 0.45 * smoothstep( 0.74, 0.8, fCrust.g ) * smoothstep( 0.3, 0.7, vFeature.w );
		// moss in cushions on the low stones and at the foot of the big ones, on what faces up
		float fMoss = smoothstep( 0.6, 0.76, 0.55 * fPatch.b + 0.3 * fCrust.r + 0.3 * ( 1.0 - vFeature.w ) + 0.1 * ( fGrain - 0.5 ) ) * smoothstep( - 0.2, 0.5, fN.y );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05, 0.066, 0.03 ) * ( 0.55 + 0.9 * fGrain ), 0.78 * fMoss );
	} else {
		diffuseColor.rgb *= vFeature.z < 1.5 ? mix( vec3( 1.0 ), fBark, 0.7 ) : fPlank;
	}
	// a root or a stone lies half in the ground: soil and old leaves up its flanks
	float fFoot = fStone ? 0.05 : vFeature.z < 1.5 ? 0.24 : 0.03;
	float fSoiled = 1.0 - smoothstep( fFoot, fFoot + ( fStone ? 0.12 : 0.22 ), vFeature.w + ( fStone ? 0.25 : 0.5 ) * ( fMottle - 0.5 ) + 0.25 * ( fGrain - 0.5 ) );
	// leaf mould more than bare soil: the floor of the woods runs up the foot of whatever stands in it
	vec3 fSoil = mix( vec3( 0.07, 0.05, 0.034 ), vec3( 0.14, 0.09, 0.045 ), smoothstep( 0.35, 0.7, fPatch.r ) ) * ( 0.7 + 0.6 * fGrain );
	diffuseColor.rgb = mix( diffuseColor.rgb, fSoil, fSoiled );
	// leaves come to rest where a stone is low and level and on the deck, one by one: never printed over a face
	float fLow = 1.0 - smoothstep( 0.12, 0.5, vFeature.w + 0.3 * ( fPatch.r - 0.5 ) );
	float fShare = ( fStone ? ${LEAVES.stone.toFixed(2)} * ( fLow + 0.4 * fBed ) * 2.5 : vFeature.z > 1.5 ? ${LEAVES.plank.toFixed(2)} : 0.0 ) * fTop * ( 0.35 + 1.3 * fPatch.r );
	float fShade;
	vec4 fLeaf = trailLooseLeaf( uFeatureNoise, uFeatureAtlas, fAt, fdx, fdy, fShare, uFeatureSun, fShade );
	diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.5 * fShade ), fLeaf.rgb, fLeaf.a );
	diffuseColor.rgb *= 1.0 - trailContactAt( vFeatureAt );
`;

function featureMaterial(env, contact) {
  const { textures, atmosphere } = env;
  // a bump ends in the ground: drawn a hair nearer, it does not flicker where the two meet
  const material = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.name = 'trail-features';
  const sun = sunOf(env);
  const uniforms = {
    uFeatureRock: { value: textures.rock },
    uFeatureBark: { value: textures.bark.maple },
    uFeaturePlank: { value: textures.plank },
    uFeatureNoise: { value: textures.noise },
    uFeatureAtlas: { value: textures.atlas },
    uFeatureSun: { value: new Vector2(sun.x, sun.z).normalize() },
    ...contact.uniforms,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}${contact.glsl}${LOOSE_LEAVES}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_COLOUR}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${FRAGMENT_NORMAL}`);
  };
  material.customProgramCacheKey = () => 'trail-features';
  if (atmosphere) atmosphere.attach(material);
  return material;
}

// ---------------------------------------------------------------- the layer

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createFeatures(env) {
  const { course } = env;
  const group = new Group();
  group.name = 'trail-features';
  const contact = contactOf(env);
  const material = featureMaterial(env, contact);
  const detail = DOME.rings[env.tier] ? env.tier : 'desktop';
  const frames = bumpFrames(course);
  const spot = [0, 0, 0];
  const forward = new Vector3();
  const tint = new Color();
  const parts = []; // { mesh, s0, s1, big, all, spare }: a mesh, the stretch of trail it stands on, and its index count with and without what a weak tier leaves out
  let built = false;
  let far = 125;
  let lean = false;
  let shown = 0;
  let triangles = 0;

  const colour = (hex, gain = 1) => new Color(hex).multiplyScalar(gain);
  const treadHalf = (s) => course.tables.halfWidth[clamp(Math.round((s - course.sMin) / course.ds), 0, course.n - 1)];
  // the foot of bump o at s and d: its base line on the wheel line, carried across the trail by the drawn ground
  const footAt = (o, s, d) => frames[o + 5] + frames[o + 6] * (s - frames[o]) + (d === 0 ? 0 : groundAt(course, s, d) - groundAt(course, s, 0));
  // the drawn ground near the trail, the hillside beyond it
  const floorAt = (s, d) => {
    if (Math.abs(d) <= 4) return groundAt(course, s, d);
    course.toWorld(s, d, spot);
    return course.groundY(spot[0], spot[2]);
  };

  // s0 to s1: the stretch of trail the mesh stands on. spare: its index count without the stones a weak tier leaves out.
  function part(name, geometry, s0, s1, { with: drawn = material, big = false, spare = 0 } = {}) {
    const mesh = new Mesh(geometry, drawn);
    mesh.name = `trail-${name}`;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    parts.push({ mesh, s0, s1, big, all: geometry.index.count, spare: spare || geometry.index.count });
  }

  // A bump as a sheet over the ground. stations: [d, shift, wide, high, sink] in order of d, the section there moved along the trail, scaled and sunk in the ground.
  // paint(out, lift, d) gives a colour, uv(s, d, t) texture coordinates.
  function ridge(batch, o, stations, kind, paint, uv) {
    const c = frames[o];
    const hw = frames[o + 1];
    const h = frames[o + 2];
    const n = cells(h);
    const first = batch.count;
    for (let i = 0; i <= n; i++) {
      const t = (2 * i) / n - 1;
      const lift = 0.5 * (1 + Math.cos(Math.PI * t));
      for (const st of stations) {
        const s = c + st[1] + t * hw * st[2];
        const y = footAt(o, s, st[0]) + h * st[3] * lift - st[4];
        course.toWorld(s, st[0], spot);
        paint(tint, lift, st[0]);
        const at = uv(s, st[0], t);
        batch.vertex(spot[0], y, spot[2], tint, at[0], at[1], kind, 0, 1, 0, st[4] > 0 ? 0 : lift * st[3]);
      }
    }
    batch.sheet(first, n, stations.length - 1);
    return n;
  }
  // the three stations every bump has, which only a shear moves: between them the sheet is the surface the physics rides. lie: the slope of s over d
  const middle = (lie) => [[-EXACT, -lie * EXACT, 1, 1, 0], [0, 0, 1, 1, 0], [EXACT, lie * EXACT, 1, 1, 0]];

  // A root half out of the soil along points [x, y, z, radius, polish, ground] in world space: the upper arc of a ring at each, its normals out from the line.
  function tube(batch, path, bark, worn, u0) {
    const m = TUBE[detail];
    const first = batch.count;
    let run = 0;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const a = path[Math.max(i - 1, 0)];
      const b = path[Math.min(i + 1, path.length - 1)];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const tx = (b[0] - a[0]) / l;
      const tz = (b[2] - a[2]) / l;
      if (i > 0) run += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      for (let j = 0; j < m; j++) {
        // from a little under one side over the top to the other side
        const f = -Math.PI / 6 + (j / (m - 1)) * ((Math.PI * 4) / 3);
        const nx = Math.cos(f) * tz;
        const ny = Math.sin(f);
        const nz = -Math.cos(f) * tx;
        const y = p[1] + ny * p[3];
        tint.copy(bark).lerp(worn, p[4] * smoothstep(0.35, 0.95, ny));
        batch.vertex(p[0] + nx * p[3], y, p[2] + nz * p[3], tint, u0 + (f * p[3]) / TILE.bark[0], u0 + run / TILE.bark[1], WOOD, nx, ny, nz, clamp((y - p[5]) / 0.04, 0, 1));
      }
    }
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = 0; j < m - 1; j++) {
        const v = first + i * m + j;
        batch.index.push(v, v + 1, v + m, v + 1, v + m + 1, v + m);
      }
    }
  }

  // A root across the tread: the bump of the physics across the exact band, and beyond it the root itself, round, thicker toward its tree,
  // in and out of the soil as it runs and forked once, polished pale where the tyres cross it.
  function root(batch, o, rnd) {
    const c = frames[o];
    const hw = frames[o + 1];
    const h = frames[o + 2];
    const lie = Math.tan(clamp(frames[o + 3], -MAX_SKEW, MAX_SKEW));
    const thick = rnd() < 0.5 ? -1 : 1;
    const tread = treadHalf(c);
    const gain = mix(TINTS.rootGain[0], TINTS.rootGain[1], rnd());
    const bark = colour(TINTS.bark, gain);
    const worn = colour(TINTS.worn, gain);
    const u0 = rnd();
    // the sheet ends in the soil just past the exact band, inside the round root
    const end = EXACT + 0.05;
    const stations = [[-end, -lie * end, 0.9, 0.7, h * 0.7 + 0.004], ...middle(lie), [end, lie * end, 0.9, 0.7, h * 0.7 + 0.004]];
    ridge(batch, o, stations, WOOD, (out, lift, d) => {
      const polish = 1 - smoothstep(tread * 0.6, tread + 0.25, Math.abs(d));
      out.copy(bark).lerp(worn, polish * smoothstep(0.45, 0.95, lift));
    }, (s, d, t) => [u0 + t * 0.12, u0 + d / TILE.bark[1]]);
    // the circle through the top of the bump and its two feet
    const r0 = Math.max((hw * hw + h * h) / (2 * h), h * 0.6, ROOTS.least);
    const ground = (s, d, t) => mix(footAt(o, s, d), floorAt(s, d), smoothstep(0.2, 0.6, t));
    for (const side of [-1, 1]) {
      const reach = mix(ROOTS.reach[0], ROOTS.reach[1], rnd());
      const girth = side === thick ? ROOTS.girth[0] : ROOTS.girth[1];
      const swing = (rnd() - 0.5) * 2 * ROOTS.swing;
      const wave = mix(ROOTS.wave[0], ROOTS.wave[1], rnd());
      const phase = rnd() * Math.PI * 2;
      const steps = Math.max(4, Math.ceil((reach - EXACT) / ROOTS.step));
      const fork = side === thick || rnd() < 0.4 ? Math.round(steps * mix(0.35, 0.6, rnd())) : -1;
      const path = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const dd = EXACT + t * (reach - EXACT);
        const s = c + lie * side * dd + swing * t ** 1.6 + ROOTS.wander[0] * Math.sin((2 * Math.PI * dd) / ROOTS.wander[1] + phase) * smoothstep(0, 0.3, t);
        const r = r0 * mix(1, girth, t);
        // out of the soil to the top of the bump at the band, then in and out as it runs, and under at its end
        let top = mix(h, r * (0.62 + 0.38 * Math.cos((2 * Math.PI * (dd - EXACT)) / wave + phase)), smoothstep(0, 0.35, t));
        top = mix(top, -0.4 * r, smoothstep(0.72, 1, t));
        const g = ground(s, side * dd, t);
        course.toWorld(s, side * dd, spot);
        path.push([spot[0], g + top - r, spot[2], r, 1 - smoothstep(tread * 0.6, tread + 0.25, dd), g]);
        if (i !== fork) continue;
        // a fork leaves the root at a slant and goes under sooner
        const dir = [lie * side + (swing * 1.6 * Math.max(t, 0.05) ** 0.6) / (reach - EXACT), side];
        const turn = (rnd() < 0.5 ? -1 : 1) * mix(0.5, 0.9, rnd());
        const ls = Math.hypot(dir[0], dir[1]);
        const bs = (dir[0] * Math.cos(turn) - dir[1] * Math.sin(turn)) / ls;
        const bd = (dir[0] * Math.sin(turn) + dir[1] * Math.cos(turn)) / ls;
        const long = mix(ROOTS.branch[0], ROOTS.branch[1], rnd());
        const centre = g + top - r;
        const twig = [];
        const n = Math.max(3, Math.ceil(long / ROOTS.step));
        for (let k = 0; k <= n; k++) {
          const q = k / n;
          const sb = s + bs * long * q;
          const db = side * dd + bd * long * q;
          const rb = r * mix(0.6, 0.3, q);
          const gb = floorAt(sb, db);
          const y = mix(centre, gb - 0.5 * rb, smoothstep(0.3, 1, q));
          course.toWorld(sb, db, spot);
          twig.push([spot[0], y, spot[2], rb, path[path.length - 1][4], gb]);
        }
        tube(batch, twig, bark, worn, u0 + 0.5);
      }
      tube(batch, path, bark, worn, u0);
    }
  }

  // The log water bar: a peeled log dug into the tread at a slant, one end in the bank and the other sawn off.
  function log(batch, o, rnd) {
    const h = frames[o + 2];
    const lie = Math.tan(LOGS.lie);
    const tread = treadHalf(frames[o]);
    const bark = colour(TINTS.logBark);
    const worn = colour(TINTS.logWorn);
    const u0 = rnd();
    const stations = middle(lie);
    stations.unshift([-LOGS.reach, -lie * LOGS.reach, 1, 1, h + 0.012], [-LOGS.reach * 0.6, -lie * LOGS.reach * 0.6, 1, 1, 0]);
    stations.push([LOGS.reach, lie * LOGS.reach, 1, 1, 0]);
    const n = ridge(batch, o, stations, WOOD, (out, lift, d) => {
      const polish = 1 - smoothstep(tread * 0.6, tread + 0.2, Math.abs(d));
      out.copy(bark).lerp(worn, polish * smoothstep(0.5, 0.95, lift));
    }, (s, d, t) => [u0 + t * 0.14, u0 + d / TILE.bark[1]]);
    // the sawn end: the last column of the sheet, closed; seen from the right of the trail its points turn counter-clockwise from the last row back
    const cols = stations.length;
    const ring = [];
    for (let i = n; i >= 0; i--) {
      const v = (batch.count - (n + 1) * cols + i * cols + cols - 1) * 3;
      ring.push([batch.position[v], batch.position[v + 1], batch.position[v + 2]]);
    }
    const h0 = course.heading(frames[o]);
    batch.cap(ring, Math.sin(h0), 0, Math.cos(h0), colour(TINTS.endGrain), WOOD);
  }

  // A stone in the tread. On the wheel line it is the bump of the physics; to either side it is a rock rounded and half buried, higher on one side than
  // where the tyres cross it, with one or two others beside it. slab: m it reaches to either side as one flat stone across the trail, or 0 for a rock.
  function stone(batch, o, rnd, slab) {
    const c = frames[o];
    const hw = frames[o + 1];
    const h = frames[o + 2];
    const lie = slab ? 0 : ROCKS.lie * Math.sin(frames[o + 3]);
    const base = colour(TINTS.rock[Math.floor(rnd() * TINTS.rock.length)], mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
    const highSide = rnd() < 0.5 ? -1 : 1;
    const u0 = rnd() * 4;
    const v0 = rnd() * 4;
    if (slab) {
      const at = (side, d, wide, high, sink) => [side * d, 0, wide, high, sink];
      const stations = [at(-1, slab + 0.03, 0.82, 0.5, h * 0.5 + 0.012), at(-1, slab, 0.9, 0.82, 0), ...middle(0), at(1, slab, 0.9, 0.82, 0), at(1, slab + 0.03, 0.82, 0.5, h * 0.5 + 0.012)];
      ridge(batch, o, stations, STONE, (out, lift) => out.copy(base).multiplyScalar(mix(1, TINTS.rockWorn, smoothstep(0.5, 1, lift))), (s, d) => [u0 + s / 0.55, v0 + d / 0.55]);
      return;
    }
    // the sheet ends in the soil just past the exact band, inside the rock to either side
    const end = EXACT + 0.06;
    const stations = [[-end, -lie * end, 0.85, 0.6, h * 0.6 + 0.004], ...middle(lie), [end, lie * end, 0.85, 0.6, h * 0.6 + 0.004]];
    ridge(batch, o, stations, STONE, (out, lift) => out.copy(base).multiplyScalar(mix(1, TINTS.rockWorn, smoothstep(0.5, 1, lift))), (s, d) => [u0 + s / 0.55, v0 + d / 0.55]);
    for (const side of [-1, 1]) {
      const high = side === highSide;
      const tall = high ? mix(ROCKS.high[0], ROCKS.high[1], rnd()) : mix(ROCKS.low[0], ROCKS.low[1], rnd());
      const reach = mix(ROCKS.reach[0], ROCKS.reach[1], rnd()) * (high ? mix(1, ROCKS.wide, rnd()) : 1);
      const wide = 2 * (reach - EXACT) + 0.12;
      const d = side * (EXACT + wide / 2);
      dome(batch, c + lie * d + (rnd() - 0.5) * hw * 0.6, d, 2 * hw * mix(1.2, 1.8, rnd()), wide, h * tall, lie * side * 0.5 + (rnd() - 0.5) * 0.4, rnd, { square: mix(2.2, 3, rnd()), crown: 0.15, inner: EXACT + 0.004, bury: 0.5, cuts: 2 });
    }
    const mates = rnd() < 0.75 ? (rnd() < 0.4 ? 2 : 1) : 0;
    for (let m = 0; m < mates; m++) {
      const side = m === 0 ? highSide : -highSide;
      const size = mix(COBBLES.mate[0], COBBLES.mate[1], rnd());
      const d = side * mix(COBBLES.mates[0], COBBLES.mates[1], rnd());
      dome(batch, c + lie * d + (rnd() - 0.5) * 2 * hw, d, size * mix(0.9, 1.6, rnd()), size, Math.min(size * 0.4, h * mix(1, 2, rnd())), rnd() * Math.PI, rnd, { square: mix(1.8, 2.6, rnd()), inner: EXACT + 0.05, bury: 0.8, cuts: 2 });
    }
  }

  // The braking bumps are the tread itself, heaped: one sheet a bump, drawn with the material of the ground.
  function ripple(sheet, trail, weight, o) {
    const c = frames[o];
    const hw = frames[o + 1];
    const h = frames[o + 2];
    const n = cells(h);
    const across = [-RIPPLES.reach[1], -RIPPLES.reach[0], -EXACT, 0, EXACT, RIPPLES.reach[0], RIPPLES.reach[1]];
    const crown = [0, 0.7, 1, 1, 1, 0.7, 0];
    const first = sheet.count;
    for (let i = 0; i <= n; i++) {
      const t = (2 * i) / n - 1;
      const s = c + t * hw;
      for (let j = 0; j < across.length; j++) {
        // the outer edges lie a hair under the ground, so the tread shows there and no seam
        const y = footAt(o, s, across[j]) + h * crown[j] * 0.5 * (1 + Math.cos(Math.PI * t)) - (crown[j] === 0 ? 0.004 : 0);
        course.toWorld(s, across[j], spot);
        sheet.vertex(spot[0], y, spot[2], tint, 0, 0, 0);
        trail.push(s, across[j]);
        const w = weightsAt(course, s, across[j]);
        for (let q = 0; q < WEIGHTS.length; q++) weight.push(w[q]);
      }
    }
    sheet.sheet(first, n, across.length - 1);
  }

  // A rock rounded by the weather and sunk in the soil, as rings round an uneven outline from under the ground up to its crown. s, d: its middle;
  // long, wide: m along and across before it is turned by yaw; lift: m its crown stands over the ground. level: the crown stands over the highest ground
  // under it, as bedrock at a lip does; square: how steep its flanks against how round (2 an oval); beds: m every second ring steps in, the layers
  // of the schist; crown: how much its middle rises over its shoulders; inner: m from the centre line no part of it comes nearer; bury: m it goes under the ground
  // as a share of lift, or left to its size.
  // cuts: how many shoulders are broken off it in flat faces.
  function dome(batch, s, d, long, wide, lift, yaw, rnd, { level = false, square = 2.6, beds = 0, crown = 0.2, inner = 0, bury = 0, cuts = 0 } = {}) {
    const n = clamp(Math.round((Math.PI * (long + wide)) / 2 / DOME.seg[detail]), DOME.sides[0], DOME.sides[1]);
    const rings = Math.max(3, Math.round(DOME.rings[detail] * mix(DOME.small, 1, smoothstep(0.15, DOME.big, Math.max(long, wide)))));
    const side = d < 0 ? -1 : 1;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const turn = rnd() * Math.PI * 2;
    const lobes = [rnd(), rnd(), rnd()].map((x) => x * Math.PI * 2);
    // one or two joints the frost opened: notches in the outline
    const joints = [rnd() * Math.PI * 2, rnd() < 0.6 ? rnd() * Math.PI * 2 : NaN];
    const tilt = (rnd() - 0.5) * 0.7;
    const outline = [];
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + (rnd() - 0.5) * 0.4) / n) * Math.PI * 2;
      let q = 1 / (Math.abs(Math.cos(a)) ** 2.6 + Math.abs(Math.sin(a)) ** 2.6) ** (1 / 2.6);
      q *= 1 + 0.09 * Math.sin(2 * a + lobes[0]) + 0.06 * Math.sin(3 * a + lobes[1]) + 0.03 * Math.sin(5 * a + lobes[2]);
      for (const j of joints) if (j === j) q *= 1 - 0.13 * Math.exp(-((Math.atan2(Math.sin(a - j), Math.cos(a - j)) / 0.14) ** 2));
      const along = (Math.cos(a) * q * long) / 2;
      const across = (Math.sin(a) * q * wide) / 2;
      outline.push([along * cy - across * sy, along * sy + across * cy, Math.cos(a) * q]);
    }
    if (inner > 0) {
      let near = Infinity;
      for (const p of outline) near = Math.min(near, side * (d + p[1] * (1 + DOME.rough)));
      if (near < inner) d += side * (inner - near);
    }
    let high = floorAt(s, d);
    for (const p of outline) high = Math.max(high, floorAt(s + p[0], d + p[1]));
    const rise = lift * mix(0.85, 1.15, rnd());
    const deep = bury ? Math.min(BLOCKS.sink, rise * bury) : Math.min(BLOCKS.sink, 0.15 + rise * 0.5) * mix(0.6, 1, rnd()) * Math.min(1, rise / 0.06 + 0.3);
    const base = colour(TINTS.rock[Math.floor(rnd() * TINTS.rock.length)], mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
    const e = 2 / square;
    const wobble = rnd() * Math.PI * 2;
    // a cut: the way it faces, m out from the middle where it starts, and how steeply it falls from there
    const half = Math.min(long, wide) / 2;
    const planes = [];
    for (let j = 0; j < cuts; j++) {
      const a = rnd() * Math.PI * 2;
      planes.push([Math.cos(a), Math.sin(a), half * mix(0.15, 0.45, rnd()), (rise / half) * mix(0.8, 1.6, rnd())]);
    }
    const first = batch.count;
    const firstIndex = batch.index.length;
    for (let k = 0; k <= rings; k++) {
      const th = (Math.PI / 2) * (k / rings);
      const hor = k === rings ? 0 : Math.cos(th) ** e;
      const ver = k === rings ? 1 : Math.sin(th) ** e;
      for (let i = 0; i < (k === rings ? 1 : n); i++) {
        const p = k === rings ? [0, 0, 0] : outline[i];
        const rough = 1 + DOME.rough * (0.6 * Math.sin((8 * Math.PI * i) / n + wobble + k) + 0.8 * (rnd() - 0.5));
        let ds = p[0] * hor * rough;
        let dd = p[1] * hor * rough;
        if (beds > 0 && k % 2 === 1 && k < rings) {
          const f = Math.max(0.2, 1 - beds / Math.max(Math.hypot(ds, dd), 1e-3));
          ds *= f;
          dd *= f;
        }
        const g = floorAt(s + ds, d + dd);
        const top = (level ? high : g) + rise * (1 + crown * (1 - hor * hor)) * (1 - tilt * p[2] * hor);
        const low = g - deep;
        let y = low + (top - low) * ver + (k > 0 && k < rings ? DOME.rough * rise * (rnd() - 0.5) * ver : 0);
        for (const [cx, cz, from, fall] of planes) y = Math.max(low, Math.min(y, top - rise * 0.1 - fall * Math.max(0, cx * ds + cz * dd - from)));
        course.toWorld(s + ds, d + dd, spot);
        tint.copy(base).multiplyScalar(mix(0.94, 1.06, rnd()));
        batch.vertex(spot[0], y, spot[2], tint, 0, 0, STONE, 0, 1, 0, clamp((y - g) / SKIRT, 0, 1));
      }
    }
    // the outline turns from +s toward +d, clockwise seen from above, so each triangle names its corners the other way round
    for (let k = 0; k < rings - 1; k++) {
      const outer = first + k * n;
      const upper = outer + n;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        batch.index.push(upper + i, upper + j, outer + i, upper + j, outer + j, outer + i);
      }
    }
    const last = first + (rings - 1) * n;
    for (let i = 0; i < n; i++) batch.index.push(last + n, last + ((i + 1) % n), last + i);
    batch.smooth(first, firstIndex);
  }

  // The backs of bedrock along the lip of a step on one side of the wheel line, lower toward the end of the row, one a side at a small step, and the loose ones under a big drop.
  function lip(batch, step, side, rnd) {
    const rule = BLOCKS.lip;
    const big = step.h >= rule.big;
    const start = big ? rule.from : rule.from + rnd() * 0.8;
    const reach = big ? rule.to : start + 0.01;
    for (let d = start; d < reach;) {
      const wide = mix(rule.wide[0], rule.wide[1], rnd());
      const long = mix(rule.long[0], rule.long[1], rnd()) * (big ? 1 : 0.7);
      // the front of a rock stands proud of the face or back from it, its top a little over the lip
      const front = step.s + (rnd() - 0.4) * rule.proud + (big ? 0 : (rnd() - 0.5) * 1.6);
      const lift = mix(rule.lift[0], rule.lift[1], rnd()) * (big ? mix(1, 0.3, smoothstep(0.4, 1, d / reach)) : 0.5);
      dome(batch, front - long / 2, side * (d + wide / 2), long, wide, lift, (rnd() - 0.5) * 2 * rule.turn, rnd, { level: true, square: 3.6, beds: 0.04, crown: 0.08, inner: 0.42 });
      d += wide * mix(0.7, 1.05, rnd());
    }
    if (!big) return;
    const loose = BLOCKS.loose;
    for (let i = 0; i < loose.count / 2; i++) {
      const size = mix(loose.size[0], loose.size[1], rnd());
      dome(batch, step.s + mix(loose.s[0], loose.s[1], rnd()), side * mix(loose.d[0], loose.d[1], rnd()), size * mix(0.8, 1.4, rnd()), size, mix(loose.lift[0], loose.lift[1], rnd()), rnd() * Math.PI, rnd, { square: mix(2.2, 3, rnd()), inner: 0.6, cuts: 2 });
    }
  }

  // The backs of bedrock rising out of the rock slab, more on its uphill side, all lying the way the beds strike.
  function flank(batch, f, side, rnd) {
    const rule = BLOCKS.side;
    const mid = (f.s0 + f.s1) / 2;
    const uphill = groundAt(course, mid, 2) > groundAt(course, mid, -2) ? 1 : -1;
    const count = rule.count[side === uphill ? 0 : 1];
    for (let i = 0; i < count; i++) {
      const s = mix(f.s0 - 0.5, f.s1 + 0.5, (i + rnd()) / count);
      dome(batch, s, side * mix(rule.d[0], rule.d[1], rnd()), mix(rule.long[0], rule.long[1], rnd()), mix(rule.wide[0], rule.wide[1], rnd()), mix(rule.lift[0], rule.lift[1], rnd()), 0.3 + (rnd() - 0.5) * 0.3, rnd, { square: 1.6, beds: 0.025, crown: 0.3, inner: 1.0, bury: 1.0 });
    }
  }

  // One plank of a deck `width` wide: a board of its own, its top on the wheel line from ya at a to yb at b.
  function plank(batch, a, b, ya, yb, width, rnd) {
    const lie = (rnd() - 0.5) * 2 * DECK.turn;
    const ends = [-width / 2 + (rnd() - 0.5) * 2 * DECK.end, width / 2 + (rnd() - 0.5) * 2 * DECK.end];
    const board = rnd() < 0.5 ? 0 : 0.5;
    const flip = rnd() < 0.5;
    const top = colour(TINTS.plank[0]).lerp(colour(TINTS.plank[1]), rnd() * rnd()).multiplyScalar(mix(0.86, 1.04, rnd()));
    const side = top.clone().multiplyScalar(TINTS.plankSide);
    // near left, far left, far right, near right: the top, then the underside
    const p = [];
    for (const drop of [0, PLANKS.thick]) {
      for (const [s, d] of [[a, ends[0]], [b, ends[0]], [b, ends[1]], [a, ends[1]]]) {
        course.toWorld(s + lie * d, d, spot);
        p.push([spot[0], (s === a ? ya : yb) - drop, spot[2]]);
      }
    }
    const u = (d) => (flip ? 0.5 - d / width : 0.5 + d / width);
    const uv = [[u(ends[0]), board + 0.02], [u(ends[0]), board + 0.48], [u(ends[1]), board + 0.48], [u(ends[1]), board + 0.02]];
    batch.face([p[0], p[3], p[2], p[1]], top, [uv[0], uv[3], uv[2], uv[1]], PLANK);
    batch.face([p[4], p[5], p[6], p[7]], side, uv, PLANK);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      batch.face([p[i], p[j], p[j + 4], p[i + 4]], side, [[uv[i][0], board + 0.02], [uv[j][0], board + 0.02], [uv[j][0], board + 0.1], [uv[i][0], board + 0.1]], PLANK);
    }
  }

  // One of the two logs the planks of bridge f lie on, `d` from the centre line: it follows the deck and ends a little way into each bank.
  function stringer(batch, f, d) {
    const bark = colour(TINTS.logBark, 0.85);
    const pieces = Math.max(1, Math.round((f.s1 - f.s0) / STRINGER.each));
    const first = batch.count;
    const rings = [];
    for (let k = 0; k <= pieces; k++) {
      const s = k === 0 ? f.s0 - STRINGER.over : k === pieces ? f.s1 + STRINGER.over : mix(f.s0, f.s1, k / pieces);
      const h0 = course.heading(s);
      const y = course.macro(clamp(s, f.s0, f.s1)) - PLANKS.thick - STRINGER.r;
      course.toWorld(s, d, spot);
      const ring = [];
      for (let i = 0; i <= STRINGER.sides; i++) {
        const a = (i / STRINGER.sides) * Math.PI * 2;
        // around the log from its right side over its top
        const nx = Math.sin(h0) * Math.cos(a);
        const nz = Math.cos(h0) * Math.cos(a);
        const at = [spot[0] + nx * STRINGER.r, y + Math.sin(a) * STRINGER.r, spot[2] + nz * STRINGER.r];
        batch.vertex(at[0], at[1], at[2], bark, i / STRINGER.sides, (s - f.s0) / TILE.bark[1], WOOD, nx, Math.sin(a), nz);
        if (i < STRINGER.sides) ring.push(at);
      }
      rings.push([ring, h0]);
    }
    const row = STRINGER.sides + 1;
    for (let k = 0; k < pieces; k++) {
      for (let i = 0; i < STRINGER.sides; i++) {
        const v = first + k * row + i;
        batch.index.push(v, v + row, v + 1, v + 1, v + row, v + row + 1);
      }
    }
    const grain = colour(TINTS.endGrain, 0.8);
    const [near, hn] = rings[0];
    const [end, he] = rings[pieces];
    batch.cap(near, -Math.cos(hn), 0, Math.sin(hn), grain, WOOD);
    batch.cap(end.slice().reverse(), Math.cos(he), 0, -Math.sin(he), grain, WOOD);
  }

  // What there is to build, as small pieces of work in order; each run of bumps, the ledges and each bridge end in a mesh.
  function plan() {
    const jobs = [];
    const rnd = lcg((course.seed ^ 0x5eed) >>> 0);
    const gardens = FEATURES.filter((f) => f.kind === 'rocks');
    const count = frames.length / 7;
    // runs of bumps with no more than GAP m between two of them; the braking bumps apart, as they are ground
    const runs = [];
    const waves = [];
    for (let j = 0; j < count; j++) {
      const o = j * 7;
      if (frames[o + 4] === RIPPLE) waves.push(o);
      else if (runs.length && frames[o] - runs[runs.length - 1].to <= GAP) {
        runs[runs.length - 1].to = frames[o];
        runs[runs.length - 1].bumps.push(o);
      } else runs.push({ from: frames[o], to: frames[o], bumps: [o] });
    }
    for (const run of runs) {
      const batch = createBatch();
      for (const o of run.bumps) {
        const kind = frames[o + 4];
        jobs.push(() => (kind === ROOT ? root(batch, o, rnd) : kind === LOG ? log(batch, o, rnd) : stone(batch, o, rnd, kind === SILL ? SILLS.reach : 0)));
      }
      // the loose stones of the rock gardens in this run come last in the mesh, so a weak tier can stop short of them
      let spare = 0;
      jobs.push(() => (spare = batch.index.length));
      for (const g of gardens) {
        if (g.s0 < run.from - 1 || g.s1 > run.to + 1) continue;
        const n = Math.round((g.s1 - g.s0 + 2 * COBBLES.margin) * COBBLES.each);
        for (let i = 0; i < n; i++) {
          jobs.push(() => {
            const s = mix(g.s0 - COBBLES.margin, g.s1 + COBBLES.margin, rnd());
            const size = mix(COBBLES.size[0], COBBLES.size[1], rnd() * rnd());
            const d = (rnd() < 0.5 ? -1 : 1) * mix(Math.max(COBBLES.d[0], EXACT + 0.03 + size * 0.7), COBBLES.d[1], rnd() * rnd());
            dome(batch, s, d, size * mix(0.9, 1.6, rnd()), size, size * mix(0.2, 0.4, rnd()), rnd() * Math.PI, rnd, { square: mix(1.8, 2.6, rnd()), inner: EXACT + 0.03, bury: 0.9, cuts: 1 });
          });
        }
      }
      jobs.push(() => part(`bumps-${Math.round(run.from)}`, batch.geometry(), run.from - 1.5, run.to + 1.5, { spare }));
    }
    if (waves.length) {
      const sheet = createBatch();
      const trail = [];
      const weight = [];
      for (const o of waves) jobs.push(() => ripple(sheet, trail, weight, o));
      jobs.push(() => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(Float32Array.from(sheet.position), 3));
        geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(sheet.normal), 3));
        splatAttributes(geometry, Float32Array.from(trail), Float32Array.from(weight));
        geometry.setIndex(new BufferAttribute(Uint16Array.from(sheet.index), 1));
        geometry.computeBoundingSphere();
        part('ripples', geometry, frames[waves[0]] - 1.5, frames[waves[waves.length - 1]] + 1.5, { with: groundMaterialOf(env) });
      });
    }
    const slabs = FEATURES.filter((f) => f.kind === 'slab');
    if (course.steps.length || slabs.length) {
      const batch = createBatch();
      const rocks = lcg((course.seed ^ 0xb10c) >>> 0);
      const along = [];
      for (const step of course.steps) {
        along.push(step.s);
        for (const side of [-1, 1]) jobs.push(() => lip(batch, step, side, rocks));
      }
      for (const f of slabs) {
        along.push(f.s0, f.s1);
        for (const side of [-1, 1]) jobs.push(() => flank(batch, f, side, rocks));
      }
      jobs.push(() => part('ledges', batch.geometry(), Math.min(...along) - 4, Math.max(...along) + 4, { big: true }));
    }
    for (const f of FEATURES) {
      if (f.kind !== 'bridge') continue;
      const batch = createBatch();
      const wood = lcg((course.seed ^ 0xdec4) >>> 0);
      const deck = planks(course);
      for (let o = 0; o < deck.length; o += 4) {
        if (deck[o] < f.s0 || deck[o + 1] > f.s1) continue;
        jobs.push(() => plank(batch, deck[o], deck[o + 1], deck[o + 2], deck[o + 3], f.width, wood));
      }
      for (const side of [-1, 1]) jobs.push(() => stringer(batch, f, side * STRINGER.d));
      jobs.push(() => part('bridge', batch.geometry(), f.s0 - 1, f.s1 + 1, { big: true }));
    }
    return jobs;
  }

  // the stones beside the wheel line are the first thing a weak tier goes without
  function trim() {
    for (const p of parts) p.mesh.geometry.setDrawRange(0, lean ? p.spare : p.all);
  }

  return {
    group,
    // A few ms a step; the meshes enter the group together at the end, so the stand-in stays until all of them are there.
    prepare: function* () {
      if (built) return;
      const jobs = plan();
      let t0 = now();
      for (let i = 0; i < jobs.length; i++) {
        jobs[i]();
        if (now() - t0 < SLICE) continue;
        yield i / jobs.length;
        t0 = now();
      }
      built = true;
      trim();
      for (const p of parts) group.add(p.mesh);
      yield 1;
    },
    update(dtScene, pose, camera) {
      contact.update(pose, group);
      // what is drawn reaches furthest the way the camera looks: ahead in the chase, back up the trail when it looks back
      let look = 1;
      if (camera && camera.getWorldDirection) {
        camera.getWorldDirection(forward);
        look = clamp((forward.x * Math.cos(pose.heading) - forward.z * Math.sin(pose.heading)) / SHOWN.along, -1, 1);
      }
      const t = (look + 1) / 2;
      const reach = clamp(far * SHOWN.ahead[0], SHOWN.ahead[1], SHOWN.ahead[2]);
      shown = 0;
      triangles = 0;
      for (const p of parts) {
        const ahead = mix(p.big ? SHOWN.big : SHOWN.behind, p.big ? far : reach, t);
        const behind = mix(p.big ? far : reach, p.big ? SHOWN.big : SHOWN.behind, t);
        p.mesh.visible = p.s1 > pose.sRef - behind && p.s0 < pose.sRef + ahead;
        if (!p.mesh.visible) continue;
        shown++;
        triangles += (lean ? p.spare : p.all) / 3;
      }
    },
    // state: the settings of the ladder in tiers.js
    apply(state) {
      if (!state) return;
      if (state.far > 0) far = state.far;
      lean = far < SPARE;
      trim();
    },
    counts: () => ({ calls: shown, triangles }),
    dispose() {
      for (const p of parts) {
        group.remove(p.mesh);
        p.mesh.geometry.dispose();
      }
      parts.length = 0;
      built = false;
      material.dispose();
      shown = 0;
      triangles = 0;
    },
  };
}

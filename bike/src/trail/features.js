// Owner: W5. What the tyres ride over and what frames the tread: roots, rocks, the log, the sill, the braking bumps, the bridge and the ledge blocks, on the wheel line exactly where the physics has them.

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { FEATURES } from './course-data.js';
import { bumpFrames, planks, groundAt, weightsAt, PLANKS, WEIGHTS } from './ground-data.js';
import { contactOf, groundMaterialOf, splatAttributes } from './ground.js';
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
const LEAVES = 0.13; // the share of a level stone that fallen leaves cover, at most: rock shows as rock
const SKIRT = 0.2; // m over the ground at which no soil lies on a block any more
const ROOTS = { reach: [0.5, 1.25], swing: 0.3, girth: [1.25, 0.6] }; // m a root runs out to either side, m its end swings along the trail, its thickness toward the tree and away from it
const LOGS = { reach: 0.95, lie: 0.3 }; // m the log runs out to either side, rad it lies off square
const SILLS = { reach: 0.8 };
const ROCKS = { reach: [0.18, 0.31], lie: 0.45, rough: [0.6, 1.18] }; // m a rock runs out to either side of the wheel line, how far it may lie off square, and how uneven it is beyond the exact band
const RIPPLES = { reach: [0.3, 0.52] }; // m from the wheel line where a braking bump starts to fall and where it is gone
const COBBLES = { each: 1.6, d: [0.2, 1.0], r: [0.05, 0.15], margin: 1.2, sectors: 6 }; // stones beside the wheel line of a rock garden: per m, m from the centre line, m of radius, m before and after the garden
const STRINGER = { d: 0.27, r: 0.075, over: 0.12, sides: 8, each: 1 }; // the two logs under the deck: m from the centre line, radius, m past each end, sides, m per piece
const DECK = { end: 0.03, turn: 0.016 }; // m a plank end is off the line, rad a plank lies off square
// the ledge blocks: a row along the lip of each step, loose ones below a big drop, and slabs along the sides of the rock slab; none nearer the wheel line than `from`
const BLOCKS = {
  lip: { from: 0.55, to: 3.0, wide: [0.45, 1.1], long: [0.5, 1.4], proud: 0.3, lift: [0.03, 0.2], turn: 0.22, big: 0.2 },
  loose: { count: 7, s: [0.5, 2.6], d: [0.9, 3.2], size: [0.22, 0.55], lift: [0.08, 0.26] },
  side: { count: 4, d: [1.5, 2.9], wide: [0.6, 1.2], long: [1.1, 2.3], lift: [0.02, 0.07] },
  sink: 0.35,
};
// albedo: the palette of the design is the lit picture, about 1.4 times these
const TINTS = {
  bark: 0x3f3329, worn: 0x6c5946, rootGain: [0.85, 1.12], stain: 0x4b3a2c,
  logBark: 0x62574c, logWorn: 0x8a7c6c, endGrain: 0xa3906f,
  rock: [0x7f7d77, 0x8c857a, 0x716e66], rockGain: [0.6, 1.0], rockWorn: 1.15, moss: 0x4f5e33,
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
varying float vFeatureUp;
`;

const VERTEX_MAIN = `
	vFeature = aFeature;
	vFeatureAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
	vFeatureUp = normal.y;
`;

// stone breaks along planes: its light comes partly from the facet under the pixel
const FRAGMENT_NORMAL = `
	if ( vFeature.z < 0.5 ) normal = normalize( mix( normal, normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ), 0.85 ) );
`;

const FRAGMENT_PARS = `
uniform sampler2D uFeatureRock;
uniform sampler2D uFeatureBark;
uniform sampler2D uFeaturePlank;
uniform sampler2D uFeatureNoise;
uniform sampler2D uFeatureLitter;
varying vec4 vFeature;
varying vec3 vFeatureAt;
varying float vFeatureUp;
`;

// every texture is divided by its mean, so it is a pattern around 1 and the vertex colour is the colour; a deck goes dark where tyres bring the dirt over it.
// vFeature.w is how far a point stands out of the ground, 0 to 1: low down, soil lies on a root or a stone, to a line the noise frays.
const FRAGMENT_COLOUR = `
	float fMottle = texture2D( uFeatureNoise, vFeatureAt.xz / 0.9 ).r;
	float fGrain = texture2D( uFeatureNoise, vFeatureAt.xz / 0.21 + 0.4 ).g;
	vec3 fRock = texture2D( uFeatureRock, vFeature.xy ).rgb / vec3( 0.254, 0.263, 0.248 );
	vec3 fBark = texture2D( uFeatureBark, vFeature.xy ).rgb / vec3( 0.18, 0.158, 0.126 );
	vec3 fPlank = texture2D( uFeaturePlank, vFeature.xy ).rgb / vec3( 0.754, 0.714, 0.617 );
	fPlank *= 1.0 - 0.32 * exp( - pow( ( vFeature.x - 0.5 ) / 0.16, 2.0 ) ) * ( 0.5 + fMottle );
	vec3 fPattern = vFeature.z < 0.5 ? mix( vec3( 1.0 ), fRock, 0.85 ) * ( 0.62 + 0.76 * fMottle ) : vFeature.z < 1.5 ? mix( vec3( 1.0 ), fBark, 0.7 ) : fPlank;
	// a root lies half in the ground: soil and old leaves up its flanks, bark only along its back
	float fFoot = vFeature.z < 0.5 ? 0.12 : vFeature.z < 1.5 ? 0.2 : 0.03;
	float fSoiled = 1.0 - smoothstep( fFoot, fFoot + 0.18, vFeature.w + 0.5 * ( fMottle - 0.5 ) + 0.25 * ( fGrain - 0.5 ) );
	vec3 fSoil = vec3( 0.1, 0.06, 0.032 ) * ( 0.7 + 0.6 * fGrain );
	diffuseColor.rgb = mix( diffuseColor.rgb * fPattern, fSoil, fSoiled );
	// leaves come to rest on the level parts of a stone: the litter of the ground, laid as the ground lays it, so a leaf may lie half on each
	vec3 fLitter = texture2D( uFeatureLitter, vFeatureAt.xz / ${TILE.litter.toFixed(1)} ).rgb;
	float fLeaf = clamp( ( sqrt( dot( fLitter, vec3( 0.2126, 0.7152, 0.0722 ) ) ) - 0.14 ) / 0.42, 0.0, 1.0 );
	float fCover = ${LEAVES.toFixed(2)} * ( 1.0 - step( 0.5, vFeature.z ) ) * smoothstep( 0.55, 0.9, vFeatureUp ) * ( 0.3 + 1.4 * texture2D( uFeatureNoise, vFeatureAt.xz / 7.3 ).b );
	diffuseColor.rgb = mix( diffuseColor.rgb, fLitter * vec3( 1.08, 1.0, 0.9 ), smoothstep( 1.0 - fCover - 0.08, 1.0 - fCover + 0.08, mix( 0.08, 0.92, fLeaf ) + 0.2 * ( fGrain - 0.5 ) ) );
	diffuseColor.rgb *= 1.0 - trailContactAt( vFeatureAt );
`;

function featureMaterial(env, contact) {
  const { textures, atmosphere } = env;
  // a bump ends in the ground: drawn a hair nearer, it does not flicker where the two meet
  const material = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  material.name = 'trail-features';
  const uniforms = {
    uFeatureRock: { value: textures.rock },
    uFeatureBark: { value: textures.bark.maple },
    uFeaturePlank: { value: textures.plank },
    uFeatureNoise: { value: textures.noise },
    uFeatureLitter: { value: textures.litter },
    ...contact.uniforms,
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}${contact.glsl}`)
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
  // paint(out, lift, d) gives a colour, uv(s, d, t) texture coordinates, uneven(d) a factor on the height of one vertex.
  function ridge(batch, o, stations, kind, paint, uv, uneven = null) {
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
        const y = footAt(o, s, st[0]) + h * st[3] * lift * (uneven ? uneven(st[0]) : 1) - st[4];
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

  // A root across the tread: polished pale where tyres cross it, bark and soil beside, thick toward its tree, and into the ground at both ends.
  function root(batch, o, rnd) {
    const h = frames[o + 2];
    const lie = Math.tan(clamp(frames[o + 3], -MAX_SKEW, MAX_SKEW));
    const thick = rnd() < 0.5 ? -1 : 1;
    const tread = treadHalf(frames[o]);
    const gain = mix(TINTS.rootGain[0], TINTS.rootGain[1], rnd());
    const bark = colour(TINTS.bark, gain);
    const worn = colour(TINTS.worn, gain);
    const u0 = rnd();
    const stations = middle(lie);
    for (const side of [-1, 1]) {
      const reach = mix(ROOTS.reach[0], ROOTS.reach[1], rnd());
      const girth = side === thick ? ROOTS.girth[0] : ROOTS.girth[1];
      const swing = (rnd() - 0.5) * 2 * ROOTS.swing;
      const mid = EXACT + 0.45 * (reach - EXACT);
      const out = [
        [side * mid, lie * side * mid + swing * 0.35, mix(1, girth, 0.6), mix(1, girth, 0.6), 0],
        [side * reach, lie * side * reach + swing, girth * 0.8, girth * 0.5, h * girth * 0.5 + 0.012],
      ];
      if (side < 0) stations.unshift(out[1], out[0]);
      else stations.push(out[0], out[1]);
    }
    ridge(batch, o, stations, WOOD, (out, lift, d) => {
      const polish = 1 - smoothstep(tread * 0.6, tread + 0.25, Math.abs(d));
      out.copy(bark).lerp(worn, polish * smoothstep(0.45, 0.95, lift));
    }, (s, d, t) => [u0 + t * 0.12, u0 + d / TILE.bark[1]]);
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

  // A stone in the tread. On the wheel line it is the bump of the physics; to either side it runs out as a stone does: off line, lower, and into the ground.
  // slab: m it reaches to either side as one flat stone across the trail, or 0 for a rock.
  function stone(batch, o, rnd, slab) {
    const hw = frames[o + 1];
    const h = frames[o + 2];
    const lie = slab ? 0 : ROCKS.lie * Math.sin(frames[o + 3]);
    const base = colour(TINTS.rock[Math.floor(rnd() * TINTS.rock.length)], mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
    const moss = colour(TINTS.moss);
    const mossy = !slab && rnd() < 0.4 ? mix(0.3, 0.8, rnd()) : 0;
    const mossSide = rnd() < 0.5 ? -1 : 1;
    const u0 = rnd() * 4;
    const v0 = rnd() * 4;
    const stations = middle(lie);
    for (const side of [-1, 1]) {
      const reach = slab || mix(ROCKS.reach[0], ROCKS.reach[1], rnd());
      const swing = slab ? 0 : (rnd() - 0.5) * hw * 0.9;
      const at = (d, off, wide, high, sink) => [side * d, lie * side * d + off, wide, high, sink];
      // the edge of the stone, then its rim just under the ground
      const out = slab
        ? [at(reach, 0, 0.9, 0.82, 0), at(reach + 0.03, 0, 0.82, 0.5, h * 0.5 + 0.012)]
        : [at(reach, swing, mix(0.45, 0.95, rnd()), mix(0.4, 0.85, rnd()), 0), at(reach + 0.03, swing * 1.2, mix(0.35, 0.7, rnd()), 0.25, h * 0.25 + 0.012)];
      if (side < 0) stations.unshift(out[1], out[0]);
      else stations.push(...out);
    }
    ridge(batch, o, stations, STONE, (out, lift, d) => {
      // worn pale on top, moss on the side the tyres leave alone; beyond the wheel line no two facets quite alike
      out.copy(base).multiplyScalar(mix(1, TINTS.rockWorn, smoothstep(0.5, 1, lift)) * (Math.abs(d) > EXACT ? mix(0.82, 1.1, rnd()) : 1));
      if (mossy > 0 && d * mossSide > EXACT) out.lerp(moss, mossy * smoothstep(0.15, 0.5, lift));
    }, (s, d) => [u0 + s / 0.55, v0 + d / 0.55], slab ? null : (d) => (Math.abs(d) > EXACT ? mix(ROCKS.rough[0], ROCKS.rough[1], rnd()) : 1));
  }

  // A loose stone set in the ground beside the wheel line: a low dome of a few facets.
  function cobble(batch, s, d, r, h, rnd) {
    const { sectors } = COBBLES;
    const base = colour(TINTS.rock[Math.floor(rnd() * TINTS.rock.length)], mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
    const turn = rnd() * Math.PI * 2;
    const long = mix(0.6, 1.7, rnd());
    const u0 = rnd() * 4;
    const h0 = course.heading(s);
    // a stone in the tread is stained by the soil it sits in
    base.lerp(colour(TINTS.stain), 0.15 + 0.4 * rnd());
    const first = batch.count;
    const top = floorAt(s, d) + h;
    course.toWorld(s, d, spot);
    tint.copy(base).multiplyScalar(TINTS.rockWorn);
    batch.vertex(spot[0], top, spot[2], tint, u0, u0, STONE);
    // rings of [radius, height, how far the normal leans out]: the shoulder, the edge at the ground, the rim under it; each half a sector on from the last
    const rings = [[0.55, 0.78, 0.5], [0.95, 0.12, 0.95], [1.08, -0.35, 0.95]];
    for (let k = 0; k < rings.length; k++) {
      const [radius, height, out] = rings[k];
      for (let i = 0; i < sectors; i++) {
        const a = turn + ((i + (k % 2) * 0.5) / sectors) * Math.PI * 2;
        const q = radius * r * mix(0.65, 1.3, rnd());
        const ds = Math.cos(a) * q * long;
        const dd = Math.sin(a) * q;
        const y = floorAt(s + ds, d + dd) + h * height * mix(0.8, 1.2, rnd());
        course.toWorld(s + ds, d + dd, spot);
        tint.copy(base).multiplyScalar(mix(0.82, 1.1, rnd()));
        const up = Math.sqrt(1 - out * out);
        batch.vertex(spot[0], y, spot[2], tint, u0 + ds / 0.5, u0 + dd / 0.5, STONE,
          (Math.cos(a) * Math.cos(h0) + Math.sin(a) * Math.sin(h0)) * out, up, (Math.sin(a) * Math.cos(h0) - Math.cos(a) * Math.sin(h0)) * out, Math.max(0, height));
      }
    }
    // the sectors turn from +s toward +d, clockwise seen from above, so each triangle names them the other way round
    for (let i = 0; i < sectors; i++) batch.index.push(first, first + 1 + ((i + 1) % sectors), first + 1 + i);
    for (let k = 0; k < rings.length - 1; k++) {
      const inner = first + 1 + k * sectors;
      const outer = inner + sectors;
      for (let i = 0; i < sectors; i++) {
        const j = (i + 1) % sectors;
        if (k % 2 === 0) batch.index.push(inner + i, inner + j, outer + i, inner + j, outer + j, outer + i);
        else batch.index.push(inner + i, outer + j, outer + i, inner + i, inner + j, outer + j);
      }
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

  // A block of rock standing in the ground: s and d of its middle, m along and across the trail, m it stands over the ground, rad it is turned.
  // level: its top stands over the highest ground under it, as the cap of a ledge does; else each corner stands over its own ground.
  function block(batch, s, d, long, wide, lift, yaw, level, rnd) {
    const base = colour(TINTS.rock[Math.floor(rnd() * TINTS.rock.length)], mix(TINTS.rockGain[0], TINTS.rockGain[1], rnd()));
    const top = base.clone().multiplyScalar(TINTS.rockWorn);
    if (rnd() < 0.45) top.lerp(colour(TINTS.moss), mix(0.3, 0.75, rnd()));
    const dark = base.clone().multiplyScalar(0.8);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const u0 = rnd() * 3;
    const corners = [];
    let high = -Infinity;
    let low = Infinity;
    // back left, front left, front right, back right, with the trail running ahead; no corner quite square
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const along = a * long * mix(0.8, 1.15, rnd());
      const across = b * wide * mix(0.8, 1.15, rnd());
      const ds = (along * cy - across * sy) / 2;
      const dd = (along * sy + across * cy) / 2;
      const g = floorAt(s + ds, d + dd);
      high = Math.max(high, g);
      low = Math.min(low, g);
      corners.push([ds, dd, g]);
    }
    const foot = [];
    const edge = [];
    const head = [];
    const out = [];
    for (const [ds, dd, g] of corners) {
      course.toWorld(s + ds, d + dd, spot);
      foot.push([spot[0], low - BLOCKS.sink, spot[2]]);
      // the top is smaller than the foot and tilted, with a broken edge between them
      const rise = lift * mix(0.55, 1.3, rnd());
      const y = (level ? high : g) + rise;
      const ye = y - rise * mix(0.25, 0.6, rnd());
      const wear = 1 - 2 * mix(0, 0.05, rnd());
      course.toWorld(s + ds * wear, d + dd * wear, spot);
      edge.push([spot[0], ye, spot[2]]);
      const inset = wear - 2 * mix(0.06, 0.17, rnd());
      course.toWorld(s + ds * inset, d + dd * inset, spot);
      head.push([spot[0], y, spot[2]]);
      out.push([(y - g) / SKIRT, (ye - g) / SKIRT, (low - BLOCKS.sink - g) / SKIRT]);
    }
    const uvTop = head.map((p) => [u0 + p[0] / 0.9, u0 + p[2] / 0.9]);
    batch.face([head[0], head[3], head[2], head[1]], top, [uvTop[0], uvTop[3], uvTop[2], uvTop[1]], STONE);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      // the beds of the rock run level: the texture is stretched along the face
      const run = Math.hypot(head[j][0] - head[i][0], head[j][2] - head[i][2]);
      const u1 = u0 + run / 1.6;
      batch.face([head[i], head[j], edge[j], edge[i]], [top, top, base, base], [[u0, head[i][1] * 2.2], [u1, head[j][1] * 2.2], [u1, edge[j][1] * 2.2], [u0, edge[i][1] * 2.2]], STONE, [out[i][0], out[j][0], out[j][1], out[i][1]]);
      batch.face([edge[i], edge[j], foot[j], foot[i]], [base, base, dark, dark], [[u0, edge[i][1] * 2.2], [u1, edge[j][1] * 2.2], [u1, foot[j][1] * 2.2], [u0, foot[i][1] * 2.2]], STONE, [out[i][1], out[j][1], out[j][2], out[i][2]]);
    }
  }

  // The blocks along the lip of a step on one side of the wheel line, lower toward the end of the row, and the loose ones under a big drop.
  function lip(batch, step, side, rnd) {
    const rule = BLOCKS.lip;
    const big = step.h >= rule.big;
    const reach = big ? rule.to : rule.to * 0.55;
    for (let d = rule.from; d < reach;) {
      const wide = mix(rule.wide[0], rule.wide[1], rnd());
      const long = mix(rule.long[0], rule.long[1], rnd()) * (big ? 1 : 0.7);
      // the front of a block stands proud of the face or back from it, its top a little over the lip
      const front = step.s + (rnd() - 0.4) * rule.proud;
      const lift = mix(rule.lift[0], rule.lift[1], rnd()) * (big ? 1 : 0.4) * mix(1, 0.3, smoothstep(0.4, 1, d / reach));
      block(batch, front - long / 2, side * (d + wide / 2), long, wide, lift, (rnd() - 0.5) * 2 * rule.turn, true, rnd);
      d += wide * mix(0.7, 1.05, rnd());
    }
    if (!big) return;
    const loose = BLOCKS.loose;
    for (let i = 0; i < loose.count / 2; i++) {
      const size = mix(loose.size[0], loose.size[1], rnd());
      block(batch, step.s + mix(loose.s[0], loose.s[1], rnd()), side * mix(loose.d[0], loose.d[1], rnd()), size * mix(0.8, 1.4, rnd()), size, mix(loose.lift[0], loose.lift[1], rnd()), rnd() * Math.PI, false, rnd);
    }
  }

  // The slabs of bedrock that stand out along one side of the rock slab.
  function flank(batch, f, side, rnd) {
    const rule = BLOCKS.side;
    for (let i = 0; i < rule.count; i++) {
      const s = mix(f.s0 + 0.3, f.s1 - 0.6, (i + rnd()) / rule.count);
      block(batch, s, side * mix(rule.d[0], rule.d[1], rnd()), mix(rule.long[0], rule.long[1], rnd()), mix(rule.wide[0], rule.wide[1], rnd()), mix(rule.lift[0], rule.lift[1], rnd()), (rnd() - 0.5) * 0.5, false, rnd);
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
            const r = mix(COBBLES.r[0], COBBLES.r[1], rnd() * rnd());
            const d = (rnd() < 0.5 ? -1 : 1) * mix(Math.max(COBBLES.d[0], EXACT + 0.02 + r * 1.3), COBBLES.d[1], rnd() * rnd());
            cobble(batch, s, d, r, r * mix(0.3, 0.6, rnd()), rnd);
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

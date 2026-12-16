// Owner: W6. The floor and the eye-level band: ferns, saplings and shrubs, loose leaves on the tread, boulders with moss and fallen trunks.

import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Vector2, Vector3 } from 'three';
import { BOULDER_SINK, DRAWN, RECORD, TINTS, TRIANGLES } from './scatter.js';
import { ATLAS, TILE, tileUV } from './textures.js';
import { TIERS } from './tiers.js';
import { lcg } from './rng.js';
import { FERN, LEAF } from './foliage.js';
import { BROOK } from './course-data.js';

const STEP = 4; // m the bike rides between refills
const FADE = 0.72; // share of a kind's range at which it starts to shrink away
const WAKE = [0.12, 8]; // m a plant beside the tread leans away from the bike, reached at this speed in m/s
const LIFT = 0.015; // m a loose leaf lies above the ground it was placed on
const KINDS = ['fern', 'sapling', 'leafPile', 'boulder', 'log'];

const mix = (a, b, t) => a + (b - a) * t;
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// Card geometry for the leaf material from a list of quads; a quad is four corners [x, y, z, u, v, free] with its normal, centre and seed.
function cardGeometry(quads) {
  const n = quads.length;
  const position = new Float32Array(n * 12);
  const normal = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const aCard = new Float32Array(n * 16);
  const aShade = new Float32Array(n * 8);
  const index = [];
  quads.forEach((quad, q) => {
    quad.corners.forEach((corner, v) => {
      const i = q * 4 + v;
      position.set(corner.slice(0, 3), i * 3);
      normal.set(quad.normal, i * 3);
      uv.set(corner.slice(3, 5), i * 2);
      aCard.set([...quad.centre, quad.seed], i * 4);
      aShade.set([1, corner[5]], i * 2);
    });
    index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('aCard', new BufferAttribute(aCard, 4));
  geometry.setAttribute('aShade', new BufferAttribute(aShade, 2));
  geometry.setIndex(index);
  return geometry;
}

// A fern of height 1: fronds that leave the crown steeply, arch over and hang at the tip. Two quads to a frond, so none is one flat card.
export function fernGeometry(seed = 7) {
  const rng = lcg(seed * 613 + 11);
  const tiles = ATLAS.fern.map((t) => tileUV(t));
  const quads = [];
  const fronds = 14;
  for (let f = 0; f < fronds; f++) {
    const inner = f >= 10; // the last few stand nearly upright in the middle
    const a = f * 2.399 + (rng() - 0.5) * 0.4;
    const dir = [Math.cos(a), 0, Math.sin(a)];
    const side = [-dir[2], 0, dir[0]];
    const long = inner ? mix(0.55, 0.7, rng()) : mix(0.85, 1.15, rng());
    const half = long * mix(0.1, 0.135, rng());
    const base = [dir[0] * 0.04, 0, dir[2] * 0.04];
    const knee = [base[0] + dir[0] * long * (inner ? 0.12 : 0.36), long * (inner ? 0.6 : 0.62), base[2] + dir[2] * long * (inner ? 0.12 : 0.36)];
    const tip = [base[0] + dir[0] * long * (inner ? 0.3 : 0.95), long * (inner ? 1.05 : mix(0.42, 0.72, rng())), base[2] + dir[2] * long * (inner ? 0.3 : 0.95)];
    const [u0, v0, u1, v1] = tiles[f % 2];
    const vm = (v0 + v1) / 2;
    const tw = (rng() - 0.5) * 0.3 * half; // a frond is twisted a little along its length
    const at = (p, s, lift) => [p[0] + side[0] * s * half, p[1] + lift, p[2] + side[2] * s * half];
    // the rising half of a frond faces out, the hanging half faces the sky
    const seedOf = rng();
    quads.push({ corners: [[...at(base, -0.4, 0), u0, v1, 0], [...at(base, 0.4, 0), u1, v1, 0], [...at(knee, 1, tw), u1, vm, 0.55], [...at(knee, -1, -tw), u0, vm, 0.55]], normal: unit([-dir[0] * 0.7, 0.7, -dir[2] * 0.7]), centre: [0, 0.25, 0], seed: seedOf });
    quads.push({ corners: [[...at(knee, -1, -tw), u0, vm, 0.55], [...at(knee, 1, tw), u1, vm, 0.55], [...at(tip, 0.8, -tw), u1, v0, 1], [...at(tip, -0.8, tw), u0, v0, 1]], normal: unit([dir[0] * 0.3, 1, dir[2] * 0.3]), centre: [0, 0.25, 0], seed: seedOf });
  }
  return cardGeometry(quads);
}

// Marks the first n numbers of an instance buffer for the next upload.
function sent(attribute, n) {
  // one range an attribute, kept: a refill makes nothing new
  let range = RANGES.get(attribute);
  if (!range) RANGES.set(attribute, (range = { start: 0, count: 0 }));
  range.start = 0;
  range.count = n;
  attribute.updateRanges.length = 0;
  attribute.updateRanges.push(range);
  attribute.needsUpdate = true;
}
const RANGES = new WeakMap();

// A sapling of height 1: a thin stem with three twigs, and sprays of leaves that lie nearly level at the twig ends, as striped maple and young beech hold them.
export function saplingGeometry(seed = 7) {
  const rng = lcg(seed * 613 + 23);
  const tiles = [tileUV(ATLAS.ovalSparse), tileUV(ATLAS.mapleSparse), tileUV(ATLAS.oval[0])];
  const quads = [];
  const stem = { position: [], normal: [], index: [] };
  const twig = (path, radii) => {
    const first = stem.position.length / 3;
    path.forEach((p, i) => {
      for (let j = 0; j < 3; j++) {
        const a = (j / 3) * 2 * Math.PI;
        stem.position.push(p[0] + Math.cos(a) * radii[i], p[1], p[2] + Math.sin(a) * radii[i]);
        stem.normal.push(Math.cos(a), 0, Math.sin(a));
      }
    });
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = 0; j < 3; j++) {
        const a = first + i * 3 + j;
        const b = first + i * 3 + ((j + 1) % 3);
        stem.index.push(a, b, b + 3, a, b + 3, a + 3);
      }
    }
  };
  twig([[0, -0.05, 0], [0.03, 0.5, 0.02], [-0.01, 0.98, 0.04]], [0.013, 0.009, 0.003]);
  const ends = [[-0.01, 0.98, 0.04]];
  for (let t = 0; t < 3; t++) {
    const a = t * 2.2 + rng();
    // the lowest twig starts a quarter of the way up and reaches furthest: leaves from the knee to the tip, not a ball on a stick
    const y = mix(0.24, 0.7, (t + rng() * 0.5) / 3);
    const reach = mix(0.52, 0.32, t / 2) * mix(0.85, 1.15, rng());
    const end = [Math.cos(a) * reach, y + reach * 0.3, Math.sin(a) * reach];
    twig([[0.02, y, 0.02], end], [0.006, 0.002]);
    ends.push(end);
  }
  const cardAt = (centre, half, face, tile, spin) => {
    const e1 = unit([face[1], -face[0], 0].every((v) => Math.abs(v) < 1e-6) ? [1, 0, 0] : [face[1] + 1e-3, -face[0], 0]);
    const e2 = [face[1] * e1[2] - face[2] * e1[1], face[2] * e1[0] - face[0] * e1[2], face[0] * e1[1] - face[1] * e1[0]];
    const r = [0, 1, 2].map((i) => (e1[i] * Math.cos(spin) + e2[i] * Math.sin(spin)) * half);
    const u = [0, 1, 2].map((i) => (e2[i] * Math.cos(spin) - e1[i] * Math.sin(spin)) * half);
    const [u0, v0, u1, v1] = tile;
    const corner = (sx, sy) => [centre[0] + sx * r[0] + sy * u[0], centre[1] + sx * r[1] + sy * u[1], centre[2] + sx * r[2] + sy * u[2], sx < 0 ? u0 : u1, sy < 0 ? v1 : v0, 0.4 + 0.6 * rng()];
    quads.push({ corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], normal: unit([face[0] * 0.3, 1, face[2] * 0.3]), centre, seed: rng() });
  };
  // level sprays at the twig ends and the top, and three that stand so the plant has leaves from the side too
  ends.forEach((end, e) => {
    for (let c = 0; c < (e === 0 ? 2 : 1); c++) {
      const tilt = unit([(rng() - 0.5) * 0.7, 1, (rng() - 0.5) * 0.7]);
      cardAt([end[0] + (rng() - 0.5) * 0.08, end[1] - 0.02 - 0.07 * c, end[2] + (rng() - 0.5) * 0.08], mix(0.25, 0.33, rng()) * (e === 0 ? 1 : 1.2), tilt, tiles[(e + c) % 2], rng() * 6.28);
    }
  });
  for (let c = 0; c < 4; c++) {
    const a = c * 1.7 + rng();
    const end = ends[c % ends.length];
    cardAt([end[0] * 0.55, end[1] - 0.12, end[2] * 0.55], mix(0.25, 0.34, rng()), unit([Math.cos(a), 0.25, Math.sin(a)]), tiles[c % 3], (rng() - 0.5) * 0.6);
  }
  const wood = new BufferGeometry();
  wood.setAttribute('position', new BufferAttribute(new Float32Array(stem.position), 3));
  wood.setAttribute('normal', new BufferAttribute(new Float32Array(stem.normal), 3));
  wood.setIndex(stem.index);
  return { stem: wood, cards: cardGeometry(quads), stemTriangles: stem.index.length / 3, cardCount: quads.length };
}

// A stone of radius 1: a ball of 80 faces pushed in and out, with flat-ish faces. aMoss says how readily moss sits on a vertex.
export function boulderGeometry(seed = 7) {
  const rng = lcg(seed * 613 + 37);
  const t = (1 + Math.sqrt(5)) / 2;
  let points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!mids.has(key)) {
      mids.set(key, points.length);
      points.push(unit([points[a][0] + points[b][0], points[a][1] + points[b][1], points[a][2] + points[b][2]]));
    }
    return mids.get(key);
  };
  faces = faces.flatMap(([a, b, c]) => {
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
  });
  // a glacial stone: rounded by long wear into a few broad swellings, flatter on top and wider low down; no facets
  const phase = [0, 1, 2, 3].map(() => 2 * Math.PI * rng());
  points = points.map((p) => {
    const swell = 0.09 * Math.sin(2.1 * p[0] + phase[0]) * Math.cos(1.7 * p[2] + phase[1]) + 0.07 * Math.sin(2.9 * p[1] + 1.3 * p[0] + phase[2]) + 0.05 * Math.cos(2.3 * p[2] - 1.1 * p[1] + phase[3]);
    const r = (0.94 + swell + 0.025 * (rng() - 0.5)) * (p[1] > 0.3 ? 1 - 0.14 * (p[1] - 0.3) : 1 + 0.05 * Math.min(1, -p[1]));
    return [p[0] * r, p[1] * r, p[2] * r];
  });
  const faceNormal = (A, B, C) => unit([(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])]);
  // normals of the rounded stone: the mean of the faces round a corner, with a little of each face so the wear still reads
  const smooth = points.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) {
    const n = faceNormal(points[a], points[b], points[c]);
    for (const k of [a, b, c]) for (let j = 0; j < 3; j++) smooth[k][j] += n[j];
  }
  const position = [];
  const normal = [];
  const uv = [];
  const moss = [];
  const mossAt = points.map((p, k) => Math.min(1, Math.max(0, 0.42 + 0.58 * unit(smooth[k])[1] + 0.2 * (rng() - 0.5))));
  for (const [a, b, c] of faces) {
    const flat = faceNormal(points[a], points[b], points[c]);
    for (const k of [a, b, c]) {
      const P = points[k];
      const round = unit(smooth[k]);
      const n = unit([flat[0] * 0.12 + round[0] * 0.88, flat[1] * 0.12 + round[1] * 0.88, flat[2] * 0.12 + round[2] * 0.88]);
      position.push(P[0], P[1], P[2]);
      normal.push(n[0], n[1], n[2]);
      uv.push((P[0] + 0.5 * P[2]) / TILE.rock, (P[1] + 0.5 * P[2]) / TILE.rock);
      moss.push(mossAt[k]);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('aMoss', new BufferAttribute(new Float32Array(moss), 1));
  return geometry;
}

// A fallen trunk of length 1 and radius 1 along X, with sawn ends. Moss takes its upper side.
export function logGeometry(seed = 7) {
  const rng = lcg(seed * 613 + 41);
  const position = [];
  const normal = [];
  const uv = [];
  const moss = [];
  const index = [];
  const sides = 8;
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const x = i / (rings - 1) - 0.5;
    const r = mix(1.05, 0.82, i / (rings - 1)) * mix(0.94, 1.06, rng());
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * 2 * Math.PI;
      position.push(x, Math.cos(a) * r, Math.sin(a) * r);
      normal.push(0, Math.cos(a), Math.sin(a));
      uv.push(j / sides, i);
      moss.push(Math.min(1, Math.max(0, 0.5 + 0.5 * Math.cos(a) + 0.3 * (rng() - 0.5))));
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  // the sawn ends: fans, pale where the wood shows
  for (const end of [0, 1]) {
    const x = end - 0.5;
    const r = end ? 0.82 : 1.05;
    const first = position.length / 3;
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * 2 * Math.PI;
      position.push(x, Math.cos(a) * r, Math.sin(a) * r);
      normal.push(end ? 1 : -1, 0, 0);
      uv.push(0.5 + 0.08 * Math.cos(a), 0.5 + 0.08 * Math.sin(a));
      moss.push(0);
    }
    for (let j = 1; j < sides - 1; j++) index.push(first, end ? first + j + 1 : first + j, end ? first + j : first + j + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('aMoss', new BufferAttribute(new Float32Array(moss), 1));
  geometry.setIndex(index);
  return geometry;
}

// One leaf lying flat: a unit quad in the XZ plane.
function leafGeometry() {
  const corners = [[-0.5, 0, 0.5, 0, 1, 0], [0.5, 0, 0.5, 1, 1, 0], [0.5, 0, -0.5, 1, 0, 0], [-0.5, 0, -0.5, 0, 0, 0]];
  return cardGeometry([{ corners, normal: [0, 1, 0], centre: [0, 0, 0], seed: 0.5 }]);
}

// The solid things shrink into the ground at the end of their range, and stone and fallen wood carry moss: aStone is [moss share, tone] per instance.
function solidShader(shader, uniforms, mossy) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nuniform vec3 uBikePos;\nuniform vec2 uRange;\n${mossy ? 'attribute float aMoss;\nattribute vec2 aStone;\nvarying vec2 vStone;\nvarying float vRise;' : ''}`)
    .replace('#include <begin_vertex>', `vec3 transformed = position;
	#ifdef USE_INSTANCING
		transformed *= 1.0 - smoothstep( uRange.x, uRange.y, distance( ( modelMatrix * instanceMatrix[ 3 ] ).xz, uBikePos.xz ) );
	#endif
	${mossy ? 'vStone = vec2( smoothstep( 0.95 - 0.55 * aStone.x, 1.2 - 0.55 * aStone.x, aMoss ), aStone.y );\n\tvRise = position.y;' : ''}`);
  if (!mossy) return;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D uMoss;\nvarying vec2 vStone;\nvarying float vRise;')
    .replace('#include <map_fragment>', `#include <map_fragment>
	vec3 trailMoss = texture2D( uMoss, 1.7 * vMapUv ).rgb;
	// moss is darker than the map on a lit stone and broken where the stone shows through
	diffuseColor.rgb = mix( diffuseColor.rgb * vStone.y, mix( trailMoss, diffuseColor.rgb, 0.2 ) * 0.7, vStone.x * smoothstep( 0.25, 0.6, vStone.x + 1.2 * ( trailMoss.g - 0.3 ) ) );
	// the foot stays damp and dark where it meets the soil
	diffuseColor.rgb *= mix( 0.45, 1.0, smoothstep( - 0.55, 0.25, vRise + 0.3 * ( trailMoss.g - 0.3 ) ) );`);
}

// first record whose X is not under x
function firstFrom(list, x) {
  let lo = 0;
  let hi = list.length / RECORD;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid * RECORD] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createCover(env) {
  const { scatter, textures, atmosphere, foliage } = env;
  const group = new Group();
  group.name = 'trail-cover';
  const base = TIERS[env.tier] || TIERS.desktop;
  let cover = base.cover;
  const shared = atmosphere ? atmosphere.uniforms : { uBikePos: { value: new Vector3() } };
  const layers = []; // one per mesh: { kind, mesh, triangles, extra: per-instance attributes besides the matrix }
  const data = {}; // per kind: matrices, colours and the like of every record
  const fades = {}; // per kind: the uniform that holds where it shrinks away
  const disposables = [];
  const at = [0, 0, 0];
  let lastCell = null;
  let dirty = true;
  // X of the brook, which runs across the trail: a stone in it or on its banks is wet
  const brookX = env.course && env.course.toWorld ? env.course.toWorld(BROOK.s, 0, [0, 0, 0])[0] : Infinity;

  const rangeOf = (kind) => DRAWN.range[kind] * (DRAWN.scaled.includes(kind) ? cover : 1);
  const setFades = () => {
    for (const kind of KINDS) fades[kind].value.set(FADE * rangeOf(kind), rangeOf(kind) - STEP);
  };

  function* prepare() {
    const tints = TINTS.map((name) => LEAF[name].map((hex) => new Color(hex)));
    const fern = new Color(FERN).toArray();
    for (const kind of KINDS) {
      const list = scatter.cover[kind];
      const n = list.length / RECORD;
      const matrices = new Float32Array(n * 16);
      const colours = new Float32Array(n * 3);
      const extra = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const o = i * RECORD;
        const yaw = list[o + 3];
        const s = list[o + 4];
        const c = Math.cos(yaw);
        const sn = Math.sin(yaw);
        let sx = s;
        let sy = s;
        let sz = s;
        let y = list[o + 1];
        if (kind === 'boulder') {
          sy = s * list[o + 5];
          y += sy - BOULDER_SINK * s;
          // darker than the bare rock texture, and darker still and with less moss where the brook keeps it wet
          const wet = 1 - Math.min(1, Math.max(0, (Math.abs(list[o] - brookX) - BROOK.width / 2) / 2.5));
          extra.set([list[o + 6] * (1 - 0.6 * wet), (0.6 + 0.32 * list[o + 7]) * (1 - 0.4 * wet)], i * 2);
        } else if (kind === 'log') {
          sy = sz = list[o + 5];
          y += 0.55 * sy;
          extra.set([0.35 + 0.5 * list[o + 7], 0.55 + 0.25 * list[o + 7]], i * 2);
        } else if (kind === 'leafPile') {
          y += LIFT;
          // the quad is larger than the leaf on it
          sx = sy = sz = 0.85 * s;
        } else if (kind === 'sapling') {
          // a tall sapling is slimmer for its height than a seedling
          sx = sz = s * mix(1.15, 0.8, Math.min(1, s / 3));
        } else {
          // a fern is wider than it is tall
          sx = sz = s * 1.25;
        }
        // local +X turns toward (cos yaw, 0, -sin yaw)
        matrices.set([c * sx, 0, -sn * sx, 0, 0, sy, 0, 0, sn * sz, 0, c * sz, 0, list[o], y, list[o + 2], 1], i * 16);
        const tint = list[o + 6];
        const pair = tints[Math.min(tints.length - 1, Math.max(0, Math.floor(tint)))];
        const shade = tint - Math.floor(tint);
        const colour = [mix(pair[0].r, pair[1].r, shade), mix(pair[0].g, pair[1].g, shade), mix(pair[0].b, pair[1].b, shade)];
        // a fern is the tan of a dead frond, leaning toward what its record says
        if (kind === 'fern') for (let j = 0; j < 3; j++) colour[j] = mix(fern[j] * (0.75 + 0.5 * shade), colour[j], 0.3);
        // a leaf on the ground has dried and dulled
        if (kind === 'leafPile') for (let j = 0; j < 3; j++) colour[j] = 0.8 * mix(colour[j], fern[j], 0.35);
        colours.set(colour, i * 3);
        if (i % 500 === 499) yield 0.5 * (KINDS.indexOf(kind) + i / n) / KINDS.length;
      }
      // the most a refill can hold on this tier: the fullest window of its width, wherever the bike is, at the widest range the ladder gives back
      let most = 0;
      const width = 2 * Math.max(rangeOf(kind), DRAWN.range[kind] * (DRAWN.scaled.includes(kind) ? base.cover : 1));
      for (let lo = 0, hi = 0; lo < n; lo++) {
        while (hi < n && list[hi * RECORD] < list[lo * RECORD] + width) hi++;
        most = Math.max(most, hi - lo);
      }
      data[kind] = { list, n, matrices, colours, extra, capacity: Math.max(4, most) };
      fades[kind] = { value: new Vector2() };
      yield 0.5 * (KINDS.indexOf(kind) + 1) / KINDS.length;
    }
    setFades();

    const instanced = (kind, name, geometry, material, triangles, { colour = false, stone = false } = {}) => {
      const capacity = data[kind].capacity;
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.name = `trail-${name}`;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      if (colour) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3).setUsage(DynamicDrawUsage);
      if (stone) geometry.setAttribute('aStone', new InstancedBufferAttribute(new Float32Array(capacity * 2).fill(1), 2).setUsage(DynamicDrawUsage));
      mesh.frustumCulled = false;
      mesh.count = 0;
      group.add(mesh);
      disposables.push(geometry, material, mesh);
      layers.push({ kind, mesh, triangles, colour, stone, drawn: 0 });
      return mesh;
    };
    const solid = (options, mossy) => {
      const material = new MeshLambertMaterial(options);
      const uniforms = { uBikePos: shared.uBikePos, uRange: mossy === 'log' ? fades.log : mossy ? fades.boulder : fades.sapling, uMoss: { value: textures.moss } };
      material.onBeforeCompile = mossy ? (shader) => solidShader(shader, uniforms, true) : (shader) => solidShader(shader, uniforms, false);
      if (atmosphere) atmosphere.attach(material);
      return material;
    };

    const ferns = foliage.material({ wind: true, wake: true, clear: true, fade: true, front: 0.7, through: 0.8, flutter: 0.03 });
    ferns.uniforms.uFade = fades.fern;
    instanced('fern', 'ferns', fernGeometry(scatter.seed), ferns, 56, { colour: true });
    yield 0.6;
    const sapling = saplingGeometry(scatter.seed);
    const sprays = foliage.material({ wind: true, wake: true, clear: true, fade: true, edge: true, front: 0.65, through: 1, flutter: 0.035 });
    sprays.uniforms.uFade = fades.sapling;
    instanced('sapling', 'sapling-leaves', sapling.cards, sprays, sapling.cardCount * 2, { colour: true }).renderOrder = 2;
    instanced('sapling', 'sapling-stems', sapling.stem, solid({ color: 0x4a4038 }, false), sapling.stemTriangles);
    yield 0.7;
    const loose = foliage.material({ single: true, fade: true, front: 0.8, through: 0 });
    loose.uniforms.uFade = fades.leafPile;
    loose.polygonOffset = true;
    loose.polygonOffsetFactor = -2;
    loose.polygonOffsetUnits = -4;
    instanced('leafPile', 'tread-leaves', leafGeometry(), loose, 2, { colour: true });
    yield 0.8;
    instanced('boulder', 'boulders', boulderGeometry(scatter.seed), solid({ map: textures.rock }, 'boulder'), 80, { stone: true });
    yield 0.9;
    instanced('log', 'logs', logGeometry(scatter.seed), solid({ map: textures.bark.maple }, 'log'), 80, { stone: true });
    for (const layer of layers) layer.wake = layer.mesh.material.uniforms && layer.mesh.material.defines && 'WAKE' in layer.mesh.material.defines ? layer.mesh.material.uniforms.uCard.value : null;
  }

  // Fills the instance buffers with the cover within each kind's range of the bike.
  function refill(x, z) {
    for (const layer of layers) {
      const { list, matrices, colours, extra, capacity } = data[layer.kind];
      const range = rangeOf(layer.kind);
      const m = layer.mesh.instanceMatrix.array;
      const c = layer.colour ? layer.mesh.instanceColor.array : null;
      const st = layer.stone ? layer.mesh.geometry.attributes.aStone.array : null;
      let n = 0;
      for (let i = firstFrom(list, x - range), e = firstFrom(list, x + range); i < e && n < capacity; i++) {
        if (Math.hypot(list[i * RECORD] - x, list[i * RECORD + 2] - z) > range) continue;
        for (let j = 0; j < 16; j++) m[n * 16 + j] = matrices[i * 16 + j];
        if (c) for (let j = 0; j < 3; j++) c[n * 3 + j] = colours[i * 3 + j];
        if (st) {
          st[n * 2] = extra[i * 2];
          st[n * 2 + 1] = extra[i * 2 + 1];
        }
        n++;
      }
      layer.drawn = layer.mesh.count = n;
      layer.mesh.visible = n > 0;
      sent(layer.mesh.instanceMatrix, n * 16);
      if (c) sent(layer.mesh.instanceColor, n * 3);
      if (st) sent(layer.mesh.geometry.attributes.aStone, n * 2);
    }
  }

  return {
    group,
    prepare,
    update(dtScene, pose, camera) {
      if (!pose || !Number.isFinite(pose.sRef) || !layers.length) return;
      const lean = WAKE[0] * Math.min(1, Math.abs(pose.speed || 0) / WAKE[1]);
      for (const layer of layers) if (layer.wake) layer.wake.w = lean;
      // where the bike is in the world: the pose matrix places the bike's own coordinates, which run along the course
      env.course.toWorld(pose.sRef, 0, at);
      const cell = Math.floor(at[0] / STEP);
      if (cell === lastCell && !dirty) return;
      lastCell = cell;
      dirty = false;
      refill(at[0], at[2]);
    },
    // state: the settings of the ladder in tiers.js; cover is the one this layer follows, a factor on the range of ferns, saplings and loose leaves
    apply(next = {}) {
      const preset = TIERS[next.tier] || base;
      cover = Number.isFinite(next.cover) ? next.cover : preset.cover;
      if (layers.length) setFades();
      dirty = true;
    },
    counts() {
      let calls = 0;
      let triangles = 0;
      for (const layer of layers) {
        if (layer.drawn > 0) {
          calls++;
          triangles += layer.drawn * layer.triangles;
        }
      }
      return { calls, triangles };
    },
    dispose() {
      for (const item of disposables) item.dispose();
      disposables.length = 0;
      layers.length = 0;
      group.clear();
    },
  };
}

// Owner: fiona strands. Her head as it was fitted: the file of its strands and of the skin under them, read, set on the bones of skeleton.js and
// handed on in the figure's own bind space, so that one set of bone matrices moves head and body alike.

import { BufferAttribute, BufferGeometry, SkinnedMesh, Sphere, Vector3, Vector4 } from 'three';
import { ATLAS, SURFACES, surfacesOf } from './atlas.js';
import { PART, bindPose } from './shape.js';
import { DIMS, restWorld } from './skeleton.js';

export const HEAD = {
  // the data beside the dog modules: the strands (raw or gzipped, told apart by their first bytes) and the numbers that go with them
  file: 'head.bin',
  meta: 'head.json',
  // The file's frame: eye spacings, x ahead, y up, z to her right, its origin midway between the pupils. unit: metres an eye spacing; at: that
  // origin at the rest pose, both as the skeleton has her eyes; tilt: the turn (degrees, nose up) that lays the bridge of the muzzle and the tip
  // of the nose along the model's own
  unit: 2 * DIMS.eye[2],
  at: [DIMS.head[0] + DIMS.eye[0], DIMS.head[1] + DIMS.eye[1], 0],
  tilt: -2.4,
  // the strands were fitted at this many pixels an eye spacing with this much added to their variance (px²): that much is their own size
  fit: [262, 0.22],
  still: 2e-5, // m, less than this of a smile is none
  // the inner end of her right brow, how far the hair there goes when she raises it, and how wide about it (eye spacings)
  // what of her head keeps the light off her throat, as two balls: middle and radius (eye spacings)
  over: [[0.12, -0.52, 0, 0.46], [-0.55, -0.42, 0, 0.62]],
  brow: { at: [0.074, 0.262, 0.25], up: [-0.024, 0.076, -0.008], wide: 0.13 },
  // between these heights (eye spacings) an ear's strands change over from its first bone to its second
  ear: [-0.2, -0.75],
  // the black locks behind the corners of her jaw, which the file gives no more than this share in an ear, hang from under it: between these heights
  // (eye spacings) they go over to the ear, or they stand off her throat as stiff flaps when she looks up
  lock: { ear: 0.2, down: [-0.6, -0.85] },
  // the skin under the strands is seen through gaps only: its triangles are merged in cells this wide (eye spacings), the first size close to the
  // eyes, whose rims it has to keep to (nearer than orbit), the second elsewhere. A skin of no more triangles than most stays as it is
  cell: { desktop: [0.035, 0.08], phone: [0.035, 0.08], low: [0.05, 0.11] },
  orbit: 0.36,
  most: 12000,
  // how wet a strand is where the file does not say: black fur, the grey below which it counts as black (sRGB)
  gloss: [0.25, 0.3],
  // where an eye spacing is fewer pixels than this in the picture, her bare parts are drawn with their triangles merged once more, in cells of so many
  // eye spacings: the skin under her hair, her nose and mouth, her eyes with their lids
  small: 30,
  // and under this many the rims of her lids are thinner than a pixel and are not drawn
  tiny: 16,
  merged: { skin: 0.16, face: 0.09, eye: 0.06, lid: 0.06 },
};

const LEN = [0.005, 0.2]; // what a length byte spans, eye spacings, by ratios
const WID = [0.0005, 0.03];
const RAD = Math.PI / 180;

// The bytes of a file that may be gzipped. A browser without the decompressor can still read a raw file.
export async function unpack(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream === 'undefined') throw new Error('strand file: this browser cannot unpack gzip');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

// Her head's file and its numbers, fetched from beside the dog modules: { file, meta }, or null if they cannot be had, and she keeps the
// modelled head. bin, json: other addresses, for a lab.
export async function loadHead({ bin = null, json = null } = {}) {
  if (typeof document === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const [data, meta] = await Promise.all([[bin, HEAD.file], [json, HEAD.meta]].map(async ([url, name]) => {
      const response = await fetch(url || new URL(`./${name}`, import.meta.url));
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return name === HEAD.meta ? response.json() : response.arrayBuffer();
    }));
    return { file: parseHead(await unpack(data)), meta };
  } catch (error) {
    console.warn('trail dog: the fitted head did not load, she keeps the modelled one', error);
    return null;
  }
}

// The blocks of a strand file as typed arrays, still in the file's numbers. STR2 adds lid and gloss; for STR1 they are null. extra: the bytes after
// the last block, which belong to eyes.js, or null.
export function parseHead(data) {
  let bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 16) throw new Error('strand file: too short');
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const version = ['STR1', 'STR2', 'STR3'].indexOf(magic) + 1;
  if (!version) throw new Error(`strand file: unknown kind "${magic}"`);
  // the views below need their place in the buffer to be a multiple of their size
  if (bytes.byteOffset % 4) bytes = bytes.slice();
  const head = new Uint32Array(bytes.buffer, bytes.byteOffset + 4, 3);
  const [count, vertices, triangles] = head;
  let at = 16;
  const take = (Type, n) => {
    const size = n * Type.BYTES_PER_ELEMENT;
    if (at + size > bytes.length) throw new Error('strand file: cut short');
    const out = new Type(bytes.buffer, bytes.byteOffset + at, n);
    at += (size + 3) & ~3;
    return out;
  };
  const out = {
    version, count,
    position: take(Int16Array, count * 3),
    direction: take(Int8Array, count * 2),
    normal: take(Int8Array, count * 2),
    length: take(Uint8Array, count),
    width: take(Uint8Array, count),
    opacity: take(Uint8Array, count),
    colour: take(Uint8Array, count * 3),
    ear: take(Int8Array, count),
    jaw: take(Uint8Array, count),
    smile: take(Int8Array, count * 3),
    lid: version > 1 ? take(Int8Array, count) : null,
    gloss: version > 1 ? take(Uint8Array, count) : null,
  };
  out.skin = {
    vertices, triangles,
    position: take(Int16Array, vertices * 3),
    colour: take(Uint8Array, vertices * 3),
    ear: take(Int8Array, vertices),
    jaw: take(Uint8Array, vertices),
    smile: version > 2 ? take(Int8Array, vertices * 3) : null, // how far her smile moves it
    index: take(Uint16Array, triangles * 3),
  };
  out.extra = at < bytes.length ? bytes.subarray(at) : null;
  return out;
}

export const lengthOf = (byte) => LEN[0] * Math.pow(LEN[1] / LEN[0], byte / 255);
export const widthOf = (byte) => WID[0] * Math.pow(WID[1] / WID[0], byte / 255);

// A direction from its two numbers on the unfolded octahedron (-1 to 1), and back.
export function octOut(x, y, out) {
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) {
    const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);
    y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1);
    x = ox;
  }
  const l = Math.sqrt(x * x + y * y + z * z) || 1;
  out[0] = x / l;
  out[1] = y / l;
  out[2] = z / l;
  return out;
}
export function octIn(x, y, z, out) {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let a = x / s;
  let b = y / s;
  if (z < 0) {
    const c = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1);
    b = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1);
    a = c;
  }
  out[0] = a;
  out[1] = b;
  return out;
}

// Where the file's frame lies in the figure: its turn as cosine and sine, its origin and its size.
export function headPlace(meta = null) {
  const p = (meta && meta.place) || HEAD;
  const a = p.tilt * RAD;
  return { c: Math.cos(a), s: Math.sin(a), at: p.at, unit: p.unit };
}

// Four by four numbers (column major) that take the file's frame to the figure's rest pose.
export function headMatrix(meta = null) {
  const { c, s, at, unit } = headPlace(meta);
  return [c * unit, s * unit, 0, 0, -s * unit, c * unit, 0, 0, 0, 0, unit, 0, at[0], at[1], at[2], 1];
}

// The bones and shares of a place on the head. y: its height in the file's frame; ear: -1 to 1, minus is her left; jaw: 0 to 1.
function shares(bones, y, ear, jaw, si, sw) {
  const e = Math.min(1, Math.abs(ear));
  const t = Math.min(1, Math.max(0, (HEAD.ear[0] - y) / (HEAD.ear[0] - HEAD.ear[1])));
  const low = t * t * (3 - 2 * t);
  const side = ear < 0 ? bones.left : bones.right;
  const j = Math.min(1, jaw) * (1 - e);
  si[0] = bones.head;
  si[1] = bones.jaw;
  si[2] = side[0];
  si[3] = side[1];
  sw[0] = 1 - e - j;
  sw[1] = j;
  sw[2] = e * (1 - low);
  sw[3] = e * low;
}

// Between the bind pose, where the jaw hangs open, and the rest pose, where it is shut: rest does to a point what the bones do to it at rest,
// back undoes it. w: the jaw's share; p, d, n: a place and two directions, changed in place. turn: rest in numbers, [cosine, sine, x, y].
export function jawTurn(skeleton) {
  const bind = bindPose(skeleton);
  const j = skeleton.index.jaw;
  const rest = restWorld(skeleton).jaw;
  const at = bind.wp[j];
  const q = bind.wq[j];
  // the jaw turns about z alone; back from bind to rest is the other way round
  const a = -2 * Math.atan2(q[2], q[3]);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const tx = rest[0] - (c * at[0] - s * at[1]);
  const ty = rest[1] - (s * at[0] + c * at[1]);
  const to = (v, m0, m1, x, y) => {
    v[0] = m0 * x - m1 * y;
    v[1] = m1 * x + m0 * y;
  };
  return {
    turn: [c, s, tx, ty],
    rest(w, p, d, n) {
      if (!(w > 0)) return;
      const m0 = 1 - w + w * c;
      const m1 = w * s;
      to(p, m0, m1, p[0], p[1]);
      p[0] += w * tx;
      p[1] += w * ty;
      if (d) to(d, m0, m1, d[0], d[1]);
      if (n) to(n, m0, m1, n[0], n[1]);
    },
    back(w, p, d, n) {
      if (!(w > 0)) return;
      const k = 1 / ((1 - w + w * c) ** 2 + (w * s) ** 2);
      const m0 = (1 - w + w * c) * k;
      const m1 = -w * s * k;
      to(p, m0, m1, p[0] - w * tx, p[1] - w * ty);
      if (d) to(d, m0, m1, d[0], d[1]);
      if (n) to(n, m0, m1, n[0], n[1]);
    },
  };
}

const bonesOf = (skeleton) => {
  const x = skeleton.index;
  return { head: x.head, jaw: x.jaw, left: [x.ear1L, x.ear2L], right: [x.ear1R, x.ear2R] };
};

const SLICE = 1000; // strands between two yields: the first ones run before the engine has compiled the loop

// The strands of the file handed one by one to put(i, strand), in the figure's bind space and in metres; steps for the pacer.
export function* placeStrands(file, meta, skeleton, put) {
  const { c, s, at, unit } = headPlace(meta);
  const bones = bonesOf(skeleton);
  const { back } = jawTurn(skeleton);
  const { down } = HEAD.lock;
  const own = HEAD.fit[1] / (HEAD.fit[0] * HEAD.fit[0]);
  const strand = {
    p: [0, 0, 0], d: [0, 0, 0], n: [0, 0, 0], length: 0, width: 0, opacity: 0, colour: [0, 0, 0], smile: [0, 0, 0], lid: 0, gloss: 0, ear: 0,
    si: [0, 0, 0, 0], sw: [0, 0, 0, 0],
  };
  const { p, d, n, smile, colour, si, sw } = strand;
  const place = (v, x, y, z, k) => {
    v[0] = (c * x - s * y) * k;
    v[1] = (s * x + c * y) * k;
    v[2] = z * k;
  };
  for (let i = 0; i < file.count; i++) {
    const y = file.position[i * 3 + 1] / 8192;
    place(p, file.position[i * 3] / 8192, y, file.position[i * 3 + 2] / 8192, unit);
    for (let k = 0; k < 3; k++) p[k] += at[k];
    octOut(file.direction[i * 2] / 127, file.direction[i * 2 + 1] / 127, d);
    place(d, d[0], d[1], d[2], 1);
    octOut(file.normal[i * 2] / 127, file.normal[i * 2 + 1] / 127, n);
    place(n, n[0], n[1], n[2], 1);
    const jaw = file.jaw[i] / 255;
    strand.ear = Math.max(-1, file.ear[i] / 127);
    if (strand.ear && Math.abs(strand.ear) < HEAD.lock.ear && y < down[0]) {
      const t = Math.min(1, (down[0] - y) / (down[0] - down[1]));
      strand.ear += (Math.sign(strand.ear) - strand.ear) * t * t * (3 - 2 * t);
    }
    shares(bones, y, strand.ear, jaw, si, sw);
    back(sw[1], p, d, n);
    const l = lengthOf(file.length[i]);
    const w = widthOf(file.width[i]);
    strand.length = Math.sqrt(l * l + own) * unit;
    strand.width = Math.sqrt(w * w + own) * unit;
    strand.opacity = file.opacity[i] / 255;
    for (let k = 0; k < 3; k++) colour[k] = file.colour[i * 3 + k];
    place(smile, file.smile[i * 3] / 254, file.smile[i * 3 + 1] / 254, file.smile[i * 3 + 2] / 254, unit);
    strand.lid = file.lid ? Math.max(-1, file.lid[i] / 127) : 0;
    // a file without the number: black fur shines a little, pale fur does not
    const grey = (colour[0] + colour[1] + colour[2]) / 765;
    strand.gloss = file.gloss ? file.gloss[i] / 255 : HEAD.gloss[0] * Math.max(0, 1 - grey / HEAD.gloss[1]);
    put(i, strand);
    if (i % SLICE === SLICE - 1) yield i / file.count;
  }
}

// The colours of the first n strands where they stand for all of a file: each takes the mean of the hair along it, weighed by its area, and keeps a little
// of its own. A stray dark hair drawn as wide as six would be a spot. own: so many at the start stand for themselves. Steps; returns sRGB bytes.
const MINGLE = { cell: 0.045, from: [-2.1, -2.3, -1.7], size: [80, 80, 76], keep: 0.3 };
export function* mingleSteps(file, n, own = 0) {
  const { cell, from, size: [sx, sy, sz], keep } = MINGLE;
  const sum = new Float32Array(sx * sy * sz * 4);
  const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
  const shown = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  const d = [0, 0, 0];
  // the cell a share t of its length along strand i
  const cellOf = (i, t) => {
    const x = Math.min(sx - 1, Math.max(0, Math.floor((file.position[i * 3] / 8192 + d[0] * t - from[0]) / cell)));
    const y = Math.min(sy - 1, Math.max(0, Math.floor((file.position[i * 3 + 1] / 8192 + d[1] * t - from[1]) / cell)));
    const z = Math.min(sz - 1, Math.max(0, Math.floor((file.position[i * 3 + 2] / 8192 + d[2] * t - from[2]) / cell)));
    return ((x * sy + y) * sz + z) * 4;
  };
  for (let i = own; i < file.count; i++) {
    octOut(file.direction[i * 2] / 127, file.direction[i * 2 + 1] / 127, d);
    const l = lengthOf(file.length[i]);
    const area = l * widthOf(file.width[i]) * file.opacity[i];
    for (let t = -1; t <= 1; t++) {
      const at = cellOf(i, t * l);
      for (let k = 0; k < 3; k++) sum[at + k] += area * linear[file.colour[i * 3 + k]];
      sum[at + 3] += area;
    }
    if (i % SLICE === SLICE - 1) yield 0.8 * (i / file.count);
  }
  const out = file.colour.slice(0, n * 3);
  const mean = [0, 0, 0, 0];
  for (let i = own; i < n; i++) {
    octOut(file.direction[i * 2] / 127, file.direction[i * 2 + 1] / 127, d);
    const l = lengthOf(file.length[i]);
    mean.fill(0);
    for (let t = -1; t <= 1; t++) {
      const at = cellOf(i, t * l);
      for (let k = 0; k < 4; k++) mean[k] += sum[at + k];
    }
    for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.round(shown(keep * linear[file.colour[i * 3 + k]] + (1 - keep) * (mean[k] / mean[3])));
    if (i % SLICE === SLICE - 1) yield 0.8 + 0.2 * (i / n);
  }
  return out;
}

// Her right eye in the bind space: the ball's middle and radius, the axis of the lids from its inner to its outer corner, and how far the upper
// and the lower lid turn to shut (rad). The left eye is the mirror.
export function lidsOf(meta) {
  const { c, s, at, unit } = headPlace(meta);
  const e = (meta && meta.eye) || [0, 0, 0.5];
  const a = (meta && meta.lidAxis) || [0, 0, 1];
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return {
    centre: [at[0] + unit * (c * e[0] - s * e[1]), at[1] + unit * (s * e[0] + c * e[1]), at[2] + unit * e[2]],
    radius: ((meta && meta.eyeRadius) || 0) * unit,
    axis: [(c * a[0] - s * a[1]) / l, (s * a[0] + c * a[1]) / l, a[2] / l],
    upper: Math.abs((meta && meta.lidUpper) || 0),
    lower: Math.abs((meta && meta.lidLower) || 0),
  };
}

// The inner end of her right brow in the bind space, how far the hair there goes up with it (m) and how sharply that fades about it. The left one is the
// mirror.
export function browOf(meta) {
  const { c, s, at, unit } = headPlace(meta);
  const { at: e, up, wide } = HEAD.brow;
  return {
    at: [at[0] + unit * (c * e[0] - s * e[1]), at[1] + unit * (s * e[0] + c * e[1]), at[2] + unit * e[2]],
    up: [unit * (c * up[0] - s * up[1]), unit * (s * up[0] + c * up[1]), unit * up[2]],
    fade: 0.5 / (wide * unit) ** 2,
  };
}

// The balls of HEAD.over in the bind space: x, y, z, radius of each.
export function overOf(meta) {
  const { c, s, at, unit } = headPlace(meta);
  return HEAD.over.map(([x, y, z, r]) => [at[0] + unit * (c * x - s * y), at[1] + unit * (s * x + c * y), at[2] + unit * z, unit * r]);
}

// How many layers of strands lie on the skin about a place: the area of the strands over that of the skin in cells of a tenth of an eye spacing
// and their neighbours; the skull and the two sides of each ear are kept apart. P, N: the skin's places and normals (any length), file frame.
const GRID = { cell: 0.1, from: [-2, -2.2, -1.6], size: [34, 34, 32] };
function* coverSteps(file, P, N) {
  const [sx, sy, sz] = GRID.size;
  const cells = sx * sy * sz;
  const hair = new Float32Array(cells * 5);
  const bare = new Float32Array(cells * 5);
  const kind = (ear, nz) => (Math.abs(ear) < 0.3 ? 0 : (ear < 0 ? 1 : 3) + (nz * ear > 0 ? 0 : 1));
  const cellOf = (x, y, z) => {
    const i = Math.min(sx - 2, Math.max(1, Math.floor((x - GRID.from[0]) / GRID.cell)));
    const j = Math.min(sy - 2, Math.max(1, Math.floor((y - GRID.from[1]) / GRID.cell)));
    const k = Math.min(sz - 2, Math.max(1, Math.floor((z - GRID.from[2]) / GRID.cell)));
    return (i * sy + j) * sz + k;
  };
  const n = [0, 0, 0];
  for (let i = 0; i < file.count; i++) {
    octOut(file.normal[i * 2] / 127, file.normal[i * 2 + 1] / 127, n);
    const at = cellOf(file.position[i * 3] / 8192, file.position[i * 3 + 1] / 8192, file.position[i * 3 + 2] / 8192);
    hair[kind(file.ear[i] / 127, n[2]) * cells + at] += 2 * Math.PI * lengthOf(file.length[i]) * widthOf(file.width[i]) * (file.opacity[i] / 255);
    if ((i & 4095) === 4095) yield 0;
  }
  const { index, ear } = file.skin;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3;
    const b = index[t + 1] * 3;
    const c = index[t + 2] * 3;
    const ux = P[b] - P[a];
    const uy = P[b + 1] - P[a + 1];
    const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a];
    const vy = P[c + 1] - P[a + 1];
    const vz = P[c + 2] - P[a + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    bare[kind(ear[index[t]] / 127, N[a + 2]) * cells + cellOf(P[a], P[a + 1], P[a + 2])] += area;
    if (t % 24576 === 24573) yield 0;
  }
  return (x, y, z, ear, nz) => {
    const at = kind(ear, nz) * cells + cellOf(x, y, z);
    let h = 0;
    let b = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const o = at + (i * sy + j) * sz + k;
      h += hair[o];
      b += bare[o];
    }
    return b > 0 ? h / b : 0;
  };
}

const srgb = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

// The skin under the strands as plain arrays in the bind space, its triangles merged where they are finer than anything that shows between the
// hairs: position, normal, color (linear), skinIndex, skinWeight, index; and for the coat that joins it (strand-coat.js) rest, its places at the
// rest pose, ear, its share in an ear (minus on her left), cover, how many layers of fitted strands lie on it, smile, how far (m) her smile
// moves it, or null, and eyes, the point midway between her pupils. Vertices merge only with neighbours that face the same way, so a thin ear keeps its two sides.
export function* skinSteps(file, meta, skeleton, tier = 'desktop') {
  const from = file.skin;
  const nv = from.vertices;
  const P = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) P[i] = from.position[i] / 8192;
  const N = new Float32Array(nv * 3);
  const I = from.index;
  yield 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ux = P[b] - P[a];
    const uy = P[b + 1] - P[a + 1];
    const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a];
    const vy = P[c + 1] - P[a + 1];
    const vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      N[v] += x;
      N[v + 1] += y;
      N[v + 2] += z;
      // two faces back to back cancel each other out: the corner keeps the way of the last
      if (N[v] === 0 && N[v + 1] === 0 && N[v + 2] === 0) N.set([x, y, z], v);
    }
    if (t % 24576 === 24573) yield 0;
  }
  yield 0;
  const merge = I.length / 3 > HEAD.most;
  const [fine, coarse] = HEAD.cell[tier] || HEAD.cell.desktop;
  const eye = (meta && meta.eye) || [0, 0, 0.5];
  const slot = new Int32Array(nv);
  const first = new Map();
  let count = 0;
  for (let i = 0; i < nv; i++) {
    let key = i;
    if (merge) {
      const close = Math.hypot(P[i * 3] - eye[0], P[i * 3 + 1] - eye[1], Math.abs(P[i * 3 + 2]) - eye[2]) < HEAD.orbit;
      const cell = close ? fine : coarse;
      const x = Math.floor(P[i * 3] / cell) + 512;
      const y = Math.floor(P[i * 3 + 1] / cell) + 512;
      const z = Math.floor(P[i * 3 + 2] / cell) + 512;
      const way = (N[i * 3] < 0 ? 1 : 0) + (N[i * 3 + 1] < 0 ? 2 : 0) + (N[i * 3 + 2] < 0 ? 4 : 0);
      // one lip never grows together with the other
      key = ((x * 1024 + y) * 1024 + z) * 64 + way + (close ? 8 : 0) + 16 * Math.round((from.jaw[i] / 255) * 3);
    }
    let k = first.get(key);
    if (k === undefined) first.set(key, (k = count++));
    slot[i] = k;
    if ((i & 4095) === 4095) yield 0;
  }
  yield 0;
  const OWN = 14; // numbers a corner: position, normal, colour, ear, jaw, smile
  const sum = new Float32Array(count * OWN);
  const many = new Uint32Array(count);
  for (let i = 0; i < nv; i++) {
    const k = slot[i] * OWN;
    many[slot[i]]++;
    for (let j = 0; j < 3; j++) {
      sum[k + j] += P[i * 3 + j];
      sum[k + 3 + j] += N[i * 3 + j];
      sum[k + 6 + j] += srgb[from.colour[i * 3 + j]];
      if (from.smile) sum[k + 11 + j] += from.smile[i * 3 + j] / 254;
    }
    sum[k + 9] += Math.max(-1, from.ear[i] / 127); // minus: her left
    sum[k + 10] += from.jaw[i] / 255; // 0 to 1
    if ((i & 8191) === 8191) yield 0;
  }
  const { c, s, at, unit } = headPlace(meta);
  const bones = bonesOf(skeleton);
  const { back } = jawTurn(skeleton);
  const out = {
    position: new Float32Array(count * 3), normal: new Float32Array(count * 3), color: new Float32Array(count * 3),
    skinIndex: new Uint16Array(count * 4), skinWeight: new Float32Array(count * 4), index: null,
    rest: new Float32Array(count * 3), ear: new Float32Array(count), cover: new Float32Array(count), smile: from.smile ? new Float32Array(count * 3) : null,
  };
  yield 0;
  const layers = yield* coverSteps(file, P, N);
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  const si = [0, 0, 0, 0];
  const sw = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    const k = i * OWN;
    const m = 1 / many[i];
    const x = sum[k] * m;
    const y = sum[k + 1] * m;
    p[0] = at[0] + unit * (c * x - s * y);
    p[1] = at[1] + unit * (s * x + c * y);
    p[2] = at[2] + unit * sum[k + 2] * m;
    // a corner of nothing but slivers has no way of its own
    if (sum[k + 3] === 0 && sum[k + 4] === 0 && sum[k + 5] === 0) sum[k + 4] = 1;
    const l = Math.hypot(sum[k + 3], sum[k + 4], sum[k + 5]);
    n[0] = (c * sum[k + 3] - s * sum[k + 4]) / l;
    n[1] = (s * sum[k + 3] + c * sum[k + 4]) / l;
    n[2] = sum[k + 5] / l;
    const ear = sum[k + 9] * m;
    out.rest.set(p, i * 3);
    out.ear[i] = ear;
    out.cover[i] = layers(x, y, sum[k + 2] * m, ear, sum[k + 5]);
    shares(bones, y, ear, sum[k + 10] * m, si, sw);
    back(sw[1], p, null, n);
    if (out.smile) out.smile.set([unit * m * (c * sum[k + 11] - s * sum[k + 12]), unit * m * (s * sum[k + 11] + c * sum[k + 12]), unit * m * sum[k + 13]], i * 3);
    out.position.set(p, i * 3);
    for (let j = 0; j < 3; j++) out.color[i * 3 + j] = sum[k + 6 + j] * m;
    out.normal.set(n, i * 3);
    out.skinIndex.set(si, i * 4);
    out.skinWeight.set(sw, i * 4);
    if ((i & 511) === 511) yield 0;
  }
  yield 0;
  const seen = new Set();
  const index = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = slot[I[t]];
    const b = slot[I[t + 1]];
    const d = slot[I[t + 2]];
    if (a === b || b === d || a === d) continue;
    // two triangles that fell onto one are drawn once: the smallest corner first tells them apart
    const [x, y, z] = a < b && a < d ? [a, b, d] : b < d ? [b, d, a] : [d, a, b];
    const key = (x * count + y) * count + z;
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, d);
  }
  out.index = count > 65535 ? new Uint32Array(index) : new Uint16Array(index);
  out.eyes = at;
  return out;
}

// The same in one go.
export function skinOf(file, meta, skeleton, tier) {
  const it = skinSteps(file, meta, skeleton, tier);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// The outline that casts her shadow, with this head in place of the modelled one: outline, a shape of shape.js at its 'shadow' level; skin: skinOf,
// its vertices drawn together in cells of so many metres.
export function castOutline(outline, skin, cell = 0.31 * HEAD.unit) {
  const surface = surfacesOf(outline);
  const keep = [SURFACES.indexOf('body'), SURFACES.indexOf('collar'), SURFACES.indexOf('head')];
  const jaw = outline.position.length / 3;
  const position = Array.from(outline.position);
  const skinIndex = Array.from(outline.skinIndex);
  const skinWeight = Array.from(outline.skinWeight);
  const index = [];
  // the old head's skin stays where it is neck: behind the fitted skull's middle
  let middle = 0;
  let many = 0;
  for (let i = 0; i < skin.ear.length; i++) {
    if (Math.abs(skin.ear[i]) > 0.05) continue;
    middle += skin.position[i * 3];
    many++;
  }
  middle /= many || 1;
  for (let t = 0; t < surface.length; t++) {
    const [a, b, c] = [outline.index[t * 3], outline.index[t * 3 + 1], outline.index[t * 3 + 2]];
    if (!keep.includes(surface[t])) continue;
    if (surface[t] === keep[2] && Math.max(position[a * 3], position[b * 3], position[c * 3]) > middle - 0.47 * HEAD.unit) continue;
    index.push(a, b, c);
  }
  const first = new Map();
  const slot = [];
  for (let i = 0; i < skin.ear.length; i++) {
    const side = Math.abs(skin.ear[i]) < 0.3 ? 0 : skin.ear[i] < 0 ? 1 : 2;
    const key = [0, 1, 2].map((k) => Math.floor(skin.position[i * 3 + k] / cell)).join() + side;
    let k = first.get(key);
    if (k === undefined) {
      first.set(key, (k = position.length / 3));
      position.push(...skin.position.subarray(i * 3, i * 3 + 3));
      skinIndex.push(...skin.skinIndex.subarray(i * 4, i * 4 + 4));
      skinWeight.push(...skin.skinWeight.subarray(i * 4, i * 4 + 4));
    }
    slot.push(k);
  }
  const seen = new Set();
  for (let t = 0; t < skin.index.length; t += 3) {
    const [a, b, c] = [slot[skin.index[t]], slot[skin.index[t + 1]], slot[skin.index[t + 2]]];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join();
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, c);
  }
  return {
    position: new Float32Array(position), skinIndex: new Uint16Array(skinIndex), skinWeight: new Float32Array(skinWeight), index: new Uint16Array(index),
    counts: { ...outline.counts, triangles: index.length / 3, vertices: position.length / 3, joined: jaw },
  };
}

// Adds a second set of triangles behind a geometry's own, for when she is small in the picture: of the corners in a cell so wide (in its own units) that
// face the same way the one nearest their middle stands for all, so every number a corner carries stays true. apart: an attribute, which of its
// numbers tells parts apart that must not grow together, and how many steps it is counted in (up to 7 in all). at: the place the cells are counted from,
// so that they lie on her the same way wherever the joint of her head is. In steps; returns how many triangles each set has.
export function* mergeSteps(geometry, cell, apart = null, at = [0, 0, 0]) {
  const P = geometry.attributes.position.array;
  const N = geometry.attributes.normal.array;
  const own = geometry.index.array;
  const kinds = apart ? geometry.attributes[apart[0]] : null;
  const count = P.length / 3;
  const slot = new Int32Array(count);
  const first = new Map();
  const sums = [];
  for (let i = 0; i < count; i++) {
    const x = Math.floor((P[i * 3] - at[0]) / cell) + 512;
    const y = Math.floor((P[i * 3 + 1] - at[1]) / cell) + 512;
    const z = Math.floor((P[i * 3 + 2] - at[2]) / cell) + 512;
    const way = (N[i * 3] < 0 ? 1 : 0) + (N[i * 3 + 1] < 0 ? 2 : 0) + (N[i * 3 + 2] < 0 ? 4 : 0) + (kinds ? 8 * Math.round(kinds.array[i * kinds.itemSize + apart[1]] * apart[2]) : 0);
    const key = ((x * 1024 + y) * 1024 + z) * 64 + way;
    let k = first.get(key);
    if (k === undefined) {
      first.set(key, (k = sums.length / 4));
      sums.push(0, 0, 0, 0);
    }
    slot[i] = k;
    for (let j = 0; j < 3; j++) sums[k * 4 + j] += P[i * 3 + j];
    sums[k * 4 + 3]++;
    if ((i & 1023) === 1023) yield 0.4 * (i / count);
  }
  const stands = new Int32Array(sums.length / 4).fill(-1);
  const off = new Float32Array(stands.length).fill(Infinity);
  for (let i = 0; i < count; i++) {
    const k = slot[i];
    const m = sums[k * 4 + 3];
    const d = Math.hypot(P[i * 3] - sums[k * 4] / m, P[i * 3 + 1] - sums[k * 4 + 1] / m, P[i * 3 + 2] - sums[k * 4 + 2] / m);
    if (d < off[k]) {
      off[k] = d;
      stands[k] = i;
    }
  }
  yield 0.6;
  const seen = new Set();
  const few = [];
  for (let t = 0; t < own.length; t += 3) {
    const a = slot[own[t]];
    const b = slot[own[t + 1]];
    const c = slot[own[t + 2]];
    if (t % 6144 === 6141) yield 0.6 + 0.4 * (t / own.length);
    if (a === b || b === c || a === c) continue;
    const [x, y, z] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b];
    const key = (x * stands.length + y) * stands.length + z;
    if (seen.has(key)) continue;
    seen.add(key);
    few.push(stands[a], stands[b], stands[c]);
  }
  const index = new own.constructor(own.length + few.length);
  index.set(own);
  index.set(few, own.length);
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.setDrawRange(0, own.length);
  geometry.userData.sets = [own.length / 3, few.length / 3];
  yield 1;
  return geometry.userData.sets;
}

// Lets a mesh choose between the two sets of mergeSteps by how large she is in the picture it is drawn in. bone: the one her size is measured at; least:
// the pixels an eye spacing under which the mesh is left out.
export function bySize(mesh, bone, least = 0) {
  const { geometry } = mesh;
  const port = new Vector4();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    renderer.getCurrentViewport(port);
    const m = bone.matrixWorld.elements;
    const v = camera.matrixWorldInverse.elements;
    const away = Math.max(0.05, -(v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14]));
    const [own, few] = geometry.userData.sets;
    // an eye spacing as large as the scene draws her
    const pixels = (0.5 * camera.projectionMatrix.elements[5] * port.w * HEAD.unit * Math.hypot(m[0], m[1], m[2])) / away;
    // three makes no call for a range that begins behind the last triangle
    if (pixels < least) geometry.setDrawRange((own + few) * 3 + 1, 0);
    else if (pixels < HEAD.small) geometry.setDrawRange(own * 3, few * 3);
    else geometry.setDrawRange(0, own * 3);
  };
}

// The skin of her head (skinOf) as a mesh of the figure: its bones, its material, one more draw call. Bare skin to the coat's shader: its own
// colour, no hair. userData.smile(much), 0 to 1, draws it along with the hair on it: few corners, moved here, so that it keeps the body's program.
export function headSkin(figure, skin) {
  const n = skin.position.length / 3;
  const uv = new Float32Array(n * 2);
  const look = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    uv.set(ATLAS.none, i * 2);
    look.set([PART.plain, 0, 0.9, 1], i * 4);
  }
  const geometry = new BufferGeometry();
  const place = new BufferAttribute(skin.position.slice(), 3);
  geometry.setAttribute('position', place);
  geometry.setAttribute('normal', new BufferAttribute(skin.normal, 3));
  geometry.setAttribute('color', new BufferAttribute(skin.color, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('dogLook', new BufferAttribute(look, 4));
  geometry.setAttribute('dogFlow', new BufferAttribute(new Float32Array(n * 3), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(skin.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(skin.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(skin.index, 1));
  const mesh = new SkinnedMesh(geometry, figure.mesh.material);
  mesh.name = 'dogHead';
  mesh.bind(figure.skeleton, figure.mesh.bindMatrix);
  mesh.frustumCulled = false;
  mesh.boundingSphere = new Sphere(new Vector3(0.05, 0.3, 0), 0.5);
  mesh.receiveShadow = true;
  const moved = [];
  if (skin.smile) for (let i = 0; i < n; i++) if (Math.hypot(skin.smile[i * 3], skin.smile[i * 3 + 1], skin.smile[i * 3 + 2]) > HEAD.still) moved.push(i * 3);
  let last = 0;
  mesh.userData.smile = (much) => {
    if (!moved.length || Math.abs(much - last) < 0.004) return;
    last = much;
    for (let i = 0; i < moved.length; i++) for (let k = moved[i]; k < moved[i] + 3; k++) place.array[k] = skin.position[k] + skin.smile[k] * much;
    place.needsUpdate = true;
  };
  return mesh;
}

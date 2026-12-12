// Drivetrain: Profile Euro bottom bracket, Profile Race cranks, Profile Imperial
// 30t chainring, Shadow Conspiracy Interlock half-link chain, 18t freewheel and
// Crankbrothers Mallet E pedals.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const MM = 0.001;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ONE = new THREE.Vector3(1, 1, 1);

// Dimensions from the drivetrain build sheet that spec.js does not carry, in millimetres.
const CRANK = {
  spindleBossDia: 36,
  spindleBossProud: 2.5, // beyond the pedal seat face
  pedalBossDia: 24,
  pedalBossWidth: 22, // 24 on the sheet; narrowed to clear the chainstay
  tubeWidth: [28, 22], // side view, spindle end to pedal end
  tubeThickness: [19, 17],
  boltHeadDia: 26, // 22 on the sheet; the owner's side photo shows the grey face 26 across
  boltHeadHeight: 2.2,
  boltHeadProud: 0.5, // flush mount: the head sits in the boss end
  sprocketBoltRadius: 30,
  markAt: 45,
};
const RING = {
  faces: [-1.25, 2.25], // back and front face from the tooth plane; the back is relieved to clear the swingarm upright
  positions: 14, // 13 teardrop slots and the drive bolt hole
  slotInner: [33.0, 3.2], // centre radius and end radius of the narrow end
  slotOuter: [46.3, 5.4],
  countersink: [2.3, 1.5], // width and depth
  bodyRadius: 55.2,
};
const MALLET = {
  railEnds: [-24.0, 24.6], // w of the long edges, inboard and outboard
  spineOut: 38.5, // w of the outboard end of the body
  slopeDeg: 63.7, // slanted rail face, from the platform plane
  railRadii: [2.7, 3.6], // rail corner at the wide side and at the narrow side
  facetFoot: 2.8, // the raw facet reaches this far below the mid-plane on the rail
  facetTopLine: [-40.7, 23.7, -18.85, 36.6], // x, w of two points where the facet plane cuts the upper face
  band: [-2.1, 3.3],
  padHeight: 1.0,
  pinTip: 11.2,
  pinBore: 4.7, // counterbore each pin sits in
  wingBar: 13.5, // |x| and |y| of the four wing bars
  wingLean: 2.5, // the wing end members pass the spindle axis this far off centre
  spring: { coilDia: 16.5, wire: 3.6, pitch: 3.8, turns: 2.5, start: -3.45 }, // start: w of the first wire centre
  spindleShaftDia: 10.3,
  spindleFlangeDia: 17.6,
};

// Finishes baked into the atlas: sRGB colour, roughness, metalness.
const FINISH = {
  body: ['#1b1b1d', 0.6, 0.5],
  smooth: ['#19191b', 0.4, 0.5],
  raw: ['#d9dadb', 0.36, 0.8],
  pad: ['#151515', 0.7, 0],
  pin: ['#141414', 0.45, 0.8],
  wing: ['#8f8c85', 0.48, 1],
  sleeve: ['#b4b4b4', 0.3, 1],
  spring: ['#121212', 0.4, 0.6],
  spindle: ['#101011', 0.25, 0.8],
  cap: ['#141414', 0.4, 0.6],
  socket: ['#050505', 0.9, 0],
  arm: ['#0d0d0e', 0.22, 0.3],
  axle: ['#1a1a1b', 0.5, 0.8],
  bolt: ['#4f4d49', 0.6, 0.4], // renders near the sheet's #7d7b76 under the stage lighting
  boltBlack: ['#141414', 0.4, 0.8],
};
const ATLAS_SIZE = 1024;
const CELL = 64;
// Atlas rectangles [x, y, width, height] in canvas pixels.
const REGION = {
  mallet: [0, 64, 512, 300],
  iconL: [512, 64, 512, 300],
  iconR: [0, 364, 512, 300],
  hatch: [512, 364, 256, 320],
  facet: [768, 364, 256, 256],
  mark: [0, 684, 256, 256],
};
const STRIP = { scale: 21, length: 23, inset: 0.65, marginX: 6, marginY: 3 }; // px per mm and mm covered along the rail
const HATCH_SCALE = 14.9;
const MARK_SCALE = 12;

// Solid of revolution about +Z from [radius, z] pairs. Interior points are
// doubled so profile corners stay sharp.
function latheZ(profile, segments = 32, sharp = true) {
  const pts = [];
  profile.forEach(([r, z], i) => {
    pts.push(new THREE.Vector2(r, z));
    if (sharp && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, z));
  });
  return new THREE.LatheGeometry(pts, segments).rotateX(Math.PI / 2);
}

// Extrude an XY outline with holes from z0 to z1. The chamfer cuts into the
// outline, so the widest section is the outline itself.
function extrudeZ(outline, holes, z0, z1, bevel = 0) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  return g.translate(0, 0, z0 + bevel);
}

function circlePts(cx, cy, r, n, start = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i / n) * TAU;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

// Move geometries built around +Z so that +Z points along `dir` at `pos`.
function orient(geos, pos, dir) {
  const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, new THREE.Vector3(...dir).normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, ONE);
  for (const g of geos) g.applyMatrix4(m);
  return geos;
}

// Socket-head bolt with the head top at z = 0 facing +Z.
function socketHead(R, h, af, depth = h * 0.8) {
  const rc = af / Math.sqrt(3);
  const c = Math.min(h * 0.3, R * 0.12);
  return {
    metal: [
      latheZ([[R, -h], [R, -c], [R - c, 0]], 20),
      extrudeZ(circlePts(0, 0, R - c, 20), [circlePts(0, 0, rc, 6)], -depth, 0),
    ],
    dark: [new THREE.CircleGeometry(rc * 1.05, 6).translate(0, 0, -depth * 0.9)],
  };
}

// Roller-chain sprocket outline, counter-clockwise, with a tooth valley centred
// on angle `phase`.
function sprocketOutline(teeth, pitchR, seatR, tipH, phase = 0) {
  const pts = [];
  const step = TAU / teeth;
  const half = step / 2;
  const tipHalf = 0.0008 / (pitchR + tipH);
  const seatEnd = (62 * Math.PI) / 180;
  for (let k = 0; k < teeth; k++) {
    const a = phase + k * step;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // u runs along the pitch circle, v radially outward from it
    const local = (u, v) => pts.push([(pitchR + v) * ca - u * sa, (pitchR + v) * sa + u * ca]);
    const polar = (ang, r) => pts.push([r * Math.cos(ang), r * Math.sin(ang)]);
    const su = seatR * Math.sin(seatEnd);
    const sv = -seatR * Math.cos(seatEnd);
    const tr = pitchR + tipH - 0.00035;
    const tu = tr * Math.sin(half - tipHalf);
    const tv = tr * Math.cos(half - tipHalf) - pitchR;
    polar(a - half + tipHalf, tr);
    local(-(su + tu) / 2 + 0.00015, (sv + tv) / 2);
    for (let i = 0; i <= 8; i++) {
      const f = -seatEnd + (2 * seatEnd * i) / 8;
      local(seatR * Math.sin(f), -seatR * Math.cos(f));
    }
    local((su + tu) / 2 - 0.00015, (sv + tv) / 2);
    polar(a + half - tipHalf, tr);
    polar(a + half, pitchR + tipH);
  }
  return pts;
}

// Teardrop slot on the radial at `ang`: two end rounds joined by their common tangents.
// `grow` offsets the outline outward, which gives the countersink rim.
function teardrop(ang, [rIn, a], [rOut, b], grow = 0) {
  const span = Math.PI / 2 + Math.asin((b - a) / (rOut - rIn));
  const local = [];
  for (let i = 0; i <= 10; i++) {
    const f = -span + (2 * span * i) / 10;
    local.push([rOut + (b + grow) * Math.cos(f), (b + grow) * Math.sin(f)]);
  }
  for (let i = 0; i <= 6; i++) {
    const f = span + ((TAU - 2 * span) * i) / 6;
    local.push([rIn + (a + grow) * Math.cos(f), (a + grow) * Math.sin(f)]);
  }
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  return local.map(([x, y]) => [x * ca - y * sa, x * sa + y * ca]);
}

function geometryFrom(pos, nor, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Skins a stack of outlines (the same vertex counts on every layer) with walls and two end
// caps, in (u, v, h) space. paint.wall(ring, edge, layer) and paint.cap(top) return a uv pair,
// a function (vertex, layer) -> uv, or null to leave the face open. Wall normals are smoothed
// across neighbours that meet below the crease angle.
function loft(layers, paint, crease = 0.6) {
  const K = layers.length;
  const stack = layers.map((L) => [L.outer, ...(L.holes || [])]);
  const cosC = Math.cos(crease);
  const pos = [];
  const nor = [];
  const uv = [];
  for (let r = 0; r < stack[0].length; r++) {
    const n = stack[0][r].length;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const p = stack[0][r][i];
      const q = stack[0][r][(i + 1) % n];
      area += p[0] * q[1] - q[0] * p[1];
    }
    // the solid lies left of an outer ring that runs counter-clockwise and of a hole that runs clockwise
    const flip = r === 0 ? area < 0 : area > 0;
    const pt = (k, i) => [stack[k][r][i][0], stack[k][r][i][1], layers[k].h];
    const faces = [];
    for (let k = 0; k < K - 1; k++) {
      for (let i = 0; i < n; i++) {
        const spec = paint.wall(r, i, k);
        if (spec === null) {
          faces.push(null);
          continue;
        }
        const j = (i + 1) % n;
        const a = pt(k, i);
        const b = pt(k, j);
        const c = pt(k + 1, j);
        const d = pt(k + 1, i);
        const e = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const f = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
        const s = flip ? -1 : 1;
        const N = [s * (e[1] * f[2] - e[2] * f[1]), s * (e[2] * f[0] - e[0] * f[2]), s * (e[0] * f[1] - e[1] * f[0])];
        const len = Math.hypot(N[0], N[1], N[2]);
        faces.push(len < 1e-9 ? null : { N, unit: [N[0] / len, N[1] / len, N[2] / len], spec, corners: [a, b, c, d] });
      }
    }
    const vertexNormal = (face, vi, vk) => {
      const out = [0, 0, 0];
      for (const kk of [vk - 1, vk]) {
        if (kk < 0 || kk > K - 2) continue;
        for (const ee of [(vi + n - 1) % n, vi]) {
          const g = faces[kk * n + ee];
          if (!g || g.unit[0] * face.unit[0] + g.unit[1] * face.unit[1] + g.unit[2] * face.unit[2] < cosC) continue;
          out[0] += g.N[0];
          out[1] += g.N[1];
          out[2] += g.N[2];
        }
      }
      const len = Math.hypot(out[0], out[1], out[2]) || 1;
      return [out[0] / len, out[1] / len, out[2] / len];
    };
    for (let k = 0; k < K - 1; k++) {
      for (let i = 0; i < n; i++) {
        const face = faces[k * n + i];
        if (!face) continue;
        const j = (i + 1) % n;
        const ids = [[i, k], [j, k], [j, k + 1], [i, k + 1]];
        const order = flip ? [1, 0, 3, 1, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const o of order) {
          const [vi, vk] = ids[o];
          pos.push(...face.corners[o]);
          nor.push(...vertexNormal(face, vi, vk));
          uv.push(...(typeof face.spec === 'function' ? face.spec(vi, vk) : face.spec));
        }
      }
    }
  }
  for (const top of [false, true]) {
    const spec = paint.cap(top);
    if (spec === null) continue;
    const k = top ? K - 1 : 0;
    const rings = stack[k].map((ring) => ring.map(([x, y]) => new THREE.Vector2(x, y)));
    const flat = rings.flat();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
      const A = flat[a];
      const B = flat[b];
      const C = flat[c];
      const ccw = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0;
      for (const p of ccw === top ? [A, B, C] : [A, C, B]) {
        pos.push(p.x, p.y, layers[k].h);
        nor.push(0, 0, top ? 1 : -1);
        uv.push(...spec);
      }
    }
  }
  return geometryFrom(pos, nor, uv);
}

// Collects flat-shaded triangles. Each face is wound to look away from `ref`, or toward it.
function faceter() {
  const pos = [];
  const nor = [];
  const uv = [];
  const tri = (a, b, c, ref, toward, ua, ub = ua, uc = ua) => {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) return;
    const side = n[0] * (ref[0] - a[0]) + n[1] * (ref[1] - a[1]) + n[2] * (ref[2] - a[2]);
    const swap = toward ? side < 0 : side > 0;
    const s = swap ? -1 / len : 1 / len;
    for (const [p, t] of swap ? [[a, ua], [c, uc], [b, ub]] : [[a, ua], [b, ub], [c, uc]]) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0] * s, n[1] * s, n[2] * s);
      uv.push(t[0], t[1]);
    }
  };
  const quad = (a, b, c, d, ref, toward, ua, ub = ua, uc = ua, ud = ua) => {
    tri(a, b, c, ref, toward, ua, ub, uc);
    tri(a, c, d, ref, toward, ua, uc, ud);
  };
  // closed band of quads between two matching loops
  const band = (loopA, loopB, ref, toward, t) => {
    for (let i = 0; i < loopA.length; i++) {
      const j = (i + 1) % loopA.length;
      quad(loopA[i], loopA[j], loopB[j], loopB[i], ref, toward, t);
    }
  };
  // planar polygon with holes, given in 2D and lifted by `lift`
  const polygon = (outline, holes, lift, ref, toward, t) => {
    const rings = [outline, ...holes].map((ring) => ring.map(([x, y]) => new THREE.Vector2(x, y)));
    const flat = rings.flat().map((p) => lift(p.x, p.y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) tri(flat[a], flat[b], flat[c], ref, toward, t);
  };
  return { tri, quad, band, polygon, geometry: () => geometryFrom(pos, nor, uv) };
}

// Bar of chamfered square section swept round a closed path. `path` is [[p, q, o], ...] in the
// plane spanned by the unit vectors e1 and e2, with an optional offset o out of that plane;
// `half` is half the bar thickness. Each section face keeps its own normal so the bar reads as
// flat stock.
function barLoop(path, e1, e2, half) {
  const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const k = half * 0.72;
  const section = [[half, k], [k, half], [-k, half], [-half, k], [-half, -k], [-k, -half], [k, -half], [half, -k]];
  const n = path.length;
  const m = section.length;
  const pos = [];
  const nor = [];
  const idx = [];
  for (let i = 0; i < n; i++) {
    const a = path[(i + n - 1) % n];
    const b = path[(i + 1) % n];
    const tl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // in-plane normal to the path, pointing outward for a counter-clockwise loop
    const np = (b[1] - a[1]) / tl;
    const nq = -(b[0] - a[0]) / tl;
    const o = path[i][2] || 0;
    const lift = (s, t) => [
      (path[i][0] + s * np) * e1[0] + (path[i][1] + s * nq) * e2[0] + (t + o) * e3[0],
      (path[i][0] + s * np) * e1[1] + (path[i][1] + s * nq) * e2[1] + (t + o) * e3[1],
      (path[i][0] + s * np) * e1[2] + (path[i][1] + s * nq) * e2[2] + (t + o) * e3[2],
    ];
    for (let j = 0; j < m; j++) {
      const [s0, t0] = section[j];
      const [s1, t1] = section[(j + 1) % m];
      const fl = Math.hypot(s1 - s0, t1 - t0);
      const fs = (t1 - t0) / fl;
      const ft = -(s1 - s0) / fl;
      const normal = [
        fs * (np * e1[0] + nq * e2[0]) + ft * e3[0],
        fs * (np * e1[1] + nq * e2[1]) + ft * e3[1],
        fs * (np * e1[2] + nq * e2[2]) + ft * e3[2],
      ];
      pos.push(...lift(s0, t0), ...lift(s1, t1));
      nor.push(...normal, ...normal);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = (i * m + j) * 2;
      const d = (((i + 1) % n) * m + j) * 2;
      idx.push(a, a + 1, d + 1, a, d + 1, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Counter-clockwise rounded rectangle, p from -hp to hp and q from q0 to q1.
function roundedRect(hp, q0, q1, r, steps = 4) {
  const pts = [];
  const corners = [[hp - r, q0 + r, -Math.PI / 2], [hp - r, q1 - r, 0], [-hp + r, q1 - r, Math.PI / 2], [-hp + r, q0 + r, Math.PI]];
  for (const [cp, cq, a0] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * (Math.PI / 2);
      pts.push([cp + r * Math.cos(a), cq + r * Math.sin(a)]);
    }
  }
  return pts;
}

// Wing loop path for barLoop: a rounded rectangle whose two end members lean out of the loop
// plane toward the hub, one half to each side, so they pass the spindle off centre.
function wingPath(hp, q0, q1, r, lean) {
  const pts = roundedRect(hp, q0, q1, r);
  const n = pts.length / 4;
  // the step between the two halves sits inside the sleeve
  pts.splice(4 * n, 0, [-1.5, q0], [1.5, q0]);
  pts.splice(2 * n, 0, [1.5, q1], [-1.5, q1]);
  return pts.map(([p, q]) => [p, q, -Math.sign(p) * lean * (1 - Math.abs(p) / hp)]);
}

// Mirror a non-indexed geometry in the XY plane, keeping the faces outward.
function mirrorZ(geo) {
  for (const name of ['position', 'normal']) {
    const at = geo.attributes[name];
    for (let i = 0; i < at.count; i++) at.setZ(i, -at.getZ(i));
  }
  for (const name of ['position', 'normal', 'uv']) {
    const at = geo.attributes[name];
    const size = at.itemSize;
    const arr = at.array;
    for (let i = 0; i < at.count; i += 3) {
      for (let c = 0; c < size; c++) {
        const tmp = arr[(i + 1) * size + c];
        arr[(i + 1) * size + c] = arr[(i + 2) * size + c];
        arr[(i + 2) * size + c] = tmp;
      }
    }
  }
  return geo;
}

// One side plate of a half link: peanut outline, stepped in z between the
// narrow end at x = 0 and the wide end at x = pitch.
function halfLinkPlate(pitch, side) {
  const rn = 0.0039;
  const rw = 0.0043;
  const waist = 0.003;
  const t = 0.001;
  const zNarrow = 0.0017;
  const zWide = 0.0028;
  const xs = [];
  const nEnd = 4;
  const nMid = 8;
  for (let i = 0; i <= nEnd; i++) xs.push(-rn * Math.cos((i / nEnd) * Math.PI * 0.5));
  for (let i = 1; i <= nMid; i++) xs.push((i / nMid) * pitch);
  for (let i = 1; i <= nEnd; i++) xs.push(pitch + rw * Math.sin((i / nEnd) * Math.PI * 0.5));
  const pos = [];
  const idx = [];
  const m = xs.length;
  for (const x of xs) {
    let h;
    if (x < 0) h = Math.sqrt(Math.max(0, rn * rn - x * x));
    else if (x > pitch) h = Math.sqrt(Math.max(0, rw * rw - (x - pitch) * (x - pitch)));
    else {
      const u = x / pitch;
      const ends = rn + (rw - rn) * u;
      h = ends - (ends - waist) * Math.sin(Math.PI * u) ** 2;
    }
    const f = Math.min(1, Math.max(0, (x / pitch - 0.3) / 0.4));
    const zc = zNarrow + (zWide - zNarrow) * f * f * (3 - 2 * f);
    const zo = zc + t / 2;
    const zi = zc - t / 2;
    // four strips with their own vertices: outer face, inner face, top rim, bottom rim
    pos.push(x, h, zo, x, -h, zo, x, h, zi, x, -h, zi, x, h, zo, x, h, zi, x, -h, zo, x, -h, zi);
  }
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  for (let k = 0; k < m - 1; k++) {
    const a = k * 8;
    const b = (k + 1) * 8;
    quad(a, a + 1, b + 1, b);
    quad(a + 2, b + 2, b + 3, a + 3);
    quad(a + 4, b + 4, b + 5, a + 5);
    quad(a + 6, a + 7, b + 7, b + 6);
  }
  if (side < 0) {
    for (let i = 2; i < pos.length; i += 3) pos[i] = -pos[i];
    for (let i = 0; i < idx.length; i += 3) {
      const tmp = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = tmp;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Paints the atlas: finish swatches along the top, then the pedal graphics, the traction pad
// weave, the machined facet and the crank arm mark. The same drawing fills the colour map and
// the roughness/metalness map.
function drawAtlas(c, data) {
  const ink = ([colour, rough, metal]) => (data ? `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})` : colour);
  c.fillStyle = ink(FINISH.body);
  c.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  Object.values(FINISH).forEach((f, i) => {
    c.fillStyle = ink(f);
    c.fillRect(i * CELL, 0, CELL, CELL);
  });
  const laser = ['#c8c8c8', 0.55, 0.2];
  const k = STRIP.scale;
  const strip = (name, draw) => {
    const [x, y, w, h] = REGION[name];
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = ink(FINISH.smooth);
    c.fillRect(x, y, w, h);
    c.translate(x + STRIP.marginX, y + STRIP.marginY);
    c.scale(k, k);
    c.strokeStyle = c.fillStyle = ink(laser);
    c.lineCap = 'butt';
    c.lineJoin = 'miter';
    draw();
    c.restore();
  };

  // "MALLET" in thin capitals, drawn as strokes so it does not depend on installed fonts.
  // Widths are in millimetres along the rail; the face is steep, so the letters are tall.
  strip('mallet', () => {
    const top = 4.3;
    const height = 4.1;
    const glyphs = [
      [2.35, [[[0, 1], [0, 0], [0.5, 0.7], [1, 0], [1, 1]]]],
      [2.5, [[[0, 1], [0.5, 0], [1, 1]], [[0.18, 0.66], [0.82, 0.66]]]],
      [1.7, [[[0, 0], [0, 1], [1, 1]]]],
      [1.7, [[[0, 0], [0, 1], [1, 1]]]],
      [1.8, [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.88, 0.5]]]],
      [2.0, [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]]],
    ];
    const total = 17.7;
    const gap = (total - glyphs.reduce((sum, g) => sum + g[0], 0)) / (glyphs.length - 1);
    let x = (STRIP.length - total) / 2;
    c.lineWidth = 0.27;
    c.lineJoin = 'bevel';
    for (const [w, strokes] of glyphs) {
      for (const pts of strokes) {
        c.beginPath();
        pts.forEach(([u, v], i) => (i ? c.lineTo(x + u * w, top + v * height) : c.moveTo(x + u * w, top + v * height)));
        c.stroke();
      }
      x += w + gap;
    }
  });

  // Crankbrothers icon: an egg-shaped capsule outline with two dots, small end toward the pedal's outboard end.
  const icon = (smallEndRight) => () => {
    c.translate(smallEndRight ? 14.95 : STRIP.length - 14.95, 6.6);
    if (smallEndRight) c.scale(-1, 1);
    const cl = -3.55;
    const rl = 2.4;
    const cr = 2.9;
    const rr = 2.8;
    const beta = Math.asin((rr - rl) / (cr - cl));
    c.lineWidth = 0.9;
    c.beginPath();
    c.arc(cr, 0, rr, -(Math.PI / 2 + beta), Math.PI / 2 + beta);
    c.arc(cl, 0, rl, Math.PI / 2 + beta, (3 * Math.PI) / 2 - beta);
    c.closePath();
    c.stroke();
    for (const [x, r] of [[-2.63, 1.0], [2.13, 1.5]]) {
      c.beginPath();
      c.arc(x, 0, r, 0, TAU);
      c.fill();
    }
  };
  strip('iconL', icon(true));
  strip('iconR', icon(false));

  // Traction pad: a basket weave of four-bar groups on a grid turned 45 degrees.
  {
    const [x, y, w, h] = REGION.hatch;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = ink(FINISH.pad);
    c.fillRect(x, y, w, h);
    c.translate(x + w / 2, y + h / 2);
    c.scale(HATCH_SCALE, HATCH_SCALE);
    c.rotate(Math.PI / 4);
    const pitch = 4;
    c.lineCap = 'round';
    for (let i = -6; i <= 6; i++) {
      for (let j = -6; j <= 6; j++) {
        const along = (i + j) % 2 === 0;
        for (let b = 0; b < 4; b++) {
          const o = (b - 1.5) * 0.9;
          const a = [i * pitch + (along ? -1.45 : o), j * pitch + (along ? o : -1.45)];
          const e = [i * pitch + (along ? 1.45 : o), j * pitch + (along ? o : 1.45)];
          // a dark edge under a lighter bar reads as a raised rib
          for (const [width, shift, f] of [[0.62, 0.1, ['#060606', 0.8, 0]], [0.46, 0, ['#1d1d1e', 0.6, 0]]]) {
            c.strokeStyle = ink(f);
            c.lineWidth = width;
            c.beginPath();
            c.moveTo(a[0] + shift, a[1] + shift);
            c.lineTo(e[0] + shift, e[1] + shift);
            c.stroke();
          }
        }
      }
    }
    c.restore();
  }

  // Raw machined facet: bare aluminium with fine straight tool lines.
  {
    const [x, y, w, h] = REGION.facet;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = ink(FINISH.raw);
    c.fillRect(x, y, w, h);
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    c.lineWidth = 1;
    for (let i = 0; i < 260; i++) {
      const light = rnd() > 0.5;
      c.strokeStyle = ink(light ? ['#f2f3f4', 0.22, 1] : ['#b9bbbd', 0.42, 1]);
      c.globalAlpha = 0.25 + 0.4 * rnd();
      const px = x + rnd() * w * 1.6 - w * 0.3;
      const slant = i % 3 === 0 ? -0.5 : 0.32;
      c.beginPath();
      c.moveTo(px, y);
      c.lineTo(px + slant * h, y + h);
      c.stroke();
    }
    c.restore();
  }

  // Profile arm mark: small tone-on-tone winged P under "PROFILE RACING".
  {
    const [x, y, w, h] = REGION.mark;
    const tone = ['#18181a', 0.4, 0.3];
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = ink(FINISH.arm);
    c.fillRect(x, y, w, h);
    c.translate(x + w / 2, y + h / 2);
    c.scale(MARK_SCALE, MARK_SCALE);
    c.fillStyle = c.strokeStyle = ink(tone);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.font = '700 1.9px "Helvetica Neue", Arial, sans-serif';
    c.fillText('PROFILE RACING', 0, -6.6);
    c.font = 'italic 900 13px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    c.fillText('P', 2.6, 7);
    c.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      c.lineWidth = 1.5 - i * 0.2;
      c.beginPath();
      c.moveTo(-0.6 - i * 0.4, -1.6 + i * 3);
      c.quadraticCurveTo(-4.4, -3.4 + i * 3, -7.2 + i * 0.9, -0.4 + i * 3);
      c.stroke();
    }
    c.restore();
  }
}

// Shared atlas material plus the helpers that turn finishes and atlas pixels into uvs.
function makeAtlas(mats, U) {
  const cell = {};
  Object.keys(FINISH).forEach((name, i) => {
    cell[name] = [((i + 0.5) * CELL) / ATLAS_SIZE, 1 - (0.5 * CELL) / ATLAS_SIZE];
  });
  const map = U.artTexture(ATLAS_SIZE, ATLAS_SIZE, (c) => drawAtlas(c, false));
  const data = mats.canvasTex(ATLAS_SIZE, ATLAS_SIZE, (c) => drawAtlas(c, true), { srgb: false });
  const material = mats.custom('drivetrain.atlas', (T) => new T.MeshStandardMaterial({ map, roughnessMap: data, metalnessMap: data, roughness: 1, metalness: 1 }));
  const at = (region, px, py) => [(REGION[region][0] + px) / ATLAS_SIZE, 1 - (REGION[region][1] + py) / ATLAS_SIZE];
  // a: millimetres along the rail from the band edge, b: millimetres up the sloped face from its nose
  const strip = (region, a, b, flip) => {
    const s = a + STRIP.inset;
    return at(region, STRIP.marginX + (flip ? STRIP.length - s : s) * STRIP.scale, STRIP.marginY + b * STRIP.scale);
  };
  const paint = (geo, finish) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      uv[i * 2] = cell[finish][0];
      uv[i * 2 + 1] = cell[finish][1];
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  };
  return { material, cell, at, strip, paint };
}

// Crankbrothers Mallet E body and mechanism in millimetres: x forward, y up, z outboard from
// the platform centre. The cage has half-turn symmetry about the spindle, so everything on
// the upper face is built once and copied to the lower face. `right` picks the graphics.
function malletGeometry(A, U, size, right) {
  const parts = [];
  const hy = size.bodyThickness * 500;
  const railX = size.bodyLength * 500;
  const spineEnds = [MALLET.spineOut - size.bodyWidth * 1000, MALLET.spineOut];
  // Rear rail outer profile: a slanted face between two rounded corners, widest low down.
  // The front rail is its half-turn image, so its slanted face looks down and forward.
  const slope = (MALLET.slopeDeg * Math.PI) / 180;
  const sx = Math.cos(slope);
  const sy = Math.sin(slope);
  const [rLow, rHigh] = MALLET.railRadii;
  const lowC = [-railX + rLow, -hy + rLow];
  const foot = [lowC[0] - rLow * sy, lowC[1] + rLow * sx];
  const tangent = rHigh / Math.tan((Math.PI - slope) / 2);
  const apexX = foot[0] + ((hy - foot[1]) * sx) / sy;
  const head = [apexX - tangent * sx, hy - tangent * sy];
  const highC = [apexX + tangent, hy - rHigh];
  const slopeLength = (head[1] - foot[1]) / sy;
  const railAt = (y) => {
    if (y <= foot[1]) return lowC[0] - Math.sqrt(Math.max(0, rLow * rLow - (y - lowC[1]) ** 2));
    if (y >= head[1]) return highC[0] - Math.sqrt(Math.max(0, rHigh * rHigh - (y - highC[1]) ** 2));
    return foot[0] + ((y - foot[1]) * sx) / sy;
  };
  const upper = [MALLET.facetFoot, -foot[1], -lowC[1], head[1], hy - 0.9, hy - 0.3, hy];
  const ys = [...upper.map((y) => -y).reverse(), ...upper];
  const [wIn, wOut] = MALLET.railEnds;
  const dOut = (spineEnds[1] - wOut) / 33.2;
  const dIn = (wIn - spineEnds[0]) / 33.2;
  const wRO = (x) => wOut + (x + railX) * dOut;
  const wFO = (x) => wOut + (railX - x) * dOut;
  const wRI = (x) => wIn - (x + railX) * dIn;
  const wFI = (x) => wIn - (railX - x) * dIn;
  // Raw facet on the rear outboard arm: a plane through t3 on the rail and the line it cuts in the upper face.
  const t3x = railAt(-MALLET.facetFoot);
  const facetW = (() => {
    const [ax, aw, bx, bw] = MALLET.facetTopLine;
    const run = (bw - aw) / (bx - ax);
    const rise = (wRO(t3x) - aw - (t3x - ax) * run) / (hy + MALLET.facetFoot);
    return (x, y) => aw + (x - ax) * run + (hy - y) * rise;
  })();
  // t1: where the facet runs out against the arm's outer wall at the upper face
  const t1x = (() => {
    let x0 = -40;
    let x1 = -14;
    for (let i = 0; i < 40; i++) {
      const m = (x0 + x1) / 2;
      if (facetW(m, hy) < wRO(m)) x0 = m;
      else x1 = m;
    }
    return (x0 + x1) / 2;
  })();
  const t1 = [t1x, wRO(t1x)];
  const railCorner = (y) => {
    const x = railAt(y);
    return [x, y >= -MALLET.facetFoot ? facetW(x, y) : wRO(x)];
  };
  const spineX = 14.5;
  const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [band0, band1] = MALLET.band;

  const outer = (k) => {
    const y = ys[k];
    const xr = railAt(y);
    const xf = -railAt(-y);
    const r1 = railCorner(y);
    const image = railCorner(-y);
    return [
      [xf, wFI(xf)], [xf, band0], [xf, band1], [-image[0], image[1]], [-t1[0], t1[1]], [spineX, wFO(spineX)], [9.8, 36.1], [-9.8, 36.1],
      [-spineX, wRO(-spineX)], t1, r1, [xr, band1], [xr, band0], [xr, wRI(xr)], [-13.8, spineEnds[0]], [13.8, spineEnds[0]],
    ];
  };
  // Central opening. The front side opens toward the upper face and the rear side toward the
  // lower face, which is what makes the section a parallelogram.
  const opening = [
    [-33, -14.6], [-33, 16.5], [-18, 27.3], [-16.3, 27.3], [-14.6, 26.5], [-13.9, 25.4], [-12.4, 17.6], [12.4, 17.6],
    [13.4, 25.9], [14.3, 27.2], [16, 27.5], [33, 16.1], [33, -15], [14.8, -24.8], [13.6, -24.3], [12.9, -23], [12.4, -16.3],
    [-12.4, -16.3], [-13.3, -23], [-14.3, -24.2], [-16, -24.5],
  ];
  const shelfTop = { 11: [36.5, 22.5], 12: [36.5, -21.4] };
  const shelfBottom = { 1: [-36.5, 22.5], 0: [-36.5, -21.4] };
  const hole = (k) => {
    const y = ys[k];
    const ft = y > 6.7 ? (y - 6.7) / (hy - 6.7) : 0;
    const fb = y < -6.7 ? (-6.7 - y) / (hy - 6.7) : 0;
    return opening.map((p, i) => (shelfTop[i] ? lerp2(p, shelfTop[i], ft) : shelfBottom[i] ? lerp2(p, shelfBottom[i], fb) : p));
  };
  const rings = ys.map((y, k) => ({ y, outer: outer(k), hole: hole(k) }));

  // Graphics: the right pedal shows the icon on the rear face and the left pedal "MALLET".
  const rearArt = right ? 'iconR' : 'mallet';
  const frontArt = right ? 'mallet' : 'iconL';
  const art = (region, bAt) => (i, k) => A.strip(region, Math.max(0, rings[k].outer[i][1] - band1), Math.min(slopeLength, Math.max(0, bAt(ys[k]))), right);
  const rearStrip = art(rearArt, (y) => (y - foot[1]) / sy);
  const frontStrip = art(frontArt, (y) => (-foot[1] - y) / sy);
  const body = A.cell.body;
  const smooth = A.cell.smooth;
  // the diagonal outer walls are built separately because they carry the truss pockets
  const open = new Set([3, 4, 8, 9, 13, 15]);
  const shell = loft(
    rings.map((L) => ({ h: L.y, outer: L.outer.map(([x, w]) => [x, -w]), holes: [L.hole.map(([x, w]) => [x, -w])] })),
    {
      wall(r, e, k) {
        if (r === 1) return body;
        if (open.has(e)) return null;
        const rearSlope = ys[k] > foot[1] - 0.01 && ys[k + 1] < head[1] + 0.01;
        const frontSlope = ys[k] > -head[1] - 0.01 && ys[k + 1] < -foot[1] + 0.01;
        if (e === 1 || e === 11) return smooth;
        if (e === 10) return rearSlope ? rearStrip : body;
        if (e === 12) return rearSlope ? smooth : body;
        if (e === 2) return frontSlope ? frontStrip : body;
        if (e === 0) return frontSlope ? smooth : body;
        return body;
      },
      cap: () => body,
    },
  );
  parts.push(shell.rotateX(-Math.PI / 2));

  const F = faceter();
  const centre = [0, 0, 0];
  const half = ([x, y, z]) => [-x, -y, z];

  // Diagonal arm walls with their recessed pocket and through slot, milled along the spindle.
  const pocket = [[-40, -1], [-19.5, 6], [-17, 5.6], [-15.3, 0.1], [-17.2, -5.6], [-39.5, -6.5], [-40.3, -5.5]];
  const slot = [[-30, -3.6], [-17.8, 2], [-16.3, 0.1], [-18.4, -3.2]];
  const railProfile = ys.map((y) => [railAt(y), y]);
  const belowFacet = [...railProfile.filter(([, y]) => y <= -MALLET.facetFoot), [t1[0], hy], [-spineX, hy], [-spineX, -hy]];
  const fullHeight = [...railProfile, [-13.8, hy], [-13.8, -hy]];
  const walls = [
    { outline: belowFacet, w: wRO, side: 1, turn: false },
    { outline: belowFacet, w: wRO, side: 1, turn: true },
    { outline: fullHeight, w: wRI, side: -1, turn: false },
    { outline: fullHeight, w: wRI, side: -1, turn: true },
  ];
  for (const { outline, w, side, turn } of walls) {
    const place = (depth) => (x, y) => (turn ? half([x, y, w(x) - side * depth]) : [x, y, w(x) - side * depth]);
    const mid = place(6)(-28, -1.5);
    const outside = [mid[0], mid[1], mid[2] + side * 200];
    F.polygon(outline, [pocket], place(0), outside, true, body);
    F.band(pocket.map(([x, y]) => place(0)(x, y)), pocket.map(([x, y]) => place(2)(x, y)), mid, true, smooth);
    F.polygon(pocket, [slot], place(2), outside, true, smooth);
    F.band(slot.map(([x, y]) => place(2)(x, y)), slot.map(([x, y]) => place(12)(x, y)), mid, true, smooth);
  }
  // The two raw facets, each a fan from t1 along the edge they cut in the rail.
  {
    const apex = [t1[0], hy, t1[1]];
    const facetUv = ([x, y]) => A.at('facet', 8 + (x + 46.5) * 9, 8 + (hy - y) * 9);
    const edge = ys.filter((y) => y >= -MALLET.facetFoot).map((y) => [railAt(y), y, railCorner(y)[1]]);
    for (let i = 0; i < edge.length - 1; i++) {
      const uvs = [facetUv(apex), facetUv(edge[i]), facetUv(edge[i + 1])];
      F.tri(apex, edge[i], edge[i + 1], centre, false, ...uvs);
      F.tri(half(apex), half(edge[i]), half(edge[i + 1]), centre, false, ...uvs);
    }
  }

  // Upper-face details, each mirrored to the lower face by the half turn.
  const both = (fn) => {
    fn((p) => p);
    fn(half);
  };
  // Ribs across the diagonal arms, parallel to the spindle.
  const ribs = [
    { at: [23.9, 28.75, 33.65], w0: (x) => 27.5 - ((x - 16) * 5) / 20.5, w1: wFO },
    { at: [23.9, 28.75, 33.65], w0: (x) => -24.8 + ((x - 14.8) * 3.4) / 21.7, w1: wFI },
    { at: [-24.4, -19.85], w0: (x) => 16.5 + (x + 33) * 0.72, w1: (x) => Math.min(wRO(x), facetW(x, hy)) },
    { at: [-24.4, -19.85], w0: (x) => -14.6 - ((x + 33) * 9.9) / 17, w1: wRI },
  ];
  both((T) => {
    for (const { at, w0, w1 } of ribs) {
      for (const xc of at) {
        const xs = [xc - 1.65, xc - 1.2, xc + 1.2, xc + 1.65];
        const hs = [hy, hy + 0.7, hy + 0.7, hy];
        const a = xs.map((x, i) => T([x, hs[i], w0(x)]));
        const b = xs.map((x, i) => T([x, hs[i], w1(x)]));
        const ref = T([xc, hy - 1, (w0(xc) + w1(xc)) / 2]);
        for (let i = 0; i < 3; i++) F.quad(a[i], a[i + 1], b[i + 1], b[i], ref, false, body);
        F.quad(a[0], a[1], a[2], a[3], ref, false, body);
        F.quad(b[0], b[1], b[2], b[3], ref, false, body);
      }
    }
    // mid-rail band on the flats
    for (const [x0, x1] of [[highC[0] + 0.1, -33.2], [36.7, -lowC[0] - 0.1]]) {
      const y = hy + 0.05;
      F.quad(T([x0, y, band0]), T([x1, y, band0]), T([x1, y, band1]), T([x0, y, band1]), T([0, 0, 0]), false, smooth);
    }
  });
  // Traction pads with the weave on their faces.
  const pads = [[18.2, 35.7], [-37.9, -16.7]];
  both((T) => {
    for (const [w0, w1] of pads) {
      const x0 = -9.1;
      const x1 = 8;
      const top = hy + MALLET.padHeight;
      const lo = [[x0, w0], [x1, w0], [x1, w1], [x0, w1]];
      const hi = lo.map(([x, w]) => T([x, top, w]));
      const ref = T([0, hy - 1, (w0 + w1) / 2]);
      const uvs = lo.map(([x, w]) => A.at('hatch', 1 + (x - x0) * HATCH_SCALE, 1 + (w - w0) * HATCH_SCALE));
      F.quad(hi[0], hi[1], hi[2], hi[3], ref, false, uvs[0], uvs[1], uvs[2], uvs[3]);
      F.band(lo.map(([x, w]) => T([x, hy, w])), hi, ref, false, A.cell.pad);
    }
  });
  parts.push(F.geometry());

  // Pins: four along the front rail and two at the rear junctions, per face.
  const pinSpots = [[42.2, 23.1], [42.2, 12.2], [42.2, -9.6], [42.2, -20.7], [-31, 24.6], [-30.5, -25.1]];
  for (const turn of [0, Math.PI]) {
    for (const [x, w] of pinSpots) {
      const tip = MALLET.pinTip;
      parts.push(A.paint(new THREE.CylinderGeometry(1.9, 1.9, tip - hy + 0.4, 10).translate(x, (tip + hy - 0.4) / 2, w).rotateZ(turn), 'pin'));
      parts.push(A.paint(new THREE.CircleGeometry(1.05, 6).rotateX(-Math.PI / 2).translate(x, tip + 0.02, w).rotateZ(turn), 'socket'));
      // dark gap of the counterbore round the pin
      parts.push(A.paint(new THREE.RingGeometry(1.9, MALLET.pinBore / 2, 14).rotateX(-Math.PI / 2).translate(x, hy + 0.03, w).rotateZ(turn), 'socket'));
    }
  }

  // Eggbeater: sleeve on the spindle, two wing loops crossed at 45 degrees, hubs and the spring.
  // Seen along the spindle the loop ends run flatter than 45 degrees because they lean past the hub.
  const [blockIn, blockOut] = [-16.3, 17.6];
  parts.push(A.paint(new THREE.CylinderGeometry(6.4, 6.4, blockOut - blockIn, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, (blockOut + blockIn) / 2), 'sleeve'));
  const reach = MALLET.wingBar * Math.SQRT2;
  const s = Math.SQRT1_2;
  const wings = [
    { e1: [s, s, 0], span: [-15.3, 16.0], lean: MALLET.wingLean },
    { e1: [s, -s, 0], span: [-12.0, 13.4], lean: -MALLET.wingLean },
  ];
  for (const { e1, span, lean } of wings) {
    const q0 = span[0] + 1.9;
    const q1 = span[1] - 1.9;
    parts.push(A.paint(barLoop(wingPath(reach, q0, q1, 2.8, lean), e1, [0, 0, 1], 1.9), 'wing'));
    for (const q of [q0, q1]) parts.push(A.paint(latheZ([[6.4, q - 1.6], [7.6, q - 1.6], [7.6, q + 1.6], [6.4, q + 1.6]], 16), 'wing'));
  }
  {
    // the helix starts at the side so that three coils cross the upper face
    const { coilDia, wire, pitch, turns, start } = MALLET.spring;
    const steps = Math.round(turns * 14);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / 14) * TAU;
      pts.push([(coilDia / 2) * Math.cos(a), (coilDia / 2) * Math.sin(a), start + (pitch * i) / 14]);
    }
    // the wire closes down at both ends in place of flat end caps
    const wireAt = (t) => (wire / 2) * Math.sqrt(Math.min(1, t / 0.03, (1 - t) / 0.03) * 0.97 + 0.03);
    parts.push(A.paint(U.tubePath(pts, wireAt, null, { tubular: Math.round(turns * 16), radial: 8 }).geometry, 'spring'));
  }
  // End cap in the outboard notch and the seal collar on the inboard end.
  {
    const plug = socketHead(6.3, 1.5, 5, 2.6);
    orient([...plug.metal, ...plug.dark], [0, 0, 36.1 + 1.5], [0, 0, 1]);
    for (const g of plug.metal) parts.push(A.paint(g, 'cap'));
    for (const g of plug.dark) parts.push(A.paint(g, 'socket'));
    parts.push(A.paint(latheZ([[5.3, -38], [5.3, -40], [7.85, -40], [7.85, -38]], 20), 'cap'));
  }
  return U.mergeGeometries(parts);
}

export function build(ctx) {
  const { SPEC, mats, U, bodies } = ctx;
  const { DRIVE, WHEEL, PT } = SPEC;

  const NR = DRIVE.chainringTeeth;
  const NC = DRIVE.cogTeeth;
  const zLine = DRIVE.chainline;
  const zShell = DRIVE.bbShellWidth / 2;
  const zCup = zShell + 0.011;
  const zRingIn = zLine + RING.faces[0] * MM;
  const zRingOut = zLine + RING.faces[1] * MM;
  const zArm = DRIVE.pedalSpindleZ;
  const armLen = DRIVE.crankLength;

  const A = makeAtlas(mats, U);
  const chainMat = mats.custom('drivetrain.chain', (T) => new T.MeshStandardMaterial({ color: 0x2a2b2e, metalness: 0.6, roughness: 0.5 }));
  const chainPinMat = mats.custom('drivetrain.chainPins', (T) => new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.5 }));
  const freewheelMat = mats.custom('drivetrain.freewheel', (T) => new T.MeshStandardMaterial({ color: 0x7c8086, metalness: 1, roughness: 0.36 }));

  // Meshes that must not cast shadows (switched off on the first update): decals, and parts
  // whose shadow is already cast by what surrounds them.
  const shadowless = [];
  const decalMaterial = (key, map) => mats.custom(key, (T) => new T.MeshStandardMaterial({
    map, transparent: true, metalness: 0.2, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));

  // Collects meshes, then merges them into one mesh per material.
  const batch = () => {
    const g = new THREE.Group();
    return {
      add(material, ...geos) {
        for (const geo of geos.flat()) g.add(new THREE.Mesh(geo, material));
      },
      build: () => U.mergeByMaterial(g),
    };
  };
  // One atlas mesh from finished geometries given in millimetres.
  const atlasMesh = (geos) => new THREE.Mesh(U.mergeGeometries(geos).scale(MM, MM, MM), A.material);

  // ------------------------------------------------------------ chain path
  // The loop lives in the swingarm frame: chainring centre at the origin, cog
  // centre at the rear axle. The pitch is nudged so a whole number of links
  // closes the loop exactly.
  const axle = PT.swingarm.rearAxle;
  const centres = Math.hypot(axle[0], axle[1]);
  const loopLength = (p) => {
    const rr = (NR * p) / TAU;
    const rc = (NC * p) / TAU;
    const al = Math.asin((rr - rc) / centres);
    return 2 * centres * Math.cos(al) + rr * (Math.PI + 2 * al) + rc * (Math.PI - 2 * al);
  };
  const links = Math.round(loopLength(DRIVE.chainPitch) / DRIVE.chainPitch);
  let lo = DRIVE.chainPitch * 0.98;
  let hi = DRIVE.chainPitch * 1.02;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (loopLength(mid) > links * mid) lo = mid;
    else hi = mid;
  }
  const pitch = (lo + hi) / 2;
  const ringR = (NR * pitch) / TAU;
  const cogR = (NC * pitch) / TAU;
  const alpha = Math.asin((ringR - cogR) / centres);
  const ux = -axle[0] / centres;
  const uy = -axle[1] / centres;
  const nx = -uy;
  const ny = ux;
  const ca = Math.cos(alpha);
  const sa = Math.sin(alpha);
  // tangent-point directions of the top and bottom runs
  const topX = -sa * ux + ca * nx;
  const topY = -sa * uy + ca * ny;
  const botX = -sa * ux - ca * nx;
  const botY = -sa * uy - ca * ny;
  const topAng = Math.atan2(topY, topX);
  const botAng = Math.atan2(botY, botX);
  const runLen = centres * ca;
  const ringArc = ringR * (Math.PI + 2 * alpha);
  const loopLen = links * pitch;
  const path = {
    // top run, from the cog forward to the chainring
    ax: axle[0] + cogR * topX, ay: axle[1] + cogR * topY, adx: ca * ux + sa * nx, ady: ca * uy + sa * ny,
    // bottom run, from the chainring back to the cog
    bx: ringR * botX, by: ringR * botY, bdx: -ca * ux + sa * nx, bdy: -ca * uy + sa * ny,
  };
  const seatR = 0.00395;
  const rollerR = 0.0039;
  // Chain offset that puts rollers in the chainring valleys (one valley lies on
  // the crank arm axis), and the cog rotation that then meshes with the chain.
  const chainPhase = runLen + ringR * topAng;
  const cogPhase = botAng - (chainPhase - 2 * runLen - ringArc) / cogR;

  // ------------------------------------------------------------ bottom bracket
  {
    const gold = [];
    const seal = [];
    for (const side of [1, -1]) {
      const cup = [
        latheZ([
          [0.0158, zShell], [0.0232, zShell], [0.0232, zShell + 0.0018], [0.0205, zShell + 0.0018],
          [0.0205, zCup - 0.0012], [0.0190, zCup], [0.0158, zCup], [0.0158, zCup - 0.0009],
        ], 48),
      ];
      const notched = [];
      const nNotch = 16;
      for (let k = 0; k < nNotch; k++) {
        const a0 = (k / nNotch) * TAU;
        const a1 = ((k + 1) / nNotch) * TAU;
        const d = 0.0019 / 0.0222;
        for (let i = 0; i <= 3; i++) {
          const a = a0 + d + ((a1 - a0 - 2 * d) * i) / 3;
          notched.push([0.0222 * Math.cos(a), 0.0222 * Math.sin(a)]);
        }
        for (let i = 1; i < 5; i++) {
          const f = Math.PI * (1 - i / 5);
          const u = 0.0019 * Math.cos(f);
          const v = -0.0019 * Math.sin(f);
          notched.push([(0.0222 + v) * Math.cos(a1) - u * Math.sin(a1), (0.0222 + v) * Math.sin(a1) + u * Math.cos(a1)]);
        }
      }
      cup.push(extrudeZ(notched, [circlePts(0, 0, 0.0203, 48)], zShell + 0.002, zCup - 0.0012, 0.0004));
      const face = [new THREE.RingGeometry(0.0096, 0.0158, 40).translate(0, 0, zCup - 0.0008)];
      if (side < 0) for (const g of [...cup, ...face]) g.rotateY(Math.PI);
      gold.push(...cup);
      seal.push(...face);
    }
    const g = U.tag(new THREE.Group(), 'bb', 'Profile Euro bottom bracket');
    const seals = new THREE.Mesh(U.mergeGeometries(seal), mats.plasticBlack);
    shadowless.push(seals);
    g.add(new THREE.Mesh(U.mergeGeometries(gold.map((geo) => (geo.index ? geo.toNonIndexed() : geo))), mats.goldAno), seals);
    bodies.frame.add(g);
  }

  // ------------------------------------------------------------------ cranks
  // Built in millimetres for the drive arm, then turned half a turn about Y for the other arm.
  const zc = zArm / MM - CRANK.pedalBossWidth / 2;
  const zIn = zRingOut / MM;
  const zSeat = zArm / MM;
  const zBoss = zSeat + CRANK.spindleBossProud;
  const L = armLen / MM;
  const bossR = CRANK.spindleBossDia / 2;
  const pedalBossR = CRANK.pedalBossDia / 2;
  const sprocketX = CRANK.sprocketBoltRadius;
  {
    // Tube section: a slightly squared oval that tapers evenly toward the pedal.
    const power = 2.5;
    const halfW = (x) => (CRANK.tubeWidth[0] + ((CRANK.tubeWidth[1] - CRANK.tubeWidth[0]) * x) / L) / 2;
    const halfT = (x) => (CRANK.tubeThickness[0] + ((CRANK.tubeThickness[1] - CRANK.tubeThickness[0]) * x) / L) / 2;
    const oval = (f) => {
      const c = Math.cos(f);
      const s = Math.sin(f);
      return [Math.sign(c) * Math.abs(c) ** (2 / power), Math.sign(s) * Math.abs(s) ** (2 / power)];
    };
    const surface = (x, f, lift = 0) => {
      const [c, s] = oval(f);
      const hw = halfW(x);
      const ht = halfT(x);
      const ny = (Math.sign(c) * Math.abs(c) ** (2 - 2 / power)) / hw;
      const nz = (Math.sign(s) * Math.abs(s) ** (2 - 2 / power)) / ht;
      const nl = Math.hypot(ny, nz);
      return { p: [x, hw * c + (lift * ny) / nl, zc + ht * s + (lift * nz) / nl], n: [0, ny / nl, nz / nl] };
    };
    // grid of the tube surface between two stations and two section angles
    const skin = (x0, x1, f0, f1, nf, uvAt, lift = 0) => {
      const pos = [];
      const nor = [];
      const uv = [];
      for (let j = 0; j < nf; j++) {
        const fa = f0 + ((f1 - f0) * j) / nf;
        const fb = f0 + ((f1 - f0) * (j + 1)) / nf;
        const q = [surface(x0, fa, lift), surface(x1, fa, lift), surface(x1, fb, lift), surface(x0, fb, lift)];
        for (const o of f1 > f0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
          pos.push(...q[o].p);
          nor.push(...q[o].n);
          uv.push(...uvAt(q[o].p));
        }
      }
      return geometryFrom(pos, nor, uv);
    };
    const weld = (cx, R, sgn) => {
      const ring = [];
      for (let i = 0; i < 28; i++) {
        const f = (i / 28) * TAU;
        let x = cx + sgn * R * 0.8;
        for (let it = 0; it < 3; it++) x = cx + sgn * Math.sqrt(R * R - (halfW(x) * oval(f)[0]) ** 2);
        ring.push(surface(x, f).p);
      }
      return U.tubePath(ring, 1.7, null, { tubular: 56, radial: 6, closed: true }).geometry;
    };

    const arms = [];
    for (const drive of [true, false]) {
      const geos = [];
      // spindle boss, proud of the tube on both faces, with the flush bolt seated in its end
      geos.push(A.paint(latheZ([[9.6, zIn], [bossR - 0.8, zIn], [bossR, zIn + 0.8], [bossR, zBoss - 1], [bossR - 1, zBoss], [9.6, zBoss]], 48), 'arm'));
      // broad grey head with a turned ring groove and a 6 mm hex socket; 32 segments keep the rim round
      const rb = CRANK.boltHeadDia / 2;
      const zb = zBoss + CRANK.boltHeadProud;
      const hexR = 6 / Math.sqrt(3);
      geos.push(
        A.paint(latheZ([
          [rb, zb - CRANK.boltHeadHeight], [rb, zb - 0.6], [rb - 0.6, zb], [rb - 1.9, zb],
          [rb - 2.2, zb - 0.35], [rb - 2.9, zb - 0.35], [rb - 3.2, zb], [6, zb],
        ], 32), 'bolt'),
        A.paint(extrudeZ(circlePts(0, 0, 6, 32), [circlePts(0, 0, hexR, 6)], zb - 4.5, zb), 'bolt'),
        A.paint(new THREE.CircleGeometry(hexR * 1.05, 6).translate(0, 0, zb - 4), 'socket'),
      );
      // pedal boss, threaded through
      const zPb = zSeat - CRANK.pedalBossWidth;
      geos.push(A.paint(latheZ([
        [7.15, zPb], [pedalBossR - 0.8, zPb], [pedalBossR, zPb + 0.8], [pedalBossR, zSeat - 0.8], [pedalBossR - 0.8, zSeat], [7.15, zSeat], [7.15, zPb],
      ], 40).translate(L, 0, 0), 'arm'));
      geos.push(skin(6, L - 4, 0, TAU, 36, () => A.cell.arm));
      geos.push(A.paint(weld(0, bossR, 1), 'arm'), A.paint(weld(L, pedalBossR, -1), 'arm'));
      // tone-on-tone mark on the outer face, reading from the spindle toward the pedal
      const mx = CRANK.markAt;
      const markSpan = REGION.mark[2] / MARK_SCALE / 2;
      geos.push(skin(mx - 9, mx + 9, Math.PI / 2 + 0.66, Math.PI / 2 - 0.66, 8, ([x, y]) => A.at('mark', (x - mx + markSpan) * MARK_SCALE, (markSpan - y) * MARK_SCALE), 0.15));
      if (drive) {
        // sprocket drive boss on the back of the arm and its bolt through the chainring
        geos.push(A.paint(new THREE.CylinderGeometry(7.5, 7.5, 7.5, 24).rotateX(Math.PI / 2).translate(sprocketX, 0, zIn + 3.75), 'arm'));
        // countersunk flush: the swingarm upright passes just inboard of the ring
        const sb = socketHead(4.5, 4.2, 5, 3);
        orient([...sb.metal, ...sb.dark], [sprocketX, 0, zRingIn / MM + 0.1], [0, 0, -1]);
        for (const g of sb.metal) geos.push(A.paint(g, 'boltBlack'));
        for (const g of sb.dark) geos.push(A.paint(g, 'socket'));
      } else {
        for (const g of geos) g.rotateY(Math.PI);
      }
      arms.push(...geos);
    }
    arms.push(A.paint(new THREE.CylinderGeometry(9.5, 9.5, 2 * zBoss - 6, 32, 1, true).rotateX(Math.PI / 2), 'axle'));
    const crank = U.tag(new THREE.Group(), 'crank', 'Profile Race crank');
    crank.add(atlasMesh(arms));
    bodies.crank.add(crank);

    // spindle spacers between the bearings and the arms; they turn with the spindle
    const spacers = [
      latheZ([[0.0096, zCup], [0.0125, zCup], [0.0135, zRingIn], [0.0096, zRingIn]], 32),
      latheZ([[0.0096, -zRingOut], [0.0152, -zRingOut], [0.0152, -zRingOut + 0.002], [0.0122, -zCup], [0.0096, -zCup]], 32),
    ];
    const sp = U.tag(new THREE.Group(), 'bb', 'Profile Euro bottom bracket spacers');
    sp.add(new THREE.Mesh(U.mergeGeometries(spacers), mats.silverAno));
    bodies.crank.add(sp);
  }

  // --------------------------------------------------------------- chainring
  {
    const g = U.tag(new THREE.Group(), 'chainring', 'Profile Imperial 30t');
    const [sinkW, sinkD] = RING.countersink;
    const zBack = zRingIn / MM;
    const rBody = RING.bodyRadius;
    const step = TAU / RING.positions;
    // layers from the back face to the front face; the last one carries the countersink rims
    const layer = (h, rim, grow) => ({
      h,
      outer: circlePts(0, 0, rBody - rim, 96),
      holes: [
        circlePts(0, 0, 9.6 + grow * 0.2, 32),
        circlePts(sprocketX, 0, 4.6 + grow * 0.3, 16),
        ...Array.from({ length: RING.positions - 1 }, (_, i) => teardrop((i + 1) * step, RING.slotInner, RING.slotOuter, grow)),
      ],
    });
    const body = loft([layer(zBack, 0.4, 0), layer(zBack + 0.4, 0, 0), layer(zIn - sinkD, 0, 0), layer(zIn, 0.4, sinkW)], { wall: () => [0, 0], cap: () => [0, 0] });
    body.scale(MM, MM, MM);
    const teeth = extrudeZ(sprocketOutline(NR, ringR, seatR, 0.0032), [circlePts(0, 0, 0.0546, 60)], zLine - 0.00105, zLine + 0.00105, 0.0004);
    g.add(new THREE.Mesh(U.mergeGeometries([body, teeth]), mats.goldAno));

    // Marks machined into the hub and anodised over, so they read as gold lines. The canvas is
    // in ring millimetres with the drive bolt hole toward +x.
    const size = 60;
    const tex = U.artTexture(512, 512, (c, w) => {
      const k = w / size;
      let shift = 0;
      const place = (angDeg, r, inward = false) => {
        const a = (angDeg * Math.PI) / 180;
        c.setTransform(k, 0, 0, k, w / 2 + r * Math.cos(a) * k + shift, w / 2 - r * Math.sin(a) * k + shift);
        c.rotate(Math.PI / 2 - a + (inward ? Math.PI : 0));
      };
      const arcText = (text, centreDeg, r, font, spread) => {
        c.font = font;
        [...text].forEach((ch, i) => {
          place(centreDeg + spread * ((text.length - 1) / 2 - i), r);
          c.fillText(ch, 0, 0);
        });
      };
      const leaf = (angDeg) => {
        place(angDeg, 24.6);
        c.lineWidth = 0.45;
        c.beginPath();
        c.moveTo(-5.2, 1);
        c.quadraticCurveTo(-1, -3.6, 5.2, -0.6);
        c.quadraticCurveTo(0.5, 3.4, -5.2, 1);
        c.moveTo(-5.2, 1);
        c.quadraticCurveTo(0, -0.6, 5.2, -0.6);
        c.stroke();
      };
      const engrave = () => {
        arcText('Profile', 225, 23.6, 'italic 700 5.4px Georgia, "Times New Roman", serif', 8.6);
        arcText('Racing', 135, 23.8, 'italic 700 4.6px Georgia, "Times New Roman", serif', 7.6);
        leaf(285);
        leaf(75);
        c.font = '700 4.4px Georgia, "Times New Roman", serif';
        place(0, 24, true);
        c.fillText(String(NR), 0, 0);
      };
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      // lit edge of each cut first, then the shadowed cut over it
      shift = 1.5;
      c.fillStyle = c.strokeStyle = 'rgba(255, 238, 178, 0.5)';
      engrave();
      shift = 0;
      c.fillStyle = c.strokeStyle = 'rgba(96, 62, 4, 0.8)';
      engrave();
    });
    const ringDecal = new THREE.Mesh(new THREE.PlaneGeometry(size * MM, size * MM), decalMaterial('drivetrain.ringMarks', tex));
    ringDecal.position.z = zRingOut + 0.00004;
    shadowless.push(ringDecal);
    g.add(ringDecal);
    bodies.crank.add(g);
  }

  // ---------------------------------------------------------------- freewheel
  const cog = new THREE.Group();
  {
    const zf = WHEEL.rear.cogZ;
    const b = batch();
    b.add(freewheelMat, latheZ([
      [0.0240, zf - 0.0080], [0.0285, zf - 0.0080], [0.0300, zf - 0.0065], [0.0300, zf - 0.0035], [0.0312, zf - 0.0035],
      [0.0312, zf + 0.0035], [0.0300, zf + 0.0035], [0.0300, zf + 0.0065], [0.0285, zf + 0.0080], [0.0240, zf + 0.0080], [0.0240, zf - 0.0080],
    ], 48));
    b.add(freewheelMat, extrudeZ(sprocketOutline(NC, cogR, seatR, 0.0032), [circlePts(0, 0, 0.0305, 40)], zf - 0.00105, zf + 0.00105, 0.0004));
    cog.add(b.build());
    cog.position.set(axle[0], axle[1], 0);
    const g = U.tag(new THREE.Group(), 'wheels', 'Freewheel 18t');
    g.add(cog);
    bodies.swingarm.add(g);

    // inner body: threads onto the hub, so it turns with the wheel
    const inner = batch();
    inner.add(mats.steel, latheZ([[0.0175, zf - 0.0088], [0.0236, zf - 0.0088], [0.0236, zf + 0.0064], [0.0175, zf + 0.0064]], 40));
    const bore = [];
    for (let k = 0; k < 4; k++) {
      const a0 = (k / 4) * TAU;
      const half = 0.0026 / 0.0175;
      for (let i = 0; i <= 8; i++) {
        const a = a0 + half + ((TAU / 4 - 2 * half) * i) / 8;
        bore.push([0.0175 * Math.cos(a), 0.0175 * Math.sin(a)]);
      }
      const a1 = a0 + TAU / 4;
      for (const [r, s] of [[0.0206, -1], [0.0206, 1]]) {
        bore.push([r * Math.cos(a1) - s * 0.0026 * Math.sin(a1), r * Math.sin(a1) + s * 0.0026 * Math.cos(a1)]);
      }
    }
    inner.add(mats.steel, extrudeZ(circlePts(0, 0, 0.0236, 40), [bore], zf + 0.0064, zf + 0.0088, 0.0003));
    bodies.rearWheel.add(U.tag(inner.build(), 'wheels', 'Freewheel 18t'));
  }

  // -------------------------------------------------------------------- chain
  const plateGeo = U.mergeGeometries([halfLinkPlate(pitch, 1), halfLinkPlate(pitch, -1)]);
  // rollers and pins share one mesh; vertex colours keep the pin ends a little lighter than the rollers
  // both tints sit below the sheet colours because the stage lighting lifts mid greys
  const tint = (geo, hex) => {
    const col = new THREE.Color(hex);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  };
  const rollerGeo = U.mergeGeometries([
    tint(new THREE.CylinderGeometry(rollerR, rollerR, 0.0023, 14, 1, true).rotateX(Math.PI / 2), 0x28292c),
    tint(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0078, 14).rotateX(Math.PI / 2), 0x303236),
  ]);
  const plates = new THREE.InstancedMesh(plateGeo, chainMat, links);
  const rollers = new THREE.InstancedMesh(rollerGeo, chainPinMat, links);
  plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // both meshes read the same per-link transforms
  rollers.instanceMatrix = plates.instanceMatrix;
  shadowless.push(rollers);
  {
    const g = U.tag(new THREE.Group(), 'chain', 'Shadow Interlock V2 half-link chain');
    g.position.z = zLine;
    g.add(plates, rollers);
    bodies.swingarm.add(g);
  }

  // ------------------------------------------------------------------- pedals
  {
    const q = DRIVE.pedal.qFactor / MM;
    for (const [body, right] of [['pedalR', true], ['pedalL', false]]) {
      const geo = malletGeometry(A, U, DRIVE.pedal, right).translate(0, 0, q);
      if (!right) mirrorZ(geo);
      const g = U.tag(new THREE.Group(), 'pedals', 'Crankbrothers Mallet E pedal');
      g.add(new THREE.Mesh(geo.scale(MM, MM, MM), A.material));
      bodies[body].add(g);
    }

    // The spindles screw into the arms, so they belong to the crank body: seat flange, flare,
    // plain shaft into the seal collar, and the hex socket seen through the threaded boss.
    const shaftR = MALLET.spindleShaftDia / 2;
    const flangeR = MALLET.spindleFlangeDia / 2;
    const spindles = [];
    for (const side of [1, -1]) {
      const geos = [
        A.paint(latheZ([[5, 0], [flangeR, 0], [flangeR, 1.9], [flangeR - 0.5, 2.4]], 24), 'spindle'),
        A.paint(latheZ([[flangeR - 0.5, 2.4], [7, 3.2], [6, 4.6], [5.4, 6.4], [shaftR, 8.5], [shaftR, q - 37]], 24, false), 'spindle'),
      ];
      const end = socketHead(7, 2, 8, 4);
      orient([...end.metal, ...end.dark], [0, 0, -12.7], [0, 0, -1]);
      for (const g of end.metal) geos.push(A.paint(g, 'spindle'));
      for (const g of end.dark) geos.push(A.paint(g, 'socket'));
      for (const g of geos) {
        if (side < 0) g.rotateY(Math.PI);
        g.translate(side * L, 0, side * zSeat);
      }
      spindles.push(...geos);
    }
    const g = U.tag(new THREE.Group(), 'pedals', 'Crankbrothers Mallet E pedal spindle');
    g.add(atlasMesh(spindles));
    bodies.crank.add(g);
  }

  // ------------------------------------------------------------------ update
  const pts = new Float32Array((links + 1) * 2);
  const im = plates.instanceMatrix.array;
  for (let i = 0; i < links; i++) {
    im[i * 16 + 10] = 1;
    im[i * 16 + 15] = 1;
  }
  let lastTurn = NaN;
  let first = true;

  function update(state) {
    if (first) {
      first = false;
      for (const m of shadowless) m.castShadow = false;
    }
    const turn = state.q.crank - state.q.swingarm;
    if (turn === lastTurn) return;
    lastTurn = turn;
    cog.rotation.z = cogPhase - DRIVE.ratio * turn;
    let s0 = (chainPhase + ringR * turn) % loopLen;
    if (s0 < 0) s0 += loopLen;
    for (let i = 0; i <= links; i++) {
      let s = s0 + i * pitch;
      if (s >= loopLen) s -= loopLen;
      let x;
      let y;
      if (s < runLen) {
        x = path.ax + path.adx * s;
        y = path.ay + path.ady * s;
      } else if (s < runLen + ringArc) {
        const a = topAng - (s - runLen) / ringR;
        x = ringR * Math.cos(a);
        y = ringR * Math.sin(a);
      } else if (s < 2 * runLen + ringArc) {
        const d = s - runLen - ringArc;
        x = path.bx + path.bdx * d;
        y = path.by + path.bdy * d;
      } else {
        const a = botAng - (s - 2 * runLen - ringArc) / cogR;
        x = axle[0] + cogR * Math.cos(a);
        y = axle[1] + cogR * Math.sin(a);
      }
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    for (let i = 0; i < links; i++) {
      const x = pts[i * 2];
      const y = pts[i * 2 + 1];
      const dx = pts[i * 2 + 2] - x;
      const dy = pts[i * 2 + 3] - y;
      const inv = 1 / Math.hypot(dx, dy);
      const o = i * 16;
      im[o] = dx * inv;
      im[o + 1] = dy * inv;
      im[o + 4] = -dy * inv;
      im[o + 5] = dx * inv;
      im[o + 12] = x;
      im[o + 13] = y;
    }
    plates.instanceMatrix.needsUpdate = true;
  }

  update({ q: { crank: 0, swingarm: 0 } });
  first = true;
  plates.computeBoundingSphere();
  rollers.computeBoundingSphere();

  return { update };
}

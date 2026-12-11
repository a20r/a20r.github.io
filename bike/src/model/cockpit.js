// Cockpit: headset top parts, Monē stem and Light Bar, DMR Deathgrip grips, brass
// plugs, TRP Slate Evo levers, dropper remote, and the hoses and cable that leave the bars.

import * as THREE from 'three';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const Y_AXIS = new V3(0, 1, 0);
const lerp = (a, b, t) => a + (b - a) * t;
const sat = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => {
  const s = sat(t);
  return s * s * (3 - 2 * s);
};

const _q = new THREE.Quaternion();
const _v = new V3();

// Solid of revolution about +Y from [radius, y, soft?] rows, listed bottom to top up the outside.
// Each band has its own vertices, so corners are sharp unless a row is flagged soft.
function lathe(profile, seg = 32) {
  const n = profile.length;
  const bandN = [];
  for (let i = 0; i < n - 1; i++) {
    const dr = profile[i + 1][0] - profile[i][0];
    const dy = profile[i + 1][1] - profile[i][1];
    const l = Math.hypot(dr, dy) || 1;
    bandN.push([dy / l, -dr / l]);
  }
  const rowN = (row, band) => {
    if (!profile[row][2] || row === 0 || row === n - 1) return bandN[band];
    const a = bandN[row - 1];
    const b = bandN[row];
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let b = 0; b < n - 1; b++) {
    const base = pos.length / 3;
    for (const row of [b, b + 1]) {
      const [r, y] = profile[row];
      const [nr, ny] = rowN(row, b);
      for (let i = 0; i <= seg; i++) {
        const phi = (i / seg) * TAU;
        const s = Math.sin(phi);
        const c = Math.cos(phi);
        pos.push(r * s, y, r * c);
        nor.push(nr * s, ny, nr * c);
        uv.push(i / seg, row / (n - 1));
      }
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i;
      const d = a + seg + 1;
      if (profile[b][0] > 0) idx.push(a, a + 1, d);
      if (profile[b + 1][0] > 0) idx.push(d + 1, d, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const cyl = (r, h, seg = 20, rTop = r) => new THREE.CylinderGeometry(rTop, r, h, seg);

// Turn a geometry built about +Y so that +Y points along `dir`, then move it to `at`.
function aim(geo, at, dir) {
  _q.setFromUnitVectors(Y_AXIS, _v.copy(dir).normalize());
  geo.applyQuaternion(_q);
  return geo.translate(at.x, at.y, at.z);
}

// Y-aligned cylinder spanning a -> b.
function rod(a, b, r, seg = 16, rEnd = r) {
  const d = new V3().subVectors(b, a);
  return aim(cyl(r, d.length(), seg, rEnd), new V3().addVectors(a, b).multiplyScalar(0.5), d);
}

// Socket-head cap screw along +Y with the head top at y = 0.
function capScrew(R, h, seg = 12) {
  const c = R * 0.14;
  const rs = R * 0.55;
  return lathe([[R, -h], [R, -c], [R - c, 0], [rs, 0], [rs, -h * 0.6], [0, -h * 0.6]], seg);
}

function roundRect(cx, cy, w, h, r, n = 4) {
  const out = [];
  const cs = [[cx + w / 2 - r, cy + h / 2 - r], [cx - w / 2 + r, cy + h / 2 - r], [cx - w / 2 + r, cy - h / 2 + r], [cx + w / 2 - r, cy - h / 2 + r]];
  cs.forEach(([x, y], k) => {
    for (let i = 0; i <= n; i++) {
      const a = ((k + i / n) * Math.PI) / 2;
      out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
  });
  return out;
}

// Polyline through `corners` with each interior corner replaced by an arc of the given radius.
function filletPath(corners, radius, arcSteps = 10, maxStep = 0.008) {
  const out = [corners[0].clone()];
  const pushLine = (to) => {
    const from = out[out.length - 1];
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / maxStep));
    for (let i = 1; i <= n; i++) out.push(from.clone().lerp(to, i / n));
  };
  for (let i = 1; i < corners.length - 1; i++) {
    const p = corners[i];
    const d1 = p.clone().sub(corners[i - 1]).normalize();
    const d2 = corners[i + 1].clone().sub(p).normalize();
    const alpha = Math.acos(sat(d1.dot(d2)));
    const tl = radius * Math.tan(alpha / 2);
    const n1 = d2.clone().addScaledVector(d1, -d1.dot(d2)).normalize();
    const start = p.clone().addScaledVector(d1, -tl);
    const centre = start.clone().addScaledVector(n1, radius);
    pushLine(start);
    for (let k = 1; k <= arcSteps; k++) {
      const th = (alpha * k) / arcSteps;
      out.push(centre.clone().addScaledVector(n1, -radius * Math.cos(th)).addScaledVector(d1, radius * Math.sin(th)));
    }
  }
  pushLine(corners[corners.length - 1]);
  return out;
}

// Skin of superellipse sections through `pts`. `ref` fixes the section's second axis;
// sec(i) returns the half sizes across and along `ref` and the exponent (2 is an ellipse).
function sectionSweep(pts, ref, sec, radial = 24) {
  const n = pts.length;
  const pos = [];
  const nor = [];
  const idx = [];
  const T = new V3();
  const N = new V3();
  const B = new V3();
  for (let i = 0; i < n; i++) {
    T.copy(pts[Math.min(i + 1, n - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    N.crossVectors(ref, T).normalize();
    B.crossVectors(T, N);
    const { a, b, e } = sec(i);
    for (let j = 0; j < radial; j++) {
      const th = (j / radial) * TAU;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const cx = Math.sign(c) * Math.abs(c) ** (2 / e);
      const sx = Math.sign(s) * Math.abs(s) ** (2 / e);
      const nx = (Math.sign(c) * Math.abs(cx) ** (e - 1)) / a;
      const ny = (Math.sign(s) * Math.abs(sx) ** (e - 1)) / b;
      const nl = Math.hypot(nx, ny) || 1;
      const p = pts[i];
      pos.push(p.x + N.x * a * cx + B.x * b * sx, p.y + N.y * a * cx + B.y * b * sx, p.z + N.z * a * cx + B.z * b * sx);
      nor.push((N.x * nx + B.x * ny) / nl, (N.y * nx + B.y * ny) / nl, (N.z * nx + B.z * ny) / nl);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      idx.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Decal strip. at(u, t) returns [point, normal] for texture u in {0, 1} and t in 0..1 across it.
// The artwork reads along u with its top at t = 1 and faces along du x dt.
function decalStrip(at, cols = 1) {
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= 1; i++) {
    for (let j = 0; j <= cols; j++) {
      const [p, n] = at(i, j / cols);
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(i, j / cols);
    }
  }
  for (let j = 0; j < cols; j++) idx.push(j, cols + 1 + j, j + 1, j + 1, cols + 1 + j, cols + 2 + j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Decal wrapped part way round a tube from a to b, centred on the side that faces `facing`.
function arcDecal(a, b, radius, arc, facing, cols = 12) {
  const axis = new V3().subVectors(b, a).normalize();
  const f = facing.clone().addScaledVector(axis, -facing.dot(axis)).normalize();
  const up = new V3().crossVectors(f, axis);
  return decalStrip((u, t) => {
    const ang = (t - 0.5) * arc;
    const n = f.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
    return [(u ? b : a).clone().addScaledVector(n, radius), n];
  }, cols);
}

// Cubic Hermite point and derivative with end tangents t0 * k and t1 * k.
function hermite(out, p0, t0, p1, t1, k, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const a = 2 * u3 - 3 * u2 + 1;
  const b = (u3 - 2 * u2 + u) * k;
  const c = -2 * u3 + 3 * u2;
  const d = (u3 - u2) * k;
  return out.set(a * p0.x + b * t0.x + c * p1.x + d * t1.x, a * p0.y + b * t0.y + c * p1.y + d * t1.y, a * p0.z + b * t0.z + c * p1.z + d * t1.z);
}

function hermiteTangent(out, p0, t0, p1, t1, k, u) {
  const u2 = u * u;
  const a = 6 * u2 - 6 * u;
  const b = (3 * u2 - 4 * u + 1) * k;
  const d = (3 * u2 - 2 * u) * k;
  return out.set(a * (p0.x - p1.x) + b * t0.x + d * t1.x, a * (p0.y - p1.y) + b * t0.y + d * t1.y, a * (p0.z - p1.z) + b * t0.z + d * t1.z);
}

const _ha = new V3();
const _hb = new V3();
function hermiteLength(p0, t0, p1, t1, k, steps = 20) {
  let len = 0;
  _ha.copy(p0);
  for (let i = 1; i <= steps; i++) {
    hermite(_hb, p0, t0, p1, t1, k, i / steps);
    len += _ha.distanceTo(_hb);
    _ha.copy(_hb);
  }
  return len;
}

// A hose or cable through nodes that ride on different bodies. Every span is a Hermite
// curve. One node may be `free`: it sits off the chord between its neighbours, out along
// a bulge direction, as far as it takes to keep the hose the length it had in the
// reference pose. That is the loop that grows and shrinks as the bodies move. The free
// node's neighbours need explicit tangents. Buffers are allocated once and rewritten in place.
function makeHose(nodes, radius, material, radial = 8) {
  const last = nodes.length - 1;
  let rings = 1;
  for (let i = 0; i < last; i++) rings += nodes[i].n;
  const pos = new Float32Array(rings * radial * 3);
  const nor = new Float32Array(rings * radial * 3);
  const centre = new Float32Array(rings * 3);
  const tangent = new Float32Array(rings * 3);
  const idx = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      idx.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere();
  const mesh = new THREE.Mesh(geo, material);

  const P = nodes.map(() => new V3());
  const T = nodes.map(() => new V3());
  const K = new Float32Array(nodes.length);
  const first = new Int32Array(nodes.length);
  for (let i = 0, r = 0; i < last; i++) {
    first[i] = r;
    r += nodes[i].n;
  }
  const freeAt = nodes.findIndex((nd) => nd.free);
  let total = 0;
  const p = new V3();
  const d = new V3();
  const N = new V3();
  const B = new V3();
  const lo = new V3();
  const hi = new V3();
  const mid = new V3();
  const bulge = new V3();

  function place(rel) {
    for (let i = 0; i <= last; i++) if (i !== freeAt) P[i].copy(nodes[i].p).applyMatrix4(rel[nodes[i].body]);
    if (freeAt > 0) {
      const f = freeAt;
      mid.addVectors(P[f - 1], P[f + 1]).multiplyScalar(0.5);
      T[f].subVectors(P[f + 1], P[f - 1]).normalize();
      bulge.set(0, 0, 0);
      for (const b of nodes[f].free.toward) bulge.addScaledVector(p.copy(b.dir).transformDirection(rel[b.body]), b.weight);
      bulge.addScaledVector(T[f], -bulge.dot(T[f])).normalize();
      P[f].copy(mid);
    }
    for (let i = 0; i <= last; i++) {
      if (i === freeAt) continue;
      if (nodes[i].t) T[i].copy(nodes[i].t).transformDirection(rel[nodes[i].body]);
      else T[i].copy(P[Math.min(i + 1, last)]).sub(P[Math.max(i - 1, 0)]).normalize();
    }
  }

  // Samples span i into the centre-line buffers and returns its length.
  function sample(i, k) {
    const n = nodes[i].n;
    const count = i === last - 1 ? n + 1 : n;
    let len = 0;
    for (let j = 0; j <= n; j++) {
      hermite(p, P[i], T[i], P[i + 1], T[i + 1], k, j / n);
      if (j > 0) len += p.distanceTo(d);
      d.copy(p);
      if (j < count) {
        const o = (first[i] + j) * 3;
        centre[o] = p.x;
        centre[o + 1] = p.y;
        centre[o + 2] = p.z;
        hermiteTangent(p, P[i], T[i], P[i + 1], T[i + 1], k, j / n).normalize();
        tangent[o] = p.x;
        tangent[o + 1] = p.y;
        tangent[o + 2] = p.z;
      }
    }
    return len;
  }

  // Moves the free node `out` along the bulge and returns the length of the two spans it joins.
  function bulgeTo(out) {
    const f = freeAt;
    P[f].copy(mid).addScaledVector(bulge, out);
    K[f - 1] = P[f].distanceTo(P[f - 1]);
    K[f] = P[f].distanceTo(P[f + 1]);
    return hermiteLength(P[f - 1], T[f - 1], P[f], T[f], K[f - 1]) + hermiteLength(P[f], T[f], P[f + 1], T[f + 1], K[f]);
  }

  function shape(reference) {
    let fixed = 0;
    for (let i = 0; i < last; i++) {
      if (freeAt > 0 && (i === freeAt - 1 || i === freeAt)) continue;
      K[i] = P[i].distanceTo(P[i + 1]);
      fixed += sample(i, K[i]);
    }
    if (freeAt < 0) return;
    if (reference) {
      total = fixed + bulgeTo(nodes[freeAt].free.out);
    } else if (bulgeTo(0) < total - fixed) {
      let a = 0;
      let b = 0.6;
      for (let it = 0; it < 20; it++) {
        const m = (a + b) / 2;
        if (bulgeTo(m) < total - fixed) a = m;
        else b = m;
      }
      bulgeTo((a + b) / 2);
    }
    sample(freeAt - 1, K[freeAt - 1]);
    sample(freeAt, K[freeAt]);
  }

  function write() {
    lo.set(Infinity, Infinity, Infinity);
    hi.set(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < rings; i++) {
      const o = i * 3;
      p.set(centre[o], centre[o + 1], centre[o + 2]);
      d.set(tangent[o], tangent[o + 1], tangent[o + 2]);
      // carry the ring's normal along without twist
      if (i === 0) {
        N.set(0, 1, 0).cross(d);
        if (N.lengthSq() < 1e-4) N.set(1, 0, 0).cross(d);
      } else {
        N.addScaledVector(d, -N.dot(d));
      }
      N.normalize();
      B.crossVectors(d, N);
      lo.min(p);
      hi.max(p);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * TAU;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const nx = c * N.x + s * B.x;
        const ny = c * N.y + s * B.y;
        const nz = c * N.z + s * B.z;
        const w = (i * radial + j) * 3;
        pos[w] = p.x + radius * nx;
        pos[w + 1] = p.y + radius * ny;
        pos[w + 2] = p.z + radius * nz;
        nor[w] = nx;
        nor[w + 1] = ny;
        nor[w + 2] = nz;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
    geo.boundingSphere.center.addVectors(lo, hi).multiplyScalar(0.5);
    geo.boundingSphere.radius = lo.distanceTo(hi) / 2 + radius;
  }

  return {
    mesh,
    // Fixes the total length from the pose in `rel`, with the free node as far out as its `out`.
    setReference(rel) {
      place(rel);
      shape(true);
    },
    update(rel) {
      place(rel);
      shape(false);
      write();
    },
  };
}

export function build(ctx) {
  const { SPEC, mats, U, bodies, world } = ctx;
  const { PT, TUBE, CAD, FORK, AXES, BODIES } = SPEC;
  const S = PT.steer;
  const H = S.headTubeTop[1];
  const yc = S.stemClamp[1];
  const C = new V3(...S.barClamp);
  const rBar = TUBE.bar / 2;
  const rClamp = TUBE.barClamp / 2;
  const noShadow = [];

  const satin = mats.custom('cockpit.barSatin', (T) => new T.MeshPhysicalMaterial({
    color: 0x111113, metalness: 0.2, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5,
  }));
  const hoseMat = mats.custom('cockpit.hose', (T) => new T.MeshStandardMaterial({ color: 0x0c0c0e, metalness: 0, roughness: 0.4 }));
  const dark = mats.custom('cockpit.dark', (T) => new T.MeshStandardMaterial({ color: 0x040404, metalness: 0, roughness: 0.95 }));
  const decalMat = (key, map, extra = {}) => mats.custom(key, (T) => new T.MeshStandardMaterial({
    map, transparent: true, roughness: 0.5, metalness: 0.3, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra,
  }));

  const put = (group, geo, mat) => {
    group.add(new THREE.Mesh(geo, mat));
    return geo;
  };
  // Merges a group to one mesh per material. Only the materials listed in `casts` throw
  // shadows: small hardware would double its draw calls for shadows nobody can see.
  const merge = (group, casts = []) => {
    const merged = U.mergeByMaterial(group);
    for (const m of merged.children) if (!casts.includes(m.material)) noShadow.push(m);
    return merged;
  };
  const finish = (group, parent, part, label, casts) => {
    const merged = U.tag(merge(group, casts), part, label);
    parent.add(merged);
    return merged;
  };
  const zCyl = (r, z0, z1, seg = 20) => cyl(r, Math.abs(z1 - z0), seg).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
  const xCyl = (r, x0, x1, seg = 20) => cyl(r, Math.abs(x1 - x0), seg).rotateZ(-Math.PI / 2).translate((x0 + x1) / 2, 0, 0);
  const box = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

  // ================================================================ headset
  const stemBottom = H + 0.020;
  const stemTop = H + 0.060;
  {
    const g = new THREE.Group();
    const y0 = H + 0.0026;
    put(g, lathe([[0.0241, y0], [0.0247, y0 + 0.0006], [0.0247, y0 + 0.0019], [0.0235, y0 + 0.0032], [0.016, y0 + 0.0032]], 48), mats.steel);
    finish(g, bodies.steer, 'headset', 'Headset bearing cover');
  }

  // =========================================================== brass spacers
  // Only the outside and the exposed top of each ring: the stack hides the other faces.
  const ring = (y, h, r = 0.0172) => lathe([[r - 0.0004, y], [r, y + 0.0004], [r, y + h - 0.0004], [r - 0.0004, y + h], [0.0143, y + h]], 40);
  {
    const g = new THREE.Group();
    const b0 = H + 0.0058;
    const b1 = H + 0.0146;
    const cone = [[0.0227, b0], [0.0232, b0 + 0.0005], [0.0232, b0 + 0.0017]];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      cone.push([0.0174 + 0.0052 * (1 - t) ** 2.2, lerp(b0 + 0.0022, b1 - 0.0006, t), i > 0 && i < 6]);
    }
    cone.push([0.017, b1]);
    put(g, lathe(cone, 48), mats.brass);
    put(g, ring(b1, 0.0027), mats.brass);
    put(g, ring(b1 + 0.0027, stemBottom - b1 - 0.0027), mats.brass);
    put(g, ring(stemTop, 0.005), mats.brass);
    finish(g, bodies.steer, 'brass', 'Headset spacers');
  }
  {
    const g = new THREE.Group();
    const t0 = stemTop + 0.005;
    put(g, lathe([
      [0.0168, t0], [0.0173, t0 + 0.0005], [0.0173, t0 + 0.0022], [0.0163, t0 + 0.0034],
      [0.0086, t0 + 0.0044, true], [0.0064, t0 + 0.0044], [0.0064, t0 + 0.0018], [0.0035, t0 + 0.0018],
    ], 40), mats.brass);
    put(g, capScrew(0.005, 0.003, 16).translate(0, t0 + 0.0048, 0), mats.steel);
    put(g, new THREE.CircleGeometry(0.0027, 6).rotateX(-Math.PI / 2).translate(0, t0 + 0.0031, 0), dark);
    finish(g, bodies.steer, 'brass', 'Top cap');
  }

  // =================================================================== stem
  // Steerer clamp tube and bar clamp sleeve brazed straight onto each other: at 35 mm reach there is no extension.
  const sleeveR = 0.0192;
  const clampR = 0.0172;
  {
    const g = new THREE.Group();
    const steel = mats.frameSteel;
    const brass = mats.brassBraze;
    put(g, lathe([[clampR - 0.0006, stemBottom], [clampR, stemBottom + 0.0006], [clampR, stemTop - 0.0006], [clampR - 0.0006, stemTop]], 48), steel);

    // Split binder behind the steerer with two cross bolts, heads on the drive side.
    const bx = -0.0222;
    for (const sy of [-1, 1]) {
      const y = yc + sy * 0.0105;
      for (const sz of [-1, 1]) put(g, zCyl(0.0062, sz * 0.0009, sz * 0.0135, 16).translate(bx, y, 0), steel);
      put(g, aim(capScrew(0.0043, 0.0048), new V3(bx, y, 0.0191), new V3(0, 0, 1)), mats.steel);
      put(g, zCyl(0.0053, 0.0135, 0.0143, 12).translate(bx, y, 0), mats.steel);
      put(g, zCyl(0.0026, -0.0152, -0.0135, 8).translate(bx, y, 0), mats.steel);
      put(g, new THREE.CircleGeometry(0.0023, 6).translate(bx, y, 0.0191 - 0.0027), dark);
    }
    for (const sz of [-1, 1]) {
      put(g, box(-0.0236, -0.013, yc - 0.0105, yc + 0.0105, Math.min(sz * 0.0009, sz * 0.0125), Math.max(sz * 0.0009, sz * 0.0125)), steel);
      put(g, rod(new V3(-0.0122, yc - 0.0165, sz * 0.0127), new V3(-0.0122, yc + 0.0165, sz * 0.0127), 0.0019, 8), brass);
    }
    put(g, box(-0.0276, -0.0165, yc - 0.0155, yc + 0.0155, -0.0007, 0.0007), dark);
    put(g, box(-0.01735, -0.0165, stemBottom + 0.0004, stemTop - 0.0004, -0.0007, 0.0007), dark);

    // Bar clamp sleeve, split on the vertical plane through the bar for a four-bolt faceplate.
    const sl = 0.022;
    put(g, lathe([[rClamp + 0.0001, -sl], [sleeveR - 0.0006, -sl], [sleeveR, -sl + 0.0006], [sleeveR, sl - 0.0006], [sleeveR - 0.0006, sl], [rClamp + 0.0001, sl]], 48)
      .rotateX(Math.PI / 2).translate(C.x, C.y, 0), steel);
    for (const sy of [-1, 1]) {
      put(g, box(C.x - 0.0006, C.x + 0.0006, C.y + sy * sleeveR - 0.0004, C.y + sy * sleeveR + 0.0004, -sl + 0.0002, sl - 0.0002), dark);
      for (const sz of [-1, 1]) {
        const y = C.y + sy * 0.0241;
        const z = sz * 0.0135;
        put(g, xCyl(0.0057, C.x - 0.0105, C.x - 0.0006, 14).translate(0, y, z), steel);
        put(g, xCyl(0.0057, C.x + 0.0006, C.x + 0.0098, 14).translate(0, y, z), steel);
        put(g, aim(capScrew(0.0042, 0.0046), new V3(C.x + 0.0144, y, z), new V3(1, 0, 0)), mats.steel);
        put(g, new THREE.CircleGeometry(0.0022, 6).rotateY(Math.PI / 2).translate(C.x + 0.0144 - 0.0026, y, z), dark);
        for (const sx of [-1, 1]) {
          put(g, new THREE.SphereGeometry(1, 8, 6).scale(0.0046, 0.003, 0.0068).translate(C.x + sx * 0.0057, C.y + sy * 0.0187, z), brass);
        }
      }
    }

    // Fillet between the two tubes: a bead along the valley where a ball would touch both.
    {
      const rho = 0.003;
      const R1 = clampR + rho;
      const R2 = sleeveR + rho;
      const phi0 = Math.acos((R1 - C.x) / R2);
      const loop = [];
      const n = 20;
      for (let i = 0; i <= n; i++) {
        const phi = lerp(phi0, TAU - phi0, i / n);
        const x = C.x + R2 * Math.cos(phi);
        loop.push(new V3(x, C.y + R2 * Math.sin(phi), Math.sqrt(Math.max(R1 * R1 - x * x, 0))));
      }
      for (let i = n - 1; i > 0; i--) loop.push(new V3(loop[i].x, loop[i].y, -loop[i].z));
      const curve = new THREE.CatmullRomCurve3(loop, true, 'centripetal');
      const bead = U.sweep(curve, 0.0047, 48, 8, true);
      const reps = Math.round(curve.getLength() / 0.0042);
      const uv = bead.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * reps);
      put(g, bead, brass);
    }

    // "MONĒ" stamped up both sides of the steerer clamp.
    const stamp = U.artTexture(256, 64, (c, w, h) => {
      c.fillStyle = 'rgba(214, 196, 160, 0.62)';
      c.font = `700 ${Math.round(h * 0.72)}px "Helvetica Neue", Arial, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('MONE', w / 2, h * 0.56);
      const m = c.measureText('MONE');
      const eW = c.measureText('E').width;
      c.fillRect(w / 2 + m.width / 2 - eW * 0.92, h * 0.08, eW * 0.8, h * 0.07);
    });
    const stampMat = decalMat('cockpit.stemStamp', stamp, { metalness: 0.6, roughness: 0.45 });
    for (const sz of [-1, 1]) {
      put(g, arcDecal(new V3(0, yc - 0.014, 0), new V3(0, yc + 0.014, 0), clampR + 0.0003, 0.5, new V3(0.1, 0, sz), 6), stampMat);
    }
    finish(g, bodies.steer, 'stem', null, [steel]);
  }

  // ==================================================================== bar
  const gripMid = new V3(...S.gripCentre);
  const barEnd = new V3(...S.barEnd);
  const gDir = barEnd.clone().sub(gripMid).normalize();
  const bendZ = 0.125;
  const upper = gripMid.clone().addScaledVector(gDir, (bendZ - gripMid.z) / gDir.z);
  const lower = new V3(C.x, C.y, 0.05);
  const riser = upper.clone().sub(lower);
  const riserLen = riser.length();
  riser.normalize();
  // forward-facing normal of the plane each riser lies in
  const faceN = new V3(riser.y, -riser.x, 0).normalize();
  // Point on the right grip axis at steer-frame z.
  const barAt = (z) => upper.clone().addScaledVector(gDir, (z - bendZ) / gDir.z);
  const boxA = 0.0122;
  const boxB = 0.0138;
  const boxE = 3;
  {
    const g = new THREE.Group();
    const path = filletPath([C.clone(), lower, upper, barAt(barEnd.z)], 0.028, 10);
    const along = [0];
    for (let i = 1; i < path.length; i++) along.push(along[i - 1] + path[i].distanceTo(path[i - 1]));
    const bendEnd = along[path.findIndex((p) => p.z > bendZ + 0.011)];
    // past the bends the tube is straight and round, so its two ends are enough
    const keep = (i) => along[i] < bendEnd + 0.034 || i === path.length - 1;
    const half = path.filter((p, i) => keep(i));
    const s = along.filter((d, i) => keep(i));
    const pts = [];
    const arc = [];
    for (let i = half.length - 1; i > 0; i--) {
      pts.push(new V3(half[i].x, half[i].y, -half[i].z));
      arc.push(s[i]);
    }
    half.forEach((p, i) => {
      pts.push(p);
      arc.push(s[i]);
    });
    // 31.8 round at the clamp, boxy through the risers, 22.2 round for the controls and grips
    const sec = (i) => {
      const d = arc[i];
      const t = smooth((d - 0.026) / 0.016) * (1 - smooth((d - bendEnd + 0.012) / 0.04));
      const round = d < 0.05 ? rClamp : rBar;
      return { a: lerp(round, boxA, t), b: lerp(round, boxB, t), e: lerp(2, boxE, t) };
    };
    put(g, sectionSweep(pts, faceN, sec, 24), satin);

    // Straight cross brace welded between the risers.
    const braceAt = lower.clone().addScaledVector(riser, riserLen * 0.8);
    const bz = braceAt.z;
    const braceR = 0.0083;
    put(g, zCyl(braceR, -bz, bz, 16).translate(braceAt.x, braceAt.y, 0), satin);
    // Weld bead round each joint. The joint line is found by walking in along the brace
    // surface until it leaves the riser's box section.
    const braceUp = new V3().crossVectors(new V3(0, 0, 1), faceN);
    for (const sz of [-1, 1]) {
      const across = new V3(riser.x, riser.y, riser.z * sz).cross(faceN);
      const joint = [];
      for (let k = 0; k < 32; k++) {
        const th = (k / 32) * TAU;
        const off = braceUp.clone().multiplyScalar(braceR * Math.cos(th)).addScaledVector(faceN, braceR * Math.sin(th));
        let inside = 0;
        let outside = 0.05;
        for (let it = 0; it < 14; it++) {
          const e = (inside + outside) / 2;
          const inPlane = off.dot(across) - sz * e * across.z;
          if (Math.abs(inPlane / boxA) ** boxE + Math.abs(off.dot(faceN) / boxB) ** boxE < 1) inside = e;
          else outside = e;
        }
        joint.push(new V3(braceAt.x, braceAt.y, sz * (bz - inside)).add(off));
      }
      put(g, U.sweep(new THREE.CatmullRomCurve3(joint, true, 'centripetal'), 0.0026, 40, 6, true), satin);
    }

    // Gold light-bar logo down the front of the right riser, stripe block on the brace.
    // Both sit in one texture: the logo in the top half, the stripes in the bottom left.
    const art = U.artTexture(512, 192, (c, w, h) => {
      c.fillStyle = '#cda455';
      const bars = (x, y, bw, bh, n) => {
        for (let i = 0; i < n; i++) c.fillRect(x + (i * bw) / n, y, (bw / n) * 0.6, bh);
      };
      bars(w * 0.03, h * 0.1, w * 0.2, h * 0.3, 5);
      c.font = `900 ${Math.round(h * 0.35)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      c.fillText('MONE', w * 0.27, h * 0.27);
      const m = c.measureText('MON').width;
      const eW = c.measureText('E').width;
      c.fillRect(w * 0.27 + m + eW * 0.1, h * 0.03, eW * 0.8, h * 0.04);
      bars(w * 0.02, h * 0.62, w * 0.46, h * 0.28, 12);
    });
    const artMat = decalMat('cockpit.barLogo', art, { metalness: 0.7, roughness: 0.38 });
    const crop = (geo, u1, v0, v1) => {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u1, lerp(v0, v1, uv.getY(i)));
      return geo;
    };
    {
      const mid = lower.clone().addScaledVector(riser, riserLen * 0.44);
      const uDir = riser.clone().negate();
      const vDir = new V3().crossVectors(faceN, uDir);
      const hu = 0.031;
      const hv = 0.0058;
      const logo = decalStrip((u, t) => {
        const v = lerp(-hv, hv, t);
        const lift = boxB * (1 - Math.abs(v / boxA) ** boxE) ** (1 / boxE) + 0.0003;
        return [mid.clone().addScaledVector(uDir, lerp(-hu, hu, u)).addScaledVector(vDir, v).addScaledVector(faceN, lift), faceN];
      }, 8);
      put(g, crop(logo, 1, 0.5, 1), artMat);
      const badge = arcDecal(new V3(braceAt.x, braceAt.y, -0.047), new V3(braceAt.x, braceAt.y, -0.083), braceR + 0.0003, 1.2, faceN, 8);
      put(g, crop(badge, 0.5, 0.05, 0.45), artMat);
    }
    finish(g, bodies.steer, 'bar', null, [satin]);
  }

  // ========================================================= grips and plugs
  const gripLen = 0.133;
  const gripOuterZ = barEnd.z - 0.0025;
  const gripTex = (() => {
    const draw = (c, w, h, base, groove) => {
      c.fillStyle = base;
      c.fillRect(0, 0, w, h);
      // canvas y runs from the outer end (top) to the collar (bottom)
      const y0 = h * 0.035;
      const y1 = h * (1 - 0.05 / gripLen);
      c.strokeStyle = groove;
      c.fillStyle = groove;
      // knurl over the palm (upper half of the wrap)
      c.save();
      c.beginPath();
      c.rect(0, y0, w / 2, y1 - y0);
      c.clip();
      c.lineWidth = 2.2;
      for (let k = -h; k < w + h; k += 9) {
        c.beginPath();
        c.moveTo(k, y0);
        c.lineTo(k + (y1 - y0) * 0.75, y1);
        c.moveTo(k, y0);
        c.lineTo(k - (y1 - y0) * 0.75, y1);
        c.stroke();
      }
      c.restore();
      // waffle under the fingers
      const cw = w / 2 / 10;
      const ch = (y1 - y0) / 18;
      for (let i = 0; i <= 10; i++) c.fillRect(w / 2 + i * cw - 2.5, y0, 5, y1 - y0);
      for (let j = 0; j <= 18; j++) c.fillRect(w / 2, y0 + j * ch - 2, w / 2, 4);
    };
    const map = U.artTexture(512, 512, (c, w, h) => draw(c, w, h, '#ffffff', '#b9b0a6'));
    const bump = U.artTexture(512, 512, (c, w, h) => draw(c, w, h, '#ffffff', '#000000'));
    bump.colorSpace = THREE.NoColorSpace;
    return { map, bump };
  })();
  const gum = mats.custom('cockpit.gumGrip', () => {
    const m = mats.gum.clone();
    m.map = gripTex.map;
    m.bumpMap = gripTex.bump;
    m.bumpScale = 1.4;
    return m;
  });
  {
    const collarW = 0.0105;
    const rubber = [[0.015, collarW + 0.0002], [0.02, collarW + 0.0002], [0.0212, collarW + 0.0008, true], [0.0215, collarW + 0.0018, true], [0.0212, collarW + 0.0029, true], [0.02, collarW + 0.0035], [0.0141, collarW + 0.0041]];
    // mushroom ribs under the thumb
    const ribs0 = collarW + 0.0049;
    for (let i = 0; i < 11; i++) {
      const y = ribs0 + i * 0.0031;
      rubber.push([0.0139, y], [0.0154, y + 0.0004], [0.0154, y + 0.0013], [0.0139, y + 0.0017]);
    }
    rubber.push([0.0146, 0.0495], [0.0153, 0.062, true], [0.0156, 0.09, true], [0.0155, 0.118, true], [0.0158, 0.1265, true], [0.0157, 0.1302, true], [0.0147, 0.1324, true], [0.0128, 0.133], [0.0102, 0.133]);
    const rubberGeo = lathe(rubber, 40);
    const uv = rubberGeo.attributes.uv;
    const rp = rubberGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setY(i, rp.getY(i) / gripLen);

    const grips = new THREE.Group();
    const plugs = new THREE.Group();
    for (const side of [1, -1]) {
      const axis = gDir.clone();
      const o = barAt(gripOuterZ).addScaledVector(axis, -gripLen);
      const up = new V3(0, 1, 0).addScaledVector(axis, -axis.y).normalize();
      if (side < 0) {
        axis.z *= -1;
        o.z *= -1;
        up.z *= -1;
      }
      const basis = new THREE.Matrix4().makeBasis(up, axis, new V3().crossVectors(up, axis)).setPosition(o);
      const at = (geo) => geo.applyMatrix4(basis);
      put(grips, at(rubberGeo.clone()), gum);
      // single lock collar with its pinch bolt underneath
      put(grips, at(lathe([[0.0112, 0], [0.015, 0], [0.0156, 0.0006], [0.0156, collarW - 0.0006], [0.015, collarW]], 32)), mats.blackAno);
      put(grips, at(zCyl(0.0036, -0.0062, 0.0062, 12).translate(-0.0158, collarW / 2, 0)), mats.blackAno);
      put(grips, at(aim(capScrew(0.0027, 0.003, 10), new V3(-0.0158, collarW / 2, 0.0078), new V3(0, 0, 1))), mats.steel);

      put(plugs, at(lathe([[0.0126, 0.1322], [0.0132, 0.1329], [0.0132, 0.135], [0.0124, 0.136], [0.0048, 0.1365, true], [0.0036, 0.1365], [0.0036, 0.1349], [0, 0.1349]], 28)), mats.brass);
      put(plugs, at(new THREE.CircleGeometry(0.0027, 6).rotateX(-Math.PI / 2).translate(0, 0.13495, 0)), dark);
    }
    // The bar runs to the end under the rubber and throws the shadow for both.
    finish(grips, bodies.steer, 'grips');
    finish(plugs, bodies.steer, 'brass', 'Bar plugs');
  }

  // ====================================================== controls on the bar
  const tilt = Math.PI / 2 - CAD.headAngle;
  // Frame of a control clamped at steer-frame z: Z outboard along the bar, X the way it points
  // (pitch below the horizontal), Y its top. The left one is the mirror image, so it is left-handed.
  function controlFrame(side, z, pitch) {
    const Z = gDir.clone();
    const o = barAt(z);
    const a = -(tilt + pitch);
    const X = new V3(Math.cos(a), Math.sin(a), 0);
    X.addScaledVector(Z, -X.dot(Z)).normalize();
    const Y = new V3().crossVectors(Z, X);
    if (side < 0) for (const v of [o, X, Y, Z]) v.z *= -1;
    const m = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(o);
    return {
      m,
      point: (x, y, z1) => new V3(x, y, z1).applyMatrix4(m),
      dir: (x, y, z1) => new V3(x, y, z1).transformDirection(m),
    };
  }
  const mount = (obj, frame) => {
    obj.matrixAutoUpdate = false;
    obj.matrix.copy(frame.m);
    return obj;
  };
  const clampBand = (rOut, halfW) => lathe([[rBar + 0.0001, -halfW], [rOut - 0.0006, -halfW], [rOut, -halfW + 0.0006], [rOut, halfW - 0.0006], [rOut - 0.0006, halfW], [rBar + 0.0001, halfW]], 28).rotateX(Math.PI / 2);

  // ------------------------------------------------------------ brake levers
  const leverZ = 0.2165;
  const mcX = 0.0305;
  const mcY = -0.001;
  const mcR = 0.0088;
  const pivot = new V3(0.0335, 0, 0.0115);
  const portAt = new V3(mcX, mcY, -0.05);
  const portDir = new V3(Math.sin(0.42), 0, -Math.cos(0.42));
  // reservoir on top of the cylinder: centre in the lever frame and its edge bevel
  const poolX = 0.0282;
  const poolY = 0.0098;
  const poolZ = -0.0235;
  const poolBevel = 0.0016;
  const slateTex = U.artTexture(256, 64, (c, w, h) => {
    c.fillStyle = '#e8e8e6';
    c.textBaseline = 'middle';
    c.font = `italic 900 ${Math.round(h * 0.66)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    c.fillText('SLATE', w * 0.04, h * 0.54);
    const x = w * 0.04 + c.measureText('SLATE').width + w * 0.03;
    c.font = `italic 700 ${Math.round(h * 0.3)}px "Helvetica Neue", Arial, sans-serif`;
    c.fillText('EVO', x, h * 0.66);
  });
  const slateMat = decalMat('cockpit.slate', slateTex, { metalness: 0.1, roughness: 0.5 });
  const blades = [];

  function buildLever(side, label) {
    const frame = controlFrame(side, leverZ, 35 * (Math.PI / 180));
    const black = mats.blackAno;
    const g = new THREE.Group();
    // hinged clamp, arm, axial master cylinder and reservoir
    put(g, clampBand(0.0152, 0.0062), black);
    put(g, zCyl(0.003, -0.0058, 0.0058, 12).translate(-0.0128, -0.0105, 0), black);
    put(g, U.plate([[0.0085, -0.0064], [0.03, -0.0072], [0.03, 0.0062], [0.0085, 0.0064]], 0.0122, black, [], 0.0014).geometry, black);
    put(g, capScrew(0.003, 0.003).translate(0.0185, 0.0078, 0), mats.steel);
    put(g, lathe([[0, -0.05], [0.0056, -0.05], [0.0082, -0.0465, true], [mcR, -0.04, true], [mcR, 0], [0.008, 0.0042, true], [0.0055, 0.0055], [0, 0.0055]], 20)
      .rotateX(Math.PI / 2).translate(mcX, mcY, 0), black);
    const pool = U.plate(roundRect(poolX, poolZ, 0.019, 0.035, 0.0045, 3), 0.0105, black, [], poolBevel).geometry.rotateX(Math.PI / 2);
    put(g, pool.translate(0, poolY, 0), black);
    const lid = U.plate(roundRect(poolX, poolZ, 0.0162, 0.0322, 0.0036, 3), 0.0012, black, [], 0.0003).geometry.rotateX(Math.PI / 2);
    put(g, lid.translate(0, poolY + 0.0057, 0), black);
    for (const z of [-0.0355, -0.0115]) put(g, capScrew(0.0015, 0.0012, 8).translate(poolX, poolY + 0.0068, z), mats.steel);
    put(g, capScrew(0.0024, 0.002, 8).translate(0.0345, 0.0092, -0.043), mats.steel);
    // pivot ears and pin, boot over the pushrod
    for (const sy of [-1, 1]) {
      put(g, cyl(0.0062, 0.0034, 16).translate(pivot.x, sy * 0.0069, pivot.z), black);
      put(g, box(mcX - 0.006, pivot.x + 0.001, sy * 0.0069 - 0.0017, sy * 0.0069 + 0.0017, 0.001, pivot.z), black);
    }
    put(g, cyl(0.0022, 0.0186, 10).translate(pivot.x, 0, pivot.z), mats.steel);
    put(g, zCyl(0.0052, 0.0048, 0.0092, 12).translate(mcX - 0.0005, mcY, 0), black);
    // hose fitting: compression nut and strain relief
    put(g, aim(cyl(0.0052, 0.007, 6), portAt.clone().addScaledVector(portDir, 0.0025), portDir), mats.steel);
    put(g, aim(cyl(0.0041, 0.012, 10, 0.0031), portAt.clone().addScaledVector(portDir, 0.012), portDir), black);
    // "SLATE EVO" across the front of the reservoir. The left lever is a mirror image, so
    // its strip takes the artwork backwards and the text still reads left to right.
    {
      const x = poolX + 0.0095 + poolBevel + 0.0002;
      const n = new V3(1, 0, 0);
      const strip = decalStrip((u, t) => [new V3(x, poolY + lerp(-0.0031, 0.0031, t), poolZ + (u ? -0.0145 : 0.0145)), n]);
      const uv = strip.attributes.uv;
      if (side < 0) for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      put(g, strip, slateMat);
    }
    const body = mount(finish(g, bodies.steer, 'brakes', label, [black]), frame);

    // Lever blade on its pivot.
    const b = new THREE.Group();
    const path = new THREE.CatmullRomCurve3([
      new V3(0.002, 0, -0.0005), new V3(0.011, 0, 0.0025), new V3(0.0182, 0, 0.012), new V3(0.0206, 0, 0.028),
      new V3(0.0197, 0, 0.044), new V3(0.0186, 0, 0.056), new V3(0.0204, 0, 0.0636), new V3(0.0246, 0, 0.0668),
    ], false, 'centripetal').getSpacedPoints(26);
    const n = path.length - 1;
    put(b, sectionSweep(path, Y_AXIS, (i) => {
      const t = i / n;
      return { a: lerp(0.0037, 0.0029, smooth(t * 2.2)) + 0.0006 * smooth((t - 0.8) / 0.2), b: lerp(0.0052, 0.0061, smooth(t * 3)) - 0.0014 * smooth((t - 0.45) / 0.55), e: 2.6 };
    }, 12), black);
    put(b, new THREE.SphereGeometry(1, 10, 8).scale(0.0036, 0.0047, 0.0036).translate(path[n].x, 0, path[n].z), black);
    put(b, cyl(0.0056, 0.0104, 16), black);
    put(b, xCyl(0.0028, 0.0085, 0.0125, 8).translate(0, 0, -0.0035), black);
    const blade = merge(b);
    blade.position.copy(pivot);
    body.add(blade);
    return { frame, blade };
  }
  const leverR = buildLever(1, 'Rear brake lever');
  const leverL = buildLever(-1, 'Front brake lever');
  blades.push({ obj: leverL.blade, key: 'brakeFront', value: 0 }, { obj: leverR.blade, key: 'brakeRear', value: 0 });

  // ---------------------------------------------------------- dropper remote
  const remoteFrame = controlFrame(-1, 0.2405, 5 * (Math.PI / 180));
  const paddlePivot = new V3(0.0045, -0.0275, -0.0035);
  const barrelAt = new V3(0.0095, -0.0272, -0.0075);
  const barrelDir = new V3(0.3, -0.12, -0.946).normalize();
  let paddle;
  {
    const g = new THREE.Group();
    const black = mats.blackAno;
    put(g, clampBand(0.0143, 0.0045), black);
    put(g, capScrew(0.0026, 0.0028, 10).translate(0.0125, -0.0085, 0).rotateZ(0.5), black);
    put(g, U.plate([[-0.007, -0.0105], [0.0105, -0.0105], [0.0138, -0.021], [0.0125, -0.0325], [-0.001, -0.0345], [-0.0075, -0.026]], 0.0086, black, [], 0.0013).geometry.translate(0, 0, -0.0008), black);
    put(g, cyl(0.0064, 0.0034, 16).translate(paddlePivot.x, paddlePivot.y + 0.0052, paddlePivot.z), mats.goldAno);
    // barrel adjuster and ferrule where the cable housing leaves
    put(g, aim(cyl(0.0037, 0.011, 12), barrelAt.clone().addScaledVector(barrelDir, 0.0055), barrelDir), mats.goldAno);
    put(g, aim(cyl(0.0029, 0.006, 12), barrelAt.clone().addScaledVector(barrelDir, 0.0135), barrelDir), black);
    const body = mount(finish(g, bodies.steer, 'dropper', 'Dropper remote'), remoteFrame);

    // Thumb paddle: hub under the body, arm reaching back toward the grip, dished pad.
    const pg = new THREE.Group();
    const gold = mats.goldAno;
    put(pg, cyl(0.0058, 0.0066, 16).translate(0, -0.0002, 0), gold);
    const arm = U.plate([[0.004, -0.004], [0.006, 0.004], [-0.006, 0.027], [-0.0125, 0.0325], [-0.0165, 0.028], [-0.0085, 0.012], [-0.005, -0.004]], 0.0052, gold, [], 0.001).geometry;
    put(pg, arm.rotateX(Math.PI / 2).translate(0, -0.0002, 0), gold);
    const pad = U.plate(roundRect(0, 0, 0.021, 0.0135, 0.004), 0.0034, gold, [], 0.001).geometry;
    put(pg, pad.rotateY(Math.PI / 2 - 0.42).translate(-0.0152, -0.004, 0.0325), gold);
    paddle = merge(pg);
    paddle.position.copy(paddlePivot);
    body.add(paddle);
  }

  // ================================================================== hoses
  // Rest transforms of the bodies the hoses hang from, in frame coordinates.
  const restOf = (name) => {
    const b = BODIES.find((x) => x.name === name);
    return new THREE.Matrix4().compose(new V3(...b.origin), new THREE.Quaternion(...b.rot0), new V3(1, 1, 1));
  };
  const steerRest = restOf('steer');
  const steerUp = new V3(...AXES.steerUp);
  // Down tube axis as frame.js builds it, for the guides brazed under it.
  const dtDir = new V3(...PT.frame.downTubeAtHeadTube).addScaledVector(steerUp, 0.005);
  const dtLen = dtDir.length();
  dtDir.normalize();
  const dtUnder = new V3(dtDir.y, -dtDir.x, 0);
  const rDT = TUBE.downTube / 2;
  const onDT = (along, under, z) => dtDir.clone().multiplyScalar(along).addScaledVector(dtUnder, under).add(new V3(0, 0, z));
  const headPoint = (x, y, z) => new V3(x, y, z).applyMatrix4(steerRest);
  const headDir = (x, y, z) => new V3(x, y, z).transformDirection(steerRest);
  const dtDown = dtDir.clone().negate();
  const guideUnder = rDT + 0.0034;
  const guideZ = -0.0052;

  const hoseR = 0.0025;
  const cableR = 0.002;
  const sw = PT.swingarm;
  const fl = PT.forkLower;
  const node = (body, p, t, n) => ({ body, p, t: t ? t.clone().normalize() : null, n });
  // Free node of a loop: `out` metres off the chord in the reference pose, toward a blend
  // of a direction that turns with the bars and one fixed to the frame.
  const loop = (out, n, withBars, withFrame) => ({
    n,
    free: { out, toward: [{ body: 'steer', dir: withBars.clone().normalize(), weight: withBars.length() }, { body: 'frame', dir: withFrame.clone().normalize(), weight: withFrame.length() }] },
  });
  // The caliper's hose neck points straight out from the axle, so the hose runs in toward it.
  const intoCaliper = (caliper, axle) => new V3(axle[0] - caliper[0], axle[1] - caliper[1], 0);

  // Rear brake: right lever, round the front of the head tube to its left side, under the
  // down tube through the left-hand guides, under the shell and the non-drive chainstay.
  const rearPort = leverR.frame.point(...portAt.clone().addScaledVector(portDir, 0.008).toArray());
  const riserDir = new V3(-0.54, 0.84, -0.1);
  const rearNodes = [
    node('steer', rearPort, leverR.frame.dir(...portDir.toArray()), 10),
    node('steer', new V3(0.112, 0.152, 0.088), new V3(0.5, -0.8, -0.3), 16),
    loop(0.085, 16, new V3(0.4, 0, 0), new V3(1, -0.3, 0)),
    node('frame', headPoint(0.03, 0.035, -0.04), headDir(-0.9, -0.35, 0.05), 8),
    node('frame', onDT(dtLen - 0.1, guideUnder + 0.002, -0.014), null, 6),
    node('frame', onDT(0.52, guideUnder, guideZ), dtDown, 3),
    node('frame', onDT(0.33, guideUnder, guideZ), dtDown, 3),
    node('frame', onDT(0.15, guideUnder, guideZ), dtDown, 5),
    node('frame', onDT(0.075, guideUnder + 0.0003, -0.008), null, 6),
    node('frame', new V3(0.027, -0.0215, -0.017), null, 6),
    node('swingarm', new V3(-0.018, -0.0335, -0.03), null, 6),
    node('swingarm', new V3(-0.06, -0.0185, -0.0398), null, 5),
    node('swingarm', new V3(-0.1, -0.0172, -0.0478), null, 4),
    // stay under the chainstay until the crank arm has swept past, then roll to the outside,
    // climb to the seat stay and go over a 30 mm arc into the caliper
    node('swingarm', new V3(-0.15, -0.0133, -0.0528), null, 4),
    node('swingarm', new V3(-0.18, -0.011, -0.0566), null, 3),
    node('swingarm', new V3(-0.203, -0.0016, -0.0625), null, 3),
    node('swingarm', new V3(-0.2174, 0.0021, -0.0632), null, 3),
    node('swingarm', new V3(-0.2281, 0.0121, -0.064), riserDir, 6),
    node('swingarm', new V3(-0.2936, 0.1138, -0.0795), riserDir, 4),
    node('swingarm', new V3(-0.3061, 0.1247, -0.077), null, 4),
    node('swingarm', new V3(-0.3224, 0.1273, -0.073), null, 4),
    node('swingarm', new V3(-0.3377, 0.1209, -0.069), intoCaliper(sw.caliper, sw.rearAxle).setZ(0.012), 3),
    node('swingarm', new V3(...sw.caliperPort), intoCaliper(sw.caliper, sw.rearAxle), 0),
  ];

  // Front brake: left lever, a loop ahead of the bars, down behind the non-drive crown boss
  // and through the fork's clip on the back of the leg to the caliper.
  const frontPort = leverL.frame.point(...portAt.clone().addScaledVector(portDir, 0.008).toArray());
  const frontNodes = [
    node('steer', frontPort, leverL.frame.dir(...portDir.toArray()), 10),
    node('steer', new V3(0.12, 0.128, -0.085), new V3(0.82, -0.45, 0.33), 16),
    loop(0.06, 16, new V3(1, -0.2, -0.2), new V3(0, 0, 0)),
    node('steer', new V3(0.013, 0.005, -0.092), new V3(-0.35, -0.93, 0), 12),
    node('forkLower', new V3(-0.0411, 0.262, -FORK.stanchionSpacing / 2), new V3(0, -1, 0), 16),
    node('forkLower', new V3(...fl.caliperPort), intoCaliper(fl.caliper, fl.axle), 0),
  ];

  // Dropper cable: remote, round the left of the head tube, into a port on the down tube.
  const portAlong = dtLen - 0.105;
  const portAngle = 0.45;
  const portOut = new V3(0, 0, -1).multiplyScalar(Math.cos(portAngle)).addScaledVector(dtUnder, Math.sin(portAngle));
  const portPos = dtDir.clone().multiplyScalar(portAlong).addScaledVector(portOut, rDT);
  const portIn = dtDown.clone().multiplyScalar(0.9).addScaledVector(portOut, -0.44).normalize();
  const cablePort = remoteFrame.point(...barrelAt.clone().addScaledVector(barrelDir, 0.0165).toArray());
  const cableNodes = [
    node('steer', cablePort, remoteFrame.dir(...barrelDir.toArray()), 10),
    node('steer', new V3(0.09, 0.165, -0.06), new V3(0.45, -0.85, 0.2), 16),
    loop(0.06, 16, new V3(0.3, 0, 0), new V3(1, -0.2, 0)),
    node('frame', headPoint(0.014, 0.07, -0.047), headDir(-0.86, -0.4, 0.2), 10),
    node('frame', portPos.clone().addScaledVector(portIn, -0.012), portIn, 0),
  ];

  const hoses = [
    { hose: makeHose(rearNodes, hoseR, hoseMat), part: 'brakes', label: 'Rear brake hose', a: 'steer', b: 'swingarm' },
    { hose: makeHose(frontNodes, hoseR, hoseMat), part: 'brakes', label: 'Front brake hose', a: 'steer', b: 'forkLower' },
    { hose: makeHose(cableNodes, cableR, hoseMat), part: 'dropper', label: 'Dropper cable', a: 'steer', b: 'steer' },
  ];
  // Hose vertices are kept in frame coordinates; the holder follows the frame so they only
  // need rewriting when a joint between the anchored bodies moves.
  const hoseRoot = new THREE.Group();
  hoseRoot.matrixAutoUpdate = false;
  world.add(hoseRoot);
  for (const h of hoses) hoseRoot.add(U.tag(h.hose.mesh, h.part, h.label));

  const rel = { frame: new THREE.Matrix4(), steer: steerRest.clone(), swingarm: new THREE.Matrix4(), forkLower: new THREE.Matrix4() };
  rel.forkLower.multiplyMatrices(steerRest, new THREE.Matrix4().makeTranslation(FORK.offset, -FORK.axleToCrownExtended, 0));
  for (const h of hoses) h.hose.setReference(rel);

  // Port stub brazed into the left of the down tube.
  {
    const g = new THREE.Group();
    put(g, aim(cyl(0.0042, 0.016, 12), portPos.clone().addScaledVector(portIn, -0.004), portIn), mats.frameSteel);
    put(g, aim(new THREE.TorusGeometry(0.0052, 0.0017, 6, 16).rotateX(Math.PI / 2).scale(1.9, 1, 1), portPos.clone().addScaledVector(portOut, 0.0002).addScaledVector(dtDir, 0.002), portOut), mats.brassBraze);
    finish(g, bodies.frame, 'dropper', 'Dropper cable port');
  }

  // ================================================================= update
  const inv = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  const moved = { steer: false, swingarm: false, forkLower: false };
  const maxPull = 0.33;
  const maxPush = 0.38;
  let paddleValue = 0;
  let first = true;

  function update(state) {
    if (first) for (const m of noShadow) m.castShadow = false;
    const ease = state.dt > 0 ? 1 - Math.exp(-state.dt * 30) : 1;
    for (const b of blades) {
      b.value += (sat(state.act[b.key] || 0) - b.value) * ease;
      b.obj.rotation.y = -maxPull * b.value;
    }
    paddleValue += (sat(state.act.dropperLever || 0) - paddleValue) * ease;
    paddle.rotation.y = maxPush * paddleValue;

    inv.copy(bodies.frame.matrixWorld).invert();
    for (const name in moved) {
      tmp.multiplyMatrices(inv, bodies[name].matrixWorld);
      const a = tmp.elements;
      const b = rel[name].elements;
      let same = true;
      for (let i = 0; i < 16 && same; i++) same = Math.abs(a[i] - b[i]) < 1e-7;
      moved[name] = !same || first;
      if (!same) rel[name].copy(tmp);
    }
    for (const h of hoses) if (moved[h.a] || moved[h.b]) h.hose.update(rel);
    first = false;
    hoseRoot.matrix.copy(world.matrixWorld).invert().multiply(bodies.frame.matrixWorld);
    hoseRoot.updateMatrixWorld(true);
  }

  return { update };
}

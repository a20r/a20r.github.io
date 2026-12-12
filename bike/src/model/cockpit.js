// Cockpit: headset upper cover, brass spacers and top cap, Monē Shortie stem and carbon Light Bar,
// ODI Vanquish grips, TRP Slate Evo levers, dropper remote, and the hoses and cable that leave the bars.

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

// Polyline through `corners` with each interior corner replaced by an arc. `radii` holds one
// radius per interior corner.
function filletPath(corners, radii, arcSteps = 10, maxStep = 0.008) {
  const out = [corners[0].clone()];
  const pushLine = (to) => {
    const from = out[out.length - 1];
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / maxStep));
    for (let i = 1; i <= n; i++) out.push(from.clone().lerp(to, i / n));
  };
  for (let i = 1; i < corners.length - 1; i++) {
    const p = corners[i];
    const radius = radii[i - 1];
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
// radiusB is the tube radius at b when the tube tapers.
function arcDecal(a, b, radius, arc, facing, cols = 12, radiusB = radius) {
  const axis = new V3().subVectors(b, a).normalize();
  const f = facing.clone().addScaledVector(axis, -facing.dot(axis)).normalize();
  const up = new V3().crossVectors(f, axis);
  return decalStrip((u, t) => {
    const ang = (t - 0.5) * arc;
    const n = f.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
    return [(u ? b : a).clone().addScaledVector(n, u ? radiusB : radius), n];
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

// A hose or cable through nodes that ride on different bodies. Every span is a Hermite curve.
// A node may be `free`: it sits off the chord between its neighbours, out along a bulge
// direction, as far as it takes to keep its two spans the length they had in the reference
// pose. That is a loop that grows and shrinks as the bodies move. The neighbours of a free node
// are fixed nodes with explicit tangents. A fixed node may `sway`: it swings about an axis by a
// share of the angle a second body has turned. Buffers are allocated once and rewritten in place.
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
  const frees = [];
  nodes.forEach((nd, i) => {
    if (nd.free) frees.push(i);
  });
  const base = nodes.map((nd) => (nd.free ? new V3() : null));
  const bulge = nodes.map((nd) => (nd.free ? new V3() : null));
  const total = new Float32Array(nodes.length);
  const swung = new Float32Array(nodes.length);
  const p = new V3();
  const d = new V3();
  const N = new V3();
  const B = new V3();
  const lo = new V3();
  const hi = new V3();

  function place(rel) {
    for (let i = 0; i <= last; i++) {
      if (nodes[i].free) continue;
      P[i].copy(nodes[i].p).applyMatrix4(rel[nodes[i].body]);
      const sway = nodes[i].sway;
      if (!sway) continue;
      d.copy(sway.local).transformDirection(rel[sway.body]);
      swung[i] = sway.weight * Math.atan2(p.crossVectors(sway.ref, d).dot(sway.axis), sway.ref.dot(d));
      P[i].sub(sway.pivot).applyAxisAngle(sway.axis, swung[i]).add(sway.pivot);
    }
    for (const f of frees) {
      const free = nodes[f].free;
      base[f].lerpVectors(P[f - 1], P[f + 1], free.bias);
      T[f].subVectors(P[f + 1], P[f - 1]).normalize();
      bulge[f].set(0, 0, 0);
      for (const b of free.toward) bulge[f].addScaledVector(p.copy(b.dir).transformDirection(rel[b.body]), b.weight);
      bulge[f].addScaledVector(T[f], -bulge[f].dot(T[f])).normalize();
      P[f].copy(base[f]);
    }
    for (let i = 0; i <= last; i++) {
      if (nodes[i].free) continue;
      if (nodes[i].t) T[i].copy(nodes[i].t).transformDirection(rel[nodes[i].body]);
      else T[i].copy(P[Math.min(i + 1, last)]).sub(P[Math.max(i - 1, 0)]).normalize();
      if (nodes[i].sway) T[i].applyAxisAngle(nodes[i].sway.axis, swung[i]);
    }
  }

  // Samples span i into the centre-line buffers.
  function sample(i, k) {
    const n = nodes[i].n;
    const count = i === last - 1 ? n + 1 : n;
    for (let j = 0; j < count; j++) {
      const o = (first[i] + j) * 3;
      hermite(p, P[i], T[i], P[i + 1], T[i + 1], k, j / n);
      centre[o] = p.x;
      centre[o + 1] = p.y;
      centre[o + 2] = p.z;
      hermiteTangent(p, P[i], T[i], P[i + 1], T[i + 1], k, j / n).normalize();
      tangent[o] = p.x;
      tangent[o + 1] = p.y;
      tangent[o + 2] = p.z;
    }
  }

  // Moves free node f `out` along its bulge and returns the length of the two spans it joins.
  function bulgeTo(f, out) {
    P[f].copy(base[f]).addScaledVector(bulge[f], out);
    K[f - 1] = P[f].distanceTo(P[f - 1]);
    K[f] = P[f].distanceTo(P[f + 1]);
    return hermiteLength(P[f - 1], T[f - 1], P[f], T[f], K[f - 1]) + hermiteLength(P[f], T[f], P[f + 1], T[f + 1], K[f]);
  }

  function shape(reference) {
    for (let i = 0; i < last; i++) {
      if (nodes[i].free || nodes[i + 1].free) continue;
      K[i] = P[i].distanceTo(P[i + 1]);
      sample(i, K[i]);
    }
    for (const f of frees) {
      if (reference) {
        total[f] = bulgeTo(f, nodes[f].free.out);
      } else if (bulgeTo(f, 0) < total[f]) {
        let a = 0;
        let b = 0.6;
        for (let it = 0; it < 22; it++) {
          const m = (a + b) / 2;
          if (bulgeTo(f, m) < total[f]) a = m;
          else b = m;
        }
        bulgeTo(f, (a + b) / 2);
      }
      sample(f - 1, K[f - 1]);
      sample(f, K[f]);
    }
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
    // Fixes the length of every loop from the pose in `rel`, each free node as far out as its `out`.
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

// Collects triangles for one non-indexed geometry. A vertex is [x, y, z, shade, u, v]: shade scales
// soup.tint into the vertex colour, u and v default to soup.uv. Given normals also fix the winding.
function triSoup() {
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const e1 = new V3();
  const e2 = new V3();
  const fn = new V3();
  const soup = {
    tint: [1, 1, 1],
    uv: [0, 0],
    tri(a, b, c, na, nb = na, nc = na) {
      e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      fn.crossVectors(e1, e2);
      if (fn.lengthSq() < 1e-20) return;
      let vs = [a, b, c];
      let ns;
      if (!na) {
        fn.normalize();
        const flat = [fn.x, fn.y, fn.z];
        ns = [flat, flat, flat];
      } else {
        ns = [na, nb, nc];
        if (fn.x * (na[0] + nb[0] + nc[0]) + fn.y * (na[1] + nb[1] + nc[1]) + fn.z * (na[2] + nb[2] + nc[2]) < 0) {
          vs = [a, c, b];
          ns = [na, nc, nb];
        }
      }
      for (let i = 0; i < 3; i++) {
        const v = vs[i];
        const k = v[3] === undefined ? 1 : v[3];
        pos.push(v[0], v[1], v[2]);
        nor.push(ns[i][0], ns[i][1], ns[i][2]);
        col.push(soup.tint[0] * k, soup.tint[1] * k, soup.tint[2] * k);
        uv.push(v[4] === undefined ? soup.uv[0] : v[4], v[5] === undefined ? soup.uv[1] : v[5]);
      }
    },
    quad(a, b, c, d, na, nb = na, nc = na, nd = na) {
      soup.tri(a, b, c, na, nb, nc);
      soup.tri(a, c, d, na, nc, nd);
    },
    geometry(colours = false) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      if (colours) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return g;
    },
  };
  return soup;
}

// Bands of revolution about +Y from angle p0 to p1, added to a soup. Rows are [radius, y, shade, v],
// listed up the outside like lathe(); uAt(angle) gives u. Bands are flat along the profile.
function revolve(soup, rows, p0, p1, cols, uAt) {
  for (let b = 0; b < rows.length - 1; b++) {
    const [r0, y0, k0, v0] = rows[b];
    const [r1, y1, k1, v1] = rows[b + 1];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    const nr = (y1 - y0) / l;
    const ny = -(r1 - r0) / l;
    for (let i = 0; i < cols; i++) {
      const pa = lerp(p0, p1, i / cols);
      const pb = lerp(p0, p1, (i + 1) / cols);
      const sa = Math.sin(pa);
      const ca = Math.cos(pa);
      const sb = Math.sin(pb);
      const cb = Math.cos(pb);
      const ua = uAt ? uAt(pa) : undefined;
      const ub = uAt ? uAt(pb) : undefined;
      const na = [nr * sa, ny, nr * ca];
      const nb = [nr * sb, ny, nr * cb];
      soup.quad([r0 * sa, y0, r0 * ca, k0, ua, v0], [r0 * sb, y0, r0 * cb, k0, ub, v0], [r1 * sb, y1, r1 * cb, k1, ub, v1], [r1 * sa, y1, r1 * ca, k1, ua, v1], na, nb, nb, na);
    }
  }
}

// Reverses the winding of a non-indexed geometry, for copies made by a mirroring matrix.
function flipWinding(geo) {
  for (const name of Object.keys(geo.attributes)) {
    const at = geo.attributes[name];
    const n = at.itemSize;
    const a = at.array;
    for (let i = 0; i < at.count; i += 3) {
      for (let k = 0; k < n; k++) {
        const t = a[(i + 1) * n + k];
        a[(i + 1) * n + k] = a[(i + 2) * n + k];
        a[(i + 2) * n + k] = t;
      }
    }
  }
  return geo;
}

// Decal patch on a grid. at(u, v) returns [point, normal] for texture coordinates in 0..1.
function decalGrid(at, nu, nv = 1) {
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const pts = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const [p, n] = at(i / nu, j / nv);
      pts.push(p);
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(i / nu, j / nv);
    }
  }
  // wind the faces to agree with the normals
  const face = new V3().subVectors(pts[nv + 1], pts[0]).cross(new V3().subVectors(pts[1], pts[0]));
  const flip = face.x * nor[0] + face.y * nor[1] + face.z * nor[2] < 0;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const k = i * (nv + 1) + j;
      const l = k + nv + 1;
      if (flip) idx.push(k, k + 1, l, l, k + 1, l + 1);
      else idx.push(k, l, k + 1, k + 1, l, l + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Decal round the Y axis at `radius`, centred on lathe angle `mid` (0 is +Z, a quarter turn is +X).
// The artwork reads the way the angle grows, with its top up.
function bandDecal(y0, y1, radius, mid, arc, cols = 16) {
  return decalGrid((u, v) => {
    const p = mid + (u - 0.5) * arc;
    const n = new V3(Math.sin(p), 0, Math.cos(p));
    return [new V3(radius * n.x, lerp(y0, y1, v), radius * n.z), n];
  }, cols);
}

// Decal on a flat face normal to +Y, between lathe angles p0 and p1. The artwork reads the way the
// angle grows, with its top toward the axis.
function ringDecal(rIn, rOut, y, p0, p1, cols = 16) {
  return decalGrid((u, v) => {
    const p = lerp(p0, p1, u);
    const r = lerp(rOut, rIn, v);
    return [new V3(r * Math.sin(p), y, r * Math.cos(p)), Y_AXIS];
  }, cols);
}

// Fillet-braze band along a closed loop of ball centres. At each point a ball of radius rhoAt(p)
// rests on two surfaces at footA(p) and footB(p); the band spans the two feet with a shallow
// concave section and is rippled like a stack of dimes. u counts the ripples for a rib bump map.
function filletBand(pts, rhoAt, footA, footB, pitch, across = 6, depth = 0.4, ripple = 0.00018) {
  const n = pts.length;
  const lens = [0];
  for (let i = 1; i <= n; i++) lens.push(lens[i - 1] + pts[i % n].distanceTo(pts[i - 1]));
  const reps = Math.round(lens[n] / pitch);
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const T = new V3();
  const dA = new V3();
  const dB = new V3();
  const d = new V3();
  const q = new V3();
  const nrm = new V3();
  const flat = new V3();
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n];
    T.copy(pts[(i + 1) % n]).sub(pts[(i - 1 + n) % n]).normalize();
    const rho = rhoAt(p);
    const A = footA(p);
    const B = footB(p);
    dA.subVectors(A, p).normalize();
    dB.subVectors(B, p).normalize();
    const theta = Math.acos(Math.min(1, Math.max(-1, dA.dot(dB))));
    flat.addVectors(dA, dB).normalize().negate();
    for (let j = 0; j <= across; j++) {
      const t = j / across;
      d.copy(dA).multiplyScalar(Math.sin((1 - t) * theta)).addScaledVector(dB, Math.sin(t * theta)).normalize();
      q.lerpVectors(A, B, t).lerp(nrm.copy(p).addScaledVector(d, rho), depth);
      nrm.copy(flat).lerp(d.negate(), depth).normalize();
      // the ribs bow along the run like the edges of overlapping coins
      const u = (lens[i] / lens[n]) * reps + 0.3 * (2 * t - 1) ** 2;
      const swell = ripple * Math.sin(Math.PI * t) ** 0.6;
      q.addScaledVector(nrm, swell * Math.cos(u * TAU));
      pos.push(q.x, q.y, q.z);
      nrm.addScaledVector(T, (swell * TAU * Math.sin(u * TAU) * reps) / lens[n]).normalize();
      nor.push(nrm.x, nrm.y, nrm.z);
      uv.push(u, t);
    }
  }
  // wind the faces to agree with the normals
  const row = across + 1;
  const at = (k) => new V3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const face = at(row).sub(at(0)).cross(at(1).sub(at(0)));
  const flip = face.x * nor[0] + face.y * nor[1] + face.z * nor[2] > 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * row + j;
      const b = a + row;
      if (flip) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Values from the levers and routing build sheets that spec.js does not carry. Lengths in the
// control frames are millimetres, as the sheets give them.
const DEG = Math.PI / 180;
const LEVER = {
  pitch: 45 * DEG, // blade plane below the horizontal on this bike
  pivot: [35, 0, 6],
  port: [45, 0, -60],
  portYaw: 13 * DEG, // the hose leaves this far forward of the bar direction
  bootLength: 31,
  maxPull: 0.175, // the 92 mm blade meets the grip at about 14 degrees
};
const TRIGGER = {
  pitch: 45 * DEG, // perch hangs down and back by this much
  pivotZ: 2.5,
  barrel: [-10, -32], // barrel adjuster axis, x and y
  housingFrom: -40, // z where the cable housing leaves the ferrule
  maxPush: 0.38,
};
// Where the lines pass the lower headset cup, in the steer frame at rest. The routing sheet's two
// points with the lines swapped: the hose takes the low inboard one so the loops nest at left lock.
const LINE_PASS = { cable: [0.008, 0.016, -0.038], hose: [0.004, 0.007, -0.035] };
// How far a line hangs away from the down tube midway between two guides.
const GUIDE_BOW = 0.002;
// Share of the steering angle by which the lines swing round the head tube at the lower cup.
const CUP_SWAY = 0.35;
// The loops ahead of the bar, in steer coordinates with the bars straight: `lead` is where the line
// leaves the bar's shadow and which way it runs there, `hang` is where the free loop hangs.
const LOOPS = {
  rear: { lead: [0.105, 0.128, 0.060], leadDir: [0.55, -0.40, -0.73], hang: [0.135, 0.045, 0.010] },
  front: { lead: [0.120, 0.128, -0.080], leadDir: [0.50, -0.60, 0.62], hang: [0.150, -0.030, -0.060] },
  cable: { lead: [0.045, 0.156, -0.105], leadDir: [0.60, -0.50, 0.62], hang: [0.090, 0.040, -0.065] },
};

// Closed outline [[x, y], ...] with each corner replaced by an arc of `seg` steps, so outlines built
// from the same number of corners always have the same number of points.
function roundPoly(corners, radii, seg = 3) {
  const n = corners.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = corners[i];
    const a = corners[(i + n - 1) % n];
    const b = corners[(i + 1) % n];
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const d1 = [(p[0] - a[0]) / la, (p[1] - a[1]) / la];
    const d2 = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    const turn = Math.acos(Math.min(1, Math.max(-1, d1[0] * d2[0] + d1[1] * d2[1])));
    const r = Array.isArray(radii) ? radii[i] : radii;
    const tl = Math.min(r * Math.tan(turn / 2), 0.45 * Math.min(la, lb));
    if (turn < 1e-3 || tl < 1e-6) {
      for (let k = 0; k <= seg; k++) out.push([p[0], p[1]]);
      continue;
    }
    const rr = tl / Math.tan(turn / 2);
    const dot = d1[0] * d2[0] + d1[1] * d2[1];
    let nx = d2[0] - d1[0] * dot;
    let ny = d2[1] - d1[1] * dot;
    const nl = Math.hypot(nx, ny);
    nx /= nl;
    ny /= nl;
    const sx = p[0] - d1[0] * tl;
    const sy = p[1] - d1[1] * tl;
    for (let k = 0; k <= seg; k++) {
      const th = (turn * k) / seg;
      out.push([sx + nx * rr * (1 - Math.cos(th)) + d1[0] * rr * Math.sin(th), sy + ny * rr * (1 - Math.cos(th)) + d1[1] * rr * Math.sin(th)]);
    }
  }
  return out;
}

// Skin through rings of points, every ring a closed loop with the same count. A repeated point
// makes a hard edge. Winds outward whichever way the rings were listed.
function loft(rings, capA = true, capB = true) {
  const n = rings[0].length;
  const pos = [];
  const idx = [];
  for (const ring of rings) for (const p of ring) pos.push(p.x, p.y, p.z);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const cap = (ring, flip) => {
    const base = pos.length / 3;
    const c = new V3();
    for (const p of ring) c.add(p);
    c.multiplyScalar(1 / n);
    pos.push(c.x, c.y, c.z);
    for (const p of ring) pos.push(p.x, p.y, p.z);
    for (let j = 0; j < n; j++) {
      const a = base + 1 + j;
      const b = base + 1 + ((j + 1) % n);
      if (flip) idx.push(base, b, a);
      else idx.push(base, a, b);
    }
  };
  if (capA) cap(rings[0], true);
  if (capB) cap(rings[rings.length - 1], false);
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1])
      + pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2])
      + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Solid arc of a ring about +Z from angle a0 to a1 (measured from +X toward +Y), square edged.
function ringSeg(rIn, rOut, z0, z1, a0, a1, seg) {
  const rings = [];
  for (let i = 0; i <= seg; i++) {
    const a = lerp(a0, a1, i / seg);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const at = (r, z) => new V3(r * c, r * s, z);
    rings.push([at(rIn, z0), at(rIn, z0), at(rOut, z0), at(rOut, z0), at(rOut, z1), at(rOut, z1), at(rIn, z1), at(rIn, z1)]);
  }
  return loft(rings);
}

// Shallow dish: a disc whose rim normals lean inward, so it lights like a dimple in the surface.
function dimple(at, normal, radius, seg = 8) {
  const u = new V3().crossVectors(normal, Math.abs(normal.y) < 0.9 ? Y_AXIS : new V3(1, 0, 0)).normalize();
  const v = new V3().crossVectors(normal, u);
  const pos = [at.x, at.y, at.z];
  const nor = [normal.x, normal.y, normal.z];
  const idx = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU;
    const d = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
    pos.push(at.x + d.x * radius, at.y + d.y * radius, at.z + d.z * radius);
    const n = normal.clone().addScaledVector(d, -1.1).normalize();
    nor.push(n.x, n.y, n.z);
    idx.push(0, 1 + i, 1 + ((i + 1) % seg));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Piecewise-linear lookup through [[x, y], ...] sorted by descending or ascending x.
function along(table, x) {
  for (let i = 0; i < table.length - 1; i++) {
    const [x0, y0] = table[i];
    const [x1, y1] = table[i + 1];
    if ((x - x0) * (x - x1) <= 0) return lerp(y0, y1, x1 === x0 ? 0 : (x - x0) / (x1 - x0));
  }
  return Math.abs(x - table[0][0]) < Math.abs(x - table[table.length - 1][0]) ? table[0][1] : table[table.length - 1][1];
}

export function build(ctx) {
  const { SPEC, mats, U, bodies, world } = ctx;
  const { PT, TUBE, CAD, FORK, AXES, BODIES, GRIP, CONTROLS, ROUTING } = SPEC;
  const S = PT.steer;
  const H = S.headTubeTop[1];
  const yc = S.stemClamp[1];
  const C = new V3(...S.barClamp);
  const rBar = TUBE.bar / 2;
  const rClamp = TUBE.barClamp / 2;
  const noShadow = [];

  // Raw matte carbon: no weave, no clear coat.
  const carbon = mats.custom('cockpit.barCarbon', (T) => new T.MeshStandardMaterial({ color: 0x1b1b1d, metalness: 0.15, roughness: 0.6 }));
  // Phosphate-etched steel under clear coat, warmer and lighter than the frame.
  const stemSteel = mats.custom('cockpit.stemSteel', (T) => new T.MeshPhysicalMaterial({
    color: 0x453f33, metalness: 0.8, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25,
  }));
  const boltBlack = mats.custom('cockpit.boltBlack', (T) => new T.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.6, roughness: 0.34 }));
  const hoseMat = mats.custom('cockpit.hose', (T) => new T.MeshStandardMaterial({ color: 0x0c0c0e, metalness: 0, roughness: 0.4 }));
  const dark = mats.custom('cockpit.dark', (T) => new T.MeshStandardMaterial({ color: 0x040404, metalness: 0, roughness: 0.95 }));
  const decalMat = (key, map, extra = {}) => mats.custom(key, (T) => new T.MeshStandardMaterial({
    map, transparent: true, roughness: 0.5, metalness: 0.3, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra,
  }));
  // The owner's brass has gone dull: pale khaki with faint mottling on the top cap, a darker
  // olive on the spacers, and a matt fillet on the stem.
  const tarnish = U.artTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, w, h);
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 26; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 14 + rnd() * 26;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(104, 86, 52, ${0.08 + rnd() * 0.12})`);
      g.addColorStop(1, 'rgba(104, 86, 52, 0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  });
  tarnish.wrapS = tarnish.wrapT = THREE.RepeatWrapping;
  const agedBrass = mats.custom('cockpit.agedBrass', (T) => new T.MeshStandardMaterial({ color: 0xc2b587, metalness: 1, roughness: 0.5, map: tarnish }));
  const spacerBrass = mats.custom('cockpit.spacerBrass', (T) => new T.MeshStandardMaterial({ color: 0x84734c, metalness: 1, roughness: 0.55 }));
  const stemBraze = mats.custom('cockpit.stemBraze', (T) => new T.MeshStandardMaterial({
    color: 0xa09162, metalness: 1, roughness: 0.5, bumpMap: mats.textures.ribs, bumpScale: 0.8,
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
  const blob = (rx, ry, rz) => new THREE.SphereGeometry(1, 12, 8).scale(rx, ry, rz);

  // ============================================================== artwork
  // One atlas for every printed or engraved mark: rectangles are [x, y, w, h] in canvas pixels.
  const ART = 1024;
  const AT = {
    logo: [0, 0, 1024, 256],
    badge: [0, 256, 640, 128],
    stamp: [640, 256, 384, 128],
    marks: [0, 384, 1024, 128],
    spacer: [0, 512, 384, 128],
    cap: [384, 512, 256, 64],
    headset: [0, 640, 1024, 64],
  };
  const HEAVY = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
  // "MON" in capitals and a lower-case e drawn at capital height under its macron, fitted to a box.
  const wordmark = (c, [x, y, w, h], weight) => {
    const size = (h * 0.78) / 0.72;
    const caps = `${weight} ${size}px ${HEAVY}`;
    const lower = `${weight} ${size * 1.36}px ${HEAVY}`;
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.font = caps;
    const wMon = c.measureText('MON').width;
    c.font = lower;
    const wE = c.measureText('e').width;
    const gap = size * 0.03;
    c.save();
    c.translate(x, y + h);
    c.scale(w / (wMon + gap + wE), 1);
    c.font = caps;
    c.fillText('MON', 0, 0);
    c.font = lower;
    c.fillText('e', wMon + gap, 0);
    c.fillRect(wMon + gap + wE * 0.08, -h, wE * 0.84, h * 0.12);
    c.restore();
  };
  const DOTS = {
    L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
    G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
    H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  };
  const art = U.artTexture(ART, ART, (c) => {
    const gold = '#d9a421';
    const inBox = ([x, y, w, h], draw) => {
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      draw(x, y, w, h);
      c.restore();
    };
    // Riser logo: six slanted light-bar strokes, then the wordmark.
    inBox(AT.logo, (x, y, w, h) => {
      c.fillStyle = gold;
      for (let i = 0; i < 6; i++) {
        const bx = x + 26 + i * 27;
        c.beginPath();
        c.moveTo(bx + 34, y + h * 0.26);
        c.lineTo(bx + 50, y + h * 0.26);
        c.lineTo(bx + 16, y + h * 0.94);
        c.lineTo(bx, y + h * 0.94);
        c.fill();
      }
      wordmark(c, [x + 214, y + 14, w - 236, h * 0.94 - 14], 900);
    });
    // "LIGHT BAR" badge: a gold bar with bracket ends and a scalloped top, the letters punched out as dots.
    inBox(AT.badge, (x, y, w, h) => {
      c.fillStyle = gold;
      c.fillRect(x + 6, y + 16, w - 12, h - 22);
      for (let i = 0; i < 22; i++) {
        c.beginPath();
        c.arc(x + 30 + (i + 0.5) * ((w - 60) / 22), y + 16, (w - 60) / 44, Math.PI, 0);
        c.fill();
      }
      c.globalCompositeOperation = 'destination-out';
      c.fillRect(x, y + h * 0.42, 14, h * 0.3);
      c.fillRect(x + w - 14, y + h * 0.42, 14, h * 0.3);
      const text = 'LIGHT BAR';
      const step = (w - 76) / (text.length * 6 - 1);
      const y0 = y + 22 + (h - 30 - step * 7) / 2;
      [...text].forEach((ch, k) => {
        const rows = DOTS[ch];
        if (!rows) return;
        rows.forEach((row, j) => {
          for (let i = 0; i < 5; i++) {
            if (row[i] !== '1') continue;
            c.beginPath();
            c.arc(x + 38 + (k * 6 + i + 0.5) * step, y0 + (j + 0.5) * step, step * 0.4, 0, TAU);
            c.fill();
          }
        });
      });
      c.globalCompositeOperation = 'source-over';
    });
    // Clamp alignment marks: 80 mm wide, 24 mm tall.
    inBox(AT.marks, (x, y, w, h) => {
      c.fillStyle = gold;
      const mm = w / 80;
      const my = h / 24;
      const cx = x + w / 2;
      const cy = y + h / 2;
      for (const s of [-1, 1]) {
        for (const z of [24.5, 27.5]) c.fillRect(cx + s * z * mm - 3, cy - 9 * my, 6, 18 * my);
        [[0, 12], [-6, 8], [6, 8]].forEach(([dy, len]) => c.fillRect(cx + s * 26 * mm - (len * mm) / 2, cy + dy * my - 1.5, len * mm, 3));
        c.fillRect(cx + s * 35 * mm - 2 * mm, cy - 1.5, 4 * mm, 3);
      }
      c.fillRect(cx - 6 * mm, cy - 1.5, 12 * mm, 3);
    });
    // Engravings: a shade lighter than the etched steel of the stem with a dark lower edge, dark in the brass.
    inBox(AT.stamp, (x, y, w, h) => {
      c.fillStyle = 'rgba(16, 14, 10, 0.4)';
      wordmark(c, [x + 10, y + 8, w - 16, h - 14], 800);
      c.fillStyle = 'rgba(124, 116, 98, 0.34)';
      wordmark(c, [x + 8, y + 6, w - 16, h - 14], 800);
    });
    inBox(AT.spacer, (x, y, w, h) => {
      c.fillStyle = 'rgba(58, 40, 14, 0.82)';
      wordmark(c, [x + 8, y + 6, w - 16, h - 14], 800);
    });
    inBox(AT.cap, (x, y, w, h) => {
      c.fillStyle = 'rgba(58, 40, 14, 0.8)';
      wordmark(c, [x + 6, y + 4, w - 12, h - 10], 800);
    });
    // Headset cover: the strip wraps the whole ring, with the name on the rider's side.
    inBox(AT.headset, (x, y, w, h) => {
      c.fillStyle = 'rgba(46, 48, 54, 0.85)';
      c.strokeStyle = c.fillStyle;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      const bold = `700 ${h * 0.5}px "Helvetica Neue", Arial, sans-serif`;
      const light = `300 ${h * 0.5}px "Helvetica Neue", Arial, sans-serif`;
      c.font = bold;
      const w1 = c.measureText('Enduro').width;
      c.font = light;
      const w2 = c.measureText('bearings').width;
      c.save();
      c.translate(x + w / 2, y + h / 2);
      c.scale(165 / (w1 + w2), 1);
      c.font = bold;
      c.fillText('Enduro', -(w1 + w2) / 2, 2);
      c.font = light;
      c.fillText('bearings', -(w1 + w2) / 2 + w1, 2);
      c.restore();
      for (const u of [0.25, 0.75]) {
        c.lineWidth = 3;
        c.beginPath();
        c.ellipse(x + w * u, y + h / 2, 13, 24, 0, 0, TAU);
        c.stroke();
        c.save();
        c.translate(x + w * u, y + h / 2);
        c.scale(0.55, 1);
        c.font = `700 ${h * 0.44}px "Helvetica Neue", Arial, sans-serif`;
        c.textAlign = 'center';
        c.fillText('E', 0, 2);
        c.restore();
      }
    });
  });
  const artMat = decalMat('cockpit.art', art, { metalness: 0.55, roughness: 0.42 });
  // Moves a decal's 0..1 texture coordinates onto one rectangle of the atlas.
  const onAtlas = (geo, [x, y, w, h]) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / ART, 1 - (y + (1 - uv.getY(i)) * h) / ART);
    return geo;
  };

  // ================================================================ headset
  // Enduro MaxHit upper cover on the cup flange that frame.js builds: 6.5 mm of stack in all.
  const coverTop = H + 0.0065;
  {
    const g = new THREE.Group();
    const y0 = H + 0.0026;
    put(g, lathe([[0.0246, y0], [0.025, y0 + 0.0004], [0.025, coverTop - 0.0007], [0.0243, coverTop], [0.0165, coverTop]], 56), mats.steel);
    // etched name and bearing marks on the flat shelf that shows round the spacers
    put(g, onAtlas(ringDecal(0.0194, 0.0239, coverTop + 0.00005, Math.PI / 2, Math.PI / 2 + TAU, 64), AT.headset), artMat);
    finish(g, bodies.steer, 'headset', 'Headset upper cover');
  }

  // =========================================================== brass spacers
  // Stem position on the steerer; the spacer stack fills the gap down to the headset cover.
  const stemBottom = H + 0.0315;
  const stemTop = H + 0.0665;
  const spacerR = 0.0168;
  // Only the outside and the exposed top of each ring: the stack hides the other faces.
  const ring = (y, h, r = spacerR, c = 0.0004) => lathe([[r - c, y], [r, y + c], [r, y + h - c], [r - c, y + h], [0.0143, y + h]], 40);
  {
    const g = new THREE.Group();
    // 7 mm tapered base, 12 mm engraved, 5 mm, and a thin ring under the stem
    const b0 = coverTop;
    const cone = [[0.0186, b0], [0.019, b0 + 0.0004], [0.019, b0 + 0.0014]];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      cone.push([spacerR + 0.0002 + 0.002 * (1 - smooth(t)), lerp(b0 + 0.0018, b0 + 0.0066, t), i > 0 && i < 6]);
    }
    cone.push([spacerR - 0.0002, b0 + 0.007]);
    put(g, lathe(cone, 48), spacerBrass);
    put(g, ring(b0 + 0.007, 0.012), spacerBrass);
    put(g, ring(b0 + 0.019, 0.005), spacerBrass);
    put(g, ring(b0 + 0.024, stemBottom - b0 - 0.024, spacerR, 0.00025), spacerBrass);
    // engraved wordmark facing forward
    put(g, onAtlas(bandDecal(b0 + 0.009, b0 + 0.017, spacerR + 0.0002, Math.PI / 2, 0.028 / spacerR, 20), AT.spacer), artMat);
    finish(g, bodies.steer, 'brass', 'Headset spacers');
  }
  {
    // Flat brass disc straight on the stem, silver bolt in a countersink.
    const g = new THREE.Group();
    const t0 = stemTop;
    const disc = lathe([[0.0166, t0], [0.017, t0 + 0.0004], [0.017, t0 + 0.0026], [0.0166, t0 + 0.003], [0.0064, t0 + 0.003], [0.0056, t0 + 0.0012], [0.003, t0 + 0.0012]], 48);
    // planar uv, so the tarnish reads as blotches on the flat face and not as radial streaks
    const discUv = disc.attributes.uv;
    for (let i = 0; i < discUv.count; i++) discUv.setXY(i, 0.5 + disc.attributes.position.getX(i) * 26, 0.5 + disc.attributes.position.getZ(i) * 26);
    put(g, disc, agedBrass);
    put(g, capScrew(0.0049, 0.003, 16).translate(0, t0 + 0.0028, 0), mats.steel);
    put(g, new THREE.CircleGeometry(0.0026, 6).rotateX(-Math.PI / 2).translate(0, t0 + 0.0011, 0), dark);
    const half = 0.004 / 0.0135;
    put(g, onAtlas(ringDecal(0.0124, 0.0148, t0 + 0.00305, 1.5 * Math.PI - half, 1.5 * Math.PI + half, 8), AT.cap), artMat);
    finish(g, bodies.steer, 'brass', 'Top cap');
  }

  // =================================================================== stem
  // Monē Shortie: a steerer clamp tube and a bar clamp tube brazed cylinder on cylinder, no extension.
  const clampR = 0.016;
  const sleeveR = 0.0175;
  const sleeveHalf = 0.022;
  {
    const g = new THREE.Group();
    const steel = stemSteel;
    const brass = stemBraze;
    put(g, lathe([[clampR - 0.0006, stemBottom], [clampR, stemBottom + 0.0006], [clampR, stemTop - 0.0006], [clampR - 0.0006, stemTop], [0.0143, stemTop]], 48), steel);

    // Split binder behind the steerer: two bosses across the slot, bolt heads on the drive side.
    // All six bolt bosses are dark steel in the owner's photo, not the bronze of the clamp body.
    const bx = -0.02;
    for (const sy of [-1, 1]) {
      const y = yc + sy * 0.0095;
      for (const sz of [-1, 1]) {
        put(g, zCyl(0.005, sz * 0.00075, sz * 0.011, 16).translate(bx, y, 0), boltBlack);
        put(g, blob(0.0016, 0.0058, 0.005).translate(-0.0152, y, sz * 0.0065), brass);
      }
      // the slot shows dark between the two halves of each boss, and nowhere between the bosses
      put(g, zCyl(0.0049, -0.0007, 0.0007, 16).translate(bx, y, 0), dark);
      put(g, aim(capScrew(0.00425, 0.005), new V3(bx, y, 0.016), new V3(0, 0, 1)), boltBlack);
      put(g, new THREE.CircleGeometry(0.0026, 10).rotateY(Math.PI).translate(bx, y, -0.01103), boltBlack);
    }
    put(g, box(-clampR - 0.0003, -clampR + 0.0004, stemBottom + 0.0004, stemTop - 0.0004, -0.0007, 0.0007), dark);

    // Bar clamp tube split on the plane through the bar axis: the rear half is brazed on, the
    // front half is the faceplate with its egg-shaped window.
    {
      const soup = triSoup();
      const at = (p, r, z) => [C.x + r * Math.cos(p), C.y + r * Math.sin(p), z];
      const shell = (angles, hole) => {
        const rIn = rClamp + 0.0001;
        const p0 = angles[0];
        const p1 = angles[angles.length - 1];
        for (let i = 0; i < angles.length - 1; i++) {
          const a = angles[i];
          const b = angles[i + 1];
          const na = [Math.cos(a), Math.sin(a), 0];
          const nb = [Math.cos(b), Math.sin(b), 0];
          const ha = hole(a);
          const hb = hole(b);
          const open = ha > 0 || hb > 0;
          const spans = open ? [[-sleeveHalf, -ha, -sleeveHalf, -hb], [ha, sleeveHalf, hb, sleeveHalf]] : [[-sleeveHalf, sleeveHalf, -sleeveHalf, sleeveHalf]];
          for (const [a0, a1, b0, b1] of spans) soup.quad(at(a, sleeveR, a0), at(b, sleeveR, b0), at(b, sleeveR, b1), at(a, sleeveR, a1), na, nb, nb, na);
          if (open) {
            soup.quad(at(a, sleeveR, ha), at(a, rIn, ha), at(b, rIn, hb), at(b, sleeveR, hb));
            soup.quad(at(a, sleeveR, -ha), at(b, sleeveR, -hb), at(b, rIn, -hb), at(a, rIn, -ha));
          }
          soup.quad(at(a, rIn, sleeveHalf), at(a, sleeveR, sleeveHalf), at(b, sleeveR, sleeveHalf), at(b, rIn, sleeveHalf));
          soup.quad(at(a, rIn, -sleeveHalf), at(b, rIn, -sleeveHalf), at(b, sleeveR, -sleeveHalf), at(a, sleeveR, -sleeveHalf));
        }
        soup.quad(at(p0, rIn, -sleeveHalf), at(p0, sleeveR, -sleeveHalf), at(p0, sleeveR, sleeveHalf), at(p0, rIn, sleeveHalf));
        soup.quad(at(p1, rIn, -sleeveHalf), at(p1, rIn, sleeveHalf), at(p1, sleeveR, sleeveHalf), at(p1, sleeveR, -sleeveHalf));
      };
      const split = Math.asin(0.0006 / sleeveR);
      const span = (p0, p1, seg) => Array.from({ length: seg + 1 }, (_, i) => lerp(p0, p1, i / seg));
      // window: 22 wide by 20 tall on the surface, wider toward the top
      const pWindow = 0.01 / sleeveR;
      const windowHalf = (p) => {
        const v = p / pWindow;
        return Math.abs(v) < 0.9999 ? 0.011 * Math.sqrt(1 - v * v) * (1 + 0.16 * v) : 0;
      };
      // stations bunch toward the two ends of the window, where its edge turns fastest
      const front = [
        ...span(-Math.PI / 2 + split, -pWindow, 11),
        ...span(-Math.PI / 2, Math.PI / 2, 18).slice(1, -1).map((t) => pWindow * Math.sin(t)),
        ...span(pWindow, Math.PI / 2 - split, 11),
      ];
      shell(front, windowHalf);
      shell(span(Math.PI / 2 + split, 1.5 * Math.PI - split, 20), () => 0);
      put(g, soup.geometry(), steel);
    }

    // Four bolt bosses, each cut in two at the split, with a low brass fillet at the foot of every piece.
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const y = C.y + sy * 0.021;
        const z = sz * 0.017;
        for (const [x0, x1] of [[-0.011, -0.001], [0.001, 0.013]]) {
          put(g, xCyl(0.005, C.x + x0, C.x + x1, 16).translate(0, y, z), boltBlack);
          const dx = (x0 + x1) / 2;
          const p = Math.atan2(sy * Math.sqrt(sleeveR * sleeveR - dx * dx), dx);
          put(g, blob((x1 - x0) / 2 + 0.0025, 0.003, 0.0062).rotateZ(p - Math.PI / 2)
            .translate(C.x + (sleeveR - 0.0002) * Math.cos(p), C.y + (sleeveR - 0.0002) * Math.sin(p), sz * 0.0162), brass);
        }
        put(g, aim(capScrew(0.00425, 0.005), new V3(C.x + 0.018, y, z), new V3(1, 0, 0)), boltBlack);
      }
    }

    // Main fillet: a broad shallow rippled band in the valley between the two tubes. A ball that
    // touches both tubes traces the line; it is small over the top and bottom and large at the sides.
    {
      const rhoTop = 0.0026;
      const rhoSide = 0.0046;
      const phi0 = Math.acos((clampR + rhoTop - C.x) / (sleeveR + rhoTop));
      const rhoAt = (phi) => lerp(rhoSide, rhoTop, smooth(Math.abs(phi - Math.PI) / (Math.PI - phi0)));
      const loop = [];
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const phi = lerp(phi0, TAU - phi0, i / n);
        const rho = rhoAt(phi);
        const x = C.x + (sleeveR + rho) * Math.cos(phi);
        loop.push(new V3(x, C.y + (sleeveR + rho) * Math.sin(phi), Math.sqrt(Math.max((clampR + rho) ** 2 - x * x, 0))));
      }
      for (let i = n - 1; i > 0; i--) loop.push(new V3(loop[i].x, loop[i].y, -loop[i].z));
      const pts = new THREE.CatmullRomCurve3(loop, true, 'centripetal').getSpacedPoints(200);
      pts.pop();
      const ballAt = (p) => rhoAt((Math.atan2(p.y - C.y, p.x - C.x) + TAU) % TAU);
      // the feet sit a hair inside the tubes so the edges of the band do not float
      const onClamp = (p) => {
        const k = (clampR - 0.00005) / Math.hypot(p.x, p.z);
        return new V3(p.x * k, p.y, p.z * k);
      };
      const onSleeve = (p) => {
        const k = (sleeveR - 0.00005) / Math.hypot(p.x - C.x, p.y - C.y);
        return new V3(C.x + (p.x - C.x) * k, C.y + (p.y - C.y) * k, p.z);
      };
      put(g, filletBand(pts, ballAt, onClamp, onSleeve, 0.0025), brass);
    }

    // "MONē" engraved up the drive side of the steerer clamp, just behind the fillet, letter tops
    // toward the rear. Tone on tone: it reads close up and all but vanishes from the saddle.
    put(g, onAtlas(arcDecal(new V3(0, yc - 0.0125, 0), new V3(0, yc + 0.0125, 0), clampR + 0.0002, 0.009 / clampR, new V3(0.17, 0, 0.985), 8), AT.stamp), artMat);
    finish(g, bodies.steer, 'stem', null, [steel]);
  }

  // ==================================================================== bar
  // Monē Light Bar: one moulded carbon piece. The clamp section, both risers and the cross brace
  // lie in one plane; only the grip sections sweep back and up out of it.
  const gripMid = new V3(...S.gripCentre);
  const barEnd = new V3(...S.barEnd);
  const gDir = barEnd.clone().sub(gripMid).normalize();
  const lower = new V3(...S.barLowerBend);
  const upper = new V3(...S.barUpperBend);
  const braceEnd = new V3(...S.barBraceEnd);
  const riser = upper.clone().sub(lower);
  const riserLen = riser.length();
  riser.normalize();
  // forward-facing normal of the plane of the risers
  const faceN = new V3(riser.y, -riser.x, 0).normalize();
  // Point on the right grip axis at steer-frame z. The tube is 22.2 mm from 40 mm past the upper bend.
  const barAt = (z) => barEnd.clone().addScaledVector(gDir, (z - barEnd.z) / gDir.z);
  // Point on the right grip axis `s` metres inboard of the bar end.
  const barStation = (s) => barEnd.clone().addScaledVector(gDir, -s);
  // Steer-frame z of a point `d` metres inboard of the grip's flange face, measured along the bar.
  const zInboardOfFlange = (d) => barStation(GRIP.flangeFaceFromBarEnd + d).z;
  const rRiserTop = 0.01175;
  const roundFrom = 0.04;
  // Tube radius by distance along the centreline from the clamp centre.
  const barRadius = (d) => {
    if (d <= lower.z) return rClamp;
    if (d <= lower.z + riserLen) return lerp(rClamp, rRiserTop, (d - lower.z) / riserLen);
    return lerp(rRiserTop, rBar, sat((d - lower.z - riserLen) / roundFrom));
  };
  {
    const g = new THREE.Group();
    // the lower bends are tighter, which leaves the opening 5 mm inside corners
    const half = filletPath([C.clone(), lower, upper, barEnd], [0.021, 0.025], 12, 1);
    half.splice(half.length - 1, 0, upper.clone().addScaledVector(gDir, roundFrom));
    const along = [0];
    for (let i = 1; i < half.length; i++) along.push(along[i - 1] + half[i].distanceTo(half[i - 1]));
    const pts = [];
    const arc = [];
    for (let i = half.length - 1; i > 0; i--) {
      pts.push(new V3(half[i].x, half[i].y, -half[i].z));
      arc.push(along[i]);
    }
    half.forEach((p, i) => {
      pts.push(p);
      arc.push(along[i]);
    });
    put(g, sectionSweep(pts, faceN, (i) => {
      const r = barRadius(arc[i]);
      return { a: r, b: r, e: 2 };
    }, 28), carbon);

    // Cross brace: a straight 16 mm tube that swells by 1 mm as it runs into the risers. It ends
    // 4 mm past the riser centreline, where the whole end face is inside the riser.
    const rBrace = TUBE.barBrace / 2;
    const bz = braceEnd.z;
    const swell = [];
    for (let i = 0; i <= 5; i++) swell.push([rBrace + 0.001 * smooth(i / 5), bz - 0.033 + 0.014 * (i / 5), true]);
    const braceRows = [...swell.map(([r, z]) => [r, -z, true]).reverse(), ...swell];
    braceRows.unshift([swell[5][0], -bz - 0.004]);
    braceRows.push([swell[5][0], bz + 0.004]);
    put(g, lathe(braceRows, 24).rotateX(Math.PI / 2).translate(braceEnd.x, braceEnd.y, 0), carbon);

    // Gold graphics, all on the front: wordmark down the right riser, badge on the left of the
    // brace, alignment marks either side of the stem.
    const braceMid = new V3(braceEnd.x, braceEnd.y, 0);
    const logoA = lower.clone().addScaledVector(riser, 0.068);
    const logoB = lower.clone().addScaledVector(riser, 0.014);
    const lift = 0.00025;
    put(g, onAtlas(arcDecal(logoA, logoB, barRadius(lower.z + 0.068) + lift, 1.08, faceN, 10, barRadius(lower.z + 0.014) + lift), AT.logo), artMat);
    put(g, onAtlas(arcDecal(braceMid.clone().setZ(-0.032), braceMid.clone().setZ(-0.085), rBrace + lift, 1.32, faceN, 10), AT.badge), artMat);
    put(g, onAtlas(arcDecal(C.clone().setZ(0.04), C.clone().setZ(-0.04), rClamp + lift, 1.5, faceN, 12), AT.marks), artMat);
    finish(g, bodies.steer, 'bar', null, [carbon]);
  }

  // ================================================================== grips
  // ODI Vanquish Lock-On. Built about +Y (pointing outboard) with y = 0 at the bar end; lathe angle 0
  // is the top of the bar and a quarter turn is the rider's side, as SPEC.GRIP measures its angles.
  const gripArt = (() => {
    const purple = '#7a3c98';
    // map: white, except the end disc's square, which carries the white ODI mark on purple
    const map = U.artTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = purple;
      c.fillRect(0, 64, 192, 192);
      c.fillStyle = '#f2f2f2';
      c.beginPath();
      c.roundRect(42, 122, 78, 78, 16);
      c.rect(120, 146, 24, 54);
      c.rect(120, 122, 24, 17);
      c.fill();
      c.fillStyle = purple;
      c.fillRect(64, 144, 34, 34);
    });
    // bump: flat, except the strip that wraps the flange taper with raised outline letters
    const bump = U.artTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#000000';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 3.5;
      c.font = `900 46px ${HEAVY}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.strokeText('ODI', w / 2, 34);
    });
    bump.colorSpace = THREE.NoColorSpace;
    map.wrapS = bump.wrapS = THREE.RepeatWrapping;
    return { map, bump };
  })();
  // Matte rubber. The purple is in the vertex colours, darker down in the grooves.
  const rubber = mats.custom('cockpit.gripRubber', (T) => new T.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, map: gripArt.map, bumpMap: gripArt.bump, bumpScale: 2, metalness: 0, roughness: 0.75,
  }));
  const yFlange = -GRIP.flangeFaceFromBarEnd;

  function gripRubber(mirrored) {
    const rT = GRIP.bodyDia / 2;
    const rF = rT - GRIP.grooveDepth;
    const pitch = GRIP.latticePitch;
    const rowArc = (TAU / GRIP.rowsAround) * rT;
    const patLen = GRIP.patternLength;
    const yPat = -(GRIP.endBand + patLen);
    const body = new THREE.Color(0x7a3c98);
    const wedge = new THREE.Color(0x6a2f6a);
    const bodyTint = [body.r, body.g, body.b];
    const wedgeTint = [wedge.r, wedge.g, wedge.b];
    const FOOT = 0.42;
    // wall feet end just under the faceted groove floor, so no slit opens between them
    const rFoot = rF - 0.00025;
    const soup = triSoup();
    soup.tint = bodyTint;
    soup.uv = [0.9, 0.3];
    const flip = mirrored ? -1 : 1;

    // The pattern is laid out flat as q = [x, t]: x along the bar from the flange end, t the arc
    // round the grip at the pad tops.
    const at = (q, r, k) => [r * Math.sin(q[1] / rT), yPat + q[0], r * Math.cos(q[1] / rT), k];
    const radial = (q) => [Math.sin(q[1] / rT), 0, Math.cos(q[1] / rT)];
    const lateral = (q, m) => [m[1] * Math.cos(q[1] / rT), m[0], -m[1] * Math.sin(q[1] / rT)];
    const mix = (a, b) => {
      const l = Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]) || 1;
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l, (a[2] + b[2]) / l];
    };
    // Keeps the part of a convex outline where nx * x + nt * t >= d.
    const clip = (poly, nx, nt, d) => {
      const kept = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const da = nx * a[0] + nt * a[1] - d;
        const db = nx * b[0] + nt * b[1] - d;
        if (da >= 0) kept.push(a);
        if (da * db < 0) kept.push([a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)]);
      }
      return kept;
    };
    const inPattern = (poly) => clip(clip(poly, 1, 0, 0), -1, 0, -patLen);
    const centroid = (poly) => [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length];
    const area = (poly) => {
      let a = 0;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % poly.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return Math.abs(a) / 2;
    };
    // Unit normal of edge a -> b in the flat layout, on the side away from (or toward) point c.
    const edgeNormal = (a, b, c, toward) => {
      const m = [b[1] - a[1], a[0] - b[0]];
      const l = Math.hypot(m[0], m[1]) || 1;
      const s = (m[0] * (c[0] - a[0]) + m[1] * (c[1] - a[1]) > 0) === toward ? 1 / l : -1 / l;
      return [m[0] * s, m[1] * s];
    };

    // Raised block from a convex outline: walls up from the groove floor to a top at rTop. With
    // `sink`, the top is a rim round a field that much lower; k1 and k2 size the rim and the field.
    function raise(outline, rTop, sink = 0, k1 = 0.62, k2 = 0.52, field = 0.85) {
      if (outline.length < 3) return;
      const poly = [];
      // extra points on edges that run round the grip, so the top follows the curve
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length];
        const n = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / 0.0036));
        for (let j = 0; j < n; j++) poly.push([lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n)]);
      });
      const c = centroid(outline);
      const toward = (q, f) => [lerp(c[0], q[0], f), lerp(c[1], q[1], f)];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const m = edgeNormal(a, b, c, false);
        soup.quad(at(a, rTop, 1), at(b, rTop, 1), at(b, rFoot, FOOT), at(a, rFoot, FOOT), lateral(a, m), lateral(b, m), lateral(b, m), lateral(a, m));
        if (sink > 0) {
          const a1 = toward(a, k1);
          const b1 = toward(b, k1);
          const a2 = toward(a, k2);
          const b2 = toward(b, k2);
          const inward = [-m[0], -m[1]];
          const na = mix(radial(a1), lateral(a1, inward));
          const nb = mix(radial(b1), lateral(b1, inward));
          soup.quad(at(a, rTop, 1), at(b, rTop, 1), at(b1, rTop, 1), at(a1, rTop, 1), radial(a), radial(b), radial(b1), radial(a1));
          soup.quad(at(a1, rTop, 0.95), at(b1, rTop, 0.95), at(b2, rTop - sink, field), at(a2, rTop - sink, field), na, nb, nb, na);
          soup.tri(at(a2, rTop - sink, field), at(b2, rTop - sink, field), at(c, rTop - sink, field), radial(a2), radial(b2), radial(c));
        } else {
          soup.tri(at(a, rTop, 1), at(b, rTop, 1), at(c, rTop, 1), radial(a), radial(b), radial(c));
        }
      }
    }

    // Node rows run along the grip every 45 degrees, counted from the middle of the finger zone;
    // alternate rows are shifted by half a pitch.
    const rowT = (i) => GRIP.fingerZoneCentre * rT + i * rowArc;
    const nodeX = (i, k) => (i % 2 === 0 ? 0.0112 : 0.003) + k * pitch;

    // Pad zone, rows 1 to 7: every lattice triangle holds a pad with its corners cut off, and
    // every node between them a small hexagonal ring.
    const padOutline = (tri) => {
      const c = centroid(tri);
      let poly = tri;
      for (let i = 0; i < 3; i++) {
        const a = tri[i];
        const m = edgeNormal(a, tri[(i + 1) % 3], c, true);
        poly = clip(poly, m[0], m[1], m[0] * a[0] + m[1] * a[1] + 0.0012);
        const dl = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const d = [(c[0] - a[0]) / dl, (c[1] - a[1]) / dl];
        poly = clip(poly, d[0], d[1], d[0] * a[0] + d[1] * a[1] + 0.0043);
      }
      return inPattern(poly);
    };
    for (let i = 1; i <= 6; i++) {
      for (const [base, apex] of [[i, i + 1], [i + 1, i]]) {
        for (let k = -1; k <= GRIP.periodsAlong; k++) {
          const x0 = nodeX(base, k);
          const pad = padOutline([[x0, rowT(base)], [x0 + pitch, rowT(base)], [x0 + pitch / 2, rowT(apex)]]);
          const size = pad.length < 3 ? 0 : area(pad);
          if (size > 8e-6) raise(pad, rT, size > 4.5e-5 ? 0.0005 : 0);
        }
      }
    }
    for (let i = 2; i <= 6; i++) {
      for (let k = 0; k < GRIP.periodsAlong; k++) {
        const x = nodeX(i, k);
        const t = rowT(i);
        raise([[x + 0.0027, t], [x + 0.00135, t + 0.00235], [x - 0.00135, t + 0.00235], [x - 0.0027, t], [x - 0.00135, t - 0.00235], [x + 0.00135, t - 0.00235]],
          rT - 0.0002, 0.0008, 0.54, 0.44, 0.6);
      }
    }

    // Finger zone, rows 7 to 9 (row 8 is its centre line): crossing ribs, with block ladders in the
    // diamonds between them and a bar and a triangle in each notch along the edges.
    const tEdge = rowT(7);
    const tMid = rowT(8);
    const tFar = rowT(9);
    const ribHalf = 0.00075;
    for (let k = -1; k <= GRIP.periodsAlong; k++) {
      for (const dir of [-1, 1]) {
        const xa = nodeX(7, k);
        const dx = dir * pitch;
        const s0 = Math.max(0, dir > 0 ? -xa / dx : (patLen - xa) / dx);
        const s1 = Math.min(1, dir > 0 ? (patLen - xa) / dx : -xa / dx);
        if (s1 - s0 < 0.05) continue;
        const len = Math.hypot(dx, tFar - tEdge);
        const m = [(tFar - tEdge) / len, -dx / len];
        const back = [-m[0], -m[1]];
        const steps = Math.max(2, Math.round((s1 - s0) * 8));
        const edge = (s, side) => [xa + dx * s + side * m[0] * ribHalf, lerp(tEdge, tFar, s) + side * m[1] * ribHalf];
        for (let j = 0; j < steps; j++) {
          const sa = lerp(s0, s1, j / steps);
          const sb = lerp(s0, s1, (j + 1) / steps);
          const la = edge(sa, -1);
          const lb = edge(sb, -1);
          const ra = edge(sa, 1);
          const rb = edge(sb, 1);
          soup.quad(at(la, rT, 1), at(lb, rT, 1), at(rb, rT, 1), at(ra, rT, 1), radial(la), radial(lb), radial(rb), radial(ra));
          soup.quad(at(ra, rT, 1), at(rb, rT, 1), at(rb, rFoot, FOOT), at(ra, rFoot, FOOT), lateral(ra, m), lateral(rb, m), lateral(rb, m), lateral(ra, m));
          soup.quad(at(la, rT, 1), at(lb, rT, 1), at(lb, rFoot, FOOT), at(la, rFoot, FOOT), lateral(la, back), lateral(lb, back), lateral(lb, back), lateral(la, back));
        }
      }
    }
    // Half width left clear between two ribs, at arc distance v from the line through their far ends.
    const room = (v) => (pitch / 2) * (1 - v / rowArc) - 0.00184;
    const block = (poly) => {
      const kept = inPattern(poly);
      if (kept.length >= 3 && area(kept) > 1e-6) raise(kept, rT);
    };
    const rect = (x0, x1, t0, t1) => [[x0, t0], [x1, t0], [x1, t1], [x0, t1]];
    for (let k = 0; k < GRIP.periodsAlong - 1; k++) {
      const xc = nodeX(8, k) + pitch / 2;
      for (const v of [0, 0.0028, -0.0028, 0.0056, -0.0056]) {
        const w = room(Math.abs(v) + 0.001);
        for (const sx of [-1, 1]) block(rect(xc + sx * 0.0004, xc + sx * w, tMid + v - 0.001, tMid + v + 0.001));
      }
      for (const sv of [-1, 1]) block([[xc - room(0.0074), tMid + sv * 0.0074], [xc + room(0.0074), tMid + sv * 0.0074], [xc, tMid + sv * 0.01]]);
    }
    for (let k = 0; k < GRIP.periodsAlong; k++) {
      const xc = nodeX(8, k);
      for (const [edge, sv] of [[tEdge, 1], [tFar, -1]]) {
        block(rect(xc - 0.0036, xc + 0.0036, edge + sv * 0.0013, edge + sv * 0.0033));
        block([[xc - 0.0026, edge + sv * 0.0042], [xc + 0.0026, edge + sv * 0.0042], [xc, edge + sv * 0.009]]);
      }
    }

    // Groove floor under the pattern, with a step up to the flange and to the end band so the
    // grooves that run out there are closed.
    revolve(soup, [[rT, yPat, 0.8], [rFoot, yPat, FOOT]], 0, TAU, 40);
    revolve(soup, [[rF, yPat, FOOT], [rF, -GRIP.endBand, FOOT]], 0, TAU, 32);
    revolve(soup, [[rFoot, -GRIP.endBand, FOOT], [rT, -GRIP.endBand, 1]], 0, TAU, 40);

    // Flange: flat face toward the lock ring, a short rim, then the taper that carries "ODI".
    const rFl = GRIP.flangeDia / 2;
    const yRim = yFlange + GRIP.flangeLength - GRIP.flangeTaper;
    revolve(soup, [[GRIP.clampDia / 2 - 0.001, yFlange], [rFl - 0.0005, yFlange], [rFl, yFlange + 0.0005], [rFl, yRim]], 0, TAU, 40);
    revolve(soup, [[rFl, yRim, 1, 0.99], [rT, yPat, 0.8, 0.77]], 0, TAU, 40, (p) => (-flip * 4 * p) / TAU);

    // Closed end: a smooth band that flares a little, a rounded corner and a flat face. The second
    // colour wedge sits under the end and runs a little way up the band.
    const rEnd = GRIP.endBandDia / 2;
    const yBand = -GRIP.endBand;
    const yCorner = GRIP.endBeyondBar - 0.0015;
    const yEnd = GRIP.endBeyondBar;
    const bandR = (y) => lerp(rT, rEnd, (y - yBand) / (yCorner - yBand));
    const wedgeHalf = (75 * Math.PI) / 180;
    const reach = (p) => 0.01 * Math.max(0, 1 - Math.abs(p - GRIP.wedgeCentre) / wedgeHalf);
    const cols = 48;
    for (let i = 0; i < cols; i++) {
      const pa = (i / cols) * TAU;
      const pb = ((i + 1) / cols) * TAU;
      const inWedge = Math.abs((pa + pb) / 2 - GRIP.wedgeCentre) < wedgeHalf;
      soup.tint = inWedge ? wedgeTint : bodyTint;
      revolve(soup, [[rEnd, yCorner], [rEnd - 0.0004, yEnd - 0.0004], [rEnd - 0.0015, yEnd], [0.01, yEnd], [0.01, yEnd - 0.0005]], pa, pb, 1);
      const on = (p, y, r = bandR(y)) => [r * Math.sin(p), y, r * Math.cos(p)];
      const na = [Math.sin(pa), 0, Math.cos(pa)];
      const nb = [Math.sin(pb), 0, Math.cos(pb)];
      const ya = Math.max(yBand, -reach(pa));
      const yb = Math.max(yBand, -reach(pb));
      if (inWedge) soup.quad(on(pa, yCorner), on(pb, yCorner), on(pb, yb), on(pa, ya), na, nb, nb, na);
      soup.tint = bodyTint;
      soup.quad(on(pa, inWedge ? ya : yCorner), on(pb, inWedge ? yb : yCorner), on(pb, yBand), on(pa, yBand), na, nb, nb, na);
      if (inWedge && (reach(pa) > GRIP.endBand || reach(pb) > GRIP.endBand)) {
        // the tongue of the wedge covers the first few millimetres of the pattern
        soup.tint = wedgeTint;
        const ta = Math.min(yBand, -reach(pa));
        const tb = Math.min(yBand, -reach(pb));
        soup.quad(on(pa, yBand, rT + 0.0003), on(pb, yBand, rT + 0.0003), on(pb, tb, rT + 0.0003), on(pa, ta, rT + 0.0003), na, nb, nb, na);
        soup.quad(on(pa, ta, rT + 0.0003), on(pb, tb, rT + 0.0003), on(pb, tb, rF), on(pa, ta, rF), [0, -1, 0]);
        soup.tint = bodyTint;
      }
    }
    // Recessed hard disc in the end face with the white ODI mark. Its colour comes from the map.
    soup.tint = [1, 1, 1];
    const disc = (p) => [0.01 * Math.sin(p), yEnd - 0.0005, 0.01 * Math.cos(p), 1, 0.375 - flip * 0.36 * Math.sin(p), 0.375 + 0.36 * Math.cos(p)];
    for (let i = 0; i < 24; i++) soup.tri([0, yEnd - 0.0005, 0, 1, 0.375, 0.375], disc((i / 24) * TAU), disc(((i + 1) / 24) * TAU), [0, 1, 0]);
    return soup.geometry(true);
  }
  {
    const yRing = yFlange - GRIP.clampWidth;
    const rRing = GRIP.clampDia / 2;
    const ringGeo = lathe([[rBar + 0.0002, yRing], [rRing - 0.0005, yRing], [rRing, yRing + 0.0005], [rRing, yFlange - 0.0005], [rRing - 0.0005, yFlange]], 40);
    // pinch bolt across the split, on the underside toward the rider
    const split = (170 * Math.PI) / 180;
    const boltGeo = aim(cyl(0.0023, 0.0186, 10), new V3(0.013 * Math.sin(split), (yRing + yFlange) / 2, 0.013 * Math.cos(split)), new V3(Math.cos(split), 0, -Math.sin(split)));
    const hardware = new THREE.Group();
    const rubbers = [];
    for (const side of [1, -1]) {
      const axis = gDir.clone();
      const up = new V3(0, 1, 0).addScaledVector(axis, -axis.y).normalize();
      const back = new V3().crossVectors(axis, up);
      const o = barEnd.clone();
      if (side < 0) for (const v of [axis, up, back, o]) v.z *= -1;
      const m = new THREE.Matrix4().makeBasis(back, axis, up).setPosition(o);
      const place = (geo) => {
        const placed = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
        return side < 0 ? flipWinding(placed) : placed;
      };
      rubbers.push(place(gripRubber(side < 0)));
      put(hardware, place(ringGeo), mats.blackAno);
      put(hardware, place(boltGeo), mats.steel);
    }
    // The bar runs to its end under the rubber and throws the shadow for both.
    const grips = merge(hardware);
    const skin = new THREE.Mesh(U.mergeGeometries(rubbers, false), rubber);
    noShadow.push(skin);
    grips.add(skin);
    bodies.steer.add(U.tag(grips, 'grips'));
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
  // The control sheets dimension everything in millimetres, so the parts are built that way in a
  // holder that scales them to metres when the group is merged. `origin` becomes the local zero.
  const inMM = (origin = null) => {
    const outer = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(0.001);
    if (origin) inner.position.copy(origin).multiplyScalar(-0.001);
    outer.add(inner);
    return [outer, inner];
  };
  const mm = (v) => [v.x * 0.001, v.y * 0.001, v.z * 0.001];
  // Knob with straight flutes about +Z.
  const fluted = (rOut, rIn, n, z0, z1) => loft([z0, z1].map((z) => Array.from({ length: 2 * n }, (_, i) => {
    const a = (i / (2 * n)) * TAU;
    const r = i % 2 ? rIn : rOut;
    return new V3(r * Math.cos(a), r * Math.sin(a), z);
  })));
  // Outline in (z, y) extruded `thick` along x, centred on x = 0.
  const sidePlate = (outline, thick, bevel, holes = []) => U.plate(outline, thick, null, holes, bevel).geometry.rotateY(-Math.PI / 2);

  // ------------------------------------------------------------ brake levers
  // TRP Slate EVO, in the lever frame: X from the bar toward the blade, Y the pivot axis, Z outboard.
  const leverZ = zInboardOfFlange(CONTROLS.brakeClampFromFlange);
  const leverCast = mats.custom('cockpit.leverCast', (T) => new T.MeshStandardMaterial({ color: 0x141416, metalness: 0.25, roughness: 0.6 }));
  const LART = { w: 512, h: 128, slate: [0, 0, 400, 64], trp: [0, 64, 272, 64], torque: [400, 0, 112, 64] };
  const leverArt = U.artTexture(LART.w, LART.h, (c) => {
    c.fillStyle = '#ecece8';
    c.strokeStyle = '#ecece8';
    c.textBaseline = 'alphabetic';
    const word = (text, px, x, baseline, maxW, outline, extended) => {
      c.font = `italic 900 ${px}px ${HEAVY}`;
      const w = c.measureText(text).width;
      const k = extended ? maxW / w : Math.min(1, maxW / w);
      c.save();
      c.translate(x, baseline);
      c.scale(k, 1);
      if (outline) {
        c.lineWidth = outline;
        c.strokeText(text, 0, 0);
      } else {
        c.fillText(text, 0, 0);
      }
      c.restore();
      return w * k;
    };
    const ws = word('SLATE', 60, 6, 55, 268);
    word('EVO', 36, 6 + ws + 12, 38, 106, 2.2);
    word('TRP', 74, 8, 64 + 59, 256, 3, true);
    word('5Nm', 44, 404, 48, 104);
  });
  const leverArtMat = decalMat('cockpit.leverArt', leverArt, { metalness: 0.1, roughness: 0.5 });
  const onLeverArt = (geo, [x, y, w, h], mirrored) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const u = mirrored ? 1 - uv.getX(i) : uv.getX(i);
      uv.setXY(i, (x + u * w) / LART.w, 1 - (y + (1 - uv.getY(i)) * h) / LART.h);
    }
    return geo;
  };

  // Body casting: plan edges by station along the bar, as [z, x].
  const REAR = [[1, 13.5], [-8, 12], [-14, 12.5], [-30.5, 20.5], [-47, 27], [-60, 38]];
  const FRONT = [[1, 51], [-10, 50.5], [-36, 50], [-60, 53]];
  const RIDGE = [[1, 16], [-6, 16.5], [-32, 25.5], [-60, 44]];
  const creaseX = (z) => lerp(along(RIDGE, z), along(FRONT, z), 0.25);
  const bodySection = (z) => {
    const xr = along(REAR, z);
    const xf = along(FRONT, z);
    const ring = roundPoly([[xr, -10], [xf, -10], [xf, 5.5], [creaseX(z), 10.2], [along(RIDGE, z), 11], [xr, 5]], [2, 3, 4, 0.8, 2.2, 1.6], 3);
    // the inboard end necks down to the round hose port
    const w = smooth((-48 - z) / 12);
    return ring.map(([x, y]) => {
      const l = Math.hypot(x - 45.5, y) || 1;
      return new V3(lerp(x, 45.5 + ((x - 45.5) / l) * 7.5, w), lerp(y, (y / l) * 7.5, w), z);
    });
  };
  // Point and normal on the top-front face, the band between the crease and the nose.
  const topFront = (x, z) => {
    const xc = creaseX(z);
    const xf = along(FRONT, z);
    const n = new V3(4.7, xf - xc, 0).normalize();
    return [new V3(x, lerp(10.2, 5.5, (x - xc) / (xf - xc)), z).addScaledVector(n, 0.12), n];
  };
  const pivot = new V3(...LEVER.pivot);
  const port = new V3(...LEVER.port);
  const portDir = new V3(Math.sin(LEVER.portYaw), 0, -Math.cos(LEVER.portYaw));
  // Blade centre-line in (x, z) and its section, thickness in x by height in y, at each point.
  const BLADE = [[35, 6], [44, 17], [42, 34], [40.5, 48], [40.5, 68], [40.2, 82], [43.5, 91], [50, 94.5]];
  const BLADE_SEC = [[10, 9.4], [17, 9.5], [11.5, 11], [9, 13], [9, 13], [9, 13], [9.5, 12], [9.5, 11]];
  const bladeCurve = new THREE.CatmullRomCurve3(BLADE.map(([x, z]) => new V3(x, 0, z)), false, 'centripetal');
  const bladeSec = (t) => {
    const s = sat(t) * (BLADE.length - 1);
    const i = Math.min(BLADE.length - 2, Math.floor(s));
    return [lerp(BLADE_SEC[i][0], BLADE_SEC[i + 1][0], s - i) / 2, lerp(BLADE_SEC[i][1], BLADE_SEC[i + 1][1], s - i) / 2];
  };
  // Curve parameters where the pocket in the back of the blade starts and ends.
  const pocket = [2.6 / 7, 5.15 / 7];
  const blades = [];

  function buildLever(side, label) {
    const frame = controlFrame(side, leverZ, LEVER.pitch);
    const [holder, g] = inMM();
    const cast = leverCast;
    const steel = mats.steel;

    // one wedge casting from the pivot end to the hose port, and the neck that carries it
    put(g, loft([1, -3, -8, -14, -22, -30.5, -39, -47, -51, -54, -57, -60].map(bodySection)), cast);
    put(g, U.plate([[11.5, -8], [29, -9.5], [29, 9.5], [16, 10.5], [11.5, 8]], 16.5, cast, [], 1).geometry.translate(0, 0, 0.25), cast);

    // clamp: fixed half on the casting, strap hinged at 20 degrees with a window slot on top
    put(g, ringSeg(11.15, 14.5, -8, 8, 225 * DEG, 380 * DEG, 16), cast);
    put(g, ringSeg(11.2, 14.3, -8, 8, 24 * DEG, 60 * DEG, 4), cast);
    put(g, ringSeg(11.2, 14.3, 2.75, 8, 60 * DEG, 170 * DEG, 11), cast);
    put(g, ringSeg(11.2, 14.3, -8, -2.75, 60 * DEG, 170 * DEG, 11), cast);
    put(g, ringSeg(11.2, 14.3, -8, 8, 170 * DEG, 205 * DEG, 4), cast);
    put(g, zCyl(2.7, -8, 8, 12).translate(13.7, 4.8, 0), cast);
    put(g, zCyl(1.5, -8.2, 8.2, 8).translate(13.7, 4.8, 0), steel);
    // pinch bolt: strap lug, gap, threaded lug on the fixed half
    const bd = new V3(0.919, -0.394, 0);
    const bn = new V3(0.394, 0.919, 0);
    const bo = new V3(-16, -14, 0);
    const onBolt = (s, n, z = 0) => new V3(bo.x + bd.x * s + bn.x * n, bo.y + bd.y * s + bn.y * n, z);
    const xy = (v) => [v.x, v.y];
    const polar = (r, deg) => [r * Math.cos(deg * DEG), r * Math.sin(deg * DEG)];
    const strapLug = [xy(onBolt(-4.5, -4.5)), xy(onBolt(4.5, -4.5)), xy(onBolt(4.5, 4.5)), polar(11.3, 222), polar(11.3, 203), polar(14.3, 203), xy(onBolt(-4.5, 4.5))];
    put(g, U.plate(strapLug, 10, cast, [], 0.8).geometry, cast);
    put(g, U.plate([xy(onBolt(6, -4.5)), xy(onBolt(14.5, -4.5)), xy(onBolt(14.5, 7.5)), xy(onBolt(6, 7.5))], 10, cast, [], 0.8).geometry, cast);
    // bright socket head standing proud of the strap lug, as on the owner's levers
    put(g, aim(lathe([[4, 0], [4, 4.2], [3.6, 4.8], [2.3, 4.8], [2.3, 2.6], [0, 2.6]], 14), onBolt(-5.3, 0), bd.clone().negate()), steel);
    put(g, aim(cyl(2, 3, 8), onBolt(5.25, 0), bd), boltBlack);

    // clevis for the blade: two plates, the top one with the triangular recess round the pin head
    const clevis = roundPoly([[30, 9], [35, 14.5], [46, 11], [51, 4], [51, -4], [30, -4]], [2.5, 4, 4, 4, 1, 1], 4);
    const recess = roundPoly([[31.8, 1.5], [35.2, 12.2], [42.6, 3.4]], 2, 3);
    const flat = (outline, thick, y, holes = []) => U.plate(outline, thick, cast, holes, 0.4).geometry.rotateX(Math.PI / 2).translate(0, y, 0);
    put(g, flat(clevis, 3.4, 6.7), cast);
    put(g, flat(clevis, 1.1, 8.95, [recess]), cast);
    put(g, flat(clevis, 4.5, -7.25), cast);
    put(g, cyl(2.5, 0.7, 12).translate(pivot.x, 8.75, pivot.z), steel);
    put(g, cyl(2.5, 0.5, 12).translate(pivot.x, -9.6, pivot.z), steel);

    // cap bosses on the top-rear facet: bleed screw and the round plug
    const capAxis = new V3(-0.6, 0.8, 0);
    const cap1 = new V3(9.5, 16, -10.5);
    const cap2 = new V3(22, 15, -37);
    put(g, aim(cyl(5, 9, 16), cap1.clone().addScaledVector(capAxis, -6.1), capAxis), cast);
    put(g, aim(lathe([[4, -1.6], [4, -1.1], [2.4, 0], [1.5, 0], [1.5, -1], [0, -1]], 12), cap1, capAxis), boltBlack);
    put(g, aim(cyl(6, 9, 18), cap2.clone().addScaledVector(capAxis, -5.3), capAxis), cast);
    put(g, aim(cyl(4.25, 0.8, 16), cap2.clone().addScaledVector(capAxis, -0.4), capAxis), boltBlack);
    put(g, aim(new THREE.RingGeometry(4.35, 4.7, 20).rotateX(-Math.PI / 2), cap2.clone().addScaledVector(capAxis, -0.7), capAxis), steel);

    // strain relief boot; the hose starts inside its tip
    put(g, aim(lathe([[0, 0], [5.5, 0], [5.5, 13], [4.7, 13.2], [4.7, 14], [5, 14.2], [5, 23, true], [3.5, LEVER.bootLength], [2.6, LEVER.bootLength]], 14), port, portDir), boltBlack);

    // Printed marks. The left lever is a mirror image, so its patches take the artwork backwards
    // and the text still reads left to right.
    put(g, onLeverArt(decalGrid((u, v) => topFront(lerp(42.3, 37.7, v), lerp(-15, -42, u)), 4), LART.slate, side < 0), leverArtMat);
    const rearN = new V3(-0.9, 0, -0.436);
    put(g, onLeverArt(decalGrid((u, v) => {
      const z = lerp(-37, -14, u);
      return [new V3(along(REAR, z) - 0.12, lerp(-6.2, 0.6, v), z), rearN];
    }, 6), LART.trp, side < 0), leverArtMat);
    const lugN = bn.clone().negate();
    // the lug's side faces stand 0.8 out from its outline, the size of the plate's bevel
    put(g, onLeverArt(decalGrid((u, v) => [onBolt(lerp(1.2, -1.8, v), -5.42, lerp(-2.6, 2.6, u)), lugN], 1), LART.torque, side < 0), leverArtMat);
    const body = mount(finish(holder, bodies.steer, 'brakes', label, [cast]), frame);

    // Blade on its pivot, with the reach adjuster that rides on it.
    const [bladeHolder, b] = inMM(pivot);
    const ts = [];
    for (let i = 0; i <= 22; i++) ts.push(i / 22);
    ts.push(pocket[0], pocket[0] + 0.012, pocket[1] - 0.012, pocket[1]);
    ts.sort((p, q) => p - q);
    const station = (t, scale = 1, push = 0) => {
      const c = bladeCurve.getPoint(t);
      const tg = bladeCurve.getTangent(t);
      const nx = new V3(tg.z, 0, -tg.x);
      const [a0, b0] = bladeSec(t);
      const a = a0 * scale;
      const hb = b0 * scale;
      const deep = 4 * sat(Math.min(t - pocket[0], pocket[1] - t) / 0.012);
      const r = Math.min(a, hb) * 0.6;
      c.addScaledVector(tg, push);
      return roundPoly([[-a, -hb], [a, -hb], [a, hb], [-a, hb], [-a, 3], [-a + deep, 3], [-a + deep, -3], [-a, -3]], [r, r, r, r, 0, 0, 0, 0], 2)
        .map(([u, y]) => new V3(c.x + nx.x * u, y, c.z + nx.z * u));
    };
    put(b, loft([...ts.map((t) => station(t)), station(1, 0.85, 2.6), station(1, 0.5, 4.2)]), boltBlack);
    put(b, cyl(5.6, 9.4, 16).translate(pivot.x, 0, pivot.z), boltBlack);
    // two staggered rows of dimples down the front of the finger section
    const len = bladeCurve.getLength();
    for (let k = 0; k < 19; k++) {
      const u = (len - 7 - 2.5 * k) / len;
      const c = bladeCurve.getPointAt(u);
      const tg = bladeCurve.getTangentAt(u);
      const nx = new V3(tg.z, 0, -tg.x);
      const [a] = bladeSec(bladeCurve.getUtoTmapping(u));
      put(b, dimple(c.addScaledVector(nx, a + 0.15).setY(k % 2 ? -2.6 : 2.6), nx, 1), boltBlack);
    }
    // reach adjuster: bush in the yoke, screw and fluted knob with its groove
    put(b, cyl(4.5, 9.2, 14).translate(31, 0, 12), boltBlack);
    put(b, zCyl(1.5, 12, 22, 8).translate(28, 0, 0), boltBlack);
    put(b, zCyl(4.2, 21, 29, 12).translate(28, 0, 0), boltBlack);
    put(b, fluted(5, 4.4, 10, 21, 24.6).translate(28, 0, 0), boltBlack);
    put(b, fluted(5, 4.4, 10, 25.4, 29).translate(28, 0, 0), boltBlack);
    const blade = merge(bladeHolder);
    blade.position.set(...mm(pivot));
    body.add(blade);

    return {
      blade,
      hoseAt: frame.point(...mm(port.clone().addScaledVector(portDir, LEVER.bootLength - 5))),
      hoseDir: frame.dir(...portDir.toArray()),
    };
  }
  const leverR = buildLever(1, 'TRP Slate EVO lever (rear)');
  const leverL = buildLever(-1, 'TRP Slate EVO lever (front)');
  blades.push({ obj: leverL.blade, key: 'brakeFront', value: 0 }, { obj: leverR.blade, key: 'brakeRear', value: 0 });

  // --------------------------------------------------------- dropper trigger
  // Paul Component Dropper Trigger, gold, in the trigger frame: X the way the thumb pushes,
  // -Y from the bar to the paddle pivot, Z outboard toward the left grip.
  const paulGold = mats.custom('cockpit.paulGold', (T) => new T.MeshStandardMaterial({ color: 0xd9a514, metalness: 1, roughness: 0.35 }));
  const triggerFrame = controlFrame(-1, zInboardOfFlange(CONTROLS.dropperClampFromFlange), TRIGGER.pitch);
  const [barrelX, barrelY] = TRIGGER.barrel;
  let paddle;
  {
    const [holder, g] = inMM();
    const gold = paulGold;
    const steel = mats.steel;
    const down = new V3(0, -1, 0);
    // clamp ring: the perch half and the hinged strap, split on the +X side
    put(g, ringSeg(11.1, 14.3, -6.35, 6.35, 141 * DEG, 356 * DEG, 22), gold);
    put(g, ringSeg(11.1, 14.3, -6.35, 6.35, 4 * DEG, 129 * DEG, 12), gold);
    for (const [z0, z1] of [[-6.35, -2.95], [-2.85, 2.85], [2.95, 6.35]]) put(g, zCyl(3.75, z0, z1, 14).translate(-11, 11, 0), gold);
    put(g, zCyl(1.6, -6.5, 6.5, 8).translate(-11, 11, 0), steel);
    // split lugs kept short and narrow, so the brake's reach knob clears them at full pull
    put(g, box(13, 18.8, 0.6, 6.6, -4, 4), gold);
    put(g, box(13, 18.8, -6.6, -0.6, -4, 4), gold);
    put(g, capScrew(3.5, 3.6, 12).translate(15.8, 10.2, 0), steel);
    // perch: pivot boss, the web down to the barrel arm, barrel boss
    put(g, cyl(5.5, 15.5, 18).translate(0, -20.5, TRIGGER.pivotZ), gold);
    const web = roundPoly([[-13.5, -5], [-1, -12.5], [5, -13.5], [5, -23], [-5.5, -30], [-6, -38], [-14, -38]], [1, 1, 2, 3, 3, 2, 2], 3);
    // the web stops 0.4 mm short of the brake clamp, whose outboard face is at z = -8 here
    put(g, U.plate(web, 7.6, gold, [], 0.8).geometry.translate(0, 0, -3.8), gold);
    put(g, zCyl(3.5, -14.3, -7.4, 14).translate(barrelX, barrelY, 0), gold);
    // barrel adjuster and the ferrule the housing sits in
    put(g, cyl(6, 1.5, 12, 4).rotateX(Math.PI / 2).translate(barrelX, barrelY, -15.05), boltBlack);
    put(g, fluted(6, 5.4, 10, -31.4, -15.8).translate(barrelX, barrelY, 0), boltBlack);
    put(g, zCyl(3, -41.4, -31.4, 10).translate(barrelX, barrelY, 0), boltBlack);
    // bright housing stop ring at the end of the ferrule
    put(g, zCyl(3.3, -42.4, -41.4, 12).translate(barrelX, barrelY, 0), steel);
    const body = mount(finish(holder, bodies.steer, 'dropper', 'Paul Dropper Trigger'), triggerFrame);

    // Lever: hub on the pivot bolt, cable lobe with its pinch screw, arm and ribbed thumb pad.
    const axis = new V3(0, 0, TRIGGER.pivotZ);
    const [padHolder, pg] = inMM(axis);
    put(pg, cyl(8.5, 10, 22).translate(0, -33, axis.z), gold);
    put(pg, cyl(5, 0.8, 16).translate(0, -38.4, axis.z), steel);
    put(pg, aim(lathe([[4.75, 0], [4.6, 1.2, true], [3.4, 2.4, true], [1.6, 2.75], [1.6, 1.4], [0, 1.4]], 14), new V3(0, -38.8, axis.z), down), steel);
    put(pg, cyl(4.5, 10, 14).translate(-11, -33, 5), gold);
    put(pg, cyl(4.5, 0.7, 14).translate(-11, -38.35, 5), steel);
    put(pg, aim(capScrew(3.5, 3.3, 12), new V3(-11, -42, 5), down), steel);
    const padX = -9.75;
    const arm = roundPoly([[7, -28.5], [22, -29.6], [28, -29], [52.5, -29], [47, -47.3], [28, -47.3], [26.5, -38.6], [22, -37.1], [7, -38]], [1, 6, 4, 3, 6, 3, 2.5, 6, 1], 3);
    put(pg, sidePlate(arm, 4.5, 0.7).translate(padX, 0, 0), gold);
    // ribs across the thumb face, broken by the raised P in its rounded square
    const face = padX - 2.25;
    const badge = [40, -38.2];
    for (let k = 0; k < 11; k++) {
      const z = 30.4 + 1.8 * k;
      const y0 = Math.max(-45.5, -27.5 - (18.3 * (52.5 - z)) / 5.5);
      const rib = (ya, yb) => put(pg, box(face - 0.45, face + 0.1, ya, yb, z - 0.45, z + 0.45), gold);
      if (Math.abs(z - badge[0]) < 4.2) {
        rib(y0, badge[1] - 4.6);
        rib(badge[1] + 4.6, -31);
      } else {
        rib(y0, -31);
      }
    }
    put(pg, sidePlate(roundRect(badge[0], badge[1], 7, 8, 1.2), 0.5, 0, [roundRect(badge[0], badge[1], 5.6, 6.6, 0.7)]).translate(face - 0.25, 0, 0), gold);
    put(pg, box(face - 0.5, face, badge[1] - 2.8, badge[1] + 2.8, badge[0] + 0.8, badge[0] + 1.8), gold);
    put(pg, ringSeg(0.6, 1.5, 0, 0.5, 90 * DEG, 270 * DEG, 6).rotateY(-Math.PI / 2).translate(face, badge[1] + 1.3, badge[0] + 0.8), gold);
    paddle = merge(padHolder);
    paddle.position.set(...mm(axis));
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
  const dtDir = new V3(...PT.frame.downTubeAtHeadTube).addScaledVector(steerUp, 0.005).normalize();
  const dtUnder = new V3(dtDir.y, -dtDir.x, 0);
  const rDT = TUBE.downTube / 2;
  const onDT = (along1, under, z) => dtDir.clone().multiplyScalar(along1).addScaledVector(dtUnder, under).add(new V3(0, 0, z));
  const headPoint = (x, y, z) => new V3(x, y, z).applyMatrix4(steerRest);
  const dtDown = dtDir.clone().negate();

  const hoseR = ROUTING.hoseDia / 2;
  const cableR = ROUTING.cableDia / 2;
  const sw = PT.swingarm;
  const fl = PT.forkLower;
  // Reference pose of the lines: bars straight, fork fully extended.
  const rel = { frame: new THREE.Matrix4(), steer: steerRest.clone(), swingarm: new THREE.Matrix4(), forkLower: new THREE.Matrix4() };
  rel.forkLower.multiplyMatrices(steerRest, new THREE.Matrix4().makeTranslation(FORK.offset, -FORK.axleToCrownExtended, 0));
  const steerRestInverse = steerRest.clone().invert();
  const node = (body, p, t, n) => ({ body, p, t: t ? t.clone().normalize() : null, n });
  // Free node of a loop, given by where it hangs in the reference pose (head tube coordinates)
  // between two fixed nodes. Its bulge direction turns with the bars by the share `withBars` and
  // stays with the frame for the rest, so the loop swings about half as far as the bars do.
  const loopAt = (prev, x, y, z, next, n, withBars = 0.5) => {
    const from = prev.p.clone().applyMatrix4(rel[prev.body]);
    const chord = next.p.clone().applyMatrix4(rel[next.body]).sub(from);
    const off = headPoint(x, y, z).sub(from);
    const bias = off.dot(chord) / chord.lengthSq();
    off.addScaledVector(chord, -bias);
    const out = off.length();
    off.normalize();
    const toward = [
      { body: 'steer', dir: off.clone().transformDirection(steerRestInverse), weight: withBars },
      { body: 'frame', dir: off, weight: 1 - withBars },
    ];
    return { n, free: { out, bias, toward } };
  };
  // Nothing holds the lines at the lower cup. They sweep round the head tube with a share of the
  // steering angle, so a loop does not fold into a hairpin at full lock.
  const cupSway = {
    body: 'steer', weight: CUP_SWAY, pivot: new V3().setFromMatrixPosition(steerRest), axis: steerUp,
    local: new V3(1, 0, 0), ref: new V3(1, 0, 0).transformDirection(steerRest),
  };
  // The caliper's hose neck points straight out from the axle, so the hose runs in toward it.
  const intoCaliper = (caliper, axle) => new V3(axle[0] - caliper[0], axle[1] - caliper[1], 0);
  // A line zip-tied into the three double guides under the down tube, bowing a little between them.
  const [G1, G2, G3] = ROUTING.downTubeGuides;
  const guided = (standOff, z, nLast) => {
    const under = rDT + standOff;
    return [
      node('frame', onDT(G1, under, z), dtDown, 4),
      node('frame', onDT((G1 + G2) / 2, under + GUIDE_BOW, z), dtDown, 4),
      node('frame', onDT(G2, under, z), dtDown, 4),
      node('frame', onDT((G2 + G3) / 2, under + GUIDE_BOW, z), dtDown, 4),
      node('frame', onDT(G3, under, z), dtDown, nLast),
    ];
  };

  // Rear brake: right lever, inboard under the bar, a loop that hangs ahead of the head tube and
  // comes back past the non-drive side of the lower headset cup, the drive-side slots of the
  // guides, under the shell and the non-drive chainstay.
  const riserDir = new V3(-0.48, 0.87, -0.13);
  const rearStart = node('steer', leverR.hoseAt, leverR.hoseDir, 12);
  const rearFront = node('steer', new V3(...LOOPS.rear.lead), new V3(...LOOPS.rear.leadDir), 18);
  const rearCup = node('frame', headPoint(...LINE_PASS.hose), new V3(-0.64, -0.74, 0.06), 12);
  rearCup.sway = cupSway;
  const rearNodes = [
    rearStart,
    rearFront,
    loopAt(rearFront, ...LOOPS.rear.hang, rearCup, 18),
    rearCup,
    ...guided(ROUTING.hoseStandOff, ROUTING.guideSlotZ, 6),
    node('frame', onDT(0.078, rDT + 0.0037, -0.008), null, 6),
    node('frame', new V3(0.0272, -0.0137, -0.01), new V3(-0.573, -0.795, -0.198), 5),
    // slack under the shell for the swingarm to take up as it turns; the anchors either side are
    // placed so the sweep stays above a 25 mm bend radius through the whole travel
    { n: 5, free: { out: 0.014, bias: 0.5, toward: [{ body: 'frame', dir: new V3(0, -1, 0), weight: 1 }] } },
    node('swingarm', new V3(-0.0273, -0.0342, -0.0322), new V3(-0.929, 0.279, -0.245), 6),
    node('swingarm', new V3(-0.06, -0.0187, -0.0398), null, 5),
    node('swingarm', new V3(-0.1, -0.0172, -0.0478), null, 4),
    // stay under the middle of the chainstay until the pedal boss has swept past with 10 mm to
    // spare, then roll to the outside, climb to the seat stay and go over a 30 mm arc into the caliper
    node('swingarm', new V3(-0.15, -0.0136, -0.0478), null, 4),
    node('swingarm', new V3(-0.186, -0.0126, -0.048), null, 3),
    node('swingarm', new V3(-0.208, -0.0099, -0.056), null, 3),
    node('swingarm', new V3(-0.217, -0.005, -0.0608), null, 3),
    node('swingarm', new V3(-0.226, 0.0022, -0.0632), null, 3),
    node('swingarm', new V3(-0.2365, 0.011, -0.064), riserDir, 6),
    node('swingarm', new V3(-0.2936, 0.1138, -0.0795), riserDir, 4),
    node('swingarm', new V3(-0.3061, 0.1247, -0.077), null, 4),
    node('swingarm', new V3(-0.3224, 0.1273, -0.073), null, 4),
    node('swingarm', new V3(-0.3377, 0.1209, -0.069), intoCaliper(sw.caliper, sw.rearAxle).setZ(0.012), 3),
    node('swingarm', new V3(...sw.caliperPort), intoCaliper(sw.caliper, sw.rearAxle), 0),
  ];

  // Front brake: left lever, inboard under the bar, one long arc ahead of the fork that takes up
  // the fork's travel, round the outside of the non-drive lower leg to the clip on its back, down
  // to the caliper.
  const frontStart = node('steer', leverL.hoseAt, leverL.hoseDir, 12);
  const frontLead = node('steer', new V3(...LOOPS.front.lead), new V3(...LOOPS.front.leadDir), 20);
  const frontLeg = node('forkLower', new V3(0.01, 0.335, -0.094), new V3(-0.45, -0.89, 0), 6);
  const frontNodes = [
    frontStart,
    frontLead,
    loopAt(frontLead, ...LOOPS.front.hang, frontLeg, 22, 1),
    frontLeg,
    node('forkLower', new V3(-0.028, 0.298, -0.092), null, 6),
    node('forkLower', new V3(-0.0411, 0.262, -FORK.stanchionSpacing / 2), new V3(0, -1, 0), 16),
    node('forkLower', new V3(...fl.caliperPort), intoCaliper(fl.caliper, fl.axle), 0),
  ];

  // Dropper cable: trigger, under the bar, a loop ahead of the head tube, past the lower cup just
  // below the hose, the non-drive slots of the guides, round the non-drive flank of the down tube
  // and across to the port on the front of the seat tube.
  const portDirIn = new V3(...PT.frame.dropperPortDir);
  const portMouth = new V3(...PT.frame.dropperPort).addScaledVector(portDirIn, -0.004);
  const cableStart = node('steer', triggerFrame.point(barrelX * 0.001, barrelY * 0.001, TRIGGER.housingFrom * 0.001), triggerFrame.dir(0, 0, -1), 12);
  const cableLead = node('steer', new V3(...LOOPS.cable.lead), new V3(...LOOPS.cable.leadDir), 16);
  const cableCup = node('frame', headPoint(...LINE_PASS.cable), new V3(-0.62, -0.78, -0.03), 12);
  cableCup.sway = cupSway;
  const cableNodes = [
    cableStart,
    cableLead,
    loopAt(cableLead, ...LOOPS.cable.hang, cableCup, 18),
    cableCup,
    ...guided(ROUTING.cableStandOff, -ROUTING.guideSlotZ, 2),
    // straight to 2 mm past the end of the lowest guide, then one even turn round the tube
    node('frame', onDT(G3 - 0.007, rDT + ROUTING.cableStandOff, -ROUTING.guideSlotZ), dtDown, 6),
    node('frame', new V3(0.0916, 0.072, -0.0122), null, 6),
    node('frame', new V3(0.0666, 0.0706, -0.0233), null, 6),
    node('frame', new V3(0.0452, 0.0837, -0.0229), null, 8),
    node('frame', new V3(...PT.frame.dropperCableGap), null, 8),
    node('frame', portMouth, portDirIn, 3),
    node('frame', portMouth.clone().addScaledVector(portDirIn, 0.018), portDirIn, 0),
  ];

  const hoses = [
    { hose: makeHose(rearNodes, hoseR, hoseMat), part: 'brakes', label: 'Rear brake hose', a: 'steer', b: 'swingarm' },
    { hose: makeHose(frontNodes, hoseR, hoseMat), part: 'brakes', label: 'Front brake hose', a: 'steer', b: 'forkLower' },
    { hose: makeHose(cableNodes, cableR, hoseMat), part: 'dropper', label: 'Dropper cable', a: 'steer', b: 'frame' },
  ];
  // Hose vertices are kept in frame coordinates; the holder follows the frame so they only
  // need rewriting when a joint between the anchored bodies moves.
  const hoseRoot = new THREE.Group();
  hoseRoot.matrixAutoUpdate = false;
  world.add(hoseRoot);
  for (const h of hoses) hoseRoot.add(U.tag(h.hose.mesh, h.part, h.label));

  for (const h of hoses) h.hose.setReference(rel);

  // ================================================================= update
  const inv = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  const moved = { steer: false, swingarm: false, forkLower: false };
  let paddleValue = 0;
  let first = true;

  function update(state) {
    if (first) for (const m of noShadow) m.castShadow = false;
    const ease = state.dt > 0 ? 1 - Math.exp(-state.dt * 30) : 1;
    for (const b of blades) {
      b.value += (sat(state.act[b.key] || 0) - b.value) * ease;
      b.obj.rotation.y = -LEVER.maxPull * b.value;
    }
    paddleValue += (sat(state.act.dropperLever || 0) - paddleValue) * ease;
    paddle.rotation.y = TRIGGER.maxPush * paddleValue;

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

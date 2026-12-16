// Geometry helpers shared by the part modules. Everything returns THREE objects
// in metres, positioned in the caller's body-local frame.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const V = (x, y, z) => (Array.isArray(x) ? new THREE.Vector3(x[0], x[1], x[2]) : new THREE.Vector3(x, y, z));
const Y = new THREE.Vector3(0, 1, 0);

// Tag an object with the parts-list id it belongs to (see spec.PARTS) and an
// optional finer label shown in the UI. Picking walks up to the nearest tag.
export function tag(obj, part, label) {
  obj.userData.part = part;
  if (label) obj.userData.label = label;
  return obj;
}

export function shadow(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

// Put a Y-aligned object (centred on its origin) so it spans a -> b.
export function alignBetween(obj, a, b) {
  const va = V(a);
  const vb = V(b);
  const d = vb.clone().sub(va);
  obj.position.copy(va).addScaledVector(d, 0.5);
  obj.quaternion.setFromUnitVectors(Y, d.clone().normalize());
  return obj;
}

// Orient a Y-aligned object placed at `at` so its +Y points along `dir`.
export function aim(obj, at, dir) {
  obj.position.copy(V(at));
  obj.quaternion.setFromUnitVectors(Y, V(dir).normalize());
  return obj;
}

// Straight round tube from a to b; ra/rb are the radii at each end.
export function tube(a, b, ra, rb = ra, material, { radial = 24, capped = true } = {}) {
  const len = V(b).distanceTo(V(a));
  const g = new THREE.CylinderGeometry(rb, ra, len, radial, 1, !capped);
  return alignBetween(new THREE.Mesh(g, material), a, b);
}

// Tube swept along a smooth curve through `points`. `radius` may be a number or
// a function of t in [0, 1].
export function tubePath(points, radius, material, { tubular = 48, radial = 16, closed = false, tension = 0.5 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => V(p)), closed, 'catmullrom', tension);
  return new THREE.Mesh(sweep(curve, radius, tubular, radial, closed), material);
}

// Variable-radius sweep along any THREE.Curve.
export function sweep(curve, radius, tubular = 48, radial = 16, closed = false) {
  const rf = typeof radius === 'function' ? radius : () => radius;
  const frames = curve.computeFrenetFrames(tubular, closed);
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = rf(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = -Math.cos(a);
      const sy = Math.sin(a);
      const nx = cx * N.x + sy * B.x;
      const ny = cx * N.y + sy * B.y;
      const nz = cx * N.z + sy * B.z;
      pos.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
      nor.push(nx, ny, nz);
      uv.push(t, j / radial);
    }
  }
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Solid of revolution about +Y from a profile of [radius, y] pairs.
export function lathe(profile, material, segments = 32) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.Mesh(new THREE.LatheGeometry(pts, segments), material);
}

// Fillet-braze bead: a torus around a tube of radius `tubeRadius` whose axis is
// `axis`, centred at `centre`. `squash` flattens it along the axis.
export function bead(centre, axis, tubeRadius, beadRadius, material, { squash = 1, arc = Math.PI * 2, tubular = 40 } = {}) {
  const g = new THREE.TorusGeometry(tubeRadius, beadRadius, 10, tubular, arc);
  g.rotateX(Math.PI / 2); // torus axis -> +Y
  const mesh = new THREE.Mesh(g, material);
  aim(mesh, centre, axis);
  mesh.scale.set(1, squash, 1);
  return mesh;
}

// "Stack of dimes" brazing run laid along a path on a surface: overlapping
// flattened beads, as one instanced mesh.
export function dimeStack(points, width, material, { spacing = 0.0045, height = 0.35 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => V(p)));
  const len = curve.getLength();
  const n = Math.max(2, Math.round(len / spacing));
  const g = new THREE.SphereGeometry(1, 12, 8);
  const mesh = new THREE.InstancedMesh(g, material, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(width / 2, (width / 2) * height * 2, spacing * 0.75);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    q.setFromUnitVectors(Z, t);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// Flat plate extruded from a 2D outline [[x, y], ...] in the XY plane, centred
// on z = 0 with the given thickness. `holes` is a list of outlines.
export function plate(outline, thickness, material, holes = [], bevel = 0) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 16,
  });
  g.translate(0, 0, -(thickness - 2 * bevel) / 2);
  return new THREE.Mesh(g, material);
}

export function circlePoints(cx, cy, r, n = 24, start = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i / n) * Math.PI * 2;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

// Canvas texture with text or artwork. `draw(ctx, w, h)` paints it.
export function artTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Decal wrapped on a tube from a to b: a partial cylinder just outside the
// tube surface. The texture's U runs a -> b, V runs around the arc. `facing`
// is the direction (in the body frame) the middle of the decal faces.
export function tubeDecal(a, b, radius, texture, { arc = Math.PI * 0.6, facing = [0, 0, 1], lift = 0.0004, flipU = false } = {}) {
  const va = V(a);
  const vb = V(b);
  const axis = vb.clone().sub(va);
  const len = axis.length();
  axis.normalize();
  const f = V(facing).addScaledVector(axis, -V(facing).dot(axis)).normalize();
  const side = new THREE.Vector3().crossVectors(axis, f);
  const segs = 24;
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= 1; i++) {
    for (let j = 0; j <= segs; j++) {
      const ang = (j / segs - 0.5) * arc;
      const n = f.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
      const p = va.clone().addScaledVector(axis, len * i).addScaledVector(n, radius + lift);
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(flipU ? 1 - i : i, j / segs);
    }
  }
  for (let j = 0; j < segs; j++) {
    const p0 = j;
    const p1 = j + 1;
    const p2 = segs + 1 + j;
    const p3 = segs + 2 + j;
    // Wound so the outside is the front face: on a back face the renderer turns the normal inward and the decal is lit from the far side.
    idx.push(p0, p1, p2, p1, p3, p2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    roughness: 0.5,
    metalness: 0.1,
    side: THREE.DoubleSide,
    // Constant depth bias only: a slope-scaled one pulls the far side of the decal through the tube at its silhouette.
    polygonOffset: true,
    polygonOffsetUnits: -4,
    depthWrite: false,
  });
  return new THREE.Mesh(g, mat);
}

// Merge the meshes of a group that share a material into one mesh per material.
// Keeps draw calls down for static assemblies. Tags are lost, so call it on
// groups that share one part id and re-tag the result.
export function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const gi = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(gi.attributes)) if (!['position', 'normal', 'uv'].includes(name)) gi.deleteAttribute(name);
    if (!gi.attributes.uv) gi.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((gi.attributes.position.count) * 2), 2));
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(gi);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) out.add(new THREE.Mesh(mergeGeometries(geos, false), mat));
  return out;
}

export { mergeGeometries };

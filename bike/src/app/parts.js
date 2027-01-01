// Index of the model's meshes by parts-list id, for picking, highlights and framing a part with the camera.

import * as THREE from 'three';
import { identify } from '../model/bike.js';

// Tints: `glow` (emissive) shows on dark parts, `mix` (base colour) on chrome; a selection starts at `flash`.
const TINT = {
  select: { color: 0x1f7bff, glow: 0.14, mix: 0.5, flash: 0.6 },
  hover: { color: 0x1f7bff, glow: 0.07, mix: 0.25 },
};
const FLASH_MS = 700;

export function createParts(bike) {
  const byPart = new Map(); // part id -> meshes
  const infoOf = new Map(); // mesh -> { part, label, body }
  const labelsOf = new Map(); // part id -> Set of finer labels
  const bodyBox = {}; // body -> Box3 in that body's local frame
  const box = new THREE.Box3();
  const mat4 = new THREE.Matrix4();
  const vec = new THREE.Vector3();

  // Local bounds of one mesh; hoses rewrite their vertices every frame and only keep a sphere current.
  function localBounds(mesh, out) {
    if (mesh.isInstancedMesh) {
      mesh.computeBoundingBox();
      return out.copy(mesh.boundingBox);
    }
    const g = mesh.geometry;
    if (infoOf.get(mesh).body) return out.copy(g.boundingBox);
    if (!g.boundingSphere) g.computeBoundingSphere();
    return g.boundingSphere.getBoundingBox(out);
  }

  bike.root.updateMatrixWorld(true);
  bike.root.traverse((o) => {
    if (!o.isMesh) return;
    const id = identify(o);
    infoOf.set(o, id);
    // lets Mesh.raycast reject a miss before it walks the triangles
    if (id.body && !o.isInstancedMesh && !o.geometry.boundingBox) o.geometry.computeBoundingBox();
    if (id.part) {
      if (!byPart.has(id.part)) {
        byPart.set(id.part, []);
        labelsOf.set(id.part, new Set());
      }
      byPart.get(id.part).push(o);
      if (id.label) labelsOf.get(id.part).add(id.label);
    }
    if (id.body) {
      mat4.copy(bike.bodies[id.body].matrixWorld).invert().multiply(o.matrixWorld);
      localBounds(o, box).applyMatrix4(mat4);
      if (!bodyBox[id.body]) bodyBox[id.body] = new THREE.Box3();
      bodyBox[id.body].union(box);
    }
  });

  // Rigid body whose bounds are closest to a world point, for hits on geometry that spans bodies.
  function nearestBody(point) {
    let best = 'frame';
    let bestD = Infinity;
    for (const name in bodyBox) {
      vec.copy(point).applyMatrix4(mat4.copy(bike.bodies[name].matrixWorld).invert());
      const d = bodyBox[name].distanceToPoint(vec);
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
    return best;
  }

  // World-space bounds of every mesh of a part. Returns null for an unknown part.
  function worldBox(part, out = new THREE.Box3()) {
    const meshes = byPart.get(part);
    if (!meshes) return null;
    out.makeEmpty();
    for (const m of meshes) out.union(localBounds(m, box).applyMatrix4(m.matrixWorld));
    return out;
  }

  // The one body that carries a part, or 'frame' when it spans several.
  function bodyOf(part) {
    let body = null;
    for (const m of byPart.get(part) || []) {
      const b = infoOf.get(m).body;
      if (!b || (body && b !== body)) return 'frame';
      body = b;
    }
    return body || 'frame';
  }

  // ---- highlights: swap in tinted clones of the materials, cached per material
  const variants = { select: new Map(), hover: new Map() };
  const plain = new Map(); // mesh -> its own material while a tinted one is on
  let selected = null;
  let hovered = null;

  function tinted(material, level) {
    const cache = variants[level];
    let v = cache.get(material);
    if (!v) {
      const t = TINT[level];
      v = material.clone();
      // clone() leaves shader hooks behind
      for (const hook of ['onBeforeCompile', 'customProgramCacheKey']) {
        if (Object.hasOwn(material, hook)) v[hook] = material[hook];
      }
      // scaled by brightness: mixing a dark paint toward the tint would light it up far more than the glow does
      if (v.color) v.color.lerp(new THREE.Color(t.color), t.mix * Math.min(1, 2.5 * (0.2126 * v.color.r + 0.7152 * v.color.g + 0.0722 * v.color.b)));
      if (v.emissive) {
        v.emissive.setHex(t.color);
        v.emissiveIntensity = t.glow;
        v.emissiveMap = null;
      }
      cache.set(material, v);
    }
    return v;
  }

  function paint(part) {
    const meshes = byPart.get(part);
    if (!meshes) return;
    const level = part === selected ? 'select' : part === hovered ? 'hover' : null;
    for (const mesh of meshes) {
      if (!plain.has(mesh)) {
        if (!level) continue;
        plain.set(mesh, mesh.material);
      }
      const own = plain.get(mesh);
      if (!level) {
        mesh.material = own;
        plain.delete(mesh);
      } else {
        mesh.material = Array.isArray(own) ? own.map((m) => tinted(m, level)) : tinted(own, level);
      }
    }
  }

  let flashEnd = 0;
  let flashing = false;

  function setSelected(part, now = performance.now()) {
    const next = byPart.has(part) ? part : null;
    if (next === selected) return;
    const prev = selected;
    selected = next;
    paint(prev);
    paint(next);
    if (next) {
      flashEnd = now + FLASH_MS;
      flashing = true;
      update(now);
    }
  }

  // Once per frame: fades the selection flash.
  function update(now) {
    if (!flashing) return;
    const t = TINT.select;
    const left = Math.max(0, (flashEnd - now) / FLASH_MS);
    const k = t.glow + (t.flash - t.glow) * left * left;
    for (const v of variants.select.values()) if (v.emissive) v.emissiveIntensity = k;
    if (left === 0) flashing = false;
  }

  function setHovered(part) {
    const next = byPart.has(part) ? part : null;
    if (next === hovered) return;
    const prev = hovered;
    hovered = next;
    paint(prev);
    paint(next);
  }

  return {
    ids: [...byPart.keys()],
    has: (part) => byPart.has(part),
    meshes: (part) => byPart.get(part) || [],
    labels: (part) => [...(labelsOf.get(part) || [])],
    info: (mesh) => infoOf.get(mesh) || identify(mesh),
    nearestBody, worldBox, bodyOf, setSelected, setHovered, update,
    get selected() { return selected; },
    get hovered() { return hovered; },
  };
}

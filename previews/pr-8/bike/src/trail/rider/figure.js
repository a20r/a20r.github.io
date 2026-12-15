// Owner: rider:figure. The rider as one skinned mesh in riding kit: the bones of skeleton.js, the surfaces of shape.js, two materials
// (cloth and skin, then the helmet's shell and the glasses).

import { Bone, BufferAttribute, BufferGeometry, Group, MeshStandardMaterial, Skeleton, SkinnedMesh } from 'three';
import { buildShapeSteps } from './shape.js';

const HIDDEN = 1e-4; // the head bone's scale while the head is hidden: its triangles fold to a point and draw nothing

// The figure in steps, for the trail's pacer: yields between a few ms of building, returns what createFigure returns.
// shadow: whether the mesh casts into the sun's shadow map (desktop); the weaker tiers draw a proxy instead.
export function* figureSteps({ skeleton, tier = 'desktop', shadow = tier === 'desktop' }) {
  const t0 = performance.now();
  const shape = yield* buildShapeSteps({ skeleton, tier });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(shape.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(shape.normal, 3));
  geometry.setAttribute('color', new BufferAttribute(shape.color, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(shape.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(shape.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(shape.index, 1));
  for (const g of shape.groups) geometry.addGroup(g.start, g.count, g.material);
  // the colours are in the vertices, already linear
  const materials = [
    new MeshStandardMaterial({ name: 'riderSoft', vertexColors: true, roughness: 0.86, metalness: 0 }),
    new MeshStandardMaterial({ name: 'riderHard', vertexColors: true, roughness: 0.42, metalness: 0.05 }),
  ];
  const group = new Group();
  group.name = 'rider';
  group.matrixAutoUpdate = false;
  const bones = skeleton.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    bone.position.fromArray(skeleton.rest[b.name].offset);
    return bone;
  });
  for (const b of skeleton.bones) (b.parentIndex < 0 ? group : bones[b.parentIndex]).add(bones[b.index]);
  const mesh = new SkinnedMesh(geometry, materials);
  mesh.name = 'riderBody';
  // the pose moves every vertex: a bounding sphere from the bind pose would cull the rider by mistake
  mesh.frustumCulled = false;
  mesh.castShadow = !!shadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  // bind at the pose the surfaces were made in
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.fromArray(shape.bind, i * 4);
  group.updateMatrixWorld(true);
  const rig = new Skeleton(bones);
  mesh.bind(rig, mesh.matrixWorld);
  for (const bone of bones) bone.quaternion.set(0, 0, 0, 1);
  group.updateMatrixWorld(true);
  const pelvis = bones[skeleton.index.pelvis];
  const head = bones[skeleton.index.head];
  const m = group.matrix.elements;
  let headShown = true;

  // Copies a solved pose (solver.js createPose) into the bones. world: the sim to world matrix (a Matrix4 or 16 numbers, column major)
  // while the rider is on the bike; a rooted pose (a crash) takes its own root matrix. Without either the group keeps its matrix.
  function setPose(out, world = null) {
    const q = out.q;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    pelvis.position.set(out.p[0], out.p[1], out.p[2]);
    const src = out.rooted ? out.root : world ? world.elements || world : null;
    if (src) {
      for (let k = 0; k < 16; k++) m[k] = src[k];
      group.matrixWorldNeedsUpdate = true;
    }
  }

  // Hides the head, helmet and glasses (the eye view) in the same draw calls.
  function showHead(on) {
    headShown = !!on;
    head.scale.setScalar(headShown ? 1 : HIDDEN);
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    geometry.dispose();
    for (const mat of materials) mat.dispose();
    rig.dispose();
  }

  const counts = {
    triangles: shape.counts.triangles,
    vertices: shape.counts.vertices,
    parts: shape.counts.parts,
    materials: materials.length,
    bones: bones.length,
    buildMs: performance.now() - t0,
    shapeMs: shape.counts.ms,
    longestStep: shape.counts.longestStep,
  };
  return {
    group,
    mesh,
    bones,
    skeleton: rig,
    materials,
    setPose,
    showHead,
    get headShown() { return headShown; },
    dispose,
    counts,
  };
}

// The same in one go.
export function createFigure(options) {
  const it = figureSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

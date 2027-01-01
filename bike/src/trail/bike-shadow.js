// Owner: W10. The bike's shadow on the weaker tiers: one low mesh per rigid body, posed from the bodies of the model and drawn in the shadow pass only.
// The rider's shadow on every tier with a sun that casts: the figure's coarse outline, skinned here from its posed bones.

import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { WHEEL, DRIVE, FORK, SHOCK, PT, TUBE, DROPPER } from '../spec.js';

const SIDES = 6; // of a tube
const HOOP = [20, 6]; // segments round a tyre and round its section
const DISC = 12; // sides of a rotor or a chainring

const up = new Vector3(0, 1, 0);
const axis = new Vector3();
const turn = new Quaternion();
const point = new Vector3();

// Collects triangles for one body.
function sink() {
  const position = [];
  const index = [];
  return {
    // a prism of SIDES sides from a to b, radius r; closed: with both ends
    tube(a, b, r, closed = false) {
      const first = position.length / 3;
      axis.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const length = axis.length();
      turn.setFromUnitVectors(up, axis.divideScalar(length || 1));
      for (let end = 0; end < 2; end++) {
        for (let i = 0; i < SIDES; i++) {
          const t = (i / SIDES) * 2 * Math.PI;
          point.set(r * Math.cos(t), end * length, r * Math.sin(t)).applyQuaternion(turn);
          position.push(a[0] + point.x, a[1] + point.y, a[2] + point.z);
        }
      }
      for (let i = 0; i < SIDES; i++) {
        const j = (i + 1) % SIDES;
        index.push(first + i, first + SIDES + i, first + j, first + j, first + SIDES + i, first + SIDES + j);
      }
      if (!closed) return;
      for (let i = 1; i < SIDES - 1; i++) index.push(first, first + i, first + i + 1, first + SIDES, first + SIDES + i + 1, first + SIDES + i);
    },
    // a ring in the plane of a wheel: radius R to the middle of its section of radius r
    hoop(R, r) {
      const first = position.length / 3;
      const [n, m] = HOOP;
      for (let i = 0; i < n; i++) {
        const t = (i / n) * 2 * Math.PI;
        for (let j = 0; j < m; j++) {
          const u = (j / m) * 2 * Math.PI;
          const reach = R + r * Math.cos(u);
          position.push(reach * Math.cos(t), reach * Math.sin(t), r * Math.sin(u));
        }
      }
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < m; j++) {
          const a = first + i * m + j;
          const b = first + ((i + 1) % n) * m + j;
          const c = first + i * m + ((j + 1) % m);
          const d = first + ((i + 1) % n) * m + ((j + 1) % m);
          index.push(a, b, c, c, b, d);
        }
      }
    },
    // a flat disc across the axle at z, seen from both sides by the depth pass
    disc(R, z) {
      const first = position.length / 3;
      position.push(0, 0, z);
      for (let i = 0; i < DISC; i++) position.push(R * Math.cos((i / DISC) * 2 * Math.PI), R * Math.sin((i / DISC) * 2 * Math.PI), z);
      for (let i = 0; i < DISC; i++) index.push(first, first + 1 + i, first + 1 + ((i + 1) % DISC));
    },
    // a box of the given size about its centre, turned by `angle` about Z and then moved to `at`
    box(size, at, angle = 0) {
      const first = position.length / 3;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let k = 0; k < 8; k++) {
        const x = (k & 1 ? 0.5 : -0.5) * size[0];
        const y = (k & 2 ? 0.5 : -0.5) * size[1];
        const z = (k & 4 ? 0.5 : -0.5) * size[2];
        position.push(at[0] + x * c - y * s, at[1] + x * s + y * c, at[2] + z);
      }
      for (const [a, b, d, e] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) index.push(first + a, first + b, first + d, first + a, first + d, first + e);
    },
    geometry() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
      geometry.setIndex(new BufferAttribute(Uint16Array.from(index), 1));
      return geometry;
    },
  };
}

const mirror = (p, side) => [p[0], p[1], side * Math.abs(p[2])];
const add = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];

// What each body casts, in its own coordinates (spec.js): the tubes, tyres and plates that make the outline; spokes, cables, chain and bolts are left out.
const BODIES = {
  frame(g) {
    const f = PT.frame;
    g.tube(f.seatAxisFoot, f.seatTubeTop, TUBE.seatTube / 2);
    g.tube(f.topTubeAtSeatTube, f.topTubeAtHeadTube, TUBE.topTube / 2);
    g.tube(f.bb, f.downTubeAtHeadTube, TUBE.downTube / 2);
    g.tube(f.headTubeBottom, f.headTubeTop, TUBE.headTubeOD / 2, true);
    g.tube(SHOCK.frameMount, SHOCK.swingarmEye, 0.02);
    g.tube([0, 0, -DRIVE.bbShellWidth / 2], [0, 0, DRIVE.bbShellWidth / 2], TUBE.pivotRingOD / 2, true);
  },
  swingarm(g) {
    const a = PT.swingarm;
    for (const side of [-1, 1]) {
      const foot = [0, 0, side * a.uprightZ];
      const top = [SHOCK.swingarmEye[0], SHOCK.swingarmEye[1], side * a.uprightTopZ];
      const dropout = [a.rearAxle[0], a.rearAxle[1], side * a.dropoutZ];
      g.tube(foot, top, TUBE.upright / 2);
      g.tube(top, dropout, TUBE.seatStay / 2 + 0.002);
      g.tube(foot, dropout, TUBE.chainStayFront / 2);
    }
  },
  rearWheel(g) {
    const w = WHEEL.rear;
    g.hoop(w.tyreRadius - w.tyreSection / 2, w.tyreSection / 2);
    g.disc(w.rotorDia / 2, w.rotorZ);
    g.tube([0, 0, -w.hubWidth / 2], [0, 0, w.hubWidth / 2], 0.022);
  },
  frontWheel(g) {
    const w = WHEEL.front;
    g.hoop(w.tyreRadius - w.tyreSection / 2, w.tyreSection / 2);
    g.disc(w.rotorDia / 2, w.rotorZ);
    g.tube([0, 0, -w.hubWidth / 2], [0, 0, w.hubWidth / 2], 0.022);
  },
  steer(g) {
    const s = PT.steer;
    g.tube([0, -0.03, 0], add(s.stemClamp, 0, 0.02, 0), TUBE.steerer / 2 + 0.004);
    g.tube(s.stemClamp, s.barClamp, 0.02);
    g.tube(mirror(s.barLowerBend, -1), mirror(s.barLowerBend, 1), TUBE.barClamp / 2);
    g.tube(mirror(s.stanchionTop, -1), mirror(s.stanchionTop, 1), 0.024);
    for (const side of [-1, 1]) {
      g.tube(mirror(s.barLowerBend, side), mirror(s.barUpperBend, side), TUBE.bar / 2);
      g.tube(mirror(s.barUpperBend, side), mirror(s.gripCentre, side), TUBE.bar / 2);
      g.tube(mirror(s.gripCentre, side), mirror(s.barEnd, side), 0.016, true);
      const top = mirror(s.stanchionTop, side);
      g.tube(top, add(top, 0, -0.34, 0), FORK.stanchionDia / 2);
    }
  },
  forkLower(g) {
    for (const side of [-1, 1]) g.tube([-0.012, -0.02, (side * FORK.stanchionSpacing) / 2], [-0.012, 0.28, (side * FORK.stanchionSpacing) / 2], 0.024, true);
    g.tube([0.02, 0.27, -FORK.stanchionSpacing / 2], [0.02, 0.27, FORK.stanchionSpacing / 2], 0.014);
  },
  crank(g) {
    const c = PT.crank;
    g.tube([0, 0, c.pedalR[2] - 0.012], c.pedalR, 0.013);
    g.tube([0, 0, c.pedalL[2] + 0.012], c.pedalL, 0.013);
    g.disc((DRIVE.chainringTeeth * DRIVE.chainPitch) / (2 * Math.PI), DRIVE.chainline);
  },
  pedalR(g) {
    const p = DRIVE.pedal;
    g.box([p.bodyLength, p.bodyThickness, p.bodyWidth], [0, 0, p.qFactor]);
  },
  pedalL(g) {
    const p = DRIVE.pedal;
    g.box([p.bodyLength, p.bodyThickness, p.bodyWidth], [0, 0, -p.qFactor]);
  },
  saddle(g) {
    const s = PT.saddle;
    g.tube([0, -0.2, 0], s.railClamp, DROPPER.postDia / 2);
    // level, its nose clampToNose ahead of the clamp and its top `stack` above the rails
    const c = Math.cos(s.levelAngle);
    const n = Math.sin(s.levelAngle);
    const x = s.clampToNose - s.saddleLength / 2;
    const y = s.stack - 0.015;
    g.box([s.saddleLength, 0.03, s.saddleWidth * 0.8], [s.railClamp[0] + x * c - y * n, s.railClamp[1] + x * n + y * c, 0], s.levelAngle);
  },
};

// bike: the model, { root, bodies }. The group is to stand at the root of the scene; it is hidden, and show(true) is for the length of the shadow pass.
export function createBikeShadow({ bike }) {
  const group = new Group();
  group.name = 'trail-bike-shadow';
  group.visible = false;
  // never drawn in the picture: the shadow pass brings its own depth material
  const material = new MeshBasicMaterial({ color: 0x000000 });
  const pairs = [];
  let triangles = 0;
  for (const name in BODIES) {
    const body = bike && bike.bodies ? bike.bodies[name] : null;
    if (!body) continue;
    const made = sink();
    BODIES[name](made);
    const mesh = new Mesh(made.geometry(), material);
    mesh.name = `trail-bike-shadow-${name}`;
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    // posed every frame: bounds in its own space would have to be turned for the light each time, and all of it lies in the light's box
    mesh.frustumCulled = false;
    triangles += mesh.geometry.index.count / 3;
    pairs.push([mesh, body]);
    group.add(mesh);
  }

  return {
    group,
    get calls() { return pairs.length; },
    get triangles() { return triangles; },
    // Takes the pose of every body as the model was last posed.
    update() {
      // the group stands at the origin of the scene, so a body's place in the world is its mesh's own
      for (let i = 0; i < pairs.length; i++) {
        const mesh = pairs[i][0];
        mesh.matrix.copy(pairs[i][1].matrixWorld);
        mesh.matrixWorld.copy(mesh.matrix);
      }
    },
    show(on) {
      group.visible = !!on;
    },
    // Hands the renderer its buffers back; they are sent again when the proxy next casts.
    release() {
      for (const [mesh] of pairs) mesh.geometry.dispose();
      material.dispose();
    },
    dispose() {
      for (const [mesh] of pairs) mesh.geometry.dispose();
      material.dispose();
      pairs.length = 0;
      group.clear();
    },
  };
}

// The rider in the shadow pass: one mesh of the outline (shape.js at its 'shadow' level, made in the same bind pose as the figure),
// skinned on the CPU from the bones the renderer has just posed, so the pass draws it with the depth program every plain caster shares.
// outline: { position, skinIndex, skinWeight, index }; skeleton: the figure's Skeleton, whose boneMatrices take bind space to world.
// name: of the group, and with -body of its mesh; Fiona's outline casts by the same means under her own.
export function createRiderShadow({ outline, skeleton, name = 'trail-rider-shadow' }) {
  const group = new Group();
  group.name = name;
  group.visible = false;
  const material = new MeshBasicMaterial({ color: 0x000000 });
  const bind = outline.position;
  const si = outline.skinIndex;
  const sw = outline.skinWeight;
  const n = bind.length / 3;
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(n * 3), 3);
  position.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setIndex(new BufferAttribute(outline.index, 1));
  const mesh = new Mesh(geometry, material);
  mesh.name = `${name}-body`;
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false;
  // its vertices are in the world already and move every frame
  mesh.frustumCulled = false;
  group.add(mesh);
  const out = position.array;

  return {
    group,
    calls: 1,
    triangles: outline.index.length / 3,
    // Poses the outline from the bone matrices of this frame: the renderer has updated them before its shadow pass.
    update() {
      const B = skeleton.boneMatrices;
      for (let v = 0, a = 0, w4 = 0; v < n; v++, a += 3, w4 += 4) {
        const x = bind[a], y = bind[a + 1], z = bind[a + 2];
        let ox = 0, oy = 0, oz = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw[w4 + k];
          if (w === 0) continue;
          const o = si[w4 + k] * 16;
          ox += w * (B[o] * x + B[o + 4] * y + B[o + 8] * z + B[o + 12]);
          oy += w * (B[o + 1] * x + B[o + 5] * y + B[o + 9] * z + B[o + 13]);
          oz += w * (B[o + 2] * x + B[o + 6] * y + B[o + 10] * z + B[o + 14]);
        }
        out[a] = ox;
        out[a + 1] = oy;
        out[a + 2] = oz;
      }
      position.needsUpdate = true;
    },
    show(on) {
      group.visible = !!on;
    },
    // Hands the renderer its buffers back; they are sent again when the outline next casts.
    release() {
      geometry.dispose();
      material.dispose();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      group.clear();
    },
  };
}

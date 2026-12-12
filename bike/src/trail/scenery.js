// Owner: W3 until W10 assembles the drawing layers. The plain look of the first checkpoint: the ground in flat colours, a pale sky and the light, as a list of layers.

import {
  ACESFilmicToneMapping, BackSide, BufferAttribute, BufferGeometry, Color, Fog, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3,
} from 'three';
import { FEATURES } from './course-data.js';
import { buildGroundChunk, bumpFrames, planks, CHUNKS, WEIGHTS, PLANKS } from './ground-data.js';
import { pushOut } from './scatter.js';

const HORIZON = 0xe8e3d8; // the sky at eye level, and the haze the far ground fades into
const ZENITH = 0xb4cbe0;
const SKY_RADIUS = 350; // m, inside the far plane
const SKY_TOP = 0.55; // share of the way up the dome where the sky reaches its zenith colour
// one flat colour per weight of the ground data; windrow lies over the others
const GROUND = { litter: 0x8c8272, loam: 0x5f564e, leafDust: 0x6c635a, moss: 0x848270, rock: 0x86837d, needleDuff: 0x7f7466, grass: 0x8f8e74, windrow: 0x968a72 };
// the lights are set for the bike; under them a hillside burns out, so the ground takes this share of them
const SHADE = 0.48;
const WINDROW_SHARE = 0.5;
const BUMPS = [0x4a3f35, 0x85827c, 0x5a4a3a, 0x85827c, 0x5e5248]; // by kind: root, rock, log, sill, ripple
const ROCK_KIND = 1;
const PLANK = 0xa39479;
const BUMP_CELLS = 8; // quads along a bump
const STRIP = [[-0.2, 0], [-0.08, 1], [0, 1], [0.08, 1], [0.2, 0]]; // a root or log across the tread: m past the tread edge (0 is the centre), share of the height
const MAX_SKEW = 0.6; // rad a root lies off square
const CAMERA_CLEAR = 0.25; // m a camera keeps from a trunk or a boulder

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

function geometryOf(position, color, index) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
  geometry.setAttribute('color', new BufferAttribute(Float32Array.from(color), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// The ground chunks of the ground data in vertex colours, the bumps of the course as low mounds and the planks of the bridge.
function plainGround({ course }) {
  const group = new Group();
  group.name = 'trail-ground';
  // lit by the sun and the sky only: the studio's room is no light for a hillside, and the plain shading is cheap where the ground fills the screen
  const material = new MeshLambertMaterial({ vertexColors: true, color: new Color(SHADE, SHADE, SHADE) });
  // a bump ends in the ground; drawn a little nearer it does not flicker there
  const raised = new MeshLambertMaterial({ vertexColors: true, color: new Color(SHADE, SHADE, SHADE), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const palette = WEIGHTS.map((name) => new Color(GROUND[name] || GROUND.litter));
  const over = WEIGHTS.indexOf('windrow');
  const spot = [0, 0, 0];
  let triangles = 0;

  function add(geometry, mat) {
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    triangles += geometry.index.count / 3;
  }

  function chunk(k) {
    const data = buildGroundChunk(course, k);
    const count = data.position.length / 3;
    const nw = data.weight.length / count;
    const color = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let sum = 0;
      for (let j = 0; j < nw; j++) {
        if (j === over) continue;
        const w = data.weight[v * nw + j];
        const c = palette[j] || palette[0];
        r += w * c.r;
        g += w * c.g;
        b += w * c.b;
        sum += w;
      }
      const k1 = sum > 0 ? 1 / sum : 0;
      const top = over >= 0 && over < nw ? WINDROW_SHARE * data.weight[v * nw + over] : 0;
      color[v * 3] = r * k1 + (palette[over >= 0 ? over : 0].r - r * k1) * top;
      color[v * 3 + 1] = g * k1 + (palette[over >= 0 ? over : 0].g - g * k1) * top;
      color[v * 3 + 2] = b * k1 + (palette[over >= 0 ? over : 0].b - b * k1) * top;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(data.position, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normal, 3));
    geometry.setAttribute('color', new BufferAttribute(color, 3));
    geometry.setIndex(new BufferAttribute(data.index, 1));
    add(geometry, material);
  }

  // Each bump of the course as a mound on the ground: on the wheel line its top is the profile the tyres roll over.
  function bumps() {
    const frames = bumpFrames(course);
    const position = [];
    const color = [];
    const index = [];
    const tint = new Color();
    for (let o = 0; o < frames.length; o += 7) {
      const c = frames[o];
      const hw = frames[o + 1];
      const h = frames[o + 2];
      const round = frames[o + 4] === ROCK_KIND;
      const tread = course.tables.halfWidth[clamp(Math.round((c - course.sMin) / course.ds), 0, course.n - 1)];
      const lie = round ? 0 : Math.tan(clamp(frames[o + 3], -MAX_SKEW, MAX_SKEW));
      const across = round ? BUMP_CELLS : STRIP.length - 1;
      const first = position.length / 3;
      tint.set(BUMPS[frames[o + 4]] || BUMPS[0]);
      for (let i = 0; i <= BUMP_CELLS; i++) {
        const u = hw * ((2 * i) / BUMP_CELLS - 1);
        for (let j = 0; j <= across; j++) {
          const d = round ? hw * ((2 * j) / across - 1) : Math.sign(STRIP[j][0]) * tread + STRIP[j][0];
          const reach = round ? Math.min(Math.hypot(u, d) / hw, 1) : Math.abs(u) / hw;
          const lift = 0.5 * h * (1 + Math.cos(Math.PI * reach)) * (round ? 1 : STRIP[j][1]);
          course.toWorld(c + u + d * lie, d, spot);
          position.push(spot[0], course.groundY(spot[0], spot[2]) + lift, spot[2]);
          color.push(tint.r, tint.g, tint.b);
        }
      }
      for (let i = 0; i < BUMP_CELLS; i++) {
        for (let j = 0; j < across; j++) {
          const a = first + i * (across + 1) + j;
          const b = a + across + 1;
          index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    if (index.length) add(geometryOf(position, color, index), raised);
  }

  // Every plank as a box: a top of its own, so it is lit flat, and a skirt.
  function deck() {
    const list = planks(course);
    const bridges = FEATURES.filter((f) => f.kind === 'bridge');
    const position = [];
    const color = [];
    const index = [];
    const tint = new Color(PLANK);
    for (let o = 0; o < list.length; o += 4) {
      const bridge = bridges.find((f) => list[o] >= f.s0 && list[o] <= f.s1);
      const half = bridge ? bridge.width / 2 : 0.45;
      const first = position.length / 3;
      // corners counter-clockwise seen from above, as the top, then the top and the bottom of the skirt
      const corners = [[list[o], -half, list[o + 2]], [list[o], half, list[o + 2]], [list[o + 1], half, list[o + 3]], [list[o + 1], -half, list[o + 3]]];
      for (const drop of [0, 0, PLANKS.thick]) {
        for (const [s, d, y] of corners) {
          course.toWorld(s, d, spot);
          position.push(spot[0], y - drop, spot[2]);
          color.push(tint.r, tint.g, tint.b);
        }
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      for (let i = 0; i < 4; i++) {
        const t = first + 4 + i;
        const n = first + 4 + ((i + 1) % 4);
        index.push(t, t + 4, n + 4, t, n + 4, n);
      }
    }
    if (index.length) add(geometryOf(position, color, index), raised);
  }

  return {
    group,
    prepare: function* () {
      for (let k = 0; k < CHUNKS; k++) {
        chunk(k);
        yield (k + 1) / (CHUNKS + 1);
      }
      bumps();
      deck();
      yield 1;
    },
    update(dtScene, pose, camera) {},
    apply(state) {},
    counts: () => ({ calls: group.children.length, triangles }),
    dispose() {
      for (const mesh of group.children) mesh.geometry.dispose();
      material.dispose();
      raised.dispose();
      group.clear();
      triangles = 0;
    },
  };
}

// A dome around the camera: the horizon colour up to eye level, the zenith colour overhead.
function plainSky() {
  const group = new Group();
  group.name = 'trail-sky';
  const geometry = new SphereGeometry(SKY_RADIUS, 24, 16);
  const at = geometry.attributes.position;
  const color = new Float32Array(at.count * 3);
  const horizon = new Color(HORIZON);
  const zenith = new Color(ZENITH);
  const c = new Color();
  for (let i = 0; i < at.count; i++) {
    const t = clamp(at.getY(i) / SKY_RADIUS / SKY_TOP, 0, 1);
    c.copy(horizon).lerp(zenith, t * t * (3 - 2 * t)).toArray(color, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  // neither fog nor tone mapping: the horizon has to be the colour of the haze exactly
  const material = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, toneMapped: false, depthWrite: false });
  const dome = new Mesh(geometry, material);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  group.add(dome);
  return {
    group,
    prepare: function* () {},
    update(dtScene, pose, camera) {
      dome.position.copy(camera.position);
    },
    apply(state) {},
    counts: () => ({ calls: 1, triangles: geometry.index.count / 3 }),
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createScenery({ renderer, scene, camera, course, scatter, tier }) {
  const group = new Group();
  group.name = 'trail';
  const env = { renderer, course, scatter, tier };
  const spot = [0, 0, 0];
  const layers = [plainSky(env), plainGround(env)];
  for (const layer of layers) group.add(layer.group);
  // the same kind of fog and the same tone mapping as the studio, so the bike keeps its compiled shaders
  const look = {
    background: new Color(HORIZON),
    fog: new Fog(HORIZON, 25, 330),
    environment: null, // null keeps the studio environment
    sun: { color: new Color(0xfff1dc), intensity: 2.8, direction: new Vector3(0.720, 0.342, 0.604).normalize() },
    hemi: { sky: new Color(0xe4ebf2), ground: new Color(0x8a7d6c), intensity: 0.9 },
    fill: { intensity: 0.35 },
    shadow: { half: 3.5, distance: 30, near: 1, far: 60, bias: -0.0004, normalBias: 0.02, radius: 1 },
    toneMapping: ACESFilmicToneMapping,
    exposure: 1,
    near: 0.05,
    far: 400,
  };

  return {
    group,
    // the fog, light, environment, sky and tone mapping values the scene installs on entry
    look,
    // Builds everything in slices; a yielded number is the progress from 0 to 1.
    prepare: function* () {
      for (let i = 0; i < layers.length; i++) {
        for (const progress of layers[i].prepare()) yield (i + clamp(+progress || 0, 0, 1)) / layers.length;
      }
    },
    update(dtScene, pose, view) {
      for (const layer of layers) layer.update(dtScene, pose, view);
    },
    // state: the settings of the ladder in tiers.js
    apply(state) {
      for (const layer of layers) layer.apply(state);
    },
    groundHeight: (x, z) => course.groundY(x, z),
    // Moves a camera position out of trunks and boulders, in place.
    pushOut(v) {
      spot[0] = v.x;
      spot[2] = v.z;
      pushOut(scatter, spot, CAMERA_CLEAR);
      v.x = spot[0];
      v.z = spot[2];
      return v;
    },
    // The plain look hooks nothing onto the materials of the bike.
    attach(material) {},
    detach(material) {},
    counts() {
      const sum = { calls: 0, triangles: 0, trees: 0 };
      for (const layer of layers) {
        const n = layer.counts();
        sum.calls += n.calls;
        sum.triangles += n.triangles;
      }
      return sum;
    },
    dispose() {
      for (const layer of layers) layer.dispose();
    },
  };
}

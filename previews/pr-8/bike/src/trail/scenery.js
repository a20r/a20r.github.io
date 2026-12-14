// Owner: W10. The scenery: the look of the trail and its drawing layers behind one interface, with the plain look of the first checkpoint standing in for what is missing.

import {
  ACESFilmicToneMapping, BackSide, BufferAttribute, BufferGeometry, Color, Fog, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3, Vector4,
} from 'three';
import { FEATURES } from './course-data.js';
import { buildGroundChunk, bumpFrames, planks, groundRows, CHUNKS, WEIGHTS, PLANKS } from './ground-data.js';
import { pushOut } from './scatter.js';
import { TIERS } from './tiers.js';

// the drawing layers, in the order they are built
export const LAYER_NAMES = ['ground', 'features', 'trees', 'cover', 'props', 'particles'];
const FACTORIES = { ground: 'createGround', features: 'createFeatures', trees: 'createTrees', cover: 'createCover', props: 'createProps', particles: 'createParticles' };

// Each drawing module is asked for by itself: one that does not load costs its layer, or the look, and the trail still opens.
const lost = (file) => (error) => {
  console.error(`trail scenery: ${file} did not load`, error);
  return null;
};
const [texturesJs, atmosphereJs, foliageJs, ...layersJs] = await Promise.all([
  import('./textures.js').catch(lost('textures.js')),
  import('./atmosphere.js').catch(lost('atmosphere.js')),
  import('./foliage.js').catch(lost('foliage.js')),
  import('./ground.js').catch(lost('ground.js')),
  import('./features.js').catch(lost('features.js')),
  import('./trees.js').catch(lost('trees.js')),
  import('./cover.js').catch(lost('cover.js')),
  import('./props.js').catch(lost('props.js')),
  import('./particles.js').catch(lost('particles.js')),
]);

const HORIZON = 0xe8e3d8; // the sky of the plain look at eye level, and the haze its far ground fades into
const ZENITH = 0xb4cbe0;
const SKY_RADIUS = 350; // m, inside the far plane
const SKY_TOP = 0.55; // share of the way up the dome where the sky reaches its zenith colour
// The stand-in ground under the plain look: one flat colour per weight of the ground data, windrow over the others.
// shade: the lights of the plain look are set for the bike, and under them a hillside burns out, so the ground takes this share of them.
// bumps by kind: root, rock, log, sill, ripple.
const PLAIN = {
  ground: { litter: 0x8c8272, loam: 0x5f564e, leafDust: 0x6c635a, moss: 0x848270, rock: 0x86837d, needleDuff: 0x7f7466, grass: 0x8f8e74, windrow: 0x968a72 },
  shade: 0.48,
  bumps: [0x4a3f35, 0x85827c, 0x5a4a3a, 0x85827c, 0x5e5248],
  plank: 0xa39479,
};
// and under the trail's light: about the mean colours of the textures the real ground lays there
const LIT = {
  ground: { litter: 0x7c5836, loam: 0x5f4832, leafDust: 0x8c7c5c, moss: 0x4e5e36, rock: 0x818482, needleDuff: 0x8a6a52, grass: 0x4e6834, windrow: 0xa68a5a },
  shade: 1,
  bumps: [0x513f2c, 0x818482, 0x534331, 0x818482, 0x5f4832],
  plank: 0xb6a586,
};
const WINDROW_SHARE = 0.5;
const ROCK_KIND = 1;
const BUMP_CELLS = 8; // quads along a bump
const STRIP = [[-0.2, 0], [-0.08, 1], [0, 1], [0.08, 1], [0.2, 0]]; // a root or log across the tread: m past the tread edge (0 is the centre), share of the height
const MAX_SKEW = 0.6; // rad a root lies off square
const CAMERA_CLEAR = 0.25; // m a camera keeps from a trunk or a boulder
const LATE_MS = 3; // ms a frame of the ride gives to a stand-in that is needed after the build
// shares of the progress line: the textures end here, their upload here, the atmosphere here, the layers here; the stand-ins take the rest
const SHARES = { textures: 0.3, upload: 0.35, atmosphere: 0.45, layers: 0.95 };

// A tyre material's vertices that lie below the ground under its wheel go onto it, as the casing flattens under load; the hub and the rest keep their place.
// Per wheel, rear then front: the hub with how far the tyre reaches from it (0 leaves the tyre round), a point of the ground and its normal, all in world space.
const PROJECT = '#include <project_vertex>';
const TYRE_PARS = 'uniform vec4 trailTyreHub[ 2 ];\nuniform vec3 trailTyreAt[ 2 ];\nuniform vec3 trailTyreUp[ 2 ];\n';
const TYRE_PRESS = `
for ( int i = 0; i < 2; i ++ ) {
	if ( trailTyreHub[ i ].w > 0.0 ) {
		vec3 up = normalize( mat3( viewMatrix ) * trailTyreUp[ i ] );
		float below = dot( up, mvPosition.xyz - ( viewMatrix * vec4( trailTyreAt[ i ], 1.0 ) ).xyz );
		if ( below < 0.0 && distance( mvPosition.xyz, ( viewMatrix * vec4( trailTyreHub[ i ].xyz, 1.0 ) ).xyz ) < trailTyreHub[ i ].w ) mvPosition.xyz -= up * below;
	}
}
gl_Position = projectionMatrix * mvPosition;`;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

function geometryOf(position, color, index) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
  geometry.setAttribute('color', new BufferAttribute(Float32Array.from(color), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function meshOf(geometry, material) {
  geometry.computeBoundingSphere();
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function disposeMeshes(group, materials) {
  for (const mesh of group.children) mesh.geometry.dispose();
  for (const material of materials) material.dispose();
  group.clear();
}

// The stand-in for the ground layer: the chunks of the ground data in vertex colours. style: PLAIN or LIT; hook(material) gives a material the light of the look.
function standInGround({ course }, style, hook) {
  const group = new Group();
  group.name = 'trail-ground-plain';
  // lit by the sun and the sky only: the plain shading is cheap where the ground fills the screen
  const material = new MeshLambertMaterial({ vertexColors: true, color: new Color(style.shade, style.shade, style.shade) });
  hook(material);
  const palette = WEIGHTS.map((name) => new Color(style.ground[name] || style.ground.litter));
  const over = WEIGHTS.indexOf('windrow');
  let triangles = 0;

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
    group.add(meshOf(geometry, material));
    triangles += data.index.length / 3;
  }

  return {
    group,
    prepare: function* () {
      for (let k = 0; k < CHUNKS; k++) {
        chunk(k);
        yield (k + 1) / CHUNKS;
      }
    },
    update(dtScene, pose, camera) {},
    apply(state) {},
    counts: () => ({ calls: group.children.length, triangles }),
    dispose() {
      disposeMeshes(group, [material]);
      triangles = 0;
    },
  };
}

// The stand-in for the features layer: the bumps of the course as low mounds and the planks of the bridge as boxes.
function standInFeatures({ course }, style, hook) {
  const group = new Group();
  group.name = 'trail-features-plain';
  // a bump ends in the ground; drawn a little nearer it does not flicker there
  const material = new MeshLambertMaterial({ vertexColors: true, color: new Color(style.shade, style.shade, style.shade), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  hook(material);
  const spot = [0, 0, 0];
  let triangles = 0;

  function add(position, color, index) {
    if (!index.length) return;
    group.add(meshOf(geometryOf(position, color, index), material));
    triangles += index.length / 3;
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
      tint.set(style.bumps[frames[o + 4]] || style.bumps[0]);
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
    add(position, color, index);
  }

  // Every plank as a box: a top of its own, so it is lit flat, and a skirt.
  function deck() {
    const list = planks(course);
    const bridges = FEATURES.filter((f) => f.kind === 'bridge');
    const position = [];
    const color = [];
    const index = [];
    const tint = new Color(style.plank);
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
    add(position, color, index);
  }

  return {
    group,
    prepare: function* () {
      bumps();
      yield 0.5;
      deck();
      yield 1;
    },
    update(dtScene, pose, camera) {},
    apply(state) {},
    counts: () => ({ calls: group.children.length, triangles }),
    dispose() {
      disposeMeshes(group, [material]);
      triangles = 0;
    },
  };
}

// The sky of the plain look, a dome around the camera: the horizon colour up to eye level, the zenith colour overhead.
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

// layers: the names of the layers to build, or null for all of them. plain: the plain look of the first checkpoint, whatever has loaded.
export function createScenery({ renderer, scene, camera, course, scatter, tier, layers: only = null, plain = false }) {
  const group = new Group();
  group.name = 'trail';
  const preset = TIERS[tier] || TIERS.desktop;
  // what every drawing layer is handed: { renderer, course, scatter, tier, textures, atmosphere, foliage }
  const env = { renderer, course, scatter, tier };
  const spot = [0, 0, 0];
  const entries = []; // the look and the layers that are built and alive: { name, layer }
  const dropped = new Set(); // names of layers that failed
  // ms of building: all of it, the longest single step with the stage it belongs to, and the sum per stage
  const timings = { total: 0, longest: [0, ''], stages: {} };
  let settings = null; // the ladder state last applied
  let reached = 0; // progress of the build so far
  let built = false;
  let shelved = false; // the renderer has its memory back and the scenery waits to be sent again
  // the ground each drawn tyre is pressed against, written by the scene every frame: see TYRE_PARS
  const tyres = {
    trailTyreHub: { value: [new Vector4(), new Vector4()] },
    trailTyreAt: { value: [new Vector3(), new Vector3()] },
    trailTyreUp: { value: [new Vector3(0, 1, 0), new Vector3(0, 1, 0)] },
  };
  const pressTyre = (shader) => {
    if (!shader.vertexShader.includes(PROJECT)) return;
    Object.assign(shader.uniforms, tyres);
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${TYRE_PARS}void main() {`).replace(PROJECT, `${PROJECT}\n${TYRE_PRESS}`);
  };

  // the look: the textures and the atmosphere over them; without them, or when asked, the plain look
  let textures = null;
  let atmosphere = null;
  let foliage = null;
  if (!plain && texturesJs && atmosphereJs) {
    try {
      textures = texturesJs.createTextures({ size: preset.textureSize, seed: course.seed, lazy: true });
      env.textures = textures;
      atmosphere = atmosphereJs.createAtmosphere(env);
      env.atmosphere = atmosphere;
    } catch (error) {
      console.error('trail scenery: the look could not be made, the plain look stands in', error);
      if (textures) textures.dispose();
      textures = null;
      atmosphere = null;
      delete env.textures;
    }
  }
  const real = !!atmosphere;
  const wants = (name) => !real || !only || only.includes(name);
  const style = real ? LIT : PLAIN;
  const hook = real ? (material) => atmosphere.attach(material) : () => {};
  // the plain look keeps the studio's kind of fog and its tone mapping, so the bike keeps its compiled shaders
  const look = real ? atmosphere.look : {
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

  function add(name, layer) {
    const entry = { name, layer };
    entries.push(entry);
    group.add(layer.group);
    return entry;
  }
  add(real ? 'atmosphere' : 'sky', real ? atmosphere : plainSky());

  // the plain ground and the plain bumps and planks, each shown while the layer it stands in for has nothing to show
  const standIns = [
    { name: 'ground', make: () => standInGround(env, style, hook), layer: null, pending: null },
    { name: 'features', make: () => standInFeatures(env, style, hook), layer: null, pending: null },
  ];

  function layerOf(name) {
    for (const entry of entries) if (entry.name === name) return entry.layer;
    return null;
  }
  // a placeholder gives an empty group; a layer counts once it has put something into its own
  const filled = (name) => {
    const layer = layerOf(name);
    return !!layer && layer.group.children.length > 0;
  };

  // A layer that throws is told of once and left out; the ride goes on without it.
  function drop(entry, doing, error) {
    console.error(`trail scenery: the ${entry.name} layer failed while ${doing} and is left out`, error);
    const i = entries.indexOf(entry);
    if (i >= 0) entries.splice(i, 1);
    dropped.add(entry.name);
    // the look stays installed with its last values: the sky, the fog and the environment are still in use
    if (entry.layer === atmosphere) return;
    group.remove(entry.layer.group);
    try {
      entry.layer.dispose();
    } catch {
      // it is out of the picture either way
    }
  }

  function note(stage, ms) {
    timings.total += ms;
    timings.stages[stage] = (timings.stages[stage] || 0) + ms;
    if (ms > timings.longest[0]) timings.longest = [ms, stage];
  }

  // Runs one building generator to its end as the share of the progress line from `from` to `to`, timing every step.
  function* run(stage, from, to, steps) {
    for (;;) {
      const t0 = clock();
      const step = steps.next();
      note(stage, clock() - t0);
      if (step.done) break;
      reached = Math.max(reached, from + (to - from) * clamp(+step.value || 0, 0, 1));
      yield reached;
    }
    reached = Math.max(reached, to);
    yield reached;
  }

  function* build() {
    if (built) return;
    if (real) {
      try {
        // first, because every material of the layers samples them
        yield* run('textures', 0, SHARES.textures, textures.prepare());
        if (renderer && textures.upload) yield* run('upload', SHARES.textures, SHARES.upload, textures.upload(renderer));
      } catch (error) {
        console.error('trail scenery: the textures could not be drawn', error);
      }
      try {
        yield* run('atmosphere', SHARES.upload, SHARES.atmosphere, atmosphere.prepare());
      } catch (error) {
        drop(entries.find((entry) => entry.layer === atmosphere), 'being built', error);
      }
      if (foliageJs) {
        try {
          const t0 = clock();
          foliage = foliageJs.createFoliage(env);
          env.foliage = foliage;
          note('foliage', clock() - t0);
        } catch (error) {
          console.error('trail scenery: the foliage could not be made', error);
        }
      }
      const names = LAYER_NAMES.filter(wants);
      // the rows of the drawn ground are laid out once for the whole course: a step of their own, or the ground's first chunk runs past a slice
      if (names.includes('ground')) {
        const t0 = clock();
        groundRows(course);
        note('ground', clock() - t0);
        yield reached;
      }
      const share = (SHARES.layers - SHARES.atmosphere) / Math.max(names.length, 1);
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const module = layersJs[LAYER_NAMES.indexOf(name)];
        if (!module) {
          // told of when the file did not load
          dropped.add(name);
          continue;
        }
        let entry = null;
        try {
          const t0 = clock();
          entry = add(name, module[FACTORIES[name]](env));
          note(name, clock() - t0);
          // the making of a layer and its first step are a step each
          yield reached;
          yield* run(name, SHARES.atmosphere + share * i, SHARES.atmosphere + share * (i + 1), entry.layer.prepare());
          if (settings) entry.layer.apply(settings);
        } catch (error) {
          if (entry) drop(entry, 'being built', error);
          else {
            console.error(`trail scenery: the ${name} layer could not be made and is left out`, error);
            dropped.add(name);
          }
        }
      }
    }
    const from = real ? SHARES.layers : 0;
    for (let i = 0; i < standIns.length; i++) {
      const standIn = standIns[i];
      if (!wants(standIn.name) || filled(standIn.name)) continue;
      standIn.layer = standIn.make();
      group.add(standIn.layer.group);
      yield* run(`plain ${standIn.name}`, from + ((1 - from) * i) / standIns.length, from + ((1 - from) * (i + 1)) / standIns.length, standIn.layer.prepare());
    }
    built = true;
    yield 1;
  }

  // A stand-in goes when its layer has something to show; one that is needed after the build is made a little each frame.
  function tend() {
    for (const standIn of standIns) {
      const has = filled(standIn.name);
      if (has && standIn.layer) {
        group.remove(standIn.layer.group);
        standIn.layer.dispose();
        standIn.layer = null;
        standIn.pending = null;
      } else if (!has && !standIn.layer && wants(standIn.name)) {
        standIn.layer = standIn.make();
        standIn.pending = standIn.layer.prepare();
        group.add(standIn.layer.group);
      }
      if (!standIn.pending) continue;
      const t0 = clock();
      while (clock() - t0 < LATE_MS) {
        if (standIn.pending.next().done) {
          standIn.pending = null;
          break;
        }
      }
    }
  }

  return {
    group,
    // the fog, light, environment, sky and tone mapping values the scene installs on entry
    look,
    // true when the plain look stands in for the look of the trail
    plain: !real,
    // what the layers are handed, for tools
    env,
    timings,
    // Builds everything in slices; a yielded number is the progress from 0 to 1.
    prepare: build,
    update(dtScene, pose, view) {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        try {
          entry.layer.update(dtScene, pose, view);
        } catch (error) {
          drop(entry, 'updating', error);
          i--;
        }
      }
      if (built) tend();
    },
    // state: the settings of the ladder in tiers.js
    apply(state) {
      settings = state;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        try {
          entry.layer.apply(state);
        } catch (error) {
          drop(entry, 'taking its settings', error);
          i--;
        }
      }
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
    // A material of the bike takes the canopy shade, the haze and the least sun the bike keeps; the plain look hooks nothing.
    // options.tyre: the material is a tyre's, and is pressed flat on the ground under its wheel (tyres)
    tyres,
    attach(material, options = {}) {
      if (!real) return;
      const tyre = !!options.tyre;
      atmosphere.attach(material, { minSun: atmosphereJs.BIKE_MIN_SUN });
      const hook = material.onBeforeCompile;
      const info = hook && hook.trail;
      if (!info || hook.guarded) return;
      // the parts module hands a material's hooks to its tinted copies, and a copy made here may first be drawn in the studio:
      // while the scenery is out of the scene the hooks give what the material had before
      const key = material.customProgramCacheKey;
      const guard = function (shader, r) {
        (group.parent ? hook : info.compile).call(this, shader, r);
        if (tyre && group.parent) pressTyre(shader);
      };
      guard.trail = info;
      guard.guarded = true;
      material.onBeforeCompile = guard;
      material.customProgramCacheKey = function () {
        if (group.parent) return tyre ? `${key.call(this)}|trail-tyre` : key.call(this);
        return info.hadKey ? info.key.call(this) : info.compile.toString();
      };
    },
    detach(material) {
      if (real) atmosphere.detach(material);
    },
    // Puts the shadow light on the sun's line through `centre`.
    aim(light, centre) {
      if (real) {
        atmosphere.aim(light, centre);
        return;
      }
      light.target.position.copy(centre);
      light.position.copy(centre).addScaledVector(look.sun.direction, look.shadow.distance);
    },
    // per layer name: 'real' with something to show, 'plain' while the stand-in shows, 'empty' for a placeholder, 'dropped' after a failure, 'off' when not asked for
    get layers() {
      const out = {};
      for (const name of LAYER_NAMES) {
        const standIn = standIns.find((s) => s.name === name);
        if (!wants(name) || (!real && !standIn)) out[name] = 'off';
        else if (filled(name)) out[name] = 'real';
        else if (standIn && standIn.layer) out[name] = 'plain';
        else if (dropped.has(name)) out[name] = 'dropped';
        else out[name] = layerOf(name) ? 'empty' : 'off';
      }
      return out;
    },
    // the groups that make up the picture, by name, for counting them one by one
    parts() {
      const out = entries.map((entry) => ({ name: entry.name, group: entry.layer.group }));
      for (const standIn of standIns) if (standIn.layer) out.push({ name: standIn.name, group: standIn.layer.group });
      return out;
    },
    // true while something is still being built during the ride; a layer says so with a `busy` member of its own
    get busy() {
      for (const standIn of standIns) if (standIn.pending) return true;
      for (const entry of entries) if (entry.layer.busy === true) return true;
      return false;
    },
    // what the layers say they draw: the sum, the trees, and each by name
    counts() {
      const sum = { calls: 0, triangles: 0, trees: 0, layers: {} };
      const tally = (name, n) => {
        const calls = +n.calls || 0;
        const triangles = +n.triangles || 0;
        sum.calls += calls;
        sum.triangles += triangles;
        const row = sum.layers[name] || (sum.layers[name] = { calls: 0, triangles: 0 });
        row.calls += calls;
        row.triangles += triangles;
        if (name === 'trees') sum.trees = +n.trees || 0;
      };
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        try {
          tally(entry.name, entry.layer.counts());
        } catch (error) {
          drop(entry, 'counting', error);
          i--;
        }
      }
      for (const standIn of standIns) if (standIn.layer) tally(standIn.name, standIn.layer.counts());
      return sum;
    },
    // true between release() and restore()
    get shelved() { return shelved; },
    // Hands the renderer its memory back while the scene is away. Geometries and textures stay with the page and are sent again when next drawn;
    // the environment map exists on the GPU only, so restore() makes it again.
    release() {
      if (shelved || !renderer) return;
      shelved = true;
      const seen = new Set();
      const free = (item) => {
        if (!item || seen.has(item)) return;
        seen.add(item);
        item.dispose();
      };
      const texturesIn = (value) => {
        if (!value) return;
        if (value.isTexture) {
          // what a render target holds cannot be sent again
          if (!value.isRenderTargetTexture) free(value);
        } else if (Array.isArray(value)) for (const v of value) texturesIn(v);
      };
      group.traverse((o) => {
        if (o.geometry) free(o.geometry);
        // the instance buffers
        if (o.isInstancedMesh) free(o);
        if (!o.material) return;
        for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const key in material) texturesIn(material[key]);
          if (material.uniforms) for (const key in material.uniforms) texturesIn(material.uniforms[key] && material.uniforms[key].value);
        }
      });
      if (textures) textures.dispose();
      // its own dispose leaves the atmosphere whole but for the environment map
      if (real && entries.some((entry) => entry.layer === atmosphere)) atmosphere.dispose();
    },
    // After release(): makes again what could not be kept and sends the textures one a step, so the first frame does not send them all. Yields its progress from 0 to 1.
    * restore() {
      if (!shelved) return;
      shelved = false;
      if (!real) return;
      const entry = entries.find((e) => e.layer === atmosphere);
      if (entry) {
        try {
          for (const done of atmosphere.prepare()) yield 0.6 * clamp(+done || 0, 0, 1);
        } catch (error) {
          drop(entry, 'being made again', error);
        }
      }
      if (textures.upload) {
        try {
          for (const done of textures.upload(renderer)) yield 0.6 + 0.4 * clamp(+done || 0, 0, 1);
        } catch (error) {
          console.error('trail scenery: the textures could not be sent again', error);
        }
      }
      yield 1;
    },
    dispose() {
      for (const entry of entries.splice(0)) {
        try {
          entry.layer.dispose();
        } catch {
          // nothing more to do for it
        }
      }
      for (const standIn of standIns) {
        if (standIn.layer) standIn.layer.dispose();
        standIn.layer = null;
        standIn.pending = null;
      }
      if (foliage) foliage.dispose();
      if (textures) textures.dispose();
      group.clear();
      built = false;
    },
  };
}

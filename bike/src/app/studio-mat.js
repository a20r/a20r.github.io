// Owner: studio dog. The mat Fiona runs on in the studio: a thin sheet of flecked rubber whose surface goes back under her by what her course does each frame,
// along and across, so a planted paw and the fleck beside it move as one. The mat itself stays where it is.

import { DataTexture, ExtrudeGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, Shape, SRGBColorSpace, UnsignedByteType } from 'three';

const SHEET = [1.3, 0.7]; // m along and across for a dog of size 1: a gallop at full stretch and a turn of her body stay on it
export const THICK = 0.006; // m, how far it lifts her off the floor
const RIM = 0.018; // m of plain edge round the sheet that moves
const CORNER = 0.05; // m
const TILE = 0.8; // m of surface in one tile: longer than twice what a gallop moves in a 30 Hz frame, so the one line across it is never seen to go forward
const PIXELS = 512;
const LINE = 0.007; // m, the line across
const FLECKS = 1500; // in a tile
const BASE = [43, 39, 52], PALE = [[108, 100, 128], [150, 142, 170], [84, 76, 104], [190, 184, 204]]; // sRGB
const SHUTTER = 0.55; // share of a frame its surface is smeared over, as a camera would have it: sharp flecks 120 mm apart from frame to frame would flicker
const TAPS = 16; // looks at the surface along that smear: at a gallop closer together than the line is wide
const SETTLE = 0.12; // s the smear takes to follow, so uneven frames do not make it blink

// The rubber: flecks strewn from a seed, over every edge of the tile, and one pale line across it.
function surface() {
  const n = PIXELS, px = n / TILE;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = BASE[0];
    data[i * 4 + 1] = BASE[1];
    data[i * 4 + 2] = BASE[2];
    data[i * 4 + 3] = 255;
  }
  let seed = 20117;
  const random = () => {
    seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x297a2d39 | 0;
    return ((seed ^ (seed >>> 12)) >>> 0) / 4294967296;
  };
  const paint = (x, y, c, a) => {
    const o = ((((y % n) + n) % n) * n + (((x % n) + n) % n)) * 4;
    for (let i = 0; i < 3; i++) data[o + i] += (c[i] - data[o + i]) * a;
  };
  for (let f = 0; f < FLECKS; f++) {
    const x = random() * n, y = random() * n, turn = random() * Math.PI, r = random();
    const long = (0.0016 + 0.0042 * r * r) * px, wide = long * (0.45 + 0.5 * random()), c = PALE[Math.floor(random() * PALE.length)];
    const ct = Math.cos(turn), st = Math.sin(turn), far = Math.ceil(long + 1);
    for (let j = -far; j <= far; j++) {
      for (let i = -far; i <= far; i++) {
        const u = (i * ct + j * st) / long, v = (j * ct - i * st) / wide;
        const a = (1 - Math.sqrt(u * u + v * v)) * wide + 0.5;
        if (a > 0) paint(Math.floor(x) + i, Math.floor(y) + j, c, Math.min(a, 1) * 0.85);
      }
    }
  }
  const half = 0.5 * LINE * px;
  for (let i = -Math.ceil(half + 1); i <= Math.ceil(half + 1); i++) {
    const a = Math.min(Math.max(half - Math.abs(i) + 0.5, 0), 1) * 0.8;
    if (a > 0) for (let y = 0; y < n; y++) paint(i, y, PALE[3], a);
  }
  const map = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.repeat.set(1 / TILE, 1 / TILE);
  map.needsUpdate = true;
  return map;
}

// A sheet with round corners and a small bevel, lying on y = 0; its top has metres for texture coordinates.
function sheet(length, width, height, corner) {
  const x = length / 2, y = width / 2, bevel = height * 0.4;
  const s = new Shape();
  s.moveTo(-x + corner, -y);
  s.lineTo(x - corner, -y);
  s.absarc(x - corner, -y + corner, corner, -Math.PI / 2, 0);
  s.lineTo(x, y - corner);
  s.absarc(x - corner, y - corner, corner, 0, Math.PI / 2);
  s.lineTo(-x + corner, y);
  s.absarc(-x + corner, y - corner, corner, Math.PI / 2, Math.PI);
  s.lineTo(-x, -y + corner);
  s.absarc(-x + corner, -y + corner, corner, Math.PI, 1.5 * Math.PI);
  const geometry = new ExtrudeGeometry(s, { depth: height - bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 6 });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

// at: its middle on the studio's floor, [x, z]; size: m of the studio in one metre of hers (trail/dog/size.js): a larger dog has a larger mat.
export function createStudioMat({ at = [0, 0], size = 1 } = {}) {
  const map = surface();
  const smear = { value: map.offset.clone().set(0, 0) }; // in texture coordinates
  const rubber = new MeshStandardMaterial({ map, roughness: 0.92, metalness: 0 });
  rubber.onBeforeCompile = (shader) => {
    shader.uniforms.smear = smear;
    shader.fragmentShader = `uniform vec2 smear;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
      vec4 seen = vec4( 0.0 );
      for ( int i = 0; i < ${TAPS}; i ++ ) seen += texture2D( map, vMapUv + smear * ( ( float( i ) + 0.5 ) / ${TAPS}.0 - 0.5 ) );
      diffuseColor *= seen / ${TAPS}.0;`);
  };
  rubber.customProgramCacheKey = () => 'studio-mat';
  const edge = new MeshStandardMaterial({ color: 0x211d29, roughness: 0.85, metalness: 0 });
  const group = new Group();
  group.name = 'studio-mat';
  const long = SHEET[0] * size, wide = SHEET[1] * size;
  const rim = new Mesh(sheet(long, wide, THICK * 0.8, CORNER), edge);
  const top = new Mesh(sheet(long - 2 * RIM, wide - 2 * RIM, THICK, CORNER - RIM), rubber);
  for (const mesh of [rim, top]) {
    mesh.receiveShadow = true;
    mesh.position.set(at[0], 0, at[1]);
    group.add(mesh);
  }
  // m its surface has gone, within a tile, and m a frame it goes now, evened out
  const mem = new Float64Array(4);

  return {
    group, map, smear: smear.value,
    triangles: (rim.geometry.attributes.position.count + top.geometry.attributes.position.count) / 3,
    // One frame: m its surface goes along the studio's X and Z in it; dt: s of the page's own time.
    update(x, z, dt) {
      mem[0] += x;
      mem[1] += z;
      mem[0] -= TILE * Math.floor(mem[0] / TILE);
      mem[1] -= TILE * Math.floor(mem[1] / TILE);
      const ease = dt > 0 ? 1 - Math.exp(-dt / SETTLE) : 1;
      mem[2] += (x - mem[2]) * ease;
      mem[3] += (z - mem[3]) * ease;
      // the sheet was turned to lie down: its second coordinate runs against Z
      map.offset.x = -mem[0] / TILE;
      map.offset.y = mem[1] / TILE;
      smear.value.x = (mem[2] * SHUTTER) / TILE;
      smear.value.y = (-mem[3] * SHUTTER) / TILE;
    },
    // The context went: its buffers, programs and texture are sent again when it is next drawn.
    release() {
      map.dispose();
      for (const mesh of [rim, top]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}

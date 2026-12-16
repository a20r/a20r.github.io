// Ground mesh: one period of the track profile extruded along z, as instances that leapfrog along with the bike.

import * as THREE from 'three';

// Faint paint per feature so the track reads from a distance.
const TINT = {
  rollers: [0.96, 0.88, 0.74],
  kerb: [0.8, 0.85, 0.93],
  rocks: [0.78, 0.73, 0.67],
  table: [0.98, 0.82, 0.62],
  washboard: [0.9, 0.83, 0.72],
};
const PLAIN = [1, 1, 1];
const SMOOTH_COS = Math.cos((40 * Math.PI) / 180);
const TOLERANCE = 0.0004; // m, how far the drawn profile may stray from the one the tyres feel

// One tile per metre: metre lines, fainter quarter lines.
function gridTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#d6d9dc';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(40, 44, 52, 0.07)';
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 1; i < 4; i++) {
    const p = (i * size) / 4;
    g.moveTo(p, 0);
    g.lineTo(p, size);
    g.moveTo(0, p);
    g.lineTo(size, p);
  }
  g.stroke();
  g.strokeStyle = 'rgba(40, 44, 52, 0.2)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// Interleaved [x, y, ...] over one period, from the exact polyline when offered so kerb and drop faces stay sharp.
function profileOf(terrain) {
  if (typeof terrain.profile === 'function') return terrain.profile(0, terrain.period);
  const n = Math.round(terrain.period / 0.005) + 1;
  const ys = terrain.sample(0, terrain.period, n);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    out[i * 2] = (terrain.period * i) / (n - 1);
    out[i * 2 + 1] = ys[i];
  }
  return out;
}

// Douglas-Peucker: the physics profile has a chord every few mm, which drawn as is makes slow screen-wide slivers.
function simplify(pts, tolerance) {
  const n = pts.length / 2;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop();
    const a = stack.pop();
    const ax = pts[a * 2];
    const ay = pts[a * 2 + 1];
    const dx = pts[b * 2] - ax;
    const dy = pts[b * 2 + 1] - ay;
    const len = Math.hypot(dx, dy) || 1;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i * 2] - ax) * dy - (pts[i * 2 + 1] - ay) * dx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push(a, at, at, b);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return Float64Array.from(out);
}

export function createTerrainView(terrain, { halfWidth = 100, tiles = 5 } = {}) {
  const period = terrain.period;
  const prof = simplify(profileOf(terrain), TOLERANCE);
  const nseg = prof.length / 2 - 1;

  // unit normal of every segment, pointing out of the ground
  const snx = new Float32Array(nseg);
  const sny = new Float32Array(nseg);
  for (let i = 0; i < nseg; i++) {
    const dx = prof[i * 2 + 2] - prof[i * 2];
    const dy = prof[i * 2 + 3] - prof[i * 2 + 1];
    const len = Math.hypot(dx, dy) || 1;
    snx[i] = -dy / len;
    sny[i] = dx / len;
  }
  const tintAt = (x) => {
    for (const f of terrain.features || []) if (x >= f.x0 && x <= f.x1) return TINT[f.type] || PLAIN;
    return PLAIN;
  };

  const pos = new Float32Array(nseg * 12);
  const nor = new Float32Array(nseg * 12);
  const col = new Float32Array(nseg * 12);
  const uv = new Float32Array(nseg * 8);
  const idx = new Uint32Array(nseg * 6);
  for (let i = 0; i < nseg; i++) {
    const tint = tintAt((prof[i * 2] + prof[i * 2 + 2]) / 2);
    const shade = sny[i] < 0.3 ? 0.72 : 1;
    for (let e = 0; e < 2; e++) {
      // Share the normal with the neighbour across a gentle bend, keep creases sharp.
      const j = e === 0 ? (i + nseg - 1) % nseg : (i + 1) % nseg;
      let nx = snx[i];
      let ny = sny[i];
      if (snx[i] * snx[j] + sny[i] * sny[j] > SMOOTH_COS) {
        nx += snx[j];
        ny += sny[j];
        const l = Math.hypot(nx, ny);
        nx /= l;
        ny /= l;
      }
      const x = prof[(i + e) * 2];
      const y = prof[(i + e) * 2 + 1];
      for (let s = 0; s < 2; s++) {
        const v = i * 4 + e * 2 + s;
        const z = s === 0 ? -halfWidth : halfWidth;
        pos[v * 3] = x;
        pos[v * 3 + 1] = y;
        pos[v * 3 + 2] = z;
        nor[v * 3] = nx;
        nor[v * 3 + 1] = ny;
        col[v * 3] = tint[0] * shade;
        col[v * 3 + 1] = tint[1] * shade;
        col[v * 3 + 2] = tint[2] * shade;
        uv[v * 2] = x;
        uv[v * 2 + 1] = z;
      }
    }
    const a = i * 4;
    idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  // a mid grey: light enough for the dark bike to stand out, dark enough for its shadow to show
  const mat = new THREE.MeshStandardMaterial({ map: gridTexture(), color: 0x999b9e, vertexColors: true, roughness: 0.95, metalness: 0 });

  const mesh = new THREE.InstancedMesh(geo, mat, tiles);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  // the instances straddle the bike, so the mesh is always in view
  mesh.frustumCulled = false;

  const m = new THREE.Matrix4();
  let tile = NaN;
  let lane = NaN;
  // Centre the instances on the period the bike is in; z moves in whole metres so the grid stays put.
  function update(x, z) {
    const k = Math.floor(x / period);
    const zs = Math.round(z);
    if (k === tile && zs === lane) return;
    tile = k;
    lane = zs;
    const first = k - Math.floor(tiles / 2);
    for (let i = 0; i < tiles; i++) {
      m.makeTranslation((first + i) * period, 0, zs);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);

  return { mesh, update, triangles: nseg * 2 * tiles };
}

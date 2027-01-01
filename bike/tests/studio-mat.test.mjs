// The mat Fiona runs on in the studio: its surface goes back under her as one with the paws that stand on it, at every pace, and they stay on it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createSkeleton, createPose, pointsFor, poseWorld } from '../src/trail/dog/skeleton.js';
import { createGait } from '../src/trail/dog/gait.js';
import { createPace } from '../src/app/studio-pace.js';

// the mat imports three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; return n(s, c); }`)}`);
const { Box3, Vector3 } = await import('three');
const { createStudioMat, THICK } = await import('../src/app/studio-mat.js');

const SPOT = [0.65, 0.78];
const LENS = { x: 3.1, y: 1.9, z: 3.7 };
const SLIP = 0.002; // m a planted paw may move against the fleck beside it from one frame to the next

const skeleton = createSkeleton();
const points = pointsFor(skeleton.dims);
const mm = (m) => `${(m * 1000).toFixed(2)} mm`;

const turned = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};

test('studio mat: a planted paw and the fleck beside it move as one at a walk, a trot and a gallop, on even frames and uneven ones', (t) => {
  const mat = createStudioMat({ at: SPOT });
  mat.group.updateMatrixWorld(true);
  // the sheet that moves carries the texture; how its coordinates lie on the floor is read off its own corners
  const top = mat.group.children.find((mesh) => mesh.material.map === mat.map), box = new Box3().setFromObject(top);
  assert.ok(Math.abs(box.max.y - THICK) < 1e-6 && new Box3().setFromObject(mat.group).min.y <= 0, 'it lies on the floor, as thick as she is lifted');
  const at = top.geometry.attributes.position, uv = top.geometry.attributes.uv, up = top.geometry.attributes.normal;
  let a = -1, b = -1;
  for (let i = 0; i < at.count; i++) {
    if (up.getY(i) < 0.99) continue;
    if (a < 0 || at.getX(i) + at.getZ(i) < at.getX(a) + at.getZ(a)) a = i;
    if (b < 0 || at.getX(i) + at.getZ(i) > at.getX(b) + at.getZ(b)) b = i;
  }
  const perX = ((uv.getX(b) - uv.getX(a)) / (at.getX(b) - at.getX(a))) * mat.map.repeat.x;
  const perZ = ((uv.getY(b) - uv.getY(a)) / (at.getZ(b) - at.getZ(a))) * mat.map.repeat.y;
  const tile = 1 / Math.abs(perX);
  const pace = createPace({ seed: 7, at: SPOT });
  const gait = createGait({ skeleton, surface: pace.follow.surface, course: pace.course, seed: 7 });
  const pose = createPose(skeleton);
  const FRAMES = [1 / 60, 1 / 60, 1 / 30, 1 / 120, 1 / 60, 1 / 25];
  for (const name of ['walk', 'trot', 'gallop']) {
    pace.set(name);
    let worst = 0, off = 0, seen = 0;
    const last = [null, null, null, null];
    for (let i = 0; i < 60 * 24; i++) {
      const dt = FRAMES[i < 60 * 14 ? 0 : i % FRAMES.length];
      const u = mat.map.offset.x, v = mat.map.offset.y;
      pace.update(dt, gait, pose, LENS);
      mat.update(pace.beltX, pace.beltZ, dt);
      // where a fleck of the surface has gone: by the shortest way round the tile
      const du = mat.map.offset.x - u, dv = mat.map.offset.y - v;
      const fx = -(du - Math.round(du)) / perX, fz = -(dv - Math.round(dv)) / perZ;
      assert.ok(Math.abs(pace.beltX) < tile / 2, 'no frame moves it by half a tile, or it would seem to go the other way');
      const pw = poseWorld(skeleton, pose), m = pace.world;
      ['frontPadL', 'frontPadR', 'hindPadL', 'hindPadR'].forEach((pad, k) => {
        const pt = points[pad], o = turned(pw.wq[skeleton.index[pt.bone]], pt.p), p = pw.wp[skeleton.index[pt.bone]].map((x, c) => x + o[c]);
        const here = gait.feet[k * 4 + 3] === 1 ? new Vector3(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], 0, m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) : null;
        if (here && i > 60 * 4) {
          off = Math.max(off, box.min.x - here.x, here.x - box.max.x, box.min.z - here.z, here.z - box.max.z);
          if (last[k]) {
            worst = Math.max(worst, Math.hypot(here.x - last[k].x - fx, here.z - last[k].z - fz));
            seen++;
          }
        }
        last[k] = here;
      });
    }
    assert.ok(seen > 200, `${name}: ${seen} frames with a planted paw`);
    assert.ok(worst < SLIP, `${name}: a planted paw moves ${mm(worst)} against the mat in a frame`);
    assert.ok(!(off > 0), `${name}: a paw stands ${mm(off)} off the mat`);
    t.diagnostic(`${name}: ${mm(worst)} against the mat in a frame at the most, over ${seen}`);
  }
  mat.release();
});

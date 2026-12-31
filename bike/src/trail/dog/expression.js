// Owner: fiona strands. What lives in her face: the eyes of eyes.js and the nose, the lips, the teeth and the tongue of face.js, hung on the bone of her
// head in the frame of the head's file, and told every frame what the pose does with them.

import { Matrix4, Vector3 } from 'three';
import { createEyes } from './eyes.js';
import { createFace, readFace } from './face.js';
import { createGaze } from './gaze.js';
import { restWorld } from './skeleton.js';
import { HEAD, bySize, headMatrix, mergeSteps } from './strand-head.js';
import { STRANDS } from './strands.js';

const CALM = 0.12; // how content she looks where a pose does not say
const TONGUE = [0.31, 0.09]; // rad the jaw hangs before the tongue passes the teeth, and from there until all of it is out
const SQUINT = 0.6; // of a squint shows as contentment
const RAISED = 0.6; // of that contentment a raised brow takes away: the lids open with it
const BROW = 0.36; // of the light a canopy lets through sideways the brow and the lids leave this much to the eyeball

const share = (x) => Math.min(1, Math.max(0, x));

// file, meta: the head's (strand-head.js); strands: createStrands, whose lids then turn with those of the eyes. A file without eyes or without a
// nose gives her none. In steps, since each of the two takes a while to make.
export function* expressionSteps({ file, meta, figure, strands, seed = 1 }) {
  const { skeleton } = figure.source;
  const eyes = meta && meta.eyes ? createEyes(meta.eyes) : null;
  yield 0.4;
  const read = file.extra ? readFace(file.extra) : null;
  const face = read ? createFace(read.parts) : null;
  yield 0.7;
  const head = figure.bones[skeleton.index.head];
  if (face) {
    yield* mergeSteps(face.mesh.geometry, HEAD.merged.face, ['faceKind', 1, 1]);
    bySize(face.mesh, head);
  }
  if (eyes) for (const { mesh, rim } of eyes.eyes) {
    // both balls are one geometry
    if (!mesh.geometry.userData.sets) yield* mergeSteps(mesh.geometry, HEAD.merged.eye);
    yield* mergeSteps(rim.geometry, HEAD.merged.lid);
    bySize(mesh, head);
    bySize(rim, head, HEAD.tiny);
  }
  yield 1;
  // under trees they keep the share of the least sun that the hair round them keeps, or they would glow in it
  if (face) face.material.userData.shaded = STRANDS.shaded;
  if (eyes) for (const material of eyes.materials) material.userData.shaded = STRANDS.shaded * (material.name === 'dogEye' ? BROW : 1);
  const group = eyes ? eyes.group : face ? face.mesh : null;
  if (eyes && face) group.add(face.mesh);
  if (eyes) strands.uniforms.uLids.value = eyes.shut;
  if (group) {
    const joint = restWorld(skeleton).head;
    group.matrixAutoUpdate = false;
    group.matrix.fromArray(headMatrix(meta));
    for (let k = 0; k < 3; k++) group.matrix.elements[12 + k] -= joint[k];
    head.add(group);
  }

  // what the eyes are told, and the way from the scene to their frame
  const gaze = createGaze(seed);
  const told = { gaze: null, near: 0, blink: [0, 0], soft: CALM, pupil: null, light: new Vector3(0.6, 0.7, 0.4).normalize(), camera: new Vector3(15, 3, 0), jaw: 0 };
  const point = new Vector3();
  const aim = new Float64Array(3);
  const mouth = { jaw: 0, tongue: { out: 0, aside: 0, up: 0 } };
  const back = new Matrix4();
  const tongue = skeleton.index.tongue * 4;
  const blade = skeleton.index.tongue2 * 4;

  // out: a pose of skeleton.js; open: rad the jaw hangs in it; h: s since the last one; look: the point in the scene she looks at, if she looks at
  // one, and what it is (gaze.js)
  function pose(out, open, h = 0, look = null, what = null) {
    if (face) {
      // no farther out than the teeth let it, and with the breath of the pose
      mouth.jaw = open;
      mouth.tongue.out = Math.min(share((open - TONGUE[0]) / TONGUE[1]), out.tongue ? share(out.tongue[0]) : 1);
      mouth.tongue.aside = 2 * (out.q[tongue + 1] + out.q[blade + 1]);
      mouth.tongue.up = 2 * out.q[tongue + 2];
      face.update(mouth);
    }
    if (!eyes) return;
    const mood = out.face;
    // her eyes blink by themselves (gaze.js) once they look at something
    told.blink[0] = told.blink[1] = mood ? share(look ? mood[4] : mood[0]) : 0;
    told.soft = mood ? share(Math.max(mood[3], SQUINT * mood[1])) : CALM;
    told.jaw = open;
    group.updateWorldMatrix(true, false);
    back.copy(group.matrixWorld).invert();
    if (look) {
      point.set(look[0], look[1], look[2]).applyMatrix4(back).toArray(aim);
      const eye = gaze.step(h, aim, what, group.matrixWorld.elements);
      told.gaze = eye.gaze;
      told.near = eye.near;
      told.pupil = eye.pupil;
      for (let k = 0; k < 2; k++) told.blink[k] = Math.max(told.blink[k], eye.blink[k]);
      strands.uniforms.uBrow.value[1].w = eye.brow;
      told.soft *= 1 - RAISED * eye.brow;
    }
    // the lens and the sun of the last frame drawn: neither gets far in one
    if (strands.sun.lengthSq() > 0) {
      told.camera.copy(strands.eye).applyMatrix4(back);
      told.light.copy(strands.sun).transformDirection(back);
    }
    eyes.update(told);
  }

  function release() {
    if (eyes) eyes.release();
    if (face) face.release();
  }

  let calls = 0;
  if (group) group.traverse((o) => { if (o.isMesh) calls++; });
  return {
    group, eyes, face, gaze, calls, pose, release,
    materials: [...(eyes ? eyes.materials : []), ...(face ? [face.material] : [])],
    dispose() {
      release();
      if (group && group.parent) group.parent.remove(group);
    },
  };
}

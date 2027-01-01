// Owner: fiona strands. What lives in her face: the eyes of eyes.js and the nose, the lips, the teeth and the tongue of face.js, hung on the bone of her
// head in the frame of the head's file, and told every frame what the pose does with them.

import { Matrix4, Vector3 } from 'three';
import { createEyes } from './eyes.js';
import { createFace, readFace } from './face.js';
import { createGaze } from './gaze.js';
import { restWorld } from './skeleton.js';
import { HEAD, bySize, headMatrix, mergeSteps } from './strand-head.js';
import { STRANDS } from './strands.js';

const CALM = 0.23; // how content she looks at the least: at rest the upper lids lie on the iris, for wide open eyes stare
// she pants with narrow soft eyes: rad the jaw hangs where that begins and where it is all there, how content she looks then, and s it takes her to
// get there and to come back. The jaw goes up and down with every breath, and the lids must not. brow: the inner ends of her brows stand so much higher
// then, against a raised brow: glad and not stern
const PANT = { jaw: [0.08, 0.34], soft: 0.80, in: 0.45, out: 0.3, brow: 1.0 };
const TONGUE = [0.20, 0.13]; // rad the jaw hangs before the tongue passes the teeth, and from there until all of it is out: as soon as she pants it fills her mouth
// shutting takes time: rad a second the jaw rises at the most while the tongue is still on its way in, and after that. Else tongue and mouth were gone in two frames
const SHUTS = [0.55, 1.5];
const DRAWS = 4.5; // and so much of its way in the tongue goes in a second at the most
const RAISED = 0.5; // of that contentment a raised brow takes away: the lids open with it
const REST = 0.8; // of its way up the inner end of her brow keeps at rest: lower, the dark hair over her eyes would frown
const GLAD = [0.5, 0.6]; // glad with her mouth shut she softens so much less, for narrow eyes over a shut mouth distrust; and so far her brow goes up with it
const BROW = 0.36; // of the light a canopy lets through sideways the brow and the lids leave this much to the eyeball

const share = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => x * x * (3 - 2 * x);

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
  let hung = -1; // rad the jaw hung in the last pose; less than 0 before the first
  let pants = -1; // how far she looks as she does when she pants; less than 0 before the first pose
  const back = new Matrix4();
  const tongue = skeleton.index.tongue * 4;
  const blade = skeleton.index.tongue2 * 4;

  // How far the jaw hangs where the pose asks for open: it follows at once down, but up only as fast as the tongue gets behind the teeth.
  function jaw(open, h) {
    hung = h > 0 && hung > open ? Math.max(open, hung - h * (hung > TONGUE[0] + TONGUE[1] ? 4 * SHUTS[1] : hung > TONGUE[0] ? SHUTS[0] : SHUTS[1])) : open;
    return hung;
  }

  // out: a pose of skeleton.js; open: rad the jaw hangs in it; h: s since the last one; look: the point in the scene she looks at, if she looks at
  // one, and what it is (gaze.js)
  function pose(out, open, h = 0, look = null, what = null) {
    if (face) {
      // no farther out than the teeth let it, and with the breath of the pose
      mouth.jaw = open;
      const past = share((open - TONGUE[0]) / TONGUE[1]);
      const asked = Math.min(past, out.tongue ? share(out.tongue[0]) : 1);
      mouth.tongue.out = h > 0 ? Math.max(asked, Math.min(past, mouth.tongue.out - DRAWS * h)) : asked;
      mouth.tongue.aside = 2 * (out.q[tongue + 1] + out.q[blade + 1]);
      mouth.tongue.up = 2 * out.q[tongue + 2];
      face.update(mouth);
    }
    if (!eyes) return;
    const mood = out.face;
    // her eyes blink by themselves (gaze.js) once they look at something
    told.blink[0] = told.blink[1] = mood ? share(look ? mood[4] : mood[0]) : 0;
    const pant = ease(share((open - PANT.jaw[0]) / (PANT.jaw[1] - PANT.jaw[0])));
    pants = look && pants >= 0 ? pants + (pant - pants) * (1 - Math.exp(-h / (pant > pants ? PANT.in : PANT.out))) : pant;
    let soft = CALM;
    let brow = 0;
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
      soft += eye.warm;
      brow = eye.brow;
    }
    // gladness, a squint in the wind and panting: whichever tells the most
    const glad = mood ? share(Math.max(mood[3], mood[1])) : 0;
    told.soft = share(Math.max(soft, PANT.soft * pants, glad * (look ? GLAD[0] + (1 - GLAD[0]) * pants : 1))) * (1 - RAISED * brow);
    strands.uniforms.uBrow.value[1].w = Math.max(REST + (1 - REST) * Math.max(brow, GLAD[1] * glad), REST + (PANT.brow - REST) * pants);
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
    group, eyes, face, gaze, calls, jaw, pose, release,
    materials: [...(eyes ? eyes.materials : []), ...(face ? [face.material] : [])],
    dispose() {
      release();
      if (group && group.parent) group.parent.remove(group);
    },
  };
}

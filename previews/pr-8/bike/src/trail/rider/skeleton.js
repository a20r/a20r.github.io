// Owner: rider:figure. The rider's bones, default dimensions sized to the bike's fit, the rest pose and the named points the motion and the cameras use.

// Sim axes: +X forward, +Y up, +Z to the rider's right. L is the rider's left (-Z), R the right (+Z). Metres, radians, quaternions [x, y, z, w].
// Every bone's rest rotation is the identity, so a bone's local quaternion from the solver is its turn from the rest pose.
// Frames at the identity: pelvis, chest and head face +X with +Y up; a foot is flat with the toes at +X and the cleat on the underside of the sole;
// a hand is closed round a bar along Z (the grip axis), knuckles at +X and the back of the hand at +Y, the index finger free in front for a lever.

export const BONES = [
  { name: 'pelvis', parent: null },
  { name: 'spine1', parent: 'pelvis' },
  { name: 'spine2', parent: 'spine1' },
  { name: 'neck', parent: 'spine2' },
  { name: 'head', parent: 'neck' },
  { name: 'clavicleL', parent: 'spine2' },
  { name: 'upperArmL', parent: 'clavicleL' },
  { name: 'forearmL', parent: 'upperArmL' },
  { name: 'handL', parent: 'forearmL' },
  { name: 'indexL', parent: 'handL' },
  { name: 'fingersL', parent: 'handL' },
  { name: 'thumbL', parent: 'handL' },
  { name: 'clavicleR', parent: 'spine2' },
  { name: 'upperArmR', parent: 'clavicleR' },
  { name: 'forearmR', parent: 'upperArmR' },
  { name: 'handR', parent: 'forearmR' },
  { name: 'indexR', parent: 'handR' },
  { name: 'fingersR', parent: 'handR' },
  { name: 'thumbR', parent: 'handR' },
  { name: 'thighL', parent: 'pelvis' },
  { name: 'shinL', parent: 'thighL' },
  { name: 'footL', parent: 'shinL' },
  { name: 'toeL', parent: 'footL' },
  { name: 'thighR', parent: 'pelvis' },
  { name: 'shinR', parent: 'thighR' },
  { name: 'footR', parent: 'shinR' },
  { name: 'toeR', parent: 'footR' },
];

// Values with a z are given for the right side; the left side is the mirror (z negated).
// Sized to the bike: saddle top 0.693 m from the bottom bracket along the seat axis with the dropper up, which puts the knee at about 30 degrees at the bottom of the stroke.
export const DIMS = {
  height: 1.76,
  mass: 80,
  hipWidth: 0.172, // between the hip joint centres; the pelvis bone sits midway between them
  sit: [-0.035, -0.1, 0.06], // sit-bone contact on the seat of the pants, pelvis space
  lumbar: [-0.025, 0.09], // pelvis to spine1 (the lumbo-sacral joint)
  spine: [0, 0.17], // spine1 to spine2 (the bottom of the rib cage)
  chest: [-0.01, 0.285], // spine2 to the neck base
  neck: [0.025, 0.11], // neck base to the head joint
  eye: [0.085, 0.07], // head joint to the point between the eyes
  headTop: 0.19, // head joint to the crown, bare head
  helmetTop: 0.215, // head joint to the top of the helmet shell
  clavicle: [0.04, 0.225, 0.02], // spine2 to the sternoclavicular joint
  shoulder: [-0.05, 0.01, 0.165], // sternoclavicular joint to the shoulder joint
  upperArm: 0.295,
  forearm: 0.26,
  grip: [0.075, -0.015, 0], // wrist to the grip centre in the closed hand
  fingers: [0.088, -0.004, 0.008], // wrist to the knuckle of the three outer fingers
  index: [0.088, 0, -0.024], // wrist to the index knuckle; the thumb side of a hand is inboard
  thumb: [0.03, -0.018, -0.03], // wrist to the thumb base
  thigh: 0.415,
  shin: 0.41,
  ankle: 0.088, // ankle joint above the underside of the sole
  ball: [0.135, -0.062], // ankle to the ball joint, where the toe bone bends
  cleat: [0.125, -0.088, 0], // cleat point on the underside of the sole, foot space
  heel: 0.08, // ankle to the back of the shoe
  toeTip: 0.21, // ankle to the front of the shoe
  shoeWidth: 0.105,
};

// Joint limits the solver keeps, radians; flexion is positive.
export const LIMITS = {
  knee: [0.02, 2.45], // never straight through: the solver stops short of a locked knee
  elbow: [0.03, 2.5],
  hipFlex: [-0.35, 2.2],
  shoulderReach: 2.6,
  wristFlex: [-1.05, 1.1], // knuckles down (flexion) is positive
  wristDeviation: [-0.45, 0.35],
  ankleFlex: [-0.55, 0.85], // toes down (plantar flexion) is positive
  ankleRoll: 0.35,
  spineFlex: [-0.35, 1.1], // per spine bone, forward bend positive
  spineTwist: 0.45,
  spineSide: 0.35,
  neckPitch: [-0.9, 0.8], // looking up is negative pitch of the neck and head together
  neckYaw: 1.2,
  neckRoll: 0.5,
  clavicleLift: [-0.15, 0.45],
  clavicleReach: [-0.25, 0.4],
  indexCurl: 1.05, // index pull 1 bends the finger this far round its knuckle
  thumbPress: 0.6,
};

const mirror = (v, side) => [v[0], v[1], side * v[2]];

// Rest pose: standing upright facing +X, feet flat at y = 0, upper arms hanging, forearms forward, hands closed as on a bar.
export function createSkeleton(dims = DIMS) {
  const d = dims;
  const hipY = d.thigh + d.shin + d.ankle;
  const off = {
    pelvis: [0, hipY, 0],
    spine1: [d.lumbar[0], d.lumbar[1], 0],
    spine2: [d.spine[0], d.spine[1], 0],
    neck: [d.chest[0], d.chest[1], 0],
    head: [d.neck[0], d.neck[1], 0],
  };
  for (const [s, side] of [['L', -1], ['R', 1]]) {
    off['clavicle' + s] = mirror(d.clavicle, side);
    off['upperArm' + s] = mirror(d.shoulder, side);
    off['forearm' + s] = [0, -d.upperArm, 0];
    off['hand' + s] = [d.forearm, 0, 0];
    off['index' + s] = mirror(d.index, side);
    off['fingers' + s] = mirror(d.fingers, side);
    off['thumb' + s] = mirror(d.thumb, side);
    off['thigh' + s] = [0, 0, (side * d.hipWidth) / 2];
    off['shin' + s] = [0, -d.thigh, 0];
    off['foot' + s] = [0, -d.shin, 0];
    off['toe' + s] = [d.ball[0], d.ball[1], 0];
  }
  const index = {};
  const bones = BONES.map((b, i) => {
    index[b.name] = i;
    return { name: b.name, parent: b.parent, index: i, parentIndex: b.parent ? index[b.parent] : -1 };
  });
  const rest = {};
  for (const b of BONES) rest[b.name] = { offset: off[b.name], q: [0, 0, 0, 1] };
  return { dims: d, bones, rest, index, count: bones.length };
}

// Named points in the space of a bone, for the rest dimensions.
export function pointsFor(dims = DIMS) {
  const d = dims;
  const P = (bone, p) => ({ bone, p });
  return {
    sitL: P('pelvis', mirror(d.sit, -1)),
    sitR: P('pelvis', mirror(d.sit, 1)),
    eye: P('head', [d.eye[0], d.eye[1], 0]),
    crown: P('head', [0, d.helmetTop, 0]),
    cleatL: P('footL', d.cleat.slice()),
    cleatR: P('footR', d.cleat.slice()),
    gripL: P('handL', d.grip.slice()),
    gripR: P('handR', d.grip.slice()),
    hipL: P('pelvis', [0, 0, -d.hipWidth / 2]),
    hipR: P('pelvis', [0, 0, d.hipWidth / 2]),
    // The shoulder joints at rest in the chest's space; the clavicles move them a few centimetres.
    shoulderL: P('spine2', [d.clavicle[0] + d.shoulder[0], d.clavicle[1] + d.shoulder[1], -(d.clavicle[2] + d.shoulder[2])]),
    shoulderR: P('spine2', [d.clavicle[0] + d.shoulder[0], d.clavicle[1] + d.shoulder[1], d.clavicle[2] + d.shoulder[2]]),
  };
}

export const POINTS = pointsFor(DIMS);

// World positions of every bone origin in the rest pose, for tests and set-up (allocates; not for the frame path).
export function restWorld(skeleton) {
  const out = {};
  for (const b of skeleton.bones) {
    const o = skeleton.rest[b.name].offset;
    const p = b.parent ? out[b.parent] : [0, 0, 0];
    out[b.name] = [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
  }
  return out;
}

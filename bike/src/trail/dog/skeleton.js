// Owner: fiona look. The dog's bones, her dimensions, the rest pose, the named points the gait and the cameras use, and a few hand-set poses.
// +X forward, +Y up, +Z to her right (L is -Z); metres, radians, quaternions [x, y, z, w]; every rest turn is the identity; origin on the ground between the pads.

// A turn about +Z lifts what points forward: head and spine pitch up, a hanging leg swings forward, the tail drops. About +Y the head turns to her left.
export const BONES = [
  { name: 'pelvis', parent: null },
  { name: 'loin', parent: 'pelvis' },
  { name: 'chest', parent: 'loin' },
  { name: 'neck', parent: 'chest' },
  { name: 'head', parent: 'neck' },
  { name: 'jaw', parent: 'head' },
  { name: 'tongue', parent: 'jaw' },
  { name: 'ear1L', parent: 'head' },
  { name: 'ear2L', parent: 'ear1L' },
  { name: 'ear1R', parent: 'head' },
  { name: 'ear2R', parent: 'ear1R' },
  { name: 'tail1', parent: 'pelvis' },
  { name: 'tail2', parent: 'tail1' },
  { name: 'tail3', parent: 'tail2' },
  { name: 'upperArmL', parent: 'chest' },
  { name: 'forearmL', parent: 'upperArmL' },
  { name: 'frontPawL', parent: 'forearmL' },
  { name: 'upperArmR', parent: 'chest' },
  { name: 'forearmR', parent: 'upperArmR' },
  { name: 'frontPawR', parent: 'forearmR' },
  { name: 'thighL', parent: 'pelvis' },
  { name: 'shankL', parent: 'thighL' },
  { name: 'hindPawL', parent: 'shankL' },
  { name: 'thighR', parent: 'pelvis' },
  { name: 'shankR', parent: 'thighR' },
  { name: 'hindPawR', parent: 'shankR' },
  // the blade of the tongue, which hangs over the lower lip; appended, so that every earlier bone keeps its index
  { name: 'tongue2', parent: 'tongue' },
  // the shoulder blades, which turn and slide on the ribs, and the toes; appended, so that every earlier bone keeps its index.
  // A parent comes before its child in this list, so the upper arm stays the chest's child: the gait moves its root with the blade (pose.blade)
  { name: 'scapulaL', parent: 'chest' },
  { name: 'scapulaR', parent: 'chest' },
  { name: 'frontToesL', parent: 'frontPawL' },
  { name: 'frontToesR', parent: 'frontPawR' },
  { name: 'hindToesL', parent: 'hindPawL' },
  { name: 'hindToesR', parent: 'hindPawR' },
  // the crest: the skin between her withers and her collar, which goes half the way her neck goes (bendCrest); appended as well. No gait sets it
  { name: 'crest', parent: 'chest' },
];

// Her head against her body: the head's forms and the head's own dimensions are written at a design size and made this much
// smaller about the head joint, and the fitted head, its strands and its eyes go with them (strand-head.js). 1 gives the design size back.
export const HEAD_SCALE = 0.7598;
// Degrees the blade of the tongue hangs below the tongue's own line as the mesh is made: the gait lifts it by as much to lay it straight.
export const TONGUE_HANG = 50;
const hs = (v) => v.map((c) => c * HEAD_SCALE);

// Joint places are [x, y] or [x, y, z] in the rest pose, model space; a z is for the right side and the left is its mirror.
export const DIMS = {
  height: 0.34, // top of the coat at the withers
  mass: 10,
  length: 0.39, // front of the chest to the back of the rump
  pelvis: [-0.105, 0.272], // the root: over the hips, where the loin starts
  loin: [-0.085, 0.28], // the loin bends here against the pelvis
  chest: [0, 0.287], // the rib cage bends here against the loin
  neck: [0.125, 0.292], // foot of the neck, between the shoulders
  head: [0.2002, 0.3816], // back of the skull: a neck 0.117 long at 50 degrees, between how she carries it at ease and when something has her ear
  jaw: hs([0.027, -0.007]), // the jaw's hinge, head space
  tongue: hs([0.052, -0.017]), // the tongue's root on the floor of the mouth, jaw space
  tongue2: hs([0.0565, 0.0024]), // where the tongue bends over the lower front teeth, tongue space
  ear: hs([0.046, 0.045, 0.047]), // where an ear hangs from, head space
  earMid: hs([0, -0.06, 0.017]), // ear root to the ear's second bone
  earTip: hs([0, -0.064, 0.012]), // from there to the tip of the leather
  tail: [-0.192, 0.279], // tail root
  tailStep: [[-0.0678, 0.0045], [-0.0655, 0.0203]], // tail1 to tail2, tail2 to tail3
  tailTip: [-0.0655, 0.0452], // tail3 to the end of the plume
  scapula: [0.112, 0.298, 0.034], // where the shoulder blade turns on the ribs, a third of the way down it
  crest: [0.095, 0.338], // middle of the skin between the withers and the collar
  shoulder: [0.162, 0.238, 0.046], // shoulder joint: the upper arm turns here
  elbow: [0.112, 0.162, 0.05],
  wrist: [0.118, 0.052, 0.05], // the carpus: the front paw bone turns here
  frontPad: [0.128, 0, 0.05], // middle of the front pad on the ground
  frontToes: [0.139, 0.014, 0.05], // the knuckles: the toes bend here
  hip: [-0.124, 0.243, 0.042],
  stifle: [-0.084, 0.158, 0.047], // the knee
  hock: [-0.154, 0.078, 0.05], // the hind paw bone (metatarsus and paw) turns here
  hindPad: [-0.142, 0, 0.05],
  hindToes: [-0.131, 0.015, 0.05],
  padRadius: 0.025, // half the width of a paw on the ground
  eye: hs([0.0867, 0.019, 0.0358]), // centre of an eye's opening on the ball, head space
  nose: hs([0.1545, 0.002]), // tip of the nose, head space
  mouth: hs([0.1415, -0.028]), // between the lips at the front, head space
  crown: hs([0.05, 0.0715]), // top of the skull's coat, head space
  collar: [0.0524, 0.0259], // centre of the collar's ring round the neck, neck space
  withers: [0.09, 0.057], // top of the coat over the shoulders, chest space
  sit: [-0.045, -0.085, 0.03], // what rests on the ground when she sits, pelvis space
  jawOpen: 0.5, // rad the jaw drops in the open happy mouth the mesh is made in
};

// Joint limits a gait should keep, radians.
export const LIMITS = {
  jaw: [-0.6, 0], // the jaw opens by a negative turn about Z
  elbow: [-0.2, 2.2], // forearm against the upper arm, folding back is positive
  wrist: [-0.5, 2.0], // the front paw folding back is positive
  stifle: [-2.0, 0.3],
  hock: [-0.4, 2.0],
  spine: [-0.5, 0.5], // per spine bone
  neckPitch: [-0.9, 0.9],
  neckYaw: 1.2,
  earLift: 1.9, // an ear swung up and out about its root
  tail: [-1.3, 0.9], // per tail bone, up is negative
  scapula: [-0.45, 0.45], // the blade against the ribs, its lower end forward is positive
  slide: 0.02, // m the blade's root moves on the ribs
  toes: [-0.5, 1.2], // the toes against the paw, bent up (the paw's heel lifted over them) is positive
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)];
const side = (v, s) => [v[0], v[1], s * (v[2] || 0)];

export function createSkeleton(dims = DIMS) {
  const d = dims;
  const head = sub(d.head, d.neck);
  const off = {
    pelvis: side(d.pelvis, 1),
    loin: sub(d.loin, d.pelvis),
    chest: sub(d.chest, d.loin),
    neck: sub(d.neck, d.chest),
    head,
    jaw: side(d.jaw, 1),
    tongue: side(d.tongue, 1),
    tongue2: side(d.tongue2, 1),
    crest: sub(d.crest, d.chest),
    tail1: sub(d.tail, d.pelvis),
    tail2: side(d.tailStep[0], 1),
    tail3: side(d.tailStep[1], 1),
  };
  for (const [s, k] of [['L', -1], ['R', 1]]) {
    off['ear1' + s] = side(d.ear, k);
    off['ear2' + s] = side(d.earMid, k);
    off['scapula' + s] = side(sub(d.scapula, d.chest), k);
    off['frontToes' + s] = side(sub(d.frontToes, d.wrist), k);
    off['hindToes' + s] = side(sub(d.hindToes, d.hock), k);
    off['upperArm' + s] = side(sub(d.shoulder, d.chest), k);
    off['forearm' + s] = side(sub(d.elbow, d.shoulder), k);
    off['frontPaw' + s] = side(sub(d.wrist, d.elbow), k);
    off['thigh' + s] = side(sub(d.hip, d.pelvis), k);
    off['shank' + s] = side(sub(d.stifle, d.hip), k);
    off['hindPaw' + s] = side(sub(d.hock, d.stifle), k);
  }
  const index = {};
  const bones = BONES.map((b, i) => {
    index[b.name] = i;
    return { name: b.name, parent: b.parent, index: i, parentIndex: b.parent ? index[b.parent] : -1 };
  });
  const rest = {};
  for (const b of BONES) rest[b.name] = { offset: off[b.name], q: [0, 0, 0, 1] };
  // segment lengths, so a gait never measures them itself
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));
  const lengths = {
    upperArm: len(d.shoulder, d.elbow),
    forearm: len(d.elbow, d.wrist),
    frontPaw: len(d.wrist, d.frontPad),
    thigh: len(d.hip, d.stifle),
    shank: len(d.stifle, d.hock),
    hindPaw: len(d.hock, d.hindPad),
    neck: Math.hypot(head[0], head[1]),
    tail: Math.hypot(...d.tailStep[0]) + Math.hypot(...d.tailStep[1]) + Math.hypot(...d.tailTip),
    wheelbase: d.frontPad[0] - d.hindPad[0],
    blade: len(d.scapula, d.shoulder),
  };
  return { dims: d, bones, rest, index, count: bones.length, lengths };
}

// Named points in the space of a bone, for the rest dimensions.
export function pointsFor(dims = DIMS) {
  const d = dims;
  const P = (bone, p) => ({ bone, p });
  const out = {
    eye: P('head', [d.eye[0], d.eye[1], 0]),
    nose: P('head', [d.nose[0], d.nose[1], 0]),
    mouth: P('head', [d.mouth[0], d.mouth[1], 0]),
    crown: P('head', [d.crown[0], d.crown[1], 0]),
    collar: P('neck', [d.collar[0], d.collar[1], 0]),
    withers: P('chest', [d.withers[0], d.withers[1], 0]),
    tailTip: P('tail3', [d.tailTip[0], d.tailTip[1], 0]),
    tongueTip: P('tongue2', hs([0.0228, -0.0272, 0])),
  };
  for (const [s, k] of [['L', -1], ['R', 1]]) {
    out['eye' + s] = P('head', side(d.eye, k));
    out['earTip' + s] = P('ear2' + s, side(d.earTip, k));
    out['shoulder' + s] = P('chest', side(sub(d.shoulder, d.chest), k));
    out['hip' + s] = P('pelvis', side(sub(d.hip, d.pelvis), k));
    out['frontPad' + s] = P('frontPaw' + s, side(sub(d.frontPad, d.wrist), k));
    out['hindPad' + s] = P('hindPaw' + s, side(sub(d.hindPad, d.hock), k));
    out['sit' + s] = P('pelvis', side(d.sit, k));
  }
  return out;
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

// A pose the figure takes: q, the local turn of every bone in BONES order; p, the pelvis bone's place in the figure's space;
// tongue, how far the tongue is out (0 drawn back into the mouth, 1 as the mesh was made).
// blade: per side, left first, [x, y] the blade's root has slid on the ribs and [x, y] the upper arm's root has moved with the blade, chest space.
// flesh: how hard her big muscles work, 0 to 1, per side, left first: shoulder, upper arm, haunch, thigh; then the loin and the belly.
export function createPose(skeleton) {
  const q = new Float64Array(skeleton.count * 4);
  for (let i = 0; i < skeleton.count; i++) q[i * 4 + 3] = 1;
  const p = new Float64Array(3);
  p.set(skeleton.rest.pelvis.offset);
  // face: [blink, squint, brow, grin, wince], each 0 to 1: a blink shuts the lids, a squint narrows the eyes from below; wince: how far a shake of
  // her head alone shuts them, for a figure whose eyes blink by themselves
  return { q, p, tongue: new Float64Array([1]), face: new Float64Array(5), blade: new Float64Array(8), flesh: new Float64Array(12) };
}

// Hand-set poses for judging and tests, not a gait: degrees about X, Y, Z in that order per bone; a right-side entry mirrors onto the left unless it has its own.
// move: the pelvis from its rest place. mouth: 0 shut to 1 open. tongueOut: 0 drawn in to 1 out.
export const POSES = {
  stand: { mouth: 0, tongueOut: 0 },
  happy: { mouth: 1, tongueOut: 1, neck: [0, 0, 4], head: [0, 0, 8], tail1: [0, 0, -12], tail2: [0, 0, -8], tail3: [0, 0, -6] },
  sit: {
    // compact and upright: the rump tucked under a rounded back, the hips close behind forelegs that stand straight under the chest
    mouth: 1, tongueOut: 1, move: [0.03, -0.168, 0], pelvis: [0, 0, 57], loin: [0, 0, -8], chest: [0, 0, -17], neck: [0, 0, -26], head: [0, 0, 4],
    thighR: [0, -16, 14], shankR: [0, 0, -84], hindPawR: [0, 0, 100],
    upperArmR: [0, 0, -32], forearmR: [0, 0, -2], frontPawR: [0, 0, 2],
    tail1: [0, 0, -50], tail2: [0, 0, -8], tail3: [0, 0, -6],
  },
  gallopExtended: {
    mouth: 1, tongueOut: 1, move: [0, 0.035, 0], pelvis: [0, 0, 10], loin: [0, 0, -8], chest: [0, 0, -6], neck: [0, 0, 4], head: [0, 0, 0],
    upperArmR: [0, 0, 58], forearmR: [0, 0, -12], frontPawR: [0, 0, -22],
    upperArmL: [0, 0, 46], forearmL: [0, 0, -18], frontPawL: [0, 0, -18],
    thighR: [0, 0, -72], shankR: [0, 0, 34], hindPawR: [0, 0, -42],
    thighL: [0, 0, -62], shankL: [0, 0, 28], hindPawL: [0, 0, -36],
    ear1R: [-28, 0, -34], ear2R: [-12, 0, -16], tail1: [0, 0, -18], tail2: [0, 0, -10], tail3: [0, 0, -8],
  },
  gallopGathered: {
    mouth: 1, tongueOut: 1, move: [0, 0.03, 0], pelvis: [0, 0, -22], loin: [0, 0, 16], chest: [0, 0, 14], neck: [0, 0, -8], head: [0, 0, 2],
    upperArmR: [0, 0, -52], forearmR: [0, 0, 62], frontPawR: [0, 0, -68],
    upperArmL: [0, 0, -40], forearmL: [0, 0, 74], frontPawL: [0, 0, -80],
    thighR: [0, 0, 62], shankR: [0, 0, -46], hindPawR: [0, 0, 24],
    thighL: [0, 0, 50], shankL: [0, 0, -56], hindPawL: [0, 0, 34],
    ear1R: [-16, 0, 14], ear2R: [-8, 0, 8], tail1: [0, 0, -38], tail2: [0, 0, -16], tail3: [0, 0, -12],
  },
  lookUp: { mouth: 1, tongueOut: 1, neck: [0, 0, 20], head: [0, 0, 26], tail1: [0, 0, -34], tail2: [0, 0, -16], tail3: [0, 0, -10] },
  mouthClosed: { mouth: 0, tongueOut: 0, neck: [0, 0, 2] },
};

// where in pose.blade the move of a bone's root is kept
export const BLADE = { scapulaL: 0, upperArmL: 2, scapulaR: 4, upperArmR: 6 };

// Her neck turns deep between her shoulders, and the skin over it would stand up behind it as a hump when it goes down. The crest takes it along
// instead: by so much of the way the back of her collar goes (nape: that place from the foot of the neck), by so much of its turn, and so far ahead
// and up (m) besides for the sine of the neck's turn: the first two when it rises, where the skin gathers at the collar, the others when it sinks.
export const CREST = { nape: [0.0095, 0.0619], share: 0.5, turn: 0.5, rises: [0.018, -0.008], sinks: [0, 0.018] };
// where the crest lies, out = [x, y, z off its rest place, its turn (a quaternion)], for the neck's turn in q from place o on. Both are Float64Array:
// with another kind of list now and then a number would be boxed a frame
export function bendCrest(q, o, out) {
  const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3];
  const a = CREST.nape[0], b = CREST.nape[1];
  const rise = 2 * (x * y + w * z); // the sine of it
  const by = rise > 0 ? CREST.rises : CREST.sinks;
  out[0] = CREST.share * (-2 * (y * y + z * z) * a + 2 * (x * y - w * z) * b) + by[0] * rise;
  out[1] = CREST.share * (rise * a - 2 * (x * x + z * z) * b) + by[1] * rise;
  out[2] = CREST.share * (2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b);
  const t = (w < 0 ? -1 : 1) * CREST.turn;
  const c = 1 - CREST.turn + t * w;
  const l = 1 / Math.sqrt(t * t * (x * x + y * y + z * z) + c * c);
  out[3] = t * x * l;
  out[4] = t * y * l;
  out[5] = t * z * l;
  out[6] = c * l;
  return out;
}

const RAD = Math.PI / 360;
// Fills a pose (createPose) from one of POSES or a table of the same form. Set-up only: it allocates.
export function setPose(skeleton, table, out) {
  const d = skeleton.dims;
  out.q.fill(0);
  for (const b of skeleton.bones) {
    let e = Array.isArray(table[b.name]) ? table[b.name] : null;
    let flip = 1;
    if (!e && /L$/.test(b.name) && Array.isArray(table[b.name.replace(/L$/, 'R')])) {
      e = table[b.name.replace(/L$/, 'R')];
      flip = -1;
    }
    let q = [0, 0, 0, 1];
    if (e) {
      const [cx, sx] = [Math.cos(flip * e[0] * RAD), Math.sin(flip * e[0] * RAD)];
      const [cy, sy] = [Math.cos(flip * e[1] * RAD), Math.sin(flip * e[1] * RAD)];
      const [cz, sz] = [Math.cos(e[2] * RAD), Math.sin(e[2] * RAD)];
      // Z after Y after X
      q = [cz * cy * sx - sz * sy * cx, cz * sy * cx + sz * cy * sx, sz * cy * cx - cz * sy * sx, cz * cy * cx + sz * sy * sx];
    }
    if (b.name === 'jaw') {
      const a = -d.jawOpen * (table.mouth ?? 0) * 0.5;
      const j = [0, 0, Math.sin(a), Math.cos(a)];
      q = [q[3] * j[0] + q[0] * j[3] + q[1] * j[2] - q[2] * j[1], q[3] * j[1] - q[0] * j[2] + q[1] * j[3] + q[2] * j[0],
        q[3] * j[2] + q[0] * j[1] - q[1] * j[0] + q[2] * j[3], q[3] * j[3] - q[0] * j[0] - q[1] * j[1] - q[2] * j[2]];
    }
    out.q.set(q, b.index * 4);
  }
  const rest = skeleton.rest.pelvis.offset;
  const m = table.move || [0, 0, 0];
  out.p[0] = rest[0] + m[0];
  out.p[1] = rest[1] + m[1];
  out.p[2] = rest[2] + m[2];
  out.tongue[0] = table.tongueOut ?? 1;
  if (out.blade) out.blade.fill(0);
  if (out.flesh) out.flesh.fill(0);
  return out;
}

// Places (wp) and turns (wq) of every bone in the figure's space for a pose, into arrays of [x, y, z] and [x, y, z, w]. Set-up and tests only.
export function poseWorld(skeleton, pose) {
  const wp = [];
  const wq = [];
  const rot = (q, v) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
  };
  const mul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const crest = bendCrest(pose.q, skeleton.index.neck * 4, new Float64Array(7));
  for (const b of skeleton.bones) {
    const q = b.name === 'crest' ? Array.from(crest.subarray(3)) : Array.from(pose.q.subarray(b.index * 4, b.index * 4 + 4));
    if (b.parentIndex < 0) {
      wp[b.index] = Array.from(pose.p);
      wq[b.index] = q;
    } else {
      let off = skeleton.rest[b.name].offset;
      // the blade's root and the upper arm's root go where the pose has moved them
      const m = pose.blade ? BLADE[b.name] : undefined;
      if (m !== undefined) off = [off[0] + pose.blade[m], off[1] + pose.blade[m + 1], off[2]];
      if (b.name === 'crest') off = off.map((c, k) => c + crest[k]);
      const o = rot(wq[b.parentIndex], off);
      const p = wp[b.parentIndex];
      wp[b.index] = [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
      wq[b.index] = mul(wq[b.parentIndex], q);
    }
  }
  return { wp, wq, rot };
}

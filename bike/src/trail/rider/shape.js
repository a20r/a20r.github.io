// Owner: rider:figure. The rider's surfaces as plain arrays: rounded shapes in each bone's space, blended into one surface per garment at a
// riding bind pose, turned into triangles on a grid (surface nets), with skin weights, normals and colours.

// Bind pose: local turns as [axis, degrees] pairs applied left to right; a riding crouch in the middle of what the motion asks for, so the
// skin deforms least where it is seen most.
const BIND = {
  pelvis: [[[0, 0, 1], -25]],
  spine1: [[[0, 0, 1], -8]],
  spine2: [[[0, 0, 1], -12]],
  neck: [[[0, 0, 1], 18]],
  head: [[[0, 0, 1], 22]],
  upperArmR: [[[0, 0, 1], 80], [[1, 0, 0], -16]],
  upperArmL: [[[0, 0, 1], 80], [[1, 0, 0], 16]],
  forearmR: [[[0, 0, 1], -55]],
  forearmL: [[[0, 0, 1], -55]],
  thighR: [[[0, 0, 1], 80], [[1, 0, 0], -4]],
  thighL: [[[0, 0, 1], 80], [[1, 0, 0], 4]],
  shinR: [[[0, 0, 1], -70]],
  shinL: [[[0, 0, 1], -70]],
  footR: [[[0, 0, 1], 15]],
  footL: [[[0, 0, 1], 15]],
};

// Kit colours (sRGB): deep teal jersey against the orange and brown of the forest, charcoal pants, black gloves (not so black that
// the fingers' shading is lost) with darker knuckles, dark shoes on a light sole, a matte dark slate helmet with a darker rim band,
// the purple of the fork and grips as the one accent at the collar and the glove straps, sport glasses with a light copper lens that
// darkens toward the top.
export const KIT = {
  jersey: 0x1c6670,
  accent: 0x6b3fb5,
  pants: 0x2f3236,
  glove: 0x303236,
  gloveKnuckle: 0x161719,
  shoe: 0x26282c,
  strap: 0x4a4d53,
  sole: 0x151516,
  midsole: 0x9b968c,
  skin: 0xb88c72,
  hair: 0x2a211b,
  helmet: 0x55606e,
  helmetRim: 0x26292e,
  vent: 0x141517,
  lens: 0xa86a40,
  lensTop: 0x2c1c16,
  frame: 0x1e1f22,
};

const GRIP_R = 0.0164; // the grip's rubber, radius

// ------------------------------------------------------------------ pacing
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const SLICE = 2.5; // ms of work between two yields: the trail's pacer wants one at least every 4 ms
// counts calls and says when a slice of work is used up
const due = (tk) => ((++tk.n & 7) === 0 && now() - tk.t > SLICE);
function* pause(tk) {
  const t = now();
  if (t - tk.t > tk.worst) tk.worst = t - tk.t;
  yield tk.progress;
  tk.t = now();
}

// ------------------------------------------------------------------ math (build time only)
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (ax, deg) => {
  const l = Math.hypot(ax[0], ax[1], ax[2]);
  const s = Math.sin((deg * Math.PI) / 360) / l;
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos((deg * Math.PI) / 360)];
};
const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};

// Local and world pose of every bone at the bind pose; the pelvis stands where the rest pose has it.
export function bindPose(skeleton) {
  const n = skeleton.count;
  const q = new Float64Array(n * 4);
  const wp = [];
  const wq = [];
  for (const b of skeleton.bones) {
    let lq = [0, 0, 0, 1];
    for (const [ax, deg] of BIND[b.name] || []) lq = qmul(lq, qaxis(ax, deg));
    q.set(lq, b.index * 4);
    const off = skeleton.rest[b.name].offset;
    if (b.parentIndex < 0) {
      wp[b.index] = off.slice();
      wq[b.index] = lq;
    } else {
      const p = b.parentIndex;
      const o = qrot(wq[p], off);
      wp[b.index] = [wp[p][0] + o[0], wp[p][1] + o[1], wp[p][2] + o[2]];
      wq[b.index] = qmul(wq[p], lq);
    }
  }
  return { q, wp, wq };
}

// ------------------------------------------------------------------ shapes
// A shape is { bone, kind, ... } in the bone's space. kinds: ell (centre c, radii r, optional pitch about Z in degrees), cone (a, b,
// radii ra, rb), box (centre c, half sizes h, corner radius rr, optional pitch), oval (vertical elliptic cylinder: centre c, radii
// rx, rz), plane (normal n, offset o: keeps n.p < o). op: 'add' (smooth union, k), 'cut' (smooth subtraction), 'keep' (intersection).
const ell = (bone, c, r, k = 0.02, pitch = 0) => ({ bone, kind: 0, c, r, k, pitch, op: 0 });
const cone = (bone, a, b, ra, rb, k = 0.02) => ({ bone, kind: 1, a, b, ra, rb, k, op: 0 });
const box = (bone, c, h, rr, k = 0.01, pitch = 0) => ({ bone, kind: 2, c, h, rr, k, pitch, op: 0 });
const oval = (bone, c, rx, rz) => ({ bone, kind: 3, c, rx, rz, k: 0, op: 2 });
const plane = (bone, n, o, k = 0) => ({ bone, kind: 4, n, o, k, op: 2 });
const cut = (s, k = 0.004) => ({ ...s, op: 1, k });
const keep = (s, k = 0) => ({ ...s, op: 2, k });

const mz = (v) => [v[0], v[1], -v[2]];
// the left side's copy of a right-side shape
function mirror(s) {
  const t = { ...s, bone: s.bone.replace(/R$/, 'L') };
  for (const key of ['c', 'a', 'b', 'n']) if (s[key]) t[key] = mz(s[key]);
  return t;
}
const both = (list) => [...list, ...list.map(mirror)];

// Fingers closed round the bar: a chain of rounded cones on an arc about the grip axis through g, from angle a0 to a1 (degrees, 0 is
// forward, 90 up), at z, finger radius fr, lifted off the bar by lift.
function fingerArc(bone, g, z, a0, a1, fr, segs, lift = 0) {
  const R = GRIP_R + fr + lift;
  const out = [];
  let prev = null;
  for (let i = 0; i <= segs; i++) {
    const a = ((a0 + ((a1 - a0) * i) / segs) * Math.PI) / 180;
    const p = [g[0] + R * Math.cos(a), g[1] + R * Math.sin(a), z];
    if (prev) out.push(cone(bone, prev, p, fr * (1 - 0.06 * (i - 1)), fr * (1 - 0.06 * i), 0.004));
    prev = p;
  }
  return out;
}

// The surfaces: shapes, the bones their skin may follow, the falloff of the weights, their colour and their material (0 soft, 1 hard).
function surfaces(d) {
  const G = d.grip;
  const hx = d.index[0];
  // ---- jersey: torso and sleeves, cut at the hem, the collar and the cuffs
  const jersey = [
    // the loose bottom of the jersey, over the pants' hips all round the hem: a rounded block, so the hem runs straight across
    box('pelvis', [-0.014, 0.035, 0], [0.12, 0.075, 0.162], 0.07, 0.04),
    ell('spine1', [0.0, 0.07, 0], [0.108, 0.115, 0.17], 0.08),
    // the rib cage as one rounded block: a flat front with no crease under the chest
    box('spine2', [0.0, 0.09, 0], [0.1, 0.14, 0.15], 0.075, 0.08),
    // the upper chest up to the collar bones, so the neckline is round and not a V
    ell('spine2', [0.03, 0.2, 0], [0.08, 0.075, 0.13], 0.05),
    ell('spine2', [-0.03, 0.15, 0], [0.075, 0.12, 0.155], 0.05),
    // the lats under the arms, so the back narrows from the shoulders to the waist
    ...both([ell('spine2', [-0.035, 0.14, 0.11], [0.07, 0.11, 0.065], 0.05)]),

    // the trapezius: from the neck's base down to the shoulders, so the neck comes out of a slope and not a flat top
    ...both([cone('spine2', [-0.025, 0.282, 0.03], [-0.035, 0.235, 0.15], 0.046, 0.046, 0.04)]),
    cone('spine2', [0.0, 0.222, -0.11], [0.0, 0.222, 0.11], 0.06, 0.06, 0.04),
    ...both([
      cone('clavicleR', [-0.02, 0.02, 0], [-0.05, 0.012, 0.15], 0.05, 0.05, 0.03),
      ell('upperArmR', [0.0, -0.035, 0.008], [0.06, 0.072, 0.058], 0.03),
      cone('upperArmR', [0, -0.04, 0], [0, -0.27, 0], 0.05, 0.042, 0.025),
      ell('upperArmR', [0.006, -0.15, 0], [0.05, 0.1, 0.049], 0.02),
      cone('forearmR', [0, 0, 0], [0.235, 0, 0], 0.044, 0.034, 0.025),
      ell('forearmR', [0.07, 0.004, 0], [0.085, 0.048, 0.05], 0.02),
      // the cuff: the sleeve ends 34 mm short of the wrist, inside the glove's cuff
      cut(box('forearmR', [0.286, 0, 0], [0.06, 0.08, 0.08], 0.002), 0.004),
    ]),
    // the hem, a little higher in front so the jersey does not run down between the thighs; the collar is a ring on the neck
    cut(box('pelvis', [0, -0.175, 0], [0.34, 0.2, 0.3], 0.002, 0.006, 2.3), 0.022),
  ];
  // ---- pants: hips, seat, legs with knee pads under the cloth, cut at the waist under the jersey and at the cuff over the shoe
  const pants = [
    ell('pelvis', [-0.012, 0.02, 0], [0.11, 0.095, 0.15], 0.03),
    ell('pelvis', [0.045, -0.02, 0], [0.07, 0.065, 0.1], 0.03),
    ell('spine1', [0.005, 0.0, 0], [0.098, 0.07, 0.138], 0.03),
    ...both([
      ell('pelvis', [-0.03, -0.05, 0.06], [0.05, 0.085, 0.075], 0.06),
      cone('thighR', [0, -0.02, 0], [0, -0.39, 0], 0.086, 0.061, 0.035),
      ell('thighR', [0.03, -0.16, 0], [0.072, 0.155, 0.07], 0.025),
      ell('thighR', [-0.022, -0.19, 0], [0.068, 0.14, 0.066], 0.025),
      // knee pad: a shell over the knee cap, on the shin's top
      ell('shinR', [0.052, -0.035, 0], [0.05, 0.105, 0.066], 0.02),
      ell('shinR', [0.035, 0.01, 0], [0.05, 0.06, 0.06], 0.02),
      cone('shinR', [0, 0, 0], [0, -0.38, 0], 0.058, 0.045, 0.03),
      ell('shinR', [-0.03, -0.12, 0], [0.056, 0.11, 0.055], 0.025),
      cut(box('shinR', [0, -0.484, 0], [0.12, 0.1, 0.12], 0.002), 0.004),
    ]),
    keep(plane('pelvis', [0, 1, 0], 0.11), 0.004),
  ];
  // ---- skin: neck and head, a plain face
  const skin = [
    cone('neck', [0, -0.05, 0], [0.02, 0.1, 0], 0.072, 0.066, 0.02),
    ell('head', [0.005, 0.088, 0], [0.098, 0.102, 0.077], 0.02),
    ell('head', [0.056, 0.035, 0], [0.056, 0.07, 0.064], 0.025),
    ell('head', [0.05, -0.004, 0], [0.048, 0.04, 0.058], 0.02),
    // the chin, square in front
    box('head', [0.088, -0.02, 0], [0.018, 0.016, 0.022], 0.012, 0.012),
    // the nose: bridge, tip and the wings beside it
    cone('head', [0.098, 0.074, 0], [0.116, 0.042, 0], 0.009, 0.0125, 0.008),
    ...both([
      ell('head', [0.07, 0.048, 0.038], [0.034, 0.028, 0.03], 0.015),
      // the jaw line from under the ear to the chin
      cone('head', [0.008, 0.012, 0.05], [0.082, -0.022, 0.02], 0.014, 0.012, 0.015),
      ell('head', [0.104, 0.04, 0.012], [0.01, 0.008, 0.009], 0.006),
      // the ear, out from the side of the head below the helmet's rim
      ell('head', [-0.008, 0.05, 0.077], [0.02, 0.03, 0.012], 0.006),
    ]),
    // the crown is inside the helmet: not made
    cut(box('head', [0, 0.185, 0], [0.13, 0.1, 0.11], 0.005, 0, 14.6), 0.004),
  ];
  // ---- right glove, closed round the bar along Z through the grip point, index finger free in front for the lever
  const knuckle = [hx, d.fingers[1] + 0.014, 0];
  // the outer fingers are drawn in the hand's space and carried by their own bone
  const fo = d.fingers;
  const toFingers = (c) => ({ ...c, bone: 'fingersR', a: [c.a[0] - fo[0], c.a[1] - fo[1], c.a[2] - fo[2]], b: [c.b[0] - fo[0], c.b[1] - fo[1], c.b[2] - fo[2]] });
  const glove = [
    // the cuff goes over the sleeve's end, so the seam is the glove's fine edge, not the sleeve's coarse one
    cone('forearmR', [0.21, 0, 0], [0.242, 0.002, 0], 0.0375, 0.0355, 0.008),
    cone('forearmR', [0.235, 0.002, 0], [0.262, 0.004, 0], 0.034, 0.03, 0.012),
    box('handR', [0.044, 0.016, 0.004], [0.04, 0.013, 0.04], 0.012, 0.012, -6),
    ell('handR', [0.03, 0.0, -0.022], [0.032, 0.02, 0.018], 0.01),
    ell('handR', [0.03, 0.002, 0.024], [0.034, 0.018, 0.016], 0.01),
    // the three outer fingers from their knuckles over the front of the bar and under it
    ...[
      ...fingerArc('handR', G, -0.0045, 72, -150, 0.0098, 5),
      ...fingerArc('handR', G, 0.0155, 74, -150, 0.0094, 5),
      ...fingerArc('handR', G, 0.0335, 78, -145, 0.0086, 5),
      cone('handR', [knuckle[0] - 0.004, knuckle[1], -0.004], [G[0] + 0.02, G[1] + 0.018, -0.004], 0.0105, 0.0098, 0.006),
      cone('handR', [knuckle[0] - 0.006, knuckle[1] - 0.002, 0.016], [G[0] + 0.02, G[1] + 0.019, 0.0155], 0.01, 0.0094, 0.006),
      cone('handR', [knuckle[0] - 0.008, knuckle[1] - 0.004, 0.033], [G[0] + 0.019, G[1] + 0.02, 0.0335], 0.0092, 0.0086, 0.006),
    ].map(toFingers),
    // the index: forward over the top of the bar, then down round the lever blade in front of it
    cone('indexR', [-0.002, 0.012, 0.0], [0.03, 0.006, -0.002], 0.0102, 0.0094, 0.006),
    cone('indexR', [0.03, 0.006, -0.002], [0.047, -0.014, -0.003], 0.0094, 0.0088, 0.004),
    cone('indexR', [0.047, -0.014, -0.003], [0.043, -0.035, -0.003], 0.0088, 0.008, 0.004),
    // the thumb under the bar, toward the fingertips
    cone('thumbR', [0, 0, 0], [0.028, -0.022, -0.004], 0.014, 0.011, 0.008),
    cone('thumbR', [0.028, -0.022, -0.004], [0.052, -0.026, 0.006], 0.011, 0.0095, 0.005),
    cone('thumbR', [0.052, -0.026, 0.006], [0.068, -0.022, 0.014], 0.0095, 0.0088, 0.004),
    // the bar runs through the fist
    cut(cone('handR', [G[0], G[1], -0.2], [G[0], G[1], 0.2], GRIP_R - 0.0012, GRIP_R - 0.0012), 0.002),
    // the cuff's end is square, a clean rim round the sleeve
    keep(plane('forearmR', [-1, 0, 0], -0.205), 0.002),
  ];
  // ---- right shoe: sole with the cleat under the ball of the foot, upper, heel cup and collar
  const sy = -d.ankle;
  const shoe = [
    box('footR', [0.065, sy + 0.008, 0.002], [0.15, 0.008, 0.06], 0.006, 0.004),
    keep(oval('footR', [0.064, 0, 0.003], 0.148, 0.054)),
    ell('footR', [0.085, sy + 0.035, 0.004], [0.13, 0.034, 0.05], 0.02),
    ell('footR', [0.16, sy + 0.028, 0.006], [0.06, 0.026, 0.046], 0.02),
    ell('footR', [-0.03, sy + 0.05, 0], [0.055, 0.05, 0.044], 0.02),
    cone('footR', [-0.008, sy + 0.045, 0], [-0.012, 0.028, 0], 0.05, 0.043, 0.02),
    ell('footR', [0.05, sy + 0.06, 0.0], [0.07, 0.035, 0.04], 0.025),
    keep(plane('footR', [0, 1, 0], 0.03), 0.004),
    // nothing below the sole's flat underside, where the cleat is
    keep(plane('footR', [0, -1, 0], d.ankle), 0.002),
  ];
  // ---- helmet: half shell with a lowered back, visor and vents; glasses are made apart
  const helmet = [
    ell('head', [-0.005, 0.105, 0], [0.142, 0.112, 0.104], 0.02),
    // the back comes lower, over the occiput
    ell('head', [-0.06, 0.06, 0], [0.088, 0.1, 0.1], 0.03),
    // the rim: a finger above the brows in front, low over the nape
    keep(plane('head', [0.47, -1, 0], -0.044), 0.006),
    // cut up round the ears, as a trail helmet is
    ...both([cut(ell('head', [-0.01, 0.046, 0.1], [0.05, 0.04, 0.06]), 0.01)]),
    // the visor, thick enough for the grid, long and wide enough to read from the side and from behind
    box('head', [0.158, 0.124, 0], [0.05, 0.007, 0.09], 0.007, 0.01, -12),
  ];
  // ---- the collar: the jersey's top round the neck, 3 mm proud of it and in the accent, its own surface so its edge stays sharp on
  // the jersey's coarse grid
  const grow = (s) => (s.kind === 0 ? { ...s, r: s.r.map((v) => v + 0.003) } : { ...s, ra: s.ra + 0.003, rb: s.rb + 0.003 });
  const collar = [
    ...jersey.filter((s) => s.op === 0 && (s.bone === 'spine2' || s.bone.startsWith('clavicle')) && (s.kind === 1 || s.c[1] > 0.1)).map(grow),
    keep(oval('neck', [0.006, 0, 0], 0.077, 0.074), 0.002),
    keep(plane('neck', [0, -1, 0], 0.07)),
  ];
  return [
    { name: 'jersey', shapes: jersey, falloff: 0.022, colour: KIT.jersey, material: 0 },
    { name: 'collar', shapes: collar, falloff: 0.02, colour: KIT.accent, material: 0 },
    { name: 'pants', shapes: pants, falloff: 0.022, colour: KIT.pants, material: 0 },
    { name: 'skin', shapes: skin, falloff: 0.02, colour: KIT.skin, material: 0 },
    { name: 'glove', shapes: glove, falloff: 0.006, colour: KIT.glove, material: 0, side: 1, twin: true },
    { name: 'shoe', shapes: shoe, falloff: 0.012, colour: KIT.shoe, material: 0, side: 1, twin: true },
    { name: 'helmet', shapes: helmet, falloff: 0.02, colour: KIT.helmet, material: 1 },
  ];
}

// ------------------------------------------------------------------ distance fields
// Compiles a surface into flat records evaluated in the bind pose's world space.
function compile(list, skeleton, bind) {
  const I = skeleton.index;
  const recs = list.map((s) => {
    const bi = I[s.bone];
    if (bi === undefined) throw new Error(`rider shape on unknown bone ${s.bone}`);
    const q = bind.wq[bi];
    const t = bind.wp[bi];
    const pr = ((s.pitch || 0) * Math.PI) / 180;
    return { ...s, bi, q, t, pc: Math.cos(pr), ps: Math.sin(pr) };
  });
  // world to bone space as a matrix: the rows are the bone's axes in world space
  for (const r of recs) {
    r.m = [...qrot(r.q, [1, 0, 0]), ...qrot(r.q, [0, 1, 0]), ...qrot(r.q, [0, 0, 1])];
    // bounding sphere in world space (radius 0: none)
    let c = null;
    let rad = 0;
    if (r.kind === 0) {
      c = r.c;
      rad = Math.max(...r.r);
    } else if (r.kind === 1) {
      c = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, (r.a[2] + r.b[2]) / 2];
      rad = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]) / 2 + Math.max(r.ra, r.rb);
    } else if (r.kind === 2) {
      c = r.c;
      rad = Math.hypot(...r.h);
    }
    r.br = rad;
    r.nl = r.n ? Math.hypot(r.n[0], r.n[1], r.n[2]) : 1;
    if (c) {
      const w = qrot(r.q, c);
      r.bc = [r.t[0] + w[0], r.t[1] + w[1], r.t[2] + w[2]];
    }
  }
  return recs;
}

// A compiled surface packed for the field, STRIDE numbers a record: kind, op, blend, bounding sphere (radius, centre), the bone's origin,
// world to bone rows, then the shape's own numbers. One layout for every kind keeps the field's loop on one path.
const STRIDE = 30;
function pack(recs) {
  const F = new Float64Array(recs.length * STRIDE);
  recs.forEach((r, i) => {
    const o = i * STRIDE;
    F[o] = r.kind;
    F[o + 1] = r.op;
    F[o + 2] = r.k;
    F[o + 3] = r.br;
    if (r.bc) F.set(r.bc, o + 4);
    F.set(r.t, o + 7);
    F.set(r.m, o + 10);
    const P = o + 19;
    switch (r.kind) {
      case 0:
        F.set(r.c, P);
        F.set(r.r, P + 3);
        F[P + 6] = r.pc;
        F[P + 7] = r.ps;
        break;
      case 1:
        F.set(r.a, P);
        F.set(r.b, P + 3);
        F[P + 6] = r.ra;
        F[P + 7] = r.rb;
        break;
      case 2:
        F.set(r.c, P);
        F.set(r.h, P + 3);
        F[P + 6] = r.pc;
        F[P + 7] = r.ps;
        F[P + 8] = r.rr;
        break;
      case 3:
        F.set(r.c, P);
        F[P + 3] = r.rx;
        F[P + 4] = r.rz;
        break;
      default:
        F[P] = r.n[0] / r.nl;
        F[P + 1] = r.n[1] / r.nl;
        F[P + 2] = r.n[2] / r.nl;
        F[P + 3] = r.o;
    }
  });
  return F;
}

function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// field of a packed surface at a world point; per (optional): the raw distance of each record
function field(F, x, y, z, per) {
  let d = Infinity;
  const end = F.length;
  for (let o = 0, i = 0; o < end; o += STRIDE, i++) {
    const op = F[o + 1];
    const k = F[o + 2];
    const br = F[o + 3];
    // a shape whose bounding sphere is farther than the blend reaches cannot change the union or the cut
    if (per === null && br > 0 && d !== Infinity) {
      const bx = x - F[o + 4];
      const by = y - F[o + 5];
      const bz = z - F[o + 6];
      const lb = Math.sqrt(bx * bx + by * by + bz * bz) - br;
      if (op === 0 && lb >= d + k) continue;
      if (op === 1 && lb >= k - d) continue;
    }
    const dx = x - F[o + 7];
    const dy = y - F[o + 8];
    const dz = z - F[o + 9];
    let px = F[o + 10] * dx + F[o + 11] * dy + F[o + 12] * dz;
    let py = F[o + 13] * dx + F[o + 14] * dy + F[o + 15] * dz;
    let pz = F[o + 16] * dx + F[o + 17] * dy + F[o + 18] * dz;
    const P = o + 19;
    const kind = F[o];
    let s;
    if (kind === 1) {
      // round cone from a (radius ra) to b (radius rb)
      const ax = F[P];
      const ay = F[P + 1];
      const az = F[P + 2];
      const bax = F[P + 3] - ax;
      const bay = F[P + 4] - ay;
      const baz = F[P + 5] - az;
      const ra = F[P + 6];
      const rb = F[P + 7];
      const l2 = bax * bax + bay * bay + baz * baz;
      const rr = ra - rb;
      const a2 = l2 - rr * rr;
      const il2 = 1 / l2;
      const pax = px - ax;
      const pay = py - ay;
      const paz = pz - az;
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const qx = pax * l2 - bax * yy;
      const qy = pay * l2 - bay * yy;
      const qz = paz * l2 - baz * yy;
      const x2 = qx * qx + qy * qy + qz * qz;
      const y2 = yy * yy * l2;
      const z2 = zz * zz * l2;
      const kk = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > kk) s = Math.sqrt(x2 + z2) * il2 - rb;
      else if (Math.sign(yy) * a2 * y2 < kk) s = Math.sqrt(x2 + y2) * il2 - ra;
      else s = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    } else if (kind === 0 || kind === 2) {
      // ellipsoid or rounded box about c, pitched about Z
      px -= F[P];
      py -= F[P + 1];
      pz -= F[P + 2];
      const pc = F[P + 6];
      const ps = F[P + 7];
      const xr = pc * px + ps * py;
      py = -ps * px + pc * py;
      px = xr;
      const a = F[P + 3];
      const b = F[P + 4];
      const c = F[P + 5];
      if (kind === 0) {
        const xa = px / a;
        const yb = py / b;
        const zc = pz / c;
        const k0 = Math.sqrt(xa * xa + yb * yb + zc * zc);
        const k1 = Math.sqrt((xa * xa) / (a * a) + (yb * yb) / (b * b) + (zc * zc) / (c * c));
        s = k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b, c);
      } else {
        const rr = F[P + 8];
        const qx = Math.abs(px) - a + rr;
        const qy = Math.abs(py) - b + rr;
        const qz = Math.abs(pz) - c + rr;
        const mx = qx > 0 ? qx : 0;
        const my = qy > 0 ? qy : 0;
        const mz = qz > 0 ? qz : 0;
        s = Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - rr;
      }
    } else if (kind === 3) {
      // vertical elliptic cylinder
      const rx = F[P + 3];
      const rz = F[P + 4];
      const ux = (px - F[P]) / rx;
      const uz = (pz - F[P + 2]) / rz;
      const k0 = Math.sqrt(ux * ux + uz * uz);
      const k1 = Math.sqrt((ux * ux) / (rx * rx) + (uz * uz) / (rz * rz));
      s = k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, rz);
    } else {
      s = F[P] * px + F[P + 1] * py + F[P + 2] * pz - F[P + 3];
    }
    if (per !== null) per[i] = s;
    if (op === 0) d = d === Infinity ? s : smin(d, s, k);
    else if (op === 1) d = -smin(-d, s, k);
    else d = -smin(-d, -s, k);
  }
  return d;
}

// ------------------------------------------------------------------ surface nets
function bounds(recs) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const grow = (r, p, pad) => {
    const w = qrot(r.q, p);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], r.t[k] + w[k] - pad);
      hi[k] = Math.max(hi[k], r.t[k] + w[k] + pad);
    }
  };
  for (const r of recs) {
    if (r.op !== 0) continue;
    if (r.kind === 0) grow(r, r.c, Math.max(...r.r));
    else if (r.kind === 1) {
      grow(r, r.a, r.ra);
      grow(r, r.b, r.rb);
    } else if (r.kind === 2) grow(r, r.c, Math.hypot(...r.h));
  }
  return { lo, hi };
}

// Triangles of the surface field < 0 on a grid of cell h: one vertex per cell the surface crosses, one quad per crossed grid edge.
function* polygonise(recs, F, h, tk) {
  const { lo, hi } = bounds(recs);
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 3;
  const ny = Math.ceil((hi[1] - lo[1]) / h) + 3;
  const nz = Math.ceil((hi[2] - lo[2]) / h) + 3;
  const ox = lo[0] - h;
  const oy = lo[1] - h;
  const oz = lo[2] - h;
  const N = nx * ny * nz;
  const val = new Float32Array(N);
  // every fourth sample first, then every second, then all: far from the surface a sample only needs its sign, and the nearest
  // sample of the pass before stands for it
  for (let k = 0; k < nz; k += 4) {
    for (let j = 0; j < ny; j += 4) {
      for (let i = 0; i < nx; i += 4) {
        val[i + nx * (j + ny * k)] = field(F, ox + i * h, oy + j * h, oz + k * h, null);
        if (due(tk)) yield* pause(tk);
      }
    }
  }
  for (let C = 2; C >= 1; C--) {
    const S = C * 2; // the spacing of the pass before
    const far = h * (C === 2 ? 5.5 : 2); // more than the distance to the nearest sample before, and what the next pass needs
    const near = (i, n) => Math.min(Math.round(i / S) * S, (n - 1) - ((n - 1) % S));
    for (let k = 0; k < nz; k += C) {
      const kc = near(k, nz);
      for (let j = 0; j < ny; j += C) {
        const jc = near(j, ny);
        for (let i = 0; i < nx; i += C) {
          const ic = near(i, nx);
          if (i === ic && j === jc && k === kc) continue;
          const c = val[ic + nx * (jc + ny * kc)];
          if (c > far || c < -far) val[i + nx * (j + ny * k)] = c;
          else {
            val[i + nx * (j + ny * k)] = field(F, ox + i * h, oy + j * h, oz + k * h, null);
            if (due(tk)) yield* pause(tk);
          }
        }
        // a row of far samples costs no field call but still takes time
        if (now() - tk.t > SLICE) yield* pause(tk);
      }
    }
  }
  const cell = new Int32Array(N).fill(-1);
  const pos = [];
  const corner = new Float64Array(8);
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = val[i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + (c >> 2)))];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let cnt = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = E[e];
          const b = E[e + 1];
          const va = corner[a];
          const vb = corner[b];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += (a >> 2) + t * ((b >> 2) - (a >> 2));
          cnt++;
        }
        cell[i + nx * (j + ny * k)] = pos.length / 3;
        pos.push(ox + (i + sx / cnt) * h, oy + (j + sy / cnt) * h, oz + (k + sz / cnt) * h);
      }
      if (due(tk)) yield* pause(tk);
    }
  }
  const tris = [];
  const quad = (a, b, c, e, flip) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) {
      const s = b;
      b = e;
      e = s;
    }
    // split along the shorter diagonal
    const d1 = (pos[a * 3] - pos[c * 3]) ** 2 + (pos[a * 3 + 1] - pos[c * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[c * 3 + 2]) ** 2;
    const d2 = (pos[b * 3] - pos[e * 3]) ** 2 + (pos[b * 3 + 1] - pos[e * 3 + 1]) ** 2 + (pos[b * 3 + 2] - pos[e * 3 + 2]) ** 2;
    if (d1 <= d2) tris.push(a, b, c, a, c, e);
    else tris.push(a, b, e, b, c, e);
  };
  const at = (i, j, k) => cell[i + nx * (j + ny * k)];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const in0 = val[i + nx * (j + ny * k)] < 0;
        if (in0 !== val[i + 1 + nx * (j + ny * k)] < 0) quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !in0);
        if (in0 !== val[i + nx * (j + 1 + ny * k)] < 0) quad(at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1), !in0);
        if (in0 !== val[i + nx * (j + ny * (k + 1))] < 0) quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !in0);
      }
      if (due(tk)) yield* pause(tk);
    }
  }
  return { pos, tris };
}

// gradient of the field by forward differences from its value d0 at the point
function gradient(F, x, y, z, d0, e, out) {
  out[0] = field(F, x + e, y, z, null) - d0;
  out[1] = field(F, x, y + e, z, null) - d0;
  out[2] = field(F, x, y, z + e, null) - d0;
  const l = Math.hypot(out[0], out[1], out[2]) || 1;
  out[0] /= l;
  out[1] /= l;
  out[2] /= l;
}

const srgb = (hex) => [0, 1, 2].map((k) => {
  const c = ((hex >> (16 - 8 * k)) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// 0 at a, 1 at b, smooth between (a may be greater than b)
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Colour of a vertex: the garment's colour, the glove's knuckles and strap, the shoe's strap, the hair, and shading in the creases.
function paint(surf, recs, bind, skeleton, p, n, occl) {
  const local = (bone) => {
    const bi = skeleton.index[bone];
    const q = bind.wq[bi];
    const t = bind.wp[bi];
    return qrot([-q[0], -q[1], -q[2], q[3]], [p[0] - t[0], p[1] - t[1], p[2] - t[2]]);
  };
  let c = srgb(surf.colour);
  const side = surf.side || 0;
  switch (surf.name) {
    case 'glove': {
      const hnd = local(side > 0 ? 'handR' : 'handL');
      if (hnd[1] > 0.02 && hnd[0] > 0.02 && hnd[0] < 0.1) c = srgb(KIT.gloveKnuckle);
      // the cuff's strap in the accent colour
      c = mixc(c, srgb(KIT.accent), smooth(-0.026, -0.031, hnd[0]) * smooth(-0.044, -0.039, hnd[0]));
      break;
    }
    case 'shoe': {
      const f = local(side > 0 ? 'footR' : 'footL');
      const up = f[1] + skeleton.dims.ankle;
      // a strap over the instep (the sole is laid on, soles())
      c = mixc(c, srgb(KIT.strap), smooth(0.05, 0.058, f[0]) * smooth(0.098, 0.09, f[0]) * smooth(0.04, 0.048, up));
      break;
    }
    case 'skin': {
      // short hair under the helmet: at the back and the sides of the head down to the nape, not on the ears
      const h = local('head');
      const line = 0.02 + 0.45 * (h[0] + 0.09);
      let hair = smooth(-0.004, 0.004, Math.min(0.035 - h[0], h[1] - line)) * smooth(0.0, 0.02, h[1]);
      const ear = ((h[0] + 0.006) / 0.026) ** 2 + ((h[1] - 0.066) / 0.036) ** 2;
      if (Math.abs(h[2]) > 0.06) hair *= smooth(0.8, 1.2, ear);
      c = mixc(c, srgb(KIT.hair), hair);
      // a day's stubble on the jaw and chin, and the line of the mouth, so the lower face is not a blank mask
      const jaw = smooth(0.035, 0.015, h[1]) * smooth(0.0, 0.03, h[0]) * smooth(-0.05, -0.03, h[1]);
      const mouth = smooth(0.008, 0.0, Math.abs(h[1] - 0.012)) * smooth(0.085, 0.1, h[0]) * smooth(0.03, 0.018, Math.abs(h[2]));
      c = mixc(c, srgb(KIT.hair), Math.max(0.4 * jaw, 0.5 * mouth));
      // the face in the shade of the visor and the glasses, and the throat under the jaw, so the face is not lit flat
      const brow = smooth(0.02, 0.07, h[1]) * smooth(0.02, 0.06, h[0]);
      const throat = smooth(-0.025, -0.06, h[1]) * smooth(-0.01, 0.03, h[0]);
      const sh = 1 - 0.42 * brow - 0.3 * throat;
      c = [c[0] * sh, c[1] * sh, c[2] * sh];
      break;
    }
    case 'helmet': {
      // the rim band of the shell: a darker edge all round, deeper at the back where the cradle is
      const h = local('head');
      const above = h[1] - (0.47 * h[0] + 0.044);
      const band = 0.016 + 0.022 * smooth(-0.02, -0.09, h[0]);
      c = mixc(c, srgb(KIT.helmetRim), smooth(band, band - 0.006, above) * smooth(0.13, 0.1, h[0]));
      break;
    }
    default:
      break;
  }
  const shade = 0.35 + 0.65 * occl;
  return [c[0] * shade, c[1] * shade, c[2] * shade];
}

// how open a point is: 1 in the open, less in creases (the field sampled along the normal)
function openness(F, p, n, h) {
  let o = 0;
  let wsum = 0;
  for (let i = 1; i <= 3; i++) {
    const s = h * 1.2 * i;
    const d = field(F, p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s, null);
    const w = 1 / i;
    o += w * Math.max(0, Math.min(1, d / s));
    wsum += w;
  }
  return o / wsum;
}

// ------------------------------------------------------------------ glasses: a wrap shield and its frame, made directly
function glasses(skeleton, bind) {
  const bi = skeleton.index.head;
  const q = bind.wq[bi];
  const t = bind.wp[bi];
  const pos = [];
  const nor = [];
  const col = [];
  const tris = [];
  const lens = srgb(KIT.lens);
  const frame = srgb(KIT.frame);
  const loc = [];
  const put = (p, nl, c) => {
    loc.push(p);
    const w = qrot(q, p);
    const nw = qrot(q, nl);
    const l = Math.hypot(nw[0], nw[1], nw[2]);
    pos.push(t[0] + w[0], t[1] + w[1], t[2] + w[2]);
    nor.push(nw[0] / l, nw[1] / l, nw[2] / l);
    col.push(...c);
    return pos.length / 3 - 1;
  };
  // the lens: a band on an elliptic cylinder about a vertical axis behind the eyes, clear of the nose and the cheeks
  const cx = -0.01;
  const A = 0.149; // forward
  const Bz = 0.101; // across
  const cols = 16;
  const rows = 3;
  const t0 = -64;
  const t1 = 64;
  const yTop = 0.091;
  // sport glasses: about 3 cm of lens, the bottom rising over the nose
  const yLow = (t) => 0.056 + 0.014 * smooth(14, 3, Math.abs(t));
  const tint = srgb(KIT.lensTop);
  const at = (t, inset) => {
    const r = (t * Math.PI) / 180;
    return [cx + (A + inset) * Math.cos(r), (Bz + inset) * Math.sin(r)];
  };
  const normalAt = (t, up) => {
    const r = (t * Math.PI) / 180;
    return [Math.cos(r) / A, up, Math.sin(r) / Bz];
  };
  const grid = [];
  for (let i = 0; i <= cols; i++) {
    const t = t0 + ((t1 - t0) * i) / cols;
    const row = [];
    for (let j = 0; j <= rows; j++) {
      const y = yLow(t) + ((yTop - yLow(t)) * j) / rows;
      // the lens leans in at the bottom
      const [x, z] = at(t, -0.002 * (1 - j / rows));
      // light at the bottom, darker toward the top; the frame only at the outer ends
      const c = Math.abs(t) > 56 ? frame : mixc(lens, tint, (j / rows) ** 1.5);
      row.push(put([x, y, z], normalAt(t, 0.8), c));
    }
    grid.push(row);
  }
  // wound to face outward
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) tris.push(grid[i][j], grid[i + 1][j + 1], grid[i + 1][j], grid[i][j], grid[i][j + 1], grid[i + 1][j + 1]);
  // a thin top bar of the frame, a little proud of the lens
  const top = [];
  for (let i = 0; i <= cols; i++) {
    const t = t0 + ((t1 - t0) * i) / cols;
    const [x0, z0] = at(t, 0.003);
    const [x1, z1] = at(t, 0.001);
    top.push([put([x0, yTop - 0.002, z0], normalAt(t, 30), frame), put([x1, yTop + 0.003, z1], normalAt(t, 80), frame)]);
  }
  for (let i = 0; i < cols; i++) tris.push(grid[i][rows], grid[i + 1][rows], top[i + 1][0], grid[i][rows], top[i + 1][0], top[i][0], top[i][0], top[i + 1][0], top[i + 1][1], top[i][0], top[i + 1][1], top[i][1]);
  // the arms back along the side of the head to above the ears
  for (const sgn of [-1, 1]) {
    const [fx, fz] = at(sgn * 64, 0);
    const from = [fx, 0.08, fz];
    const to = [-0.03, 0.074, sgn * 0.088];
    const nl = [0, 0, sgn];
    const v = [put([from[0], from[1] + 0.005, from[2]], nl, frame), put([from[0], from[1] - 0.005, from[2]], nl, frame),
      put([to[0], to[1] + 0.003, to[2]], nl, frame), put([to[0], to[1] - 0.003, to[2]], nl, frame)];
    if (sgn > 0) tris.push(v[0], v[3], v[1], v[0], v[2], v[3]);
    else tris.push(v[0], v[1], v[3], v[0], v[3], v[2]);
  }
  // every triangle turned to face away from the shield's axis
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [loc[tris[t]], loc[tris[t + 1]], loc[tris[t + 2]]];
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const mx = (a[0] + b[0] + c[0]) / 3 - cx;
    const mz = (a[2] + b[2] + c[2]) / 3;
    if (nx * mx + nz * mz < 0) {
      const k = tris[t + 1];
      tris[t + 1] = tris[t + 2];
      tris[t + 2] = k;
    }
  }
  return { pos, nor, col, tris, bone: bi };
}

// ------------------------------------------------------------------ helmet vents: dark slots laid on the shell, made directly
// F: the helmet's field. A slot is a strip from back to front at z across, found on the shell along rays from inside the head.
function vents(F, skeleton, bind) {
  const bi = skeleton.index.head;
  const q = bind.wq[bi];
  const t = bind.wp[bi];
  const pos = [];
  const nor = [];
  const col = [];
  const tris = [];
  const dark = srgb(KIT.vent);
  const g = [0, 0, 0];
  const c0 = [-0.01, 0.07, 0];
  const world = (p) => {
    const w = qrot(q, p);
    return [t[0] + w[0], t[1] + w[1], t[2] + w[2]];
  };
  // the shell's point above head-space (x, z), 1.5 mm proud of it along the normal
  const onShell = (x, z) => {
    const d = [x - c0[0], 0.2 - c0[1], z - c0[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    let lo = 0.03;
    let hi = 0.25;
    const at = (s) => world([c0[0] + (d[0] * s) / l, c0[1] + (d[1] * s) / l, c0[2] + (d[2] * s) / l]);
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      const p = at(m);
      if (field(F, p[0], p[1], p[2], null) < 0) lo = m;
      else hi = m;
    }
    const p = at(lo);
    gradient(F, p[0], p[1], p[2], field(F, p[0], p[1], p[2], null), 0.001, g);
    return [p[0] + g[0] * 0.0015, p[1] + g[1] * 0.0015, p[2] + g[2] * 0.0015, g[0], g[1], g[2]];
  };
  const N = 8;
  // back over the crown, so they show from behind as well
  for (const [zc, w, x0, x1] of [[0.018, 0.012, -0.11, 0.085], [0.054, 0.01, -0.095, 0.07]]) {
    for (const s of [-1, 1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= N; i++) {
        const x = x0 + ((x1 - x0) * i) / N;
        // rounded ends: the slot narrows to a point at both
        const half = (w / 2) * Math.sqrt(Math.max(0.05, Math.sin((Math.PI * i) / N)));
        for (const e of [-1, 1]) {
          const v = onShell(x, s * (zc + e * half) * (1 + 0.15 * (x0 - x) / (x0 - x1)));
          pos.push(v[0], v[1], v[2]);
          nor.push(v[3], v[4], v[5]);
          col.push(dark[0], dark[1], dark[2]);
        }
      }
      // wound to face out of the shell
      for (let i = 0; i < N; i++) {
        const a = base + i * 2;
        if (s > 0) tris.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        else tris.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  faceOut(pos, nor, tris);
  return { pos, nor, col, tris, bone: bi };
}

// each triangle turned to face along its first vertex's normal
function faceOut(pos, nor, tris) {
  for (let k = 0; k < tris.length; k += 3) {
    const [a, b, c] = [tris[k] * 3, tris[k + 1] * 3, tris[k + 2] * 3];
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * nor[a] + ny * nor[a + 1] + nz * nor[a + 2] < 0) {
      const sw = tris[k + 1];
      tris[k + 1] = tris[k + 2];
      tris[k + 2] = sw;
    }
  }
}

// ------------------------------------------------------------------ soles: a light band round the foot of the right shoe and its dark
// underside, made directly. F: the shoe's field; n: points round the foot. The band is found on the upper along rays from the middle
// of the sole, spaced by the ellipse's own angle so the toe and heel get as many as the sides.
function soles(F, skeleton, bind, n) {
  const bi = skeleton.index.footR;
  const q = bind.wq[bi];
  const t = bind.wp[bi];
  const qi = [-q[0], -q[1], -q[2], q[3]];
  const sy = -skeleton.dims.ankle;
  const pos = [];
  const nor = [];
  const col = [];
  const tris = [];
  const dark = srgb(KIT.sole);
  // the band in a light rubber under the dark upper: from any distance it marks where the shoe ends on the pedal
  const band = srgb(KIT.midsole);
  const g = [0, 0, 0];
  const c0 = [0.064, 0.003];
  const world = (p) => {
    const w = qrot(q, p);
    return [t[0] + w[0], t[1] + w[1], t[2] + w[2]];
  };
  const put = (p, m, c) => {
    const w = world(p);
    const v = qrot(q, m);
    pos.push(w[0], w[1], w[2]);
    nor.push(v[0], v[1], v[2]);
    col.push(c[0], c[1], c[2]);
  };
  // the upper's point at height y (foot space) on the ray along (dx, dz), and its outward normal flattened to the sole's plane
  const onUpper = (dx, dz, y) => {
    let lo = 0;
    let hi = 0.25;
    const at = (s) => world([c0[0] + dx * s, y, c0[1] + dz * s]);
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      const p = at(m);
      if (field(F, p[0], p[1], p[2], null) < 0) lo = m;
      else hi = m;
    }
    const p = at(lo);
    gradient(F, p[0], p[1], p[2], field(F, p[0], p[1], p[2], null), 0.001, g);
    const m = qrot(qi, g);
    const l = Math.hypot(m[0], m[2]) || 1;
    return [c0[0] + dx * lo, c0[1] + dz * lo, m[0] / l, m[2] / l];
  };
  // a lip 4 mm proud of the upper, as soles have, which also covers the upper's decimation; from just under its underside to 2.2 cm up
  const out = 0.004;
  const lo = sy - 0.0015;
  const top = sy + 0.022;
  for (let i = 0; i < n; i++) {
    const u = (2 * Math.PI * i) / n;
    const dx = 0.15 * Math.cos(u);
    const dz = 0.056 * Math.sin(u);
    const l = Math.hypot(dx, dz);
    const b = onUpper(dx / l, dz / l, sy + 0.003);
    const a = onUpper(dx / l, dz / l, top);
    put([b[0] + b[2] * out, lo, b[1] + b[3] * out], [b[2], 0, b[3]], band);
    put([a[0] + a[2] * out, top, a[1] + a[3] * out], [a[2], 0, a[3]], band);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    tris.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // the underside: a fan from the middle, flat and facing down
  const mid = pos.length / 3;
  put([c0[0], lo, c0[1]], [0, -1, 0], dark);
  for (let i = 0; i < n; i++) {
    const k = i * 2 * 3;
    const p = qrot(qi, [pos[k] - t[0], pos[k + 1] - t[1], pos[k + 2] - t[2]]);
    put(p, [0, -1, 0], dark);
  }
  for (let i = 0; i < n; i++) tris.push(mid, mid + 1 + i, mid + 1 + ((i + 1) % n));
  faceOut(pos, nor, tris);
  return { pos, nor, col, tris, bone: bi };
}

// ------------------------------------------------------------------ decimation
// Triangles per surface and tier after decimation; the fine grid gives each surface two to four times as many.
export const TARGETS = {
  desktop: { jersey: 3876, collar: 200, pants: 3500, skin: 1300, glove: 1200, shoe: 530, helmet: 1700 },
  phone: { jersey: 3000, collar: 140, pants: 2752, skin: 1000, glove: 880, shoe: 336, helmet: 1100 },
  low: { jersey: 1476, collar: 72, pants: 1380, skin: 400, glove: 420, shoe: 152, helmet: 520 },
  // what casts into the sun's map: the outline only, no collar, glasses or vents
  shadow: { jersey: 420, pants: 380, skin: 120, glove: 100, shoe: 60, helmet: 150 },
};
// points round each sole: three triangles each
const SOLE = { desktop: 40, phone: 28, low: 16 };
const LONG = 0.004; // weight of an edge's length against its quadric error, so flat cloth keeps even triangles

// Moves grid vertices onto the field's zero along its gradient (forward differences).
function* project(F, pos, h, tk) {
  const e = h * 0.2;
  for (let v = 0; v < pos.length; v += 3) {
    const x = pos[v];
    const y = pos[v + 1];
    const z = pos[v + 2];
    const d0 = field(F, x, y, z, null);
    let gx = field(F, x + e, y, z, null) - d0;
    let gy = field(F, x, y + e, z, null) - d0;
    let gz = field(F, x, y, z + e, null) - d0;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    gx /= l;
    gy /= l;
    gz /= l;
    pos[v] = x - d0 * gx;
    pos[v + 1] = y - d0 * gy;
    pos[v + 2] = z - d0 * gz;
    if (due(tk)) yield* pause(tk);
  }
}

// Collapses edges into one of their ends, cheapest first by the quadric error of the planes around them, until `target` triangles
// remain; keeps the surface's topology and turns no triangle over. guard(x, y, z): a factor on the cost near the joints.
function* decimate(pos, tris, target, guard, tk) {
  const nv = pos.length / 3;
  const nf = tris.length / 3;
  const P = pos;
  const F = Int32Array.from(tris);
  const alive = new Uint8Array(nf).fill(1);
  const dead = new Uint8Array(nv);
  const stamp = new Int32Array(nv);
  const vf = Array.from({ length: nv }, () => []);
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 3; k++) vf[F[f * 3 + k]].push(f);
    if (due(tk)) yield* pause(tk);
  }
  const Q = new Float64Array(nv * 10);
  const imp = new Float64Array(nv);
  for (let v = 0; v < nv; v++) {
    imp[v] = guard(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    if (due(tk)) yield* pause(tk);
  }
  const N = new Float64Array(6); // a triangle's normal before and after a move
  const normal = (a, b, c, o) => {
    const ax = P[b * 3] - P[a * 3];
    const ay = P[b * 3 + 1] - P[a * 3 + 1];
    const az = P[b * 3 + 2] - P[a * 3 + 2];
    const bx = P[c * 3] - P[a * 3];
    const by = P[c * 3 + 1] - P[a * 3 + 1];
    const bz = P[c * 3 + 2] - P[a * 3 + 2];
    N[o] = ay * bz - az * by;
    N[o + 1] = az * bx - ax * bz;
    N[o + 2] = ax * by - ay * bx;
  };
  for (let f = 0; f < nf; f++) {
    const a = F[f * 3];
    normal(a, F[f * 3 + 1], F[f * 3 + 2], 0);
    const l = Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
    if (l < 1e-18) continue;
    const area = l / 2;
    const nx = N[0] / l;
    const ny = N[1] / l;
    const nz = N[2] / l;
    const dd = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]);
    for (let j = 0; j < 3; j++) {
      const o = F[f * 3 + j] * 10;
      Q[o] += nx * nx * area;
      Q[o + 1] += nx * ny * area;
      Q[o + 2] += nx * nz * area;
      Q[o + 3] += nx * dd * area;
      Q[o + 4] += ny * ny * area;
      Q[o + 5] += ny * nz * area;
      Q[o + 6] += ny * dd * area;
      Q[o + 7] += nz * nz * area;
      Q[o + 8] += nz * dd * area;
      Q[o + 9] += dd * dd * area;
    }
    if (due(tk)) yield* pause(tk);
  }
  const cost = (u, v) => {
    const x = P[v * 3];
    const y = P[v * 3 + 1];
    const z = P[v * 3 + 2];
    const a = u * 10;
    const b = v * 10;
    const err = (Q[a] + Q[b]) * x * x + 2 * (Q[a + 1] + Q[b + 1]) * x * y + 2 * (Q[a + 2] + Q[b + 2]) * x * z + 2 * (Q[a + 3] + Q[b + 3]) * x +
      (Q[a + 4] + Q[b + 4]) * y * y + 2 * (Q[a + 5] + Q[b + 5]) * y * z + 2 * (Q[a + 6] + Q[b + 6]) * y +
      (Q[a + 7] + Q[b + 7]) * z * z + 2 * (Q[a + 8] + Q[b + 8]) * z + (Q[a + 9] + Q[b + 9]);
    const dx = P[u * 3] - x;
    const dy = P[u * 3 + 1] - y;
    const dz = P[u * 3 + 2] - z;
    const l2 = dx * dx + dy * dy + dz * dz;
    return ((err > 0 ? err : 0) + LONG * l2 * l2) * (imp[u] > imp[v] ? imp[u] : imp[v]);
  };
  // binary heap in typed arrays: the cost, then u, v and their stamps when it was pushed
  let cap = nf * 2 + 1024;
  let HC = new Float64Array(cap);
  let HE = new Int32Array(cap * 4);
  let size = 0;
  const push = (c, u, v) => {
    if (size === cap) {
      cap *= 2;
      const hc = new Float64Array(cap);
      hc.set(HC);
      HC = hc;
      const he = new Int32Array(cap * 4);
      he.set(HE);
      HE = he;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (HC[p] <= c) break;
      HC[i] = HC[p];
      HE[i * 4] = HE[p * 4];
      HE[i * 4 + 1] = HE[p * 4 + 1];
      HE[i * 4 + 2] = HE[p * 4 + 2];
      HE[i * 4 + 3] = HE[p * 4 + 3];
      i = p;
    }
    HC[i] = c;
    HE[i * 4] = u;
    HE[i * 4 + 1] = v;
    HE[i * 4 + 2] = stamp[u];
    HE[i * 4 + 3] = stamp[v];
  };
  const top = new Int32Array(4);
  const pop = () => {
    for (let k = 0; k < 4; k++) top[k] = HE[k];
    size--;
    const c = HC[size];
    const e = size * 4;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= size) break;
      const m = l + 1 < size && HC[l + 1] < HC[l] ? l + 1 : l;
      if (HC[m] >= c) break;
      HC[i] = HC[m];
      for (let k = 0; k < 4; k++) HE[i * 4 + k] = HE[m * 4 + k];
      i = m;
    }
    HC[i] = c;
    for (let k = 0; k < 4; k++) HE[i * 4 + k] = HE[e + k];
  };
  // the ring of a vertex, marked with a generation so no set is needed
  const markU = new Int32Array(nv);
  const markV = new Int32Array(nv);
  let gen = 0;
  const ring = (u, mark, out) => {
    out.length = 0;
    for (const f of vf[u]) {
      if (!alive[f]) continue;
      for (let k = 0; k < 3; k++) {
        const w = F[f * 3 + k];
        if (w !== u && mark[w] !== gen) {
          mark[w] = gen;
          out.push(w);
        }
      }
    }
  };
  const Nu = [];
  const Nv = [];
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 3; k++) push(cost(F[f * 3 + k], F[f * 3 + ((k + 1) % 3)]), F[f * 3 + k], F[f * 3 + ((k + 1) % 3)]);
    if (due(tk)) yield* pause(tk);
  }
  let faces = nf;
  while (faces > target && size > 0) {
    if (due(tk)) yield* pause(tk);
    pop();
    const u = top[0];
    const v = top[1];
    if (dead[u] || dead[v] || stamp[u] !== top[2] || stamp[v] !== top[3]) continue;
    gen++;
    ring(u, markU, Nu);
    if (markU[v] !== gen) continue;
    ring(v, markV, Nv);
    let common = 0;
    for (let i = 0; i < Nv.length; i++) if (markU[Nv[i]] === gen) common++;
    if (common !== 2) continue;
    // no triangle of u may turn over or collapse when u moves onto v
    let ok = true;
    for (const f of vf[u]) {
      if (!alive[f]) continue;
      const a = F[f * 3];
      const b = F[f * 3 + 1];
      const c = F[f * 3 + 2];
      if (a === v || b === v || c === v) continue;
      normal(a, b, c, 0);
      normal(a === u ? v : a, b === u ? v : b, c === u ? v : c, 3);
      const lb = Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
      const la = Math.sqrt(N[3] * N[3] + N[4] * N[4] + N[5] * N[5]);
      if (la < 1e-14 || N[0] * N[3] + N[1] * N[4] + N[2] * N[5] < 0.4 * lb * la) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const fv = vf[v];
    for (const f of vf[u]) {
      if (!alive[f]) continue;
      const a = F[f * 3];
      const b = F[f * 3 + 1];
      const c = F[f * 3 + 2];
      if (a === v || b === v || c === v) {
        alive[f] = 0;
        faces--;
        continue;
      }
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === u) F[f * 3 + k] = v;
      fv.push(f);
    }
    for (let i = 0; i < 10; i++) Q[v * 10 + i] += Q[u * 10 + i];
    if (imp[u] > imp[v]) imp[v] = imp[u];
    dead[u] = 1;
    stamp[v]++;
    gen++;
    ring(v, markV, Nv);
    for (let i = 0; i < Nv.length; i++) {
      const w = Nv[i];
      push(cost(v, w), v, w);
      push(cost(w, v), w, v);
    }
  }
  // compact
  const map = new Int32Array(nv).fill(-1);
  const outPos = [];
  const outTris = [];
  for (let f = 0; f < nf; f++) {
    if (!alive[f]) continue;
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k];
      if (map[v] < 0) {
        map[v] = outPos.length / 3;
        outPos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      }
      outTris.push(map[v]);
    }
  }
  return { pos: outPos, tris: outTris };
}

// ------------------------------------------------------------------ build
// Grid cell per surface and tier for the fine mesh, metres; finer where shapes are small (fingers, face, helmet vents). The fine mesh
// has two to four times the triangles the decimation keeps.
export const CELLS = {
  desktop: { jersey: 0.023, collar: 0.009, pants: 0.023, skin: 0.011, glove: 0.006, shoe: 0.0098, helmet: 0.0075 },
  phone: { jersey: 0.026, collar: 0.01, pants: 0.026, skin: 0.012, glove: 0.0068, shoe: 0.011, helmet: 0.0085 },
  low: { jersey: 0.032, collar: 0.014, pants: 0.032, skin: 0.015, glove: 0.008, shoe: 0.013, helmet: 0.0125 },
  shadow: { jersey: 0.032, pants: 0.032, skin: 0.015, glove: 0.008, shoe: 0.013, helmet: 0.0125 },
};
const JOINTS = ['thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR', 'neck', 'spine1'];

// built shapes by skeleton dimensions and tier: a second entry to the trail takes them as they are
const built = new WeakMap();

// The whole figure for a tier in steps: a generator that yields after at most a few ms of work and returns the arrays, ready for a
// BufferGeometry; groups: [{ start, count, material }].
export function* buildShapeSteps({ skeleton, tier = 'desktop' }) {
  const t0 = now();
  const name = TARGETS[tier] ? tier : 'desktop';
  let byTier = built.get(skeleton.dims);
  if (!byTier) built.set(skeleton.dims, (byTier = {}));
  if (byTier[name]) return byTier[name];
  const tk = { t: t0, n: 0, worst: 0, progress: 0 };
  const bind = bindPose(skeleton);
  const all = surfaces(skeleton.dims).filter((s) => TARGETS[name][s.name]);
  const joints = JOINTS.map((b) => bind.wp[skeleton.index[b]]);
  const guard = (x, y, z) => {
    let best = Infinity;
    for (const j of joints) best = Math.min(best, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    return 1 + 3 * Math.exp(-best / (0.075 * 0.075));
  };
  // the left side's bone for each right side bone
  const twin = skeleton.bones.map((b) => (/R$/.test(b.name) ? skeleton.index[b.name.replace(/R$/, 'L')] : b.index));
  const Pos = [];
  const Nor = [];
  const Col = [];
  const SI = [];
  const SW = [];
  const idx = [[], []];
  const parts = {};
  const g = [0, 0, 0];
  const p = [0, 0, 0];
  const stages = { grid: 0, project: 0, decimate: 0, attributes: 0, fine: 0 };
  let helmetF = null;
  let shoeF = null;
  for (let s = 0; s < all.length; s++) {
    const surf = all[s];
    tk.progress = s / all.length;
    const ts = now();
    const recs = compile(surf.shapes, skeleton, bind);
    const h = CELLS[name][surf.name];
    const F = pack(recs);
    const fine = yield* polygonise(recs, F, h, tk);
    const ta = now();
    yield* project(F, fine.pos, h, tk);
    const tb = now();
    const { pos, tris } = yield* decimate(fine.pos, fine.tris, TARGETS[name][surf.name], guard, tk);
    const tc = now();
    stages.grid += ta - ts;
    stages.project += tb - ta;
    stages.decimate += tc - tb;
    stages.fine += fine.tris.length / 3;
    const base = Pos.length / 3;
    const per = new Float64Array(recs.length);
    // the bones whose shapes make the surface, and each union record's place among them
    const bones = [...new Set(recs.filter((r) => r.op === 0).map((r) => r.bi))];
    const slot = recs.map((r) => (r.op === 0 ? bones.indexOf(r.bi) : -1));
    const near = new Float64Array(bones.length);
    const wt = new Float64Array(bones.length);
    const taken = new Uint8Array(bones.length);
    for (let v = 0; v < pos.length / 3; v++) {
      const x = pos[v * 3];
      const y = pos[v * 3 + 1];
      const z = pos[v * 3 + 2];
      gradient(F, x, y, z, field(F, x, y, z, per), h * 0.1, g);
      // weights: each bone by how near the point is to the bone's own shapes, the four strongest kept
      near.fill(Infinity);
      for (let i = 0; i < recs.length; i++) if (slot[i] >= 0 && per[i] < near[slot[i]]) near[slot[i]] = per[i];
      for (let b = 0; b < bones.length; b++) wt[b] = Math.exp((-2 * Math.max(0, near[b])) / surf.falloff);
      taken.fill(0);
      let sum = 0;
      const at = SI.length;
      for (let k = 0; k < 4; k++) {
        let m = -1;
        for (let b = 0; b < bones.length; b++) if (!taken[b] && (m < 0 || wt[b] > wt[m])) m = b;
        if (m < 0) {
          SI.push(0);
          SW.push(0);
          continue;
        }
        taken[m] = 1;
        SI.push(bones[m]);
        SW.push(wt[m]);
        sum += wt[m];
      }
      for (let k = 0; k < 4; k++) SW[at + k] /= sum || 1;
      p[0] = x;
      p[1] = y;
      p[2] = z;
      const occl = openness(F, p, g, Math.max(h, 0.006));
      const c = paint(surf, recs, bind, skeleton, p, g, occl);
      Col.push(c[0], c[1], c[2]);
      Pos.push(x, y, z);
      Nor.push(g[0], g[1], g[2]);
      if (due(tk)) yield* pause(tk);
    }
    for (const t of tris) idx[surf.material].push(base + t);
    parts[surf.name] = (parts[surf.name] || 0) + tris.length / 3;
    // the left hand's glove and the left shoe: the right ones in the mirror (z negated, the winding turned, the bones swapped)
    if (surf.twin) {
      const end = Pos.length / 3;
      const base2 = end;
      for (let v = base; v < end; v++) {
        Pos.push(Pos[v * 3], Pos[v * 3 + 1], -Pos[v * 3 + 2]);
        Nor.push(Nor[v * 3], Nor[v * 3 + 1], -Nor[v * 3 + 2]);
        Col.push(Col[v * 3], Col[v * 3 + 1], Col[v * 3 + 2]);
        for (let k = 0; k < 4; k++) {
          SI.push(twin[SI[v * 4 + k]]);
          SW.push(SW[v * 4 + k]);
        }
        if (due(tk)) yield* pause(tk);
      }
      for (let t = 0; t < tris.length; t += 3) idx[surf.material].push(base2 + tris[t], base2 + tris[t + 2], base2 + tris[t + 1]);
      parts[surf.name] += tris.length / 3;
    }
    stages.attributes += now() - tc;
    stages[surf.name] = now() - ts;
    if (surf.name === 'helmet') helmetF = F;
    if (surf.name === 'shoe') shoeF = F;
  }
  yield* pause(tk);
  // glasses and vents rigid on the head, soles rigid on the feet (the shadow level leaves them out)
  if (name !== 'shadow') {
    const gl = glasses(skeleton, bind);
    const base = Pos.length / 3;
    Pos.push(...gl.pos);
    Nor.push(...gl.nor);
    Col.push(...gl.col);
    for (let v = 0; v < gl.pos.length / 3; v++) SI.push(gl.bone, 0, 0, 0), SW.push(1, 0, 0, 0);
    for (const t of gl.tris) idx[1].push(base + t);
    parts.glasses = gl.tris.length / 3;
    const vt = vents(helmetF, skeleton, bind);
    const vb = Pos.length / 3;
    Pos.push(...vt.pos);
    Nor.push(...vt.nor);
    Col.push(...vt.col);
    for (let v = 0; v < vt.pos.length / 3; v++) SI.push(vt.bone, 0, 0, 0), SW.push(1, 0, 0, 0);
    for (const k of vt.tris) idx[1].push(vb + k);
    parts.vents = vt.tris.length / 3;
    // the soles: the right one and its mirror on the left foot
    const so = soles(shoeF, skeleton, bind, SOLE[name]);
    for (const [bone, m] of [[so.bone, 1], [skeleton.index.footL, -1]]) {
      const sb = Pos.length / 3;
      for (let v = 0; v < so.pos.length / 3; v++) {
        Pos.push(so.pos[v * 3], so.pos[v * 3 + 1], m * so.pos[v * 3 + 2]);
        Nor.push(so.nor[v * 3], so.nor[v * 3 + 1], m * so.nor[v * 3 + 2]);
        Col.push(so.col[v * 3], so.col[v * 3 + 1], so.col[v * 3 + 2]);
        SI.push(bone, 0, 0, 0), SW.push(1, 0, 0, 0);
      }
      for (let k = 0; k < so.tris.length; k += 3) idx[0].push(sb + so.tris[k], sb + so.tris[k + (m > 0 ? 1 : 2)], sb + so.tris[k + (m > 0 ? 2 : 1)]);
    }
    parts.soles = (2 * so.tris.length) / 3;
  }
  yield* pause(tk);
  const vertices = Pos.length / 3;
  const count = idx[0].length + idx[1].length;
  const index = vertices > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  index.set(idx[0], 0);
  index.set(idx[1], idx[0].length);
  const out = {
    position: new Float32Array(Pos),
    normal: new Float32Array(Nor),
    color: new Float32Array(Col),
    skinIndex: new Uint16Array(SI),
    skinWeight: new Float32Array(SW),
    index,
    groups: [{ start: 0, count: idx[0].length, material: 0 }, { start: idx[0].length, count: idx[1].length, material: 1 }],
    bind: bind.q,
    counts: { triangles: count / 3, vertices, parts, ms: now() - t0, longestStep: Math.max(tk.worst, now() - tk.t), stages },
  };
  byTier[name] = out;
  return out;
}

// The same in one go.
export function buildShape(options) {
  const it = buildShapeSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

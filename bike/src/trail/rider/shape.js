// Owner: rider:figure. The rider in enduro kit as plain arrays: full-face helmet and goggles, a loose jersey, baggy shorts over knee
// pads, gloves and flat shoes. Each garment is a field of rounded forms in the bones' spaces, blended where they meet, cut where they
// part and displaced into folds, at a riding bind pose; sdf.js turns it into triangles once, with skin weights, normals and colours.

import { ell, cone, box, band, plane, folds, cut, keep, both, compile, field, gradient, polygonise, project, decimate, adjacency, rows, qmul, qaxis, qrot, now, due, pause } from './sdf.js';

// the front seam of the jersey's side panels, as the angle round the trunk from the chest (1.15 rad: far enough forward that the
// panels show from the front)
const SEAM = 1.15;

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

// Kit colours (sRGB) and how each takes the light: roughness r, metalness m, the strength of the knit in the normal k. A deep teal
// jersey with darker side panels and purple piping reads against the orange crowns and the brown litter; charcoal shorts, grey
// pads, black gloves and shoes on a gum sole; a satin slate helmet with a teal stripe, a copper mirror lens in a black frame.
export const TONES = {
  jersey: { c: 0x18606c, r: 0.92, m: 0, k: 1 },
  panel: { c: 0x123c46, r: 0.92, m: 0, k: 1 },
  piping: { c: 0x7a48c4, r: 0.8, m: 0, k: 0.6 },
  collar: { c: 0x123c46, r: 0.9, m: 0, k: 0.8 },
  shorts: { c: 0x222428, r: 0.95, m: 0, k: 0.7 },
  waist: { c: 0x18191b, r: 0.85, m: 0, k: 0.5 },
  sock: { c: 0x2e3238, r: 0.95, m: 0, k: 1 },
  pad: { c: 0x30343a, r: 0.5, m: 0, k: 0.05 },
  padSleeve: { c: 0x151619, r: 0.9, m: 0, k: 0.8 },
  padStrap: { c: 0x7a7f88, r: 0.85, m: 0, k: 0.6 },
  glove: { c: 0x2a2c30, r: 0.78, m: 0, k: 0.35 },
  knuckle: { c: 0x141517, r: 0.6, m: 0, k: 0.1 },
  cuff: { c: 0x1c1d20, r: 0.8, m: 0, k: 0.4 },
  shoe: { c: 0x1e2023, r: 0.82, m: 0, k: 0.3 },
  shoeStrap: { c: 0x303337, r: 0.75, m: 0, k: 0.2 },
  sole: { c: 0x5a4836, r: 0.95, m: 0, k: 0 },
  shell: { c: 0x232a33, r: 0.5, m: 0.05, k: 0 },
  chin: { c: 0x1d232a, r: 0.52, m: 0.04, k: 0 },
  block: { c: 0x1c7482, r: 0.5, m: 0.04, k: 0 },
  rim: { c: 0x17191c, r: 0.7, m: 0, k: 0.2 },
  visor: { c: 0x23272d, r: 0.5, m: 0.04, k: 0 },
  vent: { c: 0x0b0c0d, r: 0.7, m: 0, k: 0 },
  liner: { c: 0x0b0b0c, r: 0.9, m: 0, k: 0.4 },
  frame: { c: 0x18191c, r: 0.45, m: 0, k: 0 },
  lens: { c: 0xc8782c, r: 0.08, m: 0.75, k: 0 },
  lensTop: { c: 0x3a1c10, r: 0.08, m: 0.75, k: 0 },
  strap: { c: 0x1b1c1f, r: 0.85, m: 0, k: 0.6 },
};
const TONE_NAMES = Object.keys(TONES);
// The helmet's markings drawn per pixel in head space (figure.js), so their edges stay sharp on its large triangles: one colour block,
// a stripe over the crown from behind the peak to above the strap, wider toward the back (half width w0 + grow * -x, from x < x1 and
// y + slope * x > y0); the goggle lens (centre y, half height, half arc, corner radius, the nose notch's y and its half width and height).
export const HELMET = {
  w0: 0.024, grow: 0.12, x1: 0.055, y0: 0.105, slope: 0.1,
  lens: [0.071, 0.021, 0.09, 0.01, 0.04, 0.03, 0.026],
  // the openings, dark inside, as the rounded boxes that cut them (centre, half sizes, corner): the face under the goggles, the eye port,
  // the pair of vents in the chin bar (mirrored in z); the shader paints them per pixel too, as a vertex colour would smear over the
  // flat inside's big triangles
  face: [0.16, 0.03, 0, 0.08, 0.035, 0.068, 0.02],
  port: [0.15, 0.072, 0, 0.07, 0.038, 0.092, 0.022],
  vent: [0.2, -0.042, 0.01, 0.03, 0.0085, 0.003, 0.002],
  // the lower edge: kept where y > -edge[1] - edge[0] * x, nearly level and over the nape
  edge: [0.12, 0.07],
};
const HF = (h) => [h[0], h[1], h[2]];
// the look attribute's fourth number: the jersey's panel mask (0.02 on the sleeves to 1 on the trunk), or these for the helmet's markings
// and the goggle lens
export const HELMET_PAINT = 2;
export const GOGGLE_PAINT = 3;
// the kit as plain colours, for anything that reads the old names
export const KIT = Object.fromEntries(TONE_NAMES.map((n) => [n, TONES[n].c]));

const GRIP_R = 0.0164; // the grip's rubber, radius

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

const T = (s, t) => ({ ...s, tone: t });

// Fingers closed round the bar: a chain of rounded cones on an arc about the grip axis through g, from angle a0 to a1 (degrees, 0 is
// forward, 90 up), at z, finger radius fr.
function fingerArc(bone, g, z, a0, a1, fr, segs) {
  const R = GRIP_R + fr;
  const out = [];
  let prev = null;
  for (let i = 0; i <= segs; i++) {
    const a = ((a0 + ((a1 - a0) * i) / segs) * Math.PI) / 180;
    const p = [g[0] + R * Math.cos(a), g[1] + R * Math.sin(a), z];
    if (prev) out.push(cone(bone, prev, p, fr * (1 - 0.05 * (i - 1)), fr * (1 - 0.05 * i), 0.002));
    prev = p;
  }
  return out;
}

// ------------------------------------------------------------------ the kit
function surfaces(d) {
  const G = d.grip;
  const hx = d.index[0];
  const sy = -d.ankle;

  // ---- jersey: a loose long-sleeve top. The forms under it are broad and flat (shoulder caps, a flat chest plate, a wide back);
  // the cloth stands a few centimetres off them, hangs below the belly when bent over and flares a little at the hem.
  const sleeve = [
    // the shoulder cap over the joint, and the sleeve from it to the cuff, loose round the arm
    ell('upperArmR', [0.004, -0.045, 0.02], [0.068, 0.075, 0.06], 0.045),
    cone('upperArmR', [0, -0.05, 0.002], [0.004, -0.27, 0], 0.056, 0.05, 0.03),
    ell('upperArmR', [0.006, -0.15, 0], [0.055, 0.1, 0.053], 0.025),
    ell('forearmR', [-0.008, 0.0, 0], [0.05, 0.052, 0.05], 0.03),
    cone('forearmR', [0.01, 0, 0], [0.2, -0.002, 0], 0.05, 0.04, 0.026),
    ell('forearmR', [0.075, 0.0, 0], [0.085, 0.047, 0.05], 0.022),
    // the sleeve hangs a little under the forearm
    ell('forearmR', [0.1, -0.012, 0], [0.08, 0.041, 0.045], 0.03),
    // gathered at the cuff, which ends over the glove's short gauntlet
    cone('forearmR', [0.19, -0.002, 0], [0.226, 0, 0], 0.04, 0.037, 0.014),
    // compression folds on the inside of the elbow, gathers at the cuff, a fold or two along the upper arm
    folds('upperArmR', [0, -0.13, 0], [0, -0.31, 0], { amp: 0.0105, lam: 0.033, wob: 0.9, R: 0.095, face: [0, 115], phase: 0.4 }),
    folds('forearmR', [-0.02, 0, 0], [0.13, 0, 0], { amp: 0.005, lam: 0.038, wob: 0.8, R: 0.09, face: [0, 110], phase: 1.1 }),
    folds('forearmR', [0.13, 0, 0], [0.222, 0, 0], { amp: 0.004, lam: 0.022, wob: 1.2, R: 0.08, phase: 0.2 }),
    folds('upperArmR', [0, -0.02, 0], [0, -0.26, 0], { amp: 0.003, n: 3, wob: 0.5, R: 0.1, t0: 0.15, t1: 0.95, phase: 2 }),
    // the cuff's rim, a smooth hem the glove comes out of
    cut(box('forearmR', [0.287, 0, 0], [0.058, 0.08, 0.08], 0.002), 0.006),
  ];
  const jersey = [
    // chest: a flat plate in front, broad across, the cloth standing off it and spanning the hollows
    box('spine2', [0.0, 0.112, 0], [0.122, 0.12, 0.17], 0.085, 0.09),
    // up to the collar bones, so the neckline is round
    ell('spine2', [0.03, 0.205, 0], [0.092, 0.066, 0.15], 0.05),
    // the broad back over the shoulder blades, flat across
    ell('spine2', [-0.05, 0.12, 0], [0.07, 0.14, 0.19], 0.08),
    // the upper back filled up to the collar between the shoulder blades, so it reads as one plane and not a valley
    ell('spine2', [-0.05, 0.215, 0], [0.055, 0.055, 0.13], 0.06),
    // trapezius: the neck comes out of a slope to the shoulders
    ...both([cone('spine2', [-0.035, 0.235, 0.05], [-0.02, 0.215, 0.165], 0.044, 0.044, 0.06)]),
    // flanks under the arms down to the waist, no pinch
    ...both([ell('spine2', [-0.025, 0.06, 0.1], [0.098, 0.13, 0.075], 0.06)]),
    // the waist and belly, straight down from the chest
    ell('spine1', [0.035, 0.08, 0], [0.125, 0.13, 0.156], 0.09),
    // bent over, the loose front hangs straight down from the chest and stands off the belly
    ell('spine1', [0.07, 0.02, 0], [0.06, 0.11, 0.15], 0.07),
    // the hem round the hips, a little wider than the waist and as wide as the shorts' hips, so it hangs over them
    box('pelvis', [-0.004, 0.035, 0], [0.126, 0.11, 0.164], 0.05, 0.07),
    ...both(sleeve.filter((s) => s.op === 0 || s.op === 3)),
    // the collar up the neck into the helmet
    T(cone('neck', [0.004, -0.04, 0], [0.016, 0.1, 0], 0.06, 0.054, 0.035), 'collar'),
    // folds: the cloth hangs in long folds from the chest to the hem in front and at the sides
    folds('spine1', [0, 0.24, 0], [0, -0.08, 0], { amp: 0.018, n: 5, wob: 0.45, R: 0.25, t0: 0.15, t1: 1, face: [0, 110], phase: 0.3 }),
    // drag lines from each shoulder point down across the chest toward the middle of the hem, where the bent-over rider pulls the cloth
    ...both([folds('spine2', [0.02, 0.2, 0.15], [0.07, -0.05, 0.0], { amp: 0.015, n: 3, wob: 0.5, R: 0.09, t0: 0.1, t1: 0.9, face: [0, 80], phase: 0.7 })]),
    // a few long folds down the back from the shoulder blades
    folds('spine2', [0, 0.25, 0], [0, -0.05, 0], { amp: 0.0025, n: 5, wob: 0.4, R: 0.26, t0: 0.3, t1: 1, face: [180, 70], phase: 0.9 }),
    ...both(sleeve.filter((s) => s.op === 1)),
    // the hem: straight across, lower at the back as riding jerseys are cut
    cut(box('pelvis', [0.03, -0.233, 0], [0.36, 0.2, 0.32], 0.002, 0.004, [0, 0, 8.5]), 0.02),
  ];

  // ---- shorts: baggy, to just below the knee, over the pads; a waistband under the jersey
  const shorts = [
    ell('pelvis', [-0.008, 0.02, 0], [0.115, 0.11, 0.17], 0.05),
    // the seat ends about at the sit bones and the crotch a little under them, so a seated rider sits on the saddle, not in it
    ...both([ell('pelvis', [-0.058, -0.032, 0.062], [0.062, 0.078, 0.08], 0.05)]),
    ell('pelvis', [0.012, -0.072, 0], [0.068, 0.042, 0.078], 0.045),
    T(ell('spine1', [0.025, 0.0, 0], [0.1, 0.07, 0.155], 0.04), 'waist'),
    ...both([
      cone('thighR', [0, -0.02, 0], [0, -0.4, 0], 0.1, 0.086, 0.045),
      ell('thighR', [0.02, -0.17, 0], [0.088, 0.16, 0.086], 0.03),
      ell('shinR', [0.03, -0.005, 0], [0.07, 0.075, 0.074], 0.035),
      cone('shinR', [0.006, 0.02, 0], [0.002, -0.078, 0], 0.088, 0.087, 0.03),
      // creases across the hip where the leg folds up, at the knee, and long ones down the leg
      folds('thighR', [0, 0.02, 0], [0, -0.2, 0], { amp: 0.0065, lam: 0.045, wob: 0.9, R: 0.14, face: [0, 85], phase: 0.6 }),
      folds('thighR', [0, -0.25, 0], [0, -0.47, 0], { amp: 0.0055, lam: 0.042, wob: 1.0, R: 0.13, phase: 2.1 }),
      folds('thighR', [0, -0.05, 0], [0, -0.43, 0], { amp: 0.0045, n: 5, wob: 0.6, R: 0.13, t0: 0.1, phase: 1.3 }),
      folds('pelvis', [0.06, -0.02, 0.05], [-0.01, -0.13, 0.03], { amp: 0.004, lam: 0.035, wob: 0.6, R: 0.08, phase: 0.2 }),
    ]),
    // the inside of the leg cut closer above the knee, where the knees pass the saddle's nose
    ...both([cut(box('thighR', [0, -0.34, -0.13], [0.15, 0.15, 0.055], 0.002), 0.03)]),
    // the hem a hand below the knee, and the top of the waistband under the jersey
    ...both([cut(box('shinR', [0, -0.16, 0], [0.14, 0.1, 0.1], 0.002), 0.012)]),
    cut(box('spine1', [0, 0.21, 0], [0.26, 0.15, 0.26], 0.002), 0.004),
  ];

  // ---- right leg below the shorts: the sock over the calf and down into the shoe
  const calf = [cone('shinR', [0, -0.02, 0], [0, -0.38, 0], 0.057, 0.042, 0.02), ell('shinR', [-0.032, -0.125, 0], [0.059, 0.105, 0.056], 0.035)];
  const leg = [
    ...calf.map((c) => T(c, 'sock')),
    T(ell('footR', [-0.006, 0.004, 0], [0.043, 0.047, 0.037], 0.02), 'sock'),
    cut(box('shinR', [0, 0.21, 0], [0.13, 0.12, 0.11], 0.002), 0.004),
  ];
  // the knee pad: a hard shell over the knee cap and the top of the shin in a lighter charcoal, its lower half out below the shorts, on
  // a dark sleeve that is the calf 6 mm out (so the sock never shows through it) down to a light strap a hand under the knee
  const pad = [
    T(box('shinR', [0.05, -0.055, 0], [0.026, 0.11, 0.058], 0.016, 0.006, [0, 0, 4]), 'pad'),
    T(ell('shinR', [0.05, 0.012, 0], [0.036, 0.056, 0.058], 0.012), 'pad'),
    ...calf.map((c) => T(c.kind === 1 ? { ...c, ra: c.ra + 0.006, rb: c.rb + 0.006 } : { ...c, r: c.r.map((v) => v + 0.006) }, 'padSleeve')),
    cut(box('shinR', [0, 0.21, 0], [0.13, 0.12, 0.11], 0.002), 0.004),
    cut(box('shinR', [0, -0.3, 0], [0.13, 0.1, 0.11], 0.002), 0.004),
  ];

  // ---- right glove, closed round the bar along Z through the grip point, index finger free in front for the lever
  const knuckle = [hx, d.fingers[1] + 0.014, 0];
  const fo = d.fingers;
  const toFingers = (c) => ({ ...c, bone: 'fingersR', a: [c.a[0] - fo[0], c.a[1] - fo[1], c.a[2] - fo[2]], b: [c.b[0] - fo[0], c.b[1] - fo[1], c.b[2] - fo[2]] });
  const glove = [
    // the short gauntlet, its top inside the sleeve's cuff
    T(cone('forearmR', [0.2, 0, 0], [0.245, 0.002, 0], 0.03, 0.031, 0.008), 'cuff'),
    T(cone('forearmR', [0.24, 0.002, 0], [0.262, 0.004, 0], 0.032, 0.03, 0.012), 'glove'),
    T(box('handR', [0.044, 0.014, 0.004], [0.04, 0.0105, 0.04], 0.01, 0.012, [0, 0, -6]), 'glove'),
    // the padded knuckle plate on the back of the hand
    T(box('handR', [0.05, 0.022, 0.006], [0.024, 0.005, 0.032], 0.0045, 0.005, [0, 0, -8]), 'knuckle'),
    T(ell('handR', [0.03, 0.0, -0.022], [0.032, 0.02, 0.018], 0.01), 'glove'),
    T(ell('handR', [0.03, 0.002, 0.024], [0.034, 0.018, 0.016], 0.01), 'glove'),
    // three fingers round the grip, apart enough to leave a groove between them, their tips tucked under and behind it
    ...[
      ...fingerArc('handR', G, -0.0055, 72, -195, 0.0088, 6),
      ...fingerArc('handR', G, 0.0155, 74, -195, 0.0086, 6),
      ...fingerArc('handR', G, 0.0365, 78, -188, 0.008, 6),
      cone('handR', [knuckle[0] - 0.004, knuckle[1], -0.0055], [G[0] + 0.02, G[1] + 0.018, -0.0055], 0.0095, 0.0088, 0.003),
      cone('handR', [knuckle[0] - 0.006, knuckle[1] - 0.002, 0.0155], [G[0] + 0.02, G[1] + 0.019, 0.0155], 0.0092, 0.0086, 0.003),
      cone('handR', [knuckle[0] - 0.008, knuckle[1] - 0.004, 0.0365], [G[0] + 0.019, G[1] + 0.02, 0.0365], 0.0086, 0.008, 0.003),
    ].map(toFingers).map((s) => T(s, 'glove')),
    T(cone('indexR', [-0.002, 0.012, 0.0], [0.03, 0.006, -0.002], 0.0102, 0.0094, 0.006), 'glove'),
    T(cone('indexR', [0.03, 0.006, -0.002], [0.047, -0.014, -0.003], 0.0094, 0.0088, 0.004), 'glove'),
    T(cone('indexR', [0.047, -0.014, -0.003], [0.043, -0.035, -0.003], 0.0088, 0.008, 0.004), 'glove'),
    T(cone('thumbR', [0, 0, 0], [0.028, -0.022, -0.004], 0.014, 0.011, 0.008), 'glove'),
    T(cone('thumbR', [0.028, -0.022, -0.004], [0.052, -0.026, 0.006], 0.011, 0.0095, 0.005), 'glove'),
    T(cone('thumbR', [0.052, -0.026, 0.006], [0.068, -0.022, 0.014], 0.0095, 0.0088, 0.004), 'glove'),
    // the bar runs through the fist
    cut(cone('handR', [G[0], G[1], -0.2], [G[0], G[1], 0.2], GRIP_R - 0.0012, GRIP_R - 0.0012), 0.002),
    // the gauntlet's end is square
    keep(plane('forearmR', [-1, 0, 0], -0.2), 0.002),
  ];

  // ---- right shoe: a flat-soled enduro shoe, chunky: a firm toe box with a rounded cap, a raised heel counter and a strap over the
  // laces, on a gum sole that follows the upper's outline a few millimetres proud
  const upper = [
    box('footR', [0.15, sy + 0.036, 0.004], [0.072, 0.026, 0.05], 0.024, 0.02),
    box('footR', [0.06, sy + 0.046, 0.002], [0.07, 0.036, 0.054], 0.03, 0.02),
    ell('footR', [-0.036, sy + 0.05, 0], [0.052, 0.05, 0.048], 0.02),
  ];
  const shoe = [
    ...upper.map((u) => T(u, 'shoe')),
    T(cone('footR', [-0.012, sy + 0.075, 0], [-0.016, 0.022, 0], 0.048, 0.043, 0.02), 'shoe'),
    // the heel counter, a firm cup round the back
    T(ell('footR', [-0.05, sy + 0.05, 0], [0.04, 0.042, 0.046], 0.015), 'shoe'),
    T(box('footR', [0.075, sy + 0.08, 0], [0.019, 0.012, 0.059], 0.009, 0.004, [0, 0, -24]), 'shoeStrap'),
    // the upper ends inside the sole, and at the ankle
    keep(plane('footR', [0, -1, 0], -(sy + 0.012)), 0.002),
    keep(plane('footR', [0, 1, 0], 0.03), 0.006),
  ];
  // the sole on its own, so its rubber meets the dark upper on a sharp line: the upper's outline 3 mm out, 1.5 cm deep, flat under the cleat
  const sole = [
    T(band('footR', [0.14, sy + 0.0075, 0.004], 0.084, 0.054, 0.0075, 0.003), 'sole'),
    T(box('footR', [0.03, sy + 0.0075, 0.002], [0.06, 0.0075, 0.056], 0.005), 'sole'),
    T(band('footR', [-0.035, sy + 0.0075, 0], 0.056, 0.05, 0.0075, 0.003), 'sole'),
    // the rubber wraps up over the toe and round the heel
    T(ell('footR', [0.198, sy + 0.017, 0.004], [0.026, 0.017, 0.05], 0.008), 'sole'),
    T(ell('footR', [-0.064, sy + 0.017, 0], [0.022, 0.014, 0.044], 0.006), 'sole'),
    keep(plane('footR', [0, -1, 0], d.ankle), 0.002),
  ];

  // ---- helmet: a full-face shell little bigger than the head: a round dome, cheek pieces down the sides, a wide eye port framed by a
  // lip with the goggles in it, the face dark in the opening under them, a narrow chin bar that juts forward from the cheeks to a point
  // ahead of the mouth, a peak over the port; the lower edge nearly level, over the nape
  const H = HELMET;
  const shell = [
    // the dome, 2 cm over the crown, longer than it is wide or tall
    T(ell('head', [-0.004, 0.094, 0], [0.128, 0.112, 0.106], 0.03, [0, 0, 5]), 'shell'),
    // the lower shell over the nape and down the cheeks; its front stops at the face opening
    T(ell('head', [0.03, -0.01, 0], [0.14, 0.085, 0.09], 0.04, [0, 0, -10]), 'shell'),
  ];
  const helmet = [
    ...shell,
    // the lip round the eye port, a centimetre proud of the shell at its sides
    T(band('head', [0.03, 0.072, 0], 0.105, 0.1, 0.046, 0.014, 0.012), 'shell'),
    // the chin bar: from each cheek forward and down to a point well ahead of the mouth, a bar about 5 cm tall
    T(ell('head', [0.085, -0.045, 0], [0.11, 0.03, 0.072], 0.03), 'chin'),
    // the face opening under the goggles, wide and dark inside: the face in the helmet's shadow
    T(cut(box('head', HF(H.face), H.face.slice(3, 6), H.face[6]), 0.01), 'liner'),
    // the eye port, framed by the shell round the goggles
    T(cut(box('head', HF(H.port), H.port.slice(3, 6), H.port[6]), 0.008), 'liner'),
    // two short vents in the front of the chin bar
    ...both([T(cut(box('head', HF(H.vent), H.vent.slice(3, 6), H.vent[6]), 0.003), 'vent')]),
    // two slim vents over the crown, running fore and aft
    ...both([T(cut(box('head', [-0.01, 0.2, 0.035], [0.035, 0.012, 0.0055], 0.005), 0.003), 'vent')]),
    // the peak over the eye port, in the shell's colour, 5 cm past the brow and tilted up
    T(band('head', [0.1, 0.122, 0], 0.075, 0.082, 0.004, 0.004, 0.022, [0, 0, 10]), 'shell'),
    // the opening for the neck, and the lower edge
    T(cut(ell('head', [0.035, -0.1, 0], [0.1, 0.072, 0.07]), 0.012), 'liner'),
    keep(plane('head', [-H.edge[0], -1, 0], H.edge[1]), 0.008),
  ];

  // ---- goggles: a wide frame in the eye port, its ends inside the shell, with a notch over the nose; the lens is drawn per pixel on
  // its front (figure.js)
  const goggles = [
    T(band('head', [-0.004, 0.07, 0], 0.148, 0.1, 0.027, 0.011), 'frame'),
    cut(ell('head', [0.15, 0.04, 0], [0.03, 0.018, 0.02]), 0.008),
    keep(plane('head', [-1, 0, 0], -0.05), 0.004),
  ];
  // the strap round the back of the shell, 4 mm proud of it, from behind the port's lip
  const strap = [
    ...shell.map((s) => T({ ...s, r: s.r.map((v) => v + 0.0045) }, 'strap')),
    keep(plane('head', [0.1, 1, 0], 0.09), 0.002),
    keep(plane('head', [-0.1, -1, 0], -0.054), 0.002),
    keep(plane('head', [1, 0, 0], 0.04), 0.004),
  ];

  return [
    { name: 'jersey', shapes: jersey, falloff: 0.03, tone: 'jersey', material: 0, smooth: 6 },
    { name: 'shorts', shapes: shorts, falloff: 0.03, tone: 'shorts', material: 0, smooth: 6 },
    { name: 'leg', shapes: leg, falloff: 0.02, tone: 'sock', material: 0, side: 1, twin: true, smooth: 2 },
    { name: 'pad', shapes: pad, falloff: 0.02, tone: 'pad', material: 0, side: 1, twin: true, rigid: 'shinR' },
    { name: 'glove', shapes: glove, falloff: 0.006, tone: 'glove', material: 0, side: 1, twin: true },
    { name: 'shoe', shapes: shoe, falloff: 0.012, tone: 'shoe', material: 0, side: 1, twin: true },
    { name: 'sole', shapes: sole, falloff: 0.012, tone: 'sole', material: 0, side: 1, twin: true, rigid: 'footR' },
    { name: 'helmet', shapes: helmet, falloff: 0.02, tone: 'shell', material: 1, rigid: 'head', paint: HELMET_PAINT },
    { name: 'goggles', shapes: goggles, falloff: 0.02, tone: 'frame', material: 1, rigid: 'head', paint: GOGGLE_PAINT },
    { name: 'strap', shapes: strap, falloff: 0.02, tone: 'strap', material: 1, rigid: 'head' },
  ];
}

// ------------------------------------------------------------------ colour
const srgb = (hex) => [0, 1, 2].map((k) => {
  const c = ((hex >> (16 - 8 * k)) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const LIN = TONE_NAMES.map((n) => srgb(TONES[n].c));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The tone of a vertex from the forms nearest it (two forms that meet blend over a few millimetres), then the garment's own
// markings: panels and piping on the jersey, the waistband, the stripe and vents of the helmet, the lens and its frame.
function toneMix(surf, recs, per, local, out) {
  // nearest and second nearest form of another tone; a form with no tone of its own wears the garment's
  const base = TONE_NAMES.indexOf(surf.tone);
  let ta = base;
  let tb = base;
  let da = Infinity;
  let db = Infinity;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.op === 3 || (r.op !== 0 && r.toneIndex < 0)) continue;
    const ti = r.toneIndex < 0 ? base : r.toneIndex;
    const dist = Math.abs(per[i]);
    if (dist < da) {
      if (ti !== ta) {
        tb = ta;
        db = da;
      }
      ta = ti;
      da = dist;
    } else if (dist < db && ti !== ta) {
      tb = ti;
      db = dist;
    }
  }
  const w = 0.5 + 0.5 * smooth(0, 0.004, db - da);
  const mixes = [[ta, w], [tb, 1 - w]];
  return paintMarks(surf, local, mixes, out);
}

// mixes: [toneIndex, weight] pairs; markings move weight to other tones; out: colour then look (roughness, metalness, knit)
function paintMarks(surf, local, mixes, out) {
  const add = (name, t) => {
    if (t <= 0) return;
    const i = TONE_NAMES.indexOf(name);
    for (const m of mixes) m[1] *= 1 - t;
    mixes.push([i, t]);
  };
  switch (surf.name) {
    case 'jersey': {
      // the side panels and their piping are drawn per pixel from the panel mask (figure.js); here the cuff band and the collar's line
      for (const side of ['R', 'L']) {
        const f = local('forearm' + side);
        if (f[0] > 0.17 && Math.hypot(f[1], f[2]) < 0.09) add('panel', smooth(0.17, 0.18, f[0]));
      }
      break;
    }
    case 'pad': {
      // the strap round the foot of the sleeve
      const sh = local('shinR');
      add('padStrap', smooth(0.011, 0.007, Math.abs(sh[1] + 0.185)));
      break;
    }
    case 'shorts': {
      const s1 = local('spine1');
      add('waist', smooth(-0.03, -0.015, s1[1]));
      break;
    }
    case 'glove': {
      const f = local('forearmR');
      // a purple tab on the gauntlet's strap
      const tab = smooth(0.005, 0.0, Math.abs(f[0] - 0.24)) * smooth(-0.005, 0.01, f[1]) * smooth(0.03, 0.02, Math.abs(f[2]));
      add('piping', tab);
      break;
    }
    case 'helmet': {
      const h = local('head');
      // the lower edge: a dark rubber rim round the opening
      add('rim', smooth(0.009, 0.004, h[1] + HELMET.edge[0] * h[0] + HELMET.edge[1]));
      break;
    }
    default:
      break;
  }
  let sum = 0;
  out.fill(0);
  for (const [i, w] of mixes) {
    if (w <= 0) continue;
    const c = LIN[i];
    const t = TONES[TONE_NAMES[i]];
    out[0] += c[0] * w;
    out[1] += c[1] * w;
    out[2] += c[2] * w;
    out[3] += t.r * w;
    out[4] += t.m * w;
    out[5] += t.k * w;
    sum += w;
  }
  for (let k = 0; k < 6; k++) out[k] /= sum || 1;
  return out;
}

// how open a point is: 1 in the open, less in its creases (the garment's own field sampled along the normal)
function openness(fields, p, n, h) {
  let o = 0;
  let wsum = 0;
  for (let i = 1; i <= 3; i++) {
    const s = h * 1.4 * i;
    const x = p[0] + n[0] * s;
    const y = p[1] + n[1] * s;
    const z = p[2] + n[2] * s;
    let d = Infinity;
    for (const f of fields) {
      if (x < f.lo[0] - s || y < f.lo[1] - s || z < f.lo[2] - s || x > f.hi[0] + s || y > f.hi[1] + s || z > f.hi[2] + s) continue;
      const v = field(f.F, x, y, z, null);
      if (v < d) d = v;
    }
    const w = 1 / i;
    o += w * Math.max(0, Math.min(1, d / s));
    wsum += w;
  }
  return o / wsum;
}

// ------------------------------------------------------------------ build
// Triangles per surface and tier after decimation (twin surfaces: per side); the fine grid gives each two to four times as many.
export const TARGETS = {
  desktop: { jersey: 4000, shorts: 2200, leg: 240, pad: 300, glove: 460, shoe: 280, sole: 180, helmet: 1700, goggles: 400, strap: 160 },
  phone: { jersey: 3600, shorts: 2000, leg: 220, pad: 280, glove: 430, shoe: 250, sole: 170, helmet: 1500, goggles: 360, strap: 140 },
  low: { jersey: 1700, shorts: 950, leg: 100, pad: 130, glove: 220, shoe: 110, sole: 70, helmet: 700, goggles: 160, strap: 60 },
  // what casts into the sun's map: the outline only
  shadow: { jersey: 480, shorts: 300, leg: 40, pad: 40, glove: 50, shoe: 50, helmet: 200 },
};
// The outline that casts the rider's shadow stands this far inside the figure, so the figure does not shade itself with it.
const SHADOW_INSET = 0.006;
// Grid cell per surface and tier for the fine mesh, metres.
export const CELLS = {
  desktop: { jersey: 0.014, shorts: 0.014, leg: 0.009, pad: 0.008, glove: 0.006, shoe: 0.0075, sole: 0.006, helmet: 0.006, goggles: 0.0045, strap: 0.0045 },
  phone: { jersey: 0.015, shorts: 0.015, leg: 0.01, pad: 0.0085, glove: 0.0068, shoe: 0.008, sole: 0.0065, helmet: 0.0065, goggles: 0.005, strap: 0.005 },
  low: { jersey: 0.02, shorts: 0.02, leg: 0.013, pad: 0.011, glove: 0.008, shoe: 0.01, sole: 0.008, helmet: 0.009, goggles: 0.007, strap: 0.007 },
  shadow: { jersey: 0.026, shorts: 0.026, leg: 0.016, pad: 0.014, glove: 0.009, shoe: 0.013, helmet: 0.012 },
};
const JOINTS = ['thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR', 'neck', 'spine1'];

// built shapes by skeleton dimensions and tier: a second entry to the trail takes them as they are
const built = new WeakMap();

// The whole figure for a tier in steps: a generator that yields after at most a few ms of work and returns the arrays, ready for a
// BufferGeometry; groups: [{ start, count, material }]; look: roughness, metalness, knit and the jersey's panel mask per vertex; seam: the arc
// length from the front seam of the jersey's side panels.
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
    return 1 + 2 * Math.exp(-best / (0.07 * 0.07));
  };
  const twin = skeleton.bones.map((b) => (/R$/.test(b.name) ? skeleton.index[b.name.replace(/R$/, 'L')] : b.index));
  const inverse = skeleton.bones.map((b) => {
    const q = bind.wq[b.index];
    return [-q[0], -q[1], -q[2], q[3]];
  });
  const Pos = [];
  const Nor = [];
  const Col = [];
  const Look = [];
  const Seam = [];
  const SI = [];
  const SW = [];
  const idx = [[], []];
  const parts = {};
  const g = [0, 0, 0];
  const p = [0, 0, 0];
  const paint = new Float64Array(6);
  const stages = { grid: 0, project: 0, decimate: 0, attributes: 0, fine: 0 };
  for (let s = 0; s < all.length; s++) {
    const surf = all[s];
    tk.progress = s / all.length;
    const ts = now();
    const { recs, F } = compile(surf.shapes, skeleton, bind, TONE_NAMES, name === 'shadow' ? SHADOW_INSET : 0);
    if (due(tk)) yield* pause(tk);
    const h = CELLS[name][surf.name];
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
    const nv = pos.length / 3;
    const per = new Float64Array(recs.length);
    const bones = [...new Set(recs.filter((r) => r.op === 0).map((r) => r.bi))];
    const slot = recs.map((r) => (r.op === 0 ? bones.indexOf(r.bi) : -1));
    const near = new Float64Array(bones.length);
    // weights per vertex and bone before they are smoothed over the mesh
    const W = new Float64Array(nv * bones.length);
    const rigid = surf.rigid ? skeleton.index[surf.rigid] : -1;
    // the creases are shaded from the garment's own field: another garment's place differs from pose to pose
    const own = [{ F, lo: [-Infinity, -Infinity, -Infinity], hi: [Infinity, Infinity, Infinity] }];
    // every loop over the vertices runs in a plain function (rows in sdf.js), not in this generator, which would box its numbers
    yield* rows(nv, (v) => {
      const x = pos[v * 3];
      const y = pos[v * 3 + 1];
      const z = pos[v * 3 + 2];
      field(F, x, y, z, per);
      gradient(F, x, y, z, h * 0.12, g);
      near.fill(Infinity);
      for (let i = 0; i < recs.length; i++) if (slot[i] >= 0 && per[i] < near[slot[i]]) near[slot[i]] = per[i];
      let sum = 0;
      for (let b = 0; b < bones.length; b++) sum += W[v * bones.length + b] = Math.exp((-2 * Math.max(0, near[b])) / surf.falloff);
      for (let b = 0; b < bones.length; b++) W[v * bones.length + b] /= sum || 1;
      p[0] = x;
      p[1] = y;
      p[2] = z;
      const occl = openness(own, p, g, Math.max(h, 0.008));
      const local = (bone) => {
        const bi = skeleton.index[bone];
        const t = bind.wp[bi];
        return qrot(inverse[bi], [x - t[0], y - t[1], z - t[2]]);
      };
      toneMix(surf, recs, per, local, paint);
      const shade = 0.72 + 0.28 * occl;
      Col.push(paint[0] * shade, paint[1] * shade, paint[2] * shade);
      Look.push(paint[3], paint[4], paint[5], surf.paint || 0);
      Seam.push(0);
      Pos.push(x, y, z);
      Nor.push(g[0], g[1], g[2]);
    }, tk);
    // weights smoothed across the joints over the mesh's own neighbours, so a bend shares out its turn and nothing tears
    if (surf.smooth && bones.length > 1) {
      const adj = adjacency(nv, tris);
      if (due(tk)) yield* pause(tk);
      const nb = bones.length;
      const next = new Float64Array(W.length);
      for (let it = 0; it < surf.smooth; it++) {
        yield* rows(nv, (v) => {
          const s0 = adj.start[v];
          const s1 = adj.start[v + 1];
          const cnt = s1 - s0;
          for (let b = 0; b < nb; b++) {
            let acc = 0;
            for (let e = s0; e < s1; e++) acc += W[adj.list[e] * nb + b];
            next[v * nb + b] = cnt ? 0.5 * W[v * nb + b] + (0.5 * acc) / cnt : W[v * nb + b];
          }
        }, tk);
        W.set(next);
      }
    }
    // the jersey's panels follow the trunk and the collar: the mask is the weight of their bones, so the sleeves keep their own colour
    if (surf.name === 'jersey') {
      const trunk = bones.map((b) => ['pelvis', 'spine1', 'spine2', 'clavicleL', 'clavicleR', 'neck'].includes(skeleton.bones[b].name));
      const spineBones = ['pelvis', 'spine1', 'spine2'].map((b) => skeleton.index[b]);
      yield* rows(nv, (v) => {
        let m = 0;
        for (let b = 0; b < bones.length; b++) if (trunk[b]) m += W[v * bones.length + b];
        // the shader ends the side panels under the arm, per pixel in the chest's space
        // 0.02 at least, so the shader tells the sleeves from the other garments
        Look[(base + v) * 4 + 3] = 0.02 + 0.98 * smooth(0.35, 0.8, m);
        // the side seam by the angle round the trunk (0 at the chest, pi at the back), in the frames of the trunk's bones by weight;
        // as an arc length, so the shader draws the seam and its piping a constant width
        let ang = 0;
        let wt = 0;
        for (const tb of spineBones) {
          const k = bones.indexOf(tb);
          if (k < 0) continue;
          const t = bind.wp[tb];
          const l = qrot(inverse[tb], [pos[v * 3] - t[0], pos[v * 3 + 1] - t[1], pos[v * 3 + 2] - t[2]]);
          ang += W[v * bones.length + k] * Math.atan2(Math.abs(l[2]), l[0]);
          wt += W[v * bones.length + k];
        }
        Seam[base + v] = ((wt > 1e-6 ? ang / wt : Math.PI) - SEAM) * 0.16;
      }, tk);
    }
    yield* rows(nv, (v) => {
      if (rigid >= 0) {
        SI.push(rigid, 0, 0, 0);
        SW.push(1, 0, 0, 0);
        return;
      }
      // the four strongest
      const at = SI.length;
      let sum = 0;
      const taken = [];
      for (let k = 0; k < 4; k++) {
        let m = -1;
        for (let b = 0; b < bones.length; b++) if (!taken.includes(b) && (m < 0 || W[v * bones.length + b] > W[v * bones.length + m])) m = b;
        if (m < 0 || W[v * bones.length + m] < 1e-4) {
          SI.push(0);
          SW.push(0);
          continue;
        }
        taken.push(m);
        SI.push(bones[m]);
        SW.push(W[v * bones.length + m]);
        sum += W[v * bones.length + m];
      }
      for (let k = 0; k < 4; k++) SW[at + k] /= sum || 1;
    }, tk);
    for (const t of tris) idx[surf.material].push(base + t);
    parts[surf.name] = (parts[surf.name] || 0) + tris.length / 3;
    // the left side's glove, leg and shoe: the right ones in the mirror (z negated, the winding turned, the bones swapped)
    if (surf.twin) {
      const end = Pos.length / 3;
      yield* rows(end - base, (i) => {
        const v = base + i;
        Pos.push(Pos[v * 3], Pos[v * 3 + 1], -Pos[v * 3 + 2]);
        Nor.push(Nor[v * 3], Nor[v * 3 + 1], -Nor[v * 3 + 2]);
        Col.push(Col[v * 3], Col[v * 3 + 1], Col[v * 3 + 2]);
        Look.push(Look[v * 4], Look[v * 4 + 1], Look[v * 4 + 2], Look[v * 4 + 3]);
        Seam.push(Seam[v]);
        for (let k = 0; k < 4; k++) {
          SI.push(twin[SI[v * 4 + k]]);
          SW.push(SW[v * 4 + k]);
        }
      }, tk);
      for (let t = 0; t < tris.length; t += 3) idx[surf.material].push(end + tris[t], end + tris[t + 2], end + tris[t + 1]);
      parts[surf.name] += tris.length / 3;
    }
    stages.attributes += now() - tc;
    stages[surf.name] = now() - ts;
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
    color: new Float32Array(Col.map((c) => Math.min(1, Math.max(0, c)))),
    look: new Float32Array(Look),
    seam: new Float32Array(Seam),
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

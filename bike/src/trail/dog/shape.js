// Owner: fiona look. The dog as plain arrays: her skin as one field of rounded forms polygonised in two pieces (head; body, legs and tail), her ears, eyes,
// tongue and collar as surfaces of their own, and her coat as a table of painted volumes that the figure's shader and coatAt() both read.

import { ell, cone, box, band, plane, cut, keep, both, compile, field, gradient, polygonise, project, decimate, adjacency, rows, qmul, qaxis, qrot, now, due, pause } from '../rider/sdf.js';
import { restWorld, HEAD_SCALE, TONGUE_HANG } from './skeleton.js';

// ------------------------------------------------------------------ bind pose
// The mesh is made standing as the rest pose, with the mouth open as far as DIMS.jawOpen: happy is how she is seen most.
export function bindPose(skeleton) {
  const n = skeleton.count;
  const q = new Float64Array(n * 4);
  const wp = [];
  const wq = [];
  for (const b of skeleton.bones) {
    const lq = b.name === 'jaw' ? qaxis([0, 0, 1], (-skeleton.dims.jawOpen * 180) / Math.PI) : [0, 0, 0, 1];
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

// ------------------------------------------------------------------ the coat
// Colours (sRGB) and how each takes the light: roughness r, how much it is fur f (1 fur, 0 bare: nose leather, lips, the inside of the mouth).
export const TONES = {
  white: { c: 0xefebe2, r: 0.9, f: 1 },
  black: { c: 0x141211, r: 0.68, f: 1 },
  tan: { c: 0xc59e71, r: 0.88, f: 1 },
  cream: { c: 0xe2cfab, r: 0.9, f: 1 },
  // tan with brown in it, as down the back of her hind legs
  fawn: { c: 0x8a7159, r: 0.88, f: 1 },
  grey: { c: 0xa29b92, r: 0.85, f: 1 },
  frost: { c: 0xc4c1bb, r: 0.85, f: 1 },
  tick: { c: 0x2c2420, r: 0.8, f: 1 },
  cheek: { c: 0x46382b, r: 0.85, f: 1 },
  nose: { c: 0x070708, r: 0.68, f: 0 },
  lip: { c: 0x0e0c0d, r: 0.78, f: 0 },
  // the wet black skin of the lower lip's rim and under the upper lip: as rough as the nose, so the figure keeps it as it keeps the leather
  rim: { c: 0x0b0a0b, r: 0.68, f: 0 },
  mouth: { c: 0x52272f, r: 0.6, f: 0 },
  tongue: { c: 0xc8707c, r: 0.42, f: 0 },
  tooth: { c: 0xe9e3d2, r: 0.35, f: 0 },
  eye: { c: 0x1c120d, r: 0.14, f: 0 },
  amber: { c: 0x553c2c, r: 0.14, f: 0 },
  lid: { c: 0x070707, r: 0.95, f: 0 },
  collar: { c: 0x918837, r: 0.92, f: 0 },
  steel: { c: 0x5f605e, r: 0.3, f: 0 },
  sun: { c: 0xa07924, r: 0.92, f: 0 },
  line: { c: 0x301d12, r: 0.92, f: 0 },
  flame: { c: 0x6f341f, r: 0.92, f: 0 },
  plastic: { c: 0x0e0e0f, r: 0.45, f: 0 },
};
export const TONE_NAMES = Object.keys(TONES);

// what a vertex is, in dogLook.x: the coat is painted per pixel on fur; an ear is black whatever lies under it; an eye is drawn on
// its cap; the collar's band is drawn round its ring; what hangs on it and all the rest wear their vertex colour
export const PART = { fur: 0, ear: 1, eye: 2, plain: 3, band: 4, fitting: 5 };

// The head is laid out along its own axis, from the back of the skull to the tip of the nose: the axis starts at AXIS.o in the head's
// space and dips by AXIS.tilt (degrees) in the rest pose. u runs along it, v up from it.
const HS = HEAD_SCALE;
export const AXIS = { o: [-0.012 * HS, 0.03 * HS], tilt: 10 };
const TC = Math.cos((AXIS.tilt * Math.PI) / 180);
const TS = Math.sin((AXIS.tilt * Math.PI) / 180);
// a place on the head given along its axis at the size the head is written at, in the head's space at her head's size
export const onHead = (u, v, z = 0) => [AXIS.o[0] + HS * (u * TC + v * TS), AXIS.o[1] + HS * (-u * TS + v * TC), HS * z];

// The eye as drawn on its cap, out along axis: the radius of the ball, how thick the lids lie over it, how far the ball's face lies behind
// the eye point, how far the cap stands off the ball and the skin, and its radius across,
// the lids' opening as half width and half heights up and down, how far the outer corner sits above the inner (per m across), the dark rim's
// width as a share of the opening, the iris and pupil radii, the catch light as [across, up, radius], what shows of the ball beside the iris (linear).
// The most that the sun and its sheen add to black hair (linear, before the tone curve): in full sun black hair is still black.
// The figure and its strands hold to the same number.
export const DARK_MOST = 0.03;
// Short black hair is satin: broad soft folds run back through it, so long and so wide (m), where it lies so much steeper or flatter (sine). Its strands
// and the skin between them have the same ones.
export const FOLD = { long: 0.06, wide: 0.024, much: 0.3 };
// The hollow of the mouth in the head's design frame, millimetres: cut from the skin, painted and shaded from the same numbers.
export const MOUTH = { c: [101, -42, 0], r: [37, 16, 24], shade: 0.72 };
// The tongue's blade: where it bends over the lower front teeth (design frame, jaw shut), how far it hangs as the mesh is made
// (degrees about Z, and the same as a direction), and how much darker the tongue's root is in the shade of the mouth.
// A nostril: the round opening in the front of the nose leather (head frame, design millimetres, her right side), and how dark its inside is
export const NOSTRIL = { c: [155, 4, 9.4], r: [6, 4.3, 4.6], rim: 153.6, deep: 2.6, shade: 0.85 };
export const TONGUE = { bend: [135.5, -21.6], hang: -TONGUE_HANG, dir: [Math.cos((TONGUE_HANG * Math.PI) / 180), -Math.sin((TONGUE_HANG * Math.PI) / 180)], root: 0.5 };
export const EYE = {
  axis: [0.906, -0.07, 0.423], ball: 0.0165 * HS, lid: 0.0026 * HS, sunk: 0.00045 * HS, lift: 0.00045 * HS, tuck: 0.0009 * HS, cap: 0.015 * HS,
  // the opening: half width toward the outer corner, height above and below the iris's centre; `inner` is the half width toward the
  // nose, where the corner is drawn out. The iris is smaller than the opening: it shows whole, with a dark corner each side of it
  open: [0.0098 * HS, 0.0078 * HS, 0.0078 * HS], inner: 0.0104 * HS, slant: -0.18, rim: 0.2, iris: 0.0078 * HS, pupil: 0.0046 * HS,
  // the window in her eye: large and soft, above the pupil; the upper lid's shade: how deep, and down to where (share of the upper half)
  light: [0.0016 * HS, 0.0026 * HS, 0.002 * HS], white: [0.055, 0.032, 0.027], shade: [0.3, -0.3],
  // a lid that has closed over the eye: her short black coat (linear), and the half width of the line where the lashes meet
  shut: [0.005, 0.0045, 0.0045], lash: 0.0005 * HS,
};

// Painted volumes in model space at the bind pose, later layers over earlier: ellipsoids (centre, radii, degrees about Z; m mirrored in z) less the cut ones.
// a: opacity, edge: half width of the soft border, rag: how far noise moves it so no patch has a drawn outline, speck: [scale, level] for dots only,
// streak: [scale across, scale along, level] with dir, the way the hair lies there, for single pale hairs among the dark. own: it lies over the
// baked coat as well, which is too coarse for it or holds its shade: the skin and the strands both wear the painted colour there. fine: it is no
// larger than a hair is long, and what lies in it wears it, wherever it is rooted.
export function coatLayers(skeleton) {
  const rest = restWorld(skeleton);
  const hj = rest.head;
  const d = skeleton.dims;
  const A = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    const q = [hj[0] + p[0], hj[1] + p[1], p[2]];
    q.head = true;
    return q;
  };
  // the same on the lower jaw, which the bind pose holds open
  const jc = Math.cos(-d.jawOpen);
  const js = Math.sin(-d.jawOpen);
  const J = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    const x = p[0] - d.jaw[0];
    const y = p[1] - d.jaw[1];
    const q = [hj[0] + d.jaw[0] + x * jc - y * js, hj[1] + d.jaw[1] + x * js + y * jc, p[2]];
    q.head = true;
    return q;
  };
  const E = (c, r, rot = 0, m = false) => ({ c, r: c.head ? r.map((v) => v * HS) : r, rot, m });
  const M = (c, r, rot = 0) => E(c, r, rot, true);
  const tilt = -AXIS.tilt;
  const drop = tilt - (d.jawOpen * 180) / Math.PI;
  // the same for a place given in the head bone's frame at the design size, millimetres: on the head, and on the jaw as the bind pose holds it
  const k = 0.001 * HS;
  const EB = (c, r, rot = 0) => E([hj[0] + c[0] * k, hj[1] + c[1] * k, c[2] * k], r.map((v) => v * k), rot);
  const EJ = (c, r, rot = 0) => {
    const x = c[0] * k - d.jaw[0];
    const y = c[1] * k - d.jaw[1];
    return E([hj[0] + d.jaw[0] + x * jc - y * js, hj[1] + d.jaw[1] + x * js + y * jc, c[2] * k], r.map((v) => v * k), rot - (d.jawOpen * 180) / Math.PI);
  };
  // a volume about the neck, so far over the collar's middle, ahead of it and to her right, its radii along the collar's own axes
  const ring = collarRing(skeleton);
  const ROUND = (up, r, ahead = 0, z = 0) => E([0, 1, 2].map((i) => ring.c[i] + ring.a[i] * up + ring.b[i] * ahead + (i < 2 ? 0 : z)), r, COLLAR.turn);
  // the white of the nape: as wide as the neck at the collar, with straight sides to a soft point at the back of her skull, a little to her right of her
  // middle. What lies over one of its sides is a ball so large that it is flat there: so high over the collar at her middle, so steep, on which side
  const WEDGE = [ROUND(0.012, [0.05, 0.06, 0.07], -0.045)];
  const OVER = (high, steep, side) => ROUND(high + 2 / Math.hypot(1, steep), [2, 2, 2], 0, (side * 2 * steep) / Math.hypot(1, steep));
  const SIDES = [OVER(0.0314, 0.58, -1), OVER(0.0536, 1.28, 1), ROUND(-2.002, [2, 2, 2])];
  const TIP = ROUND(0.0315, [0.05, 0.0125, 0.0036], -0.05, 0.0105);
  // how far the white of her breast reaches round her left side, and back over her left upper arm
  // and how narrow it is higher up, between her black shoulders
  const BREAST = E([0.205, 0.154, -0.02], [0.08, 0.06, 0.058]);
  const BIB = E([0.205, 0.238, 0.002], [0.08, 0.078, 0.0435]);
  const ARM = [E([0.158, 0.16, -0.08], [0.045, 0.045, 0.03]), E([0.123, 0.193, -0.08], [0.019, 0.045, 0.03])];
  const line = neckLine(skeleton);
  // the joints of the hind legs and of the tail, that the marks of her rear half are written from; one drawn out between two places, so wide, and so deep to
  // both sides of z; the border of the tail's white, and its end
  const hk = d.hock;
  const SPAN = (a, b, wide, z, deep) => E([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], [Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, wide, deep], (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
  const tail = [d.tail, ...d.tailStep, d.tailTip].reduce((way, step) => [...way, way.length ? [0, 1].map((i) => way.at(-1)[i] + step[i]) : [...step]], []);
  const border = [0, 1].map((i) => tail[1][i] + 0.57 * (tail[2][i] - tail[1][i]));
  // one bar or fleck across a leg, so far round it and so high, turned about Z: each leg has its own, no two legs the same
  const BAR = (x, y, z, round, high, rot) => E([x, y, z], [round, high, round], rot);
  // a few dark hairs on the nape, so far over the collar's middle and to her right, so wide
  const FLECK = (up, z, r) => E([0, 1, 2].map((i) => (i < 2 ? ring.c[i] + ring.a[i] * up - ring.b[i] * 0.058 : z)), [0.02, r * 5, r], COLLAR.turn);
  // the outside of the lower jaw under its lip, as the bind pose holds it: no paint of the upper mouth reaches it
  const LOW = EJ([90, -53, 0], [80, 16, 60], 7);
  // the way the hair lies: up and back over the forehead and skull, back and down on the cheeks, forward down the muzzle
  const up = [-0.35, 0.94, 0];
  const back = [-0.8, -0.6, 0];
  return [
    {
      tone: 'black', edge: 0.004, rag: 0.009, shapes: [
        // the saddle: back and flanks from the withers to the tail root, the shoulders back to the elbows
        E([-0.03, 0.3, 0], [0.19, 0.135, 0.16]),
        M([0.112, 0.246, 0.06], [0.044, 0.092, 0.06], -13),
        // the back of the neck up to the skull, the skull and the face down to the stop, the cheeks beside the muzzle
        E(line.at(0.085, -0.014), [0.06, 0.045, 0.07], line.turn),
        E(A(0.055, 0.004), [0.082, 0.07, 0.078], tilt),
        M(A(0.092, -0.026, 0.034), [0.034, 0.03, 0.022], tilt),
        // the tail's inner half
        E([-0.236, 0.29, 0], [0.05, 0.04, 0.05], -8),
      ],
      cut: [
        // the white of the muzzle from the stop, wider toward the lips and out over the front of the cheeks; the chin and throat; the bib
        E(A(0.156, -0.034), [0.052, 0.04, 0.035], tilt),
        E(A(0.13, -0.004), [0.024, 0.0125, 0.02], tilt),
        E(A(0.09, -0.078), [0.08, 0.04, 0.05], tilt),
        E([0.2, 0.225, 0], [0.05, 0.1, 0.043]),
        // the belly, less of it toward the flank
        E([0.035, 0.117, 0], [0.24, 0.056, 0.2], -8),
      ],
    },
    // a clean wedge of white up the nape to the skull
    { tone: 'white', edge: 0.003, rag: 0.004, shapes: WEDGE, cut: SIDES },
    // the black of the cheek is brown in the sun under the ear and below the eye, and a little over the brow: never orange
    { tone: 'cheek', a: 0.8, edge: 0.014, rag: 0.012, shapes: [M(A(0.052, -0.03, 0.046), [0.03, 0.032, 0.02], tilt)], cut: [] },
    { tone: 'cheek', a: 0.45, edge: 0.01, rag: 0.008, shapes: [M(A(0.088, -0.02, 0.04), [0.018, 0.013, 0.012], tilt), M(A(0.099, 0.024, 0.033), [0.009, 0.006, 0.009], tilt)], cut: [] },
    { tone: 'cream', a: 0.8, edge: 0.01, rag: 0.008, shapes: [E([0.19, 0.285, 0.05], [0.02, 0.03, 0.02])], cut: [] },
    // grey where the black of the face runs into the white of the muzzle, and white hairs lying out over the black round it
    { tone: 'grey', a: 0.5, edge: 0.012, rag: 0.012, shapes: [E(A(0.152, -0.034), [0.06, 0.047, 0.043], tilt), E(A(0.128, -0.003), [0.03, 0.018, 0.026], tilt)], cut: [E(A(0.16, -0.036), [0.046, 0.034, 0.029], tilt)] },
    { tone: 'white', a: 0.7, edge: 0.005, rag: 0.006, streak: [1300, 150, 0.54], dir: back, shapes: [E(A(0.153, -0.034), [0.059, 0.046, 0.041], tilt), E(A(0.128, -0.003), [0.029, 0.017, 0.025], tilt)], cut: [] },
    // frost: single pale hairs in the black over the brows, round and under the eyes and on the cheeks; the skull is plain black
    { tone: 'frost', a: 0.5, edge: 0.008, rag: 0.006, streak: [1500, 170, 0.55], dir: up, shapes: [M(A(0.104, 0.027, 0.021), [0.014, 0.012, 0.019], tilt)], cut: [] },
    { tone: 'frost', a: 0.4, edge: 0.01, rag: 0.006, streak: [1500, 170, 0.58], dir: back, shapes: [M(A(0.094, -0.014, 0.038), [0.024, 0.018, 0.016], tilt)], cut: [] },
    // the blaze: salt and pepper up from the muzzle between the eyes, wide at its foot, thinning and fading on the forehead
    { tone: 'frost', a: 0.95, edge: 0.004, rag: 0.004, streak: [1300, 150, 0.36], dir: up, shapes: [E(A(0.122, 0.012), [0.012, 0.013, 0.013], tilt), E(A(0.113, 0.03), [0.016, 0.022, 0.004], tilt)], cut: [] },
    { tone: 'white', a: 0.35, edge: 0.004, rag: 0.004, shapes: [E(A(0.124, 0.01), [0.007, 0.011, 0.006], tilt), E(A(0.114, 0.028), [0.012, 0.016, 0.0016], tilt)], cut: [] },
    // her muzzle has gone grey: fine ticking round the nose and along the lips, darker dots where the whiskers root
    { tone: 'grey', a: 0.3, edge: 0.012, rag: 0.008, shapes: [E(A(0.15, 0.003), [0.02, 0.013, 0.03], tilt)], cut: [] },
    { tone: 'grey', a: 0.5, edge: 0.008, rag: 0.006, speck: [900, 0.52], shapes: [E(A(0.158, -0.002), [0.02, 0.02, 0.03], tilt), M(A(0.142, -0.042, 0.027), [0.036, 0.011, 0.012], tilt + 11)], cut: [] },
    { tone: 'tick', a: 0.5, edge: 0.004, rag: 0, speck: [330, 0.7], shapes: [M(A(0.156, -0.021, 0.022), [0.017, 0.013, 0.014], tilt)], cut: [] },
    { tone: 'tick', a: 0.7, edge: 0.006, rag: 0.006, speck: [420, 0.56], shapes: [M(A(0.146, -0.004, 0.022), [0.012, 0.008, 0.009], tilt)], cut: [] },
    // the clean white of her throat up to the jaw and of her breast, on her left back over the upper arm
    { tone: 'white', own: true, edge: 0.004, rag: 0.004, shapes: [BIB, E([0.2, 0.16, 0], [0.06, 0.055, 0.05]), ...ARM, E(line.at(0.06, 0.062), [0.1, 0.045, 0.048], line.turn)], cut: [] },
    {
      // black shoulders frame the bib and reach down to the elbows, on her left behind a sweep of white over the point of the shoulder, on her right
      // to a patch at the elbow; the outside of the thigh is black back to a narrow strip beside the tail, and so is the tail up to its white but for
      // the underside of its root
      tone: 'black', own: true, edge: 0.006, rag: 0.005, shapes: [
        E([0.17, 0.263, -0.058], [0.046, 0.038, 0.034]), M([0.158, 0.254, 0.075], [0.05, 0.036, 0.034], -8), E([0.112, 0.204, 0.075], [0.046, 0.054, 0.034]), E([0.086, 0.2, -0.078], [0.031, 0.054, 0.034]), E([0.123, 0.14, 0.076], [0.032, 0.029, 0.033]), E([0.131, 0.166, 0.08], [0.031, 0.04, 0.028]), E([0.15, 0.214, 0.075], [0.026, 0.026, 0.03]),
        E([0.161, 0.29, 0.056], [0.043, 0.028, 0.028], -20), E([0.166, 0.232, 0.072], [0.021, 0.028, 0.03]), E([0.115, 0.262, -0.078], [0.03, 0.022, 0.03]), E([0.168, 0.232, -0.073], [0.042, 0.034, 0.034]),
      ],
      cut: [BIB, BREAST, ...ARM, E([0.2, 0.209, 0.05], [0.03, 0.0115, 0.022])],
    },
    // the insides of her thighs, her hind legs and her belly are white
    { tone: 'white', own: true, edge: 0.004, rag: 0.006, shapes: [E([hk[0] + 0.045, 0.085, 0], [0.1, 0.15, 0.13]), E([0, 0.15, 0], [0.078, 0.058, 0.1])], cut: [] },
    {
      // black thighs, the left one behind a white front edge and down to a point over the hock, the right one to its front edge, and the rump between
      // them; the flanks, on her right steeper; and the tail's first half
      tone: 'black', own: true, edge: 0.001, rag: 0.0045, shapes: [
        E([hk[0] + 0.049, hk[1] + 0.158, -0.07], [0.148, 0.038, 0.034], 71), E([hk[0] + 0.016, hk[1] + 0.122, 0.07], [0.127, 0.068, 0.034], 67), E([-0.166, 0.25, 0], [0.057, 0.079, 0.1]),
        E([0.021, 0.259, -0.07], [0.226, 0.065, 0.05], -22), E([0.017, 0.266, 0.07], [0.18, 0.069, 0.05], -45),
        SPAN([tail[0][0] + 0.02, tail[0][1]], border, 0.03, 0, 0.03),
      ],
      // her breast and her left shoulder keep their own marks
      cut: [E([0.19, 0.2, -0.085], [0.077, 0.1, 0.045]), BIB, BREAST, ...ARM],
    },
    // white below that: on her left from over the hock, on her right from it; the rest of the tail; the forelegs under the black of the shoulders
    {
      tone: 'white', own: true, edge: 0.003, rag: 0.008, shapes: [
        E([hk[0] + 0.002, 0.045, -hk[2]], [0.05, 0.061, 0.05]), E([hk[0] + 0.01, 0.036, hk[2]], [0.05, 0.05, 0.05]),
      ],
      cut: [],
    },
    { tone: 'white', own: true, edge: 0.004, rag: 0.004, shapes: [E([0.112, 0.073, -d.elbow[2]], [0.07, 0.085, 0.04]), E([0.112, 0.036, d.elbow[2]], [0.07, 0.081, 0.04])], cut: [] },
    { tone: 'white', own: true, edge: 0.004, rag: 0.005, shapes: [E([-0.1, 0.17, 0], [0.052, 0.04, 0.034]), E([-0.126, 0.2, 0], [0.027, 0.022, 0.022])], cut: [] },
    { tone: 'white', own: true, edge: 0.006, rag: 0.006, shapes: [SPAN([border[0] + 0.007, border[1] - 0.017], [tail[3][0] - 0.03, tail[3][1] + 0.005], 0.05, 0.016, 0.05)], cut: [] },
    // on her right the black of the shoulder comes in over the white once more, low on the breast
    { tone: 'black', own: true, edge: 0.004, rag: 0.006, shapes: [E([0.185, 0.233, 0.064], [0.04, 0.0165, 0.027])], cut: [] },
    // tan down the back of both hind legs to the hock, in bands that go over into each other, lock by lock: on her left from the black over dark brown to a
    // dull tan, on her right from the cream of its inside over tan and a dull tan to the brown black of its outside; and a dark golden patch behind the
    // elbow on her right
    { tone: 'cheek', own: true, edge: 0.005, rag: 0.005, shapes: [E([hk[0] + 0.0175, hk[1] + 0.058, -0.041], [0.042, 0.0165, 0.026], 73)], cut: [] },
    { tone: 'cheek', own: true, edge: 0.003, rag: 0.005, shapes: [E([0.09, 0.15, 0.061], [0.0115, 0.0125, 0.0145])], cut: [] },
    { tone: 'fawn', own: true, edge: 0.0055, rag: 0.005, shapes: [E([hk[0] + 0.012, hk[1] + 0.064, -0.037], [0.05, 0.0135, 0.024], 73), E([hk[0], hk[1] + 0.037, 0.046], [0.052, 0.019, 0.0195], 90)], cut: [] },
    { tone: 'fawn', own: true, a: 0.5, edge: 0.003, rag: 0.005, shapes: [E([0.089, 0.149, 0.06], [0.0105, 0.0115, 0.013])], cut: [] },
    { tone: 'tan', own: true, edge: 0.005, rag: 0.005, shapes: [E([hk[0] + 0.004, hk[1] + 0.04, 0.037], [0.05, 0.018, 0.0105], 88)], cut: [] },
    { tone: 'cream', own: true, edge: 0.0045, rag: 0.005, shapes: [E([hk[0] + 0.0145, hk[1] + 0.041, 0.028], [0.053, 0.0175, 0.0095], 80)], cut: [] },
    { tone: 'cheek', own: true, edge: 0.005, rag: 0.006, shapes: [E([hk[0] + 0.012, hk[1] + 0.046, 0.0725], [0.034, 0.048, 0.0155], -12)], cut: [] },
    { tone: 'black', own: true, edge: 0.005, rag: 0.006, shapes: [E([hk[0] + 0.022, hk[1] + 0.06, 0.077], [0.036, 0.046, 0.0185], -20)], cut: [] },
    // and on the outer back edge of that hock a small soft patch of black that runs down to a point
    { tone: 'tick', own: true, a: 0.88, edge: 0.003, rag: 0.005, shapes: [E([hk[0] - 0.008, hk[1] - 0.001, 0.052], [0.0115, 0.0185, 0.0125], 14), E([hk[0] - 0.004, hk[1] - 0.019, 0.052], [0.0055, 0.0135, 0.0075], 10)], cut: [] },
    // The trousers. Between her thighs she is grey and brown. Left of her tail's root lies one curled lock like an ear: cream all round, golden at its peak
    // and along its outer side, a dark hollow in it that opens downward, and from its foot a cream lock runs down the back of her left thigh to the tan of
    // the leg. On the right buttock, a little lower, a narrower one: cream, grey in its middle, tan on its outer side, brown under it
    { tone: 'grey', own: true, edge: 0.004, rag: 0.005, shapes: [E([-0.172, 0.194, 0], [0.032, 0.03, 0.027])], cut: [] },
    { tone: 'cream', own: true, edge: 0.004, rag: 0.005, shapes: [E([-0.158, 0.168, 0], [0.04, 0.011, 0.021])], cut: [] },
    { tone: 'cheek', own: true, edge: 0.004, rag: 0.005, shapes: [E([-0.162, 0.176, 0.0225], [0.02, 0.0155, 0.0085])], cut: [] },
    { tone: 'tan', own: true, edge: 0.003, rag: 0.004, shapes: [E([-0.165, 0.2035, 0.05], [0.045, 0.024, 0.0065])], cut: [] },
    { tone: 'cream', own: true, edge: 0.003, rag: 0.004, shapes: [E([-0.17, 0.2075, 0.0355], [0.045, 0.0335, 0.0095])], cut: [] },
    { tone: 'grey', own: true, a: 0.6, edge: 0.003, rag: 0.004, shapes: [E([-0.165, 0.2, 0.0365], [0.045, 0.018, 0.0095])], cut: [] },
    { tone: 'grey', own: true, edge: 0.003, rag: 0.004, shapes: [E([-0.172, 0.21, -0.022], [0.05, 0.026, 0.014])], cut: [] },
    { tone: 'cream', own: true, edge: 0.0025, rag: 0.003, shapes: [
      E([-0.165, 0.2265, -0.034], [0.05, 0.02, 0.008]), E([-0.178, 0.2185, -0.0095], [0.05, 0.0235, 0.0068]), E([-0.18, 0.239, -0.0215], [0.05, 0.009, 0.016]), E([-0.143, 0.188, -0.0365], [0.022, 0.0225, 0.006]),
    ], cut: [] },
    { tone: 'grey', own: true, a: 0.5, edge: 0.003, rag: 0.004, shapes: [E([-0.143, 0.18, -0.034], [0.024, 0.02, 0.01])], cut: [] },
    { tone: 'fawn', own: true, a: 0.6, edge: 0.002, rag: 0.003, shapes: [E([-0.165, 0.222, -0.0315], [0.05, 0.0135, 0.0045])], cut: [] },
    { tone: 'tan', own: true, edge: 0.003, rag: 0.003, shapes: [E([-0.186, 0.25, -0.0165], [0.045, 0.0085, 0.0065]), E([-0.175, 0.2455, -0.027], [0.045, 0.0035, 0.0085])], cut: [] },
    { tone: 'tick', own: true, edge: 0.0025, rag: 0.003, shapes: [E([-0.176, 0.2125, -0.021], [0.05, 0.016, 0.006])], cut: [] },
    // the underside of her tail's root is tan, and two soft grey streaks run along the white of it
    { tone: 'tan', own: true, a: 0.8, edge: 0.003, rag: 0.005, shapes: [E([tail[0][0] - 0.022, tail[0][1] - 0.0165, -0.002], [0.024, 0.0078, 0.0105])], cut: [] },
    { tone: 'grey', own: true, a: 0.5, edge: 0.002, rag: 0.003, shapes: [
      SPAN([tail[2][0] + 0.02, tail[2][1] + 0.004], [tail[3][0] + 0.012, tail[3][1] + 0.002], 0.004, -0.007, 0.0045), SPAN([tail[2][0] + 0.004, tail[2][1] + 0.009], [tail[3][0] + 0.03, tail[3][1] - 0.006], 0.0035, 0.006, 0.0045),
    ], cut: [] },
    {
      // soft slanting flecks down the outer front of her left foreleg, and a few bars across the front of her right one
      tone: 'cheek', own: true, fine: true, a: 0.75, edge: 0.0011, rag: 0.0012, shapes: [
        BAR(0.1165, 0.139, -0.0707, 0.0042, 0.0016, 12), BAR(0.117, 0.1275, -0.068, 0.0046, 0.0019, 16), BAR(0.1195, 0.116, -0.0665, 0.0048, 0.002, 20), BAR(0.1215, 0.102, -0.065, 0.0048, 0.0021, 26), BAR(0.126, 0.087, -0.06, 0.004, 0.0018, 32),
              ],
      cut: [],
    },
    { tone: 'cheek', own: true, fine: true, a: 0.45, edge: 0.0008, rag: 0.0009, shapes: [BAR(0.0985, 0.134, -0.064, 0.0045, 0.0011, 0), BAR(0.1035, 0.1115, -0.064, 0.0045, 0.0011, 5), BAR(0.127, 0.118, 0.063, 0.007, 0.0012, -8), BAR(0.1275, 0.1, 0.0625, 0.0065, 0.0012, -12)], cut: [] },
    // the neck is black from the back of her skull down both sides to the collar, on her left round to the throat, and so are the withers behind it; on it
    // a wedge of white stands on the collar and runs up the nape to a soft point, and behind her neck a narrow band of white comes out from under the collar
    { tone: 'black', own: true, edge: 0.004, rag: 0.005, shapes: [E(line.at(0.105, -0.02), [0.055, 0.038, 0.07], line.turn), M(line.at(0.07, -0.002, 0.045), [0.055, 0.028, 0.03], line.turn), E(line.at(0.005, -0.065), [0.05, 0.035, 0.075], line.turn), E(line.at(0.036, 0.034, -0.063), [0.066, 0.05, 0.0345], line.turn), ROUND(-0.026, [0.05, 0.016, 0.055], -0.05), ROUND(0.03, [0.05, 0.034, 0.036], 0.004, 0.05)], cut: [BIB, BREAST] },
    { tone: 'white', own: true, edge: 0.002, rag: 0.0025, shapes: WEDGE, cut: SIDES },
    { tone: 'white', own: true, edge: 0.002, rag: 0.0012, shapes: [TIP], cut: [] },
    { tone: 'white', own: true, edge: 0.0015, rag: 0.0015, shapes: [ROUND(0.004, [0.03, 0.03, 0.03], 0.062, 0.035), ROUND(-0.006, [0.2, 0.011, 0.2]), ROUND(-0.008, [0.05, 0.0095, 0.03], 0.02, 0.045), ROUND(-0.012, [0.05, 0.01, 0.024], -0.005, 0.05)], cut: [ROUND(-0.008, [0.06, 0.03, 0.036], 0.042, -0.058)] },
    // faint ones down the middle of the white of the nape
    { tone: 'tick', own: true, fine: true, a: 0.35, edge: 0.0006, rag: 0.0006, shapes: [FLECK(0.026, 0.0084, 0.0007), FLECK(0.023, 0.0104, 0.0008), FLECK(0.017, 0.0092, 0.0007)], cut: [] },
    // a brown spot on each wrist
    { tone: 'cheek', own: true, fine: true, a: 0.95, edge: 0.001, rag: 0.0006, shapes: [BAR(0.134, 0.061, -0.053, 0.0048, 0.0029, 0), BAR(0.133, 0.052, 0.056, 0.0046, 0.0028, 0), BAR(0.127, 0.07, 0.061, 0.0034, 0.0022, 0)], cut: [] },
    // dark pads under the paws: the turned-under fur there would catch the light off the ground and draw a pale rim
    { tone: 'black', a: 0.85, edge: 0.003, rag: 0.001, shapes: [M([d.frontPad[0] + 0.008, 0, d.frontPad[2]], [0.04, 0.006, 0.028]), M([d.hindPad[0] + 0.008, 0, d.hindPad[2]], [0.04, 0.006, 0.028])], cut: [] },

    // the short fur under the nose and close round its rim is dark grey: where a seam of the baked coat lets the painted one show, it shows no white dot
    { tone: 'tick', a: 0.92, edge: 0.004 * HS, rag: 0.002, shapes: [EB([152, -11.5, 0], [11, 10, 12.5], 9)], cut: [] },
    { tone: 'nose', edge: 0.0008 * HS, rag: 0, shapes: [EB([145, 4, 0], [12.5, 15.2, 18.9], 9), EB([148.5, -6, 0], [8, 7, 8.2], 9), { ...EB([149, 5.5, 13.2], [6.8, 7.2, 6.2], 9), m: true }], cut: [{ ...EB([146, -9.5, 16], [14, 7.5, 8.5]), m: true }] },
    // the crease under each wing of the nose is leather too
    { tone: 'nose', edge: 0.0008 * HS, rag: 0, shapes: [{ ...EB([147.5, 3.4, 15.5], [6, 3.4, 3.8]), m: true }], cut: [] },
    // the lips: black skin round the hollow of the mouth and the trough of the lower jaw, the groove down from the nose; then the inside, dark pink past the lips.
    // The top of the lower jaw behind the trough lies inside the head while the mouth is shut and is seen past the tongue when it opens: mouth, not coat.
    // the fold of skin at each corner of the mouth is lip as well
    { tone: 'lip', edge: 0.001 * HS, rag: 0, shapes: [EB([103, -42, 0], [36.5, 18, 25.6]), EB([110, -28, 0], [24, 8, 20]), EB([150, -19, 0], [4, 11, 1])], cut: [LOW] },
    // the wall of the hollow under the lips and the rim of the lower lip are bare black skin that no view shows with the mouth shut:
    // leather, so that the baked coat's pale fill does not lie on them; the rim is scalloped toward the corners
    { tone: 'rim', edge: 0.001 * HS, rag: 0, shapes: [EB(MOUTH.c, MOUTH.r.map((v) => v + 1.2))], cut: [LOW] },
    // on the jaw: all that lies above a line a little under the rim, which falls toward the corner as the rim does; the fold at the corner
    { tone: 'rim', edge: 0.0008 * HS, rag: 0.0005 * HS, shapes: [EJ([98, -28, 0], [90, 9, 38], 7), EJ([133, -27.5, 0], [9, 5.2, 23]), { ...EJ([72, -28, 30], [11.5, 15.5, 6]), m: true }], cut: [EJ([141, -38.5, 0], [8, 8.5, 40])] },
    { tone: 'mouth', edge: 0.0015 * HS, rag: 0, shapes: [EB([MOUTH.c[0], MOUTH.c[1] + 1.5, 0], [MOUTH.r[0] - 5, MOUTH.r[1] - 2.5, MOUTH.r[2] - 5])], cut: [EB([114, -60, 0], [70, 14, 50])] },
    { tone: 'mouth', edge: 0.001 * HS, rag: 0, shapes: [EJ([97, -27, 0], [29, 5.5, 17.5]), EJ([76, -20, 0], [20, 10, 23])], cut: [] },
    // the back of the hollow, seen past the tongue when she pants
    { tone: 'mouth', edge: 0.001 * HS, rag: 0, shapes: [EB([82, -23, 0], [28, 15, 15])], cut: [] },
  ];
}

// ------------------------------------------------------------------ the forms
const T = (s, t) => ({ ...s, tone: t });
// how wavy and fluffy the coat is on a form: 0 short and sleek, 1 long and wavy
const W = (w, s) => ({ ...s, w });
// a form of long hair that stands off the body by len (m): its outer part is cut into locks per pixel, so the outline there is hair and not a lump
const F = (len, s) => ({ ...s, w: 1, fr: len });

// Shapes are written in model space at the rest pose and moved into their bone's space here: every bone but the jaw is bound as it rests.
export function surfacesOf(skeleton) {
  const rest = restWorld(skeleton);
  const d = skeleton.dims;
  const L = (bone, p) => {
    const o = rest[bone];
    return [p[0] - o[0], p[1] - o[1], (p[2] || 0) - o[2]];
  };
  const E = (bone, c, r, k = 0.02, rot = null) => ell(bone, L(bone, c), r, k, rot);
  const C = (bone, a, b, ra, rb, k = 0.02) => cone(bone, L(bone, a), L(bone, b), ra, rb, k);
  const hj = rest.head;
  const sh = d.shoulder;
  const el = d.elbow;
  const wr = d.wrist;
  const hp = d.hip;
  const st = d.stifle;
  const hk = d.hock;
  const tl = d.tail;
  const line = neckLine(skeleton);
  const t2 = [tl[0] + d.tailStep[0][0], tl[1] + d.tailStep[0][1]];
  const t3 = [t2[0] + d.tailStep[1][0], t2[1] + d.tailStep[1][1]];
  const tip = [t3[0] + d.tailTip[0], t3[1] + d.tailTip[1]];

  const legs = both([
    // the shoulder under the coat, a slim forearm that is slimmest above the paw, its feather as a fin down the back edge, a neat paw
    W(0.3, E('upperArmR', [0.13, 0.214, sh[2] - 0.003], [0.038, 0.056, 0.0225], 0.025)),
    W(0.3, C('upperArmR', sh, el, 0.028, 0.021, 0.025)),
    W(0.4, C('forearmR', el, wr, 0.0205, 0.0155, 0.018)),
    F(0.01, E('forearmR', [el[0] - 0.011, 0.108, el[2]], [0.0135, 0.05, 0.0085], 0.012)),
    W(0.4, C('frontPawR', wr, [0.122, 0.018, wr[2]], 0.0152, 0.0126, 0.01)),
    W(0.5, E('frontPawR', [0.127, 0.0128, wr[2]], [0.02, 0.0128, 0.0154], 0.01)),
    // the thigh down to the knee, whose joint lies close behind its front edge, a slim second thigh, the point of the hock, a thin metatarsus
    W(0.3, C('thighR', hp, st, 0.0225, 0.0125, 0.018)),
    W(0.4, C('shankR', st, hk, 0.0135, 0.0125, 0.014)),
    // the calf and the tendon behind it
    W(0.4, E('shankR', [st[0] - 0.036, st[1] - 0.012, hk[2] - 0.002], [0.0135, 0.034, 0.0135], 0.014, [0, 0, 6])),
    W(0.4, E('shankR', [hk[0] + 0.0135, hk[1] + 0.03, hk[2] - 0.001], [0.0095, 0.04, 0.0095], 0.012, [0, 0, -14])),
    W(0.3, E('shankR', [hk[0] - 0.003, hk[1] - 0.005, hk[2]], [0.0125, 0.0155, 0.0105], 0.008)),
    W(0.4, C('hindPawR', hk, [hk[0] + 0.013, 0.018, hk[2]], 0.0112, 0.0112, 0.01)),
    W(0.5, E('hindPawR', [hk[0] + 0.0195, 0.0128, hk[2]], [0.02, 0.0128, 0.0142], 0.01)),
  ]);

  // Her two thighs differ. Each is broad and flat-sided and narrows to the knee, the left one sooner. The trousers of the right one hang full and straight
  // down to the second thigh; those of the left one end high, on a ridge behind its inner side, and under them the back of the leg curves in
  legs.push(
    W(0.3, E('thighR', [hp[0] + 0.0015, hp[1] - 0.025, hp[2] + 0.009], [0.043, 0.056, 0.0185], 0.026, [0, 0, 6])),
    W(0.3, E('thighL', [hp[0] + 0.0105, hp[1] - 0.014, -hp[2] - 0.007], [0.034, 0.047, 0.02], 0.026, [0, 0, 6])),
    { ...F(0.008, E('thighR', [hp[0] - 0.0135, hp[1] - 0.063, hp[2] + 0.0005], [0.023, 0.047, 0.021], 0.014, [0, 0, 2])), w: 0.4 },
    { ...F(0.006, E('thighL', [hp[0] - 0.0115, hp[1] - 0.045, 0.014 - hp[2]], [0.0145, 0.027, 0.0135], 0.012, [0, 0, 5])), w: 0.4 },
    { ...F(0.006, E('thighL', [hp[0], hp[1] - 0.085, 0.008 - hp[2]], [0.0135, 0.027, 0.0135], 0.012)), w: 0.4 },
  );

  const trunk = [
    // ribs as broad as they are deep, a loin nearly as broad whose belly line rises to the groin, and a back that runs level to the croup and slopes
    // gently from there to the root of the tail
    W(0.25, E('chest', [0.068, 0.2513, 0], [0.113, 0.0727, 0.0755], 0.03)),
    W(0.25, E('chest', [0.11, 0.307, 0], [0.041, 0.034, 0.036], 0.02, [0, 0, 11])),
    // her shoulder blades lie steep and flat on the ribs: she is widest there, close behind the collar, and a little narrower behind them
    ...both([W(0.3, E('chest', [0.13, 0.27, 0.047], [0.044, 0.036, 0.029], 0.02, [0, 0, 10]))]),
    W(0.25, E('loin', [-0.043, 0.2655, 0], [0.111, 0.073, 0.071], 0.03)),
    W(0.25, E('pelvis', [-0.118, 0.2883, 0], [0.0633, 0.0442, 0.0625], 0.03, [0, 0, 15])),
    // the seat bones under the tail: what she sits on
    W(0.25, E('pelvis', [-0.16, 0.244, 0], [0.036, 0.039, 0.0455], 0.016)),
    ...both([W(0.25, E('pelvis', [-0.148, 0.252, 0.041], [0.035, 0.036, 0.03], 0.016))]),
    // and the hair that hangs from there between her thighs
    W(0.5, E('pelvis', [-0.161, 0.212, 0], [0.0235, 0.034, 0.0175], 0.012)),
    // the fringe of the belly, from behind the elbows up toward the flank: short
    F(0.012, E('chest', [0.044, 0.1693, 0], [0.0805, 0.0212, 0.042], 0.03, [0, 0, -14])),
    // and on under the loin, where her coat hides most of the tuck
    F(0.01, E('loin', [-0.036, 0.2095, 0], [0.057, 0.006, 0.05], 0.03, [0, 0, -22])),
    // the neck: narrower than the skull and the shoulders; the ruff at the throat, the bib down the front of the chest and its feather between the forelegs
    W(0.4, E('neck', line.at(0.04, 0.021), [0.055, 0.044, 0.039], 0.02, [0, 0, line.turn])),
    // deeper than it is wide, its throat on a line from the collar to the jaw
    W(0.4, E('neck', line.at(0.09, 0.012), [0.045, 0.035, 0.035], 0.02, [0, 0, line.turn])),
    // and its crest, that runs up to the back of the skull between the ears
    W(0.4, E('neck', line.at(0.11, 0.005), [0.04, 0.028, 0.039], 0.015, [0, 0, line.turn - 18])),
    W(0.7, E('chest', [0.15, 0.226, 0], [0.046, 0.074, 0.055], 0.045, [0, 0, -24])),
    W(0.7, E('chest', [0.114, 0.192, 0], [0.056, 0.027, 0.036], 0.035, [0, 0, 10])),
    // the tail: thin, with its plume as a flag of hair under the outer two thirds that runs to a point
    W(0.3, C('tail1', [tl[0] + 0.02, tl[1] - 0.006, 0], t2, 0.0145, 0.0115, 0.013)),
    W(0.5, C('tail2', t2, t3, 0.011, 0.0108, 0.015)),
    W(0.8, C('tail3', t3, tip, 0.0105, 0.0036, 0.012)),
    F(0.014, E('tail2', [(t2[0] + t3[0]) / 2 - 0.006, (t2[1] + t3[1]) / 2 - 0.004, 0], [0.045, 0.013, 0.009], 0.012, [0, 0, -17])),
    F(0.016, E('tail3', [t3[0] - 0.0294, t3[1] + 0.0136, 0], [0.045, 0.0145, 0.01], 0.012, [0, 0, -34])),
  ];

  // the head in its bone's frame at the design size, millimetres (x forward, y up, z to her right); `sized` gives it her head's size
  const mm = (v) => v * 0.001;
  // a form bound to the head, the jaw, the tongue or an ear is written at the design size about the design's joints: here it takes her head's size
  const sized = (f) => {
    if (f.fixed) return f;
    const o = rest[f.bone];
    const g = (HS - 1) / HS;
    const out = { ...f };
    for (const key of ['c', 'a', 'b']) if (f[key]) out[key] = f[key].map((v, i) => (v + (o[i] - (hj[i] || 0)) * g) * HS);
    for (const key of ['r', 'h']) if (Array.isArray(f[key])) out[key] = f[key].map((v) => v * HS);
    for (const key of ['ra', 'rb', 'k', 'fo', 'fr', 'rr']) if (typeof f[key] === 'number') out[key] = f[key] * HS;
    return out;
  };
  const B = (x, y, z = 0) => [hj[0] + mm(x), hj[1] + mm(y), mm(z)];
  const HE = (bone, c, r, k, rz = 0) => ell(bone, L(bone, B(...c)), r.map(mm), mm(k), [0, 0, rz]);
  const HC = (bone, a, b, ra, rb, k) => cone(bone, L(bone, B(...a)), L(bone, B(...b)), mm(ra), mm(rb), mm(k));
  const HB = (bone, c, h, rr, k, rz = 0) => box(bone, L(bone, B(...c)), h.map(mm), mm(rr), mm(k), [0, 0, rz]);
  const ball = eyeBall(skeleton);
  const headD = [
    // the skull: broad, flat along its top from the forehead's apex to the occiput, falling to the nape behind
    W(0.45, HE('head', [48, 23, 0], [47, 44.5, 52], 20, -10)),
    W(0.6, HE('head', [12, 4, 0], [36, 44, 44], 30)),
    ...both([W(0.45, HE('head', [44, 39.5, 27], [36, 27, 27], 20, -10))]),
    W(0.45, HE('head', [58, 40, 0], [48, 31.5, 38], 20, -4)),
    // the forehead between the eyes, down to the stop
    W(0.3, HE('head', [89, 33, 0], [22, 27, 17], 12, -10)),
    // the cheeks under the eyes, and the jowls that cover the back of the lower jaw whether the mouth is open or shut
    ...both([W(0.3, HE('head', [60, -8, 34], [32, 26, 21], 20, -10))]),
    ...both([W(0.3, HE('head', [57, -26, 26], [31, 20, 16], 18, -8))]),
    // behind the corner of the mouth the jowl is the head's down to its lower edge: the jaw turns under it there
    ...both([W(0.3, HE('head', [42, -32, 25], [22, 21, 15.5], 20, -8))]),
    // the brow: a low ridge close over each eye, and the dome the lids make over the ball
    ...both([W(0.2, HE('head', [78, 32.5, 31], [8, 1.8, 11], 7, -10))]),
    ...both([{ ...W(0, ell('head', L('head', ball), [EYE.ball + EYE.lid, EYE.ball + EYE.lid, EYE.ball + EYE.lid], 0.004 * HS)), fixed: true }]),
    // the muzzle: short and deep, its bridge falling from the stop to the top of the nose, a whisker pad each side of the nose
    W(0.05, HE('head', [121, -6, 0], [29.5, 26, 27.5], 12, -14)),
    W(0.05, HC('head', [104, 13.5, 0], [141, 4.5, 0], 12, 10, 10)),
    ...both([W(0.05, HE('head', [131.5, -14, 13.5], [13, 14.5, 14.5], 8, -10))]),
    // the flews: the upper lips hang a little over the lower jaw toward the corners of the mouth; in front the lip closes over the lower one
    ...both([W(0.1, HE('head', [112, -25, 21.5], [30, 12.5, 10.5], 9, 6))]),
    W(0.05, HE('head', [138.5, -21.5, 0], [9.5, 7.5, 17], 6)),
    // the side of the muzzle runs into the cheek without a fold
    ...both([W(0.2, HE('head', [98, -13, 23], [24, 21, 12], 14, -8))]),
    // the nose: a wide pad that leans back toward its top, a nostril each side that opens to the side; the groove down to the lip is paint
    W(0, HE('head', [146, 4, 0], [9.5, 13.5, 16.7], 3, 9)),
    // under the nostrils the leather narrows to a lobe that ends at the groove down to the lip, and the wings stand out a little to the sides
    W(0, HE('head', [148, -5.5, 0], [5.5, 6.5, 8], 3, 9)),
    ...both([W(0, HE('head', [149, 5.5, 13.2], [5, 5.6, 4.6], 2.5, 9))]),
    // a nostril each side: a round opening in the front that runs out to the side and back as a slit under the wing
    ...both([cut(HE('head', NOSTRIL.c, NOSTRIL.r, 0, 0), mm(1))]),
    ...both([cut(HE('head', [151, 1.6, 14.2], [5.5, 2, 4], 0, -12), mm(1))]),
    // the lower jaw on its own bone, written shut: narrower than the flews it lies between, deep toward the throat so that it
    // drops as a part of the head, its chin under the front of the upper lip
    W(0.1, HC('jaw', [58, -31, 0], [121, -37.5, 0], 15, 10.5, 8)),
    W(0.3, HE('jaw', [70, -33.5, 0], [34, 10, 23], 12, -6)),
    // its branches stand wide apart: the lower canines are as far apart as the nose is wide
    ...both([W(0.1, HC('jaw', [64, -28.5, 19.5], [119, -31.5, 15.5], 9, 7.5, 7))]),
    W(0.1, HE('jaw', [122.5, -35, 0], [10.8, 8.5, 15.5], 8)),
    // the lower lip rolls up in front of the teeth and goes up behind the upper lip when the mouth shuts, so no line of sight passes between them
    W(0, HE('jaw', [133, -31.2, 0], [5.5, 5.5, 17], 5)),
    // its rim runs back along each branch to the corner of the mouth
    // it lies a little above the upper lip's edge in front and falls below it toward the back, so the lips part farther back the wider she opens
    ...both([W(0, HC('jaw', [125, -28, 16.5], [70, -31, 27.5], 3.6, 3.6, 4))]),
    // the lower half of the jowl is the jaw's own: it drops with the jaw, and the lips part between it and the cheek
    ...both([W(0.3, HE('jaw', [62, -38, 24], [25, 10, 11.5], 14, -6))]),
    // the corner of the mouth: a fold of skin on the jaw that lies inside the cheek when the mouth is shut and is drawn out of it as the
    // jaw drops, so the open mouth ends in a corner and no gap shows behind the upper lip
    ...both([W(0, HE('jaw', [72, -27, 27], [10, 13, 4.5], 4))]),
    // the inside of the mouth: a hollow under the palate between the flews, shut in front by the upper lip; a trough in the lower jaw for the tongue
    cut(HE('head', MOUTH.c, MOUTH.r, 0), mm(2.5)),
    // under the nose the edge of the upper lip lies higher than at the flews; the lower lip stands in this notch and closes it
    cut(HE('head', [139.5, -34.5, 0], [10, 5, 7.5], 0), mm(3)),
    cut(HE('jaw', [96, -27, 0], [32, 6.5, 20], 0), mm(2)),
  ];
  // the lips part cleanly: the jaw holds its own skin and the muzzle's forms hold theirs
  for (const f of headD) if (f.bone === 'jaw') f.fo = mm(6);
  const head = headD.map(sized);

  // one skin for all of it; the head and the body pieces are cut from it by an ellipsoid round the head, and lie over each other by OVERLAP
  const skin = [...trunk, ...legs, ...head];
  const cutC = [0.075 * HS, -0.005 * HS, 0];
  const cutR = [0.112 * HS, 0.105 * HS, 0.085 * HS];

  // an ear: the leather under its long wavy fur, hung from the side of the skull over the cheek, farther out toward its lower end, which hangs well below the jaw;
  // the fur layer's curls stand off it
  const er = [hj[0] + d.ear[0] / HS, hj[1] + d.ear[1] / HS, d.ear[2] / HS];
  const lean = [12, 0, 0];
  const earD = [
    E('ear1R', [er[0] - 0.005, er[1] - 0.021, er[2] + 0.002], [0.0235, 0.028, 0.0125], 0.02, lean),
    E('ear1R', [er[0] - 0.01, er[1] - 0.056, er[2] + 0.011], [0.03, 0.038, 0.012], 0.02, lean),
    // two locks of unequal length at its lower end; the ear hangs against the cheek and the neck, not out from them
    E('ear2R', [er[0] - 0.002, er[1] - 0.098, er[2] + 0.017], [0.028, 0.036, 0.011], 0.014, lean),
    E('ear2R', [er[0] - 0.026, er[1] - 0.09, er[2] + 0.019], [0.024, 0.034, 0.011], 0.014, lean),
    // the long wavy hair of its lower edge
    F(0.022, E('ear2R', [er[0] - 0.004, er[1] - 0.124, er[2] + 0.02], [0.028, 0.02, 0.009], 0.02, lean)),
  ];
  const ear = earD.map(sized);

  // an eye: a cap lying on the dome of the lids; the lids' opening, the iris and the pupil are drawn on it, and outside the opening it wears the coat
  const eye = [ell('head', L('head', ball), [EYE.ball + EYE.lift, EYE.ball + EYE.lift, EYE.ball + EYE.lift], 0)];

  // the tongue: wide and thick, it fills the trough of the lower jaw between the canines, a groove down its middle. Its blade is thin,
  // lies over the lower front teeth and hangs over the lip on a bone of its own; with the tongue drawn in, all of it is behind the teeth
  const along = (s, up) => [TONGUE.bend[0] + s * TONGUE.dir[0] - up * TONGUE.dir[1], TONGUE.bend[1] + s * TONGUE.dir[1] + up * TONGUE.dir[0], 0];
  const tongueD = [
    HE('tongue', [98, -27, 0], [31, 5.5, 16.5], 4),
    // as wide over the teeth as in the trough: a flat strap, not a row of lobes
    HB('tongue', [121.5, -22.6, 0], [14, 3.3, 12.2], 3, 3),
    HB('tongue2', along(10, -0.6), [12, 3, 13.4], 2.8, 3, TONGUE.hang),
    HE('tongue2', along(24, -0.4), [18, 3, 14.6], 3, TONGUE.hang),
    cut(HE('tongue', [109, -18.7, 0], [30, 2.3, 2.4], 0), mm(2.5)),
    cut(HE('tongue2', along(12, 3.6), [16, 1.5, 2.1], 0, TONGUE.hang), mm(2)),
  ];
  const tongue = tongueD.map(sized);

  // the teeth: the tips of the two lower canines beside the tongue; the rest stay behind her lips, or they are loose specks of white
  const teethD = [
    ...both([HC('jaw', [124, -31, 15.2], [124.8, -22.4, 15.6], 3, 1.5, 0.5)]),
  ];
  const teeth = teethD.map(sized);

  // the collar: a yellow ribbon collar with a repeating sun emblem, flat on the coat at the base of the neck and lost in the bib at
  // the throat
  const ring = collarRing(skeleton);
  const turn = [0, 0, COLLAR.turn];
  const collar = [
    T(band('neck', L('neck', ring.c), COLLAR.rx, COLLAR.rz, COLLAR.half, 0.0015, 0.002, turn), 'collar'),
  ];

  // what the coarse outline of her shadow would lose: the thin tail, as thick there as its plume
  const cast = [C('tail1', [tl[0] + 0.02, tl[1], 0], t2, 0.019, 0.019, 0.01), C('tail2', t2, t3, 0.019, 0.019, 0.01), C('tail3', t3, tip, 0.019, 0.013, 0.01)];

  return {
    skin,
    cutC,
    cutR,
    ear,
    cast,
    list: [
      { name: 'head', shapes: skin, piece: 'head', falloff: 0.022 * HS, smooth: 3, part: PART.fur },
      { name: 'body', shapes: skin, piece: 'body', falloff: 0.03, smooth: 4, part: PART.fur },
      { name: 'ear', shapes: ear, falloff: 0.03 * HS, smooth: 3, twin: true, part: PART.ear, wave: 1 },
      { name: 'eye', shapes: eye, mesh: (most) => eyeCap(skeleton, most), rigid: 'head', twin: true, part: PART.eye, tone: 'eye', lies: true },
      { name: 'tongue', shapes: tongue, falloff: 0.006 * HEAD_SCALE, smooth: 1, crease: 0.4, hide: true, part: PART.plain, tone: 'tongue' },
      { name: 'teeth', shapes: teeth, falloff: 0.0008 * HEAD_SCALE, hide: true, part: PART.plain, tone: 'tooth' },
      { name: 'collar', shapes: collar, rigid: 'neck', hide: true, part: PART.plain, tone: 'collar' },
    ],
  };
}

// The collar, a strap with a yellow ribbon sewn on it from edge to edge: half the height of the one and of the other, its radii toward the throat and
// across, how it is turned about Z in the neck's space, how far its centre sits toward the throat and up the neck from DIMS.collar; the suns round it,
// half of what one is long and high, and its flames; how far inside its edges the stitches run and how far apart they are (m); and how far behind
// the modelled hoop it is worn (bandRing).
// Between her throat and her left ear the black hair of her neck falls over it: from the first of ahead on to the second (cosines to the way ahead),
// and from so far beside her middle on to so far (m to her right). Under that hair it is black, with an edge ragged by so much (m): a gap there shows
// no strap, and what is seen of the ribbon runs to a point.
export const COLLAR = { half: 0.0096, ribbon: 0.0093, rx: 0.051, rz: 0.0437, turn: -40, off: 0, up: 0, back: 0.005, count: 16, emblem: [0.0077, 0.0075], flames: 10, stitch: [0.0024, 0.0009], cover: { ahead: [0.05, 0.16], side: [-0.033, -0.04], ragged: 0.0032 } };
// how far that hair has closed over it at a place round it, 0 to 1: the cosine to the way ahead, and so far to her right (m)
export const coverOf = (round, z) => smooth(COLLAR.cover.ahead[0], COLLAR.cover.ahead[1], round) * smooth(COLLAR.cover.side[0], COLLAR.cover.side[1], z);
// The line of her neck at the rest pose, from its foot to the head's joint: a up along it, b from it toward the throat, turn (degrees about Z) and
// at, the place so far up it and so far toward the throat (m), so far to her right.
export function neckLine(skeleton) {
  const rest = restWorld(skeleton);
  const [x, y] = [rest.head[0] - rest.neck[0], rest.head[1] - rest.neck[1]];
  const l = Math.hypot(x, y);
  const a = [x / l, y / l, 0];
  const b = [y / l, -x / l, 0];
  return { a, b, turn: (Math.atan2(y, x) * 180) / Math.PI, at: (up, ahead = 0, z = 0) => [rest.neck[0] + a[0] * up + b[0] * ahead, rest.neck[1] + a[1] * up + b[1] * ahead, z] };
}
// its frame in the bind pose: centre c, axis a across the band, b toward the throat; the third axis is +Z, her right
export function collarRing(skeleton) {
  const nk = restWorld(skeleton).neck;
  const d = skeleton.dims;
  const t = (COLLAR.turn * Math.PI) / 180;
  const a = [-Math.sin(t), Math.cos(t), 0];
  const b = [Math.cos(t), Math.sin(t), 0];
  return { c: [0, 1, 2].map((k) => nk[k] + (d.collar[k] || 0) + b[k] * COLLAR.off + a[k] * COLLAR.up), a, b };
}
// and where the band is worn: the nape is fuller than the modelled hoop has it, so that lies so far farther back
export function bandRing(skeleton) {
  const ring = collarRing(skeleton);
  return { ...ring, c: ring.c.map((x, k) => x - ring.b[k] * COLLAR.back) };
}
// The band's colour at a point of the bind pose, out = [r, g, b (linear)]: the ribbon, a crease across it between two suns, its stitches and its worn
// edges, and along it a row of suns: a yellow disc with a small flower on it, and round it flames that bend one way and curl at their ends, red
// along the outside of the curl and gold within, in dark lines.
// px: the width of a pixel there in metres (0: full detail); smaller than a few pixels a sun goes to the mean of its threads. figure.js collarText
// is its twin.
export function collarAt(ring, x, y, z, px, out) {
  const k = COLLAR;
  const qx = x - ring.c[0];
  const qy = y - ring.c[1];
  const h = qx * ring.a[0] + qy * ring.a[1];
  const rb = qx * ring.b[0] + qy * ring.b[1];
  const s = (Math.atan2(z, rb) * k.count) / (2 * Math.PI);
  const from = s - Math.floor(s + 0.5); // from the middle of the nearest sun
  // as it is seen from outside: u to the right, v up
  const u = (-from * 2 * Math.PI * Math.hypot(rb, z)) / (k.count * k.emblem[0]);
  const v = h / k.emblem[1];
  const rho = Math.hypot(u, v);
  const e = px / k.emblem[1];
  // the weave is seen from close by only, and breaks every edge
  const close = 1 - smooth(0.0002, 0.0005, px);
  const weave = close * Math.sin(2 * Math.PI * 17 * s) * Math.sin((2 * Math.PI * h) / 0.0011);
  const wide = 0.008 + 0.7 * e;
  const fill = (d) => 1 - smooth(-wide, wide, d + 0.006 * weave);
  // the flame a point is in, which bends and curls at its end: how far beside its middle line, that runs out from the disc and round a small circle
  const turn = (k.flames * Math.atan2(v, u)) / (2 * Math.PI);
  const one = Math.floor(turn + 0.27);
  const own = ((turn - one) * 2 * Math.PI) / k.flames;
  const reach = rho * (1 + 0.05 * Math.sin((6 * Math.PI * one) / k.flames));
  const [ax, ay] = [reach * Math.cos(own) - 0.75, reach * Math.sin(own) - 0.15];
  const stem = ax < 0 && ay < 0.06 ? ay + 0.15 - 0.95 * ax * ax : 9;
  const back = smooth(-0.1, 0.13, ay);
  const curl = ax > 0 || ay > 0.06 ? 0.15 - 0.01 * back - Math.hypot(ax, ay) : 9;
  const off = Math.abs(stem) < Math.abs(curl) ? stem : curl;
  // broad from the disc to the bend, and from there on thinner to a point
  const body = Math.max(Math.abs(off) - 0.088 + 0.045 * back + 0.05 * (ay > 0.06 ? smooth(0, -0.15, ax) : 0), 0.3 - rho);
  const inside = fill(body);
  const lines = Math.max(fill(Math.abs(body + 0.012) - 0.024), inside * fill(Math.abs(off - 0.008) - 0.014));
  // the disc, the light on it, and the flower over its lower edge with its seven petals
  const disc = Math.hypot(u + 0.06, v - 0.06) - 0.36;
  const [fx, fy] = [u - 0.16, v + 0.08];
  const bud = Math.hypot(fx, fy);
  const leaf = (7 * Math.atan2(fy, fx)) / (2 * Math.PI);
  const petal = (Math.abs(leaf - Math.floor(leaf) - 0.5) * 2 * Math.PI * bud) / 7;
  const rim = Math.max(fill(Math.abs(disc) - 0.019), fill(Math.max(petal - 0.02, bud - 0.28)));
  const seen = 1 - smooth(0.05, 0.2, e);
  const dot = 1 - smooth(0.72, 1.08, rho);
  // from close by: stitches inside both edges, and threads that stand out of these
  const [deep, apart] = k.stitch;
  const stitch = close * (1 - smooth(0.00012, 0.00026, Math.abs(Math.abs(h) - k.half + deep))) * smooth(-0.3, 0.3, Math.sin(((2 * Math.PI) / apart) * k.rx * (s * 2 * Math.PI) / k.count));
  const worn = close * 0.0005 * (Math.sin(61 * s) * Math.sin(23 * s) + 0.5 * Math.sin(173 * s));
  const edge = (1 - (0.35 + 0.25 * close) * smooth(k.ribbon - 0.0006, k.half, Math.abs(h) + worn)) * (1 - 0.12 * Math.exp(-(((Math.abs(from) - 0.5) / 0.035) ** 2)));
  const { ragged } = k.cover;
  const hair = coverOf(rb / Math.hypot(rb, z), z);
  const black = 1 - smooth(-ragged, ragged, h + ragged * Math.sin(23 * s) * Math.sin(9 * s) + (k.half + 2 * ragged) * (1 - 2 * hair));
  for (let i = 0; i < 3; i++) {
    const [yellow, gold, line] = [LIN.collar[i], LIN.sun[i], LIN.line[i]];
    let c = yellow + 0.6 * (gold - yellow) * inside;
    c += (LIN.flame[i] - c) * inside * fill(off - 0.008) * smooth(-0.42, -0.2, ax);
    c += (line - c) * 0.9 * lines;
    c += (gold - c) * fill(disc);
    c += (yellow - c) * 0.6 * fill(Math.hypot(u + 0.12, v - 0.12) - 0.18);
    c += (line - c) * 0.85 * rim;
    c += (gold - c) * fill(bud - 0.145);
    c += (line - c) * 0.9 * fill(Math.abs(bud - 0.145) - 0.019);
    const far = yellow + (line * FAR[0] + gold * FAR[1] + LIN.flame[i] * FAR[2] + yellow * FAR[3] - yellow) * dot;
    c = (far + (c - far) * seen) * (1 + 0.06 * weave) * edge * (1 - 0.7 * stitch);
    out[i] = c + (LIN.black[i] - c) * black;
  }
  return out;
}
// what a sun comes to from far off: the shares of its lines, its gold, its red and of the ribbon between its flames
export const FAR = [0.35, 0.15, 0.2, 0.3];

// The centre of the right eye's ball in model space at the rest pose: behind the eye point by the radius of the lids' dome and what it is sunk.
export function eyeBall(skeleton) {
  const d = skeleton.dims;
  const hj = restWorld(skeleton).head;
  const n = EYE.axis;
  const l = Math.hypot(...n);
  const back = EYE.ball + EYE.sunk;
  return [hj[0] + d.eye[0] - (n[0] / l) * back, hj[1] + d.eye[1] - (n[1] / l) * back, d.eye[2] - (n[2] / l) * back];
}

// The eye's own frame: out along its axis, across toward the outer corner, up.
export function eyeFrame() {
  const l = Math.hypot(...EYE.axis);
  const n = EYE.axis.map((v) => v / l);
  const al = Math.hypot(n[2], n[0]);
  const a = [-n[2] / al, 0, n[0] / al];
  return { n, a, u: [-a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1]] };
}

const SOCKET = 0.0106; // m at the design size: the socket's rim on the dome, a cell and a half inside the cap's rim
// the opening is lower than it is wide, as the lids' is: under the lower lid the cap's band stands off the crease of the cheek
const SOCKET_FLAT = 0.84;

// The socket the head's skin leaves open under an eye's cap, as a ball in model space at the rest pose: its rim lies under the cap's outer band.
function eyeSocket(skeleton) {
  const c = eyeBall(skeleton);
  const { n } = eyeFrame();
  const Rd = EYE.ball + EYE.lid;
  const rim = SOCKET * HS;
  // a flat ball: where the brow and the cheek stand high over the lids the opening stays inside the cap's rim
  const out = 0.006 * HS;
  const far = Math.sqrt(Rd * Rd - rim * rim) + out;
  return { c: [c[0] + n[0] * far, c[1] + n[1] * far, c[2] + n[2] * far], r: Math.hypot(rim, out) };
}

// The right eye's cap as rings round the axis, in at most `budget` triangles: the ball's face out to the lids' opening, the edge of the lids
// standing over it by their thickness, and the lids out to the cap's rim. ball: how many of its first vertices are the ball's own.
// A cap too coarse for that lies whole on the dome of the lids.
function eyeCap(skeleton, budget) {
  const c = eyeBall(skeleton);
  const { n, a, u } = eyeFrame();
  const pos = [];
  const tris = [];
  const fine = budget >= 98;
  // round enough that the ball and the lids' edge show no corners when the eye is seen from the side
  const SEG = fine ? 20 : 12;
  const o = EYE.open;
  const Rb = EYE.ball + EYE.lift;
  const Rd = EYE.ball + EYE.lid + EYE.lift;
  const put = (R, du, dv) => {
    const w = Math.sqrt(Math.max(0, R * R - du * du - dv * dv));
    for (let k = 0; k < 3; k++) pos.push(c[k] + n[k] * w + a[k] * du + u[k] * dv);
  };
  // the lids' opening at a share of its size, round the axis from the outer corner
  const lidAt = (R, share, phi) => {
    const sv = Math.sin(phi);
    const du = share * (Math.cos(phi) > 0 ? o[0] : EYE.inner) * Math.cos(phi);
    put(R, du, EYE.slant * du + share * (sv > 0 ? o[1] : o[2]) * sv);
  };
  const round = (R, r, phi) => put(R, r * Math.cos(phi), r * Math.sin(phi));
  put(Rb, 0, 0);
  const rings = fine ? 4 : 2;
  for (let r = 1; r <= rings; r++) {
    for (let j = 0; j < SEG; j++) {
      const phi = (j / SEG) * 2 * Math.PI;
      if (!fine) round(Rd, EYE.cap * (r === 1 ? 0.5 : 1), phi);
      else if (r === 1) lidAt(Rb, 0.55, phi);
      else if (r === 2) lidAt(Rb, 1, phi);
      else if (r === 3) lidAt(Rd, 1.07, phi);
      else round(Rd - EYE.lift - EYE.tuck, EYE.cap, phi); // the rim dips under the skin: no edge floats over it
    }
  }
  const id = (r, j) => 1 + (r - 1) * SEG + (j % SEG);
  // a x u points into the head, so the rings are wound against their own turn to face out
  for (let j = 0; j < SEG; j++) tris.push(0, id(1, j + 1), id(1, j));
  for (let r = 1; r < rings; r++) {
    for (let j = 0; j < SEG; j++) tris.push(id(r, j), id(r, j + 1), id(r + 1, j + 1), id(r, j), id(r + 1, j + 1), id(r + 1, j));
  }
  return { pos, tris, ball: fine ? 1 + 2 * SEG : 0, rim: fine ? 1 + 3 * SEG : Infinity };
}

// The eye at a point of the bind pose on its cap: out = [r, g, b (linear), roughness, catch light 0..1, open, rim] and, where out is
// long enough, [shut, lash]: a closed lid over the resting opening and the line of its lashes.
// open: 1 where the eye shows between the lids, 0 where the cap wears the coat; rim: the dark skin of the lids' edges, over the coat.
// lids: how far the upper and the lower lid stand open, [1, 1] at rest, [0, 0] shut.
export function eyeAt(skeleton, x, y, z, out, lids = null) {
  const c = eyeBall(skeleton);
  const s = z < 0 ? -1 : 1;
  const { a, u: up } = eyeFrame();
  const dx = x - c[0];
  const dy = y - c[1];
  const dz = s * z - c[2];
  const u = dx * a[0] + dz * a[2];
  const v = dx * up[0] + dy * up[1] + dz * up[2];
  const o = EYE.open;
  // the outer corner sits above the inner
  const vs = v - EYE.slant * u;
  const hu = Math.max(1e-5, o[1] * (lids ? lids[0] : 1));
  const hd = Math.max(1e-5, o[2] * (lids ? lids[1] : 1));
  // toward the nose (the eye's frame runs to the outer corner) the opening is drawn out
  const wide = u > 0 ? o[0] : EYE.inner;
  const lidD = Math.hypot(u / wide, vs / (vs > 0 ? hu : hd)) - 1;
  const open = 1 - smooth(-0.1, 0.05, lidD);
  const r = Math.hypot(u, v);
  const iris = 1 - smooth(EYE.iris - 0.0005, EYE.iris + 0.0005, r);
  const pupil = 1 - smooth(EYE.pupil - 0.0006, EYE.pupil + 0.0006, r);
  // the iris is lighter in a ring between the pupil and its dark edge, most where the light comes through it from below
  const ring = smooth(EYE.pupil, EYE.iris * 0.72, r) * (1 - smooth(EYE.iris * 0.72, EYE.iris, r)) * (0.45 + 0.55 * smooth(-EYE.iris, EYE.iris, -v));
  // the upper lid shades the top of the eye
  const shade = 1 - EYE.shade[0] + EYE.shade[0] * smooth(-1, EYE.shade[1], -vs / hu);
  for (let k = 0; k < 3; k++) {
    let col = EYE.white[k] + (LIN.eye[k] + (LIN.amber[k] - LIN.eye[k]) * ring - EYE.white[k]) * iris;
    col *= 1 - 0.94 * pupil;
    out[k] = col * shade;
  }
  out[3] = TONES.eye.r;
  const g = EYE.light;
  out[4] = open * (1 - smooth(g[2] * 0.15, g[2], Math.hypot(u + s * g[0], v - g[1])));
  out[5] = open;
  out[6] = (1 - smooth(EYE.rim * 0.5, EYE.rim, lidD)) * (1 - open);
  if (out.length > 8) {
    // how much a lid has closed over the opening the eye has at rest, and the line of the lashes once the lids are nearly shut
    const rest = 1 - smooth(-0.1, 0.05, Math.hypot(u / wide, vs / (vs > 0 ? o[1] : o[2])) - 1);
    out[7] = rest * (1 - open);
    const near = 1 - smooth(0.05, 0.3, lids ? Math.max(lids[0], lids[1]) : 1);
    out[8] = out[7] * near * (1 - smooth(EYE.lash, 2 * EYE.lash, Math.abs(vs))) * (1 - smooth(0.8, 1, Math.abs(u) / wide));
  }
  return out;
}

const NOSE_KEPT = 8; // how much dearer the decimation holds an edge of the nose leather than one of plain fur
const FLUFF = 0.006; // m the longest coat stands off the form
const OVERLAP = 0.012; // m the head and body pieces lie over each other on the neck

// ------------------------------------------------------------------ colour
const srgb = (hex) => [0, 1, 2].map((k) => {
  const c = ((hex >> (16 - 8 * k)) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
export const LIN = Object.fromEntries(TONE_NAMES.map((n) => [n, srgb(TONES[n].c)]));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the same noise as the figure's shader, so the coat computed here matches the page
const fract = (x) => x - Math.floor(x);
function hash3(x, y, z) {
  x = fract(x * 0.3183099 + 0.1) * 17;
  y = fract(y * 0.3183099 + 0.1) * 17;
  z = fract(z * 0.3183099 + 0.1) * 17;
  return fract(x * y * z * (x + y + z));
}
export function noise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const m = (a, b, t) => a + (b - a) * t;
  return m(
    m(m(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), fx), m(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), fx), fy),
    m(m(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), fx), m(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), fx), fy),
    fz,
  );
}

// How far the hair of a fringe reaches at a place of the bind pose, 0 to 1 of its form's reach, given the way the fur lies there:
// locks about a centimetre across and strands within them. The figure's shader cuts the fringe by the same rule.
export const FRINGE = { lock: 105, strand: 460, base: 0.3, locks: 0.5, strands: 0.2 };
export function fringeAt(x, y, z, fx, fy, fz) {
  const s = x * fx + y * fy + z * fz;
  const qx = x - fx * s;
  const qy = y - fy * s;
  const qz = z - fz * s;
  const k = FRINGE;
  return k.base + k.locks * noise3(qx * k.lock + 3, qy * k.lock, qz * k.lock) + k.strands * noise3(qx * k.strand + 11, qy * k.strand, qz * k.strand);
}

// Compiles the coat layers into flat numbers: per ellipsoid the centre, the rows of its frame over its radii, its least radius and
// whether it is mirrored. The figure writes its shader from the same table.
export function compileCoat(skeleton) {
  const layers = coatLayers(skeleton);
  const unit = (v) => v.map((c) => c / Math.hypot(v[0], v[1], v[2]));
  const pack = (e) => {
    const q = qaxis([0, 0, 1], e.rot || 0);
    const ax = qrot(q, [1, 0, 0]);
    const ay = qrot(q, [0, 1, 0]);
    const az = qrot(q, [0, 0, 1]);
    const rows = [ax.map((v) => v / e.r[0]), ay.map((v) => v / e.r[1]), az.map((v) => v / e.r[2])];
    // all: the same numbers in one row, since every hair asks for them
    return { c: e.c, rows, rmin: Math.min(...e.r), m: !!e.m, all: Float64Array.from([...e.c, ...rows.flat()]) };
  };
  const coat = layers.map((l) => ({ tone: l.tone, own: !!l.own, fine: !!l.fine, a: l.a === undefined ? 1 : l.a, edge: l.edge, rag: l.rag, speck: l.speck || null, streak: l.streak ? [...l.streak, ...unit(l.dir || [0, -1, 0])] : null, shapes: l.shapes.map(pack), cut: l.cut.map(pack) }));
  // for the fur layer: the volumes of longer and shorter hair, and the heights of the ear's root and lower end
  coat.hair = hairLayers(skeleton).map((l) => ({ zone: ZONE[l.zone], len: l.len, wave: l.wave, frost: l.frost, edge: l.edge, shapes: l.shapes.map(pack) }));
  const top = restWorld(skeleton).head[1] + skeleton.dims.ear[1];
  coat.ear = [top, top + skeleton.dims.earMid[1] + skeleton.dims.earTip[1] - 0.02];
  return coat;
}

// The painted coat about a point of the bind pose: of its layers and their shapes only those that may reach a hair rooted within r of it.
export function coatNear(coat, x, y, z, r) {
  const near = [];
  for (const l of coat) {
    const reach = r + l.edge + 0.75 * l.rag + (l.fine ? HAIR.len : 0);
    let kept = 0;
    let deep = false;
    for (const e of l.shapes) {
      const d = ellAt(e, x, y, z);
      if (d < reach) kept++;
      if (d < -reach) deep = true;
    }
    if (kept === 0) continue;
    const cut = l.cut.length === 0 ? l.cut : l.cut.filter((e) => ellAt(e, x, y, z) < reach);
    // a full mark of her own over the whole of it hides what lies under it
    if (l.own && l.a === 1 && !l.speck && !l.streak && cut.length === 0 && deep) near.length = 0;
    near.push(kept === l.shapes.length && cut.length === l.cut.length ? l : { ...l, shapes: l.shapes.filter((e) => ellAt(e, x, y, z) < reach), cut });
  }
  return near;
}

// Which of the marks that lie over the baked coat a hair wears: its layer, or null where the baked coat has its own way. marks: those of coatNear with
// own; root, lie: where it is rooted and where it lies in the bind pose; draw: a number of the hair's from 0 to 1: at a mark's soft edge some hairs
// take it and some do not. lock, whole: the root of the lock it runs in and a number of its line of hairs there: a mark that only a share of the hair
// has takes such lines whole, as streaks, and so does a soft edge.
export function markAt(marks, root, lie, draw, lock = null, whole = 0) {
  let n = 2; // the noise there, 2 as long as it is not asked for
  let was = null;
  for (let i = marks.length - 1; i >= 0; i--) {
    const l = marks[i];
    const streak = lock !== null && l.a < 0.7;
    const at = l.fine ? lie : streak ? lock : root;
    const x = at[0];
    const y = at[1];
    const z = at[2];
    if (at !== was) n = 2;
    was = at;
    const rim = l.edge + 0.75 * l.rag;
    let dd = Infinity;
    // so far inside one of its shapes the others change nothing, nor does the noise at its edge
    for (let k = 0; k < l.shapes.length && dd > -rim; k++) dd = Math.min(dd, ellAt(l.shapes[k], x, y, z, rim));
    if (dd > rim) continue;
    for (const e of l.cut) dd = Math.max(dd, -ellAt(e, x, y, z));
    if (dd > rim) continue;
    let m = l.a;
    if (dd > -rim) {
      if (n === 2) n = noise3(x * 55, y * 55, z * 55) - 0.5 + 0.5 * (noise3(x * 210 + 7, y * 210, z * 210) - 0.5);
      m *= 1 - smooth(-l.edge, l.edge, dd + l.rag * n);
    }
    if ((lock !== null ? whole : draw) < m) return l;
    if (lock !== null) whole = (whole - m) / (1 - m);
    else draw = (draw - m) / (1 - m);
  }
  return null;
}

export const STREAK = 0.12; // how soft a streak's edge is, in the noise's own units

// distance-like value to a packed ellipsoid: negative inside, about metres near its surface. Farther off than most along one of its axes it is not
// worked out: Infinity
function ellAt(e, x, y, z, most = Infinity) {
  const r = e.all;
  const dx = x - r[0];
  const dy = y - r[1];
  const dz = (e.m ? Math.abs(z) : z) - r[2];
  const u = r[3] * dx + r[4] * dy + r[5] * dz;
  if ((Math.abs(u) - 1) * e.rmin > most) return Infinity;
  const v = r[6] * dx + r[7] * dy + r[8] * dz;
  const w = r[9] * dx + r[10] * dy + r[11] * dz;
  return (Math.sqrt(u * u + v * v + w * w) - 1) * e.rmin;
}

// The coat at a point of the bind pose: out = [r, g, b (linear), roughness, fur]. part: PART of the surface the point is on.
export function coatAt(coat, x, y, z, part, out) {
  let c = LIN.white;
  let r = TONES.white.r;
  let f = 1;
  let cr = c[0];
  let cg = c[1];
  let cb = c[2];
  const n1 = noise3(x * 55, y * 55, z * 55) - 0.5;
  const n2 = noise3(x * 210 + 7, y * 210, z * 210) - 0.5;
  if (part === PART.ear) {
    c = LIN.black;
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    out[3] = TONES.black.r;
    out[4] = 1;
    return out;
  }
  for (const l of coat) {
    let dd = Infinity;
    const rim = l.edge + 0.75 * l.rag;
    for (const e of l.shapes) dd = Math.min(dd, ellAt(e, x, y, z, rim));
    if (dd > rim) continue;
    for (const e of l.cut) dd = Math.max(dd, -ellAt(e, x, y, z));
    let m = 1 - smooth(-l.edge, l.edge, dd + l.rag * (n1 + 0.5 * n2));
    if (m <= 0) continue;
    if (l.speck) m *= smooth(l.speck[1], l.speck[1] + 0.07, noise3(x * l.speck[0], y * l.speck[0], z * l.speck[0]));
    if (l.streak) {
      // single hairs: noise drawn out along the way the hair lies
      const k = l.streak;
      const t = (x * k[3] + y * k[4] + z * k[5]) * (k[1] - k[0]);
      m *= smooth(k[2], k[2] + STREAK, noise3(x * k[0] + k[3] * t, y * k[0] + k[4] * t, z * k[0] + k[5] * t));
    }
    m *= l.a;
    const t = TONES[l.tone];
    c = LIN[l.tone];
    cr += (c[0] - cr) * m;
    cg += (c[1] - cg) * m;
    cb += (c[2] - cb) * m;
    r += (t.r - r) * m;
    f += (t.f - f) * m;
  }
  out[0] = cr;
  out[1] = cg;
  out[2] = cb;
  out[3] = r;
  out[4] = f;
  return out;
}

// ------------------------------------------------------------------ the hair
// What the fur layer grows where: the zones of the coat by name; ZONES[hairAt(...)[3]] names the zone a place is in.
export const ZONES = ['bare', 'body', 'muzzle', 'face', 'crown', 'ear', 'ruff', 'bib', 'belly', 'foreFeather', 'breeches', 'hock', 'paw', 'tail', 'plume', 'nape', 'mantle'];
const ZONE = Object.fromEntries(ZONES.map((n, i) => [n, i]));
// the coat everywhere no volume says otherwise: metres, wave 0 straight to 1 loose curls, frost the share of pale grey strands among the dark
export const HAIR = { len: 0.0095, wave: 0.3, frost: 0, earTop: 0.05, earEnd: 0.09 };

// Volumes of longer or shorter hair in model space at the bind pose, later over earlier, written as the coat's painted volumes are.
export function hairLayers(skeleton) {
  const rest = restWorld(skeleton);
  const hj = rest.head;
  const d = skeleton.dims;
  const A = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    const q = [hj[0] + p[0], hj[1] + p[1], p[2]];
    q.head = true;
    return q;
  };
  const E = (c, r, rot = 0, m = false) => ({ c, r: c.head ? r.map((v) => v * HS) : r, rot, m });
  const M = (c, r, rot = 0) => E(c, r, rot, true);
  const ring = collarRing(skeleton);
  const line = neckLine(skeleton);
  const ROUND = (up, r) => E([0, 1, 2].map((i) => ring.c[i] + ring.a[i] * up), r, COLLAR.turn);
  const tilt = -AXIS.tilt;
  const el = d.elbow;
  const tl = d.tail;
  const tip = [tl[0] + d.tailStep[0][0] + d.tailStep[1][0] + d.tailTip[0], tl[1] + d.tailStep[0][1] + d.tailStep[1][1] + d.tailTip[1]];
  const mid = [(tl[0] + tip[0]) / 2, (tl[1] + tip[1]) / 2, 0];
  const lean = (Math.atan2(tip[1] - tl[1], tip[0] - tl[0]) * 180) / Math.PI + 180;
  return [
    // the skull's soft wisps, the frosted brows and cheeks, the short hair of the muzzle and round the eyes
    { zone: 'crown', len: 0.012, wave: 0.3, frost: 0.06, edge: 0.012, shapes: [E(A(0.04, 0.012), [0.066, 0.052, 0.06], tilt)] },
    { zone: 'face', len: 0.01, wave: 0.3, frost: 0.3, edge: 0.01, shapes: [M(A(0.066, -0.026, 0.034), [0.036, 0.032, 0.022], tilt), M(A(0.086, 0.026, 0.024), [0.022, 0.014, 0.02], tilt)] },
    { zone: 'muzzle', len: 0.006, wave: 0, frost: 0, edge: 0.008, shapes: [E(A(0.128, -0.014), [0.046, 0.04, 0.036], tilt), M(A(0.09, 0.004, 0.032), [0.016, 0.014, 0.014], tilt)] },
    // the fringe of the belly, the thick black hair of the withers under the collar and of the shoulders; the nape over it, the ruff round the neck, the
    // bib down the front of the chest, in between the forelegs and back over her left upper arm
    { zone: 'belly', len: 0.0165, wave: 0.4, frost: 0, edge: 0.012, shapes: [E([0.03, 0.166, 0], [0.125, 0.036, 0.042], -10)] },
    { zone: 'mantle', len: 0.012, wave: 0.2, frost: 0, edge: 0.024, shapes: [ROUND(-0.022, [0.1, 0.022, 0.1]), M([0.13, 0.228, 0.08], [0.05, 0.05, 0.034])] },
    // what comes out from under the collar behind her lies over it in a fringe
    { zone: 'mantle', len: 0.009, wave: 0.2, frost: 0, edge: 0.004, shapes: [ROUND(-0.008, [0.1, 0.0125, 0.1])] },
    { zone: 'nape', len: 0.015, wave: 0.4, frost: 0, edge: 0.008, shapes: [E(line.at(0.095, -0.002), [0.047, 0.07, 0.07], line.turn)] },
    { zone: 'ruff', len: 0.025, wave: 0.9, frost: 0, edge: 0.012, shapes: [E(line.at(0.075, 0.066), [0.07, 0.05, 0.05], line.turn)] },
    { zone: 'bib', len: 0.028, wave: 1, frost: 0, edge: 0.012, shapes: [E([0.172, 0.205, 0], [0.06, 0.1, 0.066]), E([0.11, 0.148, 0], [0.085, 0.05, 0.036]), E([0.158, 0.188, -0.07], [0.036, 0.04, 0.03])] },
    // feathering down the back of the forelegs and round to their sides, the breeches, the back of the hocks, the tufts of the paws
    { zone: 'foreFeather', len: 0.015, wave: 0.7, frost: 0, edge: 0.006, shapes: [M([el[0] - 0.02, 0.108, el[2] + 0.004], [0.02, 0.066, 0.02])] },
    { zone: 'breeches', len: 0.016, wave: 0.4, frost: 0, edge: 0.01, shapes: [M([-0.18, 0.228, 0.034], [0.034, 0.058, 0.036])] },
    { zone: 'breeches', len: 0.015, wave: 0.6, frost: 0, edge: 0.004, shapes: [E([-0.17, 0.224, 0], [0.045, 0.04, 0.058])] },
    // longer where the right one of them hangs free
    { zone: 'breeches', len: 0.021, wave: 0.6, frost: 0, edge: 0.005, shapes: [E([-0.158, 0.19, 0.034], [0.022, 0.028, 0.022])] },
    { zone: 'hock', len: 0.011, wave: 0.5, frost: 0, edge: 0.006, shapes: [M([d.hock[0] - 0.014, 0.05, d.hock[2]], [0.014, 0.044, 0.014]), M([d.hock[0] - 0.008, d.hock[1] + 0.06, d.hock[2]], [0.022, 0.05, 0.03])] },
    { zone: 'paw', len: 0.01, wave: 0.5, frost: 0, edge: 0.008, shapes: [M([d.frontPad[0] + 0.006, 0.018, d.frontPad[2]], [0.045, 0.026, 0.032]), M([d.hindPad[0] + 0.006, 0.018, d.hindPad[2]], [0.045, 0.026, 0.032])] },
    // the tail: short above, the plume hanging under it and off its end
    { zone: 'tail', len: 0.013, wave: 0.4, frost: 0, edge: 0.01, shapes: [E(mid, [0.11, 0.03, 0.03], lean)] },
    { zone: 'plume', len: 0.034, wave: 0.6, frost: 0, edge: 0.012, shapes: [E([mid[0] - 0.042, mid[1] - 0.016, 0], [0.055, 0.026, 0.03], lean)] },
  ];
}

// The hair at a point of the bind pose: out = [length (m), wave (0 straight to 1 loose curls), frost (share of pale strands), zone (index into ZONES)].
// coat: compileCoat(skeleton); part: PART of the surface the point is on. Bare skin (nose, lips, pads, eyes, tongue, collar) has length 0.
export function hairAt(coat, x, y, z, part, out) {
  if (part !== PART.fur && part !== PART.ear) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = ZONE.bare;
    return out;
  }
  let len = HAIR.len;
  let wave = HAIR.wave;
  let frost = HAIR.frost;
  let zone = ZONE.body;
  if (part === PART.ear) {
    // longer toward the lower end of the ear
    const t = smooth(coat.ear[1], coat.ear[0], y);
    len = HAIR.earEnd + (HAIR.earTop - HAIR.earEnd) * t;
    wave = 1;
    frost = 0.04;
    zone = ZONE.ear;
  } else {
    for (const l of coat.hair) {
      let dd = Infinity;
      for (const e of l.shapes) dd = Math.min(dd, ellAt(e, x, y, z));
      const m = 1 - smooth(-l.edge, l.edge, dd);
      if (m <= 0) continue;
      len += (l.len - len) * m;
      wave += (l.wave - wave) * m;
      frost += (l.frost - frost) * m;
      if (m > 0.5) zone = l.zone;
    }
    // bare skin under the fur's paint: the nose, the lips, the inside of the mouth, the pads
    coatAt(coat, x, y, z, part, HAIR_C);
    if (HAIR_C[4] < 0.5) {
      len = 0;
      zone = ZONE.bare;
    } else len *= HAIR_C[4];
  }
  out[0] = len;
  out[1] = wave;
  out[2] = frost;
  out[3] = zone;
  return out;
}
const HAIR_C = new Float64Array(5);

// how open a point is: 1 in the open, less in its creases (the surface's own field sampled along the normal)
function openness(F, p, n, h) {
  let o = 0;
  let wsum = 0;
  for (let i = 1; i <= 3; i++) {
    const s = h * 1.4 * i;
    const v = field(F, p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s, null);
    const w = 1 / i;
    o += w * Math.max(0, Math.min(1, v / s));
    wsum += w;
  }
  return o / wsum;
}

// ------------------------------------------------------------------ build
// Triangles per surface and tier after decimation (twin surfaces: per side).
export const TARGETS = {
  desktop: { head: 2800, body: 1900, ear: 450, eye: 140, tongue: 420, teeth: 60, collar: 150 },
  low: { head: 1250, body: 900, ear: 220, eye: 36, tongue: 110, teeth: 40, collar: 70 },
  // what casts her shadow: the outline only
  shadow: { outline: 290 },
};
TARGETS.phone = TARGETS.desktop;
// Grid cell per surface and tier for the fine mesh, metres.
export const CELLS = {
  desktop: { head: 0.0034, body: 0.0068, ear: 0.0046, eye: 0.0022, tongue: 0.0026, teeth: 0.0011, collar: 0.0042 },
  low: { head: 0.0046, body: 0.009, ear: 0.006, eye: 0.003, tongue: 0.0036, teeth: 0.0016, collar: 0.0055 },
  shadow: { outline: 0.02 },
};
CELLS.phone = CELLS.desktop;
const SHADOW_INSET = 0.004; // the outline stands this far inside her, so she does not shade herself with it
// where the skin must keep its triangles: the joints, and the features of the face
const JOINTS = ['forearmL', 'forearmR', 'frontPawL', 'frontPawR', 'shankL', 'shankR', 'hindPawL', 'hindPawR', 'neck', 'tail1', 'tail2', 'tail3', 'ear2L', 'ear2R'];
// the way the fur lies on each bone, model space at the bind pose
const FLOW = {
  pelvis: [-0.8, -0.6, 0], loin: [-0.75, -0.65, 0], chest: [-0.6, -0.8, 0], neck: [-0.35, -0.94, 0], head: [-1, 0.05, 0], jaw: [-0.7, -0.7, 0], tongue: [1, 0, 0],
  ear: [0.05, -1, 0], tail: [-0.75, -0.66, 0], upperArm: [-0.25, -0.97, 0], forearm: [-0.15, -0.99, 0], frontPaw: [0.3, -0.95, 0], thigh: [-0.4, -0.92, 0], shank: [-0.3, -0.95, 0], hindPaw: [0.2, -0.98, 0],
};
const flowOf = (name) => FLOW[name] || FLOW[name.replace(/\d?[LR]?$/, '')] || [0, -1, 0];

const built = new WeakMap();

// Behind her collar the skin hands over from her neck to the crest and from that to her chest, each between two distances under the band's middle (m):
// down her back, and at her sides, where it is sooner done; round holds the two cosines to the way ahead between which the one goes over to the
// other. Toward her throat, between the two of throat, the crest's share goes back to the neck and the chest: there they meet as they are.
const HANDS = { back: [0.01, 0.038, 0.03, 0.09], side: [0.008, 0.032, 0.022, 0.058], round: [-0.5, -0.92], throat: [-0.85, 0.1] };
// the shares of the three at a place of the bind pose, out = [neck, crest, chest]; false where the band or what lies over it has her neck to itself.
// ring: collarRing or bandRing. The hair of strand-coat.js asks too: what lies over a place goes with the skin there and not with that at its root
export function handsAt(ring, x, y, z, out) {
  const [px, py] = [x - ring.c[0], y - ring.c[1]];
  const under = -px * ring.a[0] - py * ring.a[1];
  if (under <= 0 || y <= 0.17) return false;
  const b = px * ring.b[0] + py * ring.b[1];
  const round = b / (Math.hypot(b, z) || 1);
  const back = smooth(HANDS.round[0], HANDS.round[1], round);
  const at = (k) => HANDS.side[k] + (HANDS.back[k] - HANDS.side[k]) * back;
  const neck = 1 - smooth(at(0), at(1), under);
  const chest = Math.min(1 - neck, smooth(at(2), at(3), under));
  const meet = 0.5 * (1 - neck - chest) * smooth(HANDS.throat[0], HANDS.throat[1], round);
  out[0] = neck + meet;
  out[1] = 1 - neck - chest - 2 * meet;
  out[2] = chest + meet;
  return true;
}

// The forms are bound to the bones of the first figure. The blades, the toes and the haunches take their share of that skin here, by where a
// point lies at the bind pose: weights only, so the mesh stays as it was made, vertex for vertex.
function shareOut(skeleton, Pos, SI, SW) {
  const d = skeleton.dims;
  const ix = skeleton.index;
  const smooth = (t) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  const w = new Float64Array(skeleton.count);
  const ring = collarRing(skeleton);
  const hands = [0, 0, 0];
  const ax = d.shoulder[0] - d.scapula[0];
  const ay = d.shoulder[1] - d.scapula[1];
  const al = ax * ax + ay * ay;
  for (let v = 0; v < Pos.length / 3; v++) {
    const x = Pos[v * 3];
    const y = Pos[v * 3 + 1];
    const z = Pos[v * 3 + 2];
    const s = z < 0 ? 'L' : 'R';
    w.fill(0);
    for (let k = 0; k < 4; k++) w[SI[v * 4 + k]] += SW[v * 4 + k];
    let moved = 0;
    const move = (from, to, share) => {
      const m = w[ix[from]] * share;
      if (!(m > 0)) return;
      w[ix[from]] -= m;
      w[ix[to]] += m;
      moved += m;
    };
    // her neck, her chest and the crest between them share what the first two hold
    const both = w[ix.neck] + w[ix.chest];
    if (both > 0 && handsAt(ring, x, y, z, hands)) {
      w[ix.neck] = both * hands[0];
      w[ix.crest] = both * hands[1];
      w[ix.chest] = both * hands[2];
      moved = 1;
    }
    // the toes: the front of each paw, ahead of its knuckles
    move('frontPaw' + s, 'frontToes' + s, smooth((x - d.frontToes[0] + 0.01) / 0.024));
    move('hindPaw' + s, 'hindToes' + s, smooth((x - d.hindToes[0] + 0.01) / 0.024));
    // the blade: what the upper arm's forms hold above the shoulder joint, and the ribs' skin that lies over the blade
    move('upperArm' + s, 'scapula' + s, smooth((y - d.shoulder[1] + 0.014) / 0.04));
    const t = Math.min(1, Math.max(-0.7, ((x - d.scapula[0]) * ax + (y - d.scapula[1]) * ay) / al));
    const off = Math.hypot(x - d.scapula[0] - t * ax, y - d.scapula[1] - t * ay);
    move('chest', 'scapula' + s, 0.9 * smooth((Math.abs(z) - 0.02) / 0.025) * smooth(1 - (off - 0.018) / 0.03));
    // the haunch: what the thigh's forms hold above the hip joint stays on the pelvis, and the thigh turns under it
    move('thigh' + s, 'pelvis', smooth((y - d.hip[1] + 0.022) / 0.045));
    // the back of the thigh is the hamstrings, which run from the seat bones to the shank: its skin stays with the pelvis the more, the
    // farther behind the hip joint and the nearer its height it lies, so it spans the two and does not swing out behind her with the thigh
    move('thigh' + s, 'pelvis', smooth((d.hip[0] - 0.012 - x) / 0.045) * smooth((y - d.hip[1] + 0.115) / 0.075));
    if (!(moved > 1e-6)) continue;
    // the four strongest again
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      let m = 0;
      for (let b = 1; b < w.length; b++) if (w[b] > w[m]) m = b;
      SI[v * 4 + k] = w[m] > 1e-4 ? m : 0;
      SW[v * 4 + k] = w[m] > 1e-4 ? w[m] : 0;
      sum += SW[v * 4 + k];
      w[m] = -1;
    }
    for (let k = 0; k < 4; k++) SW[v * 4 + k] /= sum || 1;
  }
}

// The figure for a tier in steps of a few ms: returns position, normal, color (linear; shade on fur, the colour itself on bare parts), look (part, wave of
// the coat, roughness of a bare part, shade), flow (the way the fur lies), skinIndex, skinWeight, index, bind (the bind pose's local turns), coat, counts.
export function* buildShapeSteps({ skeleton, tier = 'desktop' }) {
  const t0 = now();
  const name = TARGETS[tier] ? tier : 'desktop';
  let byTier = built.get(skeleton.dims);
  if (!byTier) built.set(skeleton.dims, (byTier = {}));
  if (byTier[name]) return byTier[name];
  const tk = { t: t0, n: 0, worst: 0, progress: 0 };
  const bind = bindPose(skeleton);
  const made = surfacesOf(skeleton);
  const outline = name === 'shadow';
  // the outline is one coarse skin with the ears on it
  const all = outline
    ? [{ name: 'outline', shapes: [...made.skin, ...both(made.ear), ...made.cast], falloff: 0.03, smooth: 2, part: PART.fur }]
    : made.list.filter((s) => TARGETS[name][s.name]);
  const joints = JOINTS.map((b) => bind.wp[skeleton.index[b]]);
  const hj = bind.wp[skeleton.index.head];
  const d = skeleton.dims;
  const face = [[d.eye[0], d.eye[1], d.eye[2]], [d.eye[0], d.eye[1], -d.eye[2]], [d.nose[0], d.nose[1], 0], [d.mouth[0], d.mouth[1] - 0.01, 0], [d.mouth[0] - 0.03, d.mouth[1] - 0.03, 0.02], [d.mouth[0] - 0.03, d.mouth[1] - 0.03, -0.02]].map((p) => [hj[0] + p[0], hj[1] + p[1], p[2]]);
  // the nose leather is small and bare: its nostrils and its lobe keep more of the head's triangles than the fur round them
  const leather = [[152.5, 4, 9.4], [152.5, 4, -9.4], [150.5, -5, 0], [148.5, 2, 14], [148.5, 2, -14]].map((p) => [hj[0] + p[0] * 0.001 * HS, hj[1] + p[1] * 0.001 * HS, p[2] * 0.001 * HS]);
  const guard = (x, y, z) => {
    let best = Infinity;
    for (const j of joints) best = Math.min(best, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    let f = Infinity;
    for (const j of face) f = Math.min(f, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    let n = Infinity;
    for (const j of leather) n = Math.min(n, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    return 1 + 2 * Math.exp(-best / (0.035 * 0.035)) + 3 * Math.exp(-f / (0.022 * 0.022)) + NOSE_KEPT * Math.exp(-n / (0.0075 * 0.0075));
  };
  // how far inside the hollow of the mouth a place of the bind pose is: 1 within it, 0 a little outside its wall
  const inMouth = (x, y, z) => {
    const k = 1000 / HS;
    const r = Math.hypot(((x - hj[0]) * k - MOUTH.c[0]) / (MOUTH.r[0] + 1.2), ((y - hj[1]) * k - MOUTH.c[1]) / (MOUTH.r[1] + 1.2), (z * k) / (MOUTH.r[2] + 1.2));
    return Math.min(1, Math.max(0, (1.06 - r) / 0.1));
  };
  // how deep inside a nostril a place of the bind pose is: 0 at the opening's rim, 1 at its bottom
  const inNostril = (x, y, z) => {
    const k = 1000 / HS;
    const r = Math.hypot(((y - hj[1]) * k - NOSTRIL.c[1]) / NOSTRIL.r[1], (Math.abs(z) * k - NOSTRIL.c[2]) / NOSTRIL.r[2]);
    return r > 1.15 ? 0 : Math.min(1, Math.max(0, (NOSTRIL.rim - (x - hj[0]) * k) / NOSTRIL.deep));
  };
  // how far forward a place on the lower jaw lies with the jaw shut, design millimetres (the bind pose holds the jaw open)
  const jawX = (x, y) => ((x - hj[0] - d.jaw[0]) * Math.cos(d.jawOpen) - (y - hj[1] - d.jaw[1]) * Math.sin(d.jawOpen) + d.jaw[0]) * (1000 / HS);
  const twin = skeleton.bones.map((b) => (/R$/.test(b.name) ? skeleton.index[b.name.replace(/R$/, 'L')] : b.index));
  const coat = compileCoat(skeleton);
  const ring = collarRing(skeleton);
  const Pos = [];
  const Nor = [];
  const Col = [];
  const Look = [];
  const Flow = [];
  const SI = [];
  const SW = [];
  const idx = [];
  const parts = {};
  const g = [0, 0, 0];
  const p = [0, 0, 0];
  const stages = { grid: 0, project: 0, decimate: 0, attributes: 0, fine: 0 };
  // the skin's field without the cut that parts head from body: what is deep inside it is a cap, not coat
  const whole = compile(made.skin, skeleton, bind, null, 0).F;
  // the same without the forms of long hair: how far a point of the fringe stands off the body
  const coreSkin = compile(made.skin.filter((f) => !f.fr), skeleton, bind, null, 0).F;
  for (let s = 0; s < all.length; s++) {
    const surf = all[s];
    tk.progress = s / all.length;
    const ts = now();
    let shapes = surf.shapes;
    // under a cap fine enough to hold the ball and the lids' edge the head's skin is left open
    if (surf.piece === 'head' && !outline && TARGETS[name].eye >= 98) {
      const so = eyeSocket(skeleton);
      const hj = restWorld(skeleton).head;
      shapes = [...shapes];
      for (const sz of [1, -1]) shapes.push(cut(ell('head', [so.c[0] - hj[0], so.c[1] - hj[1], sz * so.c[2] - hj[2]], [so.r, so.r * SOCKET_FLAT, so.r]), 0));
    }
    if (surf.piece === 'head') shapes = [...shapes, keep(ell('head', made.cutC, made.cutR), 0)];
    if (surf.piece === 'body') shapes = [...shapes, cut(ell('head', made.cutC, made.cutR.map((r) => r - OVERLAP)), 0)];
    const { recs, F } = compile(shapes, skeleton, bind, null, outline ? SHADOW_INSET : 0);
    const fringed = !outline && surf.shapes.some((f) => f.fr);
    const core = !fringed ? null : surf.piece ? coreSkin : compile(surf.shapes.filter((f) => !f.fr), skeleton, bind, null, 0).F;
    if (due(tk)) yield* pause(tk);
    // what hangs on the head is meshed as finely for its size as it was at the design size
    const h = (CELLS[name][surf.name] || 0.003) * (['head', 'ear', 'tongue', 'teeth'].includes(surf.name) ? HS : 1);
    // the grid covers the piece only
    let span = recs;
    if (surf.piece === 'head') span = [{ op: 0, k: 0, bc: recs[recs.length - 1].origin, br: Math.max(...made.cutR) }];
    if (surf.piece === 'body') span = recs.filter((r) => !['head', 'jaw'].includes(r.bone));
    let pos;
    let all3;
    let tc = ts;
    if (surf.mesh) {
      const cap = surf.mesh(TARGETS[name][surf.name]);
      pos = cap.pos;
      all3 = cap.tris;
      // a cap that lies on the skin is laid onto it and stands just off it; the ball's own vertices stay on the ball
      if (surf.lies) {
        pos = pos.slice();
        for (let v = 3 * (cap.ball || 0); v < pos.length; v += 3) {
          for (let k = 0; k < 6; k++) {
            const dd = field(whole, pos[v], pos[v + 1], pos[v + 2], null);
            gradient(whole, pos[v], pos[v + 1], pos[v + 2], 0.0005, g);
            pos[v] -= g[0] * dd;
            pos[v + 1] -= g[1] * dd;
            pos[v + 2] -= g[2] * dd;
          }
          // the outer ring goes under the skin it was laid on, so that no line of sight passes under the cap's edge into the socket
          const off = v >= 3 * cap.rim ? -EYE.tuck : EYE.lift;
          pos[v] += g[0] * off;
          pos[v + 1] += g[1] * off;
          pos[v + 2] += g[2] * off;
        }
      }
    }
    else {
      const fine = yield* polygonise(span, F, h, tk);
      const ta = now();
      yield* project(F, fine.pos, h, tk);
      const tb = now();
      ({ pos, tris: all3 } = yield* decimate(fine.pos, fine.tris, TARGETS[name][surf.name], guard, tk));
      tc = now();
      stages.grid += ta - ts;
      stages.project += tb - ta;
      stages.decimate += tc - tb;
      stages.fine += fine.tris.length / 3;
    }
    // the caps where the pieces were cut lie inside the other piece: left out
    let tris = all3;
    if (surf.piece || surf.hide) {
      const deep = new Uint8Array(pos.length / 3);
      for (let v = 0; v < deep.length; v++) deep[v] = field(whole, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], null) < -0.0025 ? 1 : 0;
      tris = [];
      for (let t = 0; t < all3.length; t += 3) if (!(deep[all3[t]] && deep[all3[t + 1]] && deep[all3[t + 2]])) tris.push(all3[t], all3[t + 1], all3[t + 2]);
    }
    const base = Pos.length / 3;
    const nv = pos.length / 3;
    const per = new Float64Array(recs.length);
    let bones = [...new Set(recs.filter((r) => r.op === 0).map((r) => r.bi))];
    const slot = recs.map((r) => (r.op === 0 ? bones.indexOf(r.bi) : -1));
    const near = new Float64Array(bones.length);
    const W = new Float64Array(nv * bones.length);
    const rigid = surf.rigid ? skeleton.index[surf.rigid] : -1;
    const tone = surf.tone ? LIN[surf.tone] : null;
    yield* rows(nv, (v) => {
      const x = pos[v * 3];
      const y = pos[v * 3 + 1];
      const z = pos[v * 3 + 2];
      field(F, x, y, z, per);
      gradient(surf.lies ? whole : F, x, y, z, h * 0.12, g);
      // a form with a falloff of its own holds its skin closer: the lips part cleanly
      near.fill(0);
      for (let i = 0; i < recs.length; i++) if (slot[i] >= 0) near[slot[i]] = Math.max(near[slot[i]], Math.exp((-2 * Math.max(0, per[i])) / (recs[i].fo || surf.falloff || 0.02)));
      let sum = 0;
      for (let b = 0; b < bones.length; b++) sum += W[v * bones.length + b] = near[b];
      for (let b = 0; b < bones.length; b++) W[v * bones.length + b] /= sum || 1;
      p[0] = x;
      p[1] = y;
      p[2] = z;
      // a bare part keeps most of its colour in a hollow: the tongue in the mouth would turn dark red
      // a cap that lies on the skin is shaded as the skin under it
      const crease = surf.crease || (tone ? 0.15 : 0.4);
      let shade = surf.lies ? 0.6 + 0.4 * openness(whole, p, g, 0.006) : 1 - crease + crease * openness(F, p, g, surf.crease ? h : Math.max(h, 0.006));
      // under the palate and the lips no light of the sky arrives: the skin of the hollow is dark whatever its colour
      if (surf.piece === 'head') shade *= (1 - MOUTH.shade * inMouth(x, y, z)) * (1 - NOSTRIL.shade * inNostril(x, y, z));
      // the tongue's root lies in that shade as well; its blade is out in the light
      if (surf.name === 'tongue') shade *= 1 - TONGUE.root * (1 - Math.min(1, Math.max(0, (jawX(x, y) - 104) / 24)));
      let part = surf.part;
      if (tone) {
        // a bare part wears its own colour; forms of another tone on it paint theirs
        let c = tone;
        let best = Infinity;
        for (let i = 0; i < recs.length; i++) {
          const r = recs[i];
          if (r.op !== 0 || !r.tone) continue;
          if (Math.abs(per[i]) < best) {
            best = Math.abs(per[i]);
            c = LIN[r.tone];
          }
        }
        if (c === LIN.collar) part = PART.band;
        Col.push(c[0] * shade, c[1] * shade, c[2] * shade);
      } else Col.push(shade, shade, shade);
      // how wavy the coat is here: the forms' own, shared out by how near each lies
      let wave = surf.wave || 0;
      if (!surf.wave) {
        let ws = 0;
        for (let i = 0; i < recs.length; i++) {
          const r = recs[i];
          if (r.op !== 0 || r.w === undefined) continue;
          const k = Math.exp(-Math.max(0, per[i]) / 0.008);
          wave += k * r.w;
          ws += k;
        }
        wave = ws > 0 ? wave / ws : 0;
      }
      // on a form of long hair: how far out the point is, 0 at the body to 1 at the form's reach
      let fringe = 0;
      if (core) {
        let best = 0.004;
        let len = 0;
        for (let i = 0; i < recs.length; i++) {
          if (recs[i].fr && per[i] < best) {
            best = per[i];
            len = recs[i].fr;
          }
        }
        if (len > 0) fringe = Math.min(1, Math.max(0, field(core, x, y, z, null) / len));
      }
      Look.push(part, wave, surf.tone ? TONES[surf.tone].r : fringe, shade);
      // long coat stands off in tufts: the outline of the feathering is never a smooth curve
      let lift = 0;
      if (surf.part === PART.fur || surf.part === PART.ear) {
        const ch = (x - ring.c[0]) * ring.a[0] + (y - ring.c[1]) * ring.a[1];
        const under = Math.abs(ch) < COLLAR.half + 0.008 && Math.hypot(x - ring.c[0], y - ring.c[1], z) < 0.085;
        lift = (under ? 0 : FLUFF) * (1 - Math.min(1, fringe * 4)) * Math.max(0, (wave - 0.25) / 0.75) * (noise3(x * 48, y * 48, z * 48) + 0.5 * noise3(x * 110 + 3, y * 110, z * 110) - 0.55);
      }
      Pos.push(x + g[0] * lift, y + g[1] * lift, z + g[2] * lift);
      Nor.push(g[0], g[1], g[2]);
    }, tk);
    if (surf.smooth && bones.length > 1 && rigid < 0) {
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
    yield* rows(nv, (v) => {
      const at = SI.length;
      if (rigid >= 0) {
        SI.push(rigid, 0, 0, 0);
        SW.push(1, 0, 0, 0);
      } else {
        // the four strongest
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
      }
      // the way the fur lies: each bone's own, shared out by the weights (not laid into the surface: the pattern would turn with every facet)
      let fx = 0;
      let fy = 0;
      let fz = 0;
      for (let k = 0; k < 4; k++) {
        const w = SW[at + k];
        if (w <= 0) continue;
        const f = flowOf(skeleton.bones[SI[at + k]].name);
        fx += w * f[0];
        fy += w * f[1];
        fz += w * f[2];
      }
      const l = Math.hypot(fx, fy, fz) || 1;
      Flow.push(fx / l, fy / l, fz / l);
    }, tk);
    for (const t of tris) idx.push(base + t);
    parts[surf.name] = (parts[surf.name] || 0) + tris.length / 3;
    // the left ear and eye: the right ones in the mirror (z negated, the winding turned, the bones swapped)
    if (surf.twin) {
      const end = Pos.length / 3;
      yield* rows(end - base, (i) => {
        const v = base + i;
        Pos.push(Pos[v * 3], Pos[v * 3 + 1], -Pos[v * 3 + 2]);
        Nor.push(Nor[v * 3], Nor[v * 3 + 1], -Nor[v * 3 + 2]);
        Col.push(Col[v * 3], Col[v * 3 + 1], Col[v * 3 + 2]);
        Look.push(Look[v * 4], Look[v * 4 + 1], Look[v * 4 + 2], Look[v * 4 + 3]);
        Flow.push(Flow[v * 3], Flow[v * 3 + 1], -Flow[v * 3 + 2]);
        for (let k = 0; k < 4; k++) {
          SI.push(twin[SI[v * 4 + k]]);
          SW.push(SW[v * 4 + k]);
        }
      }, tk);
      for (let t = 0; t < tris.length; t += 3) idx.push(end + tris[t], end + tris[t + 2], end + tris[t + 1]);
      parts[surf.name] += tris.length / 3;
    }
    stages.attributes += now() - tc;
    stages[surf.name] = now() - ts;
  }
  yield* pause(tk);
  shareOut(skeleton, Pos, SI, SW);
  yield* pause(tk);
  const vertices = Pos.length / 3;
  const index = vertices > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  const out = {
    position: new Float32Array(Pos),
    normal: new Float32Array(Nor),
    color: new Float32Array(Col.map((c) => Math.min(1, Math.max(0, c)))),
    look: new Float32Array(Look),
    flow: new Float32Array(Flow),
    skinIndex: new Uint16Array(SI),
    skinWeight: new Float32Array(SW),
    index,
    bind: bind.q,
    coat,
    counts: { triangles: idx.length / 3, vertices, parts, ms: now() - t0, longestStep: Math.max(tk.worst, now() - tk.t), stages },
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

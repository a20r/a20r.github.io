// Owner: fiona look. The dog as plain arrays: her skin as one field of rounded forms polygonised in two pieces (head; body, legs and tail), her ears, eyes,
// tongue and collar as surfaces of their own, and her coat as a table of painted volumes that the figure's shader and coatAt() both read.

import { ell, cone, box, band, plane, cut, keep, both, compile, field, gradient, polygonise, project, decimate, adjacency, rows, qmul, qaxis, qrot, now, due, pause } from '../rider/sdf.js';
import { restWorld } from './skeleton.js';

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
  black: { c: 0x12151a, r: 0.68, f: 1 },
  tan: { c: 0xcba274, r: 0.88, f: 1 },
  cream: { c: 0xdcc39a, r: 0.9, f: 1 },
  grey: { c: 0xa29b92, r: 0.85, f: 1 },
  frost: { c: 0xc4c1bb, r: 0.85, f: 1 },
  tick: { c: 0x2c2420, r: 0.8, f: 1 },
  cheek: { c: 0x46382b, r: 0.85, f: 1 },
  nose: { c: 0x070708, r: 0.68, f: 0 },
  lip: { c: 0x141011, r: 0.55, f: 0 },
  mouth: { c: 0x6e3a44, r: 0.5, f: 0 },
  tongue: { c: 0xcf8693, r: 0.5, f: 0 },
  tooth: { c: 0xe9e3d2, r: 0.35, f: 0 },
  eye: { c: 0x120b08, r: 0.14, f: 0 },
  amber: { c: 0x2a1c14, r: 0.14, f: 0 },
  lid: { c: 0x070707, r: 0.95, f: 0 },
  collar: { c: 0xdede6e, r: 0.7, f: 0 },
  web: { c: 0x191c1c, r: 0.8, f: 0 },
  buckle: { c: 0x151516, r: 0.45, f: 0 },
  steel: { c: 0xb4b8bd, r: 0.3, f: 0 },
  sun: { c: 0xf0b030, r: 0.7, f: 0 },
  scroll: { c: 0xd9b860, r: 0.7, f: 0 },
  line: { c: 0x512a02, r: 0.7, f: 0 },
  flame: { c: 0xb85630, r: 0.7, f: 0 },
};
export const TONE_NAMES = Object.keys(TONES);

// what a vertex is, in dogLook.x: the coat is painted per pixel on fur; an ear is black whatever lies under it; an eye is drawn on
// its cap; the collar's band is drawn round its ring; the rest wear their vertex colour
export const PART = { fur: 0, ear: 1, eye: 2, plain: 3, band: 4 };

// The head is laid out along its own axis, from the back of the skull to the tip of the nose: the axis starts at AXIS.o in the head's
// space and dips by AXIS.tilt (degrees) in the rest pose. u runs along it, v up from it.
export const AXIS = { o: [-0.012, 0.03], tilt: 10 };
const TC = Math.cos((AXIS.tilt * Math.PI) / 180);
const TS = Math.sin((AXIS.tilt * Math.PI) / 180);
// a place on the head given along its axis, in the head's space
export const onHead = (u, v, z = 0) => [AXIS.o[0] + u * TC + v * TS, AXIS.o[1] - u * TS + v * TC, z];

// The eye as drawn on its cap, out along axis: the radius of the dome the lids make, how far the brow and cheek running into it keep it under the skin
// at the eye point, how far the cap stands off the skin and its radius across,
// the lids' opening as half width and half heights up and down, how far the outer corner sits above the inner (per m across), the dark rim's
// width as a share of the opening, the iris and pupil radii, the catch light as [across, up, radius], what shows of the ball beside the iris (linear).
export const EYE = { axis: [0.86, -0.07, 0.5], ball: 0.0165, sunk: 0.0032, lift: 0.0004, cap: 0.0125, open: [0.0095, 0.007, 0.007], slant: -0.05, rim: 0.2, iris: 0.0092, pupil: 0.005, light: [0.002, 0.003, 0.0015], white: [0.035, 0.02, 0.016] };

// Painted volumes in model space at the bind pose, later layers over earlier: ellipsoids (centre, radii, degrees about Z; m mirrored in z) less the cut ones.
// a: opacity, edge: half width of the soft border, rag: how far noise moves it so no patch has a drawn outline, speck: [scale, level] for dots only,
// streak: [scale across, scale along, level] with dir, the way the hair lies there, for single pale hairs among the dark.
export function coatLayers(skeleton) {
  const rest = restWorld(skeleton);
  const hj = rest.head;
  const d = skeleton.dims;
  const A = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    return [hj[0] + p[0], hj[1] + p[1], p[2]];
  };
  // the same on the lower jaw, which the bind pose holds open
  const jc = Math.cos(-d.jawOpen);
  const js = Math.sin(-d.jawOpen);
  const J = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    const x = p[0] - d.jaw[0];
    const y = p[1] - d.jaw[1];
    return [hj[0] + d.jaw[0] + x * jc - y * js, hj[1] + d.jaw[1] + x * js + y * jc, p[2]];
  };
  const E = (c, r, rot = 0, m = false) => ({ c, r, rot, m });
  const M = (c, r, rot = 0) => E(c, r, rot, true);
  const tilt = -AXIS.tilt;
  const drop = tilt - (d.jawOpen * 180) / Math.PI;
  const spot = (x, y, z, r) => M([x, y, z], [r, r * 1.15, r]);
  // the way the hair lies: up and back over the forehead and skull, back and down on the cheeks, forward down the muzzle
  const up = [-0.35, 0.94, 0];
  const back = [-0.8, -0.6, 0];
  return [
    {
      tone: 'black', edge: 0.004, rag: 0.009, shapes: [
        // the saddle: back and flanks from the withers to the tail root, the shoulders down to the elbows
        E([-0.03, 0.3, 0], [0.19, 0.135, 0.16]),
        M([0.13, 0.228, 0.06], [0.052, 0.085, 0.05]),
        // the back of the neck up to the skull, the skull and the face down to the stop, the cheeks beside the muzzle
        E([0.145, 0.33, 0], [0.065, 0.05, 0.07], 35),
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
    // the thighs are black down to the stifles, over the white of the belly
    { tone: 'black', edge: 0.004, rag: 0.008, shapes: [M([-0.1, 0.19, 0.062], [0.058, 0.086, 0.04])], cut: [] },
    // a clean wedge of white up the left of the neck
    { tone: 'white', edge: 0.003, rag: 0.004, shapes: [E([0.15, 0.318, -0.042], [0.034, 0.062, 0.044], 32)], cut: [] },
    // the black of the cheek is brown in the sun under the ear and below the eye, and a little over the brow: never orange
    { tone: 'cheek', a: 0.8, edge: 0.014, rag: 0.012, shapes: [M(A(0.052, -0.03, 0.046), [0.03, 0.032, 0.02], tilt)], cut: [] },
    { tone: 'cheek', a: 0.45, edge: 0.01, rag: 0.008, shapes: [M(A(0.088, -0.02, 0.04), [0.018, 0.013, 0.012], tilt), M(A(0.099, 0.024, 0.033), [0.009, 0.006, 0.009], tilt)], cut: [] },
    {
      // pale cream to light tan in the feathering down the back of the thighs to the hocks and under the tail, and the ring of the rosette on her left hip
      tone: 'tan', a: 0.8, edge: 0.009, rag: 0.01, shapes: [
        M([-0.18, 0.185, 0.034], [0.022, 0.072, 0.03]),
        M([-0.168, 0.07, 0.05], [0.016, 0.05, 0.018]),
        E([-0.2, 0.25, 0], [0.02, 0.03, 0.03]),
        E([-0.186, 0.214, -0.036], [0.021, 0.04, 0.028]),
      ],
      cut: [],
    },
    { tone: 'white', a: 0.5, edge: 0.004, rag: 0, streak: [520, 60, 0.42], dir: [-0.25, -0.97, 0], shapes: [M([-0.18, 0.17, 0.034], [0.026, 0.09, 0.034]), E([-0.2, 0.25, 0], [0.024, 0.034, 0.034])], cut: [] },
    { tone: 'white', a: 0.85, edge: 0.004, rag: 0.004, shapes: [E([-0.19, 0.214, -0.038], [0.011, 0.023, 0.02])], cut: [] },
    // a black patch at her right hock
    { tone: 'black', edge: 0.003, rag: 0.004, shapes: [E([-0.158, 0.088, 0.056], [0.017, 0.024, 0.02])], cut: [] },
    { tone: 'cream', a: 0.8, edge: 0.01, rag: 0.008, shapes: [E([0.19, 0.285, 0.05], [0.02, 0.03, 0.02])], cut: [] },
    // grey where the black of the face runs into the white of the muzzle, and white hairs lying out over the black round it
    { tone: 'grey', a: 0.5, edge: 0.012, rag: 0.012, shapes: [E(A(0.152, -0.034), [0.06, 0.047, 0.043], tilt), E(A(0.128, -0.003), [0.03, 0.018, 0.026], tilt)], cut: [E(A(0.16, -0.036), [0.046, 0.034, 0.029], tilt)] },
    { tone: 'white', a: 0.7, edge: 0.005, rag: 0.006, streak: [1300, 150, 0.54], dir: back, shapes: [E(A(0.153, -0.034), [0.059, 0.046, 0.041], tilt), E(A(0.128, -0.003), [0.029, 0.017, 0.025], tilt)], cut: [] },
    // frost: single pale hairs in the black over the brows, round and under the eyes, on the cheeks and thinly over the skull
    { tone: 'frost', a: 0.5, edge: 0.008, rag: 0.006, streak: [1500, 170, 0.55], dir: up, shapes: [M(A(0.104, 0.027, 0.021), [0.014, 0.012, 0.019], tilt)], cut: [] },
    { tone: 'frost', a: 0.4, edge: 0.01, rag: 0.006, streak: [1500, 170, 0.58], dir: back, shapes: [M(A(0.094, -0.014, 0.038), [0.024, 0.018, 0.016], tilt)], cut: [] },
    { tone: 'frost', a: 0.22, edge: 0.016, rag: 0.008, streak: [1400, 150, 0.68], dir: up, shapes: [E(A(0.066, 0.04), [0.05, 0.026, 0.045], tilt)], cut: [] },
    // the blaze: salt and pepper up from the muzzle between the eyes, wide at its foot, thinning and fading on the forehead
    { tone: 'frost', a: 0.95, edge: 0.004, rag: 0.004, streak: [1300, 150, 0.36], dir: up, shapes: [E(A(0.122, 0.012), [0.012, 0.013, 0.013], tilt), E(A(0.108, 0.034), [0.022, 0.026, 0.004], tilt)], cut: [] },
    { tone: 'white', a: 0.35, edge: 0.004, rag: 0.004, shapes: [E(A(0.124, 0.01), [0.007, 0.011, 0.006], tilt), E(A(0.114, 0.028), [0.012, 0.016, 0.0016], tilt)], cut: [] },
    // her muzzle has gone grey: fine ticking round the nose and along the lips, darker dots where the whiskers root
    { tone: 'grey', a: 0.3, edge: 0.012, rag: 0.008, shapes: [E(A(0.15, 0.003), [0.02, 0.013, 0.03], tilt)], cut: [] },
    { tone: 'grey', a: 0.5, edge: 0.008, rag: 0.006, speck: [900, 0.52], shapes: [E(A(0.158, -0.002), [0.02, 0.02, 0.03], tilt), M(A(0.142, -0.042, 0.027), [0.036, 0.011, 0.012], tilt + 11)], cut: [] },
    { tone: 'tick', a: 0.5, edge: 0.004, rag: 0, speck: [330, 0.7], shapes: [M(A(0.156, -0.021, 0.022), [0.017, 0.013, 0.014], tilt)], cut: [] },
    { tone: 'tick', a: 0.7, edge: 0.006, rag: 0.006, speck: [420, 0.56], shapes: [M(A(0.146, -0.004, 0.022), [0.012, 0.008, 0.009], tilt)], cut: [] },
    {
      // round black spots down the front of the forelegs and on the lower hind legs
      tone: 'black', a: 0.9, edge: 0.0012, rag: 0.0015, shapes: [
        spot(0.134, 0.138, 0.046, 0.0034), spot(0.129, 0.117, 0.062, 0.004), spot(0.135, 0.094, 0.044, 0.003), spot(0.131, 0.074, 0.058, 0.0036),
        spot(0.121, 0.15, 0.067, 0.0032), spot(0.137, 0.047, 0.051, 0.0028), spot(0.124, 0.1, 0.066, 0.0026),
        spot(-0.134, 0.108, 0.058, 0.0034), spot(-0.139, 0.064, 0.046, 0.003), spot(-0.137, 0.042, 0.058, 0.0034), spot(-0.118, 0.132, 0.062, 0.003),
      ],
      cut: [],
    },
    // dark pads under the paws: the turned-under fur there would catch the light off the ground and draw a pale rim
    { tone: 'black', a: 0.85, edge: 0.003, rag: 0.001, shapes: [M([d.frontPad[0] + 0.008, 0, d.frontPad[2]], [0.04, 0.006, 0.028]), M([d.hindPad[0] + 0.008, 0, d.hindPad[2]], [0.04, 0.006, 0.028])], cut: [] },
    // toes: the three partings between the four toes of each paw, shaded where the hair parts
    { tone: 'tick', a: 0.55, edge: 0.0016, rag: 0, shapes: [-1, 0, 1].flatMap((k) => [M([d.frontPad[0] + 0.035, 0.011, d.frontPad[2] + k * 0.0088], [0.012, 0.013, 0.0012]), M([d.hindPad[0] + 0.035, 0.011, d.hindPad[2] + k * 0.0088], [0.012, 0.013, 0.0012])]), cut: [] },
    { tone: 'nose', edge: 0.0008, rag: 0, shapes: [E(A(0.1635, 0.0005), [0.0122, 0.0146, 0.0169], tilt + 6)], cut: [] },
    // the lips: black skin round the hollow of the mouth and the trough of the lower jaw, the line down from the nose; then the inside, dark pink past the lips
    { tone: 'lip', edge: 0.001, rag: 0, shapes: [E(A(0.122, -0.043), [0.0495, 0.0235, 0.0365], tilt), E(J(0.124, -0.0315), [0.0425, 0.013, 0.03], drop), E(A(0.1755, -0.024), [0.0045, 0.0125, 0.001], tilt)], cut: [] },
    // the dark line of the lips where the upper lip's edge turns under, seen with the mouth shut
    { tone: 'lip', a: 0.75, edge: 0.0016, rag: 0.001, shapes: [E(A(0.162, -0.0405), [0.016, 0.003, 0.03], tilt), M(A(0.143, -0.0495, 0.027), [0.021, 0.0028, 0.012], tilt + 11)], cut: [] },
    { tone: 'mouth', edge: 0.0015, rag: 0, shapes: [E(A(0.122, -0.043), [0.046, 0.021, 0.03], tilt)], cut: [E(A(0.122, -0.062), [0.08, 0.021, 0.06], tilt)] },
    { tone: 'mouth', edge: 0.001, rag: 0, shapes: [E(J(0.122, -0.0335), [0.034, 0.0065, 0.0178], drop)], cut: [] },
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
  const A = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    return [hj[0] + p[0], hj[1] + p[1], p[2]];
  };
  const tilt = [0, 0, -AXIS.tilt];
  const sh = d.shoulder;
  const el = d.elbow;
  const wr = d.wrist;
  const hp = d.hip;
  const st = d.stifle;
  const hk = d.hock;
  const tl = d.tail;
  const t2 = [tl[0] + d.tailStep[0][0], tl[1] + d.tailStep[0][1]];
  const t3 = [t2[0] + d.tailStep[1][0], t2[1] + d.tailStep[1][1]];
  const tip = [t3[0] + d.tailTip[0], t3[1] + d.tailTip[1]];

  const legs = both([
    // the shoulder under the coat, a slim forearm that is slimmest above the paw, its feather as a fin down the back edge, a big round paw
    W(0.3, E('upperArmR', [0.134, 0.214, sh[2] + 0.002], [0.04, 0.056, 0.025], 0.025)),
    W(0.3, C('upperArmR', sh, el, 0.027, 0.021, 0.025)),
    W(0.4, C('forearmR', el, wr, 0.0205, 0.0145, 0.015)),
    F(0.022, E('forearmR', [el[0] - 0.014, 0.108, el[2]], [0.018, 0.05, 0.009], 0.012)),
    W(0.4, C('frontPawR', wr, [0.123, 0.022, wr[2]], 0.0145, 0.0165, 0.012)),
    W(0.5, E('frontPawR', [0.136, 0.0155, wr[2]], [0.034, 0.0165, 0.025], 0.012)),
    // the thigh: a flat-sided muscle that narrows to a slim second thigh, the point of the hock, a thin metatarsus; the breeches as a fin behind
    W(0.3, E('thighR', [-0.116, 0.2, hp[2]], [0.05, 0.068, 0.019], 0.025)),
    W(0.3, C('thighR', hp, st, 0.025, 0.021, 0.02)),
    F(0.03, E('thighR', [-0.162, 0.204, hp[2] - 0.006], [0.021, 0.056, 0.015], 0.02)),
    W(0.4, C('shankR', st, hk, 0.021, 0.0125, 0.018)),
    W(0.3, E('shankR', [hk[0] - 0.004, hk[1] + 0.004, hk[2]], [0.014, 0.016, 0.012], 0.008)),
    W(0.4, C('hindPawR', hk, [-0.148, 0.024, hk[2]], 0.0125, 0.0165, 0.012)),
    W(0.5, E('hindPawR', [-0.134, 0.017, hk[2]], [0.033, 0.0185, 0.024], 0.012)),
  ]);

  const trunk = [
    // deep ribs, a shallower and narrower loin behind them so the belly line rises to the groin, a croup that slopes to the tail
    W(0.25, E('chest', [0.078, 0.25, 0], [0.105, 0.09, 0.078], 0.035)),
    W(0.25, E('chest', [0.098, 0.292, 0], [0.05, 0.036, 0.05], 0.03)),
    W(0.25, E('loin', [-0.04, 0.264, 0], [0.088, 0.072, 0.061], 0.035)),
    W(0.25, E('pelvis', [-0.125, 0.266, 0], [0.068, 0.058, 0.058], 0.03, [0, 0, 14])),
    // the seat bones under the tail: what she sits on
    W(0.25, E('pelvis', [-0.164, 0.218, 0], [0.028, 0.038, 0.036], 0.02)),
    // the fringe of the belly, from behind the elbows up toward the flank
    F(0.03, E('chest', [0.04, 0.166, 0], [0.095, 0.03, 0.036], 0.02, [0, 0, -12])),
    // the neck: narrower than the skull and the shoulders; the ruff at the throat, the bib down the front of the chest and its feather between the forelegs
    W(0.4, C('neck', [0.12, 0.278, 0], [0.186, 0.335, 0], 0.05, 0.043, 0.025)),
    W(1, E('neck', [0.174, 0.27, 0], [0.028, 0.042, 0.034], 0.03)),
    W(1, E('chest', [0.166, 0.226, 0], [0.038, 0.06, 0.048], 0.03)),
    W(1, E('chest', [0.168, 0.178, 0], [0.027, 0.028, 0.028], 0.02)),
    // the tail: thin, with its plume as a flag of hair under the outer two thirds that runs to a point
    W(0.3, C('tail1', [tl[0] + 0.02, tl[1], 0], t2, 0.0125, 0.0105, 0.02)),
    W(0.5, C('tail2', t2, t3, 0.0105, 0.0105, 0.015)),
    W(0.8, C('tail3', t3, tip, 0.0105, 0.004, 0.012)),
    F(0.03, E('tail2', [(t2[0] + t3[0]) / 2 - 0.008, (t2[1] + t3[1]) / 2 - 0.014, 0], [0.044, 0.024, 0.008], 0.012, [0, 0, -17])),
    F(0.03, E('tail3', [t3[0] - 0.024, t3[1] + 0.002, 0], [0.04, 0.023, 0.008], 0.012, [0, 0, -34])),
  ];

  // the head along its axis: a broad skull, a forehead that falls steeply to a deep stop between the eyes, the eyes under the brow on the
  // slopes each side of it, a short wide deep muzzle with cushioned flews that hang over the lower jaw, a wide nose that tips up
  const ball = eyeBall(skeleton);
  const head = [
    W(0.45, E('head', A(0.06, 0.006), [0.048, 0.046, 0.052], 0.02, tilt)),
    W(0.3, E('head', A(0.103, 0.019), [0.02, 0.025, 0.025], 0.016, tilt)),
    W(0.6, E('head', A(0.028, -0.022), [0.036, 0.044, 0.044], 0.03, tilt)),
    // the skull is broad across its top
    ...both([W(0.45, E('head', A(0.056, 0.026, 0.028), [0.036, 0.026, 0.026], 0.02, tilt))]),
    W(0.45, E('head', A(0.05, 0.03), [0.042, 0.03, 0.04], 0.02, tilt)),
    ...both([W(0.3, E('head', A(0.078, -0.022, 0.034), [0.03, 0.022, 0.019], 0.02, tilt))]),
    // the brow over each eye, and the dome the lids make over the ball
    ...both([W(0.2, E('head', A(0.091, 0.027, 0.027), [0.012, 0.008, 0.016], 0.01, tilt))]),
    ...both([W(0, ell('head', L('head', ball), [EYE.ball, EYE.ball, EYE.ball], 0.004))]),
    // the muzzle: its bridge runs level from the stop to the top of the nose, its front falls straight to the lips
    W(0.05, E('head', A(0.14, -0.008), [0.031, 0.024, 0.03], 0.012, tilt)),
    W(0.05, C('head', A(0.116, 0.005), A(0.158, 0.006), 0.011, 0.0095, 0.01)),
    ...both([W(0.05, E('head', A(0.156, -0.021, 0.016), [0.017, 0.0175, 0.017], 0.008, tilt))]),
    // the flews: deepest toward the corners of the mouth
    ...both([W(0.1, E('head', A(0.134, -0.036, 0.025), [0.034, 0.016, 0.0125], 0.008, [0, 0, 11]))]),
    // the nose: a wide pad that leans back toward its top, a nostril each side, the groove down to the lip
    W(0, E('head', A(0.1625, 0.0005), [0.0105, 0.0132, 0.0158], 0.003, [0, 0, 6])),
    ...both([cut(E('head', A(0.1725, -0.003, 0.0075), [0.0042, 0.0034, 0.0042], 0, tilt), 0.0015)]),
    ...both([cut(E('head', A(0.168, -0.0045, 0.0142), [0.0048, 0.002, 0.004], 0, tilt), 0.001)]),
    cut(E('head', A(0.1745, -0.024, 0), [0.004, 0.012, 0.0016], 0, tilt), 0.0015),
    // the lower jaw on its own bone: it parts from the muzzle as the mouth opens, and lies between the flews when it shuts
    W(0.1, C('jaw', A(0.08, -0.042), A(0.146, -0.042), 0.016, 0.011, 0.008)),
    ...both([W(0.1, E('jaw', A(0.118, -0.04, 0.017), [0.036, 0.011, 0.011], 0.006, tilt))]),
    W(0.1, E('jaw', A(0.15, -0.044), [0.012, 0.0105, 0.022], 0.006, tilt)),
    // the lower lip rolls up in front of the teeth and meets the upper lip from inside
    W(0, E('jaw', A(0.1605, -0.0355), [0.0058, 0.0058, 0.019], 0.003, tilt)),
    // the inside of the mouth: a hollow under the palate between the flews, a trough in the lower jaw for the tongue
    cut(E('head', A(0.122, -0.043), [0.045, 0.02, 0.029], 0, tilt), 0.003),
    cut(E('jaw', A(0.122, -0.032), [0.036, 0.0075, 0.0192], 0, tilt), 0.002),
  ];
  // the lips part cleanly: the jaw holds its own skin and the muzzle's forms hold theirs
  for (const f of head) if (f.bone === 'jaw') f.fo = 0.006;

  // one skin for all of it; the head and the body pieces are cut from it by an ellipsoid round the head, and lie over each other by OVERLAP
  const skin = [...trunk, ...legs, ...head];
  const cutC = L('head', [hj[0] + 0.075, hj[1] - 0.005, 0]);
  const cutR = [0.112, 0.105, 0.085];

  // an ear: a broad flap under long wavy fur hung from the temple, wider and farther out toward its lower end, which hangs well below the jaw;
  // the fur layer's curls stand off it
  const er = [hj[0] + d.ear[0], hj[1] + d.ear[1], d.ear[2]];
  const lean = [12, 0, 0];
  const ear = [
    E('ear1R', [er[0] - 0.003, er[1] - 0.024, er[2] + 0.003], [0.026, 0.026, 0.017], 0.02, lean),
    E('ear1R', [er[0] - 0.006, er[1] - 0.056, er[2] + 0.014], [0.036, 0.038, 0.021], 0.02, lean),
    // two locks of unequal length at its lower end
    E('ear2R', [er[0] + 0.002, er[1] - 0.098, er[2] + 0.027], [0.03, 0.036, 0.022], 0.014, lean),
    E('ear2R', [er[0] - 0.027, er[1] - 0.09, er[2] + 0.024], [0.026, 0.034, 0.02], 0.014, lean),
    // the long wavy hair of its lower edge
    F(0.022, E('ear2R', [er[0] - 0.002, er[1] - 0.124, er[2] + 0.031], [0.03, 0.02, 0.014], 0.012, lean)),
  ];

  // an eye: a cap lying on the dome of the lids; the lids' opening, the iris and the pupil are drawn on it, and outside the opening it wears the coat
  const eye = [ell('head', L('head', ball), [EYE.ball + EYE.lift, EYE.ball + EYE.lift, EYE.ball + EYE.lift], 0)];

  // the tongue: thick, lying in the trough of the lower jaw, its tip just over the lower teeth; a groove down its middle
  const tongue = [
    E('tongue', A(0.116, -0.0305), [0.036, 0.0058, 0.0145], 0.004, tilt),
    E('tongue', A(0.15, -0.0262), [0.013, 0.0042, 0.014], 0.006, [0, 0, -16]),
    cut(E('tongue', A(0.13, -0.0222), [0.03, 0.0022, 0.0012], 0, tilt), 0.002),
  ];

  // the teeth: the lower incisors and canines and the first teeth behind them on the jaw, the upper canines and incisors under the lip
  const teeth = [
    E('jaw', A(0.1595, -0.0315), [0.0021, 0.0036, 0.0125], 0.0006, tilt),
    ...both([C('jaw', A(0.152, -0.037, 0.016), A(0.1538, -0.0272, 0.017), 0.0028, 0.001, 0.0006)]),
    ...both([E('jaw', A(0.141, -0.0315, 0.0195), [0.0038, 0.003, 0.0019], 0.0006, tilt)]),
    ...both([E('jaw', A(0.131, -0.0315, 0.0205), [0.0038, 0.0028, 0.0019], 0.0006, tilt)]),
    ...both([E('jaw', A(0.12, -0.0315, 0.021), [0.0042, 0.003, 0.002], 0.0006, tilt)]),
    E('head', A(0.1635, -0.027), [0.002, 0.0038, 0.011], 0.0006, tilt),
    ...both([C('head', A(0.1555, -0.025, 0.0195), A(0.1565, -0.0365, 0.02), 0.003, 0.001, 0.0006)]),
  ];

  // the collar: a yellow ribbon collar with a repeating sun emblem, flat on the coat at the base of the neck and lost in the bib at
  // the throat; its buckle on her left, the ring for the lead beside it
  const ring = collarRing(skeleton);
  const turn = [0, 0, COLLAR.turn];
  const onRing = (deg, out) => {
    const a = (deg * Math.PI) / 180;
    const r = [(COLLAR.rx + out) * Math.cos(a), (COLLAR.rz + out) * Math.sin(a)];
    return L('neck', [ring.c[0] + ring.b[0] * r[0], ring.c[1] + ring.b[1] * r[0], r[1]]);
  };
  const collar = [
    T(band('neck', L('neck', ring.c), COLLAR.rx, COLLAR.rz, COLLAR.half, 0.0015, 0.002, turn), 'collar'),
    T(box('neck', onRing(-90, 0.001), [0.013, 0.0098, 0.0042], 0.003, 0.002, turn), 'buckle'),
    T(ell('neck', onRing(-58, 0.0015), [0.0075, 0.0088, 0.0048], 0.002, [0, -32, COLLAR.turn]), 'steel'),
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
      { name: 'head', shapes: skin, piece: 'head', falloff: 0.022, smooth: 3, part: PART.fur },
      { name: 'body', shapes: skin, piece: 'body', falloff: 0.03, smooth: 4, part: PART.fur },
      { name: 'ear', shapes: ear, falloff: 0.03, smooth: 3, twin: true, part: PART.ear, wave: 1 },
      { name: 'eye', shapes: eye, mesh: (most) => eyeCap(skeleton, most), rigid: 'head', twin: true, part: PART.eye, tone: 'eye', lies: true },
      { name: 'tongue', shapes: tongue, rigid: 'tongue', hide: true, part: PART.plain, tone: 'tongue' },
      { name: 'teeth', shapes: teeth, falloff: 0.0008, hide: true, part: PART.plain, tone: 'tooth' },
      { name: 'collar', shapes: collar, rigid: 'neck', hide: true, part: PART.plain, tone: 'collar' },
    ],
  };
}

// The collar's ring: half its width, half the ribbon's, its radii toward the throat and across, how it is turned about Z in the neck's
// space, how far its centre sits toward the throat from DIMS.collar, the emblems round it and the radius of one.
export const COLLAR = { half: 0.0095, ribbon: 0.0068, rx: 0.063, rz: 0.0545, turn: -58, off: 0.0075, count: 18, emblem: 0.006 };
// its frame in the bind pose: centre c, axis a across the band, b toward the throat; the third axis is +Z, her right
export function collarRing(skeleton) {
  const nk = restWorld(skeleton).neck;
  const d = skeleton.dims;
  const t = (COLLAR.turn * Math.PI) / 180;
  const a = [-Math.sin(t), Math.cos(t), 0];
  const b = [Math.cos(t), Math.sin(t), 0];
  return { c: [nk[0] + d.collar[0] + b[0] * COLLAR.off, nk[1] + d.collar[1] + b[1] * COLLAR.off, 0], a, b };
}
// The band's colour at a point of the bind pose, out = [r, g, b (linear)]: black webbing at the edges, a pale ribbon, and round it a row
// of suns, each a golden disc in a wheel of twelve curling flames. px: the width of a pixel there in metres (0: full detail).
export function collarAt(ring, x, y, z, px, out) {
  const k = COLLAR;
  const qx = x - ring.c[0];
  const qy = y - ring.c[1];
  const h = qx * ring.a[0] + qy * ring.a[1];
  const rb = qx * ring.b[0] + qy * ring.b[1];
  const R = Math.hypot(rb, z);
  const s = (Math.atan2(z, rb) * k.count) / (2 * Math.PI);
  const along = ((s - Math.floor(s + 0.5)) * 2 * Math.PI * R) / k.count;
  const rho = Math.hypot(along, h) / k.emblem;
  const th = Math.atan2(h, along);
  const e = px / k.emblem;
  const curl = Math.cos(12 * th + 5 * (rho - 0.34));
  const thr = -0.5 + Math.min(1, Math.max(0, (rho - 0.34) / 0.66));
  const inWheel = 1 - smooth(0.92 - e, 1 + e, rho);
  const flame = inWheel * smooth(thr - 0.06 - 4 * e, thr + 0.06 + 4 * e, curl);
  const inner = inWheel * smooth(thr + 0.34 - 4 * e, thr + 0.46 + 4 * e, curl);
  const disc = 1 - smooth(0.34 - e, 0.34 + e, rho);
  const rim = disc * smooth(0.26 - e, 0.3 + e, rho);
  const seen = 1 - smooth(0.2, 0.55, e);
  const dot = 0.62 * (1 - smooth(0.55, 1.05, rho));
  const web = smooth(k.ribbon - px, k.ribbon + px, Math.abs(h));
  for (let i = 0; i < 3; i++) {
    let c = LIN.collar[i] + (LIN.line[i] - LIN.collar[i]) * flame;
    c += (LIN.scroll[i] + (LIN.flame[i] - LIN.scroll[i]) * (1 - smooth(0.4, 0.7, rho)) - c) * inner;
    c += (LIN.sun[i] - c) * disc;
    c += (LIN.line[i] - c) * rim;
    const far = LIN.collar[i] + (LIN.sun[i] * 0.6 + LIN.flame[i] * 0.4 - LIN.collar[i]) * dot;
    c = far + (c - far) * seen;
    out[i] = c + (LIN.web[i] - c) * web;
  }
  return out;
}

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

// The right eye's cap as rings round the axis, just off the dome of the lids: a clean face to draw the eye on, in at most `budget` triangles.
function eyeCap(skeleton, budget) {
  const c = eyeBall(skeleton);
  const { n, a, u } = eyeFrame();
  const pos = [];
  const tris = [];
  const fine = budget >= 98;
  const SEG = fine ? 14 : 12;
  const R = EYE.ball + EYE.lift;
  const most = (Math.asin(EYE.cap / R) * 180) / Math.PI;
  const rings = fine ? [0, most * 0.28, most * 0.55, most * 0.8, most] : [0, most * 0.5, most];
  const at = (deg, phi) => {
    const t = (deg * Math.PI) / 180;
    const cs = Math.cos(phi) * Math.sin(t);
    const sn = Math.sin(phi) * Math.sin(t);
    for (let k = 0; k < 3; k++) pos.push(c[k] + R * (Math.cos(t) * n[k] + cs * a[k] + sn * u[k]));
  };
  at(0, 0);
  for (let r = 1; r < rings.length; r++) for (let j = 0; j < SEG; j++) at(rings[r], (j / SEG) * 2 * Math.PI);
  const id = (r, j) => 1 + (r - 1) * SEG + (j % SEG);
  // a x u points into the head, so the rings are wound against their own turn to face out
  for (let j = 0; j < SEG; j++) tris.push(0, id(1, j + 1), id(1, j));
  for (let r = 1; r < rings.length - 1; r++) {
    for (let j = 0; j < SEG; j++) tris.push(id(r, j), id(r, j + 1), id(r + 1, j + 1), id(r, j), id(r + 1, j + 1), id(r + 1, j));
  }
  return { pos, tris };
}

// The eye at a point of the bind pose on its cap: out = [r, g, b (linear), roughness, catch light 0..1, open, rim].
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
  const lidD = Math.hypot(u / o[0], vs / (vs > 0 ? hu : hd)) - 1;
  const open = 1 - smooth(-0.1, 0.05, lidD);
  const r = Math.hypot(u, v);
  const iris = 1 - smooth(EYE.iris - 0.0005, EYE.iris + 0.0005, r);
  const pupil = 1 - smooth(EYE.pupil - 0.0006, EYE.pupil + 0.0006, r);
  // the iris is lighter in a ring between the pupil and its dark edge, most where the light comes through it from below
  const ring = smooth(EYE.pupil, EYE.iris * 0.72, r) * (1 - smooth(EYE.iris * 0.72, EYE.iris, r)) * (0.45 + 0.55 * smooth(-EYE.iris, EYE.iris, -v));
  // the upper lid shades the top of the eye
  const shade = 0.5 + 0.5 * smooth(-1, 0.15, -vs / hu);
  for (let k = 0; k < 3; k++) {
    let col = EYE.white[k] + (LIN.eye[k] + (LIN.amber[k] - LIN.eye[k]) * ring - EYE.white[k]) * iris;
    col *= 1 - 0.94 * pupil;
    out[k] = col * shade;
  }
  out[3] = TONES.eye.r;
  const g = EYE.light;
  out[4] = open * (1 - smooth(g[2] * 0.35, g[2], Math.hypot(u + s * g[0], v - g[1])));
  out[5] = open;
  out[6] = (1 - smooth(EYE.rim * 0.5, EYE.rim, lidD)) * (1 - open);
  return out;
}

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
    return { c: e.c, rows: [ax.map((v) => v / e.r[0]), ay.map((v) => v / e.r[1]), az.map((v) => v / e.r[2])], rmin: Math.min(...e.r), m: e.m };
  };
  const coat = layers.map((l) => ({ tone: l.tone, a: l.a === undefined ? 1 : l.a, edge: l.edge, rag: l.rag, speck: l.speck || null, streak: l.streak ? [...l.streak, ...unit(l.dir || [0, -1, 0])] : null, shapes: l.shapes.map(pack), cut: l.cut.map(pack) }));
  // for the fur layer: the volumes of longer and shorter hair, and the heights of the ear's root and lower end
  coat.hair = hairLayers(skeleton).map((l) => ({ zone: ZONE[l.zone], len: l.len, wave: l.wave, frost: l.frost, edge: l.edge, shapes: l.shapes.map(pack) }));
  const top = restWorld(skeleton).head[1] + skeleton.dims.ear[1];
  coat.ear = [top, top + skeleton.dims.earMid[1] + skeleton.dims.earTip[1] - 0.02];
  return coat;
}

export const STREAK = 0.12; // how soft a streak's edge is, in the noise's own units

// distance-like value to a packed ellipsoid: negative inside, about metres near its surface
function ellAt(e, x, y, z) {
  if (e.m) z = Math.abs(z);
  const dx = x - e.c[0];
  const dy = y - e.c[1];
  const dz = z - e.c[2];
  const r = e.rows;
  const u = r[0][0] * dx + r[0][1] * dy + r[0][2] * dz;
  const v = r[1][0] * dx + r[1][1] * dy + r[1][2] * dz;
  const w = r[2][0] * dx + r[2][1] * dy + r[2][2] * dz;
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
    for (const e of l.shapes) dd = Math.min(dd, ellAt(e, x, y, z));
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
export const ZONES = ['bare', 'body', 'muzzle', 'face', 'crown', 'ear', 'ruff', 'bib', 'belly', 'foreFeather', 'breeches', 'hock', 'paw', 'tail', 'plume'];
const ZONE = Object.fromEntries(ZONES.map((n, i) => [n, i]));
// the coat everywhere no volume says otherwise: metres, wave 0 straight to 1 loose curls, frost the share of pale grey strands among the dark
export const HAIR = { len: 0.014, wave: 0.3, frost: 0, earTop: 0.05, earEnd: 0.09 };

// Volumes of longer or shorter hair in model space at the bind pose, later over earlier, written as the coat's painted volumes are.
export function hairLayers(skeleton) {
  const rest = restWorld(skeleton);
  const hj = rest.head;
  const d = skeleton.dims;
  const A = (u, v, z = 0) => {
    const p = onHead(u, v, z);
    return [hj[0] + p[0], hj[1] + p[1], p[2]];
  };
  const E = (c, r, rot = 0, m = false) => ({ c, r, rot, m });
  const M = (c, r, rot = 0) => E(c, r, rot, true);
  const tilt = -AXIS.tilt;
  const el = d.elbow;
  const tl = d.tail;
  const tip = [tl[0] + d.tailStep[0][0] + d.tailStep[1][0] + d.tailTip[0], tl[1] + d.tailStep[0][1] + d.tailStep[1][1] + d.tailTip[1]];
  const mid = [(tl[0] + tip[0]) / 2, (tl[1] + tip[1]) / 2, 0];
  const lean = (Math.atan2(tip[1] - tl[1], tip[0] - tl[0]) * 180) / Math.PI + 180;
  return [
    // the skull's soft wisps, the frosted brows and cheeks, the short hair of the muzzle and round the eyes
    { zone: 'crown', len: 0.02, wave: 0.45, frost: 0.06, edge: 0.012, shapes: [E(A(0.04, 0.012), [0.066, 0.052, 0.06], tilt)] },
    { zone: 'face', len: 0.014, wave: 0.3, frost: 0.3, edge: 0.01, shapes: [M(A(0.066, -0.026, 0.034), [0.036, 0.032, 0.022], tilt), M(A(0.086, 0.026, 0.024), [0.022, 0.014, 0.02], tilt)] },
    { zone: 'muzzle', len: 0.006, wave: 0, frost: 0, edge: 0.008, shapes: [E(A(0.128, -0.014), [0.046, 0.04, 0.036], tilt), M(A(0.09, 0.004, 0.032), [0.016, 0.014, 0.014], tilt)] },
    // the ruff round the neck and the bib down the front of the chest, the fringe of the belly
    { zone: 'ruff', len: 0.04, wave: 0.7, frost: 0, edge: 0.015, shapes: [E([0.165, 0.288, 0], [0.05, 0.062, 0.062], 30)] },
    { zone: 'bib', len: 0.05, wave: 0.8, frost: 0, edge: 0.015, shapes: [E([0.172, 0.212, 0], [0.05, 0.085, 0.052])] },
    { zone: 'belly', len: 0.03, wave: 0.6, frost: 0, edge: 0.012, shapes: [E([0.03, 0.166, 0], [0.125, 0.036, 0.042], -10)] },
    // feathering down the back of the forelegs, the breeches, the back of the hocks, the tufts of the paws
    { zone: 'foreFeather', len: 0.035, wave: 0.7, frost: 0, edge: 0.008, shapes: [M([el[0] - 0.018, 0.1, el[2]], [0.022, 0.072, 0.016])] },
    { zone: 'breeches', len: 0.04, wave: 0.7, frost: 0, edge: 0.01, shapes: [M([-0.166, 0.198, 0.034], [0.03, 0.072, 0.032])] },
    { zone: 'hock', len: 0.02, wave: 0.5, frost: 0, edge: 0.006, shapes: [M([d.hock[0] - 0.014, 0.05, d.hock[2]], [0.014, 0.044, 0.014])] },
    { zone: 'paw', len: 0.015, wave: 0.5, frost: 0, edge: 0.008, shapes: [M([d.frontPad[0] + 0.006, 0.018, d.frontPad[2]], [0.045, 0.026, 0.032]), M([d.hindPad[0] + 0.006, 0.018, d.hindPad[2]], [0.045, 0.026, 0.032])] },
    // the tail: short above, the plume hanging under it and off its end
    { zone: 'tail', len: 0.022, wave: 0.4, frost: 0, edge: 0.01, shapes: [E(mid, [0.11, 0.03, 0.03], lean)] },
    { zone: 'plume', len: 0.065, wave: 0.6, frost: 0, edge: 0.012, shapes: [E([mid[0] - 0.012, mid[1] - 0.026, 0], [0.085, 0.026, 0.03], lean), E([tip[0] + 0.012, tip[1] - 0.006, 0], [0.03, 0.03, 0.03])] },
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
  desktop: { head: 2800, body: 1900, ear: 450, eye: 98, tongue: 110, teeth: 130, collar: 150 },
  low: { head: 1250, body: 900, ear: 220, eye: 36, tongue: 50, teeth: 70, collar: 70 },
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
  const guard = (x, y, z) => {
    let best = Infinity;
    for (const j of joints) best = Math.min(best, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    let f = Infinity;
    for (const j of face) f = Math.min(f, (x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2);
    return 1 + 2 * Math.exp(-best / (0.035 * 0.035)) + 3 * Math.exp(-f / (0.022 * 0.022));
  };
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
    if (surf.piece === 'head') shapes = [...shapes, keep(ell('head', made.cutC, made.cutR), 0)];
    if (surf.piece === 'body') shapes = [...shapes, cut(ell('head', made.cutC, made.cutR.map((r) => r - OVERLAP)), 0)];
    const { recs, F } = compile(shapes, skeleton, bind, null, outline ? SHADOW_INSET : 0);
    const fringed = !outline && surf.shapes.some((f) => f.fr);
    const core = !fringed ? null : surf.piece ? coreSkin : compile(surf.shapes.filter((f) => !f.fr), skeleton, bind, null, 0).F;
    if (due(tk)) yield* pause(tk);
    const h = CELLS[name][surf.name] || 0.003;
    // the grid covers the piece only
    let span = recs;
    if (surf.piece === 'head') span = [{ op: 0, k: 0, bc: recs[recs.length - 1].origin, br: Math.max(...made.cutR) }];
    if (surf.piece === 'body') span = recs.filter((r) => !['head', 'jaw'].includes(r.bone));
    let pos;
    let all3;
    let tc = ts;
    if (surf.mesh) {
      ({ pos, tris: all3 } = surf.mesh(TARGETS[name][surf.name]));
      // a cap that lies on the skin is laid onto it and stands just off it
      if (surf.lies) {
        pos = pos.slice();
        for (let v = 0; v < pos.length; v += 3) {
          for (let k = 0; k < 6; k++) {
            const dd = field(whole, pos[v], pos[v + 1], pos[v + 2], null);
            gradient(whole, pos[v], pos[v + 1], pos[v + 2], 0.0005, g);
            pos[v] -= g[0] * dd;
            pos[v + 1] -= g[1] * dd;
            pos[v + 2] -= g[2] * dd;
          }
          pos[v] += g[0] * EYE.lift;
          pos[v + 1] += g[1] * EYE.lift;
          pos[v + 2] += g[2] * EYE.lift;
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
      const shade = surf.lies ? 0.6 + 0.4 * openness(whole, p, g, 0.006) : (tone ? 0.85 : 0.6) + (tone ? 0.15 : 0.4) * openness(F, p, g, Math.max(h, 0.006));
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

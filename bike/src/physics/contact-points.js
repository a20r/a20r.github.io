// Spheres that stand in for the parts of the bike that can touch the ground
// when it is dropped or tipped over. Centres are in the body's local frame.

import { WHEEL, PT, DRIVE, TUBE, GRIP } from '../spec.js';

// Shape details that spec.js does not carry, from the part build sheets.
const STEM_HALF_HEIGHT = 0.0175; // steerer clamp centre up to its top edge
const STEM_WALL = 0.0016; // tube wall of both stem clamps
const TOP_CAP = 0.003; // brass cap on top of the stem
const SADDLE_NOSE_DROP = 0.010; // top of the nose below the top surface at the clamp
const SADDLE_TAIL_RISE = 0.014; // crest of the tail above the top surface at the clamp
const SADDLE_WING_STATION = 0.81; // widest point, as a share of the length behind the nose tip
const SADDLE_WING_RISE = 0.008; // top surface at the wings above the top surface at the clamp
const PEDAL_EDGE_HALF = 0.025; // the two long edges of the cage end this far either side of the platform centre

// (x, y) are along and across the saddle rails from the rail clamp, x toward the nose.
function saddlePoint(x, y, z) {
  const S = PT.saddle;
  const a = S.levelAngle + S.railTilt;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [S.railClamp[0] + x * c - y * s, S.railClamp[1] + x * s + y * c, z];
}

export function contactSpheres() {
  const list = [];
  const add = (body, p, r, mu, label) => list.push({ body, p, r, mu, label, ring: false });
  const S = PT.steer;
  const A = PT.swingarm;
  const D = PT.saddle;
  const P = DRIVE.pedal;

  // the closed grip end stands a little beyond the bar end; its sphere sits on the bar axis, flush with the end face
  const bar = [S.barEnd[0] - S.gripCentre[0], S.barEnd[1] - S.gripCentre[1], S.barEnd[2] - S.gripCentre[2]];
  const gripEnd = GRIP.endBandDia / 2;
  const inset = (GRIP.endBeyondBar - gripEnd) / Math.hypot(bar[0], bar[1], bar[2]);
  const gripEndCentre = [S.barEnd[0] + bar[0] * inset, S.barEnd[1] + bar[1] * inset, S.barEnd[2] + bar[2] * inset];

  const housing = TUBE.crossTube / 2;
  const pedal = P.bodyThickness / 2;
  const nose = 0.012, tail = 0.02, wing = 0.02;

  for (const side of [1, -1]) {
    add('steer', [gripEndCentre[0], gripEndCentre[1], side * gripEndCentre[2]], gripEnd, 0.6, 'bar end');
    add('steer', [S.gripCentre[0], S.gripCentre[1], side * S.gripCentre[2]], GRIP.bodyDia / 2, 0.8, 'grip');
    add('steer', [S.stanchionTop[0], S.stanchionTop[1], side * S.stanchionTop[2]], 0.028, 0.5, 'fork crown');
    add('forkLower', [0, 0, side * (WHEEL.front.hubWidth / 2 + 0.012)], 0.014, 0.4, 'front axle');
    add('swingarm', [A.rearAxle[0], A.rearAxle[1], side * (WHEEL.rear.hubWidth / 2 + 0.012)], 0.014, 0.4, 'rear axle');
    // one bearing housing each side of the shock head, flush with its outer face
    add('swingarm', [A.shockEye[0], A.shockEye[1], side * (A.crossTubeHalfLength - housing)], housing, 0.5, 'trunnion housing');
    add('saddle', saddlePoint(D.clampToNose - SADDLE_WING_STATION * D.saddleLength, D.stack + SADDLE_WING_RISE - wing, side * (D.saddleWidth / 2 - wing)), wing, 0.6, 'saddle wing');
    add('crank', [side * DRIVE.crankLength, 0, side * (DRIVE.pedalSpindleZ - 0.014)], 0.016, 0.4, 'crank end');
    // pedal cage: a hexagon in plan, the long edges fore and aft and a blunt end on the spindle axis each side
    const body = side > 0 ? 'pedalR' : 'pedalL';
    for (const fx of [1, -1]) {
      for (const fz of [1, -1]) add(body, [fx * (P.bodyLength / 2 - pedal), 0, side * (P.qFactor + fz * (PEDAL_EDGE_HALF - pedal))], pedal, 0.6, 'pedal');
    }
    for (const fz of [1, -1]) add(body, [0, 0, side * (P.qFactor + fz * (P.bodyWidth / 2 - pedal))], pedal, 0.6, 'pedal');
  }
  // steerer clamp, flush with the top cap, and the bar clamp in front of it
  const stem = TUBE.steerer / 2 + STEM_WALL;
  add('steer', [S.stemClamp[0], S.stemClamp[1] + STEM_HALF_HEIGHT + TOP_CAP - stem, 0], stem, 0.5, 'stem');
  add('steer', S.barClamp.slice(), TUBE.barClamp / 2 + STEM_WALL, 0.5, 'bar clamp');
  // flush with the tip of the nose, the end of the tail and the top of the padding
  add('saddle', saddlePoint(D.clampToNose - nose, D.stack - SADDLE_NOSE_DROP - nose, 0), nose, 0.6, 'saddle nose');
  add('saddle', saddlePoint(D.clampToNose - D.saddleLength + tail, D.stack + SADDLE_TAIL_RISE - tail, 0), tail, 0.6, 'saddle tail');
  add('frame', PT.frame.seatTubeTop.slice(), 0.02, 0.5, 'seat collar');
  add('frame', [0, 0, 0], TUBE.pivotRingOD / 2, 0.5, 'bottom bracket');

  // sidewall rings: flush with the widest point of the tyre on each side
  for (const [body, w] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
    const rs = 0.012;
    const rc = w.tyreRadius - w.tyreSection / 2;
    for (const side of [1, -1]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        list.push({ body, p: [rc * Math.cos(a), rc * Math.sin(a), side * (w.tyreSection / 2 - rs)], r: rs, mu: 0.8, label: 'tyre sidewall', ring: true });
      }
    }
  }
  return list;
}

// Spheres that stand in for the parts of the bike that can touch the ground
// when it is dropped or tipped over. Centres are in the body's local frame.

import { WHEEL, PT, DRIVE } from '../spec.js';

function saddlePoint(x, y, z) {
  // (x, y) are given relative to the rail clamp with the saddle level
  const a = PT.saddle.levelAngle;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [PT.saddle.railClamp[0] + x * c - y * s, PT.saddle.railClamp[1] + x * s + y * c, z];
}

export function contactSpheres() {
  const list = [];
  const add = (body, p, r, mu, label) => list.push({ body, p, r, mu, label, ring: false });
  const S = PT.steer;

  for (const side of [1, -1]) {
    add('steer', [S.barEnd[0], S.barEnd[1], side * (S.barEnd[2] - 0.016)], 0.016, 0.6, 'bar end');
    add('steer', [S.gripCentre[0], S.gripCentre[1], side * S.gripCentre[2]], 0.016, 0.8, 'grip');
    add('steer', [S.stanchionTop[0], S.stanchionTop[1], side * S.stanchionTop[2]], 0.028, 0.5, 'fork crown');
    add('forkLower', [0, 0, side * (WHEEL.front.hubWidth / 2 + 0.012)], 0.014, 0.4, 'front axle');
    add('swingarm', [PT.swingarm.rearAxle[0], PT.swingarm.rearAxle[1], side * (WHEEL.rear.hubWidth / 2 + 0.012)], 0.014, 0.4, 'rear axle');
    add('swingarm', [PT.swingarm.shockEye[0], PT.swingarm.shockEye[1], side * PT.swingarm.crossTubeHalfLength], 0.016, 0.5, 'cross tube');
    add('saddle', saddlePoint(-0.085, 0.036, side * (PT.saddle.saddleWidth / 2 - 0.017)), 0.017, 0.6, 'saddle wing');
    add('crank', [side * DRIVE.crankLength, 0, side * (DRIVE.pedalSpindleZ - 0.014)], 0.016, 0.4, 'crank end');
    const pedal = side > 0 ? 'pedalR' : 'pedalL';
    for (const fx of [1, -1]) {
      for (const dz of [0.013, 0.097]) add(pedal, [fx * 0.045, 0, side * dz], 0.009, 0.6, 'pedal');
    }
  }
  add('steer', [0, S.stemClamp[1] + 0.02, 0], 0.022, 0.5, 'stem');
  add('saddle', saddlePoint(0.135, 0.03, 0), 0.018, 0.6, 'saddle nose');
  add('saddle', saddlePoint(-0.125, 0.04, 0), 0.02, 0.6, 'saddle tail');
  add('frame', PT.frame.seatTubeTop.slice(), 0.02, 0.5, 'seat collar');
  add('frame', [0, 0, 0], 0.029, 0.5, 'bottom bracket');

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

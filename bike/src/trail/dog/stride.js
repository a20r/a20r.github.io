// Owner: fiona gait. How a dog's limb moves through its own stride at a walk, a trot and a gallop: the turn of each bone as a Fourier series.
// The curves are those measured on dogs (scapula, shoulder, elbow, carpus; hip, stifle, tarsus) fitted to the lengths of her bones, so that the
// paw they carry stands still through the stance and rolls over its toes at the end of it. The gait lays its own stride over them and leg IK makes up what is left.

export const HARMONICS = 5; // of a stride

// A limb's own stride runs from 0, where its paw lands, over `duty`, where it lifts, to 1.
// Per bone, from the root down: degrees from plumb, the lower end forward positive: the mean, then a cosine and a sine for each harmonic.
// root: m its root rides over the ground; bounce: m the root rises and falls about that, how often a stride, the phase it is lowest at
// (the root is where the blade turns on the ribs, or the hip)
export const CURVES = {
  walk: {
    fore: {
      duty: 0.66, root: 0.29, bounce: [0.004, 2, 0.15],
      bones: [
        [27.6, 9.5, 6.3, 1.2, -1.6, -1.1, -0.5, -0.4, -0.1, -0.2, 0.1], // scapula
        [-37.3, 20.4, 7.2, 9.7, -1, 3.9, -1.1, 1.7, -1.1, 0.4, -0.8], // upperArm
        [13.7, 27.3, 2.4, 0.1, -10.5, -4.7, -1, -0.9, 1.7, 0.5, 0.4], // forearm
        [6.2, 9.2, 37.1, 19.9, 0.8, 1.5, -10.7, -4.4, -1.8, -1.2, 0.8], // paw
      ],
    },
    hind: {
      duty: 0.66, root: 0.24, bounce: [0.004, 2, 0.15],
      bones: [
        [24.9, 21.2, 10.6, 1.3, -7.3, -3.9, -0.3, -0.2, 1.4, 0.4, -0.1], // thigh
        [-36.3, 20.7, 10.6, 12.1, 1.3, 6.5, -3, 0.7, -2.9, -0.1, -0.6], // shank
        [7.5, 26.8, 16.6, 5.5, -8.2, -4.5, -2.7, -1.2, 1.4, 0, 0.2], // paw
      ],
    },
  },
  trot: {
    fore: {
      duty: 0.42, root: 0.285, bounce: [0.0045, 2, 0.2],
      bones: [
        [26.7, 11.8, -5.3, 0.6, 0.1, 0.3, 1.5, -1, 0.2, -0.8, 0.1], // scapula
        [-39.7, 27.4, -5.2, 9.8, -9.1, -0.3, -0.1, 1.5, 0.7, 0.7, -0.3], // upperArm
        [20.5, 21.1, -23.5, -7.1, 5.1, -0.8, 2.5, 2.8, -0.8, -0.1, -1.3], // forearm
        [-1.9, 65.3, 14.9, -24.8, -19.7, 0.4, 1.1, -2.8, 3.1, 1, 0.8], // paw
      ],
    },
    hind: {
      duty: 0.39, root: 0.238, bounce: [0.0055, 2, 0.2],
      bones: [
        [23.9, 23.1, -13.9, -4.9, 1.3, 1.7, -0.3, 1.1, 1.7, -1.7, -0.5], // thigh
        [-38, 31.9, -5.2, 7.9, -15.8, -1.7, 0.7, -0.3, 0.6, 1.4, -0.3], // shank
        [9.1, 40.1, -14.1, -12.7, 3.9, -4.7, 2, 2, -0.5, 0.4, 0.1], // paw
      ],
    },
  },
  gallop: {
    fore: {
      duty: 0.21, root: 0.277, bounce: [0.017, 1, 0.12],
      bones: [
        [34.1, 10.5, -17.3, 2.4, 0.7, 1.8, 0.6, 0.6, 1.5, 0.1, 0.2], // scapula
        [-44.3, 27.1, -32.9, 1.4, -12.1, 5.5, -5.1, 2.7, -0.5, 0.7, -1.3], // upperArm
        [32, 3.5, -42.2, 6.6, 9.8, 1.3, 0.8, -0.9, 0.8, 0.8, -1.3], // forearm
        [-19.4, 53.2, -44.7, 3.8, 12.2, 1.9, 7.4, -0.8, 2, 0.4, 0.4], // paw
      ],
    },
    hind: {
      duty: 0.21, root: 0.23, bounce: [0.02, 1, 0.12],
      bones: [
        [36.8, 12.8, -36.4, 9, 5.1, 3.2, 3.7, 0.6, 2.9, 0, 0.6], // thigh
        [-41.1, 36.9, -29.4, 1.6, -15.6, 5.9, -2.3, 4.5, -0.1, 1.5, -1.6], // shank
        [7.5, 32.1, -37.1, 1.5, 9.7, -0.3, 5, -2.8, 0.5, -1, -0.9], // paw
      ],
    },
  },
};

const TAU = 2 * Math.PI;
export const KNOTS = 64; // of a table, a stride
// the columns of a table: the paw's way forward through the swing (0 where it lifts, 1 where it lands), its height (1 at the top of the swing),
// the turn of the paw against the upper bone, from rest, and the turn of the root bone from rest (the blade; 0 for a hind limb)
export const [WAY, RISE, FOLD, BLADE, COLUMNS] = [0, 1, 2, 3, 4];
const SOFT = 0.12, TIPS = [0.45, 0.7]; // rad over which a lifting heel sets in; rad from which the toes come up too, onto their tips, and the share of the rest they take
const GONE = 0.35, SOON = 0.75; // shares of a swing: a lifted paw has lost its roll by the first, one that lands takes it up from the second

const ramp = (x) => (x > 0 ? x - SOFT * (1 - Math.exp(-x / SOFT)) : 0);

// A paw whose heel lifts turns about the joint of its toes, which stay flat, and at the last the toes come up onto their tips: how far that takes
// the middle of its pad from where it stands. turn[i]: rad the heel is up; toe[t] on: m that joint is ahead of the pad and over it, and m from it to the tips;
// to[o] on: m forward and up, and rad the toes tip.
export function rollOver(turn, i, toe, t, to, o) {
  const a = ramp(turn[i]), b = TIPS[1] * ramp(a - TIPS[0]);
  const c = 1 - Math.cos(a), s = Math.sin(a), d = 1 - Math.cos(b), e = Math.sin(b);
  to[o] = toe[t] * c - toe[t + 1] * s + toe[t + 2] * d + toe[t + 1] * e;
  to[o + 1] = toe[t + 1] * c + toe[t] * s + toe[t + 2] * e - toe[t + 1] * d;
  to[o + 2] = b;
}

// How much a paw w[k] through its swing still has of the roll it lifted with, into part[0], and has of the one it lands with, into part[1].
export function rollFade(w, k, part) {
  const a = Math.min(w[k] / GONE, 1), b = Math.min(Math.max((w[k] - SOON) / (1 - SOON), 0), 1);
  part[0] = 1 - a * a * (3 - 2 * a);
  part[1] = b * b * (3 - 2 * b);
}

// One limb's curves as a table over its stride. lengths: m of each bone; rest: rad of each from plumb as she stands; toe: as for rollOver.
// Returns { table: KNOTS rows of COLUMNS, duty, off, on, roll }: off and on are how fast WAY runs as the paw lifts and as it lands, per stride of the curve;
// roll: m its pad has gone forward and up over its toes as it lifts.
export function limbTable(limb, lengths, rest, toe) {
  const n = limb.bones.length, d = limb.duty;
  const turn = new Float64Array(n), heel = new Float64Array(1), swing = new Float64Array(1), part = new Float64Array(2), roll = new Float64Array(3), rolled = new Float64Array(3);
  // the pad's place at p, and with `path` that of the ground it stands on or is carried over
  const at = (p, path) => {
    let x = 0, y = limb.root - limb.bounce[0] * Math.cos(TAU * limb.bounce[1] * (p - limb.bounce[2]));
    for (let j = 0; j < n; j++) {
      const c = limb.bones[j];
      let a = c[0];
      for (let k = 1; k <= HARMONICS; k++) a += c[2 * k - 1] * Math.cos(TAU * k * p) + c[2 * k] * Math.sin(TAU * k * p);
      turn[j] = (a * Math.PI) / 180;
      x += lengths[j] * Math.sin(turn[j]);
      y -= lengths[j] * Math.cos(turn[j]);
    }
    if (!path) return [x, y];
    heel[0] = rest[n - 1] - turn[n - 1];
    rollOver(heel, 0, toe, 0, rolled, 0);
    swing[0] = p > d ? (p - d) / (1 - d) : 0;
    rollFade(swing, 0, part);
    return [x - roll[0] * part[0] - rolled[0] * part[1], y - roll[1] * part[0] - rolled[1] * part[1]];
  };
  at(d, true);
  roll.set(rolled);
  const [x0, y0] = at(d, true), [x1, y1] = at(1, true);
  let top = 0;
  const over = (p, y) => (p > d ? y - y0 - ((y1 - y0) * (p - d)) / (1 - d) : 0);
  for (let p = d; p < 1; p += 1e-3) top = Math.max(top, over(p, at(p, true)[1]));
  const table = new Float64Array(KNOTS * COLUMNS);
  for (let i = 0; i < KNOTS; i++) {
    const p = i / KNOTS, o = i * COLUMNS;
    const [x, y] = at(p, p > d);
    table[o + WAY] = (x - x0) / (x1 - x0);
    table[o + RISE] = over(p, y) / top;
    const up = n - 3; // the upper bone: arm or thigh
    table[o + FOLD] = turn[n - 1] - rest[n - 1] - (turn[up] - rest[up]);
    table[o + BLADE] = up ? turn[0] - rest[0] : 0;
  }
  const speed = (p) => (at(p + 1e-4)[0] - at(p - 1e-4)[0]) / (2e-4 * (x1 - x0));
  return { table, duty: d, off: speed(d), on: speed(1), roll };
}

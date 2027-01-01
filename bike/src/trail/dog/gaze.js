// Owner: fiona strands. How her eyes live: what they rest on, the jumps between, her blinks, her pupils and her brow. They go to a point first and
// the gait turns her head after them. The way they look is fixed in the world, so they turn against every nod of her head and settle as it catches up.

import { lcg } from '../rng.js';

const DEG = Math.PI / 180;

export const GAZE = {
  most: [18, 18], // degrees an eye turns in her head, across and down; to a point farther out it only leans. Farther across than this the ball would stand bare beside the iris
  up: 22, // and up: her nose lies under the line of her sight, so that is where they work the most
  lost: [38, 50], // degrees off at which she takes a point up again, and from which it is out of her eyes' reach
  leap: 15, // degrees a point moves within one frame for it to be another point
  // a jump of the eyes: s it takes and s more for each degree, the share of it at which it is fastest, how sharply
  jump: [0.0715, 0.0045, 0.4, 5.8],
  // what moves they follow by turning so fast at the most (degrees per s), behind it by so many s; more than so many degrees behind they jump after it
  // again: s from one such jump to the next, so much less for each degree they are behind, and the least: after what runs away from them they jump at once
  chase: { most: 24, lag: 0.07, slip: 2.6, again: [0.17, 0.006, 0.05] },
  patience: 2.2, // s a point may lie out of their reach before they give it up: her head is on its way to it
  hold: [0.3, 1.2], // s they rest on one spot: the least, and the mean of what comes on top
  // the spots, in degrees from the point, across and up: on a person's face one eye, the other and the mouth; else anywhere about it
  face: [-1.6, 0.8, 1.6, 0.8, 0, -2.4],
  roam: [9, 4],
  // she looks away from a person now and then: s between two such looks and s one lasts, the least and the mean of the rest; degrees across, from and to, and up
  // still: degrees a second a person may move and still be left for a look away, and s he has to have kept to that
  aside: { every: [5, 9], last: [0.35, 0.5], across: [8, 14], up: [-4, 3], still: [3, 2] },
  tremble: 0.08, // degrees: eyes are never quite still
  // s between two blinks, the least and the mean of the rest; the share that shuts the eye and how far the others go; s down, s shut, the fall of the
  // way up and all of it in s; the jump in degrees from which each goes with a blink; the share that comes twice, and s from the one to the other
  blink: { every: [0.45, 5.2], full: 0.34, part: [0.4, 0.8], down: 0.07, shut: 0.02, up: [0.07, 0.36], turn: 15, twice: [0.13, 0.42] },
  // how much softer her lids lie for a person, and how far that comes and goes by itself: no look of hers is ever quite still
  warm: [0.1, 0.05, 0.035],
  // of the iris: the pupil in soft light, how far it breathes, and how much wider it stands for a person; s it takes
  pupil: { wide: 0.5, breath: [0.02, 0.012], fond: 0.035, slow: 0.9 },
  // the inner end of her brow goes up, about five times a minute for a person: the mean s between two, for a person and else; s it stays; s up and down
  brow: { every: [11, 45], last: [0.5, 1.5], ease: [0.08, 0.2], look: 0.03 },
};

const GX = 0, GY = 1, EX = 2, EY = 3, JUMP = 4, TAKES = 5, OX = 6, OY = 7, HOLD = 8, SPOT = 9, ASIDE = 10, SINCE = 11, FAR = 12, NEXT = 13;
const CLOCK = 14, BROW_T = 15, BROW_A = 16, BROW_NEXT = 17, WIDE = 18, WX = 19, WY = 20, T = 21, BROW = 22;
// the way they look and the way to the point a frame ago, on the axes of the world; s since the last jump after something that moves
const SX = 23, SY = 24, SZ = 25, PX = 26, PY = 27, PZ = 28, CAUGHT = 29;
const OUT = 30; // s the point has been out of their reach
const LEVEL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

// v within `most`: as it is for the first two thirds of it, then ever less of what is asked
function lean(v, most) {
  const a = Math.abs(v), k = 0.66 * most;
  return a <= k ? v : Math.sign(v) * (k + (most - k) * (1 - Math.exp(-(a - k) / (most - k))));
}

const raise = (v) => lean(v, v > 0 ? GAZE.up : GAZE.most[1]);

export function createGaze(seed = 1) {
  let rnd = lcg(seed);
  const mem = new Float64Array(31);
  let what = null; // the kind of point she looks at
  let lost = false; // it lies too far behind her
  let fresh = true;
  // gaze: radians from straight ahead in the frame of her head, to her right and up; near: radians each eye turns in for a point close by; blink: her
  // right and her left lids, 0 open to 1 shut; pupil: of the iris; brow: 0 to 1; warm: how much softer than at rest she looks
  const out = { gaze: new Float64Array(2), near: 0, blink: new Float64Array(2), pupil: GAZE.pupil.wide, brow: 0, warm: 0 };

  const some = (range) => range[0] - Math.log(1 - rnd()) * range[1];
  const from = (range) => range[0] + (range[1] - range[0]) * rnd();

  function blink() {
    mem[SINCE] = 0;
    mem[FAR] = rnd() < GAZE.blink.full ? 1 : from(GAZE.blink.part);
    // one draw says whether another follows at once and, if none does, when the next one is due
    const b = GAZE.blink, q = (rnd() - b.twice[0]) / (1 - b.twice[0]);
    mem[NEXT] = q < 0 ? b.twice[1] : b.every[0] - Math.log(1 - q) * b.every[1];
  }

  // the eyes set out from where they stand for the spot they now want
  function jump() {
    // (only as far as they turn: the rest of the way is her head's)
    mem[EX] = mem[GX] - lean(mem[WX] + mem[OX], GAZE.most[0]);
    mem[EY] = mem[GY] - raise(mem[WY] + mem[OY]);
    mem[JUMP] = 0;
    mem[TAKES] = GAZE.jump[0] + GAZE.jump[1] * Math.hypot(mem[EX], mem[EY]);
    // a long way, her head's part of it counted, goes with a blink
    if (Math.hypot(mem[WX] + mem[OX] - mem[GX], mem[WY] + mem[OY] - mem[GY]) > GAZE.blink.turn && mem[SINCE] > 0.5) blink();
  }

  // Degrees across and up, in the frame of her head as `turn` has it, of a way in the world kept at `at`; in WX and WY.
  function ways(turn, at) {
    const x = mem[at], y = mem[at + 1], z = mem[at + 2];
    const ax = turn[0] * x + turn[1] * y + turn[2] * z, ay = turn[4] * x + turn[5] * y + turn[6] * z, az = turn[8] * x + turn[9] * y + turn[10] * z;
    mem[WX] = Math.atan2(az, ax) / DEG;
    mem[WY] = Math.atan2(ay, Math.hypot(ax, az)) / DEG;
  }

  // degrees between two ways of length 1
  const apart = (a, x, y, z) => 2 * Math.asin(Math.min(1, 0.5 * Math.hypot(mem[a] - x, mem[a + 1] - y, mem[a + 2] - z))) / DEG;

  function spot(person) {
    mem[HOLD] = some(GAZE.hold);
    if (person && mem[ASIDE] <= 0) {
      const to = GAZE.aside;
      mem[ASIDE] = some(to.every);
      mem[HOLD] = some(to.last);
      mem[OX] = from(to.across) * (rnd() < 0.5 ? -1 : 1);
      mem[OY] = from(to.up);
    } else if (person) {
      mem[SPOT] = (mem[SPOT] + 1 + Math.floor(rnd() * 2)) % 3;
      mem[OX] = GAZE.face[2 * mem[SPOT]];
      mem[OY] = GAZE.face[2 * mem[SPOT] + 1];
    } else {
      mem[OX] = (rnd() + rnd() + rnd() - 1.5) * GAZE.roam[0];
      mem[OY] = (rnd() + rnd() + rnd() - 1.5) * GAZE.roam[1];
    }
  }

  // h: s since the last step; aim: the point she looks at in the frame of her head (x ahead, y up, z to her right, in the distance of her eyes);
  // kind: what it is, as the follower says: with another kind she turns to another point; turn: the matrix that takes that frame to the world, columns
  // first, as three.js keeps them, or none for a head that keeps still
  function step(h, aim, kind, turn = LEVEL) {
    if (!(h > 0) && !fresh) return out;
    const s = Math.min(h > 0 ? h : 0, 0.1);
    const person = kind === 'camera' || kind === 'rider';
    const flat = Math.hypot(aim[0], aim[2]);
    const off = Math.hypot(Math.atan2(aim[2], aim[0]), Math.atan2(aim[1], flat)) / DEG;
    // what is out of their reach they wait for at the end of it, on that side: her head brings them there. Only what stays out of it is given up
    mem[OUT] = off > GAZE.lost[lost ? 0 : 1] ? mem[OUT] + s : 0;
    const gone = (mem[OUT] > 0 && (lost || fresh || mem[OUT] > GAZE.patience)) || !(off >= 0);
    // the way to the point in the world; to one that is lost it is the way ahead
    const ax = gone ? 1 : aim[0], ay = gone ? 0 : aim[1], az = gone ? 0 : aim[2];
    let dx = turn[0] * ax + turn[4] * ay + turn[8] * az, dy = turn[1] * ax + turn[5] * ay + turn[9] * az, dz = turn[2] * ax + turn[6] * ay + turn[10] * az;
    const long = 1 / (Math.hypot(dx, dy, dz) || 1);
    dx *= long;
    dy *= long;
    dz *= long;
    const went = fresh || gone ? 0 : apart(PX, dx, dy, dz);
    const other = kind !== what || gone !== lost || went > GAZE.leap;
    if (went > GAZE.aside.still[0] * s && mem[ASIDE] < GAZE.aside.still[1]) mem[ASIDE] = GAZE.aside.still[1];
    let slips = false;
    if (!fresh) {
      // where they look now, seen from the head as it has turned since
      const x = lean(mem[WX], GAZE.most[0]), y = raise(mem[WY]);
      ways(turn, SX);
      mem[GX] += lean(mem[WX], GAZE.most[0]) - x;
      mem[GY] += raise(mem[WY]) - y;
      const c = GAZE.chase, far = apart(SX, dx, dy, dz);
      mem[CAUGHT] += s;
      // (in a jump they are on their way to where it is by now)
      const by = other || gone || mem[JUMP] < mem[TAKES] ? 1 : Math.min(1 - Math.exp(-s / c.lag), (c.most * s) / Math.max(far, 1e-9));
      slips = by < 1 && far * (1 - by) > c.slip && mem[CAUGHT] > Math.max(c.again[2], c.again[0] - c.again[1] * far);
      const go = slips ? 1 : by;
      mem[SX] += (dx - mem[SX]) * go;
      mem[SY] += (dy - mem[SY]) * go;
      mem[SZ] += (dz - mem[SZ]) * go;
      const n = 1 / (Math.hypot(mem[SX], mem[SY], mem[SZ]) || 1);
      for (let k = SX; k <= SZ; k++) mem[k] *= n;
      if (other || slips || mem[JUMP] < mem[TAKES]) mem[CAUGHT] = 0;
    } else {
      mem[SX] = dx;
      mem[SY] = dy;
      mem[SZ] = dz;
    }
    mem[PX] = dx;
    mem[PY] = dy;
    mem[PZ] = dz;
    ways(turn, SX);
    const wx = mem[WX], wy = mem[WY];
    what = kind;
    lost = gone;
    mem[T] += s;
    mem[HOLD] -= s;
    mem[ASIDE] -= s;
    if (fresh) {
      mem[ASIDE] = some(GAZE.aside.every);
      mem[NEXT] = some(GAZE.blink.every);
      mem[BROW_NEXT] = some(GAZE.brow.every);
      mem[SINCE] = 9;
      mem[JUMP] = 1;
      mem[TAKES] = 1;
      mem[HOLD] = some(GAZE.hold);
      mem[EX] = mem[EY] = mem[OX] = mem[OY] = 0;
      mem[WIDE] = person && !lost ? 1 : 0;
      fresh = false;
    } else if (other || (mem[HOLD] <= 0 && mem[JUMP] >= mem[TAKES])) {
      spot(person && !lost);
      jump();
    } else if (slips) jump();
    // what is left of the way: fastest after two fifths of the time
    let left = 0;
    if (mem[JUMP] < mem[TAKES]) {
      mem[JUMP] += s;
      const u = Math.min(1, mem[JUMP] / mem[TAKES]), k = GAZE.jump[3], c = GAZE.jump[2];
      left = u >= 1 ? 0 : 1 - (Math.tanh(k * (u - c)) + Math.tanh(k * c)) / (Math.tanh(k * (1 - c)) + Math.tanh(k * c));
    }
    mem[GX] = lean(wx + mem[OX], GAZE.most[0]) + mem[EX] * left;
    mem[GY] = raise(wy + mem[OY]) + mem[EY] * left;
    out.gaze[0] = (mem[GX] + GAZE.tremble * Math.sin(mem[T] * 7.1)) * DEG;
    out.gaze[1] = (mem[GY] + GAZE.tremble * Math.sin(mem[T] * 5.3 + 1)) * DEG;
    out.near = lost ? 0 : Math.min(Math.atan(0.5 / Math.max(1, Math.hypot(flat, aim[1]))), 8 * DEG);

    // the lids: down in one go, up with a long end
    mem[SINCE] += s;
    mem[NEXT] -= s;
    if (mem[NEXT] <= 0) blink();
    const b = GAZE.blink, t = mem[SINCE], up = t - b.down - b.shut;
    const d = Math.min(1, t / b.down);
    const shut = mem[FAR] * (up <= 0 ? d * d * (3 - 2 * d) : Math.exp(-up / b.up[0]) * Math.max(0, 1 - up / b.up[1]));
    out.blink[0] = out.blink[1] = shut;

    const p = GAZE.pupil;
    mem[WIDE] += ((person && !lost ? 1 : 0) - mem[WIDE]) * (1 - Math.exp(-s / p.slow));
    out.pupil = p.wide + p.fond * mem[WIDE] + p.breath[0] * Math.sin(mem[T] * 1.9) + p.breath[1] * Math.sin(mem[T] * 3.7);
    out.warm = GAZE.warm[0] * mem[WIDE] + GAZE.warm[1] * Math.sin(mem[T] * 0.83) + GAZE.warm[2] * Math.sin(mem[T] * 0.47 + 2);

    const w = GAZE.brow;
    mem[BROW_NEXT] -= s;
    mem[BROW_T] -= s;
    if (mem[BROW_NEXT] <= 0) {
      mem[BROW_T] = from(w.last);
      mem[BROW_A] = 0.5 + 0.5 * rnd();
      mem[BROW_NEXT] = mem[BROW_T] + 0.5 - Math.log(1 - rnd()) * w.every[person && !lost ? 0 : 1];
    }
    // looking up lifts it too
    const lift = Math.min(1, (mem[BROW_T] > 0 ? mem[BROW_A] : 0) + Math.max(0, mem[GY]) * w.look);
    mem[BROW] += (lift - mem[BROW]) * (1 - Math.exp(-s / w.ease[lift > mem[BROW] ? 0 : 1]));
    out.brow = mem[BROW];
    return out;
  }

  // as she was made: the same looks and blinks again
  function reset() {
    rnd = lcg(seed);
    mem.fill(0);
    what = null;
    lost = false;
    fresh = true;
  }

  return { step, reset, out };
}

// Owner: fiona gait. Her body as masses moved by muscles: a trunk of two ends under gravity, carried by the legs that stand; each leg a limb that
// swings about its root and folds, with a pastern below it; every one of them turned by muscle and tendon units that pull against each other.
// The gait gives the plan (which paw stands, where a lifted paw should be, how hard she works) in `io` and reads back what the forces made of it.
// Sagittal plane, seen from her right: +X forward, +Y up; metres, seconds, radians, newtons. Nothing is allocated after createBody.

export const BODY = {
  step: 1 / 600, // s: she moves in equal steps of this wherever the frames fall, and is shown between the last two, so every frame rate sees the same dog
  mass: 10, // kg
  g: 9.81,
  // fore: share of her weight the shoulders carry standing; span: m between shoulders and hips; gyration: m, the radius her mass turns with
  // in pitch (head, neck and tail count), so a push at one end lifts her whole and pitches her; stop: m over the ground under which an end
  // cannot go; brake: m/s2 her legs take up a fall to it with; fast: m/s the most an end moves
  trunk: { fore: 0.56, span: 0.29, gyration: 0.185, stop: [0.15, 0.13], brake: 20, fast: 4 },
  // a muscle: rise and fall of its activation (s), the speed it shortens at unloaded (lengths per s), how far past its isometric force it holds
  // when stretched, the width of its force over length, and the least and most length of its fibres (shares of the best length)
  unit: { rise: 0.012, fall: 0.035, speed: 7, hold: 1.5, width: 0.55, short: 0.4, long: 1.7 },
  // per pair of legs, fore then hind. full: m from the limb's root to its pad at full stretch (the fore limb's root is where the blade turns on
  // the ribs); rest: the fold (rad) at which the extensors are `at` of their best length; mass: kg of one limb; turn, fold, paw: kg m2 each turns with
  full: [0.33, 0.278],
  rest: [1.0, 1.0],
  at: 0.86,
  limb: { mass: [0.45, 0.6], turn: [0.0075, 0.0085], fold: [0.0028, 0.003], paw: [0.0004, 0.0005], damp: [0.03, 0.02, 0.004], spent: 0.03 },
  // The muscles of a leg: force at best length (N), best fibre length (m), tendon stiffness (its force over the stretch, both as shares),
  // and the arms (m) by which it is longer when the limb swings forward, when it folds, when the pastern sinks (the gait's turn of the paw).
  // back, forward: the one-joint muscles that swing the limb; extend: the one-joint extensor of elbow or stifle; two-joint flexor and extensor
  // (biceps, long head of triceps; hamstrings, rectus femoris); the back of the pastern (digital flexors; gastrocnemius, which ties hock to
  // stifle) and its front (carpal extensors; cranial tibial, which ties them the other way)
  fore: [
    [260, 0.07, 14, 0.03, 0, 0],
    [220, 0.07, 14, -0.028, 0, 0],
    [1000, 0.04, 8, 0, 0.02, 0],
    [220, 0.045, 10, -0.012, -0.012, 0],
    [650, 0.045, 8, 0.014, 0.018, 0],
    [320, 0.025, 6, 0, 0, 0.01],
    [120, 0.03, 10, 0, 0, -0.008],
  ],
  hind: [
    [320, 0.06, 14, 0.03, 0, 0],
    [260, 0.07, 14, -0.028, 0, 0],
    [1150, 0.04, 8, 0, 0.02, 0],
    [420, 0.07, 10, 0.03, -0.016, 0],
    [300, 0.045, 10, -0.016, 0.016, 0],
    [520, 0.03, 6, 0, -0.008, 0.014],
    [150, 0.04, 10, 0, 0.008, -0.012],
  ],
  // the back: the long back muscles and the belly muscles: force, fibre length, tendon stiffness, arm (m); turn: kg m2 the two halves bend with;
  // sag: m of arm by which a standing leg's push hollows the back; stiff, damp: N m per rad and per rad/s of the spine itself; most: rad
  // tone, gain, ease: its muscles' drive at rest, per share of stretch past the bend the stride wants, and per share of stretch a second
  back: { up: [900, 0.09, 10, 0.035], under: [700, 0.12, 10, 0.045], turn: 0.03, sag: [0.016, 0.02], stiff: 6, damp: 0.25, most: [-0.4, 0.62], tone: 0.08, gain: 6, ease: 0.12 },
  // the sling that carries the chest between the blades: N/m slack and fully driven, N s/m it yields with, the most it lets a blade slide (m), its drive at rest
  sling: { stiff: [9000, 24000], ease: 110, most: 0.02, tone: 0.2 },
  // roll: kg m2, N m per rad, damping share, and the share of a paw's offset that the push of its leg turns her by
  roll: { turn: 0.035, stiff: 25, damp: 0.7, arm: 0.05, most: 0.2 },
  // The push of a stance swells and fades as one round hump. Over a stride each leg gives half of what its end of her weighs, so her rise and fall are what
  // gravity makes of the footfalls: twice a stride in a trot, once at each end in a gallop, and no faster down than a fall.
  // swell: share of a stride that push lasts, about the middle of the stance, per gait (walk, trot, gallop) and pair of legs; where that is 0, spread: how many times the stance.
  // At a walk the swells of two legs run into each other, so she is pushed the most while both stand and vaults over the one; at a trot they are the same at
  // every speed, which makes the slow trot the springier one, as in dogs; at a gallop they run into each other the more the slower she goes.
  swell: [[0.85, 0.85], [0.6, 0.48], [0, 0]],
  spread: 1.5,
  // How the legs that stand hold her height, soft as a spring. hold: rad/s and damp: share of damping, standing and moving; trim: 1/s she learns
  // the height she is off by, the most of it (m); most: m/s2 the most asked for; least: the least drive.
  // can: the most a leg can push with at its rest fold, in her weights, fore and hind (a running dog's leg takes two to three, a leaping one's more);
  // speed: rad/s of folding at which the extensors give half as much again, and of straightening at which they give half;
  // slow: strides a second under which the beat of her stride no longer carries her and her legs hold her as they do standing, and over which it does in full;
  // back: drive of the muscles that swing the limb back, fore and hind; pre: before a paw lands its extensors are driven for this share of
  // the push to come, over this last share of the swing
  stand: { hold: [14, 6.5], damp: [1, 0.6], trim: [0.4, 0.03], slow: [0.5, 1.2], most: 60, least: 0.03, back: [0.3, 0.45], pre: [0.8, 0.25], speed: 60, can: [5, 5] },
  // how a lifted leg is driven to where the plan wants its paw: tone, drive per share of stretch and per share of stretch a second
  swing: { tone: 0.04, gain: 7, damp: 0.16 },
  // the pastern under load: m of arm by which the leg's push sinks it, tone of its back muscles standing, the turns it keeps within
  paw: { arm: [0.01, 0.018], tone: 0.35, most: [-1.6, 1.2] },
};

// io: what the gait writes before advance() and reads after it
export const IO = {
  DT: 0, RUN: 1, ON: 2, BEND: 3, // s of the frame, m she ran in it, 1 while the model is in charge, the bend of her back the stride wants
  Z0: 4, // [fore, hind] the height the plan wants each end at, over the ground under it
  DUTY: 6, // [fore, hind] share of a stride a paw of the pair stands
  PITCH: 8, // the trunk's pitch, for the limbs' turn against it
  // per leg, LEGS order
  JX: 12, // the limb's root, x in the figure's space
  JY: 16, // the root's height over the place its end of the trunk is measured from
  PX: 20, PY: 24, // the pad at the end of the frame (or where the plan wants a lifted one): x in the figure's space, y over the ground under that end
  PA: 28, // the pastern's fold the plan wants
  ON0: 32, ON1: 36, // 1 if the leg carried her before, and after, its change within the frame
  AT: 40, // the share of the frame at which it changed, -1 for no change
  PSI: 44, // its own phase at the end of the frame, 0 as it lands
  SIDE: 48, // m its pad stands off her middle line
  // read back
  Z: 52, // [fore, hind] heights
  FLEX: 54, ROLL: 55,
  SLIDE: 56, // [left, right] m each blade has slid up on the ribs
  TURN: 60, FOLD: 64, PAW: 68, // per leg: the limb's swing forward from plumb, its fold, its pastern's fold
  LEN: 72, // per leg: m from root to pad
  LOAD: 76, // per leg: its push, in body weights
  FLESH: 80, // 12, as skeleton.js pose.flesh
  DPHI: 92, // share of a stride run in the frame
  GX: 96, GY: 100, // where a leg that carries her stands (or stood, if it lifted in this frame): x in the figure's space at the end of the frame, y as PY
  WT: 104, // [stand, walk, trot, gallop] how much of each gait she is in
  BEAT: 108, // per gait and leg: where the leg is in its own stride by that gait's even beat at the end of the frame
  SIZE: 124,
};

const LEG = 7; // muscles of a leg
const EPI = 28, HYP = 29, SLING = 30, UNITS = 32;
const MOST = 160; // steps taken in one call at the most
export const STATE = { SPEED: 2, FAULTS: 12, LEFT: 14 }; // places in `state`: m/s her shoulders and her hips (3) rise at, how often a number left its bounds, s of the frames so far that no step has covered yet

export function createBody({ tune = null } = {}) {
  const T = JSON.parse(JSON.stringify(BODY));
  for (const key in tune || {}) {
    if (!(key in T)) throw new Error(`body: no tunable named ${key}`);
    const v = tune[key];
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(T[key], v);
    else T[key] = Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v;
  }
  const io = new Float64Array(IO.SIZE);
  // muscles: activation, fibre length, drive, whole length, force; what never changes: force at best length, tendon stiffness, fibre length,
  // and how much longer it is per rad of swing, fold and pastern (shares of the fibre length)
  const A = new Float64Array(UNITS), LC = new Float64Array(UNITS), U = new Float64Array(UNITS), L = new Float64Array(UNITS), F = new Float64Array(UNITS);
  const F0 = new Float64Array(UNITS), KT = new Float64Array(UNITS), LO = new Float64Array(UNITS), CA = new Float64Array(UNITS), CK = new Float64Array(UNITS), CD = new Float64Array(UNITS), LR = new Float64Array(UNITS);
  for (let k = 0; k < 4; k++) {
    const table = k < 2 ? T.fore : T.hind;
    for (let j = 0; j < LEG; j++) {
      const i = k * LEG + j, m = table[j];
      F0[i] = m[0];
      LO[i] = m[1];
      KT[i] = m[2];
      CA[i] = m[3] / m[1];
      CK[i] = m[4] / m[1];
      CD[i] = m[5] / m[1];
      // the muscles that hold her up work below their best length, where a stretch makes them stronger
      LR[i] = j === 2 || j === 4 ? T.at : 1;
    }
  }
  const one = (i, m) => {
    F0[i] = m[0];
    LO[i] = m[1];
    KT[i] = m[2];
    LR[i] = 1;
  };
  one(EPI, T.back.up);
  one(HYP, T.back.under);
  // limbs: swing, fold, pastern and their speeds; targets at the start and the end of the frame
  const QA = new Float64Array(4), QK = new Float64Array(4), QD = new Float64Array(4), VA = new Float64Array(4), VK = new Float64Array(4), VD = new Float64Array(4);
  const stood = new Uint8Array(4);
  const ASK = new Float64Array(4); // N asked of the fore pair and of the hind at this step, and of one leg about to land
  const SHARE = new Float64Array(6); // each leg's part in the push of its pair, and the two sums
  const track = new Float64Array(2 * MOST); // the heights of her two ends after each step of the frame, for what hangs on her
  const TA = new Float64Array(8), TK = new Float64Array(8), TD = new Float64Array(8);
  const aimed = new Uint8Array(4);
  // the trunk: heights and speeds of its two ends, the back's bend, her roll, the blades' slide, the drive each end has learnt
  const S = new Float64Array(24);
  const ZS = 0, ZH = 1, VS = STATE.SPEED, VH = 3, PHI = 4, VPHI = 5, RHO = 6, VRHO = 7, DL = 8, TRIM = 10, { FAULTS, LEFT } = STATE;
  // her middle lies `ahead` behind the shoulders and `behind` before the hips; what a push at an end does to that end and to the other
  const ahead = (1 - T.trunk.fore) * T.trunk.span, behind = T.trunk.fore * T.trunk.span, k2 = T.trunk.gyration * T.trunk.gyration;
  const own = [(1 + (ahead * ahead) / k2) / T.mass, (1 + (behind * behind) / k2) / T.mass], cross = (1 - (ahead * behind) / k2) / T.mass;
  const mEnd = [T.mass * T.trunk.fore, T.mass * (1 - T.trunk.fore)];
  // the push of a leg at its rest fold with its extensors fully driven, fore and hind
  const most = [0, 0];
  for (let g = 0; g < 2; g++) {
    const table = g ? T.hind : T.fore;
    for (const j of [2, 4]) most[g] += (table[j][0] * table[j][4] * 2) / (T.full[g] * Math.sin(0.5 * T.rest[g]));
  }
  const BENT = 13; // the bend the stride wanted a frame ago, in S: a number kept in a closure is made anew at every change
  const LAST = new Float64Array(14); // the trunk and the pasterns a step ago: what is shown lies between then and now
  let held = true;

  // Everything at rest at the heights the plan wants; the next frame puts the limbs where the plan has them.
  function hold() {
    S[ZS] = io[IO.Z0];
    S[ZH] = io[IO.Z0 + 1];
    S[VS] = S[VH] = 0;
    S[VPHI] = S[RHO] = S[VRHO] = S[DL] = S[DL + 1] = 0;
    S[TRIM] = S[TRIM + 1] = 0;
    for (let i = 0; i < UNITS; i++) {
      A[i] = 0.02;
      LC[i] = LR[i];
      F[i] = 0;
    }
    for (let k = 0; k < 4; k++) {
      QD[k] = io[IO.PA + k];
      VA[k] = VK[k] = VD[k] = 0;
      stood[k] = 0;
      aimed[k] = 1;
    }
    held = true;
    S[BENT] = io[IO.BEND];
    S[PHI] = S[BENT];
    keep();
    out();
  }

  // The swing and the fold that put leg k's pad where io has it, into the targets' slot e (0 start of the frame, 1 its end).
  function aim(k, e) {
    const g = k >> 1;
    const dx = io[IO.PX + k] - io[IO.JX + k];
    const dy = io[IO.PY + k] - (S[g] + io[IO.JY + k] + (g ? 0 : S[DL + k]));
    const u = Math.min(Math.max(Math.sqrt(dx * dx + dy * dy) / T.full[g], 0.3), 0.995);
    TA[k * 2 + e] = Math.atan2(dx, -dy);
    TK[k * 2 + e] = 2 * Math.acos(u);
    TD[k * 2 + e] = io[IO.PA + k];
  }

  // Remembers this step before the next is taken.
  function keep() {
    for (let i = 0; i < 10; i++) LAST[i] = S[i];
    for (let k = 0; k < 4; k++) LAST[10 + k] = QD[k];
  }

  // What is shown: her body between its last two steps, where the frame ends.
  function out() {
    const f = Math.min(S[LEFT] / T.step, 1);
    io[IO.Z] = LAST[ZS] + (S[ZS] - LAST[ZS]) * f;
    io[IO.Z + 1] = LAST[ZH] + (S[ZH] - LAST[ZH]) * f;
    io[IO.FLEX] = LAST[PHI] + (S[PHI] - LAST[PHI]) * f;
    io[IO.ROLL] = LAST[RHO] + (S[RHO] - LAST[RHO]) * f;
    io[IO.SLIDE] = LAST[DL] + (S[DL] - LAST[DL]) * f;
    io[IO.SLIDE + 1] = LAST[DL + 1] + (S[DL + 1] - LAST[DL + 1]) * f;
    for (let k = 0; k < 4; k++) {
      io[IO.TURN + k] = QA[k];
      io[IO.FOLD + k] = QK[k];
      io[IO.PAW + k] = LAST[10 + k] + (QD[k] - LAST[10 + k]) * f;
      io[IO.LEN + k] = T.full[k >> 1] * Math.cos(0.5 * QK[k]);
    }
    // how hard the big muscles work: shoulder (the sling and what swings the limb), upper arm, haunch, thigh, per side; loin and belly
    for (let s = 0; s < 2; s++) {
      const f = s * LEG, h = (2 + s) * LEG, o = IO.FLESH + s * 4;
      io[o] = Math.max(A[SLING + s], A[f], A[f + 1]);
      io[o + 1] = Math.max(A[f + 2], A[f + 4]);
      io[o + 2] = Math.max(A[h], A[h + 3]);
      io[o + 3] = Math.max(A[h + 2], A[h + 4]);
    }
    io[IO.FLESH + 8] = A[EPI];
    io[IO.FLESH + 9] = A[HYP];
  }

  // The frame io describes, in equal steps. Returns 0, or 1 if a number left its bounds and she was set back to rest.
  function advance() {
    const dt = io[IO.DT];
    if (!(dt > 0)) return 0;
    if (!(io[IO.ON] > 0)) {
      hold();
      return 0;
    }
    const h = T.step, left = S[LEFT];
    const n = Math.min(Math.floor((left + dt) / h + 1e-6), MOST);
    S[LEFT] = Math.min(Math.max(left + dt - n * h, 0), h);
    const kUp = 1 - Math.exp(-h / T.unit.rise), kDn = 1 - Math.exp(-h / T.unit.fall);
    const vm = T.unit.speed, hv = h * vm;
    const run = io[IO.RUN], pitch = io[IO.PITCH];
    const weight = T.mass * T.g;
    // where the plan wants each lifted paw by the end of the frame; a leg just lifted starts from where it is
    for (let k = 0; k < 4; k++) {
      TA[k * 2] = TA[k * 2 + 1];
      TK[k * 2] = TK[k * 2 + 1];
      TD[k * 2] = TD[k * 2 + 1];
      aim(k, 1);
      if (!aimed[k] || held) {
        TA[k * 2] = TA[k * 2 + 1];
        TK[k * 2] = TK[k * 2 + 1];
        TD[k * 2] = TD[k * 2 + 1];
      }
      if (held) {
        QA[k] = TA[k * 2];
        QK[k] = TK[k * 2];
        QD[k] = TD[k * 2];
      }
      aimed[k] = 1;
      io[IO.LOAD + k] = 0;
    }
    held = false;
    const drive = T.stand, sw = T.swing;
    const beat = Math.min(Math.max((io[IO.DPHI] / dt - drive.slow[0]) / (drive.slow[1] - drive.slow[0]), 0), 1), moves = beat * beat * (3 - 2 * beat);
    const still = Math.min(Math.max(1 - (io[IO.WT + 1] + io[IO.WT + 2] + io[IO.WT + 3]) * moves, 0), 1);
    const stiff = drive.hold[1] + (drive.hold[0] - drive.hold[1]) * still, damp = 2 * stiff * (drive.damp[1] + (drive.damp[0] - drive.damp[1]) * still);
    for (let i = 0; i < n; i++) {
      const f = Math.min(((i + 1) * h - left) / dt, 1), back = io[IO.DPHI] * (1 - f);
      let fS = 0, fH = 0, sag = 0, rollT = 0;
      keep();
      // the push each end is given at this step: the swell of the stances that carry it by the gaits she is in, and the spring of the legs
      for (let g = 0; g < 2; g++) {
        const duty = io[IO.DUTY + g];
        let push = still;
        for (let q = 1; q < 4; q++) {
          const w = io[IO.WT + q] * moves, long = T.swell[q - 1][g] > 0 ? T.swell[q - 1][g] : duty * T.spread;
          if (!(w > 1e-3)) continue;
          for (let j = 0; j < 2; j++) {
            let s = io[IO.BEAT + q * 4 + g * 2 + j] - back;
            s += 0.5 * (long - duty);
            s = (s - Math.floor(s)) / long;
            if (!(s < 1)) continue;
            push += (w * 0.75 * (1 - (2 * s - 1) * (2 * s - 1))) / long;
          }
        }
        const off = io[IO.Z0 + g] - S[g];
        S[TRIM + g] = Math.min(Math.max(S[TRIM + g] + h * drive.trim[0] * (off - (off + S[TRIM + g]) * still), -drive.trim[1]), drive.trim[1]);
        const acc = Math.min(Math.max(stiff * stiff * (off + S[TRIM + g]) - damp * S[VS + g], -T.g), drive.most);
        ASK[g] = mEnd[g] * push * (T.g + acc);
        // what a leg about to land will have to push with
        ASK[2 + g] = (T.g * 0.5 * mEnd[g]) / Math.max(duty, 0.1);
        // shared by the legs of the pair that stand, by how far each is into its stance
        SHARE[4 + g] = 0;
        for (let k = g * 2; k < g * 2 + 2; k++) {
          const at = io[IO.AT + k];
          SHARE[k] = 0;
          if (!(at >= 0 && f < at ? io[IO.ON0 + k] > 0 : io[IO.ON1 + k] > 0)) continue;
          let s = io[IO.PSI + k] - back;
          s = (s - Math.floor(s)) / duty;
          SHARE[k] = 0.05 + (s < 1 ? 1 - (2 * s - 1) * (2 * s - 1) : 0);
          SHARE[4 + g] += SHARE[k];
        }
        // (a paw a moment early or late against the even beat is no gap in the push)
        if (!(SHARE[4 + g] > 0)) {
          if (g) fH = ASK[g];
          else fS = ASK[g];
        }
      }
      for (let k = 0; k < 4; k++) {
        const g = k >> 1, m0 = k * LEG;
        const at = io[IO.AT + k];
        const on = at >= 0 && f < at ? io[IO.ON0 + k] > 0 : io[IO.ON1 + k] > 0;
        // its phase at this step; a leg that carries her is in its stance whatever the clock says
        let psi = io[IO.PSI + k] - io[IO.DPHI] * (1 - f);
        psi -= Math.floor(psi);
        const duty = io[IO.DUTY + g];
        const full = T.full[g];
        const jy = S[g] + io[IO.JY + k] + (g ? 0 : S[DL + k]);
        let a = QA[k], kf = QK[k], d = QD[k];
        const tA = TA[k * 2] + (TA[k * 2 + 1] - TA[k * 2]) * f, tK = TK[k * 2] + (TK[k * 2 + 1] - TK[k * 2]) * f, tD = TD[k * 2] + (TD[k * 2 + 1] - TD[k * 2]) * f;
        let len = 0, cosA = 1, half = 1, can = 0, ask = 0;
        if (on) {
          // the pad stands and the ground goes back under her: the limb's swing and fold are what the trunk and the pad leave it
          const px = io[IO.GX + k] + run * (1 - f);
          const dx = px - io[IO.JX + k], dy = io[IO.GY + k] - jy;
          len = Math.sqrt(dx * dx + dy * dy);
          const u = Math.min(len / full, 0.9995);
          half = Math.sqrt(1 - u * u);
          a = Math.atan2(dx, -dy);
          kf = 2 * Math.atan2(half, u);
          cosA = -dy / (len + 1e-9);
          if (stood[k]) {
            VA[k] = (a - QA[k]) / h;
            VK[k] = (kf - QK[k]) / h;
          }
          QA[k] = a;
          QK[k] = kf;
        }
        const ar = a - pitch, k0 = T.rest[g];
        const I = T.limb;
        // ---- how each muscle is driven
        // lifted, or the pastern at any time: each muscle pulls when it is longer than it would be with the limb where the plan wants it
        const eA = a - tA, eK = kf - tK, eD = d - tD;
        const rA = VA[k] - (TA[k * 2 + 1] - TA[k * 2]) / dt, rK = VK[k] - (TK[k * 2 + 1] - TK[k * 2]) / dt, rD = VD[k] - (TD[k * 2 + 1] - TD[k * 2]) / dt;
        for (let j = on ? 5 : 0; j < LEG; j++) {
          const m = m0 + j;
          U[m] = sw.tone + sw.gain * (CA[m] * eA + CK[m] * eK + CD[m] * eD) + sw.damp * (CA[m] * rA + CK[m] * rK + CD[m] * rD);
        }
        if (on) {
          // standing: the extensors carry her, harder the shorter the stance and the deeper the leg folds, and ease off as it ends;
          // the muscles that swing the limb back push her on; the muscles that swing it forward wait for the end
          const s = Math.min(psi > 0.9 ? 0 : psi / duty, 1.3);
          // the push asked of it, as a share of what its extensors can give folded as it is: the straighter the leg, the less of its push falls on them
          // (a leg at its full length has nothing left to push with: the pad would leave the ground)
          can = (drive.can[g] * weight * Math.sin(0.5 * k0) * Math.min(1, Math.max((1 - len / full) / I.spent, 0.05))) / Math.max(Math.sin(0.5 * kf), 0.15);
          ask = (ASK[g] * SHARE[k]) / SHARE[4 + g];
          const ext = Math.min(Math.max(ask / (can * cosA + 1e-6), drive.least), 1);
          U[m0 + 2] = ext;
          U[m0 + 4] = g ? 0.3 * ext : 0.8 * ext;
          U[m0] = drive.back[g] * (0.3 + 0.7 * ext);
          U[m0 + 3] = g ? 0.5 * drive.back[1] * (0.3 + 0.7 * ext) : 0.04;
          U[m0 + 1] = s > 0.85 ? 0.3 : 0.02;
          U[m0 + 5] += T.paw.tone * (0.3 + 0.7 * ext);
        } else {
          // before it lands the extensors are already at work: the leg meets the ground stiff
          const w = (psi - duty) / (1 - duty);
          const pre = Math.min(1, (drive.pre[0] * ASK[2 + g]) / most[g]) * Math.min(Math.max((w - (1 - drive.pre[1])) / drive.pre[1], 0), 1);
          if (U[m0 + 2] < pre) U[m0 + 2] = pre;
          if (U[m0 + 4] < 0.6 * pre) U[m0 + 4] = 0.6 * pre;
        }
        // ---- the muscles: activation, then fibre against tendon, the fibre's length taken implicitly so any step holds
        let qA = 0, qK = 0, qD = 0;
        for (let j = 0; j < LEG; j++) {
          const m = m0 + j;
          const u = U[m] < 0.01 ? 0.01 : U[m] > 1 ? 1 : U[m];
          const act = (A[m] += (u - A[m]) * (u > A[m] ? kUp : kDn));
          const whole = (L[m] = LR[m] + CA[m] * ar + CK[m] * (kf - k0) + CD[m] * d);
          const x = (LC[m] - 1) / T.unit.width;
          const cap = act * Math.max(0.1, 1 - x * x);
          const gg = (hv * KT[m]) / (cap + 1e-3);
          let lc = (LC[m] + gg * whole - hv) / (1 + gg);
          if (lc > whole) lc = Math.max(whole, LC[m] - hv);
          let force = KT[m] * (whole - lc);
          if (force > T.unit.hold * cap) {
            force = T.unit.hold * cap;
            lc = whole - force / KT[m];
          }
          if (lc < T.unit.short) lc = T.unit.short;
          else if (lc > T.unit.long) {
            lc = T.unit.long;
            force = KT[m] * (whole - lc);
          }
          if (!(force > 0)) force = 0;
          LC[m] = lc;
          F[m] = force *= F0[m];
          const arm = force * LO[m];
          qA -= arm * CA[m];
          qK -= arm * CK[m];
          qD -= arm * CD[m];
        }
        if (on) {
          // the leg's push along itself: what the stride asks of it, up to what its extensors can give folded as it is; they can give more
          // while the leg yields under her and less while it straightens fast. Only ever a push.
          const push = Math.min(ask / (cosA + 1e-6), can * (1 + 0.5 * Math.min(Math.max(VK[k] / drive.speed, -1.6), 1)));
          // her way forward is the follower's, so a leg carries her along itself only: what swings it does not lift or pitch her
          let up = push * cosA;
          if (up < 0) up = 0;
          if (g) fH += up;
          else {
            // the blade is held to the ribs by the sling alone, a muscle that is the stiffer the harder it is driven: under the leg's
            // push the blade slides up the ribs, which is the chest sinking between the shoulders
            const sl = T.sling, sm = SLING + k;
            const u = Math.min(1, sl.tone + 0.6 * U[m0 + 2]);
            const act = (A[sm] += (u - A[sm]) * (u > A[sm] ? kUp : kDn));
            const ks = sl.stiff[0] + (sl.stiff[1] - sl.stiff[0]) * act;
            S[DL + k] = Math.min((S[DL + k] + (h * up) / sl.ease) / (1 + (h * ks) / sl.ease), sl.most);
            fS += up;
          }
          sag += up * T.back.sag[g];
          rollT += up * io[IO.SIDE + k];
          if (up > io[IO.LOAD + k] * weight) io[IO.LOAD + k] = up / weight;
          // the pastern: the push bends it, its muscles and tendons hold it
          const acc = (qD + push * T.paw.arm[g] - I.damp[2] * VD[k]) / I.paw[g];
          VD[k] = (VD[k] + h * acc) / (1 + (h * I.damp[2]) / I.paw[g]);
          stood[k] = 1;
        } else {
          if (g === 0) {
            // the blade of a lifted leg settles back to its place
            S[DL + k] /= 1 + (h * T.sling.stiff[0]) / T.sling.ease;
            A[SLING + k] += (T.sling.tone - A[SLING + k]) * kDn;
          }
          // lifted: the limb swings and folds as its muscles turn it; its weight hangs it plumb
          const lenNow = full * Math.cos(0.5 * kf);
          const iA = I.turn[g] * (0.35 + 0.65 * (lenNow / full) * (lenNow / full));
          const accA = (qA - I.mass[g] * T.g * 0.45 * lenNow * Math.sin(a)) / iA;
          VA[k] = (VA[k] + h * accA) / (1 + (h * I.damp[0]) / iA);
          VK[k] = (VK[k] + (h * qK) / I.fold[g]) / (1 + (h * I.damp[1]) / I.fold[g]);
          VD[k] = (VD[k] + (h * qD) / I.paw[g]) / (1 + (h * I.damp[2]) / I.paw[g]);
          a += h * VA[k];
          kf += h * VK[k];
          // a limb cannot fold past straight or past shut, nor swing past what its joints allow
          if (kf < 0.2) {
            kf = 0.2;
            if (VK[k] < 0) VK[k] = 0;
          } else if (kf > 2.5) {
            kf = 2.5;
            if (VK[k] > 0) VK[k] = 0;
          }
          if (a < -1.5 || a > 1.5) {
            a = a < 0 ? -1.5 : 1.5;
            VA[k] = 0;
          }
          QA[k] = a;
          QK[k] = kf;
          stood[k] = 0;
        }
        d += h * VD[k];
        if (d < T.paw.most[0] || d > T.paw.most[1]) {
          d = d < T.paw.most[0] ? T.paw.most[0] : T.paw.most[1];
          VD[k] = 0;
        }
        QD[k] = d;
      }
      // ---- the back: the long muscles above it and the belly muscles under it; a standing leg's push hollows it
      const B = T.back;
      const bend = S[BENT] + (io[IO.BEND] - S[BENT]) * f, off = S[PHI] - bend, rate = S[VPHI] - (io[IO.BEND] - S[BENT]) / dt;
      U[EPI] = B.tone + (B.up[3] / LO[EPI]) * (B.gain * off + B.ease * rate);
      U[HYP] = B.tone - (B.under[3] / LO[HYP]) * (B.gain * off + B.ease * rate);
      let turn = -sag - B.stiff * S[PHI] - B.damp * S[VPHI];
      let stiffB = B.stiff;
      for (let m = EPI; m <= HYP; m++) {
        const sign = m === EPI ? 1 : -1;
        const u = U[m] > 1 ? 1 : U[m] < 0.01 ? 0.01 : U[m];
        const act = (A[m] += (u - A[m]) * (u > A[m] ? kUp : kDn));
        const c = (m === EPI ? B.up[3] : B.under[3]) / LO[m];
        const whole = (L[m] = 1 + sign * c * S[PHI]);
        const x = (LC[m] - 1) / T.unit.width;
        const cap = act * Math.max(0.1, 1 - x * x);
        const gg = (hv * KT[m]) / (cap + 1e-3);
        let lc = (LC[m] + gg * whole - hv) / (1 + gg);
        if (lc > whole) lc = Math.max(whole, LC[m] - hv);
        let force = KT[m] * (whole - lc);
        if (force > T.unit.hold * cap) {
          force = T.unit.hold * cap;
          lc = whole - force / KT[m];
        }
        if (!(force > 0)) force = 0;
        LC[m] = Math.min(Math.max(lc, T.unit.short), T.unit.long);
        F[m] = force *= F0[m];
        turn -= sign * force * c * LO[m];
        if (force > 0) stiffB += (F0[m] * KT[m] * c * c * LO[m]) / (1 + gg);
      }
      S[VPHI] = (S[VPHI] + (h * turn) / B.turn) / (1 + (h * h * stiffB) / B.turn);
      S[PHI] += h * S[VPHI];
      if (S[PHI] < B.most[0] || S[PHI] > B.most[1]) {
        S[PHI] = S[PHI] < B.most[0] ? B.most[0] : B.most[1];
        S[VPHI] = 0;
      }
      // ---- the trunk's two ends: each rises on what its legs push with, a push at one end sinks the other, and a turn at a limb's root pitches her
      const aS = fS * own[0] + fH * cross - T.g, aH = fH * own[1] + fS * cross - T.g;
      S[VS] += h * aS;
      S[VH] += h * aH;
      for (let e = 0; e < 2; e++) {
        // (and she never falls faster than she can brake to the least height she keeps)
        const fast = Math.min(Math.sqrt(2 * T.trunk.brake * Math.max(S[e] - T.trunk.stop[e], 0)), T.trunk.fast);
        if (S[VS + e] > T.trunk.fast) S[VS + e] = T.trunk.fast;
        else if (S[VS + e] < -fast) S[VS + e] = -fast;
        S[e] += h * S[VS + e];
        // her belly is no nearer the ground than this
        if (S[e] < T.trunk.stop[e]) {
          S[e] = T.trunk.stop[e];
          if (S[VS + e] < 0) S[VS + e] = 0;
        }
        track[2 * i + e] = S[e];
      }
      // ---- her roll: a push off her middle line tips her, her trunk's own muscles right her
      const R = T.roll;
      const wr = Math.sqrt(R.stiff / R.turn);
      const accR = (R.arm * rollT - R.stiff * S[RHO]) / R.turn;
      S[VRHO] = (S[VRHO] + h * accR) / (1 + 2 * R.damp * wr * h + h * h * wr * wr);
      S[RHO] = Math.min(Math.max(S[RHO] + h * S[VRHO], -R.most), R.most);
    }
    // ---- a number out of its bounds: back to rest, and the gait draws the plan alone this frame
    let bad = 0;
    for (let i = 0; i < 10; i++) if (!(S[i] - S[i] === 0)) bad = 1;
    for (let k = 0; k < 4; k++) if (!(QA[k] - QA[k] === 0 && QK[k] - QK[k] === 0 && QD[k] - QD[k] === 0 && VA[k] - VA[k] === 0 && VK[k] - VK[k] === 0 && VD[k] - VD[k] === 0)) bad = 1;
    for (let i = 0; i < UNITS; i++) if (!(A[i] - A[i] === 0 && LC[i] - LC[i] === 0)) bad = 1;
    if (S[ZS] > 2.2 * io[IO.Z0] || S[ZH] > 2.2 * io[IO.Z0 + 1]) bad = 1;
    if (bad) {
      const faults = S[FAULTS] + 1;
      hold();
      S[FAULTS] = faults;
      return 1;
    }
    S[BENT] = io[IO.BEND];
    out();
    return 0;
  }

  // As made: nothing learnt, nothing moving.
  function reset() {
    io.fill(0);
    S.fill(0);
    QA.fill(0);
    QK.fill(0);
    hold();
  }

  reset();
  return { io, advance, hold, reset, tune: T, state: S, act: A, force: F, track };
}

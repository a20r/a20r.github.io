// Spring and damper curves shared by the fork and the shock. Forces are
// positive when they resist compression; x is travel from top-out, v its rate.

// Air spring with a self-equalised negative chamber: zero net force at
// top-out, a steep first few millimetres while the negative chamber expands,
// a flatter middle and a progressive end as the positive chamber closes up.
export function airSpring(x, p) {
  const xp = x < 0.96 * p.Lp ? x : 0.96 * p.Lp;
  const xn = x > -0.8 * p.Ln ? x : -0.8 * p.Ln;
  return p.F0 * (Math.pow(1 - xp / p.Lp, -p.gamma) - Math.pow(1 + xn / p.Ln, -p.gamma));
}

export function airSpringRate(x, p) {
  const xp = x < 0.96 * p.Lp ? x : 0.96 * p.Lp;
  const xn = x > -0.8 * p.Ln ? x : -0.8 * p.Ln;
  return p.F0 * p.gamma * (Math.pow(1 - xp / p.Lp, -p.gamma - 1) / p.Lp + Math.pow(1 + xn / p.Ln, -p.gamma - 1) / p.Ln);
}

// Damping coefficient for a knob position 0..1 (open..closed): mid / range at
// 0, mid at 0.5, mid * range at 1.
export function knob(mid, pos, range) {
  const k = pos > 0 ? (pos < 1 ? pos : 1) : 0;
  return mid * Math.pow(range, 2 * k - 1);
}

// Digressive damper force: slope c up to the knee speed, hi * c beyond it.
export function damperForce(v, c, knee, hi) {
  const a = v < 0 ? -v : v;
  if (a <= knee) return c * v;
  const f = c * knee + hi * c * (a - knee);
  return v < 0 ? -f : f;
}

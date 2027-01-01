// One terrain object for the life of the sim that forwards every query to the active terrain, so a live sim can change ground.

export function createSceneTerrain(first) {
  if (!first || !first.io) throw new Error('createSceneTerrain: the first terrain needs an io array');
  // the sim and the tyre probe capture io once, so every later terrain has to work through this same array
  const io = first.io;
  let active = first;

  return {
    get period() { return active.period; },
    get features() { return active.features; },
    height: (x, z) => active.height(x, z),
    normal: (x, z, out) => active.normal(x, z, out),
    sample: (x0, x1, n) => active.sample(x0, x1, n),
    profile: (x0, x1) => active.profile(x0, x1),
    sdf: (x, y, rq, out) => active.sdf(x, y, rq, out),
    ceiling: (x0, x1) => active.ceiling(x0, x1),
    io,
    sdfIO: () => active.sdfIO(),
    flatOverIO: () => active.flatOverIO(),
    ceilingIO: () => active.ceilingIO(),
    // The caller resets the sim afterwards, because its contact state belongs to the old ground.
    use(next) {
      if (!next || next.io !== io) throw new Error('scene terrain: the next terrain must share the io array of the first');
      active = next;
    },
    get current() { return active; },
  };
}

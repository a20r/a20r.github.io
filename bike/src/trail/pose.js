// Owner: W2. Placeholder: the pose of the bike on the course with no lean and no bar turn.

export function createPose({ sim, course }) {
  const pose = { sRef: 0, speed: 0, heading: 0, slope: 0, lean: 0, steer: 0, place: null, matrix: new Float64Array(16) };

  function placeAt(s) {
    for (const p of course.places) if (s >= p.s0 && s < p.s1) return p;
    return null;
  }

  // hold: true while the owner holds a part, has a pin placed or has paused; the real pose eases the bar turn out then
  function update(dtReal, hold) {
    const s = 0.5 * (sim.poses.rearWheel.p[0] + sim.poses.frontWheel.p[0]);
    pose.sRef = s;
    pose.speed = sim.telemetry.speed;
    pose.heading = course.heading(s);
    pose.slope = course.slope(s);
    pose.place = placeAt(s);
    course.simToWorld(s, pose.lean, pose.matrix);
    return pose;
  }

  // After a respawn: the real pose drops its low-pass state so lean and bar turn do not swing in from the old place.
  function snap() {
    pose.lean = 0;
    pose.steer = 0;
  }

  update(0, false);
  return { update, snap };
}

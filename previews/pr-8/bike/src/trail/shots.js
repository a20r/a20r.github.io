// Owner: W8. Placeholder: one shot, a plain chase camera on the centre line, and a director that always picks it.

// distances in m, lenses in degrees of vertical field of view; portrait replaces the values it names when the view is taller than wide
export const SHOTS = {
  chase: { back: 4.6, up: 1.6, ahead: 2.5, look: 0.9, fov: 60, portrait: { back: 5.2, up: 1.9, fov: 75 } },
};

// rows of { from, shot } in rising order of from (m along the course); the shot of the last row at or before s is on
export const DIRECTOR = [{ from: -Infinity, shot: 'chase' }];

export function directorShot(s) {
  let id = DIRECTOR[0].shot;
  for (const row of DIRECTOR) if (s >= row.from) id = row.shot;
  return id;
}

// aspect: width over height. t: seconds since the shot began. out: position and target as [x, y, z] in world space, fov in degrees.
export function evaluate(id, pose, course, aspect, t, out = { position: [0, 0, 0], target: [0, 0, 0], fov: 0 }) {
  const shot = SHOTS[id] || SHOTS.chase;
  const tall = aspect < 1 && shot.portrait;
  const back = pose.sRef - (tall ? shot.portrait.back : shot.back);
  const ahead = pose.sRef + shot.ahead;
  course.toWorld(back, 0, out.position);
  out.position[1] = course.gradeLine(back) + (tall ? shot.portrait.up : shot.up);
  course.toWorld(ahead, 0, out.target);
  out.target[1] = course.gradeLine(ahead) + shot.look;
  out.fov = tall ? shot.portrait.fov : shot.fov;
  return out;
}

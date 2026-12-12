// Owner: W5. Placeholder: each ground chunk is a plain strip 8 m wide that follows the centre line, with the real attribute layout.

export const CHUNK = 20; // m of trail per chunk
export const CHUNKS = 40; // from course.sMin to 760 m
export const WEIGHTS = ['litter', 'loam', 'leafDust', 'moss', 'rock', 'needleDuff', 'grass']; // order of the splat weights

const ROW = 0.5; // m between rows
const COLS = [-4, 0, 4]; // d of each column, m

// Chunk k covers s from sMin + k * CHUNK for CHUNK metres. Arrays are in world space:
// position and normal 3 per vertex, weight WEIGHTS.length per vertex, uv 2 per vertex (metres along and across).
export function buildGroundChunk(course, k) {
  const rows = Math.round(CHUNK / ROW) + 1;
  const cols = COLS.length;
  const nw = WEIGHTS.length;
  const position = new Float32Array(rows * cols * 3);
  const normal = new Float32Array(rows * cols * 3);
  const weight = new Float32Array(rows * cols * nw);
  const uv = new Float32Array(rows * cols * 2);
  const index = new Uint16Array((rows - 1) * (cols - 1) * 6);
  const p = [0, 0, 0];
  const s0 = course.sMin + k * CHUNK;
  for (let r = 0; r < rows; r++) {
    const s = s0 + r * ROW;
    const g = course.grade(s);
    const gl = Math.hypot(g, 1);
    const h = course.heading(s);
    for (let c = 0; c < cols; c++) {
      const v = r * cols + c;
      course.toWorld(s, COLS[c], p);
      position.set(p, v * 3);
      // the upward normal of a surface that falls along the heading at this grade
      normal[v * 3] = (g / gl) * Math.cos(h);
      normal[v * 3 + 1] = 1 / gl;
      normal[v * 3 + 2] = (-g / gl) * Math.sin(h);
      weight[v * nw] = 1;
      uv[v * 2] = s;
      uv[v * 2 + 1] = COLS[c];
    }
  }
  let i = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + cols;
      // counter-clockwise seen from above, with +X along the trail and +Z to the right
      index[i++] = a; index[i++] = a + 1; index[i++] = b;
      index[i++] = b; index[i++] = a + 1; index[i++] = b + 1;
    }
  }
  return { position, normal, weight, uv, index };
}

// Height of the drawn surface on the wheel line: the upper envelope of the ground rows and the feature meshes.
export function sectionAt(course, s) {
  return course.profile(s);
}

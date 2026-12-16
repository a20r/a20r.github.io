// The ground of the trail as data: the drawn section on the wheel line against what the tyres ride, and the chunk
// meshes against the rules that keep them whole: shared edges, no fold, nothing facing down. Then the two layers
// built from it, the ground and the features: rays cast down on them against the profile, and what they draw.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createCourse } from '../src/trail/course.js';
import { BROOK, HILL, FEATURES, BENCH, BERM } from '../src/trail/course-data.js';
import {
  CHUNK, CHUNKS, WEIGHTS, INNER, OUTER, COLS, ROWS, PLANKS, KEPT, CUT, RIM_MOSS,
  buildGroundChunk, sectionAt, groundRows, chunksKept, bumpFrames, planks, groundAt, weightsAt,
} from '../src/trail/ground-data.js';

// the layers import three.js by its bare name, which the page's import map points at the vendored build
const vendor = new URL('../vendor/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);

const course = createCourse();
const { sMin } = course;
const END = sMin + CHUNKS * CHUNK;
const MID = (COLS - 1) / 2;
const NW = WEIGHTS.length;
const W = Object.fromEntries(WEIGHTS.map((name, i) => [name, i]));
const times = [];
const chunks = [];
for (let k = 0; k < CHUNKS; k++) {
  const t0 = performance.now();
  chunks.push(buildGroundChunk(course, k));
  times.push(performance.now() - t0);
}
const rows = groundRows(course);
const decking = planks(course);
const decks = FEATURES.filter((f) => f.kind === 'bridge');
const onPlank = (s) => {
  for (let o = 0; o < decking.length; o += 4) if (s >= decking[o] && s <= decking[o + 1]) return true;
  return false;
};
const onDeck = (s) => decks.some((d) => s >= d.s0 && s <= d.s1);
const atFace = (s) => course.steps.some((st) => s === st.s) || decks.some((d) => s === d.s0 || s === d.s1);
const vertex = (chunk, r, c) => (r * chunk.cols + c) * 3;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// rows of a chunk that stand on a face
const faced = (chunk, r) => atFace(chunk.s[r]);

// ------------------------------------------------------------- the section

test('trail ground: the drawn section is within 3 mm of profile(s) every 5 mm of the course', (t) => {
  let worst = 0;
  let where = 0;
  let checked = 0;
  let gaps = 0;
  const count = Math.round((END - sMin) / 0.005);
  for (let i = 0; i <= count; i++) {
    const s = sMin + i * 0.005;
    // a hair of s decides the side of a step face, and the gaps between planks are drawn and not ridden
    if (course.steps.some((st) => Math.abs(s - st.s) < 1e-3)) continue;
    if (onDeck(s) && !onPlank(s)) {
      gaps++;
      continue;
    }
    const miss = Math.abs(sectionAt(course, s) - course.profile(s));
    checked++;
    if (miss > worst) {
      worst = miss;
      where = s;
    }
  }
  t.diagnostic(`${checked} samples, worst ${(worst * 1000).toFixed(3)} mm at ${where.toFixed(3)} m, ${gaps} samples in plank gaps`);
  assert.ok(checked > 159000);
  assert.ok(worst < 0.003, `section off by ${worst * 1000} mm at ${where} m`);
  assert.ok(gaps < 150, 'only the gaps between planks are left out');
});

test('trail ground: at a step the section takes the foot, as the profile does, and the lip up to the face', () => {
  for (const st of course.steps) {
    assert.ok(Math.abs(sectionAt(course, st.s) - course.profile(st.s)) < 1e-4, `foot at ${st.s} m`);
    assert.ok(Math.abs(sectionAt(course, st.s - 1e-6) - course.profile(st.s - 1e-6)) < 1e-4, `lip at ${st.s} m`);
    assert.ok(Math.abs(sectionAt(course, st.s - 1e-6) - sectionAt(course, st.s) - st.h) < 1e-4, `a face of ${st.h} m at ${st.s} m`);
  }
});

test('trail ground: bump tops are within 1 mm of the bump function', (t) => {
  const frames = bumpFrames(course);
  assert.equal(frames.length / 7, course.bumps.length / 5);
  let worstTop = 0;
  let worstFlank = 0;
  for (let j = 0; j < course.bumps.length / 5; j++) {
    const [c, hw, h, skew, kind, base, rise] = frames.subarray(j * 7, j * 7 + 7);
    assert.deepEqual([c, hw, h, skew, kind], Array.from(course.bumps.subarray(j * 5, j * 5 + 5)), 'a frame starts with the bump itself');
    assert.equal(base, course.macro(c));
    assert.ok(Math.abs(rise + course.grade(c)) < 0.02, `bump ${j} stands on the grade`);
    worstTop = Math.max(worstTop, Math.abs(sectionAt(course, c) - course.profile(c)));
    for (let s = c - hw; s <= c + hw; s += 0.001) worstFlank = Math.max(worstFlank, Math.abs(sectionAt(course, s) - course.profile(s)));
  }
  t.diagnostic(`worst top ${(worstTop * 1000).toFixed(4)} mm, worst anywhere on a bump ${(worstFlank * 1000).toFixed(4)} mm`);
  assert.ok(worstTop < 0.001, `a bump top is off by ${worstTop * 1000} mm`);
  assert.ok(worstFlank < 0.001, `a bump flank is off by ${worstFlank * 1000} mm`);
});

test('trail ground: plank tops are the deck, and the ground lies under them', () => {
  assert.equal(decking.length / 4, decks.length * PLANKS.count);
  for (const d of decks) assert.equal(PLANKS.count, 30);
  const pitch = (decks[0].s1 - decks[0].s0) / PLANKS.count;
  for (let o = 0; o < decking.length; o += 4) {
    const [a, b, ya, yb] = decking.subarray(o, o + 4);
    assert.ok(Math.abs(b - a - (pitch - PLANKS.gap)) < 1e-9, 'a plank of 0.18 m');
    if (o > 0) assert.ok(Math.abs(a - decking[o - 3] - PLANKS.gap) < 1e-9, 'a gap of 20 mm');
    assert.equal(ya, course.macro(a));
    assert.equal(yb, course.macro(b));
    for (const s of [a, a + 0.03, (a + b) / 2, b - 0.03, b]) {
      assert.ok(Math.abs(sectionAt(course, s) - course.macro(s)) < 1e-9, `plank top at ${s} m`);
      assert.ok(Math.abs(sectionAt(course, s) - course.profile(s)) < 1e-9);
    }
    // in the gap after it the picture shows the ground below
    if (o + 4 < decking.length) assert.ok(sectionAt(course, b + PLANKS.gap / 2) < course.macro(b) - PLANKS.sink + 0.01);
  }
  assert.ok(Math.abs(decking[0] - decks[0].s0 - PLANKS.gap / 2) < 1e-9 && Math.abs(decks[0].s1 - decking[decking.length - 3] - PLANKS.gap / 2) < 1e-9, 'the planks fill the deck');
  // the ground under the deck: sunk by PLANKS.sink out to the plank edge, untouched from 0.15 m beyond it, the brook cut through it
  const brookX = course.position(BROOK.s)[0];
  for (const chunk of chunks) {
    for (let r = 0; r < chunk.rows; r++) {
      const s = chunk.s[r];
      if (!(s > decks[0].s0 && s < decks[0].s1)) continue;
      for (let c = MID - 8; c <= MID + 8; c++) {
        const v = vertex(chunk, r, c);
        const d = Math.abs(INNER[Math.abs(c - MID)]);
        const ground = course.groundY(chunk.position[v], chunk.position[v + 2]);
        const sunk = ground - chunk.position[v + 1];
        if (d <= decks[0].width / 2 - 0.1) assert.ok(Math.abs(sunk - PLANKS.sink) < 2e-4, `sunk ${sunk} m at ${s} m, ${d} m`);
        if (d >= decks[0].width / 2 + 0.15) assert.ok(Math.abs(sunk) < 2e-4, `untouched at ${s} m, ${d} m`);
        if (d === 0 && Math.abs(chunk.position[v] - brookX) < BROOK.bed / 2) assert.ok(course.macro(s) - chunk.position[v + 1] > BROOK.depth, 'the brook bed under the bridge');
        if (d <= decks[0].width / 2) assert.ok(chunk.position[v + 1] < course.macro(s) - PLANKS.thick - 0.05, 'clear of the planks');
      }
    }
  }
});

// ---------------------------------------------------------------- the rows

test('trail ground: rows are 0.5 m apart or closer, closer where the tread bends, and no chord leaves macro(s) by 1.5 mm', (t) => {
  const { s, side } = rows;
  assert.equal(s[0], sMin);
  assert.equal(s[s.length - 1], END);
  let worst = 0;
  const spacing = new Map();
  for (let i = 1; i < s.length; i++) {
    const gap = s[i] - s[i - 1];
    assert.ok(gap >= 0 && gap < ROWS.coarse + 1e-9, `rows ${gap} m apart at ${s[i]} m`);
    if (gap === 0) continue;
    spacing.set(gap.toFixed(2), (spacing.get(gap.toFixed(2)) || 0) + 1);
    // the chord from the foot of one row to the lip of the next, against every table knot between them
    const ya = course.macro(s[i - 1]);
    const yb = course.macro(s[i]) + (side[i] < 0 ? course.steps.reduce((h, st) => (st.s === s[i] ? h + st.h : h), 0) : 0);
    for (let x = s[i - 1] + course.ds; x < s[i] - 1e-9; x += course.ds) {
      worst = Math.max(worst, Math.abs(course.macro(x) - (ya + ((yb - ya) * (x - s[i - 1])) / gap)));
    }
  }
  t.diagnostic(`${s.length} rows, spacings ${JSON.stringify(Object.fromEntries(spacing))}, worst chord ${(worst * 1000).toFixed(3)} mm`);
  assert.ok(worst <= ROWS.tolerance + 1e-12, `a chord misses macro by ${worst * 1000} mm`);
  // every 0.25 m inside rollers and the dip, finer on the ramps of the bridge, where 0.25 m would miss by 13 mm
  for (const f of course.features) {
    if (f.type !== 'rollers' && f.type !== 'dip') continue;
    for (let i = 1; i < s.length; i++) if (s[i] > f.x0 && s[i] <= f.x1) assert.ok(s[i] - s[i - 1] <= ROWS.fine + 1e-9, `${f.label} at ${s[i]} m`);
  }
  for (const d of decks) {
    for (let i = 1; i < s.length; i++) {
      const ramp = (s[i] > d.s0 - d.ramp && s[i] <= d.s0) || (s[i] > d.s1 && s[i] <= d.s1 + d.ramp);
      if (ramp && s[i] > s[i - 1]) assert.ok(s[i] - s[i - 1] <= ROWS.finest + 1e-9, `ramp at ${s[i]} m`);
    }
  }
  // a face is four rows at one station: before, both sides with the normal of the face, after
  const faces = [...course.steps.map((st) => st.s), ...decks.flatMap((d) => [d.s0, d.s1])];
  for (const at of faces) {
    const i = s.indexOf(at);
    assert.deepEqual(Array.from(s.subarray(i, i + 4)), [at, at, at, at], `face at ${at} m`);
    assert.deepEqual(Array.from(side.subarray(i, i + 4)), [-1, -1, 1, 1]);
  }
  assert.equal(side.filter((v) => v !== 0).length, faces.length * 4);
});

test('trail ground: every chunk has the layout of the plan and lies where the course puts it', (t) => {
  let total = 0;
  let least = Infinity;
  let most = 0;
  let vertices = 0;
  for (let k = 0; k < CHUNKS; k++) {
    const chunk = chunks[k];
    const n = chunk.rows * chunk.cols;
    assert.equal(chunk.cols, COLS);
    assert.equal(COLS, 2 * (INNER.length + OUTER.length) - 1);
    assert.ok(chunk.position instanceof Float32Array && chunk.position.length === n * 3);
    assert.ok(chunk.normal instanceof Float32Array && chunk.normal.length === n * 3);
    assert.ok(chunk.uv instanceof Float32Array && chunk.uv.length === n * 2);
    assert.ok(chunk.weight instanceof Float32Array && chunk.weight.length === n * NW);
    assert.ok(chunk.index instanceof Uint16Array && chunk.index.length % 3 === 0 && chunk.index.every((i) => i < n));
    assert.ok(chunk.s instanceof Float64Array && chunk.s.length === chunk.rows);
    assert.equal(chunk.s[0], sMin + k * CHUNK);
    assert.equal(chunk.s[chunk.rows - 1], sMin + (k + 1) * CHUNK);
    for (const a of [chunk.position, chunk.normal, chunk.uv, chunk.weight]) assert.ok(a.every(Number.isFinite));
    const tris = chunk.index.length / 3;
    total += tris;
    vertices += n;
    least = Math.min(least, tris);
    most = Math.max(most, tris);
    // each row runs across the trail through its station: 4 m to either side, then along world Z
    const p = [0, 0, 0];
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let r = 0; r < chunk.rows; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = vertex(chunk, r, c);
        const m = Math.abs(c - MID);
        const sign = Math.sign(c - MID);
        course.toWorld(chunk.s[r], sign * INNER[Math.min(m, INNER.length - 1)], p);
        const z = p[2] + (m >= INNER.length ? sign * OUTER[m - INNER.length] : 0);
        assert.ok(Math.abs(chunk.position[v] - p[0]) < 1e-4 && Math.abs(chunk.position[v + 2] - z) < 1e-4, `chunk ${k} row ${r} column ${c}`);
        assert.equal(chunk.uv[(r * COLS + c) * 2], chunk.position[v]);
        assert.equal(chunk.uv[(r * COLS + c) * 2 + 1], chunk.position[v + 2]);
        for (let j = 0; j < 3; j++) {
          box[j] = Math.min(box[j], chunk.position[v + j]);
          box[j + 3] = Math.max(box[j + 3], chunk.position[v + j]);
        }
      }
    }
    assert.deepEqual(Array.from(chunk.box), box, 'the box holds every vertex');
  }
  t.diagnostic(`${total} triangles and ${vertices} vertices in ${CHUNKS} chunks, ${least} to ${most} a chunk`);
  assert.equal(least, 2 * (COLS - 1) * (CHUNK / ROWS.coarse), 'a plain chunk is 40 strips of 30 quads');
  assert.ok(most <= 5000, `${most} triangles in one chunk`);
  assert.ok(total > 95000 && total < 125000, `${total} triangles, against the 110,000 of the plan`);
});

test('trail ground: away from faces and the deck every vertex is on groundY', () => {
  let worst = 0;
  for (const chunk of chunks) {
    for (let r = 0; r < chunk.rows; r++) {
      if (faced(chunk, r) || onDeck(chunk.s[r])) continue;
      for (let c = 0; c < COLS; c++) {
        const v = vertex(chunk, r, c);
        worst = Math.max(worst, Math.abs(chunk.position[v + 1] - course.groundY(chunk.position[v], chunk.position[v + 2])));
      }
    }
  }
  assert.ok(worst < 2e-4, `a vertex is ${worst} m off the ground`);
});

test('trail ground: a step is a face of its height on the wheel line that runs out where the hillside takes over', () => {
  for (const st of course.steps) {
    // the chunk that holds all four rows of the face; r is the lip with the normal of the face, r + 1 the foot with it
    const chunk = chunks.find((ch) => ch.s.filter((v) => v === st.s).length === 4);
    const r = chunk.s.indexOf(st.s) + 1;
    const h = course.heading(st.s);
    for (let c = 0; c < COLS; c++) {
      const lip = vertex(chunk, r, c);
      const foot = vertex(chunk, r + 1, c);
      assert.equal(chunk.position[lip], chunk.position[foot]);
      assert.equal(chunk.position[lip + 2], chunk.position[foot + 2]);
      const d = Math.abs(c - MID) < INNER.length ? INNER[Math.abs(c - MID)] : Infinity;
      const height = chunk.position[lip + 1] - chunk.position[foot + 1];
      if (d <= HILL.blend[0]) assert.ok(Math.abs(height - st.h) < 1e-4, `face of ${height} m at ${st.s} m, ${d} m out`);
      else if (d >= HILL.blend[1]) assert.equal(height, 0);
      else assert.ok(height > 0 && height < st.h);
      if (height > 0) {
        // the face looks down the trail
        assert.ok(Math.abs(chunk.normal[lip] - Math.cos(h)) < 1e-6 && chunk.normal[lip + 1] === 0 && Math.abs(chunk.normal[lip + 2] + Math.sin(h)) < 1e-6);
        assert.deepEqual(Array.from(chunk.normal.subarray(lip, lip + 3)), Array.from(chunk.normal.subarray(foot, foot + 3)));
        assert.equal(chunk.weight[(r * COLS + c) * NW + W.rock], 1, 'a face is bedrock');
      }
    }
    // the rows on either side of it carry the normal of the ground on their own side
    for (const q of [r - 1, r + 2]) {
      const v = vertex(chunk, q, MID);
      assert.ok(chunk.normal[v + 1] > 0.9, `ground normal beside the face at ${st.s} m`);
    }
  }
});

// -------------------------------------------------------------- the meshes

test('trail ground: neighbouring chunks share their edge row exactly', () => {
  for (let k = 0; k < CHUNKS - 1; k++) {
    const a = chunks[k];
    const b = chunks[k + 1];
    const from = (a.rows - 1) * COLS;
    assert.equal(a.s[a.rows - 1], b.s[0]);
    assert.ok(same(a.position.subarray(from * 3), b.position.subarray(0, COLS * 3)), `positions between chunks ${k} and ${k + 1}`);
    assert.ok(same(a.normal.subarray(from * 3), b.normal.subarray(0, COLS * 3)), `normals between chunks ${k} and ${k + 1}`);
    assert.ok(same(a.uv.subarray(from * 2), b.uv.subarray(0, COLS * 2)), `uv between chunks ${k} and ${k + 1}`);
    assert.ok(same(a.weight.subarray(from * NW), b.weight.subarray(0, COLS * NW)), `weights between chunks ${k} and ${k + 1}`);
  }
  // the ledge drop is on a chunk edge: the chunk before it ends on the lip, the chunk after it holds the face
  const k = Math.round((540 - sMin) / CHUNK);
  assert.equal(chunks[k].s[0], 540);
  assert.deepEqual(Array.from(chunks[k].s.subarray(0, 5)), [540, 540, 540, 540, 540.5]);
  assert.ok(Math.abs(chunks[k - 1].position[vertex(chunks[k - 1], chunks[k - 1].rows - 1, MID) + 1] - (course.macro(540) + 0.3)) < 1e-4, 'the lip');
});

test('trail ground: no fold: every column keeps its rows in order of X and every row its columns in order of Z', () => {
  for (let k = 0; k < CHUNKS; k++) {
    const chunk = chunks[k];
    for (let r = 0; r < chunk.rows; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = vertex(chunk, r, c);
        if (c > 0) assert.ok(chunk.position[v + 2] > chunk.position[v - 1], `chunk ${k} row ${r}: column ${c} is not beyond column ${c - 1}`);
        if (r === 0) continue;
        const up = vertex(chunk, r - 1, c);
        if (chunk.s[r] === chunk.s[r - 1]) assert.equal(chunk.position[v], chunk.position[up]);
        else assert.ok(chunk.position[v] > chunk.position[up] + 0.01, `chunk ${k} column ${c}: row ${r} at ${chunk.s[r]} m is not ahead of the row before`);
      }
    }
  }
});

test('trail ground: no triangle faces down, and only a face stands upright', () => {
  let upright = 0;
  for (let k = 0; k < CHUNKS; k++) {
    const { position, index, s } = chunks[k];
    const seen = new Set();
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3;
      const b = index[i + 1] * 3;
      const c = index[i + 2] * 3;
      const ux = position[b] - position[a];
      const uy = position[b + 1] - position[a + 1];
      const uz = position[b + 2] - position[a + 2];
      const vx = position[c] - position[a];
      const vy = position[c + 1] - position[a + 1];
      const vz = position[c + 2] - position[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const rows3 = [index[i], index[i + 1], index[i + 2]].map((v) => Math.floor(v / COLS));
      if (s[Math.min(...rows3)] === s[Math.max(...rows3)]) {
        // both rows of a face are at one station: the triangle stands upright
        assert.equal(ny, 0, `chunk ${k} triangle ${i / 3}`);
        upright++;
      } else {
        assert.ok(ny > 0, `chunk ${k} triangle ${i / 3} faces down`);
        assert.ok(Math.hypot(nx, ny, nz) > 1e-6, 'a triangle with no area');
        // seen from above it turns counter-clockwise with +X ahead and +Z to the right: its plan area is positive
        assert.ok(ny / Math.hypot(nx, ny, nz) > 0.2, `chunk ${k} triangle ${i / 3} is steeper than any slope of the course`);
      }
      seen.add(index[i]).add(index[i + 1]).add(index[i + 2]);
    }
    assert.ok(seen.size > 0);
  }
  // the two steps to 2.5 m either side, and the two ends of the deck out to its edge
  assert.ok(upright > 60 && upright < 140, `${upright} upright triangles`);
});

test('trail ground: normals are unit vectors that follow the surface', () => {
  for (const chunk of chunks) {
    for (let v = 0; v < chunk.normal.length; v += 3) {
      assert.ok(Math.abs(Math.hypot(chunk.normal[v], chunk.normal[v + 1], chunk.normal[v + 2]) - 1) < 1e-5);
    }
    for (let r = 0; r < chunk.rows; r++) {
      if (faced(chunk, r)) continue;
      for (let c = 0; c < COLS; c++) assert.ok(chunk.normal[vertex(chunk, r, c) + 1] > 0.3, `normal at ${chunk.s[r]} m column ${c}`);
    }
  }
  // on a straight with no bank the tread normal leans down the grade and not across
  for (const s of [4, 152, 155, 745]) {
    const k = Math.floor((s - sMin) / CHUNK);
    const chunk = chunks[k];
    const r = chunk.s.indexOf(s);
    assert.ok(r > 0, `a row at ${s} m`);
    const v = vertex(chunk, r, MID);
    const h = course.heading(s);
    const g = course.grade(s);
    const along = chunk.normal[v] * Math.cos(h) - chunk.normal[v + 2] * Math.sin(h);
    const across = chunk.normal[v] * Math.sin(h) + chunk.normal[v + 2] * Math.cos(h);
    assert.ok(Math.abs(along - g / Math.hypot(g, 1)) < 0.01, `along the trail at ${s} m: ${along} against a grade of ${g}`);
    assert.ok(Math.abs(across) < 0.01, `across the trail at ${s} m: ${across}`);
  }
  // in a berm the tread normal leans into the bend
  const berm = chunks[Math.floor((231 - sMin) / CHUNK)];
  const v = vertex(berm, berm.s.indexOf(231), MID);
  const h = course.heading(231);
  assert.ok(course.curvature(231) > 0 && berm.normal[v] * Math.sin(h) + berm.normal[v + 2] * Math.cos(h) < -0.15, 'banked into the left bend');
});

test('trail ground: splat weights share the ground between seven materials by zone and by distance from the tread', () => {
  assert.deepEqual(WEIGHTS.slice(0, 7), ['litter', 'loam', 'leafDust', 'moss', 'rock', 'needleDuff', 'grass']);
  const at = (s, c) => {
    const chunk = chunks[Math.min(CHUNKS - 1, Math.floor((s - sMin) / CHUNK))];
    const r = chunk.s.indexOf(s);
    assert.ok(r >= 0, `a row at ${s} m`);
    return chunk.weight.subarray((r * COLS + c) * NW, (r * COLS + c + 1) * NW);
  };
  for (const chunk of chunks) {
    for (let v = 0; v < chunk.weight.length; v += NW) {
      let sum = 0;
      for (let j = 0; j < NW; j++) {
        assert.ok(chunk.weight[v + j] >= 0 && chunk.weight[v + j] <= 1);
        if (j < 7) sum += chunk.weight[v + j];
      }
      assert.ok(Math.abs(sum - 1) < 1e-5, `weights sum to ${sum}`);
    }
  }
  // the riding line: a quarter leaf dust on leaves and loam, the rest the tread
  for (const s of [20, 100, 205, 350, 600]) {
    const w = at(s, MID);
    assert.ok(Math.abs(w[W.leafDust] - 0.25) < 1e-6, `leaf dust at ${s} m`);
    assert.ok(w[W.loam] > 0.4 && w[W.windrow] < 0.2, `tread at ${s} m`);
    assert.equal(at(s, MID - 2)[W.leafDust], 0, 'the strip is 0.5 m wide');
    assert.equal(at(s, MID + 2)[W.leafDust], 0);
  }
  assert.ok(at(205, MID)[W.loam] > 0.74, 'a berm is bare dirt');
  // bedrock on the slab and below the ledge, grass in the field, needles in the ravine, leaves in the hardwoods
  for (const s of [506, 507.5, 541, 543]) assert.equal(at(s, MID)[W.rock], 1, `rock at ${s} m`);
  assert.ok(at(700, MID)[W.grass] > 0.5 && at(700, MID)[W.leafDust] === 0);
  for (const c of [0, 3, MID - 8, MID + 8, COLS - 1]) assert.equal(at(700, c)[W.grass], 1, 'the hayfield');
  let duff = 0;
  let litter = 0;
  let windrow = 0;
  let count = 0;
  for (let s = 400; s <= 425; s += 0.5) {
    for (const c of [MID - 6, MID + 6]) duff += at(s, c)[W.needleDuff];
    for (const c of [MID - 3, MID + 3]) windrow += at(s, c)[W.windrow];
    count += 2;
  }
  for (let s = 320; s <= 345; s += 0.5) for (const c of [MID - 6, MID + 6]) litter += at(s, c)[W.litter];
  assert.ok(duff / count > 0.6, `needle duff ${duff / count} beside the ravine trail`);
  assert.ok(litter / count > 0.6, `litter ${litter / count} beside the rock garden`);
  assert.ok(windrow / count > 0.25, `windrows ${windrow / count} along the tread edge`);
  // the brook bed away from the bridge
  const brookX = course.position(BROOK.s)[0];
  let bed = 0;
  for (const chunk of chunks) {
    for (let r = 0; r < chunk.rows; r++) {
      for (const c of [2, 5, COLS - 6, COLS - 3]) {
        if (Math.abs(chunk.position[vertex(chunk, r, c)] - brookX) > BROOK.bed / 2) continue;
        const o = (r * COLS + c) * NW;
        assert.ok(chunk.weight[o + W.rock] + chunk.weight[o + W.moss] > 0.79, 'the brook bed is cobbles, some of them mossy');
        bed++;
      }
    }
  }
  assert.ok(bed >= 4, `${bed} vertices in the brook bed`);
});

test('trail ground: the chunks kept drawn are seven to ten on the two full tiers', () => {
  for (const [far, least, most] of [[125, 8, 10], [80, 6, 8], [60, 5, 7]]) {
    for (let s = 60; s <= 560; s += 3.7) {
      const [first, end] = chunksKept(course, s, far);
      assert.ok(end - first + 1 >= least && end - first + 1 <= most, `${end - first + 1} chunks at ${s} m with far ${far}`);
      assert.ok(sMin + first * CHUNK <= s - KEPT.behind && sMin + (end + 1) * CHUNK > s + far + KEPT.ahead);
    }
  }
  assert.deepEqual(chunksKept(course, -40, 125), [0, 6]);
  assert.deepEqual(chunksKept(course, 720, 125), [36, 39]);
});

test('trail ground: the chunks kept slide the way the camera looks and keep their number', () => {
  for (const far of [125, 80, 60]) {
    for (let s = 150; s <= 560; s += 7.3) {
      const ahead = chunksKept(course, s, far);
      assert.deepEqual(chunksKept(course, s, far, 1), ahead, 'a look down the trail is the default');
      assert.deepEqual(chunksKept(course, s, far, KEPT.along), ahead, 'and so is a look that is mostly down the trail');
      const back = chunksKept(course, s, far, -1);
      assert.ok(sMin + back[0] * CHUNK <= s - far - KEPT.ahead && sMin + (back[1] + 1) * CHUNK > s + KEPT.behind, `a look back from ${s} m with far ${far}`);
      assert.ok(Math.abs(back[1] - back[0] - (ahead[1] - ahead[0])) <= 1, 'as many chunks either way');
      const side = chunksKept(course, s, far, 0);
      assert.ok(side[0] >= back[0] && side[0] <= ahead[0] && side[1] >= back[1] && side[1] <= ahead[1], 'a look across lies between the two');
    }
  }
});

test('trail ground: groundAt is the mesh as stored, on its vertices and across its triangles', () => {
  let checked = 0;
  for (const k of [0, 3, 14, 21, 23, 27, 39]) {
    const chunk = chunks[k];
    for (let r = 0; r < chunk.rows - 1; r++) {
      const s = chunk.s[r];
      const next = chunk.s[r + 1];
      if (faced(chunk, r) || faced(chunk, r + 1)) continue;
      for (let j = -(INNER.length - 1); j < INNER.length - 1; j++) {
        const c = MID + j;
        const d = Math.sign(j) * INNER[Math.abs(j)];
        const d1 = Math.sign(j + 1) * INNER[Math.abs(j + 1)];
        const a = chunk.position[vertex(chunk, r, c) + 1];
        const a1 = chunk.position[vertex(chunk, r, c + 1) + 1];
        const b = chunk.position[vertex(chunk, r + 1, c) + 1];
        const b1 = chunk.position[vertex(chunk, r + 1, c + 1) + 1];
        assert.equal(groundAt(course, s, d), a, `the vertex at ${s} m, ${d} m`);
        // the middle of the edge that cuts the quad, then a point in each of its two triangles
        const near = (y, want, what) => assert.ok(Math.abs(y - want) < 2e-6, `${what} at ${s} m, ${d} m: ${y} against ${want}`);
        near(groundAt(course, (s + next) / 2, (d + d1) / 2), (a1 + b) / 2, 'the diagonal');
        near(groundAt(course, s + (next - s) / 4, d + (d1 - d) / 4), a + (b - a) / 4 + (a1 - a) / 4, 'the near triangle');
        near(groundAt(course, s + ((next - s) * 3) / 4, d + ((d1 - d) * 3) / 4), b1 + (a1 - b1) / 4 + (b - b1) / 4, 'the far triangle');
        checked++;
      }
    }
  }
  assert.ok(checked > 5000, `${checked} quads`);
  // on the wheel line it is the ground under the bumps and the planks
  for (let s = 0.13; s < 720; s += 1.9) {
    if (onDeck(s) || course.steps.some((st) => Math.abs(s - st.s) < 0.01)) continue;
    assert.ok(groundAt(course, s, 0) <= sectionAt(course, s) + 1e-9);
    assert.ok(Math.abs(groundAt(course, s, 0) - course.macro(s)) < 0.003, `the ground at ${s} m`);
  }
  // beyond the edge it holds the edge
  assert.equal(groundAt(course, 100, 9), groundAt(course, 100, 4));
  assert.equal(groundAt(course, 100, -9), groundAt(course, 100, -4));
});

test('trail ground: weightsAt is what a ground vertex carries, and a patch keeps some of its floor', () => {
  const w = new Float32Array(NW);
  for (const k of [1, 6, 12, 17, 25, 33, 37]) {
    const chunk = chunks[k];
    for (let r = 0; r < chunk.rows; r += 3) {
      if (faced(chunk, r)) continue;
      for (let j = -(INNER.length - 1); j < INNER.length; j++) {
        weightsAt(course, chunk.s[r], Math.sign(j) * INNER[Math.abs(j)], w);
        const o = (r * COLS + MID + j) * NW;
        for (let q = 0; q < NW; q++) assert.ok(Math.abs(w[q] - chunk.weight[o + q]) < 1e-6, `${WEIGHTS[q]} at ${chunk.s[r]} m, column ${j}`);
      }
    }
  }
  assert.equal(weightsAt(course, 30, 0.6).length, NW);
  // grass lies in patches among the birches, never as a lawn: leaves keep a third of it, and rock patches on the ledge likewise
  const zone = {};
  let grassy = 0;
  let most = 0;
  for (const chunk of chunks) {
    for (let r = 0; r < chunk.rows; r++) {
      course.zoneAt(chunk.s[r], zone);
      if (zone.a === 'field' || zone.b === 'field') continue;
      for (let c = 0; c < COLS; c++) {
        const g = chunk.weight[(r * COLS + c) * NW + W.grass];
        if (g > 0.3) grassy++;
        if (g > most) most = g;
      }
    }
  }
  assert.ok(grassy > 50, `${grassy} grassy vertices outside the field`);
  assert.ok(most <= 0.65 + 1e-6, `grass ${most} in a patch`);
});

test('trail ground: the cut uphill of the tread is bare soil where it is steep, and moss keeps to patches on the rim of the brook', () => {
  const w = new Float32Array(NW);
  const brookX = course.position(BROOK.s)[0];
  const half = (s) => course.tables.halfWidth[Math.round((s - sMin) / course.ds)];
  let steep = 0;
  let gentle = 0;
  for (let s = 10; s < BENCH.end[0]; s += 1) {
    const hw = half(s);
    // clear of the brook, of the steps and of the berm walls, which have rules of their own
    if (Math.abs(course.toWorld(s, -hw - 0.5)[0] - brookX) < BROOK.width / 2 + 1.5 || Math.abs(course.curvature(s)) > 1 / BERM.radius) continue;
    if (course.steps.some((st) => Math.abs(st.s - s) < 1.5)) continue;
    const slope = (course.surface(s, -hw - CUT.run) - course.surface(s, -hw)) / CUT.run;
    const up = weightsAt(course, s, -hw - 0.5, w)[W.loam];
    const down = weightsAt(course, s, hw + 0.5)[W.loam];
    if (slope >= CUT.slope[1]) {
      assert.ok(up > 0.9, `soil ${up} on a cut of ${slope} at ${s} m`);
      assert.ok(up > down + 0.3, `the downhill side at ${s} m keeps its leaves: ${down}`);
      steep++;
    } else if (slope <= CUT.slope[0]) {
      assert.ok(up <= 0.7 + 1e-6, `soil ${up} on a gentle shoulder at ${s} m`);
      gentle++;
    }
    assert.equal(weightsAt(course, s, -hw - 1.6)[W.loam] > 0.5, false, `the soil of the cut ends within 1.6 m at ${s} m`);
  }
  assert.ok(steep >= 20 && gentle >= 5, `${steep} m of steep cut and ${gentle} m of gentle shoulder looked at`);
  for (const s of [BENCH.end[1] + 2, 700]) assert.equal(weightsAt(course, s, -half(s) - 0.5)[W.loam], 0, 'no cut in the field');
  // the rim of the brook, away from the trail
  const near = [0, 0];
  const midZ = course.position(BROOK.s)[1];
  let mossy = 0;
  let bare = 0;
  let sum = 0;
  let count = 0;
  for (let z = midZ - 24; z <= midZ + 24; z += 0.5) {
    for (const side of [-1, 1]) {
      const x = brookX + side * (BROOK.width / 2 + 0.3);
      course.fromWorld(x, z, near);
      if (Math.abs(near[1]) < 2.5) continue;
      const moss = weightsAt(course, near[0], near[1], w)[W.moss];
      sum += moss;
      count++;
      if (moss > 0.3) mossy++;
      if (moss < 0.05) bare++;
    }
  }
  // a band of it all along the rim would lie at RIM_MOSS or over; in patches a fifth of the rim has none and a fifth has plenty
  assert.ok(sum / count < RIM_MOSS * 0.84, `moss ${sum / count} on the rim on average`);
  assert.ok(mossy >= count / 5 && bare >= count / 5, `${mossy} mossy and ${bare} bare places of ${count} on the rim: patches, not a band`);
});

// ------------------------------------------------------------- determinism

test('trail ground: the same course gives the same arrays, and the seed moves no ground', () => {
  const again = createCourse();
  const other = createCourse({ seed: 12 });
  for (const k of [0, 8, 23, 27, 28, 39]) {
    const a = buildGroundChunk(again, k);
    const b = buildGroundChunk(other, k);
    for (const name of ['position', 'normal', 'uv', 'weight', 'index', 's', 'box']) {
      assert.ok(same(a[name], chunks[k][name]), `${name} of chunk ${k} on a second course`);
      assert.ok(same(b[name], chunks[k][name]), `${name} of chunk ${k} with another seed`);
    }
    assert.ok(same(buildGroundChunk(course, k).position, chunks[k].position), 'built twice');
  }
  // the bumps do move, and the section follows them
  let moved = 0;
  for (let j = 0; j < other.bumps.length; j += 5) {
    const c = other.bumps[j];
    assert.ok(Math.abs(sectionAt(other, c) - other.profile(c)) < 0.001);
    if (Math.abs(sectionAt(course, c) - sectionAt(other, c)) > 0.005) moved++;
  }
  assert.ok(moved > 20, `${moved} bump tops differ between seeds`);
});

test('trail ground: a chunk builds in a few milliseconds', (t) => {
  const sorted = [...times].sort((a, b) => a - b);
  t.diagnostic(`first pass over ${CHUNKS} chunks: median ${sorted[CHUNKS / 2].toFixed(2)} ms, slowest ${sorted[CHUNKS - 1].toFixed(2)} ms`);
  const t0 = performance.now();
  for (let k = 0; k < CHUNKS; k++) buildGroundChunk(course, k);
  const warm = (performance.now() - t0) / CHUNKS;
  t.diagnostic(`warm: ${warm.toFixed(2)} ms a chunk`);
  assert.ok(warm < 12, `${warm} ms a chunk`);
});

// ------------------------------------------------------------- the layers

// Both layers as the scenery builds them, on lazy textures and an atmosphere that only holds the sun.
async function layers() {
  const THREE = await import('three');
  const { createTextures } = await import('../src/trail/textures.js');
  const { createGround, contactOf, groundMaterialOf } = await import('../src/trail/ground.js');
  const { createFeatures } = await import('../src/trail/features.js');
  const attached = [];
  const env = { renderer: null, course, scatter: null, tier: 'desktop', textures: createTextures({ size: 512, lazy: true }) };
  env.atmosphere = { attach: (m) => attached.push(m), detach() {}, uniforms: { uSunDir: { value: new THREE.Vector3(0.72, 0.342, 0.604).normalize() } } };
  const ground = createGround(env);
  const features = createFeatures(env);
  const steps = { ground: [], features: [] };
  for (const step of ground.prepare()) steps.ground.push(step);
  for (const step of features.prepare()) steps.features.push(step);
  return { THREE, env, ground, features, steps, attached, contactOf, groundMaterialOf };
}
const built = await layers();
const lookDown = (camera, s, back = false) => {
  const p = [0, 0, 0];
  course.toWorld(s, 0, p);
  camera.position.set(p[0], course.macro(s) + 2, p[2]);
  course.toWorld(s + (back ? -6 : 6), 0, p);
  camera.lookAt(p[0], course.macro(s), p[2]);
  camera.updateMatrixWorld();
};
const poseAt = (s) => ({ sRef: s, speed: 7, heading: course.heading(s), slope: course.slope(s), lean: 0, steer: 0, place: null, matrix: course.simToWorld(s, 0) });

test('trail layers: the ground is the chunks of the data under one material, edges shared, with the bank and the splat attributes', () => {
  const { ground, features, steps, attached, groundMaterialOf, env } = built;
  assert.equal(ground.group.children.length, CHUNKS);
  for (const name of ['ground', 'features']) {
    assert.ok(steps[name].length > 0 && steps[name].every((v, i) => v >= 0 && v <= 1 && (i === 0 || v >= steps[name][i - 1])), `${name} reports its progress`);
    assert.equal(steps[name][steps[name].length - 1], 1);
  }
  const material = groundMaterialOf(env);
  assert.ok(attached.includes(material), 'the atmosphere has its hook on the ground');
  assert.ok(features.group.children.every((m) => attached.includes(m.material)), 'and on every feature');
  for (let k = 0; k < CHUNKS; k++) {
    const mesh = ground.group.children[k];
    const g = mesh.geometry;
    const chunk = chunks[k];
    assert.equal(mesh.material, material);
    assert.ok(mesh.receiveShadow, 'the bike throws its shadow on the ground');
    assert.ok(same(g.attributes.position.array, chunk.position) && same(g.index.array, chunk.index), `chunk ${k} is the data`);
    for (const name of ['aTrail', 'aSplatA', 'aSplatB', 'aBank']) assert.equal(g.attributes[name].count, chunk.rows * COLS, name);
    // the weights survive their bytes, and the tread coordinates are s and d
    for (let v = 0; v < chunk.rows * COLS; v += 37) {
      for (let j = 0; j < 4; j++) {
        assert.ok(Math.abs(g.attributes.aSplatA.array[v * 4 + j] / 255 - chunk.weight[v * NW + j]) < 0.003);
        assert.ok(Math.abs(g.attributes.aSplatB.array[v * 4 + j] / 255 - chunk.weight[v * NW + 4 + j]) < 0.003);
      }
    }
    for (let r = 0; r < chunk.rows; r += 5) {
      assert.equal(g.attributes.aTrail.array[(r * COLS + MID) * 2], Math.fround(chunk.s[r]));
      assert.equal(g.attributes.aTrail.array[(r * COLS + MID) * 2 + 1], 0);
      assert.equal(g.attributes.aTrail.array[(r * COLS + MID + 3) * 2 + 1], Math.fround(INNER[3]));
      assert.equal(g.attributes.aTrail.array[(r * COLS) * 2 + 1], -(INNER[INNER.length - 1] + OUTER[OUTER.length - 1]));
    }
    if (k === 0) continue;
    // both chunks that share a row give its vertices the same attributes, so no seam shows
    const before = ground.group.children[k - 1].geometry;
    const last = (chunks[k - 1].rows - 1) * COLS;
    for (const name of ['position', 'normal', 'aTrail', 'aSplatA', 'aSplatB', 'aBank']) {
      const size = g.attributes[name].itemSize;
      assert.ok(same(g.attributes[name].array.subarray(0, COLS * size), before.attributes[name].array.subarray(last * size, (last + COLS) * size)), `${name} on the edge of chunks ${k - 1} and ${k}`);
    }
  }
  // the shoulder uphill of the tread is gentle and keeps its leaves: neither it, the tread nor the hillside is a bank
  const mesh = ground.group.children[Math.floor((30 - sMin) / CHUNK)];
  const r = chunks[Math.floor((30 - sMin) / CHUNK)].s.indexOf(30);
  const bank = (c) => mesh.geometry.attributes.aBank.array[r * COLS + c] / 255;
  for (let c = 0; c < COLS; c++) assert.equal(bank(c), 0, `no bank at 30 m, column ${c}`);
  // the wall outside a tight bend is one: packed soil on its face, and only on the outside
  const at = 256;
  const berm = ground.group.children[Math.floor((at - sMin) / CHUNK)];
  const row = chunks[Math.floor((at - sMin) / CHUNK)].s.indexOf(at);
  const wall = (c) => berm.geometry.attributes.aBank.array[row * COLS + c] / 255;
  const outside = Math.sign(course.curvature(at));
  let steepest = 0;
  for (let j = 1; j < INNER.length; j++) steepest = Math.max(steepest, wall(MID + outside * j));
  assert.ok(steepest > 0.6, `the berm wall at ${at} m is a bank: ${steepest}`);
  for (let j = 0; j < INNER.length; j++) assert.ok(wall(MID - outside * j) < 0.05, 'the inside of the bend is not');
});

test('trail layers: single leaves lie on rock and on the deck from one piece of shader text, and the brook has its cobbles', async () => {
  const { THREE, env, features, groundMaterialOf } = built;
  const { LOOSE_LEAVES, sunOf } = await import('../src/trail/ground.js');
  const { TILE, ATLAS } = await import('../src/trail/textures.js');
  assert.ok(env.textures.cobble.isTexture && TILE.cobble > 0 && ATLAS.singles.length === 4);
  assert.equal(sunOf(env), env.atmosphere.uniforms.uSunDir.value);
  assert.ok(Math.abs(sunOf({}).length() - 1) < 0.01, 'without an atmosphere the sun of the design');
  const compiled = (material) => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
  };
  const ground = compiled(groundMaterialOf(env));
  const feature = compiled(features.group.children.find((m) => m.name === 'trail-ledges').material);
  for (const shader of [ground, feature]) {
    assert.equal(shader.fragmentShader.split(LOOSE_LEAVES).length, 2, 'the loose leaves are declared once');
    assert.ok(shader.fragmentShader.split('trailLooseLeaf(').length >= 3, 'and used');
  }
  // the low sun rakes the floor: its direct light is scaled after the lights are summed
  assert.ok(ground.fragmentShader.indexOf('reflectedLight.directDiffuse *= gCatch') > ground.fragmentShader.indexOf('#include <lights_fragment_end>'));
  assert.equal(ground.uniforms.uCobble.value, env.textures.cobble);
  assert.equal(ground.uniforms.uGroundAtlas.value, env.textures.atlas);
  assert.equal(ground.uniforms.uGroundSun.value, sunOf(env));
  assert.equal(ground.uniforms.uGroundBrook.value, course.position(BROOK.s)[0]);
  // no leaves cut out of the litter tile on a stone any more
  assert.ok(!('uFeatureLitter' in feature.uniforms) && feature.uniforms.uFeatureAtlas.value === env.textures.atlas);
  assert.ok(Math.abs(feature.uniforms.uFeatureSun.value.length() - 1) < 1e-6);
});

test('trail layers: 800 rays cast down on the wheel line meet the drawn ground and features within 5 mm of the profile', (t) => {
  const { THREE, ground, features } = built;
  const scene = new THREE.Group();
  scene.add(ground.group, features.group);
  scene.updateMatrixWorld(true);
  const targets = [...ground.group.children, ...features.group.children];
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const from = new THREE.Vector3();
  const p = [0, 0, 0];
  const hit = (s, d = 0) => {
    course.toWorld(s, d, p);
    ray.set(from.set(p[0], course.macro(s) + 3, p[2]), down);
    ray.far = 8;
    const hits = ray.intersectObjects(targets, false);
    return hits.length ? hits[0] : null;
  };
  const stations = [];
  for (let i = 0; i < 400; i++) stations.push(0.37 + (i * 719) / 400);
  const frames = bumpFrames(course);
  for (let o = 0; o < frames.length; o += 7) for (const q of [-0.9, -0.5, -0.13, 0, 0.21, 0.55, 0.97]) stations.push(frames[o] + q * frames[o + 1]);
  for (const deck of decks) for (let s = deck.s0 - 1; s <= deck.s1 + 1; s += 0.0537) stations.push(s);
  for (const st of course.steps) for (const e of [-0.3, -0.05, -0.011, 0.011, 0.05, 0.3]) stations.push(st.s + e);
  let worst = 0;
  let where = 0;
  let count = 0;
  const by = {};
  for (const s of stations) {
    // the gaps between planks are drawn and not ridden, and a hair of s decides the side of a step
    if ((onDeck(s) && !onPlank(s)) || course.steps.some((st) => Math.abs(s - st.s) < 0.01)) continue;
    const h = hit(s) || hit(s, 1e-5);
    assert.ok(h, `a ray at ${s} m hits nothing`);
    const miss = Math.abs(h.point.y - course.profile(s));
    const name = h.object.name.replace(/-\d+$/, '');
    by[name] = (by[name] || 0) + 1;
    count++;
    if (miss > worst) {
      worst = miss;
      where = s;
    }
  }
  t.diagnostic(`${count} rays: worst ${(worst * 1000).toFixed(2)} mm at ${where.toFixed(3)} m; hits ${JSON.stringify(by)}`);
  assert.ok(count >= 800, `${count} rays`);
  assert.ok(worst < 0.005, `${(worst * 1000).toFixed(2)} mm at ${where} m`);
  for (const name of ['trail-ground', 'trail-bumps', 'trail-bridge', 'trail-ripples']) assert.ok(by[name] > 10, `${by[name]} rays on ${name}`);
  // on a plank the top is the deck to a tenth of a millimetre, and a bump top is the bump
  for (let o = 0; o < decking.length; o += 4) {
    const s = (decking[o] + decking[o + 1]) / 2;
    const h = hit(s);
    assert.equal(h.object.name, 'trail-bridge');
    assert.ok(Math.abs(h.point.y - course.profile(s)) < 2e-4, `plank at ${s} m`);
  }
  for (let o = 0; o < frames.length; o += 7) {
    const h = hit(frames[o]) || hit(frames[o], 1e-5);
    assert.ok(Math.abs(h.point.y - course.profile(frames[o])) < 2e-4, `the top of the bump at ${frames[o]} m`);
  }
  // a root keeps its section across the exact band, sheared along its skew: its top line is level with the top on the wheel line, on a tread that may be banked
  let band = 0;
  for (let o = 0; o < frames.length; o += 7) {
    if (frames[o + 4] !== 0) continue;
    const lie = Math.tan(Math.max(-0.6, Math.min(0.6, frames[o + 3])));
    for (const d of [-0.14, -0.07, 0.07, 0.14]) {
      const top = hit(frames[o] + lie * d, d);
      const foot = hit(frames[o] + lie * d - frames[o + 1] * 1.4, d);
      assert.ok(top && top.object.name.startsWith('trail-bumps'), `the root at ${frames[o]} m reaches ${d} m`);
      const rise = course.surface(frames[o] + lie * d, d) - course.surface(frames[o] + lie * d - frames[o + 1] * 1.4, d);
      band = Math.max(band, Math.abs(top.point.y - foot.point.y - rise - frames[o + 2]));
    }
  }
  t.diagnostic(`root tops across the exact band: worst ${(band * 1000).toFixed(2)} mm`);
  assert.ok(band < 0.004, `${band} m`);
  // nothing but the tread on the wheel line at a ledge: the blocks stand beside it
  for (const st of course.steps) for (const e of [-0.6, -0.2, 0.2, 0.6]) assert.ok(hit(st.s + e).object.name.startsWith('trail-ground'));
});

test('trail layers: what is drawn stays inside the budgets on every tier, and follows the camera', (t) => {
  const { THREE, ground, features } = built;
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  // features: the five draw calls of the plan's table 7.4, and less on the weaker tiers; rounded rocks sunk in the soil take 20,000 triangles of a frame's million, not its 7,400; ground: the chunks kept
  const limits = { desktop: [125, 5, 20000, 10], phone: [80, 4, 18000, 8], low: [60, 3, 16000, 7] };
  for (const tier in limits) {
    const [far, calls, triangles, kept] = limits[tier];
    const state = { far, shadow: tier === 'low' ? 0 : 1024, casters: tier === 'low' ? 'none' : 'all' };
    ground.apply(state);
    features.apply(state);
    const worst = { calls: 0, triangles: 0, at: 0, ground: 0, groundCalls: 0 };
    for (let s = 0; s <= 720; s += 2) {
      lookDown(camera, s);
      ground.update(1 / 60, poseAt(s), camera);
      features.update(1 / 60, poseAt(s), camera);
      const f = features.counts();
      const g = ground.counts();
      const [first, last] = chunksKept(course, s, far);
      assert.equal(g.calls, last - first + 1);
      assert.equal(g.calls, ground.group.children.filter((m) => m.visible).length);
      assert.equal(f.calls, features.group.children.filter((m) => m.visible).length);
      if (f.triangles > worst.triangles) {
        worst.triangles = f.triangles;
        worst.at = s;
      }
      worst.calls = Math.max(worst.calls, f.calls);
      worst.ground = Math.max(worst.ground, g.triangles);
      worst.groundCalls = Math.max(worst.groundCalls, g.calls);
    }
    t.diagnostic(`${tier}: features at most ${worst.calls} calls, ${worst.triangles} triangles (at ${worst.at} m); ground at most ${worst.groundCalls} calls, ${worst.ground} triangles`);
    assert.ok(worst.calls <= calls && worst.triangles <= triangles, `features on ${tier}: ${worst.calls} calls, ${worst.triangles} triangles`);
    assert.ok(worst.groundCalls <= kept && worst.ground <= 30000, `ground on ${tier}: ${worst.groundCalls} calls, ${worst.ground} triangles`);
  }
  // the bridge and the ledge show from as far as the ground under them, the bumps from nearer
  const state = { far: 125, shadow: 2048, casters: 'all' };
  ground.apply(state);
  features.apply(state);
  const shown = (s, back = false) => {
    lookDown(camera, s, back);
    features.update(1 / 60, poseAt(s), camera);
    return features.group.children.filter((m) => m.visible).map((m) => m.name);
  };
  assert.ok(shown(320).includes('trail-bridge') && !shown(300).includes('trail-bridge'));
  assert.ok(shown(420).includes('trail-ledges') && shown(545).includes('trail-ledges'));
  assert.ok(shown(250).includes('trail-bumps-306') && !shown(230).includes('trail-bumps-306'));
  assert.ok(shown(380, true).includes('trail-bumps-322') && !shown(380).includes('trail-bumps-322'), 'a look back keeps what lies back up the trail');
  lookDown(camera, 300, true);
  ground.update(1 / 60, poseAt(300), camera);
  assert.deepEqual([ground.group.children.findIndex((m) => m.visible), ground.counts().calls], [chunksKept(course, 300, 125, -1)[0], chunksKept(course, 300, 125, -1)[1] - chunksKept(course, 300, 125, -1)[0] + 1]);
});

test('trail layers: the shade under the tyres sits on the wheel line under each wheel, and goes with the wheel off the ground', () => {
  const { THREE, env, ground, contactOf } = built;
  const contact = contactOf(env);
  assert.equal(contactOf(env), contact, 'one for the ground and the features');
  const spots = contact.uniforms.uTrailContact.value;
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 400);
  // without a bike in the scene: half a wheelbase to either side of the reference, on the profile
  lookDown(camera, 100);
  ground.update(1 / 60, poseAt(100), camera);
  const p = [0, 0];
  for (const spot of spots) {
    course.fromWorld(spot.x, spot.z, p);
    assert.ok(Math.abs(Math.abs(p[0] - 100) - 0.591) < 0.01 && Math.abs(p[1]) < 1e-6, `a tyre at ${p[0]} m`);
    assert.ok(Math.abs(spot.y - course.profile(p[0])) < 1e-6 && spot.w > 0.3 && spot.w < 0.8);
  }
  // with wheel bodies in the scene the ellipses go under them, and fade as a wheel lifts
  const scene = new THREE.Scene();
  const wheels = ['body:rearWheel', 'body:frontWheel'].map((name) => Object.assign(new THREE.Group(), { name }));
  const place = (lift) => {
    wheels.forEach((wheel, i) => {
      const s = 100 + (i ? 0.59 : -0.59);
      const q = [0, 0, 0];
      course.toWorld(s, 0, q);
      wheel.position.set(q[0], course.profile(s) + (i ? 0.376 : 0.355) / Math.hypot(course.grade(s), 1) + lift, q[2]);
    });
    scene.updateMatrixWorld(true);
  };
  scene.add(ground.group, ...wheels);
  place(0);
  ground.update(1 / 60, poseAt(100), camera);
  const strength = spots[0].w;
  for (const spot of spots) {
    course.fromWorld(spot.x, spot.z, p);
    assert.ok(Math.abs(Math.abs(p[0] - 100) - 0.59) < 0.08 && Math.abs(p[1]) < 0.02, `under the wheel at ${p[0]} m, ${p[1]} m`);
    assert.ok(Math.abs(spot.y - course.profile(p[0])) < 1e-6);
  }
  place(0.15);
  ground.update(1 / 60, poseAt(100), camera);
  assert.ok(spots[0].w < strength * 0.75 && spots[0].w > 0, `a wheel 0.15 m up: ${spots[0].w} of ${strength}`);
  place(0.4);
  ground.update(1 / 60, poseAt(100), camera);
  assert.equal(spots[0].w, 0, 'no shade under a wheel 0.4 m up');
  // with no shadow map the ellipses are all that holds the bike down, so they are darker
  place(0);
  ground.apply({ far: 60, shadow: 0, casters: 'none' });
  ground.update(1 / 60, poseAt(100), camera);
  assert.ok(spots[0].w > strength);
  ground.apply({ far: 125, shadow: 2048, casters: 'all' });
  scene.remove(ground.group);
});

test('trail layers: the features are few meshes, closed over the ground, and leave nothing behind', async () => {
  const { features, ground, env, groundMaterialOf } = built;
  const names = features.group.children.map((m) => m.name);
  assert.deepEqual(names.filter((n) => !n.startsWith('trail-bumps-')), ['trail-ripples', 'trail-ledges', 'trail-bridge']);
  assert.ok(names.length <= 12, `${names.length} meshes`);
  for (const mesh of features.group.children) {
    const position = mesh.geometry.attributes.position.array;
    const index = mesh.geometry.index.array;
    assert.ok(position.every(Number.isFinite) && mesh.geometry.attributes.normal.array.every(Number.isFinite), mesh.name);
    for (let i = 0; i < index.length; i++) assert.ok(index[i] < position.length / 3);
    assert.ok(mesh.receiveShadow && !mesh.castShadow && !mesh.matrixAutoUpdate);
    assert.equal(mesh.material, mesh.name === 'trail-ripples' ? groundMaterialOf(env) : features.group.children[0].material);
    // every vertex within 4.6 m of the centre line, and none more than 0.5 m over the tread beside it
    const p = [0, 0];
    for (let v = 0; v < position.length; v += 3) {
      course.fromWorld(position[v], position[v + 2], p);
      assert.ok(Math.abs(p[1]) < 4.6, `${mesh.name} reaches ${p[1]} m from the centre line`);
      assert.ok(position[v + 1] - course.macro(p[0]) < 1.3 && position[v + 1] - course.macro(p[0]) > -2.2, `${mesh.name} at ${p[0]} m`);
    }
  }
  // the ledge blocks keep clear of the wheel line
  const ledges = features.group.children.find((m) => m.name === 'trail-ledges').geometry.attributes.position.array;
  const q = [0, 0];
  for (let v = 0; v < ledges.length; v += 3) {
    course.fromWorld(ledges[v], ledges[v + 2], q);
    assert.ok(Math.abs(q[1]) > 0.35, `a block ${q[1]} m from the wheel line at ${q[0]} m`);
  }
  // a ledge rock is rings round an uneven outline from its foot to one crown: its foot is under the ground all the way round, and its top is not level
  const mesh = features.group.children.find((m) => m.name === 'trail-ledges').geometry;
  const index = mesh.index.array;
  const count = ledges.length / 3;
  const root = Int32Array.from({ length: count }, (_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let i = 0; i < index.length; i += 3) root[find(index[i + 1])] = root[find(index[i + 2])] = find(index[i]);
  const uses = new Int32Array(count);
  for (const i of index) uses[i]++;
  let rocks = 0;
  for (let first = 0; first < count; rocks++) {
    let last = first;
    while (last + 1 < count && find(last + 1) === find(first)) last++;
    for (let v = first; v <= last; v++) assert.equal(find(v), find(first), 'a rock is one run of vertices');
    // the crown is its last vertex, a corner of one triangle for each point of the outline
    const n = uses[last];
    assert.ok(n >= 8 && (last - first) % n === 0, `a rock of ${last - first + 1} vertices round ${n} points`);
    const top = [];
    for (let i = 0; i < n; i++) top.push(ledges[(last - n + i) * 3 + 1]);
    assert.ok(Math.max(...top) - Math.min(...top) > 0.003, 'the top of a rock is not level');
    for (let i = 0; i < n; i++) {
      const v = (first + i) * 3;
      course.fromWorld(ledges[v], ledges[v + 2], q);
      if (course.steps.some((st) => Math.abs(st.s - q[0]) < 0.05)) continue;
      const floor = Math.abs(q[1]) <= 4 ? groundAt(course, q[0], q[1]) : course.groundY(ledges[v], ledges[v + 2]);
      assert.ok(ledges[v + 1] < floor - 0.04, `the foot of a rock at ${q[0]} m, ${q[1]} m is ${floor - ledges[v + 1]} m under the ground`);
    }
    first = last + 1;
  }
  assert.ok(rocks >= 12, `${rocks} rocks along the ledges and the slab`);
  // a second build gives the same meshes
  const { createFeatures } = await import('../src/trail/features.js');
  const again = createFeatures(env);
  for (const step of again.prepare()) assert.ok(step >= 0 && step <= 1);
  assert.equal(again.group.children.length, features.group.children.length);
  again.group.children.forEach((mesh, i) => {
    assert.ok(same(mesh.geometry.attributes.position.array, features.group.children[i].geometry.attributes.position.array), `${mesh.name} built twice`);
  });
  again.dispose();
  assert.equal(again.group.children.length, 0);
  assert.deepEqual(again.counts(), { calls: 0, triangles: 0 });
  features.dispose();
  ground.dispose();
  assert.equal(features.group.children.length + ground.group.children.length, 0);
});

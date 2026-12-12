// The ground of the trail as data: the drawn section on the wheel line against what the tyres ride, and the chunk
// meshes against the rules that keep them whole: shared edges, no fold, nothing facing down.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse } from '../src/trail/course.js';
import { BROOK, HILL, FEATURES } from '../src/trail/course-data.js';
import {
  CHUNK, CHUNKS, WEIGHTS, INNER, OUTER, COLS, ROWS, PLANKS, KEPT,
  buildGroundChunk, sectionAt, groundRows, chunksKept, bumpFrames, planks,
} from '../src/trail/ground-data.js';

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

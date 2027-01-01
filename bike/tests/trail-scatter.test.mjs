// What stands on the hillside, as records: the stand against the recipes of the zones, everything against the
// corridor and the cameras, and the counts of a frame against the triangle budget of each tier.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createCourse } from '../src/trail/course.js';
import { MASKS, CAMERAS, BROOK, FEATURES } from '../src/trail/course-data.js';
import { TIERS } from '../src/trail/tiers.js';
import { CHUNK, CHUNKS, buildGroundChunk, chunksKept } from '../src/trail/ground-data.js';
import {
  RECORD, ARCHETYPES, SPECIES, TINTS, FLAGS, CELL, PROP, SIZES, TRIANGLES, DRAWN, BUDGET, STANDS, BAND, GATES, WALL, LOGS, SUGARHOUSE, BOULDER_SINK, FIELDS,
  buildScatter, scatterSteps, eachCollider, countDrawn,
} from '../src/trail/scatter.js';

const course = createCourse();
const t0 = performance.now();
const scatter = buildScatter(course);
const buildTime = performance.now() - t0;
const { trees, treeKind, treeSpecies, treeFlags, treeRadius, cover, props, colliders, ranges } = scatter;
const COUNT = trees.length / RECORD;
const { tables, sMin, ds, n: KNOTS } = course;
const END = sMin + CHUNK * CHUNKS;
const DEG = Math.PI / 180;
const TINT = Object.fromEntries(TINTS.map((name, i) => [name, i]));
const SP = Object.fromEntries(SPECIES.map((name, i) => [name, i]));

const at = (table, s) => {
  const u = Math.min(KNOTS - 1.000001, Math.max(0, (s - sMin) / ds));
  const i = Math.floor(u);
  return table[i] + (table[i + 1] - table[i]) * (u - i);
};
// the station whose centre line point has this X: zones and openings go by it
const stationOfX = (x) => {
  if (x <= tables.X[0]) return sMin;
  if (x >= tables.X[KNOTS - 1]) return sMin + (KNOTS - 1) * ds;
  let lo = 0;
  let hi = KNOTS - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (tables.X[m] <= x) lo = m;
    else hi = m;
  }
  return sMin + (lo + (x - tables.X[lo]) / (tables.X[hi] - tables.X[lo])) * ds;
};
// m downhill of the trail, along Z
const downhill = (x, z) => z - at(tables.Z, stationOfX(x));
const halfWidth = (s) => at(tables.halfWidth, s);
const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const share = (count, of) => count / of;
const records = (list) => Array.from({ length: list.length / RECORD }, (_, i) => i * RECORD);

// s and d of every tree, and of every collider
const NEAR = [0, 0];
const treeS = new Float64Array(COUNT);
const treeD = new Float64Array(COUNT);
for (let i = 0; i < COUNT; i++) {
  course.fromWorld(trees[i * RECORD], trees[i * RECORD + 2], NEAR);
  treeS[i] = NEAR[0];
  treeD[i] = NEAR[1];
}
const spots = CAMERAS.map((c) => course.toWorld(c.s, c.d, [0, 0, 0]));
const FIELD = MASKS.openings.find((o) => o.id === 'field').s0;
const zoneNow = {};
const zoneAt = (s) => {
  course.zoneAt(s, zoneNow);
  return zoneNow.t > 0.5 ? zoneNow.b : zoneNow.a;
};
// spans of the trail where one zone holds alone
const spans = [];
for (let s = sMin; s <= END; s += 0.5) {
  course.zoneAt(s, zoneNow);
  const id = zoneNow.t === 0 || zoneNow.a === zoneNow.b ? zoneNow.a : zoneNow.t === 1 ? zoneNow.b : null;
  const last = spans[spans.length - 1];
  if (last && last.id === id) last.s1 = s;
  else spans.push({ id, s0: s, s1: s });
}
// trees, and hectares where the course lets a tree stand, between two stations and two distances downhill of the trail
function stand(s0, s1, lo, hi, pick = () => true) {
  const xa = at(tables.X, s0);
  const xb = at(tables.X, s1);
  let count = 0;
  let cells = 0;
  let free = 0;
  for (let i = 0; i < COUNT; i++) {
    const x = trees[i * RECORD];
    if (x < xa || x >= xb || !pick(i)) continue;
    const dz = downhill(x, trees[i * RECORD + 2]);
    if (dz >= lo && dz < hi) count++;
  }
  for (let x = xa + 0.5; x < xb; x += 1) {
    const zc = at(tables.Z, stationOfX(x));
    for (let dz = lo + 0.5; dz < hi; dz += 1) {
      cells++;
      if (course.density(x, zc + dz) > 0) free++;
    }
  }
  return { count, gross: (count / cells) * 1e4, perHectare: free ? (count / free) * 1e4 : 0, hectares: free * 1e-4 };
}

// ------------------------------------------------------------- layout

test('trail scatter: trees are records of eight floats sorted by X, with a kind, a species and a radius each', (t) => {
  assert.ok(trees instanceof Float32Array && trees.length % RECORD === 0);
  for (const list of [treeKind, treeSpecies, treeFlags, treeRadius]) assert.equal(list.length, COUNT);
  assert.ok(COUNT > 3000 && COUNT < 6500, `${COUNT} trees`);
  const xLo = at(tables.X, sMin);
  const xHi = at(tables.X, END);
  const pole = SIZES[1];
  const kinds = ARCHETYPES.map(() => 0);
  for (let i = 0; i < COUNT; i++) {
    const o = i * RECORD;
    const kind = treeKind[i];
    const species = SPECIES[treeSpecies[i]];
    if (i) assert.ok(trees[o] >= trees[o - RECORD], 'sorted by X');
    assert.ok(trees[o] > xLo && trees[o] < xHi, 'on drawn ground');
    assert.ok(Math.abs(downhill(trees[o], trees[o + 2])) <= BAND.end[0] + 1e-3, 'inside the band');
    assert.ok(kind < ARCHETYPES.length && species !== undefined);
    kinds[kind]++;
    // the archetype follows the species
    const fits = { maple: ['sugarMaple'], pole: ['sugarMaple', 'redMaple', 'ash'], beech: ['beech'], birch: ['yellowBirch', 'paperBirch', 'aspen'], conifer: ['hemlock', 'spruce', 'pine'] };
    assert.ok(fits[ARCHETYPES[kind]].includes(species), `${species} as ${ARCHETYPES[kind]}`);
    assert.ok(trees[o + 3] >= 0 && trees[o + 3] < 2 * Math.PI + 1e-6, 'yaw');
    assert.ok(trees[o + 4] >= SIZES[kind].scale[0] - 0.05 && trees[o + 4] <= SIZES[kind].scale[1] + 0.05, `scale ${trees[o + 4]} of a ${ARCHETYPES[kind]}`);
    assert.ok(treeRadius[i] >= SIZES[kind].radius[0] - 1e-6 && treeRadius[i] <= SIZES[kind].radius[1] + 1e-6, `radius ${treeRadius[i]}`);
    assert.ok(trees[o + 5] >= 0 && trees[o + 5] <= 15 * DEG + 1e-6, 'lean');
    assert.ok(Math.floor(trees[o + 6]) < TINTS.length, 'tint');
    assert.ok(trees[o + 7] >= 0 && trees[o + 7] < 1, 'priority');
  }
  for (const count of kinds) assert.ok(count > 100, `every archetype is used: ${kinds}`);
  // the plan's sizes: mature maples of 40 to 70 cm, poles of 10 to 35 cm
  assert.deepEqual(SIZES[0].radius, [0.2, 0.35]);
  assert.deepEqual(pole.radius, [0.05, 0.175]);
  assert.equal(SIZES.length, ARCHETYPES.length);
  assert.deepEqual(Object.keys(FIELDS), ['tree', 'fern', 'sapling', 'leafPile', 'boulder', 'log', 'wallStone']);
  t.diagnostic(`${COUNT} trees: ${ARCHETYPES.map((name, k) => `${name} ${kinds[k]}`).join(', ')}; buildScatter took ${buildTime.toFixed(0)} ms`);
});

test('trail scatter: cover lists are records sorted by X with sizes in their ranges', (t) => {
  const size = { fern: [0.18, 0.6], sapling: [0.3, 3], leafPile: [0.09, 0.16], boulder: [0.25, 1.15], log: [6, 13] };
  for (const kind of ['fern', 'sapling', 'leafPile', 'boulder', 'log']) {
    const list = cover[kind];
    assert.ok(list instanceof Float32Array && list.length % RECORD === 0 && list.length > 0, kind);
    for (const o of records(list)) {
      if (o) assert.ok(list[o] >= list[o - RECORD], `${kind} sorted by X`);
      assert.ok(list[o + 4] >= size[kind][0] - 1e-6 && list[o + 4] <= size[kind][1] + 1e-6, `${kind} of ${list[o + 4]} m`);
      assert.ok(Math.floor(list[o + 6]) < TINTS.length && list[o + 7] >= 0 && list[o + 7] < 1);
    }
  }
  for (const o of records(cover.boulder)) assert.ok(cover.boulder[o + 5] >= 0.55 && cover.boulder[o + 5] <= 0.9, 'a boulder is lower than it is wide');
  for (const o of records(cover.log)) assert.ok(cover.log[o + 5] >= 0.12 && cover.log[o + 5] <= 0.24, 'radius of a fallen trunk');
  assert.ok(BOULDER_SINK > 0 && BOULDER_SINK < 0.5);
  t.diagnostic(Object.keys(cover).map((kind) => `${kind} ${cover[kind].length / RECORD}`).join(', '));
});

// ------------------------------------------------------------- corridor and cameras

test('trail scatter: no stem inside the corridor', (t) => {
  let closest = Infinity;
  let closestStand = Infinity;
  for (let i = 0; i < COUNT; i++) {
    const clear = Math.abs(treeD[i]) - treeRadius[i];
    closest = Math.min(closest, clear);
    assert.ok(clear >= MASKS.corridor, `bark ${clear.toFixed(3)} m from the centre line at ${treeS[i].toFixed(1)} m`);
    if (treeFlags[i] & FLAGS.gate) assert.ok(clear >= MASKS.corridor + GATES.clear - 1e-3, 'a gate stands clear of the corridor');
    else {
      closestStand = Math.min(closestStand, clear);
      assert.ok(clear >= MASKS.corridor + MASKS.cameraClear - 1e-3, 'the stand keeps a camera width off the corridor');
    }
  }
  // boulders and fallen trunks too, as the circles the cameras see
  for (let i = ranges.boulders[0]; i < ranges.logs[1]; i++) {
    course.fromWorld(colliders[i * 3], colliders[i * 3 + 1], NEAR);
    assert.ok(Math.abs(NEAR[1]) - colliders[i * 3 + 2] >= MASKS.corridor, `collider ${i} at ${NEAR[0].toFixed(1)} m`);
  }
  // the same from the centre line outward, without fromWorld
  const P = [0, 0, 0];
  let seen = 0;
  for (let s = sMin + 1; s < END - 1; s += 0.25) {
    course.toWorld(s, 0, P);
    eachCollider(scatter, P[0], P[2], 3, (X, Z, r) => {
      seen++;
      assert.ok(Math.hypot(X - P[0], Z - P[2]) - r >= MASKS.corridor, `a collider reaches into the corridor at ${s} m`);
    });
  }
  assert.ok(seen > 1000);
  t.diagnostic(`nearest bark ${closest.toFixed(3)} m from the centre line (a gate), nearest of the stand ${closestStand.toFixed(3)} m`);
});

test('trail scatter: the camera lanes are clear by 0.6 m, and hold no sapling', (t) => {
  const P = [0, 0, 0];
  let closest = Infinity;
  for (const lane of MASKS.lanes) {
    // every trunk and every collider whose foot is beside the lane
    const beside = (s, d, r, what) => {
      if (s < lane.s0 || s > lane.s1 || d * lane.side <= 0) return;
      closest = Math.min(closest, Math.abs(d) - r - lane.reach);
      assert.ok(Math.abs(d) - r >= lane.reach + MASKS.cameraClear, `${what} at ${s.toFixed(1)} m, ${d.toFixed(2)} m out`);
    };
    for (let i = 0; i < COUNT; i++) beside(treeS[i], treeD[i], treeRadius[i], 'a trunk');
    for (let i = 0; i < ranges.logs[1]; i++) {
      course.fromWorld(colliders[i * 3], colliders[i * 3 + 1], NEAR);
      beside(NEAR[0], NEAR[1], colliders[i * 3 + 2], 'a collider');
    }
    // and from the lane outward, which also covers its two ends
    for (let s = lane.s0; s <= lane.s1; s += 0.25) {
      for (let d = 0; d <= lane.reach; d += 0.25) {
        course.toWorld(s, d * lane.side, P);
        eachCollider(scatter, P[0], P[2], 4.5, (X, Z, r) => {
          const gap = Math.hypot(X - P[0], Z - P[2]) - r;
          closest = Math.min(closest, gap);
          assert.ok(gap >= MASKS.cameraClear, `a collider ${gap.toFixed(3)} m from the lane at ${s} m`);
        });
      }
    }
    for (const o of records(cover.sapling)) {
      course.fromWorld(cover.sapling[o], cover.sapling[o + 2], NEAR);
      assert.ok(!(NEAR[0] >= lane.s0 && NEAR[0] <= lane.s1 && NEAR[1] * lane.side > 0 && Math.abs(NEAR[1]) <= lane.reach), `a sapling in the lane at ${NEAR[0].toFixed(1)} m`);
    }
    // the lane is not simply empty hillside: trees stand beyond it
    let beyond = 0;
    for (let i = 0; i < COUNT; i++) if (treeS[i] > lane.s0 && treeS[i] < lane.s1 && treeD[i] * lane.side > lane.reach && Math.abs(treeD[i]) < lane.reach + 10) beyond++;
    assert.ok(beyond >= 8, `${beyond} trees within 10 m beyond the lane`);
  }
  t.diagnostic(`nearest collider to a lane: ${closest.toFixed(3)} m`);
});

test('trail scatter: no sapling over half a metre stands between a locked-off camera and the tread it watches the bike come along', () => {
  for (const c of CAMERAS) {
    for (const o of records(cover.sapling)) {
      const height = cover.sapling[o + 4];
      course.fromWorld(cover.sapling[o], cover.sapling[o + 2], NEAR);
      if (height <= 0.5 || NEAR[0] <= c.from || NEAR[0] >= c.s || NEAR[1] * c.d <= 0) continue;
      const line = (Math.abs(c.d) * (NEAR[0] - c.from)) / (c.s - c.from);
      assert.ok(Math.abs(NEAR[1]) >= Math.min(Math.abs(c.d), line + 0.3 + 0.35 * height), `${c.id}: a sapling ${height.toFixed(2)} m tall at ${NEAR[0].toFixed(1)} m, ${NEAR[1].toFixed(2)} m out`);
    }
  }
});

test('trail scatter: every authored camera position is clear by 0.6 m', (t) => {
  let closest = Infinity;
  spots.forEach((spot, k) => {
    for (let i = 0; i < COUNT; i++) {
      const gap = Math.hypot(trees[i * RECORD] - spot[0], trees[i * RECORD + 2] - spot[2]) - treeRadius[i];
      assert.ok(gap >= MASKS.cameraClear, `a trunk ${gap.toFixed(3)} m from the ${CAMERAS[k].id} camera`);
    }
    for (let i = 0; i < colliders.length / 3; i++) {
      const gap = Math.hypot(colliders[i * 3] - spot[0], colliders[i * 3 + 1] - spot[2]) - colliders[i * 3 + 2];
      closest = Math.min(closest, gap);
      assert.ok(gap >= MASKS.cameraClear, `collider ${i} is ${gap.toFixed(3)} m from the ${CAMERAS[k].id} camera`);
    }
    for (const kind of ['fern', 'sapling']) {
      for (const o of records(cover[kind])) assert.ok(Math.hypot(cover[kind][o] - spot[0], cover[kind][o + 2] - spot[2]) >= MASKS.cameraClear, `a ${kind} at the ${CAMERAS[k].id} camera`);
    }
  });
  t.diagnostic(`nearest collider to an authored camera: ${closest.toFixed(3)} m`);
});

// ------------------------------------------------------------- the stand

test('trail scatter: trees per hectare are inside the recipe of every zone', (t) => {
  // counted where the course lets a tree stand, in the band that is planted whole, over the spans where one zone holds alone
  const pole = course.zones.hardwood.stems;
  const lines = [];
  let checked = 0;
  for (const span of spans) {
    if (!span.id) continue;
    const recipe = course.zones[span.id].stems;
    if (span.id === 'birch') {
      // 400 a hectare over the berms, pole density around the clearing
      const clearing = MASKS.openings.find((o) => o.id === 'birch');
      const inside = stand(span.s0, span.s1, -clearing.reach, clearing.reach);
      const uphill = stand(span.s0, span.s1, -BAND.full, -clearing.reach);
      const below = stand(span.s0, span.s1, clearing.reach, BAND.full);
      const around = ((uphill.count + below.count) / (uphill.hectares + below.hectares));
      assert.ok(Math.abs(inside.perHectare - recipe[0]) <= 0.15 * recipe[0], `birch clearing: ${inside.perHectare.toFixed(0)} a hectare`);
      assert.ok(around >= pole[0] && around <= pole[1], `around the birch clearing: ${around.toFixed(0)} a hectare`);
      lines.push(`birch clearing ${inside.perHectare.toFixed(0)} (${inside.count} trees), around it ${around.toFixed(0)}`);
    } else if (span.id === 'ledge') {
      // a pole stand uphill, nothing downhill across the vista
      const vista = MASKS.openings.find((o) => o.id === 'vista');
      const uphill = stand(span.s0, span.s1, -BAND.full, 0);
      assert.ok(uphill.perHectare >= recipe[0] && uphill.perHectare <= recipe[1], `ledge uphill: ${uphill.perHectare.toFixed(0)} a hectare`);
      assert.equal(stand(vista.s0, vista.s1, 0, BAND.end[0] + 5).count, 0, 'no tree downhill of the ledge');
      lines.push(`ledge uphill ${uphill.perHectare.toFixed(0)} (${uphill.count} trees)`);
    } else if (span.id === 'field') {
      assert.equal(stand(FIELD, END, -BAND.end[0] - 5, BAND.end[0] + 5).count, 0, 'no tree in the field');
      lines.push('field 0');
    } else {
      // the ravine has no figure in the plan beyond dense: no thinner than the pole stand
      const range = recipe || pole;
      const whole = stand(span.s0, span.s1, -BAND.full, BAND.full);
      assert.ok(whole.perHectare >= range[0] && whole.perHectare <= range[1], `${span.id} from ${span.s0} m: ${whole.perHectare.toFixed(0)} a hectare, recipe ${range}`);
      for (const [lo, hi] of [[-BAND.full, 0], [0, BAND.full]]) {
        const side = stand(span.s0, span.s1, lo, hi);
        assert.ok(side.perHectare >= range[0] && side.perHectare <= range[1], `${span.id} from ${span.s0} m, one side: ${side.perHectare.toFixed(0)} a hectare`);
      }
      lines.push(`${span.id} ${span.s0} to ${span.s1} m: ${whole.perHectare.toFixed(0)} (${whole.count} trees on ${whole.hectares.toFixed(2)} ha, ${whole.gross.toFixed(0)} with the corridor and lanes counted as ground)`);
    }
    checked++;
  }
  assert.ok(checked >= 8, 'every place has a span of its own zone');
  // beyond the whole band the stand thins and then ends
  const far = stand(120, 180, -BAND.end[0], -BAND.knee[0]);
  const whole = stand(120, 180, -BAND.full, 0);
  assert.ok(far.perHectare > 20 && far.perHectare < 0.4 * whole.perHectare, `the far band holds ${far.perHectare.toFixed(0)} a hectare`);
  // the targets the stand is planted to are themselves inside the recipes
  for (const id of ['sugarbush', 'hardwood', 'ledge']) assert.ok(STANDS[id].stems >= course.zones[id].stems[0] && STANDS[id].stems <= course.zones[id].stems[1]);
  assert.equal(STANDS.birch.open, course.zones.birch.stems[0]);
  for (const line of lines) t.diagnostic(`trees per hectare: ${line}`);
});

test('trail scatter: species follow the mix of the zone', (t) => {
  // away from the trail edge, where conifers give way to birch, and without the gates
  const lines = [];
  for (const span of spans) {
    if (!span.id || !course.zones[span.id].species || span.id === 'field') continue;
    const mix = course.zones[span.id].species;
    const xa = at(tables.X, span.s0);
    const xb = at(tables.X, span.s1);
    const counts = {};
    let total = 0;
    for (let i = 0; i < COUNT; i++) {
      const x = trees[i * RECORD];
      const dz = Math.abs(downhill(x, trees[i * RECORD + 2]));
      if (x < xa || x >= xb || dz < 8 || dz > BAND.full || (treeFlags[i] & FLAGS.gate)) continue;
      counts[SPECIES[treeSpecies[i]]] = (counts[SPECIES[treeSpecies[i]]] || 0) + 1;
      total++;
    }
    assert.ok(total > 60, `${total} trees in ${span.id}`);
    for (const name in counts) assert.ok(name in mix, `${name} does not belong in ${span.id}`);
    for (const name in mix) {
      const got = share(counts[name] || 0, total);
      assert.ok(Math.abs(got - mix[name]) <= 0.03 + 3 * Math.sqrt((mix[name] * (1 - mix[name])) / total), `${name} in ${span.id} from ${span.s0} m: ${got.toFixed(2)} for ${mix[name]}`);
    }
    lines.push(`${span.id} ${span.s0} m: ${Object.keys(mix).map((name) => `${name} ${(100 * share(counts[name] || 0, total)).toFixed(0)}`).join(', ')}`);
  }
  // mature maples make the sugarbush; elsewhere most sugar maples are poles
  const sugarbush = spans.find((span) => span.id === 'sugarbush');
  let mature = 0;
  let maples = 0;
  for (let i = 0; i < COUNT; i++) {
    if (treeSpecies[i] !== SP.sugarMaple || treeS[i] < sugarbush.s0 || treeS[i] > sugarbush.s1 - 20) continue;
    maples++;
    if (treeKind[i] === 0) mature++;
  }
  assert.ok(mature / maples > 0.95, `${mature} of ${maples} sugar maples in the sugarbush are mature`);
  // no conifer hangs its boughs over the corridor
  for (let i = 0; i < COUNT; i++) if (treeKind[i] === 4) assert.ok(Math.abs(treeD[i]) >= 5, `a conifer ${Math.abs(treeD[i]).toFixed(1)} m from the centre line`);
  for (const line of lines) t.diagnostic(`percent of stems: ${line}`);
});

test('trail scatter: stems stand in clumps with gaps, apart from each other, and off the brook, the walls and the sugarhouse', (t) => {
  // bark to bark
  let tightest = Infinity;
  for (let i = 0; i < COUNT; i++) {
    for (let j = i + 1; j < COUNT && trees[j * RECORD] - trees[i * RECORD] < 2; j++) {
      tightest = Math.min(tightest, Math.hypot(trees[j * RECORD] - trees[i * RECORD], trees[j * RECORD + 2] - trees[i * RECORD + 2]) - treeRadius[i] - treeRadius[j]);
    }
  }
  assert.ok(tightest >= 0.8 - 1e-3, `two trunks ${tightest.toFixed(3)} m apart`);
  // Mean distance to the nearest neighbour over what chance would give at the same density: above 1 is even spacing, below 1 is clumps.
  // The pole stands are planted in clumps of 2 to 5 and come out no more even than chance; the sugarbush is evenly spaced, as a thinned stand is.
  const evenness = (span, lo, hi) => {
    const xa = at(tables.X, span.s0);
    const xb = at(tables.X, span.s1);
    let sum = 0;
    let inner = 0;
    let all = 0;
    for (let i = 0; i < COUNT; i++) {
      const x = trees[i * RECORD];
      const dz = downhill(x, trees[i * RECORD + 2]);
      if (x < xa || x >= xb || dz < lo || dz >= hi) continue;
      all++;
      if (x < xa + 3 || x > xb - 3 || dz < lo + 3 || dz > hi - 3) continue;
      let nearest = Infinity;
      for (let j = i - 1; j >= 0 && x - trees[j * RECORD] < nearest; j--) nearest = Math.min(nearest, Math.hypot(trees[j * RECORD] - x, trees[j * RECORD + 2] - trees[i * RECORD + 2]));
      for (let j = i + 1; j < COUNT && trees[j * RECORD] - x < nearest; j++) nearest = Math.min(nearest, Math.hypot(trees[j * RECORD] - x, trees[j * RECORD + 2] - trees[i * RECORD + 2]));
      sum += nearest;
      inner++;
    }
    return (sum / inner) / (0.5 / Math.sqrt(all / ((xb - xa) * (hi - lo))));
  };
  const ratios = [];
  for (const span of spans) {
    if (!['hardwood', 'hemlock'].includes(span.id)) continue;
    for (const [lo, hi] of [[-BAND.full, -2], [2, BAND.full]]) {
      const ratio = evenness(span, lo, hi);
      ratios.push(ratio);
      assert.ok(ratio > 0.8 && ratio < 1.15, `${span.id} from ${span.s0} m: nearest neighbours at ${ratio.toFixed(2)} of chance`);
    }
  }
  const sugarbush = evenness(spans.find((p) => p.id === 'sugarbush'), -BAND.full, -8);
  assert.ok(sugarbush > 1.2, `sugarbush: nearest neighbours at ${sugarbush.toFixed(2)} of chance`);
  // gaps: some discs of 3 m radius in the pole stand hold no trunk
  const span = spans.find((p) => p.id === 'hardwood');
  const xa = at(tables.X, span.s0);
  let open = 0;
  let tried = 0;
  const xb = at(tables.X, span.s1);
  for (let x = xa + 3; x < xb - 3; x += 2) {
    for (let dz = 5; dz <= 25; dz += 2) {
      const z = at(tables.Z, stationOfX(x)) + dz;
      let empty = true;
      eachCollider(scatter, x, z, 3 + CELL, (X, Z) => {
        if (Math.hypot(X - x, Z - z) < 3) empty = false;
      });
      tried++;
      if (empty) open++;
    }
  }
  assert.ok(open / tried > 0.03 && open / tried < 0.3, `${(100 * open / tried).toFixed(0)} percent of 3 m discs are empty`);
  // the brook channel, the wall lines and the sugarhouse
  const brookX = at(tables.X, BROOK.s);
  for (let i = 0; i < COUNT; i++) assert.ok(Math.abs(trees[i * RECORD] - brookX) - treeRadius[i] >= BROOK.width / 2, 'a tree in the brook');
  const house = props.sugarhouse;
  for (let i = 0; i < COUNT; i++) assert.ok(Math.hypot(trees[i * RECORD] - house[0], trees[i * RECORD + 2] - house[2]) >= SUGARHOUSE.clear, 'a tree in the sugarhouse');
  t.diagnostic(`tightest pair of trunks ${tightest.toFixed(2)} m bark to bark; nearest neighbours at ${Math.min(...ratios).toFixed(2)} to ${Math.max(...ratios).toFixed(2)} of chance in the pole stands and ${sugarbush.toFixed(2)} in the sugarbush; ${(100 * open / tried).toFixed(0)} percent of 3 m discs empty`);
});

test('trail scatter: about one tree in ten leans, one in 20 to 30 is a snag, and crowns are coloured as the reference says', (t) => {
  let leaning = 0;
  let snags = 0;
  const leanBy = ARCHETYPES.map(() => [0, 0]);
  for (let i = 0; i < COUNT; i++) {
    const lean = trees[i * RECORD + 5] / DEG;
    leanBy[treeKind[i]][1]++;
    if (lean >= 5) {
      leaning++;
      leanBy[treeKind[i]][0]++;
      assert.ok(Math.abs(treeD[i]) > 6, 'nothing leans beside the trail');
    } else assert.ok(lean < 3, `a lean of ${lean.toFixed(1)} degrees is neither upright nor leaning`);
    if (treeFlags[i] & FLAGS.snag) snags++;
  }
  assert.ok(leaning / COUNT > 0.07 && leaning / COUNT < 0.13, `${(100 * leaning / COUNT).toFixed(1)} percent lean`);
  assert.ok(share(...leanBy[3]) > 1.5 * share(...leanBy[1]), 'birches lean more');
  assert.ok(snags / COUNT >= 1 / 30 && snags / COUNT <= 1 / 20, `one snag in ${(COUNT / snags).toFixed(1)}`);
  // of the broadleaf crowns: scarlet 5 to 10 percent, still green 10 to 30 percent
  let crowns = 0;
  const tints = TINTS.map(() => 0);
  for (let i = 0; i < COUNT; i++) {
    const tint = Math.floor(trees[i * RECORD + 6]);
    if (treeKind[i] === 4) assert.equal(tint, TINT.conifer);
    else {
      crowns++;
      tints[tint]++;
      if (tint === TINT.scarlet) assert.equal(treeSpecies[i], SP.redMaple, 'only red maple turns scarlet');
      if (treeKind[i] === 2) assert.ok([TINT.copper, TINT.yellow, TINT.green].includes(tint), 'beech is copper');
      if (treeKind[i] === 3) assert.ok([TINT.yellow, TINT.green, TINT.gold].includes(tint), 'birch is yellow');
    }
  }
  assert.ok(tints[TINT.scarlet] / crowns >= 0.05 && tints[TINT.scarlet] / crowns <= 0.1, `${(100 * tints[TINT.scarlet] / crowns).toFixed(1)} percent scarlet`);
  assert.ok(tints[TINT.green] / crowns >= 0.1 && tints[TINT.green] / crowns <= 0.3, `${(100 * tints[TINT.green] / crowns).toFixed(1)} percent green`);
  t.diagnostic(`${(100 * leaning / COUNT).toFixed(1)} percent lean 5 to 15 degrees (birch ${(100 * share(...leanBy[3])).toFixed(0)}); one snag in ${(COUNT / snags).toFixed(1)}; broadleaf crowns: ${TINTS.map((name, k) => (tints[k] ? `${name} ${(100 * tints[k] / crowns).toFixed(1)}` : '')).filter(Boolean).join(', ')} percent`);
});

test('trail scatter: trunk gates stand 1.2 to 2 m from the tread edge every 12 to 20 m where nothing forbids them', (t) => {
  const gates = [];
  for (let i = 0; i < COUNT; i++) if (treeFlags[i] & FLAGS.gate) gates.push(i);
  assert.ok(gates.length >= 50, `${gates.length} gate trunks`);
  for (const i of gates) {
    const out = Math.abs(treeD[i]) - halfWidth(treeS[i]);
    assert.ok(out >= GATES.edge[0] - 0.02 && out <= GATES.edge[1] + 0.02, `a gate trunk ${out.toFixed(2)} m from the tread edge at ${treeS[i].toFixed(1)} m`);
    assert.ok(treeKind[i] === 0 || zoneAt(treeS[i]) === 'birch', 'gates are mature maples outside the birches');
    assert.ok(treeRadius[i] >= (treeKind[i] === 0 ? 0.29 : 0.09), 'gates are large trunks');
    assert.ok(trees[i * RECORD + 7] < 0.5, 'a gate outlives every density step');
  }
  // along the trail: no stretch of the woods without a gate, except at berms, bridge, slab and drop
  const stations = gates.map((i) => treeS[i]).sort((a, b) => a - b);
  const blocked = (a, b) => course.features.some((f) => GATES.avoid.includes(f.type) && f.x1 > a - 3 && f.x0 < b + 3);
  let widest = 0;
  for (let k = 1; k < stations.length; k++) {
    const gap = stations[k] - stations[k - 1];
    if (blocked(stations[k - 1], stations[k])) continue;
    widest = Math.max(widest, gap);
  }
  assert.ok(widest <= 2 * GATES.gap[1], `${widest.toFixed(1)} m without a gate`);
  let pairs = 0;
  for (let k = 1; k < stations.length; k++) if (stations[k] - stations[k - 1] < GATES.stagger) pairs++;
  assert.ok(pairs >= 20, `${pairs} gates have both trunks`);
  t.diagnostic(`${gates.length} gate trunks, ${pairs} full pairs, widest stretch of open woods without one ${widest.toFixed(1)} m`);
});

// ------------------------------------------------------------- heights

test('trail scatter: instance base heights equal groundY', () => {
  for (let i = 0; i < COUNT; i++) {
    const o = i * RECORD;
    assert.equal(trees[o + 1], Math.fround(course.groundY(trees[o], trees[o + 2])), `tree ${i}`);
  }
  for (const kind in cover) {
    const list = cover[kind];
    for (const o of records(list)) assert.equal(list[o + 1], Math.fround(course.groundY(list[o], list[o + 2])), `${kind} ${o / RECORD}`);
  }
  // anchors carry the foot of their tree
  for (const list of [props.sapPosts, props.blazes, props.board]) {
    assert.equal(list.length % PROP, 0);
    for (let o = 0; o < list.length; o += PROP) {
      const i = list[o + 4];
      assert.deepEqual([list[o], list[o + 1], list[o + 2], list[o + 3]], [trees[i * RECORD], trees[i * RECORD + 1], trees[i * RECORD + 2], treeRadius[i]]);
    }
  }
  // wall stones lie on the ground or on each other, none above the top of the wall
  const stones = props.wallStones;
  for (let o = 0; o < stones.length; o += RECORD) {
    const up = stones[o + 1] - course.groundY(stones[o], stones[o + 2]);
    assert.ok(up > 0.05 && up <= WALL.height, `a stone ${up.toFixed(2)} m up`);
  }
  assert.ok(Math.abs(props.sugarhouse[1] - course.groundY(props.sugarhouse[0], props.sugarhouse[2])) < 1e-4);
});

// ------------------------------------------------------------- density and budget

// the same count as countDrawn, written out the long way
function countByHand(state, x, z) {
  let triangles = 0;
  let drawn = 0;
  // out in the field the wood behind the bike stays as it was drawn at the edge
  let edge = -Infinity;
  for (let i = 0; i < COUNT; i++) edge = Math.max(edge, trees[i * RECORD]);
  const from = Math.min(x, edge) - DRAWN.behind;
  for (let i = 0; i < COUNT; i++) {
    const o = i * RECORD;
    if (trees[o] < from || trees[o] >= x + state.far || trees[o + 7] >= state.density) continue;
    const level = Math.hypot(trees[o] - x, trees[o + 2] - z) < state.lod ? 0 : 1;
    drawn++;
    triangles += TRIANGLES.wood[treeKind[i]][level];
    if (!(treeFlags[i] & FLAGS.snag)) triangles += 2 * Math.ceil(TRIANGLES.cards[treeKind[i]][level] * state.cards);
  }
  for (const kind in cover) {
    const range = DRAWN.range[kind] * (['fern', 'sapling', 'leafPile'].includes(kind) ? state.cover : 1);
    for (const o of records(cover[kind])) if (Math.hypot(cover[kind][o] - x, cover[kind][o + 2] - z) <= range) triangles += TRIANGLES.cover[kind];
  }
  return { triangles, drawn };
}

test('trail scatter: a density of 0.7 keeps the records with priority under 0.7', (t) => {
  let under = 0;
  const stretch = new Map();
  const anchors = FLAGS.gate | FLAGS.sapPost | FLAGS.blaze | FLAGS.board;
  for (let i = 0; i < COUNT; i++) {
    if (trees[i * RECORD + 7] < 0.7) under++;
    if (treeFlags[i] & anchors) continue;
    const key = Math.floor(trees[i * RECORD] / 100);
    const cell = stretch.get(key) || stretch.set(key, [0, 0]).get(key);
    cell[1]++;
    if (trees[i * RECORD + 7] < 0.7) cell[0]++;
  }
  assert.ok(under / COUNT > 0.68 && under / COUNT < 0.76, `${(100 * under / COUNT).toFixed(1)} percent of priorities are under 0.7`);
  // among the trees that anchor nothing the thinning is even along the trail
  for (const [key, [kept, all]] of stretch) if (all > 100) assert.ok(kept / all > 0.62 && kept / all < 0.78, `${kept} of ${all} kept near ${key * 100} m`);
  // what a density step draws is that subset, so the trees that remain do not move
  const P = [0, 0, 0];
  for (const s of [30, 250, 352, 600]) {
    course.toWorld(s, 0, P);
    const full = { far: 80, lod: 28, density: 1, cards: 1, cover: 1 };
    const all = countDrawn(scatter, full, P[0], P[2]);
    const thinned = countDrawn(scatter, { ...full, density: 0.7 }, P[0], P[2]);
    let expected = 0;
    let window = 0;
    for (let i = 0; i < COUNT; i++) {
      const x = trees[i * RECORD];
      if (x < P[0] - DRAWN.behind || x >= P[0] + full.far) continue;
      window++;
      if (trees[i * RECORD + 7] < 0.7) expected++;
    }
    assert.equal(all.trees, window);
    assert.equal(thinned.trees, expected);
    assert.ok(thinned.trees < all.trees && thinned.trees > 0.6 * all.trees);
    assert.equal(countDrawn(scatter, { ...full, density: 0 }, P[0], P[2]).trees, 0);
  }
  // what the eye would miss first stays to the last step: gates, sap posts, the board and the blazed trees
  for (let i = 0; i < COUNT; i++) {
    if (treeFlags[i] & anchors) assert.ok(trees[i * RECORD + 7] < 0.5, `tree ${i} with flags ${treeFlags[i]}`);
  }
  t.diagnostic(`${(100 * under / COUNT).toFixed(1)} percent of the trees have a priority under 0.7`);
});

test('trail scatter: the triangle rule is one table, and countDrawn applies it', () => {
  assert.equal(TRIANGLES.wood.length, ARCHETYPES.length);
  assert.equal(TRIANGLES.cards.length, ARCHETYPES.length);
  for (let k = 0; k < ARCHETYPES.length; k++) {
    assert.ok(TRIANGLES.wood[k][0] > TRIANGLES.wood[k][1] && TRIANGLES.cards[k][0] > TRIANGLES.cards[k][1], 'the far level is the lighter one');
  }
  assert.deepEqual(Object.keys(TRIANGLES.cover).sort(), Object.keys(cover).sort());
  assert.deepEqual(Object.keys(DRAWN.range).sort(), Object.keys(cover).sort());
  const P = [0, 0, 0];
  for (const tier in TIERS) {
    for (const s of [0, 120, 352, 540, 700]) {
      course.toWorld(s, 0, P);
      const got = countDrawn(scatter, TIERS[tier], P[0], P[2]);
      const hand = countByHand(TIERS[tier], P[0], P[2]);
      assert.equal(got.triangles, hand.triangles, `${tier} at ${s} m`);
      assert.equal(got.trees, hand.drawn);
      assert.equal(got.triangles, got.wood + 2 * got.cards + got.coverTriangles);
      assert.equal(got.kinds.flat().reduce((a, b) => a + b, 0), got.trees);
      assert.equal(got.kinds.reduce((a, pair) => a + pair[0], 0), got.near);
    }
  }
});

test('trail scatter: the trees, the cover and the ground of a frame are inside the triangle budget of every tier', (t) => {
  // plan 10.2: the enforced total, the bike in the main pass, the bike in the shadow pass, and the row for features and props
  const plan = { desktop: [1050000, 467000, 305000, 24000], phone: [800000, 467000, 150000, 20000], low: [600000, 467000, 0, 12000] };
  // what the proof of concept drew as scenery, for the report only
  const measured = { desktop: 189000, phone: 138000, low: 83000 };
  const ground = [];
  const P = [0, 0, 0];
  for (const tier in TIERS) {
    const state = TIERS[tier];
    assert.equal(BUDGET[tier], plan[tier][0] - plan[tier][1] - plan[tier][2] - plan[tier][3], `${tier} budget`);
    let worst = 0;
    let where = 0;
    let frame = null;
    const most = { trees: 0, near: 0, kinds: ARCHETYPES.map(() => [0, 0]), cover: {} };
    for (let s = 0; s <= course.finish; s += 1) {
      course.toWorld(s, 0, P);
      const drawn = countDrawn(scatter, state, P[0], P[2]);
      const [first, last] = chunksKept(course, s, state.far);
      let floor = 0;
      for (let k = first; k <= last; k++) floor += ground[k] || (ground[k] = buildGroundChunk(course, k).index.length / 3);
      const total = drawn.triangles + floor;
      assert.ok(total <= BUDGET[tier], `${tier} at ${s} m: ${total} triangles for a budget of ${BUDGET[tier]}`);
      if (total > worst) {
        worst = total;
        where = s;
        frame = { ...drawn, floor };
      }
      most.trees = Math.max(most.trees, drawn.trees);
      most.near = Math.max(most.near, drawn.near);
      drawn.kinds.forEach((pair, k) => pair.forEach((count, level) => (most.kinds[k][level] = Math.max(most.kinds[k][level], count))));
      for (const kind in drawn.cover) most.cover[kind] = Math.max(most.cover[kind] || 0, drawn.cover[kind]);
    }
    // not a budget met by drawing nothing
    assert.ok(worst > 0.5 * BUDGET[tier], `${tier} draws ${worst} triangles at most`);
    t.diagnostic(`${tier}: worst frame at ${where} m draws ${worst} of ${BUDGET[tier]} triangles (${(100 * worst / BUDGET[tier]).toFixed(1)} percent): trees ${frame.treeTriangles}, cover ${frame.coverTriangles}, ground ${frame.floor}; the proof of concept drew ${measured[tier]} as scenery`);
    t.diagnostic(`${tier}: most instances in a refill: ${most.trees} trees, ${most.near} of them near; by archetype [near, far] ${ARCHETYPES.map((name, k) => `${name} ${most.kinds[k].join('/')}`).join(', ')}; cover ${Object.keys(most.cover).map((kind) => `${kind} ${most.cover[kind]}`).join(', ')}`);
  }
  // a second seed is no worse than the budget either
  const other = createCourse({ seed: 12 });
  const stand2 = buildScatter(other);
  const floor2 = [];
  for (const tier in TIERS) {
    let worst = 0;
    for (let s = 0; s <= other.finish; s += 2) {
      other.toWorld(s, 0, P);
      const [first, last] = chunksKept(other, s, TIERS[tier].far);
      let floor = 0;
      for (let k = first; k <= last; k++) floor += floor2[k] || (floor2[k] = buildGroundChunk(other, k).index.length / 3);
      worst = Math.max(worst, countDrawn(stand2, TIERS[tier], P[0], P[2]).triangles + floor);
    }
    assert.ok(worst <= BUDGET[tier], `seed 12, ${tier}: ${worst} triangles`);
    t.diagnostic(`seed 12, ${tier}: worst frame ${worst} of ${BUDGET[tier]} triangles`);
  }
});

// ------------------------------------------------------------- cover

test('trail scatter: ferns stay off the tread and low beside it, saplings start a metre from its edge', (t) => {
  const brookX = at(tables.X, BROOK.s);
  let lowEdge = 0;
  for (const o of records(cover.fern)) {
    course.fromWorld(cover.fern[o], cover.fern[o + 2], NEAR);
    const out = Math.abs(NEAR[1]) - halfWidth(NEAR[0]);
    assert.ok(out >= 0.25, `a fern ${out.toFixed(2)} m from the tread edge at ${NEAR[0].toFixed(1)} m`);
    assert.ok(cover.fern[o + 4] <= 0.6 + 1e-6, 'no fern over 0.6 m');
    if (out < 1) {
      lowEdge++;
      assert.ok(cover.fern[o + 4] <= 0.4 + 1e-6, `a fern of ${cover.fern[o + 4].toFixed(2)} m within 1 m of the tread edge`);
    }
    assert.ok(NEAR[0] < FIELD, 'a fern in the mown field');
    assert.ok([TINT.gold, TINT.rust, TINT.pale, TINT.green].includes(Math.floor(cover.fern[o + 6])));
  }
  assert.ok(lowEdge > 60, `${lowEdge} ferns stand at the tread edge`);
  const tints = TINTS.map(() => 0);
  for (const o of records(cover.sapling)) {
    const list = cover.sapling;
    course.fromWorld(list[o], list[o + 2], NEAR);
    const out = Math.abs(NEAR[1]) - halfWidth(NEAR[0]);
    assert.ok(out >= 1, `a sapling ${out.toFixed(2)} m from the tread edge at ${NEAR[0].toFixed(1)} m`);
    const tint = Math.floor(list[o + 6]);
    tints[tint]++;
    // hobblebush by the brook only; beech thickets in the hardwoods only
    if (tint === TINT.maroon) assert.ok(Math.abs(list[o] - brookX) < BROOK.width / 2 + 2, 'hobblebush away from the brook');
    if (tint === TINT.copper) assert.ok(['hardwood', 'ledge', 'birch', 'hemlock'].includes(zoneAt(NEAR[0])) && Math.abs(NEAR[0] - 0) > 100, 'a beech thicket in the sugarbush');
  }
  assert.ok(tints[TINT.copper] >= 60 && tints[TINT.yellow] >= 60 && tints[TINT.maroon] >= 8 && tints[TINT.pale] >= 3, `saplings by tint: ${tints}`);
  // single leaves lie on the tread and its shoulders, none on the planks or in the field
  const decks = FEATURES.filter((f) => f.kind === 'bridge');
  for (const o of records(cover.leafPile)) {
    course.fromWorld(cover.leafPile[o], cover.leafPile[o + 2], NEAR);
    assert.ok(Math.abs(NEAR[1]) <= halfWidth(NEAR[0]) + 0.5 + 1e-3);
    assert.ok(!decks.some((d) => NEAR[0] > d.s0 && NEAR[0] < d.s1), 'a leaf on the planks');
  }
  t.diagnostic(`${lowEdge} of ${cover.fern.length / RECORD} ferns within 1 m of the tread edge; saplings: ${TINTS.map((name, k) => (tints[k] ? `${name} ${tints[k]}` : '')).filter(Boolean).join(', ')}`);
});

test('trail scatter: boulders sit beside the tread in the rock places, and a fallen trunk lies every 50 m, never across the corridor', (t) => {
  const byPlace = {};
  for (const o of records(cover.boulder)) {
    course.fromWorld(cover.boulder[o], cover.boulder[o + 2], NEAR);
    const place = course.places.find((p) => NEAR[0] >= p.s0 && NEAR[0] < p.s1);
    byPlace[place ? place.id : 'pad'] = (byPlace[place ? place.id : 'pad'] || 0) + 1;
    assert.ok(Math.abs(NEAR[1]) - cover.boulder[o + 4] >= halfWidth(NEAR[0]) + 0.9, 'a boulder at the tread edge');
  }
  assert.ok(byPlace.rocks >= 15 && byPlace.ledge >= 15, `boulders by place: ${JSON.stringify(byPlace)}`);
  assert.ok(byPlace.rocks + byPlace.ledge > 0.6 * (cover.boulder.length / RECORD));
  assert.equal(ranges.boulders[1] - ranges.boulders[0], cover.boulder.length / RECORD);
  for (let k = 0; k < cover.boulder.length / RECORD; k++) {
    const o = (ranges.boulders[0] + k) * 3;
    assert.deepEqual([colliders[o], colliders[o + 1], colliders[o + 2]], [cover.boulder[k * RECORD], cover.boulder[k * RECORD + 2], cover.boulder[k * RECORD + 4]]);
  }
  // one fallen trunk to 50 m of trail in the woods
  const logs = cover.log.length / RECORD;
  const woods = FIELD - sMin;
  assert.ok(Math.abs(logs - woods / LOGS.every) <= 1.5, `${logs} fallen trunks on ${woods} m`);
  // every piece of every trunk is on one side of the trail, outside the corridor, and touches no standing trunk
  let piece = ranges.logs[0];
  for (const o of records(cover.log)) {
    const list = cover.log;
    const pieces = Math.ceil(list[o + 4] / LOGS.pitch) + 1;
    let side = 0;
    for (let j = 0; j < pieces; j++, piece++) {
      const x = colliders[piece * 3];
      const z = colliders[piece * 3 + 1];
      // on the axis of the record
      const along = (x - list[o]) * Math.cos(list[o + 3]) - (z - list[o + 2]) * Math.sin(list[o + 3]);
      const off = (x - list[o]) * Math.sin(list[o + 3]) + (z - list[o + 2]) * Math.cos(list[o + 3]);
      assert.ok(Math.abs(off) < 1e-3 && Math.abs(along) <= list[o + 4] / 2 + 1e-3, 'a piece off its trunk');
      course.fromWorld(x, z, NEAR);
      assert.ok(Math.abs(NEAR[1]) - list[o + 5] >= MASKS.corridor);
      if (side) assert.equal(Math.sign(NEAR[1]), side, `a fallen trunk across the trail at ${NEAR[0].toFixed(1)} m`);
      side = Math.sign(NEAR[1]);
      for (let i = 0; i < COUNT; i++) {
        if (Math.abs(trees[i * RECORD] - x) > 1) continue;
        assert.ok(Math.hypot(trees[i * RECORD] - x, trees[i * RECORD + 2] - z) - treeRadius[i] - list[o + 5] > 0, 'a fallen trunk through a standing one');
      }
    }
  }
  assert.equal(piece, ranges.logs[1]);
  t.diagnostic(`boulders by place: ${JSON.stringify(byPlace)}; ${logs} fallen trunks`);
});

// ------------------------------------------------------------- props

test('trail scatter: sap line posts are the maples of the sugarbush, and no lateral line crosses the corridor', (t) => {
  const posts = props.sapPosts;
  const count = posts.length / PROP;
  const first = course.places[0];
  assert.ok(count >= 80, `${count} posts`);
  const side = [];
  for (let p = 0; p < count; p++) {
    const i = posts[p * PROP + 4];
    assert.ok(treeKind[i] === 0 && treeSpecies[i] === SP.sugarMaple && (treeFlags[i] & FLAGS.sapPost) && !(treeFlags[i] & FLAGS.snag), 'a post is a live mature maple');
    assert.ok(treeS[i] >= first.s0 && treeS[i] <= first.s1 && Math.abs(treeD[i]) <= 25, `a post at ${treeS[i].toFixed(1)} m, ${treeD[i].toFixed(1)} m out`);
    side.push(Math.sign(treeD[i]));
  }
  // every maple that qualifies is a post
  let qualify = 0;
  for (let i = 0; i < COUNT; i++) {
    if (treeKind[i] === 0 && !(treeFlags[i] & FLAGS.snag) && treeS[i] >= first.s0 && treeS[i] <= first.s1 && Math.abs(treeD[i]) <= 25) qualify++;
    else assert.ok(!(treeFlags[i] & FLAGS.sapPost));
  }
  assert.equal(qualify, count);
  const lines = props.sapLines;
  assert.ok(lines instanceof Uint16Array && lines.length % 2 === 0);
  assert.ok(lines.length / 2 >= 80 && lines.length / 2 <= 200, `${lines.length / 2} lateral lines for the plan's 120 or so`);
  let longest = 0;
  for (let k = 0; k < lines.length; k += 2) {
    const [a, b] = [lines[k], lines[k + 1]];
    assert.ok(a < count && b < count && a !== b);
    assert.equal(side[a], side[b], 'a lateral line joins posts on one side of the trail');
    assert.ok(posts[b * PROP + 2] > posts[a * PROP + 2], 'sap runs downhill');
    longest = Math.max(longest, Math.hypot(posts[a * PROP] - posts[b * PROP], posts[a * PROP + 2] - posts[b * PROP + 2]));
    for (let u = 0; u <= 1; u += 0.05) {
      course.fromWorld(posts[a * PROP] + (posts[b * PROP] - posts[a * PROP]) * u, posts[a * PROP + 2] + (posts[b * PROP + 2] - posts[a * PROP + 2]) * u, NEAR);
      assert.ok(Math.abs(NEAR[1]) >= MASKS.corridor && Math.sign(NEAR[1]) === side[a], `a lateral line over the corridor at ${NEAR[0].toFixed(1)} m`);
    }
  }
  assert.ok(longest <= 14, `a line of ${longest.toFixed(1)} m`);
  // the one overhead crossing, at 46 m
  const cross = props.sapCrossing;
  assert.equal(cross.length, 2);
  assert.equal(side[cross[0]] * side[cross[1]], -1);
  for (const p of cross) assert.ok(Math.abs(treeS[posts[p * PROP + 4]] - 46) < 8, `the crossing post stands at ${treeS[posts[p * PROP + 4]].toFixed(1)} m`);
  t.diagnostic(`${count} posts, ${lines.length / 2} lateral lines, longest ${longest.toFixed(1)} m; the crossing spans ${Math.hypot(posts[cross[0] * PROP] - posts[cross[1] * PROP], posts[cross[0] * PROP + 2] - posts[cross[1] * PROP + 2]).toFixed(1)} m`);
});

test('trail scatter: the board hangs on the first maple, blazes come about every 80 m, and the walls are stones in two lines across the slope', (t) => {
  const board = props.board;
  assert.equal(board.length, PROP);
  const b = board[4];
  assert.ok(treeKind[b] === 0 && (treeFlags[b] & FLAGS.board) && Math.abs(treeS[b] - 2) < 3 && Math.abs(treeD[b]) < 3, `the board is at ${treeS[b].toFixed(1)} m, ${treeD[b].toFixed(1)} m out`);
  const blazes = props.blazes;
  const woods = FIELD;
  assert.ok(Math.abs(blazes.length / PROP - woods / 80) <= 1.5, `${blazes.length / PROP} blazes`);
  let before = -Infinity;
  for (let o = 0; o < blazes.length; o += PROP) {
    const i = blazes[o + 4];
    assert.ok((treeFlags[i] & FLAGS.blaze) && Math.abs(treeD[i]) <= 6 && treeRadius[i] >= 0.09, 'a blaze is on a trunk the rider passes');
    assert.ok(treeS[i] - before > 40, 'blazes are spread along the trail');
    before = treeS[i];
  }
  // walls: at the wall feature and at the edge of the field, 40 m to either side with a 2 m gap for the trail
  const stones = props.wallStones;
  assert.equal(stones.length % RECORD, 0);
  const lines = [FEATURES.find((f) => f.type === 'wall').s, woods];
  const tally = lines.map(() => [0, 0]);
  let nearest = Infinity;
  for (let o = 0; o < stones.length; o += RECORD) {
    assert.ok(stones[o + 4] >= WALL.stone[0] - 1e-6 && stones[o + 4] <= WALL.stone[1] + 1e-6, `a stone of ${stones[o + 4]} m`);
    assert.ok(stones[o + 6] >= 0 && stones[o + 6] <= 1);
    course.fromWorld(stones[o], stones[o + 2], NEAR);
    const k = Math.abs(NEAR[0] - lines[0]) < Math.abs(NEAR[0] - lines[1]) ? 0 : 1;
    const h = course.heading(lines[k]);
    const x0 = at(tables.X, lines[k]);
    const z0 = at(tables.Z, lines[k]);
    const along = (stones[o] - x0) * Math.sin(h) + (stones[o + 2] - z0) * Math.cos(h);
    const across = (stones[o] - x0) * Math.cos(h) - (stones[o + 2] - z0) * Math.sin(h);
    assert.ok(Math.abs(along) >= WALL.gap / 2 - 1e-3 && Math.abs(along) <= WALL.reach + 1e-3, `a stone ${along.toFixed(2)} m along the wall`);
    // no part of a stone is in the gap or in the corridor, whichever way the stone is turned
    const reach = stones[o + 4] * Math.SQRT1_2;
    assert.ok(Math.abs(along) - reach >= WALL.gap / 2 - 1e-3, `a stone of ${stones[o + 4].toFixed(2)} m centred ${along.toFixed(2)} m along the wall`);
    assert.ok(Math.abs(NEAR[1]) - reach >= MASKS.corridor, `a wall stone reaches to ${(Math.abs(NEAR[1]) - reach).toFixed(3)} m from the centre line`);
    nearest = Math.min(nearest, Math.abs(NEAR[1]) - reach);
    assert.ok(Math.abs(across) <= WALL.width / 2 + 1, `a stone ${across.toFixed(2)} m off the wall`);
    tally[k][along < 0 ? 0 : 1]++;
  }
  for (const pair of tally) for (const side of pair) assert.ok(side > 150, `stones by wall and side: ${tally}`);
  // other draws of the stones keep out of the corridor too
  for (const seed of [3, 9, 1234]) {
    const other = buildScatter(course, { seed }).props.wallStones;
    for (let o = 0; o < other.length; o += RECORD) {
      course.fromWorld(other[o], other[o + 2], NEAR);
      const clear = Math.abs(NEAR[1]) - other[o + 4] * Math.SQRT1_2;
      assert.ok(clear >= MASKS.corridor, `seed ${seed}: a wall stone reaches to ${clear.toFixed(3)} m from the centre line`);
      nearest = Math.min(nearest, clear);
    }
  }
  // no trunk in a wall
  for (let i = 0; i < COUNT; i++) {
    for (const s of lines) {
      const h = course.heading(s);
      const along = (trees[i * RECORD] - at(tables.X, s)) * Math.sin(h) + (trees[i * RECORD + 2] - at(tables.Z, s)) * Math.cos(h);
      const across = (trees[i * RECORD] - at(tables.X, s)) * Math.cos(h) - (trees[i * RECORD + 2] - at(tables.Z, s)) * Math.sin(h);
      assert.ok(Math.abs(along) > WALL.reach + 1 || Math.abs(across) - treeRadius[i] >= WALL.width / 2, `a trunk in the wall at ${s} m`);
    }
  }
  // the sugarhouse: 30 m uphill at 70 m
  course.fromWorld(props.sugarhouse[0], props.sugarhouse[2], NEAR);
  assert.ok(Math.abs(NEAR[0] - 70) < 0.5 && Math.abs(NEAR[1] + 30) < 0.5, `the sugarhouse is at ${NEAR[0].toFixed(1)} m, ${NEAR[1].toFixed(1)} m out`);
  t.diagnostic(`${stones.length / RECORD} wall stones, the nearest ${nearest.toFixed(3)} m from the centre line; ${blazes.length / PROP} blazes`);
});

// ------------------------------------------------------------- colliders

test('trail scatter: colliders cover every trunk, boulder and fallen trunk, and the grid finds each one once', (t) => {
  const total = colliders.length / 3;
  assert.deepEqual(ranges.trees, [0, COUNT]);
  assert.equal(ranges.boulders[0], COUNT);
  assert.equal(ranges.logs[0], ranges.boulders[1]);
  assert.equal(ranges.props[0], ranges.logs[1]);
  assert.equal(ranges.props[1], total);
  for (let i = 0; i < COUNT; i++) {
    const o = i * RECORD;
    // the circle holds the trunk at the ground and at head height
    const tip = Math.tan(trees[o + 5]);
    const off = Math.hypot(colliders[i * 3] - trees[o], colliders[i * 3 + 1] - trees[o + 2]);
    assert.ok(off <= tip + 1e-4, `collider ${i} is ${off.toFixed(3)} m from its trunk`);
    assert.ok(colliders[i * 3 + 2] >= treeRadius[i] + off - 1e-4 && colliders[i * 3 + 2] <= 0.8, `collider ${i} has radius ${colliders[i * 3 + 2]}`);
  }
  const { grid } = scatter;
  assert.equal(grid.cell, CELL);
  assert.equal(grid.start[grid.nx * grid.nz], total);
  assert.deepEqual(Array.from(grid.items).sort((a, b) => a - b), Array.from({ length: total }, (_, i) => i));
  // each collider is found once from its own place, and a wide query finds what a search of the whole list finds
  for (let i = 0; i < total; i += 7) {
    let hits = 0;
    eachCollider(scatter, colliders[i * 3], colliders[i * 3 + 1], 0.5, (X, Z, r, index) => {
      if (index === i) hits++;
      assert.ok(r > 0);
    });
    assert.equal(hits, 1, `collider ${i}`);
  }
  const P = [0, 0, 0];
  for (const s of [-30, 46, 255, 435, 540, 655]) {
    course.toWorld(s, 3, P);
    const found = new Set();
    eachCollider(scatter, P[0], P[2], 9, (X, Z, r, index) => {
      assert.ok(!found.has(index));
      found.add(index);
    });
    for (let i = 0; i < total; i++) {
      if (Math.hypot(colliders[i * 3] - P[0], colliders[i * 3 + 1] - P[2]) <= 9) assert.ok(found.has(i), `collider ${i} missed at ${s} m`);
    }
  }
  t.diagnostic(`${total} colliders in a grid of ${grid.nx} by ${grid.nz} cells of ${CELL} m`);
});

// ------------------------------------------------------------- determinism

test('trail scatter: the same seed gives the same arrays, and another seed another forest under the same rules', (t) => {
  const lists = (s) => [s.trees, s.treeKind, s.treeSpecies, s.treeFlags, s.treeRadius, ...Object.values(s.cover), ...Object.values(s.props), s.colliders, s.grid.start, s.grid.items];
  const again = buildScatter(course);
  const fresh = buildScatter(createCourse());
  const named = buildScatter(course, { seed: course.seed });
  for (const other of [again, fresh, named]) {
    const a = lists(scatter);
    const b = lists(other);
    assert.equal(a.length, b.length);
    a.forEach((list, k) => assert.ok(same(list, b[k]), `list ${k} differs`));
    assert.deepEqual(other.ranges, scatter.ranges);
    assert.deepEqual([other.grid.x0, other.grid.z0, other.grid.nx, other.grid.nz], [scatter.grid.x0, scatter.grid.z0, scatter.grid.nx, scatter.grid.nz]);
  }
  assert.equal(scatter.seed, course.seed);
  // another seed on the same course: other trees, same masks
  const other = buildScatter(course, { seed: 12 });
  assert.equal(other.seed, 12);
  assert.ok(!same(other.trees.subarray(0, 800), trees.subarray(0, 800)));
  assert.ok(Math.abs(other.trees.length - trees.length) < 0.08 * trees.length, `${other.trees.length / RECORD} trees for ${COUNT}`);
  for (let i = 0; i < other.trees.length / RECORD; i++) {
    const o = i * RECORD;
    course.fromWorld(other.trees[o], other.trees[o + 2], NEAR);
    assert.ok(Math.abs(NEAR[1]) - other.treeRadius[i] >= MASKS.corridor, 'seed 12: a stem in the corridor');
    assert.equal(other.trees[o + 1], Math.fround(course.groundY(other.trees[o], other.trees[o + 2])));
    for (const spot of spots) assert.ok(Math.hypot(other.trees[o] - spot[0], other.trees[o + 2] - spot[2]) - other.treeRadius[i] >= MASKS.cameraClear, 'seed 12: a trunk at a camera');
  }
  t.diagnostic(`seed 12 on the same course: ${other.trees.length / RECORD} trees`);
});

test('trail scatter: built in steps it is the same forest, with the progress rising and no step longer than a slice', (t) => {
  const lists = (s) => [s.trees, s.treeKind, s.treeSpecies, s.treeFlags, s.treeRadius, ...Object.values(s.cover), ...Object.values(s.props), s.colliders, s.grid.start, s.grid.items];
  const SLICE = 12; // ms, the longest the page may be held between two frames while the trail loads
  const longest = [];
  let stepped = null;
  let count = 0;
  for (let run = 0; run < 5; run++) {
    const steps = scatterSteps(course, { seed: course.seed });
    let last = 0;
    let worst = 0;
    count = 0;
    for (;;) {
      const from = performance.now();
      const step = steps.next();
      worst = Math.max(worst, performance.now() - from);
      if (step.done) {
        stepped = step.value;
        break;
      }
      count++;
      assert.ok(step.value >= last && step.value <= 1, `progress ${step.value} after ${last}`);
      last = step.value;
    }
    assert.ok(last > 0.9, `the last progress is ${last}`);
    longest.push(worst);
  }
  assert.ok(count > 200, `${count} steps`);
  const a = lists(scatter);
  const b = lists(stepped);
  assert.equal(a.length, b.length);
  a.forEach((list, k) => assert.ok(same(list, b[k]), `list ${k} differs`));
  assert.deepEqual(stepped.ranges, scatter.ranges);
  assert.equal(stepped.grid.widest, scatter.grid.widest);
  // the median of five builds: one pause of the machine in one of them is not the forest's doing
  longest.sort((p, q) => p - q);
  assert.ok(longest[2] < SLICE, `the longest step took ${longest[2].toFixed(1)} ms`);
  t.diagnostic(`${count} steps; the longest step of each of five builds: ${longest.map((ms) => ms.toFixed(1)).join(', ')} ms`);
});

// ------------------------------------------------------------- the meshes against the rule

test('trail scatter: no mesh of the forest holds more than the triangle rule counts for its record', async (t) => {
  // the modules that build the meshes import three.js by its bare name, which the page's import map points at the vendored build
  const vendor = new URL('../vendor/', import.meta.url).href;
  register(`data:text/javascript,${encodeURIComponent(`const V = ${JSON.stringify(vendor)}; export async function resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: V + s.slice(6), shortCircuit: true }; return n(s, c); }`)}`);
  const { broadleaf, conifer } = await import('../src/trail/trees.js');
  const { fernGeometry, saplingGeometry, boulderGeometry, logGeometry } = await import('../src/trail/cover.js');
  const triangles = (geometry) => (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
  const report = [];
  ARCHETYPES.forEach((kind, k) => {
    for (const level of [0, 1]) {
      const built = kind === 'conifer' ? conifer(level, scatter.seed) : broadleaf(kind, level, scatter.seed);
      assert.equal(triangles(built.wood), built.woodTriangles);
      assert.ok(built.woodTriangles <= TRIANGLES.wood[k][level], `${kind} level ${level}: ${built.woodTriangles} triangles of wood for ${TRIANGLES.wood[k][level]}`);
      // a card share is a draw range over the cards, so the mesh has exactly the cards the rule counts
      assert.equal(built.cardCount, TRIANGLES.cards[k][level], `${kind} level ${level}: cards`);
      assert.equal(triangles(built.cards), 2 * built.cardCount);
      for (const name of ['position', 'normal', 'uv', 'aCard', 'aShade']) assert.equal(built.cards.attributes[name].count, 4 * built.cardCount, `${kind} cards: ${name}`);
      assert.equal(built.wood.attributes.aOut.count, built.wood.attributes.position.count);
      report.push(`${kind} ${level}: ${built.woodTriangles} + ${2 * built.cardCount}`);
    }
  });
  const sapling = saplingGeometry(scatter.seed);
  const drawn = {
    fern: triangles(fernGeometry(scatter.seed)),
    sapling: triangles(sapling.stem) + triangles(sapling.cards),
    leafPile: 2,
    boulder: triangles(boulderGeometry(scatter.seed)),
    log: triangles(logGeometry(scatter.seed)),
  };
  for (const kind in TRIANGLES.cover) assert.ok(drawn[kind] > 0 && drawn[kind] <= TRIANGLES.cover[kind], `${kind}: ${drawn[kind]} triangles for ${TRIANGLES.cover[kind]}`);
  t.diagnostic(`triangles of wood + cards by archetype and level: ${report.join(', ')}; cover ${Object.keys(drawn).map((kind) => `${kind} ${drawn[kind]}`).join(', ')}`);
});

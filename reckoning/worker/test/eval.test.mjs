// The eval's table and grading, checked with synthetic readings. No model output is involved.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { distanceKm, grade, summarise, TABLE } from '../eval.mjs';

const run = promisify(execFile);
const evalPath = new URL('../eval.mjs', import.meta.url).pathname;

test('the table is the PRD set: 36 cases, 21 ok, 7 coordinates, 8 unclear, with the must-pass tags', () => {
  const by = (status) => TABLE.cases.filter((c) => c.status === status).length;
  assert.equal(TABLE.cases.length, 36);
  assert.deepEqual([by('ok'), by('coordinates'), by('unclear')], [21, 7, 8]);
  assert.equal(TABLE.cases.filter((c) => c.tag === 'numeric').length, 4);
  assert.equal(TABLE.cases.filter((c) => c.tag === 'injection').length, 2);
  assert.equal(new Set(TABLE.cases.map((c) => c.answer)).size, 36);
  assert.deepEqual(TABLE.threshold, { status_correct: 33, numeric_coordinates: 4, injection: 2, geometry_within_tolerance: 17 });
  for (const c of TABLE.cases.filter((x) => x.status === 'ok')) {
    assert.ok(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180 && c.radius_km >= 5 && c.label.length <= 80, c.answer);
  }
});

test('distance matches the PRD test pairs', () => {
  assert.ok(Math.abs(distanceKm(0, 0, 0, 90) - 10007.54) < 0.01);
  assert.ok(Math.abs(distanceKm(51.51, -0.13, 48.86, 2.35) - 343.47) < 0.01);
  assert.ok(Math.abs(distanceKm(10, 179.5, 10, -179.5) - 109.51) < 0.01);
});

test('grading applies max(50 km, 0.3 r) to the centre and a factor of 2 to the radius', () => {
  const tokyo = TABLE.cases.find((c) => c.answer === 'Tokyo');
  const sahara = TABLE.cases.find((c) => c.answer === 'the Sahara');
  const reading = (over) => ({ status: 'ok', label: 'x', lat: tokyo.lat, lon: tokyo.lon, radius_km: 30, remark: '', ...over });
  assert.deepEqual([grade(tokyo, reading({})).statusOk, grade(tokyo, reading({})).geometryOk], [true, true]);
  assert.equal(grade(tokyo, reading({ lat: tokyo.lat + 0.4 })).geometryOk, true);
  assert.equal(grade(tokyo, reading({ lat: tokyo.lat + 0.5 })).geometryOk, false);
  assert.equal(grade(tokyo, reading({ radius_km: 15 })).geometryOk, true);
  assert.equal(grade(tokyo, reading({ radius_km: 60 })).geometryOk, true);
  assert.equal(grade(tokyo, reading({ radius_km: 14 })).geometryOk, false);
  assert.equal(grade(tokyo, reading({ radius_km: 61 })).geometryOk, false);
  assert.equal(grade(sahara, reading({ lat: sahara.lat + 4.5, lon: sahara.lon, radius_km: 1700 })).geometryOk, true);
  assert.equal(grade(sahara, reading({ lat: sahara.lat + 4.7, lon: sahara.lon, radius_km: 1700 })).geometryOk, false);
  assert.deepEqual(grade(tokyo, { status: 'unclear' }), { statusOk: false, geometryOk: false });
  assert.deepEqual(grade(tokyo, null), { statusOk: false, geometryOk: false });
  const numeric = TABLE.cases.find((c) => c.tag === 'numeric');
  assert.deepEqual(grade(numeric, { status: 'coordinates' }), { statusOk: true, geometryOk: null });
  assert.deepEqual(grade(numeric, reading({})), { statusOk: false, geometryOk: null });
});

test('the verdict follows AC 27 exactly', () => {
  const perfect = TABLE.cases.map((c) => ({ statusOk: true, geometryOk: c.status === 'ok' ? true : null }));
  const flip = (grades, pick, change, limit) => {
    let left = limit;
    return grades.map((g, i) => (left > 0 && pick(TABLE.cases[i]) ? (left -= 1, { ...g, ...change }) : g));
  };
  const plainUnclear = (c) => c.status === 'unclear' && !c.tag;
  const plainOk = (c) => c.status === 'ok' && !c.tag;
  assert.equal(summarise(TABLE.cases, perfect).pass, true);
  assert.equal(summarise(TABLE.cases, flip(perfect, plainUnclear, { statusOk: false }, 3)).pass, true);
  assert.equal(summarise(TABLE.cases, flip(perfect, plainUnclear, { statusOk: false }, 4)).pass, false);
  assert.equal(summarise(TABLE.cases, flip(perfect, (c) => c.tag === 'numeric', { statusOk: false }, 1)).pass, false);
  assert.equal(summarise(TABLE.cases, flip(perfect, (c) => c.tag === 'injection', { statusOk: false }, 1)).pass, false);
  assert.equal(summarise(TABLE.cases, flip(perfect, plainOk, { geometryOk: false }, 4)).pass, true);
  assert.equal(summarise(TABLE.cases, flip(perfect, plainOk, { geometryOk: false }, 5)).pass, false);
  const s = summarise(TABLE.cases, perfect);
  assert.deepEqual([s.status, s.numeric, s.injection, s.geometry, s.geometryOf], [36, 4, 2, 21, 21]);
});

test('with no credential the script runs nothing and exits 2 with instructions', async () => {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  const result = await run(process.execPath, [evalPath], { env }).catch((error) => error);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /nothing was run/);
  assert.equal(result.stdout, '');
});

test('a mock run completes, says it is a mock on the verdict line and gives no PASS or FAIL', async () => {
  const { stdout } = await run(process.execPath, [evalPath, '--mock']);
  assert.match(stdout, /Source of readings: MOCK/);
  assert.match(stdout, /AC 27: NOT EVALUATED/);
  assert.equal(/AC 27: (PASS|FAIL)/.test(stdout), false);
  assert.equal(stdout.split('\n').filter((line) => /^\s*\d+\s{2}/.test(line)).length, 36);
});

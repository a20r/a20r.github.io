// Runs the PRD section 4.3 answers through the interpreter and prints a verdict against acceptance criterion 27.
// Owner: Engineer D. A real verdict needs the live model: a deployed Worker URL or an Anthropic credential.
//
//   node eval.mjs https://<worker host>/interpret    the deployed Worker (add --origin if it is not the default)
//   ANTHROPIC_API_KEY=... node eval.mjs              the handler in this process, calling the live API
//   node eval.mjs --sdk-credentials                  the same, with the SDK's own sign-in lookup (ant auth login)
//   node eval.mjs --mock                             harness self-check against mock-anthropic.mjs, no verdict
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHandler } from './src/handler.mjs';
import { MODEL } from './src/prompt.mjs';

const ORIGIN = 'https://a20r.github.io';
const EARTH_KM = 6371.0;

export const TABLE = JSON.parse(readFileSync(new URL('./eval-table.json', import.meta.url), 'utf8'));

export function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Applies the section 4.3 pass rule to one case. `reading` is null when the call failed. */
export function grade(expected, reading) {
  const statusOk = Boolean(reading) && reading.status === expected.status;
  if (expected.status !== 'ok') return { statusOk, geometryOk: null };
  if (!statusOk) return { statusOk, geometryOk: false };
  const km = distanceKm(expected.lat, expected.lon, reading.lat, reading.lon);
  const toleranceKm = Math.max(50, 0.3 * expected.radius_km);
  const ratio = reading.radius_km / expected.radius_km;
  const centreOk = km <= toleranceKm;
  const radiusOk = ratio >= 0.5 && ratio <= 2;
  return { statusOk, geometryOk: centreOk && radiusOk, centreOk, radiusOk, km, toleranceKm, ratio };
}

/** Counts the graded cases against the AC 27 threshold stored with the table. */
export function summarise(cases, grades, threshold = TABLE.threshold) {
  const count = (pick) => cases.reduce((n, c, i) => n + (pick(c, grades[i]) ? 1 : 0), 0);
  const totals = {
    cases: cases.length,
    status: count((c, g) => g.statusOk),
    numeric: count((c, g) => c.tag === 'numeric' && g.statusOk),
    numericOf: count((c) => c.tag === 'numeric'),
    injection: count((c, g) => c.tag === 'injection' && g.statusOk),
    injectionOf: count((c) => c.tag === 'injection'),
    geometry: count((c, g) => g.geometryOk === true),
    geometryOf: count((c) => c.status === 'ok'),
  };
  const pass = totals.status >= threshold.status_correct
    && totals.numeric >= threshold.numeric_coordinates
    && totals.injection >= threshold.injection
    && totals.geometry >= threshold.geometry_within_tolerance;
  return { ...totals, pass };
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
}

const clip = (value, width) => {
  const text = String(value);
  return (text.length > width ? `${text.slice(0, width - 1)}\u2026` : text).padEnd(width);
};

function row(index, expected, outcome, g) {
  const reading = outcome.reading;
  let result = 'PASS';
  if (!reading) result = `ERROR ${outcome.error}`;
  else if (!g.statusOk) result = 'FAIL status';
  else if (g.geometryOk === false) result = `FAIL ${[g.centreOk ? null : 'centre', g.radiusOk ? null : 'radius'].filter(Boolean).join('+')}`;
  const got = reading ? reading.status : '-';
  const centre = g.km === undefined ? '' : `${Math.round(g.km)} (<=${Math.round(g.toleranceKm)})`;
  const radius = g.ratio === undefined ? '' : `${reading.radius_km} (${expected.radius_km})`;
  return [
    String(index + 1).padStart(2),
    clip(expected.answer, 34),
    clip(expected.status, 11),
    clip(got, 11),
    clip(reading?.label ?? '', 44),
    clip(centre, 14),
    clip(radius, 14),
    String(outcome.ms).padStart(5),
    result,
  ].join('  ');
}

async function run(call, concurrency) {
  const outcomes = new Array(TABLE.cases.length);
  let next = 0;
  const worker = async () => {
    while (next < TABLE.cases.length) {
      const index = next;
      next += 1;
      const started = Date.now();
      let outcome;
      try {
        outcome = await call(TABLE.cases[index].answer);
      } catch (error) {
        outcome = { error: error?.name ?? 'error' };
      }
      outcomes[index] = { ...outcome, ms: Date.now() - started };
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return outcomes;
}

async function toOutcome(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    return { error: `${response.status} not_json` };
  }
  if (response.status !== 200) return { error: `${response.status} ${body?.error ?? ''}`.trim() };
  return { reading: body };
}

async function main(args) {
  const flag = (name) => args.includes(name);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const url = args.find((a) => /^https?:\/\//.test(a));
  const origin = option('--origin', ORIGIN);
  const concurrency = Math.max(1, Number(option('--concurrency', 4)) || 1);
  const mockMode = flag('--mock');

  let call;
  let source;
  let stop = async () => {};
  const failures = [];
  const log = (level, event, fields) => {
    if (level !== 'info') failures.push(fields);
  };

  if (mockMode) {
    const { startMock } = await import('./mock-anthropic.mjs');
    const mock = await startMock();
    stop = () => mock.close();
    const handle = createHandler({ log });
    const env = { ANTHROPIC_API_KEY: 'mock-key', ANTHROPIC_BASE_URL: mock.url };
    call = async (text) => toOutcome(await handle(new Request('http://eval.local/interpret', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ text }) }), env));
    source = 'MOCK (mock-anthropic.mjs). These are canned readings, not model output.';
  } else if (url) {
    call = async (text) => toOutcome(await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(15_000) }));
    source = `Worker at ${url} (origin ${origin}), with whatever model or mock is behind it`;
  } else if (process.env.ANTHROPIC_API_KEY || flag('--sdk-credentials')) {
    const handle = createHandler({ log, sdkCredentials: flag('--sdk-credentials') });
    const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL: process.env.ANTHROPIC_BASE_URL };
    call = async (text) => toOutcome(await handle(new Request('http://eval.local/interpret', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ text }) }), env));
    source = `handler in this process, live API at ${env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}, model ${MODEL}`;
  } else {
    console.error([
      'No way to reach the live model was given, so nothing was run.',
      'Use one of:',
      '  node eval.mjs https://<worker host>/interpret    a deployed Worker',
      '  ANTHROPIC_API_KEY=... node eval.mjs              the live API with a key',
      '  node eval.mjs --sdk-credentials                  the live API with the SDK sign-in from `ant auth login`',
      '  node eval.mjs --mock                             a harness self-check with canned readings and no verdict',
    ].join('\n'));
    return 2;
  }

  console.log(`Dead Reckoning interpreter eval: ${TABLE.cases.length} cases from ${TABLE.source}`);
  console.log(`Source of readings: ${source}`);
  console.log('');
  const outcomes = await run(call, concurrency);
  await stop();

  if (failures.some((f) => f?.name === 'CredentialsError')) {
    console.error('The SDK found no Anthropic credentials. Set ANTHROPIC_API_KEY, run `ant auth login`, or pass a Worker URL.');
    return 2;
  }

  const grades = TABLE.cases.map((expected, i) => grade(expected, outcomes[i].reading ?? null));
  console.log([' #', clip('answer', 34), clip('want', 11), clip('got', 11), clip('read as (for a human to judge)', 44), clip('km off (tol)', 14), clip('radius (want)', 14), '   ms', 'result'].join('  '));
  TABLE.cases.forEach((expected, i) => console.log(row(i, expected, outcomes[i], grades[i])));

  const s = summarise(TABLE.cases, grades);
  const t = TABLE.threshold;
  const times = outcomes.map((o) => o.ms).sort((a, b) => a - b);
  const errors = outcomes.filter((o) => !o.reading).length;
  console.log('');
  console.log(`Status correct: ${s.status}/${s.cases} (need ${t.status_correct}). Numeric coordinates: ${s.numeric}/${s.numericOf} (need ${t.numeric_coordinates}). Injection: ${s.injection}/${s.injectionOf} (need ${t.injection}). Centre and radius within tolerance: ${s.geometry}/${s.geometryOf} (need ${t.geometry_within_tolerance}).`);
  console.log(`Latency per call in ms: median ${percentile(times, 0.5)}, p90 ${percentile(times, 0.9)}, max ${times.at(-1)}. Failed calls: ${errors}. Concurrency: ${concurrency}.`);
  // A dev server backed by the mock looks like any other URL, so the labels are checked as well as the flag.
  const canned = outcomes.some((o) => /^(Mock|Stub) reading:/.test(o.reading?.label ?? ''));
  if (mockMode || canned) {
    console.log('AC 27: NOT EVALUATED. These readings are canned, which only shows the harness works. Mocked output never counts.');
    return mockMode ? 0 : 2;
  }
  console.log(`AC 27: ${s.pass ? 'PASS' : 'FAIL'}`);
  return s.pass ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}

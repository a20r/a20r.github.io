// The server-side guarantees on the model's output, as a pure function.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS, normaliseReading } from '../src/handler.mjs';

const ok = (over = {}) => ({ status: 'ok', label: 'Tokyo, Japan', lat: 35.68, lon: 139.69, radius_km: 30, remark: 'Brief.', ...over });
const BLANK = { label: '', lat: 0, lon: 0, radius_km: 0, remark: '' };

test('a clean reading passes through unchanged', () => {
  assert.deepEqual(normaliseReading(ok()), ok());
  assert.deepEqual(Object.keys(normaliseReading(ok())), ['status', 'label', 'lat', 'lon', 'radius_km', 'remark']);
});

test('status is matched without case and anything outside the enum is rejected', () => {
  assert.equal(normaliseReading(ok({ status: 'Ok' })).status, 'ok');
  assert.equal(normaliseReading({ status: ' Coordinates ' }).status, 'coordinates');
  for (const status of ['maybe', '', null, undefined, 1, ['ok']]) assert.equal(normaliseReading(ok({ status })), null);
});

test('non-ok statuses blank every other field, whatever the model sent', () => {
  for (const status of ['unclear', 'coordinates']) {
    assert.deepEqual(normaliseReading({ status, label: 'x', lat: 'bad', lon: 999, radius_km: -1, remark: 'y' }), { status, ...BLANK });
    assert.deepEqual(normaliseReading({ status }), { status, ...BLANK });
  }
});

test('latitude must be finite and within the poles', () => {
  assert.equal(normaliseReading(ok({ lat: 90 })).lat, 90);
  assert.equal(normaliseReading(ok({ lat: -90 })).lat, -90);
  for (const lat of [90.01, -91, 123.4, NaN, Infinity, '35', null, undefined]) assert.equal(normaliseReading(ok({ lat })), null, String(lat));
});

test('longitude is kept in range and wrapped when outside it', () => {
  const cases = [[180, 180], [-180, -180], [0, 0], [190, -170], [-190, 170], [540, -180], [360, 0], [-359.5, 0.5], [725, 5]];
  for (const [lon, want] of cases) assert.equal(normaliseReading(ok({ lon })).lon, want, String(lon));
  for (const lon of [NaN, -Infinity, '139', null]) assert.equal(normaliseReading(ok({ lon })), null, String(lon));
});

test('the radius is rounded and clamped to the range the game scores', () => {
  const cases = [[30, 30], [0, 5], [-40, 5], [4.9, 5], [5000, 5000], [5001, 5000], [1e9, 5000], [149.6, 150]];
  for (const [radius, want] of cases) assert.equal(normaliseReading(ok({ radius_km: radius })).radius_km, want, String(radius));
  for (const radius of [NaN, Infinity, '30', null, undefined]) assert.equal(normaliseReading(ok({ radius_km: radius })), null, String(radius));
});

test('coordinates are rounded to four decimals and never negative zero', () => {
  const reading = normaliseReading(ok({ lat: -0.00001, lon: 2.294481 }));
  assert.equal(Object.is(reading.lat, 0), true);
  assert.equal(reading.lon, 2.2945);
});

test('the label is cleaned, loses its full stop, is cut to 80 and must not be empty', () => {
  assert.equal(normaliseReading(ok({ label: '  Sahara\u0000 Desert\n in  Niger. ' })).label, 'Sahara Desert in Niger');
  assert.equal(normaliseReading(ok({ label: 'x'.repeat(81) })).label.length, LIMITS.maxLabelLength);
  // A cut never leaves half of a surrogate pair behind.
  const astral = normaliseReading(ok({ label: `${'x'.repeat(79)}\u{1F30D}tail` })).label;
  assert.equal(astral, 'x'.repeat(79));
  for (const label of ['', '   ', '...', '\u0007', 5, null, undefined]) assert.equal(normaliseReading(ok({ label })), null, String(label));
});

test('markup in the label or remark is passed through as plain text for the page to render with textContent', () => {
  const reading = normaliseReading(ok({ label: '<img src=x onerror=alert(1)>', remark: '<b>bold</b>' }));
  assert.equal(reading.label, '<img src=x onerror=alert(1)>');
  assert.equal(reading.remark, '<b>bold</b>');
});

test('the remark is cleaned, loses em dashes and is dropped when over 120 characters', () => {
  assert.equal(normaliseReading(ok({ remark: ' A wide \u2014 very wide \u2014 answer.\n' })).remark, 'A wide, very wide, answer.');
  assert.equal(normaliseReading(ok({ remark: 'r'.repeat(120) })).remark.length, 120);
  assert.equal(normaliseReading(ok({ remark: 'r'.repeat(121) })).remark, '');
  for (const remark of [null, undefined, 7, {}]) assert.equal(normaliseReading(ok({ remark })).remark, '');
});

test('anything that is not a plain object is rejected', () => {
  for (const raw of [null, undefined, 'ok', 5, [], [ok()]]) assert.equal(normaliseReading(raw), null);
});

// Wire contract tests from ARCH.md section 5. Engineer D keeps these passing and adds the model-path tests.
// The assertions are the tech lead's. The only change is that the handler now needs a key and an API to call,
// so every request gets an env that points the SDK at the local mock.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHandler } from '../src/handler.mjs';
import { startMock } from '../mock-anthropic.mjs';

const handleQuietly = createHandler({ log: () => {} });
const ENV = { ANTHROPIC_API_KEY: 'mock-key' };
let mock;
before(async () => {
  mock = await startMock();
  ENV.ANTHROPIC_BASE_URL = mock.url;
});
after(() => mock.close());
const handle = (request, env = {}) => handleQuietly(request, { ...ENV, ...env });

const ORIGIN = 'https://a20r.github.io';
const post = (body, headers = {}) =>
  handle(new Request('https://worker.example/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

test('a valid request returns a reading with exactly the six contract fields', async () => {
  const res = await post({ text: 'Tokyo' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const reading = await res.json();
  assert.deepEqual(Object.keys(reading).sort(), ['label', 'lat', 'lon', 'radius_km', 'remark', 'status']);
  assert.ok(['ok', 'unclear', 'coordinates'].includes(reading.status));
});

test('the preflight is answered for an allowed origin', async () => {
  const res = await handle(new Request('https://worker.example/interpret', { method: 'OPTIONS', headers: { origin: ORIGIN } }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(res.headers.get('access-control-allow-methods'), /POST/);
  assert.match(res.headers.get('access-control-allow-headers'), /content-type/i);
});

test('other origins and missing origins are refused without CORS headers', async () => {
  for (const origin of ['https://evil.example', undefined]) {
    const res = await post({ text: 'Tokyo' }, { origin });
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'origin_not_allowed' });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  }
});

test('localhost is allowed only when ALLOW_LOCALHOST is 1', async () => {
  const request = () => new Request('https://worker.example/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:8773' },
    body: JSON.stringify({ text: 'Tokyo' }),
  });
  assert.equal((await handle(request(), { ALLOW_LOCALHOST: '1' })).status, 200);
  assert.equal((await handle(request(), {})).status, 403);
});

test('malformed bodies are bad requests', async () => {
  for (const body of ['not json', {}, { text: 5 }, { text: '   ' }, { text: 'Tokyo', lat: 35.68 }, ['Tokyo']]) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: 'bad_request' });
  }
});

test('long text and large bodies are too large', async () => {
  assert.equal((await post({ text: 'a'.repeat(201) })).status, 413);
  assert.equal((await post({ text: 'a'.repeat(5000) })).status, 413);
  assert.equal((await post({ text: 'a'.repeat(200) })).status, 200);
});

test('other paths and methods are refused', async () => {
  const get = await handle(new Request('https://worker.example/interpret', { headers: { origin: ORIGIN } }));
  assert.equal(get.status, 405);
  const other = await handle(new Request('https://worker.example/', { method: 'POST', headers: { origin: ORIGIN } }));
  assert.equal(other.status, 404);
});

// The origin allowlist and the CORS headers of ARCH.md section 5.1, on success, on errors and on the preflight.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHandler } from '../src/handler.mjs';
import { startMock } from '../mock-anthropic.mjs';

const handle = createHandler({ maxRetries: 0, log: () => {} });
const URL_OK = 'https://worker.example/interpret';
let mock;
let env;
before(async () => {
  mock = await startMock();
  env = { ANTHROPIC_API_KEY: 'mock-key', ANTHROPIC_BASE_URL: mock.url };
});
after(() => mock.close());

const post = (origin, extraEnv = {}, url = URL_OK) => handle(new Request(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
  body: JSON.stringify({ text: 'Tokyo' }),
}), { ...env, ...extraEnv });

test('the default allowlist is the GitHub Pages origin and nothing else', async () => {
  const res = await post('https://a20r.github.io');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://a20r.github.io');
  assert.equal(res.headers.get('vary'), 'Origin');
  for (const origin of ['https://a20r.github.io.evil.example', 'http://a20r.github.io', 'https://A20R.github.io:8443', 'null', 'https://evil.example']) {
    const refused = await post(origin);
    assert.equal(refused.status, 403, origin);
    assert.deepEqual(await refused.json(), { error: 'origin_not_allowed' });
    assert.equal(refused.headers.get('access-control-allow-origin'), null);
  }
});

test('a request with no Origin header is refused and the API is not called', async () => {
  const before = mock.requests.length;
  const res = await post(undefined);
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.equal(mock.requests.length, before);
});

test('ALLOWED_ORIGINS is a comma list that replaces the default', async () => {
  const extra = { ALLOWED_ORIGINS: ' https://game.example , https://a20r.github.io ' };
  const res = await post('https://game.example', extra);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://game.example');
  assert.equal((await post('https://a20r.github.io', extra)).status, 200);
  assert.equal((await post('https://a20r.github.io', { ALLOWED_ORIGINS: 'https://game.example' })).status, 403);
});

test('the allow-origin header is never a wildcard, even if the list holds one', async () => {
  const res = await post('https://evil.example', { ALLOWED_ORIGINS: '*' });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('localhost origins need ALLOW_LOCALHOST to be exactly "1"', async () => {
  for (const origin of ['http://localhost:8774', 'http://127.0.0.1:8773', 'http://localhost']) {
    assert.equal((await post(origin, { ALLOW_LOCALHOST: '1' })).status, 200, origin);
    assert.equal((await post(origin, { ALLOW_LOCALHOST: '0' })).status, 403, origin);
    assert.equal((await post(origin, { ALLOW_LOCALHOST: 'true' })).status, 403, origin);
    assert.equal((await post(origin)).status, 403, origin);
  }
  for (const origin of ['https://localhost:8774', 'http://localhost.evil.example', 'http://localhost:8774.evil.example', 'http://[::1]:8774']) {
    assert.equal((await post(origin, { ALLOW_LOCALHOST: '1' })).status, 403, origin);
  }
});

test('the preflight answers 204 with the contract headers and no body', async () => {
  const res = await handle(new Request(URL_OK, {
    method: 'OPTIONS',
    headers: { origin: 'https://a20r.github.io', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  }), {});
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://a20r.github.io');
  assert.equal(res.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(res.headers.get('access-control-allow-headers'), 'content-type');
  assert.equal(res.headers.get('access-control-max-age'), '86400');
  assert.equal(res.headers.get('vary'), 'Origin');
  assert.equal(await res.text(), '');
});

test('a preflight from a disallowed or missing origin is refused without CORS headers', async () => {
  for (const origin of ['https://evil.example', undefined]) {
    const res = await handle(new Request(URL_OK, { method: 'OPTIONS', headers: origin ? { origin } : {} }), {});
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('access-control-allow-methods'), null);
  }
});

test('error responses to an allowed origin still carry the CORS header so the page can read them', async () => {
  const origin = 'https://a20r.github.io';
  const cases = [
    [new Request(URL_OK, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{' }), {}, 400],
    [new Request(URL_OK, { method: 'GET', headers: { origin } }), {}, 405],
    [new Request(URL_OK, { method: 'PUT', headers: { origin }, body: '{}' }), {}, 405],
    [new Request('https://worker.example/other', { method: 'POST', headers: { origin }, body: '{}' }), {}, 404],
    [new Request(URL_OK, { method: 'POST', headers: { origin }, body: JSON.stringify({ text: 'Tokyo' }) }), {}, 503],
  ];
  for (const [request, extraEnv, status] of cases) {
    const res = await handle(request, extraEnv);
    assert.equal(res.status, status);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-type'), /^application\/json/);
  }
});

test('an unknown path is 404 whatever the origin, and only /interpret exactly is served', async () => {
  for (const path of ['/', '/interpret/', '/interpret/x', '/v1/messages', '/Interpret']) {
    const res = await post('https://evil.example', {}, `https://worker.example${path}`);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  }
  assert.equal((await post('https://a20r.github.io', {}, 'https://worker.example/interpret?x=1')).status, 200);
});

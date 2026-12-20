// The Node front used for local development serves the same handler over real HTTP.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startDevServer } from '../dev-server.mjs';
import { startMock } from '../mock-anthropic.mjs';

let mock;
let server;
let url;
before(async () => {
  mock = await startMock();
  server = await startDevServer({ port: 0, env: { ANTHROPIC_API_KEY: 'mock-key', ANTHROPIC_BASE_URL: mock.url, ALLOW_LOCALHOST: '1' } });
  url = `http://127.0.0.1:${server.port}/interpret`;
});
after(async () => {
  await server.close();
  await mock.close();
});

test('a page on localhost gets a preflight and a reading over HTTP', async () => {
  const origin = 'http://localhost:8774';
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  const res = await fetch(url, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Mongolia' }) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), origin);
  assert.equal((await res.json()).label, 'Mock reading: Mongolia');
});

test('failures triggered from the answer text arrive as contract errors', async () => {
  const origin = 'http://localhost:8774';
  const post = (text) => fetch(url, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const refused = await post('mock:refusal');
  assert.equal(refused.status, 502);
  assert.deepEqual(await refused.json(), { error: 'upstream_error' });
  assert.equal((await post('mock:429')).status, 429);
  assert.equal((await fetch(url, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"text":"x"}' })).status, 403);
});

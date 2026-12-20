// The mock is test equipment, so its own behaviour is pinned down here.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { extractAnswer, mockReading, startMock } from '../mock-anthropic.mjs';
import { buildRequest } from '../src/prompt.mjs';

let mock;
before(async () => {
  mock = await startMock();
});
after(() => mock.close());

const call = (body, headers = {}) => fetch(`${mock.url}/v1/messages`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-api-key': 'mock-key', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', ...headers },
  body: JSON.stringify(body),
});
const wire = (text) => {
  const { betas, ...body } = buildRequest(text);
  return body;
};

test('mock readings are deterministic and say that they are mock readings', () => {
  assert.deepEqual(mockReading('Tokyo'), mockReading('tokyo, probably'));
  assert.match(mockReading('Tokyo').label, /^Mock reading: /);
  assert.match(mockReading('qwerty asdf').label, /^Mock reading: /);
  assert.deepEqual(mockReading('qwerty asdf'), mockReading('qwerty asdf'));
  assert.equal(mockReading('42N 123W').status, 'coordinates');
  assert.equal(mockReading('somewhere').status, 'unclear');
  assert.equal(mockReading('M\u00fcnchen').label, 'Mock reading: Munich, Germany');
});

test('the success envelope has the Messages API shape with the JSON in a text block after a thinking block', async () => {
  const res = await call(wire('Paris'));
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('request-id'));
  const message = await res.json();
  assert.equal(message.type, 'message');
  assert.equal(message.role, 'assistant');
  assert.equal(message.stop_reason, 'end_turn');
  assert.deepEqual(message.content.map((b) => b.type), ['thinking', 'text']);
  assert.equal(JSON.parse(message.content[1].text).label, 'Mock reading: Paris, France');
  assert.equal(extractAnswer(wire('a "quoted" answer')), 'a "quoted" answer');
});

test('error behaviours use the API error envelope and status', async () => {
  for (const [behaviour, status, type] of [['401', 401, 'authentication_error'], ['429', 429, 'rate_limit_error'], ['500', 500, 'api_error'], ['529', 529, 'overloaded_error']]) {
    mock.set(behaviour);
    const res = await call(wire('Paris'));
    assert.equal(res.status, status);
    const body = await res.json();
    assert.equal(body.type, 'error');
    assert.equal(body.error.type, type);
  }
  mock.set('auto');
});

test('a mock:<name> answer triggers that behaviour for one call in auto mode', async () => {
  assert.equal((await call(wire('mock:500'))).status, 500);
  assert.equal((await (await call(wire('mock:refusal'))).json()).stop_reason, 'refusal');
  assert.equal((await (await call(wire('mock:max_tokens'))).json()).stop_reason, 'max_tokens');
  assert.equal((await call(wire('Paris'))).status, 200);
});

test('requests the real API would reject are rejected here too', async () => {
  assert.equal((await call(wire('Paris'), { 'x-api-key': 'bad-key' })).status, 401);
  assert.equal((await call(wire('Paris'), { 'anthropic-beta': '' })).status, 400);
  assert.equal((await call({ ...wire('Paris'), temperature: 0.2 })).status, 400);
  assert.equal((await call({ ...wire('Paris'), max_tokens: undefined })).status, 400);
  assert.equal((await fetch(`${mock.url}/v1/complete`, { method: 'POST', body: '{}' })).status, 404);
});

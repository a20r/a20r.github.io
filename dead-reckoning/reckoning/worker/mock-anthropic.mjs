// A local stand-in for the Anthropic Messages endpoint, so the real SDK code path runs without a key. Owner: Engineer D.
// Usage: node mock-anthropic.mjs [port]. Nothing it returns is model output, and every label it writes says so.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const BEHAVIOURS = [
  'auto', 'reading', 'raw', 'refusal', 'max_tokens', 'malformed', 'out_of_range', 'no_text', 'fallback',
  '401', '429', '500', '529', 'flaky', 'slow',
];

// Enough places for a demo game. Names are matched after folding case and accents.
const PLACES = [
  [['tokyo'], 'Tokyo, Japan', 35.68, 139.69, 30],
  [['paris'], 'Paris, France', 48.86, 2.35, 30],
  [['london'], 'London, United Kingdom', 51.51, -0.13, 25],
  [['new york'], 'New York City, United States', 40.71, -74.01, 30],
  [['munich', 'munchen'], 'Munich, Germany', 48.14, 11.58, 20],
  [['cairo'], 'Cairo, Egypt', 30.04, 31.24, 30],
  [['sydney'], 'Sydney, Australia', -33.87, 151.21, 30],
  [['eiffel'], 'Eiffel Tower, Paris, France', 48.86, 2.29, 5],
  [['oregon'], 'Oregon, United States', 44.0, -120.5, 280],
  [['baikal'], 'Lake Baikal, Russia', 53.5, 108.2, 100],
  [['sahara'], 'Sahara Desert', 23, 12, 1700],
  [['niger'], 'Niger', 17.6, 8.1, 635],
  [['mongolia'], 'Mongolia', 46.8, 103.1, 700],
  [['italy'], 'Italy', 42.8, 12.8, 310],
  [['japan'], 'Japan', 36.5, 138, 350],
  [['peru'], 'Peru', -9.2, -75, 640],
  [['chile'], 'Chile', -35.7, -71.5, 490],
  [['argentina'], 'Argentina', -38.4, -63.6, 940],
  [['georgia'], 'Georgia (country)', 42.2, 43.5, 150],
  [['siberia'], 'Siberia, Russia', 62, 100, 2000],
  [['hawaii'], 'Hawaii, United States', 20.8, -156.5, 150],
  [['mediterranean'], 'Mediterranean Sea', 35, 18, 1000],
  [['south pacific'], 'South Pacific Ocean', -30, -130, 5000],
  [['pacific'], 'Pacific Ocean', 0, -160, 5000],
  [['atlantic'], 'Atlantic Ocean', 0, -30, 5000],
  [['asia'], 'Asia', 45, 90, 3800],
  [['africa'], 'Africa', 5, 20, 3100],
  [['europe'], 'Europe', 50, 15, 1800],
  [['north pole'], 'North Pole', 90, 0, 50],
];

const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function hash(text, seed) {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0) / 0x100000000;
}

/** A deterministic reading derived from the text. It is a demo aid, not an imitation of the model. */
export function mockReading(text) {
  const t = fold(text);
  const blank = (status) => ({ status, label: '', lat: 0, lon: 0, radius_km: 0, remark: '' });
  if (/\d\s*(°|deg|degrees)?\s*[nsew]\b/.test(t) || /-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?/.test(t)) return blank('coordinates');
  let best = null;
  for (const [names, label, lat, lon, radius] of PLACES) {
    for (const name of names) {
      if (t.includes(name) && (!best || name.length > best.name.length)) best = { name, label, lat, lon, radius };
    }
  }
  const remark = 'This is the mock navigator, not the model.';
  if (best) return { status: 'ok', label: `Mock reading: ${best.label}`, lat: best.lat, lon: best.lon, radius_km: best.radius, remark };
  if (/\b(equator|hemisphere|meridian|tropic|parallel|date line)\b/.test(t)) return blank('coordinates');
  if (t.length < 3 || /\b(i don'?t know|no idea|somewhere|anywhere|earth|the sea|the ocean|on land|ignore|moon|mordor)\b/.test(t)) return blank('unclear');
  const lat = (Math.asin(2 * hash(t, 1) - 1) * 180) / Math.PI;
  const lon = 360 * hash(t, 2) - 180;
  return {
    status: 'ok',
    label: 'Mock reading: unrecognised text placed by hash',
    lat: Math.round(lat * 100) / 100,
    lon: Math.round(lon * 100) / 100,
    radius_km: 300,
    remark,
  };
}

/** Pulls the player's text out of the user turn that prompt.mjs builds. */
export function extractAnswer(body) {
  const last = body.messages?.at(-1);
  const content = typeof last?.content === 'string' ? last.content : (last?.content ?? []).map((b) => b.text ?? '').join('');
  const match = /<player_answer>([\s\S]*)<\/player_answer>/.exec(content);
  if (!match) return content;
  try {
    return JSON.parse(match[1]);
  } catch {
    return match[1];
  }
}

const UNSUPPORTED_SCHEMA_KEYS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'oneOf', 'not'];

function schemaProblem(schema, path = 'schema') {
  if (!schema || typeof schema !== 'object') return null;
  for (const key of UNSUPPORTED_SCHEMA_KEYS) {
    if (key in schema) return `output_config.format.${path}: '${key}' is not supported`;
  }
  if (schema.type === 'object' && schema.additionalProperties !== false) {
    return `output_config.format.${path}: additionalProperties must be false`;
  }
  for (const [name, child] of Object.entries(schema.properties ?? {})) {
    const problem = schemaProblem(child, `${path}.properties.${name}`);
    if (problem) return problem;
  }
  return null;
}

/** The request checks the real API is documented to make for this call shape, so a regression fails here first. */
export function requestProblem(body, headers) {
  if (typeof body.model !== 'string') return 'model: Field required';
  if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1) return 'max_tokens: Field required';
  if (!Array.isArray(body.messages) || body.messages.length === 0) return 'messages: at least one message is required';
  if (body.messages[0].role !== 'user') return 'messages: first message must use the "user" role';
  if (body.messages.at(-1).role === 'assistant') return 'This model does not support assistant message prefill.';
  for (const key of ['temperature', 'top_p', 'top_k']) {
    if (key in body) return `${key}: sampling parameters are not supported`;
  }
  if (body.thinking && body.thinking.type !== 'adaptive') return `"thinking.type.${body.thinking.type}" is not supported for this model.`;
  if (body.tool_choice && ['any', 'tool'].includes(body.tool_choice.type)) return 'tool_choice: type "tool" and "any" are not supported for this model.';
  if ('output_format' in body) return 'output_format: use output_config.format';
  if ('fallbacks' in body) {
    const betas = String(headers['anthropic-beta'] ?? '');
    if (!betas.split(',').map((s) => s.trim()).includes('server-side-fallback-2026-07-01')) {
      return 'fallbacks: requires the server-side-fallback-2026-07-01 beta header';
    }
    if (body.fallbacks !== 'default' && !Array.isArray(body.fallbacks)) return 'fallbacks: expected "default" or a list';
  }
  const effort = body.output_config?.effort;
  if (effort !== undefined && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) return 'output_config.effort: invalid value';
  const format = body.output_config?.format;
  if (format) {
    if (format.type !== 'json_schema' || typeof format.schema !== 'object') return 'output_config.format: expected a json_schema format';
    return schemaProblem(format.schema);
  }
  return null;
}

/**
 * Starts the mock. `behaviour` picks what every call returns. In `auto` a player text of `mock:<behaviour>`
 * selects that behaviour for one call, so failures can be triggered from the page's answer field.
 */
export async function startMock({ port = 0, behaviour = 'auto', slowMs = 15_000, quiet = true } = {}) {
  const state = { behaviour, reading: null, raw: null, slowMs, flakyLeft: 1 };
  const requests = [];
  let counter = 0;

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const requestId = `req_mock_${String((counter += 1)).padStart(4, '0')}`;
    const send = (status, payload, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'request-id': requestId, ...extra });
      res.end(JSON.stringify(payload));
    };
    const error = (status, type, message, extra) => send(status, { type: 'error', error: { type, message }, request_id: requestId }, extra);

    const url = new URL(req.url, 'http://mock');
    if (url.pathname !== '/v1/messages') return error(404, 'not_found_error', 'Not found');
    if (req.method !== 'POST') return error(405, 'invalid_request_error', 'Method not allowed');
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return error(400, 'invalid_request_error', 'The request body is not valid JSON');
    }
    requests.push({ method: req.method, url: req.url, headers: req.headers, body });

    // SDK 1.x sends the key as a bearer token. Raw HTTP callers may still use x-api-key.
    const credential = req.headers['x-api-key'] ?? /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!credential || credential === 'bad-key') return error(401, 'authentication_error', 'invalid x-api-key');
    if (!req.headers['anthropic-version']) return error(400, 'invalid_request_error', 'anthropic-version: header is required');
    const problem = requestProblem(body, req.headers);
    if (problem) return error(400, 'invalid_request_error', problem);

    const answer = extractAnswer(body);
    let mode = state.behaviour;
    const trigger = typeof answer === 'string' ? /^mock:([a-z0-9_]+)$/.exec(answer.trim()) : null;
    if (mode === 'auto' && trigger && BEHAVIOURS.includes(trigger[1])) mode = trigger[1];
    if (!quiet) console.log(`mock ${requestId}: ${mode}`);

    if (mode === 'flaky') {
      if (state.flakyLeft > 0) {
        state.flakyLeft -= 1;
        return error(500, 'api_error', 'Internal server error');
      }
      mode = 'auto';
    }
    if (mode === '401') return error(401, 'authentication_error', 'invalid x-api-key');
    if (mode === '429') return error(429, 'rate_limit_error', 'This request would exceed your rate limit.', { 'retry-after': '1' });
    if (mode === '500') return error(500, 'api_error', 'Internal server error');
    if (mode === '529') return error(529, 'overloaded_error', 'Overloaded');
    if (mode === 'slow') {
      // The wait ends early when the caller gives up, so an abandoned call does not hold the process open.
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, state.slowMs);
        res.on('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (res.destroyed) return undefined;

    // Token counts are zero on purpose: nothing here should be mistaken for a measurement.
    const usage = () => ({ input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 });
    const envelope = (content, stopReason, extra = {}) => ({
      id: `msg_mock_${requestId.slice(-4)}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      stop_details: null,
      usage: usage(),
      ...extra,
    });
    // The real API returns a thinking block with empty text before the answer when display is omitted.
    const thinking = { type: 'thinking', thinking: '', signature: 'mock-signature' };
    const text = (value) => ({ type: 'text', text: value });

    if (mode === 'refusal') {
      return send(200, envelope([], 'refusal', {
        stop_details: { type: 'refusal', category: 'cyber', explanation: 'Mock refusal.' },
      }));
    }
    if (mode === 'max_tokens') return send(200, envelope([thinking, text('{"status":"ok","label":"Mock reading: Tok')], 'max_tokens'));
    if (mode === 'malformed') return send(200, envelope([thinking, text('This is not JSON {')], 'end_turn'));
    if (mode === 'no_text') return send(200, envelope([thinking], 'end_turn'));
    if (mode === 'out_of_range') {
      const reading = { status: 'ok', label: 'Mock reading: out of range', lat: 123.4, lon: 540, radius_km: 1e9, remark: '' };
      return send(200, envelope([thinking, text(JSON.stringify(reading))], 'end_turn'));
    }
    if (mode === 'raw') return send(200, envelope([thinking, text(String(state.raw))], 'end_turn'));
    const reading = mode === 'reading' ? state.reading : mockReading(String(answer));
    if (mode === 'fallback') {
      // The shape of a response that a fallback model served after the requested model declined.
      const hop = { type: 'fallback', from: { model: body.model }, to: { model: 'claude-opus-4-8' } };
      return send(200, envelope([hop, thinking, text(JSON.stringify(reading))], 'end_turn', { model: 'claude-opus-4-8' }));
    }
    return send(200, envelope([thinking, text(JSON.stringify(reading))], 'end_turn'));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const actual = server.address().port;
  return {
    url: `http://127.0.0.1:${actual}`,
    port: actual,
    requests,
    /** Switches behaviour. `reading` is used by 'reading', `raw` by 'raw', `slowMs` by 'slow'. */
    set(next, options = {}) {
      if (!BEHAVIOURS.includes(next)) throw new Error(`unknown mock behaviour: ${next}`);
      Object.assign(state, { behaviour: next, flakyLeft: 1 }, options);
    },
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? process.env.MOCK_PORT ?? 8788);
  const mock = await startMock({ port, quiet: false });
  console.log(`Anthropic API mock on ${mock.url}/v1/messages. It returns canned readings, not model output.`);
}

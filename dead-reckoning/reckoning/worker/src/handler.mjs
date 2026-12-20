// The request handler, shared by the Cloudflare Worker entry, the local dev server, the eval and the tests. Owner: Engineer D.
// It implements the wire contract of ARCH.md section 5.1 and never receives anything about the round except the player's text.
import Anthropic from '@anthropic-ai/sdk';
import { buildRequest } from './prompt.mjs';

export const LIMITS = {
  maxTextLength: 200,
  maxBodyBytes: 2048,
  maxLabelLength: 80,
  maxRemarkLength: 120,
  minRadiusKm: 5,
  maxRadiusKm: 5000,
};

// The page gives up at 12 s, so the Worker answers by 10 s whatever the SDK's retries are doing.
export const UPSTREAM = { deadlineMs: 10_000, maxRetries: 2 };

const DEFAULT_ORIGINS = 'https://a20r.github.io';
const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const STATUSES = ['ok', 'unclear', 'coordinates'];
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes(origin)) return origin;
  if (env.ALLOW_LOCALHOST === '1' && LOCALHOST.test(origin)) return origin;
  return null;
}

function json(status, body, origin, extra = {}) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'Origin', ...extra };
  if (origin) headers['access-control-allow-origin'] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

/** One JSON line per event. Callers pass codes and counts only, never the player's text or the key. */
function consoleLog(level, event, fields = {}) {
  console[level](JSON.stringify({ event, ...fields }));
}

/** Reads at most `max` bytes so an oversized upload is refused without being buffered. */
async function readBody(request, max) {
  if (Number(request.headers.get('content-length')) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function cleanText(value) {
  // A lone surrogate (half an emoji left by a cut) is not valid Unicode, and the API would refuse the whole request.
  return value.toWellFormed().replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
}

/** Cuts to a UTF-16 length without splitting a surrogate pair. */
function truncate(value, max) {
  let out = '';
  for (const ch of value) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim();
}

/**
 * Turns the model's JSON into a reading the wire contract guarantees, or null when it cannot be trusted.
 * The schema cannot enforce ranges or lengths, so they are enforced here.
 */
export function normaliseReading(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // Structured outputs can change the capitalisation of an enum value, so compare without case.
  const status = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
  if (!STATUSES.includes(status)) return null;
  if (status !== 'ok') return { status, label: '', lat: 0, lon: 0, radius_km: 0, remark: '' };

  const { lat, lon, radius_km: radius } = raw;
  if (![lat, lon, radius].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  // A latitude past a pole is a broken reading, and clamping it would invent a position.
  if (lat < -90 || lat > 90) return null;
  if (typeof raw.label !== 'string') return null;
  const label = truncate(cleanText(raw.label).replace(/[.\s]+$/, ''), LIMITS.maxLabelLength);
  if (!label) return null;

  // Longitude wraps, so 190 east is a valid way to say 170 west.
  const wrapped = lon < -180 || lon > 180 ? ((((lon + 180) % 360) + 360) % 360) - 180 : lon;
  let remark = typeof raw.remark === 'string' ? cleanText(raw.remark).replace(/\s*\u2014\s*/g, ', ') : '';
  if (remark.length > LIMITS.maxRemarkLength) remark = '';

  return {
    status,
    label,
    lat: Math.round(lat * 1e4) / 1e4 + 0,
    lon: Math.round(wrapped * 1e4) / 1e4 + 0,
    radius_km: Math.min(LIMITS.maxRadiusKm, Math.max(LIMITS.minRadiusKm, Math.round(radius))),
    remark,
  };
}

/**
 * Builds a handler. The options exist for tests (deadline, retries, log capture) and for the eval, which may set
 * sdkCredentials to let the SDK find a local sign-in when no key is given. The Worker always uses the defaults.
 */
export function createHandler({ deadlineMs = UPSTREAM.deadlineMs, maxRetries = UPSTREAM.maxRetries, log = consoleLog, sdkCredentials = false } = {}) {
  let cached = null;

  function clientFor(env) {
    const apiKey = env.ANTHROPIC_API_KEY || undefined;
    // The base URL is always explicit so an ambient ANTHROPIC_BASE_URL in the process cannot redirect the key.
    const baseURL = env.ANTHROPIC_BASE_URL || DEFAULT_BASE_URL;
    if (!cached || cached.apiKey !== apiKey || cached.baseURL !== baseURL) {
      cached = { apiKey, baseURL, client: new Anthropic({ apiKey, baseURL, maxRetries, timeout: deadlineMs }) };
    }
    return cached.client;
  }

  /** Optional Cloudflare rate limiting bindings. Without them (local runs, tests) nothing is limited. */
  async function overLimit(request, env) {
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const checks = [[env.RATE_LIMIT_CLIENT, `ip:${ip}`], [env.RATE_LIMIT_GLOBAL, 'all']];
    for (const [binding, key] of checks) {
      if (!binding) continue;
      try {
        if (!(await binding.limit({ key })).success) return true;
      } catch {
        // A limiter fault should not take the game down, so the request goes through.
        log('warn', 'rate_limiter_failed');
      }
    }
    return false;
  }

  /** Calls the model. Returns {reading} or {status, error} in the contract's terms. */
  async function interpret(text, env) {
    const started = Date.now();
    const fail = (status, error, fields = {}) => {
      log('warn', 'interpret_failed', { error, ms: Date.now() - started, chars: text.length, ...fields });
      return { status, error };
    };

    let message;
    try {
      message = await clientFor(env).beta.messages.create(buildRequest(text), {
        signal: AbortSignal.timeout(deadlineMs),
      });
    } catch (error) {
      if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionTimeoutError) {
        return fail(504, 'upstream_timeout');
      }
      if (error instanceof Anthropic.RateLimitError) {
        return fail(429, 'rate_limited', { upstream: 429, request_id: error.requestID });
      }
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        return fail(502, 'upstream_error', { upstream: error.status, reason: 'key_rejected', request_id: error.requestID });
      }
      if (error instanceof Anthropic.APIConnectionError) {
        return fail(502, 'upstream_error', { reason: 'connection' });
      }
      if (error instanceof Anthropic.APIError) {
        return fail(502, 'upstream_error', { upstream: error.status, type: error.type, request_id: error.requestID });
      }
      // An SDK error raised before any request was sent, such as finding no credentials at all.
      if (error instanceof Anthropic.AnthropicError) return fail(502, 'upstream_error', { reason: 'sdk', name: error.name });
      return fail(502, 'upstream_error', { reason: 'unexpected', name: error?.name });
    }

    // Only a response that ended normally is guaranteed to match the schema.
    if (message.stop_reason !== 'end_turn') {
      return fail(502, 'upstream_error', {
        stop_reason: message.stop_reason,
        category: message.stop_details?.category ?? null,
        request_id: message._request_id,
      });
    }
    // Thinking and fallback blocks can come before the answer, so the text block is found by type.
    const block = Array.isArray(message.content) ? message.content.filter((b) => b.type === 'text').at(-1) : null;
    let raw = null;
    try {
      raw = JSON.parse(block?.text ?? '');
    } catch {
      return fail(502, 'upstream_error', { reason: 'not_json', request_id: message._request_id });
    }
    const reading = normaliseReading(raw);
    if (!reading) return fail(502, 'upstream_error', { reason: 'invalid_reading', request_id: message._request_id });

    log('info', 'reading', {
      status: reading.status,
      ms: Date.now() - started,
      chars: text.length,
      model: message.model,
      input_tokens: message.usage?.input_tokens,
      cache_read_input_tokens: message.usage?.cache_read_input_tokens,
      output_tokens: message.usage?.output_tokens,
    });
    return { reading };
  }

  return async function handle(request, env = {}) {
    const url = new URL(request.url);
    const origin = allowedOrigin(request.headers.get('origin'), env);
    if (url.pathname !== '/interpret') return json(404, { error: 'not_found' }, origin);
    if (!origin) return json(403, { error: 'origin_not_allowed' }, null);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
          vary: 'Origin',
        },
      });
    }
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, origin, { allow: 'POST, OPTIONS' });

    let raw;
    try {
      raw = await readBody(request, LIMITS.maxBodyBytes);
    } catch {
      return json(400, { error: 'bad_request' }, origin);
    }
    if (raw === null) return json(413, { error: 'too_large' }, origin);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: 'bad_request' }, origin);
    }
    // The body is exactly {"text": string}, so the page cannot send anything about the target by accident.
    const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
    if (keys.length !== 1 || keys[0] !== 'text' || typeof body.text !== 'string') return json(400, { error: 'bad_request' }, origin);
    const text = cleanText(body.text);
    if (!text) return json(400, { error: 'bad_request' }, origin);
    if (text.length > LIMITS.maxTextLength) return json(413, { error: 'too_large' }, origin);

    if (!env.ANTHROPIC_API_KEY && !sdkCredentials) {
      log('error', 'not_configured');
      return json(503, { error: 'not_configured' }, origin);
    }
    if (await overLimit(request, env)) {
      log('warn', 'rate_limited_locally');
      return json(429, { error: 'rate_limited' }, origin);
    }

    const result = await interpret(text, env);
    if (result.reading) return json(200, result.reading, origin);
    return json(result.status, { error: result.error }, origin);
  };
}

export const handle = createHandler();

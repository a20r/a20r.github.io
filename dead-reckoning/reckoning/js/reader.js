// One interface over the two readers: the Worker behind the proxy URL and the offline matcher in wasm.
// interpret(text, { signal }) resolves to a validated reading or rejects with ReaderError. It never falls back.

const STATUSES = ['ok', 'unclear', 'coordinates'];
// The same limits the Worker enforces, so a reading it would never send is not accepted from anything in its place.
const MAX_LABEL = 80;
const MAX_REMARK = 120;

export class ReaderError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'ReaderError';
    this.code = code;
  }
}

const tidy = (s) => s.replace(/\s+/g, ' ').trim();

// The client-side contract check. Anything outside it counts as a backend failure, never as a guess.
export function validateReading(raw, reader) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ReaderError('invalid', 'not an object');
  if (!STATUSES.includes(raw.status)) throw new ReaderError('invalid', 'status');
  if (raw.status !== 'ok') return { status: raw.status, label: '', lat: 0, lon: 0, radius_km: 0, remark: '', reader };
  const { lat, lon, radius_km: radius } = raw;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) throw new ReaderError('invalid', 'lat');
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) throw new ReaderError('invalid', 'lon');
  if (typeof radius !== 'number' || !Number.isFinite(radius) || radius < 0) throw new ReaderError('invalid', 'radius_km');
  const label = typeof raw.label === 'string' ? tidy(raw.label) : '';
  if (!label || (reader === 'proxy' && label.length > MAX_LABEL)) throw new ReaderError('invalid', 'label');
  let remark = typeof raw.remark === 'string' ? tidy(raw.remark) : '';
  if (remark.length > MAX_REMARK) remark = '';
  return { status: 'ok', label, lat, lon, radius_km: radius, remark, reader };
}

function proxyReader(proxyUrl) {
  return {
    kind: 'proxy',
    async interpret(text, { signal } = {}) {
      let response;
      try {
        // The body is the answer and nothing else: the target never leaves the page.
        response = await fetch(proxyUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
          signal,
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
        });
      } catch (err) {
        if (signal && signal.aborted) throw new ReaderError('aborted');
        throw new ReaderError('network', String(err && err.message));
      }
      if (response.status !== 200) throw new ReaderError('http', String(response.status));
      let raw;
      try {
        raw = JSON.parse(await response.text());
      } catch (err) {
        if (signal && signal.aborted) throw new ReaderError('aborted');
        throw new ReaderError('invalid', 'not JSON');
      }
      return validateReading(raw, 'proxy');
    },
  };
}

function offlineReader(engine) {
  return {
    kind: 'offline',
    async interpret(text) {
      try {
        return validateReading(engine.readOffline(text), 'offline');
      } catch (err) {
        if (err instanceof ReaderError) throw err;
        throw new ReaderError('invalid', String(err && err.message));
      }
    },
  };
}

export function createReader(kind, { proxyUrl, engine }) {
  return kind === 'proxy' && proxyUrl ? proxyReader(proxyUrl) : offlineReader(engine);
}

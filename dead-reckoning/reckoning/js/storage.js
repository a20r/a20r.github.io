// Persistence in one localStorage key. Every access is guarded, so the game plays when storage is blocked.

const KEY = 'reckoning.v2';
const MODES = ['landfall', 'ports', 'open'];

function blank() {
  return { settings: { mode: 'landfall' }, best: {}, daily: null };
}

// Keeps only fields of the expected type, so a damaged or hand-edited value cannot break the page.
function sanitise(raw) {
  const data = blank();
  if (!raw || typeof raw !== 'object') return data;
  if (raw.settings && MODES.includes(raw.settings.mode)) data.settings.mode = raw.settings.mode;
  if (raw.best && typeof raw.best === 'object') {
    for (const mode of MODES) {
      const v = raw.best[mode];
      if (Number.isFinite(v) && v > 0 && v <= 25000) data.best[mode] = Math.round(v);
    }
  }
  const d = raw.daily;
  if (d && typeof d === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.total) && Array.isArray(d.rounds) && d.rounds.length === 5) {
    const ok = d.rounds.every((r) => r && typeof r === 'object'
      && typeof r.answer === 'string' && typeof r.label === 'string'
      && [r.target_lat, r.target_lon, r.guess_lat, r.guess_lon, r.radius_km, r.km, r.points].every(Number.isFinite));
    if (ok) data.daily = { date: d.date, total: d.total, rounds: d.rounds.map((r) => ({ ...r })) };
  }
  return data;
}

export function createStorage() {
  let data = blank();
  try {
    const text = window.localStorage.getItem(KEY);
    if (text) data = sanitise(JSON.parse(text));
  } catch {
    // Blocked or damaged storage: carry on in memory.
  }
  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      // The session still has the value in memory.
    }
  }
  return {
    mode: () => data.settings.mode,
    setMode(mode) {
      if (!MODES.includes(mode) || mode === data.settings.mode) return;
      data.settings.mode = mode;
      save();
    },
    best: (mode) => data.best[mode] ?? null,
    // Returns true when the total beats the stored best for the mode.
    offerBest(mode, total) {
      if (!(total > (data.best[mode] ?? 0))) return false;
      data.best[mode] = total;
      save();
      return true;
    },
    daily: (date) => (data.daily && data.daily.date === date ? data.daily : null),
    setDaily(record) {
      data.daily = record;
      save();
    },
  };
}

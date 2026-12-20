// The wasm boundary. Loads the engine and the map data, and hands plain objects to the rest of the shell.

// Loaded on demand so that a missing or damaged build shows the map data message instead of a dead page.
const enginePath = '../pkg/reckoning_engine.js';

export class StartupError extends Error {
  constructor(kind, cause) {
    super(`${kind}: ${cause && cause.message ? cause.message : cause}`);
    this.kind = kind;
  }
}

// Copies a wasm object into a plain one and releases the wasm side at once.
function plain(obj) {
  const json = obj.toJSON();
  obj.free();
  return json;
}

function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}

async function fetchWorld() {
  // Resolved against this module, so the page works from any nested path.
  const response = await fetch(new URL('../data/world.bin', import.meta.url));
  if (!response.ok) throw new Error(`world.bin: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function loadEngine(canvas) {
  // Checked first so a browser without WebGL2 gets its own message before any download.
  if (!hasWebGL2()) throw new StartupError('webgl', 'no WebGL2 context');
  let wasm;
  let world;
  let globe;
  try {
    const [module, bytes] = await Promise.all([import(enginePath), fetchWorld()]);
    await module.default();
    wasm = module;
    world = new wasm.World(bytes);
    globe = new wasm.Globe(canvas, world);
  } catch (err) {
    throw new StartupError('data', err);
  }
  const { Game, Mode, ReadingStatus, read_offline, points_for, distance_km, format_coords, daily_seed, rank_for } = wasm;
  const MODE = { landfall: Mode.Landfall, ports: Mode.Ports, open: Mode.OpenWater };
  const STATUS = { [ReadingStatus.Ok]: 'ok', [ReadingStatus.Unclear]: 'unclear', [ReadingStatus.Coordinates]: 'coordinates' };

  function createGame(seed, mode) {
    const game = new Game(world, seed >>> 0, MODE[mode]);
    return {
      seed: seed >>> 0,
      mode,
      rounds: game.rounds(),
      total: () => game.total(),
      target: (round) => plain(game.target(round)),
      score: (round, lat, lon, radiusKm) => plain(game.score(round, lat, lon, radiusKm)),
      free: () => game.free(),
    };
  }

  return {
    globe,
    createGame,
    readOffline(text) {
      const r = plain(read_offline(world, text));
      return { ...r, status: STATUS[r.status] };
    },
    camera: () => plain(globe.camera()),
    pointsFor: (kmValue, radiusKm) => points_for(kmValue, radiusKm),
    distanceKm: (lat1, lon1, lat2, lon2) => distance_km(lat1, lon1, lat2, lon2),
    formatCoords: (lat, lon) => format_coords(lat, lon),
    dailySeed: (y, m, d) => daily_seed(y, m, d) >>> 0,
    rankFor: (total) => rank_for(total),
  };
}

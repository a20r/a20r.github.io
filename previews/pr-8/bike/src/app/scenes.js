// Owner: W3. Placeholder: the studio scene object and a manager that switches scenes with none of the saving, veil or history of the real one.

// The studio as a scene: every hook leaves the app as it is today.
function createStudioScene(ctx) {
  return {
    name: 'studio',
    modes: null,
    terrain: ctx.studioTerrain,
    prepare: async () => {},
    enter: async () => {},
    exit() {},
    spawn: null,
    beforeStep() {},
    pose: (state) => state,
    camera: () => false,
    present() {},
    groundHeight: (x, z) => ctx.studioTerrain.height(x, z),
    groundRef: () => 0,
    quality: null,
    sink: null,
  };
}

// ctx: { app, sim, ground, studioTerrain, stage, rig, bike, parts, overlays, interaction, keyboard, quality, space, settings, emit, applyTheme, fit }
export function createScenes(ctx) {
  const studio = createStudioScene(ctx);
  const ready = new Map([['studio', studio]]);
  const loaders = new Map();
  const listeners = new Map();
  let current = studio;
  let busy = false;
  let studioMode = null;

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }

  function emit(event, data) {
    const set = listeners.get(event);
    if (set) for (const fn of [...set]) fn(data);
  }

  // loader(ctx) gives the scene or a promise of it; it runs once, on the first go(name).
  function register(name, loader) {
    loaders.set(name, loader);
  }

  // Resolves with the scene once it is current. events: 'start', 'progress', 'scene', 'error'.
  async function go(name, options = {}) {
    if (busy) throw new Error('scenes: a switch is already under way');
    if (name === current.name) return current;
    if (!ready.has(name) && !loaders.has(name)) throw new Error(`scenes: no scene named ${name}`);
    busy = true;
    const from = current;
    emit('start', { name, from: from.name });
    try {
      let next = ready.get(name);
      if (!next) {
        // everything that can fail on a first entry happens before the current scene is touched
        next = await loaders.get(name)(ctx);
        await next.prepare((value) => emit('progress', { name, value }));
        ready.set(name, next);
      }
      if (from === studio) studioMode = ctx.sim.mode;
      from.exit();
      ctx.ground.use(next.terrain);
      current = next;
      await next.enter(options);
      // a scene without spawn is the studio, where the app's own reset places the bike
      if (!next.spawn) ctx.app.reset({ x: 0, mode: studioMode });
      emit('scene', { name, from: from.name });
      if (ctx.emit) ctx.emit('scene', { name, from: from.name });
      return next;
    } catch (error) {
      emit('error', { name, error });
      throw error;
    } finally {
      busy = false;
    }
  }

  return {
    get current() { return current; },
    get busy() { return busy; },
    register, go, on,
  };
}

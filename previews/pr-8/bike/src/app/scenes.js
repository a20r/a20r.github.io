// Owner: W3. The scene manager: the studio as a scene, lazy loading of the others, the switch with everything of the studio saved and put back, and the address.

const NUMBERS = ['at', 'freeze', 'cruise'];
const SWITCHES = ['auto', 'assist', 'ui', 'debug', 'rider', 'fiona'];
const NAMES = ['cam', 'tier'];
// parameters that mean nothing in the studio and leave the address with the scene; debug stays, the studio reads it too
const LEAVE = ['scene', 'at', 'freeze', 'cruise', 'auto', 'assist', 'ui', 'cam', 'tier', 'rider', 'fiona'];
// the controls a scene's rider writes; the suspension and tyre settings stay as the user left them
const RIDER_CONTROLS = ['riderMass', 'brakeFront', 'brakeRear', 'crankTorque', 'steerTarget'];
const SETTINGS = ['tool', 'timeScale', 'showRider', 'paused'];

// The scene an address asks for and its options: ?scene=trail&at=250&cam=orbit gives { name: 'trail', options: { at: 250, cam: 'orbit' } }.
export function readAddress(search) {
  const query = new URLSearchParams(search || '');
  const options = {};
  for (const key of NUMBERS) {
    const v = parseFloat(query.get(key));
    if (v - v === 0) options[key] = v;
  }
  for (const key of SWITCHES) if (query.has(key)) options[key] = query.get(key) !== '0';
  for (const key of NAMES) if (query.get(key)) options[key] = query.get(key);
  return { name: query.get('scene') || 'studio', options };
}

function saveLight(light) {
  const s = light.shadow;
  const c = s && s.camera;
  return {
    light,
    color: light.color.clone(),
    ground: light.groundColor ? light.groundColor.clone() : null,
    intensity: light.intensity,
    position: light.position.clone(),
    target: light.target ? light.target.position.clone() : null,
    visible: light.visible,
    castShadow: light.castShadow,
    shadow: s ? {
      size: s.mapSize.clone(), bias: s.bias, normalBias: s.normalBias, radius: s.radius, blurSamples: s.blurSamples, intensity: s.intensity,
      box: [c.left, c.right, c.top, c.bottom, c.near, c.far], projection: c.projectionMatrix.clone(), inverse: c.projectionMatrixInverse.clone(),
    } : null,
  };
}

function restoreLight(kept, size) {
  const { light, shadow } = kept;
  light.color.copy(kept.color);
  if (kept.ground) light.groundColor.copy(kept.ground);
  light.intensity = kept.intensity;
  light.position.copy(kept.position);
  if (kept.target) light.target.position.copy(kept.target);
  light.visible = kept.visible;
  light.castShadow = kept.castShadow;
  if (!shadow) return;
  const s = light.shadow;
  const c = s.camera;
  // the size of a map that is in use belongs to the quality ladder, which did not run while the studio was away
  const side = light.castShadow && size ? size : shadow.size.x;
  if (s.mapSize.x !== side || s.mapSize.y !== side) {
    s.mapSize.set(side, side);
    if (s.map) {
      s.map.dispose();
      s.map = null;
    }
  }
  s.bias = shadow.bias;
  s.normalBias = shadow.normalBias;
  s.radius = shadow.radius;
  s.blurSamples = shadow.blurSamples;
  s.intensity = shadow.intensity;
  [c.left, c.right, c.top, c.bottom, c.near, c.far] = shadow.box;
  // the matrices as they were, not worked out again from the box: the studio may never have applied its box
  c.projectionMatrix.copy(shadow.projection);
  c.projectionMatrixInverse.copy(shadow.inverse);
}

// Everything of the studio another scene may change, as it stands now.
function saveStudio(ctx) {
  const { stage, sim, settings, rig, bike, terrainView } = ctx;
  const { renderer, scene, camera } = stage;
  const kept = { controls: {}, settings: {} };
  for (const key of RIDER_CONTROLS) kept.controls[key] = sim.controls[key];
  for (const key of SETTINGS) kept.settings[key] = settings[key];
  kept.background = scene.background;
  kept.backgroundColor = scene.background && scene.background.isColor ? scene.background.clone() : null;
  kept.fog = scene.fog;
  kept.fogValues = scene.fog ? { color: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far, density: scene.fog.density } : null;
  kept.environment = scene.environment;
  kept.sceneValues = {
    environmentIntensity: scene.environmentIntensity, backgroundIntensity: scene.backgroundIntensity, backgroundBlurriness: scene.backgroundBlurriness,
    environmentRotation: scene.environmentRotation.clone(), backgroundRotation: scene.backgroundRotation.clone(),
  };
  if (renderer) kept.renderer = { toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, shadows: renderer.shadowMap.enabled, shadowType: renderer.shadowMap.type };
  kept.camera = { near: camera.near, far: camera.far, fov: camera.fov, zoom: camera.zoom };
  kept.lights = [stage.hemi, stage.sun, stage.fill].filter(Boolean).map(saveLight);
  if (rig) kept.view = rig.save();
  kept.root = { matrix: bike.root.matrix.clone(), auto: bike.root.matrixAutoUpdate, visible: bike.root.visible };
  // what a part of the model remembers of the riding so far, such as how far the fork's travel ring was pushed
  kept.latches = [];
  bike.root.traverse((o) => {
    const latch = o.userData.latch;
    // a copy made through JSON keeps the name without the functions
    if (latch && typeof latch.get === 'function' && typeof latch.set === 'function') kept.latches.push([latch, latch.get()]);
  });
  kept.ground = terrainView ? terrainView.mesh.visible : true;
  return kept;
}

function restoreStudio(ctx, kept) {
  const { app, stage, sim, rig, bike, terrainView, quality } = ctx;
  const { renderer, scene, camera } = stage;
  Object.assign(sim.controls, kept.controls);
  // through the app, so the interface hears of every setting that changes back
  for (const key of SETTINGS) if (app.set) app.set(key, kept.settings[key]);
  scene.background = kept.background;
  if (kept.backgroundColor) scene.background.copy(kept.backgroundColor);
  scene.fog = kept.fog;
  if (kept.fogValues) {
    scene.fog.color.copy(kept.fogValues.color);
    if (kept.fogValues.near !== undefined) scene.fog.near = kept.fogValues.near;
    if (kept.fogValues.far !== undefined) scene.fog.far = kept.fogValues.far;
    if (kept.fogValues.density !== undefined) scene.fog.density = kept.fogValues.density;
  }
  scene.environment = kept.environment;
  const v = kept.sceneValues;
  scene.environmentIntensity = v.environmentIntensity;
  scene.backgroundIntensity = v.backgroundIntensity;
  scene.backgroundBlurriness = v.backgroundBlurriness;
  scene.environmentRotation.copy(v.environmentRotation);
  scene.backgroundRotation.copy(v.backgroundRotation);
  if (renderer) {
    renderer.toneMapping = kept.renderer.toneMapping;
    renderer.toneMappingExposure = kept.renderer.exposure;
    renderer.shadowMap.enabled = kept.renderer.shadows;
    renderer.shadowMap.type = kept.renderer.shadowType;
    if (quality) renderer.setPixelRatio(quality.ratio);
  }
  for (const light of kept.lights) restoreLight(light, quality ? quality.shadow : 0);
  Object.assign(camera, kept.camera);
  camera.updateProjectionMatrix();
  if (rig) {
    rig.limits();
    rig.restore(kept.view);
  }
  bike.root.matrix.copy(kept.root.matrix);
  bike.root.matrixAutoUpdate = kept.root.auto;
  bike.root.matrixWorldNeedsUpdate = true;
  bike.root.visible = kept.root.visible;
  for (const [latch, value] of kept.latches) latch.set(value);
  if (terrainView) terrainView.mesh.visible = kept.ground;
  if (quality) {
    quality.rest();
    if (app.stats) app.stats.pixelRatio = quality.ratio;
  }
  if (ctx.fit) ctx.fit();
  // the colour scheme may have changed while the studio was away
  if (ctx.applyTheme) ctx.applyTheme();
}

// The studio as a scene: its hooks leave the app as it always was; leaving it saves what coming back restores.
function createStudioScene(ctx) {
  let kept = null;
  return {
    name: 'studio',
    modes: null,
    terrain: ctx.studioTerrain,
    prepare: async () => {},
    async enter() {
      if (kept) restoreStudio(ctx, kept);
      kept = null;
      // Fiona is built again here if her switch is on
      if (ctx.app.fiona) ctx.app.fiona.enter();
    },
    exit() {
      // first, so the renderer's shadow pass is its own again before it is saved
      if (ctx.app.fiona) ctx.app.fiona.leave();
      kept = saveStudio(ctx);
      if (ctx.terrainView) ctx.terrainView.mesh.visible = false;
    },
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

// ctx: { app, sim, ground, studioTerrain, stage, rig, bike, parts, overlays, interaction, keyboard, quality, space, settings, emit, applyTheme, fit, terrainView }
export function createScenes(ctx) {
  const studio = createStudioScene(ctx);
  const ready = new Map([['studio', studio]]);
  const loaded = new Map(); // scenes that are made but not prepared yet
  const loaders = new Map();
  const listeners = new Map();
  const win = typeof window === 'undefined' ? null : window;
  let current = studio;
  let busy = false;
  let switching = false;
  let queued = null; // the switch asked for while another was under way; the last one asked wins
  let studioMode = null;
  let studioPrograms = null; // the programs that existed when the studio was left

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  }

  function emit(event, data) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(data);
      } catch (err) {
        // a faulty listener must not leave a switch half done
        console.error(err);
      }
    }
  }

  // loader(ctx) gives the scene or a promise of it; it runs once, on the first go(name).
  function register(name, loader) {
    loaders.set(name, loader);
  }

  const known = (name) => ready.has(name) || loaders.has(name);

  function materialsOf(root) {
    const found = new Set();
    root.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) found.add(m);
    });
    return found;
  }

  // Back in the studio: a material that was compiled for another scene's look lets go of its programs and compiles again when next drawn,
  // so the studio holds the programs it held before. Geometry and textures are kept.
  function releasePrograms(materials) {
    const renderer = ctx.stage.renderer;
    if (!renderer || !studioPrograms) return;
    const props = renderer.properties;
    for (const material of materials) {
      const programs = props && props.get(material).programs;
      let foreign = !props;
      if (programs) for (const program of programs.values()) if (!studioPrograms.has(program)) foreign = true;
      if (foreign) material.dispose();
    }
    studioPrograms = null;
  }

  // The address follows the scene, so Back returns to the last one and a copied address opens this one.
  function address(name) {
    if (!win || !win.history || !win.location) return;
    const url = new URL(win.location.href);
    if ((url.searchParams.get('scene') || 'studio') === name) return;
    if (name === 'studio') for (const key of LEAVE) url.searchParams.delete(key);
    else url.searchParams.set('scene', name);
    win.history.pushState({ scene: name }, '', url);
  }

  async function change(name, options) {
    if (name === current.name) return current;
    const from = current;
    emit('start', { name, from: from.name });
    try {
      let next = ready.get(name);
      if (!next) {
        // everything that can fail on a first entry happens before the current scene is touched
        next = loaded.get(name);
        if (!next) {
          next = await loaders.get(name)(ctx);
          // made once: a preparation that fails is tried again on the same scene
          loaded.set(name, next);
        }
        await next.prepare((value) => emit('progress', { name, value }), options);
        loaded.delete(name);
        ready.set(name, next);
      }
      // asked back to where the switch started while the scene loaded: it stays ready, and nothing else changes
      if (queued && queued.name === from.name) {
        // ready and not on screen: the scene may hand back what only a scene on screen needs
        if (next.shelve) next.shelve();
        address(from.name);
        emit('cancel', { name, from: from.name });
        return from;
      }
      const { sim, stage, interaction } = ctx;
      const mode = sim.mode;
      // from here to the end of enter() there is no whole scene for a frame to step or draw
      switching = true;
      if (interaction) {
        interaction.cancel();
        interaction.clearPins();
      }
      const used = from === studio ? null : materialsOf(stage.scene);
      if (from === studio) {
        studioMode = mode;
        studioPrograms = stage.renderer ? new Set(stage.renderer.info.programs) : null;
      }
      from.exit();
      ctx.ground.use(next.terrain);
      current = next;
      try {
        await next.enter(options);
      } catch (error) {
        // a scene that cannot be entered gives way to the studio
        try {
          next.exit();
        } catch (err) {
          console.error(err);
        }
        ctx.ground.use(studio.terrain);
        current = studio;
        await studio.enter();
        ctx.app.reset({ x: 0, mode: studioMode });
        throw error;
      }
      // a scene without spawn is the studio, where the app's own reset places the bike
      if (!next.spawn) ctx.app.reset({ x: 0, mode: studioMode });
      else if (sim.mode !== mode && ctx.emit) ctx.emit('mode', sim.mode);
      if (next === studio && used) releasePrograms(used);
      switching = false;
      address(name);
      emit('scene', { name, from: from.name });
      if (ctx.emit) ctx.emit('scene', { name, from: from.name });
      return next;
    } catch (error) {
      switching = false;
      emit('error', { name, error });
      throw error;
    }
  }

  // Resolves with the scene once it is current. options: what the scene's enter() takes. events: 'start', 'progress', 'scene', 'cancel', 'error'.
  function go(name, options = {}) {
    if (!known(name)) return Promise.reject(new Error(`scenes: no scene named ${name}`));
    if (busy) {
      // asked during a switch: done after it, and a later request replaces an earlier one that has not started
      return new Promise((resolve, reject) => {
        const waiting = queued ? queued.waiting : [];
        waiting.push({ resolve, reject });
        queued = { name, options, waiting };
      });
    }
    busy = true;
    return change(name, options).finally(() => {
      busy = false;
      if (!queued) return;
      const { name: then, options: with_, waiting } = queued;
      queued = null;
      go(then, with_).then((scene) => waiting.forEach((w) => w.resolve(scene)), (error) => waiting.forEach((w) => w.reject(error)));
    });
  }

  // To the scene the address names. A name nobody registered counts as the studio and leaves the address.
  function fromAddress() {
    if (!win || !win.location) return Promise.resolve(current);
    const wanted = readAddress(win.location.search);
    if (wanted.name === current.name && !busy) return Promise.resolve(current);
    if (known(wanted.name)) return go(wanted.name, wanted.options);
    const url = new URL(win.location.href);
    for (const key of LEAVE) url.searchParams.delete(key);
    if (win.history) win.history.replaceState(win.history.state, '', url);
    return go('studio');
  }

  if (win && win.addEventListener) {
    // Back and Forward: the address has changed already, the scene follows it
    win.addEventListener('popstate', () => {
      fromAddress().catch((err) => console.error(err));
    });
  }

  return {
    get current() { return current; },
    get busy() { return busy; },
    // true between leaving one scene and standing in the next, when the frame loop has to wait
    get switching() { return switching; },
    register, go, fromAddress, on,
  };
}

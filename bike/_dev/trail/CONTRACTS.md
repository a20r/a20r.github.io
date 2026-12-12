# Trail scene contracts (package P0)

Read this before you start your package. It lists every new file, what it exports today, what the placeholder
returns, and every place where DESIGN 9.3, 6.2 or 6.3 had to be interpreted. Paths are relative to
`/home/user/a20r.github.io/bike`.

State of the repository after P0: 28 new source files and one test file. No existing file was edited. Nothing in
the app imports the new files yet, so the page behaves exactly as before. The edits of DESIGN 9.4 (main.js,
camera.js, interact.js, overlays.js, keyboard.js, ui/index.js, ui/topbar.js, css) are deferred to a later step.

## 0. Rules that hold for every package

1. One owner per file. The first line of each stub names the owner: `// Owner: Wn. Placeholder: ...`.
2. When you replace a stub with the real module, remove the word `Placeholder` from the first line. The contract
   test reads that line: tests that call a drawing module in node (no WebGL, no canvas) run only while the module
   is a placeholder and are skipped with a message once it is real. Tests of pure modules always run.
3. Signatures of DESIGN 6.2, 6.3 and 9.3 are fixed. Additions are fine if they are additive. Section 4 below
   lists what P0 added or decided; treat those as fixed too, or report a change under `contractIssues`.
4. No module may touch `document`, `window`, `navigator` or `localStorage` at import time. The contract test
   imports every new module in node. Pure modules (three.js column "no" in DESIGN 9.2) may not touch them at all
   and may only import relative files: the test walks their import graph.
5. Nothing under `src/app/` may import a file under `src/trail/` statically. The trail is reached through
   `import()` in main.js only (tested).
6. three.js imports use the bare names `'three'` and `'three/addons/...'`. The contract test maps both to
   `vendor/` in node.
7. Test files of the other packages are not stubbed. Create your own with the names of DESIGN 11.3
   (`tests/trail-course.test.mjs` and so on). `tests/trail-contract.test.mjs` belongs to P0: if it fails because
   of your module, report it, do not edit it.
8. `node --test tests/` imports every `*.test.mjs` into one process (tests/index.js). Module state is shared
   between test files, and another test file registers the `'three'` resolver first.

## 1. Complete files (not placeholders)

### src/app/scene-terrain.js

```js
createSceneTerrain(first) -> {
  period, features,            // getters on the active terrain
  height(x, z), normal(x, z, out), sample(x0, x1, n), profile(x0, x1),
  sdf(x, y, rq, out), ceiling(x0, x1),
  io,                          // first.io, the same Float64Array for the life of the page
  sdfIO(), flatOverIO(), ceilingIO(),
  use(next), current,          // current is a getter
}
```

- Throws at creation if `first` has no `io`.
- `use(next)` throws `scene terrain: the next terrain must share the io array of the first` unless
  `next.io === first.io`. A refused terrain changes nothing. The caller resets the sim after `use()`.
- `Object.keys()` gives exactly the twelve names of `createTerrain()` plus `use` and `current`.
- Measured: a sim on `createSceneTerrain(createTerrain())` is bit-identical to a sim on `createTerrain()`
  (118 state numbers, sim.time and sim.faults after 360 frames in stand and upright modes), and stays
  bit-identical after a visit to a profile terrain and back. Step time is the same within noise (0.37 ms plain,
  0.35 ms forwarded, medians of 7 runs of 3000 frames; run-to-run spread about 10 percent).
- `sim.time` is not rewound by `sim.reset()`. Compare states, not clocks, across a scene visit.

### src/app/space.js

```js
createSpace() -> {
  identity,                    // getter, true until set() succeeds and again after reset()
  matrix, inverse,             // THREE.Matrix4, the same two objects for the life of the page
  sRef, heading, lean,         // getters, of the last set(); 0 after reset()
  set(elements16, { sRef, heading, lean }) -> boolean,
  reset(),
  toWorld(v), toSim(v), dirToWorld(v), dirToSim(v),   // Vector3, in place, returned
}
```

- `set()` takes any array-like of 16 numbers, column-major. It returns false and keeps the last transform when
  an element is not finite or the determinant is within 1e-9 of zero. (9.3 gives no return value; this is additive.)
- `dirToWorld` and `dirToSim` apply the 3x3 part only and do not normalise: a direction keeps its length.
- While `identity` is true the four converters return the vector untouched without any arithmetic.
- Imports `Matrix4` from 'three' only.

### src/trail/course-data.js (owner W1, real data)

Every trail number lives here. Exports: `NAME, SEED, LENGTH, FINISH, S_MIN, S_MAX, DS, PROFILE_END, G, PLACES,
ARCS, KAPPA_SMOOTH, GRADES, GRADE_SMOOTH, FEATURES, ROOT, ROCK, BUMP_KINDS, LEAN_TARGET, DECEL, CAPS, ROUGH,
STATION_RULE, WHEELBASE, LEAN_LIFT, TREAD_HALF, TREAD_SPANS, HILL_FALL, BROOK, ZONE_BLEND, ZONES, CAMERAS, MASKS`.

Taken from `designA_work/course-proto.mjs` with these differences, all following DESIGN:

- The 8 hand-placed stations of the prototype are gone. `STATION_RULE = { behind 2.5, ahead 6, gap 40, first 4,
  step 2, last 690 }` is the rule of Appendix A.1.
- The sill at 122 m has kind `sill` (the prototype said `rock`). `BUMP_KINDS = ['root','rock','log','sill','ripple']`
  is the index stored in `course.bumps`.
- Labels follow DESIGN 4.5 ('Dip', 'Ledge drop', 'Roots and rocks', 'Flow').
- The prototype knobs `tame` and `phiTarget` are dropped (`LEAN_TARGET = 25` is the one value).
- `FEATURES` is an ordered recipe list. Keep the list order and the draw order per bump (centre, half width,
  height, skew) or the seeded course changes.

Values that are not in the plan and are starting values for their owners to settle: every `fov` in `CAMERAS`,
`h` and `side` of the wall camera, `side` of the field camera, `s`, `d`, `h` of the third berm camera;
`TREAD_SPANS` (`[200, 262]` is the span of the three berm features); `null` entries in `ZONES` where the plan
gives words and no number.

### src/trail/rng.js (owner W1, small and real)

```js
lcg(seed) -> () => number in [0, 1)      // the stream of the course prototype
hash2(ix, iz, seed = 0) -> [0, 1)        // integer lattice hash
noise2(x, z, seed = 0) -> [0, 1]         // value noise, one cell per unit
```

9.3 gives no names for this module; these are P0's. Use them for anything that must repeat across engines.

## 2. Placeholders of pure modules

### src/trail/profile-terrain.js (W1)

```js
createProfileTerrain({ points, features = [], period = 1e9, io = null }) -> terrain
```

A working port of `work/profile-terrain.mjs`. Returns exactly the twelve members of `createTerrain()` with the
same argument counts (tested). `points` is `[s0, y0, s1, y1, ...]`; two points with the same `s` make a vertical
face. With `io` given, that array is used, so the terrain can be handed to `ground.use()`.
Not done: no guard for duplicate points (a zero-length segment), no hardening, no tests of its own.

### src/trail/course.js (W1)

```js
createCourse({ seed = 7 } = {}) -> course      // members exactly as DESIGN 6.2
```

Placeholder: a straight course along world +X (`heading` 0, `Z` 0), level before 0 m, 9 percent from 0 to 720 m,
level after. No features, bumps or steps (`features: []`, `bumps: Float64Array(0)`, `steps: []`).

- `tables`: `kappa, psi, X, Z, gradeLine, smooth, bank, halfWidth, limit`, each `Float64Array(16801)`.
- `places`: the eight of course-data. `zones`: the presets by id, each with `id` and a computed
  `fogDensity = sqrt(-ln T) / distance` from the `fog: [T, metres]` pair of the data.
- `stations`: by the rule; on the featureless placeholder that is 0, 40, ..., 680, 690 (19 stations; the real
  course has 21).
- `profilePoints()`: `[-40, 0, 0, 0, 720, -64.8, 800, -64.8]`. The real one starts at or before `sMin` and ends at
  `sMax` (tested).
- `limit`: 99 m/s where nothing limits, 0 from `finish` (712 m) on, with a backward pass at `DECEL`.
- `surface(s, d) = macro(s)`. `groundY(X, Z) = macro(X) - 0.2 * Z * smoothstep(0.6, 2.5, |Z|)`.
- `density(X, Z)`: 0 within 0.9 m of the centre line, else 1.
- `surfaceKind(s)`: 'grass' in the field, else 'leaves'.
- `fromWorld(X, Z, out) = [X, Z]`.

Interpretations to keep or to change with notice:

- `toWorld(s, d, out3)`: `d` positive to the right of travel; the right of heading `psi` is `(sin psi, 0, cos psi)`.
  `out3[1]` is `surface(s, d)`. `position(s, out2)` gives `[X, Z]`.
- Every function with an `out` argument makes one when it is omitted and returns it.
- `zoneAt(s, out)` fills and returns `{ a, b, t, openness, fogDensity, exposure }`: `a` is the id of the zone before
  the nearest place boundary, `b` the id after it, `t` the weight of `b`, linear over `ZONE_BLEND` (15 m) centred
  on the boundary. Away from a boundary `a === b` and `t` is 0. Consumers that need more of a preset read
  `course.zones[out.a]` and `course.zones[out.b]`.
- `simToWorld(sRef, lean, out16)`: `T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, 0) * Lean(phi)`, column-major. `Ry(psi)` maps
  sim +X to world `(cos psi, 0, -sin psi)`. A positive lean tips the top of the bike to the rider's right (+Z at
  heading 0). The lean axis runs through `macro` at `sRef -/+ WHEELBASE / 2`, raised by `LEAN_LIFT` (0.03 m).
  Which elevation defines the axis (macro, profile or the axle contact points) is W1 and W2's decision; the
  contract test only checks that the result is a rotation, that lean 0 maps the point at `sRef` onto the centre
  line with world Y equal to sim y, and the sign of the lean.

### src/trail/rider.js (W2)

```js
createRider({ sim, course }) -> { auto, assist, cruise, arm(), update(dt, intent), state }
// intent = { brake, pedal, held }, all boolean
// state  = { s, target, limit, torque, pedal, moment }
```

Placeholder: with `auto` on, `update` writes `brakeFront = 0`, `brakeRear = 0`, `crankTorque = 0` and nothing
else; with `auto` off it writes no control at all (tested: manual riding leaves the controls alone). `cruise`
accepts 5, 7 or 9 and ignores anything else. `arm()` clears the three output fields of `state`. `state.s` is the
midpoint of the axle x positions.

### src/trail/session.js (W2)

```js
PHASES = ['settling', 'riding', 'pushing', 'tumbling', 'fading', 'finished']
EVENTS = ['spawn', 'release', 'stall', 'push', 'crash', 'respawn', 'place', 'finish']
createSession({ sim, course, rider }) -> { phase, station, clock, spawn({ at = null, ahead = false } = {}),
                                           beforeStep(dt, intent), on(event, fn) }
```

Placeholder: spawn with levers 0.4 and 0.6, `sim.reset({ mode: 'upright', x: station })`, `sim.settle(1.2)`,
`rider.arm()`, release after 0.4 s, ride, finish brake 0.3 and 0.8 from 12 m before `finish`, phase `finished`
after 0.5 s under 0.3 m/s. No stall, push, crash or respawn logic.

Interpretations:

- `station` is the position in metres of the last station passed (not an index).
- `spawn({ at })` uses the station at or before `at`; `at: null` uses the last station passed; `ahead: true`
  goes one station further.
- `on(event, fn)` returns a function that removes the listener.
- Payloads: `spawn { station, ahead }`, `release { station }`, `place` gets the place object of `course.places`,
  `finish { s, time }`. The payloads of `stall`, `push`, `crash` and `respawn` are W2's to define; W9 reads them.
- `beforeStep` calls `rider.update` itself (9.3). The scene calls only `session.beforeStep`.

### src/trail/pose.js (W2)

```js
createPose({ sim, course }) -> { update(dtReal, hold) -> pose, snap() }
// pose = { sRef, speed, heading, slope, lean, steer, place, matrix }
```

Placeholder: `lean` 0 and `steer` 0. `sRef` is exactly the midpoint of the axle x positions (DESIGN 5.2, tested).
`place` is the place object of `course.places` at `sRef`, or null outside 0 to 720 m. `matrix` is a
`Float64Array(16)` from `course.simToWorld`. `hold` is true while the owner holds a part or has paused. The
placeholder returns the same pose object every call; do not rely on that.

### src/trail/ground-data.js (W5)

```js
CHUNK = 20, CHUNKS = 40, WEIGHTS = ['litter', 'loam', 'leafDust', 'moss', 'rock', 'needleDuff', 'grass']
buildGroundChunk(course, k) -> { position, normal, weight, uv, index }
sectionAt(course, s) -> y
```

Placeholder: chunk `k` covers `s` from `sMin + 20 k` for 20 m as a strip of 41 rows by 3 columns at d = -4, 0, 4.
`position` and `normal` are `Float32Array`, 3 per vertex, world space; `weight` is `Float32Array`,
`WEIGHTS.length` per vertex (litter 1); `uv` 2 per vertex (metres along and across); `index` is `Uint16Array`
(the test also accepts `Uint32Array`), counter-clockwise seen from above. `sectionAt` returns `course.profile(s)`.
The seven weight names are P0's reading of DESIGN 7; W5 may change the list (the test only needs the weight
length to be a multiple of the vertex count).

### src/trail/scatter.js (W6)

```js
RECORD = 8, ARCHETYPES = ['maple', 'pole', 'beech', 'birch', 'conifer'], CELL = 4
buildScatter(course, { seed = course.seed } = {}) -> {
  seed, trees, treeKind, cover: { fern, sapling, leafPile, boulder, log },
  props: { sapPosts, wallStones, blazes }, colliders, grid,
}
eachCollider(scatter, x, z, reach, fn)       // fn(X, Z, r, index)
```

Placeholder: every array is empty. Layouts: `trees` and each `cover` array are `Float32Array` with 8 per item
(X, Y, Z, yaw, scale, lean, tint, priority), trees sorted by X; `treeKind` is a `Uint8Array` of archetype
indices; `colliders` is a `Float32Array` of `[X, Z, r]`.

Interpretations: 9.3 says "colliders and a 4 m hash grid" without a shape. P0 fixed the consumer side:
`eachCollider(scatter, x, z, reach, fn)` calls `fn(X, Z, r, index)` once for every collider whose centre lies in
a cell within `reach` of the point (`reach` must include the collider radius), `index` being the record number.
The contract test checks that every collider within reach is visited and none twice. `grid` is
`{ cell, x0, z0, nx, nz, start, items }` in compressed rows, by the cell holding each centre; its layout is
W6's to change as long as `eachCollider` keeps working. W8 (camera push-out) and W10 (`scenery.pushOut`) call
`eachCollider` and never read `grid`. The layout of the `props` arrays is W6 and W7's to agree.

### src/trail/shots.js (W8)

```js
SHOTS, DIRECTOR                          // data
directorShot(s) -> id
evaluate(id, pose, course, aspect, t, out) -> { position, target, fov }
```

Placeholder: one shot `chase` (4.6 m back, 1.6 m up, target 2.5 m ahead and 0.9 m up, 60 degrees; portrait 5.2 m,
1.9 m, 75 degrees) and a director that always picks it. An unknown id evaluates as the chase.

Interpretations: `position` and `target` are plain `[x, y, z]` arrays in world space (the module is pure, so no
Vector3); `fov` is vertical, in degrees; `aspect` is width over height; `t` is seconds since the shot began;
`out` is made when omitted. `DIRECTOR` is rows of `{ from, shot }` in the placeholder; its shape is W8's.

### src/trail/tiers.js (W10)

```js
TIER_NAMES = ['desktop', 'phone', 'low'], TIERS
pickTier({ touch, minSide, deviceMemory, hardwareConcurrency, override }) -> name
createLadder({ tier, apply, locked }) -> { rung, state, sample(elapsed), rest() }
```

Placeholder: `TIERS` holds the presets of DESIGN 10.1 and 7.6 as data. `pickTier` returns `override` when it is
a tier name, else 'desktop'. The ladder never steps: `rung` is 0 and `state` is `{ tier, ...TIERS[tier] }`.

Interpretations: `apply(state)` is called only when the ladder steps, never at creation; the scene installs
`ladder.state` itself on entry (`scenery.apply(ladder.state)`). `rung` 0 is the tier preset and each step down
adds one. `sample(elapsed)` takes real seconds since the last frame. A locked ladder never steps (tested).

## 3. Placeholders of modules that use three.js or the DOM

### The layer interface and `env` (P0 proposal for W4 to W7 and W10)

9.3 does not say how the scenery assembles its layers. P0 proposes one shape for all of them:

```js
createGround(env), createFeatures(env), createTrees(env), createCover(env), createProps(env), createParticles(env)
  -> { group, prepare: function* () {}, update(dtScene, pose, camera), apply(state), counts() -> { calls, triangles }, dispose() }

env = { renderer, course, scatter, tier, textures, atmosphere, foliage }
```

`prepare()` returns a generator; the caller resumes it until done, and no slice runs longer than 12 ms. A yielded
number is progress from 0 to 1 (undefined is allowed). `apply(state)` gets the ladder state of tiers.js. The
scenery builds `env` in this order: textures, atmosphere (gets `env` without atmosphere and foliage), foliage
(gets `env` without foliage), then the layers. W10 owns the assembly and may change `env`; tell W4 to W7 if so.

Files: `src/trail/ground.js`, `features.js` (W5), `trees.js`, `cover.js` (W6), `props.js`, `particles.js` (W7).
Each placeholder returns an empty `Group` named `trail-<layer>` and zero counts.

### src/trail/textures.js (W4)

```js
createTextures({ size = 1024, seed = 7 } = {}) -> {
  size, seed, atlas, bark: { maple, beech, birch, conifer }, litter, dirt, rock, cookie, noise, sign, dispose(),
}
```

Placeholder: every texture is a 1 by 1 `DataTexture` in a palette colour (colour textures sRGB; `cookie` white
and `noise` mid grey, both linear), repeat wrapping. The member names are P0's reading of DESIGN 7; W4 may add.

### src/trail/atmosphere.js (W4)

```js
SUN_DIRECTION = [0.720, 0.342, 0.604]
createAtmosphere(env) -> {
  uniforms: { uTime, uSunDir, uBikePos, uCamPos, uCutA, uCutB },   // { value } each, shared by reference
  look, group,
  attach(material), detach(material),
  prepare: function* () {}, update(dtScene, pose, camera), apply(state), counts(), dispose(),
}
```

Placeholder: `attach` and `detach` do nothing; `update` advances `uTime` and sets `uBikePos` and `uCamPos`.
`look` is the object the scene installs on entry and restores on exit:

```js
look = {
  background: Color, fog: FogExp2, environment: null | Texture,     // null keeps the studio environment
  sun: { color, intensity, direction: Vector3 (unit, toward the sun) },
  hemi: { sky: Color, ground: Color, intensity }, fill: { intensity },
  shadow: { half, distance, near, far, bias, normalBias, radius },
  toneMapping, exposure, near, far,
}
```

The shape of `look` is P0's. Colours and intensities in the placeholder are starting values, not from the plan.
`scenery.attach` and `scenery.detach` are expected to forward to these two. `detach` must put the material's
`onBeforeCompile` and `customProgramCacheKey` back exactly (tested on the scenery placeholder).

### src/trail/foliage.js (W6)

```js
createFoliage(env) -> { material(options = {}) -> Material, card() -> BufferGeometry, dispose() }
```

Placeholder: a plain `MeshBasicMaterial` and a 1 by 1 `PlaneGeometry`. `options.particle` marks the variant for
falling leaves and spray. The names are P0's; W6 and W7 agree on more.

### src/trail/scenery.js (W10)

```js
createScenery({ renderer, scene, camera, course, scatter, tier }) -> {
  group, look, prepare() -> generator, update(dtScene, pose, camera), apply(state),
  groundHeight(X, Z), pushOut(v3), attach(material), detach(material), counts(), dispose(),
}
```

Placeholder: an empty `Group` named `trail`, its own copy of the `look` above, `groundHeight = course.groundY`,
`pushOut` returns its vector unchanged, `counts()` gives `{ calls: 0, triangles: 0, trees: 0 }`. It does not
import the other drawing modules yet, so replacing any of them cannot break it. The scenery does not add its
group to the scene; the trail scene does that on entry and removes it on exit.

### src/trail/cameras.js (W8)

```js
CAMERA_NAMES = ['director', 'chase', 'bar', 'wheel', 'orbit']      // the order cycle() steps through
createCameras({ camera, rig, course, scenery }) -> {
  name, set(name), cycle(), update(dtReal, pose, session) -> true, takeOver(), resume(), crashView(),
}
```

Placeholder: every name gives the chase shot of shots.js; `update` always places the camera and returns true.
`set` also accepts 'side' and 'drone' (the address parameter needs them) and ignores an unknown name. In the
placeholder `set` returns a boolean and `cycle` returns the new name; neither return value is contract.
`takeOver`, `resume` and `crashView` do nothing.

### src/trail/debug.js (W10)

```js
createStats() -> { tier, rung, calls, triangles, shadowCalls, shadowTriangles, treesDrawn, programs, geometries,
                   textures, stepMs, sceneMs, refillMs }
createDebug({ trail, scenery }) -> { group, update(pose), dispose() }
```

`createStats` is the record of DESIGN 10.6 that `app.trail.stats` holds (the test needs at least these 13
fields). `createDebug` returns an invisible empty group. Both names are P0's.

### src/trail/index.js (W10)

```js
createTrailScene(ctx) -> scene        // the scene contract of 9.3; ctx is what createScenes was given
```

Placeholder: wires the placeholders above into a scene that can be ridden in node.

- `prepare(onProgress)`: builds course, profile terrain on `ctx.studioTerrain.io`, rider, session, pose, scatter,
  scenery, cameras, ladder and stats once; calls `onProgress` with 0 to 1 and ends with 1.
- `enter(options)`: saves rider mass and `bike.root.matrixAutoUpdate`; sets rider mass 80; applies `cruise`,
  `auto`, `assist`, `cam`; adds the scenery group to `stage.scene`; spawns at `options.at` or 0; sets
  `app.trail = { course, session, rider, cameras, stats }`.
- `exit()`: removes the group, puts `bike.root.matrix` back to the identity and restores `matrixAutoUpdate`,
  `space.reset()`, restores rider mass, deletes `app.trail`.
- `pose(state, dtReal)`: `space.set(pose.matrix, pose)` and `bike.root.matrix.fromArray(pose.matrix)`; returns
  the state it was given.
- `camera(dtReal, anchor)`: `cameras.update`. `present(dtReal, dtScene)`: `scenery.update`.
- `groundHeight(x, z) = scenery.groundHeight(x, z) + 0.25`. `groundRef() = course.gradeLine(sRef)`.
- `terrain`, `quality` (the ladder) and `sink` are getters. `sink` is a function while `rider.auto` is on and
  null while it is off.
- Not done in the placeholder: installing `look` on the renderer and lights, `freeze`, `tier`, `ui`, `debug`
  options, the veil, the audio.

Measured in node with the placeholders: entry in about 0.1 s; a full run reaches phase `finished` after 64.5 sim
seconds at 725.1 m with 0 faults (top speed 15.2 m/s, because the placeholder rider never brakes), mean step
0.25 ms per frame; back in the studio the sim rides bit-identically to a fresh one.

### src/app/scenes.js (W3)

```js
createScenes(ctx) -> { current, busy, register(name, loader), go(name, options) -> Promise, on(event, fn) }
// ctx = { app, sim, ground, studioTerrain, stage, rig, bike, parts, overlays, interaction, keyboard,
//         quality, space, settings, emit, applyTheme, fit }
```

Placeholder: holds the studio scene (every hook a no-op; `modes`, `spawn`, `quality`, `sink` null; `pose` returns
its state; `camera` returns false; `groundRef` 0; `groundHeight` from the studio terrain) and a manager without
the veil, the saving of camera and theme, or the address handling.

Interpretations:

- `register(name, loader)`: `loader(ctx)` returns the scene or a promise of it and runs once, on the first
  `go(name)`. main.js registers `('trail', async (ctx) => (await import('../trail/index.js')).createTrailScene(ctx))`.
- `go(name, options)` resolves with the scene once it is current. Order: load and `prepare` (first visit only,
  before the current scene is touched, so a failed load leaves the studio as it was), remember `sim.mode` when
  leaving the studio, `from.exit()`, `ctx.ground.use(next.terrain)`, `await next.enter(options)`, and for a scene
  without `spawn` (the studio) `ctx.app.reset({ x: 0, mode: <the saved mode> })`. `go` to the current scene
  resolves at once. An unknown name rejects. The placeholder also rejects while another switch is under way;
  W3 may queue instead.
- Events of `on`: `start { name, from }`, `progress { name, value }`, `scene { name, from }`, `error { name, error }`.
  `on` returns a function that removes the listener. After a switch the manager also calls
  `ctx.emit('scene', { name, from })` so `app.on('scene', ...)` works once main.js passes its emitter.
- Split of duties: scenes.js owns the terrain switch, the studio's saved mode and the studio reset. The scene's
  own `enter` and `exit` own rider mass, the bike root matrix, the scenery group, `space` and `app.trail`.
  Lights, fog, tone mapping, camera planes, theme and the rig's saved view are not handled by either placeholder:
  W3 and W10 decide who saves and restores them (the table of DESIGN 9.7) and say so here.

### src/app/ui/scene-ui.js (W9)

```js
createSceneUI(app, root) -> { active, dispose() }
```

Placeholder: mounts nothing; `active` is false. No three.js; the DOM only inside the function.

## 4. Open questions for the owners

1. `prepare(onProgress)` takes no options, but the tier decides the texture size and is known only from the
   address (`tier=`) at `enter`. Either the scene reads the tier before `prepare` (W10 reads it from
   `ctx.settings` or the address itself) or 9.3 gains `prepare(onProgress, options)`. Placeholder: `pickTier({})`.
2. `scene.sink` changes when Auto is toggled. Somebody must call `keyboard.setSink(scene.sink)` again then
   (W9's switch handler or main.js on a rider event). Not decided.
3. Which elevation the lean axis of `simToWorld` uses (see course.js above).
4. Who installs and restores `look` (see scenes.js above).
5. `interaction.holding` does not exist yet (DESIGN 9.4, interact.js). The trail placeholder reads it through
   `ctx.interaction && ctx.interaction.holding` and treats a missing value as false.
6. `keyboard.setSink` does not exist yet (DESIGN 9.4). Nothing calls it yet.

## 5. What the contract test checks (tests/trail-contract.test.mjs, 30 tests, about 2 s)

Always: the import graph of the pure modules (relative imports only, no `vendor/`, no DOM globals, no computed
`import()`); every module imports in node and exports its factory; nothing under `src/app/` reaches `src/trail/`;
the scene terrain (keys, forwarding, `use`, bit-identical runs in stand and upright modes and after a visit);
the profile terrain (member names and argument counts equal to `createTerrain()`); the course (shape of 6.2,
function results, `profilePoints` against `profile` within 2 mm, `simToWorld`); rider, session and pose; ground
chunk and scatter layouts and `eachCollider`; shots and tiers; `space`; the stats fields.

Only while the named files are placeholders: scenery; cameras; textures, atmosphere and foliage; each of the six
layers; debug; the studio scene of scenes.js; the trail scene round trip through `scenes.go`.

Run: `node --test tests/trail-contract.test.mjs`. Result at hand-over: 30 pass, 0 fail, 0 skipped.
Full suite at hand-over: `node --test tests/`, 174 tests, 174 pass, 37 to 40 s.

## Decisions by W3

Made while wiring the app core (checkpoint 1). All are additive to 9.3 and to the sections above.

1. **Who installs and who restores the look (open question 4).** The scene installs, the scene manager restores.
   `scenes.js` owns one list of studio state. The studio scene's `exit()` saves it and its `enter()` puts it back,
   then calls `applyTheme()`, `renderer.setPixelRatio(quality.ratio)`, sets the shadow map size from
   `quality.shadow`, `fit()`, `quality.rest()`; `scenes.go` then calls `app.reset({ x: 0, mode: <saved mode> })`.
   The list: sim mode; `sim.controls` riderMass, brakeFront, brakeRear, crankTorque, steerTarget; settings tool,
   timeScale, showRider, paused (put back through `app.set`, so the interface hears it); scene background (object
   and colour), fog (object, colour, near, far, density), environment, environment and background intensity,
   blurriness and rotation; renderer tone mapping, exposure, shadow map enabled and type; hemi, sun and fill:
   colour, ground colour, intensity, position, target, visible, castShadow, shadow bias, normalBias, radius,
   blurSamples, intensity, box and both projection matrices of the shadow camera (copied, not recomputed: the
   studio never applies its box, so its real box is three.js's default of 5 m); camera near, far, fov, zoom; the
   rig's view (`rig.save()` and `rig.restore()`, limits back to the defaults); `bike.root` matrix,
   `matrixAutoUpdate` and visible; `terrainView.mesh.visible`.
   A scene may therefore change any of these in `enter()` without saving them. Its `exit()` undoes only what is
   NOT on the list: its own objects in `stage.scene`, `scenery.detach` on bike materials, `castShadow` flags it
   changed on bike meshes, forces it added, `space.reset()`, the interface element it hid, `app.trail`.
2. **Programs.** When the studio is left, `scenes.js` notes the programs in `renderer.info.programs`. Back in the
   studio, every material in `stage.scene` that holds a program not in that set is disposed
   (`material.dispose()`, which keeps geometry and textures and compiles again when next drawn). So the studio
   holds the same programs as before the visit, whatever the scene did to fog, tone mapping or shader hooks.
   The plain look keeps the studio's kind of fog (`Fog`, linear), tone mapping, light count and environment, so
   on the trail the bike keeps its compiled programs and only the trail's own two materials are released.
3. **`prepare(onProgress, options)` (open question 1).** `scenes.go(name, options)` hands the options of the
   first visit to `prepare` as a second argument, so the tier is known before anything is built.
4. **The key sink (open question 2).** `main.js` compares `scene.sink` with the sink it last set once per frame
   and calls `keyboard.setSink` when it differs. Toggling Auto needs no other call.
5. **`interaction.holding` and `keyboard.setSink` exist** (open questions 5 and 6).
6. **`scenes.switching`.** True from just before `from.exit()` until `next.enter()` has resolved. `main.js`
   returns from `frame()` while it is true (no step, no draw). `scenes.current` is the next scene from before its
   `enter()` runs, so the scene may call `app.set` and `spawn` in `enter()`.
7. **A switch asked for during a switch waits.** `go()` does not reject while busy: the request is queued, a later
   one replaces an earlier one that has not started, and every waiting promise resolves with the scene that won.
8. **A scene whose `enter()` throws.** Its `exit()` is called, the studio is entered and reset, `go()` rejects
   and `'error'` is emitted. A loader or `prepare()` that fails leaves the current scene untouched.
9. **The address.** `readAddress(search) -> { name, options }` is exported by `scenes.js` (numbers `at`,
   `freeze`, `cruise`; switches `auto`, `assist`, `ui`, `debug`, false only for `0`; names `cam`, `tier`).
   After a switch `scenes.js` pushes a history entry when the address names another scene (adds `scene=<name>`;
   for the studio removes scene, at, freeze, cruise, auto, assist, ui, cam, tier). On `popstate` it goes to the
   scene of the address. `main.js` asks for the scene of the address as soon as `app.ready` has resolved. The interface's own
   `ready` handlers run their layout while the scene loads, so the studio that is saved is the laid-out one, and
   the camera command of that layout is not taken for a touch by the owner. `app.ready` therefore does NOT wait
   for the trail: a script waits for `app.scene.name === 'trail' && !app.scenes.busy`.
10. **`ctx.terrainView`** is passed to `createScenes` so the studio scene can hide the studio ground.
11. **`scene.beforeStep(dt)`** gets `min(min(dtReal, 0.05) * timeScale, 320 * sim.fixedDt)`, the time
    `sim.step(dtReal)` really advances (9.4 says `dtReal * timeScale`; the sim clamps a frame to 0.05 s and to
    320 substeps, 0.178 s). main.js holds the 320 as `STEP_CAP`; tests/trail-space.test.mjs fails if the sim's
    own cap moves away from it.
12. **Rig additions** beyond 9.4: `rig.save()`, `rig.restore(saved)`, `rig.inputs` (count of commands: orbit,
    pan, dolly, view, frame, frameBike), `rig.heading`. `rig.limits({ maxDist, maxEl })` takes degrees and
    `rig.limits()` puts the studio values back. `update(dt, point, frame)` takes `frame = { heading, vy }`.
13. **Hand-over between a shot and the free camera** (index.js, until cameras.js does it): every frame the scene
    calls `rig.update(dtReal, anchor, frame)`; while a shot has the camera, `cameras.update` then places it and
    `rig.adopt()` makes the rig take on that view. A command to the rig (a drag, a pinch, a view chip, a double
    tap) raises `rig.inputs`; the scene then calls `cameras.set('orbit')` and lets the rig drive, so the command
    starts from the picture on screen. `cameras.set(<other name>)` gives the camera back to the shots.
14. **`app.trail` and app additions.** `app.scenes`, `app.scene` (getter), `app.space`. A respawn by the session
    itself (crash, stall) calls `interaction.forget()` and emits the app's `'reset'` event, like `app.reset()`.
15. **Quality on the trail.** `scene.quality` is null while the ladder of tiers.js does not step (a constant
    `OWN_LADDER` in index.js), so the studio's ladder keeps running on the trail. W10 flips it.
16. **Parts cache (for W4 and W10).** `parts.js` caches tinted material clones. A clone made while a trail hook
    is attached would carry the hook into the studio; `scenery.detach` has to reach those clones too, or the
    scene must not attach hooks while a part is highlighted. Nothing is attached in the plain look.

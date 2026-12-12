# Vermont trail scene: final design and build plan

This is the single plan for the trail scene. It replaces `DESIGN_A.md` and `DESIGN_B.md`. Every decision is stated once. Numbers are marked as measured (with the source) or as estimates. Nothing has run on a phone, and no frame of the integrated scene has been rendered; the only pictures are the proof of concept in `poc/shots/`.

Inputs read in full: `OWNER_DECISIONS.md`, `CODEMAP.md`, `REFERENCE.md`, `TECH.md`, `DESIGN_A.md`, `DESIGN_B.md`, the proof of concept notes and four of its montage images, and the application code the designs touch (`src/app/main.js`, `camera.js`, `interact.js`, `overlays.js`, `stage.js`, `quality.js`, `keyboard.js`, `audio.js`, `parts.js`, `src/model/bike.js`, the UI modules, and the terrain hooks in `src/physics`). Repository state when read: commit `d287cfe`, with `interact.js` checked again at `6b701e8`. Nothing under the repository was changed.

Section 15 lists the decisions that belong to the owner, each with the default this plan uses, so work can start now.

## 1. Verdict on the two designs

### 1.1 Scores

Scale 1 to 5, higher is better. For risk, higher means safer.

| Criterion | A | B | Reasons |
|---|---|---|---|
| Visual impact for the owner | 4.5 | 3 | A designs the picture: an opening move from front light to back light, eight named places, five hero shots, a vista, an ending. B describes zones over a repeating lap and a director that cuts on a timer; its landmarks are slots that the tested generator does not yet fill. Neither has rendered a frame, so A's score is for the plan, not for a result. |
| Fidelity to Vermont | 4.5 | 3.5 | A places the Vermont items where they belong: sap lines in a sugarbush, a stone wall across the slope, a birch stand on an old landing, a hemlock ravine with a brook, a hayfield, a barn and steeple. Its mean grade of 8.6 percent is inside the 10 percent average in `REFERENCE.md` 4.1. B has the palette discipline and stand recipes but a mean grade of 11 percent and generic placement. |
| Honesty to the physics | 4 | 4.5 | Both ride the real simulation along the trail and say plainly that lean and bar turn are drawn, not simulated. A measured 72 of 72 runs with and without the body-movement assist, so the assist is not a crutch. B adds what A lacks: a state machine for stalls and crashes, a push before any respawn, and soak runs under random disturbance. B's own course finishes 11 of 12 without the assist. |
| Fit with existing code | 3 | 3.5 | A isolates the new UI in one new file, but it edits `stage.js` and `quality.js` without need, its picking conversion is wrong for the code as written, and its way of noticing slider input conflicts with four other writers of the same fields (section 2). B needs no edit to `stage.js`, `quality.js` or `audio.js` and routes ride input through a sink, but it has the camera azimuth convention backwards, reuses keys the app already binds, and edits four UI files that other engineers are changing. |
| Phone performance | 3.5 | 4 | B enforces count budgets by test, sorts instances so a ladder step is a count change, and has the larger shadow saving. A has less to go wrong during the ride (no streaming, no cache) but its shadow saving is unmeasured and its far plane of 1,200 m conflicts with `TECH.md` 8.4. |
| Buildability in parallel | 4 | 3.5 | Both start with a contracts phase and give each file one owner. A has nine packages over a fixed data set. B has twelve and more shared machinery (streaming, chunk cache, floating origin, lap seam) that several packages depend on. |
| Testability | 3.5 | 5 | B makes every builder pure and tests it in node, fixes stills by URL, enforces budgets and a pixel-identical studio round trip. A has good ride and course tests but leaves more to review by eye. |
| Risk | 3.5 | 3 | A's risk is in authored content and the art pass. B carries more systems that can fail at run time, an endless run that must never get stuck, and landmark placement that is not yet in its tested generator. |
| Total | 30.5 | 30 | The totals are close because the designs are strong in different places. |

### 1.2 What is taken from each

| Topic | Taken from | Decision |
|---|---|---|
| Course | A | One authored, finite course of 720 m with eight places. A seed fills in detail only. |
| Experience, opening, ending, director | A | As A, with the corrections of section 2. |
| Plan and elevation tables, features, speed schedule | A | Unchanged; they are the measured ones. |
| Mapping from the planar sim to the curved trail | Both (identical) | One rigid transform per frame on `bike.root`. |
| Rider laws | A | Weight-relative thresholds, the rough-ground rule, the speed schedule. |
| Ride input routing | B | `keyboard.setSink`. No comparison of control values. |
| Stall, crash and respawn handling | B | State machine, push before respawn, respawn ahead on a repeat, progress watchdog. Stations by rule every 40 m at most (measured here). |
| World data | A | Whole-course records built once at entry. No streaming, no lap, no floating origin. |
| Pure builders and node tests | B | Every module that decides shape or behaviour is free of three.js. |
| Scene contract and `space` object | B | With two hooks added for the pose and the camera. |
| Camera rig additions | B, plus `adopt()` from A | Defaults leave the studio unchanged. |
| Cameras | A | Authored cameras computed from the course; free orbit through the existing rig. |
| Canopy light | A | Openness map tied to tree density, plus one analytic sun pool. |
| Ladder | B | The trail owns its ladder; `stage.js` and `quality.js` are not edited. |
| Bike shadow on phones | A first, B as the measured fallback | Section 10.3. |
| UI | A | One new UI file; two existing UI files get a few lines each. |
| Verification | B, plus A's picture checks | Section 12. |

## 2. Code check: where a design assumed something the code does not do

Each item was checked against the repository. "Resolved" is what this plan does.

| # | Design | Assumption | What the code does | Resolved |
|---|---|---|---|---|
| 1 | A | Convert the picking ray to sim space once, then `pick`, `steerDrag` and `strike` run unchanged. | `pick()` in `interact.js` raycasts the meshes under `bike.root`, whose world matrices include the trail transform. A sim-space ray would miss them. | The ray stays in render space. `pick()` converts the hit point. `steerDrag()` and `strike()` use sim-space copies of the ray and the camera normal. Section 9.4. |
| 2 | A | The rider notices slider input by comparing control values with what it wrote last frame. | `kit.release()` (on every `reset` event), `place()`, `keyboard.refresh()`, `keyboard.update()`, `kit.tick()` and `actions` all write `crankTorque`, `brakeFront` and `brakeRear`. Auto would switch off after every respawn and every key press. | `keyboard.setSink`. Auto changes only by its toggle or the Q key. While Auto is on the rider overwrites the three fields every step and the sliders act as readouts. |
| 3 | A | `stage.js` needs `setSun()` and `quality.js` needs `use(profile)`. | `stage` already returns `sun`, `fill` and `hemi`. `quality` exposes `ratio` and `shadow`. | Neither file is edited. The trail overrides the sun after `stage.follow()` and owns a ladder. On exit it restores the pixel ratio and shadow size from `quality.ratio` and `quality.shadow`. |
| 4 | A | Valley props at true distance with a far plane of 1,200 m. | The stage camera has near 0.02 m. `TECH.md` 8.4 puts the depth error at about 2 cm at 80 m with that near plane and a far plane of several hundred metres, and recommends near 0.1 m and far 300 to 400 m. | Near 0.05 m and far 400 m on the trail. The valley group is drawn at a scaled distance (section 7.5). |
| 5 | A | The view-only bar turn does not disturb picking because it eases to zero during a grab. | A pick at pointer-down happens before the ease. `sim.worldToLocal` uses the sim pose, so a pick on the front wheel can be up to 5 cm off (estimate: 7.6 degrees at the wheel radius). | On the trail `pick()` takes the body-local point from the body group's own world matrix (`bike.bodies[name]`, one group per rigid body in `src/model/bike.js`), which includes any view-only turn. |
| 6 | A | A "Rider body movement" toggle in the Controls pane with no pane edit listed. | The pane's groups are built in `controls-pane.js` from shared widgets in `kit.js`. | The toggle lives in the ride strip's settings sheet in the new UI file. The panes are not edited. |
| 7 | A | A two-line change exposes the audio context and master gain. | True. Both are private in `audio.js` and created lazily. | Made only if the sound layers are built (cut list item 4). |
| 8 | A | With Auto on, a stall cannot happen, so a stall is treated as a crash. | Not a code fact but a gap. Measured here on A's course: after the owner's stand-in stops the bike on a feature with a brake hold and lets go, the bike stalls at 27 of 175 stop points (Appendix A.2). | B's push before respawn, with a second stage. Measured here: 175 of 175 resume with the assist on. |
| 9 | A | Brake hold adds levers of 0.5 front and 0.8 rear. | Measured here: with body movement off, that hold pitches the bike over at 6 of 175 stop points in the rock gardens and at the ledge. With 0.3 front and 0.8 rear, none pitch over during the hold. | Brake hold is 0.3 front, 0.8 rear. |
| 10 | A | Eight respawn stations, up to 110 m apart. | Combined with B's rule of respawning ahead after a repeat failure, one bad spot could skip 110 m of trail. | 21 stations by rule, at most 40 m apart. Measured here: all ride to the finish (Appendix A.1). |
| 11 | B | Azimuth 180 degrees is behind the bike and 90 degrees is the side view. | In `camera.js` azimuth 0 is the drive side (+Z), 90 is the front (+X), -90 is the rear. | Presets are stated in the rig's convention. The heading adds to the azimuth; checked algebraically against `basis()` and `Ry(psi)`. |
| 12 | B | Keys 1 to 5 choose cameras; Space brakes. | `keyboard.js` binds Digit1, 2 and 3 to `app.setMode` and Space to hop. | C cycles cameras. `setMode` refuses modes the scene does not offer. Space stays hop. |
| 13 | B | The top bar's view chips come from `app.scene.views`. | `topbar.js` builds a fixed `VIEWS` list and rebuilds the bar per layout. | Not done. The six existing views work as tracking views once azimuth is heading-relative. Trail cameras are chosen in the ride strip. |
| 14 | B | Hide the lever sliders, the pedal slider and the actions group on the trail by editing `controls-pane.js` and `kit.js`. | The widgets are shared by the Controls pane and the parts cards; the groups have no hooks to hide them by scene. | Not done. No pane edit. |
| 15 | B | A floating origin with `rig.shift()` and `space.onRebase()`. | Not needed for a 760 m world: single precision resolves 0.06 mm at 700 m. | Dropped, with the lap, the chunk cache and the lazy physics polyline. |
| 16 | Both | `main.js` calls the scene hook before every physics step. | `stepOnce()` steps the sim through `sim.settle()` on its own path. | `stepOnce()` calls `scene.beforeStep(seconds)` first. |
| 17 | Both | Brakes set for the settle stay set. | `reset()` emits `reset`, and `ui/index.js` answers with `kit.release()`, which zeroes both levers. | Harmless while running, because `beforeStep` writes the levers before the next `sim.step`. Item 16 covers frame stepping while paused. |
| 18 | Both | The studio ground view follows the active terrain. | `createTerrainView(sim.terrain)` samples one period at creation and keeps it. | It is created from the studio terrain object, not from the switching terrain, and hidden on the trail. |
| 19 | Both | The look can be saved and restored around the trail. | `applyTheme()` recolours the background, the fog and the studio ground whenever the theme changes. | `applyTheme()` returns early on the trail; the scene manager calls it again on exit. |
| 20 | Both | The trail terrain can share the `io` array the sim captured. | `terrain.js` allocates `io` inside `createTerrain` and has no option for one. `bike-sim.js` and `tyre.js` capture `terrain.io` once and call every other member through the terrain object. | `terrain.js` is not edited. The trail terrain takes `io` as an option and is given the studio terrain's array. The switching terrain exposes that same array. Both prototypes measured a bit-identical studio run through a forwarding terrain. |
| 21 | Both | The look switch is cheap. | Changing the fog type and the tone mapping changes the program key of every lit material, the bike's included, on entry and again on exit. | `compileAsync` runs behind the veil in both directions. |
| 22 | Both | `featureAt()` in `main.js` works on the trail. | It wraps x by `terrain.period`. The trail terrain's period is 1e9, so the wrap is the identity for x of 0 or more. | No edit. |

The repository moved while this plan was written. Between `d287cfe` and `6b701e8` (marked work in progress) `interact.js` gained a limit on how far a pull may lead the cranks. That code mixes `grab`, `target` and `sim.pointWorld`, all in sim space. Item 1 keeps those values in sim space and converts only the ray and the camera normal, so the new code is unaffected. Package W3 rebases its `interact.js` edit onto whatever that work becomes. `frame.js`, `shock.js` and `spec.js` also changed; the ride tests of section 12.1 are the guard against physics drift.

## 3. Decisions in one table

| Topic | Decision |
|---|---|
| Season, light | 5 October, about 08:45, peak colour. Sun elevation 20 degrees, ahead of travel and on the downhill side. |
| Rider | No figure. An 80 kg point mass at the rider position; the studio's rider marker is hidden on the trail. |
| Course | "Sap Run": 720 m, 62.1 m of descent, mean grade 8.6 percent, eight places, one seed (7). Finite. Ends in a hayfield. |
| Physics | The existing planar sim, unchanged, on a polyline built from the course. Sim x is distance along the trail. |
| Steering, lean | Drawn, not simulated. The trail steers; lean comes from speed and curvature. |
| Controller | Automatic rider: brake hold on a speed schedule, pedalling on gentle ground, cranks held level, optional body-movement couple. Default on, with a labelled switch. |
| Owner control | Cruise 5, 7 or 9 m/s, hold brake, hold pedal, Auto off for manual, every studio tool. |
| Failures | Push first, respawn second, respawn ahead on a repeat. 21 stations. |
| World | One `THREE.Scene`, one renderer, one sim. Trail objects live in one group. World records for the whole course are built once at first entry. |
| Canopy | Five tree archetypes in two levels of detail as instanced wood and leaf cards, from the proof of concept. |
| Light | Sun cookie thresholded by an openness map, height fog with sun tint, own sky, AgX-based grade. No post chain. |
| Cameras | Director by default: opening arc, chase, bar, wheel, side tracking, drone, locked-off. Any drag takes over into free orbit with no jump. |
| Entry | A chip on the canvas, the T key, and `?scene=trail`. Lazy `import()`; the studio pays nothing until then. |
| Tiers | Desktop, phone, low, chosen at entry; a trail-owned ladder steps down from there. |
| Existing files edited | `main.js`, `camera.js`, `interact.js`, `overlays.js`, `keyboard.js`, `ui/index.js`, `ui/topbar.js`, `css/bike.css`. Nothing in `src/model`, `src/physics`, `stage.js`, `quality.js`, the panes or the vendored three.js. |

## 4. The experience

### 4.1 What the owner should see

Five tests a viewer can apply without knowing how it is built.

1. Any paused frame looks like a Vermont hardwood forest in October: backlit gold canopy, a brown leaf floor, a darker tread with pale windrows, grey trunks, cream mist closing the distance. Brown carries the picture; lit orange and gold stay near a quarter of the frame (`REFERENCE.md` 9.3).
2. The bike reads at all times, although its frame is near black (`0x2b211d`).
3. It moves like a bike: the fork works within five seconds, the bike leans within forty, the rear wheel throws leaves, sun bars sweep over the frame.
4. It is a place: after one run the owner can name the sap lines, the birches and berms, the bridge and the view.
5. It holds its frame rate: 60 frames per second on an iPhone 13 class phone and never under 30 on a mid-range Android phone (targets, not measurements).

### 4.2 Art direction

| Item | Choice |
|---|---|
| World layout | +X is the mean direction of travel. +Y is up. +Z is the rider's right at heading zero, which is also the bike's drive side. The hillside falls toward +Z at 20 percent. The valley and the sun are on that side. |
| Sun | Elevation 20 degrees, azimuth 40 degrees from +X toward +Z. Direction to the sun `(0.720, 0.342, 0.604)`. Chase and bar views look into the glow; the opening shot is front lit. |
| Weather | Clear above, thin mist in the woods, a fog bank in the valley. |
| Corridor | Tread 0.6 m wide (0.45 m in the rock section, 0.9 m through the berms). Cleared corridor 1.5 m wide and 2.6 m high. Trunks bare to 6 m. Understory from 0.3 to 4 m, starting 1 m from the tread edge. |
| Trunk gates | A pair of large trunks 1.2 to 2 m from the tread edge every 12 to 20 m. |
| Sight line | The trail bends or drops out of view within 30 to 45 m. The longest straight is 30 m. |
| Frame colour shares | Mid browns 30 to 40 percent, lit orange and gold 18 to 28 percent, dark 8 to 33 percent, haze and sky 12 to 30 percent. A frame with more than 30 percent saturated orange and gold fails review. |
| Name | "Sap Run", blue square marker, a routed board on a maple at the start. |

The proof of concept frames are more saturated than these shares and their conifers read as cartoon cones. Pulling the picture toward brown and rebuilding the conifer are named tasks in section 11, not afterthoughts.

### 4.3 Entry

Three ways in, one code path: a chip on the canvas in the studio labelled "Ride the trail" (bottom left, above the dock), the T key, and `?scene=trail`.

1. A veil (a DOM layer in the mist colour `#f3ece0` with the trail name and a progress line) fades in over 0.25 s.
2. First entry only: `import('../trail/index.js')`, then generation in slices of 12 ms or less, then `renderer.compileAsync`. Targets behind the veil: 1.5 s on a laptop, 4 s on an iPhone 13 class phone, 8 s on a mid-range Android phone (estimates). Later entries reuse everything and take about 0.5 s (estimate).
3. Studio state is saved (section 9.7). Pins are cleared.
4. The terrain switches to the trail profile, rider mass is set to 80 kg, and the bike is placed at the start station with the brakes held and settled for 1.2 s.
5. The look switches. The tool becomes Orbit. The mode control is hidden.
6. The veil lifts and the first five seconds play.

If the import, the build or the compile throws, the veil shows one line ("The trail could not be loaded"), the studio stays as it was, and the chip remains. Entering and leaving use `history.pushState`, so the browser Back button returns to the studio and a copied address opens the trail.

### 4.4 The first five seconds

Times are from the moment the veil starts to lift. Ride timings are measured on the course prototype (`DESIGN_A.md` Appendix A).

| Time | On screen |
|---|---|
| 0.0 to 0.6 s | The bike stands on the trailhead pad, held on its brakes. The camera is 0.5 m high, 3.2 m ahead of the bike and 1.6 m to its right, looking back up the trail with a 38 degree lens (50 in portrait). The sun is behind the camera, so the drive side is fully lit. Behind the bike: a large sugar maple with the name board, blue sap lines from trunk to trunk, mist, two or three falling leaves. |
| 0.4 s | Brakes release. The cranks turn and the bike rolls toward the camera. |
| 0.4 to 3.4 s | The camera swings around the front wheel to behind the bike as it passes: radius 3.2 to 4.6 m, height 0.5 to 1.6 m, lens 38 to 60 degrees, eased. The light turns from front light to back light during the move. |
| 4.6 s | The front wheel reaches the first roots (five roots of 20 to 39 mm at 9 to 11.5 m; measured 4.22 s after release). The fork works and the rear tyre kicks leaves toward the camera. |
| 5.0 s | Speed 4.2 m/s and rising (measured). |

In portrait the opening keeps the bike in the lower 40 percent of the frame.

### 4.5 The run

Times are for cruise 7 m/s, measured on the prototype with the automatic rider. s is metres along the trail.

| # | Place | s (m) | Time (s) | What is seen | Main shots |
|---|---|---|---|---|---|
| 1 | Sugarbush | 0 to 110 | 0 to 19 | Old sugar maples 5 to 6 m apart, open floor, blue sap lines at 1.2 m with a black main line along the downhill edge, one line overhead at 2.8 m. Gentle S bends, a dip at 82 to 89 m. | Opening arc, chase, side tracking 40 to 75 m |
| 2 | Stone wall and rollers | 110 to 190 | 19 to 31 | A pole stand. A tumbled stone wall across the slope with a 2 m gap at 122 m. Three rollers at 134 to 149 m. | Locked-off at the wall, bar camera |
| 3 | Birch berms | 190 to 300 | 31 to 47 | White trunks, yellow leaves, thinner canopy. Three linked berms of 9 to 10 m radius, then a wider left. Lean reaches 27 degrees (measured). | Drone, low on the outside of berm 3 |
| 4 | Roots and rocks | 300 to 390 | 47 to 60 | The steepest sustained grade, 13.5 percent. Narrow tread, a root web, two rock gardens (rocks 40 to 78 mm), a log water bar, mossy boulders. Fork travel reaches 132 of 150 mm (measured). | Wheel camera, chase |
| 5 | Hemlock ravine and bridge | 390 to 480 | 60 to 73 | The light drops. Dark hemlocks, needle duff. The grade eases to 3 percent and the bike crosses a 6 m plank bridge lying in the one pool of sun. | Bar camera, locked-off from the brook bed |
| 6 | Ledge and vista | 480 to 560 | 73 to 85 | The trees on the downhill side stop. A 6 m rock slab at 30 percent faces the sun, the fog bank and three ridge layers, with a red barn and a white steeple in the valley. A 300 mm ledge drop at 540 m. | High chase, locked-off across the ledge |
| 7 | Flow | 560 to 660 | 85 to 99 | Big maples on an old woods road. Bends of 29 m radius, three rollers, a gust that releases a shower of leaves. | Chase, side tracking against the light |
| 8 | Hayfield | 660 to 720 | 99 to 109 | Through a second wall gap into a mown field. The bike brakes to a stop at 712 m. | Locked-off in the field, looking back |

Run time to standstill: about 145 s at cruise 5, 109 s at cruise 7, 94 s at cruise 9 (measured).

### 4.6 What the owner can do while riding

Nothing is modal. It is the same sim and the same app object, so every studio control that still makes sense keeps working.

| Action | Touch | Keyboard | Effect |
|---|---|---|---|
| Watch | none | none | The director cuts between shots. After 4 s without input the chrome fades; any touch brings it back. |
| Take the camera | drag on empty space, pinch, two-finger drag | mouse drag, wheel | Free orbit around the moving bike, from the current pose with no jump. A chip reads "Director paused. Resume". The director resumes after 10 s without camera input, unless a camera was chosen by name. |
| Choose a camera | camera chip (cycles Director, Chase, Bar, Wheel, Orbit) | C | Fixed until changed. |
| Named studio views | view buttons | as today | Heading-relative orbit presets: "drive side" stays the drive side as the trail turns. |
| Speed | cruise chip: 18, 25, 32 km/h | [ and ] | Cruise 5, 7 or 9 m/s. Bends and features still slow the bike. |
| Brake | hold the left thumb button | S, Down | Levers at least 0.3 front and 0.8 rear on top of the automatic value. |
| Pedal | hold the right thumb button | W, Up | Raises the target by 2 m/s while held (limit 9.5 m/s). |
| Ride it manually | Auto switch off | Q | The rider stops writing brake and crank values. Keys, thumb buttons and the Ride sliders act directly, as in the studio. The trail still steers. The stop at the end stays automatic. |
| Slow motion | hold the Slow button | hold X | Time scale 0.2 while held. Leaves and spray slow with it. The existing 1/4 and 1/10 buttons also work. |
| Pause | Pause button | P | The sim stops and the forest freezes with leaves in the air. The camera stays free. |
| Drag, pin, impulse | the tools | same | As in the studio, including under lean. The body-movement couple fades out while the owner holds the bike. |
| Select a part | tap, or the Parts pane | same | Selection and focus as in the studio. Focus switches the camera to Orbit. |
| Suspension, tyres, rider mass | Controls pane | same | Live. |
| Respawn | Reset button | R | Back to the last station passed. |
| Leave | "Studio" chip | T, browser Back | Section 4.8. |

The ride strip is one row above the dock: Brake (56 px circle, left edge), camera chip, cruise chip, a settings chip, Pedal (56 px circle, right edge). The settings chip opens a small sheet with three switches: Auto rider, Rider body movement, Director. A Slow button sits above the Brake button. A readout at the top left shows speed and two bars for fork and shock travel. In phone landscape the two thumb buttons sit at the lower corners and the chips move to the top right. Steer keys (A, D, left, right) do nothing on the trail.

### 4.7 The end of the run

The course is finite and does not loop. A loop needs a climb, and the sim stalls on climbs (`CODEMAP.md` 3.2).

- The finish brake stops the bike at 712 m. The physics profile continues level to 800 m so an overshoot has ground under it.
- The field shot holds for 3.5 s. An end card shows the trail name, 720 m, 62 m of descent and the run time, with two buttons: "Ride again" and "Studio".
- With the director on and no input for 6 s, the veil closes and the run restarts from the top. Left alone, the page replays the descent.

### 4.8 Leaving

The veil closes, the terrain switches back, the saved mode, tool, time scale, rider mass, rider marker setting and camera view are restored, the look, the bike's materials and its shadow flags are restored, and the bike is reset at x = 0. The studio must then render the same pixels as before entry (a test). Trail resources are kept for a fast return, except on the low tier, where they are disposed.

## 5. The ride and the controller

### 5.1 What is simulated and what is drawn

| | Simulated | Drawn only |
|---|---|---|
| Speed, pitch, both suspension ends, tyre contact, wheel spin, cranks, chain, brakes | yes | |
| Height of the ground under each tyre, every root, rock, roller, the slab and the drop | yes | |
| Rider mass and where it sits | yes | |
| Plan position and heading on the hillside | | from the course |
| Lean in bends | | from speed and curvature |
| Bar turn | | from curvature |
| Body-movement couple (when its switch is on) | yes, as two forces on the frame | |

The sim is planar. Its x is horizontal distance along the trail and its y is elevation. The page states this in the settings sheet next to the body-movement switch: "Steering and lean follow the trail. Everything else is simulated."

### 5.2 The mapping from the sim to the world

One rigid transform per frame, written to `bike.root.matrix` with `matrixAutoUpdate = false`, and to the `space` object:

```
sRef       = 0.5 * (x of rear axle + x of front axle)
psi        = course.heading(sRef)                 positive to the left (toward -Z)
(X0, Z0)   = course.position(sRef)
simToWorld = T(X0, 0, Z0) * Ry(psi) * T(-sRef, 0, 0) * Lean(phi)
```

`Ry(psi)` maps sim +X to world `(cos psi, 0, -sin psi)`. World Y equals sim y. `Lean(phi)` is a rotation about the line through the two tyre contact points raised by 30 mm, so the tyres stay on the ground when the bike leans.

The bike is rigid along the tangent at `sRef`, so on a bend the contact patches sit outside the plan curve by `(L/2)^2 / (2R)`: 20 mm at the smallest radius of 9 m. The outside of a banked tread is its high side, so the error can only draw a tyre up to 5 mm into the dirt (20 mm times tan 15 degrees). It never floats.

```
phi   = -atan(v^2 * kappa / g)      kappa positive in a left bend; low-pass 0.25 s; limit +/-32 degrees
delta = atan(L * kappa)             bar angle; low-pass 0.15 s; at most 7.6 degrees at R = 9 m
```

Measured largest lean: 26.9 degrees at cruise 7 and 27.8 degrees at cruise 9, both in berm 3.

The bar angle is applied by replacing the view poses of `steer`, `forkLower` and `frontWheel` before `bike.apply(state)`. It eases to zero over 0.15 s while the owner holds a part, has a pin placed, or has paused. It is item 3 on the cut list.

### 5.3 The automatic rider

`src/trail/rider.js`. It runs before every physics step and writes `brakeFront`, `brakeRear`, `crankTorque` and the two forces of the body-movement couple.

```
s      = sRef
limit  = course.speedLimit(s + 0.3 * v)
target = min(cruise + boost, limit)                     boost = 2 m/s while Pedal is held, target at most 9.5
in a rough span (3 m before to 1 m after any roots or rocks): target = min(max(target, 6), limit)

e      = v - target
I      = clamp(I + 45 * e * dt, 0, 200)
T      = clamp(70 * e + I, 0, 700)                      brake torque wanted, N m
front  = clamp(0.4 * T / 350, 0, 0.25)                  lever, 0 to 1
rear   = clamp(0.6 * T / 350, 0, 0.6)
while Brake is held: front = max(front, 0.3), rear = max(rear, 0.8)

W      = (bike mass + rider mass) * g
pedal on  when T = 0, rear load > 0.2 W, front load > 0.07 W, grade < 10 %, e < -1.2
pedal off when T > 0, either load drops, or e > -0.4
crank  = clamp(30 * (-e - 0.2), 0, clamp(0.5 * (19 + rider mass), 8, 45)) * clamp((110 - cadence) / 40, 0, 1)
         slewed at +120 and -400 N m per second
otherwise crank = clamp(-6 * a - 0.6 * crankSpeed, -4, 4)     a = crank angle wrapped to +/-90 degrees

couple M = clamp(-700 * (pitch - slope - rest) - 220 * pitchRate, -250, 250) N m, times a fade
           applied as +/- M / (2 * 0.5 * max(0.3, cos pitch)) on the frame at x = +/-0.5 m
           fade goes to 0 over 0.3 s while the owner holds the bike and back to 1 over 0.3 s after
```

The speed schedule is a table built once by the course:

```
bend limit    v = sqrt(g * tan(25 deg) / |kappa|)        6.4 m/s at R = 9 m, 7.9 at 13.8 m, 11.4 at 28.6 m
feature caps  slab and approach, 496 to 511 m: 6.0 m/s; ledge, 530 to 542 m: 6.5; rock section, 318 to 380 m: 7.5
finish        0 for s >= 712 m
backward pass v(s) <= sqrt(v(s + ds)^2 + 2 * 1.8 * ds)   braking never needs more than 1.8 m/s^2
```

Measured on the prototype (`designA_work/ride-course.mjs`): 72 of 72 runs finish and stop within 0.1 m of 712 m (12 seeds, cruise 5, 7 and 9, couple on and off). The couple's mean moment is about 20 N m and it is at its cap for under 1 percent of frames; with it the fork bottoms on fewer frames. Rider masses of 0, 50, 100 and 120 kg finish at cruise 7. Cruise 4 came within 0.25 m/s of stalling, so 5 m/s is the lowest cruise offered.

`steerTarget` is left at `null` on the trail. `CODEMAP.md` found that a non-zero target swings the bars when the front wheel unloads.

### 5.4 Where ride input goes

| Input | Auto on | Auto off |
|---|---|---|
| W, S, arrows, thumb buttons | `keyboard.setSink` delivers `{ pedal, brake }` to the rider's intent. `sim.controls` is not written by the keyboard. | The sink is cleared. The keyboard writes `sim.controls` as in the studio. |
| Ride sliders in the Controls pane | Overwritten by the rider at every step; they show what the rider is doing. | Direct, as in the studio. |
| Cruise chip, [ and ] | Sets `rider.cruise`. | Disabled. |
| Finish | Speed schedule. | From 700 m the session applies the finish brake whatever the owner does. |

The thumb buttons call the existing `app.drive(control, down)`, so keys and buttons share one path in both modes. Auto changes only by its switch and the Q key.

### 5.5 Session: spawn, stall, crash, respawn, finish

`src/trail/session.js` owns the phases.

```
settling -> riding <-> pushing
              |  ^
              v  |
           tumbling -> fading -> settling
riding -> finished
```

| Event | Detection | Response |
|---|---|---|
| Spawn | Entry, Reset, respawn, "Ride again" | Levers to 0.4 and 0.6, `sim.reset({ mode: 'upright', x: station })`, `sim.settle(1.2)`, `rider.arm()` (a reset drops the couple's two forces). Brakes release 0.4 s later. |
| Stall | Under 0.3 m/s for 2 s before 700 m, not paused, the owner not braking and not holding the bike | Push: a force on the frame along the trail, ramped to 300 N over 0.4 s, raised to 450 N after 1.2 s, removed when the bike passes 1.5 m/s. If it has not after 2.5 s, respawn at the next station ahead. |
| Crash | Pitch more than 60 degrees from the local slope for 0.2 s; a contact on a body other than the tyres for 0.3 s; `sim.faults` rises; any non-finite state | The camera cuts to a wide view 6 m to the downhill side. The physics runs on for 1.2 s. The veil closes over 0.4 s. Respawn at the last station at least 5 m behind. A toast names the place. |
| Same place twice | A second stall or crash within 30 m of the last one | Respawn at the next station ahead. |
| No progress | Under 20 m gained in 15 s while riding, not paused and not held | Treated as a stall. |
| Owner holds the bike | Drag spring active, a pin on a bike body, or Brake held | Stall timer and progress watchdog suspended. |
| Finish | s of 700 m or more and speed under 0.3 m/s for 0.5 s | Phase `finished`; the end card follows. |

Stations are generated by rule in the course: on ground with no feature from 2.5 m behind to 6 m ahead, at most 40 m apart. For seed 7 they are at 0, 40, 74, 114, 154, 184, 218, 244, 284, 314, 348, 388, 424, 464, 496, 532, 572, 592, 632, 672 and 690 m.

Measured for this plan on the Design A prototype course, seed 7 (Appendix A):

- A respawn at each of the 21 stations rides to the finish: 42 of 42 at cruise 7 with the couple on and off, 21 of 21 at cruise 5 with the couple on.
- The owner's stand-in stops the bike with a brake hold at 175 points (every 0.5 m across all roots, rocks, the log, the sill, the slab, the ledge and the bridge), waits a second and lets go. With the couple on: 148 resume alone, 27 resume after one push, none need a respawn. With a single-stage 300 N push, 3 of the 175 fail in the first rock garden, which is why the second stage exists.
- With the couple off and a hold of 0.3 front and 0.8 rear: 155 resume alone, 17 after one push, and 3 pitch over after release near the roots at 356 to 360 m. Those three end in a respawn, which is the intended path.

Stopping the bike on a rock to look at the suspension is what the owner will do, so that case has to work without a veil. It does in 175 of 175 trials with the couple on.

## 6. Trail generation and the shared data structure

### 6.1 Authored tables, generated detail

`src/trail/course-data.js` holds three tables. `createCourse({ seed })` in `src/trail/course.js` turns them into one object that physics, ground, props, cameras, rider and tests all read. Nothing else contains a trail number. The seed decides only where each root lies in its span, the size of each rock, and (through `scatter.js`) tree positions and leaf colours.

**Plan.** Arcs as length in metres and heading change in degrees (positive is left). Curvature is smoothed with a 4 m moving average; heading and position are its integrals on a 0.05 m grid.

| Place | Arcs |
|---|---|
| Sugarbush | 14, 0; 30, +18; 36, -30; 30, +22 |
| Wall and rollers | 20, -10; 30, 0; 30, +25 |
| Birch berms | 10, 0; 11, -65; 14, 0; 12, +75; 14, 0; 11, -70; 12, 0; 12, +50; 14, -15 |
| Roots and rocks | 20, +20; 25, -35; 25, +30; 20, -15 |
| Ravine | 25, -20; 20, 0; 25, +35; 20, -15 |
| Ledge | 22, -40; 10, 0; 22, +55; 12, 0; 14, -15 |
| Flow | 25, +35; 30, -60; 25, +45; 20, -20 |
| Field | 30, -12; 30, +12 |

Measured on the prototype: heading stays between -40 and +35 degrees, the smallest radius is 9.0 m, world X increases strictly along the course, the end is at X = 692 m and Z = 1.4 m, and Z stays between -19 and +13 m.

Rules the plan must keep, each a test: heading within 50 degrees (X stays monotonic, so the ground mesh cannot fold and light and fog can be functions of world position); radius 8.5 m or more; no straight over 30 m.

**Elevation.** Spans with a grade, smoothed with a 3 m moving average and integrated.

| s from, to (m) | Grade | Note |
|---|---|---|
| -40 to 0 | 0 | Trailhead pad |
| 0 to 6 | 4 % | Roll-off |
| 6 to 110 | 9 % | Sugarbush |
| 110 to 190 | 8 % | Wall, rollers |
| 190 to 300 | 7 % | Berms |
| 300 to 390 | 13.5 % | Roots and rocks |
| 390 to 422 | 11 % | Into the ravine |
| 422 to 444 | 3 % | Brook and bridge |
| 444 to 480 | 9 % | Out of the ravine |
| 480 to 504 | 11 % | Toward the ledge |
| 504 to 510 | 30 % | Rock slab |
| 510 to 540 | 11 % | |
| 540 to 543.5 | 20 % | Landing of the drop |
| 543.5 to 560 | 10 % | |
| 560 to 660 | 6.5 % | Flow |
| 660 to 690 | 5 % | Field |
| 690 to 720 | 1.5 % | Run-out |
| 720 to 800 | 0 | Overshoot |

Measured: total drop 62.1 m, mean grade 8.6 percent, no uphill sample in the smoothed grade.

**Features.** All inside the envelope the bike survives without help (`CODEMAP.md` 6.3). Roots and rocks only where the grade is 8 percent or more.

| s (m) | Feature | Size |
|---|---|---|
| 9 to 11.5 | First roots | 5 roots, 20 to 39 mm high, 60 to 120 mm long |
| 58 to 62 | Roots | 7 |
| 82 to 89 | Dip | 0.25 m deep, 7 m long |
| 122 | Stone wall gap | one 40 mm sill stone |
| 134 to 149 | Rollers | 3 waves, 5 m long, 0.2 m high |
| 192 to 194.5 | Braking bumps | 6 ripples, 20 mm, 0.45 m apart |
| 200 to 211, 225 to 237, 251 to 262 | Berms right, left, right | radius 9.7, 9.2, 9.0 m; then a left of 13.8 m |
| 306 to 310 | Root web | 8 roots |
| 322 to 331 | Rock garden | 12 rocks, 40 to 78 mm high, 0.18 to 0.4 m long |
| 345 | Log water bar | 65 mm |
| 356 to 360 | Roots | 6 |
| 370 to 377 | Rock garden | 9 rocks |
| 400 to 403 | Hemlock roots | 5 |
| 432 to 438 | Plank bridge | deck 6 m long, 0.9 m wide, 0.1 m above the grade line, 0.6 m ramps |
| 504 to 510 | Rock slab | 30 % for 6 m, a 50 mm step off its lower edge |
| 540 | Ledge drop | 300 mm vertical, landing at 20 % for 3.5 m |
| 600 to 615 | Rollers | 3 waves, 5 m, 0.2 m |
| 712 | Stop | |

Shapes, used by the physics profile and by the meshes alike:

```
root, rock, log, sill, ripple:  y = 0.5 * h * (1 + cos(pi * (s - c) / hw))   for |s - c| < hw; the maximum where they overlap
roller, dip:                    y = 0.5 * amp * (1 - cos(2 pi (s - s0) / wl))
bridge deck:                    y = h * smoothstep over a 0.6 m ramp at each end
step (ledge, slab edge):        a vertical face of height h at s
```

### 6.2 The course object

This is the one structure that feeds both physics and rendering. All arrays are created once and never mutated. Tables are on the grid `s_i = sMin + i * ds`.

```js
// src/trail/course.js   (pure, no three.js)
createCourse({ seed = 7 } = {}) -> {
  seed, name: 'Sap Run',
  length: 720, finish: 712, sMin: -40, sMax: 800, ds: 0.05, n: 16801,

  tables: {                 // Float64Array(n) each
    kappa,                  // curvature, 1/m, positive in a left bend
    psi,                    // heading, rad, positive to the left
    X, Z,                   // world position of the centre line, m
    gradeLine,              // elevation of the smoothed grade spans only, m
    smooth,                 // gradeLine + rollers + dip + bridge deck and ramps, m (continuous)
    bank,                   // tread bank angle, rad
    halfWidth,              // tread half width, m
    limit,                  // speed limit, m/s
  },
  steps:    [{ s, h }],     // vertical faces: { 510, 0.05 }, { 540, 0.30 }; height lost at s
  bumps:    Float64Array,   // 5 per bump: c (m), hw (m), h (m), skew (rad across the trail), kind (0 root, 1 rock, 2 log, 3 sill, 4 ripple)
  features: [{ type, label, x0, x1 }],   // spans, in the shape terrain.features uses; also read by the rider and the director
  places:   [{ id, label, s0, s1, zone }],
  stations: Float64Array,   // respawn points, m
  zones:    { ... },        // presets of 7.1, by id

  // plan
  heading(s), curvature(s), position(s, out2),
  toWorld(s, d, out3),                    // d positive to the right; y from surface(s, d)
  fromWorld(X, Z, out2) -> [s, d],        // exact for |d| < 8 m

  // elevation, in increasing detail
  gradeLine(s),                           // camera anchor and slope reference
  macro(s),                               // lerp(smooth, s) - sum of h over steps with step.s <= s
  profile(s),                             // macro(s) + bumps: what the tyres ride, at d = 0
  grade(s), slope(s),                     // slope = -atan(grade), rad
  profilePoints() -> Float64Array,        // [s0, y0, s1, y1, ...] for the physics polyline; two points share s at a step

  // across the trail and beyond
  surface(s, d),                          // macro(s) + cross-section, |d| <= 4 m
  groundY(X, Z),                          // anywhere in the world
  density(X, Z),                          // canopy density 0 to 1
  zoneAt(s, out),                         // blended zone preset at s
  surfaceKind(s),                         // 'leaves' | 'loam' | 'rock' | 'plank' | 'grass'

  speedLimit(s),
  simToWorld(sRef, lean, out16),          // column-major 4x4 of section 5.2
}
```

Who reads what:

| Consumer | Reads |
|---|---|
| Physics polyline (`profile-terrain.js`) | `profilePoints()`, `features` |
| Rider and session | `speedLimit`, `grade`, `slope`, `features`, `stations`, `finish` |
| Pose | `heading`, `curvature`, `position`, `simToWorld` |
| Ground mesh (`ground-data.js`) | `macro`, `surface`, `groundY`, `steps`, `surfaceKind`, `zoneAt` |
| Feature meshes (`features.js`) | `bumps`, `steps`, `features`, `toWorld`, `macro` |
| Scatter | `density`, `groundY`, `fromWorld`, `zoneAt`, `places` |
| Cameras | `toWorld`, `gradeLine`, `heading`, `groundY`, `places` |
| Atmosphere | `density` (openness map), `zoneAt` |

### 6.3 The physics polyline

`src/trail/profile-terrain.js` is the port of `work/profile-terrain.mjs` with one addition: an `io` option.

```js
createProfileTerrain({ points, features = [], period = 1e9, io = null }) -> terrain
```

It returns the terrain interface of `src/physics/terrain.js`: the same twelve members (`period`, `features`, `height`, `normal`, `sample`, `profile`, `sdf`, `ceiling`, `io`, `sdfIO`, `flatOverIO`, `ceilingIO`) with the same arguments. A contract test compares the member names of the two.

`profilePoints()` spacing is adaptive: 5 mm within 20 mm of any bump and 50 mm of a step; 50 mm on rollers, ramps and within 2 m of a grade change; 250 mm elsewhere. Measured: 7,642 points (122 KB) against 160,004 at a uniform 5 mm, worst height error 0.5 mm, and an identical ride (110.7 s, fork 134 mm, shock 36.2 mm).

### 6.4 The ground away from the centre line

```
hill(X, Z)   = E(X) - 0.20 * (Z - Zc(X)) + n(X, Z)
               E(X), Zc(X): elevation and Z of the centre line at that X (single valued because X is monotonic)
               n: two octaves of value noise, 0.35 m at 18 m and 0.12 m at 5 m, faded to zero within 2.5 m of the trail
(s, d)       = fromWorld(X, Z)
groundY      = mix(surface(s, d), hill, smoothstep(0.6, 2.5, |d|))
               minus the brook channel: 1.0 m deep, 3 m wide, crossing the trail at s = 435 and running toward +Z
```

`surface(s, d)`:

- Within the tread half width, a plane through the centre line tilted by `bank(s) = clamp(0.6 * atan(limit^2 * kappa / g), -15 deg, 15 deg)`. At d = 0 the height is exactly `macro(s)`.
- A berm wall on the outside of a bend from 0.45 m to 1.2 m, up to 0.6 m high, where the radius is under 14 m.
- A cut bank of 0.2 to 0.4 m on the uphill side and a fill slope on the downhill side.

### 6.5 Keeping physics and picture in agreement

| Layer | Physics | Picture | Rule |
|---|---|---|---|
| Grade, rollers, dip, slab, ledge, ramps | polyline from `profilePoints()` | ground rows from `macro(s)`; a doubled row at each step makes the vertical face | Rows every 0.5 m, every 0.25 m inside rollers, the dip, ramps and slab ends |
| Roots, rocks, log, sill, ripples | the same polyline, bumps included | instanced meshes built from `bumps` with the same raised cosine | The exact section is kept for |d| of 0.15 m or less. A root lying at a skew angle gets its own half width times the cosine of that angle. Rock surface noise is zero within 60 mm of the wheel line. |
| Bridge | the raised deck in `smooth` | plank meshes; plank tops are the deck height | Gaps of 20 mm are drawn and not simulated |
| Plan position, heading, lean | not known to the physics | `simToWorld` | Section 5.2 |

Bounds, each a test (section 12): polyline against `profile(s)` within 1 mm; ground row sampler against `macro(s)` within 3 mm away from step faces; bump mesh tops against the bump function within 1 mm; in the browser, 200 rays cast straight down on the wheel line against the real meshes within 5 mm of `sim.terrain.height(s)`.

## 7. Scene layers

The rendering techniques are those chosen and prototyped in `TECH.md`. This section states what is built, with numbers.

### 7.1 Zones

Presets blend over 15 m at boundaries. Stand figures are from `REFERENCE.md` 1.3.

| Zone | Places | Stand | Species by stem count | Understory | Openness | Fog transmittance | Exposure |
|---|---|---|---|---|---|---|---|
| Sugarbush | 1 | 300 to 500 trunks per hectare, spacing 4.5 to 6 m, canopy 22 to 28 m, first branch 9 to 14 m | sugar maple 80 %, beech 10 %, yellow birch 5 %, ash 5 % | sparse: maple seedlings, few ferns | 0.40 | 0.45 at 70 m | 1.0 |
| Hardwood slope | 2, 4, 7 | 800 to 1,500 per hectare, spacing 2.5 to 3.5 m, canopy 16 to 22 m | sugar maple 45 %, beech 20 %, yellow birch 15 %, red maple 8 %, ash 5 %, paper birch 4 %, hemlock 3 % | full: beech thickets every 20 to 40 m, maple saplings, striped maple, gold ferns | 0.35 | 0.45 at 60 m | 1.0 |
| Birch stand | 3 | 400 per hectare over the berms, pole density around it | paper birch 50 %, red maple 20 %, sugar maple 10 %, aspen 10 %, pine 10 % | ferns and grass | 0.55 | 0.45 at 70 m | 0.95 |
| Hemlock ravine | 5 | dense | hemlock 60 %, yellow birch 15 %, sugar maple 10 %, beech 10 %, spruce 5 % | almost none; needle duff, moss, hobblebush by the brook | 0.12 | 0.45 at 40 m | 1.15 |
| Ledge | 6 | pole stand uphill; no trees on the downhill side from 490 to 545 m | as hardwood slope | low shrubs, bare rock | 0.80 | 0.80 at 60 m | 0.90 |
| Field | 8 | forest edge, then none | red maple, birch, old roadside sugar maples | mown grass | 1.0 | 0.85 at 60 m | 0.85 |

Fog density is `sqrt(-ln T) / distance` for the squared-exponential form. Fog density and exposure follow the camera's zone, low-passed over 1.5 s.

### 7.2 Trees

`course.density(X, Z)` is the zone density times three masks: the corridor (zero within 0.9 m of the centre line plus the trunk radius), camera lanes (the side-tracking lanes of places 1 and 7 and a clear radius around each authored camera position), and openings (the vista window, the field, the thinned birch clearing).

`scatter.js` places trees by rejection sampling against that field, in clumps of 2 to 5 with gaps of 6 to 10 m, and adds the trunk gates. About one tree in ten leans 5 to 15 degrees. One snag per 20 to 30 trees and one fallen trunk per 50 m of trail, never across the corridor.

| Archetype | Used for | Notes |
|---|---|---|
| Mature sugar maple | sugarbush, gate trees, woods road | Furrowed grey bark, 40 to 70 cm, buttress flare, crown from 9 m, gold and orange cards |
| Hardwood pole | maple, red maple, ash | 10 to 35 cm; instance colour picks gold, orange, scarlet (5 to 10 % of crowns) or still green (10 to 30 %) |
| Beech | beech, and saplings in the understory | Smooth pale bark; copper leaves held low |
| Birch | paper birch, yellow birch, aspen | Leans more; yellow cards |
| Conifer | hemlock, spruce, pine | Rebuilt: five to seven drooping tiers of dark cards, irregular outline, foliage to the ground on small trees |

Each archetype has two levels of detail, each one wood `InstancedMesh` and one leaf-card `InstancedMesh`: 20 draw calls. Leaf cards are an unlit `ShaderMaterial` with crown-outward normals, ambient occlusion toward the crown centre, a translucency term toward the sun, and alpha to coverage on the 4x multisampled canvas (`TECH.md` 2.4).

Records: about 6,000 trees for the whole course (estimate) in a band 60 m wide at full density that thins with distance, 32 bytes each, sorted by X. Each record carries a priority in 0 to 1 from a hash. Instance buffers hold the trees with X between 60 m behind the bike and the tier's far distance ahead, and are refilled when the bike crosses a 20 m cell. A density of 0.7 keeps records with priority under 0.7, so a ladder step never moves the trees that remain. Cards are in random order inside a crown, so a card fraction is a draw range.

### 7.3 The eye-level band and the floor

- Beech saplings in thickets of 10 to 40 stems, copper.
- Sugar maple saplings, 0.3 to 3 m, yellow, one per 2 to 4 square metres in gaps.
- Striped maple, few, large pale leaves.
- Hay-scented fern in gold and rust at tread edges and in gaps; Christmas fern in green as an accent.
- Hobblebush in pink and maroon by the brook only.

Rules from the proof of concept shots: nothing taller than 0.4 m within 1 m of the tread edge; no fern on the tread; fern cards at most 0.6 m tall and never a single flat card facing the camera; the side-tracking lanes clear of saplings for 7 m.

The floor is continuous leaf litter with a darker tread and pale windrows at the tread edges. The tread centre carries a 0.5 m strip of pale leaf dust (`#bfae82` at 25 percent), the lightest thing under the bike. Needle duff replaces litter in the ravine. Mossy boulders sit beside the tread in places 4 and 6. The ground material blends seven splat weights (litter, loam, leaf dust, moss, rock, needle duff, grass) from the zone and from d.

Ground mesh: 40 chunks of 20 m from -40 to 760 m. Each row has 17 columns in trail coordinates at d = 0, +/-0.15, 0.35, 0.6, 0.9, 1.4, 2.2, 3 and 4 m, then 7 columns on each side that continue from the +/-4 m edge along world Z at 2, 5, 10, 18, 30, 50 and 80 m beyond it. Columns along Z cannot cross while the heading stays within 50 degrees. About 2,400 to 3,500 triangles per chunk and 110,000 in total (estimate); seven to nine chunks in view.

### 7.4 Features and props

| Item | Where | Build | Draw calls, triangles (estimates) |
|---|---|---|---|
| Roots, rocks, log, sill | from `bumps` | Section 6.5 | 2; 6,000 |
| Slab and ledge rock | 504 to 510 m, 540 m | Ground rows with the rock splat, plus instanced ledge blocks beside the wheel line | 1; 800 |
| Bridge | 432 to 438 m | 30 planks of 0.18 by 0.9 m with 20 mm gaps, two log stringers, no rails; `#e5d7c0` weathering to `#a9a499` | 2; 600 |
| Sap lines | 0 to 110 m, within 25 m of the trail | About 120 lateral lines between maple trunks at 1.2 m with 0.15 m of sag, blue `#4b84b1`, 18 mm thick and never thinner than 1.5 pixels (width expanded in the vertex shader); a black main line on the downhill edge; one overhead crossing at 46 m at 2.8 m | 1; 2,000 |
| Stone walls | 122 m and 662 m, across the slope, 80 m visible each, 2 m gap | Instanced stones of 0.2 to 0.6 m; wall 0.76 m high, 0.96 m wide, tumbled, moss and leaves on the uphill side | 1; 10,000 |
| Name board, blazes | Board at 2 m on the first maple; blue blazes about every 80 m | A 256 by 128 canvas texture | 1; 100 |
| Brook | Crosses at 435 m | A strip mesh in the channel, scrolling normal noise, sky reflection `#a9bedd`, amber shallows `#826136` | 1; 400 |
| Valley | Seen from 490 to 560 m and from the field | Section 7.5 | 2; 500 |
| Sugarhouse | 30 m uphill at 70 m | Board shed, metal roof, stacked wood | 1; 300 |

Never all visible together. Typical addition to the scenery counts: 9 draw calls and 20,000 triangles; worst case 12 and 24,000 (estimates).

### 7.5 Light, sky and atmosphere

| Element | Value (starting points for the art pass) |
|---|---|
| Sun | Direction of 4.2, colour `#ffd9a0`, intensity set so sunlit litter is about 4 times as bright as shaded litter |
| Sky and bounce | Hemisphere light, sky `#b3ccea`, ground `#9f6c31` |
| Environment | A PMREM made once at entry from a small generated scene (sky gradient, warm canopy band, brown floor), so the clear coat reflects canopy and sky |
| Canopy shadow | A sun cookie projected along the sun direction and multiplied into the direct light of every lit material, the bike's included (`atmosphere.attach(material)`) |
| Openness | The cookie's threshold comes from an openness map: `density` blurred over 6 m and inverted, in a 256 by 64 single-channel texture covering X from -40 to 760 m and Z from -96 to 96 m. One analytic disc (centre, radius 3.5 m, soft edge) adds the sun pool on the bridge. Sunlit ground therefore follows the trees |
| Bike shadow | The existing shadow light: box +/-3.2 m, light 45 m up the sun direction, near 1, far 90, bias -0.0004, normal bias 0.03, radius 2.5 texels, target snapped to whole texels. Casters: the bike only. Map size by tier |
| Contact | Two soft dark ellipses under the tyre contact points in the ground shader, stretched along the sun azimuth, fading out by 0.3 m of wheel height |
| Fog | Exponential height fog, base `#f3ece0`, sun-side tint `#ffe9b8`, density by zone |
| Sky | A sky triangle: gradient from `#4a85df` at the zenith to the fog colour at the horizon, sun disc and bloom, three ridge lines (`#b58d6d`, `#797c8d`, `#9fafbe`). Below the horizon it draws a canopy carpet (`#b1882b`, `#a3652b`, `#475f3f`) fading to the fog colour, which closes the cream band seen in the proof of concept |
| Valley | A fog bank sheet `#f0f2e8`, hayfield patches `#5a7936`, a red barn `#c55438`, a white church with a spire `#e6e6e6`, unlit and fog-free in hand-set hazy colours. The group is positioned each frame at `camera + (truePosition - camera) * k` and scaled by k, with k chosen so it sits 300 m away. Direction and angular size are those of the true distance (500 to 900 m) and the depth stays inside the far plane |
| Light shafts, mist | Five additive sheets toward the sun, strongest in places 1 and 7 and at the bridge; two or three soft sheets over the brook and the field |
| Grade | AgX base, saturation 1.08, slight S contrast, warm highlights and neutral-cool shadows, through `CustomToneMapping`. ACES is not used on the trail because it turns the orange canopy yellow |
| Camera planes | Near 0.05 m, far 400 m on the trail (studio: 0.02 and 200) |

Global shader edits are two string replacements made once when the trail modules load: the `FOG_EXP2` branch of the fog chunk and the `CustomToneMapping` body. The studio uses linear fog and ACES and compiles the same programs as before. Each replacement asserts that it changed the text.

### 7.6 Motion

| Element | Build | Count: desktop, phone, low |
|---|---|---|
| Wind | Whole-tree sway by height squared plus card flutter, in the vertex shader | all cards |
| Falling leaves | Instanced quads moved in the vertex shader, recycled around the camera; a gust at 620 m triples the rate for 4 s | 140, 100, 60 |
| Tyre spray | Instanced quads in a ring buffer, written once at spawn and integrated in the vertex shader. Rate at the rear contact proportional to speed times (1 + 3 times lateral acceleration in g + brake lever). Leaves on litter, dark crumbs on loam | 96, 64, 32 |
| Dust | Soft blended puffs on the slab and the field track | 12, 8, 0 |
| Fern wake | Cover cards bend away from the bike within 1.5 m by up to 0.12 m, scaled by speed | all cover |

One clock drives all of it and advances with sim time, so pause freezes the leaves and slow motion slows them.

### 7.7 Making the dark bike read

1. The sun is ahead of the bike in the riding views, so tubes and tyres carry a lit edge.
2. On the bike only, the cookie value is `max(cookie, 0.35)`. In deep shade the bike keeps a third of its sun.
3. The pale tread strip, the windrows and the mist behind are lighter than the frame in every riding view.
4. Shadow map, contact ellipses and spray tie it to the ground.
5. The generated environment map gives the clear coat something warm to reflect.

Check: the luminance ratio between a ring around the bike and the bike's silhouette is 1.6 or more in every standard still (section 12.2).

### 7.8 Palette

Targets for the final image in sRGB, from `REFERENCE.md` 9.1. Albedo is tuned until stills land on them.

| Element | Lit | Shade |
|---|---|---|
| Maple canopy, gold | `#e1b53c` | `#a67917` |
| Maple canopy, orange | `#cc9432` | `#a3652b` |
| Red maple | `#c40f10` | `#a8573a` |
| Birch and understory yellow | `#e8ba58` | `#d4bb2f` |
| Still green | `#7b6d0f` | `#475f3f` |
| Beech copper | `#9b653a` | `#825834` |
| Hemlock | `#456756` | `#2d3018` |
| Sugar maple bark | `#8d867c` | `#5f584a` |
| Paper birch bark | `#e7ece7` | `#a8ada4` |
| Leaf litter | `#d29139`, `#bb7c44` | `#805a30`, deep `#351f05` |
| Fern, fall | `#daae67` | `#9c673b` |
| Moss | `#717e49` | `#4b6a34` |
| Granite | `#e5d7ca` | `#758183` |
| Stone wall | `#695d3b` | `#425452` |
| Tread loam | `#986f4c` | `#664d2f` |
| Tread leaf dust | `#bfae82` | `#887261` |
| Worn roots | `#d4baa7` | `#8a6f55` |
| Needle duff | `#daad84` | `#a57964` |
| New lumber | `#e5d7c0` | `#c8ab7b` |
| Brook | `#a9bedd` | `#826136` |
| Sap line | `#4b84b1` | |
| Barn, church | `#c55438`, `#e6e6e6` | `#7f3327` |
| Hayfield | `#5a7936` | `#576927` |
| Mist, sun tint | `#f3ece0`, `#ffe9b8` | |

All textures are drawn on canvases at entry (leaf atlas, four barks, litter, dirt, rock, cookie, noise, sign). No `ctx.filter`, which Safari lacks. Sizes: 1024 for the atlas and litter on desktop and phone, 512 on the low tier.

## 8. Cameras

`src/trail/shots.js` holds the camera math and the director table (pure, tested in node). `src/trail/cameras.js` applies a shot to `stage.camera` and hands over to the orbit rig. Fields of view are vertical. In portrait every shot widens by 10 to 15 degrees and keeps the bike in the lower 40 percent of the frame.

### 8.1 The cameras

| Camera | Position | Looks at | Lens | Notes |
|---|---|---|---|---|
| Chase | On the trail centre line 4.6 m behind `sRef`, 1.6 m above the grade line there, 0.25 m toward the outside of a bend. Portrait: 5.2 m and 1.9 m | A point on the trail 2.5 m ahead of the bike, 0.9 m up | 60; portrait 75 | It rides the cleared corridor, so it cannot hit a trunk. Its station follows `sRef - 4.6` with a 0.35 s lag, so the bike swings in the frame through bends. Higher and longer than a film chase because the saddle is empty |
| Bar | 1.55 m above the tread, 0.2 m behind the stem, pitched 10 degrees down; follows the bike's pitch and lean at 30 percent, low-passed 0.2 s | Straight ahead along the heading | 80; portrait 90 | Shows bar, stem, spacers, fork crown and the top of the front tyre. Needs no rider |
| Wheel | 0.45 m above the ground, 1.3 m to the downhill side of the front axle, moving with it | The front axle | 45 | Fork, rotor, tyre, leaves |
| Side tracking | 7 m to the downhill side, 1.2 m high, moving at bike speed along a lane kept free of trunks and saplings | The bike's centre | 35 | Sun behind the camera: the lit drive side. 3 to 5 s at a time |
| Drone | 12 m above and 8 m behind, looking down 55 degrees | The bike | 50 | Over the thinned birch clearing. Leaf cards within 3.5 m of the line from the camera to the bike shrink to zero in the card vertex shader (one uniform pair), so the canopy opens over the bike. On the low tier a high chase (3.2 m up, 6 m back) replaces it |
| Locked-off | Authored positions in `course-data.js`: wall gap, outside of berm 3, brook bed, uphill of the ledge, in the field | The bike, panning with a 0.15 s lag | 35 to 45 | Kept clear by the density masks |
| Orbit | The existing rig around the moving bike | The anchor of 8.3 | 40; portrait 52 | Section 8.3 |

On chase and bar: field of view plus up to 4 degrees between 5 and 9 m/s, and a shake of up to 4 mm at 9 Hz scaled by speed. Both are off when the system asks for reduced motion.

### 8.2 The director

A table keyed by position, so the sequence is the same at any cruise speed. Hard cuts. No shot is shorter than 2.5 s at cruise 9 (a test). A cut is delayed while both tyres are off the ground. Durations below are at cruise 7.

| From s (m) | Shot | About (s) |
|---|---|---|
| start | Opening arc (4.4) | 3.4 |
| 4 | Chase | 6 |
| 40 | Side tracking, sap lines behind | 5 |
| 75 | Chase, low over the dip | 6 |
| 112 | Locked-off on the stone wall, 2.5 m from the gap | 3.5 |
| 134 | Bar camera over the rollers | 8 |
| 190 | Drone over berms 1 and 2 | 8 |
| 246 | Locked-off low on the outside of berm 3; the bike passes within a metre | 3 |
| 266 | Chase out of the berms | 7 |
| 318 | Wheel camera through the first rock garden | 3 |
| 334 | Chase through the log, roots and second rock garden | 9 |
| 396 | Bar camera into the hemlocks | 4 |
| 420 | Locked-off in the brook bed, 5 m downstream, 0.6 m above the water | 4 |
| 446 | Chase out of the ravine | 7 |
| 494 | High chase (2.2 m up, 5 m back, 50 degrees) onto the slab | 4 |
| 520 | Locked-off 4 m uphill of the ledge, 0.5 m up, looking across the trail at the valley | 4 |
| 548 | Chase on the woods road | 8 |
| 600 | Side tracking from the uphill side, against the light, through the leaf gust | 6 |
| 644 | Chase to the wall | 3 |
| 664 | Locked-off in the field at 716 m, 3 m to the side, 0.8 m high, looking back at the tree line | 8 |

At cruise 7 the chase views take about 50 s of the 109 s run and the side-tracking shots 11 s. The remaining shots are ones where the empty saddle does not show or the bike is small.

### 8.3 Free orbit

The existing rig in `src/app/camera.js` with these additions. Every default leaves the studio as it is.

| Addition | Default | On the trail |
|---|---|---|
| `groundRef()` option, used by `minElevation()` and `pan()` in place of the constant ground at y = 0 | returns 0 | The grade line height under the anchor. Fixes the two failures on a descent measured in `CODEMAP.md` 2.6 |
| `update(dt, anchor, frame)` with `frame = { heading, vy }` | no frame: heading 0, vy 0 | The rig adds the trail heading, low-passed 0.4 s along the shortest arc, to its azimuth. `vy` is the anchor's vertical speed and removes the 0.55 s vertical lag on a steady descent |
| `limits({ maxDist, maxEl })` | 16 m, 88.5 degrees | 30 m, 75 degrees. The elevation cap bounds the worst card overdraw (`TECH.md` 2.5) |
| `adopt()` | not called | Sets the rig's current azimuth, elevation and distance from the camera's present position relative to the anchor, and its current pan from the present look point (clamped to the pan limit) with a pan goal of zero. Position is continuous; the look eases onto the bike |

Azimuth convention, as in the code: 0 is the drive side (+Z), 90 the front, -90 the rear, 180 the non-drive side. Chase-like orbit presets therefore use -90. The heading adds to the azimuth.

The orbit anchor on the trail is a point on the grade line at `sRef`, 0.85 m above it. The camera then moves along the smooth descent and the bike moves within the frame, so the suspension working over rocks shows against a steady picture. When a part is focused, the anchor is that part, as in the studio.

Keeping the camera out of things: the rig's floor clamp uses `scene.groundHeight`, which on the trail is `course.groundY` plus 0.25 m; with the rig's own 0.05 m margin the camera stays 0.3 m above the ground. `scenery.pushOut(position)` moves the camera out of trunk circles (radius plus 0.25 m, through a 4 m hash grid of the scatter's colliders) and boulders, low-passed 0.2 s. Leaf and fern cards within 1.2 m of the camera shrink to zero in the vertex shader.

### 8.4 Hand-over

- Any orbit, pan or pinch input: the camera becomes Orbit through `adopt()`; the lens eases to the orbit lens over 0.4 s. The director pauses.
- No camera input for 10 s: the director resumes at the shot for the current position, unless a camera was chosen by name.
- Selecting or focusing a part: Orbit, framed on the part.
- A crash: the wide crash view, whatever was selected. After a respawn the previous camera returns.
- Pause: the current camera stays; drag to orbit.

## 9. Architecture

### 9.1 Principles

1. One sim, one app, one renderer, one `THREE.Scene`. The trail is a second look and a second terrain. Overlays, part highlights and tools add their objects to `stage.scene`, so a second scene graph would mean moving all of them.
2. The studio pays nothing. Trail code loads with `import()` on first entry. In the studio the new hooks are an identity transform and a few branches.
3. One source of trail shape: `src/trail/course.js`.
4. Everything that decides shape or behaviour without drawing is free of three.js and runs under `node --test`.
5. Small edits to existing files. None in `src/model`, `src/physics`, `stage.js`, `quality.js`, `parts.js`, `actions.js`, `terrain-view.js`, the panes, `index.html` or the vendored three.js.

### 9.2 New modules

| File | Purpose | three.js | Package | Lines (estimate) |
|---|---|---|---|---|
| `src/app/scene-terrain.js` | A terrain that forwards to the active one, so the one sim can change ground | no | W3 | 40 |
| `src/app/space.js` | The sim-to-render transform and conversions | Matrix4 | W3 | 70 |
| `src/app/scenes.js` | Scene manager: registry, lazy load, save and restore, enter and exit sequence, history. Holds the studio scene object | yes | W3 | 220 |
| `src/app/ui/scene-ui.js` | Scene chip, veil, ride strip, settings sheet, readout, toasts, end card, trail keys | no | W9 | 320 |
| `src/trail/rng.js` | Seeded generator and hash noise | no | W1 | 40 |
| `src/trail/course-data.js` | Tables of section 6, zones, places, authored camera positions, masks | no | W1 | 250 |
| `src/trail/course.js` | `createCourse` | no | W1 | 450 |
| `src/trail/profile-terrain.js` | `createProfileTerrain` | no | W1 | 260 |
| `src/trail/rider.js` | The automatic rider | no | W2 | 160 |
| `src/trail/session.js` | Phases, detectors, push, stations, finish | no | W2 | 220 |
| `src/trail/pose.js` | `sRef`, lean, bar angle, `simToWorld` per frame | no | W2 | 90 |
| `src/trail/ground-data.js` | Ground chunk arrays and the section sampler for the agreement test | no | W5 | 220 |
| `src/trail/scatter.js` | Tree, cover and prop records; colliders | no | W6 | 350 |
| `src/trail/shots.js` | Camera math and the director table | no | W8 | 300 |
| `src/trail/tiers.js` | Tier presets and the ladder | no | W10 | 150 |
| `src/trail/textures.js` | Canvas textures | yes | W4 | 500 (port) |
| `src/trail/atmosphere.js` | Sky, fog chunk, grade, cookie and openness (`attach`, `detach`), environment map, light values, shafts | yes | W4 | 500 (port) |
| `src/trail/ground.js` | Chunk meshes and ground material, contact ellipses | yes | W5 | 250 |
| `src/trail/features.js` | Roots, rocks, log, sill, ledge blocks, bridge | yes | W5 | 250 |
| `src/trail/foliage.js` | Card geometry and the card material | yes | W6 | 300 (port) |
| `src/trail/trees.js` | Archetypes and instance refill | yes | W6 | 400 (port) |
| `src/trail/cover.js` | Ferns, saplings, tread leaves, boulders, logs | yes | W6 | 350 (port) |
| `src/trail/props.js` | Sap lines, walls, sign and blazes, brook, valley, sugarhouse | yes | W7 | 400 |
| `src/trail/particles.js` | Falling leaves, tyre spray, dust | yes | W7 | 250 |
| `src/trail/cameras.js` | Applies shots, hand-over with the rig, shake | yes | W8 | 200 |
| `src/trail/scenery.js` | Assembles the drawing modules behind one interface | yes | W10 | 250 |
| `src/trail/index.js` | `createTrailScene(ctx)`: the scene object | yes | W10 | 280 |
| `src/trail/debug.js` | Debug overlay and `app.trail.stats` | yes | W10 | 150 |

About 7,200 lines, of which about 2,050 are ports of the proof of concept (estimates). `src/trail/sound.js` (250 lines, estimate) is added only if cut list item 4 survives.

### 9.3 Interfaces fixed before work starts

The course object is in 6.2 and the profile terrain in 6.3. The rest:

```js
// src/app/scene-terrain.js
createSceneTerrain(first) -> terrain interface + { use(next), current }
//   io is first.io for the life of the page. use(next) throws unless next.io === first.io.
//   period and features are getters on the active terrain. The caller resets the sim after use().

// src/app/space.js
createSpace() -> {
  identity,                              // true in the studio; consumers skip conversions
  matrix, inverse,                       // THREE.Matrix4: sim -> render space and back
  sRef, heading, lean,                   // of the current frame
  set(elements16, { sRef, heading, lean }), reset(),
  toWorld(v), toSim(v), dirToWorld(v), dirToSim(v),   // Vector3, in place, returned
}

// The scene contract. scenes.js holds the studio's; src/trail/index.js returns the trail's.
scene = {
  name,                                  // 'studio' | 'trail'
  modes,                                 // null for all, or the sim modes offered: ['upright']
  terrain,                               // physics terrain to switch to
  prepare(onProgress) -> Promise,        // once: build everything, in slices of 12 ms or less
  enter(options) -> Promise,             // options from the URL or the caller: { at, freeze, cam, cruise, auto, assist, tier, ui, debug }
  exit(),                                // undo everything enter() and the scene changed
  spawn(options),                        // null in the studio (today's place() runs); trail: session.spawn
  beforeStep(dt),                        // before every physics step, dt in sim seconds
  pose(state, dtReal) -> state,          // before bike.apply: sets space and bike.root.matrix; may return a view copy of the state
  camera(dtReal, anchor) -> boolean,     // true when the scene moved the camera or called the rig itself
  present(dtReal, dtScene),              // after stage.follow, before overlays and the render
  groundHeight(x, z), groundRef(),       // render space, for the rig
  quality,                               // null, or { sample(elapsed), rest() } replacing the studio ladder while active
  sink,                                  // null, or fn({ pedal, brake }) for keyboard.setSink
}

// src/app/scenes.js
createScenes(ctx) -> { current, register(name, loader), go(name, options) -> Promise, busy, on(event, fn) }
// ctx = { app, sim, ground, studioTerrain, stage, rig, bike, parts, overlays, interaction, keyboard,
//         quality, space, settings, emit, applyTheme, fit }

// src/trail/rider.js   (pure)
createRider({ sim, course }) -> {
  auto, assist, cruise,                  // settable: boolean, boolean, 5 | 7 | 9
  arm(),                                 // after every sim.reset(): re-adds the couple's two forces, clears the integrators
  update(dt, intent),                    // writes sim.controls and the couple
  state,                                 // { s, target, limit, torque, pedal, moment } for the readout and the debug overlay
}
// intent = { brake: boolean, pedal: boolean, held: boolean }

// src/trail/session.js   (pure)
createSession({ sim, course, rider }) -> {
  phase, station, clock,                 // clock: sim seconds since the brakes released
  spawn({ at = null, ahead = false } = {}),
  beforeStep(dt, intent),                // detectors, push force, finish brake, then rider.update
  on(event, fn),                         // 'spawn' | 'release' | 'stall' | 'push' | 'crash' | 'respawn' | 'place' | 'finish'
}

// src/trail/pose.js   (pure)
createPose({ sim, course }) -> { update(dtReal, hold) -> pose, snap() }
// pose = { sRef, speed, heading, slope, lean, steer, place, matrix }      matrix: Float64Array(16), column-major

// src/trail/ground-data.js   (pure)
buildGroundChunk(course, k) -> { position, normal, weight, uv, index }     // typed arrays, world space
sectionAt(course, s) -> y              // upper envelope of ground rows and feature meshes on the wheel line

// src/trail/scatter.js   (pure)
buildScatter(course, { seed }) -> {
  trees,                                 // Float32Array, 8 per tree: X, Y, Z, yaw, scale, lean, tint, priority; sorted by X
  treeKind,                              // Uint8Array: archetype index
  cover,                                 // { fern, sapling, leafPile, boulder, log }: Float32Array each, same layout
  props,                                 // { sapPosts, wallStones, blazes, ... }
  colliders,                             // Float32Array [X, Z, r, ...] and a 4 m hash grid
}

// src/trail/shots.js   (pure)
SHOTS, DIRECTOR                          // data
directorShot(s) -> id
evaluate(id, pose, course, aspect, t, out) -> { position, target, fov }

// src/trail/tiers.js   (pure)
pickTier({ touch, minSide, deviceMemory, hardwareConcurrency, override }) -> 'desktop' | 'phone' | 'low'
createLadder({ tier, apply, locked }) -> { rung, state, sample(elapsed), rest() }   // apply(state) is given the settings of 10.4

// src/trail/scenery.js
createScenery({ renderer, scene, camera, course, scatter, tier }) -> {
  group, look,                           // look: the fog, light, environment, sky and tone mapping values to install
  prepare() -> generator,                // yields between slices
  update(dtScene, pose, camera), apply(state),
  groundHeight(X, Z), pushOut(v3),
  attach(material), detach(material),    // cookie, openness, fog and minimum-sun hooks, by onBeforeCompile and a cache key
  counts(), dispose(),
}

// src/trail/cameras.js
createCameras({ camera, rig, course, scenery }) -> {
  name, set(name), cycle(), update(dtReal, pose, session) -> true, takeOver(), resume(), crashView(),
}

// src/trail/index.js
createTrailScene(ctx) -> scene
```

`app.trail` is set on entry to `{ course, session, rider, cameras, stats }` for tests and the debug overlay.

### 9.4 Edits to existing files

| File | Edit | Lines (estimate) |
|---|---|---|
| `src/app/main.js` | (1) Create `studioTerrain = createTerrain()`, `ground = createSceneTerrain(studioTerrain)` and the sim on `ground`. (2) Create `space`; pass it to `createInteraction` and `createOverlays`. (3) `terrainView = createTerrainView(studioTerrain)`. (4) The rig's `groundHeight` and `groundRef` call the current scene. (5) `frame()`: sample `scene.quality` when the scene has one, otherwise the studio ladder; call `scene.beforeStep(dtReal * settings.timeScale)` before `sim.step`. (6) `present()`: `state = scene.pose(state, dtReal)` before `bike.apply`; convert the camera anchor and the shadow centre with `space.toWorld`; `if (!scene.camera(dtReal, anchor)) rig.update(dtReal, anchor)`; call `scene.present(dtReal, dtScene)` after `stage.follow` and before the overlays, with `dtScene` zero while paused. (7) `reset()`: when the scene has `spawn`, call it in place of `place()`. (8) `stepOnce()`: call `scene.beforeStep(seconds)` first. (9) `setMode()`: return false for a mode not in `scene.modes`. (10) `applyTheme()`: return early unless the studio is active. (11) `focusPart()`: `space.toSim` on the box centre before `sim.worldToLocal`. (12) `boot()`: create `scenes`, read `?scene` and the other parameters, call `scenes.go`. (13) Add `scenes`, `space` and a `scene` getter to `app`; emit a `scene` event | 80 |
| `src/app/camera.js` | Section 8.3 | 50 |
| `src/app/interact.js` | Take `space`. `pick()`: unchanged in the studio; on the trail the body-local point is `bike.bodies[body].worldToLocal(point)`. `steerDrag()`: intersect in sim space, with the ray origin and direction and the camera normal converted by `space.toSim` and `space.dirToSim`. `strike()`: direction through `space.dirToSim`. Add a `holding` getter (drag active or a pin on a bike body) | 20 |
| `src/app/overlays.js` | Parent the two arrow meshes and the rider marker to one group whose matrix is `space.matrix`. Convert the camera position to sim space for arrow thickness. Convert label points with `space.toWorld` before projecting | 15 |
| `src/app/keyboard.js` | `setSink(fn)`. With a sink, `refresh()` reports `{ pedal, brake }` to it, and neither `refresh()` nor `update()` writes `crankTorque`, the levers or `steerTarget`. Setting a sink zeroes what the keyboard had written; clearing it applies the keys still held | 14 |
| `src/app/ui/index.js` | Mount `createSceneUI(app, root)` | 4 |
| `src/app/ui/topbar.js` | In `sync()`: hide the mode control when `app.scene.modes` has one entry | 3 |
| `css/bike.css` | One appended block: scene chip, veil, ride strip, sheet, readout, end card, and rules under `#ui[data-scene="trail"]` | 70 |

`src/app/audio.js` gets two getters (context, master gain) only if the sound layers are built.

The trail keys (C, Q, X, T, [ and ]) are handled by a listener in `scene-ui.js` that ignores events from form fields. `keyboard.js` gets only the sink.

The main loop edits land in package P0 as one small commit, because other engineers are editing `main.js`.

### 9.5 One frame on the trail

```
frame(now)
  scene.quality.sample(elapsed)        the trail's ladder; the studio's is not sampled
  interaction.update(now)              existing
  keyboard.update(dtReal)              existing; reports to the sink
  if not paused:
    scene.beforeStep(dt)               session.beforeStep: intent, detectors, push, finish brake, rider.update
    sim.step(dtReal)                   unchanged
  actions.update()                     existing
  present(dtReal)
    state = scene.pose(state, dtReal)  pose.update -> space.set, bike.root.matrix; bar turn applied to a view copy
    bike.apply(state)                  existing
    scene.camera(dtReal, anchor)       cameras.update: a shot writes stage.camera, or Orbit calls rig.update with the trail frame
    terrainView.update                 existing; its mesh is hidden
    stage.follow(centre)               existing, with the centre in render space
    scene.present(dtReal, dtScene)     sun, shadow box and snap; zone blend -> fog, exposure; uniforms; instance refill on a cell change;
                                       particle spawns; valley group; stats
    parts, overlays, labels            existing; overlays draw in sim space under space.matrix
    renderer.render                    one pass, as today
  telemetry at 12 Hz                   existing; the readout listens to it
```

Script time added by the trail: 0.5 ms mean and 2 ms in the worst frame on a phone (estimates).

### 9.6 What runs when

| When | What |
|---|---|
| Page load, studio | Nothing new except the scene chip, `space`, `scenes` and the forwarding terrain |
| First entry, behind the veil, in slices of 12 ms or less | `import()`; `createCourse` (14 ms measured in node) and `profilePoints` (61 ms measured in node); terrain; `buildScatter`; canvas textures; archetype geometry; ground chunks for the first 160 m; features and props of place 1; environment map; material hooks on the bike; `compileAsync` |
| During the ride | Remaining ground chunks, one every four frames, done within about 10 s (estimate); instance refills per 20 m cell; nothing is disposed |
| Exit | Restore (9.7); `compileAsync` for the studio programs behind the veil; keep trail resources, except on the low tier |
| Later entries | Reset state, switch the look: about 0.5 s including the veil (estimate) |

No workers. No streaming beyond the ground chunks. If the WebGL context is lost and restored, the trail rebuilds as on first entry, because everything comes from tables and a seed.

### 9.7 The switch, and keeping the studio intact

Enter and exit are the two halves of one list in `scenes.js` and `src/trail/index.js`. Everything set on entry is saved first and put back on exit.

| State | Trail value | Restored on exit |
|---|---|---|
| Terrain | `ground.use(trailTerrain)` | `ground.use(studioTerrain)` |
| Sim | Mode upright; rider mass 80; spawn at a station with brakes held | Saved mode and rider mass; `app.reset({ x: 0 })` |
| Settings | Tool Orbit; rider marker off | Saved tool, time scale, rider marker setting |
| Bike root | `matrixAutoUpdate = false`, matrix from `space` | Identity; `matrixAutoUpdate` as before; `space.reset()` |
| Bike materials | `scenery.attach` on every material under `bike.root` | `scenery.detach`: original `onBeforeCompile` and cache key, `needsUpdate` |
| Bike shadow casters | Reduced on the phone tier (10.3) | Saved `castShadow` flags |
| Scene look | Background (sky), `FogExp2`, environment, hemisphere and fill values, sun colour, intensity, position, target, shadow box, bias, near, far, map size, `toneMapping = CustomToneMapping`, exposure, camera near, far and field of view | Saved values; then `applyTheme()` |
| Visibility | Trail group on; studio ground and `terrainView.mesh` off | Reversed |
| Camera rig | Trail limits, ground reference, frame | Defaults and the saved view |
| Keyboard | Sink set while Auto is on | Sink cleared |
| Quality | The trail ladder is sampled | `renderer.setPixelRatio(quality.ratio)`, shadow map size from `quality.shadow`, `fit()` |
| UI | `data-scene="trail"` on `#ui`, ride strip, readout | Attribute removed |

Raycasts for selection and tools test `bike.root` only, so trees never swallow a touch.

### 9.8 Address parameters

`?scene=trail` and, with it: `cam=director|chase|bar|wheel|side|drone|orbit`, `cruise=5|7|9`, `at=<metres>` (start at the station at or before), `tier=desktop|phone|low` (also locks the ladder), `auto=0`, `assist=0`, `ui=0` (no chrome, for captures), `debug=1`, and `freeze=<metres>`. With `freeze`, the scene starts at the station at or before that position minus 15 m, steps the sim at 1/60 s until `sRef` reaches the position, sets the scenery clock to the elapsed sim time, and pauses. A still is therefore reproducible from its address.

## 10. Performance

No device has run any of this. Counts come from the proof of concept (`TECH.md` 9.1) and from measurements of the live page (`CODEMAP.md` 4.3). Frame times, load times, memory and every figure for reduced shadow casters are estimates.

### 10.1 Tiers

Chosen at entry: a touch device whose shorter side is under 600 CSS pixels is `phone`; an Android device with `deviceMemory <= 4` or `hardwareConcurrency <= 4` is `low`; everything else is `desktop`. `?tier=` overrides and locks the ladder.

| | Desktop | Phone | Low |
|---|---|---|---|
| Pixel ratio at start | min(device, 2) | min(device, 2) | 1.25 |
| Far distance, level-of-detail switch | 125 m, 30 m | 80 m, 28 m | 60 m, 24 m |
| Tree density, crown cards | 1.0, 1.0 | 1.0, 0.6 | 0.7, 0.5 at 1.15 size |
| Cover range | 1.0 | 1.0 | 0.6 |
| Light shafts, mist sheets, dust | on | on | off |
| Falling leaves, spray | 140, 96 | 100, 64 | 60, 32 |
| Bike shadow | 2048, all casters | 1024, reduced casters | none; contact ellipses only |
| Drone shot | yes | yes | high chase |
| Texture size | 1024 | 1024 | 512 |

### 10.2 Budgets per frame, all passes

Draw calls / triangles.

| Part | Desktop | Phone | Low |
|---|---|---|---|
| Bike, main pass (measured) | 162 / 467,000 | 162 / 467,000 | 162 / 467,000 |
| Bike, shadow pass | 78 / 305,000 (measured) | 30 / 150,000 (estimate) | none |
| Scenery, main pass (measured in the proof of concept) | 41 / 189,000 | 39 / 138,000 | 36 / 83,000 |
| Added by this plan: features, props, spray, denser ground rows (estimate) | 12 / 24,000 | 9 / 20,000 | 7 / 12,000 |
| Expected total | 293 / 985,000 | 240 / 775,000 | 205 / 562,000 |
| **Budget the count test enforces** | **310 / 1,050,000** | **260 / 800,000** | **215 / 600,000** |
| Studio today, for comparison (measured) | 240 / 772,000 | 240 / 772,000 | 240 / 772,000 |

| Target (estimates) | iPhone 13 class, phone tier | Mid-range Android, low tier | Laptop, desktop tier |
|---|---|---|---|
| Frame rate | 60 | never under 30 | 60 |
| Script per frame | 6 ms: physics 2 to 3.5, three.js 2, trail 0.5 | 10 ms | 3 ms |
| GPU per frame | 9 to 10 ms | 20 ms | 8 ms |
| Trail memory on top of the studio | 30 MB | 20 MB | 35 MB |
| Card layers, worst-case mean (measured in the proof of concept) | 2.77 | 1.86 | 3.85 |

On the phone and low tiers the trail draws about as many triangles as the studio does now. What it adds is fill: leaf cards over a full screen of ground and trunks, with 4x multisampling.

### 10.3 The bike's share

The bike is the largest load in the scene and has no level of detail. Its main pass cannot be reduced without touching `src/model`. Its shadow pass can.

- **Phone tier: reduced casters by flag.** On entry `castShadow` is turned off on every bike mesh that is thinner than two shadow texels in two dimensions: the second-largest extent of its geometry bounding box (per instance for instanced meshes) is under 12.5 mm, which is two texels of a 1024 map over a 6.4 m box. Tubes, tyres, rims, bars, cranks, saddle and rotors keep casting; spokes, cables, bolts and chain links stop. Flags are saved and restored on exit. The saving is unmeasured; the estimate above is from `DESIGN_A.md`.
- **Measurement at checkpoint 1.** Package W10 reads `renderer.info` for the shadow pass with the rule applied. If the phone-tier shadow pass is still above 45 draw calls or 160,000 triangles, W10 builds the shadow proxy described in `DESIGN_B.md` 8.3 (about ten low-polygon meshes posed from `state.poses`, about 4,000 triangles, in `src/trail/bike-shadow.js`, about 250 lines; all estimates) and the phone tier uses it in place of the flags.
- **Low tier: no shadow pass.** Contact ellipses and the cookie only. This removes 78 draw calls and 305,000 triangles (measured), more than the whole low-tier forest costs.

For the owner of `src/model`: a reduced bike mesh for distant cameras would help weak phones more than any scenery setting. It is outside this plan.

### 10.4 The ladder

`src/trail/tiers.js` owns it. It uses the same detector as `quality.js` (a window of 30 frames or 3 s, slow above 1/42 s, step down after two slow windows, undo and lock a step that gained under 8 percent). A rung that the tier preset already satisfies is skipped. The studio's ladder is not sampled on the trail, so its level is untouched on return.

| Rung | Change | What is lost |
|---|---|---|
| 1 | Pixel ratio 2 to 1.5 | Sharpness; 44 percent fewer pixels |
| 2 | Light shafts, mist sheets and dust off | A little glow toward the sun |
| 3 | Crown cards to 0.6; far distance 125 to 80 m | Barely visible |
| 4 | Reduced bike shadow casters | Fine detail in the bike's shadow |
| 5 | Pixel ratio 1.25 | Sharpness |
| 6 | Cover range to 0.6; spray and falling leaves halved | Ferns and saplings end nearer |
| 7 | Far distance 60 m, density 0.7, cards 0.5 | The forest visibly thins |
| 8 | Shadow map 512, then off with contact ellipses | The bike's shadow |
| 9 | Pixel ratio 1, then 0.75 | Sharpness |

Rungs 3, 6 and 7 are a change of instance count and draw range; nothing is rebuilt. Never dropped: fog, the cookie, the sky, the grade, falling leaves, tread leaves and windrows, sap lines, the walls, the bridge. If the last rung still runs under 30 frames per second, the scene keeps running and the readout says so in one line.

### 10.5 Load and memory (estimates)

| Step on first entry | Laptop | iPhone 13 class | Mid-range Android |
|---|---|---|---|
| Fetch and parse about 25 modules, about 280 KB of source, same origin | 0.1 s | 0.2 s | 0.4 s |
| Course, polyline, scatter records | 0.1 s (0.08 s measured in node for course and polyline) | 0.3 s | 0.6 s |
| Canvas textures | 0.3 s | 0.8 s | 2 s |
| Geometry for the first 160 m | 0.1 s | 0.3 s | 0.7 s |
| Environment map, shader compile (about 38 programs, plus the bike's recompile for the new fog and tone mapping) | 0.5 s | 1.5 s | 3.5 s |
| Total behind the veil | about 1.1 s | about 3 s | about 7 s |

If entry takes more than 10 s, the tier drops one step and the remaining work shrinks with it.

Memory: scenery textures 17 MB (9 MB on the low tier), shadow map 8 MB at 1024, instance and ground buffers 5 MB, records and polyline 1.5 MB, environment map 1.5 MB. iOS Safari reloads pages that use too much; the test is three scene switches in a row on the oldest target iPhone without a reload.

### 10.6 Instrumentation

`app.trail.stats` is updated every frame: `{ tier, rung, calls, triangles, shadowCalls, shadowTriangles, programs, geometries, textures, treesDrawn, refillMs, sceneMs, stepMs }`. The count tests and the debug overlay read it.

## 11. Work packages

### 11.1 Rules

- Each file has one owner. Only P0 and W3 edit existing application files; W9 edits the two UI files and the style sheet. Other packages ask W3 for a hook.
- The interfaces of 6.2, 6.3 and 9.3 change only with the agreement of every package that uses them.
- Every package lands behind the scene switch. The studio stays shippable at every commit.

### 11.2 P0: contracts (one person, first)

Owns, until handed over: a stub for every new file of 9.2 that exports the signatures of 9.3 and returns plain placeholders (a straight 720 m course at 9 percent, an empty scenery group, a chase camera); `course-data.js` with the tables of section 6 as they stand in `designA_work/course-proto.mjs`; the `main.js` edits of 9.4 calling a studio scene that does nothing; `tests/trail-contract.test.mjs`. `scene-terrain.js` and `space.js` are complete in P0, because the sim runs on them from that commit.

Acceptance:

- The existing node tests pass unchanged, once directly and once with the sim created on `createSceneTerrain(createTerrain())`.
- `tests/trail-contract.test.mjs` passes: every pure module imports in node without three.js, returned shapes match 9.3, and the member names of the profile terrain equal those of `createTerrain()`.
- A studio screenshot before and after the change is identical, the studio's program count is unchanged, and the request log in the studio shows no file under `src/trail/`.

### 11.3 Packages

| Package | Owns | Needs | Delivers |
|---|---|---|---|
| W1 Course and terrain | `rng.js`, `course-data.js`, `course.js`, `profile-terrain.js`; `tests/trail-course.test.mjs`, `tests/trail-terrain.test.mjs` | P0 | The real course behind the contract: port of `designA_work/course-proto.mjs` and `work/profile-terrain.mjs`, plus the cross-section, `groundY`, `density`, `fromWorld`, stations by rule |
| W2 Ride | `rider.js`, `session.js`, `pose.js`; `tests/trail-ride.test.mjs`, `tests/trail-session.test.mjs` | Contract of W1 (the stub course until W1 lands) | Rider, session and pose: port of `createAutopilotProto`, the phases of `designB/session.mjs`, the push of `judge_work/stall2.mjs` |
| W3 App core | `scene-terrain.js`, `space.js`, `scenes.js`; the edits to `main.js`, `camera.js`, `interact.js`, `overlays.js`, `keyboard.js`; `tests/trail-space.test.mjs`, `tests/trail-rig.test.mjs` | P0 | The live switch with a debug look (a flat-shaded ribbon and grey hillside from `course`), tool and overlay conversions, rig additions, save and restore |
| W4 Look | `textures.js`, `atmosphere.js` | P0 | Sky with the below-horizon carpet, fog, grade, cookie with the openness map, environment map, light values, shafts, `attach` and `detach` |
| W5 Ground and features | `ground-data.js`, `ground.js`, `features.js`; `tests/trail-ground.test.mjs` | W1's `surface`, `groundY`, `bumps`; W4's `attach` | Ground chunks, splat material, contact ellipses, roots, rocks, log, sill, ledge blocks, bridge |
| W6 Forest | `scatter.js`, `foliage.js`, `trees.js`, `cover.js`; `tests/trail-scatter.test.mjs` | W1's `density`; W4's textures and `attach` | Records, archetypes with the rebuilt conifer, refill, understory, tread leaves, boulders; canopy tints pulled toward the palette of 7.8 |
| W7 Props and particles | `props.js`, `particles.js` | W1; W6's records for sap line posts; W4's `attach` | Sap lines, walls, sign and blazes, brook, valley, sugarhouse; falling leaves, spray, dust |
| W8 Cameras | `shots.js`, `cameras.js`; `tests/trail-shots.test.mjs` | W1 contract; W3's rig additions; W6's colliders | All cameras of section 8, the director, hand-over, push-out, the card cut-away uniforms |
| W9 Interface | `ui/scene-ui.js`, the style block, the edits to `ui/index.js` and `ui/topbar.js` | W3's `app.scenes` and events | Chip, veil with progress, ride strip, settings sheet, readout, toasts, end card, trail keys, chrome auto-hide. Last and only if time allows: `sound.js` and the two getters in `audio.js` |
| W10 Assembly and performance | `scenery.js`, `tiers.js`, `index.js`, `debug.js`; the browser checks of section 12 | Everything, continuously from P0 | The integrated scene, tiers and ladder, budgets, shadow-caster measurement, stills, the art pass |

Sizes (estimates): P0, W1, W2, W8 and W9 are small to medium; W3, W4, W5, W6 and W7 are medium; W10 is large and runs for the whole build.

Interfaces between packages:

| Provider | Users | Interface |
|---|---|---|
| W1 | W2, W4, W5, W6, W7, W8, W10 | The course object (6.2) |
| W1 | W3, W10 | `createProfileTerrain` (6.3) |
| W2 | W10, W9 | `createRider`, `createSession` and its events, `createPose` |
| W3 | all | The scene contract, `space`, `keyboard.setSink`, the rig additions, `interaction.holding` |
| W4 | W5, W6, W7 | `attach(material)`, the texture set, one shared uniforms object (time, sun direction, bike position, camera position, cut-away line) |
| W5 | W10 | Ground and feature groups, `sectionAt` |
| W6 | W8, W10 | `colliders`, refill, card fraction and density setters |
| W8 | W10, W9 | `createCameras`; camera name for the chip |
| W10 | W9 | `app.trail`, progress callbacks for the veil |

### 11.4 Order and checkpoints

P0 first. W1 to W9 then start together against the stubs. W10 integrates from the first day.

| Checkpoint | Needs | What can be seen | Acceptance |
|---|---|---|---|
| CP1 Grey ribbon | W1, W2, W3 | The real bike rides the real curved course on a plain ribbon, leans, and stops at the end | Node tests of W1, W2, W3 pass. Studio round trip is pixel-identical. Drag, pin and impulse work at 256 m under 27 degrees of lean. The shadow-caster measurement of 10.3 is recorded |
| CP2 Lit ground | + W4, W5 | Sky, fog, dappled tread and hillside, features under the tyres, the bike in trail light | `trail-ground` passes; ray casts within 5 mm; stills 1, 2 and 8 reviewed against the reference; bike contrast 1.6 or more |
| CP3 Forest | + W6, W7 | Trees, understory, sap lines, walls, leaves, spray | `trail-scatter` passes; all 14 stills reviewed; colour shares inside the bands; counts inside the budgets on all tiers. The owner sees the stills (decisions 1 and 5 of section 15) |
| CP4 Directed run | + W8, W9 | The full run with interface, from the chip to the end card | `trail-shots` passes; the interaction tests of 12.3 pass in both orientations |
| CP5 Device and art pass | W10 | The scene on real phones | Device runs of 12.5 recorded; estimates in section 10 replaced by measurements; regression stills approved |

Acceptance checks per package are the tests named for it in section 12 plus these:

| Package | Further acceptance checks |
|---|---|
| W1 | `createCourse` under 30 ms and `profilePoints` under 100 ms in node; the same seed gives identical arrays |
| W2 | No allocation in `rider.update` and `session.beforeStep` after warm-up; the pose matrix keeps both contact points on the ground line at any lean (1e-9 m) |
| W3 | The rig with default options reproduces today's camera for a recorded input sequence exactly; `setSink(null)` restores today's keyboard behaviour; overlays and labels sit on the bike at lean |
| W4 | After `attach` then `detach`, every bike material has its original `onBeforeCompile` and cache key; both shader replacements assert; no `ctx.filter` |
| W5 | Chunk edges share vertices exactly; no triangle of the ground mesh is back-facing from above |
| W6 | Tree and cover counts per tier inside the scenery budget of 10.2; the conifer reviewed against the hemlock reference sheet |
| W7 | Sap lines never thinner than 1.5 pixels at 60 m; no prop inside the corridor |
| W8 | `adopt()` reproduces the camera position within 1 mm and its direction within 0.05 degrees on the first frame |
| W9 | Thumb buttons 56 px, every other control 44 px or more; nothing overlaps the dock or the safe-area insets in either orientation; chrome returns on any touch |
| W10 | Counts inside 10.2 at eleven positions per tier; three enter and exit cycles leave `renderer.info.memory` at its first-exit values (trail resources kept) or at the studio's values (low tier) |

## 12. Verification plan

### 12.1 Node tests

Run with the existing `node --test tests/`. The ride tests have a quick group for every run and a slow group that runs before any merge touching W1, W2 or `src/physics`.

| Test file | Package | Asserts |
|---|---|---|
| `trail-contract.test.mjs` | P0 | Section 11.2 |
| `trail-course.test.mjs` | W1 | Heading within 50 degrees; radius 8.5 m or more; X strictly increasing; no straight over 30 m; no uphill in the smoothed grade; total drop 62.1 m within 0.5 m; roots and rocks only where the grade is 8 percent or more; feature sizes inside the envelope of `CODEMAP.md` 6.3; stations satisfy the rule of 5.5 and are at most 40 m apart; `fromWorld(toWorld(s, d))` within 1 mm for |d| up to 4 m; `macro` and `profile` agree away from bumps; determinism |
| `trail-terrain.test.mjs` | W1, W3 | Polyline within 1 mm of `profile(s)`; step faces exact; signed distance and ceiling queries consistent with `height()`; a query allocates nothing; a studio run through the forwarding terrain is bit-identical, before and after a trail run |
| `trail-ride.test.mjs`, quick | W2 | Seed 7 at cruise 7: finishes within 0.2 m of 712 m, no fault, no contact other than tyres, run time within 3 percent of 111 s |
| `trail-ride.test.mjs`, slow | W2 | 12 seeds at cruise 5, 7 and 9 with the couple on and off: 72 of 72 finish; rider masses 0, 50, 100, 120 kg finish; a run with frame times jittered between 8 and 40 ms finishes; fork bottoming on 10 frames or fewer per run at cruise 5 and 7 |
| `trail-session.test.mjs` | W2 | A respawn at each of the 21 stations holds within 20 mm during the settle and rides to the finish, couple on and off; the stop-and-release sweep of Appendix A.2 gives no failed push with the couple on; a repeat failure respawns ahead; the watchdog fires on a wedged bike; a soak of 10 simulated minutes with random impulses (10 to 60 N s), 400 N pulls and brake holds always returns to `riding` or `finished` with a finite state |
| `trail-space.test.mjs` | W2, W3 | `matrix * inverse` is the identity (1e-9); identity in the studio; lean keeps the contact line fixed; heading composes with the rig's azimuth additively |
| `trail-rig.test.mjs` | W3 | Default options reproduce recorded studio output; with a ground reference the minimum elevation and pan limits hold on a 13.5 percent descent; `adopt()` is continuous |
| `trail-ground.test.mjs` | W5 | `sectionAt(s)` against `profile(s)` every 5 mm along the course: within 3 mm away from step faces; bump tops within 1 mm; plank tops equal the deck; chunk edges exact; no fold (rows keep their order in X) |
| `trail-scatter.test.mjs` | W6 | No stem inside the corridor; camera lanes and authored camera positions clear by 0.6 m; trees per hectare inside each zone's recipe range; instance base heights equal `groundY`; density 0.7 is the subset with priority under 0.7; counts per tier inside budget; determinism |
| `trail-shots.test.mjs` | W8 | Every director shot lasts 2.5 s or more at cruise 9; every camera position is 0.3 m or more above `groundY` and outside every collider; the chase rail is never within 0.5 m of a trunk |
| Existing suite | all | Unchanged and passing |

### 12.2 Headless stills, reviewed against `REFERENCE.md`

Method: the local server and launcher already used for the studio screenshots (`/tmp/claude-0/s/474607683141/scratchpad/tools/serve.mjs` and `shot.mjs`), software WebGL. This gives pictures and counts, not frame rates. Every still is reproducible from its address: `?scene=trail&ui=0&freeze=<metres>&cam=<name>&tier=<tier>`.

| # | Still | `freeze`, `cam` | Reference view (`REFERENCE.md` 7) and ranked elements (8) that must be visible |
|---|---|---|---|
| 1 | Opening, front lit | 1, director | Shot 2; elements 1, 3, 9 (sap lines), the name board |
| 2 | Chase in the sugarbush | 30, chase | Shot 1; elements 1 to 5; colour shares; bike contrast |
| 3 | Side tracking, sap lines behind | 55, side | Shot 3; elements 3, 5, 9 |
| 4 | Wall gap | 121, director | Element 9 (stone wall); element 7 |
| 5 | Bar camera on the rollers | 140, bar | Shot 5; elements 1, 2, 5 |
| 6 | Drone over the berms | 228, drone | Shot 4; the S of dark tread; the bike visible through the cut-away |
| 7 | Low outside berm 3 | 256, director | Shot 2; lean; spray (element 6) |
| 8 | Wheel camera in the rock garden | 326, wheel | Wheel-level shot; element 8; the tyre on a rock with no gap and no sinking |
| 9 | Chase into the hemlocks | 405, chase | The light drop; needle duff; the rebuilt conifer |
| 10 | Bridge from the brook bed | 435, director | Bridge shot; the sun pool; the brook |
| 11 | Slab and vista | 506, director | Element 10: ridges, fog bank, barn, steeple |
| 12 | Ledge drop | 541, director | The bike in the air against the valley |
| 13 | Side tracking against the light | 622, director | Shot 3; the leaf gust; element 6 |
| 14 | Field, looking back | 700, director | The tree line, the wall, mist over the field |

Each still is rendered at 1280 by 720 on the desktop tier. Stills 2, 5, 8, 10 and 12 are also rendered at 390 by 844 on the phone tier and on the low tier.

Review, by a person, with the stills laid out beside the reference sheets listed in `REFERENCE.md` section 11 and Appendix A:

- at CP2: stills 1, 2 and 8 (ground, light and features only);
- at CP3 and CP5: all stills on all tiers.

Checklist per still: the named elements are visible; sampled patches (lit litter, shaded litter, tread, maple bark, lit canopy, mist) are within 12 percent per channel of the targets in 7.8 (the tolerance is a starting value); none of the proof of concept's defects appear (saturated orange over the whole frame, cone-shaped conifers, fern cards that read as cards, a cream band under the horizon, an object across the lens, the bike lost against the tread).

Automated checks on the same stills:

| Check | Method | Bound |
|---|---|---|
| Colour shares | A script classifies pixels into the five groups of `REFERENCE.md` 9.3 | Stills 2, 5 and 9: mid browns 30 to 40 percent, lit orange and gold 18 to 28, dark 8 to 33, haze and sky 12 to 30; saturated orange and gold never over 30 |
| Bike contrast | A second render with the bike white on black gives a mask; mean luminance of a ring around the mask against the mean inside it | Ratio 1.6 or more in stills 2, 3, 5, 7, 9 and 13 |
| Picture agrees with physics | 200 rays cast straight down on the wheel line against the ground and feature meshes | Within 5 mm of `sim.terrain.height(s)` |
| Studio unchanged | Studio screenshot, enter the trail, ride 5 s, exit, studio screenshot | Identical pixels; the same program count as before entry |
| No network | Request log over an entry, a run and an exit | Same-origin requests only |
| Motion artefacts | A 20 s capture at 30 frames per second of the chase view from 0 m and from 300 m, reviewed by a person | No level-of-detail pop, shimmer, cookie repeat or refill flash that a viewer would notice |

After the owner approves the CP3 set, the stills become regression images with a 2 percent pixel-difference threshold. The reference photographs are used for side-by-side review only. They are not committed, not published, and not used as textures or regression images.

### 12.3 Interaction tests on phone emulation

Headless, with touch events, in four viewports: 390 by 844 and 844 by 390 at device pixel ratio 3 (`tier=phone`), 412 by 915 and 915 by 412 at 2.625 (`tier=low`). Targets on the bike are found by projecting `sim.pointWorld` through `space.toWorld` and the camera.

| # | Test | Passes when |
|---|---|---|
| 1 | Tap the "Ride the trail" chip | The veil shows and lifts; `app.trail.session.phase` is `riding` within 1.5 s of the lift; the address has `scene=trail` |
| 2 | Tap the saddle while riding | The selected part is the saddle; the camera becomes Orbit |
| 3 | Drag tool: pull the saddle back for 2 s at 256 m (27 degrees of lean) | The arrow starts within 6 pixels of the finger; speed falls; `interaction.holding` is true and the stall timer does not run |
| 4 | Pin the frame, wait 3 s, clear | The bike holds; on clearing it rides on with no respawn |
| 5 | Impulse on the rear wheel | The frame's velocity changes in the expected direction in sim space |
| 6 | One-finger drag on empty space, then pinch | The first frame of Orbit moves the camera under 5 mm and 0.05 degrees; pinch changes the distance; the camera is never under `groundY + 0.3` and never inside a collider |
| 7 | Hold Brake in the first rock garden until standstill, release | The bike is moving at 1.5 m/s or more within 6 s, with no veil |
| 8 | Camera chip, cruise chip, Auto switch | Cameras cycle; the rider's target follows the cruise; with Auto off the Ride sliders and the thumb buttons write `sim.controls` |
| 9 | Pause, step, resume | The forest clock stops and starts with the sim; a step while paused keeps the brakes the scene set |
| 10 | Rotate mid-ride | The lens takes its portrait or landscape value; the thumb buttons stay at the lower corners; no control overlaps another or the safe area |
| 11 | Reset | The bike respawns at the last station passed |
| 12 | "Studio" chip, then browser Back and Forward, then the chip twice more | Each switch completes; the studio screenshot after the last exit equals the first |
| 13 | No input for 4 s; then a touch | The chrome fades, then returns |
| 14 | Ride to the end | The end card appears; "Ride again" restarts from 0 m |

### 12.4 Performance counts

Headless, per tier, from `app.trail.stats` at eleven positions (4, 60, 122, 200, 256, 326, 435, 506, 540, 620 and 700 m) in the chase camera, plus the drone at 228 m and the field shot at 700 m:

- draw calls and triangles for all passes inside the budgets of 10.2;
- shadow-pass calls and triangles recorded, for the decision of 10.3;
- program count on the trail (expected about 38, estimate) and unchanged in the studio;
- card layers: a render of leaf and cover cards alone with additive blending, at the worst view (Orbit at 75 degrees of elevation under the densest crowns): mean layers at most 3.9, 2.8 and 1.9 for desktop, phone and low;
- script time per frame in node for the physics step on this course (0.2 to 0.45 ms measured on the build machine) and in the browser for `sceneMs` and `refillMs`;
- heap growth over three runs at four times speed under 2 MB.

### 12.5 On devices, by hand

This cannot be done in the build environment. On an iPhone and a mid-range Android phone, in both orientations: frame rate over a whole run on the tier chosen and the rung the ladder settles on; first-entry time; five runs in a row for heat; three scene switches for memory; thumb reach of the ride strip; the address bar and safe areas; audio unlock on iOS if sound is built. These numbers replace the estimates of section 10.

### 12.6 Debug overlay

With `debug=1`: the physics polyline as a bright line above the tread, station markers, trunk colliders, the camera's ground reference, the rider's target and limit, the couple as an arrow, the session phase, and the stats of 10.6. This is how a person checks by eye that picture and physics agree.

## 13. Risks and fallbacks

| # | Risk | Likelihood, impact | Fallback |
|---|---|---|---|
| 1 | No frame has been measured on a phone. Leaf-card fill with 4x multisampling may not fit a mid-range Android phone | high, high | The ladder ends at 60 m, half the cards, no shadow map, pixel ratio 0.75. Beyond that: far crowns as baked billboards (`TECH.md` 2.3, designed, not built). The ladder exists from CP3 |
| 2 | The bike's 467,000 triangles in the main pass set the frame rate on weak phones whatever the forest does | medium, high | Outside this plan. Reported to the owner of `src/model` |
| 3 | The generated forest looks stylised, and the proof of concept is over-saturated with cartoon conifers. The owner may expect photographs | medium, high | Stills go to the owner at CP2 and CP3. The plan leans on light, mist and motion, which survive stylisation. The colour-share check and the rebuilt conifer are named tasks. Photographed textures would be downloads and are excluded |
| 4 | The reduced-caster rule saves less than estimated | medium, medium | Measured at CP1. The shadow proxy of 10.3; then contact ellipses only on phones |
| 5 | Restoring the studio misses a piece of state (a material hook, a light value, a flag) | medium, high for trust | One save and restore list; the pixel-identical test in 12.2 and 12.3. Fallback: leaving the trail reloads the page with the studio address |
| 6 | The physics changes under the rider (other engineers are editing the bike) and runs start to fail | medium, medium | The slow ride tests run before any merge that touches `src/physics`. The session's push and respawn keep the run going in the meantime |
| 7 | Drag, pin and impulse misbehave under the transform. Only the pick was prototyped | medium, medium | The conversions are local to three functions and tested at lean. Fallback for the first release: pin disabled on the trail |
| 8 | The empty saddle looks wrong | medium, medium | The camera plan keeps chase views from behind to under half the run. The owner sees CP3 (decision 5). A rider figure can attach to the existing poses later |
| 9 | Shader compilation stalls first entry for seconds on a phone, and again on exit | medium, low | `compileAsync` behind the veil with progress, both ways. If still too long: start compiling in idle time once the chip has been visible for 5 s |
| 10 | Tyres visibly float or sink where picture and physics disagree | low, medium | The agreement tests. Fallback: bank angle zero; bumps drawn 3 mm proud |
| 11 | The bike stalls or crashes in a way the detectors miss | low, medium | The progress watchdog; the soak test |
| 12 | The camera clips a trunk or the ground in free orbit | medium, low | Push-out, near-card shrink, floor clamp. Fallback: orbit distance limited to 8 m on the trail |
| 13 | The drone cannot see the bike through the crowns | medium, low | The thinned clearing and the card cut-away. Fallback: the high chase |
| 14 | Level-of-detail pops, alpha shimmer, cookie repeat or refill order show in motion | medium, medium | Each is a tunable: switch distance, fog density, cookie tile size, refill far to near |
| 15 | A device gives a 16 bit depth buffer and distant ground detail fights | low, medium | Read `DEPTH_BITS` at entry; under 24, use a near plane of 0.15 m on the trail |
| 16 | iOS Safari reloads the page for memory after several switches | low, high | Dispose trail resources on exit on phones; 512 textures |
| 17 | Cuts, shake and lens changes cause discomfort | low, medium | Shake and lens change follow the reduced-motion setting; the Director switch is remembered |
| 18 | The three.js shader text that is replaced changes in a later version | low, medium | Asserted replacements; three.js is vendored at r187 |
| 19 | Merge conflicts in `main.js` and the UI files, which others are editing | medium, low | The `main.js` hooks land first in P0 as one small commit; the UI edits are 7 lines in two files and one appended style block |
| 20 | Too much scope for the time | medium, medium | Section 14 |

## 14. Cut list

Cut from the top. Nothing above the line changes the first five seconds.

1. The sugarhouse.
2. The stretch item of director slow motion at berm 3 and the ledge (not built unless everything else is done).
3. The view-only bar turn.
4. Trail sound layers. The existing freehub clicks and landing thuds stay.
5. Dust puffs and the fern wake.
6. The drone shot; the high chase replaces it.
7. The barn and steeple; the ridge lines and fog bank stay.
8. The side-tracking camera and its cleared lanes.
9. Light shaft sheets and mist sheets.
10. The brook's water surface; the channel and the bridge stay.
11. Trunk push-out for the orbit camera; limit orbit distance to 8 m.
12. The shadow proxy; phones use contact ellipses if the flag rule is not enough.
13. The hayfield ending: stop at the wall on the woods road at 660 m with the same low shot looking back.
14. The openness map: one cookie threshold per zone, taken at the camera's position.
15. The live switch: `?scene=trail` becomes a choice at page load with a reload to change.

Not cut: the single course definition and its tests; agreement of picture and physics; the rider and the session; the scene contract and the studio restore; the opening arc; the chase, bar and orbit cameras; trunks, canopy, the litter floor with a dark tread; the cookie; fog; the sky; the grade; falling leaves; tyre spray; sap lines; the birch berms; the bridge; the vista opening; the ladder.

A rider figure is outside version 1.

## 15. Decisions for the owner

Work starts on the defaults. Each can be changed later at the cost shown.

| # | Decision | Default used | Cost of changing later |
|---|---|---|---|
| 1 | The look is generated and will read as stylised, not photographic. The proof of concept shows the level | Proceed; the owner reviews stills at CP2 and CP3 | Art direction changes are cheap before CP3 and expensive after CP5 |
| 2 | Rider body movement: a small computed couple on the frame that stands in for a rider shifting weight. The bike finishes the course without it (72 of 72 measured) | On, with a labelled switch and a one-line explanation | None; it is a switch |
| 3 | Ride character: clean and fast inside what the bike survives unaided, or wilder (bigger drops and rocks) with visible crashes and respawns | Clean | Feature sizes are table entries; the ride tests say what survives |
| 4 | One finite run of 720 m (about 1 min 50 s at 25 km/h) with an ending and an automatic replay, or an endless descent | Finite | An endless lap is a different world structure (`DESIGN_B.md`); large |
| 5 | Default camera with an empty saddle | The director, with a higher and longer chase | A setting |
| 6 | Target devices and frame rates | iPhone 13 class at 60 frames per second; mid-range Android never under 30. The owner's own phones are needed for CP5 | Tier presets |
| 7 | Sound on the trail (tyres, wind, planks, brook), synthesised | Not in the first release; built last if time allows; the existing sound setting stays the one switch | One package, isolated |
| 8 | Trail name and sign | "Sap Run", blue square | A string and a canvas texture |
| 9 | Speed units in the readout and on the cruise chip | km/h | A string |
| 10 | Less detail in the bike's shadow on phones, and no shadow map on the weakest tier | Yes | Tier presets |
| 11 | How visible the entry is | A chip on the canvas in the studio; the studio stays the default page; a link with `?scene=trail` opens the trail | Small |
| 12 | Replay by itself when left alone at the end | Yes, while the director is on | A setting |
| 13 | Barn and steeple in the valley | Included | Cut list item 7 |
| 14 | Committing browser test scripts and regression stills to the repository | Node tests are committed; browser scripts and stills stay outside the repository | Small |
| 15 | A visible rider figure later | No work now; the design leaves room for it | One package later |

## Appendix A. Measurements made for this plan

Both scripts import the repository's physics read-only and ride the Design A course prototype (`designA_work/course-proto.mjs`, seed 7, rider mass 80 kg, 60 steps per second). They are in `/tmp/claude-0/s/474607683141/scratchpad/trail/judge_work/`.

### A.1 Stations by rule (`stations.mjs`)

Rule: no feature from 2.5 m behind to 6 m ahead; at most 40 m apart. Result: 21 stations at 0, 40, 74, 114, 154, 184, 218, 244, 284, 314, 348, 388, 424, 464, 496, 532, 572, 592, 632, 672 and 690 m; largest gap 40 m.

| Run from every station to the finish | Finished |
|---|---|
| Cruise 7, couple on and off | 42 of 42 |
| Cruise 5, couple on | 21 of 21 |

### A.2 Stop and release on features (`stall.mjs`, `stall2.mjs`)

The stand-in for the owner applies a brake hold on top of the rider at a chosen point until the bike has stood still for 1 s, then lets go. Stop points: every 0.5 m from 1.5 m before to 0.5 m after every roots, rocks, log, sill, ripple, slab, ledge and bridge span, 175 in all. A stall is under 0.3 m/s for 2 s. Cruise 7.

| Variant | Resumed alone | Resumed after one push | Push failed | Pitched over |
|---|---|---|---|---|
| Couple on, hold 0.5 / 0.8, no push | 148 | | 27 stay stalled | 0 |
| Couple on, hold 0.5 / 0.8, push 300 N | 148 | 24 | 3 (first rock garden) | 0 |
| Couple on, hold 0.5 / 0.8, push 300 N then 450 N after 1.2 s | 148 | 27 | 0 | 0 |
| Couple off, hold 0.5 / 0.8, push 300 then 450 N | 145 | 23 | 0 | 7 (6 during the hold) |
| Couple off, hold 0.3 / 0.8, push 300 then 450 N | 155 | 17 | 0 | 3 (after release) |

Also seen: a spawn placed inside a rock garden or on the log does not get moving by itself, which is why stations follow the rule of A.1.

Limits of these checks: one seed, one cruise speed, and the hold of the couple-on rows used the 0.5 front lever; the plan's 0.3 front lever is gentler. The session test of 12.1 repeats the sweep on the built course.

## Appendix B. Measurements carried over

| Fact | Source |
|---|---|
| 72 of 72 runs finish (12 seeds, cruise 5, 7, 9, couple on and off); run times 147, 111, 96 s; largest lean 27.8 degrees; first roots 4.22 s after release | `DESIGN_A.md` Appendix A, `designA_work/ride-course.mjs` |
| Adaptive polyline: 7,642 points, 0.5 mm error, identical ride | `DESIGN_A.md` 3.6 |
| A studio run through a forwarding terrain is bit-identical, before and after a trail run | `designA_work/switch-check.mjs`; also `DESIGN_B.md` 0.2 |
| Push before respawn clears every stall in 60 simulated minutes of disturbance on Design B's course | `DESIGN_B.md` 3.6, 3.7 |
| Bike: 162 calls and 466,652 triangles in the main pass; 78 and 305,342 in the shadow pass; no level of detail | `CODEMAP.md` 4.3 |
| Scenery per tier: 41 / 189,000, 39 / 138,000, 36 / 83,000; card layers 3.85, 2.77, 1.86 | `TECH.md` 9.1, 2.5 |
| Camera failures with the ground assumed at y = 0; brakes needed for a reset on a slope; the feature envelope | `CODEMAP.md` 2.6, 3.5, 6.3 |
| Stand recipes, trail dimensions, light recipe, palette, frame colour shares, shot list, ranked elements | `REFERENCE.md` 1.3, 4.1, 2.4, 9.1, 9.3, 7, 8 |

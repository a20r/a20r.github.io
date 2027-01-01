# Verification notes (first part of the trail build)

Machine: Node v22.23.5, 4 cores, shared.

## Check 1: suites
- Default: `cd /home/user/a20r.github.io/bike && node --test tests/` -> 350 tests, 328 pass, 0 fail, 22 skipped, 65.4 s (run 1).
  - 22 skips: 12 trail-contract tests that skip once a stub is replaced, 10 slow tests.
- Slow: `TRAIL_SLOW=1 node --test --test-concurrency=1 tests/trail-*.test.mjs` running, output in slow-run1.txt.

## Check 5: git
- Pre-trail commit: 7ef27b7. Files modified since (not added): bike.css, app/camera.js, app/interact.js, app/keyboard.js,
  app/main.js, app/overlays.js, app/ui/*, model/*, physics/bike-sim.js, tests/bench.mjs, tests/interact.test.mjs, tests/pedal-drag.test.mjs.
- Worktree (uncommitted) at 06:59: app/main.js, trail/scatter.js, tests/trail-scatter.test.mjs, tests/trail-space.test.mjs.

## Candidate findings from reading (see final report)
- trail-ride.test.mjs:19 run time 109.2 vs design 111
- scatter BUDGET 254k/163k/121k vs DESIGN 10.2 scenery row 189k/138k/83k
- trail-scatter.test.mjs:283 one-side density 0.9x
- trail-course.test.mjs:676-694 best-of-40 timing
- 12 contract tests skip when stubs replaced

## Slow suite result (slow-run1.txt)
- `TRAIL_SLOW=1 node --test --test-concurrency=1 tests/trail-*.test.mjs` -> 190 tests, 178 pass, 0 fail, 12 skipped, 413.9 s wall. exit 0.
- 12 skips are all trail-contract placeholder tests (scenery, cameras, textures/atmosphere/foliage, 6 layers, debug, studio scene, trail scene).
- ride slow 169.6 s (72 runs), masses 8.9 s, jitter 6.7 s; session stations 48.4 s, stop/release 60.2 + 61.6 s, soak 23.8 s; shots slow 6.4 s.
- soak couple on: crash 0, respawn 0 in 10 min (crash path hardly exercised); couple off: crash 1.
- stop and release couple off: 3 of 175 crashed (tolerated by the test).

## Check 5 static
- no em dash, no non-ASCII at all in new src/trail, src/app/scene*.js, space.js, scene-ui.js, tests/trail-*.
- no scratchpad or /tmp path in src or tests. no model/tool names, no marketing words.
- comment runs of 3+ lines: shots.js:15-22 (8 lines, one 244 chars), shots.js:338-341, course-data.js:115-117, ground-data.js:244-246, profile-terrain.js:129-131, trail-rig.test.mjs:21-23.
- bike-sim.js diff since 7ef27b7 is drag-tool damping only (dampedPoint, steadyDamping): not trail.

## Check 3: break it (my scripts in this folder)
- ride-sweep.mjs: 162 full rides, course seeds 13,14,17,23,42,99,1234,31337,100003 x cruise 5,7,9 x couple on/off x frame time fixed 1/60 and two jittered 8-40 ms streams.
  - 162 of 162 clean (finished, events spawn release finish, rest 711.89-711.91 m, 0 faults, 0 frames with a part other than a tyre on the ground, finite).
  - finish time cruise 5: 145.3-145.5 s; cruise 7: 109.05-109.25 s; cruise 9: 94.5-94.8 s.
  - fork bottoming frames max: cruise 5: 4, cruise 7: 3, cruise 9: 8.
  - couple ON: largest tyre gap above the polyline 0.224 m at 540.6 m (the 0.3 m ledge); longest air time 0.37 s; deepest tyre press 35 mm.
  - couple OFF: front wheel up to 0.62 m above ground for 0.65 s at 330 m (seed 99 cruise 5), pitch +28 deg; 14 of 81 couple-off runs over 0.3 m; press up to 48 mm (rim at 58 mm).
  - seed 7 couple off cruise 7: front 0.30 m up at 332 m, vmax 8.3 m/s.
  - cameras each frame (director both aspects, drone fallback, chase, chaseLow, chaseHigh, chaseOver, bar, wheel): 918,276 frames x 2 aspects; lowest 0.40 m above groundY (berm3 fixed), nearest collider 0.353 m (wheel at 325 m seed 17); 0 inside.
- picture.mjs / picture2.mjs: sectionAt vs sim.terrain.height, 805,801 stations per seed (2000 random + 200 per feature + every 1 mm), seeds 7,13,4242,77:
  worst outside plank gaps 1.17 mm (rollers, 610.1 m). Only misses: the 20 mm plank gaps and the 10 mm half gap at each end of the deck (432.00-432.01, 437.99-438.00) where the drawn ground is 0.16 m low.
- scatter-check.mjs: 13 scatters (course seeds 7,13,99; course 7 with scatter seeds 1,2,3,5,8,21,34,55,89,144): 0 colliders within 0.9 m of the centre line (least surface 1.011 m), 0 in lanes (least gap 0.638 m), cameras >= 0.631 m. Wall stones (not colliders): edge as near as 0.722 m, 1-4 stones inside 0.9 m, none inside 0.65 m. Ferns: 88-156 within 0.9 m of centre, nearest 0.525 m; 3-54 ferns in lanes.
- session-break.mjs stations: seeds 13,99 x cruise 5,9 x couple on/off x fixed/jitter: every station holds within 9.45 mm and rides to the finish clean (13 of 16 combos done at time of writing, all clean).
- toss (seed 13, cruise 7, 12 places): crash by pitch, respawn at the station behind, finish; longest away 2.03 s.

## Check 4
- contract.mjs in plain node, no resolver: 13 of 13 "no three" modules import; space.js and scenery.js fail with ERR_MODULE_NOT_FOUND (need three) as planned; no problems in shapes.
- pickTier needs `android` (not in 9.3); index.js:66-72 does not pass it -> low tier never picked automatically. OWN_LADDER = false in index.js:25 (trail ladder not driven).
- polyline 7,728 points (plan measured 7,642).

## Repo state changed while I worked
- HEAD moved 165ad49 -> a345380 -> 3acd4f2 at 07:05. a345380 adds bike/_dev (27 files: DESIGN.md, CONTRACTS.md, notes incl. a copy of this NOTES.md as notes/verify.md, tools) and 3acd4f2 adds bike/_dev/cage/research.json. Branch is pushed (in sync with origin).
- deploy.yml and preview.yml publish the whole tree (publish_dir: .) on push to main and on every PR.

## Later results (after the station sweep)

- Default suite run 2 at HEAD 3acd4f2: 350 tests, 328 pass, 0 fail, 22 skipped, 65.5 s.
- Default suite with every default sim on createSceneTerrain(createTerrain()) through a loader hook: 350 / 328 / 0 / 22, 68.5 s.
- Slow suite (TRAIL_SLOW=1, concurrency 1): 190 tests, 178 pass, 0 fail, 12 skipped, 413.9 s.
- Rider masses 0 to 120 kg: seed 7 96 of 96 clean; seeds 13 and 99 48 of 48 finish, 44 clean (4 crash once with the couple off at 100 or 120 kg on seed 13, then respawn and finish).
- abuse.mjs: odd spawn places land on a valid station; spawn(null) throws TypeError; 40 and 42 repeated crashes still finish; respawn payload says ahead: true after the last station with station 690 behind; dt = Infinity makes session.clock Infinity (main.js caps dt, so not reachable in the app).
- cam-static.mjs: rail, bar, wheel, opening and fixed cameras never in a collider; side 220, sideUphill 96, crash 212 of 11,396 positions inside a collider when held by name over the whole course (push-out belongs to cameras.js, still a stub).
- determinism.mjs: two processes byte-identical; seed changes bumps and scatter only.
- timing.mjs (load about 3.1): createCourse first 27.0 ms then median 3.0; profilePoints median 1.0; buildGroundChunk warm median 1.6; buildScatter first 120.4 then median 47.5; one ride frame median 0.21 ms (cruise 5), 0.33 ms (cruise 7, 9), max 4.5 ms.
- alloc2.mjs: session.beforeStep, sim.step, pose.update grow the heap about 2.5 to 2.8 KB a call in the first 600 frames; session.beforeStep and sim.step reach 0 by 12,000 frames; pose.update residue about 144 bytes a call not resolved.
- pickTier: 0 of 504 argument sets without android give 'low'; src/trail/index.js:66-72 passes no android.
- Repository: orchestrator commits a345380 and 3acd4f2 added bike/_dev (27 files, 316 KB); deploy.yml and preview.yml publish the whole tree except .github and README.md. At the last look the only uncommitted change was a one-line comment edit in src/trail/index.js by another engineer.

## Verdict sent
needs-fixes: one medium (low tier never chosen at the call site), the rest low.

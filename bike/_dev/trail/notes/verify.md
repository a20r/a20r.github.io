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

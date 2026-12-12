# W8/W10 data halves: shots.js and tiers.js (working notes)

Owner files: src/trail/shots.js, src/trail/tiers.js, tests/trail-shots.test.mjs, tests/trail-tiers.test.mjs.

## Log
- start: read CONTRACTS.md, DESIGN 8, 9.3, 10.1, 10.4, 12.1, quality.js, camera.js, course.js, course-data.js.
- scatter.js is still the placeholder at the start (no colliders).
- Measured rides (scratch ride.mjs, seed 7, real sim): cruise 9: clock 94.77 s, vmax 9.71 m/s (8 percent over cruise), wall 1.7 s.
  Time from spawn to sRef = 4 m: 3.37 s at every cruise (0.42 s held, then 0.88 m/s^2 mean). sRef at spawn is 0.162 m.
- The plan's director table breaks its own 2.5 s rule at cruise 9 (measured): 112>134 wall 2.45 s, 318>334 wheel 2.28 s, 644>664 chase 2.22 s.
  Design speeds give 2.44, 2.13, 2.22 s. Table changed: bar from 137, wheel 315 to 338, bar from 394, last chase from 638.
- course.gradeLine has no steps in it: it is 0.05 m above the tread after 510 m and 0.35 m after 540 m. shots.js spreads each step over 6 m
  for its own rail height (sample(): RAIL and TREAD).
- Brook camera of course-data (s 435, d 5) stands 1.65 m from the channel centre line, on the bank (ground 0.9 m above the bed): the heading at 435 is -19 degrees
  and the brook runs along world +Z.
- Spec bar camera (0.2 m behind the stem, 10 degrees down, 80 degree lens) does not see the bar: the grips are 73 degrees below the horizon from there.
  Moved to 0.35 m behind the axle midpoint, 1.6 m up, 12 degrees down: grips at 86 percent of the way to the bottom edge, tyre top at 72 percent.
- Allocation (scratch alloc.mjs, --expose-gc, full gc before each sample of 20000 calls): first version 48 B/call (chase): every number passed to
  sample() was boxed. Now all numbers pass through one Float64Array: 0.01 B/call for every shot, wide and tall. evaluate takes 0.13 to 0.17 us.
  The wheel camera reads the ground beside the tread from a lazily filled table (0.25 m grid) so it does not call course.groundY per frame (was 37 to 100 B/call).
- Bar camera, final: 0.4 m behind the axle midpoint, 1.6 m up, 14 degrees down, direction and up vector from the heading at sRef.
- Slow test first failed at cruise 7: top speed 7.565 m/s is 8.07 percent over cruise. OVERSHOOT in the test is now 1.1 (9.713 at cruise 9, 7.565 at 7).
  At cruise 5 the bike coasts to 6.16 m/s on the grades, so the schedule model is only asserted at 7 and 9; the slow test still checks 2.5 s at 5.

## Real scatter (landed while this package was open; scatter.js still changing, tests/trail-scatter.test.mjs not there yet)
- buildScatter(course): 28,568 tree records, 3,909 colliders at the last look (4,185 and 3,969 on earlier runs), widest 3.5 m (s 70, d -30).
- First run against it: one failure. The plan's opening camera (3.2 m ahead, 1.6 m right) stood 0.07 m inside a 0.46 m trunk at s 2.81, d 1.56;
  the same trunk also hid the bike. No mask keeps the ground beside the start clear: only the 0.9 m corridor is free of trunks.
- Rule moved (test not weakened): the opening is now kind 'pass'. It stands 3.2 m ahead of the start, 0.65 m right (edge of the corridor less the
  0.25 m push-out distance), 0.5 m up, 38 degree lens, looking back at the front lit bike, and pans with it as it rolls by 0.66 m away.
  From sRef 4.2 m it rises to the chase height, slides onto the centre line and opens the lens; it stands until the chase camera's place on the
  rail reaches it (never rolls back), then rolls off; at 12 m it is exactly the chase, where the director cuts (was 4 m).
  Measured on the recorded cruise 9 ride: bike passes at 3.0 s, peak pan 219 deg/s (209 in portrait), opening ends at 5.42 s,
  nearest collider 1.02 m, lowest 0.69 m above the ground.
- The opening is now in the hostile forest test too, so every director camera is clear of trunks by the masks alone, for any seed.
- With the real scatter: nearest collider to any camera position 0.37 m, nearest to the chase rail band 0.76 m.
- Not covered by the masks: side, sideUphill held by name outside their lanes, and crash. In the present scatter 39, 29 and 28 of 1,425
  positions (every 0.5 m) are in or within 0.05 m of a collider. cameras.js has to push those out (scenery.pushOut).
- pose.speed is the raw sim speed: it changes by more than 0.3 m/s between frames on 102 of 5,830 frames of the cruise 9 ride (7.45 to 6.32 at 370.9 m).
  The rail cameras stand lag * speed further back, so raw speed moves the chase camera by up to 0.42 m in one frame. With the speed low-passed
  at 0.35 s before evaluate the worst frame is 0.043 m. The caller has to low-pass (shots.js is stateless).

## tiers.js
- pickTier: override, then android with memory or cores of 4 or less -> low, then touch with shorter side under 600 -> phone, else desktop.
  android defaults to false and index.js passes minSide and no android flag yet, so low is never picked automatically until it does.
- TIERS gained mist (true, true, false). createLadder gained deviceRatio and the getters planRung, bottom, locked, tooSlow.
- Ladder steps by tier: desktop 11 (rungs 1,2,3,4,5,6,7,8,8,9,9), phone 9 (1,2,5,6,7,8,8,9,9), low 2 (9,9); at device ratio 1: desktop 8, low 1.
- index.js does not call ladder.sample yet and its apply callback does not set the pixel ratio or the shadow map: without that, rungs 1, 5, 8 and 9
  buy nothing, the first step is undone and the ladder locks.
- Mutation check of the tier tests (12 single edits of tiers.js in a scratch copy): every one fails at least one test.

## Test runs (final)
- see the report; full suite run one file at a time: node --test --test-concurrency=1 tests/

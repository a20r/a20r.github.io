# W5/W6 data halves: working notes

Owned: src/trail/ground-data.js, src/trail/scatter.js, tests/trail-ground.test.mjs, tests/trail-scatter.test.mjs.

## Decisions (ground-data.js)

- Row stations are global for the course (cached per course object), on table knots. 0.5 m base; an interval is split to 0.25 m and then to 0.05 m
  while the chord of macro(s) across it misses a knot by more than 1.5 mm. This gives 0.25 m on rollers, dip and slab ends by itself and 0.05 m on
  the bridge ramps (the plan says 0.25 m on ramps: that would miss by 13 mm, the ramp curvature is 6h/ramp^2 = 1.67 1/m).
- A face (step, or either end of the bridge deck) is four rows at one station: before with ground normal, before with face normal, after with face
  normal, after with ground normal. Face quads only where the two sides differ in height.
- Heights come from course.groundY at the vertex; at a step the side is fixed with course.surface and course.fromWorld (public API only).
- Under the plank deck the ground is sunk by PLANKS.sink (0.16 m) for |d| <= 0.35, back to 0 at 0.6, so plank tops are not coplanar with ground.
- Normals from grid neighbours (rows i-1, i+1 from the global row list, so chunk edges agree bit for bit), one sided at faces.
- uv is world X, Z in metres (not s, d): continuous across the 4 m edge and far from the trail.
- WEIGHTS gained an eighth entry, windrow. The first seven sum to 1.
- sectionAt = max(ground rows at d = 0 as stored in Float32, bump tops on their sheared chord frames, plank tops).

## Decisions (scatter.js)

- Trees: gates first (pairs of mature maples, birches in the birch zone, trunk centre 1.2 to 2 m from the tread edge every 12 to 20 m, not at berms,
  bridge, slab, drop, nor on the side of a locked-off camera), then each stand on its own jittered lattice (5.5 m sugarbush, 6 m elsewhere), one clump
  per cell, clump sizes 2/3, 1 and 4/3 of the mean taking turns, stems on a ring around the clump centre, gap discs of 3 to 5 m radius on a 20 m lattice.
- Stand targets (STANDS): sugarbush 400, hardwood and ledge 870, hemlock 950, birch 850 with 400 in the clearing (clumps every other cell), field edge 500.
- Band: whole to 30 m from the trail along Z, 0.2 at 38 m, 0.05 at 56 m, none beyond. (60/0.05 and 40/0.25 put seed 3 over the phone budget.)
- A stem is rejected by course.density (openings, corridor, lanes, camera spots), bark within corridor + 0.6 m, bark within 0.6 m of a lane or camera,
  its collider circle too, the brook channel, 1.2 m of a wall line, 6 m of the sugarhouse, 0.8 m bark to bark of another trunk.
- Records sorted by X then Z. Y = fround(groundY(fround X, fround Z)). treeSpecies, treeFlags, treeRadius ride along as parallel arrays.
- Triangle rule: TRIANGLES (wood and cards per archetype and level from TECH 2.2, cover per item), DRAWN (window and ranges), countDrawn applies both.
  BUDGET = enforced total - bike main - bike shadow - features row of plan 10.2: 254,000 / 163,000 / 121,000.
- Cover: ferns in colonies along the tread edges plus drifts and gaps, saplings (beech thickets, gap maples, striped maple, sugarbush seedlings, ledge
  shrubs, hobblebush at the brook), tread leaves 5 a metre, boulders 0.3 a metre in rocks and ledge, one fallen trunk per 50 m.
- Props: sapPosts/blazes/board are 5 floats (X, Y, Z of the foot, trunk radius, tree index); sapLines pairs of post indices; sapCrossing one pair;
  wallStones 8 floats (Y = stone centre, scale = size, lean = tilt, tint = moss share); sugarhouse [X, Y, Z, yaw].
- Colliders: trees (index = tree index), boulders, 0.5 m pieces of fallen trunks, the sugarhouse; ranges tells which is which.

## Measurements

- ground-data.js landed (first version). node --test tests/trail-ground.test.mjs: 16 pass, 0 fail.
  1,739 rows (0.5 m: 1498 intervals, 0.25 m: 198, 0.05 m: 30, 4 faces of 4 rows); 103,640 triangles, 55,118 vertices in 40 chunks, 2,400 to 4,824 a chunk.
  Full 5 mm sweep (159,908 samples) takes about 70 ms, so it runs in the default group: worst 1.170 mm at 610.100 m. Worst chord 1.169 mm.
  Bump tops exact (0.0000 mm), worst on a bump flank 0.0017 mm. Chunk build: 1.5 ms warm, 4 ms median cold, first chunk 20 to 40 ms (plan + JIT).

- scatter.js landed. node --test tests/trail-scatter.test.mjs: 20 pass, 0 fail, about 1.1 s.
  Seed 7: 3,383 trees (maple 483, pole 1224, beech 493, birch 773, conifer 410), ferns 582, saplings 396, tread leaves 3469, boulders 54, logs 14,
  180 sap posts, 165 lateral lines, 8 blazes, 936 wall stones, 3,707 colliders. buildScatter 92 ms cold, 35 to 42 ms warm.
  Trees per hectare where the course lets a tree stand, whole band: sugarbush 411, hardwood 820 / 857 / 878, birch clearing 420 (around it 839),
  hemlock 895, ledge uphill 930, field 0. Seeds 12, 3, 21, 40 also stay inside every range (hardwood least 807, ledge uphill least 819).
  Worst frame, trees + cover + ground: desktop 210,412 of 254,000 at 356 m; phone 151,242 of 163,000 at 351 m; low 91,484 of 121,000 at 357 m.
  Other seeds, phone: 12: 155,958; 3: 162,310; 21: 153,648; 40: 156,864.
  Most instances in a refill (desktop): 1170 trees, 253 near; per archetype near/far maple 98/266, pole 129/424, beech 56/169, birch 98/330, conifer 125/332;
  cover fern 145, sapling 107, leaf 278, boulder 30, log 5.
- Mutation checks on a scratch copy (mut/): 31 of 37 mutations caught. Not caught: a second line of defence exists (course.density) for the camera spot,
  vista and sapling-in-lane mutations; one mutation was a no-op; the sap-line crossing check is nearly redundant with the same-side rule.

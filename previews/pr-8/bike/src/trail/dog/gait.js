// Owner: fiona gait. How the dog moves: from the follower's state to a pose of her skeleton every frame, with her paws planted by leg IK.
// Figure space as skeleton.js (+X forward, +Y up, +Z to her right); the figure stands at the follower's x, y, z turned by its heading (world).

import { G } from '../course-data.js';
import { lcg } from '../rng.js';
import { LIMITS, POSES, TONGUE_HANG, pointsFor, createPose, setPose, poseWorld } from './skeleton.js';
import { createBody, IO, STATE } from './muscle.js';
import { CURVES, KNOTS, WAY, RISE, FOLD, BLADE, COLUMNS, limbTable, rollOver, rollFade } from './stride.js';

export const LEGS = ['frontL', 'frontR', 'hindL', 'hindR']; // the order of every per-leg list here
// Values for the follower's tune that suit her short legs: she trots from 1.1 m/s and gallops from 2.75. Her strides are those measured on dogs,
// scaled to the height of her withers: 2.6 a second at an easy trot of 1.8 m/s, 3.4 at a gallop of 7 m/s. Between a trot and a gallop she changes at nearly the same speed
// both ways, as dogs do, but out of the gallop only as she gathers.
// Optional: createFollow({ tune: FOLLOW }).
// The last of heel keeps her at a trot as she comes up to the rear wheel. yaw and swerve: she goes across the trail more gently and turns sooner to the
// way she goes, so her paws do not land beside her line and one leg finds the other out of its way.
export const FOLLOW = { gait: [0.25, 0.12, 1.1, 0.9, 2.75, 2.6], falls: [0.95, 0.2, 0.9], stride: { walk: [0.274, 0.223, 0.548], trot: [0.274, 0.2225], gallop: [0.238, 0.26, 4.2], time: 0.06 }, heel: [1.4, 2.2, 0.3, 2.3], yaw: [0.2, 0.2, 2.2], swerve: [1.2, 3, 3.5, 14, 1.4] };

// Metres, seconds, radians. A list of four is one value per gait: standing, walk, trot, gallop. A pair [fore, hind] is one per pair of legs.
export const GAIT = {
  shoulder: [0.234, 0.230, 0.222, 0.217], // height of the shoulder joints over the ground
  hip: [0.241, 0.239, 0.233, 0.23], // height of the hip joints
  duty: [[0.7, 0.66, 0.415, 0.34], [0.7, 0.66, 0.38, 0.34]], // [fore, hind] share of a stride a paw is down, before her reach shortens it
  reach: [[0.26, 0.26, 0.3, 0.355], [0.27, 0.27, 0.28, 0.355]], // the most a planted paw travels under her in one stance
  centre: [[0, 0.002, -0.02, 0.008], [0, 0.006, 0.004, 0.02]], // the middle of a stance lies this far ahead of the paw's rest place
  track: [[1, 0.8, 0.4, 0.44], [1, 0.95, 0.7, 1.05]], // share of the rest width between left and right paws: her fore paws run in near her middle line, her hind paws outside them
  lift: [[0.02, 0.036, 0.0365, 0.0575], [0.02, 0.03, 0.0265, 0.0425]], // how high a swinging paw clears the ground
  higher: [[0, 0, 0.0135, 0.0075], [0, 0, 0.0095, 0.0075]], // and how much higher per m/s
  neck: [-0.1, -0.12, -0.13, -0.27], // the neck's carriage, rad over its rest pose: 44 degrees up when she is at ease, stretched forward when she runs
  // when each paw lands, as a share of the stride, in LEGS order; walk: four beats, left hind first; trot: diagonal pairs; gallop: rotary, both hinds then both fores
  beat: [[0.165, 0.665, 0, 0.5], [0.165, 0.665, 0, 0.5], [0.5, 0, 0, 0.5], [0.592, 0.422, 0, 0.147]],
  shift: [3, 0.5], // strides per s the beat of a paw on the ground may come forward when the gait changes, and when she changes her lead in the gallop: there half a stance is too short to roll over a paw
  blend: 0.09, // s between two gaits
  // Her shoulders and her hips rise and fall as a body under gravity does on the push of these footfalls (muscle.js): no drawn curve.
  // beat: at these speeds (m/s) the fore paws and the second hind paw land then, the first hind paw at 0: spread out in a slow gallop, gathered in a fast one
  // flex: rad the spine bends each way at no speed, and more per m/s, the most, and its mean arch; arch: the phase it is most arched
  // lead: rad/s of turn that changes the lead, s to change it
  // swap: strides between two changes of lead on a whim, from and to, and strides after which the hind lead follows the fore, from and to
  // rush: m/s from which she runs all out and at which she does in full: too fast to go round a fore leg, so her hind paws run this share of the rest width wider
  // sway: rad her hips and her shoulders turn with the leg of theirs that leads, roll: rad her hips roll with it; side: s in which both go over with a change of lead
  gallop: { sway: [0.06, 0.045], roll: 0.045, side: 0.1, beat: [[3, 0.614, 0.406, 0.225], [5, 0.62, 0.406, 0.15], [7, 0.592, 0.422, 0.147]], flex: [0.06, 0.03, 0.3, 0.03], arch: 0.93, lead: [0.3, 0.3], swap: [6, 16, 0.3, 1.2], rush: [7, 9], wide: 0.35 },
  // duty: a slow trot has no flight: the share a paw is down more than the gait's own at the first speed, [fore, hind], gone by the second
  // after: share of a stride a hind paw lands after its fore paw at the first speed and from the second on: the fore paw of its side is out of its way by then
  // flex: rad her back bends each way, twice a stride, most arched just before a pair lands; sway: rad her hips and her shoulders turn with the legs; roll: rad her hips roll to the lifted leg
  // quick: m/s from and to which the curves of a quicker trot take over, and m the middle of a stance then lies further ahead, [fore, hind]: she reaches out with her fore legs and pushes with her hind ones
  // flop: how much more her ears and her tail take of its small quick bounces
  trot: { duty: [1, 1.8, 0.14, 0.083], quick: [1.4, 1.8, 0.015, -0.006], after: [1, 2.6, 0.049, -0.027], flex: 0.045, arch: 0.475, sway: [0.07, 0.025], roll: 0.05, flop: 1 },
  walk: { swing: 0.2, sway: [0.08, 0.05], roll: 0.04, shift: 0.006 }, // the same for the walk; swing: s a paw is off the ground however slowly she walks; shift: m her weight moves off a lifted hind paw
  spine: { loin: 0.55 }, // share of the spine's bend the loin takes
  blade: { turn: 0.7, ease: 0.012 }, // the shoulder blade: share of the fore limb's lean it takes as she stands, s it lags; walking and running it turns as measured (stride.js)
  // toes: rad they curl while the paw is carried, rad they bend down at the most where she sits on her hocks, shares of its swing over which they come level with the ground again, m from their joint to where they
  // stand on their tips and to the ends of the hair on them, s they lag carried, planted and bent up by the ground they hang over, rad/s that bends them by at the most; stub: m a stone ahead of a paw may stand over the ground before its toes lie up on it
  toes: { curl: 0.55, sit: -1.5, level: [0.5, 0.8], tip: 0.018, end: 0.028, ease: 0.035, down: 0.006, bent: 0.006, fast: 80, stub: 0.003 },
  // her body as masses moved by muscles (muscle.js) while she walks, trots and gallops: s over which it takes her over and lets her go;
  // after: s after a landing before it does
  // paw: rad a planted paw's pastern gives under her weight at the most, give: rad/s it does so at the most, slack: m short of the leg's full
  // length over which it gives none; flesh: s over which what her muscles show follows what they do; arch: rad of bend that shows as all
  // of the round or the hollow of her back (flesh.js); ends: m over her mean height each gait has her at as a paw lands and lifts
  // use: 0 no muscles, she glides; 1 they carry her and show in her flesh; 2 they move the rest of her too: the bend of her back, her roll, the
  // slide of her blades under load, the give of her pasterns
  body: { blend: 0.15, out: 0.12, after: 0.15, paw: 0.12, give: 14, slack: 0.03, flesh: 0.05, arch: 0.45, ends: [0, -0.001, 0.003, -0.014], use: 2 },
  // crouch, deep: m her body may sink so a planted paw stays planted, standing and running; land: m more for a paw that has just come down, gone a quarter of a stride later; done: share of a stance from which a leg at full stretch lets go instead, room: m past it
  // back: m/s she comes up again; sink: m/s she goes down at the most, and soft: s that takes to build, each in the slower gaits and at a gallop; flat: a leg that reaches no further down than this (m) lets go
  // slack: share of a leg's full length a planted paw may be from its joint; roll: m short of it from which its paw rolls over the toes, [fore, hind]
  // off: m over its print from which a paw is let go, past the first third of its stance; wait: m her leg may be short of the ground as a paw lands: further, and it comes down a frame later
  // spare: m her shoulders and hips stay under the height her stride lets the legs reach from
  stretch: { crouch: 0.03, deep: 0.025, land: 0.015, back: 0.15, sink: [0.45, 1.2], soft: [0.015, 0.035], flat: 0.07, slack: 0.985, roll: [0.01, 0.03], room: 0.0004, done: 0.62, off: 0.01, wait: 0.012, spare: 0.001 },
  // when she stands: a paw further than `off` from its place steps back to it in `time` s, and further than `seat` to sit, or a fore paw `knee` behind it; ahead: s of her speed the step leads by
  // going: m/s from which a paw that is ahead of its place is left there for her to come up to
  // still: under this speed (m/s) she stands still; apart: m along and across within which no paw comes down by the other one of its pair, walking or standing
  step: { off: 0.05, seat: 0.015, knee: 0.008, time: 0.2, ahead: 0.12, going: 0.15, still: 0.02, tap: 0.012, apart: [0.08, 0.046] },
  // off: share of its swing over which a paw gathers its speed off the ground; clear: m over the ground at the least, graze: for a leg that falls short of its paw's path
  // face: how many times as far up as away from its print the ground counts for a paw
  // s of smoothing: smooth: on the ground under a lifted paw, aim: on where it lands
  // pace: how slowly and how quickly a paw may swing, of its gait's own way, when it has to wait or to catch up: her legs swing in much the same time whatever she does
  // behind: m further back than its stride would have it lift, at which a paw lifts before its beat, as her stride shortens
  // late: m/s at which the place a paw is about to land at still moves once the paw is half way there, at the most, and more of it per m/s of her speed; m/s it moves aside at the most
  // across: m a paw lands to one side of its place at the most, as she turns or goes aside
  // trail, reach: shares of a swing, per gait, over which a lifted paw gives up the ground's speed as it leaves and takes it up before it lands
  // side: m each lifted paw swings off its line, outward positive, per gait, [fore, hind]: the fore paw in as it leaves, the hind paw out as it comes, so they pass
  // bow: m a fore paw keeps from the other one as it swings by it; lean: share of the lean of her body its way takes
  // first: a paw that lifts from across the other one of its pair goes aside before it goes ahead: share of its swing it does so in, m left between the two as that sets in, m over which it does, m along within which they are beside each other
  // tuck: m a paw keeps from its joint as it passes under it, [fore, hind]; under: m it stays below its joint, m over which that sets in; hang: m under its joint above which it is no longer reached for across
  // settle: share of its swing, the last of it, over which a hind paw comes down off its heel
  swing: { off: 0.12, settle: 0.08, clear: 0.005, graze: 0.001, face: 2, smooth: 0.03, aim: 0.035, pace: [0.7, 1.3], behind: 0.04, late: [0.4, 0.83, 0.5], across: 0.035, trail: [0.1, 0.2, 0.2, 0.07], reach: [0.1, 0.2, 0.2, 0.06],
    side: [[0, 0, -0.012, 0], [0, 0.02, 0, 0]], bow: 0.055, first: [0.4, 0.03, 0.06, 0.07], lean: 0.4, tuck: [0.115, 0.135], under: [0.1, 0.012], hang: 0.08 },
  // legs that pass each other. thick: m a fore and a hind leg measure from the middle of the bone to the skin, [below the elbow or stifle, paw], each at its upper and lower end
  // room: m left between them, per gait: the quicker her legs go by each other the less well it is foreseen where they will be
  // from: share of its swing from which a hind leg looks out for the fore leg of its side; step: s from one look ahead to the next, look: how much each counts, now first
  // quick: rad/s of the spring that carries it aside
  // high: shares of the way from its joint to its paw: where they meet above the first it turns its stifle out, under the second its paw is carried out
  // lever: m that place must be off the line from joint to paw for the turn; splay: sine of the most it turns
  // most: m a paw is carried out, lean: and how many times as far as it hangs under its joint
  // within: m the way round may be before it goes by on the inside, if that is half as far; touch: m apart under which legs are put apart at once; clear: m/s at which one that was in the other's way before it was let go gets out of it
  pass: { thick: [[[0.021, 0.018], [0.016, 0.017]], [[0.016, 0.0145], [0.0135, 0.0145]]], room: [0.008, 0.008, 0.008, 0.015], from: 0.4, step: 0.03, look: [1, 1, 1, 1, 0.7, 0.35], quick: 35,
    high: [0.4, 0.75], lever: 0.015, splay: 0.6, most: 0.11, lean: 0.7, within: 0.06, touch: 0.003, clear: 1 },
  // the legs' joints: skeleton.js LIMITS, but the stifle and the hock open as far as its extended gallop pose has them
  // the upper arm and the thigh keep within these turns from rest, where the coat still holds its shape
  // open: the elbow and the stifle open no further than this: near straight a hair of reach is a great turn of the knee, which is what snaps;
  // bent: rad short of that the elbow and the stifle keep at a gallop, where the leg goes by so fast that the last of it is a snap in one frame
  // land: and no further than this where a paw lands, so the leg that reaches for the ground has still to open, not to shut
  // soft: rad before its limit from which a carried wrist folds ever more slowly; flick: rad/s it folds at the most as the paw leaves the ground
  joint: { elbow: LIMITS.elbow, wrist: LIMITS.wrist, stifle: [LIMITS.stifle[0], 0.6], hock: [-0.75, LIMITS.hock[1]], upperArm: [-1.05, 1.05], thigh: [-1.2, 1.25], planted: 0.3, open: [-0.15, 0.6], bent: [0.25, 0.22], land: [0, 0.5], soft: 0.7, flick: 46 },
  // slope: rad of ground pitch the toes lie along at the most; step: share of the walk's curves a paw folds by in a single step
  // flat: m its pad may be up and still count as standing; lie: s she takes to turn it flat as she stands
  paw: { slope: 0.45, step: 0.5, flat: 0.001, lie: 0.05 },
  // sit: s to sit down and to get up, and in which she turns from the one to the other, as she has a weight; hop: m the shoulders rise as she gets up
  // her hind paws step in under her, one after the other, from the share `step` of the way down on. There they stand still: from the share `heel` on they
  // go down on their heels as her hips come down, and as she gets up her hips rise over them. Not before the share `free` do they step again
  // lie: s they take to turn flat or back meanwhile; splay: sine of how far her stifles turn out; sole: m over the ground the pad of a paw on its heel keeps, a hair into the floor: its hair gives
  // fold: m the ground under a hock and under a hind pad may be over that under her hips: with more, her leg is folded as far as it goes and holds her hips up
  sit: { down: 0.7, up: 0.55, turn: 0.05, hop: 0.012, step: 0.03, heel: 0.3, free: 0.3, lie: 0.02, splay: 0.22, sole: -0.002, fold: [0.025, 0.055] },
  // leap: share of the arc's slope her body takes, the most of it, s to turn into it and out of it; sag: m her paws hang under her in the air
  // tall: m her shoulders and hips stand higher over the ground as she comes down; land: 1/s her legs take up the fall she lands with; off: 1/s at which the way her trunk was moving as her last paw left the ground goes over into the arc
  // ears, tail: rad her ears float up and out and her tail lifts while she is in the air
  // draw: share of their swing to which she draws her hind legs in under her in the air
  leap: { draw: 0.55, pitch: 0.8, most: 0.6, turn: [0.05, 0.1], sag: 0.02, tall: [0.07, 0.04], land: 17, off: 25, ears: 0.5, tail: 0.3 },
  // a joyful bound: hop: m of extra spring, crouch: how much of that she goes down by first and up by the more after it, rate: 1/s she follows the two with; more: how much more her back bends; out: 1/s it dies down at the most, when it is cut short
  bound: { hop: 0.01, crouch: 2, rate: 40, more: 1.4, out: 6.3 },
  // step: s over which a step in the ground under her is taken up in the air, the most of it, and 1/s it is taken up with on her legs, as a weight on springs would: from no speed, not at once; rock: share of the height of what her paws stand on, s of smoothing
  // lean: share of the slope by which the middle of a stance moves up the hill, far: m of it at the most
  ground: { step: 0.07, most: 0.15, rate: 24, rock: [0.5, 0.08], lean: 1, far: 0.07 },
  lean: { turn: 0.7, bank: 0.5, most: 0.4, bend: 0.12, curl: 0.2 }, // share of the turn's lean and of the ground's bank she takes, the most; spine bend per rad/s of turn, the most
  // head: yaw and pitch she may turn it running and at rest; rate: 1/s of the turn (and of a glance)
  // ride: her head as a weight on the neck, rad/s and damping up and down, and to the side: it lags what the stride does to her chest, and the neck makes up the difference, m of it at the most; rad/s the neck is stiffer at a trot
  // eyes: rad her eyes reach with ease by themselves, across and up (gaze.js). They go first: while what she looks at is within that reach her head keeps still, running
  // within the share `busy` of it. late: s after them that her head sets out, for a point just out of their reach and for one far out; leave: share of the reach it
  // stops short by; rest: s she holds her eyes aside before her head comes round by itself, and s it takes; ease: the shares of their reach from which that is aside, for a small move her eyes alone have followed and for what a turn of her head has left them, and up to which it comes round; dip: s, of the speed it turns with, that it dips by
  // yaw: rad it goes round running and at rest; turn: rad/s it is asked to turn with at the most; live: rad of its reach it keeps for its wandering, and rad that may take it past it; chest: share of it her shoulders take at rest
  // away: somebody further round than that, rad from which and back to which: she looks round at him as far as she gets for so many s, from and to, then ahead again, rad to his side, for so many, and so on
  // pitch: rad it goes down, and up running and sitting; rise: rad up from which her neck stands up with it, the share of the rest that takes, and rad her head may be up against her neck
  // moving: (rad/s)^2 under which what she looks at counts as standing still: at rest, and so much more at a walk and at a run
  // over: rad past straight behind her in which she goes on looking over the same shoulder; calm: share of its wandering her head keeps while she watches somebody
  // tilt: rad she cocks her head at the camera; cock: s from one time to the next, from and to, s one lasts, and the share of tilt it has; air: share of a leap's pitch the head takes
  // carry: how she carries her nose, a value per gait. low: rad it is under the line of her sight, so that she looks up from under her brow; held: rad over the way the ground goes that it comes up to by itself.
  // For what is higher her eyes go on alone, as far up as `reach`, and only the rest is her head's. steep: rad up from which her nose sinks less and less, and rad from which only the last share of it is left; pants: the share less with her mouth open at rest
  // nod: the share of her neck's nodding her head takes on at a gallop, and the s it is behind it
  // drift: rad her head wanders about what she looks at: yaw slow and quick, pitch, tilt, and the neck's carriage; shake: rad of roll, turns per s, rad of yaw, s it lasts; grin: rad her head lifts with it
  head: { yaw: [0.6, 1.35], turn: 7, live: [0.06, 0.04], chest: 0.12, away: { from: [0.36, 0.24], look: [0.9, 1.9], ahead: [5, 18], aside: 0.35 }, moving: [0.005, 0.02, 0.1], pitch: [-0.36, 0.42, 1], rise: [0.3, 0.2, 1.02], carry: { low: [0.21, 0.19, 0.19, 0.2], held: [9, 0.1, 0.02, -0.05], reach: 0.26, steep: [0.52, 1.1, 0.25], pants: 0.65 }, rate: [7, 11], ride: [12, 0.6, 7, 0.7, 0.03, 8], neck: 0.3, tilt: 0.2, share: 0.5, eyes: [0.24, 0.19], busy: 0.4, late: [0.12, 0.03], leave: 0.35, rest: [2.4, 1.3], ease: [0.8, 0.15, 0.08], dip: 0.02, over: 0.5, calm: 0.3, cock: [14, 45, 1.4, 5, 0.4, 1.2], air: 0.5, eye: [0.15, 0.095], drift: [0.13, 0.04, 0.07, 0.06, 0.05], shake: [0.45, 4.6, 0.12, 0.7], grin: 0.12, nod: [0.25, 0.05] },
  // Ears, tail, tongue and jaw are masses on damped springs that the motion of what they hang from throws about; kicks are rad per m/s of its speed.
  // ear: wind [rad back, rad out] at full speed, speed [m/s of half of it]; kick: how a change of speed forward and of the head's rise throws them back, and of the rise throws them out
  // spring: [rad/s, damping, rad/s per m/s of speed, more damping per m/s: the wind steadies them] at the root, [rad/s, damping] at the tip;
  // stop: rad back at which it meets her neck; tip: share of the root's swing the tip adds; whip: share of the root's turning the tip is left behind by
  // gust: share the wind on each ear comes and goes; fly: rad they fly out in a shake; turn: how a quick turn of the head throws them; twitch: s between two flicks of an ear at rest, the least and the mean of the rest, and rad/s of one
  ear: { wind: [1.3, 0.35], speed: 5, kick: [0.5, 11, 12], spring: [13, 0.35, 1, 0.04], tipSpring: [15, 0.4], tip: 0.5, whip: 0.6, most: [-0.6, 1.7], stop: 1.9, gust: 0.15, fly: 0.9, turn: 0.8, twitch: [1.5, 9, 4] },
  // tail: world pitch of its three bones (up is negative) running, at a gallop, where it streams out behind her and steers, and standing; wag: rad of swing running, standing, sitting, and the lag from bone to bone; rate: wags per s sitting, standing, running, and more with joy
  // drift: rad its carriage wanders up and down and to the side; burst: she wags when her noise is over this at a run and at rest, share its rate and its width vary
  // kick: rad per m/s the rise of her hips throws it down by; spring: rad/s and damping of its root, of the two bones beyond; whip: share of the turning of the bone before that each is left behind by
  // hips: rad it wags her hips; pitch, yaw: shares of her hips' own pitch and turn it takes with it
  // swift: m/s from which and by which the wind of her speed lays it back; back: rad each bone goes down for that: it is made with a curve up to its end, and at a gallop its hair streams out nearly level
  tail: { run: [-0.4, -0.2, -0.15], fast: [-0.1, 0.02, 0.06], swift: [1.6, 5.2], back: [0.01, 0.15, 0.17], stand: [-0.42, -0.22, -0.14], wag: [0.26, 0.38, 0.42, 0.8], rate: [2.6, 3.2, 3.3, 0.6], kick: 6.5, spring: [14, 0.45, 17, 0.45], whip: 0.6, hips: 0.045, pitch: 0.6, yaw: 2.2, drift: [0.14, 0.1], burst: [0.45, 0, 0.2, 0.3] },
  // mouth: it is shut but at a gallop and while she pants. open: how far panting at rest and running, more with joy; cool: shares of that warmth between which it comes open at a gallop; pant: its swing at rest and running, its beats per s at rest (she breathes with her stride at a run), and the share of them it slows down to as she cools; tongue: rad to one side, kick and spring of its bounce
  // heat: how warm a trot makes her against a gallop, s it takes and s she takes to cool down; pants: how warm she is when she begins to pant and when she stops, and how much sooner if she swallows just then; calm: breaths per s with her mouth shut
  // drift: how far its opening wanders; grin: more open in a grin if it is open; side: s between two changes of the side the tongue hangs on; rate: share the panting quickens and slows; kick: how the rise of her head throws her jaw
  // breath: the share of a stride before which a breath begins at a trot and a gallop, and how firmly it is held to that, 1/s
  // out: the opening at which all of the tongue is out; swallow: s between two at rest, from and to, s her mouth is shut for one, and s more at the most once she has cooled down a little; gulp: s between two with her mouth shut, from and to, and rad her nose dips then, all that shows of one; blade: the tip's swing with her breath (rad), how much of
  // the tongue's bounce it takes, how much farther to the side it hangs than the tongue turns, and the share the tongue slides in at each breath; gallop: how much more she opens at a gallop
  mouth: { open: [0.9, 0.86, 0.03], cool: [0.12, 0.26], heat: [0.25, 12, 28], pants: [0.46, 0.3, 0.06], calm: 0.4, gallop: 0.04, pant: [0.05, 5.2, 0.08, 0.35], spring: [14, 0.8], kick: 1, tongue: [0.05, 12, 13, 0.6, 0.1], swallow: [7, 13, 0.4, 2.6], gulp: [15, 50, 0.035], drift: 0.02, grin: 0.03, side: [5, 12], rate: 0.3, breath: [0.45, 1.5],
    out: 0.26, hang: [0.62, 0.74], blade: [0.1, 1.4, 4, 0.05] },
  joy: { taps: [25, 70, 3] }, // s between two fits of tapping her front paws while she waits sitting, and how many taps
  dash: { time: 0.5, more: 0.25, neck: 0.1, ears: 0.3 }, // a dash to catch up: s it lasts, how much more she rocks and bends, rad her neck stretches down, how much further back her ears lie
  // at rest: hold: share of the time head, neck and weight keep still between two moves; shift: rad her chest turns and rolls as her weight shifts, m her hips sway standing; rad her head nods with each breath, flank: how far her flanks and her ribs go with it (flesh.js); look: how much more her head wanders
  rest: { hold: 0.75, shift: [0.07, 0.045, 0.005], breath: 0.008, flank: 0.8, look: 0.8 },
  // her face, where the figure has one: s between two blinks, from and to, and s one lasts; squint with her speed, a grin and joy; brow raised looking up at rest and the s it takes; grin with joy
  face: { blink: [1.5, 6, 0.14], squint: [0.35, 0.5, 0.25], brow: [0.7, 0.15], grin: 0.3 },
  push: 30, // m/s2, the most of what throws them about that her head, ears, tail, tongue and jaw feel
  // no two strides alike, by her seed; amount: 0 makes every stride the same. land: m a paw comes down off its place, along and across; lift, reach, flex: share
  // beat: share of a stride a paw is early or late; centre: m; when: share of a stride the spine's arch comes early or late
  // foothold: m ahead and behind a paw looks for flatter ground, half the length it measures over, m of step it prefers its own place by
  vary: { amount: 1, land: [0.016, 0.01], lift: 0.26, beat: 0.018, reach: 0.06, centre: 0.008, flex: 0.2, when: 0.02, foothold: [0.035, 0.025, 0.004] },
};

const TAU = 2 * Math.PI;
const LONGEST = 0.25; // s, the longest frame taken as one
const [STAND, WALK, TROT, GALLOP] = [0, 1, 2, 3];

// every number that lasts from one frame to the next lives in one array: a number kept in a closure variable is boxed at every write
// the frame and where she is
const DT = 0, OX = 1, OY = 2, OZ = 3, CH = 4, SH = 5, CY = 6, SY = 7, ARC = 8, S_AT = 9, D_AT = 10, GROUND = 11, SLOPE = 12, BANK = 13;
// arguments and results of ground(): a point in figure space, the height there and the pitch of the ground along her
const QX = 14, QZ = 15, GY = 16, GP = 17;
// her stride
const PHASE = 18, PHASE_LAST = 19, DPHI = 20, LAMBDA = 21, SPEED = 22, JOY = 23, LEAD = 24, BETA = 25, CENTRE = 27, TRACK = 29, LIFT = 31;
// states that ease: sitting and how fast she sits down, in the air, the pitch of the arc, a step taken up, what her paws stand on, how far she sinks to keep a paw down
const SIT = 33, SITS = 34, AIR = 35, AIR_PITCH = 36, STEP_Y = 37, ROCK = 38, DROP = 39, Y_LAST = 41, S_LAST = 42, SIT_V = 43;
// the trunk asked for and found
const XC = 44, HIP_Y = 45, SH_Y = 46, FLEX = 47, ROLL = 48, YAW = 49, BEND = 50, P_ROLL = 51, SWAY = 52, REF = 53, PITCH_P = 54, PITCH_C = 55, BOB = 56, HIP_X = 57, SH_X = 58;
// clocks
const WAG = 59, SLOW = 60, PANT = 61, IDLE = 62, SWALLOW_AT = 63, SWALLOW = 64, TAP_AT = 65, TAPS = 66, TAP_T = 67, CLOCK = 68;
// what the things that hang on her feel, in the steps of her body (muscle.js): the height of her neck's foot, of her hips and how far that foot
// is off her middle line, as the last frame drew them, then where and how fast each was a step ago
const OFF_N = 69, OFF_H = 70, OFF_Z = 71, AT_N = 72, AT_H = 73, AT_Z = 74, GO_N = 75, GO_H = 76, GO_Z = 77, V_LAST = 78, CURL = 79, CAP = 80, LEAN = 82;
// what varies: strides run, the leads of fore and hind paws, when the next change of lead is due and when the hind lead follows
const COUNT = 84, LEAD_F = 85, LEAD_H = 86, LEAD_AT = 87, H_AT = 88;
// the chest's own turn and roll at rest, how far into a dash, a shake and a grin she is, and the clocks of tongue, lids, brow and ears
const C_YAW = 89, C_ROLL = 90, DASH = 91, SHAKE = 92, GRIN = 93, HIPS = 94, TONGUE_AT = 95, BLINK_AT = 96, BLINK = 97, BROW = 98, TWITCH_AT = 99;
// her muscles: how much they are in charge of her trunk, 1 if they were last frame, 1 while they run or fade out (they start from rest), s no step has
// covered yet, 1 if her body moved in this frame's steps; for shoulders and hips, the heights her body showed last frame and m/s they sink for a stretched leg;
// what they are handed: the heights the gait wants shoulders and hips at, and the ground under her
const MODEL = 100, LIVE = 101, SHOWN = 102, LEFT = 103, RAN = 104, Z_LAST = 105, SINK = 107, ASKED = 109;
// how fast the trail turns where she is (1/m), m she goes aside of where she faces in a stride and rad she turns in it, where she was and faced last frame
const TURNS = 112, ASKEW = 113, SPIN = 114, WAS_X = 115, WAS_Z = 116, WAS_H = 117;
// how far she runs all out and how far into a joyful bound she is; share of a stride her hind paws land after their fore paws in a trot
const RUSH = 118, BOUND = 119, AFTER = 120;
// by the gaits she is in: swing.trail and reach, swing.side [fore, hind], m a paw has turned over its toes as it lifts, forward and up, [fore, hind]
const TRAIL = 121, COME = 122, WIDE = 123, ROLLED = 125;
// shoulders and hips over a leap: their height in the world a frame ago and m/s it changed by, m they were over their stride's height as she landed and m/s against it; 1 in the air
const END_Y = 129, END_V = 131, CATCH = 133, CATCH_V = 135, ALOFT = 137;
// from path(): m a paw is lifted; into ease(): where to; into soon(): shares of a stride ahead of now, m shoulders and hips will be off the heights her gait wants by then
const RAISE = 138, GOAL = 139, SOON = 140, BOUNCE = 141;
// into lacks(): m the legs are kept apart; from it: m the outer paw must be carried out, sine of the turn of its stifle, m in to pass on the inside, m the inner one must go in instead
const ROOM = 143, ROUND = 144, TURN_OUT = 145, INSIDE = 146, YIELD = 147;
// how far her paws go by her beat, 1, and not by single steps, 0; m/s2 she slows down by; rad her hind paws are to be back on their heels
const BY_BEAT = 148, BRAKE = 149, BACK_DOWN = 150;
// where she is to sit: m the ground under her hips is over the ground's line, and m her hips would be ahead of where the pose has them
const SEAT = 151, AHEAD = 152;
// where her head is to face, rad to her left and up, and where the point she looks at was a frame ago; s that point has been out of her eyes' easy reach, 1 while
// her head is on its way to it, s it has been there, s her eyes have been held aside; 1 while she cocks her head at somebody, and when that changes
const FACE_Y = 153, FACE_P = 154, WAS_Y = 155, WAS_P = 156, LATE = 157, TURNING = 158, THERE = 159, STRAIN = 160, COCK = 161, COCK_AT = 162;
// how warm running has made her, 0 to 1, and 1 while she pants
const WARM = 163, PANTS = 164;
// into face(): the way to the point, the share of their reach she leaves to her eyes, how far her head goes across and up
const TO_Y = 165, TO_P = 166, EASE = 167, MOST = 168, HIGH = 169;
const SIDE_F = 170, SIDE_H = 171; // the leads, eased, for the turns of her trunk at a gallop
// where her head is asked to turn to by now; 1 while she looks round at somebody behind her, -1 while she looks ahead again, 0 with nobody there, when that changes, and over which shoulder it is
const YAW_TO = 172, AWAY = 173, AWAY_AT = 174, OVER = 175;
// m/s at which a step in the ground is being taken up; as she leaves the ground, m and m/s her shoulders and hips were off the arc, and s since
const STEP_V = 176, OFF = 177, OFF_V = 179, OFF_T = 181;
// rad her neck nods about its carriage, as it reaches her head
const NOD = 182;
const HOP = 183, HOP_V = 184; // m and m/s of the extra spring of a joyful bound
const GLIDES = 185; // m the roots of her blades go along her ribs for each rad they turn, by the gaits she is in
const UP_BY = 186; // out of stub(): rad the toes of a paw have to lie up
const AHEAD_Y = 187; // the height of the ground ahead of a lifted paw, at its toes
const EYE_X = 188, EYE_Y = 189, EYE_Z = 190; // from the foot of her neck to between her eyes, as the last frame had them: ahead, up and to her right
const SHAKE_T = 191; // s into the shake of her head
const SLOTS = 192;
const CUT = 0.15; // s in which a dash or a shake of her head runs out that is broken off

// the sets of measured curves in stride.js, in the order of their tables
const PACES = ['walk', 'trot', 'gallop', 'quick'];

const AHEAD_OF = 5; // m in front of her the point lies she looks at when she looks ahead by herself

// her smooth noise, one channel per thing that varies so no two move together; the first TIMED run on strides, the rest on seconds
const N_LAND = 0, N_SIDE = 4, N_LIFT = 8, N_BEAT = 12, N_REACH = 16, N_CENTRE = 18, N_FLEX = 20, N_WHEN = 21, TIMED = 22;
const N_HEAD_Y = 22, N_HEAD_Y2 = 23, N_HEAD_P = 24, N_HEAD_T = 25, N_NECK = 26, N_TAIL_P = 27, N_TAIL_Y = 28, N_WAG = 29, N_WAG_RATE = 30, N_EAR = 31, N_JAW = 33, N_PANT = 34, N_SHIFT = 35, N_SHIFT_R = 36, N_WAG_W = 37, NOISE = 38;
// how fast each channel changes: per stride or per second, so neighbouring strides are alike but never the same
const RATE = Float64Array.of(
  0.45, 0.45, 0.45, 0.45, 0.4, 0.4, 0.4, 0.4, 0.37, 0.37, 0.37, 0.37, 0.27, 0.27, 0.27, 0.27, 0.25, 0.25, 0.23, 0.23, 0.29, 0.25,
  0.4, 1.7, 0.33, 0.27, 0.29, 0.45, 0.6, 0.55, 0.5, 1.1, 1.1, 0.5, 0.37, 0.13, 0.17, 0.7,
);
// those that keep still at rest for most of their time and then go to the next value
const HOLDS = Uint8Array.from({ length: NOISE }, (_, c) => ([N_HEAD_Y, N_HEAD_P, N_HEAD_T, N_NECK, N_SHIFT, N_SHIFT_R].includes(c) ? 1 : 0));

// springs: value, speed, goal, stiffness in rad/s, damping. HEAD_UP, HEAD_SIDE: m her head is off where her neck alone would carry it;
// TAIL_2: up and side of each of the two bones beyond the tail's root
const HEAD_YAW = 0, HEAD_PITCH = 1, HEAD_TILT = 2, EAR = 3, TAIL_P = 9, TAIL_Y = 10, TONGUE_P = 11, TONGUE_S = 12, JAW = 13, HEAD_UP = 14, HEAD_SIDE = 15, TAIL_2 = 16, SPRINGS = 20;
const BACK = 0, OUT = 1, TIP = 2; // an ear's three springs, left ear first
// what throws them, m/s2 and rad/s2: her hips and her head upward, her way forward, her head's turn
const BY_HIPS = 0, BY_HEAD = 1, BY_RUN = 2, BY_TURN = 3, BLOWS = 4;

// scratch quaternions and vectors
const QB = 0, QT = 4, QU = 8, QP = 12, QL = 16, QC = 20, QN = 24, QH = 28, V0 = 32, V1 = 36;

// Helpers take arrays and whole-number offsets and leave results in arrays, so no number crosses a call.
// o[oi] = a[ai] * b[bi]; o may be a or b
function mul(a, ai, b, bi, o, oi) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = conj(a[ai]) * b[bi]
function mulConj(a, ai, b, bi, o, oi) {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by;
  o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

// o[oi] = q[qi] applied to v[vi]
function rotate(q, qi, v, vi, o, oi) {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3];
  const vx = v[vi], vy = v[vi + 1], vz = v[vi + 2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  o[oi] = vx + w * tx + (y * tz - z * ty);
  o[oi + 1] = vy + w * ty + (z * tx - x * tz);
  o[oi + 2] = vz + w * tz + (x * ty - y * tx);
}

// o[oi] = the turn by a[0] about Y, then a[1] about Z, then a[2] about X, each in the frame the one before left
const BLADE_UP = (TONGUE_HANG * Math.PI) / 180; // rad that lay the tongue's blade straight
function turns(a, o, oi) {
  const cy = Math.cos(0.5 * a[0]), sy = Math.sin(0.5 * a[0]);
  const cz = Math.cos(0.5 * a[1]), sz = Math.sin(0.5 * a[1]);
  const cx = Math.cos(0.5 * a[2]), sx = Math.sin(0.5 * a[2]);
  o[oi] = cy * cz * sx + sy * sz * cx;
  o[oi + 1] = sy * cz * cx + cy * sz * sx;
  o[oi + 2] = cy * sz * cx - sy * cz * sx;
  o[oi + 3] = cy * cz * cx - sy * sz * sx;
}

// GAIT with the caller's values over it; a group of values is merged key by key.
function settings(tune) {
  const out = JSON.parse(JSON.stringify(GAIT));
  for (const key in tune || {}) {
    if (!(key in out)) throw new Error(`gait: no tunable named ${key}`);
    const v = tune[key];
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out[key], v);
    else out[key] = Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v;
  }
  return out;
}

// skeleton: createSkeleton(); surface: the follower's surface(s, d, out), or null for the plane the state describes;
// course: the course, for its heading and curvature tables, or null on a straight one; seed: for her idle moments.
export function createGait({ skeleton, surface = null, course = null, seed = 1, tune = null } = {}) {
  const T = settings(tune);
  const dims = skeleton.dims;
  const rest = skeleton.rest;
  const ix = skeleton.index;
  const points = pointsFor(dims);
  const psiT = course ? course.tables.psi : null;
  const kappaT = course ? course.tables.kappa : null;
  const S0 = course ? course.sMin : 0;
  const DS = course ? course.ds : 1;
  const LAST = course ? course.n - 1.000001 : 0;

  // ---- the skeleton's own numbers
  const oL = Float64Array.from(rest.loin.offset);
  const oC = Float64Array.from(rest.chest.offset);
  const oN = Float64Array.from(rest.neck.offset);
  const oHead = Float64Array.from(rest.head.offset);
  const oEye = Float64Array.from(points.eye.p);
  const oHip = rest.thighR.offset;
  const oSh = rest.upperArmR.offset;
  const joint = new Float64Array(12); // the four leg joints in the space of their bone, chest or pelvis
  const WIDTH = Float64Array.of(dims.shoulder[2], dims.hip[2]); // m they are off her middle, [fore, hind]
  for (let k = 0; k < 4; k++) {
    const o = k < 2 ? oSh : oHip;
    joint[k * 3] = o[0];
    joint[k * 3 + 1] = o[1];
    joint[k * 3 + 2] = (k & 1 ? 1 : -1) * o[2];
  }
  // per pair of legs: the two long bones in the leg's plane, the paw's own vector, how far the paw stands out of the joint's plane
  const L1 = new Float64Array(2), L2 = new Float64Array(2), A1 = new Float64Array(2), A2 = new Float64Array(2);
  const PVX = new Float64Array(2), PVY = new Float64Array(2), ZOFF = new Float64Array(2), ZOFF1 = new Float64Array(2), ZOFF2 = new Float64Array(2), PV0 = new Float64Array(2);
  const PLO = new Float64Array(2), PHI = new Float64Array(2), HOME = new Float64Array(2), JOINT_X = new Float64Array(2), JOINT_Y = new Float64Array(2), PR = new Float64Array(2);
  const RMAX = new Float64Array(2), RLAND = new Float64Array(2), RFULL = new Float64Array(2); // the furthest its pad gets from its joint: planted, as it lands, and from the root of the limb
  const RA = new Float64Array(2), AA = new Float64Array(2); // the leg at its most open without its paw: its length, and the paw's turn that lies in line with it
  const ULO = new Float64Array(2), UHI = new Float64Array(2), KLO = new Float64Array(2), KHI = new Float64Array(2);
  const TRACK0 = dims.frontPad[2];
  // the joint of the toes from the middle of the pad and their tips from there, [fore, hind]
  const toeAt = Float64Array.of(dims.frontToes[0] - dims.frontPad[0], dims.frontToes[1], T.toes.tip, dims.hindToes[0] - dims.hindPad[0], dims.hindToes[1], T.toes.tip);
  for (let g = 0; g < 2; g++) {
    const u = g ? rest.shankR.offset : rest.forearmR.offset;
    const l = g ? rest.hindPawR.offset : rest.frontPawR.offset;
    const p = g ? points.hindPadR.p : points.frontPadR.p;
    L1[g] = Math.hypot(u[0], u[1]);
    L2[g] = Math.hypot(l[0], l[1]);
    A1[g] = Math.atan2(u[1], u[0]);
    A2[g] = Math.atan2(l[1], l[0]);
    PVX[g] = p[0];
    PVY[g] = p[1];
    ZOFF1[g] = u[2];
    ZOFF2[g] = u[2] + l[2];
    ZOFF[g] = u[2] + l[2] + p[2];
    PLO[g] = g ? T.joint.hock[0] : -T.joint.wrist[1];
    PHI[g] = g ? T.joint.hock[1] : -T.joint.wrist[0];
    PR[g] = Math.hypot(PVX[g], PVY[g]);
    PV0[g] = Math.atan2(PVY[g], PVX[g]);
    ULO[g] = g ? T.joint.thigh[0] : T.joint.upperArm[0];
    UHI[g] = g ? T.joint.thigh[1] : T.joint.upperArm[1];
    KLO[g] = g ? T.joint.stifle[0] : Math.max(T.joint.elbow[0], T.joint.open[0]);
    KHI[g] = g ? Math.min(T.joint.stifle[1], T.joint.open[1]) : T.joint.elbow[1];
    // the furthest the pad gets from the joint: the knee as open as it goes
    {
      const open = g ? KHI[g] : KLO[g];
      const x = L1[g] * Math.cos(A1[g]) + L2[g] * Math.cos(A2[g] + open) + PVX[g];
      const y = L1[g] * Math.sin(A1[g]) + L2[g] * Math.sin(A2[g] + open) + PVY[g];
      // (with the paw rolled over its toes in line with the rest)
      const ax = x - PVX[g], ay = y - PVY[g];
      RA[g] = Math.hypot(ax, ay);
      AA[g] = Math.atan2(ay, ax) - Math.atan2(PVY[g], PVX[g]);
      RMAX[g] = T.stretch.slack * (RA[g] + PR[g]);
      const land = g ? T.joint.land[1] : T.joint.land[0];
      RLAND[g] = Math.hypot(L1[g] * Math.cos(A1[g]) + L2[g] * Math.cos(A2[g] + land) + PVX[g], L1[g] * Math.sin(A1[g]) + L2[g] * Math.sin(A2[g] + land) + PVY[g]);
    }
    HOME[g] = g ? dims.hindPad[0] : dims.frontPad[0];
    JOINT_X[g] = g ? dims.hip[0] : dims.shoulder[0];
    JOINT_Y[g] = g ? dims.hip[1] : dims.shoulder[1];
  }
  const HS_X = oL[0] - oHip[0]; // from the hips to the loin's joint, in the pelvis
  const HS_Y = oL[1] - oHip[1];
  const XC0 = 0.5 * (dims.hip[0] + dims.shoulder[0]);
  const NECK = Math.hypot(oHead[0], oHead[1]);
  // the shoulder blades: where each turns on the ribs, and from there to the shoulder joint, in the chest
  const oBl = rest.scapulaR.offset;
  const pivot = Float64Array.of(oBl[0], oBl[1], -oBl[2], oBl[0], oBl[1], oBl[2]);
  const BVX = oSh[0] - oBl[0], BVY = oSh[1] - oBl[1];
  RFULL[0] = Math.hypot(BVX, BVY) + RMAX[0];
  RFULL[1] = RMAX[1];
  const GLIDE = PACES.map((q) => CURVES[q].fore.glide);
  const BLADE0 = Math.atan2(dims.frontPad[0] - dims.scapula[0], dims.scapula[1]); // the fore limb's lean at rest
  // the measured curves of a limb's stride laid out for her bones: per set of them and per pair of legs, a table, the share of it in
  // stance, how fast the paw goes back as it lifts and as it lands, the blade's turn as it lands and as it lifts, and m the pad has rolled forward and up as it lifts
  const CT = new Float64Array(2 * PACES.length * KNOTS * COLUMNS), [CD, COFF, CON, CLAND, CLIFT, CSTART] = [0, 1, 2, 3, 4, 5].map(() => new Float64Array(2 * PACES.length)), CROLL = new Float64Array(4 * PACES.length);
  {
    const bone = (v) => [Math.hypot(v[0], v[1]), Math.atan2(v[0], -v[1])];
    const legs = [
      [[BVX, BVY], rest.forearmR.offset, rest.frontPawR.offset, points.frontPadR.p].map(bone),
      [rest.shankR.offset, rest.hindPawR.offset, points.hindPadR.p].map(bone),
    ];
    for (let q = 0; q < PACES.length; q++) {
      for (let g = 0; g < 2; g++) {
        const i = q * 2 + g, c = limbTable(CURVES[PACES[q]][g ? 'hind' : 'fore'], legs[g].map((b) => b[0]), legs[g].map((b) => b[1]), toeAt.slice(g * 3, g * 3 + 3));
        CT.set(c.table, i * KNOTS * COLUMNS);
        CD[i] = c.duty;
        COFF[i] = c.off;
        CON[i] = c.on;
        CROLL[i * 2] = c.roll[0];
        CROLL[i * 2 + 1] = c.roll[1];
        CLAND[i] = c.table[BLADE];
        CLIFT[i] = c.table[Math.round(c.duty * KNOTS) * COLUMNS + BLADE];
        // (the curve through the knots cuts the corner where the swing begins: what curve() reads of the way there, which is to be none)
        const n = Math.floor(c.duty * KNOTS), t = c.duty * KNOTS - n, q0 = c.table[(n - 1) * COLUMNS + WAY], q1 = c.table[n * COLUMNS + WAY], q2 = c.table[(n + 1) * COLUMNS + WAY], q3 = c.table[(n + 2) * COLUMNS + WAY];
        CSTART[i] = q0 * t * (t * (1 - 0.5 * t) - 0.5) + q1 * (1 + t * t * (1.5 * t - 2.5)) + q2 * t * (0.5 + t * (2 - 1.5 * t)) + q3 * t * t * (0.5 * t - 0.5);
      }
    }
  }
  const scapula = [ix.scapulaL, ix.scapulaR];
  const toes = [ix.frontToesL, ix.frontToesR, ix.hindToesL, ix.hindToesR];
  const upper = [ix.upperArmL, ix.upperArmR, ix.thighL, ix.thighR];
  const lower = [ix.forearmL, ix.forearmR, ix.shankL, ix.shankR];
  const paw = [ix.frontPawL, ix.frontPawR, ix.hindPawL, ix.hindPawR];
  const ear1 = [ix.ear1L, ix.ear1R];
  const ear2 = [ix.ear2L, ix.ear2R];

  // ---- the sit, read from the look engineer's pose: where hips and shoulders rest, the spine's bend, where her hind paws lie, the tail on the ground
  const sit = new Float64Array(9);
  const onHeel = new Float64Array(7); // a hind paw in it: where its print is, m ahead of her origin and off her middle; m its pad is up and back from there, and rad it is turned, on its heel alone; rad it is turned with its sole down as well, and m from there back to its hock
  {
    const p = setPose(skeleton, POSES.sit, createPose(skeleton));
    const w = poseWorld(skeleton, p);
    const pitch = (i) => 2 * Math.atan2(w.wq[i][2], w.wq[i][3]);
    const hipAt = w.wp[ix.thighR];
    const shAt = w.wp[ix.upperArmR];
    const o = w.rot(w.wq[ix.frontPawR], points.frontPadR.p);
    const pad = w.wp[ix.frontPawR][0] + o[0];
    sit[0] = hipAt[1]; // hip height
    sit[1] = shAt[1]; // shoulder height
    sit[2] = pitch(ix.pelvis) - pitch(ix.chest); // arch
    sit[3] = 0.5 * (hipAt[0] + shAt[0]) + HOME[0] - pad; // her middle, with the front paws left where they stand
    sit[4] = pitch(ix.tail1);
    sit[5] = 2 * Math.atan2(p.q[ix.tail2 * 4 + 2], p.q[ix.tail2 * 4 + 3]);
    sit[6] = 2 * Math.atan2(p.q[ix.tail3 * 4 + 2], p.q[ix.tail3 * 4 + 3]);
    sit[7] = Math.hypot(shAt[0] - hipAt[0], shAt[1] - hipAt[1]); // m from hips to shoulders
    sit[8] = (shAt[0] - hipAt[0]) / sit[7]; // cosine of the pitch of that line
    // a paw rolls back over its heel without sliding: up as the turn to the power of 1.5, as its sole is round, and back by the sum of that over the turn
    const h = w.rot(w.wq[ix.hindPawR], points.hindPadR.p), hock = w.wp[ix.hindPawR];
    onHeel[4] = pitch(ix.hindPawR);
    onHeel[2] = hock[1] + h[1];
    onHeel[3] = (onHeel[2] * onHeel[4]) / 2.5;
    // sitting, her hocks lie where the pose has them, and each paw slopes down from there until its sole is on the ground
    const long = Math.hypot(h[0], h[1]), slope = Math.asin(Math.min(Math.max((T.sit.sole - hock[1]) / long, -1), 1));
    onHeel[5] = onHeel[4] + slope - Math.atan2(h[1], h[0]);
    onHeel[0] = hock[0] + long * Math.cos(slope) + HOME[0] - pad;
    onHeel[1] = hock[2] + h[2];
    onHeel[6] = long * Math.cos(slope);
  }

  // ---- state
  const mem = new Float64Array(SLOTS);
  const wt = new Float64Array(4); // how much of each gait she is in
  const beat = new Float64Array(4); // when each paw lands in the stride
  const MIX = new Float64Array(PACES.length); // the share each set of curves has in how she goes now
  const sight = { look: new Float64Array(3), lookAt: 'ahead' }; // what she looks at: her follower's point, or the way ahead while that is too far behind her
  const GAP = new Float64Array(4); // share of a stride each is still to go to the beat of the gait
  const EVEN = Float64Array.from(T.beat[GALLOP]); // a gallop's beats at her speed, on the one lead and with no paw early or late
  const psi = new Float64Array(8); // each paw's own phase: 0 as it lands
  const W = new Float64Array(8); // how far through its swing a lifted paw is
  const down = new Uint8Array(8);
  const AX = new Float64Array(4), AY = new Float64Array(4), AZ = new Float64Array(4), AP = new Float64Array(4); // where a planted paw stands in the world, and the pitch of the ground there and under a lifted one
  const X0 = new Float64Array(8), Z0 = new Float64Array(8), Y0 = new Float64Array(8), LA = new Float64Array(4); // where a lifted paw left the ground, in figure space, and how far its fold was then from the measured one
  const LB = new Float64Array(2); // and how far the shoulder blade of a fore paw was from the turn that is measured there
  const left = new Uint8Array(4); // 1 for a paw that has lifted since the last frame
  const SPENT = new Float64Array(4); // the share of its stance each paw has behind it, or had as it lifted: 1 on its beat. She stands on it as it was when she came to a stand
  const under = new Uint8Array(4); // 1 for a lifted hind paw on its way in under her as she sits down
  const PERCH = new Float64Array(4).fill(-1e9); // how high in the world the ground under her hips must be at the least for a hind leg to fold onto its print
  const X1 = new Float64Array(8), Z1 = new Float64Array(8); // where a lifted paw lands, in figure space
  const LX = new Float64Array(4), LZ = new Float64Array(4), LL = new Float64Array(4); // each paw's own step: m off its place along and across, and its lift's share
  const wave = new Float64Array(NOISE); // her noise this frame, each channel -1 to 1
  const salt = Math.imul((seed | 0) + 1, 0x2545f491) | 0;
  const tapping = new Uint8Array(4); // a paw that lifts to come down where it was
  // what the measured curves have each limb do now: its row of the table, and how fast the paw goes back as it lifts and lands, in swings of its way
  const CV = new Float64Array(8 * COLUMNS), CO = new Float64Array(8), CN = new Float64Array(8);
  const PE = new Float64Array(8); // each paw's turn against the upper bone of its leg, from where the leg's tendons alone would have it
  const fit = new Float64Array(4); // for clearOf: the leg's turn and fold, in and out, its paw's turn and its tilt (numbers handed over as arguments would be allocated)
  const LP = new Float64Array(72); // each leg's elbow or stifle, wrist or hock, and pad in figure space, as last solved
  const INTO = new Int8Array(4); // the leg, 1 to 4, that a lifted one stood in the way of as it was let go, 0 for none
  const ASIDE = new Float64Array(4), ASIDE_V = new Float64Array(4); // m each lifted paw is carried outward to pass another leg, and how fast that grows
  const FIRST = new Float64Array(4); // 1 for a lifted paw that stood across the other one of its pair: it goes aside first, and then ahead
  const BOW = new Float64Array(2), BOW_V = new Float64Array(2), BOW_TO = new Float64Array(2); // m each fore paw swings wide of the other one, how fast that grows, and what it is to be
  const LIE = new Float64Array(4); // rad each paw is turned to lie flat as she stands
  const BENT = new Float64Array(8); // each paw's turn against the upper bone of its leg as last solved, which at the leg's full length is not the one asked for
  const LEAST = new Float64Array(4); // the height a lifted pad may not go under
  const PAIRS = new Uint8Array([0, 2, 1, 3, 0, 1, 2, 3, 0, 3, 1, 2]); // two and two, the legs that may meet
  const WAY_BY = new Int8Array(4).fill(1); // how each hind leg goes by the fore leg of its side: 1 round it, -1 on the inside
  // sine of the turn of each hind leg about the line from its joint to its paw, which takes the stifle out, and how fast that grows
  const SPLAY = new Float64Array(8), SPLAY_V = new Float64Array(4);
  const PT = new Float64Array(8), WR = new Float64Array(8); // the turn of each paw against the bone above it, and the least it may have in this frame
  // rad each paw's heel is up off the ground's line, m that has its pad forward and up of where it stands (two a paw), and had as it lifted
  const HEEL = new Float64Array(8), TREAD = new Float64Array(8), LET = new Float64Array(8);
  const STUB = new Float64Array(4); // rad the toes of each paw lie up on what rises ahead of it where it stands or is to land
  const TIPS = new Float64Array(4), part = new Float64Array(2), rolled = new Float64Array(3); // rad its toes are up on their tips
  const PG = new Float64Array(4); // the give of each planted paw's pastern under her weight, as her muscles have it
  const held = new Uint8Array(4); // a planted paw that hangs over its place this frame
  const GS = new Float64Array(4); // the ground under a lifted paw, smoothed
  const PX = new Float64Array(8), PY = new Float64Array(8), PZ = new Float64Array(8), PA = new Float64Array(8); // each pad's place in figure space this frame and the paw's turn
  const JX = new Float64Array(8), JY = new Float64Array(8), JZ = new Float64Array(8); // the four leg joints in figure space
  const SX = new Float64Array(SPRINGS), SV = new Float64Array(SPRINGS), SG = new Float64Array(SPRINGS), SK = new Float64Array(SPRINGS), SZ = new Float64Array(SPRINGS);
  // where each spring is after the last step and was after the one before (SX, shown, lies between), how fast its speed changes, how hard each blow throws it,
  // the spring it hangs from (-1 none), the share of that one's place its goal takes and of that one's turning it is left behind by
  const SN = new Float64Array(SPRINGS), SO = new Float64Array(SPRINGS), SA = new Float64Array(SPRINGS), SB = new Float64Array(SPRINGS * BLOWS), SP = new Int8Array(SPRINGS).fill(-1), SC = new Float64Array(SPRINGS), SW = new Float64Array(SPRINGS);
  const blow = new Float64Array(BLOWS);
  const BT = new Float64Array(2), BS = new Float64Array(2), BL = new Float64Array(2), BX = new Float64Array(2), BY = new Float64Array(2); // each blade's turn and slide up the ribs, and where it turns, in figure space
  const TOE = new Float64Array(4); // each paw's toes against the paw
  const body = createBody();
  const io = body.io;
  const was = new Uint8Array(4); // the paws that were down before this frame's steps
  const FL = new Float64Array(12); // what her muscles show, as skeleton.js pose.flesh
  const V = new Float64Array(40);
  const E = new Float64Array(3);
  const out3 = new Float64Array(3);
  const world = new Float64Array(16);
  const feet = new Float64Array(16); // per paw: the pad's place in the world and 1 while all of it is on the ground, its heel too
  const eye = new Float64Array(3); // the point between her eyes in the world
  world[5] = 1;
  world[15] = 1;
  let rnd = lcg(seed);
  let own = lcg(seed + 1); // for the whims of her head and her mouth, so that they leave her strides as they are
  let fresh = true;
  let placed = -1;
  let clocked = false;
  let tongueSide = 1;
  let tiltSide = 1;
  let Q = null; // the pose being written
  let ST = null; // the follower's state this frame

  // The ground at figure point mem[QX], mem[QZ]: its height over her origin into mem[GY], its rise per m forward into mem[GP].
  function ground() {
    const fx = mem[QX], fz = mem[QZ];
    if (!surface) {
      mem[GP] = Math.tan(mem[SLOPE]);
      mem[GY] = mem[GROUND] - mem[OY] + fx * mem[GP] + fz * Math.tan(mem[BANK]);
      return;
    }
    const along = fx * mem[CY] + fz * mem[SY];
    // (the trail curves away from a straight line ahead of her, and a berm is steep)
    const right = fz * mem[CY] - fx * mem[SY] + (0.5 * mem[TURNS] * along * along) / mem[ARC];
    surface(mem[S_AT] + along / mem[ARC], mem[D_AT] + right, out3);
    mem[GY] = out3[0] - mem[OY];
    mem[GP] = (out3[1] * mem[CY]) / mem[ARC] - out3[2] * mem[SY];
  }

  // The same for paw k. A hind paw lies there from its hock to its pad as she sits: its rise over that length, for the edge of a stone under the pad alone is no slope to lie on.
  function groundUnder(k) {
    ground();
    PERCH[k] = -1e9;
    if (k < 2 || ST.mode !== 'sit') return;
    const y = mem[GY], long = onHeel[6];
    mem[QX] -= long;
    ground();
    mem[QX] += long;
    PERCH[k] = mem[OY] + Math.max(mem[GY] - T.sit.fold[0], y - T.sit.fold[1]);
    mem[GP] = (y - mem[GY]) / long;
    mem[GY] = y;
  }

  // A turn by E[0] about axis k (0 X, 1 Y, 2 Z) into V at o.
  function about(k, o) {
    const h = 0.5 * E[0];
    V[o] = 0;
    V[o + 1] = 0;
    V[o + 2] = 0;
    V[o + k] = Math.sin(h);
    V[o + 3] = Math.cos(h);
  }

  // How far up the toes of paw k have to lie at mem[QX], mem[QZ], where the ground is mem[GY] high, for a stone ahead of it: into mem[UP_BY].
  function stub(k) {
    const t = (k >> 1) * 3, on = toeAt[t] + toeAt[t + 2], thick = toeAt[t + 1], tip = toeAt[t + 2], x = mem[QX], y = mem[GY], p = mem[GP];
    mem[UP_BY] = 0;
    if (!surface) return;
    mem[QX] = x + on;
    ground();
    const over = mem[GY] - y - on * Math.min(Math.max(p, -T.paw.slope), T.paw.slope) - T.toes.stub;
    if (over > 0) mem[UP_BY] = Math.atan2(thick, tip) + Math.asin(Math.min((over - thick) / Math.sqrt(tip * tip + thick * thick), 1));
    mem[QX] = x;
    mem[GY] = y;
    mem[GP] = p;
  }

  // Paw k stands at figure point mem[QX], mem[QZ]: its place in the world, the ground's height and pitch there.
  function plant(k) {
    groundUnder(k);
    stub(k);
    STUB[k] = mem[UP_BY];
    AX[k] = mem[OX] + mem[QX] * mem[CH] + mem[QZ] * mem[SH];
    AZ[k] = mem[OZ] - mem[QX] * mem[SH] + mem[QZ] * mem[CH];
    AY[k] = mem[GY] + mem[OY];
    AP[k] = Math.min(Math.max(Math.atan(mem[GP]), -T.paw.slope), T.paw.slope); // the face of a step is not a slope to stand on
    down[k] = 1;
    tapping[k] = 0;
    SPENT[k] = 0;
    ASIDE[k] = ASIDE_V[k] = 0;
    INTO[k] = 0;
  }

  // Where planted paw k stands in her own frame, into mem[QX], mem[QZ] and GS.
  function stands(k) {
    const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
    mem[QX] = dx * mem[CH] - dz * mem[SH];
    mem[QZ] = dx * mem[SH] + dz * mem[CH];
    GS[k] = AY[k] - mem[OY];
  }

  // The ground under lifted paw k at mem[QX], mem[QZ]. The face of a step right at the print it left counts for no more than the paw has gone into it.
  function beneath(k) {
    ground();
    const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ], x = mem[QX] - dx * mem[CH] + dz * mem[SH], z = mem[QZ] - dx * mem[SH] - dz * mem[CH];
    const most = AY[k] - mem[OY] + T.swing.face * Math.sqrt(x * x + z * z);
    if (mem[GY] > most) mem[GY] = most;
  }

  // Her noise this frame: values at whole strides or seconds from the seed, eased between, so the same seed moves her the same way at any frame time.
  function waves() {
    for (let c = 0; c < NOISE; c++) {
      const t = mem[c < TIMED ? COUNT : CLOCK] * RATE[c];
      const i = Math.floor(t);
      let f = t - i;
      // (waiting, a dog does not sway: she keeps her pose and now and then takes another)
      if (HOLDS[c]) f += (Math.max((f - T.rest.hold) / (1 - T.rest.hold), 0) - f) * wt[STAND];
      const k = Math.imul(c + 1, 0x632be5ab) ^ salt;
      let a = Math.imul(i ^ k, 0x9e3779b1);
      a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
      a = (a ^ (a >>> 13)) & 0xffff;
      let b = Math.imul((i + 1) ^ k, 0x9e3779b1);
      b = Math.imul(b ^ (b >>> 15), 0x85ebca6b);
      b = (b ^ (b >>> 13)) & 0xffff;
      wave[c] = (a + (b - a) * f * f * f * (f * (f * 6 - 15) + 10)) / 32767.5 - 1;
    }
  }

  // Where paw k lands, in figure space, into mem[QX], mem[QZ]: half a stance ahead of its place while she runs, at its place while she stands.
  // Turning or going aside, the ground carries a planted paw across under her: it lands as far to one side of its place as it leaves on the other.
  function aim(k) {
    const g = k >> 1;
    // (coming to a halt she rolls on for less than half a stance after it has landed, and the paw is to be at its place then)
    const run = mem[BY_BEAT], lands = Math.max(mem[SPEED] - mem[BRAKE] * T.step.time * (1 - Math.min(W[k], 1)), 0), rolls = (lands * lands) / (2 * mem[BRAKE] + 1e-6);
    mem[QX] = HOME[g] + mem[CENTRE + g] + run * (Math.min(0.5 * mem[BETA + g] * mem[LAMBDA], rolls) + LX[k]) + (1 - run) * T.step.ahead * mem[SPEED];
    const across = 0.5 * mem[BETA + g] * (mem[ASKEW] - mem[SPIN] * (HOME[g] + mem[CENTRE + g]));
    mem[QZ] = (k & 1 ? 1 : -1) * TRACK0 * mem[TRACK + g] + run * (LZ[k] + Math.min(Math.max(across, -T.swing.across), T.swing.across));
    // (to sit she brings her hind paws in under her, each with the step it begins after she has made up her mind; placed there seated, she has them there)
    if (g && (down[k] || fresh ? ST.mode === 'sit' : under[k])) {
      mem[QX] = onHeel[0] + mem[LEAN] + Math.min(mem[AHEAD], 0);
      mem[QZ] = (k & 1 ? 1 : -1) * onHeel[1];
    }
  }

  // The step paw k has just begun is its own: where it comes down, a little off its place and on the flattest ground near it, and how high it is carried.
  function draw(k) {
    const g = k >> 1;
    const a = T.vary.amount * (1 - wt[STAND]);
    LX[k] = a * T.vary.land[0] * wave[N_LAND + k];
    LZ[k] = a * T.vary.land[1] * wave[N_SIDE + k];
    LL[k] = 1 + a * T.vary.lift * wave[N_LIFT + k];
    if (!surface || !(a > 0)) return;
    // where it will come down, seen from where she is now: the ground there, and a little behind and ahead of it
    aim(k);
    const at = mem[QX] + (1 - W[k]) * (1 - mem[BETA + g]) * mem[LAMBDA];
    const far = T.vary.foothold[0], half = T.vary.foothold[1];
    const lie = 2 * half * Math.tan(mem[SLOPE]);
    let best = 0, least = 1e9;
    for (let i = -1; i <= 1; i++) {
      mem[QX] = at + i * far - half;
      ground();
      const y0 = mem[GY];
      mem[QX] = at + i * far + half;
      ground();
      const step = Math.abs(mem[GY] - y0 - lie) + (i ? T.vary.foothold[2] : 0);
      if (step < least) {
        least = step;
        best = i;
      }
    }
    LX[k] += best * far;
  }

  // 1 while both paws of pair g are lifted and early in their swing.
  function early(g) {
    const a = g * 2, b = a + 1;
    return !down[a] && !down[b] && W[a] > 0.05 && W[a] < 0.45 && W[b] > 0.05 && W[b] < 0.45 ? 1 : 0;
  }

  // Every paw where the beat has it now: after she is placed, and after a frame longer than half a stride.
  function seedLegs() {
    for (let k = 0; k < 4; k++) {
      const g = k >> 1;
      const b = mem[BETA + g];
      aim(k);
      X1[k] = mem[QX];
      Z1[k] = mem[QZ];
      if (clocked && psi[k] >= b) {
        // in the air: it left the ground a stance length behind where it lands
        X0[k] = mem[QX] -= b * mem[LAMBDA];
        Z0[k] = Z1[k];
        ground();
        GS[k] = Y0[k] = mem[GY];
        W[k] = (psi[k] - b) / (1 - b);
        LA[k] = LET[k * 2] = LET[k * 2 + 1] = 0;
        if (!g) LB[k] = 0;
        left[k] = 0;
        down[k] = 0;
        under[k] = 0;
        tapping[k] = 0;
      } else {
        if (clocked) mem[QX] -= psi[k] * mem[LAMBDA];
        plant(k);
      }
    }
  }

  // Which paws are down: lifts and landings on the beat while she runs, single steps back under her while she stands.
  // A paw that lifts or lands off its beat takes its beat with it, and that comes back to the gait's from there.
  function steps() {
    const h = mem[DT];
    const f = 1 - Math.exp(-h / T.swing.aim);
    for (let k = 0; k < 4; k++) {
      const g = k >> 1;
      const b = mem[BETA + g];
      // where it lands moves gently when the gait changes
      aim(k);
      const last = X1[k], lastZ = Z1[k], by = (T.swing.late[0] + T.swing.late[1] * mem[SPEED]) * h;
      X1[k] += (mem[QX] - X1[k]) * f;
      Z1[k] += (mem[QZ] - Z1[k]) * f;
      if (clocked && !down[k] && h > 0) {
        // and no further ahead than the limb reaches the ground from where its root is, along the slope there, as far to the side as it is carried
        const rise = Math.tan(AP[k]), root = g ? JX[k] : BX[k], up = (g ? JY[k] : BY[k]) - GS[k] - rise * (root - PX[k]);
        const wide = Math.max(Math.abs(Z1[k] + (k & 1 ? ASIDE[k] : -ASIDE[k]) - JZ[k]) - Math.abs(ZOFF[g]), 0), far = (RFULL[g] * RFULL[g] - wide * wide) * (1 + rise * rise) - up * up;
        const most = root + (rise * up + (far > 0 ? Math.sqrt(far) : 0)) / (1 + rise * rise);
        if (X1[k] > most) X1[k] = most;
      }
      // and no faster than a leg can still follow that is half through its swing
      if (!down[k] && W[k] > 0.5) X1[k] = Math.min(Math.max(X1[k], last - by), last + by);
      if (!down[k] && down[k ^ 1]) {
        // and beside the other paw of its pair, wherever that will stand by then, not on it
        const on = clocked ? (1 - Math.min(W[k], 1)) * (1 - b) : 0, x = PX[k ^ 1] - on * mem[LAMBDA], far = (X1[k] - x) / T.step.apart[0];
        const z = PZ[k ^ 1] + on * ((x + 0.5 * on * mem[LAMBDA]) * mem[SPIN] - mem[ASKEW]), least = far * far < 1 ? T.step.apart[1] * Math.sqrt(1 - far * far) : -1;
        if (k & 1) Z1[k] = Math.max(Z1[k], least < 0 ? Z1[k] : z + least);
        else Z1[k] = Math.min(Z1[k], least < 0 ? Z1[k] : z - least);
      }
      // (nor does it jump aside, as that one comes down in its way, or is let go and is not in its way any more)
      if (!down[k] && W[k] > 0.2) Z1[k] = Math.min(Math.max(Z1[k], lastZ - T.swing.late[2] * h), lastZ + T.swing.late[2] * h);
      let part = -1; // the share of a stride since paw k lifted within this frame, if it did
      if (down[k] && clocked) SPENT[k] = psi[k] > 0.9 ? 0 : Math.min(psi[k] / (0.5 + (b - 0.5) * mem[BY_BEAT]), 1);
      if (clocked) {
        const p = psi[k];
        if (down[k]) {
          stands(k);
          // one left further behind than her stride has it stand, as it shortens, lifts before its beat
          const gone = (HOME[g] + mem[CENTRE + g] - mem[QX] - T.swing.behind) / mem[LAMBDA] - 0.5 * b;
          // within the frame: it left the ground where the beat had it lift, not where this frame finds it
          const due = p >= b && p - b < 0.8 * (1 - b), past = due ? p - b : gone;
          if (due) SPENT[k] = 1;
          if (past >= 0) {
            part = Math.min(past, mem[DPHI]);
            psi[k] = b + part;
            beat[k] = mem[PHASE] - psi[k];
          }
        } else if (ST.leap.on) {
          // in a leap there is nothing to land on: each paw swings to where its beat will have it as she comes down
          const rest = Math.max(ST.leap.time - ST.leap.t, 0);
          let then = p + (h > 0 ? (mem[DPHI] * rest) / h : 0);
          then -= Math.floor(then);
          // (and her hind legs she draws in under her on the way: their swing goes on from there as her fore paws land, and is still on its beat)
          W[k] += ((then < b ? 0.999 : Math.max((then - b) / (1 - b), g ? T.leap.draw : 0)) - W[k]) * (h > 0 ? h / (rest + h) : 0);
        } else {
          // the rest of its swing over the rest of its time in the air, so that one lifted a little early or late still lands on its beat. But a swing
          // takes its time: one that cannot wait for its beat, or has missed it, lands off it
          const own = mem[DPHI] / (1 - b), rest = (p < 0.5 * b ? 0 : 1) - p + mem[DPHI];
          const dw = Math.min(rest > 0 ? Math.max((mem[DPHI] * (1 - W[k])) / rest, T.swing.pace[0] * own) : 1, T.swing.pace[1] * own);
          W[k] += dw;
          if (W[k] >= 1) {
            // within the frame: the ground has gone back under her since it landed
            const since = Math.min((W[k] - 1) / dw, 1) * mem[DPHI];
            // (it comes down where it was carried to, and one that was only tapping as she walked off on its own spot)
            mem[QX] = (tapping[k] ? X0[k] : X1[k]) - since * mem[LAMBDA];
            mem[QZ] = (tapping[k] ? Z0[k] : Z1[k]) + (k & 1 ? ASIDE[k] : -ASIDE[k]);
            // (with her body still too high for its leg to get to the ground there, it goes on down for another frame, back with the ground)
            ground();
            const x = mem[QX] - JX[k], low = RMAX[g] * RMAX[g] - x * x, short = low > 0 ? JY[k] - mem[GY] - Math.sqrt(low) : 0;
            if (short > T.stretch.wait && p < 0.5 * b) {
              W[k] = 1;
              X1[k] = mem[QX];
            } else {
              plant(k);
              psi[k] = since;
              beat[k] = mem[PHASE] - since;
            }
          }
        }
      } else if (down[k]) {
        // standing: a paw too far from its place steps back to it, one of a pair at a time
        stands(k);
        // (one ahead of its place waits for her as she moves off, and her hind paws for her hips while she sits down or gets up)
        const sits = mem[SITS], sitting = ST.mode === 'sit', waits = g && (sitting ? sits < T.sit.step : sits > T.sit.free);
        const ox = waits || (mem[QX] > X1[k] && mem[SPEED] > T.step.going) ? 0 : mem[QX] - X1[k], oz = waits ? 0 : mem[QZ] - Z1[k];
        // (nor does it step to where the other one of its pair still stands in the way: that one goes first)
        const met = Math.abs(X1[k] - PX[k ^ 1]) < T.step.apart[0] && (k & 1 ? 1 : -1) * (Z1[k] - PZ[k ^ 1]) < T.step.apart[1];
        const off = met && down[k ^ 1] ? 0 : Math.sqrt(ox * ox + oz * oz);
        const tap = g === 0 && mem[TAPS] > 0 && mem[TAP_T] <= 0 && (mem[TAPS] & 1) === (k & 1);
        // (sitting down she brings the second hind paw in while the first is still on its way; her fore paws she sets right as soon as she stands still,
        // and one behind its place sooner: her knee comes up against that leg)
        const may = sitting || (!g && mem[SPEED] < T.step.still) ? (!g && ox < 0 ? T.step.knee : T.step.seat) : T.step.off;
        if ((off > may || tap) && (down[k ^ 1] || (g && sitting && W[k ^ 1] > 0.5)) && down[k ^ 2]) {
          part = 0;
          if (tap) {
            tapping[k] = 1;
            mem[TAPS] -= 1;
            mem[TAP_T] = T.step.time * 1.15;
          }
        }
      } else {
        W[k] += h / T.step.time;
        if (W[k] >= 1) {
          mem[QX] = tapping[k] ? X0[k] : X1[k];
          mem[QZ] = (tapping[k] ? Z0[k] : Z1[k]) + (k & 1 ? ASIDE[k] : -ASIDE[k]);
          plant(k);
        }
      }
      if (part < 0) continue;
      // it leaves the ground where stands() has it: its swing is drawn in her own frame from there
      left[k] = 1;
      down[k] = 0;
      if (!g) {
        // (ahead of its beat: the blade goes on from where it is, not from where a whole stance would have brought it)
        const turn = CV[k * COLUMNS + BLADE];
        W[k] = LB[k] = 0;
        if (SPENT[k] < 1) {
          curve(k);
          LB[k] = turn - CV[k * COLUMNS + BLADE];
        }
      }
      under[k] = g && ST.mode === 'sit' ? 1 : 0;
      X0[k] = mem[QX] + part * mem[LAMBDA];
      Y0[k] = GS[k];
      Z0[k] = mem[QZ];
      PG[k] = 0;
      W[k] = part / (1 - b);
      if (clocked) draw(k);
      else {
        LX[k] = LZ[k] = 0;
        LL[k] = 1;
      }
    }
  }

  // What the measured curves have limb k do at its place in its own stride, by the gaits she is in: its stance and its swing are laid over
  // theirs, however long each is now, without a jolt from one to the other.
  function curve(k) {
    const g = (k & 3) >> 1, o = k * COLUMNS;
    const b = 0.5 + (mem[BETA + g] - 0.5) * mem[BY_BEAT];
    for (let c = 0; c < COLUMNS; c++) CV[o + c] = 0;
    CO[k] = CN[k] = 0;
    for (let q = 0; q < MIX.length; q++) {
      const share = MIX[q];
      if (!(share > 1e-4)) continue;
      const i = q * 2 + g, d = CD[i];
      const s0 = d / b, s1 = (1 - d) / (1 - b), m = (2 * s0 * s1) / (s0 + s1);
      let p = 0;
      if (down[k]) {
        const u = !clocked && down[k & 3] ? SPENT[k & 3] : psi[k] > 0.9 ? 0 : Math.min(psi[k] / b, 1);
        p = d * u * u * (3 - 2 * u) + m * b * u * (1 - u) * (1 - 2 * u);
      } else {
        const w = W[k] > 1 ? 1 : W[k];
        p = d + (1 - d) * w * w * (3 - 2 * w) + m * (1 - b) * w * (1 - w) * (1 - 2 * w);
      }
      CO[k] += share * COFF[i] * m * (1 - b);
      CN[k] += share * CON[i] * m * (1 - b);
      // a smooth curve through the four knots about it
      const at = p * KNOTS, n = Math.floor(at), t = at - n;
      const c0 = share * t * (t * (1 - 0.5 * t) - 0.5), c1 = share * (1 + t * t * (1.5 * t - 2.5)), c2 = share * t * (0.5 + t * (2 - 1.5 * t)), c3 = share * t * t * (0.5 * t - 0.5);
      const row = i * KNOTS * COLUMNS, r0 = row + ((n - 1) & (KNOTS - 1)) * COLUMNS, r1 = row + (n & (KNOTS - 1)) * COLUMNS, r2 = row + ((n + 1) & (KNOTS - 1)) * COLUMNS, r3 = row + ((n + 2) & (KNOTS - 1)) * COLUMNS;
      for (let c = 0; c < COLUMNS; c++) CV[o + c] += c0 * CT[r0 + c] + c1 * CT[r1 + c] + c2 * CT[r2 + c] + c3 * CT[r3 + c];
      if (!down[k] && W[k] < 0.1) CV[o + WAY] -= share * CSTART[i] * (1 - 10 * W[k]) * (1 - 10 * W[k]);
    }
    if (k < 2 && !down[k] && W[k] < 0.4) CV[o + BLADE] += LB[k] * (1 - 6.25 * W[k] * W[k] * (3 - 5 * W[k]));
  }

  // The measured path of lifted leg k, from where its paw lifted to where it lands, at its place in the swing: PX, PZ, and mem[RAISE]. What it still lacks
  // of the ground's speed as it leaves the ground and as it comes to it is made up over a short way, so it does not skate.
  function path(k) {
    const i = k & 3, g = i >> 1, o = k * COLUMNS, side = k & 1 ? 1 : -1, w = W[k] > 1 ? 1 : W[k];
    const tx = tapping[i] ? X0[k] : X1[k], tz = tapping[i] ? Z0[k] : Z1[k], way = tx - X0[k];
    const run = mem[BY_BEAT], speed = run * (1 - mem[BETA + g]) * mem[LAMBDA] + (1 - run) * mem[SPEED] * T.step.time, t0 = mem[TRAIL], t1 = mem[COME];
    const back = (speed + way * CO[k]) * t0 * (1 - Math.exp(-w / t0)) * (1 - w) * (1 - w);
    const fore = (speed + way * CN[k]) * t1 * (1 - Math.exp((w - 1) / t1)) * w * w;
    PX[k] = X0[k] + way * CV[o + WAY] - back + fore;
    // and to the side: a fore paw swings in as it leaves, a hind paw out as it comes, so that the two pass each other, and a fore paw goes by the other one
    const air = w * (1 - w), a = g ? w : 1 - w;
    let wide = mem[WIDE + g] * 28.9 * air * air * a;
    if (!g) wide += BOW[i] * 16 * air * air;
    // and it goes with the lean of her body: the leg swings in the plane it hangs in, not upright
    const even = w * w * (3 - 2 * w), f = w < T.swing.first[0] ? w / T.swing.first[0] : 1;
    PZ[k] = Z0[k] + (tz - Z0[k]) * (even + (f * f * (3 - 2 * f) - even) * FIRST[i]) + side * wide + (JZ[i] - side * WIDTH[g]) * 16 * air * air * T.swing.lean;
    // (it gathers its speed off the ground over the first of its swing)
    const u = w < T.swing.off ? w / T.swing.off : 1;
    mem[RAISE] = (tapping[i] ? T.step.tap : mem[LIFT + g] * LL[i]) * Math.max(CV[o + RISE], 0) * u * (2 - u);
  }

  // Whether paw k, as it lifts, stands across the other one of its pair, as when she goes far aside: straight ahead it would swing into that leg.
  function across(k) {
    const j = k ^ 1, by = (k & 1 ? 1 : -1) * ((down[j] ? PZ[j] : Z1[j]) - Z0[k]);
    // (and beside it, not far behind it)
    const near = Math.min(Math.max(2 - Math.abs(PX[j] - X0[k]) / T.swing.first[3], 0), 1);
    FIRST[k] = clocked ? near * Math.min(Math.max((by + T.swing.first[1]) / T.swing.first[2], 0), 1) : 0;
  }

  // How far lifted fore paw k swings wide: what it lacks of T.swing.bow from where the other fore paw will be as they pass, known by the middle of its swing.
  // One that follows the other through the air, at a gallop, does not pass it: it swings straight, out of the way of the hind paw of its side.
  function bow(k) {
    if (W[k] <= 0.5) {
      // (that one stands by then and goes with the ground, or is on its way through the air, or comes down before and goes with the ground from there)
      const j = k ^ 1, aloft = 1 - mem[BETA], on = (0.5 - W[k]) * aloft, w = Math.min(W[j] + on / aloft, 1), stands = down[j] ? on : Math.max(on - (1 - Math.min(W[j], 1)) * aloft, 0);
      const x = down[j] ? PX[j] : X1[j], z0 = down[j] ? PZ[j] : Z0[j] + (Z1[j] + (j ? ASIDE[j] : -ASIDE[j]) - Z0[j]) * w * w * (3 - 2 * w);
      const z = z0 + stands * ((x - 0.5 * stands * mem[LAMBDA]) * mem[SPIN] - mem[ASKEW]);
      const wide = Math.max(T.swing.bow - (k ? 1 : -1) * (0.5 * (Z0[k] + Z1[k]) - z), 0);
      BOW_TO[k] = down[j] || W[j] < W[k] ? wide : wide * (1 - wt[GALLOP]);
    }
    // (what could not be foreseen, the other one let go before its beat, it goes round in an easy move and not at once)
    mem[GOAL] = BOW_TO[k];
    if (W[k] * W[k] < 1e-3) BOW[k] = BOW_TO[k] + (BOW_V[k] = 0);
    else ease(BOW, BOW_V, k);
    // (at a gallop there is no time for that)
    BOW[k] += (BOW_TO[k] - BOW[k]) * wt[GALLOP];
  }

  // Leg k as it will be mem[SOON] of a stride on, in the slot four past its own: from where her trunk is now, as its stride alone would have it.
  function soon(k) {
    const g = k >> 1, n = k + 4, r = ROLLED + g * 2, b = mem[BETA + g], on = mem[SOON], stride = mem[LAMBDA];
    // (at a gallop a paw stands so short a time that one in the air now may by then have stood and lifted once more)
    const now = down[k] ? (psi[k] > 0.9 ? psi[k] - 1 : psi[k]) : b + Math.min(W[k], 1) * (1 - b), lands = now + on >= 1, p = now + on - (lands ? 1 : 0), w = (p - b) / (1 - b);
    down[n] = w > 0 ? 0 : 1;
    W[n] = down[n] ? 0 : w;
    psi[n] = down[n] ? Math.max(p, 0) : 0;
    curve(n);
    // (a fore leg's joint goes with its blade)
    const turn = CV[n * COLUMNS + BLADE] + mem[REF], c = Math.cos(turn), s = Math.sin(turn);
    JX[n] = g ? JX[k] : BX[k] + mem[GLIDES] * (CV[n * COLUMNS + BLADE] - CV[k * COLUMNS + BLADE]) + BVX * c - BVY * s;
    JY[n] = (g ? JY[k] : BY[k] + BVX * s + BVY * c) + mem[BOUNCE + g];
    JZ[n] = JZ[k];
    // where its paw goes with the ground for as long as it stands in that time
    const stands = lands ? Math.min(p, b) : down[k] ? Math.min(on, b - now) : 0;
    const x0 = lands ? X1[k] : down[k] ? PX[k] - TREAD[k * 2] : X0[k], x = x0 - stands * stride;
    const z = (lands ? Z1[k] : down[k] ? PZ[k] : Z0[k]) + stands * (0.5 * (x0 + x) * mem[SPIN] - mem[ASKEW]);
    let y = down[k] ? PY[k] - TREAD[k * 2 + 1] : GS[k], up = 0;
    if (down[n]) {
      PX[n] = x;
      PZ[n] = z;
      up = Math.min(Math.max((psi[n] / b - 0.6) / 0.4, 0), 1);
    } else {
      X0[n] = x;
      Z0[n] = z;
      X1[n] = X1[k];
      Z1[n] = Z1[k];
      path(n);
      y += mem[RAISE];
      up = Math.max(1 - w / 0.35, 0);
    }
    // (its pad is a little ahead of its place while its heel is up)
    up *= up * (3 - 2 * up);
    PX[n] += mem[r] * up;
    PY[n] = y + mem[r + 1] * up;
    PE[n] = CV[n * COLUMNS + FOLD];
    if (!down[n]) tuck(n);
    solve(n);
  }

  // How far out hind leg b must be carried by its paw, and turned at its stifle, to pass fore leg a without touching it, both as last solved: the most
  // asked anywhere along the two, near the paw by carrying it, near the stifle by turning it. Into mem[ROUND] and mem[TURN_OUT]; how far in instead, into mem[INSIDE].
  // Any other two legs are asked the same, b to be further out on its side; there is no turning of a stifle then.
  function lacks(a, b) {
    const R = T.pass, turns = b - a === 2, room = mem[ROOM], side = b & 1 ? 1 : -1, nx = PX[b] - JX[b], ny = PY[b] - JY[b], l = 1 / Math.sqrt(nx * nx + ny * ny + 1e-9);
    mem[ROUND] = mem[TURN_OUT] = mem[INSIDE] = mem[YIELD] = 0;
    for (let c = 0; c < 4; c++) {
      const i = c & 1, j = c >> 1, p = a * 9 + i * 3, q = b * 9 + j * 3, A = R.thick[(a & 3) >> 1], B = R.thick[(b & 3) >> 1];
      const ax = LP[p], ay = LP[p + 1], az = LP[p + 2], ux = LP[p + 3] - ax, uy = LP[p + 4] - ay, uz = LP[p + 5] - az;
      const bx = LP[q], by = LP[q + 1], bz = LP[q + 2], vx = LP[q + 3] - bx, vy = LP[q + 4] - by, vz = LP[q + 5] - bz;
      const reach = Math.max(A[i][0], A[i][1]) + Math.max(B[j][0], B[j][1]) + room;
      if (Math.min(bx, bx + vx) - Math.max(ax, ax + ux) > reach || Math.min(ax, ax + ux) - Math.max(bx, bx + vx) > reach) continue;
      if (Math.min(by, by + vy) - Math.max(ay, ay + uy) > reach || Math.min(ay, ay + uy) - Math.max(by, by + vy) > reach) continue;
      for (let m = 0; m <= 6; m++) {
        const t = m / 6, x = bx + vx * t, y = by + vy * t, z = bz + vz * t, thick = B[j][0] + (B[j][1] - B[j][0]) * t;
        const f = Math.min(Math.max((y - JY[b]) / ny, 0.3), 1), lever = ((y - JY[b]) * nx - (x - JX[b]) * ny) * l;
        const near = thick + room * Math.min(f / R.high[1], 1); // (and with less to spare the higher up they meet, where it takes the more to make it)
        let u = Math.min(Math.max((R.high[1] - f) / (R.high[1] - R.high[0]), 0), 1);
        u = turns ? 1 - u * u * (3 - 2 * u) * Math.min(Math.max(lever / R.lever - 1, 0), 1) : 1;
        for (let n = 0; n <= 6; n++) {
          const s = n / 6, dx = ax + ux * s - x, dy = ay + uy * s - y, r = near + A[i][0] + (A[i][1] - A[i][0]) * s, d2 = r * r - dx * dx - dy * dy;
          if (!(d2 > 0)) continue;
          const off = side * (z - az - uz * s), lack = Math.sqrt(d2) - off, other = Math.sqrt(d2) + off;
          if (other > mem[INSIDE] * f) mem[INSIDE] = other / f;
          if (!(lack > 0)) continue;
          if (lack * u > mem[ROUND] * f) mem[ROUND] = (lack * u) / f;
          // (near the paw there is none of it to ask: the lever is nothing there, of either sign by its last digit, and would take back what the thigh asks)
          if (u < 1 && lack * (1 - u) > mem[TURN_OUT] * lever) mem[TURN_OUT] = (lack * (1 - u)) / lever;
          const fa = Math.min(Math.max((JY[a] - ay - uy * s) / (JY[a] - PY[a] + 1e-6), 0.3), 1);
          if (lack > mem[YIELD] * fa) mem[YIELD] = lack / fa;
        }
      }
    }
  }

  // X[k] goes to mem[GOAL] as a weight on a critically damped spring does, V[k] its speed: the same by any frames.
  function ease(X, V, k) {
    const q = T.pass.quick, f = Math.exp(-q * mem[DT]), off = X[k] - mem[GOAL], push = (V[k] + q * off) * mem[DT];
    X[k] = mem[GOAL] + (off + push) * f;
    V[k] = (V[k] - q * push) * f;
  }

  // How far her muscles have her shoulders and her hips over where her gait alone would, mem[SOON] of a stride from the end of this frame.
  function rise() {
    const rock = TAU * (2 - wt[GALLOP]), pace = Math.max(rock * ST.cadence, 1); // rad a stride and a second of it
    const m = mem[MODEL] * mem[MODEL] * (3 - 2 * mem[MODEL]), a = (mem[SOON] + mem[DPHI]) * rock, c = Math.cos(a), s = Math.sin(a);
    for (let g = 0; g < 2; g++) mem[BOUNCE + g] = ((io[IO.Z + g] - io[IO.Z0 + g]) * c + (body.state[STATE.SPEED + g] / pace) * s) * m;
  }

  // No hind leg goes through the fore leg of its side: it looks as far ahead as it takes to get out of the way, and goes round it in one easy move,
  // or by on the inside where that leg stands so far out that the way round is long.
  function pass() {
    const R = T.pass, on = Math.min(R.step * ST.cadence, 0.1);
    mem[ROOM] = wt[0] * R.room[0] + wt[1] * R.room[1] + wt[2] * R.room[2] + wt[3] * R.room[3];
    mem[GOAL] = 0;
    for (let k = 0; k < 2; k++) if (!down[k]) ease(ASIDE, ASIDE_V, k);
    for (let k = 2; k < 4; k++) {
      let out = 0, turn = 0, inside = 0;
      if (clocked && !down[k]) for (let i = 0; i < R.look.length; i++) {
        mem[SOON] = i * on;
        if (W[k] + mem[SOON] / (1 - mem[BETA + 1]) < R.from) continue;
        rise();
        soon(k);
        soon(k - 2);
        lacks(k + 2, k + 4);
        // (but no further than a leg drawn up so high can lean)
        const n = k + 4, lean = R.lean * (JY[n] - PY[n]) - (k & 1 ? 1 : -1) * (PZ[n] - JZ[n]);
        out = Math.max(out, R.look[i] * Math.min(mem[ROUND], Math.max(lean, 0)));
        turn = Math.max(turn, R.look[i] * mem[TURN_OUT]);
        inside = Math.max(inside, R.look[i] * mem[INSIDE]);
      }
      if (Math.abs(ASIDE[k]) < 0.01) WAY_BY[k] = out > R.within && inside < 0.5 * out ? -1 : 1;
      const by = WAY_BY[k] > 0;
      mem[GOAL] = by ? Math.min(out, R.most) : -Math.min(inside, R.within);
      if (!down[k]) ease(ASIDE, ASIDE_V, k);
      mem[GOAL] = Math.max(by ? Math.min(turn, R.splay) : 0, T.sit.splay * mem[SITS]);
      if (fresh) {
        // (put down seated she has her stifles turned out at once, and nothing to look ahead to)
        SPLAY[k] = T.sit.splay * mem[SITS];
        SPLAY_V[k] = 0;
      } else ease(SPLAY, SPLAY_V, k);
    }
  }

  // What was not foreseen: a leg that is in another one now is put beside it at once, the one in the air, and goes back from there as pass() has it.
  // (every number is worked out before it is chosen, and nothing is called that only this calls: what runs once in an hour is not compiled, and allocates)
  function apart() {
    mem[ROOM] = T.pass.touch;
    for (let round = 0, met = 1; round < 3 && met; round++) {
      met = 0;
      for (let p = 0; p < PAIRS.length; p += 2) {
        const a = PAIRS[p], b = PAIRS[p + 1], fixA = down[a] && was[a], fixB = down[b] && was[b];
        if (fixA && fixB) continue;
        lacks(a, b);
        const out = mem[ROUND], under = -mem[INSIDE], away = mem[YIELD], turn = SPLAY[b] + mem[TURN_OUT];
        if (!(out > 1e-4 || turn - SPLAY[b] > 1e-3)) {
          if (INTO[a] === b + 1) INTO[a] = 0;
          if (INTO[b] === a + 1) INTO[b] = 0;
          continue;
        }
        met = 1;
        // a hind leg goes by the fore leg of its side on the nearer side, of two others each gives way by half; one on the ground stays
        // (and a fore leg gives way to a hind paw that stands beside it to the other side: outward to one on the inside, by as little as it takes)
        const same = b - a === 2, inside = same && -under < out, back = inside ? -under : -away, halfA = 0.5 * away, halfB = 0.5 * out;
        const byA = fixB ? (same ? back : away) : same || fixA ? 0 : halfA, byB = fixB ? 0 : inside ? under : same || fixA ? out : halfB;
        WAY_BY[b] = inside ? -1 : 1;
        SPLAY[b] = Math.min(fixB || inside ? SPLAY[b] : turn, T.pass.splay);
        for (let k = a; k <= b; k += b - a) {
          // (one that stood in the way of the other as it was let go, her legs across each other, gets clear of it in an easy move)
          const o = k * 2 + 1, all = k === a ? byA : byB, other = a + b - k + 1;
          if (was[k] && !down[k] && all !== 0) INTO[k] = other;
          const most = INTO[k] === other ? (round ? 0 : T.pass.clear * mem[DT]) : 1, by = Math.min(Math.max(all, -most), most);
          ASIDE[k] += by;
          PZ[k] += k & 1 ? by : -by;
          mem[QX] = PX[k] - TREAD[o - 1];
          mem[QZ] = PZ[k];
          const moved = down[k] && by !== 0;
          if (moved) plant(k);
          else ground();
          // (and on the ground there, or over it)
          const least = mem[GY] + T.swing.clear * Math.sin(Math.PI * Math.min(W[k], 1));
          LEAST[k] = down[k] ? LEAST[k] : least;
          PY[k] = moved ? mem[GY] + TREAD[o] : Math.max(PY[k], down[k] ? PY[k] : least + TREAD[o]);
          solve(k);
        }
      }
    }
  }

  // A lifted paw keeps off its joint: a leg folded tighter than this whips round as the paw passes under it, and one drawn up beside it would lie down on its side.
  function tuck(k) {
    const near = T.swing.tuck[(k & 3) >> 1], by = PX[k] - JX[k], room = near * near - by * by, soft = T.swing.under[1];
    const top = JY[k] - Math.max(Math.sqrt(Math.max(room, 0)), T.swing.under[0]);
    PY[k] = Math.min(PY[k], top - soft * Math.exp(-Math.max(PY[k] - top + soft, 0) / soft));
    if (k < 4) PY[k] = Math.max(PY[k], LEAST[k] + TREAD[k * 2 + 1]);
  }

  // How far over its toes the turn paw k was last solved with takes its pad, along and up, and rad those tip: rolled.
  function overToes(k) {
    const i = k & 3, c = Math.cos(AP[i]), s = Math.sin(AP[i]);
    HEEL[k] = AP[i] - PA[k];
    rollOver(HEEL, k, toeAt, (i >> 1) * 3, rolled, 0);
    const x = rolled[0], y = rolled[1];
    rolled[0] = x * c - y * s;
    rolled[1] = x * s + y * c;
  }

  // And how far a hind paw goes back over its heel that is tipped back on it, or would if it stood already. In the air its heel hangs
  // under its pad and it is carried as much higher, but at a gallop, where it comes down steeply; she lands on the pad and not on the heel, so none of that is left by then.
  // As she sits her pads stay where they are and the hocks come down behind them.
  function overHeel(k) {
    if (!(k & 2) || !(HEEL[k] < 0)) return;
    const sits = Math.min(mem[SITS] / T.sit.step, 1), late = down[k] ? 0 : Math.min(Math.max((1 - W[k]) / T.swing.settle, 0), 1), share = late * late * (3 - 2 * late) * (1 - wt[GALLOP]);
    if (!(share + sits > 0)) return;
    const u = Math.min(-HEEL[k] / onHeel[4], 1.1), r = share * u * Math.sqrt(u), x = -onHeel[3] * u * r, y = onHeel[2] * r + T.sit.sole * sits * Math.min(-HEEL[k] / onHeel[5], 1);
    const c = Math.cos(AP[k & 3]), s = Math.sin(AP[k & 3]);
    rolled[0] += x * c - y * s;
    rolled[1] += x * s + y * c;
  }

  // Leg k as it stands on its print, in the slot four past its own: X0, Y0, Z0 is the print, JY the height of its joint, PE the fold it has by the measured curves.
  // How far its pad has gone over its toes: TREAD, and how much more or less it folds for that: LA. Solved twice, for the one hangs on the other.
  function onPrint(k) {
    const n = k + 4, o = k * 2, fold = PE[n];
    down[n] = 1;
    JX[n] = JX[k];
    JZ[n] = JZ[k];
    PZ[n] = Z0[n];
    for (let i = 0; i < 2; i++) {
      PX[n] = X0[n] + TREAD[o];
      PY[n] = Y0[n] + TREAD[o + 1];
      PE[n] = fold;
      roll(n);
      solve(n);
      overToes(n);
      overHeel(n);
      TREAD[o] = rolled[0];
      TREAD[o + 1] = rolled[1];
    }
    LA[k] = PE[n] - fold;
  }

  // s of this frame that lifted paw k has been off the ground.
  function aloft(k) {
    return Math.min(W[k] * (clocked ? (1 - mem[BETA + (k >> 1)]) / Math.max(ST.cadence, 1e-6) : T.step.time), mem[DT]);
  }

  // Each pad's place in figure space and its paw's turn this frame; the joints are those of the trunk as last solved.
  function place() {
    const h = mem[DT], run = 1 - wt[STAND], lies = (1 - run) * (1 - Math.exp(-h / T.paw.lie)), settles = (1 - run) * (1 - Math.exp(-h / T.sit.lie));
    const sunk = Math.min(Math.max((mem[SITS] - T.sit.heel) / (1 - T.sit.heel), 0), 1), before = mem[BACK_DOWN], back = onHeel[5] * sunk * sunk * (3 - 2 * sunk);
    mem[BACK_DOWN] = back;
    for (let k = 0; k < 4; k++) {
      // standing she turns each paw until it lies flat: from the turn it has, so that one whose leg holds it back does not wind up. Sitting down she turns her hind paws back on their heels
      const sits = k > 1 && mem[SITS] > 0;
      if (down[k] || sits) LIE[k] += (BENT[k] + AP[k] + (sits ? before : 0) - PA[k] - LIE[k]) * (sits ? settles : lies) + (sits ? back - before : 0);
      if (!down[k]) continue;
      const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
      PX[k] = dx * mem[CH] - dz * mem[SH] + TREAD[k * 2];
      PZ[k] = dx * mem[SH] + dz * mem[CH];
      PY[k] = AY[k] - mem[OY] + TREAD[k * 2 + 1];
      PE[k] = CV[k * COLUMNS + FOLD] * run + LIE[k] * (1 - run);
    }
    for (let k = 0; k < 2; k++) if (!down[k]) bow(k);
    pass();
    for (let k = 0; k < 4; k++) {
      if (down[k]) continue;
      const g = k >> 1, side = k & 1 ? 1 : -1, w = W[k] > 1 ? 1 : W[k];
      if (left[k]) {
        across(k);
        // its leg as it was when the ground let go of it, however long ago in this frame that was
        const n = k + 4, o = k * 2;
        down[n] = W[n] = 0;
        curve(n);
        const starts = CV[n * COLUMNS + FOLD] * (run + T.paw.step * wt[STAND]) + LIE[k] * (1 - run);
        psi[n] = SPENT[k] * (0.5 + (mem[BETA + g] - 0.5) * mem[BY_BEAT]);
        mem[SOON] = clocked ? -W[k] * (1 - mem[BETA + g]) : 0;
        down[n] = 1;
        curve(n);
        rise();
        X0[n] = X0[k];
        Y0[n] = Y0[k];
        Z0[n] = Z0[k];
        JY[n] = JY[k] + mem[BOUNCE + g];
        PE[n] = CV[n * COLUMNS + FOLD] * run + LIE[k] * (1 - run);
        onPrint(k);
        // (its swing goes on from there, whatever fold the curves have a swing start with)
        LA[k] = PE[n] - starts;
        LET[o] = TREAD[o];
        LET[o + 1] = TREAD[o + 1];
        // (until then its toes lay flat)
        TOE[k] += (Math.min(HEEL[n] - rolled[2], LIMITS.toes[1]) - TOE[k]) * (1 - Math.exp(-(h - aloft(k)) / T.toes.down));
        left[k] = 0;
      }
      path(k);
      PZ[k] += side * ASIDE[k];
      // it is lifted over the line from where it left the ground to where it lands and over what sticks up on the way, and does not follow a dip
      mem[QX] = tapping[k] ? X0[k] : X1[k];
      mem[QZ] = Z1[k] + side * ASIDE[k];
      groundUnder(k);
      // (and its toes are up by then for what is ahead of it there)
      if (w > 0.5) stub(k);
      STUB[k] += ((w > 0.5 ? mem[UP_BY] : 0) - STUB[k]) * (h > 0 ? 1 - Math.exp(-h / T.swing.smooth) : 0);
      const line = Y0[k] + (mem[GY] - Y0[k]) * Math.min(Math.max((PX[k] - X0[k]) / (mem[QX] - X0[k] + 1e-6), 0), 1);
      // (it turns to the slope of where it lands, not with every stone it passes over)
      const lands = Math.min(Math.max(Math.atan(mem[GP]), -T.paw.slope), T.paw.slope);
      AP[k] += (lands - AP[k]) * (h > 0 ? 1 - Math.exp(-h / T.swing.smooth) : 0);
      mem[QZ] = PZ[k];
      mem[AHEAD_Y] = -1e9;
      // (a stone it comes to has to be cleared by its toes as well: first the ground ahead, then that under its pad)
      for (let i = surface ? 1 : 0; i >= 0; i--) {
        mem[QX] = PX[k] + i * (toeAt[g * 3] + T.toes.tip);
        beneath(k);
        mem[GY] = mem[AHEAD_Y] = Math.max(mem[GY], mem[AHEAD_Y]);
      }
      // (in the air her paws hang under her on the line of her body, until the ground comes up to them)
      const hung = PX[k] * Math.tan(mem[REF]) - T.leap.sag, dx = PX[k] - JX[k];
      // (nor does it go down further than its leg gets with her body sunk for it: over a lip it would drop after the ground there, and come back up as the paw is set down short of it)
      const least = JY[k] - Math.sqrt(Math.max(RMAX[g] * RMAX[g] - dx * dx, 0)) - T.stretch.deep - T.stretch.land, floor = Math.max(ST.leap.on ? hung : line, mem[GY], least);
      GS[k] += (floor - GS[k]) * (h > 0 ? 1 - Math.exp(-h / T.swing.smooth) : 0);
      const y = GS[k] + mem[RAISE];
      LEAST[k] = mem[GY] + T.swing.clear * Math.sin(Math.PI * w);
      PX[k] += TREAD[k * 2];
      PY[k] = y + TREAD[k * 2 + 1];
      // the paw folds as measured; what it had more or less of that as it lifted is soon gone
      const s0 = Math.min(w / 0.4, 1), fold = CV[k * COLUMNS + FOLD] * (run + T.paw.step * wt[STAND]) + LIE[k] * (1 - run);
      PE[k] = fold + LA[k] * (1 - s0 * s0 * (3 - 2 * s0));
    }
  }

  // The spine from the heights of hips and shoulders, her middle and the spine's arch: pelvis, loin and chest, then the four leg joints.
  function trunk() {
    const flex = mem[FLEX];
    const fl = T.spine.loin * flex;
    const c1 = Math.cos(fl), s1 = -Math.sin(fl), c2 = Math.cos(flex), s2 = -Math.sin(flex);
    // from hips to shoulders in the pelvis's frame
    const vx = HS_X + oC[0] * c1 - oC[1] * s1 + oSh[0] * c2 - oSh[1] * s2;
    const vy = HS_Y + oC[0] * s1 + oC[1] * c1 + oSh[0] * s2 + oSh[1] * c2;
    const len = Math.sqrt(vx * vx + vy * vy);
    const lie = Math.asin(Math.min(Math.max((mem[SH_Y] - mem[HIP_Y]) / len, -0.95), 0.95));
    const tp = lie - Math.atan2(vy, vx);
    const hx = mem[XC] - 0.5 * len * Math.cos(lie);
    const cp = Math.cos(tp), sp = Math.sin(tp);
    mem[PITCH_P] = tp;
    mem[PITCH_C] = tp - flex;
    mem[HIP_X] = hx;
    mem[SH_X] = hx + len * Math.cos(lie);
    // the whole body turned and leant about the ground under her
    E[0] = mem[YAW];
    E[1] = 0;
    E[2] = mem[ROLL];
    turns(E, V, QB);
    V[V0] = hx - (oHip[0] * cp - oHip[1] * sp);
    V[V0 + 1] = mem[HIP_Y] - (oHip[0] * sp + oHip[1] * cp);
    V[V0 + 2] = mem[SWAY];
    rotate(V, QB, V, V0, Q.p, 0);
    // pelvis, then loin and chest, which undo half the bend each and carry the spine's turn
    E[0] = tp;
    about(2, QT);
    E[0] = -0.5 * mem[BEND];
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = mem[P_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, V, QT);
    mul(V, QB, V, QT, V, QP);
    E[0] = -fl;
    about(2, QT);
    E[0] = 0.5 * (mem[BEND] + mem[C_YAW]);
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = -mem[P_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, Q.q, ix.loin * 4);
    mul(V, QP, Q.q, ix.loin * 4, V, QL);
    E[0] = fl - flex;
    about(2, QT);
    E[0] = 0.5 * (mem[BEND] + mem[C_YAW]);
    about(1, QU);
    mul(V, QT, V, QU, V, QT);
    E[0] = mem[C_ROLL];
    about(0, QU);
    mul(V, QT, V, QU, Q.q, ix.chest * 4);
    mul(V, QL, Q.q, ix.chest * 4, V, QC);
    for (let c = 0; c < 4; c++) Q.q[ix.pelvis * 4 + c] = V[QP + c];
    // the chest's joint, then the leg joints
    rotate(V, QP, oL, 0, V, V0);
    rotate(V, QL, oC, 0, V, V1);
    V[V1] += Q.p[0] + V[V0];
    V[V1 + 1] += Q.p[1] + V[V0 + 1];
    V[V1 + 2] += Q.p[2] + V[V0 + 2];
    for (let k = 0; k < 4; k++) {
      rotate(V, k < 2 ? QC : QP, joint, k * 3, V, V0);
      JX[k] = (k < 2 ? V[V1] : Q.p[0]) + V[V0];
      JY[k] = (k < 2 ? V[V1 + 1] : Q.p[1]) + V[V0 + 1];
      JZ[k] = (k < 2 ? V[V1 + 2] : Q.p[2]) + V[V0 + 2];
      if (k > 1) continue;
      rotate(V, QC, pivot, k * 3, V, V0);
      BX[k] = V[V1] + V[V0];
      BY[k] = V[V1 + 1] + V[V0 + 1];
    }
  }

  // The shoulder blades: each turns on the ribs with its limb, lower end forward as the paw reaches, and carries the shoulder joint with it:
  // as measured while she goes, by the limb's lean as last solved while she stands.
  function blades(ease) {
    const still = wt[STAND];
    const f = !ease ? 0 : fresh ? 1 : 1 - Math.exp(-mem[DT] / (T.blade.ease * still + 1e-6));
    for (let k = 0; k < 2; k++) {
      let want = T.blade.turn * BL[k] * still + (CV[k * COLUMNS + BLADE] + mem[REF] - mem[PITCH_C]) * (1 - still);
      // it comes to its limit softly
      const most = LIMITS.scapula[1], past = Math.abs(want) - 0.7 * most;
      if (past > 0) want = Math.sign(want) * most * (1 - 0.3 * Math.exp(-past / (0.3 * most)));
      if (f > 0) BT[k] += (want - BT[k]) * f;
      const c = Math.cos(BT[k]), sn = Math.sin(BT[k]);
      const gx = Math.min(Math.max(mem[GLIDES] * BT[k], -LIMITS.slide), LIMITS.slide);
      const mx = BVX * c - BVY * sn - BVX + gx, my = BVX * sn + BVY * c - BVY + BS[k];
      pivot[k * 3] = oBl[0] + gx;
      joint[k * 3] = oSh[0] + mx;
      joint[k * 3 + 1] = oSh[1] + my;
      let o = scapula[k] * 4;
      Q.q[o] = 0;
      Q.q[o + 1] = 0;
      Q.q[o + 2] = Math.sin(0.5 * BT[k]);
      Q.q[o + 3] = Math.cos(0.5 * BT[k]);
      if (!Q.blade) continue;
      o = k * 4;
      Q.blade[o] = gx;
      Q.blade[o + 1] = BS[k];
      Q.blade[o + 2] = mx;
      Q.blade[o + 3] = my;
    }
  }

  // How far each fore limb leans from where its blade turns to its pad, against the chest: what the blades turn by next.
  function leans() {
    for (let k = 0; k < 2; k++) BL[k] = Math.atan2(PX[k] - BX[k], Math.max(0.05, BY[k] - PY[k])) - mem[PITCH_C] - BLADE0;
  }

  // Her muscles (muscle.js): the footfalls go in, and what the forces make of them comes back: the heights of her two ends, the bend of her
  // back, her roll, the slide of her blades. on: whether the muscles may be in charge.
  function muscles(on) {
    const zs = mem[ASKED], zh = mem[ASKED + 1], lift = mem[ASKED + 2];
    const h = mem[DT];
    const tanRef = Math.tan(mem[REF]);
    const es = lift + mem[SH_X] * tanRef, eh = lift + mem[HIP_X] * tanRef;
    // (muscles that let go of her do so to the end before they take hold again: turned back half way, she would start up and drop within a frame)
    const live = T.body.use > 0 && on && (mem[LIVE] > 0 || !(mem[MODEL] > 0));
    mem[LIVE] = live ? 1 : 0;
    mem[MODEL] = live ? Math.min(mem[MODEL] + h / T.body.blend, 1 - mem[AIR]) : Math.max(mem[MODEL] - h / T.body.out, 0);
    if (!(mem[MODEL] > 0)) mem[MODEL] = 0;
    io[IO.DT] = h;
    io[IO.ON] = live ? 1 : 0;
    io[IO.RUN] = mem[DPHI] * mem[LAMBDA];
    io[IO.DPHI] = mem[DPHI];
    io[IO.Z0] = zs;
    io[IO.Z0 + 1] = zh;
    io[IO.DUTY] = mem[BETA];
    io[IO.DUTY + 1] = mem[BETA + 1];
    io[IO.PITCH] = 0.5 * (mem[PITCH_P] + mem[PITCH_C]);
    io[IO.BEND] = mem[FLEX];
    for (let q = 0; q < 4; q++) {
      io[IO.WT + q] = wt[q];
      for (let k = 0; k < 4; k++) io[IO.BEAT + q * 4 + k] = mem[PHASE] - (q === GALLOP ? EVEN[k] : T.beat[q][k] + (q === TROT && k > 1 ? mem[AFTER] : 0));
    }
    for (let k = 0; k < 4; k++) {
      const g = k >> 1, e = g ? eh : es;
      io[IO.JX + k] = g ? JX[k] : BX[k];
      io[IO.JY + k] = g ? JY[k] - mem[HIP_Y] : BY[k] - mem[SH_Y];
      io[IO.PX + k] = PX[k];
      io[IO.PY + k] = PY[k] - e;
      io[IO.PA + k] = PE[k];
      io[IO.PSI + k] = psi[k];
      io[IO.SIDE + k] = PZ[k];
      io[IO.ON0 + k] = was[k];
      io[IO.ON1 + k] = down[k];
      // when in the frame it lifted or landed
      const b = mem[BETA + g];
      io[IO.AT + k] = was[k] !== down[k] && mem[DPHI] > 1e-9 ? 1 - Math.min(Math.max(((down[k] ? W[k] - 1 : W[k]) * (1 - b)) / mem[DPHI], 0), 1) : -1;
      if (down[k] || was[k]) {
        const dx = AX[k] - mem[OX], dz = AZ[k] - mem[OZ];
        // (its pad, which its heel takes up and forward from there as it lifts)
        io[IO.GX + k] = dx * mem[CH] - dz * mem[SH] + TREAD[k * 2];
        io[IO.GY + k] = AY[k] - mem[OY] - e + TREAD[k * 2 + 1];
      }
    }
    mem[RAN] = 0;
    if (live) {
      body.state[STATE.LEFT] = mem[LEFT];
      if (!(mem[SHOWN] > 0)) {
        body.hold();
        mem[Z_LAST] = io[IO.Z];
        mem[Z_LAST + 1] = io[IO.Z + 1];
      }
      if (h > 0) {
        if (body.advance()) mem[MODEL] = 0;
        else mem[RAN] = 1;
      }
      mem[SHOWN] = 1;
    } else if (!(mem[MODEL] > 0)) mem[SHOWN] = 0; // (where they left her fades out first)
    // the bend of her back shows along its whole length: rounded as she gathers, hollow as she stretches (flesh.js)
    const bend = T.body.use > 0 ? mem[FLEX] / T.body.arch : 0;
    io[IO.FLESH + 10] = Math.min(Math.max(bend, 0), 1);
    io[IO.FLESH + 11] = Math.min(Math.max(-bend, 0), 1);
    const show = h > 0 ? 1 - Math.exp(-h / T.body.flesh) : 0;
    const flesh = Q.flesh;
    // standing and sitting her flanks go out and in with her breath (what is left of it at the quick beat of her panting is less)
    const breath = -T.rest.flank * wt[STAND] * Math.sin(mem[PANT]);
    for (let i = 0; i < 12; i++) {
      FL[i] += ((mem[SHOWN] > 0 || i > 9 ? io[IO.FLESH + i] : 0) + (i === 9 ? breath : 0) - FL[i]) * show;
      if (flesh) flesh[i] = FL[i];
    }
    const m = mem[MODEL] * mem[MODEL] * (3 - 2 * mem[MODEL]), all = T.body.use > 1 ? m : 0;
    BS[0] = io[IO.SLIDE] * all;
    BS[1] = io[IO.SLIDE + 1] * all;
    mem[BOB] += (io[IO.Z] - zs) * m;
    if (!(m > 0)) {
      PG.fill(0);
      return;
    }
    mem[SH_Y] += (io[IO.Z] - zs) * m;
    mem[HIP_Y] += (io[IO.Z + 1] - zh) * m;
    mem[FLEX] += (io[IO.FLEX] - mem[FLEX]) * all;
    mem[ROLL] += io[IO.ROLL] * all;
    blades(false);
    trunk();
    for (let k = 0; k < 4; k++) {
      // a planted paw's pastern gives as its muscles have it under her weight: no more than paw, and no faster than give lets it
      const want = down[k] ? Math.min(Math.max(io[IO.PAW + k] - PE[k], -T.body.paw), T.body.paw) * all : 0;
      PG[k] += Math.min(Math.max(want - PG[k], -T.body.give * h), T.body.give * h);
      // a leg near its full length has no slack for it
      const jx = PX[k] - JX[k], jy = PY[k] - JY[k], jz = PZ[k] - JZ[k];
      const room = Math.min(Math.max((RMAX[k >> 1] - Math.sqrt(jx * jx + jy * jy + jz * jz)) / T.body.slack, 0), 1);
      PE[k] += PG[k] * room * room * (3 - 2 * room);
    }
  }

  // A leg that comes to its full length rolls its paw over the toes, which is worth a little more length, and does it before the knee comes to its stop.
  function roll(k) {
    const g = (k & 3) >> 1, zo = (k & 1 ? 1 : -1) * ZOFF[g];
    const dx = PX[k] - JX[k], dy = PY[k] - JY[k], dz = PZ[k] - JZ[k];
    let far = Math.sqrt(Math.max(dx * dx + dy * dy + dz * dz - zo * zo, 0));
    const at = PE[k] - AA[g], full = RA[g] + PR[g];
    const m = Math.sqrt(RA[g] * RA[g] + PR[g] * PR[g] + 2 * RA[g] * PR[g] * Math.cos(at));
    // a paw that has just lifted folds as it wants to, and that takes it off the ground: only one that comes down rolls to reach
    // (how far the ground had it roll is in its fold already)
    const e = down[k] ? 0 : Math.min(Math.max((0.6 - W[k]) / 0.3, 0), 1), free = e * e * (3 - 2 * e);
    if (free > 0 && far > m) {
      far += (m - far) * free;
      const to = Math.sqrt(Math.max(far * far - dz * dz + zo * zo, 1e-4) / (dx * dx + dy * dy + 1e-9));
      PX[k] = JX[k] + dx * to;
      PY[k] = JY[k] + dy * to;
    }
    const u = Math.min(Math.max((far - m + T.stretch.roll[g]) / (full - m + T.stretch.roll[g]), 0), 1);
    if (!(u > 0) || Math.abs(at) < 1e-3) return;
    const l = m + (full - m) * u * u * (3 - 2 * u) * (1 - free);
    const c = (l * l - RA[g] * RA[g] - PR[g] * PR[g]) / (2 * RA[g] * PR[g]);
    PE[k] = AA[g] + (at > 0 ? 1 : -1) * Math.acos(c > 1 ? 1 : c < -1 ? -1 : c);
  }

  // A planted paw must stay in reach: her body sinks a little for it, and a paw too far gone lets go. Returns 1 when the trunk has to be solved again.
  function reach() {
    let needS = 0, needH = 0;
    for (let k = 0; k < 4; k++) {
      if (!down[k]) continue;
      const g = k >> 1;
      const zo = (k & 1 ? 1 : -1) * ZOFF[g];
      const dx = PX[k] - JX[k], dz = PZ[k] - JZ[k];
      const far = RMAX[g] * RMAX[g] - dx * dx - dz * dz + zo * zo;
      const over = far > T.stretch.flat * T.stretch.flat ? JY[k] - PY[k] - Math.sqrt(far) : 1;
      // a paw that has just landed is worth a deeper sink than one about to lift, and one that lifts with the next frame none; one that came down a moment before its beat has just landed too
      const p = psi[k] > 0.9 ? psi[k] - 1 : psi[k];
      // a leg at its full length behind her has done its work and lets go: her body is not pulled down after it, nor does the paw slide. Before that it is
      // worth what she sinks in all, so a paw that a change of pace has left behind does not drag her down frame by frame
      const sunk = over > 0 ? over + mem[DROP + g] : 0;
      if (clocked && p >= T.stretch.done * mem[BETA + g] ? over > T.stretch.room : sunk > (clocked ? T.stretch.deep + T.stretch.land * Math.max(1 - p / 0.25, 0) : T.stretch.crouch) || (clocked && p > 0.3 * mem[BETA + g] && over > T.stretch.off)) {
        // within the frame, where the leg came to its full length (as steps() has it, written out: a function called from here alone would be called too seldom to be compiled)
        const b = mem[BETA + g], up = JY[k] - PY[k], most = RMAX[g] * RMAX[g] - up * up - dz * dz + zo * zo;
        const part = clocked && dx < 0 ? Math.min(Math.max((-Math.sqrt(Math.max(most, 0)) - dx) / mem[LAMBDA], p - b, 0), mem[DPHI]) : 0;
        X0[k] = PX[k] - TREAD[k * 2] + part * mem[LAMBDA];
        Z0[k] = PZ[k];
        GS[k] = Y0[k] = LEAST[k] = PY[k] - TREAD[k * 2 + 1];
        LET[k * 2] = TREAD[k * 2];
        LET[k * 2 + 1] = TREAD[k * 2 + 1];
        PG[k] = 0;
        W[k] = down[k] = under[k] = 0;
        const turn = CV[k * COLUMNS + BLADE];
        if (!g) LB[k] = 0;
        curve(k);
        if (!g) LB[k] = turn - CV[k * COLUMNS + BLADE];
        LA[k] = PE[k + 4] - CV[k * COLUMNS + FOLD] * (1 - wt[STAND] + T.paw.step * wt[STAND]) - LIE[k] * wt[STAND];
        W[k] = part / (1 - b);
        if (clocked) {
          psi[k] = b + part;
          beat[k] = mem[PHASE] - psi[k];
          draw(k);
        }
        across(k);
        curve(k);
        path(k);
        PX[k] += TREAD[k * 2];
        PY[k] += mem[RAISE];
        PE[k] = CV[k * COLUMNS + FOLD] * (1 - wt[STAND] + T.paw.step * wt[STAND]) + LIE[k] * wt[STAND] + LA[k];
      } else if (g) {
        if (over > needH) needH = over;
      } else if (over > needS) needS = over;
    }
    // she sinks no faster than `sink`, and gathers that speed over `soft` s: for a few frames the leg is at full stretch and the pad a little off its place
    const h = mem[DT], flies = wt[GALLOP], soft = T.stretch.soft[0] + (T.stretch.soft[1] - T.stretch.soft[0]) * flies, sink = T.stretch.sink[0] + (T.stretch.sink[1] - T.stretch.sink[0]) * flies;
    const gather = 1 - Math.exp(-h / soft);
    mem[SINK] += (Math.min(needS / soft, sink) - mem[SINK]) * gather;
    mem[SINK + 1] += (Math.min(needH / soft, sink) - mem[SINK + 1]) * gather;
    if (fresh) mem[SINK] = mem[SINK + 1] = 0;
    else {
      needS = mem[SINK] * h;
      needH = mem[SINK + 1] * h;
    }
    mem[DROP] += needS;
    mem[DROP + 1] += needH;
    if (needS <= 1e-6 && needH <= 1e-6) return 0;
    mem[SH_Y] -= needS;
    mem[HIP_Y] -= needH;
    return 1;
  }

  // A planted paw her leg cannot reach yet hangs over its place at full stretch until her body has come down to it.
  function hang() {
    for (let k = 0; k < 4; k++) {
      held[k] = 0;
      if (!down[k]) continue;
      const g = k >> 1;
      const zo = (k & 1 ? 1 : -1) * ZOFF[g];
      const dx = PX[k] - JX[k], dz = PZ[k] - JZ[k];
      const far = RMAX[g] * RMAX[g] - dx * dx - dz * dz + zo * zo;
      if (far <= 0) continue;
      const over = JY[k] - PY[k] - Math.sqrt(far);
      if (over > 1e-4) {
        PY[k] += over;
        held[k] = 1;
      }
    }
  }

  // A lifted leg that falls short comes down elsewhere than its path was laid over the ground for, and a stone's edge may be there: it turns
  // at its upper joint, and past that joint's limit folds or opens, until its pad is clear of the ground under it.
  function clearOf(k) {
    const g = k >> 1, eps = fit[2], tilt = fit[3], zo = (k & 1 ? 1 : -1) * ZOFF[g];
    const gp = mem[GP], gy = mem[GY], bend = mem[g ? PITCH_P : PITCH_C];
    const fx = L1[g] * Math.cos(A1[g]) + PR[g] * Math.cos(PV0[g] + eps), fy = L1[g] * Math.sin(A1[g]) + PR[g] * Math.sin(PV0[g] + eps);
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let i = 0; i < 6; i++) {
      const t1 = fit[0], kn = fit[1], c = Math.cos(t1), s = Math.sin(t1);
      const x = fx + L2[g] * Math.cos(A2[g] + kn), y = fy + L2[g] * Math.sin(A2[g] + kn);
      const px = x * c - y * s, py = x * s + y * c;
      mem[QX] = JX[k] + px;
      mem[QZ] = JZ[k] + py * st + zo * ct;
      beneath(k);
      const short = mem[GY] + T.swing.graze - (JY[k] + py * ct - zo * st);
      if (short <= 0) break;
      const rel = t1 - bend - TAU * Math.round((t1 - bend) / TAU);
      const by = Math.abs(px) < 0.02 ? 0 : Math.min(Math.max(short / (ct * px), -0.2), 0.2);
      const turn = Math.min(Math.max(rel + by, ULO[g]), UHI[g]) - rel;
      if (by * turn > 0 && Math.abs(turn) > 1e-4) {
        fit[0] = t1 + turn;
        continue;
      }
      // a leg swept back lifts its paw by opening, one under her by folding
      const rise = ct * L2[g] * Math.cos(t1 + A2[g] + kn);
      if (Math.abs(rise) < 0.02) break;
      fit[1] = Math.min(Math.max(kn + Math.min(Math.max(short / rise, -0.2), 0.2), KLO[g]), KHI[g]);
      if (fit[1] === kn) break;
    }
    mem[GP] = gp;
    mem[GY] = gy;
  }

  // Leg k from its joint to its pad, tilted to reach across. The paw keeps its turn against the upper bone but for PE: the two of them are
  // one piece and the lower bone the other, so one fold opens and shuts the whole leg and no two bones can come straight in a line.
  function solve(k) {
    const g = (k & 3) >> 1;
    const zo = (k & 1 ? 1 : -1) * ZOFF[g];
    const dx = PX[k] - JX[k], dy = PY[k] - JY[k], dz = PZ[k] - JZ[k];
    // (a paw drawn up nearly as high as its joint is not reached for across it: the leg would lie down on its side)
    const low = dy < -T.swing.hang ? dy : -T.swing.hang;
    let py = low * low + dz * dz - zo * zo;
    py = -Math.sqrt(py > 1e-6 ? py : 1e-6);
    let tilt = Math.atan2(dz, low) - Math.atan2(zo, py);
    tilt -= TAU * Math.round(tilt / TAU);
    if (dy > low) py = (dy + zo * Math.sin(tilt)) / Math.cos(tilt);
    const a = L1[g], b = L2[g], d2 = dx * dx + py * py;
    let eps = PE[k], raw = eps, kn = 0, t1 = 0;
    // a wrist that lets go of the ground flicks up fast, not at once
    const least = g === 0 && k < 4 && !down[k] && !fresh ? Math.max(PLO[0], WR[k]) : PLO[g];
    // three times at the most: the paw's own joint may hold its turn back, which changes the length the fold has to make up
    for (let pass = 0; pass < 3; pass++) {
      const fx = a * Math.cos(A1[g]) + PR[g] * Math.cos(PV0[g] + eps), fy = a * Math.sin(A1[g]) + PR[g] * Math.sin(PV0[g] + eps);
      const f2 = fx * fx + fy * fy;
      const c = (d2 - f2 - b * b) / (2 * b * Math.sqrt(f2));
      // the elbow folds the forearm forward of that piece, the stifle the shank back of it
      kn = Math.atan2(fy, fx) + (g ? -1 : 1) * Math.acos(c < -1 ? -1 : c > 1 ? 1 : c) - A2[g];
      kn = Math.min(Math.max(kn, KLO[g]), KHI[g]);
      t1 = Math.atan2(py, dx) - Math.atan2(fy + b * Math.sin(A2[g] + kn), fx + b * Math.cos(A2[g] + kn));
      const turn = eps - kn;
      if (pass > 1) break;
      // a wrist folds ever more slowly toward its limit, it does not run into it
      if (g === 0 && !down[k] && turn < PLO[0] + T.joint.soft) {
        // (as much of that as it has been in the air: planted, it folds as far as it must)
        const u = Math.min(W[k] / 0.25, 1), full = Math.max(raw - kn, PLO[0]);
        eps = kn + Math.max(full + (PLO[0] + T.joint.soft * Math.exp((raw - kn - PLO[0]) / T.joint.soft - 1) - full) * u, least);
      } else if (turn < least) eps = least + kn;
      else if (turn > PHI[g]) eps = PHI[g] + kn;
      else break;
    }
    t1 -= TAU * Math.round(t1 / TAU);
    // the upper bone turns only so far from rest: past that the leg falls short, which only a paw in the air asks for
    let rel = t1 - mem[g ? PITCH_P : PITCH_C];
    rel -= TAU * Math.round(rel / TAU);
    // a planted paw is worth a little more turn than one in the air: it must stay where it stands, and once lifted it loses that bit by bit, and has it back as it lands
    const more = T.joint.planted * (down[k] ? 1 : Math.max(Math.abs(Math.min(W[k], 1) - 0.5) - 0.2, 0) / 0.3);
    const past = rel < ULO[g] - more || rel > UHI[g] + more;
    if (past) t1 += Math.min(Math.max(rel, ULO[g] - more), UHI[g] + more) - rel;
    // tilted for the leg as it comes out: one that cannot fold as short as it is asked would be thrown across by the tilt for the shorter one
    const deep = a * Math.sin(A1[g] + t1) + b * Math.sin(A2[g] + t1 + kn) + PR[g] * Math.sin(PV0[g] + t1 + eps), longer = deep < py - 1e-4;
    if (longer) {
      const across = py * Math.sin(tilt) + zo * Math.cos(tilt), under = deep * deep + zo * zo - across * across;
      tilt = Math.atan2(across, -Math.sqrt(under > 1e-6 ? under : 1e-6)) - Math.atan2(zo, deep);
      tilt -= TAU * Math.round(tilt / TAU);
    }
    if (k < 4 && !down[k] && clocked && (past || longer || d2 > RMAX[g] * RMAX[g])) {
      fit[0] = t1;
      fit[1] = kn;
      fit[2] = eps;
      fit[3] = tilt;
      clearOf(k);
      t1 = fit[0];
      kn = fit[1];
    }
    const t2 = t1 + kn;
    let th = t1 + eps;
    if (th < t2 + PLO[g]) th = t2 + PLO[g];
    else if (th > t2 + PHI[g]) th = t2 + PHI[g];
    PA[k] = th;
    PT[k] = th - t2;
    BENT[k] = th - t1;
    {
      // its elbow or stifle, its wrist or hock, and its pad
      const side = k & 1 ? 1 : -1, ct = Math.cos(tilt), st = Math.sin(tilt), o = k * 9;
      const ex = a * Math.cos(A1[g] + t1), ey = a * Math.sin(A1[g] + t1), z1 = side * ZOFF1[g];
      const hx = ex + b * Math.cos(A2[g] + t2), hy = ey + b * Math.sin(A2[g] + t2), z2 = side * ZOFF2[g];
      LP[o] = JX[k] + ex;
      LP[o + 1] = JY[k] + ey * ct - z1 * st;
      LP[o + 2] = JZ[k] + ey * st + z1 * ct;
      LP[o + 3] = JX[k] + hx;
      LP[o + 4] = JY[k] + hy * ct - z2 * st;
      LP[o + 5] = JZ[k] + hy * st + z2 * ct;
      // (where its pad comes to, which for a leg at the end of its joints is not where it was asked)
      const px = hx + PR[g] * Math.cos(PV0[g] + th), pl = hy + PR[g] * Math.sin(PV0[g] + th), z3 = side * ZOFF[g];
      LP[o + 6] = JX[k] + px;
      LP[o + 7] = JY[k] + pl * ct - z3 * st;
      LP[o + 8] = JZ[k] + pl * st + z3 * ct;
      if (SPLAY[k] > 0) {
        const l = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz), nx = dx * l, ny = dy * l, nz = dz * l, sn = (k & 1 ? 1 : -1) * SPLAY[k], v = 1 - Math.sqrt(1 - sn * sn);
        for (let i = o; i < o + 6; i += 3) {
          const x = LP[i] - JX[k], y = LP[i + 1] - JY[k], z = LP[i + 2] - JZ[k], on = (nx * x + ny * y + nz * z) * v;
          LP[i] += sn * (ny * z - nz * y) + nx * on - x * v;
          LP[i + 1] += sn * (nz * x - nx * z) + ny * on - y * v;
          LP[i + 2] += sn * (nx * y - ny * x) + nz * on - z * v;
        }
      }
    }
    if (k > 3) return; // (only looked at: soon())
    // the upper bone in the leg's tilted plane, seen from its parent; the two below it turn in that plane
    const ca = Math.cos(0.5 * tilt), sa = Math.sin(0.5 * tilt), ct = Math.cos(0.5 * t1), st = Math.sin(0.5 * t1);
    V[QT] = sa * ct;
    V[QT + 1] = -sa * st;
    V[QT + 2] = ca * st;
    V[QT + 3] = ca * ct;
    if (SPLAY[k] > 0) {
      const n = Math.sqrt(0.5 + 0.5 * Math.sqrt(1 - SPLAY[k] * SPLAY[k])), h = ((k & 1 ? 0.5 : -0.5) * SPLAY[k]) / (n * Math.sqrt(dx * dx + dy * dy + dz * dz));
      const x = h * dx, y = h * dy, z = h * dz, a0 = V[QT], a1 = V[QT + 1], a2 = V[QT + 2], a3 = V[QT + 3];
      V[QT] = n * a0 + x * a3 + y * a2 - z * a1;
      V[QT + 1] = n * a1 + y * a3 + z * a0 - x * a2;
      V[QT + 2] = n * a2 + z * a3 + x * a1 - y * a0;
      V[QT + 3] = n * a3 - x * a0 - y * a1 - z * a2;
    }
    mulConj(V, k < 2 ? QC : QP, V, QT, Q.q, upper[k] * 4);
    let o = lower[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * (t2 - t1));
    Q.q[o + 3] = Math.cos(0.5 * (t2 - t1));
    o = paw[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * (th - t2));
    Q.q[o + 3] = Math.cos(0.5 * (th - t2));
  }

  // Paw k turns over its toes as its heel comes up: moves its pad to where the turn it was last solved with has it. A lifted paw keeps what it had
  // of that for a while, and one about to land has it by then.
  function tread(k) {
    const o = k * 2;
    overToes(k);
    TIPS[k] = rolled[2];
    if (!down[k]) {
      const tips = rolled[1], clear = T.swing.clear * Math.sin(Math.PI * Math.min(W[k], 1));
      rollFade(W, k, part);
      rolled[0] = LET[o] * part[0] + rolled[0] * part[1];
      rolled[1] = LET[o + 1] * part[0] + rolled[1] * part[1];
      // (but its toes hang under it by as much as they would hold it up standing: it is carried high enough that they do not drag)
      const lack = LEAST[k] + tips - (PY[k] - TREAD[o + 1] + rolled[1]);
      rolled[1] += 0.5 * (lack + Math.sqrt(lack * lack + clear * clear));
    }
    overHeel(k);
    PX[k] += rolled[0] - TREAD[o];
    PY[k] += rolled[1] - TREAD[o + 1];
    TREAD[o] = rolled[0];
    TREAD[o + 1] = rolled[1];
  }

  // The toes of paw k, once its leg is solved.
  function curl(k) {
    // flat on the ground while the paw rolls over them; carried they curl, and hang level again well before they land
    const w = W[k] > 1 ? 1 : W[k], lie = AP[k] - PA[k] - TIPS[k] + STUB[k];
    const shut = Math.min(w / 0.15, 1), open = Math.min(Math.max((w - T.toes.level[0]) / (T.toes.level[1] - T.toes.level[0]), 0), 1), out = open * open * (3 - 2 * open);
    const want = down[k] ? lie : lie * out - T.toes.curl * shut * shut * (3 - 2 * shut) * (1 - out);
    const low = k > 1 ? LIMITS.toes[0] + (T.toes.sit - LIMITS.toes[0]) * mem[SITS] : LIMITS.toes[0];
    let to = TOE[k] + (Math.min(Math.max(want, low), LIMITS.toes[1]) - TOE[k]) * (fresh ? 1 : 1 - Math.exp(-(down[k] ? mem[DT] / T.toes.down : aloft(k) / T.toes.ease)));
    if (!down[k]) {
      // and they hang no further down than the ground under them leaves room for: end on, a toe is longer than it is thick
      const t = (k >> 1) * 3, heel = AP[k] - PA[k], thick = toeAt[t + 1], high = LP[k * 9 + 7] - LEAST[k] + thick * Math.cos(heel) - toeAt[t] * Math.sin(heel);
      const room = Math.max((high * high - thick * thick) / (T.toes.end * T.toes.end - thick * thick), 0), hang = room < 1 ? Math.asin(Math.sqrt(room)) : 0.5 * Math.PI + 2 * (room - 1);
      const least = Math.min(heel - Math.max(hang, TIPS[k]), LIMITS.toes[1]);
      if (to < least) to = Math.min(to + (least - to) * (1 - Math.exp(-mem[DT] / T.toes.bent)), TOE[k] + T.toes.fast * mem[DT]);
    }
    TOE[k] = to;
    const tt = TOE[k];
    const o = toes[k] * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(0.5 * tt);
    Q.q[o + 3] = Math.cos(0.5 * tt);
  }

  // Her head, ears, tail, tongue and jaw run on to the end of the frame, each a mass on a damped spring thrown about by what it hangs from, in
  // the same steps as her body, so they swing alike at any frame rate. neck: where the foot of her neck is, in V at V0.
  function swings() {
    const dt = mem[DT], h = body.tune.step, on = mem[RAN] > 0;
    const track = body.track;
    // the foot of her neck and her hips over the ground of the world at the end of this frame, and how far that is from where her body alone has them, then and a frame ago
    const nowN = V[V0 + 1] + mem[OY], nowH = mem[HIP_Y] + mem[OY], nowZ = V[V0 + 2];
    if (fresh) {
      mem[OFF_N] = mem[AT_N] = nowN;
      mem[OFF_H] = mem[AT_H] = nowH;
      mem[OFF_Z] = mem[AT_Z] = nowZ;
      mem[GO_N] = mem[GO_H] = mem[GO_Z] = 0;
      mem[V_LAST] = mem[SPEED];
    }
    const n0 = mem[OFF_N] - (on ? mem[Z_LAST] : 0), n1 = nowN - (on ? io[IO.Z] : 0), h0 = mem[OFF_H] - (on ? mem[Z_LAST + 1] : 0), h1 = nowH - (on ? io[IO.Z + 1] : 0), z0 = mem[OFF_Z];
    const n = Math.floor((mem[LEFT] + dt) / h + 1e-6);
    if (n > 0 && dt > 0) {
      blow[BY_RUN] = Math.min(Math.max((mem[SPEED] - mem[V_LAST]) / dt, -T.push), T.push);
      for (let i = 0; i < n; i++) {
        const f = Math.min(((i + 1) * h - mem[LEFT]) / dt, 1);
        const yN = n0 + (n1 - n0) * f + (on ? track[2 * i] : 0), yH = h0 + (h1 - h0) * f + (on ? track[2 * i + 1] : 0), z = z0 + (nowZ - z0) * f;
        const vN = (yN - mem[AT_N]) / h, vH = (yH - mem[AT_H]) / h, vZ = (z - mem[AT_Z]) / h;
        const aN = Math.min(Math.max((vN - mem[GO_N]) / h, -T.push), T.push), aZ = Math.min(Math.max((vZ - mem[GO_Z]) / h, -T.push), T.push);
        blow[BY_HIPS] = Math.min(Math.max((vH - mem[GO_H]) / h, -T.push), T.push);
        mem[AT_N] = yN;
        mem[AT_H] = yH;
        mem[AT_Z] = z;
        mem[GO_N] = vN;
        mem[GO_H] = vH;
        mem[GO_Z] = vZ;
        for (let s = 0; s < SPRINGS; s++) {
          SO[s] = SN[s];
          const p = SP[s], w = SK[s];
          let a = 0;
          if (s === HEAD_UP) a = -aN;
          else if (s === HEAD_SIDE) a = -aZ;
          else {
            const o = s * BLOWS;
            a = SB[o] * blow[0] + SB[o + 1] * blow[1] + SB[o + 2] * blow[2] + SB[o + 3] * blow[3];
          }
          let goal = SG[s];
          if (p >= 0) {
            goal += SC[s] * SN[p];
            a -= SW[s] * SA[p];
          }
          const v = (SV[s] + h * (a + w * w * (goal - SN[s]))) / (1 + 2 * SZ[s] * w * h);
          SA[s] = (v - SV[s]) / h;
          SV[s] = v;
          SN[s] += h * v;
          // her head's own way up and down is what her ears, tongue and jaw feel
          if (s === HEAD_UP) blow[BY_HEAD] = aN + SA[s];
          else if (s === HEAD_YAW) blow[BY_TURN] = SA[s];
        }
        // an ear lies against her head and goes no further in, and thrown back it stops against her neck
        for (let e = 0; e < 2; e++) {
          const s = EAR + e * 3 + OUT, b = EAR + e * 3 + BACK;
          if (SN[b] > T.ear.stop) {
            SN[b] = T.ear.stop;
            if (SV[b] > 0) SV[b] = 0;
          }
          if (SN[s] >= 0) continue;
          SN[s] = 0;
          if (SV[s] < 0) SV[s] = 0;
        }
      }
    }
    mem[LEFT] = Math.min(Math.max(mem[LEFT] + dt - n * h, 0), h);
    const f = mem[LEFT] / h;
    for (let s = 0; s < SPRINGS; s++) SX[s] = SO[s] + (SN[s] - SO[s]) * f;
    mem[OFF_N] = nowN;
    mem[OFF_H] = nowH;
    mem[OFF_Z] = nowZ;
    mem[Z_LAST] = io[IO.Z];
    mem[Z_LAST + 1] = io[IO.Z + 1];
    if (dt > 0) mem[V_LAST] = mem[SPEED];
  }

  // Where her head is to face, by the way to the point she looks at (rad to her left and up): her eyes are there first, and it comes after them only when
  // they do not reach.
  function face() {
    const h = mem[DT], H = T.head, yaw = mem[TO_Y], pitch = mem[TO_P], ease = mem[EASE], most = mem[MOST], high = mem[HIGH];
    if (fresh) {
      mem[FACE_Y] = yaw;
      mem[FACE_P] = pitch;
    }
    const ey = yaw - mem[FACE_Y], ep = pitch - mem[FACE_P];
    const a = ey / (H.eyes[0] * ease), b = ep / (H.eyes[1] * ease), out = Math.sqrt(a * a + b * b);
    const dy = yaw - mem[WAS_Y], dp = pitch - mem[WAS_P], still = dy * dy + dp * dp < (H.moving[0] + H.moving[1] * wt[WALK] + H.moving[2] * (wt[TROT] + wt[GALLOP])) * h * h;
    mem[WAS_Y] = yaw;
    mem[WAS_P] = pitch;
    if (!(h > 0)) return;
    if (mem[TURNING] > 0) {
      if (out > H.leave) {
        mem[FACE_Y] = yaw - (ey * H.leave) / out;
        mem[FACE_P] = pitch - (ep * H.leave) / out;
      }
      const ly = Math.min(Math.max(mem[FACE_Y], -most), most) - SX[HEAD_YAW], lp = SG[HEAD_PITCH] - SX[HEAD_PITCH]; // (she carries her nose under that way)
      mem[THERE] = still && ly * ly + lp * lp < 0.02 ? mem[THERE] + h : 0;
      if (mem[THERE] > 0.2) mem[TURNING] = mem[LATE] = mem[STRAIN] = 0;
      return;
    }
    mem[LATE] = out > 1 ? mem[LATE] + h : Math.max(mem[LATE] - h, 0);
    if (mem[LATE] > H.late[0] + (H.late[1] - H.late[0]) * Math.min(Math.max(out - 1, 0), 1)) {
      mem[TURNING] = 1;
      mem[THERE] = 0;
      return;
    }
    // (a small move stays with her eyes for good; what is left from a turn of her head it makes up)
    if (out > H.ease[mem[THERE] > 0 ? 1 : 0] || (mem[STRAIN] > H.rest[0] && out > H.ease[2])) mem[STRAIN] += h;
    else mem[STRAIN] = mem[THERE] = 0;
    if (mem[STRAIN] <= H.rest[0]) return;
    const by = 1 - Math.exp(-h / H.rest[1]);
    mem[FACE_Y] += ey * by;
    mem[FACE_P] += ep * by;
  }

  // Neck and head: the head looks at the follower's point within limits and keeps its own level while the body rocks under it.
  function head() {
    const st = ST;
    const run = wt[TROT] + wt[GALLOP];
    const sits = mem[SITS];
    // the neck's foot and, roughly, the head
    rotate(V, QC, oN, 0, V, V0);
    for (let c = 0; c < 3; c++) V[V0 + c] += V[V1 + c];
    const nx = V[V0], ny = V[V0 + 1], nz = V[V0 + 2];
    const dx = st.look[0] - mem[OX], dz = st.look[2] - mem[OZ];
    if (fresh) {
      mem[EYE_X] = T.head.eye[0];
      mem[EYE_Y] = T.head.eye[1];
      mem[EYE_Z] = 0;
    }
    // (seen from where her eyes were a frame ago: with her neck up they are higher, and close by that is a good part of the way to what she looks at)
    const lx = dx * mem[CH] - dz * mem[SH] - (nx + mem[EYE_X]);
    const ly = st.look[1] - mem[OY] - (ny + mem[EYE_Y]);
    const lz = dx * mem[SH] + dz * mem[CH] - (nz + mem[EYE_Z]);
    const far = Math.sqrt(lx * lx + lz * lz);
    const most = T.head.yaw[0] + (T.head.yaw[1] - T.head.yaw[0]) * (1 - run);
    const high = T.head.pitch[1] + (T.head.pitch[2] - T.head.pitch[1]) * Math.max(sits, wt[STAND] * 0.6);
    let yaw = 0, pitch = 0;
    if (far - far === 0 && ly - ly === 0 && far > 0.05) {
      yaw = Math.atan2(-lz, lx);
      if (yaw * mem[FACE_Y] < 0 && Math.abs(yaw) > Math.PI - T.head.over) yaw += yaw < 0 ? TAU : -TAU;
      pitch = Math.atan2(ly, far);
    }
    // somebody too far round for her head and her eyes: a look over her shoulder, then ahead again with an ear on him
    const A = T.head.away;
    if (Math.abs(yaw) > most + A.from[mem[AWAY] === 0 ? 0 : 1]) {
      if (mem[AWAY] === 0 || mem[CLOCK] >= mem[AWAY_AT] || (mem[AWAY] > 0 && yaw * mem[OVER] < 0)) {
        mem[AWAY] = mem[AWAY] > 0 ? -1 : 1;
        const s = mem[AWAY] > 0 ? A.look : A.ahead;
        mem[AWAY_AT] = mem[CLOCK] + s[0] + (s[1] - s[0]) * own();
        mem[OVER] = yaw < 0 ? -1 : 1;
      }
    } else mem[AWAY] = 0;
    // (that is a new point for her eyes as well, and they go to it first)
    if (mem[AWAY] < 0) {
      yaw = mem[OVER] * A.aside;
      pitch = 0;
      const x = nx + T.head.eye[0] + AHEAD_OF * Math.cos(yaw), z = nz - AHEAD_OF * Math.sin(yaw);
      sight.look[0] = mem[OX] + x * mem[CH] + z * mem[SH];
      sight.look[1] = mem[OY] + ny + T.head.eye[1];
      sight.look[2] = mem[OZ] - x * mem[SH] + z * mem[CH];
      sight.lookAt = 'ahead';
    } else {
      for (let c = 0; c < 3; c++) sight.look[c] = st.look[c];
      sight.lookAt = st.lookAt;
    }
    const camera = sight.lookAt === 'camera';
    mem[TO_Y] = yaw;
    mem[TO_P] = pitch;
    mem[EASE] = 1 - (1 - T.head.busy) * run;
    mem[MOST] = most;
    mem[HIGH] = high;
    face();
    // now and then she cocks her head at whoever looks at her
    if (!camera || run > 0.5) mem[COCK] = 0;
    else if (mem[CLOCK] >= mem[COCK_AT]) {
      mem[COCK] = 1 - mem[COCK];
      if (mem[COCK] > 0) tiltSide = (own() < 0.5 ? -1 : 1) * (T.head.cock[4] + (T.head.cock[5] - T.head.cock[4]) * own());
      const c = mem[COCK] > 0 ? 2 : 0;
      mem[COCK_AT] = mem[CLOCK] + T.head.cock[c] + (T.head.cock[c + 1] - T.head.cock[c]) * own();
    }
    // her head has a life of its own: it wanders about what she looks at, never with the stride
    const va = T.vary.amount * (1 + T.rest.look * wt[STAND]), hv = T.head.drift; // at rest she has more time to look about
    const calm = va * (camera || sight.lookAt === 'rider' ? 1 - (1 - T.head.calm) * wt[STAND] : 1);
    const near = most - T.head.live[0], past = most + T.head.live[1], step = T.head.turn * mem[DT];
    const to = Math.min(Math.max(mem[FACE_Y], -near), near) + calm * (hv[0] * wave[N_HEAD_Y] + hv[1] * (1 - wt[STAND]) * wave[N_HEAD_Y2]);
    mem[YAW_TO] = fresh ? to : mem[YAW_TO] + Math.min(Math.max(to - mem[YAW_TO], -step), step);
    SG[HEAD_YAW] = Math.min(Math.max(mem[YAW_TO], -past), past);
    // her nose lies under the line of her sight and at a run stays low whatever she looks at: her eyes make up for that, and her head for what they do not reach
    const C = T.head.carry, steep = Math.min(Math.max((mem[FACE_P] - C.steep[0]) / (C.steep[1] - C.steep[0]), 0), 1);
    let sunk = 0, held = mem[SLOPE];
    for (let g = 0; g < 4; g++) {
      sunk += wt[g] * C.low[g];
      held += wt[g] * C.held[g];
    }
    sunk *= (1 - (1 - C.steep[2]) * steep) * (1 - C.pants * wt[STAND] * Math.min(SX[JAW], 1));
    const nose = Math.max(Math.min(mem[FACE_P] - sunk, held), pitch - C.reach);
    SG[HEAD_PITCH] = Math.min(Math.max(nose + calm * hv[2] * wave[N_HEAD_P] + T.head.grin * mem[GRIN], T.head.pitch[0]), high) - T.head.dip * Math.abs(SV[HEAD_YAW]);
    SG[HEAD_TILT] = T.head.tilt * tiltSide * mem[COCK] + calm * hv[3] * wave[N_HEAD_T];
    SK[HEAD_YAW] = SK[HEAD_PITCH] = SK[HEAD_TILT] = camera ? T.head.rate[1] : T.head.rate[0];
    goals();
    swings();
    // a shake rolls her head one way and the other, quicker than any spring of hers
    const shake = T.head.shake[0] * mem[SHAKE] * Math.sin(TAU * T.head.shake[1] * mem[SHAKE_T]);
    const swing = T.head.shake[2] * mem[SHAKE] * Math.cos(TAU * T.head.shake[1] * mem[SHAKE_T]);
    // in a leap the head follows the body's dive part of the way
    const dive = mem[AIR_PITCH] * mem[AIR] * T.head.air;
    const hp = SX[HEAD_PITCH] + dive;
    // the neck: its carriage for the gait, part of the head's turn, and what it gives so that the head lags the bounce and the sway of her chest
    const up = T.head.ride[4], rise = SX[HEAD_UP] / (1 + Math.abs(SX[HEAD_UP]) / up), aside = SX[HEAD_SIDE] / (1 + Math.abs(SX[HEAD_SIDE]) / up);
    let carry = wt[STAND] * T.neck[STAND] + wt[WALK] * T.neck[WALK] + wt[TROT] * T.neck[TROT] + wt[GALLOP] * T.neck[GALLOP];
    carry += T.head.neck * hp + T.head.rise[1] * Math.max(hp - T.head.rise[0], 0) + dive + rise / NECK;
    // the neck's carriage wanders, stretches down in a dash, and nods with her breath at rest
    carry += calm * hv[4] * wave[N_NECK] - T.dash.neck * mem[DASH] + T.rest.breath * wt[STAND] * Math.sin(mem[PANT]);
    const np = Math.min(Math.max(carry, mem[PITCH_C] + LIMITS.neckPitch[0] * 0.7), mem[PITCH_C] + LIMITS.neckPitch[1] * 0.7);
    E[0] = T.head.share * SX[HEAD_YAW] + 0.5 * mem[CURL] - aside / NECK;
    E[1] = np;
    E[2] = 0.3 * (SX[HEAD_TILT] + shake);
    turns(E, V, QN);
    mulConj(V, QC, V, QN, Q.q, ix.neck * 4);
    E[0] = SX[HEAD_YAW] + 0.5 * mem[CURL] + swing;
    // (at a gallop a little of the neck's nod gets through to it, and her eyes make up for that)
    mem[NOD] += (rise / NECK - mem[NOD]) * (fresh ? 1 : 1 - Math.exp(-mem[DT] / T.head.nod[1]));
    E[1] = Math.min(Math.max(hp + T.head.nod[0] * wt[GALLOP] * mem[NOD], np - 0.6), np + T.head.rise[2]);
    E[2] = SX[HEAD_TILT] + shake;
    turns(E, V, QH);
    mulConj(V, QN, V, QH, Q.q, ix.head * 4);
    // the point between the eyes, for the springs and for whoever frames her
    rotate(V, QN, oHead, 0, V, V0);
    const hx = nx + V[V0], hy = ny + V[V0 + 1], hz = nz + V[V0 + 2];
    rotate(V, QH, oEye, 0, V, V0);
    const ex = hx + V[V0], ez = hz + V[V0 + 2];
    mem[EYE_X] = ex - nx;
    mem[EYE_Y] = hy + V[V0 + 1] - ny;
    mem[EYE_Z] = ez - nz;
    eye[0] = mem[OX] + ex * mem[CH] + ez * mem[SH];
    eye[1] = mem[OY] + hy + V[V0 + 1];
    eye[2] = mem[OZ] - ex * mem[SH] + ez * mem[CH];
  }

  // Where ears, tail, jaw and tongue would come to rest this frame: the wind of her speed, the wag, her breath; the springs do the rest.
  function goals() {
    const h = mem[DT];
    const v = mem[SPEED] < 0 ? 0 : mem[SPEED];
    const wind = (v * v) / (v * v + T.ear.speed * T.ear.speed);
    const joy = Math.min(Math.max((mem[JOY] - 0.5) * 2, 0), 1);
    const sits = mem[SITS];
    const run = wt[WALK] + wt[TROT] + wt[GALLOP], fast = wt[TROT] + wt[GALLOP];
    const hp = SX[HEAD_PITCH] + mem[AIR_PITCH] * mem[AIR] * T.head.air;
    const va = T.vary.amount, flop = 1 + T.trot.flop * wt[TROT];
    SK[HEAD_UP] = T.head.ride[0] + T.head.ride[5] * wt[TROT];
    // ---- ears: they hang plumb whatever the head does, stream back with speed, and fly at each bound
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      const lop = (e ? 1.06 : 0.95) * (1 + va * T.ear.gust * wave[N_EAR + e]); // the two are never quite alike, and the wind on each comes and goes
      SG[i + BACK] = hp + T.ear.wind[0] * wind * lop + T.dash.ears * mem[DASH] + T.leap.ears * mem[AIR];
      SG[i + OUT] = T.ear.wind[1] * wind * lop + T.ear.fly * mem[SHAKE] + T.leap.ears * mem[AIR];
      SG[i + TIP] = -T.ear.tip * hp;
      SK[i + BACK] = SK[i + OUT] = Math.sqrt(T.ear.spring[0] * T.ear.spring[0] + T.ear.spring[2] * T.ear.spring[2] * v * v);
      SZ[i + BACK] = SZ[i + OUT] = Math.min(T.ear.spring[1] + T.ear.spring[3] * v, 0.9);
      SB[(i + BACK) * BLOWS + BY_RUN] = T.ear.kick[0] * lop;
      SB[(i + BACK) * BLOWS + BY_HEAD] = -T.ear.kick[1] * flop * lop;
      SB[(i + OUT) * BLOWS + BY_HEAD] = -T.ear.kick[2] * flop * (2 - lop);
      SB[(i + OUT) * BLOWS + BY_TURN] = (e ? 1 : -1) * T.ear.turn;
    }
    // ---- tail: it takes a part of her hips' own pitch and turn with it
    SG[TAIL_P] = T.tail.pitch * (mem[PITCH_P] - mem[REF]) * (1 - sits);
    SB[TAIL_P * BLOWS + BY_HIPS] = T.tail.kick * flop;
    SG[TAIL_Y] = Math.min(Math.max(-0.25 * ST.turn, -0.4), 0.4) + va * T.tail.drift[1] * wave[N_TAIL_Y] + T.tail.yaw * mem[HIPS];
    // the tongue hangs out of one side of her mouth for a while, then the other
    if (va > 0 && mem[CLOCK] >= mem[TONGUE_AT]) {
      tongueSide = -tongueSide;
      mem[TONGUE_AT] = mem[CLOCK] + T.mouth.side[0] + (T.mouth.side[1] - T.mouth.side[0]) * rnd();
    }
    SG[TONGUE_S] = 0.85 * T.mouth.tongue[0] * tongueSide;
    // how warm running has made her: she pants from there on until she has cooled down
    const heat = T.mouth.heat, gallop = wt[GALLOP], to = gallop + heat[0] * wt[TROT];
    mem[WARM] += (to - mem[WARM]) * (1 - Math.exp(-h / (to > mem[WARM] ? heat[1] : heat[2])));
    if (mem[WARM] > T.mouth.pants[0]) mem[PANTS] = 1;
    else if (mem[PANTS] > 0 && mem[WARM] < T.mouth.pants[1] + (mem[SWALLOW] > 0 ? T.mouth.pants[2] : 0)) {
      // the last of it ends with a swallow, and her mouth stays shut after that
      mem[PANTS] = 0;
      if (!(mem[SWALLOW] > 0) && fast < 0.5) mem[SWALLOW] = T.mouth.swallow[2];
    }
    const hard = Math.min(mem[WARM] / T.mouth.pants[0], 1);
    // she breathes fast while she pants, slowly with her mouth shut, and at a trot and a gallop once a stride
    const calm = mem[PANTS] > 0 ? T.mouth.pant[1] * (T.mouth.pant[3] + (1 - T.mouth.pant[3]) * hard) : T.mouth.calm;
    const rate = calm * (1 + va * T.mouth.rate * wave[N_PANT]) * (1 - fast) + (ST.cadence > 0 ? ST.cadence : 0) * fast;
    // (running, each breath falls at its place in the stride, and one that has slipped comes back to it bit by bit)
    let slip = mem[PHASE] + T.mouth.breath[0] - mem[PANT] / TAU;
    slip -= Math.round(slip);
    mem[PANT] += h * TAU * (rate + slip * T.mouth.breath[1] * fast);
    if (mem[PANT] > 1e4) mem[PANT] -= TAU * Math.floor(mem[PANT] / TAU);
    // her mouth is shut, but at a gallop once it has made her warm, and at any pace while she pants; it shuts for a moment as she swallows
    let open = mem[PANTS] * (T.mouth.open[0] + (T.mouth.open[1] - T.mouth.open[0]) * run) * (1 - gallop);
    const warm = Math.min(Math.max((hard - T.mouth.cool[0]) / (T.mouth.cool[1] - T.mouth.cool[0]), 0), 1);
    open += (T.mouth.open[1] + T.mouth.gallop) * Math.max(mem[PANTS], warm * warm * (3 - 2 * warm)) * gallop;
    if (mem[SWALLOW] > 0) open *= gallop;
    const gapes = Math.min(open / 0.3, 1);
    open += gapes * (T.mouth.open[2] * joy + T.mouth.grin * mem[GRIN] + va * T.mouth.drift * wave[N_JAW]);
    SB[JAW * BLOWS + BY_HEAD] = T.mouth.kick * gapes; // a shut mouth is held shut
    SG[JAW] = Math.min(Math.max(open, 0), 1);
  }

  // Ears, tail, jaw and tongue as their springs have them.
  function loose() {
    const h = mem[DT];
    const v = mem[SPEED] < 0 ? 0 : mem[SPEED];
    const wind = (v * v) / (v * v + T.ear.speed * T.ear.speed);
    const joy = Math.min(Math.max((mem[JOY] - 0.5) * 2, 0), 1);
    const sits = mem[SITS];
    const run = wt[WALK] + wt[TROT] + wt[GALLOP];
    const va = T.vary.amount;
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      const back = Math.min(Math.max(SX[i + BACK], T.ear.most[0]), T.ear.most[1]), out = Math.min(Math.max(SX[i + OUT], 0), LIMITS.earLift);
      // out is a turn about X that differs in sign left and right; a tilted head lets them hang plumb, but never into the skull
      const side = e ? -1 : 1;
      let lift = side * out - SX[HEAD_TILT];
      if (lift * side < -0.08) lift = -0.08 * side;
      const cz = Math.cos(-0.5 * back), sz = Math.sin(-0.5 * back);
      const cx = Math.cos(0.5 * lift), sx = Math.sin(0.5 * lift);
      let o = ear1[e] * 4;
      Q.q[o] = cz * sx;
      Q.q[o + 1] = sz * sx;
      Q.q[o + 2] = sz * cx;
      Q.q[o + 3] = cz * cx;
      const tip = Math.min(Math.max(SX[i + TIP], -0.8), 0.9);
      o = ear2[e] * 4;
      Q.q[o] = 0;
      Q.q[o + 1] = 0;
      Q.q[o + 2] = Math.sin(-0.5 * tip);
      Q.q[o + 3] = Math.cos(-0.5 * tip);
    }
    // ---- tail: carried up, wagging on its own clock, a wave that runs out to the tip; on the ground and sweeping when she sits
    const rate = (T.tail.rate[0] * sits + (1 - sits) * (T.tail.rate[1] * (1 - run) + T.tail.rate[2] * run)) + T.tail.rate[3] * joy;
    mem[WAG] += h * TAU * rate * (1 + va * T.tail.burst[2] * wave[N_WAG_RATE]);
    mem[SLOW] += h * 1.3;
    if (mem[WAG] > 1e4) mem[WAG] -= TAU * Math.floor(mem[WAG] / TAU);
    // she wags in bursts, each with its own rate and width; joy brings them on
    const over = Math.min(Math.max((wave[N_WAG] - T.tail.burst[0] * run - T.tail.burst[1] * (1 - run) + 0.4 * joy) / 0.3, 0), 1);
    const burst = va > 0 ? 1 - va + va * over * over * (3 - 2 * over) : 1;
    const swing = (T.tail.wag[0] * run + (1 - run) * (T.tail.wag[1] * (1 - sits) + T.tail.wag[2] * sits)) * (0.55 + 0.6 * joy) * (0.82 + 0.18 * Math.sin(mem[SLOW])) * burst * (1 + va * T.tail.burst[3] * wave[N_WAG_W]);
    const lag = TAU * T.tail.wag[3] * 0.16;
    const fast = wt[GALLOP], calmer = run - fast, S = T.tail.swift, blown = Math.min(Math.max((v - S[0]) / (S[1] - S[0]), 0), 1), lies = blown * blown * (3 - 2 * blown);
    const base = T.tail.run[0] * calmer + T.tail.fast[0] * fast + T.tail.stand[0] * (1 - run) + T.tail.back[0] * lies + va * T.tail.drift[0] * (1 - sits) * wave[N_TAIL_P] - T.leap.tail * mem[AIR];
    E[0] = swing * Math.sin(mem[WAG]) + SX[TAIL_Y];
    E[1] = base + (sit[4] - base) * sits + SX[TAIL_P];
    E[2] = 0;
    turns(E, V, QT);
    mulConj(V, QP, V, QT, Q.q, ix.tail1 * 4);
    for (let j = 1; j < 3; j++) {
      const carry = T.tail.run[j] * calmer + T.tail.fast[j] * fast + T.tail.stand[j] * (1 - run) + T.tail.back[j] * lies;
      const at = TAIL_2 + (j - 1) * 2;
      E[0] = 0.9 * swing * Math.sin(mem[WAG] - j * lag) + SX[at + 1];
      E[1] = Math.min(Math.max(carry + (sit[4 + j] - carry) * sits + SX[at], LIMITS.tail[0]), LIMITS.tail[1]);
      E[2] = 0;
      turns(E, Q.q, (j === 1 ? ix.tail2 : ix.tail3) * 4);
    }
    // ---- jaw and tongue
    // (each breath moves the open jaw itself: it is quicker than the spring the jaw hangs on)
    const wide = Math.min(Math.max((SX[JAW] - 0.5) / 0.3, 0), 1), paced = wt[TROT] + wt[GALLOP];
    const jaw = Math.min(Math.max(SX[JAW] + wide * (T.mouth.pant[0] + (T.mouth.pant[2] - T.mouth.pant[0]) * paced) * Math.sin(mem[PANT]) * (1 + va * 0.4 * wave[N_JAW]), 0), 1);
    let o = ix.jaw * 4;
    Q.q[o] = 0;
    Q.q[o + 1] = 0;
    Q.q[o + 2] = Math.sin(-0.5 * dims.jawOpen * jaw);
    Q.q[o + 3] = Math.cos(-0.5 * dims.jawOpen * jaw);
    // the tongue comes out as the mouth opens and slides in a little at each breath
    Q.tongue[0] = (0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max((jaw - 0.08) / (T.mouth.out - 0.08), 0), 1))) * (1 - T.mouth.blade[3] * (0.5 + 0.5 * Math.sin(mem[PANT] + 1)));
    // no further to a side than her lower teeth let it lie
    E[0] = Math.min(Math.max(SX[TONGUE_S], -T.mouth.tongue[0]), T.mouth.tongue[0]);
    E[1] = SX[TONGUE_P] / (1 + Math.abs(SX[TONGUE_P]) / T.mouth.tongue[4]);
    E[2] = 0.6 * E[0];
    turns(E, Q.q, ix.tongue * 4);
    // its blade lies straight on the lower teeth until it is out past them, then hangs over the lip, to the side the tongue lies on;
    // it swings with her bounds and with her breath
    // the blade hangs while the tongue is out; drawn in for a swallow it sinks behind the lower lip before it straightens, so it never
    // pokes out stiffly and never flaps with a breath
    const hung = Math.min(Math.max((Q.tongue[0] - T.mouth.hang[0]) / (T.mouth.hang[1] - T.mouth.hang[0]), 0), 1);
    const hang = hung * hung * (3 - 2 * hung);
    E[0] *= T.mouth.blade[2] * hang;
    E[1] = BLADE_UP * (1 - hang) + hang * (0.45 * T.mouth.blade[1] * SX[TONGUE_P]) / (0.45 + Math.abs(T.mouth.blade[1] * SX[TONGUE_P])) + hang * T.mouth.blade[0] * Math.sin(mem[PANT] + 0.5);
    E[2] = 0.5 * E[0];
    turns(E, Q.q, ix.tongue2 * 4);
    // ---- her face: she blinks by her own clock, whether or not the figure has lids to show it
    if (mem[BLINK] > 0) mem[BLINK] -= h;
    if (mem[CLOCK] >= mem[BLINK_AT]) {
      mem[BLINK] = T.face.blink[2];
      mem[BLINK_AT] = mem[CLOCK] + T.face.blink[0] + (T.face.blink[1] - T.face.blink[0]) * rnd();
    }
    const up = ST.lookAt === 'rider' || ST.lookAt === 'camera' ? T.face.brow[0] * wt[STAND] : 0;
    mem[BROW] += (up - mem[BROW]) * (h > 0 ? 1 - Math.exp(-h / T.face.brow[1]) : 0);
    const f = Q.face;
    if (f) {
      // blink, squint, brow, grin, wince, each 0 to 1
      f[0] = Math.max(mem[BLINK] > 0 ? Math.sin(Math.PI * (1 - mem[BLINK] / T.face.blink[2])) : 0, mem[SHAKE]);
      f[1] = Math.min(T.face.squint[0] * wind + T.face.squint[1] * mem[GRIN] + T.face.squint[2] * joy, 1);
      f[2] = mem[BROW];
      f[3] = Math.min(mem[GRIN] + T.face.grin * joy, 1);
      f[4] = mem[SHAKE];
    }
  }

  // Her idle moments at rest, from her own clock and the seed: she swallows now and then, and taps her front paws while she waits sitting.
  function whims(resting) {
    const h = mem[DT];
    if (mem[SWALLOW] > 0) mem[SWALLOW] -= h;
    if (mem[TAP_T] > 0) mem[TAP_T] -= h;
    if (!resting) {
      // (what was still to come waits for the next time she rests)
      mem[SWALLOW_AT] -= mem[IDLE];
      mem[TWITCH_AT] -= mem[IDLE];
      mem[TAP_AT] -= mem[IDLE];
      mem[IDLE] = 0;
      mem[TAPS] = 0;
      return;
    }
    mem[IDLE] += h;
    if (mem[IDLE] >= mem[SWALLOW_AT]) {
      mem[SWALLOW] = T.mouth.swallow[2] + T.mouth.swallow[3] * own() * Math.max(1 - mem[WARM], 0);
      const every = mem[PANTS] > 0 ? T.mouth.swallow : T.mouth.gulp;
      mem[SWALLOW_AT] = mem[IDLE] + every[0] + (every[1] - every[0]) * rnd();
      if (every === T.mouth.gulp) SV[HEAD_PITCH] -= every[2] * Math.E * SK[HEAD_PITCH];
    }
    if (mem[PANTS] > 0 && mem[SWALLOW_AT] > mem[IDLE] + T.mouth.swallow[1]) mem[SWALLOW_AT] = mem[IDLE] + T.mouth.swallow[0] + (T.mouth.swallow[1] - T.mouth.swallow[0]) * own();
    // an ear flicks
    if (mem[IDLE] >= mem[TWITCH_AT]) {
      const i = EAR + (own() < 0.5 ? 0 : 3);
      SV[i + BACK] += T.ear.twitch[2];
      SV[i + TIP] -= T.ear.twitch[2];
      mem[TWITCH_AT] = mem[IDLE] + T.ear.twitch[0] - T.ear.twitch[1] * Math.log(1 - 0.99 * own());
    }
    if (mem[IDLE] >= mem[TAP_AT] && mem[SITS] > 0.98) {
      mem[TAPS] = T.joy.taps[2] + (own() < 0.5 ? 1 : 0);
      mem[TAP_AT] = mem[IDLE] + T.joy.taps[0] + (T.joy.taps[1] - T.joy.taps[0]) * own();
    }
  }

  // dt: s of the sim this frame, the same the follower was given (0 while paused holds the pose). state: the follower's. pose: createPose(skeleton), written in place.
  function update(dt, state, pose) {
    const x = +state.x, y = +state.y, z = +state.z, hd = +state.heading;
    // a state that is not finite leaves the pose as it was
    if (!(x - x === 0 && y - y === 0 && z - z === 0 && hd - hd === 0)) return pose;
    const h = dt > 0 ? (dt < LONGEST ? dt : LONGEST) : 0;
    if (state.placed !== placed) fresh = true;
    // a frame of no time in the same place leaves her as she is
    if (!(h > 0) && !fresh && Q === pose && x === mem[OX] && y === mem[OY] && z === mem[OZ] && hd === mem[WAS_H]) return pose;
    Q = pose;
    ST = state;
    placed = state.placed;
    mem[DT] = h;
    mem[OX] = x;
    mem[OY] = y;
    mem[OZ] = z;
    mem[CH] = Math.cos(hd);
    mem[SH] = Math.sin(hd);
    mem[S_AT] = state.s;
    mem[D_AT] = state.d;
    mem[GROUND] = state.ground;
    mem[BANK] = state.bank;
    if (h > 0) mem[BRAKE] = fresh ? 0 : Math.max(mem[BRAKE] + (Math.max((mem[SPEED] - state.speed) / h, 0) - mem[BRAKE]) * (1 - Math.exp(-h / T.swing.aim)), 0);
    mem[SPEED] = state.speed;
    mem[JOY] = state.excitement;
    mem[LAMBDA] = state.stride > 0.05 ? state.stride : 0.05;
    if (h > 0) {
      const strides = dt * state.cadence, dx = x - mem[WAS_X], dz = z - mem[WAS_Z], ease = 1 - Math.exp(-h / T.swing.aim);
      const on = !fresh && strides > 0.002 ? 1 / strides : 0;
      let turned = hd - mem[WAS_H];
      turned -= TAU * Math.round(turned / TAU);
      mem[ASKEW] += ((dx * mem[SH] + dz * mem[CH]) * on - mem[ASKEW]) * ease;
      mem[SPIN] += (turned * on - mem[SPIN]) * ease;
    }
    mem[WAS_X] = x;
    mem[WAS_Z] = z;
    mem[WAS_H] = hd;
    // how she is turned against the trail, for the ground under each paw
    let yaw = 0;
    mem[ARC] = 1;
    mem[TURNS] = 0;
    if (psiT) {
      const u = Math.min(Math.max((state.s - S0) / DS, 0), LAST);
      const i = Math.floor(u);
      yaw = hd - (psiT[i] + (psiT[i + 1] - psiT[i]) * (u - i));
      yaw -= TAU * Math.round(yaw / TAU);
      mem[TURNS] = kappaT[i] + (kappaT[i + 1] - kappaT[i]) * (u - i);
      mem[ARC] = Math.max(0.5, 1 + mem[TURNS] * state.d);
    }
    mem[CY] = Math.cos(yaw);
    mem[SY] = Math.sin(yaw);
    const leap = state.leap.on;
    const name = state.mode;
    const gait = name === 'gallop' || name === 'leap' ? GALLOP : name === 'trot' ? TROT : name === 'walk' ? WALK : STAND;
    const sitting = name === 'sit';

    // ---- the stride: how far the phase ran this frame, by the shortest way round and the whole strides a long frame hides
    mem[PHASE] = state.phase;
    let dphi = state.phase - mem[PHASE_LAST];
    dphi -= Math.round(dphi);
    if (!leap) dphi += Math.round(state.cadence * h * (state.speed < 0 ? -1 : 1) - dphi);
    mem[PHASE_LAST] = state.phase;
    mem[DPHI] = dphi > 0 ? dphi : 0;
    clocked = gait !== STAND && dphi >= 0 && state.speed >= 0;
    // her own two clocks for all that varies: strides run and seconds gone
    mem[COUNT] += mem[DPHI];
    mem[CLOCK] += h;
    waves();
    const va = T.vary.amount;
    const reseed = fresh || dphi > 0.45 || dphi < -0.45;

    // ---- the gaits she is in, the sit, the air
    const f = fresh ? 1 : 1 - Math.exp(-h / T.blend);
    for (let i = 0; i < 4; i++) wt[i] += ((i === gait ? 1 : 0) - wt[i]) * f;
    mem[BY_BEAT] += ((clocked ? 1 : 0) - mem[BY_BEAT]) * f;
    const sat = mem[SIT];
    const toSit = sitting ? 1 / T.sit.down : -1 / T.sit.up, runs = Math.exp(-h / T.sit.turn);
    const went = sat + toSit * h + (mem[SIT_V] - toSit) * T.sit.turn * (1 - runs);
    mem[SIT] = fresh ? (sitting ? 1 : 0) : Math.min(Math.max(went, 0), 1);
    mem[SIT_V] = fresh || went <= 0 || went >= 1 ? 0 : toSit + (mem[SIT_V] - toSit) * runs;
    mem[SITS] = mem[SIT] * mem[SIT] * (3 - 2 * mem[SIT]);
    const sits = mem[SITS];
    mem[AIR] = fresh ? (leap ? 1 : 0) : mem[AIR] + ((leap ? 1 : 0) - mem[AIR]) * (1 - Math.exp(-h / T.leap.turn[leap ? 0 : 1]));
    if (leap) {
      const jump = state.leap;
      const vy = (0.5 * G * jump.time * jump.time - jump.drop) / Math.max(jump.time, 0.05) - G * jump.t;
      mem[AIR_PITCH] = Math.min(Math.max(T.leap.pitch * Math.atan2(vy, Math.max(Math.abs(state.speed), 1)), -T.leap.most), T.leap.most);
    }
    if (!leap) mem[SLOPE] = state.slope;
    mem[REF] = mem[SLOPE] + (mem[AIR_PITCH] - mem[SLOPE]) * mem[AIR];

    // ---- the beat of each paw: the gait's own, eased when the gait changes; the gallop's lead goes to the inside of a turn
    const inside = state.turn > 0 ? 1 : -1;
    const bend = Math.abs(state.turn) > T.gallop.lead[0];
    if (bend) mem[LEAD] += (inside - mem[LEAD]) * (1 - Math.exp(-h / T.gallop.lead[1]));
    if (gait === GALLOP && clocked && !leap) {
      // on a bend that has lasted the fore lead is the inside paw; on the straight she changes it on a whim every few strides
      let want = mem[LEAD_F];
      if (bend) {
        if (mem[LEAD] * inside > 0) want = inside;
      } else if (va > 0 && mem[COUNT] >= mem[LEAD_AT]) want = -want;
      // a pair changes while both its paws are early in their swing, so neither has to hurry or wait on the ground
      if (want !== mem[LEAD_F] && early(0)) {
        mem[LEAD_F] = want;
        mem[LEAD_AT] = mem[COUNT] + T.gallop.swap[0] + (T.gallop.swap[1] - T.gallop.swap[0]) * rnd();
        mem[H_AT] = mem[COUNT] + (va > 0 ? T.gallop.swap[2] + (T.gallop.swap[3] - T.gallop.swap[2]) * rnd() : 0);
      }
      // the hind lead follows a stride or two on: for that long her gallop is transverse, then rotary again
      if (mem[LEAD_H] !== mem[LEAD_F] && mem[COUNT] >= mem[H_AT] && early(1)) mem[LEAD_H] = mem[LEAD_F];
    }
    {
      // the beats of a gallop and of a trot at her speed
      const B = T.gallop.beat, u = Math.min(Math.max((mem[SPEED] - B[0][0]) / (B[2][0] - B[0][0]), 0), 1) * 2, i = u > 1 ? 1 : 0;
      const A = T.trot.after, a = Math.min(Math.max((mem[SPEED] - A[0]) / (A[1] - A[0]), 0), 1);
      EVEN[0] = B[i][1] + (B[i + 1][1] - B[i][1]) * (u - i);
      EVEN[1] = B[i][2] + (B[i + 1][2] - B[i][2]) * (u - i);
      EVEN[3] = B[i][3] + (B[i + 1][3] - B[i][3]) * (u - i);
      mem[AFTER] = A[2] + (A[3] - A[2]) * a;
    }
    for (let k = 0; k < 4; k++) {
      // the gallop mirrored for the other lead: the left and right paws of a pair change beats
      let goal = gait === GALLOP ? EVEN[mem[k < 2 ? LEAD_F : LEAD_H] < 0 ? k ^ 1 : k] : T.beat[gait === STAND ? WALK : gait][k] + (gait === TROT && k > 1 ? mem[AFTER] : 0);
      // no paw keeps perfect time
      if (gait !== STAND) goal += va * T.vary.beat * wave[N_BEAT + k];
      if (fresh) beat[k] = goal;
      GAP[k] = goal - beat[k];
      GAP[k] -= Math.round(GAP[k]);
    }
    // (at a walk and a trot the two paws of a pair come to their new beats the same way round: one going on and one coming back they would meet half way and land together)
    if (gait === WALK || gait === TROT) for (let a = 0; a < 4; a += 2) {
      if (Math.abs(GAP[a] - GAP[a + 1]) <= 0.5) continue;
      const k = Math.abs(GAP[a]) > Math.abs(GAP[a + 1]) ? a : a + 1;
      GAP[k] -= GAP[k] < 0 ? -1 : 1;
    }
    for (let k = 0; k < 4; k++) {
      // (a paw on the ground may lift as much sooner as shift has it, one in the air come down no sooner than it can swing, and both wait no longer than that)
      const sooner = down[k] ? (T.shift[0] + (T.shift[1] - T.shift[0]) * wt[GALLOP]) * h : (T.swing.pace[1] - 1) * mem[DPHI];
      if (!fresh) beat[k] += Math.min(Math.max(GAP[k], -sooner), (1 - T.swing.pace[0]) * mem[DPHI]);
      psi[k] = state.phase - beat[k];
      psi[k] -= Math.floor(psi[k]);
    }
    KLO[0] = Math.max(T.joint.elbow[0], T.joint.open[0] + T.joint.bent[0] * wt[GALLOP]);
    KHI[1] = Math.min(T.joint.stifle[1], T.joint.open[1] - T.joint.bent[1] * wt[GALLOP]);
    mem[TRAIL] = wt[0] * T.swing.trail[0] + wt[1] * T.swing.trail[1] + wt[2] * T.swing.trail[2] + wt[3] * T.swing.trail[3];
    mem[COME] = wt[0] * T.swing.reach[0] + wt[1] * T.swing.reach[1] + wt[2] * T.swing.reach[2] + wt[3] * T.swing.reach[3];
    mem[RUSH] = wt[3] * Math.min(Math.max((Math.abs(state.speed) - T.gallop.rush[0]) / (T.gallop.rush[1] - T.gallop.rush[0]), 0), 1);
    const D = T.trot.duty, slow = Math.min(Math.max((D[1] - Math.abs(state.speed)) / (D[1] - D[0]), 0), 1);
    const H = T.trot.quick, fast = Math.min(Math.max((Math.abs(state.speed) - H[0]) / (H[1] - H[0]), 0), 1);
    MIX[0] = wt[0] + wt[1];
    MIX[1] = wt[2] * (1 - fast);
    MIX[2] = wt[3];
    MIX[3] = wt[2] * fast;
    mem[GLIDES] = MIX[0] * GLIDE[0] + MIX[1] * GLIDE[1] + MIX[2] * GLIDE[2] + MIX[3] * GLIDE[3];
    for (let g = 0; g < 2; g++) {
      const speed = Math.abs(state.speed);
      // (at a slow walk her paws swing no slower, and stand the longer)
      const duty = wt[0] * T.duty[g][0] + wt[1] * Math.max(T.duty[g][1], 1 - T.walk.swing * state.cadence) + wt[2] * (T.duty[g][2] + D[2 + g] * slow) + wt[3] * T.duty[g][3];
      const far = (wt[0] * T.reach[g][0] + wt[1] * T.reach[g][1] + wt[2] * T.reach[g][2] + wt[3] * T.reach[g][3]) * (1 + va * T.vary.reach * wave[N_REACH + g]);
      mem[BETA + g] = Math.min(Math.max(Math.min(duty, far / mem[LAMBDA]), 0.08), 0.9);
      // on a slope her legs work about the line square to it, as her body lies along it
      mem[LEAN + g] = Math.min(Math.max(T.ground.lean * JOINT_Y[g] * Math.tan(mem[SLOPE]), -T.ground.far), T.ground.far);
      mem[CENTRE + g] = wt[0] * T.centre[g][0] + wt[1] * T.centre[g][1] + wt[2] * (T.centre[g][2] + H[2 + g] * fast) + wt[3] * T.centre[g][3] + mem[LEAN + g] + va * T.vary.centre * (1 - wt[0]) * wave[N_CENTRE + g];
      mem[WIDE + g] = wt[0] * T.swing.side[g][0] + wt[1] * T.swing.side[g][1] + wt[2] * T.swing.side[g][2] + wt[3] * T.swing.side[g][3];
      for (let c = g * 2; c < g * 2 + 2; c++) mem[ROLLED + c] = MIX[0] * CROLL[c] + MIX[1] * CROLL[4 + c] + MIX[2] * CROLL[8 + c] + MIX[3] * CROLL[12 + c];
      mem[TRACK + g] = wt[0] * T.track[g][0] + wt[1] * T.track[g][1] + wt[2] * T.track[g][2] + wt[3] * T.track[g][3] + g * T.gallop.wide * mem[RUSH];
      mem[LIFT + g] = wt[0] * T.lift[g][0] + wt[1] * (T.lift[g][1] + T.higher[g][1] * speed) + wt[2] * (T.lift[g][2] + T.higher[g][2] * speed) + wt[3] * (T.lift[g][3] + T.higher[g][3] * speed);
    }
    const bound = mem[BOUND] = Math.max(state.event === 'bound' ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / 0.5, 0), 1)) : 0, fresh ? 0 : mem[BOUND] - T.bound.out * h);
    // how far into a dash, a shake of the head and a grin she is
    // (one that is broken off, as she gets up in the midst of it, runs out quickly and does not stop from one frame to the next)
    const gone = h / CUT, shakes = state.event === 'shake';
    mem[DASH] = Math.max(state.event === 'dash' ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / T.dash.time, 0), 1)) : 0, fresh ? 0 : mem[DASH] - gone);
    mem[SHAKE_T] = shakes ? state.eventTime : mem[SHAKE_T] + h;
    mem[SHAKE] = Math.max(shakes ? Math.sin(Math.PI * Math.min(Math.max(state.eventTime / T.head.shake[3], 0), 1)) : 0, fresh ? 0 : mem[SHAKE] - gone);
    mem[GRIN] = fresh ? 0 : mem[GRIN] + ((state.event === 'grin' ? 1 : 0) - mem[GRIN]) * (1 - Math.exp(-h / 0.2));
    if (bound > 0) {
      mem[LIFT] *= 1 + 0.3 * bound;
      mem[LIFT + 1] *= 1 + 0.3 * bound;
    }

    // ---- paws
    for (let k = 0; k < 4; k++) was[k] = down[k];
    whims((sitting || name === 'stand') && !leap);
    if (gait === STAND || sits > 0) {
      // her hips rest on what is under them. On a slope or a stone her trunk will lie at another pitch than in the pose: her hips are further back,
      // and her paws with them. Where they would be further ahead, on her fore paws, it is her body that stays back
      for (let i = fresh ? 3 : 1; i > 0; i--) {
        if (fresh) for (let k = 2; k < 4; k++) {
          aim(k);
          groundUnder(k);
        }
        mem[QX] = sit[3] - 0.5 * sit[7] * sit[8] + mem[LEAN] + Math.min(mem[AHEAD], 0);
        if (!fresh) mem[QX] += (mem[HIP_X] - mem[QX]) * sits;
        mem[QZ] = 0;
        ground();
        const seat = Math.max(mem[GY], PERCH[2] - mem[OY], PERCH[3] - mem[OY]) - mem[QX] * Math.tan(mem[REF]);
        mem[SEAT] = fresh ? seat : mem[SEAT] + (seat - mem[SEAT]) * (1 - Math.exp(-h / T.ground.rock[1]));
        const lie = mem[REF] + Math.asin(Math.min(Math.max(((sit[1] + (fresh ? 0 : mem[ROCK]) - sit[0] - mem[SEAT]) * Math.cos(mem[REF])) / sit[7], -0.95), 0.95));
        mem[AHEAD] = 0.5 * sit[7] * (sit[8] - Math.cos(lie)) + sit[0] * Math.sin(mem[REF]);
      }
    }
    if (reseed) seedLegs();
    else steps();

    for (let k = 0; k < 4; k++) curve(k);

    // ---- the trunk: heights of shoulders and hips over the ground under each, the arch of the spine, lean and turn
    // (how the footfalls throw her up and let her fall is her muscles' doing, below)
    const v = Math.abs(state.speed);
    const ph = state.phase;
    const joy = Math.min(Math.max((state.excitement - 0.5) * 2, 0), 1);
    const lively = (0.9 + 0.2 * joy) * (1 + (T.bound.more - 1) * bound) * (1 + T.dash.more * mem[DASH]);
    {
      const u = state.event === 'bound' ? Math.PI * Math.min(Math.max(state.eventTime / 0.5, 0), 1) : 0, to = T.bound.hop * (Math.sin(u) - T.bound.crouch * Math.sin(2 * u));
      const off = mem[HOP] - to, goes = (mem[HOP_V] + T.bound.rate * off) * h, fade = Math.exp(-T.bound.rate * h);
      mem[HOP] = fresh ? 0 : to + (off + goes) * fade;
      mem[HOP_V] = fresh ? 0 : (mem[HOP_V] - T.bound.rate * goes) * fade;
    }
    // a step in the ground under her is taken up over a few frames, and half of what her paws stand on lifts her
    const ds = (state.s - mem[S_LAST]) * mem[ARC];
    const landing = mem[ALOFT] > 0 && !leap;
    if (fresh || leap || landing || h <= 0) {
      mem[STEP_Y] *= fresh ? 0 : Math.exp(-h / T.ground.step);
      if (fresh || h > 0) mem[STEP_V] = 0;
    } else {
      const step = y - mem[Y_LAST] - Math.tan(mem[SLOPE]) * ds * mem[CY];
      const rate = T.ground.rate, off = Math.min(Math.max(mem[STEP_Y] + step, -T.ground.most), T.ground.most), gone = (mem[STEP_V] + rate * off) * h, fade = Math.exp(-rate * h);
      mem[STEP_Y] = (off + gone) * fade;
      mem[STEP_V] = (mem[STEP_V] - rate * gone) * fade;
      // (and a paw in the air is not carried up or down by it)
      for (let k = 0; k < 4; k++) {
        if (down[k]) continue;
        GS[k] -= step;
        Y0[k] -= step;
      }
    }
    mem[Y_LAST] = y;
    mem[S_LAST] = state.s;
    let on = 0, n = 0;
    for (let k = 0; k < 4; k++) {
      if (!down[k]) continue;
      const dx = AX[k] - x, dz = AZ[k] - z;
      on += AY[k] - y - (dx * mem[CH] - dz * mem[SH]) * Math.tan(mem[REF]);
      n++;
    }
    mem[ROCK] = fresh ? 0 : mem[ROCK] + ((n ? (T.ground.rock[0] * on) / n : 0) * (1 - mem[AIR]) - mem[ROCK]) * (1 - Math.exp(-h / T.ground.rock[1]));
    const common = mem[HOP] - mem[STEP_Y] + mem[ROCK];
    const still = wt[STAND];
    const wagS = Math.sin(mem[WAG]);
    let base = still * T.shoulder[0] + wt[1] * T.shoulder[1] + wt[2] * T.shoulder[2] + wt[3] * T.shoulder[3];
    let baseH = still * T.hip[0] + wt[1] * T.hip[1] + wt[2] * T.hip[2] + wt[3] * T.hip[3];
    const tanRef = Math.tan(mem[REF]);
    // no higher than the legs reach from at both ends of a stance: where a paw lands the leg has still to open, where it lifts it is as long as it gets
    for (let g = 0; g < 2; g++) {
      const half = 0.5 * mem[BETA + g] * mem[LAMBDA], lean = HOME[g] + mem[CENTRE + g] - JOINT_X[g] - JOINT_Y[g] * Math.tan(mem[SLOPE]);
      let most = 1;
      for (let e = -1; e < 2; e += 2) {
        let x = lean + e * half, up = 0;
        if (e < 0) {
          x += mem[ROLLED + g * 2];
          up = -mem[ROLLED + g * 2 + 1];
        }
        if (!g) {
          // the fore limb hangs from its blade, which turns with it and carries the shoulder joint toward the paw
          const C = e > 0 ? CLAND : CLIFT;
          const bt = Math.min(Math.max(MIX[0] * C[0] + MIX[1] * C[2] + MIX[2] * C[4] + MIX[3] * C[6], LIMITS.scapula[0]), LIMITS.scapula[1]);
          const c = Math.cos(bt), sn = Math.sin(bt);
          x -= BVX * c - BVY * sn - BVX + mem[GLIDES] * bt;
          up += BVX * sn + BVY * c - BVY;
        }
        const r = e > 0 ? RLAND[g] : RMAX[g];
        most = Math.min(most, Math.sqrt(Math.max(0.01, r * r - x * x)) - up);
      }
      most -= T.stretch.spare + wt[1] * T.body.ends[1] + wt[2] * T.body.ends[2] + wt[3] * T.body.ends[3];
      mem[CAP + g] = fresh ? most : mem[CAP + g] + (most - mem[CAP + g]) * (1 - Math.exp(-h / T.blend));
    }
    if (base > mem[CAP] + still) base = mem[CAP] + still;
    if (baseH > mem[CAP + 1] + still) baseH = mem[CAP + 1] + still;
    const hop = T.sit.hop * Math.sin(Math.PI * mem[SIT]) * Math.max(-mem[SIT_V] * T.sit.up, 0);
    mem[BOB] = hop;
    // (on a slope her fore paws stand off their place by her lean: she sits as far off it, or her hind paws would come in on them)
    mem[XC] = XC0 + (sit[3] + mem[LEAN] - Math.max(mem[AHEAD], 0) - XC0) * sits;
    // what she sank for a stretched leg comes back before it is used, so a frame of no time finds her where she was
    const back = T.stretch.back * h;
    mem[DROP] = mem[DROP] > back ? mem[DROP] - back : 0;
    mem[DROP + 1] = mem[DROP + 1] > back ? mem[DROP + 1] - back : 0;
    mem[SH_Y] = base + (sit[1] - base) * sits + hop + common + mem[SH_X] * tanRef - mem[DROP];
    mem[HIP_Y] = baseH + (sit[0] + mem[SEAT] - baseH) * sits + common * (1 - sits) + mem[HIP_X] * tanRef - mem[DROP + 1];
    // she lands at the height and the speed she falls with, and her legs take both up as a damped spring would
    if (state.landed < 1 && !leap && !fresh) {
      const t = state.landed, rate = T.leap.land, fade = Math.exp(-rate * t), along = Math.tan(mem[SLOPE]) * state.speed;
      for (let g = 0; g < 2; g++) {
        const o = g ? HIP_Y : SH_Y;
        if (landing) {
          mem[CATCH_V + g] = mem[END_V + g] - along;
          mem[CATCH + g] = mem[END_Y + g] + mem[END_V + g] * Math.max(h - t, 0) - (y + mem[o] - along * t);
        }
        mem[o] += (mem[CATCH + g] + (mem[CATCH_V + g] + rate * mem[CATCH + g]) * t) * fade;
      }
    }
    if (leap) {
      const late = state.leap.u * state.leap.u * (3 - 2 * state.leap.u);
      mem[SH_Y] += T.leap.tall[0] * late;
      mem[HIP_Y] += T.leap.tall[1] * late;
    }
    mem[ALOFT] = leap ? 1 : 0;
    // her back rounds as her hind paws come in under her and hollows as they drive: once a stride at a gallop, more the faster, twice a little at a trot
    const F = T.gallop.flex;
    const arch = wt[GALLOP] * (F[3] + Math.min(F[0] + F[1] * v, F[2]) * lively * (1 + va * T.vary.flex * wave[N_FLEX]) * Math.cos(TAU * (ph - T.gallop.arch - va * T.vary.when * wave[N_WHEN])))
      + wt[TROT] * T.trot.flex * Math.cos(2 * TAU * (ph - T.trot.arch));
    mem[FLEX] = arch + (sit[2] - arch) * sits;
    // lean into a turn and with the bank of the ground; the spine curls into the turn; hips and shoulders turn with the legs in walk and trot
    mem[ROLL] = Math.min(Math.max(-T.lean.bank * state.bank - T.lean.turn * Math.atan((v * state.turn) / G), -T.lean.most), T.lean.most) * (1 - sits);
    mem[CURL] = Math.min(Math.max(T.lean.bend * state.turn, -T.lean.curl), T.lean.curl);
    const hipsW = -T.walk.sway[0] * wt[WALK] * Math.cos(TAU * ph) - T.trot.sway[0] * wt[TROT] * Math.cos(TAU * (ph - mem[AFTER]));
    // (at a gallop a pair lands one paw after the other, and her trunk turns and rolls with it: no dog gallops as a rocking horse does)
    const over = fresh ? 1 : 1 - Math.exp(-h / T.gallop.side);
    mem[SIDE_F] += ((mem[LEAD_F] < 0 ? -1 : 1) - mem[SIDE_F]) * over;
    mem[SIDE_H] += ((mem[LEAD_H] < 0 ? -1 : 1) - mem[SIDE_H]) * over;
    const hipsG = T.gallop.sway[0] * wt[GALLOP] * mem[SIDE_H] * Math.cos(TAU * (ph - 0.2));
    const chestG = -T.gallop.sway[1] * wt[GALLOP] * mem[SIDE_F] * Math.cos(TAU * (ph - 0.62));
    const wagW = -T.tail.hips * (still + wt[WALK]) * wagS * (0.4 + 0.6 * joy);
    const chestW = -T.walk.sway[1] * wt[WALK] * Math.cos(TAU * (ph - T.beat[WALK][0])) + T.trot.sway[1] * wt[TROT] * Math.cos(TAU * ph);
    mem[HIPS] = hipsW + hipsG;
    mem[YAW] = 0.5 * (hipsW + hipsG + wagW + chestW + chestG);
    mem[BEND] = chestW + chestG - hipsW - hipsG - wagW + mem[CURL];
    mem[P_ROLL] = -T.walk.roll * wt[WALK] * Math.cos(TAU * (ph - 0.8)) + T.trot.roll * wt[TROT] * Math.cos(TAU * (ph - 0.2 - mem[AFTER])) + T.gallop.roll * wt[GALLOP] * mem[SIDE_H] * Math.cos(TAU * (ph - 0.9));
    mem[SWAY] = T.walk.shift * wt[WALK] * Math.cos(TAU * (ph - 0.8));
    // at rest she is never still: her weight shifts from side to side through her chest, and standing through her hips
    // (and looking far round she brings her shoulders along)
    mem[C_YAW] = still * (va * T.rest.shift[0] * wave[N_SHIFT] + T.head.chest * SX[HEAD_YAW]);
    mem[C_ROLL] = va * still * T.rest.shift[1] * wave[N_SHIFT_R];
    mem[SWAY] += va * still * (1 - sits) * T.rest.shift[2] * wave[N_SHIFT_R];
    if (fresh) {
      mem[DROP] = mem[DROP + 1] = 0;
      mem[HIP_X] = JOINT_X[1];
      mem[SH_X] = JOINT_X[0];
      // (three times over: how high the ground is under her ends is known once her trunk has them in their place)
      for (let i = 0; i < 3; i++) {
        mem[SH_Y] = base + (sit[1] - base) * sits + mem[SH_X] * tanRef;
        mem[HIP_Y] = baseH + (sit[0] + mem[SEAT] - baseH) * sits + mem[HIP_X] * tanRef;
        if (i < 2) trunk();
      }
    }
    blades(true);
    trunk();
    place();
    if (fresh) {
      // placed afresh: the blades take their turn at once
      leans();
      blades(true);
      trunk();
      mem[MODEL] = 0;
    }
    if (reseed) mem[MODEL] = 0;
    // (handed over in mem: a number passed to a function is made anew at every call)
    mem[ASKED] = base;
    mem[ASKED + 1] = baseH;
    mem[ASKED + 2] = common;
    muscles(clocked && !leap && !reseed && !(sits > 0) && !(state.landed < T.body.after));
    // (each planted paw as far over its toes as her body has gone by now: by the last frame's place a leg would seem out of reach before it is)
    for (let k = 0; k < 4; k++) {
      if (!down[k]) continue;
      const n = k + 4, o = k * 2;
      X0[n] = PX[k] - TREAD[o];
      Y0[n] = PY[k] - TREAD[o + 1];
      Z0[n] = PZ[k];
      JY[n] = JY[k];
      PE[n] = PE[k];
      onPrint(k);
      PX[k] = X0[n] + TREAD[o];
      PY[k] = Y0[n] + TREAD[o + 1];
    }
    if (reach()) trunk();
    // as she leaves the ground her trunk goes on as it was moving, and over into the arc
    if (leap && h > 0) {
      const jump = state.leap, rise = (jump.to[1] - jump.from[1]) / jump.time + 0.5 * G * jump.time - G * jump.t, first = mem[OFF_T] < 0;
      mem[OFF_T] = first ? 0 : mem[OFF_T] + h;
      for (let g = 0; g < 2; g++) {
        const o = g ? HIP_Y : SH_Y;
        if (first) {
          mem[OFF + g] = mem[END_Y + g] + mem[END_V + g] * h - y - mem[o];
          mem[OFF_V + g] = mem[END_V + g] - rise;
        }
        mem[o] += (mem[OFF + g] + (mem[OFF_V + g] + T.leap.off * mem[OFF + g]) * mem[OFF_T]) * Math.exp(-T.leap.off * mem[OFF_T]);
      }
      trunk();
    } else if (!leap) mem[OFF_T] = -1;
    if (h > 0) for (let g = 0; g < 2; g++) {
      const now = y + mem[g ? HIP_Y : SH_Y];
      mem[END_V + g] = fresh ? 0 : (now - mem[END_Y + g]) / h;
      mem[END_Y + g] = now;
    }
    for (let k = 0; k < 4; k++) roll(k);
    hang();
    leans();

    // ---- legs
    if (h > 0) for (let k = 0; k < 4; k++) WR[k] = PT[k] - T.joint.flick * h;
    for (let k = 0; k < 4; k++) {
      if (!down[k]) tuck(k);
      solve(k);
      // placed afresh, standing or seated, a paw lies on the ground at once: it does not settle there in the first pictures
      for (let i = fresh && down[k] && wt[STAND] > 0 ? 8 : 0; i > 0; i--) {
        tread(k);
        PE[k] = LIE[k] = BENT[k] + AP[k] + (k > 1 ? mem[BACK_DOWN] : 0) - PA[k];
        roll(k);
        solve(k);
      }
      const x = PX[k], y = PY[k];
      tread(k);
      // (once more with its pad there is within a tenth of a millimetre)
      if (Math.abs(PX[k] - x) + Math.abs(PY[k] - y) > 1e-6) solve(k);
    }
    apart();
    for (let k = 0; k < 4; k++) curl(k);

    // ---- head, then all that hangs and swings
    head();
    loose();

    // ---- out: where the figure stands, where each pad is
    world[0] = mem[CH];
    world[2] = -mem[SH];
    world[8] = mem[SH];
    world[10] = mem[CH];
    world[12] = x;
    world[13] = y;
    world[14] = z;
    for (let k = 0; k < 4; k++) {
      feet[k * 4] = x + PX[k] * mem[CH] + PZ[k] * mem[SH];
      feet[k * 4 + 1] = y + PY[k];
      feet[k * 4 + 2] = z - PX[k] * mem[SH] + PZ[k] * mem[CH];
      feet[k * 4 + 3] = down[k] && !held[k] && TREAD[k * 2 + 1] < T.paw.flat ? 1 : 0;
    }
    fresh = false;
    return pose;
  }

  // A new run: her clocks and her seed start again; the next update places every paw afresh.
  function reset() {
    rnd = lcg(seed);
    own = lcg(seed + 1);
    mem.fill(0);
    wt.fill(0);
    wt[STAND] = 1;
    SV.fill(0);
    SG.fill(0);
    SA.fill(0);
    SB.fill(0);
    SN.fill(0);
    for (let i = 0; i < SPRINGS; i++) {
      SK[i] = T.head.rate[0];
      SZ[i] = 0.9;
    }
    [SK[HEAD_UP], SZ[HEAD_UP], SK[HEAD_SIDE], SZ[HEAD_SIDE]] = T.head.ride;
    for (let e = 0; e < 2; e++) {
      const i = EAR + e * 3;
      SK[i + BACK] = SK[i + OUT] = T.ear.spring[0];
      SZ[i + BACK] = SZ[i + OUT] = T.ear.spring[1];
      SK[i + TIP] = T.ear.tipSpring[0];
      SZ[i + TIP] = T.ear.tipSpring[1];
      SP[i + TIP] = i + BACK;
      SC[i + TIP] = T.ear.tip;
      SW[i + TIP] = T.ear.whip;
    }
    for (let j = 0; j < 3; j++) {
      const up = j ? TAIL_2 + (j - 1) * 2 : TAIL_P, side = up + 1;
      SK[up] = SK[side] = T.tail.spring[j ? 2 : 0];
      SZ[up] = SZ[side] = T.tail.spring[j ? 3 : 1];
      if (!j) continue;
      SP[up] = j > 1 ? TAIL_2 : TAIL_P;
      SP[side] = j > 1 ? TAIL_2 + 1 : TAIL_Y;
      SW[up] = SW[side] = T.tail.whip;
    }
    SK[TONGUE_P] = SK[TONGUE_S] = T.mouth.tongue[2];
    SZ[TONGUE_P] = SZ[TONGUE_S] = T.mouth.tongue[3];
    SB[TONGUE_P * BLOWS + BY_HEAD] = -T.mouth.tongue[1];
    SK[JAW] = T.mouth.spring[0];
    SZ[JAW] = T.mouth.spring[1];
    SO.set(SN);
    SX.set(SN);
    mem[LEAD] = rnd() < 0.5 ? -1 : 1;
    tongueSide = rnd() < 0.5 ? -1 : 1;
    tiltSide = rnd() < 0.5 ? -1 : 1;
    mem[SWALLOW_AT] = T.mouth.gulp[0] + (T.mouth.gulp[1] - T.mouth.gulp[0]) * rnd();
    mem[TAP_AT] = 1.5 + T.joy.taps[0] * rnd();
    mem[WAG] = TAU * rnd();
    mem[LEAD_F] = mem[LEAD_H] = mem[LEAD];
    mem[LEAD_AT] = T.gallop.swap[0] + (T.gallop.swap[1] - T.gallop.swap[0]) * rnd();
    mem[TONGUE_AT] = T.mouth.side[0] + (T.mouth.side[1] - T.mouth.side[0]) * rnd();
    mem[BLINK_AT] = T.face.blink[1] * rnd();
    mem[TWITCH_AT] = 1 + T.ear.twitch[0] * rnd();
    mem[COCK_AT] = T.head.cock[0] + (T.head.cock[1] - T.head.cock[0]) * own();
    CV.fill(0);
    blow.fill(0);
    LIE.fill(0);
    LET.fill(0);
    SPENT.fill(0);
    LB.fill(0);
    under.fill(0);
    WAY_BY.fill(1);
    BOW.fill(0);
    BOW_V.fill(0);
    BOW_TO.fill(0);
    FIRST.fill(0);
    ASIDE.fill(0);
    ASIDE_V.fill(0);
    SPLAY.fill(0);
    SPLAY_V.fill(0);
    LX.fill(0);
    LZ.fill(0);
    LL.fill(1);
    body.reset();
    FL.fill(0);
    BT.fill(0);
    BS.fill(0);
    BL.fill(0);
    TOE.fill(0);
    STUB.fill(0);
    TREAD.fill(0);
    PA.fill(0);
    BENT.fill(0);
    fresh = true;
    placed = -1;
    clocked = false;
  }

  reset();
  const out = { update, reset, world, feet, eye, sight, tune: T, down: down.subarray(0, 4), springs: SX };
  // for tests and tools, not for the glue: her muscles, and how much they are in charge
  Object.defineProperty(out, 'body', { value: body });
  Object.defineProperty(out, 'model', { value: () => mem[MODEL] });
  return out;
}

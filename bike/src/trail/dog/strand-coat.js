// Owner: fiona strands. The coat behind her fitted head: strands grown at load on the figure's skin from what the repository already has of her,
// the hair zones and the painted coat of shape.js, the flow of figure.js, the charts of the baked coat. Their sizes, their cover and how much one
// differs from the next are those of the fitted strands, so head and body read as one coat. And the neck: the modelled skin is drawn in to meet
// the fitted skull.

import { ATLAS, SURFACES } from './atlas.js';
import { FUR, REGIONS, boneRegions } from './fur.js';
import { HEAD, jawTurn } from './strand-head.js';
import { COLLAR, FOLD, LIN, PART, TONES, ZONES, bandRing, coatAt, coatNear, hairAt, handsAt, markAt, noise3 } from './shape.js';
import { restWorld } from './skeleton.js';

// what lies on her head or close to it is given in the eye spacings of that head, and goes with its size
const SPACE = HEAD.unit;

export const COAT = {
  // The neck, by how far its skin stands from the fitted skull (m): up to the first it is drawn in by all of the second, from the third on by nothing
  neck: [0.217 * SPACE, 0.24 * SPACE, 0.7 * SPACE],
  // the share of the jaw's bone from which the old skin is her chin and goes with the old face
  chin: 0.35,
  // Old skin is neck where it lies behind the fitted skull, or no more than the last before its back: that is looked for within the first above and
  // under it and the second to its sides (m). Beside the skull it is neck behind the roots of her ears, and under the skull all of it is
  behind: [0.14 * SPACE, 0.17 * SPACE, 0.062 * SPACE],
  // Under the flaps of her ears the neck is black, as they are: from the roots down to so far under the line of her eyes, no nearer to the middle
  // than the second and no further behind the roots than behind (m), and over soft it gives way to the coat's own colour. Where the flaps hang
  // free of the cheek it is black down to low, but only as far out as out: the throat between them stays white. So is the skin at the back of her
  // skull, up to so far off the fitted one (m): few hairs cover it there
  ears: { down: 0.53 * SPACE, side: 0.33 * SPACE, low: 1.21 * SPACE, out: 0.56 * SPACE, behind: 0.04 * SPACE, soft: 0.2 * SPACE, rim: [0.37 * SPACE, 0.59 * SPACE], colour: FUR.black },
  // m the old skin keeps under the fitted one, how far in a sleeve of it stays, and how deep its open edge ends
  deep: 0.062 * SPACE,
  sleeve: 0.31 * SPACE,
  into: 0.19 * SPACE,
  // from this cosine on between the skin's normal and the way out from the skull's middle the edge follows the normal
  fold: 0.2,
  // a hair is grown on the neck only where it stands this far over the fitted skin (m), or that has fewer layers of strands than the second; on her
  // throat also as deep as the third under it, which shows when she lifts her head. At the back of her skull the black hair of her neck grows from as
  // deep as the last, lifted over the last rows of the fitted hair: no edge runs across there
  over: [0.002, 0.7, -0.008, -0.005],
  // Her throat is white, whatever lay at the lip of the old head: from the first two on ahead of the neck, up to the last two over the collar's
  // middle, fading between them (m)
  jowl: [[0.018, 0.032], [0.066, 0.082]],
  // and its skin faces the way it lies: from the first two on over the collar's middle, from the last two on ahead of the neck (m)
  facing: [[0.014, 0.026], [-0.012, 0.012]],
  // hair: the length of shape.js hairAt that shows as such, by zone (the rest: whole)
  trim: { body: 0.42, bib: 1, belly: 0.75, foreFeather: 0.7, breeches: 0.9, hock: 0.8, paw: 0.36, tail: 0.5, plume: 0.2, ruff: 1, nape: 1, mantle: 1, ear: 0.5, crown: 0.6, face: 0.5, muzzle: 0.6 },
  // toward bare skin and the collar it shortens to nothing over this distance (m); shorter than the second it is not grown
  bare: [0.006, 0.0025],
  // The coat of her trunk and thighs is two to three centimetres long and lies back in loose waves of locks
  trunk: {
    // the zones and the bones that carry it, from which share of those on it does and from which wholly, how long it is there (m) and how curly
    zones: ['body', 'mantle', 'tail', 'plume', 'nape'],
    bones: ['pelvis', 'loin', 'chest', 'scapulaL', 'scapulaR', 'thighL', 'thighR', 'upperArmL', 'upperArmR', 'neck', 'head', 'crest'],
    from: [0.45, 0.9],
    long: 0.024,
    wavy: 0.5,
    // the same on her tail. Its locks curl so much less, run so far past its end and draw together over that way there (m), and the middle and the rims
    // of its white ones have so much of the light
    tail: { long: [0.012, 0.0065], wavy: 0.5, curl: 0.18, past: [0.004, 0.003], light: [1.1, 0.62] },
    // how far apart the middles of its locks lie and how long one is (m), and no strand leans farther than that off the way its lock lies (a sine)
    room: 0.0105,
    lock: 0.034,
    steep: 0.25,
    // so many of its hairs are short and lie on the skin, where the locks lie close and where they part, and rise by so much of what others do
    fill: [0.12, 0.6],
    lift: 0.5,
    // and are no longer than this (m): they run straight, and a long one leaves her where her shoulder curves away
    alone: 0.014,
    // what a lock has at its roots and at its ends of the light of the swell it lies on, what the short hair under it has, and how little of all this
    // shade shows in pale hair: this much of it is left out
    root: 0.84,
    tip: 1.03,
    under: 0.75,
    pale: 0.6,
    // over her shoulders, down to nothing behind them, the locks turn to one side and the other together (rad), over such a distance (m)
    turn: [0.7, 0.035, -0.07, -0.02],
    // her belly ends in a fringe: one that faces down hangs so far off the skin at its end, if it lies higher than the second, and falls by so much (m)
    hang: [0.009, 0.11],
    fall: 0.006,
    // the black of her flank ends in a clean edge over her white belly: between these heights (m) a hair has the tone of the skin it lies over, by such a
    // share of the way out from its root
    edge: [0.14, 0.255, 0.85],
  },
  // from this height up (m) the black hair of her neck is drawn as that of her trunk is, and is as long as it grows there
  nape: 0.255,
  // From her spine it lies out to both sides: how far, as a share of how far it lies back, on her left and on her right, and within which distance from
  // the line where it parts (m). Over her loin it lies back again: from the first place on less and less, and that share of it from the second on. Over her withers that line runs from a whorl back beside the spine: where each of its points lies (ahead, to her right)
  parting: { out: [1.3, 0.85], loin: [-0.05, -0.11, 0.6, 0.05], over: 0.012, line: [[-0.045, 0], [-0.016, 0.025], [0.017, 0.019], [0.05, 0]], top: [0.24, 0.3] },
  // the whorl: where it lies (ahead, to her right), how far it reaches (m), how far round the hair is turned there from straight out (rad)
  whorl: [0.017, 0.019, 0.022, 0.9],
  // It swells in waves that run across the hair: how high on her back and on her flanks, how long one is along the hair and how wide across it (m), the way
  // they follow each other (ahead, up, to the side), where her back begins (up); and the light that is left in the hollows and on the crests, on her
  // back and on her flanks
  waves: { high: [0.002, 0.0013], long: 0.036, wide: 0.05, way: [-0.7, -0.7, 0.5], top: [0.27, 0.31], shade: [[0.72, 1.25], [0.8, 1.14]] },
  // On her sides the sheen lies over what stands out, her shoulder, her ribs, her thigh and her rump, and the hollows between them stay dark: where
  // each of those lies (ahead, up), how far it reaches (m), how much of it there is; and the light that is left between them and on them
  forms: { on: [[0.086, 0.285, 0.016, 0.06, 1], [0.002, 0.262, 0.038, 0.042, 1], [-0.116, 0.24, 0.034, 0.06, 1], [-0.19, 0.26, 0.03, 0.07, 0.8]], light: [0.65, 1.4] },
  // It falls open along dark creases: on her back two across her shoulders, one on each side of the whorl and a hollow behind it, each from one place to
  // another (ahead, to her right), how wide and how deep (m, a share), from which height up (m). Elsewhere they lie where a noise of such a size (m)
  // passes its middle, so near to that and within the patches where another is over the last. A lock that comes to one ends at it, from which depth on;
  // and the light that is left in them
  creases: {
    back: [[0.082, -0.08, 0.045, -0.018, 0.0085, 1], [0.045, -0.018, 0.043, 0.02, 0.007, 0.85], [0.043, 0.02, 0.076, 0.08, 0.0085, 1], [0.056, -0.062, 0.036, -0.028, 0.0075, 1], [0.036, -0.028, 0.026, 0.008, 0.005, 0.9],
      [0.03, -0.05, 0.016, -0.046, 0.005, 0.8], [-0.007, -0.05, -0.011, -0.012, 0.006, 0.7], [-0.021, 0.01, -0.021, 0.026, 0.0085, 1], [-0.021, 0.026, -0.032, 0.038, 0.0075, 1], [-0.034, 0.003, -0.028, 0.006, 0.0085, 1]],
    top: [0.262, 0.295], size: 0.045, thin: 0.035, patch: [0.07, 0.5, 0.62], cut: 0.5, light: 0.03,
  },
  collar: {
    // It lies on a neck that grows wider downward: how much its band widens a metre, how thick that is (m), at which share of its radius the skin lies
    // under it, and how far from it the skin still goes along with it (m), and behind her under it, where her withers rise close to it
    wider: 0.15,
    thick: 0.0016,
    under: 0.94,
    lead: [0.042, 0.016],
    // Where the band touches the skin no hair grows under it but at its lower edge, from this height over its middle down (m), where hair comes out
    // from under it. Beside it a hair is this much of its length, the second behind her under it, over this distance (m), and no farther from it than the
    // last it keeps to the band (m)
    edge: -0.0075,
    short: [0.8, 0.8],
    beside: 0.006,
    about: 0.06,
    // At the back of her neck the pale hair is fine, straight and close: from so far round on, wholly from the second (the cosine to the way ahead), up to
    // so far over the band's middle and down to so far under it (m). It runs down and out to both sides from a line so far to her right, most beyond the
    // third (m), and behind the band it spreads like a fan
    fine: { round: [0.25, -0.15], over: [0.07, 0.055], under: [-0.034, -0.024], from: [0.008, 0.02], fan: [0.7, 2] },
    // Behind that white her withers stand a little fuller and run out softly into her back: the skin does by so much, the hair is so much longer and
    // looser there, from the first distance under the band's middle on and wholly from the second, down to the third and no more at the last (m)
    roll: { by: 0.0055, longer: 0.0015, loose: 0.15, over: [0.015, 0.03, 0.055, 0.09] },
    // Her neck is no tube that is plugged into her shoulders. Its nape is as much fuller as the band lies farther back, wholly up to the first height
    // over and under the band's middle, not at all from the second on (m)
    nape: [0.014, 0.05],
    // and right from the band's lower edge down to so far under its middle (m) it widens evenly, by so much of the band's width, at her back and her
    // sides: between the two cosines to the way ahead that goes over to her throat
    widens: { to: 0.036, by: 0.34, round: [0.45, 0] },
    // a hair behind the band goes with the skin so many of its sigmas along it, and lies flat on that, the less the farther under the band's edge,
    // down to this (m)
    ends: 1.2,
    flat: 0.03,
    // the bake holds the dark edge of a band there: hair rooted under it, or no farther beside it than this (m), wears so much of the painted coat's
    // tone instead
    hidden: 0.002,
    tone: 0.9,
    // Hair from above falls over its upper edge and ends between the two of lap under it (m), so far off the band as the two of off say. That share of
    // her locks are long there, the others short: the fringe is ragged
    lap: [0, 0.0076],
    few: 0.12,
    off: [0.0006, 0.002],
    // behind her the band lies open: the hair is short all over there and ends within these (m) under the edge
    shown: [0.0015, 0.0085],
    // hair from under it stands up to so far over its lower edge (m), if it grows no farther below that than the last (m)
    over: [0.002, 0.007],
    near: 0.006,
    // The hair of her withers stands up over it behind: so far, and so far off it (m). It does so in tufts: the least of it right behind her and at her
    // sides. All of it that grows no farther below the edge than the first of near does, none from the last on (m), and what grows farther than the
    // second lies on her coat toward the band: no parting runs along under it
    ruff: { over: [0.002, 0.013], near: [0.003, 0.008, 0.02], off: [0.0008, 0.0026], least: [0, 0.3] },
    // and hair stands so much closer there, the more the fewer strands there are: the band would show through it in windows
    closer: { desktop: 1.6, phone: 1.8, low: 3.4 },
    // hair from above goes along with the band in every pose: wholly up to the first height over its edge, not at all from the second on (m)
    held: [0.002, 0.024],
  },
  // What is made for it on each tier: the sides of its band; the stations and the points across of its buckle; the sides of its ring round and across.
  // On the smallest the ring is no wider than a dot
  sides: { desktop: { band: 48, buckle: [8, 6], ring: [22, 4] }, phone: { band: 32, buckle: [4, 4], ring: [13, 3] }, low: { band: 24, buckle: [2, 4], ring: null } },
  // The buckle: how far round from her throat it sits (degrees, to her right), half its length, half its height and how far it stands off the band (m);
  // then along it, from one end to the other, where a station lies and how high and how thick it is there (shares)
  buckle: { at: -55, long: 0.0076, high: 0.0074, thick: 0.0042, along: [[-1, 0.7, 0.45], [-0.8, 0.95, 1], [-0.2, 1, 1], [-0.12, 0.84, 0.9], [0.3, 0.84, 0.9], [0.4, 0.98, 1], [0.82, 0.92, 1], [1, 0.68, 0.45]] },
  // The steel ring on the band: where round it, how wide it is and its wire (m), how far under the band's upper edge it is held (m), and how it hangs:
  // how far it swings out from the band's own plane, and how far it is turned from standing square to it (degrees): so far that none of it lies in her neck
  ring: { at: -3, across: 0.0287, wire: 0.00245, under: 0.0042, swing: 25, turn: -68, metal: 0.8 },
  // Her forelegs are slender: how much of its thickness the skin keeps fore and aft and from side to side, over which part of the way down from the
  // elbow it gets there and from where to where it turns to the paw (shares of the way to the wrist, where she is narrowest), how much the paw keeps
  // fore and aft, and how much of its length the short hair on them keeps. That hair parts at the front and lies back round both sides, this way
  // (ahead, up) by so much: a bar across the leg is a row of strokes and no fringe
  foreleg: { thick: 0.78, wide: 0.86, from: [0.3, 0.65], foot: [1, 1.3], paw: 0.86, hair: 0.75, back: [-1, -0.25], lies: 1 },
  // Her toes under the hair of a paw. They fan out from a place so far behind its tip (m), the middle two and the outer two so wide (rad), and come
  // between the first two ways out from there and go between the next two heights (m). Each stands so far out of the paw (m), between two of them so
  // much of the light is left, and so far the hair turns to lie along them. The nail of each: how far out it lies on a middle toe and on an outer one and
  // how high (m), from how near hairs are drawn into it ahead, behind and aside, its half length and width (m), and its colour. No hair of a paw lies
  // lower than floor (m)
  toes: { floor: 0.0012, back: 0.032, wide: [0.25, 0.4], out: [0.011, 0.021], up: [0.032, 0.021], high: 0.0032, light: 0.2, along: 0.85, nail: { out: [0.035, 0.0302], up: 0.0057, near: [0.004, 0.0075, 0.0018], long: 0.0012, across: 0.00055, colour: LIN.cheek } },
  // Her neck fills the room under her ears: about this place on each side (ahead, up) the skin stands out to its side by so much, over a reach ahead and
  // up, and wholly only so far from the middle line and off the fitted skin (m). Its black hair is so long there (m) and stands
  // out that way (ahead, up, to its side): no light falls through between neck and ear
  beneath: { at: [HEAD.at[0] - SPACE, HEAD.at[1]], by: 0.25 * SPACE, reach: [0.45 * SPACE, 0.42 * SPACE], from: [0.19 * SPACE, 0.47 * SPACE], off: [-0.02 * SPACE, 0.1 * SPACE], hair: 0.34 * SPACE, way: [-0.2, -0.55, 0.81] },
  // Her tail is a slim tube under its hair: how far its skin lies from the bones at the second joint, where it begins to run to a point, and at its
  // end (m); where that is, 0 to 1 from the one to the other. Its hair lies along it and is drawn down by so much, since she carries it any way up
  tail: { skin: [0.012, 0.0074, 0.005], from: 0.78, droop: 0.12 },
  // A hair of a fine mark, a fleck or a bar across a leg, is drawn no longer than this along itself (its sigma, m) and so many times as broad
  mark: [0.0022, 1.15],
  // The strands a hair is drawn with, by its kind: short black hair, short white hair, hair in locks, and the silk of throat and breast. How much of a
  // hair one covers at the most (m): a longer hair is a chain of them. Its sigma across (m), how many layers of them lie over the skin, and what is
  // left of the difference in tone between one and the next: white hair is what the eye rests on. What the number of strands leaves open, their size
  // closes, up to so many times their area
  kinds: { black: [0.0036, 0.00016, 0.8, 1], white: [0.0055, 0.0003, 1.5, 0.4], long: [0.0065, 0.00027, 2.4, 0.35], silk: [0.0046, 0.00014, 4.6, 0.2], fine: [0.0062, 0.00019, 2.5, 0.2], trunk: [0.007, 0.00023, 2, 0.25] },
  most: 5,
  // and so many of the strands there is room for are grown: where the locks lie close they cover her by themselves (share)
  grown: 0.978,
  // from which grey on hair is white in this (linear)
  white: [0.1, 0.3],
  // a strand's sigma along the hair as a share of its piece, and by how much one strand's sizes differ from the next's (as a standard deviation of the
  // logarithm). None is longer than this share of its hair: a short hair drawn longer is a straight needle that stands out of her
  sigma: 0.4,
  spread: [0.28, 0.3],
  whole: 0.5,
  // and on her trunk and her paws none stands farther over the skin it grows on than this (m)
  stands: 0.0105,
  opacity: [0.38, 0.72],
  // the sine of the angle a hair leaves the skin at: lying hair, what loose long hair adds, what one hair differs from the next; it lies down
  // along its length by the last (share)
  lift: [0.12, 0.28, 0.09, 0.8],
  // gravity's share in the lay: short hair, long hair
  droop: [0.12, 0.5],
  // locks: how wide one is on short and on long hair (m), how far its hairs lean together at their tips, how far one lock turns from the next
  // (rad), how far a hair turns from its lock, how far a lock's face tilts to the light
  lock: [0.0075, 0.013],
  gather: [0.05, 0.62],
  turn: [0.05, 0.4],
  stray: 0.07,
  tilt: 0.05,
  // The pale hair of her legs lies in tufts
  tufts: {
    // how long it is (m), down the front of a leg so much of that, how far apart their middles lie (m) and how many times as long as wide one is
    long: 0.011,
    ahead: 0.55,
    size: 0.0085,
    stretch: 2.5,
    // how far one turns from the next, and all of them over so much of her (rad, rad, m); how far the hairs of one lean together at its end, and how many
    // times as steep as other short hair they rise
    turn: [0.2, 0.35, 0.022],
    gather: 0.5,
    high: 1.5,
    // how far it faces away to both sides, the light at its rim and on its middle, how wide that rim is (of its size), and how far one differs in tone
    round: 0.9,
    light: [0.77, 0.97],
    rim: 0.25,
    tone: 0.1,
  },
  // Less light falls between her legs: what is left of it on the white of their inner sides, and between which heights it gets so (m)
  inner: { light: 0.8, low: [0.19, 0.14] },
  // short black hair is satin (shape.js FOLD): its strands grow no longer where there are too few of them, only wider, one more than the next by this (a
  // logarithm). Where even that leaves the coat open they are wider still by so much of what is lacking, and shine less: a lit one would stand alone
  satin: 0.42,
  open: [0.7, 0.4],
  // a lock keeps the colour of its roots and lies up to so far to the side of them, a hair so far beside its lock (m): no colour ends on a line. Satin
  // drifts to the side as a whole, up to the last: locks that part would open dark holes in it
  beside: [0.004, 0.0012, 0.003],
  // Long hair lies in locks: all hairs of one run along its middle line, draw together to a few points at its end, and lie over the next lock there.
  // The zones that have them and how curly each is, 1 at the most: throat and breast, whose hair has ways of its own. Of five numbers of them the last
  // is for the coat of her trunk
  wavy: { bib: 1, ruff: 1, nape: 0.1, mantle: 0.1, breeches: 0.9, foreFeather: 0.6, belly: 0.5, hock: 0.45, paw: 0.4, ear: 0.6 },
  locks: {
    // how far apart their middles lie, how long they are, over the collar, under it, on the breast and elsewhere (m), and by how much one differs
    room: [0.0095, 0.0095, 0.0155, 0.0078],
    long: [0.019, 0.022, 0.027, 0.03],
    // and elsewhere no longer than so many times the hair there, on her neck and shoulders than round (m); longer than that it curls the further round
    least: 1.7,
    round: 0.018,
    // how far a hair may stray from its own lock to the next (m), and how far it turns from it, and from one of her trunk (rad)
    stray: [0.0014, 0.035, 0.07],
    differ: [0.18, 0.22],
    // how far a white one may lie over black hair, and a black one over white (m)
    past: [0.003, 0.0015],
    // under the curve of her breast, where the skin faces down by more than the first, one hangs free and goes no nearer to it than it must: up to so
    // far off it at its end (m)
    hang: [-0.5, 0.02],
    // how high one stands over the skin at its end, how much higher than the next it may lie (m), and how much of that a flank falls away
    high: [0.0038, 0.005, 0.003, 0.0025, 0.0011],
    over: [0.0028, 0.0028, 0.0018, 0.0028, 0.0007],
    dome: 0.6,
    // the points it ends in, how far apart they are and how wide each is, as shares of its width; how much shorter one point is than the next, the
    // points at its rim than those in its middle, and one hair than the next, as shares of its length
    points: [2, 2, 2, 2, 3],
    end: [[0.2, 0.06], [0.6, 0.14], [0.5, 0.3], [0.45, 0.2], [0.95, 0.33]],
    short: [[0.1, 0.3], [0.25, 0.3], [0.18, 0.2], [0.2, 0.3], [0.15, 0.15]],
    fray: [0.1, 0.3, 0.08, 0.15, 0.5],
    // how far it bends sideways from its root to its end (rad): the most it differs from the way the hair lies there, and its own curl, that comes the
    // later along it the higher the power
    turn: 0.22,
    curl: [1.1, 0.7, 2.2, 1.2, 0.3],
    late: [2, 2.2, 1.3, 1.3, 1.3],
    // and how far it swings to both sides of that on its way (rad): an S
    swing: [0.15, 0.3, 0.6, 0.7, 0.2],
    // elsewhere than there they swing in step, as waves run through a coat: how long one wave is, over what distance they fall out of step and bend
    // another way (m), and how far one of them is out of step with the next (waves)
    wave: [0.0115, 0.024, 0.1],
    // the shade between the locks of the breast, on their tops, between all others and between those of the throat, and how much one lock and one of its
    // points differ in tone (logarithm)
    shade: [0.34, 0.84, 0.64, 0.8],
    tone: [0.05, 0.05],
    // the light in the shade of white hair is warm: what is left of each colour where it is darkest
    warm: [1, 0.965, 0.89],
    // White ones show by light and shade: what light one has on its middle and at its rims, over which share of its width the one goes over into the
    // other, what is left at the roots and up to which share of a hair, and the least of all; how curly hair is that has it, none of the first and all of
    // the second; how much of it there is under her tail and on her forelegs, which begin between the last two (ahead, m), and on her throat, which is
    // smooth
    white: { middle: 1.15, rim: 0.3, over: [0.25, 1], root: 0.3, up: 0.8, least: 0.22, curly: [0.42, 0.5], less: [0.25, 0.065, 0.095], throat: 0.3 },
    // how deep under the tops about it a hair lies in full shade, and how high over them it is in full light (m); the tops are taken over so much
    // of her (m)
    deep: [0.003, 0.0003],
    shadow: 0.005,
    // so many of the hairs among them are short and lie on the skin, and so many where the locks part and too few lie so far: between these shares of
    // what is due there, counted over so much of her (m). There a hair is no longer than the last (m): no gap between two locks is bare
    fill: [0.16, 0.95],
    due: [0.85, 0.45],
    count: 0.004,
    patch: 0.009,
    // and how much of the turn and the lean that short hair has elsewhere is left to it here
    alone: 0.2,
    // its roots lie under the next locks: the strands of a hair crowd toward its end by this power
    crowd: 0.55,
    // how much a strand hides, the least and the most, and how much of its width a hair has at its tip
    opacity: [0.6, 0.92],
    tip: 0.45,
    // how much the hair over the collar faces out of her neck, whichever way the skin under it does
    face: 0.6,
    // and how much that of her breast faces the sky: its curls stand up and catch the light
    sky: [0.15, 0.35],
  },
  // The way the hair lies on her throat and breast, as an angle from straight down out to its own side
  sweep: {
    // far over the collar, just over it, under it and on the breast it comes to so much (rad), over so much of the way from the middle line (m)
    turn: [0.6, 0.35, 0.25, 0.5],
    over: [0.0145, 0.013, 0.025, 0.016],
    // over the collar the one goes over into the other between these heights, and under it within that depth (m)
    from: [0.012, 0.04],
    under: 0.022,
    // Right under her jaw and at the edges of her throat it hangs again, since the skin goes with her head there: between these heights over the
    // collar's middle, and between these distances from the middle line (m), so much is left of the turn, and so much of a lock's length
    top: [0.042, 0.062, 0.4, 0.5],
    edge: [0.019, 0.03, 0.6],
    // at the sides of her breast it goes on back over the shoulder, and low on it, between these heights over the floor (m), it hangs again
    side: [0.028, 0.05, 0.5],
    low: [0.195, 0.155, 0.35],
    // Behind, on both sides of her tail, it curls (rad, out to its own side): on her left it leans over to the tail by the first of left and, from lobe on
    // (m to her right), away from it by the second, and both curl in again toward the middle of the patch by curl; on her right it parts from the tail at the first height
    // of mid (m) and lies back toward it at the second, by the two of right. All of it behind the second of back, none ahead of the first, and none on
    // the thighs beyond wide (m). Under the heights of up it hangs down, as far as those of low, and so much farther ahead
    seat: {
      left: [-0.3, 1], lobe: [-0.018, -0.032], right: [0.35, -0.9], mid: [0.236, 0.212], middle: [-0.026, 0.0355], curl: 1.5,
      back: [-0.134, -0.146], wide: [0.056, 0.064], up: [0.182, 0.196], low: [0.15, 0.165], free: 0.02,
    },
    // how far it strays from that way, in patches so wide (m)
    stray: 0.3,
    wide: 0.024,
  },
  // Whorls on her breast, that the hair leaves in a spiral: how high and how far to her right each lies, how far it reaches (m), and how far round the
  // hair is turned there from straight out (rad), one way or the other
  whorls: [[0.222, 0.017, 0.017, 1.2], [0.2, -0.019, 0.02, -1.3], [0.174, 0.012, 0.018, 1.2], [0.166, -0.031, 0.015, 1.1]],
  // Under her tail the locks are small and of many colours: behind the second of back, between the heights of up and so far to both sides (m) they stand
  // at so much of the distance, of strands so much as wide and as long, and so much of the light is left between them. On her legs and paws, wholly
  // under the second height of legs, the strands are so much as wide and as long as elsewhere: a longer one would run straight across the waves there
  small: { back: [-0.134, -0.146], up: [0.165, 0.18, 0.262, 0.272], wide: [0.054, 0.062], room: 0.8, hair: [0.62, 0.8], shade: 0.5, legs: [0.135, 0.105], leg: [0.86, 0.67] },
  // in a lock the hairs along one line share a tone: so far apart are the lines (m), so strong is it (a logarithm)
  line: [0.0009, 0.06],
  // how far past the end of a colour a hair of it may lie (m)
  carry: 0.006,
  // how much of its width a hair has at its root and at its tip
  taper: [1.12, 0.6],
  // under her chin the hair lies in the shade: how dark, and how far from her fitted head that ends (m)
  under: [0.7, 0.4 * SPACE],
  // light and dark: the shade at a hair's root and over its tip, the standard deviation of the logarithm of one strand's tone about the coat's on
  // black, on tan and on white hair, and the share of it that a whole lock has in common
  root: [0.62, 1.12],
  vary: [0.4, 0.34, 0.15],
  common: 0.1,
  // how much lighter her black strands are than the one black of fur.js: as those of her ears are
  ink: 1,
  // how wet it looks: black hair, white hair
  gloss: [0.52, 0],
  // the lean it takes from the springs and the air of fur.js: short hair, what long hair adds
  flex: [0.03, 0.59],
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const lum = (r, g, b) => (r + g + b) / 3;
// linear 0 to 1 to a byte of sRGB, from a table over its square root
const BYTES = Uint8Array.from({ length: 4097 }, (_, i) => {
  const x = (i / 4096) ** 2;
  return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
});
const srgb = (x) => BYTES[Math.round(4096 * Math.sqrt(Math.min(1, Math.max(0, x))))];
// a cell and those round it, the nearest first
const AROUND = Int8Array.from([...Array(27).keys()].map((q) => [(q % 3) - 1, (Math.floor(q / 3) % 3) - 1, Math.floor(q / 9) - 1]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b)).flat());
const LONG = new Set(['bib', 'breeches', 'plume', 'ruff', 'foreFeather', 'belly', 'ear'].map((z) => ZONES.indexOf(z)));

// A stream of numbers from 0 to 1 that is the same at every load.
function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// four numbers of a cell
function cellHash(x, y, z, out) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  for (let k = 0; k < 4; k++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    out[k] = (h >>> 0) / 4294967296;
  }
  return out;
}

// A map from cells of space to a few numbers each (size of them), held in two arrays: it is asked several times for every strand, and a Map would take
// as long as all the rest. It has room for 2 to the power of bits cells and takes no more once it is nearly full.
function cellMap(bits, size) {
  const keys = new Int32Array(1 << bits).fill(-1);
  const held = new Float32Array(size << bits);
  const last = keys.length - 1;
  let used = 0;
  const find = (key) => {
    // four cells in a row lie side by side, since they are asked for together
    let i = ((Math.imul(key >> 2, 0x9e3779b1) >>> (34 - bits)) << 2) | (key & 3);
    while (keys[i] !== key && keys[i] !== -1) i = (i + 1) & last;
    return i;
  };
  return {
    held,
    size,
    // where in held the numbers of a cell begin, -1 where it has none; open makes room for them
    at(key) {
      const i = find(key);
      return keys[i] === key ? i * size : -1;
    },
    open(key) {
      const i = find(key);
      if (keys[i] === key) return i * size;
      if (used > 0.8 * last) return -1;
      used++;
      keys[i] = key;
      return i * size;
    },
  };
}

// ------------------------------------------------------------------ the neck

// Draws the skin of her forelegs in toward their bones, and shortens the short hair on them and lays it back. position: the skin's, at the bind pose,
// changed in place, as is hair; normal: the skin's.
function slender(skeleton, position, normal, skinIndex, skinWeight, hair) {
  const { thick, wide, from, foot: below, paw, hair: keep, back, lies } = COAT.foreleg;
  const rest = restWorld(skeleton);
  for (const side of ['L', 'R']) {
    const upper = skeleton.index[`forearm${side}`];
    const lower = skeleton.index[`frontPaw${side}`];
    const elbow = rest[`forearm${side}`];
    const wrist = rest[`frontPaw${side}`];
    const way = [0, 1, 2].map((k) => wrist[k] - elbow[k]);
    const long = way[0] * way[0] + way[1] * way[1] + way[2] * way[2];
    for (let v = 0; v < position.length / 3; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === upper || skinIndex[v * 4 + k] === lower) w += skinWeight[v * 4 + k];
      if (w < 0.01) continue;
      const p = [0, 1, 2].map((k) => position[v * 3 + k] - elbow[k]);
      const t = Math.max(0, (p[0] * way[0] + p[1] * way[1] + p[2] * way[2]) / long);
      const much = w * smooth(from[0], from[1], t);
      const foot = smooth(below[0], below[1], t);
      const on = Math.min(1, t);
      for (let k = 0; k < 3; k++) position[v * 3 + k] = elbow[k] + way[k] * on + (p[k] - way[k] * on) * mix(1, mix(k < 2 ? thick : wide, k < 2 ? paw : 1, foot), much);
      if (hair.loose[v] > 0 || hair.wavy[v] > 0) continue;
      hair.lay[v * 4 + 3] *= mix(1, keep, much);
      const [nx, ny] = [normal[v * 3], normal[v * 3 + 1]];
      const d = back[0] * nx + back[1] * ny;
      const turn = lies * much * (1 - foot);
      let l = 0;
      for (let k = 0; k < 3; k++) {
        hair.lay[v * 4 + k] = mix(hair.lay[v * 4 + k], (k < 2 ? back[k] : 0) - normal[v * 3 + k] * d, turn);
        l += hair.lay[v * 4 + k] ** 2;
      }
      for (let k = 0; k < 3; k++) hair.lay[v * 4 + k] /= Math.sqrt(l) || 1;
    }
  }
}

// Lets the skin stand out to both sides about a place. position: the skin's, at the bind pose, changed in place; share: how far it may move each
// vertex, 0 to 1.
function broaden(position, share, place) {
  for (let v = 0; v < position.length / 3; v++) if (share[v]) position[v * 3 + 2] += Math.sign(position[v * 3 + 2]) * place.by * share[v] * nearTo(position, v, place);
}
// how near vertex v lies to such a place, 0 to 1
function nearTo(position, v, { at, reach, from }) {
  const x = (position[v * 3] - at[0]) / reach[0];
  const y = (position[v * 3 + 1] - at[1]) / reach[1];
  return Math.exp(-x * x - y * y) * smooth(from[0], from[1], Math.abs(position[v * 3 + 2]));
}

// The line of her tail in the bind pose, from its root to its end: for a place beside it how far off the line that is, the nearest place on it, the way
// it runs there and how far down it that lies, 0 to 1 from its second joint on.
function tailLine(skeleton) {
  const rest = restWorld(skeleton);
  const tip = skeleton.dims.tailTip;
  const line = [rest.tail1, rest.tail2, rest.tail3, [rest.tail3[0] + tip[0], rest.tail3[1] + tip[1], 0]];
  const far = [0, 1, 2].map((k) => Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]));
  return (x, y, z) => {
    const best = { off: Infinity, at: null, way: null, along: 0 };
    for (let k = 0; k < 3; k++) {
      const a = line[k];
      const way = [(line[k + 1][0] - a[0]) / far[k], (line[k + 1][1] - a[1]) / far[k], 0];
      const t = Math.min(far[k], Math.max(0, (x - a[0]) * way[0] + (y - a[1]) * way[1]));
      const at = [a[0] + way[0] * t, a[1] + way[1] * t, 0];
      const off = Math.hypot(x - at[0], y - at[1], z);
      if (off < best.off) Object.assign(best, { off, at, way, along: k ? ((k - 1) * far[1] + t) / (far[1] + far[2]) : 0 });
    }
    return best;
  };
}

// The forms that stood for the long hair of her tail go from its skin, which lies round its bones from the second joint on and runs to a point at
// its end. position: as above.
function roundTail(skeleton, position, skinIndex) {
  const { skin, from } = COAT.tail;
  const line = tailLine(skeleton);
  const bones = [skeleton.index.tail2, skeleton.index.tail3];
  for (let v = 0; v < position.length / 3; v++) {
    if (!bones.includes(skinIndex[v * 4])) continue;
    const p = [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]];
    const { off, at, along } = line(...p);
    if (along <= 0 || off < 0.001) continue;
    const thick = along < from ? mix(skin[0], skin[1], along / from) : mix(skin[1], skin[2], (along - from) / (1 - from));
    const by = mix(1, thick / off, smooth(0, 0.15, along));
    for (let k = 0; k < 3; k++) position[v * 3 + k] = at[k] + (p[k] - at[k]) * by;
  }
}

// Her collar as a mesh in the bind pose: points, each { at, out (its normal), tone, part }, and its faces, three points each. A ribbon that lies on the
// neck, round, where the modelled hoop has corners, and wider downward as the neck is; on it a buckle, and through it a ring. ring: bandRing of
// shape.js; sides: one of COAT.sides.
function collarOf(ring, sides) {
  const { wider, thick } = COAT.collar;
  const points = [];
  const faces = [];
  // the band's frame at an angle round it from her throat, so high up it: the place on its face, and the ways out, along and up
  const on = (angle, high) => {
    const rx = COLLAR.rx - wider * high;
    const rz = COLLAR.rz - wider * high;
    const [cs, sn] = [Math.cos(angle), Math.sin(angle)];
    const l = Math.hypot(cs / rx, sn / rz);
    const [f, g] = [cs / rx / l, sn / rz / l];
    const w = Math.hypot(1, wider);
    return {
      at: [ring.c[0] + ring.a[0] * high + ring.b[0] * rx * cs, ring.c[1] + ring.a[1] * high + ring.b[1] * rx * cs, rz * sn],
      out: [(ring.b[0] * f + ring.a[0] * wider) / w, (ring.b[1] * f + ring.a[1] * wider) / w, g / w],
      along: [-ring.b[0] * g, -ring.b[1] * g, f],
      up: [(ring.a[0] - ring.b[0] * f * wider) / w, (ring.a[1] - ring.b[1] * f * wider) / w, (-g * wider) / w],
      far: Math.hypot(rx * sn, rz * cs),
    };
  };
  const put = (at, out, tone, part) => {
    const l = Math.hypot(...out);
    points.push({ at, out: out.map((x) => x / l), tone, part });
  };
  // rows of points joined to a surface that faces the way they turn in; round: the last row meets the first
  const join = (first, rows, across, round, closed) => {
    for (let i = 0; i < (round ? rows : rows - 1); i++) for (let k = 0; k < (closed ? across : across - 1); k++) {
      const a = first + i * across + k;
      const b = first + i * across + ((k + 1) % across);
      const c = first + ((i + 1) % rows) * across + k;
      const d = first + ((i + 1) % rows) * across + ((k + 1) % across);
      faces.push(b, a, d, a, c, d);
    }
  };
  // from the back of its upper edge over its face to the back of its lower one, which hair hides on the smallest
  const rows = sides === COAT.sides.low ? 3 : 4;
  for (let i = 0; i < sides.band; i++) for (let k = 0; k < rows; k++) {
    const { at, out, up } = on((2 * Math.PI * i) / sides.band, k < 2 ? COLLAR.half : -COLLAR.half);
    const back = k === 0 || k === 3;
    put(at.map((x, q) => x - (back ? thick * out[q] : 0)), back ? up.map((x) => (k ? -x : x)) : out, 'collar', PART.band);
  }
  join(0, sides.band, rows, true, false);
  // the buckle lies round the band: a box with its long edges cut away, narrower at its waist and its ends
  const buckle = COAT.buckle;
  const [stations, over] = sides.buckle;
  const along = stations === buckle.along.length ? buckle.along : stations === 2 ? [[-1, 0.92, 1], [1, 0.92, 1]] : [buckle.along[0], buckle.along[1], buckle.along[6], buckle.along[7]];
  const cut = over === 6 ? [[1, -0.1, 1, 0], [1, 0.55, 0.85, 0.5], [0.8, 1, 0.3, 0.95], [-0.8, 1, -0.3, 0.95], [-1, 0.55, -0.85, 0.5], [-1, -0.1, -1, 0]] : [[1, -0.1, 0.9, 0.3], [0.86, 1, 0.5, 0.85], [-0.86, 1, -0.5, 0.85], [-1, -0.1, -0.9, 0.3]];
  let first = points.length;
  for (const [s, high, deep] of along) for (const [h, t, u, o] of cut) {
    const f = on((buckle.at * Math.PI) / 180 + (s * buckle.long) / on((buckle.at * Math.PI) / 180, 0).far, h * high * buckle.high);
    const end = Math.abs(s) === 1 ? Math.sign(s) * 0.8 : 0;
    put(f.at.map((x, q) => x + f.out[q] * t * deep * buckle.thick), f.out.map((x, q) => x * o + f.up[q] * u + f.along[q] * end), 'plastic', PART.fitting);
  }
  join(first, along.length, cut.length, false, false);
  for (const [end, turn] of [[first, 0], [points.length - cut.length, 1]]) for (let k = 1; k < cut.length - 1; k++) faces.push(end, end + k + turn, end + k + 1 - turn);
  if (!sides.ring) return { points, faces };
  // the ring hangs from the upper half of the band and stands out before it
  const { at: where, across, wire, under, swing, turn } = COAT.ring;
  const f = on((where * Math.PI) / 180, COLLAR.half - under);
  const [cs, sn] = [Math.cos((swing * Math.PI) / 180), Math.sin((swing * Math.PI) / 180)];
  const down = f.up.map((x, q) => -x * cs + f.out[q] * sn);
  const face = f.up.map((x, q) => x * sn + f.out[q] * cs);
  const [ct, st] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const ahead = face.map((x, q) => x * ct + f.along[q] * st);
  const side = face.map((x, q) => -x * st + f.along[q] * ct);
  const reach = (across - wire) / 2;
  first = points.length;
  const [round, tube] = sides.ring;
  for (let i = 0; i < round; i++) for (let k = 0; k < tube; k++) {
    const [ca, sa] = [Math.cos((2 * Math.PI * i) / round), Math.sin((2 * Math.PI * i) / round)];
    const [cb, sb] = [Math.cos((2 * Math.PI * k) / tube), Math.sin((2 * Math.PI * k) / tube)];
    const way = down.map((x, q) => x * ca + ahead[q] * sa);
    const out = way.map((x, q) => x * cb + side[q] * sb);
    put(f.at.map((x, q) => x + down[q] * reach + way[q] * reach + (out[q] * wire) / 2), out, 'steel', PART.fitting);
  }
  join(first, round, tube, true, true);
  return { points, faces };
}

// Fits the figure's neck to the fitted skull and lays her collar on it, in steps. The skull is a closed body: the skin of the old head that comes
// near it is drawn in and moves with the skull's bones there, what was her face and her chin goes, and the edge that is left open is carried on
// into the skull, so that the neck runs into the head whatever its shape. skin: skinOf of strand-head.js. Returns the skin she wears from then on,
// with own arrays (name: [array, numbers a vertex]), its triangles, those of them that may grow hair, the hair of every vertex (hairSteps), and
// over, how far a vertex stands off the fitted skin (m, minus inside it), and under, the layers of fitted strands there.
export function* neckSteps(figure, skin) {
  const hair = yield* hairSteps(figure);
  const { skeleton, tier } = figure.source;
  const { index, surface } = figure.layout;
  const g = figure.mesh.geometry;
  const from = (name) => g.attributes[name].array;
  const position = Array.from(from('position'));
  const normal = Array.from(from('normal'));
  const skinIndex = Array.from(from('skinIndex'));
  const skinWeight = Array.from(from('skinWeight'));
  const n = position.length / 3;
  slender(skeleton, position, normal, skinIndex, skinWeight, hair);
  const { head: headBone, jaw } = skeleton.index;
  const turn = jawTurn(skeleton);
  const { rest, normal: skinNormal, ear, cover, eyes } = skin;
  yield 0;
  // the skull alone: an ear hangs beside the neck and is no part of it
  const skull = [];
  const middle = [0, 0, 0];
  for (let i = 0; i < ear.length; i++) {
    if (Math.abs(ear[i]) > 0.05) continue;
    skull.push(i);
    for (let k = 0; k < 3; k++) middle[k] += rest[i * 3 + k];
  }
  for (let k = 0; k < 3; k++) middle[k] /= skull.length || 1;
  let round = 0;
  let lowest = Infinity;
  for (const i of skull) {
    round = Math.max(round, Math.hypot(rest[i * 3] - middle[0], rest[i * 3 + 1] - middle[1], rest[i * 3 + 2] - middle[2]));
    lowest = Math.min(lowest, rest[i * 3 + 1]);
  }
  let roots = Infinity; // how far back the roots of her ears reach
  for (let i = 0; i < ear.length; i++) if (Math.abs(ear[i]) > 0.05 && Math.abs(ear[i]) < 0.3) roots = Math.min(roots, rest[i * 3]);
  // whether a place outside the skull lies behind it
  const [above, beside, before] = COAT.behind;
  const behind = (x, y, z) => {
    if (y < lowest) return true;
    let back = Infinity;
    for (let q = 0; q < skull.length; q++) {
      const s = skull[q] * 3;
      if (rest[s] < back && Math.abs(rest[s + 1] - y) < above && Math.abs(rest[s + 2] - z) < beside) back = rest[s];
    }
    return x < (back === Infinity ? roots : back) + before;
  };
  const over = new Array(n).fill(1);
  const under = new Array(n).fill(0);
  const nearest = new Int32Array(n).fill(-1);
  const chin = new Float32Array(n);
  const mine = new Uint8Array(n); // a vertex of the old head or of the body
  const HEAD_SKIN = SURFACES.indexOf('head');
  const BODY = SURFACES.indexOf('body');
  for (let t = 0; t < surface.length; t++) if (surface[t] === HEAD_SKIN || surface[t] === BODY) for (let k = 0; k < 3; k++) mine[index[t * 3 + k]] = 1;
  roundTail(skeleton, position, skinIndex);
  const p = [0, 0, 0];
  const m = [0, 0, 0];
  const [near, most, gone] = COAT.neck;
  const placed = new Float32Array(position.length); // at rest
  for (let v = 0; v < n; v++) {
    if (!mine[v]) continue;
    // at rest the old jaw is shut, and there the neck is fitted; from then on only the fitted skin says what moves with the jaw
    for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === jaw) {
      chin[v] += skinWeight[v * 4 + k];
      skinIndex[v * 4 + k] = headBone;
    }
    for (let k = 0; k < 3; k++) {
      p[k] = position[v * 3 + k];
      m[k] = normal[v * 3 + k];
    }
    turn.rest(chin[v], p, m, null);
    for (let k = 0; k < 3; k++) {
      placed[v * 3 + k] = position[v * 3 + k] = p[k];
      normal[v * 3 + k] = m[k];
    }
    if (Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]) > round + gone) continue;
    let best = Infinity;
    let i = 0;
    for (let q = 0; q < skull.length; q++) {
      const s = skull[q] * 3;
      const x = p[0] - rest[s];
      if (x * x >= best) continue;
      const y = p[1] - rest[s + 1];
      const z = p[2] - rest[s + 2];
      const d = x * x + y * y + z * z;
      if (d < best) {
        best = d;
        i = skull[q];
      }
    }
    if ((v & 15) === 15) yield v / n;
    nearest[v] = i;
    const at = i * 3;
    const d = Math.sqrt(best);
    const inside = (p[0] - rest[at]) * skinNormal[at] + (p[1] - rest[at + 1]) * skinNormal[at + 1] + (p[2] - rest[at + 2]) * skinNormal[at + 2] < 0;
    under[v] = cover[i];
    const close = inside ? 1 : 1 - smooth(near, gone, d);
    if (close <= 0) {
      over[v] = d;
      continue;
    }
    if (inside) {
      // no nearer the fitted skin than this from within, or it would show through
      if (d < COAT.deep) for (let a = 0; a < 3; a++) p[a] = rest[at + a] - skinNormal[at + a] * COAT.deep;
      over[v] = -Math.max(COAT.deep, d);
    } else {
      const by = most * close;
      const k = by / Math.max(d, 1e-5);
      for (let a = 0; a < 3; a++) p[a] += (rest[at + a] - p[a]) * k;
      over[v] = d - by;
    }
    // the closer the two lie, the more it takes that skin's own way too
    let l = 0;
    for (let a = 0; a < 3; a++) {
      m[a] = mix(m[a], skinNormal[at + a], close * 0.8);
      l += m[a] * m[a];
    }
    l = Math.sqrt(l) || 1;
    blend(skinIndex, skinWeight, v, skin.skinIndex, skin.skinWeight, i, close);
    for (let a = 0; a < 3; a++) {
      placed[v * 3 + a] = position[v * 3 + a] = p[a];
      normal[v * 3 + a] = m[a] / l;
    }
  }
  const ring = bandRing(skeleton);
  for (let v = 0; v < n; v++) {
    const full = mine[v] ? COLLAR.back * fullAt(ring, position[v * 3], position[v * 3 + 1], position[v * 3 + 2]) : 0;
    for (let k = 0; k < 2 && full > 0; k++) placed[v * 3 + k] = position[v * 3 + k] -= ring.b[k] * full;
    over[v] += full;
  }
  for (let v = 0; v < n; v++) {
    const by = mine[v] ? COAT.collar.roll.by * rollAt(ring, position[v * 3], position[v * 3 + 1], position[v * 3 + 2]) : 0;
    for (let k = 0; k < 3 && by > 0; k++) placed[v * 3 + k] = position[v * 3 + k] += normal[v * 3 + k] * by;
  }
  // where it runs in under the skull it stays: its edge would come out from under that
  broaden(position, Float32Array.from(mine, (own, v) => own * smooth(COAT.beneath.off[0], COAT.beneath.off[1], over[v])), COAT.beneath);
  // and the black hair there stands out and is long enough to close the room between her neck and her ear
  const { hair: fill, way } = COAT.beneath;
  for (let v = 0; v < n; v++) {
    if (!mine[v]) continue;
    placed[v * 3 + 2] = position[v * 3 + 2];
    const much = hair.lay[v * 4 + 3] > 0 ? smooth(0.4, 0.8, nearTo(position, v, COAT.beneath)) * smooth(0.2, 0.05, hair.tone[v * 3]) : 0;
    if (much <= 0) continue;
    hair.lay[v * 4 + 3] = mix(hair.lay[v * 4 + 3], Math.max(hair.lay[v * 4 + 3], fill), much);
    let l = 0;
    for (let k = 0; k < 3; k++) {
      hair.lay[v * 4 + k] = mix(hair.lay[v * 4 + k], way[k] * (k === 2 ? Math.sign(position[v * 3 + 2]) : 1), much);
      l += hair.lay[v * 4 + k] ** 2;
    }
    for (let k = 0; k < 3; k++) hair.lay[v * 4 + k] /= Math.sqrt(l) || 1;
  }
  yield 1;
  // black under the flaps of her ears: 0 to 1 at every corner
  const dark = new Array(n).fill(0);
  const rim = new Float32Array(n);
  const nape = new Uint8Array(n); // a corner at the back of her skull
  const flap = COAT.ears;
  const [ahead, high] = COAT.jowl;
  // how black it is under the flaps at a place of the bind space
  const blackAt = (x, y, z) => {
    const patch = (down, side) => smooth(0, flap.soft, y - eyes[1] + down) * smooth(0, flap.soft, z - side);
    return Math.max(patch(flap.down, flap.side), patch(flap.low, flap.out)) * smooth(0, flap.soft, x - roots + flap.behind);
  };
  for (let v = 0; v < n; v++) {
    if (!mine[v]) continue;
    const [x, y, z] = [placed[v * 3], placed[v * 3 + 1], Math.abs(placed[v * 3 + 2])];
    const d = blackAt(x, y, z);
    const [px, py] = [x - ring.c[0], y - ring.c[1]];
    const front = px * ring.b[0] + py * ring.b[1];
    // the skin of the nape is as dark as the back of her skull where it meets that: few hairs of either cover it there
    const i = nearest[v] * 3;
    const back = i >= 0 ? smooth(0, -0.3, skinNormal[i]) * smooth(-0.6, -0.3, skinNormal[i + 1]) * smooth(ahead[0], 0, front) : 0;
    rim[v] = smooth(flap.rim[1], flap.rim[0], over[v]) * back;
    nape[v] = back > 0.5 ? 1 : 0;
    dark[v] = d;
    // what lay at the cheek and the lip of the old head lies on her throat now
    const pale = smooth(ahead[0], ahead[1], front) * smooth(high[1], high[0], px * ring.a[0] + py * ring.a[1]);
    for (let k = 0; k < 3; k++) hair.tone[v * 3 + k] = mix(mix(hair.tone[v * 3 + k], LIN.white[k], pale), flap.colour[k], d);
  }
  // what stays of the old head: fur that is no chin, outside the fitted skin or within the sleeve's reach of what is
  const open = [];
  for (let v = 0; v < n; v++) if (mine[v] && over[v] > -0.002) open.push(v * 3);
  const held = new Uint8Array(n);
  const reach = COAT.sleeve * COAT.sleeve;
  for (let v = 0; v < n; v++) {
    if (!mine[v] || !(hair.lay[v * 4 + 3] > 0) || chin[v] > COAT.chin) continue;
    if (nearest[v] >= 0 && !behind(placed[v * 3], placed[v * 3 + 1], placed[v * 3 + 2])) continue;
    held[v] = over[v] > -0.002 ? 1 : 0;
    for (let q = 0; q < open.length && !held[v]; q++) {
      const x = placed[v * 3] - placed[open[q]];
      const y = placed[v * 3 + 1] - placed[open[q] + 1];
      const z = placed[v * 3 + 2] - placed[open[q] + 2];
      if (x * x + y * y + z * z < reach) held[v] = 1;
    }
    if ((v & 63) === 63) yield 1;
  }
  // by place, since a seam of the coat's image has two vertices at one place
  const spot = new Map();
  const place = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const key = `${Math.round(placed[v * 3] * 2e4)},${Math.round(placed[v * 3 + 1] * 2e4)},${Math.round(placed[v * 3 + 2] * 2e4)}`;
    if (!spot.has(key)) spot.set(key, v);
    place[v] = spot.get(key);
  }
  yield 1;
  // a scrap cut off from the rest of the old neck goes too
  const root = Int32Array.from({ length: n }, (_, v) => v);
  const top = (v) => {
    while (root[v] !== v) v = root[v] = root[root[v]];
    return v;
  };
  const old = [];
  for (let t = 0; t < surface.length; t++) if (surface[t] === HEAD_SKIN && held[index[t * 3]] && held[index[t * 3 + 1]] && held[index[t * 3 + 2]]) old.push(t);
  for (const t of old) for (let k = 1; k < 3; k++) root[top(place[index[t * 3 + k]])] = top(place[index[t * 3]]);
  const share = new Int32Array(n);
  for (const t of old) share[top(place[index[t * 3]])]++;
  const main = share.indexOf(Math.max(...share));
  const neck = new Set(old.filter((t) => top(place[index[t * 3]]) === main));
  const faces = [];
  const collar = SURFACES.indexOf('collar');
  const furry = []; // of the faces above, those that may grow hair
  for (let t = 0; t < surface.length; t++) {
    const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    if (surface[t] !== BODY && surface[t] !== collar && !neck.has(t)) continue;
    if (surface[t] !== collar) furry.push(faces.length / 3);
    faces.push(a, b, c);
  }
  yield 1;
  // The edges left open: a side of one triangle only
  const sides = new Map();
  for (const f of furry) for (let k = 0; k < 3; k++) {
    const a = faces[f * 3 + k];
    const b = faces[f * 3 + ((k + 1) % 3)];
    const [x, y] = place[a] < place[b] ? [place[a], place[b]] : [place[b], place[a]];
    if (x === y) continue;
    const key = x * n + y;
    if (sides.has(key)) sides.set(key, null);
    else sides.set(key, [a, b]);
  }
  yield 1;
  // each is carried on to a point under the fitted skin
  const arrays = {};
  for (const name of ['color', 'dogLook', 'dogFlow', 'uv']) arrays[name] = [Array.from(from(name)), g.attributes[name].itemSize];
  Object.assign(arrays, { position: [position, 3], normal: [normal, 3], skinIndex: [skinIndex, 4], skinWeight: [skinWeight, 4] });
  const grown = { lay: [Array.from(hair.lay), 4], loose: [Array.from(hair.loose), 1], region: [Array.from(hair.region), 1], tone: [Array.from(hair.tone), 3], wavy: [Array.from(hair.wavy), 1], trunk: [Array.from(hair.trunk), 1] };
  let count = n;
  const copy = (v) => {
    for (const [array, size] of [...Object.values(arrays), ...Object.values(grown)]) for (let k = 0; k < size; k++) array.push(array[v * size + k]);
    // painted by its vertices: what the coat's painter works out for a place in here is lips and mouth; the 1 says that it lies among hair (figure.js)
    arrays.dogLook[0].splice(count * 4, 3, PART.plain, 1, 0.9);
    for (let k = 0; k < 3; k++) arrays.color[0][count * 3 + k] = mix(hair.tone[v * 3 + k], flap.colour[k], v < n ? rim[v] : 0);
    over.push(over[v]);
    under.push(under[v]);
    dark.push(dark[v]);
    return count++;
  };
  const outer = new Map();
  const inner = new Map();
  const plain = (v) => {
    if (!outer.has(v)) outer.set(v, copy(v));
    return outer.get(v);
  };
  const carried = (v) => {
    if (inner.has(v)) return inner.get(v);
    const c = copy(v);
    const i = nearest[v];
    // where the fitted skin folds over and faces inward (at the roots of her ears), the way in is the way to the skull's middle
    const out = [0, 1, 2].map((k) => rest[i * 3 + k] - middle[k]);
    const far = Math.hypot(...out) || 1;
    const outward = out.reduce((sum, x, k) => sum + (x / far) * skinNormal[i * 3 + k], 0) > COAT.fold;
    for (let k = 0; k < 3; k++) position[c * 3 + k] = rest[i * 3 + k] - (outward ? skinNormal[i * 3 + k] : out[k] / far) * COAT.into;
    blend(skinIndex, skinWeight, c, skin.skinIndex, skin.skinWeight, i, 1);
    over[c] = -COAT.into;
    under[c] = cover[i];
    inner.set(v, c);
    return c;
  };
  const edge = new Uint8Array(n);
  for (const side of sides.values()) {
    if (!side) continue;
    const [a, b] = side;
    if (nearest[a] < 0 || nearest[b] < 0 || Math.max(over[a], over[b]) > gone || Math.max(over[a], over[b]) < -COAT.deep) continue;
    edge[place[a]] = edge[place[b]] = 1;
    furry.push(faces.length / 3, faces.length / 3 + 1);
    faces.push(plain(b), plain(a), carried(a), plain(b), carried(a), carried(b));
  }
  for (const f of furry) {
    const three = [faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]];
    // at the nape the painter knows what is black and what is white
    if (three.every((v) => v < n && nape[v] && dark[v] < 0.02)) continue;
    if (three.some((v) => v < n) && three.some((v) => v < n && (edge[place[v]] || chin[v] > 0.02 || dark[v] > 0.02))) three.forEach((v, k) => (faces[f * 3 + k] = v < n ? plain(v) : v));
  }
  yield 1;
  // The collar anew
  const neckBone = skeleton.index.neck;
  const look = arrays.dogLook[0];
  // no locks are cut out of the skin's edge where strands grow: they would be holes in it
  for (let v = 0; v < count; v++) if (look[v * 4] === PART.fur) look[v * 4 + 2] = 0;
  const pattern = look.findIndex((x, k) => k % 4 === 0 && x === PART.band) / 4;
  // the hoop itself becomes skin, and closes the neck behind the ribbon
  for (let v = 0; v < n; v++) {
    if (look[v * 4] !== PART.band) continue;
    mine[v] = 1;
    look.splice(v * 4, 3, PART.plain, 1, 0.9);
    arrays.color[0].splice(v * 3, 3, ...hair.tone.subarray(v * 3, v * 3 + 3));
  }
  const made = collarOf(ring, COAT.sides[tier]);
  const strap = count;
  for (const { at, out, tone, part } of made.points) {
    const v = copy(pattern);
    position.splice(v * 3, 3, ...at);
    normal.splice(v * 3, 3, ...out);
    arrays.color[0].splice(v * 3, 3, ...LIN[tone]);
    look.splice(v * 4, 4, part, tone === 'steel' ? COAT.ring.metal : 0, TONES[tone].r, 1);
    skinIndex.splice(v * 4, 4, neckBone, neckBone, neckBone, neckBone);
    skinWeight.splice(v * 4, 4, 1, 0, 0, 0);
  }
  for (const v of made.faces) faces.push(strap + v);
  yield 1;
  // and the skin under it lies close behind and moves with it: the folds of the model there would open as dark slits where her neck stretches
  const sunk = new Set(inner.values());
  const bandBone = [neckBone, neckBone, neckBone, neckBone];
  const whole = [1, 0, 0, 0];
  for (let v = 0; v < count; v++) {
    if (look[v * 4] >= PART.band || (v < n && !mine[v]) || sunk.has(v)) continue;
    const at = v * 3;
    const high = (position[at] - ring.c[0]) * ring.a[0] + (position[at + 1] - ring.c[1]) * ring.a[1];
    // the skin next to it goes with the band as well, less the farther off: the chest would come through it when she bends her neck, and the hair
    // over its upper edge would slide off it
    const rb = (position[at] - ring.c[0]) * ring.b[0] + (position[at + 1] - ring.c[1]) * ring.b[1];
    const back = high < 0 ? smooth(0.1, -0.6, rb / (Math.hypot(rb, position[at + 2]) || 1)) : 0;
    const share = 1 - smooth(0.001, mix(COAT.collar.lead[0], COAT.collar.lead[1], back), Math.abs(high) - COLLAR.half);
    if (share <= 0) continue;
    const wide = COAT.collar.wider * Math.max(-COLLAR.half - 0.001, Math.min(COLLAR.half, high));
    let by = COAT.collar.under / Math.max(0.1, Math.hypot(rb / (COLLAR.rx - wide), position[at + 2] / (COLLAR.rz - wide)));
    if (by < 0.55) continue;
    if (high > COLLAR.half + 0.001) {
      blend(skinIndex, skinWeight, v, bandBone, whole, 0, share);
      continue;
    }
    if (share < 1) by = mix(1, Math.min(1, by), share);
    const far = Math.hypot(rb, position[at + 2]) || 1;
    // and it faces as the band does by the same share: over her withers it faces up
    const way = [(ring.b[0] * rb) / far, (ring.b[1] * rb) / far, position[at + 2] / far].map((x, k) => mix(normal[at + k], x, share));
    const long = Math.hypot(...way) || 1;
    for (let k = 0; k < 3; k++) normal[at + k] = way[k] / long;
    for (let k = 0; k < 2; k++) position[at + k] += ring.b[k] * rb * (by - 1);
    position[at + 2] *= by;
    // the roll behind it leans on it: more of that goes along than is drawn in
    blend(skinIndex, skinWeight, v, bandBone, whole, 0, mix(share, Math.sqrt(share), back));
  }
  // behind it her neck widens evenly into her shoulders
  const { to, by: wider, round: about } = COAT.collar.widens;
  for (let v = 0; v < count; v++) {
    if (look[v * 4] >= PART.band || (v < n && !mine[v]) || sunk.has(v)) continue;
    const at = v * 3;
    const [px, py] = [position[at] - ring.c[0], position[at + 1] - ring.c[1]];
    const low = -px * ring.a[0] - py * ring.a[1] - COLLAR.half;
    if (low < -0.001 || low > to - COLLAR.half) continue;
    const rb = px * ring.b[0] + py * ring.b[1];
    const wide = Math.hypot(rb / COLLAR.rx, position[at + 2] / COLLAR.rz);
    const by = ((1 + (wider * low) / (to - COLLAR.half)) / wide - 1) * smooth(about[0], about[1], rb / (Math.hypot(rb, position[at + 2]) || 1));
    if (!(by > 0)) continue;
    for (let k = 0; k < 2; k++) position[at + k] += ring.b[k] * rb * by;
    position[at + 2] *= 1 + by;
  }
  yield 1;
  faceOut(ring, position, normal, faces, furry);
  yield 1;
  // back to the pose the figure was made in, where the jaw hangs open
  for (let v = 0; v < count; v++) {
    if (v < n && !mine[v]) continue;
    let share = 0;
    for (let k = 0; k < 4; k++) if (skinIndex[v * 4 + k] === jaw) share += skinWeight[v * 4 + k];
    for (let k = 0; k < 3; k++) {
      p[k] = position[v * 3 + k];
      m[k] = normal[v * 3 + k];
    }
    turn.back(share, p, m, null);
    for (let k = 0; k < 3; k++) {
      position[v * 3 + k] = p[k];
      normal[v * 3 + k] = m[k];
    }
  }
  yield 1;
  const typed = (set) => Object.fromEntries(Object.entries(set).map(([name, [array, size]]) => [name, [name === 'skinIndex' ? new Uint16Array(array) : name === 'region' ? new Uint8Array(array) : new Float32Array(array), size]]));
  const own = typed(grown);
  return {
    attributes: typed(arrays), index: new (count > 65535 ? Uint32Array : Uint16Array)(faces), furry,
    hair: { lay: own.lay[0], loose: own.loose[0], region: own.region[0], tone: own.tone[0], wavy: own.wavy[0], trunk: own.trunk[0] }, over: new Float32Array(over), under: new Float32Array(under), dark: new Float32Array(dark), blackAt,
  };
}

// The skin of her throat faces the way it lies: near the skull it has taken over that one's, and hair would grow into it. So does that behind her
// collar, where it widens: hair would stand up off it. ring: bandRing; position, normal: the skin's; faces: its triangles, furry: those of them that
// may grow hair.
function faceOut(ring, position, normal, faces, furry) {
  const much = new Map(); // by vertex
  const sum = new Map(); // by place
  const key = (v) => `${Math.round(position[v * 3] * 2e4)},${Math.round(position[v * 3 + 1] * 2e4)},${Math.round(position[v * 3 + 2] * 2e4)}`;
  const [from, to] = COAT.facing;
  const { to: wide, round } = COAT.collar.widens;
  for (const f of furry) {
    const [a, b, c] = [faces[f * 3] * 3, faces[f * 3 + 1] * 3, faces[f * 3 + 2] * 3];
    const x = position[a] - ring.c[0];
    const y = position[a + 1] - ring.c[1];
    const high = x * ring.a[0] + y * ring.a[1];
    if (high < 0 ? high < -2 * wide : x * ring.b[0] + y * ring.b[1] < -0.05) continue;
    const [u, v] = [b, c].map((q) => [0, 1, 2].map((k) => position[q + k] - position[a + k]));
    const out = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const q of [a, b, c]) {
      const place = key(q / 3);
      if (!sum.has(place)) sum.set(place, [0, 0, 0]);
      const all = sum.get(place);
      for (let k = 0; k < 3; k++) all[k] += out[k];
      const [px, py] = [position[q] - ring.c[0], position[q + 1] - ring.c[1]];
      const [up, ahead] = [px * ring.a[0] + py * ring.a[1], px * ring.b[0] + py * ring.b[1]];
      const back = smooth(round[0], round[1], ahead / (Math.hypot(ahead, position[q + 2]) || 1));
      const behind = back * smooth(-0.006, -0.012, up) * smooth(-1.6 * wide, -wide, up);
      much.set(q / 3, Math.max(behind, smooth(from[0], from[1], up) * smooth(to[0], to[1], ahead)));
    }
  }
  for (const [v, share] of much) {
    if (share <= 0) continue;
    const all = sum.get(key(v));
    const l = Math.hypot(...all) || 1;
    const m = all.map((x, k) => mix(normal[v * 3 + k], x / l, share));
    const long = Math.hypot(...m) || 1;
    for (let k = 0; k < 3; k++) normal[v * 3 + k] = m[k] / long;
  }
}

const bone8 = new Int16Array(8);
const share8 = new Float64Array(8);
// Mixes the bones of vertex b of one skin into those of vertex a of another by t, keeping the four heaviest.
function blend(SI, SW, a, si, sw, b, t) {
  let used = 0;
  for (let from = 0; from < 2; from++) for (let k = 0; k < 4; k++) {
    const bone = from ? si[b * 4 + k] : SI[a * 4 + k];
    const w = from ? sw[b * 4 + k] * t : SW[a * 4 + k] * (1 - t);
    if (!(w > 0)) continue;
    let q = 0;
    while (q < used && bone8[q] !== bone) q++;
    if (q === used) {
      bone8[used] = bone;
      share8[used++] = 0;
    }
    share8[q] += w;
  }
  let whole = 0;
  for (let k = 0; k < 4; k++) {
    let m = -1;
    for (let q = 0; q < used; q++) if (share8[q] > 0 && (m < 0 || share8[q] > share8[m])) m = q;
    SI[a * 4 + k] = m < 0 ? 0 : bone8[m];
    SW[a * 4 + k] = m < 0 ? 0 : share8[m];
    whole += SW[a * 4 + k];
    if (m >= 0) share8[m] = 0;
  }
  for (let k = 0; k < 4; k++) SW[a * 4 + k] /= whole || 1;
}

// ------------------------------------------------------------------ the hair at every vertex

// How much the hair at a place is that of the back of her neck, by COAT.collar.fine
function napeAt(ring, x, y, z) {
  const { round, over, under } = COAT.collar.fine;
  const [px, py] = [x - ring.c[0], y - ring.c[1]];
  const b = px * ring.b[0] + py * ring.b[1];
  const high = px * ring.a[0] + py * ring.a[1];
  const far = Math.hypot(b, z);
  return far > 0.09 || high > over[0] || high < under[0] ? 0 : smooth(round[0], round[1], b / (far || 1)) * smooth(over[0], over[1], high) * smooth(under[0], under[1], high);
}

// How much a place lies on the roll of hair behind that
function rollAt(ring, x, y, z) {
  const { over } = COAT.collar.roll;
  const [px, py] = [x - ring.c[0], y - ring.c[1]];
  const b = px * ring.b[0] + py * ring.b[1];
  const under = -px * ring.a[0] - py * ring.a[1];
  return under < over[0] || under > over[3] ? 0 : smooth(0.1, -0.5, b / (Math.hypot(b, z) || 1)) * smooth(over[0], over[1], under) * smooth(over[3], over[2], under);
}

// How far the nape goes back with the band at a place, 0 to 1: her back and her sides, near the band.
function fullAt(ring, x, y, z) {
  const [px, py] = [x - ring.c[0], y - ring.c[1]];
  const b = px * ring.b[0] + py * ring.b[1];
  return smooth(0.1, -0.6, b / (Math.hypot(b, z) || 1)) * smooth(COAT.collar.nape[1], COAT.collar.nape[0], Math.abs(px * ring.a[0] + py * ring.a[1]));
}

// What grows at every vertex of the figure: lay, the way it lies (a unit vector in the skin) and its length (m, 0 for bare skin); loose, 0 for
// lying hair to 1 for long; region, that of fur.js whose spring leans it; tone, the painted coat's colour (linear).
export function* hairSteps(figure) {
  const { skeleton, coat } = figure.source;
  const g = figure.mesh.geometry;
  const P = g.attributes.position.array;
  const N = g.attributes.normal.array;
  const LOOK = g.attributes.dogLook.array;
  const FLOW = g.attributes.dogFlow.array;
  const SI = g.attributes.skinIndex.array;
  const SW = g.attributes.skinWeight.array;
  const n = P.length / 3;
  const lay = new Float32Array(n * 4);
  const loose = new Float32Array(n);
  const region = new Uint8Array(n);
  const tone = new Float32Array(n * 3);
  const wavy = new Float32Array(n);
  const trunk = new Float32Array(n);
  const bears = COAT.trunk.bones.map((name) => skeleton.index[name]);
  const regions = boneRegions(skeleton);
  const line = tailLine(skeleton);
  const ring = bandRing(skeleton);
  const tail = ['tail1', 'tail2', 'tail3'].map((name) => skeleton.index[name]);
  const hair = [0, 0, 0, 0];
  const paint = [0, 0, 0, 0, 0];
  const bare = [];
  for (let i = 0; i < n; i++) {
    const x = P[i * 3];
    const y = P[i * 3 + 1];
    const z = P[i * 3 + 2];
    const part = Math.round(LOOK[i * 4]);
    hairAt(coat, x, y, z, part, hair);
    coatAt(coat, x, y, z, part, paint);
    for (let k = 0; k < 3; k++) tone[i * 3 + k] = paint[k];
    let most = 0;
    for (let k = 0; k < 4; k++) {
      if (SW[i * 4 + k] <= most) continue;
      most = SW[i * 4 + k];
      region[i] = regions[SI[i * 4 + k]];
    }
    if (!(hair[0] > 0 && paint[4] > 0.5)) {
      // the modelled hoop of the collar lies under the band's own hair
      if (part !== PART.band) bare.push(x, y, z);
      continue;
    }
    const zone = hair[3];
    lay[i * 4 + 3] = hair[0] * (COAT.trim[ZONES[zone]] || 1);
    loose[i] = LONG.has(zone) ? smooth(0.011, 0.02, hair[0]) : 0;
    wavy[i] = COAT.wavy[ZONES[zone]] || 0;
    if (COAT.trunk.zones.includes(ZONES[zone])) {
      let share = 0;
      let own = 0;
      for (let k = 0; k < 4; k++) {
        if (bears.includes(SI[i * 4 + k])) share += SW[i * 4 + k];
        else if (tail.includes(SI[i * 4 + k])) own += SW[i * 4 + k];
      }
      const { from, long, wavy: curly, tail: on } = COAT.trunk;
      trunk[i] = smooth(from[0], from[1], share + own) * (1 - (ZONES[zone] === 'nape' ? 1 : napeAt(ring, x, y, z)) * smooth(COAT.white[0], COAT.white[1], lum(paint[0], paint[1], paint[2])));
      lay[i * 4 + 3] = mix(lay[i * 4 + 3], mix(long, own > 0 ? mix(on.long[0], on.long[1], smooth(0.1, 0.5, line(x, y, z).along)) : 0, own), trunk[i]);
      wavy[i] = mix(wavy[i], mix(curly, on.wavy, own), trunk[i]);
      if (wavy[i] < 0.12) lay[i * 4 + 3] = mix(lay[i * 4 + 3], COAT.tufts.long * mix(1, COAT.tufts.ahead, smooth(-0.2, 0.7, N[i * 3])), (1 - trunk[i]) * smooth(COAT.white[0], COAT.white[1], lum(paint[0], paint[1], paint[2])));
    }
    const roll = rollAt(ring, x, y, z);
    lay[i * 4 + 3] += COAT.collar.roll.longer * roll;
    loose[i] = Math.max(loose[i], COAT.collar.roll.loose * roll);
    if ((i & 63) === 63) yield 0;
  }
  const [reach, least] = COAT.bare;
  for (let i = 0; i < n; i++) {
    if (lay[i * 4 + 3] === 0) continue;
    let near = reach * reach;
    for (let b = 0; b < bare.length; b += 3) {
      const dx = P[i * 3] - bare[b];
      const dy = P[i * 3 + 1] - bare[b + 1];
      const dz = P[i * 3 + 2] - bare[b + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < near) near = d;
    }
    lay[i * 4 + 3] *= smooth(0, reach, Math.sqrt(near));
    if (lay[i * 4 + 3] < least) lay[i * 4 + 3] = 0;
    // the coat's flow laid into the skin and drawn down by its own weight; where it stands on the skin the hair lies back along her
    const nx = N[i * 3];
    const ny = N[i * 3 + 1];
    const nz = N[i * 3 + 2];
    let fx = FLOW[i * 3];
    let fy = FLOW[i * 3 + 1] - mix(COAT.droop[0], COAT.droop[1], loose[i]);
    let fz = FLOW[i * 3 + 2];
    let own = 0; // how far it goes with her tail
    for (let k = 0; k < 4; k++) if (tail.includes(SI[i * 4 + k])) own += SW[i * 4 + k];
    if (own > 0) {
      const { way } = line(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      fx = mix(fx, way[0], own);
      fy = mix(fy, way[1] - COAT.tail.droop * loose[i], own);
      fz *= 1 - own;
    }
    if (trunk[i] > 0 && own < 0.5) {
      const [x, y, z] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      const { out, loin, over, line: runs, top } = COAT.parting;
      let at = 0;
      for (let k = 1; k < runs.length; k++) if (x >= runs[k - 1][0] && x < runs[k][0]) at = mix(runs[k - 1][1], runs[k][1], smooth(runs[k - 1][0], runs[k][0], x));
      const side = z - at;
      // the hair of her neck lies back from her skull
      const much = trunk[i] * smooth(top[0], top[1], y) * mix(1, 0.2, smooth(0.11, 0.14, x));
      const hers = side < 0 ? 0 : 1;
      fz += much * Math.tanh(side / over) * out[hers] * mix(loin[2 + hers], 1, smooth(loin[1], loin[0], x));
      const [wx, wz, reach, round] = COAT.whorl;
      const [rx, rz] = [x - wx, z - wz];
      const r = Math.hypot(rx, rz) || 1e-6;
      const near = much * Math.exp((-r * r) / (reach * reach));
      const [c, s] = [Math.cos(round), Math.sin(round)];
      fx = mix(fx, (rx * c - rz * s) / r, near);
      fy = mix(fy, 0, near);
      fz = mix(fz, (rz * c + rx * s) / r, near);
    }
    const back = (1 - loose[i]) * napeAt(ring, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    if (back > 0) {
      const { from, fan } = COAT.collar.fine;
      const under = (P[i * 3] - ring.c[0]) * ring.a[0] + (P[i * 3 + 1] - ring.c[1]) * ring.a[1] < 0;
      fz += back * fan[under ? 1 : 0] * Math.tanh((P[i * 3 + 2] - from[0]) / from[1]);
    }
    let d = fx * nx + fy * ny + fz * nz;
    fx -= nx * d;
    fy -= ny * d;
    fz -= nz * d;
    let l = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (l < 0.15) {
      d = -nx - 0.3 * ny;
      fx = -1 - nx * d;
      fy = -0.3 - ny * d;
      fz = -nz * d;
      l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    }
    lay[i * 4] = fx / l;
    lay[i * 4 + 1] = fy / l;
    lay[i * 4 + 2] = fz / l;
    if ((i & 31) === 31) yield 0;
  }
  return { lay, loose, region, tone, wavy, trunk };
}

// ------------------------------------------------------------------ the strands

// Her skin as one smooth surface, in steps, from the corners that carry hair and the middles of its large triangles, without which it would drift off
// those: the function returned looks for it by p on the side that faces n, writes which way it faces there, how its hair lies and how pale it is into out
// (seven numbers), and returns how far p stands off it (m).
function* smoothSkin({ P, N, lay, tone, tris }) {
  const cell = 0.02;
  const soft = -1 / (2 * 0.0075 * 0.0075);
  const grid = new Map();
  const key = (x, y, z) => (x + 64) * 16384 + (y + 64) * 128 + z + 64;
  // ten numbers of a place: where it is and what out holds
  const put = (o) => {
    const at = key(Math.floor(o[0] / cell), Math.floor(o[1] / cell), Math.floor(o[2] / cell));
    if (!grid.has(at)) grid.set(at, []);
    grid.get(at).push(o);
  };
  const of = new Map();
  for (const v of tris) {
    if (of.has(v)) continue;
    if ((of.size & 255) === 255) yield 0;
    of.set(v, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2], N[v * 3], N[v * 3 + 1], N[v * 3 + 2], lay[v * 4], lay[v * 4 + 1], lay[v * 4 + 2], (tone[v * 3] + tone[v * 3 + 1] + tone[v * 3 + 2]) / 3]);
    put(of.get(v));
  }
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let t = 0; t < tris.length; t += 3) {
    if (t % 1536 === 1533) yield 0;
    const [a, b, c] = [of.get(tris[t]), of.get(tris[t + 1]), of.get(tris[t + 2])];
    if (Math.max(far(a, b), far(b, c), far(c, a)) > cell) put(a.map((x, k) => (x + b[k] + c[k]) / 3));
  }
  // how far off, squared, the cells on one side of a place begin
  const gap = (side, x) => (side === 0 ? 0 : side < 0 ? x * x : (cell - x) * (cell - x));
  return (p, n, out) => {
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    const cz = Math.floor(p[2] / cell);
    let sum = 0;
    let off = 0;
    let n0 = 0;
    let n1 = 0;
    let n2 = 0;
    let w0 = 0;
    let w1 = 0;
    let w2 = 0;
    let pale = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      // a cell that lies wholly out of reach
      if (sum > 0.001 && gap(i, p[0] - cx * cell) + gap(j, p[1] - cy * cell) + gap(k, p[2] - cz * cell) > cell * cell) continue;
      const near = grid.get(key(cx + i, cy + j, cz + k));
      for (let q = 0; near && q < near.length; q++) {
        const o = near[q];
        const facing = o[3] * n[0] + o[4] * n[1] + o[5] * n[2];
        if (facing < 0.2) continue;
        const x = p[0] - o[0];
        const y = p[1] - o[1];
        const z = p[2] - o[2];
        const r = x * x + y * y + z * z;
        if (r > cell * cell && sum > 0.001) continue;
        const w = facing * Math.exp(r * soft) + 1e-9;
        sum += w;
        off += w * (x * o[3] + y * o[4] + z * o[5]);
        n0 += w * o[3];
        n1 += w * o[4];
        n2 += w * o[5];
        w0 += w * o[6];
        w1 += w * o[7];
        w2 += w * o[8];
        pale += w * o[9];
      }
    }
    const l = Math.hypot(n0, n1, n2) || 1;
    out[0] = sum === 0 ? n[0] : n0 / l;
    out[1] = sum === 0 ? n[1] : n1 / l;
    out[2] = sum === 0 ? n[2] : n2 / l;
    out[3] = w0;
    out[4] = w1;
    out[5] = w2;
    out[6] = sum === 0 ? 0 : pale / sum;
    return sum === 0 ? 0 : off / sum;
  };
}

// The two ways laid into the skin at a point of her throat or her breast: down along it, and out from the middle to its own side. Returns which way
// round the skin's normal the turn from the first to the second goes.
function throatWays(p, n, down, out) {
  const d = -0.35 * n[0] - n[1];
  down[0] = -0.35 - n[0] * d;
  down[1] = -1 - n[1] * d;
  down[2] = -n[2] * d;
  const l = Math.hypot(down[0], down[1], down[2]) || 1;
  for (let k = 0; k < 3; k++) down[k] /= l;
  out[0] = n[1] * down[2] - n[2] * down[1];
  out[1] = n[2] * down[0] - n[0] * down[2];
  out[2] = n[0] * down[1] - n[1] * down[0];
  if (out[2] * p[2] >= 0) return 1;
  for (let k = 0; k < 3; k++) out[k] = -out[k];
  return -1;
}

// How the coat of her trunk lies at a place, into swell: wave, 0 in a hollow to 1 on a crest, crease, 0 to 1 where it falls open, and light, how much
// of it is left there.
const swell = { wave: 0, crease: 0, light: 1 };
function swellAt(x, y, z) {
  const { long, wide, way, top: spine, shade } = COAT.waves;
  const { back, top, size, thin, patch, light } = COAT.creases;
  swell.wave = smooth(0.25, 0.75, noise3((2 * (way[0] * x + way[1] * y + way[2] * Math.abs(z))) / long, (0.7 * (x - y)) / wide + (z < 0 ? 9 : 0), z / wide));
  const above = smooth(spine[0], spine[1], y);
  const on = smooth(top[0], top[1], y);
  let open = smooth(patch[1], patch[2], noise3(x / patch[0], y / patch[0] + 5, z / patch[0]));
  if (open > 0) open *= smooth(thin, 0, Math.abs(noise3(x / size + 11, y / size, z / size) - 0.5));
  // where her back has its own there are no others
  open *= 1 - on * smooth(-0.07, -0.045, x);
  if (on > 0 && x < 0.11) for (let i = 0; i < back.length; i++) {
    const line = back[i]; // from, to, how wide, how deep
    const ux = line[2] - line[0];
    const uz = line[3] - line[1];
    const px = x - line[0];
    const pz = z - line[1];
    const t = Math.min(1, Math.max(0, (px * ux + pz * uz) / (ux * ux + uz * uz)));
    const d = ((px - ux * t) ** 2 + (pz - uz * t) ** 2) / (line[4] * line[4]);
    if (d < 9) open = Math.max(open, on * line[5] * Math.exp(-d));
  }
  swell.crease = open;
  let form = 0;
  const { on: forms } = COAT.forms;
  if (above < 1) for (let i = 0; i < forms.length; i++) {
    const d = ((x - forms[i][0]) / forms[i][2]) ** 2 + ((y - forms[i][1]) / forms[i][3]) ** 2;
    if (d < 9) form = Math.max(form, forms[i][4] * Math.exp(-d));
  }
  swell.light = mix(mix(mix(shade[1][0], shade[0][0], above), mix(shade[1][1], shade[0][1], above), swell.wave) * mix(mix(COAT.forms.light[0], COAT.forms.light[1], form), 1, above), light, open);
}

// One number from -1 to 1 for every line of hair, going softly over from one to the next.
function lineTone(x) {
  const i = Math.floor(x);
  const own = (k) => {
    const h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d);
    return (((h ^ (h >>> 15)) >>> 0) % 4096) / 2047.5 - 1;
  };
  return mix(own(i), own(i + 1), smooth(0, 1, x - i));
}

// Which tuft a place on her legs belongs to where the hair lies along g, b beside it: into tuft how far beside its middle that is, how near to the next
// one's (0 at the rim; both in sizes of a tuft), and two numbers of its own.
const tuft = { beside: 0, rim: 0, rank: 0, turn: 0 };
function tuftAt(x, y, z, g, b, cell) {
  const { size, stretch } = COAT.tufts;
  const [cx, cy, cz] = [Math.floor(x / size), Math.floor(y / size), Math.floor(z / size)];
  const [ox, oy, oz] = [x / size - cx, y / size - cy, z / size - cz];
  let best = Infinity;
  let next = Infinity;
  for (let q = 0; q < 81; q += 3) {
    const i = AROUND[q];
    const j = AROUND[q + 1];
    const k = AROUND[q + 2];
    const fx = i < 0 ? ox : i * (1 - ox);
    const fy = j < 0 ? oy : j * (1 - oy);
    const fz = k < 0 ? oz : k * (1 - oz);
    if (fx * fx + fy * fy + fz * fz >= next * stretch * stretch) continue;
    cellHash(cx + i, cy + j, cz + k, cell);
    const dx = i + cell[0] - ox;
    const dy = j + cell[1] - oy;
    const dz = k + cell[2] - oz;
    const along = dx * g[0] + dy * g[1] + dz * g[2];
    const d = dx * dx + dy * dy + dz * dz - along * along * (1 - 1 / (stretch * stretch));
    if (d >= next) continue;
    if (d >= best) {
      next = d;
      continue;
    }
    next = best;
    best = d;
    tuft.beside = -(dx * b[0] + dy * b[1] + dz * b[2]);
    tuft.turn = 2 * cell[3] - 1;
    tuft.rank = (cell[0] * 7.3 + cell[1] * 3.1) % 1;
  }
  tuft.rim = Math.sqrt(next) - Math.sqrt(best);
}

const SPANS = 10; // the pieces of a lock's middle line
const ENDS = 10; // the numbers at each end of one: the place, the way across the lock, the way out of the skin, how much light it gets

const cellKey = (x, y, z) => (x + 128) * 65536 + (y + 128) * 256 + z + 128;
const met = new Float64Array(5);
// What a cellMap holds about a place: into met how much of the eight nearest cells is there, then the sums of what they hold, by how near they are.
function gather(map, wide, x, y, z) {
  const fx = x / wide - 0.5;
  const fy = y / wide - 0.5;
  const fz = z / wide - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  for (let q = 0; q <= map.size; q++) met[q] = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1;
    const j = (c >> 1) & 1;
    const k = c >> 2;
    const at = map.at(cellKey(ix + i, iy + j, iz + k));
    if (at < 0) continue;
    const w = Math.abs(1 - i - fx + ix) * Math.abs(1 - j - fy + iy) * Math.abs(1 - k - fz + iz);
    met[0] += w;
    for (let q = 0; q < map.size; q++) met[q + 1] += w * map.held[at + q];
  }
}

// How far a place lies among the small locks under her tail, 0 to 1.
function smallAt(p) {
  const { back, up, wide } = COAT.small;
  const x = p[0];
  const y = p[1];
  const z = p[2];
  return x < back[0] ? smooth(back[0], back[1], x) * smooth(up[0], up[1], y) * smooth(up[3], up[2], y) * smooth(wide[1], wide[0], Math.abs(z)) : 0;
}
// How much as wide (0) and as long (1) as elsewhere a strand is that grows at p.
const fineAt = (k, p) => mix(1, COAT.small.hair[k], smallAt(p)) * mix(1, COAT.small.leg[k], smooth(COAT.small.legs[0], COAT.small.legs[1], p[1]));

// The highest that lock o stands in each cell of space it lies over, into tops.
function heighten(tops, size, o) {
  const L = COAT.locks;
  const { line } = o;
  for (let i = 0; i <= SPANS; i++) {
    const wide = o.wide * mix(1, L.end[o.kind][0] + L.end[o.kind][1], Math.pow(i / SPANS, 1.35));
    const up = L.high[o.kind] * (0.3 + 0.7 * (i / SPANS));
    const k = i * ENDS;
    for (let j = -2; j <= 2; j++) {
      const side = (j / 2) * wide;
      const high = up * (1 - L.dome * j * j * 0.25) + L.over[o.kind] * o.rank;
      const at = tops.open(cellKey(Math.floor((line[k] + line[k + 3] * side) / size), Math.floor((line[k + 1] + line[k + 4] * side) / size), Math.floor((line[k + 2] + line[k + 5] * side) / size)));
      if (at >= 0 && tops.held[at] < high) tops.held[at] = high;
    }
  }
}

// The locks of the long hair, scattered over the triangles that carry it (three corners each; ends: the running sum of their room), no two nearer
// than the room of one; marks: what of her own marks may reach each triangle. Each is a middle line laid over the skin. at(p, nx, ny, nz) is the lock a
// hair rooted at p on skin that faces that way belongs to, or null.
function* lockField({ P, N, lay, tone, wavy, trunk, tail, tris, ends, marks, ring, seed }) {
  const { locks: L, sweep, collar } = COAT;
  const rnd = stream(seed + 77);
  const skin = yield* smoothSkin({ P, N, lay, tone, tris });
  const wavier = [];
  let sum = 0;
  for (let t = 0; t < ends.length; t++) {
    if (wavy[tris[t * 3]] + wavy[tris[t * 3 + 1]] + wavy[tris[t * 3 + 2]] < 0.3) continue;
    sum += ends[t] - (t ? ends[t - 1] : 0);
    wavier.push([sum, t]);
  }
  yield 0;
  const list = [];
  const cell = 0.012;
  const grid = new Map();
  // what the search for a lock asks of each: its root, the way it faces, one over its room squared and how far off it may be
  const asked = [];
  const ASKED = 8;
  const far = (o, x, y, z, nx, ny, nz) => {
    const i = o * ASKED;
    x -= asked[i];
    y -= asked[i + 1];
    z -= asked[i + 2];
    const d = (x * x + y * y + z * z) * asked[i + 6];
    return d < asked[i + 7] && asked[i + 3] * nx + asked[i + 4] * ny + asked[i + 5] * nz >= 0.2 ? d : Infinity;
  };
  const rise = (p) => (p[0] - ring.c[0]) * ring.a[0] + (p[1] - ring.c[1]) * ring.a[1];
  const down = [0, 0, 0];
  const out = [0, 0, 0];
  const found = [0, 0, 0, 0, 0, 0, 0];
  const way = [0, 0, 0];
  const turned = (k, away) => sweep.turn[k] * (1 - Math.exp(-away / sweep.over[k]));

  // Which way the hair lies at p, into way: on the breast and the throat (front, 0 to 1) as sweep says, elsewhere as found has it. Returns the
  // sense in which a lock curls outward there.
  const wayAt = (p, n, front, own) => {
    let sense = 1;
    for (let k = 0; k < 3; k++) way[k] = found[k + 3] * (1 - front);
    const { seat } = sweep;
    const up = smooth(seat.up[0], seat.up[1], p[1]);
    const rear = front === 0 ? smooth(seat.back[0], seat.back[1], p[0] - seat.free * (1 - up)) * smooth(seat.low[0], seat.low[1], p[1]) * (1 - smooth(seat.wide[0], seat.wide[1], Math.abs(p[2]))) : 0;
    if (rear > 0) {
      throatWays(p, n, down, out);
      const turn = p[2] > 0 ? mix(...seat.right, smooth(...seat.mid, p[1])) : mix(seat.left[0], seat.left[1], smooth(seat.lobe[0], seat.lobe[1], p[2]));
      const angle = up * turn;
      for (let k = 0; k < 3; k++) way[k] = mix(way[k], down[k] * Math.cos(angle) + out[k] * Math.sin(angle), rear);
    }
    if (front > 0) {
      sense = throatWays(p, n, down, out);
      const high = rise(p);
      const away = Math.abs(p[2]);
      const over = smooth(sweep.from[0], sweep.from[1], high - COLLAR.half);
      const under = smooth(sweep.under, 0, -COLLAR.half - high);
      const breast = high > 0 ? 0.12 : mix(1, 0.4, under);
      const hang = mix(1, sweep.low[2], smooth(sweep.low[0], sweep.low[1], p[1]));
      const s = 1 / sweep.wide;
      const hung = mix(1, sweep.top[2], smooth(sweep.top[0], sweep.top[1], high)) * mix(1, sweep.edge[2], smooth(sweep.edge[0], sweep.edge[1], away));
      const angle = (high > 0 ? mix(turned(1, away), turned(0, away), over) * hung : mix(turned(3, away), turned(2, away), under) * mix(1, sweep.side[2], smooth(sweep.side[0], sweep.side[1], away)) * hang) + own
        + sweep.stray * breast * hang * 2.4 * (noise3(p[0] * s + 5, p[1] * s, p[2] * s + 9) - 0.5);
      for (let k = 0; k < 3; k++) way[k] += (down[k] * Math.cos(angle) + out[k] * Math.sin(angle)) * front;
      if (high < 0) for (const [y, z, reach, round] of COAT.whorls) {
        const r = [0, p[1] - y, p[2] - z];
        const d = r[1] * n[1] + r[2] * n[2];
        const l = Math.hypot(r[0] - n[0] * d, r[1] - n[1] * d, r[2] - n[2] * d) || 1e-6;
        const much = 0.8 * Math.exp((-l * l) / (reach * reach)) * front;
        for (let k = 0; k < 3; k++) {
          const straight = (r[k] - n[k] * d) / l;
          const beside = (n[(k + 1) % 3] * (r[(k + 2) % 3] - n[(k + 2) % 3] * d) - n[(k + 2) % 3] * (r[(k + 1) % 3] - n[(k + 1) % 3] * d)) / l;
          way[k] = mix(way[k], straight * Math.cos(round) + beside * Math.sin(round), much);
        }
      }
    }
    return sense;
  };

  // The middle line of lock o over so much length: from its root on over the skin, bending as it goes, and out over the collar where that lies in
  // its way. Returns after how much of its length it has come down as far as it may over the band, or as far over hair of another colour, 1 for not
  // at all.
  const lead = (o, long) => {
    const p = [...o.p];
    const n = [...o.n];
    const step = long / SPANS;
    let passed = 1;
    let past = 0;
    let pale = 0;
    let open = 1;
    for (let i = 0; i <= SPANS; i++) {
      let off = skin(p, n, found);
      if (o.tail) {
        // past the end of her tail it runs straight on
        const beyond = (p[0] - tail.end[0]) * tail.way[0] + (p[1] - tail.end[1]) * tail.way[1];
        const much = smooth(-0.006, 0.002, beyond);
        if (much > 0) {
          const r = [0, 1, 2].map((k) => p[k] - tail.end[k] - tail.way[k] * beyond);
          const l = Math.hypot(...r) || 1;
          off *= 1 - much;
          for (let k = 0; k < 3; k++) {
            found[k] = mix(found[k], r[k] / l, much);
            found[k + 3] = mix(found[k + 3], tail.way[k], much);
            p[k] -= r[k] * much * Math.min(1, step / COAT.trunk.tail.past[1]);
          }
          if (beyond > COAT.trunk.tail.past[0] * (0.5 + o.rank) && passed === 1) passed = i / SPANS;
        }
      }
      if (i === 0) pale = found[6];
      past = Math.abs(found[6] - pale) > 0.35 ? past + step : 0;
      if (past > L.past[pale > 0.4 ? 0 : 1] && passed === 1) passed = i / SPANS;
      const free = o.kind === 2 || (o.kind > 2 && !o.tail && p[1] > COAT.trunk.hang[1]) ? smooth(L.hang[0] + 0.1, L.hang[0] - 0.15, found[1]) : 0;
      const hang = o.kind === 2 ? L.hang[1] : COAT.trunk.hang[0];
      for (let k = 0; k < 3; k++) {
        n[k] = found[k];
        p[k] -= n[k] * (off - free * Math.max(0, Math.min(off, (hang * i) / SPANS)));
      }
      if (free > 0) {
        // it faces as the skin does where that begins to turn under
        const ahead = n[0] + 0.5 * free;
        const flat = Math.sqrt(1 - L.hang[0] * L.hang[0]) / (Math.hypot(ahead, n[2]) || 1);
        n[0] = mix(n[0], ahead * flat, free);
        n[1] = mix(n[1], L.hang[0], free);
        n[2] = mix(n[2], n[2] * flat, free);
        const ln = Math.hypot(...n) || 1;
        for (let k = 0; k < 3; k++) n[k] /= ln;
      }
      const high = rise(p);
      if (o.over && high < COLLAR.half - o.lap && passed === 1) passed = i / SPANS;
      // on the band's face; the hair of her back lies back from under it
      const by = o.kind === 4 && !o.over ? 0 : o.over ? smooth(COLLAR.half + 0.009, COLLAR.half + 0.001, high) : smooth(-COLLAR.half - 0.006, -COLLAR.half, high);
      if (by > 0 && Math.abs(high) < COLLAR.half + 0.01) {
        const rx = COLLAR.rx - collar.wider * high;
        const rz = COLLAR.rz - collar.wider * high;
        const b = (p[0] - ring.c[0]) * ring.b[0] + (p[1] - ring.c[1]) * ring.b[1];
        const lift = Math.max(0, (1 + collar.off[1] / rz) / Math.max(0.3, Math.hypot(b / rx, p[2] / rz)) - 1) * by;
        const l = Math.hypot(b / (rx * rx), p[2] / (rz * rz)) || 1;
        for (let k = 0; k < 3; k++) {
          const m = ((k < 2 ? ring.b[k] * b : 0) / (rx * rx) + (k < 2 ? 0 : p[2] / (rz * rz))) / l;
          p[k] += (k < 2 ? ring.b[k] * b : p[2]) * lift;
          n[k] = mix(n[k], m, by);
        }
        const ln = Math.hypot(...n) || 1;
        for (let k = 0; k < 3; k++) n[k] /= ln;
      }
      const x = i / SPANS;
      // the long hair of her trunk and her tail lies as the skin under it says
      let sense = 1;
      if (o.kind === 4 && o.front === 0) for (let k = 0; k < 3; k++) way[k] = found[k + 3];
      else sense = wayAt(p, n, o.front, 0);
      let d = way[0] * n[0] + way[1] * n[1] + way[2] * n[2];
      for (let k = 0; k < 3; k++) way[k] -= n[k] * d;
      const l = Math.hypot(...way) || 1;
      const angle = sense * (o.own + o.curl * Math.pow(x, L.late[o.kind]) + L.swing[o.kind] * (o.kind === 3 ? o.curly * Math.sin(2 * Math.PI * ((x * long) / L.wave[0] + o.phase)) : Math.sin(2 * Math.PI * (x + o.phase))));
      const [c, s] = [Math.cos(angle) / l, Math.sin(angle) / l];
      const across = [n[1] * way[2] - n[2] * way[1], n[2] * way[0] - n[0] * way[2], n[0] * way[1] - n[1] * way[0]];
      const t = way.map((w, k) => w * c + across[k] * s);
      const at = i * ENDS;
      let rises = 0;
      if (o.kind === 4) {
        const { high, top } = COAT.waves;
        swellAt(p[0], p[1], p[2]);
        rises = mix(high[1], high[0], smooth(top[0], top[1], p[1])) * (0.4 + 0.6 * swell.wave) * (1 - swell.crease);
        // and the hair under her belly falls away from it
        if (!o.tail) rises += COAT.trunk.fall * (0.3 + 0.9 * o.rank) * smooth(-0.35, -0.8, found[1]) * x * x;
        o.line[at + 9] = swell.light;
        // one that comes to a crease ends at it
        if (swell.crease > Math.max(COAT.creases.cut, open + 0.2) && passed === 1) passed = i / SPANS;
        open = Math.min(open, swell.crease);
      }
      for (let k = 0; k < 3; k++) {
        o.line[at + k] = p[k] + n[k] * rises;
        o.line[at + 3 + k] = n[(k + 1) % 3] * t[(k + 2) % 3] - n[(k + 2) % 3] * t[(k + 1) % 3];
        o.line[at + 6 + k] = n[k];
        p[k] += t[k] * step;
      }
    }
    return passed;
  };

  const tries = Math.min(9000, Math.round((sum / (L.room[0] * L.room[0])) * 9));
  for (let i = 0; i < tries && sum > 0; i++) {
    if ((i & 31) === 31) yield 0;
    const place = rnd() * sum;
    let lo = 0;
    let hi = wavier.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (wavier[mid][0] < place) lo = mid + 1;
      else hi = mid;
    }
    const t = wavier[lo][1] * 3;
    const r1 = Math.sqrt(rnd());
    const r2 = rnd();
    const s0 = 1 - r1;
    const s1 = r1 * (1 - r2);
    const s2 = r1 * r2;
    const read = (A, size, k) => A[tris[t] * size + k] * s0 + A[tris[t + 1] * size + k] * s1 + A[tris[t + 2] * size + k] * s2;
    const x = read(P, 3, 0);
    const y = read(P, 3, 1);
    const z = read(P, 3, 2);
    let nx = read(N, 3, 0);
    let ny = read(N, 3, 1);
    let nz = read(N, 3, 2);
    const ln = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= ln;
    ny /= ln;
    nz /= ln;
    const close = grid.get(cellKey(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)));
    let free = true;
    for (let q = 0; close && free && q < close.length; q++) free = far(close[q], x, y, z, nx, ny, nz) >= 1;
    if (!free) continue;
    const p = [x, y, z];
    const n = [nx, ny, nz];
    const high = rise(p);
    const curly = read(wavy, 1, 0);
    const front = smooth(0.9, 1, curly) * smooth(-0.35, 0.15, n[0] * ring.b[0] + n[1] * ring.b[1]);
    const own = read(trunk, 1, 0);
    const kind = front < 0.5 ? (own > 0.5 ? 4 : 3) : high > 0 ? 0 : high > -COLLAR.half - sweep.under ? 1 : 2;
    const o = { p, n, front, kind, curly, over: high > 0, room: kind === 4 ? COAT.trunk.room : L.room[kind] * (kind === 3 ? mix(1, COAT.small.room, smallAt(p)) : 1) };
    const s = 1 / (1.2 * sweep.wide);
    const bend = noise3(p[0] * s + 31, p[1] * s, p[2] * s + 17);
    // at the sides of her breast it hangs down again at its end
    const beside = kind === 2 ? smooth(sweep.side[0], sweep.side[1], Math.abs(p[2])) : 0;
    const one = beside > rnd() ? -1 : kind < 2 ? (Math.abs(p[2]) < 0.004 ? Math.sign(rnd() - 0.5) : 1) : bend > 0.36 ? 1 : -1;
    o.id = list.length;
    o.rank = rnd();
    o.own = L.turn * 2 * (rnd() - 0.5);
    o.curl = one * L.curl[kind] * (0.7 + 0.6 * rnd()) * (kind > 2 ? curly : (1 - 0.4 * beside) * (kind === 2 ? mix(1, 0.6, smooth(sweep.low[0], sweep.low[1], p[1])) : 1));
    // over the collar a few long ones hang among short ones, and none is as short at her nape
    o.lap = mix(collar.lap[0], collar.lap[1], rnd() < collar.few ? 0.75 + 0.25 * rnd() : 0.3 * rnd() + (front < 0.5 ? 0.4 : 0));
    // the curls of her breast swing in step with those next to them
    o.phase = kind === 2 ? 2 * noise3(p[0] * 30 + 3, p[1] * 30, p[2] * 30 + 11) + 0.15 * o.rank : o.rank;
    o.long = Math.min(L.long[kind] * (kind === 0 ? mix(1, sweep.top[3], smooth(sweep.top[0], sweep.top[1], high)) : 1), kind === 3 ? Math.min(L.least * read(lay, 4, 3), p[0] > 0.06 && p[1] > 0.2 ? L.round : 1) : 1) * (1 + L.differ[0] * 2 * (rnd() - 0.5));
    if (kind === 3) {
      const f = 1 / L.wave[1];
      const turn = noise3(p[0] * f + 3, p[1] * f, p[2] * f + 11);
      o.phase = turn - p[1] / L.wave[0] + L.wave[2] * 2 * (rnd() - 0.5);
      o.curl = Math.abs(o.curl) * Math.max(1, o.long / L.round) * Math.max(-1, Math.min(1, 4 * (turn - 0.5)));
      // under her tail the two sides of a patch curl in toward its middle
      const { middle, curl } = sweep.seat;
      o.curl = mix(o.curl, curl * Math.tanh((middle[z < 0.012 ? 0 : 1] - z) / 0.005), smallAt(p));
    }
    o.wide = 0.62 * o.room * (1 + L.differ[1] * 2 * (rnd() - 0.5));
    o.tone = 2 * (rnd() - 0.5);
    if (kind === 3 && marks[wavier[lo][1]]) {
      // a pale lock lies over the dark ones about it
      const mark = markAt(marks[wavier[lo][1]], p, p, 0.5, p, 0.5 + 0.5 * o.tone);
      o.rank = 0.5 * o.rank + (mark && lum(...LIN[mark.tone]) > COAT.white[1] ? 0.5 : 0);
    }
    o.line = new Float32Array((SPANS + 1) * ENDS);
    // she carries her tail any way up: nothing hangs from it
    o.tail = kind === 4 && x < tail.from;
    if (o.tail) o.curl *= COAT.trunk.tail.curl;
    if (kind === 4) o.long = Math.min(COAT.trunk.lock, L.least * read(lay, 4, 3)) * (1 + L.differ[0] * 2 * (rnd() - 0.5));
    if (kind === 4 && !o.tail) {
      const { turn } = COAT.trunk;
      o.own += turn[0] * smooth(COAT.waves.top[0], COAT.waves.top[1], y) * smooth(turn[2], turn[3], x) * 2 * (noise3(x / turn[1] + 7, y / turn[1], z / turn[1]) - 0.5);
    }
    let passed = lead(o, o.long);
    // it ends on the band, and has done its bending there
    if (passed < 1) {
      o.long = Math.max(o.kind === 4 ? 0.006 : 0.009, o.long * passed);
      passed = lead(o, o.long);
    }
    list.push(o);
    // one holds only what grows beside it, and the more so the farther it goes round her: farther off its line has left the skin
    asked.push(x, y, z, nx, ny, nz, 1 / (o.room * o.room), [6, 6, 6, 3.5, 2][kind]);
    const reach = 1.5 * o.room;
    const [x0, y0, z0] = p.map((x) => Math.floor((x - reach) / cell));
    const [x1, y1, z1] = p.map((x) => Math.floor((x + reach) / cell));
    // no cell that lies wholly out of its reach
    const gap = (c, x) => Math.max(0, c * cell - x, x - (c + 1) * cell) ** 2;
    const [most] = asked.slice(-1);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) for (let k = z0; k <= z1; k++) {
      if (gap(i, x) + gap(j, y) + gap(k, z) > most * o.room * o.room) continue;
      const q = cellKey(i, j, k);
      const held = grid.get(q);
      if (held) held.push(o.id);
      else grid.set(q, [o.id]);
    }
  }
  // How high the locks stand over her skin, by cells of space: the shade of a hair is how deep it lies under them
  const size = L.shadow;
  const tops = cellMap(15, 1);
  for (const o of list) {
    if ((o.id & 31) === 31) yield 0;
    // those of her trunk have the light of the swell they lie on instead
    if (o.kind === 4) continue;
    heighten(tops, size, o);
  }
  return {
    list,
    // how high they stand about a place on her skin (m)
    top(x, y, z) {
      gather(tops, size, x, y, z);
      return met[0] > 0 ? met[1] / met[0] : 0;
    },
    at(p, nx, ny, nz) {
      const near = grid.get(cellKey(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)));
      let best = 6;
      let o = -1;
      for (let i = 0; near && i < near.length; i++) {
        const d = far(near[i], p[0], p[1], p[2], nx, ny, nz);
        if (d < best) {
          best = d;
          o = near[i];
        }
      }
      return o < 0 ? null : list[o];
    },
  };
}

const frame = new Float64Array(ENDS);
// Lock o so far along its middle line (m), into frame: before its root and past its end it goes on straight, and keeps the way it faces.
function lockAt(o, u) {
  const x = (u / o.long) * SPANS;
  const i = Math.min(SPANS - 1, Math.max(0, Math.floor(x)));
  const far = x - i;
  const f = Math.min(1, Math.max(0, far));
  for (let k = 0; k < ENDS; k++) frame[k] = o.line[i * ENDS + k] + (o.line[(i + 1) * ENDS + k] - o.line[i * ENDS + k]) * (k < 3 ? far : f);
}

// One hair of a lock, as hairOf makes it: from, long: where along the lock's middle line it begins and how long it is; point: a number of the point
// it goes to; line: which line of hairs it is one of (m). alongHair adds how steeply the lock falls away to the side there and how far on along it.
const HAIR = { o: null, side: 0, goal: 0, lift: 0, top: 0, ridge: 0, q: 0, from: 0, long: 0, point: 0, line: 0, flank: 0, crest: 0, high: 0 };
const cell4 = [0, 0, 0, 0];

// The hair of lock o that grows at root. any, own: two numbers from 0 to 1 of its own.
function hairOf(o, root, any, own) {
  const L = COAT.locks;
  const l = o.line;
  const x = root[0] - o.p[0];
  const y = root[1] - o.p[1];
  const z = root[2] - o.p[2];
  HAIR.o = o;
  HAIR.side = x * l[3] + y * l[4] + z * l[5];
  HAIR.lift = x * l[6] + y * l[7] + z * l[8];
  HAIR.from = x * (l[4] * l[8] - l[5] * l[7]) + y * (l[5] * l[6] - l[3] * l[8]) + z * (l[3] * l[7] - l[4] * l[6]);
  const q = Math.max(-1.4, Math.min(1.4, HAIR.side / o.wide));
  // the point it goes to: the one ahead of it, or now and then the next
  const n = L.points[o.kind];
  const at = Math.min(n - 1, Math.max(0, Math.floor((q * 0.5 + 0.5) * n + 0.5 * (any - 0.5))));
  cellHash(o.id, at, 7, cell4);
  const middle = ((at + 0.5) / n) * 2 - 1 + 0.4 * (cell4[2] - 0.5);
  const end = L.end[o.kind];
  const short = L.short[o.kind];
  HAIR.long = Math.max(0.006, o.long * (1 - short[0] * cell4[0] - short[1] * Math.min(1, q * q) - L.fray[o.kind] * own * own) - HAIR.from);
  HAIR.goal = o.wide * (middle * end[0] + (q - middle) * end[1]);
  HAIR.q = q;
  HAIR.top = L.high[o.kind] * Math.min(1, o.long / 0.016);
  HAIR.ridge = Math.max(0, 1 - L.dome * Math.min(1.3, q * q));
  HAIR.point = cell4[1];
  HAIR.line = q * o.wide + o.id * 0.013;
}

// The place of that hair so far along the middle line of its lock (m), into out.
function alongHair(u, out) {
  const { o, top } = HAIR;
  const L = COAT.locks;
  lockAt(o, u);
  const s = Math.min(1, Math.max(0, u / o.long));
  const drawn = Math.pow(s, 1.35);
  const t = Math.min(1, Math.max(0, (u - HAIR.from) / HAIR.long));
  const up = 1 - (1 - t) * (1 - t);
  const across = mix(HAIR.side, HAIR.goal, drawn);
  const high = 0.0006 + HAIR.lift * (1 - t) + up * (top * (0.3 + 0.7 * s) * HAIR.ridge + L.over[o.kind] * o.rank);
  for (let k = 0; k < 3; k++) out[k] = frame[k] + frame[k + 3] * across + frame[k + 6] * high;
  HAIR.high = high;
  HAIR.flank = (-2 * L.dome * HAIR.q * top * up * (0.3 + 0.7 * s)) / Math.max(0.0025, o.wide * mix(1, L.end[o.kind][0], drawn));
  HAIR.crest = s;
}

// Strand s laid from the root of its hair to the band's face, so high over the band's middle, so far off it and so far to the side (m).
function onBand(s, ring, root, high, off, lean) {
  const { a: up, b: ahead, c: mid } = ring;
  const rb = (root[0] - mid[0]) * ahead[0] + (root[1] - mid[1]) * ahead[1];
  const rx = COLLAR.rx - COAT.collar.wider * high;
  const rz = COLLAR.rz - COAT.collar.wider * high;
  const out = (1 + off / rz) / Math.max(0.2, Math.hypot(rb / rx, root[2] / rz));
  const far = Math.hypot(rb, root[2]) || 1;
  const b = rb * out - (lean * root[2]) / far;
  const to = [mid[0] + up[0] * high + ahead[0] * b, mid[1] + up[1] * high + ahead[1] * b, root[2] * out + (lean * rb) / far];
  let l = 0;
  for (let k = 0; k < 3; k++) {
    s.d[k] = to[k] - root[k];
    s.p[k] = (to[k] + root[k]) / 2 + s.n[k] * 0.0012;
    l += s.d[k] * s.d[k];
  }
  l = Math.sqrt(l) || 1;
  for (let k = 0; k < 3; k++) s.d[k] /= l;
  s.length = l / 3.6;
}

// Strand s where it meets the collar: side 1 grows over the band and falls over its upper edge, lying on it, side -1 grows under it: it begins at its
// lower edge or stands a little over that, in some places more than in others. root: where its hair grows; any, own: a number from 0 to 1 of its lock
// and of its own; rise: how far it may stand over the edge, as a share of the most, where it is the lower part of a hair, else -1; stands: how high
// over the band's middle that hair is rooted.
function atCollar(s, ring, side, root, any, own, rise, stands) {
  const { a: up, b: ahead, c: mid } = ring;
  const { wider, lap, over, off, near, ruff } = COAT.collar;
  const x = s.p[0] - mid[0];
  const y = s.p[1] - mid[1];
  const rb = (root[0] - mid[0]) * ahead[0] + (root[1] - mid[1]) * ahead[1];
  const round = rb / (Math.hypot(rb, root[2]) || 1);
  const { shown } = COAT.collar;
  const back = smooth(0.35, -0.35, round);
  const patch = smooth(0.3, 0.7, noise3(root[0] * 45, root[1] * 45, root[2] * 45));
  // and none lies across the buckle
  const { buckle } = COAT;
  const tip = (k) => s.p[k] + 1.8 * s.length * s.d[k];
  const from = Math.atan2(tip(2), (tip(0) - mid[0]) * ahead[0] + (tip(1) - mid[1]) * ahead[1]) - (buckle.at * Math.PI) / 180;
  const clasp = smooth(buckle.long + 0.006, buckle.long + 0.002, Math.abs(from) * COLLAR.rz);
  const below = -stands - COLLAR.half;
  if (side < 0 && below < ruff.near[2]) {
    // at the back the hair of her withers stands up over the band in tufts, more of them at her sides than right behind her
    const least = mix(ruff.least[1], ruff.least[0], back);
    const much = least + (1 - least) * patch * (1 - back);
    const share = back * much * smooth(ruff.near[2], ruff.near[0], below) * smooth(0, -0.02, root[2]);
    if (own < share && below > ruff.near[1]) {
      const along = up[0] * s.n[0] + up[1] * s.n[1];
      const l = Math.sqrt(Math.max(0.04, 1 - along * along));
      for (let k = 0; k < 3; k++) {
        s.d[k] = ((k < 2 ? up[k] : 0) - along * s.n[k]) / l + 0.16 * s.n[k] + (k === 2 ? 0.5 * (any - 0.5) : 0);
        s.p[k] = root[k] + 1.6 * s.length * s.d[k] + 0.001 * s.n[k];
      }
      return;
    }
    if (own < share) {
      const tuft = mix(0.5, 1.3, smooth(0.25, 0.75, noise3(root[0] * 150, root[1] * 150, root[2] * 150)));
      onBand(s, ring, root, mix(ruff.over[0], ruff.over[1], (0.35 + 0.65 * any) * much * (0.4 + (0.6 * own) / share) * tuft) - COLLAR.half, mix(ruff.off[0], ruff.off[1], any), 0.012 * (any - 0.5));
      // its root goes with her skin and its end with the band: its middle with both
      s.held = 0.5;
      return;
    }
  }
  let high = x * up[0] + y * up[1];
  const slope = s.d[0] * up[0] + s.d[1] * up[1];
  const half = Math.abs(slope);
  let tall = 1.8 * s.length * half;
  let go = 0; // along itself
  if (side > 0) {
    const much = 0.65 * any + 0.35 * own;
    const end = COLLAR.half - mix(mix(lap[0], lap[1], much), mix(shown[0], shown[1], much), back) * (1 - clasp);
    if (high - 2 * s.length * half < end) {
      const less = Math.max(0.6, Math.min(1, (high - end) / (2 * half * s.length)));
      s.length *= less;
      s.width *= Math.sqrt(less);
      go = Math.max(0, end - high + 2 * s.length * half) / (Math.sign(slope) * Math.max(half, 0.3));
    } else if (back > 0.5 && stands < COLLAR.half + 0.012) {
      // at her nape the last rows all reach over the edge: no gap is left there
      onBand(s, ring, root, end, mix(off[0], off[1], own), 0.004 * (any - 0.5) + 0.014 * (own - 0.5));
      return;
    }
  } else {
    // one that lies along the band stays behind it
    if (half < 0.25 || ((rise < 0 || -stands > COLLAR.half + near) && high + tall < -COLLAR.half)) return;
    const down = mix(over[0], over[1], Math.max(0, rise) * patch * (0.35 + 0.65 * own) * (1 - back)) * (1 - clasp) - COLLAR.half - high - tall;
    // it goes along her neck and no farther out of it: one that leans out would leave her along its own way
    const wide = (COLLAR.rz - wider * (high + down)) / (COLLAR.rz - wider * high) - 1;
    const b = x * ahead[0] + y * ahead[1];
    for (let k = 0; k < 3; k++) s.p[k] += up[k] * down + (k < 2 ? ahead[k] * b : s.p[2]) * wide;
    high += down;
  }
  for (let k = 0; k < 3; k++) s.p[k] += s.d[k] * go;
  high += slope * go;
  // the end that comes to lie on the band lies on its face, the other where it is
  tall *= side < 0 ? 1 : 0;
  high += tall;
  if (Math.abs(high) > COLLAR.half + 0.008) return;
  const way = tall > 0 ? (1.8 * s.length * Math.sign(slope)) : 0;
  const rx = COLLAR.rx - wider * high;
  const rz = COLLAR.rz - wider * high;
  const b = (s.p[0] + way * s.d[0] - mid[0]) * ahead[0] + (s.p[1] + way * s.d[1] - mid[1]) * ahead[1];
  const z = s.p[2] + way * s.d[2];
  const out = Math.hypot(b / rx, z / rz);
  const lift = (1 + mix(off[0], off[1], own) / rz) / Math.max(out, 1e-3) - 1;
  if (lift <= 0) return;
  // the nearer its edge the more it lies on the band
  const on = lift * smooth(COLLAR.half + 0.008, COLLAR.half + 0.002, Math.abs(high)) * (way ? 0.5 : 1);
  const push = [ahead[0] * b * on, ahead[1] * b * on, z * on];
  for (let k = 0; k < 3; k++) {
    s.p[k] += push[k];
    if (way) s.d[k] = s.d[k] * way + push[k];
  }
  if (!way) return;
  const l = Math.hypot(...s.d) * Math.sign(way);
  for (let k = 0; k < 3; k++) s.d[k] /= l;
}

// Her paws: the place the toes of each fan out from (ahead, to her right), behind the foremost of its skin.
function pawsOf(skeleton, P, SI, SW) {
  const rest = restWorld(skeleton);
  const paws = ['frontToesL', 'frontToesR', 'hindToesL', 'hindToesR'].map((name) => ({ bone: skeleton.index[name], x: -Infinity, z: rest[name][2] }));
  for (let v = 0; v < P.length / 3; v++) for (let k = 0; k < 4; k++) {
    if (SW[v * 4 + k] < 0.3) continue;
    for (const paw of paws) if (SI[v * 4 + k] === paw.bone) paw.x = Math.max(paw.x, P[v * 3]);
  }
  for (const paw of paws) paw.x -= COAT.toes.back;
  return paws;
}

const toe = { light: 1, nail: false };
// Strand s laid over the toe it comes to lie on, if any, or drawn into its nail; into toe how much light it gets there and whether it is nail.
function onToe(paws, s) {
  const { floor, wide, out, up, high, light, along, nail } = COAT.toes;
  toe.light = 1;
  toe.nail = false;
  if (s.p[1] < floor) {
    // it lies down on the ground
    s.p[1] = floor;
    const flat = Math.hypot(s.d[0], s.d[2]) || 1;
    [s.d[0], s.d[1], s.d[2]] = [s.d[0] / flat, 0, s.d[2] / flat];
  }
  for (const paw of paws) {
    const x = s.p[0] - paw.x;
    const z = s.p[2] - paw.z;
    const far = Math.hypot(x, z);
    if (x < 0 || far < out[0] || far > 0.06) continue;
    const round = Math.atan2(z, x);
    const side = Math.sign(round) || 1;
    const outer = Math.abs(round) > wide[0] ? 1 : 0;
    const t = outer ? (Math.abs(round) - wide[0]) / wide[1] : Math.abs(round) / wide[0];
    const much = smooth(out[0], out[1], far) * smooth(up[0], up[1], s.p[1]) * smooth(1.3, 0.95, t);
    if (much <= 0) continue;
    const middle = side * (outer ? wide[0] + 0.45 * wide[1] : 0.5 * wide[0]);
    const [cx, cz] = [Math.cos(middle), Math.sin(middle)];
    const [nx, nz] = [paw.x + cx * nail.out[outer], paw.z + cz * nail.out[outer]];
    const ahead = (s.p[0] - nx) * cx + (s.p[2] - nz) * cz;
    const aside = (s.p[2] - nz) * cx - (s.p[0] - nx) * cz;
    if (ahead < nail.near[0] && ahead > -nail.near[1] && Math.hypot(aside, 0.6 * (s.p[1] - nail.up)) < nail.near[2]) {
      toe.nail = true;
      s.p[0] = mix(nx, s.p[0], 0.45);
      s.p[1] = mix(nail.up, s.p[1], 0.45);
      s.p[2] = mix(nz, s.p[2], 0.45);
      [s.d[0], s.d[1], s.d[2]] = [0.8 * cx, -0.6, 0.8 * cz];
      [s.n[0], s.n[1], s.n[2]] = [0.6 * cx, 0.8, 0.6 * cz];
      s.length = nail.long;
      s.width = nail.across;
      // a nail is not bare: her hair lies over it
      s.opacity = 0.55;
      return;
    }
    const over = 2 * t - 1;
    const crest = 1 - over * over;
    toe.light = mix(1, mix(light, 1.05, smooth(0.05, 0.6, crest)), much);
    s.length *= mix(1, 0.75, much);
    // it runs out along the toe and down over its end
    const down = s.n[0] * Math.cos(round) + s.n[2] * Math.sin(round) - 0.5 * s.n[1];
    for (let k = 0; k < 3; k++) {
      const ahead = k === 0 ? Math.cos(round) : k === 1 ? -0.5 : Math.sin(round);
      s.d[k] = mix(s.d[k], ahead - s.n[k] * down, along * much);
      s.p[k] += s.n[k] * high * crest * much;
    }
    s.n[0] -= Math.sin(round) * side * over * 0.7 * much;
    s.n[2] += Math.cos(round) * side * over * 0.7 * much;
    for (const way of [s.d, s.n]) {
      const l = Math.hypot(way[0], way[1], way[2]) || 1;
      for (let k = 0; k < 3; k++) way[k] /= l;
    }
    return;
  }
}

// The strands of the coat, in steps: put(i, strand) takes them in the order of their slots, and any first part of that order is spread evenly over
// her. room: how many; the same seed grows the same coat. neck: neckSteps, when she wears the fitted head; without it the whole figure grows hair,
// the old head too.
export function* growSteps({ figure, neck = null, room: most, seed = 1, put }) {
  const room = Math.round(COAT.grown * most);
  const { lay, loose, region, tone, wavy, trunk } = neck ? neck.hair : yield* hairSteps(figure);
  const { coat } = figure.source;
  const g = figure.mesh.geometry;
  const read = (name) => (neck ? neck.attributes[name][0] : g.attributes[name].array);
  const P = read('position');
  const N = read('normal');
  const UV = read('uv');
  const SI = read('skinIndex');
  const SW = read('skinWeight');
  const index = neck ? neck.index : figure.layout.index;
  const { surface } = figure.layout;
  const ring = bandRing(figure.source.skeleton);
  const least = (x, y) => {
    const ahead = (x - ring.c[0]) * ring.b[0] + (y - ring.c[1]) * ring.b[1];
    return ahead < 0 ? mix(COAT.over[3], COAT.over[0], smooth(-0.03, -0.015, ahead)) : mix(COAT.over[0], COAT.over[2], smooth(0.01, 0.03, ahead));
  };
  const grown = (v) => lay[v * 4 + 3] > 0 && (!neck || neck.over[v] > least(P[v * 3], P[v * 3 + 1]) || neck.under[v] < COAT.over[1]);
  // the k-th number of COAT.kinds for hair so pale and so curly and so much of it her trunk's, and those at every corner
  const { black: short, white, long, silk, fine, trunk: body } = COAT.kinds;
  const paleAt = (r, g, b) => smooth(COAT.white[0], COAT.white[1], lum(r, g, b));
  const kindOf = (k, pale, curly, own, back) => mix(mix(mix(mix(mix(short[k], white[k], pale), long[k], smooth(0.15, 0.5, curly)), silk[k], smooth(0.92, 1, curly)), body[k], own), fine[k], back * pale);
  const [reach, across, cover] = [0, 1, 2].map((k) => Float32Array.from(wavy, (curly, v) => kindOf(k, paleAt(tone[v * 3], tone[v * 3 + 1], tone[v * 3 + 2]), curly, trunk[v], napeAt(ring, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]))));

  // how many strands a square metre of such hair takes
  const needs = (hair, reach, across, cover) => cover / (Math.PI * COAT.sigma * (hair / Math.max(1, Math.round(hair / reach))) * across * (COAT.opacity[0] + COAT.opacity[1]));
  // the hair that lies over the collar at the back of her neck stands closer
  const closer = ([x, y, z]) => {
    const [px, py] = [x - ring.c[0], y - ring.c[1]];
    const b = px * ring.b[0] + py * ring.b[1];
    const far = Math.hypot(b, z);
    if (!neck || far > COLLAR.rx + 0.04) return 1;
    return mix(1, COAT.collar.closer[figure.source.tier], smooth(0.1, -0.6, b / (far || 1)) * smooth(0.035, 0.015, Math.abs(px * ring.a[0] + py * ring.a[1]) - COLLAR.half));
  };
  // every triangle that carries hair, by how many strands it takes to cover it
  const chosen = neck ? neck.furry : Array.from(surface.keys()).filter((t) => SURFACES[surface[t]] !== 'collar');
  const tris = [];
  const ends = [];
  const due = []; // how many strands a square metre of each takes
  const painted = []; // what of the painted coat may reach it
  const marks = []; // and of that the marks that lie over the baked coat, null for none
  let sum = 0;
  let skin = 0;
  let seen = 0;
  for (const t of chosen) {
    if ((++seen & 127) === 0) yield 0;
    const a = index[t * 3];
    const b = index[t * 3 + 1];
    const c = index[t * 3 + 2];
    if (!grown(a) && !grown(b) && !grown(c)) continue;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (!(area > 0)) continue;
    const mean = (A, size = 1, k = 0) => (A[a * size + k] + A[b * size + k] + A[c * size + k]) / 3;
    skin += area;
    const middle = [0, 1, 2].map((k) => (P[a * 3 + k] + P[b * 3 + k] + P[c * 3 + k]) / 3);
    const much = closer(middle) / (fineAt(0, middle) * fineAt(1, middle));
    let dense = needs(Math.max(COAT.bare[1], mean(lay, 4, 3)), mean(reach), mean(across), mean(cover));
    // one that reaches from under the band to over it has as many as its hairiest corner asks for
    if (closer(middle) > 1) for (const v of [a, b, c]) dense = Math.max(dense, needs(Math.max(COAT.bare[1], lay[v * 4 + 3]), reach[v], across[v], cover[v]));
    sum += area * dense * much;
    due.push(dense * much);
    tris.push(a, b, c);
    ends.push(sum);
    // a lock wears the colour of its root, which may lie beside this triangle
    const near = coatNear(coat, ...middle, Math.max(...[a, b, c].map((v) => Math.hypot(P[v * 3] - middle[0], P[v * 3 + 1] - middle[1], P[v * 3 + 2] - middle[2]))) + (mean(wavy) > 0.12 ? COAT.locks.room[3] : 0));
    painted.push(near);
    marks.push(near.some((l) => l.own) ? near.filter((l) => l.own) : null);
  }
  yield 0;
  // how far back her tail begins, where it ends and which way it points there
  const { tail1, tail3 } = restWorld(figure.source.skeleton);
  const tip = figure.source.skeleton.dims.tailTip;
  const tail = { from: tail1[0], end: [tail3[0] + tip[0], tail3[1] + tip[1], 0], way: [tip[0] / Math.hypot(...tip), tip[1] / Math.hypot(...tip), 0] };
  const locks = yield* lockField({ P, N, lay, tone, wavy, trunk, tail, tris, ends, marks, ring, seed });
  const paws = pawsOf(figure.source.skeleton, P, SI, SW);
  yield 0;

  const wider = Math.min(COAT.most, Math.max(0.6, sum / room));
  const width = Math.pow(wider, 0.7);
  const longer = Math.pow(wider, 0.3);
  // where there are too few strands for their size to close the coat, those that stand over the collar make up for it
  const lack = Math.sqrt(Math.max(1, sum / room / COAT.most));
  // where they are so few and so wide each lit one of her back would stand alone: they shine less
  const few = mix(1, 0.6, smooth(2, 5, sum / room));
  const broad = wider * mix(1, lack, COAT.open[0]);
  const dull = Math.pow(lack, -COAT.open[1]);
  const rnd = stream(seed);
  // a step through the slots near the golden section spreads any first part of them evenly
  let step = Math.max(1, Math.round(room * 0.6180339887));
  const gcd = (x, y) => (y ? gcd(y, x % y) : x);
  while (gcd(step, room) !== 1) step++;

  const s = {
    p: [0, 0, 0], d: [0, 0, 0], n: [0, 0, 0], length: 0, width: 0, opacity: 0, colour: [0, 0, 0], uv: [0, 0], si: [0, 0, 0, 0], sw: [0, 0, 0, 0],
    region: 0, sway: [0, 0], shade: 1, gloss: 0, long: false, band: 0, held: 0, one: false,
  };
  const cell = [0, 0, 0, 0];
  const lock = [0, 0, 0, 0];
  // how many strands grow on each triangle so far, and where hair lies in locks how many lie about a place, and the sum of the ways of the long ones
  const nth = new Uint32Array(ends.length);
  const laid = cellMap(17, 4);
  // the painted coat's colour by cells so wide (m): what the corners of a triangle say of it knows no border that runs between them
  const hues = cellMap(17, 4);
  const patch = 0.005;
  const hue = [0, 0, 0];
  const flow = [0, 0, 0];
  const axis = [0, 0, 0];
  const root = [0, 0, 0];
  const near = [0, 0, 0];
  const way0 = [0, 0, 0];
  const way1 = [0, 0, 0];
  const paint = [0, 0, 0, 0, 0];
  const neckBone = figure.source.skeleton.index.neck;
  const bones = new Int16Array(16);
  const weights = new Float32Array(16);
  const three = ['neck', 'crest', 'chest'].map((name) => figure.source.skeleton.index[name]); // as handsAt gives their shares
  const hands = [0, 0, 0];
  // a number of a bell curve: the four bytes of one draw, added up
  const bell = () => {
    const x = Math.floor(rnd() * 4294967296);
    return ((x & 255) + ((x >>> 8) & 255) + ((x >>> 16) & 255) + (x >>> 24) - 510) / 147.8;
  };
  // the corners of a strand's triangle, their shares in its root, and what the skin has there
  const corner = new Int32Array(3);
  const part = new Float64Array(3);
  const at = (A, size, k) => A[corner[0] * size + k] * part[0] + A[corner[1] * size + k] * part[1] + A[corner[2] * size + k] * part[2];

  // How far the locks part about a root and leave the skin open, 0 to 1, where so many strands a square metre are due by now, if they may part there at
  // all; and into flow which way the hair about it lies
  const openAt = (root, dense, parts) => {
    const { count, due } = COAT.locks;
    gather(laid, count, root[0], root[1], root[2]);
    for (let k = 0; k < 3; k++) flow[k] = met[k + 2];
    const most = dense * count * count;
    return most > 1 && parts ? smooth(due[0], due[1], met[1] / most) : 0;
  };

  // the lock that takes in a hair at root, null for none
  const lockBy = (root, nx, ny, nz) => {
    for (let k = 0; k < 3; k++) near[k] = root[k] + COAT.locks.stray[0] * bell();
    return locks.at(near, nx, ny, nz);
  };
  const parted = COAT.locks.patch; // how long a hair is where they part (m)

  let put_ = 0;
  let spread = 0;
  // The short hair's lock about a root: the nearest of the middles scattered in cells of space so wide, into axis the way to it and into lock its numbers.
  const lockOf = (size) => {
    const cx = Math.floor(root[0] / size);
    const cy = Math.floor(root[1] / size);
    const cz = Math.floor(root[2] / size);
    // how far off the cells to both sides begin
    const ox = root[0] / size - cx;
    const oy = root[1] / size - cy;
    const oz = root[2] / size - cz;
    let best = Infinity;
    for (let q = 0; q < 81; q += 3) {
      const i = AROUND[q];
      const j = AROUND[q + 1];
      const k = AROUND[q + 2];
      const fx = i < 0 ? ox : i * (1 - ox);
      const fy = j < 0 ? oy : j * (1 - oy);
      const fz = k < 0 ? oz : k * (1 - oz);
      if ((fx * fx + fy * fy + fz * fz) * size * size >= best) continue;
      cellHash(cx + i, cy + j, cz + k, cell);
      const x = (cx + i + cell[0]) * size - root[0];
      const y = (cy + j + cell[1]) * size - root[1];
      const z = (cz + k + cell[2]) * size - root[2];
      const d = x * x + y * y + z * z;
      if (d >= best) continue;
      best = d;
      axis[0] = x;
      axis[1] = y;
      axis[2] = z;
      for (let u = 0; u < 4; u++) lock[u] = cell[u];
    }
  };

  let behind = 0; // how much the place strand s is rooted in lies behind her collar
  // how much of a bone strand s holds, among the first n of bones, and a weight put to it
  const holds = (bone, n) => {
    let q = 0;
    while (q < n && bones[q] !== bone) q++;
    return q < n ? weights[q] : 0;
  };
  const puts = (bone, n, much) => {
    let q = 0;
    while (q < n && bones[q] !== bone) q++;
    bones[q] = bone;
    weights[q] = much;
    return Math.max(n, q + 1);
  };

  // The bones of strand s: those of its triangle's three corners, the four heaviest of them.
  const bonesOf = () => {
    let used = 0;
    for (let v = 0; v < 3; v++) {
      for (let k = 0; k < 4; k++) {
        const share = SW[corner[v] * 4 + k] * part[v];
        if (!(share > 0)) continue;
        const bone = SI[corner[v] * 4 + k];
        let q = 0;
        while (q < used && bones[q] !== bone) q++;
        if (q === used) {
          bones[used] = bone;
          weights[used++] = 0;
        }
        weights[q] += share;
      }
    }
    // behind her collar it goes with the skin its end lies over: with that at its root it would stand up off her back as her neck sinks
    const end = COAT.collar.ends * s.length;
    if (behind > 0 && handsAt(ring, s.p[0] + end * s.d[0], s.p[1] + end * s.d[1], s.p[2] + end * s.d[2], hands)) {
      const shared = three.reduce((sum, bone) => sum + holds(bone, used), 0);
      for (let k = 0; k < 3; k++) used = puts(three[k], used, mix(holds(three[k], used), shared * hands[k], behind));
    }
    // the nearer hair on the band lies to it the more it goes along with it
    if (s.held > 0) {
      let q = 0;
      while (q < used && bones[q] !== neckBone) q++;
      if (q === used) {
        bones[used] = neckBone;
        weights[used++] = 0;
      }
      for (let k = 0; k < used; k++) weights[k] = weights[k] * (1 - s.held) + (k === q ? s.held : 0);
    }
    let whole = 0;
    for (let k = 0; k < 4; k++) {
      let m = -1;
      for (let q = 0; q < used; q++) if (weights[q] > 0 && (m < 0 || weights[q] > weights[m])) m = q;
      s.si[k] = m < 0 ? s.si[0] : bones[m];
      s.sw[k] = m < 0 ? 0 : weights[m];
      whole += s.sw[k];
      if (m >= 0) weights[m] = 0;
    }
    for (let k = 0; k < 4; k++) s.sw[k] /= whole || 1;
  };

  // The strand of a slot, if hair grows where it falls. It stands by itself and not in the loop: called for each it is soon compiled, and each step of
  // the loop need not take up all it holds anew.
  const grow = (slot) => {
    const place = ((spread + rnd()) / room) * sum;
    spread += step;
    if (spread >= room) spread -= room;
    let lo = 0;
    let hi = ends.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < place) lo = mid + 1;
      else hi = mid;
    }
    const a = (corner[0] = tris[lo * 3]);
    const b = (corner[1] = tris[lo * 3 + 1]);
    const c = (corner[2] = tris[lo * 3 + 2]);
    // the roots on one triangle keep apart: fewer gaps than by chance
    const n = nth[lo]++;
    cellHash(lo, 3, seed, cell);
    const r1 = Math.sqrt((cell[0] + n * 0.7548776662) % 1);
    const r2 = (cell[1] + n * 0.5698402910) % 1;
    const wa = (part[0] = 1 - r1);
    const wb = (part[1] = r1 * (1 - r2));
    const wc = (part[2] = r1 * r2);
    for (let k = 0; k < 3; k++) root[k] = P[a * 3 + k] * wa + P[b * 3 + k] * wb + P[c * 3 + k] * wc;
    let length = lay[a * 4 + 3] * wa + lay[b * 4 + 3] * wb + lay[c * 4 + 3] * wc;
    const clear = neck ? neck.over[a] * wa + neck.over[b] * wb + neck.over[c] * wc : 1; // how far outside the fitted skin it grows (m)
    // fitted hair already lies here
    if (neck && clear < least(root[0], root[1]) && at(neck.under, 1, 0) > COAT.over[1]) length = 0;
    const rx = root[0] - ring.c[0];
    const ry = root[1] - ring.c[1];
    const rb = rx * ring.b[0] + ry * ring.b[1];
    let hidden = false;
    let band = 0; // 1: it grows over the collar, -1: under it
    const stands = rx * ring.a[0] + ry * ring.a[1];
    // the ears of the modelled head hang beside the band and the marks of her neck, not under them
    const ear = !neck && REGIONS[region[a]].startsWith('ear');
    if (!ear && Math.hypot(rb, root[2]) < COLLAR.rx + 0.04 && Math.abs(stands) < COAT.collar.about) {
      const { edge } = COAT.collar;
      const short = stands < 0 && rb < 0 ? COAT.collar.short[1] : COAT.collar.short[0];
      const off = Math.abs(stands) - COLLAR.half;
      hidden = off < COAT.collar.hidden;
      if (off > 0) length *= mix(short, 1, smooth(0, COAT.collar.beside, off));
      else if (stands > edge) return;
      else length *= short;
      band = stands > 0 ? 1 : -1;
    }
    if (length < COAT.bare[1]) return;
    behind = stands < 0 ? smooth(0, -0.5, rb / (Math.hypot(rb, root[2]) || 1)) : 0;
    const free = loose[a] * wa + loose[b] * wb + loose[c] * wc;
    let nx = N[a * 3] * wa + N[b * 3] * wb + N[c * 3] * wc;
    let ny = N[a * 3 + 1] * wa + N[b * 3 + 1] * wb + N[c * 3 + 1] * wc;
    let nz = N[a * 3 + 2] * wa + N[b * 3 + 2] * wb + N[c * 3 + 2] * wc;
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    length *= Math.exp(0.16 * bell());
    const curly = wavy[a] * wa + wavy[b] * wb + wavy[c] * wc;
    const mine = trunk[a] * wa + trunk[b] * wb + trunk[c] * wc;
    let swells = 1;
    // near her head the corners know better: her throat is white there, whatever the old head had
    if (neck && clear < COAT.neck[2]) for (let k = 0; k < 3; k++) hue[k] = at(tone, 3, k);
    else {
      const spot = cellKey(Math.floor(root[0] / patch), Math.floor(root[1] / patch), Math.floor(root[2] / patch));
      const known = hues.at(spot);
      const from = known < 0 ? hues.open(spot) : known;
      if (known < 0) {
        coatAt(painted[lo], root[0], root[1], root[2], PART.fur, paint);
        if (from >= 0) {
          for (let k = 0; k < 3; k++) hues.held[from + k] = paint[k];
          // and the light of the swell it lies on
          if (mine > 0.5) {
            swellAt(root[0], root[1], root[2]);
            hues.held[from + 3] = swell.light;
          }
        }
      }
      swells = from < 0 ? 1 : hues.held[from + 3] || 1;
      for (let k = 0; k < 3; k++) hue[k] = from < 0 ? paint[k] : hues.held[from + k];
    }
    const paleHair = paleAt(hue[0], hue[1], hue[2]);
    const back = napeAt(ring, root[0], root[1], root[2]);
    const reaches = kindOf(0, paleHair, curly, mine, back);
    // a dark mark on her legs is of short hair, and keeps its edge
    if (curly <= 0.12 && mine < 0.5 && root[1] < COAT.nape) length = Math.min(length, mix(COAT.trim.body * 0.0095, COAT.tufts.long * 1.3, paleHair));
    let wound = null;
    // where the locks part and leave the skin open it stays short, but for the hair that reaches the collar
    const nape = band > 0 && rb < 0;
    const parts = band === 0 || nape || Math.abs(stands) - COLLAR.half > COAT.collar.ruff.near[1];
    const fills = mine > 0.5 ? COAT.trunk.fill : COAT.locks.fill;
    const winds = curly > 0.12 + 0.5 * rnd();
    const drawn = winds ? rnd() : 0;
    // one that is long wherever it grows need not ask what lies about it
    const sure = drawn >= fills[1];
    const some = band === 0 ? fills[0] : nape ? 0.42 : 0;
    if (winds && sure && drawn >= some) wound = lockBy(root, nx, ny, nz);
    const open = curly > 0.12 && !wound ? openAt(root, (due[lo] / sum) * (slot + 1), parts) : 0;
    if (winds && !sure && drawn >= mix(some, fills[1], open)) wound = lockBy(root, nx, ny, nz);
    if (!wound && curly > 0.12 && !nape) length *= mix(1, 0.45, smooth(0.12, 0.9, curly));
    length = Math.min(length, !wound && open > rnd() ? parted : Infinity);
    if (!wound && mine > 0.3) length = Math.min(length, COAT.trunk.alone);
    let pieces = 1;
    let t = 0.5;
    let satin = 0;
    let crest = 1;
    let common = 0;
    let warm = 0;
    if (wound) {
      // a long hair runs along its lock
      const L = COAT.locks;
      hairOf(wound, root, rnd(), rnd());
      // at the back of her skull it starts over the fitted hair, though its root lies under that
      if (clear < COAT.over[0] && wound.kind === 4 && rb < 0) HAIR.lift += COAT.over[0] - clear;
      length = HAIR.long;
      pieces = Math.max(1, Math.round(length / reaches));
      t = (Math.pow(rnd(), L.crowd) * (pieces - 0.5)) / pieces;
      const u = HAIR.from + length * t;
      const half = Math.min(0.0025, 0.45 * (length / pieces));
      alongHair(u - half, near);
      const { high, flank: falls } = HAIR;
      alongHair(u + half, s.d);
      HAIR.high = (HAIR.high + high) / 2;
      HAIR.flank = (HAIR.flank + falls) / 2;
      for (let k = 0; k < 3; k++) {
        s.p[k] = (s.d[k] + near[k]) / 2;
        s.d[k] -= near[k];
      }
      lockAt(wound, u);
      l = Math.sqrt(s.d[0] * s.d[0] + s.d[1] * s.d[1] + s.d[2] * s.d[2]) || 1;
      const ofTrunk = wound.kind === 4;
      const stray = L.stray[ofTrunk ? 2 : 1] * bell();
      for (let k = 0; k < 3; k++) s.d[k] = s.d[k] / l + stray * frame[3 + k];
      let climb = s.d[0] * frame[6] + s.d[1] * frame[7] + s.d[2] * frame[8];
      // where her skin curves away under one of her trunk, what grows far to its side still lies down
      if (ofTrunk && Math.abs(climb) > COAT.trunk.steep) {
        const over = climb - Math.sign(climb) * COAT.trunk.steep;
        for (let k = 0; k < 3; k++) s.d[k] -= over * frame[6 + k];
        climb -= over;
      }
      const flank = Math.max(-0.9, Math.min(0.9, HAIR.flank));
      const ta = 0.1 * bell();
      const tb = 0.1 * bell();
      // the face it turns to the light is that of its lock
      for (let k = 0; k < 3; k++) s.n[k] = frame[6 + k] - frame[3 + k] * (0.75 * flank + ta) - s.d[k] * (0.6 * climb + tb);
      // hair that hangs over her throat faces out of it, though the skin it grows on under her chin faces down
      if (wound.over) {
        const [x, y] = [s.p[0] - ring.c[0], s.p[1] - ring.c[1]];
        const b = x * ring.b[0] + y * ring.b[1];
        const by = L.face / (Math.hypot(b, s.p[2]) || 1);
        for (let k = 0; k < 3; k++) s.n[k] = s.n[k] * (1 - L.face) + (k < 2 ? ring.b[k] * b : s.p[2]) * by;
      }
      if (!wound.over) s.n[1] += L.sky[0] * wound.front + L.sky[1] * Math.max(0, -s.n[1]);
      if (ofTrunk) {
        // what lies on her trunk has the light of the swell it lies on
        const { root: dark, tip, pale, tail: own } = COAT.trunk;
        crest = mix(frame[9] * mix(dark, tip, smooth(0, 0.6, t)), 1, pale * paleHair);
        if (wound.tail) crest *= mix(1, mix(own.light[0], own.light[1], smooth(0.1, 0.8, Math.abs(HAIR.q))), paleHair);
        warm = 1 - smooth(0.5, 1, crest);
        // too few to close the coat, they lie lower, and are broader and longer below: no light comes in under them
        for (let k = 0; k < 3; k++) s.p[k] -= frame[6 + k] * HAIR.high * (1 - 1 / lack);
        // in the folds before and behind her arm a lock stands far over the skin: no hair lies farther off its root than it is long
        const far = Math.hypot(s.p[0] - root[0], s.p[1] - root[1], s.p[2] - root[2]);
        if (far > length) for (let k = 0; k < 3; k++) s.p[k] = root[k] + ((s.p[k] - root[k]) * length) / far;
      } else {
        const below = locks.top(s.p[0] - frame[6] * HAIR.high, s.p[1] - frame[7] * HAIR.high, s.p[2] - frame[8] * HAIR.high) - HAIR.high;
        crest = smooth(L.deep[0], -L.deep[1], below);
        warm = 1 - crest;
        const throat = wound.over ? wound.front : 0;
        crest = mix(mix(mix(L.shade[2], COAT.small.shade, smallAt(root)), mix(L.shade[0], L.shade[3], throat), wound.front), L.shade[1], crest);
        // white locks stand out from each other by their rims, and their roots lie in the shade of the next
        const { middle, rim, over, root: dark, up, least, curly: on, less, throat: smoothed } = L.white;
        const shown = paleHair * smooth(on[0], on[1], wound.curly) * (wound.kind === 3 ? mix(1, less[0], Math.max(smooth(less[1], less[2], wound.p[0]), smallAt(root))) : mix(1, smoothed, throat));
        crest = mix(crest, Math.max(least, crest * mix(middle, rim, smooth(over[0], over[1], Math.abs(HAIR.q))) * mix(dark, 1, smooth(0, up, t))), shown);
      }
      common = L.tone[0] * wound.tone + L.tone[1] * 2 * (HAIR.point - 0.5) + COAT.line[1] * lineTone(HAIR.line / COAT.line[0]);
    } else {
      // the lock it belongs to: the nearest of the middles scattered in cells of space
      // the pale hair of her legs lies in tufts instead
      const tufts = curly > 0.12 ? 0 : paleHair;
      axis.fill(0);
      lock.fill(0.5);
      if (tufts < 1) lockOf(mix(COAT.lock[0], COAT.lock[1], free));

      // the lay, turned about the skin's normal by the lock's angle and the hair's own
      let fx = at(lay, 4, 0);
      let fy = at(lay, 4, 1);
      let fz = at(lay, 4, 2);
      // short hair among locks lies as the long hair about it does, and where there is none yet as its own lock begins
      const known = curly > 0.12 && flow[0] * flow[0] + flow[1] * flow[1] + flow[2] * flow[2] > 0.25;
      const over = curly > 0.12 && !known ? locks.at(root, nx, ny, nz) : null;
      if (known) {
        fx = flow[0];
        fy = flow[1];
        fz = flow[2];
      } else if (over) {
        hairOf(over, root, 0.5, 0.5);
        lockAt(over, HAIR.from);
        fx = frame[4] * frame[8] - frame[5] * frame[7];
        fy = frame[5] * frame[6] - frame[3] * frame[8];
        fz = frame[3] * frame[7] - frame[4] * frame[6];
      }
      let d = fx * nx + fy * ny + fz * nz;
      fx -= nx * d;
      fy -= ny * d;
      fz -= nz * d;
      l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
      fx /= l;
      fy /= l;
      fz /= l;
      // and it neither turns nor leans together with those next to it, as short hair elsewhere does
      const alone = mix(1, COAT.locks.alone, smooth(0.12, 0.4, curly));
      let angle = alone * mix(COAT.turn[0], COAT.turn[1], free) * 2 * (lock[3] - 0.5) + COAT.stray * bell();
      if (tufts > 0) {
        const { turn } = COAT.tufts;
        angle += tufts * turn[1] * 2 * (noise3(root[0] / turn[2] + 3, root[1] / turn[2], root[2] / turn[2]) - 0.5);
      }
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      let bx = ny * fz - nz * fy;
      let by = nz * fx - nx * fz;
      let bz = nx * fy - ny * fx;
      let gx = fx * ca + bx * sa;
      let gy = fy * ca + by * sa;
      let gz = fz * ca + bz * sa;

      // Which piece of the hair this strand is. A hair leaves the skin at its angle and lies down along its length; long hair falls
      pieces = Math.max(1, Math.round(length / reaches));
      t = (Math.min(pieces - 1, Math.floor(rnd() * pieces)) + 0.5) / pieces;
      const rise = Math.min(0.85, Math.max(0.05, COAT.lift[0] + COAT.lift[1] * free + COAT.lift[2] * bell())) * mix(1, COAT.trunk.lift, mine) * mix(1, COAT.tufts.high, tufts);
      satin = curly > 0.12 ? 0 : 1 - paleHair;
      const fold = satin > 0 ? satin * FOLD.much * 2 * (noise3(root[0] / FOLD.long, root[1] / FOLD.wide, root[2] / FOLD.wide) - 0.5) : 0;
      const drift = satin > 0 ? noise3(root[0] / FOLD.wide + 9, root[1] / FOLD.wide, root[2] / FOLD.wide) : 0;
      const up = rise * (1 - COAT.lift[3] * t) + fold;
      const high = rise * (t - 0.5 * COAT.lift[3] * t * t);
      const flat = Math.sqrt(Math.max(0.05, 1 - up * up));
      const fall = free * 0.35 * t;
      // hairs of one lock lean together toward its middle line
      d = axis[0] * nx + axis[1] * ny + axis[2] * nz;
      const ax = axis[0] - nx * d;
      const ay = axis[1] - ny * d;
      const az = axis[2] - nz * d;
      const gather = alone * mix(COAT.gather[0], COAT.gather[1], free);
      const lean = (gather * 1.3 * Math.pow(t, 0.3)) / length;
      s.d[0] = gx * flat + nx * up + ax * lean;
      s.d[1] = gy * flat + ny * up + ay * lean - fall;
      s.d[2] = gz * flat + nz * up + az * lean;
      const run = length * t * 0.97;
      const go = gather * Math.pow(t, 1.3);
      bx = ny * gz - nz * gy;
      by = nz * gx - nx * gz;
      bz = nx * gy - ny * gx;
      const beside = mix(COAT.beside[0] * 2 * (lock[2] - 0.5), COAT.beside[2] * 2 * (drift - 0.5), satin) + COAT.beside[1] * bell();
      s.p[0] = root[0] + gx * run + nx * high * length + ax * go + bx * beside;
      s.p[1] = root[1] + gy * run + ny * high * length + ay * go - 0.5 * fall * run + by * beside;
      s.p[2] = root[2] + gz * run + nz * high * length + az * go + bz * beside;
      // the face it turns to the light: the skin's, tilted with its lock
      const ta = COAT.tilt * 2 * (lock[1] - 0.5) + 0.12 * bell();
      const tb = COAT.tilt * 2 * (lock[2] - 0.5) + 0.12 * bell() - fold;
      s.n[0] = nx + bx * ta + gx * tb;
      s.n[1] = ny + by * ta + gy * tb;
      s.n[2] = nz + bz * ta + gz * tb;
      if (tufts > 0) {
        const { turn, gather: lean, round, light, rim, tone: differ } = COAT.tufts;
        way0[0] = gx;
        way0[1] = gy;
        way0[2] = gz;
        way1[0] = bx;
        way1[1] = by;
        way1[2] = bz;
        tuftAt(s.p[0], s.p[1], s.p[2], way0, way1, cell);
        const aside = tufts * (turn[0] * tuft.turn - lean * 2 * tuft.beside);
        const face = tufts * round * 2 * tuft.beside;
        for (let k = 0; k < 3; k++) {
          s.d[k] += way1[k] * aside;
          s.n[k] += way1[k] * face;
        }
        const open = smooth(0, rim, tuft.rim);
        crest = mix(1, mix(light[0], light[1], open) * (1 + differ * (2 * tuft.rank - 1)), tufts);
        warm = tufts * (1 - open);
      }
      if (curly > 0.12) {
        // between the locks it lies in their shade, but where they part the light comes in
        const { deep, shade } = COAT.locks;
        if (mine > 0.5) crest = mix(swells * COAT.trunk.under, 1, COAT.trunk.pale * paleHair);
        else {
          warm = (1 - smooth(deep[0], -deep[1], locks.top(root[0], root[1], root[2]) - 0.001)) * (1 - 0.7 * open);
          crest = mix(1, mix(shade[1], shade[0], warm), smooth(0.12, 0.6, curly));
        }
        if (band < 1) s.n[1] += COAT.locks.sky[1] * Math.max(0, -s.n[1]) * smooth(0.6, 1, curly);
      }
    }
    if (curly > 0.12) {
      const { count } = COAT.locks;
      const up = wound ? HAIR.high : 0;
      const under = laid.open(cellKey(Math.floor((s.p[0] - up * frame[6]) / count), Math.floor((s.p[1] - up * frame[7]) / count), Math.floor((s.p[2] - up * frame[8]) / count)));
      if (under >= 0) {
        laid.held[under]++;
        if (wound) for (let k = 0; k < 3; k++) laid.held[under + k + 1] += s.d[k];
      }
    }
    for (let i = 0; i < 2; i++) {
      const way = i ? s.n : s.d;
      l = Math.sqrt(way[0] * way[0] + way[1] * way[1] + way[2] * way[2]) || 1;
      for (let k = 0; k < 3; k++) way[k] /= l;
    }

    // close behind her collar it lies flat: what stands off there would stand up as a crown when her neck sinks
    const flat = band < 0 ? behind * smooth(COAT.collar.flat, 0, -stands - COLLAR.half) : 0;
    if (flat > 0) {
      const climb = Math.max(0, s.d[0] * nx + s.d[1] * ny + s.d[2] * nz);
      const over = Math.max(0, (s.p[0] - root[0]) * nx + (s.p[1] - root[1]) * ny + (s.p[2] - root[2]) * nz);
      [nx, ny, nz].forEach((x, k) => {
        s.d[k] -= flat * climb * x;
        s.p[k] -= 0.2 * flat * over * x;
      });
    }
    if (band === 0 && (mine > 0.5 || root[1] < COAT.toes.up[0])) {
      const over = (s.p[0] - root[0]) * nx + (s.p[1] - root[1]) * ny + (s.p[2] - root[2]) * nz - COAT.stands;
      if (over > 0) {
        s.p[0] -= over * nx;
        s.p[1] -= over * ny;
        s.p[2] -= over * nz;
      }
    }
    // none is far longer than its hair: it would stand out of her outline
    s.length = Math.min(COAT.whole * length, COAT.sigma * (length / pieces) * mix(longer, 1, Math.max(satin, curly > 0.12 ? 0 : paleHair)) * Math.exp(COAT.spread[0] * Math.min(1.2, bell())));
    s.width = kindOf(1, paleHair, curly, mine, back) * mix(width, broad, satin) * Math.exp(mix(COAT.spread[1], COAT.satin, satin) * bell()) * mix(COAT.taper[0], wound ? COAT.locks.tip : COAT.taper[1], t * t);
    if (wound && wound.kind === 4) {
      s.length = Math.min(COAT.whole * length, s.length * Math.sqrt(lack));
      s.width *= lack;
    }
    const hides = wound ? COAT.locks.opacity : COAT.opacity;
    s.opacity = mix(hides[0], hides[1], rnd());
    s.band = band;
    s.held = 0;
    // the long hair of her back lies back from there, and only the short hair right under the band stands up at it
    if (band > 0 || (band < 0 && (rb > 0 || (wound ? wound.kind !== 4 : mine < 0.5 || -stands - COLLAR.half < COAT.collar.ruff.near[1])))) atCollar(s, ring, band, root, wound ? wound.rank : lock[0], rnd(), t < 0.6 ? (wound ? 0.35 : 1) : -1, stands);
    if (s.held > 0) s.width *= lack;
    // on her trunk both are 1
    if (root[0] < COAT.small.back[0] || root[1] < COAT.small.legs[0]) {
      s.width *= fineAt(0, root);
      s.length *= fineAt(1, root);
    }
    toe.nail = false;
    if (root[1] < COAT.toes.up[0]) {
      onToe(paws, s);
      crest *= toe.light;
      warm = Math.max(warm, 1 - toe.light);
    }
    let grey = 0;
    // a hair that hangs out over her white throat is white there: black ones would stand on it as spikes
    const any = neck ? rnd() : 1;
    const black = neck !== null && any < at(neck.dark, 1, 0) && any < neck.blackAt(s.p[0], s.p[1], Math.abs(s.p[2]));
    const held = wound && (wound.kind === 3 || wound.tail) ? wound.p : null;
    // the hairs of one line of a lock wear one tone: streaks run through it as fine lines
    if (held) cellHash(wound.id, Math.floor(HAIR.line / COAT.line[0]), 11, cell);
    const { edge } = COAT.trunk;
    const plainly = (!held || smallAt(root) > 0.5) && root[1] > edge[0] && root[1] < edge[1] ? edge[2] : 0;
    // and nowhere but on her tail does one carry its colour farther than that past the end of it
    const out = wound && wound.tail ? 0 : Math.max(plainly, 1 - COAT.carry / (Math.hypot(s.p[0] - root[0], s.p[1] - root[1], s.p[2] - root[2]) + 1e-6));
    for (let k = 0; k < 3; k++) axis[k] = root[k] + (s.p[k] - root[k]) * out;
    const mark = marks[lo] && !black && !ear ? markAt(marks[lo], axis, s.p, rnd(), held, cell[0]) : null;
    const plain = toe.nail || black || hidden || mark !== null;
    // at its full length it would draw a fine mark out down the leg
    if (mark !== null && mark.fine) {
      s.length = Math.min(s.length, COAT.mark[0]);
      s.width *= COAT.mark[1];
    }
    if (hidden && !mark) coatAt(painted[lo], root[0], root[1], root[2], PART.fur, paint);
    for (let k = 0; k < 3; k++) {
      const x = toe.nail ? COAT.toes.nail.colour[k] : black ? COAT.ears.colour[k] : mark ? LIN[mark.tone][k] : hidden ? paint[k] * COAT.collar.tone : hue[k];
      grey += x / 3;
      s.colour[k] = x;
    }
    const pale = smooth(0.2, 0.5, grey);
    const chin = neck && curly > 0.6 ? 1 - smooth(0, COAT.under[1], clear) : 0;
    warm = Math.max(warm, chin);
    // the light in the shade of white hair is warm
    for (let k = 0; k < 3; k++) s.colour[k] = srgb(s.colour[k] * mix(1, COAT.locks.warm[k], warm * pale));
    const vary = grey < 0.12 ? mix(COAT.vary[0], COAT.vary[1], smooth(0.03, 0.12, grey)) : mix(COAT.vary[1], COAT.vary[2], pale);
    if (!wound) common = COAT.common * vary * 3.46 * (lock[0] - 0.5);
    const own = vary * Math.sqrt(1 - COAT.common * COAT.common) * bell() * kindOf(3, paleHair, curly, mine, back);
    if (chin) crest = Math.min(crest, mix(1.1, COAT.under[0], chin));
    const { inner } = COAT;
    if (s.p[1] < inner.low[0]) crest *= mix(1, inner.light, paleHair * smooth(inner.low[0], inner.low[1], s.p[1]) * smooth(0, 0.8, s.p[2] > 0 ? -nz : nz));
    // the mean of the tones stays the coat's
    s.shade = (wound ? 1 : mix(mix(COAT.root[0], 1, 0.4 * pale), COAT.root[1], smooth(0, 0.8, t))) * Math.exp(common + own - 0.5 * vary * vary) * crest * mix(COAT.ink, 1, smooth(0.02, 0.08, grey));
    // the long black hair of her trunk and her neck shines by the way its lock lies, and its strands are wisps
    const wisp = (wound ? wound.kind === 4 : mine > 0.5) || (curly > 0.12 && root[1] > COAT.nape && !ear);
    s.gloss = mix(COAT.gloss[0], COAT.gloss[1], smooth(0.05, 0.3, grey)) * mix(1, dull, satin) * (wisp ? crest * few : 1);
    s.one = wisp && s.gloss > 0;
    s.uv[0] = plain ? ATLAS.none[0] : at(UV, 2, 0);
    s.uv[1] = plain ? ATLAS.none[1] : at(UV, 2, 1);

    if (band > 0) s.held = 1 - smooth(COAT.collar.held[0], COAT.collar.held[1], Math.abs((s.p[0] - ring.c[0]) * ring.a[0] + (s.p[1] - ring.c[1]) * ring.a[1]) - COLLAR.half);
    bonesOf();

    const heavy = wa > wb && wa > wc ? a : wb > wc ? b : c;
    s.region = region[heavy];
    // a lean of one moves a hair's tip by its length: less near the root, and it turns there the more the farther out
    const flex = COAT.flex[0] + COAT.flex[1] * free;
    s.sway[0] = flex * length * t * t;
    s.sway[1] = flex * 2 * t;
    s.long = free > 0.5;
    put(put_++, s);
  };
  for (let slot = 0; slot < room && ends.length; slot++) {
    if ((slot & 127) === 127) yield slot / room;
    grow(slot);
  }
  return { strands: put_, area: skin, wider, triangles: ends.length, locks: locks.list.length };
}

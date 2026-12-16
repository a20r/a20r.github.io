// Geometry and kinematic contract shared by the physics, the 3D model and the app.
// Units: metres, kilograms, radians, seconds.
//
// Frame coordinates (body "frame"): origin at the bottom bracket centre,
// +X forward, +Y up, +Z to the rider's right (drive side).
//
// "Design pose" = the pose drawn on the builder's CAD sheet, which shows the
// fork at sag (45 mm into its travel) and the shock topped out. The sheet draws
// two 29 in wheels; the bike runs a 27.5 rear, so it sits about 1 deg slacker.

const deg = Math.PI / 180;
const rotZ = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];

// ---------------------------------------------------------------- CAD sheet
export const CAD = {
  reach: 0.433,
  stackAboveAxles: 0.542, // the sheet measures stack from the wheel-axle line
  effectiveTopTube: 0.565,
  headTubeLength: 0.097,
  headAngle: 64.5 * deg,
  seatAngle: 76.7 * deg,
  seatTubeLength: 0.380,
  chainstay: 0.435,
  bbDrop: 0.035,
  frontCentre: 0.749,
  forkAxleToCrown: 0.516, // sagged
};

// ------------------------------------------------------------------- wheels
export const WHEEL = {
  // Mullet: 29 front, 27.5 rear. The top-level bsd and rimOuterRadius are the front (29) values.
  bsd: 0.622,
  rimOuterRadius: 0.3175,
  rimInnerWidth: 0.030,
  rimOuterWidth: 0.035,
  rimDepth: 0.021,
  spokeCount: 32,
  // rotorZ: rotor plane, non-drive side. cogZ: freewheel cog plane (= chainline).
  front: { bsd: 0.622, rimOuterRadius: 0.3175, tyreRadius: 0.376, tyreSection: 0.0635, hubWidth: 0.110, axleDia: 0.015, rotorDia: 0.180, rotorZ: -0.0445 },
  rear: { bsd: 0.584, rimOuterRadius: 0.2985, tyreRadius: 0.355, tyreSection: 0.061, hubWidth: 0.135, axleDia: 0.010, rotorDia: 0.180, rotorZ: -0.052, cogZ: 0.052 },
  rotorThickness: 0.0023,
};

// --------------------------------------------------------------- drivetrain
export const DRIVE = {
  chainringTeeth: 30,
  cogTeeth: 18,
  chainPitch: 0.0127,
  chainline: 0.052, // +Z
  crankLength: 0.165,
  pedalSpindleZ: 0.083, // |z| of the crank-arm outer face where the pedal threads in
  bbShellWidth: 0.073,
  // Crankbrothers Mallet E; qFactor is the platform centre's distance outboard of the crank face.
  pedal: { qFactor: 0.057, bodyLength: 0.094, bodyWidth: 0.0765, bodyThickness: 0.0184, pinsPerSide: 6 },
};
DRIVE.ratio = DRIVE.chainringTeeth / DRIVE.cogTeeth;

// --------------------------------------------------------------- suspension
export const FORK = {
  travel: 0.150,
  axleToCrownExtended: 0.561,
  offset: 0.051,
  stanchionDia: 0.035,
  stanchionSpacing: 0.130, // centre to centre
  designTravel: 0.045, // travel used in the design pose (561 - 516)
  lowerCupStack: 0.0122,
};

export const SHOCK = {
  eyeToEye: 0.165, // fully extended
  stroke: 0.045,
  // Air-can eyelet on the gusset hole farther from the swingarm, frame coords. Do not round: q = 0 must stay inside the stroke.
  frameMount: [0.1493, 0.3602, 0],
  swingarmEye: [0.0, 0.291, 0], // trunnion axis of the damper head between the uprights, swingarm coords
  trunnionWidth: 0.054,
};

export const DROPPER = { travel: 0.150, postDia: 0.0316 };

// ODI Vanquish Lock-On. Lengths run along the bar from the outboard end; angles are about the
// grip axis from the top of the bar toward the rider.
export const GRIP = {
  length: 0.135,
  endBeyondBar: 0.003,
  endBand: 0.0045,
  patternLength: 0.115,
  flangeLength: 0.006,
  flangeTaper: 0.0035,
  flangeDia: 0.039,
  clampWidth: 0.0065,
  clampDia: 0.0315,
  bodyDia: 0.03275,
  endBandDia: 0.0335,
  grooveDepth: 0.0016,
  latticePitch: 0.0164,
  periodsAlong: 7,
  rowsAround: 8,
  fingerZoneCentre: 145 * deg,
  fingerZoneWidth: 90 * deg,
  wedgeCentre: 180 * deg,
  flangeFaceFromBarEnd: 0.1255, // inboard face of the rubber flange; the lock ring sits inboard of it
};

// Clamp centres along the bar, measured inboard from the grip flange face.
export const CONTROLS = { brakeClampFromFlange: 0.046, dropperClampFromFlange: 0.030 };

// External lines: rear brake hose and dropper cable run under the down tube in open double guides.
export const ROUTING = {
  hoseDia: 0.005,
  cableDia: 0.004,
  downTubeGuides: [0.545, 0.325, 0.150], // along the down tube axis from the BB
  guideSlotZ: 0.0035, // hose at +z, cable at -z
  hoseStandOff: 0.0050, // line centre below the tube surface at a guide
  cableStandOff: 0.0045,
};

// ------------------------------------------------------------- frame points
const ha = CAD.headAngle;
const sa = CAD.seatAngle;
const steerUp = [-Math.cos(ha), Math.sin(ha), 0]; // unit, along the steerer, pointing up
const steerFwd = [Math.sin(ha), Math.cos(ha), 0]; // unit, perpendicular, pointing forward
const seatUp = [-Math.cos(sa), Math.sin(sa), 0];
const seatFwd = [Math.sin(sa), Math.cos(sa), 0];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

const stack = 0.5773; // from the BB; 542 above the axle line plus the 35 mm drop
const htTop = [CAD.reach, stack, 0];
const htBottom = add(htTop, steerUp, -CAD.headTubeLength);
const crownSeat = add(htBottom, steerUp, -FORK.lowerCupStack);
const seatAxisFoot = [0.004, 0, 0]; // where the seat-tube axis crosses the BB height
const seatTubeTop = add(seatAxisFoot, seatUp, CAD.seatTubeLength);
const rearAxle = [-Math.sqrt(CAD.chainstay ** 2 - CAD.bbDrop ** 2), CAD.bbDrop, 0];

// Points are given in the local frame of the body they belong to.
export const PT = {
  frame: {
    bb: [0, 0, 0],
    headTubeTop: htTop,
    headTubeBottom: htBottom,
    crownSeat,
    seatTubeTop,
    seatAxisFoot,
    // tube centre-line junctions used by the model
    topTubeAtSeatTube: [-0.0765, 0.318, 0],
    topTubeAtHeadTube: add(htTop, steerUp, -0.030),
    downTubeAtHeadTube: add(htBottom, steerUp, 0.028),
    shockMount: SHOCK.frameMount,
    shockGussetTop: [0.168, 0.420, 0], // where the gusset plates meet the top tube
    shockSpareHole: [0.1397, 0.3557, 0], // empty second hole in the gusset plates
    gussetStar: [0.1537, 0.3864, 0], // centre of the star cut-out
    gussetPlateZ: 0.017, // |z| of each 4 mm gusset plate centre (inner faces 30 mm apart)
    bottleBossLower: [0.1463, 0.1937, 0],
    bottleBossUpper: [0.1887, 0.2416, 0],
    // Dropper cable enters the front of the seat tube here (estimated; hidden in every photo).
    dropperPort: [-0.0181, 0.1583, 0],
    dropperPortDir: [-0.686, 0.728, 0],
    dropperCableGap: [0.020, 0.121, -0.004], // where the cable passes between the uprights under the truss brace
  },
  swingarm: {
    pivot: [0, 0, 0],
    rearAxle,
    shockEye: SHOCK.swingarmEye,
    uprightZ: 0.036, // |z| of the two uprights at the pivot rings
    uprightTopZ: 0.0405,
    crossTubeHalfLength: 0.058,
    trunnionHousingInnerZ: 0.0275, // |z| of the inner face of each trunnion bearing housing
    dropoutZ: 0.0725, // |z| of the dropout plate centre
    caliper: [-0.373, 0.086, -0.052], // rear caliper body centre, straddling the rotor
    caliperPort: [-0.353, 0.108, -0.066], // where the rear brake hose enters the caliper
  },
  steer: {
    // steer frame: origin at the crown race seat, +Y up the steerer, +X forward
    crown: [0, 0, 0],
    headTubeBottom: [0, FORK.lowerCupStack, 0],
    headTubeTop: [0, FORK.lowerCupStack + CAD.headTubeLength, 0],
    stemClamp: [0, FORK.lowerCupStack + CAD.headTubeLength + 0.049, 0], // steerer clamp centre
    barClamp: [0.033, FORK.lowerCupStack + CAD.headTubeLength + 0.049, 0], // 33 mm reach
    // nominal bar: 825 wide, 63.5 mm rise, 12 back / 5 up, riser plane rolled 4 deg forward of the steerer
    barLowerBend: [0.033, FORK.lowerCupStack + CAD.headTubeLength + 0.049, 0.075], // +/- z
    barUpperBend: [0.0373, FORK.lowerCupStack + CAD.headTubeLength + 0.1104, 0.142], // +/- z
    barBraceEnd: [0.0368, FORK.lowerCupStack + CAD.headTubeLength + 0.1029, 0.1338], // cross brace axis on the riser centreline, +/- z
    gripCentre: [-0.0050, FORK.lowerCupStack + CAD.headTubeLength + 0.1317, 0.3475], // +/- z
    barEnd: [-0.0184, FORK.lowerCupStack + CAD.headTubeLength + 0.1385, 0.4125], // +/- z
    stanchionTop: [FORK.offset - 0.012, -0.015, FORK.stanchionSpacing / 2], // +/- z
  },
  forkLower: {
    // origin at the front axle centre, same orientation as the steer frame
    axle: [0, 0, 0],
    caliper: [-0.047, 0.064, -0.0445], // front caliper body centre, behind the non-drive leg
    caliperPort: [-0.060, 0.090, -0.058], // where the front brake hose enters the caliper
  },
  crank: {
    pedalR: [DRIVE.crankLength, 0, DRIVE.pedalSpindleZ],
    pedalL: [-DRIVE.crankLength, 0, -DRIVE.pedalSpindleZ],
  },
  saddle: {
    // saddle frame: origin on the seat-tube axis at the collar when fully dropped,
    // +Y up the seat tube, +X forward. The body slides along +Y by the dropper travel.
    sealHeadTop: [0, 0.087, 0], // top of the fixed lower post (frame side) at q = 0; owner photo shows about 85 mm of post
    railClamp: [0, 0.122, 0],
    // nominal saddle extents in the saddle frame (before levelling), for contact points
    saddleLength: 0.260,
    saddleWidth: 0.140,
    levelAngle: -(90 * deg - sa), // rotate about Z by this to make the saddle level
    railTilt: 6 * deg, // rails sit nose-up of level by this much on the owner's bike
    clampToNose: 0.135, // rail clamp centre forward to the nose tip
    stack: 0.042, // rail axis up to the top surface above the clamp
  },
};

export const TUBE = {
  topTube: 0.0318,
  downTube: 0.0381,
  seatTube: 0.0349,
  headTubeOD: 0.0495,
  headTubeID: 0.044,
  bbShellOD: 0.042,
  pivotRingOD: 0.058,
  upright: 0.0254,
  crossTube: 0.032,
  seatStay: 0.014,
  chainStayFront: 0.024,
  chainStayRear: 0.016,
  bar: 0.0222,
  barBrace: 0.016,
  barClamp: 0.0318,
  steerer: 0.0286,
};

// ---------------------------------------------------------- kinematic tree
// Child pose relative to parent: translate(origin) * rotate(rot0) * joint(q).
// Joint axes are expressed in the child frame. Sign conventions:
//   swingarm   q > 0  compresses the rear suspension (axle moves up)
//   steer      q > 0  turns the bars to the left
//   forkLower  q > 0  compresses the fork (0 = topped out)
//   wheels     q > 0  rolls forward
//   crank      q > 0  pedals forward; at q = 0 the drive-side arm points forward
//   saddle     q > 0  raises the saddle (0 = fully dropped)
export const BODIES = [
  { name: 'frame', parent: null, joint: { type: 'floating' } },
  { name: 'swingarm', parent: 'frame', origin: [0, 0, 0], rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'rearWheel', parent: 'swingarm', origin: rearAxle, rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'steer', parent: 'frame', origin: crownSeat, rot0: rotZ(90 * deg - ha),
    joint: { type: 'revolute', axis: [0, 1, 0], qDesign: 0, min: -75 * deg, max: 75 * deg } },
  { name: 'forkLower', parent: 'steer', origin: [FORK.offset, -FORK.axleToCrownExtended, 0], rot0: [0, 0, 0, 1],
    joint: { type: 'prismatic', axis: [0, 1, 0], qDesign: FORK.designTravel, min: 0, max: FORK.travel } },
  { name: 'frontWheel', parent: 'forkLower', origin: [0, 0, 0], rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'crank', parent: 'frame', origin: [0, 0, 0], rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'pedalR', parent: 'crank', origin: PT.crank.pedalR, rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'pedalL', parent: 'crank', origin: PT.crank.pedalL, rot0: [0, 0, 0, 1],
    joint: { type: 'revolute', axis: [0, 0, -1], qDesign: 0 } },
  { name: 'saddle', parent: 'frame', origin: seatTubeTop, rot0: rotZ(90 * deg - sa),
    joint: { type: 'prismatic', axis: [0, 1, 0], qDesign: DROPPER.travel, min: 0, max: DROPPER.travel } },
];

export const JOINT_NAMES = BODIES.filter((b) => b.parent).map((b) => b.name);

// ------------------------------------------------------------ mass estimates
// com is in the body's local frame; inertia is the diagonal about the com in
// local axes [Ixx, Iyy, Izz]. Estimates from published component weights.
export const MASS = {
  frame: { m: 3.9, com: [0.19, 0.31, 0], I: [0.085, 0.060, 0.140] },
  swingarm: { m: 1.65, com: [-0.21, 0.11, 0], I: [0.012, 0.035, 0.045] },
  rearWheel: { m: 2.45, com: [0, 0, 0], I: [0.087, 0.087, 0.166] },
  steer: { m: 2.3, com: [0.012, 0.07, 0], I: [0.060, 0.042, 0.022] },
  forkLower: { m: 0.95, com: [-0.005, 0.20, 0], I: [0.016, 0.004, 0.013] },
  frontWheel: { m: 2.45, com: [0, 0, 0], I: [0.112, 0.112, 0.215] },
  crank: { m: 0.9, com: [0, 0, 0.012], I: [0.0035, 0.0075, 0.0080] },
  pedalR: { m: 0.212, com: [0, 0, 0.051], I: [0.00018, 0.00033, 0.00016] },
  pedalL: { m: 0.212, com: [0, 0, -0.051], I: [0.00018, 0.00033, 0.00016] },
  saddle: { m: 0.5, com: [-0.01, 0.10, 0], I: [0.0030, 0.0025, 0.0012] },
};

// --------------------------------------------------------------- parts list
// Prices are the owner's original quote; saddle, grips, pedals and rear tyre were swapped later and keep the quoted figure.
export const PARTS = [
  { id: 'frame', name: 'Frame', desc: 'Monē Hijole H2, Turbo, Öhlins shock, Nepal badge', price: 3760 },
  { id: 'bb', name: 'Bottom bracket', desc: 'Profile Euro, gold', price: 72 },
  { id: 'headset', name: 'Headset', desc: 'Enduro MaxHit', price: 125 },
  { id: 'bar', name: 'Bar', desc: 'Monē Light Bar', price: 220 },
  { id: 'stem', name: 'Stem', desc: 'Monē 35 mm, 31.8 clamp', price: 125 },
  { id: 'grips', name: 'Grips', desc: 'ODI Vanquish Lock-On, purple', price: 20 },
  { id: 'crank', name: 'Cranks', desc: 'Profile Race crankset, black, 165 mm', price: 331 },
  { id: 'chainring', name: 'Chainring', desc: 'Profile Imperial, gold, 30t', price: 58 },
  { id: 'fork', name: 'Fork', desc: 'Cane Creek Helm 150 mm, purple', price: 770 },
  { id: 'brakes', name: 'Brakes', desc: 'TRP Slate EVO', price: 210 },
  { id: 'rotors', name: 'Rotors', desc: 'TRP Evo 2.3 mm', price: 90 },
  { id: 'brakeAdapter', name: 'Brake adapter', desc: 'ISO to post, 180 rear', price: 12 },
  { id: 'wheels', name: 'Wheels', desc: 'Custom build per quote, 29 front and 27.5 rear, freewheel included', price: 901 },
  { id: 'dropper', name: 'Dropper post', desc: 'Thomson Covert 150 mm, gold Paul Dropper Trigger', price: 150 },
  { id: 'saddle', name: 'Saddle', desc: 'SDG Bel-Air V3 Terra Firma, Lux-Alloy rails, 260 x 140 mm', price: 195 },
  { id: 'chain', name: 'Chain', desc: 'The Shadow Conspiracy Interlock V2 half link, 3/32" Race, grey-black', price: 49 },
  { id: 'tires', name: 'Tires', desc: 'Maxxis Assegai 29 x 2.5 front, Schwalbe Nobby Nic 27.5 x 2.4 rear', price: 170 },
  { id: 'brass', name: 'Brass', desc: 'Monē Party Pack', price: 135 },
  { id: 'pedals', name: 'Pedals', desc: 'Crankbrothers Mallet E, black', price: 185 },
];
// Visible on the bike but not on the parts list (no price).
export const EXTRAS = [{ id: 'extras', name: 'Bottle cage', desc: 'Purple cage on the down tube' }];

export const AXES = { steerUp, steerFwd, seatUp, seatFwd };

export const SPEC = { CAD, WHEEL, DRIVE, FORK, SHOCK, DROPPER, GRIP, CONTROLS, ROUTING, PT, TUBE, BODIES, JOINT_NAMES, MASS, PARTS, EXTRAS, AXES };
export default SPEC;

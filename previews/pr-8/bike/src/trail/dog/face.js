// Owner: fiona face. The bare parts of her face beside the eyes, as one mesh: the nose with its nostrils, her black lips, gums, cheeks, palate, teeth
// and tongue. All of it is wet, all of it moves with the jaw, her smile and her breath. In the frame of the head's file.

import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2, Vector4 } from 'three';
import { tinted } from './tint.js';

export const FACE = {
  hinge: [-0.818, -0.398], // the jaw's joint, where the page gives no other
  open: 0.5, // rad the jaw is open in the pose the smile was measured in (skeleton.js, jawOpen)
  smile: [1.06, 1.57], // how much of that smile she has with her jaw so wide, and how late it comes: half open her lips hardly lift
  // from pebble to pebble, eye spacings, and how high they stand: her nose, her tongue, the fine wrinkles of her lips
  cell: [0.0090, 0.0062, 0.0072],
  relief: [0.00010, 0.000012, 0.00015],
  run: 0.30, // the lips' wrinkles run across them: how much longer they are than wide, the other way round
  dull: 0.35, // how much of a wet surface's shine the black skin of her lips has, but for the drops on it
  rough: [0.60, 0.66], // the wet front of the nose, its drier top
  wet: [0.82, 0.24], // the dry and the wet end of lips and gums
  tooth: 0.34, // how rough her teeth are
  graze: 0.25, // how much of a light's glint her nose gives where it is seen from the side
  film: [0.42, 0.80, 0.34], // the damp on her nose: how rough it lies, how much of it there is, how much of the pebbles shows through it
  room: [0.3, 0.42], // what a surface that looks down and one that looks up mirror of the room round her: her own chest, the floor and her brow stand there
  flesh: [0.42, 0.10, 0.13], // how far light goes round in the tongue and the gums
  shade: [[0.395, 0.228, 0.290], [0.420, 0.230, 0.240]], // the tongue behind the teeth, where the sky's light gets and the sun's does not; its side toward the open corner
  // of the colours in the file, in the studio and in the woods: her tongue's, whose pink leans to blue, and her teeth's
  mauve: [[0.76, 0.59, 0.79], [0.93, 0.88, 1.13]],
  ivory: [[0.70, 0.69, 0.66], [0.92, 0.92, 0.90]],
  crease: [0.34, 0.0045, 0.018], // down the middle of her tongue: how dark, how wide, how far to her right in front (eye spacings, at rest)
  // the strokes on her tongue: from one to the next (eye spacings), how dark they are on her right and on her left, and the few dots; their colour
  stroke: [0.0088, 1.00, 0.78, 0.65],
  strokes: [0.46, 0.28, 0.38],
  rim: [[1.12, 1.10, 0.92], [1.30, 1.22, 0.92]], // of its colour on its smooth rim, and at the very edge
  grey: [0.55, 0.62], // where no light gets: how much of its colour it loses in its middle, how dark that is against its sides
  shut: [0.27, 0.6], // of her lips' colour in the file, the front one, which is bluer, and the rest: shut they lie in each other's shade
  // the water along the crest of the lower lip's folds, in short bows on the upper side of each: from one to the next (eye spacings), how far they are
  // bent, how high on each they lie and how wide they are, how many there are, how near the crest they begin (share of the fold), how light they are,
  // how rough, how much of a light's glint they give back, how much of them is seen with her mouth half open, when the crest looks away from the
  // light, and how much smaller the points are that stand on the lip itself, by the corner of the mouth and
  // in front, and how near the top of a pebble they begin
  drops: { cell: 0.028, bent: 0.020, high: [0.42, 0.40], some: [0.1, 0.3], from: [0.34, 0.55], tone: [0.25, 0.24, 0.235], rough: 0.50, much: 2.2, glint: 0.9, half: 0.15, fine: 0.45, point: [0.76, 0.90] },
  // the side of the lower lip: from one soft lobe to the next and from fleck to fleck (eye spacings), how dark and how light they are, how dark its crest
  lobes: { cell: 0.085, fleck: 0.0160, tone: [0.65, 1.35], flecks: [0.70, 1.25], crest: 0.50 },
  round: [[0.9, 0.7, - 0.2], [0.5, 0.6, 0.0]], // how far the light goes round her tongue: its side toward the open corner of her mouth, its hanging blade
  root: [0.70, -0.405], // where the tongue's blade leaves the teeth, the jaw shut
  droop: 0.36, // rad its tip hangs lower for its own weight, all of it out
};

const CELLS = 16; // pebbles across the picture, which repeats

// How much of her smile goes with a jaw open rad radians: the lips, the skin and the hair on it take the same.
export const smileOf = (open) => FACE.smile[0] * Math.min(1, Math.max(0, open / FACE.open)) ** FACE.smile[1];

// The pebbles from above: red and green the slopes of their surface, blue its height. Round bumps that run into each other: with a groove
// round each of them it would look like leather.
function pebbles() {
  const S = 192;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const at = Array.from({ length: CELLS * CELLS }, () => [0.5 + 0.8 * (rnd() - 0.5), 0.5 + 0.8 * (rnd() - 0.5), 0.6 + 0.4 * rnd()]);
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * CELLS;
    const v = (y / S) * CELLS;
    const cu = Math.floor(u);
    const cv = Math.floor(v);
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const c = at[((cv + j + CELLS) % CELLS) * CELLS + ((cu + i + CELLS) % CELLS)];
      const dx = cu + i + c[0] - u;
      const dy = cv + j + c[1] - v;
      sum += c[2] * Math.exp(-6 * (dx * dx + dy * dy));
    }
    h[y * S + x] = Math.min(1, sum);
  }
  const data = new Uint8Array(S * S * 4);
  const H = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    // slopes for a change of height by one over one cell, held within ±4
    const k = (S / CELLS) / 2 / 4;
    data[o] = 255 * Math.min(1, Math.max(0, 0.5 + 0.5 * k * (H(x + 1, y) - H(x - 1, y))));
    data[o + 1] = 255 * Math.min(1, Math.max(0, 0.5 + 0.5 * k * (H(x, y + 1) - H(x, y - 1))));
    data[o + 2] = 255 * H(x, y);
    data[o + 3] = 255;
  }
  const t = new DataTexture(data, S, S, RGBAFormat, UnsignedByteType);
  t.name = 'dogNose';
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const f = (x) => { const s = Number(x).toFixed(6); return s.includes('.') ? s : `${s}.0`; };
const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;

const VERTEX = /* glsl */ `
attribute vec3 facePush;
attribute vec3 faceAfter; // the normal once the move is made; normal is the one before it
attribute vec4 faceKind; // share in the jaw, kind (0 lips and gums, 1 tongue, 2 teeth, 3 nose), how far out on the tongue's blade, how strong the palate's ridges are (to 0.5) or how much of a frill the lower lip is (from 0.5 on), how wet or how near the tongue's rim
attribute vec2 faceLight; // how much of the light round her reaches it: mouth half open with the tongue in, wide open with it out
uniform vec4 uJaw; // how far open (rad), the hinge, her smile
uniform vec4 uTongue; // how far out, to her right, up (rad), how much light the opening lets in
varying vec3 vFaceAt;
varying vec3 vFaceN;
varying vec3 vFace; // light, wet, blade (below nothing on the lips: how much of a frill the lower one is)
varying float vKind;
varying vec3 vBlade; // on her tongue at rest: how far to a side, how far out along its blade, how near its rim
vec2 faceRound( vec2 p, float a ) { float c = cos( a ), s = sin( a ); return vec2( c * p.x + s * p.y, c * p.y - s * p.x ); }
vec3 facePlace;
vec3 faceNormal;
vec3 faceTone;
void facePose() {
	bool tongue = faceKind.y > 0.5 && faceKind.y < 1.5, lip = faceKind.y < 0.5;
	float much = tongue ? uTongue.x * uTongue.x * ( 3.0 - 2.0 * uTongue.x ) : uJaw.w, share = faceKind.x;
	vec3 p = position, d = facePush * much, n = normalize( mix( normal, faceAfter, much ) );
	// what lies on the skin is laid on it wide open, or it would be drawn out as she opens her mouth
	vFaceAt = position + ( tongue ? facePush : vec3( mix( facePush.xy, faceRound( facePush.xy, - ${f(FACE.open)} ), share ), facePush.z ) );
	vFaceN = lip ? faceAfter : n;
	if ( tongue ) {
		p += d;
		d = vec3( 0.0 );
		// on its way out it first rises over the front teeth, then slides, and the canines hold its sides in while they stand beside it, less and less beyond them
		float rise = smoothstep( 0.0, 0.25, uTongue.x );
		p.y += rise * 0.13 * pow( 1.0 - much, 1.4 ) * smoothstep( 0.40, 0.64, p.x );
		float room = mix( 0.154, 0.200, clamp( ( p.y + 0.525 ) / 0.160, 0.0, 1.0 ) ) + 1.9 * pow( max( p.x - 0.63, 0.0 ), 1.35 );
		float held = rise * smoothstep( 0.28, 0.58, p.x ) * ( 1.0 - smoothstep( - 0.385, - 0.3, p.y ) );
		// all of it out it lies over the canine on her right
		if ( p.z > 0.0 ) held *= 1.0 - smoothstep( 0.6, 1.0, much ) * smoothstep( 0.45, 0.62, p.x );
		p.z *= 1.0 - held * ( 1.0 - min( 1.0, room / max( abs( p.z ), 0.001 ) ) );
		// the blade swings about the edge of the teeth, its tip farthest
		float k = faceKind.z * faceKind.z;
		vec3 r = vec3( ${f(FACE.root[0])}, ${f(FACE.root[1])}, 0.0 );
		p -= r;
		float down = ( ${f(FACE.droop)} * much - uTongue.z ) * k;
		p.xy = faceRound( p.xy, down );
		n.xy = faceRound( n.xy, down );
		p.xz = faceRound( p.xz, uTongue.y * k );
		n.xz = faceRound( n.xz, uTongue.y * k );
		p += r;
	}
	// the lip covers the lower teeth while the mouth is nearly shut
	if ( faceKind.y > 1.5 && faceKind.y < 2.5 ) p.y -= share * 0.085 * ( 1.0 - smoothstep( 0.14, 0.27, uJaw.x ) );
	// head and jaw are mixed as the bones mix them for the skin and the hair beside it, from the pose with the jaw wide open, where her smile was measured
	vec2 q = p.xy - uJaw.yz, back = vec2( 1.0 - share + share * ${f(Math.cos(FACE.open))}, share * ${f(Math.sin(FACE.open))} );
	q = vec2( dot( q, back ), q.y * back.x - q.x * back.y ) / dot( back, back ) + d.xy;
	facePlace = vec3( uJaw.yz + mix( q, faceRound( q, uJaw.x - ${f(FACE.open)} ), share ), p.z + d.z );
	n.xy = faceRound( n.xy, uJaw.x * share );
	if ( tongue ) n = normalize( n + ( 1.0 - much ) * smoothstep( 0.15, 0.24, - position.z ) * ${v3(FACE.round[0])} + much * smoothstep( 0.3, 0.9, faceKind.z ) * ${v3(FACE.round[1])} );
	faceNormal = n;
	float wide = tongue ? much : smoothstep( 0.3, 0.44, uJaw.x );
	vFace = vec3( faceKind.y > 2.5 ? faceLight.x : mix( faceLight.x, faceLight.y, wide ) * uTongue.w, faceKind.w, lip ? ( faceKind.z > 0.495 ? 1.0 - 2.0 * faceKind.z : 2.0 * faceKind.z ) : tongue ? faceKind.z * ( 0.3 + 0.7 * much ) : faceKind.z );
	faceTone = tongue ? mix( mix( ${v3(FACE.shade[0])}, ${v3(FACE.shade[1])}, smoothstep( 0.14, 0.26, - position.z ) * ( 1.0 - smoothstep( 0.48, 0.60, position.x ) ) ), color, much ) : lip ? color * mix( color.b > color.r ? ${f(FACE.shut[0])} : ${f(FACE.shut[1])}, 1.0, smoothstep( 0.03, 0.35, uJaw.w ) ) : color;
	vKind = faceKind.y;
	vBlade = vec3( lip ? mix( ${f(FACE.drops.half)}, 1.0, smoothstep( 0.5, 0.85, uJaw.w ) ) : position.z - ${f(FACE.crease[2])} * smoothstep( 0.125, 0.57, position.x ), faceKind.z, faceKind.w );
}
`;

const FRAGMENT = /* glsl */ `
#ifdef FOG_EXP2
#define FACE_MAUVE ${v3(FACE.mauve[1])}
#define FACE_IVORY ${v3(FACE.ivory[1])}
#else
#define FACE_MAUVE ${v3(FACE.mauve[0])}
#define FACE_IVORY ${v3(FACE.ivory[0])}
#endif
uniform sampler2D uPebbles;
uniform mat3 normalMatrix;
varying vec3 vFaceAt;
varying vec3 vFaceN;
varying vec3 vFace;
varying float vKind;
varying vec3 vBlade;
vec3 faceSlope;
vec3 faceSmooth; // the slope of the water that lies over the pebbles, then its normal
float faceHigh;
float faceBlur; // how much of the slopes' spread is lost between the pixels
float faceFlesh; // 1 where light goes through: tongue, gums, cheeks
float faceFilm; // how much water stands on it, and how rough it lies
float faceWater;
float faceBow; // how much of a bow of water is here
float faceTint; // the lobes and flecks of the lip
float faceRelief;
// the pebbles laid on from ahead, from the side and from above, each where the surface faces it; what comes out is the slope of the height in space
void faceLook( vec3 tone ) {
	float tongue = step( 0.5, vKind ) * step( vKind, 1.5 ), tooth = step( 1.5, vKind ) * step( vKind, 2.5 ), nose = step( 2.5, vKind ), lip = step( vKind, 0.5 );
	vec3 n = normalize( vFaceN ), w = pow( abs( n ), vec3( 5.0 ) );
	w /= w.x + w.y + w.z;
	float frill = lip * max( 0.0, - vFace.z ), black = lip * ( 1.0 - smoothstep( 0.07, 0.16, tone.r ) );
	float cell = nose > 0.5 ? ${f(FACE.cell[0])} : tongue > 0.5 ? ${f(FACE.cell[1])} : ${f(FACE.cell[2])};
	// the nose carries its pebbles over the nostrils more than between and under them; the tongue its grain on the upper side only; gums and cheeks are smooth
	float relief = nose > 0.5 ? ${f(FACE.relief[0])} * vFace.z : tongue > 0.5 ? ${f(FACE.relief[1])} * smoothstep( - 0.2, 0.5, n.y ) * smoothstep( 0.0, 0.5, vFace.z ) : ${f(FACE.relief[2])} * black * ( tone.b > 1.15 * tone.r ? 0.2 : 1.0 );
	// the grain of the tongue runs along it and outward from its middle, like the barbs of a feather
	float along = vFaceAt.x - vFaceAt.y, side = abs( vBlade.x );
	vec3 at = ( tongue > 0.5 ? vec3( vec2( 0.55 * ( along + 0.6 * side ) ), side - 0.6 * along ) : lip > 0.5 ? vFaceAt * ( tone.b > 1.15 * tone.r ? vec3( 1.0, 1.0, ${f(FACE.run)} ) : frill > 0.1 ? vec3( 1.0 ) : vec3( 1.0, ${f(FACE.run)}, 1.0 ) ) : vFaceAt ) / ( cell * ${f(CELLS)} );
	// they do not stand everywhere alike: worn flat in places, coarser in others
	if ( nose > 0.5 ) relief *= mix( 0.45, 1.15, smoothstep( 0.35, 0.95, texture2D( uPebbles, at.zy * 0.11 + 0.2 ).b ) );
	vec4 a = texture2D( uPebbles, at.zy ), b = texture2D( uPebbles, at.xy + 0.37 ), c = texture2D( uPebbles, at.xz + 0.71 );
	a.xy = a.xy * 2.0 - 1.0;
	b.xy = b.xy * 2.0 - 1.0;
	c.xy = c.xy * 2.0 - 1.0;
	faceSlope = ( w.x * vec3( 0.0, a.y, a.x ) + w.y * vec3( c.x, 0.0, c.y ) + w.z * vec3( b.x, b.y, 0.0 ) ) * ( 4.0 * relief / cell );
	// the ridges across the palate
	faceSlope.x += lip * max( 0.0, vFace.z ) * 0.30 * cos( 62.0 * vFaceAt.x + 9.0 * abs( vFaceAt.z ) );
	faceSlope -= n * dot( faceSlope, n );
	float step = max( length( dFdx( vFaceAt ) ), length( dFdy( vFaceAt ) ) ) / cell;
	faceBlur = relief / cell * smoothstep( 0.08, 0.6, step );
	faceRelief = relief;
	faceHigh = tooth > 0.5 ? 1.0 : w.x * a.z + w.y * c.z + w.z * b.z;
	faceFlesh = tooth > 0.5 ? 0.35 : clamp( ( tone.r - tone.g ) * 4.0, 0.0, 1.0 ) * ( 1.0 - nose );
	faceFilm = nose * vFace.y * ${f(FACE.film[1])};
	faceWater = ${f(FACE.film[0])};
	faceBow = 0.0;
	faceTint = 1.0;
	faceSmooth = faceSlope * ${f(FACE.film[2])};
	// water along the crest of the lower lip's folds, and in points where the lip is wettest
	float dew = black * smoothstep( 0.84, 0.90, vFace.y );
	vec2 round = vec2( abs( vFaceAt.z ) - vFaceAt.x, vFaceAt.y ), over = dew < 0.05 ? round : ( w.y > max( w.x, w.z ) ? vFaceAt.xz : w.z > w.x ? vFaceAt.xy : vFaceAt.zy ) * ${f(1 / FACE.drops.fine)};
	vec2 tilted = ( over + 0.5 * vec2( over.y, - over.x ) ) * ${f(1 / (FACE.drops.cell * CELLS))};
	vec4 fleck = texture2D( uPebbles, round / ${f(FACE.lobes.fleck * CELLS)} + 0.19 );
	vec4 bow = texture2D( uPebbles, tilted + ${f(FACE.drops.bent)} * ( fleck.xy * 2.0 - 1.0 ) + 0.19 );
	float some = texture2D( uPebbles, tilted * 0.31 + 0.77 ).b, lobe = texture2D( uPebbles, round * vec2( 1.0, 0.6 ) / ${f(FACE.lobes.cell * CELLS)} + 0.43 ).b;
	if ( lip > 0.5 && ( frill > 0.1 || dew > 0.05 ) ) {
		faceTint = mix( 1.0, mix( ${f(FACE.lobes.tone[0])}, ${f(FACE.lobes.tone[1])}, smoothstep( 0.25, 0.9, lobe ) ) * mix( ${f(FACE.lobes.flecks[0])}, ${f(FACE.lobes.flecks[1])}, fleck.b ) * mix( 1.0, ${f(FACE.lobes.crest)}, smoothstep( 0.4, 0.9, frill ) ), smoothstep( 0.1, 0.25, frill ) );
		faceBow = dew > 0.05 ? dew * smoothstep( ${f(FACE.drops.point[0])}, ${f(FACE.drops.point[1])}, bow.b ) : smoothstep( ${f(FACE.drops.from[0])}, ${f(FACE.drops.from[1])}, frill ) * vBlade.x * ( 1.0 - smoothstep( ${f(FACE.drops.high[1] * 0.4)}, ${f(FACE.drops.high[1])}, abs( bow.b - ${f(FACE.drops.high[0])} ) ) ) * smoothstep( - 0.1, 0.25, 1.0 - 2.0 * bow.y );
		faceBow *= smoothstep( ${f(FACE.drops.some[0])}, ${f(FACE.drops.some[1])}, dew > 0.05 ? some - 0.22 : some );
		faceFilm = faceBow * ${f(FACE.drops.much)};
		faceWater = ${f(FACE.drops.rough)};
		faceSmooth = vec3( 0.0 );
	}
	// her cheek teeth are stained unevenly
	if ( tooth > 0.5 ) faceTint = mix( 1.0, mix( 0.84, 1.10, smoothstep( 0.2, 0.9, lobe ) ) * mix( 0.92, 1.05, fleck.b ), clamp( 8.0 * ( tone.r - tone.b ) - 0.6, 0.0, 1.0 ) );
}
// her tongue's own marks: a crease down its middle, short dark strokes that run forward and outward from it, thicker on her right, and a smooth pale rim
vec3 faceTongue( vec3 tone ) {
	float far = vBlade.y, side = vBlade.x, along = 0.92 * vFaceAt.x - 0.69 * vFaceAt.y, aside = abs( side ); // about the way along its bow
	float blot = texture2D( uPebbles, vec2( side, along ) * 0.45 + 0.13 ).b, out1 = smoothstep( 0.1, 0.5, far );
	float rim = smoothstep( 0.765, 0.875, vBlade.z ) * out1, lip = smoothstep( 0.90, 1.0, vBlade.z ) * out1;
	float inner = smoothstep( - 0.1, 0.4, normalize( vFaceN ).y ) * ( 1.0 - rim ), dark = 1.0 - smoothstep( 0.10, 0.80, vFace.x );
	float bend = side + 0.012 * ( texture2D( uPebbles, vec2( along * 0.6, 0.4 ) ).b - 0.6 );
	float middle = exp( - bend * bend * ${f(1 / FACE.crease[1] ** 2)} ) + 0.35 * exp( - bend * bend * ${f(1 / (3.5 * FACE.crease[1]) ** 2)} );
	tone *= 1.0 - ${f(FACE.crease[0])} * middle * inner * ( 1.0 - smoothstep( 0.50, 0.74, far ) );
	aside *= 1.35; // at rest it is narrower
	vec2 at = vec2( aside - 0.36 * along, 0.42 * ( along + 0.36 * aside ) ) * ${f(1 / (FACE.stroke[0] * CELLS))};
	// each stroke is the shaded side of a long low bump
	float right = smoothstep( - 0.02, 0.05, side ), slope = texture2D( uPebbles, at + 0.31 * step( 0.0, side ) ).r * 2.0 - 1.0;
	float line = smoothstep( - 0.02, 0.34, slope );
	float dots = smoothstep( 0.94, 1.0, texture2D( uPebbles, at * vec2( 0.80, 1.10 ) + 0.47 ).b ), thick = mix( mix( 0.2, 0.7, right ), 1.0, smoothstep( 0.30, 0.75, blot ) );
	tone *= mix( vec3( 1.0 ), ${v3(FACE.strokes)}, inner * smoothstep( 0.05, 0.4, far ) * ( 1.0 - 0.6 * dark ) * max( line * thick * mix( ${f(FACE.stroke[2])}, ${f(FACE.stroke[1])}, right ), dots * ${f(FACE.stroke[3])} ) );
	tone *= 1.0 + 0.18 * inner * far * smoothstep( 0.0, 0.40, - slope );
	tone *= mix( 0.94, 1.05, blot ) * mix( vec3( 1.0 ), mix( ${v3(FACE.rim[0])}, ${v3(FACE.rim[1])}, lip ), rim );
	float deep = dark * ( 1.0 - smoothstep( 0.35, 0.95, max( vBlade.z, far * far ) ) );
	return mix( tone, vec3( dot( tone, vec3( 0.34, 0.46, 0.20 ) ) ) * vec3( 1.06, 0.97, 1.02 ), ${f(FACE.grey[0])} * max( deep, 0.45 * dark ) ) * mix( 1.0, ${f(FACE.grey[1])}, deep );
}
`;

// Lambert's light, but in flesh it goes round past the edge of the shade, red the farthest.
const LIGHT = /* glsl */ `
void RE_Direct_Face( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 before = reflectedLight.directDiffuse, shine = reflectedLight.directSpecular;
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	vec3 round = faceFlesh * ${v3(FACE.flesh)};
	float d = dot( geometryNormal, directLight.direction );
	vec3 lit = directLight.color * RECIPROCAL_PI * material.diffuseColor * clamp( ( d + round ) / ( 1.0 + round ), 0.0, 1.0 );
#ifdef FOG_EXP2
	// in the sun of the woods black leather is black under its shine, not grey
	if ( vKind > 2.5 ) lit *= 0.4;
#endif
	reflectedLight.directDiffuse = before + lit;
	// leather is dull where light grazes it
	if ( vKind > 2.5 ) reflectedLight.directSpecular = mix( shine, reflectedLight.directSpecular, mix( ${f(FACE.graze)}, 1.0, smoothstep( 0.15, 0.75, dot( geometryNormal, geometryViewDir ) ) ) );
	if ( faceFilm > 0.0 ) {
		vec3 h = normalize( directLight.direction + geometryViewDir );
		float nl = saturate( dot( faceSmooth, directLight.direction ) ), nv = saturate( dot( faceSmooth, geometryViewDir ) );
		reflectedLight.directSpecular += faceFilm * nl * directLight.color * F_Schlick( vec3( 0.02 ), 1.0, saturate( dot( geometryViewDir, h ) ) ) * D_GGX( faceWater * faceWater, saturate( dot( faceSmooth, h ) ) ) * V_GGX_SmithCorrelated( faceWater * faceWater, nl, nv );
	}
}
#undef RE_Direct
#define RE_Direct RE_Direct_Face
`;

function faceMaterial(texture, uniforms) {
  const material = new MeshStandardMaterial({ name: 'dogFace', roughness: 0.35, metalness: 0, vertexColors: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uPebbles: { value: texture } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <beginnormal_vertex>', 'facePose();\n\tvColor.rgb = faceTone;\n\tvec3 objectNormal = faceNormal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = facePlace;');
    shader.fragmentShader = tinted(shader.fragmentShader, 'vKind > 2.5 ? 1.0 : 1.0 - smoothstep( 0.02, 0.07, max( diffuseColor.r, diffuseColor.g ) )')
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LIGHT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
	faceLook( diffuseColor.rgb );
	diffuseColor.rgb *= vKind > 2.5 ? vec3( mix( 1.0, mix( 0.62, 1.16, smoothstep( 0.2, 0.85, faceHigh ) ), vFace.z * smoothstep( 0.0, 0.00008, faceRelief ) ) ) : vKind > 0.5 && vKind < 1.5 ? mix( vec3( 1.0 ), mix( vec3( 0.97, 0.94, 0.96 ), vec3( 1.01 ), smoothstep( 0.02, 0.34, faceHigh ) ), smoothstep( 0.0, 0.5, vFace.z ) ) : vec3( mix( 1.0, mix( 0.80, 1.08, faceHigh ), step( vKind, 0.5 ) * smoothstep( 0.0, ${f(FACE.relief[2])}, faceRelief ) ) * faceTint );
	diffuseColor.rgb = mix( diffuseColor.rgb, ${v3(FACE.drops.tone)}, faceBow );
	if ( vKind > 0.5 && vKind < 1.5 ) diffuseColor.rgb = faceTongue( diffuseColor.rgb * FACE_MAUVE );
	if ( vKind > 1.5 && vKind < 2.5 ) diffuseColor.rgb *= FACE_IVORY;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = vKind > 2.5 ? mix( ${f(FACE.rough[0])}, ${f(FACE.rough[1])}, smoothstep( 0.35, 0.95, normalize( vFaceN ).y ) ) : vKind > 0.5 && vKind < 1.5 ? 0.465 : vKind > 1.5 ? ${f(FACE.tooth)} : mix( ${f(FACE.wet[0])}, ${f(FACE.wet[1])}, vFace.y );
	roughnessFactor = min( 1.0, pow( pow( roughnessFactor, 4.0 ) + 300.0 * faceBlur * faceBlur, 0.25 ) );`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
	float faceDull = vKind < 0.5 ? mix( ${f(FACE.dull)}, 1.0, smoothstep( 0.07, 0.16, diffuseColor.r ) ) : 1.0;
	material.specularColor *= faceDull;
	material.specularColorBlended *= faceDull;
	material.specularF90 *= faceDull;`)
      // the slope was laid on the shape at rest: what it does there it does here, about the turned normal
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
	{
		faceSmooth = normalize( normal - normalMatrix * faceSmooth );
		normal = normalize( normal - normalMatrix * faceSlope );
		// where the surface turns within a pixel its glints spread: a wet fold would sparkle from frame to frame
		vec3 du = dFdx( normal ), dv = dFdy( normal );
		roughnessFactor = pow( min( 1.0, pow( roughnessFactor, 4.0 ) + min( 0.32 * ( dot( du, du ) + dot( dv, dv ) ), 0.18 ) ), 0.25 );
	}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
	#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	{
		vec3 sky = viewMatrix[ 1 ].xyz;
		radiance *= mix( ${f(FACE.room[0])}, ${f(FACE.room[1])}, smoothstep( - 0.35, 0.45, dot( reflect( - geometryViewDir, geometryNormal ), sky ) ) ) * ( vKind > 2.5 ? 0.6 : 1.0 );
		if ( faceFilm > 0.0 ) reflectedLight.indirectSpecular += faceFilm * smoothstep( - 0.35, 0.45, dot( reflect( - geometryViewDir, faceSmooth ), sky ) ) * F_Schlick( vec3( 0.02 ), 1.0, saturate( dot( faceSmooth, geometryViewDir ) ) ) * getIBLRadiance( geometryViewDir, faceSmooth, faceWater );
	}
	#endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	// what lies deep sees little of the light, and the grooves between the pebbles a little less than their crowns
	float faceDeep = vFace.x * mix( 0.88, 1.0, faceHigh );
	reflectedLight.indirectDiffuse *= faceDeep;
	reflectedLight.indirectSpecular *= faceDeep * faceDeep;
	reflectedLight.directDiffuse *= min( 1.0, 1.25 * vFace.x );
	reflectedLight.directSpecular *= mix( min( 1.0, 1.25 * vFace.x ) * vFace.x, ${f(FACE.drops.glint)}, step( vKind, 0.5 ) * max( faceBow, smoothstep( 0.1, 0.5, - vFace.z ) ) );`);
  };
  material.customProgramCacheKey = () => 'dogFace';
  return material;
}

// data: the FACE block of the head's file: its mark, how many points and triangles, then the points, their moves, colour, share in the
// jaw, kind, blade, wetness, two lights and the triangles, each block filled up to four bytes. Returns the parts and how many bytes were read.
export function readFace(data) {
  if (!data || data.byteLength < 12 || String.fromCharCode(data[0], data[1], data[2], data[3]) !== 'FACE') return null;
  const bytes = data.byteOffset % 4 ? data.slice() : data;
  const [n, triangles] = new Uint32Array(bytes.buffer, bytes.byteOffset + 4, 2);
  let at = 12;
  const take = (Type, count) => {
    const out = new Type(bytes.buffer, bytes.byteOffset + at, count);
    at += (count * Type.BYTES_PER_ELEMENT + 3) & ~3;
    return out;
  };
  const parts = {
    count: n, position: take(Int16Array, n * 3), push: take(Int16Array, n * 3), colour: take(Uint8Array, n * 3),
    share: take(Uint8Array, n), kind: take(Uint8Array, n), blade: take(Uint8Array, n), wet: take(Uint8Array, n), light: [take(Uint8Array, n), take(Uint8Array, n)], index: take(Uint16Array, triangles * 3),
  };
  return { parts, bytes: at };
}

export function createFace(parts) {
  const n = parts.count;
  const geometry = new BufferGeometry();
  const floats = (size, get) => { const a = new Float32Array(n * size); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) a[i * size + k] = get(i, k); return new BufferAttribute(a, size); };
  const linear = new Color();
  geometry.setAttribute('position', floats(3, (i, k) => parts.position[i * 3 + k] / 8192));
  geometry.setAttribute('facePush', floats(3, (i, k) => parts.push[i * 3 + k] / 8192));
  geometry.setAttribute('color', floats(3, (i, k) => { linear.setRGB(parts.colour[i * 3] / 255, parts.colour[i * 3 + 1] / 255, parts.colour[i * 3 + 2] / 255, 'srgb'); return k === 0 ? linear.r : k === 1 ? linear.g : linear.b; }));
  geometry.setAttribute('faceKind', floats(4, (i, k) => (k === 1 ? parts.kind[i] : [parts.share, null, parts.blade, parts.wet][k][i] / 255)));
  geometry.setAttribute('faceLight', floats(2, (i, k) => parts.light[k][i] / 255));
  geometry.setIndex(new BufferAttribute(parts.index, 1));
  // the normals of both ends of the move: her mouth shut, and wide open with the tongue out, turned back by each point's share in the jaw
  const at = geometry.attributes.position.array;
  const push = geometry.attributes.facePush.array;
  const after = at.slice();
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const w = parts.share[i] / 255;
    const [hx, hy] = FACE.hinge;
    const c = 1 - w + w * Math.cos(FACE.open);
    const s = w * Math.sin(FACE.open);
    const m = 1 / (c * c + s * s);
    const tongue = parts.kind[i] === 1;
    const x = at[o] + (tongue ? push[o] : 0);
    const y = at[o + 1] + (tongue ? push[o + 1] : 0);
    after[o] = hx + m * (c * (x - hx) + s * (y - hy)) + (tongue ? 0 : push[o]);
    after[o + 1] = hy + m * (c * (y - hy) - s * (x - hx)) + (tongue ? 0 : push[o + 1]);
    after[o + 2] = at[o + 2] + push[o + 2];
  }
  const probe = new BufferGeometry();
  probe.setIndex(geometry.index);
  probe.setAttribute('position', new BufferAttribute(after, 3));
  probe.computeVertexNormals();
  const turned = probe.attributes.normal.array;
  for (let i = 0; i < n; i++) {
    const a = (parts.share[i] / 255) * FACE.open;
    const [x, y] = [turned[i * 3], turned[i * 3 + 1]];
    turned[i * 3] = Math.cos(a) * x - Math.sin(a) * y;
    turned[i * 3 + 1] = Math.sin(a) * x + Math.cos(a) * y;
  }
  geometry.computeVertexNormals();
  geometry.setAttribute('faceAfter', new BufferAttribute(turned, 3));
  const texture = pebbles();
  const uniforms = { uJaw: { value: new Vector4(0, ...FACE.hinge, 0) }, uTongue: { value: new Vector4(0, 0, 0, 1) } };
  const material = faceMaterial(texture, uniforms);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'dogFace';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    material,
    // jaw: how far open (rad); hinge: [x, y] of its joint; tongue: { out: 0 to 1, aside, up: rad }
    update({ jaw = 0, hinge = null, tongue = null }) {
      const j = uniforms.uJaw.value;
      j.x = jaw;
      if (hinge) { j.y = hinge[0]; j.z = hinge[1]; }
      j.w = smileOf(jaw);
      const t = uniforms.uTongue.value;
      t.x = tongue ? tongue.out : 0;
      t.y = tongue ? tongue.aside || 0 : 0;
      t.z = tongue ? tongue.up || 0 : 0;
      const wide = Math.min(1, Math.max(0, jaw / 0.28));
      t.w = 0.25 + 0.75 * wide * wide * (3 - 2 * wide);
    },
    release() { geometry.dispose(); texture.dispose(); material.dispose(); },
  };
}

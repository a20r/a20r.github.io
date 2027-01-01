// Owner: fiona look. Fiona as one skinned mesh in one material: the bones of skeleton.js, the surfaces of shape.js, her coat painted
// per pixel from where each point lay in the bind pose, so the patches keep soft hairy edges at any size and stay put as she moves.

import { Bone, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, Group, LinearFilter, MeshStandardMaterial, NoBlending, RGBAFormat, SRGBColorSpace, Skeleton, SkinnedMesh, UnsignedByteType, Vector2 } from 'three';
import { buildShapeSteps, bandRing, eyeBall, eyeFrame, COLLAR, DARK_MOST, EYE, FAR, FOLD, FRINGE, LIN, PART, STREAK, TONES } from './shape.js';
import { atlasFrame, layoutSteps, ATLAS } from './atlas.js';
import { bendCrest } from './skeleton.js';
import { FLESH_PARS, FLESH_VERTEX, fleshUniform } from './flesh.js';
import { tinted } from './tint.js';

const BENT = new Float64Array(7); // what bendCrest says of a frame
const BLADED = ['scapulaL', 'upperArmL', 'scapulaR', 'upperArmR']; // skeleton.js BLADE, in the order of its places
const HIDDEN = 1e-4; // the tongue's scale when it is drawn in: its triangles fold to a point inside the mouth
// how far a full squint closes the upper and the lower lid, and how much of one an open mouth brings with it: she narrows her eyes when she pants
const SQUINT = { upper: 0.5, lower: 0.68, mouth: 0.85 };
// how far the hair drawn in code (strands, the lie of the coat, the sheen) steps back where the baked coat is used: the bake has its own
export const CALM = 0.6;
// The baked coat on an ear: tones up to the first number are kept (linear), the sheen above it is kept as the second number's share.
const EAR_SHEEN = [0.018, 0.25];

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(6)));
const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;
const v2 = (a) => `vec2( ${a.map(f).join(', ')} )`;

const PARS = `
uniform vec2 uDogLids;
uniform sampler2D uDogAtlas;
uniform float uDogCalm;
uniform float uDogBare;
varying vec2 vDogUv;
varying vec4 vDogLook;
varying vec3 vDogBind;
varying vec3 vDogFlow;
varying vec3 vDogLie; // the same, as the lens sees it
float dogHash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float dogNoise( vec3 x ) {
	vec3 i = floor( x );
	vec3 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( dogHash( i ), dogHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( dogHash( i + vec3( 0, 1, 0 ) ), dogHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( dogHash( i + vec3( 0, 0, 1 ) ), dogHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( dogHash( i + vec3( 0, 1, 1 ) ), dogHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// how far a point is inside a painted ellipsoid: its frame's rows over its radii, its least radius
float dogEll( vec3 q, vec3 a, vec3 b, vec3 c, float r ) {
	return ( length( vec3( dot( a, q ), dot( b, q ), dot( c, q ) ) ) - 1.0 ) * r;
}
// the lie of the coat as a height: fine strands along the flow f, broad locks, and the crimp of long wavy hair across them
float dogHeight( vec3 p, vec3 f, float fine, float lock, float wave ) {
	float s = dot( p, f );
	vec3 q = p - f * s;
	float bend = dogNoise( p * 45.0 );
	float sleek = dogNoise( q * 240.0 + f * s * 30.0 );
	// long hair hangs, so its crimp runs level; each strand keeps its own place in the wave, so the crimp breaks into curls
	float strand = dogNoise( q * 150.0 + 7.0 );
	float wavy = dogNoise( q * 120.0 + f * s * 26.0 + bend ) + 0.15 * wave * sleek * sin( p.y * 680.0 + 26.0 * bend + 19.0 * strand );
	return fine * 0.0004 * dogNoise( q * 1100.0 + f * s * 90.0 ) + lock * mix( 0.0012 * sleek, 0.0024 * wavy, wave );
}
float dogCatch = 0.0;
float dogCalm = 0.0;
float dogFur = 1.0;
float dogRough = 0.9;
float dogMetal = 0.0;
`;

// The coat as shader text: the layers of shape.js in order, each a union of ellipsoids less its cuts, its border moved by noise.
function coatText(coat) {
  const ellText = (e) => {
    const q = e.m ? 'dogM' : 'dogP';
    return `dogEll( ${q} - ${v3(e.c)}, ${v3(e.rows[0])}, ${v3(e.rows[1])}, ${v3(e.rows[2])}, ${f(e.rmin)} )`;
  };
  let text = `
	vec3 dogP = vDogBind;
	vec3 dogM = vec3( dogP.x, dogP.y, abs( dogP.z ) );
	float dogPx = length( fwidth( dogP ) );
	float dogRag = ( dogNoise( dogP * 55.0 ) - 0.5 ) + 0.5 * ( dogNoise( dogP * 210.0 + vec3( 7.0, 0.0, 0.0 ) ) - 0.5 );
	vec3 dogC = ${v3(LIN.white)};
	dogRough = ${f(TONES.white.r)};
	dogFur = 1.0;
	float dogOwn = 0.0;
	float dogD;
	float dogK;
	vec3 furF = normalize( vDogFlow + vec3( 1e-5 ) );
	float furS = dot( dogP, furF );
	vec3 furQ = dogP - furF * furS;
`;
  for (const l of coat) {
    const t = TONES[l.tone];
    text += `\tdogD = ${l.shapes.map(ellText).reduce((a, b) => `min( ${a}, ${b} )`)};\n`;
    for (const e of l.cut) text += `\tdogD = max( dogD, - ${ellText(e)} );\n`;
    text += `\tdogK = 1.0 - smoothstep( - ${f(l.edge)} - dogPx, ${f(l.edge)} + dogPx, dogD + ${f(l.rag)} * dogRag );\n`;
    // dots finer than a pixel go to their mean cover, so they never sparkle
    if (l.speck) {
      const mean = 1 / (1 + Math.exp((l.speck[1] - 0.5) / 0.1));
      text += `\tdogK *= mix( smoothstep( ${f(l.speck[1])}, ${f(l.speck[1] + 0.07)}, dogNoise( dogP * ${f(l.speck[0])} ) ), ${f(mean)}, smoothstep( ${f(0.4 / l.speck[0])}, ${f(1.6 / l.speck[0])}, dogPx ) );\n`;
    }
    // single hairs: noise drawn out along the way the hair lies there
    if (l.streak) {
      const k = l.streak;
      const mean = 1 / (1 + Math.exp((k[2] + STREAK / 2 - 0.5) / 0.1));
      text += `\tdogK *= mix( smoothstep( ${f(k[2])}, ${f(k[2] + STREAK)}, dogNoise( dogP * ${f(k[0])} + ${v3(k.slice(3, 6))} * ( dot( dogP, ${v3(k.slice(3, 6))} ) * ${f(k[1] - k[0])} ) ) ), ${f(mean)}, smoothstep( ${f(0.4 / k[0])}, ${f(1.6 / k[0])}, dogPx ) );\n`;
    }
    if (l.a !== 1) text += `\tdogK *= ${f(l.a)};\n`;
    text += `\tdogC = mix( dogC, ${v3(LIN[l.tone])}, dogK );\n\tdogRough = mix( dogRough, ${f(t.r)}, dogK );\n\tdogFur = mix( dogFur, ${f(t.f)}, dogK );\n`;
    if (l.own) text += '\tdogOwn = mix( dogOwn, 1.0, dogK );\n';
  }
  return text;
}

// The eye on its cap: the lids' opening, the iris with its lighter ring, the pupil, the upper lid's shade, the dark rim of the lids, a catch light.
// shape.js eyeAt is its twin. It leaves eyeOpen, eyeRim and eyeC for the coat to be laid under.
function eyeText(skeleton) {
  const c = eyeBall(skeleton);
  const { a, u } = eyeFrame();
  const o = EYE.open;
  const g = EYE.light;
  return `
			float eyeS = dogP.z < 0.0 ? - 1.0 : 1.0;
			vec3 eyeQ = dogM - ${v3(c)};
			float eyeU = dot( eyeQ, ${v3(a)} );
			float eyeV = dot( eyeQ, ${v3(u)} );
			float eyeVs = eyeV - ${f(EYE.slant)} * eyeU;
			float eyeHu = max( 1e-5, ${f(o[1])} * uDogLids.x );
			float eyeHd = max( 1e-5, ${f(o[2])} * uDogLids.y );
			float eyeWide = eyeU > 0.0 ? ${f(o[0])} : ${f(EYE.inner)};
			float eyeLid = length( vec2( eyeU / eyeWide, eyeVs / ( eyeVs > 0.0 ? eyeHu : eyeHd ) ) ) - 1.0;
			float eyeW = dogPx / ${f(o[0])};
			float eyeOpen = 1.0 - smoothstep( - 0.1 - eyeW, 0.05 + eyeW, eyeLid );
			// the opening with the lids at rest, as the baked coat shows it
			float eyeRest = 1.0 - smoothstep( - 0.1 - eyeW, 0.05 + eyeW, length( vec2( eyeU / eyeWide, eyeVs / ( eyeVs > 0.0 ? ${f(o[1])} : ${f(o[2])} ) ) ) - 1.0 );
			float eyeR = length( vec2( eyeU, eyeV ) );
			float eyeIris = 1.0 - smoothstep( ${f(EYE.iris - 0.0005)} - dogPx, ${f(EYE.iris + 0.0005)} + dogPx, eyeR );
			float eyePupil = 1.0 - smoothstep( ${f(EYE.pupil - 0.0006)} - dogPx, ${f(EYE.pupil + 0.0006)} + dogPx, eyeR );
			float eyeRing = smoothstep( ${f(EYE.pupil)}, ${f(EYE.iris * 0.72)}, eyeR ) * ( 1.0 - smoothstep( ${f(EYE.iris * 0.72)}, ${f(EYE.iris)}, eyeR ) ) * ( 0.45 + 0.55 * smoothstep( ${f(-EYE.iris)}, ${f(EYE.iris)}, - eyeV ) );
			vec3 eyeC = mix( ${v3(EYE.white)}, mix( ${v3(LIN.eye)}, ${v3(LIN.amber)}, eyeRing ), eyeIris );
			eyeC *= ( 1.0 - 0.94 * eyePupil ) * ( ${f(1 - EYE.shade[0])} + ${f(EYE.shade[0])} * smoothstep( - 1.0, ${f(EYE.shade[1])}, - eyeVs / eyeHu ) );
			float eyeRim = ( 1.0 - smoothstep( ${f(EYE.rim * 0.5)}, ${f(EYE.rim)} + eyeW, eyeLid ) ) * ( 1.0 - eyeOpen );
			dogCatch = eyeOpen * ( 1.0 - smoothstep( ${f(g[2] * 0.15)}, ${f(g[2])} + dogPx, length( vec2( eyeU + eyeS * ${f(g[0])}, eyeV - ${f(g[1])} ) ) ) );
`;
}

// The collar's band round its ring: the yellow ribbon and its row of suns, and on her left the black hair of her neck that falls over it. shape.js
// collarAt is its twin and says what each line draws.
function collarText(skeleton) {
  const ring = bandRing(skeleton);
  const k = COLLAR;
  const turn = (2 * Math.PI) / k.count;
  const fill = (d) => `( 1.0 - smoothstep( - colWide, colWide, ${d} + 0.006 * colWeave ) )`;
  const yellow = v3(LIN.collar);
  const gold = v3(LIN.sun);
  const line = v3(LIN.line);
  const far = [0, 1, 2].map((i) => LIN.line[i] * FAR[0] + LIN.sun[i] * FAR[1] + LIN.flame[i] * FAR[2] + LIN.collar[i] * FAR[3]);
  return `
		vec3 colQ = dogP - ${v3(ring.c)};
		float colH = dot( colQ, ${v3(ring.a)} );
		float colB = dot( colQ, ${v3(ring.b)} );
		float colR = length( vec2( colB, dogP.z ) );
		float colS = atan( dogP.z, colB ) / ${f(turn)};
		float colFrom = colS - floor( colS + 0.5 );
		vec2 colU = vec2( - colFrom * ${f(turn)} * colR, colH ) / ${v2(k.emblem)};
		float colRho = length( colU );
		// seen along the band a pixel is long and narrow: the mean of the two
		float colE = sqrt( length( dFdx( dogP ) ) * length( dFdy( dogP ) ) ) / ${f(k.emblem[1])};
		float colClose = 1.0 - smoothstep( 0.0002, 0.0005, dogPx );
		float colWeave = colClose * sin( ${f(2 * Math.PI * 17)} * colS ) * sin( ${f((2 * Math.PI) / 0.0011)} * colH );
		float colWide = 0.008 + 0.7 * colE;
		float colTurn = atan( colU.y, colU.x ) * ${f(k.flames / (2 * Math.PI))};
		float colOne = floor( colTurn + 0.27 );
		float colOwn = ( colTurn - colOne ) * ${f((2 * Math.PI) / k.flames)};
		vec2 colA = colRho * ( 1.0 + 0.05 * sin( ${f((6 * Math.PI) / k.flames)} * colOne ) ) * vec2( cos( colOwn ), sin( colOwn ) ) - vec2( 0.75, 0.15 );
		float colStem = colA.x < 0.0 && colA.y < 0.06 ? colA.y + 0.15 - 0.95 * colA.x * colA.x : 9.0;
		float colBack = smoothstep( - 0.1, 0.13, colA.y );
		float colCurl = colA.x > 0.0 || colA.y > 0.06 ? 0.15 - 0.01 * colBack - length( colA ) : 9.0;
		float colOff = abs( colStem ) < abs( colCurl ) ? colStem : colCurl;
		float colBody = max( abs( colOff ) - 0.088 + 0.045 * colBack + ( colA.y > 0.06 ? 0.05 * ( 1.0 - smoothstep( - 0.15, 0.0, colA.x ) ) : 0.0 ), 0.3 - colRho );
		float colIn = ${fill('colBody')};
		float colDisc = length( colU - vec2( - 0.06, 0.06 ) ) - 0.36;
		vec2 colF = colU - vec2( 0.16, - 0.08 );
		float colBud = length( colF );
		float colPetal = abs( fract( atan( colF.y, colF.x ) * ${f(7 / (2 * Math.PI))} ) - 0.5 ) * colBud * ${f((2 * Math.PI) / 7)};
		vec3 colC = mix( ${yellow}, ${gold}, 0.6 * colIn );
		colC = mix( colC, ${v3(LIN.flame)}, colIn * ${fill('colOff - 0.008')} * smoothstep( - 0.42, - 0.2, colA.x ) );
		colC = mix( colC, ${line}, 0.9 * max( ${fill('abs( colBody + 0.012 ) - 0.024')}, colIn * ${fill('abs( colOff - 0.008 ) - 0.014')} ) );
		colC = mix( colC, ${gold}, ${fill('colDisc')} );
		colC = mix( colC, ${yellow}, 0.6 * ${fill('length( colU - vec2( - 0.12, 0.12 ) ) - 0.18')} );
		colC = mix( colC, ${line}, 0.85 * max( ${fill('abs( colDisc ) - 0.019')}, ${fill('max( colPetal - 0.02, colBud - 0.28 )')} ) );
		colC = mix( colC, ${gold}, ${fill('colBud - 0.145')} );
		colC = mix( colC, ${line}, 0.9 * ${fill('abs( colBud - 0.145 ) - 0.019')} );
		vec3 colFar = mix( ${yellow}, ${v3(far)}, 1.0 - smoothstep( 0.72, 1.08, colRho ) );
		colC = mix( colFar, colC, 1.0 - smoothstep( 0.05, 0.2, colE ) ) * ( 1.0 + 0.06 * colWeave );
		float colWorn = colClose * 0.0005 * ( sin( 61.0 * colS ) * sin( 23.0 * colS ) + 0.5 * sin( 173.0 * colS ) );
		float colFold = ( abs( colFrom ) - 0.5 ) / 0.035;
		colC *= ( 1.0 - ( 0.35 + 0.25 * colClose ) * smoothstep( ${f(k.ribbon - 0.0006)}, ${f(k.half)}, abs( colH ) + colWorn ) ) * ( 1.0 - 0.12 * exp( - colFold * colFold ) );
		colC *= 1.0 - 0.7 * colClose * ( 1.0 - smoothstep( 0.00012, 0.00026, abs( abs( colH ) - ${f(k.half - k.stitch[0])} ) ) ) * smoothstep( - 0.3, 0.3, sin( ${f((2 * Math.PI * k.rx * turn) / k.stitch[1])} * colS ) );
		float colHair = smoothstep( ${f(k.cover.ahead[0])}, ${f(k.cover.ahead[1])}, colB / colR ) * ( 1.0 - smoothstep( ${f(k.cover.side[1])}, ${f(k.cover.side[0])}, dogP.z ) );
		float colAt = colH + ${f(k.cover.ragged)} * sin( 23.0 * colS ) * sin( 9.0 * colS ) + ${f(k.half + 2 * k.cover.ragged)} * ( 1.0 - 2.0 * colHair );
		colC = mix( ${v3(LIN.black)}, colC, smoothstep( ${f(-k.cover.ragged)}, ${f(k.cover.ragged)}, colAt ) );
		dogC = colC * vDogLook.w;
		dogRough = ${f(TONES.collar.r)};
		dogFur = 0.0;
		// its buckle and its ring
		if ( vDogLook.x > ${f(PART.band + 0.5)} ) {
			dogC = vColor.rgb * vDogLook.w;
			dogRough = vDogLook.z;
			dogMetal = vDogLook.y;
		}
`;
}

// The colour of every pixel: fur wears the coat, shaded in its creases; an ear is black; an eye's cap wears the coat too and the eye is drawn
// on it between the lids; the collar's band is drawn; the rest keep their own. The long hair of a fringe ends where its strands do.
const colourText = (coat, skeleton) => `
${coatText(coat)}
	// the baked coat: its alpha is how much of it there is here; a surface with no chart reads the corner the bake leaves empty
	// her skin is seen between hairs only and wears the coat blurred over about 8 mm: a sharp edge of the bake would show through them; the eyes keep it sharp
	vec4 dogA = textureLod( uDogAtlas, vDogUv, vDogLook.x > ${f(PART.ear + 0.5)} ? 0.0 : log2( float( textureSize( uDogAtlas, 0 ).x ) ) - ${f(Math.log2(ATLAS.base) - ATLAS.cardLod)} );
	// nothing on her is blue: a cool cast in the baked coat is light
	dogA.rgb = min( dogA.rgb, dogA.r * vec3( 1.0, 1.02, 1.0 ) );
	float dogCover = smoothstep( 0.06, 0.94, dogA.a ) * step( ${f((ATLAS.none[0] + ATLAS.pad / ATLAS.base) / 2)}, max( vDogUv.x, vDogUv.y ) );
	dogCalm = uDogCalm * dogCover;
	// but for the marks that lie over it, and those are as calm everywhere
	dogCalm = max( dogCalm, uDogCalm * dogOwn );
	dogCover *= 1.0 - dogOwn;
	if ( vDogLook.x > ${f(PART.plain + 0.5)} ) {
${collarText(skeleton)}
	} else if ( vDogLook.x > ${f(PART.eye + 0.5)} ) {
		dogC = vColor.rgb;
		dogRough = vDogLook.z;
		// the skin that closes her neck under the fitted head (strand-coat.js) lies among hair: smooth, it would mirror the sky
		dogFur = vDogLook.y;
		dogCalm = uDogCalm * dogFur;
	} else {
		bool dogEye = vDogLook.x > ${f(PART.ear + 0.5)};
		if ( vDogLook.x > 0.5 && ! dogEye ) {
			dogC = ${v3(LIN.black)};
			dogRough = ${f(TONES.black.r)};
			dogFur = 1.0;
		}
		// a fringe: locks of unequal length, and strands within them while they are wider than a pixel
		if ( vDogLook.z > 0.02 && ! dogEye ) {
			float dogReach = ${f(FRINGE.base)} + ${f(FRINGE.locks)} * dogNoise( furQ * ${f(FRINGE.lock)} + vec3( 3.0, 0.0, 0.0 ) )
				+ ${f(FRINGE.strands)} * mix( dogNoise( furQ * ${f(FRINGE.strand)} + vec3( 11.0, 0.0, 0.0 ) ), 0.5, smoothstep( ${f(0.6 / FRINGE.strand)}, ${f(2.4 / FRINGE.strand)}, dogPx ) );
			if ( vDogLook.z > dogReach ) discard;
		}
		// the nose's leather and the inside of the mouth are dark all round: where the baked coat had no view of them and holds a pale
		// fill, the bare skin stays (the lips do not: fur lies over them when the mouth is shut)
		if ( ! dogEye ) {
			float dogLeather = ( 1.0 - dogFur ) * ( 1.0 - min( smoothstep( 0.02, 0.06, abs( dogRough - ${f(TONES.nose.r)} ) ), smoothstep( 0.015, 0.04, abs( dogRough - ${f(TONES.mouth.r)} ) ) ) );
			float dogBare = 1.0 - dogLeather * smoothstep( 0.03, 0.12, dot( dogA.rgb - dogC, vec3( 0.3333 ) ) );
			dogCover *= dogBare;
			dogCalm *= dogBare;
		}
		// an ear's hair is black: the baked coat's sheen on it is kept as a quarter of itself, or the ear turns grey in the light
		if ( vDogLook.x > 0.5 && ! dogEye ) {
			float earLum = dot( dogA.rgb, vec3( 0.3333 ) );
			dogA.rgb *= min( 1.0, ( ${f(EAR_SHEEN[0])} + ${f(EAR_SHEEN[1])} * max( 0.0, earLum - ${f(EAR_SHEEN[0])} ) ) / max( earLum, 1.0e-4 ) );
		}
		// the baked coat in place of the painted one, with a soft edge where its cover ends; on an eye's cap it waits for the lids
		if ( ! dogEye ) dogC += ( dogA.rgb - dogC ) * dogCover;
		// strands: the coat is never one flat tone, less so where it is pale; the long black hair of the ears carries a few silver wisps
		float dogLocks = dogNoise( furQ * 150.0 + furF * furS * 22.0 );
		float dogSeen = ( 1.0 - smoothstep( 0.002, 0.008, dogPx ) ) * ( 1.0 - dogCalm );
		float dogPale = smoothstep( 0.15, 0.6, dot( dogC, vec3( 0.3333 ) ) );
		dogC *= 1.0 + dogSeen * dogFur * mix( 0.5, 0.2, dogPale ) * ( dogLocks - 0.5 );
		dogC += ${v3(LIN.grey)} * 0.07 * dogSeen * vDogLook.y * smoothstep( 0.6, 0.85, dogLocks ) * ( dogEye ? 0.0 : step( 0.5, vDogLook.x ) );
		dogC *= vDogLook.w;
		if ( dogEye ) {
${eyeText(skeleton)}
			// the baked eye is seen through the opening; round it the baked lids and fur
			dogC += ( dogA.rgb - dogC ) * dogCover;
			eyeC += ( dogA.rgb - eyeC ) * dogCover;
			dogCatch *= 1.0 - dogCalm;
			// where the eye shows at rest the baked coat holds the eye itself, and the painted coat knows nothing of lids: a lid that
			// closes there wears her short black coat, plain. One thin line where the lashes meet once the lids are nearly shut
			float eyeShut = eyeRest * ( 1.0 - eyeOpen );
			dogC += ( ${v3(EYE.shut)} * vDogLook.w - dogC ) * eyeRest;
			dogRough = mix( dogRough, ${f(TONES.black.r)}, eyeShut );
			dogFur = mix( dogFur, 1.0, eyeShut );
			float eyeLash = eyeShut * ( 1.0 - smoothstep( 0.05, 0.3, max( uDogLids.x, uDogLids.y ) ) ) * ( 1.0 - smoothstep( ${f(EYE.lash)}, ${f(2 * EYE.lash)} + dogPx, abs( eyeVs ) ) ) * ( 1.0 - smoothstep( 0.8, 1.0, abs( eyeU ) / eyeWide ) );
			// the baked coat holds her own dark rims: the drawn rim is laid over it only lightly, or the eye is ringed twice
			dogC = mix( mix( dogC, ${v3(LIN.lid)}, max( eyeRim * ( 1.0 - 0.75 * dogCover ), eyeLash ) ), eyeC, eyeOpen );
			dogRough = mix( dogRough, ${f(TONES.eye.r)}, eyeOpen );
			dogFur *= ( 1.0 - eyeOpen ) * ( 1.0 - max( eyeRim, eyeLash ) );
		}
	}
	diffuseColor.rgb = dogC;
`;

// The lie of the coat as a bump from the bind-space position: fine strands along the flow everywhere there is fur, and broad waving
// locks where the coat is long. Each fades out before it is finer than a pixel.
const FUR = `
	float furWave = vDogLook.y * dogFur;
	float furPale = smoothstep( 0.15, 0.6, dot( diffuseColor.rgb, vec3( 0.3333 ) ) );
	float furFine = dogFur * mix( 1.0, 0.5, furPale ) * ( 1.0 - smoothstep( 0.0005, 0.0018, dogPx ) ) * ( 1.0 - dogCalm );
	float furLock = dogFur * mix( 1.0, 0.55, furPale ) * ( 0.3 + 0.7 * furWave ) * ( 1.0 - smoothstep( 0.001, 0.004, dogPx ) ) * ( 1.0 - dogCalm );
	if ( furFine + furLock > 0.01 ) {
		// the height one pixel across and one pixel down, each asked for itself: derivatives of noise come in blocks of four pixels
		float furH = dogHeight( dogP, furF, furFine, furLock, furWave );
		float furDx = dogHeight( dogP + dFdx( dogP ), furF, furFine, furLock, furWave ) - furH;
		float furDy = dogHeight( dogP + dFdy( dogP ), furF, furFine, furLock, furWave ) - furH;
		vec3 furX = dFdx( - vViewPosition );
		vec3 furY = dFdy( - vViewPosition );
		vec3 furR1 = cross( furY, normal );
		vec3 furR2 = cross( normal, furX );
		float furDet = dot( furX, furR1 );
		vec3 furG = sign( furDet ) * ( furDx * furR1 + furDy * furR2 );
		normal = normalize( abs( furDet ) * normal - furG );
	}
`;
// The wet of the nose leather: the sky's light on it (linear), how tight its highlights are, the grain of the pebbles (per metre), how
// far they turn the surface, and the share and width of the soft sheen that lets the leather read grey round its black openings.
const WET = { light: [0.42, 0.46, 0.52], tight: 260, grain: 1100, pebble: 0.22, sheen: 0.07, wide: 5 };
// Fur takes light at grazing angles, as a soft coat does; the catch light keeps the eyes alive in the shade.
const RIM = `
	float dogRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
	totalEmissiveRadiance += diffuseColor.rgb * dogFur * ( 1.0 - dogCalm ) * ( 0.12 + 0.3 * vDogLook.y ) * dogRim * dogRim * dogRim;
	totalEmissiveRadiance += vec3( 0.42 ) * dogCatch * ( 1.0 - smoothstep( 0.0008, 0.0025, dogPx ) );
	// the nose leather and the rims of the lips are wet: small crisp lights of the sky on what faces up, broken by the leather's
	// pebbles while these are wider than a pixel, and none in the dark of a nostril or of the mouth
	float dogWet = step( vDogLook.x, 0.5 ) * ( 1.0 - dogFur ) * ( 1.0 - smoothstep( 0.02, 0.06, abs( dogRough - ${f(TONES.nose.r)} ) ) ) * smoothstep( 0.5, 0.9, vDogLook.w );
	if ( dogWet > 0.01 ) {
		vec3 wetQ = vDogBind * ${f(WET.grain)};
		vec3 wetN = normalize( normal + ${f(WET.pebble)} * ( 1.0 - smoothstep( 0.0003, 0.001, dogPx ) ) * ( vec3( dogNoise( wetQ ), dogNoise( wetQ + 7.3 ), dogNoise( wetQ + 13.1 ) ) - 0.5 ) );
		vec3 wetH = normalize( normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) + normalize( vViewPosition ) );
		totalEmissiveRadiance += ${v3(WET.light)} * dogWet * ( pow( max( dot( wetN, wetH ), 0.0 ), ${f(WET.tight)} ) + ${f(WET.sheen)} * pow( max( dot( normal, wetH ), 0.0 ), ${f(WET.wide)} ) );
	}
`;
// Under the trees the light from all round is pink and the grade cools what lies in shade: together they turn white hair lilac. On the trail
// (the studio has no such fog) pale hair takes that light at its strength, in the tint of the leaves on the ground.
export const SKYLIGHT = `
#ifdef FOG_EXP2
	vec3 skyOn = reflectedLight.indirectDiffuse / max( diffuseColor.rgb, vec3( 1.0e-4 ) );
	reflectedLight.indirectDiffuse += diffuseColor.rgb * ( dot( skyOn, vec3( 0.3333 ) ) * vec3( 1.12, 1.0, 0.78 ) - skyOn ) * smoothstep( 0.12, 0.45, dot( diffuseColor.rgb, vec3( 0.3333 ) ) );
#endif
`;
// Between the strands of her black coat lies more of it: the skin there takes the sheen of the lights and of the sky as they do (strands.js), on the
// same folds, and less of it, since it lies in their shade. Bare it would show as dark specks in the sun. How wide the sheen of a light is, how much
// there is of it in the studio and on the trail, and how much of the sky's; how many times that it is where fewer strands lie over it;
// and how much of its light the skin keeps in the shade of pale hair and of long black hair
const SATIN = { wide: 0.25, sun: [0.36, 0.18], sky: [0.0062, 0.025], bare: { desktop: 1, phone: 1.4, low: 1.4 }, shade: [0.84, 0.3] };
const SHEEN = `
	vec3 dogSatin = vec3( 0.0 );
#if NUM_DIR_LIGHTS > 0
	if ( vDogLook.x < 0.5 && dogFur * dogCalm > 0.01 ) {
		vec3 satinEye = normalize( vViewPosition );
		vec3 satinLie = vDogLie - normal * dot( vDogLie, normal );
		satinLie = normalize( normalize( satinLie + vec3( 1.0e-5 ) ) + normal * ( 0.07 + ${f(2 * FOLD.much)} * ( dogNoise( vDogBind / ${v3([FOLD.long, FOLD.wide, FOLD.wide])} ) - 0.5 ) ) );
		float satinSum = 1.0e-4;
		float satinShine = 0.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
			{
				vec3 way = directionalLights[ i ].direction;
				float light = dot( directionalLights[ i ].color, vec3( 0.3333 ) ) * max( 0.0, dot( normal, way ) );
				float off = ( dot( satinLie, way ) + dot( satinLie, satinEye ) + 0.055 ) * ${f(1 / SATIN.wide)};
				satinSum += light;
				satinShine += light * ( 0.055 + 0.945 * pow( 1.0 - sqrt( max( 0.0, 0.5 + 0.5 * dot( way, satinEye ) ) ), 5.0 ) ) * exp( - 0.5 * off * off );
			}
		}
		#pragma unroll_loop_end
		dogSatin = reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 1.0e-3 ) ) * ( satinShine / satinSum );
	#ifdef FOG_EXP2
		dogSatin = uDogBare * ( dogSatin * ${f(SATIN.sun[1])} + radiance * ${f(SATIN.sky[1])} );
	#else
		dogSatin = uDogBare * ( dogSatin * ${f(SATIN.sun[0])} + radiance * ${f(SATIN.sky[0])} );
	#endif
	}
#endif
`;
// Hair scatters what a smooth coat would mirror. Black hair gives back little of a warm sun and that little is cool, so it stays
// black in full light and never turns brown; the nose's leather likewise.
const MATTE = `
	float dogDark = ( 1.0 - smoothstep( 0.01, 0.1, dot( diffuseColor.rgb, vec3( 0.3333 ) ) ) ) * step( vDogLook.x, ${f(PART.band + 0.5)} );
	// an eye is wet, not a mirror: seen from the side it would show the sky as a blue glass ball
	float dogEyePart = step( 1.5, vDogLook.x ) * step( vDogLook.x, 2.5 );
	vec3 dogSheen = mix( mix( 1.0, 0.45, dogDark ), mix( 0.28, 0.36, dogDark ) * ( 1.0 - dogCalm ), dogFur ) * mix( vec3( 1.0 ), vec3( 0.6, 0.75, 1.0 ), dogDark * ( 1.0 - dogEyePart ) ) * ( 1.0 - 0.65 * dogEyePart ) * ( abs( vDogLook.x - ${f(PART.band)} ) < 0.5 ? 0.4 : 1.0 );
	reflectedLight.directSpecular *= dogSheen;
	reflectedLight.indirectSpecular *= dogSheen;
	// what the sun adds to black hair and to the nose leather is held under a dark grey: lit freely, the ears and the saddle turn
	// khaki in a warm sun and the side of the nose a grey plate
	float dogHold = mix( 1.0, min( 1.0, ${f(DARK_MOST)} / max( dot( reflectedLight.directDiffuse + reflectedLight.directSpecular, vec3( 0.3333 ) ), 1.0e-5 ) ), dogDark * ( 1.0 - dogEyePart ) );
	reflectedLight.directDiffuse *= dogHold;
	reflectedLight.directSpecular *= dogHold;
	reflectedLight.directSpecular += dogSatin * dogDark;
	// under the coat of her body it lies in the shade, and deep in it where that is long and black: what shows of it has the tone of the hair
	float dogShade = mix( mix( 1.0, ${f(SATIN.shade[0])}, dogFur ), ${f(SATIN.shade[1])}, dogDark * dogFur * dogCalm );
	reflectedLight.directDiffuse *= dogShade;
	reflectedLight.indirectDiffuse *= dogShade;
	reflectedLight.directSpecular *= dogShade;
	reflectedLight.indirectSpecular *= dogShade;
`;
// The trail's tone curve pulls what is bright toward white, and in the low sun there the collar's ribbon would turn to cream: it gives back a
// little less light, and less blue than none, so that it stays a deep yellow.
const RIBBON = `
#ifdef FOG_EXP2
	float dogGold = abs( vDogLook.x - ${f(PART.band)} ) < 0.5 ? clamp( 2.0 * ( diffuseColor.r - diffuseColor.b ), 0.0, 1.0 ) : 0.0;
	reflectedLight.directDiffuse *= 1.0 - 0.05 * dogGold;
	reflectedLight.indirectDiffuse *= 1.0 - 0.05 * dogGold;
	reflectedLight.directDiffuse.b -= 0.035 * dogGold * ( reflectedLight.directDiffuse.r + reflectedLight.indirectDiffuse.r );
#endif
`;

// Skin that carries hair keeps its place in the picture and goes a little deeper: hair that runs along a fold is not cut off on a line there.
// The collar comes forward by what a strand is let through the skin (strands.js), or the hair it lies on would show through it. m of hers
const DEEPER = { hairy: 0.006, band: -0.0034 };
const BEHIND = `
	if ( dogLook.x < ${f(PART.ear + 0.5)} || dogLook.x > ${f(PART.plain + 0.5)} ) {
		float dogDeep = ( dogLook.x > ${f(PART.plain + 0.5)} ? ${f(DEEPER.band)} : ${f(DEEPER.hairy)} ) * length( modelMatrix[ 0 ].xyz );
		vec4 dogBack = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 + dogDeep / max( length( mvPosition.xyz ), 0.05 ) ), 1.0 );
		gl_Position.z = dogBack.z / dogBack.w * gl_Position.w;
	}
`;

// The hair of her back lies close, and where she bends, her skin goes straight from corner to corner and stands out over it: it lies so much lower
// than the hair grows (m), and no more, or the page shows between the hair of both sides where she stands; from the second height up, from the root of
// her tail on and up to the collar.
const LOWER = { by: 0.0012, up: [0.17, 0.23], tail: [-0.2, -0.16], collar: [0.009, 0.013] };
const lowered = ({ a, c }) => `
	if ( dogLook.x < 0.5 ) {
		float dogLower = ${f(LOWER.by)} * smoothstep( ${f(LOWER.up[0])}, ${f(LOWER.up[1])}, position.y ) * smoothstep( ${f(LOWER.tail[0])}, ${f(LOWER.tail[1])}, position.x );
		transformed -= normal * dogLower * smoothstep( ${f(LOWER.collar[0])}, ${f(LOWER.collar[1])}, dot( ${v3(c)} - position, ${v3(a)} ) );
	}`;

function lookOf(shader) {
  const { coat, skeleton, lids, atlas, calm, bare, flesh } = this.userData.dog;
  shader.uniforms.uDogLids = lids;
  shader.uniforms.uDogFlesh = flesh;
  // the uniform is there from the first compile: the baked coat arrives later as a new value, never as a new program
  shader.uniforms.uDogAtlas = atlas;
  shader.uniforms.uDogCalm = calm;
  shader.uniforms.uDogBare = bare;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 dogLook;\nattribute vec3 dogFlow;\nvarying vec2 vDogUv;\nvarying vec4 vDogLook;\nvarying vec3 vDogBind;\nvarying vec3 vDogFlow;\nvarying vec3 vDogLie;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvDogUv = uv;\n\tvDogLook = dogLook;\n\tvDogBind = position;\n\tvDogFlow = dogFlow;\n\tvDogLie = normalMatrix * mat3( skinMatrix ) * dogFlow;' + lowered(bandRing(skeleton)))
    .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${FLESH_PARS}`)
    .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${FLESH_VERTEX}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${BEHIND}`);
  shader.fragmentShader = tinted(shader.fragmentShader, 'dogDark')
    .replace('#include <common>', `#include <common>\n${PARS}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${colourText(coat, skeleton)}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dogRough;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = dogMetal;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FUR}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${RIM}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SKYLIGHT}${SHEEN}${MATTE}${RIBBON}`);
}

// The shape cut along the seams of its texture layout (atlas.js): a vertex that two charts share is there once for each, with its place
// in the atlas as uv, so that no triangle spans two charts and the texture's level of detail never jumps. A shape is cut once: a second
// figure of the tier shares the arrays, as it shares the shape's.
const CUTS = new WeakMap();
function* cutSteps(shape, skeleton) {
  let made = CUTS.get(shape.position);
  if (made) return made;
  const layout = yield* layoutSteps(atlasFrame(skeleton), shape);
  yield 1;
  const from = layout.from;
  const n = from.length;
  const cut = (source, size) => {
    const out = new source.constructor(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = source[from[i] * size + k];
    return out;
  };
  made = {
    layout,
    position: cut(shape.position, 3),
    normal: cut(shape.normal, 3),
    color: cut(shape.color, 3),
    look: cut(shape.look, 4),
    flow: cut(shape.flow, 3),
    skinIndex: cut(shape.skinIndex, 4),
    skinWeight: cut(shape.skinWeight, 4),
  };
  shadeMouth(made, skeleton);
  CUTS.set(shape.position, made);
  return made;
}

// The top of the lower jaw (the rim of the lower lip and the trough the tongue lies in) is dark: her lips are black and the upper jaw shades
// what lies under it. Neither the painted nor the baked coat knows it, since no view shows it with the mouth shut. Kept in the vertex's shade, as
// a crease is, so that it costs nothing a pixel.
const MOUTH_SHADE = 0.9;
const LIP_SHADE = 0.4;
function shadeMouth(made, skeleton) {
  const jaw = skeleton.index.jaw;
  const n = made.position.length / 3;
  for (let i = 0; i < n; i++) {
    if (made.look[i * 4] !== PART.fur) continue;
    let w = 0;
    for (let k = 0; k < 4; k++) if (made.skinIndex[i * 4 + k] === jaw) w += made.skinWeight[i * 4 + k];
    const on = Math.min(1, Math.max(0, (w - 0.5) / 0.3));
    const up = made.normal[i * 3 + 1];
    // the roll of the lower lip under the upper lip's overhang is in half shade
    made.look[i * 4 + 3] *= (1 - MOUTH_SHADE * on * Math.min(1, Math.max(0, (up - 0.25) / 0.35))) * (1 - LIP_SHADE * on * Math.min(1, Math.max(0, (up + 0.15) / 0.4)));
  }
}

function skinnedGeometry(made) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(made.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(made.normal, 3));
  geometry.setAttribute('color', new BufferAttribute(made.color, 3));
  geometry.setAttribute('uv', new BufferAttribute(made.layout.uv, 2));
  geometry.setAttribute('dogLook', new BufferAttribute(made.look, 4));
  geometry.setAttribute('dogFlow', new BufferAttribute(made.flow, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(made.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(made.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(made.layout.index, 1));
  return geometry;
}

// What the coat reads before the baked atlas has arrived, and under node: one texel with no cover, so the painted coat shows everywhere.
function emptyAtlas() {
  const texture = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);
  texture.name = 'dogCoatNone';
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

// The figure in steps, for the trail's pacer: yields between a few ms of building, returns what createFigure returns.
// outline: also build the coarse outline that casts her shadow (shape.js at its 'shadow' level), for createRiderShadow of bike-shadow.js.
export function* figureSteps({ skeleton, tier = 'desktop', outline = false }) {
  const t0 = performance.now();
  const shape = yield* buildShapeSteps({ skeleton, tier });
  const shadow = outline ? yield* buildShapeSteps({ skeleton, tier: 'shadow' }) : null;
  // the geometry and the bones are a few ms more: a slice of their own
  yield 1;
  const made = yield* cutSteps(shape, skeleton);
  const layout = made.layout;
  const geometry = skinnedGeometry(made);
  // Her skin hides what lies behind it, but it is drawn after the shade on the ground, which else would darken her paws up to its own height, and
  // before her strands (mesh.renderOrder below)
  const material = new MeshStandardMaterial({ name: 'dogCoat', vertexColors: true, roughness: 0.9, metalness: 0, transparent: true, blending: NoBlending });
  const lids = { value: new Vector2(1, 1) };
  // the baked coat: one uniform that this material and the fur's share, holding the empty texture until the glue hands the image in
  const none = emptyAtlas();
  const atlas = { value: none };
  const calm = { value: CALM };
  // how hard her muscles work: this material's uniform, and the strands'
  const flesh = fleshUniform();
  material.userData.dog = { coat: shape.coat, skeleton, lids, atlas, calm, bare: { value: SATIN.bare[tier] }, flesh };
  material.onBeforeCompile = lookOf;
  const group = new Group();
  group.name = 'dog';
  group.matrixAutoUpdate = false;
  const bones = skeleton.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    bone.position.fromArray(skeleton.rest[b.name].offset);
    return bone;
  });
  for (const b of skeleton.bones) (b.parentIndex < 0 ? group : bones[b.parentIndex]).add(bones[b.index]);
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'dogBody';
  // the pose moves every vertex: a bounding sphere from the bind pose would cull her by mistake
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = -0.5;
  group.add(mesh);
  // bind at the pose the surfaces were made in
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.fromArray(shape.bind, i * 4);
  group.updateMatrixWorld(true);
  const rig = new Skeleton(bones);
  mesh.bind(rig, mesh.matrixWorld);
  for (const bone of bones) bone.quaternion.set(0, 0, 0, 1);
  group.updateMatrixWorld(true);
  const pelvis = bones[skeleton.index.pelvis];
  // the bones whose roots the pose moves with the shoulder blades: pose.blade holds [x, y] for each, in BLADED order
  const bladed = BLADED.map((name) => bones[skeleton.index[name]].position);
  const bladeRest = BLADED.map((name) => skeleton.rest[name].offset);
  const { position: crestAt, quaternion: crestTurn } = bones[skeleton.index.crest];
  const crestRest = skeleton.rest.crest.offset;
  const neckAt = skeleton.index.neck * 4;
  const tongueScale = bones[skeleton.index.tongue].scale;
  const jawZ = skeleton.index.jaw * 4 + 2;
  const jawOpen = skeleton.dims.jawOpen;
  const m = group.matrix.elements;

  // Copies a pose (skeleton.js createPose) into the bones. world: where the figure's space sits in the scene (a Matrix4 or 16 numbers,
  // column major); without it the group keeps its matrix.
  function setPose(out, world = null) {
    const q = out.q;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    pelvis.position.set(out.p[0], out.p[1], out.p[2]);
    if (out.flesh) flesh.value.set(out.flesh);
    const blade = out.blade;
    for (let i = 0; i < 4; i++) {
      bladed[i].x = bladeRest[i][0] + (blade ? blade[i * 2] : 0);
      bladed[i].y = bladeRest[i][1] + (blade ? blade[i * 2 + 1] : 0);
    }
    // the skin between her withers and her collar goes half the way her neck goes; handed on as a list, so no number is boxed on the way
    bendCrest(q, neckAt, BENT);
    for (let k = 0; k < 3; k++) BENT[k] += crestRest[k];
    crestAt.fromArray(BENT);
    crestTurn.fromArray(BENT, 3);
    // written field by field: a number handed to a method that is not inlined is boxed on the way
    const t = HIDDEN + (1 - HIDDEN) * Math.min(1, Math.max(0, out.tongue ? out.tongue[0] : 1));
    tongueScale.x = t;
    tongueScale.y = t;
    tongueScale.z = t;
    // the lids: a blink shuts them, a squint narrows them from below; out.face is [blink, squint, ...], each 0 to 1
    const face = out.face;
    const blink = face ? Math.min(1, Math.max(0, face[0])) : 0;
    const squint = Math.min(1, (face ? Math.max(0, face[1]) : 0) + SQUINT.mouth * Math.min(1, Math.max(0, (-2 * q[jawZ]) / jawOpen)));
    lids.value.x = (1 - blink) * (1 - SQUINT.upper * squint);
    lids.value.y = (1 - blink) * (1 - SQUINT.lower * squint);
    const src = world ? world.elements || world : null;
    if (src) {
      for (let k = 0; k < 16; k++) m[k] = src[k];
      group.matrixWorldNeedsUpdate = true;
    }
  }

  // Hands the renderer its buffers, program and bone texture back and keeps the figure in its scene: they are sent again at the next draw.
  function release() {
    geometry.dispose();
    material.dispose();
    rig.dispose();
    none.dispose();
  }

  // Leaves the modelled head out of the drawing, for the fitted one of strand-head.js. neck: neckSteps of strand-coat.js, her skin from the neck back
  // with the edge of the neck carried into the fitted skull. Before the first draw: the renderer would keep the buffers it was given until the
  // figure goes. The arrays of a tier are shared with her other scene, so none is written to.
  function wearHead(neck) {
    for (const [name, [array, size]] of Object.entries(neck.attributes)) geometry.setAttribute(name, new BufferAttribute(array, size));
    geometry.setIndex(new BufferAttribute(neck.index, 1));
    // the fitted head's skin wears this material as well and lies under the strands like the rest
    for (const child of group.children) if (child.material === material) child.renderOrder = mesh.renderOrder;
    counts.triangles = neck.index.length / 3;
    counts.vertices = neck.attributes.position[0].length / 3;
  }

  // The baked coat, or null for the painted coat alone. Only a value changes hands: no program is made and nothing is compiled.
  function setAtlas(texture) {
    atlas.value = texture || none;
    // while the baked coat is worn the stand-in's copy on the GPU is given back; it is sent again if it is ever read
    if (texture) none.dispose();
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    release();
  }

  const counts = {
    triangles: shape.counts.triangles,
    shadowTriangles: shadow ? shadow.counts.triangles : 0,
    vertices: layout.from.length,
    parts: shape.counts.parts,
    materials: 1,
    bones: bones.length,
    buildMs: performance.now() - t0,
    shapeMs: shape.counts.ms + (shadow ? shadow.counts.ms : 0),
    longestStep: Math.max(shape.counts.longestStep, shadow ? shadow.counts.longestStep : 0),
  };
  // source: what she was made from, for the fur layer: the plain skeleton of skeleton.js, the compiled coat for coatAt and hairAt, and the tier
  // layout: every triangle of the whole figure, its surface (atlas.js SURFACES) and its chart, the chart of every vertex (atlas.js CHARTS, -1 for
  // none) and the vertex's side of a tube's seam;
  // atlas: the uniform, the number that calms the painted hair, the empty texture
  return {
    group, mesh, bones, skeleton: rig, materials: [material], flesh, outline: shadow, source: { skeleton, coat: shape.coat, tier },
    layout: { index: layout.index, surface: layout.surface, chart: layout.chart, chartOfVertex: layout.chartOfVertex, turn: layout.turn }, atlas: { uniform: atlas, calm, none },
    setAtlas, setPose, wearHead, release, dispose, counts,
  };
}

// The same in one go.
export function createFigure(options) {
  const it = figureSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

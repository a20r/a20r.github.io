// Owner: fiona face. Her eyes: a ball with the flat clear cornea of a dog, the iris behind it seen and lit through the bend of the light, lids that lie on
// the ball, the line of tears between them. All in the frame of the head's file (eye spacings; x ahead, y up, z to her right). The ball turns with
// her gaze, the lids with her blinks, and the coat's hairs on the lids take the same turn (shut, LID_TURN).

import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Matrix3, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat,
  UnsignedByteType, Vector3, Vector4,
} from 'three';

const DEG = Math.PI / 180;
export const EYE = {
  // The surface in millimetres of an average dog's eye, z out through the pupil, z = 0 in the plane where cornea and white meet:
  // x² + y² + k z² + 2 centre z = cornea², k = flat ahead of that plane and 1 behind it
  mm: 0.014621, // the file's units a millimetre: her cornea measures 13.7 mm across where the average is 14.5
  cornea: 7.25,
  centre: 6.463,
  flat: 0.56,
  iris: 7,
  pupil: 0.56, // of the iris, in soft light; through the cornea it looks a tenth wider
  // linear colours
  amber: [0.262, 0.126, 0.08], // the light ring round the pupil
  brown: [0.19, 0.086, 0.056], // farther out
  frill: [0.1, 0.05, 0.035], // the pupil's own edge
  ring: [0.014, 0.0072, 0.0056], // the dark rim
  hole: [0.0085, 0.0075, 0.008], // the pupil: a little haze in the lens
  haze: [0.0125, 0.0115, 0.013], // what the lens of a grown dog gives back of a sun that shines into it
  white: [0.42, 0.318, 0.3], // the wedge of white in the inner corner
  far: [0.016, 0.0095, 0.0078], // the same ball on the outer side, pigmented
  fold: [0.2, 0.115, 0.1], // the wet fold between ball and lid in the inner corner
  lid: [0.0052, 0.0042, 0.0044],
  crease: [0.0085, 0.0062, 0.006], // the skin just past the rim
  outward: 17, // degrees each eye's axis lies outside the line to what she looks at
  shut: [84, 10], // degrees the upper and the lower lid travel in a blink
  level: 20, // degrees up she looks where the lids lie as measured
  follow: 0.92, // how much of her gaze's rise the upper lid takes along
  glint: 17, // degrees about the pupil that a window's picture in the cornea never leaves
};

const NU = 44; // steps from the inner corner to the outer
const ROW = [-1.6, -0.2, 0.7, 2.2, 4.2, 7.5, 12.5, 20, 29, 40]; // degrees past the lid's edge of each row; the last lie under the brow, for a shut eye

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Elevation of a lid's edge in degrees at u from the inner corner (0) to the outer (1): an arch over the line between the corners.
export function lidEdge(m, u, upper) {
  const [high, round, lean] = upper ? m.upper : m.lower;
  return lerp(m.el[0], m.el[1], u) + high * Math.pow(Math.max(0, 4 * u * (1 - u)), round) * (1 + lean * (2 * u - 1));
}
// How far the edge lies from the ball's middle: on the ball between the corners, off it towards them.
const edgeRadius = (m, u) => m.R + 0.0115 + (m.r[0] - m.R - 0.0115) * clamp01(1 - u / 0.3) ** 2 + (m.r[1] - m.R - 0.0115) * clamp01(1 - (1 - u) / 0.25) ** 2;

function skinRadius(m, u, off, upper) {
  const g = upper ? m.skinUp : m.skinLow;
  const x = u * (g.length - 1);
  const i = Math.min(g.length - 2, Math.floor(x));
  let j = 0;
  while (j < m.off.length - 2 && off > m.off[j + 1]) j++;
  const t = clamp01((off - m.off[j]) / (m.off[j + 1] - m.off[j]));
  // at the inner corner a ray from the ball runs into the muzzle: the rim never reaches that far
  return Math.min(lerp(lerp(g[i][j], g[i][j + 1], t), lerp(g[i + 1][j], g[i + 1][j + 1], t), x - i), edgeRadius(m, u) + 0.006 + 0.0032 * off);
}

// Both lids of one eye: rows of points along the edge, from under the lid over its rim to the skin.
function lidGeometry(m, side) {
  const pos = [];
  const col = [];
  const look = [];
  const idx = [];
  const n = ROW.length;
  for (const upper of [true, false]) {
    const s = upper ? 1 : -1;
    const base = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      const u = (1 - Math.cos((i / NU) * Math.PI)) / 2; // closer steps where the edge bends into the corners
      const az0 = lerp(m.az[0], m.az[1], u) * DEG;
      const e0 = lidEdge(m, u, upper);
      const rim = edgeRadius(m, u);
      const corner = clamp01(1 - (u - 0.05) / 0.14) * clamp01(u / 0.03 + 0.25);
      const round = u > 0.5 ? smooth(0.86, 1, u) : smooth(0.1, 0, u); // the rows turn about the corners, where the two lids meet
      const way = Math.sign(u - 0.5) * Math.sin((round * Math.PI) / 2);
      for (let j = 0; j < n; j++) {
        const off = ROW[j] * (u < 0.5 ? 1 - 0.7 * round : 1); // beside the muzzle the rim is narrow
        const el = (e0 + s * off * Math.cos((round * Math.PI) / 2)) * DEG;
        const az = az0 + off * way * DEG;
        const past7 = Math.max(off, m.off[0]);
        const skin = lerp(skinRadius(m, u, past7, upper), (skinRadius(m, u, past7, true) + skinRadius(m, u, past7, false)) / 2, round);
        const r = [m.R + 0.0004, m.R + 0.0036, rim - 0.0012, rim + 0.0036, rim + 0.0044, Math.max(skin, rim - 0.002) + 0.0025, skin + 0.0005, skin - 0.012, skin - 0.022, skin - 0.04][j];
        const a = r * Math.cos(el) * Math.cos(az);
        const o = r * Math.cos(el) * Math.sin(az);
        const h = r * Math.sin(el);
        for (let k = 0; k < 3; k++) pos.push((m.C[k] + m.A0[k] * a + m.O[k] * o + m.U[k] * h) * (k === 2 ? side : 1));
        const past = smooth(2, 5, off) * (1 - smooth(9, 15, off)) * lerp(upper ? 0.8 : 1, 0.9, round);
        for (let k = 0; k < 3; k++) {
          const skinTone = lerp(EYE.lid[k], EYE.crease[k], past);
          col.push(j === 0 ? lerp(EYE.lid[k], EYE.fold[k], corner) : j === 1 ? lerp(EYE.lid[k], EYE.fold[k], corner * 0.35) : skinTone);
        }
        // how far it goes along with a blink (minus: the lower lid), and how wet it is
        const w = clamp01(1 - Math.max(0, off) / 46);
        // and how far its normal turns with it: at the corners not at all, or the one normal there would be turned two ways and the seam show
        look.push(s * w * w * (3 - 2 * w), ([1, 1, 0.9, 0.45, 0.16, 0.06][j] ?? 0) * lerp(1, 0.4, round), 1 - round);
      }
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < n - 1; j++) {
      const a = base + i * n + j;
      const b = a + n;
      if ((s > 0) === (side > 0)) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('eyeLook', new BufferAttribute(new Float32Array(look), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // toward the corners, where the two lids meet, both take one normal, or the seam shows
  const N = g.attributes.normal;
  const half = (NU + 1) * n;
  for (const [end, from, to] of [[0, 0, NU / 2], [NU, NU / 2 + 1, NU]]) for (let j = 0; j < n; j++) {
    const m0 = [0, 1, 2].map((k) => N.array[(end * n + j) * 3 + k] + N.array[(end * n + j + half) * 3 + k]);
    const l0 = Math.hypot(...m0) || 1;
    for (let i = from; i <= to; i++) {
      const u = (1 - Math.cos((i / NU) * Math.PI)) / 2;
      const t = end ? smooth(0.86, 1, u) : smooth(0.1, 0, u);
      if (!(t > 0)) continue;
      for (const q of [i * n + j, i * n + j + half]) {
        const v = [0, 1, 2].map((k) => lerp(N.array[q * 3 + k], m0[k] / l0, t));
        const l = Math.hypot(...v) || 1;
        N.setXYZ(q, v[0] / l, v[1] / l, v[2] / l);
      }
    }
  }
  return g;
}

// The ball about its own middle, z out through the pupil; the normals come from the surface's equation in the shader.
function ballGeometry() {
  const rings = 26;
  const turns = 44;
  const { cornea: A, centre: Z, flat, mm } = EYE;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = (i / rings) ** 0.9 * 118 * DEG;
    const s = Math.sin(t);
    const c = Math.cos(t);
    // along the ray (s, c) from the middle: s² r² + k (c r - Z)² + 2 Z (c r - Z) = A²
    let r = Math.hypot(A, Z);
    if (r * c > Z) {
      const a = s * s + flat * c * c;
      const b = Z * c * (1 - flat);
      r = (-b + Math.sqrt(b * b - a * (Z * Z * (flat - 2) - A * A))) / a;
    }
    for (let k = 0; k <= turns; k++) pos.push(r * s * Math.cos((k / turns) * 2 * Math.PI) * mm, r * s * Math.sin((k / turns) * 2 * Math.PI) * mm, r * c * mm);
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < turns; k++) {
    const a = i * (turns + 1) + k;
    const b = a + turns + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The iris laid flat: across, the angle round the pupil; up, from the pupil to the rim. Red: how light its threads are; green: folds and spots.
function irisTexture() {
  const W = 512;
  const H = 64;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (n) => {
    const t = Array.from({ length: n }, rnd);
    return (x) => { const f = (((x % 1) + 1) % 1) * n; const i = Math.floor(f); const s = f - i; return lerp(t[i], t[(i + 1) % n], s * s * (3 - 2 * s)); };
  };
  const [A, B, D, E, F, G] = [170, 96, 41, 13, 64, 29].map(noise);
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = x / W;
    const r = y / (H - 1);
    const sway = 0.006 * Math.sin(r * 5 + 9 * E(a));
    const fine = A(a + sway) * 0.5 + B(a - sway * 1.7 + 0.3) * 0.5;
    const pit = clamp01((F(a + 0.013 * Math.sin(r * 7)) - 0.62) * 2.6) * Math.exp(-(((r - 0.42) / 0.2) ** 2));
    const wave = 0.5 + 0.5 * Math.sin((r * 5.2 + G(a) * 1.4) * Math.PI * 2);
    const o = (y * W + x) * 4;
    data[o] = 255 * clamp01(0.5 + (fine - 0.5) * (0.75 + 0.5 * r) + (D(a + sway * 2) - 0.5) * 0.55);
    data[o + 1] = 255 * clamp01(0.5 + 0.22 * (wave - 0.5) - 0.5 * pit + 0.35 * (E(a + 0.4) - 0.5));
    data[o + 2] = 128;
    data[o + 3] = 255;
  }
  const t = new DataTexture(data, W, H, RGBAFormat, UnsignedByteType);
  t.name = 'dogIris';
  t.wrapS = RepeatWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const f = (x) => { const s = Number(x).toFixed(6); return s.includes('.') ? s : `${s}.0`; };
const g3 = (a) => `vec3( ${f(a[0])}, ${f(a[1])}, ${f(a[2])} )`;

const NOISE = /* glsl */ `
float eyeHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float eyeNoise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p );
	f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
	vec4 a = vec4( eyeHash( i ), eyeHash( i + vec3( 1.0, 0.0, 0.0 ) ), eyeHash( i + vec3( 0.0, 1.0, 0.0 ) ), eyeHash( i + vec3( 1.0, 1.0, 0.0 ) ) );
	vec4 b = vec4( eyeHash( i + vec3( 0.0, 0.0, 1.0 ) ), eyeHash( i + vec3( 1.0, 0.0, 1.0 ) ), eyeHash( i + vec3( 0.0, 1.0, 1.0 ) ), eyeHash( i + vec3( 1.0, 1.0, 1.0 ) ) );
	a = mix( a, b, f.z );
	a.xy = mix( a.xy, a.zw, f.y );
	return mix( a.x, a.y, f.x );
}
`;

// What the standard material's light loop calls for an eye instead of its own functions: every lamp, shadow, sky and fog of the page reaches it as it does
// anything else. The bend of the lamp's light into the iris is solved for one unknown, the sine of the angle at which it enters (a sphere stands in for
// the cornea), in two Newton steps.
const EYE_PARS = (m) => {
  const { cornea: A, centre: Z, flat, iris, mm } = EYE;
  const apex = (Math.sqrt(Z * Z + flat * A * A) - Z) / flat;
  const sphere = (9.05 / 8.668) * Math.sqrt(Z * Z + flat * A * A);
  return /* glsl */ `
uniform mat3 normalMatrix;
uniform mat3 uBallToHead;
uniform sampler2D uIris;
uniform float uPupil;
uniform vec4 uEye; // side (1 her right), turn of the upper lid, of the lower lid
// how much of a window the brightest light is: the studio has one, the trail, which alone has fog, has the sun
#ifdef FOG_EXP2
#define EYE_ROOM 0.0
#else
#define EYE_ROOM 1.0
#endif
varying vec3 vBall;
varying vec3 vBallView;
const float EA = ${f(A)}, EC = ${f(Z)}, EK = ${f(flat)}, EI = ${f(iris)}, ER = ${f(sphere)}, EZ = ${f(apex - sphere)}, EN = 1.336, EF = 0.0207, EB = ${f(Math.hypot(A, Z))};
${NOISE}
vec3 eyeN, eyeV, eyeQ, eyeIris, eyeIrisN, eyeBody, eyeBodyN, eyeUp, eyeSky, eyeRay, eyeAO;
float eyeHole, eyeWin, eyeOpen, eyeFres, eyeGain, eyeShade, eyePix;

float eyeFresnel( float c ) { return EF + ( 1.0 - EF ) * pow( 1.0 - clamp( c, 0.0, 1.0 ), 5.0 ); }
// elevation of a lid's edge, radians, at u from the inner corner to the outer
float eyeEdge( float u, bool upper ) {
	float b = mix( ${f(m.el[0])}, ${f(m.el[1])}, u ), x = max( 4.0 * u * ( 1.0 - u ), 1e-4 ), s = 2.0 * u - 1.0;
	float e = upper ? ${f(m.upper[0])} * pow( x, ${f(m.upper[1])} ) * ( 1.0 + ${f(m.upper[2])} * s ) - uEye.y * ${f(EYE.shut[0])} * sqrt( x ) : ${f(m.lower[0])} * pow( x, ${f(m.lower[1])} ) * ( 1.0 + ${f(m.lower[2])} * s ) + uEye.z * ${f(EYE.shut[1])} * sqrt( x );
	return ( b + e ) * 0.0174532925;
}
// millimetres on the ball from a place (from its middle, in its own frame) to the upper and to the lower lid, and the share of the way from the inner corner
vec3 eyeGap( vec3 p ) {
	vec3 h = uBallToHead * p;
	h.z *= uEye.x;
	float el = asin( clamp( dot( normalize( h ), ${g3(m.U)} ), - 1.0, 1.0 ) );
	float u = clamp( ( atan( dot( h, ${g3(m.O)} ), dot( h, ${g3(m.A0)} ) ) * 57.2957795 - ${f(m.az[0])} ) / ${f(m.az[1] - m.az[0])}, 0.0, 1.0 );
	return vec3( ( eyeEdge( u, true ) - el ) * EB, ( el - eyeEdge( u, false ) ) * EB, u );
}
float eyeWall( float d, float h ) { return 0.5 * ( 1.0 + d / sqrt( d * d + h * h ) ); }
// the iris is thickest at its collar, a quarter of the way out
float irisHeight( float r ) {
	float p = uPupil * EI, u = clamp( ( r - p ) / ( EI - p ), 0.0, 1.0 );
	return mix( - 0.05, 0.20, smoothstep( 0.0, 0.28, u ) ) - 0.30 * smoothstep( 0.28, 1.0, u );
}
float irisRho( float s, float a ) {
	float ci = sqrt( max( 1.0 - s * s, 1e-6 ) ), ct = sqrt( 1.0 - s * s / ( EN * EN ) );
	return ER * s - ( ER * ci - a ) * s * ( ct - ci / EN ) / ( ci * ct + s * s / EN );
}
// a lamp's light where it reaches the iris at q, 1 for a surface facing the lamp; rl: its way inside the eye; pe: where it came in
float irisLight( vec3 q, vec3 l, out vec3 rl, out vec3 pe ) {
	vec3 mid = vec3( 0.0, 0.0, EZ ), v = q - mid;
	float a = dot( v, l );
	vec3 w = v - a * l;
	float rho = max( length( w ), 0.02 );
	vec3 side = w / rho;
	float s = clamp( EN * rho / max( ER + ( EN - 1.0 ) * a, 0.5 ), 0.001, 0.97 ), d = ER;
	for ( int i = 0; i < 3; i ++ ) {
		float hi = min( s + 0.002, 0.9999 ), lo = max( s - 0.002, 0.0 );
		d = max( ( irisRho( hi, a ) - irisRho( lo, a ) ) / ( hi - lo ), 0.05 * ER );
		if ( i < 2 ) s = clamp( s - ( irisRho( s, a ) - rho ) / d, 0.001, 0.999 );
	}
	float ci = sqrt( 1.0 - s * s ), ti = s / EN, ct = sqrt( 1.0 - ti * ti );
	rl = - ( ci * ct + s * ti ) * l - ( s * ct - ci * ti ) * side;
	pe = mid + ER * ( s * side + ci * l );
	float lit = smoothstep( - 0.15, 0.15, EA - length( pe.xy ) ) * ( 1.0 - smoothstep( 0.99, 0.999, s ) );
	return ( 1.0 - eyeFresnel( ci ) ) * ER * ER * s / ( rho * d ) / ( ci * ct + s * ti ) * lit;
}

void eyeLook() {
	vec3 p = vBall / ${f(mm)} - vec3( 0.0, 0.0, EC );
	eyeV = normalize( vBallView );
	eyeN = normalize( vec3( p.xy, EC + p.z * ( p.z > 0.0 ? EK : 1.0 ) ) );
	float r = length( p.xy );
	vec3 gap = eyeGap( p + vec3( 0.0, 0.0, EC ) );
	float u = gap.z;
	vec3 upHead = ${g3(m.U)};
	upHead.z *= uEye.x;
	eyeUp = upHead * uBallToHead;
	eyeSky = normalize( viewMatrix[ 1 ].xyz * normalMatrix );
	eyeWin = 1.0 - smoothstep( EA - 0.25, EA + 0.30, r );
	eyeWin *= step( 0.0, p.z + 1.0 );

	// through the cornea to the iris: the flat plane first, then two steps onto its relief
	vec3 b = refract( - eyeV, eyeN, 1.0 / EN );
	float iz = 1.0 / max( - b.z, 0.05 );
	vec3 q = p + b * ( p.z * iz );
	for ( int i = 0; i < 2; i ++ ) q = p + b * ( ( p.z - irisHeight( length( q.xy ) ) ) * iz );
	float rq = length( q.xy ), x = rq / EI, w = clamp( fwidth( rq ), 0.02, 1.5 );
	eyeQ = q;
	float slope = ( irisHeight( rq + 0.06 ) - irisHeight( rq - 0.06 ) ) / 0.12;
	float k = clamp( ( x - uPupil ) / ( 1.0 - uPupil ), 0.0, 1.0 );
	vec4 tex = texture2D( uIris, vec2( atan( q.y, q.x ) * 0.15915494, k ) );
	eyeIrisN = normalize( vec3( - slope * q.xy / max( rq, 0.01 ), 1.0 ) );
	// from the pupil out: a dark frill, the light ring, brown, the dark rim
	vec3 c = mix( ${g3(EYE.amber)}, ${g3(EYE.brown)}, smoothstep( 0.55, 1.0, k ) );
	c = mix( ${g3(EYE.frill)}, c, smoothstep( 0.0, 0.32, k ) );
	c = mix( c, ${g3(EYE.ring)}, smoothstep( 0.94, 1.05, x ) );
	c *= 0.86 + 0.28 * tex.r;
	c *= 0.90 + 0.20 * tex.g;
	eyeHole = 1.0 - smoothstep( uPupil * EI - 0.10 - w, uPupil * EI + 0.26 + w, rq + 0.12 * ( tex.r - 0.5 ) );
	c = mix( c, ${g3(EYE.hole)}, eyeHole );
	eyeIris = c * ( 1.0 - eyeFresnel( dot( eyeN, eyeV ) ) );

	// the ball beside the cornea: pigment first, then the white in the inner corner, the fold of the third lid at its end
	float vein = eyeNoise( vec3( vBall.xy * 330.0, vBall.z * 120.0 ) );
	vec3 white = mix( ${g3(EYE.white)}, ${g3(EYE.far)}, smoothstep( 0.32, 0.55, u ) );
	white *= mix( vec3( 1.0 ), vec3( 0.95, 0.74, 0.70 ), smoothstep( 0.55, 0.9, vein ) );
	float third = 1.0 - smoothstep( 0.045, 0.065, u + 0.012 * sin( gap.y * 0.9 ) );
	white = mix( white, ${g3(EYE.fold)}, third );
	white *= 1.0 - 0.5 * ( 1.0 - third ) * ( 1.0 - smoothstep( 0.055, 0.10, u ) );
	eyeBody = white * mix( 0.10, 1.0, smoothstep( EA, EA + 0.8, r ) );
	eyeBodyN = eyeN;

	// lids, lashes and brow take light from the ball and more from the iris behind it
	float ao = eyeWall( max( gap.x, 0.0 ), 2.2 ) * eyeWall( max( gap.y, 0.0 ), 0.6 );
	eyeAO = pow( vec3( ao ), vec3( 0.85, 0.95, 0.96 ) ) * mix( 0.5, 0.85, smoothstep( 0.0, 0.07, min( u, 1.0 - u ) ) );
	vec3 gq = eyeGap( q + vec3( 0.0, 0.0, EC ) );
	float share = 0.977 - 0.36 * clamp( ( x - 0.4 ) / 0.53, 0.0, 1.0 );
	// brow, lashes and muzzle leave the iris about two fifths of the light the open coat has
	eyeShade = 0.44 * share * eyeWall( gq.x - 5.4, 2.6 ) * mix( 0.6, 1.0, smoothstep( 0.0, 2.0, gq.y ) );

	// the wet surface: sharp on the cornea, a little uneven beside it, and along the lower lid the hollow line of tears that turns to the sky
	vec3 n = normalize( eyeN + 0.05 * ( 1.0 - eyeWin ) * ( vec3( eyeNoise( vBall * 260.0 ), eyeNoise( vBall * 260.0 + 31.0 ), 0.5 ) - 0.5 ) );
	vec3 up = normalize( eyeUp - eyeN * dot( eyeUp, eyeN ) );
	float wide = 0.36, pw = max( wide, 1.4 * fwidth( gap.y ) );
	float t = clamp( 1.0 - gap.y / pw, 0.0, 1.0 );
	float ripple = eyeNoise( vec3( u * 46.0, 3.0, 1.0 ) ) - 0.5;
	vec3 along = cross( up, eyeN );
	n = normalize( n * sqrt( 1.0 - 0.72 * t * t ) + ( up + along * ripple * 0.7 ) * 0.85 * t ); // the film of tears never stands up on the ball
	eyeGain = t > 0.0 ? mix( 1.0, 0.45 * wide / pw, smoothstep( 0.0, 0.5, t ) ) : 1.0;
	eyeRay = reflect( - eyeV, n );
	eyePix = max( length( dFdx( eyeRay ) ), length( dFdy( eyeRay ) ) );
	eyeFres = eyeFresnel( dot( n, eyeV ) );
	// what the mirrored ray must clear: the lid's edge and, above, thinly, the lashes
	float out1 = max( dot( eyeRay, eyeN ), 0.0 ), rise = dot( eyeRay, up );
	float lash = 1.5 + 1.3 * eyeNoise( vec3( u * 27.0, 7.0, 2.0 ) );
	eyeOpen = rise > 0.0 ? smoothstep( 0.55, 1.35, max( gap.x, 0.0 ) * out1 / ( rise * lash + 0.001 ) ) : smoothstep( 0.55, 1.35, max( gap.y, 0.3 ) * out1 / ( - rise * 0.7 + 0.001 ) );
	eyeOpen = mix( eyeOpen, 1.0, t );
}

// the mirror picture of a lamp: the sun as a point with a breath of glare, or indoors a window with its cross bars, a little out of focus as an eye's is
float eyeGlint( vec3 l, float strong ) {
	l = normalize( l + EYE_ROOM * 0.55 * ( eyeV - eyeSky * dot( eyeV, eyeSky ) ) - EYE_ROOM * 0.12 * eyeSky );
#ifndef FOG_EXP2
	// a window is wide and seldom alone: where one would shine from the rim of the iris the next one shines from beside the pupil
	vec3 h = normalize( l + eyeV );
	float turn = acos( clamp( h.z, - 1.0, 1.0 ) ), kept = ${f(EYE.glint * DEG)} * tanh( turn / ${f(EYE.glint * DEG)} );
	if ( turn > 1e-3 ) h = vec3( normalize( h.xy ) * sin( kept ), cos( kept ) );
	if ( dot( h, eyeV ) > 0.05 ) l = 2.0 * dot( h, eyeV ) * h - eyeV;
#endif
	float sd = distance( eyeRay, l );
	float sun = 14.0 * ( 1.0 - smoothstep( 0.012, 0.012 + 1.6 * eyePix, sd ) ) + 0.55 * exp( - sd * sd / 0.0022 );
	vec3 side = normalize( cross( eyeSky, l ) ), top = cross( l, side );
	vec2 at = vec2( dot( eyeRay, side ), dot( eyeRay, top ) ) / max( dot( eyeRay, l ), 0.05 ) / vec2( 0.25, 0.33 );
	float soft = 0.34 + eyePix * 3.0;
	vec2 rim = 1.0 - smoothstep( 1.0 - soft, 1.0 + soft, abs( at ) );
	float bars = ( 1.0 - 0.5 * ( 1.0 - smoothstep( 0.02, 0.14 + soft, abs( at.x + 0.10 ) ) ) ) * ( 1.0 - 0.5 * ( 1.0 - smoothstep( 0.02, 0.13 + soft, abs( at.y - 0.18 ) ) ) );
	float yard = eyeNoise( vec3( at * vec2( 1.6, 1.9 ) + 11.0, 3.0 ) );
	float pane = rim.x * rim.y * bars * mix( 0.35 + 0.75 * yard, 1.0, smoothstep( - 0.75, 0.15, at.y ) ) * step( 0.0, dot( eyeRay, l ) );
	return mix( sun, 2.9 * pane * strong + 0.05 * exp( - sd * sd / 0.3 ), EYE_ROOM );
}

void RE_Direct_Eye( const in IncidentLight light, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	vec3 l = normalize( light.direction * normalMatrix ), e = light.color * RECIPROCAL_PI, rl, pe;
	float nl = clamp( ( dot( eyeBodyN, l ) + 0.35 ) / 1.35, 0.0, 1.0 );
	float s = irisLight( eyeQ, l, rl, pe ) * max( dot( eyeIrisN, - rl ), 0.0 );
	// the shadow of the upper lid lies where the ray came in through the cornea
	vec3 np = normalize( pe - vec3( 0.0, 0.0, EZ ) );
	s *= smoothstep( - 0.3, 1.3, eyeGap( pe + vec3( 0.0, 0.0, EC ) ).x * max( dot( l, np ), 0.0 ) - 1.7 * max( dot( l, normalize( eyeUp - np * dot( eyeUp, np ) ) ), 0.0 ) );
	float under = eyeGap( eyeQ + vec3( 0.0, 0.0, EC ) ).x;
	s *= mix( 0.92 * smoothstep( - 1.5, 6.5, under ), 0.36 * eyeWall( under - 5.4, 2.6 ), EYE_ROOM ); // a window is wide: the lids hide part of it; of the sun the brow takes some
	refl.directDiffuse += e * ( ( eyeIris * mix( vec3( 0.80, 1.14, 1.55 ), vec3( 1.0 ), EYE_ROOM ) + eyeHole * ( 1.0 - EYE_ROOM ) * ${g3(EYE.haze)} ) * s * eyeWin + eyeBody * eyeAO * nl * nl * 1.11 * ( 1.0 - eyeWin ) );
	refl.directSpecular += e * mix( vec3( 1.0 ), vec3( 0.80, 0.98, 1.22 ), EYE_ROOM ) * eyeGlint( l, smoothstep( 0.9, 1.8, light.color.r ) ) * eyeOpen * eyeGain * eyeFres / EF;
}
void RE_IndirectDiffuse_Eye( const in vec3 irradiance, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	refl.indirectDiffuse += irradiance * RECIPROCAL_PI * ( eyeIris * eyeShade * eyeWin + eyeBody * eyeAO * ( 1.0 - eyeWin ) );
}
void RE_IndirectSpecular_Eye( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 gP, const in vec3 gN, const in vec3 gV, const in vec3 gC, const in PhysicalMaterial material, inout ReflectedLight refl ) {
	refl.indirectDiffuse += irradiance * RECIPROCAL_PI * ( eyeIris * eyeShade * eyeWin + eyeBody * eyeAO * ( 1.0 - eyeWin ) );
	vec3 sky = radiance;
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
	vec3 way = transformDirectionByInverseViewMatrix( normalize( normalMatrix * eyeRay ), viewMatrix );
	sky = textureLod( envMap, envMapRotation * way, clamp( log2( eyePix * float( textureSize( envMap, 0 ).x ) * 0.64 ), EYE_ROOM * 3.1, 4.0 ) ).rgb * envMapIntensity;
#endif
	// what the lids and lashes hide from the mirror is dark fur in the same light
	refl.indirectSpecular += eyeFres * eyeGain * mix( irradiance * RECIPROCAL_PI * 0.035, sky * mix( 1.15, 0.55, EYE_ROOM ), eyeOpen );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Eye
#undef RE_IndirectDiffuse
#define RE_IndirectDiffuse RE_IndirectDiffuse_Eye
#undef RE_IndirectSpecular
#define RE_IndirectSpecular RE_IndirectSpecular_Eye
`;
};

function ballMaterial(m) {
  const material = new MeshStandardMaterial({ name: 'dogEye', roughness: 0.045, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uEyeCamera;\nvarying vec3 vBall;\nvarying vec3 vBallView;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvBall = position;\n\tvBallView = uEyeCamera - position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${EYE_PARS(m)}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\teyeLook();\n\tnormal = normalize( normalMatrix * eyeN );\n\tnonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => 'dogEye';
  return material;
}

// fine folds and pores of wet skin: a bump from a small noise, faded where it would be finer than a pixel
const GRAIN = /* glsl */ `
float lidHeight( vec3 at, float fine ) { return 0.0011 * eyeNoise( at * vec3( 62.0, 105.0, 62.0 ) ) + 0.0004 * fine * eyeNoise( at * 150.0 ); }
vec3 lidGrain( vec3 n, vec3 at, vec3 view ) {
	vec3 ax = dFdx( at ), ay = dFdy( at );
	float size = max( length( ax ), length( ay ) ), fine = 1.0 - smoothstep( 0.002, 0.006, size );
	float h = lidHeight( at, fine ), hx = lidHeight( at + ax, fine ) - h, hy = lidHeight( at + ay, fine ) - h;
	vec3 px = dFdx( view ), py = dFdy( view );
	vec3 r1 = cross( py, n ), r2 = cross( n, px );
	float det = dot( px, r1 );
	// heights are in the file's units, the view in the page's: their ratio is that of the two steps
	float unit = length( px ) / max( length( ax ), 1e-9 ) * ( 1.0 - smoothstep( 0.006, 0.014, size ) );
	return normalize( abs( det ) * n - sign( det ) * unit * ( hx * r1 + hy * r2 ) );
}
`;

function lidMaterial(m, uniforms) {
  const material = new MeshStandardMaterial({ name: 'dogLids', vertexColors: true, roughness: 0.4, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 eyeLook;\nuniform vec4 uShut;\nvarying float vWet;\nvarying vec3 vLidAt;\n${LID_TURN}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n\tvec2 lidShut = position.z > 0.0 ? uShut.xy : uShut.zw;\n\tfloat lidA = dogLidAngle( eyeLook.x, lidShut );\n\t// a lid that opens wider than at rest stays shut at the corners\n\tif ( ( eyeLook.x > 0.0 ? lidShut.x : lidShut.y ) < 0.0 ) lidA *= eyeLook.z;\n\tobjectNormal = dogLidTurn( objectNormal, lidA * eyeLook.z, position.z );')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvWet = eyeLook.y;\n\tvLidAt = position;\n\tvec3 lidC = vec3( ${f(m.C[0])}, ${f(m.C[1])}, position.z > 0.0 ? ${f(m.C[2])} : ${f(-m.C[2])} );\n\ttransformed = lidC + dogLidTurn( transformed - lidC, lidA, position.z );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vWet;\nvarying vec3 vLidAt;\n${NOISE}${GRAIN}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.82, 0.36, vWet );')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n\tmaterial.specularColor *= mix( 0.12, 0.55, vWet );\n\tmaterial.specularColorBlended *= mix( 0.12, 0.55, vWet );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\t// brow and cheek keep half of the sky from the lids\n\treflectedLight.indirectDiffuse *= 0.6;\n\treflectedLight.indirectSpecular *= 0.35;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tnormal = lidGrain( normal, vLidAt, - vViewPosition );\n\tnonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => 'dogLids';
  return material;
}

// The turn of a lid about the line from corner to corner: shared with the coat, whose hair on the lids goes along.
export const LID_TURN = /* glsl */ `
float dogLidAngle( float w, vec2 shut ) { return ( w > 0.0 ? - shut.x * ${f(EYE.shut[0] * DEG)} : - shut.y * ${f(EYE.shut[1] * DEG)} ) * w; }
vec3 dogLidTurn( vec3 v, float a, float side ) {
	vec3 k = vec3( - 0.309017, 0.0, side > 0.0 ? 0.951057 : - 0.951057 );
	float s = side > 0.0 ? sin( a ) : - sin( a );
	float c = cos( a );
	return v * c + cross( k, v ) * s + k * dot( k, v ) * ( 1.0 - c );
}
`;

// meta: the eye block that goes with the head's data file. The group belongs in the file's frame, where the strands of her head are.
export function createEyes(meta) {
  const m = meta;
  const group = new Group();
  group.name = 'dogEyes';
  const texture = irisTexture();
  const ball = ballGeometry();
  const shut = new Vector4(0, 0, 0, 0);
  const lids = lidMaterial(m, { uShut: { value: shut } });
  const eyes = [1, -1].map((side) => {
    const material = ballMaterial(m);
    const u = {
      uIris: { value: texture }, uPupil: { value: EYE.pupil }, uEye: { value: new Vector4(side, 0, 0, 0) }, uBallToHead: { value: new Matrix3() }, uEyeCamera: { value: new Vector3(0, 0, 5) },
    };
    material.userData.uniforms = u;
    const mesh = new Mesh(ball, material);
    mesh.name = side > 0 ? 'eyeR' : 'eyeL';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const rim = new Mesh(lidGeometry(m, side), lids);
    rim.name = side > 0 ? 'lidsR' : 'lidsL';
    rim.receiveShadow = true;
    group.add(mesh, rim);
    return { side, mesh, rim, u, material };
  });
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  const at = new Vector3();
  const cam = new Vector3();

  // gaze: [yaw to her right, pitch up] in radians from straight ahead; blink: [right, left], 0 open to 1 shut; soft: 0 alert to 1 content; pupil: its
  // share of the iris; camera: the eye point in the file's frame
  function update({ gaze = null, blink = null, soft = 0.3, pupil = null, camera = null } = {}) {
    const yaw = gaze ? gaze[0] : 0;
    const pitch = gaze ? gaze[1] : 0;
    // the upper lid rides on the ball: it rises and falls with her gaze; the lower one follows less, and lifts when she is content
    const deg = pitch / DEG;
    const upper = Math.min(0.6, Math.max(-0.08, ((EYE.level - deg) * EYE.follow + 5 * soft) / EYE.shut[0]));
    const lower = Math.min(0.8, Math.max(-0.7, deg < 0 ? deg * 0.035 : 0) + 0.4 * soft);
    const right = blink ? blink[0] : 0;
    const left = blink ? blink[1] : 0;
    shut.set(lerp(upper, 1, right), lerp(lower, 1, right), lerp(upper, 1, left), lerp(lower, 1, left));
    for (const e of eyes) {
      const turn = yaw + e.side * EYE.outward * DEG;
      z.set(Math.cos(pitch) * Math.cos(turn), Math.sin(pitch), Math.cos(pitch) * Math.sin(turn));
      x.set(0, 1, 0).cross(z).normalize();
      y.crossVectors(z, x);
      at.set(m.C[0], m.C[1], m.C[2] * e.side);
      e.mesh.matrix.makeBasis(x, y, z).setPosition(at);
      e.mesh.matrixWorldNeedsUpdate = true;
      e.u.uBallToHead.value.setFromMatrix4(e.mesh.matrix);
      e.u.uPupil.value = pupil === null ? EYE.pupil : pupil;
      e.u.uEye.value.set(e.side, e.side > 0 ? shut.x : shut.z, e.side > 0 ? shut.y : shut.w, 0);
      if (camera) {
        cam.copy(camera).sub(at);
        e.u.uEyeCamera.value.set(cam.dot(x), cam.dot(y), cam.dot(z));
      }
    }
  }
  update();

  // hands the renderer its buffers, picture and programs back; they are sent again at the next draw
  function release() {
    ball.dispose();
    texture.dispose();
    lids.dispose();
    for (const e of eyes) {
      e.material.dispose();
      e.rim.geometry.dispose();
    }
  }
  return { group, eyes, lids, materials: [...eyes.map((e) => e.material), lids], shut, update, release };
}

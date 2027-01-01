// Owner: fiona strands. The picture of her own coat, the pelt: it lies over the front of her head as if it were printed on her hairs. A strand shows
// what the pelt has where the line of sight through it meets the outermost hair, so whatever layer a strand lies in, her tufts, streaks, gaps and
// freckles stand as sharp as they are in the picture, and at her outline they fall apart into hairs of the right colours.

import { HEAD, headPlace, jawTurn } from './strand-head.js';

export const PELT = {
  // texels a side for each tier, and the file beside the dog modules
  size: { desktop: 1536, phone: 1536, low: 768 },
  file: (size) => `pelt-${size}.webp`,
  // The point inside her head that the picture is thrown from (the file's frame, eye spacings) and how far up its middle looks (degrees). Seen from
  // there no part of her face hides another, and equal shares of what is seen get equal shares of the picture
  at: [-0.15, -0.25, 0],
  tilt: 25,
  // The picture holds what her coat shows in a light this strong (times white, over the 0.6 of the tone curve), not how much light it sends back: so
  // any other light changes its numbers nearly along a straight line. Three of them, and how much light a hair sends back that shows as each
  light: 2.8,
  shows: [0.08, 0.45, 0.9],
  sends: [0.01184, 0.08283, 0.3348],
  // how far one hair of it may differ from the next in light and dark, and how much is left of the hairs made up where it is not known how hers lie
  vary: 0.16,
  hairs: 0.4,
  // the tan hair of her cheeks is black at its base (strands.js, cheek): how much of its light it loses where one looks along it from behind
  cheek: 0.7,
  // The first corner of the picture, which no direction falls into, holds how far the outermost hair lies from the point in every direction: its share
  // of a side, what black and white stand for there (eye spacings), how far off a strand is taken to lie at most and how flat a sight is followed
  deep: { corner: 1 / 8, from: 0.45, to: 1.25, most: 0.04, flat: 0.3 },
};

const TILT = (PELT.tilt * Math.PI) / 180;

// Where the picture lies on a figure, for peltAt and for the shader: the point it is thrown from and the turn of its frame at the rest pose (at: x, y,
// cosine, sine; z is 0), what shuts the jaw that hangs open in the bind pose (shut: cosine, sine, x, y) and the jaw's bone.
export function peltPlace(meta, skeleton) {
  const { c, s, at, unit } = headPlace(meta);
  const a = TILT;
  const [x, y] = PELT.at;
  return {
    at: [at[0] + unit * (c * x - s * y), at[1] + unit * (s * x + c * y), c * Math.cos(a) - s * Math.sin(a), s * Math.cos(a) + c * Math.sin(a)],
    shut: jawTurn(skeleton).turn,
    jaw: skeleton.index.jaw,
  };
}

// A place of her head in the bind space -> its place in the picture, 0 to 1 from its left and from its top; jaw: the jaw's share in it. The same as
// peltLie( peltFrom( p, jaw ) ) of the shader.
export function peltAt(place, p, jaw, out) {
  const [cx, cy, c, s] = place.at;
  const [jc, js, tx, ty] = place.shut;
  const m = 1 - jaw + jaw * jc;
  const o = jaw * js;
  const dx = m * p[0] - o * p[1] + jaw * tx - cx;
  const dy = o * p[0] + m * p[1] + jaw * ty - cy;
  const x = c * dx + s * dy;
  const y = c * dy - s * dx;
  const r = Math.sqrt(x * x + y * y + p[2] * p[2]);
  const k = 0.5 / Math.sqrt(Math.max(2 * r * (r + x), 1e-9));
  out[0] = 0.5 - k * p[2];
  out[1] = 0.5 - k * y;
  return out;
}

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : x.toPrecision(9));
const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;

// What of the parabola through the three values belongs to each: [without, times the value, times its square].
const LAGRANGE = PELT.shows.map((x, i) => {
  const [a, b] = PELT.shows.filter((_, k) => k !== i);
  const w = 1 / ((x - a) * (x - b));
  return [a * b * w, -(a + b) * w, w];
});
const part = (k) => v3(LAGRANGE.map((l) => l[k]));

export const PELT_PARS = `
uniform sampler2D uPelt;
uniform vec4 uPeltAt;
uniform vec4 uPeltShut;
uniform float uPeltJaw;
// a direction at her head (bind space) in the frame of the picture, x ahead; jaw: the jaw's share in the place
vec3 peltTurn( vec3 d, float jaw ) {
	d.xy = mat2( 1.0 - jaw + jaw * uPeltShut.x, jaw * uPeltShut.y, - jaw * uPeltShut.y, 1.0 - jaw + jaw * uPeltShut.x ) * d.xy;
	return vec3( uPeltAt.z * d.x + uPeltAt.w * d.y, uPeltAt.z * d.y - uPeltAt.w * d.x, d.z );
}
// a place of her head (bind space), from the point the picture is thrown from
vec3 peltFrom( vec3 p, float jaw ) {
	p.xy = mat2( 1.0 - jaw + jaw * uPeltShut.x, jaw * uPeltShut.y, - jaw * uPeltShut.y, 1.0 - jaw + jaw * uPeltShut.x ) * p.xy + jaw * uPeltShut.zw - uPeltAt.xy;
	return vec3( uPeltAt.z * p.x + uPeltAt.w * p.y, uPeltAt.z * p.y - uPeltAt.w * p.x, p.z );
}
// and back from there to the file's own frame, whose origin lies between her pupils (still in metres; z stays)
vec2 peltBack( vec2 q ) { return vec2( ${f(Math.cos(TILT))} * q.x - ${f(Math.sin(TILT))} * q.y, ${f(Math.sin(TILT))} * q.x + ${f(Math.cos(TILT))} * q.y ) + vec2( ${f(PELT.at[0] * HEAD.unit)}, ${f(PELT.at[1] * HEAD.unit)} ); }
// where that lies in the picture
vec2 peltLie( vec3 q ) {
	float r = length( q );
	return 0.5 - q.zy * ( 0.5 / sqrt( max( 2.0 * r * ( r + q.x ), 1.0e-9 ) ) );
}
// how high a place lies over the outermost hair, whose face looks along n
float peltHigh( vec3 q, vec2 at, vec3 n ) {
	float r = length( q );
	float deep = textureLod( uPelt, at * ${f(PELT.deep.corner)}, 1.0 ).g * ${f((PELT.deep.to - PELT.deep.from) * HEAD.unit)} + ${f(PELT.deep.from * HEAD.unit)};
	return clamp( ( r - deep ) * dot( q, n ) / r, ${f(-PELT.deep.most * HEAD.unit)}, ${f(PELT.deep.most * HEAD.unit)} );
}
// how much light a hair sends back that the picture has as c
vec3 peltSends( vec3 c ) {
	c = clamp( c, 0.02, 0.97 );
	vec3 e = c * c;
	e *= e;
	return exp( - 3.02424 + 0.651504 * log( c ) + c * ( 3.35493 - 2.24655 * c ) + 1.88 * e * e );
}
const vec3 PELT_SENDS = ${v3(PELT.sends)};
// a parabola through what three values of the picture show as here (the columns): what stands for itself, goes with the value, with its square
mat3 peltShown( mat3 shown ) { return shown * mat3( ${part(0)}, ${part(1)}, ${part(2)} ); }
`;

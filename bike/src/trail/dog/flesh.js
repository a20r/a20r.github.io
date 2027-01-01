// Owner: fiona gait. Her flesh, in the vertex shader of everything that is skinned to her bones (skin, strands): a limb's skin rides over
// the ribs and the loin instead of passing through them, and the big muscle bodies swell as they work. No texture, no draw call, no program:
// a few lines in the programs that are there, and one uniform of twelve numbers (skeleton.js pose.flesh).

import { BONES, DIMS } from './skeleton.js';

const at = (name) => BONES.findIndex((b) => b.name === name);
// Metres, in the bind pose. ribs, loin: the forms a limb lies on, each its middle and its half lengths in the space of its bone;
// proud: how far over the form the inside of a limb lies and how much farther its outside, as shares of the form's half width, and the
// distances from her middle line (m) between which a limb's skin goes from its inside to its outside. swell: m a muscle body rises at full work; bodies: middle and reach of each
// full: m the thigh's outer face stands out at rest, and round: m its reach, a round haunch and no flat blade from behind. back: her back along its length rounds up
// where she gathers and hollows where she stretches (pose.flesh 10 and 11): the middle of it, its reach and the most it moves (m), and the
// heights between which a leg is left out
export const FLESH = {
  ribs: { bone: 'chest', at: [0.07, 0.252, 0], half: [0.118, 0.09, 0.074] },
  loin: { bone: 'loin', at: [-0.052, 0.262, 0], half: [0.108, 0.08, 0.06] },
  full: 0.012,
  round: 0.05,
  back: { at: 0.01, reach: 0.115, most: 0.015, low: [0.11, 0.2] },
  proud: [-0.1, 0.03, 0.028, 0.068],
  // moved: m a point has moved against the trunk from which, and by which, it is laid on it; edge: shares of the form's outline between which it keeps its own shape again
  moved: [0.012, 0.06],
  edge: [0.55, 0.97],
  swell: 0.0055,
  bodies: {
    shoulder: [0.132, 0.272, 0.068, 0.036],
    arm: [0.128, 0.198, 0.068, 0.03],
    haunch: [-0.128, 0.268, 0.056, 0.036],
    thigh: [-0.112, 0.188, 0.06, 0.04],
    loin: [-0.045, 0.322, 0.026, 0.05],
    belly: [-0.02, 0.195, 0.0, 0.055],
    ribs: [0.03, 0.235, 0.055, 0.07],
  },
};

const f = (x) => {
  const t = String(+x.toFixed(5));
  return /[.e]/.test(t) ? t : t + '.0';
};
const v3 = (a) => `vec3( ${f(a[0])}, ${f(a[1])}, ${f(a[2])} )`;
const body = (name, drive, sign = 1) => {
  const b = FLESH.bodies[name];
  return `${sign < 0 ? '-' : '+'} ${drive} * exp( - dogSq( b - ${v3(b)} ) * ${f(1 / (b[3] * b[3]))} )`;
};
const legs = (a, b) => `step( vec4( ${f(a - 0.5)} ), skinIndex ) * step( skinIndex, vec4( ${f(b + 0.5)} ) )`;

// after #include <skinning_pars_vertex>
export const FLESH_PARS = `
uniform vec4 uDogFlesh[ 3 ];
vec3 dogLie;
float dogLaid;
float dogLimb;
float dogSq( vec3 v ) { return dot( v, v ); }
// Where the pose has carried a limb's skin over a form of the trunk, seen from her side, it is laid on that form: the inside of the limb
// next to it, the outside a little over it. Skin that has not moved against the trunk keeps its shape, as does skin near the form's outline.
vec3 dogRide( vec3 p, vec3 bind, mat4 m, vec3 c, vec3 r ) {
	// a bone's matrix takes the bind pose to the world, her size with it: the point goes to the world, then back to where the form was made
	vec3 q = transpose( mat3( m ) ) * ( ( modelMatrix * vec4( p, 1.0 ) ).xyz - m[ 3 ].xyz ) / dogSq( m[ 0 ].xyz );
	vec3 u = ( q - c ) / r;
	float rho = dot( u.xy, u.xy );
	if ( rho >= 1.0 ) return p;
	float over = sqrt( 1.0 - rho );
	float lie = over + ${f(FLESH.proud[0])} + ${f(FLESH.proud[1])} * smoothstep( ${f(FLESH.proud[2])}, ${f(FLESH.proud[3])}, abs( bind.z ) );
	float laid = smoothstep( ${f(FLESH.moved[0])}, ${f(FLESH.moved[1])}, length( q - bind ) ) * ( 1.0 - smoothstep( ${f(FLESH.edge[0])}, ${f(FLESH.edge[1])}, sqrt( rho ) ) );
	float side = bind.z < 0.0 ? -1.0 : 1.0;
	u.z = side * mix( abs( u.z ), lie, laid );
	// skin that has moved over the form is lit as the form is: a limb's own faces, turned up by the pose, would catch the sun on her flank
	float lit = smoothstep( ${f(FLESH.moved[0])}, ${f(FLESH.moved[1])}, length( q - bind ) ) * ( 1.0 - smoothstep( 0.88, 1.0, sqrt( rho ) ) );
	if ( lit > dogLaid ) {
		dogLaid = lit;
		dogLie = mat3( bindMatrixInverse ) * ( mat3( m ) * normalize( vec3( u.xy, side * over ) / r ) );
	}
	return ( bindMatrixInverse * ( m * vec4( c + u * r, 1.0 ) ) ).xyz;
}
vec3 dogFlesh( vec3 p, vec3 bind, vec3 n ) {
	dogLaid = 0.0;
	dogLie = n;
	float fore = dot( skinWeight, ${legs(at('upperArmL'), at('frontPawR'))} + ${legs(at('scapulaL'), at('frontToesR'))} );
	float hind = dot( skinWeight, ${legs(at('thighL'), at('hindPawR'))} + ${legs(at('hindToesL'), at('hindToesR'))} );
	if ( fore > 0.01 ) p = mix( p, dogRide( p, bind, getBoneMatrix( ${f(at(FLESH.ribs.bone))} ), ${v3(FLESH.ribs.at)}, ${v3(FLESH.ribs.half)} ), smoothstep( 0.0, 0.5, fore ) );
	if ( hind > 0.01 ) p = mix( p, dogRide( p, bind, getBoneMatrix( ${f(at(FLESH.loin.bone))} ), ${v3(FLESH.loin.at)}, ${v3(FLESH.loin.half)} ), smoothstep( 0.0, 0.5, hind ) );
	dogLimb = smoothstep( 0.0, 0.5, fore + hind );
	dogLaid *= dogLimb;
	// the muscle bodies of her own side, then the loin's and the belly's, which draws in and her ribs with it: under 0 they go out, with her breath
	vec4 w = bind.z < 0.0 ? uDogFlesh[ 0 ] : uDogFlesh[ 1 ];
	vec3 b = vec3( bind.xy, abs( bind.z ) );
	float rise = 0.0 ${body('shoulder', 'w.x')} ${body('arm', 'w.y')} ${body('haunch', 'w.z')} ${body('thigh', 'w.w')} ${body('loin', 'uDogFlesh[ 2 ].x')} ${body('belly', '0.6 * uDogFlesh[ 2 ].y', -1)} ${body('ribs', '0.5 * uDogFlesh[ 2 ].y', -1)};
	// her back rounds and hollows as one curve: ribs, loin and belly go with it, and what of a leg is near the ground does not
	float along = ( bind.x - ${f(FLESH.back.at)} ) * ${f(1 / FLESH.back.reach)};
	p.y += ${f(FLESH.back.most)} * ( uDogFlesh[ 2 ].z - uDogFlesh[ 2 ].w ) * exp( - along * along ) * smoothstep( ${f(FLESH.back.low[0])}, ${f(FLESH.back.low[1])}, bind.y );
	// the thigh's outer face stands out from her side, hair and all: along its own normal a tuft would leave the skin
	p.z += ( bind.z < 0.0 ? -1.0 : 1.0 ) * ${f(FLESH.full)} * exp( - dogSq( b - ${v3(FLESH.bodies.thigh)} ) * ${f(1 / (FLESH.round * FLESH.round))} );
	return p + normalize( n ) * ( ${f(FLESH.swell)} * rise );
}
`;
// after #include <skinning_vertex>, in a program whose vertices are the skin's own: the place, and the normal of skin that lies on the trunk
export const FLESH_VERTEX = `
	transformed = dogFlesh( transformed, position, objectNormal );
	objectNormal = normalize( mix( objectNormal, dogLie, dogLaid ) );
#ifndef FLAT_SHADED
	vNormal = normalize( mix( vNormal, normalize( normalMatrix * dogLie ), dogLaid ) );
#endif
`;
export const fleshUniform = () => ({ value: new Float32Array(12) });
// DIMS is read so that a change of her build is a change here too
export const FLESH_BUILD = DIMS.height;

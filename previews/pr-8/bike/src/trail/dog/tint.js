// Owner: fiona strands. The golden light of the woods and the grade of their pictures turn a black into a brown. What is black on her keeps its hue
// there, as the eye that looks at her would see it: a piece for the shaders of all she wears. The trail is told by its fog, which the studio has not.
// And she is shown as a camera set for her face takes her: a little more light than the scene has, and what is white near the white of the screen.

export const TINT = {
  light: 0.5, // of the hue of the light that a black shows
  open: [1.4, 1.1], // times the light of the scene: in the studio, on the trail
  white: [1.7, 0.05, 0.4], // how steeply her white nears the screen's; from which brightness on, and from which in full
};

const f = (x) => { const s = String(x); return s.includes('.') ? s : `${s}.0`; };

// raw: the colour before the tone curve; shown: what the curve made of it; dark: 0 to 1, how black the thing is
export const TINT_PARS = /* glsl */ `
vec3 dogOpen( vec3 light ) {
#ifdef FOG_EXP2
	return light * ${f(TINT.open[1])};
#else
	return light * ${f(TINT.open[0])};
#endif
}
vec3 dogTint( vec3 raw, vec3 shown, float dark ) {
#ifdef FOG_EXP2
	const vec3 y = vec3( 0.2126, 0.7152, 0.0722 );
	vec3 hue = mix( vec3( 1.0 ), raw / max( dot( raw, y ), 1.0e-5 ), ${f(TINT.light)} );
	// and none of it is blue
	hue.b = min( hue.b, 0.96 * hue.r );
	hue /= dot( hue, y );
	shown = mix( shown, hue * dot( shown, y ), clamp( dark, 0.0, 1.0 ) );
#endif
	float bright = clamp( dot( shown, vec3( 0.2126, 0.7152, 0.0722 ) ), 1.0e-4, 1.0 );
	float print = mix( bright, 1.0 - pow( 1.0 - bright, ${f(TINT.white[0])} ), smoothstep( ${f(TINT.white[1])}, ${f(TINT.white[2])}, bright ) );
	return min( shown * ( print / bright ), vec3( 1.0 ) );
}
`;

// A fragment shader of three's own with that step after its tone curve; dark: the expression for it, in the scope of main.
export const tinted = (text, dark) => text
  .replace('#include <common>', () => `#include <common>\n${TINT_PARS}`)
  .replace('#include <tonemapping_fragment>', () => `\tvec3 dogRaw = gl_FragColor.rgb = dogOpen( gl_FragColor.rgb );\n#include <tonemapping_fragment>\n\tgl_FragColor.rgb = dogTint( dogRaw, gl_FragColor.rgb, ${dark} );`);

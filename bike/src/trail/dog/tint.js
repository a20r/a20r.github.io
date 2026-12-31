// Owner: fiona strands. The golden light of the woods and the grade of their pictures turn a black into a brown. What is black on her keeps its hue
// there, as the eye that looks at her would see it: a piece for the shaders of all she wears. The trail is told by its fog, which the studio has not.

export const TINT = {
  light: 0.5, // of the hue of the light that a black shows
};

const f = (x) => { const s = String(x); return s.includes('.') ? s : `${s}.0`; };

// raw: the colour before the tone curve; shown: what the curve made of it; dark: 0 to 1, how black the thing is
export const TINT_PARS = /* glsl */ `
vec3 dogTint( vec3 raw, vec3 shown, float dark ) {
#ifdef FOG_EXP2
	const vec3 y = vec3( 0.2126, 0.7152, 0.0722 );
	vec3 hue = mix( vec3( 1.0 ), raw / max( dot( raw, y ), 1.0e-5 ), ${f(TINT.light)} );
	// and none of it is blue
	hue.b = min( hue.b, 0.96 * hue.r );
	hue /= dot( hue, y );
	shown = mix( shown, hue * dot( shown, y ), clamp( dark, 0.0, 1.0 ) );
#endif
	return shown;
}
`;

// A fragment shader of three's own with that step after its tone curve; dark: the expression for it, in the scope of main.
export const tinted = (text, dark) => text
  .replace('#include <common>', () => `#include <common>\n${TINT_PARS}`)
  .replace('#include <tonemapping_fragment>', () => `\tvec3 dogRaw = gl_FragColor.rgb;\n#include <tonemapping_fragment>\n\tgl_FragColor.rgb = dogTint( dogRaw, gl_FragColor.rgb, ${dark} );`);

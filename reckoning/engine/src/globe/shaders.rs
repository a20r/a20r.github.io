//! GLSL for the globe. Every shader works in device pixels with y up and writes premultiplied alpha.
//! uGlobe is (centre x, centre y, radius, unused) and uPx is (2 / width, 2 / height) of the drawing buffer.

/// Limb darkening and the rim line, shared by the ocean and the land so both fills meet the limb alike.
const SURFACE: &str = "
uniform vec4 uGlobe;
uniform vec3 uShade;
uniform vec3 uLimb;
uniform vec4 uRim;
uniform float uRimHalf;
vec3 surface(vec3 c, float dist) {
  float d = clamp((dist / uGlobe.z - uLimb.x) / (1.0 - uLimb.x), 0.0, 1.0);
  c = mix(c, uShade, uLimb.y * pow(d, uLimb.z));
  float rim = uRim.a * clamp(uRimHalf + 0.5 - abs(dist - (uGlobe.z - uRimHalf)), 0.0, 1.0);
  return mix(c, uRim.rgb, rim);
}
";

const HEAD: &str = "#version 300 es
precision highp float;
";

pub const FILL_VERT: &str = "#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat3 uView;
uniform vec4 uGlobe;
uniform vec2 uPx;
out float vZ;
void main() {
  vec3 v = uView * aPos;
  vZ = v.z;
  gl_Position = vec4((uGlobe.xy + v.xy * uGlobe.z) * uPx - 1.0, 0.0, 1.0);
}";

// Triangles that straddle the limb are cut per fragment, so no depth buffer is needed.
const FILL_MAIN: &str = "
in float vZ;
uniform vec3 uColor;
out vec4 o;
void main() {
  if (vZ < 0.0) discard;
  float dist = length(gl_FragCoord.xy - uGlobe.xy);
  float cov = clamp(uGlobe.z - dist + 0.5, 0.0, 1.0);
  o = vec4(surface(uColor, dist) * cov, cov);
}";

/// A screen rectangle given by uRect (x0, y0, x1, y1).
pub const RECT_VERT: &str = "#version 300 es
layout(location = 0) in vec2 aCorner;
uniform vec4 uRect;
uniform vec2 uPx;
void main() {
  gl_Position = vec4(mix(uRect.xy, uRect.zw, aCorner) * uPx - 1.0, 0.0, 1.0);
}";

// The disc is analytic, so the limb is exact at every zoom. The halo is the only thing outside it.
const OCEAN_MAIN: &str = "
uniform vec3 uColor;
uniform vec4 uHalo;
uniform float uHaloReach;
out vec4 o;
void main() {
  float dist = length(gl_FragCoord.xy - uGlobe.xy);
  float cov = clamp(uGlobe.z - dist + 0.5, 0.0, 1.0);
  float halo = uHalo.a * clamp(1.0 - (dist - uGlobe.z) / (uGlobe.z * (uHaloReach - 1.0)), 0.0, 1.0) * (1.0 - cov);
  if (cov + halo <= 0.002) discard;
  o = vec4(surface(uColor, min(dist, uGlobe.z)) * cov + uHalo.rgb * halo, cov + halo);
}";

/// One instance per segment: a quad along the projected segment, widened in screen space.
/// uPole is the on-screen gap between neighbouring meridians at the equator, or 0 for lines that never crowd.
pub const LINE_VERT: &str = "#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aA;
layout(location = 2) in vec3 aB;
uniform mat3 uView;
uniform vec4 uGlobe;
uniform vec2 uPx;
uniform float uHalf;
uniform float uPole;
out float vAcross;
out float vZ;
out float vT;
out float vFade;
void main() {
  vec3 a = uView * aA;
  vec3 b = uView * aB;
  vAcross = 0.0;
  vZ = -1.0;
  vT = 0.0;
  vFade = 1.0;
  if (max(a.z, b.z) < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 d = (b.xy - a.xy) * uGlobe.z;
  float len = length(d);
  vec2 t = len > 1e-5 ? d / len : vec2(1.0, 0.0);
  float reach = uHalf + 1.0;
  vec2 p = mix(a.xy, b.xy, aCorner.x) * uGlobe.z + vec2(-t.y, t.x) * (aCorner.y * reach);
  vAcross = aCorner.y * reach;
  vZ = mix(a.z, b.z, aCorner.x);
  vT = float(gl_InstanceID) + aCorner.x;
  if (uPole > 0.0) {
    float y = mix(aA.y, aB.y, aCorner.x);
    vFade = smoothstep(3.0, 9.0, uPole * sqrt(max(0.0, 1.0 - y * y)));
  }
  gl_Position = vec4((uGlobe.xy + p) * uPx - 1.0, 0.0, 1.0);
}";

// Coverage is a one pixel feather either side of the stroke, which keeps thin lines steady while dragging.
pub const LINE_FRAG: &str = "#version 300 es
precision highp float;
in float vAcross;
in float vZ;
in float vT;
in float vFade;
uniform vec4 uColor;
uniform float uHalf;
uniform vec2 uFade;
uniform float uCut;
out vec4 o;
void main() {
  float a = uColor.a * clamp(uHalf + 0.5 - abs(vAcross), 0.0, 1.0) * smoothstep(uFade.x, uFade.y, vZ) * vFade;
  if (vT > uCut || a <= 0.002) discard;
  o = vec4(uColor.rgb * a, a);
}";

// The surface normal is rebuilt from the pixel, so the circle is exact at any size and clips at the limb.
pub const AREA_FRAG: &str = "#version 300 es
precision highp float;
uniform vec4 uGlobe;
uniform vec3 uCentre;
uniform vec3 uE1;
uniform vec3 uE2;
uniform float uChord;
uniform vec4 uFill;
uniform vec4 uLine;
uniform vec4 uCasing;
uniform vec3 uDash;
uniform vec2 uHalf;
uniform vec2 uFade;
out vec4 o;
void main() {
  vec2 s = (gl_FragCoord.xy - uGlobe.xy) / uGlobe.z;
  float rr = dot(s, s);
  if (rr >= 1.0) discard;
  float z = sqrt(1.0 - rr);
  vec3 d = vec3(s, z) - uCentre;
  float ch = length(d);
  float zs = max(z, 1e-4);
  vec2 g = vec2(d.x - d.z * s.x / zs, d.y - d.z * s.y / zs) / (uGlobe.z * max(ch, 1e-9));
  float sd = (ch - uChord) / max(length(g), 1e-9);
  float limb = clamp((1.0 - sqrt(rr)) * uGlobe.z + 0.5, 0.0, 1.0);
  float fade = smoothstep(uFade.x, uFade.y, z);
  float fill = uFill.a * clamp(0.5 - sd, 0.0, 1.0) * limb;
  float casing = uCasing.a * clamp(uHalf.y + 0.5 - abs(sd), 0.0, 1.0) * fade;
  float q = abs(fract(atan(dot(d, uE2), dot(d, uE1)) * 0.15915494 * uDash.x) - 0.5);
  float dash = clamp((uDash.y * 0.5 - q) * uDash.z + 0.5, 0.0, 1.0);
  float line = uLine.a * clamp(uHalf.x + 0.5 - abs(sd), 0.0, 1.0) * dash * fade;
  vec4 acc = vec4(uFill.rgb * fill, fill);
  acc = acc * (1.0 - casing) + vec4(uCasing.rgb, 1.0) * casing;
  acc = acc * (1.0 - line) + vec4(uLine.rgb, 1.0) * line;
  if (acc.a <= 0.002) discard;
  o = acc;
}";

/// A square of half size uMarker.z around uMarker.xy. vP is the offset from the centre.
pub const MARKER_VERT: &str = "#version 300 es
layout(location = 0) in vec2 aCorner;
uniform vec3 uMarker;
uniform vec2 uPx;
out vec2 vP;
void main() {
  vP = (aCorner * 2.0 - 1.0) * uMarker.z;
  gl_Position = vec4((uMarker.xy + vP) * uPx - 1.0, 0.0, 1.0);
}";

// Markers are signed distance shapes, so they stay sharp at any pixel ratio and scale.
pub const MARKER_FRAG: &str = "#version 300 es
precision highp float;
in vec2 vP;
uniform int uKind;
uniform float uUnit;
uniform float uAlpha;
uniform vec4 uDims;
uniform vec3 uInk;
uniform vec3 uPaper;
uniform vec3 uSignal;
out vec4 o;
vec4 over(vec4 acc, vec3 c, float sd) {
  float a = clamp(0.5 - sd, 0.0, 1.0);
  return acc * (1.0 - a) + vec4(c, 1.0) * a;
}
void main() {
  vec4 acc = vec4(0.0);
  vec4 dims = uDims * uUnit;
  float r = length(vP);
  if (uKind == 0) {
    acc = over(acc, uInk, r - dims.x);
    acc = over(acc, uPaper, abs(r - dims.y) - dims.z);
    acc = over(acc, uPaper, r - dims.w);
  } else if (uKind == 1) {
    float m = (abs(vP.x) + abs(vP.y)) * 0.70710678;
    acc = over(acc, uInk, m - dims.x * 0.70710678);
    acc = over(acc, uPaper, m - dims.y * 0.70710678);
    acc = over(acc, uSignal, m - dims.z * 0.70710678);
    acc = over(acc, uInk, r - dims.w);
  } else {
    acc = over(acc, uSignal, abs(r - dims.x) - dims.y);
  }
  acc *= uAlpha;
  if (acc.a <= 0.002) discard;
  o = acc;
}";

pub fn fill_frag() -> String {
    [HEAD, SURFACE, FILL_MAIN].concat()
}

pub fn ocean_frag() -> String {
    [HEAD, SURFACE, OCEAN_MAIN].concat()
}

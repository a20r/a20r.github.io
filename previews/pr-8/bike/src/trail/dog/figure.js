// Owner: fiona look. Fiona as one skinned mesh in one material: the bones of skeleton.js, the surfaces of shape.js, her coat painted
// per pixel from where each point lay in the bind pose, so the patches keep soft hairy edges at any size and stay put as she moves.

import { Bone, BufferAttribute, BufferGeometry, Group, MeshStandardMaterial, Skeleton, SkinnedMesh } from 'three';
import { buildShapeSteps, eyeBall, eyeFrame, EYE, LIN, PART, TONES } from './shape.js';

const HIDDEN = 1e-4; // the tongue's scale when it is drawn in: its triangles fold to a point inside the mouth

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(6)));
const v3 = (a) => `vec3( ${a.map(f).join(', ')} )`;

const PARS = `
varying vec4 vDogLook;
varying vec3 vDogBind;
varying vec3 vDogFlow;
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
	float wavy = dogNoise( q * 120.0 + f * s * 26.0 + bend ) + 0.45 * wave * sleek * sin( p.y * 480.0 + 16.0 * bend + 11.0 * strand );
	return fine * 0.0004 * dogNoise( q * 1100.0 + f * s * 90.0 ) + lock * mix( 0.0012 * sleek, 0.0024 * wavy, wave );
}
float dogCatch = 0.0;
float dogFur = 1.0;
float dogRough = 0.9;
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
    if (l.a !== 1) text += `\tdogK *= ${f(l.a)};\n`;
    text += `\tdogC = mix( dogC, ${v3(LIN[l.tone])}, dogK );\n\tdogRough = mix( dogRough, ${f(t.r)}, dogK );\n\tdogFur = mix( dogFur, ${f(t.f)}, dogK );\n`;
  }
  return text;
}

// The eye on its cap: the lids' opening, the iris lit from below, the pupil, the upper lid's shade, a catch light.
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
		float eyeLid = length( vec2( eyeU / ${f(o[0])}, eyeV / ( eyeV > 0.0 ? ${f(o[1])} : ${f(o[2])} ) ) ) - 1.0;
		float eyeOpen = 1.0 - smoothstep( - 0.08, 0.08, eyeLid );
		float eyeR = length( vec2( eyeU, eyeV ) );
		float eyeA = dogPx + 0.0003;
		float eyeIris = 1.0 - smoothstep( ${f(EYE.iris)} - eyeA, ${f(EYE.iris)} + eyeA, eyeR );
		float eyePupil = 1.0 - smoothstep( ${f(EYE.pupil)} - eyeA, ${f(EYE.pupil)} + eyeA, eyeR );
		float eyeGlow = smoothstep( ${f(-EYE.iris)}, ${f(EYE.iris * 0.6)}, - eyeV ) * ( 1.0 - eyePupil );
		vec3 eyeC = mix( vec3( 0.05, 0.035, 0.03 ), mix( ${v3(LIN.eye)}, ${v3(LIN.amber)}, eyeGlow ), eyeIris );
		eyeC *= 1.0 - 0.92 * eyePupil;
		eyeC *= 0.45 + 0.55 * smoothstep( - 0.9, 0.3, - eyeV / ${f(o[1])} );
		dogC = mix( ${v3(LIN.lid)}, eyeC, eyeOpen );
		dogRough = mix( ${f(TONES.lid.r)}, ${f(TONES.eye.r)}, eyeOpen );
		dogFur = 0.0;
		dogCatch = eyeOpen * ( 1.0 - smoothstep( ${f(g[2] * 0.6)}, ${f(g[2])} + eyeA, length( vec2( eyeU + eyeS * ${f(g[0])}, eyeV - ${f(g[1])} ) ) ) );
`;
}

// The colour of every pixel: fur wears the coat, shaded in its creases; an ear is black; an eye is drawn; the rest keep their own.
const colourText = (coat, skeleton) => `
${coatText(coat)}
	if ( vDogLook.x > ${f(PART.eye + 0.5)} ) {
		dogC = vColor.rgb;
		dogRough = vDogLook.z;
		dogFur = 0.0;
	} else if ( vDogLook.x > ${f(PART.ear + 0.5)} ) {
${eyeText(skeleton)}
	} else {
		if ( vDogLook.x > 0.5 ) {
			dogC = ${v3(LIN.black)};
			dogRough = ${f(TONES.black.r)};
			dogFur = 1.0;
		}
		// strands: the coat is never one flat tone, and the long black hair of the ears carries silver wisps
		float dogLocks = dogNoise( furQ * 150.0 + furF * furS * 22.0 );
		float dogSeen = 1.0 - smoothstep( 0.002, 0.008, dogPx );
		dogC *= 1.0 + dogSeen * dogFur * 0.5 * ( dogLocks - 0.5 );
		dogC += ${v3(LIN.grey)} * 0.16 * dogSeen * vDogLook.y * smoothstep( 0.6, 0.85, dogLocks ) * step( 0.5, vDogLook.x );
		dogC *= vDogLook.w;
	}
	diffuseColor.rgb = dogC;
`;

// The lie of the coat as a bump from the bind-space position: fine strands along the flow everywhere there is fur, and broad waving
// locks where the coat is long. Each fades out before it is finer than a pixel.
const FUR = `
	float furWave = vDogLook.y * dogFur;
	float furFine = dogFur * ( 1.0 - smoothstep( 0.0005, 0.0018, dogPx ) );
	float furLock = dogFur * ( 0.3 + 0.7 * furWave ) * ( 1.0 - smoothstep( 0.002, 0.007, dogPx ) );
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
// Fur takes light at grazing angles, as a soft coat does; the catch light keeps the eyes alive in the shade.
const RIM = `
	float dogRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
	totalEmissiveRadiance += diffuseColor.rgb * dogFur * ( 0.12 + 0.3 * vDogLook.y ) * dogRim * dogRim * dogRim;
	totalEmissiveRadiance += vec3( 0.42 ) * dogCatch * ( 1.0 - smoothstep( 0.0008, 0.0025, dogPx ) );
`;
// Hair scatters what a smooth coat would mirror: the black keeps a soft sheen, the white almost none.
const MATTE = `
	float dogMatte = mix( 1.0, 0.28, dogFur );
	reflectedLight.directSpecular *= dogMatte;
	reflectedLight.indirectSpecular *= dogMatte;
`;

function lookOf(shader) {
  const { coat, skeleton } = this.userData.dog;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 dogLook;\nattribute vec3 dogFlow;\nvarying vec4 vDogLook;\nvarying vec3 vDogBind;\nvarying vec3 vDogFlow;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvDogLook = dogLook;\n\tvDogBind = position;\n\tvDogFlow = dogFlow;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PARS}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${colourText(coat, skeleton)}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dogRough;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FUR}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${RIM}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${MATTE}`);
}

function skinnedGeometry(shape) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(shape.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(shape.normal, 3));
  geometry.setAttribute('color', new BufferAttribute(shape.color, 3));
  geometry.setAttribute('dogLook', new BufferAttribute(shape.look, 4));
  geometry.setAttribute('dogFlow', new BufferAttribute(shape.flow, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(shape.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(shape.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(shape.index, 1));
  return geometry;
}

// The figure in steps, for the trail's pacer: yields between a few ms of building, returns what createFigure returns.
// outline: also build the coarse outline that casts her shadow (shape.js at its 'shadow' level), for createRiderShadow of bike-shadow.js.
export function* figureSteps({ skeleton, tier = 'desktop', outline = false }) {
  const t0 = performance.now();
  const shape = yield* buildShapeSteps({ skeleton, tier });
  const shadow = outline ? yield* buildShapeSteps({ skeleton, tier: 'shadow' }) : null;
  // the geometry and the bones are a few ms more: a slice of their own
  yield 1;
  const geometry = skinnedGeometry(shape);
  const material = new MeshStandardMaterial({ name: 'dogCoat', vertexColors: true, roughness: 0.9, metalness: 0 });
  material.userData.dog = { coat: shape.coat, skeleton };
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
  group.add(mesh);
  // bind at the pose the surfaces were made in
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.fromArray(shape.bind, i * 4);
  group.updateMatrixWorld(true);
  const rig = new Skeleton(bones);
  mesh.bind(rig, mesh.matrixWorld);
  for (const bone of bones) bone.quaternion.set(0, 0, 0, 1);
  group.updateMatrixWorld(true);
  const pelvis = bones[skeleton.index.pelvis];
  const tongueScale = bones[skeleton.index.tongue].scale;
  const m = group.matrix.elements;

  // Copies a pose (skeleton.js createPose) into the bones. world: where the figure's space sits in the scene (a Matrix4 or 16 numbers,
  // column major); without it the group keeps its matrix.
  function setPose(out, world = null) {
    const q = out.q;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    pelvis.position.set(out.p[0], out.p[1], out.p[2]);
    // written field by field: a number handed to a method that is not inlined is boxed on the way
    const t = HIDDEN + (1 - HIDDEN) * Math.min(1, Math.max(0, out.tongue ? out.tongue[0] : 1));
    tongueScale.x = t;
    tongueScale.y = t;
    tongueScale.z = t;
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
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    release();
  }

  const counts = {
    triangles: shape.counts.triangles,
    shadowTriangles: shadow ? shadow.counts.triangles : 0,
    vertices: shape.counts.vertices,
    parts: shape.counts.parts,
    materials: 1,
    bones: bones.length,
    buildMs: performance.now() - t0,
    shapeMs: shape.counts.ms + (shadow ? shadow.counts.ms : 0),
    longestStep: Math.max(shape.counts.longestStep, shadow ? shadow.counts.longestStep : 0),
  };
  return { group, mesh, bones, skeleton: rig, materials: [material], outline: shadow, setPose, release, dispose, counts };
}

// The same in one go.
export function createFigure(options) {
  const it = figureSteps(options);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// Owner: rider:figure. The rider as one skinned mesh in enduro kit: the bones of skeleton.js, the surfaces of shape.js, two materials
// (cloth, pads, gloves and shoes; then the helmet, its strap and the goggles) that share one program.

import { Bone, BufferAttribute, BufferGeometry, Group, Matrix4, MeshDepthMaterial, MeshStandardMaterial, Skeleton, SkinnedMesh } from 'three';
import { buildShapeSteps, HELMET, TONES } from './shape.js';

const HIDDEN = 1e-4; // the head bone's scale while the head is hidden: its triangles fold to a point and draw nothing
// The layer of the shadow proxy: the sun's shadow camera takes it once this layer is enabled on it, the view cameras never draw it.
export const SHADOW_LAYER = 7;

// Per vertex roughness and metalness, and how strongly the knit of the cloth shows in the normal: one program draws every part of the
// kit as what it is (satin shell, mirror lens, matte pads, knitted jersey). The knit is a small bump of the bind-space position, so it
// stays on the cloth as the bones move.
const KNIT = `
uniform mat4 riderHead;
uniform mat4 riderChest;
uniform mat4 riderNeck;
varying vec4 vRiderLook;
varying vec3 vRiderBind;
varying float vRiderSeam;
float riderHash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float riderNoise( vec3 x ) {
	vec3 i = floor( x );
	vec3 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( riderHash( i ), riderHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( riderHash( i + vec3( 0, 1, 0 ) ), riderHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( riderHash( i + vec3( 0, 0, 1 ) ), riderHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( riderHash( i + vec3( 0, 1, 1 ) ), riderHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// distances to an ellipsoid (radii r) and a rounded box (half sizes h, corner c) about the origin, for the helmet's openings
float riderEll( vec3 p, vec3 r ) {
	float k0 = length( p / r );
	return k0 * ( k0 - 1.0 ) / max( length( p / ( r * r ) ), 1e-6 );
}
float riderBox( vec3 p, vec3 h, float c ) {
	vec3 q = abs( p ) - h + c;
	return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 ) - c;
}
// the fine grain of the cloth: noise only, so it never lines up into a grid
float riderKnit( vec3 p ) {
	return 0.6 * riderNoise( p * 900.0 ) + 0.4 * riderNoise( p * 380.0 );
}
`;
// The jersey's dark side panels and the purple piping on their edge, from the bind-space position, so their edges stay sharp
// whatever the size of the triangles under them. The teal's own value scales the purple, so it keeps the shading of the folds.
const lin = (hex) => [16, 8, 0].map((k) => {
  const c = ((hex >> k) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const glsl = (v) => `vec3( ${v.map((x) => x.toFixed(5)).join(', ')} )`;
const SHELL = lin(TONES.shell.c);
const H = HELMET;
// The helmet's markings in head space at the bind pose: its stripe, shaded as the shell under it; on the goggles, the lens inside its
// frame, dark at the top going to copper, with a band of sky.
const lensA = lin(TONES.lens.c);
const lensB = lin(TONES.lensTop.c);
const v3 = (a) => `vec3( ${a.map((x) => x.toFixed(4)).join(', ')} )`;
const MARKS = `
	float riderLens = 0.0;
	float riderDark = 0.0;
	if ( vRiderLook.w > 1.5 ) {
		vec3 helmetP = ( riderHead * vec4( vRiderBind, 1.0 ) ).xyz;
		vec3 helmetF = fwidth( helmetP );
		float helmetA = max( max( helmetF.x, helmetF.y ), helmetF.z ) + 0.0004;
		if ( vRiderLook.w > 2.5 ) {
			// the lens: a rounded rectangle in arc and height, less a notch over the nose; the frame round it keeps the vertex colour
			vec2 lensQ = vec2( atan( helmetP.z, helmetP.x + 0.006 ) * 0.16, helmetP.y - ${H.lens[0].toFixed(4)} );
			vec2 lensE = max( abs( lensQ ) - vec2( ${(H.lens[2] - H.lens[3]).toFixed(4)}, ${(H.lens[1] - H.lens[3]).toFixed(4)} ), 0.0 );
			float lensD = length( lensE ) - ${H.lens[3].toFixed(4)};
			float lensN = length( vec2( helmetP.z / ${H.lens[5].toFixed(4)}, ( helmetP.y - ${H.lens[4].toFixed(4)} ) / ${H.lens[6].toFixed(4)} ) ) - 1.0;
			riderLens = ( 1.0 - smoothstep( - helmetA, helmetA, lensD ) ) * smoothstep( - helmetA * 30.0, helmetA * 30.0, lensN ) * step( 0.05, helmetP.x );
			float lensT = clamp( ( lensQ.y + ${H.lens[1].toFixed(4)} ) / ${(2 * H.lens[1]).toFixed(4)}, 0.0, 1.0 );
			vec3 lensC = mix( ${glsl(lensA)}, ${glsl(lensB)}, smoothstep( 0.3, 0.95, lensT ) );
			lensC += vec3( 0.42, 0.36, 0.3 ) * ( 1.0 - smoothstep( 0.0, 0.09, abs( lensT - 0.68 ) ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, lensC, riderLens );
		} else {
			float helmetShade = vColor.g / ${SHELL[1].toFixed(5)};
			float helmetW = ${H.w0.toFixed(4)} + ${H.grow.toFixed(4)} * max( 0.0, - helmetP.x );
			float helmetS = ( 1.0 - smoothstep( helmetW - helmetA, helmetW + helmetA, abs( helmetP.z ) ) )
				* ( 1.0 - smoothstep( ${H.x1.toFixed(4)} - helmetA, ${H.x1.toFixed(4)} + helmetA, helmetP.x ) )
				* smoothstep( ${H.y0.toFixed(4)} - helmetA, ${H.y0.toFixed(4)} + helmetA, helmetP.y + ${H.slope.toFixed(4)} * helmetP.x );
			diffuseColor.rgb = mix( diffuseColor.rgb, ${glsl(lin(TONES.block.c))} * min( helmetShade, 1.2 ), helmetS );
			// inside the face opening, the eye port and the vents (a pair mirrored in z): dark whatever the light, as a face deep in a helmet is
			float helmetIn = min( riderBox( helmetP - ${v3(H.face.slice(0, 3))}, ${v3(H.face.slice(3, 6))}, ${H.face[6].toFixed(4)} ),
				min( riderBox( helmetP - ${v3(H.port.slice(0, 3))}, ${v3(H.port.slice(3, 6))}, ${H.port[6].toFixed(4)} ),
					riderBox( vec3( helmetP.x, helmetP.y, abs( helmetP.z ) ) - ${v3(H.vent.slice(0, 3))}, ${v3(H.vent.slice(3, 6))}, ${H.vent[6].toFixed(4)} ) ) );
			riderDark = 1.0 - smoothstep( 0.0005, 0.0035, helmetIn );
			diffuseColor.rgb = mix( diffuseColor.rgb, ${glsl(lin(TONES.liner.c))}, riderDark );
		}
	}
`;
// The jersey's colour blocks, per pixel in the chest's space so their edges stay sharp whatever the size of the triangles under them:
// raglan sleeves a shade darker, their seam running from the collar down to the armpit front and back; dark side panels from the hem up
// to under the arm, wrapping onto the front so they slim the waist, purple piping on their front edge; a dark crew collar round the foot
// of the neck (in the neck's space), the neck above it in the helmet's shadow. The teal's own value scales the purple, so it keeps the
// shading of the folds.
const RAGLAN = [0.055, 0.7, 0.29]; // the seam's distance from the middle at the collar, its run outward per metre down, the collar's height
const PANEL = 0.13; // the side panel's width back from its front seam, metres of arc
// the collar's lower edge in the neck's space (height at the middle, rise per metre back), its height, and how far round the neck it reaches
const COLLAR = [-0.012, -0.28, 0.024, 0.095];
const PANELS = `
	if ( vRiderLook.w > 0.01 && vRiderLook.w < 1.5 ) {
		vec3 chestP = ( riderChest * vec4( vRiderBind, 1.0 ) ).xyz;
		float chestA = fwidth( chestP.y ) + 0.0004;
		float panelTrunk = smoothstep( 0.2, 0.6, vRiderLook.w );
		float panelA = fwidth( vRiderSeam ) + 0.0004;
		float panelLow = 1.0 - smoothstep( 0.15 - chestA, 0.15 + chestA, chestP.y );
		float panelSide = smoothstep( - panelA, panelA, vRiderSeam ) * ( 1.0 - smoothstep( ${PANEL.toFixed(3)} - panelA, ${PANEL.toFixed(3)} + panelA, vRiderSeam ) ) * panelLow;
		float panelPipe = ( 1.0 - smoothstep( 0.004 - panelA, 0.004 + panelA, abs( vRiderSeam + 0.004 ) ) ) * panelLow;
		// the raglan seam: positive on the shoulder's side
		float raglanD = abs( chestP.z ) - ${RAGLAN[0].toFixed(3)} - ${RAGLAN[1].toFixed(3)} * ( ${RAGLAN[2].toFixed(3)} - chestP.y );
		float raglanA = fwidth( raglanD ) + 0.0004;
		float raglan = smoothstep( - raglanA, raglanA, raglanD );
		vec3 neckP = ( riderNeck * vec4( vRiderBind, 1.0 ) ).xyz;
		float neckY = neckP.y - ${COLLAR[0].toFixed(3)} - ${COLLAR[1].toFixed(3)} * neckP.x;
		float neckA = fwidth( neckY ) + 0.0004;
		float neckR = 1.0 - smoothstep( ${COLLAR[3].toFixed(3)}, ${(COLLAR[3] + 0.01).toFixed(3)}, length( neckP.xz ) );
		float collar = smoothstep( - neckA, neckA, neckY ) * neckR * panelTrunk;
		float throat = smoothstep( ${COLLAR[2].toFixed(3)} - neckA, ${COLLAR[2].toFixed(3)} + 0.02, neckY ) * neckR * panelTrunk;
		// the sleeve's own weight only where it is nearly all sleeve: the trunk's weight fades over big triangles that the raglan seam crosses
		float sleeve = max( raglan, 1.0 - smoothstep( 0.021, 0.1, vRiderLook.w ) );
		diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.58, 0.68, 0.72 ), sleeve );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.3, 0.4, 0.44 ), max( panelSide * panelTrunk, collar ) );
		diffuseColor.rgb *= 1.0 - 0.5 * throat;
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.194, 0.065, 0.552 ) * ( vColor.g / 0.1144 ), panelPipe * panelTrunk );
	}
`;
const BUMP = `
	// only where a pixel is a few millimetres of cloth or less: farther off the knit is finer than a pixel and would sparkle
	float knitPx = length( fwidth( vRiderBind ) );
	float knitK = vRiderLook.z * ( 1.0 - smoothstep( 0.0008, 0.0022, knitPx ) );
	// soft creases and crumple of the cloth, larger than the knit, fading out before they are finer than a pixel
	float foldK = vRiderLook.z * clamp( 1.6 - knitPx * 90.0, 0.0, 1.0 );
	if ( knitK + foldK > 0.01 ) {
		float foldWarp = riderNoise( vRiderBind * 11.0 );
		// on the jersey's trunk the creases hang down, across the sleeves and the shorts they bunch round the limb
		float foldHang = vRiderLook.w > 0.01 && vRiderLook.w < 1.5 ? smoothstep( 0.2, 0.6, vRiderLook.w ) : 0.0;
		float foldArg = mix( vRiderBind.y * 85.0 + vRiderBind.x * 30.0, vRiderBind.z * 75.0 + vRiderBind.y * 12.0, foldHang );
		float foldBand = sin( foldArg + foldWarp * 7.0 ) * smoothstep( 0.4, 0.8, riderNoise( vRiderBind * 6.0 + 3.0 ) );
		float knitH = riderKnit( vRiderBind ) * 0.0005 * knitK + ( foldBand * 0.0012 + riderNoise( vRiderBind * vec3( 50.0, 70.0, 50.0 ) ) * 0.0006 ) * foldK;
		vec3 knitX = dFdx( - vViewPosition );
		vec3 knitY = dFdy( - vViewPosition );
		float knitDx = dFdx( knitH );
		float knitDy = dFdy( knitH );
		vec3 knitR1 = cross( knitY, normal );
		vec3 knitR2 = cross( normal, knitX );
		float knitDet = dot( knitX, knitR1 );
		vec3 knitG = sign( knitDet ) * ( knitDx * knitR1 + knitDy * knitR2 );
		normal = normalize( abs( knitDet ) * normal - knitG );
	}
`;
// Cloth takes a little light at grazing angles, as knit and fleece do; the hard parts do not.
const SHEEN = `
	float sheenRim = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
	totalEmissiveRadiance += diffuseColor.rgb * vRiderLook.z * 0.3 * sheenRim * sheenRim * sheenRim;
`;
// Knit scatters what a smooth coat would mirror: without this the backlit sun draws a white line along the edge of dark cloth.
const CLOTH = `
	float riderMatte = ( 1.0 - 0.9 * smoothstep( 0.0, 0.5, vRiderLook.z ) ) * ( 1.0 - riderDark );
	reflectedLight.directSpecular *= riderMatte;
	reflectedLight.indirectSpecular *= riderMatte;
`;
function lookOf(shader) {
  shader.uniforms.riderHead = this.userData.riderHead;
  shader.uniforms.riderChest = this.userData.riderChest;
  shader.uniforms.riderNeck = this.userData.riderNeck;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 riderLook;\nattribute float riderSeam;\nvarying vec4 vRiderLook;\nvarying vec3 vRiderBind;\nvarying float vRiderSeam;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRiderLook = riderLook;\n\tvRiderBind = position;\n\tvRiderSeam = riderSeam;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${KNIT}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${PANELS}\n${MARKS}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( mix( vRiderLook.x, 0.1, riderLens ), 0.95, riderDark );')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix( vRiderLook.y, 0.7, riderLens );')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${BUMP}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SHEEN}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${CLOTH}`);
}

function skinnedGeometry(shape, groups) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(shape.position, 3));
  geometry.setAttribute('normal', new BufferAttribute(shape.normal, 3));
  geometry.setAttribute('color', new BufferAttribute(shape.color, 3));
  if (shape.look) geometry.setAttribute('riderLook', new BufferAttribute(shape.look, 4));
  if (shape.seam) geometry.setAttribute('riderSeam', new BufferAttribute(shape.seam, 1));
  geometry.setAttribute('skinIndex', new BufferAttribute(shape.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(shape.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(shape.index, 1));
  if (groups) for (const g of shape.groups) geometry.addGroup(g.start, g.count, g.material);
  return geometry;
}

// The figure in steps, for the trail's pacer: yields between a few ms of building, returns what createFigure returns.
// shadow: whether the rider casts into the sun's shadow map (desktop), through a proxy of about 3,000 triangles on SHADOW_LAYER: the
// full mesh in the shadow pass as well would cost its triangles twice.
export function* figureSteps({ skeleton, tier = 'desktop', shadow = tier === 'desktop' }) {
  const t0 = performance.now();
  const shape = yield* buildShapeSteps({ skeleton, tier });
  const outline = shadow ? yield* buildShapeSteps({ skeleton, tier: 'shadow' }) : null;
  // the geometry and the bones are a few ms more: a slice of their own
  yield 1;
  const geometry = skinnedGeometry(shape, true);
  // the colours are in the vertices, already linear; roughness and metalness come per vertex
  const materials = [
    new MeshStandardMaterial({ name: 'riderSoft', vertexColors: true, roughness: 0.86, metalness: 0 }),
    new MeshStandardMaterial({ name: 'riderHard', vertexColors: true, roughness: 0.62, metalness: 0.02 }),
  ];
  // bind space to the head's, the chest's and the neck's own, for the helmet's markings and the jersey's panels and collar: filled once
  // the bones are bound
  const riderHead = { value: new Matrix4() };
  const riderChest = { value: new Matrix4() };
  const riderNeck = { value: new Matrix4() };
  for (const material of materials) {
    material.userData.riderHead = riderHead;
    material.userData.riderChest = riderChest;
    material.userData.riderNeck = riderNeck;
    material.onBeforeCompile = lookOf;
  }
  const group = new Group();
  group.name = 'rider';
  group.matrixAutoUpdate = false;
  const bones = skeleton.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    bone.position.fromArray(skeleton.rest[b.name].offset);
    return bone;
  });
  for (const b of skeleton.bones) (b.parentIndex < 0 ? group : bones[b.parentIndex]).add(bones[b.index]);
  const mesh = new SkinnedMesh(geometry, materials);
  mesh.name = 'riderBody';
  // the pose moves every vertex: a bounding sphere from the bind pose would cull the rider by mistake
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  group.add(mesh);
  let shadowMesh = null;
  if (outline) {
    shadowMesh = new SkinnedMesh(skinnedGeometry(outline, false), materials[0]);
    shadowMesh.name = 'riderShadow';
    shadowMesh.frustumCulled = false;
    shadowMesh.castShadow = true;
    shadowMesh.receiveShadow = false;
    shadowMesh.layers.set(SHADOW_LAYER);
    // its own depth material: the skinned depth program then goes with the figure, not with the renderer's shared one, which keeps it
    shadowMesh.customDepthMaterial = new MeshDepthMaterial();
    shadowMesh.customDepthMaterial.name = 'riderDepth';
    group.add(shadowMesh);
  }
  // bind at the pose the surfaces were made in
  for (let i = 0; i < bones.length; i++) bones[i].quaternion.fromArray(shape.bind, i * 4);
  group.updateMatrixWorld(true);
  const rig = new Skeleton(bones);
  mesh.bind(rig, mesh.matrixWorld);
  if (shadowMesh) shadowMesh.bind(rig, shadowMesh.matrixWorld);
  riderHead.value.copy(rig.boneInverses[skeleton.index.head]);
  riderChest.value.copy(rig.boneInverses[skeleton.index.spine2]);
  riderNeck.value.copy(rig.boneInverses[skeleton.index.neck]);
  for (const bone of bones) bone.quaternion.set(0, 0, 0, 1);
  group.updateMatrixWorld(true);
  const pelvis = bones[skeleton.index.pelvis];
  const head = bones[skeleton.index.head];
  const m = group.matrix.elements;
  let headShown = true;

  // Copies a solved pose (solver.js createPose) into the bones. world: the sim to world matrix (a Matrix4 or 16 numbers, column major)
  // while the rider is on the bike; a rooted pose (a crash) takes its own root matrix. Without either the group keeps its matrix.
  function setPose(out, world = null) {
    const q = out.q;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    pelvis.position.set(out.p[0], out.p[1], out.p[2]);
    const src = out.rooted ? out.root : world ? world.elements || world : null;
    if (src) {
      for (let k = 0; k < 16; k++) m[k] = src[k];
      group.matrixWorldNeedsUpdate = true;
    }
  }

  // Hides the head, helmet and glasses (the eye view) in the same draw calls.
  function showHead(on) {
    headShown = !!on;
    head.scale.setScalar(headShown ? 1 : HIDDEN);
  }

  // Hands the renderer its buffers, programs and bone texture back and keeps the figure in its scene: they are sent again at the next draw.
  function release() {
    geometry.dispose();
    if (shadowMesh) {
      shadowMesh.geometry.dispose();
      shadowMesh.customDepthMaterial.dispose();
    }
    for (const mat of materials) mat.dispose();
    rig.dispose();
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    release();
  }

  const counts = {
    triangles: shape.counts.triangles,
    shadowTriangles: outline ? outline.counts.triangles : 0,
    vertices: shape.counts.vertices,
    parts: shape.counts.parts,
    materials: materials.length,
    bones: bones.length,
    buildMs: performance.now() - t0,
    shapeMs: shape.counts.ms,
    longestStep: shape.counts.longestStep,
  };
  return {
    group,
    mesh,
    shadowMesh,
    bones,
    skeleton: rig,
    materials,
    setPose,
    showHead,
    get headShown() { return headShown; },
    release,
    dispose,
    counts,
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

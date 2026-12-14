// Owner: W7. What moves through the air: leaves coming down through the light, what the tyres throw up, and the spray of the brook.

import { BufferAttribute, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three';
import { contactOf } from './ground.js';
import { brookPlan } from './props.js';
import { lcg } from './rng.js';
import { ATLAS, tileUV } from './textures.js';
import { TIERS } from './tiers.js';

// falling leaves: the box that travels with the camera in m, m/s down, m of drift, leaf size in m, tumble rate; more of them where the canopy opens; field: the openness from which
// there are no trees to drop them, where there are none at all, and the share that is then lost
const FALL = { box: [22, 11, 22], down: 1.15, drift: 0.55, size: 0.15, tumble: 2.1, open: [0.55, 0.75], field: [0.82, 1, 0.93], most: 1.3, settle: 0.7 };
// a gust: where on the trail the one of the plan blows, how many times the leaves, for how long; then one now and then, s apart
const GUST = { s: 620, factor: 3, seconds: 4, now: [22, 40], lesser: 2, shorter: 3, swing: 0.6 };
const NEAR = [1.3, 3]; // m from the camera over which a falling leaf comes to its size: one right in front of the lens would fill the picture
// what a tyre throws per second at 7 m/s on a straight, by what it rolls on: leaves, crumbs of soil, drops, puffs of dust, blades of grass
const THROWN = {
  leaves: { leaf: 14, crumb: 3 },
  loam: { leaf: 4, crumb: 14 },
  rock: { crumb: 4, dust: 5 },
  plank: { drop: 7 },
  grass: { blade: 9, dust: 4 },
};
// the names of each kind's things, listed once so a frame lists nothing
const THROWN_WHAT = Object.fromEntries(Object.entries(THROWN).map(([kind, rates]) => [kind, Object.keys(rates)]));
const CRUISE = 7; // m/s at which the rates above hold
const FRONT = 0.35; // the front tyre's share of what the rear throws
const GROUNDED = 0.25; // strength of the contact shade over which a tyre is on the ground
const LANDING = { air: 0.12, count: 8 }; // s off the ground after which a tyre lands with a burst, and how many it throws
const MOST = 96; // particles the buffer holds on the best tier
const DUST_LIFE = 1.25; // s a puff lasts: with the tier's count of puffs it bounds how many may rise
// the brook: m from the trail within which a fall sprays, m from the brook at which the bike is near enough, puffs of mist and drops per fall each second
const SPRAY = { reach: 9, near: 45, puff: 1.1, drop: 2.4 };
// linear reflectance of what flies
const TINTS = { crumb: [0.1, 0.06, 0.032], grit: [0.3, 0.28, 0.25], drop: [0.72, 0.78, 0.84], dust: [0.5, 0.41, 0.3], mist: [0.82, 0.86, 0.9], blade: [0.34, 0.33, 0.09], red: [0.5, 0.07, 0.02], brown: [0.62, 0.3, 0.035] };
const [LEAF, DOT, PUFF] = [0, 1, 3]; // how a particle is drawn and moves: a leaf that flutters down, a dot that flies, a puff that hangs

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, t) => a + (b - a) * t;
const NO_SUN = 'vec2 trailOpenAt( vec3 p ) { return vec2( 1.0, 10.0 ); }\nfloat trailSunAt( vec3 p ) { return 1.0; }\n';
// drag per s and the speed of fall it ends in, m/s, for the three ways of moving; a puff rises
const MOTION = { [LEAF]: [3.2, 0.9], [DOT]: [0.5, 19.6], [PUFF]: [1.8, -0.25] };

// every particle is written once when it is thrown; from then on the vertex shader moves it on the shared clock
const VERTEX = (sunPars) => `
attribute vec4 aBirth; // where and when
attribute vec4 aMove; // velocity, and how it is drawn and moves
attribute vec4 aLook; // size in m, life in s, a random number, how much it grows
attribute vec4 aTint;
uniform float uTime;
uniform vec4 uRect;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
varying vec2 vUv;
varying vec2 vLeaf;
varying vec4 vColour;
varying float vKind;
#include <common>
#include <fog_pars_vertex>
${sunPars}
void main() {
	float kind = aMove.w;
	float age = uTime - aBirth.w;
	float life = aLook.y;
	float t = clamp( age, 0.0, life );
	float live = step( 0.0, age ) * step( age, life ) * step( 0.001, life );
	float drag = kind < 0.5 ? ${MOTION[LEAF][0].toFixed(2)} : kind < 2.5 ? ${MOTION[DOT][0].toFixed(2)} : ${MOTION[PUFF][0].toFixed(2)};
	float sink = kind < 0.5 ? ${MOTION[LEAF][1].toFixed(2)} : kind < 2.5 ? ${MOTION[DOT][1].toFixed(2)} : ${MOTION[PUFF][1].toFixed(2)};
	float glide = ( 1.0 - exp( - drag * t ) ) / drag;
	vec3 centre = aBirth.xyz + aMove.xyz * glide - vec3( 0.0, sink * ( t - glide ), 0.0 );
	float part = t / max( life, 0.001 );
	float size = aLook.x * ( 1.0 + aLook.w * part ) * live;
	float alpha = aTint.a;
	vec2 corner = position.xy;
	if ( kind < 0.5 ) {
		// a leaf turns over and over, sways on its way down, and is gone as it lands
		float turn = 6.2832 * aLook.z + t * ( 5.0 + 6.0 * aLook.z );
		corner.x *= cos( 2.3 * turn + 1.0 );
		corner = vec2( corner.x * cos( turn ) - corner.y * sin( turn ), corner.x * sin( turn ) + corner.y * cos( turn ) );
		centre.xz += 0.07 * t * vec2( sin( 5.0 * t + 40.0 * aLook.z ), cos( 4.0 * t + 17.0 * aLook.z ) );
		size *= 1.0 - smoothstep( 0.82, 1.0, part );
	} else if ( kind > 2.5 ) {
		alpha *= smoothstep( 0.0, 0.1, part ) * ( 1.0 - part ) * ( 1.0 - part );
	}
	// nothing thrown up by the wheels lands on the lens
	size *= smoothstep( 0.3, 0.8, distance( centre, cameraPosition ) );
	vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
	vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
	vec3 world = centre + ( right * corner.x + up * corner.y ) * size;
	float sun = trailSunAt( aBirth.xyz );
	vec3 light = uSunLight * ( 0.5 * sun + 0.03 ) + uSkyLight * 1.4 + uGroundLight * 0.5;
	vColour = vec4( aTint.rgb * light, alpha );
	vKind = kind;
	vUv = uv;
	float pick = floor( 3.999 * fract( 7.0 * aLook.z ) );
	vLeaf = uRect.xy + ( vec2( mod( pick, 2.0 ), floor( 0.5 * pick ) ) + uv ) * 0.5 * uRect.zw;
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}
`;

const FRAGMENT = `
uniform sampler2D uAtlas;
uniform sampler2D uGlow;
varying vec2 vUv;
varying vec2 vLeaf;
varying vec4 vColour;
varying float vKind;
#include <common>
#include <fog_pars_fragment>
void main() {
	vec4 col = vColour;
	if ( vKind < 0.5 ) {
		vec4 leaf = texture2D( uAtlas, vLeaf );
		col.rgb *= leaf.rgb;
		col.a *= smoothstep( 0.35, 0.6, leaf.a );
	} else if ( vKind < 2.5 ) {
		col.a *= 1.0 - smoothstep( 0.55, 1.0, 2.0 * length( vUv - 0.5 ) );
	} else {
		col.a *= texture2D( uGlow, vUv ).r;
	}
	if ( col.a < 0.01 ) discard;
	gl_FragColor = col;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}
`;

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createParticles(env) {
  const { course, textures, atmosphere, foliage } = env;
  const group = new Group();
  group.name = 'trail-particles';
  const base = (typeof env.tier === 'string' ? TIERS[env.tier] : env.tier) || TIERS.desktop;
  const clock = atmosphere ? atmosphere.uniforms.uTime : { value: 0 };
  const sun = atmosphere && atmosphere.sun ? atmosphere.sun : { glsl: NO_SUN, uniforms: {} };
  const rnd = lcg(course.seed * 613 + 11);
  const zone = {};
  const at = [0, 0, 0];
  const disposables = [];
  const settings = { leaves: base.leaves, spray: base.spray, dust: base.dust, mist: base.mist };
  let contact = null;
  let built = false;

  // ---- falling leaves
  let fall = null; // { mesh, material, capacity }
  const wind = { level: 1, until: -1, factor: 1, next: mix(GUST.now[0], GUST.now[1], rnd()), s: NaN };

  // ---- what is thrown
  let spray = null; // { mesh, geometry, birth, move, look, tint, next, dirty, last }
  let brook = null;
  let falls = []; // the falls of the brook near enough to the trail to spray
  const wheels = [{ on: false, air: 0, owed: {}, x: NaN, y: 0, z: 0 }, { on: false, air: 0, owed: {}, x: NaN, y: 0, z: 0 }];
  const pace = { speed: NaN, brake: 0, puff: 0, drop: 0 };
  const axes = { f: [0, 0, 0], side: [0, 0, 0] }; // ahead and to the side of the bike, kept so a frame makes nothing new
  const shaded = [0, 0, 0]; // the tint of a thrown leaf, read by emit() at once
  const SPRAY_ATTRIBUTES = ['aBirth', 'aMove', 'aLook', 'aTint'];

  // One particle into the ring: the oldest gives way. v: its velocity; life 0 picks the time a thrown thing takes to come down again.
  function emit(kind, x, y, z, vx, vy, vz, size, life, tint, alpha, grow, late = 0) {
    if (!spray || settings.spray < 1) return;
    const cap = Math.min(spray.capacity, Math.max(1, Math.round(settings.spray)));
    const i = spray.next % cap;
    spray.next = (i + 1) % cap;
    if (!life) {
      // step the flight until it is back at the height it left from
      const motion = MOTION[kind === LEAF ? LEAF : DOT];
      const drag = motion[0];
      const sink = motion[1];
      for (life = 0.08; life < 2.2; life += 0.04) {
        const glide = (1 - Math.exp(-drag * life)) / drag;
        if (vy * glide - sink * (life - glide) < -0.03) break;
      }
    }
    const born = clock.value - late;
    const o = i * 4;
    const { birth, move, look, tint: colour } = spray;
    birth[o] = x;
    birth[o + 1] = y;
    birth[o + 2] = z;
    birth[o + 3] = born;
    move[o] = vx;
    move[o + 1] = vy;
    move[o + 2] = vz;
    move[o + 3] = kind;
    look[o] = size;
    look[o + 1] = life;
    look[o + 2] = rnd();
    look[o + 3] = grow;
    colour[o] = tint[0];
    colour[o + 1] = tint[1];
    colour[o + 2] = tint[2];
    colour[o + 3] = alpha;
    spray.dirty = true;
    spray.last = Math.max(spray.last, born + life);
  }

  // What one tyre throws in this step. w: its record; c: its contact; f and side: along the trail and to its right; drive: how hard the tyre works.
  function throwFrom(w, c, kind, f, side, speed, drive, share, dt) {
    const rates = THROWN[kind] || THROWN.leaves;
    const things = THROWN_WHAT[kind] || THROWN_WHAT.leaves;
    const fresh = !(Math.hypot(c.x - w.x, c.z - w.z) < 3);
    const gain = Math.min(1.2, 0.45 + speed / 9);
    for (let k = 0; k < things.length; k++) {
      const what = things[k];
      let rate = rates[what] * drive * share * (settings.spray / MOST);
      if (what === 'dust') rate = Math.min(rate * (1 + 3 * pace.brake), settings.dust / DUST_LIFE / (1 + FRONT));
      w.owed[what] = (w.owed[what] || 0) + rate * dt;
      while (w.owed[what] >= 1) {
        w.owed[what] -= 1;
        // somewhere along what the tyre rolled over in this step
        const t = fresh ? 1 : rnd();
        const x = mix(w.x, c.x, t) + side[0] * (rnd() - 0.5) * 0.1;
        const y = mix(w.y, c.y, t) + 0.03;
        const z = mix(w.z, c.z, t) + side[2] * (rnd() - 0.5) * 0.1;
        const out = (rnd() - 0.5) * 2;
        const late = (1 - t) * dt;
        if (what === 'leaf' || what === 'blade') {
          const along = speed * (0.08 + 0.24 * rnd());
          const tint = what === 'blade' ? TINTS.blade : rnd() < 0.2 ? TINTS.red : TINTS.brown;
          const shade = 0.7 + 0.6 * rnd();
          for (let j = 0; j < 3; j++) shaded[j] = tint[j] * shade;
          emit(LEAF, x, y, z, f[0] * along + side[0] * out * 1.1, (0.9 + 1.9 * rnd()) * gain, f[2] * along + side[2] * out * 1.1,
            what === 'blade' ? 0.05 + 0.04 * rnd() : 0.09 + 0.06 * rnd(), 0, shaded, 1, 0, late);
        } else if (what === 'crumb' || what === 'drop') {
          const along = speed * (0.12 + 0.4 * rnd());
          const tint = what === 'drop' ? TINTS.drop : kind === 'rock' ? TINTS.grit : TINTS.crumb;
          emit(DOT, x, y, z, f[0] * along + side[0] * out * 0.8, (1.1 + 2.5 * rnd()) * gain, f[2] * along + side[2] * out * 0.8,
            what === 'drop' ? 0.014 + 0.016 * rnd() : 0.018 + 0.026 * rnd(), 0, tint, what === 'drop' ? 0.75 : 1, 0, late);
        } else {
          emit(PUFF, x, y + 0.05, z, f[0] * speed * 0.15 + side[0] * out * 0.3, 0.25, f[2] * speed * 0.15 + side[2] * out * 0.3,
            0.2 + 0.12 * rnd(), DUST_LIFE * (0.8 + 0.4 * rnd()), TINTS.dust, 0.2 + 0.1 * pace.brake, 1.8, late);
        }
      }
    }
  }

  function* prepare() {
    if (built) return;
    const preset = TIERS[env.tier] || base;
    if (foliage && foliage.material && foliage.card) {
      // the best tier's leaves in a gust in the most open place, whatever the ladder says later
      const capacity = Math.ceil(preset.leaves * GUST.factor * FALL.most);
      const geometry = foliage.card().clone();
      const seeds = new Float32Array(capacity * 4);
      for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
      geometry.setAttribute('iSeed', new InstancedBufferAttribute(seeds, 4));
      const material = foliage.material({ particle: true, box: FALL.box });
      material.uniforms.uFall.value.set(FALL.down, FALL.drift, FALL.size, FALL.tumble);
      // the shared leaf has no such rule: it is written into this one material, and left out if the line it hangs on is gone
      const sized = 'size *= uFall.z';
      if (material.vertexShader.includes(sized)) {
        material.vertexShader = material.vertexShader.replace(sized, `size *= smoothstep( ${NEAR[0].toFixed(1)}, ${NEAR[1].toFixed(1)}, length( inBox * uBox + vec3( 0.0, 0.3 * uBox.y, 0.0 ) ) ) * uFall.z`);
      }
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.name = 'trail-falling-leaves';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.count = Math.min(capacity, Math.round(settings.leaves));
      disposables.push(geometry);
      group.add(mesh);
      fall = { mesh, material, capacity };
    }
    yield 0.3;
    if (textures) {
      const capacity = MOST;
      const geometry = new InstancedBufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const made = {};
      for (const name of ['aBirth', 'aMove', 'aLook', 'aTint']) {
        made[name] = new Float32Array(capacity * 4);
        geometry.setAttribute(name, new InstancedBufferAttribute(made[name], 4).setUsage(DynamicDrawUsage));
      }
      geometry.instanceCount = Math.min(capacity, Math.max(1, Math.round(settings.spray)));
      const singles = tileUV(ATLAS.singles, 0);
      const shared = atmosphere ? atmosphere.uniforms : { uSunDir: { value: new Vector3(0.72, 0.342, 0.604) }, uSunLight: { value: new Vector3(3.5, 2.4, 1.2) }, uSkyLight: { value: new Vector3(0.14, 0.19, 0.25) }, uGroundLight: { value: new Vector3(0.11, 0.05, 0.01) } };
      const material = new ShaderMaterial({
        name: 'trail-spray',
        defines: atmosphere ? { TRAIL_FOG_SUN: '' } : {},
        uniforms: {
          ...UniformsUtils.clone(UniformsLib.fog), ...sun.uniforms,
          uTrailFogSun: shared.uSunDir, uSunLight: shared.uSunLight, uSkyLight: shared.uSkyLight, uGroundLight: shared.uGroundLight,
          uTime: clock, uAtlas: { value: textures.atlas }, uGlow: { value: textures.glow },
          uRect: { value: new Vector4(singles[0], singles[1], singles[2] - singles[0], singles[3] - singles[1]) },
        },
        vertexShader: VERTEX(sun.glsl),
        fragmentShader: FRAGMENT,
        side: DoubleSide,
        transparent: true,
        depthWrite: false,
        fog: true,
      });
      const mesh = new Mesh(geometry, material);
      mesh.name = 'trail-spray';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      // over the opaque things and under the light shafts
      mesh.renderOrder = 5;
      disposables.push(geometry, material);
      group.add(mesh);
      spray = { mesh, geometry, capacity, birth: made.aBirth, move: made.aMove, look: made.aLook, tint: made.aTint, next: 0, dirty: false, last: -1 };
      contact = contactOf(env);
    }
    yield 0.5;
    const steps = brookPlan(course);
    let step = steps.next();
    for (; !step.done; step = steps.next()) yield 0.5 + 0.5 * step.value;
    brook = step.value;
    falls = brook.falls.filter((step) => Math.abs(step.z - brook.z) < SPRAY.reach && step.drop > 0.12);
    built = true;
    yield 1;
  }

  return {
    group,
    prepare,
    update(dtScene, pose) {
      if (!built || !pose || !Number.isFinite(pose.sRef)) return;
      const dt = Math.max(0, dtScene || 0);
      if (!atmosphere) clock.value += dt;
      const time = clock.value;
      const s = pose.sRef;
      const speed = Math.abs(pose.speed) || 0;

      if (fall) {
        // the gust of the plan blows as the bike comes by; lesser ones come and go by the clock
        if (wind.s < GUST.s && s >= GUST.s && s - wind.s < 5) {
          wind.until = time + GUST.seconds;
          wind.factor = GUST.factor;
        } else if (time > wind.next) {
          wind.until = time + GUST.shorter;
          wind.factor = GUST.lesser;
          wind.next = time + mix(GUST.now[0], GUST.now[1], rnd());
        }
        wind.s = s;
        wind.level += ((time < wind.until ? wind.factor : 1) - wind.level) * (1 - Math.exp(-dt / FALL.settle));
        course.zoneAt(s, zone);
        // leaves fall from trees: over the open field only the few the wind carries out of the woods
        const treeless = Math.min(1, Math.max(0, (zone.openness - FALL.field[0]) / (FALL.field[1] - FALL.field[0])));
        const count = settings.leaves * (FALL.open[0] + FALL.open[1] * zone.openness) * (1 - FALL.field[2] * treeless * treeless * (3 - 2 * treeless)) * wind.level;
        fall.mesh.count = clamp(Math.round(count), 0, fall.capacity);
        fall.mesh.visible = fall.mesh.count > 0;
        fall.material.uniforms.uFall.value.y = FALL.drift * (1 + GUST.swing * (wind.level - 1));
      }

      if (spray && dt > 0) {
        if (contact) contact.update(pose, group);
        // braking shows as speed lost; cornering as the pull to the side
        const lost = pace.speed === pace.speed ? (pace.speed - speed) / dt : 0;
        pace.speed = speed;
        pace.brake += (clamp(lost / 2.5, 0, 1) - pace.brake) * (1 - Math.exp(-dt / 0.15));
        const lateral = (speed * speed * Math.abs(course.curvature(s))) / 9.81;
        const drive = (speed / CRUISE) * (1 + 3 * lateral + pace.brake);
        const psi = course.heading(s);
        const f = axes.f;
        const side = axes.side;
        f[0] = Math.cos(psi);
        f[2] = -Math.sin(psi);
        side[0] = Math.sin(psi);
        side[2] = Math.cos(psi);
        for (let i = 0; i < 2; i++) {
          const w = wheels[i];
          const c = contact ? contact.uniforms.uTrailContact.value[i] : null;
          if (!c || !(c.y > -1e3)) continue;
          const on = c.w > GROUNDED;
          const kind = course.surfaceKind(s + (i ? 0.59 : -0.59));
          if (on && speed > 0.8) {
            if (!w.on && w.air > LANDING.air) {
              // a tyre that comes down throws a burst
              const burst = Math.round(LANDING.count * (settings.spray / MOST));
              w.x = c.x; w.y = c.y; w.z = c.z;
              const what = kind === 'rock' || kind === 'grass' ? 'dust' : kind === 'loam' ? 'crumb' : kind === 'plank' ? 'drop' : 'leaf';
              w.owed[what] = (w.owed[what] || 0) + (what === 'dust' ? Math.min(burst, settings.dust / 3) : burst);
            }
            throwFrom(w, c, kind, f, side, speed, drive, i ? FRONT : 1, dt);
          }
          w.air = on ? 0 : w.air + dt;
          w.on = on;
          w.x = c.x; w.y = c.y; w.z = c.z;
        }
        // the falls beside the bridge: mist hangs over them and drops jump
        if (brook && falls.length) {
          course.toWorld(s, 0, at);
          if (Math.abs(at[0] - brook.x) < SPRAY.near) {
            const share = settings.spray / MOST;
            pace.puff += settings.mist ? falls.length * SPRAY.puff * share * dt : 0;
            pace.drop += falls.length * SPRAY.drop * share * dt;
            for (; pace.puff >= 1; pace.puff -= 1) {
              const from = falls[Math.floor(rnd() * falls.length) % falls.length];
              emit(PUFF, from.x + (rnd() - 0.5) * 0.7, from.y + 0.08, from.z + 0.15 * rnd(), (rnd() - 0.5) * 0.3, 0.3, 0.35 + 0.3 * rnd(), 0.3 + 0.2 * rnd(), 1.3 + 0.5 * rnd(), TINTS.mist, 0.13, 1.6, rnd() * dt);
            }
            for (; pace.drop >= 1; pace.drop -= 1) {
              const from = falls[Math.floor(rnd() * falls.length) % falls.length];
              emit(DOT, from.x + (rnd() - 0.5) * 0.6, from.y + 0.04, from.z + 0.1 * rnd(), (rnd() - 0.5) * 0.9, 0.8 + 1.3 * rnd(), 0.3 + 0.7 * rnd(), 0.016 + 0.018 * rnd(), 0, TINTS.drop, 0.8, 0, rnd() * dt);
            }
          } else {
            pace.puff = pace.drop = 0;
          }
        }
        if (spray.dirty) {
          spray.dirty = false;
          for (const name of SPRAY_ATTRIBUTES) spray.geometry.attributes[name].needsUpdate = true;
        }
      }
      // nothing in the air, nothing to draw
      if (spray) spray.mesh.visible = settings.spray >= 1 && time < spray.last;
    },
    // state: the settings of the ladder in tiers.js; leaves, spray, dust and mist are the ones the air follows. Falling leaves thin out and never stop.
    apply(state = {}) {
      const preset = TIERS[state.tier] || base;
      for (const key of ['leaves', 'spray', 'dust']) settings[key] = Number.isFinite(state[key]) ? state[key] : preset[key];
      settings.mist = state.mist === undefined ? preset.mist : !!state.mist;
      if (spray) {
        spray.geometry.instanceCount = Math.min(spray.capacity, Math.max(1, Math.round(settings.spray)));
        spray.next %= spray.geometry.instanceCount;
      }
    },
    counts() {
      let calls = 0;
      let triangles = 0;
      if (fall && fall.mesh.visible) {
        calls++;
        triangles += fall.mesh.count * 2;
      }
      if (spray && spray.mesh.visible) {
        calls++;
        triangles += spray.geometry.instanceCount * 2;
      }
      return { calls, triangles };
    },
    dispose() {
      for (const item of disposables) item.dispose();
      disposables.length = 0;
      group.clear();
      fall = spray = brook = null;
      falls = [];
      built = false;
    },
  };
}

// Owner: W4. Placeholder: the starting light and fog values, shared uniforms that nothing reads yet, and material hooks that change nothing.

import { Color, FogExp2, Group, Vector3, AgXToneMapping } from 'three';

export const SUN_DIRECTION = [0.720, 0.342, 0.604]; // to the sun: 20 degrees up, 40 degrees from +X toward +Z

// env: { renderer, course, scatter, tier, textures }
export function createAtmosphere(env) {
  const { course } = env;
  // one object shared by reference by every trail material and set once per frame
  const uniforms = {
    uTime: { value: 0 }, // s of scene time
    uSunDir: { value: new Vector3().fromArray(SUN_DIRECTION).normalize() },
    uBikePos: { value: new Vector3() },
    uCamPos: { value: new Vector3() },
    uCutA: { value: new Vector3() }, // cut-away line of the drone shot: camera end
    uCutB: { value: new Vector3() }, // and bike end
  };
  const zone = course.zoneAt(0);
  // intensities are starting values, not from the plan; the scenery placeholder repeats this object until it uses this module
  const look = {
    background: new Color(0xf3ece0),
    fog: new FogExp2(0xf3ece0, zone.fogDensity),
    environment: null, // null keeps the studio environment
    sun: { color: new Color(0xffd9a0), intensity: 3, direction: uniforms.uSunDir.value },
    hemi: { sky: new Color(0xb3ccea), ground: new Color(0x9f6c31), intensity: 1 },
    fill: { intensity: 0 },
    shadow: { half: 3.2, distance: 45, near: 1, far: 90, bias: -0.0004, normalBias: 0.03, radius: 2.5 },
    toneMapping: AgXToneMapping,
    exposure: zone.exposure,
    near: 0.05,
    far: 400,
  };
  const group = new Group();
  group.name = 'trail-atmosphere';
  const p = [0, 0, 0];

  return {
    uniforms, look, group,
    // Adds the cookie, openness, fog and minimum-sun hooks to a lit material; detach puts the material back exactly.
    attach(material) {},
    detach(material) {},
    prepare: function* () {},
    update(dtScene, pose, camera) {
      uniforms.uTime.value += dtScene;
      uniforms.uBikePos.value.fromArray(course.toWorld(pose.sRef, 0, p));
      uniforms.uCamPos.value.copy(camera.position);
    },
    apply(state) {},
    counts: () => ({ calls: 0, triangles: 0 }),
    dispose() {},
  };
}

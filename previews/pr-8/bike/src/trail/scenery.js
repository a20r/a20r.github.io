// Owner: W10. Placeholder: an empty group and the starting look; the drawing layers are not assembled yet.

import { Color, FogExp2, Group, Vector3, AgXToneMapping } from 'three';

export function createScenery({ renderer, scene, camera, course, scatter, tier }) {
  const group = new Group();
  group.name = 'trail';
  const zone = course.zoneAt(0);
  // intensities are starting values, not from the plan; the real look comes from the atmosphere module
  const look = {
    background: new Color(0xf3ece0),
    fog: new FogExp2(0xf3ece0, zone.fogDensity),
    environment: null, // null keeps the studio environment
    sun: { color: new Color(0xffd9a0), intensity: 3, direction: new Vector3(0.720, 0.342, 0.604).normalize() },
    hemi: { sky: new Color(0xb3ccea), ground: new Color(0x9f6c31), intensity: 1 },
    fill: { intensity: 0 },
    shadow: { half: 3.2, distance: 45, near: 1, far: 90, bias: -0.0004, normalBias: 0.03, radius: 2.5 },
    toneMapping: AgXToneMapping,
    exposure: zone.exposure,
    near: 0.05,
    far: 400,
  };

  return {
    group,
    // the fog, light, environment, sky and tone mapping values the scene installs on entry
    look,
    // Builds everything in slices; a yielded number is the progress from 0 to 1.
    prepare: function* () {},
    update(dtScene, pose, view) {},
    // state: the settings of the ladder in tiers.js
    apply(state) {},
    groundHeight: (x, z) => course.groundY(x, z),
    // Moves a camera position out of trunks and boulders, in place.
    pushOut: (v) => v,
    // The cookie, openness, fog and minimum-sun hooks on a lit material of the bike; detach puts the material back exactly.
    attach(material) {},
    detach(material) {},
    counts: () => ({ calls: 0, triangles: 0, trees: 0 }),
    dispose() {},
  };
}

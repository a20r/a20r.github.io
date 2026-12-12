// Owner: W7. Placeholder: an empty group behind the interface that every drawing layer of the scenery has.

import { Group } from 'three';

// env: { renderer, course, scatter, tier, textures, atmosphere, foliage }
export function createParticles(env) {
  const group = new Group();
  group.name = 'trail-particles';
  return {
    group,
    // Builds in slices: the caller resumes the generator until it is done, and no slice runs longer than 12 ms.
    prepare: function* () {},
    update(dtScene, pose, camera) {},
    // state: the settings of the ladder in tiers.js
    apply(state) {},
    counts: () => ({ calls: 0, triangles: 0 }),
    dispose() {},
  };
}

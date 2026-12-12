// Owner: W10. Placeholder: the stats record with every count at zero and a debug overlay that draws nothing.

import { Group } from 'three';

// What app.trail.stats holds; the scene updates it every frame.
export function createStats() {
  return {
    tier: 'desktop', rung: 0,
    calls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0,
    programs: 0, geometries: 0, textures: 0, treesDrawn: 0,
    refillMs: 0, sceneMs: 0, stepMs: 0,
  };
}

// trail: { course, session, rider, cameras, stats }, as on app.trail
export function createDebug({ trail, scenery }) {
  const group = new Group();
  group.name = 'trail-debug';
  group.visible = false;
  return {
    group,
    update(pose) {},
    dispose() {},
  };
}

// Owner: W6. Placeholder: a plain unlit material and a single flat card where the leaf-card material and geometry will be.

import { DoubleSide, MeshBasicMaterial, PlaneGeometry } from 'three';

// env: { renderer, course, scatter, tier, textures, atmosphere }
export function createFoliage(env) {
  const made = [];
  return {
    // The card material. options: { particle } for falling leaves and spray, which move in the vertex shader.
    material(options = {}) {
      const material = new MeshBasicMaterial({ color: 0xcc9432, side: DoubleSide });
      made.push(material);
      return material;
    },
    // One card of unit size in the XY plane.
    card() {
      const geometry = new PlaneGeometry(1, 1);
      made.push(geometry);
      return geometry;
    },
    dispose() {
      for (const item of made) item.dispose();
      made.length = 0;
    },
  };
}

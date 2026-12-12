// Owner: W4. Placeholder: every texture is one flat texel in a colour of the palette.

import { DataTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace } from 'three';

function flat(hex, colour = true) {
  const texture = new DataTexture(new Uint8Array([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255]), 1, 1);
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

// size: side in texels of the large textures, from the tier (1024 or 512)
export function createTextures({ size = 1024, seed = 7 } = {}) {
  const set = {
    size, seed,
    atlas: flat(0xcc9432), // leaf and fern cards
    bark: { maple: flat(0x8d867c), beech: flat(0xa8ada4), birch: flat(0xe7ece7), conifer: flat(0x5f584a) },
    litter: flat(0xbb7c44),
    dirt: flat(0x986f4c),
    rock: flat(0x758183),
    cookie: flat(0xffffff, false), // sun through the canopy; white is full sun
    noise: flat(0x808080, false),
    sign: flat(0x4b84b1),
    dispose() {
      for (const t of [set.atlas, set.litter, set.dirt, set.rock, set.cookie, set.noise, set.sign, ...Object.values(set.bark)]) t.dispose();
    },
  };
  return set;
}

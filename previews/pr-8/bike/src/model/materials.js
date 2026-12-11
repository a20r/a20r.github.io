// Shared PBR materials. Part modules take what they need from here so the bike
// reads as one object; anything module-specific goes through `custom()`.

import * as THREE from 'three';

function canvasTex(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = 8;
  return t;
}

// Deterministic noise so renders are repeatable.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function noiseTex(size, seed, lo, hi, blur = 0) {
  return canvasTex(size, size, (g, w, h) => {
    const r = rng(seed);
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.round((lo + (hi - lo) * r()) * 255);
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    if (blur) {
      g.filter = `blur(${blur}px)`;
      g.drawImage(g.canvas, 0, 0);
    }
  }, { srgb: false, repeat: [1, 1] });
}

export function makeMaterials() {
  const cache = new Map();
  const std = (p) => new THREE.MeshStandardMaterial(p);
  const phys = (p) => new THREE.MeshPhysicalMaterial(p);

  const fineNoise = noiseTex(256, 7, 0.55, 1.0);
  const softNoise = noiseTex(256, 11, 0.7, 1.0, 1.2);

  // Ribbed bump for the fillet-brazed "stack of dimes" beads: stripes across U.
  const ribs = canvasTex(64, 8, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#202020');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(1, '#202020');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }, { srgb: false, repeat: [1, 1] });

  const m = {
    // Frame: raw steel under a dark tinted clear coat, brown-black with a warm sheen.
    frameSteel: phys({ color: 0x2b211d, metalness: 0.75, roughness: 0.42, roughnessMap: softNoise, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    // Fillet brazing: warm brass, slightly rough.
    brassBraze: std({ color: 0xc19a45, metalness: 1.0, roughness: 0.42, bumpMap: ribs, bumpScale: 1.2 }),
    // Machined brass hardware (Party Pack).
    brass: std({ color: 0xd0a850, metalness: 1.0, roughness: 0.26 }),
    goldAno: std({ color: 0xd9a520, metalness: 1.0, roughness: 0.3 }),
    purpleAno: std({ color: 0x7a45c8, metalness: 1.0, roughness: 0.32 }),
    blackAno: std({ color: 0x15161a, metalness: 0.85, roughness: 0.38 }),
    blackGloss: phys({ color: 0x0c0c0e, metalness: 0.4, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    blackMatte: std({ color: 0x121214, metalness: 0.1, roughness: 0.8 }),
    plasticBlack: std({ color: 0x18181a, metalness: 0.0, roughness: 0.6 }),
    plasticPurple: std({ color: 0x8a5fd6, metalness: 0.0, roughness: 0.5 }),
    chrome: std({ color: 0xf2f4f6, metalness: 1.0, roughness: 0.07 }),
    steel: std({ color: 0xc9cdd2, metalness: 1.0, roughness: 0.3 }),
    steelBrushed: std({ color: 0xb4b9bf, metalness: 1.0, roughness: 0.45, roughnessMap: fineNoise }),
    steelDark: std({ color: 0x55585e, metalness: 1.0, roughness: 0.45 }),
    stanchion: std({ color: 0x1b1b1f, metalness: 1.0, roughness: 0.16 }),
    silverAno: std({ color: 0xd8dadd, metalness: 1.0, roughness: 0.34 }),
    rubber: std({ color: 0x131313, metalness: 0.0, roughness: 0.93, roughnessMap: fineNoise }),
    rubberSidewall: std({ color: 0x191919, metalness: 0.0, roughness: 0.82 }),
    gum: std({ color: 0xc48a3c, metalness: 0.0, roughness: 0.78 }),
    carbon: phys({ color: 0x101012, metalness: 0.3, roughness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.1 }),
    saddleTop: std({ color: 0x1a1a1c, metalness: 0.0, roughness: 0.9, roughnessMap: fineNoise }),
    ohlinsYellow: std({ color: 0xf5c400, metalness: 0.2, roughness: 0.45 }),
    padCompound: std({ color: 0x3a2f28, metalness: 0.2, roughness: 0.9 }),
  };
  for (const [k, v] of Object.entries(m)) v.name = k;

  // Module-specific material, created once per key.
  m.custom = (key, make) => {
    if (!cache.has(key)) {
      const mat = make(THREE);
      mat.name = mat.name || key;
      cache.set(key, mat);
    }
    return cache.get(key);
  };
  m.textures = { fineNoise, softNoise, ribs };
  m.canvasTex = canvasTex;
  return m;
}

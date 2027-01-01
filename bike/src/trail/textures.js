// Owner: W4. Every texture of the trail scene, drawn on 2D canvases or computed into arrays from a seed; nothing is downloaded.

import {
  CanvasTexture, DataTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, LinearMipmapLinearFilter, LinearFilter, RGBAFormat, RedFormat,
} from 'three';
import { lcg, hash2 } from './rng.js';

// metres of world one repeat covers; bark is [around the trunk, up it], plank is [along the board, across two boards]
export const TILE = { litter: 3, dirt: 2, bark: [1, 2], rock: 1, moss: 1, plank: [0.9, 0.36], duff: 1.5, grass: 1.5, cobble: 1.3, cookie: 24 };

// Tiles of the 4 by 4 card atlas as [column, row, width, height]. Row 0 is the top of the drawing and v = 0, because the atlas is not flipped.
// Leaves are near white, so the instance colour tints them.
export const ATLAS = {
  maple: [[0, 0, 1, 1], [1, 0, 1, 1]],
  mapleSparse: [2, 0, 1, 1],
  mapleDense: [3, 0, 1, 1], // for the far level of detail
  oval: [[0, 1, 1, 1], [1, 1, 1, 1]], // birch, beech
  ovalSparse: [2, 1, 1, 1],
  ovalDense: [3, 1, 1, 1],
  fern: [[0, 2, 1, 2], [1, 2, 1, 2]], // one tile wide, two tall, stem at the bottom
  spray: [2, 2, 1, 1], // sapling branch with alternate leaves
  hemlock: [3, 2, 1, 1], // flat bough, stem at the bottom
  singles: [2, 3, 1, 1], // four single leaves in a 2 by 2 grid, for particles
  hemlockDroop: [3, 3, 1, 1], // a tier of boughs hanging from the top centre
};

// The uv rectangle [u0, v0, u1, v1] of an atlas tile, drawn in by `inset` so mip maps do not bleed across tiles.
export function tileUV(tile, inset = 0.004) {
  const [c, r, w = 1, h = 1] = tile;
  return [c / 4 + inset, r / 4 + inset, (c + w) / 4 - inset, (r + h) / 4 - inset];
}

// uv rectangles of the sign texture, v up: the routed name board and one painted blaze
export const SIGN = { board: [0, 0, 0.75, 1], blaze: [0.75, 0, 1, 1] };

const TAU = Math.PI * 2;
const LEAVES = 6400; // leaf stamps in the litter tile, about four layers deep

const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];

const SLICE = 3; // ms of work prepare() does between two yields; a slice may take 12

// null where there is no document (node): the set still has its shape, and nothing can be drawn
function canvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// A canvas keeps a list of what was drawn and paints it when the pixels are needed. Reading one pixel paints now,
// so the cost of a slice is paid inside the slice and not in the first frame that uploads the texture.
function settle(g) {
  g.getImageData(0, 0, 1, 1);
}

// Tells a drawing step when its slice is used up. Steps ask often and yield when it says so, so a slice is as long on a phone as on a laptop.
function pacer() {
  const clock = () => (typeof performance === 'undefined' ? 0 : performance.now());
  let t0 = clock();
  return {
    clock,
    start() {
      t0 = clock();
    },
    // a canvas is made to paint first, so what was drawn counts
    due(g) {
      if (g) settle(g);
      return clock() - t0 >= SLICE;
    },
  };
}

// Calls fn(x, y) at every wrapped copy of a shape of radius r that touches the tile, so the tile has no seam.
function wrap(w, h, x, y, r, fn) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * w;
      const py = y + oy * h;
      if (px > -r && px < w + r && py > -r && py < h + r) fn(px, py);
    }
  }
}

// Soft round stains; a radial gradient stands in for the blur filter that Safari lacks.
function* blobs(g, pace, rnd, w, h, n, radius, colour) {
  for (let i = 0; i < n; i++) {
    if (i % 6 === 5 && pace.due(g)) yield;
    const x = rnd() * w;
    const y = rnd() * h;
    const r = radius[0] + rnd() * (radius[1] - radius[0]);
    const [cr, cg, cb, ca] = colour(rnd);
    wrap(w, h, x, y, r, (px, py) => {
      const grad = g.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, rgb(cr, cg, cb, ca));
      grad.addColorStop(1, rgb(cr, cg, cb, 0));
      g.fillStyle = grad;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
}

// Wobbly strokes that run down the canvas, wrapped both ways: bark furrows, cracks, grain.
function* strokes(g, pace, rnd, w, h, n, { len, width, colour, wobble = 2, lean = 0, across = false }) {
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    if (i % 16 === 15 && pace.due(g)) yield;
    const x = rnd() * w;
    const y = rnd() * h;
    const length = len[0] + rnd() * (len[1] - len[0]);
    const slant = (rnd() - 0.5) * lean;
    g.strokeStyle = colour(rnd);
    g.lineWidth = width[0] + rnd() * (width[1] - width[0]);
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const sx = x + ox;
        const sy = y + oy;
        if (across ? sx < -length - 5 || sx > w + 5 || sy < -20 || sy > h + 20 : sx < -20 || sx > w + 20 || sy < -length - 5 || sy > h + 5) continue;
        g.beginPath();
        g.moveTo(sx, sy);
        let off = 0;
        for (let k = 1; k <= 6; k++) {
          off += slant * (length / 6) + (hash2(i, k, 77) - 0.5) * wobble * 2;
          if (across) g.lineTo(sx + (length * k) / 6, sy + off);
          else g.lineTo(sx + off, sy + (length * k) / 6);
        }
        g.stroke();
      }
    }
  }
}

// ---------------------------------------------------------------- leaves

// half outline of a sugar maple leaf in a unit box, stem at the bottom
const MAPLE = [[0, -0.4], [0.14, -0.3], [0.42, -0.42], [0.33, -0.16], [0.68, -0.1], [0.5, 0.04], [0.6, 0.3], [0.34, 0.2], [0.24, 0.36], [0.13, 0.27], [0, 0.58]];

function leafPath(g, kind, s) {
  g.beginPath();
  if (kind === 'maple') {
    g.moveTo(MAPLE[0][0] * s, -MAPLE[0][1] * s);
    for (let i = 1; i < MAPLE.length; i++) g.lineTo(MAPLE[i][0] * s, -MAPLE[i][1] * s);
    for (let i = MAPLE.length - 2; i >= 0; i--) g.lineTo(-MAPLE[i][0] * s, -MAPLE[i][1] * s);
  } else {
    // birch and beech: a pointed oval
    const w = kind === 'beech' ? 0.3 : 0.36;
    g.moveTo(0, 0.5 * s);
    g.bezierCurveTo(w * 1.5 * s, 0.25 * s, w * s, -0.3 * s, 0, -0.5 * s);
    g.bezierCurveTo(-w * s, -0.3 * s, -w * 1.5 * s, 0.25 * s, 0, 0.5 * s);
  }
  g.closePath();
}

function veins(g, kind, s) {
  g.beginPath();
  g.moveTo(0, 0.5 * s);
  g.lineTo(0, -0.4 * s);
  if (kind === 'maple') {
    for (const [x, y] of [[0.45, 0.02], [-0.45, 0.02], [0.4, -0.22], [-0.4, -0.22]]) {
      g.moveTo(0, 0.2 * s);
      g.lineTo(x * s, y * s);
    }
  } else {
    for (let i = -3; i <= 3; i++) {
      g.moveTo(0, i * 0.11 * s);
      g.lineTo(0.2 * s, (i * 0.11 - 0.09) * s);
      g.moveTo(0, i * 0.11 * s);
      g.lineTo(-0.2 * s, (i * 0.11 - 0.09) * s);
    }
  }
  g.stroke();
}

// One leaf with a thin edge and veins, for the atlas.
function leaf(g, kind, x, y, s, rot, fill, edge) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  leafPath(g, kind, s);
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = Math.max(0.7, s * 0.02);
  g.stroke();
  veins(g, kind, s);
  g.restore();
}

// A built-in spread of near whites (yellower, redder, greener, browner) survives the instance tint and keeps a crown from being one flat colour.
function leafWhite(rnd) {
  const v = 150 + rnd() * 105;
  const t = rnd();
  if (t < 0.2) return [v, v, v * 0.72];
  if (t < 0.38) return [v, v * 0.8, v * 0.68];
  if (t < 0.5) return [v * 0.84, v, v * 0.72];
  if (t < 0.58) return [v * 0.7, v * 0.6, v * 0.5];
  return [v, v * 0.95, v * 0.88];
}

// ---------------------------------------------------------------- the card atlas

function* drawAtlas(g, size, rnd, pace) {
  const T = size / 4;
  const tile = function* (col, row, w, h, fn) {
    g.save();
    g.beginPath();
    g.rect(col * T + 3, row * T + 3, w * T - 6, h * T - 6);
    g.clip();
    g.translate(col * T, row * T);
    yield* fn();
    g.restore();
  };

  // a branchlet: one main twig from the bottom centre, four side twigs, leaves hung on all of them
  const cluster = (col, row, kind, count, reach, scale) => tile(col, row, 1, 1, function* () {
    const bend = (rnd() - 0.5) * 0.25;
    const main = [];
    for (let i = 0; i <= 8; i++) main.push([T * (0.5 + bend * (i / 8) ** 2), T * (0.97 - 0.82 * reach * (i / 8))]);
    const twigs = [main];
    for (let k = 0; k < 4; k++) {
      const from = main[2 + k + (k > 2 ? 1 : 0)];
      const dir = (k % 2 ? 1 : -1) * (0.5 + rnd() * 0.5);
      const len = T * reach * (0.24 + rnd() * 0.2);
      const side = [];
      for (let i = 0; i <= 5; i++) side.push([from[0] + Math.sin(dir) * len * (i / 5), from[1] - Math.cos(dir) * len * (i / 5) * (0.6 + 0.4 * (i / 5))]);
      twigs.push(side);
    }
    g.strokeStyle = '#6a625a';
    g.lineCap = 'round';
    for (const twig of twigs) {
      g.lineWidth = twig === main ? T * 0.014 : T * 0.009;
      g.beginPath();
      g.moveTo(twig[0][0], twig[0][1]);
      for (const p of twig) g.lineTo(p[0], p[1]);
      g.stroke();
    }
    for (let i = 0; i < count; i++) {
      const twig = twigs[Math.floor(rnd() * twigs.length)];
      const p = twig[1 + Math.floor(rnd() * (twig.length - 1))];
      const s = T * scale * (0.75 + rnd() * 0.5);
      const a = rnd() * TAU;
      const off = s * (0.55 + rnd() * 1.3);
      const x = Math.min(T - s * 0.55, Math.max(s * 0.55, p[0] + Math.cos(a) * off));
      const y = Math.min(T - s * 0.55, Math.max(s * 0.55, p[1] + Math.sin(a) * off));
      const c = leafWhite(rnd);
      leaf(g, kind, x, y, s, a + Math.PI / 2 + (rnd() - 0.5), rgb(c[0], c[1], c[2]), rgb(c[0] * 0.8, c[1] * 0.78, c[2] * 0.74, 0.7));
      if (i % 4 === 3 && pace.due(g)) yield;
    }
  });
  yield* cluster(0, 0, 'maple', 38, 1.0, 0.15);
  yield* cluster(1, 0, 'maple', 44, 0.95, 0.14);
  yield* cluster(2, 0, 'maple', 20, 1.0, 0.14);
  yield* cluster(3, 0, 'maple', 80, 1.0, 0.16);
  yield* cluster(0, 1, 'birch', 56, 1.0, 0.105);
  yield* cluster(1, 1, 'beech', 46, 0.95, 0.12);
  yield* cluster(2, 1, 'birch', 26, 1.0, 0.105);
  yield* cluster(3, 1, 'birch', 110, 1.0, 0.115);

  // fern frond: a midrib with paired pinnae that shorten toward the tip, each cut into leaflets
  const frond = (col) => tile(col, 2, 1, 2, function* () {
    const H = 2 * T;
    const sway = (rnd() - 0.5) * 0.12;
    const mid = (t) => [T * (0.5 + sway * Math.sin(t * 2.2)), H * (0.985 - 0.96 * t)];
    g.strokeStyle = '#8a8478';
    g.lineWidth = T * 0.012;
    g.beginPath();
    for (let i = 0; i <= 20; i++) {
      const p = mid(i / 20);
      if (i) g.lineTo(p[0], p[1]);
      else g.moveTo(p[0], p[1]);
    }
    g.stroke();
    const pairs = 26;
    for (let i = 2; i < pairs; i++) {
      const t = i / pairs;
      const p = mid(t);
      const len = T * 0.44 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) * (0.85 + rnd() * 0.25);
      for (const side of [-1, 1]) {
        const v = 165 + rnd() * 90;
        g.save();
        g.translate(p[0], p[1]);
        g.rotate(side * (1.15 - 0.35 * t + (rnd() - 0.5) * 0.15));
        g.fillStyle = rgb(v, v * 0.97, v * 0.85);
        g.beginPath();
        g.moveTo(0, 0);
        const n = 12;
        const w = len * 0.11;
        for (let k = 1; k <= n; k++) {
          const ww = w * Math.sin(Math.PI * Math.min(1, 0.25 + (k / n) * 0.75));
          g.lineTo(ww, -len * ((k - 0.5) / n));
          g.lineTo(ww * 0.72, -len * (k / n));
        }
        for (let k = n; k >= 1; k--) {
          const ww = w * Math.sin(Math.PI * Math.min(1, 0.25 + (k / n) * 0.75));
          g.lineTo(-ww * 0.72, -len * (k / n));
          g.lineTo(-ww, -len * ((k - 0.5) / n));
        }
        g.closePath();
        g.fill();
        g.restore();
      }
      if (pace.due(g)) yield;
    }
  });
  yield* frond(0);
  yield* frond(1);

  // sapling spray: a flat branch with alternate oval leaves, as beech holds them
  yield* tile(2, 2, 1, 1, function* () {
    g.strokeStyle = '#6a625a';
    g.lineWidth = T * 0.012;
    g.beginPath();
    g.moveTo(T * 0.5, T * 0.97);
    g.quadraticCurveTo(T * 0.46, T * 0.5, T * 0.55, T * 0.1);
    g.stroke();
    for (let i = 0; i < 11; i++) {
      const t = 0.1 + (i / 11) * 0.88;
      const x = T * (0.5 - 0.04 * Math.sin(t * 3) + 0.05 * t);
      const y = T * (0.97 - 0.87 * t);
      const s = T * 0.25 * (0.75 + rnd() * 0.4);
      const c = leafWhite(rnd);
      const a = (i % 2 ? 1 : -1) * (1.0 + rnd() * 0.4);
      leaf(g, 'beech', x + Math.sin(a) * s * 0.5, y - Math.cos(a) * s * 0.5, s, a, rgb(c[0], c[1], c[2]), rgb(c[0] * 0.8, c[1] * 0.78, c[2] * 0.72, 0.7));
    }
  });

  // hemlock: twigs that fork, each with two rows of short needles
  const twig = function* (x0, y0, ang, len, depth, dense) {
    const x1 = x0 + Math.sin(ang) * len;
    const y1 = y0 - Math.cos(ang) * len;
    g.strokeStyle = '#77705f';
    g.lineWidth = Math.max(1, T * 0.006 * (depth + 1));
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    const n = Math.floor(len / (T * (dense ? 0.012 : 0.017)));
    g.lineWidth = Math.max(1, T * 0.008);
    for (let i = 0; i < n; i++) {
      const px = x0 + ((x1 - x0) * i) / n;
      const py = y0 + ((y1 - y0) * i) / n;
      const v = 150 + rnd() * 100;
      g.strokeStyle = rgb(v * 0.92, v, v * 0.86);
      for (const side of [-1, 1]) {
        const a = ang + side * (1.05 + rnd() * 0.3);
        const l = T * 0.035 * (0.7 + rnd() * 0.6);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.sin(a) * l, py - Math.cos(a) * l);
        g.stroke();
      }
    }
    if (pace.due(g)) yield;
    if (depth <= 0) return;
    const kids = dense ? 9 : 7;
    for (let i = 1; i <= kids; i++) {
      const t = i / (kids + 1);
      yield* twig(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, ang + (i % 2 ? 1 : -1) * (0.75 + rnd() * 0.3), len * (0.42 - 0.25 * t) * (0.8 + rnd() * 0.4), depth - 1, dense);
    }
  };
  yield* tile(3, 2, 1, 1, () => twig(T * 0.5, T * 0.98, (rnd() - 0.5) * 0.2, T * 0.9, 2, false));
  // a tier: boughs of uneven length fanned out and down from the top centre, so the lower edge is ragged
  yield* tile(3, 3, 1, 1, function* () {
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i - 3) * 0.36 + (rnd() - 0.5) * 0.2;
      yield* twig(T * (0.5 + (i - 3) * 0.02), T * 0.03, a, T * (0.55 + rnd() * 0.38) * (1 - 0.1 * Math.abs(i - 3)), 1, true);
    }
  });

  // four single leaves: maple, birch, beech, and a curled brown maple
  yield* tile(2, 3, 1, 1, function* () {
    const h = T / 2;
    leaf(g, 'maple', h * 0.5, h * 0.52, h * 0.82, 0.2, '#f2f2ee', '#8f8a80');
    leaf(g, 'birch', h * 1.5, h * 0.5, h * 0.86, -0.3, '#f4f2e4', '#8f8a80');
    leaf(g, 'beech', h * 0.5, h * 1.5, h * 0.86, 0.5, '#eee8d8', '#8f8a80');
    leaf(g, 'maple', h * 1.5, h * 1.52, h * 0.7, 2.4, '#cfc4b0', '#7f776a');
  });
}

// Transparent texels take the colour of the nearest leaf of their tile, a little darker: filtering and mip maps then pull the leaf's own colour
// into its edge, not black and not the pale mean of the tile.
function* padAtlas(d, size, pace) {
  const T = size / 4;
  const from = new Int32Array(T * T);
  const far = new Uint16Array(T * T);
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      if (pace.due()) yield;
      const at = (x, y) => ((ty * T + y) * size + tx * T + x) * 4;
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          const solid = d[at(x, y) + 3] >= 10;
          from[y * T + x] = solid ? at(x, y) : -1;
          far[y * T + x] = solid ? 0 : 65535;
        }
      }
      // two sweeps of a 3-4 chamfer carry the nearest solid texel across the tile
      const take = (o, x, y, cost) => {
        if (x < 0 || y < 0 || x >= T || y >= T) return;
        const n = y * T + x;
        if (far[n] + cost < far[o]) {
          far[o] = far[n] + cost;
          from[o] = from[n];
        }
      };
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          const o = y * T + x;
          if (!far[o]) continue;
          take(o, x - 1, y, 3);
          take(o, x, y - 1, 3);
          take(o, x - 1, y - 1, 4);
          take(o, x + 1, y - 1, 4);
        }
      }
      if (pace.due()) yield;
      for (let y = T - 1; y >= 0; y--) {
        for (let x = T - 1; x >= 0; x--) {
          const o = y * T + x;
          if (!far[o]) continue;
          take(o, x + 1, y, 3);
          take(o, x, y + 1, 3);
          take(o, x + 1, y + 1, 4);
          take(o, x - 1, y + 1, 4);
        }
      }
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          const o = y * T + x;
          if (!far[o] || from[o] < 0) continue;
          const i = at(x, y);
          d[i] = 0.8 * d[from[o]];
          d[i + 1] = 0.8 * d[from[o] + 1];
          d[i + 2] = 0.8 * d[from[o] + 2];
          d[i + 3] = 0;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- ground

// Albedo of the leaf floor in peak colour: gold, yellow and orange-tan first, old brown leaves and wet dark ones between, a little red. [weight, colours]
const LITTER = [
  [0.26, ['#b98a44', '#c2914a', '#ad7c3c', '#c89c56', '#bd8f50'].map(hex)],
  [0.15, ['#6f4a2e', '#7f5a3a', '#5c3e28', '#765034', '#674836'].map(hex)],
  [0.25, ['#d4aa3e', '#cba238', '#dcbb5c', '#c9a648', '#e2bc4a'].map(hex)],
  [0.13, ['#c67c30', '#cd8a3a', '#bb702c'].map(hex)],
  [0.12, ['#38241a', '#2e1d12', '#44301f'].map(hex)],
  [0.02, ['#a03424', '#ac4526', '#8a2e20'].map(hex)], // few: seen from above, red leaves are what shows the tile repeating
  [0.07, ['#b39c6a', '#a89260', '#bba674', '#ad955a'].map(hex)], // few and not pale: bleached leaves read as pebbles
];

function litterColour(rnd) {
  let t = rnd();
  for (const [w, list] of LITTER) {
    if (t < w) return pick(rnd, list);
    t -= w;
  }
  return LITTER[0][1][0];
}

function* drawLitter(g, size, rnd, pace) {
  g.fillStyle = '#2a1b10';
  g.fillRect(0, 0, size, size);
  const px = size / TILE.litter;
  for (let i = 0; i < LEAVES; i++) {
    // the first layers lie deep: darker and duller, so a gap between top leaves reads as depth and not as a hole
    const depth = Math.min(1, 0.45 + (0.75 * i) / LEAVES + rnd() * 0.12);
    const s = px * (0.058 + rnd() * 0.06);
    const x = rnd() * size;
    const y = rnd() * size;
    const kind = rnd() < 0.66 ? 'maple' : rnd() < 0.5 ? 'birch' : 'beech';
    const rot = rnd() * TAU;
    const c = litterColour(rnd);
    // no two leaves lie alike to the light: a spread of values, a few of them wet and dark
    const v = depth * (rnd() < 0.08 ? 0.5 : 0.74 + rnd() * 0.46);
    const tilt = rnd() * TAU;
    wrap(size, size, x, y, s, (qx, qy) => {
      // the shadow falls away from the low sun: toward -u and -v, which is left and down on the canvas
      g.save();
      g.translate(qx - s * 0.1, qy + s * 0.085);
      g.rotate(rot);
      leafPath(g, kind, s);
      g.fillStyle = 'rgba(12,7,3,0.5)';
      g.fill();
      g.restore();
      g.save();
      g.translate(qx, qy);
      g.rotate(rot);
      leafPath(g, kind, s);
      g.fillStyle = rgb(c[0] * v, c[1] * v, c[2] * v);
      g.fill();
      // a dry leaf cups: one side catches the light, the other falls away
      const grad = g.createLinearGradient(Math.cos(tilt) * s * 0.6, Math.sin(tilt) * s * 0.6, -Math.cos(tilt) * s * 0.6, -Math.sin(tilt) * s * 0.6);
      grad.addColorStop(0, 'rgba(255,238,196,0.24)');
      grad.addColorStop(1, 'rgba(20,10,4,0.34)');
      g.fillStyle = grad;
      g.fill();
      g.strokeStyle = 'rgba(40,24,12,0.4)';
      g.lineWidth = Math.max(0.6, s * 0.02);
      g.stroke();
      veins(g, kind, s);
      g.restore();
    });
    if (i % 8 === 7 && pace.due(g)) yield;
  }
  // twigs on top, some forked, each with its shadow
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * TAU;
    const len = px * (0.1 + rnd() * 0.4);
    const fork = rnd() < 0.5 ? [0.3 + rnd() * 0.5, (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.5), 0.3 + rnd() * 0.4] : null;
    const width = (1.2 + rnd() * 2.2) * (size / 1024);
    const tone = rnd() < 0.6 ? 'rgba(58,44,34,0.92)' : 'rgba(96,80,62,0.9)';
    wrap(size, size, x, y, len, (qx, qy) => {
      for (const [dx, dy, colour] of [[-width * 0.8, width * 0.7, 'rgba(14,8,4,0.45)'], [0, 0, tone]]) {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(qx + dx, qy + dy);
        g.lineTo(qx + dx + Math.cos(a) * len, qy + dy + Math.sin(a) * len);
        if (fork) {
          const fx = qx + dx + Math.cos(a) * len * fork[0];
          const fy = qy + dy + Math.sin(a) * len * fork[0];
          g.moveTo(fx, fy);
          g.lineTo(fx + Math.cos(a + fork[1]) * len * fork[2], fy + Math.sin(a + fork[1]) * len * fork[2]);
        }
        g.stroke();
      }
    });
  }
}

// Damp loam, darker than the leaves beside it. u runs along the trail and the centre line is at v = 0.5, where the tyres have left a polished line with knob prints.
function* drawDirt(g, size, rnd, pace) {
  g.fillStyle = '#694f37';
  g.fillRect(0, 0, size, size);
  yield* blobs(g, pace, rnd, size, size, 70, [size * 0.04, size * 0.18], (r) => (r() < 0.55 ? [50, 36, 25, 0.42] : [128, 101, 76, 0.28]));
  for (let i = 0; i < 70; i++) {
    const y = rnd() * size;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(138,110,84,0.10)' : 'rgba(38,27,18,0.10)';
    g.lineWidth = 2 + rnd() * 6;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(size * 0.3, y + (rnd() - 0.5) * 12, size * 0.7, y + (rnd() - 0.5) * 12, size, y);
    g.stroke();
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(44,31,21,0.5)' : 'rgba(142,116,90,0.42)';
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
    if (i % 300 === 299 && pace.due(g)) yield;
  }
  // the riding line: smoother and a shade paler, with two rows of knob prints
  const band = g.createLinearGradient(0, size * 0.42, 0, size * 0.58);
  band.addColorStop(0, 'rgba(136,109,84,0)');
  band.addColorStop(0.5, 'rgba(136,109,84,0.22)');
  band.addColorStop(1, 'rgba(136,109,84,0)');
  g.fillStyle = band;
  g.fillRect(0, size * 0.42, size, size * 0.16);
  const pitch = size / 64;
  for (let i = 0; i < 64; i++) {
    for (const row of [-1, 1]) {
      g.fillStyle = `rgba(36,25,16,${0.1 + rnd() * 0.14})`;
      g.fillRect(i * pitch + (row > 0 ? pitch / 2 : 0), size * 0.5 + row * size * 0.018 - pitch * 0.2, pitch * 0.5, pitch * 0.4);
    }
  }
  // the uphill shoulder, 0.4 to 0.9 m from the centre line (low on the canvas): rootlets hang out of the cut and stones sit in it
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = rnd() * size;
    const y = size * (0.7 + rnd() * 0.24);
    // one in four is a root as thick as a thumb that runs a way along the cut; the rest are hair
    const thick = i % 4 === 0;
    const len = size * (thick ? 0.07 + rnd() * 0.13 : 0.02 + rnd() * 0.07);
    const fall = thick ? (rnd() - 0.5) * len * 1.1 : (rnd() - 0.3) * len * 0.8;
    const wide = thick ? 2.6 + rnd() * 2.6 : 0.8 + rnd() * rnd() * 2.4;
    const bend = (thick ? 20 : 3) * (rnd() - 0.5) * 2;
    const tone = thick ? 'rgba(112,88,64,0.95)' : rnd() > 0.55 ? `rgba(150,124,96,${0.4 + rnd() * 0.3})` : `rgba(30,20,13,${0.5 + rnd() * 0.3})`;
    for (const ox of [-size, 0, size]) {
      // its shadow under it first, then the root
      for (const [dy, colour, width] of thick ? [[2.2, 'rgba(18,11,7,0.6)', wide * 1.1], [0, tone, wide], [-wide * 0.25, 'rgba(172,150,120,0.4)', wide * 0.35]] : [[0, tone, wide]]) {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x + ox, y + dy);
        g.bezierCurveTo(x + ox + len * 0.3, y + dy + fall * 0.2 - bend, x + ox + len * 0.7, y + dy + fall * 0.9 + bend, x + ox + len, y + dy + fall);
        g.stroke();
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const x = rnd() * size;
    const y = size * (0.69 + rnd() * 0.26);
    const r = 2 + rnd() * rnd() * 9;
    const t = 56 + rnd() * 40;
    const turn = rnd() * 3;
    wrap(size, size, x, y, r + 2, (qx, qy) => {
      g.fillStyle = 'rgba(20,13,8,0.6)';
      g.beginPath();
      g.ellipse(qx - 1, qy + 1.5, r * 1.05, r * 0.8, turn, 0, TAU);
      g.fill();
      g.fillStyle = rgb(t + 6, t + 2, t - 6);
      g.beginPath();
      g.ellipse(qx, qy, r, r * 0.72, turn, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(206,198,180,0.16)';
      g.beginPath();
      g.ellipse(qx + r * 0.25, qy - r * 0.2, r * 0.5, r * 0.3, turn, 0, TAU);
      g.fill();
    });
  }
  if (pace.due(g)) yield;
  // few pebbles, and no paler than the loam in the sun: bright ones read as white dots
  for (let i = 0; i < 75; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 1.5 + rnd() * rnd() * 7;
    const t = 80 + rnd() * 40;
    const turn = rnd() * 3;
    // pebbles keep clear of the riding line
    if (Math.abs(y - size / 2) < size * 0.06) continue;
    wrap(size, size, x, y, r + 2, (qx, qy) => {
      g.fillStyle = 'rgba(24,16,10,0.5)';
      g.beginPath();
      g.ellipse(qx + 1, qy + 1.5, r, r * 0.8, 0, 0, TAU);
      g.fill();
      g.fillStyle = rgb(t + 8, t + 2, t - 8);
      g.beginPath();
      g.ellipse(qx, qy, r, r * 0.78, turn, 0, TAU);
      g.fill();
    });
  }
}

// linear mean of the rock tile, which the stone shaders divide by: the pattern may change, the mean may not
const ROCK_MEAN = [0.254, 0.263, 0.248];

// Scales the pixels of a canvas so their mean in linear light is `mean`: a shader that divides by that mean then sees a pattern around 1.
function settleMean(g, size, mean) {
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = (i / 255) ** 2.2;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += lin[d[i + c]];
  const gain = sum.map((v, c) => (mean[c] * (d.length / 4)) / v);
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, 255 * (lin[d[i + c]] * gain[c]) ** (1 / 2.2));
  g.putImageData(img, 0, 0);
}

// Weathered ledge rock: grey schist with its grain along u, darker damp seams, lichen crusts and a little rust.
function* drawRock(g, size, rnd, pace) {
  g.fillStyle = '#84878a';
  g.fillRect(0, 0, size, size);
  yield* blobs(g, pace, rnd, size, size, 60, [10, 44], (r) => {
    const t = r();
    return t < 0.45 ? [60, 64, 68, 0.5] : t < 0.8 ? [168, 164, 154, 0.42] : [124, 112, 96, 0.4];
  });
  // foliation: thin streaks along the beds, dark and pale
  yield* strokes(g, pace, rnd, size, size, 260, { len: [14, 70], width: [0.5, 1.8], wobble: 1.1, lean: 0.1, across: true, colour: (r) => (r() < 0.6 ? `rgba(44,46,50,${0.16 + r() * 0.2})` : `rgba(206,204,196,${0.12 + r() * 0.16})`) });
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.55 ? 'rgba(36,38,42,0.38)' : 'rgba(220,216,206,0.32)';
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.6, 1 + rnd() * 0.8);
    if (i % 300 === 299 && pace.due(g)) yield;
  }
  // lichen: crusts grown from many small rounds, pale grey-green and a few ochre, thin enough for the rock to show through
  for (let i = 0; i < 30; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 4 + rnd() * rnd() * 15;
    const ochre = rnd() < 0.2;
    const rounds = 6 + Math.floor(r);
    wrap(size, size, x, y, r * 1.6, (qx, qy) => {
      for (let k = 0; k < rounds; k++) {
        const a = hash2(i, k, 53) * TAU;
        const q = r * Math.sqrt(hash2(i, k, 54));
        const rr = r * (0.18 + 0.3 * hash2(i, k, 55));
        const grad = g.createRadialGradient(qx + Math.cos(a) * q, qy + Math.sin(a) * q, rr * 0.3, qx + Math.cos(a) * q, qy + Math.sin(a) * q, rr);
        grad.addColorStop(0, ochre ? 'rgba(178,150,88,0.3)' : 'rgba(190,198,176,0.32)');
        grad.addColorStop(0.8, ochre ? 'rgba(170,140,80,0.22)' : 'rgba(178,188,166,0.26)');
        grad.addColorStop(1, 'rgba(120,124,112,0)');
        g.fillStyle = grad;
        g.fillRect(qx + Math.cos(a) * q - rr, qy + Math.sin(a) * q - rr, rr * 2, rr * 2);
      }
    });
    if (i % 4 === 3 && pace.due(g)) yield;
  }
  // joints: a few across the beds and more along them
  yield* strokes(g, pace, rnd, size, size, 9, { len: [24, 90], width: [0.8, 1.8], wobble: 4, lean: 1.4, colour: () => 'rgba(24,26,28,0.5)' });
  yield* strokes(g, pace, rnd, size, size, 12, { len: [30, 120], width: [0.7, 1.6], wobble: 2.4, lean: 0.4, across: true, colour: () => 'rgba(26,28,30,0.5)' });
  if (pace.due(g)) yield;
  settleMean(g, size, ROCK_MEAN);
}

// Brook cobbles, wet: rounded stones of many sizes packed in dark gravel, each lit from the side the sun is on (+u and +v, right and up on the canvas).
function* drawCobble(g, size, rnd, pace) {
  g.fillStyle = '#1d1812';
  g.fillRect(0, 0, size, size);
  // gravel first
  for (let i = 0; i < 2600; i++) {
    const t = 52 + rnd() * 70;
    g.fillStyle = rgb(t + 6, t, t - 10, 0.85);
    g.beginPath();
    g.ellipse(rnd() * size, rnd() * size, 0.8 + rnd() * 1.8, 0.7 + rnd() * 1.3, rnd() * 3, 0, TAU);
    g.fill();
    if (i % 200 === 199 && pace.due(g)) yield;
  }
  // stream stones are dark with wet and with the film on them, a few paler ones dried on top
  const tones = [[96, 98, 94], [78, 80, 80], [112, 106, 96], [92, 82, 68], [68, 70, 66], [124, 118, 108], [86, 70, 56]];
  const placed = [];
  // big stones first so the small ones fill between them, then all are painted small to big
  for (let i = 0; i < 520; i++) {
    const r = size * (i < 12 ? 0.05 + rnd() * 0.045 : i < 70 ? 0.022 + rnd() * 0.022 : 0.008 + rnd() * 0.012);
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = rnd() * size;
      const y = rnd() * size;
      let free = true;
      for (const q of placed) {
        const dx = Math.abs(x - q[0]);
        const dy = Math.abs(y - q[1]);
        if (Math.hypot(Math.min(dx, size - dx), Math.min(dy, size - dy)) < (r + q[2]) * 0.86) {
          free = false;
          break;
        }
      }
      if (!free) continue;
      const outline = Array.from({ length: 9 }, () => 0.8 + rnd() * 0.32);
      placed.push([x, y, r, rnd() * 3, 0.62 + rnd() * 0.34, pick(rnd, tones), 0.75 + rnd() * 0.45, rnd(), outline]);
      break;
    }
    if (i % 40 === 39 && pace.due()) yield;
  }
  placed.sort((p, q) => p[2] - q[2]);
  for (let i = 0; i < placed.length; i++) {
    const [x, y, r, turn, flat, tone, gain, mossy, outline] = placed[i];
    // a worn stone: an uneven outline of nine points, never a disc
    const stone = (qx, qy, grow) => {
      g.beginPath();
      for (let k = 0; k < outline.length; k++) {
        const a = (k / outline.length) * TAU;
        const px = Math.cos(a) * r * grow * outline[k];
        const py = Math.sin(a) * r * flat * grow * outline[k];
        const fx = qx + px * Math.cos(turn) - py * Math.sin(turn);
        const fy = qy + px * Math.sin(turn) + py * Math.cos(turn);
        if (k === 0) g.moveTo(fx, fy);
        else g.lineTo(fx, fy);
      }
      g.closePath();
      g.fill();
    };
    wrap(size, size, x, y, r * 1.6, (qx, qy) => {
      g.fillStyle = 'rgba(8,6,4,0.6)';
      stone(qx - r * 0.2, qy + r * 0.2, 1.04);
      const grad = g.createRadialGradient(qx + r * 0.3, qy - r * 0.3, r * 0.1, qx, qy, r * 1.1);
      grad.addColorStop(0, rgb(tone[0] * gain * 1.12, tone[1] * gain * 1.12, tone[2] * gain * 1.1));
      grad.addColorStop(0.6, rgb(tone[0] * gain, tone[1] * gain, tone[2] * gain));
      grad.addColorStop(1, rgb(tone[0] * gain * 0.5, tone[1] * gain * 0.5, tone[2] * gain * 0.52));
      g.fillStyle = grad;
      stone(qx, qy, 1);
      // moss on the dry top of a big stone
      if (mossy < 0.3 && r > size * 0.02) {
        const m = g.createRadialGradient(qx + r * 0.1, qy - r * 0.1, 0, qx + r * 0.1, qy - r * 0.1, r * 0.7);
        m.addColorStop(0, 'rgba(78,98,48,0.7)');
        m.addColorStop(1, 'rgba(78,98,48,0)');
        g.fillStyle = m;
        g.beginPath();
        g.ellipse(qx, qy, r, r * flat, turn, 0, TAU);
        g.fill();
      }
    });
    if (i % 12 === 11 && pace.due(g)) yield;
  }
}

// Moss in cushions: each a soft dome, pale on its crown and dark where it meets the next, with a few needles and old leaves caught in it.
function* drawMoss(g, size, rnd, pace) {
  g.fillStyle = '#3c4a28';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 5 + rnd() * rnd() * 20;
    const t = rnd();
    const c = t < 0.5 ? [98, 118, 62] : t < 0.8 ? [80, 104, 52] : t < 0.93 ? [122, 130, 70] : [108, 96, 52];
    wrap(size, size, x, y, r, (qx, qy) => {
      const grad = g.createRadialGradient(qx + r * 0.2, qy - r * 0.2, 0, qx, qy, r);
      grad.addColorStop(0, rgb(c[0] * 1.14, c[1] * 1.12, c[2] * 1.06, 0.9));
      grad.addColorStop(0.7, rgb(c[0] * 0.8, c[1] * 0.82, c[2] * 0.8, 0.75));
      grad.addColorStop(1, rgb(c[0] * 0.5, c[1] * 0.55, c[2] * 0.5, 0));
      g.fillStyle = grad;
      g.fillRect(qx - r, qy - r, r * 2, r * 2);
    });
    if (i % 12 === 11 && pace.due(g)) yield;
  }
  for (let i = 0; i < 5200; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? 'rgba(34,48,24,0.42)' : v < 0.9 ? 'rgba(146,160,88,0.42)' : 'rgba(176,156,88,0.4)';
    g.fillRect(rnd() * size, rnd() * size, 1.2, 1.8);
    if (i % 300 === 299 && pace.due(g)) yield;
  }
  g.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI;
    const len = 4 + rnd() * 7;
    g.strokeStyle = rnd() < 0.6 ? 'rgba(150,104,70,0.7)' : 'rgba(70,48,36,0.7)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
}

// New lumber, grain along u. Two boards are stacked in v so neighbouring planks can differ.
function* drawPlank(g, size, rnd, pace) {
  for (let board = 0; board < 2; board++) {
    if (pace.due(g)) yield;
    const y0 = (board * size) / 2;
    const h = size / 2;
    g.save();
    g.beginPath();
    g.rect(0, y0, size, h);
    g.clip();
    // paler and cooler than the lumber looks: the low sun adds the yellow
    g.fillStyle = board ? '#e8e4d6' : '#f0ece0';
    g.fillRect(0, y0, size, h);
    for (let i = 0; i < 46; i++) {
      const y = y0 + rnd() * h;
      g.strokeStyle = rnd() < 0.6 ? `rgba(168,146,118,${0.12 + rnd() * 0.2})` : `rgba(240,236,222,${0.15 + rnd() * 0.2})`;
      g.lineWidth = 0.6 + rnd() * 2;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(size * 0.3, y + (rnd() - 0.5) * 9, size * 0.7, y + (rnd() - 0.5) * 9, size, y);
      g.stroke();
    }
    // a knot, and the grey of weather along one edge
    const kx = size * (0.2 + rnd() * 0.6);
    const ky = y0 + h * (0.3 + rnd() * 0.4);
    for (let r = 9; r > 1; r -= 2) {
      g.strokeStyle = `rgba(104,74,46,${0.2 + (9 - r) * 0.06})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(kx, ky, r * 1.6, r, 0, 0, TAU);
      g.stroke();
    }
    const grey = g.createLinearGradient(0, y0, 0, y0 + h);
    grey.addColorStop(0, 'rgba(150,146,136,0.35)');
    grey.addColorStop(0.25, 'rgba(150,146,136,0)');
    grey.addColorStop(0.9, 'rgba(150,146,136,0)');
    grey.addColorStop(1, 'rgba(120,112,100,0.4)');
    g.fillStyle = grey;
    g.fillRect(0, y0, size, h);
    g.restore();
  }
}

// Needle duff under the hemlocks: a damp red-brown mat of short needles, twigs and cone scales, with paler dry needles on top.
function* drawDuff(g, size, rnd, pace) {
  g.fillStyle = '#6e4e3a';
  g.fillRect(0, 0, size, size);
  yield* blobs(g, pace, rnd, size, size, 60, [10, 50], (r) => {
    const t = r();
    return t < 0.5 ? [64, 44, 32, 0.5] : t < 0.85 ? [150, 110, 80, 0.4] : [96, 86, 56, 0.35];
  });
  g.lineCap = 'round';
  for (let i = 0; i < 6400; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI;
    const len = 3 + rnd() * 5;
    const t = rnd();
    g.strokeStyle = t < 0.3 ? 'rgba(196,152,110,0.6)' : t < 0.68 ? 'rgba(140,94,66,0.62)' : t < 0.92 ? 'rgba(58,38,28,0.66)' : 'rgba(222,190,150,0.6)';
    g.lineWidth = 0.9;
    wrap(size, size, x, y, len, (qx, qy) => {
      g.beginPath();
      g.moveTo(qx, qy);
      g.lineTo(qx + Math.cos(a) * len, qy + Math.sin(a) * len);
      g.stroke();
    });
    if (i % 100 === 99 && pace.due(g)) yield;
  }
  // twigs and cone scales
  for (let i = 0; i < 26; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * TAU;
    const len = 10 + rnd() * 30;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(46,34,26,0.85)' : 'rgba(112,96,84,0.8)';
    g.lineWidth = 1 + rnd() * 1.2;
    wrap(size, size, x, y, len, (qx, qy) => {
      g.beginPath();
      g.moveTo(qx, qy);
      g.quadraticCurveTo(qx + Math.cos(a + 0.3) * len * 0.5, qy + Math.sin(a + 0.3) * len * 0.5, qx + Math.cos(a) * len, qy + Math.sin(a) * len);
      g.stroke();
    });
  }
  for (let i = 0; i < 60; i++) {
    g.fillStyle = 'rgba(50,34,26,0.75)';
    g.beginPath();
    g.ellipse(rnd() * size, rnd() * size, 2 + rnd() * 2, 1.5 + rnd(), rnd() * 3, 0, TAU);
    g.fill();
  }
}

// Mown hayfield in October seen from above: short tufts with no grain to them, clover in darker rounds, straw and bare thatch between.
function* drawGrass(g, size, rnd, pace) {
  const k = size / 256; // drawn for 256 texels a tile: on a larger tile every blade is as long in m
  // stubble and regrowth: olive under straw
  g.fillStyle = '#5a5e32';
  g.fillRect(0, 0, size, size);
  yield* blobs(g, pace, rnd, size, size, 70, [10 * k, 46 * k], (r) => {
    const t = r();
    return t < 0.35 ? [50, 78, 38, 0.45] : t < 0.65 ? [112, 122, 58, 0.36] : [150, 132, 78, 0.4];
  });
  g.lineCap = 'round';
  for (let i = 0; i < (k > 1 ? 4000 : 2600); i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    // a tuft: a few blades out of one point, every way round
    const t = rnd();
    const c = t < 0.32 ? [92, 128, 60] : t < 0.55 ? [58, 88, 42] : t < 0.82 ? [160, 150, 84] : [194, 174, 110];
    const blades = Math.round((3 + Math.floor(rnd() * 4)) * (k > 1 ? 1.6 : 1));
    const reach = (2 + rnd() * 4.5) * k;
    const lit = 0.8 + rnd() * 0.4;
    wrap(size, size, x, y, reach + 2, (qx, qy) => {
      g.fillStyle = 'rgba(22,30,14,0.4)';
      g.beginPath();
      g.arc(qx - 0.8 * k, qy + 0.8 * k, reach * 0.55, 0, TAU);
      g.fill();
      g.lineWidth = 0.9 * Math.sqrt(k);
      for (let j = 0; j < blades; j++) {
        const a = hash2(i, j, 61) * TAU;
        const l = reach * (0.5 + 0.5 * hash2(i, j, 62));
        // a blade is paler toward its tip
        const tip = 0.85 + 0.3 * hash2(i, j, 63);
        g.strokeStyle = rgb(c[0] * lit * tip, c[1] * lit * tip, c[2] * lit * tip, 0.78);
        g.beginPath();
        g.moveTo(qx, qy);
        g.lineTo(qx + Math.cos(a) * l, qy + Math.sin(a) * l);
        g.stroke();
      }
    });
    if (i % 60 === 59 && pace.due(g)) yield;
  }
  // cut stems: pale specks, each with its shadow away from the sun
  for (let i = 0; i < 2600 * k * k; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const w = 1 + rnd();
    if (rnd() < 0.7) {
      g.fillStyle = 'rgba(30,34,16,0.4)';
      g.fillRect(x - w, y + w * 0.6, w * 1.4, w);
      g.fillStyle = 'rgba(206,190,128,0.6)';
    } else g.fillStyle = 'rgba(34,46,22,0.45)';
    g.fillRect(x, y, w, w);
    if (i % 300 === 299 && pace.due(g)) yield;
  }
}

// ---------------------------------------------------------------- bark

function* drawBark(g, kind, rnd, pace) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  if (kind === 'maple' || kind === 'conifer') {
    const warm = kind === 'conifer';
    g.fillStyle = warm ? '#665040' : '#857e72';
    g.fillRect(0, 0, W, H);
    yield* blobs(g, pace, rnd, W, H, 40, [20, 60], (r) => (warm ? [92, 68, 52, 0.5] : [118 + r() * 40, 112 + r() * 36, 100 + r() * 30, 0.5]));
    // furrows, then the lit edge of each plate beside them, then cross cracks
    yield* strokes(g, pace, rnd, W, H, warm ? 150 : 210, { len: [40, 210], width: warm ? [3, 7] : [2, 5], wobble: 2.4, lean: 0.05, colour: () => (warm ? 'rgba(50,36,26,0.5)' : 'rgba(54,48,38,0.48)') });
    yield* strokes(g, pace, rnd, W, H, 170, { len: [20, 120], width: [1.2, 3], wobble: 1.6, lean: 0.05, colour: () => (warm ? 'rgba(136,106,86,0.4)' : 'rgba(172,166,152,0.42)') });
    yield* strokes(g, pace, rnd, W, H, 260, { len: [6, 28], width: [0.8, 1.6], wobble: 1, lean: 0.3, colour: () => 'rgba(46,40,32,0.3)' });
    // lichen on the maple
    if (!warm) yield* blobs(g, pace, rnd, W, H, 14, [8, 22], () => [166, 174, 148, 0.35]);
  } else if (kind === 'birch') {
    g.fillStyle = '#e6e9e2';
    g.fillRect(0, 0, W, H);
    yield* blobs(g, pace, rnd, W, H, 30, [20, 70], (r) => (r() < 0.5 ? [194, 202, 196, 0.5] : [250, 250, 244, 0.5]));
    // salmon under-bark where it has peeled
    yield* blobs(g, pace, rnd, W, H, 8, [10, 30], () => [222, 190, 160, 0.45]);
    g.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      // lenticels: thin dark horizontal dashes
      const x = rnd() * W;
      const y = rnd() * H;
      const len = 4 + rnd() * rnd() * 34;
      const dy = (rnd() - 0.5) * 1.5;
      g.strokeStyle = `rgba(40,38,36,${0.35 + rnd() * 0.5})`;
      g.lineWidth = 0.8 + rnd() * 1.4;
      for (const ox of [-W, 0, W]) {
        g.beginPath();
        g.moveTo(x + ox, y);
        g.lineTo(x + ox + len, y + dy);
        g.stroke();
      }
      if (i % 60 === 59 && pace.due(g)) yield;
    }
    for (let i = 0; i < 7; i++) {
      // branch scars: black chevrons
      const x = 20 + rnd() * (W - 40);
      const y = 20 + rnd() * (H - 40);
      const w = 14 + rnd() * 22;
      g.fillStyle = 'rgba(26,26,24,0.9)';
      g.beginPath();
      g.moveTo(x - w, y + w * 0.5);
      g.quadraticCurveTo(x, y - w * 0.9, x + w, y + w * 0.5);
      g.quadraticCurveTo(x, y - w * 0.25, x - w, y + w * 0.5);
      g.fill();
      g.beginPath();
      g.ellipse(x, y - w * 0.1, w * 0.28, w * 0.2, 0, 0, TAU);
      g.fill();
    }
    for (let i = 0; i < 10; i++) {
      // peeling curls
      const x = rnd() * W;
      const y = rnd() * H;
      const len = 30 + rnd() * 70;
      g.strokeStyle = 'rgba(120,118,110,0.7)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + len * 0.3, y - 3, x + len * 0.7, y + 3, x + len, y);
      g.stroke();
      g.fillStyle = 'rgba(255,255,250,0.6)';
      g.fillRect(x, y + 1.5, len, 3);
    }
  } else {
    // beech: smooth, pale, mottled, with a green film of algae
    g.fillStyle = '#979990';
    g.fillRect(0, 0, W, H);
    yield* blobs(g, pace, rnd, W, H, 70, [12, 46], (r) => {
      const t = r();
      return t < 0.4 ? [176, 178, 168, 0.5] : t < 0.75 ? [110, 112, 104, 0.45] : [120, 122, 90, 0.4];
    });
    yield* strokes(g, pace, rnd, W, H, 60, { len: [10, 50], width: [0.6, 1.4], wobble: 0.8, lean: 0.02, colour: () => 'rgba(70,72,66,0.3)' });
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(52,52,48,0.75)';
      g.beginPath();
      g.ellipse(rnd() * W, rnd() * H, 8 + rnd() * 8, 3 + rnd() * 3, 0, 0, TAU);
      g.fill();
    }
  }
}

// ---------------------------------------------------------------- sign

// stroke letters in a unit box, y down; no font is loaded and every platform draws the same board
const GLYPHS = {
  S: [[[0.95, 0.15], [0.75, 0.02], [0.3, 0], [0.06, 0.14], [0.05, 0.33], [0.25, 0.47], [0.72, 0.54], [0.94, 0.68], [0.95, 0.86], [0.72, 0.99], [0.28, 1], [0.04, 0.86]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0.64], [0.8, 0.64]]],
  P: [[[0, 1], [0, 0], [0.68, 0], [0.96, 0.1], [1, 0.26], [0.96, 0.42], [0.68, 0.52], [0, 0.52]]],
  R: [[[0, 1], [0, 0], [0.68, 0], [0.96, 0.1], [1, 0.26], [0.96, 0.42], [0.68, 0.52], [0, 0.52]], [[0.5, 0.52], [1, 1]]],
  U: [[[0, 0], [0, 0.7], [0.14, 0.92], [0.5, 1], [0.86, 0.92], [1, 0.7], [1, 0]]],
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
};
// the serifs a router leaves at the ends of the strokes, drawn thinner
const SERIFS = {
  S: [[[0.95, 0.02], [0.95, 0.22]], [[0.04, 0.78], [0.04, 0.99]]],
  A: [[[-0.14, 1], [0.16, 1]], [[0.84, 1], [1.14, 1]]],
  P: [[[-0.16, 1], [0.18, 1]], [[-0.16, 0], [0, 0]]],
  R: [[[-0.16, 1], [0.18, 1]], [[-0.16, 0], [0, 0]], [[0.84, 1], [1.14, 1]]],
  U: [[[-0.16, 0], [0.16, 0]], [[0.84, 0], [1.16, 0]]],
  N: [[[-0.16, 1], [0.16, 1]], [[-0.16, 0], [0, 0]], [[0.84, 0], [1.16, 0]]],
};

function* drawSign(g, rnd, pace) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const bw = W * 0.75;
  // the board: dark stained pine gone grey at its edges, grain along its length
  g.fillStyle = '#4a3a2d';
  g.fillRect(0, 0, bw, H);
  for (let i = 0; i < 90; i++) {
    const y = rnd() * H;
    g.strokeStyle = rnd() < 0.55 ? `rgba(30,20,12,${0.15 + rnd() * 0.25})` : `rgba(120,98,74,${0.1 + rnd() * 0.2})`;
    g.lineWidth = 0.5 + rnd() * 1.8;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(bw * 0.3, y + (rnd() - 0.5) * 7, bw * 0.7, y + (rnd() - 0.5) * 7, bw, y + (rnd() - 0.5) * 3);
    g.stroke();
  }
  if (pace.due(g)) yield;
  // a knot or two, and the weather that has bleached the top edge and the ends
  for (let i = 0; i < 2; i++) {
    g.fillStyle = 'rgba(28,18,10,0.55)';
    g.beginPath();
    g.ellipse(bw * (0.1 + 0.8 * rnd()), H * (0.1 + 0.8 * rnd()), 2.5 + rnd() * 2, 1.5 + rnd(), 0, 0, TAU);
    g.fill();
  }
  const fade = g.createLinearGradient(0, 0, 0, H * 0.25);
  fade.addColorStop(0, 'rgba(150,142,130,0.55)');
  fade.addColorStop(1, 'rgba(150,140,124,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, bw, H * 0.25);
  for (const x of [0, bw - 10]) {
    g.fillStyle = 'rgba(140,128,110,0.3)';
    g.fillRect(x, 0, 10, H);
  }
  // a routed groove round the edge
  g.strokeStyle = 'rgba(22,14,8,0.75)';
  g.lineWidth = 2;
  g.strokeRect(7, 7, bw - 14, H - 14);
  g.strokeStyle = 'rgba(200,184,150,0.35)';
  g.lineWidth = 1;
  g.strokeRect(8.5, 8.5, bw - 14, H - 14);
  // the routed name, painted cream in the groove: a dark wall above each stroke, the lit floor of it, then the paint
  const text = ['SAP', 'RUN'];
  const lh = H * 0.3;
  const lw = lh * 0.66;
  const pitch = lw * 1.5;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [dx, dy, colour, width] of [[-1, -1.3, 'rgba(18,10,4,0.85)', lh * 0.22], [0.7, 0.9, 'rgba(120,100,72,0.6)', lh * 0.2], [0, 0, '#e3d6b6', lh * 0.15]]) {
    g.strokeStyle = colour;
    text.forEach((word, row) => {
      const x0 = (bw - (word.length - 1) * pitch - lw) / 2;
      const y0 = row === 0 ? H * 0.13 : H * 0.57;
      [...word].forEach((ch, k) => {
        for (const [lines, scale] of [[GLYPHS[ch], 1], [SERIFS[ch], 0.6]]) {
          g.lineWidth = width * scale;
          for (const line of lines) {
            g.beginPath();
            line.forEach(([x, y], i) => {
              const px = x0 + k * pitch + x * lw + dx;
              const py = y0 + y * lh + dy;
              if (i) g.lineTo(px, py);
              else g.moveTo(px, py);
            });
            g.stroke();
          }
        }
      });
    });
  }
  // two screw heads at the posts
  for (const x of [bw * 0.12, bw * 0.88]) {
    g.fillStyle = 'rgba(30,26,22,0.9)';
    g.beginPath();
    g.arc(x, H * 0.5, 2.6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(160,150,135,0.7)';
    g.beginPath();
    g.arc(x - 0.6, H * 0.5 - 0.6, 1.1, 0, TAU);
    g.fill();
  }
  // the blaze: a brushed rectangle of marker blue, thin at its edges
  g.fillStyle = '#11589c';
  g.fillRect(bw, 0, W - bw, H);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(30,110,180,0.35)' : 'rgba(10,60,120,0.35)';
    g.fillRect(bw + rnd() * (W - bw), rnd() * H, 1 + rnd() * 2, 4 + rnd() * 14);
  }
}

// ---------------------------------------------------------------- computed textures

// The sun cookie: the share of area brighter than a value, so a threshold of 1 - openness lights exactly that share of the ground.
// u is horizontal across the sun, v is up as seen from the sun: a trunk is a bar along v and lands on the ground as a long shadow.
function* computeCookie(size, rnd, pace) {
  const n = size * size;
  const f = new Float32Array(n);
  // gaps in the canopy: wide in u and squat in v, because the low sun stretches v along the ground
  const stamp = function* (count, radius, squat, gain) {
    for (let i = 0; i < count; i++) {
      const cx = rnd() * size;
      const cy = rnd() * size;
      const ru = radius[0] + rnd() * (radius[1] - radius[0]);
      const rv = ru * (squat[0] + rnd() * (squat[1] - squat[0]));
      const amp = gain * (0.6 + rnd() * 0.4);
      for (let y = Math.floor(cy - rv); y <= cy + rv; y++) {
        // by rows: the first wide stamp runs before the loop is compiled and is slow
        if ((y & 7) === 0 && pace.due()) yield;
        const dy = (y - cy) / rv;
        const row = ((y % size) + size) % size * size;
        for (let x = Math.floor(cx - ru); x <= cx + ru; x++) {
          const dx = (x - cx) / ru;
          const q = 1 - dx * dx - dy * dy;
          if (q > 0) f[row + (((x % size) + size) % size)] += amp * q * q;
        }
      }
    }
  };
  // a broad swell under everything, so no two places tie and the lit share grows smoothly with the openness
  yield* stamp(26, [size * 0.2, size * 0.36], [0.5, 0.9], 0.1);
  yield* stamp(36, [size * 0.045, size * 0.13], [0.4, 0.7], 1);
  // gaps between branches, 1 to 2 m across: they break the shade between the pools
  yield* stamp(170, [size * 0.016, size * 0.042], [0.4, 0.8], 0.85);
  // flecks of 0.15 to 0.5 m, strong enough to stay lit under a closed canopy
  yield* stamp(340, [size * 0.006, size * 0.02], [0.5, 0.9], 1);
  // leaf clusters inside the gaps
  yield* stamp(220, [size * 0.01, size * 0.03], [0.6, 1], -0.26);
  if (pace.due()) yield;
  // bend the round stamps into the ragged shapes of gaps between crowns; the trunks come after, so they stay straight
  const round = f.slice();
  const seed = Math.floor(rnd() * 1e6);
  const ease = (t) => t * t * (3 - 2 * t);
  const drift = (x, y, cells, s) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = ease(fx - ix);
    const ty = ease(fy - iy);
    const a = hash2(ix % cells, iy % cells, s);
    const b = hash2((ix + 1) % cells, iy % cells, s);
    const c = hash2(ix % cells, (iy + 1) % cells, s);
    const d = hash2((ix + 1) % cells, (iy + 1) % cells, s);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty - 0.5;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // inside the row too: the first rows run before this loop is compiled
      if ((x & 63) === 0 && pace.due()) yield;
      const sx = x + size * (0.075 * drift(x, y, 9, seed) + 0.03 * drift(x, y, 26, seed + 1)) + size;
      const sy = y + size * (0.075 * drift(x, y, 9, seed + 2) + 0.03 * drift(x, y, 26, seed + 3)) + size;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const tx = sx - ix;
      const ty = sy - iy;
      const r0 = (iy % size) * size;
      const r1 = ((iy + 1) % size) * size;
      const c0 = ix % size;
      const c1 = (ix + 1) % size;
      f[y * size + x] = (round[r0 + c0] * (1 - tx) + round[r0 + c1] * tx) * (1 - ty) + (round[r1 + c0] * (1 - tx) + round[r1 + c1] * tx) * ty;
    }
  }
  if (pace.due()) yield;
  // trunks between the sun and the ground: soft-edged bars with soft ends, darker for the near ones
  let low = 0;
  for (let i = 0; i < n; i++) if (f[i] < low) low = f[i];
  if (pace.due()) yield;
  const taper = size * 0.04;
  for (let x = rnd() * size * 0.08; x < size - size * 0.03;) {
    const half = size * (0.004 + rnd() * rnd() * 0.011);
    const dark = 0.55 + rnd() * 0.45;
    const y0 = rnd() * size;
    const len = size * (0.3 + rnd() * 0.45);
    for (let j = 0; j < len; j++) {
      const end = Math.min(1, j / taper, (len - j) / taper);
      const row = (Math.floor(y0 + j) % size) * size;
      for (let k = Math.floor(x - half * 2); k <= x + half * 2; k++) {
        const t = Math.abs(k - x) / half;
        const shade = t < 1 ? 1 : Math.max(0, 2 - t);
        const o = row + (((k % size) + size) % size);
        f[o] = low + (f[o] - low) * (1 - dark * end * shade * shade * (3 - 2 * shade));
      }
    }
    x += size * (0.03 + rnd() * 0.09);
  }
  if (pace.due()) yield;
  // rank of every texel through a histogram: the result is uniform on 0 to 1
  let top = 0;
  for (let i = 0; i < n; i++) if (f[i] - low > top) top = f[i] - low;
  if (pace.due()) yield;
  const BINS = 8192;
  const hist = new Uint32Array(BINS + 1);
  for (let i = 0; i < n; i++) {
    if ((i & 8191) === 0 && pace.due()) yield;
    hist[1 + Math.min(BINS - 1, Math.floor(((f[i] - low) / top) * BINS))]++;
  }
  for (let b = 1; b <= BINS; b++) hist[b] += hist[b - 1];
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if ((i & 8191) === 0 && pace.due()) yield;
    const t = ((f[i] - low) / top) * BINS;
    const b = Math.min(BINS - 1, Math.floor(t));
    out[i] = Math.round((255 * (hist[b] + (hist[b + 1] - hist[b]) * (t - b))) / n);
  }
  return out;
}

// Four independent channels of tiling value noise, three octaves each. Shaders read this and never compute noise.
function* computeNoise(size, cells, seed, pace) {
  const data = new Uint8Array(size * size * 4);
  const ease = (t) => t * t * (3 - 2 * t);
  for (let ch = 0; ch < 4; ch++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let sum = 0;
        let amp = 0.6;
        let cs = cells;
        for (let o = 0; o < 3; o++) {
          const fx = (x / size) * cs;
          const fy = (y / size) * cs;
          const ix = Math.floor(fx);
          const iy = Math.floor(fy);
          const tx = ease(fx - ix);
          const ty = ease(fy - iy);
          const s = seed + ch * 7 + o * 31;
          const a = hash2(ix % cs, iy % cs, s);
          const b = hash2((ix + 1) % cs, iy % cs, s);
          const c = hash2(ix % cs, (iy + 1) % cs, s);
          const d = hash2((ix + 1) % cs, (iy + 1) % cs, s);
          sum += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
          amp *= 0.5;
          cs *= 2;
        }
        data[(y * size + x) * 4 + ch] = Math.max(0, Math.min(255, (sum / 1.05) * 255));
      }
      if (pace.due()) yield;
    }
  }
  return data;
}

// Soft round sprite for mist and dust, one channel.
function computeGlow(size) {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2));
      const q = 1 - r * r;
      data[y * size + x] = Math.round(255 * q * q * (0.35 + 0.65 * q));
    }
  }
  return data;
}

// ---------------------------------------------------------------- the set

function mipped(texture, { colour = true, repeat = true, anisotropy = 4 } = {}) {
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  return texture;
}

function dataTexture(w, h, format, options) {
  const channels = format === RedFormat ? 1 : 4;
  const texture = mipped(new DataTexture(new Uint8Array(w * h * channels), w, h, format), options);
  texture.unpackAlignment = 1;
  return texture;
}

// size: side in texels of the atlas and the litter, from the tier (1024, or 512 on the low tier).
// lazy: nothing is drawn until prepare() runs; the texture objects exist at once, so materials can be built before it.
// In node the set has its shape and prepare() draws nothing: there is no canvas.
export function createTextures({ size = 1024, seed = 7, lazy = false } = {}) {
  const timings = {}; // ms per texture, total, and slice: [ms, texture] of the longest step of prepare()
  const jobs = [];
  const all = [];
  // every texture draws from its own stream, so adding one does not change the others
  const stream = (name) => {
    let h = seed >>> 0;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x9e3779b1) >>> 0;
    return lcg(h);
  };
  const keep = (texture) => {
    all.push(texture);
    return texture;
  };
  // a canvas texture and the job that draws it; draw is a generator that yields when the pacer says its slice is used up
  const drawn = (name, w, h, draw, options) => {
    const c = canvas(w, h);
    const texture = keep(mipped(new CanvasTexture(c), options));
    jobs.push([name, function* (pace) {
      const g = c.getContext('2d', { willReadFrequently: true });
      yield* draw(g, stream(name), pace);
      settle(g);
      texture.needsUpdate = true;
    }]);
    return texture;
  };

  const atlas = keep(dataTexture(size, size, RGBAFormat, { repeat: false, anisotropy: 4 }));
  jobs.push(['atlas', function* (pace) {
    const c = canvas(size, size);
    const g = c.getContext('2d', { willReadFrequently: true });
    yield* drawAtlas(g, size, stream('atlas'), pace);
    if (pace.due(g)) yield;
    const img = g.getImageData(0, 0, size, size);
    yield* padAtlas(img.data, size, pace);
    atlas.image.data = new Uint8Array(img.data.buffer);
    atlas.needsUpdate = true;
    // the canvas was only a drawing board
    c.width = c.height = 0;
  }]);

  const cookie = keep(dataTexture(512, 512, RedFormat, { colour: false, anisotropy: 4 }));
  jobs.push(['cookie', function* (pace) {
    cookie.image.data = yield* computeCookie(512, stream('cookie'), pace);
    cookie.needsUpdate = true;
  }]);
  const noise = keep(dataTexture(128, 128, RGBAFormat, { colour: false, anisotropy: 1 }));
  jobs.push(['noise', function* (pace) {
    noise.image.data = yield* computeNoise(128, 16, seed + 41, pace);
    noise.needsUpdate = true;
  }]);
  const glow = keep(dataTexture(128, 128, RedFormat, { colour: false, repeat: false, anisotropy: 1 }));
  jobs.push(['glow', function* () {
    glow.image.data = computeGlow(128);
    glow.needsUpdate = true;
  }]);

  const set = {
    size, seed, timings,
    atlas,
    bark: {
      maple: drawn('bark.maple', 256, 512, (g, rnd, pace) => drawBark(g, 'maple', rnd, pace)),
      beech: drawn('bark.beech', 256, 512, (g, rnd, pace) => drawBark(g, 'beech', rnd, pace)),
      birch: drawn('bark.birch', 256, 512, (g, rnd, pace) => drawBark(g, 'birch', rnd, pace)),
      conifer: drawn('bark.conifer', 256, 512, (g, rnd, pace) => drawBark(g, 'conifer', rnd, pace)),
    },
    litter: drawn('litter', size, size, (g, rnd, pace) => drawLitter(g, size, rnd, pace), { anisotropy: 8 }),
    dirt: drawn('dirt', 512, 512, (g, rnd, pace) => drawDirt(g, 512, rnd, pace), { anisotropy: 8 }),
    rock: drawn('rock', 256, 256, (g, rnd, pace) => drawRock(g, 256, rnd, pace)),
    moss: drawn('moss', 256, 256, (g, rnd, pace) => drawMoss(g, 256, rnd, pace)),
    plank: drawn('plank', 256, 256, (g, rnd, pace) => drawPlank(g, 256, rnd, pace)),
    duff: drawn('duff', 256, 256, (g, rnd, pace) => drawDuff(g, 256, rnd, pace), { anisotropy: 8 }),
    grass: drawn('grass', size / 2, size / 2, (g, rnd, pace) => drawGrass(g, size / 2, rnd, pace), { anisotropy: 8 }),
    cobble: drawn('cobble', 256, 256, (g, rnd, pace) => drawCobble(g, 256, rnd, pace), { anisotropy: 8 }),
    sign: drawn('sign', 256, 128, (g, rnd, pace) => drawSign(g, rnd, pace), { repeat: false }),
    cookie, noise, glow,
    ready: false,
    // Draws what is not drawn yet. Every step is one slice of about SLICE ms on any machine: resume it several times a frame.
    // A yielded number is the progress from 0 to 1. Without a document (node) there is nothing to draw on and it ends at once.
    * prepare() {
      if (typeof document === 'undefined') return;
      const count = jobs.length;
      const pace = pacer();
      let total = 0;
      let longest = 0;
      while (jobs.length) {
        const [name, job] = jobs.shift();
        let spent = 0;
        const steps = job(pace);
        for (;;) {
          pace.start();
          const t0 = pace.clock();
          const step = steps.next();
          const dt = pace.clock() - t0;
          spent += dt;
          if (dt > longest) {
            longest = dt;
            timings.slice = [Math.round(dt * 10) / 10, name];
          }
          if (step.done) break;
          yield (count - jobs.length - 1) / count;
        }
        timings[name] = Math.round(spent * 10) / 10;
        total += spent;
        yield (count - jobs.length) / count;
      }
      if (!set.ready) timings.total = Math.round(total * 10) / 10;
      set.ready = true;
    },
    // Sends one texture a step to the GPU, so the first frame does not upload them all at once.
    * upload(renderer) {
      for (let i = 0; i < all.length; i++) {
        renderer.initTexture(all[i]);
        yield (i + 1) / all.length;
      }
    },
    // bytes on the GPU with full mip chains
    bytes() {
      let sum = 0;
      for (const t of all) if (t.image) sum += Math.round(t.image.width * t.image.height * (t.format === RedFormat ? 1 : 4) * (4 / 3));
      return sum;
    },
    dispose() {
      for (const t of all) t.dispose();
    },
  };
  if (!lazy) for (const step of set.prepare()) void step;
  return set;
}

// Rear shock: Öhlins TXC2Air, trunnion mount, 165 x 45. The air can hangs from the gusset
// bolt and the damper head sits on the swingarm trunnion. Both groups live in the frame
// body and are re-aimed at each other every frame, so the damper body telescopes into the can.

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const MM = 0.001;

// Stations in mm. s runs from the gusset bolt toward the trunnion, Zs from the trunnion toward the bolt.
const WIPER_S = 107.4;
const BODY_R = 13.45;
const BODY_END_ZS = 87.6; // hidden end; longer would poke through the cone at bottom-out
const COLLAR_ZS = 12.2;
const HEAD_REAR = 18.9; // reservoir barrel face behind the trunnion
const SLEEVE_R = 18.65;
const BAND = [49.1, 81.5]; // printed band on the air sleeve
const VALVE_PHI = 35 * DEG;
const VALVE_LEAN = 12 * DEG;
const BOSS_R = 5.0; // valve boss, a round lobe about the valve axis
// Mode lever in its lock-out detent, swung toward the non-drive side. Straight ahead (0) its tip meets the bottle cage at bottom-out.
const LEVER_SWING = 43 * DEG;
const RING_R = 0.75;
const RING_REST_ZS = 13.0; // sag ring against the collar
const YELLOW = '#d8a700';
const INK = '#111112';
const FONT = '"Helvetica Neue", Arial, sans-serif';

const smooth = (t) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

// Signed distances in mm for the head block: rounded cylinder (a along its axis), rounded box, soft union.
const sdCyl = (a, u, v, r, half, e) => {
  const dr = Math.hypot(u, v) - r + e;
  const da = Math.abs(a) - half + e;
  return Math.min(Math.max(dr, da), 0) + Math.hypot(Math.max(dr, 0), Math.max(da, 0)) - e;
};
const sdBox = (x, y, z, hx, hy, hz, e) => {
  const qx = Math.abs(x) - hx + e;
  const qy = Math.abs(y) - hy + e;
  const qz = Math.abs(z) - hz + e;
  return Math.min(Math.max(qx, qy, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) - e;
};
const blend = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

// Head block in shock coordinates (x toward the top tube, y rearward from the trunnion, z drive side).
function headSdf(x, y, z) {
  let d = sdCyl(y + 1.6, x, z, 15.0, 10.6, 0.8); // core and collar round the damper body
  d = blend(d, sdCyl(y - 5.45, x - 12, z, 13.75, 13.45, 1.2), 5); // reservoir barrel on top
  d = blend(d, sdBox(x + 11.75, y - 2.5, z + 1, 12.25, 10.5, 12.5, 5), 5); // adjuster platform underneath
  d = blend(d, sdCyl(x + 18.65, y - 3, z + 5, 13, 6.65, 1.4), 4); // seat for the compression knob
  d = blend(d, sdCyl(x + 10.95, y + 3, z - 16, 6.3, 8.95, 0.8), 3); // boss for the rebound knob
  return blend(d, sdCyl(z, x, y, 10.5, 16, 3), 4); // roots of the trunnion arms; the arms themselves are lathed
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// Text at a size given in drawing units; canvas fonts misbehave at sizes of a few px. Returns the advance.
function label(g, str, x, y, size, style, align = 'left') {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, size / 100);
  g.font = `${style} 100px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillText(str, 0, 0);
  const w = (g.measureText(str).width * size) / 100;
  g.restore();
  return w;
}

function poly(g, pts, close) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
  g.stroke();
}

// Rectangle with cut corners, as a closed centre line.
const octagon = (x0, y0, x1, y1, c) => [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];

// First generation sleeve artwork. Drawn in mm: x from the trunnion edge of the band toward the
// eyelet, y round the sleeve from 150 deg (above the drive side) down through the underside.
function drawBand(g, w, h) {
  const len = BAND[1] - BAND[0];
  const circ = TAU * SLEEVE_R;
  const X = (s) => BAND[1] - s;
  const Y = (phi) => ((150 - phi) / 360) * circ;
  g.fillStyle = '#19191b';
  g.fillRect(0, 0, w, h);
  g.scale(w / len, h / circ);

  // Yellow rectangle logo, reading from the trunnion toward the eyelet with the letter tops toward the top tube.
  const lx = X(80);
  const ly = Y(123);
  const lh = Y(91) - ly;
  rrect(g, lx, ly, 28, lh, 1.2);
  g.fillStyle = YELLOW;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 0.26;
  rrect(g, lx + 0.8, ly + 0.8, 26.4, lh - 1.6, 0.7);
  g.stroke();
  // Letters are drawn as centre lines, stroked black and then narrower in yellow, which leaves outlined capitals.
  const cap = 6.1;
  const weight = 1.16;
  const a = weight / 2;
  const b = cap - a;
  const mid = cap / 2;
  const c = 0.8;
  const glyphs = [
    [4.2, [octagon(a, a, 4.2 - a, b, c)], true],
    [4.0, [[[a, a], [a, b]], [[4.0 - a, a], [4.0 - a, b]], [[a, mid], [4.0 - a, mid]]]],
    [3.3, [[[a, a], [a, b], [3.3 - a, b]]]],
    [weight, [[[a, a], [a, b]]]],
    [4.2, [[[a, b], [a, a], [4.2 - a, b], [4.2 - a, a]]]],
    [4.2, [[[4.2 - a, a], [a + c, a], [a, a + c], [a, mid - c], [a + c, mid], [4.2 - a - c, mid], [4.2 - a, mid + c], [4.2 - a, b - c], [4.2 - a - c, b], [a, b]]]],
  ];
  const gap = 0.7;
  const tx = lx + 2.6;
  const ty = ly + lh - 2.0 - cap;
  g.lineJoin = 'miter';
  g.miterLimit = 2.5;
  g.lineCap = 'square';
  let endX = tx;
  for (const [stroke, colour] of [[weight, INK], [0.36, YELLOW]]) {
    g.lineWidth = stroke;
    g.strokeStyle = colour;
    let x = tx;
    for (const [gw, lines, closed] of glyphs) {
      g.save();
      g.translate(x, ty);
      for (const line of lines) poly(g, line, closed);
      g.restore();
      x += gw + gap;
    }
    endX = x - gap;
    // Umlaut squares above the O.
    const inset = (weight - stroke) / 2;
    g.fillStyle = colour;
    for (const ux of [0.3, 2.0]) g.fillRect(tx + ux + inset, ty - 1.5 + inset, 1.0 - 2 * inset, 1.0 - 2 * inset);
  }
  // Registered mark above the end of the S.
  g.lineCap = 'butt';
  g.lineWidth = 0.16;
  g.strokeStyle = INK;
  g.beginPath();
  g.arc(endX - 0.2, ty - 0.85, 0.42, 0, TAU);
  g.stroke();

  // Model name under the eyelet end of the rectangle.
  g.fillStyle = '#f1f1f1';
  let mx = X(63.4);
  const my = Y(75) - 0.15;
  mx += label(g, 'TXC', mx, my, 3.5, 'italic 900') + 0.15;
  mx += label(g, '2', mx, my, 3.5, '300') + 0.3;
  label(g, 'AIR', mx, my, 1.6, '700');

  // Warning text under the can, running round the sleeve with the letter tops toward the trunnion.
  g.save();
  g.translate(X(53.4), Y(18));
  g.rotate(-Math.PI / 2);
  g.fillStyle = YELLOW;
  [
    'WARNING! 350 PSI MAX. Contents under pressure;',
    'Incinerating or disassembling a pressurized unit',
    'may result in SEVERE INJURY OR DEATH;',
    "Consult owner's manual before servicing.",
  ].forEach((line, i) => label(g, line, 0, (i - 1.5) * 1.28 + 0.4, 1.12, '700', 'center'));
  g.restore();

  // Large Ö emblem on the non-drive side, at the size printed on the longer 185 mm sleeve: the two squares run off
  // the trunnion edge of the band and the ring off the eyelet edge. It leans 15 deg and stops just short of the top
  // of the sleeve, so nothing wraps onto the drive side. Local x runs across the letter, y down it from the ring's top edge.
  g.save();
  g.translate(X(BAND[1] - 13.4), Y(-112));
  g.rotate(-Math.PI / 2 - 15.4 * DEG);
  g.lineCap = 'butt';
  g.miterLimit = 4;
  // Each shape is solid yellow with a black keyline set in from its edge.
  const rim = 1.7;
  const key = 1.3;
  const fill = 10.6;
  // The ring is stroked on its centre line: 41.8 wide over the outside, with 9.3 mm corner cuts.
  const reach = fill / 2 + key + rim;
  const ring = octagon(reach - 20.9, reach, 20.9 - reach, 80, 9.3 - 0.586 * reach);
  for (const [extra, colour] of [[key + rim, YELLOW], [key, INK], [0, YELLOW]]) {
    g.strokeStyle = colour;
    g.lineWidth = fill + 2 * extra;
    poly(g, ring, true);
    g.fillStyle = colour;
    const d = key + rim - extra;
    for (const x of [-17.4, 1.8]) g.fillRect(x + d, d - 18, 15.6 - 2 * d, 15.6 - 2 * d);
  }
  g.restore();
}

// White laser marks and the lever logo, one atlas. Regions are [x, y, w, h] in px.
const MARK = { logo: [0, 0, 128, 128], part: [0, 136, 256, 56], reb: [128, 0, 128, 40], comp: [128, 48, 128, 40] };
function drawMarks(g) {
  g.fillStyle = '#f2f2f2';
  g.strokeStyle = '#f2f2f2';
  g.lineWidth = 9;
  rrect(g, 36, 46, 56, 62, 12);
  g.stroke();
  g.fillRect(42, 16, 15, 15);
  g.fillRect(71, 16, 15, 15);
  label(g, 'MTBM 2324', 128, 160, 26, '700', 'center');
  g.fillRect(56, 172, 144, 5);
  for (const [str, y] of [['R', 30], ['C', 78]]) {
    label(g, str, 134, y, 30, '700');
    label(g, '>>>', 164, y - 1, 26, '700');
    label(g, '+', 226, y, 30, '700');
  }
}

export function build(ctx) {
  const { THREE, SPEC, mats, U, bodies } = ctx;
  const { SHOCK } = SPEC;
  const V3 = THREE.Vector3;
  const M4 = THREE.Matrix4;

  const matte = mats.custom('shock.matte', (T) => new T.MeshStandardMaterial({ color: 0x1d1e21, metalness: 0.35, roughness: 0.74 }));
  // Anodised and plated trim shares one vertex-coloured material to save draw calls.
  const ano = mats.custom('shock.ano', (T) => new T.MeshStandardMaterial({ vertexColors: true, metalness: 1.0, roughness: 0.32 }));
  const sagRubber = mats.custom('shock.sagRing', (T) => new T.MeshStandardMaterial({ color: 0x124e8e, metalness: 0.0, roughness: 0.7 }));
  const bandMat = mats.custom('shock.band', (T) => new T.MeshStandardMaterial({
    map: U.artTexture(1024, 2048, drawBand), metalness: 0.1, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  const markMat = mats.custom('shock.marks', (T) => new T.MeshStandardMaterial({
    map: U.artTexture(256, 256, drawMarks), transparent: true, metalness: 0.0, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  const gloss = mats.blackGloss;
  const GOLD_CAP = 0xd1a939;
  const GOLD_KNOB = 0xd09325;
  const BLUE = 0x0059ac;
  const SILVER = 0xc8c8c8;
  const BRASS = 0xc9a24a;
  const SOCKET = 0x121212;

  // Shock coordinates in mm: +Y from the gusset bolt toward the trunnion, +X toward the top tube, +Z drive side.
  const AX = new V3(0, 1, 0);
  const UP = new V3(1, 0, 0);
  const DOWN = new V3(-1, 0, 0);
  const DS = new V3(0, 0, 1);
  const ONE = new V3(1, 1, 1);
  const basis = (ex, ey, ez, o) => new M4().makeBasis(ex, ey, ez).setPosition(o);
  const aim = (dir, at) => new M4().compose(at, new THREE.Quaternion().setFromUnitVectors(AX, dir.clone().normalize()), ONE);
  // Clock angle round the shock: 0 is straight down (away from the top tube), 90 deg is the drive side.
  const radial = (phi) => new V3(-Math.cos(phi), 0, Math.sin(phi));
  // Plane facing down at depth d below the axis: shape x to the drive side, shape y rearward, extrusion downward.
  const below = (d, y, z) => basis(DS, AX, DOWN, new V3(-d, y, z));

  const bake = (geo, m, color) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (color !== undefined) {
      const c = new THREE.Color(color);
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
    }
    return g;
  };
  const mesh = (parts, material) => new THREE.Mesh(U.mergeGeometries(parts).scale(MM, MM, MM), material);
  const custom = (pos, nor, uv, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  // Lathe about +Y from [r, y, soft] points, creased unless soft. Walk the outside in +y for outward faces.
  const lathe = (profile, segments = 48) => {
    const pts = [];
    profile.forEach(([r, y, soft], i) => {
      pts.push(new THREE.Vector2(r, y));
      if (!soft && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, y));
    });
    return new THREE.LatheGeometry(pts, segments);
  };
  // Prism from a polar outline r(theta), bevelled, spanning 0..height along the extrusion.
  const prism = (rOf, n, height, bevel) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * TAU;
      pts.push(new THREE.Vector2(rOf(t) * Math.cos(t), rOf(t) * Math.sin(t)));
    }
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), {
      depth: height - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2,
    });
    return g.translate(0, 0, bevel);
  };

  // ---------------------------------------------------------------- can group
  // Fixed to the gusset bolt: eye tab, end cap, valve, air sleeve, seal head.
  const capParts = [];
  const canGloss = [];
  const canTrim = [];
  {
    const cap = lathe([
      [0, 12.5], [11.5, 12.5], [18.4, 20, 1], [20.4, 22.5, 1], [21.2, 24.2, 1], [21.45, 26, 1],
      [21.45, 38, 1], [21.1, 41, 1], [20.4, 43.5, 1], [20.2, 44.5],
    ], 56);
    // The cone flattens across the bike toward the eye tab, which leaves a facet on each face of the tab.
    const p = cap.attributes.position;
    const n = cap.attributes.normal;
    const v = new V3();
    for (let i = 0; i < p.count; i++) {
      const k = 0.552 + 0.448 * smooth((p.getY(i) - 12.5) / 11.7);
      p.setZ(i, p.getZ(i) * k);
      v.set(n.getX(i), n.getY(i), n.getZ(i) / k).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    capParts.push(bake(cap));

    // Eye tab: a flat blade between the gusset plates, running on into the cone.
    const tab = new THREE.Shape();
    tab.moveTo(19, -12.3);
    tab.lineTo(19, 12.3);
    tab.lineTo(0, 10);
    tab.absarc(0, 0, 10, Math.PI / 2, Math.PI * 1.5, false);
    tab.lineTo(19, -12.3);
    const bore = new THREE.Path();
    bore.absarc(0, 0, 6.4, 0, TAU, true);
    tab.holes.push(bore);
    const tabGeo = new THREE.ExtrudeGeometry(tab, { depth: 11.5, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelOffset: -0.6, bevelSegments: 2, curveSegments: 20 });
    capParts.push(bake(tabGeo, basis(AX, UP, new V3(0, 0, -1), new V3(0, 0, 5.75))));

    // Valve boss: a rounded forged lobe that rises out of the end cap onto the valve axis and ends in a machined face.
    const er = radial(VALVE_PHI);
    const valveDir = AX.clone().multiplyScalar(Math.cos(VALVE_LEAN)).addScaledVector(er, Math.sin(VALVE_LEAN));
    const valveAt = (s) => AX.clone().multiplyScalar(s).addScaledVector(er, 27.7 + (s - 58) * Math.tan(VALVE_LEAN));
    const bossPath = new THREE.CatmullRomCurve3([
      ...[[30, 15.5], [34, 20.4]].map(([s, r]) => AX.clone().multiplyScalar(s).addScaledVector(er, r)), valveAt(38.5), valveAt(44), valveAt(49),
    ]);
    const bossEdge = 0.6;
    capParts.push(bake(U.sweep(bossPath, (t) => BOSS_R - bossEdge * smooth((t - 0.93) / 0.07), 22, 20)));
    capParts.push(bake(lathe([[BOSS_R - bossEdge, 0], [0, 0]], 20), aim(valveDir, valveAt(49))));
    // Schrader stem leaning away from the sleeve.
    capParts.push(bake(lathe([[3, 0], [3, 5]], 14), aim(valveDir, valveAt(47.5))));
    // The owner's brass valve cap, centred 58 mm from the bolt.
    const valveCap = lathe([
      [4.4, 0], [5.5, 1], [5.5, 3.1], [5.15, 3.4], [5.15, 3.9], [5.5, 4.2], [5.5, 11], [5.0, 12.6, 1], [3.6, 13.6, 1], [0, 14, 1],
    ], 24);
    canTrim.push(bake(valveCap, aim(valveDir, valveAt(58 - 7 * Math.cos(VALVE_LEAN))), BRASS));

    // Shoulder ring, sleeve, flange, waist, neck band and wiper lip.
    canGloss.push(bake(lathe([
      [20.2, 44.5], [20.0, 46, 1], [18.9, 48.3, 1], [SLEEVE_R, 49.1], [SLEEVE_R, 84.6], [22.0, 85.8], [22.1, 92.8, 1], [21.8, 93.6, 1],
      [21.0, 94, 1], [18.6, 94.6, 1], [17.4, 96, 1], [17.4, 100.5], [18.0, 100.9, 1], [18.35, 101.5, 1], [18.35, 104.7, 1],
      [18.0, 105.4, 1], [17.2, 105.7], [15.8, 105.7], [15.8, WIPER_S], [13.6, WIPER_S],
    ], 56)));
    // Garter spring in the wiper lip, the only bright metal on the can.
    canTrim.push(bake(new THREE.TorusGeometry(15.4, 0.6, 6, 40).rotateX(Math.PI / 2).translate(0, 107, 0), null, SILVER));
  }
  // Printed band: u runs from the eyelet edge (1) to the trunnion edge (0), v round the sleeve from 150 deg downward.
  const bandGeo = (() => {
    const n = 64;
    const r = SLEEVE_R + 0.08;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= n; i++) {
      const e = radial((150 - (i / n) * 360) * DEG);
      for (let j = 0; j < 2; j++) {
        pos.push(r * e.x, BAND[j], r * e.z);
        nor.push(e.x, 0, e.z);
        uv.push(1 - j, 1 - i / n);
      }
      if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
    }
    return custom(pos, nor, uv, idx).scale(MM, MM, MM);
  })();

  // --------------------------------------------------------------- head group
  // Fixed to the trunnion. Here y = -Zs, so the damper body runs toward -y into the can.
  const headGloss = [];
  const headTrim = [];
  const grad = (x, y, z, out) => {
    const h = 0.05;
    return out.set(
      headSdf(x + h, y, z) - headSdf(x - h, y, z),
      headSdf(x, y + h, z) - headSdf(x, y - h, z),
      headSdf(x, y, z + h) - headSdf(x, y, z - h),
    ).normalize();
  };
  // Distance from `o` along unit `d` to the outermost surface of the head, searching inward from `far`.
  const surface = (o, d, far = 46) => {
    let t = far;
    while (t > 0 && headSdf(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t) > 0) t -= 0.5;
    if (t <= 0) return 0;
    let lo = t;
    let hi = t + 0.5;
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2;
      if (headSdf(o.x + d.x * m, o.y + d.y * m, o.z + d.z * m) > 0) hi = m;
      else lo = m;
    }
    return lo;
  };
  // Forged head block: sections along the shock axis, each sampled on rays from a point inside the core and the barrel.
  const headGeo = (() => {
    const cx = 5;
    const y0 = -COLLAR_ZS;
    const y1 = HEAD_REAR;
    const ys = [y0 + 0.02, y0 + 0.35, y0 + 0.9];
    for (let y = y0 + 1.7; y < y1 - 1.6; y += 0.9) ys.push(y);
    ys.push(y1 - 0.9, y1 - 0.35, y1 - 0.02);
    const na = 96;
    const pos = [];
    const nor = [];
    const idx = [];
    const o = new V3();
    const d = new V3();
    const g = new V3();
    ys.forEach((y, j) => {
      for (let i = 0; i < na; i++) {
        const th = (i / na) * TAU;
        d.set(Math.cos(th), 0, Math.sin(th));
        const r = Math.max(surface(o.set(cx, y, 0), d), 0.01);
        pos.push(cx + d.x * r, y, d.z * r);
        grad(cx + d.x * r, y, d.z * r, g);
        nor.push(g.x, g.y, g.z);
        if (j < ys.length - 1) {
          const a = j * na + i;
          const b = a + na;
          const c = j * na + ((i + 1) % na);
          idx.push(a, b, c, b, c + na, c);
        }
      }
    });
    // Flat machined faces: the collar underside and the barrel face that carries the gold cap.
    for (const [j, ny] of [[0, -1], [ys.length - 1, 1]]) {
      const base = pos.length / 3;
      pos.push(cx, ys[j], 0);
      nor.push(0, ny, 0);
      for (let i = 0; i < na; i++) {
        pos.push(pos[(j * na + i) * 3], ys[j], pos[(j * na + i) * 3 + 2]);
        nor.push(0, ny, 0);
        const p = base + 1 + i;
        const q = base + 1 + ((i + 1) % na);
        if (ny > 0) idx.push(base, q, p);
        else idx.push(base, p, q);
      }
    }
    return custom(pos, nor, new Float32Array((pos.length / 3) * 2), idx);
  })();
  // Trunnion arms: 15.5 mm bar ends with the M10 bores that the housing bolts thread into.
  const armGeo = () => lathe([[7.75, 10], [7.75, 26.6], [7.45, 27], [5.3, 27], [5.3, 23], [0, 23]], 32);
  const headParts = [bake(headGeo), bake(armGeo().rotateX(Math.PI / 2)), bake(armGeo().rotateX(-Math.PI / 2))];
  {
    // Damper body, gloss black.
    headGloss.push(bake(lathe([[0, -BODY_END_ZS], [BODY_R, -BODY_END_ZS], [BODY_R, -COLLAR_ZS + 1]], 40)));

    // Gold reservoir cap on the barrel face, with its socket.
    headTrim.push(bake(lathe([
      [10, HEAD_REAR - 0.3], [10, HEAD_REAR + 1.4], [9.3, HEAD_REAR + 2.1], [5.4, HEAD_REAR + 2.1],
      [5.0, HEAD_REAR + 1.3], [1.9, HEAD_REAR + 1.3], [1.5, HEAD_REAR + 1.9, 1], [0, HEAD_REAR + 2.0, 1],
    ], 36).translate(12, 0, 0), null, GOLD_CAP));

    // Blue low speed compression knob: five lobes, facing straight down, 5 mm to the non-drive side.
    const lobes = (t) => 7.6 + 3.9 * Math.pow(0.5 + 0.5 * Math.cos(5 * (t - Math.PI / 2)), 1.15);
    headTrim.push(bake(prism(lobes, 70, 5.7, 0.8), below(25.3, 3, -5), BLUE));
    // Mode lever: gloss hub in the middle of the knob and a blade under the damper body, turned about the knob axis to its detent.
    headGloss.push(bake(lathe([[6.25, 0], [6.25, 2.2], [5.7, 2.7], [0, 2.7]], 28), aim(DOWN, new V3(-30.5, 3, -5))));
    const blade = new THREE.Shape([
      [2, 31.2], [2, 33.4], [8, 34], [11, 36], [19, 36], [19.6, 34], [19, 30.5], [10.5, 30.5], [9.2, 31.6], [8, 31.2],
    ].map(([zs, dd]) => new THREE.Vector2(zs, dd)));
    const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 5.6, bevelEnabled: true, bevelThickness: 0.7, bevelSize: 0.7, bevelOffset: -0.7, bevelSegments: 2 });
    // In plan the blade narrows from 9 mm at the hub to 5 mm at the tip.
    const bp = bladeGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const t = Math.min(1, Math.max(0, (bp.getX(i) - 2) / 17.6));
      bp.setZ(i, 2.8 + (bp.getZ(i) - 2.8) * (9 - 4 * t) / 7);
    }
    const swing = new M4().makeTranslation(0, 3, -5).multiply(new M4().makeRotationX(LEVER_SWING)).multiply(new M4().makeTranslation(0, -3, 5));
    headGloss.push(bake(bladeGeo, swing.multiply(basis(new V3(0, -1, 0), DOWN, new V3(0, 0, -1), new V3(0, 0, -2.2)))));

    // Gold rebound knob on the drive side of the centreline, with its hex insert.
    const flutes = (t) => 5.4 - 0.6 * Math.max(0, Math.cos(8 * t));
    headTrim.push(bake(prism(flutes, 48, 6.7, 0.5), below(19.9, -3, 16), GOLD_KNOB));
    headTrim.push(bake(new THREE.CircleGeometry(2.7, 16).rotateY(-Math.PI / 2).translate(-26.65, -3, 16), null, SILVER));
    headTrim.push(bake(new THREE.CircleGeometry(1.6, 6).rotateY(-Math.PI / 2).translate(-26.7, -3, 16), null, SOCKET));

    // Torx screw on the shoulder between the drive-side face and the underside.
    const screwDir = new V3(-10, 0, 8.5).normalize();
    const screwAt = new V3(0, 10.5, 0);
    screwAt.addScaledVector(screwDir, surface(screwAt, screwDir));
    headTrim.push(bake(lathe([[3.1, -1.6], [3.1, 0.5], [2.7, 0.8], [1.6, 0.8], [1.6, 0.3], [0, 0.3]], 16), aim(screwDir, screwAt), SILVER));
  }
  // Marks: a grid in the plane (o; eu, ev) facing eu x ev, pressed onto the head where `press` is set.
  const markParts = [];
  const mark = (region, o, eu, ev, w, h, press) => {
    const nu = press ? 8 : 1;
    const nv = press ? 3 : 1;
    const n = new V3().crossVectors(eu, ev);
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    const p = new V3();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        p.copy(o).addScaledVector(eu, (i / nu - 0.5) * w).addScaledVector(ev, (j / nv - 0.5) * h);
        if (press) {
          p.addScaledVector(n, -30);
          p.addScaledVector(n, surface(p, n, 60) + 0.12);
        }
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        uv.push((region[0] + (i / nu) * region[2]) / 256, 1 - (region[1] + (1 - j / nv) * region[3]) / 256);
        if (i < nu && j < nv) {
          const a = j * (nu + 1) + i;
          idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
        }
      }
    }
    markParts.push(bake(custom(pos, nor, uv, idx)));
  };
  // The hub logo turns with the lever.
  mark(MARK.logo, new V3(-33.25, 3, -5), DS.clone().applyAxisAngle(UP, LEVER_SWING), AX.clone().applyAxisAngle(UP, LEVER_SWING), 9, 9, false);
  mark(MARK.part, new V3(20, 6.5, 0), new V3(0, 0, -1), AX, 20, 4.4, true);
  mark(MARK.reb, new V3(-17, -2, 16), new V3(0, -1, 0), UP, 9, 2.8, true);
  mark(MARK.comp, new V3(-21, 5.5, -16), AX, UP, 9, 2.8, true);

  // ----------------------------------------------------------------- assemble
  const can = new THREE.Group();
  can.name = 'shock-can';
  const capMesh = mesh(capParts, matte);
  const sleeveMesh = mesh(canGloss, gloss);
  can.add(capMesh, sleeveMesh, new THREE.Mesh(bandGeo, bandMat), mesh(canTrim, ano));

  const head = new THREE.Group();
  head.name = 'shock-head';
  const headMesh = mesh(headParts, matte);
  head.add(headMesh, mesh(headGloss, gloss), mesh(headTrim, ano), mesh(markParts, markMat));
  // Sag ring, parked against the collar where a full stroke leaves it.
  const ring = new THREE.Mesh(new THREE.TorusGeometry((BODY_R + RING_R) * MM, RING_R * MM, 8, 40).rotateX(Math.PI / 2), sagRubber);
  ring.position.y = -RING_REST_ZS * MM;
  head.add(ring);

  const root = U.tag(new THREE.Group(), 'frame', 'Öhlins TXC2Air shock');
  root.name = 'shock';
  root.add(can, head);
  bodies.frame.add(root);

  // The assembler turns shadows on after build; only the three large black parts are worth a shadow draw.
  const casters = [capMesh, sleeveMesh, headMesh];
  let first = true;
  const update = (state) => {
    let mx;
    let my;
    let ex;
    let ey;
    const s = state.shock;
    if (s) {
      mx = s.mount[0];
      my = s.mount[1];
      ex = s.eye[0];
      ey = s.eye[1];
    } else {
      const a = -(state.q.swingarm || 0);
      mx = SHOCK.frameMount[0];
      my = SHOCK.frameMount[1];
      ex = SHOCK.swingarmEye[0] * Math.cos(a) - SHOCK.swingarmEye[1] * Math.sin(a);
      ey = SHOCK.swingarmEye[0] * Math.sin(a) + SHOCK.swingarmEye[1] * Math.cos(a);
    }
    const half = (Math.atan2(ey - my, ex - mx) - Math.PI / 2) / 2;
    can.position.set(mx, my, 0);
    can.quaternion.set(0, 0, Math.sin(half), Math.cos(half));
    head.position.set(ex, ey, 0);
    head.quaternion.copy(can.quaternion);
    if (first) {
      first = false;
      root.traverse((o) => {
        if (o.isMesh && !casters.includes(o)) o.castShadow = false;
      });
    }
  };

  return { update };
}

// Cane Creek Helm MKII, 29 in, 150 mm. Steerer, crown, stanchions and top caps
// ride on body "steer"; the cast lowers, arch, axle and decals on "forkLower".

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const sat = (t) => Math.min(1, Math.max(0, t));
const smooth = (e0, e1, x) => {
  const t = sat((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// Lower-leg stations, metres above the axle along the leg.
const WIPER_TOP = 0.331;
const HEAD_TOP = 0.3257; // top of the cast seal head
const LEG_BOTTOM = -0.014;
const LEG_SEGMENTS = 64;
// Crown stanchion bosses in the steer frame. At full travel the wipers stop 8.5 mm short of BOSS_BOTTOM.
const BOSS_TOP = -0.0185;
const BOSS_BOTTOM = -0.0715;
const BOSS_R = 0.0235;
const STANCHION_BOTTOM = -0.285;
// Post-mount face height above the axle along the caliper radial, and the standard bolt spacing.
const POST_ABOVE_CALIPER = 0.0156;
const POST_SPACING = 0.0742;

export function build({ THREE, SPEC, mats, U, bodies }) {
  const { FORK, PT } = SPEC;
  const legZ = FORK.stanchionSpacing / 2;
  const rSt = FORK.stanchionDia / 2;
  const sx = PT.steer.stanchionTop[0]; // stanchion axis in the steer frame
  const lx = sx - FORK.offset; // and in the forkLower frame
  const noShadow = []; // small parts and decals, taken out of the shadow pass on the first update

  // ------------------------------------------------------------ geometry helpers
  // Closed skin over a stack of rings (arrays of [x, y, z], equal length).
  function loft(rings, flat = false) {
    const m = rings[0].length;
    const pos = [];
    const idx = [];
    for (const ring of rings) for (const p of ring) pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < m; j++) {
        const a = i * m + j;
        const b = i * m + ((j + 1) % m);
        idx.push(a, a + m, b, b, a + m, b + m);
      }
    }
    const cap = (ring, flip) => {
      const base = pos.length / 3;
      const c = [0, 0, 0];
      for (const p of ring) {
        pos.push(p[0], p[1], p[2]);
        for (let k = 0; k < 3; k++) c[k] += p[k] / m;
      }
      pos.push(c[0], c[1], c[2]);
      for (let j = 0; j < m; j++) {
        const j1 = (j + 1) % m;
        if (flip) idx.push(base + j1, base + j, base + m);
        else idx.push(base + j, base + j1, base + m);
      }
    };
    cap(rings[0], false);
    cap(rings[rings.length - 1], true);
    // The signed volume says which way is out, so ring handedness does not matter to callers.
    let vol = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1])
        + pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2])
        + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
    }
    if (vol < 0) {
      for (let t = 0; t < idx.length; t += 3) {
        const s = idx[t + 1];
        idx[t + 1] = idx[t + 2];
        idx[t + 2] = s;
      }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    if (flat) g = g.toNonIndexed();
    g.computeVertexNormals();
    return g;
  }

  // Textured patch; fn(u, v, i, j) returns [x, y, z]. Faces along du x dv, the side text reads from.
  function patch(nu, nv, fn) {
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const p = fn(i / nu, j / nv, i, j);
        pos.push(p[0], p[1], p[2]);
        uv.push(i / nu, j / nv);
      }
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Lathe about +Y from [radius, y] pairs listed counter-clockwise; every corner is a hard edge unless `soft`.
  function lathe(profile, segments = 48, soft = false) {
    const pts = [];
    profile.forEach(([r, y], i) => {
      pts.push(new THREE.Vector2(r, y));
      if (!soft && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, y));
    });
    return new THREE.LatheGeometry(pts, segments);
  }
  // Same, about +Z, from [radius, z] pairs.
  const latheZ = (profile, segments = 40) => lathe(profile, segments).rotateX(Math.PI / 2);

  function mirrorZ(geometry) {
    const g = geometry.clone().scale(1, 1, -1);
    const n = g.index ? g.index.count : g.attributes.position.count;
    const idx = [];
    for (let t = 0; t < n; t += 3) {
      const at = (k) => (g.index ? g.index.getX(t + k) : t + k);
      idx.push(at(0), at(2), at(1));
    }
    g.setIndex(idx);
    return g;
  }

  const superRing = (cx, cy, ax, ay, n, z, count) => {
    const ring = [];
    for (let k = 0; k < count; k++) {
      const a = (k / count) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ring.push([cx + ax * Math.sign(c) * Math.abs(c) ** (2 / n), cy + ay * Math.sign(s) * Math.abs(s) ** (2 / n), z]);
    }
    return ring;
  };

  // Knurled knob about +Y from y0 to its free end y1.
  function knurl(r, depth, teeth, y0, y1, chamfer = 0.0008) {
    const ring = (y, k) => {
      const pts = [];
      for (let i = 0; i < teeth; i++) {
        for (const [f, d] of [[0.08, 0], [0.42, 0], [0.58, depth], [0.92, depth]]) {
          const a = ((i + f) / teeth) * TAU;
          pts.push([(r - d) * k * Math.cos(a), y, (r - d) * k * Math.sin(a)]);
        }
      }
      return pts;
    };
    const dir = Math.sign(y1 - y0);
    return loft([ring(y0, 1), ring(y1 - dir * chamfer, 1), ring(y1, 1 - chamfer / r)], true);
  }

  const prism = (sides, r, y0, y1) => {
    const ring = (y) => Array.from({ length: sides }, (_, i) => [r * Math.cos((i / sides) * TAU), y, r * Math.sin((i / sides) * TAU)]);
    return loft([ring(y0), ring(y1)], true);
  };

  // Rounds a closed polygon by corner cutting.
  function chaikin(pts, rounds = 2) {
    let p = pts;
    for (let k = 0; k < rounds; k++) {
      const q = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i];
        const b = p[(i + 1) % p.length];
        q.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]);
      }
      p = q;
    }
    return p;
  }

  const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    return m;
  };
  const group = (...children) => {
    const g = new THREE.Group();
    for (const c of children) g.add(c);
    return g;
  };
  const finish = (body, g, label, extra = [], shadow = true) => {
    const merged = U.mergeByMaterial(g);
    merged.position.copy(g.position);
    merged.quaternion.copy(g.quaternion);
    merged.traverse((m) => {
      if (m.isMesh && (!shadow || m.material === mats.blackMatte)) noShadow.push(m);
    });
    for (const e of extra) merged.add(e);
    bodies[body].add(U.tag(merged, 'fork', label));
    return merged;
  };

  // --------------------------------------------------------------------- decals
  const decalMaterial = (key, map) => mats.custom(key, () => new THREE.MeshStandardMaterial({
    map, transparent: true, roughness: 0.42, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false,
  }));
  const decal = (geometry, material) => {
    const m = new THREE.Mesh(geometry, material);
    noShadow.push(m);
    return m;
  };

  // Block letters drawn as outlines so the mark does not depend on installed fonts.
  const helmTex = U.artTexture(1024, 192, (g, w, h) => {
    g.scale(w / 872, h / 192);
    const grad = g.createLinearGradient(0, 30, 872, 150);
    grad.addColorStop(0, '#f08ccb');
    grad.addColorStop(0.45, '#dc7cd4');
    grad.addColorStop(1, '#8a58e2');
    g.fillStyle = grad;
    const poly = (pts) => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fill();
    };
    const T = 18;
    const B = 148;
    const S = 38;
    poly([[24, T], [62, T], [62, 64], [176, 64], [176, T], [214, T], [214, B], [176, B], [176, 102], [62, 102], [62, B], [24, B]]);
    poly([[224, T], [374, T], [374, T + S], [262, T + S], [262, 66], [352, 66], [352, 100], [262, 100], [262, B - S], [374, B - S], [374, B], [224, B]]);
    poly([[384, T], [422, T], [422, B - S], [524, B - S], [524, B], [384, B]]);
    poly([[534, B], [534, T], [578, T], [640, 92], [702, T], [746, T], [836, B], [790, B], [728, 60], [640, 142], [572, 62], [572, B]]);
    poly([[24, 158], [843, 158], [851, 170], [24, 170]]);
    g.font = 'italic 900 31px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    g.textBaseline = 'alphabetic';
    g.fillText('MKII', 680, B, 92);
  });
  const helmMat = decalMaterial('fork:helm', helmTex);

  const caneCreekTex = U.artTexture(512, 96, (g, w, h) => {
    g.fillStyle = '#f3f3f0';
    g.font = 'italic 700 60px "Helvetica Neue", Arial, sans-serif';
    g.textBaseline = 'middle';
    // letters are drawn 25 percent taller than the font to match the tall wordmark
    g.save();
    g.scale(1, 1.25);
    g.textAlign = 'right';
    g.fillText('CANE', w * 0.432, (h * 0.53) / 1.25, w * 0.4);
    g.textAlign = 'left';
    g.fillText('CREEK', w * 0.512, (h * 0.53) / 1.25, w * 0.47);
    g.restore();
    g.beginPath();
    g.moveTo(w * 0.437, h * 0.96);
    g.lineTo(w * 0.487, h * 0.04);
    g.lineTo(w * 0.507, h * 0.04);
    g.lineTo(w * 0.457, h * 0.96);
    g.closePath();
    g.fill();
  });
  const caneCreekMat = decalMaterial('fork:canecreek', caneCreekTex);

  // ===================================================================== steer
  // Forged crown: one skin lofted across the bike from boss to boss, then the
  // turned stanchion bosses and the steerer seat added as lathes.
  function crownSkin() {
    const hubR = 0.0275;
    const endR = BOSS_R - 0.0012;
    const zMax = legZ - 0.001;
    const rings = [];
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const z = lerp(-zMax, zMax, i / steps);
      const az = Math.abs(z);
      // plan outline: circles swept from the steerer seat to the stanchion boss, waisted in between
      let xf = -Infinity;
      let xr = Infinity;
      for (let k = 0; k <= 48; k++) {
        const u = k / 48;
        const r = lerp(hubR, endR, u) - 0.0045 * Math.sin(Math.PI * u) ** 2;
        const dz = az - legZ * u;
        if (Math.abs(dz) >= r) continue;
        const half = Math.sqrt(r * r - dz * dz);
        xf = Math.max(xf, sx * u + half);
        xr = Math.min(xr, sx * u - half);
      }
      const yTop = -0.001 - 0.0185 * smooth(0.010, 0.046, az);
      // underside arches up over the tyre and clears the tread by 7 mm at full travel
      const yBot = -0.026 - 0.0447 * sat((az - 0.012) / 0.0315) ** 2.8;
      const n = lerp(3, 4.5, smooth(0.02, 0.05, az));
      rings.push(superRing((xf + xr) / 2, (yTop + yBot) / 2, (xf - xr) / 2, (yTop - yBot) / 2, n, z, 40));
    }
    return loft(rings);
  }

  const black = mats.blackAno;
  const crown = group(mesh(crownSkin(), black));
  // steerer seat under the crown race
  crown.add(mesh(lathe([[0, -0.02], [0.0262, -0.02], [0.0262, -0.0007], [0.0255, 0], [0, 0]], 56), black));
  const bossProfile = [
    [rSt + 0.0003, BOSS_BOTTOM], [0.0228, BOSS_BOTTOM], [0.0241, BOSS_BOTTOM + 0.0014], [0.0241, BOSS_BOTTOM + 0.0092],
    [BOSS_R, BOSS_BOTTOM + 0.0100], [BOSS_R, BOSS_TOP - 0.0016], [0.0219, BOSS_TOP], [0.0192, BOSS_TOP],
    [0.0192, BOSS_TOP + 0.0022], [0.0186, BOSS_TOP + 0.0028], [0, BOSS_TOP + 0.0028],
  ];
  for (const side of [-1, 1]) crown.add(mesh(lathe(bossProfile, 64), black, sx, 0, side * legZ));
  // open bottom of the steerer, seen from under the crown
  const bore = mesh(new THREE.CircleGeometry(0.0125, 32).rotateX(Math.PI / 2), mats.blackMatte, 0, -0.0262, 0);
  crown.add(bore);

  // "CANE CREEK" wrapped on the outside of each boss, reading left to right from that side.
  const bossLabels = [];
  for (const side of [-1, 1]) {
    const arc = 0.058 / BOSS_R;
    const mid = 30 * (Math.PI / 180);
    bossLabels.push(patch(28, 1, (u, v) => {
      const a = mid + side * (u - 0.5) * arc;
      const r = BOSS_R + 0.0003;
      return [sx + r * Math.sin(a), -0.0435 + 0.0109 * v, side * (legZ + r * Math.cos(a))];
    }));
  }
  finish('steer', crown, 'Crown', [decal(U.mergeGeometries(bossLabels), caneCreekMat)]);

  // Tapered steerer, 1.5 in at the crown race to 1 1/8 in, hidden in the head tube; and the crown race.
  const steererTop = PT.steer.stemClamp[1] + 0.017;
  const steerer = group(
    mesh(lathe([[0, -0.002], [0.01905, -0.002], [0.01905, 0.022], [0.0143, 0.085], [0.0143, steererTop], [0.0122, steererTop], [0.0122, steererTop - 0.03], [0, steererTop - 0.03]], 32, true), black),
    mesh(lathe([[0.0199, 0], [0.0258, 0], [0.0258, 0.0014], [0.024, 0.0022], [0.0199, 0.0022]], 56), black),
  );
  finish('steer', steerer, 'Steerer and crown race');

  const stanchionLen = BOSS_BOTTOM + 0.004 - STANCHION_BOTTOM;
  const stanchions = group();
  for (const side of [-1, 1]) {
    stanchions.add(mesh(new THREE.CylinderGeometry(rSt, rSt, stanchionLen, 56, 1, false), mats.stanchion, sx, STANCHION_BOTTOM + stanchionLen / 2, side * legZ));
  }
  finish('steer', stanchions, 'Stanchions, 35 mm');

  // Top caps. Left: air spring valve cap. Right: compression dial of the damper.
  const capBase = BOSS_TOP + 0.0028;
  const purple = mats.purpleAno;
  // The owner's caps are a paler pink lilac than the other anodised parts, close to the grips.
  const capPurple = mats.custom('fork.capPurple', () => new THREE.MeshStandardMaterial({ color: 0x9a5fb8, metalness: 0.9, roughness: 0.4 }));
  const airCap = group(
    mesh(knurl(0.0172, 0.0006, 30, capBase, capBase + 0.0058, 0.0012), capPurple),
    mesh(lathe([[0, capBase + 0.0058], [0.0095, capBase + 0.0058], [0.0095, capBase + 0.0068], [0.0085, capBase + 0.0076], [0, capBase + 0.0076]], 32), capPurple),
  );
  airCap.position.set(sx, 0, -legZ);
  finish('steer', airCap, 'Air spring top cap');

  // One low dial: scalloped rim, four curved spokes like a pinwheel on top, black centre screw.
  const dialTop = capBase + 0.0062;
  // The pockets between the spokes sit in shade on the owner's photo.
  const pocket = mats.custom('fork.dialPocket', () => new THREE.MeshStandardMaterial({ color: 0x6a3f86, metalness: 0.9, roughness: 0.5 }));
  const comp = group(
    mesh(new THREE.RingGeometry(0.004, 0.0126, 32).rotateX(-Math.PI / 2), pocket, 0, dialTop + 0.00005, 0),
    mesh(knurl(0.0165, 0.0012, 12, capBase, dialTop, 0.0008), capPurple),
    mesh(lathe([[0.0152, dialTop - 0.0003], [0.0152, dialTop + 0.0008], [0.0146, dialTop + 0.0012], [0.0128, dialTop + 0.0012], [0.0124, dialTop - 0.0003]], 36), capPurple),
    mesh(lathe([[0.0042, dialTop - 0.0003], [0.0042, dialTop + 0.001], [0.0036, dialTop + 0.0013], [0, dialTop + 0.0013]], 16), capPurple),
    mesh(new THREE.CircleGeometry(0.0021, 6).rotateX(-Math.PI / 2), mats.blackMatte, 0, dialTop + 0.00135, 0),
  );
  for (let k = 0; k < 4; k++) {
    const sections = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const r = lerp(0.0036, 0.013, t);
      const a = k * TAU / 4 + 0.8 * t * t;
      const w = lerp(0.0015, 0.0032, t);
      const at = (side, y) => [r * Math.cos(a) - side * w * Math.sin(a), y, r * Math.sin(a) + side * w * Math.cos(a)];
      sections.push([at(-1, dialTop - 0.0003), at(-1, dialTop + 0.0011), at(1, dialTop + 0.0011), at(1, dialTop - 0.0003)]);
    }
    comp.add(mesh(loft(sections, true), capPurple));
  }
  comp.position.set(sx, 0, legZ);
  finish('steer', comp, 'Compression dial');

  // Travel indicator O-ring on the damper-side stanchion; the wiper pushes it up and it stays there.
  const oring = mesh(new THREE.TorusGeometry(rSt + 0.0009, 0.0011, 8, 32).rotateX(Math.PI / 2), mats.rubber, sx, 0, legZ);
  noShadow.push(oring);
  bodies.steer.add(U.tag(oring, 'fork', 'Travel indicator O-ring'));

  // ================================================================= forkLower
  const gloss = mats.blackGloss;
  const lowers = group();

  // Leg cross-section at height y: 43 mm round around the bushings, slimmer and
  // pushed outboard below so the inner wall clears the rotor by 3 mm, and narrower
  // again at the foot so it stays outboard of the 110 mm hub.
  function legSection(y) {
    const slim = smooth(0.142, 0.100, y);
    const foot = smooth(0.034, 0.016, y);
    const upper = 0.0214 - 0.0005 * sat((0.29 - y) / 0.15);
    const head = smooth(0.2935, 0.2995, y);
    return {
      rx: lerp(lerp(upper, 0.0185, slim), 0.0238, head),
      rz: lerp(lerp(lerp(upper, 0.0177, slim), 0.0150, foot), 0.0238, head),
      shift: 0.0018 * slim + 0.0037 * foot,
    };
  }
  // The brake-side leg has a 45 degree flat on its inner rear, where the outboard
  // half of the caliper body tucks in beside it. The flat passes through RELIEF.
  const RELIEF = [-0.0193, -0.0622];
  const legPoint = (side, y, j, k = 1, lift = 0) => {
    const s = legSection(y);
    const a = (j / LEG_SEGMENTS) * TAU;
    let x = lx + (s.rx * k + lift) * Math.cos(a);
    let z = side * (legZ + s.shift) + (s.rz * k + lift) * Math.sin(a);
    if (side < 0) {
      const fade = 1 - smooth(0.044, 0.060, y) * smooth(0.108, 0.090, y);
      const over = (z - RELIEF[1] - (x - RELIEF[0])) * Math.SQRT1_2 - 0.0105 * fade;
      if (over > 0) {
        x += over * Math.SQRT1_2;
        z -= over * Math.SQRT1_2;
      }
    }
    return [x, y, z];
  };
  function legSkin(side) {
    const stations = [[LEG_BOTTOM, 0.80], [LEG_BOTTOM + 0.0015, 0.90], [LEG_BOTTOM + 0.004, 0.965], [LEG_BOTTOM + 0.008, 1]];
    // the section is straight between 140 and 290 mm, so three rings carry it
    for (let y = 0; y < 0.1475; y += 0.005) stations.push([y, 1]);
    stations.push([0.19, 1], [0.24, 1], [0.29, 1]);
    for (let y = 0.2935; y < 0.3; y += 0.001) stations.push([y, 1]);
    stations.push([HEAD_TOP - 0.0037, 1], [HEAD_TOP - 0.0016, 0.985], [HEAD_TOP - 0.0005, 0.955], [HEAD_TOP, 0.91]);
    return loft(stations.map(([y, k]) => Array.from({ length: LEG_SEGMENTS }, (_, j) => legPoint(side, y, j, k))));
  }
  for (const side of [-1, 1]) lowers.add(mesh(legSkin(side), gloss));

  // Arch: rooted on the front of each leg, swept forward of the stanchions and over
  // the tyre, so it passes in front of the crown at full travel.
  // Rows: x, y, z of the section centre, half width across the band, half depth fore-aft.
  const archHalf = [
    [0.0340, 0.3990, 0, 0.0130, 0.0110], [0.0340, 0.3985, 0.020, 0.0130, 0.0110], [0.0330, 0.3940, 0.036, 0.0135, 0.0105],
    [0.0308, 0.3820, 0.0485, 0.0150, 0.0098], [0.0280, 0.3630, 0.0565, 0.0170, 0.0090], [0.0256, 0.3380, 0.0615, 0.0188, 0.0085],
    [0.0160, 0.3100, 0.0645, 0.0200, 0.0135], [0.0060, 0.2800, 0.0650, 0.0200, 0.0170], [0.0000, 0.2500, 0.0650, 0.0185, 0.0170],
    [-0.0060, 0.2150, 0.0650, 0.0150, 0.0130],
  ];
  const archRows = [...archHalf.slice(1).reverse().map(([x, y, z, a, b]) => [x, y, -z, a, b]), ...archHalf];
  const archPath = new THREE.CatmullRomCurve3(archRows.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.5);
  const ARCH_STEPS = 8 * (archRows.length - 1);
  const ARCH_N = 5;
  const archFrames = [];
  {
    const X = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i <= ARCH_STEPS; i++) {
      const t = i / ARCH_STEPS;
      const f = t * (archRows.length - 1);
      const k = Math.min(archRows.length - 2, Math.floor(f));
      const e = smooth(0, 1, f - k);
      const p = archPath.getPoint(t);
      const T = archPath.getTangent(t);
      const D = X.clone().addScaledVector(T, -X.dot(T)).normalize();
      const W = new THREE.Vector3().crossVectors(T, D);
      archFrames.push({ p, D, W, a: lerp(archRows[k][3], archRows[k + 1][3], e), b: lerp(archRows[k][4], archRows[k + 1][4], e) });
    }
  }
  lowers.add(mesh(loft(archFrames.map(({ p, D, W, a, b }) => superRing(0, 0, a, b, ARCH_N, 0, 32).map(([w, d]) => [
    p.x + W.x * w + D.x * d, p.y + W.y * w + D.y * d, p.z + W.z * w + D.z * d,
  ]))), gloss));

  // Dropouts for the 15 x 110 axle: a boss around the axle and a web up into the leg.
  const DROP_IN = 0.0552;
  const DROP_OUT = 0.081;
  const webOutline = (() => {
    const c1 = [0, 0, 0.0155];
    const c2 = [-0.010, 0.040, 0.011];
    const phi = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]);
    const beta = Math.acos((c1[2] - c2[2]) / Math.hypot(c2[0] - c1[0], c2[1] - c1[1]));
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const a = lerp(phi + beta, phi - beta + TAU, i / 24);
      pts.push([c1[0] + c1[2] * Math.cos(a), c1[1] + c1[2] * Math.sin(a)]);
    }
    for (let i = 0; i <= 12; i++) {
      const a = lerp(phi - beta, phi + beta, i / 12);
      pts.push([c2[0] + c2[2] * Math.cos(a), c2[1] + c2[2] * Math.sin(a)]);
    }
    return pts;
  })();
  const bossZ = latheZ([[0, DROP_IN], [0.0150, DROP_IN], [0.0165, DROP_IN + 0.0015], [0.0165, DROP_OUT - 0.0015], [0.0150, DROP_OUT], [0, DROP_OUT]], 48);
  const webGeo = U.plate(webOutline, 0.0220, gloss, [], 0.001).geometry.translate(0, 0, 0.0665);
  lowers.add(mesh(bossZ, gloss), mesh(mirrorZ(bossZ), gloss), mesh(webGeo, gloss), mesh(mirrorZ(webGeo), gloss));

  // Foot nuts under the legs.
  const footZ = legZ + 0.002;
  lowers.add(mesh(prism(6, 0.0092, LEG_BOTTOM + 0.0005, LEG_BOTTOM - 0.0035), gloss, lx, 0, footZ));
  lowers.add(mesh(prism(6, 0.0092, LEG_BOTTOM + 0.0005, LEG_BOTTOM - 0.0042), gloss, lx, 0, -footZ));
  const dark = mats.blackMatte;
  lowers.add(mesh(new THREE.CircleGeometry(0.0034, 6).rotateX(Math.PI / 2), dark, lx, LEG_BOTTOM - 0.00425, -footZ));

  // Post mounts for a 180 mm rotor on the back of the non-drive leg. The caliper
  // sits tangent to the rotor at PT.forkLower.caliper with its bolts along the radial.
  const cal = PT.forkLower.caliper;
  const calR = Math.hypot(cal[0], cal[1]);
  const rh = [cal[0] / calR, cal[1] / calR];
  const th = [rh[1], -rh[0]];
  const calXY = (t, r) => [rh[0] * r + th[0] * t, rh[1] * r + th[1] * t];
  const faceR = calR + POST_ABOVE_CALIPER;
  const postT = POST_SPACING / 2;
  {
    const up = new THREE.Vector3(rh[0], rh[1], 0);
    const spin = Math.atan2(th[1], th[0]);
    for (const s of [-1, 1]) {
      const len = 0.0075;
      const c = calXY(s * postT, faceR - len / 2);
      const post = mesh(new THREE.CylinderGeometry(0.0065, 0.0065, len, 28), gloss, c[0], c[1], cal[2]);
      post.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      lowers.add(post);
      // foot that ties the post into the strut, which runs outboard of the rotor
      const f = calXY(s * postT, faceR - 0.004);
      const foot = mesh(new THREE.BoxGeometry(0.013, 0.007, 0.0135), gloss, f[0], f[1], cal[2] - 0.0067);
      foot.rotation.z = spin;
      lowers.add(foot);
      const h = calXY(s * postT, faceR + 0.00015);
      const hole = mesh(new THREE.CircleGeometry(0.0031, 20).rotateX(-Math.PI / 2), dark, h[0], h[1], cal[2]);
      hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      lowers.add(hole);
    }
    // 10 mm webs, outboard of the rotor bolt heads
    const strutZ = -0.057;
    // the lower post stands on a brace from the foot of the leg; the upper one sits against the leg
    const lowerStrut = chaikin([
      calXY(-postT + 0.0065, faceR), calXY(-postT - 0.0065, faceR), [-0.088, 0.040], [-0.070, 0.018], [-0.045, -0.002], [-0.028, -0.010],
      [-0.020, -0.010], [-0.020, 0.040], [-0.030, 0.036], [-0.052, 0.034], [-0.072, 0.040], calXY(-postT + 0.0065, faceR - 0.011),
    ]);
    const window = chaikin([[-0.034, 0.004], [-0.034, 0.027], [-0.052, 0.025], [-0.064, 0.027], [-0.052, 0.009]], 2);
    const upperWeb = chaikin([calXY(postT - 0.0065, faceR), calXY(postT + 0.0065, faceR), [-0.014, 0.112], [-0.014, 0.080], calXY(postT - 0.0065, faceR - 0.011)], 1);
    for (const [outline, holes] of [[lowerStrut, [window]], [upperWeb, []]]) {
      const strut = U.plate(outline, 0.010, gloss, holes, 0.001);
      strut.position.z = strutZ;
      lowers.add(strut);
    }
  }

  // Brake hose guide boss on the back of the non-drive leg.
  const GUIDE_Y = 0.262;
  const guideX = lx - legSection(GUIDE_Y).rx;
  lowers.add(mesh(new THREE.BoxGeometry(0.006, 0.011, 0.009), gloss, guideX - 0.0015, GUIDE_Y, -legZ));

  // "HELM" reading down the outside of each leg as in the photos; the rows sit on the leg rings.
  const helmGeos = [];
  for (const side of [-1, 1]) {
    const rows = 40;
    const cols = 20;
    const j0 = side > 0 ? 26 : 58;
    helmGeos.push(patch(rows, cols, (u, v, i, j) => legPoint(side, 0.225 - 0.005 * i, j0 - j, 1, 0.0003)));
  }
  // "CANE CREEK" across the front of the arch.
  const archLabel = (() => {
    const mid = ARCH_STEPS / 2;
    const span = 12;
    const hw = 0.005;
    return patch(2 * span, 6, (u, v, i) => {
      const { p, D, W, a, b } = archFrames[mid + span - i];
      const w = lerp(-hw, hw, v);
      const d = b * (1 - Math.abs(w / a) ** ARCH_N) ** (1 / ARCH_N) + 0.0003;
      return [p.x + W.x * w + D.x * d, p.y + W.y * w + D.y * d, p.z + W.z * w + D.z * d];
    });
  })();
  finish('forkLower', lowers, 'Lowers', [decal(U.mergeGeometries(helmGeos), helmMat), decal(archLabel, caneCreekMat)]);

  // Dust wipers with their garter springs.
  const seals = group();
  const wiperGeo = lathe([
    [0.0186, HEAD_TOP - 0.0006], [0.0214, HEAD_TOP - 0.0006], [0.0214, HEAD_TOP + 0.0012], [0.0206, HEAD_TOP + 0.0032],
    [0.0192, HEAD_TOP + 0.0048], [0.0181, WIPER_TOP], [rSt + 0.0002, WIPER_TOP - 0.001], [rSt + 0.0002, HEAD_TOP - 0.0006],
  ], 56, true);
  const springGeo = new THREE.TorusGeometry(0.0206, 0.0007, 6, 40).rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    seals.add(mesh(wiperGeo, mats.rubber, lx, 0, side * legZ));
    seals.add(mesh(springGeo, mats.steel, lx, HEAD_TOP + 0.0026, side * legZ));
  }
  finish('forkLower', seals, 'Dust wipers', [], false);

  // D-Loc axle: cam lever and brass clamp washer on the brake side, D-shaped locking cap on the drive side.
  const axle = group();
  axle.add(mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 2 * DROP_OUT, 20, 1, true).rotateX(Math.PI / 2), black));
  axle.add(mesh(latheZ([[0, DROP_OUT - 0.0005], [0.0105, DROP_OUT - 0.0005], [0.0105, 0.0905], [0.0095, 0.0915], [0.0062, 0.0915], [0.0062, 0.0898], [0, 0.0898]]), black));
  axle.add(mesh(mirrorZ(latheZ([[0.0072, DROP_OUT - 0.0005], [0.0115, DROP_OUT - 0.0005], [0.0115, 0.0832], [0.0072, 0.0832]])), mats.brass));
  axle.add(mesh(mirrorZ(latheZ([[0, 0.0832], [0.0080, 0.0832], [0.0080, 0.0885], [0, 0.0885]], 24)), black));
  {
    const L = new THREE.Vector3(0.1, 0.995, 0).normalize();
    const Bx = new THREE.Vector3(-L.y, L.x, 0);
    const pivotZ = -0.0905;
    const barrel = mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0145, 24), black, 0, 0, pivotZ);
    barrel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), Bx);
    axle.add(barrel);
    // closed lever, lying up the front of the leg and curving in toward it
    const rings = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      const d = 0.001 + 0.058 * u;
      const hw = lerp(0.0068, 0.0052, u) * lerp(1, 0.72, smooth(0.86, 1, u));
      const ht = lerp(0.0032, 0.0017, u);
      const z = pivotZ - 0.0014 + 0.0055 * u * u;
      rings.push(superRing(0, 0, hw, ht, 3.5, 0, 16).map(([a, b]) => [L.x * d + Bx.x * a, L.y * d + Bx.y * a, z + b]));
    }
    axle.add(mesh(loft(rings), black));
  }
  finish('forkLower', axle, 'D-Loc axle');

  // Rebound knob under the damper leg.
  const rebound = group(mesh(knurl(0.0064, 0.0007, 12, LEG_BOTTOM - 0.0035, LEG_BOTTOM - 0.0145, 0.001), purple, lx, 0, footZ));
  finish('forkLower', rebound, 'Rebound adjuster', [], false);

  // Clip that holds the brake hose behind the non-drive leg.
  const guide = group(
    mesh(new THREE.TorusGeometry(0.0043, 0.0015, 10, 28).rotateX(Math.PI / 2), mats.plasticBlack, guideX - 0.0078, GUIDE_Y, -legZ),
    mesh(new THREE.BoxGeometry(0.004, 0.0075, 0.006), mats.plasticBlack, guideX - 0.0036, GUIDE_Y, -legZ),
  );
  finish('forkLower', guide, 'Brake hose guide', [], false);

  // ---------------------------------------------------------------------- update
  const ringRest = WIPER_TOP - FORK.axleToCrownExtended + 0.0016;
  let ringY = -Infinity;
  let shadowsSet = false;
  // read and put back by whoever takes the bike somewhere else for a while: the ring is then where it was left
  oring.userData.latch = {
    get: () => ringY,
    set(y) {
      ringY = y;
      if (y - y === 0) oring.position.y = y;
    },
  };
  return {
    update(state) {
      if (!shadowsSet) {
        shadowsSet = true;
        for (const m of noShadow) m.castShadow = false;
      }
      const y = Math.min(ringRest + (state.q.forkLower || 0), BOSS_BOTTOM - 0.002);
      if (y > ringY) {
        ringY = y;
        oring.position.y = y;
      }
    },
  };
}

// Drivetrain: Profile Euro bottom bracket, Profile Race cranks, Profile Imperial
// 30t chainring, Shadow Conspiracy Interlock half-link chain, 18t freewheel and
// HT Evo AE03 pedals.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ONE = new THREE.Vector3(1, 1, 1);

// Solid of revolution about +Z from [radius, z] pairs. Interior points are
// doubled so profile corners stay sharp.
function latheZ(profile, segments = 32) {
  const pts = [];
  profile.forEach(([r, z], i) => {
    pts.push(new THREE.Vector2(r, z));
    if (i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, z));
  });
  return new THREE.LatheGeometry(pts, segments).rotateX(Math.PI / 2);
}

// Extrude an XY outline with holes from z0 to z1. The chamfer cuts into the
// outline, so the widest section is the outline itself.
function extrudeZ(outline, holes, z0, z1, bevel = 0) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  return g.translate(0, 0, z0 + bevel);
}

function circlePts(cx, cy, r, n, start = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i / n) * TAU;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

// Move geometries built around +Z so that +Z points along `dir` at `pos`.
function orient(geos, pos, dir) {
  const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, new THREE.Vector3(...dir).normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, ONE);
  for (const g of geos) g.applyMatrix4(m);
  return geos;
}

// Socket-head bolt with the head top at z = 0 facing +Z.
function socketHead(R, h, af, depth = h * 0.8) {
  const rc = af / Math.sqrt(3);
  const c = Math.min(h * 0.3, R * 0.12);
  return {
    metal: [
      latheZ([[R, -h], [R, -c], [R - c, 0]], 20),
      extrudeZ(circlePts(0, 0, R - c, 20), [circlePts(0, 0, rc, 6)], -depth, 0),
    ],
    dark: [new THREE.CircleGeometry(rc * 1.05, 6).translate(0, 0, -depth * 0.9)],
  };
}

// Roller-chain sprocket outline, counter-clockwise, with a tooth valley centred
// on angle `phase`.
function sprocketOutline(teeth, pitchR, seatR, tipH, phase = 0) {
  const pts = [];
  const step = TAU / teeth;
  const half = step / 2;
  const tipHalf = 0.0008 / (pitchR + tipH);
  const seatEnd = (62 * Math.PI) / 180;
  for (let k = 0; k < teeth; k++) {
    const a = phase + k * step;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // u runs along the pitch circle, v radially outward from it
    const local = (u, v) => pts.push([(pitchR + v) * ca - u * sa, (pitchR + v) * sa + u * ca]);
    const polar = (ang, r) => pts.push([r * Math.cos(ang), r * Math.sin(ang)]);
    const su = seatR * Math.sin(seatEnd);
    const sv = -seatR * Math.cos(seatEnd);
    const tr = pitchR + tipH - 0.00035;
    const tu = tr * Math.sin(half - tipHalf);
    const tv = tr * Math.cos(half - tipHalf) - pitchR;
    polar(a - half + tipHalf, tr);
    local(-(su + tu) / 2 + 0.00015, (sv + tv) / 2);
    for (let i = 0; i <= 8; i++) {
      const f = -seatEnd + (2 * seatEnd * i) / 8;
      local(seatR * Math.sin(f), -seatR * Math.cos(f));
    }
    local((su + tu) / 2 - 0.00015, (sv + tv) / 2);
    polar(a + half - tipHalf, tr);
    polar(a + half, pitchR + tipH);
  }
  return pts;
}

// Chainring window centred on the radial at `ang`: an annular sector from rI to
// rO whose straight sides leave spokes of constant width between `count`
// windows. The inner end is a full round, the outer corners are filleted.
function slotOutline(ang, count, spoke, rI, rO, fillet = 0.0034) {
  const half = Math.PI / count;
  const w = spoke / 2;
  const sh = Math.sin(half);
  const ch = Math.cos(half);
  const c = (rI - w) / (1 - sh);
  const rho = c * sh - w;
  const local = [];
  const tOut = Math.sqrt(rO * rO - w * w);
  const thO = half - Math.asin(w / rO);
  const df = fillet / rO;
  // side line under the spoke at +half: t * d - w * n
  const side = (t, sgn) => [t * ch + w * sh, sgn * (t * sh - w * ch)];
  const corner = (sgn) => {
    const p0 = [rO * Math.cos(thO - df), sgn * rO * Math.sin(thO - df)];
    const p1 = side(tOut, sgn);
    const p2 = side(tOut - fillet, sgn);
    const out = [];
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      const a0 = (1 - t) * (1 - t);
      const a1 = 2 * t * (1 - t);
      const a2 = t * t;
      out.push([a0 * p0[0] + a1 * p1[0] + a2 * p2[0], a0 * p0[1] + a1 * p1[1] + a2 * p2[1]]);
    }
    return out;
  };
  for (let i = 1; i < 4; i++) {
    const a = -(thO - df) + (2 * (thO - df) * i) / 4;
    local.push([rO * Math.cos(a), rO * Math.sin(a)]);
  }
  local.push(...corner(1));
  const a0 = Math.PI / 2 + half;
  for (let i = 0; i <= 8; i++) {
    const a = a0 + ((TAU - 2 * a0) * i) / 8;
    local.push([c + rho * Math.cos(a), rho * Math.sin(a)]);
  }
  local.push(...corner(-1).reverse());
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  return local.map(([x, y]) => [x * ca - y * sa, x * sa + y * ca]);
}

// Polygon with softened corners and long edges split, so the result can be
// bent after extrusion.
function roundedPoly(corners, radius, maxEdge = Infinity) {
  const n = corners.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p = corners[i];
    const a = corners[(i + n - 1) % n];
    const b = corners[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(radius, la * 0.45) / la;
    const rb = Math.min(radius, lb * 0.45) / lb;
    const s = [p[0] + (a[0] - p[0]) * ra, p[1] + (a[1] - p[1]) * ra];
    const e = [p[0] + (b[0] - p[0]) * rb, p[1] + (b[1] - p[1]) * rb];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const w0 = (1 - t) * (1 - t);
      const w1 = 2 * t * (1 - t);
      const w2 = t * t;
      raw.push([w0 * s[0] + w1 * p[0] + w2 * e[0], w0 * s[1] + w1 * p[1] + w2 * e[1]]);
    }
  }
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    const q = raw[(i + 1) % raw.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / maxEdge));
    for (let k = 0; k < steps; k++) out.push([p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
  }
  return out;
}

// Label strip wrapped on a tapered tube from a to b, covering the fractions
// s0..s1 of its length and `arc` radians centred on the direction `facing`.
function tubeLabel(a, b, ra, rb, s0, s1, arc, facing, lift = 0.0003) {
  const va = new THREE.Vector3(...a);
  const axis = new THREE.Vector3(...b).sub(va);
  const len = axis.length();
  axis.normalize();
  const f = new THREE.Vector3(...facing);
  f.addScaledVector(axis, -f.dot(axis)).normalize();
  const up = new THREE.Vector3().crossVectors(f, axis);
  const nu = 12;
  const nv = 10;
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    const t = s0 + ((s1 - s0) * i) / nu;
    const r = ra + (rb - ra) * t + lift;
    for (let j = 0; j <= nv; j++) {
      const ang = (j / nv - 0.5) * arc;
      n.copy(f).multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
      p.copy(va).addScaledVector(axis, len * t).addScaledVector(n, r);
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(i / nu, j / nv);
    }
  }
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const k = i * (nv + 1) + j;
      idx.push(k, k + nv + 1, k + nv + 2, k, k + nv + 2, k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// One side plate of a half link: peanut outline, stepped in z between the
// narrow end at x = 0 and the wide end at x = pitch.
function halfLinkPlate(pitch, side) {
  const rn = 0.0039;
  const rw = 0.0043;
  const waist = 0.003;
  const t = 0.001;
  const zNarrow = 0.0017;
  const zWide = 0.0028;
  const xs = [];
  const nEnd = 4;
  const nMid = 8;
  for (let i = 0; i <= nEnd; i++) xs.push(-rn * Math.cos((i / nEnd) * Math.PI * 0.5));
  for (let i = 1; i <= nMid; i++) xs.push((i / nMid) * pitch);
  for (let i = 1; i <= nEnd; i++) xs.push(pitch + rw * Math.sin((i / nEnd) * Math.PI * 0.5));
  const pos = [];
  const idx = [];
  const m = xs.length;
  for (const x of xs) {
    let h;
    if (x < 0) h = Math.sqrt(Math.max(0, rn * rn - x * x));
    else if (x > pitch) h = Math.sqrt(Math.max(0, rw * rw - (x - pitch) * (x - pitch)));
    else {
      const u = x / pitch;
      const ends = rn + (rw - rn) * u;
      h = ends - (ends - waist) * Math.sin(Math.PI * u) ** 2;
    }
    const f = Math.min(1, Math.max(0, (x / pitch - 0.3) / 0.4));
    const zc = zNarrow + (zWide - zNarrow) * f * f * (3 - 2 * f);
    const zo = zc + t / 2;
    const zi = zc - t / 2;
    // four strips with their own vertices: outer face, inner face, top rim, bottom rim
    pos.push(x, h, zo, x, -h, zo, x, h, zi, x, -h, zi, x, h, zo, x, h, zi, x, -h, zo, x, -h, zi);
  }
  const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  for (let k = 0; k < m - 1; k++) {
    const a = k * 8;
    const b = (k + 1) * 8;
    quad(a, a + 1, b + 1, b);
    quad(a + 2, b + 2, b + 3, a + 3);
    quad(a + 4, b + 4, b + 5, a + 5);
    quad(a + 6, a + 7, b + 7, b + 6);
  }
  if (side < 0) {
    for (let i = 2; i < pos.length; i += 3) pos[i] = -pos[i];
    for (let i = 0; i < idx.length; i += 3) {
      const tmp = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = tmp;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function build(ctx) {
  const { SPEC, mats, U, bodies } = ctx;
  const { DRIVE, WHEEL, PT } = SPEC;

  const NR = DRIVE.chainringTeeth;
  const NC = DRIVE.cogTeeth;
  const zLine = DRIVE.chainline;
  const zShell = DRIVE.bbShellWidth / 2;
  const zCup = zShell + 0.011;
  const ringT = 0.0045;
  const zRingIn = zLine - ringT / 2;
  const zRingOut = zLine + ringT / 2;
  const zArm = DRIVE.pedalSpindleZ;
  const armLen = DRIVE.crankLength;

  const chainMat = mats.custom('drivetrain.chain', (T) => new T.MeshStandardMaterial({ color: 0xa3a7ad, metalness: 1, roughness: 0.38 }));
  const freewheelMat = mats.custom('drivetrain.freewheel', (T) => new T.MeshStandardMaterial({ color: 0x7c8086, metalness: 1, roughness: 0.36 }));

  // Decal meshes; they must not cast shadows (switched off on the first update).
  const decals = [];
  const decalMaterial = (key, map) => mats.custom(key, (T) => new T.MeshStandardMaterial({
    map, transparent: true, metalness: 0.2, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }));

  // Collects meshes, then merges them into one mesh per material.
  const batch = () => {
    const g = new THREE.Group();
    return {
      add(material, ...geos) {
        for (const geo of geos.flat()) g.add(new THREE.Mesh(geo, material));
      },
      build: () => U.mergeByMaterial(g),
    };
  };

  // ------------------------------------------------------------ chain path
  // The loop lives in the swingarm frame: chainring centre at the origin, cog
  // centre at the rear axle. The pitch is nudged so a whole number of links
  // closes the loop exactly.
  const axle = PT.swingarm.rearAxle;
  const centres = Math.hypot(axle[0], axle[1]);
  const loopLength = (p) => {
    const rr = (NR * p) / TAU;
    const rc = (NC * p) / TAU;
    const al = Math.asin((rr - rc) / centres);
    return 2 * centres * Math.cos(al) + rr * (Math.PI + 2 * al) + rc * (Math.PI - 2 * al);
  };
  const links = Math.round(loopLength(DRIVE.chainPitch) / DRIVE.chainPitch);
  let lo = DRIVE.chainPitch * 0.98;
  let hi = DRIVE.chainPitch * 1.02;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (loopLength(mid) > links * mid) lo = mid;
    else hi = mid;
  }
  const pitch = (lo + hi) / 2;
  const ringR = (NR * pitch) / TAU;
  const cogR = (NC * pitch) / TAU;
  const alpha = Math.asin((ringR - cogR) / centres);
  const ux = -axle[0] / centres;
  const uy = -axle[1] / centres;
  const nx = -uy;
  const ny = ux;
  const ca = Math.cos(alpha);
  const sa = Math.sin(alpha);
  // tangent-point directions of the top and bottom runs
  const topX = -sa * ux + ca * nx;
  const topY = -sa * uy + ca * ny;
  const botX = -sa * ux - ca * nx;
  const botY = -sa * uy - ca * ny;
  const topAng = Math.atan2(topY, topX);
  const botAng = Math.atan2(botY, botX);
  const runLen = centres * ca;
  const ringArc = ringR * (Math.PI + 2 * alpha);
  const loopLen = links * pitch;
  const path = {
    // top run, from the cog forward to the chainring
    ax: axle[0] + cogR * topX, ay: axle[1] + cogR * topY, adx: ca * ux + sa * nx, ady: ca * uy + sa * ny,
    // bottom run, from the chainring back to the cog
    bx: ringR * botX, by: ringR * botY, bdx: -ca * ux + sa * nx, bdy: -ca * uy + sa * ny,
  };
  const seatR = 0.00395;
  const rollerR = 0.0039;
  // Chain offset that puts rollers in the chainring valleys (one valley lies on
  // the crank arm axis), and the cog rotation that then meshes with the chain.
  const chainPhase = runLen + ringR * topAng;
  const cogPhase = botAng - (chainPhase - 2 * runLen - ringArc) / cogR;

  // ------------------------------------------------------------ bottom bracket
  {
    const gold = [];
    const seal = [];
    for (const side of [1, -1]) {
      const cup = [
        latheZ([
          [0.0158, zShell], [0.0232, zShell], [0.0232, zShell + 0.0018], [0.0205, zShell + 0.0018],
          [0.0205, zCup - 0.0012], [0.0190, zCup], [0.0158, zCup], [0.0158, zCup - 0.0009],
        ], 48),
      ];
      const notched = [];
      const nNotch = 16;
      for (let k = 0; k < nNotch; k++) {
        const a0 = (k / nNotch) * TAU;
        const a1 = ((k + 1) / nNotch) * TAU;
        const d = 0.0019 / 0.0222;
        for (let i = 0; i <= 3; i++) {
          const a = a0 + d + ((a1 - a0 - 2 * d) * i) / 3;
          notched.push([0.0222 * Math.cos(a), 0.0222 * Math.sin(a)]);
        }
        for (let i = 1; i < 5; i++) {
          const f = Math.PI * (1 - i / 5);
          const u = 0.0019 * Math.cos(f);
          const v = -0.0019 * Math.sin(f);
          notched.push([(0.0222 + v) * Math.cos(a1) - u * Math.sin(a1), (0.0222 + v) * Math.sin(a1) + u * Math.cos(a1)]);
        }
      }
      cup.push(extrudeZ(notched, [circlePts(0, 0, 0.0203, 48)], zShell + 0.002, zCup - 0.0012, 0.0004));
      const face = [new THREE.RingGeometry(0.0096, 0.0158, 40).translate(0, 0, zCup - 0.0008)];
      if (side < 0) for (const g of [...cup, ...face]) g.rotateY(Math.PI);
      gold.push(...cup);
      seal.push(...face);
    }
    const b = batch();
    b.add(mats.goldAno, gold);
    b.add(mats.plasticBlack, seal);
    bodies.frame.add(U.tag(b.build(), 'bb', 'Profile Euro bottom bracket'));
  }

  // ------------------------------------------------------------------ cranks
  {
    const b = batch();
    const spindle = new THREE.CylinderGeometry(0.0095, 0.0095, 2 * zArm - 0.002, 32, 1, true).rotateX(Math.PI / 2);
    b.add(mats.chrome, spindle);
    // The tube tapers toward the pedal, hugs the pedal face plane and is slightly
    // oval (shallower across the bike) so its inner side clears the chainstay.
    const armA = [0.006, 0, 0.0713];
    const armB = [armLen, 0, 0.0729];
    const armRa = 0.0126;
    const armRb = 0.0108;
    const armKz = 0.9;
    const ovalise = (geo) => {
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getX(i) - armA[0]) / (armB[0] - armA[0]);
        const zc = armA[2] + (armB[2] - armA[2]) * t;
        pos.setZ(i, zc + (pos.getZ(i) - zc) * armKz);
        const nx = nor.getX(i);
        const ny = nor.getY(i);
        const nz = nor.getZ(i) / armKz;
        const len = Math.hypot(nx, ny, nz);
        nor.setXYZ(i, nx / len, ny / len, nz / len);
      }
      return geo;
    };
    const bossR = 0.0165;
    const pedalBossR = 0.012;
    const labels = [];

    for (const drive of [true, false]) {
      const chrome = [];
      const steel = [];
      const dark = [];
      const zIn = zRingOut;
      // spindle boss: clamps on the splines with a pinch lug below it, bolt parallel to the arm
      chrome.push(latheZ([
        [0.0096, zIn], [bossR - 0.0011, zIn], [bossR, zIn + 0.0011], [bossR, zArm - 0.0011], [bossR - 0.0011, zArm], [0.0096, zArm],
      ], 48));
      const lug = roundedPoly([[-0.0075, -0.013], [-0.0075, -0.0258], [0.0075, -0.0258], [0.0075, -0.013]], 0.003);
      chrome.push(extrudeZ(lug, [], 0.0605, 0.0775, 0.0008));
      dark.push(new THREE.BoxGeometry(0.0012, 0.0096, 0.0174).translate(0, -0.0214, 0.069));
      const pinch = socketHead(0.0042, 0.0042, 0.005);
      orient([...pinch.metal, ...pinch.dark], [0.0117, -0.0205, 0.069], [1, 0, 0]);
      steel.push(...pinch.metal, new THREE.CylinderGeometry(0.003, 0.003, 0.0016, 12).rotateZ(Math.PI / 2).translate(-0.0079, -0.0205, 0.069));
      dark.push(...pinch.dark);
      // tubular arm, leaning outboard toward the pedal
      const tube = U.tube(armA, armB, armRa, armRb, mats.chrome, { radial: 36, capped: false });
      tube.updateMatrix();
      chrome.push(ovalise(tube.geometry.applyMatrix4(tube.matrix)));
      const label = ovalise(tubeLabel(armA, armB, armRa, armRb, 0.2, 0.64, 1.25, [0, 0, 1]));
      labels.push(label);
      // weld fillets where the tube meets the two bosses
      for (const [cx, R, sgn] of [[0, bossR, 1], [armLen, pedalBossR, -1]]) {
        const t = (cx + sgn * R * 0.8 - armA[0]) / (armB[0] - armA[0]);
        const r = armRa + (armRb - armRa) * t;
        const zc = armA[2] + (armB[2] - armA[2]) * t;
        const ring = [];
        for (let i = 0; i < 24; i++) {
          const f = (i / 24) * TAU;
          const y = r * Math.cos(f);
          ring.push([cx + sgn * Math.sqrt(R * R - y * y), y, zc + r * armKz * Math.sin(f)]);
        }
        chrome.push(U.tubePath(ring, 0.0015, mats.chrome, { tubular: 48, radial: 8, closed: true }).geometry);
      }
      // pedal boss with the 9/16 in. thread bore
      const zPb = 0.0606;
      chrome.push(latheZ([
        [0.00715, zPb], [pedalBossR - 0.001, zPb], [pedalBossR, zPb + 0.001], [pedalBossR, zArm - 0.001], [pedalBossR - 0.001, zArm], [0.00715, zArm], [0.00715, zPb],
      ], 40).translate(armLen, 0, 0));
      // flush spindle bolt
      const flush = socketHead(0.0108, 0.0022, 0.008, 0.0045);
      orient([...flush.metal, ...flush.dark], [0, 0, zArm + 0.0022], [0, 0, 1]);
      steel.push(...flush.metal);
      dark.push(...flush.dark);
      if (drive) {
        // sprocket drive boss on the back of the arm and its bolt through the chainring
        chrome.push(new THREE.CylinderGeometry(0.0075, 0.0075, 0.0075, 24).rotateX(Math.PI / 2).translate(0.030, 0, zIn + 0.00375));
        // countersunk flush: the swingarm upright passes just inboard of the ring
        const sb = socketHead(0.0045, 0.0042, 0.005, 0.003);
        orient([...sb.metal, ...sb.dark], [0.030, 0, zRingIn + 0.0001], [0, 0, -1]);
        steel.push(...sb.metal);
        dark.push(...sb.dark);
      } else {
        for (const g of [...chrome, ...steel, ...dark, label]) g.rotateY(Math.PI);
      }
      b.add(mats.chrome, chrome);
      b.add(mats.steel, steel);
      b.add(mats.blackMatte, dark);
    }
    const crank = U.tag(b.build(), 'crank', 'Profile Race crank');
    const labelTex = U.artTexture(512, 112, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#0c0c0e';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'italic 900 78px "Arial Black", "Helvetica Neue", Arial, sans-serif';
      c.fillText('PROFILE', w * 0.42, h * 0.5);
      c.font = 'italic 700 30px Georgia, "Times New Roman", serif';
      c.fillText('Racing', w * 0.88, h * 0.62);
    });
    const labelMesh = new THREE.Mesh(U.mergeGeometries(labels), decalMaterial('drivetrain.armLabel', labelTex));
    decals.push(labelMesh);
    crank.add(labelMesh);
    bodies.crank.add(crank);

    // spindle spacers between the bearings and the arms; they turn with the spindle
    const sp = batch();
    sp.add(mats.goldAno, latheZ([[0.0096, zCup], [0.0125, zCup], [0.0135, zRingIn], [0.0096, zRingIn]], 32));
    sp.add(mats.goldAno, latheZ([[0.0096, -zRingOut], [0.0152, -zRingOut], [0.0152, -zRingOut + 0.002], [0.0122, -zCup], [0.0096, -zCup]], 32));
    bodies.crank.add(U.tag(sp.build(), 'bb', 'Profile Euro bottom bracket spacers'));
  }

  // --------------------------------------------------------------- chainring
  {
    const g = new THREE.Group();
    const holes = [circlePts(0, 0, 0.0096, 32), circlePts(0.030, 0, 0.0046, 16)];
    const nSlots = 18;
    for (let k = 0; k < nSlots; k++) {
      // two short windows: one clears the drive bolt, the other leaves a tab for a crown logo
      const short = k === 0 || k === 10;
      holes.push(slotOutline((k / nSlots) * TAU, nSlots, 0.0044, short ? 0.038 : 0.0275, 0.0512));
    }
    const body = extrudeZ(circlePts(0, 0, 0.0552, 90), holes, zRingIn, zRingOut, 0.0005);
    const teeth = extrudeZ(sprocketOutline(NR, ringR, seatR, 0.0032), [circlePts(0, 0, 0.0546, 60)], zLine - 0.00105, zLine + 0.00105, 0.0004);
    const b = batch();
    b.add(mats.goldAno, body, teeth);
    g.add(b.build());

    // Laser-etched logos on the hub. Canvas pixels map to ring millimetres:
    // x right, y up, origin at the spindle.
    const dx0 = -0.0325;
    const dy1 = 0.0275;
    const dw = 0.037;
    const dh = 0.045;
    const tex = U.artTexture(408, 496, (c, w) => {
      const k = w / (dw * 1000);
      const place = (angDeg, r) => {
        const a = (angDeg * Math.PI) / 180;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.translate((r * Math.cos(a) - dx0 * 1000) * k, (dy1 * 1000 - r * Math.sin(a)) * k);
        c.rotate(Math.PI / 2 - a);
        c.scale(k, k);
      };
      const crown = (s) => {
        c.beginPath();
        for (const [x, y] of [[-4, 3], [-4.8, -2], [-2.4, 0.6], [-1.3, -3.2], [0, 0.2], [1.3, -3.2], [2.4, 0.6], [4.8, -2], [4, 3]]) c.lineTo(x * s, y * s);
        c.closePath();
        c.fill();
        c.fillRect(-4 * s, 3.5 * s, 8 * s, 0.8 * s);
        for (const [x, y] of [[-4.8, -2.4], [-1.3, -3.6], [1.3, -3.6], [4.8, -2.4]]) {
          c.beginPath();
          c.arc(x * s, y * s, 0.6 * s, 0, TAU);
          c.fill();
        }
      };
      c.fillStyle = 'rgba(255, 246, 222, 0.92)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      place(133, 22);
      c.font = 'italic 700 5px Georgia, "Times New Roman", serif';
      c.fillText('Profile', 0, 0);
      place(98, 22);
      crown(0.72);
      place(200, 28);
      crown(1);
    });
    const ringDecal = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), decalMaterial('drivetrain.ringLogo', tex));
    ringDecal.position.set(dx0 + dw / 2, dy1 - dh / 2, zRingOut + 0.00004);
    decals.push(ringDecal);
    g.add(ringDecal);
    bodies.crank.add(U.tag(g, 'chainring', 'Profile Imperial 30t'));
  }

  // ---------------------------------------------------------------- freewheel
  const cog = new THREE.Group();
  {
    const zc = WHEEL.rear.cogZ;
    const b = batch();
    b.add(freewheelMat, latheZ([
      [0.0240, zc - 0.0080], [0.0285, zc - 0.0080], [0.0300, zc - 0.0065], [0.0300, zc - 0.0035], [0.0312, zc - 0.0035],
      [0.0312, zc + 0.0035], [0.0300, zc + 0.0035], [0.0300, zc + 0.0065], [0.0285, zc + 0.0080], [0.0240, zc + 0.0080], [0.0240, zc - 0.0080],
    ], 48));
    b.add(freewheelMat, extrudeZ(sprocketOutline(NC, cogR, seatR, 0.0032), [circlePts(0, 0, 0.0305, 40)], zc - 0.00105, zc + 0.00105, 0.0004));
    cog.add(b.build());
    cog.position.set(axle[0], axle[1], 0);
    const g = U.tag(new THREE.Group(), 'wheels', 'Freewheel 18t');
    g.add(cog);
    bodies.swingarm.add(g);

    // inner body: threads onto the hub, so it turns with the wheel
    const inner = batch();
    inner.add(mats.steel, latheZ([[0.0175, zc - 0.0088], [0.0236, zc - 0.0088], [0.0236, zc + 0.0064], [0.0175, zc + 0.0064]], 40));
    const bore = [];
    for (let k = 0; k < 4; k++) {
      const a0 = (k / 4) * TAU;
      const half = 0.0026 / 0.0175;
      for (let i = 0; i <= 8; i++) {
        const a = a0 + half + ((TAU / 4 - 2 * half) * i) / 8;
        bore.push([0.0175 * Math.cos(a), 0.0175 * Math.sin(a)]);
      }
      const a1 = a0 + TAU / 4;
      for (const [r, s] of [[0.0206, -1], [0.0206, 1]]) {
        bore.push([r * Math.cos(a1) - s * 0.0026 * Math.sin(a1), r * Math.sin(a1) + s * 0.0026 * Math.cos(a1)]);
      }
    }
    inner.add(mats.steel, extrudeZ(circlePts(0, 0, 0.0236, 40), [bore], zc + 0.0064, zc + 0.0088, 0.0003));
    bodies.rearWheel.add(U.tag(inner.build(), 'wheels', 'Freewheel 18t'));
  }

  // -------------------------------------------------------------------- chain
  const plateGeo = U.mergeGeometries([halfLinkPlate(pitch, 1), halfLinkPlate(pitch, -1)]);
  const rollerGeo = U.mergeGeometries([
    new THREE.CylinderGeometry(rollerR, rollerR, 0.0023, 14, 1, true).rotateX(Math.PI / 2),
    new THREE.CylinderGeometry(0.0019, 0.0019, 0.0078, 10).rotateX(Math.PI / 2),
  ]);
  const plates = new THREE.InstancedMesh(plateGeo, chainMat, links);
  const rollers = new THREE.InstancedMesh(rollerGeo, mats.steelDark, links);
  plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // both meshes read the same per-link transforms
  rollers.instanceMatrix = plates.instanceMatrix;
  {
    const g = U.tag(new THREE.Group(), 'chain', 'Shadow Interlock V2 half-link chain');
    g.position.z = zLine;
    g.add(plates, rollers);
    bodies.swingarm.add(g);
  }

  // ------------------------------------------------------------------- pedals
  {
    // Half thickness of the platform: dished toward the axle, with the leading
    // and trailing bars tapering to a thin edge.
    const half0 = 0.0034;
    const xBar = 0.042;
    const xEdge = 0.051;
    const halfAt = (x) => {
      const a = Math.abs(x);
      if (a <= xBar) return half0 + 0.0022 * (a / xBar) ** 2;
      return 0.0056 - 0.0024 * ((a - xBar) / (xEdge - xBar));
    };
    const slopeAt = (x) => {
      const a = Math.abs(x);
      return Math.sign(x) * (a < xBar - 1e-6 ? (0.0044 * a) / (xBar * xBar) : -0.0024 / (xEdge - xBar));
    };
    const z0 = 0.0105;
    const z1 = 0.1065;
    const ch = 0.010;
    const edge = 0.005;
    const outline = roundedPoly([
      [-xEdge + ch, z0], [xEdge - ch, z0], [xEdge, z0 + ch], [xEdge, z1 - ch],
      [xEdge - ch, z1], [-xEdge + ch, z1], [-xEdge, z1 - ch], [-xEdge, z0 + ch],
    ], 0.003, edge);
    const windows = [];
    for (const sx of [1, -1]) {
      windows.push(roundedPoly([[0.0095, 0.0185], [0.036, 0.0185], [xBar, 0.0245], [xBar, 0.055], [0.0095, 0.055]].map(([x, z]) => [sx * x, z]), 0.0035, edge));
      windows.push(roundedPoly([[0.0095, 0.062], [xBar, 0.062], [xBar, 0.0925], [0.036, 0.0985], [0.0095, 0.0985]].map(([x, z]) => [sx * x, z]), 0.0035, edge));
    }
    const plate = extrudeZ(outline, windows, -half0, half0, 0.0007).rotateX(Math.PI / 2);
    const pp = plate.attributes.position;
    const flat = plate.attributes.normal.clone();
    for (let i = 0; i < pp.count; i++) pp.setY(i, (pp.getY(i) * halfAt(pp.getX(i))) / half0);
    plate.computeVertexNormals();
    // top and bottom faces take the analytic normal of the dish so they shade smoothly
    const pn = plate.attributes.normal;
    for (let i = 0; i < pp.count; i++) {
      const up = flat.getY(i);
      if (Math.abs(up) < 0.99) continue;
      const m = slopeAt(pp.getX(i));
      const inv = Math.sign(up) / Math.hypot(m, 1);
      pn.setXYZ(i, -m * inv * Math.sign(up), inv, 0);
    }
    const housing = latheZ([
      [0.0050, 0.0030], [0.0062, 0.0030], [0.0085, 0.0044], [0.0085, 0.0190], [0.0050, 0.0260],
      [0.0050, 0.1040], [0.0042, 0.1052], [0.0001, 0.1052],
    ], 24);
    const pinSpots = [];
    for (const sx of [1, -1]) {
      for (const z of [0.022, 0.0585, 0.095]) pinSpots.push([sx * 0.0465, z]);
      pinSpots.push([sx * 0.022, 0.1025], [sx * 0.024, 0.0145]);
    }
    const bossGeos = [];
    const pinGeos = [];
    for (const [x, z] of pinSpots) {
      for (const face of [1, -1]) {
        const y = face * halfAt(x);
        bossGeos.push(new THREE.CylinderGeometry(0.0028, 0.0033, 0.0012, 10).rotateX(face > 0 ? 0 : Math.PI).translate(x, y + face * 0.0004, z));
        pinGeos.push(new THREE.CylinderGeometry(0.0013, 0.0016, 0.0042, 8).rotateX(face > 0 ? 0 : Math.PI).translate(x, y + face * 0.0019, z));
      }
    }
    for (const [body, side] of [['pedalR', 1], ['pedalL', -1]]) {
      const b = batch();
      b.add(mats.blackAno, plate, housing, bossGeos);
      b.add(mats.steel, pinGeos);
      const g = b.build();
      if (side < 0) g.rotation.y = Math.PI;
      bodies[body].add(U.tag(g, 'pedals', 'HT Evo AE03 pedal'));
    }

    // pedal axles thread into the arms, so they belong to the crank body
    const ax = batch();
    for (const side of [1, -1]) {
      const geos = [latheZ([[0.0055, 0], [0.0072, 0], [0.0072, 0.0024], [0.006, 0.0032], [0.0050, 0.0032]], 20)];
      const end = socketHead(0.0070, 0.002, 0.008, 0.004);
      orient([...end.metal, ...end.dark], [0, 0, -0.0212], [0, 0, -1]);
      geos.push(...end.metal);
      for (const g of [...geos, ...end.dark]) {
        if (side < 0) g.rotateY(Math.PI);
        g.translate(side * armLen, 0, side * zArm);
      }
      ax.add(mats.steel, geos);
      ax.add(mats.blackMatte, end.dark);
    }
    bodies.crank.add(U.tag(ax.build(), 'pedals', 'HT Evo AE03 pedal axle'));
  }

  // ------------------------------------------------------------------ update
  const pts = new Float32Array((links + 1) * 2);
  const im = plates.instanceMatrix.array;
  for (let i = 0; i < links; i++) {
    im[i * 16 + 10] = 1;
    im[i * 16 + 15] = 1;
  }
  let lastTurn = NaN;
  let first = true;

  function update(state) {
    if (first) {
      first = false;
      for (const d of decals) d.castShadow = false;
    }
    const turn = state.q.crank - state.q.swingarm;
    if (turn === lastTurn) return;
    lastTurn = turn;
    cog.rotation.z = cogPhase - DRIVE.ratio * turn;
    let s0 = (chainPhase + ringR * turn) % loopLen;
    if (s0 < 0) s0 += loopLen;
    for (let i = 0; i <= links; i++) {
      let s = s0 + i * pitch;
      if (s >= loopLen) s -= loopLen;
      let x;
      let y;
      if (s < runLen) {
        x = path.ax + path.adx * s;
        y = path.ay + path.ady * s;
      } else if (s < runLen + ringArc) {
        const a = topAng - (s - runLen) / ringR;
        x = ringR * Math.cos(a);
        y = ringR * Math.sin(a);
      } else if (s < 2 * runLen + ringArc) {
        const d = s - runLen - ringArc;
        x = path.bx + path.bdx * d;
        y = path.by + path.bdy * d;
      } else {
        const a = botAng - (s - 2 * runLen - ringArc) / cogR;
        x = axle[0] + cogR * Math.cos(a);
        y = axle[1] + cogR * Math.sin(a);
      }
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    for (let i = 0; i < links; i++) {
      const x = pts[i * 2];
      const y = pts[i * 2 + 1];
      const dx = pts[i * 2 + 2] - x;
      const dy = pts[i * 2 + 3] - y;
      const inv = 1 / Math.hypot(dx, dy);
      const o = i * 16;
      im[o] = dx * inv;
      im[o + 1] = dy * inv;
      im[o + 4] = -dy * inv;
      im[o + 5] = dx * inv;
      im[o + 12] = x;
      im[o + 13] = y;
    }
    plates.instanceMatrix.needsUpdate = true;
  }

  update({ q: { crank: 0, swingarm: 0 } });
  first = true;
  plates.computeBoundingSphere();
  rollers.computeBoundingSphere();

  return { update };
}

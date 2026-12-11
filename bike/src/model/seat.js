// Thomson Covert dropper post and Brooks C13 Carved saddle. The fixed lower
// post rides on the frame body; stanchion, clamp head and saddle on the saddle body.

const TAU = Math.PI * 2;
const MM = 0.001;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

// Smooth interpolation through [x, y] knots (Catmull-Rom tangents).
function curve1(knots) {
  const n = knots.length;
  const slope = (i) => {
    const a = knots[Math.max(i - 1, 0)];
    const b = knots[Math.min(i + 1, n - 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  };
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1];
    if (x >= knots[n - 1][0]) return knots[n - 1][1];
    let i = 0;
    while (knots[i + 1][0] < x) i++;
    const h = knots[i + 1][0] - knots[i][0];
    const t = (x - knots[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * knots[i][1] + (t3 - 2 * t2 + t) * h * slope(i)
      + (-2 * t3 + 3 * t2) * knots[i + 1][1] + (t3 - t2) * h * slope(i + 1);
  };
}

export function build(ctx) {
  const { THREE, SPEC, mats, U, bodies } = ctx;
  const V3 = THREE.Vector3;
  const S = SPEC.PT.saddle;
  const yTop = S.sealHeadTop[1];
  const yClamp = S.railClamp[1];
  const rPost = SPEC.DROPPER.postDia / 2;
  const rStan = 0.013;
  const headH = 0.027; // rail centre down to the top of the stanchion
  const yHead = yClamp - headH;
  const decals = [];
  const mesh = (geo, mat) => new THREE.Mesh(geo, mat);

  // Lathe about +Y from [r, y, smooth?] points; corners are hard unless marked smooth.
  const lathe = (profile, seg = 48) => {
    const pts = [];
    profile.forEach(([r, y, smooth], i) => {
      pts.push(new THREE.Vector2(r, y));
      if (!smooth && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, y));
    });
    return new THREE.LatheGeometry(pts, seg);
  };

  // Extruded outline [[x, y], ...] centred on z = 0; the bevel stays inside the outline.
  const slab = (outline, thickness, material, bevel = 0) => {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: thickness - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 12,
    });
    g.translate(0, 0, -(thickness - 2 * bevel) / 2);
    return new THREE.Mesh(g, material);
  };

  const flat = (pos) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.computeVertexNormals();
    return g;
  };

  // Straight knurl: V teeth around a cylinder, faceted.
  const knurl = (r0, r1, y0, y1, teeth) => {
    const n = teeth * 2;
    const pos = [];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      const ra = i % 2 ? r0 : r1;
      const rb = i % 2 ? r1 : r0;
      const ax = Math.cos(a0) * ra;
      const az = Math.sin(a0) * ra;
      const bx = Math.cos(a1) * rb;
      const bz = Math.sin(a1) * rb;
      pos.push(ax, y0, az, ax, y1, az, bx, y1, bz, ax, y0, az, bx, y1, bz, bx, y0, bz);
    }
    return flat(pos);
  };

  // Tube with a superelliptic section swept along `pts`: half-width a across
  // the path (horizontal), half-height b. exp < 1 squares the section off.
  const ovalSweep = (pts, a, b, { radial = 12, exp = 1 } = {}) => {
    const n = pts.length;
    const af = typeof a === 'function' ? a : () => a;
    const bf = typeof b === 'function' ? b : () => b;
    const pos = [];
    const nor = [];
    const idx = [];
    const T = new V3();
    const Sd = new V3();
    const N = new V3();
    const up = new V3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      T.copy(pts[Math.min(i + 1, n - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
      Sd.crossVectors(T, up).normalize();
      N.crossVectors(Sd, T);
      const t = i / (n - 1);
      const ra = af(t);
      const rb = bf(t);
      for (let j = 0; j <= radial; j++) {
        const ph = (j / radial) * TAU;
        const c = Math.cos(ph);
        const s = Math.sin(ph);
        const ce = Math.sign(c) * Math.abs(c) ** exp;
        const se = Math.sign(s) * Math.abs(s) ** exp;
        const p = pts[i];
        pos.push(p.x + Sd.x * ra * ce + N.x * rb * se, p.y + Sd.y * ra * ce + N.y * rb * se, p.z + Sd.z * ra * ce + N.z * rb * se);
        const nx = c / ra;
        const ny = s / rb;
        const nl = Math.hypot(nx, ny);
        nor.push((Sd.x * nx + N.x * ny) / nl, (Sd.y * nx + N.y * ny) / nl, (Sd.z * nx + N.z * ny) / nl);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const p = i * (radial + 1) + j;
        const q = p + radial + 1;
        idx.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx);
    return g;
  };

  // Closed band of quads: rows[k] is the list of points across the band at
  // station k around the loop. Faces look along (next row) x (next station).
  const bandGeo = (rows, uvs = null, skip = null) => {
    const K = rows.length;
    const M = rows[0].length;
    const pos = new Float32Array(K * M * 3);
    const uv = new Float32Array(K * M * 2);
    const idx = [];
    for (let k = 0; k < K; k++) {
      for (let j = 0; j < M; j++) {
        pos.set(rows[k][j], (k * M + j) * 3);
        if (uvs) uv.set(uvs[k][j], (k * M + j) * 2);
      }
    }
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      if (skip && skip(k, k2)) continue;
      for (let j = 0; j < M - 1; j++) {
        const p = k * M + j;
        const q = k2 * M + j;
        idx.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const sb = SPEC.BODIES.find((b) => b.name === 'saddle');

  // ------------------------------------------------ fixed lower post (frame)
  {
    const g = new THREE.Group();
    const yT = yTop;
    g.add(mesh(lathe([
      [rPost, -0.065], [rPost, yT - 0.0245], [0.0178, yT - 0.0232], [0.0178, yT - 0.0178],
      [0.0168, yT - 0.0172], [0.0168, yT - 0.0164], [0.019, yT - 0.0158], [0.019, yT - 0.015],
      [0.0183, yT - 0.015], [0.0183, yT - 0.007], [0.019, yT - 0.007], [0.019, yT - 0.0062],
      [0.0168, yT - 0.0056], [0.0168, yT - 0.0048], [0.0176, yT - 0.0042], [0.0176, yT - 0.0016],
      [0.0165, yT - 0.0006], [0.0146, yT - 0.0006],
    ], 56), mats.blackAno));
    g.add(mesh(knurl(0.01835, 0.019, yT - 0.015, yT - 0.007, 60), mats.blackAno));
    // wiper seal hugging the stanchion
    g.add(mesh(lathe([[0.0149, yT - 0.0012], [0.0149, yT - 0.0004], [0.0143, yT], [0.0131, yT], [0.0131, yT - 0.002]], 48), mats.rubber));
    const post = U.mergeByMaterial(g);

    // Logo on the bare tube between the seat collar and the seal head, both sides.
    const exposed = yT - 0.0245;
    const len = Math.min(0.07, exposed - 0.005);
    if (len > 0.012) {
      const tex = U.artTexture(512, 96, (c, w, h) => {
        c.fillStyle = '#e8e8e4';
        c.font = 'italic 900 80px "Helvetica Neue", Helvetica, Arial, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('THOMSON', w / 2, h / 2 + 4, w - 20);
      });
      const top = exposed - 0.0025;
      const arc = ((len * 96) / 512) / rPost;
      const opts = { arc, flipU: true, lift: 0.0003 };
      const d1 = U.tubeDecal([0, top, 0], [0, top - len, 0], rPost, tex, { ...opts, facing: [0, 0, 1] });
      const d2 = U.tubeDecal([0, top, 0], [0, top - len, 0], rPost, tex, { ...opts, facing: [0, 0, -1] });
      const both = U.mergeGeometries([d1.geometry, d2.geometry]);
      d1.geometry.dispose();
      d2.geometry.dispose();
      d2.material.dispose();
      d1.geometry = both;
      d1.userData.noShadow = true;
      decals.push(d1);
      post.add(d1);
    }

    // the lower post is fixed to the frame, modelled in the saddle frame at q = 0
    const holder = new THREE.Group();
    holder.position.fromArray(sb.origin);
    holder.quaternion.fromArray(sb.rot0);
    holder.add(U.tag(post, 'dropper', 'Thomson Covert lower post'));
    bodies.frame.add(holder);
  }

  // --------------------------------- stanchion and two-bolt clamp head (saddle)
  const tilt = S.levelAngle;
  const cradleR = 0.036;
  const cradleC = 0.0245; // centre of the cradle arc above the rail centre
  {
    const g = new THREE.Group();
    const stanLen = SPEC.DROPPER.travel + (yHead - yTop) + 0.035;
    const st = mesh(new THREE.CylinderGeometry(rStan, rStan, stanLen, 48, 1, true), mats.stanchion);
    st.position.y = yHead + 0.001 - stanLen / 2;
    g.add(st);

    // Forged head: round neck, then a boat with the concave cradle seat on top.
    const yb = yClamp - 0.0195;
    const hx = 0.0245;
    g.add(mesh(lathe([[rStan + 0.0001, yHead - 0.0006], [rStan + 0.0008, yHead + 0.0006], [rStan + 0.0008, yb + 0.0006]], 48), mats.blackAno));
    const arcY = (x) => yClamp + cradleC - Math.sqrt(cradleR * cradleR - x * x);
    const boat = [[hx - 0.0025, yb], [hx, yb + 0.0025], [hx, arcY(hx)]];
    for (let i = 1; i < 16; i++) {
      const x = hx * (1 - i / 8);
      boat.push([x, arcY(x)]);
    }
    boat.push([-hx, arcY(-hx)], [-hx, yb + 0.0025], [-hx + 0.0025, yb]);
    g.add(slab(boat, 0.027, mats.blackAno, 0.0013));

    // Clamp bolts up through the boat ends into the top plate.
    const boltX = 0.0185;
    const sn = Math.sin(tilt);
    const cs = Math.cos(tilt);
    const clampY = 0.005; // mid height of the top plate above the rail centre
    const bossX = [];
    for (const sx of [1, -1]) {
      const x = sx * boltX;
      const head = lathe([
        [0, -0.0038], [0.0024, -0.0038], [0.0024, -0.0068], [0.0041, -0.0068, 1], [0.0046, -0.0062],
        [0.0046, -0.0008], [0.0056, -0.0008], [0.0056, 0], [0.003, 0],
      ], 20).translate(x, yb, 0);
      g.add(mesh(head, mats.steel));
      const socket = mesh(new THREE.CircleGeometry(0.0023, 6).rotateX(Math.PI / 2), mats.blackMatte);
      socket.position.set(x, yb - 0.004, 0);
      g.add(socket);
      // where the bolt axis meets the top plate, in the level frame
      const t = (clampY + x * sn) / cs;
      bossX.push(x * cs + t * sn);
      g.add(U.tube([x, yClamp - 0.008, 0], [x, yClamp + t + 0.0052, 0], 0.003, 0.003, mats.steel, { radial: 14 }));
    }

    // Cradle and top plate follow the rails, so they sit in the levelled frame.
    const lv = new THREE.Group();
    lv.position.set(0, yClamp, 0);
    lv.rotation.z = tilt;
    g.add(lv);
    const cx = cradleC * sn;
    const cy = cradleC * cs;
    const arcL = (x) => cy - Math.sqrt(cradleR * cradleR - (x - cx) * (x - cx));
    const cradle = [[0.0135, -0.0015], [-0.0135, -0.0015]];
    for (let i = 0; i <= 12; i++) {
      const x = -0.0135 + (i / 12) * 0.027;
      cradle.push([x, arcL(x)]);
    }
    lv.add(slab(cradle, 0.056, mats.blackAno, 0.001));

    const b = 0.0085;
    const armZ = 0.0285;
    const x0 = -0.014;
    const x1 = 0.0125;
    const rc = 0.004;
    const top = [];
    const arc = (cxx, czz, r, a0, a1, n) => {
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        top.push([cxx + r * Math.cos(a), czz + r * Math.sin(a)]);
      }
    };
    arc(bossX[0], 0, b, -Math.PI / 2, Math.PI / 2, 12);
    top.push([x1, b]);
    arc(x1 - rc, armZ - rc, rc, 0, Math.PI / 2, 5);
    arc(x0 + rc, armZ - rc, rc, Math.PI / 2, Math.PI, 5);
    top.push([x0, b]);
    arc(bossX[1], 0, b, Math.PI / 2, Math.PI * 1.5, 12);
    top.push([x0, -b]);
    arc(x0 + rc, -armZ + rc, rc, Math.PI, Math.PI * 1.5, 5);
    arc(x1 - rc, -armZ + rc, rc, Math.PI * 1.5, TAU, 5);
    top.push([x1, -b]);
    const plate = slab(top, 0.007, mats.blackAno, 0.0014);
    plate.rotation.x = Math.PI / 2;
    plate.position.y = clampY;
    lv.add(plate);
    for (const x of bossX) {
      const boss = mesh(lathe([[0.0062, 0.0082], [0.0062, 0.0098], [0.0054, 0.0106], [0.0032, 0.0106]], 20).translate(x, 0, 0), mats.blackAno);
      lv.add(boss);
    }

    const merged = U.mergeByMaterial(g);
    bodies.saddle.add(U.tag(merged, 'dropper', 'Thomson Covert stanchion and clamp'));
  }

  // ------------------------------------------------------ Brooks C13 Carved
  {
    const lv = new THREE.Group();
    lv.position.set(0, yClamp, 0);
    lv.rotation.z = tilt;

    // Everything below is laid out in millimetres: u from the rear edge along
    // the saddle, z across, y above the rail centre line.
    const L = S.saddleLength / MM;
    const HW = S.saddleWidth / MM / 2;
    const ku = L / 283;
    const kw = HW / 79;
    const uClamp = 138 * ku;
    const P = (u, y, z) => [(u - uClamp) * MM, y * MM, z * MM];

    // Plan outline, right half, rear centre to nose tip.
    const master = [
      [0, 0], [1.5, 20], [5, 40], [12, 58], [24, 71], [42, 78], [58, 79], [80, 76], [105, 67], [130, 53],
      [155, 39], [180, 29.5], [205, 24.5], [230, 22], [255, 20.5], [268, 18], [277, 12.5], [282, 5.5], [283, 0],
    ].map(([u, w]) => [u * ku, w * kw]);
    const ringPts = [
      ...master.map(([u, w]) => new V3(u, 0, w)),
      ...master.slice(1, -1).reverse().map(([u, w]) => new V3(u, 0, -w)),
    ];
    const outline = new THREE.CatmullRomCurve3(ringPts, true, 'centripetal');
    const DN = 1600;
    const dense = [];
    const tmp = new V3();
    for (let i = 0; i <= DN; i++) {
      outline.getPoint((i / DN) * 0.5, tmp);
      dense.push([tmp.x, Math.max(tmp.z, 0)]);
    }
    dense[0] = [0, 0];
    dense[DN] = [L, 0];
    for (let i = 1; i <= DN; i++) dense[i][0] = Math.max(dense[i][0], dense[i - 1][0]);
    const arcLen = [0];
    for (let i = 1; i <= DN; i++) arcLen.push(arcLen[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const denseIndex = (u) => {
      let lo = 0;
      let hi = DN;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (dense[mid][0] <= u) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const halfWidth = (u) => {
      if (u <= 0 || u >= L) return 0;
      const i = denseIndex(u);
      const a = dense[i];
      const b = dense[i + 1];
      return b[0] - a[0] < 1e-9 ? b[1] : lerp(a[1], b[1], (u - a[0]) / (b[0] - a[0]));
    };
    // Outline point and outward normal at a given arc length from the rear centre.
    const atArc = (s) => {
      let i = 0;
      while (i < DN - 1 && arcLen[i + 1] < s) i++;
      const f = clamp((s - arcLen[i]) / (arcLen[i + 1] - arcLen[i] || 1), 0, 1);
      const a = dense[Math.max(i - 2, 0)];
      const b = dense[Math.min(i + 3, DN)];
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { u: lerp(dense[i][0], dense[i + 1][0], f), w: lerp(dense[i][1], dense[i + 1][1], f), nu: -(b[1] - a[1]) / tl, nw: (b[0] - a[0]) / tl };
    };

    // Carved cut-out: a long slot on the centre line, wider at the back.
    const u0 = 62 * ku; // the top is laid out as rays from this spine: u0..u1 on the centre line
    const u1 = 262 * ku;
    const ua = 78 * ku;
    const ub = 212 * ku;
    const wr = 11.5 * kw;
    const wf = 7 * kw;
    const holeHalf = (u) => {
      if (u <= ua || u >= ub) return 0;
      if (u < ua + wr) return Math.sqrt(wr * wr - (ua + wr - u) ** 2);
      if (u > ub - wf) return Math.sqrt(wf * wf - (u - (ub - wf)) ** 2);
      return lerp(wr, wf, (u - (ua + wr)) / (ub - wf - (ua + wr)));
    };

    // Section shape: hammock profile along the saddle, a flat top that rolls
    // over an elliptical shoulder into the skirt.
    const yLong = curve1([[0, 50], [25, 49.4], [60, 47], [100, 44.6], [135, 43.6], [175, 43.6], [220, 44.2], [260, 44.2], [283, 42.5]].map(([u, y]) => [u * ku, y]));
    const skirt = curve1([[0, 10], [40, 12], [90, 19], [140, 24], [190, 20], [240, 16], [283, 13]].map(([u, y]) => [u * ku, y]));
    const shoulder = curve1([[0, 9], [40, 11], [140, 13], [240, 13], [283, 11]].map(([u, y]) => [u * ku, y]));
    const crown = curve1([[0, 1.5], [60, 3], [140, 2.5], [220, 1.5], [283, 1]].map(([u, y]) => [u * ku, y]));
    const tIn = 5; // thickness of the rubber top
    const outerY = (d, R, cu, pu, zh) => {
      const rs = Math.min(shoulder(cu), 0.9 * R);
      const F = R - rs;
      let y = yLong(pu) - crown(cu) * (d / R) ** 2;
      if (zh > 0.3) {
        const e = Math.max(0, 1 - d / 2.2);
        y -= e * e * Math.min(1, zh / 3);
      }
      if (d > F) {
        const s = Math.min(1, (d - F) / rs);
        y -= skirt(cu) * (1 - Math.sqrt(1 - s * s));
      }
      return y;
    };
    // Height of the top surface over a plan point, found along its ray from the spine.
    const topAt = (u, z) => {
      const az = Math.abs(z);
      const su = clamp(u, u0, u1);
      const zh = holeHalf(su);
      let du = u - su;
      let dz = az - zh;
      const d = Math.hypot(du, dz) || 1e-6;
      du /= d;
      dz /= d;
      let lo = d;
      let hi = d + 200;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        const pu = su + du * mid;
        if (pu > 0 && pu < L && zh + dz * mid < halfWidth(pu)) lo = mid;
        else hi = mid;
      }
      return outerY(d, lo, su + du * lo, u, zh);
    };

    // Stations around the outline: even spacing plus extra ones where the
    // cut-out ends are round.
    const us = [0, L];
    for (let k = 0; k <= 8; k++) {
      const c = 1 - Math.cos((k / 8) * Math.PI / 2);
      us.push(ua + wr * c, ub - wf * c);
    }
    const NH = 66;
    for (let i = 1; i < NH; i++) {
      const u = atArc((arcLen[DN] * i) / NH).u;
      if (us.every((v) => Math.abs(v - u) > 0.8)) us.push(u);
    }
    us.sort((a, b) => a - b);
    const half = us.map((u) => ({ u, w: halfWidth(u) }));
    const stations = [];
    const station = (h, side) => {
      const su = clamp(h.u, u0, u1);
      const zh = holeHalf(su);
      const du = h.u - su;
      const dz = h.w - zh;
      const R = Math.hypot(du, dz);
      stations.push({ cu: h.u, side, su, zh, R, du: du / R, dz: dz / R });
    };
    for (const h of half) station(h, 1);
    for (let i = half.length - 2; i > 0; i--) station(half[i], -1);

    const flatF = [0, 0.03, 0.07, 0.15, 0.3, 0.5, 0.7, 0.87, 1];
    const NS = 8;
    const tile = 2.2; // one weave repeat (two threads) in mm
    const topRows = [];
    const topUV = [];
    const bandRows = [];
    const rimRows = [];
    const underRows = [];
    const wallRows = [];
    for (const st of stations) {
      const { cu, side, su, zh, R, du, dz } = st;
      const rs = Math.min(shoulder(cu), 0.9 * R);
      const F = R - rs;
      const ds = flatF.map((f) => F * f);
      for (let k = 1; k <= NS; k++) ds.push(F + rs * Math.sin((k / NS) * Math.PI / 2));
      const row = [];
      const uv = [];
      let s = 0;
      let prev = null;
      for (const d of ds) {
        const pu = su + du * d;
        const pz = side * (zh + dz * d);
        const y = outerY(d, R, cu, pu, zh);
        if (prev) s += Math.hypot(pu - prev[0], y - prev[1], pz - prev[2]);
        prev = [pu, y, pz];
        row.push(P(pu, y, pz));
        uv.push([(su + du * s) / tile, (side * (zh + dz * s)) / tile]);
      }
      topRows.push(row.slice(0, row.length - 1));
      topUV.push(uv.slice(0, uv.length - 1));
      bandRows.push(row.slice(row.length - 2));

      // inner surface: the same section shrunk by the rubber thickness
      const Ri = R - tIn;
      const rsi = Math.max(Math.min(rs - tIn, 0.9 * Ri), 1.5);
      const Fi = Ri - rsi;
      const Di = skirt(cu) - tIn;
      const innerY = (d) => {
        let y = yLong(su + du * d) - tIn - crown(cu) * (d / Ri) ** 2;
        if (d > Fi) {
          const q = Math.min(1, (d - Fi) / rsi);
          y -= Di * (1 - Math.sqrt(1 - q * q));
        }
        return y;
      };
      const under = [];
      for (let k = 5; k >= 1; k--) {
        const d = Fi + rsi * Math.sin((k / 5) * Math.PI / 2);
        under.push(P(su + du * d, innerY(d), side * (zh + dz * d)));
      }
      for (const f of [1, 0.7, 0.4, 0.15, 0]) {
        const d = Fi * f;
        under.push(P(su + du * d, innerY(d), side * (zh + dz * d)));
      }
      underRows.push(under);
      rimRows.push([row[row.length - 1], under[0]]);
      wallRows.push([under[under.length - 1], row[0]]);
    }

    const canvasGeo = bandGeo(topRows, topUV);
    // the two halves meet on the centre line: keep the shading symmetric there
    {
      const pos = canvasGeo.attributes.position;
      const nor = canvasGeo.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getZ(i)) > 1e-7) continue;
        const nx = nor.getX(i);
        const ny = nor.getY(i);
        const l = Math.hypot(nx, ny) || 1;
        nor.setXYZ(i, nx / l, ny / l, 0);
      }
    }
    const M = topRows[0].length;

    // Woven cotton top: plain weave, one tile is two threads each way.
    const weave = mats.canvasTex(64, 64, (c, w) => {
      const n = w / 2;
      c.fillStyle = '#3c3c3c';
      c.fillRect(0, 0, w, w);
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) {
          const x = i * n;
          const y = j * n;
          const vertical = (i + j) % 2 === 0;
          const g = vertical ? c.createLinearGradient(x, 0, x + n, 0) : c.createLinearGradient(0, y, 0, y + n);
          g.addColorStop(0, '#6a6a6a');
          g.addColorStop(0.5, '#ffffff');
          g.addColorStop(1, '#6a6a6a');
          c.fillStyle = g;
          c.fillRect(x, y, n, n);
          const e = vertical ? c.createLinearGradient(0, y, 0, y + n) : c.createLinearGradient(x, 0, x + n, 0);
          e.addColorStop(0, 'rgba(40,40,40,0.7)');
          e.addColorStop(0.3, 'rgba(40,40,40,0)');
          e.addColorStop(0.7, 'rgba(40,40,40,0)');
          e.addColorStop(1, 'rgba(40,40,40,0.7)');
          c.fillStyle = e;
          c.fillRect(x, y, n, n);
        }
      }
    }, { srgb: true, repeat: [1, 1] });
    const canvasMat = mats.custom('saddleCanvas', (T) => new T.MeshStandardMaterial({
      color: 0x34343a, map: weave, bumpMap: weave, bumpScale: 1.4, roughness: 0.95, metalness: 0,
    }));
    lv.add(mesh(canvasGeo, canvasMat));

    // Vulcanised rubber showing at the edge, underneath and inside the cut-out.
    lv.add(mesh(bandGeo(bandRows), mats.rubber));
    lv.add(mesh(bandGeo(rimRows), mats.rubber));
    lv.add(mesh(bandGeo(underRows), mats.rubber));
    lv.add(mesh(bandGeo(wallRows, null, (k, k2) => stations[k].zh === 0 && stations[k2].zh === 0), mats.rubber));

    // One-piece carbon frame: oval rails, rear arch under the tail, nose piece.
    const under = (u, z) => topAt(u, z) - tIn;
    for (const side of [1, -1]) {
      const ctl = [
        [264, 34.5, 6.5], [248, 30, 9], [230, 23, 13], [210, 12.5, 18], [193, 4.5, 21], [180, 0.9, 22],
        [170, 0, 22], [150, 0, 22], [125, 0, 22], [105, 0, 22], [95, 0.6, 22.3], [82, 3.5, 23.5],
        [66, 10.5, 26.5], [46, 23, 31.5], [29, 33, 35.5], [12, 38.5, 38.5],
      ].map(([u, y, z]) => new V3(...P(u * ku, y, side * z * kw)));
      const rail = new THREE.CatmullRomCurve3(ctl, false, 'centripetal').getSpacedPoints(64);
      lv.add(mesh(ovalSweep(rail, 0.0035, 0.0045, { radial: 14 }), mats.carbon));
    }
    const archInset = 8;
    const archEnd = arcLen[denseIndex(66 * ku)];
    const archPts = [];
    const archHalf = [];
    const NA = 26;
    for (let i = 0; i <= NA; i++) {
      const o = atArc((archEnd * i) / NA);
      const f = i / NA;
      const b = lerp(6.5, 3.5, f ** 1.5) * (i === NA ? 0.35 : i === NA - 1 ? 0.8 : 1);
      const pu = o.u - o.nu * archInset;
      const pz = o.w - o.nw * archInset;
      archHalf.push({ pu, pz, b, y: under(pu, pz) - 0.4 - b });
    }
    for (let i = NA; i >= 1; i--) archPts.push({ ...archHalf[i], pz: -archHalf[i].pz });
    for (let i = 0; i <= NA; i++) archPts.push(archHalf[i]);
    const archB = archPts.map((p) => p.b * MM);
    const archAt = (t) => archB[Math.round(t * (archPts.length - 1))];
    lv.add(mesh(ovalSweep(archPts.map((p) => new V3(...P(p.pu, p.y, p.pz))), (t) => Math.min(0.0025, archAt(t) * 0.8), archAt, { radial: 14, exp: 0.6 }), mats.carbon));

    const nosePts = [];
    const noseStart = arcLen[denseIndex(252 * ku)];
    for (let i = 0; i <= 14; i++) {
      const o = atArc(lerp(noseStart, arcLen[DN], i / 14));
      nosePts.push([(o.u - o.nu * 6 - uClamp) * MM, (o.w - o.nw * 6) * MM]);
    }
    const noseOutline = [...nosePts, ...nosePts.slice(0, -1).reverse().map(([x, z]) => [x, -z])];
    const noseTop = under(268 * ku, 0) + 1;
    const nose = slab(noseOutline, 0.01, mats.carbon, 0.0015);
    nose.rotation.x = Math.PI / 2;
    nose.position.y = (noseTop - 5) * MM;
    lv.add(nose);

    // Rivets through the top into the nose piece and the rear arch.
    const rivet = lathe([[0.0027, -0.001], [0.0027, 0.0001], [0.0024, 0.0005, 1], [0.0017, 0.0008, 1], [0.0009, 0.0009], [0.0009, 0.0004], [0, 0.0004]], 16);
    const recess = new THREE.CircleGeometry(0.00085, 6).rotateX(-Math.PI / 2).translate(0, 0.00045, 0);
    const spots = [[271 * ku, 7.5 * kw], [271 * ku, -7.5 * kw]];
    for (const zr of [20, 50]) {
      const i = dense.findIndex((p) => p[1] >= zr * kw);
      const o = atArc(arcLen[i]);
      const pu = o.u - o.nu * archInset;
      const pz = o.w - o.nw * archInset;
      spots.push([pu, pz], [pu, -pz]);
    }
    const yAxis = new V3(0, 1, 0);
    for (const [u, z] of spots) {
      const y = topAt(u, z);
      const n = new V3(-(topAt(u + 0.5, z) - topAt(u - 0.5, z)), 1, -(topAt(u, z + 0.5) - topAt(u, z - 0.5))).normalize();
      for (const [geo, mat] of [[rivet, mats.silverAno], [recess, mats.rubber]]) {
        const r = mesh(geo, mat);
        r.position.fromArray(P(u, y, z));
        r.quaternion.setFromUnitVectors(yAxis, n);
        lv.add(r);
      }
    }

    // Lettering: the badge on the back of the rear arch and the name pressed
    // into each flank. One texture, badge in the top band, flank art below.
    const art = U.artTexture(512, 160, (c, w) => {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#17171a';
      c.fillRect(0, 0, w, 64);
      c.strokeStyle = '#c9ccd0';
      c.lineWidth = 3;
      c.strokeRect(4, 4, w - 8, 56);
      c.fillStyle = '#d6d8dc';
      c.font = '700 40px Georgia, "Times New Roman", serif';
      c.fillText('B R O O K S', w * 0.36, 34, w * 0.56);
      c.font = '700 22px Georgia, "Times New Roman", serif';
      c.fillText('ENGLAND', w * 0.82, 35, w * 0.26);
      c.fillStyle = 'rgba(128,128,132,0.8)';
      c.font = '700 74px Georgia, "Times New Roman", serif';
      c.fillText('BROOKS', w / 2, 118, w - 24);
    });
    const artMat = mats.custom('saddleArt', (T) => new T.MeshStandardMaterial({
      map: art, transparent: true, roughness: 0.55, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
    }));
    const dPos = [];
    const dUV = [];
    const dIdx = [];
    // cols[i] is a column of points from the top of the art down; us[i] and vs[j] map the texture
    const artGrid = (cols, us, vs) => {
      const base = dPos.length / 3;
      const m = vs.length;
      cols.forEach((col, i) => col.forEach((p, j) => {
        dPos.push(...p);
        dUV.push(us[i], vs[j]);
      }));
      for (let i = 0; i < cols.length - 1; i++) {
        for (let j = 0; j < m - 1; j++) {
          const p = base + i * m + j;
          dIdx.push(p, p + 1, p + m, p + m, p + 1, p + m + 1);
        }
      }
    };
    {
      // badge: follows the outer face of the arch, seen from behind
      const span = 30;
      const cols = [];
      const us = [];
      const face = archInset - 2.5 - 0.25;
      for (let i = -12; i <= 12; i++) {
        const o = atArc(Math.abs(i / 12) * span);
        const sgn = i < 0 ? -1 : 1;
        const pu = o.u - o.nu * face;
        const pz = sgn * (o.w - o.nw * face);
        const yc = under(o.u - o.nu * archInset, o.w - o.nw * archInset) - 0.4 - 6.5;
        cols.push([P(pu, yc + 1.2, pz), P(pu, yc - 5.6, pz)]);
        us.push(0.5 + i / 24);
      }
      artGrid(cols, us, [1, 0.6]);
    }
    {
      const pos = canvasGeo.attributes.position;
      const nor = canvasGeo.attributes.normal;
      const lift = 0.0003;
      const jt = flatF.length - 1 + 3;
      const jb = flatF.length - 1 + 7;
      const at = (k, j) => {
        const i = k * M + j;
        return [pos.getX(i) + nor.getX(i) * lift, pos.getY(i) + nor.getY(i) * lift, pos.getZ(i) + nor.getZ(i) * lift];
      };
      const from = 70 * ku;
      const to = 120 * ku;
      const vs = [];
      for (let j = jt; j <= jb; j++) vs.push(lerp(0.47, 0.06, (j - jt) / (jb - jt)));
      for (const side of [1, -1]) {
        const cols = [];
        const us = [];
        stations.forEach((st, k) => {
          if (st.side !== side || st.cu < from || st.cu > to) return;
          const f = (st.cu - from) / (to - from);
          const col = [];
          for (let j = jt; j <= jb; j++) col.push(at(k, j));
          cols.push(col);
          us.push(side > 0 ? f : 1 - f);
        });
        artGrid(cols, us, vs);
      }
    }
    const artGeo = new THREE.BufferGeometry();
    artGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    artGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUV, 2));
    artGeo.setIndex(dIdx);
    artGeo.computeVertexNormals();

    const saddle = U.mergeByMaterial(lv);
    const artMesh = mesh(artGeo, artMat);
    artMesh.userData.noShadow = true;
    decals.push(artMesh);
    saddle.add(artMesh);
    saddle.position.copy(lv.position);
    saddle.quaternion.copy(lv.quaternion);
    bodies.saddle.add(U.tag(saddle, 'saddle', 'Brooks C13 Carved'));
  }

  let settled = false;
  return {
    update() {
      if (settled) return;
      settled = true;
      // decals sit a fraction of a millimetre proud; as casters they would shade their own tube
      for (const d of decals) d.castShadow = false;
    },
  };
}

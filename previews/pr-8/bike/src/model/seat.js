// Thomson Covert dropper post and SDG Bel-Air V3 saddle; the fixed lower post rides on the frame body, the rest on the saddle body.

import { TERRA_FIRMA as ART, ATLAS, paintCover, paintMark, topUV, wallUV } from './saddle-art.js';

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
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

// Piecewise-linear interpolation through [x, y] knots, held flat outside them.
function lin1(knots) {
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1];
    let i = 1;
    while (i < knots.length - 1 && knots[i][0] < x) i++;
    const a = knots[i - 1];
    const b = knots[i];
    return a[1] + (b[1] - a[1]) * Math.min(1, (x - a[0]) / (b[0] - a[0]));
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

  // Tube swept along `pts` with a superelliptic section, half-width a across the path and half-height b; exp < 1 squares it off.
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

  // Smooth-shaded grid through rows of points, facing along (next row) x (next point), or the other way with `flip`.
  const gridGeo = (rows, flip = false) => {
    const m = rows[0].length;
    const pos = [];
    const idx = [];
    for (const row of rows) for (const p of row) pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < m - 1; j++) {
        const p = i * m + j;
        if (flip) idx.push(p, p + 1, p + m, p + 1, p + m + 1, p + m);
        else idx.push(p, p + m, p + 1, p + 1, p + m, p + m + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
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

    // Laser-etched logo on the bare tube between the seat collar and the seal head, both sides: a shade above the anodising, because the owner's photos show no logo.
    const exposed = yT - 0.0245;
    const len = Math.min(0.07, exposed - 0.005);
    if (len > 0.012) {
      const tex = U.artTexture(512, 96, (c, w, h) => {
        c.fillStyle = '#2a2a2c';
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
      // The etched mark is the post's own anodised metal, a little matter. A matt dielectric here averages the studio lights and reads light grey.
      d1.material.roughness = 0.42;
      d1.material.metalness = 0.85;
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
  const tilt = S.levelAngle + S.railTilt;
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
      const socket = mesh(new THREE.CircleGeometry(0.0023, 6).rotateX(Math.PI / 2), mats.blackAno);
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

  // ------------------------------------------- SDG Bel-Air V3 Terra Firma
  {
    const lv = new THREE.Group();
    lv.position.set(0, yClamp, 0);
    lv.rotation.z = tilt;

    // Millimetres in the rail frame: s behind the nose tip, h above the rail axis, z to the rider's right; tables are for a 260 mm saddle.
    const L = S.saddleLength / MM;
    const Wd = S.saddleWidth / MM;
    const sClamp = S.clampToNose / MM;
    const ks = L / 260;
    const P = (s, h, z) => [(sClamp - s) * MM, h * MM, z * MM];
    const tab = (rows) => lin1(rows.map(([s, v]) => [s * ks, v]));

    // Even steps in w crowd the stations at both tips, and curves smooth in w get the blunt square-root ends of the real outline.
    const warp = (s) => Math.acos(1 - 2 * clamp(s / L, 0, 1)) / Math.PI;
    const unwarp = (w) => (L / 2) * (1 - Math.cos(Math.PI * w));

    const ol = [];
    for (let i = 0; i < ART.outline.length; i += 2) ol.push([warp((ART.outline[i] / 1000) * L), (ART.outline[i + 1] / 1000) * Wd]);
    ol[ol.length - 1][1] = 0;
    const halfW = curve1(ol);
    const prof = ART.profile.map(([u, t, b]) => [warp((u / 1000) * L), t, b]);
    prof[0][1] = prof[0][2] = (prof[0][1] + prof[0][2]) / 2;
    const ky = S.stack / MM / curve1(prof.map(([w, t]) => [w, t]))(warp(sClamp));
    const topH = curve1(prof.map(([w, t]) => [w, t * ky]));
    const rimH = curve1(prof.map(([w, , b]) => [w, b * ky]));

    // Crown drop D to the widest point and squareness n (176 to 236 set by matching top and side artwork), wall tuck k, foam plus shell.
    const crownD = tab([[0, 6], [10, 6], [30, 7], [100, 7], [130, 8], [160, 12], [176, 24], [186, 28], [202, 28], [214, 24], [226, 24], [236, 26], [245, 22], [255, 12]]);
    const crownN = tab([[10, 3], [30, 4], [100, 4], [130, 3.5], [160, 3], [176, 2.2], [240, 2.2], [252, 3.6]]);
    const tuck = tab([[60, 1], [130, 3], [190, 5]]);
    const foam = tab([[100, 14], [170, 17]]);
    const ROLL = 2.0; // sweep of the rolled rim, radians
    const RIM = 1.5;
    const WRAP = 8;
    const CAP_NOSE = [6, 12]; // a tip cap is fully round within the first distance from the tip and gone by the second
    const CAP_TAIL = [3, 9];

    // Right half of the section at station w; pt(a) walks it as [z, h]: 0..1 crown, 1..2 wall, 2..3 rolled rim, 3..4 wrap under the base.
    const section = (w) => {
      const s = unwarp(w);
      const T = topH(w);
      const B = Math.min(rimH(w), T);
      const hw = Math.max(halfW(w), 0);
      const span = T - B;
      const D = Math.min(crownD(s), 0.6 * span);
      const n = crownN(s);
      const k = Math.min(tuck(s), 0.3 * hw);
      const rr = Math.min(RIM, 0.2 * span, 0.4 * hw);
      const yS = T - D;
      const lean = (2 * k) / Math.hypot(2 * k, Math.max(yS - B - rr, 1e-6));
      const H = Math.max(yS - B - rr * (1 - lean), 0);
      // direction of the wall where it meets the rim roll; straight down if the wall has closed up
      const len = Math.hypot(2 * k, H);
      const tz = len > 0 ? (-2 * k) / len : 0;
      const ty = len > 0 ? -H / len : -1;
      const zE = hw - k;
      const yE = yS - H;
      const cz = zE + rr * ty;
      const cy = yE - rr * tz;
      const arc = (b) => [cz - rr * ty * Math.cos(b) + rr * tz * Math.sin(b), cy + rr * ty * Math.sin(b) + rr * tz * Math.cos(b)];
      const [zR, yR] = arc(ROLL);
      // underside of the base shell: arched over the rails, down to just above the rim
      const edge = B + Math.min(2, 0.3 * span);
      const cB = Math.max(T - foam(s), edge);
      const zB = Math.max(zE, 1e-6);
      const baseH = (z) => cB - (cB - edge) * Math.min(1, Math.abs(z) / zB) ** 2.5;
      const zO = Math.max(zR - Math.min(WRAP, 0.45 * hw), 0);
      const yO = baseH(zO) - Math.min(0.3, 0.2 * span);
      // toward each tip the wall, rim and wrap give way to a lower quarter of the crown's curve, closing the section into a round cap
      const cap = 1 - THREE.MathUtils.smoothstep(s, ...CAP_NOSE) * THREE.MathUtils.smoothstep(L - s, ...CAP_TAIL);
      const pt = (a) => {
        if (a <= 1) {
          const th = (1 - a) * HALF_PI;
          return [hw * Math.cos(th) ** (2 / n), yS + D * Math.sin(th) ** (2 / n)];
        }
        let p;
        if (a <= 2) p = [hw - k * (a - 1) ** 2, yS - H * (a - 1)];
        else if (a <= 3) p = arc((a - 2) * ROLL);
        else p = [lerp(zR, zO, a - 3), lerp(yR, yO, a - 3)];
        if (cap === 0) return p;
        const ph = ((a - 1) / 3) * HALF_PI;
        return [lerp(p[0], hw * Math.cos(ph) ** (2 / n), cap), lerp(p[1], yS - (yS - B) * Math.sin(ph) ** (2 / n), cap)];
      };
      const zW = pt(4)[0];
      // where the crown slopes at 45 degrees: top artwork above, wall artwork below
      const seam = 1 - Math.atan(1 / Math.max(hw / Math.max(D, 1e-6), 0.3) ** (n / (2 * n - 2))) / HALF_PI;
      const atDrop = (e) => (e <= D ? 1 - Math.asin(Math.max(1 - e / Math.max(D, 1e-6), 0) ** (n / 2)) / HALF_PI : 1 + Math.min(1, (e - D) / Math.max(H, 1e-6)));
      const atZ = (z) => 1 - Math.acos(Math.min(1, z / Math.max(hw, 1e-6)) ** (n / 2)) / HALF_PI;
      return { s, T, B, hw, span, zB, zW, cap, pt, seam, atDrop, atZ, baseH };
    };
    const baseAt = (s, z) => section(warp(s)).baseH(z);

    // ---- cover: a grid of sections, each mirrored about the centre line
    const NS = 112; // even, so a station falls on mid length where the wall artwork is split
    const FT = [0, 0.17, 0.34, 0.5, 0.64, 0.76, 0.86, 0.94, 1];
    const FS = [0.66, 0.36, 0.14, 0];
    const KA = FT.length - 1;
    const KW = KA + FS.length; // widest point
    const KE = KW + 3; // wall foot
    const secs = [];
    const halves = [];
    for (let i = 0; i <= NS; i++) {
      const sec = section(i / NS);
      const as = [...FT.map((f) => sec.seam * f), ...FS.map((g) => 1 - (1 - sec.seam) * g), 4 / 3, 5 / 3, 2, 7 / 3, 8 / 3, 3, 10 / 3, 11 / 3, 4];
      let arc = 0;
      let prev = null;
      halves.push(as.map((a) => {
        const [z, y] = sec.pt(a);
        if (prev) arc += Math.hypot(z - prev[0], y - prev[1]);
        prev = [z, y];
        return { z, y, arc };
      }));
      secs.push(sec);
    }
    const K = halves[0].length - 1;
    const M = 2 * K + 1;
    const at = (i, j) => halves[i][Math.abs(j - K)];
    const side = (j) => (j < K ? -1 : 1);

    // smooth normals from the welded grid, so the artwork seams do not show in the shading
    const welded = gridGeo(secs.map((sec, i) => Array.from({ length: M }, (_, j) => P(sec.s, at(i, j).y, side(j) * at(i, j).z))));
    // the end rows collapse to a point each; give them the axial normal so the tips shade as round caps
    for (const [i, nx] of [[0, 1], [NS, -1]]) {
      for (let j = 0; j < M; j++) welded.attributes.normal.setXYZ(i * M + j, nx, 0, 0);
    }
    // where a cap closes under a tip the two edges of the grid meet; they share a normal so no crease shows
    for (let i = 1; i < NS; i++) {
      if (halves[i][K].z > 1e-6) continue;
      const wn = welded.attributes.normal;
      const nx = wn.getX(i * M);
      const ny = wn.getY(i * M);
      const nl = Math.hypot(nx, ny) || 1;
      for (const j of [0, M - 1]) wn.setXYZ(i * M + j, nx / nl, ny / nl, 0);
    }

    // Top artwork is projected down to the crown's 45 degree line; below it the drive wall takes the side trace, the other the unrolled top.
    const INSET = 0.8; // keeps samples off the black outside the traced outline
    const TAIL_ART = 240 * ks; // the tail face reads no further forward than this, clear of the emblem
    const TAIL_FADE = [24, 34]; // the tail face mapping holds inside the first half-width and is gone by the second
    const KEEL = 2; // grid columns either side of the centre line under the nose cap
    const topAt = (s, z) => topUV(clamp(s, 1, L - 1) / L, z / Wd);
    // Past this station the walls lie under the Kevlar panels or are the tail centre, which the side view does not show.
    const iTail = secs.findIndex((sec) => sec.s >= 246 * ks);
    // where the tail's top edge turns down past 45 degrees
    const fold = secs.find((sec, i) => i >= iTail && sec.T - secs[i + 1].T > secs[i + 1].s - sec.s);
    // Below the fold the tail centre reads the top artwork back by its side-view distance, so the print keeps its shape on the tail face.
    const planar = (i, j) => {
      const { z, y } = at(i, j);
      const ds = secs[i].s - fold.s;
      const back = i < iTail || y >= fold.T ? 0 : (ds + Math.hypot(ds, fold.T - y)) * (1 - THREE.MathUtils.smoothstep(z, ...TAIL_FADE));
      const s = Math.max(secs[i].s - back, Math.min(secs[i].s, TAIL_ART));
      return topAt(s, side(j) * Math.min(z, Math.max(halfW(warp(s)) - INSET, 0)));
    };
    const unroll = (i, j) => {
      const z = halves[i][KA].z + at(i, j).arc - halves[i][KA].arc;
      return topAt(secs[i].s, -Math.min(z, -ATLAS.top.v0 * Wd - 0.5));
    };
    const wall = (k) => (i, j) => {
      const sec = secs[i];
      const y = Math.abs(j - K) > KE ? lerp(sec.B, at(i, j).y, sec.cap) : at(i, j).y;
      return wallUV(clamp(sec.s, 0.3, L - 0.3) / L, clamp((sec.T - y) / Math.max(sec.span, 1e-6), 0.02, 0.985), k);
    };
    // the two walls' artworks meet under the nose cap; a black keel there hides the mismatch
    const keel = () => topUV(0.02, ATLAS.top.v0 + 0.04);

    const TILE = 1.1; // weave repeat (two threads), mm
    const cover = { pos: [], nor: [], uv: [], uv1: [], idx: [] };
    const emit = (i0, i1, j0, j1, uvOf) => {
      const base = cover.pos.length / 3;
      const m = j1 - j0 + 1;
      const wp = welded.attributes.position.array;
      const wn = welded.attributes.normal.array;
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const o = (i * M + j) * 3;
          cover.pos.push(wp[o], wp[o + 1], wp[o + 2]);
          cover.nor.push(wn[o], wn[o + 1], wn[o + 2]);
          cover.uv.push(...uvOf(i, j));
          cover.uv1.push(secs[i].s / TILE, (side(j) * at(i, j).arc) / TILE);
        }
      }
      for (let i = 0; i < i1 - i0; i++) {
        for (let j = 0; j < m - 1; j++) {
          const p = base + i * m + j;
          cover.idx.push(p, p + m, p + 1, p + 1, p + m, p + m + 1);
        }
      }
    };
    const iChin = secs.findIndex((sec) => sec.s >= CAP_NOSE[1] * ks);
    emit(0, iChin, 0, KEEL, keel);
    emit(0, iChin, KEEL, K - KA, unroll);
    emit(iChin, iTail, 0, K - KA, unroll);
    emit(iTail, NS, 0, K - KA, planar);
    emit(0, NS, K - KA, K + KA, planar);
    emit(0, iChin, K + KA, M - 1 - KEEL, wall(0));
    emit(0, iChin, M - 1 - KEEL, M - 1, keel);
    emit(iChin, NS / 2, K + KA, M - 1, wall(0));
    emit(NS / 2, iTail, K + KA, M - 1, wall(1));
    emit(iTail, NS, K + KA, M - 1, planar);
    welded.dispose();

    const coverGeo = new THREE.BufferGeometry();
    coverGeo.setAttribute('position', new THREE.Float32BufferAttribute(cover.pos, 3));
    coverGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cover.nor, 3));
    coverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cover.uv, 2));
    coverGeo.setAttribute('uv1', new THREE.Float32BufferAttribute(cover.uv1, 2));
    coverGeo.setIndex(cover.idx);

    // Plain weave, one tile is two threads each way; bright is high.
    const weave = (cell, lo, hi) => (c, w, h) => {
      c.fillStyle = lo;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i * cell < w; i++) {
        for (let j = 0; j * cell < h; j++) {
          const x = i * cell;
          const y = j * cell;
          const vertical = (i + j) % 2 === 0;
          const g = vertical ? c.createLinearGradient(x, 0, x + cell, 0) : c.createLinearGradient(0, y, 0, y + cell);
          g.addColorStop(0.05, lo);
          g.addColorStop(0.5, hi);
          g.addColorStop(0.95, lo);
          c.fillStyle = g;
          c.fillRect(x, y, cell, cell);
        }
      }
    };
    const coverMat = mats.custom('saddleCover', (T) => {
      const bump = mats.canvasTex(32, 32, weave(16, '#707070', '#ffffff'), { srgb: false, repeat: [1, 1] });
      bump.channel = 1;
      // matt woven cloth: most of the dielectric sheen is taken off so the dark inks stay dark
      return new T.MeshPhysicalMaterial({
        map: U.artTexture(ATLAS.w, ATLAS.h, paintCover), bumpMap: bump, bumpScale: 0.5, roughness: 0.9, metalness: 0, specularIntensity: 0.25,
      });
    });

    // ---- Kevlar corner panels: sewn-on bands from the wing rim round to the tail centre, modelled as a skin just proud of the cover
    const KEV_TILE = 12; // mm of cloth per texture repeat
    const KEV_SHADE = 0.55; // vertex colour of the cloth
    const THREAD_SHADE = 0.68; // black thread on black cloth, only just lighter
    const kevMat = mats.custom('saddleKevlar', (T) => {
      // coarse nubby cloth: packed round nubs that tile, bright is high
      const tex = mats.canvasTex(128, 128, (c, w, h) => {
        c.fillStyle = '#2b2b30';
        c.fillRect(0, 0, w, h);
        const STEP = 8;
        let seed = 7;
        const rnd = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        for (let i = 0; i < w / STEP; i++) {
          for (let j = 0; j < h / STEP; j++) {
            const x = (i + 0.5 + (j % 2) * 0.5) * STEP + (rnd() - 0.5) * 3;
            const y = (j + 0.5) * STEP + (rnd() - 0.5) * 3;
            const r = STEP * (0.5 + 0.15 * rnd());
            for (const ox of [-w, 0, w]) {
              for (const oy of [-h, 0, h]) {
                const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
                g.addColorStop(0, '#74747c');
                g.addColorStop(1, 'rgba(43, 43, 48, 0)');
                c.fillStyle = g;
                c.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
              }
            }
          }
        }
      }, { srgb: true, repeat: [1, 1] });
      return new T.MeshPhysicalMaterial({
        map: tex, bumpMap: tex, bumpScale: 2.5, roughness: 1, metalness: 0, specularIntensity: 0.4, vertexColors: true,
      });
    });
    const kev = { pos: [], uv: [], col: [], idx: [] };
    // rows[i] lists [s, h, z] across the skin, kept outboard of z = zCut; the right-hand copy faces along (next row) x (next point)
    const kevGrid = (rows, uvs, zCut) => {
      const m = rows[0].length;
      const N = rows.length * m;
      const vs = rows.flatMap((row, i) => row.map((p, j) => ({ p, uv: uvs[i][j] })));
      const cuts = new Map();
      // a triangle edge crossing the cut gets one vertex, shared by its neighbours so the cloth shades smoothly up to the edge
      const cross = (a, b) => {
        const key = Math.min(a, b) * N + Math.max(a, b);
        if (!cuts.has(key)) {
          const f = (zCut - vs[a].p[2]) / (vs[b].p[2] - vs[a].p[2]);
          cuts.set(key, vs.length);
          vs.push({ p: vs[a].p.map((v, k) => lerp(v, vs[b].p[k], f)), uv: vs[a].uv.map((v, k) => lerp(v, vs[b].uv[k], f)) });
        }
        return cuts.get(key);
      };
      const tris = [];
      const clip = (...tri) => {
        const kept = [];
        tri.forEach((a, k) => {
          const b = tri[(k + 1) % 3];
          const inside = vs[a].p[2] >= zCut;
          if (inside) kept.push(a);
          if (inside !== vs[b].p[2] >= zCut) kept.push(cross(a, b));
        });
        for (let k = 1; k < kept.length - 1; k++) tris.push(kept[0], kept[k], kept[k + 1]);
      };
      for (let i = 0; i < rows.length - 1; i++) {
        for (let j = 0; j < m - 1; j++) {
          const p = i * m + j;
          clip(p, p + m, p + 1);
          clip(p + 1, p + m, p + m + 1);
        }
      }
      for (const sgn of [1, -1]) {
        const base = kev.pos.length / 3;
        for (const { p: [s, h, z], uv } of vs) {
          kev.pos.push(...P(s, h, sgn * z));
          kev.uv.push(...uv);
          kev.col.push(KEV_SHADE, KEV_SHADE, KEV_SHADE);
        }
        for (let t = 0; t < tris.length; t += 3) kev.idx.push(base + tris[t], base + tris[t + (sgn > 0 ? 1 : 2)], base + tris[t + (sgn > 0 ? 2 : 1)]);
      }
    };
    {
      // Seam height from the drive-side view: fraction of the wall height below the top silhouette.
      const kp = ART.side.kevlar.p;
      const seamKnots = [];
      for (let i = 0; i < kp.length; i += 2) if (kp[i] < 930 && !seamKnots.some((q) => q[0] === kp[i])) seamKnots.push([kp[i], kp[i + 1] / 1000]);
      seamKnots.sort((a, b) => a[0] - b[0]);
      const seamT = lin1(seamKnots.map(([u, t]) => [(u / 1000) * L, t]));
      const sFront = seamKnots[0][0] / 1000 * L - 3;
      // Round the tail corner the seam is read in plan instead: a band inside the outline, open at the tail centre.
      const sCorner = 241 * ks;
      const BAND = 3.6;
      const GAP = 18;
      const corner = section(warp(sCorner));
      const zCorner = corner.pt(corner.atDrop(seamT(sCorner) * corner.span))[0];
      const kevA = (sec) => {
        if (sec.s <= sCorner) return sec.atDrop(seamT(sec.s) * sec.span);
        const w = warp(sec.s);
        const slope = (halfW(Math.min(w + 0.002, 1)) - halfW(w - 0.002)) / (unwarp(Math.min(w + 0.002, 1)) - unwarp(w - 0.002));
        return sec.atZ(Math.max(GAP, Math.min(zCorner, sec.hw - BAND * Math.hypot(1, slope))));
      };

      const LIFT = 0.6;
      const tmp = [new V3(), new V3(), new V3()];
      const nrm = new V3();
      const surf = (w, a, out) => {
        const sec = section(clamp(w, 0, 1));
        const [z, y] = sec.pt(clamp(a, 0, 4));
        return out.set(-sec.s, y, z);
      };
      // [s, h, z] on the cover at (w, a), raised by `lift` along the surface normal, which is left in `nrm`
      const lifted = (w, a, lift) => {
        const p = surf(w, a, new V3());
        const tw = surf(w + 0.003, a, tmp[0]).sub(surf(w - 0.003, a, tmp[1]));
        const ta = surf(w, a + 0.02, tmp[1]).sub(surf(w, a - 0.02, tmp[2]));
        nrm.crossVectors(tw, ta).normalize();
        return [-(p.x + nrm.x * lift), p.y + nrm.y * lift, p.z + nrm.z * lift];
      };
      const rows = [];
      const uvs = [];
      const seam = [];
      let run = 0;
      let wide = null;
      for (let i = 0; i <= NS; i++) {
        const sec = secs[i];
        if (sec.s < sFront) continue;
        const w = i / NS;
        const aK = kevA(sec);
        const as = [aK];
        for (let q = 0; q <= 5; q++) as.push(aK < 1 ? lerp(aK, 1, q / 5) : aK);
        for (let q = 1; q <= 3; q++) as.push(lerp(Math.max(aK, 1), 2, q / 3));
        as.push(7 / 3, 8 / 3, 3, 10 / 3, 11 / 3, 4);
        const row = as.map((a, q) => lifted(w, a, q ? LIFT : 0));
        // on under the base, past where the printed cover stops
        const far = Math.max(sec.zW - Math.min(10, 0.6 * sec.zW), 0);
        row.push([sec.s, sec.baseH(far) - 0.9, far]);
        // cloth coordinates: distance along the widest line and down the section from it, so the nubs keep their shape
        const [zw, yw] = sec.pt(1);
        if (wide) run += Math.hypot(sec.s - wide[0], yw - wide[1], zw - wide[2]);
        wide = [sec.s, yw, zw];
        const [zk, yk] = sec.pt(aK);
        let down = aK < 1 ? 0 : Math.hypot(zk - zw, yk - yw);
        const downs = row.map((p, q) => {
          if (q) down += Math.hypot(p[1] - row[q - 1][1], p[2] - row[q - 1][2]);
          return down;
        });
        const off = aK < 1 ? downs[6] : 0;
        uvs.push(downs.map((d) => [run / KEV_TILE, (d - off) / KEV_TILE]));
        rows.push(row);
        if (aK < 1.95 && sec.hw > GAP) seam.push([w, aK]);
      }
      kevGrid(rows, uvs, GAP - 0.01);

      // Stitch row 2 mm inside the seam: each seam point is stepped across the surface in (w, a) so the row keeps its offset on the curve.
      const INSIDE = 2;
      const pts = seam.map(([w, a]) => surf(w, a, new V3()));
      const line = seam.map(([w, a], q) => {
        const ew = surf(w + 0.002, a, new V3()).sub(surf(w - 0.002, a, tmp[0])).multiplyScalar(1 / 0.004);
        const ea = surf(w, a + 0.02, new V3()).sub(surf(w, a - 0.02, tmp[0])).multiplyScalar(1 / 0.04);
        const along = tmp[1].copy(pts[Math.min(q + 1, pts.length - 1)]).sub(pts[Math.max(q - 1, 0)]);
        const b = tmp[2].crossVectors(ew, ea).cross(along).normalize();
        if (b.dot(ea) < 0) b.negate();
        const g11 = ew.dot(ew);
        const g12 = ew.dot(ea);
        const g22 = ea.dot(ea);
        const r1 = INSIDE * b.dot(ew);
        const r2 = INSIDE * b.dot(ea);
        const det = g11 * g22 - g12 * g12;
        const p = new V3(...lifted(w + (r1 * g22 - r2 * g12) / det, a + (r2 * g11 - r1 * g12) / det, LIFT + 0.15));
        return { p, n: new V3(-nrm.x, nrm.y, nrm.z), d: 0 };
      });
      for (let q = 1; q < line.length; q++) line[q].d = line[q - 1].d + line[q].p.distanceTo(line[q - 1].p);
      const DASH = 2.4;
      const SPACE = 1.1;
      const THREAD = 0.3; // half-width
      let q = 0;
      const atLen = (d, p, n) => {
        while (q < line.length - 2 && line[q + 1].d < d) q++;
        const f = (d - line[q].d) / (line[q + 1].d - line[q].d);
        p.lerpVectors(line[q].p, line[q + 1].p, f);
        if (n) n.lerpVectors(line[q].n, line[q + 1].n, f).normalize();
      };
      const p0 = new V3();
      const p1 = new V3();
      const n0 = new V3();
      const across = new V3();
      for (let d = 0.6; d + DASH < line[line.length - 1].d; d += DASH + SPACE) {
        atLen(d, p0, n0);
        atLen(d + DASH, p1);
        across.subVectors(p1, p0).cross(n0).normalize().multiplyScalar(THREAD);
        for (const sgn of [1, -1]) {
          const base = kev.pos.length / 3;
          for (const [e, k] of [[p0, -1], [p0, 1], [p1, -1], [p1, 1]]) {
            kev.pos.push(...P(e.x + k * across.x, e.y + k * across.y, sgn * (e.z + k * across.z)));
            kev.uv.push(d / KEV_TILE, k * 0.02);
            kev.col.push(THREAD_SHADE, THREAD_SHADE, THREAD_SHADE);
          }
          if (sgn > 0) kev.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
          else kev.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
    }

    // ---- base shell underside, with the relief slot over the clamp
    const SLOT = [88 * ks, 96 * ks, 177 * ks];
    const slotHalf = (s) => {
      if (s <= SLOT[0] || s >= SLOT[2]) return 0;
      if (s < SLOT[1]) return Math.sqrt(64 - (SLOT[1] - s) ** 2);
      return lerp(8, 10.5, (s - SLOT[1]) / (SLOT[2] - SLOT[1]));
    };
    {
      const stations = secs.filter((sec) => sec.cap < 1).map((sec) => sec.s);
      for (const s of [88.01, 88.6, 90, 92, 94, 96, 176.99, 177.01]) stations.push(s * ks);
      stations.sort((a, b) => a - b);
      const rows = [];
      const floor = [];
      const floorUV = [];
      for (const s of stations) {
        const sec = section(warp(s));
        // the base narrows to nothing under a tip cap, which keeps its edge inside the cap's round corners
        const ze = Math.max(sec.zB - 1.2, 0) * (1 - sec.cap);
        const ws = Math.min(slotHalf(s), ze);
        const half = [[ws, sec.baseH(ws) + (ws > 0 ? 1.8 : 0)]];
        for (const f of [0, 0.35, 0.62, 0.84, 1]) {
          const z = lerp(ws, ze, f);
          half.push([z, sec.baseH(z)]);
        }
        rows.push([...half.slice().reverse().map(([z, h]) => P(s, h, -z)), ...half.map(([z, h]) => P(s, h, z))]);
        if (ws > 0) {
          floor.push([[s, sec.baseH(ws) + 1.5, -ws], [s, sec.baseH(ws) + 1.5, ws]]);
          floorUV.push([[s / KEV_TILE, -ws / KEV_TILE], [s / KEV_TILE, ws / KEV_TILE]]);
        }
      }
      lv.add(mesh(gridGeo(rows, true), mats.plasticBlack));
      // black fabric showing through the slot, woven like the panels
      const base = kev.pos.length / 3;
      floor.forEach((row, i) => row.forEach((p, j) => {
        kev.pos.push(...P(...p));
        kev.uv.push(...floorUV[i][j]);
        kev.col.push(KEV_SHADE, KEV_SHADE, KEV_SHADE);
      }));
      for (let i = 0; i < floor.length - 1; i++) kev.idx.push(base + 2 * i, base + 2 * i + 1, base + 2 * i + 2, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2);
    }
    const kevGeo = new THREE.BufferGeometry();
    kevGeo.setAttribute('position', new THREE.Float32BufferAttribute(kev.pos, 3));
    kevGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kev.uv, 2));
    kevGeo.setAttribute('color', new THREE.Float32BufferAttribute(kev.col, 3));
    kevGeo.setIndex(kev.idx);
    kevGeo.computeVertexNormals();

    // ---- rails: 7 mm round bars from the nose piece down the incline, along the clamp section and up into the bumper sockets
    const RAIL_R = 3.5;
    // Centre-line corner points and bend radii, fitted to the rail's lower edge in the side view; straight from about s = 117 to 179.
    const railKnots = [[47, 23, 6], [69.5, 20, 11], [110.2, 0, 22], [183.5, 0, 22], [205, 10, 31]].map(([s, h, z]) => [s * ks, h, z]);
    const railBends = [0, 12, 30, 15, 0];
    for (const sgn of [1, -1]) {
      const pts = railKnots.map(([s, h, z]) => new V3(...P(s, h, sgn * z)));
      const path = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const d1 = pts[i].clone().sub(pts[i - 1]).normalize();
        const d2 = pts[i + 1].clone().sub(pts[i]).normalize();
        const phi = d1.angleTo(d2);
        const r = railBends[i] * MM;
        const u = d2.clone().addScaledVector(d1, -d1.dot(d2)).normalize();
        const c = pts[i].clone().addScaledVector(d1, -r * Math.tan(phi / 2)).addScaledVector(u, r);
        for (let q = 0; q <= 6; q++) {
          const al = (phi * q) / 6;
          path.push(c.clone().addScaledVector(u, -r * Math.cos(al)).addScaledVector(d1, r * Math.sin(al)));
        }
      }
      path.push(pts[pts.length - 1]);
      lv.add(mesh(ovalSweep(path, RAIL_R * MM, RAIL_R * MM, { radial: 12 }), mats.blackAno));
    }

    // ---- nose piece: plastic cap under the nose that takes the front rail ends
    const screws = [];
    {
      const depth = tab([[10, 2.2], [12, 2.4], [44.5, 6.2], [50.5, 0.8], [53, 0.6]]);
      const width = tab([[9, 4], [10, 7.5], [12, 9.5], [15, 11.5], [20, 13], [30, 13.8], [53, 14]]);
      const rows = [];
      for (const s0 of [9, 9, 9.6, 10.5, 12, 15, 20, 30, 40, 44.5, 47.5, 50.5, 53, 53]) {
        const s = s0 * ks;
        const sec = section(warp(s));
        const wn = Math.min(width(s), sec.zB - 1);
        const yb = sec.B - depth(s);
        const yt = sec.baseH(wn) + 0.6;
        const c = Math.min(2, 0.4 * wn);
        const half = [[wn, yt], [wn, yb + c], [wn - c, yb]];
        rows.push([...half.map(([z, h]) => P(s, h, -z)), ...half.slice().reverse().map(([z, h]) => P(s, h, z))]);
      }
      // close both ends: each end row is repeated and pinched to its centre
      for (const end of [0, rows.length - 1]) {
        const mid = rows[end].reduce((acc, p) => acc.map((v, q) => v + p[q] / rows[end].length), [0, 0, 0]);
        rows[end] = rows[end].map(() => mid);
      }
      lv.add(mesh(gridGeo(rows, true), mats.plasticBlack));
      // its screw sits in a counterbore, head flush with the face
      const s = 21 * ks;
      screws.push([s, section(warp(s)).B - depth(s) + 1.2, 0, new V3(0, -1, 0)]);
    }

    // ---- rear bumper: a U-shaped frame under the wings and tail with the rail sockets
    const PLATE = 2.2; // how far the centre plate stands off the base shell
    {
      const TH = 3;
      const inset = tab([[184, 16], [232, 16], [256, 10.5]]);
      const inner = tab([[184, 2], [188, 7.5], [194, 7.5], [202, 15], [214, 15], [224, 7.5]]);
      const outer = tab([[184, 2], [188, 7]]);
      const w0 = warp(184 * ks);
      const rows = [];
      const NB = 30;
      for (let i = 0; i <= NB; i++) {
        const w = lerp(w0, 1, i / NB);
        const s = unwarp(w);
        const z = Math.max(halfW(w), 0);
        // outward normal of the outline in plan
        const dw = 0.002;
        const ds = unwarp(Math.min(w + dw, 1)) - unwarp(w - dw);
        const dz = Math.max(halfW(Math.min(w + dw, 1)), 0) - halfW(w - dw);
        const dl = Math.hypot(ds, dz);
        const ns = i === NB ? 1 : -dz / dl;
        const nz = i === NB ? 0 : ds / dl;
        const row = [];
        for (const [d, drop] of [[outer(s), -0.4], [outer(s) - 1.2, TH], [1.2 - inner(s), TH], [-inner(s), -0.4]]) {
          const ps = s - ns * (inset(s) - d);
          const pz = Math.max(z - nz * (inset(s) - d), 0);
          row.push([ps, baseAt(ps, pz) - drop, pz]);
        }
        rows.push(row);
      }
      lv.add(mesh(gridGeo(rows.map((row) => row.map((p) => P(...p)))), mats.plasticBlack));
      lv.add(mesh(gridGeo(rows.map((row) => row.map(([s, h, z]) => P(s, h, -z))), true), mats.plasticBlack));
      // screws through the frame into the base
      for (const [s0, z] of [[189, 50], [229, 54], [248.5, 22.5]]) {
        const s = s0 * ks;
        const h = baseAt(s, z);
        const n = new V3(-(baseAt(s + 0.5, z) - baseAt(s - 0.5, z)), -1, baseAt(s, z + 0.5) - baseAt(s, z - 0.5)).normalize();
        screws.push([s, h - TH, z, n], [s, h - TH, -z, new V3(n.x, n.y, -n.z)]);
      }
      // sockets: moulded bosses round the rear rail ends, swelling as they turn up into the frame
      const [k3, k4] = railKnots.slice(3);
      const zAxis = new V3(0, 0, 1);
      for (const sgn of [1, -1]) {
        const onRail = (s0) => {
          const f = (s0 * ks - k3[0]) / (k4[0] - k3[0]);
          return new V3(...P(s0 * ks, lerp(k3[1], k4[1], f), sgn * lerp(k3[2], k4[2], f)));
        };
        const a = onRail(200.5);
        const m = onRail(212);
        const b = new V3(...P(221 * ks, 28, sgn * 36.5));
        const path = [];
        for (let q = 0; q <= 8; q++) {
          const t = q / 8;
          path.push(a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(m, 2 * t * (1 - t)).addScaledVector(b, t * t));
        }
        const r = (t) => MM * lerp(4.6, 9.5, t ** 0.7);
        lv.add(mesh(ovalSweep(path, r, r, { radial: 14 }), mats.plasticBlack));
        const mouth = mesh(new THREE.CircleGeometry(4.6 * MM, 14), mats.plasticBlack);
        mouth.position.copy(a);
        mouth.quaternion.setFromUnitVectors(zAxis, a.clone().sub(m).normalize());
        lv.add(mouth);
      }
      // centre plate between the sockets, which carries the moulded emblem and wordmark
      {
        const half = tab([[184, 9], [194, 10.5], [206, 22], [222, 33], [242, 36]]);
        const plate = [];
        for (let s0 = 184; s0 <= 242; s0 += 2) {
          const s = s0 * ks;
          const w = half(s);
          const drop = PLATE * Math.min(1, (s0 - 184) / 4);
          plate.push([[-w - 1.5, 0], [-w, drop], [-w / 2, drop], [0, drop], [w / 2, drop], [w, drop], [w + 1.5, 0]].map(([z, d]) => P(s, baseAt(s, z) - d, z)));
        }
        lv.add(mesh(gridGeo(plate, true), mats.plasticBlack));
      }
    }
    {
      const head = lathe([[0, 0.0013], [0.0015, 0.0012, 1], [0.0024, 0.00075, 1], [0.00275, 0], [0.00275, -0.0004]], 10);
      const recess = new THREE.CircleGeometry(0.0011, 6).rotateX(-Math.PI / 2).translate(0, 0.00132, 0);
      const yAxis = new V3(0, 1, 0);
      // half metal, so the heads still read in the shade under the saddle
      const screwMat = mats.custom('saddleScrew', (T) => new T.MeshStandardMaterial({ color: 0xc9cdd2, metalness: 0.4, roughness: 0.45 }));
      for (const [s, h, z, n] of screws) {
        for (const [geo, mat] of [[head, screwMat], [recess, mats.plasticBlack]]) {
          const m = mesh(geo, mat);
          m.position.fromArray(P(s, h, z));
          m.quaternion.setFromUnitVectors(yAxis, n);
          lv.add(m);
        }
      }
    }

    // ---- print on the outward face of each rail; the texture's lower half carries the centre plate's moulded marks to save a draw call
    const printMat = mats.custom('saddleRailPrint', (T) => new T.MeshStandardMaterial({
      map: U.artTexture(1024, 256, (c) => {
        // moulded emblem and wordmark of the centre plate, a shade off the plastic
        paintMark(c, 64, 192, 60, 176, 109, '#3b3d42');
        // dial of the round moulding marks ahead of the slot
        c.strokeStyle = '#3b3d42';
        c.lineWidth = 8;
        c.beginPath();
        c.arc(860, 192, 46, 0, TAU);
        c.moveTo(860, 226);
        c.lineTo(860, 158);
        c.lineTo(844, 178);
        c.stroke();
        c.fillStyle = c.strokeStyle = '#3d424a';
        c.textBaseline = 'middle';
        c.textAlign = 'center';
        c.lineWidth = 3;
        c.font = 'bold 44px "Helvetica Neue", Helvetica, Arial, sans-serif';
        const arrow = (x0, x1) => {
          const d = Math.sign(x1 - x0);
          c.fillRect(Math.min(x0, x1), 29, Math.abs(x1 - x0), 6);
          c.beginPath();
          c.moveTo(x1, 32);
          c.lineTo(x1 - d * 16, 18);
          c.lineTo(x1 - d * 16, 46);
          c.fill();
        };
        c.fillRect(0, 8, 4, 50);
        arrow(44, 8);
        c.fillText('Max', 100, 34);
        c.fillText('Max', 896, 34);
        arrow(952, 988);
        c.fillRect(992, 8, 4, 50);
        // numbered box: millimetres of clamp offset
        ['0 . 5', '10 . 15', '20 . 25'].forEach((txt, i) => c.fillText(txt, 300 + i * 196, 34, 170));
        for (let i = 0; i <= 3; i++) c.fillRect(200 + i * 196, 10, 3, 48);
        c.fillRect(200, 55, 591, 3);
        // the name is set tight and wide: stretched to fill its patch whatever sans the browser picks
        c.font = 'bold 54px "Helvetica Neue", Helvetica, Arial, sans-serif';
        c.translate(240, 98);
        c.scale(464 / c.measureText('LUX-ALLOY').width, 1);
        c.fillText('LUX-ALLOY', 0, 0);
      }),
      // constant depth bias only: a slope-scaled one pulls the base marks, seen edge-on from the side, through the cover
      transparent: true, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetUnits: -4, depthWrite: false,
    }));
    const print = { pos: [], nor: [], uv: [], idx: [] };
    // Patch wrapped on a rail from a to b; the print reads a -> b with its top toward f x (b - a).
    const railPrint = (a, b, f, u1, v0, v1, tall) => {
      const va = new V3(...P(...a));
      const axis = new V3(...P(...b)).sub(va);
      const face = f.clone().addScaledVector(axis, -f.dot(axis) / axis.lengthSq()).normalize();
      const up = new V3().crossVectors(face, axis).normalize();
      const base = print.pos.length / 3;
      const SEG = 6;
      for (let i = 0; i <= 1; i++) {
        for (let j = 0; j <= SEG; j++) {
          const ang = ((j / SEG - 0.5) * tall) / RAIL_R;
          const n = face.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
          const p = va.clone().addScaledVector(axis, i).addScaledVector(n, RAIL_R * MM + 0.0001);
          print.pos.push(p.x, p.y, p.z);
          print.nor.push(n.x, n.y, n.z);
          print.uv.push(i * u1, lerp(v0, v1, j / SEG));
        }
      }
      for (let j = 0; j < SEG; j++) {
        const p = base + j;
        const q = p + SEG + 1;
        print.idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    };
    {
      const inc = (s) => {
        const f = (s - railKnots[1][0]) / (railKnots[2][0] - railKnots[1][0]);
        return [s, lerp(railKnots[1][1], railKnots[2][1], f), lerp(railKnots[1][2], railKnots[2][2], f)];
      };
      const flip = ([s, h, z]) => [s, h, -z];
      const scale = [[170.6 * ks, 0, 22], [120.6 * ks, 0, 22]];
      const name = [inc(100.1 * ks), inc(83.2 * ks)];
      const out = new V3(0, 0, 1);
      railPrint(scale[0], scale[1], out, 996 / 1024, 0.75, 1, 3.2);
      railPrint(name[0], name[1], out, 480 / 1024, 0.5, 0.75, 3.2);
      out.z = -1;
      railPrint(flip(scale[1]), flip(scale[0]), out, 996 / 1024, 0.75, 1, 3.2);
      railPrint(flip(name[1]), flip(name[0]), out, 480 / 1024, 0.5, 0.75, 3.2);
    }
    // Patch `drop` below the base from s0 back to s1, `half` either side of zc; u runs from the drive side so it reads right from below.
    const basePrint = (s0, s1, zc, half, drop, u0, u1, v0, v1) => {
      const base = print.pos.length / 3;
      for (let i = 0; i <= 2; i++) {
        for (let j = 0; j <= 4; j++) {
          const s = lerp(s0, s1, i / 2) * ks;
          const z = zc + half * (1 - j / 2);
          print.pos.push(...P(s, baseAt(s, z) - drop, z));
          print.nor.push(0, -1, 0);
          print.uv.push(lerp(u0, u1, j / 4), lerp(v1, v0, i / 2));
        }
      }
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 4; j++) {
          const p = base + i * 5 + j;
          print.idx.push(p, p + 5, p + 1, p + 1, p + 5, p + 6);
        }
      }
    };
    const CLEAR = 0.5; // stand-off that keeps a patch below the coarser facets of the part it sits on
    basePrint(210 - 7.1, 210 + 7.1, 0, 7.1, PLATE + CLEAR, 0, 128 / 1024, 0, 0.5);
    basePrint(226 - 3.55, 226 + 3.55, 0, 15.5, PLATE + CLEAR, 152 / 1024, 710 / 1024, 0, 0.5);
    for (const [s0, z] of [[75.5, 0], [83, 5], [83, -5]]) basePrint(s0 - 2.5, s0 + 2.5, z, 2.5, CLEAR, 808 / 1024, 912 / 1024, 12 / 256, 116 / 256);
    const printGeo = new THREE.BufferGeometry();
    printGeo.setAttribute('position', new THREE.Float32BufferAttribute(print.pos, 3));
    printGeo.setAttribute('normal', new THREE.Float32BufferAttribute(print.nor, 3));
    printGeo.setAttribute('uv', new THREE.Float32BufferAttribute(print.uv, 2));
    printGeo.setIndex(print.idx);

    const saddle = U.mergeByMaterial(lv);
    saddle.add(mesh(coverGeo, coverMat));
    for (const skin of [mesh(kevGeo, kevMat), mesh(printGeo, printMat)]) {
      skin.userData.noShadow = true;
      decals.push(skin);
      saddle.add(skin);
    }
    saddle.position.copy(lv.position);
    saddle.quaternion.copy(lv.quaternion);
    bodies.saddle.add(U.tag(saddle, 'saddle', 'SDG Bel-Air V3 saddle'));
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

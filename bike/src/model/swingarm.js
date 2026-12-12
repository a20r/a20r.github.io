// Swingarm: pivot rings around the BB shell, twin uprights with the truss brace, a trunnion
// bearing housing on top of each upright, stays, hooded dropouts and IS tabs.
// Built in swingarm-local coordinates, which coincide with the frame's at q = 0.

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const smooth = (t) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const lerp = (a, b, t) => a + (b - a) * t;

function kit(THREE) {
  const V3 = THREE.Vector3;

  function finish(pos, nor, uv, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // Elliptical-section tube along a polyline: ra along `ref`, rb along the binormal. Trim callbacks cope the end rings.
  function tubeGeo(pts, ra, rb, ref, radial = 24, { capStart = false, capEnd = false, trimStart = null, trimEnd = null } = {}) {
    const n = pts.length;
    const w = radial + 1;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const T = new V3();
    const N = new V3();
    const B = new V3();
    const p = new V3();
    const q = new V3();
    const ends = [new V3(), new V3()];
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(i - 1, 0);
      const i1 = Math.min(i + 1, n - 1);
      T.subVectors(pts[i1], pts[i0]).normalize();
      N.copy(ref).addScaledVector(T, -ref.dot(T)).normalize();
      B.crossVectors(T, N);
      const slope = (ra[i1] + rb[i1] - ra[i0] - rb[i0]) / (2 * (cum[i1] - cum[i0]));
      const trim = i === 0 ? trimStart : i === n - 1 ? trimEnd : null;
      if (i === 0) ends[0].copy(T);
      if (i === n - 1) ends[1].copy(T);
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * TAU;
        const c = Math.cos(th);
        const s = Math.sin(th);
        p.copy(pts[i]).addScaledVector(N, ra[i] * c).addScaledVector(B, rb[i] * s);
        if (trim) trim(p, T);
        q.set(0, 0, 0).addScaledVector(N, c / ra[i]).addScaledVector(B, s / rb[i]).normalize().addScaledVector(T, -slope).normalize();
        pos.push(p.x, p.y, p.z);
        nor.push(q.x, q.y, q.z);
        uv.push(cum[i] / cum[n - 1], j / radial);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * w + j;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    const cap = (ring, sign) => {
      const base = pos.length / 3;
      const t = ends[sign < 0 ? 0 : 1];
      p.set(0, 0, 0);
      for (let j = 0; j < radial; j++) p.add(q.fromArray(pos, (ring * w + j) * 3));
      p.multiplyScalar(1 / radial);
      pos.push(p.x, p.y, p.z);
      nor.push(t.x * sign, t.y * sign, t.z * sign);
      uv.push(0.5, 0.5);
      for (let j = 0; j <= radial; j++) {
        q.fromArray(pos, (ring * w + j) * 3);
        pos.push(q.x, q.y, q.z);
        nor.push(t.x * sign, t.y * sign, t.z * sign);
        uv.push(0.5, 0.5);
      }
      for (let j = 0; j < radial; j++) {
        if (sign < 0) idx.push(base, base + 2 + j, base + 1 + j);
        else idx.push(base, base + 1 + j, base + 2 + j);
      }
    };
    if (capStart) cap(0, -1);
    if (capEnd) cap(n - 1, 1);
    return finish(pos, nor, uv, idx);
  }

  // Rounded end for a tube path: extra rings shrinking to a point.
  function dome(pts, ra, rb, height, steps = 6) {
    const n = pts.length;
    const end = pts[n - 1];
    const dir = end.clone().sub(pts[n - 2]).normalize();
    for (let k = 1; k <= steps; k++) {
      const f = (k / steps) * Math.PI * 0.5;
      const c = Math.max(Math.cos(f), 0.004);
      pts.push(end.clone().addScaledVector(dir, height * Math.sin(f)));
      ra.push(ra[n - 1] * c);
      rb.push(rb[n - 1] * c);
    }
  }

  // Ray parameters where p + t*d crosses a cylinder, smaller first; the closest approach twice on a miss.
  function hitCyl(p, d, q, m, R) {
    const wv = p.clone().sub(q);
    wv.addScaledVector(m, -wv.dot(m));
    const e = d.clone().addScaledVector(m, -d.dot(m));
    const a = e.dot(e);
    const b = wv.dot(e);
    const disc = b * b - a * (wv.dot(wv) - R * R);
    if (disc <= 0) return [-b / a, -b / a];
    const s = Math.sqrt(disc);
    return [(-b - s) / a, (-b + s) / a];
  }

  // Fillet path where a tube meets a cylinder, `off` proud of both, with the outward bisector for flattening the bead.
  function saddle(c, d, n, b, ra, rb, q, m, R, off = 0.001, count = 48) {
    const pts = [];
    const nrm = [];
    const p = new V3();
    for (let i = 0; i < count; i++) {
      const th = (i / count) * TAU;
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      p.copy(c).addScaledVector(n, (ra + off) * cs).addScaledVector(b, (rb + off) * sn);
      const hit = p.clone().addScaledVector(d, hitCyl(p, d, q, m, R + off)[0]);
      const n1 = new V3().addScaledVector(n, cs / ra).addScaledVector(b, sn / rb).normalize();
      const n2 = hit.clone().sub(q);
      n2.addScaledVector(m, -n2.dot(m)).normalize();
      pts.push(hit);
      nrm.push(n1.add(n2).normalize());
    }
    return { pts, nrm };
  }

  // Ring fillet path around an axis; `lean` tips its outward direction along the axis for tube-to-face corners.
  function circle(c, d, r, lean = 0, count = 40) {
    const n = new V3(0, 0, 1);
    if (Math.abs(d.z) > 0.9) n.set(1, 0, 0);
    n.addScaledVector(d, -n.dot(d)).normalize();
    const b = new V3().crossVectors(d, n);
    const pts = [];
    const nrm = [];
    for (let i = 0; i < count; i++) {
      const th = (i / count) * TAU;
      const radial = new V3().addScaledVector(n, Math.cos(th)).addScaledVector(b, Math.sin(th));
      pts.push(c.clone().addScaledVector(radial, r));
      nrm.push(radial.addScaledVector(d, lean).normalize());
    }
    return { pts, nrm };
  }

  // Flattened fillet-braze bead along a path, one scallop per UV unit so the ribbed bump map lines up.
  const PER_RIB = 3; // segments along the path per rib
  function beadGeo(path, r, { closed = true, pitch = 0.004, radial = 8, depth = 0.05, flat = 0.6 } = {}) {
    const hasN = !Array.isArray(path);
    const srcP = hasN ? path.pts.slice() : path.slice();
    const srcN = hasN ? path.nrm.slice() : null;
    if (closed) {
      srcP.push(srcP[0]);
      if (srcN) srcN.push(srcN[0]);
    }
    const cum = [0];
    for (let i = 1; i < srcP.length; i++) cum.push(cum[i - 1] + srcP[i].distanceTo(srcP[i - 1]));
    const len = cum[cum.length - 1];
    const ribs = Math.max(2, Math.round(len / pitch));
    const m = ribs * PER_RIB;
    const P = [];
    const Q = [];
    let k = 0;
    for (let i = 0; i <= m; i++) {
      const s = (len * i) / m;
      while (k < srcP.length - 2 && cum[k + 1] < s) k++;
      const f = (s - cum[k]) / Math.max(cum[k + 1] - cum[k], 1e-9);
      P.push(srcP[k].clone().lerp(srcP[k + 1], f));
      if (srcN) Q.push(srcN[k].clone().lerp(srcN[k + 1], f));
    }
    const w = radial + 1;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    const T = new V3();
    const N = new V3();
    const B = new V3();
    const p = new V3();
    const q = new V3();
    const tall = hasN ? flat : 1;
    for (let i = 0; i <= m; i++) {
      const a = closed ? P[(i + m - 1) % m] : P[Math.max(i - 1, 0)];
      const b = closed ? P[(i + 1) % m] : P[Math.min(i + 1, m)];
      T.subVectors(b, a).normalize();
      if (hasN) N.copy(Q[i]);
      else if (i === 0) N.set(Math.abs(T.y) > 0.9 ? 1 : 0, Math.abs(T.y) > 0.9 ? 0 : 1, 0);
      N.addScaledVector(T, -N.dot(T)).normalize();
      B.crossVectors(T, N);
      let rr = r * (1 - depth * Math.cos((i / PER_RIB) * TAU));
      if (!closed) rr *= Math.min(1, 0.35 + Math.min(i, m - i) / PER_RIB);
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * TAU;
        const c = Math.cos(th);
        const s = Math.sin(th);
        p.copy(P[i]).addScaledVector(N, rr * tall * c).addScaledVector(B, rr * s);
        q.set(0, 0, 0).addScaledVector(N, c / tall).addScaledVector(B, s).normalize();
        pos.push(p.x, p.y, p.z);
        nor.push(q.x, q.y, q.z);
        uv.push(i / PER_RIB, j / radial);
      }
    }
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * w + j;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    return finish(pos, nor, uv, idx);
  }

  // Lathe about +Z from [r, z, soft] points, creased unless soft. Walk the outside in +z for outward faces.
  function latheZ(profile, segments = 48, phiStart = 0, phiLength = TAU) {
    const pts = [];
    profile.forEach(([r, z, soft], i) => {
      pts.push(new THREE.Vector2(r, z));
      if (!soft && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, z));
    });
    const g = new THREE.LatheGeometry(pts, segments, phiStart, phiLength);
    g.rotateX(Math.PI / 2);
    return g;
  }

  // Flat end face for a lathe sector at swingarm angle `theta`; `sign` picks its facing along the sweep.
  function sectorCap(profile, theta, sign) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    for (const [r, z] of profile) {
      pos.push(r * c, r * s, z);
      nor.push(-s * sign, c * sign, 0);
      uv.push(0, 0);
    }
    // The profile runs counter-clockwise in (r, z), which faces against the sweep.
    for (let i = 1; i < profile.length - 1; i++) {
      if (sign > 0) idx.push(0, i + 1, i);
      else idx.push(0, i, i + 1);
    }
    return finish(pos, nor, uv, idx);
  }

  function stadium(x0, y0, x1, y1, r, n = 14) {
    const a = Math.atan2(y1 - y0, x1 - x0);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = a - Math.PI / 2 + (i / n) * Math.PI;
      out.push([x1 + r * Math.cos(t), y1 + r * Math.sin(t)]);
    }
    for (let i = 0; i <= n; i++) {
      const t = a + Math.PI / 2 + (i / n) * Math.PI;
      out.push([x0 + r * Math.cos(t), y0 + r * Math.sin(t)]);
    }
    return out;
  }

  // Outline of a union of shapes containing the origin, found by marching rays inward.
  function unionOutline(inside, n = 96, rmax = 0.06, step = 0.0002) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const th = (i / n) * TAU;
      const c = Math.cos(th);
      const s = Math.sin(th);
      let t = rmax;
      while (t > step && !inside(t * c, t * s)) t -= step;
      out.push([t * c, t * s]);
    }
    return out;
  }

  // Tapered capsule test: within w0..w1 of the segment from 0 to (x1, y1).
  function inCapsule(x, y, x1, y1, w0, w1) {
    const l2 = x1 * x1 + y1 * y1;
    const t = Math.min(1, Math.max(0, (x * x1 + y * y1) / l2));
    return Math.hypot(x - x1 * t, y - y1 * t) <= lerp(w0, w1, t);
  }

  return { V3, tubeGeo, dome, hitCyl, saddle, circle, beadGeo, latheZ, sectorCap, stadium, unionOutline, inCapsule };
}

export function build(ctx) {
  const { THREE, SPEC, mats, U, bodies } = ctx;
  const { PT, TUBE } = SPEC;
  const S = PT.swingarm;
  const K = kit(THREE);
  const { V3 } = K;
  const ZAX = new V3(0, 0, 1);
  const XAX = new V3(1, 0, 0);
  const YAX = new V3(0, 1, 0);
  const ORIGIN = new V3(0, 0, 0);

  const steelParts = new THREE.Group();
  const hardware = new THREE.Group();
  const add = (geo, mat, parent = steelParts) => {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };
  const bead = (path, r, opt) => add(K.beadGeo(path, r, opt), mats.brassBraze);
  // Lathe parts are built for the drive side and turned about Y for the other, which keeps faces outward.
  const mirrored = (geo, sd) => (sd > 0 ? geo : geo.rotateY(Math.PI));

  const AX = S.rearAxle[0];
  const AY = S.rearAxle[1];
  const EYE = new V3(S.shockEye[0], S.shockEye[1], 0);

  // ------------------------------------------------------------ pivot rings
  const ringR = TUBE.pivotRingOD / 2;
  const boreR = TUBE.bbShellOD / 2 + 0.0003;
  const ringZ0 = 0.027;
  const ringZ1 = 0.0365;
  const lugR = ringR + 0.0025;
  const lugZ0 = 0.0255;
  const lugZ1 = 0.0455;
  const lugHalf = 33 * DEG;
  for (const sd of [1, -1]) {
    const ch = 0.001;
    const ring = [
      [boreR, ringZ0], [ringR - ch, ringZ0], [ringR, ringZ0 + ch], [ringR, ringZ1 - ch], [ringR - ch, ringZ1],
      [0.0262, ringZ1], [0.0262, ringZ1 - 0.0007], [0.0220, ringZ1 - 0.0007], [0.0220, ringZ1], [boreR, ringZ1], [boreR, ringZ0],
    ];
    add(mirrored(K.latheZ(ring, 60), sd), mats.frameSteel);
    add(mirrored(K.latheZ([[0.0261, ringZ1 - 0.0006], [0.0221, ringZ1 - 0.0006]], 60), sd), mats.blackMatte);
    // Lug block for the upright to land on: the ring itself must stay between the shell end and the BB cup.
    const lug = [
      [0.024, lugZ0], [lugR - ch, lugZ0], [lugR, lugZ0 + ch], [lugR, lugZ1 - ch], [lugR - ch, lugZ1], [0.024, lugZ1], [0.024, lugZ0],
    ];
    add(mirrored(K.latheZ(lug, 20, Math.PI - lugHalf, 2 * lugHalf), sd), mats.frameSteel);
    const capProfile = lug.slice(0, -1);
    add(mirrored(K.sectorCap(capProfile, Math.PI / 2 - lugHalf, -1), sd), mats.frameSteel);
    add(mirrored(K.sectorCap(capProfile, Math.PI / 2 + lugHalf, 1), sd), mats.frameSteel);
  }

  // -------------------------------------------------------------- uprights
  const upR = TUBE.upright / 2;
  const upY0 = lugR - 0.0005;
  const upZ = (y) => lerp(S.uprightZ - 0.0005, S.uprightTopZ, (y - upY0) / (EYE.y - upY0));
  // Narrower across the bike near the pivot, to clear the chain on one side and the down tube on the other.
  const upRz = (y) => lerp(0.0098, upR, smooth((y - 0.05) / 0.07));
  for (const sd of [1, -1]) {
    const pts = [];
    const ra = [];
    const rb = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const y = lerp(upY0, EYE.y, Math.pow(i / n, 1.6));
      pts.push(new V3(0, y, sd * upZ(y)));
      ra.push(upR);
      rb.push(upRz(y));
    }
    add(K.tubeGeo(pts, ra, rb, XAX, 32, {
      trimStart: (p, T) => {
        const t = K.hitCyl(p, T, ORIGIN, ZAX, lugR - 0.001);
        p.addScaledVector(T, Math.abs(t[0]) < Math.abs(t[1]) ? t[0] : t[1]);
      },
      trimEnd: (p, T) => p.addScaledVector(T, K.hitCyl(p, T, EYE, ZAX, TUBE.crossTube / 2 - 0.001)[0]),
    }), mats.frameSteel);
    const dir = pts[n].clone().sub(pts[0]).normalize();
    const bz = new V3().crossVectors(dir, XAX);
    // The fillet stops short of the housing's inner face: an inboard arc would hang in the gap the shock head needs.
    const top = K.saddle(new V3(0, 0.24, sd * upZ(0.24)), dir, XAX, bz, upR, upR, EYE, ZAX, TUBE.crossTube / 2, 0.0014);
    const under = (i) => Math.abs(top.pts[i % top.pts.length].z) > S.trunnionHousingInnerZ + 0.003;
    const start = top.pts.findIndex((_, i) => under(i + 1) && !under(i)) + 1;
    const run = { pts: [], nrm: [] };
    for (let i = start; under(i); i++) {
      run.pts.push(top.pts[i % top.pts.length]);
      run.nrm.push(top.nrm[i % top.nrm.length]);
    }
    bead(run, 0.0044, { closed: false });
    const down = dir.clone().negate();
    bead(K.saddle(new V3(0, 0.07, sd * upZ(0.07)), down, XAX, bz, upR, upRz(upY0), ORIGIN, ZAX, lugR, 0.001), 0.004);
  }

  // ----------------------------------------------------- trunnion housings
  // A bearing housing on top of each upright: an open tube stub lying across the bike. The shock's
  // trunnion head sits in the gap between the two, which stays open all round for the head and its knobs.
  const ctR = TUBE.crossTube / 2;
  const ctBore = 0.012;
  const ctHalf = S.crossTubeHalfLength;
  const ctInner = S.trunnionHousingInnerZ;
  const seatZ = 0.044; // bearing seat, deep enough that the bolt head sits well inside the open end
  const rimMat = mats.custom('swingarm.facedRim', (T) => new T.MeshStandardMaterial({ color: 0x4a4c50, metalness: 0.5, roughness: 0.65 }));
  // Frame paint without its gloss coat: seen along the stub from the non-drive side, the gloss wall mirrors the studio key box and reads as bare silver.
  const stubPaint = mats.custom('swingarm.stubPaint', () => {
    const m = mats.frameSteel.clone();
    m.name = 'swingarm.stubPaint';
    m.clearcoat = 0;
    m.metalness = 0.6;
    m.roughness = 0.6;
    m.roughnessMap = null;
    return m;
  });
  const housings = new THREE.Group();
  housings.position.copy(EYE);
  steelParts.add(housings);
  for (const sd of [1, -1]) {
    const ch = 0.0007;
    const shell = [[0, ctInner], [ctR - ch, ctInner], [ctR, ctInner + ch], [ctR, ctHalf - ch]];
    add(mirrored(K.latheZ(shell, 56), sd), stubPaint, housings);
    // The open end is faced back to bare metal: dull grey in the owner's photos. Half metallic, so it cannot mirror the sky as a bright ring.
    const rim = [[ctR, ctHalf - ch], [ctR - ch, ctHalf], [ctBore + ch, ctHalf], [ctBore, ctHalf - ch]];
    add(mirrored(K.latheZ(rim, 56), sd), rimMat, housings);
    // Bore wall and the bearing face at its bottom are matt and dark: nothing shades the inside of the bore from the
    // studio lights, so gloss paint there shows as a white crescent from the non-drive side.
    add(mirrored(K.latheZ([[ctBore, ctHalf - ch], [ctBore, seatZ]], 56), sd), mats.blackMatte, housings);
    add(mirrored(K.latheZ([[ctBore, seatZ], [0, seatZ]], 40), sd), mats.blackMatte, housings);
    // Recessed socket head of the trunnion bolt, matt like the bore so its edges do not flash white either.
    const bolt = [[0.008, seatZ], [0.008, seatZ + 0.0052], [0.0072, seatZ + 0.006], [0.0043, seatZ + 0.006], [0.0043, seatZ + 0.002], [0, seatZ + 0.002]];
    add(mirrored(K.latheZ(bolt, 24), sd), mats.blackMatte, housings);
  }

  // ------------------------------------------------------------ seat stays
  const ssR = TUBE.seatStay / 2;
  const ssTopZ = 0.0465; // keeps the stay and its fillet inside the outer end of the housing
  const ssEndZ = 0.0745; // outboard of the dropout plate centre, clear of the caliper
  const ssDir2 = new V3(EYE.x - AX, EYE.y - AY, 0).normalize(); // axle -> housing, side view
  // Sideways bends traced from the owner's rear photo as [fraction of the length, fraction of the spread]. Both stays
  // are straight in side view and run parallel to the wheel into the dropout; the brake side has a dogleg above that.
  const ssBend = {
    1: [[0, 0], [0.25, 0.3], [0.5, 0.6], [0.72, 0.86], [0.8, 0.95], [0.86, 1], [0.93, 1], [1, 1]],
    [-1]: [[0, 0], [0.1, 0.09], [0.19, 0.17], [0.34, 0.235], [0.48, 0.295], [0.575, 0.315], [0.66, 0.455], [0.78, 0.823], [0.865, 0.993], [0.93, 1], [1, 1]],
  };
  const ssTop = new V3(EYE.x, EYE.y, 0);
  const ssEnd = new V3(AX + ssDir2.x * 0.0225, AY + ssDir2.y * 0.0225, 0);
  const ssCurve = (sd) => new THREE.CatmullRomCurve3(
    ssBend[sd].map(([s, w]) => ssTop.clone().lerp(ssEnd, s).setZ(sd * lerp(ssTopZ, ssEndZ, w))), false, 'centripetal');
  for (const sd of [1, -1]) {
    const pts = ssCurve(sd).getSpacedPoints(28);
    const top = pts[0].clone();
    const end = pts[pts.length - 1].clone();
    const d = top.clone().sub(pts[1]).normalize();
    const dEnd = pts[pts.length - 2].clone().sub(end).normalize();
    const ra = pts.map(() => ssR);
    const rb = pts.map(() => ssR);
    K.dome(pts, ra, rb, 0.0065);
    add(K.tubeGeo(pts, ra, rb, ZAX, 20, {
      trimStart: (p, T) => p.addScaledVector(T, K.hitCyl(p, T, EYE, ZAX, ctR - 0.001)[1]),
    }), mats.frameSteel);
    const n = ZAX.clone().addScaledVector(d, -d.z).normalize();
    const b = new V3().crossVectors(d, n);
    bead(K.saddle(top.clone().addScaledVector(d, -0.04), d, n, b, ssR, ssR, EYE, ZAX, ctR, 0.0009), 0.0032, { pitch: 0.0036 });
    bead(K.circle(end.clone().addScaledVector(dEnd, 0.0005), dEnd, ssR + 0.0004, -0.6, 28), 0.003, { pitch: 0.0036 });
  }

  // ------------------------------------------------------------ chainstays
  // Flat yoke plates jog outboard between tyre and chainring, then socket into round stays through a brass sleeve.
  const csFrontR = TUBE.chainStayFront / 2;
  const csRearR = TUBE.chainStayRear / 2;
  const yokeZ0 = 0.0318;
  const csZ0 = 0.0478;
  const csZ1 = 0.0715;
  const csZ = (x) => lerp(csZ0, csZ1, smooth((-x - 0.19) / 0.215));
  const csCtrl = [[-0.094, 0], [-0.14, 0.0003], [-0.20, 0.001], [-0.26, 0.0025], [-0.30, 0.0045], [-0.345, 0.0095], [-0.385, 0.021], [-0.412, 0.0305]];
  const yokeH = 0.029;
  const yokeT = 0.007;
  const yokeMid = (x) => lerp(yokeZ0, csZ0, smooth((-x - 0.031) / 0.058));
  const dropT = 0.008;
  const dropZ = 0.0675 + dropT / 2; // inner face on the hub locknut
  for (const sd of [1, -1]) {
    const curve = new THREE.CatmullRomCurve3(csCtrl.map(([x, y]) => new V3(x, y, sd * csZ(x))), false, 'centripetal');
    const pts = curve.getSpacedPoints(40);
    const m = pts.length;
    const ra = [];
    const rb = [];
    for (let i = 0; i < m; i++) {
      const t = i / (m - 1);
      const r = t < 0.95 ? lerp(csFrontR, csRearR, t / 0.95) : lerp(csRearR, 0.006, (t - 0.95) / 0.05);
      ra.push(r);
      rb.push(r);
    }
    const neck = pts[m - 3].clone();
    const neckDir = pts[m - 2].clone().sub(pts[m - 4]).normalize();
    const neckR = ra[m - 3];
    const stayAt = (x) => {
      let i = 0;
      while (i < m - 2 && pts[i + 1].x > x) i++;
      const f = (x - pts[i].x) / (pts[i + 1].x - pts[i].x);
      return { p: pts[i].clone().lerp(pts[i + 1], f), r: lerp(ra[i], ra[i + 1], f) };
    };
    const start = pts[0].clone();
    const startDir = pts[1].clone().sub(pts[0]).normalize();
    K.dome(pts, ra, rb, 0.005);
    add(K.tubeGeo(pts, ra, rb, YAX, 20, { capStart: true }), mats.frameSteel);
    bead(K.circle(neck, neckDir, neckR + 0.0004, 0.6, 28), 0.003, { pitch: 0.0036 });

    // Brass sleeve at the yoke joint.
    const sleeve = add(new THREE.LatheGeometry([
      [0.0105, -0.0065], [0.0122, -0.0065], [0.0129, -0.006], [0.0133, -0.0048], [0.0133, 0.0048], [0.0129, 0.006], [0.0122, 0.0065], [0.0105, 0.0065],
    ].map(([r, y]) => new THREE.Vector2(r, y)), 40), mats.brass);
    U.aim(sleeve, start.clone().addScaledVector(startDir, 0.0045).toArray(), startDir.toArray());

    // Yoke plate, drawn in plan (x, z) and extruded over its height.
    const outer = [];
    const inner = [];
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      const x = lerp(-0.021, -0.0935, i / steps);
      const dz = (yokeMid(x - 0.0005) - yokeMid(x + 0.0005)) / 0.001;
      const nl = Math.hypot(1, dz);
      outer.push([x - (dz / nl) * yokeT * 0.5, sd * (yokeMid(x) + (yokeT * 0.5) / nl)]);
      inner.push([x + (dz / nl) * yokeT * 0.5, sd * (yokeMid(x) - (yokeT * 0.5) / nl)]);
    }
    const yoke = U.plate([...outer, ...inner.reverse()], yokeH, mats.frameSteel, [], 0.0012);
    yoke.rotation.x = Math.PI / 2;
    steelParts.add(yoke);
    const a0 = Math.asin((yokeH / 2) / ringR) + 0.04;
    for (const side of [-1, 1]) {
      const pts2 = [];
      const nrm = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI - a0 + (i / 12) * 2 * a0;
        pts2.push(new V3(Math.cos(a) * (ringR + 0.0006), Math.sin(a) * (ringR + 0.0006), sd * (yokeZ0 + side * (yokeT / 2 + 0.0006))));
        nrm.push(new V3(-0.7, 0, sd * side * 0.7));
      }
      bead({ pts: pts2, nrm }, 0.0028, { closed: false, pitch: 0.0036 });
    }

    // ---------------------------------------------------------- dropouts
    const tip = pts[m - 1];
    const nx = tip.x - AX + 0.004;
    const ny = tip.y - AY - 0.001;
    const outline = K.unionOutline((x, y) => Math.hypot(x, y) <= 0.0185
      || K.inCapsule(x, y, nx, ny, 0.0115, 0.0064)
      || K.inCapsule(x, y, ssDir2.x * 0.031, ssDir2.y * 0.031, 0.0105, 0.0062));
    const slot = K.stadium(-0.009, 0, 0.009, 0, 0.0052, 10);
    const plate = U.plate(outline.map(([x, y]) => [x + AX, y + AY]), dropT, mats.frameSteel, [slot.map(([x, y]) => [x + AX, y + AY])], 0.0007);
    plate.position.z = sd * dropZ;
    steelParts.add(plate);

    // Brass hardware: axle washer, slot adjuster screw, and two barrel bosses with bolts under the chainstay end.
    const zo = dropZ + dropT / 2;
    const washer = [[0.0056, zo], [0.0124, zo], [0.013, zo + 0.0006], [0.013, zo + 0.0019], [0.0122, zo + 0.0027], [0.0056, zo + 0.0027], [0.0056, zo]];
    add(mirrored(K.latheZ(washer, 40), sd), mats.brass, hardware).position.set(AX, AY, 0);
    const screw = add(new THREE.LatheGeometry([
      [0, -0.006], [0.002, -0.006], [0.002, 0], [0.0036, 0], [0.0036, 0.0055], [0.0028, 0.0062], [0, 0.0062],
    ].flatMap(([r, y], i, a) => (i > 0 && i < a.length - 1 ? [new THREE.Vector2(r, y), new THREE.Vector2(r, y)] : [new THREE.Vector2(r, y)])), 10), mats.brass, hardware);
    U.aim(screw, [AX - 0.0188, AY, sd * dropZ], [-1, 0, 0]);
    for (const ahead of [0.053, 0.069]) {
      const { p, r } = stayAt(AX + ahead);
      const c = new V3(p.x, p.y - r - 0.0022, p.z);
      const barrel = [[0.0031, -0.006], [0.0049, -0.006], [0.0055, -0.0054], [0.0055, 0.0054], [0.0049, 0.006], [0.0031, 0.006], [0.0031, -0.006]];
      add(K.latheZ(barrel, 24), mats.brass, hardware).position.copy(c);
      hardware.add(U.tube([c.x, c.y, c.z + sd * 0.006], [c.x, c.y, c.z + sd * 0.0094], 0.0043, 0.0043, mats.steel, { radial: 16 }));
      hardware.add(U.tube([c.x, c.y, c.z - sd * 0.006], [c.x, c.y, c.z - sd * 0.0088], 0.0046, 0.0046, mats.steel, { radial: 6 }));
    }
  }

  // --------------------------------------------------------------- IS tabs
  // One plate across the non-drive seat stay; holes 51 mm apart on a line 22 mm nearer the axle than the caliper.
  const cal = new V3(S.caliper[0] - AX, S.caliper[1] - AY, 0);
  const calR = cal.length();
  const rad = cal.clone().multiplyScalar(1 / calR);
  const tan = new V3(-rad.y, rad.x, 0);
  const isMid = cal.clone().addScaledVector(rad, -0.022);
  const isA = isMid.clone().addScaledVector(tan, 0.0255);
  const isB = isMid.clone().addScaledVector(tan, -0.0255);
  const tabT = 0.006;
  const tabZ = -(0.0629 + tabT / 2);
  {
    const outline = K.stadium(isA.x + AX, isA.y + AY, isB.x + AX, isB.y + AY, 0.0088, 16);
    const holes = [isA, isB].map((h) => U.circlePoints(h.x + AX, h.y + AY, 0.0031, 20));
    const tab = U.plate(outline, tabT, mats.frameSteel, holes, 0.0006);
    tab.position.z = tabZ;
    steelParts.add(tab);
    // Fillets where the plate's outer face cuts the stay.
    const cross2 = (a, b) => a.x * b.y - a.y * b.x;
    const perp = new V3(-ssDir2.y, ssDir2.x, 0);
    const sinA = cross2(tan, ssDir2);
    const along = isMid.dot(ssDir2) - (cross2(isMid, ssDir2) / sinA) * tan.dot(ssDir2);
    const stayZ = -ssCurve(-1).getPointAt(1 - (along - 0.0225) / (EYE.distanceTo(new V3(AX, AY, 0)) - 0.0225)).z;
    const faceZ = tabZ - tabT / 2;
    const h = Math.sqrt(Math.max(ssR * ssR - (stayZ + faceZ) ** 2, 1e-8));
    const half = 0.0088 / Math.abs(sinA);
    for (const sgn of [1, -1]) {
      const off = perp.clone().multiplyScalar(sgn * h);
      const s = cross2(off.clone().sub(isMid), ssDir2) / sinA;
      const c = isMid.clone().addScaledVector(tan, s);
      c.set(c.x + AX, c.y + AY, faceZ - 0.0004);
      bead([c.clone().addScaledVector(ssDir2, -half), c.clone().addScaledVector(ssDir2, half)], 0.002, { closed: false, pitch: 0.0034 });
    }
  }

  // ----------------------------------------------------------- truss brace
  // Laser-cut plate bolted to the front of the uprights: arms to the top bolts, an A, legs to the bottom bolts.
  {
    const t = 0.003;
    const x0 = upR + 0.004;
    const truss = new THREE.Group();
    truss.rotation.y = Math.PI / 2; // plate (x, y) -> swingarm (-z, y), thickness along +x
    truss.position.x = x0 + t / 2;
    steelParts.add(truss);
    const mat = mats.steelBrushed;
    const topY = 0.239;
    const botY = 0.122;
    const node = [0, 0.206];
    const barY = 0.166;
    const lugs = [[upZ(topY), topY], [-upZ(topY), topY], [upZ(botY), botY], [-upZ(botY), botY]];
    const strut = (a, b, w, trimA = 0, trimB = 0) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy);
      const ux = dx / l;
      const uy = dy / l;
      const p0 = [a[0] + ux * trimA, a[1] + uy * trimA];
      const p1 = [b[0] - ux * trimB, b[1] - uy * trimB];
      const hx = (-uy * w) / 2;
      const hy = (ux * w) / 2;
      truss.add(U.plate([[p0[0] + hx, p0[1] + hy], [p1[0] + hx, p1[1] + hy], [p1[0] - hx, p1[1] - hy], [p0[0] - hx, p0[1] - hy]], t, mat));
    };
    const lugR2 = 0.0078;
    for (const [z, y] of lugs) {
      truss.add(U.plate(U.circlePoints(z, y, lugR2, 28), t, mat, [U.circlePoints(z, y, 0.0027, 16)]));
      // Stand-off boss on the upright and the bolt head.
      steelParts.add(U.tube([upR - 0.002, y, -z], [x0, y, -z], 0.0048, 0.0048, mats.frameSteel, { radial: 16 }));
      const head = add(new THREE.LatheGeometry([[0.004, 0], [0.004, 0.0007], [0.0033, 0.0018], [0.0018, 0.0024], [0, 0.0026]].map(([r, yy]) => new THREE.Vector2(r, yy)), 16), mats.steel);
      U.aim(head, [x0 + t, y, -z], [1, 0, 0]);
    }
    const star = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i / 10) * TAU;
      const r = i % 2 ? 0.0027 : 0.0066;
      star.push([node[0] + r * Math.cos(a), node[1] + r * Math.sin(a)]);
    }
    truss.add(U.plate(U.circlePoints(node[0], node[1], 0.0105, 32), t, mat, [star]));
    const w = 0.0064;
    for (const s of [1, -1]) {
      strut([s * lugs[0][0], topY], node, w, lugR2 - 0.0008, 0.0096);
      strut(node, [s * 0.0275, barY], w, 0.0096, 0);
      strut([s * 0.0165, barY], [s * lugs[2][0], botY], w, 0, lugR2 - 0.0008);
      truss.add(U.plate(U.circlePoints(s * 0.0275, barY, w / 2, 12), t, mat));
    }
    strut([-0.0275, barY], [0.0275, barY], w);
  }

  // ------------------------------------------------------------- assemble
  const root = U.tag(new THREE.Group(), 'frame', 'Swingarm');
  root.name = 'swingarm';
  const structure = U.mergeByMaterial(steelParts);
  root.add(structure);
  const hw = U.tag(U.mergeByMaterial(hardware), 'brass', 'Dropout hardware');
  hw.name = 'dropout-hardware';
  root.add(hw);
  bodies.swingarm.add(root);

  // The assembler turns shadows on after build; beads, bore liners and small hardware are not worth a shadow draw.
  const shadowless = [...hw.children, ...structure.children.filter((m) => m.material === mats.brassBraze || m.material === mats.blackMatte)];
  let first = true;
  const update = () => {
    if (!first) return;
    first = false;
    for (const m of shadowless) m.castShadow = false;
  };

  return { update };
}

// Rear shock: Öhlins TTX Air style trunnion air shock, 165 mm eye to eye with
// 45 mm of stroke. Both halves live in the frame body and are re-aimed every
// frame between the frame mount and the swingarm eye.

const DEG = Math.PI / 180;

// CAN_END from the trunnion plus BUMPER_TOP from the eye is the compressed length: the seal head lands on the bumper.
const CAN_END = 0.093;
const BUMPER_TOP = 0.027;
const TRUNNION_HALF = 0.0248; // reaches the bosses frame.js puts through its gusset plates

export function build(ctx) {
  const { THREE, SPEC, mats, U, bodies } = ctx;
  const { SHOCK } = SPEC;

  // Lathe about +Y from [r, y, soft] points, creased unless soft. Walk the outside in +y for outward faces.
  const lathe = (profile, segments = 48) => {
    const pts = [];
    profile.forEach(([r, y, soft], i) => {
      pts.push(new THREE.Vector2(r, y));
      if (!soft && i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, y));
    });
    return new THREE.LatheGeometry(pts, segments);
  };
  const part = (parent, geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };
  const blue = mats.custom('shockBlueAno', (T) => new T.MeshStandardMaterial({ color: 0x1d55c4, metalness: 1.0, roughness: 0.32 }));

  // -------------------------------------------------------------- body half
  // Local frame: origin on the trunnion axis, +Y toward the eye, +X toward the top tube.
  const bodyParts = new THREE.Group();
  {
    // Flat-backed head with a rounded shoulder.
    const head = [[0, -0.0155]];
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * 90 * DEG;
      head.push([0.012 + 0.0125 * Math.sin(a), -0.003 - 0.0125 * Math.cos(a), true]);
    }
    const can = [
      ...head,
      [0.0245, 0.012], [0.0236, 0.0126], [0.0236, 0.0154], [0.0245, 0.016], [0.0245, 0.032, true],
      [0.0241, 0.0345, true], [0.0229, 0.0372, true], [0.0218, 0.0392, true], [0.0215, 0.0405, true],
      [0.0215, 0.075], [0.0222, 0.0753], [0.0222, 0.0788], [0.0206, 0.0793], [0.0206, 0.082], [0.0218, 0.0825], [0.0218, 0.085],
      [0.0203, 0.0855], [0.0203, 0.0875], [0.0212, 0.088], [0.0212, 0.0902], [0.0178, CAN_END], [0.0147, CAN_END], [0.0147, 0.080],
    ];
    part(bodyParts, lathe(can, 56), mats.blackAno);

    // Trunnion barrel across the head. The bolts and bosses belong to the frame's gusset.
    const barrel = part(bodyParts, new THREE.CylinderGeometry(0.0125, 0.0125, TRUNNION_HALF * 2, 36), mats.blackAno);
    barrel.rotation.x = Math.PI / 2;

    // Gold compression adjuster under the head, with a hex key socket.
    const knob = new THREE.Group();
    knob.position.set(0, 0.0355, 0);
    knob.rotation.z = Math.PI / 2; // lathe +Y -> local -X, away from the top tube
    bodyParts.add(knob);
    part(knob, lathe([[0.0084, 0.019], [0.0084, 0.0252], [0, 0.0252]], 28), mats.blackAno);
    part(knob, lathe([[0.0072, 0.0252], [0.0072, 0.0338], [0.0063, 0.0347], [0.003, 0.0347], [0.003, 0.0327], [0, 0.0327]], 16), mats.goldAno);
    part(knob, lathe([[0.0077, 0.0257], [0.0077, 0.0274], [0.0072, 0.0274]], 28), mats.goldAno);

    // Schrader air valve on the non-drive underside of the head.
    const valve = new THREE.Group();
    valve.position.set(0, 0.026, 0);
    valve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.8, 0, -0.6));
    bodyParts.add(valve);
    part(valve, lathe([[0.0048, 0.021], [0.0048, 0.0262], [0.0036, 0.0268], [0.0036, 0.031], [0, 0.031]], 16), mats.steel);
    part(valve, lathe([[0.0043, 0.0298], [0.0043, 0.0362], [0.0036, 0.037], [0, 0.037]], 10), mats.blackAno);
  }
  const body = U.mergeByMaterial(bodyParts);
  body.name = 'shock-body';

  // Yellow labels on both sides of the air can.
  const labelTex = U.artTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#f6c500';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111111';
    g.lineWidth = 7;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = '#111111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic 900 150px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    const text = 'ÖHLINS';
    const scale = Math.min(1, (w - 70) / g.measureText(text).width);
    g.translate(w / 2, h / 2 + 8);
    g.scale(scale, 1);
    g.fillText(text, 0, 0);
  });
  const labelMat = mats.custom('ohlinsLabel', (T) => new T.MeshStandardMaterial({
    map: labelTex, roughness: 0.55, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  const label = (() => {
    const r = 0.02175;
    const y0 = 0.0445;
    const y1 = 0.0725;
    const arc = 0.74;
    const segs = 12;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    for (const sd of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= 1; i++) {
        for (let j = 0; j <= segs; j++) {
          const a = (j / segs - 0.5) * arc;
          const y = i ? y1 : y0;
          pos.push(r * Math.sin(a), y, sd * r * Math.cos(a));
          nor.push(Math.sin(a), 0, sd * Math.cos(a));
          // Text runs eye to mount on the drive side and mount to eye on the other, upright toward the top tube on both.
          uv.push(sd > 0 ? 1 - i : i, j / segs);
        }
      }
      for (let j = 0; j < segs; j++) {
        const a = base + j;
        const b = base + j + 1;
        const c = base + segs + 1 + j;
        const d = c + 1;
        if (sd > 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return new THREE.Mesh(geo, labelMat);
  })();
  body.add(label);

  // ------------------------------------------------------------- shaft half
  // Local frame: origin on the eye axis, +Y toward the mount, +X away from the top tube.
  const shaftParts = new THREE.Group();
  {
    const eyelet = part(shaftParts, lathe([
      [0.006, -0.0105], [0.0108, -0.0105], [0.0115, -0.0098], [0.0115, 0.0098], [0.0108, 0.0105], [0.006, 0.0105], [0.006, -0.0105],
    ], 40), mats.blackAno);
    eyelet.rotation.x = Math.PI / 2;
    for (const sd of [1, -1]) {
      const reducer = part(shaftParts, lathe([[0.004, 0.0105], [0.0078, 0.0105], [0.0078, 0.0124], [0.004, 0.0124], [0.004, 0.0105]], 28), mats.blackAno);
      reducer.rotation.x = (sd * Math.PI) / 2;
    }
    const lug = part(shaftParts, new THREE.BoxGeometry(0.018, 0.0145, 0.021), mats.blackAno);
    lug.position.y = 0.01125;
    part(shaftParts, lathe([[0, 0.018], [0.015, 0.018], [0.0158, 0.0188], [0.0158, 0.0228], [0.015, 0.0235], [0.0139, 0.0235]], 44), mats.blackAno);
    // Bottom-out bumper against the base of the damper body.
    part(shaftParts, lathe([
      [0.0139, 0.0235], [0.0156, 0.0235, true], [0.0164, 0.0244, true], [0.0164, 0.0261, true], [0.0156, BUMPER_TOP, true], [0.0139, BUMPER_TOP],
    ], 40), mats.rubber);
    // Polished damper body that telescopes into the air can.
    part(shaftParts, lathe([[0.0138, 0.0262], [0.0138, 0.088], [0, 0.088]], 48), mats.stanchion);

    // Rebound adjuster on the eyelet end: gold dial with a blue cap.
    const knob = new THREE.Group();
    knob.position.set(0, 0.0208, 0);
    knob.rotation.z = -Math.PI / 2; // lathe +Y -> local +X
    shaftParts.add(knob);
    part(knob, lathe([[0.0034, 0.014], [0.0034, 0.019], [0, 0.019]], 16), mats.blackAno);
    part(knob, lathe([[0.0034, 0.019], [0.0051, 0.019], [0.0051, 0.0234], [0.0034, 0.0234]], 14), mats.goldAno);
    part(knob, lathe([[0.0034, 0.0234], [0.0045, 0.0234], [0.0045, 0.0282], [0.0038, 0.029], [0, 0.029]], 24), blue);
  }
  const shaft = U.mergeByMaterial(shaftParts);
  shaft.name = 'shock-shaft';

  // Travel o-ring: pushed along the damper body by the seal head, then left behind.
  const oringGeo = new THREE.TorusGeometry(0.0146, 0.0011, 8, 36);
  oringGeo.rotateX(Math.PI / 2);
  const oring = new THREE.Mesh(oringGeo, mats.rubber);
  shaft.add(oring);
  const ORING_MIN = BUMPER_TOP + 0.0006;
  let oringY = Infinity;

  const root = U.tag(new THREE.Group(), 'frame', 'Öhlins TTX Air shock');
  root.name = 'shock';
  root.add(body, shaft);
  bodies.frame.add(root);

  // The assembler turns shadows on after build; only the large black parts are worth a shadow draw.
  const trim = [...body.children, ...shaft.children].filter((m) => m.material !== mats.blackAno && m.material !== mats.stanchion);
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
    const len = Math.hypot(ex - mx, ey - my);
    const half = (Math.atan2(ey - my, ex - mx) - Math.PI / 2) / 2;
    body.position.set(mx, my, 0);
    body.quaternion.set(0, 0, Math.sin(half), Math.cos(half));
    shaft.position.set(ex, ey, 0);
    shaft.quaternion.set(0, 0, Math.sin(half + Math.PI / 2), Math.cos(half + Math.PI / 2));
    oringY = Math.max(ORING_MIN, Math.min(oringY, len - CAN_END - 0.0013));
    oring.position.y = oringY;
    if (first) {
      for (const m of trim) m.castShadow = false;
      first = false;
    }
  };

  return { update };
}

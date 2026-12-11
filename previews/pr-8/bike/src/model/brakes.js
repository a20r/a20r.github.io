// TRP Slate Evo four-piston calipers with their mount hardware, and the rear
// IS-to-post adapter. Pads and pistons close on the rotor with the brake inputs.

const MM = 0.001;
const DEG = Math.PI / 180;

// Caliper drawing frame, in millimetres: origin at the body centre on the rotor
// plane, x along the rotor tangent, y radially outward, z across (+z towards
// the wheel centre plane, so the fork leg and the seat stay are on -z).
const R0 = 79.3; // radius of the body centre the shared shape is drawn for
const HALF = 14.5; // rotor plane to the outer face of each body half
const WALL = 8.2; // rotor plane to the pad pocket wall
const SLOT = 2; // half width of the rotor slot through the end blocks
const PISTON_X = 10.5;
const PISTON_Y = 0.5;
const PIN_Y = 14.5;
const FRICTION = 3.4;
const BACKING = 1.6;
const BANJO_REACH = 7; // banjo eye centre to the hose port
const CLEAR = 0.0004; // pad to rotor gap per side with the lever released, metres

// Post mounts as the fork builds them: 74.2 mm apart on the rotor plane, faces
// 15.6 mm radially above the body centre, 13 mm posts.
const BOLT_X = 37.1;
const FACE_Y = 15.6;
const EAR_TOP = 23.6;
const POST_R = 6.5;
const POST_H = 7.5;

// Rear IS mount as the swingarm builds it: two holes 51 mm apart on a line
// 22 mm nearer the axle than the body centre, tab faces 10.9 and 16.9 mm
// outboard of the rotor plane.
const IS_X = 25.5;
const IS_Y = -22;
const TAB_IN = -10.9;
const TAB_OUT = -16.9;

export function build(ctx) {
  const { THREE, SPEC, mats, U, bodies } = ctx;
  const { PT, WHEEL } = SPEC;
  const mesh = (g, m) => new THREE.Mesh(g, m);
  const decals = [];

  // Outline [[x, y], ...] extruded from z0 to z1; the bevel stays inside the outline.
  const ext = (outline, z0, z1, bevel = 0, holes = []) => {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: z1 - z0 - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 8,
    });
    return g.translate(0, 0, z0 + bevel);
  };
  const mirrorX = (outline) => outline.map(([x, y]) => [-x, y]).reverse();
  const arcPts = (cx, cy, r, a0, a1, n) => {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = (a0 + ((a1 - a0) * i) / n) * DEG;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return out;
  };
  // Lathe about +Y from [r, y] points with hard corners.
  const lathe = (profile, seg = 20) => {
    const pts = [];
    profile.forEach(([r, y], i) => {
      pts.push(new THREE.Vector2(r, y));
      if (i > 0 && i < profile.length - 1) pts.push(new THREE.Vector2(r, y));
    });
    return new THREE.LatheGeometry(pts, seg);
  };
  const hex = (r, h) => {
    const g = new THREE.CylinderGeometry(r, r, h, 6).toNonIndexed();
    g.computeVertexNormals();
    return g;
  };
  const toZ = (g) => g.rotateX(Math.PI / 2); // lathe axis +Y -> +Z
  const toMinusZ = (g) => g.rotateX(-Math.PI / 2);

  const yTop = (x) => Math.sqrt((R0 + 19) ** 2 - x * x) - R0;

  // Side outline of a body half: arched top, flat belly with a scallop between the bores.
  const side = [[29, -1.5], [29, yTop(29) - 1.5]];
  for (let x = 27.5; x >= -27.5; x -= 2.5) side.push([x, yTop(x)]);
  side.push([-29, yTop(29) - 1.5], [-29, -1.5]);
  side.push(...arcPts(-19, -1.5, 10, 180, 270, 8).slice(1), [-4.5, -11.5], [-2.5, -9.8], [2.5, -9.8], [4.5, -11.5]);
  side.push(...arcPts(19, -1.5, 10, 270, 360, 8).slice(0, -1));

  // Raised land over each pair of bores.
  const land = [...arcPts(PISTON_X, PISTON_Y, 9, -90, 90, 12), ...arcPts(-PISTON_X, PISTON_Y, 9, 90, 270, 12)];
  const endBlock = [[21.5, -10], [25, -9.4], [29, -1.5], [29, 11], [21.5, 11]];
  const bridge = [[15.5, 12.5], [21.5, 12.5], [21.5, 11], [29, 11], [29, yTop(29) - 1.5]];
  for (const x of [27.5, 25, 22.5, 20, 17.5, 15.5]) bridge.push([x, yTop(x)]);
  // Mount ear: a rib off the bridge that carries the bolt boss over the post.
  const earIn = BOLT_X - POST_R - 0.4;
  const ear = [[18, 12.8], [earIn, 12.8], [earIn, FACE_Y], [BOLT_X, FACE_Y], [BOLT_X, EAR_TOP], [24.5, EAR_TOP], [18, 17.2]];
  const earBoss = lathe([[0, FACE_Y], [6.8, FACE_Y], [6.8, EAR_TOP - 0.8], [6, EAR_TOP], [0, EAR_TOP]], 28);

  const boltHead = lathe([[3.1, 0], [3.1, 1.6], [2.6, 2.2], [1.5, 2.2], [1.5, 1], [0, 1]]);
  const capScrew = lathe([[6, 0], [6, 1], [4.9, 1], [4.9, 6.4], [4.3, 7], [2.5, 7], [2.5, 4.2], [0, 4.2]]);
  // Banjo drawn about its bolt axis (+X towards the seat), neck along +Y.
  const banjoEye = lathe([[2.4, -2.3], [3.8, -2.3], [4.2, -1.9], [4.2, 1.9], [3.8, 2.3], [2.4, 2.3]], 24).rotateZ(-Math.PI / 2);
  const banjoBolt = U.mergeGeometries([
    new THREE.CylinderGeometry(3.9, 3.9, 0.6, 20).translate(0, 0.3, 0).toNonIndexed(),
    hex(3.5, 2.6).translate(0, 1.9, 0),
  ]).rotateZ(Math.PI / 2).translate(-2.3, 0, 0);

  // Pads: steel backing plate with the pin tab, two friction blocks split by a
  // wear groove. The piston pair rides on the back of the plate.
  const sector = (ri, ro, a0, a1, n) => {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + ((a0 - a1) * i) / n;
      out.push([ro * Math.sin(a), ro * Math.cos(a) - R0]);
    }
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      out.push([ri * Math.sin(a), ri * Math.cos(a) - R0]);
    }
    return out;
  };
  const backingGeo = (() => {
    const ri = R0 - 8.2;
    const ro = R0 + 10.4;
    const half = 20.5 / R0;
    const tab = 3.2;
    const n = 12;
    const ta = Math.asin(tab / ro);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = half + ((ta - half) * i) / n;
      out.push([ro * Math.sin(a), ro * Math.cos(a) - R0]);
    }
    out.push(...arcPts(0, PIN_Y, tab, 0, 180, 10));
    for (let i = 0; i <= n; i++) {
      const a = -ta + ((-half + ta) * i) / n;
      out.push([ro * Math.sin(a), ro * Math.cos(a) - R0]);
    }
    for (let i = 0; i <= n * 2; i++) {
      const a = -half + (2 * half * i) / (n * 2);
      out.push([ri * Math.sin(a), ri * Math.cos(a) - R0]);
    }
    const plate = ext(out, FRICTION, FRICTION + BACKING, 0, [U.circlePoints(0, PIN_Y, 1.8, 16)]);
    const pistons = [-1, 1].map((s) => new THREE.CylinderGeometry(8, 8, 4.4, 28).rotateX(Math.PI / 2).translate(s * PISTON_X, PISTON_Y, FRICTION + BACKING + 2.2).toNonIndexed());
    return U.mergeGeometries([plate, ...pistons]).scale(MM, MM, MM);
  })();
  const frictionGeo = (() => {
    const ri = R0 - 7;
    const ro = R0 + 9.6;
    const half = 19 / R0;
    const gap = 0.7 / R0;
    return U.mergeGeometries([ext(sector(ri, ro, -half, -gap, 10), 0, FRICTION), ext(sector(ri, ro, gap, half, 10), 0, FRICTION)]).scale(MM, MM, MM);
  })();

  const logoTex = U.artTexture(256, 96, (c, w, h) => {
    c.fillStyle = '#e4e5e7';
    c.font = 'italic 900 84px "Helvetica Neue", Helvetica, Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('TRP', w / 2, h / 2 + 5, w - 24);
  });
  const logoMat = mats.custom('trpLogo', (T) => new T.MeshStandardMaterial({
    map: logoTex, transparent: true, roughness: 0.4, metalness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
  }));

  // Merge a group drawn in millimetres into one mesh per material, in metres.
  const bake = (group) => {
    const out = U.mergeByMaterial(group);
    out.traverse((o) => {
      if (o.isMesh) o.geometry.scale(MM, MM, MM);
    });
    return out;
  };

  // Satin black, a little lighter than the anodised hardware so the forged shape reads.
  const body = mats.custom('caliperBody', (T) => new T.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.6, roughness: 0.5 }));
  const mPad = new THREE.Matrix4();
  const halfT = WHEEL.rotorThickness / 2;

  // port: hose entry in the caliper frame (mm). high: +1 or -1, the end that sits higher on the bike.
  function caliper(port, high) {
    const g = new THREE.Group();

    for (const s of [1, -1]) {
      const z0 = s > 0 ? WALL : -HALF;
      g.add(mesh(ext(side, z0, z0 + HALF - WALL, 1.2), body));
      const l0 = s > 0 ? HALF - 0.4 : -HALF - 1;
      g.add(mesh(ext(land, l0, l0 + 1.4, 0.5), body));
      const a = s > 0 ? SLOT : -WALL - 0.8;
      for (const o of [endBlock, mirrorX(endBlock)]) g.add(mesh(ext(o, a, a + WALL + 0.8 - SLOT, 0.3), body));
      // the halves meet on the rotor plane with a hairline split
      const b = s > 0 ? 0.15 : -WALL - 0.8;
      for (const o of [bridge, mirrorX(bridge)]) g.add(mesh(ext(o, b, b + WALL + 0.65), body));
    }

    for (const s of [1, -1]) {
      g.add(mesh(ext(s > 0 ? ear : mirrorX(ear), -6.8, 6.8, 0.8), body));
      g.add(mesh(earBoss.clone().translate(s * BOLT_X, 0, 0), body));
      g.add(mesh(capScrew.clone().translate(s * BOLT_X, EAR_TOP, 0), mats.steel));
      const socket = mesh(new THREE.CircleGeometry(2.4, 6).rotateX(-Math.PI / 2), body);
      socket.position.set(s * BOLT_X, EAR_TOP + 4.3, 0);
      g.add(socket);
      // bolts clamping the two halves, heads on the wheel side
      g.add(mesh(toZ(boltHead.clone()).translate(s * 24.5, 10.5, HALF), mats.steel));
      const sock = mesh(new THREE.CircleGeometry(1.4, 6), body);
      sock.position.set(s * 24.5, 10.5, HALF + 1.05);
      g.add(sock);
    }

    // Pad retaining pin across the window, head on the wheel side.
    g.add(U.tube([0, PIN_Y, -HALF + 2], [0, PIN_Y, HALF + 0.3], 1.5, 1.5, mats.steel, { radial: 12 }));
    g.add(mesh(toZ(boltHead.clone()).translate(0, PIN_Y, HALF), mats.steel));
    const pinSock = mesh(new THREE.CircleGeometry(1.4, 6), body);
    pinSock.position.set(0, PIN_Y, HALF + 1.05);
    g.add(pinSock);

    // Banjo standing on the outboard half. Its neck points straight away from
    // the body centre, which is the line the hose arrives on.
    const away = new THREE.Vector3(...port);
    const reach = away.length();
    away.divideScalar(reach);
    const eye = away.clone().multiplyScalar(reach - BANJO_REACH);
    const sgn = eye.x >= 0 ? 1 : -1;
    const axis = new THREE.Vector3(sgn, 0, 0).addScaledVector(away, -sgn * away.x).normalize();
    const banjo = new THREE.Group();
    banjo.matrixAutoUpdate = false;
    banjo.matrix.makeBasis(axis, away, new THREE.Vector3().crossVectors(axis, away)).setPosition(eye);
    banjo.add(mesh(banjoEye, body), mesh(banjoBolt, mats.steel));
    banjo.add(U.tube([0, 3.9, 0], [0, BANJO_REACH, 0], 3.2, 3.2, mats.steel, { radial: 14 }));
    g.add(banjo);
    // seat tower beside the eye; drawn as (-z, y) so the extrusion runs along x
    const tower = [[-eye.z - 3.6, yTop(eye.x) - 2], [-eye.z + 3.6, yTop(eye.x) - 2], ...arcPts(-eye.z, eye.y, 3.6, 0, 180, 8)];
    const t0 = eye.x + sgn * 2.1;
    const t1 = eye.x + sgn * 7.5;
    g.add(mesh(ext(tower, Math.min(t0, t1), Math.max(t0, t1), 0.4).rotateY(Math.PI / 2), body));

    // Bleed nipple with its dust cap on the wheel-side half, at the high end.
    const nx = high * 22;
    const ny = yTop(22) - 0.6;
    const nz = (WALL + HALF) / 2;
    g.add(mesh(hex(3, 2.6).translate(nx, ny + 1.3, nz), mats.steel));
    g.add(mesh(lathe([[2.3, 0], [2.3, 3.4], [1.7, 4.2], [0, 4.2]], 14).translate(nx, ny + 2.6, nz), body));

    const merged = bake(g);

    // Logo on both lands; the outboard one sits clear of the fork leg and the seat stay.
    const inner = new THREE.PlaneGeometry(17, 6.4).translate(0, PISTON_Y, HALF + 1.06);
    const outer = new THREE.PlaneGeometry(15, 5.6).translate(6.5, PISTON_Y, HALF + 1.06).rotateY(Math.PI);
    const logos = mesh(U.mergeGeometries([inner, outer]).scale(MM, MM, MM), logoMat);
    logos.userData.noShadow = true;
    decals.push(logos);
    merged.add(logos);

    // Both pads share one instanced mesh per material; instance 1 is the outboard pad.
    const backing = new THREE.InstancedMesh(backingGeo, mats.steelDark, 2);
    const friction = new THREE.InstancedMesh(frictionGeo, mats.padCompound, 2);
    merged.add(backing, friction);
    return { group: merged, pads: { backing, friction, last: -1 } };
  }

  function setPads(pads, act) {
    const a = act > 1 ? 1 : act > 0 ? act : 0;
    if (a === pads.last) return;
    pads.last = a;
    const z = halfT + CLEAR * (1 - a);
    mPad.makeTranslation(0, 0, z);
    pads.backing.setMatrixAt(0, mPad);
    pads.friction.setMatrixAt(0, mPad);
    mPad.makeRotationY(Math.PI).setPosition(0, 0, -z);
    pads.backing.setMatrixAt(1, mPad);
    pads.friction.setMatrixAt(1, mPad);
    pads.backing.instanceMatrix.needsUpdate = true;
    pads.friction.instanceMatrix.needsUpdate = true;
  }

  // Caliper frame on a body: centre c, wheel axle, rotor plane z.
  function mount(parent, c, axle, rotorZ, portPoint) {
    const a = Math.atan2(c[1] - axle[1], c[0] - axle[0]);
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    const holder = new THREE.Group();
    holder.position.set(c[0], c[1], rotorZ);
    holder.rotation.z = a - Math.PI / 2;
    parent.add(holder);
    const dx = (portPoint[0] - c[0]) / MM;
    const dy = (portPoint[1] - c[1]) / MM;
    const cal = caliper([dx * sin - dy * cos, dx * cos + dy * sin, (portPoint[2] - rotorZ) / MM], -cos >= 0 ? 1 : -1);
    return { holder, ...cal };
  }

  const front = mount(bodies.forkLower, PT.forkLower.caliper, PT.forkLower.axle, WHEEL.front.rotorZ, PT.forkLower.caliperPort);
  front.holder.add(U.tag(front.group, 'brakes', 'Front caliper'));

  const rear = mount(bodies.swingarm, PT.swingarm.caliper, PT.swingarm.rearAxle, WHEEL.rear.rotorZ, PT.swingarm.caliperPort);
  rear.holder.add(U.tag(rear.group, 'brakes', 'Rear caliper'));

  // IS-to-post adapter: plate on the inboard face of the frame tab, an arm at
  // each end that carries a post up past the rotor edge.
  {
    const g = new THREE.Group();
    const armIn = BOLT_X - POST_R;
    const armOut = BOLT_X + POST_R;
    const right = [
      [0, -29.5], [20, -29.5], ...arcPts(IS_X, IS_Y, 7.5, -90, 0, 8), [armOut, -11],
      [armOut, FACE_Y - 0.5], [armIn, FACE_Y - 0.5], [armIn, -10.5], [armIn - 4, -14.5], [0, -14.5],
    ];
    g.add(mesh(ext([...right, ...mirrorX(right).slice(1, -1)], TAB_IN, -3.4, 0.7), mats.blackAno));
    for (const s of [1, -1]) {
      g.add(mesh(new THREE.CylinderGeometry(POST_R, POST_R, POST_H, 28).translate(s * BOLT_X, FACE_Y - POST_H / 2, 0), mats.blackAno));
      // M6 bolts through the tab from outside, heads against its outer face
      g.add(mesh(toMinusZ(capScrew.clone()).translate(s * IS_X, IS_Y, TAB_OUT), mats.steel));
      const socket = mesh(new THREE.CircleGeometry(2.4, 6).rotateY(Math.PI), mats.blackAno);
      socket.position.set(s * IS_X, IS_Y, TAB_OUT - 4.3);
      g.add(socket);
    }
    rear.holder.add(U.tag(bake(g), 'brakeAdapter', 'IS to post mount adapter, 180 mm'));
  }

  setPads(front.pads, 0);
  setPads(rear.pads, 0);

  let settled = false;
  return {
    update(state) {
      setPads(front.pads, state.act.brakeFront);
      setPads(rear.pads, state.act.brakeRear);
      if (settled) return;
      settled = true;
      for (const d of decals) d.castShadow = false;
    },
  };
}

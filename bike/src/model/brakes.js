// TRP Slate Evo four-piston calipers with their mount hardware, and the rear
// IS-to-post adapter. Pads and pistons close on the rotor with the brake inputs.

const MM = 0.001;
const DEG = Math.PI / 180;

// Caliper drawing frame, in millimetres: origin at the body centre on the rotor
// plane, x along the rotor tangent, y radially outward, z across (+z towards
// the wheel centre plane, so the mounts are on -z).
const R0 = 79.3; // radius of the body centre the shared shape is drawn for
const HALF = 14.5; // rotor plane to the outer face of each body half
const WALL = 8.2; // rotor plane to the pad pocket wall
const SLOT = 1.6; // half width of the rotor slot through the end blocks
const BOLT_X = 37; // post mount bolts are 74 mm apart
const BOLT_Z = -8.6; // their axis sits outboard of the rotor plane
const FACE_Y = -5; // mount face under the ears
const EAR_TOP = 4;
const PIN_Y = 15.5;
const PISTON_X = 10.5;
const PISTON_Y = 0.5;
const FRICTION = 3.4;
const BACKING = 1.6;
const CLEAR = 0.0004; // pad to rotor gap per side with the lever released, metres

// Rear IS mount as the swingarm builds it: two holes 51 mm apart on a line
// 22 mm nearer the axle than the caliper centre, tab faces 10.9 and 16.9 mm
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
  const lobeR = 13.5;

  // Side outline of a body half: arched top, a lobe under each piston pair.
  const side = [[29, -3], [29, yTop(29) - 1.5]];
  for (let x = 27.5; x >= -27.5; x -= 2.5) side.push([x, yTop(x)]);
  side.push([-29, yTop(29) - 1.5], [-29, -3]);
  side.push(...arcPts(-PISTON_X, PISTON_Y, lobeR, 200, 321, 12));
  side.push(...arcPts(PISTON_X, PISTON_Y, lobeR, 219, 340, 12).slice(1));

  const endBlock = [[21.5, -7.33], [23.2, -4.1], [29, -3], [29, 11], [21.5, 11]];
  const bridge = [[15.5, 12.5], [21.5, 12.5], [21.5, 11], [29, 11], [29, yTop(29) - 1.5]];
  for (const x of [27.5, 25, 22.5, 20, 17.5, 15.5]) bridge.push([x, yTop(x)]);
  const earPlan = [[27, BOLT_Z - 5.9], ...arcPts(BOLT_X, BOLT_Z, 5.9, -90, 90, 10), [27, BOLT_Z + 5.9]];

  const boltHead = lathe([[3.1, 0], [3.1, 1.6], [2.6, 2.2], [1.5, 2.2], [1.5, 1], [0, 1]]);
  const capScrew = lathe([[6, 0], [6, 1], [4.9, 1], [4.9, 6.4], [4.3, 7], [2.5, 7], [2.5, 4.2], [0, 4.2]]);

  // Pads: steel backing plate with the pin tab, two friction blocks split by a wear groove.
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
    const tab = 3.6;
    const out = [];
    const n = 12;
    const ta = Math.asin(tab / ro);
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
      const a = -half + ((2 * half) * i) / (n * 2);
      out.push([ri * Math.sin(a), ri * Math.cos(a) - R0]);
    }
    const plate = ext(out, FRICTION, FRICTION + BACKING, 0, [U.circlePoints(0, PIN_Y, 1.9, 16)]);
    const pistons = [-1, 1].map((s) => new THREE.CylinderGeometry(7.6, 7.6, 4.2, 24).rotateX(Math.PI / 2).translate(s * PISTON_X, PISTON_Y, FRICTION + BACKING + 2.1).toNonIndexed());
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

  const mPad = new THREE.Matrix4();
  const halfT = WHEEL.rotorThickness / 2;
  const sets = [];

  // port: hose entry in the caliper frame (mm). high: +1 or -1, the end that sits higher on the bike.
  function caliper(port, high) {
    const [px, py, pz] = port;
    const g = new THREE.Group();
    const body = mats.blackAno;

    for (const s of [1, -1]) {
      const z0 = s > 0 ? WALL : -HALF;
      g.add(mesh(ext(side, z0, z0 + HALF - WALL, 1.2), body));
      const a = s > 0 ? SLOT : -WALL - 0.8;
      for (const o of [endBlock, mirrorX(endBlock)]) g.add(mesh(ext(o, a, a + WALL + 0.8 - SLOT, 0.3), body));
      // the halves meet on the rotor plane with a hairline split
      const b = s > 0 ? 0.15 : -WALL - 0.8;
      for (const o of [bridge, mirrorX(bridge)]) g.add(mesh(ext(o, b, b + WALL + 0.65), body));
    }

    // Post mount ears on the outboard half, with their bolts.
    for (const o of [earPlan, mirrorX(earPlan)]) g.add(mesh(ext(o, -EAR_TOP, -FACE_Y, 0.8).rotateX(Math.PI / 2), body));
    for (const s of [1, -1]) {
      g.add(mesh(capScrew.clone().translate(s * BOLT_X, EAR_TOP, BOLT_Z), mats.steel));
      g.add(U.tube([s * BOLT_X, -13, BOLT_Z], [s * BOLT_X, EAR_TOP, BOLT_Z], 3, 3, mats.steel, { radial: 12 }));
      const socket = mesh(new THREE.CircleGeometry(2.4, 6).rotateX(-Math.PI / 2), mats.blackMatte);
      socket.position.set(s * BOLT_X, EAR_TOP + 4.3, BOLT_Z);
      g.add(socket);
      // bolts clamping the two halves, heads on the wheel side
      g.add(mesh(toZ(boltHead.clone()).translate(s * 24.5, 11.5, HALF), mats.steel));
      const sock = mesh(new THREE.CircleGeometry(1.4, 6), mats.blackMatte);
      sock.position.set(s * 24.5, 11.5, HALF + 1.05);
      g.add(sock);
    }

    // Pad retaining pin across the window, head on the wheel side.
    g.add(U.tube([0, PIN_Y, -11], [0, PIN_Y, HALF + 0.3], 1.5, 1.5, mats.steel, { radial: 12 }));
    g.add(mesh(toZ(boltHead.clone()).translate(0, PIN_Y, HALF), mats.steel));
    const pinSock = mesh(new THREE.CircleGeometry(1.4, 6), mats.blackMatte);
    pinSock.position.set(0, PIN_Y, HALF + 1.05);
    g.add(pinSock);

    // Banjo on a boss above the outboard half; the hose enters the neck at the port.
    const ey = py - 4.5;
    const tower = [[px - 6.5, yTop(px) - 3], [px + 6.5, yTop(px) - 3], ...arcPts(px, ey, 6.5, 0, 180, 10)];
    g.add(mesh(ext(tower, pz + 3, pz + 6.5, 0.5), body));
    g.add(mesh(toZ(lathe([[3.1, -3], [5, -3], [5.5, -2.5], [5.5, 2.5], [5, 3], [3.1, 3]], 24)).translate(px, ey, pz), body));
    g.add(mesh(toMinusZ(new THREE.CylinderGeometry(4.9, 4.9, 0.8, 20).translate(0, 0.4, 0)).translate(px, ey, pz - 3), mats.steel));
    g.add(mesh(toMinusZ(hex(4.2, 3.2).translate(0, 2.4, 0)).translate(px, ey, pz - 3), mats.steel));
    g.add(U.tube([px, ey + 4.5, pz], [px, py + 3, pz], 3, 3, body, { radial: 14 }));
    g.add(U.tube([px, py + 2.5, pz], [px, py + 8, pz], 3.5, 3.5, mats.steel, { radial: 14 }));

    // Bleed nipple with its dust cap on the wheel-side half, at the high end.
    const nx = high * 22;
    const ny = yTop(22);
    g.add(mesh(hex(3.3, 2.6).translate(nx, ny + 1.1, 5), mats.steel));
    g.add(mesh(lathe([[2.5, 0], [2.5, 3.6], [1.8, 4.6], [0, 4.6]], 14).translate(nx, ny + 2.4, 5), mats.blackMatte));

    const merged = bake(g);

    // Logo on both outer faces; it reads left to right from either side.
    const logo = new THREE.PlaneGeometry(19, 7.1).translate(0, 3.2, HALF + 0.06);
    const back = logo.clone().rotateY(Math.PI);
    const logos = mesh(U.mergeGeometries([logo, back]).scale(MM, MM, MM), logoMat);
    logos.userData.noShadow = true;
    decals.push(logos);
    merged.add(logos);

    // Both pads share one instanced mesh per material; instance 1 is the outboard pad.
    const backing = new THREE.InstancedMesh(backingGeo, mats.steelBrushed, 2);
    const friction = new THREE.InstancedMesh(frictionGeo, mats.padCompound, 2);
    merged.add(backing, friction);
    const set = { backing, friction, last: -1 };
    sets.push(set);
    return { group: merged, set };
  }

  function setPads(set, act) {
    const a = act > 1 ? 1 : act > 0 ? act : 0;
    if (a === set.last) return;
    set.last = a;
    const z = halfT + CLEAR * (1 - a);
    mPad.makeTranslation(0, 0, z);
    set.backing.setMatrixAt(0, mPad);
    set.friction.setMatrixAt(0, mPad);
    mPad.makeRotationY(Math.PI).setPosition(0, 0, -z);
    set.backing.setMatrixAt(1, mPad);
    set.friction.setMatrixAt(1, mPad);
    set.backing.instanceMatrix.needsUpdate = true;
    set.friction.instanceMatrix.needsUpdate = true;
  }

  // Places a caliper frame on a body: centre c, wheel axle, rotor plane z.
  function mount(body, c, axle, rotorZ, portPoint) {
    const a = Math.atan2(c[1] - axle[1], c[0] - axle[0]);
    const holder = new THREE.Group();
    holder.position.set(c[0], c[1], rotorZ);
    holder.rotation.z = a - Math.PI / 2;
    body.add(holder);
    const dx = portPoint[0] - c[0];
    const dy = portPoint[1] - c[1];
    const port = [
      (dx * Math.sin(a) - dy * Math.cos(a)) / MM,
      (dx * Math.cos(a) + dy * Math.sin(a)) / MM,
      (portPoint[2] - rotorZ) / MM,
    ];
    // local +x points up the bike when the tangent has a positive y component
    return { holder, port, high: -Math.cos(a) >= 0 ? 1 : -1 };
  }

  // ------------------------------------------------------------------ front
  const front = mount(bodies.forkLower, PT.forkLower.caliper, PT.forkLower.axle, WHEEL.front.rotorZ, PT.forkLower.caliperPort);
  const fc = caliper(front.port, front.high);
  front.holder.add(U.tag(fc.group, 'brakes', 'Front caliper'));

  // ------------------------------------------------------------------- rear
  const rear = mount(bodies.swingarm, PT.swingarm.caliper, PT.swingarm.rearAxle, WHEEL.rear.rotorZ, PT.swingarm.caliperPort);
  const rc = caliper(rear.port, rear.high);
  rear.holder.add(U.tag(rc.group, 'brakes', 'Rear caliper'));

  // IS-to-post adapter: plate on the inboard face of the frame tab, a post at each end.
  {
    const g = new THREE.Group();
    const right = [
      [0, -27.5], [20, -29.3], ...arcPts(IS_X, IS_Y, 7.5, -90, -15, 8), [41.5, -17.5], [43.5, -15],
      [43.5, FACE_Y], [30.5, FACE_Y], [30.5, -12.5], [27.5, -15.5], [0, -15.5],
    ];
    const outline = [...right, ...mirrorX(right).slice(1, -1)];
    g.add(mesh(ext(outline, TAB_IN, -3.4, 0.7), mats.blackAno));
    const post = [[30.5, -15], [43.5, -15], [43.5, FACE_Y], [30.5, FACE_Y]];
    for (const o of [post, mirrorX(post)]) g.add(mesh(ext(o, BOLT_Z - 5.9, BOLT_Z + 5.9, 0.7), mats.blackAno));
    // M6 bolts through the tab from outside, heads against its outer face
    for (const s of [1, -1]) {
      g.add(mesh(toMinusZ(capScrew.clone()).translate(s * IS_X, IS_Y, TAB_OUT), mats.steel));
      const socket = mesh(new THREE.CircleGeometry(2.4, 6).rotateY(Math.PI), mats.blackMatte);
      socket.position.set(s * IS_X, IS_Y, TAB_OUT - 4.3);
      g.add(socket);
    }
    rear.holder.add(U.tag(bake(g), 'brakeAdapter', 'IS to post mount adapter, 180 mm'));
  }

  setPads(fc.set, 0);
  setPads(rc.set, 0);

  let settled = false;
  return {
    update(state) {
      setPads(fc.set, state.act.brakeFront);
      setPads(rc.set, state.act.brakeRear);
      if (settled) return;
      settled = true;
      for (const d of decals) d.castShadow = false;
    },
  };
}

// Force arrows, their DOM labels and the rider marker; arrows draw over the scene so the bike never hides a force.

import * as THREE from 'three';

const MAX_ARROWS = 64;
const MAX_LABELS = 12;
const LABEL_HALF = [35, 14]; // px, half the size of the widest label and a margin
const LABEL_REACH = 90; // px past the free area from which a label is still pulled back into view
// yellow, orange, red: one hue sweep, so the middle of the ramp does not turn grey
const LOW = new THREE.Color(0xffd21f);
const MID = new THREE.Color(0xff8a1f);
const HIGH = new THREE.Color(0xe8261c);
const Y = new THREE.Vector3(0, 1, 0);

// 0..1 measure of a force for line weight and colour; 600 N is the midpoint.
export const forceWeight = (newtons) => newtons / (newtons + 600);
// Drawn length in metres of a force that has no natural length of its own.
export const forceLength = (newtons) => 0.05 + 0.9 * (newtons / (newtons + 900));

export function forceColor(newtons, out) {
  const t = Math.min(1, newtons / 1200);
  return t < 0.4 ? out.copy(LOW).lerp(MID, t / 0.4) : out.copy(MID).lerp(HIGH, (t - 0.4) / 0.6);
}

// space: the transform from simulation space, where forces are given, to the scene; without one they are the same
export function createOverlays({ scene, camera, layer, rig, space = null }) {
  // everything drawn here is placed in simulation space and carried into the scene by one matrix
  const root = new THREE.Group();
  root.name = 'overlays';
  root.matrixAutoUpdate = false;
  if (space) root.matrix = space.matrix;
  scene.add(root);
  const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.94, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  const shaftGeo = new THREE.CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0);
  const headGeo = new THREE.ConeGeometry(1, 1, 16).translate(0, 0.5, 0);
  const shafts = new THREE.InstancedMesh(shaftGeo, mat, MAX_ARROWS);
  const heads = new THREE.InstancedMesh(headGeo, mat, MAX_ARROWS);
  const white = new THREE.Color(1, 1, 1);
  for (const m of [shafts, heads]) {
    m.name = 'force-arrows';
    m.frustumCulled = false;
    m.renderOrder = 20;
    m.count = 0;
    m.visible = false;
    m.setColorAt(0, white);
    root.add(m);
  }

  const a = new THREE.Vector3();
  const d = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const color = new THREE.Color();
  const ndc = new THREE.Vector3();
  const eye = new THREE.Vector3(); // the camera in simulation space
  const free = rig.insets;
  let count = 0;
  let labelCount = 0;
  let moved = false;

  const labels = [];
  for (let i = 0; i < MAX_LABELS; i++) {
    const el = document.createElement('div');
    el.className = 'force-label';
    el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;will-change:transform;display:none';
    layer.appendChild(el);
    labels.push({ el, text: '', shown: false, kind: '' });
  }

  function begin() {
    count = 0;
    labelCount = 0;
    eye.copy(camera.position);
    const turned = !!space && !space.identity;
    if (turned) space.toSim(eye);
    // the matrix is the space's own object: the world matrices under it are told when it moves, and once more when it is the identity again
    if (turned || moved) root.matrixWorldNeedsUpdate = true;
    moved = turned;
  }

  // Arrow from a to b; weight 0..1 sets a thickness that stays constant on screen, colorHex overrides the colour.
  function arrow(ax, ay, az, bx, by, bz, weight, newtons, colorHex) {
    if (count >= MAX_ARROWS) return;
    a.set(ax, ay, az);
    d.set(bx - ax, by - ay, bz - az);
    const len = d.length();
    if (!(len > 1e-5)) return;
    d.multiplyScalar(1 / len);
    const r = (2 + 3.5 * weight) * rig.worldPerPixel(a.distanceTo(eye));
    const headR = 2.5 * r;
    const headLen = Math.min(3.2 * headR, 0.6 * len);
    quat.setFromUnitVectors(Y, d);
    shafts.setMatrixAt(count, m4.compose(a, quat, scale.set(r, len - headLen, r)));
    tip.copy(a).addScaledVector(d, len - headLen);
    heads.setMatrixAt(count, m4.compose(tip, quat, scale.set(headR, headLen, headR)));
    if (colorHex === undefined) forceColor(newtons, color);
    else color.setHex(colorHex);
    shafts.setColorAt(count, color);
    heads.setColorAt(count, color);
    count++;
  }

  // Keep a label out from under the panels: that of a drag always, the others only when they are just past the edge.
  function inView(v, lo, hi, always) {
    if (hi <= lo) return v;
    if (v < lo) return always || lo - v < LABEL_REACH ? lo : v;
    if (v > hi) return always || v - hi < LABEL_REACH ? hi : v;
    return v;
  }

  // Text `gap` pixels from world point a on the side away from b, so it never sits on the arrow between them.
  function label(ax, ay, az, bx, by, bz, text, kind, gap) {
    if (labelCount >= MAX_LABELS) return;
    const lw = layer.clientWidth;
    const lh = layer.clientHeight;
    ndc.set(bx, by, bz);
    if (space) space.toWorld(ndc);
    ndc.project(camera);
    const qx = (ndc.x * 0.5 + 0.5) * lw;
    const qy = (-ndc.y * 0.5 + 0.5) * lh;
    ndc.set(ax, ay, az);
    if (space) space.toWorld(ndc);
    ndc.project(camera);
    if (ndc.z < -1 || ndc.z > 1) return;
    let px = (ndc.x * 0.5 + 0.5) * lw;
    let py = (-ndc.y * 0.5 + 0.5) * lh;
    const ux = px - qx;
    const uy = py - qy;
    const ul = Math.hypot(ux, uy);
    // with nothing to point away from, sit above
    px += ul > 2 ? (ux / ul) * gap : 0;
    py += ul > 2 ? (uy / ul) * gap : -gap;
    px = inView(px, free.left + LABEL_HALF[0], lw - free.right - LABEL_HALF[0], kind === 'drag');
    py = inView(py, free.top + LABEL_HALF[1], lh - free.bottom - LABEL_HALF[1], kind === 'drag');
    const l = labels[labelCount++];
    l.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
    if (l.text !== text) {
      l.text = text;
      l.el.textContent = text;
    }
    if (l.kind !== kind) {
      l.kind = kind;
      l.el.dataset.kind = kind;
    }
    if (!l.shown) {
      l.shown = true;
      l.el.style.display = '';
    }
  }

  function end() {
    for (const m of [shafts, heads]) {
      m.count = count;
      m.visible = count > 0;
      if (count > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
      }
    }
    for (let i = labelCount; i < MAX_LABELS; i++) {
      const l = labels[i];
      if (l.shown) {
        l.shown = false;
        l.el.style.display = 'none';
      }
    }
  }

  // ---- rider marker: where the rider's mass sits on the frame
  const rider = new THREE.Group();
  rider.name = 'rider-marker';
  rider.visible = false;
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false, fog: false }),
  );
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false, fog: false }),
  );
  shell.renderOrder = 10;
  core.renderOrder = 11;
  rider.add(shell, core);
  root.add(rider);

  function setRider(visible, p, mass) {
    rider.visible = visible;
    if (!visible) return;
    rider.position.set(p[0], p[1], p[2]);
    // radius grows with the cube root of the mass, 80 kg gives 80 mm
    rider.scale.setScalar(0.08 * Math.cbrt(mass / 80));
  }

  return { begin, arrow, label, end, setRider, get arrowCount() { return count; }, get labelCount() { return labelCount; } };
}

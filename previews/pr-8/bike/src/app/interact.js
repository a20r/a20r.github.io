// Pointer input: one dispatcher decides per press between grabbing the bike and moving the camera, so they never fight.

import * as THREE from 'three';
import { forceWeight, forceLength } from './overlays.js';

const TAP_PX = 6;
const TAP_MS = 300; // a press this long on a part starts to hold it
const HOLD_SLACK = 0.05; // share of the force cap that such a hold may reach and still end as a tap
const DOUBLE_MS = 350;
const HOVER_MS = 60; // least time between hover raycasts while the mouse moves
const HOVER_IDLE_MS = 250; // and while it rests, since the bike can move under it
const REACH = 0.25; // m of stretch at which the pull reaches the force cap
const REF_MASS = 5; // kg, the drag spring is critically damped for this much mass
const MAX_STRETCH = 1.2; // m
const FLASH_MS = 450;
const CRANK_INERTIA = 0.02; // kg m^2, the cranks with both pedals about their axle: all that a hand on them has to move
const CRANK_DAMPING = 1.5; // damping ratio of a drag on the cranks: above 1, so they do not swing back past a hand that stops
const PEDAL_DAMPING = 0.5; // the part of it that stays at the grabbed point of a pedal, to steady the pedal's own tipping
const PIN_DAMPING = 2; // damping ratio of a force left on the cranks, for their swing in that force
const CRANK_REACH = 0.03; // m, closer to the axle than this a pull has no way round to choose
const LEAD_MAX = (100 * Math.PI) / 180; // rad, the furthest round the axle that a pull on the cranks may run ahead of the grabbed point
const EDGE_ON = 0.35; // cosine of the angle between the view and the crank axle below which the cranks' plane is too edge-on to steer in
const TURN = 2 * Math.PI;
const ORIGIN = [0, 0, 0];
const ALONG_AXLE = [0, 0, 1]; // the crank turns about its own z

// A hand on the cranks or a pedal acts like a rider's foot: the frame takes the reaction, so the pull turns the cranks without towing the bike.
const reactedBy = (body) => (body === 'crank' || body === 'pedalR' || body === 'pedalL' ? 'frame' : 'world');

// space: the transform from simulation space to the scene the pointer works in; without one they are the same
export function createInteraction({ canvas, camera, sim, bike, rig, parts, settings, emit, onTap, onDoubleTap, space = null }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3();
  const grab = new THREE.Vector3();
  const target = new THREE.Vector3();
  const w = [0, 0, 0];
  const axle = [0, 0, 0]; // a point on the crank axle and the axle's direction, world
  const axis = [0, 0, 0];
  const pull = [0, 0, 0];
  const hits = [];
  const pointers = new Map(); // pointer id -> { x, y } in client pixels
  const pins = []; // { handle, part, label, body }
  const flashes = []; // impulses shown for a moment
  let gesture = null;
  let hover = null;
  let mouse = null; // last mouse position over the canvas while no button is down
  let hoverDue = false;
  let hoverAt = 0;
  let lastTap = null;
  let dragEmitAt = 0;

  function aim(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
    raycaster.setFromCamera(ndc, camera);
  }

  // The same ray in simulation space, where the forces act.
  function aimSim(x, y) {
    aim(x, y);
    if (!space) return;
    space.toSim(raycaster.ray.origin);
    space.dirToSim(raycaster.ray.direction);
  }

  function shown(o) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  // Nearest bike surface under a client position: { part, label, body, local, point (world) } or null.
  function pick(x, y) {
    aim(x, y);
    hits.length = 0;
    raycaster.intersectObject(bike.root, true, hits);
    for (const h of hits) {
      if (!shown(h.object)) continue;
      const id = parts.info(h.object);
      const body = id.body || parts.nearestBody(h.point);
      // under a scene's transform the drawn body places the point in its own frame; the simulation's pose knows nothing of the transform
      const local = space && !space.identity ? bike.bodies[body].worldToLocal(h.point.clone()).toArray() : sim.worldToLocal(body, [h.point.x, h.point.y, h.point.z]);
      return { part: id.part, label: id.label, body, local, point: h.point.clone() };
    }
    return null;
  }

  const describe = (hit) => (hit ? { part: hit.part, label: hit.label, body: hit.body } : null);

  function updateCursor() {
    canvas.style.cursor = gesture && gesture.spring ? 'grabbing' : hover ? 'pointer' : '';
  }

  function setHover(hit) {
    if (!hit && !hover) return;
    if (hit && hover && hit.part === hover.part && hit.label === hover.label && hit.body === hover.body) return;
    hover = describe(hit);
    parts.setHovered(hover ? hover.part : null);
    emit('hover', hover);
    updateCursor();
  }

  // ------------------------------------------------------------------ forces
  // Distance of a world point from the crank axle; leaves the axle in `axle` and `axis`.
  function crankRadius(p) {
    sim.pointWorld('crank', ORIGIN, axle);
    sim.pointWorld('crank', ALONG_AXLE, axis);
    for (let k = 0; k < 3; k++) axis[k] -= axle[k];
    const x = p[0] - axle[0], y = p[1] - axle[1], z = p[2] - axle[2];
    const along = x * axis[0] + y * axis[1] + z * axis[2];
    return Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
  }

  // What a hand `radius` out from the crank axle feels of the cranks, which are far lighter than the bike a pull from outside has to move.
  const crankMass = (radius) => Math.min(REF_MASS, CRANK_INERTIA / (radius * radius));

  function startDrag(g) {
    const force = settings.force;
    const stiffness = force / REACH;
    g.reacted = reactedBy(g.hit.body);
    g.lead = 0;
    // target minus grabbed point as last steered, for a force left under a scene's transform
    g.shown = space ? [0, 0, 0] : null;
    g.spring = sim.addSpring({
      body: g.hit.body,
      point: g.hit.local,
      stiffness,
      damping: 2 * Math.sqrt(stiffness * REF_MASS),
      maxForce: force,
      relativeTo: g.reacted,
      // a grabbed pedal tips about its own axle and would let the cranks coast past the hand: most of their damping acts at that axle
      steadyPoint: g.reacted === 'frame' && g.hit.body !== 'crank' ? [0, 0, g.hit.local[2]] : undefined,
    });
    parts.setHovered(g.hit.part);
    emit('drag', { active: true, newtons: 0, ...describe(g.hit) });
    updateCursor();
  }

  // Keep the pull on the cranks within LEAD_MAX of the grabbed point round the axle, so a hand that outruns them never pulls from their other side and drives the bike.
  function limitLead(g) {
    const gx = grab.x - axle[0], gy = grab.y - axle[1], gz = grab.z - axle[2];
    const tx = target.x - axle[0], ty = target.y - axle[1], tz = target.z - axle[2];
    const ga = gx * axis[0] + gy * axis[1] + gz * axis[2], ta = tx * axis[0] + ty * axis[1] + tz * axis[2];
    // both taken across the axle
    const px = gx - ga * axis[0], py = gy - ga * axis[1], pz = gz - ga * axis[2];
    const qx = tx - ta * axis[0], qy = ty - ta * axis[1], qz = tz - ta * axis[2];
    const dot = px * qx + py * qy + pz * qz;
    const cross = axis[0] * (py * qz - pz * qy) + axis[1] * (pz * qx - px * qz) + axis[2] * (px * qy - py * qx);
    if (dot * dot + cross * cross < 1e-16) return;
    const d = Math.atan2(cross, dot);
    // counted through whole turns from where it stood a frame ago: laps beyond half a turn are dropped, the direction is kept
    let lead = d + TURN * Math.round((g.lead - d) / TURN);
    lead = lead > Math.PI ? Math.PI : lead < -Math.PI ? -Math.PI : lead;
    g.lead = lead;
    const held = lead > LEAD_MAX ? LEAD_MAX : lead < -LEAD_MAX ? -LEAD_MAX : lead;
    if (held === lead) return;
    const c = Math.cos(held - d), s = Math.sin(held - d);
    const rx = axis[1] * qz - axis[2] * qy, ry = axis[2] * qx - axis[0] * qz, rz = axis[0] * qy - axis[1] * qx;
    target.set(axle[0] + ta * axis[0] + qx * c + rx * s, axle[1] + ta * axis[1] + qy * c + ry * s, axle[2] + ta * axis[2] + qz * c + rz * s);
  }

  // Move the spring target to where the pointer meets the camera-facing plane through the grabbed point (for the cranks, the plane they turn in).
  function steerDrag(g) {
    const p = pointers.get(g.id);
    if (!p) return;
    const s = g.spring;
    grab.fromArray(sim.pointWorld(g.hit.body, g.hit.local, w));
    camera.getWorldDirection(normal);
    if (space) space.dirToSim(normal);
    const radius = g.reacted === 'frame' ? crankRadius(w) : 0;
    // the cranks only move in their own plane: a pull out of it would stop going round the axle with the pointer, unless the view is nearly edge-on
    if (g.reacted === 'frame' && Math.abs(normal.x * axis[0] + normal.y * axis[1] + normal.z * axis[2]) > EDGE_ON) normal.set(axis[0], axis[1], axis[2]);
    plane.setFromNormalAndCoplanarPoint(normal, grab);
    aimSim(p.x, p.y);
    if (!raycaster.ray.intersectPlane(plane, target)) target.copy(grab);
    const stretch = target.distanceTo(grab);
    if (stretch > MAX_STRETCH) target.sub(grab).multiplyScalar(MAX_STRETCH / stretch).add(grab);
    if (g.shown) {
      g.shown[0] = target.x - grab.x;
      g.shown[1] = target.y - grab.y;
      g.shown[2] = target.z - grab.z;
    }
    let mass = REF_MASS, ratio = 1;
    if (g.reacted === 'frame') {
      mass = crankMass(radius);
      ratio = CRANK_DAMPING;
      if (radius > CRANK_REACH) limitLead(g);
      else g.lead = 0;
    }
    target.toArray(s.target);
    s.maxForce = settings.force;
    s.stiffness = settings.force / REACH;
    if (s.steadyPoint) {
      ratio = PEDAL_DAMPING;
      s.steadyDamping = 2 * (CRANK_DAMPING - PEDAL_DAMPING) * Math.sqrt(s.stiffness * crankMass(crankRadius(sim.pointWorld(g.hit.body, s.steadyPoint, w))));
    }
    s.damping = 2 * ratio * Math.sqrt(s.stiffness * mass);
  }

  const pinList = () => pins.map((p) => ({
    part: p.part, label: p.label, body: p.body,
    force: p.handle.force.slice(),
    newtons: Math.hypot(p.handle.force[0], p.handle.force[1], p.handle.force[2]),
  }));

  // The pull of a drag along its arrow, without its damper, into `pull`; returns its size.
  function pullOf(g, s) {
    sim.pointWorld(g.hit.body, g.hit.local, w);
    for (let k = 0; k < 3; k++) pull[k] = s.stiffness * (s.target[k] - w[k]);
    const n = Math.hypot(pull[0], pull[1], pull[2]);
    if (!(n > s.maxForce)) return n;
    for (let k = 0; k < 3; k++) pull[k] *= s.maxForce / n;
    return s.maxForce;
  }

  // The pull of a drag as the pointer last showed it, without its damper, into `pull`; returns its size.
  function shownPull(g, s) {
    for (let k = 0; k < 3; k++) pull[k] = s.stiffness * g.shown[k];
    const n = Math.hypot(pull[0], pull[1], pull[2]);
    if (!(n > s.maxForce)) return n;
    for (let k = 0; k < 3; k++) pull[k] *= s.maxForce / n;
    return s.maxForce;
  }

  function endDrag(g, keep) {
    const s = g.spring;
    g.spring = null;
    if (keep && settings.tool === 'pin') {
      let point = g.hit.local, force = s.force, newtons = s.magnitude, damping = 0;
      if (g.reacted !== 'frame' && space && !space.identity) {
        // a scene carries the bike along under the pointer: the damper of the drag acts against that travel, so the pull alone stays, where the pointer showed it
        newtons = shownPull(g, s);
        force = pull;
      }
      if (g.reacted === 'frame') {
        // the cranks are light and quick, so at the moment of letting go the damper of the drag can outweigh its pull: the pull alone stays
        newtons = pullOf(g, s);
        force = pull;
        // left on the edge of a pedal the force would be steered off its line while the pedal tips over: it goes through the pedal's axle, as a foot's does
        if (s.steadyPoint) point = s.steadyPoint;
        // a constant force would whirl the undamped cranks and drive the bike on every forward swing: the hand that leaves it also steadies them
        const radius = Math.max(crankRadius(sim.pointWorld(g.hit.body, point, w)), CRANK_REACH);
        damping = 2 * PIN_DAMPING * Math.sqrt((newtons * crankMass(radius)) / radius);
      }
      if (newtons > 1) {
        const handle = sim.addForce({ body: g.hit.body, point, force, relativeTo: g.reacted, damping });
        pins.push({ handle, ...describe(g.hit) });
        emit('pins', pinList());
      }
    }
    sim.removeForce(s);
    parts.setHovered(hover ? hover.part : null);
    emit('drag', { active: false, newtons: 0, ...describe(g.hit) });
  }

  function clearPins() {
    if (!pins.length) return;
    for (const p of pins) sim.removeForce(p.handle);
    pins.length = 0;
    emit('pins', []);
  }

  function removePin(index) {
    const p = pins[index];
    if (!p) return;
    sim.removeForce(p.handle);
    pins.splice(index, 1);
    emit('pins', pinList());
  }

  function strike(hit, x, y) {
    aimSim(x, y);
    const d = raycaster.ray.direction;
    const j = settings.impulse;
    sim.applyImpulse(hit.body, hit.local, [d.x * j, d.y * j, d.z * j], { relativeTo: reactedBy(hit.body) });
    flashes.push({ body: hit.body, local: hit.local, dir: [d.x, d.y, d.z], j, until: performance.now() + FLASH_MS });
    emit('impulse', { newtonSeconds: j, ...describe(hit) });
  }

  function tap(hit, x, y, now) {
    if (hit && settings.tool === 'impulse') {
      strike(hit, x, y);
      return;
    }
    const part = hit ? hit.part : null;
    const twice = lastTap && now - lastTap.time < DOUBLE_MS && lastTap.part === part && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
    lastTap = twice ? null : { time: now, part, x, y };
    if (twice) onDoubleTap(describe(hit));
    else onTap(describe(hit));
  }

  // Drop the gesture in progress without a tap, a pin or a selection change.
  function cancel() {
    const g = gesture;
    gesture = null;
    if (g && g.spring) endDrag(g, false);
    updateCursor();
  }

  // The simulation dropped all user forces (reset): forget the handles.
  function forget() {
    cancel();
    if (pins.length) {
      pins.length = 0;
      emit('pins', []);
    }
    flashes.length = 0;
  }

  // ---------------------------------------------------------------- pointers
  function pinch() {
    const ids = [...pointers.keys()].slice(0, 2);
    const a = pointers.get(ids[0]);
    const b = pointers.get(ids[1]);
    return { kind: 'pinch', ids, dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone; the press is still handled
    }
    // a press on the scene takes keyboard focus away from any form control
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.blur) focused.blur();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      cancel();
      gesture = pinch();
      return;
    }
    if (pointers.size > 2) return;
    const mouse = e.pointerType === 'mouse';
    const base = { id: e.pointerId, x0: e.clientX, y0: e.clientY, seen: performance.now(), far: false, peak: 0, hit: null, spring: null, touch: e.pointerType === 'touch' };
    if (mouse && (e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey)) {
      gesture = { ...base, kind: 'pan', far: true };
      return;
    }
    const hit = pick(e.clientX, e.clientY);
    const look = settings.tool === 'orbit' || (mouse && (e.button === 1 || e.altKey));
    gesture = { ...base, kind: hit && !look ? 'grab' : 'orbit', hit };
  }

  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') {
        mouse = { x: e.clientX, y: e.clientY };
        hoverDue = true;
      }
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      const a = pointers.get(g.ids[0]);
      const b = pointers.get(g.ids[1]);
      if (!a || !b) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      if (dist > 1 && g.dist > 1) rig.dolly(g.dist / dist);
      rig.pan(cx - g.cx, cy - g.cy);
      g.dist = dist;
      g.cx = cx;
      g.cy = cy;
      return;
    }
    if (e.pointerId !== g.id) return;
    if (!g.far && Math.hypot(p.x - g.x0, p.y - g.y0) > TAP_PX) g.far = true;
    if (!g.far) return;
    if (g.kind === 'orbit') rig.orbit(dx, dy);
    else if (g.kind === 'pan') rig.pan(dx, dy);
    else if (!g.spring) startDrag(g);
  }

  function onUp(e) {
    if (!pointers.delete(e.pointerId)) return;
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (!g.ids.includes(e.pointerId)) return;
      // the finger that stays down carries on as an orbit
      const rest = g.ids.find((id) => pointers.has(id));
      const p = rest === undefined ? null : pointers.get(rest);
      gesture = p ? { kind: 'orbit', id: rest, x0: p.x, y0: p.y, far: true, peak: 0, hit: null, spring: null, touch: true } : null;
      return;
    }
    if (e.pointerId !== g.id) return;
    gesture = null;
    const completed = e.type === 'pointerup';
    // a press that stayed in place is a tap however long it lasted, unless it held the part against a load meanwhile
    const tapped = completed && !g.far && g.kind !== 'pan' && !(g.peak > HOLD_SLACK * settings.force);
    if (g.spring) endDrag(g, completed && !tapped);
    if (tapped) tap(g.hit, e.clientX, e.clientY, e.timeStamp);
    if (e.pointerType === 'mouse') {
      mouse = { x: e.clientX, y: e.clientY };
      hoverDue = true;
    } else {
      setHover(null);
    }
    updateCursor();
  }

  function onLeave(e) {
    if (pointers.has(e.pointerId)) return;
    mouse = null;
    setHover(null);
  }

  function onWheel(e) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // a trackpad pinch arrives as ctrl + wheel with small deltas
    rig.dolly(Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0012)));
  }

  function onBlur() {
    pointers.clear();
    cancel();
    mouse = null;
    setHover(null);
  }

  const stop = (e) => e.preventDefault();
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('lostpointercapture', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', stop);
  canvas.addEventListener('gesturestart', stop);
  window.addEventListener('blur', onBlur);

  // Once per frame, before the simulation steps.
  function update(now) {
    const g = gesture;
    if (g && g.kind === 'grab') {
      // press and hold grabs without moving; timed from when the press was handled, since after a slow frame its release may still be queued
      if (!g.spring && now - g.seen >= TAP_MS) startDrag(g);
      if (g.spring) {
        steerDrag(g);
        if (g.spring.magnitude > g.peak) g.peak = g.spring.magnitude;
      }
    }
    if (mouse && !gesture && now - hoverAt >= (hoverDue ? HOVER_MS : HOVER_IDLE_MS)) {
      hoverAt = now;
      hoverDue = false;
      setHover(pick(mouse.x, mouse.y));
    }
  }

  // Once per frame, after the bike and the camera are posed.
  function draw(overlays, now) {
    const g = gesture;
    if (g && g.spring) {
      const s = g.spring;
      const n = s.magnitude;
      sim.pointWorld(g.hit.body, g.hit.local, w);
      overlays.arrow(w[0], w[1], w[2], s.target[0], s.target[1], s.target[2], forceWeight(n), n);
      // at the grabbed end, where a finger on the target does not cover it
      overlays.label(w[0], w[1], w[2], s.target[0], s.target[1], s.target[2], `${Math.round(n)} N`, 'drag', g.touch ? 44 : 26);
      if (now - dragEmitAt > 80) {
        dragEmitAt = now;
        emit('drag', { active: true, newtons: n, ...describe(g.hit) });
      }
    }
    for (const p of pins) {
      const f = p.handle.force;
      const n = Math.hypot(f[0], f[1], f[2]);
      if (!(n > 0)) continue;
      const k = forceLength(n) / n;
      sim.pointWorld(p.body, p.handle.point, w);
      const bx = w[0] + f[0] * k;
      const by = w[1] + f[1] * k;
      const bz = w[2] + f[2] * k;
      overlays.arrow(w[0], w[1], w[2], bx, by, bz, forceWeight(n), n);
      overlays.label(bx, by, bz, w[0], w[1], w[2], `${Math.round(n)} N`, 'pin', 18);
    }
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      if (now > f.until) {
        flashes.splice(i, 1);
        continue;
      }
      // drawn as an arrow arriving at the struck point
      const len = 0.12 + 0.3 * (f.j / (f.j + 60));
      sim.pointWorld(f.body, f.local, w);
      const ax = w[0] - f.dir[0] * len;
      const ay = w[1] - f.dir[1] * len;
      const az = w[2] - f.dir[2] * len;
      overlays.arrow(ax, ay, az, w[0], w[1], w[2], 0.6, 0, 0xe8261c);
      overlays.label(ax, ay, az, w[0], w[1], w[2], `${Math.round(f.j)} N s`, 'impulse', 18);
    }
  }

  return {
    update, draw, pick, cancel, forget, clearPins, removePin, pinList,
    get dragging() { return !!(gesture && gesture.spring); },
    // true while the user's hand is on the bike: a drag in progress or a force left on it
    get holding() { return !!(gesture && gesture.spring) || pins.length > 0; },
    get pinCount() { return pins.length; },
    get hover() { return hover; },
  };
}

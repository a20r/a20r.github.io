// Owner: W10. The stats record of the trail, and the debug overlay: what the physics rides, drawn over the picture, and what a frame costs.

import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineLoop, LineSegments, Points, PointsMaterial, Vector4 } from 'three';
import { eachCollider } from './scatter.js';
import { BUDGETS } from './tiers.js';

const LIFT = 0.06; // m above the ground line, so the tread does not hide the line
const LINE_COLOR = 0xff2d95;
const STATION_COLOR = 0x1c7ed6;
const COLLIDER_COLOR = 0xffd43b;
const REF_COLOR = 0x40c057;
const COUPLE_COLOR = 0xff922b;
const REACH = 12; // m around the bike in which colliders are drawn
const REFILL = 4; // m the bike moves before the colliders are drawn again
const MOST = 160; // colliders drawn at once
const SIDES = 12; // segments of a collider ring
const RING_LIFT = 0.15; // m above the ground
const REF_RADIUS = 0.6; // m, the ring at the camera's ground reference
const REF_SIDES = 24;
const COUPLE_FULL = 250; // N m that draw the two arrows at full length
const COUPLE_LENGTH = 0.6; // m
const COUPLE_ARM = 0.5; // m from the middle of the bike to each arrow
const COUPLE_HEIGHT = 0.9; // m above the grade line
const PANEL_MS = 250; // ms between two fillings of the panel
const MEASURE_MS = 3000; // ms between two counts layer by layer while the overlay shows
const CORNER = 8; // px of the canvas corner the counting draws into
const MPH = 2.23694; // mph per m/s
const PANEL = 'position:absolute;left:8px;top:88px;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,0.6);border-radius:4px;pointer-events:none;white-space:pre';

const thousands = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const cost = (n) => `${n.calls} / ${thousands(n.triangles)}`;

// What app.trail.stats holds; the scene updates it every frame.
export function createStats() {
  return {
    tier: 'desktop', rung: 0,
    calls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0,
    programs: 0, geometries: 0, textures: 0, treesDrawn: 0,
    refillMs: 0, sceneMs: 0, stepMs: 0,
    // beyond the plan: the number the plan gives the rung, the last rung still under 30 frames a second, what each layer says it draws, and the last count layer by layer
    planRung: 0, tooSlow: false, layers: {}, measured: null,
  };
}

// trail: { course, session, rider, cameras, stats }, as on app.trail; stage, bike and app are the page's and may be missing, as in node.
// Nothing is built until show(true): the group stays empty and no element is made.
export function createDebug({ trail, scenery, stage = null, bike = null, app = null }) {
  const { course } = trail;
  const group = new Group();
  group.name = 'trail-debug';
  group.visible = false;
  const spot = [0, 0, 0];
  const viewport = new Vector4();
  const scissor = new Vector4();
  const made = []; // geometries and materials to dispose
  let rings = null; // the colliders near the bike
  let filledAt = NaN; // sRef the rings were last drawn for
  let ref = null;
  let couple = null;
  let panel = null;
  let written = 0;
  let counted = 0;

  const lines = (Type, positions, color) => {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
    const material = new LineBasicMaterial({ color, fog: false, toneMapped: false });
    made.push(geometry, material);
    const object = new Type(geometry, material);
    // moved or refilled every frame: its bounds are never current
    object.frustumCulled = false;
    group.add(object);
    return object;
  };

  function build() {
    // the polyline the wheels roll on: s and height in pairs
    const points = course.profilePoints();
    const line = new Float32Array((points.length / 2) * 3);
    for (let i = 0, o = 0; i < points.length; i += 2, o += 3) {
      course.toWorld(points[i], 0, spot);
      line[o] = spot[0];
      line[o + 1] = points[i + 1] + LIFT;
      line[o + 2] = spot[2];
    }
    lines(Line, line, LINE_COLOR);
    const marks = [];
    for (const s of course.stations) {
      course.toWorld(s, 0, spot);
      marks.push(spot[0], course.macro(s) + LIFT, spot[2]);
    }
    const markGeometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(marks, 3));
    const markMaterial = new PointsMaterial({ color: STATION_COLOR, size: 9, sizeAttenuation: false, fog: false, toneMapped: false });
    made.push(markGeometry, markMaterial);
    group.add(new Points(markGeometry, markMaterial));
    rings = lines(LineSegments, new Float32Array(MOST * SIDES * 6), COLLIDER_COLOR);
    rings.geometry.setDrawRange(0, 0);
    const circle = [];
    for (let i = 0; i < REF_SIDES; i++) circle.push(REF_RADIUS * Math.cos((i / REF_SIDES) * 2 * Math.PI), 0, REF_RADIUS * Math.sin((i / REF_SIDES) * 2 * Math.PI));
    ref = lines(LineLoop, circle, REF_COLOR);
    couple = lines(LineSegments, new Float32Array(36), COUPLE_COLOR);
  }

  // The trunks and boulders the camera is pushed out of, as rings on the ground around the bike.
  function fillRings(pose) {
    const scatter = scenery.env && scenery.env.scatter;
    if (!scatter) return;
    course.toWorld(pose.sRef, 0, spot);
    const at = rings.geometry.attributes.position.array;
    let n = 0;
    eachCollider(scatter, spot[0], spot[2], REACH, (X, Z, r) => {
      if (n >= MOST) return;
      const y = course.groundY(X, Z) + RING_LIFT;
      for (let i = 0; i < SIDES; i++) {
        const a = (i / SIDES) * 2 * Math.PI;
        const b = ((i + 1) / SIDES) * 2 * Math.PI;
        at.set([X + r * Math.cos(a), y, Z + r * Math.sin(a), X + r * Math.cos(b), y, Z + r * Math.sin(b)], (n * SIDES + i) * 6);
      }
      n++;
    });
    rings.geometry.setDrawRange(0, n * SIDES * 2);
    rings.geometry.attributes.position.needsUpdate = true;
    filledAt = pose.sRef;
  }

  // The rider's couple as its two forces: one arrow up and one down, fore and aft of the middle of the bike.
  function fillCouple(pose) {
    const moment = trail.rider ? trail.rider.state.moment : 0;
    const at = couple.geometry.attributes.position.array;
    course.toWorld(pose.sRef, 0, spot);
    const y = course.gradeLine(pose.sRef) + COUPLE_HEIGHT;
    const fx = Math.cos(pose.heading);
    const fz = -Math.sin(pose.heading);
    const reach = (Math.max(-1, Math.min(1, moment / COUPLE_FULL))) * COUPLE_LENGTH;
    let o = 0;
    for (const side of [1, -1]) {
      const x = spot[0] + side * COUPLE_ARM * fx;
      const z = spot[2] + side * COUPLE_ARM * fz;
      const tip = y + side * reach;
      const barb = tip - Math.sign(side * reach) * 0.08;
      for (const [x0, y0, z0, x1, y1, z1] of [[x, y, z, x, tip, z], [x, tip, z, x + 0.05 * fx, barb, z + 0.05 * fz], [x, tip, z, x - 0.05 * fx, barb, z - 0.05 * fz]]) {
        at[o++] = x0; at[o++] = y0; at[o++] = z0;
        at[o++] = x1; at[o++] = y1; at[o++] = z1;
      }
    }
    couple.geometry.attributes.position.needsUpdate = true;
  }

  // Draws each part of the picture alone into a corner of the canvas and reads what it cost in the main pass.
  // The whole frame and its shadow pass are the last frame's, as the scene keeps them in the stats.
  function measure() {
    const renderer = stage && stage.renderer;
    if (!renderer) return null;
    const { scene, camera } = stage;
    const info = renderer.info.render;
    const stats = trail.stats || {};
    const total = { calls: info.calls, triangles: info.triangles };
    const shadow = { calls: stats.shadowCalls || 0, triangles: stats.shadowTriangles || 0 };
    const units = new Map();
    const all = [];
    const unit = (name, object) => {
      if (!units.has(name)) units.set(name, []);
      units.get(name).push(object);
      all.push(object);
    };
    if (bike) unit('bike', bike.root);
    for (const part of scenery.parts ? scenery.parts() : []) unit(part.name, part.group);
    for (const child of scene.children) {
      // the lights stay on: without them every material would compile again
      if (!child.isLight && child !== scenery.group && !all.includes(child)) unit('other', child);
    }
    const shown = all.map((object) => object.visible);
    const map = renderer.shadowMap;
    const kept = { auto: map.autoUpdate, needs: map.needsUpdate, test: renderer.getScissorTest(), points: info.points, lines: info.lines };
    renderer.getViewport(viewport);
    renderer.getScissor(scissor);
    const layers = {};
    try {
      // the shadow map keeps the picture it has
      map.autoUpdate = false;
      map.needsUpdate = false;
      renderer.setViewport(0, 0, CORNER, CORNER);
      renderer.setScissor(0, 0, CORNER, CORNER);
      renderer.setScissorTest(true);
      for (const [name, objects] of units) {
        for (const object of all) object.visible = false;
        let any = false;
        for (const object of objects) {
          object.visible = shown[all.indexOf(object)];
          any = any || object.visible;
        }
        layers[name] = { calls: 0, triangles: 0 };
        if (!any) continue;
        renderer.render(scene, camera);
        layers[name].calls = info.calls;
        layers[name].triangles = info.triangles;
      }
    } finally {
      all.forEach((object, i) => { object.visible = shown[i]; });
      map.autoUpdate = kept.auto;
      map.needsUpdate = kept.needs;
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(kept.test);
      Object.assign(info, total, { points: kept.points, lines: kept.lines });
    }
    const result = { total, shadow, main: { calls: total.calls - shadow.calls, triangles: total.triangles - shadow.triangles }, layers };
    if (trail.stats) trail.stats.measured = result;
    return result;
  }

  function text(pose) {
    const s = trail.stats || createStats();
    const { session, rider, cameras } = trail;
    const frame = app && app.stats ? app.stats : null;
    const budget = BUDGETS[s.tier];
    const state = scenery.layers || {};
    const out = [`tier ${s.tier}  rung ${s.rung}${s.planRung ? ` (step ${s.planRung} of the plan)` : ''}${s.tooSlow ? '  under 30 frames a second on the last rung' : ''}  calls / triangles below`];
    if (frame) out.push(`frame ${frame.frameMs.toFixed(1)} ms  step ${s.stepMs.toFixed(2)} ms  scenery ${s.sceneMs.toFixed(2)} ms, worst ${s.refillMs.toFixed(1)} ms`);
    out.push(`drawn ${cost(s)}${budget ? `  budget ${budget[0]} / ${thousands(budget[1])}${s.calls > budget[0] || s.triangles > budget[1] ? '  OVER' : ''}` : ''}`);
    out.push(`  shadow pass ${cost({ calls: s.shadowCalls, triangles: s.shadowTriangles })}`);
    const m = s.measured;
    if (m) for (const name of Object.keys(m.layers)) out.push(`  ${name}${state[name] ? ` (${state[name]})` : ''} ${cost(m.layers[name])}`);
    else for (const name of Object.keys(s.layers)) out.push(`  ${name}${state[name] ? ` (${state[name]})` : ''} says ${cost(s.layers[name])}`);
    out.push(`programs ${s.programs}  textures ${s.textures}  geometries ${s.geometries}  trees ${s.treesDrawn}`);
    if (session) out.push(`${session.phase}  ${pose.sRef.toFixed(1)} m  station ${session.station}  ${(pose.speed * MPH).toFixed(1)} mph  ${session.clock.toFixed(1)} s`);
    if (rider) out.push(`rider ${rider.auto ? 'auto' : 'off'}  target ${(rider.state.target * MPH).toFixed(1)} mph  limit ${(rider.state.limit * MPH).toFixed(1)} mph  brake ${rider.state.torque.toFixed(0)} N m  pedal ${rider.state.pedal.toFixed(0)} N m`);
    if (rider) out.push(`couple ${rider.state.moment.toFixed(0)} N m${rider.assist ? '' : '  assist off'}`);
    out.push(`camera ${cameras ? cameras.name : ''}  ground reference ${course.gradeLine(pose.sRef).toFixed(2)} m`);
    return out.join('\n');
  }

  return {
    group,
    // Shows or hides the overlay; parent: the element the panel goes into.
    show(on, parent = null) {
      group.visible = !!on;
      if (on && !rings) build();
      if (typeof document === 'undefined') return;
      if (on && !panel) {
        panel = document.createElement('pre');
        panel.style.cssText = PANEL;
      }
      if (!panel) return;
      if (on) (parent || document.body).appendChild(panel);
      else panel.remove();
    },
    measure,
    update(pose) {
      if (!group.visible || !rings || !pose) return;
      if (!(Math.abs(pose.sRef - filledAt) < REFILL)) fillRings(pose);
      course.toWorld(pose.sRef, 0, spot);
      ref.position.set(spot[0], course.gradeLine(pose.sRef), spot[2]);
      fillCouple(pose);
      const now = performance.now();
      if (now - counted > MEASURE_MS) {
        counted = now;
        measure();
      }
      if (panel && now - written > PANEL_MS) {
        written = now;
        panel.textContent = text(pose);
      }
    },
    dispose() {
      for (const thing of made) thing.dispose();
      made.length = 0;
      group.clear();
      rings = null;
      if (panel) panel.remove();
      panel = null;
    },
  };
}

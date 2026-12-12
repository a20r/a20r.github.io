// Owner: W3 until W10 takes it over. The stats record of the trail, and the debug overlay: the centre line and the respawn stations.

import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Points, PointsMaterial } from 'three';

const LIFT = 0.06; // m above the ground line, so the tread does not hide the line
const SPACING = 0.5; // m between the points of the centre line
const LINE_COLOR = 0xd6336c;
const STATION_COLOR = 0x1c7ed6;

// What app.trail.stats holds; the scene updates it every frame.
export function createStats() {
  return {
    tier: 'desktop', rung: 0,
    calls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0,
    programs: 0, geometries: 0, textures: 0, treesDrawn: 0,
    refillMs: 0, sceneMs: 0, stepMs: 0,
  };
}

// trail: { course, session, rider, cameras, stats }, as on app.trail. The group is hidden until the scene shows it.
export function createDebug({ trail, scenery }) {
  const { course } = trail;
  const group = new Group();
  group.name = 'trail-debug';
  group.visible = false;
  const spot = [0, 0, 0];
  const at = (s, out) => {
    course.toWorld(s, 0, spot);
    out.push(spot[0], course.macro(s) + LIFT, spot[2]);
  };
  const line = [];
  for (let s = course.sMin; s <= course.sMax; s += SPACING) at(s, line);
  const marks = [];
  for (const s of course.stations) at(s, marks);
  const lineGeometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(line, 3));
  const markGeometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(marks, 3));
  const lineMaterial = new LineBasicMaterial({ color: LINE_COLOR, fog: false });
  const markMaterial = new PointsMaterial({ color: STATION_COLOR, size: 9, sizeAttenuation: false, fog: false });
  group.add(new Line(lineGeometry, lineMaterial), new Points(markGeometry, markMaterial));
  return {
    group,
    update(pose) {},
    dispose() {
      lineGeometry.dispose();
      markGeometry.dispose();
      lineMaterial.dispose();
      markMaterial.dispose();
    },
  };
}

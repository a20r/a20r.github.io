// Data panel: suspension travel, speed, loads and the live geometry beside the builder's CAD sheet.

import { fk, restBase, designQ, measureGeometry, shockState } from '../../kinematics.js';
import { h, icon, setText, setVar, fixed, clamp } from './dom.js';

const DEG = Math.PI / 180;

// Sheet values for the geometry table. The sheet prints no BB height, wheelbase or trail; those follow from
// its other dimensions and the 29 inch wheels it draws.
function sheetGeometry({ CAD, WHEEL, FORK }) {
  const run = (len) => Math.sqrt(len * len - CAD.bbDrop * CAD.bbDrop);
  return {
    headAngle: CAD.headAngle,
    seatAngle: CAD.seatAngle,
    reach: CAD.reach,
    stack: CAD.stackAboveAxles + CAD.bbDrop,
    bbHeight: WHEEL.front.tyreRadius - CAD.bbDrop,
    wheelbase: run(CAD.chainstay) + run(CAD.frontCentre),
    trail: (WHEEL.front.tyreRadius * Math.cos(CAD.headAngle) - FORK.offset) / Math.sin(CAD.headAngle),
  };
}

const ROWS = [
  { key: 'headAngle', label: 'Head angle', angle: true },
  { key: 'seatAngle', label: 'Seat angle', angle: true },
  { key: 'reach', label: 'Reach' },
  { key: 'stack', label: 'Stack' },
  { key: 'bbHeight', label: 'BB height', derived: true },
  { key: 'wheelbase', label: 'Wheelbase', derived: true },
  { key: 'trail', label: 'Trail', derived: true },
];

const signed = (text) => (text.startsWith('-') ? `−${text.slice(1)}` : /^0(\.0+)?$/.test(text) ? text : `+${text}`);

// Angles and lengths as the tables print them, so a difference is taken between the numbers that are on screen.
const shownDeg = (rad) => +fixed(rad / DEG, 1);
const shownMm = (m) => +fixed(m * 1000);
const degrees = (deg) => `${signed(fixed(deg, 1))}°`;

// Head angle of this bike stood on level ground with the bars straight, for a shock and fork position.
function headAngleAt(swingarm, forkLower) {
  const q = { swingarm, forkLower, steer: 0 };
  return measureGeometry(fk(q, restBase(q))).headAngle;
}

function meter(label) {
  const value = h('span', { class: 'num' });
  const share = h('span', { class: 'num dim' });
  const fill = h('div', { class: 'meter-fill' });
  const el = h('div', { class: 'meter' },
    h('div', { class: 'meter-head' }, h('span', null, label), value, share),
    h('div', { class: 'meter-track' }, fill));
  return {
    el,
    set(metres, full) {
      const f = clamp(metres / full, 0, 1);
      setText(value, `${fixed(metres * 1000)} mm`);
      setText(share, `${fixed(f * 100)}%`);
      setVar(fill, '--f', f.toFixed(3));
    },
  };
}

function figure(list, label) {
  const value = h('span', { class: 'num' });
  const extra = h('span', { class: 'num dim' });
  list.append(h('div', null, h('dt', null, label), h('dd', null, value, extra)));
  return { value, extra };
}

export function createDataPane({ app }) {
  const { FORK, SHOCK } = app.spec;
  const sheet = sheetGeometry(app.spec);

  const fork = meter('Fork travel');
  const shock = meter('Shock stroke');

  const stats = h('dl', { class: 'stats' });
  const rear = figure(stats, 'Rear wheel travel');
  const speed = figure(stats, 'Speed');
  const cadence = figure(stats, 'Cadence');
  const chain = figure(stats, 'Chain tension');
  const where = figure(stats, 'Position');
  const terrain = figure(stats, 'Track');

  const loadFill = h('div', { class: 'meter-fill' });
  const loadFront = h('span', { class: 'num' });
  const loadRear = h('span', { class: 'num' });
  const load = h('div', { class: 'meter is-split' },
    h('div', { class: 'meter-head' }, h('span', null, 'Wheel load, front and rear')),
    h('div', { class: 'meter-track' }, loadFill),
    h('div', { class: 'split-legend' }, loadFront, loadRear));

  const cells = ROWS.map((r) => {
    const now = h('td', { class: 'num' });
    const diff = h('td', { class: 'num geo-diff' });
    const cad = r.angle ? shownDeg(sheet[r.key]) : shownMm(sheet[r.key]);
    const tr = h('tr', null,
      h('th', { scope: 'row' }, r.label),
      now,
      h('td', { class: `num${r.derived ? ' is-derived' : ''}` }, r.angle ? `${fixed(cad, 1)}°` : fixed(cad)),
      diff);
    return { ...r, now, diff, tr, cad };
  });
  const table = h('table', { class: 'geo' },
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, 'Geometry'), h('th', { scope: 'col' }, 'Now'), h('th', { scope: 'col' }, 'Sheet, 29/29'), h('th', { scope: 'col' }, 'Diff'))),
    h('tbody', null, cells.map((c) => c.tr)));

  // Where the head angle difference comes from, so it does not read as an error: the sheet draws two 29 inch
  // wheels with the fork at sag and the shock topped out. The wheel share is fixed, the other two follow the suspension.
  const design = designQ();
  const sheetStroke = fixed(shockState(design.swingarm).stroke * 1000);
  const sheetTravel = fixed(design.forkLower * 1000);
  const mullet = headAngleAt(design.swingarm, design.forkLower);
  const wheelShare = shownDeg(mullet - sheet.headAngle);
  const whyTotal = h('th', { scope: 'col', class: 'num' });
  const whyShock = { label: h('th', { scope: 'row' }), value: h('td', { class: 'num' }) };
  const whyFork = { label: h('th', { scope: 'row' }), value: h('td', { class: 'num' }) };
  const why = h('table', { class: 'geo geo-why' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Head angle against the sheet'), whyTotal)),
    h('tbody', null,
      h('tr', null, h('th', { scope: 'row' }, 'Rear wheel, 27.5 in place of 29'), h('td', { class: 'num' }, degrees(wheelShare))),
      h('tr', null, whyShock.label, whyShock.value),
      h('tr', null, whyFork.label, whyFork.value)));

  const body = h('div', { class: 'pane-body', id: 'pane-data' },
    h('section', { class: 'group' }, h('div', { class: 'stack' }, fork.el, shock.el)),
    h('section', { class: 'group' }, h('div', { class: 'stack' }, stats, load)),
    h('section', { class: 'group' },
      table,
      why,
      h('p', { class: 'fine' }, "Angles in degrees, lengths in mm. Now is this bike as it sits on its suspension, set on level ground with the bars straight. Sheet is the builder's drawing: two 29 inch wheels, the fork at sag and the shock topped out. Italic values are not printed on it and follow from its other dimensions.")));

  const toggle = h('button', { type: 'button', class: 'pane-toggle', 'aria-expanded': 'true', 'aria-controls': 'pane-data' },
    h('span', { class: 'pane-title' }, 'Data'), icon('chevron', 16));
  const el = h('section', { class: 'pane', dataset: { pane: 'data' } }, h('h2', { class: 'pane-head' }, toggle), body);

  function sync(tick) {
    if (!tick) return;
    const t = tick.telemetry;
    fork.set(t.forkTravel, FORK.travel);
    shock.set(t.shockStroke, SHOCK.stroke);
    setText(rear.value, `${fixed(t.rearWheelTravel * 1000)} mm`);
    setText(speed.value, `${fixed(t.speed * 2.23694, 1)} mph`);
    setText(speed.extra, `${fixed(t.speed * 3.6, 1)} km/h`);
    setText(cadence.value, `${fixed(t.cadence)} rpm`);
    setText(chain.value, `${fixed(t.chainTension)} N`);
    setText(where.value, `${fixed(tick.base.p[0], 1)} m`);
    setText(terrain.value, tick.mode === 'stand' ? 'In the stand' : tick.feature ? tick.feature.label : 'Flat');

    const f = Math.max(0, t.wheelLoad.front);
    const r = Math.max(0, t.wheelLoad.rear);
    const sum = f + r;
    const share = sum > 1 ? f / sum : 0.5;
    setVar(loadFill, '--f', share.toFixed(3));
    setText(loadFront, sum > 1 ? `${fixed(f)} N, ${fixed(share * 100)}%` : `${fixed(f)} N`);
    setText(loadRear, sum > 1 ? `${fixed((1 - share) * 100)}%, ${fixed(r)} N` : `${fixed(r)} N`);

    const g = tick.level;
    if (!g) return;
    for (const c of cells) {
      if (c.angle) {
        const now = shownDeg(g[c.key]);
        setText(c.now, `${fixed(now, 1)}°`);
        setText(c.diff, signed(fixed(now - c.cad, 1)));
      } else {
        const now = shownMm(g[c.key]);
        setText(c.now, fixed(now));
        setText(c.diff, signed(fixed(now - c.cad)));
      }
    }
    // this bike with the shock where it is now and the fork still where the sheet draws it
    const mid = headAngleAt(tick.q.swingarm, design.forkLower);
    const total = shownDeg(g.headAngle) - shownDeg(sheet.headAngle);
    const shockShare = shownDeg(mid - mullet);
    setText(whyTotal, degrees(total));
    setText(whyShock.label, `Shock at ${fixed(t.shockStroke * 1000)} mm, sheet ${sheetStroke}`);
    setText(whyShock.value, degrees(shockShare));
    setText(whyFork.label, `Fork at ${fixed(tick.q.forkLower * 1000)} mm, sheet ${sheetTravel}`);
    // the last row takes the rounding, so the three add up to the total as printed
    setText(whyFork.value, degrees(total - wheelShare - shockShare));
  }

  return { el, toggle, body, title: 'Data', sync };
}

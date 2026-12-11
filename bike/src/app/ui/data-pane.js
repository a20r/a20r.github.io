// Data panel: suspension travel, speed, loads and the live geometry beside the builder's CAD sheet.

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
    const cad = r.angle ? `${fixed(sheet[r.key] / DEG, 1)}°` : fixed(sheet[r.key] * 1000);
    const tr = h('tr', null,
      h('th', { scope: 'row' }, r.label),
      now,
      h('td', { class: `num${r.derived ? ' is-derived' : ''}` }, cad),
      diff);
    return { ...r, now, diff, tr };
  });
  const table = h('table', { class: 'geo' },
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, 'Geometry'), h('th', { scope: 'col' }, 'Now'), h('th', { scope: 'col' }, 'CAD'), h('th', { scope: 'col' }, 'Diff'))),
    h('tbody', null, cells.map((c) => c.tr)));

  const body = h('div', { class: 'pane-body', id: 'pane-data' },
    h('section', { class: 'group' }, h('div', { class: 'stack' }, fork.el, shock.el)),
    h('section', { class: 'group' }, h('div', { class: 'stack' }, stats, load)),
    h('section', { class: 'group' },
      table,
      h('p', { class: 'fine' }, 'Angles in degrees, lengths in mm. Now is the bike as it sits on its suspension, set on level ground with the bars straight. Italic sheet values are derived from the sheet, which draws two 29 inch wheels.')));

  const toggle = h('button', { type: 'button', class: 'pane-toggle', 'aria-expanded': 'true', 'aria-controls': 'pane-data' },
    h('span', { class: 'pane-title' }, 'Data'), icon('chevron', 16));
  const el = h('section', { class: 'pane', dataset: { pane: 'data' } }, h('h2', { class: 'pane-head' }, toggle), body);

  function sync(tick) {
    if (!tick) return;
    const t = tick.telemetry;
    fork.set(t.forkTravel, FORK.travel);
    shock.set(t.shockStroke, SHOCK.stroke);
    setText(rear.value, `${fixed(t.rearWheelTravel * 1000)} mm`);
    setText(speed.value, `${fixed(t.speed * 3.6, 1)} km/h`);
    setText(speed.extra, `${fixed(t.speed * 2.23694, 1)} mph`);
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
        setText(c.now, `${fixed(g[c.key] / DEG, 1)}°`);
        setText(c.diff, signed(fixed((g[c.key] - sheet[c.key]) / DEG, 1)));
      } else {
        setText(c.now, fixed(g[c.key] * 1000));
        setText(c.diff, signed(fixed((g[c.key] - sheet[c.key]) * 1000)));
      }
    }
  }

  return { el, toggle, body, title: 'Data', sync };
}

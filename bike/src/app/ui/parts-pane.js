// Parts list with prices. The selected row opens a card with the controls that actuate that part.

import { h, icon, money } from './dom.js';
import { createScope, button } from './widgets.js';

// Which set of controls a parts-list id gets.
const CARD = {
  frame: 'frame',
  bb: 'drive', crank: 'drive', chainring: 'drive', chain: 'drive', pedals: 'drive',
  headset: 'steer', bar: 'steer', stem: 'steer', grips: 'steer',
  fork: 'fork',
  brakes: 'brake', rotors: 'brake', brakeAdapter: 'brake',
  wheels: 'wheel', tires: 'wheel',
  dropper: 'post', saddle: 'post',
  brass: 'brass',
  extras: 'fixed',
};
// Shown for the brass kit when the model does not list its own pieces. The grips have closed ends, so no bar plugs.
const BRASS = ['Headset spacers', 'Top cap', 'Seat collar', 'Valve caps', 'Dropout hardware'];

export function createPartsPane({ app, kit, frame, unframe }) {
  const { PARTS, EXTRAS } = app.spec;
  const scope = createScope();
  const rows = new Map(); // id -> { li, row }
  let card = null;
  let current = null;
  let hovered = null;
  let lastTick = null;

  const stack = (...els) => h('div', { class: 'stack' }, els);
  const buttons = (...els) => h('div', { class: 'btn-row' }, els);
  const add = (widget) => scope.add(widget);
  // a line that says what a piece moves with, set close above the control for it
  const moved = (text, control) => h('div', { class: 'stack is-tight' }, h('p', { class: 'card-note' }, text), control);

  const cards = {
    frame: () => [
      add(kit.riderMass()),
      add(kit.shockPressure()), add(kit.shockRebound()), add(kit.shockCompression()), add(kit.shockLockout()),
      buttons(add(kit.bounceShock())),
      add(kit.shockStroke()),
    ],
    drive: () => [
      add(kit.torque()),
      buttons(add(kit.pedalHold()), add(kit.spinCranks()), add(kit.backPedal())),
      add(kit.cadence()), add(kit.chainTension()),
    ],
    steer: () => [add(kit.steer())],
    fork: () => [
      add(kit.forkPressure()), add(kit.forkRebound()), add(kit.forkCompression()), add(kit.forkLockout()),
      buttons(add(kit.bounceFork())),
      add(kit.forkTravel()),
    ],
    brake: () => [add(kit.brakeFront()), add(kit.brakeRear()), buttons(add(kit.brakeHold())), add(kit.brakeTorque())],
    wheel: () => [buttons(add(kit.spinFront()), add(kit.spinRear())), add(kit.tirePressure()), add(kit.wheelSpeed())],
    post: () => [buttons(add(kit.dropperHold()), add(kit.dropperToggle())), add(kit.dropperHeight()), add(kit.riderMass())],
    // the brass pieces have no joint of their own: each group gets the control of the body that carries it
    brass: () => [
      moved('Spacers and top cap turn with the bars', add(kit.steer())),
      moved('Valve caps go round with the wheels', buttons(add(kit.spinFront()), add(kit.spinRear()))),
      moved('Dropout and axle hardware move with the swingarm', buttons(add(kit.bounceShock()))),
    ],
    // bolted to the down tube: whatever moves the frame moves it
    fixed: () => [moved('Fixed to the frame, moves with it', buttons(add(kit.bounceFork()), add(kit.bounceShock())))],
  };

  function deselect() {
    app.select(null);
    unframe();
  }

  function choose(id) {
    if (current && current.part === id) {
      deselect();
      return;
    }
    app.select(id);
    frame(id);
  }

  function row(part, priced) {
    const btn = h('button', { type: 'button', class: 'part-row', 'aria-expanded': 'false' },
      h('span', null, h('span', { class: 'part-name' }, part.name), h('span', { class: 'part-desc' }, part.desc)),
      priced ? h('span', { class: 'part-price num' }, money(part.price)) : null);
    btn.addEventListener('click', () => choose(part.id));
    const li = h('li', { class: 'part', dataset: { id: part.id } }, btn);
    rows.set(part.id, { li, row: btn });
    return li;
  }

  function buildCard(sel) {
    const pieces = app.parts ? app.parts.labels(sel.part) : [];
    const names = pieces.length ? pieces : sel.part === 'brass' ? BRASS : [];
    const chips = names.length
      ? h('ul', { class: 'chips', 'aria-label': 'Components' }, names.map((n) => h('li', { class: n === sel.label ? 'is-hit' : null }, n)))
      : null;
    const build = cards[CARD[sel.part]];
    const done = button({ label: 'Close', icon: 'close', onClick: deselect });
    return h('div', { class: 'part-card' },
      sel.part === 'brass' && chips ? h('p', { class: 'card-note' }, 'Brass pieces on this bike') : null,
      chips,
      build ? stack(build()) : null,
      buttons(button({ label: 'Zoom to part', onClick: () => frame(sel.part) }).el, done.el));
  }

  // Follows the app's selection, whether it came from this list or from a tap in the 3D view.
  function onSelect(sel) {
    if (current) {
      const old = rows.get(current.part);
      if (old) {
        old.li.classList.remove('is-selected');
        old.row.setAttribute('aria-expanded', 'false');
      }
    }
    if (card) card.remove();
    card = null;
    scope.clear();
    current = sel && rows.has(sel.part) ? { part: sel.part, label: sel.label } : null;
    if (!current) return;
    const r = rows.get(current.part);
    r.li.classList.add('is-selected');
    r.row.setAttribute('aria-expanded', 'true');
    card = buildCard(current);
    r.li.append(card);
    scope.sync(lastTick);
    reveal();
  }

  // Bring the selected row into view by scrolling the list alone. scrollIntoView would also scroll the clipped
  // sheet around a row that is out of sight, and leave it shifted.
  function reveal() {
    if (!current) return;
    const view = body.getBoundingClientRect();
    if (view.height < 1) return;
    const r = rows.get(current.part).li.getBoundingClientRect();
    if (r.top < view.top || r.height > view.height) body.scrollTop += r.top - view.top;
    else if (r.bottom > view.bottom) body.scrollTop += r.bottom - view.bottom;
  }

  function onHover(hit) {
    const id = hit ? hit.part : null;
    if (id === hovered) return;
    if (hovered && rows.has(hovered)) rows.get(hovered).li.classList.remove('is-hovered');
    hovered = id;
    if (hovered && rows.has(hovered)) rows.get(hovered).li.classList.add('is-hovered');
  }

  const total = PARTS.reduce((sum, p) => sum + p.price, 0);
  const count = h('span', { class: 'pane-aside num' }, money(total));
  const body = h('div', { class: 'pane-body', id: 'pane-parts' },
    h('ul', { class: 'parts' }, PARTS.map((p) => row(p, true))),
    h('p', { class: 'parts-total' }, h('span', null, `Total, ${PARTS.length} parts`), h('span', { class: 'num' }, money(total))),
    h('p', { class: 'parts-foot' }, 'Prices as quoted for the build.'),
    EXTRAS.length ? h('div', { class: 'parts-extra' },
      h('p', { class: 'label' }, 'Also on the bike'),
      h('ul', { class: 'parts' }, EXTRAS.map((p) => row(p, false)))) : null);

  const toggle = h('button', { type: 'button', class: 'pane-toggle', 'aria-expanded': 'true', 'aria-controls': 'pane-parts' },
    h('span', { class: 'pane-title' }, 'Parts'), count, icon('chevron', 16));
  const el = h('section', { class: 'pane', dataset: { pane: 'parts' } }, h('h2', { class: 'pane-head' }, toggle), body);

  return {
    el, toggle, body, onSelect, onHover,
    title: 'Parts',
    // the pane came into view: a row selected in the 3D view meanwhile may be out of sight
    onShow: reveal,
    sync(tick) {
      lastTick = tick;
      scope.sync(tick);
    },
    describe: (sel) => {
      if (!sel) return '';
      const part = PARTS.find((p) => p.id === sel.part) || EXTRAS.find((p) => p.id === sel.part);
      const name = part ? part.name : sel.part;
      return sel.label && sel.label !== name ? `${name}: ${sel.label}` : name;
    },
  };
}

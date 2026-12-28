// Controls panel: every ride input, setup value and one-shot action in one place.

import { h, icon } from './dom.js';
import { createScope } from './widgets.js';

export function createControlsPane({ kit }) {
  const scope = createScope();
  const add = (widget) => scope.add(widget);
  const stack = (...els) => h('div', { class: 'stack' }, els);
  const buttons = (...els) => h('div', { class: 'btn-row' }, els);
  const group = (title, ...els) => h('section', { class: 'group' }, h('h3', { class: 'label' }, title), stack(els));
  const column = (title, ...els) => h('div', { class: 'stack' }, h('p', { class: 'sub' }, title), els);

  const body = h('div', { class: 'pane-body', id: 'pane-controls' },
    group('Ride',
      buttons(add(kit.pedalHold()), add(kit.brakeHold())),
      add(kit.torque()),
      add(kit.brakeFront()),
      add(kit.brakeRear()),
      add(kit.steer())),
    group('Suspension',
      h('div', { class: 'cols' },
        column('Fork', add(kit.forkPressure()), add(kit.forkRebound()), add(kit.forkCompression()), add(kit.forkLockout())),
        column('Shock', add(kit.shockPressure()), add(kit.shockRebound()), add(kit.shockCompression()), add(kit.shockLockout())))),
    group('Rider', add(kit.riderMass()), add(kit.showRider())),
    group('Fiona', add(kit.fionaShow()), column('Look at', add(kit.fionaLook())), column('Pace', add(kit.fionaPace()))),
    group('Tires', add(kit.tirePressure())),
    group('Dropper', buttons(add(kit.dropperHold()), add(kit.dropperToggle())), add(kit.dropperHeight())),
    group('Actions',
      buttons(add(kit.drop()), add(kit.push()), add(kit.hop())),
      buttons(add(kit.spinCranks()), add(kit.backPedal())),
      buttons(add(kit.spinFront()), add(kit.spinRear())),
      buttons(add(kit.bounceFork()), add(kit.bounceShock()))),
    group('View', add(kit.showForces()), add(kit.sound())),
    group('Gravity', add(kit.gravity()), add(kit.gravityValue())));

  const toggle = h('button', { type: 'button', class: 'pane-toggle', 'aria-expanded': 'true', 'aria-controls': 'pane-controls' },
    h('span', { class: 'pane-title' }, 'Controls'), icon('chevron', 16));
  const el = h('section', { class: 'pane', dataset: { pane: 'controls' } }, h('h2', { class: 'pane-head' }, toggle), body);

  return { el, toggle, body, title: 'Controls', sync: (tick) => scope.sync(tick) };
}

// Page layout. Three arrangements of the same panes: floating side panels on a desktop, a bottom sheet with tabs on a
// phone held upright, and a sheet on the right edge on a phone held sideways. Also tells the camera what the panels cover.

import { h } from './dom.js';
import { createSheet } from './sheet.js';

const SIDE = '(orientation: landscape) and (max-height: 540px)';
const DESKTOP = '(min-width: 900px)';
const WIDE = '(min-width: 1240px)';
const ROOMY = '(min-width: 1100px)'; // narrower than this, three open panels leave the bike a strip a third of the window wide
const GRIP = 28; // px of the sheet that stays in view when it is collapsed
const SIDE_GRIP = 26;
const TABS = 45;

export function createLayout({ root, app, topbar, panes, toolbar }) {
  const order = ['parts', 'controls', 'data'];
  const mq = { side: window.matchMedia(SIDE), desktop: window.matchMedia(DESKTOP), wide: window.matchMedia(WIDE), roomy: window.matchMedia(ROOMY), coarse: window.matchMedia('(pointer: coarse)') };
  const left = h('aside', { class: 'panel panel-left' });
  const right = h('aside', { class: 'panel panel-right' });
  const grip = h('button', { type: 'button', class: 'grip', 'aria-label': 'Parts, controls and data', 'aria-expanded': 'false', 'aria-controls': 'sheet-body' });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Panels' });
  const tabOf = {};
  for (const name of order) {
    const tab = h('button', { type: 'button', role: 'tab', id: `tab-${name}`, 'aria-controls': panes[name].body.id, 'aria-selected': 'false', tabindex: '-1' }, panes[name].title);
    tab.addEventListener('click', () => showPane(name));
    tabOf[name] = tab;
    tabs.append(tab);
  }
  const sheetBody = h('div', { class: 'sheet-body', id: 'sheet-body' });
  const sheetEl = h('section', { class: 'sheet glass', 'aria-label': 'Parts, controls and data' }, grip, tabs, sheetBody);
  const clip = h('div', { class: 'sheet-clip' }, sheetEl);
  const live = h('div', { class: 'visually-hidden', 'aria-live': 'polite' });
  root.append(topbar.el, left, right, clip, toolbar.note, toolbar.el, topbar.menu, live);

  let mode = '';
  let active = 'parts';
  let pending = 0;
  let auto = null; // the last framing asked for from here: { part, distance once the camera has settled }
  const chosen = {}; // panes the user has opened or closed, which then keep their state

  const collapsed = (name) => panes[name].el.classList.contains('is-collapsed');
  const height = () => root.clientHeight;
  // tells a pane that it has just come into view
  const shown = (name) => {
    if (panes[name].onShow) panes[name].onShow();
  };

  const sheet = createSheet({
    root, sheet: sheetEl, grip, handles: [grip, tabs],
    axis: () => (mode === 'side' ? 'x' : 'y'),
    headSize: () => GRIP + TABS,
    snaps() {
      if (mode === 'side') return [SIDE_GRIP, Math.round(Math.min(360, root.clientWidth * 0.5))];
      const dock = toolbar.el.offsetHeight;
      const full = Math.max(GRIP + TABS + 120, height() - dock - topbar.el.getBoundingClientRect().bottom - 8);
      return [GRIP, Math.round(Math.min(full, Math.max(250, (height() - dock) * 0.5))), Math.round(full)];
    },
    onSettle() {
      // nothing in a collapsed sheet may take focus or be read out
      tabs.inert = sheet.index === 0;
      sheetBody.inert = sheet.index === 0;
      root.dataset.sheet = sheet.index === 0 ? 'closed' : sheet.index === sheet.count - 1 ? 'full' : 'half';
      if (sheet.index > 0) shown(active);
      measureSoon(true);
    },
  });

  function selectTab(name) {
    active = name;
    for (const n of order) {
      const on = n === name;
      tabOf[n].setAttribute('aria-selected', on ? 'true' : 'false');
      tabOf[n].tabIndex = on ? 0 : -1;
      if (mode !== 'desktop') panes[n].el.hidden = !on;
    }
    if (mode !== 'desktop' && sheet.index > 0) shown(name);
  }

  // Bring a pane into view: its tab in the sheet, opened if need be, or its panel on a desktop.
  function showPane(name) {
    if (mode === 'desktop') {
      if (collapsed(name)) togglePane(name);
      return;
    }
    selectTab(name);
    if (sheet.index === 0) sheet.go(1);
    else measureSoon(false);
  }

  function setCollapsed(name, now) {
    if (collapsed(name) === now) return;
    const pane = panes[name];
    pane.el.classList.toggle('is-collapsed', now);
    pane.toggle.setAttribute('aria-expanded', now ? 'false' : 'true');
    // with Controls folded away the Data pane may use the whole column
    right.classList.toggle('is-solo', collapsed('controls'));
    if (!now) shown(name);
    measureSoon(true);
  }

  function togglePane(name) {
    chosen[name] = true;
    setCollapsed(name, !collapsed(name));
  }
  for (const name of order) panes[name].toggle.addEventListener('click', () => togglePane(name));

  tabs.addEventListener('keydown', (e) => {
    const step = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = order[(order.indexOf(active) + step + order.length) % order.length];
    selectTab(next);
    tabOf[next].focus();
  });

  // True while a pane's content can be seen, so hidden panes skip their telemetry updates.
  function visible(name) {
    if (mode === 'desktop') return !collapsed(name);
    return sheet.index > 0 && active === name;
  }

  // ---- what the panels cover, for the dock position and the camera
  function measure(refit) {
    pending = 0;
    const w = root.clientWidth;
    const h0 = height();
    let l = 0;
    let r = 0;
    if (mode === 'desktop') {
      if (!collapsed('parts')) l = left.getBoundingClientRect().right;
      if (!collapsed('controls') || !collapsed('data')) r = w - right.getBoundingClientRect().left;
    } else if (mode === 'side') {
      // the sheet pads itself with the safe-area inset, so it covers that much more than its extent
      r = sheet.extent + (parseFloat(getComputedStyle(sheetEl).paddingRight) || 0);
    }
    root.style.setProperty('--inset-l', `${Math.round(l)}px`);
    root.style.setProperty('--inset-r', `${Math.round(r)}px`);
    const dock = toolbar.el.getBoundingClientRect();
    const dockH = Math.round(dock.height);
    if (root.style.getPropertyValue('--dock-h') !== `${dockH}px`) root.style.setProperty('--dock-h', `${dockH}px`);
    const top = topbar.el.getBoundingClientRect().bottom;
    // on its side with the tools out, the trail's ride chips stand on the dock and cover the view down from their top
    const chips = mode === 'side' && root.hasAttribute('data-tools') ? root.querySelector('.ride-strip') : null;
    const floor = chips && chips.offsetParent ? Math.min(dock.top, chips.getBoundingClientRect().top) : dock.top;
    const bottom = mode === 'sheet' ? dockH + Math.min(sheet.extent, 0.6 * h0) : h0 - floor;
    toolbar.setPartsShown(visible('parts'));
    if (!app.camera) return;
    app.setInsets({ top, right: r, bottom, left: l });
    // frame the subject again for the new free area, unless the user has zoomed since the last time; on the trail a framing would take the camera from its shot
    if (refit && auto && !app.trail && (auto.distance === null || Math.abs(app.camera.distance - auto.distance) < 0.02 * auto.distance)) frame(auto.part);
  }

  function measureSoon(refit) {
    if (pending) {
      pending = Math.max(pending, refit ? 2 : 1);
      return;
    }
    pending = refit ? 2 : 1;
    requestAnimationFrame(() => measure(pending === 2));
  }

  // Note where the camera comes to rest after a framing move, to tell later whether the user has zoomed since.
  function track(part) {
    const mark = { part, distance: null };
    auto = mark;
    let last = NaN;
    let tries = 0;
    const poll = () => {
      if (auto !== mark || !app.camera) return;
      const d = app.camera.distance;
      if (Math.abs(d - last) < 1e-3 * d || ++tries > 20) mark.distance = d;
      else {
        last = d;
        setTimeout(poll, 150);
      }
    };
    setTimeout(poll, 150);
  }

  // Frame one part, or the whole bike for a falsy id, in the area the panels leave free.
  function frame(part) {
    if (!app.camera) return;
    app.focusPart(part || null);
    track(part || null);
  }

  function apply() {
    const next = mq.side.matches ? 'side' : mq.desktop.matches ? 'desktop' : 'sheet';
    const touch = next !== 'desktop' || mq.coarse.matches;
    const changed = next !== mode;
    mode = next;
    root.dataset.layout = mode;
    root.toggleAttribute('data-touch', touch);
    if (changed) {
      if (mode === 'desktop') {
        left.append(panes.parts.el);
        right.append(panes.controls.el, panes.data.el);
        for (const n of order) {
          panes[n].el.hidden = false;
          panes[n].el.removeAttribute('role');
          panes[n].el.removeAttribute('aria-labelledby');
        }
      } else {
        sheetBody.append(panes.parts.el, panes.controls.el, panes.data.el);
        for (const n of order) {
          panes[n].el.setAttribute('role', 'tabpanel');
          panes[n].el.setAttribute('aria-labelledby', `tab-${n}`);
        }
      }
      selectTab(active);
    }
    // in a narrow window the right-hand panes start folded away, so the bike has more than a strip between the panels
    if (mode === 'desktop') for (const n of ['controls', 'data']) if (!chosen[n]) setCollapsed(n, !mq.roomy.matches);
    topbar.setLayout(mode === 'desktop' ? (mq.wide.matches ? 'wide' : 'desktop') : 'compact', touch);
    if (mode === 'desktop') measureSoon(true);
    else sheet.refresh();
  }

  for (const key in mq) mq[key].addEventListener('change', apply);
  new ResizeObserver(() => (mode === 'desktop' ? measureSoon(true) : sheet.refresh())).observe(root);
  // the trail's Tools chip moves its ride chips onto the dock, with no resize
  new MutationObserver(() => mode === 'side' && measureSoon(false)).observe(root, { attributes: true, attributeFilter: ['data-tools'] });
  // the bottom sheet stands on the dock, whose height can change with the safe-area inset and no resize of the page
  new ResizeObserver(() => {
    if (mode === 'sheet') sheet.refresh();
  }).observe(toolbar.el, { box: 'border-box' });
  apply();

  return {
    showPane, visible, frame,
    // Back to the whole bike, but only from a part this module zoomed in on; a view the user set up stays.
    unframe() {
      if (auto && auto.part) frame(null);
    },
    view(name) {
      if (app.view(name)) track(null);
    },
    announce: (text) => { live.textContent = text; },
    // once the camera exists: hand it the insets and frame the bike in the free area
    ready() {
      measure(false);
      app.camera.view('three-quarter', { instant: true });
      track(null);
    },
  };
}

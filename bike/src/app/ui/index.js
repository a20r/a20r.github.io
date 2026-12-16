// Page entry: starts the app core and builds the interface on top of its API.

import app from '../main.js';
import { createKit } from './kit.js';
import { createTopbar } from './topbar.js';
import { createToolbar } from './toolbar.js';
import { createPartsPane } from './parts-pane.js';
import { createControlsPane } from './controls-pane.js';
import { createDataPane } from './data-pane.js';
import { createLayout } from './layout.js';
import { createSceneUI, paneTick } from './scene-ui.js';

const MODE_NAMES = { stand: 'In the work stand', upright: 'Held upright', free: 'Free to fall over' };

function createUI(root) {
  const kit = createKit(app);
  let layout = null;
  const panes = {
    parts: createPartsPane({ app, kit, frame: (part) => layout.frame(part), unframe: () => layout.unframe() }),
    controls: createControlsPane({ kit }),
    data: createDataPane({ app }),
  };
  const sceneUI = createSceneUI(app, root);
  const topbar = createTopbar({ app, view: (name) => layout.view(name), scene: sceneUI });
  const toolbar = createToolbar({ app, describe: panes.parts.describe, showParts: () => layout.showPane('parts') });
  layout = createLayout({ root, app, topbar, panes, toolbar });
  // after the layout, so the scene's layers lie over the studio's
  sceneUI.mount(toolbar.note);

  app.on('telemetry', (tick) => {
    kit.tick();
    const shown = paneTick(tick, sceneUI.active);
    for (const name in panes) if (layout.visible(name)) panes[name].sync(shown);
  });
  app.on('select', (sel) => {
    panes.parts.onSelect(sel);
    toolbar.setSelection(sel);
  });
  app.on('hover', (hit) => {
    panes.parts.onHover(hit);
    toolbar.setHover(hit);
  });
  app.on('mode', (mode) => {
    topbar.sync();
    layout.announce(`Mode: ${MODE_NAMES[mode] || mode}`);
  });
  app.on('settings', ({ key, value }) => {
    topbar.sync();
    if (key === 'tool' || key === 'force' || key === 'impulse') toolbar.syncTool();
    if (key === 'paused') {
      toolbar.setPaused(value);
      layout.announce(value ? 'Paused' : 'Running');
    }
  });
  app.on('pins', (pins) => toolbar.setPins(pins.length));
  app.on('drag', (d) => toolbar.onDrag(d));
  app.on('reset', () => kit.release());
  app.on('scene', () => topbar.sync());

  // a touch of the scene or a ride key retires the line of hints
  const scene = document.getElementById('scene');
  scene.addEventListener('pointerdown', toolbar.dismiss);
  scene.addEventListener('wheel', toolbar.dismiss, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.target === document.body) toolbar.dismiss();
  });

  topbar.sync();
  app.ready.then(() => {
    layout.ready();
    toolbar.ready();
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, toolbar.dismissIntro, { capture: true, once: true });
  }, () => {
    // main.js shows the reason; leave only the way home
    root.classList.add('is-off');
  });
}

createUI(document.getElementById('ui'));

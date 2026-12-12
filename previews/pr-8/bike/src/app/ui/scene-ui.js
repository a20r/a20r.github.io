// Owner: W9. Placeholder: mounts nothing, so the studio interface is unchanged until the scene interface lands.

// root: the #ui element. The real one adds the scene chip, veil, ride strip, settings sheet, readout, toasts, end card and trail keys.
export function createSceneUI(app, root) {
  return {
    // true while the trail chrome is on screen
    get active() { return false; },
    dispose() {},
  };
}

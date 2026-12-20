// The test hook, present only with ?debug=1. It exposes the target on purpose, which is why it is opt-in.

export function installDebug({ engine, view, state, answer, interpretAs }) {
  window.__dr = {
    state,
    answer,
    interpretAs,
    points: (km, radiusKm) => engine.pointsFor(km, radiusKm),
    distance: (lat1, lon1, lat2, lon2) => engine.distanceKm(lat1, lon1, lat2, lon2),
    lookAt: (lat, lon) => view.lookAt(lat, lon),
    frames: () => view.frames(),
    frameMs: () => view.frameMs(),
  };
}

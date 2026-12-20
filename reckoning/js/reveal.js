// The reveal choreography. It runs on elapsed time, never on frame counts, so slow renderers end on schedule.
import { group, km, plus, easeOut } from './format.js';

// Milliseconds from the moment the globe is shown, from the design's motion table.
const T = {
  hold: 600,
  camera: 800,
  arcAt: 900,
  arcMs: 600,
  targetAt: 1500,
  distanceAt: 1500,
  distanceMs: 600,
  pointsAt: 1750,
  pointsMs: 550,
  totalAt: 2300,
  end: 2500,
};

// The element keeps its final text for tests and screen readers while CSS paints the running figure.
function paint(el, text) {
  if (el.dataset.shown !== text) el.dataset.shown = text;
}

function unpaint(el) {
  delete el.dataset.shown;
}

export function createReveal({ view, els, onTarget }) {
  const globe = view.globe;
  let run = null;

  function finish(settled) {
    if (!run) return;
    const r = run;
    run = null;
    clearTimeout(r.guard);
    if (!r.camera) globe.frame_leg(0, 0);
    if (settled) globe.finish_animations();
    globe.set_leg_arc(0, 1);
    if (!r.target) {
      globe.show_target(0, false);
      onTarget();
    }
    unpaint(els.distance);
    unpaint(els.points);
    unpaint(els.total);
    if (settled) els.card.classList.add('is-settled');
    view.setTimeline(null);
    view.clearTouched();
    view.schedule();
  }

  function tick(now) {
    if (!run) return false;
    const r = run;
    const t = Math.max(0, now - r.t0);
    if (!r.camera && t >= T.hold) {
      r.camera = true;
      globe.frame_leg(0, T.camera);
    }
    const arc = easeOut((t - T.arcAt) / T.arcMs);
    if (arc !== r.arc) {
      r.arc = arc;
      globe.set_leg_arc(0, arc);
    }
    if (!r.target && t >= T.targetAt) {
      r.target = true;
      globe.show_target(0, true);
      onTarget();
    }
    if (r.km >= 1) paint(els.distance, km(Math.max(1, r.km * easeOut((t - T.distanceAt) / T.distanceMs))));
    paint(els.points, plus(r.points * easeOut((t - T.pointsAt) / T.pointsMs)));
    if (t >= T.totalAt) unpaint(els.total);
    if (t >= T.end) {
      finish(false);
      return false;
    }
    return true;
  }

  return {
    active: () => run !== null,
    // The leg is already set and the globe already shows the guess. From here the clock drives everything.
    start({ km: distance, points, previousTotal }) {
      els.card.classList.remove('is-settled');
      run = { t0: performance.now(), camera: false, target: false, arc: -1, km: distance, points, guard: 0 };
      if (view.reduced()) {
        // Reduced motion: the end state lands in this same task, so nothing is ever mid-flight.
        finish(true);
        return;
      }
      if (distance >= 1) paint(els.distance, km(1));
      paint(els.points, plus(0));
      paint(els.total, group(previousTotal));
      // If frames stop arriving (a hidden tab, a stalled compositor) the reveal still ends.
      run.guard = setTimeout(() => finish(true), T.end + 400);
      view.setTimeline(tick);
    },
    settle: () => finish(true),
  };
}

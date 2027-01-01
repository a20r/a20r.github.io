// Quality ladder (pixel ratio, then shadows): steps down while frames stay slow, and undoes a step that bought nothing.

const WINDOW = 30; // frames per measurement
const WINDOW_S = 3; // s, a measurement also ends here so a very slow device is not kept waiting
const MIN_FRAMES = 6;
const SLOW = 1 / 42; // s, average frame time that counts as slow
const HICCUP = 0.2; // s, a frame this long is a stall unless several come in a row
const STALLS = 3;

export function createQuality({ renderer, sun, onChange, fixedRatio = null }) {
  const top = Math.min(window.devicePixelRatio || 1, 2);
  const levels = [];
  if (fixedRatio) {
    levels.push({ ratio: fixedRatio, shadow: 2048 });
  } else {
    levels.push({ ratio: top, shadow: 2048 });
    for (const r of [1.5, 1.25, 1]) if (r < top - 0.05) levels.push({ ratio: r, shadow: 2048 });
    const low = Math.min(1, top);
    levels.push({ ratio: low, shadow: 1024 }, { ratio: 0.75 * low, shadow: 1024 });
  }
  let level = 0;
  let frames = 0;
  let sum = 0;
  let stalls = 0;
  let skip = 2; // windows to ignore: start-up and the frames right after a change
  let slow = 0;
  let trial = null; // { from, before } while the effect of a step down is measured
  let locked = false;

  function apply(next) {
    level = next;
    const l = levels[level];
    renderer.setPixelRatio(l.ratio);
    if (sun.shadow.mapSize.x !== l.shadow) {
      sun.shadow.mapSize.set(l.shadow, l.shadow);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    skip = 1;
    onChange(l);
  }

  // Feed the real time between frames.
  function sample(dt) {
    if (locked || levels.length < 2) return;
    if (dt > HICCUP) {
      // one long frame is a shader compile or a collected heap; a run of them is the frame rate
      if (++stalls < STALLS) return;
    } else {
      stalls = 0;
    }
    sum += dt;
    if (++frames < WINDOW && (sum < WINDOW_S || frames < MIN_FRAMES)) return;
    const avg = sum / frames;
    frames = 0;
    sum = 0;
    if (skip > 0) {
      skip--;
      return;
    }
    if (trial) {
      if (avg > trial.before * 0.92) {
        apply(trial.from);
        locked = true;
      }
      trial = null;
      slow = 0;
      return;
    }
    slow = avg > SLOW ? slow + 1 : 0;
    if (slow >= 2 && level < levels.length - 1) {
      trial = { from: level, before: avg };
      apply(level + 1);
    }
  }

  // After the tab was hidden the first frames say nothing about speed.
  function rest() {
    frames = 0;
    sum = 0;
    stalls = 0;
    skip = Math.max(skip, 1);
  }

  return { sample, rest, get ratio() { return levels[level].ratio; }, get level() { return level; }, get shadow() { return levels[level].shadow; }, initialRatio: levels[0].ratio };
}

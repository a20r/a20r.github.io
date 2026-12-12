// Benchmark: cost of one 1/60 s frame of simulation in several situations.
// Run with: node tests/bench.mjs

import { createBikeSim } from '../src/physics/bike-sim.js';

function timeFrames(sim, frames, each) {
  const samples = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    if (each) each(i);
    const t0 = performance.now();
    sim.step(1 / 60);
    samples[i] = performance.now() - t0;
  }
  samples.sort();
  let sum = 0;
  for (const s of samples) sum += s;
  return { mean: sum / frames, median: samples[frames >> 1], p99: samples[Math.floor(frames * 0.99)] };
}

export function runBench(frames = 600) {
  const out = {};

  let sim = createBikeSim({ mode: 'upright' });
  sim.controls.riderMass = 80;
  for (let i = 0; i < 300; i++) sim.step(1 / 60); // warm up the JIT and settle
  out['upright, at rest'] = timeFrames(sim, frames);

  sim = createBikeSim({ mode: 'upright' });
  sim.controls.riderMass = 80;
  sim.settle(1);
  out['upright, riding the whole track'] = timeFrames(sim, frames * 3, () => {
    sim.controls.crankTorque = sim.telemetry.speed < 5 ? 60 : 0;
  });

  sim = createBikeSim({ mode: 'stand' });
  sim.controls.crankTorque = 20;
  out['stand, pedalling'] = timeFrames(sim, frames);

  sim = createBikeSim({ mode: 'free' });
  sim.applyImpulse('frame', [0, 0.6, 0], [0, 0, 15]);
  out['free, falling over and lying down'] = timeFrames(sim, frames);

  sim = createBikeSim({ mode: 'free' });
  sim.addSpring({ body: 'pedalR', point: [0.04, 0, 0.05], target: [0.4, 0.8, 0.5], stiffness: 2e5, maxForce: 3000 });
  out['free, 3 kN drag spring on a pedal'] = timeFrames(sim, frames);

  // the app's drag on a pedal: reacted by the frame, here tracing a backward circle
  const back = createBikeSim({ mode: 'upright' });
  back.settle(1);
  const drag = back.addSpring({ body: 'pedalR', point: [0, 0, 0.05], stiffness: 1600, damping: 180, maxForce: 400, relativeTo: 'frame' });
  out['upright, back-pedal drag on a pedal'] = timeFrames(back, frames, (i) => {
    const a = (-4 * i) / 60;
    drag.target[0] = back.base.p[0] + 0.165 * Math.cos(a);
    drag.target[1] = back.base.p[1] - 0.165 * Math.sin(a);
  });

  // the same circle on a corner of the pedal with the app's dampers on the cranks, and a force pinned on the other pedal
  const steadied = createBikeSim({ mode: 'upright' });
  steadied.settle(1);
  const pull = steadied.addSpring({
    body: 'pedalR', point: [0.035, 0.006, 0.06], stiffness: 1600, damping: 34.3, maxForce: 400, relativeTo: 'frame',
    steadyPoint: [0, 0, 0.06], steadyDamping: 68.6,
  });
  steadied.addForce({ body: 'pedalL', point: [0, 0, -0.05], force: [-30, 60, 0], relativeTo: 'frame', damping: 70.5 });
  out['upright, steadied drag and a pin'] = timeFrames(steadied, frames, (i) => {
    const a = (-4 * i) / 60;
    pull.target[0] = steadied.base.p[0] + 0.165 * Math.cos(a);
    pull.target[1] = steadied.base.p[1] - 0.165 * Math.sin(a);
  });

  return { substepsPerFrame: Math.round(1 / 60 / sim.fixedDt), results: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { substepsPerFrame, results } = runBench();
  console.log(`substeps per 1/60 s frame: ${substepsPerFrame}`);
  for (const [name, r] of Object.entries(results)) {
    console.log(`${name.padEnd(36)} mean ${r.mean.toFixed(3)} ms   median ${r.median.toFixed(3)} ms   p99 ${r.p99.toFixed(3)} ms`);
  }
}

// Sound: freewheel pawl clicks and a thump when a tyre lands. Synthesised, no
// assets. The context is only created after a user gesture, as browsers require.

const MAX_CLICKS_PER_FRAME = 12;

function clickBuffer(ctx) {
  const n = Math.round(ctx.sampleRate * 0.007);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    // a pawl dropping onto a ratchet tooth: a short metallic ping over a tick of noise
    d[i] = (0.55 * Math.sin(2 * Math.PI * 3400 * t) + 0.3 * Math.sin(2 * Math.PI * 6100 * t) + 0.35 * noise) * Math.exp(-t / 0.0011);
  }
  return buf;
}

function thumpBuffer(ctx) {
  const n = Math.round(ctx.sampleRate * 0.14);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 777;
  let low = 0;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    low += 0.08 * (seed / 2147483648 - 1 - low);
    phase += (2 * Math.PI * (55 + 90 * Math.exp(-t / 0.02))) / ctx.sampleRate;
    d[i] = (0.9 * Math.sin(phase) + 1.6 * low) * Math.exp(-t / 0.035);
  }
  return buf;
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let click = null;
  let thump = null;
  let enabled = false;
  let played = 0;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    click = clickBuffer(ctx);
    thump = thumpBuffer(ctx);
    return ctx;
  }

  // Call from a user gesture (pointer or key event).
  function unlock() {
    if (!enabled || !ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function play(buffer, when, gain, rate) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(master);
    src.start(when);
    played++;
  }

  const live = () => enabled && ctx && ctx.state === 'running';

  // n pawl clicks spread over the next `span` seconds.
  function clicks(n, span) {
    if (!live() || n <= 0) return;
    const count = Math.min(n, MAX_CLICKS_PER_FRAME);
    const t0 = ctx.currentTime + 0.01;
    for (let i = 0; i < count; i++) {
      play(click, t0 + (span * (i + Math.random() * 0.5)) / count, 0.16 + 0.08 * Math.random(), 0.92 + 0.16 * Math.random());
    }
  }

  // strength 0..1
  function thud(strength) {
    if (!live()) return;
    play(thump, ctx.currentTime + 0.005, 0.15 + 0.75 * Math.min(1, strength), 0.9 + 0.2 * Math.random());
  }

  function setEnabled(value) {
    enabled = !!value;
    if (!enabled && ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  function suspend() {
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  return {
    unlock, clicks, thud, setEnabled, suspend,
    get enabled() { return enabled; },
    get state() { return ctx ? ctx.state : 'none'; },
    get played() { return played; },
  };
}

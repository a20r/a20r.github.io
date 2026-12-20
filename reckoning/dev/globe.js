// Renderer harness without the game. Owner: Engineer A.
// Params: lat, lon, zoom, reduced=1, active=0 (leave the globe inactive)
//         leg=glat,glon,radius_km,tlat,tlon (repeatable, up to 5)  arc=0..1  target=0 (hide targets)  areas=0
//         cross=1 (target cross-lines)  land=1 (play the target landing)
//         fit=guess|leg (frame_guess or frame_leg on the first leg)  ms=<duration of that camera move>
//         frame=x,y,w,h (globe frame in CSS px, default is the whole canvas)  framems=<ease the frame from the full canvas>
//         project=lat,lon (repeatable, drawn as DOM dots)  labels=1 (degree labels placed through project_many)
//         drag=x0,y0,x1,y1 (a scripted drag in 12 steps)  wheel=factor,x,y (repeatable)  nudge=dx,dy (repeatable)
//         lose=1 (lose and restore the WebGL context once)  hud=0 (hide the readout)
//         local=1 (use ./pkg from "build.sh globe" instead of ../pkg)
const params = new URLSearchParams(location.search);
const { default: init, World, Globe } = await import(params.has('local') ? './pkg/reckoning_engine.js' : '../pkg/reckoning_engine.js');

const canvas = document.getElementById('globe');
const out = document.getElementById('out');
const labels = document.getElementById('labels');
const num = (key, fallback) => (params.has(key) ? Number(params.get(key)) : fallback);
const list = (key) => params.getAll(key).map((v) => v.split(',').map(Number));
if (params.get('hud') === '0') out.hidden = true;

await init();
const bytes = new Uint8Array(await (await fetch('../data/world.bin')).arrayBuffer());
const world = new World(bytes);
const t0 = performance.now();
const globe = new Globe(canvas, world);
const buildMs = performance.now() - t0;

// Render on demand: one requestAnimationFrame is pending at most, and none when nothing changes.
let pending = false;
let animating = false;
let rafs = 0;
const cpu = [];
const projected = list('project');
const dots = projected.map(() => document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dot' })));
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame((now) => {
    pending = false;
    rafs += 1;
    const before = globe.frames();
    const start = performance.now();
    animating = globe.frame(now);
    if (globe.frames() !== before) {
      cpu.push(performance.now() - start);
      if (cpu.length > 120) cpu.shift();
      place();
    }
    if (animating) schedule();
    report();
  });
}

// DOM overlays follow the globe through project_many, as the shell's degree labels will.
const labelPoints = [];
if (params.has('labels')) {
  for (let d = -150; d <= 180; d += 30) if (d !== 0) labelPoints.push([0, d, `${Math.abs(d)}°${d === 180 ? '' : d < 0 ? ' W' : ' E'}`]);
  for (let d = -60; d <= 60; d += 30) if (d !== 0) labelPoints.push([d, 0, `${Math.abs(d)}° ${d < 0 ? 'S' : 'N'}`]);
  for (const p of labelPoints) p.push(labels.appendChild(Object.assign(document.createElement('span'), { className: 'label', textContent: p[2] })));
}
function place() {
  const xyf = globe.project_many(new Float64Array(projected.flat()));
  dots.forEach((dot, i) => {
    dot.style.transform = `translate(${xyf[i * 3]}px, ${xyf[i * 3 + 1]}px)`;
    dot.style.display = xyf[i * 3 + 2] > 0 ? '' : 'none';
  });
  const at = globe.project_many(new Float64Array(labelPoints.flatMap((p) => [p[0], p[1]])));
  labelPoints.forEach((p, i) => {
    p[3].style.transform = `translate(${at[i * 3]}px, ${at[i * 3 + 1]}px) translate(-50%, -50%)`;
    p[3].hidden = at[i * 3 + 2] < 0.25;
  });
}

function report() {
  const cam = globe.camera();
  const sorted = [...cpu].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1] ?? 0;
  out.textContent = `camera ${cam.lat.toFixed(2)}, ${cam.lon.toFixed(2)} zoom ${cam.zoom.toFixed(2)} span ${globe.span_km().toFixed(0)} km\n`
    + `frames ${globe.frames()} triangles ${globe.triangles()} cpu ${median.toFixed(2)} ms build ${buildMs.toFixed(0)} ms${animating ? ' animating' : ''}`;
  window.__globe = {
    globe, schedule, frames: globe.frames(), rafs, triangles: globe.triangles(), cpuMs: median, buildMs, animating,
    camera: cam.toJSON(), spanKm: globe.span_km(), buffer: [canvas.width, canvas.height],
    projected: projected.map(([lat, lon]) => globe.project(lat, lon).toJSON()),
  };
}

function frameRect() {
  return list('frame')[0] ?? [0, 0, canvas.clientWidth, canvas.clientHeight];
}
let sized = '';
function resize() {
  // The observer also fires once on start; an unchanged size must not cut a frame animation short.
  const size = `${canvas.clientWidth}x${canvas.clientHeight}@${window.devicePixelRatio || 1}`;
  if (size === sized) return;
  sized = size;
  globe.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
  globe.set_frame(...frameRect(), 0);
  schedule();
}
new ResizeObserver(resize).observe(canvas);
resize();

globe.set_reduced_motion(params.has('reduced'));
globe.set_active(params.get('active') !== '0');
globe.set_areas_visible(params.get('areas') !== '0');
globe.set_cross_lines?.(params.has('cross'));
globe.fly_to(num('lat', 0), num('lon', 0), num('zoom', 1), 0);
list('leg').forEach(([glat, glon, radius, tlat, tlon], i) => {
  globe.set_leg(i, glat, glon, radius, tlat, tlon);
  globe.set_leg_arc(i, num('arc', 1));
  if (params.get('target') !== '0') globe.show_target(i, params.has('land'));
});
if (params.has('framems')) {
  globe.set_frame(0, 0, canvas.clientWidth, canvas.clientHeight, 0);
  globe.set_frame(...frameRect(), num('framems', 0));
}
if (params.get('fit') === 'guess') globe.frame_guess(0, num('ms', 0));
if (params.get('fit') === 'leg') globe.frame_leg(0, num('ms', 0));
for (const [dx, dy] of list('nudge')) globe.nudge(dx, dy);
for (const [factor, x, y] of list('wheel')) globe.zoom_at(factor, x, y);
for (const [x0, y0, x1, y1] of list('drag')) {
  globe.drag_start(x0, y0);
  for (let i = 1; i <= 12; i++) globe.drag_move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12);
  globe.drag_end();
}
schedule();
report();

// Gesture forwarding: one pointer rotates, two pinch, the wheel zooms about the cursor, keys nudge and zoom.
const at = (e) => {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
const pointers = new Map();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, at(e));
  if (pointers.size === 1) globe.drag_start(...at(e));
  else {
    globe.drag_end();
    const [a, b] = [...pointers.values()];
    pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, at(e));
  if (pointers.size === 1) globe.drag_move(...at(e));
  else {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch > 0 && d > 0) globe.zoom_at(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = d;
  }
  schedule();
});
const lift = (e) => {
  pointers.delete(e.pointerId);
  globe.drag_end();
  if (pointers.size === 1) globe.drag_start(...pointers.values().next().value);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
  globe.zoom_at(Math.exp(-e.deltaY * unit * 0.0015), ...at(e));
  schedule();
}, { passive: false });
window.addEventListener('keydown', (e) => {
  const [x, y, w, h] = frameRect();
  const keys = {
    ArrowLeft: () => globe.nudge(-0.1, 0), ArrowRight: () => globe.nudge(0.1, 0),
    ArrowUp: () => globe.nudge(0, 0.1), ArrowDown: () => globe.nudge(0, -0.1),
    '+': () => globe.zoom_at(1.25, x + w / 2, y + h / 2), '=': () => globe.zoom_at(1.25, x + w / 2, y + h / 2),
    '-': () => globe.zoom_at(0.8, x + w / 2, y + h / 2),
  };
  if (!keys[e.key]) return;
  e.preventDefault();
  keys[e.key]();
  schedule();
});
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  globe.context_lost();
  window.__lost = (window.__lost ?? 0) + 1;
});
canvas.addEventListener('webglcontextrestored', () => {
  globe.context_restored();
  window.__restored = (window.__restored ?? 0) + 1;
  schedule();
});
if (params.has('lose')) {
  // The harness uses its own handle on the context only to simulate a loss. The engine owns all drawing.
  const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
  setTimeout(() => ext.loseContext(), 400);
  setTimeout(() => ext.restoreContext(), 800);
}

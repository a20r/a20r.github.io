// Small DOM helpers for the UI layer: element builder, icons, text and style writes that skip unchanged values.

const SVG_NS = 'http://www.w3.org/2000/svg';
let serial = 0;

export const uid = (prefix) => `${prefix}-${++serial}`;

// h('button', { class: 'x', type: 'button', onclick: fn, dataset: { id } }, 'text', child)
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const key in props) {
      const v = props[key];
      if (v === undefined || v === null || v === false) continue;
      if (key === 'class') el.className = v;
      else if (key === 'dataset') Object.assign(el.dataset, v);
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), v);
      else if (key === 'hidden' || key === 'disabled') el[key] = !!v;
      else el.setAttribute(key, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

// Stroke icons on a 24 unit grid, drawn in the current text colour.
const ICONS = {
  home: 'M4 11.5 12 4l8 7.5M6.5 10v9.5h11V10',
  back: 'M19 12H5M11 6l-6 6 6 6',
  reset: 'M4.5 12a7.5 7.5 0 1 0 2.3-5.4M4 4.5v4.6h4.6',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  menu: 'M4.5 7h15M4.5 12h15M4.5 17h15',
  chevron: 'M6.5 9.5 12 15l5.5-5.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  drag: 'M12 20V7M7 11.5 12 6.5l5 5M5 20h14',
  pin: 'M12 21v-6.5M7.5 14.5h9M9 14.5V5.5h6v9M8 5.5h8',
  impulse: 'M13 3 6 13.5h5.5L10.5 21 18 10.5h-5.5z',
  orbit: 'M3.5 12c0-2.5 3.8-4.5 8.5-4.5s8.5 2 8.5 4.5-3.8 4.5-8.5 4.5M9 13.5 12 16.5 9 19.5',
};

export function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// Text write that leaves the DOM alone when nothing changed; telemetry calls it twelve times a second.
export function setText(node, text) {
  if (node.__text === text) return;
  node.__text = text;
  node.textContent = text;
}

export function setAttr(node, name, value) {
  const key = `__a_${name}`;
  if (node[key] === value) return;
  node[key] = value;
  if (value === null) node.removeAttribute(name);
  else node.setAttribute(name, value);
}

// Custom property write with the same guard, for bar fills and slider tracks.
export function setVar(node, name, value) {
  const key = `__v_${name}`;
  if (node[key] === value) return;
  node[key] = value;
  node.style.setProperty(name, value);
}

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const money = (n) => usd.format(n);

// Fixed decimals without a negative zero.
export function fixed(x, digits = 0) {
  const s = (+x || 0).toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

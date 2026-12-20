// Number formatting with fixed grouping, so 18,420 reads the same on every locale.
import { S } from './strings.js';

export function group(n) {
  const v = Math.round(Number(n) || 0);
  const digits = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return v < 0 ? `-${digits}` : digits;
}

export function km(d) {
  return d < 1 ? S.lessThanOneKm : `${group(d)} km`;
}

export function plus(points) {
  return `+${group(points)}`;
}

// Rounds to two significant figures: 1,284 becomes 1,300 and 12,345,678 becomes 12,000,000.
export function sig2(x) {
  const v = Math.abs(Number(x) || 0);
  if (v === 0) return 0;
  const scale = 10 ** (Math.floor(Math.log10(v)) - 1);
  return Math.round(v / scale) * scale;
}

export function span(radiusKm) {
  return group(sig2(2 * radiusKm));
}

// "1.6 million", "12 million", "850,000". Empty when the data has no figure.
export function population(n) {
  const v = sig2(n);
  if (!(v > 0)) return '';
  const short = (x) => (x >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
  if (v >= 1e9) return S.billion(short(v / 1e9));
  if (v >= 1e6) return S.million(short(v / 1e6));
  return group(v);
}

export function clamp01(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export function easeOut(t) {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

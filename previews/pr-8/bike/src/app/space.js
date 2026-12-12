// The rigid transform from sim space to render space and back: the identity in the studio, the bend and lean of the trail on the trail.

import { Matrix4 } from 'three';

export function createSpace() {
  const matrix = new Matrix4();
  const inverse = new Matrix4();
  const next = new Matrix4();
  let identity = true;
  let sRef = 0;
  let heading = 0;
  let lean = 0;

  function point(e, v) {
    const x = v.x, y = v.y, z = v.z;
    v.x = e[0] * x + e[4] * y + e[8] * z + e[12];
    v.y = e[1] * x + e[5] * y + e[9] * z + e[13];
    v.z = e[2] * x + e[6] * y + e[10] * z + e[14];
    return v;
  }

  // rotation only and not normalised, so a force or a velocity keeps its length
  function direction(e, v) {
    const x = v.x, y = v.y, z = v.z;
    v.x = e[0] * x + e[4] * y + e[8] * z;
    v.y = e[1] * x + e[5] * y + e[9] * z;
    v.z = e[2] * x + e[6] * y + e[10] * z;
    return v;
  }

  // elements: 16 numbers, column-major. Returns false and keeps the last transform when they cannot be inverted.
  function set(elements, frame) {
    for (let i = 0; i < 16; i++) if (!Number.isFinite(elements[i])) return false;
    next.fromArray(elements);
    if (!(Math.abs(next.determinant()) > 1e-9)) return false;
    matrix.copy(next);
    inverse.copy(next).invert();
    identity = false;
    sRef = (frame && +frame.sRef) || 0;
    heading = (frame && +frame.heading) || 0;
    lean = (frame && +frame.lean) || 0;
    return true;
  }

  function reset() {
    matrix.identity();
    inverse.identity();
    identity = true;
    sRef = 0;
    heading = 0;
    lean = 0;
  }

  return {
    // true in the studio, where consumers skip their conversions
    get identity() { return identity; },
    matrix, inverse,
    get sRef() { return sRef; },
    get heading() { return heading; },
    get lean() { return lean; },
    set, reset,
    // each converts a Vector3 in place and returns it
    toWorld: (v) => (identity ? v : point(matrix.elements, v)),
    toSim: (v) => (identity ? v : point(inverse.elements, v)),
    dirToWorld: (v) => (identity ? v : direction(matrix.elements, v)),
    dirToSim: (v) => (identity ? v : direction(inverse.elements, v)),
  };
}

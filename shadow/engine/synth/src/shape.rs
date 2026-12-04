// Signed-distance primitives in pixel space and a tile-culled coverage rasteriser.

const TILE: usize = 8;
const SUB: usize = 4;
const MAX_PRIMS: usize = 255;
const FAR: f32 = 1.0e9;

#[derive(Clone, Copy)]
enum Kind {
    Cone { ax: f32, ay: f32, ux: f32, uy: f32, h: f32, ra: f32, rb: f32, sb: f32, cb: f32 },
    Poly { start: u32, n: u32, r: f32 },
    Ring { cx: f32, cy: f32, r: f32, t: f32 },
    Moon { cx: f32, cy: f32, r: f32, ox: f32, oy: f32, or: f32 },
}

#[derive(Clone, Copy)]
struct Prim {
    kind: Kind,
    group: u8,
    bb: [f32; 4],
}

pub(crate) struct Shape {
    prims: Vec<Prim>,
    // x, y, edge to the previous vertex (ex, ey), 1 / |e|^2
    verts: Vec<[f32; 5]>,
    // blend radius of the smooth union between groups, pixels
    pub k: f32,
}

impl Shape {
    pub fn new() -> Self {
        Shape { prims: Vec::with_capacity(48), verts: Vec::with_capacity(64), k: 0.0 }
    }

    pub fn clear(&mut self) {
        self.prims.clear();
        self.verts.clear();
        self.k = 0.0;
    }

    fn push(&mut self, kind: Kind, group: u8, bb: [f32; 4]) {
        let finite = bb.iter().all(|v| v.is_finite());
        if finite && self.prims.len() < MAX_PRIMS {
            self.prims.push(Prim { kind, group, bb });
        }
    }

    // Round cone: convex hull of two discs.
    pub fn cone(&mut self, a: (f32, f32), b: (f32, f32), ra: f32, rb: f32, group: u8) {
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let h = (dx * dx + dy * dy).sqrt();
        let bb = [
            (a.0 - ra).min(b.0 - rb),
            (a.1 - ra).min(b.1 - rb),
            (a.0 + ra).max(b.0 + rb),
            (a.1 + ra).max(b.1 + rb),
        ];
        // one disc swallows the other, which happens all the time under foreshortening
        if h < 1.0e-4 || (ra - rb).abs() >= h * 0.999 {
            let (c, r) = if ra >= rb { (a, ra) } else { (b, rb) };
            let kind = Kind::Cone { ax: c.0, ay: c.1, ux: 1.0, uy: 0.0, h: 0.0, ra: r, rb: r, sb: 0.0, cb: 1.0 };
            self.push(kind, group, bb);
            return;
        }
        let sb = (ra - rb) / h;
        let cb = (1.0 - sb * sb).sqrt();
        let kind = Kind::Cone { ax: a.0, ay: a.1, ux: dx / h, uy: dy / h, h, ra, rb, sb, cb };
        self.push(kind, group, bb);
    }

    // Simple polygon grown by r (rounded corners).
    pub fn poly(&mut self, pts: &[(f32, f32)], r: f32, group: u8) {
        let n = pts.len();
        if n < 2 {
            return;
        }
        let start = self.verts.len();
        let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for i in 0..n {
            let (x, y) = pts[i];
            let (px, py) = pts[(i + n - 1) % n];
            let (ex, ey) = (px - x, py - y);
            let l2 = ex * ex + ey * ey;
            let inv = if l2 > 1.0e-12 { 1.0 / l2 } else { 0.0 };
            self.verts.push([x, y, ex, ey, inv]);
            bb[0] = bb[0].min(x - r);
            bb[1] = bb[1].min(y - r);
            bb[2] = bb[2].max(x + r);
            bb[3] = bb[3].max(y + r);
        }
        self.push(Kind::Poly { start: start as u32, n: n as u32, r }, group, bb);
    }

    pub fn ring(&mut self, c: (f32, f32), r: f32, t: f32, group: u8) {
        let e = r + t;
        self.push(Kind::Ring { cx: c.0, cy: c.1, r, t }, group, [c.0 - e, c.1 - e, c.0 + e, c.1 + e]);
    }

    // Disc at c with the disc at o cut out of it.
    pub fn moon(&mut self, c: (f32, f32), r: f32, o: (f32, f32), or: f32, group: u8) {
        let kind = Kind::Moon { cx: c.0, cy: c.1, r, ox: o.0, oy: o.1, or };
        self.push(kind, group, [c.0 - r, c.1 - r, c.0 + r, c.1 + r]);
    }

    // Box of every primitive whose group is at most max_group.
    pub fn bbox_upto(&self, max_group: u8) -> [f32; 4] {
        let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for p in self.prims.iter().filter(|p| p.group <= max_group) {
            bb[0] = bb[0].min(p.bb[0]);
            bb[1] = bb[1].min(p.bb[1]);
            bb[2] = bb[2].max(p.bb[2]);
            bb[3] = bb[3].max(p.bb[3]);
        }
        bb
    }

    #[inline(always)]
    fn dist(&self, p: &Prim, x: f32, y: f32) -> f32 {
        match p.kind {
            Kind::Cone { ax, ay, ux, uy, h, ra, rb, sb, cb } => {
                let (qx, qy) = (x - ax, y - ay);
                let py = qx * ux + qy * uy;
                let px = (qx * uy - qy * ux).abs();
                let k = cb * py - sb * px;
                if k < 0.0 {
                    (px * px + py * py).sqrt() - ra
                } else if k > cb * h {
                    let e = py - h;
                    (px * px + e * e).sqrt() - rb
                } else {
                    cb * px + sb * py - ra
                }
            }
            Kind::Poly { start, n, r } => {
                let v = &self.verts[start as usize..(start + n) as usize];
                let mut d = f32::MAX;
                let mut inside = false;
                let mut prev_y = v[v.len() - 1][1];
                for e in v {
                    let (wx, wy) = (x - e[0], y - e[1]);
                    let t = ((wx * e[2] + wy * e[3]) * e[4]).clamp(0.0, 1.0);
                    let (bx, by) = (wx - e[2] * t, wy - e[3] * t);
                    d = d.min(bx * bx + by * by);
                    let c1 = y >= e[1];
                    let c2 = y < prev_y;
                    let c3 = e[2] * wy > e[3] * wx;
                    if (c1 && c2 && c3) || (!c1 && !c2 && !c3) {
                        inside = !inside;
                    }
                    prev_y = e[1];
                }
                let d = d.sqrt();
                (if inside { -d } else { d }) - r
            }
            Kind::Ring { cx, cy, r, t } => {
                let (qx, qy) = (x - cx, y - cy);
                ((qx * qx + qy * qy).sqrt() - r).abs() - t
            }
            Kind::Moon { cx, cy, r, ox, oy, or } => {
                let (qx, qy) = (x - cx, y - cy);
                let (sx, sy) = (x - ox, y - oy);
                let d1 = (qx * qx + qy * qy).sqrt() - r;
                let d2 = or - (sx * sx + sy * sy).sqrt();
                d1.max(d2)
            }
        }
    }

    // Hard union inside a group, smooth union between groups.
    #[inline(always)]
    fn eval(&self, idx: &[u8], x: f32, y: f32, k: f32, q: f32) -> f32 {
        let mut acc = FAR;
        let mut cur = FAR;
        let mut group = u8::MAX;
        for &i in idx {
            let p = &self.prims[i as usize];
            let d = self.dist(p, x, y);
            if p.group != group {
                let hh = (k - (acc - cur).abs()).max(0.0);
                acc = acc.min(cur) - hh * hh * q;
                cur = d;
                group = p.group;
            } else {
                cur = cur.min(d);
            }
        }
        let hh = (k - (acc - cur).abs()).max(0.0);
        acc.min(cur) - hh * hh * q
    }

    // Same value as eval, and compacts idx to the primitives closer than reach.
    fn eval_cull(&self, idx: &mut [u8], x: f32, y: f32, k: f32, q: f32, reach: f32) -> (f32, usize) {
        let mut acc = FAR;
        let mut cur = FAR;
        let mut group = u8::MAX;
        let mut kept = 0;
        for j in 0..idx.len() {
            let i = idx[j];
            let p = &self.prims[i as usize];
            let d = self.dist(p, x, y);
            if d <= reach {
                idx[kept] = i;
                kept += 1;
            }
            if p.group != group {
                let hh = (k - (acc - cur).abs()).max(0.0);
                acc = acc.min(cur) - hh * hh * q;
                cur = d;
                group = p.group;
            } else {
                cur = cur.min(d);
            }
        }
        let hh = (k - (acc - cur).abs()).max(0.0);
        (acc.min(cur) - hh * hh * q, kept)
    }

    // Max-blends coverage into out. edge is the width of the antialiasing ramp in pixels.
    pub fn raster(&self, w: usize, h: usize, out: &mut [f32], edge: f32) {
        if self.prims.is_empty() || w == 0 || h == 0 || out.len() < w * h {
            return;
        }
        let k = self.k.max(0.0);
        let q = if k > 0.0 { 0.25 / k } else { 0.0 };
        let edge = edge.max(0.25);
        let inv_edge = 1.0 / edge;
        let m = k + edge;
        let bb = self.bbox_upto(u8::MAX);
        let x0 = (bb[0] - m).floor().max(0.0) as usize;
        let y0 = (bb[1] - m).floor().max(0.0) as usize;
        let x1 = (bb[2] + m).ceil().min(w as f32).max(0.0) as usize;
        let y1 = (bb[3] + m).ceil().min(h as f32).max(0.0) as usize;
        if x0 >= x1 || y0 >= y1 {
            return;
        }
        let mut idx = [0u8; MAX_PRIMS];
        let mut sub = [0u8; MAX_PRIMS];
        let mut ty = y0 - y0 % TILE;
        while ty < y1 {
            let (ya, yb) = (ty.max(y0), (ty + TILE).min(y1));
            let (fy0, fy1) = (ya as f32 - m, yb as f32 + m);
            let mut tx = x0 - x0 % TILE;
            while tx < x1 {
                let (xa, xb) = (tx.max(x0), (tx + TILE).min(x1));
                tx += TILE;
                let (fx0, fx1) = (xa as f32 - m, xb as f32 + m);
                let mut n = 0;
                for (i, p) in self.prims.iter().enumerate() {
                    if p.bb[0] <= fx1 && p.bb[2] >= fx0 && p.bb[1] <= fy1 && p.bb[3] >= fy0 {
                        idx[n] = i as u8;
                        n += 1;
                    }
                }
                if n == 0 {
                    continue;
                }
                let (tw, th) = ((xb - xa) as f32, (yb - ya) as f32);
                let half = 0.5 * (tw * tw + th * th).sqrt();
                // the field is 1-Lipschitz, so the centre value bounds the whole tile
                let rad = half + 0.5 * edge;
                let (cx, cy) = (xa as f32 + 0.5 * tw, ya as f32 + 0.5 * th);
                let (d, n) = self.eval_cull(&mut idx[..n], cx, cy, k, q, half + m);
                if d < -rad {
                    for y in ya..yb {
                        out[y * w + xa..y * w + xb].fill(1.0);
                    }
                    continue;
                }
                if d > rad || n == 0 {
                    continue;
                }
                for sy in (ya..yb).step_by(SUB) {
                    let syb = (sy + SUB).min(yb);
                    for sx in (xa..xb).step_by(SUB) {
                        let sxb = (sx + SUB).min(xb);
                        let (sw, sh) = ((sxb - sx) as f32, (syb - sy) as f32);
                        let half = 0.5 * (sw * sw + sh * sh).sqrt();
                        let rad = half + 0.5 * edge;
                        // cull again for the quarter tile, most pixels then see two or three primitives
                        sub[..n].copy_from_slice(&idx[..n]);
                        let (scx, scy) = (sx as f32 + 0.5 * sw, sy as f32 + 0.5 * sh);
                        let (d, ns) = self.eval_cull(&mut sub[..n], scx, scy, k, q, half + m);
                        if d < -rad {
                            for y in sy..syb {
                                out[y * w + sx..y * w + sxb].fill(1.0);
                            }
                        } else if d <= rad {
                            let list = &sub[..ns];
                            for y in sy..syb {
                                let fy = y as f32 + 0.5;
                                let row = &mut out[y * w + sx..y * w + sxb];
                                for (i, o) in row.iter_mut().enumerate() {
                                    let d = self.eval(list, (sx + i) as f32 + 0.5, fy, k, q);
                                    let c = (0.5 - d * inv_edge).clamp(0.0, 1.0);
                                    if c > *o {
                                        *o = c;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            ty += TILE;
        }
    }
}

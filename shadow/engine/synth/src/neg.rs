// Non-hand shadows. Local unit: `size` pixels, x right, y down, before rotation.

use crate::rng::Rng;
use crate::shape::Shape;
use core::f32::consts::TAU;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum NegKind {
    Blob,
    Ellipse,
    Box,
    Bar,
    Polygon,
    Arm,
    Bust,
    Ring,
    Scribble,
    Star,
    Unicorn,
    Crescent,
    Text,
}

impl NegKind {
    pub const ALL: [NegKind; 13] = [
        NegKind::Blob,
        NegKind::Ellipse,
        NegKind::Box,
        NegKind::Bar,
        NegKind::Polygon,
        NegKind::Arm,
        NegKind::Bust,
        NegKind::Ring,
        NegKind::Scribble,
        NegKind::Star,
        NegKind::Unicorn,
        NegKind::Crescent,
        NegKind::Text,
    ];
}

// Origami unicorn facing +x, y down, roughly inside the unit square centred on 0.
const UNICORN: [(f32, f32); 22] = [
    (0.38, -0.48),
    (0.30, -0.26),
    (0.44, -0.10),
    (0.34, -0.06),
    (0.26, -0.12),
    (0.20, 0.08),
    (0.28, 0.48),
    (0.16, 0.18),
    (0.12, 0.48),
    (0.06, 0.16),
    (-0.12, 0.14),
    (-0.10, 0.48),
    (-0.20, 0.20),
    (-0.28, 0.48),
    (-0.34, 0.12),
    (-0.48, -0.10),
    (-0.30, -0.06),
    (-0.06, -0.08),
    (0.08, -0.10),
    (0.18, -0.32),
    (0.22, -0.42),
    (0.26, -0.30),
];

// 3 by 5 block glyphs, one row per 3 bits, top row first.
const GLYPHS: [u16; 16] = [
    0b010_101_111_101_101,
    0b111_100_110_100_111,
    0b111_100_110_100_100,
    0b101_101_111_101_101,
    0b101_110_100_110_101,
    0b100_100_100_100_111,
    0b111_010_010_010_010,
    0b101_101_010_101_101,
    0b111_001_010_100_111,
    0b111_101_101_101_111,
    0b101_101_111_001_001,
    0b111_001_010_010_010,
    0b111_001_001_001_111,
    0b111_010_010_010_111,
    0b100_100_110_100_100,
    0b111_101_111_100_100,
];

struct Frame {
    cx: f32,
    cy: f32,
    size: f32,
    cs: f32,
    sn: f32,
    flip: f32,
}

impl Frame {
    fn at(&self, u: f32, v: f32) -> (f32, f32) {
        let u = u * self.flip;
        (
            self.cx + self.size * (u * self.cs - v * self.sn),
            self.cy + self.size * (u * self.sn + v * self.cs),
        )
    }
}

fn ellipse(sh: &mut Shape, f: &Frame, c: (f32, f32), a: f32, b: f32, tilt: f32, group: u8) {
    let mut pts = [(0.0, 0.0); 28];
    let (st, ct) = tilt.sin_cos();
    for (i, p) in pts.iter_mut().enumerate() {
        let (s, co) = (i as f32 * TAU / 28.0).sin_cos();
        *p = f.at(c.0 + a * co * ct - b * s * st, c.1 + a * co * st + b * s * ct);
    }
    sh.poly(&pts, 0.0, group);
}

fn quad(sh: &mut Shape, f: &Frame, c: (f32, f32), hw: f32, hh: f32, r: f32, group: u8) {
    let (hw, hh) = ((hw - r).max(0.001), (hh - r).max(0.001));
    let pts = [
        f.at(c.0 - hw, c.1 - hh),
        f.at(c.0 + hw, c.1 - hh),
        f.at(c.0 + hw, c.1 + hh),
        f.at(c.0 - hw, c.1 + hh),
    ];
    sh.poly(&pts, r * f.size, group);
}

// far: how far, in pixels, shapes that enter from the frame edge extend behind themselves.
// face: +1 or -1 forces which way the shape faces along x, 0 leaves it to chance.
pub(crate) fn build_negative(
    kind: NegKind,
    rng: &mut Rng,
    cx: f32,
    cy: f32,
    size: f32,
    rot: f32,
    far: f32,
    face: f32,
    sh: &mut Shape,
) {
    let (sn, cs) = rot.sin_cos();
    let coin = if rng.chance(0.5) { -1.0 } else { 1.0 };
    let flip = if face == 0.0 { coin } else { face.signum() };
    // strokes thinner than this vanish between pixel centres
    let hair = 0.9 / size.max(1.0);
    let f = Frame { cx, cy, size, cs, sn, flip };
    let far = far / size.max(1.0);
    match kind {
        NegKind::Blob => {
            let n = 4 + rng.below(4);
            let (mut u, mut v) = (rng.range(-0.1, 0.1), rng.range(-0.1, 0.1));
            for i in 0..n {
                let r = rng.range(0.1, 0.2);
                sh.cone(f.at(u, v), f.at(u, v), r * size, r * size, i as u8);
                let a = rng.range(0.0, TAU);
                let step = rng.range(0.12, 0.2);
                u = (u + step * a.cos()).clamp(-0.28, 0.28);
                v = (v + step * a.sin()).clamp(-0.28, 0.28);
            }
            sh.k = 0.16 * size;
        }
        NegKind::Ellipse => {
            let a = rng.range(0.3, 0.5);
            let b = a * rng.range(0.3, 0.92);
            ellipse(sh, &f, (0.0, 0.0), a, b, 0.0, 0);
        }
        NegKind::Box => {
            let hw = rng.range(0.22, 0.48);
            let hh = hw * rng.range(0.35, 1.0);
            let r = if rng.chance(0.5) { rng.range(0.0, 0.08) } else { 0.0 };
            quad(sh, &f, (0.0, 0.0), hw, hh, r, 0);
        }
        NegKind::Bar => {
            let hh = rng.range(0.02, 0.07).max(hair);
            if rng.chance(0.5) {
                // a pole that crosses the whole frame
                quad(sh, &f, (0.0, 0.0), far, hh, 0.0, 0);
            } else if rng.chance(0.5) {
                quad(sh, &f, (-0.5 * far + 0.3, 0.0), 0.5 * far, hh, 0.0, 0);
            } else {
                quad(sh, &f, (0.0, 0.0), rng.range(0.3, 0.6), hh, 0.0, 0);
            }
        }
        NegKind::Polygon => {
            let n = 3 + rng.below(6) as usize;
            let mut pts = [(0.0, 0.0); 8];
            let a0 = rng.range(0.0, TAU);
            for (i, p) in pts.iter_mut().take(n).enumerate() {
                let a = a0 + (i as f32 + rng.range(-0.3, 0.3)) * TAU / n as f32;
                let r = rng.range(0.24, 0.5);
                *p = f.at(r * a.cos(), r * a.sin());
            }
            sh.poly(&pts[..n], 0.0, 0);
        }
        NegKind::Arm => {
            let r = rng.range(0.09, 0.22);
            let grow = rng.range(1.0, 1.35);
            let bend = if rng.chance(0.35) { rng.range(-0.3, 0.3) } else { 0.0 };
            let elbow = (-rng.range(0.9, 1.6), bend);
            let tip = (0.3, 0.0);
            if rng.chance(0.3) {
                // cut flat like a plank or a sleeve end
                let pts = [
                    f.at(tip.0, -r),
                    f.at(tip.0, r),
                    f.at(elbow.0, elbow.1 + r * grow),
                    f.at(elbow.0, elbow.1 - r * grow),
                ];
                sh.poly(&pts, 0.01 * size, 0);
            } else {
                sh.cone(f.at(tip.0 - r, 0.0), f.at(elbow.0, elbow.1), r * size, r * grow * size, 0);
            }
            let back = (elbow.0 - far, elbow.1 + bend * far);
            sh.cone(f.at(elbow.0, elbow.1), f.at(back.0, back.1), r * grow * size, r * grow * size, 0);
        }
        NegKind::Bust => {
            let hw = rng.range(0.14, 0.19);
            let hh = hw * rng.range(1.15, 1.4);
            let tilt = rng.range(-0.2, 0.2);
            let hx = rng.range(-0.03, 0.03);
            ellipse(sh, &f, (hx, -0.22), hw, hh, tilt, 0);
            let neck = hw * rng.range(0.55, 0.8);
            sh.cone(f.at(hx, -0.12), f.at(0.0, 0.1), neck * size, neck * 1.2 * size, 1);
            let sw = rng.range(0.38, 0.52);
            let drop = rng.range(0.03, 0.12);
            let pts = [
                f.at(-0.08, 0.1),
                f.at(0.08, 0.1),
                f.at(0.75 * sw, 0.13 + 0.6 * drop),
                f.at(sw, 0.24 + drop),
                f.at(sw + 0.04, far),
                f.at(-sw - 0.04, far),
                f.at(-sw, 0.24 + drop),
                f.at(-0.75 * sw, 0.13 + 0.6 * drop),
            ];
            sh.poly(&pts, 0.07 * size, 2);
            sh.k = 0.05 * size;
        }
        NegKind::Ring => {
            let r = rng.range(0.25, 0.44);
            let t = rng.range(0.025, 0.09).max(hair);
            sh.ring(f.at(0.0, 0.0), r * size, t * size, 0);
        }
        NegKind::Scribble => {
            let n = 10 + rng.below(14);
            let r = rng.range(0.012, 0.035).max(hair) * size;
            let (mut u, mut v) = (rng.range(-0.35, 0.35), rng.range(-0.35, 0.35));
            let mut a = rng.range(0.0, TAU);
            for _ in 0..n {
                let step = rng.range(0.09, 0.17);
                a += 0.7 * rng.normal();
                let (mut nu, mut nv) = (u + step * a.cos(), v + step * a.sin());
                if nu * nu + nv * nv > 0.2 {
                    // turn back toward the middle instead of leaving the frame
                    a = (-v).atan2(-u) + rng.range(-0.6, 0.6);
                    nu = u + step * a.cos();
                    nv = v + step * a.sin();
                }
                sh.cone(f.at(u, v), f.at(nu, nv), r, r, 0);
                u = nu;
                v = nv;
            }
        }
        NegKind::Star => {
            let n = 4 + rng.below(5) as usize;
            let ro = rng.range(0.38, 0.5);
            let ri = ro * rng.range(0.3, 0.6);
            let mut pts = [(0.0, 0.0); 16];
            for (i, p) in pts.iter_mut().take(2 * n).enumerate() {
                let a = i as f32 * TAU / (2 * n) as f32;
                let r = if i % 2 == 0 { ro } else { ri };
                *p = f.at(r * a.cos(), r * a.sin());
            }
            sh.poly(&pts[..2 * n], 0.0, 0);
        }
        NegKind::Unicorn => {
            let mut pts = [(0.0, 0.0); 22];
            for (p, u) in pts.iter_mut().zip(UNICORN.iter()) {
                *p = f.at(u.0, u.1);
            }
            sh.poly(&pts, 0.0, 0);
        }
        NegKind::Crescent => {
            let r = rng.range(0.3, 0.48);
            let d = r * rng.range(0.25, 0.7);
            let r2 = r * rng.range(0.75, 1.05);
            sh.moon(f.at(0.0, 0.0), r * size, f.at(d, 0.0), r2 * size, 0);
        }
        NegKind::Text => {
            let n = 2 + rng.below(3) as usize;
            let cell = 0.92 / (4 * n - 1) as f32;
            let x0 = -0.46;
            let y0 = -2.5 * cell;
            // text is never mirrored
            let f = Frame { flip: 1.0, ..f };
            for g in 0..n {
                let bits = GLYPHS[rng.below(GLYPHS.len() as u32) as usize];
                let gx = x0 + g as f32 * 4.0 * cell;
                for row in 0..5 {
                    let line = (bits >> (12 - 3 * row)) & 7;
                    let mut col = 0;
                    while col < 3 {
                        if line & (4 >> col) == 0 {
                            col += 1;
                            continue;
                        }
                        let start = col;
                        while col < 3 && line & (4 >> col) != 0 {
                            col += 1;
                        }
                        let (a, b) = (gx + start as f32 * cell, gx + col as f32 * cell);
                        let top = y0 + row as f32 * cell;
                        // rows overlap a little so stacked cells leave no seam
                        let pts = [
                            f.at(a, top - 0.03 * cell),
                            f.at(b, top - 0.03 * cell),
                            f.at(b, top + 1.03 * cell),
                            f.at(a, top + 1.03 * cell),
                        ];
                        sh.poly(&pts, 0.0, 0);
                    }
                }
            }
        }
    }
}

pub fn render_negative(kind: NegKind, rng: &mut Rng, w: usize, h: usize, out: &mut [f32]) {
    let m = w.min(h) as f32;
    let size = m * rng.range(0.35, 0.8);
    let cx = 0.5 * w as f32 + m * rng.range(-0.15, 0.15);
    let cy = 0.5 * h as f32 + m * rng.range(-0.15, 0.15);
    let mut rot = rng.range(0.0, TAU);
    if kind == NegKind::Bust && rng.chance(0.7) {
        // people mostly stand upright in front of the lamp
        rot = 0.25 * rng.normal();
    }
    render_negative_at(kind, rng, cx, cy, size, rot, w, h, out);
}

// Same shapes with the centre, nominal diameter (pixels) and rotation chosen by the caller.
pub fn render_negative_at(
    kind: NegKind,
    rng: &mut Rng,
    cx: f32,
    cy: f32,
    size: f32,
    rot: f32,
    w: usize,
    h: usize,
    out: &mut [f32],
) {
    let mut sh = Shape::new();
    build_negative(kind, rng, cx, cy, size, rot, 2.0 * (w + h) as f32, 0.0, &mut sh);
    sh.raster(w, h, out, 1.0);
}

//! Plain shape drawing for tests, benchmarks and tooling. Not used by the pipeline.

/// Max-blends an antialiased capsule (segment a..b with radius r) into a coverage buffer.
pub fn capsule(buf: &mut [f32], w: usize, h: usize, ax: f32, ay: f32, bx: f32, by: f32, r: f32) {
    if buf.len() < w * h || w == 0 || h == 0 {
        return;
    }
    let x0 = (ax.min(bx) - r - 1.0).floor().max(0.0) as usize;
    let y0 = (ay.min(by) - r - 1.0).floor().max(0.0) as usize;
    let x1 = ((ax.max(bx) + r + 2.0).max(0.0) as usize).min(w);
    let y1 = ((ay.max(by) + r + 2.0).max(0.0) as usize).min(h);
    let (dx, dy) = (bx - ax, by - ay);
    let len2 = (dx * dx + dy * dy).max(1e-6);
    for y in y0..y1 {
        for x in x0..x1 {
            let (px, py) = (x as f32 + 0.5 - ax, y as f32 + 0.5 - ay);
            let t = ((px * dx + py * dy) / len2).clamp(0.0, 1.0);
            let (qx, qy) = (px - t * dx, py - t * dy);
            let d = (qx * qx + qy * qy).sqrt();
            let c = (r - d + 0.5).clamp(0.0, 1.0);
            let o = &mut buf[y * w + x];
            if c > *o {
                *o = c;
            }
        }
    }
}

/// Draws a simple hand: round palm, four fingers, a thumb and a forearm of `arm_len` palm widths.
/// `angle` is the direction the fingers point (0 = +x, y down). `ext` scales each finger, thumb first.
/// Returns the hand-only box (fingertips to wrist) as x0, y0, x1, y1.
pub fn hand(buf: &mut [f32], w: usize, h: usize, cx: f32, cy: f32, pw: f32, angle: f32, arm_len: f32, ext: [f32; 5]) -> [f32; 4] {
    let (c, s) = (angle.cos(), angle.sin());
    let at = |u: f32, v: f32| (cx + pw * (u * c - v * s), cy + pw * (u * s + v * c));
    let mut bb = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    let mut grow = |x: f32, y: f32, r: f32| {
        bb[0] = bb[0].min(x - r);
        bb[1] = bb[1].min(y - r);
        bb[2] = bb[2].max(x + r);
        bb[3] = bb[3].max(y + r);
    };
    // Palm: a fat capsule across the hand plus a second one toward the wrist.
    let (p0, p1) = (at(0.0, -0.08), at(0.0, 0.08));
    capsule(buf, w, h, p0.0, p0.1, p1.0, p1.1, 0.46 * pw);
    grow(p0.0, p0.1, 0.46 * pw);
    grow(p1.0, p1.1, 0.46 * pw);
    let (q0, q1) = (at(-0.42, 0.0), at(0.0, 0.0));
    capsule(buf, w, h, q0.0, q0.1, q1.0, q1.1, 0.38 * pw);
    grow(q0.0, q0.1, 0.36 * pw);
    let lens = [0.78, 0.92, 0.84, 0.62];
    for k in 0..4 {
        let v = -0.36 + 0.24 * k as f32;
        let e = ext[k + 1].clamp(0.0, 1.0);
        let base = at(0.30, v);
        let fan = (k as f32 - 1.5) * 0.10;
        let tip = at(0.38 + lens[k] * e, v + fan * lens[k] * e * 2.0);
        capsule(buf, w, h, base.0, base.1, tip.0, tip.1, 0.105 * pw);
        grow(tip.0, tip.1, 0.105 * pw);
    }
    let e = ext[0].clamp(0.0, 1.0);
    let tb = at(-0.10, -0.34);
    let tt = at(-0.10 + 0.42 * e, -0.40 - 0.50 * e);
    capsule(buf, w, h, tb.0, tb.1, tt.0, tt.1, 0.12 * pw);
    grow(tt.0, tt.1, 0.12 * pw);
    if arm_len > 0.0 {
        let a0 = at(-0.5, 0.0);
        let a1 = at(-0.5 - arm_len, 0.0);
        capsule(buf, w, h, a0.0, a0.1, a1.0, a1.1, 0.32 * pw);
    }
    bb
}

/// Turns shadow coverage into an RGBA frame: backdrop luma from `light(x, y)`, shadow luma `dark`.
pub fn to_rgba(cov: &[f32], w: usize, h: usize, dark: u8, light: impl Fn(usize, usize) -> u8, out: &mut [u8]) {
    if cov.len() < w * h || out.len() < w * h * 4 {
        return;
    }
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            let l = light(x, y) as f32;
            let v = (l + (dark as f32 - l) * cov[i].clamp(0.0, 1.0)).round().clamp(0.0, 255.0) as u8;
            out[i * 4] = v;
            out[i * 4 + 1] = v;
            out[i * 4 + 2] = v;
            out[i * 4 + 3] = 255;
        }
    }
}

/// Intersection over union of two x0, y0, x1, y1 boxes.
pub fn iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let iw = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0);
    let ih = (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let inter = iw * ih;
    let ua = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0) + (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0) - inter;
    if ua <= 0.0 {
        0.0
    } else {
        inter / ua
    }
}

/// Small deterministic generator for test noise.
pub struct Lcg(pub u32);

impl Lcg {
    pub fn next(&mut self) -> u32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        self.0 >> 8
    }
    /// Uniform in [-1, 1).
    pub fn signed(&mut self) -> f32 {
        (self.next() & 0xffff) as f32 / 32768.0 - 1.0
    }
}

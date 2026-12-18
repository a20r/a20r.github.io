//! Output frame: a lamp-lit disc on a dark wall with the shadow soft-thresholded in.

/// Channel headroom kept free in the static layers so grain can be added without clamping.
const HEADROOM: f32 = 8.0;
/// Half width of the soft shadow edge in normalised luminance.
pub const EDGE: f32 = 0.07;
/// How much of the real luminance variation shows in the lit area.
const TRACE: f32 = 0.35;
const NOISE_LEN: usize = 4096;

struct Palette {
    lit: [f32; 3],
    hot: [f32; 3],
    shadow: [f32; 3],
    surround: [f32; 3],
}

const PALETTES: [Palette; 2] = [
    Palette { lit: [207.0, 224.0, 242.0], hot: [226.0, 238.0, 250.0], shadow: [7.0, 10.0, 15.0], surround: [26.0, 33.0, 43.0] },
    Palette { lit: [246.0, 177.0, 102.0], hot: [255.0, 217.0, 160.0], shadow: [20.0, 10.0, 5.0], surround: [29.0, 18.0, 10.0] },
];

fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    if b <= a {
        return if x >= b { 1.0 } else { 0.0 };
    }
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn pack(c: [f32; 3]) -> u32 {
    let q = |v: f32| v.round().clamp(0.0, 255.0) as u32;
    q(c[0]) | (q(c[1]) << 8) | (q(c[2]) << 16)
}

#[derive(Default)]
pub struct Renderer {
    w: usize,
    h: usize,
    radius: f32,
    palette: usize,
    grain: f32,
    dirty: bool,
    noise_dirty: bool,
    bg: Vec<u32>,
    diff: Vec<u32>,
    span: Vec<(u16, u16)>,
    ext: Vec<(u16, u16)>,
    noise: Vec<u32>,
    matte: [Vec<u8>; 5],
    vrow: Vec<u16>,
    gexp: Vec<u16>,
    rng: u32,
}

impl Renderer {
    pub fn resize(&mut self, w: usize, h: usize) {
        self.w = w;
        self.h = h;
        self.bg.clear();
        self.bg.resize(w * h, 0);
        self.diff.clear();
        self.diff.resize(w * h, 0);
        self.span.clear();
        self.span.resize(h, (0, 0));
        self.noise.clear();
        self.noise.resize(NOISE_LEN + w, 0);
        self.ext.clear();
        self.ext.resize(h, (0, 0));
        for r in self.matte.iter_mut() {
            r.clear();
            r.resize(w, 0);
        }
        self.vrow.clear();
        self.vrow.resize(w + 4, 0);
        self.gexp.clear();
        self.gexp.resize(w, 256);
        self.dirty = true;
        self.noise_dirty = true;
        if self.rng == 0 {
            self.rng = 0x9e37_79b9;
        }
    }

    /// `radius` in pixels, `palette` 0 or 1, `grain` 0..1.
    pub fn configure(&mut self, radius: f32, palette: usize, grain: f32) {
        let palette = palette.min(PALETTES.len() - 1);
        if radius != self.radius || palette != self.palette {
            self.radius = radius;
            self.palette = palette;
            self.dirty = true;
        }
        if grain != self.grain {
            self.grain = grain;
            self.noise_dirty = true;
        }
    }

    fn next(&mut self) -> u32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        x
    }

    fn rebuild_noise(&mut self) {
        let amp = (HEADROOM * self.grain.clamp(0.0, 1.0)).round() as i32;
        let mut s = 0x2545_f491u32;
        for o in self.noise.iter_mut() {
            s = s.wrapping_mul(1664525).wrapping_add(1013904223);
            let g = if amp > 0 { ((s >> 12) % (2 * amp as u32 + 1)) as i32 - amp } else { 0 };
            // Packed two's complement: adding it shifts all three channels by g.
            *o = (g as u32).wrapping_mul(0x0001_0101);
        }
        self.noise_dirty = false;
    }

    fn rebuild_static(&mut self) {
        let (w, h) = (self.w, self.h);
        let pal = &PALETTES[self.palette.min(PALETTES.len() - 1)];
        let (cx, cy) = (w as f32 * 0.5, h as f32 * 0.5);
        let r = self.radius.max(1.0);
        let pen = (0.0075 * r).max(0.75);
        let half_diag = (cx * cx + cy * cy).sqrt().max(1.0);
        let (lo, hi) = (HEADROOM, 255.0 - HEADROOM);
        for y in 0..h {
            let dy = y as f32 + 0.5 - cy;
            let (mut sx0, mut sx1) = (0usize, 0usize);
            for x in 0..w {
                let dx = x as f32 + 0.5 - cx;
                let d = (dx * dx + dy * dy).sqrt();
                let a = 1.0 - smoothstep(r - pen, r + pen, d);
                let rho = (d / r).min(1.2);
                let k = smoothstep(0.0, 1.0, rho);
                let fall = 1.0 - 0.24 * rho * rho;
                let vig = 1.0 - 0.5 * (d / half_diag) * (d / half_diag);
                let halo = if d > r - pen { 0.13 * (-(d - r).max(0.0) / (0.09 * r)).exp() } else { 0.0 };
                let mut bgc = [0f32; 3];
                let mut dfc = [0f32; 3];
                for c in 0..3 {
                    let lit = (pal.hot[c] + (pal.lit[c] - pal.hot[c]) * k) * fall;
                    let outside = pal.surround[c] * vig + pal.lit[c] * halo;
                    let b = (outside * (1.0 - a) + pal.shadow[c] * a).clamp(lo, hi);
                    let top = (outside * (1.0 - a) + lit * a).clamp(b, hi);
                    bgc[c] = b.round();
                    dfc[c] = (top - bgc[c]).max(0.0).floor();
                }
                self.bg[y * w + x] = pack(bgc);
                self.diff[y * w + x] = pack(dfc);
                if a > 0.0 {
                    if sx1 == 0 {
                        sx0 = x;
                    }
                    sx1 = x + 1;
                }
            }
            self.span[y] = (sx0.min(u16::MAX as usize) as u16, sx1.min(u16::MAX as usize) as u16);
        }
        // Columns of each matte row that the 5x5 blur of nearby output rows will read.
        for y in 0..h {
            let (mut a, mut b) = (usize::MAX, 0usize);
            for k in y.saturating_sub(2)..(y + 3).min(h) {
                let (x0, x1) = self.span[k];
                if x0 < x1 {
                    a = a.min(x0 as usize);
                    b = b.max(x1 as usize);
                }
            }
            self.ext[y] = if a < b { (a.saturating_sub(2) as u16, (b + 2).min(w) as u16) } else { (0, 0) };
        }
        self.dirty = false;
    }

    /// Renders into `out` (RGBA, w*h*4). `gain` is the Q8 gain map on the detection grid (`gw` x `gh`, factor `f`),
    /// `t` the shadow threshold in normalised luminance and `lamp` a 0..1 dimmer for the lit colour.
    pub fn render(&mut self, luma: &[u8], gain: &[u16], gw: usize, gh: usize, f: usize, t: f32, lamp: f32, out: &mut [u8]) {
        let (w, h) = (self.w, self.h);
        if w == 0 || h == 0 || luma.len() < w * h || out.len() < w * h * 4 || gw == 0 || gh == 0 || f == 0 || gain.len() < gw * gh {
            return;
        }
        if self.dirty {
            self.rebuild_static();
        }
        if self.noise_dirty {
            self.rebuild_noise();
        }

        // Light matte per normalised luma: soft threshold times a trace of the real luminance.
        let mut lut = [0u8; 256];
        let lamp = lamp.clamp(0.0, 1.0);
        for (i, m) in lut.iter_mut().enumerate() {
            let n = i as f32 / 255.0;
            let s = smoothstep(t - EDGE, t + EDGE, n);
            *m = (255.0 * lamp * s * (1.0 - TRACE * (1.0 - n)) + 0.5).clamp(0.0, 255.0) as u8;
        }

        let mut gy_loaded = usize::MAX;
        let mut loaded = [usize::MAX; 5];
        for y in 0..h {
            let off = (self.next() as usize) % NOISE_LEN;
            let row = y * w;
            let (sx0, sx1) = self.span[y];
            let (sx0, sx1) = (sx0 as usize, (sx1 as usize).min(w));
            let nz = &self.noise[off..off + w];
            let bg = &self.bg[row..row + w];
            let o = &mut out[row * 4..(row + w) * 4];
            if sx0 >= sx1 {
                for ((px, &b), &g) in o.chunks_exact_mut(4).zip(bg).zip(nz) {
                    px.copy_from_slice(&((b.wrapping_add(g) & 0x00ff_ffff) | 0xff00_0000).to_le_bytes());
                }
                continue;
            }
            // Matte rows are cached by slot = source row mod 5.
            let rows = [y.saturating_sub(2), y.saturating_sub(1), y, (y + 1).min(h - 1), (y + 2).min(h - 1)];
            for &ry in &rows {
                let slot = ry % 5;
                if loaded[slot] == ry {
                    continue;
                }
                loaded[slot] = ry;
                let gy = (ry / f).min(gh - 1);
                if gy != gy_loaded {
                    let grow = &gain[gy * gw..(gy + 1) * gw];
                    for (chunk, &g) in self.gexp.chunks_mut(f).zip(grow) {
                        chunk.fill(g);
                    }
                    let tail = (gw * f).min(w);
                    self.gexp[tail..].fill(grow[gw - 1]);
                    gy_loaded = gy;
                }
                let (e0, e1) = self.ext[ry];
                let (e0, e1) = (e0 as usize, (e1 as usize).min(w));
                if e0 >= e1 {
                    continue;
                }
                let src = &luma[ry * w + e0..ry * w + e1];
                let ge = &self.gexp[e0..e1];
                for ((m, &l), &g) in self.matte[slot][e0..e1].iter_mut().zip(src).zip(ge) {
                    *m = lut[((l as u32 * g as u32) >> 8).min(255) as usize];
                }
            }
            // Vertical 1-2-2-2-1 pass over the columns this row needs, stored with a two-entry pad on each side.
            let (v0, v1) = (sx0.saturating_sub(2), (sx1 + 2).min(w));
            {
                let r0 = &self.matte[rows[0] % 5][v0..v1];
                let r1 = &self.matte[rows[1] % 5][v0..v1];
                let r2 = &self.matte[rows[2] % 5][v0..v1];
                let r3 = &self.matte[rows[3] % 5][v0..v1];
                let r4 = &self.matte[rows[4] % 5][v0..v1];
                let dst = &mut self.vrow[v0 + 2..v1 + 2];
                for (i, d) in dst.iter_mut().enumerate() {
                    *d = r0[i] as u16 + 2 * (r1[i] as u16 + r2[i] as u16 + r3[i] as u16) + r4[i] as u16;
                }
            }
            if v0 == 0 {
                let e = self.vrow[2];
                self.vrow[0] = e;
                self.vrow[1] = e;
            }
            if v1 == w {
                let e = self.vrow[w + 1];
                self.vrow[w + 2] = e;
                self.vrow[w + 3] = e;
            }

            for ((px, &b), &g) in o[..sx0 * 4].chunks_exact_mut(4).zip(&bg[..sx0]).zip(&nz[..sx0]) {
                px.copy_from_slice(&((b.wrapping_add(g) & 0x00ff_ffff) | 0xff00_0000).to_le_bytes());
            }
            let df = &self.diff[row + sx0..row + sx1];
            let bgm = &bg[sx0..sx1];
            let nzm = &nz[sx0..sx1];
            // vr[i + k] is the vertical sum at column sx0 + i + k - 2.
            let vr = &self.vrow[sx0..sx1 + 4];
            for (i, px) in o[sx0 * 4..sx1 * 4].chunks_exact_mut(4).enumerate() {
                let hs = vr[i] as u32 + 2 * (vr[i + 1] as u32 + vr[i + 2] as u32 + vr[i + 3] as u32) + vr[i + 4] as u32;
                let m = ((hs * 1029) >> 16).min(256);
                let d = df[i];
                let rb = (((d & 0x00ff_00ff) * m) >> 8) & 0x00ff_00ff;
                let gg = (((d & 0x0000_ff00) * m) >> 8) & 0x0000_ff00;
                let c = bgm[i].wrapping_add(rb).wrapping_add(gg).wrapping_add(nzm[i]);
                px.copy_from_slice(&((c & 0x00ff_ffff) | 0xff00_0000).to_le_bytes());
            }
            for ((px, &b), &g) in o[sx1 * 4..].chunks_exact_mut(4).zip(&bg[sx1..]).zip(&nz[sx1..]) {
                px.copy_from_slice(&((b.wrapping_add(g) & 0x00ff_ffff) | 0xff00_0000).to_le_bytes());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn px(out: &[u8], w: usize, x: usize, y: usize) -> [u8; 4] {
        let i = (y * w + x) * 4;
        [out[i], out[i + 1], out[i + 2], out[i + 3]]
    }

    fn draw(palette: usize, grain: f32, luma_of: impl Fn(usize, usize) -> u8) -> (Vec<u8>, usize) {
        let (w, h, f) = (160usize, 160usize, 1usize);
        let mut r = Renderer::default();
        r.resize(w, h);
        r.configure(0.47 * w as f32, palette, grain);
        let luma: Vec<u8> = (0..w * h).map(|i| luma_of(i % w, i / w)).collect();
        let gain = vec![(255 * 256 / 220) as u16; w * h];
        let mut out = vec![0u8; w * h * 4];
        r.render(&luma, &gain, w, h, f, 0.5, 1.0, &mut out);
        (out, w)
    }

    #[test]
    fn lit_disc_dark_surround_opaque_alpha() {
        let (out, w) = draw(0, 0.0, |_, _| 220);
        let c = px(&out, w, 80, 80);
        assert!(c[0] > 200 && c[1] > 215 && c[2] > 230, "centre {c:?}");
        let edge = px(&out, w, 80 + 70, 80);
        assert!(edge[1] < c[1], "falloff toward the rim");
        assert!(edge[1] > 150);
        let corner = px(&out, w, 3, 3);
        assert!(corner[0] < 40 && corner[2] < 60, "corner {corner:?}");
        assert!(out.chunks_exact(4).all(|p| p[3] == 255));
    }

    #[test]
    fn shadow_is_dark_and_edge_is_soft() {
        let (out, w) = draw(0, 0.0, |x, _| if x < 80 { 20 } else { 220 });
        let dark = px(&out, w, 40, 80);
        let lit = px(&out, w, 120, 80);
        assert!(dark[0] <= 12 && dark[2] <= 20, "shadow {dark:?}");
        assert!(lit[1] > 190);
        let ramp: Vec<u8> = (76..84).map(|x| px(&out, w, x, 80)[1]).collect();
        assert!(ramp.windows(2).all(|p| p[1] >= p[0]), "edge ramp {ramp:?}");
        let mid = ramp.iter().filter(|&&v| v > dark[1] + 12 && v + 12 < lit[1]).count();
        assert!(mid >= 3, "soft edge needs intermediate pixels, ramp {ramp:?}");
    }

    #[test]
    fn amber_palette_is_warm() {
        let (out, w) = draw(1, 0.0, |_, _| 220);
        let c = px(&out, w, 80, 80);
        assert!(c[0] > 230 && c[0] > c[1] && c[1] > c[2] + 30, "centre {c:?}");
        let corner = px(&out, w, 2, 2);
        assert!(corner[0] >= corner[2], "surround {corner:?}");
    }

    #[test]
    fn grain_changes_every_frame_and_stays_small() {
        let (w, h) = (160usize, 160usize);
        let mut r = Renderer::default();
        r.resize(w, h);
        r.configure(0.47 * w as f32, 0, 1.0);
        let luma = vec![220u8; w * h];
        let gain = vec![(255 * 256 / 220) as u16; w * h];
        let mut a = vec![0u8; w * h * 4];
        let mut b = vec![0u8; w * h * 4];
        r.render(&luma, &gain, w, h, 1, 0.5, 1.0, &mut a);
        r.render(&luma, &gain, w, h, 1, 0.5, 1.0, &mut b);
        assert_ne!(a, b);
        let max = a.iter().zip(&b).map(|(x, y)| (*x as i32 - *y as i32).abs()).max().unwrap();
        assert!(max <= 2 * HEADROOM as i32, "max difference {max}");
        r.configure(0.47 * w as f32, 0, 0.0);
        r.render(&luma, &gain, w, h, 1, 0.5, 1.0, &mut a);
        r.render(&luma, &gain, w, h, 1, 0.5, 1.0, &mut b);
        assert_eq!(a, b);
    }

    #[test]
    fn lamp_dims_the_disc() {
        let (w, h) = (96usize, 96usize);
        let mut r = Renderer::default();
        r.resize(w, h);
        r.configure(0.47 * w as f32, 0, 0.0);
        let luma = vec![220u8; w * h];
        let gain = vec![(255 * 256 / 220) as u16; w * h];
        let mut out = vec![0u8; w * h * 4];
        r.render(&luma, &gain, w, h, 1, 0.5, 0.0, &mut out);
        let c = px(&out, w, 48, 48);
        assert!(c[1] < 20, "lamp off gives a dark disc, got {c:?}");
    }

    #[test]
    fn grid_factor_and_odd_sizes_are_safe() {
        let (w, h, f) = (101usize, 75usize, 2usize);
        let (gw, gh) = (w / f, h / f);
        let mut r = Renderer::default();
        r.resize(w, h);
        r.configure(0.47 * h as f32, 1, 0.5);
        let luma = vec![200u8; w * h];
        let gain = vec![300u16; gw * gh];
        let mut out = vec![0u8; w * h * 4];
        r.render(&luma, &gain, gw, gh, f, 0.5, 1.0, &mut out);
        assert!(out.chunks_exact(4).all(|p| p[3] == 255));
        let mut short = vec![0u8; 16];
        r.render(&luma, &gain, gw, gh, f, 0.5, 1.0, &mut short);
        assert_eq!(short, vec![0u8; 16]);
    }
}

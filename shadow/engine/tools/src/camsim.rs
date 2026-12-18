//! Camera-like frames from shadow coverage: uneven light, soft shadows, lens blur and sensor noise.

use umbra_synth::Rng;

/// Faintest shadow after local variation, as a fraction of the backdrop.
pub const SHADOW_MAX: f32 = 0.6;
const LAT: usize = 9;
const NOISE_LEN: usize = 1 << 16;

/// Photometric conditions of one frame.
#[derive(Clone, Copy, Debug)]
pub struct Look {
    /// Backdrop luma at the brightest point. Values above 255 clip like an overexposed lamp.
    pub base: f32,
    /// Relative drop of the light from one side of the frame to the other, 0..0.8.
    pub grad: f32,
    /// Direction of that drop, radians.
    pub grad_dir: f32,
    /// Relative falloff at half the short side away from the hot spot, 0..0.7.
    pub vignette: f32,
    /// Hot-spot offset from the frame centre, fractions of the short side.
    pub hot: (f32, f32),
    /// Shadow luma as a fraction of the local backdrop, 0.05 = hard black, 0.55 = faint.
    pub shadow: f32,
    /// Relative variation of the shadow level across the frame.
    pub shadow_var: f32,
    /// Gaussian sigma of the shadow edge in pixels.
    pub edge: f32,
    /// Gaussian sigma of the lens blur in pixels.
    pub lens: f32,
    /// Sensor noise sigma in luma units at mid grey.
    pub noise: f32,
    /// White balance gains.
    pub tint: [f32; 3],
    /// Radius of a real spotlight with a dark surround, fraction of the short side. 0 = the light fills the frame.
    pub spot: f32,
    /// Width of the spotlight edge, fraction of the short side.
    pub spot_soft: f32,
    /// Surround luma relative to `base`.
    pub ambient: f32,
    /// Relative amplitude of the wall texture.
    pub texture: f32,
}

impl Look {
    /// Even bright light, hard shadow, little noise.
    pub fn clean() -> Self {
        Look {
            base: 225.0,
            grad: 0.0,
            grad_dir: 0.0,
            vignette: 0.0,
            hot: (0.0, 0.0),
            shadow: 0.1,
            shadow_var: 0.0,
            edge: 0.8,
            lens: 0.5,
            noise: 1.5,
            tint: [1.0; 3],
            spot: 0.0,
            spot_soft: 0.05,
            ambient: 0.1,
            texture: 0.0,
        }
    }

    /// The spread of conditions the page is expected to meet.
    pub fn random(rng: &mut Rng) -> Self {
        let spot = if rng.chance(0.3) { rng.range(0.5, 0.72) } else { 0.0 };
        Look {
            base: rng.range(140.0, 300.0),
            grad: (0.2 * rng.normal()).abs().min(0.5),
            grad_dir: rng.range(0.0, core::f32::consts::TAU),
            vignette: rng.range(0.0, 0.45),
            hot: (0.12 * rng.normal().clamp(-2.0, 2.0), 0.12 * rng.normal().clamp(-2.0, 2.0)),
            shadow: rng.range(0.05, 0.55),
            shadow_var: rng.range(0.0, 0.25),
            edge: (0.5 + (1.2 * rng.normal()).abs()).min(4.0),
            lens: rng.range(0.4, 1.2),
            noise: (0.8 + (2.2 * rng.normal()).abs()).min(8.0),
            tint: [rng.range(0.92, 1.08), rng.range(0.96, 1.04), rng.range(0.92, 1.08)],
            spot,
            spot_soft: rng.range(0.02, 0.12),
            ambient: rng.range(0.03, 0.3),
            texture: rng.range(0.0, 0.04),
        }
    }
}

impl Look {
    /// Backdrop luma at a pixel before texture, shadow and noise.
    pub fn light(&self, x: f32, y: f32, w: usize, h: usize) -> f32 {
        let m = w.min(h) as f32;
        let (fx, fy) = (x / w as f32, y / h as f32);
        let g = (0.5 + (fx - 0.5) * self.grad_dir.cos() + (fy - 0.5) * self.grad_dir.sin()).clamp(0.0, 1.0);
        let (hx, hy) = ((x - 0.5 * w as f32) / m - self.hot.0, (y - 0.5 * h as f32) / m - self.hot.1);
        let rho2 = (hx * hx + hy * hy) / 0.25;
        let mut l = self.base * (1.0 - self.grad * g).max(0.1) * (1.0 - self.vignette * rho2).max(0.15);
        if self.spot > 0.0 {
            let amb = (self.ambient * self.base).min(l);
            let s = 1.0 - smooth(((hx * hx + hy * hy).sqrt() - self.spot + self.spot_soft) / (2.0 * self.spot_soft).max(1e-3));
            l = amb + (l - amb) * s;
        }
        l
    }
}

/// Scratch buffers and a noise table for `compose`.
pub struct Composer {
    a: Vec<f32>,
    b: Vec<f32>,
    lum: Vec<f32>,
    kern: Vec<f32>,
    noise: Vec<f32>,
}

fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Value noise on a coarse lattice, roughly in -1..1.
struct Lattice([f32; LAT * LAT]);

impl Lattice {
    fn new(rng: &mut Rng) -> Self {
        let mut l = [0f32; LAT * LAT];
        for v in l.iter_mut() {
            *v = rng.range(-1.0, 1.0);
        }
        Lattice(l)
    }

    fn at(&self, u: f32, v: f32) -> f32 {
        let (x, y) = (u.clamp(0.0, 1.0) * (LAT - 1) as f32, v.clamp(0.0, 1.0) * (LAT - 1) as f32);
        let (i, j) = ((x as usize).min(LAT - 2), (y as usize).min(LAT - 2));
        let (fx, fy) = (smooth(x - i as f32), smooth(y - j as f32));
        let g = |a: usize, b: usize| self.0[b * LAT + a];
        let top = g(i, j) + (g(i + 1, j) - g(i, j)) * fx;
        let bot = g(i, j + 1) + (g(i + 1, j + 1) - g(i, j + 1)) * fx;
        top + (bot - top) * fy
    }
}

impl Composer {
    pub fn new(seed: u64) -> Self {
        let mut rng = Rng::new(seed ^ 0xC0FFEE);
        Composer { a: Vec::new(), b: Vec::new(), lum: Vec::new(), kern: Vec::new(), noise: (0..NOISE_LEN).map(|_| rng.normal()).collect() }
    }

    fn blur(&mut self, which: u8, w: usize, h: usize, sigma: f32) {
        if sigma < 0.2 {
            return;
        }
        let r = ((3.0 * sigma).ceil() as usize).max(1);
        self.kern.clear();
        let mut sum = 0.0;
        for k in 0..=2 * r {
            let d = k as f32 - r as f32;
            let v = (-0.5 * d * d / (sigma * sigma)).exp();
            self.kern.push(v);
            sum += v;
        }
        for v in self.kern.iter_mut() {
            *v /= sum;
        }
        let src = if which == 0 { &mut self.a } else { &mut self.lum };
        let tmp = &mut self.b;
        for y in 0..h {
            let row = &src[y * w..(y + 1) * w];
            for x in 0..w {
                let mut s = 0.0;
                for (k, &kv) in self.kern.iter().enumerate() {
                    let xx = (x + k).saturating_sub(r).min(w - 1);
                    s += kv * row[xx];
                }
                tmp[y * w + x] = s;
            }
        }
        for y in 0..h {
            for x in 0..w {
                let mut s = 0.0;
                for (k, &kv) in self.kern.iter().enumerate() {
                    let yy = (y + k).saturating_sub(r).min(h - 1);
                    s += kv * tmp[yy * w + x];
                }
                src[y * w + x] = s;
            }
        }
    }

    /// Renders shadow coverage `cov` (0 = lit, 1 = shadow) into an RGBA frame as a camera would see it.
    pub fn compose(&mut self, cov: &[f32], w: usize, h: usize, look: &Look, rng: &mut Rng, out: &mut [u8]) {
        let n = w * h;
        if cov.len() < n || out.len() < n * 4 || n == 0 {
            return;
        }
        for b in [&mut self.a, &mut self.b, &mut self.lum] {
            b.clear();
            b.resize(n, 0.0);
        }
        self.a.copy_from_slice(&cov[..n]);
        self.blur(0, w, h, look.edge);

        let tex = Lattice::new(rng);
        let var = Lattice::new(rng);
        for y in 0..h {
            let fy = (y as f32 + 0.5) / h as f32;
            for x in 0..w {
                let fx = (x as f32 + 0.5) / w as f32;
                let l = look.light(x as f32 + 0.5, y as f32 + 0.5, w, h) * (1.0 + look.texture * tex.at(fx, fy));
                let sh = (look.shadow * (1.0 + look.shadow_var * var.at(fx, fy))).clamp(0.02, SHADOW_MAX);
                let c = self.a[y * w + x].clamp(0.0, 1.0);
                self.lum[y * w + x] = l * (1.0 - c * (1.0 - sh));
            }
        }
        self.blur(1, w, h, look.lens);

        for y in 0..h {
            let mut k = rng.next_u32() as usize;
            for x in 0..w {
                let v = self.lum[y * w + x];
                // Shot noise grows with the signal, read noise keeps dark areas from being clean.
                let sigma = look.noise * (0.35 + 0.65 * (v.clamp(0.0, 255.0) / 128.0).sqrt());
                let o = &mut out[(y * w + x) * 4..(y * w + x) * 4 + 4];
                for ch in 0..3 {
                    k = (k + 1) & (NOISE_LEN - 1);
                    o[ch] = (v * look.tint[ch] + sigma * self.noise[k]).round().clamp(0.0, 255.0) as u8;
                }
                o[3] = 255;
            }
        }
    }
}

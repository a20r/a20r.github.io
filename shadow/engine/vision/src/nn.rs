//! Hand classifier: a small convolutional network over the CROP x CROP silhouette, weights compiled into the crate.

use crate::CROP;
use std::cell::RefCell;
use std::sync::OnceLock;

const N: usize = CROP * CROP;
const MAGIC: &[u8; 4] = b"UMBN";
const VERSION: u32 = 1;
/// Number of info floats in the weight file header.
pub const INFO_LEN: usize = 8;
const MAX_LAYERS: usize = 8;
const MAX_CH: usize = 128;
/// Largest padded activation a layer may read: 16 channels at 24 x 24.
const ACT_LEN: usize = 16 * 26 * 26;
/// Largest convolution output: 16 channels at 48 x 48, rows kept at the padded stride.
const TMP_LEN: usize = 16 * 48 * 50;

static WEIGHTS: &[u8] = include_bytes!("../weights/hand.bin");
static EMBEDDED: OnceLock<Net> = OnceLock::new();

struct Scratch {
    a: [f32; ACT_LEN],
    b: [f32; ACT_LEN],
    t: [f32; TMP_LEN],
}

thread_local! {
    // Zeroed static storage per thread, so a forward pass never touches the heap.
    static SCRATCH: RefCell<Scratch> = const { RefCell::new(Scratch { a: [0.0; ACT_LEN], b: [0.0; ACT_LEN], t: [0.0; TMP_LEN] }) };
}

struct Layer {
    cin: usize,
    cout: usize,
    /// Side of the square map this layer reads and writes.
    side: usize,
    pool: bool,
    /// cout * cin * 9, batch norm folded in.
    w: Vec<f32>,
    b: Vec<f32>,
}

pub struct Net {
    layers: Vec<Layer>,
    fc_w: Vec<f32>,
    fc_b: f32,
    inv_temperature: f32,
    info: [f32; INFO_LEN],
    params: usize,
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn u32(&mut self) -> Result<u32, &'static str> {
        let s = self.b.get(self.at..self.at + 4).ok_or("weight file is truncated")?;
        self.at += 4;
        Ok(u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
    }

    fn f32(&mut self) -> Result<f32, &'static str> {
        let v = f32::from_bits(self.u32()?);
        if v.is_finite() {
            Ok(v)
        } else {
            Err("weight file holds a value that is not finite")
        }
    }

    fn floats(&mut self, n: usize) -> Result<Vec<f32>, &'static str> {
        if self.b.len().saturating_sub(self.at) < n * 4 {
            return Err("weight file is truncated");
        }
        let mut v = Vec::with_capacity(n);
        for _ in 0..n {
            v.push(self.f32()?);
        }
        Ok(v)
    }
}

impl Net {
    /// Parsed once from the weight file compiled into the crate. A file that fails to parse gives a net that scores 0.
    pub fn embedded() -> &'static Net {
        EMBEDDED.get_or_init(|| Net::from_bytes(WEIGHTS).unwrap_or_else(|_| Net::empty()))
    }

    fn empty() -> Net {
        Net { layers: Vec::new(), fc_w: Vec::new(), fc_b: 0.0, inv_temperature: 1.0, info: [0.0; INFO_LEN], params: 0 }
    }

    pub fn from_bytes(b: &[u8]) -> Result<Net, &'static str> {
        if b.len() < 4 || &b[..4] != MAGIC {
            return Err("not a hand network weight file");
        }
        let mut r = Reader { b, at: 4 };
        if r.u32()? != VERSION {
            return Err("unknown weight file version");
        }
        if r.u32()? as usize != CROP {
            return Err("network input size does not match the crop");
        }
        let n = r.u32()? as usize;
        if n == 0 || n > MAX_LAYERS {
            return Err("unsupported layer count");
        }
        let temperature = r.f32()?;
        if temperature <= 0.0 {
            return Err("temperature must be positive");
        }
        let mut info = [0f32; INFO_LEN];
        for v in info.iter_mut() {
            *v = r.f32()?;
        }
        let mut shapes = [(0usize, 0usize, false); MAX_LAYERS];
        let (mut side, mut cin) = (CROP, 1usize);
        for s in shapes.iter_mut().take(n) {
            let (ci, co, pool) = (r.u32()? as usize, r.u32()? as usize, r.u32()?);
            if ci != cin || co == 0 || co > MAX_CH || pool > 1 {
                return Err("layer shapes do not chain");
            }
            if ci * (side + 2) * (side + 2) > ACT_LEN || co * side * (side + 2) > TMP_LEN {
                return Err("layer is too large for the scratch buffers");
            }
            if pool == 1 && (side % 2 != 0 || side < 2) {
                return Err("cannot pool an odd map");
            }
            *s = (ci, co, pool == 1);
            cin = co;
            side = if pool == 1 { side / 2 } else { side };
        }
        if shapes[n - 1].2 {
            // The last map goes straight into the global average, as in the training code.
            return Err("the last layer cannot pool");
        }
        if r.u32()? as usize != cin {
            return Err("linear layer does not match the last convolution");
        }
        let mut layers = Vec::with_capacity(n);
        let mut params = cin + 1;
        side = CROP;
        for &(ci, co, pool) in shapes.iter().take(n) {
            let w = r.floats(co * ci * 9)?;
            let bias = r.floats(co)?;
            params += co * ci * 9 + co;
            layers.push(Layer { cin: ci, cout: co, side, pool, w, b: bias });
            side = if pool { side / 2 } else { side };
        }
        let fc_w = r.floats(cin)?;
        let fc_b = r.f32()?;
        if r.at != b.len() {
            return Err("weight file has trailing bytes");
        }
        Ok(Net { layers, fc_w, fc_b, inv_temperature: 1.0 / temperature, info, params })
    }

    /// True when trained weights are loaded.
    pub fn is_trained(&self) -> bool {
        !self.layers.is_empty()
    }

    /// Weights and biases after folding batch norm.
    pub fn param_count(&self) -> usize {
        self.params
    }

    /// Training set sizes and held-out results stored by the export script.
    pub fn info(&self) -> &[f32; INFO_LEN] {
        &self.info
    }

    /// `crop` is CROP*CROP, 1 = shadow. Returns the calibrated probability that the shape is a hand.
    pub fn hand_prob(&self, crop: &[f32]) -> f32 {
        if crop.len() < N || self.layers.is_empty() {
            return 0.0;
        }
        SCRATCH.with(|s| match s.try_borrow_mut() {
            Ok(mut s) => self.forward(&crop[..N], &mut s),
            Err(_) => 0.0,
        })
    }

    fn forward(&self, crop: &[f32], s: &mut Scratch) -> f32 {
        let Scratch { a, b, t } = s;
        let (mut src, mut dst) = (&mut a[..], &mut b[..]);
        let stride = CROP + 2;
        src[..stride * stride].fill(0.0);
        for y in 0..CROP {
            src[(y + 1) * stride + 1..(y + 1) * stride + 1 + CROP].copy_from_slice(&crop[y * CROP..(y + 1) * CROP]);
        }
        let mut feat = [0f32; MAX_CH];
        let last = self.layers.len() - 1;
        for (li, l) in self.layers.iter().enumerate() {
            let side = l.side;
            let stride = side + 2;
            let plane = stride * stride;
            let tplane = side * stride;
            // One flat run covers every output pixel. The two pad columns in it collect values nobody reads.
            let span = tplane - 2;
            for oc in 0..l.cout {
                let out = &mut t[oc * tplane..oc * tplane + span];
                out.fill(l.b[oc]);
                for ic in 0..l.cin {
                    let inp = &src[ic * plane..(ic + 1) * plane];
                    let w = &l.w[(oc * l.cin + ic) * 9..(oc * l.cin + ic) * 9 + 9];
                    for ky in 0..3 {
                        let (w0, w1, w2) = (w[ky * 3], w[ky * 3 + 1], w[ky * 3 + 2]);
                        let row = &inp[ky * stride..ky * stride + span + 2];
                        let (r0, r1, r2) = (&row[..span], &row[1..span + 1], &row[2..span + 2]);
                        for j in 0..span {
                            out[j] += w0 * r0[j] + w1 * r1[j] + w2 * r2[j];
                        }
                    }
                }
            }
            if li == last {
                // ReLU and global average in one pass.
                let inv = 1.0 / (side * side) as f32;
                for oc in 0..l.cout {
                    let mut sum = 0.0f32;
                    for y in 0..side {
                        for &v in &t[oc * tplane + y * stride..oc * tplane + y * stride + side] {
                            sum += v.max(0.0);
                        }
                    }
                    feat[oc] = sum * inv;
                }
            } else if l.pool {
                let ns = side / 2;
                let nstride = ns + 2;
                let nplane = nstride * nstride;
                dst[..l.cout * nplane].fill(0.0);
                for oc in 0..l.cout {
                    for y in 0..ns {
                        let top = &t[oc * tplane + 2 * y * stride..oc * tplane + 2 * y * stride + side];
                        let bot = &t[oc * tplane + (2 * y + 1) * stride..oc * tplane + (2 * y + 1) * stride + side];
                        let o = &mut dst[oc * nplane + (y + 1) * nstride + 1..oc * nplane + (y + 1) * nstride + 1 + ns];
                        for x in 0..ns {
                            o[x] = top[2 * x].max(top[2 * x + 1]).max(bot[2 * x]).max(bot[2 * x + 1]).max(0.0);
                        }
                    }
                }
                core::mem::swap(&mut src, &mut dst);
            } else {
                dst[..l.cout * plane].fill(0.0);
                for oc in 0..l.cout {
                    for y in 0..side {
                        let from = &t[oc * tplane + y * stride..oc * tplane + y * stride + side];
                        let o = &mut dst[oc * plane + (y + 1) * stride + 1..oc * plane + (y + 1) * stride + 1 + side];
                        for (o, &v) in o.iter_mut().zip(from) {
                            *o = v.max(0.0);
                        }
                    }
                }
                core::mem::swap(&mut src, &mut dst);
            }
        }
        let mut z = self.fc_b;
        for (w, f) in self.fc_w.iter().zip(feat.iter()) {
            z += w * f;
        }
        1.0 / (1.0 + (-z * self.inv_temperature).exp())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes;

    /// Weight file bytes for the given layers (cin, cout, pooled), weights from `gen`.
    fn file(layers: &[(u32, u32, u32)], temperature: f32, mut gen: impl FnMut() -> f32) -> Vec<u8> {
        let mut b = MAGIC.to_vec();
        for v in [VERSION, CROP as u32, layers.len() as u32] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        b.extend_from_slice(&temperature.to_le_bytes());
        for k in 0..INFO_LEN {
            b.extend_from_slice(&(k as f32).to_le_bytes());
        }
        for l in layers {
            for v in [l.0, l.1, l.2] {
                b.extend_from_slice(&v.to_le_bytes());
            }
        }
        let last = layers.last().map_or(1, |l| l.1);
        b.extend_from_slice(&last.to_le_bytes());
        for l in layers {
            for _ in 0..l.0 * l.1 * 9 + l.1 {
                b.extend_from_slice(&gen().to_le_bytes());
            }
        }
        for _ in 0..last + 1 {
            b.extend_from_slice(&gen().to_le_bytes());
        }
        b
    }

    fn noise(seed: u32) -> impl FnMut() -> f32 {
        let mut r = shapes::Lcg(seed);
        move || r.signed() * 0.4
    }

    /// Plain nested-loop forward pass over the same file, as an independent check of the fast one.
    fn reference(bytes: &[u8], layers: &[(u32, u32, u32)], crop: &[f32]) -> f32 {
        let f = |i: usize| f32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        let temperature = f(16);
        let mut at = 20 + 4 * INFO_LEN + 12 * layers.len() + 4;
        let mut side = CROP;
        let mut x: Vec<f32> = crop.to_vec();
        for &(ci, co, pool) in layers {
            let (ci, co) = (ci as usize, co as usize);
            let wat = at;
            let bat = at + co * ci * 9 * 4;
            at = bat + co * 4;
            let mut y = vec![0f32; co * side * side];
            for oc in 0..co {
                for py in 0..side {
                    for px in 0..side {
                        let mut acc = f(bat + oc * 4) as f64;
                        for ic in 0..ci {
                            for ky in 0..3 {
                                for kx in 0..3 {
                                    let (sy, sx) = (py as i32 + ky as i32 - 1, px as i32 + kx as i32 - 1);
                                    if sy >= 0 && sx >= 0 && (sy as usize) < side && (sx as usize) < side {
                                        acc += f(wat + (((oc * ci + ic) * 3 + ky) * 3 + kx) * 4) as f64 * x[ic * side * side + sy as usize * side + sx as usize] as f64;
                                    }
                                }
                            }
                        }
                        y[oc * side * side + py * side + px] = (acc as f32).max(0.0);
                    }
                }
            }
            if pool == 1 {
                let ns = side / 2;
                let mut p = vec![0f32; co * ns * ns];
                for oc in 0..co {
                    for py in 0..ns {
                        for px in 0..ns {
                            let g = |dy: usize, dx: usize| y[oc * side * side + (2 * py + dy) * side + 2 * px + dx];
                            p[oc * ns * ns + py * ns + px] = g(0, 0).max(g(0, 1)).max(g(1, 0)).max(g(1, 1));
                        }
                    }
                }
                x = p;
                side = ns;
            } else {
                x = y;
            }
        }
        let co = layers.last().unwrap().1 as usize;
        let mut z = f(at + co * 4) as f64;
        for oc in 0..co {
            let mean = x[oc * side * side..(oc + 1) * side * side].iter().map(|&v| v as f64).sum::<f64>() / (side * side) as f64;
            z += f(at + oc * 4) as f64 * mean;
        }
        (1.0 / (1.0 + (-z / temperature as f64).exp())) as f32
    }

    fn test_crop(seed: u32) -> Vec<f32> {
        let mut c = vec![0f32; N];
        shapes::hand(&mut c, CROP, CROP, 20.0, 26.0, 15.0, seed as f32, 0.0, [1.0; 5]);
        let mut r = shapes::Lcg(seed);
        for v in c.iter_mut() {
            *v = (*v + 0.2 * r.signed()).clamp(0.0, 1.0);
        }
        c
    }

    #[test]
    fn embedded_net_is_trained() {
        let net = Net::embedded();
        assert!(net.is_trained());
        assert!(Net::from_bytes(WEIGHTS).is_ok());
        assert!(net.param_count() > 10_000 && net.param_count() <= 150_000, "{} parameters", net.param_count());
        assert!(net.info()[0] > 0.0 && net.info()[1] > 0.0, "training set sizes are recorded");
    }

    #[test]
    fn bad_files_are_rejected() {
        let layers = [(1, 4, 1), (4, 6, 0)];
        let good = file(&layers, 1.5, noise(1));
        assert!(Net::from_bytes(&good).is_ok());
        assert!(Net::from_bytes(b"").is_err());
        assert!(Net::from_bytes(b"nope").is_err());
        assert!(Net::from_bytes(b"UMBH\0\0\0\0").is_err());
        assert!(Net::from_bytes(&good[..good.len() - 1]).is_err(), "truncated");
        assert!(Net::from_bytes(&good[..40]).is_err(), "header only");
        let mut long = good.clone();
        long.push(0);
        assert!(Net::from_bytes(&long).is_err(), "trailing byte");
        let mut v = good.clone();
        v[4] = 9;
        assert!(Net::from_bytes(&v).is_err(), "version");
        let mut v = good.clone();
        v[8] = 32;
        assert!(Net::from_bytes(&v).is_err(), "input size");
        let mut v = good.clone();
        v[16..20].copy_from_slice(&0f32.to_le_bytes());
        assert!(Net::from_bytes(&v).is_err(), "temperature");
        let mut v = good.clone();
        let n = v.len();
        v[n - 8..n - 4].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(Net::from_bytes(&v).is_err(), "not finite");
        assert!(Net::from_bytes(&file(&[(1, 4, 1), (5, 6, 0)], 1.0, noise(2))).is_err(), "channels do not chain");
        assert!(Net::from_bytes(&file(&[(1, 200, 1)], 1.0, || 0.0)).is_err(), "too wide");
        assert!(Net::from_bytes(&file(&[(1, 2, 1), (2, 2, 1), (2, 2, 1), (2, 2, 1), (2, 2, 1), (2, 2, 1)], 1.0, || 0.0)).is_err(), "odd map pooled");
        assert!(Net::from_bytes(&file(&[], 1.0, || 0.0)).is_err(), "no layers");
        assert!(Net::from_bytes(&file(&[(1, 4, 1), (4, 6, 1)], 1.0, noise(3))).is_err(), "last layer pooled");
    }

    #[test]
    fn identity_kernel_gives_the_mean() {
        // One 3x3 kernel with a single 1 in the middle: the feature is the mean of the crop.
        let mut k = 0;
        let bytes = file(&[(1, 1, 0)], 1.0, || {
            k += 1;
            match k {
                5 | 11 => 1.0,
                _ => 0.0,
            }
        });
        let net = Net::from_bytes(&bytes).unwrap();
        let crop = test_crop(3);
        let mean = crop.iter().sum::<f32>() / N as f32;
        let want = 1.0 / (1.0 + (-mean).exp());
        assert!((net.hand_prob(&crop) - want).abs() < 1e-6);
        assert_eq!(net.param_count(), 9 + 1 + 1 + 1);
    }

    #[test]
    fn fast_forward_matches_the_plain_loops() {
        for (seed, layers) in [
            (1u32, vec![(1u32, 5u32, 1u32), (5, 7, 1), (7, 9, 1), (9, 11, 1), (11, 13, 0)]),
            (2, vec![(1, 3, 0), (3, 4, 1), (4, 6, 0)]),
            (3, vec![(1, 16, 1), (16, 8, 0)]),
        ] {
            let bytes = file(&layers, 0.7 + seed as f32, noise(seed));
            let net = Net::from_bytes(&bytes).unwrap();
            for c in 0..4 {
                let crop = test_crop(seed * 10 + c);
                let (got, want) = (net.hand_prob(&crop), reference(&bytes, &layers, &crop));
                assert!((got - want).abs() < 2e-5, "seed {seed} crop {c}: {got} vs {want}");
            }
        }
    }

    #[test]
    fn scratch_does_not_leak_between_calls() {
        let net = Net::embedded();
        let (a, b) = (test_crop(5), test_crop(6));
        let (pa, pb) = (net.hand_prob(&a), net.hand_prob(&b));
        assert_eq!(net.hand_prob(&a), pa);
        assert_eq!(net.hand_prob(&vec![1f32; N]), net.hand_prob(&vec![1f32; N]));
        assert_eq!(net.hand_prob(&b), pb);
    }

    #[test]
    fn empty_and_short_crops_are_safe() {
        let net = Net::embedded();
        assert!(net.hand_prob(&vec![0f32; N]) < 0.2, "an empty crop is not a hand");
        assert_eq!(net.hand_prob(&[1.0; 10]), 0.0);
        let p = net.hand_prob(&vec![1f32; N]);
        assert!(p.is_finite() && p < 0.3, "full crop scores {p}");
    }

    #[test]
    fn open_hand_scores_high_and_plain_shapes_low() {
        let net = Net::embedded();
        for angle in [0.0f32, 1.0, 2.2, 3.5, 5.0] {
            let mut c = vec![0f32; N];
            shapes::hand(&mut c, CROP, CROP, 24.0 - 5.0 * angle.cos(), 24.0 - 5.0 * angle.sin(), 14.0, angle, 0.0, [1.0; 5]);
            let p = net.hand_prob(&c);
            assert!(p > 0.8, "open hand at angle {angle} scores {p}");
        }
        let mut c = vec![0f32; N];
        shapes::capsule(&mut c, CROP, CROP, 22.0, 24.0, 26.0, 24.0, 16.0);
        let p = net.hand_prob(&c);
        assert!(p < 0.2, "round blob scores {p}");
        let mut c = vec![0f32; N];
        for y in 10..38 {
            c[y * CROP + 6..y * CROP + 42].fill(1.0);
        }
        let p = net.hand_prob(&c);
        assert!(p < 0.2, "rectangle scores {p}");
    }
}

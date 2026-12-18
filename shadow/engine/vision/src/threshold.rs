//! Shadow threshold on normalised luma: Otsu restricted to a sane band, with sanity checks.

/// Band for the automatic threshold, in normalised luminance.
pub const T_MIN: f32 = 0.28;
pub const T_MAX: f32 = 0.80;
/// Used when the histogram has no believable shadow class.
pub const T_DEFAULT: f32 = 0.5;
/// Dark class below this fraction of the disc is ignored when picking a threshold.
pub const MIN_DARK_FRAC: f32 = 0.003;
/// Minimum distance between the class means for the split to be trusted.
pub const MIN_CONTRAST: f32 = 0.25;

#[derive(Clone, Copy, Debug, Default)]
pub struct Split {
    /// Threshold, normalised 0..1. Pixels strictly below are shadow.
    pub t: f32,
    /// Mean of the lit class minus mean of the dark class, 0..1.
    pub contrast: f32,
    /// Fraction of counted pixels in the dark class.
    pub dark_frac: f32,
    /// Mean of the lit class, 0..1.
    pub lit_mean: f32,
    /// False when the two classes are not well separated or the dark class is tiny.
    pub separable: bool,
}

/// Otsu over thresholds in `[T_MIN, T_MAX]` on a 256-bin histogram of normalised luma.
pub fn split(hist: &[u32; 256]) -> Split {
    let total: u64 = hist.iter().map(|&c| c as u64).sum();
    if total == 0 {
        return Split { t: T_DEFAULT, ..Split::default() };
    }
    let sum_all: u64 = hist.iter().enumerate().map(|(i, &c)| i as u64 * c as u64).sum();
    let lo = (T_MIN * 255.0).round() as usize;
    let hi = (T_MAX * 255.0).round() as usize;
    let (mut w0, mut s0) = (0u64, 0u64);
    for i in 0..lo {
        w0 += hist[i] as u64;
        s0 += i as u64 * hist[i] as u64;
    }
    // Best split so far: (first t, last t, variance, w0, s0). An empty valley gives a run of equal splits.
    let mut best = (lo, lo, -1.0f64, w0, s0);
    for t in lo..=hi {
        // Class 0 is every bin below t.
        let w1 = total - w0;
        if w0 > 0 && w1 > 0 {
            let m0 = s0 as f64 / w0 as f64;
            let m1 = (sum_all - s0) as f64 / w1 as f64;
            let var = w0 as f64 * w1 as f64 * (m1 - m0) * (m1 - m0);
            if var > best.2 {
                best = (t, t, var, w0, s0);
            } else if var == best.2 && w0 == best.3 {
                best.1 = t;
            }
        }
        w0 += hist[t] as u64;
        s0 += t as u64 * hist[t] as u64;
    }
    // The middle of the valley keeps the threshold away from both classes.
    let (t, var, w0, s0) = ((best.0 + best.1 + 1) / 2, best.2, best.3, best.4);
    let w1 = total - w0;
    let lit_mean = if w1 > 0 { (sum_all - s0) as f32 / w1 as f32 / 255.0 } else { 0.0 };
    if var < 0.0 || w0 == 0 || w1 == 0 {
        return Split { t: T_DEFAULT, contrast: 0.0, dark_frac: w0 as f32 / total as f32, lit_mean, separable: false };
    }
    let m0 = s0 as f32 / w0 as f32 / 255.0;
    let contrast = (lit_mean - m0).max(0.0);
    let dark_frac = w0 as f32 / total as f32;
    let separable = dark_frac >= MIN_DARK_FRAC && contrast >= MIN_CONTRAST;
    Split { t: if separable { t as f32 / 255.0 } else { T_DEFAULT }, contrast, dark_frac, lit_mean, separable }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bimodal_picks_the_valley() {
        let mut h = [0u32; 256];
        for i in 20..50 {
            h[i] = 100;
        }
        for i in 215..250 {
            h[i] = 600;
        }
        let s = split(&h);
        assert!(s.separable);
        assert!(s.t >= T_MIN && s.t <= T_MAX, "t {}", s.t);
        assert!(s.contrast > 0.6);
        assert!((s.dark_frac - 3000.0 / 24000.0).abs() < 1e-3);
        assert!(s.lit_mean > 0.85);
    }

    #[test]
    fn single_peak_is_not_separable() {
        let mut h = [0u32; 256];
        for i in 235..256 {
            h[i] = 1000;
        }
        let s = split(&h);
        assert!(!s.separable);
        assert_eq!(s.t, T_DEFAULT);
    }

    #[test]
    fn tiny_dark_class_is_ignored() {
        let mut h = [0u32; 256];
        h[10] = 5;
        h[240] = 100_000;
        let s = split(&h);
        assert!(!s.separable);
        assert_eq!(s.t, T_DEFAULT);
    }

    #[test]
    fn low_contrast_is_not_separable() {
        let mut h = [0u32; 256];
        for i in 150..170 {
            h[i] = 500;
        }
        for i in 190..210 {
            h[i] = 500;
        }
        let s = split(&h);
        assert!(!s.separable, "contrast {}", s.contrast);
    }

    #[test]
    fn empty_histogram_is_safe() {
        let s = split(&[0u32; 256]);
        assert!(!s.separable);
        assert_eq!(s.t, T_DEFAULT);
    }

    #[test]
    fn threshold_stays_in_band_for_extreme_classes() {
        let mut h = [0u32; 256];
        h[0] = 1000;
        h[255] = 1000;
        let s = split(&h);
        assert!(s.separable);
        assert!(s.t >= T_MIN - 1e-3 && s.t <= T_MAX + 1e-3);
    }
}

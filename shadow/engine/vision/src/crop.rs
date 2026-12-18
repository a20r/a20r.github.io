//! Classifier input: the hand region of one blob, squared up and area-resampled to CROP x CROP.

use crate::region::HandRegion;
use crate::CROP;

/// Margin added on each side of the hand box, as a fraction of its longer side.
pub const MARGIN: f32 = 0.08;

/// Square source window in grid pixels: left, top, side.
pub fn window(region: &HandRegion) -> (f32, f32, f32) {
    let bw = region.x1.saturating_sub(region.x0) as f32;
    let bh = region.y1.saturating_sub(region.y0) as f32;
    let side = (bw.max(bh) * (1.0 + 2.0 * MARGIN)).max(2.0);
    let cx = (region.x0 + region.x1) as f32 * 0.5;
    let cy = (region.y0 + region.y1) as f32 * 0.5;
    (cx - side * 0.5, cy - side * 0.5, side)
}

/// Fills `out` (CROP*CROP, 1 = shadow) from the pixels of `labels` that carry the region's label and lie inside it.
/// `prefix` is scratch space of at least `gw + 1` entries.
pub fn make(labels: &[u8], gw: usize, gh: usize, region: &HandRegion, prefix: &mut [f32], out: &mut [f32]) {
    if out.len() < CROP * CROP {
        return;
    }
    let out = &mut out[..CROP * CROP];
    out.fill(0.0);
    if labels.len() < gw * gh || prefix.len() < gw + 1 {
        return;
    }
    let (rx0, ry0) = (region.x0.min(gw), region.y0.min(gh));
    let (rx1, ry1) = (region.x1.min(gw), region.y1.min(gh));
    if rx0 >= rx1 || ry0 >= ry1 {
        return;
    }
    let (wx, wy, side) = window(region);
    let step = side / CROP as f32;
    // A footprint at least one source pixel wide gives linear interpolation when magnifying.
    let half = step.max(1.0) * 0.5;
    let mut lo = [0f32; CROP];
    let mut hi = [0f32; CROP];
    for i in 0..CROP {
        let c = (i as f32 + 0.5) * step;
        lo[i] = c - half;
        hi[i] = c + half;
    }
    let inv = 1.0 / (2.0 * half);
    let n = rx1 - rx0;
    let mut hrow = [0f32; CROP];
    for y in ry0..ry1 {
        let row = &labels[y * gw + rx0..y * gw + rx1];
        let mut acc = 0.0f32;
        prefix[0] = 0.0;
        for (k, &l) in row.iter().enumerate() {
            if l == region.label && region.contains(rx0 + k, y) {
                acc += 1.0;
            }
            prefix[k + 1] = acc;
        }
        if acc == 0.0 {
            continue;
        }
        let integral = |t: f32| -> f32 {
            let u = t - rx0 as f32;
            if u <= 0.0 {
                0.0
            } else if u >= n as f32 {
                acc
            } else {
                let k = u as usize;
                prefix[k] + (u - k as f32) * (prefix[k + 1] - prefix[k])
            }
        };
        for i in 0..CROP {
            hrow[i] = (integral(wx + hi[i]) - integral(wx + lo[i])) * inv;
        }
        let (ya, yb) = (y as f32 - wy, y as f32 + 1.0 - wy);
        for j in 0..CROP {
            let ov = yb.min(hi[j]) - ya.max(lo[j]);
            if ov <= 0.0 {
                continue;
            }
            let wgt = ov * inv;
            for (o, &hv) in out[j * CROP..(j + 1) * CROP].iter_mut().zip(hrow.iter()) {
                *o += wgt * hv;
            }
        }
    }
    for o in out.iter_mut() {
        *o = o.clamp(0.0, 1.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn region(x0: usize, y0: usize, x1: usize, y1: usize) -> HandRegion {
        HandRegion { label: 1, x0, y0, x1, y1, r: 1.0, ..HandRegion::default() }
    }

    fn rect_labels(gw: usize, gh: usize, x0: usize, y0: usize, x1: usize, y1: usize) -> Vec<u8> {
        let mut l = vec![0u8; gw * gh];
        for y in y0..y1 {
            for x in x0..x1 {
                l[y * gw + x] = 1;
            }
        }
        l
    }

    #[test]
    fn square_blob_fills_the_crop_minus_margin() {
        let (gw, gh) = (200, 200);
        let labels = rect_labels(gw, gh, 40, 60, 136, 156);
        let r = region(40, 60, 136, 156);
        let mut out = vec![0f32; CROP * CROP];
        let mut prefix = vec![0f32; gw + 1];
        make(&labels, gw, gh, &r, &mut prefix, &mut out);
        let sum: f32 = out.iter().sum();
        let want = (CROP * CROP) as f32 / ((1.0 + 2.0 * MARGIN) * (1.0 + 2.0 * MARGIN));
        assert!((sum - want).abs() / want < 0.01, "sum {sum}, want {want}");
        assert_eq!(out[0], 0.0);
        assert!(out[(CROP / 2) * CROP + CROP / 2] > 0.999);
        // Symmetric shape gives a symmetric crop.
        for j in 0..CROP {
            for i in 0..CROP / 2 {
                assert!((out[j * CROP + i] - out[j * CROP + CROP - 1 - i]).abs() < 1e-4);
            }
        }
    }

    #[test]
    fn wide_blob_is_centred_with_bands_above_and_below() {
        let (gw, gh) = (240, 240);
        let labels = rect_labels(gw, gh, 20, 100, 220, 140);
        let r = region(20, 100, 220, 140);
        let mut out = vec![0f32; CROP * CROP];
        let mut prefix = vec![0f32; gw + 1];
        make(&labels, gw, gh, &r, &mut prefix, &mut out);
        assert!(out[2 * CROP + 24] < 1e-6);
        assert!(out[45 * CROP + 24] < 1e-6);
        assert!(out[24 * CROP + 24] > 0.999);
        let rows: usize = (0..CROP).filter(|&j| out[j * CROP + 24] > 0.5).count();
        let want = 40.0 / (200.0 * (1.0 + 2.0 * MARGIN)) * CROP as f32;
        assert!((rows as f32 - want).abs() <= 1.0, "rows {rows}, want {want}");
    }

    #[test]
    fn small_blob_is_magnified_smoothly() {
        let (gw, gh) = (64, 64);
        let labels = rect_labels(gw, gh, 30, 30, 40, 40);
        let r = region(30, 30, 40, 40);
        let mut out = vec![0f32; CROP * CROP];
        let mut prefix = vec![0f32; gw + 1];
        make(&labels, gw, gh, &r, &mut prefix, &mut out);
        let mid = &out[24 * CROP..25 * CROP];
        assert!(mid[24] > 0.999);
        assert!(mid[0] < 1e-6);
        let partial = mid.iter().filter(|&&v| v > 0.02 && v < 0.98).count();
        assert!(partial >= 4, "edge should ramp over several crop pixels, got {partial}");
        for pair in mid[..24].windows(2) {
            assert!(pair[1] >= pair[0] - 1e-4);
        }
    }

    #[test]
    fn other_labels_and_cut_pixels_are_left_out() {
        let (gw, gh) = (100, 100);
        let mut labels = rect_labels(gw, gh, 20, 20, 60, 60);
        for y in 20..60 {
            for x in 62..80 {
                labels[y * gw + x] = 2;
            }
        }
        let r = region(20, 20, 60, 60);
        let mut out = vec![0f32; CROP * CROP];
        let mut prefix = vec![0f32; gw + 1];
        make(&labels, gw, gh, &r, &mut prefix, &mut out);
        assert!(out[24 * CROP + 47] < 1e-6);
        let sum: f32 = out.iter().sum();
        let want = (CROP * CROP) as f32 / ((1.0 + 2.0 * MARGIN) * (1.0 + 2.0 * MARGIN));
        assert!((sum - want).abs() / want < 0.02);
    }

    #[test]
    fn window_partly_off_grid_is_safe() {
        let (gw, gh) = (50, 50);
        let labels = rect_labels(gw, gh, 0, 0, 50, 10);
        let r = region(0, 0, 50, 10);
        let mut out = vec![0f32; CROP * CROP];
        let mut prefix = vec![0f32; gw + 1];
        make(&labels, gw, gh, &r, &mut prefix, &mut out);
        assert!(out.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0));
        assert!(out.iter().sum::<f32>() > 100.0);
        let mut short = vec![0f32; 4];
        make(&labels, gw, gh, &r, &mut prefix, &mut short);
        assert_eq!(short, vec![0f32; 4]);
    }
}

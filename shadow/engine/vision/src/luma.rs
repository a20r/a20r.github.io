//! Luma extraction and box downsampling.

/// Integer BT.601 luma. `out` holds one byte per RGBA pixel.
pub fn rgba_to_luma(rgba: &[u8], out: &mut [u8]) {
    for (px, o) in rgba.chunks_exact(4).zip(out.iter_mut()) {
        *o = ((77 * px[0] as u32 + 150 * px[1] as u32 + 29 * px[2] as u32 + 128) >> 8) as u8;
    }
}

/// Integer factor that puts the long side of the detection grid at 256 or less.
pub fn grid_factor(w: usize, h: usize) -> usize {
    let long = w.max(h).max(1);
    ((long + 255) / 256).max(1)
}

/// Box-downsamples `src` (stride `w`) by `f` into `dst` (`gw` x `gh`). `acc` needs `gw` entries.
pub fn box_down(src: &[u8], w: usize, f: usize, dst: &mut [u8], gw: usize, gh: usize, acc: &mut [u32]) {
    if f == 0 || gw == 0 || gh == 0 || gw * f > w || src.len() < gh * f * w || dst.len() < gw * gh || acc.len() < gw {
        return;
    }
    if f == 1 {
        for gy in 0..gh {
            dst[gy * gw..(gy + 1) * gw].copy_from_slice(&src[gy * w..gy * w + gw]);
        }
        return;
    }
    if f == 2 {
        for gy in 0..gh {
            let a = &src[(2 * gy) * w..(2 * gy) * w + 2 * gw];
            let b = &src[(2 * gy + 1) * w..(2 * gy + 1) * w + 2 * gw];
            let d = &mut dst[gy * gw..(gy + 1) * gw];
            for ((o, p), q) in d.iter_mut().zip(a.chunks_exact(2)).zip(b.chunks_exact(2)) {
                *o = ((p[0] as u32 + p[1] as u32 + q[0] as u32 + q[1] as u32 + 2) >> 2) as u8;
            }
        }
        return;
    }
    let n = (f * f) as u32;
    let recip = (1u32 << 16) / n + 1;
    let acc = &mut acc[..gw];
    for gy in 0..gh {
        acc.fill(0);
        for dy in 0..f {
            let row = &src[(gy * f + dy) * w..(gy * f + dy) * w + gw * f];
            for (a, c) in acc.iter_mut().zip(row.chunks_exact(f)) {
                let mut s = 0u32;
                for &v in c {
                    s += v as u32;
                }
                *a += s;
            }
        }
        let d = &mut dst[gy * gw..(gy + 1) * gw];
        for (o, &a) in d.iter_mut().zip(acc.iter()) {
            *o = (((a + n / 2) * recip) >> 16).min(255) as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn luma_weights() {
        let rgba = [255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 200, 30, 0];
        let mut out = [0u8; 6];
        rgba_to_luma(&rgba, &mut out);
        assert_eq!(out[0], 255);
        assert_eq!(out[1], 0);
        assert_eq!(out[2], 77);
        assert_eq!(out[3], 149);
        assert_eq!(out[4], 29);
        let want = (0.299 * 10.0 + 0.587 * 200.0 + 0.114 * 30.0f32).round() as i32;
        assert!((out[5] as i32 - want).abs() <= 1);
    }

    #[test]
    fn factor_keeps_long_side_in_band() {
        assert_eq!(grid_factor(160, 160), 1);
        assert_eq!(grid_factor(256, 200), 1);
        assert_eq!(grid_factor(480, 480), 2);
        assert_eq!(grid_factor(512, 384), 2);
        assert_eq!(grid_factor(720, 540), 3);
        for &(w, h) in &[(320usize, 240usize), (384, 384), (480, 360), (512, 512), (640, 480), (720, 720)] {
            let f = grid_factor(w, h);
            let long = w.max(h) / f;
            assert!((160..=256).contains(&long), "{w}x{h} gives {long}");
        }
    }

    #[test]
    fn box_average() {
        let w = 6;
        let src: Vec<u8> = (0..36).map(|i| (i * 7) as u8).collect();
        let mut dst = [0u8; 9];
        let mut acc = [0u32; 3];
        box_down(&src, w, 2, &mut dst, 3, 3, &mut acc);
        assert_eq!(dst[0], ((0 + 7 + 42 + 49 + 2) / 4) as u8);
        let mut dst3 = [0u8; 4];
        box_down(&src, w, 3, &mut dst3, 2, 2, &mut acc);
        let s: u32 = [0, 1, 2, 6, 7, 8, 12, 13, 14].iter().map(|&i| src[i] as u32).sum();
        assert_eq!(dst3[0], ((s as f32) / 9.0).round() as u8);
        let mut same = [0u8; 36];
        let mut acc6 = [0u32; 6];
        box_down(&src, w, 1, &mut same, 6, 6, &mut acc6);
        assert_eq!(&same[..], &src[..]);
    }

    #[test]
    fn box_down_rejects_bad_sizes() {
        let src = [1u8; 16];
        let mut dst = [9u8; 4];
        let mut acc = [0u32; 2];
        box_down(&src, 4, 4, &mut dst, 2, 2, &mut acc);
        assert_eq!(dst, [9; 4]);
    }
}

//! Binary morphology on 0/1 byte masks.

fn horiz(src: &[u8], dst: &mut [u8], w: usize, h: usize, or: bool) {
    for y in 0..h {
        let s = &src[y * w..(y + 1) * w];
        let d = &mut dst[y * w..(y + 1) * w];
        if w == 1 {
            d[0] = s[0];
            continue;
        }
        if or {
            d[0] = s[0] | s[1];
            d[w - 1] = s[w - 2] | s[w - 1];
            for ((o, a), (b, c)) in d[1..w - 1].iter_mut().zip(&s[..w - 2]).zip(s[1..w - 1].iter().zip(&s[2..])) {
                *o = *a | *b | *c;
            }
        } else {
            d[0] = s[0] & s[1];
            d[w - 1] = s[w - 2] & s[w - 1];
            for ((o, a), (b, c)) in d[1..w - 1].iter_mut().zip(&s[..w - 2]).zip(s[1..w - 1].iter().zip(&s[2..])) {
                *o = *a & *b & *c;
            }
        }
    }
}

fn vert(src: &[u8], dst: &mut [u8], w: usize, h: usize, or: bool) {
    for y in 0..h {
        let ym = y.saturating_sub(1);
        let yp = (y + 1).min(h - 1);
        let a = &src[ym * w..(ym + 1) * w];
        let b = &src[y * w..(y + 1) * w];
        let c = &src[yp * w..(yp + 1) * w];
        let d = &mut dst[y * w..(y + 1) * w];
        if or {
            for ((o, a), (b, c)) in d.iter_mut().zip(a).zip(b.iter().zip(c)) {
                *o = *a | *b | *c;
            }
        } else {
            for ((o, a), (b, c)) in d.iter_mut().zip(a).zip(b.iter().zip(c)) {
                *o = *a & *b & *c;
            }
        }
    }
}

fn ok(mask: &[u8], tmp: &[u8], w: usize, h: usize) -> bool {
    w > 0 && h > 0 && mask.len() >= w * h && tmp.len() >= w * h
}

/// 3x3 dilation in place. Pixels beyond the border count as 0.
pub fn dilate3(mask: &mut [u8], tmp: &mut [u8], w: usize, h: usize) {
    if !ok(mask, tmp, w, h) {
        return;
    }
    horiz(mask, tmp, w, h, true);
    vert(tmp, mask, w, h, true);
}

/// 3x3 erosion in place. Pixels beyond the border count as 1, so closing never eats the edge.
pub fn erode3(mask: &mut [u8], tmp: &mut [u8], w: usize, h: usize) {
    if !ok(mask, tmp, w, h) {
        return;
    }
    horiz(mask, tmp, w, h, false);
    vert(tmp, mask, w, h, false);
}

/// Closing with a (2r+1) square: fills pinholes and bridges gaps up to 2r pixels wide.
pub fn close(mask: &mut [u8], tmp: &mut [u8], w: usize, h: usize, r: usize) {
    for _ in 0..r {
        dilate3(mask, tmp, w, h);
    }
    for _ in 0..r {
        erode3(mask, tmp, w, h);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(m: &[u8]) -> usize {
        m.iter().filter(|&&v| v != 0).count()
    }

    #[test]
    fn dilate_then_erode_single_pixel() {
        let (w, h) = (9, 7);
        let mut m = vec![0u8; w * h];
        let mut t = vec![0u8; w * h];
        m[3 * w + 4] = 1;
        dilate3(&mut m, &mut t, w, h);
        assert_eq!(count(&m), 9);
        erode3(&mut m, &mut t, w, h);
        assert_eq!(count(&m), 1);
        assert_eq!(m[3 * w + 4], 1);
    }

    #[test]
    fn close_fills_pinhole_and_bridges_thin_gap() {
        let (w, h) = (24, 16);
        let mut m = vec![0u8; w * h];
        let mut t = vec![0u8; w * h];
        for y in 3..13 {
            for x in 2..22 {
                m[y * w + x] = 1;
            }
        }
        let before = count(&m);
        m[7 * w + 6] = 0;
        for y in 3..13 {
            m[y * w + 12] = 0;
            m[y * w + 13] = 0;
        }
        close(&mut m, &mut t, w, h, 1);
        assert_eq!(count(&m), before);
    }

    #[test]
    fn close_is_extensive_and_keeps_wide_gaps() {
        let (w, h) = (24, 12);
        let mut m = vec![0u8; w * h];
        let mut t = vec![0u8; w * h];
        for y in 0..12 {
            for x in 0..8 {
                m[y * w + x] = 1;
            }
            for x in 13..24 {
                m[y * w + x] = 1;
            }
        }
        let orig = m.clone();
        close(&mut m, &mut t, w, h, 1);
        for i in 0..w * h {
            assert!(m[i] >= orig[i]);
        }
        assert_eq!(m[5 * w + 10], 0);
    }

    #[test]
    fn short_buffers_are_ignored() {
        let mut m = vec![1u8; 4];
        let mut t = vec![0u8; 2];
        close(&mut m, &mut t, 2, 2, 1);
        assert_eq!(m, vec![1u8; 4]);
    }
}

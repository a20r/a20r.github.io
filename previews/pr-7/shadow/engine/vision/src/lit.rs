//! Effective lit region: the convex hull of the lit pixels in the disc. Darkness outside it is surround, not shadow.

use crate::disc::{Disc, RowSpan};

/// A row end counts as lit from the first run of this many lit pixels (single bright specks do not stretch the hull).
pub const LIT_RUN: usize = 3;
/// Width in grid pixels of the band along the hull edge that counts as touching it.
pub const HULL_BAND: u16 = 2;

const NONE: i32 = i32::MIN;

#[derive(Default)]
pub struct LitRegion {
    gw: usize,
    gh: usize,
    left: Vec<i32>,
    right: Vec<i32>,
    stack: Vec<(i32, i32)>,
    hl: Vec<f32>,
    hr: Vec<f32>,
    /// Row spans of the lit region in the same form as the disc, so the labeller and entry finder can use either.
    pub region: Disc,
    /// False when the lit region is the whole disc.
    pub cut: bool,
}

impl LitRegion {
    pub fn resize(&mut self, gw: usize, gh: usize) {
        self.gw = gw;
        self.gh = gh;
        for v in [&mut self.left, &mut self.right] {
            v.clear();
            v.resize(gh, NONE);
        }
        self.stack = Vec::with_capacity(gh + 1);
        for v in [&mut self.hl, &mut self.hr] {
            v.clear();
            v.resize(gh, 0.0);
        }
        self.region.rows.clear();
        self.region.rows.resize(gh, RowSpan::default());
    }

    /// Convex envelope of `pts` (row, x) on the side given by `sign` (+1 = left edge, -1 = right edge), written per row.
    fn envelope(stack: &mut Vec<(i32, i32)>, pts: &[i32], sign: i32, out: &mut [f32]) {
        stack.clear();
        for (y, &x) in pts.iter().enumerate() {
            if x == NONE {
                continue;
            }
            let p = (y as i32, x * sign);
            while stack.len() >= 2 {
                let (a, b) = (stack[stack.len() - 2], stack[stack.len() - 1]);
                // Keep b only if it lies strictly below the line from a to p.
                if (b.1 - a.1) as i64 * (p.0 - a.0) as i64 >= (p.1 - a.1) as i64 * (b.0 - a.0) as i64 {
                    stack.pop();
                } else {
                    break;
                }
            }
            stack.push(p);
        }
        for pair in stack.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let span = (b.0 - a.0).max(1) as f32;
            for y in a.0..=b.0 {
                out[y as usize] = sign as f32 * (a.1 as f32 + (b.1 - a.1) as f32 * (y - a.0) as f32 / span);
            }
        }
        if let [only] = stack[..] {
            out[only.0 as usize] = (sign * only.1) as f32;
        }
    }

    /// Builds the lit region from `mask` (1 = shadow, limited to the disc), clears the mask outside it and returns the shadow pixels left.
    pub fn update(&mut self, mask: &mut [u8], disc: &Disc) -> u32 {
        let (gw, gh) = (self.gw, self.gh);
        self.cut = false;
        self.region.gw = gw;
        self.region.gh = gh;
        if gw == 0 || gh == 0 || mask.len() < gw * gh || self.left.len() < gh || self.region.rows.len() < gh {
            return 0;
        }
        let (mut first, mut last) = (usize::MAX, 0usize);
        for y in 0..gh {
            let s = disc.span(y);
            let (x0, x1) = (s.x0 as usize, (s.x1 as usize).min(gw));
            self.left[y] = NONE;
            self.right[y] = NONE;
            if x0 >= x1 {
                continue;
            }
            let row = &mask[y * gw + x0..y * gw + x1];
            let need = LIT_RUN.min(row.len());
            let mut run = 0usize;
            for (i, &m) in row.iter().enumerate() {
                run = if m == 0 { run + 1 } else { 0 };
                if run >= need {
                    self.left[y] = (x0 + i + 1 - need) as i32;
                    break;
                }
            }
            if self.left[y] == NONE {
                continue;
            }
            run = 0;
            for (i, &m) in row.iter().enumerate().rev() {
                run = if m == 0 { run + 1 } else { 0 };
                if run >= need {
                    self.right[y] = (x0 + i + need - 1) as i32;
                    break;
                }
            }
            first = first.min(y);
            last = y;
        }

        let mut shadow = 0u32;
        let (mut area, mut sx, mut sy) = (0u32, 0f32, 0f32);
        if first == usize::MAX {
            // No light at all: nothing is a shadow.
            for y in 0..gh {
                let s = disc.span(y);
                mask[y * gw + (s.x0 as usize).min(gw)..y * gw + (s.x1 as usize).min(gw)].fill(0);
                self.region.rows[y] = RowSpan::default();
            }
            self.region.area = 0;
            self.cut = true;
            return 0;
        }
        Self::envelope(&mut self.stack, &self.left, 1, &mut self.hl);
        Self::envelope(&mut self.stack, &self.right, -1, &mut self.hr);

        for y in 0..gh {
            let s = disc.span(y);
            let mut o = RowSpan { x0: s.x0, x1: s.x0, ix0: s.x0, ix1: s.x0 };
            if s.x0 < s.x1 && y >= first && y <= last {
                let l = ((self.hl[y] - 1e-3).ceil().max(0.0) as u16).max(s.x0);
                let r = (((self.hr[y] + 1e-3).floor().max(-1.0) + 1.0) as u16).min(s.x1);
                if l < r {
                    o = RowSpan { x0: l, x1: r, ix0: s.ix0.max(l), ix1: s.ix1.min(r) };
                }
            }
            if o.x0 != s.x0 || o.x1 != s.x1 {
                self.cut = true;
                let row = &mut mask[y * gw..(y + 1) * gw];
                row[(s.x0 as usize).min(gw)..(o.x0 as usize).min(gw)].fill(0);
                row[(o.x1 as usize).min(gw)..(s.x1 as usize).min(gw)].fill(0);
            }
            self.region.rows[y] = o;
        }

        if self.cut {
            // Where the hull is tighter than the disc its own edge band counts as rim.
            for y in 0..gh {
                let mut o = self.region.rows[y];
                if o.x0 >= o.x1 {
                    continue;
                }
                let b = HULL_BAND as usize;
                for yy in y.saturating_sub(b)..=(y + b).min(gh - 1) {
                    let (n, d) = (self.region.rows[yy], disc.span(yy));
                    if d.x0 >= d.x1 {
                        continue;
                    }
                    if n.x0 >= n.x1 {
                        o.ix0 = o.x0;
                        o.ix1 = o.x0;
                        break;
                    }
                    if n.x0 > d.x0 {
                        o.ix0 = o.ix0.max(n.x0 + HULL_BAND);
                    }
                    if n.x1 < d.x1 {
                        o.ix1 = o.ix1.min(n.x1.saturating_sub(HULL_BAND));
                    }
                }
                o.ix0 = o.ix0.clamp(o.x0, o.x1);
                o.ix1 = o.ix1.clamp(o.ix0, o.x1);
                self.region.rows[y] = o;
            }
        }

        for y in 0..gh {
            let o = self.region.rows[y];
            if o.x0 >= o.x1 {
                continue;
            }
            let n = (o.x1 - o.x0) as u32;
            area += n;
            sx += n as f32 * 0.5 * (o.x0 + o.x1) as f32;
            sy += n as f32 * (y as f32 + 0.5);
            shadow += mask[y * gw + o.x0 as usize..y * gw + o.x1 as usize].iter().map(|&m| m as u32).sum::<u32>();
        }
        self.region.area = area;
        if self.cut && area > 0 {
            self.region.cx = sx / area as f32;
            self.region.cy = sy / area as f32;
            self.region.r = (area as f32 / core::f32::consts::PI).sqrt();
        } else {
            self.region.cx = disc.cx;
            self.region.cy = disc.cy;
            self.region.r = disc.r;
        }
        shadow
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup(gw: usize, gh: usize) -> (LitRegion, Disc) {
        let mut d = Disc::default();
        d.set(gw, gh, gw as f32 / 2.0, gh as f32 / 2.0, 0.47 * gw.min(gh) as f32);
        let mut l = LitRegion::default();
        l.resize(gw, gh);
        (l, d)
    }

    fn in_disc(d: &Disc, x: usize, y: usize) -> bool {
        let s = d.span(y);
        x >= s.x0 as usize && x < s.x1 as usize
    }

    #[test]
    fn full_light_leaves_the_disc_untouched() {
        let (mut l, d) = setup(200, 200);
        let mut mask = vec![0u8; 200 * 200];
        // A hand-like bar from the right rim to the middle.
        for y in 90..110 {
            for x in 100..200 {
                mask[y * 200 + x] = in_disc(&d, x, y) as u8;
            }
        }
        let before: u32 = mask.iter().map(|&m| m as u32).sum();
        let left = l.update(&mut mask, &d);
        assert!(before - left <= 20, "at most one pixel per row behind the chord may go: {before} -> {left}");
        for y in [20usize, 60, 140, 180] {
            assert_eq!(l.region.span(y), d.span(y), "row {y}");
        }
        // The bar still meets the rim band of the region.
        let s = l.region.span(100);
        assert!(s.ix1 < s.x1 && mask[100 * 200 + s.x1 as usize - 1] == 1);
    }

    #[test]
    fn dark_surround_is_cut_away_and_its_edge_becomes_the_rim() {
        let (mut l, d) = setup(200, 200);
        let mut mask = vec![0u8; 200 * 200];
        // Light only inside a smaller circle shifted left, plus a bar reaching in from the dark side.
        for y in 0..200 {
            for x in 0..200 {
                let (dx, dy) = (x as f32 - 80.0, y as f32 - 100.0);
                let lit = dx * dx + dy * dy < 70.0 * 70.0;
                let bar = y >= 92 && y < 108 && x >= 90;
                mask[y * 200 + x] = (in_disc(&d, x, y) && (!lit || bar)) as u8;
            }
        }
        let left = l.update(&mut mask, &d);
        assert!(l.cut);
        // What is left is the bar inside the lit circle, about 16 x 60 pixels.
        assert!(left > 700 && left < 1150, "shadow left {left}");
        assert_eq!(mask[100 * 200 + 185], 0, "surround pixel must be cleared");
        assert_eq!(mask[100 * 200 + 120], 1, "the bar stays");
        let s = l.region.span(100);
        assert!((s.x1 as i32 - 150).abs() <= 3, "right edge of the lit region at row 100: {}", s.x1);
        assert!(s.ix1 + HULL_BAND <= s.x1, "hull edge has a rim band");
        assert!(l.region.is_rim(s.x1 as usize - 1, 100));
        assert!((l.region.cx - 80.0).abs() < 8.0 && (l.region.cy - 100.0).abs() < 4.0, "centre {} {}", l.region.cx, l.region.cy);
        assert!(l.region.area < d.area * 3 / 4);
    }

    #[test]
    fn a_blob_inside_the_light_is_kept() {
        let (mut l, d) = setup(160, 160);
        let mut mask = vec![0u8; 160 * 160];
        for y in 60..100 {
            for x in 50..110 {
                mask[y * 160 + x] = 1;
            }
        }
        let left = l.update(&mut mask, &d);
        assert_eq!(left, 40 * 60);
        assert!(!l.cut);
        assert_eq!(l.region.area, d.area);
    }

    #[test]
    fn single_bright_specks_do_not_stretch_the_hull() {
        let (mut l, d) = setup(200, 200);
        let mut mask = vec![0u8; 200 * 200];
        for y in 0..200 {
            for x in 0..200 {
                mask[y * 200 + x] = (in_disc(&d, x, y) && x >= 120) as u8;
            }
        }
        mask[100 * 200 + 170] = 0;
        mask[60 * 200 + 160] = 0;
        l.update(&mut mask, &d);
        assert!(l.region.span(100).x1 <= 121, "x1 {}", l.region.span(100).x1);
    }

    #[test]
    fn no_light_gives_an_empty_region() {
        let (mut l, d) = setup(120, 120);
        let mut mask = vec![0u8; 120 * 120];
        for y in 0..120 {
            for x in 0..120 {
                mask[y * 120 + x] = in_disc(&d, x, y) as u8;
            }
        }
        assert_eq!(l.update(&mut mask, &d), 0);
        assert_eq!(l.region.area, 0);
        assert!(mask.iter().all(|&m| m == 0));
    }
}

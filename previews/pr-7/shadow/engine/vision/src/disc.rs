//! Spotlight disc geometry on the detection grid.

/// Width in grid pixels of the band along the rim that counts as touching it.
pub const RIM_BAND: f32 = 1.5;

/// Per-row pixel ranges: `[x0, x1)` inside the disc, `[ix0, ix1)` inside and clear of the rim band.
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct RowSpan {
    pub x0: u16,
    pub x1: u16,
    pub ix0: u16,
    pub ix1: u16,
}

#[derive(Default)]
pub struct Disc {
    pub gw: usize,
    pub gh: usize,
    pub cx: f32,
    pub cy: f32,
    pub r: f32,
    pub rows: Vec<RowSpan>,
    pub area: u32,
}

impl Disc {
    pub fn set(&mut self, gw: usize, gh: usize, cx: f32, cy: f32, r: f32) {
        self.gw = gw;
        self.gh = gh;
        self.cx = cx;
        self.cy = cy;
        self.r = r;
        self.rows.clear();
        self.rows.resize(gh, RowSpan::default());
        let r2 = r * r;
        let ri = (r - RIM_BAND).max(0.0);
        let ri2 = ri * ri;
        let mut area = 0u32;
        for y in 0..gh {
            let dy = y as f32 + 0.5 - cy;
            let mut s = RowSpan { x0: 0, x1: 0, ix0: 0, ix1: 0 };
            let (mut have, mut ihave) = (false, false);
            for x in 0..gw.min(u16::MAX as usize) {
                let dx = x as f32 + 0.5 - cx;
                let d2 = dx * dx + dy * dy;
                if d2 < r2 {
                    if !have {
                        s.x0 = x as u16;
                        have = true;
                    }
                    s.x1 = x as u16 + 1;
                    if d2 < ri2 {
                        if !ihave {
                            s.ix0 = x as u16;
                            ihave = true;
                        }
                        s.ix1 = x as u16 + 1;
                    }
                }
            }
            if have && !ihave {
                s.ix0 = s.x0;
                s.ix1 = s.x0;
            }
            area += (s.x1 - s.x0) as u32;
            self.rows[y] = s;
        }
        self.area = area;
    }

    #[inline]
    pub fn span(&self, y: usize) -> RowSpan {
        self.rows.get(y).copied().unwrap_or_default()
    }

    /// True when the pixel is inside the disc and within the rim band.
    #[inline]
    pub fn is_rim(&self, x: usize, y: usize) -> bool {
        let s = self.span(y);
        let x = x as u16;
        x >= s.x0 && x < s.x1 && (x < s.ix0 || x >= s.ix1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn area_matches_circle() {
        let mut d = Disc::default();
        d.set(200, 160, 100.0, 80.0, 70.0);
        let want = std::f32::consts::PI * 70.0 * 70.0;
        assert!((d.area as f32 - want).abs() / want < 0.01, "area {}", d.area);
        assert_eq!(d.span(0), RowSpan::default());
        let mid = d.span(80);
        assert_eq!((mid.x0, mid.x1), (30, 170));
        assert!(mid.ix0 > mid.x0 && mid.ix1 < mid.x1);
        assert!(d.is_rim(30, 80));
        assert!(!d.is_rim(100, 80));
        assert!(!d.is_rim(10, 80));
    }

    #[test]
    fn clips_to_grid() {
        let mut d = Disc::default();
        d.set(64, 64, 32.0, 32.0, 40.0);
        for y in 0..64 {
            let s = d.span(y);
            assert!(s.x1 as usize <= 64 && s.x0 <= s.x1);
        }
    }
}

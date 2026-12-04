//! Run-based 8-connected component labelling with a union-find over run labels.

use crate::disc::Disc;

/// Blobs kept after filtering.
pub const MAX_BLOBS: usize = 6;

#[derive(Clone, Copy, Default)]
struct Run {
    y: u16,
    x0: u16,
    x1: u16,
    label: u16,
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Blob {
    /// Value written into the label image, 1..=MAX_BLOBS.
    pub label: u8,
    pub area: u32,
    /// Bounding box in grid pixels, `x1` and `y1` exclusive.
    pub x0: u16,
    pub y0: u16,
    pub x1: u16,
    pub y1: u16,
    /// Number of blob pixels inside the rim band of the disc.
    pub rim_px: u32,
}

impl Blob {
    pub fn touches_rim(&self) -> bool {
        self.rim_px > 0
    }
}

#[derive(Default)]
pub struct Labeler {
    gw: usize,
    gh: usize,
    runs: Vec<Run>,
    row_start: Vec<u32>,
    parent: Vec<u16>,
    stats: Vec<Blob>,
    fin: Vec<u8>,
    /// Final label per grid pixel: 0 or the `label` of a kept blob.
    pub labels: Vec<u8>,
    /// Kept blobs, largest first.
    pub blobs: Vec<Blob>,
    /// Per-row extent of labelled pixels, `[x0, x1)`, empty when `x0 >= x1`.
    pub row_ext: Vec<(u16, u16)>,
}

impl Labeler {
    pub fn resize(&mut self, gw: usize, gh: usize) {
        let gw = gw.min(u16::MAX as usize - 1);
        let gh = gh.min(u16::MAX as usize - 1);
        self.gw = gw;
        self.gh = gh;
        let max_runs = ((gw + 1) / 2 * gh).min(u16::MAX as usize - 1);
        self.runs = Vec::with_capacity(max_runs);
        self.row_start.clear();
        self.row_start.resize(gh + 1, 0);
        self.parent = Vec::with_capacity(max_runs + 1);
        self.stats = Vec::with_capacity(max_runs + 1);
        self.fin = Vec::with_capacity(max_runs + 1);
        self.labels.clear();
        self.labels.resize(gw * gh, 0);
        self.blobs = Vec::with_capacity(MAX_BLOBS);
        self.row_ext.clear();
        self.row_ext.resize(gh, (0, 0));
    }

    fn find(parent: &mut [u16], mut a: u16) -> u16 {
        while parent[a as usize] != a {
            let p = parent[a as usize];
            parent[a as usize] = parent[p as usize];
            a = p;
        }
        a
    }

    /// Labels `mask` (non-zero = shadow) inside the disc. Keeps the largest blobs of at least `min_area` pixels.
    pub fn run(&mut self, mask: &[u8], disc: &Disc, min_area: u32) {
        let (gw, gh) = (self.gw, self.gh);
        self.runs.clear();
        self.parent.clear();
        self.stats.clear();
        self.fin.clear();
        self.blobs.clear();
        self.labels.fill(0);
        for e in self.row_ext.iter_mut() {
            *e = (0, 0);
        }
        if gw == 0 || gh == 0 || mask.len() < gw * gh {
            return;
        }
        let cap = self.runs.capacity();
        // Label 0 is reserved so a zeroed run is never a valid label.
        self.parent.push(0);
        let mut prev = (0usize, 0usize);
        'rows: for y in 0..gh {
            self.row_start[y] = self.runs.len() as u32;
            let s = disc.span(y);
            let (sx0, sx1) = (s.x0 as usize, (s.x1 as usize).min(gw));
            let cur_start = self.runs.len();
            if sx0 < sx1 {
                let row = &mask[y * gw..(y + 1) * gw];
                let mut p = prev.0;
                let mut x = sx0;
                while x < sx1 {
                    if row[x] == 0 {
                        x += 1;
                        continue;
                    }
                    let x0 = x;
                    while x < sx1 && row[x] != 0 {
                        x += 1;
                    }
                    let x1 = x;
                    if self.runs.len() >= cap || self.parent.len() > cap {
                        self.row_start[y + 1..].fill(self.runs.len() as u32);
                        break 'rows;
                    }
                    while p < prev.1 && (self.runs[p].x1 as usize) < x0 {
                        p += 1;
                    }
                    let mut label = 0u16;
                    let mut q = p;
                    while q < prev.1 && (self.runs[q].x0 as usize) <= x1 {
                        let r = Self::find(&mut self.parent, self.runs[q].label);
                        if label == 0 {
                            label = r;
                        } else if r != label {
                            let (lo, hi) = if r < label { (r, label) } else { (label, r) };
                            self.parent[hi as usize] = lo;
                            label = lo;
                        }
                        q += 1;
                    }
                    if label == 0 {
                        label = self.parent.len() as u16;
                        self.parent.push(label);
                    }
                    self.runs.push(Run { y: y as u16, x0: x0 as u16, x1: x1 as u16, label });
                }
            }
            prev = (cur_start, self.runs.len());
            self.row_start[y + 1] = self.runs.len() as u32;
        }

        self.stats.resize(self.parent.len(), Blob::default());
        self.fin.resize(self.parent.len(), 0);
        for i in 0..self.runs.len() {
            let r = self.runs[i];
            let root = Self::find(&mut self.parent, r.label) as usize;
            self.runs[i].label = root as u16;
            let st = &mut self.stats[root];
            if st.area == 0 {
                st.x0 = r.x0;
                st.x1 = r.x1;
                st.y0 = r.y;
            } else {
                st.x0 = st.x0.min(r.x0);
                st.x1 = st.x1.max(r.x1);
            }
            st.y1 = r.y + 1;
            st.area += (r.x1 - r.x0) as u32;
            let s = disc.span(r.y as usize);
            let inner = r.x1.min(s.ix1).saturating_sub(r.x0.max(s.ix0));
            st.rim_px += (r.x1 - r.x0 - inner.min(r.x1 - r.x0)) as u32;
        }

        // Insertion into a short list sorted by area.
        let mut top = [0usize; MAX_BLOBS];
        let mut n = 0usize;
        for root in 1..self.stats.len() {
            let a = self.stats[root].area;
            if a == 0 || a < min_area {
                continue;
            }
            let mut pos = n;
            while pos > 0 && self.stats[top[pos - 1]].area < a {
                pos -= 1;
            }
            if pos >= MAX_BLOBS {
                continue;
            }
            let end = n.min(MAX_BLOBS - 1);
            let mut k = end;
            while k > pos {
                top[k] = top[k - 1];
                k -= 1;
            }
            top[pos] = root;
            n = (n + 1).min(MAX_BLOBS);
        }
        for (k, &root) in top[..n].iter().enumerate() {
            let mut b = self.stats[root];
            b.label = k as u8 + 1;
            self.fin[root] = b.label;
            self.blobs.push(b);
        }

        for r in self.runs.iter() {
            let l = self.fin[r.label as usize];
            if l == 0 {
                continue;
            }
            let y = r.y as usize;
            self.labels[y * gw + r.x0 as usize..y * gw + r.x1 as usize].fill(l);
            let e = &mut self.row_ext[y];
            if e.0 >= e.1 {
                *e = (r.x0, r.x1);
            } else {
                e.0 = e.0.min(r.x0);
                e.1 = e.1.max(r.x1);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn full_disc(gw: usize, gh: usize) -> Disc {
        let mut d = Disc::default();
        d.set(gw, gh, gw as f32 / 2.0, gh as f32 / 2.0, (gw + gh) as f32);
        d
    }

    fn parse(rows: &[&str]) -> (Vec<u8>, usize, usize) {
        let w = rows[0].len();
        let mut m = Vec::new();
        for r in rows {
            assert_eq!(r.len(), w);
            m.extend(r.bytes().map(|c| (c == b'#') as u8));
        }
        (m, w, rows.len())
    }

    #[test]
    fn separates_and_sorts_blobs() {
        let (m, w, h) = parse(&[
            "..........",
            ".###...#..",
            ".###...#..",
            ".###......",
            "......##..",
            "......##..",
            "..........",
        ]);
        let d = full_disc(w, h);
        let mut l = Labeler::default();
        l.resize(w, h);
        l.run(&m, &d, 1);
        assert_eq!(l.blobs.len(), 3);
        assert_eq!(l.blobs[0].area, 9);
        assert_eq!(l.blobs[1].area, 4);
        assert_eq!(l.blobs[2].area, 2);
        assert_eq!((l.blobs[0].x0, l.blobs[0].y0, l.blobs[0].x1, l.blobs[0].y1), (1, 1, 4, 4));
        assert_eq!(l.labels[2 * w + 2], 1);
        assert_eq!(l.labels[4 * w + 6], 2);
        assert_eq!(l.labels[1 * w + 7], 3);
        assert_eq!(l.labels[0], 0);
        assert_eq!(l.row_ext[1], (1, 8));
        assert_eq!(l.row_ext[0], (0, 0));
    }

    #[test]
    fn diagonal_pixels_connect() {
        let (m, w, h) = parse(&["#....", ".#...", "..#..", "...#.", "....#"]);
        let d = full_disc(w, h);
        let mut l = Labeler::default();
        l.resize(w, h);
        l.run(&m, &d, 1);
        assert_eq!(l.blobs.len(), 1);
        assert_eq!(l.blobs[0].area, 5);
    }

    #[test]
    fn u_shape_merges_labels() {
        let (m, w, h) = parse(&["#...#", "#...#", "#...#", "#####"]);
        let d = full_disc(w, h);
        let mut l = Labeler::default();
        l.resize(w, h);
        l.run(&m, &d, 1);
        assert_eq!(l.blobs.len(), 1);
        assert_eq!(l.blobs[0].area, 11);
        assert!(l.labels.iter().zip(m.iter()).all(|(&a, &b)| (a == 1) == (b == 1)));
    }

    #[test]
    fn min_area_and_max_count() {
        let w = 40;
        let h = 9;
        let mut m = vec![0u8; w * h];
        for k in 0..9 {
            for y in 1..(2 + k.min(6)) {
                m[y * w + 2 + k * 4] = 1;
                m[y * w + 3 + k * 4] = 1;
            }
        }
        let d = full_disc(w, h);
        let mut l = Labeler::default();
        l.resize(w, h);
        l.run(&m, &d, 4);
        assert_eq!(l.blobs.len(), MAX_BLOBS);
        for pair in l.blobs.windows(2) {
            assert!(pair[0].area >= pair[1].area);
        }
        assert!(l.blobs.iter().all(|b| b.area >= 4));
        let labelled = l.labels.iter().filter(|&&v| v != 0).count() as u32;
        assert_eq!(labelled, l.blobs.iter().map(|b| b.area).sum::<u32>());
    }

    #[test]
    fn rim_contact_is_counted() {
        let (gw, gh) = (100, 100);
        let mut d = Disc::default();
        d.set(gw, gh, 50.0, 50.0, 40.0);
        let mut m = vec![0u8; gw * gh];
        for y in 46..54 {
            for x in 50..100 {
                m[y * gw + x] = 1;
            }
        }
        for y in 20..26 {
            for x in 40..50 {
                m[y * gw + x] = 1;
            }
        }
        let mut l = Labeler::default();
        l.resize(gw, gh);
        l.run(&m, &d, 4);
        assert_eq!(l.blobs.len(), 2);
        assert!(l.blobs[0].touches_rim());
        assert!(!l.blobs[1].touches_rim());
        assert!(l.blobs[0].x1 <= 91, "blob must be clipped to the disc, x1 {}", l.blobs[0].x1);
    }

    #[test]
    fn checkerboard_does_not_overflow() {
        let (gw, gh) = (64, 64);
        let d = full_disc(gw, gh);
        let m: Vec<u8> = (0..gw * gh).map(|i| ((i % gw) % 2 == 0 && (i / gw) % 2 == 0) as u8).collect();
        let mut l = Labeler::default();
        l.resize(gw, gh);
        l.run(&m, &d, 1);
        assert_eq!(l.blobs.len(), MAX_BLOBS);
        assert!(l.blobs.iter().all(|b| b.area == 1));
    }
}

//! Exact Euclidean distance transform of the labelled pixels (distance to the nearest unlabelled pixel centre).

#[derive(Default)]
pub struct DistMap {
    gw: usize,
    gh: usize,
    g: Vec<u16>,
    f: Vec<f32>,
    v: Vec<i32>,
    z: Vec<f32>,
    /// Distance per grid pixel. Valid inside the row extents passed to `run`, 0 on unlabelled pixels there.
    pub dist: Vec<f32>,
}

impl DistMap {
    pub fn resize(&mut self, gw: usize, gh: usize) {
        self.gw = gw;
        self.gh = gh;
        self.g.clear();
        self.g.resize(gw * gh, 0);
        self.dist.clear();
        self.dist.resize(gw * gh, 0.0);
        self.f.clear();
        self.f.resize(gw + 2, 0.0);
        self.v.clear();
        self.v.resize(gw + 2, 0);
        self.z.clear();
        self.z.resize(gw + 3, 0.0);
    }

    /// `labels` non-zero = foreground. `row_ext` gives the `[x0, x1)` extent of foreground per row.
    pub fn run(&mut self, labels: &[u8], row_ext: &[(u16, u16)]) {
        let (gw, gh) = (self.gw, self.gh);
        if gw == 0 || gh == 0 || labels.len() < gw * gh || row_ext.len() < gh {
            return;
        }
        // Vertical distance to the nearest background pixel, borders count as background.
        for y in 0..gh {
            let (above, cur) = self.g.split_at_mut(y * gw);
            let cur = &mut cur[..gw];
            let lab = &labels[y * gw..(y + 1) * gw];
            if y == 0 {
                for (o, &l) in cur.iter_mut().zip(lab) {
                    *o = (l != 0) as u16;
                }
            } else {
                let up = &above[(y - 1) * gw..];
                for ((o, &l), &u) in cur.iter_mut().zip(lab).zip(up) {
                    *o = if l != 0 { u.saturating_add(1) } else { 0 };
                }
            }
        }
        for y in (0..gh).rev() {
            let (cur, below) = self.g.split_at_mut((y + 1) * gw);
            let cur = &mut cur[y * gw..];
            if y == gh - 1 {
                for o in cur.iter_mut() {
                    *o = (*o).min(1);
                }
            } else {
                for (o, &d) in cur.iter_mut().zip(&below[..gw]) {
                    *o = (*o).min(d.saturating_add(1));
                }
            }
        }
        // Lower envelope of parabolas along each row that has foreground.
        for y in 0..gh {
            let (ex0, ex1) = row_ext[y];
            let (ex0, ex1) = (ex0 as usize, (ex1 as usize).min(gw));
            if ex0 >= ex1 {
                continue;
            }
            // One extra sample on each side, a virtual background pixel when that falls off the grid.
            let n = ex1 - ex0 + 2;
            let g = &self.g[y * gw + ex0..y * gw + ex1];
            self.f[0] = if ex0 > 0 { let gv = self.g[y * gw + ex0 - 1] as f32; gv * gv } else { 0.0 };
            self.f[n - 1] = if ex1 < gw { let gv = self.g[y * gw + ex1] as f32; gv * gv } else { 0.0 };
            for (fo, &gv) in self.f[1..n - 1].iter_mut().zip(g) {
                *fo = gv as f32 * gv as f32;
            }
            let (f, v, z) = (&self.f, &mut self.v, &mut self.z);
            let mut k = 0usize;
            v[0] = 0;
            z[0] = f32::NEG_INFINITY;
            z[1] = f32::INFINITY;
            for q in 1..n {
                let fq = f[q] + (q * q) as f32;
                loop {
                    let p = v[k] as usize;
                    let s = (fq - (f[p] + (p * p) as f32)) / (2.0 * (q as f32 - p as f32));
                    if s <= z[k] && k > 0 {
                        k -= 1;
                    } else {
                        k += 1;
                        v[k] = q as i32;
                        z[k] = s;
                        z[k + 1] = f32::INFINITY;
                        break;
                    }
                }
            }
            let out = &mut self.dist[y * gw + ex0..y * gw + ex1];
            let mut k = 0usize;
            for (i, o) in out.iter_mut().enumerate() {
                let q = i + 1;
                while z[k + 1] < q as f32 {
                    k += 1;
                }
                let p = v[k] as usize;
                let dx = q as f32 - p as f32;
                *o = (dx * dx + f[p]).sqrt();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn brute(labels: &[u8], w: usize, h: usize, x: usize, y: usize) -> f32 {
        if labels[y * w + x] == 0 {
            return 0.0;
        }
        let mut best = f32::MAX;
        for yy in -1..=h as i32 {
            for xx in -1..=w as i32 {
                let bg = xx < 0 || yy < 0 || xx >= w as i32 || yy >= h as i32 || labels[yy as usize * w + xx as usize] == 0;
                if bg {
                    let d = (((xx - x as i32).pow(2) + (yy - y as i32).pow(2)) as f32).sqrt();
                    best = best.min(d);
                }
            }
        }
        best
    }

    fn ext(labels: &[u8], w: usize, h: usize) -> Vec<(u16, u16)> {
        (0..h)
            .map(|y| {
                let row = &labels[y * w..(y + 1) * w];
                match (row.iter().position(|&v| v != 0), row.iter().rposition(|&v| v != 0)) {
                    (Some(a), Some(b)) => (a as u16, b as u16 + 1),
                    _ => (0, 0),
                }
            })
            .collect()
    }

    #[test]
    fn matches_brute_force_on_a_disc_and_bar() {
        let (w, h) = (48, 40);
        let mut lab = vec![0u8; w * h];
        for y in 0..h {
            for x in 0..w {
                let d = ((x as f32 - 16.0).powi(2) + (y as f32 - 18.0).powi(2)).sqrt();
                if d < 11.0 || (y >= 16 && y < 22 && x >= 16 && x < 44) {
                    lab[y * w + x] = 1;
                }
            }
        }
        let e = ext(&lab, w, h);
        let mut dm = DistMap::default();
        dm.resize(w, h);
        dm.run(&lab, &e);
        for y in 0..h {
            for x in 0..w {
                if lab[y * w + x] != 0 {
                    let want = brute(&lab, w, h, x, y);
                    assert!((dm.dist[y * w + x] - want).abs() < 1e-3, "at {x},{y}: {} vs {want}", dm.dist[y * w + x]);
                }
            }
        }
        let max = dm.dist.iter().cloned().fold(0.0f32, f32::max);
        assert!((max - 11.0).abs() <= 1.0, "max {max}");
    }

    #[test]
    fn square_centre_distance() {
        let (w, h) = (21, 21);
        let mut lab = vec![0u8; w * h];
        for y in 5..16 {
            for x in 5..16 {
                lab[y * w + x] = 2;
            }
        }
        let e = ext(&lab, w, h);
        let mut dm = DistMap::default();
        dm.resize(w, h);
        dm.run(&lab, &e);
        assert_eq!(dm.dist[10 * w + 10], 6.0);
        assert_eq!(dm.dist[5 * w + 5], 1.0);
        assert_eq!(dm.dist[10 * w + 5], 1.0);
        assert_eq!(dm.dist[2 * w + 2], 0.0);
    }

    #[test]
    fn foreground_on_the_border_is_finite() {
        let (w, h) = (8, 6);
        let lab = vec![1u8; w * h];
        let e = ext(&lab, w, h);
        let mut dm = DistMap::default();
        dm.resize(w, h);
        dm.run(&lab, &e);
        assert!(dm.dist.iter().all(|d| d.is_finite() && *d >= 1.0 && *d <= 3.0));
    }
}

//! Flat-field estimate: lit background level per coarse block, repaired, smoothed, turned into a gain map.

use crate::disc::Disc;

const BINS: usize = 64;
/// Lit level below which the gain stops rising, so a dark frame stays dark.
pub const LIGHT_FLOOR: f32 = 40.0;
/// Percentile of block luma taken as the lit level (thin bright lines must not count).
const BLOCK_PCT: f32 = 0.88;
/// Percentile of disc luma used as the global lit level.
const GLOBAL_PCT: f32 = 0.95;
/// A block at this fraction of the global lit level is lit without further evidence.
const SEED_RATIO: f32 = 0.72;
/// A block is lit if it reaches this fraction of a lit neighbour (follows smooth falloff, stops at shadow edges).
const GROW_RATIO: f32 = 0.72;
/// Growth never goes below this fraction of the global lit level.
const ABS_RATIO: f32 = 0.22;

const UNKNOWN: u8 = 0;
const UNDECIDED: u8 = 1;
const LIT: u8 = 2;
const FILLED: u8 = 3;

#[derive(Default)]
pub struct LightField {
    gw: usize,
    gh: usize,
    bs: usize,
    nbx: usize,
    nby: usize,
    hist: Vec<u16>,
    cnt: Vec<u32>,
    level: Vec<f32>,
    state: Vec<u8>,
    tmp: Vec<f32>,
    bgain: Vec<u32>,
    rowg: Vec<u32>,
    xi: Vec<u16>,
    xf: Vec<u16>,
    /// Q8 gain per grid pixel: normalised luma = luma * gain >> 8.
    pub gain: Vec<u16>,
    /// Global lit level in luma units (0..255).
    pub lit_level: f32,
}

fn percentile(hist: &[u16], total: u32, p: f32) -> f32 {
    if total == 0 {
        return 0.0;
    }
    let target = p * total as f32;
    let mut cum = 0.0f32;
    for (i, &c) in hist.iter().enumerate() {
        let c = c as f32;
        if c > 0.0 && cum + c >= target {
            let frac = ((target - cum) / c).clamp(0.0, 1.0);
            return ((i as f32 + frac) * (256.0 / BINS as f32)).min(255.0);
        }
        cum += c;
    }
    255.0
}

impl LightField {
    pub fn resize(&mut self, gw: usize, gh: usize) {
        self.gw = gw;
        self.gh = gh;
        let long = gw.max(gh);
        self.bs = ((long + 6) / 12).clamp(4, 255);
        self.nbx = ((gw + self.bs - 1) / self.bs).max(1);
        self.nby = ((gh + self.bs - 1) / self.bs).max(1);
        let nb = self.nbx * self.nby;
        self.hist.clear();
        self.hist.resize(nb * BINS, 0);
        self.cnt.clear();
        self.cnt.resize(nb, 0);
        self.level.clear();
        self.level.resize(nb, 0.0);
        self.state.clear();
        self.state.resize(nb, 0);
        self.tmp.clear();
        self.tmp.resize(nb, 0.0);
        self.bgain.clear();
        self.bgain.resize(nb, 256);
        self.rowg.clear();
        self.rowg.resize(self.nbx, 0);
        self.gain.clear();
        self.gain.resize(gw * gh, 256);
        self.xi.clear();
        self.xf.clear();
        for x in 0..gw {
            let u = ((x as f32 + 0.5) / self.bs as f32 - 0.5).clamp(0.0, (self.nbx - 1) as f32);
            let i = (u.floor() as usize).min(self.nbx - 1);
            self.xi.push(i as u16);
            self.xf.push((((u - i as f32) * 256.0) as u32).min(256) as u16);
        }
        self.lit_level = 0.0;
    }

    pub fn block_size(&self) -> usize {
        self.bs
    }

    /// Estimates the light field from grid luma and fills `gain`.
    pub fn estimate(&mut self, grid: &[u8], disc: &Disc) {
        let (gw, gh, bs, nbx, nby) = (self.gw, self.gh, self.bs, self.nbx, self.nby);
        if gw == 0 || gh == 0 || grid.len() < gw * gh || bs == 0 {
            return;
        }
        self.hist.fill(0);
        self.cnt.fill(0);
        for y in 0..gh {
            let s = disc.span(y);
            let (x0, x1) = (s.x0 as usize, (s.x1 as usize).min(gw));
            if x0 >= x1 {
                continue;
            }
            let by = (y / bs).min(nby - 1);
            let row = &grid[y * gw..(y + 1) * gw];
            let mut x = x0;
            while x < x1 {
                let bx = (x / bs).min(nbx - 1);
                let xe = ((bx + 1) * bs).min(x1).max(x + 1);
                let b = by * nbx + bx;
                let hb = &mut self.hist[b * BINS..(b + 1) * BINS];
                for &v in &row[x..xe] {
                    hb[(v >> 2) as usize] += 1;
                }
                self.cnt[b] += (xe - x) as u32;
                x = xe;
            }
        }

        let mut ghist = [0u32; BINS];
        let mut total = 0u32;
        for b in 0..nbx * nby {
            for (g, &h) in ghist.iter_mut().zip(&self.hist[b * BINS..(b + 1) * BINS]) {
                *g += h as u32;
            }
            total += self.cnt[b];
        }
        let lit = {
            let target = GLOBAL_PCT * total as f32;
            let mut cum = 0.0f32;
            let mut out = 0.0f32;
            for (i, &c) in ghist.iter().enumerate() {
                let c = c as f32;
                if c > 0.0 && cum + c >= target {
                    out = (i as f32 + ((target - cum) / c).clamp(0.0, 1.0)) * (256.0 / BINS as f32);
                    break;
                }
                cum += c;
            }
            out.min(255.0)
        };
        self.lit_level = lit;

        let min_cnt = ((bs * bs) as u32 / 5).max(8);
        let mut any_lit = false;
        for b in 0..nbx * nby {
            if self.cnt[b] >= min_cnt {
                let l = percentile(&self.hist[b * BINS..(b + 1) * BINS], self.cnt[b], BLOCK_PCT);
                self.level[b] = l;
                if l >= SEED_RATIO * lit && l > 1.0 {
                    self.state[b] = LIT;
                    any_lit = true;
                } else {
                    self.state[b] = UNDECIDED;
                }
            } else {
                self.level[b] = 0.0;
                self.state[b] = UNKNOWN;
            }
        }

        if !any_lit {
            for l in self.level.iter_mut() {
                *l = lit;
            }
        } else {
            self.grow(lit);
            self.fill();
            self.smooth();
        }

        for (g, &l) in self.bgain.iter_mut().zip(self.level.iter()) {
            *g = (255.0 * 256.0 / l.max(LIGHT_FLOOR) + 0.5) as u32;
        }
        self.upsample();
    }

    fn neighbours(&self, bx: usize, by: usize) -> impl Iterator<Item = usize> + '_ {
        let (nbx, nby) = (self.nbx as isize, self.nby as isize);
        let (bx, by) = (bx as isize, by as isize);
        (-1isize..=1).flat_map(move |dy| (-1isize..=1).map(move |dx| (dx, dy))).filter_map(move |(dx, dy)| {
            let (x, y) = (bx + dx, by + dy);
            if (dx != 0 || dy != 0) && x >= 0 && y >= 0 && x < nbx && y < nby {
                Some((y * nbx + x) as usize)
            } else {
                None
            }
        })
    }

    fn grow(&mut self, lit: f32) {
        let (nbx, nby) = (self.nbx, self.nby);
        for _ in 0..nbx + nby + 2 {
            let mut changed = false;
            for by in 0..nby {
                for bx in 0..nbx {
                    let b = by * nbx + bx;
                    if self.state[b] != UNDECIDED || self.level[b] < ABS_RATIO * lit {
                        continue;
                    }
                    let mut m = 0.0f32;
                    for nb in self.neighbours(bx, by) {
                        if self.state[nb] == LIT {
                            m = m.max(self.level[nb]);
                        }
                    }
                    if m > 0.0 && self.level[b] >= GROW_RATIO * m {
                        self.state[b] = LIT;
                        changed = true;
                    }
                }
            }
            if !changed {
                break;
            }
        }
    }

    fn fill(&mut self) {
        let (nbx, nby) = (self.nbx, self.nby);
        for _ in 0..nbx + nby + 2 {
            let mut pending = false;
            for by in 0..nby {
                for bx in 0..nbx {
                    let b = by * nbx + bx;
                    self.tmp[b] = -1.0;
                    if self.state[b] >= LIT {
                        continue;
                    }
                    let (mut sum, mut n) = (0.0f32, 0u32);
                    for nb in self.neighbours(bx, by) {
                        if self.state[nb] >= LIT {
                            sum += self.level[nb];
                            n += 1;
                        }
                    }
                    if n > 0 {
                        self.tmp[b] = sum / n as f32;
                    } else {
                        pending = true;
                    }
                }
            }
            for b in 0..nbx * nby {
                if self.tmp[b] >= 0.0 {
                    self.level[b] = self.tmp[b];
                    self.state[b] = FILLED;
                }
            }
            if !pending {
                break;
            }
        }
    }

    fn smooth(&mut self) {
        let (nbx, nby) = (self.nbx, self.nby);
        for by in 0..nby {
            for bx in 0..nbx {
                let mut sum = 0.0f32;
                for (dy, wy) in [(-1isize, 1.0f32), (0, 2.0), (1, 1.0)] {
                    let y = (by as isize + dy).clamp(0, nby as isize - 1) as usize;
                    for (dx, wx) in [(-1isize, 1.0f32), (0, 2.0), (1, 1.0)] {
                        let x = (bx as isize + dx).clamp(0, nbx as isize - 1) as usize;
                        sum += wx * wy * self.level[y * nbx + x];
                    }
                }
                self.tmp[by * nbx + bx] = sum / 16.0;
            }
        }
        self.level.copy_from_slice(&self.tmp);
    }

    fn upsample(&mut self) {
        let (gw, gh, bs, nbx, nby) = (self.gw, self.gh, self.bs, self.nbx, self.nby);
        for y in 0..gh {
            let v = ((y as f32 + 0.5) / bs as f32 - 0.5).clamp(0.0, (nby - 1) as f32);
            let j = (v.floor() as usize).min(nby - 1);
            let j1 = (j + 1).min(nby - 1);
            let fy = (((v - j as f32) * 256.0) as u32).min(256);
            for bx in 0..nbx {
                self.rowg[bx] = self.bgain[j * nbx + bx] * (256 - fy) + self.bgain[j1 * nbx + bx] * fy;
            }
            let out = &mut self.gain[y * gw..(y + 1) * gw];
            for ((o, &i), &f) in out.iter_mut().zip(self.xi.iter()).zip(self.xf.iter()) {
                let i = i as usize;
                let i1 = (i + 1).min(nbx - 1);
                let f = f as u32;
                let g = ((self.rowg[i] >> 8) * (256 - f) + (self.rowg[i1] >> 8) * f) >> 8;
                *o = g.min(u16::MAX as u32) as u16;
            }
        }
    }

    /// Writes normalised luma (255 = at the lit level) for the whole grid and a histogram of disc pixels.
    pub fn normalise(&self, grid: &[u8], disc: &Disc, n: &mut [u8], hist: &mut [u32; 256]) {
        let (gw, gh) = (self.gw, self.gh);
        hist.fill(0);
        if grid.len() < gw * gh || n.len() < gw * gh || self.gain.len() < gw * gh {
            return;
        }
        for ((o, &l), &g) in n[..gw * gh].iter_mut().zip(grid.iter()).zip(self.gain.iter()) {
            *o = ((l as u32 * g as u32) >> 8).min(255) as u8;
        }
        for y in 0..gh {
            let s = disc.span(y);
            let (x0, x1) = (s.x0 as usize, (s.x1 as usize).min(gw));
            if x0 >= x1 {
                continue;
            }
            for &v in &n[y * gw + x0..y * gw + x1] {
                hist[v as usize] += 1;
            }
        }
    }

    /// Light level per grid pixel in luma units, for debug images.
    pub fn light_image(&self) -> Vec<u8> {
        self.gain.iter().map(|&g| (255.0 * 256.0 / g.max(1) as f32).min(255.0) as u8).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup(gw: usize, gh: usize) -> (LightField, Disc) {
        let mut lf = LightField::default();
        lf.resize(gw, gh);
        let mut d = Disc::default();
        d.set(gw, gh, gw as f32 / 2.0, gh as f32 / 2.0, 0.47 * gw.min(gh) as f32);
        (lf, d)
    }

    fn norm_at(lf: &LightField, grid: &[u8], gw: usize, x: usize, y: usize) -> f32 {
        let i = y * gw + x;
        ((grid[i] as u32 * lf.gain[i] as u32) >> 8).min(255) as f32 / 255.0
    }

    #[test]
    fn uniform_field_normalises_to_one() {
        let (mut lf, d) = setup(240, 240);
        let grid = vec![200u8; 240 * 240];
        lf.estimate(&grid, &d);
        assert!((lf.lit_level - 200.0).abs() < 4.0, "lit {}", lf.lit_level);
        for &(x, y) in &[(120usize, 120usize), (40, 120), (120, 200), (180, 60)] {
            let n = norm_at(&lf, &grid, 240, x, y);
            assert!(n > 0.96, "n {n} at {x},{y}");
        }
    }

    #[test]
    fn gradient_is_flattened() {
        let (mut lf, d) = setup(240, 240);
        let mut grid = vec![0u8; 240 * 240];
        for y in 0..240 {
            for x in 0..240 {
                grid[y * 240 + x] = (240.0 - 160.0 * x as f32 / 239.0) as u8;
            }
        }
        lf.estimate(&grid, &d);
        for &x in &[20usize, 60, 120, 180, 220] {
            let n = norm_at(&lf, &grid, 240, x, 120);
            assert!(n > 0.88, "n {n} at x {x}");
        }
    }

    #[test]
    fn shadow_blocks_are_repaired_from_neighbours() {
        let (mut lf, d) = setup(240, 240);
        let mut grid = vec![210u8; 240 * 240];
        for y in 70..170 {
            for x in 60..240 {
                grid[y * 240 + x] = 25;
            }
        }
        lf.estimate(&grid, &d);
        let inside = norm_at(&lf, &grid, 240, 150, 120);
        let outside = norm_at(&lf, &grid, 240, 120, 30);
        assert!(inside < 0.2, "shadow n {inside}");
        assert!(outside > 0.95, "lit n {outside}");
    }

    #[test]
    fn thin_bright_line_in_shadow_does_not_count_as_light() {
        let (mut lf, d) = setup(240, 240);
        let mut grid = vec![210u8; 240 * 240];
        for y in 60..180 {
            for x in 60..240 {
                grid[y * 240 + x] = if x == 150 { 170 } else { 25 };
            }
        }
        lf.estimate(&grid, &d);
        let n = norm_at(&lf, &grid, 240, 140, 120);
        assert!(n < 0.2, "shadow n {n}");
    }

    #[test]
    fn dark_frame_keeps_gain_bounded() {
        let (mut lf, d) = setup(160, 160);
        let grid = vec![6u8; 160 * 160];
        lf.estimate(&grid, &d);
        assert!(lf.lit_level < 12.0);
        let n = norm_at(&lf, &grid, 160, 80, 80);
        assert!(n < 0.2, "dark n {n}");
    }

    #[test]
    fn histogram_counts_disc_pixels_only() {
        let (mut lf, d) = setup(160, 160);
        let grid = vec![180u8; 160 * 160];
        lf.estimate(&grid, &d);
        let mut n = vec![0u8; 160 * 160];
        let mut hist = [0u32; 256];
        lf.normalise(&grid, &d, &mut n, &mut hist);
        assert_eq!(hist.iter().sum::<u32>(), d.area);
    }
}

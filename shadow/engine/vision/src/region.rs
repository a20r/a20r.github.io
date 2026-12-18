//! Hand region of a blob: find where the arm enters, locate the palm, cut the forearm off.

use crate::cc::Blob;
use crate::disc::Disc;

const ENTRY_BINS: usize = 64;
/// Fallback rule: the palm centre lies within this many palm radii of the point farthest from the arm entry.
pub const TIP_CONE: f32 = 3.5;
/// A palm found from the width profile may sit this many radii from the tip (hands seen edge-on are long and thin).
pub const PEAK_CONE: f32 = 6.5;
/// Parts thinner than this fraction of the typical width of the blob are fingers, never the palm.
pub const THICK: f32 = 0.45;
/// The typical width is this quantile of the width profile (the arm, or the palm when little arm shows).
pub const THICK_QUANTILE: f32 = 0.75;
/// A peak is a finger lobe, not the palm, if the blob grows past this factor of it shortly behind the dip.
pub const LOBE_GROW: f32 = 1.3;
/// How far behind a dip to look for that growth, in peak radii.
pub const LOBE_LOOK: f32 = 3.0;
/// The blob must narrow by this fraction behind a peak (the wrist) for the peak to count.
pub const DIP: f32 = 0.10;
/// And by this many grid pixels, so that pixel noise on a finger is not a wrist.
pub const DIP_PX: f32 = 1.25;
/// A narrowing closer to the arm entry than this many radii is the rim cutting the blob, not a wrist.
pub const RIM_CLEAR: f32 = 2.0;
/// Without a wrist, the palm is searched this many radii past the point where the blob turns thick.
pub const KNEE_REACH: f32 = 1.2;
/// The hand reaches at least this many palm radii from the palm centre, and always as far as the tip.
pub const REACH: f32 = 3.2;
/// Without a wrist in the outline, the blob is cut this many palm radii behind the palm centre.
pub const BACK: f32 = 1.6;
/// A peak is a finger, not the palm, if the blob grows past this factor of it further behind the dip.
pub const FINGER_GROW: f32 = 2.2;
/// How far behind a dip to look for that growth, in peak radii.
pub const FINGER_LOOK: f32 = 8.0;
/// The wrist is where the outline stops narrowing: less than this fraction of the palm radius over the next stretch.
pub const FLAT: f32 = 0.04;
/// Length of that stretch in palm radii.
pub const FLAT_LOOK: f32 = 1.0;
/// The wrist lies within this many palm radii behind the end of the palm.
pub const WRIST_REACH: f32 = 2.0;
/// A stretch of full width longer than this many radii is an arm as wide as the hand, not fingers held together.
pub const PLATEAU_MAX: f32 = 4.5;
/// The cut sits this many palm radii behind the wrist, and never closer to the palm centre than `MIN_BACK` radii.
pub const WRIST_MARGIN: f32 = 0.2;
pub const MIN_BACK: f32 = 1.2;
/// A hand seen edge-on is about this many times as long as the half width of the blob at its wrist.
pub const BLADE_LEN: f32 = 7.5;
/// The length rule applies when the palm found is thinner than this fraction of the blob at that length.
pub const BLADE_RATIO: f32 = 0.85;

/// A second rim contact of at least this relative size means the blob crosses the disc.
const CROSS_RATIO: f32 = 0.4;
/// Minimum angle between two rim contacts for the blob to count as crossing, radians.
const CROSS_ANGLE: f32 = 1.05;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Entry {
    /// Centre of the main rim contact, grid pixels.
    pub x: f32,
    pub y: f32,
    pub count: u32,
    /// True when the blob touches the rim in two separate places of similar size.
    pub crossing: bool,
    /// Centre of the second contact of a crossing blob.
    pub other: Option<(f32, f32)>,
}

/// Finds the main place where `blob` meets the rim of the disc.
pub fn find_entry(labels: &[u8], gw: usize, disc: &Disc, blob: &Blob) -> Option<Entry> {
    if blob.rim_px == 0 || gw == 0 {
        return None;
    }
    let mut cnt = [0u32; ENTRY_BINS];
    let mut sx = [0f32; ENTRY_BINS];
    let mut sy = [0f32; ENTRY_BINS];
    let scale = ENTRY_BINS as f32 / core::f32::consts::TAU;
    for y in blob.y0 as usize..blob.y1 as usize {
        let s = disc.span(y);
        let row = match labels.get(y * gw..(y + 1) * gw) {
            Some(r) => r,
            None => break,
        };
        let parts = [(s.x0.max(blob.x0), s.ix0.min(blob.x1)), (s.ix1.max(blob.x0), s.x1.min(blob.x1))];
        for (a, b) in parts {
            for x in a as usize..(b as usize).min(gw) {
                if row[x] != blob.label {
                    continue;
                }
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                let ang = (py - disc.cy).atan2(px - disc.cx) + core::f32::consts::PI;
                let bin = ((ang * scale) as usize).min(ENTRY_BINS - 1);
                cnt[bin] += 1;
                sx[bin] += px;
                sy[bin] += py;
            }
        }
    }
    let start = match cnt.iter().position(|&c| c == 0) {
        Some(s) => s,
        None => {
            // Shadow all around the rim, there is no single entry.
            return Some(Entry { x: disc.cx, y: disc.cy, count: cnt.iter().sum(), crossing: true, other: None });
        }
    };
    // Up to two largest runs of occupied bins: (count, sum x, sum y).
    let mut best = [(0u32, 0f32, 0f32); 2];
    let mut cur = (0u32, 0f32, 0f32);
    for k in 1..=ENTRY_BINS {
        let b = (start + k) % ENTRY_BINS;
        if cnt[b] > 0 {
            cur.0 += cnt[b];
            cur.1 += sx[b];
            cur.2 += sy[b];
        } else if cur.0 > 0 {
            if cur.0 > best[0].0 {
                best[1] = best[0];
                best[0] = cur;
            } else if cur.0 > best[1].0 {
                best[1] = cur;
            }
            cur = (0, 0.0, 0.0);
        }
    }
    if best[0].0 == 0 {
        return None;
    }
    let ex = best[0].1 / best[0].0 as f32;
    let ey = best[0].2 / best[0].0 as f32;
    let mut other = None;
    if best[1].0 as f32 >= CROSS_RATIO * best[0].0 as f32 && best[1].0 >= 3 {
        let ox = best[1].1 / best[1].0 as f32;
        let oy = best[1].2 / best[1].0 as f32;
        let a0 = (ey - disc.cy).atan2(ex - disc.cx);
        let a1 = (oy - disc.cy).atan2(ox - disc.cx);
        let mut d = (a0 - a1).abs();
        if d > core::f32::consts::PI {
            d = core::f32::consts::TAU - d;
        }
        if d >= CROSS_ANGLE {
            other = Some((ox, oy));
        }
    }
    Some(Entry { x: ex, y: ey, count: best[0].0, crossing: other.is_some(), other })
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct HandRegion {
    pub label: u8,
    /// Palm centre in grid pixels (pixel centres sit at +0.5).
    pub cx: f32,
    pub cy: f32,
    /// Palm radius in grid pixels.
    pub r: f32,
    /// Radius of the widest circle inside the whole blob, grid pixels.
    pub widest: f32,
    /// Unit vector from the palm centre toward the arm entry.
    pub ux: f32,
    pub uy: f32,
    /// False when the whole blob is the region.
    pub trimmed: bool,
    /// Squared reach and cut distance in grid pixels, used by `contains`.
    pub reach2: f32,
    pub back: f32,
    /// Bounding box of the region in grid pixels, max exclusive.
    pub x0: usize,
    pub y0: usize,
    pub x1: usize,
    pub y1: usize,
    pub area: u32,
}

impl HandRegion {
    /// Geometric test only. The caller checks that the pixel carries `label`.
    #[inline]
    pub fn contains(&self, x: usize, y: usize) -> bool {
        if !self.trimmed {
            return true;
        }
        let dx = x as f32 + 0.5 - self.cx;
        let dy = y as f32 + 0.5 - self.cy;
        dx * dx + dy * dy <= self.reach2 && dx * self.ux + dy * self.uy <= self.back
    }
}

/// Scratch space for the width profile of a blob along its distance from the arm entry.
#[derive(Default)]
pub struct RegionFinder {
    prof: Vec<f32>,
    pos: Vec<u32>,
    sorted: Vec<f32>,
    nbins: usize,
    thick: f32,
}

impl RegionFinder {
    /// Width profile of the last blob analysed, from the tip toward the arm, and its thickness limit.
    pub fn debug_profile(&self) -> (&[f32], f32) {
        (&self.prof[..self.nbins.min(self.prof.len())], self.thick)
    }

    pub fn resize(&mut self, gw: usize, gh: usize) {
        let n = gw + gh + 4;
        self.prof.clear();
        self.prof.resize(n, 0.0);
        self.pos.clear();
        self.pos.resize(n, 0);
        self.sorted.clear();
        self.sorted.resize(n, 0.0);
    }

    /// Locates the palm and the hand part of `blob`. `dist` is the distance transform of the label image.
    pub fn hand_region(&mut self, labels: &[u8], dist: &[f32], gw: usize, gh: usize, blob: &Blob, entry: Option<Entry>) -> HandRegion {
        let (bx0, by0) = (blob.x0 as usize, blob.y0 as usize);
        let (bx1, by1) = ((blob.x1 as usize).min(gw), (blob.y1 as usize).min(gh));
        let mut out = HandRegion { label: blob.label, x0: bx0, y0: by0, x1: bx1, y1: by1, area: blob.area, r: 1.0, ..HandRegion::default() };
        if labels.len() < gw * gh || dist.len() < gw * gh || bx0 >= bx1 || by0 >= by1 {
            return out;
        }
        let found = match entry {
            None => None,
            Some(e) if !e.crossing => self.from_entry(labels, dist, gw, gh, blob, (e.x, e.y), false),
            Some(e) => {
                // Either contact may be the arm. The hand is the smaller end, and only a clear wrist counts.
                let a = self.from_entry(labels, dist, gw, gh, blob, (e.x, e.y), true);
                let b = e.other.and_then(|o| self.from_entry(labels, dist, gw, gh, blob, o, true));
                match (a, b) {
                    (Some(a), Some(b)) => Some(if b.area < a.area { b } else { a }),
                    (a, b) => a.or(b),
                }
            }
        };
        if let Some(r) = found {
            return r;
        }
        // The whole blob, with the widest inscribed circle as its palm.
        let mut widest = (0.0f32, bx0, by0);
        for y in by0..by1 {
            let lrow = &labels[y * gw + bx0..y * gw + bx1];
            let drow = &dist[y * gw + bx0..y * gw + bx1];
            for (i, (&l, &d)) in lrow.iter().zip(drow).enumerate() {
                if l == blob.label && d > widest.0 {
                    widest = (d, bx0 + i, y);
                }
            }
        }
        if widest.0 > 0.0 {
            out.cx = widest.1 as f32 + 0.5;
            out.cy = widest.2 as f32 + 0.5;
            out.r = (widest.0 - 0.5).max(1.0);
            out.widest = out.r;
        }
        out
    }

    /// Hand part of `blob` seen from an arm entry at `e`. With `need_wrist`, only a palm with a wrist behind it counts.
    fn from_entry(&mut self, labels: &[u8], dist: &[f32], gw: usize, gh: usize, blob: &Blob, e: (f32, f32), need_wrist: bool) -> Option<HandRegion> {
        let (bx0, by0) = (blob.x0 as usize, blob.y0 as usize);
        let (bx1, by1) = ((blob.x1 as usize).min(gw), (blob.y1 as usize).min(gh));
        let mut out = HandRegion { label: blob.label, x0: bx0, y0: by0, x1: bx1, y1: by1, area: blob.area, r: 1.0, ..HandRegion::default() };

        // Farthest blob pixel from the entry: the tip.
        let mut far = 0.0f32;
        let mut tip = (bx0, by0);
        for y in by0..by1 {
            let row = &labels[y * gw + bx0..y * gw + bx1];
            let dy = y as f32 + 0.5 - e.1;
            // Row ends are the farthest pixels of a row from any point, enough for a max.
            if let (Some(a), Some(b)) = (row.iter().position(|&l| l == blob.label), row.iter().rposition(|&l| l == blob.label)) {
                for x in [bx0 + a, bx0 + b] {
                    let dx = x as f32 + 0.5 - e.0;
                    let d2 = dx * dx + dy * dy;
                    if d2 > far {
                        far = d2;
                        tip = (x, y);
                    }
                }
            }
        }
        far = far.sqrt();

        let nbins = ((far as usize) + 2).min(self.prof.len());
        let use_profile = nbins >= 2 && self.pos.len() >= nbins && self.sorted.len() >= nbins;
        if use_profile {
            self.prof[..nbins].fill(0.0);
        }

        // One pass: widest inscribed circle per distance-from-tip bin, and the cone-rule palm.
        let mut cone = (0.0f32, bx0, by0);
        let mut widest = 0.0f32;
        let mut any = false;
        for y in by0..by1 {
            let lrow = &labels[y * gw + bx0..y * gw + bx1];
            let drow = &dist[y * gw + bx0..y * gw + bx1];
            for (i, (&l, &d)) in lrow.iter().zip(drow).enumerate() {
                if l != blob.label {
                    continue;
                }
                any = true;
                widest = widest.max(d);
                let dx = (bx0 + i) as f32 + 0.5 - e.0;
                let dy = y as f32 + 0.5 - e.1;
                let from_tip = (far - (dx * dx + dy * dy).sqrt()).max(0.0);
                if d > cone.0 && from_tip <= TIP_CONE * d {
                    cone = (d, bx0 + i, y);
                }
                if use_profile {
                    let bin = (from_tip as usize).min(nbins - 1);
                    if d > self.prof[bin] {
                        self.prof[bin] = d;
                        self.pos[bin] = (y * gw + bx0 + i) as u32;
                    }
                }
            }
        }
        if !any || cone.0 <= 0.0 {
            return None;
        }

        let mut best = cone;
        let mut best_bin = None;
        let mut wrist = None;
        if use_profile {
            let thick = self.prepare_profile(nbins);
            self.nbins = nbins;
            self.thick = thick;
            match self.profile_hand(nbins, thick, far, need_wrist) {
                Some((bin, w)) => {
                    best_bin = Some(bin);
                    wrist = w;
                }
                // The cone rule landed on a finger: take the first thick part behind the fingers instead.
                None if cone.0 < thick => best_bin = self.profile_knee(nbins, thick),
                None => {}
            }
            if let Some(bin) = best_bin {
                let i = self.pos[bin] as usize;
                best = (self.prof[bin], i % gw, i / gw);
            }
        }
        if need_wrist && wrist.is_none() {
            return None;
        }
        out.cx = best.1 as f32 + 0.5;
        out.cy = best.2 as f32 + 0.5;
        out.r = (best.0 - 0.5).max(1.0);
        out.widest = (widest - 0.5).max(1.0);

        let (vx, vy) = (e.0 - out.cx, e.1 - out.cy);
        let norm = (vx * vx + vy * vy).sqrt();
        if norm < 1e-3 {
            return None;
        }
        out.ux = vx / norm;
        out.uy = vy / norm;
        out.trimmed = true;
        let (tx, ty) = (tip.0 as f32 + 0.5 - out.cx, tip.1 as f32 + 0.5 - out.cy);
        // Bins count grid pixels from the tip toward the entry, so a bin difference is a distance along the cut normal.
        let from_tip = far - norm;
        out.back = match wrist {
            Some(w) => (w as f32 - from_tip + WRIST_MARGIN * out.r).max(MIN_BACK * out.r),
            None => {
                let mut back = BACK * out.r;
                if use_profile {
                    if let Some(len) = self.blade_length(nbins, best.0) {
                        back = back.max(len - from_tip);
                    }
                }
                back
            }
        };
        // The reach must not bite into the stretch between the palm and a distant cut.
        let reach = (REACH * out.r).max((tx * tx + ty * ty).sqrt() + 1.5).max(out.back + 1.5 * out.r);
        out.reach2 = reach * reach;

        let sx0 = bx0.max((out.cx - reach - 1.0).max(0.0) as usize);
        let sy0 = by0.max((out.cy - reach - 1.0).max(0.0) as usize);
        let sx1 = bx1.min((out.cx + reach + 1.0) as usize + 1);
        let sy1 = by1.min((out.cy + reach + 1.0) as usize + 1);
        let (mut x0, mut y0, mut x1, mut y1, mut area) = (usize::MAX, usize::MAX, 0usize, 0usize, 0u32);
        for y in sy0..sy1 {
            for x in sx0..sx1 {
                if labels[y * gw + x] == blob.label && out.contains(x, y) {
                    x0 = x0.min(x);
                    x1 = x1.max(x + 1);
                    y0 = y0.min(y);
                    y1 = y1.max(y + 1);
                    area += 1;
                }
            }
        }
        if area == 0 {
            return None;
        }
        out.x0 = x0;
        out.y0 = y0;
        out.x1 = x1;
        out.y1 = y1;
        out.area = area;
        Some(out)
    }

    /// Fills gaps in the profile and returns the width above which a part counts as thick.
    fn prepare_profile(&mut self, nbins: usize) -> f32 {
        let prof = &mut self.prof[..nbins];
        // Empty bins (possible on thin diagonal parts) inherit the previous width.
        for d in 1..nbins {
            if prof[d] <= 0.0 {
                prof[d] = prof[d - 1];
                self.pos[d] = self.pos[d - 1];
            }
        }
        let sorted = &mut self.sorted[..nbins];
        sorted.copy_from_slice(prof);
        let k = ((THICK_QUANTILE * (nbins - 1) as f32) as usize).min(nbins - 1);
        let (_, q, _) = sorted.select_nth_unstable_by(k, |a, b| a.total_cmp(b));
        THICK * *q
    }

    /// Palm bin (first thick part with a narrower wrist behind it) and wrist bin, walking from the tip. `sure` drops passed-over palms.
    fn profile_hand(&self, nbins: usize, thick: f32, far: f32, sure: bool) -> Option<(usize, Option<usize>)> {
        let prof = &self.prof[..nbins];
        let mut peak = (0.0f32, 0usize);
        let mut found = None;
        let mut passed = None;
        let mut fresh = false;
        let mut limit = nbins;
        for d in 0..nbins {
            if d > limit && !fresh {
                break;
            }
            let r = prof[d];
            if r > peak.0 {
                peak = (r, d);
                fresh = true;
            } else if fresh && peak.0 >= thick && r <= (1.0 - DIP) * peak.0 && peak.0 - r >= DIP_PX {
                let near_tip = peak.1 as f32 <= PEAK_CONE * peak.0;
                let clear_of_rim = far - d as f32 >= RIM_CLEAR * peak.0;
                // Curled fingers form a lobe with a gap behind it, a lone finger has a knuckle: the palm is still ahead.
                let lobe = self.ahead(nbins, d, LOBE_LOOK * peak.0) > LOBE_GROW * peak.0;
                if lobe || self.ahead(nbins, d, FINGER_LOOK * peak.0) > FINGER_GROW * peak.0 {
                    // Unless nothing behind it has a wrist of its own, as with a hand in front of a wide sleeve.
                    if near_tip && clear_of_rim {
                        passed = Some((peak.0, peak.1, d));
                    }
                    continue;
                }
                if !(near_tip && clear_of_rim) {
                    break;
                }
                if found.is_none() {
                    // Bent fingers can be as wide as the palm: a wider part with its own wrist shortly behind takes over.
                    limit = d + (LOBE_LOOK * peak.0) as usize;
                }
                found = Some((peak.0, peak.1, d));
                fresh = false;
            }
        }
        let (m, dm, dip) = found.or(passed.filter(|_| !sure))?;
        let first = (0..=dm).find(|&d| prof[d] >= 0.95 * m).unwrap_or(dm);
        let last = (dm..dip).rev().find(|&d| prof[d] >= 0.95 * m).unwrap_or(dm);
        // The wrist: the first place behind the dip where the outline stops narrowing.
        let look = ((FLAT_LOOK * m) as usize).max(2);
        let wrist = (dip..nbins.min(last + (WRIST_REACH * m) as usize + 1)).find(|&d| {
            let end = (d + look).min(nbins - 1);
            let low = prof[d + 1..=end].iter().cloned().fold(prof[d], f32::min);
            prof[d] - low <= FLAT * m
        });
        let wrist = wrist.filter(|_| (last - first) as f32 <= PLATEAU_MAX * m);
        let (a, b) = match wrist {
            // With a wrist the palm is the widest part next to it, also when fingers held together are as wide.
            Some(w) => (first.max(w.saturating_sub((2.0 * m) as usize)), last.min(w.saturating_sub((0.6 * m) as usize)).max(first)),
            // Else take the tip-side end of the plateau and the best circle within three quarters of a radius.
            None => (first, ((first as f32 + 0.75 * m) as usize).min(nbins - 1)),
        };
        let mut best = a;
        for d in a..=b.max(a) {
            if prof[d] > prof[best] {
                best = d;
            }
        }
        Some((best, wrist))
    }

    #[cfg(test)]
    fn profile_peak(&self, nbins: usize, thick: f32, far: f32) -> Option<usize> {
        self.profile_hand(nbins, thick, far, false).map(|p| p.0)
    }

    /// Distance from the tip at which a hand seen edge-on ends, when the palm of radius `r` looks like one.
    fn blade_length(&self, nbins: usize, r: f32) -> Option<f32> {
        let k = BLADE_LEN;
        let d = (0..nbins).find(|&d| d as f32 >= k * self.prof[d])?;
        if r < BLADE_RATIO * self.prof[d] {
            Some(d as f32)
        } else {
            None
        }
    }

    /// Widest part of the profile in the `len` bins from `from` toward the arm.
    fn ahead(&self, nbins: usize, from: usize, len: f32) -> f32 {
        let end = ((from as f32 + len.max(0.0)) as usize + 1).min(nbins).min(self.prof.len());
        let start = from.min(end);
        self.prof[start..end].iter().cloned().fold(0.0f32, f32::max)
    }

    /// First thick part of the blob seen from the tip, and the best circle shortly behind it.
    fn profile_knee(&self, nbins: usize, thick: f32) -> Option<usize> {
        let prof = &self.prof[..nbins];
        let first = (0..nbins).find(|&d| prof[d] >= thick)?;
        let mut best = first;
        let mut d = first;
        while d < nbins && (d - first) as f32 <= KNEE_REACH * prof[best] {
            if prof[d] > prof[best] {
                best = d;
            }
            d += 1;
        }
        Some(best)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cc::Labeler;
    use crate::dt::DistMap;
    use crate::shapes;

    struct Scene {
        gw: usize,
        gh: usize,
        disc: Disc,
        lab: Labeler,
        dm: DistMap,
        rf: RegionFinder,
    }

    fn analyse(cov: &[f32], gw: usize, gh: usize) -> Scene {
        let mut disc = Disc::default();
        disc.set(gw, gh, gw as f32 / 2.0, gh as f32 / 2.0, 0.47 * gw.min(gh) as f32);
        let mask: Vec<u8> = cov.iter().map(|&c| (c > 0.5) as u8).collect();
        let mut lab = Labeler::default();
        lab.resize(gw, gh);
        lab.run(&mask, &disc, 20);
        let mut dm = DistMap::default();
        dm.resize(gw, gh);
        dm.run(&lab.labels, &lab.row_ext);
        let mut rf = RegionFinder::default();
        rf.resize(gw, gh);
        Scene { gw, gh, disc, lab, dm, rf }
    }

    #[test]
    fn entry_of_an_arm_from_the_right() {
        let (gw, gh) = (200, 200);
        let mut cov = vec![0.0f32; gw * gh];
        shapes::capsule(&mut cov, gw, gh, 100.0, 110.0, 260.0, 110.0, 14.0);
        let s = analyse(&cov, gw, gh);
        assert_eq!(s.lab.blobs.len(), 1);
        let e = find_entry(&s.lab.labels, gw, &s.disc, &s.lab.blobs[0]).expect("entry");
        assert!(!e.crossing);
        assert!(e.x > 185.0 && (e.y - 110.0).abs() < 3.0, "entry {e:?}");
    }

    #[test]
    fn strip_across_the_disc_is_crossing() {
        let (gw, gh) = (200, 200);
        let mut cov = vec![0.0f32; gw * gh];
        shapes::capsule(&mut cov, gw, gh, 60.0, -40.0, 70.0, 240.0, 6.0);
        let mut s = analyse(&cov, gw, gh);
        let e = find_entry(&s.lab.labels, gw, &s.disc, &s.lab.blobs[0]).expect("entry");
        assert!(e.crossing);
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &s.lab.blobs[0], Some(e));
        assert!(!r.trimmed);
        assert_eq!(r.area, s.lab.blobs[0].area);
    }

    #[test]
    fn free_blob_is_taken_whole() {
        let (gw, gh) = (200, 200);
        let mut cov = vec![0.0f32; gw * gh];
        shapes::capsule(&mut cov, gw, gh, 80.0, 100.0, 120.0, 100.0, 20.0);
        let mut s = analyse(&cov, gw, gh);
        let b = s.lab.blobs[0];
        assert!(find_entry(&s.lab.labels, gw, &s.disc, &b).is_none());
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &b, None);
        assert!(!r.trimmed);
        assert_eq!((r.x0, r.y0, r.x1, r.y1), (b.x0 as usize, b.y0 as usize, b.x1 as usize, b.y1 as usize));
        assert!((r.r - 19.5).abs() < 1.5, "r {}", r.r);
        assert!((r.cy - 100.0).abs() < 2.0);
    }

    fn check_hand(angle: f32, gw: usize, gh: usize) {
        let mut cov = vec![0.0f32; gw * gh];
        let (cx, cy, pw) = (gw as f32 * 0.5, gh as f32 * 0.5, gw as f32 * 0.16);
        let truth = shapes::hand(&mut cov, gw, gh, cx, cy, pw, angle, 10.0, [1.0; 5]);
        let mut s = analyse(&cov, gw, gh);
        assert_eq!(s.lab.blobs.len(), 1, "angle {angle}");
        let b = s.lab.blobs[0];
        let e = find_entry(&s.lab.labels, gw, &s.disc, &b).expect("entry");
        assert!(!e.crossing, "angle {angle}");
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, s.gw, s.gh, &b, Some(e));
        assert!(r.trimmed);
        let d = ((r.cx - cx).powi(2) + (r.cy - cy).powi(2)).sqrt();
        assert!(d < 0.35 * pw, "angle {angle}: palm centre off by {d}");
        assert!((r.r - 0.5 * pw).abs() < 0.2 * pw, "angle {angle}: palm radius {} for palm width {pw}", r.r);
        let got = [r.x0 as f32, r.y0 as f32, r.x1 as f32, r.y1 as f32];
        let iou = shapes::iou(&got, &truth);
        assert!(iou > 0.72, "angle {angle}: iou {iou}, got {got:?}, truth {truth:?}");
        assert!(r.area < b.area, "angle {angle}: forearm must be cut");
        // The far end of the forearm is outside the hand region.
        let (ax, ay) = (cx - angle.cos() * 2.4 * pw, cy - angle.sin() * 2.4 * pw);
        assert!(!r.contains(ax as usize, ay as usize), "angle {angle}");
    }

    #[test]
    fn hand_on_forearm_is_trimmed_at_the_wrist() {
        for k in 0..12 {
            check_hand(k as f32 * core::f32::consts::TAU / 12.0 + 0.1, 220, 220);
        }
    }

    #[test]
    fn hand_region_on_a_wide_grid() {
        check_hand(core::f32::consts::PI, 256, 192);
        check_hand(-core::f32::consts::FRAC_PI_2, 256, 192);
    }

    #[test]
    fn fist_on_forearm_keeps_the_fist() {
        let (gw, gh) = (220, 220);
        let mut cov = vec![0.0f32; gw * gh];
        let pw = 40.0;
        let truth = shapes::hand(&mut cov, gw, gh, 110.0, 110.0, pw, core::f32::consts::PI, 10.0, [0.0; 5]);
        let mut s = analyse(&cov, gw, gh);
        let b = s.lab.blobs[0];
        let e = find_entry(&s.lab.labels, gw, &s.disc, &b).expect("entry");
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &b, Some(e));
        assert!(r.trimmed);
        let got = [r.x0 as f32, r.y0 as f32, r.x1 as f32, r.y1 as f32];
        assert!(shapes::iou(&got, &truth) > 0.6, "got {got:?}, truth {truth:?}");
        assert!((r.x1 as f32) < 110.0 + 1.6 * pw, "box runs down the arm: {got:?}");
    }

    fn finder_with(profile: &[f32]) -> (RegionFinder, usize) {
        let mut rf = RegionFinder::default();
        rf.resize(profile.len(), 0);
        rf.prof[..profile.len()].copy_from_slice(profile);
        for (i, p) in rf.pos.iter_mut().enumerate() {
            *p = i as u32;
        }
        (rf, profile.len())
    }

    // Width profile from the tip: linear ramps between (bin, width) knots.
    fn ramp(knots: &[(usize, f32)]) -> Vec<f32> {
        let mut out = Vec::new();
        for pair in knots.windows(2) {
            let ((a, wa), (b, wb)) = (pair[0], pair[1]);
            for d in a..b {
                out.push(wa + (wb - wa) * (d - a) as f32 / (b - a) as f32);
            }
        }
        out
    }

    #[test]
    fn profile_peak_is_the_palm_before_the_wrist() {
        // Fingers, palm of radius 20 at bin 50, wrist of 14, arm of 16 to the rim.
        let prof = ramp(&[(0, 1.0), (30, 6.0), (50, 20.0), (75, 14.0), (160, 16.0), (161, 16.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        assert!(thick > 5.0 && thick < 9.0, "thick {thick}");
        let bin = rf.profile_peak(n, thick, n as f32).expect("palm");
        assert!((bin as i32 - 50).abs() <= 2, "bin {bin}");
    }

    #[test]
    fn profile_peak_skips_a_finger_lobe() {
        // Curled fingers bulge to 9, a gap narrows to 6, then the palm of 20 and a wrist.
        let prof = ramp(&[(0, 1.0), (10, 9.0), (16, 6.0), (36, 20.0), (60, 13.0), (150, 15.0), (151, 15.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        let bin = rf.profile_peak(n, thick, n as f32).expect("palm");
        assert!((bin as i32 - 36).abs() <= 2, "bin {bin}");
    }

    #[test]
    fn profile_peak_prefers_the_palm_behind_a_finger_bundle() {
        // Side view of a curved hand: bent fingers as wide as 11, the palm of 15 behind them, wrist, arm.
        let prof = ramp(&[(0, 1.0), (28, 11.2), (34, 9.9), (60, 10.4), (72, 14.8), (92, 11.0), (130, 14.5), (144, 2.0), (145, 2.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        let bin = rf.profile_peak(n, thick, n as f32).expect("palm");
        assert!((bin as i32 - 72).abs() <= 2, "bin {bin}");
        // Without a wrist behind the wider part the finger-side peak stays.
        let prof = ramp(&[(0, 1.0), (28, 11.2), (34, 9.9), (60, 10.4), (72, 14.8), (144, 14.8), (145, 14.8)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        let bin = rf.profile_peak(n, thick, n as f32).expect("palm");
        assert!((bin as i32 - 28).abs() <= 2, "bin {bin}");
    }

    #[test]
    fn profile_peak_ignores_thin_parts_and_far_peaks() {
        // A finger with a knuckle, far thinner than the arm, then an arm that only narrows near the rim.
        let prof = ramp(&[(0, 1.0), (8, 4.0), (12, 3.0), (40, 3.5), (60, 20.0), (200, 20.0), (230, 12.0), (231, 12.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        assert!(thick > 4.0, "thick {thick}");
        assert_eq!(rf.profile_peak(n, thick, n as f32), None);
    }

    #[test]
    fn profile_peak_rejects_a_narrowing_at_the_rim() {
        // The blob only narrows where the rim cuts it, closer than RIM_CLEAR radii to the entry.
        let prof = ramp(&[(0, 1.0), (30, 20.0), (60, 20.0), (80, 12.0), (81, 12.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        assert_eq!(rf.profile_peak(n, thick, n as f32), None);
    }

    #[test]
    fn profile_knee_takes_the_first_thick_part() {
        // Thin fingers, then a hand of 12 that runs into an arm of 12 with no wrist.
        let prof = ramp(&[(0, 1.0), (40, 3.0), (52, 12.0), (160, 12.5), (161, 12.5)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        assert_eq!(rf.profile_peak(n, thick, n as f32), None);
        let bin = rf.profile_knee(n, thick).expect("knee");
        assert!(bin >= 44 && bin <= 62, "bin {bin}");
        assert_eq!(rf.profile_knee(n, 99.0), None);
    }

    #[test]
    fn wrist_is_where_the_outline_settles() {
        // Palm of 20 at bin 50, narrowing into an arm of 13 from bin 64 on.
        let prof = ramp(&[(0, 1.0), (30, 6.0), (50, 20.0), (64, 13.0), (160, 13.5), (161, 13.5)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        let (palm, wrist) = rf.profile_hand(n, thick, n as f32, false).expect("palm");
        assert!((palm as i32 - 50).abs() <= 2, "palm {palm}");
        let w = wrist.expect("wrist");
        assert!((60..=68).contains(&w), "wrist {w}");
    }

    #[test]
    fn pixel_noise_on_a_finger_is_not_a_wrist() {
        // A pointing finger of 8 with a wobble of under a pixel, then a palm of 14, a wrist of 12 and the arm.
        let prof = ramp(&[(0, 1.0), (8, 8.0), (20, 8.0), (21, 7.2), (26, 8.0), (45, 8.0), (60, 14.0), (75, 12.0), (160, 13.0), (161, 13.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        assert!(thick < 8.0, "the finger must count as thick for this test, thick {thick}");
        let bin = rf.profile_peak(n, thick, n as f32).expect("palm");
        assert!((bin as i32 - 60).abs() <= 2, "bin {bin}");
    }

    #[test]
    fn hand_in_front_of_a_wide_sleeve_keeps_its_palm() {
        // Palm of 12, wrist of 9, then a cuff: the sleeve is wider than the hand and has no wrist of its own.
        let prof = ramp(&[(0, 1.0), (20, 5.0), (36, 12.0), (48, 9.0), (56, 9.0), (58, 18.0), (150, 22.0), (160, 6.0), (161, 6.0)]);
        let (mut rf, n) = finder_with(&prof);
        let thick = rf.prepare_profile(n);
        let (palm, wrist) = rf.profile_hand(n, thick, n as f32, false).expect("palm");
        assert!((palm as i32 - 36).abs() <= 2, "palm {palm}");
        assert!(wrist.is_some_and(|w| (44..=56).contains(&w)), "wrist {wrist:?}");
        // A blob that crosses the disc needs a palm that was never in doubt.
        assert_eq!(rf.profile_hand(n, thick, n as f32, true), None);
    }

    #[test]
    fn blade_length_follows_the_width_at_the_wrist() {
        // A flat hand seen edge-on thickens slowly from 4 near the tip to 8 far down the arm.
        let prof = ramp(&[(0, 1.0), (4, 4.0), (164, 8.0), (165, 8.0)]);
        let (rf, n) = finder_with(&prof);
        let len = rf.blade_length(n, 3.5).expect("blade");
        assert!((len - 36.0).abs() <= 2.0, "len {len}");
        // A palm as wide as the arm is a fist, not a blade.
        assert_eq!(rf.blade_length(n, 6.0), None);
    }

    #[test]
    fn hand_reaching_across_the_far_rim_is_trimmed() {
        // Fingers held together cross the right rim while the arm crosses the left one.
        let (gw, gh) = (220, 220);
        let mut cov = vec![0.0f32; gw * gh];
        let (cx, cy, pw) = (166.0, 110.0, 40.0);
        shapes::hand(&mut cov, gw, gh, cx, cy, pw, 0.0, 10.0, [0.0, 1.0, 1.0, 1.0, 1.0]);
        let mut s = analyse(&cov, gw, gh);
        assert_eq!(s.lab.blobs.len(), 1);
        let b = s.lab.blobs[0];
        let e = find_entry(&s.lab.labels, gw, &s.disc, &b).expect("entry");
        assert!(e.crossing && e.other.is_some(), "entry {e:?}");
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &b, Some(e));
        assert!(r.trimmed, "a hand with a wrist is cut even when it crosses the disc");
        let d = ((r.cx - cx).powi(2) + (r.cy - cy).powi(2)).sqrt();
        assert!(d < 0.4 * pw, "palm centre off by {d}");
        assert!(r.contains(cx as usize, cy as usize) && r.contains((cx + 0.9 * pw) as usize, cy as usize));
        assert!(!r.contains((cx - 2.4 * pw) as usize, cy as usize), "the forearm must be cut");
        assert!((r.x0 as f32) > cx - 1.6 * pw, "box runs down the arm: x0 {}", r.x0);
    }

    #[test]
    fn region_reports_the_widest_circle_of_the_blob() {
        let (gw, gh) = (200, 200);
        let mut cov = vec![0.0f32; gw * gh];
        shapes::capsule(&mut cov, gw, gh, 80.0, 100.0, 120.0, 100.0, 20.0);
        let mut s = analyse(&cov, gw, gh);
        let b = s.lab.blobs[0];
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &b, None);
        assert!((r.widest - 19.5).abs() < 1.5, "widest {}", r.widest);
        let mut cov = vec![0.0f32; gw * gh];
        shapes::hand(&mut cov, gw, gh, 100.0, 100.0, 36.0, 0.0, 10.0, [1.0; 5]);
        let mut s = analyse(&cov, gw, gh);
        let b = s.lab.blobs[0];
        let e = find_entry(&s.lab.labels, gw, &s.disc, &b);
        let r = s.rf.hand_region(&s.lab.labels, &s.dm.dist, gw, gh, &b, e);
        assert!(r.widest >= r.r - 0.01 && r.widest > 12.0, "widest {} r {}", r.widest, r.r);
    }

    #[test]
    fn profile_gaps_inherit_the_previous_width() {
        let (mut rf, n) = finder_with(&[2.0, 0.0, 0.0, 5.0, 0.0, 6.0]);
        rf.prepare_profile(n);
        assert_eq!(&rf.prof[..n], &[2.0, 2.0, 2.0, 5.0, 5.0, 6.0]);
        assert_eq!(&rf.pos[..n], &[0, 0, 0, 3, 3, 5]);
        assert_eq!(rf.ahead(n, 4, 100.0), 6.0);
        assert_eq!(rf.ahead(n, 99, 5.0), 0.0);
    }

    #[test]
    fn degenerate_inputs_do_not_panic() {
        let b = Blob { label: 1, area: 4, x0: 0, y0: 0, x1: 2, y1: 2, rim_px: 0 };
        let mut rf = RegionFinder::default();
        rf.resize(4, 4);
        let r = rf.hand_region(&[], &[], 4, 4, &b, None);
        assert!(!r.trimmed);
        let disc = Disc::default();
        assert!(find_entry(&[], 0, &disc, &b).is_none());
    }
}

//! Greedy IoU tracker with exponential smoothing and stable ids.

use crate::{det, DET_STRIDE, MAX_DETS};

pub const MAX_TRACKS: usize = 12;
/// Consecutive hits before a track is reported.
pub const CONFIRM_HITS: u32 = 3;
/// A confirmed track is dropped once it has missed more than this many frames.
pub const MAX_MISSES: u32 = 6;
const MIN_IOU: f32 = 0.1;
const BOX_ALPHA: f32 = 0.5;
const SCORE_ALPHA: f32 = 0.35;
const MAX_ID: u32 = 9999;

/// One scored hand box from the current frame, normalised coordinates.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Obs {
    pub bbox: [f32; 4],
    pub score: f32,
    pub palm: [f32; 3],
    pub rim: bool,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Track {
    pub id: u32,
    pub bbox: [f32; 4],
    pub score: f32,
    pub raw: f32,
    pub palm: [f32; 3],
    pub rim: bool,
    pub age: u32,
    pub hits: u32,
    pub misses: u32,
    pub confirmed: bool,
    pub live: bool,
}

pub struct Tracker {
    tracks: [Track; MAX_TRACKS],
    next_id: u32,
}

impl Default for Tracker {
    fn default() -> Self {
        Self::new()
    }
}

fn iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let iw = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0);
    let ih = (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let inter = iw * ih;
    let ua = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0) + (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0) - inter;
    if ua > 0.0 {
        inter / ua
    } else {
        0.0
    }
}

/// Match quality: IoU, or a small positive value when a box centre still lies inside the other box.
fn affinity(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let v = iou(a, b);
    if v >= MIN_IOU {
        return v;
    }
    let (ax, ay) = ((a[0] + a[2]) * 0.5, (a[1] + a[3]) * 0.5);
    let (bx, by) = ((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5);
    let a_in_b = ax >= b[0] && ax <= b[2] && ay >= b[1] && ay <= b[3];
    let b_in_a = bx >= a[0] && bx <= a[2] && by >= a[1] && by <= a[3];
    if a_in_b || b_in_a {
        MIN_IOU * 0.5 + v * 0.5
    } else {
        0.0
    }
}

impl Tracker {
    pub fn new() -> Self {
        Tracker { tracks: [Track::default(); MAX_TRACKS], next_id: 1 }
    }

    pub fn reset(&mut self) {
        *self = Self::new();
    }

    pub fn tracks(&self) -> impl Iterator<Item = &Track> {
        self.tracks.iter().filter(|t| t.live)
    }

    /// Feeds one frame of observations.
    pub fn update(&mut self, obs: &[Obs]) {
        let n = obs.len().min(MAX_TRACKS);
        let obs = &obs[..n];
        let mut obs_used = [false; MAX_TRACKS];
        let mut trk_used = [false; MAX_TRACKS];
        loop {
            let mut best = (0.0f32, usize::MAX, usize::MAX);
            for (ti, t) in self.tracks.iter().enumerate() {
                if !t.live || trk_used[ti] {
                    continue;
                }
                for (oi, o) in obs.iter().enumerate() {
                    if obs_used[oi] {
                        continue;
                    }
                    let a = affinity(&t.bbox, &o.bbox);
                    if a > best.0 {
                        best = (a, ti, oi);
                    }
                }
            }
            if best.1 == usize::MAX {
                break;
            }
            let (_, ti, oi) = best;
            trk_used[ti] = true;
            obs_used[oi] = true;
            let t = &mut self.tracks[ti];
            let o = &obs[oi];
            for k in 0..4 {
                t.bbox[k] += BOX_ALPHA * (o.bbox[k] - t.bbox[k]);
            }
            for k in 0..3 {
                t.palm[k] += BOX_ALPHA * (o.palm[k] - t.palm[k]);
            }
            t.score += SCORE_ALPHA * (o.score - t.score);
            t.raw = o.score;
            t.rim = o.rim;
            t.age += 1;
            t.hits += 1;
            t.misses = 0;
            if t.hits >= CONFIRM_HITS {
                t.confirmed = true;
            }
        }
        for (ti, t) in self.tracks.iter_mut().enumerate() {
            if !t.live || trk_used[ti] {
                continue;
            }
            t.misses += 1;
            t.hits = 0;
            t.age += 1;
            // An unconfirmed track gets no second chance, so noise never builds up to a report.
            if !t.confirmed || t.misses > MAX_MISSES {
                t.live = false;
            }
        }
        for (oi, o) in obs.iter().enumerate() {
            if obs_used[oi] {
                continue;
            }
            if let Some(slot) = self.tracks.iter().position(|t| !t.live) {
                let id = self.next_id;
                self.next_id = if id >= MAX_ID { 1 } else { id + 1 };
                self.tracks[slot] = Track {
                    id,
                    bbox: o.bbox,
                    score: o.score,
                    raw: o.score,
                    palm: o.palm,
                    rim: o.rim,
                    age: 1,
                    hits: 1,
                    misses: 0,
                    confirmed: CONFIRM_HITS <= 1,
                    live: true,
                };
            }
        }
    }

    /// Writes confirmed tracks with smoothed score at or above `min_score`, best first. Returns the count.
    pub fn report(&self, min_score: f32, out: &mut [f32]) -> usize {
        let cap = (out.len() / DET_STRIDE).min(MAX_DETS);
        let mut order = [usize::MAX; MAX_TRACKS];
        let mut n = 0usize;
        for (ti, t) in self.tracks.iter().enumerate() {
            if !(t.live && t.confirmed && t.score >= min_score) {
                continue;
            }
            let mut pos = n;
            while pos > 0 && self.tracks[order[pos - 1]].score < t.score {
                order[pos] = order[pos - 1];
                pos -= 1;
            }
            order[pos] = ti;
            n += 1;
        }
        let n = n.min(cap);
        for (k, &ti) in order[..n].iter().enumerate() {
            let t = &self.tracks[ti];
            let rec = &mut out[k * DET_STRIDE..(k + 1) * DET_STRIDE];
            rec[det::ID] = t.id as f32;
            rec[det::SCORE] = t.score.clamp(0.0, 1.0);
            rec[det::X0] = t.bbox[0];
            rec[det::Y0] = t.bbox[1];
            rec[det::X1] = t.bbox[2];
            rec[det::Y1] = t.bbox[3];
            rec[det::RAW] = t.raw;
            rec[det::AGE] = t.age as f32;
            rec[det::PALM_X] = t.palm[0];
            rec[det::PALM_Y] = t.palm[1];
            rec[det::PALM_R] = t.palm[2];
            let flags = if t.rim { det::FLAG_RIM } else { 0 } | if t.misses > 0 { det::FLAG_COAST } else { 0 };
            rec[det::FLAGS] = flags as f32;
        }
        n
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn obs(x: f32, y: f32, s: f32) -> Obs {
        Obs { bbox: [x, y, x + 0.3, y + 0.3], score: s, palm: [x + 0.15, y + 0.15, 0.08], rim: true }
    }

    #[test]
    fn appears_after_three_hits_with_a_stable_id() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        t.update(&[obs(0.2, 0.2, 0.9)]);
        assert_eq!(t.report(0.5, &mut out), 0);
        t.update(&[obs(0.21, 0.2, 0.9)]);
        assert_eq!(t.report(0.5, &mut out), 0);
        t.update(&[obs(0.22, 0.21, 0.9)]);
        assert_eq!(t.report(0.5, &mut out), 1);
        let id = out[det::ID];
        assert_eq!(id, 1.0);
        assert_eq!(out[det::AGE], 3.0);
        for k in 0..20 {
            t.update(&[obs(0.22 + 0.01 * k as f32, 0.21, 0.9)]);
            assert_eq!(t.report(0.5, &mut out), 1);
            assert_eq!(out[det::ID], id);
            assert_eq!(out[det::FLAGS], det::FLAG_RIM as f32);
        }
        assert!(out[det::X0] > 0.35, "box follows the hand, x0 {}", out[det::X0]);
        assert!((out[det::SCORE] - 0.9).abs() < 1e-3);
    }

    #[test]
    fn coasts_then_drops() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        for _ in 0..4 {
            t.update(&[obs(0.4, 0.4, 0.8)]);
        }
        assert_eq!(t.report(0.5, &mut out), 1);
        for k in 1..=MAX_MISSES {
            t.update(&[]);
            assert_eq!(t.report(0.5, &mut out), 1, "still coasting at miss {k}");
            assert_eq!(out[det::FLAGS] as u32 & det::FLAG_COAST, det::FLAG_COAST);
        }
        t.update(&[]);
        assert_eq!(t.report(0.5, &mut out), 0);
        assert_eq!(t.tracks().count(), 0);
    }

    #[test]
    fn coasting_track_recovers_its_id() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        for _ in 0..3 {
            t.update(&[obs(0.4, 0.4, 0.8)]);
        }
        t.update(&[]);
        t.update(&[]);
        t.update(&[obs(0.42, 0.4, 0.8)]);
        assert_eq!(t.report(0.5, &mut out), 1);
        assert_eq!(out[det::ID], 1.0);
        assert_eq!(out[det::FLAGS] as u32 & det::FLAG_COAST, 0);
    }

    #[test]
    fn unconfirmed_track_dies_on_first_miss() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        t.update(&[obs(0.1, 0.1, 0.9)]);
        t.update(&[obs(0.1, 0.1, 0.9)]);
        t.update(&[]);
        assert_eq!(t.tracks().count(), 0);
        t.update(&[obs(0.1, 0.1, 0.9)]);
        t.update(&[obs(0.1, 0.1, 0.9)]);
        assert_eq!(t.report(0.5, &mut out), 0);
    }

    #[test]
    fn two_hands_keep_separate_ids_and_sort_by_score() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        for k in 0..6 {
            let dx = 0.01 * k as f32;
            t.update(&[obs(0.05 + dx, 0.1, 0.7), obs(0.6 - dx, 0.5, 0.95)]);
        }
        assert_eq!(t.report(0.5, &mut out), 2);
        assert_eq!(out[det::ID], 2.0);
        assert_eq!(out[DET_STRIDE + det::ID], 1.0);
        assert!(out[det::SCORE] > out[DET_STRIDE + det::SCORE]);
        // Swapping the order of observations does not swap identities.
        t.update(&[obs(0.54, 0.5, 0.95), obs(0.11, 0.1, 0.7)]);
        assert_eq!(t.report(0.5, &mut out), 2);
        assert_eq!(out[det::ID], 2.0);
        assert!(out[det::X0] > 0.4);
    }

    #[test]
    fn low_scores_are_tracked_but_not_reported() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        for _ in 0..5 {
            t.update(&[obs(0.3, 0.3, 0.2)]);
        }
        assert_eq!(t.tracks().count(), 1);
        assert_eq!(t.report(0.5, &mut out), 0);
        assert_eq!(t.report(0.1, &mut out), 1);
    }

    #[test]
    fn report_is_capped_and_bounded() {
        let mut t = Tracker::new();
        let many: Vec<Obs> = (0..MAX_TRACKS + 4).map(|k| obs((k % 4) as f32 * 0.25, (k / 4) as f32 * 0.25, 0.9)).collect();
        for _ in 0..3 {
            t.update(&many);
        }
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        assert_eq!(t.report(0.5, &mut out), MAX_DETS);
        let mut small = [0f32; DET_STRIDE + 3];
        assert_eq!(t.report(0.5, &mut small), 1);
    }

    #[test]
    fn score_is_smoothed() {
        let mut t = Tracker::new();
        let mut out = [0f32; MAX_DETS * DET_STRIDE];
        for _ in 0..3 {
            t.update(&[obs(0.3, 0.3, 0.9)]);
        }
        t.update(&[obs(0.3, 0.3, 0.1)]);
        assert_eq!(t.report(0.5, &mut out), 1);
        assert!(out[det::SCORE] > 0.5 && out[det::SCORE] < 0.9);
        assert_eq!(out[det::RAW], 0.1);
    }

    #[test]
    fn ids_wrap_without_reusing_zero() {
        let mut t = Tracker::new();
        t.next_id = MAX_ID;
        t.update(&[obs(0.1, 0.1, 0.9)]);
        t.update(&[]);
        t.update(&[obs(0.1, 0.1, 0.9)]);
        assert_eq!(t.tracks().next().map(|t| t.id), Some(1));
    }
}

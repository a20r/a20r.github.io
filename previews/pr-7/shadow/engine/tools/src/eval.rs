//! Evaluation of segmentation, hand boxes and classifier crops on camera-like frames with known subjects.

use crate::camsim::{Composer, Look};
use crate::sources::{self, RealHand, RealPlace};
use crate::{draw_box, draw_circle, draw_text};
use image::RgbaImage;
use std::f32::consts::{PI, TAU};
use std::path::{Path, PathBuf};
use umbra_synth::{hand_bbox, render_hand, render_negative_at, Gesture, HandPose, NegKind, Placement, Rng};
use umbra_vision::{morph, stat, Engine, CROP};

/// Spotlight radius used by the engine by default, fraction of the short side.
pub const SPOT: f32 = 0.47;
/// Smallest palm width that reliably becomes a candidate, fraction of the short side (see `engine::MIN_PALM_R`).
pub const MIN_PALM: f32 = 0.035;
/// Palm width of a hand close to the lens: the hand spans about half the disc or more.
pub const CLOSE_RANGE: (f32, f32) = (0.22, 0.30);
/// A hand counts as visible where the backdrop keeps this share of the brightest light in the disc.
pub const MIN_LIGHT: f32 = 0.3;
/// Main-set palm width range, fractions of the short side.
pub const PALM_RANGE: (f32, f32) = (0.07, 0.22);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Synth,
    Real,
    Neg,
    /// Hand entering: wrist or palm on the rim, part of the hand outside.
    PartlyOutside,
    /// Fingertips past the far rim, so the blob meets the rim twice.
    Across,
    TwoHands,
    Close,
    Small,
    Fist,
    EdgeOn,
    SoftShadow,
    Gradient,
    LowLight,
    /// A real spotlight with a dark surround, a little larger than the engine disc.
    Spotlight,
}

impl Kind {
    pub const STRESS: [Kind; 11] = [
        Kind::PartlyOutside,
        Kind::Across,
        Kind::TwoHands,
        Kind::Close,
        Kind::Small,
        Kind::Fist,
        Kind::EdgeOn,
        Kind::SoftShadow,
        Kind::Gradient,
        Kind::LowLight,
        Kind::Spotlight,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Kind::Synth => "synth",
            Kind::Real => "real",
            Kind::Neg => "neg",
            Kind::PartlyOutside => "partly-outside",
            Kind::Across => "across",
            Kind::TwoHands => "two-hands",
            Kind::Close => "close",
            Kind::Small => "small",
            Kind::Fist => "fist",
            Kind::EdgeOn => "edge-on",
            Kind::SoftShadow => "soft-shadow",
            Kind::Gradient => "gradient",
            Kind::LowLight => "low-light",
            Kind::Spotlight => "spotlight",
        }
    }
}

/// One dark object in a frame with its ground truth.
pub struct Subject {
    /// Shadow coverage of the whole object at frame resolution.
    pub cov: Vec<f32>,
    /// Coverage of the hand part only. Empty for non-hand shapes.
    pub hand: Vec<f32>,
    /// Hand box in pixels: analytic for synthetic hands inside the disc, else the box of the visible hand pixels.
    pub truth: Option<[f32; 4]>,
    /// Palm width in pixels, 0 for non-hand shapes.
    pub palm_px: f32,
    pub is_hand: bool,
}

pub struct Case {
    pub kind: Kind,
    pub index: u64,
    pub w: usize,
    pub h: usize,
    pub subjects: Vec<Subject>,
    pub look: Look,
    pub rgba: Vec<u8>,
    pub note: String,
}

/// Dataset files for real hands. Empty lists when the data directory is missing.
pub struct RealSet {
    pub data: PathBuf,
    pub files: Vec<(&'static str, PathBuf)>,
}

impl RealSet {
    pub fn open(data: &Path, sets: &[&'static str]) -> RealSet {
        let mut files = Vec::new();
        for &s in sets {
            for p in sources::list(data, s) {
                files.push((s, p));
            }
        }
        RealSet { data: data.to_path_buf(), files }
    }

    /// Picks a file so that each set is equally likely.
    fn pick(&self, rng: &mut Rng) -> Option<RealHand> {
        if self.files.is_empty() {
            return None;
        }
        let mut names: Vec<&'static str> = self.files.iter().map(|f| f.0).collect();
        names.dedup();
        for _ in 0..20 {
            let set = names[rng.below(names.len() as u32) as usize];
            let (a, b) = (self.files.iter().position(|f| f.0 == set)?, self.files.iter().rposition(|f| f.0 == set)?);
            let (s, p) = &self.files[a + rng.below((b - a + 1) as u32) as usize];
            if let Some(h) = sources::load(&self.data, s, p) {
                return Some(h);
            }
        }
        None
    }
}

fn mix(seed: u64, kind: Kind, index: u64) -> u64 {
    let mut z = seed ^ (kind as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ index.wrapping_mul(0xD6E8_FEB8_6659_FD93);
    z = (z ^ (z >> 32)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z ^ (z >> 29)
}

fn in_disc(w: usize, h: usize, x: f32, y: f32, k: f32) -> bool {
    let r = SPOT * w.min(h) as f32 * k;
    let (dx, dy) = (x - 0.5 * w as f32, y - 0.5 * h as f32);
    dx * dx + dy * dy <= r * r
}

fn random_in_disc(rng: &mut Rng, w: usize, h: usize, k: f32) -> (f32, f32) {
    let r = SPOT * w.min(h) as f32 * k * rng.f32().sqrt();
    let a = rng.range(0.0, TAU);
    (0.5 * w as f32 + r * a.cos(), 0.5 * h as f32 + r * a.sin())
}

/// How a hand is placed relative to the disc.
#[derive(Clone, Copy, PartialEq)]
enum Fit {
    /// The whole hand box inside.
    Inside,
    /// Wrist near the rim, fingers inside.
    Entering,
    /// Fingertips past the far rim.
    Across,
    /// Anywhere with the palm centre inside.
    Loose,
}

fn pixel_box(cov: &[f32], w: usize, h: usize) -> Option<[f32; 4]> {
    let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0usize, 0usize);
    for y in 0..h {
        for x in 0..w {
            if cov[y * w + x] > 0.5 && in_disc(w, h, x as f32 + 0.5, y as f32 + 0.5, 1.0) {
                x0 = x0.min(x);
                x1 = x1.max(x + 1);
                y0 = y0.min(y);
                y1 = y1.max(y + 1);
            }
        }
    }
    if x1 > x0 {
        Some([x0 as f32, y0 as f32, x1 as f32, y1 as f32])
    } else {
        None
    }
}

fn synth_subject(rng: &mut Rng, w: usize, h: usize, pose: &HandPose, palm: (f32, f32), fit: Fit) -> Subject {
    let m = w.min(h) as f32;
    let mut shrink = 1.0f32;
    let mut place = Placement { cx: 0.5 * w as f32, cy: 0.5 * h as f32, scale: m * palm.0, angle: 0.0, mirror: false, arm_len: 12.0 };
    let mut inside = false;
    for attempt in 0..80 {
        let angle = rng.range(0.0, TAU);
        let scale = m * rng.range(palm.0, palm.1) * shrink;
        let r = SPOT * m;
        let (cx, cy) = match fit {
            Fit::Inside | Fit::Loose => random_in_disc(rng, w, h, 1.0),
            // The palm centre sits about one palm width inside the rim, on the side the arm comes from.
            Fit::Entering => {
                let d = r - scale * rng.range(-0.1, 1.1);
                (0.5 * w as f32 - angle.cos() * d, 0.5 * h as f32 - angle.sin() * d)
            }
            Fit::Across => {
                let d = r - scale * rng.range(0.6, 1.6);
                (0.5 * w as f32 + angle.cos() * d, 0.5 * h as f32 + angle.sin() * d)
            }
        };
        place = Placement { cx, cy, scale, angle: angle + if fit == Fit::Entering || fit == Fit::Across { 0.35 * rng.normal().clamp(-2.0, 2.0) } else { 0.0 }, mirror: rng.chance(0.5), arm_len: 3.0 * w.max(h) as f32 / scale };
        let bb = hand_bbox(pose, &place);
        let corners = [(bb.0, bb.1), (bb.2, bb.1), (bb.0, bb.3), (bb.2, bb.3)];
        inside = corners.iter().all(|&(x, y)| in_disc(w, h, x, y, 0.99));
        if fit != Fit::Inside || inside {
            break;
        }
        if attempt % 8 == 7 {
            shrink *= 0.92;
        }
    }
    let mut cov = vec![0f32; w * h];
    let mut hand = vec![0f32; w * h];
    render_hand(pose, &place, w, h, &mut cov);
    render_hand(pose, &Placement { arm_len: 0.0, ..place }, w, h, &mut hand);
    let bb = hand_bbox(pose, &place);
    let truth = if inside { Some([bb.0, bb.1, bb.2, bb.3]) } else { pixel_box(&hand, w, h) };
    Subject { cov, hand, truth, palm_px: place.scale, is_hand: true }
}

fn real_subject(rng: &mut Rng, w: usize, h: usize, hand: &RealHand, palm: (f32, f32), fit: Fit) -> Subject {
    let m = w.min(h) as f32;
    let mut shrink = 1.0f32;
    let mut pl = RealPlace { cx: 0.5 * w as f32, cy: 0.5 * h as f32, scale: 1.0, angle: 0.0, mirror: false, widen: 0.0 };
    for attempt in 0..80 {
        let scale = m * rng.range(palm.0, palm.1) * shrink / (2.0 * hand.palm.2);
        let (cx, cy) = random_in_disc(rng, w, h, 1.0);
        pl = RealPlace { cx, cy, scale, angle: rng.range(0.0, TAU), mirror: rng.chance(0.5), widen: rng.range(0.0, 0.12) };
        let b = hand.hand_box;
        let ok = [(b[0], b[1]), (b[2], b[1]), (b[0], hand.wrist_y), (b[2], hand.wrist_y)].iter().all(|&(u, v)| {
            let (x, y) = hand.to_frame(&pl, u, v);
            in_disc(w, h, x, y, 0.99)
        });
        if fit != Fit::Inside || ok {
            break;
        }
        if attempt % 8 == 7 {
            shrink *= 0.92;
        }
    }
    let mut cov = vec![0f32; w * h];
    let mut hc = vec![0f32; w * h];
    hand.render(&pl, w, h, &mut cov, &mut hc);
    let truth = pixel_box(&hc, w, h);
    Subject { cov, hand: hc, truth, palm_px: 2.0 * hand.palm.2 * pl.scale, is_hand: true }
}

fn neg_subject(rng: &mut Rng, w: usize, h: usize) -> (Subject, NegKind) {
    let m = w.min(h) as f32;
    let kind = NegKind::ALL[rng.below(NegKind::ALL.len() as u32) as usize];
    let (cx, cy) = random_in_disc(rng, w, h, 0.5);
    let mut cov = vec![0f32; w * h];
    let (size, rot) = (m * rng.range(0.18, 0.7), rng.range(0.0, TAU));
    render_negative_at(kind, rng, cx, cy, size, rot, w, h, &mut cov);
    (Subject { cov, hand: Vec::new(), truth: None, palm_px: 0.0, is_hand: false }, kind)
}

/// Builds case `index` of `kind`. The same arguments always give the same frame.
pub fn build(kind: Kind, index: u64, seed: u64, w: usize, h: usize, real: &RealSet, composer: &mut Composer) -> Option<Case> {
    let mut rng = Rng::new(mix(seed, kind, index));
    let mut look = Look::random(&mut rng);
    let mut subjects = Vec::new();
    let mut note = String::new();
    match kind {
        Kind::Synth => {
            let pose = HandPose::random(&mut rng);
            subjects.push(synth_subject(&mut rng, w, h, &pose, PALM_RANGE, Fit::Inside));
        }
        Kind::Real => {
            let hand = real.pick(&mut rng)?;
            note = format!("{} {}", hand.set, hand.name);
            subjects.push(real_subject(&mut rng, w, h, &hand, PALM_RANGE, Fit::Inside));
        }
        Kind::Neg => {
            let (s, k) = neg_subject(&mut rng, w, h);
            note = format!("{k:?}").to_lowercase();
            subjects.push(s);
        }
        Kind::PartlyOutside => {
            let pose = HandPose::random(&mut rng);
            subjects.push(synth_subject(&mut rng, w, h, &pose, (0.10, 0.22), Fit::Entering));
        }
        Kind::Across => {
            let pose = HandPose::random(&mut rng);
            subjects.push(synth_subject(&mut rng, w, h, &pose, (0.12, 0.24), Fit::Across));
        }
        Kind::TwoHands => {
            // Two arms from opposite halves of the rim, redrawn until the shadows stay apart.
            for _ in 0..40 {
                subjects.clear();
                let base = rng.range(0.0, TAU);
                for k in 0..2 {
                    let pose = HandPose::random(&mut rng);
                    let m = w.min(h) as f32;
                    let angle = base + k as f32 * PI + rng.range(-0.5, 0.5);
                    let scale = m * rng.range(0.08, 0.15);
                    let d = SPOT * m * rng.range(0.25, 0.6);
                    let side = rng.range(-0.25, 0.25) * m;
                    let place = Placement {
                        cx: 0.5 * w as f32 - angle.cos() * d - angle.sin() * side,
                        cy: 0.5 * h as f32 - angle.sin() * d + angle.cos() * side,
                        scale,
                        angle: angle + rng.range(-0.4, 0.4),
                        mirror: rng.chance(0.5),
                        arm_len: 3.0 * w.max(h) as f32 / scale,
                    };
                    let mut cov = vec![0f32; w * h];
                    let mut hand = vec![0f32; w * h];
                    render_hand(&pose, &place, w, h, &mut cov);
                    render_hand(&pose, &Placement { arm_len: 0.0, ..place }, w, h, &mut hand);
                    let truth = pixel_box(&hand, w, h);
                    subjects.push(Subject { cov, hand, truth, palm_px: scale, is_hand: true });
                }
                // Keep a visible gap so two blobs are the right answer.
                let gap = 0.03 * w.min(h) as f32;
                let near = |a: &Subject, b: &Subject| {
                    let g = gap as usize;
                    for y in 0..h {
                        for x in 0..w {
                            if a.cov[y * w + x] > 0.3 {
                                for (dx, dy) in [(0i32, 0i32), (1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)] {
                                    let (xx, yy) = (x as i32 + dx * g as i32, y as i32 + dy * g as i32);
                                    if xx >= 0 && yy >= 0 && (xx as usize) < w && (yy as usize) < h && b.cov[yy as usize * w + xx as usize] > 0.3 {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                    false
                };
                let whole = subjects.iter().all(|s| {
                    let total = s.hand.iter().filter(|&&v| v > 0.5).count();
                    let vis = (0..w * h).filter(|&i| s.hand[i] > 0.5 && in_disc(w, h, (i % w) as f32 + 0.5, (i / w) as f32 + 0.5, 1.0)).count();
                    total > 0 && vis as f32 >= 0.98 * total as f32
                });
                if whole && !near(&subjects[0], &subjects[1]) {
                    break;
                }
            }
        }
        Kind::Close => {
            let pose = HandPose::random(&mut rng);
            let mut s = synth_subject(&mut rng, w, h, &pose, CLOSE_RANGE, Fit::Loose);
            // Redraw until most of the hand is in view.
            for _ in 0..40 {
                let total = s.hand.iter().filter(|&&v| v > 0.5).count().max(1);
                let vis = (0..w * h).filter(|&i| s.hand[i] > 0.5 && in_disc(w, h, (i % w) as f32 + 0.5, (i / w) as f32 + 0.5, 1.0)).count();
                if vis as f32 >= 0.9 * total as f32 {
                    break;
                }
                s = synth_subject(&mut rng, w, h, &pose, CLOSE_RANGE, Fit::Loose);
            }
            s.truth = pixel_box(&s.hand, w, h);
            subjects.push(s);
        }
        Kind::Small => {
            let pose = HandPose::random(&mut rng);
            subjects.push(synth_subject(&mut rng, w, h, &pose, (0.025, 0.07), Fit::Inside));
        }
        Kind::Fist => {
            let mut pose = HandPose::lerp(&HandPose::preset(Gesture::Fist), &HandPose::random(&mut rng), rng.range(0.0, 0.12));
            pose.roll = rng.range(-0.5, 0.5);
            subjects.push(synth_subject(&mut rng, w, h, &pose, PALM_RANGE, Fit::Inside));
        }
        Kind::EdgeOn => {
            let mut pose = HandPose::lerp(&HandPose::preset(Gesture::Flat), &HandPose::random(&mut rng), rng.range(0.0, 0.1));
            pose.roll = rng.range(1.25, 1.55) * if rng.chance(0.5) { 1.0 } else { -1.0 };
            subjects.push(synth_subject(&mut rng, w, h, &pose, PALM_RANGE, Fit::Inside));
        }
        Kind::SoftShadow | Kind::Gradient | Kind::LowLight | Kind::Spotlight => {
            let pose = HandPose::random(&mut rng);
            subjects.push(synth_subject(&mut rng, w, h, &pose, PALM_RANGE, Fit::Inside));
            match kind {
                Kind::SoftShadow => {
                    look.shadow = rng.range(0.42, 0.55);
                    look.edge = rng.range(2.5, 5.0);
                    look.spot = 0.0;
                }
                Kind::Gradient => {
                    look.grad = rng.range(0.5, 0.75);
                    look.vignette = rng.range(0.3, 0.6);
                    look.spot = 0.0;
                }
                Kind::LowLight => {
                    look.base = rng.range(55.0, 95.0);
                    look.noise = rng.range(6.0, 14.0);
                    look.spot = 0.0;
                }
                _ => {
                    look.spot = rng.range(0.47, 0.56);
                    look.spot_soft = rng.range(0.01, 0.06);
                    look.ambient = rng.range(0.02, 0.2);
                    look.hot = (rng.range(-0.02, 0.02), rng.range(-0.02, 0.02));
                }
            }
        }
    }
    if subjects.is_empty() {
        return None;
    }
    // A hand in the dark surround or the dim end of a gradient has no visible outline to compare with.
    for _ in 0..12 {
        let mut peak = 0.0f32;
        for k in 0..400 {
            let (x, y) = (((k % 20) as f32 + 0.5) * w as f32 / 20.0, ((k / 20) as f32 + 0.5) * h as f32 / 20.0);
            if in_disc(w, h, x, y, 1.0) {
                peak = peak.max(look.light(x, y, w, h));
            }
        }
        let lit = subjects.iter().filter_map(|s| s.truth).all(|t| {
            [(t[0], t[1]), (t[2], t[1]), (t[0], t[3]), (t[2], t[3])].iter().all(|&(x, y)| !in_disc(w, h, x, y, 1.0) || look.light(x, y, w, h) >= MIN_LIGHT * peak)
        });
        if lit {
            break;
        }
        look.grad *= 0.8;
        look.vignette *= 0.8;
        if look.spot > 0.0 {
            look.hot = (0.8 * look.hot.0, 0.8 * look.hot.1);
            look.spot = (look.spot + 0.03).max(SPOT + 0.02 + look.spot_soft).min(0.9);
        }
    }
    let mut cov = vec![0f32; w * h];
    for s in &subjects {
        for (o, &v) in cov.iter_mut().zip(s.cov.iter()) {
            *o = o.max(v);
        }
    }
    let mut rgba = vec![0u8; w * h * 4];
    composer.compose(&cov, w, h, &look, &mut rng, &mut rgba);
    Some(Case { kind, index, w, h, subjects, look, rgba, note })
}

/// A synthetic hand of a chosen palm width under clean light, for size limits.
pub fn build_sized(index: u64, seed: u64, w: usize, h: usize, palm: (f32, f32), composer: &mut Composer) -> Case {
    let mut rng = Rng::new(mix(seed, Kind::Small, index) ^ 0x51ED);
    let pose = HandPose::lerp(&HandPose::preset(Gesture::Open), &HandPose::random(&mut rng), 0.3);
    let subjects = vec![synth_subject(&mut rng, w, h, &pose, palm, Fit::Inside)];
    let look = Look::clean();
    let mut rgba = vec![0u8; w * h * 4];
    composer.compose(&subjects[0].cov, w, h, &look, &mut rng, &mut rgba);
    Case { kind: Kind::Small, index, w, h, subjects, look, rgba, note: String::new() }
}

/// What the pipeline made of one subject.
#[derive(Clone, Debug)]
pub struct SubjectOutcome {
    /// Blobs that lie mostly on this subject.
    pub blobs: usize,
    /// Candidate chosen for this subject, index into `Engine::candidates`.
    pub cand: Option<usize>,
    /// IoU of the hand box against the truth box.
    pub iou: f32,
    /// Share of the visible hand pixels inside the hand box.
    pub cover: f32,
    /// Share of the subject pixels inside the hand box that are forearm.
    pub fore: f32,
    /// Same two measures for the pixels that actually reach the crop.
    pub crop_cover: f32,
    pub crop_fore: f32,
    /// Longer side of the hand box in detection-grid pixels.
    pub side_px: f32,
    pub score: f32,
    pub palm_px: f32,
    pub is_hand: bool,
    /// Shares of the visible hand pixels lost to the mask, to the wrist cut and to the reach limit.
    pub lost_seg: f32,
    pub lost_back: f32,
    pub lost_reach: f32,
    /// Distance of the found palm centre from the widest circle of the true hand, in radii of that circle.
    pub palm_err: f32,
    /// Found palm radius over the radius of that circle.
    pub r_ratio: f32,
    pub trimmed: bool,
    /// Cut distance behind the palm centre that would keep every hand pixel, in palm radii.
    pub need_back: f32,
    /// Angle between the found arm direction and the true one, degrees. Negative when there is none.
    pub dir_err: f32,
}

#[derive(Clone, Debug)]
pub struct Outcome {
    pub status: u32,
    pub candidates: usize,
    /// Blobs that lie on no subject.
    pub spurious: usize,
    /// IoU of the shadow mask against all subjects, inside the disc.
    pub seg_iou: f32,
    pub subjects: Vec<SubjectOutcome>,
    /// Source of the subject, copied from the case.
    pub note: String,
}

/// Runs one case through a freshly reset engine and measures the result.
pub fn evaluate(e: &mut Engine, case: &Case) -> Outcome {
    let (w, h) = (case.w, case.h);
    e.reset();
    e.input_mut(w, h).copy_from_slice(&case.rgba);
    e.process(0.0);
    measure(e, case)
}

/// Measures the engine state left by the last `process` against the truth of `case`.
pub fn measure(e: &Engine, case: &Case) -> Outcome {
    let (w, h) = (case.w, case.h);
    let (labels, gw, gh) = e.debug_labels();
    let f = (w / gw.max(1)).max(1);
    let cands = e.candidates();
    let ns = case.subjects.len();
    let (gcx, gcy, gr) = (w as f32 / (2.0 * f as f32), h as f32 / (2.0 * f as f32), SPOT * w.min(h) as f32 / f as f32);

    // Subject masks on the detection grid, and a slightly grown copy for deciding which blob belongs to what.
    let mut grid: Vec<Vec<u8>> = Vec::with_capacity(ns);
    let mut near: Vec<Vec<u8>> = Vec::with_capacity(ns);
    let mut tmp = vec![0u8; gw * gh];
    for s in &case.subjects {
        let mut g = vec![0u8; gw * gh];
        for gy in 0..gh {
            for gx in 0..gw {
                let mut sum = 0.0;
                for dy in 0..f {
                    for dx in 0..f {
                        sum += s.cov[(gy * f + dy) * w + gx * f + dx];
                    }
                }
                g[gy * gw + gx] = (sum > 0.5 * (f * f) as f32) as u8;
            }
        }
        let mut n = g.clone();
        morph::dilate3(&mut n, &mut tmp, gw, gh);
        morph::dilate3(&mut n, &mut tmp, gw, gh);
        grid.push(g);
        near.push(n);
    }

    let nc = cands.len();
    // Blob labels of the candidates. Blobs too thin to be offered count as not segmented.
    let mut of_label = [0usize; 256];
    for ci in 0..nc {
        if let Some(r) = e.debug_hand_region(ci) {
            of_label[r.label as usize] = ci + 1;
        }
    }
    let mut total = vec![0u32; nc + 1];
    let mut on = vec![vec![0u32; ns]; nc + 1];
    let (mut inter, mut union) = (0u32, 0u32);
    for gy in 0..gh {
        for gx in 0..gw {
            let i = gy * gw + gx;
            let (dx, dy) = (gx as f32 + 0.5 - gcx, gy as f32 + 0.5 - gcy);
            if dx * dx + dy * dy >= gr * gr {
                continue;
            }
            let l = if nc == 0 { 0 } else { of_label[labels[i] as usize] };
            let truth = grid.iter().any(|g| g[i] != 0);
            inter += (truth && l != 0) as u32;
            union += (truth || l != 0) as u32;
            if l != 0 && l <= nc {
                total[l] += 1;
                for (s, n) in near.iter().enumerate() {
                    on[l][s] += n[i] as u32;
                }
            }
        }
    }
    let mut owner = vec![usize::MAX; nc + 1];
    let mut spurious = 0usize;
    for l in 1..=nc {
        let best = (0..ns).max_by_key(|&s| on[l][s]);
        match best {
            Some(s) if on[l][s] as f32 >= 0.5 * total[l].max(1) as f32 => owner[l] = s,
            _ => spurious += 1,
        }
    }

    let mut subjects = Vec::with_capacity(ns);
    for (si, s) in case.subjects.iter().enumerate() {
        let owned: Vec<usize> = (1..=nc).filter(|&l| owner[l] == si).map(|l| l - 1).collect();
        let mut out = SubjectOutcome {
            blobs: owned.len(),
            cand: None,
            iou: 0.0,
            cover: 0.0,
            fore: 0.0,
            crop_cover: 0.0,
            crop_fore: 0.0,
            side_px: 0.0,
            score: 0.0,
            palm_px: s.palm_px,
            is_hand: s.is_hand,
            lost_seg: 0.0,
            lost_back: 0.0,
            lost_reach: 0.0,
            palm_err: 0.0,
            r_ratio: 0.0,
            trimmed: false,
            need_back: 0.0,
            dir_err: -1.0,
        };
        // Pixel counts inside each owned candidate's hand box.
        let mut best: Option<(usize, f32)> = None;
        let mut hand_total = 0u32;
        if s.is_hand {
            for y in 0..h {
                for x in 0..w {
                    if s.hand[y * w + x] > 0.5 && in_disc(w, h, x as f32 + 0.5, y as f32 + 0.5, 1.0) {
                        hand_total += 1;
                    }
                }
            }
        }
        for &ci in &owned {
            let b = cands[ci].bbox;
            let (x0, y0) = ((b[0] * w as f32).round().max(0.0) as usize, (b[1] * h as f32).round().max(0.0) as usize);
            let (x1, y1) = (((b[2] * w as f32).round() as usize).min(w), ((b[3] * h as f32).round() as usize).min(h));
            let (mut hin, mut sin) = (0u32, 0u32);
            for y in y0..y1 {
                for x in x0..x1 {
                    if !in_disc(w, h, x as f32 + 0.5, y as f32 + 0.5, 1.0) {
                        continue;
                    }
                    let sub = s.cov[y * w + x] > 0.5;
                    let hd = s.is_hand && s.hand[y * w + x] > 0.5;
                    sin += (sub || hd) as u32;
                    hin += hd as u32;
                }
            }
            let key = if s.is_hand { hin as f32 } else { sin as f32 };
            if best.map_or(true, |(_, k)| key > k) {
                best = Some((ci, key));
                out.cover = if hand_total > 0 { hin as f32 / hand_total as f32 } else { 0.0 };
                out.fore = if sin > 0 { (sin - hin.min(sin)) as f32 / sin as f32 } else { 0.0 };
            }
        }
        if let Some((ci, _)) = best {
            let c = &cands[ci];
            out.cand = Some(ci);
            out.score = c.score;
            out.side_px = ((c.bbox[2] - c.bbox[0]) * w as f32).max((c.bbox[3] - c.bbox[1]) * h as f32) / f as f32;
            if let Some(t) = s.truth {
                let tb = [t[0] / w as f32, t[1] / h as f32, t[2] / w as f32, t[3] / h as f32];
                out.iou = umbra_vision::shapes::iou(&c.bbox, &tb);
            }
            // What the classifier sees: grid pixels of this blob that the region keeps.
            let (rmask, _, _) = e.debug_region(ci);
            let (mut hin, mut sin, mut htot) = (0u32, 0u32, 0u32);
            for gy in 0..gh {
                for gx in 0..gw {
                    let (dx, dy) = (gx as f32 + 0.5 - gcx, gy as f32 + 0.5 - gcy);
                    if dx * dx + dy * dy >= gr * gr {
                        continue;
                    }
                    let (px, py) = ((gx * f + f / 2).min(w - 1), (gy * f + f / 2).min(h - 1));
                    let hd = s.is_hand && s.hand[py * w + px] > 0.5;
                    htot += hd as u32;
                    if rmask[gy * gw + gx] != 0 {
                        sin += 1;
                        hin += hd as u32;
                    }
                }
            }
            out.crop_cover = if htot > 0 { hin as f32 / htot as f32 } else { 0.0 };
            out.crop_fore = if sin > 0 { (sin - hin) as f32 / sin as f32 } else { 0.0 };
            if let (true, Some(reg)) = (s.is_hand && htot > 0, e.debug_hand_region(ci)) {
                let (mut seg, mut back, mut reach) = (0u32, 0u32, 0u32);
                let mut need = 0.0f32;
                let (mut ax, mut ay, mut an) = (0.0f32, 0.0f32, 0u32);
                let mut hm = vec![0u8; gw * gh];
                for gy in 0..gh {
                    for gx in 0..gw {
                        let (dx, dy) = (gx as f32 + 0.5 - gcx, gy as f32 + 0.5 - gcy);
                        let (px, py) = ((gx * f + f / 2).min(w - 1), (gy * f + f / 2).min(h - 1));
                        if s.hand[py * w + px] <= 0.5 {
                            if s.cov[py * w + px] > 0.5 && dx * dx + dy * dy < gr * gr {
                                ax += gx as f32 + 0.5;
                                ay += gy as f32 + 0.5;
                                an += 1;
                            }
                            continue;
                        }
                        hm[gy * gw + gx] = 1;
                        if labels[gy * gw + gx] == reg.label {
                            need = need.max(((gx as f32 + 0.5 - reg.cx) * reg.ux + (gy as f32 + 0.5 - reg.cy) * reg.uy) / reg.r.max(1.0));
                        }
                        if dx * dx + dy * dy >= gr * gr || rmask[gy * gw + gx] != 0 {
                            continue;
                        }
                        if labels[gy * gw + gx] != reg.label {
                            seg += 1;
                        } else {
                            let (qx, qy) = (gx as f32 + 0.5 - reg.cx, gy as f32 + 0.5 - reg.cy);
                            if qx * reg.ux + qy * reg.uy > reg.back {
                                back += 1;
                            } else {
                                reach += 1;
                            }
                        }
                    }
                }
                out.lost_seg = seg as f32 / htot as f32;
                out.lost_back = back as f32 / htot as f32;
                out.lost_reach = reach as f32 / htot as f32;
                let (tx, ty, tr) = widest_circle(&hm, gw, gh);
                out.palm_err = ((reg.cx - tx).powi(2) + (reg.cy - ty).powi(2)).sqrt() / tr.max(1.0);
                out.r_ratio = reg.r / tr.max(1.0);
                out.trimmed = reg.trimmed;
                out.need_back = need;
                if reg.trimmed && an >= 12 {
                    let (vx, vy) = (ax / an as f32 - tx, ay / an as f32 - ty);
                    let c = (vx * reg.ux + vy * reg.uy) / (vx * vx + vy * vy).sqrt().max(1e-3);
                    out.dir_err = c.clamp(-1.0, 1.0).acos().to_degrees();
                }
            }
        }
        subjects.push(out);
    }
    Outcome { status: e.stats()[stat::STATUS] as u32, candidates: nc, spurious, seg_iou: if union > 0 { inter as f32 / union as f32 } else { 1.0 }, subjects, note: case.note.clone() }
}

/// Centre and radius of the widest circle inside a mask, by a two-pass chamfer distance.
pub fn widest_circle(mask: &[u8], w: usize, h: usize) -> (f32, f32, f32) {
    let mut d = vec![0f32; w * h];
    let big = (w + h) as f32;
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if mask[i] == 0 {
                continue;
            }
            let mut v = big;
            if x > 0 && y > 0 {
                v = v.min(d[i - 1] + 1.0).min(d[i - w] + 1.0).min(d[i - w - 1] + 1.414);
                if x + 1 < w {
                    v = v.min(d[i - w + 1] + 1.414);
                }
            } else {
                v = 1.0;
            }
            d[i] = v;
        }
    }
    let mut best = (0.0f32, 0usize);
    for y in (0..h).rev() {
        for x in (0..w).rev() {
            let i = y * w + x;
            if mask[i] == 0 {
                continue;
            }
            let mut v = d[i];
            if x + 1 < w && y + 1 < h {
                v = v.min(d[i + 1] + 1.0).min(d[i + w] + 1.0).min(d[i + w + 1] + 1.414);
                if x > 0 {
                    v = v.min(d[i + w - 1] + 1.414);
                }
            } else {
                v = 1.0;
            }
            d[i] = v;
            if v > best.0 {
                best = (v, i);
            }
        }
    }
    ((best.1 % w) as f32 + 0.5, (best.1 / w) as f32 + 0.5, best.0)
}

/// Running totals over many outcomes of one kind.
#[derive(Default, Clone)]
pub struct Summary {
    pub frames: usize,
    pub hands: usize,
    pub one_blob: usize,
    pub no_blob: usize,
    pub split: usize,
    pub spurious_frames: usize,
    pub seg_iou: Vec<f32>,
    pub iou: Vec<f32>,
    pub cover90: usize,
    pub fore25: usize,
    pub both: usize,
    pub crop_both: usize,
    pub cover: Vec<f32>,
    pub fore: Vec<f32>,
    pub status: [usize; 6],
    pub lost: [f32; 3],
    pub palm_off: usize,
    pub r_off: usize,
    pub whole: usize,
    pub need_back: Vec<f32>,
    pub dir_err: Vec<f32>,
    pub no_dir: usize,
}

fn pct(v: &mut [f32], p: f32) -> f32 {
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(|a, b| a.total_cmp(b));
    v[((p * (v.len() - 1) as f32).round() as usize).min(v.len() - 1)]
}

fn mean(v: &[f32]) -> f32 {
    if v.is_empty() {
        0.0
    } else {
        v.iter().sum::<f32>() / v.len() as f32
    }
}

impl Summary {
    pub fn add(&mut self, o: &Outcome) {
        self.frames += 1;
        self.spurious_frames += (o.spurious > 0) as usize;
        self.seg_iou.push(o.seg_iou);
        self.status[(o.status as usize).min(5)] += 1;
        for s in &o.subjects {
            self.hands += 1;
            self.one_blob += (s.blobs == 1) as usize;
            self.no_blob += (s.blobs == 0) as usize;
            self.split += (s.blobs > 1) as usize;
            if s.is_hand {
                self.iou.push(s.iou);
                self.cover.push(s.cover);
                self.fore.push(s.fore);
                let (c, f) = (s.cover >= 0.9, s.fore < 0.25 && s.cand.is_some());
                self.cover90 += c as usize;
                self.fore25 += f as usize;
                self.both += (c && f) as usize;
                self.crop_both += (s.crop_cover >= 0.9 && s.crop_fore < 0.25 && s.cand.is_some()) as usize;
                self.lost[0] += s.lost_seg;
                self.lost[1] += s.lost_back;
                self.lost[2] += s.lost_reach;
                self.palm_off += (s.cand.is_some() && s.palm_err > 1.0) as usize;
                self.r_off += (s.cand.is_some() && (s.r_ratio < 0.7 || s.r_ratio > 1.4)) as usize;
                self.whole += (s.cand.is_some() && !s.trimmed) as usize;
                if s.trimmed && s.palm_err < 0.5 {
                    self.need_back.push(s.need_back);
                }
                if s.dir_err >= 0.0 {
                    self.dir_err.push(s.dir_err);
                } else {
                    self.no_dir += 1;
                }
            }
        }
    }

    pub fn frac(&self, n: usize) -> f32 {
        n as f32 / self.hands.max(1) as f32
    }

    pub fn mean_iou(&self) -> f32 {
        mean(&self.iou)
    }

    pub fn iou_at(&self, t: f32) -> f32 {
        self.iou.iter().filter(|&&v| v >= t).count() as f32 / self.iou.len().max(1) as f32
    }

    pub fn spurious_rate(&self) -> f32 {
        self.spurious_frames as f32 / self.frames.max(1) as f32
    }

    pub fn line(&mut self, name: &str) -> String {
        let n = self.hands.max(1) as f32;
        let mut s = format!(
            "{name:15} frames {:5} subjects {:5} | one blob {:.4}  none {:.4}  split {:.4} | spurious frames {:.4} | mask IoU mean {:.3} p05 {:.3}",
            self.frames,
            self.hands,
            self.one_blob as f32 / n,
            self.no_blob as f32 / n,
            self.split as f32 / n,
            self.spurious_rate(),
            mean(&self.seg_iou),
            pct(&mut self.seg_iou, 0.05),
        );
        if !self.iou.is_empty() {
            let k = self.iou.len() as f32;
            s += &format!(
                "\n{:15} box IoU mean {:.3} p05 {:.3} p10 {:.3} median {:.3} | >=0.5 {:.4} >=0.7 {:.4} | cover>=90% {:.4}  forearm<25% {:.4}  both {:.4}  (crop pixels: both {:.4}) | mean cover {:.3} mean forearm {:.3}",
                "",
                mean(&self.iou),
                pct(&mut self.iou, 0.05),
                pct(&mut self.iou, 0.10),
                pct(&mut self.iou, 0.5),
                self.iou_at(0.5),
                self.iou_at(0.7),
                self.cover90 as f32 / k,
                self.fore25 as f32 / k,
                self.both as f32 / k,
                self.crop_both as f32 / k,
                mean(&self.cover),
                mean(&self.fore),
            );
            s += &format!(
                "\n{:15} hand pixels lost: mask {:.3} wrist cut {:.3} reach {:.3} | palm centre off by more than one radius {:.4} | palm radius off {:.4} | taken whole {:.4}",
                "",
                self.lost[0] / k,
                self.lost[1] / k,
                self.lost[2] / k,
                self.palm_off as f32 / k,
                self.r_off as f32 / k,
                self.whole as f32 / k,
            );
            if !self.dir_err.is_empty() {
                let n = self.dir_err.len() as f32;
                s += &format!(
                    "\n{:15} arm direction error, degrees (n {}, none for {}): median {:.1} p90 {:.1} p97 {:.1} | over 30 {:.4} | over 90 {:.4}",
                    "",
                    self.dir_err.len(),
                    self.no_dir,
                    pct(&mut self.dir_err, 0.5),
                    pct(&mut self.dir_err, 0.9),
                    pct(&mut self.dir_err, 0.97),
                    self.dir_err.iter().filter(|&&v| v > 30.0).count() as f32 / n,
                    self.dir_err.iter().filter(|&&v| v > 90.0).count() as f32 / n,
                );
            }
            if !self.need_back.is_empty() {
                s += &format!(
                    "\n{:15} cut distance that keeps the whole hand, palm radii (palm found right, n {}): p10 {:.2} median {:.2} p75 {:.2} p90 {:.2} p97 {:.2}",
                    "",
                    self.need_back.len(),
                    pct(&mut self.need_back, 0.10),
                    pct(&mut self.need_back, 0.5),
                    pct(&mut self.need_back, 0.75),
                    pct(&mut self.need_back, 0.9),
                    pct(&mut self.need_back, 0.97),
                );
            }
        }
        s
    }
}

/// One contact-sheet cell: input frame, rendered output with boxes, classifier crop.
pub fn tile(e: &mut Engine, case: &Case, o: &Outcome, panel: u32) -> RgbaImage {
    let (w, h) = (case.w, case.h);
    e.reset();
    e.set_render(true);
    e.input_mut(w, h).copy_from_slice(&case.rgba);
    e.process(0.0);
    let ph = (panel as f32 * h as f32 / w as f32).round() as u32;
    let mut img = RgbaImage::from_pixel(panel * 3 + 8, ph.max(panel) + 4, image::Rgba([24, 24, 28, 255]));
    let input = image::imageops::resize(&RgbaImage::from_raw(w as u32, h as u32, case.rgba.clone()).unwrap(), panel, ph, image::imageops::FilterType::Triangle);
    image::imageops::overlay(&mut img, &input, 0, 0);
    let mut out = image::imageops::resize(&RgbaImage::from_raw(w as u32, h as u32, e.output().to_vec()).unwrap(), panel, ph, image::imageops::FilterType::Triangle);
    let (sx, sy) = (panel as f32, ph as f32);
    for s in &case.subjects {
        if let Some(t) = s.truth {
            draw_box(&mut out, [t[0] / w as f32 * sx, t[1] / h as f32 * sy, t[2] / w as f32 * sx, t[3] / h as f32 * sy], 1, [60, 220, 60]);
        }
    }
    for c in e.candidates() {
        draw_box(&mut out, [c.blob_bbox[0] * sx, c.blob_bbox[1] * sy, c.blob_bbox[2] * sx, c.blob_bbox[3] * sy], 1, [120, 120, 120]);
        draw_box(&mut out, [c.bbox[0] * sx, c.bbox[1] * sy, c.bbox[2] * sx, c.bbox[3] * sy], 1, [255, 70, 60]);
        draw_circle(&mut out, c.palm[0] * sx, c.palm[1] * sy, c.palm[2] * sx.min(sy), [255, 80, 220]);
    }
    image::imageops::overlay(&mut img, &out, panel as i64 + 4, 0);
    // The crop of the candidate matched to the first subject, else the best-scoring one.
    let ci = o.subjects.first().and_then(|s| s.cand);
    let mut crop = [255u8; CROP * CROP];
    match ci.and_then(|i| e.candidates().get(i)) {
        Some(c) => {
            for (o, &v) in crop.iter_mut().zip(c.crop.iter()) {
                *o = 255 - (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            }
        }
        None => crop.copy_from_slice(e.top_crop()),
    }
    let k = (panel as usize / CROP).max(1);
    let cimg = crate::gray_image(&crop, CROP, CROP, k);
    image::imageops::overlay(&mut img, &cimg, 2 * panel as i64 + 8, 0);
    let s0 = o.subjects.first();
    let text = match s0 {
        Some(s) if s.is_hand => format!("{} {} iou {:.2} cov {:.2} arm {:.2}", case.kind.name(), case.index, s.iou, s.cover, s.fore),
        _ => format!("{} {} blobs {}", case.kind.name(), case.index, o.candidates),
    };
    draw_text(&mut img, 3, 3, &text, 1, [255, 230, 80]);
    let l = &case.look;
    let text2 = format!("sh {:.2} edge {:.1} n {:.1} b {:.0} g {:.2} v {:.2} sp {:.2}", l.shadow, l.edge, l.noise, l.base, l.grad, l.vignette, l.spot);
    draw_text(&mut img, 3, ph as i64 - 10, &text2, 1, [255, 230, 80]);
    let text3 = format!("blobs {} spur {} side {:.0}", o.candidates, o.spurious, s0.map_or(0.0, |s| s.side_px));
    draw_text(&mut img, panel as i64 + 7, 3, &text3, 1, [255, 230, 80]);
    if let Some(s) = s0.filter(|s| s.is_hand && s.cand.is_some()) {
        let text4 = format!("palm off {:.1} r {:.2} {}", s.palm_err, s.r_ratio, if s.trimmed { "cut" } else { "whole" });
        draw_text(&mut img, panel as i64 + 7, ph as i64 - 10, &text4, 1, [255, 230, 80]);
        let text5 = format!("crop cov {:.2} arm {:.2}", s.crop_cover, s.crop_fore);
        draw_text(&mut img, 2 * panel as i64 + 11, 3, &text5, 1, [255, 120, 40]);
    }
    if !case.note.is_empty() {
        let short: String = case.note.chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == ' ').take(30).collect();
        draw_text(&mut img, 2 * panel as i64 + 11, ph as i64 - 10, &short, 1, [255, 120, 40]);
    }
    e.set_render(false);
    img
}

/// Lays tiles out in a grid and saves the sheet.
pub fn save_sheet(tiles: &[RgbaImage], cols: usize, path: &Path) -> Result<(), String> {
    if tiles.is_empty() {
        return Ok(());
    }
    let (tw, th) = (tiles[0].width(), tiles[0].height());
    let rows = (tiles.len() + cols - 1) / cols;
    let mut img = RgbaImage::from_pixel(tw * cols as u32, th * rows as u32, image::Rgba([0, 0, 0, 255]));
    for (i, t) in tiles.iter().enumerate() {
        image::imageops::overlay(&mut img, t, ((i % cols) as u32 * tw) as i64, ((i / cols) as u32 * th) as i64);
    }
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    img.save(path).map_err(|e| format!("{}: {e}", path.display()))
}

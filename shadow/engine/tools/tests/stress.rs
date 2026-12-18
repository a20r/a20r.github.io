//! Stress cases for segmentation, hand boxes and crops on camera-like frames. Run with --release, the frames are slow in debug.

use std::path::{Path, PathBuf};
use umbra_tools::camsim::Composer;
use umbra_tools::eval::{self, Kind, RealSet, Summary};
use umbra_vision::engine::MIN_PALM_R;
use umbra_vision::Engine;

const SEED: u64 = 1;
const SIZE: usize = 480;
const FRAMES: u64 = 60;

/// Lower bounds for one kind of frame, with room below the measured values for small changes upstream.
struct Bar {
    one_blob: f32,
    spurious: f32,
    iou50: f32,
    both: f32,
}

fn run(kind: Kind, n: u64, real: &RealSet) -> Summary {
    let mut e = Engine::new();
    let mut comp = Composer::new(SEED);
    let mut sum = Summary::default();
    for i in 0..n {
        if let Some(case) = eval::build(kind, i, SEED, SIZE, SIZE, real, &mut comp) {
            sum.add(&eval::evaluate(&mut e, &case));
        }
    }
    sum
}

fn no_data() -> RealSet {
    RealSet { data: PathBuf::new(), files: Vec::new() }
}

fn check(kind: Kind, bar: Bar) {
    let mut s = run(kind, FRAMES, &no_data());
    let line = s.line(kind.name());
    assert!(s.frames as u64 == FRAMES, "{line}");
    assert!(s.frac(s.one_blob) >= bar.one_blob, "one blob per hand below {}:\n{line}", bar.one_blob);
    assert!(s.spurious_rate() <= bar.spurious, "spurious blobs above {}:\n{line}", bar.spurious);
    assert!(s.iou_at(0.5) >= bar.iou50, "hand boxes with IoU 0.5 below {}:\n{line}", bar.iou50);
    assert!(s.both as f32 / s.iou.len().max(1) as f32 >= bar.both, "boxes that hold the hand without the forearm below {}:\n{line}", bar.both);
}

#[test]
fn synthetic_hands_inside_the_disc() {
    let mut s = run(Kind::Synth, 150, &no_data());
    let line = s.line("synth");
    assert!(s.frac(s.one_blob) >= 0.98 && s.spurious_rate() <= 0.02, "{line}");
    assert!(s.iou_at(0.5) >= 0.90 && s.both as f32 / s.iou.len() as f32 >= 0.80, "{line}");
}

#[test]
fn other_shapes_give_no_extra_blobs() {
    let mut s = run(Kind::Neg, 60, &no_data());
    assert!(s.spurious_rate() <= 0.05, "{}", s.line("neg"));
}

#[test]
fn hand_partly_outside_the_disc() {
    check(Kind::PartlyOutside, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.80, both: 0.65 });
}

#[test]
fn fingertips_across_the_far_rim() {
    check(Kind::Across, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.85, both: 0.78 });
}

#[test]
fn two_hands_at_once() {
    check(Kind::TwoHands, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.85, both: 0.78 });
}

#[test]
fn hand_close_to_the_lens() {
    check(Kind::Close, Bar { one_blob: 0.93, spurious: 0.03, iou50: 0.85, both: 0.73 });
}

#[test]
fn small_distant_hand() {
    check(Kind::Small, Bar { one_blob: 0.93, spurious: 0.03, iou50: 0.82, both: 0.75 });
}

#[test]
fn fist() {
    check(Kind::Fist, Bar { one_blob: 0.97, spurious: 0.03, iou50: 0.95, both: 0.90 });
}

// A flat hand seen edge-on has no wrist in its outline. The bar is low on purpose and documents the gap.
#[test]
fn flat_hand_edge_on() {
    check(Kind::EdgeOn, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.55, both: 0.35 });
}

#[test]
fn low_contrast_soft_shadow() {
    check(Kind::SoftShadow, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.88, both: 0.82 });
}

#[test]
fn strong_illumination_gradient() {
    check(Kind::Gradient, Bar { one_blob: 0.95, spurious: 0.05, iou50: 0.83, both: 0.76 });
}

#[test]
fn noisy_low_light() {
    check(Kind::LowLight, Bar { one_blob: 0.95, spurious: 0.06, iou50: 0.87, both: 0.80 });
}

#[test]
fn real_spotlight_with_a_dark_surround() {
    check(Kind::Spotlight, Bar { one_blob: 0.95, spurious: 0.03, iou50: 0.90, both: 0.80 });
}

#[test]
fn minimum_hand_size_is_where_the_constant_says() {
    let mut e = Engine::new();
    let mut comp = Composer::new(SEED);
    let f = umbra_vision::luma::grid_factor(SIZE, SIZE) as f32;
    // The documented minimum in frame terms matches the grid constant of the engine.
    let grid_r = 0.5 * eval::MIN_PALM * SIZE as f32 / f;
    assert!(grid_r >= MIN_PALM_R && grid_r <= MIN_PALM_R + 1.5, "palm radius {grid_r} grid px against {MIN_PALM_R}");
    let (mut seen, mut dropped) = (0, 0);
    for i in 0..40 {
        let big = eval::build_sized(i, SEED, SIZE, SIZE, (1.3 * eval::MIN_PALM, 1.6 * eval::MIN_PALM), &mut comp);
        seen += (eval::evaluate(&mut e, &big).subjects[0].blobs == 1) as u32;
        let tiny = eval::build_sized(i, SEED, SIZE, SIZE, (0.35 * eval::MIN_PALM, 0.5 * eval::MIN_PALM), &mut comp);
        dropped += (eval::evaluate(&mut e, &tiny).candidates == 0) as u32;
    }
    assert!(seen >= 38, "hands just above the minimum size found: {seen} of 40");
    assert!(dropped >= 38, "hands far below the minimum size dropped: {dropped} of 40");
}

// Needs the evaluation masks: UMBRA_DATA=<dir with rps, sign_digits, hgr>.
#[test]
fn real_hand_silhouettes() {
    let Ok(dir) = std::env::var("UMBRA_DATA") else {
        eprintln!("UMBRA_DATA not set, skipping real hand silhouettes");
        return;
    };
    let real = RealSet::open(Path::new(&dir), &["rps", "sld", "hgr"]);
    assert!(!real.files.is_empty(), "no masks under {dir}");
    let mut s = run(Kind::Real, 150, &real);
    let line = s.line("real");
    assert!(s.frac(s.one_blob) >= 0.97 && s.spurious_rate() <= 0.02, "{line}");
    assert!(s.iou_at(0.5) >= 0.93 && s.both as f32 / s.iou.len().max(1) as f32 >= 0.85, "{line}");
}

// Needs the exhibit photograph, which stays out of the repository: UMBRA_EXHIBIT=<file>.
#[test]
fn exhibit_photo_crop() {
    let Ok(path) = std::env::var("UMBRA_EXHIBIT") else {
        eprintln!("UMBRA_EXHIBIT not set, skipping the exhibit photo");
        return;
    };
    let img = umbra_tools::load_upright(&path).expect("exhibit photo").crop_imm(610, 510, 600, 600);
    let frame = umbra_tools::fit_frame(&img, SIZE as u32, SIZE as u32, SIZE as u32);
    let mut e = Engine::new();
    for k in 0..6 {
        e.input_mut(SIZE, SIZE).copy_from_slice(frame.as_raw());
        e.process(k as f64 * 33.0);
    }
    let hands: Vec<_> = e.candidates().iter().filter(|c| c.area > 0.05).collect();
    assert_eq!(hands.len(), 1, "one large shadow expected, got {}", e.candidates().len());
    let (b, blob) = (hands[0].bbox, hands[0].blob_bbox);
    // The fingers point left and the forearm leaves on the right: the box must stop at the wrist.
    assert!(b[0] < 0.30 && b[1] < 0.45 && b[3] > 0.75, "hand box {b:?}");
    assert!(b[2] > 0.65 && b[2] < 0.88 && blob[2] > 0.90, "hand box {b:?} of blob {blob:?} must cut the forearm");
    let ink: f32 = hands[0].crop.iter().sum::<f32>() / hands[0].crop.len() as f32;
    assert!(ink > 0.15 && ink < 0.75, "crop coverage {ink}");
}

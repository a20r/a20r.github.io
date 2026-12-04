//! The crop dataset builder: geometry helpers, split hashing and labels on synthetic frames. Run with --release.

use std::path::Path;
use umbra_tools::camsim::Composer;
use umbra_tools::dataset::{self, Catalog, Mode, Source, Split, LABEL_AMBIGUOUS, LABEL_NEG, LABEL_POS};
use umbra_vision::Engine;

#[test]
fn polygon_fill_has_the_right_area() {
    let (w, h) = (64, 48);
    let mut out = vec![0f32; w * h];
    let (mut row, mut xs) = (Vec::new(), Vec::new());
    dataset::fill_poly(&[(10.0, 8.0), (40.5, 8.0), (40.5, 30.0), (10.0, 30.0)], w, h, &mut out, &mut row, &mut xs);
    let area: f32 = out.iter().sum();
    assert!((area - 30.5 * 22.0).abs() < 1.0, "rectangle area {area}");
    assert!(out[20 * w + 40] > 0.4 && out[20 * w + 40] < 0.6, "half-covered edge pixel {}", out[20 * w + 40]);
    out.fill(0.0);
    dataset::fill_poly(&[(5.0, 5.0), (55.0, 5.0), (5.0, 45.0)], w, h, &mut out, &mut row, &mut xs);
    let area: f32 = out.iter().sum();
    assert!((area - 1000.0).abs() < 8.0, "triangle area {area}");
    // Shapes that leave the frame are clipped, not wrapped.
    out.fill(0.0);
    dataset::fill_poly(&[(-20.0, -20.0), (200.0, -20.0), (200.0, 200.0), (-20.0, 200.0)], w, h, &mut out, &mut row, &mut xs);
    assert!(out.iter().all(|&v| v > 0.999));
}

#[test]
fn split_hash_matches_the_python_side() {
    // Values printed by the bucket function of training/coco_extract.py.
    assert_eq!(dataset::bucket(1), 89);
    assert_eq!(dataset::bucket(139), 7);
    assert_eq!(dataset::bucket(581929), 14);
    assert_eq!(dataset::bucket(2049), 21);
}

#[test]
fn synthetic_frames_get_the_expected_labels() {
    let cat = Catalog::open(Path::new("/nonexistent"), Path::new("/nonexistent"));
    let mut e = Engine::new();
    e.set_render(false);
    let mut comp = Composer::new(3);
    let (mut pos, mut frames) = (0, 0);
    for i in 0..40 {
        let fr = dataset::hand_frame(&cat, Source::Synth, Split::Test, Mode::Clean, i, 5, &mut comp).expect("synthetic frame");
        dataset::run(&mut e, &fr);
        let rows = dataset::label(&e, &fr, Split::Test, i);
        frames += 1;
        pos += rows.iter().any(|r| r.label == LABEL_POS && r.sub == Some(0)) as u32;
        for r in &rows {
            assert!(r.label == LABEL_POS || r.label == LABEL_NEG || r.label == LABEL_AMBIGUOUS);
            assert_eq!(r.meta[0], r.label as f32);
            assert!(r.crop.iter().any(|&v| v > 128), "a crop holds some shadow");
        }
    }
    assert!(pos * 10 >= frames * 9, "{pos} of {frames} clean hand frames gave a positive crop");
    for i in 0..40 {
        let fr = dataset::neg_frame(&cat, Source::SynthNeg, Split::Test, Mode::Train, i, 5, &mut comp).expect("synthetic frame");
        dataset::run(&mut e, &fr);
        for r in dataset::label(&e, &fr, Split::Test, i) {
            assert_eq!(r.label, LABEL_NEG, "a frame without a hand has no positive crop");
        }
    }
    // Real sources without data give no frame instead of failing.
    assert!(dataset::hand_frame(&cat, Source::Rps, Split::Train, Mode::Train, 0, 5, &mut comp).is_none());
    assert!(dataset::neg_frame(&cat, Source::Coco, Split::Train, Mode::Train, 0, 5, &mut comp).is_none());
}

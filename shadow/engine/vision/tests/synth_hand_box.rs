//! Synthetic hands on forearms through the whole pipeline: the hand box must match the hand, not the arm.

use umbra_synth::{hand_bbox, render_hand, DemoScene, Gesture, HandPose, Placement, Rng};
use umbra_vision::{det, param, shapes, stat, status, Engine, DET_STRIDE};

const SIDE: usize = 256;

fn area(b: &[f32; 4]) -> f32 {
    (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0)
}

fn inter(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    (a[2].min(b[2]) - a[0].max(b[0])).max(0.0) * (a[3].min(b[3]) - a[1].max(b[1])).max(0.0)
}

fn iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let i = inter(a, b);
    let u = area(a) + area(b) - i;
    if u > 0.0 {
        i / u
    } else {
        0.0
    }
}

struct Outcome {
    iou: f32,
    /// Box area outside the truth box, relative to the truth box.
    excess: f32,
    blobs: usize,
    truth: [f32; 4],
    got: [f32; 4],
}

struct Bench {
    e: Engine,
    cov: Vec<f32>,
    noise: Vec<f32>,
    frame: Vec<u8>,
}

impl Bench {
    fn new() -> Self {
        let mut e = Engine::new();
        e.set_render(false);
        Bench { e, cov: vec![0.0; SIDE * SIDE], noise: vec![0.0; SIDE * SIDE], frame: vec![0; SIDE * SIDE * 4] }
    }

    /// Camera-like frame: uneven lamp light with sensor noise on the wall, a dark hand and forearm in front.
    /// Returns None when the hand itself would leave the spotlight.
    fn run(&mut self, pose: &HandPose, rng: &mut Rng) -> Option<Outcome> {
        let m = SIDE as f32;
        let angle = rng.range(0.0, std::f32::consts::TAU);
        let off = rng.range(0.0, 0.18) * m;
        let place = Placement {
            cx: 0.5 * m + angle.cos() * off + rng.range(-0.08, 0.08) * m,
            cy: 0.5 * m + angle.sin() * off + rng.range(-0.08, 0.08) * m,
            scale: m * rng.range(0.11, 0.20),
            angle,
            mirror: rng.chance(0.5),
            arm_len: 12.0,
        };
        let grad = rng.range(-40.0, 40.0);
        let base = rng.range(190.0, 235.0);
        let dark = rng.range(15.0, 50.0) as u8;
        let mut lcg = shapes::Lcg(rng.next_u32());
        let tb = hand_bbox(pose, &place);
        let reach = 0.47 * m * 1.02;
        let outside = [(tb.0, tb.1), (tb.2, tb.1), (tb.0, tb.3), (tb.2, tb.3)].iter().any(|&(x, y)| ((x - 0.5 * m).powi(2) + (y - 0.5 * m).powi(2)).sqrt() > reach);
        if outside {
            return None;
        }
        self.cov.fill(0.0);
        render_hand(pose, &place, SIDE, SIDE, &mut self.cov);
        for v in self.noise.iter_mut() {
            *v = lcg.signed() * 5.0;
        }
        let noise = &self.noise;
        shapes::to_rgba(&self.cov, SIDE, SIDE, dark, |x, y| (base + grad * (x as f32 / m - 0.5) + noise[y * SIDE + x]).clamp(0.0, 255.0) as u8, &mut self.frame);
        self.e.reset_tracks();
        self.e.input_mut(SIDE, SIDE).copy_from_slice(&self.frame);
        self.e.process(0.0);
        let truth = [tb.0 / m, tb.1 / m, tb.2 / m, tb.3 / m];
        let cands = self.e.candidates();
        let best = cands.iter().max_by(|a, b| inter(&a.bbox, &truth).total_cmp(&inter(&b.bbox, &truth)))?;
        let i = inter(&best.bbox, &truth);
        Some(Outcome { iou: iou(&best.bbox, &truth), excess: (area(&best.bbox) - i) / area(&truth).max(1e-9), blobs: cands.len(), truth, got: best.bbox })
    }
}

#[test]
fn preset_gestures_get_a_hand_box_without_the_forearm() {
    let mut bench = Bench::new();
    let mut rng = Rng::new(11);
    let (mut n, mut sum) = (0usize, 0.0f32);
    for round in 0..8 {
        for g in Gesture::ALL {
            let pose = HandPose::preset(g);
            let o = match bench.run(&pose, &mut rng) {
                Some(o) => o,
                None => continue,
            };
            assert_eq!(o.blobs, 1, "{g:?} round {round}: hand and arm must be one blob");
            assert!(o.iou >= 0.6, "{g:?} round {round}: IoU {:.3}, got {:?}, truth {:?}", o.iou, o.got, o.truth);
            assert!(o.excess <= 0.5, "{g:?} round {round}: box runs down the arm, excess {:.2}, got {:?}, truth {:?}", o.excess, o.got, o.truth);
            n += 1;
            sum += o.iou;
        }
    }
    assert!(n >= 60, "only {n} usable placements");
    let mean = sum / n as f32;
    println!("presets: {n} hands, mean IoU {mean:.3}");
    assert!(mean >= 0.85, "mean IoU {mean:.3} over {n} preset hands");
}

#[test]
fn random_poses_mostly_get_the_hand() {
    let mut bench = Bench::new();
    let mut rng = Rng::new(5);
    let mut ious = Vec::new();
    let mut excess = 0.0f32;
    for _ in 0..160 {
        let pose = HandPose::random(&mut rng);
        if let Some(o) = bench.run(&pose, &mut rng) {
            assert_eq!(o.blobs, 1);
            ious.push(o.iou);
            excess += o.excess;
        }
    }
    let n = ious.len();
    assert!(n >= 120, "only {n} usable placements");
    let mean = ious.iter().sum::<f32>() / n as f32;
    let good = ious.iter().filter(|&&v| v >= 0.5).count() as f32 / n as f32;
    println!("random poses: {n} hands, mean IoU {mean:.3}, IoU >= 0.5 for {good:.3}, mean excess {:.3}", excess / n as f32);
    // Edge-on and strongly foreshortened hands are the known hard cases, so this is a statistical floor.
    assert!(mean >= 0.78, "mean IoU {mean:.3} over {n} random poses");
    assert!(good >= 0.88, "only {good:.3} of {n} random poses reach IoU 0.5");
    assert!(excess / n as f32 <= 0.2, "mean excess {:.3}", excess / n as f32);
}

#[test]
fn demo_scene_hands_are_tracked_with_matching_boxes() {
    let mut e = Engine::new();
    e.set_render(false);
    // Report every tracked shadow so the test measures boxes and tracking, not the scorer in use.
    e.set_param(param::MIN_SCORE, 0.0);
    let m = SIDE as f32;
    let (mut boxes_seen, mut tracked, mut sum, mut raw_sum) = (0usize, 0usize, 0.0f32, 0.0f32);
    for seed in [1u64, 3, 9] {
        let mut scene = DemoScene::new(seed);
        e.reset();
        e.set_param(param::MIN_SCORE, 0.0);
        for k in 0..240 {
            let t = k as f64 * 1000.0 / 30.0;
            scene.render_rgba(t, SIDE, SIDE, e.input_mut(SIDE, SIDE));
            let n = e.process(t);
            let (boxes, nb) = scene.hand_boxes(t, SIDE, SIDE);
            // Let the tracker confirm before counting.
            if k < 6 {
                continue;
            }
            assert!(n == 0 || e.stats()[stat::STATUS] as u32 == status::HAND, "seed {seed} frame {k}");
            let dets = e.detections();
            for tb in boxes.iter().take(nb) {
                let truth = [tb.0 / m, tb.1 / m, tb.2 / m, tb.3 / m];
                // Hands that are partly outside the frame are not expected to match.
                if truth[0] < 0.0 || truth[1] < 0.0 || truth[2] > 1.0 || truth[3] > 1.0 {
                    continue;
                }
                let mut best = 0.0f32;
                for d in 0..n {
                    let r = &dets[d * DET_STRIDE..(d + 1) * DET_STRIDE];
                    best = best.max(iou(&[r[det::X0], r[det::Y0], r[det::X1], r[det::Y1]], &truth));
                }
                let raw = e.candidates().iter().map(|c| iou(&c.bbox, &truth)).fold(0.0f32, f32::max);
                boxes_seen += 1;
                tracked += (best > 0.3) as usize;
                sum += best;
                raw_sum += raw;
            }
        }
    }
    assert!(boxes_seen >= 500, "scene shows only {boxes_seen} hands");
    let (mean, raw_mean, hit) = (sum / boxes_seen as f32, raw_sum / boxes_seen as f32, tracked as f32 / boxes_seen as f32);
    println!("demo scene: {boxes_seen} hand boxes, tracked {hit:.3}, mean IoU tracked {mean:.3}, raw {raw_mean:.3}");
    assert!(hit >= 0.9, "only {hit:.3} of {boxes_seen} scene hands have a tracked box");
    assert!(raw_mean >= 0.8, "mean IoU of raw hand boxes {raw_mean:.3}");
    assert!(mean >= 0.7, "mean IoU of tracked boxes {mean:.3}");
}

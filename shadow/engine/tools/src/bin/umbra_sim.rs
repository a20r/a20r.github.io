//! umbra-sim: run the simulation scene through the pipeline and save annotated frames.

use std::path::Path;
use umbra_synth::DemoScene;
use umbra_tools::{annotate, draw_box, rgba_image};
use umbra_vision::{det, param, stat, Engine, DET_STRIDE};

fn iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let i = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0) * (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
    if u > 0.0 {
        i / u
    } else {
        0.0
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let get = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let dir = get("--out-dir").unwrap_or_else(|| {
        eprintln!("usage: umbra-sim --out-dir DIR [--size N] [--seed S] [--seconds T] [--every MS] [--palette 0|1] [--raw]");
        std::process::exit(2);
    });
    let size: usize = get("--size").and_then(|s| s.parse().ok()).unwrap_or(480).clamp(16, 1280);
    let seed: u64 = get("--seed").and_then(|s| s.parse().ok()).unwrap_or(1);
    let seconds: f64 = get("--seconds").and_then(|s| s.parse().ok()).unwrap_or(12.0);
    let every: f64 = get("--every").and_then(|s| s.parse().ok()).unwrap_or(1500.0);
    let palette: u32 = get("--palette").and_then(|s| s.parse().ok()).unwrap_or(0);
    let raw = args.iter().any(|a| a == "--raw");
    let _ = std::fs::create_dir_all(&dir);

    let (w, h) = (size, size);
    let mut scene = DemoScene::new(seed);
    let mut e = Engine::new();
    e.set_param(param::PALETTE, palette as f32);
    let mut next_shot = 0.0f64;
    let mut hist = [0u32; 6];
    let mut frames = 0u32;
    let mut t = 0.0f64;
    // Agreement with the scene's own hand boxes: tracked detections and raw candidates.
    let (mut truths, mut sum_det, mut sum_cand, mut low) = (0u32, 0.0f32, 0.0f32, 0u32);
    while t <= seconds * 1000.0 {
        scene.render_rgba(t, w, h, e.input_mut(w, h));
        let n = e.process(t);
        let st = e.stats()[stat::STATUS] as usize;
        hist[st.min(5)] += 1;
        frames += 1;
        let (boxes, nb) = scene.hand_boxes(t, w, h);
        let mut worst = 1.0f32;
        for tb in boxes.iter().take(nb) {
            let truth = [tb.0 / w as f32, tb.1 / h as f32, tb.2 / w as f32, tb.3 / h as f32];
            if frames <= 6 || truth[0] < 0.0 || truth[1] < 0.0 || truth[2] > 1.0 || truth[3] > 1.0 {
                continue;
            }
            let dets = e.detections();
            let bd = (0..n).map(|d| iou(&[dets[d * DET_STRIDE + det::X0], dets[d * DET_STRIDE + det::Y0], dets[d * DET_STRIDE + det::X1], dets[d * DET_STRIDE + det::Y1]], &truth)).fold(0.0f32, f32::max);
            let bc = e.candidates().iter().map(|c| iou(&c.bbox, &truth)).fold(0.0f32, f32::max);
            truths += 1;
            sum_det += bd;
            sum_cand += bc;
            low += (bc < 0.5) as u32;
            worst = worst.min(bc);
        }
        if t >= next_shot || (raw && worst < 0.5) {
            let name = format!("sim_{:05}.png", t as u64);
            let p = Path::new(&dir).join(&name);
            let mut img = annotate(&e, w, h, 1, palette);
            for tb in boxes.iter().take(nb) {
                draw_box(&mut img, [tb.0, tb.1, tb.2, tb.3], 1, [60, 200, 60]);
            }
            let _ = img.save(&p);
            if raw {
                let buf = e.input_mut(w, h).to_vec();
                let _ = rgba_image(&buf, w, h, 1).save(Path::new(&dir).join(format!("raw_{:05}.png", t as u64)));
            }
            let scores: Vec<String> = e.candidates().iter().map(|c| format!("{:.2}", c.score)).collect();
            println!("t {:6.0} ms  status {}  dets {}  candidates [{}]  {}", t, st, n, scores.join(", "), name);
            if t >= next_shot {
                next_shot += every;
            }
        }
        t += 1000.0 / 30.0;
    }
    println!("frames {frames}, status histogram (BOOT, NO_LIGHT, CLEAR, UNKNOWN, HAND, OVERLOAD) {hist:?}");
    if truths > 0 {
        let k = truths as f32;
        println!("scene hand boxes {truths}: mean IoU of tracked boxes {:.3}, of raw candidates {:.3}, raw IoU below 0.5 in {low}", sum_det / k, sum_cand / k);
    }
}

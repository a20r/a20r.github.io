//! umbra-region-eval: synthetic hands on forearms through the full pipeline, hand box against ground truth.

use std::path::Path;
use umbra_synth::{hand_bbox, render_hand, Gesture, HandPose, Placement, Rng};
use umbra_tools::{draw_box, draw_circle, draw_text};
use umbra_vision::{shapes, Engine};

struct Case {
    iou: f32,
    cover: f32,
    excess: f32,
    gesture: Option<Gesture>,
    frame: Vec<u8>,
    truth: [f32; 4],
    got: [f32; 4],
    palm: [f32; 3],
    score: f32,
    blobs: usize,
}

fn area(b: &[f32; 4]) -> f32 {
    (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0)
}

fn inter(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    (a[2].min(b[2]) - a[0].max(b[0])).max(0.0) * (a[3].min(b[3]) - a[1].max(b[1])).max(0.0)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let get = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let n: usize = get("--n").and_then(|s| s.parse().ok()).unwrap_or(1000);
    let size: usize = get("--size").and_then(|s| s.parse().ok()).unwrap_or(480);
    let seed: u64 = get("--seed").and_then(|s| s.parse().ok()).unwrap_or(1);
    let presets = args.iter().any(|a| a == "--presets");
    let sheet = get("--sheet");
    let (w, h) = (size, size);
    let m = size as f32;

    let mut rng = Rng::new(seed);
    let mut e = Engine::new();
    e.set_render(false);
    let mut cov = vec![0f32; w * h];
    let mut cases: Vec<Case> = Vec::new();
    let mut missing = 0usize;
    for k in 0..n {
        let gesture = if presets { Some(Gesture::ALL[k % Gesture::ALL.len()]) } else { None };
        let pose = match gesture {
            Some(g) => HandPose::preset(g),
            None => HandPose::random(&mut rng),
        };
        let angle = rng.range(0.0, std::f32::consts::TAU);
        let scale = m * rng.range(0.10, 0.20);
        // Palm centre near the middle, pushed forward so the forearm has room to reach the rim.
        let off = rng.range(0.0, 0.18) * m;
        let place = Placement {
            cx: 0.5 * m + angle.cos() * off + rng.range(-0.08, 0.08) * m,
            cy: 0.5 * m + angle.sin() * off + rng.range(-0.08, 0.08) * m,
            scale,
            angle,
            mirror: rng.chance(0.5),
            arm_len: 12.0,
        };
        cov.fill(0.0);
        render_hand(&pose, &place, w, h, &mut cov);
        let tb = hand_bbox(&pose, &place);
        let truth = [tb.0 / w as f32, tb.1 / h as f32, tb.2 / w as f32, tb.3 / h as f32];
        // Skip placements where the hand itself leaves the spotlight.
        let r = 0.47 * m;
        let corners = [(tb.0, tb.1), (tb.2, tb.1), (tb.0, tb.3), (tb.2, tb.3)];
        if corners.iter().any(|&(x, y)| ((x - 0.5 * m).powi(2) + (y - 0.5 * m).powi(2)).sqrt() > r * 1.02) {
            continue;
        }
        let grad = rng.range(-40.0, 40.0);
        let base = rng.range(190.0, 235.0);
        let dark = rng.range(15.0, 50.0) as u8;
        let seed_n = rng.next_u32();
        let mut frame = vec![0u8; w * h * 4];
        let mut lcg = shapes::Lcg(seed_n);
        let noise: Vec<f32> = (0..w * h).map(|_| lcg.signed() * 5.0).collect();
        shapes::to_rgba(&cov, w, h, dark, |x, y| (base + grad * (x as f32 / m - 0.5) + noise[y * w + x]).clamp(0.0, 255.0) as u8, &mut frame);
        e.reset_tracks();
        e.input_mut(w, h).copy_from_slice(&frame);
        e.process(0.0);
        let cands = e.candidates();
        let best = cands.iter().max_by(|a, b| inter(&a.bbox, &truth).partial_cmp(&inter(&b.bbox, &truth)).unwrap());
        match best {
            Some(c) => {
                let i = inter(&c.bbox, &truth);
                let u = area(&c.bbox) + area(&truth) - i;
                cases.push(Case {
                    iou: if u > 0.0 { i / u } else { 0.0 },
                    cover: i / area(&truth).max(1e-9),
                    excess: (area(&c.bbox) - i) / area(&truth).max(1e-9),
                    gesture,
                    frame,
                    truth,
                    got: c.bbox,
                    palm: c.palm,
                    score: c.score,
                    blobs: cands.len(),
                });
            }
            None => missing += 1,
        }
    }

    let total = cases.len();
    if total == 0 {
        println!("no cases");
        return;
    }
    let mut ious: Vec<f32> = cases.iter().map(|c| c.iou).collect();
    ious.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let pct = |p: f32| ious[((p * (total - 1) as f32) as usize).min(total - 1)];
    let mean = ious.iter().sum::<f32>() / total as f32;
    let frac = |t: f32| ious.iter().filter(|&&v| v >= t).count() as f32 / total as f32;
    let cover = cases.iter().map(|c| c.cover).sum::<f32>() / total as f32;
    let excess = cases.iter().map(|c| c.excess).sum::<f32>() / total as f32;
    let multi = cases.iter().filter(|c| c.blobs != 1).count();
    let score = cases.iter().map(|c| c.score).sum::<f32>() / total as f32;
    let over = cases.iter().filter(|c| c.score >= 0.5).count() as f32 / total as f32;
    println!("cases {total} (no candidate: {missing}, more than one blob: {multi})");
    println!("hand box IoU: mean {mean:.3}  p05 {:.3}  p10 {:.3}  median {:.3}  p90 {:.3}", pct(0.05), pct(0.10), pct(0.5), pct(0.9));
    println!("IoU >= 0.5: {:.3}   IoU >= 0.6: {:.3}   IoU >= 0.7: {:.3}", frac(0.5), frac(0.6), frac(0.7));
    println!("mean cover of truth box {cover:.3}, mean excess area over truth {excess:.3}");
    println!("network score: mean {score:.3}, fraction >= 0.5 {over:.3}");
    if presets {
        for g in Gesture::ALL {
            let v: Vec<&Case> = cases.iter().filter(|c| c.gesture == Some(g)).collect();
            if v.is_empty() {
                continue;
            }
            let mi = v.iter().map(|c| c.iou).sum::<f32>() / v.len() as f32;
            let ms = v.iter().map(|c| c.score).sum::<f32>() / v.len() as f32;
            let lo = v.iter().map(|c| c.iou).fold(1.0f32, f32::min);
            println!("  {:8} n {:4}  mean IoU {:.3}  min IoU {:.3}  mean score {:.3}", format!("{g:?}"), v.len(), mi, lo, ms);
        }
    }

    if let Some(path) = sheet {
        cases.sort_by(|a, b| a.iou.partial_cmp(&b.iou).unwrap());
        let (cols, rows) = (6usize, 4usize);
        let cell = 240usize;
        let mut img = image::RgbaImage::new((cols * cell) as u32, (rows * cell) as u32);
        // Worst cases first, then an even spread through the rest.
        let picks: Vec<usize> = (0..cols * rows).map(|i| if i < 12 { i } else { (i - 12) * (total - 1) / 11 }).collect();
        for (slot, &ci) in picks.iter().enumerate() {
            let c = &cases[ci.min(total - 1)];
            let small = image::imageops::resize(&image::RgbaImage::from_raw(w as u32, h as u32, c.frame.clone()).unwrap(), cell as u32, cell as u32, image::imageops::FilterType::Triangle);
            let mut tile = small;
            let s = cell as f32;
            draw_box(&mut tile, [c.truth[0] * s, c.truth[1] * s, c.truth[2] * s, c.truth[3] * s], 1, [60, 200, 60]);
            draw_box(&mut tile, [c.got[0] * s, c.got[1] * s, c.got[2] * s, c.got[3] * s], 1, [230, 60, 60]);
            draw_circle(&mut tile, c.palm[0] * s, c.palm[1] * s, c.palm[2] * s, [255, 80, 200]);
            draw_text(&mut tile, 3, 3, &format!("{:.2}", c.iou), 1, [20, 20, 200]);
            image::imageops::overlay(&mut img, &tile, ((slot % cols) * cell) as i64, ((slot / cols) * cell) as i64);
        }
        if let Some(dir) = Path::new(&path).parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = img.save(&path);
        println!("sheet {path} (green = truth, red = pipeline, worst 12 first)");
    }
}

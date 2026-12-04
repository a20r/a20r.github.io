// Timing check. Run with --release.

use std::time::Instant;
use umbra_synth::*;

// mean, median, 99th percentile and maximum, in ms
fn stats(mut v: Vec<f64>) -> String {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    let at = |q: f64| v[((v.len() - 1) as f64 * q) as usize];
    format!("mean {:.4} ms, median {:.4}, p99 {:.4}, max {:.4} over {} runs", mean, at(0.5), at(0.99), at(1.0), v.len())
}

fn main() {
    const N: usize = 512;
    let mut scene = DemoScene::new(1);
    let mut frame = vec![0u8; N * N * 4];
    // warm up buffers and caches
    for i in 0..20 {
        scene.render_rgba(i as f64 * 33.0, N, N, &mut frame);
    }
    let frames = 2400;
    let mut times = Vec::with_capacity(frames);
    let mut sum = 0u64;
    for i in 0..frames {
        let t = Instant::now();
        // 2400 frames at 33 ms cover two full 38 s scene cycles (two hands, drifting object)
        scene.render_rgba(i as f64 * 33.0, N, N, &mut frame);
        times.push(t.elapsed().as_secs_f64() * 1e3);
        sum += frame[(i * 977) % frame.len()] as u64;
    }
    println!("DemoScene::render_rgba 512x512: {} (checksum {sum})", stats(times));

    let c = 96;
    let mut rng = Rng::new(5);
    let cases: Vec<(HandPose, Placement)> = (0..256)
        .map(|_| {
            let pose = HandPose::random(&mut rng);
            let angle = rng.range(0.0, std::f32::consts::TAU);
            let scale = c as f32 * rng.range(0.24, 0.3);
            let place = Placement {
                cx: 0.5 * c as f32 - 0.4 * scale * angle.cos(),
                cy: 0.5 * c as f32 - 0.4 * scale * angle.sin(),
                scale,
                angle,
                mirror: rng.chance(0.5),
                arm_len: if rng.chance(0.7) { 8.0 } else { 0.0 },
            };
            (pose, place)
        })
        .collect();
    let mut cov = vec![0.0f32; c * c];
    let reps = 40;
    let mut times = Vec::with_capacity(reps * cases.len());
    let mut acc = 0.0f32;
    for _ in 0..reps {
        for (pose, place) in &cases {
            cov.fill(0.0);
            let t = Instant::now();
            render_hand(pose, place, c, c, &mut cov);
            times.push(t.elapsed().as_secs_f64() * 1e3);
            acc += cov.iter().sum::<f32>();
        }
    }
    println!("render_hand 96x96, one random hand: {} (checksum {acc})", stats(times));

    let mut gray = vec![0u8; 64 * 64];
    let mut times = Vec::with_capacity(2000);
    for i in 0..2000u32 {
        let t = Instant::now();
        sample(i & 1, i, 64, &mut gray);
        times.push(t.elapsed().as_secs_f64() * 1e3);
    }
    println!("sample 64x64: {}", stats(times));
}

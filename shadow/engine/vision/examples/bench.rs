//! Times Engine::process on a synthetic frame and counts heap allocations per frame.

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;
use umbra_vision::{shapes, stat, Engine};

struct Counting;
static ALLOCS: AtomicU64 = AtomicU64::new(0);

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        ALLOCS.fetch_add(1, Ordering::Relaxed);
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        unsafe { System.dealloc(p, l) }
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        ALLOCS.fetch_add(1, Ordering::Relaxed);
        unsafe { System.realloc(p, l, n) }
    }
}

#[global_allocator]
static A: Counting = Counting;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let size: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(512);
    let iters: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(600);
    let (w, h) = (size, size);

    // A few poses so the timing covers a moving hand, with an uneven noisy backdrop.
    let mut rng = shapes::Lcg(11);
    let noise: Vec<i32> = (0..w * h).map(|_| (rng.signed() * 6.0) as i32).collect();
    let mut frames = Vec::new();
    for k in 0..8 {
        let mut cov = vec![0f32; w * h];
        let a = 3.0 + 0.12 * k as f32;
        let cx = w as f32 * (0.47 + 0.01 * k as f32);
        shapes::hand(&mut cov, w, h, cx, h as f32 * 0.5, w as f32 * 0.17, a, 10.0, [1.0; 5]);
        let mut rgba = vec![0u8; w * h * 4];
        shapes::to_rgba(&cov, w, h, 28, |x, y| (225.0 - 40.0 * x as f32 / w as f32 + noise[y * w + x] as f32) as u8, &mut rgba);
        frames.push(rgba);
    }

    let mut e = Engine::new();
    for k in 0..30 {
        e.input_mut(w, h).copy_from_slice(&frames[k % frames.len()]);
        e.process(k as f64 * 16.0);
    }
    let before = ALLOCS.load(Ordering::Relaxed);
    let mut total = 0.0f64;
    let mut worst = 0.0f64;
    let mut dets = 0usize;
    for k in 0..iters {
        e.input_mut(w, h).copy_from_slice(&frames[k % frames.len()]);
        let t = Instant::now();
        dets += e.process(k as f64 * 16.0);
        let dt = t.elapsed().as_secs_f64() * 1e3;
        total += dt;
        worst = worst.max(dt);
    }
    let allocs = ALLOCS.load(Ordering::Relaxed) - before;
    let s = e.stats();
    println!(
        "{w}x{h}: avg {:.3} ms, worst {:.3} ms over {iters} frames, {} heap allocations, {:.2} detections per frame, status {}, blobs {}",
        total / iters as f64,
        worst,
        allocs,
        dets as f64 / iters as f64,
        s[stat::STATUS],
        s[stat::BLOBS]
    );

    e.set_render(false);
    let t = Instant::now();
    for k in 0..iters {
        e.input_mut(w, h).copy_from_slice(&frames[k % frames.len()]);
        e.process(k as f64 * 16.0);
    }
    println!("{w}x{h}: avg {:.3} ms without rendering (includes the input copy)", t.elapsed().as_secs_f64() * 1e3 / iters as f64);
}

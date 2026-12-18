//! process() must not touch the heap once buffers are warm.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use umbra_vision::{param, shapes, stat, status, Engine};

thread_local! {
    static ARMED: Cell<bool> = const { Cell::new(false) };
    static COUNT: Cell<u64> = const { Cell::new(0) };
}

struct Counting;

fn note() {
    let _ = ARMED.try_with(|a| {
        if a.get() {
            let _ = COUNT.try_with(|c| c.set(c.get() + 1));
        }
    });
}

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        note();
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        unsafe { System.dealloc(p, l) }
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        note();
        unsafe { System.realloc(p, l, n) }
    }
}

#[global_allocator]
static A: Counting = Counting;

fn frame(w: usize, h: usize, hands: &[(f32, f32, f32)], dark: u8, light: u8) -> Vec<u8> {
    let mut cov = vec![0f32; w * h];
    for &(cx, cy, a) in hands {
        shapes::hand(&mut cov, w, h, cx * w as f32, cy * h as f32, w.min(h) as f32 * 0.15, a, 10.0, [1.0; 5]);
    }
    let mut rgba = vec![0u8; w * h * 4];
    shapes::to_rgba(&cov, w, h, dark, |_, _| light, &mut rgba);
    rgba
}

#[test]
fn no_heap_allocation_per_frame_after_warm_up() {
    let (w, h) = (480, 360);
    let frames = vec![
        frame(w, h, &[(0.5, 0.5, 3.1)], 25, 220),
        frame(w, h, &[(0.45, 0.55, 2.6)], 25, 220),
        frame(w, h, &[(0.35, 0.4, 0.3), (0.65, 0.6, 3.4)], 25, 220),
        frame(w, h, &[], 25, 220),
        frame(w, h, &[], 3, 5),
        frame(w, h, &[(0.5, 0.5, 1.0)], 25, 25),
    ];
    let mut e = Engine::new();
    for f in frames.iter() {
        e.input_mut(w, h).copy_from_slice(f);
        e.process(0.0);
    }
    let mut seen = [false; 6];
    ARMED.with(|a| a.set(true));
    for k in 0..120 {
        let f = &frames[(k / 5) % frames.len()];
        e.input_mut(w, h).copy_from_slice(f);
        if k == 60 {
            e.set_param(param::SENSITIVITY, 0.3);
            e.set_param(param::MIN_SCORE, 0.4);
        }
        e.process(k as f64 * 33.0);
        seen[(e.stats()[stat::STATUS] as usize).min(5)] = true;
    }
    ARMED.with(|a| a.set(false));
    let n = COUNT.with(|c| c.get());
    assert_eq!(n, 0, "process() allocated {n} times after warm-up");
    assert!(seen[status::HAND as usize] && seen[status::CLEAR as usize] && seen[status::NO_LIGHT as usize], "statuses seen {seen:?}");
}

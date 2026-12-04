//! WebAssembly surface of UMBRA: plain C ABI exports over one global engine, no imports.

use core::cell::UnsafeCell;
use umbra_synth::DemoScene;
use umbra_vision::{Engine, MODEL_INFO_LEN};

const ABI_VERSION: u32 = 1;
const SAMPLE_MAX: usize = 128;

struct State {
    engine: Engine,
    demo: DemoScene,
    sample: [u8; SAMPLE_MAX * SAMPLE_MAX],
    model_info: [f32; MODEL_INFO_LEN],
}

struct Slot(UnsafeCell<Option<State>>);

// The module runs on one thread and exports never re-enter each other.
unsafe impl Sync for Slot {}

static STATE: Slot = Slot(UnsafeCell::new(None));

fn state() -> &'static mut State {
    // Safety: single-threaded wasm, each export takes this reference once and drops it on return.
    let slot = unsafe { &mut *STATE.0.get() };
    slot.get_or_insert_with(|| State {
        engine: Engine::new(),
        demo: DemoScene::new(1),
        sample: [255; SAMPLE_MAX * SAMPLE_MAX],
        model_info: Engine::model_info(),
    })
}

#[no_mangle]
pub extern "C" fn umbra_version() -> u32 {
    ABI_VERSION
}

/// Creates the engine on first use, otherwise resets it in place so buffer addresses stay valid.
#[no_mangle]
pub extern "C" fn umbra_init(seed: u32) {
    let s = state();
    s.engine.reset();
    s.demo = DemoScene::new(seed as u64);
    s.model_info = Engine::model_info();
}

#[no_mangle]
pub extern "C" fn umbra_input_ptr(w: u32, h: u32) -> *mut u8 {
    state().engine.input_mut(w as usize, h as usize).as_mut_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_process(t_ms: f64) -> u32 {
    state().engine.process(t_ms) as u32
}

#[no_mangle]
pub extern "C" fn umbra_output_ptr() -> *const u8 {
    state().engine.output().as_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_dets_ptr() -> *const f32 {
    state().engine.detections_buffer().as_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_stats_ptr() -> *const f32 {
    state().engine.stats().as_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_set_param(id: u32, v: f32) {
    state().engine.set_param(id, v);
}

/// Fills the input buffer with the simulation frame for time `t_ms`.
#[no_mangle]
pub extern "C" fn umbra_demo_frame(w: u32, h: u32, t_ms: f64) {
    let s = state();
    s.engine.input_mut(w as usize, h as usize);
    let (cw, ch) = s.engine.size();
    let t = if t_ms.is_finite() { t_ms.max(0.0) } else { 0.0 };
    let buf = s.engine.input_mut(cw, ch);
    s.demo.render_rgba(t, cw, ch, buf);
}

/// Grayscale thumbnail, `size` clamped to 1..=128. The buffer is reused by the next call.
#[no_mangle]
pub extern "C" fn umbra_sample_ptr(kind: u32, seed: u32, size: u32) -> *const u8 {
    let s = state();
    let size = (size as usize).clamp(1, SAMPLE_MAX);
    umbra_synth::sample(kind.min(1), seed, size, &mut s.sample[..size * size]);
    s.sample.as_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_crop_ptr() -> *const u8 {
    state().engine.top_crop().as_ptr()
}

#[no_mangle]
pub extern "C" fn umbra_model_info_ptr() -> *const f32 {
    state().model_info.as_ptr()
}

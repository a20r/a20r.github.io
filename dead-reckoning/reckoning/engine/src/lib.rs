//! Module wiring only. Owners: globe is Engineer A, game is Engineer B, the rest is the tech lead.
//! Engineers add exports inside their own module and never edit this file.

use wasm_bindgen::prelude::*;

#[cfg(feature = "game")]
mod game;
#[cfg(feature = "globe")]
mod globe;
mod types;
mod world;

/// Runs once when the module is initialised, before any export is called.
#[wasm_bindgen(start)]
fn start() {
    std::panic::set_hook(Box::new(|info| web_sys::console::error_1(&info.to_string().into())));
}

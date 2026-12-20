//! The decoded world data, created once in JS and shared by Globe and Game.

use reckoning_world::geodata;
use std::rc::Rc;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct World {
    inner: Rc<geodata::World>,
}

#[wasm_bindgen]
impl World {
    /// Decodes the bytes of data/world.bin. Throws an Error when the data is damaged.
    #[wasm_bindgen(constructor)]
    pub fn new(bytes: &[u8]) -> Result<World, JsError> {
        let inner = geodata::decode(bytes).map_err(JsError::new)?;
        Ok(World { inner: Rc::new(inner) })
    }

    pub fn country_count(&self) -> u32 {
        self.inner.countries.len() as u32
    }

    pub fn place_count(&self) -> u32 {
        self.inner.places.len() as u32
    }
}

impl World {
    /// Globe and Game keep their own handle, so the JS object may be freed at any time.
    #[allow(dead_code)]
    pub(crate) fn share(&self) -> Rc<geodata::World> {
        self.inner.clone()
    }
}

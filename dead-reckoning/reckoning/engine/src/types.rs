//! Plain types that cross the wasm boundary and are shared by both halves of the API.
//! Angles are degrees. Screen positions are CSS pixels from the top left corner of the canvas.

use wasm_bindgen::prelude::*;

#[wasm_bindgen]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Landfall = 0,
    Ports = 1,
    OpenWater = 2,
}

#[wasm_bindgen(inspectable)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LatLon {
    pub lat: f64,
    pub lon: f64,
}

#[wasm_bindgen(inspectable)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScreenPoint {
    pub x: f32,
    pub y: f32,
    /// False when the point is on the far side of the globe.
    pub visible: bool,
    /// Cosine of the angle between the surface normal and the view: 1 at the centre, 0 on the limb.
    pub facing: f32,
}

#[wasm_bindgen(inspectable)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Camera {
    /// The point at the centre of the view.
    pub lat: f64,
    pub lon: f64,
    /// Globe radius divided by the home radius, which is 0.46 of the shorter frame side. Larger is closer.
    pub zoom: f64,
}

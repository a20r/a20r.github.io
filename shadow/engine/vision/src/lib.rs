//! Shadow segmentation, hand-region extraction, tracking and frame rendering.

pub mod cc;
pub mod crop;
pub mod disc;
pub mod dt;
pub mod engine;
pub mod lightfield;
pub mod lit;
pub mod luma;
pub mod morph;
pub mod nn;
pub mod region;
pub mod render;
#[doc(hidden)]
pub mod shapes;
pub mod threshold;
pub mod tracker;

pub use engine::{Candidate, Engine};

pub const DET_STRIDE: usize = 12;
pub const MAX_DETS: usize = 8;
pub const STATS_LEN: usize = 16;
pub const MODEL_INFO_LEN: usize = 16;
pub const CROP: usize = 48;

/// Values of `stats()[0]`.
pub mod status {
    pub const BOOT: u32 = 0;
    pub const NO_LIGHT: u32 = 1;
    pub const CLEAR: u32 = 2;
    pub const UNKNOWN_SHADOW: u32 = 3;
    pub const HAND: u32 = 4;
    pub const OVERLOAD: u32 = 5;
}

/// Ids for `Engine::set_param`.
pub mod param {
    pub const PALETTE: u32 = 1;
    pub const SENSITIVITY: u32 = 2;
    pub const MIN_SCORE: u32 = 3;
    pub const SPOT_RADIUS: u32 = 4;
    pub const GRAIN: u32 = 5;
}

/// Indices into `stats()`.
pub mod stat {
    pub const STATUS: usize = 0;
    pub const THRESHOLD: usize = 1;
    pub const CONTRAST: usize = 2;
    pub const SHADOW_FRAC: usize = 3;
    pub const LIGHT_LEVEL: usize = 4;
    pub const BLOBS: usize = 5;
    pub const CANDIDATES: usize = 6;
    pub const GRID_W: usize = 7;
    pub const GRID_H: usize = 8;
    pub const FRAMES: usize = 9;
    pub const BEST_SCORE: usize = 10;
    pub const CROP_VALID: usize = 11;
    /// Why no hand is reported, when the engine can tell: one of the `hint` values.
    pub const HINT: usize = 12;
}

/// Values of `stats()[stat::HINT]`.
pub mod hint {
    pub const NONE: u32 = 0;
    /// Overload with little light in view: the light is small, runs off the edge, or a hand covers most of it.
    pub const SMALL_LIGHT: u32 = 1;
    /// The view is not a plain lit backdrop: a room, a desk, a street.
    pub const BUSY: u32 = 2;
}

/// Indices into one detection record.
pub mod det {
    pub const ID: usize = 0;
    pub const SCORE: usize = 1;
    pub const X0: usize = 2;
    pub const Y0: usize = 3;
    pub const X1: usize = 4;
    pub const Y1: usize = 5;
    pub const RAW: usize = 6;
    pub const AGE: usize = 7;
    pub const PALM_X: usize = 8;
    pub const PALM_Y: usize = 9;
    pub const PALM_R: usize = 10;
    pub const FLAGS: usize = 11;
    pub const FLAG_RIM: u32 = 1;
    pub const FLAG_COAST: u32 = 2;
}

//! Every colour, weight, size and timing the renderer uses, in one place.
//! Values are from DESIGN.md sections 4, 5 and 8.
//! Colours are sRGB divided by 255 and are written to the framebuffer as they are. Sizes are CSS pixels. Times are ms.

pub const SPACE: [f32; 3] = [0.039, 0.059, 0.082];
pub const OCEAN: [f32; 3] = [0.071, 0.157, 0.227];
pub const LAND: [f32; 3] = [0.725, 0.663, 0.498];
pub const LIMB_SHADE: [f32; 3] = [0.031, 0.055, 0.086];
pub const COAST: [f32; 4] = [0.918, 0.875, 0.745, 0.9];
/// Lake shores use the coast colour at about half strength, so narrow lakes do not close up into bright marks.
pub const LAKE_SHORE: [f32; 4] = [0.918, 0.875, 0.745, 0.5];
pub const BORDER: [f32; 4] = [0.435, 0.373, 0.247, 0.6];
pub const GRATICULE: [f32; 4] = [0.357, 0.471, 0.565, 0.5];
pub const GRATICULE_MAJOR: [f32; 4] = [0.357, 0.471, 0.565, 1.0];
pub const RIM: [f32; 4] = [0.561, 0.663, 0.729, 0.55];
pub const HALO: [f32; 4] = [0.373, 0.525, 0.639, 0.22];
pub const PAPER: [f32; 3] = [0.945, 0.914, 0.839];
pub const SIGNAL: [f32; 3] = [0.898, 0.333, 0.231];
pub const INK: [f32; 3] = [0.039, 0.059, 0.082];

pub const COAST_WIDTH: f32 = 1.0;
pub const BORDER_WIDTH: f32 = 1.0;
pub const GRATICULE_WIDTH: f32 = 1.0;
pub const GRATICULE_MAJOR_WIDTH: f32 = 1.75;
pub const GRATICULE_STEP_DEG: i32 = 15;
pub const RIM_WIDTH: f32 = 1.0;
/// The halo fades to nothing at this multiple of the globe radius.
pub const HALO_REACH: f32 = 1.045;

/// Limb darkening: starts at this fraction of the radius and reaches LIMB_STRENGTH on the limb.
pub const LIMB_START: f32 = 0.55;
pub const LIMB_STRENGTH: f32 = 0.42;
pub const LIMB_POWER: f32 = 2.5;
/// Map lines fade out between these facing values so they thin towards the limb.
pub const LINE_FADE: [f32; 2] = [0.0, 0.2];
/// The arc and the cross-lines stay readable closer to the limb than the map lines do.
pub const OVERLAY_FADE: [f32; 2] = [0.0, 0.06];

pub const ARC_CORE: [f32; 4] = [0.945, 0.914, 0.839, 1.0];
pub const ARC_CORE_WIDTH: f32 = 2.0;
pub const ARC_CASING: [f32; 4] = [0.039, 0.059, 0.082, 0.6];
pub const ARC_CASING_WIDTH: f32 = 5.0;

pub const CROSS: [f32; 4] = [0.898, 0.333, 0.231, 0.8];
pub const CROSS_WIDTH: f32 = 1.5;
pub const CROSS_FADE_MS: f64 = 200.0;

/// Guess area circle: a paper wash with a dashed paper edge over an ink casing.
pub const AREA_FILL: [f32; 3] = [0.945, 0.914, 0.839];
pub const AREA_FILL_ALPHA: f32 = 0.16;
pub const AREA_FILL_ALPHA_WIDE: f32 = 0.08;
/// The wash thins linearly between these radii so a continental circle does not flatten land against water.
pub const AREA_FADE_KM: [f64; 2] = [1000.0, 3000.0];
pub const AREA_LINE: [f32; 4] = [0.945, 0.914, 0.839, 0.95];
pub const AREA_LINE_WIDTH: f32 = 1.5;
pub const AREA_CASING: [f32; 4] = [0.039, 0.059, 0.082, 0.5];
pub const AREA_CASING_WIDTH: f32 = 3.5;
/// One dash and its gap, measured along the outline.
pub const AREA_DASH_PERIOD: f32 = 10.0;
pub const AREA_DASH_ON: f32 = 0.6;
pub const AREA_MIN_DASHES: f32 = 8.0;
/// Below this on-screen radius the circle is not drawn, so a point answer reads as a point.
pub const AREA_MIN_RADIUS: f32 = 16.0;

/// Guess marker: ink disc, paper ring, paper centre dot.
pub const GUESS_DISC: f32 = 10.0;
pub const GUESS_RING: f32 = 7.5;
pub const GUESS_RING_STROKE: f32 = 2.5;
pub const GUESS_DOT: f32 = 2.0;
/// Target marker: nested diamonds given by their half-diagonals, and an ink centre dot.
pub const TARGET_INK: f32 = 12.5;
pub const TARGET_PAPER: f32 = 11.0;
pub const TARGET_SIGNAL: f32 = 8.0;
pub const TARGET_DOT: f32 = 1.5;
/// Markers fade out over this facing range instead of popping at the limb.
pub const MARKER_FADE: [f32; 2] = [0.0, 0.05];

pub const HOME_RADIUS_FRACTION: f64 = 0.46;
pub const REVEAL_MARGIN: f64 = 48.0;
/// The closest zoom shows this many km across the shorter frame side.
pub const MIN_SPAN_KM: f64 = 1000.0;
pub const MAX_DPR: f32 = 2.0;

/// Target landing: the marker settles from this scale while one ring expands and fades.
pub const TARGET_LAND_MS: f64 = 220.0;
pub const TARGET_LAND_SCALE: f32 = 1.8;
pub const TARGET_RING_MS: f64 = 600.0;
pub const TARGET_RING_GROWTH: f32 = 3.0;
pub const TARGET_RING_WIDTH: f32 = 1.5;

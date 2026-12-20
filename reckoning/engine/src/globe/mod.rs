//! The renderer half of the wasm API: the reveal and summary globe. Owner: Engineer A.
//! Angles are degrees, latitude first. Screen positions are CSS pixels from the canvas top left.
//! This file holds the state and the exported calls. The maths is in camera.rs and the GL is in render.rs.

mod camera;
mod mesh;
mod palette;
mod render;
mod shaders;
mod simplify;

use crate::types::{Camera, ScreenPoint};
use crate::world::World;
use camera::{View, V3};
use reckoning_world::geodata;
use render::{FrameInput, LegState, Renderer, MAX_LEGS};
use std::rc::Rc;
use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, WebGl2RenderingContext as Gl};

/// An eased change from one value to another. The clock starts on the first frame after the call.
#[derive(Clone, Copy, Debug)]
struct Tween<T> {
    from: T,
    to: T,
    start: Option<f64>,
    duration: f64,
}

impl<T: Copy> Tween<T> {
    /// Linear progress at `now`, 0 to 1.
    fn progress(&mut self, now: f64) -> f64 {
        let start = *self.start.get_or_insert(now);
        ((now - start) / self.duration).clamp(0.0, 1.0)
    }
}

/// One guess, its area, the target and the arc between them.
#[derive(Clone, Copy, Debug)]
struct Leg {
    guess: (f64, f64),
    target: (f64, f64),
    radius_km: f64,
    arc: f32,
    target_shown: bool,
    /// Start time of the landing animation: None when settled, Some(None) until its first frame.
    landing: Option<Option<f64>>,
    /// Milliseconds since the target landed, which drives the scale, the ring and the cross-line fade.
    landed_ms: f64,
}

#[derive(Clone, Copy, Debug)]
enum Drag {
    /// The sphere point that was under the pointer when the drag began, and the last pointer position.
    Grab(V3, f64, f64),
    /// The drag began off the globe, so it turns the globe at a fixed rate from the last position.
    Rate(f64, f64),
}

/// The camera and animation state. It has no GL in it, so the tests drive it natively.
struct State {
    view: View,
    /// Where the frame is heading. Framing calls and limits use this, not the animated value.
    frame_to: [f64; 4],
    frame_tween: Option<Tween<[f64; 4]>>,
    camera_tween: Option<Tween<(f64, f64, f64)>>,
    legs: [Option<Leg>; MAX_LEGS],
    drag: Option<Drag>,
    active: bool,
    reduced_motion: bool,
    areas_visible: bool,
    cross_lines: bool,
    dirty: bool,
}

/// Dragging holds the grabbed point exactly down to this cosine of its latitude (about 78 degrees).
const POLE_DRAG_COS: f64 = 0.2;

const LANDING_MS: f64 = {
    let a = if palette::TARGET_LAND_MS > palette::TARGET_RING_MS {
        palette::TARGET_LAND_MS
    } else {
        palette::TARGET_RING_MS
    };
    if a > palette::CROSS_FADE_MS {
        a
    } else {
        palette::CROSS_FADE_MS
    }
};

impl State {
    fn new() -> State {
        let frame = [0.0, 0.0, 300.0, 150.0];
        State {
            view: View { lat: 0.0, lon: 0.0, zoom: 1.0, frame },
            frame_to: frame,
            frame_tween: None,
            camera_tween: None,
            legs: [None; MAX_LEGS],
            drag: None,
            active: false,
            reduced_motion: false,
            areas_visible: true,
            cross_lines: false,
            dirty: true,
        }
    }

    fn animating(&self) -> bool {
        self.camera_tween.is_some()
            || self.frame_tween.is_some()
            || self.legs.iter().flatten().any(|l| l.landing.is_some())
    }

    /// Moves every running animation to `now`. Returns true while any of them still has time left.
    fn advance(&mut self, now: f64) -> bool {
        if let Some(tween) = &mut self.camera_tween {
            let t = tween.progress(now);
            let (lat, lon, zoom) = camera::lerp_camera(tween.from, tween.to, camera::ease_in_out(t));
            self.view = View { lat, lon, zoom, ..self.view };
            if t >= 1.0 {
                self.camera_tween = None;
            }
        }
        if let Some(tween) = &mut self.frame_tween {
            let t = tween.progress(now);
            let e = camera::ease_in_out(t);
            self.view.frame = core::array::from_fn(|i| tween.from[i] + (tween.to[i] - tween.from[i]) * e);
            if t >= 1.0 {
                self.view.frame = tween.to;
                self.frame_tween = None;
            }
        }
        for leg in self.legs.iter_mut().flatten() {
            if let Some(start) = &mut leg.landing {
                leg.landed_ms = (now - *start.get_or_insert(now)).max(0.0);
                if leg.landed_ms >= LANDING_MS {
                    leg.landing = None;
                }
            }
        }
        self.animating()
    }

    fn finish(&mut self) {
        if let Some(tween) = self.camera_tween.take() {
            self.view = View { lat: tween.to.0, lon: tween.to.1, zoom: tween.to.2, ..self.view };
        }
        if let Some(tween) = self.frame_tween.take() {
            self.view.frame = tween.to;
        }
        for leg in self.legs.iter_mut().flatten() {
            leg.landing = None;
        }
        self.dirty = true;
    }

    fn set_frame(&mut self, rect: [f64; 4], duration_ms: f64) {
        if rect.iter().any(|v| !v.is_finite()) {
            return;
        }
        let to = [rect[0], rect[1], rect[2].max(1.0), rect[3].max(1.0)];
        self.frame_to = to;
        if duration_ms > 0.0 && !self.reduced_motion && self.active {
            self.frame_tween = Some(Tween { from: self.view.frame, to, start: None, duration: duration_ms });
        } else {
            self.frame_tween = None;
            self.view.frame = to;
        }
        self.dirty = true;
    }

    fn fly_to(&mut self, lat: f64, lon: f64, zoom: f64, duration_ms: f64) {
        if !lat.is_finite() || !lon.is_finite() {
            return;
        }
        let to = (lat.clamp(-90.0, 90.0), camera::wrap_lon(lon), camera::clamp_zoom(zoom));
        // An inactive globe is not being drawn, so there is nothing to ease and nobody to ask for frames.
        if duration_ms > 0.0 && !self.reduced_motion && self.active {
            let from = (self.view.lat, self.view.lon, self.view.zoom);
            self.camera_tween = Some(Tween { from, to, start: None, duration: duration_ms });
        } else {
            self.camera_tween = None;
            self.view = View { lat: to.0, lon: to.1, zoom: to.2, ..self.view };
        }
        self.dirty = true;
    }

    fn frame_guess(&mut self, index: usize, duration_ms: f64) {
        if let Some(Some(leg)) = self.legs.get(index) {
            let zoom = camera::fit_circle_zoom(self.frame_to[2], self.frame_to[3], leg.radius_km);
            let (lat, lon) = leg.guess;
            self.fly_to(lat, lon, zoom, duration_ms);
        }
    }

    fn frame_leg(&mut self, index: usize, duration_ms: f64) {
        if let Some(Some(leg)) = self.legs.get(index) {
            let fit = camera::fit_leg(self.frame_to[2], self.frame_to[3], leg.guess, leg.target, leg.radius_km);
            self.fly_to(fit.0, fit.1, fit.2, duration_ms);
        }
    }

    /// The player takes over: a running camera move stops where it is.
    fn take_over(&mut self) {
        self.camera_tween = None;
    }

    fn drag_start(&mut self, x: f64, y: f64) {
        self.take_over();
        self.drag = Some(match self.view.unproject(x, y) {
            Some(point) => Drag::Grab(point, x, y),
            None => Drag::Rate(x, y),
        });
    }

    fn drag_move(&mut self, x: f64, y: f64) {
        if !x.is_finite() || !y.is_finite() {
            return;
        }
        match self.drag {
            Some(Drag::Grab(point, px, py)) => {
                let near = (self.view.lat, self.view.lon);
                // A point near a pole would spin the globe, so the turn is capped as if it were at POLE_DRAG_COS.
                let moved = (x - px).hypot(y - py) / self.view.radius();
                let max_turn = (moved / POLE_DRAG_COS).to_degrees() + 1e-6;
                (self.view.lat, self.view.lon) = camera::solve_centre(point, self.view.disc(x, y), near, max_turn);
                self.drag = Some(Drag::Grab(point, x, y));
            }
            Some(Drag::Rate(px, py)) => {
                let per_px = (1.0 / self.view.radius()).to_degrees();
                self.view.lon = camera::wrap_lon(self.view.lon - (x - px) * per_px);
                self.view.lat = (self.view.lat + (y - py) * per_px).clamp(-90.0, 90.0);
                self.drag = Some(Drag::Rate(x, y));
            }
            None => return,
        }
        self.dirty = true;
    }

    fn zoom_at(&mut self, factor: f64, x: f64, y: f64) {
        if !(factor.is_finite() && factor > 0.0) {
            return;
        }
        self.take_over();
        let zoom = camera::clamp_zoom(self.view.zoom * factor);
        if zoom == self.view.zoom {
            return;
        }
        let anchor = self.view.unproject(x, y);
        self.view.zoom = zoom;
        if let Some(point) = anchor {
            let s = self.view.disc(x, y);
            // Zooming out can push the pointer off the globe, and then there is no point to hold.
            if s[0] * s[0] + s[1] * s[1] < 0.95 {
                (self.view.lat, self.view.lon) = camera::solve_centre(point, s, (self.view.lat, self.view.lon), 360.0);
            }
        }
        self.dirty = true;
    }

    fn nudge(&mut self, dx: f64, dy: f64) {
        if !dx.is_finite() || !dy.is_finite() {
            return;
        }
        self.take_over();
        let span = (camera::span_km(self.view.zoom) / camera::EARTH_RADIUS_KM).to_degrees();
        self.view.lat = (self.view.lat + dy * span).clamp(-90.0, 90.0);
        // Meridians converge, so an east step covers more longitude at high latitude, within reason.
        let squeeze = self.view.lat.to_radians().cos().max(0.25);
        self.view.lon = camera::wrap_lon(self.view.lon + dx * span / squeeze);
        self.dirty = true;
    }

    fn project(&self, lat: f64, lon: f64) -> [f64; 3] {
        self.view.project(lat, lon)
    }

    /// The legs as the renderer needs them for the current frame.
    fn leg_states(&self) -> [Option<LegState>; MAX_LEGS] {
        self.legs.map(|slot| {
            slot.map(|leg| {
                let landing = leg.landing.is_some();
                let t = leg.landed_ms;
                let settle = camera::ease_out((t / palette::TARGET_LAND_MS).min(1.0)) as f32;
                let ring_t = (t / palette::TARGET_RING_MS).min(1.0);
                let ring = camera::ease_out(ring_t) as f32;
                LegState {
                    guess: camera::vec(leg.guess.0, leg.guess.1),
                    target: camera::vec(leg.target.0, leg.target.1),
                    radius_km: leg.radius_km,
                    arc: leg.arc,
                    target_shown: leg.target_shown,
                    target_scale: if landing {
                        palette::TARGET_LAND_SCALE + (1.0 - palette::TARGET_LAND_SCALE) * settle
                    } else {
                        1.0
                    },
                    ring: (landing && ring_t < 1.0)
                        .then(|| (1.0 + (palette::TARGET_RING_GROWTH - 1.0) * ring, 1.0 - ring_t as f32)),
                    cross_alpha: if landing { (t / palette::CROSS_FADE_MS).min(1.0) as f32 } else { 1.0 },
                }
            })
        })
    }
}

#[wasm_bindgen]
pub struct Globe {
    canvas: HtmlCanvasElement,
    gl: Gl,
    world: Rc<geodata::World>,
    /// None while the WebGL context is lost.
    renderer: Option<Renderer>,
    state: State,
    css_size: (f64, f64),
    dpr: f32,
    frames: u32,
    triangles: u32,
}

#[wasm_bindgen]
impl Globe {
    /// Takes over the canvas. Throws when WebGL2 is not available or a shader fails to build.
    /// The globe starts inactive, because the canvas is hidden until the first reveal.
    #[wasm_bindgen(constructor)]
    pub fn new(canvas: HtmlCanvasElement, world: &World) -> Result<Globe, JsValue> {
        // The canvas is opaque and the scene needs no depth, so both buffers are left out.
        let options = js_sys::Object::new();
        for (key, value) in [("alpha", false), ("depth", false), ("stencil", false), ("antialias", true)] {
            js_sys::Reflect::set(&options, &key.into(), &value.into())?;
        }
        let context = canvas.get_context_with_context_options("webgl2", &options)?;
        let gl: Gl = context.ok_or("WebGL2 is not available")?.dyn_into()?;
        let world = world.share();
        let renderer = Renderer::new(&gl, &world)?;
        Ok(Globe {
            canvas,
            gl,
            world,
            renderer: Some(renderer),
            state: State::new(),
            css_size: (300.0, 150.0),
            dpr: 1.0,
            frames: 0,
            triangles: 0,
        })
    }

    // ---- Frame loop -------------------------------------------------------------------------

    /// Turns rendering on or off. While off, frame() draws nothing and returns false, and animations are finished.
    /// The shell turns it on after showing the canvas (reveal, summary) and off before hiding it.
    pub fn set_active(&mut self, on: bool) {
        if !on {
            self.state.finish();
            self.state.drag = None;
        }
        self.state.active = on;
        self.state.dirty = true;
    }

    /// Sets the canvas size in CSS pixels. The engine caps the pixel ratio at 2 and sizes the drawing buffer.
    pub fn resize(&mut self, css_width: f32, css_height: f32, device_pixel_ratio: f32) {
        if !(css_width.is_finite() && css_height.is_finite() && device_pixel_ratio.is_finite()) {
            return;
        }
        self.css_size = (css_width.max(1.0) as f64, css_height.max(1.0) as f64);
        self.dpr = device_pixel_ratio.clamp(1.0, palette::MAX_DPR);
        let width = (self.css_size.0 * self.dpr as f64).round() as u32;
        let height = (self.css_size.1 * self.dpr as f64).round() as u32;
        // Assigning a size clears the drawing buffer, so it is only done when the size really changes.
        if self.canvas.width() != width {
            self.canvas.set_width(width);
        }
        if self.canvas.height() != height {
            self.canvas.set_height(height);
        }
        self.state.dirty = true;
    }

    /// Sets the box the globe is centred in, in CSS pixels from the canvas top left. It may extend past the canvas.
    /// The home radius is 0.46 of its shorter side. The change eases over `duration_ms`, and 0 cuts.
    pub fn set_frame(&mut self, x: f32, y: f32, width: f32, height: f32, duration_ms: f64) {
        self.state.set_frame([x as f64, y as f64, width as f64, height as f64], duration_ms);
    }

    /// Advances animations to `now_ms` (the requestAnimationFrame timestamp) and draws if anything changed.
    /// Returns true while an engine animation is running, which means the shell must request another frame.
    pub fn frame(&mut self, now_ms: f64) -> bool {
        if !self.state.active {
            return false;
        }
        let Some(renderer) = &mut self.renderer else {
            // Nothing can be drawn until the context returns, so no further frames are asked for.
            return false;
        };
        let moved = self.state.animating();
        let running = self.state.advance(now_ms);
        if self.state.dirty || moved {
            let legs = self.state.leg_states();
            let input = FrameInput {
                view: self.state.view,
                dpr: self.dpr,
                buffer: (self.canvas.width().max(1), self.canvas.height().max(1)),
                legs: &legs,
                areas: self.state.areas_visible,
                cross: self.state.cross_lines,
            };
            self.triangles = renderer.draw(&self.gl, &input);
            self.frames += 1;
            self.state.dirty = false;
        }
        running
    }

    /// Number of frames actually drawn since construction.
    pub fn frames(&self) -> u32 {
        self.frames
    }

    /// Number of triangles submitted in the last drawn frame.
    pub fn triangles(&self) -> u32 {
        self.triangles
    }

    /// The shell forwards the canvas webglcontextlost event here, after calling preventDefault on it.
    pub fn context_lost(&mut self) {
        self.renderer = None;
    }

    /// The shell forwards the canvas webglcontextrestored event here. All GL objects are rebuilt.
    pub fn context_restored(&mut self) -> Result<(), JsValue> {
        self.renderer = Some(Renderer::new(&self.gl, &self.world)?);
        self.state.dirty = true;
        Ok(())
    }

    /// When on, every engine animation (camera, frame, target landing) cuts to its end state.
    pub fn set_reduced_motion(&mut self, on: bool) {
        self.state.reduced_motion = on;
        if on {
            self.state.finish();
        }
    }

    /// Jumps every running engine animation to its end state.
    pub fn finish_animations(&mut self) {
        self.state.finish();
    }

    // ---- Camera -----------------------------------------------------------------------------

    pub fn camera(&self) -> Camera {
        Camera { lat: self.state.view.lat, lon: self.state.view.lon, zoom: self.state.view.zoom }
    }

    /// Great-circle length in km that the shorter side of the frame spans through the view centre.
    pub fn span_km(&self) -> f64 {
        camera::span_km(self.state.view.zoom)
    }

    /// Eases the camera to a centre and zoom over `duration_ms`. A duration of 0 cuts.
    pub fn fly_to(&mut self, lat: f64, lon: f64, zoom: f64, duration_ms: f64) {
        self.state.fly_to(lat, lon, zoom, duration_ms);
    }

    /// Centres on the guess of a leg, zoomed so its area circle fits the frame. This is the opening view of a reveal.
    pub fn frame_guess(&mut self, index: u32, duration_ms: f64) {
        self.state.frame_guess(index as usize, duration_ms);
    }

    /// Frames a leg by the PRD rule: guess and target at most 100 degrees apart are both fitted (with the area
    /// circle when it fits), else the target is centred at zoom 1. Never tighter than 1,000 km across.
    pub fn frame_leg(&mut self, index: u32, duration_ms: f64) {
        self.state.frame_leg(index as usize, duration_ms);
    }

    // ---- Input, forwarded by the shell as normalised gestures -------------------------------

    /// Starts a rotate drag. The geographic point under (x, y) stays under the pointer during the drag.
    pub fn drag_start(&mut self, x: f32, y: f32) {
        self.state.drag_start(x as f64, y as f64);
    }

    pub fn drag_move(&mut self, x: f32, y: f32) {
        self.state.drag_move(x as f64, y as f64);
    }

    pub fn drag_end(&mut self) {
        self.state.drag = None;
    }

    /// Multiplies the zoom by `factor`, keeping the point under (x, y) fixed where the limits allow.
    pub fn zoom_at(&mut self, factor: f64, x: f32, y: f32) {
        self.state.zoom_at(factor, x as f64, y as f64);
    }

    /// Moves the view centre by a fraction of the visible span. Positive dx is east, positive dy is north.
    pub fn nudge(&mut self, dx: f64, dy: f64) {
        self.state.nudge(dx, dy);
    }

    // ---- Projection, for DOM labels ---------------------------------------------------------

    /// Canvas position of a point on the globe.
    pub fn project(&self, lat: f64, lon: f64) -> ScreenPoint {
        let p = self.state.project(lat, lon);
        ScreenPoint { x: p[0] as f32, y: p[1] as f32, visible: p[2] > 0.0, facing: p[2] as f32 }
    }

    /// Batch form of project. Input is [lat, lon, ...]. Output is [x, y, facing, ...], and facing <= 0 means hidden.
    pub fn project_many(&self, lat_lon: &[f64]) -> Vec<f32> {
        let mut out = Vec::with_capacity(lat_lon.len() / 2 * 3);
        for pair in lat_lon.chunks_exact(2) {
            out.extend(self.state.project(pair[0], pair[1]).map(|v| v as f32));
        }
        out
    }

    // ---- Legs: one guess, its area circle, the target and the arc between them --------------

    /// Defines leg `index` (0 to 4). It starts with the guess marker and area circle shown, the arc undrawn
    /// and the target hidden. `radius_km` is the clamped radius from RoundResult.
    pub fn set_leg(
        &mut self,
        index: u32,
        guess_lat: f64,
        guess_lon: f64,
        radius_km: f64,
        target_lat: f64,
        target_lon: f64,
    ) {
        let numbers = [guess_lat, guess_lon, radius_km, target_lat, target_lon];
        if let (Some(slot), true) = (self.state.legs.get_mut(index as usize), numbers.iter().all(|v| v.is_finite())) {
            *slot = Some(Leg {
                guess: (guess_lat.clamp(-90.0, 90.0), guess_lon),
                target: (target_lat.clamp(-90.0, 90.0), target_lon),
                radius_km: radius_km.max(0.0),
                arc: 0.0,
                target_shown: false,
                landing: None,
                landed_ms: 0.0,
            });
            self.state.dirty = true;
        }
    }

    /// Sets the drawn fraction of the arc, 0 to 1 from the guess end. The shell animates this value.
    pub fn set_leg_arc(&mut self, index: u32, progress: f32) {
        if let Some(Some(leg)) = self.state.legs.get_mut(index as usize) {
            leg.arc = if progress.is_finite() { progress.clamp(0.0, 1.0) } else { 0.0 };
            self.state.dirty = true;
        }
    }

    /// Shows the target marker of a leg. With `animate` it plays the landing animation from DESIGN.md.
    pub fn show_target(&mut self, index: u32, animate: bool) {
        let play = animate && !self.state.reduced_motion && self.state.active;
        if let Some(Some(leg)) = self.state.legs.get_mut(index as usize) {
            leg.target_shown = true;
            leg.landing = play.then_some(None);
            leg.landed_ms = 0.0;
            self.state.dirty = true;
        }
    }

    /// Shows or hides every area circle. The shell hides them on the summary, where five would crowd the globe.
    pub fn set_areas_visible(&mut self, on: bool) {
        self.state.areas_visible = on;
        self.state.dirty = true;
    }

    /// Draws the parallel and the meridian of every shown target as thin signal lines. Off by default.
    /// They fade in with the landing animation of show_target.
    pub fn set_cross_lines(&mut self, on: bool) {
        self.state.cross_lines = on;
        self.state.dirty = true;
    }

    pub fn clear_legs(&mut self) {
        self.state.legs = [None; MAX_LEGS];
        self.state.dirty = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown() -> State {
        let mut s = State::new();
        s.active = true;
        s.set_frame([0.0, 0.0, 800.0, 600.0], 0.0);
        s
    }

    fn leg(guess: (f64, f64), target: (f64, f64), radius_km: f64) -> Option<Leg> {
        Some(Leg { guess, target, radius_km, arc: 0.0, target_shown: false, landing: None, landed_ms: 0.0 })
    }

    #[test]
    fn fly_to_eases_and_reports_truthfully() {
        let mut s = shown();
        s.fly_to(40.0, 100.0, 4.0, 900.0);
        assert!(s.animating());
        // The clock starts on the first frame, however late it comes.
        assert!(s.advance(5000.0));
        assert_eq!((s.view.lat, s.view.lon, s.view.zoom), (0.0, 0.0, 1.0));
        assert!(s.advance(5450.0));
        assert!(
            (s.view.lat - 20.0).abs() < 1e-3 && (s.view.lon - 50.0).abs() < 1e-3 && (s.view.zoom - 2.0).abs() < 1e-3
        );
        assert!(!s.advance(5900.0));
        assert_eq!((s.view.lat, s.view.lon, s.view.zoom), (40.0, 100.0, 4.0));
        assert!(!s.animating() && !s.advance(6000.0));
    }

    #[test]
    fn zero_duration_reduced_motion_and_inactive_all_cut() {
        let mut s = shown();
        s.fly_to(10.0, 20.0, 2.0, 0.0);
        assert!(!s.animating() && s.view.lat == 10.0);
        s.reduced_motion = true;
        s.fly_to(-10.0, -20.0, 3.0, 900.0);
        s.set_frame([10.0, 10.0, 400.0, 300.0], 500.0);
        assert!(!s.animating() && s.view.lon == -20.0 && s.view.frame == [10.0, 10.0, 400.0, 300.0]);
        s.reduced_motion = false;
        s.active = false;
        s.fly_to(0.0, 0.0, 1.0, 900.0);
        assert!(!s.animating() && s.view.zoom == 1.0);
    }

    #[test]
    fn finish_jumps_to_the_end_state() {
        let mut s = shown();
        s.legs[0] = leg((0.0, 0.0), (10.0, 10.0), 30.0);
        s.fly_to(40.0, 100.0, 4.0, 900.0);
        s.set_frame([100.0, 0.0, 600.0, 600.0], 500.0);
        s.legs[0].as_mut().unwrap().landing = Some(None);
        s.advance(0.0);
        s.advance(100.0);
        s.finish();
        assert!(!s.animating());
        assert_eq!((s.view.lat, s.view.lon, s.view.zoom), (40.0, 100.0, 4.0));
        assert_eq!(s.view.frame, [100.0, 0.0, 600.0, 600.0]);
        let state = s.leg_states()[0].unwrap();
        assert!(state.target_scale == 1.0 && state.ring.is_none() && state.cross_alpha == 1.0);
    }

    #[test]
    fn frame_eases_and_framing_uses_its_destination() {
        let mut s = shown();
        s.legs[0] = leg((0.0, 0.0), (0.0, 30.0), 30.0);
        s.set_frame([0.0, 0.0, 400.0, 300.0], 500.0);
        s.frame_leg(0, 0.0);
        let want = camera::fit_leg(400.0, 300.0, (0.0, 0.0), (0.0, 30.0), 30.0);
        assert!((s.view.lat - want.0).abs() < 1e-9 && (s.view.lon - want.1).abs() < 1e-9 && s.view.zoom == want.2);
        s.advance(0.0);
        assert!(s.advance(250.0));
        assert!((s.view.frame[2] - 600.0).abs() < 1e-3 && (s.view.frame[3] - 450.0).abs() < 1e-3);
        assert!(!s.advance(500.0));
        assert_eq!(s.view.frame, [0.0, 0.0, 400.0, 300.0]);
    }

    #[test]
    fn frame_guess_fits_the_circle_and_respects_the_zoom_limit() {
        let mut s = shown();
        s.legs[0] = leg((45.5, -124.8), (42.0, -123.0), 120.0);
        s.legs[1] = leg((45.0, 90.0), (18.5, 9.2), 5000.0);
        s.frame_guess(0, 0.0);
        assert_eq!((s.view.lat, s.view.lon), (45.5, -124.8));
        assert_eq!(s.view.zoom, camera::max_zoom());
        s.frame_guess(1, 0.0);
        let on_screen = s.view.radius() * (5000.0 / camera::EARTH_RADIUS_KM).sin();
        assert!((on_screen - (300.0 - palette::REVEAL_MARGIN)).abs() < 1e-6);
        s.frame_guess(3, 0.0);
        assert_eq!((s.view.lat, s.view.lon), (45.0, 90.0));
    }

    #[test]
    fn dragging_keeps_the_grabbed_point_and_cancels_a_camera_move() {
        let mut s = shown();
        s.fly_to(20.0, 30.0, 2.0, 0.0);
        s.fly_to(50.0, 90.0, 5.0, 900.0);
        s.advance(0.0);
        s.advance(300.0);
        let before = s.view;
        s.drag_start(450.0, 320.0);
        assert!(s.camera_tween.is_none() && s.view == before, "the move stops where it is");
        let grabbed = camera::lat_lon(s.view.unproject(450.0, 320.0).unwrap());
        for (x, y) in [(460.0, 330.0), (520.0, 280.0), (300.0, 200.0), (640.0, 420.0)] {
            s.drag_move(x, y);
            let p = s.project(grabbed.0, grabbed.1);
            assert!((p[0] - x).abs() < 1e-4 && (p[1] - y).abs() < 1e-4 && p[2] > 0.0);
        }
        // Near a pole the grabbed point may slip, but the globe never spins faster than the pointer warrants.
        let mut s = shown();
        s.fly_to(70.0, 0.0, 1.0, 0.0);
        let pole = s.project(89.0, 20.0);
        s.drag_start(pole[0], pole[1]);
        let mut x = pole[0];
        for _ in 0..40 {
            let before = s.view;
            x += 4.0;
            s.drag_move(x, pole[1] + 20.0);
            let turn = camera::wrap_lon(s.view.lon - before.lon).abs();
            assert!(
                turn <= (21.0f64 / s.view.radius() / POLE_DRAG_COS).to_degrees()
                    && (s.view.lat - before.lat).abs() < 6.0
            );
        }
        // A drag that starts off the globe still turns it.
        let mut s = shown();
        s.drag_start(5.0, 5.0);
        s.drag_move(25.0, 5.0);
        assert!(s.view.lon < 0.0 && s.view.lat == 0.0);
    }

    #[test]
    fn zoom_keeps_the_point_under_the_pointer_and_clamps() {
        let mut s = shown();
        s.fly_to(30.0, -40.0, 2.0, 0.0);
        let (x, y) = (520.0, 240.0);
        let held = camera::lat_lon(s.view.unproject(x, y).unwrap());
        for factor in [1.25, 1.25, 2.0, 0.8, 0.5] {
            s.zoom_at(factor, x, y);
            let p = s.project(held.0, held.1);
            assert!((p[0] - x).abs() < 1e-4 && (p[1] - y).abs() < 1e-4, "factor {factor}");
        }
        s.zoom_at(1e6, x, y);
        assert_eq!(s.view.zoom, camera::max_zoom());
        s.zoom_at(1e-6, 400.0, 300.0);
        assert_eq!(s.view.zoom, 1.0);
        s.zoom_at(f64::NAN, x, y);
        s.zoom_at(-2.0, x, y);
        assert_eq!(s.view.zoom, 1.0);
    }

    #[test]
    fn nudge_moves_by_a_fraction_of_the_span() {
        let mut s = shown();
        s.nudge(0.1, 0.0);
        assert!((s.view.lon - 18.0).abs() < 1e-9 && s.view.lat == 0.0);
        s.nudge(0.0, 0.1);
        assert!((s.view.lat - 18.0).abs() < 1e-9);
        s.fly_to(0.0, 0.0, camera::max_zoom(), 0.0);
        s.nudge(0.0, -0.1);
        assert!((s.view.lat + (100.0 / camera::EARTH_RADIUS_KM).to_degrees()).abs() < 1e-9);
        for _ in 0..500 {
            s.nudge(0.0, 0.1);
        }
        assert_eq!(s.view.lat, 90.0);
    }

    #[test]
    fn target_landing_runs_once_and_ends() {
        let mut s = shown();
        s.legs[0] = leg((0.0, 0.0), (10.0, 10.0), 30.0);
        let l = s.legs[0].as_mut().unwrap();
        l.target_shown = true;
        l.landing = Some(None);
        assert!(s.advance(1000.0));
        let first = s.leg_states()[0].unwrap();
        assert!(first.target_scale == palette::TARGET_LAND_SCALE && first.cross_alpha == 0.0);
        assert_eq!(first.ring, Some((1.0, 1.0)));
        assert!(s.advance(1300.0));
        let mid = s.leg_states()[0].unwrap();
        assert!(mid.target_scale == 1.0 && mid.cross_alpha == 1.0);
        let (grow, alpha) = mid.ring.unwrap();
        assert!(grow > 1.0 && grow < palette::TARGET_RING_GROWTH && alpha > 0.0 && alpha < 1.0);
        assert!(!s.advance(1600.0));
        assert!(s.leg_states()[0].unwrap().ring.is_none());
    }
}

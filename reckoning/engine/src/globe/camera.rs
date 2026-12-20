//! Pure view maths for the orthographic globe: projection, drag, zoom, framing and easing. No GL, tested natively.
//! Angles in the public functions are degrees, latitude first. Screen positions are CSS pixels, y down.

use super::palette::{HOME_RADIUS_FRACTION, MIN_SPAN_KM, REVEAL_MARGIN};
use std::f64::consts::{FRAC_PI_2, PI};

pub type V3 = [f64; 3];

pub const EARTH_RADIUS_KM: f64 = 6371.0;
/// Guess and target further apart than this are not framed together.
pub const FRAME_BOTH_MAX_DEG: f64 = 100.0;

pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

pub fn norm(a: V3) -> V3 {
    let len = dot(a, a).sqrt();
    if len < 1e-300 {
        return [0.0, 0.0, 1.0];
    }
    [a[0] / len, a[1] / len, a[2] / len]
}

pub fn axpy(a: V3, s: f64, b: V3, t: f64) -> V3 {
    [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t]
}

/// The f64 twin of reckoning_world::sphere::to_xyz, because f32 is too coarse for drag solving at full zoom.
pub fn vec(lat: f64, lon: f64) -> V3 {
    let (la, lo) = (lat.to_radians(), lon.to_radians());
    [la.cos() * lo.sin(), la.sin(), la.cos() * lo.cos()]
}

pub fn lat_lon(p: V3) -> (f64, f64) {
    (p[1].atan2((p[0] * p[0] + p[2] * p[2]).sqrt()).to_degrees(), p[0].atan2(p[2]).to_degrees())
}

pub fn wrap_lon(lon: f64) -> f64 {
    (lon + 180.0).rem_euclid(360.0) - 180.0
}

/// Angle between two unit vectors in radians, stable for tiny and near-antipodal angles.
pub fn angle(a: V3, b: V3) -> f64 {
    let c = cross(a, b);
    dot(c, c).sqrt().atan2(dot(a, b))
}

/// Two unit vectors that span the tangent plane at `c`, the first pointing east where east exists.
pub fn tangent_basis(c: V3) -> (V3, V3) {
    let up = if c[1].abs() > 0.999 { [1.0, 0.0, 0.0] } else { [0.0, 1.0, 0.0] };
    let e1 = norm(cross(up, c));
    (e1, cross(c, e1))
}

/// Point at fraction `t` of the great circle from `a` to `b`.
pub fn great_circle(a: V3, b: V3, t: f64) -> V3 {
    let om = angle(a, b);
    let mut side = axpy(b, 1.0, a, -dot(a, b));
    if dot(side, side) < 1e-18 {
        // Identical or antipodal ends have no unique circle, so the one over the north pole is used.
        let pole = if a[1].abs() > 0.999 { [0.0, 0.0, 1.0] } else { [0.0, 1.0, 0.0] };
        side = axpy(pole, 1.0, a, -dot(a, pole));
    }
    let side = norm(side);
    norm(axpy(a, (t * om).cos(), side, (t * om).sin()))
}

/// Largest zoom: the shorter frame side then spans MIN_SPAN_KM through the view centre.
pub fn max_zoom() -> f64 {
    1.0 / (2.0 * HOME_RADIUS_FRACTION * (MIN_SPAN_KM / 2.0 / EARTH_RADIUS_KM).sin())
}

pub fn clamp_zoom(zoom: f64) -> f64 {
    if zoom.is_finite() {
        zoom.clamp(1.0, max_zoom())
    } else {
        1.0
    }
}

/// Great-circle length that the shorter frame side spans through the view centre.
pub fn span_km(zoom: f64) -> f64 {
    2.0 * (1.0 / (2.0 * HOME_RADIUS_FRACTION * zoom)).min(1.0).asin() * EARTH_RADIUS_KM
}

/// Camera centre, zoom and the frame box (x, y, width, height) the globe is centred in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    pub lat: f64,
    pub lon: f64,
    pub zoom: f64,
    pub frame: [f64; 4],
}

impl View {
    /// Globe radius in CSS pixels.
    pub fn radius(&self) -> f64 {
        HOME_RADIUS_FRACTION * self.frame[2].min(self.frame[3]) * self.zoom
    }

    pub fn centre(&self) -> [f64; 2] {
        [self.frame[0] + self.frame[2] / 2.0, self.frame[1] + self.frame[3] / 2.0]
    }

    /// Rows are the east, north and towards-the-viewer axes of the view, in sphere coordinates.
    pub fn basis(&self) -> [V3; 3] {
        let (la, lo) = (self.lat.to_radians(), self.lon.to_radians());
        [
            [lo.cos(), 0.0, -lo.sin()],
            [-la.sin() * lo.sin(), la.cos(), -la.sin() * lo.cos()],
            [la.cos() * lo.sin(), la.sin(), la.cos() * lo.cos()],
        ]
    }

    /// Sphere vector to view space: x right, y up, z towards the viewer.
    pub fn to_view(&self, p: V3) -> V3 {
        let b = self.basis();
        [dot(b[0], p), dot(b[1], p), dot(b[2], p)]
    }

    /// Screen x, y and the facing value (1 at the centre, 0 on the limb, negative behind).
    pub fn project(&self, lat: f64, lon: f64) -> [f64; 3] {
        let v = self.to_view(vec(lat, lon));
        let (c, r) = (self.centre(), self.radius());
        [c[0] + r * v[0], c[1] - r * v[1], v[2]]
    }

    /// Screen position in unit-disc coordinates: x right, y up, the limb at length 1.
    pub fn disc(&self, x: f64, y: f64) -> [f64; 2] {
        let (c, r) = (self.centre(), self.radius());
        [(x - c[0]) / r, (c[1] - y) / r]
    }

    /// The sphere point under a screen position, or None off the disc.
    pub fn unproject(&self, x: f64, y: f64) -> Option<V3> {
        let s = self.disc(x, y);
        let rr = s[0] * s[0] + s[1] * s[1];
        if rr > 1.0 {
            return None;
        }
        let b = self.basis();
        let z = (1.0 - rr).sqrt();
        Some(core::array::from_fn(|i| b[0][i] * s[0] + b[1][i] * s[1] + b[2][i] * z))
    }
}

/// Camera latitudes (radians) that put a point of latitude `phi`, `delta` east of the centre, at disc height `sy`.
fn solve_lat(phi: f64, delta: f64, sy: f64) -> Option<[f64; 2]> {
    // sy = sin(phi) cos(lat0) - cos(phi) cos(delta) sin(lat0) = m cos(lat0 + alpha).
    let (a, b) = (phi.sin(), phi.cos() * delta.cos());
    let m = (a * a + b * b).sqrt();
    if m < 1e-12 {
        return None;
    }
    let (alpha, q) = (b.atan2(a), (sy / m).clamp(-1.0, 1.0).acos());
    Some([q - alpha, -q - alpha].map(|lat0| ((lat0 + PI).rem_euclid(2.0 * PI) - PI).clamp(-FRAC_PI_2, FRAC_PI_2)))
}

/// Camera centre (lat, lon) that puts sphere point `g` at unit-disc position `s` with north up.
/// Where no centre does that (near the poles), the closest reachable one is returned.
/// `max_turn` limits the change of longitude in degrees, because a point near a pole would otherwise spin the globe.
pub fn solve_centre(g: V3, s: [f64; 2], near: (f64, f64), max_turn: f64) -> (f64, f64) {
    let (phi, lam) = (g[1].clamp(-1.0, 1.0).asin(), g[0].atan2(g[2]));
    // Positions on the limb are ill-conditioned, so the pointer is held just inside it.
    let len = (s[0] * s[0] + s[1] * s[1]).sqrt();
    let k = if len > 0.985 { 0.985 / len } else { 1.0 };
    let (sx, sy) = (s[0] * k, s[1] * k);
    let near_delta = lam - near.1.to_radians();
    let d1 = if phi.cos() > 1e-9 { (sx / phi.cos()).clamp(-1.0, 1.0).asin() } else { near_delta };
    let mut best = (f64::INFINITY, near);
    for exact in [d1, PI - d1] {
        let turn = wrap_lon((lam - exact).to_degrees() - near.1);
        let lon = wrap_lon(near.1 + turn.clamp(-max_turn, max_turn));
        let delta = lam - lon.to_radians();
        for lat0 in solve_lat(phi, delta, sy).into_iter().flatten() {
            let cand = (lat0.to_degrees(), lon);
            let v = View { lat: cand.0, lon: cand.1, zoom: 1.0, frame: [0.0; 4] }.to_view(g);
            let miss = (v[0] - sx).hypot(v[1] - sy) + if v[2] < 0.0 { 10.0 } else { 0.0 };
            let moved = (cand.0 - near.0).abs() + wrap_lon(cand.1 - near.1).abs();
            // The pointer error dominates, and the smaller camera move breaks ties between exact solutions.
            let cost = miss * 1e6 + moved;
            if cost < best.0 {
                best = (cost, cand);
            }
        }
    }
    best.1
}

/// Unit-disc bounds [x0, x1, y0, y1] of a spherical cap with view-space centre `c` and angular radius `a`.
pub fn cap_bounds(c: V3, a: f64) -> [f64; 4] {
    let range = |v: f64| {
        let t = v.clamp(-1.0, 1.0).acos();
        ((t + a).min(PI).cos(), (t - a).max(0.0).cos())
    };
    let ((x0, x1), (y0, y1)) = (range(c[0]), range(c[1]));
    [x0, x1, y0, y1]
}

/// Free half extents of a frame once the reveal margin is taken off, never less than a fifth of the side.
fn room(w: f64, h: f64) -> [f64; 2] {
    [(w / 2.0 - REVEAL_MARGIN).max(w * 0.2), (h / 2.0 - REVEAL_MARGIN).max(h * 0.2)]
}

/// Zoom at which a circle of `radius_km` around the view centre fits a frame of `w` by `h`.
pub fn fit_circle_zoom(w: f64, h: f64, radius_km: f64) -> f64 {
    let free = room(w, h);
    let a = (radius_km / EARTH_RADIUS_KM).clamp(0.0, FRAC_PI_2);
    clamp_zoom(free[0].min(free[1]) / a.sin().max(1e-9) / (HOME_RADIUS_FRACTION * w.min(h)))
}

/// The PRD framing rule. Returns (lat, lon, zoom) for a frame of `w` by `h`.
pub fn fit_leg(w: f64, h: f64, guess: (f64, f64), target: (f64, f64), radius_km: f64) -> (f64, f64, f64) {
    let (g, t) = (vec(guess.0, guess.1), vec(target.0, target.1));
    let sep = angle(g, t);
    if sep > FRAME_BOTH_MAX_DEG.to_radians() {
        return (target.0, wrap_lon(target.1), 1.0);
    }
    let (lat, lon) = lat_lon(great_circle(g, t, 0.5));
    let view = View { lat, lon, zoom: 1.0, frame: [0.0, 0.0, w, h] };
    let (vg, vt) = (view.to_view(g), view.to_view(t));
    let mut ext = [vg[0].abs().max(vt[0].abs()), vg[1].abs().max(vt[1].abs())];
    let a = (radius_km / EARTH_RADIUS_KM).max(0.0);
    // The circle is part of the picture only while all of it faces the viewer.
    if sep / 2.0 + a < FRAC_PI_2 {
        let b = cap_bounds(vg, a);
        ext = [ext[0].max(b[0].abs()).max(b[1].abs()), ext[1].max(b[2].abs()).max(b[3].abs())];
    }
    let free = room(w, h);
    let radius = (free[0] / ext[0].max(1e-9)).min(free[1] / ext[1].max(1e-9));
    (lat, lon, clamp_zoom(radius / (HOME_RADIUS_FRACTION * w.min(h))))
}

/// CSS cubic-bezier(x1, y1, x2, y2) timing function.
pub fn bezier_ease(x1: f64, y1: f64, x2: f64, y2: f64, x: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let cubic = |p1: f64, p2: f64, s: f64| {
        let r = 1.0 - s;
        3.0 * r * r * s * p1 + 3.0 * r * s * s * p2 + s * s * s
    };
    // The x polynomial is monotonic for valid easings, so bisection always converges.
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..28 {
        let s = (lo + hi) / 2.0;
        if cubic(x1, x2, s) < x {
            lo = s;
        } else {
            hi = s;
        }
    }
    cubic(y1, y2, (lo + hi) / 2.0)
}

/// The design's --ease-in-out, used for camera and frame moves.
pub fn ease_in_out(x: f64) -> f64 {
    bezier_ease(0.65, 0.0, 0.35, 1.0, x)
}

/// The design's --ease-out, used for the target landing.
pub fn ease_out(x: f64) -> f64 {
    bezier_ease(0.22, 1.0, 0.36, 1.0, x)
}

/// Camera path for fly-to: latitude and zoom ease directly, longitude takes the short way round.
pub fn lerp_camera(from: (f64, f64, f64), to: (f64, f64, f64), t: f64) -> (f64, f64, f64) {
    if t >= 1.0 {
        return to;
    }
    let lat = from.0 + (to.0 - from.0) * t;
    let lon = wrap_lon(from.1 + wrap_lon(to.1 - from.1) * t);
    // Zoom is interpolated in log space so the apparent speed is even.
    let zoom = (from.2.ln() + (to.2.ln() - from.2.ln()) * t).exp();
    (lat, lon, zoom)
}

#[cfg(test)]
mod tests {
    use super::*;
    use reckoning_world::sphere::to_xyz;

    const FRAME: [f64; 4] = [100.0, 50.0, 800.0, 600.0];

    /// Small deterministic generator so the tests need no dependency.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 11) as f64 / (1u64 << 53) as f64
        }
        fn range(&mut self, lo: f64, hi: f64) -> f64 {
            lo + (hi - lo) * self.next()
        }
    }

    fn view(lat: f64, lon: f64, zoom: f64) -> View {
        View { lat, lon, zoom, frame: FRAME }
    }

    #[test]
    fn vec_matches_the_shared_sphere_convention() {
        for (lat, lon) in [(0.0, 0.0), (90.0, 0.0), (0.0, 90.0), (-33.9, 151.2), (64.1, -21.9), (10.0, 179.5)] {
            let (a, b) = (vec(lat, lon), to_xyz(lat, lon));
            for i in 0..3 {
                assert!((a[i] - b[i] as f64).abs() < 1e-6);
            }
            let (la, lo) = lat_lon(a);
            assert!((la - lat).abs() < 1e-9 && (lat.abs() > 89.9 || wrap_lon(lo - lon).abs() < 1e-9));
        }
    }

    #[test]
    fn projection_centre_axes_and_radius() {
        let v = view(20.0, 30.0, 2.0);
        assert!((v.radius() - 0.46 * 600.0 * 2.0).abs() < 1e-9);
        let p = v.project(20.0, 30.0);
        assert!((p[0] - 500.0).abs() < 1e-9 && (p[1] - 350.0).abs() < 1e-9 && (p[2] - 1.0).abs() < 1e-12);
        // North is up and east is right.
        assert!(v.project(21.0, 30.0)[1] < p[1] && (v.project(21.0, 30.0)[0] - p[0]).abs() < 1e-9);
        assert!(v.project(20.0, 31.0)[0] > p[0]);
        // The antipode faces away.
        assert!((v.project(-20.0, -150.0)[2] + 1.0).abs() < 1e-12);
    }

    #[test]
    fn project_and_unproject_round_trip() {
        let mut rng = Rng(7);
        for _ in 0..2000 {
            let v = view(rng.range(-90.0, 90.0), rng.range(-180.0, 180.0), rng.range(1.0, max_zoom()));
            let (lat, lon) = (rng.range(-89.0, 89.0), rng.range(-180.0, 180.0));
            let p = v.project(lat, lon);
            if p[2] < 0.05 {
                continue;
            }
            let (la, lo) = lat_lon(v.unproject(p[0], p[1]).unwrap());
            assert!((la - lat).abs() < 1e-6 && wrap_lon(lo - lon).abs() * lat.to_radians().cos() < 1e-6);
        }
        let v = view(0.0, 0.0, 1.0);
        assert!(v.unproject(500.0 + v.radius() + 1.0, 350.0).is_none());
        assert!(v.unproject(500.0, 350.0).is_some());
    }

    #[test]
    fn poles_and_antimeridian_project_cleanly() {
        let v = view(-89.0, 0.0, 1.0);
        let p = v.project(-90.0, 123.0);
        assert!(p[2] > 0.99 && (p[0] - 500.0).abs() < 1e-6);
        let v = view(90.0, 40.0, 3.0);
        assert!(v.project(90.0, -70.0)[2] > 0.999_999);
        let v = view(60.0, 180.0, 1.0);
        let (a, b) = (v.project(60.0, 179.5), v.project(60.0, -179.5));
        assert!(a[2] > 0.99 && b[2] > 0.99 && a[0] < 500.0 && b[0] > 500.0 && (a[1] - b[1]).abs() < 1e-9);
        assert_eq!(wrap_lon(180.0), -180.0);
        assert_eq!(wrap_lon(-190.0), 170.0);
        assert_eq!(wrap_lon(540.0), -180.0);
    }

    #[test]
    fn zoom_limits_match_the_thousand_km_rule() {
        assert!((span_km(max_zoom()) - 1000.0).abs() < 1e-6);
        assert!((max_zoom() - 13.86).abs() < 0.02);
        assert!((span_km(1.0) - PI * EARTH_RADIUS_KM).abs() < 1e-6);
        assert_eq!(clamp_zoom(0.2), 1.0);
        assert_eq!(clamp_zoom(99.0), max_zoom());
        assert_eq!(clamp_zoom(f64::NAN), 1.0);
    }

    #[test]
    fn grabbed_point_stays_under_the_pointer() {
        let mut rng = Rng(11);
        let mut checked = 0;
        for _ in 0..4000 {
            let from = (rng.range(-80.0, 80.0), rng.range(-180.0, 180.0));
            let to = view(
                (from.0 + rng.range(-25.0, 25.0)).clamp(-88.0, 88.0),
                from.1 + rng.range(-40.0, 40.0),
                rng.range(1.0, 6.0),
            );
            // A point and the screen position it has in some reachable view form a solvable case.
            let g = vec(rng.range(-85.0, 85.0), rng.range(-180.0, 180.0));
            let s = to.to_view(g);
            if s[2] < 0.25 {
                continue;
            }
            let (lat, lon) = solve_centre(g, [s[0], s[1]], from, 360.0);
            let got = View { lat, lon, ..to }.to_view(g);
            assert!((got[0] - s[0]).abs() < 1e-7 && (got[1] - s[1]).abs() < 1e-7 && got[2] > 0.0, "{from:?} {to:?}");
            checked += 1;
        }
        assert!(checked > 1000);
    }

    #[test]
    fn drag_solution_is_bounded_near_the_poles_and_off_the_disc() {
        // A point near the pole dragged sideways asks for an unreachable view. The answer stays in range.
        let g = vec(88.0, 10.0);
        let mut near = (60.0, 0.0);
        let mut y = 0.3;
        while y > -0.95 {
            let next = solve_centre(g, [0.05, y], near, 3.0);
            assert!(next.0 >= -90.0 && next.0 <= 90.0 && wrap_lon(next.1 - near.1).abs() <= 3.0 + 1e-9);
            assert!((next.0 - near.0).abs() < 12.0, "latitude jumped from {near:?} to {next:?}");
            near = next;
            y -= 0.02;
        }
        // With the turn limited, the latitude is still solved exactly for the pointer height.
        let (lat, lon) = solve_centre(vec(40.0, 50.0), [0.3, 0.2], (10.0, 0.0), 1.0);
        let v = View { lat, lon, zoom: 1.0, frame: [0.0; 4] }.to_view(vec(40.0, 50.0));
        assert!((lon - 1.0).abs() < 1e-9 && (v[1] - 0.2).abs() < 1e-9 && (v[0] - 0.3).abs() > 0.01);
        // A pointer outside the disc is treated as one on the limb in the same direction.
        let far = solve_centre(vec(0.0, 0.0), [5.0, 0.0], (0.0, 0.0), 360.0);
        assert!(far.0.abs() < 1e-6 && far.1 < -70.0 && far.1 > -90.0);
    }

    #[test]
    fn frame_leg_rule_at_30_100_and_150_degrees() {
        let (w, h) = (800.0, 600.0);
        for sep in [30.0, 100.0] {
            let (lat, lon, zoom) = fit_leg(w, h, (0.0, 0.0), (0.0, sep), 0.0);
            assert!(lat.abs() < 1e-9 && (lon - sep / 2.0).abs() < 1e-9);
            let v = View { lat, lon, zoom, frame: [0.0, 0.0, w, h] };
            for p in [v.project(0.0, 0.0), v.project(0.0, sep)] {
                assert!(p[2] > 0.0 && p[0] >= REVEAL_MARGIN - 1e-6 && p[0] <= w - REVEAL_MARGIN + 1e-6);
            }
            // The fit is tight: the points sit on the margin unless the zoom floor of 1 holds them further in.
            assert!((v.project(0.0, 0.0)[0] - REVEAL_MARGIN).abs() < 1e-6 || zoom == 1.0);
        }
        assert_eq!(fit_leg(w, h, (0.0, 0.0), (0.0, 100.5), 30.0), (0.0, 100.5, 1.0));
        assert_eq!(fit_leg(w, h, (10.0, 20.0), (-40.0, 170.0), 30.0), (-40.0, 170.0, 1.0));
        // A vertical leg in a wide frame is limited by the frame height.
        let (_, _, zoom) = fit_leg(w, h, (-15.0, 0.0), (15.0, 0.0), 0.0);
        let v = View { lat: 0.0, lon: 0.0, zoom, frame: [0.0, 0.0, w, h] };
        assert!((v.project(15.0, 0.0)[1] - REVEAL_MARGIN).abs() < 1e-6);
    }

    #[test]
    fn frame_leg_never_zooms_past_the_limit_and_handles_edge_pairs() {
        let (_, _, zoom) = fit_leg(800.0, 600.0, (35.68, 139.69), (35.69, 139.70), 5.0);
        assert_eq!(zoom, max_zoom());
        // Across the antimeridian the centre is on the short side.
        let (lat, lon, _) = fit_leg(800.0, 600.0, (10.0, 179.0), (10.0, -179.0), 5.0);
        assert!(lon.abs() > 179.9 && (lat - 10.0).abs() < 0.01);
        // Across the pole the centre is the pole.
        let (lat, _, zoom) = fit_leg(800.0, 600.0, (80.0, 0.0), (80.0, 180.0), 5.0);
        assert!(lat > 89.999 && zoom > 1.0);
        // The same point twice is a valid leg.
        let (lat, lon, zoom) = fit_leg(800.0, 600.0, (12.0, 34.0), (12.0, 34.0), 5.0);
        assert!((lat - 12.0).abs() < 1e-9 && (lon - 34.0).abs() < 1e-9 && zoom == max_zoom());
        // Nearly antipodal pairs centre on the target at whole-globe zoom.
        assert_eq!(fit_leg(800.0, 600.0, (35.68, 139.69), (-35.0, -40.0), 30.0), (-35.0, -40.0, 1.0));
    }

    #[test]
    fn circle_fit_at_5_500_and_5000_km() {
        let (w, h) = (800.0, 600.0);
        assert_eq!(fit_circle_zoom(w, h, 5.0), max_zoom());
        for km in [500.0, 5000.0] {
            let zoom = fit_circle_zoom(w, h, km);
            let v = View { lat: 40.0, lon: -100.0, zoom, frame: [0.0, 0.0, w, h] };
            let on_screen = v.radius() * (km / EARTH_RADIUS_KM).sin();
            assert!((on_screen - (h / 2.0 - REVEAL_MARGIN)).abs() < 1e-6 || zoom == 1.0, "{km}");
        }
        assert!(fit_circle_zoom(w, h, 5000.0) > 1.0);
        // The leg fit includes the circle while it faces the viewer.
        let (_, _, tight) = fit_leg(w, h, (0.0, 0.0), (0.0, 10.0), 5.0);
        let (lat, lon, wide) = fit_leg(w, h, (0.0, 0.0), (0.0, 10.0), 2000.0);
        assert!(wide < tight);
        let v = View { lat, lon, zoom: wide, frame: [0.0, 0.0, w, h] };
        let b = cap_bounds(v.to_view(vec(0.0, 0.0)), 2000.0 / EARTH_RADIUS_KM);
        assert!((v.radius() * b[2].abs().max(b[3].abs()) - (h / 2.0 - REVEAL_MARGIN)).abs() < 1e-6);
    }

    #[test]
    fn cap_bounds_cover_the_circle_and_the_poles_of_the_view() {
        let mut rng = Rng(3);
        for _ in 0..300 {
            let c = vec(rng.range(-90.0, 90.0), rng.range(-180.0, 180.0));
            let a = rng.range(0.0005, 0.8);
            let b = cap_bounds(c, a);
            let (side, other) = tangent_basis(c);
            let mut reach = [f64::MAX, f64::MIN, f64::MAX, f64::MIN];
            for i in 0..720 {
                let t = i as f64 * PI / 360.0;
                let dir = axpy(side, t.cos(), other, t.sin());
                let p = axpy(c, a.cos(), dir, a.sin());
                assert!(p[0] >= b[0] - 1e-9 && p[0] <= b[1] + 1e-9 && p[1] >= b[2] - 1e-9 && p[1] <= b[3] + 1e-9);
                reach = [reach[0].min(p[0]), reach[1].max(p[0]), reach[2].min(p[1]), reach[3].max(p[1])];
            }
            // The box is tight unless the cap contains an extreme point of the sphere, where it is 1.
            for i in 0..4 {
                assert!((reach[i] - b[i]).abs() < 1e-4 || b[i].abs() > 1.0 - 1e-12);
            }
        }
        // A cap that contains the top of the sphere reaches y = 1.
        assert_eq!(cap_bounds(vec(80.0, 0.0), 0.5)[3], 1.0);
    }

    #[test]
    fn great_circle_interpolation() {
        let (a, b) = (vec(0.0, 0.0), vec(0.0, 90.0));
        let (lat, lon) = lat_lon(great_circle(a, b, 0.5));
        assert!(lat.abs() < 1e-9 && (lon - 45.0).abs() < 1e-9);
        // Across the antimeridian the short way is taken.
        let (lat, lon) = lat_lon(great_circle(vec(10.0, 179.5), vec(10.0, -179.5), 0.5));
        assert!((lat - 10.0).abs() < 0.01 && lon.abs() > 179.99);
        // The ends are exact and every step has the same length.
        let (a, b) = (vec(35.68, 139.69), vec(-33.87, -58.4));
        assert!(angle(great_circle(a, b, 0.0), a) < 1e-12 && angle(great_circle(a, b, 1.0), b) < 1e-9);
        let step = angle(a, b) / 16.0;
        for i in 0..16 {
            let (p, q) = (great_circle(a, b, i as f64 / 16.0), great_circle(a, b, (i + 1) as f64 / 16.0));
            assert!((angle(p, q) - step).abs() < 1e-9);
        }
        // Antipodal ends still give a half circle of unit vectors.
        let (a, b) = (vec(20.0, 30.0), vec(-20.0, -150.0));
        let mid = great_circle(a, b, 0.5);
        assert!((dot(mid, mid) - 1.0).abs() < 1e-12 && (angle(a, mid) - FRAC_PI_2).abs() < 1e-9);
        // Coincident ends stay put.
        assert!(angle(great_circle(a, a, 0.7), a) < 1e-9);
    }

    #[test]
    fn easing_and_camera_path() {
        assert_eq!(ease_in_out(0.0), 0.0);
        assert_eq!(ease_in_out(1.0), 1.0);
        assert!((ease_in_out(0.5) - 0.5).abs() < 1e-6);
        assert!(ease_in_out(0.2) < 0.2 && ease_out(0.2) > 0.2);
        let mut last = 0.0;
        for i in 1..=100 {
            let v = ease_in_out(i as f64 / 100.0);
            assert!(v >= last);
            last = v;
        }
        // Longitude takes the short way across the antimeridian.
        let mid = lerp_camera((0.0, 170.0, 1.0), (20.0, -170.0, 4.0), 0.5);
        assert!((mid.0 - 10.0).abs() < 1e-9 && mid.1.abs() > 179.999 && (mid.2 - 2.0).abs() < 1e-9);
        assert_eq!(lerp_camera((0.0, 170.0, 1.0), (20.0, -170.0, 4.0), 1.0), (20.0, -170.0, 4.0));
    }
}

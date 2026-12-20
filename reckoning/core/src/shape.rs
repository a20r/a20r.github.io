//! Areas, centroids and clipping of country polygons, in the cylindrical equal-area plane (lon, sin lat).

use crate::geo::EARTH_RADIUS_KM;
use reckoning_world::geodata::{Poly, World};

/// A point as [lon, lat] in degrees, the order the rings are stored in.
pub type Pt = [f64; 2];

/// Area in km² and the first moments of a shape; sums of these describe a union of disjoint pieces.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Moments {
    pub area_km2: f64,
    sx: f64,
    sy: f64,
}

impl Moments {
    /// Area-weighted centroid as (lat, lon), or None for an empty shape.
    pub fn centroid(&self) -> Option<(f64, f64)> {
        if self.area_km2 <= 0.0 {
            return None;
        }
        let k = EARTH_RADIUS_KM * EARTH_RADIUS_KM / self.area_km2;
        Some(((self.sy * k).clamp(-1.0, 1.0).asin().to_degrees(), (self.sx * k).to_degrees()))
    }

    /// Radius of the circle with the same area.
    pub fn radius_km(&self) -> f64 {
        (self.area_km2.max(0.0) / core::f64::consts::PI).sqrt()
    }

    /// Adds a disjoint piece.
    pub fn plus(mut self, other: Moments) -> Moments {
        self.add(other, 1.0);
        self
    }

    fn add(&mut self, other: Moments, sign: f64) {
        self.area_km2 += sign * other.area_km2;
        self.sx += sign * other.sx;
        self.sy += sign * other.sy;
    }
}

/// Moments of one ring, counted positive whichever way the ring winds.
fn ring_moments(ring: &[Pt]) -> Moments {
    let plane = |p: &Pt| (p[0].to_radians(), p[1].to_radians().sin());
    let (mut a, mut sx, mut sy) = (0.0, 0.0, 0.0);
    for (i, p) in ring.iter().enumerate() {
        let ((x0, y0), (x1, y1)) = (plane(p), plane(&ring[(i + 1) % ring.len()]));
        let cross = x0 * y1 - x1 * y0;
        a += cross;
        sx += (x0 + x1) * cross;
        sy += (y0 + y1) * cross;
    }
    let sign = if a < 0.0 { -1.0 } else { 1.0 };
    Moments { area_km2: sign * a / 2.0 * EARTH_RADIUS_KM * EARTH_RADIUS_KM, sx: sign * sx / 6.0, sy: sign * sy / 6.0 }
}

/// Moments of a polygon given as its outer ring followed by holes.
pub fn moments(rings: &[Vec<Pt>]) -> Moments {
    let mut total = Moments::default();
    for (i, ring) in rings.iter().enumerate() {
        total.add(ring_moments(ring), if i == 0 { 1.0 } else { -1.0 });
    }
    total
}

/// The rings of a stored polygon in degrees.
pub fn rings_of(world: &World, poly: &Poly) -> Vec<Vec<Pt>> {
    poly.rings.iter().map(|r| r.pts.iter().map(|p| [world.deg(p[0]), world.deg(p[1])]).collect()).collect()
}

/// Clips a ring to the box [min lon, min lat, max lon, max lat]. The result has the same area inside the box.
pub fn clip_ring(ring: &[Pt], window: [f64; 4]) -> Vec<Pt> {
    let mut pts = ring.to_vec();
    // Each pass keeps one half plane: (axis, bound, keep the side at or above the bound).
    for (axis, bound, above) in
        [(0, window[0], true), (0, window[2], false), (1, window[1], true), (1, window[3], false)]
    {
        let inside = |p: &Pt| if above { p[axis] >= bound } else { p[axis] <= bound };
        let mut out = Vec::with_capacity(pts.len() + 4);
        for (i, cur) in pts.iter().enumerate() {
            let next = &pts[(i + 1) % pts.len()];
            if inside(cur) {
                out.push(*cur);
            }
            if inside(cur) != inside(next) {
                let t = (bound - cur[axis]) / (next[axis] - cur[axis]);
                let mut cut = [cur[0] + t * (next[0] - cur[0]), cur[1] + t * (next[1] - cur[1])];
                cut[axis] = bound;
                out.push(cut);
            }
        }
        pts = out;
        if pts.len() < 3 {
            return Vec::new();
        }
    }
    pts
}

/// Moments of a polygon after clipping every ring to a box.
pub fn clipped_moments(rings: &[Vec<Pt>], window: [f64; 4]) -> Moments {
    let clipped: Vec<Vec<Pt>> = rings.iter().map(|r| clip_ring(r, window)).collect();
    if clipped.first().is_none_or(|outer| outer.is_empty()) {
        return Moments::default();
    }
    let kept: Vec<Vec<Pt>> = clipped.into_iter().filter(|r| !r.is_empty()).collect();
    moments(&kept)
}

/// Bounding box [min lon, min lat, max lon, max lat] of a set of rings.
pub fn bounds<'a>(rings: impl Iterator<Item = &'a Vec<Pt>>) -> Option<[f64; 4]> {
    let mut b: Option<[f64; 4]> = None;
    for p in rings.flatten() {
        let cur = b.get_or_insert([p[0], p[1], p[0], p[1]]);
        *cur = [cur[0].min(p[0]), cur[1].min(p[1]), cur[2].max(p[0]), cur[3].max(p[1])];
    }
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(lon: f64, lat: f64, size: f64) -> Vec<Pt> {
        vec![[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size]]
    }

    #[test]
    fn a_one_degree_cell_on_the_equator() {
        let m = moments(&[square(10.0, -0.5, 1.0)]);
        assert!((m.area_km2 - 111.195 * 111.195).abs() < 2.0, "{}", m.area_km2);
        let (lat, lon) = m.centroid().unwrap();
        assert!(lat.abs() < 1e-9 && (lon - 10.5).abs() < 1e-9);
    }

    #[test]
    fn winding_does_not_matter_and_holes_subtract() {
        let outer = square(0.0, 40.0, 4.0);
        let mut reversed = outer.clone();
        reversed.reverse();
        assert!((moments(std::slice::from_ref(&outer)).area_km2 - moments(&[reversed]).area_km2).abs() < 1e-6);
        let hole = square(1.0, 41.0, 2.0);
        let with_hole = moments(&[outer.clone(), hole.clone()]);
        let want = moments(&[outer]).area_km2 - moments(&[hole]).area_km2;
        assert!((with_hole.area_km2 - want).abs() < 1e-6);
    }

    #[test]
    fn the_whole_sphere_has_the_area_of_the_earth() {
        let all = vec![[-180.0, -90.0], [180.0, -90.0], [180.0, 90.0], [-180.0, 90.0]];
        let want = 4.0 * core::f64::consts::PI * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
        assert!((moments(&[all]).area_km2 / want - 1.0).abs() < 1e-12);
    }

    #[test]
    fn clipping_keeps_the_part_inside_the_box() {
        let ring = square(0.0, 0.0, 4.0);
        let top = clipped_moments(std::slice::from_ref(&ring), [-10.0, 3.0, 10.0, 10.0]);
        let (lat, lon) = top.centroid().unwrap();
        assert!((lat - 3.5).abs() < 0.01 && (lon - 2.0).abs() < 1e-9, "{lat} {lon}");
        assert!(clipped_moments(std::slice::from_ref(&ring), [5.0, 0.0, 9.0, 4.0]).centroid().is_none());
        let corner = clipped_moments(&[ring], [2.0, 2.0, 9.0, 9.0]);
        let (lat, lon) = corner.centroid().unwrap();
        assert!((lat - 3.0).abs() < 0.01 && (lon - 3.0).abs() < 1e-9, "{lat} {lon}");
    }
}

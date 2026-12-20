//! Distance, bearing and lookups over the world data.

use reckoning_world::geodata::{Poly, World, NO_COUNTRY};

/// The PRD fixes this value for scoring.
pub const EARTH_RADIUS_KM: f64 = 6371.0;

/// Haversine distance. Arguments are latitude first, in degrees.
pub fn distance_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let (dp, dl) = (p2 - p1, (lon2 - lon1).to_radians());
    let a = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_KM * a.sqrt().min(1.0).asin()
}

/// Initial great-circle bearing from the first point to the second as a compass octant: 0 N, 1 NE, up to 7 NW.
pub fn bearing_octant(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> u8 {
    let (p1, p2, dl) = (lat1.to_radians(), lat2.to_radians(), (lon2 - lon1).to_radians());
    let y = dl.sin() * p2.cos();
    let x = p1.cos() * p2.sin() - p1.sin() * p2.cos() * dl.cos();
    let deg = y.atan2(x).to_degrees().rem_euclid(360.0);
    ((deg / 45.0).round() as u8) % 8
}

/// Longitude brought into [-180, 180).
pub fn wrap_lon(lon: f64) -> f64 {
    // A value already in range is returned untouched, so a position survives a round trip bit for bit.
    if (-180.0..180.0).contains(&lon) {
        lon
    } else {
        (lon + 180.0).rem_euclid(360.0) - 180.0
    }
}

/// Point reached from a start after `km` along an initial bearing in degrees. Returns (lat, lon).
pub fn destination(lat: f64, lon: f64, bearing_deg: f64, km: f64) -> (f64, f64) {
    let (p1, b, d) = (lat.to_radians(), bearing_deg.to_radians(), km / EARTH_RADIUS_KM);
    let p2 = (p1.sin() * d.cos() + p1.cos() * d.sin() * b.cos()).clamp(-1.0, 1.0).asin();
    let dl = (b.sin() * d.sin() * p1.cos()).atan2(d.cos() - p1.sin() * p2.sin());
    (p2.to_degrees(), wrap_lon(lon + dl.to_degrees()))
}

/// Great-circle midpoint as (lat, lon), or None when the points are antipodal and every midpoint is as good.
pub fn midpoint(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> Option<(f64, f64)> {
    let unit = |lat: f64, lon: f64| {
        let (p, l) = (lat.to_radians(), lon.to_radians());
        [p.cos() * l.cos(), p.cos() * l.sin(), p.sin()]
    };
    let (a, b) = (unit(lat1, lon1), unit(lat2, lon2));
    let m = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    let len = (m[0] * m[0] + m[1] * m[1] + m[2] * m[2]).sqrt();
    if len < 1e-9 {
        return None;
    }
    Some(((m[2] / len).clamp(-1.0, 1.0).asin().to_degrees(), m[1].atan2(m[0]).to_degrees()))
}

/// Even-odd test in the lon/lat plane, which is the space the rings are defined in.
fn poly_contains(p: &Poly, x: i32, y: i32) -> bool {
    if x < p.bbox[0] || y < p.bbox[1] || x > p.bbox[2] || y > p.bbox[3] {
        return false;
    }
    let mut inside = false;
    for ring in &p.rings {
        let mut a = ring.pts[ring.pts.len() - 1];
        for &b in &ring.pts {
            if (a[1] > y) != (b[1] > y) {
                let t = (y - a[1]) as f64 / (b[1] - a[1]) as f64;
                if (x as f64) < a[0] as f64 + t * (b[0] - a[0]) as f64 {
                    inside = !inside;
                }
            }
            a = b;
        }
    }
    inside
}

fn quantize(world: &World, lat: f64, lon: f64) -> (i32, i32) {
    ((lon * world.quant as f64).round() as i32, (lat * world.quant as f64).round() as i32)
}

/// Country index at a point in quantized units, ignoring lakes. Integer input keeps target generation exact.
pub fn country_at_q(world: &World, x: i32, y: i32) -> Option<u16> {
    world.polys.iter().find(|p| p.owner != NO_COUNTRY && !p.rings.is_empty() && poly_contains(p, x, y)).map(|p| p.owner)
}

pub fn in_lake_q(world: &World, x: i32, y: i32) -> bool {
    world.polys.iter().any(|p| p.owner == NO_COUNTRY && !p.rings.is_empty() && poly_contains(p, x, y))
}

/// Country index at a point, ignoring lakes.
pub fn country_at(world: &World, lat: f64, lon: f64) -> Option<u16> {
    let (x, y) = quantize(world, lat, lon);
    country_at_q(world, x, y)
}

pub fn in_lake(world: &World, lat: f64, lon: f64) -> bool {
    let (x, y) = quantize(world, lat, lon);
    in_lake_q(world, x, y)
}

/// Index of the nearest place and its distance in km.
pub fn nearest_place(world: &World, lat: f64, lon: f64) -> Option<(usize, f64)> {
    let dist = |i: usize| {
        let p = &world.places[i];
        distance_km(lat, lon, world.deg(p.pos[1]), world.deg(p.pos[0]))
    };
    (0..world.places.len()).map(|i| (i, dist(i))).min_by(|a, b| a.1.total_cmp(&b.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prd_distance_pairs() {
        let pairs = [
            ((0.0, 0.0), (0.0, 90.0), 10_007.54),
            ((0.0, 0.0), (0.0, 180.0), 20_015.09),
            ((51.51, -0.13), (48.86, 2.35), 343.47),
            ((10.0, 179.5), (10.0, -179.5), 109.51),
        ];
        for ((a, b), (c, d), want) in pairs {
            let km = distance_km(a, b, c, d);
            assert!((km - want).abs() < 0.01, "{km} vs {want}");
            assert!((distance_km(c, d, a, b) - km).abs() < 1e-9);
        }
        assert_eq!(distance_km(12.5, -70.0, 12.5, -70.0), 0.0);
    }

    #[test]
    fn london_to_new_york() {
        let d = distance_km(51.5072, -0.1276, 40.7128, -74.006);
        assert!((d - 5570.0).abs() < 15.0, "{d}");
    }

    #[test]
    fn octants() {
        let from = (10.0, 20.0);
        let around = [(11.0, 20.0), (11.0, 21.0), (10.0, 21.0), (9.0, 21.0), (9.0, 20.0), (9.0, 19.0), (10.0, 19.0)];
        for (want, to) in around.into_iter().chain([(11.0, 19.0)]).enumerate() {
            assert_eq!(bearing_octant(from.0, from.1, to.0, to.1), want as u8, "{to:?}");
        }
        assert_eq!(bearing_octant(0.0, 179.5, 0.0, -179.5), 2);
        assert_eq!(bearing_octant(0.0, -179.5, 0.0, 179.5), 6);
        // Just short of due north still rounds to north.
        assert_eq!(bearing_octant(0.0, 0.0, 10.0, -0.1), 0);
    }

    #[test]
    fn destination_and_midpoint() {
        let (lat, lon) = destination(0.0, 179.0, 90.0, 222.39);
        assert!(lat.abs() < 1e-6 && (lon + 179.0).abs() < 0.01, "{lat} {lon}");
        let (lat, lon) = destination(10.0, 20.0, 0.0, 1111.95);
        assert!((lat - 20.0).abs() < 0.01 && (lon - 20.0).abs() < 1e-6, "{lat} {lon}");
        let (lat, lon) = midpoint(0.0, 170.0, 0.0, -170.0).unwrap();
        assert!(lat.abs() < 1e-9 && (lon.abs() - 180.0).abs() < 1e-9, "{lat} {lon}");
        assert!(midpoint(10.0, 20.0, -10.0, -160.0).is_none());
        assert_eq!(wrap_lon(180.0), -180.0);
        assert_eq!(wrap_lon(-180.0), -180.0);
        assert_eq!(wrap_lon(190.0), -170.0);
    }
}

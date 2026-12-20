//! Trigonometry from basic arithmetic only, so target generation gives the same bits on every platform.

use crate::geo::EARTH_RADIUS_KM;

const RAD_PER_DEG: f64 = core::f64::consts::PI / 180.0;

/// Sine by its Taylor series for angles within a quarter turn. Platform sines can differ in the last bit.
pub fn sin_rad(x: f64) -> f64 {
    let x2 = x * x;
    let mut acc = 1.0;
    for n in (1..=12).rev() {
        acc = 1.0 - x2 / ((2 * n) * (2 * n + 1)) as f64 * acc;
    }
    x * acc
}

/// Valid for angles from -90 to 90 degrees.
pub fn sin_deg(deg: f64) -> f64 {
    sin_rad(deg * RAD_PER_DEG)
}

/// Valid for angles from -180 to 180 degrees; the half angle keeps the series inside a quarter turn.
pub fn cos_deg(deg: f64) -> f64 {
    let s = sin_deg(deg / 2.0);
    1.0 - 2.0 * s * s
}

/// Cosine of the central angle between two points given in degrees, latitude first.
pub fn cos_angle(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let mut dl = (lon2 - lon1).abs();
    if dl > 180.0 {
        dl = 360.0 - dl;
    }
    sin_deg(lat1) * sin_deg(lat2) + cos_deg(lat1) * cos_deg(lat2) * cos_deg(dl)
}

/// True when the two points are at least `km` apart along the surface.
pub fn at_least_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64, km: f64) -> bool {
    if km <= 0.0 {
        return true;
    }
    let s = sin_rad(km / EARTH_RADIUS_KM / 2.0);
    cos_angle(lat1, lon1, lat2, lon2) <= 1.0 - 2.0 * s * s
}

/// Latitude in hundredths of a degree for z = sin(latitude) in [-1, 1], rounded to the nearest hundredth.
pub fn lat_hundredths(z: f64) -> i32 {
    // The upper edge of the band for k hundredths is sin(k + 0.5 hundredths); the search needs no arcsine.
    let (mut lo, mut hi) = (-9000i32, 9000i32);
    while lo < hi {
        let mid = (lo + hi).div_euclid(2);
        if z < sin_deg((2 * mid + 1) as f64 / 200.0) {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    lo
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn series_agrees_with_the_platform_functions() {
        for i in -9000..=9000 {
            let deg = i as f64 / 100.0;
            assert!((sin_deg(deg) - deg.to_radians().sin()).abs() < 1e-14, "sin {deg}");
            assert!((cos_deg(2.0 * deg) - (2.0 * deg).to_radians().cos()).abs() < 1e-14, "cos {deg}");
        }
    }

    #[test]
    fn latitude_bands_round_to_the_nearest_hundredth() {
        assert_eq!(lat_hundredths(-1.0), -9000);
        assert_eq!(lat_hundredths(0.0), 0);
        assert_eq!(lat_hundredths(0.5), 3000);
        assert_eq!(lat_hundredths(0.999_999_999_999), 9000);
        for i in -8999..9000 {
            let lat = i as f64 / 100.0;
            assert_eq!(lat_hundredths((lat + 0.004).to_radians().sin()), i, "{lat}");
            assert_eq!(lat_hundredths((lat - 0.004).to_radians().sin()), i, "{lat}");
        }
    }

    #[test]
    fn separation_matches_haversine() {
        use crate::geo::distance_km;
        let pts = [(0.0, 0.0), (10.0, 179.5), (10.0, -179.5), (-45.25, 20.0), (89.0, 100.0), (-33.5, -70.6)];
        for &(a, b) in &pts {
            for &(c, d) in &pts {
                let km = distance_km(a, b, c, d);
                assert!(at_least_km(a, b, c, d, km - 0.01), "{a} {b} {c} {d}");
                assert!(!at_least_km(a, b, c, d, km + 0.01), "{a} {b} {c} {d}");
            }
        }
    }
}

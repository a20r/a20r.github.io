//! The one coordinate convention for the unit sphere. Every crate converts through here.

/// +Y is the north pole, lon 0 faces +Z, east is +X. Angles are degrees.
pub fn to_xyz(lat_deg: f64, lon_deg: f64) -> [f32; 3] {
    let (lon, lat) = (lon_deg.to_radians(), lat_deg.to_radians());
    [(lat.cos() * lon.sin()) as f32, lat.sin() as f32, (lat.cos() * lon.cos()) as f32]
}

/// Returns (lat, lon) in degrees.
pub fn from_xyz(p: [f32; 3]) -> (f64, f64) {
    let (x, y, z) = (p[0] as f64, p[1] as f64, p[2] as f64);
    (y.atan2((x * x + z * z).sqrt()).to_degrees(), x.atan2(z).to_degrees())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn axes() {
        assert!((to_xyz(90.0, 0.0)[1] - 1.0).abs() < 1e-6);
        assert!((to_xyz(0.0, 0.0)[2] - 1.0).abs() < 1e-6);
        assert!((to_xyz(0.0, 90.0)[0] - 1.0).abs() < 1e-6);
        let (lat, lon) = from_xyz(to_xyz(40.25, -73.5));
        assert!((lon + 73.5).abs() < 1e-4 && (lat - 40.25).abs() < 1e-4);
    }
}

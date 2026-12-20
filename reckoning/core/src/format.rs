//! Coordinate display and the daily seed.

/// Display form of a coordinate pair: two decimals, latitude first, for example "47.92° N, 106.92° E".
pub fn format_coords(lat: f64, lon: f64) -> String {
    // Rounding happens before the hemisphere is chosen, so -0.004 reads as 0.00 N and never as 0.00 S.
    let lat_c = hundredths(lat).clamp(-9000, 9000);
    let mut lon_c = hundredths(lon);
    if !(-18000..=18000).contains(&lon_c) {
        lon_c = (lon_c + 18000).rem_euclid(36000) - 18000;
    }
    let (ns, ew) = (if lat_c < 0 { 'S' } else { 'N' }, if lon_c < 0 { 'W' } else { 'E' });
    let (a, o) = (lat_c.abs(), lon_c.abs());
    format!("{}.{:02}° {ns}, {}.{:02}° {ew}", a / 100, a % 100, o / 100, o % 100)
}

fn hundredths(deg: f64) -> i64 {
    if deg.is_finite() {
        (deg * 100.0).round().clamp(-1e12, 1e12) as i64
    } else {
        0
    }
}

/// Seed of the daily challenge for a UTC date, the integer YYYYMMDD.
pub fn daily_seed(year: u32, month: u32, day: u32) -> u32 {
    year.wrapping_mul(10000).wrapping_add(month.wrapping_mul(100)).wrapping_add(day)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinary_values() {
        assert_eq!(format_coords(47.92, 106.92), "47.92° N, 106.92° E");
        assert_eq!(format_coords(-33.87, -58.4), "33.87° S, 58.40° W");
        assert_eq!(format_coords(35.6895, 139.6917), "35.69° N, 139.69° E");
        assert_eq!(format_coords(-0.5, 0.05), "0.50° S, 0.05° E");
        assert_eq!(format_coords(7.07, -7.007), "7.07° N, 7.01° W");
    }

    #[test]
    fn zero_is_north_and_east() {
        assert_eq!(format_coords(0.0, 0.0), "0.00° N, 0.00° E");
        assert_eq!(format_coords(-0.0, -0.0), "0.00° N, 0.00° E");
        assert_eq!(format_coords(-0.004, -0.004), "0.00° N, 0.00° E");
        assert_eq!(format_coords(0.004, 0.004), "0.00° N, 0.00° E");
        assert_eq!(format_coords(-0.006, -0.006), "0.01° S, 0.01° W");
    }

    #[test]
    fn the_antimeridian_and_the_poles() {
        assert_eq!(format_coords(0.0, 180.0), "0.00° N, 180.00° E");
        assert_eq!(format_coords(0.0, -180.0), "0.00° N, 180.00° W");
        assert_eq!(format_coords(0.0, 179.996), "0.00° N, 180.00° E");
        assert_eq!(format_coords(0.0, -179.99), "0.00° N, 179.99° W");
        assert_eq!(format_coords(90.0, 0.0), "90.00° N, 0.00° E");
        assert_eq!(format_coords(-90.0, 0.0), "90.00° S, 0.00° E");
    }

    #[test]
    fn out_of_range_input_is_normalised() {
        assert_eq!(format_coords(0.0, 190.0), "0.00° N, 170.00° W");
        assert_eq!(format_coords(0.0, -190.0), "0.00° N, 170.00° E");
        assert_eq!(format_coords(0.0, 540.0), "0.00° N, 180.00° W");
        assert_eq!(format_coords(95.0, 0.0), "90.00° N, 0.00° E");
        assert_eq!(format_coords(f64::NAN, f64::INFINITY), "0.00° N, 0.00° E");
    }

    #[test]
    fn daily_seed_is_the_date_as_digits() {
        assert_eq!(daily_seed(2026, 12, 20), 20261220);
        assert_eq!(daily_seed(2027, 1, 1), 20270101);
    }
}

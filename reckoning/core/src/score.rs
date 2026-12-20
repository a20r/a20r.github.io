//! Points, verdict selection and ranks, per PRD sections 5 and 6. Ids index the PRD tables; copy lives in JS.

use crate::geo::distance_km;

pub const MIN_RADIUS_KM: f64 = 5.0;
pub const MAX_RADIUS_KM: f64 = 5000.0;
/// The precision line is shown when breadth cost at least this many points.
pub const PRECISION_COST: u32 = 50;

pub const VERDICT_BAND: u8 = 0;
pub const VERDICT_AREA: u8 = 1;
pub const VERDICT_HINT: u8 = 2;

/// A radius that is not a number counts as the broadest answer.
pub fn clamp_radius(radius_km: f64) -> f64 {
    if radius_km.is_finite() {
        radius_km.clamp(MIN_RADIUS_KM, MAX_RADIUS_KM)
    } else {
        MAX_RADIUS_KM
    }
}

/// Points for a centre distance and an answer radius. The radius is clamped here.
pub fn points(km: f64, radius_km: f64) -> u32 {
    let half = clamp_radius(radius_km) / 2.0;
    let km = if km.is_finite() { km.max(0.0) } else { f64::MAX.sqrt() };
    let d_eff = (km * km + half * half).sqrt();
    (5000.0 * (-(d_eff - 25.0).max(0.0) / 2000.0).exp()).round() as u32
}

/// Points lost to breadth: what the same centre would have scored as a pinpoint answer, minus the score.
pub fn cost(km: f64, radius_km: f64) -> u32 {
    points(km, MIN_RADIUS_KM).saturating_sub(points(km, radius_km))
}

/// Row of the PRD distance band table, 0 to 8.
pub fn band(km: f64) -> u8 {
    const UPPER: [f64; 8] = [25.0, 100.0, 300.0, 750.0, 1500.0, 3000.0, 6000.0, 12000.0];
    UPPER.iter().position(|&edge| km <= edge).unwrap_or(UPPER.len()) as u8
}

/// Row of the PRD area verdict table when the target lies inside a described area wider than 100 km.
pub fn area_row(km: f64, radius_km: f64) -> Option<u8> {
    if km > radius_km || radius_km <= 100.0 {
        return None;
    }
    Some(if radius_km <= 500.0 {
        0
    } else if radius_km <= 1500.0 {
        1
    } else {
        2
    })
}

/// Row of the PRD mirrored target table when the guess sits near a misread of the target.
pub fn hint_row(target: (f64, f64), guess: (f64, f64), radius_km: f64) -> Option<u8> {
    let (lat, lon) = target;
    if distance_km(lat, lon, guess.0, guess.1) <= 1500.0 || radius_km > 1000.0 {
        return None;
    }
    // The swap only makes sense when the longitude is a possible latitude.
    let mirrors = [(-lat, lon, true), (lat, -lon, true), (-lat, -lon, true), (lon, lat, lon.abs() <= 90.0)];
    let near = |m: &(f64, f64, bool)| m.2 && distance_km(m.0, m.1, guess.0, guess.1) <= 750.0;
    mirrors.iter().position(near).map(|row| row as u8)
}

/// The verdict as (kind, row): the first rule that applies of error hint, area verdict, distance band.
pub fn verdict(target: (f64, f64), guess: (f64, f64), radius_km: f64) -> (u8, u8) {
    let r = clamp_radius(radius_km);
    let km = distance_km(target.0, target.1, guess.0, guess.1);
    if let Some(row) = hint_row(target, guess, r) {
        (VERDICT_HINT, row)
    } else if let Some(row) = area_row(km, r) {
        (VERDICT_AREA, row)
    } else {
        (VERDICT_BAND, band(km))
    }
}

/// Rank row for a game total, 0 (Master Navigator) to 5 (Castaway).
pub fn rank(total: u32) -> u8 {
    const LOWER: [u32; 5] = [23_000, 20_000, 16_500, 12_500, 7_500];
    LOWER.iter().position(|&edge| total >= edge).unwrap_or(LOWER.len()) as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prd_points_table() {
        let table: [(f64, f64, u32); 26] = [
            (0.0, 5.0, 5000),
            (0.0, 30.0, 5000),
            (0.0, 50.0, 5000),
            (20.0, 30.0, 5000),
            (25.0, 5.0, 5000),
            (30.0, 30.0, 4979),
            (100.0, 5.0, 4816),
            (100.0, 150.0, 4756),
            (0.0, 150.0, 4877),
            (350.0, 640.0, 3994),
            (0.0, 640.0, 4314),
            (300.0, 700.0, 4021),
            (1000.0, 5.0, 3071),
            (1000.0, 1000.0, 2895),
            (800.0, 1700.0, 2824),
            (0.0, 1700.0, 3310),
            (1500.0, 3100.0, 1722),
            (2000.0, 3800.0, 1275),
            (0.0, 3800.0, 1958),
            (3000.0, 5.0, 1130),
            (3000.0, 5000.0, 718),
            (0.0, 5000.0, 1451),
            (0.0, 9000.0, 1451),
            (5000.0, 2.0, 416),
            (12000.0, 30.0, 13),
            (20015.0, 5000.0, 0),
        ];
        for (km, r, want) in table {
            assert_eq!(points(km, r), want, "points({km}, {r})");
        }
    }

    #[test]
    fn prd_cost_examples() {
        assert_eq!(cost(100.0, 150.0), 60);
        assert_eq!(cost(350.0, 640.0), 256);
        assert_eq!(cost(800.0, 1700.0), 570);
        assert_eq!(cost(100.0, 5.0), 0);
        assert_eq!(cost(100.0, 1.0), 0);
    }

    #[test]
    fn odd_inputs_do_not_panic() {
        assert_eq!(points(0.0, f64::NAN), 1451);
        assert_eq!(points(0.0, f64::INFINITY), 1451);
        assert_eq!(points(0.0, -40.0), 5000);
        assert_eq!(points(-5.0, 5.0), 5000);
        assert_eq!(points(f64::NAN, 5.0), 0);
        assert_eq!(points(f64::INFINITY, 5.0), 0);
    }

    #[test]
    fn band_edges() {
        let edges = [25.0, 100.0, 300.0, 750.0, 1500.0, 3000.0, 6000.0, 12000.0];
        assert_eq!(band(0.0), 0);
        for (row, edge) in edges.into_iter().enumerate() {
            assert_eq!(band(edge), row as u8, "at {edge}");
            assert_eq!(band(edge + 0.001), row as u8 + 1, "just past {edge}");
        }
        assert_eq!(band(20015.1), 8);
    }

    #[test]
    fn area_verdict_edges() {
        assert_eq!(area_row(50.0, 100.0), None);
        assert_eq!(area_row(50.0, 100.5), Some(0));
        assert_eq!(area_row(100.5, 100.5), Some(0));
        assert_eq!(area_row(100.6, 100.5), None);
        assert_eq!(area_row(0.0, 500.0), Some(0));
        assert_eq!(area_row(0.0, 500.5), Some(1));
        assert_eq!(area_row(1500.0, 1500.0), Some(1));
        assert_eq!(area_row(1500.0, 1500.5), Some(2));
        assert_eq!(area_row(5000.0, 5000.0), Some(2));
        assert_eq!(area_row(5000.1, 5000.0), None);
    }

    #[test]
    fn hints_and_their_order() {
        let t = (40.0, 60.0);
        assert_eq!(hint_row(t, (-40.0, 60.0), 30.0), Some(0));
        assert_eq!(hint_row(t, (40.0, -60.0), 30.0), Some(1));
        assert_eq!(hint_row(t, (-40.0, -60.0), 30.0), Some(2));
        assert_eq!(hint_row(t, (60.0, 40.0), 30.0), Some(3));
        assert_eq!(hint_row(t, (40.0, 60.0), 30.0), None);
        assert_eq!(hint_row(t, (0.0, 0.0), 30.0), None);
        // On the equator both N/S mirrors coincide with the target or each other; the first row wins.
        assert_eq!(hint_row((0.0, 100.0), (0.0, -100.0), 30.0), Some(1));
        assert_eq!(hint_row((2.0, 100.0), (-2.0, -100.0), 30.0), Some(1));
        assert_eq!(hint_row((50.0, 2.0), (-50.0, -2.0), 30.0), Some(0));
        // A longitude past 90 cannot be read as a latitude.
        assert_eq!(hint_row((10.0, 120.0), (89.0, 10.0), 30.0), None);
        assert_eq!(hint_row((10.0, 90.0), (89.5, 10.0), 30.0), Some(3));
    }

    #[test]
    fn hint_limits() {
        let t = (40.0, 60.0);
        assert_eq!(hint_row(t, (-40.0, 60.0), 1000.0), Some(0));
        assert_eq!(hint_row(t, (-40.0, 60.0), 1000.5), None);
        assert_eq!(verdict(t, (-40.0, 60.0), 1500.0), (VERDICT_BAND, 7));
        // 750 km from the mirror is in, a little more is out.
        assert_eq!(hint_row(t, (-40.0 + 6.74, 60.0), 30.0), Some(0));
        assert_eq!(hint_row(t, (-40.0 + 6.76, 60.0), 30.0), None);
        // A mirror within 1,500 km of the target is an ordinary near miss.
        assert_eq!(hint_row((5.0, 60.0), (-5.0, 60.0), 30.0), None);
        assert_eq!(verdict((5.0, 60.0), (-5.0, 60.0), 30.0), (VERDICT_BAND, 4));
    }

    #[test]
    fn verdict_order() {
        assert_eq!(verdict((40.0, 60.0), (-40.0, 60.0), 30.0), (VERDICT_HINT, 0));
        assert_eq!(verdict((40.0, 60.0), (41.0, 60.0), 700.0), (VERDICT_AREA, 1));
        assert_eq!(verdict((40.0, 60.0), (41.0, 60.0), 100.0), (VERDICT_BAND, 2));
        assert_eq!(verdict((40.0, 60.0), (40.0, 60.0), 9000.0), (VERDICT_AREA, 2));
        assert_eq!(verdict((40.0, 60.0), (40.0, 60.0), f64::NAN), (VERDICT_AREA, 2));
        assert_eq!(verdict((40.0, 60.0), (40.1, 60.0), 5.0), (VERDICT_BAND, 0));
    }

    #[test]
    fn rank_thresholds() {
        let rows = [(25_000, 0), (23_000, 0), (22_999, 1), (20_000, 1), (19_999, 2), (16_500, 2), (16_499, 3)];
        for (total, row) in rows.into_iter().chain([(12_500, 3), (12_499, 4), (7_500, 4), (7_499, 5), (0, 5)]) {
            assert_eq!(rank(total), row, "rank({total})");
        }
    }
}

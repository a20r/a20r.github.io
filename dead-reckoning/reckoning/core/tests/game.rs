//! A whole game against the committed world data: scoring order, running totals and the place line.

mod common;

use reckoning_core::game::{Game, ScoreError};
use reckoning_core::geo::{country_at, destination, distance_km};
use reckoning_core::place::{self, describe};
use reckoning_core::score::{self, VERDICT_AREA, VERDICT_BAND, VERDICT_HINT};
use reckoning_core::targets::{Mode, Target, ROUNDS};
use reckoning_world::geodata::World;

fn target_at(w: &World, lat: f64, lon: f64) -> Target {
    let (lat_c, lon_c) = ((lat * 100.0).round() as i32, (lon * 100.0).round() as i32);
    Target { lat_c, lon_c, country: country_at(w, lat_c as f64 / 100.0, lon_c as f64 / 100.0), place: None }
}

#[test]
fn a_perfect_game() {
    let w = common::world();
    let mut game = Game::new(&w, 7, Mode::Landfall);
    assert_eq!((game.seed(), game.mode(), game.rounds_done(), game.total(), game.rank()), (7, Mode::Landfall, 0, 0, 5));
    assert_eq!(game.targets().len(), ROUNDS);
    for round in 0..ROUNDS as u32 {
        let t = game.targets()[round as usize];
        let r = game.score(&w, round, t.lat(), t.lon(), 5.0).unwrap().clone();
        assert_eq!((r.round, r.km, r.points, r.cost, r.precision), (round, 0.0, 5000, 0, false));
        assert_eq!((r.target_lat, r.target_lon, r.guess_lat, r.guess_lon), (t.lat(), t.lon(), t.lat(), t.lon()));
        assert_eq!((r.verdict_kind, r.verdict, r.total), (VERDICT_BAND, 0, 5000 * (round + 1)));
        assert_eq!(game.result(round), Some(&r));
    }
    assert_eq!((game.rounds_done(), game.total(), game.rank()), (5, 25_000, 0));
    assert_eq!(game.score(&w, 5, 0.0, 0.0, 5.0).unwrap_err(), ScoreError::OutOfOrder);
}

#[test]
fn a_round_scores_once_and_in_order() {
    let w = common::world();
    let mut game = Game::new(&w, 11, Mode::OpenWater);
    assert_eq!(game.score(&w, 1, 0.0, 0.0, 30.0).unwrap_err(), ScoreError::OutOfOrder);
    assert_eq!(game.score(&w, 0, f64::NAN, 0.0, 30.0).unwrap_err(), ScoreError::BadGuess);
    assert_eq!(game.score(&w, 0, 0.0, f64::INFINITY, 30.0).unwrap_err(), ScoreError::BadGuess);
    assert_eq!((game.rounds_done(), game.result(0)), (0, None));
    let first = game.score(&w, 0, 10.0, 20.0, 30.0).unwrap().clone();
    assert_eq!(game.score(&w, 0, 10.0, 20.0, 30.0).unwrap_err(), ScoreError::OutOfOrder);
    assert_eq!((game.rounds_done(), game.total()), (1, first.points));
    let second = game.score(&w, 1, -10.0, 200.0, 30.0).unwrap().clone();
    assert_eq!(second.total, first.points + second.points);
    // Any longitude is accepted and reported in [-180, 180).
    assert_eq!(second.guess_lon, -160.0);
    assert_eq!(game.result(2), None);
}

#[test]
fn radius_verdicts_and_the_precision_line() {
    let w = common::world();
    let mut game = Game::new(&w, 1, Mode::Landfall);
    let t = game.targets().to_vec();
    assert!(t[1].lat().abs() > 20.0 && t[3].lat().abs() > 20.0, "{t:?}");

    let wide = game.score(&w, 0, t[0].lat(), t[0].lon(), 700.0).unwrap().clone();
    assert_eq!((wide.verdict_kind, wide.verdict, wide.radius_km), (VERDICT_AREA, 1, 700.0));
    assert_eq!((wide.points, wide.cost, wide.precision), (score::points(0.0, 700.0), 5000 - wide.points, true));

    let flipped = game.score(&w, 1, -t[1].lat(), t[1].lon(), 30.0).unwrap().clone();
    assert_eq!((flipped.verdict_kind, flipped.verdict), (VERDICT_HINT, 0));
    assert_eq!(flipped.km, distance_km(t[1].lat(), t[1].lon(), -t[1].lat(), t[1].lon()));

    let clamped = game.score(&w, 2, t[2].lat(), t[2].lon(), 9000.0).unwrap().clone();
    assert_eq!(
        (clamped.radius_km, clamped.points, clamped.verdict_kind, clamped.verdict),
        (5000.0, 1451, VERDICT_AREA, 2)
    );

    let broad_flip = game.score(&w, 3, -t[3].lat(), t[3].lon(), 1500.0).unwrap().clone();
    assert_eq!(broad_flip.verdict_kind, VERDICT_BAND);

    let tiny = game.score(&w, 4, t[4].lat() + 0.5, t[4].lon(), 0.0).unwrap().clone();
    assert_eq!(
        (tiny.radius_km, tiny.verdict_kind, tiny.verdict, tiny.cost, tiny.precision),
        (5.0, VERDICT_BAND, 1, 0, false)
    );
    assert_eq!(game.total(), [wide, flipped, clamped, broad_flip, tiny].iter().map(|r| r.points).sum::<u32>());
}

#[test]
fn the_precision_line_starts_at_a_cost_of_fifty() {
    let w = common::world();
    let costs: Vec<(f64, u32)> = (0..200).map(|i| 5.0 + i as f64 * 5.0).map(|r| (r, score::cost(100.0, r))).collect();
    let (below, above) = (costs.iter().rev().find(|c| c.1 < 50).unwrap(), costs.iter().find(|c| c.1 >= 50).unwrap());
    for (radius, shown) in [(below.0, false), (above.0, true)] {
        let mut game = Game::new(&w, 3, Mode::Landfall);
        let t = game.targets()[0];
        let (lat, lon) = destination(t.lat(), t.lon(), 90.0, 100.0);
        let r = game.score(&w, 0, lat, lon, radius).unwrap();
        assert_eq!(r.precision, shown, "radius {radius}: {r:?}");
    }
}

#[test]
fn place_lines() {
    let w = common::world();
    let at = describe(&w, &target_at(&w, 47.92, 106.92));
    assert_eq!((at.heading_kind, at.heading.as_str()), (place::HEADING_COUNTRY, "Mongolia"));
    assert_eq!(
        (at.detail_kind, at.city.as_str(), at.city_country.as_str()),
        (place::DETAIL_AT_CITY, "Ulaanbaatar", "Mongolia")
    );
    assert!(at.city_km < 10.0);

    let (lat, lon) = destination(47.92, 106.92, 45.0, 212.0);
    let from = describe(&w, &target_at(&w, lat, lon));
    assert_eq!((from.detail_kind, from.city.as_str(), from.bearing), (place::DETAIL_FROM_CITY, "Ulaanbaatar", 1));
    assert!((from.city_km - 212.0).abs() < 2.0, "{from:?}");

    let sea = describe(&w, &target_at(&w, 30.0, -40.0));
    assert_eq!(
        (sea.heading_kind, sea.heading.as_str(), sea.detail_kind),
        (place::HEADING_OPEN_WATER, "", place::DETAIL_FROM_CITY)
    );
    assert!(!sea.city.is_empty() && sea.city_km > 500.0);

    let ice = describe(&w, &target_at(&w, -85.0, 10.0));
    assert_eq!((ice.heading_kind, ice.heading.as_str()), (place::HEADING_COUNTRY, "Antarctica"));

    // Gibraltar is the one place without a country polygon; its line has no country part.
    let rock = w.places.iter().position(|p| p.name == "Gibraltar").unwrap();
    let p = &w.places[rock];
    let rock_target = Target { lat_c: p.pos[1] / 10, lon_c: p.pos[0] / 10, country: None, place: Some(rock as u32) };
    let line = describe(&w, &rock_target);
    assert_eq!(
        (line.heading_kind, line.heading.as_str(), line.city_country.as_str()),
        (place::HEADING_CITY, "Gibraltar", "")
    );

    let tokyo = w.places.iter().position(|p| p.name == "Tokyo").unwrap();
    let p = &w.places[tokyo];
    let port =
        Target { lat_c: p.pos[1] / 10, lon_c: p.pos[0] / 10, country: Some(p.country), place: Some(tokyo as u32) };
    let line = describe(&w, &port);
    assert_eq!(
        (line.heading.as_str(), line.detail_kind, line.city_country.as_str()),
        ("Tokyo", place::DETAIL_POPULATION, "Japan")
    );
    assert!(line.population > 30_000_000);
}

#[test]
fn bearings_run_from_the_city_to_the_target() {
    let w = common::world();
    for (octant, bearing) in [0.0, 45.0, 90.0, 135.0, 180.0, 225.0, 270.0, 315.0].into_iter().enumerate() {
        let (lat, lon) = destination(47.92, 106.92, bearing, 60.0);
        let line = describe(&w, &target_at(&w, lat, lon));
        assert_eq!((line.city.as_str(), line.bearing), ("Ulaanbaatar", octant as u8), "bearing {bearing}");
    }
}

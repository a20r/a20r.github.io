//! Target generation against the committed world data: PRD section 2 and acceptance criterion 19.

mod common;

use reckoning_core::geo::{country_at, distance_km, in_lake};
use reckoning_core::place::{self, describe};
use reckoning_core::targets::{generate, is_port, Mode, Target, ROUNDS};
use reckoning_world::geodata::World;

const SEEDS: u32 = 40;
const MODES: [Mode; 3] = [Mode::Landfall, Mode::Ports, Mode::OpenWater];

/// A seed, a mode and the five targets it must produce, in hundredths of a degree.
type Golden = (u32, Mode, [(i32, i32); 5]);

fn a3(world: &World, country: u16) -> &str {
    std::str::from_utf8(&world.countries[country as usize].a3).unwrap()
}

fn coords(targets: &[Target]) -> Vec<(i32, i32)> {
    targets.iter().map(|t| (t.lat_c, t.lon_c)).collect()
}

#[test]
fn a_game_is_determined_by_seed_and_mode() {
    let w = common::world();
    for mode in MODES {
        let mut games = Vec::new();
        for seed in 0..SEEDS {
            let targets = generate(&w, seed, mode);
            assert_eq!(targets.len(), ROUNDS);
            assert_eq!(targets, generate(&w, seed, mode), "seed {seed} {mode:?}");
            games.push(coords(&targets));
        }
        for a in 0..games.len() {
            for b in a + 1..games.len() {
                assert_ne!(games[a], games[b], "seeds {a} and {b} {mode:?}");
                // Ports of Call draws from 602 cities, so only whole games are expected to differ there.
                assert!(mode == Mode::Ports || games[a][0] != games[b][0], "seeds {a} and {b} {mode:?}");
            }
        }
    }
    assert_ne!(coords(&generate(&w, 7, Mode::Landfall)), coords(&generate(&w, 7, Mode::OpenWater)));
}

#[test]
fn golden_targets_pin_the_generator() {
    // The wasm build must reproduce these exactly; a change here changes every shared seed and daily.
    let w = common::world();
    let golden: [Golden; 6] = include!("golden_targets.in");
    for (seed, mode, want) in golden {
        assert_eq!(coords(&generate(&w, seed, mode)), want, "seed {seed} {mode:?}");
    }
}

#[test]
fn every_game_keeps_targets_apart_and_countries_distinct() {
    let w = common::world();
    for mode in MODES {
        for seed in 0..SEEDS {
            let targets = generate(&w, seed, mode);
            for (i, a) in targets.iter().enumerate() {
                assert!((-9000..=9000).contains(&a.lat_c) && (-18000..18000).contains(&a.lon_c), "{a:?}");
                for b in &targets[i + 1..] {
                    let km = distance_km(a.lat(), a.lon(), b.lat(), b.lon());
                    assert!(km >= 1000.0, "seed {seed} {mode:?}: {km} km between {a:?} and {b:?}");
                    assert!(a.country.is_none() || a.country != b.country, "seed {seed} {mode:?}: {a:?} {b:?}");
                }
            }
        }
    }
}

#[test]
fn landfall_is_on_land_with_a_country_and_never_in_antarctica() {
    let w = common::world();
    let mut seen = 0;
    for seed in 0..SEEDS {
        for t in generate(&w, seed, Mode::Landfall) {
            let country = t.country.expect("a landfall target has a country");
            assert_eq!(country_at(&w, t.lat(), t.lon()), Some(country));
            assert!(!["ATA", "KAS"].contains(&a3(&w, country)), "seed {seed}: {t:?}");
            assert!(!in_lake(&w, t.lat(), t.lon()), "seed {seed}: {t:?} is in a lake");
            let line = describe(&w, &t);
            assert_eq!(line.heading_kind, place::HEADING_COUNTRY);
            assert_eq!(line.heading, w.countries[country as usize].name);
            assert!(!line.city.is_empty());
            seen += 1;
        }
    }
    assert_eq!(seen, 200);
}

#[test]
fn landfall_follows_land_area() {
    // Russia is about 11 percent of the eligible land and Africa about 20 percent.
    let w = common::world();
    let targets: Vec<Target> = (1000..1400).flat_map(|seed| generate(&w, seed, Mode::Landfall)).collect();
    let share = |pred: &dyn Fn(u16) -> bool| {
        targets.iter().filter(|t| pred(t.country.unwrap())).count() as f64 / targets.len() as f64
    };
    let russia = share(&|c| a3(&w, c) == "RUS");
    let africa = share(&|c| w.countries[c as usize].continent == 0);
    let south = targets.iter().filter(|t| t.lat_c < 0).count() as f64 / targets.len() as f64;
    assert!((0.07..0.16).contains(&russia), "Russia {russia}");
    assert!((0.15..0.27).contains(&africa), "Africa {africa}");
    assert!((0.22..0.40).contains(&south), "southern hemisphere {south}");
}

#[test]
fn ports_of_call_are_listed_cities() {
    let w = common::world();
    let ports = w.places.iter().filter(|p| is_port(p)).count();
    assert_eq!(ports, 602);
    for seed in 0..SEEDS {
        for t in generate(&w, seed, Mode::Ports) {
            let p = &w.places[t.place.expect("a port target is a place") as usize];
            assert!(p.capital || p.pop_thousands >= 1000, "{}", p.name);
            let km = distance_km(t.lat(), t.lon(), w.deg(p.pos[1]), w.deg(p.pos[0]));
            assert!(km < 1.0, "{} is {km} km from its target", p.name);
            let line = describe(&w, &t);
            assert_eq!((line.heading_kind, line.detail_kind), (place::HEADING_CITY, place::DETAIL_POPULATION));
            assert_eq!((&line.heading, &line.city), (&p.name, &p.name));
            assert_eq!(line.population, p.pop_thousands * 1000);
            assert!(line.population > 0, "{} has no population", p.name);
        }
    }
}

#[test]
fn open_water_is_mostly_open_water() {
    let w = common::world();
    let targets: Vec<Target> = (0..SEEDS).flat_map(|seed| generate(&w, seed, Mode::OpenWater)).collect();
    let lines: Vec<_> = targets.iter().map(|t| describe(&w, t)).collect();
    let open = lines.iter().filter(|l| l.heading_kind == place::HEADING_OPEN_WATER).count();
    let share = open as f64 / lines.len() as f64;
    assert!((0.55..=0.85).contains(&share), "open water share {share}");
    for (t, line) in targets.iter().zip(&lines) {
        assert_eq!(line.heading_kind == place::HEADING_OPEN_WATER, t.country.is_none());
        assert_eq!(line.heading.is_empty(), t.country.is_none());
        assert!(line.detail_kind == place::DETAIL_FROM_CITY || line.city_km < place::AT_CITY_KM);
        assert!(line.bearing < 8);
    }
    // The whole sphere is in play: both polar caps turn up over a larger sample.
    let many: Vec<Target> = (0..400).flat_map(|seed| generate(&w, seed, Mode::OpenWater)).collect();
    assert!(many.iter().any(|t| t.lat_c > 7000) && many.iter().any(|t| t.lat_c < -7000));
    let antarctic = many.iter().filter(|t| t.country.is_some_and(|c| a3(&w, c) == "ATA")).count();
    assert!(antarctic > 0, "Antarctica can come up in Open Water");
}

#[test]
fn an_empty_world_still_yields_a_game() {
    let w = World { quant: 1000, ..Default::default() };
    for mode in MODES {
        assert_eq!(generate(&w, 1, mode).len(), ROUNDS);
    }
}

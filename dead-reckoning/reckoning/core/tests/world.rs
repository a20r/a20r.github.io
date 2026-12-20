//! Checks the committed data/world.bin against known geography.

use reckoning_core::geo::{country_at, in_lake, nearest_place};
use reckoning_world::geodata::{decode, World};

fn world() -> World {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../data/world.bin");
    decode(&std::fs::read(path).expect("run ./build.sh data first")).unwrap()
}

fn name(w: &World, lat: f64, lon: f64) -> &str {
    country_at(w, lat, lon).map(|i| w.countries[i as usize].name.as_str()).unwrap_or("")
}

#[test]
fn known_points() {
    let w = world();
    assert_eq!(name(&w, 48.85, 2.35), "France");
    assert_eq!(name(&w, 35.69, 139.69), "Japan");
    assert_eq!(name(&w, 66.5, -175.0), "Russia");
    assert_eq!(name(&w, -17.8, 178.0), "Fiji");
    assert_eq!(name(&w, -89.9, 0.0), "Antarctica");
    assert_eq!(name(&w, 30.0, -30.0), "");
    assert!(in_lake(&w, 47.7, -87.0), "Lake Superior");
    let (i, km) = nearest_place(&w, 48.85, 2.35).unwrap();
    assert_eq!(w.places[i].name, "Paris");
    assert!(km < 5.0);
}

#[test]
fn area_uniform_sampling_hits_land_about_29_percent_of_the_time() {
    let w = world();
    let mut seed = 0x2545F4914F6CDD1Du64;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as f64 / (1u64 << 53) as f64
    };
    let n = 20_000;
    let hits = (0..n)
        .filter(|_| {
            let (lon, lat) = (next() * 360.0 - 180.0, (next() * 2.0 - 1.0).asin().to_degrees());
            country_at(&w, lat, lon).is_some()
        })
        .count();
    let share = hits as f64 / n as f64;
    assert!((0.27..0.31).contains(&share), "land share {share}");
}

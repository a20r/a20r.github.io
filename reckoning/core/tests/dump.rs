//! Prints targets for comparison with the wasm build. Run with --ignored --nocapture.

mod common;

use reckoning_core::targets::{generate, Mode};

#[test]
#[ignore]
fn dump_targets() {
    let w = common::world();
    for (name, mode) in [("landfall", Mode::Landfall), ("ports", Mode::Ports), ("open", Mode::OpenWater)] {
        for seed in (0..60u32).chain([20261220, 20261221, u32::MAX]) {
            let t: Vec<String> = generate(&w, seed, mode).iter().map(|t| format!("{},{}", t.lat_c, t.lon_c)).collect();
            println!("T {name} {seed} {}", t.join(" "));
        }
    }
}

#[test]
#[ignore]
fn dump_readings() {
    let w = common::world();
    let lex = reckoning_core::reader::Lexicon::new(&w);
    let path = std::env::var("READINGS").expect("set READINGS to a file with one answer per line");
    for line in std::fs::read_to_string(path).unwrap().lines() {
        let r = lex.read(line);
        println!("R {line:?} => {:?} {:?} {:.2},{:.2} r{}", r.status, r.label, r.lat, r.lon, r.radius_km);
    }
}

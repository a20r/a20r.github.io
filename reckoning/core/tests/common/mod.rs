//! The committed world data, shared by the integration tests.

use reckoning_world::geodata::{decode, World};

pub fn world() -> World {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../data/world.bin");
    decode(&std::fs::read(path).expect("run ./build.sh data first")).unwrap()
}

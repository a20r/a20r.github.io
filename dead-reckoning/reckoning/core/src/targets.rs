//! Target generation. A game is fully determined by (seed, mode) on every platform.

use crate::det;
use crate::geo;
use crate::rng::Rng;
use reckoning_world::geodata::{Place, World, NO_COUNTRY};

pub const ROUNDS: usize = 5;
/// Country codes Landfall never lands in: Antarctica and the Siachen Glacier.
pub const LANDFALL_EXCLUDED: [&[u8; 3]; 2] = [b"ATA", b"KAS"];
pub const PORT_MIN_POP_THOUSANDS: u32 = 1000;
pub const MIN_SEPARATION_KM: f64 = 1000.0;
/// Generation keeps a margin so the haversine distance is never a rounding error under the limit.
const SEPARATION_MARGIN_KM: f64 = 1.0;
/// Far more draws than real data ever needs; it only bounds the loop on damaged or empty data.
const MAX_DRAWS: u32 = 200_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Landfall,
    Ports,
    OpenWater,
}

/// A target in hundredths of a degree, so the displayed coordinates are exactly the scored ones.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Target {
    pub lat_c: i32,
    pub lon_c: i32,
    /// Country polygon the point lies in, if any.
    pub country: Option<u16>,
    /// Index into the places table for a Ports of Call target.
    pub place: Option<u32>,
}

impl Target {
    pub fn lat(&self) -> f64 {
        self.lat_c as f64 / 100.0
    }

    pub fn lon(&self) -> f64 {
        self.lon_c as f64 / 100.0
    }
}

/// True for the places Ports of Call draws from: national capitals and cities of a million or more.
pub fn is_port(place: &Place) -> bool {
    place.capital || place.pop_thousands >= PORT_MIN_POP_THOUSANDS
}

fn country_of(world: &World, lat_c: i32, lon_c: i32) -> Option<u16> {
    let scale = world.quant / 100;
    geo::country_at_q(world, lon_c * scale, lat_c * scale)
}

/// Uniform point on the sphere, already snapped: longitude in [-180.00, 179.99], latitude by equal-area bands.
fn sphere_point(rng: &mut Rng) -> (i32, i32) {
    let lon_c = rng.below(36000) as i32 - 18000;
    let lat_c = det::lat_hundredths(2.0 * rng.unit() - 1.0);
    (lat_c, lon_c)
}

fn round_div(v: i32, by: i32) -> i32 {
    (v + by / 2).div_euclid(by)
}

fn draw(world: &World, mode: Mode, ports: &[u32], excluded: &[bool], rng: &mut Rng) -> Option<Target> {
    match mode {
        Mode::Ports if !ports.is_empty() => {
            let index = ports[rng.below(ports.len() as u64) as usize];
            let place = &world.places[index as usize];
            let per = (world.quant / 100).max(1);
            let (lat_c, lon_c) = (round_div(place.pos[1], per), round_div(place.pos[0], per));
            let country = Some(place.country).filter(|&c| c != NO_COUNTRY);
            Some(Target { lat_c, lon_c, country, place: Some(index) })
        }
        Mode::Landfall => {
            let (lat_c, lon_c) = sphere_point(rng);
            let country = country_of(world, lat_c, lon_c)?;
            let scale = world.quant / 100;
            // A point in a drawn lake is inside a country polygon and still is not a landfall.
            if excluded[country as usize] || geo::in_lake_q(world, lon_c * scale, lat_c * scale) {
                return None;
            }
            Some(Target { lat_c, lon_c, country: Some(country), place: None })
        }
        _ => {
            let (lat_c, lon_c) = sphere_point(rng);
            Some(Target { lat_c, lon_c, country: country_of(world, lat_c, lon_c), place: None })
        }
    }
}

fn compatible(a: &Target, b: &Target) -> bool {
    let apart = MIN_SEPARATION_KM + SEPARATION_MARGIN_KM;
    let same_country = a.country.is_some() && a.country == b.country;
    !same_country && det::at_least_km(a.lat(), a.lon(), b.lat(), b.lon(), apart)
}

/// The five targets of a game: no two share a country and all are at least 1,000 km apart.
pub fn generate(world: &World, seed: u32, mode: Mode) -> Vec<Target> {
    // The mode goes into the high bits so the same seed gives unrelated games in different modes.
    let mut rng = Rng::new(((mode as u64 + 1) << 32) | seed as u64);
    let ports: Vec<u32> = (0..world.places.len() as u32).filter(|&i| is_port(&world.places[i as usize])).collect();
    let excluded: Vec<bool> = world.countries.iter().map(|c| LANDFALL_EXCLUDED.contains(&&c.a3)).collect();
    let mut targets: Vec<Target> = Vec::with_capacity(ROUNDS);
    while targets.len() < ROUNDS {
        let mut pick = Target { lat_c: 0, lon_c: 0, country: None, place: None };
        for _ in 0..MAX_DRAWS {
            if let Some(candidate) = draw(world, mode, &ports, &excluded, &mut rng) {
                pick = candidate;
                if targets.iter().all(|t| compatible(t, &candidate)) {
                    break;
                }
            }
        }
        targets.push(pick);
    }
    targets
}

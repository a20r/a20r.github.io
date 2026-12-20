//! What the reveal says about the true place: a heading and a detail line, as ids and data names.

use crate::geo;
use crate::targets::Target;
use reckoning_world::geodata::{World, NO_COUNTRY};

pub const HEADING_COUNTRY: u8 = 0;
pub const HEADING_CITY: u8 = 1;
pub const HEADING_OPEN_WATER: u8 = 2;

/// "<city_km> km <bearing> of <city>, <city_country>."
pub const DETAIL_FROM_CITY: u8 = 0;
/// "At <city>, <city_country>."
pub const DETAIL_AT_CITY: u8 = 1;
/// "<city_country>. Population about <population>."
pub const DETAIL_POPULATION: u8 = 2;
/// Closer than this, the target is simply at the city.
pub const AT_CITY_KM: f64 = 10.0;

#[derive(Clone, Debug, PartialEq)]
pub struct PlaceLine {
    pub heading_kind: u8,
    /// Country or city name. Empty for open water.
    pub heading: String,
    pub detail_kind: u8,
    pub city: String,
    /// Empty when the city has no country polygon.
    pub city_country: String,
    pub city_km: f64,
    /// Octant of the bearing from the city to the target: 0 N, 1 NE, up to 7 NW.
    pub bearing: u8,
    pub population: u32,
}

fn country_name(world: &World, index: u16) -> String {
    if index == NO_COUNTRY {
        return String::new();
    }
    world.countries.get(index as usize).map(|c| c.name.clone()).unwrap_or_default()
}

/// Describes a target. A Ports of Call target is its own city; any other target refers to the nearest city.
pub fn describe(world: &World, target: &Target) -> PlaceLine {
    let (lat, lon) = (target.lat(), target.lon());
    let own = target.place.and_then(|i| world.places.get(i as usize)).map(|p| (p, true));
    let nearest = || geo::nearest_place(world, lat, lon).map(|(i, _)| (&world.places[i], false));
    let (heading_kind, heading) = match (own, target.country) {
        (Some((p, _)), _) => (HEADING_CITY, p.name.clone()),
        (None, Some(c)) => (HEADING_COUNTRY, country_name(world, c)),
        (None, None) => (HEADING_OPEN_WATER, String::new()),
    };
    let mut line = PlaceLine {
        heading_kind,
        heading,
        detail_kind: DETAIL_FROM_CITY,
        city: String::new(),
        city_country: String::new(),
        city_km: 0.0,
        bearing: 0,
        population: 0,
    };
    if let Some((place, is_own)) = own.or_else(nearest) {
        let (city_lat, city_lon) = (world.deg(place.pos[1]), world.deg(place.pos[0]));
        line.city = place.name.clone();
        line.city_country = country_name(world, place.country);
        line.city_km = geo::distance_km(city_lat, city_lon, lat, lon);
        line.population = place.pop_thousands.saturating_mul(1000);
        line.detail_kind = if is_own {
            DETAIL_POPULATION
        } else if line.city_km < AT_CITY_KM {
            DETAIL_AT_CITY
        } else {
            line.bearing = geo::bearing_octant(city_lat, city_lon, lat, lon);
            DETAIL_FROM_CITY
        };
    }
    line
}

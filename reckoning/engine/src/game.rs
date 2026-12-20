//! The game half of the wasm API: targets, scoring and the offline reader. Owner: Engineer B.
//! A thin wrapper: every rule lives in reckoning-core, where it is tested natively.

use crate::types::{LatLon, Mode};
use crate::world::World;
use reckoning_core::game::{self as core_game, ScoreError};
use reckoning_core::targets::{self, ROUNDS};
use reckoning_core::{format, geo, reader, score};
use reckoning_world::geodata;
use std::rc::Rc;
use wasm_bindgen::prelude::*;

/// Mirrors the `status` strings of the interpreter contract: "ok", "unclear", "coordinates".
#[wasm_bindgen]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReadingStatus {
    Ok = 0,
    Unclear = 1,
    Coordinates = 2,
}

/// What the offline reader made of an answer. Same fields as the Worker's JSON.
#[wasm_bindgen(getter_with_clone, inspectable)]
#[derive(Clone, Debug)]
pub struct Reading {
    pub status: ReadingStatus,
    /// For example "Tokyo, Japan" or "Mongolia". Empty unless the status is Ok.
    pub label: String,
    pub lat: f64,
    pub lon: f64,
    pub radius_km: f64,
    /// Always empty for the offline reader.
    pub remark: String,
}

/// Everything the shell needs to show one scored round. Ids index the PRD tables; copy lives in JS.
#[wasm_bindgen(getter_with_clone, inspectable)]
#[derive(Clone, Debug)]
pub struct RoundResult {
    /// 0-based round index.
    pub round: u32,
    pub target_lat: f64,
    pub target_lon: f64,
    pub guess_lat: f64,
    pub guess_lon: f64,
    /// The radius used for scoring, after clamping to 5 to 5,000 km.
    pub radius_km: f64,
    /// Unrounded great-circle distance from the target to the guess centre.
    pub km: f64,
    pub points: u32,
    /// Running total after this round.
    pub total: u32,
    /// Points lost to breadth: points(km, 5) - points(km, radius_km).
    pub cost: u32,
    /// True when the precision line is shown, which is when cost is at least 50.
    pub precision: bool,
    /// Which PRD table the verdict comes from: 0 distance band, 1 area verdict, 2 error hint.
    pub verdict_kind: u8,
    /// Row within that table: 0 to 8 for bands, 0 to 2 for area verdicts, 0 to 3 for hints.
    pub verdict: u8,
    /// 0 country, 1 city, 2 open water.
    pub heading_kind: u8,
    /// Country or city name of the target. Empty for open water.
    pub heading: String,
    /// 0 "<km> km <bearing> of <city>, <country>.", 1 "At <city>, <country>.", 2 "<country>. Population about <n>."
    pub detail_kind: u8,
    pub city: String,
    /// Empty when the place has no country polygon.
    pub city_country: String,
    pub city_km: f64,
    /// Bearing from the city to the target: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW.
    pub bearing: u8,
    /// Unrounded population of the city.
    pub population: u32,
}

#[wasm_bindgen]
pub struct Game {
    world: Rc<geodata::World>,
    mode: Mode,
    inner: core_game::Game,
}

#[wasm_bindgen]
impl Game {
    /// Generates all five targets at once. The game is fully determined by seed and mode.
    #[wasm_bindgen(constructor)]
    pub fn new(world: &World, seed: u32, mode: Mode) -> Game {
        let world = world.share();
        let core_mode = match mode {
            Mode::Landfall => targets::Mode::Landfall,
            Mode::Ports => targets::Mode::Ports,
            Mode::OpenWater => targets::Mode::OpenWater,
        };
        let inner = core_game::Game::new(&world, seed, core_mode);
        Game { world, mode, inner }
    }

    pub fn seed(&self) -> u32 {
        self.inner.seed()
    }

    pub fn mode(&self) -> Mode {
        self.mode
    }

    /// Always 5.
    pub fn rounds(&self) -> u32 {
        ROUNDS as u32
    }

    /// Number of rounds scored so far, which is also the index of the round in play.
    pub fn rounds_done(&self) -> u32 {
        self.inner.rounds_done()
    }

    pub fn total(&self) -> u32 {
        self.inner.total()
    }

    /// Target of a round, already snapped to 0.01 degrees. Throws when the round is out of range.
    pub fn target(&self, round: u32) -> Result<LatLon, JsError> {
        let target = self.inner.targets().get(round as usize).ok_or_else(|| JsError::new("round is out of range"))?;
        Ok(LatLon { lat: target.lat(), lon: target.lon() })
    }

    /// Scores and records an `ok` reading. Throws unless `round` equals `rounds_done()`, so a round scores once.
    pub fn score(
        &mut self,
        round: u32,
        guess_lat: f64,
        guess_lon: f64,
        radius_km: f64,
    ) -> Result<RoundResult, JsError> {
        match self.inner.score(&self.world, round, guess_lat, guess_lon, radius_km) {
            Ok(result) => Ok(export(result)),
            Err(ScoreError::OutOfOrder) => Err(JsError::new("score was called out of order")),
            Err(ScoreError::BadGuess) => Err(JsError::new("the guess is not a finite position")),
        }
    }

    /// Result of a scored round. Throws when the round has not been scored.
    pub fn result(&self, round: u32) -> Result<RoundResult, JsError> {
        self.inner.result(round).map(export).ok_or_else(|| JsError::new("round has not been scored"))
    }

    /// Rank row for the current total, 0 (Master Navigator) to 5 (Castaway).
    pub fn rank(&self) -> u8 {
        self.inner.rank()
    }
}

fn export(r: &core_game::RoundResult) -> RoundResult {
    let place = r.place.clone();
    RoundResult {
        round: r.round,
        target_lat: r.target_lat,
        target_lon: r.target_lon,
        guess_lat: r.guess_lat,
        guess_lon: r.guess_lon,
        radius_km: r.radius_km,
        km: r.km,
        points: r.points,
        total: r.total,
        cost: r.cost,
        precision: r.precision,
        verdict_kind: r.verdict_kind,
        verdict: r.verdict,
        heading_kind: place.heading_kind,
        heading: place.heading,
        detail_kind: place.detail_kind,
        city: place.city,
        city_country: place.city_country,
        city_km: place.city_km,
        bearing: place.bearing,
        population: place.population,
    }
}

/// The offline reader: finds a country, city or well-known region in the text. Deterministic, no network.
#[wasm_bindgen]
pub fn read_offline(world: &World, text: &str) -> Reading {
    let r = reader::read_offline(&world.share(), text);
    let status = match r.status {
        reader::Status::Ok => ReadingStatus::Ok,
        reader::Status::Unclear => ReadingStatus::Unclear,
        reader::Status::Coordinates => ReadingStatus::Coordinates,
    };
    Reading { status, label: r.label, lat: r.lat, lon: r.lon, radius_km: r.radius_km, remark: String::new() }
}

/// Points for a centre distance and an answer radius, both in km, per PRD section 5. The radius is clamped here.
#[wasm_bindgen]
pub fn points_for(km: f64, radius_km: f64) -> u32 {
    score::points(km, radius_km)
}

/// Haversine distance in km with R = 6371.0. Latitude first, degrees.
#[wasm_bindgen]
pub fn distance_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    geo::distance_km(lat1, lon1, lat2, lon2)
}

/// Display form of a coordinate pair, for example "47.92° N, 106.92° E". Zero reads as N and E.
#[wasm_bindgen]
pub fn format_coords(lat: f64, lon: f64) -> String {
    format::format_coords(lat, lon)
}

/// Seed of the daily challenge for a UTC date, the integer YYYYMMDD.
#[wasm_bindgen]
pub fn daily_seed(year: u32, month: u32, day: u32) -> u32 {
    format::daily_seed(year, month, day)
}

/// Rank row for a game total, 0 (Master Navigator) to 5 (Castaway).
#[wasm_bindgen]
pub fn rank_for(total: u32) -> u8 {
    score::rank(total)
}

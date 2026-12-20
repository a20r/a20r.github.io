//! One game: five targets, scored once each in order.

use crate::geo;
use crate::place::{self, PlaceLine};
use crate::score;
use crate::targets::{self, Mode, Target, ROUNDS};
use reckoning_world::geodata::World;

/// Everything the shell shows for one scored round.
#[derive(Clone, Debug, PartialEq)]
pub struct RoundResult {
    /// 0-based round index.
    pub round: u32,
    pub target_lat: f64,
    pub target_lon: f64,
    pub guess_lat: f64,
    pub guess_lon: f64,
    /// The radius used for scoring, after clamping.
    pub radius_km: f64,
    /// Unrounded distance from the target to the guess centre.
    pub km: f64,
    pub points: u32,
    /// Running total after this round.
    pub total: u32,
    pub cost: u32,
    pub precision: bool,
    pub verdict_kind: u8,
    pub verdict: u8,
    pub place: PlaceLine,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScoreError {
    /// The round is not the next one to score, or the game is over.
    OutOfOrder,
    /// The guess is not a finite position.
    BadGuess,
}

pub struct Game {
    seed: u32,
    mode: Mode,
    targets: Vec<Target>,
    results: Vec<RoundResult>,
}

impl Game {
    pub fn new(world: &World, seed: u32, mode: Mode) -> Game {
        Game { seed, mode, targets: targets::generate(world, seed, mode), results: Vec::with_capacity(ROUNDS) }
    }

    pub fn seed(&self) -> u32 {
        self.seed
    }

    pub fn mode(&self) -> Mode {
        self.mode
    }

    pub fn targets(&self) -> &[Target] {
        &self.targets
    }

    pub fn rounds_done(&self) -> u32 {
        self.results.len() as u32
    }

    pub fn total(&self) -> u32 {
        self.results.iter().map(|r| r.points).sum()
    }

    pub fn rank(&self) -> u8 {
        score::rank(self.total())
    }

    pub fn result(&self, round: u32) -> Option<&RoundResult> {
        self.results.get(round as usize)
    }

    /// Scores a reading for the round in play and records it. A round scores once.
    pub fn score(
        &mut self,
        world: &World,
        round: u32,
        guess_lat: f64,
        guess_lon: f64,
        radius_km: f64,
    ) -> Result<&RoundResult, ScoreError> {
        if round != self.rounds_done() || round as usize >= self.targets.len() {
            return Err(ScoreError::OutOfOrder);
        }
        if !guess_lat.is_finite() || !guess_lon.is_finite() {
            return Err(ScoreError::BadGuess);
        }
        let (guess_lat, guess_lon) = (guess_lat.clamp(-90.0, 90.0), geo::wrap_lon(guess_lon));
        let target = self.targets[round as usize];
        let (target_lat, target_lon) = (target.lat(), target.lon());
        let radius_km = score::clamp_radius(radius_km);
        let km = geo::distance_km(target_lat, target_lon, guess_lat, guess_lon);
        let points = score::points(km, radius_km);
        let cost = score::cost(km, radius_km);
        let (verdict_kind, verdict) = score::verdict((target_lat, target_lon), (guess_lat, guess_lon), radius_km);
        self.results.push(RoundResult {
            round,
            target_lat,
            target_lon,
            guess_lat,
            guess_lon,
            radius_km,
            km,
            points,
            total: self.total() + points,
            cost,
            precision: cost >= score::PRECISION_COST,
            verdict_kind,
            verdict,
            place: place::describe(world, &target),
        });
        Ok(&self.results[round as usize])
    }
}

//! The offline reader: finds a named place in free text. Deterministic, modest, and never precise by guesswork.

use crate::fold::{self, Token};
use crate::geo;
use crate::regions::{CITY_ALIASES, COUNTRY_ALIASES, EVERYDAY_PHRASES, EVERYDAY_WORDS, LINES, NO_CONTINENT, REGIONS};
use crate::score::{MAX_RADIUS_KM, MIN_RADIUS_KM};
use crate::shape;
use reckoning_world::geodata::{World, NO_COUNTRY};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Ok,
    Unclear,
    Coordinates,
}

/// The same fields as the interpreter's JSON, minus the remark, which the offline reader never writes.
#[derive(Clone, Debug, PartialEq)]
pub struct Reading {
    pub status: Status,
    /// Built from data names, for example "Tokyo, Japan". Empty unless the status is Ok.
    pub label: String,
    pub lat: f64,
    pub lon: f64,
    pub radius_km: f64,
}

impl Reading {
    fn blank(status: Status) -> Reading {
        Reading { status, label: String::new(), lat: 0.0, lon: 0.0, radius_km: 0.0 }
    }
}

/// City radius by size: what a bare city name covers.
const CITY_RADIUS_KM: [(u32, f64); 3] = [(5000, 30.0), (500, 20.0), (0, 10.0)];
/// "Near X" and "north of X" for a city.
const NEAR_CITY_KM: f64 = 50.0;
/// Added around an area for "near X" and for "off the coast of X".
const NEAR_AREA_KM: f64 = 50.0;
const OFFSHORE_KM: f64 = 100.0;
/// A city this large keeps its name against a region of the same name ("New York").
const CITY_BEATS_REGION_THOUSANDS: u32 = 1000;
/// Islands and exclaves smaller than this share of the largest part are left out of "northern X".
const MAIN_PART_SHARE: f64 = 0.25;

/// A word that makes the next name a different name: "New London" is not London.
const QUALIFIERS: [&str; 17] = [
    "new", "nova", "nueva", "nuevo", "baja", "port", "cape", "ft", "st", "san", "santa", "santo", "sao", "queen",
    "king", "prince", "princess",
];
/// A word after a name that makes it a different place: "Victoria Falls" is not Victoria.
const ELSEWHERE: [&str; 6] = ["falls", "county", "beach", "springs", "heights", "park"];
/// A city this far beyond a named area's circle, in radii and km, is not in it: "Paris, Texas".
const CLEARLY_OUTSIDE: (f64, f64) = (2.5, 100.0);

const COAST: [&str; 6] = ["coast", "coastline", "coasts", "shore", "shores", "seaboard"];
const CENTRAL: [&str; 7] = ["central", "middle", "centre", "center", "mid", "heart", "interior"];
const NEAR: [&str; 9] = ["near", "nearby", "around", "outside", "by", "bei", "nahe", "cerca", "pres"];
/// Words that may sit between a direction and a name: "the southern part of Ghana".
const PART: [&str; 8] = ["part", "parts", "side", "end", "half", "tip", "region", "area"];
const HALFWAY: [&str; 4] = ["halfway", "midway", "half", "midpoint"];
const DEGREE: [&str; 4] = ["deg", "degs", "degree", "degrees"];
const COMPASS: [&str; 8] = ["n", "s", "e", "w", "north", "south", "east", "west"];
const COORDINATE_WORDS: [&str; 5] = ["lat", "latitude", "lon", "lng", "longitude"];
const UNITS: [(&str, f64); 9] = [
    ("km", 1.0),
    ("kms", 1.0),
    ("kilometers", 1.0),
    ("kilometres", 1.0),
    ("kilometer", 1.0),
    ("kilometre", 1.0),
    ("mi", 1.609),
    ("mile", 1.609),
    ("miles", 1.609),
];
const NUMBER_WORDS: [&str; 30] = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
    "twenty",
    "thirty",
    "forty",
    "fourty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
    "hundred",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Ent {
    Country(u16),
    Place(u32),
    Region(u16),
    Line,
}

struct Entry {
    words: Vec<String>,
    ent: Ent,
}

/// A run of words in the answer and everything that goes by that name.
struct Span {
    /// Position and length in the answer's words with "the" left out.
    at: usize,
    len: usize,
    ents: Vec<Ent>,
    /// An everyday word or phrase not written as a name. It needs a neighbour that vouches for it.
    weak: bool,
}

/// One named feature of the answer, resolved to a circle.
#[derive(Clone, Debug)]
struct Cand {
    ent: Ent,
    /// First and last word of the name in the answer.
    first: usize,
    last: usize,
    lat: f64,
    lon: f64,
    radius_km: f64,
    name: String,
    /// ", <country>" for a city or a region inside one country, else empty.
    suffix: String,
    country: Option<u16>,
}

#[derive(Debug, Default)]
struct Mods {
    ns: i8,
    ew: i8,
    central: bool,
    /// "North of X": outside X, so the reading is X with a wider radius.
    relative: bool,
    near: bool,
    offshore: bool,
    km: f64,
}

/// Every name the reader knows, folded once. Build it once to read many answers.
pub struct Lexicon<'a> {
    world: &'a World,
    entries: Vec<Entry>,
}

/// Reads one answer. This builds the lexicon each time, which is fine for one answer per round.
pub fn read_offline(world: &World, text: &str) -> Reading {
    Lexicon::new(world).read(text)
}

impl<'a> Lexicon<'a> {
    pub fn new(world: &'a World) -> Lexicon<'a> {
        let mut entries = Vec::with_capacity(world.countries.len() + world.places.len() + 4 * REGIONS.len());
        let mut add = |words: Vec<String>, ent: Ent| {
            if !words.is_empty() {
                entries.push(Entry { words, ent });
            }
        };
        let split = |key: &str| key.split_whitespace().map(str::to_string).collect::<Vec<String>>();
        for (i, c) in world.countries.iter().enumerate() {
            add(fold::name_words(&c.name), Ent::Country(i as u16));
            for (_, keys) in COUNTRY_ALIASES.iter().filter(|(a3, _)| a3.as_bytes() == &c.a3[..]) {
                keys.split('|').for_each(|key| add(split(key), Ent::Country(i as u16)));
            }
        }
        let place_words: Vec<Vec<String>> = world.places.iter().map(|p| fold::name_words(&p.name)).collect();
        for (alias, canonical) in CITY_ALIASES {
            let target = fold::name_words(canonical);
            for (i, _) in place_words.iter().enumerate().filter(|(_, w)| **w == target) {
                add(split(alias), Ent::Place(i as u32));
            }
        }
        for (i, words) in place_words.into_iter().enumerate() {
            add(words, Ent::Place(i as u32));
        }
        for (i, region) in REGIONS.iter().enumerate() {
            region.keys.split('|').for_each(|key| add(split(key), Ent::Region(i as u16)));
        }
        LINES.iter().for_each(|line| add(split(line), Ent::Line));
        Lexicon { world, entries }
    }

    pub fn read(&self, text: &str) -> Reading {
        let toks = fold::tokens(text);
        let spans = self.spans(text, &toks);
        // Word positions that belong to a place name, so "5 North Korea" is not read as five degrees north.
        let plain = plain_words(&toks);
        let mut named = vec![false; toks.len()];
        for s in spans.iter().filter(|s| s.ents != [Ent::Line]) {
            (plain[s.at]..=plain[s.at + s.len - 1]).for_each(|i| named[i] = true);
        }
        if numeric_coordinates(text, &toks, &named) {
            return Reading::blank(Status::Coordinates);
        }
        let cands = self.candidates(text, &toks, &spans, &plain);
        if cands.is_empty() {
            let line = spans.iter().any(|s| s.ents == [Ent::Line]);
            return Reading::blank(if line { Status::Coordinates } else { Status::Unclear });
        }
        // A broader feature that contains a narrower one only gives context: "Tokyo, Japan" is Tokyo.
        let narrow: Vec<&Cand> =
            cands.iter().filter(|outer| !cands.iter().any(|inner| self.contains(inner, outer))).collect();
        if let Some(reading) = self.between(&toks, &narrow) {
            return reading;
        }
        // Unrelated names are alternatives: a city wins, then a name the answer sits beside ("near X"),
        // then the first one named.
        let mods = |c: &Cand| modifiers(text, &toks, c.first, c.last);
        let is_place = |c: &&Cand| matches!(c.ent, Ent::Place(_));
        let is_anchor = |c: &&Cand| {
            let m = mods(c);
            m.near || m.offshore || m.relative
        };
        let first = narrow.first().copied();
        let Some(pick) =
            narrow.iter().copied().find(is_place).or_else(|| narrow.iter().copied().find(is_anchor)).or(first)
        else {
            return Reading::blank(Status::Unclear);
        };
        self.finish(pick, &mods(pick))
    }

    /// Longest names first; a shorter name inside or across a longer one is not a separate mention.
    fn spans(&self, text: &str, toks: &[Token]) -> Vec<Span> {
        let plain = plain_words(toks);
        let mut found: Vec<Span> = Vec::new();
        for entry in &self.entries {
            let n = entry.words.len();
            for at in 0..(plain.len() + 1).saturating_sub(n) {
                if !(0..n).all(|k| toks[plain[at + k]].is(&entry.words[k])) {
                    continue;
                }
                match found.iter_mut().find(|s| s.at == at && s.len == n) {
                    Some(span) if span.ents.contains(&entry.ent) => {}
                    Some(span) => span.ents.push(entry.ent),
                    None => {
                        let weak = is_everyday(&entry.words) && !stands_out(text, toks, &plain, at, n);
                        found.push(Span { at, len: n, ents: vec![entry.ent], weak });
                    }
                }
            }
        }
        // "reading" alone is not Reading; "reading, england" is.
        let vouched: Vec<bool> = found
            .iter()
            .map(|w| !w.weak || found.iter().any(|s| !s.weak && self.vouches(text, toks, &plain, s, w)))
            .collect();
        let mut index = 0;
        found.retain(|_| {
            index += 1;
            vouched[index - 1]
        });
        sort_by_key(&mut found, |s| (usize::MAX - s.len, s.at));
        let mut taken = vec![false; plain.len()];
        let mut kept = Vec::new();
        for span in found {
            if taken[span.at..span.at + span.len].iter().any(|&t| t) {
                continue;
            }
            taken[span.at..span.at + span.len].iter_mut().for_each(|t| *t = true);
            kept.push(span);
        }
        sort_by_key(&mut kept, |s| s.at);
        self.drop_other_names(text, toks, &plain, &mut kept);
        // One meaning per name: a country before a region before a city, and a line only when nothing else.
        let named: Vec<u16> = kept.iter().flat_map(|s| s.ents.iter()).filter_map(|e| country_index(*e)).collect();
        for j in 0..kept.len() {
            sort_by_key(&mut kept[j].ents, |e| match e {
                Ent::Place(i) => *i,
                _ => 0,
            });
            let span = &kept[j];
            let country = span.ents.iter().copied().find(|e| matches!(e, Ent::Country(_)));
            let region = span.ents.iter().copied().find(|e| matches!(e, Ent::Region(_)));
            let places: Vec<Ent> = span.ents.iter().copied().filter(is_place).collect();
            // "Georgia, USA" is the state: the region's own country is named elsewhere in the answer.
            let region_in_named = region.is_some_and(|r| match (r, self.region_country(r)) {
                (Ent::Region(_), Some(parent)) => Some(Ent::Country(parent)) != country && named.contains(&parent),
                _ => false,
            });
            // "Athens, Georgia" is the state too: a city that is not in the country comes just before.
            let lead: &[Ent] = match j.checked_sub(1).map(|i| &kept[i]) {
                Some(prev) if prev.ents.iter().all(is_place) && follows(text, toks, &plain, prev, span) => &prev.ents,
                _ => &[],
            };
            let lead_abroad = !lead.is_empty()
                && !lead.iter().any(|p| match (p, country) {
                    (Ent::Place(i), Some(Ent::Country(c))) => self.world.places[*i as usize].country == c,
                    _ => false,
                });
            let big_city = places.first().is_some_and(|p| match p {
                Ent::Place(i) => self.world.places[*i as usize].pop_thousands >= CITY_BEATS_REGION_THOUSANDS,
                _ => false,
            });
            // "Victoria, Canada" is the city: another name holds a city of this name and not the region.
            let city_in_context = region.is_some_and(|r| {
                let region = self.cand(r, 0, 0);
                let others = kept.iter().enumerate().filter(|(i, _)| *i != j).flat_map(|(_, s)| s.ents.iter());
                others.filter(|e| !is_place(e) && **e != Ent::Line).map(|e| self.cand(*e, 0, 0)).any(|area| {
                    !self.contains(&region, &area) && places.iter().any(|p| self.contains(&self.cand(*p, 0, 0), &area))
                })
            });
            kept[j].ents = match (country, region) {
                (Some(_), Some(r)) if region_in_named || lead_abroad => vec![r],
                (Some(c), _) => vec![c],
                (None, Some(r)) if !big_city && !city_in_context => vec![r],
                _ if !places.is_empty() => places,
                _ => vec![Ent::Line],
            };
        }
        kept
    }

    /// True when the strong name `s` sits right beside the weak name `w` and one holds the other.
    fn vouches(&self, text: &str, toks: &[Token], plain: &[usize], s: &Span, w: &Span) -> bool {
        if !follows(text, toks, plain, s, w) && !follows(text, toks, plain, w, s) {
            return false;
        }
        let holds = |outer: &Span, inner: &Span| {
            outer.ents.iter().filter(|e| !is_place(e)).any(|area| {
                let area = self.cand(*area, 0, 0);
                inner.ents.iter().filter(|e| is_place(e)).any(|p| self.contains(&self.cand(*p, 0, 0), &area))
            })
        };
        holds(s, w) || holds(w, s)
    }

    /// Removes names that a neighbouring word turns into some other name, and narrows "X City" and "X state".
    fn drop_other_names(&self, text: &str, toks: &[Token], plain: &[usize], kept: &mut Vec<Span>) {
        let mut owned = vec![false; toks.len()];
        for s in kept.iter() {
            (plain[s.at]..=plain[s.at + s.len - 1]).for_each(|i| owned[i] = true);
        }
        kept.retain_mut(|s| {
            let (first, last) = (plain[s.at], plain[s.at + s.len - 1]);
            if first > 0 && !owned[first - 1] && glued(text, toks, first - 1) {
                let before = &toks[first - 1];
                // "a new Paris" is an adjective; "New Paris" and "new paris" are some other place.
                if QUALIFIERS.contains(&before.text.as_str()) && (before.cap || !toks[first].cap) {
                    return false;
                }
            }
            if last + 1 >= toks.len() || owned[last + 1] || !glued(text, toks, last) {
                return true;
            }
            let has_place = s.ents.iter().any(is_place);
            let has_region = s.ents.iter().any(|e| matches!(e, Ent::Region(_)));
            match toks[last + 1].text.as_str() {
                "city" if has_place => s.ents.retain(is_place),
                // "Belize City" is in Belize, but "Iowa City" need not be in Iowa.
                "city" => return !has_region,
                "state" | "province" | "territory" if has_region => s.ents.retain(|e| matches!(e, Ent::Region(_))),
                // "Victoria Island" is not Victoria, but "Hong Kong Island" is in Hong Kong.
                "island" | "islands" => return !has_place || s.ents.iter().any(|e| matches!(e, Ent::Country(_))),
                word => return !ELSEWHERE.contains(&word),
            }
            true
        });
    }

    fn region_country(&self, ent: Ent) -> Option<u16> {
        let Ent::Region(r) = ent else { return None };
        let parent = REGIONS[r as usize].parent;
        self.world.countries.iter().position(|c| !parent.is_empty() && c.a3[..] == *parent.as_bytes()).map(|i| i as u16)
    }

    /// Resolves each span to one feature. A shared city name goes to the city inside another named feature.
    fn candidates(&self, text: &str, toks: &[Token], spans: &[Span], plain: &[usize]) -> Vec<Cand> {
        let whole = |s: &Span, ent: Ent| self.cand(ent, plain[s.at], plain[s.at + s.len - 1]);
        let spans: Vec<&Span> = spans.iter().filter(|s| s.ents != [Ent::Line]).collect();
        let fixed: Vec<Cand> = spans.iter().filter(|s| s.ents.len() == 1).map(|s| whole(s, s.ents[0])).collect();
        let options: Vec<Vec<Cand>> = spans.iter().map(|s| s.ents.iter().map(|&e| whole(s, e)).collect()).collect();
        let mut out = Vec::new();
        for (k, bearers) in options.iter().enumerate() {
            // "Paris, Texas" is not the Paris the reader knows; the area named after it is the honest reading.
            let qualified = options.get(k + 1).is_some_and(|next| {
                let area = &next[0];
                let apart = |c: &Cand| self.clearly_outside(c, area) && !self.contains(area, c);
                !matches!(bearers[0].ent, Ent::Country(_))
                    && !matches!(area.ent, Ent::Place(_))
                    && follows(text, toks, plain, spans[k], spans[k + 1])
                    && bearers.iter().all(apart)
            });
            if qualified {
                continue;
            }
            // Of the bearers inside another named feature, the one nearest its centre. Otherwise the first,
            // which is the most populous: places are stored in that order.
            let mut best: Option<(f64, usize)> = None;
            for (i, a) in bearers.iter().enumerate() {
                for b in fixed.iter().filter(|b| self.contains(a, b)) {
                    let share = geo::distance_km(a.lat, a.lon, b.lat, b.lon) / b.radius_km.max(1.0);
                    if best.is_none_or(|(least, _)| share < least) {
                        best = Some((share, i));
                    }
                }
            }
            out.push(bearers[best.map_or(0, |b| b.1)].clone());
        }
        out
    }

    /// True when `inner` cannot be part of `outer`: another country, or far beyond its circle.
    fn clearly_outside(&self, inner: &Cand, outer: &Cand) -> bool {
        let abroad = inner.country.is_some() && outer.country.is_some() && inner.country != outer.country;
        let km = geo::distance_km(inner.lat, inner.lon, outer.lat, outer.lon);
        !self.contains(inner, outer) && (abroad || km > CLEARLY_OUTSIDE.0 * outer.radius_km + CLEARLY_OUTSIDE.1)
    }

    fn cand(&self, ent: Ent, first: usize, last: usize) -> Cand {
        let world = self.world;
        let country_name = |c: Option<u16>| c.map(|c| world.countries[c as usize].name.as_str()).unwrap_or("");
        let suffix_for = |c: Option<u16>, own: &str| match country_name(c) {
            "" => String::new(),
            name if name == own => String::new(),
            name => format!(", {name}"),
        };
        match ent {
            Ent::Country(c) => {
                let (lat, lon, radius_km) = self.country_circle(c);
                let name = world.countries[c as usize].name.clone();
                Cand { ent, first, last, lat, lon, radius_km, name, suffix: String::new(), country: Some(c) }
            }
            Ent::Place(i) => {
                let p = &world.places[i as usize];
                let country = Some(p.country).filter(|&c| c != NO_COUNTRY && (c as usize) < world.countries.len());
                let radius_km = CITY_RADIUS_KM.iter().find(|(pop, _)| p.pop_thousands >= *pop).map_or(10.0, |c| c.1);
                let (lat, lon) = (world.deg(p.pos[1]), world.deg(p.pos[0]));
                let suffix = suffix_for(country, &p.name);
                Cand { ent, first, last, lat, lon, radius_km, name: p.name.clone(), suffix, country }
            }
            Ent::Region(r) => {
                let region = &REGIONS[r as usize];
                let country = self.region_country(ent);
                let (lat, lon, radius_km) = (region.lat, region.lon, region.radius_km);
                let suffix = suffix_for(country, region.name);
                Cand { ent, first, last, lat, lon, radius_km, name: region.name.to_string(), suffix, country }
            }
            Ent::Line => {
                let (name, suffix) = (String::new(), String::new());
                Cand { ent, first, last, lat: 0.0, lon: 0.0, radius_km: 0.0, name, suffix, country: None }
            }
        }
    }

    /// Centre and radius of a country: an interior point of its largest part, and the circle of equal area.
    fn country_circle(&self, c: u16) -> (f64, f64, f64) {
        let world = self.world;
        let country = &world.countries[c as usize];
        let label = (world.deg(country.label[1]), world.deg(country.label[0]));
        let parts = self.parts(c);
        let total: f64 = parts.iter().map(|(m, _)| m.area_km2).sum();
        let largest = parts.iter().max_by(|a, b| a.0.area_km2.total_cmp(&b.0.area_km2));
        // The centroid of a crescent can fall outside it; the hand-placed label point never does.
        let centroid =
            largest.and_then(|(m, _)| m.centroid()).filter(|&(lat, lon)| geo::country_at(world, lat, lon) == Some(c));
        let (lat, lon) = centroid.unwrap_or(label);
        (lat, lon, (total / core::f64::consts::PI).sqrt())
    }

    /// Moments and rings of each polygon of a country.
    fn parts(&self, c: u16) -> Vec<(shape::Moments, Vec<Vec<shape::Pt>>)> {
        let range = self.world.countries[c as usize].polys.clone();
        let polys = self.world.polys.get(range.start as usize..range.end as usize).unwrap_or(&[]);
        polys.iter().map(|p| shape::rings_of(self.world, p)).map(|rings| (shape::moments(&rings), rings)).collect()
    }

    /// The part of a country on one side: the outer third by extent, or a quadrant for a diagonal.
    fn country_part(&self, c: u16, mods: &Mods) -> Option<(f64, f64, f64)> {
        let parts = self.parts(c);
        let largest = parts.iter().map(|(m, _)| m.area_km2).fold(0.0, f64::max);
        let main: Vec<&Vec<Vec<shape::Pt>>> =
            parts.iter().filter(|(m, _)| m.area_km2 >= MAIN_PART_SHARE * largest).map(|(_, rings)| rings).collect();
        let b = shape::bounds(main.iter().filter_map(|rings| rings.first()))?;
        let (w, h) = (b[2] - b[0], b[3] - b[1]);
        let cut = if mods.ns != 0 && mods.ew != 0 { 0.5 } else { 1.0 / 3.0 };
        let mut window = b;
        if mods.ns == 0 && mods.ew == 0 {
            window = [b[0] + w / 3.0, b[1] + h / 3.0, b[2] - w / 3.0, b[3] - h / 3.0];
        }
        match mods.ns {
            1 => window[1] = b[3] - h * cut,
            -1 => window[3] = b[1] + h * cut,
            _ => {}
        }
        match mods.ew {
            1 => window[0] = b[2] - w * cut,
            -1 => window[2] = b[0] + w * cut,
            _ => {}
        }
        let mut sum = shape::Moments::default();
        let mut whole = 0.0;
        for rings in main {
            let m = shape::clipped_moments(rings, window);
            sum = sum.plus(m);
            whole += shape::moments(rings).area_km2;
        }
        // A sliver is not what anyone means by "northern X"; fall back to the whole country.
        let (lat, lon) = sum.centroid().filter(|_| sum.area_km2 >= 0.02 * whole)?;
        Some((lat, lon, sum.radius_km()))
    }

    /// True when `outer` is a broader feature that holds `inner`.
    fn contains(&self, inner: &Cand, outer: &Cand) -> bool {
        if inner.ent == outer.ent || matches!(outer.ent, Ent::Place(_) | Ent::Line) {
            return false;
        }
        let in_circle = || {
            // Regions are not round, so a city may sit outside the circle and still belong: London, Ontario.
            let same_country = inner.country.is_some() && inner.country == outer.country;
            let reach = match inner.ent {
                Ent::Place(_) if same_country => 2.0,
                Ent::Place(_) => 1.5,
                _ => 1.0,
            };
            let km = geo::distance_km(inner.lat, inner.lon, outer.lat, outer.lon);
            km <= reach * outer.radius_km && inner.radius_km < outer.radius_km
        };
        match outer.ent {
            Ent::Country(c) => match inner.ent {
                Ent::Country(_) => false,
                _ if inner.country == Some(c) => true,
                Ent::Region(_) if inner.country.is_none() => {
                    inner.radius_km < outer.radius_km && geo::country_at(self.world, inner.lat, inner.lon) == Some(c)
                }
                _ => false,
            },
            Ent::Region(r) => {
                let continent = REGIONS[r as usize].continent;
                let inner_continent = inner.country.map(|c| self.world.countries[c as usize].continent);
                // A region inside one country does not hold that country.
                let holds_parent = matches!(inner.ent, Ent::Country(c) if outer.country == Some(c));
                !holds_parent && ((continent != NO_CONTINENT && inner_continent == Some(continent)) || in_circle())
            }
            _ => false,
        }
    }

    /// "Halfway between A and B" is the great-circle midpoint. Plain "between" gets a wider circle.
    fn between(&self, toks: &[Token], narrow: &[&Cand]) -> Option<Reading> {
        let at = toks.iter().position(|t| t.is("between"))?;
        let mut after = narrow.iter().filter(|c| c.first > at);
        let (a, b) = (after.next()?, after.next()?);
        let (lat, lon) = geo::midpoint(a.lat, a.lon, b.lat, b.lon)?;
        let km = geo::distance_km(a.lat, a.lon, b.lat, b.lon);
        let halfway = toks[..at].iter().any(|t| t.is_any(&HALFWAY));
        let radius_km = (km * if halfway { 0.1 } else { 0.25 }).max(25.0);
        Some(reading(format!("Between {} and {}", a.name, b.name), lat, lon, radius_km))
    }

    fn finish(&self, pick: &Cand, mods: &Mods) -> Reading {
        let (mut lat, mut lon, mut radius_km) = (pick.lat, pick.lon, pick.radius_km);
        let mut label = format!("{}{}", pick.name, pick.suffix);
        if matches!(pick.ent, Ent::Place(_)) {
            // A city is a point here: directions inside it are ignored and anything around it is "near".
            if mods.relative || mods.near || mods.offshore {
                radius_km = NEAR_CITY_KM + mods.km;
                label = format!("Near {label}");
            }
            return reading(label, lat, lon, radius_km);
        }
        if mods.relative {
            // Relative positions are not worked out; the honest reading is the anchor and a wide circle.
            radius_km = if mods.km > 0.0 { radius_km + mods.km } else { (2.0 * radius_km).max(NEAR_CITY_KM) };
            return reading(format!("Near {label}"), lat, lon, radius_km);
        }
        let part = match pick.ent {
            _ if mods.ns == 0 && mods.ew == 0 && !mods.central => None,
            Ent::Country(c) => self.country_part(c, mods),
            _ => Some(circle_part(lat, lon, radius_km, mods)),
        };
        if let Some((part_lat, part_lon, part_radius)) = part {
            (lat, lon, radius_km) = (part_lat, part_lon, part_radius);
            let name = pick.name.strip_prefix("The ").unwrap_or(&pick.name);
            label = format!("{} {}{}", part_name(mods), name, pick.suffix);
        }
        if mods.offshore {
            radius_km += OFFSHORE_KM;
            label = format!("{label} and offshore");
        } else if mods.near {
            radius_km += NEAR_AREA_KM;
            label = format!("Near {label}");
        }
        reading(label, lat, lon, radius_km)
    }
}

/// Stable insertion sort. The lists here hold a handful of items, and the library sorts are large in wasm.
fn sort_by_key<T, K: Ord>(items: &mut [T], key: impl Fn(&T) -> K) {
    for i in 1..items.len() {
        let mut j = i;
        while j > 0 && key(&items[j - 1]) > key(&items[j]) {
            items.swap(j - 1, j);
            j -= 1;
        }
    }
}

/// A byte range of the answer. Token ranges always fall on character boundaries.
fn slice(raw: &str, start: usize, end: usize) -> &str {
    raw.get(start..end).unwrap_or("")
}

/// Value of a run of digits with at most one decimal point. The library float parser is large in wasm.
fn decimal_value(digits: &str) -> f64 {
    let (mut value, mut place) = (0.0, 0.0);
    for b in digits.bytes() {
        match b {
            b'0'..=b'9' if place == 0.0 => value = value * 10.0 + (b - b'0') as f64,
            b'0'..=b'9' => {
                value += (b - b'0') as f64 * place;
                place /= 10.0;
            }
            b'.' if place == 0.0 => place = 0.1,
            _ => {}
        }
    }
    value
}

fn country_index(ent: Ent) -> Option<u16> {
    match ent {
        Ent::Country(c) => Some(c),
        _ => None,
    }
}

/// Positions of the answer's words with "the" left out, which is how names are stored.
fn plain_words(toks: &[Token]) -> Vec<usize> {
    (0..toks.len()).filter(|&i| toks[i].text != "the").collect()
}

fn is_place(ent: &Ent) -> bool {
    matches!(ent, Ent::Place(_))
}

fn is_everyday(words: &[String]) -> bool {
    match words {
        [word] => EVERYDAY_WORDS.contains(&word.as_str()),
        _ => EVERYDAY_PHRASES.iter().any(|phrase| phrase.split(' ').eq(words.iter().map(String::as_str))),
    }
}

/// What lies between word `i` and the next word of the answer.
fn gap<'t>(text: &'t str, toks: &[Token], i: usize) -> &'t str {
    toks.get(i + 1).map_or("", |next| slice(text, toks[i].end, next.start))
}

/// True when word `i` and the next read as one name: nothing but spaces, a hyphen or a point between them.
fn glued(text: &str, toks: &[Token], i: usize) -> bool {
    gap(text, toks, i).chars().all(|c| c.is_whitespace() || c == '-' || c == '.')
}

/// True when span `b` comes straight after span `a` in one phrase: "Paris, Texas" or "Paris in Texas".
fn follows(text: &str, toks: &[Token], plain: &[usize], a: &Span, b: &Span) -> bool {
    let (last, first) = (plain[a.at + a.len - 1], plain[b.at]);
    let joined = first == last + 1 || (first == last + 2 && toks[last + 1].text == "in");
    joined && (last..first).all(|i| !gap(text, toks, i).contains(['.', ';', ':', '!', '?', '(', ')']))
}

/// A letter that is not a capital. The library's own lower case test would add another table to the wasm.
fn is_small(c: char) -> bool {
    c.is_alphabetic() && !c.is_uppercase()
}

/// An everyday word counts as a place when it is written as a name: capitalised where a capital is a choice,
/// in capitals throughout, or "the US". A phrase counts when its first and last words are capitalised.
fn stands_out(text: &str, toks: &[Token], plain: &[usize], at: usize, len: usize) -> bool {
    let (i, last) = (plain[at], plain[at + len - 1]);
    let whole = plain.len() == len;
    if len > 1 {
        let compass = direction(&toks[i].text).is_some();
        return (toks[i].cap && toks[last].cap) || (whole && !compass);
    }
    let word = slice(text, toks[i].start, toks[i].end);
    // The first word of a sentence has a capital whatever it means.
    let opening = i == 0 || gap(text, toks, i - 1).contains(['.', '!', '?']);
    // In an answer typed all in capitals, a capital says nothing.
    let mixed = whole || text.chars().any(is_small);
    let shouted = word.chars().filter(|c| c.is_alphabetic()).count() > 1 && !word.chars().any(is_small);
    let after_the = toks[i].text == "us" && i > 0 && toks[i - 1].text == "the";
    (mixed && ((toks[i].cap && (whole || !opening)) || shouted)) || after_the
}

/// Rounded so the reading is the same on every platform and reads cleanly in the shell.
fn reading(label: String, lat: f64, lon: f64, radius_km: f64) -> Reading {
    let lat = (lat.clamp(-90.0, 90.0) * 100.0).round() / 100.0;
    let lon = (geo::wrap_lon(lon) * 100.0).round() / 100.0;
    let lon = if lon >= 180.0 { -180.0 } else { lon };
    Reading { status: Status::Ok, label, lat, lon, radius_km: radius_km.clamp(MIN_RADIUS_KM, MAX_RADIUS_KM).round() }
}

fn part_name(mods: &Mods) -> &'static str {
    match (mods.ns, mods.ew) {
        (1, 0) => "Northern",
        (-1, 0) => "Southern",
        (0, 1) => "Eastern",
        (0, -1) => "Western",
        (1, 1) => "Northeastern",
        (1, -1) => "Northwestern",
        (-1, 1) => "Southeastern",
        (-1, -1) => "Southwestern",
        _ => "Central",
    }
}

/// The matching part of a circle: the segment cut at a third of the diameter, a quadrant, or the core.
fn circle_part(lat: f64, lon: f64, radius_km: f64, mods: &Mods) -> (f64, f64, f64) {
    let (shift, shrink) = match (mods.ns != 0, mods.ew != 0) {
        (false, false) => (0.0, 0.4),
        (true, true) => (0.6, 0.5),
        _ => (0.61, 0.54),
    };
    let bearing = (mods.ew as f64).atan2(mods.ns as f64).to_degrees();
    let (lat, lon) = geo::destination(lat, lon, bearing, shift * radius_km);
    (lat, lon, shrink * radius_km)
}

fn direction(word: &str) -> Option<(i8, i8, bool)> {
    let (stem, adjective) = match word.strip_suffix("ern") {
        Some(stem) => (stem, true),
        None => (word, false),
    };
    let (ns, ew) = match stem {
        "north" => (1, 0),
        "south" => (-1, 0),
        "east" => (0, 1),
        "west" => (0, -1),
        "northeast" => (1, 1),
        "northwest" => (1, -1),
        "southeast" => (-1, 1),
        "southwest" => (-1, -1),
        _ => return None,
    };
    Some((ns, ew, adjective))
}

/// Reads the words just before a name: "northern", "off the coast of", "200 km east of", "near".
fn modifiers(raw: &str, toks: &[Token], first: usize, last: usize) -> Mods {
    let mut m = Mods::default();
    let mut coast = toks.get(last + 1).is_some_and(|t| t.is_any(&COAST));
    let mut of_at = usize::MAX;
    let mut k = first;
    while k > 0 {
        k -= 1;
        let word = toks[k].text.as_str();
        if word == "the" || PART.contains(&word) {
            continue;
        } else if word == "of" {
            of_at = k;
        } else if let Some((ns, ew, adjective)) = direction(word) {
            // "North of X" lies outside X; "the north of X" and "north coast of X" lie inside it.
            let the_before = k > 0 && toks[k - 1].text == "the" && !(k > 1 && toks[k - 2].text == "to");
            if of_at == k + 1 && !adjective && !coast && !the_before {
                m.relative = true;
            } else {
                m.ns = (m.ns + ns).clamp(-1, 1);
                m.ew = (m.ew + ew).clamp(-1, 1);
            }
        } else if CENTRAL.contains(&word) {
            m.central = true;
        } else if COAST.contains(&word) {
            coast = true;
        } else if word == "off" || word == "offshore" {
            m.offshore = true;
        } else if NEAR.contains(&word) {
            m.near = true;
        } else if word == "to" && k > 0 && toks[k - 1].is_any(&["close", "next"]) {
            m.near = true;
            k -= 1;
        } else {
            if m.relative {
                // "200 km to the east of X" has one more word between the unit and the direction.
                let unit_at = if word == "to" && k > 0 { k - 1 } else { k };
                m.km = distance_before(raw, toks, unit_at);
            }
            break;
        }
    }
    m
}

/// The distance in km when the words ending at `k` are a number and a unit, else 0.
fn distance_before(raw: &str, toks: &[Token], k: usize) -> f64 {
    let Some((_, per_unit)) = UNITS.iter().find(|(unit, _)| toks[k].text == *unit) else { return 0.0 };
    if k == 0 || !toks[k - 1].is_number() {
        return 0.0;
    }
    let number = &toks[k - 1];
    let mut value = decimal_value(slice(raw, number.start, number.end));
    // "1,200 km" arrives as two numbers.
    if k >= 2 && toks[k - 2].is_number() && number.text.len() == 3 && slice(raw, toks[k - 2].end, number.start) == "," {
        value += 1000.0 * decimal_value(&toks[k - 2].text);
    }
    (value * per_unit).clamp(0.0, MAX_RADIUS_KM)
}

/// True when the answer gives a latitude or longitude as a number, in digits or words.
fn numeric_coordinates(raw: &str, toks: &[Token], named: &[bool]) -> bool {
    let numberish = |t: &Token| t.is_number() || NUMBER_WORDS.contains(&t.text.as_str());
    let any_number = toks.iter().any(numberish);
    let decimal = |t: &Token| slice(raw, t.start, t.end).contains('.');
    let signed = |t: &Token| {
        let mut before = slice(raw, 0, t.start).chars().rev();
        matches!(before.next(), Some('-' | '+' | '\u{2212}')) && before.next().is_none_or(|c| !c.is_alphanumeric())
    };
    for (i, t) in toks.iter().enumerate() {
        let word = t.text.as_str();
        let next = toks.get(i + 1);
        if glued_to_compass(word) || (COORDINATE_WORDS.contains(&word) && any_number) {
            return true;
        }
        if is_ordinal(word) && next.is_some_and(|n| n.is_any(&["parallel", "meridian"])) {
            return true;
        }
        let Some(next) = next else { continue };
        if numberish(t) {
            let of_follows = toks.get(i + 2).is_some_and(|a| a.text == "of");
            let compass = COMPASS.contains(&next.text.as_str()) && !named[i + 1] && !of_follows;
            if DEGREE.contains(&next.text.as_str()) || compass {
                return true;
            }
        }
        if word.len() == 1 && COMPASS.contains(&word) && !named[i] && next.is_number() {
            return true;
        }
        if t.is_number() && next.is_number() {
            // Two bare numbers are a pair of coordinates when one is signed or decimal, or nothing else is said.
            let gap = slice(raw, t.end, next.start);
            let plain_gap = gap.chars().all(|c| c.is_whitespace() || ",;/+-\u{2212}".contains(c));
            let spaced = gap.chars().any(|c| c.is_whitespace() || c == ',' || c == ';');
            let marked = signed(t) || (signed(next) && spaced) || decimal(t) || decimal(next) || toks.len() == 2;
            if plain_gap && marked {
                return true;
            }
        }
    }
    false
}

/// "42n" or "w123": a number with a compass letter attached.
fn glued_to_compass(word: &str) -> bool {
    let compass = |b: u8| matches!(b, b'n' | b's' | b'e' | b'w');
    let digits = |s: &[u8]| !s.is_empty() && s.iter().all(u8::is_ascii_digit);
    match word.as_bytes() {
        [head @ .., last] if compass(*last) => digits(head),
        [first, tail @ ..] if compass(*first) => digits(tail),
        _ => false,
    }
}

fn is_ordinal(word: &str) -> bool {
    ["st", "nd", "rd", "th"].iter().any(|end| {
        word.strip_suffix(end).is_some_and(|head| !head.is_empty() && head.bytes().all(|b| b.is_ascii_digit()))
    })
}

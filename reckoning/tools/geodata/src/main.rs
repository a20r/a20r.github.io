//! Builds data/world.bin from Natural Earth GeoJSON. Usage: geodata <cache dir> <output file>

use reckoning_core::geo;
use reckoning_world::geodata::{decode, edge, encode, Country, Place, Poly, Ring, World, CONTINENTS, NO_COUNTRY};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// 0.001 degrees is about 111 m, well below the accuracy of 1:50m linework.
const QUANT: i32 = 1000;
const MIN_LAKE_KM2: f64 = 4000.0;
const MIN_PLACE_POP: f64 = 100_000.0;

/// Natural Earth long names that read oddly in a sentence.
const NAME_OVERRIDES: [(&str, &str); 10] = [
    ("RUS", "Russia"),
    ("KOR", "South Korea"),
    ("PRK", "North Korea"),
    ("LAO", "Laos"),
    ("BRN", "Brunei"),
    ("CZE", "Czechia"),
    ("CPV", "Cabo Verde"),
    ("FLK", "Falkland Islands"),
    ("HMD", "Heard Island and McDonald Islands"),
    ("SWZ", "Eswatini"),
];

/// Place names that Natural Earth misspells.
const PLACE_NAME_FIXES: [(&str, &str); 1] = [("Shenyeng", "Shenyang")];

/// Natural Earth names carry stray double spaces and invisible marks; the page shows names as they are stored.
fn clean_name(raw: &str) -> String {
    let visible: String = raw.chars().filter(|c| !matches!(c, '\u{200B}'..='\u{200F}' | '\u{FEFF}')).collect();
    let name = visible.split_whitespace().collect::<Vec<&str>>().join(" ");
    PLACE_NAME_FIXES.iter().find(|f| f.0 == name).map(|f| f.1.to_string()).unwrap_or(name)
}

/// Places use a few country codes that differ from the countries layer.
const PLACE_A3_ALIASES: [(&str, &str); 1] = [("SSD", "SDS")];

fn load(dir: &str, name: &str) -> Vec<Value> {
    let path = format!("{dir}/{name}.geojson");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {path}: {e}"));
    let mut json: Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("cannot parse {path}: {e}"));
    match json["features"].take() {
        Value::Array(features) => features,
        _ => panic!("{path} has no features"),
    }
}

fn q(v: &Value) -> i32 {
    (v.as_f64().expect("coordinate") * QUANT as f64).round() as i32
}

/// Returns the polygons of a feature as quantized rings without closing or repeated points.
fn polygons(geometry: &Value) -> Vec<Vec<Vec<[i32; 2]>>> {
    let polys: Vec<&Value> = match geometry["type"].as_str() {
        Some("Polygon") => vec![&geometry["coordinates"]],
        Some("MultiPolygon") => geometry["coordinates"].as_array().unwrap().iter().collect(),
        other => panic!("unexpected geometry {other:?}"),
    };
    let mut out = Vec::new();
    for poly in polys {
        let mut rings = Vec::new();
        for (i, ring) in poly.as_array().unwrap().iter().enumerate() {
            let mut pts: Vec<[i32; 2]> = Vec::new();
            for p in ring.as_array().unwrap() {
                let p = [q(&p[0]), q(&p[1])];
                if pts.last() != Some(&p) {
                    pts.push(p);
                }
            }
            while pts.len() > 1 && pts.first() == pts.last() {
                pts.pop();
            }
            if pts.len() >= 3 && area2(&pts) != 0 {
                rings.push(pts);
            } else if i == 0 {
                break;
            }
        }
        if !rings.is_empty() {
            out.push(rings);
        }
    }
    out
}

fn area2(pts: &[[i32; 2]]) -> i64 {
    let n = pts.len();
    (0..n).map(|i| pts[i][0] as i64 * pts[(i + 1) % n][1] as i64 - pts[(i + 1) % n][0] as i64 * pts[i][1] as i64).sum()
}

fn area_km2(rings: &[Vec<[i32; 2]>]) -> f64 {
    let lat = rings[0].iter().map(|p| p[1] as f64).sum::<f64>() / rings[0].len() as f64 / QUANT as f64;
    let deg2: f64 = rings
        .iter()
        .enumerate()
        .map(|(i, r)| (area2(r).abs() as f64 / 2.0) * if i == 0 { 1.0 } else { -1.0 })
        .sum::<f64>()
        / (QUANT as f64 * QUANT as f64);
    deg2 * 111.195 * 111.195 * lat.to_radians().cos()
}

fn edge_key(a: [i32; 2], b: [i32; 2]) -> ([i32; 2], [i32; 2]) {
    if a <= b {
        (a, b)
    } else {
        (b, a)
    }
}

fn is_seam(a: [i32; 2], b: [i32; 2]) -> bool {
    let on_antimeridian = a[0].abs() == 180 * QUANT && b[0].abs() == 180 * QUANT;
    let at_pole = a[1].abs() > 89 * QUANT && b[1].abs() > 89 * QUANT && a[1] == b[1];
    on_antimeridian || at_pole
}

fn runs(classes: &[u8]) -> Vec<(u8, u32)> {
    let mut out: Vec<(u8, u32)> = Vec::new();
    for &c in classes {
        match out.last_mut() {
            Some((last, n)) if *last == c => *n += 1,
            _ => out.push((c, 1)),
        }
    }
    out
}

fn s<'a>(props: &'a Value, key: &str) -> &'a str {
    props[key].as_str().unwrap_or("")
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: geodata <cache dir> <output file>");
        std::process::exit(2);
    }
    let (dir, out_path) = (&args[1], &args[2]);

    // Countries, sorted by name so indices are stable when Natural Earth reorders features.
    let mut features = load(dir, "ne_50m_admin_0_countries");
    features.sort_by(|a, b| s(&a["properties"], "ADM0_A3").cmp(s(&b["properties"], "ADM0_A3")));
    let mut world = World { quant: QUANT, ..Default::default() };
    let mut by_a3: HashMap<String, u16> = HashMap::new();
    for (ci, f) in features.iter().enumerate() {
        let p = &f["properties"];
        let a3 = s(p, "ADM0_A3");
        let name = NAME_OVERRIDES.iter().find(|o| o.0 == a3).map(|o| o.1).unwrap_or(s(p, "NAME_LONG"));
        let iso2 = match s(p, "ISO_A2_EH") {
            code if code.len() == 2 && code != "-9" => code,
            _ => "--",
        };
        let continent = CONTINENTS.iter().position(|c| *c == s(p, "CONTINENT")).unwrap_or(CONTINENTS.len() - 1);
        by_a3.insert(a3.to_string(), ci as u16);
        world.countries.push(Country {
            name: name.to_string(),
            a3: a3.as_bytes().try_into().expect("three letter code"),
            iso2: iso2.as_bytes().try_into().unwrap(),
            continent: continent as u8,
            label: [q(&p["LABEL_X"]), q(&p["LABEL_Y"])],
            polys: 0..0,
        });
        for rings in polygons(&f["geometry"]) {
            let rings = rings.into_iter().map(|pts| Ring { pts, runs: vec![] }).collect();
            world.polys.push(Poly { owner: ci as u16, rings, bbox: [0; 4] });
        }
    }

    // An edge used by two countries is a border and is drawn once; an edge used once is coast.
    let mut uses: HashMap<([i32; 2], [i32; 2]), u32> = HashMap::new();
    for poly in &world.polys {
        for ring in &poly.rings {
            for i in 0..ring.pts.len() {
                *uses.entry(edge_key(ring.pts[i], ring.pts[(i + 1) % ring.pts.len()])).or_insert(0) += 1;
            }
        }
    }
    let mut drawn: HashSet<([i32; 2], [i32; 2])> = HashSet::new();
    let mut counts = [0usize; 4];
    let mut odd = 0;
    for poly in &mut world.polys {
        for ring in &mut poly.rings {
            let n = ring.pts.len();
            let classes: Vec<u8> = (0..n)
                .map(|i| {
                    let (a, b) = (ring.pts[i], ring.pts[(i + 1) % n]);
                    let key = edge_key(a, b);
                    let count = uses[&key];
                    let class = if is_seam(a, b) {
                        edge::HIDDEN
                    } else if count == 1 {
                        edge::COAST
                    } else if drawn.insert(key) {
                        edge::BORDER
                    } else {
                        edge::HIDDEN
                    };
                    if count > 2 {
                        odd += 1;
                    }
                    counts[class as usize] += 1;
                    class
                })
                .collect();
            ring.runs = runs(&classes);
        }
    }

    // Large lakes are drawn over the land; small ones are not worth their bytes.
    let mut lakes = 0;
    for f in load(dir, "ne_50m_lakes") {
        for rings in polygons(&f["geometry"]) {
            if area_km2(&rings) >= MIN_LAKE_KM2 {
                lakes += 1;
                let rings =
                    rings.into_iter().map(|pts| Ring { runs: vec![(edge::LAKE, pts.len() as u32)], pts }).collect();
                world.polys.push(Poly { owner: NO_COUNTRY, rings, bbox: [0; 4] });
            }
        }
    }

    // Round-trip now so bounding boxes and country ranges exist for the place lookup.
    let mut world = decode(&encode(&world)).expect("round trip");

    let mut unmatched = Vec::new();
    for f in load(dir, "ne_10m_populated_places_simple") {
        let p = &f["properties"];
        let capital = p["adm0cap"].as_f64() == Some(1.0);
        let pop = p["pop_max"].as_f64().unwrap_or(0.0);
        if !(capital || pop >= MIN_PLACE_POP || p["scalerank"].as_f64().unwrap_or(99.0) <= 3.0) {
            continue;
        }
        let (lon, lat) = (p["longitude"].as_f64().unwrap(), p["latitude"].as_f64().unwrap());
        let a3 = s(p, "adm0_a3");
        let a3 = PLACE_A3_ALIASES.iter().find(|a| a.0 == a3).map(|a| a.1).unwrap_or(a3);
        let country = by_a3.get(a3).copied().or_else(|| geo::country_at(&world, lat, lon)).unwrap_or(NO_COUNTRY);
        if country == NO_COUNTRY {
            unmatched.push(format!("{} ({})", s(p, "name"), s(p, "adm0name")));
        }
        world.places.push(Place {
            name: clean_name(s(p, "name")),
            country,
            pos: [(lon * QUANT as f64).round() as i32, (lat * QUANT as f64).round() as i32],
            pop_thousands: (pop / 1000.0).round() as u32,
            capital,
        });
    }
    world.places.sort_by(|a, b| b.pop_thousands.cmp(&a.pop_thousands).then(a.name.cmp(&b.name)));

    let bytes = encode(&world);
    let check = decode(&bytes).expect("output decodes");
    assert!(check == world, "output does not round-trip");
    std::fs::write(out_path, &bytes).unwrap_or_else(|e| panic!("cannot write {out_path}: {e}"));

    let pts: usize = world.polys.iter().flat_map(|p| &p.rings).map(|r| r.pts.len()).sum();
    println!("wrote {out_path}: {} bytes", bytes.len());
    println!(
        "  countries {}, polygons {}, ring points {}, lakes {lakes}, places {}",
        world.countries.len(),
        world.polys.len(),
        pts,
        world.places.len()
    );
    println!("  edges: coast {}, border {}, hidden {}, used more than twice {odd}", counts[0], counts[1], counts[2]);
    let places_bytes = bytes.len() - encode(&World { places: vec![], ..world.clone() }).len();
    println!("  bytes: geometry and countries {}, places {places_bytes}", bytes.len() - places_bytes);
    println!(
        "  places without a country: {}",
        if unmatched.is_empty() { "none".to_string() } else { unmatched.join(", ") }
    );
}

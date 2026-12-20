//! Coarser copies of the world rings for small-scale views, where full detail only adds noise and triangles.
//! A border is simplified the same way from both sides, so no gap opens between neighbouring countries.

use reckoning_world::geodata::{Poly, Ring, World};
use std::collections::HashMap;

type P = [i32; 2];

/// The distinct neighbours a vertex has across all rings. A third one makes it a junction that must stay.
#[derive(Default)]
struct Node {
    near: [Option<P>; 2],
    junction: bool,
}

impl Node {
    fn add(&mut self, p: P) {
        if self.near.contains(&Some(p)) {
            return;
        }
        match self.near.iter_mut().find(|slot| slot.is_none()) {
            Some(slot) => *slot = Some(p),
            None => self.junction = true,
        }
    }
}

/// Distance in degrees of arc from `p` to the segment `a` to `b`, with longitude scaled at the segment's latitude.
fn offset(p: P, a: P, b: P, quant: f64) -> f64 {
    let squeeze = ((a[1] + b[1]) as f64 / 2.0 / quant).to_radians().cos().max(0.01);
    let to = |v: P| [(v[0] - a[0]) as f64 / quant * squeeze, (v[1] - a[1]) as f64 / quant];
    let (d, v) = (to(b), to(p));
    let len2 = d[0] * d[0] + d[1] * d[1];
    let t = if len2 > 0.0 { ((v[0] * d[0] + v[1] * d[1]) / len2).clamp(0.0, 1.0) } else { 0.0 };
    (v[0] - d[0] * t).hypot(v[1] - d[1] * t)
}

/// Douglas-Peucker between two kept vertices. Ties go to the smaller point, so both directions agree.
fn keep_between(pts: &[P], at: impl Fn(usize) -> usize, len: usize, tol: f64, quant: f64, keep: &mut [bool]) {
    let mut stack = vec![(0usize, len)];
    while let Some((lo, hi)) = stack.pop() {
        // The chord is taken in a fixed order so that both sides of a border compute the very same numbers.
        let (a, b) = (pts[at(lo)].min(pts[at(hi)]), pts[at(lo)].max(pts[at(hi)]));
        let mut worst: Option<(f64, P, usize)> = None;
        for k in lo + 1..hi {
            let p = pts[at(k)];
            let d = offset(p, a, b, quant);
            if worst.map_or(true, |(wd, wp, _)| d > wd || (d == wd && p < wp)) {
                worst = Some((d, p, k));
            }
        }
        if let Some((d, _, k)) = worst {
            if d > tol {
                keep[at(k)] = true;
                stack.push((lo, k));
                stack.push((k, hi));
            }
        }
    }
}

fn simplify_ring(ring: &Ring, nodes: &HashMap<P, Node>, tol: f64, quant: i32) -> Option<Ring> {
    let n = ring.pts.len();
    if n < 3 {
        return None;
    }
    let mut class = Vec::with_capacity(n);
    for &(c, len) in &ring.runs {
        class.extend(std::iter::repeat(c).take(len as usize));
    }
    let seam = |p: P| p[0].abs() == 180 * quant || p[1].abs() == 90 * quant;
    let mut keep: Vec<bool> = (0..n)
        .map(|i| nodes[&ring.pts[i]].junction || class[i] != class[(i + n - 1) % n] || seam(ring.pts[i]))
        .collect();
    // A ring with fewer than two fixed vertices gets anchors that do not depend on where the ring starts.
    if keep.iter().filter(|&&k| k).count() < 2 {
        let first = match keep.iter().position(|&k| k) {
            Some(i) => i,
            None => (0..n).min_by_key(|&i| ring.pts[i]).unwrap(),
        };
        let from = ring.pts[first];
        let far = |i: usize| {
            let p = ring.pts[i];
            let (dx, dy) = ((p[0] - from[0]) as i64, (p[1] - from[1]) as i64);
            (dx * dx + dy * dy, std::cmp::Reverse(p))
        };
        keep[first] = true;
        keep[(0..n).max_by_key(|&i| far(i)).unwrap()] = true;
    }
    let fixed: Vec<usize> = (0..n).filter(|&i| keep[i]).collect();
    for (k, &start) in fixed.iter().enumerate() {
        let end = fixed[(k + 1) % fixed.len()];
        let len = (end + n - start - 1) % n + 1;
        keep_between(&ring.pts, |i| (start + i) % n, len, tol, quant as f64, &mut keep);
    }
    let kept: Vec<usize> = (0..n).filter(|&i| keep[i]).collect();
    if kept.len() < 3 {
        return None;
    }
    let mut runs: Vec<(u8, u32)> = Vec::new();
    for &i in &kept {
        match runs.last_mut() {
            Some(last) if last.0 == class[i] => last.1 += 1,
            _ => runs.push((class[i], 1)),
        }
    }
    Some(Ring { pts: kept.iter().map(|&i| ring.pts[i]).collect(), runs })
}

/// A copy of `world` whose rings stay within about `tol_deg` degrees of arc of the originals.
/// Rings that shrink to nothing are dropped. Places are not copied, because the renderer does not use them.
pub fn simplify(world: &World, tol_deg: f64) -> World {
    let mut nodes: HashMap<P, Node> = HashMap::new();
    for ring in world.polys.iter().flat_map(|p| &p.rings) {
        let n = ring.pts.len();
        for i in 0..n {
            let node = nodes.entry(ring.pts[i]).or_default();
            node.add(ring.pts[(i + n - 1) % n]);
            node.add(ring.pts[(i + 1) % n]);
        }
    }
    let mut countries = world.countries.clone();
    for c in &mut countries {
        c.polys = 0..0;
    }
    let mut polys: Vec<Poly> = Vec::new();
    for poly in &world.polys {
        let mut rings = Vec::new();
        for (i, ring) in poly.rings.iter().enumerate() {
            match simplify_ring(ring, &nodes, tol_deg, world.quant) {
                Some(r) => rings.push(r),
                // Without its outline a polygon is gone, holes and all.
                None if i == 0 => break,
                None => {}
            }
        }
        if rings.is_empty() {
            continue;
        }
        let mut bbox = [i32::MAX, i32::MAX, i32::MIN, i32::MIN];
        for p in rings.iter().flat_map(|r| &r.pts) {
            bbox = [bbox[0].min(p[0]), bbox[1].min(p[1]), bbox[2].max(p[0]), bbox[3].max(p[1])];
        }
        if let Some(c) = countries.get_mut(poly.owner as usize) {
            if c.polys.is_empty() {
                c.polys.start = polys.len() as u32;
            }
            c.polys.end = polys.len() as u32 + 1;
        }
        polys.push(Poly { owner: poly.owner, rings, bbox });
    }
    World { quant: world.quant, countries, polys, places: Vec::new() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reckoning_world::geodata::{decode, edge, Country};
    use std::collections::HashSet;

    fn shipped() -> World {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../data/world.bin");
        decode(&std::fs::read(path).expect("run ./build.sh data first")).unwrap()
    }

    fn edges(world: &World, classes: &[u8]) -> Vec<(P, P)> {
        let mut out = Vec::new();
        for ring in world.polys.iter().flat_map(|p| &p.rings) {
            let n = ring.pts.len();
            let mut i = 0;
            for &(c, len) in &ring.runs {
                for k in i..i + len as usize {
                    if classes.contains(&c) {
                        out.push((ring.pts[k], ring.pts[(k + 1) % n]));
                    }
                }
                i += len as usize;
            }
        }
        out
    }

    fn country(name: &str) -> Country {
        Country { name: name.into(), a3: *b"XXX", iso2: *b"XX", continent: 0, label: [0, 0], polys: 0..0 }
    }

    #[test]
    fn a_shared_wiggly_border_is_simplified_alike_from_both_sides() {
        // Two countries share a border with small wiggles and one large bend.
        let mut border: Vec<P> = (0..=40).map(|i| [10_000 + if i % 2 == 0 { 0 } else { 20 }, i * 250]).collect();
        border[20] = [12_000, 5_000];
        let mut west = vec![[0, 10_000], [0, 0]];
        west.extend(border.iter().copied());
        let mut east = vec![[20_000, 0], [20_000, 10_000]];
        east.extend(border.iter().rev().copied());
        let ring = |pts: Vec<P>, class: u8| Ring {
            runs: vec![(edge::COAST, 2), (class, pts.len() as u32 - 3), (edge::COAST, 1)],
            pts,
        };
        let world = World {
            quant: 1000,
            countries: vec![country("West"), country("East")],
            polys: vec![
                Poly { owner: 0, rings: vec![ring(west, edge::BORDER)], bbox: [0; 4] },
                Poly { owner: 1, rings: vec![ring(east, edge::HIDDEN)], bbox: [0; 4] },
            ],
            places: vec![],
        };
        let coarse = simplify(&world, 0.1);
        let (a, b) = (&coarse.polys[0].rings[0], &coarse.polys[1].rings[0]);
        // Corners, both ends of the border and the bend survive. The wiggles do not.
        for p in [[0, 10_000], [0, 0], [10_000, 0], [12_000, 5_000], [10_000, 10_000]] {
            assert!(a.pts.contains(&p), "{p:?} is missing");
        }
        assert!(a.pts.len() <= 7 && a.pts.len() == b.pts.len(), "{:?}", a.pts);
        assert_eq!(a.runs.iter().map(|r| r.0).collect::<Vec<_>>(), [edge::COAST, edge::BORDER, edge::COAST]);
        let hidden: HashSet<(P, P)> = edges(&coarse, &[edge::HIDDEN]).into_iter().collect();
        let borders = edges(&coarse, &[edge::BORDER]);
        assert_eq!(borders.len(), hidden.len());
        for (p, q) in borders {
            assert!(hidden.contains(&(q, p)));
        }
        assert_eq!(coarse.countries[1].polys, 1..2);
    }

    #[test]
    fn tiny_rings_vanish_and_detail_within_tolerance_goes() {
        let island = |cx: i32, r: i32| Ring {
            pts: (0..12)
                .map(|i| {
                    let t = i as f64 * std::f64::consts::PI / 6.0;
                    [cx + (r as f64 * t.cos()) as i32, (r as f64 * t.sin()) as i32]
                })
                .collect(),
            runs: vec![(edge::COAST, 12)],
        };
        let world = World {
            quant: 1000,
            countries: vec![country("Isles")],
            polys: vec![
                Poly { owner: 0, rings: vec![island(0, 20)], bbox: [0; 4] },
                Poly { owner: 0, rings: vec![island(5_000, 2_000), island(5_000, 30)], bbox: [0; 4] },
            ],
            places: vec![],
        };
        let coarse = simplify(&world, 0.1);
        assert_eq!(coarse.polys.len(), 1, "the 2 km island is gone");
        assert_eq!(coarse.polys[0].rings.len(), 1, "the tiny hole is gone");
        let n = coarse.polys[0].rings[0].pts.len();
        assert!((6..=12).contains(&n), "a 200 km island keeps its shape: {n}");
        assert_eq!(coarse.polys[0].bbox, [3_000, -2_000, 7_000, 2_000]);
        assert_eq!(coarse.countries[0].polys, 0..1);
    }

    #[test]
    fn shipped_borders_stay_shared_at_every_level() {
        let world = shipped();
        let full = world.polys.iter().flat_map(|p| &p.rings).map(|r| r.pts.len()).sum::<usize>();
        let all: HashSet<(P, P)> = edges(&world, &[edge::BORDER, edge::HIDDEN]).into_iter().collect();
        assert!(
            edges(&world, &[edge::BORDER]).iter().all(|&(p, q)| all.contains(&(q, p))),
            "source borders are paired"
        );
        for (tol, most) in [(0.1, 0.25), (0.03, 0.6)] {
            let coarse = simplify(&world, tol);
            // A border keeps its twin unless the neighbour was a speck that vanished, such as Monaco at world scale.
            let all: HashSet<(P, P)> = edges(&coarse, &[edge::BORDER, edge::HIDDEN]).into_iter().collect();
            let lonely: Vec<(P, P)> =
                edges(&coarse, &[edge::BORDER]).into_iter().filter(|&(p, q)| !all.contains(&(q, p))).collect();
            assert!(lonely.len() <= 5, "{} borders lost their twin at {tol}", lonely.len());
            for (p, q) in lonely {
                assert!(((p[0] - q[0]) as f64).hypot((p[1] - q[1]) as f64) < 5.0 * tol * 1000.0, "{p:?} {q:?}");
            }
            let pts = coarse.polys.iter().flat_map(|p| &p.rings).map(|r| r.pts.len()).sum::<usize>();
            assert!((pts as f64) < full as f64 * most, "{tol}: {pts} of {full} points left");
            for poly in &coarse.polys {
                assert!(poly.rings.iter().all(|r| r.pts.len() >= 3));
                assert!(poly.rings.iter().all(|r| r.runs.iter().map(|x| x.1 as usize).sum::<usize>() == r.pts.len()));
            }
            // Countries that are large enough to see keep their land. Specks such as atolls may go.
            for a3 in [b"RUS", b"BRA", b"AUS", b"FRA", b"JPN", b"USA", b"CHN", b"LSO", b"ISL"] {
                let c = coarse.countries.iter().find(|c| &c.a3 == a3).expect("country code");
                assert!(!c.polys.is_empty(), "{} vanished at {tol}", c.name);
            }
        }
    }
}

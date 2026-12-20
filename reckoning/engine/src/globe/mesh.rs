//! Turns world rings into sphere geometry: filled triangles and line segments.

use super::camera::{great_circle, V3};
use earcut::{Earcut, Refiner};
use reckoning_world::geodata::{World, NO_COUNTRY};
use reckoning_world::sphere::{from_xyz, to_xyz};
use std::collections::HashMap;

#[derive(Default)]
pub struct LandMesh {
    /// xyz on the unit sphere.
    pub positions: Vec<f32>,
    /// Triangles wound counter-clockwise when seen from outside the sphere.
    pub indices: Vec<u32>,
    /// Per country: first index and index count.
    pub country_ranges: Vec<(u32, u32)>,
    pub lake_range: (u32, u32),
}

struct Subdivider {
    pts: Vec<[f32; 2]>,
    mids: HashMap<(u32, u32), u32>,
    max_edge: f32,
}

impl Subdivider {
    fn len(&self, a: u32, b: u32) -> f32 {
        let (p, q) = (self.pts[a as usize], self.pts[b as usize]);
        (p[0] - q[0]).abs().max((p[1] - q[1]).abs())
    }

    /// Midpoints are cached per edge so both triangles on an edge split it at the same vertex.
    fn mid(&mut self, a: u32, b: u32) -> u32 {
        let key = (a.min(b), a.max(b));
        if let Some(&m) = self.mids.get(&key) {
            return m;
        }
        let (p, q) = (self.pts[a as usize], self.pts[b as usize]);
        self.pts.push([(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5]);
        let m = self.pts.len() as u32 - 1;
        self.mids.insert(key, m);
        m
    }

    /// Longest-edge bisection: an edge is split if and only if it is too long, so no cracks open.
    fn split(&mut self, a: u32, b: u32, c: u32, out: &mut Vec<u32>) {
        let (ab, bc, ca) = (self.len(a, b), self.len(b, c), self.len(c, a));
        let longest = ab.max(bc).max(ca);
        if longest <= self.max_edge {
            out.extend_from_slice(&[a, b, c]);
        } else if ab == longest {
            let m = self.mid(a, b);
            self.split(a, m, c, out);
            self.split(m, b, c, out);
        } else if bc == longest {
            let m = self.mid(b, c);
            self.split(a, b, m, out);
            self.split(a, m, c, out);
        } else {
            let m = self.mid(c, a);
            self.split(a, b, m, out);
            self.split(m, b, c, out);
        }
    }
}

/// Triangulates in the lon/lat plane, then splits edges longer than `max_edge_deg`
/// because flat triangles sag below the sphere.
pub fn build_land(world: &World, max_edge_deg: f32) -> LandMesh {
    let mut mesh = LandMesh { country_ranges: vec![(0, 0); world.countries.len()], ..Default::default() };
    let mut earcut = Earcut::new();
    let mut refiner = Refiner::new();
    let mut tris: Vec<u32> = Vec::new();
    let mut sub = Subdivider { pts: Vec::new(), mids: HashMap::new(), max_edge: max_edge_deg };
    let mut local: Vec<u32> = Vec::new();
    for poly in &world.polys {
        sub.pts.clear();
        sub.mids.clear();
        let mut holes: Vec<u32> = Vec::new();
        for (i, ring) in poly.rings.iter().enumerate() {
            if i > 0 {
                holes.push(sub.pts.len() as u32);
            }
            sub.pts.extend(ring.pts.iter().map(|p| [world.deg(p[0]) as f32, world.deg(p[1]) as f32]));
        }
        tris.clear();
        earcut.earcut(sub.pts.iter().copied(), &holes, &mut tris);
        // Delaunay flips remove most cross-country slivers, which cuts the subdivided size by a fifth.
        refiner.refine(&mut tris, &sub.pts);
        local.clear();
        for t in tris.chunks_exact(3) {
            let (a, b, c) = (sub.pts[t[0] as usize], sub.pts[t[1] as usize], sub.pts[t[2] as usize]);
            let area2 = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
            // The lon/lat plane has the same handedness as the sphere seen from outside.
            if area2 >= 0.0 {
                sub.split(t[0], t[1], t[2], &mut local);
            } else {
                sub.split(t[0], t[2], t[1], &mut local);
            }
        }
        let base = (mesh.positions.len() / 3) as u32;
        let first = mesh.indices.len() as u32;
        for p in &sub.pts {
            mesh.positions.extend_from_slice(&to_xyz(p[1] as f64, p[0] as f64));
        }
        mesh.indices.extend(local.iter().map(|i| base + i));
        let count = local.len() as u32;
        let range = match poly.owner {
            NO_COUNTRY => &mut mesh.lake_range,
            owner => &mut mesh.country_ranges[owner as usize],
        };
        // Polygons are sorted by owner, so each owner's triangles are contiguous.
        if range.1 == 0 {
            range.0 = first;
        }
        range.1 += count;
    }
    mesh
}

/// Line segments (xyz pairs) for every edge of the given class, densified like the fill.
pub fn build_lines(world: &World, class: u8, max_edge_deg: f32) -> Vec<f32> {
    let mut out = Vec::new();
    for poly in &world.polys {
        for ring in &poly.rings {
            let n = ring.pts.len();
            let mut i = 0;
            for &(c, len) in &ring.runs {
                for k in i..i + len as usize {
                    if c == class {
                        let (a, b) = (ring.pts[k], ring.pts[(k + 1) % n]);
                        let a = [world.deg(a[0]) as f32, world.deg(a[1]) as f32];
                        let b = [world.deg(b[0]) as f32, world.deg(b[1]) as f32];
                        let steps =
                            ((a[0] - b[0]).abs().max((a[1] - b[1]).abs()) / max_edge_deg).ceil().max(1.0) as u32;
                        for s in 0..steps {
                            for t in [s as f32 / steps as f32, (s + 1) as f32 / steps as f32] {
                                let p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                                out.extend_from_slice(&to_xyz(p[1] as f64, p[0] as f64));
                            }
                        }
                    }
                }
                i += len as usize;
            }
        }
    }
    out
}

/// A run of triangles or line instances that share a map cell, with the cone that bounds them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chunk {
    /// First index (triangles) or first instance (lines), and how many.
    pub first: u32,
    pub count: u32,
    pub axis: [f32; 3],
    /// Sine of the cone's angular radius, and the chord that bounds its reach on screen.
    pub sin_r: f32,
    pub reach: f32,
}

fn cell_of(p: [f32; 3], cell_deg: f64) -> u32 {
    let (lat, lon) = from_xyz(p);
    let (rows, cols) = ((180.0 / cell_deg).ceil() as u32, (360.0 / cell_deg).ceil() as u32);
    let row = (((lat + 90.0) / cell_deg) as u32).min(rows - 1);
    let col = (((lon + 180.0) / cell_deg) as u32).min(cols - 1);
    row * cols + col
}

fn centroid(pts: &[[f32; 3]]) -> [f32; 3] {
    let mut c = [0.0f32; 3];
    for p in pts {
        c = [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
    }
    c
}

/// Groups items by the map cell of their centroid. `keys` is (cell, item) and comes back sorted.
/// `points` returns the corners of an item, of which the first `n` are used.
fn chunk_runs(keys: &mut [(u32, u32)], per_item: u32, points: impl Fn(u32) -> ([[f32; 3]; 3], usize)) -> Vec<Chunk> {
    keys.sort_unstable();
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < keys.len() {
        let mut end = start;
        let mut sum = [0.0f64; 3];
        while end < keys.len() && keys[end].0 == keys[start].0 {
            let (pts, n) = points(keys[end].1);
            for p in &pts[..n] {
                sum = [sum[0] + p[0] as f64, sum[1] + p[1] as f64, sum[2] + p[2] as f64];
            }
            end += 1;
        }
        let len = (sum[0] * sum[0] + sum[1] * sum[1] + sum[2] * sum[2]).sqrt().max(1e-12);
        let axis = [sum[0] / len, sum[1] / len, sum[2] / len];
        let mut min_cos = 1.0f64;
        for key in &keys[start..end] {
            let (pts, n) = points(key.1);
            for p in &pts[..n] {
                min_cos = min_cos.min(axis[0] * p[0] as f64 + axis[1] * p[1] as f64 + axis[2] * p[2] as f64);
            }
        }
        // A small pad keeps float rounding from culling geometry that sits exactly on the cone.
        let r = min_cos.clamp(-1.0, 1.0).acos() + 0.002;
        chunks.push(Chunk {
            first: start as u32 * per_item,
            count: (end - start) as u32 * per_item,
            axis: axis.map(|v| v as f32),
            sin_r: r.min(std::f64::consts::FRAC_PI_2).sin() as f32,
            reach: (2.0 * (r / 2.0).sin()) as f32,
        });
        start = end;
    }
    chunks
}

/// Reorders triangles so that each map cell is one contiguous index range that can be culled as a whole.
pub fn bucket_triangles(positions: &[f32], indices: &[u32], cell_deg: f64) -> (Vec<u32>, Vec<Chunk>) {
    let p = |i: u32| -> [f32; 3] { positions[i as usize * 3..][..3].try_into().unwrap() };
    let tri = |t: u32| -> ([[f32; 3]; 3], usize) {
        let t = t as usize * 3;
        ([p(indices[t]), p(indices[t + 1]), p(indices[t + 2])], 3)
    };
    let mut keys: Vec<(u32, u32)> =
        (0..indices.len() as u32 / 3).map(|t| (cell_of(centroid(&tri(t).0), cell_deg), t)).collect();
    let chunks = chunk_runs(&mut keys, 3, tri);
    let mut sorted = Vec::with_capacity(indices.len());
    for &(_, t) in &keys {
        sorted.extend_from_slice(&indices[t as usize * 3..][..3]);
    }
    (sorted, chunks)
}

/// Reorders line segments (six floats each) so that each map cell is one contiguous instance range.
pub fn bucket_segments(segments: &[f32], cell_deg: f64) -> (Vec<f32>, Vec<Chunk>) {
    let seg = |s: u32| -> ([[f32; 3]; 3], usize) {
        let v = &segments[s as usize * 6..][..6];
        ([[v[0], v[1], v[2]], [v[3], v[4], v[5]], [0.0; 3]], 2)
    };
    let mut keys: Vec<(u32, u32)> =
        (0..segments.len() as u32 / 6).map(|s| (cell_of(centroid(&seg(s).0[..2]), cell_deg), s)).collect();
    let chunks = chunk_runs(&mut keys, 1, seg);
    let mut sorted = Vec::with_capacity(segments.len());
    for &(_, s) in &keys {
        sorted.extend_from_slice(&segments[s as usize * 6..][..6]);
    }
    (sorted, chunks)
}

/// What the view can see, for culling chunks: the view axes and the canvas in unit-disc coordinates.
#[derive(Clone, Copy, Debug)]
pub struct Cull {
    pub east: [f32; 3],
    pub north: [f32; 3],
    pub forward: [f32; 3],
    /// x0, x1, y0, y1 of the canvas, y up, in globe radii from the globe centre.
    pub rect: [f32; 4],
}

impl Cull {
    pub fn sees(&self, c: &Chunk) -> bool {
        let d = |a: [f32; 3]| a[0] * c.axis[0] + a[1] * c.axis[1] + a[2] * c.axis[2];
        if d(self.forward) < -c.sin_r {
            return false;
        }
        let (x, y) = (d(self.east), d(self.north));
        x + c.reach >= self.rect[0]
            && x - c.reach <= self.rect[1]
            && y + c.reach >= self.rect[2]
            && y - c.reach <= self.rect[3]
    }
}

/// Appends the (first, count) ranges of visible chunks to `out`, joining ranges closer than `gap` to save draws.
pub fn visible_ranges(chunks: &[Chunk], cull: &Cull, gap: u32, out: &mut Vec<(u32, u32)>) {
    out.clear();
    for c in chunks {
        if !cull.sees(c) {
            continue;
        }
        match out.last_mut() {
            Some(last) if c.first <= last.0 + last.1 + gap => last.1 = c.first + c.count - last.0,
            _ => out.push((c.first, c.count)),
        }
    }
}

/// The three kinds of graticule line, as segments.
#[derive(Default)]
pub struct Graticule {
    /// Meridians that crowd together near the poles and are faded out there.
    pub converging: Vec<f32>,
    /// Parallels and the four meridians that run on to the poles.
    pub steady: Vec<f32>,
    /// The equator and the prime meridian.
    pub major: Vec<f32>,
}

/// Graticule segments every `step` degrees, each line cut into pieces of `seg_deg`.
pub fn graticule(step: i32, seg_deg: f64) -> Graticule {
    let mut g = Graticule::default();
    let push = |out: &mut Vec<f32>, a: (f64, f64), b: (f64, f64)| {
        out.extend_from_slice(&to_xyz(a.0, a.1));
        out.extend_from_slice(&to_xyz(b.0, b.1));
    };
    let n = (180.0 / seg_deg).round() as i32;
    for lon in (-180..180).step_by(step as usize) {
        let out = match lon {
            0 => &mut g.major,
            _ if lon % 90 == 0 => &mut g.steady,
            _ => &mut g.converging,
        };
        for i in 0..n {
            let lat = |k: i32| -90.0 + 180.0 * k as f64 / n as f64;
            push(out, (lat(i), lon as f64), (lat(i + 1), lon as f64));
        }
    }
    for lat in ((-90 + step)..90).step_by(step as usize) {
        let out = if lat == 0 { &mut g.major } else { &mut g.steady };
        for i in 0..2 * n {
            let lon = |k: i32| -180.0 + 360.0 * k as f64 / (2 * n) as f64;
            push(out, (lat as f64, lon(i)), (lat as f64, lon(i + 1)));
        }
    }
    g
}

/// The parallel and the meridian through a point, as segments. The parallel has a vertex on the point itself.
pub fn cross_lines(lat: f64, lon: f64, seg_deg: f64, out: &mut Vec<f32>) {
    let n = (180.0 / seg_deg).round() as i32;
    for i in 0..2 * n {
        let at = |k: i32| lon + 360.0 * k as f64 / (2 * n) as f64;
        out.extend_from_slice(&to_xyz(lat, at(i)));
        out.extend_from_slice(&to_xyz(lat, at(i + 1)));
    }
    for i in 0..n {
        let at = |k: i32| -90.0 + 180.0 * k as f64 / n as f64;
        out.extend_from_slice(&to_xyz(at(i), lon));
        out.extend_from_slice(&to_xyz(at(i + 1), lon));
    }
}

/// The great circle from `a` to `b` as `n` equal segments, in order from `a`.
pub fn arc(a: V3, b: V3, n: u32, out: &mut Vec<f32>) {
    let mut prev = great_circle(a, b, 0.0);
    for i in 1..=n {
        let next = great_circle(a, b, i as f64 / n as f64);
        out.extend(prev.iter().chain(next.iter()).map(|&v| v as f32));
        prev = next;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reckoning_world::geodata::{decode, edge, Country, Poly, Ring};

    fn square_world() -> World {
        let pts = vec![[0, 0], [40_000, 0], [40_000, 40_000], [0, 40_000]];
        let ring = Ring { pts, runs: vec![(edge::COAST, 3), (edge::BORDER, 1)] };
        World {
            quant: 1000,
            countries: vec![Country {
                name: "Square".into(),
                a3: *b"SQR",
                iso2: *b"SQ",
                continent: 0,
                label: [0, 0],
                polys: 0..1,
            }],
            polys: vec![Poly { owner: 0, rings: vec![ring], bbox: [0, 0, 40_000, 40_000] }],
            places: vec![],
        }
    }

    #[test]
    fn subdivision_bounds_edges_and_keeps_winding() {
        let mesh = build_land(&square_world(), 5.0);
        assert_eq!(mesh.country_ranges[0], (0, mesh.indices.len() as u32));
        assert!(mesh.indices.len() / 3 >= 64);
        let p = |i: u32| -> [f32; 3] { mesh.positions[i as usize * 3..][..3].try_into().unwrap() };
        for t in mesh.indices.chunks_exact(3) {
            let (a, b, c) = (p(t[0]), p(t[1]), p(t[2]));
            let (u, v) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
            let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            assert!(n[0] * a[0] + n[1] * a[1] + n[2] * a[2] > 0.0, "triangle faces inward");
            let chord = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
            assert!(chord < 2.0 * (3.6f32).to_radians().sin(), "a 5 degree cell diagonal spans at most 7.1 degrees");
        }
    }

    #[test]
    fn lines_follow_edge_classes() {
        let w = square_world();
        assert_eq!(build_lines(&w, edge::COAST, 5.0).len(), 3 * 8 * 6);
        assert_eq!(build_lines(&w, edge::BORDER, 5.0).len(), 8 * 6);
        assert_eq!(build_lines(&w, edge::LAKE, 5.0).len(), 0);
    }

    #[test]
    fn triangles_cover_every_country_in_the_shipped_data() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../data/world.bin");
        let w = decode(&std::fs::read(path).expect("run ./build.sh data first")).unwrap();
        let mesh = build_land(&w, 5.0);
        let q2 = (w.quant as f64).powi(2);
        for (ci, c) in w.countries.iter().enumerate() {
            let shoelace = |pts: &[[i32; 2]]| -> f64 {
                let n = pts.len();
                (0..n)
                    .map(|i| {
                        pts[i][0] as f64 * pts[(i + 1) % n][1] as f64 - pts[(i + 1) % n][0] as f64 * pts[i][1] as f64
                    })
                    .sum::<f64>()
                    .abs()
                    / 2.0
            };
            let polys = &w.polys[c.polys.start as usize..c.polys.end as usize];
            let rings = polys.iter().flat_map(|p| p.rings.iter().enumerate());
            let ring_area: f64 =
                rings.map(|(i, r)| shoelace(&r.pts) * if i == 0 { 1.0 } else { -1.0 }).sum::<f64>() / q2;
            let (first, count) = mesh.country_ranges[ci];
            let ll = |i: u32| from_xyz(mesh.positions[i as usize * 3..][..3].try_into().unwrap());
            let tri_area: f64 = mesh.indices[first as usize..(first + count) as usize]
                .chunks_exact(3)
                .map(|t| {
                    let (a, b, c) = (ll(t[0]), ll(t[1]), ll(t[2]));
                    // Longitude wraps at the antimeridian after the round trip through xyz.
                    let near =
                        |lon: f64| if (lon - a.1).abs() > 180.0 { lon + 360.0 * (a.1 - lon).signum() } else { lon };
                    ((near(b.1) - a.1) * (c.0 - a.0) - (near(c.1) - a.1) * (b.0 - a.0)).abs() / 2.0
                })
                .sum();
            assert!((tri_area - ring_area).abs() <= ring_area * 0.002 + 1e-6, "{}: {tri_area} vs {ring_area}", c.name);
        }
    }

    fn shipped() -> World {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../data/world.bin");
        decode(&std::fs::read(path).expect("run ./build.sh data first")).unwrap()
    }

    fn cull_at(lat: f64, lon: f64, half: f32) -> Cull {
        let b = crate::globe::camera::View { lat, lon, zoom: 1.0, frame: [0.0; 4] }.basis();
        let f = |v: V3| v.map(|x| x as f32);
        Cull { east: f(b[0]), north: f(b[1]), forward: f(b[2]), rect: [-half, half, -half, half] }
    }

    #[test]
    fn bucketing_keeps_every_triangle_and_bounds_each_chunk() {
        let mesh = build_land(&shipped(), 5.0);
        let (sorted, chunks) = bucket_triangles(&mesh.positions, &mesh.indices, 10.0);
        assert_eq!(sorted.len(), mesh.indices.len());
        let key = |t: &[u32]| {
            let mut k = [t[0], t[1], t[2]];
            k.sort_unstable();
            k
        };
        let (mut a, mut b): (Vec<_>, Vec<_>) =
            (mesh.indices.chunks_exact(3).map(key).collect(), sorted.chunks_exact(3).map(key).collect());
        a.sort_unstable();
        b.sort_unstable();
        assert!(a == b, "bucketing changed the set of triangles");
        let mut next = 0;
        for c in &chunks {
            assert_eq!(c.first, next, "chunks tile the index buffer");
            next += c.count;
            let cos_r = (1.0 - c.sin_r * c.sin_r).sqrt();
            for &i in &sorted[c.first as usize..(c.first + c.count) as usize] {
                let p = &mesh.positions[i as usize * 3..][..3];
                let d = p[0] * c.axis[0] + p[1] * c.axis[1] + p[2] * c.axis[2];
                assert!(d >= cos_r - 1e-4 && c.sin_r < 0.35, "vertex outside its chunk cone");
            }
        }
        assert_eq!(next as usize, sorted.len());
        assert!(chunks.len() > 100 && chunks.len() <= 648);
    }

    #[test]
    fn culling_keeps_everything_that_faces_the_view() {
        let mesh = build_land(&shipped(), 5.0);
        let (sorted, chunks) = bucket_triangles(&mesh.positions, &mesh.indices, 10.0);
        let mut ranges = Vec::new();
        // Each view names the largest share of the triangles it may keep. Antarctica alone holds two fifths of them.
        let views =
            [(0.0, 0.0, 1.2f32, 0.9), (0.0, -160.0, 1.2, 0.75), (48.0, 2.0, 0.08, 0.05), (60.0, 180.0, 0.5, 0.2)];
        for (lat, lon, half, most) in views {
            let cull = cull_at(lat, lon, half);
            visible_ranges(&chunks, &cull, 0, &mut ranges);
            let mut drawn = vec![false; sorted.len()];
            for &(first, count) in &ranges {
                drawn[first as usize..(first + count) as usize].fill(true);
            }
            let dotp = |a: [f32; 3], p: &[f32]| a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
            let mut kept = 0;
            for (k, &i) in sorted.iter().enumerate() {
                let p = &mesh.positions[i as usize * 3..][..3];
                let (x, y, z) = (dotp(cull.east, p), dotp(cull.north, p), dotp(cull.forward, p));
                let on_screen = z > 0.0 && x.abs() <= half && y.abs() <= half;
                assert!(drawn[k] || !on_screen, "a visible vertex was culled at {lat}, {lon}");
                kept += drawn[k] as usize;
            }
            assert!((kept as f64) < sorted.len() as f64 * most, "culling removed too little at {lat}, {lon}: {kept}");
        }
        // Joining ranges never drops anything and only reduces the number of draws.
        let cull = cull_at(20.0, 60.0, 1.2);
        visible_ranges(&chunks, &cull, 0, &mut ranges);
        let (exact, exact_sum) = (ranges.len(), ranges.iter().map(|r| r.1).sum::<u32>());
        visible_ranges(&chunks, &cull, 3000, &mut ranges);
        let joined_sum = ranges.iter().map(|r| r.1).sum::<u32>();
        assert!(
            ranges.len() <= exact && joined_sum >= exact_sum,
            "{} of {exact} ranges, {joined_sum} of {exact_sum}",
            ranges.len()
        );
    }

    #[test]
    fn segments_are_bucketed_without_loss() {
        let w = shipped();
        let coast = build_lines(&w, edge::COAST, 5.0);
        let (sorted, chunks) = bucket_segments(&coast, 10.0);
        assert_eq!(sorted.len(), coast.len());
        assert_eq!(chunks.iter().map(|c| c.count as usize).sum::<usize>(), coast.len() / 6);
        let total = |v: &[f32]| v.iter().map(|&x| x as f64).sum::<f64>();
        assert!((total(&sorted) - total(&coast)).abs() < 1e-3);
    }

    #[test]
    fn graticule_has_the_expected_lines() {
        let g = graticule(15, 2.0);
        // 20 meridians that fade at the poles, 3 that do not, 10 parallels, the prime meridian and the equator.
        assert_eq!(g.converging.len() / 6, 20 * 90);
        assert_eq!(g.steady.len() / 6, 3 * 90 + 10 * 180);
        assert_eq!(g.major.len() / 6, 90 + 180);
        for seg in g.converging.chunks_exact(6).chain(g.steady.chunks_exact(6)).chain(g.major.chunks_exact(6)) {
            let (a, b) = (from_xyz([seg[0], seg[1], seg[2]]), from_xyz([seg[3], seg[4], seg[5]]));
            let on_parallel = (a.0 - b.0).abs() < 1e-3 && (a.0 / 15.0 - (a.0 / 15.0).round()).abs() < 1e-4;
            let mid_lon = from_xyz([seg[0] + seg[3], seg[1] + seg[4], seg[2] + seg[5]]).1;
            let on_meridian = (mid_lon / 15.0 - (mid_lon / 15.0).round()).abs() < 1e-3;
            assert!(on_parallel || on_meridian);
        }
    }

    #[test]
    fn arc_and_cross_lines_are_continuous() {
        let (a, b) = (crate::globe::camera::vec(35.68, 139.69), crate::globe::camera::vec(-33.87, -58.4));
        let mut out = Vec::new();
        arc(a, b, 96, &mut out);
        assert_eq!(out.len(), 96 * 6);
        for pair in out.chunks_exact(6).collect::<Vec<_>>().windows(2) {
            assert_eq!(pair[0][3..6], pair[1][0..3]);
        }
        assert!((out[0] as f64 - a[0]).abs() < 1e-6 && (out[out.len() - 3] as f64 - b[0]).abs() < 1e-6);
        out.clear();
        cross_lines(49.27, 108.95, 1.0, &mut out);
        assert_eq!(out.len(), (360 + 180) * 6);
        let first = from_xyz([out[0], out[1], out[2]]);
        assert!((first.0 - 49.27).abs() < 1e-4 && (first.1 - 108.95).abs() < 1e-4);
    }
}

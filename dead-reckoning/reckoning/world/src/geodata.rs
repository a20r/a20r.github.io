//! World data format shared by the build tool (encode) and the engine (decode).

use std::ops::Range;

pub const MAGIC: &[u8; 4] = b"RKW1";
pub const NO_COUNTRY: u16 = 0xFFFF;

/// Edge classes. An edge runs from ring point i to point i + 1, wrapping at the end.
pub mod edge {
    pub const COAST: u8 = 0;
    pub const BORDER: u8 = 1;
    /// Not drawn: the second copy of a shared border, or an antimeridian or pole seam.
    pub const HIDDEN: u8 = 2;
    pub const LAKE: u8 = 3;
}

pub const CONTINENTS: [&str; 8] =
    ["Africa", "Antarctica", "Asia", "Europe", "North America", "Oceania", "South America", "Open ocean"];

#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    /// Quantized [lon, lat]; the closing point is implicit.
    pub pts: Vec<[i32; 2]>,
    /// Run-length edge classes as (class, run length); the runs cover every edge.
    pub runs: Vec<(u8, u32)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Poly {
    /// Country index, or NO_COUNTRY for a lake.
    pub owner: u16,
    /// Outer ring first, then holes.
    pub rings: Vec<Ring>,
    /// [min lon, min lat, max lon, max lat], derived on decode.
    pub bbox: [i32; 4],
}

#[derive(Clone, Debug, PartialEq)]
pub struct Country {
    pub name: String,
    pub a3: [u8; 3],
    /// ISO 3166-1 alpha-2, or "--" when Natural Earth has none.
    pub iso2: [u8; 2],
    pub continent: u8,
    pub label: [i32; 2],
    /// Range into World::polys, derived on decode.
    pub polys: Range<u32>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub name: String,
    pub country: u16,
    pub pos: [i32; 2],
    pub pop_thousands: u32,
    pub capital: bool,
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct World {
    /// Quantization units per degree.
    pub quant: i32,
    pub countries: Vec<Country>,
    /// Sorted by owner, lakes last.
    pub polys: Vec<Poly>,
    pub places: Vec<Place>,
}

impl World {
    pub fn deg(&self, q: i32) -> f64 {
        q as f64 / self.quant as f64
    }
}

fn put_u(out: &mut Vec<u8>, mut v: u32) {
    while v >= 0x80 {
        out.push(v as u8 | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

fn put_i(out: &mut Vec<u8>, v: i32) {
    put_u(out, ((v << 1) ^ (v >> 31)) as u32);
}

fn put_str(out: &mut Vec<u8>, s: &str) {
    put_u(out, s.len() as u32);
    out.extend_from_slice(s.as_bytes());
}

pub fn encode(w: &World) -> Vec<u8> {
    let mut o = MAGIC.to_vec();
    put_u(&mut o, w.quant as u32);
    put_u(&mut o, w.countries.len() as u32);
    for c in &w.countries {
        put_str(&mut o, &c.name);
        o.extend_from_slice(&c.a3);
        o.extend_from_slice(&c.iso2);
        o.push(c.continent);
        put_i(&mut o, c.label[0]);
        put_i(&mut o, c.label[1]);
    }
    put_u(&mut o, w.polys.len() as u32);
    for p in &w.polys {
        put_u(&mut o, p.owner.wrapping_add(1) as u32);
        put_u(&mut o, p.rings.len() as u32);
        for r in &p.rings {
            put_u(&mut o, r.pts.len() as u32);
            let mut prev = [0, 0];
            for pt in &r.pts {
                put_i(&mut o, pt[0] - prev[0]);
                put_i(&mut o, pt[1] - prev[1]);
                prev = *pt;
            }
            put_u(&mut o, r.runs.len() as u32);
            for &(class, len) in &r.runs {
                put_u(&mut o, len << 2 | class as u32);
            }
        }
    }
    put_u(&mut o, w.places.len() as u32);
    for p in &w.places {
        put_str(&mut o, &p.name);
        put_u(&mut o, p.country.wrapping_add(1) as u32);
        put_i(&mut o, p.pos[0]);
        put_i(&mut o, p.pos[1]);
        put_u(&mut o, p.pop_thousands << 1 | p.capital as u32);
    }
    o
}

struct Reader<'a> {
    buf: &'a [u8],
    at: usize,
}

type Res<T> = Result<T, &'static str>;

impl<'a> Reader<'a> {
    fn bytes(&mut self, n: usize) -> Res<&'a [u8]> {
        let end = self.at.checked_add(n).filter(|&e| e <= self.buf.len());
        let end = end.ok_or("world data is truncated")?;
        let s = &self.buf[self.at..end];
        self.at = end;
        Ok(s)
    }
    fn u(&mut self) -> Res<u32> {
        let mut v = 0u32;
        for shift in (0..35).step_by(7) {
            let b = self.bytes(1)?[0];
            v |= ((b & 0x7f) as u32) << shift;
            if b < 0x80 {
                return Ok(v);
            }
        }
        Err("world data has a bad varint")
    }
    fn i(&mut self) -> Res<i32> {
        let v = self.u()?;
        Ok((v >> 1) as i32 ^ -((v & 1) as i32))
    }
    fn str(&mut self) -> Res<String> {
        let n = self.u()? as usize;
        let s = core::str::from_utf8(self.bytes(n)?).map_err(|_| "world data has bad UTF-8")?;
        Ok(s.to_string())
    }
    /// Reads a count and rejects values that cannot fit in the remaining bytes.
    fn count(&mut self) -> Res<usize> {
        let n = self.u()? as usize;
        if n > self.buf.len() - self.at {
            return Err("world data has a bad count");
        }
        Ok(n)
    }
}

pub fn decode(buf: &[u8]) -> Res<World> {
    let mut r = Reader { buf, at: 0 };
    if r.bytes(4)? != MAGIC {
        return Err("world data has the wrong magic");
    }
    let quant = r.u()? as i32;
    let mut countries = Vec::new();
    for _ in 0..r.count()? {
        let name = r.str()?;
        let a3 = r.bytes(3)?.try_into().unwrap();
        let iso2 = r.bytes(2)?.try_into().unwrap();
        let continent = r.bytes(1)?[0];
        let label = [r.i()?, r.i()?];
        countries.push(Country { name, a3, iso2, continent, label, polys: 0..0 });
    }
    let mut polys = Vec::new();
    for pi in 0..r.count()? as u32 {
        let owner = (r.u()? as u16).wrapping_sub(1);
        if let Some(c) = countries.get_mut(owner as usize) {
            if c.polys.is_empty() {
                c.polys.start = pi;
            }
            c.polys.end = pi + 1;
        } else if owner != NO_COUNTRY {
            return Err("world data has a bad polygon owner");
        }
        let mut rings = Vec::new();
        let mut bbox = [i32::MAX, i32::MAX, i32::MIN, i32::MIN];
        for _ in 0..r.count()? {
            let n = r.count()?;
            let mut pts = Vec::with_capacity(n);
            let mut prev = [0i32, 0i32];
            for _ in 0..n {
                prev = [prev[0].wrapping_add(r.i()?), prev[1].wrapping_add(r.i()?)];
                bbox = [bbox[0].min(prev[0]), bbox[1].min(prev[1]), bbox[2].max(prev[0]), bbox[3].max(prev[1])];
                pts.push(prev);
            }
            let mut runs = Vec::new();
            let mut covered = 0usize;
            for _ in 0..r.count()? {
                let v = r.u()?;
                covered += (v >> 2) as usize;
                runs.push(((v & 3) as u8, v >> 2));
            }
            if covered != n {
                return Err("world data has edge runs that do not cover a ring");
            }
            rings.push(Ring { pts, runs });
        }
        polys.push(Poly { owner, rings, bbox });
    }
    let mut places = Vec::new();
    for _ in 0..r.count()? {
        let name = r.str()?;
        let country = (r.u()? as u16).wrapping_sub(1);
        let pos = [r.i()?, r.i()?];
        let v = r.u()?;
        places.push(Place { name, country, pos, pop_thousands: v >> 1, capital: v & 1 == 1 });
    }
    Ok(World { quant, countries, polys, places })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let ring =
            Ring { pts: vec![[-180_000, -5], [10, 20], [7, 90_000]], runs: vec![(edge::COAST, 2), (edge::BORDER, 1)] };
        let w = World {
            quant: 1000,
            countries: vec![Country {
                name: "Åland".into(),
                a3: *b"ALD",
                iso2: *b"AX",
                continent: 3,
                label: [19_900, 60_200],
                polys: 0..1,
            }],
            polys: vec![
                Poly { owner: 0, rings: vec![ring.clone()], bbox: [-180_000, -5, 10, 90_000] },
                Poly { owner: NO_COUNTRY, rings: vec![ring], bbox: [-180_000, -5, 10, 90_000] },
            ],
            places: vec![Place {
                name: "Mariehamn".into(),
                country: 0,
                pos: [19_935, 60_097],
                pop_thousands: 11,
                capital: true,
            }],
        };
        let bytes = encode(&w);
        assert_eq!(decode(&bytes).unwrap(), w);
        for cut in 0..bytes.len() {
            assert!(decode(&bytes[..cut]).is_err());
        }
    }
}

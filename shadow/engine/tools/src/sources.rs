//! Real hand silhouettes from the downloaded datasets, brought to one upright form with a wrist line.

use std::path::{Path, PathBuf};
use umbra_vision::dt::DistMap;

/// One hand silhouette, fingers up, arm leaving downward.
pub struct RealHand {
    pub name: String,
    /// "rps", "sld" or "hgr".
    pub set: &'static str,
    pub w: usize,
    pub h: usize,
    /// 1 = hand or arm.
    pub mask: Vec<u8>,
    /// Rows above this are hand, rows below are forearm.
    pub wrist_y: f32,
    /// True when the wrist line comes from annotation, false when it is estimated from the outline.
    pub wrist_known: bool,
    /// Last row taken from the mask. Below it the arm is continued from this row.
    pub cut_y: usize,
    /// Extent of the arm on the cut row.
    pub cut_x0: f32,
    pub cut_x1: f32,
    /// Sideways drift of the continued arm per row.
    pub slope: f32,
    /// Largest inscribed circle of the hand part: centre and radius.
    pub palm: (f32, f32, f32),
    /// Box of the hand part: x0, y0, x1, y1.
    pub hand_box: [f32; 4],
}

/// Where a real hand goes in a frame.
#[derive(Clone, Copy, Debug)]
pub struct RealPlace {
    /// Frame position of the palm centre.
    pub cx: f32,
    pub cy: f32,
    /// Frame pixels per mask pixel.
    pub scale: f32,
    /// Direction the fingers point: 0 = +x, positive = clockwise on screen.
    pub angle: f32,
    pub mirror: bool,
    /// Relative widening of the continued arm per arm width of length.
    pub widen: f32,
}

fn largest_component(mask: &mut [u8], w: usize, h: usize) {
    let mut lab = vec![0u32; w * h];
    let mut stack = Vec::new();
    let (mut best, mut best_n, mut next) = (0u32, 0usize, 0u32);
    for i in 0..w * h {
        if mask[i] == 0 || lab[i] != 0 {
            continue;
        }
        next += 1;
        let mut n = 0usize;
        lab[i] = next;
        stack.push(i);
        while let Some(p) = stack.pop() {
            n += 1;
            let (x, y) = (p % w, p / w);
            let mut go = |q: usize| {
                if mask[q] != 0 && lab[q] == 0 {
                    lab[q] = next;
                    stack.push(q);
                }
            };
            if x > 0 {
                go(p - 1);
            }
            if x + 1 < w {
                go(p + 1);
            }
            if y > 0 {
                go(p - w);
            }
            if y + 1 < h {
                go(p + w);
            }
        }
        if n > best_n {
            best_n = n;
            best = next;
        }
    }
    for i in 0..w * h {
        mask[i] = (lab[i] == best && best != 0) as u8;
    }
}

/// Plausible hand length from fingertips to wrist, in palm diameters.
const HAND_LEN: (f32, f32) = (1.05, 3.6);
/// Widest plausible wrist, in palm diameters.
const WRIST_MAX: f32 = 1.5;
/// Holes smaller than this share of the mask are segmentation noise.
const HOLE_FRAC: f32 = 0.02;

/// Fills background regions that do not reach the image border and are small.
fn fill_small_holes(mask: &mut [u8], w: usize, h: usize) {
    let area = mask.iter().filter(|&&m| m != 0).count();
    let mut seen = vec![false; w * h];
    let mut stack = Vec::new();
    let mut region = Vec::new();
    for start in 0..w * h {
        if mask[start] != 0 || seen[start] {
            continue;
        }
        region.clear();
        stack.push(start);
        seen[start] = true;
        let mut open = false;
        while let Some(i) = stack.pop() {
            region.push(i);
            let (x, y) = (i % w, i / w);
            open |= x == 0 || y == 0 || x + 1 == w || y + 1 == h;
            for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
                let (xx, yy) = (x as i32 + dx, y as i32 + dy);
                if xx < 0 || yy < 0 || xx >= w as i32 || yy >= h as i32 {
                    continue;
                }
                let j = yy as usize * w + xx as usize;
                if mask[j] == 0 && !seen[j] {
                    seen[j] = true;
                    stack.push(j);
                }
            }
        }
        if !open && (region.len() as f32) < HOLE_FRAC * area as f32 {
            for &i in &region {
                mask[i] = 1;
            }
        }
    }
}

/// Widest run of set pixels on a row: x0, x1 (exclusive).
fn widest_run(row: &[u8]) -> (usize, usize) {
    let (mut best, mut x) = ((0usize, 0usize), 0usize);
    while x < row.len() {
        if row[x] == 0 {
            x += 1;
            continue;
        }
        let x0 = x;
        while x < row.len() && row[x] != 0 {
            x += 1;
        }
        if x - x0 > best.1 - best.0 {
            best = (x0, x);
        }
    }
    best
}

fn dist_map(mask: &[u8], w: usize, h: usize) -> Vec<f32> {
    let ext: Vec<(u16, u16)> = (0..h)
        .map(|y| {
            let row = &mask[y * w..(y + 1) * w];
            match (row.iter().position(|&v| v != 0), row.iter().rposition(|&v| v != 0)) {
                (Some(a), Some(b)) => (a as u16, b as u16 + 1),
                _ => (0, 0),
            }
        })
        .collect();
    let mut dm = DistMap::default();
    dm.resize(w, h);
    dm.run(mask, &ext);
    let mut d = dm.dist.clone();
    for (o, &m) in d.iter_mut().zip(mask.iter()) {
        if m == 0 {
            *o = 0.0;
        }
    }
    d
}

impl RealHand {
    /// Builds the record from an upright mask. `wrist` is the annotated wrist row when there is one.
    pub fn from_upright(name: String, set: &'static str, mut mask: Vec<u8>, w: usize, h: usize, wrist: Option<f32>) -> Option<RealHand> {
        if w < 8 || h < 8 || mask.len() < w * h {
            return None;
        }
        largest_component(&mut mask, w, h);
        fill_small_holes(&mut mask, w, h);
        let rows: Vec<(usize, usize)> = (0..h).map(|y| widest_run(&mask[y * w..(y + 1) * w])).collect();
        let y_end = (0..h).rev().find(|&y| rows[y].1 > rows[y].0)?;
        let y_top = (0..h).find(|&y| rows[y].1 > rows[y].0)?;
        if y_end < y_top + 8 {
            return None;
        }
        let dist = dist_map(&mask, w, h);
        let width = |y: usize| (rows[y].1 - rows[y].0) as f32;

        let wrist_y = match wrist {
            Some(v) => v.clamp(y_top as f32 + 4.0, y_end as f32),
            None => {
                let mut pm = (0.0f32, 0usize, 0usize);
                for (i, &d) in dist.iter().enumerate() {
                    if d > pm.0 {
                        pm = (d, i % w, i / w);
                    }
                }
                // The wrist is the first narrowest row below the palm.
                let from = ((pm.2 as f32 + 0.8 * pm.0) as usize).min(y_end);
                let min_w = (from..=y_end).map(width).fold(f32::MAX, f32::min);
                (from..=y_end).find(|&y| width(y) <= 1.08 * min_w).unwrap_or(y_end) as f32
            }
        };
        let wy = (wrist_y as usize).min(y_end);

        // The continued arm starts at the last row that still has the full arm width.
        let below: Vec<usize> = (wy..=y_end).collect();
        let mut cut_y = y_end.saturating_sub(1).max(wy.min(y_end));
        if below.len() >= 6 {
            let mut ws: Vec<f32> = below.iter().map(|&y| width(y)).collect();
            ws.sort_by(|a, b| a.total_cmp(b));
            let med = ws[ws.len() / 2];
            if let Some(&y) = below.iter().rev().find(|&&y| width(y) >= 0.8 * med) {
                cut_y = y.saturating_sub(2).max(wy);
            }
        }
        let (cx0, cx1) = rows[cut_y];
        if cx1 <= cx0 {
            return None;
        }
        let mid = |y: usize| 0.5 * (rows[y].0 + rows[y].1) as f32;
        let run = cut_y as f32 - wy as f32;
        let slope = if run > 0.5 * width(wy).max(4.0) { ((mid(cut_y) - mid(wy)) / run).clamp(-0.7, 0.7) } else { 0.0 };

        let mut palm = (0.0f32, 0.0f32, 0.0f32);
        let (mut bx0, mut by0, mut bx1, mut by1) = (w, h, 0usize, 0usize);
        for y in 0..wy.max(1) {
            for x in 0..w {
                if mask[y * w + x] == 0 {
                    continue;
                }
                bx0 = bx0.min(x);
                bx1 = bx1.max(x + 1);
                by0 = by0.min(y);
                by1 = by1.max(y + 1);
                if dist[y * w + x] > palm.2 {
                    palm = (x as f32 + 0.5, y as f32 + 0.5, dist[y * w + x]);
                }
            }
        }
        if bx1 <= bx0 || palm.2 < 3.0 {
            return None;
        }
        // A wrist line through the fist or far down the arm is a bad annotation, not a hand.
        let len = (wrist_y - y_top as f32) / (2.0 * palm.2);
        if !(HAND_LEN.0..=HAND_LEN.1).contains(&len) || width(wy) > WRIST_MAX * 2.0 * palm.2 {
            return None;
        }
        Some(RealHand {
            name,
            set,
            w,
            h,
            mask,
            wrist_y,
            wrist_known: wrist.is_some(),
            cut_y,
            cut_x0: cx0 as f32,
            cut_x1: cx1 as f32,
            slope,
            palm,
            hand_box: [bx0 as f32, by0 as f32, bx1 as f32, by1 as f32],
        })
    }

    fn sample(&self, u: f32, v: f32) -> f32 {
        let (x, y) = (u - 0.5, v - 0.5);
        if x < -1.0 || y < -1.0 || x > self.w as f32 || y > self.h as f32 {
            return 0.0;
        }
        let (x0, y0) = (x.floor(), y.floor());
        let (fx, fy) = (x - x0, y - y0);
        let g = |xx: f32, yy: f32| -> f32 {
            if xx < 0.0 || yy < 0.0 || xx >= self.w as f32 || yy >= self.h as f32 {
                0.0
            } else {
                self.mask[yy as usize * self.w + xx as usize] as f32
            }
        };
        let top = g(x0, y0) + (g(x0 + 1.0, y0) - g(x0, y0)) * fx;
        let bot = g(x0, y0 + 1.0) + (g(x0 + 1.0, y0 + 1.0) - g(x0, y0 + 1.0)) * fx;
        top + (bot - top) * fy
    }

    /// Shadow coverage of the hand and its continued arm at mask position (u, v).
    fn cover(&self, u: f32, v: f32, widen: f32) -> f32 {
        let cut = self.cut_y as f32 + 0.5;
        if v <= cut {
            return self.sample(u, v);
        }
        let t = v - cut;
        let mid = 0.5 * (self.cut_x0 + self.cut_x1);
        let half = 0.5 * (self.cut_x1 - self.cut_x0).max(1.0);
        let grow = 1.0 + widen * (t / (2.0 * half)).min(6.0);
        let d = (u - self.slope * t - mid).abs();
        (half * grow - d + 0.5).clamp(0.0, 1.0)
    }

    /// Max-blends the silhouette into `cov`, and the part above the wrist into `hand`.
    pub fn render(&self, pl: &RealPlace, w: usize, h: usize, cov: &mut [f32], hand: &mut [f32]) {
        if cov.len() < w * h || hand.len() < w * h || pl.scale <= 0.0 {
            return;
        }
        let (fc, fs) = (pl.angle.cos(), pl.angle.sin());
        let m = if pl.mirror { -1.0 } else { 1.0 };
        let inv = 1.0 / pl.scale;
        let ss = if pl.scale < 0.6 { 3 } else { 2 };
        let k = 1.0 / (ss * ss) as f32;
        for y in 0..h {
            for x in 0..w {
                let (mut c, mut hc) = (0.0f32, 0.0f32);
                for sy in 0..ss {
                    for sx in 0..ss {
                        let px = x as f32 + (sx as f32 + 0.5) / ss as f32 - pl.cx;
                        let py = y as f32 + (sy as f32 + 0.5) / ss as f32 - pl.cy;
                        // Mask "up" maps to the finger direction, mask "right" to its clockwise normal.
                        let dv = -(px * fc + py * fs) * inv;
                        let du = m * (-px * fs + py * fc) * inv;
                        let (u, v) = (self.palm.0 + du, self.palm.1 + dv);
                        let s = self.cover(u, v, pl.widen);
                        c += s;
                        if v < self.wrist_y {
                            hc += s;
                        }
                    }
                }
                let i = y * w + x;
                cov[i] = cov[i].max(c * k);
                hand[i] = hand[i].max(hc * k);
            }
        }
    }

    /// Frame position of a mask point under `pl`.
    pub fn to_frame(&self, pl: &RealPlace, u: f32, v: f32) -> (f32, f32) {
        let (fc, fs) = (pl.angle.cos(), pl.angle.sin());
        let m = if pl.mirror { -1.0 } else { 1.0 };
        let (du, dv) = ((u - self.palm.0) * m * pl.scale, (v - self.palm.1) * pl.scale);
        (pl.cx - dv * fc - du * fs, pl.cy - dv * fs + du * fc)
    }
}

fn load_gray(path: &Path) -> Option<(Vec<u8>, usize, usize)> {
    let img = image::open(path).ok()?.to_luma8();
    let (w, h) = (img.width() as usize, img.height() as usize);
    Some((img.into_raw(), w, h))
}

/// Loads an upright mask in the manifest convention (0 = hand, 255 = background).
pub fn load_upright_mask(path: &Path, set: &'static str) -> Option<RealHand> {
    let (g, w, h) = load_gray(path)?;
    let mask: Vec<u8> = g.iter().map(|&v| (v < 128) as u8).collect();
    RealHand::from_upright(path.file_stem()?.to_string_lossy().into_owned(), set, mask, w, h, None)
}

fn attr(line: &str, key: &str) -> Option<String> {
    let k = format!("{key}=\"");
    let a = line.find(&k)? + k.len();
    let b = line[a..].find('"')? + a;
    Some(line[a..b].to_string())
}

/// Loads an HGR skin mask and turns it upright using the annotated wrist points.
pub fn load_hgr(mask_path: &Path, xml_path: &Path) -> Option<RealHand> {
    let (g, w, h) = load_gray(mask_path)?;
    let mut mask: Vec<u8> = g.iter().map(|&v| (v < 128) as u8).collect();
    largest_component(&mut mask, w, h);
    let xml = std::fs::read_to_string(xml_path).ok()?;
    let (mut wt, mut wp) = (None, None);
    let (mut sx, mut sy, mut n) = (0.0f32, 0.0f32, 0u32);
    for line in xml.lines() {
        if !line.contains("<FeaturePoint") {
            continue;
        }
        let (x, y) = (attr(line, "x")?.parse::<f32>().ok()?, attr(line, "y")?.parse::<f32>().ok()?);
        match attr(line, "type")?.as_str() {
            "WristThumb" if wt.is_none() => wt = Some((x, y)),
            "WristPinky" if wp.is_none() => wp = Some((x, y)),
            "WristThumb" | "WristPinky" => {}
            _ => {
                sx += x;
                sy += y;
                n += 1;
            }
        }
    }
    let (wt, wp) = (wt?, wp?);
    if n == 0 {
        return None;
    }
    let (mx, my) = (0.5 * (wt.0 + wp.0), 0.5 * (wt.1 + wp.1));
    let (lx, ly) = (wp.0 - wt.0, wp.1 - wt.1);
    let ll = (lx * lx + ly * ly).sqrt();
    if ll < 4.0 {
        return None;
    }
    // Unit normal of the wrist line, pointing at the fingers.
    let (mut nx, mut ny) = (-ly / ll, lx / ll);
    if (sx / n as f32 - mx) * nx + (sy / n as f32 - my) * ny < 0.0 {
        nx = -nx;
        ny = -ny;
    }
    let (rx, ry) = (-ny, nx);
    let (mut u0, mut v0, mut u1, mut v1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for y in 0..h {
        for x in 0..w {
            if mask[y * w + x] != 0 {
                let (px, py) = (x as f32 + 0.5 - mx, y as f32 + 0.5 - my);
                let (du, dv) = (px * rx + py * ry, -(px * nx + py * ny));
                u0 = u0.min(du);
                u1 = u1.max(du);
                v0 = v0.min(dv);
                v1 = v1.max(dv);
            }
        }
    }
    if u1 <= u0 {
        return None;
    }
    let (cu, cv) = (2.0 - u0, 2.0 - v0);
    let (ow, oh) = ((u1 - u0) as usize + 5, (v1 - v0) as usize + 5);
    let mut out = vec![0u8; ow * oh];
    let at = |x: f32, y: f32| -> f32 {
        if x < 0.0 || y < 0.0 || x >= w as f32 || y >= h as f32 {
            0.0
        } else {
            mask[y as usize * w + x as usize] as f32
        }
    };
    for y in 0..oh {
        for x in 0..ow {
            let (du, dv) = (x as f32 + 0.5 - cu, y as f32 + 0.5 - cv);
            let (px, py) = (mx + du * rx - dv * nx - 0.5, my + du * ry - dv * ny - 0.5);
            let (x0, y0) = (px.floor(), py.floor());
            let (fx, fy) = (px - x0, py - y0);
            let top = at(x0, y0) + (at(x0 + 1.0, y0) - at(x0, y0)) * fx;
            let bot = at(x0, y0 + 1.0) + (at(x0 + 1.0, y0 + 1.0) - at(x0, y0 + 1.0)) * fx;
            out[y * ow + x] = (top + (bot - top) * fy > 0.5) as u8;
        }
    }
    RealHand::from_upright(mask_path.file_stem()?.to_string_lossy().into_owned(), "hgr", out, ow, oh, Some(cv))
}

fn walk(dir: &Path, ext: &str, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            walk(&p, ext, out);
        } else if p.extension().map(|e| e.to_string_lossy().eq_ignore_ascii_case(ext)).unwrap_or(false) {
            out.push(p);
        }
    }
}

/// Mask files of one set under the dataset root, sorted. Sets: "rps", "sld", "hgr".
pub fn list(data: &Path, set: &str) -> Vec<PathBuf> {
    let mut v = Vec::new();
    match set {
        "rps" => walk(&data.join("rps/masks"), "png", &mut v),
        "sld" => walk(&data.join("sign_digits/masks"), "png", &mut v),
        "hgr" => walk(&data.join("hgr/skin_masks"), "bmp", &mut v),
        _ => {}
    }
    v
}

/// Loads one file listed by `list`.
pub fn load(data: &Path, set: &str, path: &Path) -> Option<RealHand> {
    match set {
        "rps" => load_upright_mask(path, "rps"),
        "sld" => load_upright_mask(path, "sld"),
        "hgr" => {
            let xml = data.join("hgr/feature_points").join(path.file_stem()?).with_extension("xml");
            load_hgr(path, &xml)
        }
        _ => None,
    }
}

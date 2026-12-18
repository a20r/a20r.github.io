//! Classifier crops with labels: subjects composited into camera-like frames, run through the engine, labelled from the truth masks.

use crate::camsim::{Composer, Look};
use crate::eval::{MIN_LIGHT, SPOT};
use crate::sources::{self, RealHand, RealPlace};
use std::f32::consts::{PI, TAU};
use std::path::{Path, PathBuf};
use umbra_synth::{hand_bbox, render_hand, render_negative_at, HandPose, NegKind, Placement, Rng};
use umbra_vision::{param, shapes, Engine, CROP};

/// Floats per crop in the metadata file.
pub const META: usize = 16;
/// Palm radius on the detection grid that every training hand must exceed (a little above `engine::MIN_PALM_R`).
const MIN_GRID_PALM: f32 = 8.4;

pub const LABEL_NEG: u8 = 0;
pub const LABEL_POS: u8 = 1;
pub const LABEL_AMBIGUOUS: u8 = 2;
/// Hand boxes shorter than this many grid cells are too coarse to label as hands.
pub const MIN_SIDE: f32 = 16.0;
/// Roll about the long axis, in radians, past which a synthetic hand is a featureless slab.
pub const EDGE_ON: f32 = 1.25;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Split {
    Train = 0,
    Val = 1,
    Test = 2,
}

impl Split {
    pub fn parse(s: &str) -> Option<Split> {
        match s {
            "train" => Some(Split::Train),
            "val" => Some(Split::Val),
            "test" => Some(Split::Test),
            _ => None,
        }
    }
}

/// Where a subject came from. The numbers are written to the metadata.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Synth = 1,
    Cartoon = 2,
    Rps = 3,
    Sld = 4,
    Hgr = 5,
    SynthNeg = 6,
    Coco = 7,
    CocoPerson = 8,
    Photo = 9,
    /// A blob that lies on no subject (noise, penumbra, the dark surround).
    Spurious = 10,
}

impl Source {
    pub fn parse(s: &str) -> Option<Source> {
        match s {
            "synth" => Some(Source::Synth),
            "cartoon" => Some(Source::Cartoon),
            "rps" => Some(Source::Rps),
            "sld" => Some(Source::Sld),
            "hgr" => Some(Source::Hgr),
            "sneg" => Some(Source::SynthNeg),
            "coco" => Some(Source::Coco),
            "photo" => Some(Source::Photo),
            _ => None,
        }
    }

    pub fn is_hand(self) -> bool {
        matches!(self, Source::Synth | Source::Cartoon | Source::Rps | Source::Sld | Source::Hgr)
    }
}

/// Hash bucket 0..99 of an id, the same function as in training/coco_extract.py.
pub fn bucket(id: u32) -> u32 {
    (id.wrapping_mul(0x9E37_79B1) >> 8) % 100
}

fn hash_str(s: &str) -> u32 {
    let mut h = 0x811C_9DC5u32;
    for b in s.bytes() {
        h = (h ^ b as u32).wrapping_mul(0x0100_0193);
    }
    h
}

/// One COCO instance: polygons relative to its box.
pub struct Inst {
    pub image_id: u32,
    pub cat: u16,
    pub person: bool,
    pub w: f32,
    pub h: f32,
    pub polys: Vec<Vec<(f32, f32)>>,
}

fn load_coco(path: &Path) -> Vec<Inst> {
    let Ok(text) = std::fs::read_to_string(path) else { return Vec::new() };
    let mut out = Vec::new();
    for line in text.lines() {
        let mut it = line.split_ascii_whitespace();
        let mut num = || it.next().and_then(|t| t.parse::<f32>().ok());
        let (Some(image_id), Some(_ann), Some(cat), Some(person), Some(np)) = (num(), num(), num(), num(), num()) else { continue };
        let mut polys = Vec::new();
        let (mut w, mut h) = (1.0f32, 1.0f32);
        for _ in 0..np as usize {
            let Some(n) = num() else { break };
            let mut p = Vec::with_capacity(n as usize);
            for _ in 0..n as usize {
                if let (Some(x), Some(y)) = (num(), num()) {
                    w = w.max(x);
                    h = h.max(y);
                    p.push((x, y));
                }
            }
            if p.len() >= 3 {
                polys.push(p);
            }
        }
        if !polys.is_empty() {
            out.push(Inst { image_id: image_id as u32, cat: cat as u16, person: person > 0.5, w, h, polys });
        }
    }
    out
}

/// Everything the recipes draw from, already divided into splits.
pub struct Catalog {
    pub data: PathBuf,
    /// Real hand mask files with their group id, per set and split.
    pub rps: [Vec<(PathBuf, u32)>; 3],
    pub sld: [Vec<(PathBuf, u32)>; 3],
    pub hgr: Vec<(PathBuf, u32)>,
    pub coco: [Vec<Inst>; 3],
    pub photos: [Vec<(PathBuf, u32)>; 3],
}

fn stem(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

/// RPS frames of one hand model share a file prefix. Models that occur in the test archive are held out.
fn rps_split(name: &str) -> (Split, u32) {
    let prefix = name.split('-').next().unwrap_or(name);
    let split = if prefix.starts_with("test") {
        Split::Test
    } else if matches!(prefix, "paper07" | "rock07" | "scissors04") {
        Split::Val
    } else {
        Split::Train
    };
    (split, hash_str(prefix) & 0xFF_FFFF)
}

/// Sign Language Digits photos are numbered per student in runs of ten. Blocks of fifty keep a student in one split.
fn sld_split(name: &str) -> (Split, u32) {
    let n: u32 = name.trim_start_matches("IMG_").parse().unwrap_or(0);
    let block = n / 50;
    let b = bucket(block.wrapping_add(7919));
    (if b < 70 { Split::Train } else if b < 80 { Split::Val } else { Split::Test }, block)
}

fn photo_split(id: u32) -> Split {
    let b = bucket(id);
    if b < 60 {
        Split::Train
    } else if b < 72 {
        Split::Val
    } else {
        Split::Test
    }
}

impl Catalog {
    /// `coco_dir` holds the files written by training/coco_extract.py.
    pub fn open(data: &Path, coco_dir: &Path) -> Catalog {
        let mut rps: [Vec<(PathBuf, u32)>; 3] = Default::default();
        for p in sources::list(data, "rps") {
            let (s, g) = rps_split(&stem(&p));
            rps[s as usize].push((p, g));
        }
        let mut sld: [Vec<(PathBuf, u32)>; 3] = Default::default();
        for p in sources::list(data, "sld") {
            let (s, g) = sld_split(&stem(&p));
            sld[s as usize].push((p, g));
        }
        let hgr = sources::list(data, "hgr").into_iter().map(|p| {
            let g = hash_str(stem(&p).split('_').nth(3).unwrap_or("")) & 0xFF_FFFF;
            (p, g)
        }).collect();
        let coco = [load_coco(&coco_dir.join("coco_train.txt")), load_coco(&coco_dir.join("coco_val.txt")), load_coco(&coco_dir.join("coco_test.txt"))];
        let mut photos: [Vec<(PathBuf, u32)>; 3] = Default::default();
        if let Ok(rd) = std::fs::read_dir(data.join("coco_photos/images")) {
            let mut files: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|e| e == "jpg")).collect();
            files.sort();
            for p in files {
                let id: u32 = stem(&p).parse().unwrap_or(0);
                photos[photo_split(id) as usize].push((p, id));
            }
        }
        Catalog { data: data.to_path_buf(), rps, sld, hgr, coco, photos }
    }

    pub fn hands(&self, src: Source, split: Split) -> &[(PathBuf, u32)] {
        match src {
            Source::Rps => &self.rps[split as usize],
            Source::Sld => &self.sld[split as usize],
            Source::Hgr if split == Split::Test => &self.hgr,
            _ => &[],
        }
    }
}

/// Even-odd scanline fill with three sub-rows per pixel and exact horizontal coverage. Max-blends into `out`.
pub fn fill_poly(pts: &[(f32, f32)], w: usize, h: usize, out: &mut [f32], row: &mut Vec<f32>, xs: &mut Vec<f32>) {
    if pts.len() < 3 || out.len() < w * h {
        return;
    }
    let (mut y0, mut y1) = (f32::MAX, f32::MIN);
    for p in pts {
        y0 = y0.min(p.1);
        y1 = y1.max(p.1);
    }
    let (ya, yb) = (y0.floor().max(0.0) as usize, (y1.ceil().max(0.0) as usize).min(h));
    row.clear();
    row.resize(w, 0.0);
    for y in ya..yb {
        row.fill(0.0);
        let mut any = false;
        for sub in 0..3 {
            let sy = y as f32 + (sub as f32 + 0.5) / 3.0;
            xs.clear();
            for k in 0..pts.len() {
                let (a, b) = (pts[k], pts[(k + 1) % pts.len()]);
                if (a.1 <= sy) != (b.1 <= sy) {
                    xs.push(a.0 + (sy - a.1) * (b.0 - a.0) / (b.1 - a.1));
                }
            }
            xs.sort_by(|a, b| a.total_cmp(b));
            for pair in xs.chunks_exact(2) {
                let (xa, xb) = (pair[0].max(0.0), pair[1].min(w as f32));
                if xb <= xa {
                    continue;
                }
                any = true;
                let (ia, ib) = (xa as usize, (xb as usize).min(w - 1));
                for (x, r) in row.iter_mut().enumerate().take(ib + 1).skip(ia) {
                    let ov = xb.min(x as f32 + 1.0) - xa.max(x as f32);
                    if ov > 0.0 {
                        *r += ov / 3.0;
                    }
                }
            }
        }
        if any {
            for (o, &r) in out[y * w..(y + 1) * w].iter_mut().zip(row.iter()) {
                let r = r.min(1.0);
                if r > *o {
                    *o = r;
                }
            }
        }
    }
}

/// One dark object in a frame with what is needed to label the crops made from it.
pub struct Sub {
    pub cov: Vec<f32>,
    /// Coverage of the hand part only. Empty for non-hand shapes.
    pub hand: Vec<f32>,
    pub source: Source,
    pub group: u32,
    /// Area of the whole hand in frame pixels, including what the rim or the frame hides.
    pub total_hand: f32,
    /// Palm width in frame pixels, 0 for non-hand shapes.
    pub palm_px: f32,
    /// Roll for synthetic hands, kind index for synthetic shapes, category for COCO.
    pub extra: f32,
    pub fit: u8,
}

pub struct Frame {
    pub w: usize,
    pub h: usize,
    pub rgba: Vec<u8>,
    pub subs: Vec<Sub>,
    pub look: Look,
    /// Threshold shift applied through the SENSITIVITY parameter.
    pub sensitivity: f32,
    /// Source recorded for blobs that lie on no subject.
    pub base: Source,
}

pub const FIT_INSIDE: u8 = 0;
pub const FIT_ENTERING: u8 = 1;
pub const FIT_ACROSS: u8 = 2;
pub const FIT_LOOSE: u8 = 3;
pub const FIT_NO_ARM: u8 = 4;
pub const FIT_SHORT_ARM: u8 = 5;
pub const FIT_PARTIAL: u8 = 6;

/// How frames are drawn: the wide training spread, or one whole subject inside the disc for acceptance numbers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Train,
    Clean,
}

fn mix(seed: u64, a: u64, b: u64, index: u64) -> u64 {
    let mut z = seed ^ (a + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (b + 1).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ index.wrapping_mul(0xD6E8_FEB8_6659_FD93);
    z = (z ^ (z >> 32)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z ^ (z >> 29)
}

fn in_disc(w: usize, h: usize, x: f32, y: f32, k: f32) -> bool {
    let r = SPOT * w.min(h) as f32 * k;
    let (dx, dy) = (x - 0.5 * w as f32, y - 0.5 * h as f32);
    dx * dx + dy * dy <= r * r
}

fn random_in_disc(rng: &mut Rng, w: usize, h: usize, k: f32) -> (f32, f32) {
    let r = SPOT * w.min(h) as f32 * k * rng.f32().sqrt();
    let a = rng.range(0.0, TAU);
    (0.5 * w as f32 + r * a.cos(), 0.5 * h as f32 + r * a.sin())
}

fn frame_size(rng: &mut Rng, mode: Mode) -> (usize, usize) {
    if mode == Mode::Clean {
        return (480, 480);
    }
    let v = rng.f32();
    match v {
        v if v < 0.35 => (480, 480),
        v if v < 0.50 => (480, 360),
        v if v < 0.55 => (360, 480),
        v if v < 0.70 => (384, 384),
        v if v < 0.78 => (384, 288),
        v if v < 0.92 => (320, 320),
        _ => (320, 240),
    }
}

/// Smallest palm width, as a fraction of the short side, that the engine still offers to the classifier.
fn min_palm(w: usize, h: usize) -> f32 {
    let f = umbra_vision::luma::grid_factor(w, h);
    MIN_GRID_PALM * f as f32 / w.min(h) as f32
}

fn palm_range(rng: &mut Rng, w: usize, h: usize, mode: Mode) -> (f32, f32) {
    let lo = min_palm(w, h);
    if mode == Mode::Clean {
        return (0.07, 0.22);
    }
    let v = rng.f32();
    if v < 0.18 {
        (lo, 0.07f32.max(lo * 1.3))
    } else if v < 0.82 {
        (0.07f32.max(lo), 0.22)
    } else {
        (0.20, 0.30)
    }
}

/// Area of a synthetic hand without its arm, in squared palm widths.
fn synth_unit_area(pose: &HandPose) -> f32 {
    const S: usize = 224;
    let mut buf = vec![0f32; S * S];
    let place = Placement { cx: 0.42 * S as f32, cy: 0.5 * S as f32, scale: 40.0, angle: 0.0, mirror: false, arm_len: 0.0 };
    render_hand(pose, &place, S, S, &mut buf);
    buf.iter().sum::<f32>() / 1600.0
}

fn synth_hand(rng: &mut Rng, w: usize, h: usize, palm: (f32, f32), fit: u8) -> Sub {
    let pose = HandPose::random(rng);
    let m = w.min(h) as f32;
    let r = SPOT * m;
    let mut shrink = 1.0f32;
    let mut place = Placement { cx: 0.5 * w as f32, cy: 0.5 * h as f32, scale: m * palm.0, angle: 0.0, mirror: false, arm_len: 12.0 };
    for attempt in 0..80 {
        let angle = rng.range(0.0, TAU);
        let scale = m * rng.range(palm.0, palm.1) * shrink;
        let sway = 0.35 * rng.normal().clamp(-2.0, 2.0);
        let (cx, cy, angle) = match fit {
            FIT_ENTERING => {
                let d = r - scale * rng.range(-0.1, 1.1);
                (0.5 * w as f32 - angle.cos() * d, 0.5 * h as f32 - angle.sin() * d, angle + sway)
            }
            // The palm sits on or outside the rim and the fingers reach in.
            FIT_PARTIAL => {
                let d = r + scale * rng.range(-0.2, 0.9);
                (0.5 * w as f32 - angle.cos() * d, 0.5 * h as f32 - angle.sin() * d, angle + sway)
            }
            FIT_ACROSS => {
                let d = r - scale * rng.range(0.6, 1.6);
                (0.5 * w as f32 + angle.cos() * d, 0.5 * h as f32 + angle.sin() * d, angle + sway)
            }
            _ => {
                let (x, y) = random_in_disc(rng, w, h, 1.0);
                (x, y, angle)
            }
        };
        let arm_len = match fit {
            FIT_NO_ARM => 0.0,
            FIT_SHORT_ARM => rng.range(0.2, 2.5),
            _ => 3.0 * w.max(h) as f32 / scale,
        };
        place = Placement { cx, cy, scale, angle, mirror: rng.chance(0.5), arm_len };
        let bb = hand_bbox(&pose, &place);
        let inside = [(bb.0, bb.1), (bb.2, bb.1), (bb.0, bb.3), (bb.2, bb.3)].iter().all(|&(x, y)| in_disc(w, h, x, y, 0.99));
        let need_inside = matches!(fit, FIT_INSIDE | FIT_NO_ARM | FIT_SHORT_ARM);
        if !need_inside || inside {
            break;
        }
        if attempt % 8 == 7 {
            shrink *= 0.92;
        }
    }
    let mut cov = vec![0f32; w * h];
    let mut hand = vec![0f32; w * h];
    render_hand(&pose, &place, w, h, &mut cov);
    render_hand(&pose, &Placement { arm_len: 0.0, ..place }, w, h, &mut hand);
    let total_hand = synth_unit_area(&pose) * place.scale * place.scale;
    Sub { cov, hand, source: Source::Synth, group: 0, total_hand, palm_px: place.scale, extra: pose.roll, fit }
}

/// The capsule hand of `umbra_vision::shapes`: a drawn hand, as a paper cut-out would cast.
fn cartoon_hand(rng: &mut Rng, w: usize, h: usize, palm: (f32, f32), fit: u8) -> Sub {
    let m = w.min(h) as f32;
    let mut ext = [1.0f32; 5];
    for e in ext.iter_mut() {
        if rng.chance(0.25) {
            *e = rng.range(0.0, 1.0);
        }
    }
    let mut shrink = 1.0f32;
    let (mut cx, mut cy, mut pw, mut angle) = (0.5 * w as f32, 0.5 * h as f32, m * palm.0, 0.0f32);
    let mut scratch = vec![0f32; 4];
    for attempt in 0..80 {
        angle = rng.range(0.0, TAU);
        pw = m * rng.range(palm.0, palm.1) * shrink;
        (cx, cy) = random_in_disc(rng, w, h, 1.0);
        // A 2 x 2 buffer never receives a pixel, the call only returns the box.
        let bb = shapes::hand(&mut scratch, 2, 2, cx, cy, pw, angle, 0.0, ext);
        if [(bb[0], bb[1]), (bb[2], bb[1]), (bb[0], bb[3]), (bb[2], bb[3])].iter().all(|&(x, y)| in_disc(w, h, x, y, 0.99)) {
            break;
        }
        if attempt % 8 == 7 {
            shrink *= 0.92;
        }
    }
    let arm_len = match fit {
        FIT_NO_ARM => 0.0,
        FIT_SHORT_ARM => rng.range(0.2, 2.5),
        _ => 3.0 * w.max(h) as f32 / pw,
    };
    let mut cov = vec![0f32; w * h];
    let mut hand = vec![0f32; w * h];
    shapes::hand(&mut cov, w, h, cx, cy, pw, angle, arm_len, ext);
    shapes::hand(&mut hand, w, h, cx, cy, pw, angle, 0.0, ext);
    let total_hand = hand.iter().sum::<f32>();
    Sub { cov, hand, source: Source::Cartoon, group: 0, total_hand, palm_px: pw, extra: 0.0, fit }
}

fn real_hand(rng: &mut Rng, w: usize, h: usize, hd: &RealHand, src: Source, group: u32, palm: (f32, f32), fit: u8) -> Sub {
    let m = w.min(h) as f32;
    let mut shrink = 1.0f32;
    let mut pl = RealPlace { cx: 0.5 * w as f32, cy: 0.5 * h as f32, scale: 1.0, angle: 0.0, mirror: false, widen: 0.0 };
    for attempt in 0..80 {
        let scale = m * rng.range(palm.0, palm.1) * shrink / (2.0 * hd.palm.2);
        let (cx, cy) = random_in_disc(rng, w, h, 1.0);
        pl = RealPlace { cx, cy, scale, angle: rng.range(0.0, TAU), mirror: rng.chance(0.5), widen: rng.range(0.0, 0.12) };
        let b = hd.hand_box;
        let ok = [(b[0], b[1]), (b[2], b[1]), (b[0], hd.wrist_y), (b[2], hd.wrist_y)].iter().all(|&(u, v)| {
            let (x, y) = hd.to_frame(&pl, u, v);
            in_disc(w, h, x, y, 0.99)
        });
        if fit == FIT_LOOSE || ok {
            break;
        }
        if attempt % 8 == 7 {
            shrink *= 0.92;
        }
    }
    let mut cov = vec![0f32; w * h];
    let mut hand = vec![0f32; w * h];
    hd.render(&pl, w, h, &mut cov, &mut hand);
    if fit == FIT_NO_ARM {
        cov.copy_from_slice(&hand);
    }
    let wy = (hd.wrist_y.max(0.0) as usize).min(hd.h);
    let px = hd.mask[..wy * hd.w].iter().filter(|&&v| v != 0).count() as f32;
    Sub { cov, hand, source: src, group, total_hand: px * pl.scale * pl.scale, palm_px: 2.0 * hd.palm.2 * pl.scale, extra: 0.0, fit }
}

const NEG_WEIGHTS: [(NegKind, f32); 13] = [
    (NegKind::Arm, 3.0),
    (NegKind::Bust, 3.0),
    (NegKind::Blob, 2.0),
    (NegKind::Star, 2.0),
    (NegKind::Polygon, 2.0),
    (NegKind::Unicorn, 1.0),
    (NegKind::Crescent, 1.5),
    (NegKind::Box, 1.5),
    (NegKind::Ellipse, 1.5),
    (NegKind::Bar, 0.7),
    (NegKind::Ring, 0.7),
    (NegKind::Scribble, 0.7),
    (NegKind::Text, 0.7),
];

fn synth_neg(rng: &mut Rng, w: usize, h: usize, at: Option<(f32, f32)>, mode: Mode) -> Sub {
    let m = w.min(h) as f32;
    let kind = if mode == Mode::Clean {
        NegKind::ALL[rng.below(NegKind::ALL.len() as u32) as usize]
    } else {
        let total: f32 = NEG_WEIGHTS.iter().map(|k| k.1).sum();
        let mut v = rng.range(0.0, total);
        let mut pick = NegKind::Blob;
        for (k, wgt) in NEG_WEIGHTS {
            pick = k;
            if v < wgt {
                break;
            }
            v -= wgt;
        }
        pick
    };
    let (cx, cy) = at.unwrap_or_else(|| random_in_disc(rng, w, h, if mode == Mode::Clean { 0.5 } else { 0.8 }));
    let size = m * if mode == Mode::Clean { rng.range(0.18, 0.7) } else { rng.range(0.12, 0.75) };
    let mut rot = rng.range(0.0, TAU);
    if kind == NegKind::Bust && rng.chance(0.5) {
        rot = 0.25 * rng.normal();
    }
    let mut cov = vec![0f32; w * h];
    render_negative_at(kind, rng, cx, cy, size, rot, w, h, &mut cov);
    let idx = NegKind::ALL.iter().position(|k| *k == kind).unwrap_or(0);
    Sub { cov, hand: Vec::new(), source: Source::SynthNeg, group: 0, total_hand: 0.0, palm_px: 0.0, extra: idx as f32, fit: 0 }
}

fn coco_neg(rng: &mut Rng, w: usize, h: usize, inst: &Inst, at: Option<(f32, f32)>, mode: Mode) -> Sub {
    let m = w.min(h) as f32;
    let long = m * if mode == Mode::Clean { rng.range(0.2, 0.7) } else { rng.range(0.12, 0.85) };
    let s = long / inst.w.max(inst.h).max(1.0);
    let (cx, cy) = at.unwrap_or_else(|| random_in_disc(rng, w, h, if mode == Mode::Clean { 0.5 } else { 0.9 }));
    let angle = if rng.chance(0.5) { 0.2 * rng.normal() } else { rng.range(0.0, TAU) };
    let flip = if rng.chance(0.5) { -1.0 } else { 1.0 };
    let (sn, cs) = angle.sin_cos();
    let mut cov = vec![0f32; w * h];
    let (mut row, mut xs, mut pts) = (Vec::new(), Vec::new(), Vec::new());
    for poly in &inst.polys {
        pts.clear();
        for &(x, y) in poly {
            let (u, v) = ((x - 0.5 * inst.w) * s * flip, (y - 0.5 * inst.h) * s);
            pts.push((cx + u * cs - v * sn, cy + u * sn + v * cs));
        }
        fill_poly(&pts, w, h, &mut cov, &mut row, &mut xs);
    }
    let source = if inst.person { Source::CocoPerson } else { Source::Coco };
    Sub { cov, hand: Vec::new(), source, group: inst.image_id & 0xFF_FFFF, total_hand: 0.0, palm_px: 0.0, extra: inst.cat as f32, fit: 0 }
}

fn any_neg(rng: &mut Rng, w: usize, h: usize, cat: &Catalog, split: Split, at: Option<(f32, f32)>) -> Sub {
    let pool = &cat.coco[split as usize];
    if !pool.is_empty() && rng.chance(0.5) {
        let i = rng.below(pool.len() as u32) as usize;
        coco_neg(rng, w, h, &pool[i], at, Mode::Train)
    } else {
        synth_neg(rng, w, h, at, Mode::Train)
    }
}

/// Dims gradients until every hand stands in light the engine can see, as `eval::build` does.
fn relight(look: &mut Look, subs: &[Sub], w: usize, h: usize) {
    let boxes: Vec<[f32; 4]> = subs.iter().filter(|s| !s.hand.is_empty()).filter_map(|s| pixel_box(&s.hand, w, h)).collect();
    for _ in 0..12 {
        let mut peak = 0.0f32;
        for k in 0..400 {
            let (x, y) = (((k % 20) as f32 + 0.5) * w as f32 / 20.0, ((k / 20) as f32 + 0.5) * h as f32 / 20.0);
            if in_disc(w, h, x, y, 1.0) {
                peak = peak.max(look.light(x, y, w, h));
            }
        }
        let lit = boxes.iter().all(|t| [(t[0], t[1]), (t[2], t[1]), (t[0], t[3]), (t[2], t[3])].iter().all(|&(x, y)| !in_disc(w, h, x, y, 1.0) || look.light(x, y, w, h) >= MIN_LIGHT * peak));
        if lit {
            break;
        }
        look.grad *= 0.8;
        look.vignette *= 0.8;
        if look.spot > 0.0 {
            look.hot = (0.8 * look.hot.0, 0.8 * look.hot.1);
            look.spot = (look.spot + 0.03).max(SPOT + 0.02 + look.spot_soft).min(0.9);
        }
    }
}

/// Box of the hand pixels inside the disc, frame pixels.
pub fn pixel_box(cov: &[f32], w: usize, h: usize) -> Option<[f32; 4]> {
    let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0usize, 0usize);
    for y in 0..h {
        for x in 0..w {
            if cov[y * w + x] > 0.5 && in_disc(w, h, x as f32 + 0.5, y as f32 + 0.5, 1.0) {
                x0 = x0.min(x);
                x1 = x1.max(x + 1);
                y0 = y0.min(y);
                y1 = y1.max(y + 1);
            }
        }
    }
    (x1 > x0).then_some([x0 as f32, y0 as f32, x1 as f32, y1 as f32])
}

fn finish(subs: Vec<Sub>, mut look: Look, w: usize, h: usize, sensitivity: f32, base: Source, rng: &mut Rng, comp: &mut Composer) -> Frame {
    relight(&mut look, &subs, w, h);
    let mut cov = vec![0f32; w * h];
    for s in &subs {
        for (o, &v) in cov.iter_mut().zip(s.cov.iter()) {
            *o = o.max(v);
        }
    }
    let mut rgba = vec![0u8; w * h * 4];
    comp.compose(&cov, w, h, &look, rng, &mut rgba);
    Frame { w, h, rgba, subs, look, sensitivity, base }
}

fn sensitivity(rng: &mut Rng, mode: Mode) -> f32 {
    if mode == Mode::Train && rng.chance(0.25) {
        rng.range(-0.5, 0.5)
    } else {
        0.0
    }
}

/// Frame `index` with a hand from `src`. None when the source has no usable file for this index.
pub fn hand_frame(cat: &Catalog, src: Source, split: Split, mode: Mode, index: u64, seed: u64, comp: &mut Composer) -> Option<Frame> {
    let mut rng = Rng::new(mix(seed, src as u64, split as u64 + 10 * mode as u64, index));
    let (w, h) = frame_size(&mut rng, mode);
    let look = Look::random(&mut rng);
    let palm = palm_range(&mut rng, w, h, mode);
    let v = rng.f32();
    let mut subs = Vec::new();
    match src {
        Source::Synth => {
            let fit = if mode == Mode::Clean {
                FIT_INSIDE
            } else {
                match v {
                    v if v < 0.50 => FIT_INSIDE,
                    v if v < 0.66 => FIT_ENTERING,
                    v if v < 0.74 => FIT_ACROSS,
                    v if v < 0.84 => FIT_LOOSE,
                    v if v < 0.89 => FIT_NO_ARM,
                    v if v < 0.94 => FIT_SHORT_ARM,
                    _ => FIT_PARTIAL,
                }
            };
            subs.push(synth_hand(&mut rng, w, h, palm, fit));
        }
        Source::Cartoon => {
            let fit = if mode == Mode::Clean || v < 0.8 { FIT_INSIDE } else if v < 0.9 { FIT_NO_ARM } else { FIT_SHORT_ARM };
            subs.push(cartoon_hand(&mut rng, w, h, palm, fit));
        }
        Source::Rps | Source::Sld | Source::Hgr => {
            let files = cat.hands(src, split);
            if files.is_empty() {
                return None;
            }
            // Walk the files in order so every silhouette is used equally often.
            let (path, group) = &files[(index % files.len() as u64) as usize];
            let set = match src {
                Source::Rps => "rps",
                Source::Sld => "sld",
                _ => "hgr",
            };
            let hd = sources::load(&cat.data, set, path)?;
            let fit = if mode == Mode::Clean || v < 0.72 { FIT_INSIDE } else if v < 0.88 { FIT_LOOSE } else { FIT_NO_ARM };
            subs.push(real_hand(&mut rng, w, h, &hd, src, *group, palm, fit));
        }
        _ => return None,
    }
    if mode == Mode::Train {
        let extra = rng.f32();
        if extra < 0.20 {
            subs.push(any_neg(&mut rng, w, h, cat, split, None));
        } else if extra < 0.28 {
            // An object laid over or right next to the hand, so the two shadows merge.
            if let Some(b) = pixel_box(&subs[0].hand, w, h) {
                let d = subs[0].palm_px * rng.range(0.3, 2.2);
                let a = rng.range(0.0, TAU);
                let at = (0.5 * (b[0] + b[2]) + d * a.cos(), 0.5 * (b[1] + b[3]) + d * a.sin());
                subs.push(any_neg(&mut rng, w, h, cat, split, Some(at)));
            }
        } else if extra < 0.36 {
            let fit = if rng.chance(0.5) { FIT_ENTERING } else { FIT_INSIDE };
            subs.push(synth_hand(&mut rng, w, h, (0.08, 0.18), fit));
        }
    }
    let sens = sensitivity(&mut rng, mode);
    Some(finish(subs, look, w, h, sens, src, &mut rng, comp))
}

/// Frame `index` with non-hand shapes: synthetic kinds (`Source::SynthNeg`) or COCO instance masks (`Source::Coco`).
pub fn neg_frame(cat: &Catalog, src: Source, split: Split, mode: Mode, index: u64, seed: u64, comp: &mut Composer) -> Option<Frame> {
    let mut rng = Rng::new(mix(seed, src as u64, split as u64 + 10 * mode as u64, index));
    let (w, h) = frame_size(&mut rng, mode);
    let look = Look::random(&mut rng);
    let n = if mode == Mode::Clean {
        1
    } else {
        match rng.f32() {
            v if v < 0.6 => 1,
            v if v < 0.9 => 2,
            _ => 3,
        }
    };
    let mut subs = Vec::new();
    for k in 0..n {
        match src {
            Source::SynthNeg => subs.push(synth_neg(&mut rng, w, h, None, mode)),
            Source::Coco => {
                let pool = &cat.coco[split as usize];
                if pool.is_empty() {
                    return None;
                }
                // The first subject walks the pool in order so every instance is used.
                let i = if k == 0 { (index % pool.len() as u64) as usize } else { rng.below(pool.len() as u32) as usize };
                subs.push(coco_neg(&mut rng, w, h, &pool[i], None, mode));
            }
            _ => return None,
        }
    }
    let sens = sensitivity(&mut rng, mode);
    Some(finish(subs, look, w, h, sens, src, &mut rng, comp))
}

/// A view into a photograph as the camera might frame it: random window, flip, quarter turn, exposure.
pub fn photo_frame(img: &image::RgbImage, mode: Mode, index: u64, seed: u64) -> Frame {
    let mut rng = Rng::new(mix(seed, Source::Photo as u64, 10 * mode as u64, index));
    let (w, h) = frame_size(&mut rng, mode);
    let (iw, ih) = (img.width() as f32, img.height() as f32);
    let turn = rng.below(4);
    // Window size in source pixels, with the frame aspect after the quarter turn.
    let (aw, ah) = if turn % 2 == 0 { (w as f32, h as f32) } else { (h as f32, w as f32) };
    let fit = (iw / aw).min(ih / ah);
    let k = fit * rng.range(0.35, 1.0);
    let (sw, sh) = (aw * k, ah * k);
    let (x0, y0) = (rng.range(0.0, (iw - sw).max(0.0)), rng.range(0.0, (ih - sh).max(0.0)));
    let flip = rng.chance(0.5);
    let gain = rng.range(0.7, 1.5);
    let gamma = rng.range(0.7, 1.4);
    let lut: Vec<u8> = (0..256).map(|v| (255.0 * (v as f32 / 255.0).powf(gamma) * gain).clamp(0.0, 255.0) as u8).collect();
    let mut rgba = vec![0u8; w * h * 4];
    let src = img.as_raw();
    let (siw, sih) = (img.width() as usize, img.height() as usize);
    for y in 0..h {
        for x in 0..w {
            let (mut u, mut v) = ((x as f32 + 0.5) / w as f32, (y as f32 + 0.5) / h as f32);
            if flip {
                u = 1.0 - u;
            }
            for _ in 0..turn {
                (u, v) = (v, 1.0 - u);
            }
            let (px, py) = ((x0 + u * sw - 0.5).clamp(0.0, iw - 1.0), (y0 + v * sh - 0.5).clamp(0.0, ih - 1.0));
            let (ix, iy) = ((px as usize).min(siw - 1), (py as usize).min(sih - 1));
            let (jx, jy) = ((ix + 1).min(siw - 1), (iy + 1).min(sih - 1));
            let (fx, fy) = (px - ix as f32, py - iy as f32);
            let o = &mut rgba[(y * w + x) * 4..(y * w + x) * 4 + 4];
            for c in 0..3 {
                let g = |xx: usize, yy: usize| src[(yy * siw + xx) * 3 + c] as f32;
                let top = g(ix, iy) + (g(jx, iy) - g(ix, iy)) * fx;
                let bot = g(ix, jy) + (g(jx, jy) - g(ix, jy)) * fx;
                o[c] = lut[(top + (bot - top) * fy).round().clamp(0.0, 255.0) as usize];
            }
            o[3] = 255;
        }
    }
    let sens = if rng.chance(0.3) { rng.range(-0.6, 0.6) } else { 0.0 };
    Frame { w, h, rgba, subs: Vec::new(), look: Look::clean(), sensitivity: sens, base: Source::Photo }
}

/// One labelled crop.
pub struct Row {
    pub label: u8,
    /// Candidate index in the engine.
    pub cand: usize,
    /// Subject the crop mostly shows, if any.
    pub sub: Option<usize>,
    pub meta: [f32; META],
    pub crop: [u8; CROP * CROP],
}

/// Per subject: grid masks of the whole shape and of the hand part, and the visible hand pixel count.
struct GridSub {
    cov: Vec<u8>,
    hand: Vec<u8>,
    visible: u32,
}

/// Runs one frame through a reset engine. The candidates stay in `e` for `label`.
pub fn run(e: &mut Engine, fr: &Frame) {
    e.reset();
    if fr.sensitivity != 0.0 {
        e.set_param(param::SENSITIVITY, fr.sensitivity);
    }
    e.input_mut(fr.w, fr.h).copy_from_slice(&fr.rgba);
    e.process(0.0);
}

/// Labels every candidate of the last `run` from the truth masks of the frame.
pub fn label(e: &Engine, fr: &Frame, split: Split, index: u64) -> Vec<Row> {
    let (w, h) = (fr.w, fr.h);
    let (_, gw, gh) = e.debug_labels();
    let f = (w / gw.max(1)).max(1);
    let (gcx, gcy, gr) = (w as f32 / (2.0 * f as f32), h as f32 / (2.0 * f as f32), SPOT * w.min(h) as f32 / f as f32);
    let grid: Vec<GridSub> = fr.subs.iter().map(|s| {
        let mut g = GridSub { cov: vec![0u8; gw * gh], hand: vec![0u8; gw * gh], visible: 0 };
        for gy in 0..gh {
            for gx in 0..gw {
                let p = (gy * f + f / 2).min(h - 1) * w + (gx * f + f / 2).min(w - 1);
                let i = gy * gw + gx;
                g.cov[i] = (s.cov[p] > 0.5) as u8;
                if !s.hand.is_empty() && s.hand[p] > 0.5 {
                    g.hand[i] = 1;
                    let (dx, dy) = (gx as f32 + 0.5 - gcx, gy as f32 + 0.5 - gcy);
                    g.visible += (dx * dx + dy * dy < gr * gr) as u32;
                }
            }
        }
        g
    }).collect();

    let mut rows = Vec::new();
    for (ci, c) in e.candidates().iter().enumerate() {
        let (rmask, _, _) = e.debug_region(ci);
        let ns = fr.subs.len();
        let mut n_hand = vec![0u32; ns];
        let mut n_cov = vec![0u32; ns];
        let (mut total, mut hand_px, mut arm_px, mut other_px) = (0u32, 0u32, 0u32, 0u32);
        for (i, &m) in rmask.iter().enumerate() {
            if m == 0 {
                continue;
            }
            total += 1;
            let (mut is_hand, mut is_arm, mut is_other) = (false, false, false);
            for (s, g) in grid.iter().enumerate() {
                if g.hand[i] != 0 {
                    n_hand[s] += 1;
                    is_hand = true;
                }
                if g.cov[i] != 0 {
                    n_cov[s] += 1;
                    if fr.subs[s].hand.is_empty() {
                        is_other = true;
                    } else {
                        is_arm = true;
                    }
                }
            }
            if is_hand {
                hand_px += 1;
            } else if is_arm {
                arm_px += 1;
            } else {
                // Other subjects and pixels on no subject both count against the hand.
                let _ = is_other;
                other_px += 1;
            }
        }
        if total == 0 {
            continue;
        }
        let best_hand = (0..ns).filter(|&s| n_hand[s] > 0).max_by_key(|&s| n_hand[s]);
        let (mut cover, mut vis) = (0.0f32, 0.0f32);
        if let Some(s) = best_hand {
            cover = n_hand[s] as f32 / grid[s].visible.max(1) as f32;
            vis = (grid[s].visible as f32 * (f * f) as f32 / fr.subs[s].total_hand.max(1.0)).min(1.0);
        }
        let hand_share = hand_px as f32 / total as f32;
        let other_share = other_px as f32 / total as f32;
        let _ = arm_px;
        let side = ((c.bbox[2] - c.bbox[0]) * w as f32).max((c.bbox[3] - c.bbox[1]) * h as f32) / f as f32;
        // A hand seen edge-on, or only a few cells across, has no shape left to tell: it counts for neither class.
        let unreadable = side < MIN_SIDE || best_hand.is_some_and(|s| fr.subs[s].source == Source::Synth && fr.subs[s].extra.abs() > EDGE_ON);
        let label = if best_hand.is_some() && vis >= 0.55 && cover >= 0.6 && other_share < 0.3 && hand_share >= 0.2 {
            if unreadable { LABEL_AMBIGUOUS } else { LABEL_POS }
        } else if hand_share < 0.03 || vis < 0.3 || (other_share >= 0.5 && hand_share < 0.15) {
            // A sliver of a hand, or a hand lost in a larger shape, should not be reported as a hand.
            LABEL_NEG
        } else {
            LABEL_AMBIGUOUS
        };
        let sub = if label == LABEL_POS { best_hand } else { (0..ns).filter(|&s| n_cov[s] as f32 >= 0.3 * total as f32).max_by_key(|&s| n_cov[s]) };
        let reg = e.debug_hand_region(ci);
        let mut meta = [0f32; META];
        meta[0] = label as f32;
        meta[1] = sub.map_or(fr.base as u32 as f32, |s| fr.subs[s].source as u32 as f32);
        if sub.is_none() && !fr.subs.is_empty() {
            meta[1] = Source::Spurious as u32 as f32;
        }
        meta[2] = split as u32 as f32;
        meta[3] = sub.map_or(0.0, |s| fr.subs[s].group as f32);
        meta[4] = c.score;
        meta[5] = cover;
        meta[6] = hand_share;
        meta[7] = vis;
        meta[8] = other_share;
        meta[9] = sub.map_or(0.0, |s| fr.subs[s].palm_px / f as f32);
        meta[10] = sub.map_or(0.0, |s| fr.subs[s].extra);
        meta[11] = sub.map_or(0.0, |s| fr.subs[s].fit as f32) + if ns > 1 { 10.0 } else { 0.0 };
        meta[12] = side;
        meta[13] = w as f32;
        meta[14] = index as f32;
        meta[15] = c.touches_rim as u32 as f32 + 2.0 * reg.is_some_and(|r| r.trimmed) as u32 as f32;
        let mut crop = [0u8; CROP * CROP];
        for (o, &v) in crop.iter_mut().zip(c.crop.iter()) {
            *o = (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
        }
        rows.push(Row { label, cand: ci, sub, meta, crop });
    }
    rows
}

/// Angle helper for callers that place subjects on opposite sides.
pub fn opposite(a: f32) -> f32 {
    a + PI
}

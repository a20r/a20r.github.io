// Panel thumbnails and the simulated camera view.

use crate::hand::{build_hand, hand_bbox, Gesture, HandPose, Placement};
use crate::neg::{build_negative, NegKind};
use crate::rng::Rng;
use crate::shape::Shape;
use core::f32::consts::{PI, TAU};

fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix_seed(a: u64, b: u64, c: u64) -> u64 {
    a.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ b.wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ c.wrapping_mul(0x1656_67B1_9E37_79F9)
}

const SAMPLE_ORDER: [NegKind; 13] = [
    NegKind::Unicorn,
    NegKind::Star,
    NegKind::Arm,
    NegKind::Ring,
    NegKind::Bust,
    NegKind::Text,
    NegKind::Crescent,
    NegKind::Box,
    NegKind::Blob,
    NegKind::Scribble,
    NegKind::Polygon,
    NegKind::Bar,
    NegKind::Ellipse,
];

pub fn sample(kind: u32, seed: u32, size: usize, out: &mut [u8]) {
    if size == 0 || out.len() < size * size {
        return;
    }
    let mut rng = Rng::new(mix_seed(kind as u64 + 1, seed as u64, 0x5AD0));
    let sz = size as f32;
    let mut cov = vec![0.0f32; size * size];
    let mut sh = Shape::new();
    let angle = rng.range(0.0, TAU);
    let (jx, jy) = (rng.range(-0.04, 0.04) * sz, rng.range(-0.04, 0.04) * sz);
    if kind == 0 {
        let mut pose = HandPose::random(&mut rng);
        // the panel shows readable hands, so keep the strongest foreshortening out of it
        pose.pitch = pose.pitch.clamp(-0.5, 0.5);
        let scale = sz * rng.range(0.25, 0.32);
        // the palm sits behind the middle so the whole hand is centred
        let back = scale * rng.range(0.3, 0.5);
        let place = Placement {
            cx: 0.5 * sz - angle.cos() * back + jx,
            cy: 0.5 * sz - angle.sin() * back + jy,
            scale,
            angle,
            mirror: rng.chance(0.5),
            arm_len: if rng.chance(0.85) { 8.0 } else { rng.range(0.0, 0.5) },
        };
        build_hand(&pose, &place, &mut sh);
    } else {
        // seeds walk through the kinds in a fixed order, so a caller can ask for a known shape
        let k = SAMPLE_ORDER[seed as usize % SAMPLE_ORDER.len()];
        let s = sz * rng.range(0.5, 0.72);
        let upright = matches!(k, NegKind::Unicorn | NegKind::Text) || (k == NegKind::Bust && rng.chance(0.7));
        let angle = if upright { 0.25 * rng.normal() } else { angle };
        build_negative(k, &mut rng, 0.5 * sz + jx, 0.5 * sz + jy, s, angle, 4.0 * sz, 0.0, &mut sh);
    }
    sh.raster(size, size, &mut cov, 1.2);

    let inv = 2.0 / sz;
    for y in 0..size {
        let dy = (y as f32 + 0.5) * inv - 1.0;
        for x in 0..size {
            let dx = (x as f32 + 0.5) * inv - 1.0;
            let r = (dx * dx + dy * dy).sqrt();
            // round spotlight that just touches the thumbnail edges
            let light = 250.0 - 12.0 * r * r - 95.0 * smooth((r - 0.93) / 0.2);
            let c = cov[y * size + x];
            out[y * size + x] = (light + (10.0 - light) * c).clamp(0.0, 255.0) as u8;
        }
    }
}

const STEP_S: f64 = 2.7;
const HOLD_S: f32 = 2.0;
const CYCLE_S: f64 = 38.0;

struct Subject {
    pose: HandPose,
    place: Placement,
}

struct Thing {
    kind: NegKind,
    seed: u64,
    cx: f32,
    cy: f32,
    size: f32,
    rot: f32,
    face: f32,
}

// Seconds on a clock that stays finite and never runs backwards.
fn seconds(t_ms: f64) -> f64 {
    if t_ms.is_finite() {
        (t_ms * 0.001).clamp(0.0, 1.0e9)
    } else {
        0.0
    }
}

// Slow oscillation, evaluated in f64 so it stays smooth after hours of running.
fn wave(t: f64, freq: f64, phase: f32) -> f32 {
    (freq * t + phase as f64).sin() as f32
}

pub struct DemoScene {
    seed: u64,
    cov: Vec<f32>,
    shape: Shape,
    entry: f32,
    phase: [f32; 8],
    mirror: bool,
}

impl DemoScene {
    pub fn new(seed: u64) -> Self {
        let mut rng = Rng::new(mix_seed(seed, 0xDE30, 1));
        // the first arm comes up from somewhere along the lower edge
        let entry = 0.5 * PI + rng.range(-0.75, 0.75);
        let mut phase = [0.0; 8];
        for p in phase.iter_mut() {
            *p = rng.range(0.0, TAU);
        }
        DemoScene { seed, cov: Vec::new(), shape: Shape::new(), entry, phase, mirror: rng.chance(0.5) }
    }

    fn gesture(&self, step: i64, salt: u64) -> Gesture {
        let order = |cycle: i64| {
            let mut a = Gesture::ALL;
            let mut rng = Rng::new(mix_seed(self.seed, cycle as u64, salt + 7));
            for i in (1..a.len()).rev() {
                a.swap(i, rng.below(i as u32 + 1) as usize);
            }
            if cycle == 0 && salt == 0 {
                // open the show with the most readable hand
                let at = a.iter().position(|g| *g == Gesture::Open).unwrap_or(0);
                a.swap(0, at);
            }
            a
        };
        let cycle = step.div_euclid(10);
        let pos = step.rem_euclid(10) as usize;
        let mut a = order(cycle);
        if cycle > 0 && a[0] == order(cycle - 1)[9] {
            // never hold the same gesture twice in a row across a reshuffle
            a.swap(0, 1);
        }
        a[pos]
    }

    fn held_pose(&self, step: i64, salt: u64) -> HandPose {
        let mut p = HandPose::preset(self.gesture(step, salt));
        let mut rng = Rng::new(mix_seed(self.seed, step as u64, salt + 99));
        for i in 0..4 {
            if p.curl[i] < 0.5 {
                p.spread[i] += 0.03 * rng.normal();
                p.curl[i] += rng.range(0.0, 0.08);
            }
        }
        p.thumb_out += 0.06 * rng.normal();
        p
    }

    fn pose_at(&self, t: f64, salt: u64) -> HandPose {
        let step = (t / STEP_S).floor();
        let ph = (t - step * STEP_S) as f32;
        let step = step as i64;
        let mut p = self.held_pose(step, salt);
        if ph > HOLD_S {
            let next = self.held_pose(step + 1, salt);
            p = HandPose::lerp(&p, &next, smooth((ph - HOLD_S) / (STEP_S as f32 - HOLD_S)));
        }
        // slow sway so no two frames show exactly the same outline
        let o = salt as f32 * 1.7;
        p.roll += 0.2 * wave(t, 0.37, self.phase[0] + o);
        p.pitch += 0.14 * wave(t, 0.23, self.phase[1] + o);
        p.wrist_bend += 0.12 * wave(t, 0.31, self.phase[2] + o);
        for i in 0..4 {
            p.spread[i] += 0.012 * wave(t, 1.3, i as f32 + o) * (1.0 - p.curl[i]);
        }
        p
    }

    fn layout(&self, t_ms: f64, w: usize, h: usize) -> ([Option<Subject>; 2], Option<Thing>) {
        let t = seconds(t_ms);
        let m = w.min(h) as f32;
        let (cx, cy) = (0.5 * w as f32, 0.5 * h as f32);
        let cycle = (t / CYCLE_S).floor();
        let tc = (t - cycle * CYCLE_S) as f32;
        let cycle = cycle as u64;
        let ph = &self.phase;

        // second hand: slides in at 21 s, leaves at 33 s
        let b = smooth((tc - 21.0) / 1.6) * (1.0 - smooth((tc - 31.4) / 1.6));
        // the first hand backs off while something else is in the light
        let o = smooth((tc - 6.5) / 1.5) * (1.0 - smooth((tc - 16.0) / 1.5));
        let entry = self.entry + 0.3 * wave(t, 0.09, ph[3]);
        let (es, ec) = entry.sin_cos();
        let drift = (0.03 * m * wave(t, 0.5, ph[4]), 0.025 * m * wave(t, 0.37, ph[5]));
        let dist = (0.12 + 0.125 * b + 0.09 * o) * m;
        let first = Subject {
            pose: self.pose_at(t, 0),
            place: Placement {
                cx: cx + ec * dist + drift.0,
                cy: cy + es * dist + drift.1,
                scale: (0.19 - 0.055 * b - 0.02 * o) * m * (1.0 + 0.04 * wave(t, 0.2, ph[6])),
                angle: entry + PI + 0.22 * wave(t, 0.29, ph[7]),
                mirror: self.mirror,
                arm_len: 14.0,
            },
        };

        let mut crng = Rng::new(mix_seed(self.seed, cycle, 0xC1C1E));
        let side = if crng.chance(0.5) { 1.0 } else { -1.0 };
        let offset = side * crng.range(0.25, 0.6);
        let thing_pick = crng.below(THINGS.len() as u32) as usize;

        let second = if b > 0.0 {
            // from roughly the opposite side, never straight at the first hand
            let e2 = entry + PI + offset;
            let d2 = (1.15 - 0.88 * b) * m;
            Some(Subject {
                pose: self.pose_at(t + 1.1, 1),
                place: Placement {
                    cx: cx + e2.cos() * d2 - drift.1,
                    cy: cy + e2.sin() * d2 + drift.0,
                    scale: 0.13 * m,
                    angle: e2 + PI + 0.18 * wave(t, 0.33, ph[0]),
                    mirror: !self.mirror,
                    arm_len: 16.0,
                },
            })
        } else {
            None
        };

        // a non-hand drifts along a chord on the far side of the first hand, 7 s to 17 s
        let thing = if tc > 7.0 && tc < 17.0 {
            let kind = if cycle == 0 { NegKind::Unicorn } else { THINGS[thing_pick] };
            let u = (tc - 7.0) / 10.0;
            let along = side * (2.0 * u - 1.0) * 0.62 * m;
            let across = 0.3 * m;
            // the unicorn leans into the slope of its path, everything else just turns slowly
            let lean = 0.6 * (entry - 0.5 * PI) + 0.08 * wave(t, 1.1, 0.0);
            let turn = ((0.25 * t) % TAU as f64) as f32;
            Some(Thing {
                kind,
                seed: mix_seed(self.seed, cycle, 0x7417),
                cx: cx - ec * across - es * along,
                cy: cy - es * across + ec * along,
                size: 0.24 * m,
                rot: if kind == NegKind::Unicorn { lean } else { turn },
                // walk forwards along the chord
                face: if -es * side < 0.0 { -1.0 } else { 1.0 },
            })
        } else {
            None
        };
        ([Some(first), second], thing)
    }

    // Ground-truth hand boxes (no forearm) at this time, in pixels, and how many are valid.
    pub fn hand_boxes(&self, t_ms: f64, w: usize, h: usize) -> ([(f32, f32, f32, f32); 2], usize) {
        let (hands, _) = self.layout(t_ms, w, h);
        let mut out = [(0.0, 0.0, 0.0, 0.0); 2];
        let mut n = 0;
        for s in hands.iter().flatten() {
            out[n] = hand_bbox(&s.pose, &s.place);
            n += 1;
        }
        (out, n)
    }

    pub fn render_rgba(&mut self, t_ms: f64, w: usize, h: usize, out: &mut [u8]) {
        if w == 0 || h == 0 || out.len() < w * h * 4 {
            return;
        }
        if self.cov.len() != w * h {
            self.cov.resize(w * h, 0.0);
        }
        self.cov.fill(0.0);
        let (hands, thing) = self.layout(t_ms, w, h);
        for s in hands.iter().flatten() {
            self.shape.clear();
            build_hand(&s.pose, &s.place, &mut self.shape);
            self.shape.raster(w, h, &mut self.cov, 2.0);
        }
        if let Some(th) = thing {
            self.shape.clear();
            let mut rng = Rng::new(th.seed);
            let far = 2.0 * (w + h) as f32;
            build_negative(th.kind, &mut rng, th.cx, th.cy, th.size, th.rot, far, th.face, &mut self.shape);
            self.shape.raster(w, h, &mut self.cov, 2.0);
        }

        // backdrop: a tilted plane of light that turns slowly, dimmer toward the corners
        let t = seconds(t_ms);
        let ga = ((0.05 * t + self.phase[2] as f64) % TAU as f64) as f32;
        let gx = 13.0 * ga.cos() / w as f32;
        let gy = 13.0 * ga.sin() / h as f32;
        let (cx, cy) = (0.5 * w as f32, 0.5 * h as f32);
        let fall = 10.0 / (cx * cx + cy * cy);
        let base = 223.0 + 1.5 * wave(t, 1.3, self.phase[1]);
        let mut s = (mix_seed(self.seed, t.to_bits(), 0x6A1) >> 16) as u32 | 1;
        const ONE: f64 = 4294967296.0;
        let dx0 = 0.5 - cx;
        // second difference of the quadratic falloff, the row is walked with 32.32 fixed point adds
        let ddl = (-2.0 * fall as f64 * ONE) as i64;
        for y in 0..h {
            let dy = y as f32 + 0.5 - cy;
            let row = base + gy * dy - fall * dy * dy;
            let mut lf = ((row + gx * dx0 - fall * dx0 * dx0) as f64 * ONE) as i64;
            let mut dl = ((gx - fall * (2.0 * dx0 + 1.0)) as f64 * ONE) as i64;
            let covs = &self.cov[y * w..(y + 1) * w];
            let px = &mut out[y * w * 4..(y + 1) * w * 4];
            for (o, &c) in px.chunks_exact_mut(4).zip(covs.iter()) {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                // noise of about 2.5 luma either way, in 1/256 steps
                let n = ((s >> 20) & 1023) as i32 - 512 + ((s >> 8) & 255) as i32 - 128;
                let v = ((lf >> 24) as i32 + n) >> 8;
                lf += dl;
                dl += ddl;
                let (mut r, mut g, mut b) = (v + 3, v + 1, v - 5);
                if c > 0.0 {
                    let d = 29 + (n >> 8);
                    let ci = (c * 256.0) as i32;
                    r += ((d - 2 - r) * ci) >> 8;
                    g += ((d - g) * ci) >> 8;
                    b += ((d + 5 - b) * ci) >> 8;
                }
                o[0] = r as u8;
                o[1] = g as u8;
                o[2] = b as u8;
                o[3] = 255;
            }
        }
    }
}

// What may drift through after the first cycle. The unicorn stays the most likely.
const THINGS: [NegKind; 10] = [
    NegKind::Unicorn,
    NegKind::Star,
    NegKind::Ring,
    NegKind::Unicorn,
    NegKind::Box,
    NegKind::Crescent,
    NegKind::Polygon,
    NegKind::Unicorn,
    NegKind::Blob,
    NegKind::Text,
];

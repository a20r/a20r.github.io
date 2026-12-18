//! The whole pipeline behind one object with preallocated buffers.

use crate::cc::{Labeler, MAX_BLOBS};
use crate::disc::Disc;
use crate::dt::DistMap;
use crate::lightfield::LightField;
use crate::lit::LitRegion;
use crate::nn::Net;
use crate::render::Renderer;
use crate::tracker::{Obs, Tracker};
use crate::region::{HandRegion, RegionFinder};
use crate::{crop, hint, luma, morph, param, region, stat, status, threshold};
use crate::{CROP, DET_STRIDE, MAX_DETS, MODEL_INFO_LEN, STATS_LEN};

/// Frame sides outside this range are clamped.
pub const MIN_SIDE: usize = 16;
pub const MAX_SIDE: usize = 1280;
/// Input and output buffers never move for frames up to this many pixels.
const STABLE_PIXELS: usize = 720 * 720;
/// Global lit level (luma units) under which there is nothing to cast a shadow.
const NO_LIGHT_LEVEL: f32 = 40.0;
/// Shadow fraction, of the lit area or of the disc, above which the view is blocked.
const OVERLOAD_FRAC: f32 = 0.70;
/// Lit area as a fraction of the disc under which no hand fits in it.
const MIN_LIT_FRAC: f32 = 0.04;
/// Lit area as a fraction of the disc under which an overload is put down to too little light in view.
const SMALL_LIGHT_FRAC: f32 = 0.30;
/// Shadow fraction of the lit area from which a mostly dark disc with no hand made out counts as blocked.
const CROWDED_FRAC: f32 = 0.45;
/// Normalised luma from which a lit pixel counts as sitting at the lit level.
const PLAIN_LEVEL: u8 = 224;
/// Share of the lit pixels that must sit at the lit level for a plain backdrop (a lit wall measures 0.9 and up, a room about 0.6).
const PLAIN_FRAC: f32 = 0.80;
/// Score a blob needs in a view that is not a plain backdrop.
const BUSY_MIN_SCORE: f32 = 0.9;
/// Blobs scored per frame in a view that is not a plain backdrop, largest first. A room throws up six and each costs a classifier pass.
const BUSY_MAX_SCORED: usize = 3;
/// Blobs smaller than this fraction of the disc are dropped.
const MIN_BLOB_FRAC: f32 = 0.004;
/// Temporal smoothing of the automatic threshold.
const T_ALPHA: f32 = 0.25;
/// Threshold shift at full sensitivity.
const SENS_RANGE: f32 = 0.2;
/// Radius of the mask closing in grid pixels.
const CLOSE_RADIUS: usize = 1;
/// Smallest palm radius on the detection grid that is offered to the classifier (about 3% of the disc across).
pub const MIN_PALM_R: f32 = 3.5;

const DEF_MIN_SCORE: f32 = 0.5;
const DEF_SPOT_RADIUS: f32 = 0.47;
const DEF_GRAIN: f32 = 0.5;

/// One scored blob, before tracking.
#[derive(Clone, Debug)]
pub struct Candidate {
    /// Hand box, normalised frame coordinates x0, y0, x1, y1.
    pub bbox: [f32; 4],
    /// Box of the whole blob.
    pub blob_bbox: [f32; 4],
    /// Hand probability from the scorer.
    pub score: f32,
    /// Blob area as a fraction of the spotlight disc.
    pub area: f32,
    /// Palm centre x, y (normalised) and radius / min(w, h).
    pub palm: [f32; 3],
    pub touches_rim: bool,
    /// Classifier input, 0 = light, 1 = shadow.
    pub crop: [f32; CROP * CROP],
}

pub struct Engine {
    w: usize,
    h: usize,
    f: usize,
    gw: usize,
    gh: usize,
    input: Vec<u8>,
    output: Vec<u8>,
    luma: Vec<u8>,
    grid: Vec<u8>,
    norm: Vec<u8>,
    mask: Vec<u8>,
    tmp: Vec<u8>,
    acc: Vec<u32>,
    prefix: Vec<f32>,
    disc: Disc,
    light: LightField,
    lit: LitRegion,
    labeler: Labeler,
    dist: DistMap,
    regions: RegionFinder,
    renderer: Renderer,
    tracker: Tracker,
    cands: Vec<Candidate>,
    regs: [HandRegion; MAX_BLOBS],
    dets: [f32; MAX_DETS * DET_STRIDE],
    ndets: usize,
    stats: [f32; STATS_LEN],
    top_crop: [u8; CROP * CROP],
    palette: usize,
    sensitivity: f32,
    min_score: f32,
    spot_radius: f32,
    grain: f32,
    t_smooth: f32,
    have_t: bool,
    frames: u32,
    geom_dirty: bool,
    render_on: bool,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

impl Engine {
    pub fn new() -> Self {
        Engine {
            w: 0,
            h: 0,
            f: 1,
            gw: 0,
            gh: 0,
            input: Vec::with_capacity(STABLE_PIXELS * 4),
            output: Vec::with_capacity(STABLE_PIXELS * 4),
            luma: Vec::with_capacity(STABLE_PIXELS),
            grid: Vec::new(),
            norm: Vec::new(),
            mask: Vec::new(),
            tmp: Vec::new(),
            acc: Vec::new(),
            prefix: Vec::new(),
            disc: Disc::default(),
            light: LightField::default(),
            lit: LitRegion::default(),
            labeler: Labeler::default(),
            dist: DistMap::default(),
            regions: RegionFinder::default(),
            renderer: Renderer::default(),
            tracker: Tracker::new(),
            cands: Vec::with_capacity(MAX_BLOBS),
            regs: [HandRegion::default(); MAX_BLOBS],
            dets: [0.0; MAX_DETS * DET_STRIDE],
            ndets: 0,
            stats: [0.0; STATS_LEN],
            top_crop: [255; CROP * CROP],
            palette: 0,
            sensitivity: 0.0,
            min_score: DEF_MIN_SCORE,
            spot_radius: DEF_SPOT_RADIUS,
            grain: DEF_GRAIN,
            t_smooth: threshold::T_DEFAULT,
            have_t: false,
            frames: 0,
            geom_dirty: true,
            render_on: true,
        }
    }

    /// Back to the state after `new`, keeping every buffer where it is.
    pub fn reset(&mut self) {
        self.tracker.reset();
        self.cands.clear();
        self.dets = [0.0; MAX_DETS * DET_STRIDE];
        self.ndets = 0;
        self.stats = [0.0; STATS_LEN];
        self.top_crop = [255; CROP * CROP];
        self.palette = 0;
        self.sensitivity = 0.0;
        self.min_score = DEF_MIN_SCORE;
        self.spot_radius = DEF_SPOT_RADIUS;
        self.grain = DEF_GRAIN;
        self.t_smooth = threshold::T_DEFAULT;
        self.have_t = false;
        self.frames = 0;
        self.geom_dirty = true;
    }

    fn resize(&mut self, w: usize, h: usize) {
        self.w = w;
        self.h = h;
        self.f = luma::grid_factor(w, h);
        self.gw = (w / self.f).max(1);
        self.gh = (h / self.f).max(1);
        let (gw, gh) = (self.gw, self.gh);
        self.input.resize(w * h * 4, 0);
        self.output.resize(w * h * 4, 0);
        self.luma.resize(w * h, 0);
        for b in [&mut self.grid, &mut self.norm, &mut self.mask, &mut self.tmp] {
            b.clear();
            b.resize(gw * gh, 0);
        }
        self.acc.clear();
        self.acc.resize(gw, 0);
        self.prefix.clear();
        self.prefix.resize(gw + 1, 0.0);
        self.light.resize(gw, gh);
        self.lit.resize(gw, gh);
        self.labeler.resize(gw, gh);
        self.dist.resize(gw, gh);
        self.regions.resize(gw, gh);
        self.renderer.resize(w, h);
        self.geom_dirty = true;
    }

    fn update_geometry(&mut self) {
        let (w, h, f) = (self.w as f32, self.h as f32, self.f as f32);
        let radius = self.spot_radius * w.min(h);
        self.disc.set(self.gw, self.gh, w / (2.0 * f), h / (2.0 * f), radius / f);
        self.renderer.configure(radius, self.palette, self.grain);
        self.geom_dirty = false;
    }

    /// RGBA input buffer for a `w` x `h` frame (each side clamped to 16..=1280). Buffers resize when the size changes.
    pub fn input_mut(&mut self, w: usize, h: usize) -> &mut [u8] {
        let w = w.clamp(MIN_SIDE, MAX_SIDE);
        let h = h.clamp(MIN_SIDE, MAX_SIDE);
        if w != self.w || h != self.h {
            self.resize(w, h);
        }
        &mut self.input[..w * h * 4]
    }

    /// Current frame size, 0 x 0 before the first `input_mut`.
    pub fn size(&self) -> (usize, usize) {
        (self.w, self.h)
    }

    /// Rendered RGBA frame, w*h*4, alpha 255.
    pub fn output(&self) -> &[u8] {
        &self.output
    }

    /// Reported detections, count * DET_STRIDE.
    pub fn detections(&self) -> &[f32] {
        &self.dets[..self.ndets * DET_STRIDE]
    }

    /// All MAX_DETS records, for callers that need a fixed address.
    pub fn detections_buffer(&self) -> &[f32; MAX_DETS * DET_STRIDE] {
        &self.dets
    }

    pub fn stats(&self) -> &[f32; STATS_LEN] {
        &self.stats
    }

    pub fn set_param(&mut self, id: u32, v: f32) {
        if !v.is_finite() {
            return;
        }
        match id {
            param::PALETTE => {
                self.palette = if v >= 0.5 { 1 } else { 0 };
                self.geom_dirty = true;
            }
            param::SENSITIVITY => self.sensitivity = v.clamp(-1.0, 1.0),
            param::MIN_SCORE => self.min_score = v.clamp(0.0, 1.0),
            param::SPOT_RADIUS => {
                self.spot_radius = v.clamp(0.2, 0.5);
                self.geom_dirty = true;
            }
            param::GRAIN => {
                self.grain = v.clamp(0.0, 1.0);
                self.geom_dirty = true;
            }
            _ => {}
        }
    }

    /// Classifier input of the best candidate this frame: 0 = shadow, 255 = light, all 255 if none.
    pub fn top_crop(&self) -> &[u8] {
        &self.top_crop
    }

    pub fn model_info() -> [f32; MODEL_INFO_LEN] {
        let net = Net::embedded();
        let mut m = [0.0; MODEL_INFO_LEN];
        m[0] = CROP as f32;
        m[1] = net.param_count() as f32;
        // Training set sizes and held-out results travel in the weight file header.
        m[2..9].copy_from_slice(&net.info()[..7]);
        m
    }

    /// Detection-grid shadow mask after clean-up (1 = shadow), grid width, grid height.
    pub fn debug_mask(&self) -> (&[u8], usize, usize) {
        (&self.mask, self.gw, self.gh)
    }

    /// Estimated light level per grid pixel, luma units.
    pub fn debug_light(&self) -> Vec<u8> {
        self.light.light_image()
    }

    /// Flat-fielded luma per grid pixel, 255 = at the lit level.
    pub fn debug_norm(&self) -> &[u8] {
        &self.norm
    }

    /// Label image of the blobs on the detection grid. A candidate's label is in its hand region. Stale without blobs.
    pub fn debug_labels(&self) -> (&[u8], usize, usize) {
        (&self.labeler.labels, self.gw, self.gh)
    }

    /// Grid mask (1 = kept) of the pixels that candidate `i` passes to the classifier crop.
    pub fn debug_region(&self, i: usize) -> (Vec<u8>, usize, usize) {
        let (gw, gh) = (self.gw, self.gh);
        let mut m = vec![0u8; gw * gh];
        if i < self.cands.len() && i < MAX_BLOBS {
            let r = &self.regs[i];
            for y in r.y0.min(gh)..r.y1.min(gh) {
                for x in r.x0.min(gw)..r.x1.min(gw) {
                    m[y * gw + x] = (self.labeler.labels[y * gw + x] == r.label && r.contains(x, y)) as u8;
                }
            }
        }
        (m, gw, gh)
    }

    /// Width profile of the last blob analysed, from the tip toward the arm, and its thickness limit.
    pub fn debug_profile(&self) -> (&[f32], f32) {
        self.regions.debug_profile()
    }

    /// Hand region of candidate `i` in detection-grid pixels.
    pub fn debug_hand_region(&self, i: usize) -> Option<HandRegion> {
        if i < self.cands.len() {
            self.regs.get(i).copied()
        } else {
            None
        }
    }

    /// Every blob scored this frame, before tracking.
    pub fn candidates(&self) -> &[Candidate] {
        &self.cands
    }

    pub fn reset_tracks(&mut self) {
        self.tracker.reset();
    }

    /// Native tooling can skip the output frame when only candidates are needed.
    pub fn set_render(&mut self, on: bool) {
        self.render_on = on;
    }

    /// Share of the lit pixels inside the lit area that sit at the lit level.
    fn plain_frac(&self, t: u8) -> f32 {
        let (gw, gh) = (self.gw, self.gh);
        let (mut lit, mut plain) = (0u32, 0u32);
        for y in 0..gh {
            let s = self.lit.region.span(y);
            let (x0, x1) = ((s.x0 as usize).min(gw), (s.x1 as usize).min(gw));
            if x0 < x1 {
                for &v in &self.norm[y * gw + x0..y * gw + x1] {
                    lit += (v >= t) as u32;
                    plain += (v >= t.max(PLAIN_LEVEL)) as u32;
                }
            }
        }
        plain as f32 / lit.max(1) as f32
    }

    /// True when most rows of the lit area run into the rim of the disc.
    fn lit_on_rim(&self) -> bool {
        let (mut rows, mut rim) = (0u32, 0u32);
        for y in 0..self.gh {
            let (o, d) = (self.lit.region.span(y), self.disc.span(y));
            if o.x0 < o.x1 {
                rows += 1;
                rim += (o.x0 == d.x0 || o.x1 == d.x1) as u32;
            }
        }
        rim * 2 > rows
    }

    /// Runs the pipeline on the input buffer. Returns the number of reported detections.
    pub fn process(&mut self, t_ms: f64) -> usize {
        let _ = t_ms;
        let (w, h, f, gw, gh) = (self.w, self.h, self.f, self.gw, self.gh);
        if w == 0 || h == 0 {
            return 0;
        }
        if self.geom_dirty {
            self.update_geometry();
        }
        self.frames = self.frames.wrapping_add(1);

        luma::rgba_to_luma(&self.input, &mut self.luma);
        luma::box_down(&self.luma, w, f, &mut self.grid, gw, gh, &mut self.acc);
        self.light.estimate(&self.grid, &self.disc);
        let lit = self.light.lit_level;
        let mut hist = [0u32; 256];
        self.light.normalise(&self.grid, &self.disc, &mut self.norm, &mut hist);
        let no_light = lit < NO_LIGHT_LEVEL;

        let split = threshold::split(&hist);
        if !no_light {
            if self.have_t {
                self.t_smooth += T_ALPHA * (split.t - self.t_smooth);
            } else {
                self.t_smooth = split.t;
                self.have_t = true;
            }
        }
        let t = (self.t_smooth + SENS_RANGE * self.sensitivity).clamp(0.12, 0.88);
        let ti = (t * 255.0).round() as u8;

        let mut shadow = 0u32;
        self.mask.fill(0);
        if !no_light {
            for y in 0..gh {
                let s = self.disc.span(y);
                let (x0, x1) = (s.x0 as usize, (s.x1 as usize).min(gw));
                if x0 >= x1 {
                    continue;
                }
                let nrow = &self.norm[y * gw + x0..y * gw + x1];
                let mrow = &mut self.mask[y * gw + x0..y * gw + x1];
                let mut c = 0u32;
                for (m, &n) in mrow.iter_mut().zip(nrow) {
                    let v = (n < ti) as u8;
                    *m = v;
                    c += v as u32;
                }
                shadow += c;
            }
        }
        let disc_area = self.disc.area.max(1) as f32;
        let mut shadow_frac = shadow as f32 / disc_area;
        let mut overload = false;
        let mut small_light = false;
        let mut crowded = false;
        let mut busy = false;

        self.cands.clear();
        let mut obs = [Obs::default(); MAX_BLOBS];
        let mut nobs = 0usize;
        let mut blob_count = 0usize;
        if !no_light && shadow > 0 {
            morph::close(&mut self.mask, &mut self.tmp, gw, gh, CLOSE_RADIUS);
            // Closing can spill one pixel past the rim.
            for y in 0..gh {
                let s = self.disc.span(y);
                let (x0, x1) = ((s.x0 as usize).min(gw), (s.x1 as usize).min(gw));
                let row = &mut self.mask[y * gw..(y + 1) * gw];
                row[..x0].fill(0);
                row[x1.max(x0)..].fill(0);
            }
            // Darkness beyond the lit area is surround. Its edge acts as the rim from here on.
            let in_lit = self.lit.update(&mut self.mask, &self.disc);
            let lit_area = self.lit.region.area as f32;
            let lit_frac = in_lit as f32 / lit_area.max(1.0);
            let on_rim = self.lit_on_rim();
            // A little light that runs into the rim is a view covered from one side, not a lamp in a dark room.
            let covered = on_rim && lit_area < SMALL_LIGHT_FRAC * disc_area;
            let tiny = lit_area < MIN_LIT_FRAC * disc_area;
            overload = covered || tiny || lit_frac > OVERLOAD_FRAC;
            small_light = overload && lit_area < SMALL_LIGHT_FRAC * disc_area;
            // A hand far too close leaves light on several sides. Unless it is made out as a hand, that still reads as blocked.
            crowded = !overload && on_rim && shadow_frac > OVERLOAD_FRAC && lit_frac > CROWDED_FRAC;
            // The dark room around a lamp or a window is no shadow, so the readout counts shadow inside the lit area.
            if !covered && !tiny {
                shadow_frac = lit_frac;
            }
            // The sensitivity setting must not move this measure, so it uses the automatic threshold.
            let t_auto = (self.t_smooth.clamp(0.12, 0.88) * 255.0).round() as u8;
            busy = !overload && self.plain_frac(t_auto) < PLAIN_FRAC;
        }
        if !no_light && !overload && shadow > 0 {
            let min_area = ((MIN_BLOB_FRAC * disc_area) as u32).max(4);
            self.labeler.run(&self.mask, &self.lit.region, min_area);
            blob_count = self.labeler.blobs.len();
            if blob_count > 0 {
                self.dist.run(&self.labeler.labels, &self.labeler.row_ext);
                let net = Net::embedded();
                let (kx, ky) = (f as f32 / w as f32, f as f32 / h as f32);
                let kr = f as f32 / w.min(h) as f32;
                let max_scored = if busy { BUSY_MAX_SCORED } else { MAX_BLOBS };
                for bi in 0..blob_count {
                    if self.cands.len() >= max_scored {
                        break;
                    }
                    let blob = self.labeler.blobs[bi];
                    let entry = region::find_entry(&self.labeler.labels, gw, &self.lit.region, &blob);
                    let reg = self.regions.hand_region(&self.labeler.labels, &self.dist.dist, gw, gh, &blob, entry);
                    // Slivers along the rim and clumps of sensor noise hold no circle of any size.
                    if reg.widest < MIN_PALM_R {
                        continue;
                    }
                    self.regs[self.cands.len()] = reg;
                    self.cands.push(Candidate {
                        bbox: [reg.x0 as f32 * kx, reg.y0 as f32 * ky, reg.x1 as f32 * kx, reg.y1 as f32 * ky],
                        blob_bbox: [blob.x0 as f32 * kx, blob.y0 as f32 * ky, blob.x1 as f32 * kx, blob.y1 as f32 * ky],
                        score: 0.0,
                        area: blob.area as f32 / disc_area,
                        palm: [reg.cx * kx, reg.cy * ky, reg.r * kr],
                        touches_rim: blob.touches_rim(),
                        crop: [0.0; CROP * CROP],
                    });
                    if let Some(c) = self.cands.last_mut() {
                        crop::make(&self.labeler.labels, gw, gh, &reg, &mut self.prefix, &mut c.crop);
                        c.score = net.hand_prob(&c.crop).clamp(0.0, 1.0);
                        obs[nobs] = Obs { bbox: c.bbox, score: c.score, palm: c.palm, rim: c.touches_rim };
                        nobs += 1;
                    }
                }
            }
        }

        // Ordinary scenes throw up hand-like blobs all the time. Away from a plain backdrop only a sure hand is shown.
        let min_score = if busy { self.min_score.max(BUSY_MIN_SCORE) } else { self.min_score };
        self.tracker.update(&obs[..nobs]);
        self.ndets = if no_light || overload { 0 } else { self.tracker.report(min_score, &mut self.dets) };
        for v in self.dets[self.ndets * DET_STRIDE..].iter_mut() {
            *v = 0.0;
        }

        // A coasting box stays on screen for a few frames but does not count as a hand in view.
        let live_hand = self.dets[..self.ndets * DET_STRIDE].chunks_exact(DET_STRIDE).any(|d| d[crate::det::FLAGS] as u32 & crate::det::FLAG_COAST == 0);
        if crowded && !live_hand {
            overload = true;
            // The readout goes with the status: blocked is judged on the whole disc here.
            shadow_frac = shadow as f32 / disc_area;
            self.ndets = 0;
            self.dets = [0.0; MAX_DETS * DET_STRIDE];
        }

        let mut best = (-1.0f32, usize::MAX);
        for (i, c) in self.cands.iter().enumerate() {
            if c.score > best.0 {
                best = (c.score, i);
            }
        }
        if let Some(c) = self.cands.get(best.1) {
            for (o, &v) in self.top_crop.iter_mut().zip(c.crop.iter()) {
                *o = 255 - (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            }
        } else {
            self.top_crop.fill(255);
        }

        let st = if no_light {
            status::NO_LIGHT
        } else if overload {
            status::OVERLOAD
        } else if live_hand {
            status::HAND
        } else if blob_count > 0 {
            status::UNKNOWN_SHADOW
        } else {
            status::CLEAR
        };

        if self.render_on {
            let lamp = {
                let x = ((lit - 0.5 * NO_LIGHT_LEVEL) / (1.1 * NO_LIGHT_LEVEL)).clamp(0.0, 1.0);
                x * x * (3.0 - 2.0 * x)
            };
            self.renderer.render(&self.luma, &self.light.gain, gw, gh, f, t, lamp, &mut self.output);
        }

        self.stats = [0.0; STATS_LEN];
        self.stats[stat::STATUS] = st as f32;
        self.stats[stat::THRESHOLD] = t;
        self.stats[stat::CONTRAST] = if split.separable { split.contrast } else { 0.0 };
        self.stats[stat::SHADOW_FRAC] = shadow_frac.clamp(0.0, 1.0);
        self.stats[stat::LIGHT_LEVEL] = (lit / 255.0).clamp(0.0, 1.0);
        self.stats[stat::BLOBS] = blob_count as f32;
        self.stats[stat::CANDIDATES] = self.cands.len() as f32;
        self.stats[stat::GRID_W] = gw as f32;
        self.stats[stat::GRID_H] = gh as f32;
        self.stats[stat::FRAMES] = self.frames as f32;
        self.stats[stat::BEST_SCORE] = best.0.max(0.0);
        self.stats[stat::CROP_VALID] = if best.1 != usize::MAX { 1.0 } else { 0.0 };
        self.stats[stat::HINT] = if small_light {
            hint::SMALL_LIGHT
        } else if busy && !live_hand && !overload {
            hint::BUSY
        } else {
            hint::NONE
        } as f32;
        self.ndets
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{det, shapes};

    const W: usize = 480;
    const H: usize = 480;

    fn fill(e: &mut Engine, w: usize, h: usize, cov: &[f32], dark: u8, light: impl Fn(usize, usize) -> u8) {
        let buf = e.input_mut(w, h);
        shapes::to_rgba(cov, w, h, dark, light, buf);
    }

    fn hand_cov(w: usize, h: usize, angle: f32) -> (Vec<f32>, [f32; 4]) {
        let mut cov = vec![0f32; w * h];
        let m = w.min(h) as f32;
        let bb = shapes::hand(&mut cov, w, h, w as f32 * 0.5, h as f32 * 0.5, m * 0.17, angle, 10.0, [1.0; 5]);
        (cov, [bb[0] / w as f32, bb[1] / h as f32, bb[2] / w as f32, bb[3] / h as f32])
    }

    fn status_of(e: &Engine) -> u32 {
        e.stats()[stat::STATUS] as u32
    }

    #[test]
    fn boot_before_any_frame() {
        let mut e = Engine::new();
        assert_eq!(e.process(0.0), 0);
        assert_eq!(status_of(&e), status::BOOT);
        assert!(e.output().is_empty());
        assert!(e.detections().is_empty());
        assert!(e.top_crop().iter().all(|&v| v == 255));
        assert_eq!(e.top_crop().len(), CROP * CROP);
    }

    #[test]
    fn uniform_bright_frame_is_clear() {
        let mut e = Engine::new();
        let cov = vec![0f32; W * H];
        for k in 0..4 {
            fill(&mut e, W, H, &cov, 20, |_, _| 215);
            assert_eq!(e.process(k as f64 * 33.0), 0);
            assert_eq!(status_of(&e), status::CLEAR);
            assert_eq!(e.stats()[stat::BLOBS], 0.0);
            assert!(e.candidates().is_empty());
            assert!(e.debug_mask().0.iter().all(|&m| m == 0));
        }
        assert!(e.stats()[stat::LIGHT_LEVEL] > 0.8);
        assert_eq!(e.stats()[stat::SHADOW_FRAC], 0.0);
        assert_eq!(e.stats()[stat::CROP_VALID], 0.0);
    }

    #[test]
    fn noisy_bright_frame_is_clear() {
        let mut e = Engine::new();
        let cov = vec![0f32; W * H];
        let mut rng = shapes::Lcg(7);
        let noise: Vec<i32> = (0..W * H).map(|_| (rng.signed() * 14.0) as i32).collect();
        fill(&mut e, W, H, &cov, 20, |x, y| (205 + noise[y * W + x]) as u8);
        e.process(0.0);
        assert_eq!(status_of(&e), status::CLEAR);
        assert_eq!(e.stats()[stat::BLOBS], 0.0);
    }

    #[test]
    fn dark_frame_is_no_light() {
        let mut e = Engine::new();
        let cov = vec![0f32; W * H];
        for _ in 0..3 {
            fill(&mut e, W, H, &cov, 0, |x, y| ((x * 7 + y * 13) % 12) as u8);
            assert_eq!(e.process(0.0), 0);
            assert_eq!(status_of(&e), status::NO_LIGHT);
            assert_eq!(e.stats()[stat::BLOBS], 0.0);
            assert!(e.candidates().is_empty());
        }
        assert!(e.stats()[stat::LIGHT_LEVEL] < 0.1);
        let o = e.output();
        let c = (H / 2 * W + W / 2) * 4;
        assert!(o[c + 1] < 30, "the lamp is off in the rendered frame, centre green {}", o[c + 1]);
    }

    #[test]
    fn mostly_dark_frame_is_overload() {
        let mut e = Engine::new();
        let mut cov = vec![0f32; W * H];
        for y in 0..H {
            for x in 0..W {
                if x > W / 4 {
                    cov[y * W + x] = 1.0;
                }
            }
        }
        for _ in 0..3 {
            fill(&mut e, W, H, &cov, 18, |_, _| 220);
            assert_eq!(e.process(0.0), 0);
            assert_eq!(status_of(&e), status::OVERLOAD);
        }
        assert!(e.stats()[stat::SHADOW_FRAC] > 0.7);
        assert!(e.stats()[stat::LIGHT_LEVEL] > 0.7);
        assert_eq!(e.stats()[stat::HINT] as u32, hint::SMALL_LIGHT, "the light that is left is small and runs off the edge");
    }

    #[test]
    fn hand_on_a_strong_gradient_is_one_blob() {
        let mut e = Engine::new();
        let (cov, truth) = hand_cov(W, H, core::f32::consts::PI);
        let mut rng = shapes::Lcg(3);
        let noise: Vec<i32> = (0..W * H).map(|_| (rng.signed() * 5.0) as i32).collect();
        fill(&mut e, W, H, &cov, 16, |x, y| (240.0 - 165.0 * x as f32 / (W - 1) as f32 + noise[y * W + x] as f32) as u8);
        e.process(0.0);
        assert_eq!(e.stats()[stat::BLOBS], 1.0, "status {}", status_of(&e));
        let c = &e.candidates()[0];
        assert!(c.touches_rim);
        let iou = shapes::iou(&c.bbox, &truth);
        assert!(iou > 0.7, "iou {iou}: {:?} vs {truth:?}", c.bbox);
        // The dim side of the gradient must not turn into shadow.
        assert!(e.stats()[stat::SHADOW_FRAC] < 0.35, "shadow fraction {}", e.stats()[stat::SHADOW_FRAC]);
        // The same shape the other way round, with the arm over the bright side.
        let (cov2, truth2) = hand_cov(W, H, 0.0);
        fill(&mut e, W, H, &cov2, 16, |x, y| (240.0 - 165.0 * x as f32 / (W - 1) as f32 + noise[y * W + x] as f32) as u8);
        e.reset_tracks();
        e.process(33.0);
        assert_eq!(e.stats()[stat::BLOBS], 1.0);
        assert!(shapes::iou(&e.candidates()[0].bbox, &truth2) > 0.7);
    }

    #[test]
    fn vignetted_light_with_a_hand() {
        let mut e = Engine::new();
        let (cov, truth) = hand_cov(W, H, -1.0);
        fill(&mut e, W, H, &cov, 30, |x, y| {
            let (dx, dy) = (x as f32 - 240.0, y as f32 - 240.0);
            (235.0 - 120.0 * (dx * dx + dy * dy) / (240.0 * 240.0)).max(60.0) as u8
        });
        e.process(0.0);
        assert_eq!(e.stats()[stat::BLOBS], 1.0);
        assert!(shapes::iou(&e.candidates()[0].bbox, &truth) > 0.7);
    }

    #[test]
    fn detection_and_stats_layout() {
        let mut e = Engine::new();
        let (cov, truth) = hand_cov(W, H, core::f32::consts::PI);
        let mut counts = Vec::new();
        for k in 0..5 {
            fill(&mut e, W, H, &cov, 22, |_, _| 222);
            counts.push(e.process(k as f64 * 33.0));
        }
        assert_eq!(counts, vec![0, 0, 1, 1, 1], "a track is reported from its third hit");
        let d = e.detections();
        assert_eq!(d.len(), DET_STRIDE);
        assert_eq!(d[det::ID], 1.0);
        assert!(d[det::SCORE] > 0.8 && d[det::SCORE] <= 1.0, "score {}", d[det::SCORE]);
        let b = [d[det::X0], d[det::Y0], d[det::X1], d[det::Y1]];
        assert!(b.iter().all(|v| (0.0..=1.0).contains(v)));
        assert!(shapes::iou(&b, &truth) > 0.7, "box {b:?} vs {truth:?}");
        assert!((d[det::RAW] - d[det::SCORE]).abs() < 0.05);
        assert_eq!(d[det::AGE], 5.0);
        assert!(d[det::PALM_X] > b[0] && d[det::PALM_X] < b[2]);
        assert!(d[det::PALM_Y] > b[1] && d[det::PALM_Y] < b[3]);
        assert!((d[det::PALM_R] - 0.085).abs() < 0.03, "palm radius {}", d[det::PALM_R]);
        assert_eq!(d[det::FLAGS], det::FLAG_RIM as f32);
        assert!(e.detections_buffer()[DET_STRIDE..].iter().all(|&v| v == 0.0));

        let s = *e.stats();
        assert_eq!(s.len(), STATS_LEN);
        assert_eq!(s[stat::STATUS] as u32, status::HAND);
        assert!(s[stat::THRESHOLD] > 0.25 && s[stat::THRESHOLD] < 0.7);
        assert!(s[stat::CONTRAST] > 0.6 && s[stat::CONTRAST] <= 1.0);
        assert!(s[stat::SHADOW_FRAC] > 0.05 && s[stat::SHADOW_FRAC] < 0.5);
        assert!(s[stat::LIGHT_LEVEL] > 0.8 && s[stat::LIGHT_LEVEL] <= 1.0);
        assert_eq!(s[stat::BLOBS], 1.0);
        assert_eq!(s[stat::CANDIDATES], 1.0);
        assert_eq!((s[stat::GRID_W], s[stat::GRID_H]), (240.0, 240.0));
        assert_eq!(s[stat::FRAMES], 5.0);
        assert!((s[stat::BEST_SCORE] - d[det::RAW]).abs() < 1e-6);
        assert_eq!(s[stat::CROP_VALID], 1.0);
        assert_eq!(s[stat::HINT] as u32, hint::NONE);
        assert!(s[13..].iter().all(|&v| v == 0.0));

        let crop = e.top_crop();
        assert_eq!(crop.len(), CROP * CROP);
        let dark = crop.iter().filter(|&&v| v < 64).count();
        assert!(dark > CROP * CROP / 8 && dark < CROP * CROP * 3 / 4, "dark crop pixels {dark}");
        assert_eq!(crop[0], 255);

        let c = &e.candidates()[0];
        assert!(c.blob_bbox[2] - c.blob_bbox[0] > c.bbox[2] - c.bbox[0], "blob box includes the forearm");
        assert!(c.area > 0.05 && c.area < 0.5);
        assert_eq!(Engine::model_info()[0], CROP as f32);
        assert_eq!(Engine::model_info().len(), MODEL_INFO_LEN);
    }

    #[test]
    fn rendered_shadow_agrees_with_the_mask() {
        let mut e = Engine::new();
        e.set_param(param::GRAIN, 0.0);
        let (cov, _) = hand_cov(W, H, 2.0);
        fill(&mut e, W, H, &cov, 22, |_, _| 222);
        e.process(0.0);
        let (mask, gw, gh) = e.debug_mask();
        let out = e.output();
        let (mut agree, mut total) = (0u32, 0u32);
        for gy in 0..gh {
            for gx in 0..gw {
                let (dx, dy) = (gx as f32 + 0.5 - 120.0, gy as f32 + 0.5 - 120.0);
                if (dx * dx + dy * dy).sqrt() > 0.44 * 240.0 {
                    continue;
                }
                let i = ((gy * 2 + 1) * W + gx * 2 + 1) * 4;
                let dark = out[i + 1] < 100;
                total += 1;
                agree += (dark == (mask[gy * gw + gx] != 0)) as u32;
            }
        }
        assert!(agree as f32 / total as f32 > 0.99, "agreement {agree}/{total}");
    }

    #[test]
    fn hand_leaving_coasts_then_clears() {
        let mut e = Engine::new();
        let (cov, _) = hand_cov(W, H, 0.5);
        let empty = vec![0f32; W * H];
        for _ in 0..4 {
            fill(&mut e, W, H, &cov, 22, |_, _| 222);
            e.process(0.0);
        }
        assert_eq!(status_of(&e), status::HAND);
        fill(&mut e, W, H, &empty, 22, |_, _| 222);
        assert_eq!(e.process(0.0), 1);
        assert_eq!(e.detections()[det::FLAGS] as u32 & det::FLAG_COAST, det::FLAG_COAST);
        assert_eq!(status_of(&e), status::CLEAR, "a coasting box is not a hand in view");
        for _ in 0..8 {
            fill(&mut e, W, H, &empty, 22, |_, _| 222);
            e.process(0.0);
        }
        assert_eq!(e.detections().len(), 0);
        assert_eq!(status_of(&e), status::CLEAR);
        assert!(e.top_crop().iter().all(|&v| v == 255));
    }

    #[test]
    fn params_take_effect() {
        let mut e = Engine::new();
        let (cov, _) = hand_cov(W, H, 0.0);
        let run = |e: &mut Engine| {
            for _ in 0..4 {
                fill(e, W, H, &cov, 22, |_, _| 222);
                e.process(0.0);
            }
        };
        run(&mut e);
        assert_eq!(e.detections().len(), DET_STRIDE);
        let centre = (40 * W + W / 2) * 4;
        let cold = [e.output()[centre], e.output()[centre + 2]];
        assert!(cold[1] > cold[0], "palette 2019 is blue-white");
        let t0 = e.stats()[stat::THRESHOLD];

        e.set_param(param::PALETTE, 1.0);
        e.set_param(param::SENSITIVITY, 1.0);
        e.set_param(param::MIN_SCORE, 1.0);
        run(&mut e);
        let warm = [e.output()[centre], e.output()[centre + 2]];
        assert!(warm[0] > warm[1] + 40, "palette 2049 is amber");
        assert!(e.stats()[stat::THRESHOLD] > t0 + 0.15);
        assert_eq!(e.detections().len(), 0, "MIN_SCORE 1.0 hides every track");
        assert_eq!(status_of(&e), status::UNKNOWN_SHADOW);

        e.set_param(param::MIN_SCORE, 0.5);
        e.set_param(param::SPOT_RADIUS, 0.3);
        e.set_param(param::GRAIN, f32::NAN);
        e.set_param(99, 1.0);
        run(&mut e);
        let corner = (60 * W + 60) * 4;
        assert!(e.output()[corner] < 60, "a smaller disc leaves this pixel in the surround");
        assert_eq!(e.detections().len(), DET_STRIDE);
    }

    #[test]
    fn frame_size_can_change() {
        let mut e = Engine::new();
        for &(w, h) in &[(320usize, 240usize), (480, 480), (160, 160), (720, 540), (333, 257), (16, 16)] {
            let mut cov = vec![0f32; w * h];
            let m = w.min(h) as f32;
            shapes::hand(&mut cov, w, h, w as f32 * 0.5, h as f32 * 0.5, m * 0.17, 1.0, 10.0, [1.0; 5]);
            for _ in 0..3 {
                fill(&mut e, w, h, &cov, 22, |_, _| 222);
                e.process(0.0);
            }
            assert_eq!(e.output().len(), w * h * 4);
            assert_eq!(e.size(), (w, h));
            assert!(e.output().chunks_exact(4).all(|p| p[3] == 255));
            let (mask, gw, gh) = e.debug_mask();
            assert_eq!(mask.len(), gw * gh);
            if w >= 160 {
                assert_eq!(e.stats()[stat::BLOBS], 1.0, "{w}x{h}");
                assert_eq!(e.detections().len(), DET_STRIDE, "{w}x{h}");
            }
        }
        assert_eq!(e.input_mut(0, 100_000).len(), MIN_SIDE * MAX_SIDE * 4);
    }

    #[test]
    fn buffers_do_not_move_between_common_sizes() {
        let mut e = Engine::new();
        let p0 = e.input_mut(480, 480).as_ptr();
        e.process(0.0);
        let o0 = e.output().as_ptr();
        let p1 = e.input_mut(720, 540).as_ptr();
        e.process(0.0);
        let p2 = e.input_mut(320, 320).as_ptr();
        e.process(0.0);
        assert_eq!(p0, p1);
        assert_eq!(p0, p2);
        assert_eq!(o0, e.output().as_ptr());
    }

    #[test]
    fn slivers_are_shadows_but_not_candidates() {
        // A bar 5 grid pixels wide is a blob, yet no palm of the minimum size fits in it.
        let mut cov = vec![0f32; W * H];
        shapes::capsule(&mut cov, W, H, 120.0, 240.0, 360.0, 240.0, 5.0);
        let mut e = Engine::new();
        fill(&mut e, W, H, &cov, 20, |_, _| 230);
        e.process(0.0);
        assert_eq!(e.candidates().len(), 0);
        assert_eq!(status_of(&e), status::UNKNOWN_SHADOW);
        // Three times as thick it is offered to the classifier.
        let mut cov = vec![0f32; W * H];
        shapes::capsule(&mut cov, W, H, 120.0, 240.0, 360.0, 240.0, 15.0);
        fill(&mut e, W, H, &cov, 20, |_, _| 230);
        e.process(33.0);
        assert_eq!(e.candidates().len(), 1);
        assert!(e.debug_hand_region(0).is_some_and(|r| r.widest >= MIN_PALM_R));
    }

    #[test]
    fn two_hands_give_two_tracks() {
        let mut e = Engine::new();
        let mut cov = vec![0f32; W * H];
        shapes::hand(&mut cov, W, H, 150.0, 170.0, 62.0, 0.2, 10.0, [1.0; 5]);
        shapes::hand(&mut cov, W, H, 330.0, 330.0, 62.0, core::f32::consts::PI + 0.2, 10.0, [1.0; 5]);
        for _ in 0..4 {
            fill(&mut e, W, H, &cov, 22, |_, _| 222);
            e.process(0.0);
        }
        assert_eq!(e.stats()[stat::BLOBS], 2.0);
        assert_eq!(e.detections().len(), 2 * DET_STRIDE);
        let d = e.detections();
        assert_ne!(d[det::ID], d[DET_STRIDE + det::ID]);
    }

    /// A lamp of radius `r` in the middle of a darker room.
    fn lamp(r: f32, room: u8) -> impl Fn(usize, usize) -> u8 {
        move |x, y| {
            let (dx, dy) = (x as f32 - W as f32 * 0.5, y as f32 - H as f32 * 0.5);
            if dx * dx + dy * dy < r * r {
                230
            } else {
                room
            }
        }
    }

    #[test]
    fn lamp_in_a_dark_room_holds_a_hand() {
        // The lamp covers a fifth of the disc. The room around it is surround, not shadow.
        let mut e = Engine::new();
        let empty = vec![0f32; W * H];
        for _ in 0..3 {
            fill(&mut e, W, H, &empty, 22, lamp(100.0, 45));
            assert_eq!(e.process(0.0), 0);
            assert_eq!(status_of(&e), status::CLEAR);
        }
        assert!(e.stats()[stat::SHADOW_FRAC] < 0.05, "shadow fraction {}", e.stats()[stat::SHADOW_FRAC]);
        assert_eq!(e.stats()[stat::HINT] as u32, hint::NONE);
        let mut cov = vec![0f32; W * H];
        shapes::hand(&mut cov, W, H, 240.0, 240.0, 40.0, core::f32::consts::PI, 10.0, [1.0; 5]);
        for _ in 0..4 {
            fill(&mut e, W, H, &cov, 22, lamp(100.0, 45));
            e.process(0.0);
        }
        assert_eq!(status_of(&e), status::HAND);
        assert_eq!(e.detections().len(), DET_STRIDE);
        assert!(e.stats()[stat::SHADOW_FRAC] < 0.4, "the readout counts shadow inside the lamp: {}", e.stats()[stat::SHADOW_FRAC]);
    }

    #[test]
    fn dark_view_with_no_hand_made_out_is_overload() {
        // Dark over the right 60% and a slab across the lit rest: light on two sides, no hand to be seen.
        let mut cov = vec![0f32; W * H];
        for y in 0..H {
            for x in 0..W {
                if x > 192 || (160..320).contains(&y) {
                    cov[y * W + x] = 1.0;
                }
            }
        }
        let mut e = Engine::new();
        for _ in 0..3 {
            fill(&mut e, W, H, &cov, 18, |_, _| 220);
            assert_eq!(e.process(0.0), 0);
            assert_eq!(status_of(&e), status::OVERLOAD);
        }
        assert!(e.stats()[stat::SHADOW_FRAC] > OVERLOAD_FRAC, "shadow fraction {}", e.stats()[stat::SHADOW_FRAC]);
        assert_eq!(e.stats()[stat::HINT] as u32, hint::NONE, "the light is not small, the shadow is too large");
    }

    #[test]
    fn busy_backdrop_shows_only_sure_hands() {
        let busy = |x: usize, y: usize| if (x / 24 + y / 24) % 2 == 0 { 230 } else { 195 };
        let run = |cov: &[f32], light: &dyn Fn(usize, usize) -> u8| {
            let mut e = Engine::new();
            for _ in 0..4 {
                fill(&mut e, W, H, cov, 22, light);
                e.process(0.0);
            }
            (status_of(&e), e.stats()[stat::HINT] as u32, e.stats()[stat::BEST_SCORE])
        };
        // A hand with only the thumb out is a weak hand: shown on a plain wall, held back on a patterned one.
        let mut weak = vec![0f32; W * H];
        shapes::hand(&mut weak, W, H, 240.0, 240.0, 81.0, 0.0, 10.0, [1.0, 0.0, 0.0, 0.0, 0.0]);
        let (st, hi, score) = run(&weak, &|_, _| 222);
        assert!(score > 0.5 && score < BUSY_MIN_SCORE, "score {score}");
        assert_eq!((st, hi), (status::HAND, hint::NONE));
        let (st, hi, score) = run(&weak, &busy);
        assert!(score > 0.5 && score < BUSY_MIN_SCORE, "score {score}");
        assert_eq!((st, hi), (status::UNKNOWN_SHADOW, hint::BUSY));
        // An open hand is sure enough for any backdrop.
        let (open, _) = hand_cov(W, H, 0.0);
        let (st, hi, score) = run(&open, &busy);
        assert!(score > BUSY_MIN_SCORE, "score {score}");
        assert_eq!((st, hi), (status::HAND, hint::NONE));
    }

    #[test]
    fn busy_backdrop_scores_only_the_largest_blobs() {
        // Six bars, the widest on the left. On a plain wall all six are scored, on a patterned one the three largest.
        let mut cov = vec![0f32; W * H];
        for i in 0..6 {
            let x = 110.0 + i as f32 * 52.0;
            shapes::capsule(&mut cov, W, H, x, 170.0, x, 310.0, 16.0 - i as f32);
        }
        let run = |light: &dyn Fn(usize, usize) -> u8| {
            let mut e = Engine::new();
            for _ in 0..3 {
                fill(&mut e, W, H, &cov, 22, light);
                e.process(0.0);
            }
            let s = e.stats();
            (s[stat::BLOBS], s[stat::CANDIDATES], e.candidates().iter().map(|c| c.area).fold(f32::MAX, f32::min))
        };
        let (blobs, scored, smallest_plain) = run(&|_, _| 222);
        assert_eq!((blobs, scored), (6.0, 6.0));
        let (blobs, scored, smallest_busy) = run(&|x, y| if (x / 24 + y / 24) % 2 == 0 { 230 } else { 195 });
        assert_eq!((blobs, scored), (6.0, BUSY_MAX_SCORED as f32));
        assert!(smallest_busy > smallest_plain, "the largest blobs are the ones kept");
    }

    #[test]
    fn reset_restores_defaults() {
        let mut e = Engine::new();
        let (cov, _) = hand_cov(W, H, 0.0);
        e.set_param(param::MIN_SCORE, 1.0);
        for _ in 0..4 {
            fill(&mut e, W, H, &cov, 22, |_, _| 222);
            e.process(0.0);
        }
        e.reset();
        assert_eq!(status_of(&e), status::BOOT);
        for _ in 0..3 {
            fill(&mut e, W, H, &cov, 22, |_, _| 222);
            e.process(0.0);
        }
        assert_eq!(e.detections().len(), DET_STRIDE);
        assert_eq!(e.detections()[det::ID], 1.0);
        assert_eq!(e.stats()[stat::FRAMES], 3.0);
    }
}

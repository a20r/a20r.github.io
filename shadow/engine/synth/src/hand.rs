// Jointed 3D hand, projected orthographically to a 2D silhouette. Unit of length: palm width.
// Hand frame: +x toward the fingertips, -y toward the thumb, +z out of the palm (fingers curl to +z).

use crate::rng::Rng;
use crate::shape::Shape;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Gesture {
    Open,
    Fist,
    Point,
    Peace,
    Three,
    Four,
    ThumbUp,
    Horns,
    Pinch,
    Flat,
}

impl Gesture {
    pub const ALL: [Gesture; 10] = [
        Gesture::Open,
        Gesture::Fist,
        Gesture::Point,
        Gesture::Peace,
        Gesture::Three,
        Gesture::Four,
        Gesture::ThumbUp,
        Gesture::Horns,
        Gesture::Pinch,
        Gesture::Flat,
    ];
}

// Finger order in every array: index, middle, ring, little.
#[derive(Clone, Debug)]
pub struct HandPose {
    pub curl: [f32; 4],         // 0 straight .. 1 fully curled (two outer joints)
    pub bend: [f32; 4],         // knuckle flexion, 0 flat .. 1 folded toward the palm
    pub spread: [f32; 4],       // radians in the palm plane, negative = toward the thumb
    pub finger_len: [f32; 4],   // knuckle to tip
    pub finger_width: [f32; 4], // at the base
    pub thumb_out: f32,         // radians away from the index finger, in the palm plane
    pub thumb_fwd: f32,         // radians out of the palm plane, toward the palm side
    pub thumb_curl: f32,        // 0 straight .. 1 folded
    pub thumb_len: f32,         // the two free thumb segments
    pub thumb_width: f32,
    pub palm_len: f32,          // wrist crease to middle knuckle
    pub palm_thick: f32,
    pub wrist_width: f32,
    pub wrist_bend: f32,        // sideways bend of the forearm against the hand, radians
    pub arm_width: f32,         // forearm width near the elbow
    pub sleeve: f32,            // extra half width of a sleeve, 0 = bare arm
    pub sleeve_at: f32,         // cuff distance from the wrist
    pub roll: f32,              // rotation about the long axis, radians (narrows the hand)
    pub pitch: f32,             // fingers tilted toward the viewer, radians (shortens the hand)
}

#[derive(Clone, Copy, Debug)]
pub struct Placement {
    pub cx: f32,      // palm centre, pixels
    pub cy: f32,
    pub scale: f32,   // palm width, pixels
    pub angle: f32,   // direction the fingers point: 0 = +x, positive = clockwise on screen
    pub mirror: bool, // left or right hand
    pub arm_len: f32, // forearm length in palm widths, 0 = hand only
}

const N_FIELDS: usize = 34;
const TOGETHER: [f32; 4] = [0.025, 0.0, -0.025, -0.05];
const RELAXED: [f32; 4] = [-0.08, 0.0, 0.07, 0.16];
const WIDE: [f32; 4] = [-0.21, -0.03, 0.14, 0.35];
// knuckle positions relative to the middle knuckle (x) and the palm axis (y)
const MCP: [[f32; 2]; 4] = [[-0.035, -0.36], [0.0, -0.12], [-0.04, 0.115], [-0.14, 0.34]];
const SEG: [f32; 3] = [0.45, 0.28, 0.27];
const TAPER: [f32; 4] = [1.0, 0.93, 0.82, 0.7];
// where along the first finger segment the webbing attaches, and its half thickness
const WEB_AT: f32 = 0.36;
const WEB_R: f32 = 0.07;
const GROUP_PALM: u8 = 0;
const GROUP_THUMB: u8 = 5;
const GROUP_ARM: u8 = 6;
// forearm length from wrist to the widest point near the elbow
const ELBOW: f32 = 2.5;
// the forearm is narrowest this far behind the wrist
const NECK: f32 = 0.4;
// blend radius of the smooth union between palm, fingers, thumb and arm
const BLEND: f32 = 0.085;

#[derive(Clone, Copy)]
struct V3(f32, f32, f32);

impl V3 {
    fn add(self, o: V3) -> V3 {
        V3(self.0 + o.0, self.1 + o.1, self.2 + o.2)
    }
    fn mul(self, k: f32) -> V3 {
        V3(self.0 * k, self.1 * k, self.2 * k)
    }
    fn dot(self, o: V3) -> f32 {
        self.0 * o.0 + self.1 * o.1 + self.2 * o.2
    }
    fn unit(self) -> V3 {
        let l = self.dot(self).sqrt().max(1.0e-6);
        self.mul(1.0 / l)
    }
}

struct View {
    cr: f32,
    sr: f32,
    cp: f32,
    sp: f32,
    ca: f32,
    sa: f32,
    s: f32,
    cx: f32,
    cy: f32,
    m: f32,
}

impl View {
    fn new(pose: &HandPose, pl: &Placement) -> Self {
        let (sr, cr) = pose.roll.sin_cos();
        let (sp, cp) = pose.pitch.sin_cos();
        let (sa, ca) = pl.angle.sin_cos();
        let m = if pl.mirror { -1.0 } else { 1.0 };
        View { cr, sr, cp, sp, ca, sa, s: pl.scale, cx: pl.cx, cy: pl.cy, m }
    }

    // hand-frame point to hand-local 2D after roll and pitch
    fn local(&self, p: V3) -> (f32, f32) {
        let y1 = p.1 * self.cr - p.2 * self.sr;
        let z1 = p.1 * self.sr + p.2 * self.cr;
        (p.0 * self.cp + z1 * self.sp, y1 * self.m)
    }

    fn place(&self, l: (f32, f32)) -> (f32, f32) {
        (
            self.cx + self.s * (l.0 * self.ca - l.1 * self.sa),
            self.cy + self.s * (l.0 * self.sa + l.1 * self.ca),
        )
    }

    fn proj(&self, p: V3) -> (f32, f32) {
        self.place(self.local(p))
    }
}

impl HandPose {
    fn base() -> Self {
        HandPose {
            curl: [0.0; 4],
            bend: [0.0; 4],
            spread: RELAXED,
            finger_len: [1.04, 1.14, 1.06, 0.88],
            finger_width: [0.225, 0.23, 0.215, 0.19],
            thumb_out: 0.7,
            thumb_fwd: 0.15,
            thumb_curl: 0.05,
            thumb_len: 0.68,
            thumb_width: 0.28,
            palm_len: 1.03,
            palm_thick: 0.28,
            wrist_width: 0.64,
            wrist_bend: 0.0,
            arm_width: 1.0,
            sleeve: 0.0,
            sleeve_at: 0.5,
            roll: 0.0,
            pitch: 0.0,
        }
    }

    fn fold(&mut self, finger: usize) {
        self.curl[finger] = 1.0;
        self.bend[finger] = if finger == 0 { 0.93 } else { 0.96 };
        self.spread[finger] = TOGETHER[finger];
    }

    fn tuck_thumb(&mut self) {
        self.thumb_out = 0.42;
        self.thumb_fwd = 0.85;
        self.thumb_curl = 0.65;
    }

    pub fn preset(g: Gesture) -> Self {
        let mut p = Self::base();
        match g {
            Gesture::Open => {
                p.spread = WIDE;
                p.thumb_out = 0.9;
                p.thumb_fwd = 0.1;
                p.thumb_curl = 0.0;
            }
            Gesture::Fist => {
                (0..4).for_each(|i| p.fold(i));
                p.tuck_thumb();
            }
            Gesture::Point => {
                (1..4).for_each(|i| p.fold(i));
                p.spread[0] = -0.03;
                p.tuck_thumb();
            }
            Gesture::Peace => {
                (2..4).for_each(|i| p.fold(i));
                p.spread[0] = -0.2;
                p.spread[1] = 0.11;
                p.tuck_thumb();
            }
            Gesture::Three => {
                p.fold(3);
                p.spread = [-0.2, 0.0, 0.2, TOGETHER[3]];
                p.tuck_thumb();
            }
            Gesture::Four => {
                p.spread = [-0.13, -0.02, 0.09, 0.22];
                p.thumb_out = 0.2;
                p.thumb_fwd = 0.8;
                p.thumb_curl = 0.85;
            }
            Gesture::ThumbUp => {
                (0..4).for_each(|i| p.fold(i));
                p.thumb_out = 1.3;
                p.thumb_fwd = 0.05;
                p.thumb_curl = 0.0;
            }
            Gesture::Horns => {
                p.fold(1);
                p.fold(2);
                p.spread[0] = -0.12;
                p.spread[3] = 0.26;
                p.tuck_thumb();
            }
            Gesture::Pinch => {
                p.curl = [0.5, 0.22, 0.28, 0.34];
                p.bend = [0.45, 0.18, 0.24, 0.3];
                p.spread = [-0.03, 0.0, 0.04, 0.1];
                p.thumb_out = 0.45;
                p.thumb_fwd = 0.75;
                p.thumb_curl = 0.3;
                // the gap between thumb and finger only shows from the side
                p.roll = 1.15;
            }
            Gesture::Flat => {
                p.spread = TOGETHER;
                p.thumb_out = 0.2;
                p.thumb_fwd = 0.05;
                p.thumb_curl = 0.05;
            }
        }
        p
    }

    pub fn random(rng: &mut Rng) -> Self {
        let pick = |rng: &mut Rng| Gesture::ALL[rng.below(10) as usize];
        let mode = rng.f32();
        let mut p = if mode < 0.5 {
            let mut p = Self::preset(pick(rng));
            if rng.chance(0.25) {
                // any gesture can come with the thumb left sticking out
                p.thumb_out = rng.range(0.3, 1.3);
                p.thumb_fwd = rng.range(0.0, 0.4);
                p.thumb_curl = rng.range(0.0, 0.3);
            }
            p
        } else if mode < 0.75 {
            let a = Self::preset(pick(rng));
            let b = Self::preset(pick(rng));
            let t = rng.f32();
            let mut m = Self::lerp(&a, &b, t);
            // the side view of Pinch should not leak into every blend
            m.roll = if rng.chance(0.5) { m.roll } else { 0.0 };
            m
        } else {
            let mut p = Self::base();
            for i in 0..4 {
                let r = rng.f32();
                if r < 0.55 {
                    p.curl[i] = rng.range(0.0, 0.2);
                    p.bend[i] = rng.range(-0.05, 0.25);
                } else if r < 0.85 {
                    p.curl[i] = rng.range(0.8, 1.0);
                    p.bend[i] = rng.range(0.7, 1.0);
                } else {
                    p.curl[i] = rng.range(0.25, 0.75);
                    p.bend[i] = rng.range(0.15, 0.75);
                }
            }
            let fan = rng.range(0.0, 1.1);
            for i in 0..4 {
                p.spread[i] = TOGETHER[i] + (WIDE[i] - TOGETHER[i]) * fan;
            }
            p.thumb_out = rng.range(0.15, 1.3);
            p.thumb_fwd = rng.range(0.0, 0.8);
            p.thumb_curl = rng.range(0.0, 0.9);
            p
        };

        for i in 0..4 {
            // a folded finger pulls in line with its neighbours
            let open = 1.0 - p.curl[i].clamp(0.0, 1.0) * p.bend[i].clamp(0.0, 1.0);
            p.curl[i] = (p.curl[i] + 0.06 * rng.normal()).clamp(0.0, 1.0);
            p.bend[i] = (p.bend[i] + 0.07 * rng.normal()).clamp(-0.08, 1.0);
            p.spread[i] += 0.05 * rng.normal() * open;
        }
        // keep neighbours from crossing over each other
        for i in 1..4 {
            p.spread[i] = p.spread[i].max(p.spread[i - 1] - 0.12);
        }
        if rng.chance(0.3) {
            // a loose hand: straight fingers droop a little
            let droop = rng.range(0.05, 0.3);
            for i in 0..4 {
                if p.curl[i] < 0.3 {
                    p.curl[i] += droop * rng.range(0.5, 1.2);
                    p.bend[i] += droop * rng.range(0.3, 1.0);
                }
            }
        }
        p.thumb_out = (p.thumb_out + 0.12 * rng.normal()).clamp(0.1, 1.45);
        p.thumb_fwd = (p.thumb_fwd + 0.1 * rng.normal()).clamp(-0.1, 0.95);
        p.thumb_curl = (p.thumb_curl + 0.08 * rng.normal()).clamp(0.0, 1.0);

        let len = rng.range(0.9, 1.1);
        let girth = rng.range(0.86, 1.2);
        for i in 0..4 {
            p.finger_len[i] *= len * (1.0 + 0.03 * rng.normal());
            p.finger_width[i] *= girth * (1.0 + 0.03 * rng.normal());
        }
        p.thumb_len *= len * rng.range(0.92, 1.1);
        p.thumb_width *= girth * rng.range(0.94, 1.06);
        p.palm_len *= rng.range(0.93, 1.1);
        p.palm_thick *= rng.range(0.9, 1.2);
        p.wrist_width = rng.range(0.56, 0.8);
        p.wrist_bend = (0.16 * rng.normal()).clamp(-0.5, 0.5);
        p.arm_width = rng.range(0.8, 1.5);
        if rng.chance(0.35) {
            p.sleeve = rng.range(0.05, 0.28);
            p.sleeve_at = rng.range(0.05, 1.3);
        }

        let v = rng.f32();
        let roll = if v < 0.55 {
            0.22 * rng.normal()
        } else if v < 0.85 {
            rng.range(-0.95, 0.95)
        } else {
            rng.range(0.95, 1.5) * if rng.chance(0.5) { 1.0 } else { -1.0 }
        };
        p.roll = (p.roll + roll).clamp(-1.55, 1.55);
        p.pitch = (0.25 * rng.normal()).clamp(-0.85, 0.85);
        p
    }

    pub fn lerp(a: &HandPose, b: &HandPose, t: f32) -> HandPose {
        let (fa, fb) = (a.fields(), b.fields());
        let mut f = [0.0; N_FIELDS];
        for i in 0..N_FIELDS {
            f[i] = fa[i] + (fb[i] - fa[i]) * t;
        }
        Self::from_fields(&f)
    }

    fn fields(&self) -> [f32; N_FIELDS] {
        let mut f = [0.0; N_FIELDS];
        f[0..4].copy_from_slice(&self.curl);
        f[4..8].copy_from_slice(&self.bend);
        f[8..12].copy_from_slice(&self.spread);
        f[12..16].copy_from_slice(&self.finger_len);
        f[16..20].copy_from_slice(&self.finger_width);
        let rest = [
            self.thumb_out,
            self.thumb_fwd,
            self.thumb_curl,
            self.thumb_len,
            self.thumb_width,
            self.palm_len,
            self.palm_thick,
            self.wrist_width,
            self.wrist_bend,
            self.arm_width,
            self.sleeve,
            self.sleeve_at,
            self.roll,
            self.pitch,
        ];
        f[20..].copy_from_slice(&rest);
        f
    }

    fn from_fields(f: &[f32; N_FIELDS]) -> Self {
        let four = |i: usize| [f[i], f[i + 1], f[i + 2], f[i + 3]];
        HandPose {
            curl: four(0),
            bend: four(4),
            spread: four(8),
            finger_len: four(12),
            finger_width: four(16),
            thumb_out: f[20],
            thumb_fwd: f[21],
            thumb_curl: f[22],
            thumb_len: f[23],
            thumb_width: f[24],
            palm_len: f[25],
            palm_thick: f[26],
            wrist_width: f[27],
            wrist_bend: f[28],
            arm_width: f[29],
            sleeve: f[30],
            sleeve_at: f[31],
            roll: f[32],
            pitch: f[33],
        }
    }
}

// Appends the hand to sh and returns the box of the hand without the forearm.
pub(crate) fn build_hand(pose: &HandPose, pl: &Placement, sh: &mut Shape) -> [f32; 4] {
    let v = View::new(pose, pl);
    let s = pl.scale;
    sh.k = BLEND * s;

    let xm = 0.45 * pose.palm_len;
    let xw = -0.55 * pose.palm_len;
    let rp = 0.5 * pose.palm_thick;
    let wy = (0.5 * pose.wrist_width - rp).max(0.02);
    // the outline is drawn for a 0.13 rim, keep the palm one unit wide for other thicknesses
    let dy = 0.13 - rp;

    // finger joints: knuckle, two middle joints, tip centre
    let mut joints = [[(0.0, 0.0); 4]; 4];
    let mut radii = [[0.0; 4]; 4];
    let mut anchors = [(0.0, 0.0); 4];
    for i in 0..4 {
        let (ss, cs) = pose.spread[i].sin_cos();
        let len = pose.finger_len[i];
        let r0 = 0.5 * pose.finger_width[i];
        let a1 = pose.bend[i] * 1.5;
        let a2 = a1 + pose.curl[i] * 1.9;
        let a3 = a2 + pose.curl[i] * 1.25;
        let mut p = V3(xm + MCP[i][0], MCP[i][1], 0.0);
        joints[i][0] = v.proj(p);
        radii[i][0] = r0;
        for (j, a) in [a1, a2, a3].iter().enumerate() {
            let r = r0 * TAPER[j + 1];
            // the last joint centre sits one tip radius short of the fingertip
            let seg = (SEG[j] * len - if j == 2 { r } else { 0.0 }).max(0.0);
            let (sa, ca) = a.sin_cos();
            let dir = V3(cs * ca, ss * ca, sa);
            if j == 0 {
                anchors[i] = v.proj(p.add(dir.mul(WEB_AT * seg)));
            }
            p = p.add(dir.mul(seg));
            joints[i][j + 1] = v.proj(p);
            radii[i][j + 1] = r;
        }
    }

    let rt = 0.5 * pose.thumb_width;
    // the metacarpal swings out less than the free thumb does
    let (sm, cm) = (0.3 + 0.45 * pose.thumb_out).sin_cos();
    let (smf, cmf) = (0.7 * pose.thumb_fwd).sin_cos();
    let (so, co) = pose.thumb_out.sin_cos();
    let (sf, cf) = pose.thumb_fwd.sin_cos();
    let cmc = V3(xw + 0.2, -0.25, 0.05);
    let m = V3(cm * cmf, -sm * cmf, smf);
    let d = V3(co * cf, -so * cf, sf);
    // the thumb folds across the palm, partly out of the palm plane
    let f0 = V3(so * 0.75, co * 0.75, 0.66);
    let f = f0.add(d.mul(-f0.dot(d))).unit();
    let t1 = pose.thumb_curl * 0.9;
    let t2 = t1 + pose.thumb_curl * 1.4;
    let d1 = d.mul(t1.cos()).add(f.mul(t1.sin()));
    let d2 = d.mul(t2.cos()).add(f.mul(t2.sin()));
    let mcp = cmc.add(m.mul(0.46));
    let ip = mcp.add(d1.mul(0.54 * pose.thumb_len));
    let tip = ip.add(d2.mul((0.46 * pose.thumb_len - 0.76 * rt).max(0.0)));
    let (q0, q1, q2, q3) = (v.proj(cmc), v.proj(mcp), v.proj(ip), v.proj(tip));

    // palm: widest at the knuckles, narrowing steadily to the wrist
    let heel = wy + 0.03;
    let palm = [
        V3(xm + MCP[0][0], MCP[0][1] - dy, 0.0),
        V3(xm + MCP[1][0], MCP[1][1], 0.0),
        V3(xm + MCP[2][0], MCP[2][1], 0.0),
        V3(xm + MCP[3][0], MCP[3][1] + dy, 0.0),
        V3(xw + 0.5, 0.5 * (MCP[3][1] + dy + heel) + 0.035, 0.0),
        V3(xw + rp, heel, 0.0),
        V3(xw + rp, -heel, 0.0),
        V3(xw + 0.4, -0.31 - dy, 0.0),
    ];
    let mut pts = [(0.0, 0.0); 8];
    for (o, p) in pts.iter_mut().zip(palm.iter()) {
        *o = v.proj(*p);
    }
    sh.poly(&pts, rp * s, GROUP_PALM);

    // skin between thumb and index finger, with a hollow free edge
    let wa = V3(xm + MCP[0][0] - 0.06, MCP[0][1] - dy, 0.0);
    let wb = mcp.add(d1.mul(0.3 * pose.thumb_len));
    let mid = wa.add(wb).mul(0.5);
    let wm = mid.add(cmc.add(mid.mul(-1.0)).mul(0.25));
    let web = [v.proj(wa), v.proj(wm), v.proj(wb), q0];
    sh.poly(&web, 0.05 * s, GROUP_PALM);

    // pads at the heel of the hand, they only show when the hand is seen from the side
    let pad_a = v.proj(V3(xw + 0.27, -0.1, 0.17));
    let pad_b = v.proj(V3(xw + 0.3, 0.15, 0.13));
    sh.cone(pad_a, pad_b, 0.2 * s, 0.17 * s, GROUP_PALM);

    // webbing: skin strung between neighbouring fingers a little above the knuckles
    for i in 0..3 {
        sh.cone(anchors[i], anchors[i + 1], WEB_R * s, WEB_R * s, GROUP_PALM);
    }

    for i in 0..4 {
        for j in 0..3 {
            sh.cone(joints[i][j], joints[i][j + 1], radii[i][j] * s, radii[i][j + 1] * s, 1 + i as u8);
        }
    }

    sh.cone(q0, q1, 1.3 * rt * s, 1.06 * rt * s, GROUP_THUMB);
    sh.cone(q1, q2, 1.06 * rt * s, 0.92 * rt * s, GROUP_THUMB);
    sh.cone(q2, q3, 0.92 * rt * s, 0.76 * rt * s, GROUP_THUMB);

    let mut bb = sh.bbox_upto(GROUP_THUMB);
    // the smooth union can push the outline out by a quarter of the blend radius
    let grow = 0.25 * BLEND * s;
    bb = [bb[0] - grow, bb[1] - grow, bb[2] + grow, bb[3] + grow];

    if pl.arm_len > 0.0 {
        // the back of the hand runs flush into the forearm, so the arm axis sits toward the palm side
        let root = V3(xw + 0.16, 0.0, 0.07);
        let (sb, cb) = pose.wrist_bend.sin_cos();
        let l0 = v.local(root);
        let l1 = v.local(root.add(V3(-cb, sb, 0.0)));
        let (mut dx, mut dy) = (l1.0 - l0.0, l1.1 - l0.1);
        let dl = (dx * dx + dy * dy).sqrt();
        // a forearm pointing at the viewer still has to go somewhere in the picture
        if dl < 0.3 {
            dx = -1.0;
            dy = 0.0;
        } else {
            dx /= dl;
            dy /= dl;
        }
        let along = |t: f32| v.place((l0.0 + dx * t, l0.1 + dy * t));
        let side = |t: f32, o: f32| v.place((l0.0 + dx * t - dy * o, l0.1 + dy * t + dx * o));
        let ww = pose.wrist_width;
        let rw = 0.5 * ((ww * v.cr).powi(2) + (0.7 * ww * v.sr).powi(2)).sqrt();
        let re = (0.52 * pose.arm_width).max(rw * 1.05);
        // widest at the heel of the hand, narrowest just behind the wrist, then slowly wider
        let knots = [(0.0, rw + 0.03), (NECK, rw), (ELBOW, re), (pl.arm_len.max(ELBOW), re)];
        let radius = |t: f32| {
            let mut r = knots[3].1;
            for i in 0..3 {
                let (a, b) = (knots[i], knots[i + 1]);
                if t < b.0 {
                    r = a.1 + (b.1 - a.1) * ((t - a.0) / (b.0 - a.0).max(1.0e-3)).clamp(0.0, 1.0);
                    break;
                }
            }
            r
        };
        let len = pl.arm_len;
        for i in 0..3 {
            let (a, b) = (knots[i].0, knots[i + 1].0.min(len));
            if b > a {
                sh.cone(along(a), along(b), radius(a) * s, radius(b) * s, GROUP_ARM);
            }
        }
        let t0 = pose.sleeve_at.max(0.0);
        // a cuff with next to no sleeve behind it reads as a box, not as clothing
        if pose.sleeve > 0.01 && len > t0 + 0.6 {
            let e = pose.sleeve - 0.03;
            let mid = ELBOW.clamp(t0, len);
            let quad = [
                side(t0, radius(t0) + e),
                side(mid, radius(mid) + e),
                side(len, radius(len) + e),
                side(len, -radius(len) - e),
                side(mid, -radius(mid) - e),
                side(t0, -radius(t0) - e),
            ];
            sh.poly(&quad, 0.03 * s, GROUP_ARM);
        }
    }
    bb
}

pub fn render_hand(pose: &HandPose, place: &Placement, w: usize, h: usize, out: &mut [f32]) {
    render_hand_soft(pose, place, w, h, out, 1.0);
}

// Same as render_hand with a chosen edge ramp width in pixels.
pub fn render_hand_soft(pose: &HandPose, place: &Placement, w: usize, h: usize, out: &mut [f32], edge: f32) {
    let mut sh = Shape::new();
    build_hand(pose, place, &mut sh);
    sh.raster(w, h, out, edge);
}

pub fn hand_bbox(pose: &HandPose, place: &Placement) -> (f32, f32, f32, f32) {
    let mut sh = Shape::new();
    let hand_only = Placement { arm_len: 0.0, ..*place };
    let bb = build_hand(pose, &hand_only, &mut sh);
    (bb[0], bb[1], bb[2], bb[3])
}

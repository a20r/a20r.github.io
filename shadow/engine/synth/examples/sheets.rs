// Dumps contact sheets as PGM/PPM. Usage: sheets <out_dir>

use std::fs;
use std::io::Write;
use umbra_synth::*;

struct Sheet {
    cols: usize,
    rows: usize,
    cell: usize,
    px: Vec<u8>,
}

impl Sheet {
    fn new(cols: usize, rows: usize, cell: usize) -> Self {
        let (w, h) = (cols * (cell + 1) + 1, rows * (cell + 1) + 1);
        Sheet { cols, rows, cell, px: vec![96; w * h] }
    }

    fn width(&self) -> usize {
        self.cols * (self.cell + 1) + 1
    }

    fn put(&mut self, col: usize, row: usize, gray: &[u8]) {
        let w = self.width();
        let (x0, y0) = (1 + col * (self.cell + 1), 1 + row * (self.cell + 1));
        for y in 0..self.cell {
            let dst = (y0 + y) * w + x0;
            self.px[dst..dst + self.cell].copy_from_slice(&gray[y * self.cell..(y + 1) * self.cell]);
        }
    }

    fn put_cov(&mut self, col: usize, row: usize, cov: &[f32]) {
        let gray: Vec<u8> = cov.iter().map(|c| (255.0 * (1.0 - c)) as u8).collect();
        self.put(col, row, &gray);
    }

    fn save(&self, dir: &str, name: &str) {
        let (w, h) = (self.width(), self.rows * (self.cell + 1) + 1);
        let mut f = fs::File::create(format!("{dir}/{name}.pgm")).unwrap();
        write!(f, "P5\n{w} {h}\n255\n").unwrap();
        f.write_all(&self.px).unwrap();
    }
}

fn save_rgb(dir: &str, name: &str, w: usize, h: usize, rgb: &[u8]) {
    let mut f = fs::File::create(format!("{dir}/{name}.ppm")).unwrap();
    write!(f, "P6\n{w} {h}\n255\n").unwrap();
    f.write_all(rgb).unwrap();
}

fn demo_grid(dir: &str, name: &str, t0: f64, dt: f64) {
    const N: usize = 512;
    let (cols, rows) = (4, 3);
    let mut scene = DemoScene::new(1);
    let mut frame = vec![0u8; N * N * 4];
    let mut rgb = vec![0u8; cols * N * rows * N * 3];
    for i in 0..cols * rows {
        scene.render_rgba(t0 + dt * i as f64, N, N, &mut frame);
        let (ox, oy) = ((i % cols) * N, (i / cols) * N);
        for y in 0..N {
            for x in 0..N {
                let s = (y * N + x) * 4;
                let d = ((oy + y) * cols * N + ox + x) * 3;
                rgb[d..d + 3].copy_from_slice(&frame[s..s + 3]);
            }
        }
    }
    save_rgb(dir, name, cols * N, rows * N, &rgb);
}

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| ".".to_string());
    fs::create_dir_all(&dir).unwrap();
    let tau = std::f32::consts::TAU;

    // (a) 100 random hands
    let c = 96;
    let mut sheet = Sheet::new(10, 10, c);
    let mut rng = Rng::new(2019);
    for i in 0..100 {
        let pose = HandPose::random(&mut rng);
        let angle = rng.range(0.0, tau);
        let scale = c as f32 * rng.range(0.24, 0.3);
        let place = Placement {
            cx: 0.5 * c as f32 - 0.4 * scale * angle.cos(),
            cy: 0.5 * c as f32 - 0.4 * scale * angle.sin(),
            scale,
            angle,
            mirror: rng.chance(0.5),
            arm_len: if rng.chance(0.7) { 8.0 } else { rng.range(0.0, 0.6) },
        };
        let mut cov = vec![0.0; c * c];
        render_hand(&pose, &place, c, c, &mut cov);
        sheet.put_cov(i % 10, i / 10, &cov);
    }
    sheet.save(&dir, "a_random_hands");

    // the same generator at a size where joints and webbing can be judged
    let c4 = 192;
    let mut sheet = Sheet::new(6, 4, c4);
    let mut rng = Rng::new(77);
    for i in 0..24 {
        let pose = HandPose::random(&mut rng);
        let angle = -0.25 * tau + rng.range(-0.6, 0.6);
        let scale = c4 as f32 * 0.26;
        let place = Placement {
            cx: 0.5 * c4 as f32 - 0.4 * scale * angle.cos(),
            cy: 0.5 * c4 as f32 - 0.4 * scale * angle.sin(),
            scale,
            angle,
            mirror: rng.chance(0.5),
            arm_len: 8.0,
        };
        let mut cov = vec![0.0; c4 * c4];
        render_hand(&pose, &place, c4, c4, &mut cov);
        sheet.put_cov(i % 6, i / 6, &cov);
    }
    sheet.save(&dir, "a2_random_big");

    // (b) every preset in 8 rotations
    let mut sheet = Sheet::new(8, 10, c);
    for (row, g) in Gesture::ALL.iter().enumerate() {
        let pose = HandPose::preset(*g);
        for col in 0..8 {
            let angle = col as f32 * tau / 8.0;
            let scale = c as f32 * 0.27;
            let place = Placement {
                cx: 0.5 * c as f32 - 0.45 * scale * angle.cos(),
                cy: 0.5 * c as f32 - 0.45 * scale * angle.sin(),
                scale,
                angle,
                mirror: false,
                arm_len: 8.0,
            };
            let mut cov = vec![0.0; c * c];
            render_hand(&pose, &place, c, c, &mut cov);
            sheet.put_cov(col, row, &cov);
        }
    }
    sheet.save(&dir, "b_presets_rotations");

    // presets large, fingers up, for a close look at the anatomy
    let big = 256;
    let mut sheet = Sheet::new(5, 2, big);
    for (i, g) in Gesture::ALL.iter().enumerate() {
        let pose = HandPose::preset(*g);
        let place = Placement {
            cx: 0.5 * big as f32,
            cy: 0.58 * big as f32,
            scale: big as f32 * 0.27,
            angle: -0.25 * tau,
            mirror: false,
            arm_len: 1.2,
        };
        let mut cov = vec![0.0; big * big];
        render_hand(&pose, &place, big, big, &mut cov);
        sheet.put_cov(i % 5, i / 5, &cov);
    }
    sheet.save(&dir, "b2_presets_big");

    // blends between presets, to judge half curled fingers
    let pairs = [
        (Gesture::Open, Gesture::Fist),
        (Gesture::Flat, Gesture::Fist),
        (Gesture::Open, Gesture::Pinch),
        (Gesture::Peace, Gesture::ThumbUp),
        (Gesture::Four, Gesture::Point),
    ];
    let c5 = 160;
    let mut sheet = Sheet::new(7, pairs.len(), c5);
    for (row, (a, b)) in pairs.iter().enumerate() {
        for col in 0..7 {
            let pose = HandPose::lerp(&HandPose::preset(*a), &HandPose::preset(*b), col as f32 / 6.0);
            let place = Placement {
                cx: 0.5 * c5 as f32,
                cy: 0.6 * c5 as f32,
                scale: c5 as f32 * 0.27,
                angle: -0.25 * tau,
                mirror: false,
                arm_len: 1.0,
            };
            let mut cov = vec![0.0; c5 * c5];
            render_hand(&pose, &place, c5, c5, &mut cov);
            sheet.put_cov(col, row, &cov);
        }
    }
    sheet.save(&dir, "b4_blends");

    // presets under roll (first 7 columns) and pitch (last 4)
    let views: [(f32, f32); 11] = [
        (-1.5, 0.0),
        (-1.0, 0.0),
        (-0.5, 0.0),
        (0.0, 0.0),
        (0.5, 0.0),
        (1.0, 0.0),
        (1.5, 0.0),
        (0.0, -0.8),
        (0.0, -0.4),
        (0.0, 0.4),
        (0.0, 0.8),
    ];
    let c2 = 128;
    let mut sheet = Sheet::new(views.len(), 10, c2);
    for (row, g) in Gesture::ALL.iter().enumerate() {
        for (col, v) in views.iter().enumerate() {
            let mut pose = HandPose::preset(*g);
            pose.roll = v.0;
            pose.pitch = v.1;
            let place = Placement {
                cx: 0.5 * c2 as f32,
                cy: 0.6 * c2 as f32,
                scale: c2 as f32 * 0.27,
                angle: -0.25 * tau,
                mirror: false,
                arm_len: 1.0,
            };
            let mut cov = vec![0.0; c2 * c2];
            render_hand(&pose, &place, c2, c2, &mut cov);
            sheet.put_cov(col, row, &cov);
        }
    }
    sheet.save(&dir, "b3_presets_views");

    // (c) every negative kind, 8 draws each
    let mut sheet = Sheet::new(8, NegKind::ALL.len(), c);
    let mut rng = Rng::new(2049);
    for (row, k) in NegKind::ALL.iter().enumerate() {
        for col in 0..8 {
            let mut cov = vec![0.0; c * c];
            render_negative(*k, &mut rng, c, c, &mut cov);
            sheet.put_cov(col, row, &cov);
        }
    }
    sheet.save(&dir, "c_negatives");

    // a closer look at the figurative negatives
    let c3 = 192;
    let kinds = [NegKind::Unicorn, NegKind::Bust, NegKind::Arm, NegKind::Text, NegKind::Blob];
    let mut sheet = Sheet::new(5, kinds.len(), c3);
    let mut rng = Rng::new(7);
    for (row, k) in kinds.iter().enumerate() {
        for col in 0..5 {
            let mut cov = vec![0.0; c3 * c3];
            let rot = if col == 0 { 0.0 } else { rng.range(-0.5, 0.5) };
            render_negative_at(*k, &mut rng, 96.0, 96.0, 150.0, rot, c3, c3, &mut cov);
            sheet.put_cov(col, row, &cov);
        }
    }
    sheet.save(&dir, "c2_negatives_big");

    // (d) panel thumbnails
    let c = 64;
    for kind in 0..2u32 {
        let mut sheet = Sheet::new(8, 8, c);
        let mut gray = vec![0u8; c * c];
        for i in 0..64 {
            sample(kind, i as u32, c, &mut gray);
            sheet.put(i % 8, i / 8, &gray);
        }
        sheet.save(&dir, if kind == 0 { "d_samples_hand" } else { "d_samples_not_hand" });
    }

    // (e) simulation frames
    demo_grid(&dir, "e_demo", 0.0, 700.0);
    demo_grid(&dir, "e2_demo_long", 2000.0, 3100.0);
}

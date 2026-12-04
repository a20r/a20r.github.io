use std::f32::consts::{FRAC_PI_2, TAU};
use umbra_synth::*;

fn up(c: usize, scale: f32, arm_len: f32) -> Placement {
    Placement { cx: 0.5 * c as f32, cy: 0.5 * c as f32, scale, angle: -FRAC_PI_2, mirror: false, arm_len }
}

fn random_place(rng: &mut Rng, c: usize) -> Placement {
    let angle = rng.range(0.0, TAU);
    let scale = c as f32 * rng.range(0.12, 0.2);
    Placement {
        cx: 0.5 * c as f32 + rng.range(-8.0, 8.0),
        cy: 0.5 * c as f32 + rng.range(-8.0, 8.0),
        scale,
        angle,
        mirror: rng.chance(0.5),
        arm_len: 0.0,
    }
}

// extent of the pixels that are more shadow than light: x0, y0, x1, y1 as pixel edges
fn extent(cov: &[f32], w: usize) -> Option<(f32, f32, f32, f32)> {
    let mut e: Option<(f32, f32, f32, f32)> = None;
    for (i, c) in cov.iter().enumerate() {
        if *c > 0.5 {
            let (x, y) = ((i % w) as f32, (i / w) as f32);
            e = Some(match e {
                None => (x, y, x + 1.0, y + 1.0),
                Some(b) => (b.0.min(x), b.1.min(y), b.2.max(x + 1.0), b.3.max(y + 1.0)),
            });
        }
    }
    e
}

fn components(cov: &[f32], w: usize, h: usize) -> usize {
    let mut seen = vec![false; w * h];
    let mut stack = Vec::new();
    let mut n = 0;
    for start in 0..w * h {
        if seen[start] || cov[start] <= 0.5 {
            continue;
        }
        n += 1;
        seen[start] = true;
        stack.push(start);
        while let Some(i) = stack.pop() {
            let (x, y) = (i % w, i / w);
            let mut visit = |j: usize| {
                if !seen[j] && cov[j] > 0.5 {
                    seen[j] = true;
                    stack.push(j);
                }
            };
            if x > 0 {
                visit(i - 1);
            }
            if x + 1 < w {
                visit(i + 1);
            }
            if y > 0 {
                visit(i - w);
            }
            if y + 1 < h {
                visit(i + w);
            }
        }
    }
    n
}

fn luma(px: &[u8]) -> f32 {
    0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32
}

#[test]
fn rng_is_deterministic_and_in_range() {
    let mut a = Rng::new(42);
    let mut b = Rng::new(42);
    let mut c = Rng::new(43);
    let mut same = 0;
    for _ in 0..1000 {
        let v = a.next_u32();
        assert_eq!(v, b.next_u32());
        same += (v == c.next_u32()) as u32;
    }
    assert!(same < 3);
    let mut r = Rng::new(7);
    let (mut sum, mut sq, mut hits) = (0.0f64, 0.0f64, 0);
    for _ in 0..20000 {
        let f = r.f32();
        assert!((0.0..1.0).contains(&f));
        let v = r.range(-3.0, 5.0);
        assert!((-3.0..5.0).contains(&v));
        let n = r.normal();
        assert!(n.is_finite());
        sum += n as f64;
        sq += (n * n) as f64;
        hits += r.chance(0.25) as u32;
        assert!(!r.chance(0.0));
        assert!(r.chance(1.0));
    }
    let mean = sum / 20000.0;
    let var = sq / 20000.0 - mean * mean;
    assert!(mean.abs() < 0.03, "mean {mean}");
    assert!((var - 1.0).abs() < 0.05, "var {var}");
    assert!((hits as f64 / 20000.0 - 0.25).abs() < 0.02);
}

#[test]
fn every_preset_renders_a_solid_shape() {
    let c = 200;
    for g in Gesture::ALL {
        let pose = HandPose::preset(g);
        for rot in 0..8 {
            for mirror in [false, true] {
                for arm_len in [0.0, 6.0] {
                    let place = Placement { angle: rot as f32 * TAU / 8.0, mirror, ..up(c, 36.0, arm_len) };
                    let mut cov = vec![0.0; c * c];
                    render_hand(&pose, &place, c, c, &mut cov);
                    assert!(cov.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v)));
                    let area: f32 = cov.iter().sum();
                    // even a fist covers most of one palm square
                    assert!(area > 0.8 * 36.0 * 36.0, "{g:?} area {area}");
                    assert!(area < 0.5 * (c * c) as f32, "{g:?} area {area}");
                    assert_eq!(components(&cov, c, c), 1, "{g:?} rot {rot} arm {arm_len}");
                }
            }
        }
    }
}

#[test]
fn random_hands_are_one_blob_with_unit_coverage() {
    let c = 220;
    let mut rng = Rng::new(11);
    let mut cov = vec![0.0; c * c];
    for i in 0..600 {
        let pose = HandPose::random(&mut rng);
        let mut place = random_place(&mut rng, c);
        place.arm_len = if i % 2 == 0 { 0.0 } else { 7.0 };
        cov.fill(0.0);
        render_hand(&pose, &place, c, c, &mut cov);
        assert!(cov.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v)));
        let area: f32 = cov.iter().sum();
        assert!(area > 0.3 * place.scale * place.scale, "hand {i} area {area}");
        assert_eq!(components(&cov, c, c), 1, "hand {i} {pose:?} {place:?}");
    }
}

#[test]
fn random_poses_are_varied() {
    let mut rng = Rng::new(3);
    let (mut rolled, mut fists, mut open, mut sleeves) = (0, 0, 0, 0);
    for _ in 0..2000 {
        let p = HandPose::random(&mut rng);
        rolled += (p.roll.abs() > 0.8) as u32;
        fists += p.curl.iter().all(|c| *c > 0.7) as u32;
        open += p.curl.iter().all(|c| *c < 0.3) as u32;
        sleeves += (p.sleeve > 0.0) as u32;
        assert!(p.curl.iter().all(|c| (0.0..=1.0).contains(c)));
        assert!(p.roll.abs() <= 1.56 && p.pitch.abs() <= 0.86);
        assert!(p.finger_len.iter().all(|l| *l > 0.6 && *l < 1.4));
    }
    assert!(rolled > 200 && rolled < 1200, "rolled {rolled}");
    assert!(fists > 100, "fists {fists}");
    assert!(open > 100, "open {open}");
    assert!(sleeves > 400 && sleeves < 1000, "sleeves {sleeves}");
}

#[test]
fn render_max_blends() {
    let c = 96;
    let pose = HandPose::preset(Gesture::Open);
    let place = up(c, 24.0, 4.0);
    let mut plain = vec![0.0; c * c];
    render_hand(&pose, &place, c, c, &mut plain);
    let mut pre = vec![0.3; c * c];
    render_hand(&pose, &place, c, c, &mut pre);
    for (a, b) in plain.iter().zip(pre.iter()) {
        assert!((b - a.max(0.3)).abs() < 1.0e-6);
    }
    // off-frame and degenerate requests must not panic or write
    let mut small = vec![0.0; 4];
    render_hand(&pose, &place, c, c, &mut small);
    let far = Placement { cx: -5000.0, cy: 9000.0, ..place };
    let mut cov = vec![0.0; c * c];
    render_hand(&pose, &Placement { arm_len: 0.0, ..far }, c, c, &mut cov);
    assert!(cov.iter().all(|v| *v == 0.0));
    render_hand(&pose, &place, 0, 0, &mut []);
}

#[test]
fn bbox_holds_the_hand_and_not_the_forearm() {
    let c = 260;
    let mut rng = Rng::new(21);
    let mut poses: Vec<HandPose> = Gesture::ALL.iter().map(|g| HandPose::preset(*g)).collect();
    for _ in 0..300 {
        poses.push(HandPose::random(&mut rng));
    }
    let mut cov = vec![0.0; c * c];
    for (i, pose) in poses.iter().enumerate() {
        let place = random_place(&mut rng, c);
        let bb = hand_bbox(pose, &place);
        cov.fill(0.0);
        render_hand(pose, &place, c, c, &mut cov);
        let e = extent(&cov, c).expect("hand rendered");
        let tol = 0.75;
        assert!(e.0 >= bb.0 - tol && e.1 >= bb.1 - tol && e.2 <= bb.2 + tol && e.3 <= bb.3 + tol, "pose {i}: {e:?} outside {bb:?}");
        let slack = 0.05 * place.scale + 1.5;
        assert!(e.0 - bb.0 < slack && e.1 - bb.1 < slack && bb.2 - e.2 < slack && bb.3 - e.3 < slack, "pose {i}: {bb:?} loose around {e:?}");

        // the forearm changes the picture but not the box
        let with_arm = Placement { arm_len: 5.0, ..place };
        assert_eq!(hand_bbox(pose, &with_arm), bb);
        let mut arm = vec![0.0; c * c];
        render_hand(pose, &with_arm, c, c, &mut arm);
        let mut outside = 0.0;
        for (j, (a, b)) in arm.iter().zip(cov.iter()).enumerate() {
            assert!(*a >= *b - 1.0e-4, "arm render lost part of the hand");
            let (x, y) = ((j % c) as f32 + 0.5, (j / c) as f32 + 0.5);
            if x < bb.0 || x > bb.2 || y < bb.1 || y > bb.3 {
                outside += *a;
            }
        }
        assert!(outside > 0.5 * place.scale * place.scale, "pose {i}: forearm area outside box {outside}");
    }
}

#[test]
fn placement_conventions() {
    let c = 240;
    let pose = HandPose::preset(Gesture::Flat);
    // angle 0 points the fingers along +x, a quarter turn clockwise points them down the screen
    let right = hand_bbox(&pose, &Placement { angle: 0.0, ..up(c, 40.0, 0.0) });
    assert!(right.2 - 120.0 > 1.8 * (120.0 - right.0));
    let down = hand_bbox(&pose, &Placement { angle: FRAC_PI_2, ..up(c, 40.0, 0.0) });
    assert!(down.3 - 120.0 > 1.8 * (120.0 - down.1));

    // scale is the palm width in pixels
    let place = up(c, 40.0, 0.0);
    let mut cov = vec![0.0; c * c];
    render_hand(&HandPose::preset(Gesture::Four), &place, c, c, &mut cov);
    let row: f32 = cov[125 * c..126 * c].iter().sum();
    assert!(row > 34.0 && row < 50.0, "palm row width {row}");
    // hand length is a bit over two palm widths
    let e = extent(&cov, c).unwrap();
    let len = (e.3 - e.1) / 40.0;
    assert!(len > 1.9 && len < 2.4, "hand length {len} palm widths");

    // mirror flips the hand across its long axis
    let open = HandPose::preset(Gesture::Open);
    let mut a = vec![0.0; c * c];
    let mut b = vec![0.0; c * c];
    render_hand(&open, &place, c, c, &mut a);
    render_hand(&open, &Placement { mirror: true, ..place }, c, c, &mut b);
    let mut diff = 0.0f32;
    for y in 0..c {
        for x in 0..c {
            assert!((a[y * c + x] - b[y * c + (c - 1 - x)]).abs() < 1.0e-3);
            diff += (a[y * c + x] - b[y * c + x]).abs();
        }
    }
    assert!(diff > 100.0, "left and right hands must differ");
}

#[test]
fn lerp_hits_both_ends() {
    let a = HandPose::preset(Gesture::Open);
    let b = HandPose::preset(Gesture::Fist);
    let c = 128;
    let place = up(c, 30.0, 2.0);
    let draw = |p: &HandPose| {
        let mut cov = vec![0.0; c * c];
        render_hand(p, &place, c, c, &mut cov);
        cov
    };
    assert_eq!(draw(&HandPose::lerp(&a, &b, 0.0)), draw(&a));
    assert_eq!(draw(&HandPose::lerp(&a, &b, 1.0)), draw(&b));
    let mid: f32 = draw(&HandPose::lerp(&a, &b, 0.5)).iter().sum();
    let (sa, sb): (f32, f32) = (draw(&a).iter().sum(), draw(&b).iter().sum());
    assert!(mid < sa && mid > sb, "half curled area {mid} between {sb} and {sa}");
}

#[test]
fn every_negative_renders_a_shape() {
    for (w, h) in [(96, 96), (160, 120), (64, 64)] {
        let mut rng = Rng::new(5);
        let mut cov = vec![0.0; w * h];
        for k in NegKind::ALL {
            for i in 0..40 {
                cov.fill(0.0);
                render_negative(k, &mut rng, w, h, &mut cov);
                assert!(cov.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v)));
                let area: f32 = cov.iter().sum();
                assert!(area > 12.0, "{k:?} draw {i} at {w}x{h}: area {area}");
                assert!(area < 0.97 * (w * h) as f32, "{k:?} draw {i} fills the frame");
            }
        }
    }
    // same seed, same picture
    let mut a = vec![0.0; 96 * 96];
    let mut b = vec![0.0; 96 * 96];
    for k in NegKind::ALL {
        a.fill(0.0);
        b.fill(0.0);
        render_negative(k, &mut Rng::new(9), 96, 96, &mut a);
        render_negative(k, &mut Rng::new(9), 96, 96, &mut b);
        assert_eq!(a, b);
    }
}

#[test]
fn sample_is_deterministic_and_reads_as_a_spotlight() {
    let n = 64;
    let mut a = vec![0u8; n * n];
    let mut b = vec![0u8; n * n];
    let mut previous = vec![0u8; n * n];
    for kind in 0..2u32 {
        for seed in 0..80u32 {
            sample(kind, seed, n, &mut a);
            sample(kind, seed, n, &mut b);
            assert_eq!(a, b);
            assert_ne!(a, previous, "kind {kind} seed {seed} repeats the previous thumbnail");
            previous.copy_from_slice(&a);
            let dark = a.iter().filter(|v| **v < 60).count();
            let lit = a.iter().filter(|v| **v > 200).count();
            if kind == 0 {
                assert!(dark > n * n / 25 && dark < n * n / 2, "hand {seed}: {dark} dark pixels");
            } else {
                assert!(dark >= 4, "shape {seed}: {dark} dark pixels");
            }
            assert!(lit > n * n / 5, "kind {kind} seed {seed}: {lit} lit pixels");
        }
    }
    // an empty spot of the same thumbnail: bright middle ring, darker corners
    sample(1, 1, n, &mut a);
    let corner = a[0] as i32;
    let brightest = *a.iter().max().unwrap() as i32;
    assert!(brightest > 235 && corner < brightest - 40 && corner > 80, "corner {corner} brightest {brightest}");
    // other sizes, and a buffer that is too short is left alone
    for size in [16, 48, 128] {
        let mut buf = vec![7u8; size * size];
        sample(0, 3, size, &mut buf);
        assert!(buf.iter().any(|v| *v != 7));
    }
    let mut short = vec![7u8; 10];
    sample(0, 3, 64, &mut short);
    assert!(short.iter().all(|v| *v == 7));
}

#[test]
fn demo_scene_is_deterministic() {
    let (w, h) = (256, 256);
    let mut a = DemoScene::new(99);
    let mut b = DemoScene::new(99);
    let mut c = DemoScene::new(100);
    let mut fa = vec![0u8; w * h * 4];
    let mut fb = vec![0u8; w * h * 4];
    let mut fc = vec![0u8; w * h * 4];
    for t in [0.0, 16.7, 2500.0, 9000.0, 26000.0, 100_000.0, 7.0e7] {
        a.render_rgba(t, w, h, &mut fa);
        b.render_rgba(t, w, h, &mut fb);
        c.render_rgba(t, w, h, &mut fc);
        assert_eq!(fa, fb, "t {t}");
        assert_ne!(fa, fc, "t {t}");
    }
    // order of calls does not matter
    a.render_rgba(1234.0, w, h, &mut fa);
    a.render_rgba(30000.0, w, h, &mut fc);
    a.render_rgba(1234.0, w, h, &mut fb);
    assert_eq!(fa, fb);
    assert_ne!(fa, fc);
    // a different frame size reuses the scene without trouble
    let mut wide = vec![0u8; 320 * 240 * 4];
    a.render_rgba(1234.0, 320, 240, &mut wide);
    assert!(wide.chunks_exact(4).all(|p| p[3] == 255));
    a.render_rgba(1234.0, w, h, &mut fc);
    assert_eq!(fa, fc);
    // clocks that make no sense still give a frame
    for t in [f64::NAN, -5.0, f64::INFINITY, f64::NEG_INFINITY, f64::MAX, 1.0e300, 9.9e11] {
        a.render_rgba(t, w, h, &mut fc);
        assert!(fc.chunks_exact(4).all(|p| p[3] == 255 && p[1] > 14));
        let (_, n) = a.hand_boxes(t, w, h);
        assert!(n >= 1);
    }
    a.render_rgba(0.0, 0, 0, &mut []);
    a.render_rgba(0.0, 1, 1, &mut [0u8; 4]);
}

#[test]
fn hostile_inputs_do_not_panic() {
    let mut cov = vec![0.0f32; 40 * 30];
    let good = HandPose::preset(Gesture::Open);
    let place = Placement { cx: 20.0, cy: 15.0, scale: 9.0, angle: 0.3, mirror: false, arm_len: 3.0 };
    for bad in [f32::NAN, f32::INFINITY, -f32::INFINITY, 0.0, -3.0, 1.0e30] {
        for field in 0..6 {
            let mut p = place;
            match field {
                0 => p.cx = bad,
                1 => p.cy = bad,
                2 => p.scale = bad,
                3 => p.angle = bad,
                4 => p.arm_len = bad,
                _ => {}
            }
            let mut pose = good.clone();
            if field == 5 {
                pose.roll = bad;
                pose.curl = [bad; 4];
                pose.thumb_out = bad;
                pose.palm_len = bad;
                pose.wrist_width = bad;
            }
            render_hand(&pose, &p, 40, 30, &mut cov);
            let _ = hand_bbox(&pose, &p);
            assert!(cov.iter().all(|v| (0.0..=1.0).contains(v)));
        }
    }
    // extrapolating a blend is allowed
    let wild = HandPose::lerp(&good, &HandPose::preset(Gesture::Fist), 3.0);
    render_hand(&wild, &place, 40, 30, &mut cov);
    let mut rng = Rng::new(1);
    for k in NegKind::ALL {
        for (w, h) in [(1usize, 1usize), (7, 3), (3, 40)] {
            render_negative(k, &mut rng, w, h, &mut cov[..w * h]);
            render_negative_at(k, &mut rng, f32::NAN, 2.0, 0.0, f32::INFINITY, w, h, &mut cov[..w * h]);
        }
    }
    assert!(cov.iter().all(|v| (0.0..=1.0).contains(v)));
    let mut one = [0u8; 1];
    sample(0, 0, 1, &mut one);
    sample(7, u32::MAX, 0, &mut []);
}

#[test]
fn demo_scene_looks_like_a_camera_frame() {
    for (w, h) in [(256usize, 256usize), (320, 240)] {
        let m = w.min(h) as f32;
        let (cx, cy) = (0.5 * w as f32, 0.5 * h as f32);
        let mut scene = DemoScene::new(4);
        let mut frame = vec![0u8; w * h * 4];
        let (mut two_hands, mut with_thing) = (0, 0);
        // 80 s covers two full scene cycles
        for step in 0..320 {
            let t = step as f64 * 250.0;
            scene.render_rgba(t, w, h, &mut frame);
            let (boxes, n) = scene.hand_boxes(t, w, h);
            assert!(n >= 1 && n <= 2);
            two_hands += (n == 2) as u32;
            let lum: Vec<f32> = frame.chunks_exact(4).map(luma).collect();
            assert!(frame.chunks_exact(4).all(|px| px[3] == 255));
            let (mut dark, mut dark_in, mut on_rim, mut outside_boxes, mut core, mut mid) = (0, 0, 0, 0, 0, 0);
            for (i, &l) in lum.iter().enumerate() {
                let (x, y) = ((i % w) as f32 + 0.5, (i / w) as f32 + 0.5);
                assert!(l > 14.0 && l < 241.0, "luma {l} at t {t}");
                let r = ((x - cx).powi(2) + (y - cy).powi(2)).sqrt() / m;
                if l < 60.0 {
                    assert!(l > 19.0, "subject luma {l}");
                    core += (l < 40.0) as u32;
                    dark += 1;
                    dark_in += (r < 0.47) as u32;
                    on_rim += (r > 0.455 && r < 0.485) as u32;
                    let inside = boxes[..n].iter().any(|b| x > b.0 - 2.0 && x < b.2 + 2.0 && y > b.1 - 2.0 && y < b.3 + 2.0);
                    outside_boxes += (!inside && r < 0.3) as u32;
                } else if l < 196.0 {
                    mid += 1;
                }
            }
            // between shadow and backdrop there is only the thin soft edge of the subjects
            assert!(mid < dark / 3 + 40, "t {t}: {mid} half-lit pixels against {dark} dark ones");
            let total = (w * h) as f32;
            assert!(core as f32 > 0.85 * dark as f32, "t {t}: {core} of {dark} subject pixels are fully dark");
            assert!(dark as f32 > 0.02 * total && (dark as f32) < 0.4 * total, "t {t}: dark fraction {}", dark as f32 / total);
            // the rest is forearm between the rim and the frame edge
            let floor = if n == 1 { 0.45 } else { 0.35 };
            assert!(dark_in as f32 > floor * dark as f32, "t {t}: only {dark_in} of {dark} subject pixels in the disc");
            assert!(on_rim > 20, "t {t}: nothing leaves through the rim");
            // the first hand never leaves the disc, the second one slides in and out
            let b = boxes[0];
            let far = [(b.0, b.1), (b.2, b.1), (b.0, b.3), (b.2, b.3)]
                .iter()
                .map(|p| ((p.0 - cx).powi(2) + (p.1 - cy).powi(2)).sqrt() / m)
                .fold(0.0f32, f32::max);
            let mid = (((b.0 + b.2) * 0.5 - cx).powi(2) + ((b.1 + b.3) * 0.5 - cy).powi(2)).sqrt() / m;
            assert!(far < 0.44, "t {t}: hand box corner at {far}");
            assert!(mid < 0.25, "t {t}: hand box centre at {mid}");
            with_thing += (outside_boxes > 40) as u32;
        }
        assert!(two_hands > 60, "second hand frames {two_hands}");
        assert!(with_thing > 30, "object frames {with_thing}");
    }
}

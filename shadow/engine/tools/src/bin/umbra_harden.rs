//! umbra-harden: segmentation, hand-box and crop metrics on camera-like frames, with contact sheets.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use umbra_tools::camsim::Composer;
use umbra_tools::eval::{self, Case, Kind, Outcome, RealSet, Summary};
use umbra_tools::{draw_box, draw_text, fit_frame, load_upright, sources};
use umbra_vision::Engine;

const PANEL: u32 = 200;

struct Args {
    synth: u64,
    real: u64,
    neg: u64,
    stress: u64,
    seed: u64,
    w: usize,
    h: usize,
    data: PathBuf,
    sets: Vec<&'static str>,
    sheets: Option<PathBuf>,
    tag: String,
    mask_sheet: Option<PathBuf>,
    exhibit: Option<String>,
    crop: Option<(u32, u32, u32)>,
    threads: usize,
    only: Option<String>,
    audit: bool,
    dump: Vec<String>,
}

fn usage() -> ! {
    eprintln!(
        "usage: umbra-harden [--synth N] [--real N] [--neg N] [--stress N] [--seed S] [--size WxH] [--data DIR]\n       [--sets rps,sld,hgr] [--sheets DIR] [--tag NAME] [--mask-sheet FILE] [--exhibit FILE --crop x,y,side]\n       [--threads N] [--only KIND] [--audit] [--dump KIND:INDEX]"
    );
    std::process::exit(2);
}

fn parse() -> Args {
    let mut a = Args {
        synth: 0,
        real: 0,
        neg: 0,
        stress: 0,
        seed: 1,
        w: 480,
        h: 480,
        data: PathBuf::from("data"),
        sets: vec!["rps", "sld", "hgr"],
        sheets: None,
        tag: "run".into(),
        mask_sheet: None,
        exhibit: None,
        crop: None,
        threads: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
        only: None,
        audit: false,
        dump: Vec::new(),
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        let mut val = || it.next().unwrap_or_else(|| usage());
        match arg.as_str() {
            "--synth" => a.synth = val().parse().unwrap_or_else(|_| usage()),
            "--real" => a.real = val().parse().unwrap_or_else(|_| usage()),
            "--neg" => a.neg = val().parse().unwrap_or_else(|_| usage()),
            "--stress" => a.stress = val().parse().unwrap_or_else(|_| usage()),
            "--seed" => a.seed = val().parse().unwrap_or_else(|_| usage()),
            "--size" => {
                let v: Vec<usize> = val().split('x').filter_map(|p| p.parse().ok()).collect();
                match v.as_slice() {
                    [s] => (a.w, a.h) = (*s, *s),
                    [w, h] => (a.w, a.h) = (*w, *h),
                    _ => usage(),
                }
            }
            "--data" => a.data = PathBuf::from(val()),
            "--sets" => {
                a.sets = val().split(',').filter_map(|s| ["rps", "sld", "hgr"].into_iter().find(|k| *k == s)).collect();
            }
            "--sheets" => a.sheets = Some(PathBuf::from(val())),
            "--tag" => a.tag = val(),
            "--mask-sheet" => a.mask_sheet = Some(PathBuf::from(val())),
            "--exhibit" => a.exhibit = Some(val()),
            "--crop" => {
                let v: Vec<u32> = val().split(',').filter_map(|p| p.trim().parse().ok()).collect();
                if v.len() != 3 {
                    usage();
                }
                a.crop = Some((v[0], v[1], v[2]));
            }
            "--threads" => a.threads = val().parse().unwrap_or_else(|_| usage()),
            "--only" => a.only = Some(val()),
            "--audit" => a.audit = true,
            "--dump" => a.dump.push(val()),
            _ => usage(),
        }
    }
    a.threads = a.threads.clamp(1, 16);
    a
}

/// Runs `n` cases of one kind across threads. Returns outcomes by index (None when a case could not be built).
fn run_kind(kind: Kind, n: u64, a: &Args, real: &RealSet) -> Vec<Option<Outcome>> {
    let out: Mutex<Vec<Option<Outcome>>> = Mutex::new(vec![None; n as usize]);
    std::thread::scope(|sc| {
        for t in 0..a.threads as u64 {
            let out = &out;
            sc.spawn(move || {
                let mut e = Engine::new();
                e.set_render(false);
                let mut comp = Composer::new(a.seed);
                let mut i = t;
                while i < n {
                    if let Some(case) = eval::build(kind, i, a.seed, a.w, a.h, real, &mut comp) {
                        let o = eval::evaluate(&mut e, &case);
                        out.lock().unwrap()[i as usize] = Some(o);
                    }
                    i += a.threads as u64;
                }
            });
        }
    });
    out.into_inner().unwrap()
}

fn rebuild(kind: Kind, index: u64, a: &Args, real: &RealSet, comp: &mut Composer) -> Option<Case> {
    eval::build(kind, index, a.seed, a.w, a.h, real, comp)
}

/// Lower is worse. Hands are ranked by box quality, other shapes by how badly they were segmented.
fn badness(o: &Outcome) -> f32 {
    let mut b = 0.0f32;
    for s in &o.subjects {
        let one = if s.blobs == 1 { 0.0 } else { 1.0 };
        b = b.max(if s.is_hand { one + (1.0 - s.iou).max(1.0 - s.cover).max(s.fore) } else { one + (1.0 - o.seg_iou) });
    }
    b + o.spurious as f32
}

fn sheet(kind: Kind, picks: &[u64], outs: &[Option<Outcome>], a: &Args, real: &RealSet, path: &Path) {
    let mut e = Engine::new();
    let mut comp = Composer::new(a.seed);
    let mut tiles = Vec::new();
    for &i in picks {
        if let (Some(case), Some(Some(o))) = (rebuild(kind, i, a, real, &mut comp), outs.get(i as usize)) {
            tiles.push(eval::tile(&mut e, &case, o, PANEL));
        }
    }
    match eval::save_sheet(&tiles, 3, path) {
        Ok(()) if !tiles.is_empty() => println!("sheet {}", path.display()),
        Ok(()) => {}
        Err(err) => eprintln!("{err}"),
    }
}

/// How far the found palm is from the true one, for sheets of misplaced palms.
fn palm_miss(o: &Outcome) -> f32 {
    o.subjects.iter().filter(|s| s.is_hand && s.cand.is_some()).map(|s| s.palm_err).fold(0.0, f32::max)
}

fn worst(outs: &[Option<Outcome>], n: usize) -> Vec<u64> {
    worst_by(outs, n, badness)
}

fn worst_by(outs: &[Option<Outcome>], n: usize, key: fn(&Outcome) -> f32) -> Vec<u64> {
    let mut v: Vec<(f32, u64)> = outs.iter().enumerate().filter_map(|(i, o)| o.as_ref().map(|o| (key(o), i as u64))).collect();
    v.sort_by(|a, b| b.0.total_cmp(&a.0));
    v.iter().take(n).map(|p| p.1).collect()
}

fn by_size(outs: &[Option<Outcome>], f: usize) {
    // Palm width on the detection grid against box quality.
    let edges = [0.0f32, 5.0, 7.0, 9.0, 12.0, 16.0, 22.0, 30.0, 40.0, 60.0, 1e9];
    for k in 0..edges.len() - 1 {
        let (mut n, mut iou, mut ok, mut one, mut side) = (0usize, 0.0f32, 0usize, 0usize, 0.0f32);
        for o in outs.iter().flatten() {
            for s in o.subjects.iter().filter(|s| s.is_hand) {
                let p = s.palm_px / f as f32;
                if p >= edges[k] && p < edges[k + 1] {
                    n += 1;
                    iou += s.iou;
                    ok += (s.iou >= 0.5) as usize;
                    one += (s.blobs == 1) as usize;
                    side += s.side_px;
                }
            }
        }
        if n > 0 {
            let d = n as f32;
            println!("    palm {:4.0}..{:<4.0} grid px  n {:4}  one blob {:.3}  mean IoU {:.3}  IoU>=0.5 {:.3}  mean box side {:.1} px", edges[k], edges[k + 1].min(999.0), n, one as f32 / d, iou / d, ok as f32 / d, side / d);
        }
    }
}

fn mask_sheet(a: &Args, real: &RealSet, path: &Path) {
    let mut rng = umbra_synth::Rng::new(a.seed ^ 0x55);
    let cell = 200u32;
    let mut tiles = Vec::new();
    let per = 36 / a.sets.len().max(1);
    for &set in &a.sets {
        let files: Vec<&PathBuf> = real.files.iter().filter(|f| f.0 == set).map(|f| &f.1).collect();
        let mut got = 0;
        while got < per && !files.is_empty() {
            let p = files[rng.below(files.len() as u32) as usize];
            let Some(hd) = sources::load(&a.data, set, p) else { continue };
            got += 1;
            let k = cell as f32 / hd.w.max(hd.h) as f32;
            let mut t = image::RgbaImage::from_pixel(cell, cell, image::Rgba([40, 40, 48, 255]));
            for y in 0..cell {
                for x in 0..cell {
                    let (u, v) = ((x as f32 / k) as usize, (y as f32 / k) as usize);
                    if u < hd.w && v < hd.h {
                        let m = hd.mask[v * hd.w + u] != 0;
                        t.put_pixel(x, y, image::Rgba(if m { [10, 10, 10, 255] } else { [235, 235, 235, 255] }));
                    }
                }
            }
            let wy = hd.wrist_y * k;
            draw_box(&mut t, [0.0, wy, hd.w as f32 * k - 1.0, wy], 1, [255, 60, 60]);
            let cy = hd.cut_y as f32 * k;
            draw_box(&mut t, [hd.cut_x0 * k, cy, hd.cut_x1 * k, cy], 1, [60, 120, 255]);
            umbra_tools::draw_circle(&mut t, hd.palm.0 * k, hd.palm.1 * k, hd.palm.2 * k, [255, 80, 220]);
            draw_text(&mut t, 2, 2, set, 1, [255, 140, 0]);
            tiles.push(t);
        }
    }
    match eval::save_sheet(&tiles, 9, path) {
        Ok(()) => println!("mask sheet {} (red = wrist row, blue = cut row, circle = palm)", path.display()),
        Err(err) => eprintln!("{err}"),
    }
}

fn exhibit(path: &str, a: &Args) {
    let mut img = match load_upright(path) {
        Ok(i) => i,
        Err(e) => {
            eprintln!("{e}");
            return;
        }
    };
    if let Some((x, y, side)) = a.crop {
        img = img.crop_imm(x.min(img.width() - 1), y.min(img.height() - 1), side, side);
    }
    let frame = fit_frame(&img, a.w.max(a.h) as u32, a.w as u32, a.h as u32);
    let (w, h) = (frame.width() as usize, frame.height() as usize);
    let mut e = Engine::new();
    for k in 0..6 {
        e.input_mut(w, h).copy_from_slice(frame.as_raw());
        e.process(k as f64 * 33.0);
    }
    println!("exhibit {w}x{h}: status {} candidates {}", e.stats()[0], e.candidates().len());
    for (i, c) in e.candidates().iter().enumerate() {
        println!("  c{i}: score {:.3} hand box {:?} blob box {:?} area {:.4} rim {}", c.score, c.bbox, c.blob_bbox, c.area, c.touches_rim);
    }
    if let Some(dir) = &a.sheets {
        let _ = std::fs::create_dir_all(dir);
        let out = umbra_tools::annotate(&e, w, h, 2, 0);
        let p = dir.join(format!("{}_exhibit.png", a.tag));
        let crop = umbra_tools::gray_image(e.top_crop(), umbra_vision::CROP, umbra_vision::CROP, 8);
        let mut both = image::RgbaImage::from_pixel(out.width() * 2 + crop.width() + 8, out.height().max(crop.height()), image::Rgba([24, 24, 28, 255]));
        let big = image::imageops::resize(&frame, out.width(), out.height(), image::imageops::FilterType::Triangle);
        image::imageops::overlay(&mut both, &big, 0, 0);
        image::imageops::overlay(&mut both, &out, out.width() as i64 + 4, 0);
        image::imageops::overlay(&mut both, &crop, 2 * out.width() as i64 + 8, 0);
        match both.save(&p) {
            Ok(()) => println!("sheet {}", p.display()),
            Err(err) => eprintln!("{}: {err}", p.display()),
        }
    }
}

fn main() {
    let a = parse();
    let real = RealSet::open(&a.data, &a.sets);
    if a.real > 0 && real.files.is_empty() {
        eprintln!("no real hand masks under {}", a.data.display());
        std::process::exit(1);
    }
    println!("umbra-harden: size {}x{} seed {} tag {} real files {}", a.w, a.h, a.seed, a.tag, real.files.len());
    if a.audit {
        // How many dataset files pass the plausibility checks of the loader.
        for set in &a.sets {
            let files: Vec<_> = real.files.iter().filter(|f| f.0 == *set).collect();
            let ok = files.iter().filter(|f| umbra_tools::sources::load(&real.data, f.0, &f.1).is_some()).count();
            println!("audit {set}: {ok} of {} files usable", files.len());
        }
    }
    for d in &a.dump {
        // One case in detail: the hand region and the width profile it was read from.
        let (k, i) = d.split_once(':').unwrap_or_else(|| usage());
        let kind = [Kind::Synth, Kind::Real, Kind::Neg].into_iter().chain(Kind::STRESS).find(|x| x.name() == k).unwrap_or_else(|| usage());
        let mut comp = Composer::new(a.seed);
        let mut e = Engine::new();
        if let Some(case) = rebuild(kind, i.parse().unwrap_or_else(|_| usage()), &a, &real, &mut comp) {
            let o = eval::evaluate(&mut e, &case);
            for (ci, s) in o.subjects.iter().enumerate() {
                println!("dump {d} subject {ci}: iou {:.2} cover {:.2} forearm {:.2} palm off {:.2} r ratio {:.2} need back {:.2} trimmed {}", s.iou, s.cover, s.fore, s.palm_err, s.r_ratio, s.need_back, s.trimmed);
                if let Some(r) = s.cand.and_then(|c| e.debug_hand_region(c)) {
                    println!("  region palm ({:.1}, {:.1}) r {:.1} back {:.1} reach {:.1} box {} {} {} {}", r.cx, r.cy, r.r, r.back, r.reach2.sqrt(), r.x0, r.y0, r.x1, r.y1);
                }
            }
            let (prof, thick) = e.debug_profile();
            println!("  thick {thick:.2} profile {}", prof.iter().map(|v| format!("{v:.0}")).collect::<Vec<_>>().join(" "));
        }
    }
    if let Some(p) = &a.mask_sheet {
        mask_sheet(&a, &real, p);
    }
    if let Some(p) = &a.exhibit {
        exhibit(p, &a);
    }
    let f = umbra_vision::luma::grid_factor(a.w, a.h);
    let want = |k: Kind| a.only.as_deref().map_or(true, |o| o == k.name());

    let mut random: Vec<(Kind, Vec<u64>, Vec<Option<Outcome>>)> = Vec::new();
    for (kind, n, share) in [(Kind::Synth, a.synth, 20u64), (Kind::Real, a.real, 20), (Kind::Neg, a.neg, 8)] {
        if n == 0 || !want(kind) {
            continue;
        }
        let outs = run_kind(kind, n, &a, &real);
        let mut sum = Summary::default();
        outs.iter().flatten().for_each(|o| sum.add(o));
        println!("{}", sum.line(kind.name()));
        if kind == Kind::Real {
            for set in &a.sets {
                let mut part = Summary::default();
                outs.iter().flatten().filter(|o| o.note.starts_with(set)).for_each(|o| part.add(o));
                if part.frames > 0 {
                    println!("{}", part.line(&format!("  real/{set}")));
                }
            }
        }
        if kind == Kind::Neg {
            for k in umbra_synth::NegKind::ALL {
                let name = format!("{k:?}").to_lowercase();
                let mut part = Summary::default();
                outs.iter().flatten().filter(|o| o.note == name).for_each(|o| part.add(o));
                if part.frames > 0 {
                    println!("{}", part.line(&format!("  neg/{name}")));
                }
            }
        }
        if kind == Kind::Synth {
            by_size(&outs, f);
        }
        if let Some(dir) = &a.sheets {
            sheet(kind, &worst(&outs, 12), &outs, &a, &real, &dir.join(format!("{}_worst_{}.png", a.tag, kind.name())));
            if kind != Kind::Neg {
                sheet(kind, &worst_by(&outs, 12, palm_miss), &outs, &a, &real, &dir.join(format!("{}_palm_{}.png", a.tag, kind.name())));
            }
        }
        random.push((kind, (0..share.min(n)).collect(), outs));
    }
    if let Some(dir) = &a.sheets {
        // 48 random cases, 12 per sheet: synthetic hands, real hands, other shapes.
        let mut e = Engine::new();
        let mut comp = Composer::new(a.seed);
        let mut tiles = Vec::new();
        for (kind, picks, outs) in &random {
            for &i in picks {
                if let (Some(case), Some(Some(o))) = (rebuild(*kind, i, &a, &real, &mut comp), outs.get(i as usize)) {
                    tiles.push(eval::tile(&mut e, &case, o, PANEL));
                }
            }
        }
        for (k, chunk) in tiles.chunks(12).enumerate() {
            let p = dir.join(format!("{}_random_{}.png", a.tag, k + 1));
            match eval::save_sheet(chunk, 3, &p) {
                Ok(()) => println!("sheet {}", p.display()),
                Err(err) => eprintln!("{err}"),
            }
        }
    }

    if a.stress > 0 {
        println!("stress cases, {} frames each:", a.stress);
        for kind in Kind::STRESS {
            if !want(kind) {
                continue;
            }
            let outs = run_kind(kind, a.stress, &a, &real);
            let mut sum = Summary::default();
            outs.iter().flatten().for_each(|o| sum.add(o));
            println!("{}", sum.line(kind.name()));
            if kind == Kind::Small {
                by_size(&outs, f);
            }
            if let Some(dir) = &a.sheets {
                let mut picks: Vec<u64> = (0..6.min(a.stress)).collect();
                for w in worst(&outs, 12) {
                    if picks.len() < 12 && !picks.contains(&w) {
                        picks.push(w);
                    }
                }
                sheet(kind, &picks, &outs, &a, &real, &dir.join(format!("{}_stress_{}.png", a.tag, kind.name())));
            }
        }
    }
}

//! umbra-accept: classifier acceptance through the whole pipeline on held-out subjects, with tracking settled.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;
use umbra_tools::camsim::Composer;
use umbra_tools::dataset::{self, Catalog, Frame, Mode, Source, Split, LABEL_POS, META};
use umbra_tools::{fit_frame, load_upright};
use umbra_vision::nn::Net;
use umbra_vision::{det, shapes, stat, Engine, CROP, DET_STRIDE};

/// Frames fed per case, so a track is reported and its score has settled.
const SETTLE: usize = 6;

fn usage() -> ! {
    eprintln!("usage: umbra-accept --data DIR --coco DIR --out DIR [--per N] [--seed S] [--threads T] [--exhibit FILE] [--hasper] [--sets a,b,..]");
    std::process::exit(2);
}

#[derive(Default, Clone)]
struct Tally {
    frames: u64,
    /// Hand frames with a reported detection on the subject's blob.
    hit: u64,
    /// Hand frames with a reported detection whose box matches the true hand box.
    hit_box: u64,
    /// Hand frames whose own crop scored at least 0.5 (no crop counts as a miss).
    hit_raw: u64,
    /// Hand frames where the pipeline offered no crop of the hand.
    no_crop: u64,
    /// Non-hand frames with any reported detection.
    fp_frames: u64,
    /// Non-hand crops and those scoring at least 0.5.
    crops: u64,
    fp_crops: u64,
    crop_bytes: Vec<u8>,
    meta: Vec<f32>,
}

impl Tally {
    fn add(&mut self, o: &Tally) {
        self.frames += o.frames;
        self.hit += o.hit;
        self.hit_box += o.hit_box;
        self.hit_raw += o.hit_raw;
        self.no_crop += o.no_crop;
        self.fp_frames += o.fp_frames;
        self.crops += o.crops;
        self.fp_crops += o.fp_crops;
        self.crop_bytes.extend_from_slice(&o.crop_bytes);
        self.meta.extend_from_slice(&o.meta);
    }
}

fn settle(e: &mut Engine, fr: &Frame) {
    dataset::run(e, fr);
    for k in 1..SETTLE {
        e.input_mut(fr.w, fr.h).copy_from_slice(&fr.rgba);
        e.process(k as f64 * 33.0);
    }
}

fn det_boxes(e: &Engine) -> Vec<([f32; 4], f32)> {
    e.detections().chunks_exact(DET_STRIDE).map(|d| ([d[det::X0], d[det::Y0], d[det::X1], d[det::Y1]], d[det::SCORE])).collect()
}

/// Scores one settled frame. `hand` says whether subject 0 is a hand that must be found.
fn score(e: &Engine, fr: &Frame, split: Split, index: u64, hand: bool, t: &mut Tally) {
    let rows = dataset::label(e, fr, split, index);
    let dets = det_boxes(e);
    let cands = e.candidates();
    t.frames += 1;
    if hand {
        let mine: Vec<&dataset::Row> = rows.iter().filter(|r| r.sub == Some(0)).collect();
        let on_blob = dets.iter().filter(|d| mine.iter().any(|r| shapes::iou(&d.0, &cands[r.cand].bbox) >= 0.5)).map(|d| d.1).fold(0.0f32, f32::max);
        t.hit += (on_blob > 0.0) as u64;
        if let Some(tb) = dataset::pixel_box(&fr.subs[0].hand, fr.w, fr.h) {
            let nb = [tb[0] / fr.w as f32, tb[1] / fr.h as f32, tb[2] / fr.w as f32, tb[3] / fr.h as f32];
            t.hit_box += dets.iter().any(|d| shapes::iou(&d.0, &nb) >= 0.5) as u64;
        }
        // The crop that shows the hand: labelled positive, else the one with the most hand in it.
        let best = mine.iter().filter(|r| r.label == LABEL_POS).chain(mine.iter()).next();
        match best {
            Some(r) => {
                t.hit_raw += (cands[r.cand].score >= 0.5) as u64;
                let mut m = r.meta;
                m[4] = cands[r.cand].score;
                m[14] = on_blob;
                t.crop_bytes.extend_from_slice(&r.crop);
                t.meta.extend_from_slice(&m);
            }
            None => {
                t.no_crop += 1;
                let mut m = [0f32; META];
                m[0] = 1.0;
                m[1] = fr.subs[0].source as u32 as f32;
                m[2] = split as u32 as f32;
                t.crop_bytes.extend_from_slice(&[0u8; CROP * CROP]);
                t.meta.extend_from_slice(&m);
            }
        }
    } else {
        t.fp_frames += (!dets.is_empty()) as u64;
        for r in &rows {
            let c = &cands[r.cand];
            t.crops += 1;
            t.fp_crops += (c.score >= 0.5) as u64;
            let mut m = r.meta;
            m[4] = c.score;
            m[14] = dets.iter().filter(|d| shapes::iou(&d.0, &c.bbox) >= 0.5).map(|d| d.1).fold(0.0f32, f32::max);
            t.crop_bytes.extend_from_slice(&r.crop);
            t.meta.extend_from_slice(&m);
        }
    }
}

fn save(out: &Path, name: &str, t: &Tally) {
    let _ = std::fs::create_dir_all(out);
    if let Ok(mut f) = std::fs::File::create(out.join(format!("acc_{name}.u8"))) {
        let _ = f.write_all(&t.crop_bytes);
    }
    if let Ok(f) = std::fs::File::create(out.join(format!("acc_{name}.meta"))) {
        let mut f = std::io::BufWriter::new(f);
        for v in &t.meta {
            let _ = f.write_all(&v.to_le_bytes());
        }
    }
}

fn print_hand(name: &str, t: &Tally) {
    let n = t.frames.max(1) as f64;
    println!("{name:14} hands {:5} | recall at 0.5: tracked on the blob {:.4}  tracked with box IoU>=0.5 {:.4}  crop score {:.4} | no crop {:.4}", t.frames, t.hit as f64 / n, t.hit_box as f64 / n, t.hit_raw as f64 / n, t.no_crop as f64 / n);
}

fn print_neg(name: &str, t: &Tally) {
    println!("{name:14} frames {:5} crops {:5} | false positives at 0.5: frames with a tracked box {:.4}  crops {:.4}", t.frames, t.crops, t.fp_frames as f64 / t.frames.max(1) as f64, t.fp_crops as f64 / t.crops.max(1) as f64);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let get = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let data = PathBuf::from(get("--data").unwrap_or_else(|| usage()));
    let coco = PathBuf::from(get("--coco").unwrap_or_else(|| usage()));
    let out = PathBuf::from(get("--out").unwrap_or_else(|| usage()));
    let per: u64 = get("--per").and_then(|s| s.parse().ok()).unwrap_or(2);
    let seed: u64 = get("--seed").and_then(|s| s.parse().ok()).unwrap_or(7777);
    let threads: u64 = get("--threads").and_then(|s| s.parse().ok()).unwrap_or_else(|| std::thread::available_parallelism().map(|n| n.get() as u64).unwrap_or(1)).clamp(1, 32);
    let only: Option<Vec<String>> = get("--sets").map(|s| s.split(',').map(|v| v.to_string()).collect());
    let want = |n: &str| only.as_ref().map_or(true, |o| o.iter().any(|v| v == n));
    let cat = Catalog::open(&data, &coco);
    let net = Net::embedded();
    println!("network: trained {} parameters {} info {:?}", net.is_trained(), net.param_count(), net.info());
    println!("model_info {:?}", Engine::model_info());

    // Time per crop, on crops with realistic content.
    {
        let mut crops = Vec::new();
        for k in 0..64 {
            let mut c = vec![0f32; CROP * CROP];
            shapes::hand(&mut c, CROP, CROP, 22.0, 25.0, 14.0, k as f32 * 0.4, if k % 2 == 0 { 3.0 } else { 0.0 }, [1.0; 5]);
            crops.push(c);
        }
        let mut sum = 0.0f32;
        for c in &crops {
            sum += net.hand_prob(c);
        }
        let t = Instant::now();
        let reps = 40;
        for _ in 0..reps {
            for c in &crops {
                sum += net.hand_prob(c);
            }
        }
        println!("hand_prob: {:.1} microseconds per crop native (checksum {sum:.3})", t.elapsed().as_secs_f64() * 1e6 / (reps * crops.len()) as f64);
    }

    type Job = (&'static str, Source, Split, Mode, u64, bool);
    let n_of = |src: Source| cat.hands(src, Split::Test).len() as u64 * per;
    let jobs: Vec<Job> = vec![
        ("real-rps", Source::Rps, Split::Test, Mode::Clean, n_of(Source::Rps), true),
        ("real-sld", Source::Sld, Split::Test, Mode::Clean, n_of(Source::Sld), true),
        ("real-hgr", Source::Hgr, Split::Test, Mode::Clean, n_of(Source::Hgr), true),
        ("synth-hand", Source::Synth, Split::Test, Mode::Clean, 4000, true),
        ("synth-hard", Source::Synth, Split::Test, Mode::Train, 4000, true),
        ("cartoon", Source::Cartoon, Split::Test, Mode::Clean, 500, true),
        ("real-coco", Source::Coco, Split::Test, Mode::Clean, cat.coco[2].len() as u64 * per, false),
        ("synth-neg", Source::SynthNeg, Split::Test, Mode::Clean, 4000, false),
        ("synth-neg-hard", Source::SynthNeg, Split::Test, Mode::Train, 4000, false),
    ];
    let mut real_hand = Tally::default();
    let mut real_neg = Tally::default();
    for (name, src, split, mode, n, hand) in jobs {
        if !want(name) || n == 0 {
            continue;
        }
        let mut total = Tally::default();
        std::thread::scope(|sc| {
            let handles: Vec<_> = (0..threads).map(|t| {
                let cat = &cat;
                sc.spawn(move || {
                    let mut e = Engine::new();
                    e.set_render(false);
                    let mut comp = Composer::new(seed ^ t);
                    let mut tally = Tally::default();
                    let mut i = t;
                    while i < n {
                        let fr = if src.is_hand() { dataset::hand_frame(cat, src, split, mode, i, seed, &mut comp) } else { dataset::neg_frame(cat, src, split, mode, i, seed, &mut comp) };
                        if let Some(fr) = fr {
                            // In the hard mix a hand can be mostly out of view: only frames with a positive crop count.
                            settle(&mut e, &fr);
                            if mode == Mode::Train && hand {
                                let rows = dataset::label(&e, &fr, split, i);
                                if !rows.iter().any(|r| r.sub == Some(0) && r.label == LABEL_POS) {
                                    i += threads;
                                    continue;
                                }
                            }
                            score(&e, &fr, split, i, hand, &mut tally);
                        }
                        i += threads;
                    }
                    tally
                })
            }).collect();
            for h in handles {
                total.add(&h.join().expect("worker"));
            }
        });
        if hand {
            print_hand(name, &total);
            if name.starts_with("real-") {
                real_hand.add(&total);
            }
        } else {
            print_neg(name, &total);
            if name.starts_with("real-") {
                real_neg.add(&total);
            }
        }
        save(&out, name, &total);
    }

    if want("real-photo") {
        let photos = &cat.photos[Split::Test as usize];
        let views = 12 * per;
        let mut total = Tally::default();
        std::thread::scope(|sc| {
            let handles: Vec<_> = (0..threads).map(|t| {
                sc.spawn(move || {
                    let mut e = Engine::new();
                    e.set_render(false);
                    let mut tally = Tally::default();
                    for (p, (path, _)) in photos.iter().enumerate() {
                        if p as u64 % threads != t {
                            continue;
                        }
                        let Ok(img) = image::open(path) else { continue };
                        let img = img.to_rgb8();
                        for v in 0..views {
                            let index = p as u64 * 100_000 + v;
                            let mut fr = dataset::photo_frame(&img, Mode::Train, index, seed);
                            fr.sensitivity = 0.0;
                            settle(&mut e, &fr);
                            score(&e, &fr, Split::Test, index, false, &mut tally);
                        }
                    }
                    tally
                })
            }).collect();
            for h in handles {
                total.add(&h.join().expect("worker"));
            }
        });
        print_neg("real-photo", &total);
        real_neg.add(&total);
        save(&out, "real-photo", &total);
    }
    if real_hand.frames > 0 {
        print_hand("REAL HANDS", &real_hand);
    }
    if real_neg.frames > 0 {
        print_neg("REAL NON-HANDS", &real_neg);
    }
    if real_hand.frames > 0 && real_neg.crops > 0 {
        let acc = 0.5 * (real_hand.hit_raw as f64 / real_hand.frames as f64 + 1.0 - real_neg.fp_crops as f64 / real_neg.crops as f64);
        println!("METRICS balanced_accuracy {:.4} real_hand_recall {:.4} real_fpr {:.4}", acc, real_hand.hit as f64 / real_hand.frames as f64, real_neg.fp_crops as f64 / real_neg.crops as f64);
    }

    if let Some(path) = get("--exhibit") {
        match load_upright(&path) {
            Ok(img) => {
                let frame = fit_frame(&img.crop_imm(610, 510, 600, 600), 480, 480, 480);
                let (w, h) = (frame.width() as usize, frame.height() as usize);
                let mut e = Engine::new();
                for k in 0..SETTLE {
                    e.input_mut(w, h).copy_from_slice(frame.as_raw());
                    e.process(k as f64 * 33.0);
                }
                println!("exhibit {w}x{h}: status {} candidates {} detections {}", e.stats()[stat::STATUS], e.candidates().len(), e.detections().len() / DET_STRIDE);
                for (i, c) in e.candidates().iter().enumerate() {
                    println!("  candidate {i}: score {:.4} hand box {:?} blob box {:?} area {:.4}", c.score, c.bbox, c.blob_bbox, c.area);
                }
                for d in e.detections().chunks_exact(DET_STRIDE) {
                    println!("  detection: score {:.4} box [{:.3}, {:.3}, {:.3}, {:.3}]", d[det::SCORE], d[det::X0], d[det::Y0], d[det::X1], d[det::Y1]);
                }
                let ann = umbra_tools::annotate(&e, w, h, 2, 0);
                let crop = umbra_tools::gray_image(e.top_crop(), CROP, CROP, 8);
                let mut both = image::RgbaImage::from_pixel(ann.width() * 2 + crop.width() + 8, ann.height(), image::Rgba([24, 24, 28, 255]));
                let big = image::imageops::resize(&frame, ann.width(), ann.height(), image::imageops::FilterType::Triangle);
                image::imageops::overlay(&mut both, &big, 0, 0);
                image::imageops::overlay(&mut both, &ann, ann.width() as i64 + 4, 0);
                image::imageops::overlay(&mut both, &crop, 2 * ann.width() as i64 + 8, 0);
                let p = out.join("exhibit.png");
                match both.save(&p) {
                    Ok(()) => println!("  saved {}", p.display()),
                    Err(err) => eprintln!("{}: {err}", p.display()),
                }
            }
            Err(err) => eprintln!("{err}"),
        }
    }

    if args.iter().any(|a| a == "--hasper") {
        // Real hand-shadow photographs, mostly two hands shaped into an animal: a stress test, per class.
        let root = data.join("hasper/data/val");
        let mut classes: Vec<PathBuf> = std::fs::read_dir(&root).map(|rd| rd.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.is_dir()).collect()).unwrap_or_default();
        classes.sort();
        let (mut all, mut all_hit, mut all_cand) = (0u32, 0u32, 0u32);
        let dump = std::sync::Mutex::new(Tally::default());
        for (class, dir) in classes.into_iter().enumerate() {
            let mut files: Vec<PathBuf> = std::fs::read_dir(&dir).map(|rd| rd.filter_map(|e| e.ok().map(|e| e.path())).collect()).unwrap_or_default();
            files.sort();
            let counts = std::sync::Mutex::new((0u32, 0u32, 0u32, 0.0f32));
            std::thread::scope(|sc| {
                for t in 0..threads as usize {
                    let (files, counts, dump) = (&files, &counts, &dump);
                    sc.spawn(move || {
                        let mut e = Engine::new();
                        e.set_render(false);
                        for (k, f) in files.iter().enumerate() {
                            if k % threads as usize != t {
                                continue;
                            }
                            let Ok(img) = load_upright(&f.to_string_lossy()) else { continue };
                            let frame = fit_frame(&img, 480, 4, 3);
                            let (w, h) = (frame.width() as usize, frame.height() as usize);
                            e.reset();
                            for j in 0..SETTLE {
                                e.input_mut(w, h).copy_from_slice(frame.as_raw());
                                e.process(j as f64 * 33.0);
                            }
                            let best = e.candidates().iter().map(|c| c.score).fold(0.0f32, f32::max);
                            if let Some(top) = e.candidates().iter().max_by(|a, b| a.score.total_cmp(&b.score)) {
                                // The best crop of every frame goes to a sheet, to see what the network was shown.
                                let mut d = dump.lock().unwrap();
                                d.crop_bytes.extend(top.crop.iter().map(|v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8));
                                let mut m = [0f32; META];
                                m[0] = 1.0;
                                m[4] = top.score;
                                m[10] = class as f32;
                                d.meta.extend_from_slice(&m);
                            }
                            let mut c = counts.lock().unwrap();
                            c.0 += 1;
                            c.1 += (!e.detections().is_empty()) as u32;
                            c.2 += (!e.candidates().is_empty()) as u32;
                            c.3 += best;
                        }
                    });
                }
            });
            let c = counts.into_inner().unwrap();
            println!("hasper {:10} frames {:3} | a hand box reported {:.3} | any candidate {:.3} | mean best score {:.3}", dir.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(), c.0, c.1 as f32 / c.0.max(1) as f32, c.2 as f32 / c.0.max(1) as f32, c.3 / c.0.max(1) as f32);
            all += c.0;
            all_hit += c.1;
            all_cand += c.2;
        }
        save(&out, "hasper", &dump.into_inner().unwrap());
        println!("hasper ALL        frames {all} | a hand box reported {:.4} | any candidate {:.4}", all_hit as f32 / all.max(1) as f32, all_cand as f32 / all.max(1) as f32);
    }
}

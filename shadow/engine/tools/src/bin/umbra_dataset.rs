//! umbra-dataset: writes labelled classifier crops made by the real pipeline, one source and split per run.

use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use umbra_tools::camsim::Composer;
use umbra_tools::dataset::{self, Catalog, Frame, Mode, Source, Split, META};
use umbra_vision::{Engine, CROP};

fn usage() -> ! {
    eprintln!("usage: umbra-dataset --data DIR --coco DIR --out DIR --tag NAME --source synth|cartoon|rps|sld|hgr|sneg|coco|photo --split train|val|test --n FRAMES [--start I] [--seed S] [--mode train|clean] [--threads T]");
    std::process::exit(2);
}

#[derive(Default)]
struct Shard {
    crops: Vec<u8>,
    meta: Vec<f32>,
    frames: u64,
    empty: u64,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let get = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let data = PathBuf::from(get("--data").unwrap_or_else(|| usage()));
    let coco = PathBuf::from(get("--coco").unwrap_or_else(|| usage()));
    let out = PathBuf::from(get("--out").unwrap_or_else(|| usage()));
    let tag = get("--tag").unwrap_or_else(|| usage());
    let source = get("--source").and_then(|s| Source::parse(&s)).unwrap_or_else(|| usage());
    let split = get("--split").and_then(|s| Split::parse(&s)).unwrap_or_else(|| usage());
    let n: u64 = get("--n").and_then(|s| s.parse().ok()).unwrap_or_else(|| usage());
    let start: u64 = get("--start").and_then(|s| s.parse().ok()).unwrap_or(0);
    let seed: u64 = get("--seed").and_then(|s| s.parse().ok()).unwrap_or(2049);
    let mode = match get("--mode").as_deref() {
        Some("clean") => Mode::Clean,
        _ => Mode::Train,
    };
    let threads: u64 = get("--threads").and_then(|s| s.parse().ok()).unwrap_or_else(|| std::thread::available_parallelism().map(|n| n.get() as u64).unwrap_or(1)).clamp(1, 32);
    let cat = Catalog::open(&data, &coco);
    let _ = std::fs::create_dir_all(&out);
    let done = AtomicU64::new(0);

    let mut shards: Vec<Shard> = Vec::new();
    std::thread::scope(|sc| {
        let handles: Vec<_> = (0..threads).map(|t| {
            let (cat, done) = (&cat, &done);
            sc.spawn(move || {
                let mut e = Engine::new();
                e.set_render(false);
                let mut comp = Composer::new(seed ^ t);
                let mut sh = Shard::default();
                let take = |e: &mut Engine, fr: &Frame, index: u64, sh: &mut Shard| {
                    dataset::run(e, fr);
                    let rows = dataset::label(e, fr, split, index);
                    sh.frames += 1;
                    sh.empty += rows.is_empty() as u64;
                    for r in rows {
                        sh.crops.extend_from_slice(&r.crop);
                        sh.meta.extend_from_slice(&r.meta);
                    }
                    let d = done.fetch_add(1, Ordering::Relaxed) + 1;
                    if d % 5000 == 0 {
                        eprintln!("  {d} of {n} frames");
                    }
                };
                if source == Source::Photo {
                    // One decode per photograph, then every view of it.
                    let photos = &cat.photos[split as usize];
                    if photos.is_empty() {
                        return sh;
                    }
                    let views = (n + photos.len() as u64 - 1) / photos.len() as u64;
                    for (p, (path, id)) in photos.iter().enumerate() {
                        if p as u64 % threads != t {
                            continue;
                        }
                        let Ok(img) = image::open(path) else { continue };
                        let img = img.to_rgb8();
                        for v in 0..views {
                            let index = start + p as u64 * 100_000 + v;
                            let fr = dataset::photo_frame(&img, mode, index, seed);
                            let before = sh.meta.len();
                            take(&mut e, &fr, index, &mut sh);
                            for row in sh.meta[before..].chunks_exact_mut(META) {
                                row[3] = (*id & 0xFF_FFFF) as f32;
                            }
                        }
                    }
                    return sh;
                }
                let mut i = start + t;
                while i < start + n {
                    let fr = if source.is_hand() { dataset::hand_frame(cat, source, split, mode, i, seed, &mut comp) } else { dataset::neg_frame(cat, source, split, mode, i, seed, &mut comp) };
                    if let Some(fr) = fr {
                        take(&mut e, &fr, i, &mut sh);
                    }
                    i += threads;
                }
                sh
            })
        }).collect();
        for h in handles {
            shards.push(h.join().expect("worker"));
        }
    });

    let mut fu = std::io::BufWriter::new(std::fs::File::create(out.join(format!("{tag}.u8"))).expect("crop file"));
    let mut fm = std::io::BufWriter::new(std::fs::File::create(out.join(format!("{tag}.meta"))).expect("meta file"));
    let (mut rows, mut frames, mut empty) = (0usize, 0u64, 0u64);
    let mut by_label = [0usize; 3];
    for sh in &shards {
        fu.write_all(&sh.crops).expect("write crops");
        for v in &sh.meta {
            fm.write_all(&v.to_le_bytes()).expect("write meta");
        }
        rows += sh.crops.len() / (CROP * CROP);
        frames += sh.frames;
        empty += sh.empty;
        for m in sh.meta.chunks_exact(META) {
            by_label[(m[0] as usize).min(2)] += 1;
        }
    }
    println!("{tag}: frames {frames} (without a candidate {empty}), crops {rows}: negative {} positive {} ambiguous {}", by_label[0], by_label[1], by_label[2]);
}

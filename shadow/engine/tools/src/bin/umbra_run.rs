//! umbra-run: run the vision pipeline on one image and write an annotated result.

use std::path::Path;
use umbra_tools::{annotate, fit_frame, gray_image, load_upright, rgba_image};
use umbra_vision::{det, param, Engine, CROP, DET_STRIDE};

struct Args {
    image: String,
    out: Option<String>,
    size: u32,
    crop: Option<(u32, u32, u32)>,
    aspect: (u32, u32),
    palette: u32,
    frames: usize,
    scale: usize,
    sensitivity: f32,
    debug_dir: Option<String>,
}

fn usage() -> ! {
    eprintln!(
        "usage: umbra-run <image> [--out annotated.png] [--size N] [--crop x,y,side] [--aspect W:H]\n       [--palette 0|1] [--frames N] [--scale K] [--sens V] [--debug-dir DIR]"
    );
    std::process::exit(2);
}

fn parse_args() -> Args {
    let mut a = Args { image: String::new(), out: None, size: 480, crop: None, aspect: (1, 1), palette: 0, frames: 6, scale: 2, sensitivity: 0.0, debug_dir: None };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        let mut val = |name: &str| it.next().unwrap_or_else(|| {
            eprintln!("missing value for {name}");
            usage()
        });
        match arg.as_str() {
            "--out" => a.out = Some(val("--out")),
            "--size" => a.size = val("--size").parse().unwrap_or_else(|_| usage()),
            "--crop" => {
                let v: Vec<u32> = val("--crop").split(',').filter_map(|p| p.trim().parse().ok()).collect();
                if v.len() != 3 {
                    usage();
                }
                a.crop = Some((v[0], v[1], v[2]));
            }
            "--aspect" => {
                let v: Vec<u32> = val("--aspect").split(':').filter_map(|p| p.trim().parse().ok()).collect();
                if v.len() != 2 || v[0] == 0 || v[1] == 0 {
                    usage();
                }
                a.aspect = (v[0], v[1]);
            }
            "--palette" => a.palette = val("--palette").parse().unwrap_or_else(|_| usage()),
            "--frames" => a.frames = val("--frames").parse().unwrap_or_else(|_| usage()),
            "--scale" => a.scale = val("--scale").parse().unwrap_or_else(|_| usage()),
            "--sens" => a.sensitivity = val("--sens").parse().unwrap_or_else(|_| usage()),
            "--debug-dir" => a.debug_dir = Some(val("--debug-dir")),
            "-h" | "--help" => usage(),
            s if s.starts_with("--") => {
                eprintln!("unknown option {s}");
                usage();
            }
            s => {
                if !a.image.is_empty() {
                    usage();
                }
                a.image = s.to_string();
            }
        }
    }
    if a.image.is_empty() {
        usage();
    }
    a.size = a.size.clamp(16, 1280);
    a.frames = a.frames.clamp(1, 1000);
    a.scale = a.scale.clamp(1, 8);
    a
}

fn arr(v: &[f32]) -> String {
    let parts: Vec<String> = v.iter().map(|x| format!("{x:.4}")).collect();
    format!("[{}]", parts.join(", "))
}

fn run(e: &mut Engine, frame: &[u8], w: usize, h: usize, frames: usize) -> usize {
    let mut n = 0;
    for k in 0..frames {
        e.input_mut(w, h).copy_from_slice(frame);
        n = e.process(k as f64 * 33.3);
    }
    n
}

fn main() {
    let args = parse_args();
    let mut img = match load_upright(&args.image) {
        Ok(i) => i,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    };
    if let Some((x, y, side)) = args.crop {
        let x = x.min(img.width().saturating_sub(1));
        let y = y.min(img.height().saturating_sub(1));
        let cw = side.min(img.width() - x).max(1);
        let ch = side.min(img.height() - y).max(1);
        img = img.crop_imm(x, y, cw, ch);
    }
    let frame = fit_frame(&img, args.size, args.aspect.0, args.aspect.1);
    let (w, h) = (frame.width() as usize, frame.height() as usize);

    let mut e = Engine::new();
    e.set_param(param::PALETTE, args.palette as f32);
    e.set_param(param::SENSITIVITY, args.sensitivity);
    let n = run(&mut e, frame.as_raw(), w, h, args.frames);

    let st = e.stats();
    let names = ["BOOT", "NO_LIGHT", "CLEAR", "UNKNOWN_SHADOW", "HAND", "OVERLOAD"];
    println!("{{");
    println!("  \"image\": {:?},", args.image);
    println!("  \"size\": [{w}, {h}],");
    println!("  \"frames\": {},", args.frames);
    println!("  \"status\": {:?},", names.get(st[0] as usize).copied().unwrap_or("?"));
    println!("  \"stats\": {},", arr(st));
    println!("  \"candidates\": [");
    let cands = e.candidates();
    for (i, c) in cands.iter().enumerate() {
        println!(
            "    {{\"score\": {:.4}, \"bbox\": {}, \"blob_bbox\": {}, \"area\": {:.4}, \"palm\": {}, \"touches_rim\": {}}}{}",
            c.score,
            arr(&c.bbox),
            arr(&c.blob_bbox),
            c.area,
            arr(&c.palm),
            c.touches_rim,
            if i + 1 < cands.len() { "," } else { "" }
        );
    }
    println!("  ],");
    println!("  \"detections\": [");
    for (i, d) in e.detections().chunks_exact(DET_STRIDE).enumerate() {
        println!(
            "    {{\"id\": {}, \"score\": {:.4}, \"bbox\": {}, \"raw\": {:.4}, \"age\": {}, \"palm\": {}, \"flags\": {}}}{}",
            d[det::ID] as u32,
            d[det::SCORE],
            arr(&d[det::X0..=det::Y1]),
            d[det::RAW],
            d[det::AGE] as u32,
            arr(&d[det::PALM_X..=det::PALM_R]),
            d[det::FLAGS] as u32,
            if i + 1 < n { "," } else { "" }
        );
    }
    println!("  ]");
    println!("}}");

    if let Some(out) = &args.out {
        if let Some(dir) = Path::new(out).parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Err(err) = annotate(&e, w, h, args.scale, args.palette).save(out) {
            eprintln!("{out}: {err}");
            std::process::exit(1);
        }
    }

    if let Some(dir) = &args.debug_dir {
        let _ = std::fs::create_dir_all(dir);
        let save = |name: &str, im: image::RgbaImage| {
            let p = Path::new(dir).join(name);
            if let Err(err) = im.save(&p) {
                eprintln!("{}: {err}", p.display());
            }
        };
        save("input.png", frame.clone());
        let (mask, gw, gh) = e.debug_mask();
        let m: Vec<u8> = mask.iter().map(|&v| if v != 0 { 0 } else { 255 }).collect();
        save("mask.png", gray_image(&m, gw, gh, 2));
        save("light.png", gray_image(&e.debug_light(), gw, gh, 2));
        save("norm.png", gray_image(e.debug_norm(), gw, gh, 2));
        save("crop.png", gray_image(e.top_crop(), CROP, CROP, 6));
        for (pal, name) in [(0u32, "2019"), (1, "2049")] {
            let mut e2 = Engine::new();
            e2.set_param(param::PALETTE, pal as f32);
            e2.set_param(param::SENSITIVITY, args.sensitivity);
            run(&mut e2, frame.as_raw(), w, h, args.frames);
            save(&format!("out_{name}.png"), rgba_image(e2.output(), w, h, 1));
            save(&format!("annotated_{name}.png"), annotate(&e2, w, h, args.scale, pal));
        }
    }
}

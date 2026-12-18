//! Shared helpers for the native tools: image loading, a tiny bitmap font, box drawing.

pub mod camsim;
pub mod dataset;
pub mod eval;
pub mod sources;

use image::{DynamicImage, ImageDecoder, ImageReader, RgbaImage};
use umbra_vision::{det, Engine, DET_STRIDE};

/// Loads an image and applies its EXIF orientation.
pub fn load_upright(path: &str) -> Result<DynamicImage, String> {
    let reader = ImageReader::open(path).map_err(|e| format!("{path}: {e}"))?.with_guessed_format().map_err(|e| format!("{path}: {e}"))?;
    let mut decoder = reader.into_decoder().map_err(|e| format!("{path}: {e}"))?;
    let orientation = decoder.orientation().map_err(|e| format!("{path}: {e}"))?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| format!("{path}: {e}"))?;
    img.apply_orientation(orientation);
    Ok(img)
}

/// Centre-crops to the aspect `aw:ah` and resizes so the long side is `size`.
pub fn fit_frame(img: &DynamicImage, size: u32, aw: u32, ah: u32) -> RgbaImage {
    let (iw, ih) = (img.width().max(1), img.height().max(1));
    let (aw, ah) = (aw.max(1) as f64, ah.max(1) as f64);
    let (mut cw, mut ch) = (iw as f64, iw as f64 * ah / aw);
    if ch > ih as f64 {
        ch = ih as f64;
        cw = ih as f64 * aw / ah;
    }
    let (cw, ch) = ((cw.round() as u32).clamp(1, iw), (ch.round() as u32).clamp(1, ih));
    let cropped = img.crop_imm((iw - cw) / 2, (ih - ch) / 2, cw, ch);
    let (tw, th) = if aw >= ah { (size, ((size as f64) * ah / aw).round() as u32) } else { (((size as f64) * aw / ah).round() as u32, size) };
    cropped.resize_exact(tw.max(1), th.max(1), image::imageops::FilterType::Triangle).to_rgba8()
}

const GLYPHS: &[(char, [u8; 7])] = &[
    ('0', [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110]),
    ('1', [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110]),
    ('2', [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111]),
    ('3', [0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110]),
    ('4', [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010]),
    ('5', [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110]),
    ('6', [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110]),
    ('7', [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000]),
    ('8', [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110]),
    ('9', [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100]),
    ('a', [0b00000, 0b00000, 0b01110, 0b00001, 0b01111, 0b10001, 0b01111]),
    ('b', [0b10000, 0b10000, 0b10110, 0b11001, 0b10001, 0b10001, 0b11110]),
    ('c', [0b00000, 0b00000, 0b01110, 0b10000, 0b10000, 0b10001, 0b01110]),
    ('d', [0b00001, 0b00001, 0b01101, 0b10011, 0b10001, 0b10001, 0b01111]),
    ('e', [0b00000, 0b00000, 0b01110, 0b10001, 0b11111, 0b10000, 0b01110]),
    ('h', [0b10000, 0b10000, 0b10110, 0b11001, 0b10001, 0b10001, 0b10001]),
    ('i', [0b00100, 0b00000, 0b01100, 0b00100, 0b00100, 0b00100, 0b01110]),
    ('k', [0b10000, 0b10000, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010]),
    ('l', [0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110]),
    ('m', [0b00000, 0b00000, 0b11010, 0b10101, 0b10101, 0b10001, 0b10001]),
    ('n', [0b00000, 0b00000, 0b10110, 0b11001, 0b10001, 0b10001, 0b10001]),
    ('o', [0b00000, 0b00000, 0b01110, 0b10001, 0b10001, 0b10001, 0b01110]),
    ('p', [0b00000, 0b00000, 0b11110, 0b10001, 0b11110, 0b10000, 0b10000]),
    ('r', [0b00000, 0b00000, 0b10110, 0b11001, 0b10000, 0b10000, 0b10000]),
    ('s', [0b00000, 0b00000, 0b01110, 0b10000, 0b01110, 0b00001, 0b11110]),
    ('t', [0b01000, 0b01000, 0b11100, 0b01000, 0b01000, 0b01001, 0b00110]),
    ('u', [0b00000, 0b00000, 0b10001, 0b10001, 0b10001, 0b10011, 0b01101]),
    ('f', [0b00110, 0b01001, 0b01000, 0b11100, 0b01000, 0b01000, 0b01000]),
    ('g', [0b00000, 0b00000, 0b01111, 0b10001, 0b01111, 0b00001, 0b01110]),
    ('j', [0b00010, 0b00000, 0b00110, 0b00010, 0b00010, 0b10010, 0b01100]),
    ('q', [0b00000, 0b00000, 0b01101, 0b10011, 0b01111, 0b00001, 0b00001]),
    ('v', [0b00000, 0b00000, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100]),
    ('w', [0b00000, 0b00000, 0b10001, 0b10001, 0b10101, 0b10101, 0b01010]),
    ('x', [0b00000, 0b00000, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001]),
    ('y', [0b00000, 0b00000, 0b10001, 0b10001, 0b01111, 0b00001, 0b01110]),
    ('z', [0b00000, 0b00000, 0b11111, 0b00010, 0b00100, 0b01000, 0b11111]),
    ('(', [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010]),
    (')', [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000]),
    ('.', [0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b01100, 0b01100]),
    ('#', [0b01010, 0b01010, 0b11111, 0b01010, 0b11111, 0b01010, 0b01010]),
    (':', [0b00000, 0b01100, 0b01100, 0b00000, 0b01100, 0b01100, 0b00000]),
    ('-', [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000]),
];

fn put(img: &mut RgbaImage, x: i64, y: i64, c: [u8; 3]) {
    if x >= 0 && y >= 0 && (x as u32) < img.width() && (y as u32) < img.height() {
        img.put_pixel(x as u32, y as u32, image::Rgba([c[0], c[1], c[2], 255]));
    }
}

/// Draws `text` with its top-left corner at (x, y). Each glyph cell is 6*k wide and 7*k tall.
pub fn draw_text(img: &mut RgbaImage, x: i64, y: i64, text: &str, k: i64, c: [u8; 3]) {
    let mut pen = x;
    for ch in text.chars() {
        if let Some((_, rows)) = GLYPHS.iter().find(|(g, _)| *g == ch) {
            for (ry, bits) in rows.iter().enumerate() {
                for rx in 0..5 {
                    if bits & (1 << (4 - rx)) != 0 {
                        for dy in 0..k {
                            for dx in 0..k {
                                put(img, pen + rx as i64 * k + dx, y + ry as i64 * k + dy, c);
                            }
                        }
                    }
                }
            }
        }
        pen += 6 * k;
    }
}

/// Outline of the rectangle x0, y0, x1, y1 with line width `t`.
pub fn draw_box(img: &mut RgbaImage, b: [f32; 4], t: i64, c: [u8; 3]) {
    let (x0, y0, x1, y1) = (b[0].round() as i64, b[1].round() as i64, b[2].round() as i64, b[3].round() as i64);
    for k in 0..t {
        for x in x0..=x1 {
            put(img, x, y0 + k, c);
            put(img, x, y1 - k, c);
        }
        for y in y0..=y1 {
            put(img, x0 + k, y, c);
            put(img, x1 - k, y, c);
        }
    }
}

/// Circle outline, one pixel wide.
pub fn draw_circle(img: &mut RgbaImage, cx: f32, cy: f32, r: f32, c: [u8; 3]) {
    let steps = ((r * 7.0) as usize).clamp(24, 2000);
    for k in 0..steps {
        let a = k as f32 / steps as f32 * std::f32::consts::TAU;
        put(img, (cx + r * a.cos()).round() as i64, (cy + r * a.sin()).round() as i64, c);
    }
}

/// Grayscale buffer to an RGBA image, scaled up by an integer factor with crisp pixels.
pub fn gray_image(data: &[u8], w: usize, h: usize, scale: usize) -> RgbaImage {
    let scale = scale.max(1);
    let mut img = RgbaImage::new((w * scale) as u32, (h * scale) as u32);
    for y in 0..h * scale {
        for x in 0..w * scale {
            let v = data.get((y / scale) * w + x / scale).copied().unwrap_or(0);
            img.put_pixel(x as u32, y as u32, image::Rgba([v, v, v, 255]));
        }
    }
    img
}

/// Nearest-neighbour upscale of an RGBA buffer.
pub fn rgba_image(data: &[u8], w: usize, h: usize, scale: usize) -> RgbaImage {
    let scale = scale.max(1);
    let mut img = RgbaImage::new((w * scale) as u32, (h * scale) as u32);
    for y in 0..h * scale {
        for x in 0..w * scale {
            let i = ((y / scale) * w + x / scale) * 4;
            if let Some(p) = data.get(i..i + 4) {
                img.put_pixel(x as u32, y as u32, image::Rgba([p[0], p[1], p[2], 255]));
            }
        }
    }
    img
}

/// Output frame scaled up, with candidates (yellow), blob boxes (grey), palm circles and reported detections drawn.
pub fn annotate(e: &Engine, w: usize, h: usize, scale: usize, palette: u32) -> RgbaImage {
    let mut img = rgba_image(e.output(), w, h, scale);
    let s = scale as f32;
    let (fw, fh) = (w as f32 * s, h as f32 * s);
    let accent = if palette == 1 { [255, 190, 90] } else { [150, 240, 255] };
    for (i, c) in e.candidates().iter().enumerate() {
        let bb = [c.blob_bbox[0] * fw, c.blob_bbox[1] * fh, c.blob_bbox[2] * fw, c.blob_bbox[3] * fh];
        draw_box(&mut img, bb, 1, [90, 90, 90]);
        let hb = [c.bbox[0] * fw, c.bbox[1] * fh, c.bbox[2] * fw, c.bbox[3] * fh];
        draw_box(&mut img, hb, 1, [230, 200, 60]);
        draw_circle(&mut img, c.palm[0] * fw, c.palm[1] * fh, c.palm[2] * fw.min(fh), [255, 80, 200]);
        draw_text(&mut img, hb[0] as i64 + 3, hb[3] as i64 + 3, &format!("c{} {:.2}", i, c.score), 1, [230, 200, 60]);
    }
    for d in e.detections().chunks_exact(DET_STRIDE) {
        let b = [d[det::X0] * fw, d[det::Y0] * fh, d[det::X1] * fw, d[det::Y1] * fh];
        draw_box(&mut img, b, 2, accent);
        let k = if scale >= 2 { 2 } else { 1 };
        draw_text(&mut img, b[0] as i64, b[1] as i64 - 8 * k - 2, &format!("hand ({:.2})", d[det::SCORE]), k, accent);
    }
    img
}


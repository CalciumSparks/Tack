use crate::color::{hsl_to_rgb, rgb_to_hsl};
use image::{Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorAdjustParams {
    pub brightness: f32, // -100..100
    pub contrast: f32,   // -100..100
    pub gamma: f32,      // 0.2..3.0
    pub hue: f32,        // -180..180
    pub saturation: f32, // -100..100
    pub lightness: f32,  // -100..100
}

impl Default for ColorAdjustParams {
    fn default() -> Self {
        Self {
            brightness: 0.0,
            contrast: 0.0,
            gamma: 1.0,
            hue: 0.0,
            saturation: 0.0,
            lightness: 0.0,
        }
    }
}

pub fn apply_adjustments(img: &RgbaImage, params: &ColorAdjustParams) -> RgbaImage {
    let mut out = img.clone();
    let bright = params.brightness * 2.55;
    let c = (params.contrast * 2.55).clamp(-255.0, 255.0);
    let contrast_factor = (259.0 * (c + 255.0)) / (255.0 * (259.0 - c));
    let inv_gamma = 1.0 / params.gamma.clamp(0.2, 3.0);
    let has_hsl = params.hue.abs() > 0.01
        || params.saturation.abs() > 0.01
        || params.lightness.abs() > 0.01;

    // Precompute gamma + brightness + contrast LUT for speed
    let mut lut = [0u8; 256];
    for (i, slot) in lut.iter_mut().enumerate() {
        let mut v = i as f32 + bright;
        v = contrast_factor * (v - 128.0) + 128.0;
        let norm = (v / 255.0).clamp(0.0, 1.0);
        *slot = (norm.powf(inv_gamma) * 255.0).round().clamp(0.0, 255.0) as u8;
    }

    for px in out.pixels_mut() {
        let mut r = lut[px[0] as usize];
        let mut g = lut[px[1] as usize];
        let mut b = lut[px[2] as usize];
        if has_hsl {
            let (h, s, l) = rgb_to_hsl(r, g, b);
            let nh = (h + params.hue).rem_euclid(360.0);
            let ns = (s + params.saturation).clamp(0.0, 100.0);
            let nl = (l + params.lightness * 0.5).clamp(0.0, 100.0);
            (r, g, b) = hsl_to_rgb(nh, ns, nl);
        }
        *px = Rgba([r, g, b, px[3]]);
    }
    out
}

pub fn auto_levels(img: &RgbaImage) -> RgbaImage {
    let mut hist = [[0u32; 256]; 3];
    let total = (img.width() * img.height()).max(1) as f64;
    for px in img.pixels() {
        hist[0][px[0] as usize] += 1;
        hist[1][px[1] as usize] += 1;
        hist[2][px[2] as usize] += 1;
    }
    let lo_cut = (total * 0.005) as u32;
    let hi_cut = (total * 0.995) as u32;

    let mut min_v = [0u8; 3];
    let mut max_v = [255u8; 3];
    for c in 0..3 {
        let mut acc = 0u32;
        for (i, &count) in hist[c].iter().enumerate() {
            acc += count;
            if acc >= lo_cut {
                min_v[c] = i as u8;
                break;
            }
        }
        let mut acc2 = 0u32;
        for (i, &count) in hist[c].iter().enumerate() {
            acc2 += count;
            if acc2 >= hi_cut {
                max_v[c] = i as u8;
                break;
            }
        }
    }

    let mut out = img.clone();
    for px in out.pixels_mut() {
        for c in 0..3 {
            let lo = min_v[c] as f32;
            let hi = max_v[c] as f32;
            if hi > lo + 1.0 {
                px[c] = (((px[c] as f32 - lo) / (hi - lo)) * 255.0)
                    .round()
                    .clamp(0.0, 255.0) as u8;
            }
        }
    }
    out
}

pub fn grayscale(img: &RgbaImage) -> RgbaImage {
    let mut out = img.clone();
    for px in out.pixels_mut() {
        let l = (0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32)
            .round()
            .clamp(0.0, 255.0) as u8;
        *px = Rgba([l, l, l, px[3]]);
    }
    out
}

pub fn invert(img: &RgbaImage) -> RgbaImage {
    let mut out = img.clone();
    for px in out.pixels_mut() {
        *px = Rgba([255 - px[0], 255 - px[1], 255 - px[2], px[3]]);
    }
    out
}

pub fn sepia(img: &RgbaImage) -> RgbaImage {
    let mut out = img.clone();
    for px in out.pixels_mut() {
        let r = px[0] as f32;
        let g = px[1] as f32;
        let b = px[2] as f32;
        let nr = (0.393 * r + 0.769 * g + 0.189 * b).round().clamp(0.0, 255.0) as u8;
        let ng = (0.349 * r + 0.686 * g + 0.168 * b).round().clamp(0.0, 255.0) as u8;
        let nb = (0.272 * r + 0.534 * g + 0.131 * b).round().clamp(0.0, 255.0) as u8;
        *px = Rgba([nr, ng, nb, px[3]]);
    }
    out
}

pub fn sharpen(img: &RgbaImage, amount: f32) -> RgbaImage {
    let k = amount.clamp(0.0, 5.0);
    if k < 0.01 {
        return img.clone();
    }
    let w = img.width() as i32;
    let h = img.height() as i32;
    let mut out = img.clone();
    for y in 0..h {
        for x in 0..w {
            let center = img.get_pixel(x as u32, y as u32).0;
            let mut sum = [0f32; 3];
            let mut cnt = 0f32;
            for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
                let nx = (x + dx).clamp(0, w - 1) as u32;
                let ny = (y + dy).clamp(0, h - 1) as u32;
                let p = img.get_pixel(nx, ny).0;
                for c in 0..3 {
                    sum[c] += p[c] as f32;
                }
                cnt += 1.0;
            }
            let mut res = [0u8; 4];
            for c in 0..3 {
                let avg = sum[c] / cnt;
                let val = center[c] as f32 + (center[c] as f32 - avg) * k;
                res[c] = val.round().clamp(0.0, 255.0) as u8;
            }
            res[3] = center[3];
            out.put_pixel(x as u32, y as u32, Rgba(res));
        }
    }
    out
}

pub fn oil_paint_sketch(img: &RgbaImage, radius: u32) -> RgbaImage {
    let r = radius.clamp(1, 5) as i32;
    let w = img.width() as i32;
    let h = img.height() as i32;
    let levels = 16usize;
    let mut out = img.clone();
    for y in 0..h {
        for x in 0..w {
            let mut count = [0u32; 16];
            let mut sr = [0u32; 16];
            let mut sg = [0u32; 16];
            let mut sb = [0u32; 16];
            for dy in -r..=r {
                let ny = (y + dy).clamp(0, h - 1) as u32;
                for dx in -r..=r {
                    let nx = (x + dx).clamp(0, w - 1) as u32;
                    let p = img.get_pixel(nx, ny).0;
                    let lum = (p[0] as u32 * 3 + p[1] as u32 * 6 + p[2] as u32) / 10;
                    let bin = ((lum * levels as u32) / 256).min((levels - 1) as u32) as usize;
                    count[bin] += 1;
                    sr[bin] += p[0] as u32;
                    sg[bin] += p[1] as u32;
                    sb[bin] += p[2] as u32;
                }
            }
            let mut best = 0usize;
            for i in 1..levels {
                if count[i] > count[best] {
                    best = i;
                }
            }
            let c = count[best].max(1);
            let alpha = img.get_pixel(x as u32, y as u32)[3];
            out.put_pixel(
                x as u32,
                y as u32,
                Rgba([(sr[best] / c) as u8, (sg[best] / c) as u8, (sb[best] / c) as u8, alpha]),
            );
        }
    }
    out
}

pub fn box_blur_region(img: &mut RgbaImage, x: u32, y: u32, w: u32, h: u32, radius: u32) {
    let img_w = img.width();
    let img_h = img.height();
    let x0 = x.min(img_w);
    let y0 = y.min(img_h);
    let x1 = (x + w).min(img_w);
    let y1 = (y + h).min(img_h);
    if x1 <= x0 || y1 <= y0 || radius == 0 {
        return;
    }
    let r = radius.clamp(1, 32) as i32;
    let rw = (x1 - x0) as usize;
    let rh = (y1 - y0) as usize;
    let mut src = vec![[0u8; 4]; rw * rh];
    for ry in 0..rh {
        for rx in 0..rw {
            src[ry * rw + rx] = img.get_pixel(x0 + rx as u32, y0 + ry as u32).0;
        }
    }
    let mut horiz = vec![[0u8; 4]; rw * rh];
    // 2 passes for smooth Gaussian-like blur
    for _pass in 0..2 {
        for ry in 0..rh {
            for rx in 0..rw {
                let mut acc = [0u32; 4];
                let mut cnt = 0u32;
                let lo = (rx as i32 - r).max(0) as usize;
                let hi = (rx as i32 + r).min(rw as i32 - 1) as usize;
                for kx in lo..=hi {
                    let p = src[ry * rw + kx];
                    acc[0] += p[0] as u32;
                    acc[1] += p[1] as u32;
                    acc[2] += p[2] as u32;
                    acc[3] += p[3] as u32;
                    cnt += 1;
                }
                horiz[ry * rw + rx] = [
                    (acc[0] / cnt) as u8,
                    (acc[1] / cnt) as u8,
                    (acc[2] / cnt) as u8,
                    (acc[3] / cnt) as u8,
                ];
            }
        }
        for ry in 0..rh {
            let lo = (ry as i32 - r).max(0) as usize;
            let hi = (ry as i32 + r).min(rh as i32 - 1) as usize;
            for rx in 0..rw {
                let mut acc = [0u32; 4];
                let mut cnt = 0u32;
                for ky in lo..=hi {
                    let p = horiz[ky * rw + rx];
                    acc[0] += p[0] as u32;
                    acc[1] += p[1] as u32;
                    acc[2] += p[2] as u32;
                    acc[3] += p[3] as u32;
                    cnt += 1;
                }
                src[ry * rw + rx] = [
                    (acc[0] / cnt) as u8,
                    (acc[1] / cnt) as u8,
                    (acc[2] / cnt) as u8,
                    (acc[3] / cnt) as u8,
                ];
            }
        }
    }
    for ry in 0..rh {
        for rx in 0..rw {
            img.put_pixel(x0 + rx as u32, y0 + ry as u32, Rgba(src[ry * rw + rx]));
        }
    }
}

pub fn pixelate_region(img: &mut RgbaImage, x: u32, y: u32, w: u32, h: u32, block_size: u32) {
    let img_w = img.width();
    let img_h = img.height();
    let x0 = x.min(img_w);
    let y0 = y.min(img_h);
    let x1 = (x + w).min(img_w);
    let y1 = (y + h).min(img_h);
    let bs = block_size.max(2);

    let mut by = y0;
    while by < y1 {
        let bh = (by + bs).min(y1) - by;
        let mut bx = x0;
        while bx < x1 {
            let bw = (bx + bs).min(x1) - bx;
            let mut acc = [0u64; 4];
            let mut cnt = 0u64;
            for py in by..(by + bh) {
                for px in bx..(bx + bw) {
                    let p = img.get_pixel(px, py).0;
                    acc[0] += p[0] as u64;
                    acc[1] += p[1] as u64;
                    acc[2] += p[2] as u64;
                    acc[3] += p[3] as u64;
                    cnt += 1;
                }
            }
            let avg = Rgba([
                (acc[0] / cnt) as u8,
                (acc[1] / cnt) as u8,
                (acc[2] / cnt) as u8,
                (acc[3] / cnt) as u8,
            ]);
            for py in by..(by + bh) {
                for px in bx..(bx + bw) {
                    img.put_pixel(px, py, avg);
                }
            }
            bx += bs;
        }
        by += bs;
    }
}

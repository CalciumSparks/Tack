use crate::error::{TackError, TackResult};
use crate::types::Rect;
use image::imageops::{self, FilterType};
use image::{Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResizeFilter {
    Lanczos3,
    CatmullRom,
    Triangle,
    Nearest,
}

impl From<ResizeFilter> for FilterType {
    fn from(f: ResizeFilter) -> Self {
        match f {
            ResizeFilter::Lanczos3 => FilterType::Lanczos3,
            ResizeFilter::CatmullRom => FilterType::CatmullRom,
            ResizeFilter::Triangle => FilterType::Triangle,
            ResizeFilter::Nearest => FilterType::Nearest,
        }
    }
}

pub fn crop(img: &RgbaImage, rect: Rect) -> TackResult<RgbaImage> {
    let bounds = Rect::new(0, 0, img.width(), img.height());
    let clamped = rect.clamp_to(&bounds);
    if clamped.is_empty() {
        return Err(TackError::InvalidRect("Crop region is empty".to_string()));
    }
    Ok(imageops::crop_imm(
        img,
        clamped.x as u32,
        clamped.y as u32,
        clamped.width,
        clamped.height,
    )
    .to_image())
}

pub fn resize(
    img: &RgbaImage,
    width: u32,
    height: u32,
    filter: ResizeFilter,
) -> TackResult<RgbaImage> {
    if width == 0 || height == 0 || width > 32768 || height > 32768 {
        return Err(TackError::InvalidRect(format!(
            "Invalid resize dimensions: {}x{}",
            width, height
        )));
    }
    Ok(imageops::resize(img, width, height, filter.into()))
}

pub fn rotate_90_cw(img: &RgbaImage) -> RgbaImage {
    imageops::rotate90(img)
}

pub fn rotate_90_ccw(img: &RgbaImage) -> RgbaImage {
    imageops::rotate270(img)
}

pub fn rotate_180(img: &RgbaImage) -> RgbaImage {
    imageops::rotate180(img)
}

pub fn flip_horizontal(img: &RgbaImage) -> RgbaImage {
    imageops::flip_horizontal(img)
}

pub fn flip_vertical(img: &RgbaImage) -> RgbaImage {
    imageops::flip_vertical(img)
}

pub fn pad_canvas(
    img: &RgbaImage,
    top: u32,
    right: u32,
    bottom: u32,
    left: u32,
    bg: [u8; 4],
) -> RgbaImage {
    let nw = img.width() + left + right;
    let nh = img.height() + top + bottom;
    let mut out = RgbaImage::from_pixel(nw, nh, Rgba(bg));
    imageops::overlay(&mut out, img, left as i64, top as i64);
    out
}

pub fn rotate_arbitrary(img: &RgbaImage, degrees: f32, bg: [u8; 4]) -> RgbaImage {
    let norm = degrees.rem_euclid(360.0);
    if (norm - 0.0).abs() < 0.01 {
        return img.clone();
    }
    if (norm - 90.0).abs() < 0.01 {
        return rotate_90_cw(img);
    }
    if (norm - 180.0).abs() < 0.01 {
        return rotate_180(img);
    }
    if (norm - 270.0).abs() < 0.01 {
        return rotate_90_ccw(img);
    }

    let rad = norm.to_radians();
    let cos = rad.cos();
    let sin = rad.sin();
    let sw = img.width() as f32;
    let sh = img.height() as f32;
    let dw = (sw * cos.abs() + sh * sin.abs()).ceil().max(1.0) as u32;
    let dh = (sw * sin.abs() + sh * cos.abs()).ceil().max(1.0) as u32;

    let scx = (sw - 1.0) * 0.5;
    let scy = (sh - 1.0) * 0.5;
    let dcx = (dw as f32 - 1.0) * 0.5;
    let dcy = (dh as f32 - 1.0) * 0.5;

    let mut out = RgbaImage::from_pixel(dw, dh, Rgba(bg));
    for y in 0..dh {
        let dy = y as f32 - dcy;
        for x in 0..dw {
            let dx = x as f32 - dcx;
            // Inverse rotate to source
            let sx = dx * cos + dy * sin + scx;
            let sy = -dx * sin + dy * cos + scy;
            if sx >= -0.5 && sy >= -0.5 && sx <= sw - 0.5 && sy <= sh - 0.5 {
                let sample = sample_bilinear(img, sx.clamp(0.0, sw - 1.0), sy.clamp(0.0, sh - 1.0));
                out.put_pixel(x, y, Rgba(sample));
            }
        }
    }
    out
}

pub(crate) fn sample_bilinear(img: &RgbaImage, x: f32, y: f32) -> [u8; 4] {
    let w = img.width();
    let h = img.height();
    let x0 = x.floor().clamp(0.0, (w - 1) as f32) as u32;
    let y0 = y.floor().clamp(0.0, (h - 1) as f32) as u32;
    let x1 = (x0 + 1).min(w - 1);
    let y1 = (y0 + 1).min(h - 1);
    let fx = (x - x0 as f32).clamp(0.0, 1.0);
    let fy = (y - y0 as f32).clamp(0.0, 1.0);

    let p00 = img.get_pixel(x0, y0).0;
    let p10 = img.get_pixel(x1, y0).0;
    let p01 = img.get_pixel(x0, y1).0;
    let p11 = img.get_pixel(x1, y1).0;

    let mut out = [0u8; 4];
    for c in 0..4 {
        let top = p00[c] as f32 * (1.0 - fx) + p10[c] as f32 * fx;
        let bot = p01[c] as f32 * (1.0 - fx) + p11[c] as f32 * fx;
        out[c] = (top * (1.0 - fy) + bot * fy).round().clamp(0.0, 255.0) as u8;
    }
    out
}

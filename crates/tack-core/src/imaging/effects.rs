use crate::annotation::rasterizer::draw_text_on_image;
use chrono::Local;
use image::{Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DropShadowParams {
    pub offset_x: i32,
    pub offset_y: i32,
    pub blur_radius: u32,
    pub opacity: f32, // 0..1
    pub color: [u8; 4],
    pub background: [u8; 4],
}

impl Default for DropShadowParams {
    fn default() -> Self {
        Self {
            offset_x: 6,
            offset_y: 8,
            blur_radius: 14,
            opacity: 0.45,
            color: [0, 0, 0, 255],
            background: [0, 0, 0, 0],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TornEdgeParams {
    pub top: bool,
    pub right: bool,
    pub bottom: bool,
    pub left: bool,
    pub tooth_size: u32,
    pub shadow: bool,
}

impl Default for TornEdgeParams {
    fn default() -> Self {
        Self {
            top: false,
            right: false,
            bottom: true,
            left: false,
            tooth_size: 10,
            shadow: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FadeEdgeParams {
    pub top: bool,
    pub right: bool,
    pub bottom: bool,
    pub left: bool,
    pub size: u32,
    pub fade_to: Option<[u8; 4]>, // None = transparent
}

impl Default for FadeEdgeParams {
    fn default() -> Self {
        Self {
            top: false,
            right: false,
            bottom: true,
            left: false,
            size: 48,
            fade_to: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReflectionParams {
    pub height_ratio: f32, // 0.1..0.8
    pub opacity: f32,      // 0.05..0.8
    pub gap: u32,
    pub background: [u8; 4],
}

impl Default for ReflectionParams {
    fn default() -> Self {
        Self {
            height_ratio: 0.3,
            opacity: 0.35,
            gap: 2,
            background: [0, 0, 0, 0],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BorderParams {
    pub width: u32,
    pub color: [u8; 4],
    pub inner_width: u32,
    pub inner_color: [u8; 4],
    pub corner_radius: f32,
}

impl Default for BorderParams {
    fn default() -> Self {
        Self {
            width: 3,
            color: [59, 130, 246, 255],
            inner_width: 0,
            inner_color: [255, 255, 255, 255],
            corner_radius: 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptionPosition {
    Top,
    Bottom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptionParams {
    pub text: String,
    pub position: CaptionPosition,
    pub align: TextAlign,
    pub bar_height: u32,
    pub font_size: f32,
    pub bg_color: [u8; 4],
    pub fg_color: [u8; 4],
    pub include_timestamp: bool,
}

impl Default for CaptionParams {
    fn default() -> Self {
        Self {
            text: "Tack Capture".to_string(),
            position: CaptionPosition::Bottom,
            align: TextAlign::Left,
            bar_height: 36,
            font_size: 16.0,
            bg_color: [24, 28, 38, 255],
            fg_color: [238, 241, 247, 255],
            include_timestamp: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WatermarkAnchor {
    TopLeft,
    TopCenter,
    TopRight,
    MiddleLeft,
    Center,
    MiddleRight,
    BottomLeft,
    BottomCenter,
    BottomRight,
    Tile,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WatermarkParams {
    pub text: String,
    pub anchor: WatermarkAnchor,
    pub opacity: f32,
    pub font_size: f32,
    pub color: [u8; 4],
    pub margin: u32,
}

impl Default for WatermarkParams {
    fn default() -> Self {
        Self {
            text: "© Tack".to_string(),
            anchor: WatermarkAnchor::BottomRight,
            opacity: 0.45,
            font_size: 22.0,
            color: [255, 255, 255, 255],
            margin: 18,
        }
    }
}

fn alpha_blend(dst: [u8; 4], src: [u8; 4]) -> [u8; 4] {
    let sa = src[3] as f32 / 255.0;
    let da = dst[3] as f32 / 255.0;
    let out_a = sa + da * (1.0 - sa);
    if out_a <= 1e-5 {
        return [0, 0, 0, 0];
    }
    let r = (src[0] as f32 * sa + dst[0] as f32 * da * (1.0 - sa)) / out_a;
    let g = (src[1] as f32 * sa + dst[1] as f32 * da * (1.0 - sa)) / out_a;
    let b = (src[2] as f32 * sa + dst[2] as f32 * da * (1.0 - sa)) / out_a;
    [
        r.round().clamp(0.0, 255.0) as u8,
        g.round().clamp(0.0, 255.0) as u8,
        b.round().clamp(0.0, 255.0) as u8,
        (out_a * 255.0).round().clamp(0.0, 255.0) as u8,
    ]
}

fn separable_blur_alpha(mask: &[f32], w: usize, h: usize, radius: usize) -> Vec<f32> {
    if radius == 0 {
        return mask.to_vec();
    }
    let mut cur = mask.to_vec();
    let mut tmp = vec![0f32; w * h];
    for _pass in 0..3 {
        // Horizontal
        for y in 0..h {
            let row = y * w;
            let mut sum = 0f32;
            let r = radius.min(w - 1);
            for x in 0..=r {
                sum += cur[row + x];
            }
            for x in 0..w {
                let lo = x.saturating_sub(radius);
                let hi = (x + radius).min(w - 1);
                let cnt = (hi - lo + 1) as f32;
                if x > 0 {
                    if x + radius < w {
                        sum += cur[row + x + radius];
                    }
                    if x > radius {
                        sum -= cur[row + x - radius - 1];
                    }
                }
                tmp[row + x] = (sum / cnt).clamp(0.0, 1.0);
            }
        }
        // Vertical
        for x in 0..w {
            let mut sum = 0f32;
            let r = radius.min(h - 1);
            for y in 0..=r {
                sum += tmp[y * w + x];
            }
            for y in 0..h {
                let lo = y.saturating_sub(radius);
                let hi = (y + radius).min(h - 1);
                let cnt = (hi - lo + 1) as f32;
                if y > 0 {
                    if y + radius < h {
                        sum += tmp[(y + radius) * w + x];
                    }
                    if y > radius {
                        sum -= tmp[(y - radius - 1) * w + x];
                    }
                }
                cur[y * w + x] = (sum / cnt).clamp(0.0, 1.0);
            }
        }
    }
    cur
}

pub fn apply_drop_shadow(img: &RgbaImage, params: &DropShadowParams) -> RgbaImage {
    let blur = params.blur_radius.min(64) as usize;
    let pad = blur + 4;
    let pad_left = pad + (-params.offset_x).max(0) as usize;
    let pad_right = pad + params.offset_x.max(0) as usize;
    let pad_top = pad + (-params.offset_y).max(0) as usize;
    let pad_bottom = pad + params.offset_y.max(0) as usize;

    let ow = img.width() as usize + pad_left + pad_right;
    let oh = img.height() as usize + pad_top + pad_bottom;

    let mut mask = vec![0f32; ow * oh];
    let sx0 = (pad_left as i32 + params.offset_x).max(0) as usize;
    let sy0 = (pad_top as i32 + params.offset_y).max(0) as usize;

    for y in 0..img.height() as usize {
        for x in 0..img.width() as usize {
            let a = img.get_pixel(x as u32, y as u32)[3] as f32 / 255.0;
            let dx = sx0 + x;
            let dy = sy0 + y;
            if dx < ow && dy < oh {
                mask[dy * ow + dx] = a;
            }
        }
    }

    let blurred = separable_blur_alpha(&mask, ow, oh, (blur / 2).max(1));
    let opacity = params.opacity.clamp(0.0, 1.0);

    let mut out = RgbaImage::from_pixel(ow as u32, oh as u32, Rgba(params.background));
    for y in 0..oh {
        for x in 0..ow {
            let sa = (blurred[y * ow + x] * opacity * params.color[3] as f32)
                .round()
                .clamp(0.0, 255.0) as u8;
            if sa > 0 {
                let dst = out.get_pixel(x as u32, y as u32).0;
                out.put_pixel(
                    x as u32,
                    y as u32,
                    Rgba(alpha_blend(dst, [params.color[0], params.color[1], params.color[2], sa])),
                );
            }
        }
    }

    for y in 0..img.height() {
        for x in 0..img.width() {
            let dx = pad_left as u32 + x;
            let dy = pad_top as u32 + y;
            let src = img.get_pixel(x, y).0;
            let dst = out.get_pixel(dx, dy).0;
            out.put_pixel(dx, dy, Rgba(alpha_blend(dst, src)));
        }
    }
    out
}

fn hash_noise(i: u32, seed: u32) -> f32 {
    let mut x = i.wrapping_mul(374761393).wrapping_add(seed.wrapping_mul(668265263));
    x = (x ^ (x >> 13)).wrapping_mul(1274126177);
    x ^= x >> 16;
    (x as f32) / (u32::MAX as f32)
}

fn tear_depth(pos: u32, step: u32, amp: f32, seed: u32) -> f32 {
    let s = step.max(2);
    let idx = pos / s;
    let t = (pos % s) as f32 / s as f32;
    let h0 = hash_noise(idx, seed);
    let h1 = hash_noise(idx + 1, seed);
    (h0 + (h1 - h0) * t) * amp
}

pub fn apply_torn_edge(img: &RgbaImage, params: &TornEdgeParams) -> RgbaImage {
    let w = img.width();
    let h = img.height();
    let tooth = params.tooth_size.clamp(3, 40);
    let amp = tooth as f32 * 1.4;
    let mut out = img.clone();

    for y in 0..h {
        for x in 0..w {
            let mut keep = true;
            if params.top && (y as f32) < tear_depth(x, tooth, amp, 11) {
                keep = false;
            }
            if params.bottom && ((h - 1 - y) as f32) < tear_depth(x, tooth, amp, 23) {
                keep = false;
            }
            if params.left && (x as f32) < tear_depth(y, tooth, amp, 37) {
                keep = false;
            }
            if params.right && ((w - 1 - x) as f32) < tear_depth(y, tooth, amp, 53) {
                keep = false;
            }
            if !keep {
                out.put_pixel(x, y, Rgba([0, 0, 0, 0]));
            }
        }
    }

    if params.shadow {
        apply_drop_shadow(
            &out,
            &DropShadowParams {
                offset_x: 3,
                offset_y: 4,
                blur_radius: 8,
                opacity: 0.42,
                color: [0, 0, 0, 255],
                background: [0, 0, 0, 0],
            },
        )
    } else {
        out
    }
}

pub fn apply_fade_edge(img: &RgbaImage, params: &FadeEdgeParams) -> RgbaImage {
    let w = img.width();
    let h = img.height();
    let sz = params.size.max(1) as f32;
    let mut out = img.clone();

    for y in 0..h {
        for x in 0..w {
            let mut factor = 1.0f32;
            if params.top && (y as f32) < sz {
                factor = factor.min(y as f32 / sz);
            }
            if params.bottom && ((h - 1 - y) as f32) < sz {
                factor = factor.min((h - 1 - y) as f32 / sz);
            }
            if params.left && (x as f32) < sz {
                factor = factor.min(x as f32 / sz);
            }
            if params.right && ((w - 1 - x) as f32) < sz {
                factor = factor.min((w - 1 - x) as f32 / sz);
            }
            if factor < 1.0 {
                let p = out.get_pixel(x, y).0;
                let np = if let Some(target) = params.fade_to {
                    [
                        (p[0] as f32 * factor + target[0] as f32 * (1.0 - factor)).round() as u8,
                        (p[1] as f32 * factor + target[1] as f32 * (1.0 - factor)).round() as u8,
                        (p[2] as f32 * factor + target[2] as f32 * (1.0 - factor)).round() as u8,
                        p[3],
                    ]
                } else {
                    [p[0], p[1], p[2], (p[3] as f32 * factor).round() as u8]
                };
                out.put_pixel(x, y, Rgba(np));
            }
        }
    }
    out
}

pub fn apply_reflection(img: &RgbaImage, params: &ReflectionParams) -> RgbaImage {
    let w = img.width();
    let h = img.height();
    let rh = ((h as f32 * params.height_ratio.clamp(0.05, 1.0)).round() as u32).max(1);
    let mut out = RgbaImage::from_pixel(w, h + params.gap + rh, Rgba(params.background));

    for y in 0..h {
        for x in 0..w {
            let src = img.get_pixel(x, y).0;
            let dst = out.get_pixel(x, y).0;
            out.put_pixel(x, y, Rgba(alpha_blend(dst, src)));
        }
    }

    let op = params.opacity.clamp(0.0, 1.0);
    for y in 0..rh {
        let sy = h.saturating_sub(1 + y);
        let fade = (1.0 - y as f32 / rh as f32).powf(1.5) * op;
        for x in 0..w {
            let mut src = img.get_pixel(x, sy).0;
            src[3] = (src[3] as f32 * fade).round() as u8;
            let dy = h + params.gap + y;
            let dst = out.get_pixel(x, dy).0;
            out.put_pixel(x, dy, Rgba(alpha_blend(dst, src)));
        }
    }
    out
}

pub fn apply_border(img: &RgbaImage, params: &BorderParams) -> RgbaImage {
    let iw = params.inner_width;
    let ow = params.width;
    let total_pad = iw + ow;
    let nw = img.width() + total_pad * 2;
    let nh = img.height() + total_pad * 2;
    let mut out = RgbaImage::from_pixel(nw, nh, Rgba(params.color));

    if iw > 0 {
        for y in ow..(nh - ow) {
            for x in ow..(nw - ow) {
                out.put_pixel(x, y, Rgba(params.inner_color));
            }
        }
    }

    for y in 0..img.height() {
        for x in 0..img.width() {
            let dx = total_pad + x;
            let dy = total_pad + y;
            let src = img.get_pixel(x, y).0;
            let dst = out.get_pixel(dx, dy).0;
            out.put_pixel(dx, dy, Rgba(alpha_blend(dst, src)));
        }
    }

    if params.corner_radius > 0.5 {
        let r = params.corner_radius.min(nw.min(nh) as f32 * 0.5);
        for y in 0..nh {
            for x in 0..nw {
                let cx = if (x as f32) < r {
                    r
                } else if (x as f32) > nw as f32 - 1.0 - r {
                    nw as f32 - 1.0 - r
                } else {
                    continue;
                };
                let cy = if (y as f32) < r {
                    r
                } else if (y as f32) > nh as f32 - 1.0 - r {
                    nh as f32 - 1.0 - r
                } else {
                    continue;
                };
                let dist = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
                if dist > r + 0.5 {
                    out.put_pixel(x, y, Rgba([0, 0, 0, 0]));
                } else if dist > r - 0.5 {
                    let mut p = out.get_pixel(x, y).0;
                    p[3] = (p[3] as f32 * (r + 0.5 - dist).clamp(0.0, 1.0)).round() as u8;
                    out.put_pixel(x, y, Rgba(p));
                }
            }
        }
    }
    out
}

pub fn apply_caption_bar(img: &RgbaImage, params: &CaptionParams) -> RgbaImage {
    let w = img.width();
    let h = img.height();
    let bar_h = params.bar_height.max(18);
    let mut out = RgbaImage::from_pixel(w, h + bar_h, Rgba(params.bg_color));

    let img_y = match params.position {
        CaptionPosition::Top => bar_h,
        CaptionPosition::Bottom => 0,
    };
    let bar_y = match params.position {
        CaptionPosition::Top => 0,
        CaptionPosition::Bottom => h,
    };
    image::imageops::overlay(&mut out, img, 0, img_y as i64);

    let text = if params.include_timestamp {
        let ts = Local::now().format("%Y-%m-%d %H:%M").to_string();
        if params.text.trim().is_empty() {
            ts
        } else {
            format!("{}  ·  {}", params.text.trim(), ts)
        }
    } else {
        params.text.clone()
    };

    let approx_w = text.chars().count() as f32 * params.font_size * 0.56;
    let tx = match params.align {
        TextAlign::Left => 12.0,
        TextAlign::Center => ((w as f32 - approx_w) * 0.5).max(8.0),
        TextAlign::Right => (w as f32 - approx_w - 12.0).max(8.0),
    };
    let ty = bar_y as f32 + ((bar_h as f32 - params.font_size) * 0.5).max(2.0);
    draw_text_on_image(&mut out, &text, tx, ty, params.font_size, params.fg_color, 1.0);
    out
}

pub fn apply_watermark(img: &RgbaImage, params: &WatermarkParams) -> RgbaImage {
    if params.text.trim().is_empty() {
        return img.clone();
    }
    let mut out = img.clone();
    let w = img.width() as f32;
    let h = img.height() as f32;
    let op = params.opacity.clamp(0.02, 1.0);
    let est_w = params.text.chars().count() as f32 * params.font_size * 0.58;
    let est_h = params.font_size * 1.15;
    let m = params.margin as f32;

    if params.anchor == WatermarkAnchor::Tile {
        let step_x = (est_w + 90.0).max(120.0);
        let step_y = (est_h + 90.0).max(100.0);
        let mut y = 20.0;
        let mut row = 0;
        while y < h {
            let mut x = if row % 2 == 0 { 16.0 } else { 16.0 + step_x * 0.5 };
            while x < w {
                draw_text_on_image(
                    &mut out,
                    &params.text,
                    x,
                    y,
                    params.font_size,
                    params.color,
                    op,
                );
                x += step_x;
            }
            y += step_y;
            row += 1;
        }
        return out;
    }

    let (x, y) = match params.anchor {
        WatermarkAnchor::TopLeft => (m, m),
        WatermarkAnchor::TopCenter => ((w - est_w) * 0.5, m),
        WatermarkAnchor::TopRight => (w - est_w - m, m),
        WatermarkAnchor::MiddleLeft => (m, (h - est_h) * 0.5),
        WatermarkAnchor::Center => ((w - est_w) * 0.5, (h - est_h) * 0.5),
        WatermarkAnchor::MiddleRight => (w - est_w - m, (h - est_h) * 0.5),
        WatermarkAnchor::BottomLeft => (m, h - est_h - m),
        WatermarkAnchor::BottomCenter => ((w - est_w) * 0.5, h - est_h - m),
        WatermarkAnchor::BottomRight => (w - est_w - m, h - est_h - m),
        WatermarkAnchor::Tile => unreachable!(),
    };
    draw_text_on_image(
        &mut out,
        &params.text,
        x.max(4.0),
        y.max(4.0),
        params.font_size,
        params.color,
        op,
    );
    out
}

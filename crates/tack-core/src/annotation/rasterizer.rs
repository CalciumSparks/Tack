use crate::annotation::model::{
    Annotation, AnnotationKind, ArrowHeadStyle, ArrowShaftStyle, BadgeShape, DashStyle,
    LineCapShape, SpotlightShape, TextAlign,
};
use crate::imaging::adjustments::{box_blur_region, pixelate_region};
use crate::imaging::transforms::sample_bilinear;
use ab_glyph::{Font, FontArc, FontVec, GlyphId, PxScale, ScaleFont};
use base64::Engine;
use image::{Rgba, RgbaImage};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tiny_skia::{
    BlendMode, Color, FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, Stroke, StrokeDash,
    Transform,
};

static SYSTEM_FONT: OnceLock<Option<FontArc>> = OnceLock::new();
static CJK_FONT: OnceLock<Option<FontArc>> = OnceLock::new();
static FONT_CACHE: OnceLock<Mutex<HashMap<String, Option<FontArc>>>> = OnceLock::new();

fn try_load_font_path(path: &str) -> Option<FontArc> {
    let bytes = std::fs::read(path).ok()?;
    if path.to_ascii_lowercase().ends_with(".ttc") {
        let fv = FontVec::try_from_vec_and_index(bytes, 0).ok()?;
        Some(FontArc::new(fv))
    } else {
        FontArc::try_from_vec(bytes).ok()
    }
}

fn load_system_font() -> Option<&'static FontArc> {
    SYSTEM_FONT
        .get_or_init(|| {
            let candidates = [
                // Windows
                r"C:\Windows\Fonts\segoeui.ttf",
                r"C:\Windows\Fonts\arial.ttf",
                r"C:\Windows\Fonts\msyh.ttc",
                r"C:\Windows\Fonts\calibri.ttf",
                // macOS
                "/System/Library/Fonts/SFNS.ttf",
                "/System/Library/Fonts/Helvetica.ttc",
                "/Library/Fonts/Arial.ttf",
                // Linux
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
                "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
                "/usr/share/fonts/noto/NotoSans-Regular.ttf",
                "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
                "/usr/share/fonts/google-noto/NotoSans-Regular.ttf",
            ];
            for path in candidates {
                if let Some(font) = try_load_font_path(path) {
                    return Some(font);
                }
            }
            None
        })
        .as_ref()
}

fn load_cjk_font() -> Option<&'static FontArc> {
    CJK_FONT
        .get_or_init(|| {
            let candidates = [
                // Windows
                r"C:\Windows\Fonts\msyh.ttc",
                r"C:\Windows\Fonts\simhei.ttf",
                r"C:\Windows\Fonts\simsun.ttc",
                // macOS
                "/System/Library/Fonts/PingFang.ttc",
                "/System/Library/Fonts/STHeiti Light.ttc",
                // Linux
                "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
                "/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc",
                "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
            ];
            for path in candidates {
                if let Some(font) = try_load_font_path(path) {
                    return Some(font);
                }
            }
            None
        })
        .as_ref()
}

fn font_for_char(ch: char) -> Option<&'static FontArc> {
    let primary = load_system_font();
    if let Some(p) = primary {
        if p.glyph_id(ch) != GlyphId(0) {
            return Some(p);
        }
    }
    if let Some(cjk) = load_cjk_font() {
        if cjk.glyph_id(ch) != GlyphId(0) {
            return Some(cjk);
        }
    }
    primary
}

// Compact 5×7 ASCII bitmap fallback font so text & step badges ALWAYS render
// cleanly even on headless Linux systems with zero TTF fonts installed.
fn fallback_glyph_5x7(ch: char) -> [u8; 7] {
    match ch.to_ascii_uppercase() {
        'A' => [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
        'B' => [0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E],
        'C' => [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
        'D' => [0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E],
        'E' => [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
        'F' => [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
        'G' => [0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F],
        'H' => [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
        'I' => [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
        'J' => [0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C],
        'K' => [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
        'L' => [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
        'M' => [0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11],
        'N' => [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
        'O' => [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
        'P' => [0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10],
        'Q' => [0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D],
        'R' => [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
        'S' => [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
        'T' => [0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
        'U' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
        'V' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04],
        'W' => [0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11],
        'X' => [0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11],
        'Y' => [0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04],
        'Z' => [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
        '0' => [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
        '1' => [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
        '2' => [0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F],
        '3' => [0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E],
        '4' => [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
        '5' => [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
        '6' => [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
        '7' => [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
        '8' => [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
        '9' => [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
        '.' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C],
        ',' => [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
        ':' => [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00],
        '-' => [0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00],
        '_' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F],
        '!' => [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
        '?' => [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
        '/' => [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
        '+' => [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
        '(' => [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
        ')' => [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
        ' ' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        _ => [0x1F, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1F],
    }
}

fn blend_pixel(img: &mut RgbaImage, x: i32, y: i32, color: [u8; 4], alpha_mul: f32) {
    if x < 0 || y < 0 || x >= img.width() as i32 || y >= img.height() as i32 {
        return;
    }
    let sa = (color[3] as f32 / 255.0) * alpha_mul.clamp(0.0, 1.0);
    if sa <= 1e-4 {
        return;
    }
    let dst = img.get_pixel(x as u32, y as u32).0;
    let da = dst[3] as f32 / 255.0;
    let out_a = sa + da * (1.0 - sa);
    if out_a <= 1e-4 {
        return;
    }
    let r = (color[0] as f32 * sa + dst[0] as f32 * da * (1.0 - sa)) / out_a;
    let g = (color[1] as f32 * sa + dst[1] as f32 * da * (1.0 - sa)) / out_a;
    let b = (color[2] as f32 * sa + dst[2] as f32 * da * (1.0 - sa)) / out_a;
    img.put_pixel(
        x as u32,
        y as u32,
        Rgba([
            r.round().clamp(0.0, 255.0) as u8,
            g.round().clamp(0.0, 255.0) as u8,
            b.round().clamp(0.0, 255.0) as u8,
            (out_a * 255.0).round().clamp(0.0, 255.0) as u8,
        ]),
    );
}

pub fn measure_text_width(text: &str, font_size: f32) -> f32 {
    if load_system_font().is_some() || load_cjk_font().is_some() {
        let scale = PxScale::from(font_size.max(6.0));
        let mut width = 0.0f32;
        for ch in text.chars() {
            if let Some(font) = font_for_char(ch) {
                let scaled = font.as_scaled(scale);
                width += scaled.h_advance(scaled.glyph_id(ch));
            } else {
                width += font_size * 0.6;
            }
        }
        width
    } else {
        let px = (font_size / 7.0).max(1.0);
        text.chars().count() as f32 * 6.0 * px
    }
}

fn load_cached_font_path(path: &str) -> Option<FontArc> {
    let cache = FONT_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = cache.lock().unwrap();
    if let Some(cached) = map.get(path) {
        return cached.clone();
    }
    let loaded = try_load_font_path(path);
    map.insert(path.to_string(), loaded.clone());
    loaded
}

fn font_candidates(family: &str, bold: bool, italic: bool) -> (Vec<&'static str>, bool, bool) {
    let norm = family.trim().to_ascii_lowercase();
    match norm.as_str() {
        "microsoft yahei" | "微软雅黑" | "msyh" => {
            if bold {
                (vec![r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\msyh.ttc"], true, false)
            } else {
                (vec![r"C:\Windows\Fonts\msyh.ttc", "/System/Library/Fonts/PingFang.ttc"], false, false)
            }
        }
        "simsun" | "宋体" => (vec![r"C:\Windows\Fonts\simsun.ttc", "/System/Library/Fonts/STHeiti Light.ttc"], false, false),
        "simhei" | "黑体" => (vec![r"C:\Windows\Fonts\simhei.ttf", "/System/Library/Fonts/STHeiti Light.ttc"], false, false),
        "kaiti" | "楷体" => (vec![r"C:\Windows\Fonts\simkai.ttf", r"C:\Windows\Fonts\STKAITI.TTF"], false, false),
        "fangsong" | "仿宋" => (vec![r"C:\Windows\Fonts\simfang.ttf", r"C:\Windows\Fonts\STFANGSO.TTF"], false, false),
        "dengxian" | "等线" => {
            if bold {
                (vec![r"C:\Windows\Fonts\Dengb.ttf", r"C:\Windows\Fonts\Deng.ttf"], true, false)
            } else {
                (vec![r"C:\Windows\Fonts\Deng.ttf"], false, false)
            }
        }
        "stxingkai" | "华文行楷" => (vec![r"C:\Windows\Fonts\STXINGKA.TTF"], false, false),
        "lisu" | "隶书" => (vec![r"C:\Windows\Fonts\SIMLI.TTF"], false, false),
        "youyuan" | "幼圆" => (vec![r"C:\Windows\Fonts\SIMYOU.TTF"], false, false),
        "segoe ui" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\segoeuiz.ttf", r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\segoeui.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\segoeui.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\segoeuii.ttf", r"C:\Windows\Fonts\segoeui.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\segoeui.ttf"], false, false),
        },
        "arial" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\arialbi.ttf", "/Library/Fonts/Arial Bold Italic.ttf", r"C:\Windows\Fonts\arial.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\arialbd.ttf", "/Library/Fonts/Arial Bold.ttf", r"C:\Windows\Fonts\arial.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\ariali.ttf", "/Library/Fonts/Arial Italic.ttf", r"C:\Windows\Fonts\arial.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\arial.ttf", "/Library/Fonts/Arial.ttf", "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf"], false, false),
        },
        "times new roman" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\timesbi.ttf", r"C:\Windows\Fonts\times.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\timesbd.ttf", r"C:\Windows\Fonts\times.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\timesi.ttf", r"C:\Windows\Fonts\times.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\times.ttf", "/usr/share/fonts/liberation-serif-fonts/LiberationSerif-Regular.ttf"], false, false),
        },
        "georgia" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\georgiaz.ttf", r"C:\Windows\Fonts\georgia.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\georgiab.ttf", r"C:\Windows\Fonts\georgia.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\georgiai.ttf", r"C:\Windows\Fonts\georgia.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\georgia.ttf"], false, false),
        },
        "consolas" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\consolaz.ttf", r"C:\Windows\Fonts\consola.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\consolab.ttf", r"C:\Windows\Fonts\consola.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\consolai.ttf", r"C:\Windows\Fonts\consola.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\consola.ttf", "/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono.ttf"], false, false),
        },
        "courier new" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\courbi.ttf", r"C:\Windows\Fonts\cour.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\courbd.ttf", r"C:\Windows\Fonts\cour.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\couri.ttf", r"C:\Windows\Fonts\cour.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\cour.ttf", "/usr/share/fonts/liberation-mono-fonts/LiberationMono-Regular.ttf"], false, false),
        },
        "comic sans ms" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\comicz.ttf", r"C:\Windows\Fonts\comic.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\comicbd.ttf", r"C:\Windows\Fonts\comic.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\comici.ttf", r"C:\Windows\Fonts\comic.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\comic.ttf"], false, false),
        },
        "impact" => (vec![r"C:\Windows\Fonts\impact.ttf"], false, false),
        "verdana" => match (bold, italic) {
            (true, true) => (vec![r"C:\Windows\Fonts\verdanaz.ttf", r"C:\Windows\Fonts\verdana.ttf"], true, true),
            (true, false) => (vec![r"C:\Windows\Fonts\verdanab.ttf", r"C:\Windows\Fonts\verdana.ttf"], true, false),
            (false, true) => (vec![r"C:\Windows\Fonts\verdanai.ttf", r"C:\Windows\Fonts\verdana.ttf"], false, true),
            _ => (vec![r"C:\Windows\Fonts\verdana.ttf"], false, false),
        },
        _ => (vec![], false, false),
    }
}

fn load_family_font(family: Option<&str>, bold: bool, italic: bool) -> (Option<FontArc>, bool, bool) {
    let Some(fam) = family.filter(|s| !s.trim().is_empty()) else {
        return (None, false, false);
    };
    let (paths, wants_b, wants_i) = font_candidates(fam, bold, italic);
    for (idx, path) in paths.iter().enumerate() {
        if let Some(font) = load_cached_font_path(path) {
            let native_b = wants_b && idx == 0;
            let native_i = wants_i && idx == 0;
            return (Some(font), native_b, native_i);
        }
    }
    (None, false, false)
}

fn font_for_char_with_family<'a>(
    ch: char,
    preferred: Option<&'a FontArc>,
    native_bold: bool,
    native_italic: bool,
) -> Option<(&'a FontArc, bool, bool)> {
    if let Some(pref) = preferred {
        if pref.glyph_id(ch) != GlyphId(0) {
            return Some((pref, native_bold, native_italic));
        }
    }
    if let Some(p) = load_system_font() {
        if p.glyph_id(ch) != GlyphId(0) {
            return Some((p, false, false));
        }
    }
    if let Some(cjk) = load_cjk_font() {
        if cjk.glyph_id(ch) != GlyphId(0) {
            return Some((cjk, false, false));
        }
    }
    preferred
        .map(|f| (f, native_bold, native_italic))
        .or_else(|| load_system_font().map(|f| (f, false, false)))
}

pub struct TextRenderStyle<'a> {
    pub font_family: Option<&'a str>,
    pub font_size: f32,
    pub color: [u8; 4],
    pub opacity: f32,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub align: TextAlign,
    pub outline_color: Option<[u8; 4]>,
    pub outline_width: f32,
}

fn draw_rect_bar(img: &mut RgbaImage, x0: f32, y0: f32, w: f32, h: f32, color: [u8; 4], opacity: f32) {
    let ix0 = x0.floor() as i32;
    let ix1 = (x0 + w).ceil() as i32;
    let iy0 = y0.floor() as i32;
    let iy1 = (y0 + h).ceil() as i32;
    for py in iy0..=iy1 {
        for px in ix0..=ix1 {
            blend_pixel(img, px, py, color, opacity);
        }
    }
}

pub fn draw_text_rich_on_image(
    img: &mut RgbaImage,
    text: &str,
    x: f32,
    y: f32,
    box_w: f32,
    style: &TextRenderStyle<'_>,
) {
    let font_size = style.font_size.max(6.0);
    let lines: Vec<&str> = text.split('\n').collect();
    let line_h = font_size * 1.25;
    let (pref_font, native_b, native_i) =
        load_family_font(style.font_family, style.bold, style.italic);
    let pref_ref = pref_font.as_ref();

    let outline_offsets: Vec<(f32, f32)> = match (style.outline_color, style.outline_width > 0.2) {
        (Some(_), true) => {
            let r = style.outline_width.clamp(0.8, 6.0);
            let steps = 12;
            (0..steps)
                .map(|i| {
                    let a = (i as f32 / steps as f32) * std::f32::consts::TAU;
                    (a.cos() * r, a.sin() * r)
                })
                .collect()
        }
        _ => Vec::new(),
    };

    let primary: Option<&FontArc> = pref_ref
        .or_else(|| load_system_font())
        .or_else(|| load_cjk_font());
    if let Some(primary) = primary {
        let scale = PxScale::from(font_size);
        let ascent = primary.as_scaled(scale).ascent();

        let measure_line = |line: &str| -> f32 {
            let mut w = 0.0f32;
            for ch in line.chars() {
                if let Some((font, nb, _)) = font_for_char_with_family(ch, pref_ref, native_b, native_i) {
                    let scaled = font.as_scaled(scale);
                    let syn_b = style.bold && !nb;
                    w += scaled.h_advance(scaled.glyph_id(ch)) + if syn_b { 0.35 } else { 0.0 };
                } else {
                    w += font_size * 0.6;
                }
            }
            w
        };

        for (li, line) in lines.iter().enumerate() {
            let line_w = measure_line(line);
            let line_x = match style.align {
                TextAlign::Left => x,
                TextAlign::Center => x + ((box_w - line_w) * 0.5).max(0.0),
                TextAlign::Right => x + (box_w - line_w).max(0.0),
            };
            let baseline_y = y + ascent + li as f32 * line_h;

            let pass_render = |img: &mut RgbaImage, ox: f32, oy: f32, col: [u8; 4]| {
                let mut cursor_x = line_x + ox;
                for ch in line.chars() {
                    if let Some((font, nb, ni)) = font_for_char_with_family(ch, pref_ref, native_b, native_i) {
                        let scaled = font.as_scaled(scale);
                        let glyph_id = scaled.glyph_id(ch);
                        let syn_b = style.bold && !nb;
                        let syn_i = style.italic && !ni;
                        let bold_offs: &[f32] = if syn_b { &[0.0, 0.85] } else { &[0.0] };
                        for &bx in bold_offs {
                            let glyph = glyph_id.with_scale_and_position(
                                scale,
                                ab_glyph::point(cursor_x + bx, baseline_y + oy),
                            );
                            if let Some(outlined) = font.outline_glyph(glyph) {
                                let bounds = outlined.px_bounds();
                                outlined.draw(|gx, gy, coverage| {
                                    let px = bounds.min.x as i32 + gx as i32;
                                    let py = bounds.min.y as i32 + gy as i32;
                                    let shear = if syn_i {
                                        ((baseline_y + oy - py as f32) * 0.22).round() as i32
                                    } else {
                                        0
                                    };
                                    blend_pixel(img, px + shear, py, col, coverage * style.opacity);
                                });
                            }
                        }
                        cursor_x += scaled.h_advance(glyph_id) + if syn_b { 0.35 } else { 0.0 };
                    } else {
                        cursor_x += font_size * 0.6;
                    }
                }
            };

            let bar_h = (font_size * 0.07).max(1.2);
            let ul_y = baseline_y + font_size * 0.14;
            let st_y = baseline_y - font_size * 0.30;

            // Outline pass (drawn behind foreground text & decorations)
            if let Some(oc) = style.outline_color {
                for &(ox, oy) in &outline_offsets {
                    pass_render(img, ox, oy, oc);
                }
                if !outline_offsets.is_empty() && line_w > 1.0 {
                    let pad = style.outline_width.clamp(0.8, 6.0);
                    if style.underline {
                        draw_rect_bar(img, line_x - pad * 0.5, ul_y - pad * 0.5, line_w + pad, bar_h + pad, oc, style.opacity);
                    }
                    if style.strikethrough {
                        draw_rect_bar(img, line_x - pad * 0.5, st_y - pad * 0.5, line_w + pad, bar_h + pad, oc, style.opacity);
                    }
                }
            }

            // Foreground fill pass
            pass_render(img, 0.0, 0.0, style.color);

            if line_w > 1.0 {
                if style.underline {
                    draw_rect_bar(img, line_x, ul_y, line_w, bar_h, style.color, style.opacity);
                }
                if style.strikethrough {
                    draw_rect_bar(img, line_x, st_y, line_w, bar_h, style.color, style.opacity);
                }
            }
        }
    } else {
        draw_text_styled_on_image(
            img,
            text,
            x,
            y,
            font_size,
            style.color,
            style.opacity,
            style.bold,
            style.italic,
        );
    }
}

pub fn draw_text_styled_on_image(
    img: &mut RgbaImage,
    text: &str,
    x: f32,
    y: f32,
    font_size: f32,
    color: [u8; 4],
    opacity: f32,
    bold: bool,
    italic: bool,
) {
    let lines: Vec<&str> = text.split('\n').collect();
    let line_h = font_size * 1.25;
    let bold_offsets: &[f32] = if bold { &[0.0, 0.85] } else { &[0.0] };

    if let Some(primary) = load_system_font().or_else(load_cjk_font) {
        let scale = PxScale::from(font_size.max(6.0));
        let ascent = primary.as_scaled(scale).ascent();

        for (li, line) in lines.iter().enumerate() {
            let mut cursor_x = x;
            let baseline_y = y + ascent + li as f32 * line_h;
            for ch in line.chars() {
                if let Some(font) = font_for_char(ch) {
                    let scaled = font.as_scaled(scale);
                    let glyph_id = scaled.glyph_id(ch);
                    for &ox in bold_offsets {
                        let glyph = glyph_id.with_scale_and_position(
                            scale,
                            ab_glyph::point(cursor_x + ox, baseline_y),
                        );
                        if let Some(outlined) = font.outline_glyph(glyph) {
                            let bounds = outlined.px_bounds();
                            outlined.draw(|gx, gy, coverage| {
                                let px = bounds.min.x as i32 + gx as i32;
                                let py = bounds.min.y as i32 + gy as i32;
                                let shear = if italic {
                                    ((baseline_y - py as f32) * 0.22).round() as i32
                                } else {
                                    0
                                };
                                blend_pixel(img, px + shear, py, color, coverage * opacity);
                            });
                        }
                    }
                    cursor_x += scaled.h_advance(glyph_id) + if bold { 0.35 } else { 0.0 };
                } else {
                    cursor_x += font_size * 0.6;
                }
            }
        }
    } else {
        // Bitmap fallback
        let scale = (font_size / 7.0).round().max(1.0) as i32;
        for (li, line) in lines.iter().enumerate() {
            let mut cx = x.round() as i32;
            let cy = (y + li as f32 * line_h).round() as i32;
            let baseline_y = cy + 7 * scale;
            for ch in line.chars() {
                let rows = fallback_glyph_5x7(ch);
                for (ry, bits) in rows.iter().enumerate() {
                    for rx in 0..5 {
                        if (bits >> (4 - rx)) & 1 == 1 {
                            for sy in 0..scale {
                                for sx in 0..scale {
                                    let px = cx + rx * scale + sx;
                                    let py = cy + ry as i32 * scale + sy;
                                    let shear = if italic {
                                        ((baseline_y - py) as f32 * 0.22).round() as i32
                                    } else {
                                        0
                                    };
                                    blend_pixel(img, px + shear, py, color, opacity);
                                    if bold {
                                        blend_pixel(img, px + shear + 1, py, color, opacity);
                                    }
                                }
                            }
                        }
                    }
                }
                cx += 6 * scale;
            }
        }
    }
}

pub fn draw_text_on_image(
    img: &mut RgbaImage,
    text: &str,
    x: f32,
    y: f32,
    font_size: f32,
    color: [u8; 4],
    opacity: f32,
) {
    draw_text_styled_on_image(img, text, x, y, font_size, color, opacity, false, false);
}

fn rgba_to_pixmap(img: &RgbaImage) -> Pixmap {
    let w = img.width();
    let h = img.height();
    let mut pixmap = Pixmap::new(w, h).expect("valid pixmap dimensions");
    let data = pixmap.data_mut();
    for (i, px) in img.pixels().enumerate() {
        let a = px[3] as f32 / 255.0;
        let off = i * 4;
        data[off] = (px[0] as f32 * a).round() as u8;
        data[off + 1] = (px[1] as f32 * a).round() as u8;
        data[off + 2] = (px[2] as f32 * a).round() as u8;
        data[off + 3] = px[3];
    }
    pixmap
}

fn pixmap_to_rgba(pixmap: &Pixmap) -> RgbaImage {
    let w = pixmap.width();
    let h = pixmap.height();
    let mut img = RgbaImage::new(w, h);
    let data = pixmap.data();
    for (i, px) in img.pixels_mut().enumerate() {
        let off = i * 4;
        let a = data[off + 3];
        if a == 0 {
            *px = Rgba([0, 0, 0, 0]);
        } else {
            let inv = 255.0 / a as f32;
            *px = Rgba([
                (data[off] as f32 * inv).round().clamp(0.0, 255.0) as u8,
                (data[off + 1] as f32 * inv).round().clamp(0.0, 255.0) as u8,
                (data[off + 2] as f32 * inv).round().clamp(0.0, 255.0) as u8,
                a,
            ]);
        }
    }
    img
}

fn make_paint(rgba: [u8; 4], opacity: f32) -> Paint<'static> {
    let mut p = Paint::default();
    p.set_color(Color::from_rgba8(
        rgba[0],
        rgba[1],
        rgba[2],
        (rgba[3] as f32 * opacity.clamp(0.0, 1.0)).round() as u8,
    ));
    p.anti_alias = true;
    p
}

fn make_stroke_with_cap(width: f32, dash: DashStyle, has_end_cap: bool) -> Stroke {
    let mut s = Stroke {
        width: width.max(0.5),
        line_cap: if has_end_cap {
            LineCap::Butt
        } else {
            LineCap::Round
        },
        line_join: LineJoin::Round,
        ..Default::default()
    };
    let w = width.max(1.5);
    match dash {
        DashStyle::Solid => {}
        DashStyle::Dashed => {
            s.dash = StrokeDash::new(vec![w * 3.5, w * 2.2], 0.0);
        }
        DashStyle::Dotted => {
            s.dash = StrokeDash::new(vec![0.1, w * 2.2], 0.0);
        }
    }
    s
}

fn make_stroke(width: f32, dash: DashStyle) -> Stroke {
    make_stroke_with_cap(width, dash, false)
}

fn head_style_to_cap(style: ArrowHeadStyle) -> LineCapShape {
    match style {
        ArrowHeadStyle::Filled => LineCapShape::ArrowFilled,
        ArrowHeadStyle::Open => LineCapShape::ArrowOpen,
        ArrowHeadStyle::Tapered => LineCapShape::ArrowTriangle,
    }
}

fn is_arrow_cap(cap: LineCapShape) -> bool {
    matches!(
        cap,
        LineCapShape::ArrowFilled | LineCapShape::ArrowOpen | LineCapShape::ArrowTriangle
    )
}

fn resolve_arrow_caps(
    head_style: ArrowHeadStyle,
    double_headed: bool,
    start_cap: Option<LineCapShape>,
    end_cap: Option<LineCapShape>,
) -> (LineCapShape, LineCapShape) {
    let end = end_cap.unwrap_or_else(|| head_style_to_cap(head_style));
    let start = start_cap.unwrap_or(if double_headed {
        end
    } else {
        LineCapShape::None
    });
    (start, end)
}

fn cap_metrics(sw: f32) -> (f32, f32, f32, f32, f32) {
    let head_len = (sw * 3.4 + 6.0).max(14.0);
    let half_w = (sw * 1.45).max(head_len * 0.42);
    let dot_r = (sw * 1.35).max(4.5);
    let bar_half = (sw * 2.2).max(8.0);
    let diamond_r = (sw * 1.65).max(6.0);
    (head_len, half_w, dot_r, bar_half, diamond_r)
}

fn cap_trim_distance(cap: LineCapShape, sw: f32) -> f32 {
    let (head_len, _half_w, dot_r, _bar_half, diamond_r) = cap_metrics(sw);
    match cap {
        LineCapShape::None | LineCapShape::Bar => 0.0,
        LineCapShape::ArrowFilled => head_len * 0.70,
        LineCapShape::ArrowTriangle => head_len * 0.92,
        LineCapShape::ArrowOpen => (sw * 0.75).max(1.0),
        LineCapShape::Dot => dot_r * 0.5,
        LineCapShape::Circle => dot_r,
        LineCapShape::Diamond => diamond_r * 0.85,
    }
}

fn draw_line_cap(
    pixmap: &mut Pixmap,
    tip_x: f32,
    tip_y: f32,
    dir_x: f32,
    dir_y: f32,
    cap: LineCapShape,
    sw: f32,
    color: [u8; 4],
    fill_color: Option<[u8; 4]>,
    opacity: f32,
    scale_mul: f32,
) {
    if cap == LineCapShape::None {
        return;
    }
    let len = (dir_x * dir_x + dir_y * dir_y).sqrt();
    if len < 1e-4 {
        return;
    }
    let ux = dir_x / len;
    let uy = dir_y / len;
    let nx = -uy;
    let ny = ux;
    let (base_hl, base_hw, dot_r, bar_half, diamond_r) = cap_metrics(sw);
    let head_len = base_hl * scale_mul;
    let half_w = base_hw * scale_mul;
    let paint = make_paint(color, opacity);

    match cap {
        LineCapShape::None => {}
        LineCapShape::ArrowFilled | LineCapShape::ArrowTriangle => {
            let mut pb = PathBuilder::new();
            pb.move_to(tip_x, tip_y);
            pb.line_to(tip_x - ux * head_len + nx * half_w, tip_y - uy * head_len + ny * half_w);
            if cap == LineCapShape::ArrowFilled {
                pb.line_to(tip_x - ux * head_len * 0.72, tip_y - uy * head_len * 0.72);
            }
            pb.line_to(tip_x - ux * head_len - nx * half_w, tip_y - uy * head_len - ny * half_w);
            pb.close();
            if let Some(path) = pb.finish() {
                pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
            }
        }
        LineCapShape::ArrowOpen => {
            let mut pb = PathBuilder::new();
            pb.move_to(tip_x - ux * head_len + nx * half_w, tip_y - uy * head_len + ny * half_w);
            pb.line_to(tip_x, tip_y);
            pb.line_to(tip_x - ux * head_len - nx * half_w, tip_y - uy * head_len - ny * half_w);
            if let Some(path) = pb.finish() {
                let s = Stroke {
                    width: sw.max(1.5),
                    line_cap: LineCap::Round,
                    line_join: LineJoin::Miter,
                    ..Default::default()
                };
                pixmap.stroke_path(&path, &paint, &s, Transform::identity(), None);
            }
        }
        LineCapShape::Bar => {
            let mut pb = PathBuilder::new();
            pb.move_to(tip_x + nx * bar_half, tip_y + ny * bar_half);
            pb.line_to(tip_x - nx * bar_half, tip_y - ny * bar_half);
            if let Some(path) = pb.finish() {
                let s = Stroke {
                    width: sw.max(1.8),
                    line_cap: LineCap::Round,
                    line_join: LineJoin::Round,
                    ..Default::default()
                };
                pixmap.stroke_path(&path, &paint, &s, Transform::identity(), None);
            }
        }
        LineCapShape::Dot => {
            let mut pb = PathBuilder::new();
            pb.push_circle(tip_x, tip_y, dot_r);
            if let Some(path) = pb.finish() {
                pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
            }
        }
        LineCapShape::Circle => {
            let mut pb = PathBuilder::new();
            pb.push_circle(tip_x, tip_y, dot_r);
            if let Some(path) = pb.finish() {
                if let Some(fill) = fill_color {
                    pixmap.fill_path(
                        &path,
                        &make_paint(fill, opacity),
                        FillRule::Winding,
                        Transform::identity(),
                        None,
                    );
                }
                let s = Stroke {
                    width: sw.max(1.8),
                    line_cap: LineCap::Round,
                    line_join: LineJoin::Round,
                    ..Default::default()
                };
                pixmap.stroke_path(&path, &paint, &s, Transform::identity(), None);
            }
        }
        LineCapShape::Diamond => {
            let mut pb = PathBuilder::new();
            pb.move_to(tip_x + ux * diamond_r, tip_y + uy * diamond_r);
            pb.line_to(tip_x + nx * diamond_r * 0.78, tip_y + ny * diamond_r * 0.78);
            pb.line_to(tip_x - ux * diamond_r, tip_y - uy * diamond_r);
            pb.line_to(tip_x - nx * diamond_r * 0.78, tip_y - ny * diamond_r * 0.78);
            pb.close();
            if let Some(path) = pb.finish() {
                pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
            }
        }
    }
}

fn trim_polyline(pts: &[(f32, f32)], trim_start: f32, trim_end: f32) -> Vec<(f32, f32)> {
    if pts.len() < 2 {
        return pts.to_vec();
    }
    let mut cum = vec![0.0f32; pts.len()];
    for i in 1..pts.len() {
        let dx = pts[i].0 - pts[i - 1].0;
        let dy = pts[i].1 - pts[i - 1].1;
        cum[i] = cum[i - 1] + (dx * dx + dy * dy).sqrt();
    }
    let total = *cum.last().unwrap_or(&0.0);
    if total < 1e-3 {
        return Vec::new();
    }
    let mut ts = trim_start.max(0.0);
    let mut te = total - trim_end.max(0.0);
    if ts >= te {
        let mid = total * 0.5;
        ts = mid;
        te = mid;
        let _ = (ts, te);
        return Vec::new();
    }

    let sample_at = |d: f32| -> (f32, f32) {
        for i in 1..pts.len() {
            if cum[i] >= d {
                let seg = (cum[i] - cum[i - 1]).max(1e-5);
                let t = ((d - cum[i - 1]) / seg).clamp(0.0, 1.0);
                return (
                    pts[i - 1].0 + (pts[i].0 - pts[i - 1].0) * t,
                    pts[i - 1].1 + (pts[i].1 - pts[i - 1].1) * t,
                );
            }
        }
        pts[pts.len() - 1]
    };

    let mut out = vec![sample_at(ts)];
    for i in 1..pts.len() - 1 {
        if cum[i] > ts && cum[i] < te {
            out.push(pts[i]);
        }
    }
    out.push(sample_at(te));
    out
}

fn sample_quad(p0: (f32, f32), c: (f32, f32), p1: (f32, f32), steps: usize) -> Vec<(f32, f32)> {
    (0..=steps)
        .map(|i| {
            let t = i as f32 / steps as f32;
            let mt = 1.0 - t;
            (
                mt * mt * p0.0 + 2.0 * mt * t * c.0 + t * t * p1.0,
                mt * mt * p0.1 + 2.0 * mt * t * c.1 + t * t * p1.1,
            )
        })
        .collect()
}

fn sample_cubic(
    p0: (f32, f32),
    c1: (f32, f32),
    c2: (f32, f32),
    p1: (f32, f32),
    steps: usize,
) -> Vec<(f32, f32)> {
    (0..=steps)
        .map(|i| {
            let t = i as f32 / steps as f32;
            let mt = 1.0 - t;
            (
                mt * mt * mt * p0.0
                    + 3.0 * mt * mt * t * c1.0
                    + 3.0 * mt * t * t * c2.0
                    + t * t * t * p1.0,
                mt * mt * mt * p0.1
                    + 3.0 * mt * mt * t * c1.1
                    + 3.0 * mt * t * t * c2.1
                    + t * t * t * p1.1,
            )
        })
        .collect()
}

fn stroke_capped_polyline(
    pm: &mut Pixmap,
    pts: &[(f32, f32)],
    start_cap: LineCapShape,
    end_cap: LineCapShape,
    start_dir: (f32, f32),
    end_dir: (f32, f32),
    ann: &Annotation,
) {
    if pts.len() < 2 {
        return;
    }
    let sw = ann.stroke_width;
    let has_cap = start_cap != LineCapShape::None || end_cap != LineCapShape::None;
    let trim_s = cap_trim_distance(start_cap, sw);
    let trim_e = cap_trim_distance(end_cap, sw);
    let trimmed = if has_cap {
        trim_polyline(pts, trim_s, trim_e)
    } else {
        pts.to_vec()
    };

    if sw > 0.1 && trimmed.len() >= 2 {
        let mut pb = PathBuilder::new();
        pb.move_to(trimmed[0].0, trimmed[0].1);
        for p in &trimmed[1..] {
            pb.line_to(p.0, p.1);
        }
        if let Some(path) = pb.finish() {
            pm.stroke_path(
                &path,
                &make_paint(ann.stroke_color, ann.opacity),
                &make_stroke_with_cap(sw, ann.dash_style, has_cap),
                Transform::identity(),
                None,
            );
        }
    }

    let p_start = pts[0];
    let p_end = pts[pts.len() - 1];
    draw_line_cap(
        pm,
        p_start.0,
        p_start.1,
        start_dir.0,
        start_dir.1,
        start_cap,
        sw,
        ann.stroke_color,
        ann.fill_color,
        ann.opacity,
        1.0,
    );
    draw_line_cap(
        pm,
        p_end.0,
        p_end.1,
        end_dir.0,
        end_dir.1,
        end_cap,
        sw,
        ann.stroke_color,
        ann.fill_color,
        ann.opacity,
        1.0,
    );
}

fn draw_tapered_arrow(
    pm: &mut Pixmap,
    pts: &[(f32, f32)],
    start_cap: LineCapShape,
    end_cap: LineCapShape,
    start_dir: (f32, f32),
    end_dir: (f32, f32),
    shaft_style: ArrowShaftStyle,
    ann: &Annotation,
) {
    if pts.len() < 2 {
        return;
    }
    let sw = ann.stroke_width.max(1.0);
    let w_thin = (sw * 0.22).max(0.8);
    let w_thick = (sw * 1.15).max(4.5);
    let is_double_arrow = is_arrow_cap(start_cap) && is_arrow_cap(end_cap);
    let (_, base_hw, _, _, _) = cap_metrics(sw);

    let start_is_thick = if is_double_arrow {
        shaft_style == ArrowShaftStyle::TaperWideHead
    } else {
        shaft_style == ArrowShaftStyle::TaperWideTail
    };
    let end_is_thick = if is_double_arrow {
        shaft_style == ArrowShaftStyle::TaperWideHead
    } else {
        shaft_style == ArrowShaftStyle::TaperWideHead
    };
    let start_mul = if start_is_thick && is_arrow_cap(start_cap) {
        (w_thick * 2.1 / base_hw).max(1.0)
    } else {
        1.0
    };
    let end_mul = if end_is_thick && is_arrow_cap(end_cap) {
        (w_thick * 2.1 / base_hw).max(1.0)
    } else {
        1.0
    };

    let trim_s = cap_trim_distance(start_cap, sw) * start_mul;
    let trim_e = cap_trim_distance(end_cap, sw) * end_mul;
    let trimmed = trim_polyline(pts, trim_s, trim_e);

    if trimmed.len() >= 2 {
        let mut left = Vec::with_capacity(trimmed.len());
        let mut right = Vec::with_capacity(trimmed.len());
        let last = trimmed.len() - 1;
        for i in 0..trimmed.len() {
            let (tx, ty) = if i == 0 {
                (trimmed[1].0 - trimmed[0].0, trimmed[1].1 - trimmed[0].1)
            } else if i == last {
                (
                    trimmed[last].0 - trimmed[last - 1].0,
                    trimmed[last].1 - trimmed[last - 1].1,
                )
            } else {
                (
                    trimmed[i + 1].0 - trimmed[i - 1].0,
                    trimmed[i + 1].1 - trimmed[i - 1].1,
                )
            };
            let tlen = (tx * tx + ty * ty).sqrt().max(1e-4);
            let nx = -ty / tlen;
            let ny = tx / tlen;
            let u = i as f32 / last as f32;
            let hw = if is_double_arrow {
                let d = (u - 0.5).abs() * 2.0;
                if shaft_style == ArrowShaftStyle::TaperWideHead {
                    w_thin + (w_thick - w_thin) * d
                } else {
                    w_thick - (w_thick - w_thin) * d
                }
            } else if shaft_style == ArrowShaftStyle::TaperWideHead {
                w_thin + (w_thick - w_thin) * u
            } else {
                w_thick - (w_thick - w_thin) * u
            };
            left.push((trimmed[i].0 + nx * hw, trimmed[i].1 + ny * hw));
            right.push((trimmed[i].0 - nx * hw, trimmed[i].1 - ny * hw));
        }

        let mut pb = PathBuilder::new();
        pb.move_to(left[0].0, left[0].1);
        for p in &left[1..] {
            pb.line_to(p.0, p.1);
        }
        for p in right.iter().rev() {
            pb.line_to(p.0, p.1);
        }
        pb.close();
        if let Some(path) = pb.finish() {
            let fill = ann.fill_color.unwrap_or(ann.stroke_color);
            pm.fill_path(
                &path,
                &make_paint(fill, ann.opacity),
                FillRule::Winding,
                Transform::identity(),
                None,
            );
            if ann.fill_color.is_some() {
                pm.stroke_path(
                    &path,
                    &make_paint(ann.stroke_color, ann.opacity),
                    &make_stroke(1.2, DashStyle::Solid),
                    Transform::identity(),
                    None,
                );
            }
        }
    }

    let p_start = pts[0];
    let p_end = pts[pts.len() - 1];
    draw_line_cap(
        pm,
        p_start.0,
        p_start.1,
        start_dir.0,
        start_dir.1,
        start_cap,
        sw,
        ann.stroke_color,
        ann.fill_color,
        ann.opacity,
        start_mul,
    );
    draw_line_cap(
        pm,
        p_end.0,
        p_end.1,
        end_dir.0,
        end_dir.1,
        end_cap,
        sw,
        ann.stroke_color,
        ann.fill_color,
        ann.opacity,
        end_mul,
    );
}

fn rounded_rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<tiny_skia::Path> {
    let (rx, ry, rw, rh) = normalize_rect(x, y, w, h);
    let cr = r.clamp(0.0, rw.min(rh) * 0.5);
    let mut pb = PathBuilder::new();
    if cr < 0.5 {
        pb.push_rect(tiny_skia::Rect::from_xywh(rx, ry, rw.max(0.5), rh.max(0.5))?);
    } else {
        let k = cr * 0.5522848;
        pb.move_to(rx + cr, ry);
        pb.line_to(rx + rw - cr, ry);
        pb.cubic_to(rx + rw - cr + k, ry, rx + rw, ry + cr - k, rx + rw, ry + cr);
        pb.line_to(rx + rw, ry + rh - cr);
        pb.cubic_to(
            rx + rw,
            ry + rh - cr + k,
            rx + rw - cr + k,
            ry + rh,
            rx + rw - cr,
            ry + rh,
        );
        pb.line_to(rx + cr, ry + rh);
        pb.cubic_to(rx + cr - k, ry + rh, rx, ry + rh - cr + k, rx, ry + rh - cr);
        pb.line_to(rx, ry + cr);
        pb.cubic_to(rx, ry + cr - k, rx + cr - k, ry, rx + cr, ry);
        pb.close();
    }
    pb.finish()
}

fn normalize_rect(x: f32, y: f32, w: f32, h: f32) -> (f32, f32, f32, f32) {
    let nx = if w < 0.0 { x + w } else { x };
    let ny = if h < 0.0 { y + h } else { y };
    (nx, ny, w.abs(), h.abs())
}

#[allow(dead_code)]
fn draw_arrow_head(
    pixmap: &mut Pixmap,
    tip_x: f32,
    tip_y: f32,
    from_x: f32,
    from_y: f32,
    size: f32,
    style: ArrowHeadStyle,
    color: [u8; 4],
    opacity: f32,
    stroke_w: f32,
) {
    let angle = (tip_y - from_y).atan2(tip_x - from_x);
    let spread = 0.45f32;
    let p1x = tip_x - size * (angle - spread).cos();
    let p1y = tip_y - size * (angle - spread).sin();
    let p2x = tip_x - size * (angle + spread).cos();
    let p2y = tip_y - size * (angle + spread).sin();
    let paint = make_paint(color, opacity);

    match style {
        ArrowHeadStyle::Filled | ArrowHeadStyle::Tapered => {
            let mut pb = PathBuilder::new();
            pb.move_to(tip_x, tip_y);
            pb.line_to(p1x, p1y);
            if style == ArrowHeadStyle::Filled {
                let notch_x = tip_x - size * 0.72 * angle.cos();
                let notch_y = tip_y - size * 0.72 * angle.sin();
                pb.line_to(notch_x, notch_y);
            }
            pb.line_to(p2x, p2y);
            pb.close();
            if let Some(path) = pb.finish() {
                pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
            }
        }
        ArrowHeadStyle::Open => {
            let mut pb = PathBuilder::new();
            pb.move_to(p1x, p1y);
            pb.line_to(tip_x, tip_y);
            pb.line_to(p2x, p2y);
            if let Some(path) = pb.finish() {
                pixmap.stroke_path(
                    &path,
                    &paint,
                    &make_stroke(stroke_w, DashStyle::Solid),
                    Transform::identity(),
                    None,
                );
            }
        }
    }
}

fn annotation_local_bounds(ann: &Annotation) -> (f32, f32, f32, f32) {
    match &ann.kind {
        AnnotationKind::Line { x1, y1, x2, y2, .. } => {
            let min_x = x1.min(*x2);
            let min_y = y1.min(*y2);
            let max_x = x1.max(*x2);
            let max_y = y1.max(*y2);
            (min_x, min_y, (max_x - min_x).max(1.0), (max_y - min_y).max(1.0))
        }
        AnnotationKind::Arrow {
            x1, y1, x2, y2, cx, cy, ..
        } => {
            let mut min_x = x1.min(*x2);
            let mut min_y = y1.min(*y2);
            let mut max_x = x1.max(*x2);
            let mut max_y = y1.max(*y2);
            if let (Some(qx), Some(qy)) = (cx, cy) {
                min_x = min_x.min(*qx);
                min_y = min_y.min(*qy);
                max_x = max_x.max(*qx);
                max_y = max_y.max(*qy);
            }
            (min_x, min_y, (max_x - min_x).max(1.0), (max_y - min_y).max(1.0))
        }
        AnnotationKind::Curve {
            x1,
            y1,
            cx1,
            cy1,
            cx2,
            cy2,
            x2,
            y2,
            ..
        } => {
            let min_x = x1.min(*cx1).min(*cx2).min(*x2);
            let min_y = y1.min(*cy1).min(*cy2).min(*y2);
            let max_x = x1.max(*cx1).max(*cx2).max(*x2);
            let max_y = y1.max(*cy1).max(*cy2).max(*y2);
            (min_x, min_y, (max_x - min_x).max(1.0), (max_y - min_y).max(1.0))
        }
        AnnotationKind::Rect { x, y, w, h, .. }
        | AnnotationKind::Ellipse { x, y, w, h }
        | AnnotationKind::Blur { x, y, w, h, .. }
        | AnnotationKind::Pixelate { x, y, w, h, .. }
        | AnnotationKind::Spotlight { x, y, w, h, .. }
        | AnnotationKind::Stamp { x, y, w, h, .. }
        | AnnotationKind::Text { x, y, w, h, .. }
        | AnnotationKind::Callout { x, y, w, h, .. } => normalize_rect(*x, *y, *w, *h),
        AnnotationKind::StepBadge { x, y, radius, .. } => {
            let r = radius.max(10.0);
            (x - r, y - r, r * 2.0, r * 2.0)
        }
        AnnotationKind::Magnifier {
            dst_x,
            dst_y,
            radius,
            ..
        } => {
            let r = radius.max(12.0);
            (dst_x - r, dst_y - r, r * 2.0, r * 2.0)
        }
        AnnotationKind::Freehand { points }
        | AnnotationKind::Highlighter { points }
        | AnnotationKind::Polyline { points, .. }
        | AnnotationKind::Polygon { points } => {
            if points.is_empty() {
                return (0.0, 0.0, 1.0, 1.0);
            }
            let mut min_x = f32::INFINITY;
            let mut min_y = f32::INFINITY;
            let mut max_x = f32::NEG_INFINITY;
            let mut max_y = f32::NEG_INFINITY;
            for p in points {
                min_x = min_x.min(p.x);
                min_y = min_y.min(p.y);
                max_x = max_x.max(p.x);
                max_y = max_y.max(p.y);
            }
            (min_x, min_y, (max_x - min_x).max(1.0), (max_y - min_y).max(1.0))
        }
    }
}

fn annotation_center(ann: &Annotation) -> (f32, f32) {
    let (bx, by, bw, bh) = annotation_local_bounds(ann);
    (bx + bw * 0.5, by + bh * 0.5)
}

fn composite_transformed(
    dst: &mut RgbaImage,
    src: &RgbaImage,
    src_origin: (f32, f32),
    pivot: (f32, f32),
    rot_deg: f32,
    dx: f32,
    dy: f32,
    tint_shadow: bool,
    multiply: bool,
) {
    let rad = rot_deg.to_radians();
    let cos_r = rad.cos();
    let sin_r = rad.sin();
    let sw = src.width() as f32;
    let sh = src.height() as f32;

    let corners = [
        (src_origin.0, src_origin.1),
        (src_origin.0 + sw, src_origin.1),
        (src_origin.0 + sw, src_origin.1 + sh),
        (src_origin.0, src_origin.1 + sh),
    ];
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for (cx, cy) in corners {
        let rx = cx - pivot.0;
        let ry = cy - pivot.1;
        let wx = pivot.0 + dx + rx * cos_r - ry * sin_r;
        let wy = pivot.1 + dy + rx * sin_r + ry * cos_r;
        min_x = min_x.min(wx);
        min_y = min_y.min(wy);
        max_x = max_x.max(wx);
        max_y = max_y.max(wy);
    }

    let x0 = min_x.floor().max(0.0) as u32;
    let y0 = min_y.floor().max(0.0) as u32;
    let x1 = max_x.ceil().min(dst.width() as f32 - 1.0).max(0.0) as u32;
    let y1 = max_y.ceil().min(dst.height() as f32 - 1.0).max(0.0) as u32;
    if x0 > x1 || y0 > y1 {
        return;
    }

    let cos_inv = (-rad).cos();
    let sin_inv = (-rad).sin();

    for py in y0..=y1 {
        for px in x0..=x1 {
            let rx = px as f32 - dx - pivot.0;
            let ry = py as f32 - dy - pivot.1;
            let lx = pivot.0 + rx * cos_inv - ry * sin_inv - src_origin.0;
            let ly = pivot.1 + rx * sin_inv + ry * cos_inv - src_origin.1;
            if lx < 0.0 || ly < 0.0 || lx > sw - 1.0 || ly > sh - 1.0 {
                continue;
            }
            let s = sample_bilinear(src, lx, ly);
            if s[3] == 0 {
                continue;
            }
            if tint_shadow {
                let a = (s[3] as f32 * 0.45).round().clamp(0.0, 255.0) as u8;
                blend_pixel(dst, px as i32, py as i32, [0, 0, 0, a], 1.0);
            } else if multiply {
                let d = dst.get_pixel(px, py).0;
                let sa = s[3] as f32 / 255.0;
                let mr = ((d[0] as f32 * s[0] as f32) / 255.0).round();
                let mg = ((d[1] as f32 * s[1] as f32) / 255.0).round();
                let mb = ((d[2] as f32 * s[2] as f32) / 255.0).round();
                dst.put_pixel(
                    px,
                    py,
                    Rgba([
                        (d[0] as f32 * (1.0 - sa) + mr * sa).round().clamp(0.0, 255.0) as u8,
                        (d[1] as f32 * (1.0 - sa) + mg * sa).round().clamp(0.0, 255.0) as u8,
                        (d[2] as f32 * (1.0 - sa) + mb * sa).round().clamp(0.0, 255.0) as u8,
                        d[3],
                    ]),
                );
            } else {
                blend_pixel(dst, px as i32, py as i32, s, 1.0);
            }
        }
    }
}

fn render_vector_annotation_onto(
    img: &mut RgbaImage,
    ann: &Annotation,
    ox: f32,
    oy: f32,
    is_scratch: bool,
) {
    let tx = |v: f32| v - ox;
    let ty = |v: f32| v - oy;
    let stroke = make_stroke(ann.stroke_width, ann.dash_style);
    let paint = make_paint(ann.stroke_color, ann.opacity);

    if let AnnotationKind::Stamp {
        x,
        y,
        w,
        h,
        stamp_id,
        custom_png_b64,
    } = &ann.kind
    {
        if let Some(b64) = custom_png_b64 {
            if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                if let Ok(loaded) = image::load_from_memory(&bytes) {
                    let resized = image::imageops::resize(
                        &loaded.to_rgba8(),
                        w.abs().max(4.0) as u32,
                        h.abs().max(4.0) as u32,
                        image::imageops::FilterType::Lanczos3,
                    );
                    image::imageops::overlay(img, &resized, tx(*x) as i64, ty(*y) as i64);
                    return;
                }
            }
        }
        let label = match stamp_id.as_str() {
            "check" => "OK",
            "cross" => "X",
            "star" => "*",
            "info" => "i",
            "warn" => "!",
            "bug" => "BUG",
            "approved" => "APPROVED",
            "wip" => "WIP",
            other => other,
        };
        let (nx, ny, nw, nh) = normalize_rect(tx(*x), ty(*y), *w, *h);
        let mut pm = rgba_to_pixmap(img);
        if let Some(path) = rounded_rect_path(nx, ny, nw, nh, 8.0) {
            if let Some(fill) = ann.fill_color {
                pm.fill_path(
                    &path,
                    &make_paint(fill, ann.opacity),
                    FillRule::Winding,
                    Transform::identity(),
                    None,
                );
            }
            if ann.stroke_width > 0.1 {
                pm.stroke_path(
                    &path,
                    &make_paint(ann.stroke_color, ann.opacity),
                    &make_stroke(ann.stroke_width, ann.dash_style),
                    Transform::identity(),
                    None,
                );
            }
        }
        *img = pixmap_to_rgba(&pm);
        let fs = (nh * 0.45).clamp(10.0, 36.0);
        let tw = measure_text_width(label, fs);
        draw_text_styled_on_image(
            img,
            label,
            nx + (nw - tw) * 0.5,
            ny + (nh - fs) * 0.5,
            fs,
            ann.stroke_color,
            ann.opacity,
            true,
            false,
        );
        return;
    }

    let mut pm = rgba_to_pixmap(img);
    match &ann.kind {
        AnnotationKind::Line {
            x1,
            y1,
            x2,
            y2,
            start_cap,
            end_cap,
        } => {
            let lx1 = tx(*x1);
            let ly1 = ty(*y1);
            let lx2 = tx(*x2);
            let ly2 = ty(*y2);
            let pts = [(lx1, ly1), (lx2, ly2)];
            let s_dir = (lx1 - lx2, ly1 - ly2);
            let e_dir = (lx2 - lx1, ly2 - ly1);
            stroke_capped_polyline(&mut pm, &pts, *start_cap, *end_cap, s_dir, e_dir, ann);
        }
        AnnotationKind::Arrow {
            x1,
            y1,
            x2,
            y2,
            cx,
            cy,
            double_headed,
            head_style,
            shaft_style,
            start_cap,
            end_cap,
        } => {
            let lx1 = tx(*x1);
            let ly1 = ty(*y1);
            let lx2 = tx(*x2);
            let ly2 = ty(*y2);
            let (s_cap, e_cap) =
                resolve_arrow_caps(*head_style, *double_headed, *start_cap, *end_cap);
            let (pts, s_dir, e_dir) = match (cx, cy) {
                (Some(qx), Some(qy)) => {
                    let lqx = tx(*qx);
                    let lqy = ty(*qy);
                    let p = sample_quad((lx1, ly1), (lqx, lqy), (lx2, ly2), 32);
                    (p, (lx1 - lqx, ly1 - lqy), (lx2 - lqx, ly2 - lqy))
                }
                _ => (
                    vec![(lx1, ly1), (lx2, ly2)],
                    (lx1 - lx2, ly1 - ly2),
                    (lx2 - lx1, ly2 - ly1),
                ),
            };
            if *shaft_style == ArrowShaftStyle::Uniform {
                stroke_capped_polyline(&mut pm, &pts, s_cap, e_cap, s_dir, e_dir, ann);
            } else {
                let sample_pts = match (cx, cy) {
                    (Some(qx), Some(qy)) => sample_quad((lx1, ly1), (tx(*qx), ty(*qy)), (lx2, ly2), 24),
                    _ => (0..=24)
                        .map(|i| {
                            let t = i as f32 / 24.0;
                            (lx1 + (lx2 - lx1) * t, ly1 + (ly2 - ly1) * t)
                        })
                        .collect(),
                };
                draw_tapered_arrow(&mut pm, &sample_pts, s_cap, e_cap, s_dir, e_dir, *shaft_style, ann);
            }
        }
        AnnotationKind::Curve {
            x1,
            y1,
            cx1,
            cy1,
            cx2,
            cy2,
            x2,
            y2,
            start_cap,
            end_cap,
        } => {
            let p0 = (tx(*x1), ty(*y1));
            let c1 = (tx(*cx1), ty(*cy1));
            let c2 = (tx(*cx2), ty(*cy2));
            let p1 = (tx(*x2), ty(*y2));
            let pts = sample_cubic(p0, c1, c2, p1, 32);
            let s_dir = (p0.0 - c1.0, p0.1 - c1.1);
            let e_dir = (p1.0 - c2.0, p1.1 - c2.1);
            stroke_capped_polyline(&mut pm, &pts, *start_cap, *end_cap, s_dir, e_dir, ann);
        }
        AnnotationKind::Rect {
            x,
            y,
            w,
            h,
            corner_radius,
        } => {
            if let Some(path) = rounded_rect_path(tx(*x), ty(*y), *w, *h, *corner_radius) {
                if let Some(fill) = ann.fill_color {
                    pm.fill_path(
                        &path,
                        &make_paint(fill, ann.opacity),
                        FillRule::Winding,
                        Transform::identity(),
                        None,
                    );
                }
                if ann.stroke_width > 0.1 {
                    pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                }
            }
        }
        AnnotationKind::Ellipse { x, y, w, h } => {
            let (nx, ny, nw, nh) = normalize_rect(tx(*x), ty(*y), *w, *h);
            if let Some(rect) = tiny_skia::Rect::from_xywh(nx, ny, nw.max(1.0), nh.max(1.0)) {
                let mut pb = PathBuilder::new();
                pb.push_oval(rect);
                if let Some(path) = pb.finish() {
                    if let Some(fill) = ann.fill_color {
                        pm.fill_path(
                            &path,
                            &make_paint(fill, ann.opacity),
                            FillRule::Winding,
                            Transform::identity(),
                            None,
                        );
                    }
                    if ann.stroke_width > 0.1 {
                        pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                    }
                }
            }
        }
        AnnotationKind::Freehand { points } => {
            if points.len() >= 2 {
                let mut pb = PathBuilder::new();
                pb.move_to(tx(points[0].x), ty(points[0].y));
                for p in &points[1..] {
                    pb.line_to(tx(p.x), ty(p.y));
                }
                if let Some(path) = pb.finish() {
                    pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                }
            }
        }
        AnnotationKind::Polyline {
            points,
            start_cap,
            end_cap,
        } => {
            if points.len() >= 2 {
                let pts: Vec<(f32, f32)> = points.iter().map(|p| (tx(p.x), ty(p.y))).collect();
                let last = pts.len() - 1;
                let s_dir = (pts[0].0 - pts[1].0, pts[0].1 - pts[1].1);
                let e_dir = (pts[last].0 - pts[last - 1].0, pts[last].1 - pts[last - 1].1);
                stroke_capped_polyline(&mut pm, &pts, *start_cap, *end_cap, s_dir, e_dir, ann);
            }
        }
        AnnotationKind::Polygon { points } => {
            if points.len() >= 3 {
                let mut pb = PathBuilder::new();
                pb.move_to(tx(points[0].x), ty(points[0].y));
                for p in &points[1..] {
                    pb.line_to(tx(p.x), ty(p.y));
                }
                pb.close();
                if let Some(path) = pb.finish() {
                    if let Some(fill) = ann.fill_color {
                        pm.fill_path(
                            &path,
                            &make_paint(fill, ann.opacity),
                            FillRule::Winding,
                            Transform::identity(),
                            None,
                        );
                    }
                    if ann.stroke_width > 0.1 {
                        pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                    }
                }
            }
        }
        AnnotationKind::Highlighter { points } => {
            if points.len() >= 2 {
                let mut pb = PathBuilder::new();
                pb.move_to(tx(points[0].x), ty(points[0].y));
                for p in &points[1..] {
                    pb.line_to(tx(p.x), ty(p.y));
                }
                if let Some(path) = pb.finish() {
                    let mut hp = make_paint(ann.stroke_color, ann.opacity * 0.42);
                    if !is_scratch {
                        hp.blend_mode = BlendMode::Multiply;
                    }
                    let hs = Stroke {
                        width: ann.stroke_width.max(14.0),
                        line_cap: LineCap::Square,
                        line_join: LineJoin::Round,
                        ..Default::default()
                    };
                    pm.stroke_path(&path, &hp, &hs, Transform::identity(), None);
                }
            }
        }
        AnnotationKind::Callout {
            x,
            y,
            w,
            h,
            tail_x,
            tail_y,
            text,
        } => {
            let (nx, ny, nw, nh) = normalize_rect(tx(*x), ty(*y), *w, *h);
            let rw = nw.max(40.0);
            let rh = nh.max(28.0);
            let cx = nx + rw * 0.5;
            let cy = ny + rh * 0.5;
            let ltx = tx(*tail_x);
            let lty = ty(*tail_y);
            let dx = ltx - cx;
            let dy = lty - cy;
            let hw = rw * 0.5;
            let hh = rh * 0.5;
            let tx_e = if dx.abs() > 1e-4 { hw / dx.abs() } else { f32::INFINITY };
            let ty_e = if dy.abs() > 1e-4 { hh / dy.abs() } else { f32::INFINITY };
            let tail_outside = tx_e.min(ty_e) < 0.99;
            let (b1x, b1y, b2x, b2y) = if tail_outside {
                let t = tx_e.min(ty_e);
                let ex = cx + dx * t;
                let ey = cy + dy * t;
                if tx_e < ty_e {
                    let y1 = (ey - 10.0).clamp(ny + 8.0, ny + rh - 8.0);
                    let y2 = (ey + 10.0).clamp(ny + 8.0, ny + rh - 8.0);
                    (ex, y1, ex, y2)
                } else {
                    let x1 = (ex - 10.0).clamp(nx + 8.0, nx + rw - 8.0);
                    let x2 = (ex + 10.0).clamp(nx + 8.0, nx + rw - 8.0);
                    (x1, ey, x2, ey)
                }
            } else {
                (cx, cy, cx, cy)
            };

            if tail_outside {
                if let Some(fill) = ann.fill_color {
                    let mut tail_fill = PathBuilder::new();
                    tail_fill.move_to(b1x, b1y);
                    tail_fill.line_to(ltx, lty);
                    tail_fill.line_to(b2x, b2y);
                    tail_fill.close();
                    if let Some(tp) = tail_fill.finish() {
                        pm.fill_path(
                            &tp,
                            &make_paint(fill, ann.opacity),
                            FillRule::Winding,
                            Transform::identity(),
                            None,
                        );
                    }
                }
                if ann.stroke_width > 0.1 {
                    let mut tail_stroke = PathBuilder::new();
                    tail_stroke.move_to(b1x, b1y);
                    tail_stroke.line_to(ltx, lty);
                    tail_stroke.line_to(b2x, b2y);
                    if let Some(tp) = tail_stroke.finish() {
                        pm.stroke_path(&tp, &paint, &stroke, Transform::identity(), None);
                    }
                }
            }
            if let Some(rect_p) = rounded_rect_path(nx, ny, rw, rh, 10.0) {
                if let Some(fill) = ann.fill_color {
                    pm.fill_path(
                        &rect_p,
                        &make_paint(fill, ann.opacity),
                        FillRule::Winding,
                        Transform::identity(),
                        None,
                    );
                }
                if ann.stroke_width > 0.1 {
                    pm.stroke_path(&rect_p, &paint, &stroke, Transform::identity(), None);
                }
            }
            *img = pixmap_to_rgba(&pm);
            let lines: Vec<&str> = text.split('\n').collect();
            let line_h = ann.font_size * 1.25;
            let total_h = lines.len() as f32 * line_h;
            let start_y = ny + (rh - total_h) * 0.5;
            draw_text_rich_on_image(
                img,
                text,
                nx + 10.0,
                start_y,
                (rw - 20.0).max(20.0),
                &TextRenderStyle {
                    font_family: ann.font_family.as_deref(),
                    font_size: ann.font_size,
                    color: ann.stroke_color,
                    opacity: ann.opacity,
                    bold: ann.font_bold,
                    italic: ann.font_italic,
                    underline: ann.font_underline,
                    strikethrough: ann.font_strikethrough,
                    align: ann.text_align,
                    outline_color: ann.text_outline_color,
                    outline_width: ann.text_outline_width,
                },
            );
            return;
        }
        AnnotationKind::Text {
            x,
            y,
            w,
            h,
            text,
            bg_box,
        } => {
            let lx = tx(*x);
            let ly = ty(*y);
            if *bg_box {
                let fill = ann.fill_color.unwrap_or([15, 23, 42, 210]);
                if let Some(p) = rounded_rect_path(
                    lx - 4.0,
                    ly - 4.0,
                    w.max(20.0) + 8.0,
                    h.max(20.0) + 8.0,
                    6.0,
                ) {
                    pm.fill_path(
                        &p,
                        &make_paint(fill, ann.opacity),
                        FillRule::Winding,
                        Transform::identity(),
                        None,
                    );
                    if ann.dash_style != DashStyle::Solid {
                        pm.stroke_path(
                            &p,
                            &paint,
                            &make_stroke(ann.stroke_width.max(1.5), ann.dash_style),
                            Transform::identity(),
                            None,
                        );
                    }
                }
            }
            *img = pixmap_to_rgba(&pm);
            draw_text_rich_on_image(
                img,
                text,
                lx,
                ly,
                w.max(20.0),
                &TextRenderStyle {
                    font_family: ann.font_family.as_deref(),
                    font_size: ann.font_size,
                    color: ann.stroke_color,
                    opacity: ann.opacity,
                    bold: ann.font_bold,
                    italic: ann.font_italic,
                    underline: ann.font_underline,
                    strikethrough: ann.font_strikethrough,
                    align: ann.text_align,
                    outline_color: ann.text_outline_color,
                    outline_width: ann.text_outline_width,
                },
            );
            return;
        }
        AnnotationKind::StepBadge {
            x,
            y,
            radius,
            label,
            shape,
        } => {
            let lx = tx(*x);
            let ly = ty(*y);
            let r = radius.max(10.0);
            let fill = ann.fill_color.unwrap_or(ann.stroke_color);
            match shape {
                BadgeShape::Circle => {
                    let mut pb = PathBuilder::new();
                    pb.push_circle(lx, ly, r);
                    if let Some(p) = pb.finish() {
                        pm.fill_path(
                            &p,
                            &make_paint(fill, ann.opacity),
                            FillRule::Winding,
                            Transform::identity(),
                            None,
                        );
                        pm.stroke_path(
                            &p,
                            &make_paint([255, 255, 255, 240], ann.opacity),
                            &make_stroke(2.0, DashStyle::Solid),
                            Transform::identity(),
                            None,
                        );
                    }
                }
                BadgeShape::Square => {
                    if let Some(p) = rounded_rect_path(lx - r, ly - r, r * 2.0, r * 2.0, 6.0) {
                        pm.fill_path(
                            &p,
                            &make_paint(fill, ann.opacity),
                            FillRule::Winding,
                            Transform::identity(),
                            None,
                        );
                        pm.stroke_path(
                            &p,
                            &make_paint([255, 255, 255, 240], ann.opacity),
                            &make_stroke(2.0, DashStyle::Solid),
                            Transform::identity(),
                            None,
                        );
                    }
                }
            }
            *img = pixmap_to_rgba(&pm);
            let fs = (r * 1.05).max(10.0);
            let tw = measure_text_width(label, fs);
            draw_text_styled_on_image(
                img,
                label,
                lx - tw * 0.5,
                ly - fs * 0.55,
                fs,
                [255, 255, 255, 255],
                ann.opacity,
                true,
                false,
            );
            return;
        }
        _ => {}
    }
    *img = pixmap_to_rgba(&pm);
}

fn apply_rotated_region_effect(
    img: &mut RgbaImage,
    filtered: &RgbaImage,
    nx: f32,
    ny: f32,
    nw: f32,
    nh: f32,
    rot_deg: f32,
) {
    let cx = nx + nw * 0.5;
    let cy = ny + nh * 0.5;
    let hw = nw * 0.5;
    let hh = nh * 0.5;
    let rad = rot_deg.to_radians();
    let cos_r = rad.cos();
    let sin_r = rad.sin();
    let ext_x = (hw * cos_r.abs() + hh * sin_r.abs()).ceil();
    let ext_y = (hw * sin_r.abs() + hh * cos_r.abs()).ceil();
    let x0 = (cx - ext_x).floor().max(0.0) as u32;
    let y0 = (cy - ext_y).floor().max(0.0) as u32;
    let x1 = (cx + ext_x).ceil().min(img.width() as f32 - 1.0).max(0.0) as u32;
    let y1 = (cy + ext_y).ceil().min(img.height() as f32 - 1.0).max(0.0) as u32;
    let cos_inv = (-rad).cos();
    let sin_inv = (-rad).sin();
    for py in y0..=y1 {
        for px in x0..=x1 {
            let rx = px as f32 - cx;
            let ry = py as f32 - cy;
            let lx = rx * cos_inv - ry * sin_inv;
            let ly = rx * sin_inv + ry * cos_inv;
            if lx >= -hw && lx <= hw && ly >= -hh && ly <= hh {
                img.put_pixel(px, py, *filtered.get_pixel(px, py));
            }
        }
    }
}

pub fn flatten_annotations(base: &RgbaImage, annotations: &[Annotation]) -> RgbaImage {
    let mut sorted = annotations.to_vec();
    sorted.sort_by_key(|a| a.z_index);

    let mut img = base.clone();

    for ann in &sorted {
        let rot = ann.rotation;
        let has_rot = rot.abs() >= 0.01;

        match &ann.kind {
            AnnotationKind::Blur { x, y, w, h, radius } => {
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                if has_rot {
                    let mut copy = img.clone();
                    let cx = nx + nw * 0.5;
                    let cy = ny + nh * 0.5;
                    let rad = rot.to_radians();
                    let ex = (nw * 0.5 * rad.cos().abs() + nh * 0.5 * rad.sin().abs()).ceil();
                    let ey = (nw * 0.5 * rad.sin().abs() + nh * 0.5 * rad.cos().abs()).ceil();
                    box_blur_region(
                        &mut copy,
                        (cx - ex).max(0.0) as u32,
                        (cy - ey).max(0.0) as u32,
                        (ex * 2.0).max(1.0) as u32,
                        (ey * 2.0).max(1.0) as u32,
                        (*radius).max(2),
                    );
                    apply_rotated_region_effect(&mut img, &copy, nx, ny, nw, nh, rot);
                } else {
                    box_blur_region(
                        &mut img,
                        nx.max(0.0) as u32,
                        ny.max(0.0) as u32,
                        nw.max(1.0) as u32,
                        nh.max(1.0) as u32,
                        (*radius).max(2),
                    );
                }
            }
            AnnotationKind::Pixelate {
                x,
                y,
                w,
                h,
                block_size,
            } => {
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                if has_rot {
                    let mut copy = img.clone();
                    let cx = nx + nw * 0.5;
                    let cy = ny + nh * 0.5;
                    let rad = rot.to_radians();
                    let ex = (nw * 0.5 * rad.cos().abs() + nh * 0.5 * rad.sin().abs()).ceil();
                    let ey = (nw * 0.5 * rad.sin().abs() + nh * 0.5 * rad.cos().abs()).ceil();
                    pixelate_region(
                        &mut copy,
                        (cx - ex).max(0.0) as u32,
                        (cy - ey).max(0.0) as u32,
                        (ex * 2.0).max(1.0) as u32,
                        (ey * 2.0).max(1.0) as u32,
                        (*block_size).max(4),
                    );
                    apply_rotated_region_effect(&mut img, &copy, nx, ny, nw, nh, rot);
                } else {
                    pixelate_region(
                        &mut img,
                        nx.max(0.0) as u32,
                        ny.max(0.0) as u32,
                        nw.max(1.0) as u32,
                        nh.max(1.0) as u32,
                        (*block_size).max(4),
                    );
                }
            }
            AnnotationKind::Spotlight {
                x,
                y,
                w,
                h,
                shape,
                dim_opacity,
            } => {
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                let dim = (dim_opacity.clamp(0.05, 0.95)) * ann.opacity.clamp(0.0, 1.0);
                let cx = nx + nw * 0.5;
                let cy = ny + nh * 0.5;
                let rx = (nw * 0.5).max(1.0);
                let ry = (nh * 0.5).max(1.0);
                let rad_inv = (-rot).to_radians();
                let cos_inv = rad_inv.cos();
                let sin_inv = rad_inv.sin();
                for py in 0..img.height() {
                    for px in 0..img.width() {
                        let dx = px as f32 - cx;
                        let dy = py as f32 - cy;
                        let (lx, ly) = if has_rot {
                            (dx * cos_inv - dy * sin_inv, dx * sin_inv + dy * cos_inv)
                        } else {
                            (dx, dy)
                        };
                        let inside = match shape {
                            SpotlightShape::Rect => lx >= -rx && lx <= rx && ly >= -ry && ly <= ry,
                            SpotlightShape::Ellipse => {
                                let ex = lx / rx;
                                let ey = ly / ry;
                                ex * ex + ey * ey <= 1.0
                            }
                        };
                        if !inside {
                            let p = img.get_pixel(px, py).0;
                            img.put_pixel(
                                px,
                                py,
                                Rgba([
                                    (p[0] as f32 * (1.0 - dim)) as u8,
                                    (p[1] as f32 * (1.0 - dim)) as u8,
                                    (p[2] as f32 * (1.0 - dim)) as u8,
                                    p[3],
                                ]),
                            );
                        }
                    }
                }
            }
            AnnotationKind::Magnifier {
                src_x,
                src_y,
                dst_x,
                dst_y,
                radius,
                zoom,
                show_connector,
            } => {
                let r = radius.max(12.0);
                let z = zoom.clamp(1.2, 10.0);
                let snapshot = img.clone();

                if *show_connector {
                    let mut pm = rgba_to_pixmap(&img);
                    let mut pb = PathBuilder::new();
                    pb.move_to(*src_x, *src_y);
                    pb.line_to(*dst_x, *dst_y);
                    if let Some(p) = pb.finish() {
                        pm.stroke_path(
                            &p,
                            &make_paint(ann.stroke_color, ann.opacity * 0.85),
                            &make_stroke(ann.stroke_width.max(2.0), ann.dash_style),
                            Transform::identity(),
                            None,
                        );
                    }
                    img = pixmap_to_rgba(&pm);
                }

                let min_x = (dst_x - r - 2.0).floor().max(0.0) as u32;
                let max_x = (dst_x + r + 2.0).ceil().min(img.width() as f32 - 1.0) as u32;
                let min_y = (dst_y - r - 2.0).floor().max(0.0) as u32;
                let max_y = (dst_y + r + 2.0).ceil().min(img.height() as f32 - 1.0) as u32;
                for py in min_y..=max_y {
                    for px in min_x..=max_x {
                        let dx = px as f32 - dst_x;
                        let dy = py as f32 - dst_y;
                        if dx * dx + dy * dy <= r * r {
                            let sx = (src_x + dx / z).clamp(0.0, (snapshot.width() - 1) as f32);
                            let sy = (src_y + dy / z).clamp(0.0, (snapshot.height() - 1) as f32);
                            img.put_pixel(px, py, Rgba(sample_bilinear(&snapshot, sx, sy)));
                        }
                    }
                }
                let mut pm = rgba_to_pixmap(&img);
                let mut pb = PathBuilder::new();
                pb.push_circle(*dst_x, *dst_y, r);
                if let Some(path) = pb.finish() {
                    pm.stroke_path(
                        &path,
                        &make_paint(ann.stroke_color, ann.opacity),
                        &make_stroke(ann.stroke_width.max(3.0), ann.dash_style),
                        Transform::identity(),
                        None,
                    );
                }
                img = pixmap_to_rgba(&pm);
            }
            _ => {
                if has_rot || ann.shadow {
                    let (mut bx, mut by, bw, bh) = annotation_local_bounds(ann);
                    let mut b_max_x = bx + bw;
                    let mut b_max_y = by + bh;
                    let pivot = annotation_center(ann);
                    if let AnnotationKind::Callout { tail_x, tail_y, .. } = &ann.kind {
                        bx = bx.min(*tail_x);
                        by = by.min(*tail_y);
                        b_max_x = b_max_x.max(*tail_x);
                        b_max_y = b_max_y.max(*tail_y);
                    }
                    let pad = (ann.stroke_width * 2.5 + ann.font_size * 0.6 + 36.0).ceil();
                    let ox = bx - pad;
                    let oy = by - pad;
                    let sw = ((b_max_x - bx) + pad * 2.0).ceil().clamp(1.0, 4096.0) as u32;
                    let sh = ((b_max_y - by) + pad * 2.0).ceil().clamp(1.0, 4096.0) as u32;
                    let mut layer = RgbaImage::new(sw, sh);
                    render_vector_annotation_onto(&mut layer, ann, ox, oy, true);
                    let is_mul = matches!(ann.kind, AnnotationKind::Highlighter { .. });
                    if ann.shadow {
                        let mut sh_buf = RgbaImage::new(sw, sh);
                        for (px, dst_px) in layer.pixels().zip(sh_buf.pixels_mut()) {
                            *dst_px = Rgba([0, 0, 0, px[3]]);
                        }
                        box_blur_region(&mut sh_buf, 0, 0, sw, sh, 4);
                        composite_transformed(&mut img, &sh_buf, (ox, oy), pivot, rot, 3.0, 4.0, true, false);
                    }
                    composite_transformed(&mut img, &layer, (ox, oy), pivot, rot, 0.0, 0.0, false, is_mul);
                } else {
                    render_vector_annotation_onto(&mut img, ann, 0.0, 0.0, false);
                }
            }
        }
    }
    img
}

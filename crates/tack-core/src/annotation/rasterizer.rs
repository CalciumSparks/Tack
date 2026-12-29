use crate::annotation::model::{
    Annotation, AnnotationKind, ArrowHeadStyle, BadgeShape, DashStyle, SpotlightShape,
};
use crate::imaging::adjustments::{box_blur_region, pixelate_region};
use crate::imaging::transforms::sample_bilinear;
use ab_glyph::{Font, FontArc, PxScale, ScaleFont};
use base64::Engine;
use image::{Rgba, RgbaImage};
use std::sync::OnceLock;
use tiny_skia::{
    BlendMode, Color, FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, Stroke, StrokeDash,
    Transform,
};

static SYSTEM_FONT: OnceLock<Option<FontArc>> = OnceLock::new();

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
                if let Ok(bytes) = std::fs::read(path) {
                    if let Ok(font) = FontArc::try_from_vec(bytes) {
                        return Some(font);
                    }
                }
            }
            None
        })
        .as_ref()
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
    if let Some(font) = load_system_font() {
        let scale = PxScale::from(font_size.max(6.0));
        let scaled = font.as_scaled(scale);
        let mut width = 0.0f32;
        for ch in text.chars() {
            width += scaled.h_advance(scaled.glyph_id(ch));
        }
        width
    } else {
        let px = (font_size / 7.0).max(1.0);
        text.chars().count() as f32 * 6.0 * px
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
    let lines: Vec<&str> = text.split('\n').collect();
    let line_h = font_size * 1.25;

    if let Some(font) = load_system_font() {
        let scale = PxScale::from(font_size.max(6.0));
        let scaled = font.as_scaled(scale);
        let ascent = scaled.ascent();

        for (li, line) in lines.iter().enumerate() {
            let mut cursor_x = x;
            let baseline_y = y + ascent + li as f32 * line_h;
            for ch in line.chars() {
                let glyph_id = scaled.glyph_id(ch);
                let glyph = glyph_id.with_scale_and_position(scale, ab_glyph::point(cursor_x, baseline_y));
                if let Some(outlined) = font.outline_glyph(glyph) {
                    let bounds = outlined.px_bounds();
                    outlined.draw(|gx, gy, coverage| {
                        let px = bounds.min.x as i32 + gx as i32;
                        let py = bounds.min.y as i32 + gy as i32;
                        blend_pixel(img, px, py, color, coverage * opacity);
                    });
                }
                cursor_x += scaled.h_advance(glyph_id);
            }
        }
    } else {
        // Bitmap fallback
        let scale = (font_size / 7.0).round().max(1.0) as i32;
        for (li, line) in lines.iter().enumerate() {
            let mut cx = x.round() as i32;
            let cy = (y + li as f32 * line_h).round() as i32;
            for ch in line.chars() {
                let rows = fallback_glyph_5x7(ch);
                for (ry, bits) in rows.iter().enumerate() {
                    for rx in 0..5 {
                        if (bits >> (4 - rx)) & 1 == 1 {
                            for sy in 0..scale {
                                for sx in 0..scale {
                                    blend_pixel(
                                        img,
                                        cx + rx * scale + sx,
                                        cy + ry as i32 * scale + sy,
                                        color,
                                        opacity,
                                    );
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

fn make_stroke(width: f32, dash: DashStyle) -> Stroke {
    let mut s = Stroke {
        width: width.max(0.5),
        line_cap: LineCap::Round,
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

pub fn flatten_annotations(base: &RgbaImage, annotations: &[Annotation]) -> RgbaImage {
    let mut sorted = annotations.to_vec();
    sorted.sort_by_key(|a| a.z_index);

    let mut img = base.clone();

    for ann in &sorted {
        match &ann.kind {
            AnnotationKind::Blur { x, y, w, h, radius } => {
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                box_blur_region(
                    &mut img,
                    nx.max(0.0) as u32,
                    ny.max(0.0) as u32,
                    nw.max(1.0) as u32,
                    nh.max(1.0) as u32,
                    (*radius).max(2),
                );
            }
            AnnotationKind::Pixelate {
                x,
                y,
                w,
                h,
                block_size,
            } => {
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                pixelate_region(
                    &mut img,
                    nx.max(0.0) as u32,
                    ny.max(0.0) as u32,
                    nw.max(1.0) as u32,
                    nh.max(1.0) as u32,
                    (*block_size).max(4),
                );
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
                for py in 0..img.height() {
                    for px in 0..img.width() {
                        let inside = match shape {
                            SpotlightShape::Rect => {
                                (px as f32) >= nx
                                    && (px as f32) <= nx + nw
                                    && (py as f32) >= ny
                                    && (py as f32) <= ny + nh
                            }
                            SpotlightShape::Ellipse => {
                                let dx = (px as f32 - cx) / rx;
                                let dy = (py as f32 - cy) / ry;
                                dx * dx + dy * dy <= 1.0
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
                            &make_stroke(ann.stroke_width.max(2.0), DashStyle::Solid),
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
                        &make_stroke(ann.stroke_width.max(3.0), DashStyle::Solid),
                        Transform::identity(),
                        None,
                    );
                }
                img = pixmap_to_rgba(&pm);
            }
            AnnotationKind::Stamp {
                x,
                y,
                w,
                h,
                stamp_id,
                custom_png_b64,
            } => {
                if let Some(b64) = custom_png_b64 {
                    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                        if let Ok(loaded) = image::load_from_memory(&bytes) {
                            let resized = image::imageops::resize(
                                &loaded.to_rgba8(),
                                w.abs().max(4.0) as u32,
                                h.abs().max(4.0) as u32,
                                image::imageops::FilterType::Lanczos3,
                            );
                            image::imageops::overlay(&mut img, &resized, *x as i64, *y as i64);
                            continue;
                        }
                    }
                }
                // Built-in vector stamp badges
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
                let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                let mut pm = rgba_to_pixmap(&img);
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
                    pm.stroke_path(
                        &path,
                        &make_paint(ann.stroke_color, ann.opacity),
                        &make_stroke(ann.stroke_width.max(2.0), DashStyle::Solid),
                        Transform::identity(),
                        None,
                    );
                }
                img = pixmap_to_rgba(&pm);
                let fs = (nh * 0.45).clamp(10.0, 36.0);
                let tw = measure_text_width(label, fs);
                draw_text_on_image(
                    &mut img,
                    label,
                    nx + (nw - tw) * 0.5,
                    ny + (nh - fs) * 0.5,
                    fs,
                    ann.stroke_color,
                    ann.opacity,
                );
            }
            _ => {
                // Vector annotations rendered via tiny-skia
                let mut pm = rgba_to_pixmap(&img);
                let stroke = make_stroke(ann.stroke_width, ann.dash_style);
                let paint = make_paint(ann.stroke_color, ann.opacity);

                match &ann.kind {
                    AnnotationKind::Line { x1, y1, x2, y2 } => {
                        let mut pb = PathBuilder::new();
                        pb.move_to(*x1, *y1);
                        pb.line_to(*x2, *y2);
                        if let Some(path) = pb.finish() {
                            pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                        }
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
                    } => {
                        let mut pb = PathBuilder::new();
                        pb.move_to(*x1, *y1);
                        let (tx_from, ty_from) = match (cx, cy) {
                            (Some(qx), Some(qy)) => {
                                pb.quad_to(*qx, *qy, *x2, *y2);
                                (*qx, *qy)
                            }
                            _ => {
                                pb.line_to(*x2, *y2);
                                (*x1, *y1)
                            }
                        };
                        if let Some(path) = pb.finish() {
                            pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                        }
                        let head_len = (ann.stroke_width * 4.2).max(12.0);
                        draw_arrow_head(
                            &mut pm,
                            *x2,
                            *y2,
                            tx_from,
                            ty_from,
                            head_len,
                            *head_style,
                            ann.stroke_color,
                            ann.opacity,
                            ann.stroke_width,
                        );
                        if *double_headed {
                            let sx_from = cx.unwrap_or(*x2);
                            let sy_from = cy.unwrap_or(*y2);
                            draw_arrow_head(
                                &mut pm,
                                *x1,
                                *y1,
                                sx_from,
                                sy_from,
                                head_len,
                                *head_style,
                                ann.stroke_color,
                                ann.opacity,
                                ann.stroke_width,
                            );
                        }
                    }
                    AnnotationKind::Rect {
                        x,
                        y,
                        w,
                        h,
                        corner_radius,
                    } => {
                        if let Some(path) = rounded_rect_path(*x, *y, *w, *h, *corner_radius) {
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
                        let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                        if let Some(rect) =
                            tiny_skia::Rect::from_xywh(nx, ny, nw.max(1.0), nh.max(1.0))
                        {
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
                                    pm.stroke_path(
                                        &path,
                                        &paint,
                                        &stroke,
                                        Transform::identity(),
                                        None,
                                    );
                                }
                            }
                        }
                    }
                    AnnotationKind::Freehand { points } => {
                        if points.len() >= 2 {
                            let mut pb = PathBuilder::new();
                            pb.move_to(points[0].x, points[0].y);
                            for p in &points[1..] {
                                pb.line_to(p.x, p.y);
                            }
                            if let Some(path) = pb.finish() {
                                pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
                            }
                        }
                    }
                    AnnotationKind::Highlighter { points } => {
                        if points.len() >= 2 {
                            let mut pb = PathBuilder::new();
                            pb.move_to(points[0].x, points[0].y);
                            for p in &points[1..] {
                                pb.line_to(p.x, p.y);
                            }
                            if let Some(path) = pb.finish() {
                                let mut hp = make_paint(ann.stroke_color, ann.opacity * 0.42);
                                hp.blend_mode = BlendMode::Multiply;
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
                        let (nx, ny, nw, nh) = normalize_rect(*x, *y, *w, *h);
                        let fill = ann.fill_color.unwrap_or([255, 250, 220, 245]);
                        let cx = nx + nw * 0.5;
                        let cy = ny + nh * 0.5;
                        let mut tail = PathBuilder::new();
                        tail.move_to(cx - 10.0, cy);
                        tail.line_to(*tail_x, *tail_y);
                        tail.line_to(cx + 10.0, cy);
                        tail.close();
                        if let Some(tp) = tail.finish() {
                            pm.fill_path(
                                &tp,
                                &make_paint(fill, ann.opacity),
                                FillRule::Winding,
                                Transform::identity(),
                                None,
                            );
                            pm.stroke_path(&tp, &paint, &stroke, Transform::identity(), None);
                        }
                        if let Some(rect_p) = rounded_rect_path(nx, ny, nw, nh, 10.0) {
                            pm.fill_path(
                                &rect_p,
                                &make_paint(fill, ann.opacity),
                                FillRule::Winding,
                                Transform::identity(),
                                None,
                            );
                            pm.stroke_path(&rect_p, &paint, &stroke, Transform::identity(), None);
                        }
                        img = pixmap_to_rgba(&pm);
                        draw_text_on_image(
                            &mut img,
                            text,
                            nx + 10.0,
                            ny + 8.0,
                            ann.font_size,
                            ann.stroke_color,
                            ann.opacity,
                        );
                        continue;
                    }
                    AnnotationKind::Text {
                        x,
                        y,
                        w,
                        h,
                        text,
                        bg_box,
                    } => {
                        if *bg_box {
                            let fill = ann.fill_color.unwrap_or([15, 23, 42, 210]);
                            if let Some(p) = rounded_rect_path(*x - 4.0, *y - 4.0, w.max(20.0) + 8.0, h.max(20.0) + 8.0, 6.0) {
                                pm.fill_path(
                                    &p,
                                    &make_paint(fill, ann.opacity),
                                    FillRule::Winding,
                                    Transform::identity(),
                                    None,
                                );
                            }
                        }
                        img = pixmap_to_rgba(&pm);
                        draw_text_on_image(
                            &mut img,
                            text,
                            *x,
                            *y,
                            ann.font_size,
                            ann.stroke_color,
                            ann.opacity,
                        );
                        continue;
                    }
                    AnnotationKind::StepBadge {
                        x,
                        y,
                        radius,
                        label,
                        shape,
                    } => {
                        let r = radius.max(10.0);
                        let fill = ann.fill_color.unwrap_or(ann.stroke_color);
                        let mut pb = PathBuilder::new();
                        match shape {
                            BadgeShape::Circle => {
                                pb.push_circle(*x, *y, r);
                            }
                            BadgeShape::Square => {
                                if let Some(p) =
                                    rounded_rect_path(x - r, y - r, r * 2.0, r * 2.0, 6.0)
                                {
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
                        if *shape == BadgeShape::Circle {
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
                        img = pixmap_to_rgba(&pm);
                        let fs = (r * 1.05).max(10.0);
                        let tw = measure_text_width(label, fs);
                        draw_text_on_image(
                            &mut img,
                            label,
                            x - tw * 0.5,
                            y - fs * 0.55,
                            fs,
                            [255, 255, 255, 255],
                            ann.opacity,
                        );
                        continue;
                    }
                    _ => {}
                }
                img = pixmap_to_rgba(&pm);
            }
        }
    }
    img
}

use crate::error::{TackError, TackResult};
use crate::types::PointF;
use image::{Rgba, RgbaImage};

fn point_in_polygon(px: f32, py: f32, poly: &[PointF]) -> bool {
    let mut inside = false;
    let mut j = poly.len() - 1;
    for i in 0..poly.len() {
        let xi = poly[i].x;
        let yi = poly[i].y;
        let xj = poly[j].x;
        let yj = poly[j].y;
        let intersect = ((yi > py) != (yj > py))
            && (px < (xj - xi) * (py - yi) / ((yj - yi) + 1e-10) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Applies an anti-aliased (2×2 supersampled) polygon mask and crops tightly
/// to the polygon bounding box with a transparent background.
pub fn apply_polygon_mask(img: &RgbaImage, points: &[PointF]) -> TackResult<RgbaImage> {
    if points.len() < 3 {
        return Err(TackError::InvalidRect(
            "Freehand mask requires at least 3 points".to_string(),
        ));
    }
    let w = img.width() as f32;
    let h = img.height() as f32;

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

    let x0 = min_x.floor().clamp(0.0, (w - 1.0).max(0.0)) as u32;
    let y0 = min_y.floor().clamp(0.0, (h - 1.0).max(0.0)) as u32;
    let x1 = max_x.ceil().clamp(x0 as f32 + 1.0, w) as u32;
    let y1 = max_y.ceil().clamp(y0 as f32 + 1.0, h) as u32;

    let ow = (x1 - x0).max(1);
    let oh = (y1 - y0).max(1);
    let mut out = RgbaImage::from_pixel(ow, oh, Rgba([0, 0, 0, 0]));

    let offsets = [(0.25f32, 0.25f32), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)];
    for oy in 0..oh {
        let sy = (y0 + oy) as f32;
        for ox in 0..ow {
            let sx = (x0 + ox) as f32;
            let mut hits = 0u32;
            for (dx, dy) in offsets {
                if point_in_polygon(sx + dx, sy + dy, points) {
                    hits += 1;
                }
            }
            if hits > 0 {
                let mut px = img.get_pixel(x0 + ox, y0 + oy).0;
                px[3] = ((px[3] as f32) * (hits as f32 / 4.0)).round() as u8;
                out.put_pixel(ox, oy, Rgba(px));
            }
        }
    }
    Ok(out)
}

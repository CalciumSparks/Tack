use crate::error::{TackError, TackResult};
use crate::types::Orientation;
use image::{Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SeamStyle {
    Seamless,
    Zigzag,
    Wavy,
    Shadow,
    Gap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CutOutParams {
    pub orientation: Orientation,
    pub start: u32,
    pub end: u32,
    pub seam_style: SeamStyle,
    pub seam_size: u32,
    pub seam_color: [u8; 4],
}

/// FastStone-style Cut-Out Strip: removes rows/cols `[start..end]` and stitches
/// the two remaining halves with an optional seam divider.
pub fn apply_cutout(img: &RgbaImage, params: &CutOutParams) -> TackResult<RgbaImage> {
    let w = img.width();
    let h = img.height();
    let (s, e) = (params.start.min(params.end), params.start.max(params.end));
    let gap = match params.seam_style {
        SeamStyle::Gap => params.seam_size.max(2),
        SeamStyle::Zigzag | SeamStyle::Wavy | SeamStyle::Shadow => params.seam_size.clamp(2, 24),
        SeamStyle::Seamless => 0,
    };

    match params.orientation {
        Orientation::Horizontal => {
            if e >= h || e <= s || (h - (e - s)) < 2 {
                return Err(TackError::InvalidRect(
                    "Invalid horizontal cut-out strip range".to_string(),
                ));
            }
            let top_h = s;
            let bot_h = h - e;
            let out_h = top_h + bot_h + if params.seam_style == SeamStyle::Gap { gap } else { 0 };
            let mut out = RgbaImage::from_pixel(w, out_h, Rgba(params.seam_color));

            for y in 0..top_h {
                for x in 0..w {
                    out.put_pixel(x, y, *img.get_pixel(x, y));
                }
            }
            let dst_bot_y = top_h + if params.seam_style == SeamStyle::Gap { gap } else { 0 };
            for y in 0..bot_h {
                for x in 0..w {
                    out.put_pixel(x, dst_bot_y + y, *img.get_pixel(x, e + y));
                }
            }

            let seam_y = top_h as f32;
            match params.seam_style {
                SeamStyle::Seamless | SeamStyle::Gap => {}
                SeamStyle::Zigzag => {
                    let period = (gap * 2).max(8) as f32;
                    let amp = (gap as f32 * 0.45).max(2.0);
                    for x in 0..w {
                        let t = (x as f32 % period) / period;
                        let off = if t < 0.5 { t * 2.0 } else { 2.0 - t * 2.0 } * amp - amp * 0.5;
                        let cy = (seam_y + off).round().clamp(0.0, (out_h - 1) as f32) as i32;
                        for dy in -1..=1 {
                            let py = (cy + dy).clamp(0, out_h as i32 - 1) as u32;
                            out.put_pixel(x, py, Rgba(params.seam_color));
                        }
                    }
                }
                SeamStyle::Wavy => {
                    let freq = 2.0 * std::f32::consts::PI / ((gap * 3).max(16) as f32);
                    let amp = (gap as f32 * 0.4).max(2.0);
                    for x in 0..w {
                        let cy = (seam_y + (x as f32 * freq).sin() * amp)
                            .round()
                            .clamp(0.0, (out_h - 1) as f32) as i32;
                        for dy in -1..=1 {
                            let py = (cy + dy).clamp(0, out_h as i32 - 1) as u32;
                            out.put_pixel(x, py, Rgba(params.seam_color));
                        }
                    }
                }
                SeamStyle::Shadow => {
                    let band = gap.max(4) as i32;
                    for dy in -band..=band {
                        let py = top_h as i32 + dy;
                        if py >= 0 && py < out_h as i32 {
                            let alpha = (1.0 - dy.abs() as f32 / band as f32) * 0.45;
                            for x in 0..w {
                                let p = out.get_pixel(x, py as u32).0;
                                out.put_pixel(
                                    x,
                                    py as u32,
                                    Rgba([
                                        (p[0] as f32 * (1.0 - alpha)) as u8,
                                        (p[1] as f32 * (1.0 - alpha)) as u8,
                                        (p[2] as f32 * (1.0 - alpha)) as u8,
                                        p[3],
                                    ]),
                                );
                            }
                        }
                    }
                }
            }
            Ok(out)
        }
        Orientation::Vertical => {
            if e >= w || e <= s || (w - (e - s)) < 2 {
                return Err(TackError::InvalidRect(
                    "Invalid vertical cut-out strip range".to_string(),
                ));
            }
            let left_w = s;
            let right_w = w - e;
            let out_w = left_w + right_w + if params.seam_style == SeamStyle::Gap { gap } else { 0 };
            let mut out = RgbaImage::from_pixel(out_w, h, Rgba(params.seam_color));

            for y in 0..h {
                for x in 0..left_w {
                    out.put_pixel(x, y, *img.get_pixel(x, y));
                }
            }
            let dst_r_x = left_w + if params.seam_style == SeamStyle::Gap { gap } else { 0 };
            for y in 0..h {
                for x in 0..right_w {
                    out.put_pixel(dst_r_x + x, y, *img.get_pixel(e + x, y));
                }
            }

            let seam_x = left_w as f32;
            match params.seam_style {
                SeamStyle::Seamless | SeamStyle::Gap => {}
                SeamStyle::Zigzag => {
                    let period = (gap * 2).max(8) as f32;
                    let amp = (gap as f32 * 0.45).max(2.0);
                    for y in 0..h {
                        let t = (y as f32 % period) / period;
                        let off = if t < 0.5 { t * 2.0 } else { 2.0 - t * 2.0 } * amp - amp * 0.5;
                        let cx = (seam_x + off).round().clamp(0.0, (out_w - 1) as f32) as i32;
                        for dx in -1..=1 {
                            let px = (cx + dx).clamp(0, out_w as i32 - 1) as u32;
                            out.put_pixel(px, y, Rgba(params.seam_color));
                        }
                    }
                }
                SeamStyle::Wavy => {
                    let freq = 2.0 * std::f32::consts::PI / ((gap * 3).max(16) as f32);
                    let amp = (gap as f32 * 0.4).max(2.0);
                    for y in 0..h {
                        let cx = (seam_x + (y as f32 * freq).sin() * amp)
                            .round()
                            .clamp(0.0, (out_w - 1) as f32) as i32;
                        for dx in -1..=1 {
                            let px = (cx + dx).clamp(0, out_w as i32 - 1) as u32;
                            out.put_pixel(px, y, Rgba(params.seam_color));
                        }
                    }
                }
                SeamStyle::Shadow => {
                    let band = gap.max(4) as i32;
                    for dx in -band..=band {
                        let px = left_w as i32 + dx;
                        if px >= 0 && px < out_w as i32 {
                            let alpha = (1.0 - dx.abs() as f32 / band as f32) * 0.45;
                            for y in 0..h {
                                let p = out.get_pixel(px as u32, y).0;
                                out.put_pixel(
                                    px as u32,
                                    y,
                                    Rgba([
                                        (p[0] as f32 * (1.0 - alpha)) as u8,
                                        (p[1] as f32 * (1.0 - alpha)) as u8,
                                        (p[2] as f32 * (1.0 - alpha)) as u8,
                                        p[3],
                                    ]),
                                );
                            }
                        }
                    }
                }
            }
            Ok(out)
        }
    }
}

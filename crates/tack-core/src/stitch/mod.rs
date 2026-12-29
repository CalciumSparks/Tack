use crate::error::{TackError, TackResult};
use crate::imaging::transforms::{rotate_90_ccw, rotate_90_cw};
use image::{Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StitchOptions {
    pub min_overlap: u32,
    pub min_scroll: u32,
    pub match_threshold: f32, // average RGB diff per channel (0..255)
    pub feather_px: u32,
    pub detect_sticky_chrome: bool,
}

impl Default for StitchOptions {
    fn default() -> Self {
        Self {
            min_overlap: 24,
            min_scroll: 8,
            match_threshold: 8.0,
            feather_px: 4,
            detect_sticky_chrome: true,
        }
    }
}

fn row_mad(a: &RgbaImage, ay: u32, b: &RgbaImage, by: u32, step: u32) -> f32 {
    let w = a.width().min(b.width());
    if w == 0 {
        return 255.0;
    }
    let mut diff = 0u64;
    let mut count = 0u64;
    let mut x = 0;
    while x < w {
        let pa = a.get_pixel(x, ay).0;
        let pb = b.get_pixel(x, by).0;
        diff += pa[0].abs_diff(pb[0]) as u64
            + pa[1].abs_diff(pb[1]) as u64
            + pa[2].abs_diff(pb[2]) as u64;
        count += 3;
        x += step;
    }
    diff as f32 / count.max(1) as f32
}

fn detect_sticky_header(a: &RgbaImage, b: &RgbaImage) -> u32 {
    let max_h = (a.height().min(b.height()) / 3).min(240);
    let mut h = 0u32;
    while h < max_h {
        if row_mad(a, h, b, h, 4) < 3.0 {
            h += 1;
        } else {
            break;
        }
    }
    h
}

fn detect_sticky_footer(a: &RgbaImage, b: &RgbaImage, header_h: u32) -> u32 {
    let min_dim = a.height().min(b.height());
    let max_f = (min_dim.saturating_sub(header_h) / 3).min(200);
    let mut f = 0u32;
    while f < max_f {
        if row_mad(a, a.height() - 1 - f, b, b.height() - 1 - f, 4) < 3.0 {
            f += 1;
        } else {
            break;
        }
    }
    f
}

fn find_vertical_scroll_delta(
    prev: &RgbaImage,
    next: &RgbaImage,
    header_h: u32,
    footer_h: u32,
    opts: &StitchOptions,
) -> Option<u32> {
    let ph = prev.height().saturating_sub(header_h + footer_h);
    let nh = next.height().saturating_sub(header_h + footer_h);
    let body_h = ph.min(nh);
    let min_ov = opts.min_overlap.min(body_h.saturating_sub(opts.min_scroll));
    if body_h <= min_ov + opts.min_scroll {
        return None;
    }

    let max_scroll = body_h.saturating_sub(min_ov);
    let mut best_scroll: Option<u32> = None;
    let mut best_score = f32::MAX;

    // Fast coarse scan using strided rows
    let mut candidates: Vec<(f32, u32)> = Vec::new();
    for scroll in opts.min_scroll..=max_scroll {
        let overlap = body_h - scroll;
        let sample_rows = 8u32.min(overlap);
        let mut total = 0.0f32;
        for i in 0..sample_rows {
            let off = (i * (overlap - 1)) / sample_rows.saturating_sub(1).max(1);
            let py = header_h + scroll + off;
            let ny = header_h + off;
            total += row_mad(prev, py, next, ny, 8);
        }
        let avg = total / sample_rows.max(1) as f32;
        if avg < opts.match_threshold * 1.6 {
            candidates.push((avg, scroll));
        }
    }
    candidates.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));

    // Full MAD verification on top candidates
    for (_, scroll) in candidates.into_iter().take(12) {
        let overlap = body_h - scroll;
        let verify_rows = overlap.min(64);
        let mut total = 0.0f32;
        for i in 0..verify_rows {
            let off = if verify_rows == overlap {
                i
            } else {
                (i * (overlap - 1)) / (verify_rows - 1).max(1)
            };
            total += row_mad(prev, header_h + scroll + off, next, header_h + off, 2);
        }
        let score = total / verify_rows.max(1) as f32;
        if score < best_score && score <= opts.match_threshold {
            best_score = score;
            best_scroll = Some(scroll);
        }
    }
    best_scroll
}

pub fn stitch_vertical(frames: &[RgbaImage], opts: &StitchOptions) -> TackResult<RgbaImage> {
    if frames.is_empty() {
        return Err(TackError::InvalidRect("No frames to stitch".to_string()));
    }
    if frames.len() == 1 {
        return Ok(frames[0].clone());
    }

    let w = frames[0].width();
    let (header_h, footer_h) = if opts.detect_sticky_chrome {
        let hh = detect_sticky_header(&frames[0], &frames[1]);
        let fh = detect_sticky_footer(&frames[0], &frames[1], hh);
        (hh, fh)
    } else {
        (0, 0)
    };

    // Collect stitched body strips
    let first_body_h = frames[0].height().saturating_sub(header_h + footer_h);
    let mut body_rows: Vec<Vec<[u8; 4]>> = Vec::with_capacity(first_body_h as usize * 3);
    for y in header_h..(header_h + first_body_h) {
        let mut row = Vec::with_capacity(w as usize);
        for x in 0..w {
            row.push(frames[0].get_pixel(x, y).0);
        }
        body_rows.push(row);
    }

    for i in 1..frames.len() {
        let prev = &frames[i - 1];
        let next = &frames[i];
        let next_body_h = next.height().saturating_sub(header_h + footer_h);
        if next_body_h == 0 {
            continue;
        }

        if let Some(scroll) = find_vertical_scroll_delta(prev, next, header_h, footer_h, opts) {
            let overlap = prev
                .height()
                .saturating_sub(header_h + footer_h)
                .saturating_sub(scroll);
            // Feather seam within overlap tail
            let feather = opts.feather_px.min(overlap);
            let body_len = body_rows.len();
            for f in 0..feather as usize {
                let target_idx = body_len.saturating_sub(feather as usize) + f;
                let ny = header_h + overlap.saturating_sub(feather) + f as u32;
                if target_idx < body_rows.len() && ny < next.height() {
                    let t = (f + 1) as f32 / (feather + 1) as f32;
                    for x in 0..w.min(next.width()) {
                        let a = body_rows[target_idx][x as usize];
                        let b = next.get_pixel(x, ny).0;
                        body_rows[target_idx][x as usize] = [
                            (a[0] as f32 * (1.0 - t) + b[0] as f32 * t).round() as u8,
                            (a[1] as f32 * (1.0 - t) + b[1] as f32 * t).round() as u8,
                            (a[2] as f32 * (1.0 - t) + b[2] as f32 * t).round() as u8,
                            255,
                        ];
                    }
                }
            }
            for y in (header_h + overlap)..(header_h + next_body_h) {
                let mut row = Vec::with_capacity(w as usize);
                for x in 0..w {
                    if x < next.width() {
                        row.push(next.get_pixel(x, y).0);
                    } else {
                        row.push([0, 0, 0, 255]);
                    }
                }
                body_rows.push(row);
            }
        } else {
            // Skip duplicate frame if nearly identical
            let check_h = next_body_h.min(prev.height().saturating_sub(header_h + footer_h));
            let mut same = true;
            for step in 0..8u32.min(check_h) {
                let y = header_h + (step * check_h) / 8.max(1);
                if row_mad(prev, y, next, y, 4) > 2.5 {
                    same = false;
                    break;
                }
            }
            if same {
                continue;
            }
            // Otherwise append cleanly (no overlap found)
            for y in header_h..(header_h + next_body_h) {
                let mut row = Vec::with_capacity(w as usize);
                for x in 0..w {
                    if x < next.width() {
                        row.push(next.get_pixel(x, y).0);
                    } else {
                        row.push([0, 0, 0, 255]);
                    }
                }
                body_rows.push(row);
            }
        }
    }

    let total_h = header_h + body_rows.len() as u32 + footer_h;
    let mut out = RgbaImage::new(w, total_h);
    // Sticky header once at top
    for y in 0..header_h {
        for x in 0..w {
            out.put_pixel(x, y, *frames[0].get_pixel(x, y));
        }
    }
    // Stitched body
    for (i, row) in body_rows.iter().enumerate() {
        let dy = header_h + i as u32;
        for (x, px) in row.iter().enumerate() {
            out.put_pixel(x as u32, dy, Rgba(*px));
        }
    }
    // Sticky footer once at bottom
    let last = frames.last().unwrap();
    for f in 0..footer_h {
        let sy = last.height() - footer_h + f;
        let dy = header_h + body_rows.len() as u32 + f;
        for x in 0..w.min(last.width()) {
            out.put_pixel(x, dy, *last.get_pixel(x, sy));
        }
    }
    Ok(out)
}

pub fn stitch_horizontal(frames: &[RgbaImage], opts: &StitchOptions) -> TackResult<RgbaImage> {
    let rotated: Vec<RgbaImage> = frames.iter().map(rotate_90_cw).collect();
    let stitched = stitch_vertical(&rotated, opts)?;
    Ok(rotate_90_ccw(&stitched))
}

use crate::error::{TackError, TackResult};
use crate::types::Orientation;
use image::{imageops, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CombineAlign {
    Start,
    Center,
    End,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CombineOptions {
    pub orientation: Orientation,
    pub spacing: u32,
    pub alignment: CombineAlign,
    pub background: [u8; 4],
}

impl Default for CombineOptions {
    fn default() -> Self {
        Self {
            orientation: Orientation::Horizontal,
            spacing: 12,
            alignment: CombineAlign::Center,
            background: [255, 255, 255, 255],
        }
    }
}

pub fn combine_images(images: &[&RgbaImage], opts: &CombineOptions) -> TackResult<RgbaImage> {
    if images.is_empty() {
        return Err(TackError::InvalidRect("No images to combine".to_string()));
    }
    let gap_total = opts.spacing.saturating_mul((images.len() as u32).saturating_sub(1));

    match opts.orientation {
        Orientation::Horizontal => {
            let total_w: u32 = images.iter().map(|i| i.width()).sum::<u32>() + gap_total;
            let max_h: u32 = images.iter().map(|i| i.height()).max().unwrap_or(1);
            let mut out = RgbaImage::from_pixel(total_w, max_h, Rgba(opts.background));
            let mut cx = 0i64;
            for img in images {
                let cy = match opts.alignment {
                    CombineAlign::Start => 0,
                    CombineAlign::Center => ((max_h - img.height()) / 2) as i64,
                    CombineAlign::End => (max_h - img.height()) as i64,
                };
                imageops::overlay(&mut out, *img, cx, cy);
                cx += img.width() as i64 + opts.spacing as i64;
            }
            Ok(out)
        }
        Orientation::Vertical => {
            let max_w: u32 = images.iter().map(|i| i.width()).max().unwrap_or(1);
            let total_h: u32 = images.iter().map(|i| i.height()).sum::<u32>() + gap_total;
            let mut out = RgbaImage::from_pixel(max_w, total_h, Rgba(opts.background));
            let mut cy = 0i64;
            for img in images {
                let cx = match opts.alignment {
                    CombineAlign::Start => 0,
                    CombineAlign::Center => ((max_w - img.width()) / 2) as i64,
                    CombineAlign::End => (max_w - img.width()) as i64,
                };
                imageops::overlay(&mut out, *img, cx, cy);
                cy += img.height() as i64 + opts.spacing as i64;
            }
            Ok(out)
        }
    }
}

pub mod pdf;

use crate::error::{TackError, TackResult};
use crate::export::pdf::{generate_multi_page_pdf, PdfExportOptions};
use crate::types::ImageFormat;
use image::codecs::jpeg::JpegEncoder;
use image::{imageops, DynamicImage, ImageFormat as ImgFmt, Rgba, RgbaImage};
use std::io::Cursor;

pub fn flatten_onto_white(img: &RgbaImage) -> RgbaImage {
    let mut out = RgbaImage::from_pixel(img.width(), img.height(), Rgba([255, 255, 255, 255]));
    for y in 0..img.height() {
        for x in 0..img.width() {
            let p = img.get_pixel(x, y).0;
            let a = p[3] as f32 / 255.0;
            let r = (p[0] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
            let g = (p[1] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
            let b = (p[2] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
            out.put_pixel(x, y, Rgba([r, g, b, 255]));
        }
    }
    out
}

pub fn encode_image(img: &RgbaImage, format: ImageFormat, jpeg_quality: u8) -> TackResult<Vec<u8>> {
    let mut buf = Vec::new();
    match format {
        ImageFormat::Png => {
            DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::Png)?;
        }
        ImageFormat::Jpeg => {
            let rgb = DynamicImage::ImageRgba8(flatten_onto_white(img)).to_rgb8();
            let q = jpeg_quality.clamp(1, 100);
            let mut enc = JpegEncoder::new_with_quality(&mut buf, q);
            enc.encode_image(&rgb)?;
        }
        ImageFormat::Webp => {
            DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::WebP)?;
        }
        ImageFormat::Bmp => {
            DynamicImage::ImageRgba8(flatten_onto_white(img))
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::Bmp)?;
        }
        ImageFormat::Tiff => {
            DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::Tiff)?;
        }
        ImageFormat::Gif => {
            DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::Gif)?;
        }
        ImageFormat::Tga => {
            DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut buf), ImgFmt::Tga)?;
        }
        ImageFormat::Ico => {
            let icon = if img.width() > 256 || img.height() > 256 {
                let scale = 256.0 / img.width().max(img.height()) as f32;
                let nw = (img.width() as f32 * scale).round().max(1.0) as u32;
                let nh = (img.height() as f32 * scale).round().max(1.0) as u32;
                imageops::resize(img, nw, nh, imageops::FilterType::Lanczos3)
            } else {
                img.clone()
            };
            DynamicImage::ImageRgba8(icon).write_to(&mut Cursor::new(&mut buf), ImgFmt::Ico)?;
        }
        ImageFormat::Pdf => {
            let opts = PdfExportOptions {
                jpeg_quality: if jpeg_quality < 100 {
                    Some(jpeg_quality)
                } else {
                    None
                },
                ..Default::default()
            };
            return generate_multi_page_pdf(&[img], &opts);
        }
    }
    Ok(buf)
}

pub fn estimate_size(img: &RgbaImage, format: ImageFormat, jpeg_quality: u8) -> TackResult<usize> {
    if img.width() == 0 || img.height() == 0 {
        return Err(TackError::InvalidRect("Empty image".to_string()));
    }
    Ok(encode_image(img, format, jpeg_quality)?.len())
}

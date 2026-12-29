use crate::error::{TackError, TackResult};
use crate::export::flatten_onto_white;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, RgbaImage};
use serde::{Deserialize, Serialize};
use std::io::Write;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PdfPageSize {
    #[default]
    FitImage,
    A4,
    Letter,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfExportOptions {
    pub page_size: PdfPageSize,
    pub landscape: bool,
    pub margin_pt: f32,
    pub jpeg_quality: Option<u8>,
    pub title: Option<String>,
}

impl Default for PdfExportOptions {
    fn default() -> Self {
        Self {
            page_size: PdfPageSize::FitImage,
            landscape: false,
            margin_pt: 24.0,
            jpeg_quality: Some(90),
            title: Some("Tack Document".to_string()),
        }
    }
}

/// Pure-Rust valid PDF 1.4 multi-page generator supporting both FlateDecode
/// (lossless RGB) and DCTDecode (JPEG) image streams with exact xref offsets.
pub fn generate_multi_page_pdf(
    pages: &[&RgbaImage],
    opts: &PdfExportOptions,
) -> TackResult<Vec<u8>> {
    if pages.is_empty() {
        return Err(TackError::InvalidRect("No pages for PDF export".to_string()));
    }

    let mut out: Vec<u8> = Vec::with_capacity(pages.len() * 64 * 1024);
    out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    let mut page_obj_ids = Vec::with_capacity(pages.len());
    // Layout:
    //   1: Catalog
    //   2: Pages
    //   For each page i:
    //     base + 0: Image XObject
    //     base + 1: Content Stream
    //     base + 2: Page
    let mut objects: Vec<Vec<u8>> = Vec::with_capacity(2 + pages.len() * 3);
    objects.push(b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    objects.push(Vec::new()); // filled after page IDs are known

    for (idx, img) in pages.iter().enumerate() {
        let w = img.width().max(1);
        let h = img.height().max(1);
        let rgb = DynamicImage::ImageRgba8(flatten_onto_white(img)).to_rgb8();

        let (encoded, filter_name) = if let Some(q) = opts.jpeg_quality {
            let mut jb = Vec::new();
            let mut enc = JpegEncoder::new_with_quality(&mut jb, q.clamp(10, 100));
            enc.encode_image(&rgb)?;
            (jb, "/DCTDecode")
        } else {
            let mut z = ZlibEncoder::new(Vec::new(), Compression::default());
            z.write_all(rgb.as_raw())?;
            (z.finish()?, "/FlateDecode")
        };

        let img_id = objects.len() + 1;
        let mut img_obj = Vec::new();
        write!(
            img_obj,
            "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter {} /Length {} >>\nstream\n",
            w,
            h,
            filter_name,
            encoded.len()
        )
        .unwrap();
        img_obj.extend_from_slice(&encoded);
        img_obj.extend_from_slice(b"\nendstream");
        objects.push(img_obj);

        let (pw, ph) = match opts.page_size {
            PdfPageSize::FitImage => (w as f32 * 0.75, h as f32 * 0.75),
            PdfPageSize::A4 => {
                if opts.landscape {
                    (841.89, 595.28)
                } else {
                    (595.28, 841.89)
                }
            }
            PdfPageSize::Letter => {
                if opts.landscape {
                    (792.0, 612.0)
                } else {
                    (612.0, 792.0)
                }
            }
        };
        let margin = if opts.page_size == PdfPageSize::FitImage {
            0.0
        } else {
            opts.margin_pt.clamp(0.0, pw.min(ph) * 0.25)
        };
        let avail_w = (pw - margin * 2.0).max(10.0);
        let avail_h = (ph - margin * 2.0).max(10.0);
        let scale = (avail_w / w as f32).min(avail_h / h as f32);
        let draw_w = w as f32 * scale;
        let draw_h = h as f32 * scale;
        let draw_x = (pw - draw_w) * 0.5;
        let draw_y = (ph - draw_h) * 0.5;

        let content_str = format!(
            "q {:.2} 0 0 {:.2} {:.2} {:.2} cm /Im{} Do Q",
            draw_w, draw_h, draw_x, draw_y, idx
        );
        let content_id = objects.len() + 1;
        let content_obj = format!(
            "<< /Length {} >>\nstream\n{}\nendstream",
            content_str.len(),
            content_str
        )
        .into_bytes();
        objects.push(content_obj);

        let page_id = objects.len() + 1;
        let page_obj = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {:.2} {:.2}] /Resources << /XObject << /Im{} {} 0 R >> >> /Contents {} 0 R >>",
            pw, ph, idx, img_id, content_id
        )
        .into_bytes();
        objects.push(page_obj);
        page_obj_ids.push(page_id);
    }

    let kids = page_obj_ids
        .iter()
        .map(|id| format!("{} 0 R", id))
        .collect::<Vec<_>>()
        .join(" ");
    objects[1] = format!(
        "<< /Type /Pages /Kids [ {} ] /Count {} >>",
        kids,
        page_obj_ids.len()
    )
    .into_bytes();

    let mut xref_offsets = Vec::with_capacity(objects.len() + 1);
    xref_offsets.push(0usize);
    for (idx, body) in objects.iter().enumerate() {
        xref_offsets.push(out.len());
        write!(out, "{} 0 obj\n", idx + 1).unwrap();
        out.extend_from_slice(body);
        if !body.ends_with(b"\n") {
            out.push(b'\n');
        }
        out.extend_from_slice(b"endobj\n");
    }

    let xref_pos = out.len();
    writeln!(out, "xref").unwrap();
    writeln!(out, "0 {}", objects.len() + 1).unwrap();
    writeln!(out, "0000000000 65535 f ").unwrap();
    for off in xref_offsets.iter().skip(1) {
        writeln!(out, "{:010} 00000 n ", off).unwrap();
    }
    writeln!(out, "trailer").unwrap();
    writeln!(out, "<< /Size {} /Root 1 0 R >>", objects.len() + 1).unwrap();
    writeln!(out, "startxref").unwrap();
    writeln!(out, "{}", xref_pos).unwrap();
    write!(out, "%%EOF\n").unwrap();

    Ok(out)
}

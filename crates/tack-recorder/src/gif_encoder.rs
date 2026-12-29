use gif::{Encoder, Frame, Repeat};
use image::{imageops, RgbaImage};
use std::io::Write;
use tack_core::{TackError, TackResult};

pub struct GifStreamEncoder<W: Write> {
    encoder: Encoder<W>,
    width: u32,
    height: u32,
    delay_cs: u16, // centiseconds (1/100 s)
}

impl<W: Write> GifStreamEncoder<W> {
    pub fn new(writer: W, src_width: u32, src_height: u32, fps: u32, max_width: Option<u32>) -> TackResult<Self> {
        let (w, h) = match max_width {
            Some(mw) if mw > 0 && src_width > mw => {
                let scale = mw as f32 / src_width as f32;
                (mw, (src_height as f32 * scale).round().max(1.0) as u32)
            }
            _ => (src_width.max(1), src_height.max(1)),
        };
        let mut encoder = Encoder::new(writer, w as u16, h as u16, &[])
            .map_err(|e| TackError::Recorder(format!("GIF encoder init failed: {}", e)))?;
        encoder
            .set_repeat(Repeat::Infinite)
            .map_err(|e| TackError::Recorder(format!("GIF repeat failed: {}", e)))?;

        let clamped_fps = fps.clamp(1, 50);
        let delay_cs = (100u32 / clamped_fps).max(2) as u16;
        Ok(Self {
            encoder,
            width: w,
            height: h,
            delay_cs,
        })
    }

    pub fn push_frame(&mut self, img: &RgbaImage) -> TackResult<()> {
        let scaled = if img.width() != self.width || img.height() != self.height {
            imageops::resize(img, self.width, self.height, imageops::FilterType::Triangle)
        } else {
            img.clone()
        };
        let mut raw = scaled.into_raw();
        let mut frame =
            Frame::from_rgba_speed(self.width as u16, self.height as u16, &mut raw, 10);
        frame.delay = self.delay_cs;
        self.encoder
            .write_frame(&frame)
            .map_err(|e| TackError::Recorder(format!("GIF write_frame failed: {}", e)))?;
        Ok(())
    }

    pub fn finish(self) -> TackResult<()> {
        // Dropping Encoder flushes the GIF trailer byte (0x3B)
        drop(self.encoder);
        Ok(())
    }
}

pub fn encode_frames_to_gif(
    frames: &[RgbaImage],
    fps: u32,
    max_width: Option<u32>,
) -> TackResult<Vec<u8>> {
    if frames.is_empty() {
        return Err(TackError::Recorder("No frames to encode as GIF".to_string()));
    }
    let mut out = Vec::new();
    {
        let mut enc = GifStreamEncoder::new(
            &mut out,
            frames[0].width(),
            frames[0].height(),
            fps,
            max_width,
        )?;
        for f in frames {
            enc.push_frame(f)?;
        }
        enc.finish()?;
    }
    Ok(out)
}

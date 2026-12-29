use crate::traits::PlatformBackend;
use image::{Rgba, RgbaImage};
use std::sync::atomic::{AtomicI32, Ordering};
use tack_core::{AudioDeviceInfo, MonitorInfo, OcrLine, OcrResult, Point, Rect, TackResult, WindowInfo};

/// Deterministic synthetic backend used for unit tests & headless verification.
pub struct SyntheticTestBackend {
    pub width: u32,
    pub height: u32,
    pub frame_counter: AtomicI32,
}

impl Default for SyntheticTestBackend {
    fn default() -> Self {
        Self::new(640, 480)
    }
}

impl SyntheticTestBackend {
    pub fn new(width: u32, height: u32) -> Self {
        Self {
            width,
            height,
            frame_counter: AtomicI32::new(0),
        }
    }
}

impl PlatformBackend for SyntheticTestBackend {
    fn backend_name(&self) -> &'static str {
        "synthetic"
    }

    fn list_monitors(&self) -> TackResult<Vec<MonitorInfo>> {
        Ok(vec![MonitorInfo {
            id: 0,
            name: "Synthetic Display".into(),
            rect: Rect::new(0, 0, self.width, self.height),
            scale_factor: 1.0,
            is_primary: true,
        }])
    }

    fn capture_rect(&self, rect: Rect, _include_cursor: bool) -> TackResult<RgbaImage> {
        let w = rect.width.max(1);
        let h = rect.height.max(1);
        let tick = self.frame_counter.fetch_add(1, Ordering::Relaxed) as u32;
        let mut img = RgbaImage::new(w, h);
        for y in 0..h {
            for x in 0..w {
                img.put_pixel(
                    x,
                    y,
                    Rgba([
                        ((x + tick * 17) % 255) as u8,
                        ((y + tick * 9) % 255) as u8,
                        (((x + y) / 2 + tick * 5) % 255) as u8,
                        255,
                    ]),
                );
            }
        }
        Ok(img)
    }

    fn capture_active_window(&self, include_cursor: bool) -> TackResult<(RgbaImage, WindowInfo)> {
        let info = WindowInfo {
            id: 1,
            title: "Synthetic Window".into(),
            class_name: "SyntheticClass".into(),
            rect: Rect::new(40, 40, self.width.saturating_sub(80), self.height.saturating_sub(80)),
            is_child: false,
            z_order: 0,
        };
        let img = self.capture_rect(info.rect, include_cursor)?;
        Ok((img, info))
    }

    fn list_windows(&self, include_children: bool) -> TackResult<Vec<WindowInfo>> {
        let mut list = vec![WindowInfo {
            id: 1,
            title: "Synthetic Window".into(),
            class_name: "SyntheticClass".into(),
            rect: Rect::new(40, 40, 400, 300),
            is_child: false,
            z_order: 0,
        }];
        if include_children {
            list.push(WindowInfo {
                id: 2,
                title: "Synthetic Button".into(),
                class_name: "Button".into(),
                rect: Rect::new(80, 100, 120, 40),
                is_child: true,
                z_order: 0,
            });
        }
        Ok(list)
    }

    fn scroll_at(&self, _x: i32, _y: i32, _delta_y: i32, _delta_x: i32) -> TackResult<()> {
        Ok(())
    }

    fn send_page_down(&self) -> TackResult<()> {
        Ok(())
    }

    fn cursor_position(&self) -> TackResult<Point> {
        Ok(Point::new(self.width as i32 / 2, self.height as i32 / 2))
    }

    fn clipboard_write_image(&self, _img: &RgbaImage) -> TackResult<()> {
        Ok(())
    }

    fn clipboard_read_image(&self) -> TackResult<Option<RgbaImage>> {
        Ok(None)
    }

    fn clipboard_write_text(&self, _text: &str) -> TackResult<()> {
        Ok(())
    }

    fn ocr_recognize(&self, img: &RgbaImage, language: Option<&str>) -> TackResult<OcrResult> {
        Ok(OcrResult {
            full_text: "synthetic ocr output".into(),
            language: language.unwrap_or("en").into(),
            lines: vec![OcrLine {
                text: "synthetic ocr output".into(),
                rect: Rect::new(0, 0, img.width(), img.height().min(24)),
            }],
        })
    }

    fn ocr_languages(&self) -> TackResult<Vec<String>> {
        Ok(vec!["en".into()])
    }

    fn list_audio_devices(&self) -> TackResult<Vec<AudioDeviceInfo>> {
        Ok(vec![])
    }
}

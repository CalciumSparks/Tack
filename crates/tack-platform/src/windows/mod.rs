pub mod audio;
pub mod capture;
pub mod clipboard;
pub mod cursor;
pub mod input;
pub mod ocr;
pub mod window_detect;

use crate::traits::PlatformBackend;
use image::RgbaImage;
use std::sync::Once;
use tack_core::{AudioDeviceInfo, MonitorInfo, OcrResult, Point, Rect, TackResult, WindowInfo};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};

static DPI_INIT: Once = Once::new();

pub struct WindowsBackend;

impl Default for WindowsBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl WindowsBackend {
    pub fn new() -> Self {
        DPI_INIT.call_once(|| unsafe {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        });
        Self
    }
}

impl PlatformBackend for WindowsBackend {
    fn backend_name(&self) -> &'static str {
        "windows-native"
    }

    fn list_monitors(&self) -> TackResult<Vec<MonitorInfo>> {
        capture::list_monitors()
    }

    fn capture_rect(&self, rect: Rect, include_cursor: bool) -> TackResult<RgbaImage> {
        capture::capture_rect(rect, include_cursor)
    }

    fn capture_active_window(&self, include_cursor: bool) -> TackResult<(RgbaImage, WindowInfo)> {
        let info = window_detect::active_window_info()?;
        let img = capture::capture_rect(info.rect, include_cursor)?;
        Ok((img, info))
    }

    fn list_windows(&self, include_children: bool) -> TackResult<Vec<WindowInfo>> {
        window_detect::list_windows(include_children)
    }

    fn window_at_point(
        &self,
        x: i32,
        y: i32,
        include_children: bool,
    ) -> TackResult<Option<WindowInfo>> {
        window_detect::window_at_point(x, y, include_children)
    }

    fn scroll_at(&self, x: i32, y: i32, delta_y: i32, delta_x: i32) -> TackResult<()> {
        input::scroll_at(x, y, delta_y, delta_x)
    }

    fn send_page_down(&self) -> TackResult<()> {
        input::send_page_down()
    }

    fn cursor_position(&self) -> TackResult<Point> {
        cursor::cursor_position()
    }

    fn sample_cursor_patch(&self, radius: u32) -> TackResult<(Point, RgbaImage)> {
        cursor::sample_cursor_patch(radius)
    }

    fn clipboard_write_image(&self, img: &RgbaImage) -> TackResult<()> {
        clipboard::write_image(img)
    }

    fn clipboard_read_image(&self) -> TackResult<Option<RgbaImage>> {
        clipboard::read_image()
    }

    fn clipboard_write_text(&self, text: &str) -> TackResult<()> {
        clipboard::write_text(text)
    }

    fn ocr_recognize(&self, img: &RgbaImage, language: Option<&str>) -> TackResult<OcrResult> {
        ocr::recognize(img, language)
    }

    fn ocr_languages(&self) -> TackResult<Vec<String>> {
        ocr::available_languages()
    }

    fn list_audio_devices(&self) -> TackResult<Vec<AudioDeviceInfo>> {
        audio::list_audio_devices()
    }
}

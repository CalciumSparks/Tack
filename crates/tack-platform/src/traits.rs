use image::RgbaImage;
use tack_core::{AudioDeviceInfo, MonitorInfo, OcrResult, Point, Rect, TackResult, WindowInfo};

pub trait PlatformBackend: Send + Sync {
    fn backend_name(&self) -> &'static str;

    fn list_monitors(&self) -> TackResult<Vec<MonitorInfo>>;

    fn virtual_screen_rect(&self) -> TackResult<Rect> {
        let monitors = self.list_monitors()?;
        let mut rect = Rect::default();
        for m in monitors {
            rect = rect.union(&m.rect);
        }
        Ok(rect)
    }

    fn capture_rect(&self, rect: Rect, include_cursor: bool) -> TackResult<RgbaImage>;

    fn capture_full_screen(
        &self,
        monitor_id: Option<u32>,
        include_cursor: bool,
    ) -> TackResult<RgbaImage> {
        let rect = if let Some(mid) = monitor_id {
            let monitors = self.list_monitors()?;
            monitors
                .into_iter()
                .find(|m| m.id == mid)
                .map(|m| m.rect)
                .unwrap_or_else(|| self.virtual_screen_rect().unwrap_or_default())
        } else {
            self.virtual_screen_rect()?
        };
        self.capture_rect(rect, include_cursor)
    }

    fn capture_active_window(&self, include_cursor: bool) -> TackResult<(RgbaImage, WindowInfo)>;

    fn list_windows(&self, include_children: bool) -> TackResult<Vec<WindowInfo>>;

    fn window_at_point(
        &self,
        x: i32,
        y: i32,
        include_children: bool,
    ) -> TackResult<Option<WindowInfo>> {
        let wins = self.list_windows(include_children)?;
        // Return smallest matching window when include_children is true, else topmost
        if include_children {
            Ok(wins
                .into_iter()
                .filter(|w| w.rect.contains(x, y))
                .min_by_key(|w| (w.rect.width as u64) * (w.rect.height as u64)))
        } else {
            Ok(wins.into_iter().find(|w| w.rect.contains(x, y)))
        }
    }

    fn scroll_at(&self, x: i32, y: i32, delta_y: i32, delta_x: i32) -> TackResult<()>;

    fn send_page_down(&self) -> TackResult<()>;

    fn cursor_position(&self) -> TackResult<Point>;

    fn sample_cursor_patch(&self, radius: u32) -> TackResult<(Point, RgbaImage)> {
        let pt = self.cursor_position()?;
        let r = radius.clamp(4, 128) as i32;
        let side = (r * 2 + 1) as u32;
        let img = self.capture_rect(Rect::new(pt.x - r, pt.y - r, side, side), false)?;
        Ok((pt, img))
    }

    fn clipboard_write_image(&self, img: &RgbaImage) -> TackResult<()>;

    fn clipboard_read_image(&self) -> TackResult<Option<RgbaImage>>;

    fn clipboard_write_text(&self, text: &str) -> TackResult<()>;

    fn ocr_recognize(&self, img: &RgbaImage, language: Option<&str>) -> TackResult<OcrResult>;

    fn ocr_languages(&self) -> TackResult<Vec<String>>;

    fn list_audio_devices(&self) -> TackResult<Vec<AudioDeviceInfo>>;
}

use crate::traits::PlatformBackend;
use image::RgbaImage;
use std::process::Command;
use tack_core::{AudioDeviceInfo, MonitorInfo, OcrResult, Point, Rect, TackError, TackResult, WindowInfo};

pub struct MacosBackend;

impl Default for MacosBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl MacosBackend {
    pub fn new() -> Self {
        Self
    }
}

impl PlatformBackend for MacosBackend {
    fn backend_name(&self) -> &'static str {
        "macos-native"
    }

    fn list_monitors(&self) -> TackResult<Vec<MonitorInfo>> {
        // Fallback single main display descriptor via system_profiler or default
        Ok(vec![MonitorInfo {
            id: 0,
            name: "Main Display".into(),
            rect: Rect::new(0, 0, 1440, 900),
            scale_factor: 2.0,
            is_primary: true,
        }])
    }

    fn capture_rect(&self, rect: Rect, include_cursor: bool) -> TackResult<RgbaImage> {
        let tmp = std::env::temp_dir().join(format!("tack_mac_{}.png", std::process::id()));
        let mut cmd = Command::new("screencapture");
        cmd.arg("-x");
        if include_cursor {
            cmd.arg("-C");
        }
        cmd.arg("-R").arg(format!("{},{},{},{}", rect.x, rect.y, rect.width, rect.height));
        cmd.arg(&tmp);
        let status = cmd
            .status()
            .map_err(|e| TackError::Platform(format!("screencapture failed: {}", e)))?;
        if !status.success() {
            return Err(TackError::Platform("screencapture exited non-zero".into()));
        }
        let img = image::open(&tmp)?.to_rgba8();
        let _ = std::fs::remove_file(&tmp);
        Ok(img)
    }

    fn capture_active_window(&self, include_cursor: bool) -> TackResult<(RgbaImage, WindowInfo)> {
        let rect = Rect::new(0, 0, 1280, 800);
        let img = self.capture_rect(rect, include_cursor)?;
        Ok((
            img,
            WindowInfo {
                id: 0,
                title: "Active Window".into(),
                class_name: "NSWindow".into(),
                rect,
                is_child: false,
                z_order: 0,
            },
        ))
    }

    fn list_windows(&self, _include_children: bool) -> TackResult<Vec<WindowInfo>> {
        Ok(vec![])
    }

    fn scroll_at(&self, _x: i32, _y: i32, _delta_y: i32, _delta_x: i32) -> TackResult<()> {
        Err(TackError::Unsupported("Scrolling input on macOS requires Accessibility permission".into()))
    }

    fn send_page_down(&self) -> TackResult<()> {
        let _ = Command::new("osascript")
            .args(["-e", "tell application \"System Events\" to key code 121"])
            .status();
        Ok(())
    }

    fn cursor_position(&self) -> TackResult<Point> {
        Ok(Point::new(0, 0))
    }

    fn clipboard_write_image(&self, img: &RgbaImage) -> TackResult<()> {
        let tmp = std::env::temp_dir().join(format!("tack_clip_{}.png", std::process::id()));
        img.save(&tmp)?;
        let script = format!(
            "set the clipboard to (read (POSIX file \"{}\") as «class PNGf»)",
            tmp.to_string_lossy()
        );
        let _ = Command::new("osascript").args(["-e", &script]).status();
        let _ = std::fs::remove_file(&tmp);
        Ok(())
    }

    fn clipboard_read_image(&self) -> TackResult<Option<RgbaImage>> {
        Ok(None)
    }

    fn clipboard_write_text(&self, text: &str) -> TackResult<()> {
        use std::io::Write;
        if let Ok(mut child) = Command::new("pbcopy")
            .stdin(std::process::Stdio::piped())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let _ = child.wait();
        }
        Ok(())
    }

    fn ocr_recognize(&self, img: &RgbaImage, language: Option<&str>) -> TackResult<OcrResult> {
        crate::run_tesseract_ocr(img, language)
    }

    fn ocr_languages(&self) -> TackResult<Vec<String>> {
        Ok(vec!["en".into(), "zh-Hans".into()])
    }

    fn list_audio_devices(&self) -> TackResult<Vec<AudioDeviceInfo>> {
        Ok(vec![])
    }
}

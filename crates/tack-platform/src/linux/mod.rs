use crate::traits::PlatformBackend;
use image::RgbaImage;
use std::io::Write;
use std::process::{Command, Stdio};
use tack_core::{AudioDeviceInfo, MonitorInfo, OcrResult, Point, Rect, TackError, TackResult, WindowInfo};

pub struct LinuxBackend;

impl Default for LinuxBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl LinuxBackend {
    pub fn new() -> Self {
        Self
    }
}

impl PlatformBackend for LinuxBackend {
    fn backend_name(&self) -> &'static str {
        "linux-cli"
    }

    fn list_monitors(&self) -> TackResult<Vec<MonitorInfo>> {
        if let Ok(out) = Command::new("xrandr").arg("--current").output() {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                let mut monitors = Vec::new();
                for line in text.lines() {
                    if line.contains(" connected") {
                        for tok in line.split_whitespace() {
                            if let Some((dim, pos)) = tok.split_once('+') {
                                if let Some((w_s, h_s)) = dim.split_once('x') {
                                    if let (Ok(w), Ok(h)) = (w_s.parse::<u32>(), h_s.parse::<u32>()) {
                                        let mut parts = pos.split('+');
                                        let x = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
                                        let y = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
                                        monitors.push(MonitorInfo {
                                            id: monitors.len() as u32,
                                            name: line.split_whitespace().next().unwrap_or("Display").into(),
                                            rect: Rect::new(x, y, w, h),
                                            scale_factor: 1.0,
                                            is_primary: line.contains(" primary"),
                                        });
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
                if !monitors.is_empty() {
                    return Ok(monitors);
                }
            }
        }
        Ok(vec![MonitorInfo {
            id: 0,
            name: "Primary".into(),
            rect: Rect::new(0, 0, 1920, 1080),
            scale_factor: 1.0,
            is_primary: true,
        }])
    }

    fn capture_rect(&self, rect: Rect, _include_cursor: bool) -> TackResult<RgbaImage> {
        let tmp = std::env::temp_dir().join(format!("tack_linux_{}.png", std::process::id()));
        // Try Wayland grim first, then scrot, then ImageMagick import
        let geom = format!("{},{} {}x{}", rect.x, rect.y, rect.width, rect.height);
        let ok = Command::new("grim")
            .args(["-g", &geom])
            .arg(&tmp)
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
            || Command::new("scrot")
                .args([
                    "-a",
                    &format!("{},{},{},{}", rect.x, rect.y, rect.width, rect.height),
                ])
                .arg(&tmp)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            || Command::new("import")
                .args([
                    "-window",
                    "root",
                    "-crop",
                    &format!("{}x{}+{}+{}", rect.width, rect.height, rect.x, rect.y),
                ])
                .arg(&tmp)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);

        if !ok {
            return Err(TackError::Platform(
                "No screen capture utility found (install grim, scrot, or imagemagick)".into(),
            ));
        }
        let img = image::open(&tmp)?.to_rgba8();
        let _ = std::fs::remove_file(&tmp);
        Ok(img)
    }

    fn capture_active_window(&self, include_cursor: bool) -> TackResult<(RgbaImage, WindowInfo)> {
        let rect = Rect::new(0, 0, 1280, 720);
        let img = self.capture_rect(rect, include_cursor)?;
        Ok((
            img,
            WindowInfo {
                id: 0,
                title: "Active Window".into(),
                class_name: "X11".into(),
                rect,
                is_child: false,
                z_order: 0,
            },
        ))
    }

    fn list_windows(&self, _include_children: bool) -> TackResult<Vec<WindowInfo>> {
        let mut out = Vec::new();
        if let Ok(res) = Command::new("wmctrl").args(["-lG"]).output() {
            if res.status.success() {
                for (i, line) in String::from_utf8_lossy(&res.stdout).lines().enumerate() {
                    let cols: Vec<&str> = line.split_whitespace().collect();
                    if cols.len() >= 8 {
                        if let (Ok(x), Ok(y), Ok(w), Ok(h)) = (
                            cols[2].parse::<i32>(),
                            cols[3].parse::<i32>(),
                            cols[4].parse::<u32>(),
                            cols[5].parse::<u32>(),
                        ) {
                            let id = u64::from_str_radix(cols[0].trim_start_matches("0x"), 16)
                                .unwrap_or(i as u64);
                            out.push(WindowInfo {
                                id,
                                title: cols[7..].join(" "),
                                class_name: String::new(),
                                rect: Rect::new(x, y, w, h),
                                is_child: false,
                                z_order: i as u32,
                            });
                        }
                    }
                }
            }
        }
        Ok(out)
    }

    fn scroll_at(&self, x: i32, y: i32, delta_y: i32, _delta_x: i32) -> TackResult<()> {
        let btn = if delta_y < 0 { "5" } else { "4" };
        let _ = Command::new("xdotool")
            .args(["mousemove", &x.to_string(), &y.to_string(), "click", btn])
            .status();
        Ok(())
    }

    fn send_page_down(&self) -> TackResult<()> {
        let _ = Command::new("xdotool").args(["key", "Page_Down"]).status();
        Ok(())
    }

    fn cursor_position(&self) -> TackResult<Point> {
        if let Ok(out) = Command::new("xdotool").args(["getmouselocation"]).output() {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout);
                let mut x = 0i32;
                let mut y = 0i32;
                for tok in s.split_whitespace() {
                    if let Some(v) = tok.strip_prefix("x:") {
                        x = v.parse().unwrap_or(0);
                    }
                    if let Some(v) = tok.strip_prefix("y:") {
                        y = v.parse().unwrap_or(0);
                    }
                }
                return Ok(Point::new(x, y));
            }
        }
        Ok(Point::new(0, 0))
    }

    fn clipboard_write_image(&self, img: &RgbaImage) -> TackResult<()> {
        let mut png = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)?;
        if let Ok(mut child) = Command::new("wl-copy")
            .args(["--type", "image/png"])
            .stdin(Stdio::piped())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(&png);
            }
            let _ = child.wait();
            return Ok(());
        }
        if let Ok(mut child) = Command::new("xclip")
            .args(["-selection", "clipboard", "-t", "image/png"])
            .stdin(Stdio::piped())
            .spawn()
        {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(&png);
            }
            let _ = child.wait();
        }
        Ok(())
    }

    fn clipboard_read_image(&self) -> TackResult<Option<RgbaImage>> {
        if let Ok(out) = Command::new("wl-paste")
            .args(["--type", "image/png"])
            .output()
        {
            if out.status.success() && !out.stdout.is_empty() {
                if let Ok(img) = image::load_from_memory(&out.stdout) {
                    return Ok(Some(img.to_rgba8()));
                }
            }
        }
        Ok(None)
    }

    fn clipboard_write_text(&self, text: &str) -> TackResult<()> {
        if let Ok(mut child) = Command::new("wl-copy").stdin(Stdio::piped()).spawn() {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let _ = child.wait();
            return Ok(());
        }
        if let Ok(mut child) = Command::new("xclip")
            .args(["-selection", "clipboard"])
            .stdin(Stdio::piped())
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
        if let Ok(out) = Command::new("tesseract").arg("--list-langs").output() {
            if out.status.success() {
                let langs: Vec<String> = String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .skip(1)
                    .map(|l| l.trim().to_string())
                    .filter(|l| !l.is_empty())
                    .collect();
                if !langs.is_empty() {
                    return Ok(langs);
                }
            }
        }
        Ok(vec!["eng".into()])
    }

    fn list_audio_devices(&self) -> TackResult<Vec<AudioDeviceInfo>> {
        Ok(vec![])
    }
}

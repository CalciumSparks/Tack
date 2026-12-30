pub mod synthetic;
pub mod traits;

#[cfg(target_os = "windows")]
pub mod windows;

#[cfg(target_os = "macos")]
pub mod macos;

#[cfg(target_os = "linux")]
pub mod linux;

use std::sync::Arc;
pub use synthetic::SyntheticTestBackend;
pub use traits::PlatformBackend;

pub fn default_backend() -> Arc<dyn PlatformBackend> {
    #[cfg(target_os = "windows")]
    {
        Arc::new(windows::WindowsBackend::new())
    }
    #[cfg(target_os = "macos")]
    {
        Arc::new(macos::MacosBackend::new())
    }
    #[cfg(target_os = "linux")]
    {
        Arc::new(linux::LinuxBackend::new())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Arc::new(SyntheticTestBackend::default())
    }
}

/// Shared Tesseract CLI fallback usable on Linux and Windows.
pub fn run_tesseract_ocr(
    img: &image::RgbaImage,
    language: Option<&str>,
) -> tack_core::TackResult<tack_core::OcrResult> {
    use std::process::{Command, Stdio};
    use tack_core::{OcrResult, TackError};

    let tmp_path = std::env::temp_dir().join(format!("tack_ocr_{}.png", std::process::id()));
    img.save(&tmp_path)?;

    let mut cmd = Command::new("tesseract");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null());
    cmd.arg(&tmp_path).arg("stdout");
    if let Some(lang) = language {
        if !lang.trim().is_empty() {
            cmd.arg("-l").arg(lang.trim());
        }
    }
    let output = cmd.output();
    let _ = std::fs::remove_file(&tmp_path);

    let out = output.map_err(|e| TackError::Ocr(format!("tesseract CLI unavailable: {}", e)))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(TackError::Ocr(format!("tesseract failed: {}", stderr.trim())));
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok(OcrResult {
        full_text: text.clone(),
        language: language.unwrap_or("eng").to_string(),
        lines: text
            .lines()
            .enumerate()
            .map(|(i, line)| tack_core::OcrLine {
                text: line.to_string(),
                rect: tack_core::Rect::new(0, (i as i32) * 20, img.width(), 18),
            })
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn synthetic_backend_covers_trait() {
        let b = SyntheticTestBackend::new(320, 240);
        assert_eq!(b.list_monitors().unwrap().len(), 1);
        assert_eq!(b.virtual_screen_rect().unwrap(), tack_core::Rect::new(0, 0, 320, 240));
        let img = b.capture_rect(tack_core::Rect::new(0, 0, 100, 80), false).unwrap();
        assert_eq!(img.dimensions(), (100, 80));
        let hit = b.window_at_point(100, 110, true).unwrap().unwrap();
        assert!(hit.is_child);
        let top = b.window_at_point(100, 110, false).unwrap().unwrap();
        assert!(!top.is_child);
        let (_pt, patch) = b.sample_cursor_patch(8).unwrap();
        assert_eq!(patch.dimensions(), (17, 17));
        assert!(!b.ocr_recognize(&img, None).unwrap().full_text.is_empty());
    }
}

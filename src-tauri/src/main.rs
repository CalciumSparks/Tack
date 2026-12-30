#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use image::{Rgba, RgbaImage};
use tack_core::export::pdf::{generate_multi_page_pdf, PdfExportOptions};
use tack_core::imaging::effects::{apply_drop_shadow, DropShadowParams};
use tack_core::stitch::{stitch_vertical, StitchOptions};
use tack_platform::default_backend;
use tack_recorder::{discover_ffmpeg, encode_frames_to_gif};

fn run_self_test() -> i32 {
    let backend = default_backend();
    let monitors = backend.list_monitors().unwrap_or_default();
    let vrect = backend.virtual_screen_rect().unwrap_or_default();
    let ocr_langs = backend.ocr_languages().unwrap_or_default();
    let audio_devs = backend.list_audio_devices().unwrap_or_default();
    let ffmpeg = discover_ffmpeg(None);

    // Core smoke checks
    let sample = RgbaImage::from_pixel(64, 48, Rgba([59, 130, 246, 255]));
    let shadowed = apply_drop_shadow(&sample, &DropShadowParams::default());
    let pdf_ok = generate_multi_page_pdf(&[&sample], &PdfExportOptions::default())
        .map(|b| b.starts_with(b"%PDF-1.4") && b.ends_with(b"%%EOF\n"))
        .unwrap_or(false);
    let gif_ok = encode_frames_to_gif(&[sample.clone(), shadowed.clone()], 10, Some(64))
        .map(|b| b.starts_with(b"GIF8"))
        .unwrap_or(false);
    let stitch_ok = stitch_vertical(&[sample.clone(), sample.clone()], &StitchOptions::default())
        .map(|img| img.width() == 64 && img.height() >= 48)
        .unwrap_or(false);

    let report = serde_json::json!({
        "app": "Tack",
        "version": env!("CARGO_PKG_VERSION"),
        "portable": tack_core::config::portable_dir().is_some(),
        "settings_path": tack_core::config::settings_file_path(),
        "backend": backend.backend_name(),
        "monitors": monitors,
        "virtual_rect": vrect,
        "ocr_languages": ocr_langs,
        "audio_devices_count": audio_devs.len(),
        "ffmpeg": ffmpeg,
        "checks": {
            "drop_shadow_ok": shadowed.width() > 64 && shadowed.height() > 48,
            "pdf_ok": pdf_ok,
            "gif_ok": gif_ok,
            "stitch_ok": stitch_ok
        }
    });
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
    if pdf_ok && gif_ok && stitch_ok { 0 } else { 1 }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--version") {
        println!("Tack {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.iter().any(|a| a == "--self-test") {
        std::process::exit(run_self_test());
    }
    #[cfg(target_os = "windows")]
    if let Some(pdir) = tack_core::config::portable_dir() {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            let wv_dir = pdir.join("data").join("webview2");
            let _ = std::fs::create_dir_all(&wv_dir);
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &wv_dir);
        }
    }
    tack_lib::run();
}

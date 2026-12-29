use crate::state::{AppState, OverlayMetadata, OverlaySnapshot, PinState};
use crate::windows::{
    close_overlay_window, compute_pin_base_size, ensure_editor_window, open_overlay_window,
    open_pin_window,
};
use image::RgbaImage;
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tack_core::color::parse_hex_color;
use tack_core::config::save_settings;
use tack_core::export::encode_image;
use tack_core::imaging::effects::{
    apply_border, apply_caption_bar, apply_drop_shadow, BorderParams, CaptionParams,
    DropShadowParams,
};
use tack_core::imaging::mask::apply_polygon_mask;
use tack_core::imaging::transforms::crop;
use tack_core::stitch::{stitch_horizontal, stitch_vertical, StitchOptions};
use tack_core::template::resolve_filename_template;
use tack_core::{CaptureMode, ImageFormat, Orientation, OutputTarget, PointF, Rect};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct CaptureResultInfo {
    pub capture_id: String,
    pub target: OutputTarget,
    pub saved_path: Option<String>,
    pub width: u32,
    pub height: u32,
    pub ocr_text: Option<String>,
}

fn hide_main_panel_if_needed(app: &AppHandle, state: &AppState) -> bool {
    let should_hide = state.settings.lock().unwrap().hide_panel_during_capture;
    if should_hide {
        if let Some(w) = app.get_webview_window("main") {
            if w.is_visible().unwrap_or(false) {
                let _ = w.hide();
                return true;
            }
        }
    }
    false
}

fn restore_main_panel(app: &AppHandle, was_hidden: bool) {
    if was_hidden {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
        }
    }
}

fn restore_overlay_panel(app: &AppHandle, state: &AppState) {
    let was_hidden = {
        let mut flag = state.overlay_hid_panel.lock().unwrap();
        let v = *flag;
        *flag = false;
        v
    };
    restore_main_panel(app, was_hidden);
}

fn apply_post_capture_pipeline(img: RgbaImage, state: &AppState) -> RgbaImage {
    let pipe = state.settings.lock().unwrap().post_capture_effects.clone();
    let mut out = img;
    if pipe.add_border && pipe.border_width > 0 {
        let color = parse_hex_color(&pipe.border_color).unwrap_or([51, 65, 85, 255]);
        out = apply_border(
            &out,
            &BorderParams {
                width: pipe.border_width,
                color,
                ..Default::default()
            },
        );
    }
    if pipe.add_shadow {
        out = apply_drop_shadow(&out, &DropShadowParams::default());
    }
    if pipe.add_caption {
        out = apply_caption_bar(
            &out,
            &CaptionParams {
                text: pipe.caption_text,
                include_timestamp: pipe.caption_include_timestamp,
                ..Default::default()
            },
        );
    }
    out
}

pub fn finalize_captured_image(
    app: &AppHandle,
    state: &AppState,
    raw_img: RgbaImage,
    title: String,
    action_override: Option<OutputTarget>,
) -> Result<CaptureResultInfo, String> {
    let img = apply_post_capture_pipeline(raw_img, state);
    let w = img.width();
    let h = img.height();

    let (default_target, auto_copy, save_dir, save_fmt, jpg_q, tpl, counter, ocr_lang) = {
        let mut s = state.settings.lock().unwrap();
        let c = s.filename_counter;
        if matches!(
            action_override.unwrap_or(s.default_output),
            OutputTarget::File | OutputTarget::FileAutoSave
        ) {
            s.filename_counter = s.filename_counter.saturating_add(1);
            let _ = save_settings(&s);
        }
        (
            s.default_output,
            s.auto_copy_to_clipboard,
            s.auto_save_dir.clone(),
            s.auto_save_format,
            s.auto_save_jpeg_quality,
            s.filename_template.clone(),
            c,
            s.ocr_language.clone(),
        )
    };

    let target = action_override.unwrap_or(default_target);
    if auto_copy || target == OutputTarget::Clipboard {
        let _ = state.platform.clipboard_write_image(&img);
    }

    let capture_id = {
        let mut store = state.sessions.lock().unwrap();
        store.add_tab(title.clone(), img.clone(), None)
    };
    emit_tabs_updated(app, state, Some(&capture_id));

    let mut saved_path = None;
    let mut ocr_text = None;

    match target {
        OutputTarget::Editor | OutputTarget::MultiPagePdf | OutputTarget::Print => {
            let _ = ensure_editor_window(app);
            let _ = app.emit("tack://tab-activated", capture_id.clone());
        }
        OutputTarget::Clipboard => {
            let _ = app.emit("tack://toast", "Captured to clipboard");
        }
        OutputTarget::File | OutputTarget::FileAutoSave => {
            let base_name = resolve_filename_template(&tpl, counter, &title, w, h);
            let ext = save_fmt.extension();
            let dir = std::path::PathBuf::from(&save_dir);
            let _ = std::fs::create_dir_all(&dir);
            let dest = dir.join(format!("{}.{}", base_name, ext));
            let bytes = encode_image(&img, save_fmt, jpg_q).map_err(|e| e.to_string())?;
            std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
            let path_str = dest.to_string_lossy().into_owned();
            if let Ok(tab) = state.sessions.lock().unwrap().get_mut(&capture_id) {
                tab.source_path = Some(path_str.clone());
            }
            saved_path = Some(path_str.clone());
            let _ = app.emit("tack://toast", format!("Saved: {}", path_str));
        }
        OutputTarget::Pin => {
            let sf = app
                .get_webview_window("main")
                .and_then(|win| win.scale_factor().ok())
                .unwrap_or(1.0);
            let (base_w, base_h) = compute_pin_base_size(w, h, sf);
            let pin_id = Uuid::new_v4().to_string();
            state.pins.lock().unwrap().insert(
                pin_id.clone(),
                PinState {
                    pin_id: pin_id.clone(),
                    capture_id: capture_id.clone(),
                    title: title.clone(),
                    width: w,
                    height: h,
                    base_width: base_w,
                    base_height: base_h,
                    opacity: 1.0,
                    scale: 1.0,
                    click_through: false,
                    always_on_top: true,
                    border: true,
                },
            );
            let _ = open_pin_window(app, &pin_id, base_w, base_h, &title);
        }
        OutputTarget::Ocr => {
            let res = state
                .platform
                .ocr_recognize(&img, ocr_lang.as_deref())
                .map_err(|e| e.to_string())?;
            let _ = state.platform.clipboard_write_text(&res.full_text);
            ocr_text = Some(res.full_text.clone());
            *state.pending_ocr_result.lock().unwrap() = Some(res.clone());
            let _ = ensure_editor_window(app);
            let _ = app.emit("tack://ocr-result", res);
            let _ = app.emit("tack://tab-activated", capture_id.clone());
        }
    }

    Ok(CaptureResultInfo {
        capture_id,
        target,
        saved_path,
        width: w,
        height: h,
        ocr_text,
    })
}

pub fn emit_tabs_updated(app: &AppHandle, state: &AppState, active_id: Option<&str>) {
    let summaries = state.sessions.lock().unwrap().tab_summaries();
    let _ = app.emit("tack://tabs-updated", &summaries);
    if let Some(id) = active_id {
        let _ = app.emit("tack://tab-activated", id.to_string());
    }
}

pub async fn start_overlay_for_purpose(
    app: &AppHandle,
    state: &AppState,
    mode: CaptureMode,
    purpose: &str,
    action_override: Option<OutputTarget>,
    fixed_size_override: Option<(u32, u32)>,
) -> Result<(), String> {
    let was_hidden = hide_main_panel_if_needed(app, state);
    *state.overlay_hid_panel.lock().unwrap() = was_hidden;
    let (include_cursor, delay_secs, fixed_size) = {
        let s = state.settings.lock().unwrap();
        (
            s.include_cursor,
            s.capture_delay_secs,
            fixed_size_override.unwrap_or(s.fixed_region_size),
        )
    };
    if delay_secs > 0 && purpose == "capture" {
        let _ = app.emit("tack://toast", format!("Capturing in {}s...", delay_secs));
        tokio::time::sleep(Duration::from_secs(delay_secs as u64)).await;
    } else if was_hidden {
        tokio::time::sleep(Duration::from_millis(260)).await;
    }

    let platform = state.platform.clone();
    let need_windows = mode == CaptureMode::WindowObject;
    let (monitors, vrect, img, png_bytes, windows) = tokio::task::spawn_blocking(move || {
        let monitors = platform.list_monitors().map_err(|e| e.to_string())?;
        let vrect = platform.virtual_screen_rect().map_err(|e| e.to_string())?;
        let img = platform
            .capture_rect(vrect, include_cursor)
            .map_err(|e| e.to_string())?;
        let png_bytes = encode_image(&img, ImageFormat::Png, 100).map_err(|e| e.to_string())?;
        let windows = if need_windows {
            platform.list_windows(true).unwrap_or_default()
        } else {
            Vec::new()
        };
        Ok::<_, String>((monitors, vrect, img, png_bytes, windows))
    })
    .await
    .map_err(|e| e.to_string())??;

    *state.overlay_snapshot.lock().unwrap() = Some(OverlaySnapshot {
        metadata: OverlayMetadata {
            mode,
            virtual_rect: vrect,
            monitors,
            windows,
            fixed_size,
            action_override,
            purpose: purpose.to_string(),
        },
        image: img,
        png_bytes,
    });

    open_overlay_window(app, vrect).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn trigger_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: CaptureMode,
    fixed_size: Option<(u32, u32)>,
) -> Result<Option<CaptureResultInfo>, String> {
    match mode {
        CaptureMode::FullScreen => {
            let hidden = hide_main_panel_if_needed(&app, &state);
            let (include_cursor, delay_secs) = {
                let s = state.settings.lock().unwrap();
                (s.include_cursor, s.capture_delay_secs)
            };
            if delay_secs > 0 {
                tokio::time::sleep(Duration::from_secs(delay_secs as u64)).await;
            } else if hidden {
                tokio::time::sleep(Duration::from_millis(260)).await;
            }
            let platform = state.platform.clone();
            let img = tokio::task::spawn_blocking(move || {
                platform
                    .capture_full_screen(None, include_cursor)
                    .map_err(|e| e.to_string())
            })
            .await
            .map_err(|e| e.to_string())??;
            restore_main_panel(&app, hidden);
            let res = finalize_captured_image(&app, &state, img, "Full Screen".into(), None)?;
            Ok(Some(res))
        }
        CaptureMode::ActiveWindow => {
            let hidden = hide_main_panel_if_needed(&app, &state);
            let (include_cursor, delay_secs) = {
                let s = state.settings.lock().unwrap();
                (s.include_cursor, s.capture_delay_secs)
            };
            if delay_secs > 0 {
                tokio::time::sleep(Duration::from_secs(delay_secs as u64)).await;
            } else if hidden {
                tokio::time::sleep(Duration::from_millis(260)).await;
            }
            let platform = state.platform.clone();
            let (img, win) = tokio::task::spawn_blocking(move || {
                platform
                    .capture_active_window(include_cursor)
                    .map_err(|e| e.to_string())
            })
            .await
            .map_err(|e| e.to_string())??;
            restore_main_panel(&app, hidden);
            let title = if win.title.trim().is_empty() {
                "Active Window".to_string()
            } else {
                win.title
            };
            *state.last_capture_rect.lock().unwrap() = Some(win.rect);
            let res = finalize_captured_image(&app, &state, img, title, None)?;
            Ok(Some(res))
        }
        CaptureMode::RepeatLast => {
            let last = *state.last_capture_rect.lock().unwrap();
            let Some(rect) = last else {
                return Err("No previous capture region to repeat".to_string());
            };
            let hidden = hide_main_panel_if_needed(&app, &state);
            if hidden {
                tokio::time::sleep(Duration::from_millis(260)).await;
            }
            let include_cursor = state.settings.lock().unwrap().include_cursor;
            let platform = state.platform.clone();
            let img = tokio::task::spawn_blocking(move || {
                platform
                    .capture_rect(rect, include_cursor)
                    .map_err(|e| e.to_string())
            })
            .await
            .map_err(|e| e.to_string())??;
            restore_main_panel(&app, hidden);
            let res = finalize_captured_image(&app, &state, img, "Repeat Capture".into(), None)?;
            Ok(Some(res))
        }
        CaptureMode::OcrRegion => {
            start_overlay_for_purpose(
                &app,
                &state,
                CaptureMode::Region,
                "ocr",
                Some(OutputTarget::Ocr),
                None,
            )
            .await?;
            Ok(None)
        }
        CaptureMode::Scrolling => {
            start_overlay_for_purpose(&app, &state, CaptureMode::Region, "scroll", None, None)
                .await?;
            Ok(None)
        }
        other => {
            start_overlay_for_purpose(&app, &state, other, "capture", None, fixed_size).await?;
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn start_recorder_region_pick(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    start_overlay_for_purpose(&app, &state, CaptureMode::Region, "record", None, None).await
}

#[tauri::command]
pub async fn get_overlay_metadata(state: State<'_, AppState>) -> Result<OverlayMetadata, String> {
    state
        .overlay_snapshot
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.metadata.clone())
        .ok_or_else(|| "No active overlay snapshot".to_string())
}

#[tauri::command]
pub async fn get_overlay_snapshot_png(state: State<'_, AppState>) -> Result<Response, String> {
    let bytes = state
        .overlay_snapshot
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.png_bytes.clone())
        .ok_or_else(|| "No active overlay snapshot".to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn complete_region_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    rect: Rect,
    action_override: Option<OutputTarget>,
    start_scroll: Option<bool>,
) -> Result<Option<CaptureResultInfo>, String> {
    let snap = state.overlay_snapshot.lock().unwrap().take();
    close_overlay_window(&app);

    let Some(snapshot) = snap else {
        restore_overlay_panel(&app, &state);
        return Err("No active overlay snapshot".to_string());
    };
    let screen_rect = Rect::new(
        snapshot.metadata.virtual_rect.x + rect.x,
        snapshot.metadata.virtual_rect.y + rect.y,
        rect.width,
        rect.height,
    );
    *state.last_capture_rect.lock().unwrap() = Some(screen_rect);

    if snapshot.metadata.purpose == "scroll" || start_scroll == Some(true) {
        let app_clone = app.clone();
        let rect_copy = screen_rect;
        tokio::task::spawn_blocking(move || {
            let st = app_clone.state::<AppState>();
            let _ = run_scrolling_capture_internal(&app_clone, &st, rect_copy, Orientation::Vertical);
            restore_overlay_panel(&app_clone, &st);
        });
        return Ok(None);
    }

    restore_overlay_panel(&app, &state);

    if snapshot.metadata.purpose == "record" {
        let _ = app.emit("tack://recorder-region", screen_rect);
        return Ok(None);
    }

    let cropped = crop(&snapshot.image, rect).map_err(|e| e.to_string())?;
    let override_out = action_override.or(snapshot.metadata.action_override);
    let title = if override_out == Some(OutputTarget::Ocr) {
        "OCR Capture".to_string()
    } else {
        format!("Region {}x{}", rect.width, rect.height)
    };
    let res = finalize_captured_image(&app, &state, cropped, title, override_out)?;
    Ok(Some(res))
}

#[tauri::command]
pub async fn complete_window_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    rect: Rect,
    title: String,
    action_override: Option<OutputTarget>,
) -> Result<CaptureResultInfo, String> {
    let snap = state.overlay_snapshot.lock().unwrap().take();
    close_overlay_window(&app);
    restore_overlay_panel(&app, &state);

    let Some(snapshot) = snap else {
        return Err("No active overlay snapshot".to_string());
    };
    let local = Rect::new(
        rect.x - snapshot.metadata.virtual_rect.x,
        rect.y - snapshot.metadata.virtual_rect.y,
        rect.width,
        rect.height,
    );
    *state.last_capture_rect.lock().unwrap() = Some(rect);
    let cropped = crop(&snapshot.image, local).map_err(|e| e.to_string())?;
    let label = if title.trim().is_empty() {
        format!("Window {}x{}", rect.width, rect.height)
    } else {
        title
    };
    finalize_captured_image(
        &app,
        &state,
        cropped,
        label,
        action_override.or(snapshot.metadata.action_override),
    )
}

#[tauri::command]
pub async fn complete_freehand_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    points: Vec<PointF>,
    action_override: Option<OutputTarget>,
) -> Result<CaptureResultInfo, String> {
    let snap = state.overlay_snapshot.lock().unwrap().take();
    close_overlay_window(&app);
    restore_overlay_panel(&app, &state);

    let Some(snapshot) = snap else {
        return Err("No active overlay snapshot".to_string());
    };
    let masked = apply_polygon_mask(&snapshot.image, &points).map_err(|e| e.to_string())?;
    finalize_captured_image(
        &app,
        &state,
        masked,
        "Freehand Capture".into(),
        action_override.or(snapshot.metadata.action_override),
    )
}

#[tauri::command]
pub async fn cancel_overlay(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    *state.overlay_snapshot.lock().unwrap() = None;
    close_overlay_window(&app);
    restore_overlay_panel(&app, &state);
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct ScrollProgressPayload {
    pub active: bool,
    pub frames: usize,
    pub message: String,
}

fn run_scrolling_capture_internal(
    app: &AppHandle,
    state: &AppState,
    rect: Rect,
    direction: Orientation,
) -> Result<(), String> {
    state.scroll_cancel.store(false, Ordering::SeqCst);
    let (delay_ms, max_frames) = {
        let s = state.settings.lock().unwrap();
        (s.scroll_delay_ms.max(120), s.scroll_max_frames.clamp(2, 80))
    };

    let _ = app.emit(
        "tack://scroll-progress",
        ScrollProgressPayload {
            active: true,
            frames: 0,
            message: "Starting scrolling capture...".into(),
        },
    );
    std::thread::sleep(Duration::from_millis(220));

    let mut frames = Vec::new();
    let cx = rect.x + (rect.width / 2) as i32;
    let cy = rect.y + (rect.height / 2) as i32;
    let mut stagnant = 0u32;

    for i in 0..max_frames {
        if state.scroll_cancel.load(Ordering::SeqCst) {
            break;
        }
        let img = state
            .platform
            .capture_rect(rect, false)
            .map_err(|e| e.to_string())?;

        if let Some(prev) = frames.last() {
            if frames_nearly_identical(prev, &img) {
                stagnant += 1;
                if stagnant >= 2 {
                    break;
                }
            } else {
                stagnant = 0;
            }
        }
        frames.push(img);
        let _ = app.emit(
            "tack://scroll-progress",
            ScrollProgressPayload {
                active: true,
                frames: frames.len(),
                message: format!("Captured frame {} / {} (click Stop to stitch)", i + 1, max_frames),
            },
        );

        match direction {
            Orientation::Vertical => {
                let _ = state.platform.scroll_at(cx, cy, -360, 0);
            }
            Orientation::Horizontal => {
                let _ = state.platform.scroll_at(cx, cy, 0, 360);
            }
        }
        std::thread::sleep(Duration::from_millis(delay_ms));
    }

    let _ = app.emit(
        "tack://scroll-progress",
        ScrollProgressPayload {
            active: false,
            frames: frames.len(),
            message: "Stitching frames...".into(),
        },
    );

    let stitched = match direction {
        Orientation::Vertical => stitch_vertical(&frames, &StitchOptions::default()),
        Orientation::Horizontal => stitch_horizontal(&frames, &StitchOptions::default()),
    }
    .map_err(|e| e.to_string())?;

    let _ = finalize_captured_image(
        app,
        state,
        stitched,
        format!("Scroll ({} frames)", frames.len()),
        Some(OutputTarget::Editor),
    )?;
    Ok(())
}

fn frames_nearly_identical(a: &RgbaImage, b: &RgbaImage) -> bool {
    if a.dimensions() != b.dimensions() {
        return false;
    }
    let w = a.width();
    let h = a.height();
    let mut diff = 0u64;
    let mut count = 0u64;
    let step_x = (w / 32).max(1);
    let step_y = (h / 32).max(1);
    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            let pa = a.get_pixel(x, y).0;
            let pb = b.get_pixel(x, y).0;
            diff += pa[0].abs_diff(pb[0]) as u64
                + pa[1].abs_diff(pb[1]) as u64
                + pa[2].abs_diff(pb[2]) as u64;
            count += 3;
            x += step_x;
        }
        y += step_y;
    }
    (diff as f64 / count.max(1) as f64) < 1.2
}

#[tauri::command]
pub async fn stop_scrolling_capture(state: State<'_, AppState>) -> Result<(), String> {
    state.scroll_cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn capture_from_clipboard(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CaptureResultInfo, String> {
    let img = state
        .platform
        .clipboard_read_image()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Clipboard does not contain an image".to_string())?;
    finalize_captured_image(&app, &state, img, "Clipboard Image".into(), Some(OutputTarget::Editor))
}

#[tauri::command]
pub async fn open_image_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<CaptureResultInfo, String> {
    let img = image::open(&path)
        .map_err(|e| format!("Failed to open image: {}", e))?
        .to_rgba8();
    let title = std::path::Path::new(&path)
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Image".into());
    let w = img.width();
    let h = img.height();
    let id = state.sessions.lock().unwrap().add_tab(title, img, Some(path));
    emit_tabs_updated(&app, &state, Some(&id));
    let _ = ensure_editor_window(&app);
    Ok(CaptureResultInfo {
        capture_id: id,
        target: OutputTarget::Editor,
        saved_path: None,
        width: w,
        height: h,
        ocr_text: None,
    })
}

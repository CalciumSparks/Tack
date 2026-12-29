use crate::commands::capture::finalize_captured_image;
use crate::state::{AppState, PinState};
use crate::windows::{ensure_editor_window, open_tool_window as open_tool_win};
use base64::Engine;
use image::imageops;
use serde::Serialize;
use tack_core::color::{format_color, ColorFormats};
use tack_core::config::save_settings;
use tack_core::export::encode_image;
use tack_core::{ImageFormat, OutputTarget};
use tauri::{AppHandle, LogicalSize, Manager, State};

#[derive(Debug, Clone, Serialize)]
pub struct CursorPatchResponse {
    pub cursor_x: i32,
    pub cursor_y: i32,
    pub width: u32,
    pub height: u32,
    pub center_color: ColorFormats,
    pub png_base64: String,
}

#[tauri::command]
pub async fn open_tool_window(
    app: AppHandle,
    state: State<'_, AppState>,
    tool: String,
) -> Result<(), String> {
    let vrect = state
        .platform
        .virtual_screen_rect()
        .unwrap_or_default();
    open_tool_win(&app, &tool, vrect).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn close_window_by_label(app: AppHandle, label: String) {
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.destroy();
    }
}

#[tauri::command]
pub async fn sample_cursor_patch(
    state: State<'_, AppState>,
    radius: u32,
) -> Result<CursorPatchResponse, String> {
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || {
        let (pt, img) = platform
            .sample_cursor_patch(radius)
            .map_err(|e| e.to_string())?;
        let cx = img.width() / 2;
        let cy = img.height() / 2;
        let px = img.get_pixel(cx, cy).0;
        let png = encode_image(&img, ImageFormat::Png, 100).map_err(|e| e.to_string())?;
        let png_base64 = base64::engine::general_purpose::STANDARD.encode(&png);
        Ok(CursorPatchResponse {
            cursor_x: pt.x,
            cursor_y: pt.y,
            width: img.width(),
            height: img.height(),
            center_color: format_color(px[0], px[1], px[2], px[3]),
            png_base64,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn convert_color(r: u8, g: u8, b: u8) -> ColorFormats {
    format_color(r, g, b, 255)
}

#[tauri::command]
pub async fn add_color_history(state: State<'_, AppState>, hex: String) -> Result<Vec<String>, String> {
    let mut s = state.settings.lock().unwrap();
    let norm = hex.to_lowercase();
    s.color_history.retain(|c| c.to_lowercase() != norm);
    s.color_history.insert(0, norm);
    s.color_history.truncate(24);
    let _ = save_settings(&s);
    Ok(s.color_history.clone())
}

#[tauri::command]
pub async fn copy_text_to_clipboard(state: State<'_, AppState>, text: String) -> Result<(), String> {
    state
        .platform
        .clipboard_write_text(&text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_pin_state(state: State<'_, AppState>, pin_id: String) -> Result<PinState, String> {
    state
        .pins
        .lock()
        .unwrap()
        .get(&pin_id)
        .cloned()
        .ok_or_else(|| "Pin window not found".to_string())
}

#[tauri::command]
pub async fn update_pin_window(
    app: AppHandle,
    state: State<'_, AppState>,
    pin_id: String,
    opacity: Option<f64>,
    scale: Option<f64>,
    click_through: Option<bool>,
    always_on_top: Option<bool>,
    border: Option<bool>,
) -> Result<PinState, String> {
    let updated = {
        let mut pins = state.pins.lock().unwrap();
        let pin = pins
            .get_mut(&pin_id)
            .ok_or_else(|| "Pin not found".to_string())?;
        if let Some(o) = opacity {
            pin.opacity = o.clamp(0.15, 1.0);
        }
        if let Some(sc) = scale {
            pin.scale = sc.clamp(0.2, 5.0);
        }
        if let Some(ct) = click_through {
            pin.click_through = ct;
        }
        if let Some(aot) = always_on_top {
            pin.always_on_top = aot;
        }
        if let Some(b) = border {
            pin.border = b;
        }
        pin.clone()
    };

    let label = format!("pin-{}", pin_id);
    if let Some(win) = app.get_webview_window(&label) {
        if always_on_top.is_some() {
            let _ = win.set_always_on_top(updated.always_on_top);
        }
        if click_through.is_some() {
            let _ = win.set_ignore_cursor_events(updated.click_through);
        }
        if scale.is_some() {
            let nw = (updated.base_width * updated.scale).max(120.0);
            let nh = (updated.base_height * updated.scale).max(80.0);
            let _ = win.set_size(LogicalSize::new(nw, nh));
        }
    }
    Ok(updated)
}

#[tauri::command]
pub async fn close_pin(app: AppHandle, state: State<'_, AppState>, pin_id: String) -> Result<(), String> {
    state.pins.lock().unwrap().remove(&pin_id);
    let label = format!("pin-{}", pin_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.destroy();
    }
    Ok(())
}

#[tauri::command]
pub async fn open_editor_window(app: AppHandle) -> Result<(), String> {
    ensure_editor_window(&app).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn capture_screen_draw_composite(
    app: AppHandle,
    state: State<'_, AppState>,
    overlay_png_b64: String,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("tool-screendraw") {
        let _ = win.hide();
    }
    tokio::time::sleep(std::time::Duration::from_millis(240)).await;
    let vrect = state
        .platform
        .virtual_screen_rect()
        .map_err(|e| e.to_string())?;
    let mut bg = state
        .platform
        .capture_rect(vrect, false)
        .map_err(|e| e.to_string())?;

    let clean_b64 = overlay_png_b64
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&overlay_png_b64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean_b64)
        .map_err(|e| e.to_string())?;
    let fg = image::load_from_memory(&bytes)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let fg_resized = if fg.dimensions() != bg.dimensions() {
        imageops::resize(&fg, bg.width(), bg.height(), imageops::FilterType::Triangle)
    } else {
        fg
    };
    imageops::overlay(&mut bg, &fg_resized, 0, 0);

    if let Some(win) = app.get_webview_window("tool-screendraw") {
        let _ = win.destroy();
    }
    let _ = finalize_captured_image(&app, &state, bg, "Screen Draw".into(), Some(OutputTarget::Editor))?;
    Ok(())
}

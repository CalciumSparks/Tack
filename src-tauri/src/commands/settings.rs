use crate::register_configured_hotkeys;
use crate::state::{AppState, HotkeyStatus};
use crate::update_tray_menu;
use tack_core::config::{save_settings as persist_settings, AppSettings};
use tack_core::template::resolve_filename_template;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State};

#[tauri::command]
pub async fn sync_tray_locale(app: AppHandle, is_zh: bool) -> Result<(), String> {
    update_tray_menu(&app, is_zh);
    Ok(())
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.settings.lock().unwrap().clone())
}

#[tauri::command]
pub async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    persist_settings(&settings).map_err(|e| e.to_string())?;
    *state.settings.lock().unwrap() = settings.clone();
    register_configured_hotkeys(&app, &state);
    let _ = app.emit("tack://settings-updated", &settings);
    Ok(())
}

#[tauri::command]
pub async fn reset_settings(app: AppHandle, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let def = AppSettings::default();
    persist_settings(&def).map_err(|e| e.to_string())?;
    *state.settings.lock().unwrap() = def.clone();
    register_configured_hotkeys(&app, &state);
    let _ = app.emit("tack://settings-updated", &def);
    Ok(def)
}

#[tauri::command]
pub async fn get_hotkey_statuses(state: State<'_, AppState>) -> Result<Vec<HotkeyStatus>, String> {
    Ok(state.hotkey_statuses.lock().unwrap().clone())
}

#[tauri::command]
pub async fn preview_filename_template(
    template: String,
    counter: u32,
    title: String,
) -> Result<String, String> {
    Ok(resolve_filename_template(&template, counter, &title, 1920, 1080))
}

#[tauri::command]
pub async fn toggle_panel_dock(
    app: AppHandle,
    state: State<'_, AppState>,
    edge: Option<String>,
) -> Result<Option<String>, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(None);
    };
    let current = state.panel_docked.lock().unwrap().clone();
    let target = if edge == current { None } else { edge };

    if let Some(ref e) = target {
        if current.is_none() {
            if let Ok(pos) = win.outer_position() {
                *state.saved_panel_pos.lock().unwrap() = Some((pos.x, pos.y));
            }
        }
        let vrect = state.platform.virtual_screen_rect().unwrap_or_default();
        if e == "right" {
            let _ = win.set_size(PhysicalSize::new(22, 160));
            let _ = win.set_position(PhysicalPosition::new(
                vrect.right() - 22,
                vrect.y + 160,
            ));
        } else {
            let _ = win.set_size(PhysicalSize::new(22, 160));
            let _ = win.set_position(PhysicalPosition::new(vrect.x, vrect.y + 160));
        }
    } else {
        let _ = win.set_size(PhysicalSize::new(528, 48));
        if let Some((x, y)) = *state.saved_panel_pos.lock().unwrap() {
            let _ = win.set_position(PhysicalPosition::new(x, y));
        }
    }

    *state.panel_docked.lock().unwrap() = target.clone();
    let _ = app.emit("tack://dock-changed", target.clone());
    Ok(target)
}

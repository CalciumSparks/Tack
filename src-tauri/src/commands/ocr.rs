use crate::state::AppState;
use tack_core::imaging::transforms::crop;
use tack_core::{OcrResult, Rect};
use tauri::State;

#[tauri::command]
pub async fn ocr_list_languages(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || platform.ocr_languages().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ocr_recognize_tab(
    state: State<'_, AppState>,
    tab_id: String,
    crop_rect: Option<Rect>,
    language: Option<String>,
) -> Result<OcrResult, String> {
    let base = state
        .sessions
        .lock()
        .unwrap()
        .get_composited_image(&tab_id)
        .map_err(|e| e.to_string())?;
    let target = if let Some(r) = crop_rect {
        crop(&base, r).map_err(|e| e.to_string())?
    } else {
        base
    };
    let lang = language.or_else(|| state.settings.lock().unwrap().ocr_language.clone());
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || {
        platform
            .ocr_recognize(&target, lang.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn ocr_recognize_region(
    state: State<'_, AppState>,
    rect: Rect,
    language: Option<String>,
) -> Result<OcrResult, String> {
    let lang = language.or_else(|| state.settings.lock().unwrap().ocr_language.clone());
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || {
        let img = platform
            .capture_rect(rect, false)
            .map_err(|e| e.to_string())?;
        platform
            .ocr_recognize(&img, lang.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn take_pending_ocr_result(state: State<'_, AppState>) -> Result<Option<OcrResult>, String> {
    Ok(state.pending_ocr_result.lock().unwrap().take())
}

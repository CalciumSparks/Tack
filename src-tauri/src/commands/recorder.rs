use crate::commands::capture::emit_tabs_updated;
use crate::state::AppState;
use crate::windows::{ensure_editor_window, open_tool_window};
use tack_core::AudioDeviceInfo;
use tack_recorder::{
    discover_ffmpeg, export_edited_video as run_export_video, extract_frame_to_rgba,
    probe_video as run_probe_video, FfmpegStatus, RecordingConfig, RecordingStats,
    VideoEditRequest, VideoProbeInfo,
};
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub async fn get_ffmpeg_status(state: State<'_, AppState>) -> Result<FfmpegStatus, String> {
    let custom = state.settings.lock().unwrap().ffmpeg_path.clone();
    tokio::task::spawn_blocking(move || discover_ffmpeg(custom.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_audio_devices(state: State<'_, AppState>) -> Result<Vec<AudioDeviceInfo>, String> {
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || platform.list_audio_devices().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    mut config: RecordingConfig,
) -> Result<RecordingStats, String> {
    if config.ffmpeg_path.is_none() {
        config.ffmpeg_path = state.settings.lock().unwrap().ffmpeg_path.clone();
    }
    state
        .recorder
        .start(state.platform.clone(), config)
        .map_err(|e| e.to_string())?;
    let st = state.recorder.stats();
    let _ = app.emit("tack://recorder-state", &st);
    Ok(st)
}

#[tauri::command]
pub async fn pause_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStats, String> {
    state.recorder.pause();
    let st = state.recorder.stats();
    let _ = app.emit("tack://recorder-state", &st);
    Ok(st)
}

#[tauri::command]
pub async fn resume_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStats, String> {
    state.recorder.resume();
    let st = state.recorder.stats();
    let _ = app.emit("tack://recorder-state", &st);
    Ok(st)
}

#[tauri::command]
pub async fn stop_recording(app: AppHandle, state: State<'_, AppState>) -> Result<RecordingStats, String> {
    let recorder = state.recorder.clone();
    let st = tokio::task::spawn_blocking(move || recorder.stop())
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit("tack://recorder-state", &st);
    Ok(st)
}

#[tauri::command]
pub async fn get_recording_status(state: State<'_, AppState>) -> Result<RecordingStats, String> {
    Ok(state.recorder.stats())
}

#[tauri::command]
pub async fn open_video_editor(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<(), String> {
    if let Some(p) = path {
        *state.pending_video_path.lock().unwrap() = Some(p.clone());
        let _ = app.emit("tack://video-open", p);
    }
    let vrect = state.platform.virtual_screen_rect().unwrap_or_default();
    open_tool_window(&app, "video-editor", vrect).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn take_pending_video_path(state: State<'_, AppState>) -> Result<Option<String>, String> {
    Ok(state.pending_video_path.lock().unwrap().clone())
}

#[tauri::command]
pub async fn probe_video(state: State<'_, AppState>, path: String) -> Result<VideoProbeInfo, String> {
    let custom = state.settings.lock().unwrap().ffmpeg_path.clone();
    tokio::task::spawn_blocking(move || {
        run_probe_video(&path, custom.as_deref()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_edited_video(
    state: State<'_, AppState>,
    mut request: VideoEditRequest,
) -> Result<String, String> {
    if request.ffmpeg_path.is_none() {
        request.ffmpeg_path = state.settings.lock().unwrap().ffmpeg_path.clone();
    }
    tokio::task::spawn_blocking(move || run_export_video(&request).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_video_frame(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    timestamp_sec: f64,
) -> Result<String, String> {
    let custom = state.settings.lock().unwrap().ffmpeg_path.clone();
    let img = tokio::task::spawn_blocking(move || {
        extract_frame_to_rgba(&path, timestamp_sec, custom.as_deref()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let id = state.sessions.lock().unwrap().add_tab(
        format!("Frame {:.1}s", timestamp_sec),
        img,
        None,
    );
    emit_tabs_updated(&app, &state, Some(&id));
    let _ = ensure_editor_window(&app);
    Ok(id)
}

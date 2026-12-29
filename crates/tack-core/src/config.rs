use crate::error::TackResult;
use crate::types::{ImageFormat, OutputTarget};
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotkeyConfig {
    pub active_window: String,
    pub window_object: String,
    pub region: String,
    pub freehand: String,
    pub full_screen: String,
    pub scrolling: String,
    pub fixed_size: String,
    pub repeat_last: String,
    pub ocr_region: String,
    pub recorder_toggle: String,
    pub screen_draw: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            active_window: "Alt+PrintScreen".to_string(),
            window_object: "Shift+PrintScreen".to_string(),
            region: "Ctrl+PrintScreen".to_string(),
            freehand: "Ctrl+Shift+F".to_string(),
            full_screen: "PrintScreen".to_string(),
            scrolling: "Ctrl+Alt+PrintScreen".to_string(),
            fixed_size: "Ctrl+Shift+X".to_string(),
            repeat_last: "Ctrl+Shift+R".to_string(),
            ocr_region: "Ctrl+Shift+O".to_string(),
            recorder_toggle: "Ctrl+Shift+V".to_string(),
            screen_draw: "Ctrl+Shift+D".to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PostCapturePipeline {
    pub add_border: bool,
    pub border_color: String,
    pub border_width: u32,
    pub add_shadow: bool,
    pub add_caption: bool,
    pub caption_text: String,
    pub caption_include_timestamp: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecorderDefaults {
    pub format: String,
    pub fps: u32,
    pub audio_source: String,
    pub highlight_cursor: bool,
    pub click_ripple: bool,
    pub countdown_secs: u32,
}

impl Default for RecorderDefaults {
    fn default() -> Self {
        Self {
            format: "mp4".to_string(),
            fps: 30,
            audio_source: "none".to_string(),
            highlight_cursor: true,
            click_ripple: true,
            countdown_secs: 3,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    #[serde(default = "default_language")]
    pub language: String,
    pub theme: String,
    pub panel_skin: String,
    pub auto_dock_edge: Option<String>,
    pub hide_panel_during_capture: bool,
    pub include_cursor: bool,
    pub capture_delay_secs: u32,
    pub play_capture_sound: bool,
    pub default_output: OutputTarget,
    pub auto_copy_to_clipboard: bool,
    pub auto_save_dir: String,
    pub auto_save_format: ImageFormat,
    pub auto_save_jpeg_quality: u8,
    pub filename_template: String,
    pub filename_counter: u32,
    pub fixed_region_size: (u32, u32),
    pub fixed_region_presets: Vec<(u32, u32)>,
    pub hotkeys: HotkeyConfig,
    pub post_capture_effects: PostCapturePipeline,
    pub recorder_defaults: RecorderDefaults,
    pub ffmpeg_path: Option<String>,
    pub ocr_language: Option<String>,
    pub scroll_delay_ms: u64,
    pub scroll_max_frames: usize,
    pub color_history: Vec<String>,
}

fn default_language() -> String {
    "auto".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        let default_dir = directories::UserDirs::new()
            .and_then(|d| {
                d.picture_dir()
                    .map(|p| p.join("Tack").to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| ".".to_string());

        Self {
            language: default_language(),
            theme: "dark".to_string(),
            panel_skin: "modern".to_string(),
            auto_dock_edge: None,
            hide_panel_during_capture: true,
            include_cursor: false,
            capture_delay_secs: 0,
            play_capture_sound: true,
            default_output: OutputTarget::Editor,
            auto_copy_to_clipboard: false,
            auto_save_dir: default_dir,
            auto_save_format: ImageFormat::Png,
            auto_save_jpeg_quality: 90,
            filename_template: "Tack_$Y-$M-$D_$H-$N-$S_$C".to_string(),
            filename_counter: 1,
            fixed_region_size: (800, 600),
            fixed_region_presets: vec![(640, 480), (800, 600), (1024, 768), (1280, 720), (1920, 1080)],
            hotkeys: HotkeyConfig::default(),
            post_capture_effects: PostCapturePipeline {
                add_border: false,
                border_color: "#334155".to_string(),
                border_width: 1,
                add_shadow: false,
                add_caption: false,
                caption_text: String::new(),
                caption_include_timestamp: true,
            },
            recorder_defaults: RecorderDefaults::default(),
            ffmpeg_path: None,
            ocr_language: None,
            scroll_delay_ms: 280,
            scroll_max_frames: 40,
            color_history: vec![
                "#ef4444".to_string(),
                "#f59e0b".to_string(),
                "#22c55e".to_string(),
                "#3b82f6".to_string(),
                "#a855f7".to_string(),
                "#0f172a".to_string(),
            ],
        }
    }
}

pub fn settings_file_path() -> PathBuf {
    if let Some(proj) = ProjectDirs::from("io", "tack", "Tack") {
        proj.config_dir().join("settings.json")
    } else {
        PathBuf::from("tack-settings.json")
    }
}

pub fn load_settings() -> AppSettings {
    let path = settings_file_path();
    match fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str(&content).unwrap_or_default(),
        Err(_) => AppSettings::default(),
    }
}

pub fn save_settings(settings: &AppSettings) -> TackResult<()> {
    let path = settings_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(settings)?;
    fs::write(&path, json)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_language_is_auto_and_legacy_json_deserializes() {
        let def = AppSettings::default();
        assert_eq!(def.language, "auto");
        let mut val = serde_json::to_value(&def).unwrap();
        val.as_object_mut().unwrap().remove("language");
        let legacy: AppSettings = serde_json::from_value(val).unwrap();
        assert_eq!(legacy.language, "auto");
    }
}

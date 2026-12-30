use crate::error::TackResult;
use crate::types::{ImageFormat, OutputTarget};
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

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
    #[serde(default = "default_hk_color_picker")]
    pub color_picker: String,
    #[serde(default = "default_hk_magnifier")]
    pub magnifier: String,
    #[serde(default = "default_hk_ruler")]
    pub ruler: String,
    #[serde(default = "default_hk_toggle_panel")]
    pub toggle_panel: String,
}

fn default_hk_color_picker() -> String {
    "Alt+Shift+C".to_string()
}
fn default_hk_magnifier() -> String {
    "Alt+Shift+M".to_string()
}
fn default_hk_ruler() -> String {
    "Alt+Shift+U".to_string()
}
fn default_hk_toggle_panel() -> String {
    "Alt+Shift+T".to_string()
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            active_window: "Alt+Shift+W".to_string(),
            window_object: "Alt+Shift+E".to_string(),
            region: "Alt+Shift+A".to_string(),
            freehand: "Alt+Shift+H".to_string(),
            full_screen: "Alt+Shift+F".to_string(),
            scrolling: "Alt+Shift+S".to_string(),
            fixed_size: "Alt+Shift+X".to_string(),
            repeat_last: "Alt+Shift+R".to_string(),
            ocr_region: "Alt+Shift+O".to_string(),
            recorder_toggle: "Alt+Shift+V".to_string(),
            screen_draw: "Alt+Shift+D".to_string(),
            color_picker: default_hk_color_picker(),
            magnifier: default_hk_magnifier(),
            ruler: default_hk_ruler(),
            toggle_panel: default_hk_toggle_panel(),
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
        let default_dir = if let Some(pdir) = portable_dir() {
            pdir.join("captures").to_string_lossy().into_owned()
        } else {
            directories::UserDirs::new()
                .and_then(|d| {
                    d.picture_dir()
                        .map(|p| p.join("Tack").to_string_lossy().into_owned())
                })
                .unwrap_or_else(|| ".".to_string())
        };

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

fn has_portable_marker(dir: &Path) -> bool {
    dir.join("portable").exists()
        || dir.join("portable.txt").exists()
        || dir.join("data").join("settings.json").exists()
}

pub fn portable_dir_for_exe(exe_path: &Path) -> Option<PathBuf> {
    let dir = exe_path.parent()?;
    if has_portable_marker(dir) {
        return Some(dir.to_path_buf());
    }
    #[cfg(target_os = "macos")]
    {
        // Support marker placed next to Tack.app (e.g. <parent>/Tack.app/Contents/MacOS/<bin>)
        if let Some(macos_dir) = dir.file_name().and_then(|n| n.to_str()) {
            if macos_dir == "MacOS" {
                if let Some(contents) = dir.parent() {
                    if let Some(app_dir) = contents.parent() {
                        if let Some(parent_dir) = app_dir.parent() {
                            if has_portable_marker(parent_dir) {
                                return Some(parent_dir.to_path_buf());
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn portable_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| portable_dir_for_exe(&p))
}

pub fn settings_file_path() -> PathBuf {
    if let Some(pdir) = portable_dir() {
        return pdir.join("data").join("settings.json");
    }
    if let Some(proj) = ProjectDirs::from("io", "tack", "Tack") {
        proj.config_dir().join("settings.json")
    } else {
        PathBuf::from("tack-settings.json")
    }
}

fn is_legacy_conflicted_hotkeys(hk: &HotkeyConfig) -> bool {
    let v1 = hk.active_window == "Alt+PrintScreen"
        && hk.region == "Ctrl+PrintScreen"
        && hk.fixed_size == "Ctrl+Shift+X"
        && hk.ocr_region == "Ctrl+Shift+O";
    let v2 = hk.active_window == "Ctrl+Alt+W"
        && hk.region == "Ctrl+Alt+A"
        && hk.color_picker == "Ctrl+Alt+C"
        && hk.toggle_panel == "Ctrl+Alt+T";
    v1 || v2
}

pub fn load_settings() -> AppSettings {
    let path = settings_file_path();
    match fs::read_to_string(&path) {
        Ok(content) => {
            let mut s: AppSettings = serde_json::from_str(&content).unwrap_or_default();
            if is_legacy_conflicted_hotkeys(&s.hotkeys) {
                s.hotkeys = HotkeyConfig::default();
                let _ = save_settings(&s);
            }
            s
        }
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
        let hk_obj = val.get_mut("hotkeys").unwrap().as_object_mut().unwrap();
        hk_obj.remove("color_picker");
        hk_obj.remove("magnifier");
        hk_obj.remove("ruler");
        hk_obj.remove("toggle_panel");
        let legacy: AppSettings = serde_json::from_value(val).unwrap();
        assert_eq!(legacy.language, "auto");
        assert_eq!(legacy.hotkeys.color_picker, "Alt+Shift+C");
        assert_eq!(legacy.hotkeys.magnifier, "Alt+Shift+M");
        assert_eq!(legacy.hotkeys.ruler, "Alt+Shift+U");
        assert_eq!(legacy.hotkeys.toggle_panel, "Alt+Shift+T");
    }

    #[test]
    fn portable_mode_detects_marker_file() {
        let base = std::env::temp_dir().join(format!("tack_portable_test_{}", uuid::Uuid::new_v4()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let fake_exe = base.join("tack.exe");

        assert!(portable_dir_for_exe(&fake_exe).is_none());

        fs::write(base.join("portable"), b"portable").unwrap();
        assert_eq!(portable_dir_for_exe(&fake_exe), Some(base.clone()));

        let _ = fs::remove_dir_all(&base);
    }
}

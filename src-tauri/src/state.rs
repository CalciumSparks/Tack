use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tack_core::config::{load_settings, AppSettings};
use tack_core::session::CaptureSessionStore;
use tack_core::{CaptureMode, MonitorInfo, OutputTarget, Rect, WindowInfo};
use tack_platform::PlatformBackend;
use tack_recorder::RecorderManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OverlayMetadata {
    pub mode: CaptureMode,
    pub virtual_rect: Rect,
    pub monitors: Vec<MonitorInfo>,
    pub windows: Vec<WindowInfo>,
    pub fixed_size: (u32, u32),
    pub action_override: Option<OutputTarget>,
    pub purpose: String, // "capture" | "ocr" | "scroll" | "record"
}

pub struct OverlaySnapshot {
    pub metadata: OverlayMetadata,
    pub image: RgbaImage,
    pub png_bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PinState {
    pub pin_id: String,
    pub capture_id: String,
    pub title: String,
    pub width: u32,
    pub height: u32,
    pub base_width: f64,
    pub base_height: f64,
    pub opacity: f64,
    pub scale: f64,
    pub click_through: bool,
    pub always_on_top: bool,
    pub border: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotkeyStatus {
    pub action: String,
    pub shortcut: String,
    pub registered: bool,
    pub error: Option<String>,
}

pub struct AppState {
    pub sessions: Mutex<CaptureSessionStore>,
    pub settings: Mutex<AppSettings>,
    pub platform: Arc<dyn PlatformBackend>,
    pub recorder: Arc<RecorderManager>,
    pub overlay_snapshot: Mutex<Option<OverlaySnapshot>>,
    pub overlay_hid_panel: Mutex<bool>,
    pub pending_ocr_result: Mutex<Option<tack_core::OcrResult>>,
    pub last_capture_rect: Mutex<Option<Rect>>,
    pub pins: Mutex<HashMap<String, PinState>>,
    pub hotkey_statuses: Mutex<Vec<HotkeyStatus>>,
    pub scroll_cancel: Arc<AtomicBool>,
    pub pending_video_path: Mutex<Option<String>>,
    pub panel_docked: Mutex<Option<String>>,
    pub saved_panel_pos: Mutex<Option<(i32, i32)>>,
}

impl AppState {
    pub fn new(platform: Arc<dyn PlatformBackend>) -> Self {
        Self {
            sessions: Mutex::new(CaptureSessionStore::new()),
            settings: Mutex::new(load_settings()),
            platform,
            recorder: Arc::new(RecorderManager::new()),
            overlay_snapshot: Mutex::new(None),
            overlay_hid_panel: Mutex::new(false),
            pending_ocr_result: Mutex::new(None),
            last_capture_rect: Mutex::new(None),
            pins: Mutex::new(HashMap::new()),
            hotkey_statuses: Mutex::new(Vec::new()),
            scroll_cancel: Arc::new(AtomicBool::new(false)),
            pending_video_path: Mutex::new(None),
            panel_docked: Mutex::new(None),
            saved_panel_pos: Mutex::new(None),
        }
    }
}

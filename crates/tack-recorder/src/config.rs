use serde::{Deserialize, Serialize};
use tack_core::Rect;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VideoFormat {
    #[default]
    Mp4,
    Webm,
    Mkv,
    Gif,
}

impl VideoFormat {
    pub fn extension(&self) -> &'static str {
        match self {
            VideoFormat::Mp4 => "mp4",
            VideoFormat::Webm => "webm",
            VideoFormat::Mkv => "mkv",
            VideoFormat::Gif => "gif",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioSource {
    #[default]
    None,
    System,
    Mic,
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CursorEffectConfig {
    pub include_cursor: bool,
    pub highlight_ring: bool,
    pub highlight_color: [u8; 4],
    pub highlight_radius: u32,
    pub click_ripple: bool,
    pub left_click_color: [u8; 4],
    pub right_click_color: [u8; 4],
}

impl Default for CursorEffectConfig {
    fn default() -> Self {
        Self {
            include_cursor: true,
            highlight_ring: true,
            highlight_color: [250, 204, 21, 140],
            highlight_radius: 20,
            click_ripple: true,
            left_click_color: [59, 130, 246, 200],
            right_click_color: [239, 68, 68, 200],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingConfig {
    pub rect: Rect,
    pub output_path: String,
    pub format: VideoFormat,
    pub fps: u32,
    pub audio_source: AudioSource,
    pub audio_device_name: Option<String>,
    pub cursor_effects: CursorEffectConfig,
    pub max_duration_secs: Option<u64>,
    pub ffmpeg_path: Option<String>,
    pub gif_max_width: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordingState {
    #[default]
    Idle,
    Countdown,
    Recording,
    Paused,
    Finalizing,
    Completed,
    Error,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RecordingStats {
    pub state: RecordingState,
    pub elapsed_ms: u64,
    pub frames_captured: u64,
    pub output_path: Option<String>,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub format: VideoFormat,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FfmpegStatus {
    pub available: bool,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_path: Option<String>,
    pub version: Option<String>,
    pub source: Option<String>, // "custom" | "sidecar" | "path"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoProbeInfo {
    pub path: String,
    pub duration_sec: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub codec: String,
    pub file_size_bytes: u64,
    pub has_audio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoEditRequest {
    pub input_path: String,
    pub output_path: String,
    pub output_format: VideoFormat,
    pub trim_start_sec: Option<f64>,
    pub trim_end_sec: Option<f64>,
    pub cut_segments: Vec<(f64, f64)>,
    pub crop: Option<Rect>,
    pub resize_width: Option<u32>,
    pub speed: f32,
    pub watermark_text: Option<String>,
    pub gif_fps: Option<u32>,
    pub ffmpeg_path: Option<String>,
}

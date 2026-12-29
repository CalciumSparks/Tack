export interface Point {
  x: number;
  y: number;
}

export interface PointF {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MonitorInfo {
  id: number;
  name: string;
  rect: Rect;
  scale_factor: number;
  is_primary: boolean;
}

export interface WindowInfo {
  id: number;
  title: string;
  class_name: string;
  rect: Rect;
  is_child: boolean;
  z_order: number;
}

export type CaptureMode =
  | "active_window"
  | "window_object"
  | "region"
  | "freehand"
  | "full_screen"
  | "scrolling"
  | "fixed_size"
  | "repeat_last"
  | "ocr_region";

export type OutputTarget =
  | "editor"
  | "clipboard"
  | "file"
  | "file_auto_save"
  | "pin"
  | "multi_page_pdf"
  | "ocr"
  | "print";

export type ImageFormat =
  | "png"
  | "jpeg"
  | "webp"
  | "bmp"
  | "tiff"
  | "gif"
  | "tga"
  | "ico"
  | "pdf";

export type Orientation = "horizontal" | "vertical";

export type DashStyle = "solid" | "dashed" | "dotted";
export type ArrowHeadStyle = "filled" | "open" | "tapered";
export type LineCapShape =
  | "none"
  | "arrow_filled"
  | "arrow_open"
  | "arrow_triangle"
  | "bar"
  | "dot"
  | "circle"
  | "diamond";
export type ArrowShaftStyle = "uniform" | "taper_wide_head" | "taper_wide_tail";
export type TextAlign = "left" | "center" | "right";
export type BadgeShape = "circle" | "square";
export type SpotlightShape = "rect" | "ellipse";

export type AnnotationKind =
  | {
      type: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      start_cap?: LineCapShape;
      end_cap?: LineCapShape;
    }
  | {
      type: "arrow";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx: number | null;
      cy: number | null;
      double_headed: boolean;
      head_style: ArrowHeadStyle;
      shaft_style?: ArrowShaftStyle;
      start_cap?: LineCapShape | null;
      end_cap?: LineCapShape | null;
    }
  | {
      type: "curve";
      x1: number;
      y1: number;
      cx1: number;
      cy1: number;
      cx2: number;
      cy2: number;
      x2: number;
      y2: number;
      start_cap?: LineCapShape;
      end_cap?: LineCapShape;
    }
  | { type: "rect"; x: number; y: number; w: number; h: number; corner_radius: number }
  | { type: "ellipse"; x: number; y: number; w: number; h: number }
  | { type: "freehand"; points: PointF[] }
  | { type: "highlighter"; points: PointF[] }
  | {
      type: "polyline";
      points: PointF[];
      start_cap?: LineCapShape;
      end_cap?: LineCapShape;
    }
  | {
      type: "polygon";
      points: PointF[];
    }
  | { type: "text"; x: number; y: number; w: number; h: number; text: string; bg_box: boolean }
  | {
      type: "callout";
      x: number;
      y: number;
      w: number;
      h: number;
      tail_x: number;
      tail_y: number;
      text: string;
    }
  | { type: "step_badge"; x: number; y: number; radius: number; label: string; shape: BadgeShape }
  | { type: "blur"; x: number; y: number; w: number; h: number; radius: number }
  | { type: "pixelate"; x: number; y: number; w: number; h: number; block_size: number }
  | {
      type: "spotlight";
      x: number;
      y: number;
      w: number;
      h: number;
      shape: SpotlightShape;
      dim_opacity: number;
    }
  | {
      type: "magnifier";
      src_x: number;
      src_y: number;
      dst_x: number;
      dst_y: number;
      radius: number;
      zoom: number;
      show_connector: boolean;
    }
  | {
      type: "stamp";
      x: number;
      y: number;
      w: number;
      h: number;
      stamp_id: string;
      custom_png_b64: string | null;
    };

export type RGBA = [number, number, number, number];

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  stroke_color: RGBA;
  fill_color: RGBA | null;
  stroke_width: number;
  opacity: number;
  dash_style: DashStyle;
  shadow: boolean;
  font_size: number;
  font_family?: string | null;
  font_bold: boolean;
  font_italic: boolean;
  font_underline?: boolean;
  font_strikethrough?: boolean;
  text_align?: TextAlign;
  text_outline_color?: RGBA | null;
  text_outline_width?: number;
  rotation?: number;
  z_index: number;
}

export interface TabSummary {
  id: string;
  title: string;
  source_path: string | null;
  width: number;
  height: number;
  annotation_count: number;
  can_undo: boolean;
  can_redo: boolean;
  revision: number;
  dirty: boolean;
  created_at: string;
}

export interface TabDetail {
  summary: TabSummary;
  annotations: Annotation[];
}

export interface OverlayMetadata {
  mode: CaptureMode;
  virtual_rect: Rect;
  monitors: MonitorInfo[];
  windows: WindowInfo[];
  fixed_size: [number, number];
  action_override: OutputTarget | null;
  purpose: "capture" | "ocr" | "scroll" | "record";
}

export interface CaptureResultInfo {
  capture_id: string;
  target: OutputTarget;
  saved_path: string | null;
  width: number;
  height: number;
  ocr_text: string | null;
}

export interface HotkeyConfig {
  active_window: string;
  window_object: string;
  region: string;
  freehand: string;
  full_screen: string;
  scrolling: string;
  fixed_size: string;
  repeat_last: string;
  ocr_region: string;
  recorder_toggle: string;
  screen_draw: string;
  color_picker: string;
  magnifier: string;
  ruler: string;
  toggle_panel: string;
}

export interface PostCapturePipeline {
  add_border: boolean;
  border_color: string;
  border_width: number;
  add_shadow: boolean;
  add_caption: boolean;
  caption_text: string;
  caption_include_timestamp: boolean;
}

export interface RecorderDefaults {
  format: string;
  fps: number;
  audio_source: string;
  highlight_cursor: boolean;
  click_ripple: boolean;
  countdown_secs: number;
}

export type UiLanguage = "auto" | "zh-CN" | "en-US";

export interface AppSettings {
  language: UiLanguage;
  theme: "dark" | "light";
  panel_skin: "modern" | "compact";
  auto_dock_edge: string | null;
  hide_panel_during_capture: boolean;
  include_cursor: boolean;
  capture_delay_secs: number;
  play_capture_sound: boolean;
  default_output: OutputTarget;
  auto_copy_to_clipboard: boolean;
  auto_save_dir: string;
  auto_save_format: ImageFormat;
  auto_save_jpeg_quality: number;
  filename_template: string;
  filename_counter: number;
  fixed_region_size: [number, number];
  fixed_region_presets: [number, number][];
  hotkeys: HotkeyConfig;
  post_capture_effects: PostCapturePipeline;
  recorder_defaults: RecorderDefaults;
  ffmpeg_path: string | null;
  ocr_language: string | null;
  scroll_delay_ms: number;
  scroll_max_frames: number;
  color_history: string[];
}

export interface HotkeyStatus {
  action: string;
  shortcut: string;
  registered: boolean;
  error: string | null;
}

export interface ColorFormats {
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  hex_upper: string;
  rgb: string;
  rgba: string;
  hsl: string;
  hsv: string;
  cmyk: string;
  decimal: number;
  luminance: number;
  contrast_on_black: number;
  contrast_on_white: number;
  shades: string[];
}

export interface CursorPatchResponse {
  cursor_x: number;
  cursor_y: number;
  width: number;
  height: number;
  center_color: ColorFormats;
  png_base64: string;
}

export interface OcrLine {
  text: string;
  rect: Rect;
}

export interface OcrResult {
  full_text: string;
  language: string;
  lines: OcrLine[];
}

export interface PinState {
  pin_id: string;
  capture_id: string;
  title: string;
  width: number;
  height: number;
  base_width: number;
  base_height: number;
  opacity: number;
  scale: number;
  click_through: boolean;
  always_on_top: boolean;
  border: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  is_input: boolean;
  is_default: boolean;
}

export type VideoFormat = "mp4" | "webm" | "mkv" | "gif";
export type AudioSource = "none" | "system" | "mic" | "both";
export type RecordingState =
  | "idle"
  | "countdown"
  | "recording"
  | "paused"
  | "finalizing"
  | "completed"
  | "error";

export interface CursorEffectConfig {
  include_cursor: boolean;
  highlight_ring: boolean;
  highlight_color: RGBA;
  highlight_radius: number;
  click_ripple: boolean;
  left_click_color: RGBA;
  right_click_color: RGBA;
}

export interface RecordingConfig {
  rect: Rect;
  output_path: string;
  format: VideoFormat;
  fps: number;
  audio_source: AudioSource;
  audio_device_name: string | null;
  cursor_effects: CursorEffectConfig;
  max_duration_secs: number | null;
  ffmpeg_path: string | null;
  gif_max_width: number | null;
}

export interface RecordingStats {
  state: RecordingState;
  elapsed_ms: number;
  frames_captured: number;
  output_path: string | null;
  width: number;
  height: number;
  fps: number;
  format: VideoFormat;
  error: string | null;
}

export interface FfmpegStatus {
  available: boolean;
  ffmpeg_path: string | null;
  ffprobe_path: string | null;
  version: string | null;
  source: string | null;
}

export interface VideoProbeInfo {
  path: string;
  duration_sec: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  file_size_bytes: number;
  has_audio: boolean;
}

export interface VideoEditRequest {
  input_path: string;
  output_path: string;
  output_format: VideoFormat;
  trim_start_sec: number | null;
  trim_end_sec: number | null;
  cut_segments: [number, number][];
  crop: Rect | null;
  resize_width: number | null;
  speed: number;
  watermark_text: string | null;
  gif_fps: number | null;
  ffmpeg_path: string | null;
}

export interface ScrollProgressPayload {
  active: boolean;
  frames: number;
  message: string;
}

export type SeamStyle = "seamless" | "zigzag" | "wavy" | "shadow" | "gap";
export type PdfPageSize = "fit_image" | "a4" | "letter";
export type ResizeFilter = "lanczos3" | "catmull_rom" | "triangle" | "nearest";
export type WatermarkAnchor =
  | "top_left"
  | "top_center"
  | "top_right"
  | "middle_left"
  | "center"
  | "middle_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right"
  | "tile";

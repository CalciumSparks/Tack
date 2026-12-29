import { invoke } from "@tauri-apps/api/core";
import type {
  Annotation,
  AppSettings,
  AudioDeviceInfo,
  CaptureMode,
  CaptureResultInfo,
  ColorFormats,
  CursorPatchResponse,
  FfmpegStatus,
  HotkeyStatus,
  ImageFormat,
  OcrResult,
  Orientation,
  OutputTarget,
  OverlayMetadata,
  PdfPageSize,
  PinState,
  PointF,
  RGBA,
  RecordingConfig,
  RecordingStats,
  Rect,
  ResizeFilter,
  SeamStyle,
  TabDetail,
  TabSummary,
  VideoEditRequest,
  VideoProbeInfo,
} from "./types";

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b, alpha];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, alpha];
}

export function rgbaToHex(c: RGBA): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

export function rgbaToCss(c: RGBA, mul = 1): string {
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${((c[3] / 255) * mul).toFixed(3)})`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function fetchPngBlobUrl(command: string, args?: Record<string, unknown>): Promise<string> {
  const data = await invoke<ArrayBuffer>(command, args);
  const blob = new Blob([data], { type: "image/png" });
  return URL.createObjectURL(blob);
}

export async function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

export const tackApi = {
  // Capture
  triggerCapture: (mode: CaptureMode, fixedSize?: [number, number]) =>
    invoke<CaptureResultInfo | null>("trigger_capture", { mode, fixedSize: fixedSize ?? null }),
  startRecorderRegionPick: () => invoke<void>("start_recorder_region_pick"),
  getOverlayMetadata: () => invoke<OverlayMetadata>("get_overlay_metadata"),
  getOverlaySnapshotUrl: () => fetchPngBlobUrl("get_overlay_snapshot_png"),
  completeRegionCapture: (rect: Rect, actionOverride?: OutputTarget, startScroll?: boolean) =>
    invoke<CaptureResultInfo | null>("complete_region_capture", {
      rect,
      actionOverride: actionOverride ?? null,
      startScroll: startScroll ?? null,
    }),
  completeWindowCapture: (rect: Rect, title: string, actionOverride?: OutputTarget) =>
    invoke<CaptureResultInfo>("complete_window_capture", {
      rect,
      title,
      actionOverride: actionOverride ?? null,
    }),
  completeFreehandCapture: (points: PointF[], actionOverride?: OutputTarget) =>
    invoke<CaptureResultInfo>("complete_freehand_capture", {
      points,
      actionOverride: actionOverride ?? null,
    }),
  cancelOverlay: () => invoke<void>("cancel_overlay"),
  stopScrollingCapture: () => invoke<void>("stop_scrolling_capture"),
  captureFromClipboard: () => invoke<CaptureResultInfo>("capture_from_clipboard"),
  openImageFile: (path: string) => invoke<CaptureResultInfo>("open_image_file", { path }),

  // Editor
  listTabs: () => invoke<TabSummary[]>("list_tabs"),
  getTabDetail: (id: string) => invoke<TabDetail>("get_tab_detail", { id }),
  getCapturePngUrl: (id: string, flattened = false) =>
    fetchPngBlobUrl("get_capture_png", { id, flattened }),
  closeTab: (id: string) => invoke<string | null>("close_tab", { id }),
  duplicateTab: (id: string) => invoke<string>("duplicate_tab", { id }),
  renameTab: (id: string, title: string) => invoke<TabDetail>("rename_tab", { id, title }),
  setAnnotations: (id: string, annotations: Annotation[]) =>
    invoke<TabDetail>("set_annotations", { id, annotations }),
  commitAnnotations: (id: string) => invoke<TabDetail>("commit_annotations", { id }),
  applyTransform: (
    id: string,
    op:
      | { op: "crop"; rect: Rect }
      | { op: "resize"; width: number; height: number; filter: ResizeFilter }
      | { op: "rotate90_cw" }
      | { op: "rotate90_ccw" }
      | { op: "rotate180" }
      | { op: "rotate_arbitrary"; degrees: number; background: RGBA }
      | { op: "flip_horizontal" }
      | { op: "flip_vertical" }
  ) => invoke<TabDetail>("apply_transform", { id, op }),
  applyColorAdjustments: (
    id: string,
    params: {
      brightness: number;
      contrast: number;
      gamma: number;
      hue: number;
      saturation: number;
      lightness: number;
    }
  ) => invoke<TabDetail>("apply_color_adjustments", { id, params }),
  applyEffect: (id: string, effect: Record<string, unknown>) =>
    invoke<TabDetail>("apply_effect", { id, effect }),
  applyCutout: (
    id: string,
    params: {
      orientation: Orientation;
      start: number;
      end: number;
      seam_style: SeamStyle;
      seam_size: number;
      seam_color: RGBA;
    }
  ) => invoke<TabDetail>("apply_cutout_strip", { id, params }),
  combineTabs: (
    tabIds: string[],
    options: {
      orientation: Orientation;
      spacing: number;
      alignment: "start" | "center" | "end";
      background: RGBA;
    }
  ) => invoke<string>("combine_tabs", { tabIds, options }),
  undo: (id: string) => invoke<TabDetail>("editor_undo", { id }),
  redo: (id: string) => invoke<TabDetail>("editor_redo", { id }),
  estimateExportSize: (id: string, format: ImageFormat, quality: number) =>
    invoke<number>("estimate_export_size", { id, format, quality }),
  exportImage: (id: string, path: string, format: ImageFormat, quality: number) =>
    invoke<number>("export_image", { id, path, format, quality }),
  exportMultiPagePdf: (
    tabIds: string[],
    path: string,
    options: {
      page_size: PdfPageSize;
      landscape: boolean;
      margin_pt: number;
      jpeg_quality: number | null;
      title: string | null;
    }
  ) => invoke<number>("export_multi_page_pdf", { tabIds, path, options }),
  copyTabToClipboard: (id: string) => invoke<void>("copy_tab_to_clipboard", { id }),
  pinTab: (id: string) => invoke<PinState>("pin_tab", { id }),

  // Tools & Pin
  openToolWindow: (tool: string) => invoke<void>("open_tool_window", { tool }),
  closeWindowByLabel: (label: string) => invoke<void>("close_window_by_label", { label }),
  sampleCursorPatch: (radius: number) =>
    invoke<CursorPatchResponse>("sample_cursor_patch", { radius }),
  convertColor: (r: number, g: number, b: number) => invoke<ColorFormats>("convert_color", { r, g, b }),
  addColorHistory: (hex: string) => invoke<string[]>("add_color_history", { hex }),
  copyTextToClipboard: (text: string) => invoke<void>("copy_text_to_clipboard", { text }),
  getPinState: (pinId: string) => invoke<PinState>("get_pin_state", { pinId }),
  updatePinWindow: (
    pinId: string,
    patch: {
      opacity?: number;
      scale?: number;
      clickThrough?: boolean;
      alwaysOnTop?: boolean;
      border?: boolean;
    }
  ) =>
    invoke<PinState>("update_pin_window", {
      pinId,
      opacity: patch.opacity ?? null,
      scale: patch.scale ?? null,
      clickThrough: patch.clickThrough ?? null,
      alwaysOnTop: patch.alwaysOnTop ?? null,
      border: patch.border ?? null,
    }),
  closePin: (pinId: string) => invoke<void>("close_pin", { pinId }),
  openEditorWindow: () => invoke<void>("open_editor_window"),
  captureScreenDrawComposite: (overlayPngB64: string) =>
    invoke<void>("capture_screen_draw_composite", { overlayPngB64 }),

  // Recorder & Video Editor
  getFfmpegStatus: () => invoke<FfmpegStatus>("get_ffmpeg_status"),
  listAudioDevices: () => invoke<AudioDeviceInfo[]>("list_audio_devices"),
  startRecording: (config: RecordingConfig) => invoke<RecordingStats>("start_recording", { config }),
  pauseRecording: () => invoke<RecordingStats>("pause_recording"),
  resumeRecording: () => invoke<RecordingStats>("resume_recording"),
  stopRecording: () => invoke<RecordingStats>("stop_recording"),
  getRecordingStatus: () => invoke<RecordingStats>("get_recording_status"),
  openVideoEditor: (path?: string) => invoke<void>("open_video_editor", { path: path ?? null }),
  takePendingVideoPath: () => invoke<string | null>("take_pending_video_path"),
  probeVideo: (path: string) => invoke<VideoProbeInfo>("probe_video", { path }),
  exportEditedVideo: (request: VideoEditRequest) =>
    invoke<string>("export_edited_video", { request }),
  extractVideoFrame: (path: string, timestampSec: number) =>
    invoke<string>("extract_video_frame", { path, timestampSec }),

  // OCR
  ocrListLanguages: () => invoke<string[]>("ocr_list_languages"),
  ocrRecognizeTab: (tabId: string, cropRect?: Rect, language?: string) =>
    invoke<OcrResult>("ocr_recognize_tab", {
      tabId,
      cropRect: cropRect ?? null,
      language: language ?? null,
    }),
  ocrRecognizeRegion: (rect: Rect, language?: string) =>
    invoke<OcrResult>("ocr_recognize_region", { rect, language: language ?? null }),
  takePendingOcrResult: () => invoke<OcrResult | null>("take_pending_ocr_result"),

  // Settings
  getSettings: () => invoke<AppSettings>("get_settings"),
  saveSettings: (settings: AppSettings) => invoke<void>("save_settings", { settings }),
  resetSettings: () => invoke<AppSettings>("reset_settings"),
  getHotkeyStatuses: () => invoke<HotkeyStatus[]>("get_hotkey_statuses"),
  previewFilenameTemplate: (template: string, counter: number, title: string) =>
    invoke<string>("preview_filename_template", { template, counter, title }),
  togglePanelDock: (edge: string | null) => invoke<string | null>("toggle_panel_dock", { edge }),
  syncTrayLocale: (isZh: boolean) => invoke<void>("sync_tray_locale", { isZh }),
  quitApp: () => invoke<void>("quit_app"),
};

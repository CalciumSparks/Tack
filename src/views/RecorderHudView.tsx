import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { Crop, Film, Pause, Play, Square, Video, X } from "lucide-react";
import { tackApi } from "../lib/tauri";
import { startWindowDragOnMouseDown } from "../lib/drag";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import type {
  AudioDeviceInfo,
  AudioSource,
  FfmpegStatus,
  RecordingStats,
  Rect,
  VideoFormat,
} from "../lib/types";

export function RecorderHudView() {
  const { t } = useI18n();
  const { isLight } = useTheme();
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceInfo[]>([]);
  const [format, setFormat] = useState<VideoFormat>("gif");
  const [fps, setFps] = useState(15);
  const [audioSource, setAudioSource] = useState<AudioSource>("none");
  const [audioDevice, setAudioDevice] = useState<string>("");
  const [highlightCursor, setHighlightCursor] = useState(true);
  const [includeCursor, setIncludeCursor] = useState(true);
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, width: 1280, height: 720 });
  const [stats, setStats] = useState<RecordingStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    tackApi.getFfmpegStatus().then((st) => {
      setFfmpeg(st);
      if (st.available) {
        setFormat("mp4");
        setFps(30);
      }
    });
    tackApi.listAudioDevices().then(setAudioDevices).catch(() => {});
    tackApi.getRecordingStatus().then(setStats).catch(() => {});

    const unsubs: (() => void)[] = [];
    listen<Rect>("tack://recorder-region", (e) => {
      setRect(e.payload);
    }).then((u) => unsubs.push(u));
    listen<RecordingStats>("tack://recorder-state", (e) => {
      setStats(e.payload);
    }).then((u) => unsubs.push(u));

    const timer = setInterval(() => {
      tackApi.getRecordingStatus().then(setStats).catch(() => {});
    }, 300);

    return () => {
      clearInterval(timer);
      unsubs.forEach((u) => u());
    };
  }, []);

  const isRecording = stats?.state === "recording" || stats?.state === "paused";

  const start = async () => {
    setError(null);
    const defaultName = `Tack_Record_${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.${format}`;
    const outPath = await saveDialog({
      defaultPath: defaultName,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!outPath) return;

    try {
      const st = await tackApi.startRecording({
        rect,
        output_path: outPath,
        format,
        fps,
        audio_source: audioSource,
        audio_device_name: audioDevice || null,
        cursor_effects: {
          include_cursor: includeCursor,
          highlight_ring: highlightCursor,
          highlight_color: [250, 204, 21, 140],
          highlight_radius: 20,
          click_ripple: true,
          left_click_color: [59, 130, 246, 200],
          right_click_color: [239, 68, 68, 200],
        },
        max_duration_secs: 600,
        ffmpeg_path: null,
        gif_max_width: format === "gif" ? 960 : null,
      });
      setStats(st);
    } catch (e) {
      setError(String(e));
    }
  };

  const elapsed = stats ? (stats.elapsed_ms / 1000).toFixed(1) : "0.0";
  const stateLabel = t.recorder.states[stats?.state ?? "idle"] ?? (stats?.state?.toUpperCase() ?? "IDLE");
  const fieldCls = isLight
    ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)]"
    : "border-slate-600 bg-slate-900 text-slate-100";

  return (
    <div className="flex h-screen w-screen flex-col rounded-2xl border border-[var(--tack-border)] bg-[var(--tack-bg)] text-[var(--tack-text)] shadow-2xl overflow-hidden">
      <div
        data-tauri-drag-region
        onMouseDown={startWindowDragOnMouseDown}
        className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-3 cursor-grab"
      >
        <div className="flex items-center gap-2 text-xs font-semibold pointer-events-none">
          <Video size={14} className={isLight ? "text-rose-500" : "text-rose-400"} />
          <span>{t.recorder.title}</span>
        </div>
        <button
          onClick={() => tackApi.closeWindowByLabel("recorder-hud")}
          className="rounded p-1 text-[var(--tack-muted)] hover:bg-rose-500 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 p-3 text-xs overflow-y-auto">
        {ffmpeg && !ffmpeg.available && (
          <div className={`rounded-lg border px-2.5 py-2 text-[11px] ${
            isLight
              ? "border-amber-400/60 bg-amber-50 text-amber-800"
              : "border-amber-500/40 bg-amber-500/10 text-amber-200"
          }`}>
            {t.recorder.noFfmpeg}
          </div>
        )}

        <div className="flex items-center justify-between rounded-lg border border-[var(--tack-border)] bg-[var(--tack-panel)] px-2.5 py-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.recorder.area}</div>
            <div className="font-mono text-[11px]">
              {rect.width} × {rect.height} @ ({rect.x}, {rect.y})
            </div>
          </div>
          <button
            disabled={isRecording}
            onClick={() => tackApi.startRecorderRegionPick()}
            className="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <Crop size={12} />
            {t.recorder.select}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.recorder.format}</span>
            <select
              disabled={isRecording}
              value={format}
              onChange={(e) => setFormat(e.target.value as VideoFormat)}
              className={`mt-1 w-full rounded-lg border px-2 py-1.5 ${fieldCls}`}
            >
              <option value="gif">{t.recorder.gifBuiltin}</option>
              <option value="mp4">MP4 (H.264)</option>
              <option value="webm">WebM (VP9)</option>
              <option value="mkv">MKV</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.recorder.frameRate}</span>
            <select
              disabled={isRecording}
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className={`mt-1 w-full rounded-lg border px-2 py-1.5 ${fieldCls}`}
            >
              {[10, 12, 15, 24, 30, 60].map((v) => (
                <option key={v} value={v}>
                  {v} FPS
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.recorder.audio}</span>
            <select
              disabled={isRecording}
              value={audioSource}
              onChange={(e) => setAudioSource(e.target.value as AudioSource)}
              className={`mt-1 w-full rounded-lg border px-2 py-1.5 ${fieldCls}`}
            >
              <option value="none">{t.recorder.noAudio}</option>
              <option value="mic">{t.recorder.mic}</option>
              <option value="system">{t.recorder.system}</option>
              <option value="both">{t.recorder.both}</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.recorder.device}</span>
            <select
              disabled={isRecording || audioSource === "none"}
              value={audioDevice}
              onChange={(e) => setAudioDevice(e.target.value)}
              className={`mt-1 w-full rounded-lg border px-2 py-1.5 ${fieldCls}`}
            >
              <option value="">{t.common.default}</option>
              {audioDevices.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-4 px-0.5 text-[11px]">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeCursor}
              onChange={(e) => setIncludeCursor(e.target.checked)}
              className="accent-blue-500"
            />
            {t.recorder.recordCursor}
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={highlightCursor}
              onChange={(e) => setHighlightCursor(e.target.checked)}
              className="accent-blue-500"
            />
            {t.recorder.highlightHalo}
          </label>
        </div>

        {error && (
          <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
            isLight
              ? "border-rose-400/60 bg-rose-50 text-rose-700"
              : "border-rose-500/40 bg-rose-500/15 text-rose-200"
          }`}>
            {error}
          </div>
        )}

        {/* Live Telemetry */}
        <div className="flex items-center justify-between rounded-lg border border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-3 py-2 font-mono text-xs">
          <span className={isRecording ? "text-rose-500 font-semibold" : "text-[var(--tack-muted)]"}>
            {stateLabel}
          </span>
          <span>{elapsed}s · {stats?.frames_captured ?? 0} {t.recorder.frames}</span>
        </div>

        {/* Transport Controls */}
        <div className="flex gap-2">
          {!isRecording ? (
            <button
              onClick={start}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2 font-semibold text-white hover:bg-rose-500 shadow"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white" />
              {t.recorder.start}
            </button>
          ) : (
            <>
              <button
                onClick={() =>
                  stats?.state === "paused" ? tackApi.resumeRecording() : tackApi.pauseRecording()
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-2 font-semibold text-slate-950 hover:bg-amber-400"
              >
                {stats?.state === "paused" ? <Play size={14} /> : <Pause size={14} />}
                {stats?.state === "paused" ? t.recorder.resume : t.recorder.pause}
              </button>
              <button
                onClick={() => tackApi.stopRecording()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2 font-semibold text-white hover:bg-rose-500"
              >
                <Square size={14} />
                {t.recorder.stop}
              </button>
            </>
          )}
        </div>

        {stats?.state === "completed" && stats.output_path && (
          <button
            onClick={() => tackApi.openVideoEditor(stats.output_path!)}
            className={`flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium ${
              isLight
                ? "border-blue-500/40 bg-blue-50 text-blue-700 hover:bg-blue-100"
                : "border-blue-500/50 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25"
            }`}
          >
            <Film size={13} />
            {t.recorder.openEditor}
          </button>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Camera, Film, FolderOpen, Save } from "lucide-react";
import { formatBytes, tackApi } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import type { VideoFormat, VideoProbeInfo } from "../lib/types";

export function VideoEditorView() {
  const { t } = useI18n();
  const { isLight } = useTheme();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [path, setPath] = useState<string>("");
  const [probe, setProbe] = useState<VideoProbeInfo | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(10);
  const [speed, setSpeed] = useState(1);
  const [resizeWidth, setResizeWidth] = useState<string>("");
  const [watermark, setWatermark] = useState("");
  const [outFormat, setOutFormat] = useState<VideoFormat>("mp4");
  const [gifFps, setGifFps] = useState(12);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const loadVideo = async (p: string) => {
    setPath(p);
    setStatus(t.video.statusProbing);
    try {
      const info = await tackApi.probeVideo(p);
      setProbe(info);
      setTrimStart(0);
      setTrimEnd(Number(info.duration_sec.toFixed(2)) || 10);
      setStatus(`${info.width}×${info.height} · ${info.codec} · ${formatBytes(info.file_size_bytes)}`);
    } catch (e) {
      setStatus(String(e));
    }
  };

  useEffect(() => {
    tackApi.takePendingVideoPath().then((p) => {
      if (p) loadVideo(p);
    });
    const unsub = listen<string>("tack://video-open", (e) => loadVideo(e.payload));
    return () => {
      unsub.then((u) => u());
    };
  }, []);

  const pickVideo = async () => {
    const p = await openDialog({
      multiple: false,
      filters: [{ name: "Video", extensions: ["mp4", "webm", "mkv", "mov", "avi", "gif"] }],
    });
    if (typeof p === "string") loadVideo(p);
  };

  const extractFrame = async () => {
    if (!path) return;
    const cur = videoRef.current?.currentTime ?? trimStart;
    setStatus(`${t.video.statusProbing} (${cur.toFixed(2)}s)`);
    try {
      await tackApi.extractVideoFrame(path, cur);
      setStatus(t.video.statusFrameSent);
    } catch (e) {
      setStatus(String(e));
    }
  };

  const exportVideo = async () => {
    if (!path) return;
    const out = await saveDialog({
      defaultPath: `Tack_Edited.${outFormat}`,
      filters: [{ name: outFormat.toUpperCase(), extensions: [outFormat] }],
    });
    if (!out) return;
    setBusy(true);
    setStatus(t.video.statusExporting);
    try {
      await tackApi.exportEditedVideo({
        input_path: path,
        output_path: out,
        output_format: outFormat,
        trim_start_sec: trimStart,
        trim_end_sec: trimEnd > trimStart ? trimEnd : null,
        cut_segments: [],
        crop: null,
        resize_width: resizeWidth ? Number(resizeWidth) : null,
        speed,
        watermark_text: watermark.trim() || null,
        gif_fps: outFormat === "gif" ? gifFps : null,
        ffmpeg_path: null,
      });
      setStatus(`Saved: ${out}`);
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  };

  const maxDur = probe?.duration_sec ?? Math.max(trimEnd, 10);
  const inputCls = isLight
    ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)]"
    : "border-slate-600 bg-slate-900 text-slate-100";

  return (
    <div className="flex h-screen w-screen flex-col bg-[var(--tack-bg)] text-[var(--tack-text)]">
      <div className="flex h-11 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-3">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Film size={15} className={isLight ? "text-blue-600" : "text-sky-400"} />
          <span>{t.video.title}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={pickVideo}
            className={`flex items-center gap-1 rounded-md px-2.5 py-1 ${
              isLight ? "border border-[var(--tack-border)] bg-[var(--tack-panel-2)] hover:bg-slate-200" : "bg-slate-700 hover:bg-slate-600"
            }`}
          >
            <FolderOpen size={13} />
            {t.video.openVideo}
          </button>
          <button
            disabled={!path}
            onClick={extractFrame}
            className="flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            <Camera size={13} />
            {t.video.frameToEditor}
          </button>
          <button
            disabled={!path || busy}
            onClick={exportVideo}
            className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <Save size={13} />
            {busy ? t.video.exporting : t.video.export}
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div className={`flex flex-1 flex-col items-center justify-center p-4 ${isLight ? "bg-slate-900/10" : "bg-black/50"}`}>
          {path ? (
            <video
              ref={videoRef}
              src={convertFileSrc(path)}
              controls
              className="max-h-full max-w-full rounded-lg border border-[var(--tack-border)] shadow-2xl"
            />
          ) : (
            <div className="text-center text-[var(--tack-muted)]">
              <Film size={36} className="mx-auto mb-2 opacity-40" />
              <div className="text-sm font-medium">{t.video.noVideoTitle}</div>
              <div className="text-xs opacity-70">{t.video.noVideoDesc}</div>
            </div>
          )}
        </div>

        <div className="w-72 border-l border-[var(--tack-border)] bg-[var(--tack-panel)] p-3 text-xs space-y-3 overflow-y-auto">
          <div className="rounded-xl border border-[var(--tack-border)] bg-[var(--tack-panel-2)] p-2.5 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--tack-muted)]">{t.video.trimRange}</div>
            <label className="block">
              <div className="flex justify-between text-[11px]">
                <span>{t.video.start}</span>
                <span className="font-mono">{trimStart.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={maxDur}
                step={0.1}
                value={trimStart}
                onChange={(e) => setTrimStart(Math.min(Number(e.target.value), trimEnd))}
                className="w-full accent-blue-500"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px]">
                <span>{t.video.end}</span>
                <span className="font-mono">{trimEnd.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={maxDur}
                step={0.1}
                value={trimEnd}
                onChange={(e) => setTrimEnd(Math.max(Number(e.target.value), trimStart))}
                className="w-full accent-blue-500"
              />
            </label>
          </div>

          <div className="rounded-xl border border-[var(--tack-border)] bg-[var(--tack-panel-2)] p-2.5 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--tack-muted)]">{t.video.exportOptions}</div>
            <label className="block">
              <span className="text-[var(--tack-muted)]">{t.video.outputFormat}</span>
              <select
                value={outFormat}
                onChange={(e) => setOutFormat(e.target.value as VideoFormat)}
                className={`mt-1 w-full rounded border px-2 py-1 ${inputCls}`}
              >
                <option value="mp4">MP4 (H.264)</option>
                <option value="webm">WebM (VP9)</option>
                <option value="gif">GIF</option>
                <option value="mkv">MKV</option>
              </select>
            </label>
            {outFormat === "gif" && (
              <label className="block">
                <span className="text-[var(--tack-muted)]">{t.video.gifFps}</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={gifFps}
                  onChange={(e) => setGifFps(Number(e.target.value))}
                  className={`mt-1 w-full rounded border px-2 py-1 ${inputCls}`}
                />
              </label>
            )}
            <label className="block">
              <span className="text-[var(--tack-muted)]">{t.video.speed}</span>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className={`mt-1 w-full rounded border px-2 py-1 ${inputCls}`}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}×
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--tack-muted)]">{t.video.resizeWidth}</span>
              <input
                type="number"
                placeholder={t.video.keepOriginal}
                value={resizeWidth}
                onChange={(e) => setResizeWidth(e.target.value)}
                className={`mt-1 w-full rounded border px-2 py-1 ${inputCls}`}
              />
            </label>
            <label className="block">
              <span className="text-[var(--tack-muted)]">{t.video.watermark}</span>
              <input
                value={watermark}
                onChange={(e) => setWatermark(e.target.value)}
                placeholder={t.video.watermarkPlaceholder}
                className={`mt-1 w-full rounded border px-2 py-1 ${inputCls}`}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="flex h-7 items-center border-t border-[var(--tack-border)] bg-[var(--tack-bg)] px-3 text-[11px] text-[var(--tack-muted)]">
        {status || t.video.statusInit}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Camera, Film, FolderOpen, Save } from "lucide-react";
import { formatBytes, tackApi } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import type { VideoFormat, VideoProbeInfo } from "../lib/types";

export function VideoEditorView() {
  const { t } = useI18n();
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
    setStatus("Probing video...");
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
    const t = videoRef.current?.currentTime ?? trimStart;
    setStatus(`Extracting frame at ${t.toFixed(2)}s...`);
    try {
      await tackApi.extractVideoFrame(path, t);
      setStatus("Frame sent to Tack Editor!");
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
    setStatus("Exporting via FFmpeg...");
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

  return (
    <div className="flex h-screen w-screen flex-col bg-[#141822] text-slate-100">
      <div className="flex h-11 items-center justify-between border-b border-slate-700/80 bg-[#1a1f2e] px-3">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Film size={15} className="text-sky-400" />
          <span>{t.video.title}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={pickVideo}
            className="flex items-center gap-1 rounded-md bg-slate-700 px-2.5 py-1 hover:bg-slate-600"
          >
            <FolderOpen size={13} />
            {t.video.openVideo}
          </button>
          <button
            disabled={!path}
            onClick={extractFrame}
            className="flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 hover:bg-indigo-500 disabled:opacity-40"
          >
            <Camera size={13} />
            {t.video.frameToEditor}
          </button>
          <button
            disabled={!path || busy}
            onClick={exportVideo}
            className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1 font-medium hover:bg-blue-500 disabled:opacity-40"
          >
            <Save size={13} />
            {busy ? t.video.exporting : t.video.export}
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div className="flex flex-1 flex-col items-center justify-center bg-black/50 p-4">
          {path ? (
            <video
              ref={videoRef}
              src={convertFileSrc(path)}
              controls
              className="max-h-full max-w-full rounded-lg border border-slate-700 shadow-2xl"
            />
          ) : (
            <div className="text-center text-slate-400">
              <Film size={36} className="mx-auto mb-2 opacity-40" />
              <div className="text-sm font-medium">{t.video.noVideoTitle}</div>
              <div className="text-xs opacity-70">{t.video.noVideoDesc}</div>
            </div>
          )}
        </div>

        <div className="w-72 border-l border-slate-700/80 bg-[#181d2b] p-3 text-xs space-y-3 overflow-y-auto">
          <div className="rounded-xl border border-slate-700 bg-[#1f2638] p-2.5 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{t.video.trimRange}</div>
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

          <div className="rounded-xl border border-slate-700 bg-[#1f2638] p-2.5 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{t.video.exportOptions}</div>
            <label className="block">
              <span className="text-slate-400">{t.video.outputFormat}</span>
              <select
                value={outFormat}
                onChange={(e) => setOutFormat(e.target.value as VideoFormat)}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
              >
                <option value="mp4">MP4 (H.264)</option>
                <option value="webm">WebM (VP9)</option>
                <option value="gif">GIF</option>
                <option value="mkv">MKV</option>
              </select>
            </label>
            {outFormat === "gif" && (
              <label className="block">
                <span className="text-slate-400">{t.video.gifFps}</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={gifFps}
                  onChange={(e) => setGifFps(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
                />
              </label>
            )}
            <label className="block">
              <span className="text-slate-400">{t.video.speed}</span>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}×
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-slate-400">{t.video.resizeWidth}</span>
              <input
                type="number"
                placeholder={t.video.keepOriginal}
                value={resizeWidth}
                onChange={(e) => setResizeWidth(e.target.value)}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">{t.video.watermark}</span>
              <input
                value={watermark}
                onChange={(e) => setWatermark(e.target.value)}
                placeholder={t.video.watermarkPlaceholder}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
              />
            </label>
          </div>
        </div>
      </div>

      <div className="flex h-7 items-center border-t border-slate-800 bg-[#141822] px-3 text-[11px] text-slate-400">
        {status || t.video.statusInit}
      </div>
    </div>
  );
}

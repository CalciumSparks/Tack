import { useEffect, useRef, useState } from "react";
import { Circle, Copy, Grid, Lock, Search, Square, Unlock, X } from "lucide-react";
import { tackApi } from "../../lib/tauri";
import { startWindowDragOnMouseDown } from "../../lib/drag";
import { useI18n } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";
import type { CursorPatchResponse } from "../../lib/types";

const VIEW_SIZE = 220;

export function MagnifierView() {
  const { t } = useI18n();
  const { isLight } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [patch, setPatch] = useState<CursorPatchResponse | null>(null);
  const [zoom, setZoom] = useState(8);
  const [circle, setCircle] = useState(false);
  const [grid, setGrid] = useState(true);
  const [frozen, setFrozen] = useState(false);
  const frozenRef = useRef(false);
  frozenRef.current = frozen;

  useEffect(() => {
    const id = setInterval(() => {
      if (frozenRef.current) return;
      tackApi.sampleCursorPatch(18).then(setPatch).catch(() => {});
    }, 65);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        setFrozen((f) => !f);
      } else if (e.key === "Escape") {
        tackApi.closeWindowByLabel("tool-magnifier");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !patch) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(VIEW_SIZE * dpr);
    const targetH = Math.round(VIEW_SIZE * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, VIEW_SIZE, VIEW_SIZE);

      // Keep odd number of source pixels centered cleanly
      const rawSpan = Math.max(5, Math.floor(VIEW_SIZE / zoom));
      const span = rawSpan % 2 === 0 ? rawSpan + 1 : rawSpan;
      const cell = VIEW_SIZE / span;
      const cx = Math.floor(img.naturalWidth / 2);
      const cy = Math.floor(img.naturalHeight / 2);
      const sx = cx - Math.floor(span / 2);
      const sy = cy - Math.floor(span / 2);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, sx, sy, span, span, 0, 0, VIEW_SIZE, VIEW_SIZE);

      if (grid && cell >= 5) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let i = 1; i < span; i++) {
          const p = i * cell;
          ctx.moveTo(p, 0);
          ctx.lineTo(p, VIEW_SIZE);
          ctx.moveTo(0, p);
          ctx.lineTo(VIEW_SIZE, p);
        }
        ctx.stroke();
      }

      // Exact 1-source-pixel centered amber reticle
      const mid = Math.floor(span / 2);
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(mid * cell, mid * cell, cell, cell);
    };
    img.src = `data:image/png;base64,${patch.png_base64}`;
    return () => {
      cancelled = true;
    };
  }, [patch, zoom, grid]);

  const btnCls = isLight
    ? "bg-[var(--tack-panel-2)] text-[var(--tack-text)] hover:bg-slate-300/70"
    : "bg-slate-700 text-slate-100 hover:bg-slate-600";

  return (
    <div
      onWheel={(e) => setZoom((z) => Math.max(2, Math.min(20, z + (e.deltaY < 0 ? 1 : -1))))}
      className="flex h-screen w-screen flex-col rounded-2xl border border-[var(--tack-border)] bg-[var(--tack-bg)] text-[var(--tack-text)] shadow-2xl overflow-hidden"
    >
      <div
        data-tauri-drag-region
        onMouseDown={startWindowDragOnMouseDown}
        className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-2.5 cursor-grab text-xs"
      >
        <div className="flex items-center gap-1.5 font-semibold pointer-events-none">
          <Search size={13} className={isLight ? "text-blue-600" : "text-sky-400"} />
          <span>{t.tools.magnifier} ({zoom}×)</span>
        </div>
        <button
          onClick={() => tackApi.closeWindowByLabel("tool-magnifier")}
          className="rounded p-0.5 text-[var(--tack-muted)] hover:bg-rose-500 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className={`relative flex flex-1 items-center justify-center overflow-hidden ${isLight ? "bg-slate-900/90" : "bg-black"}`}>
        <div
          className={`relative overflow-hidden border border-sky-400/70 ${circle ? "rounded-full" : "rounded-lg"}`}
          style={{ width: VIEW_SIZE, height: VIEW_SIZE }}
        >
          <canvas ref={canvasRef} style={{ width: VIEW_SIZE, height: VIEW_SIZE }} className="block" />
        </div>
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-[var(--tack-border)] bg-[var(--tack-panel)] p-2 text-[11px]">
        <div className="flex items-center justify-between font-mono">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded border border-[var(--tack-border)]"
              style={{ background: patch?.center_color.hex ?? "#000" }}
            />
            <span>{patch?.center_color.hex_upper ?? "—"}</span>
          </div>
          <span className="text-[var(--tack-muted)]">
            ({patch?.cursor_x ?? 0}, {patch?.cursor_y ?? 0})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setFrozen((v) => !v)}
            className={`flex flex-1 items-center justify-center gap-1 rounded py-1 ${frozen ? "bg-amber-500 text-black font-semibold" : btnCls}`}
          >
            {frozen ? <Lock size={11} /> : <Unlock size={11} />}
            {frozen ? t.tools.frozen : t.tools.live}
          </button>
          <button onClick={() => setCircle((v) => !v)} className={`rounded p-1.5 ${btnCls}`} title={t.tools.shape}>
            {circle ? <Square size={11} /> : <Circle size={11} />}
          </button>
          <button
            onClick={() => setGrid((v) => !v)}
            className={`rounded p-1.5 ${grid ? "bg-blue-600 text-white" : btnCls}`}
            title={t.tools.pixelGrid}
          >
            <Grid size={11} />
          </button>
          <button
            onClick={() => patch && tackApi.copyTextToClipboard(patch.center_color.hex_upper)}
            className={`rounded p-1.5 ${btnCls}`}
            title={t.tools.copyHex}
          >
            <Copy size={11} />
          </button>
        </div>
      </div>
    </div>
  );
}

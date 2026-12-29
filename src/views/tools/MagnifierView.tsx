import { useEffect, useRef, useState } from "react";
import { Circle, Copy, Grid, Lock, Search, Square, Unlock, X } from "lucide-react";
import { tackApi } from "../../lib/tauri";
import { startWindowDragOnMouseDown } from "../../lib/drag";
import { useI18n } from "../../lib/i18n";
import type { CursorPatchResponse } from "../../lib/types";

export function MagnifierView() {
  const { t } = useI18n();
  const [patch, setPatch] = useState<CursorPatchResponse | null>(null);
  const [zoom, setZoom] = useState(6);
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

  return (
    <div
      onWheel={(e) => setZoom((z) => Math.max(2, Math.min(14, z + (e.deltaY < 0 ? 1 : -1))))}
      className="flex h-screen w-screen flex-col rounded-2xl border border-slate-600/80 bg-[#171c28]/95 text-slate-100 shadow-2xl overflow-hidden"
    >
      <div
        data-tauri-drag-region
        onMouseDown={startWindowDragOnMouseDown}
        className="flex h-8 items-center justify-between border-b border-slate-700 bg-[#1e2536] px-2.5 cursor-grab text-xs"
      >
        <div className="flex items-center gap-1.5 font-semibold pointer-events-none">
          <Search size={13} className="text-sky-400" />
          <span>{t.tools.magnifier} ({zoom}×)</span>
        </div>
        <button
          onClick={() => tackApi.closeWindowByLabel("tool-magnifier")}
          className="rounded p-0.5 text-slate-400 hover:bg-rose-500 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center bg-black overflow-hidden">
        {patch && (
          <div className={`relative h-[220px] w-[220px] overflow-hidden border border-sky-400/70 ${circle ? "rounded-full" : "rounded-lg"}`}>
            <img
              src={`data:image/png;base64,${patch.png_base64}`}
              alt="magnified"
              className="h-full w-full"
              style={{
                imageRendering: "pixelated",
                transform: `scale(${zoom / 4})`,
              }}
            />
            {grid && (
              <div
                className="pointer-events-none absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
                  backgroundSize: `${Math.max(4, zoom * 1.5)}px ${Math.max(4, zoom * 1.5)}px`,
                }}
              />
            )}
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 border border-amber-400" />
          </div>
        )}
      </div>

      <div className="space-y-1.5 border-t border-slate-700 bg-[#1a2030] p-2 text-[11px]">
        <div className="flex items-center justify-between font-mono">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded border border-white/40"
              style={{ background: patch?.center_color.hex ?? "#000" }}
            />
            <span>{patch?.center_color.hex_upper ?? "—"}</span>
          </div>
          <span className="text-slate-400">
            ({patch?.cursor_x ?? 0}, {patch?.cursor_y ?? 0})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setFrozen((v) => !v)}
            className={`flex flex-1 items-center justify-center gap-1 rounded py-1 ${frozen ? "bg-amber-500 text-black font-semibold" : "bg-slate-700 hover:bg-slate-600"}`}
          >
            {frozen ? <Lock size={11} /> : <Unlock size={11} />}
            {frozen ? t.tools.frozen : t.tools.live}
          </button>
          <button onClick={() => setCircle((v) => !v)} className="rounded bg-slate-700 p-1.5 hover:bg-slate-600" title={t.tools.shape}>
            {circle ? <Square size={11} /> : <Circle size={11} />}
          </button>
          <button onClick={() => setGrid((v) => !v)} className={`rounded p-1.5 ${grid ? "bg-blue-600" : "bg-slate-700"}`} title={t.tools.pixelGrid}>
            <Grid size={11} />
          </button>
          <button
            onClick={() => patch && tackApi.copyTextToClipboard(patch.center_color.hex_upper)}
            className="rounded bg-slate-700 p-1.5 hover:bg-slate-600"
            title={t.tools.copyHex}
          >
            <Copy size={11} />
          </button>
        </div>
      </div>
    </div>
  );
}

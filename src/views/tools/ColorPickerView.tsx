import { useEffect, useRef, useState } from "react";
import { Check, Copy, Pipette, X } from "lucide-react";
import { tackApi } from "../../lib/tauri";
import { startWindowDragOnMouseDown } from "../../lib/drag";
import { useI18n } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";
import type { ColorFormats, CursorPatchResponse } from "../../lib/types";

export function ColorPickerView() {
  const { t } = useI18n();
  const { isLight } = useTheme();
  const [live, setLive] = useState<CursorPatchResponse | null>(null);
  const [picked, setPicked] = useState<ColorFormats | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [locked, setLocked] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const lockedRef = useRef(false);
  lockedRef.current = locked;

  useEffect(() => {
    tackApi.getSettings().then((s) => setHistory(s.color_history)).catch(() => {});
    const id = setInterval(() => {
      if (lockedRef.current) return;
      tackApi.sampleCursorPatch(12).then(setLive).catch(() => {});
    }, 70);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        setLocked((v) => !v);
      } else if (e.key === "Escape") {
        tackApi.closeWindowByLabel("tool-colorpicker");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const current = picked ?? live?.center_color ?? null;

  const pickCurrent = async () => {
    if (!live) return;
    setPicked(live.center_color);
    setLocked(true);
    const nextHist = await tackApi.addColorHistory(live.center_color.hex);
    setHistory(nextHist);
  };

  const copyVal = (key: string, val: string) => {
    tackApi.copyTextToClipboard(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1200);
  };

  return (
    <div className="flex h-screen w-screen flex-col rounded-2xl border border-[var(--tack-border)] bg-[var(--tack-bg)] text-[var(--tack-text)] shadow-2xl overflow-hidden">
      <div
        data-tauri-drag-region
        onMouseDown={startWindowDragOnMouseDown}
        className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-3 cursor-grab text-xs"
      >
        <div className="flex items-center gap-1.5 font-semibold pointer-events-none">
          <Pipette size={14} className={isLight ? "text-amber-600" : "text-amber-400"} />
          <span>{t.tools.colorPicker}</span>
        </div>
        <button
          onClick={() => tackApi.closeWindowByLabel("tool-colorpicker")}
          className="rounded p-1 text-[var(--tack-muted)] hover:bg-rose-500 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-sky-400/70 bg-black">
            {live && (
              <img
                src={`data:image/png;base64,${live.png_base64}`}
                alt="loupe"
                className="h-full w-full"
                style={{ imageRendering: "pixelated" }}
              />
            )}
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border border-amber-400" />
          </div>

          <div className="flex-1 space-y-2">
            <div
              className="h-10 w-full rounded-lg border border-[var(--tack-border)] shadow-inner"
              style={{ backgroundColor: current?.hex ?? "#000000" }}
            />
            <button
              onClick={() => (locked ? setLocked(false) : pickCurrent())}
              className={`w-full rounded-md py-1 text-[11px] font-semibold ${
                locked ? "bg-blue-600 text-white" : "bg-amber-500 text-slate-950"
              }`}
            >
              {locked ? t.tools.resumeSample : t.tools.pickColor}
            </button>
          </div>
        </div>

        {current && (
          <>
            <div className="space-y-1">
              {(
                [
                  ["HEX", current.hex_upper],
                  ["RGB", current.rgb],
                  ["RGBA", current.rgba],
                  ["HSL", current.hsl],
                  ["HSV", current.hsv],
                  ["CMYK", current.cmyk],
                  ["DEC", String(current.decimal)],
                ] as const
              ).map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => copyVal(k, v)}
                  className="flex w-full items-center justify-between rounded-md border border-[var(--tack-border)] bg-[var(--tack-panel)] px-2.5 py-1.5 font-mono text-[11px] hover:border-blue-500/60"
                >
                  <span className="text-[var(--tack-muted)]">{k}</span>
                  <span className="flex items-center gap-1.5">
                    {v}
                    {copiedKey === k ? <Check size={12} className="text-emerald-500" /> : <Copy size={11} className="opacity-50" />}
                  </span>
                </button>
              ))}
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[10px] text-[var(--tack-muted)]">
                <span>{t.tools.shadesTints}</span>
                <span>vs W: {current.contrast_on_white.toFixed(1)} · B: {current.contrast_on_black.toFixed(1)}</span>
              </div>
              <div className="grid grid-cols-9 gap-0.5 overflow-hidden rounded-md border border-[var(--tack-border)]/50">
                {current.shades.map((sh) => (
                  <button
                    key={sh}
                    title={sh}
                    onClick={() => copyVal(sh, sh)}
                    className="h-6 hover:scale-110 transition"
                    style={{ backgroundColor: sh }}
                  />
                ))}
              </div>
            </div>
          </>
        )}

        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-[var(--tack-muted)]">{t.tools.history}</div>
          <div className="flex flex-wrap gap-1.5">
            {history.map((hex) => (
              <button
                key={hex}
                title={hex}
                onClick={async () => {
                  const r = parseInt(hex.slice(1, 3), 16);
                  const g = parseInt(hex.slice(3, 5), 16);
                  const b = parseInt(hex.slice(5, 7), 16);
                  const conv = await tackApi.convertColor(r, g, b);
                  setPicked(conv);
                  setLocked(true);
                  copyVal(hex, conv.hex_upper);
                }}
                className="h-6 w-6 rounded-md border border-[var(--tack-border)] hover:scale-110 transition"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

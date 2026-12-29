import { useEffect, useState } from "react";
import { tackApi } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";

export function CrosshairView() {
  const { t } = useI18n();
  const [pt, setPt] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") tackApi.closeWindowByLabel("tool-crosshair");
      if (e.key.toLowerCase() === "r") setAnchor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dx = anchor ? pt.x - anchor.x : 0;
  const dy = anchor ? pt.y - anchor.y : 0;
  const dist = anchor ? Math.hypot(dx, dy) : 0;
  const deg = anchor ? ((Math.atan2(-dy, dx) * 180) / Math.PI).toFixed(1) : "0.0";

  return (
    <div
      className="relative h-screen w-screen cursor-crosshair overflow-hidden bg-transparent select-none"
      onMouseMove={(e) => setPt({ x: e.clientX, y: e.clientY })}
      onClick={(e) => setAnchor({ x: e.clientX, y: e.clientY })}
      onContextMenu={(e) => {
        e.preventDefault();
        tackApi.closeWindowByLabel("tool-crosshair");
      }}
    >
      <div style={{ left: pt.x }} className="pointer-events-none absolute inset-y-0 w-px bg-cyan-400/90 shadow" />
      <div style={{ top: pt.y }} className="pointer-events-none absolute inset-x-0 h-px bg-cyan-400/90 shadow" />

      {anchor && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          <line x1={anchor.x} y1={anchor.y} x2={pt.x} y2={pt.y} stroke="#facc15" strokeWidth="1.5" strokeDasharray="5 4" />
          <circle cx={anchor.x} cy={anchor.y} r="4" fill="#facc15" />
        </svg>
      )}

      <div
        style={{
          left: Math.min(window.innerWidth - 220, pt.x + 16),
          top: Math.min(window.innerHeight - 68, pt.y + 16),
        }}
        className="pointer-events-none absolute rounded-lg border border-cyan-400/60 bg-slate-900/90 px-2.5 py-1.5 font-mono text-[11px] text-white shadow-xl"
      >
        <div>X: {Math.round(pt.x)}  Y: {Math.round(pt.y)}</div>
        {anchor ? (
          <div className="text-amber-300">
            Δ({Math.round(dx)}, {Math.round(dy)}) · D={dist.toFixed(1)}px · {deg}°
          </div>
        ) : (
          <div className="text-[10px] text-slate-400">{t.tools.crosshairHint}</div>
        )}
      </div>
    </div>
  );
}

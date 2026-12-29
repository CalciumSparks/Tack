import { useEffect, useState } from "react";
import { tackApi } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";

export function FocusView() {
  const { t } = useI18n();
  const [pt, setPt] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const [mode, setMode] = useState<"band" | "spotlight">("band");
  const [size, setSize] = useState(140);
  const [opacity, setOpacity] = useState(0.65);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") tackApi.closeWindowByLabel("tool-focus");
      if (e.key.toLowerCase() === "m") setMode((m) => (m === "band" ? "spotlight" : "band"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="relative h-screen w-screen overflow-hidden cursor-none select-none"
      onMouseMove={(e) => setPt({ x: e.clientX, y: e.clientY })}
      onWheel={(e) => {
        if (e.ctrlKey) {
          setOpacity((o) => Math.max(0.15, Math.min(0.92, o + (e.deltaY < 0 ? 0.06 : -0.06))));
        } else {
          setSize((s) => Math.max(40, Math.min(500, s + (e.deltaY < 0 ? 16 : -16))));
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        tackApi.closeWindowByLabel("tool-focus");
      }}
    >
      <svg className="h-full w-full">
        <defs>
          <mask id="focus-mask">
            <rect width="100%" height="100%" fill="white" />
            {mode === "band" ? (
              <rect x="0" y={pt.y - size / 2} width="100%" height={size} fill="black" />
            ) : (
              <circle cx={pt.x} cy={pt.y} r={size / 2} fill="black" />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill={`rgba(5, 8, 16, ${opacity})`} mask="url(#focus-mask)" />
      </svg>

      <div className="pointer-events-none fixed left-1/2 top-4 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-1 text-[11px] text-slate-200 border border-slate-700">
        {mode === "band" ? t.tools.focusBand : t.tools.focusSpot} · {t.tools.focusHint}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { Compass, RotateCw, X } from "lucide-react";
import { tackApi } from "../../lib/tauri";
import { startWindowDragOnMouseDown } from "../../lib/drag";
import { useI18n } from "../../lib/i18n";

type Unit = "px" | "cm" | "in";

export function RulerView() {
  const { t } = useI18n();
  const [vertical, setVertical] = useState(false);
  const [protractor, setProtractor] = useState(false);
  const [angleDeg, setAngleDeg] = useState(45);
  const [draggingRay, setDraggingRay] = useState(false);
  const [unit, setUnit] = useState<Unit>("px");
  const [opacity, setOpacity] = useState(0.92);
  const [markers, setMarkers] = useState<number[]>([]);
  const [length, setLength] = useState(640);

  useEffect(() => {
    const onResize = () => {
      setLength(vertical ? window.innerHeight : window.innerWidth);
    };
    onResize();
    window.addEventListener("resize", onResize);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") tackApi.closeWindowByLabel("tool-ruler");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [vertical]);

  const toggleOrientation = async () => {
    if (protractor) {
      setProtractor(false);
      setVertical(false);
      await getCurrentWindow().setSize(new LogicalSize(640, 128));
      return;
    }
    const next = !vertical;
    setVertical(next);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const nw = Math.max(128, Math.round(h));
    const nh = Math.max(128, Math.round(w));
    await getCurrentWindow().setSize(new LogicalSize(nw, nh));
  };

  const toggleProtractor = async () => {
    const next = !protractor;
    setProtractor(next);
    setVertical(false);
    if (next) {
      await getCurrentWindow().setSize(new LogicalSize(360, 220));
    } else {
      await getCurrentWindow().setSize(new LogicalSize(640, 128));
    }
  };

  const updateAngleFromPointer = (clientX: number, clientY: number) => {
    const cx = 180;
    const cy = 182;
    const dx = clientX - cx;
    const dy = cy - clientY;
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    setAngleDeg(Math.max(0, Math.min(180, deg)));
  };

  const dpi = 96 * (window.devicePixelRatio || 1);
  const formatUnit = (px: number) => {
    if (unit === "px") return `${px}`;
    if (unit === "in") return (px / dpi).toFixed(2);
    return ((px / dpi) * 2.54).toFixed(1);
  };

  if (protractor) {
    const cx = 180;
    const cy = 182;
    const r = 152;
    const rad = (angleDeg * Math.PI) / 180;
    const rx = cx + r * Math.cos(rad);
    const ry = cy - r * Math.sin(rad);
    const degreeTicks = Array.from({ length: 37 }, (_, i) => i * 5);

    return (
      <div
        style={{ opacity }}
        className="relative h-screen w-screen overflow-hidden rounded-xl border border-amber-400/70 bg-[#1a1f2c]/90 text-amber-100 select-none shadow-2xl"
        onMouseDown={(e) => {
          setDraggingRay(true);
          updateAngleFromPointer(e.clientX, e.clientY);
        }}
        onMouseMove={(e) => draggingRay && updateAngleFromPointer(e.clientX, e.clientY)}
        onMouseUp={() => setDraggingRay(false)}
        onMouseLeave={() => setDraggingRay(false)}
      >
        <svg className="h-full w-full">
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy} Z`}
            fill="rgba(245, 158, 11, 0.08)"
            stroke="rgba(251, 191, 36, 0.8)"
            strokeWidth="1.5"
          />
          {degreeTicks.map((deg) => {
            const a = (deg * Math.PI) / 180;
            const major = deg % 30 === 0;
            const mid = deg % 15 === 0;
            const inner = r - (major ? 16 : mid ? 11 : 6);
            return (
              <g key={deg}>
                <line
                  x1={cx + inner * Math.cos(a)}
                  y1={cy - inner * Math.sin(a)}
                  x2={cx + r * Math.cos(a)}
                  y2={cy - r * Math.sin(a)}
                  stroke="rgba(253, 224, 71, 0.85)"
                  strokeWidth={major ? 1.5 : 0.8}
                />
                {major && (
                  <text
                    x={cx + (r - 28) * Math.cos(a)}
                    y={
                      deg === 0 || deg === 180
                        ? cy - 8
                        : cy - (r - 28) * Math.sin(a) + 3
                    }
                    textAnchor="middle"
                    fill="#fde68a"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                  >
                    {deg}°
                  </text>
                )}
              </g>
            );
          })}
          {/* Measured angle arc */}
          <path
            d={`M ${cx + 42} ${cy} A 42 42 0 0 0 ${cx + 42 * Math.cos(rad)} ${cy - 42 * Math.sin(rad)}`}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
          />
          {/* Draggable ray */}
          <line x1={cx} y1={cy} x2={rx} y2={ry} stroke="#38bdf8" strokeWidth="2.2" />
          <circle cx={rx} cy={ry} r="5.5" fill="#38bdf8" stroke="#fff" strokeWidth="1.5" />
          <circle cx={cx} cy={cy} r="4" fill="#facc15" />
        </svg>

        <div
          onMouseDown={(e) => {
            e.stopPropagation();
            startWindowDragOnMouseDown(e);
          }}
          className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-md bg-slate-900/95 px-2.5 py-1 text-[10px] cursor-grab"
        >
          <span className="font-mono font-semibold text-sky-300 pointer-events-none">
            {angleDeg.toFixed(1)}°
          </span>
          <span className="font-mono text-slate-400 pointer-events-none">
            ({(180 - angleDeg).toFixed(1)}°)
          </span>
          <button
            onClick={toggleProtractor}
            title={t.tools.backToRuler}
            className="rounded bg-amber-500/30 p-1 text-amber-200 hover:bg-amber-500/50"
          >
            <Compass size={11} />
          </button>
          <button
            onClick={() => tackApi.closeWindowByLabel("tool-ruler")}
            className="rounded p-1 hover:bg-rose-600"
          >
            <X size={11} />
          </button>
        </div>
      </div>
    );
  }

  const ticks: number[] = [];
  for (let i = 0; i <= length; i += 10) ticks.push(i);

  return (
    <div
      style={{ opacity }}
      onMouseDown={startWindowDragOnMouseDown}
      className="relative h-screen w-screen overflow-hidden rounded-lg border border-amber-400/70 bg-[#1a1f2c]/95 text-amber-100 select-none shadow-2xl cursor-grab active:cursor-grabbing"
      onDoubleClick={(e) => {
        const pos = vertical ? e.clientY : e.clientX;
        setMarkers((m) => [...m.slice(-6), Math.round(pos)]);
      }}
    >
      {ticks.map((pos) => {
        const major = pos % 100 === 0;
        const mid = pos % 50 === 0;
        const len = major ? 26 : mid ? 16 : 9;
        return vertical ? (
          <div key={pos} className="pointer-events-none">
            <div style={{ top: pos, width: len }} className="absolute left-0 h-px bg-amber-300/90" />
            {major && (
              <span
                style={{ top: pos === 0 ? 2 : pos - 5, left: 28 }}
                className="absolute font-mono text-[9px] leading-none text-amber-200"
              >
                {formatUnit(pos)}
              </span>
            )}
          </div>
        ) : (
          <div key={pos} className="pointer-events-none">
            <div style={{ left: pos, height: len }} className="absolute top-0 w-px bg-amber-300/90" />
            {major && (
              <span
                style={{ left: pos + 3, top: 26 }}
                className="absolute font-mono text-[9px] leading-none text-amber-200"
              >
                {formatUnit(pos)}
              </span>
            )}
          </div>
        );
      })}

      {markers.map((pos, idx) =>
        vertical ? (
          <div key={`${pos}-${idx}`} style={{ top: pos }} className="pointer-events-none absolute inset-x-0 h-px bg-sky-400">
            <span className="absolute left-1 -top-3.5 z-10 rounded bg-sky-600 px-1 font-mono text-[9px] text-white">
              {formatUnit(pos)}{unit}
            </span>
          </div>
        ) : (
          <div key={`${pos}-${idx}`} style={{ left: pos }} className="pointer-events-none absolute inset-y-0 w-px bg-sky-400">
            <span className="absolute left-1 bottom-1 rounded bg-sky-600 px-1 font-mono text-[9px] text-white">
              {formatUnit(pos)}{unit}
            </span>
          </div>
        )
      )}

      <div
        onMouseDown={startWindowDragOnMouseDown}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`absolute flex items-center gap-1.5 rounded-md bg-slate-900/90 px-2 py-1 text-[10px] cursor-grab ${
          vertical ? "right-1.5 top-1/2 -translate-y-1/2 flex-col" : "bottom-2 left-1/2 -translate-x-1/2"
        }`}
      >
        <span className="font-mono text-amber-300 pointer-events-none">
          {formatUnit(length)}{unit}
        </span>
        <button onClick={toggleOrientation} title={t.tools.rotate90} className="rounded p-1 hover:bg-white/15">
          <RotateCw size={11} />
        </button>
        <button onClick={toggleProtractor} title={t.tools.protractor} className="rounded p-1 hover:bg-white/15">
          <Compass size={11} />
        </button>
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value as Unit)}
          className="rounded bg-slate-800 px-1 py-0.5 border border-slate-600"
        >
          <option value="px">px</option>
          <option value="cm">cm</option>
          <option value="in">in</option>
        </select>
        <input
          type="range"
          min={0.3}
          max={1}
          step={0.05}
          value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))}
          className="w-12 accent-amber-400"
          title={t.tools.opacity}
        />
        {markers.length > 0 && (
          <button onClick={() => setMarkers([])} className="rounded bg-slate-700 px-1 py-0.5 hover:bg-slate-600">
            {t.common.clear}
          </button>
        )}
        <button onClick={() => tackApi.closeWindowByLabel("tool-ruler")} className="rounded p-1 hover:bg-rose-600">
          <X size={11} />
        </button>
      </div>
    </div>
  );
}

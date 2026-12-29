import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Camera, Eraser, Highlighter, Pencil, Square, Undo2, X } from "lucide-react";
import { tackApi } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";

type DrawTool = "pen" | "highlighter" | "arrow" | "rect";

export function ScreenDrawView() {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<DrawTool>("pen");
  const [color, setColor] = useState("#ef4444");
  const [size, setSize] = useState(4);
  const [drawing, setDrawing] = useState(false);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const pointsRef = useRef<{ x: number; y: number }[]>([]);
  const baseSnapRef = useRef<ImageData | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const dprRef = useRef(1);

  const restoreUndo = () => {
    const c = canvasRef.current;
    const prev = historyRef.current.pop();
    if (c && prev) c.getContext("2d")!.putImageData(prev, 0, 0);
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;
    c.width = Math.round(window.innerWidth * dpr);
    c.height = Math.round(window.innerHeight * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        tackApi.closeWindowByLabel("tool-screendraw");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        restoreUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pushHistory = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const snap = ctx.getImageData(0, 0, c.width, c.height);
    historyRef.current.push(snap);
    if (historyRef.current.length > 25) historyRef.current.shift();
    baseSnapRef.current = snap;
  };

  const clear = () => {
    const c = canvasRef.current;
    if (!c) return;
    pushHistory();
    const ctx = c.getContext("2d")!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
  };

  const captureComposite = async () => {
    const c = canvasRef.current;
    if (!c) return;
    const b64 = c.toDataURL("image/png");
    await tackApi.captureScreenDrawComposite(b64);
  };

  const onDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const c = canvasRef.current;
    if (!c) return;
    pushHistory();
    setDrawing(true);
    setStart({ x: e.clientX, y: e.clientY });
    pointsRef.current = [{ x: e.clientX, y: e.clientY }];
  };

  const onMove = (e: React.MouseEvent) => {
    if (!drawing || !canvasRef.current || !start) return;
    const c = canvasRef.current;
    const ctx = c.getContext("2d")!;
    const snap = baseSnapRef.current;
    if (snap) ctx.putImageData(snap, 0, 0);

    ctx.save();
    ctx.setTransform(dprRef.current, 0, 0, dprRef.current, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (tool === "pen" || tool === "highlighter") {
      pointsRef.current.push({ x: e.clientX, y: e.clientY });
      const pts = pointsRef.current;
      ctx.strokeStyle = color;
      ctx.globalAlpha = tool === "highlighter" ? 0.36 : 1;
      ctx.lineWidth = tool === "highlighter" ? Math.max(18, size * 4) : size;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1;
      ctx.lineWidth = size;
      ctx.beginPath();
      if (tool === "rect") {
        ctx.strokeRect(start.x, start.y, e.clientX - start.x, e.clientY - start.y);
      } else if (tool === "arrow") {
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(e.clientX, e.clientY);
        ctx.stroke();
        const ang = Math.atan2(e.clientY - start.y, e.clientX - start.x);
        ctx.beginPath();
        ctx.moveTo(e.clientX, e.clientY);
        ctx.lineTo(e.clientX - 16 * Math.cos(ang - 0.45), e.clientY - 16 * Math.sin(ang - 0.45));
        ctx.moveTo(e.clientX, e.clientY);
        ctx.lineTo(e.clientX - 16 * Math.cos(ang + 0.45), e.clientY - 16 * Math.sin(ang + 0.45));
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  const onUp = () => {
    setDrawing(false);
    baseSnapRef.current = null;
    pointsRef.current = [];
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden select-none bg-transparent">
      <canvas
        ref={canvasRef}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
        className="block h-full w-full cursor-crosshair"
      />

      <div className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-slate-600 bg-slate-900/95 p-1.5 text-white shadow-2xl">
        {(
          [
            ["pen", <Pencil key="p" size={14} />],
            ["highlighter", <Highlighter key="h" size={14} />],
            ["arrow", <ArrowUpRight key="a" size={14} />],
            ["rect", <Square key="r" size={14} />],
          ] as const
        ).map(([id, icon]) => (
          <button
            key={id}
            onClick={() => setTool(id)}
            className={`rounded-lg p-1.5 ${tool === id ? "bg-blue-600" : "hover:bg-white/10"}`}
          >
            {icon}
          </button>
        ))}
        <div className="mx-1 h-5 w-px bg-slate-700" />
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-6 w-6 cursor-pointer rounded border border-slate-600 bg-transparent"
        />
        <input
          type="range"
          min={2}
          max={16}
          value={size}
          onChange={(e) => setSize(Number(e.target.value))}
          className="w-16 accent-blue-500"
        />
        <button onClick={restoreUndo} title={t.common.undo} className="rounded-lg p-1.5 hover:bg-white/10">
          <Undo2 size={14} />
        </button>
        <button onClick={clear} title={t.common.clear} className="rounded-lg p-1.5 hover:bg-white/10">
          <Eraser size={14} />
        </button>
        <button
          onClick={captureComposite}
          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium hover:bg-emerald-500"
        >
          <Camera size={13} />
          {t.tools.capture}
        </button>
        <button
          onClick={() => tackApi.closeWindowByLabel("tool-screendraw")}
          className="rounded-lg p-1.5 hover:bg-rose-600"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

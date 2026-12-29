import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Pin, Save, ScanText, ScrollText, X } from "lucide-react";
import { loadImageFromUrl, tackApi } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import type { OutputTarget, OverlayMetadata, PointF, Rect, WindowInfo } from "../lib/types";

export function CaptureOverlayView() {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const samplerRef = useRef<HTMLCanvasElement | null>(null);
  const urlRef = useRef<string | null>(null);

  const [meta, setMeta] = useState<OverlayMetadata | null>(null);
  const [cursor, setCursor] = useState<PointF>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState<PointF | null>(null);
  const [dragKind, setDragKind] = useState<"new" | "move" | "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w">("new");
  const [origRect, setOrigRect] = useState<Rect | null>(null);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [hoveredWin, setHoveredWin] = useState<WindowInfo | null>(null);
  const [includeChildren, setIncludeChildren] = useState(true);
  const [freehandPts, setFreehandPts] = useState<PointF[]>([]);
  const [polygonMode, setPolygonMode] = useState(false);
  const [colorText, setColorText] = useState("#000000");
  const [viewportTick, setViewportTick] = useState(0);

  useEffect(() => {
    const onResize = () => setViewportTick((v) => v + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [m, url] = await Promise.all([
          tackApi.getOverlayMetadata(),
          tackApi.getOverlaySnapshotUrl(),
        ]);
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        urlRef.current = url;
        const img = await loadImageFromUrl(url);
        imgRef.current = img;

        const sampler = document.createElement("canvas");
        sampler.width = img.naturalWidth;
        sampler.height = img.naturalHeight;
        sampler.getContext("2d", { willReadFrequently: true })?.drawImage(img, 0, 0);
        samplerRef.current = sampler;

        setMeta(m);
        if (m.mode === "fixed_size") {
          const [fw, fh] = m.fixed_size;
          setSelection({
            x: Math.max(0, Math.round((img.naturalWidth - fw) / 2)),
            y: Math.max(0, Math.round((img.naturalHeight - fh) / 2)),
            width: fw,
            height: fh,
          });
        }
      } catch (e) {
        console.error("Overlay init failed", e);
        tackApi.cancelOverlay();
      }
    })();
    return () => {
      active = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const toImgCoords = useCallback((clientX: number, clientY: number): PointF => {
    const img = imgRef.current;
    if (!img) return { x: clientX, y: clientY };
    const sx = img.naturalWidth / window.innerWidth;
    const sy = img.naturalHeight / window.innerHeight;
    return { x: clientX * sx, y: clientY * sy };
  }, []);

  const samplePixelHex = useCallback((ix: number, iy: number) => {
    const s = samplerRef.current;
    if (!s) return "#000000";
    const px = s
      .getContext("2d")
      ?.getImageData(
        Math.max(0, Math.min(s.width - 1, Math.round(ix))),
        Math.max(0, Math.min(s.height - 1, Math.round(iy))),
        1,
        1
      ).data;
    if (!px) return "#000000";
    const h = (n: number) => n.toString(16).padStart(2, "0");
    return `#${h(px[0])}${h(px[1])}${h(px[2])}`.toUpperCase();
  }, []);

  const hitWindow = useCallback(
    (ix: number, iy: number): WindowInfo | null => {
      if (!meta) return null;
      const sx = meta.virtual_rect.x + ix;
      const sy = meta.virtual_rect.y + iy;
      const candidates = meta.windows.filter(
        (w) =>
          (includeChildren || !w.is_child) &&
          sx >= w.rect.x &&
          sx < w.rect.x + w.rect.width &&
          sy >= w.rect.y &&
          sy < w.rect.y + w.rect.height
      );
      if (!candidates.length) return null;
      if (includeChildren) {
        return candidates.reduce((best, cur) =>
          cur.rect.width * cur.rect.height < best.rect.width * best.rect.height ? cur : best
        );
      }
      return candidates[0];
    },
    [meta, includeChildren]
  );

  // Render overlay canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !meta) return;
    const dpr = window.devicePixelRatio || 1;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const scaleX = vw / img.naturalWidth;
    const scaleY = vh / img.naturalHeight;

    // Draw frozen desktop
    ctx.drawImage(img, 0, 0, vw, vh);
    // Dim overlay
    ctx.fillStyle = "rgba(8, 12, 22, 0.48)";
    ctx.fillRect(0, 0, vw, vh);

    if (meta.mode === "window_object" && hoveredWin) {
      const rx = (hoveredWin.rect.x - meta.virtual_rect.x) * scaleX;
      const ry = (hoveredWin.rect.y - meta.virtual_rect.y) * scaleY;
      const rw = hoveredWin.rect.width * scaleX;
      const rh = hoveredWin.rect.height * scaleY;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.drawImage(img, 0, 0, vw, vh);
      ctx.restore();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (meta.mode === "freehand" && freehandPts.length >= 2) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(freehandPts[0].x * scaleX, freehandPts[0].y * scaleY);
      for (let i = 1; i < freehandPts.length; i++) {
        ctx.lineTo(freehandPts[i].x * scaleX, freehandPts[i].y * scaleY);
      }
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, 0, 0, vw, vh);
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(freehandPts[0].x * scaleX, freehandPts[0].y * scaleY);
      for (let i = 1; i < freehandPts.length; i++) {
        ctx.lineTo(freehandPts[i].x * scaleX, freehandPts[i].y * scaleY);
      }
      if (!dragging) ctx.closePath();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (selection && selection.width > 1 && selection.height > 1) {
      const rx = selection.x * scaleX;
      const ry = selection.y * scaleY;
      const rw = selection.width * scaleX;
      const rh = selection.height * scaleY;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.drawImage(img, 0, 0, vw, vh);
      ctx.restore();

      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);

      // Corner & edge resize handles
      const hs = 6;
      const handles = [
        [rx, ry],
        [rx + rw / 2, ry],
        [rx + rw, ry],
        [rx, ry + rh / 2],
        [rx + rw, ry + rh / 2],
        [rx, ry + rh],
        [rx + rw / 2, ry + rh],
        [rx + rw, ry + rh],
      ];
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.5;
      for (const [hx, hy] of handles) {
        ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
        ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
      }

      // Dimension pill
      const dimLabel = `${Math.round(selection.width)} × ${Math.round(selection.height)}`;
      ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
      const tw = ctx.measureText(dimLabel).width + 12;
      const lx = rx;
      const ly = ry > 26 ? ry - 24 : ry + 6;
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(lx, ly, tw, 20);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(dimLabel, lx + 6, ly + 14);
    }

    const hideReticle =
      meta.mode === "region" &&
      !dragging &&
      !!selection &&
      selection.width >= 8 &&
      selection.height >= 8;

    if (!hideReticle) {
      // Crosshair lines
      const cx = cursor.x * scaleX;
      const cy = cursor.y * scaleY;
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, vh);
      ctx.moveTo(0, cy);
      ctx.lineTo(vw, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // 8× Precision Pixel Loupe near cursor
      const loupeSize = 112;
      const zoom = 8;
      const sampleSpan = Math.floor(loupeSize / zoom);
      const lx = cx + 24 + loupeSize > vw ? cx - 24 - loupeSize : cx + 24;
      const ly = cy + 24 + loupeSize + 44 > vh ? cy - 24 - loupeSize - 44 : cy + 24;

      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(lx, ly, loupeSize, loupeSize);
      ctx.fill();
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        cursor.x - sampleSpan / 2,
        cursor.y - sampleSpan / 2,
        sampleSpan,
        sampleSpan,
        lx,
        ly,
        loupeSize,
        loupeSize
      );
      // Center pixel reticle
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        lx + loupeSize / 2 - zoom / 2,
        ly + loupeSize / 2 - zoom / 2,
        zoom,
        zoom
      );
      ctx.restore();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(lx, ly, loupeSize, loupeSize);

      // Loupe readout footer
      ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
      ctx.fillRect(lx, ly + loupeSize, loupeSize, 40);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText(`(${Math.round(cursor.x)}, ${Math.round(cursor.y)})`, lx + 6, ly + loupeSize + 15);
      ctx.fillStyle = colorText;
      ctx.fillRect(lx + 6, ly + loupeSize + 22, 10, 10);
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(colorText, lx + 22, ly + loupeSize + 31);
    }
  }, [meta, cursor, selection, hoveredWin, freehandPts, dragging, colorText, viewportTick]);

  const confirmRegion = useCallback(
    async (actionOverride?: OutputTarget, startScroll?: boolean) => {
      if (!selection || selection.width < 2 || selection.height < 2) return;
      await tackApi.completeRegionCapture(
        {
          x: Math.round(selection.x),
          y: Math.round(selection.y),
          width: Math.round(selection.width),
          height: Math.round(selection.height),
        },
        actionOverride,
        startScroll
      );
    },
    [selection]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        tackApi.cancelOverlay();
      } else if (e.key === "Tab" && meta?.mode === "window_object") {
        e.preventDefault();
        setIncludeChildren((v) => !v);
      } else if (e.key.toLowerCase() === "p" && meta?.mode === "freehand") {
        setPolygonMode((v) => !v);
      } else if (e.key.toLowerCase() === "c") {
        tackApi.copyTextToClipboard(colorText);
      } else if (e.key === "Enter") {
        if (meta?.mode === "freehand" && freehandPts.length >= 3) {
          tackApi.completeFreehandCapture(freehandPts);
        } else if (selection) {
          confirmRegion();
        }
      } else if (selection && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
        const step = e.shiftKey ? 10 : 1;
        setSelection((prev) => {
          if (!prev) return prev;
          if (e.key === "ArrowLeft") return { ...prev, x: Math.max(0, prev.x - step) };
          if (e.key === "ArrowRight") return { ...prev, x: prev.x + step };
          if (e.key === "ArrowUp") return { ...prev, y: Math.max(0, prev.y - step) };
          return { ...prev, y: prev.y + step };
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [meta, selection, freehandPts, colorText, confirmRegion]);

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) {
      tackApi.cancelOverlay();
      return;
    }
    if (!meta) return;
    const pt = toImgCoords(e.clientX, e.clientY);

    if (meta.mode === "window_object" && hoveredWin) {
      tackApi.completeWindowCapture(hoveredWin.rect, hoveredWin.title);
      return;
    }
    if (meta.mode === "fixed_size" && selection) {
      confirmRegion();
      return;
    }
    if (meta.mode === "freehand") {
      if (polygonMode) {
        setFreehandPts((prev) => [...prev, pt]);
        return;
      }
      setDragging(true);
      setFreehandPts([pt]);
      return;
    }
    if (meta.mode === "region" && selection && selection.width >= 4 && selection.height >= 4) {
      const tol = Math.max(8, 10 * ((imgRef.current?.naturalWidth ?? 1) / window.innerWidth));
      const { x, y, width: w, height: h } = selection;
      const handleMap: [typeof dragKind, number, number][] = [
        ["nw", x, y],
        ["n", x + w / 2, y],
        ["ne", x + w, y],
        ["e", x + w, y + h / 2],
        ["se", x + w, y + h],
        ["s", x + w / 2, y + h],
        ["sw", x, y + h],
        ["w", x, y + h / 2],
      ];
      for (const [kind, hx, hy] of handleMap) {
        if (Math.abs(pt.x - hx) <= tol && Math.abs(pt.y - hy) <= tol) {
          setDragging(true);
          setDragKind(kind);
          setDragStart(pt);
          setOrigRect({ ...selection });
          return;
        }
      }
      if (pt.x >= x && pt.x <= x + w && pt.y >= y && pt.y <= y + h) {
        setDragging(true);
        setDragKind("move");
        setDragStart(pt);
        setOrigRect({ ...selection });
        return;
      }
    }
    setDragging(true);
    setDragKind("new");
    setDragStart(pt);
    setOrigRect(null);
    setSelection({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const onMouseMove = (e: React.MouseEvent) => {
    const pt = toImgCoords(e.clientX, e.clientY);
    setCursor(pt);
    setColorText(samplePixelHex(pt.x, pt.y));

    if (!meta) return;
    if (meta.mode === "window_object") {
      setHoveredWin(hitWindow(pt.x, pt.y));
      return;
    }
    if (meta.mode === "fixed_size") {
      const [fw, fh] = meta.fixed_size;
      setSelection({
        x: Math.max(0, pt.x - fw / 2),
        y: Math.max(0, pt.y - fh / 2),
        width: fw,
        height: fh,
      });
      return;
    }
    if (meta.mode === "freehand" && dragging) {
      setFreehandPts((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 3) {
          return [...prev, pt];
        }
        return prev;
      });
      return;
    }
    if (dragging && dragStart) {
      if (dragKind === "move" && origRect) {
        const dx = pt.x - dragStart.x;
        const dy = pt.y - dragStart.y;
        const maxW = imgRef.current?.naturalWidth ?? 99999;
        const maxH = imgRef.current?.naturalHeight ?? 99999;
        setSelection({
          x: Math.max(0, Math.min(maxW - origRect.width, origRect.x + dx)),
          y: Math.max(0, Math.min(maxH - origRect.height, origRect.y + dy)),
          width: origRect.width,
          height: origRect.height,
        });
        return;
      }
      if (dragKind !== "new" && origRect) {
        let x1 = origRect.x;
        let y1 = origRect.y;
        let x2 = origRect.x + origRect.width;
        let y2 = origRect.y + origRect.height;
        if (dragKind.includes("w")) x1 = pt.x;
        if (dragKind.includes("e")) x2 = pt.x;
        if (dragKind.includes("n")) y1 = pt.y;
        if (dragKind.includes("s")) y2 = pt.y;
        setSelection({
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1),
        });
        return;
      }
      let w = pt.x - dragStart.x;
      let h = pt.y - dragStart.y;
      if (e.shiftKey) {
        const s = Math.max(Math.abs(w), Math.abs(h));
        w = w < 0 ? -s : s;
        h = h < 0 ? -s : s;
      }
      setSelection({
        x: w < 0 ? dragStart.x + w : dragStart.x,
        y: h < 0 ? dragStart.y + h : dragStart.y,
        width: Math.abs(w),
        height: Math.abs(h),
      });
    }
  };

  const onMouseUp = () => {
    if (!meta || !dragging) return;
    setDragging(false);
    if (meta.mode === "freehand" && !polygonMode && freehandPts.length >= 3) {
      tackApi.completeFreehandCapture(freehandPts);
    } else if (
      meta.purpose !== "capture" &&
      selection &&
      selection.width >= 8 &&
      selection.height >= 8
    ) {
      confirmRegion();
    }
  };

  const scaleX = imgRef.current ? window.innerWidth / imgRef.current.naturalWidth : 1;
  const scaleY = imgRef.current ? window.innerHeight / imgRef.current.naturalHeight : 1;

  return (
    <div
      className="relative h-screen w-screen cursor-crosshair overflow-hidden select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        tackApi.cancelOverlay();
      }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
      />

      {/* Top instruction hint pill */}
      {meta && (
        <div className="pointer-events-none fixed left-1/2 top-4 -translate-x-1/2 rounded-full border border-slate-600/70 bg-slate-900/90 px-4 py-1.5 text-xs text-slate-100 shadow-xl backdrop-blur">
          {meta.mode === "window_object"
            ? t.overlay.hintWindow(includeChildren)
            : meta.mode === "freehand"
            ? t.overlay.hintFreehand(polygonMode)
            : meta.purpose === "record"
            ? t.overlay.hintRecord
            : meta.purpose === "scroll"
            ? t.overlay.hintScroll
            : meta.purpose === "ocr"
            ? t.overlay.hintOcr
            : t.overlay.hintRegion}
        </div>
      )}

      {/* Floating Quick Action Bar after region selection */}
      {meta?.purpose === "capture" &&
        meta.mode === "region" &&
        !dragging &&
        selection &&
        selection.width >= 8 &&
        selection.height >= 8 && (
          <div
            style={{
              left: Math.min(window.innerWidth - 420, Math.max(12, selection.x * scaleX)),
              top: Math.min(
                window.innerHeight - 52,
                (selection.y + selection.height) * scaleY + 10
              ),
            }}
            className="fixed z-50 flex items-center gap-1 rounded-xl border border-slate-600 bg-slate-900/95 p-1.5 text-xs text-white shadow-2xl"
          >
            <ActionBtn icon={<Check size={13} />} label={t.overlay.edit} primary onClick={() => confirmRegion("editor")} />
            <ActionBtn icon={<Copy size={13} />} label={t.overlay.copy} onClick={() => confirmRegion("clipboard")} />
            <ActionBtn icon={<Save size={13} />} label={t.overlay.save} onClick={() => confirmRegion("file_auto_save")} />
            <ActionBtn icon={<Pin size={13} />} label={t.overlay.pin} onClick={() => confirmRegion("pin")} />
            <ActionBtn icon={<ScanText size={13} />} label={t.overlay.ocr} onClick={() => confirmRegion("ocr")} />
            <ActionBtn icon={<ScrollText size={13} />} label={t.overlay.scroll} onClick={() => confirmRegion(undefined, true)} />
            <button
              title={t.overlay.cancel}
              onClick={() => tackApi.cancelOverlay()}
              className="rounded-md p-1 text-slate-400 hover:bg-rose-500/80 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>
        )}
    </div>
  );
}

function ActionBtn({
  icon,
  label,
  onClick,
  primary,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition ${
        primary
          ? "bg-blue-600 text-white hover:bg-blue-500"
          : "bg-slate-800 text-slate-200 hover:bg-slate-700"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

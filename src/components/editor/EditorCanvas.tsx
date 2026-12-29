import { useCallback, useEffect, useRef, useState } from "react";
import { rgbaToCss } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";
import type { Annotation, OcrLine, Orientation, PointF, Rect, SeamStyle } from "../../lib/types";

export type EditorTool =
  | "select"
  | "pan"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "freehand"
  | "highlighter"
  | "text"
  | "callout"
  | "step_badge"
  | "blur"
  | "pixelate"
  | "spotlight"
  | "magnifier"
  | "stamp"
  | "crop"
  | "cutout";

export interface ToolDefaults {
  strokeHex: string;
  fillHex: string;
  useFill: boolean;
  strokeWidth: number;
  opacity: number;
  dashStyle: "solid" | "dashed" | "dotted";
  arrowHead: "filled" | "open" | "tapered";
  doubleArrow: boolean;
  fontSize: number;
  blurRadius: number;
  pixelSize: number;
  stepNext: number;
  stepShape: "circle" | "square";
  stampId: string;
  spotlightShape: "rect" | "ellipse";
  cutoutOrientation: Orientation;
  cutoutSeam: SeamStyle;
}

interface Props {
  img: HTMLImageElement | null;
  annotations: Annotation[];
  selectedId: string | null;
  tool: EditorTool;
  defaults: ToolDefaults;
  zoom: number;
  ocrLines: OcrLine[];
  showOcrOverlay: boolean;
  onSelect: (id: string | null) => void;
  onAddAnnotation: (ann: Annotation) => void;
  onUpdateAnnotation: (id: string, patch: (a: Annotation) => Annotation, commit?: boolean) => void;
  onCropChange: (rect: Rect | null) => void;
  cropRect: Rect | null;
  cutoutRange: { start: number; end: number } | null;
  onCutoutChange: (range: { start: number; end: number } | null) => void;
  onZoomChange: (z: number) => void;
  onCursorInfo: (x: number, y: number, rgba: string) => void;
  onStepIncrement: () => void;
}

function hexToBytes(hex: string, alpha = 255): [number, number, number, number] {
  const c = hex.replace("#", "");
  return [
    parseInt(c.slice(0, 2), 16) || 0,
    parseInt(c.slice(2, 4), 16) || 0,
    parseInt(c.slice(4, 6), 16) || 0,
    alpha,
  ];
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  img: HTMLImageElement,
  isSelected: boolean
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, ann.opacity));
  const strokeCss = rgbaToCss(ann.stroke_color);
  const fillCss = ann.fill_color ? rgbaToCss(ann.fill_color) : null;
  ctx.strokeStyle = strokeCss;
  ctx.lineWidth = ann.stroke_width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (ann.dash_style === "dashed") ctx.setLineDash([ann.stroke_width * 3.5, ann.stroke_width * 2]);
  if (ann.dash_style === "dotted") ctx.setLineDash([1, ann.stroke_width * 2.2]);

  const k = ann.kind;
  switch (k.type) {
    case "line": {
      ctx.beginPath();
      ctx.moveTo(k.x1, k.y1);
      ctx.lineTo(k.x2, k.y2);
      ctx.stroke();
      break;
    }
    case "arrow": {
      ctx.beginPath();
      ctx.moveTo(k.x1, k.y1);
      if (k.cx !== null && k.cy !== null) {
        ctx.quadraticCurveTo(k.cx, k.cy, k.x2, k.y2);
      } else {
        ctx.lineTo(k.x2, k.y2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const drawHead = (tx: number, ty: number, fx: number, fy: number) => {
        const ang = Math.atan2(ty - fy, tx - fx);
        const len = Math.max(12, ann.stroke_width * 4.2);
        const p1x = tx - len * Math.cos(ang - 0.45);
        const p1y = ty - len * Math.sin(ang - 0.45);
        const p2x = tx - len * Math.cos(ang + 0.45);
        const p2y = ty - len * Math.sin(ang + 0.45);
        ctx.beginPath();
        if (k.head_style === "open") {
          ctx.moveTo(p1x, p1y);
          ctx.lineTo(tx, ty);
          ctx.lineTo(p2x, p2y);
          ctx.stroke();
        } else {
          ctx.fillStyle = strokeCss;
          ctx.moveTo(tx, ty);
          ctx.lineTo(p1x, p1y);
          if (k.head_style === "filled") {
            ctx.lineTo(tx - len * 0.72 * Math.cos(ang), ty - len * 0.72 * Math.sin(ang));
          }
          ctx.lineTo(p2x, p2y);
          ctx.closePath();
          ctx.fill();
        }
      };
      drawHead(k.x2, k.y2, k.cx ?? k.x1, k.cy ?? k.y1);
      if (k.double_headed) drawHead(k.x1, k.y1, k.cx ?? k.x2, k.cy ?? k.y2);
      break;
    }
    case "rect": {
      const rx = k.w < 0 ? k.x + k.w : k.x;
      const ry = k.h < 0 ? k.y + k.h : k.y;
      const rw = Math.abs(k.w);
      const rh = Math.abs(k.h);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, k.corner_radius || 0);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      ctx.stroke();
      break;
    }
    case "ellipse": {
      const rx = k.w < 0 ? k.x + k.w : k.x;
      const ry = k.h < 0 ? k.y + k.h : k.y;
      const rw = Math.abs(k.w);
      const rh = Math.abs(k.h);
      ctx.beginPath();
      ctx.ellipse(rx + rw / 2, ry + rh / 2, Math.max(1, rw / 2), Math.max(1, rh / 2), 0, 0, Math.PI * 2);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      ctx.stroke();
      break;
    }
    case "freehand": {
      if (k.points.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(k.points[0].x, k.points[0].y);
        for (let i = 1; i < k.points.length; i++) ctx.lineTo(k.points[i].x, k.points[i].y);
        ctx.stroke();
      }
      break;
    }
    case "highlighter": {
      if (k.points.length >= 2) {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = ann.opacity * 0.45;
        ctx.lineWidth = Math.max(14, ann.stroke_width);
        ctx.lineCap = "square";
        ctx.beginPath();
        ctx.moveTo(k.points[0].x, k.points[0].y);
        for (let i = 1; i < k.points.length; i++) ctx.lineTo(k.points[i].x, k.points[i].y);
        ctx.stroke();
      }
      break;
    }
    case "text": {
      if (k.bg_box) {
        ctx.fillStyle = fillCss ?? "rgba(15, 23, 42, 0.82)";
        ctx.beginPath();
        ctx.roundRect(k.x - 4, k.y - 4, Math.max(40, k.w) + 8, Math.max(24, k.h) + 8, 6);
        ctx.fill();
      }
      ctx.fillStyle = strokeCss;
      ctx.font = `${ann.font_italic ? "italic " : ""}${ann.font_bold ? "700 " : "500 "}${ann.font_size}px Inter, Segoe UI, sans-serif`;
      ctx.textBaseline = "top";
      k.text.split("\n").forEach((line, i) => {
        ctx.fillText(line, k.x, k.y + i * ann.font_size * 1.25);
      });
      break;
    }
    case "callout": {
      const rx = k.w < 0 ? k.x + k.w : k.x;
      const ry = k.h < 0 ? k.y + k.h : k.y;
      const rw = Math.max(60, Math.abs(k.w));
      const rh = Math.max(36, Math.abs(k.h));
      const cx = rx + rw / 2;
      const cy = ry + rh / 2;
      ctx.fillStyle = fillCss ?? "rgba(255, 251, 235, 0.96)";
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy);
      ctx.lineTo(k.tail_x, k.tail_y);
      ctx.lineTo(cx + 10, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = strokeCss;
      ctx.font = `600 ${ann.font_size}px Inter, Segoe UI, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(k.text, rx + 10, ry + 8);
      break;
    }
    case "step_badge": {
      ctx.fillStyle = fillCss ?? strokeCss;
      ctx.beginPath();
      if (k.shape === "square") {
        ctx.roundRect(k.x - k.radius, k.y - k.radius, k.radius * 2, k.radius * 2, 6);
      } else {
        ctx.arc(k.x, k.y, k.radius, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(k.radius * 1.1)}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.label, k.x, k.y + 1);
      ctx.textAlign = "start";
      break;
    }
    case "blur": {
      const rx = Math.max(0, Math.round(k.w < 0 ? k.x + k.w : k.x));
      const ry = Math.max(0, Math.round(k.h < 0 ? k.y + k.h : k.y));
      const rw = Math.max(2, Math.round(Math.abs(k.w)));
      const rh = Math.max(2, Math.round(Math.abs(k.h)));
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = `blur(${Math.max(2, k.radius)}px)`;
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx, ry, rw, rh);
      break;
    }
    case "pixelate": {
      const rx = Math.max(0, Math.round(k.w < 0 ? k.x + k.w : k.x));
      const ry = Math.max(0, Math.round(k.h < 0 ? k.y + k.h : k.y));
      const rw = Math.max(4, Math.round(Math.abs(k.w)));
      const rh = Math.max(4, Math.round(Math.abs(k.h)));
      const bs = Math.max(4, k.block_size);
      const sw = Math.max(1, Math.round(rw / bs));
      const sh = Math.max(1, Math.round(rh / bs));
      const tmp = document.createElement("canvas");
      tmp.width = sw;
      tmp.height = sh;
      tmp.getContext("2d")!.drawImage(img, rx, ry, rw, rh, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, sw, sh, rx, ry, rw, rh);
      ctx.imageSmoothingEnabled = true;
      ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx, ry, rw, rh);
      break;
    }
    case "spotlight": {
      const rx = k.w < 0 ? k.x + k.w : k.x;
      const ry = k.h < 0 ? k.y + k.h : k.y;
      const rw = Math.abs(k.w);
      const rh = Math.abs(k.h);
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${k.dim_opacity})`;
      ctx.beginPath();
      ctx.rect(0, 0, img.naturalWidth, img.naturalHeight);
      if (k.shape === "ellipse") {
        ctx.ellipse(rx + rw / 2, ry + rh / 2, Math.max(2, rw / 2), Math.max(2, rh / 2), 0, 0, Math.PI * 2);
      } else {
        ctx.rect(rx, ry, rw, rh);
      }
      ctx.fill("evenodd");
      ctx.restore();
      break;
    }
    case "magnifier": {
      if (k.show_connector) {
        ctx.beginPath();
        ctx.moveTo(k.src_x, k.src_y);
        ctx.lineTo(k.dst_x, k.dst_y);
        ctx.stroke();
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(k.dst_x, k.dst_y, k.radius, 0, Math.PI * 2);
      ctx.clip();
      const span = (k.radius * 2) / k.zoom;
      ctx.drawImage(
        img,
        k.src_x - span / 2,
        k.src_y - span / 2,
        span,
        span,
        k.dst_x - k.radius,
        k.dst_y - k.radius,
        k.radius * 2,
        k.radius * 2
      );
      ctx.restore();
      ctx.beginPath();
      ctx.arc(k.dst_x, k.dst_y, k.radius, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "stamp": {
      const rx = k.w < 0 ? k.x + k.w : k.x;
      const ry = k.h < 0 ? k.y + k.h : k.y;
      const rw = Math.abs(k.w);
      const rh = Math.abs(k.h);
      ctx.fillStyle = fillCss ?? "rgba(239, 68, 68, 0.14)";
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = strokeCss;
      ctx.font = `700 ${Math.max(10, Math.round(rh * 0.45))}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label =
        k.stamp_id === "check" ? "OK" : k.stamp_id === "cross" ? "✕" : k.stamp_id.toUpperCase();
      ctx.fillText(label, rx + rw / 2, ry + rh / 2 + 1);
      ctx.textAlign = "start";
      break;
    }
  }

  if (isSelected) {
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5;
    const b = getAnnotationBounds(ann);
    ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
  }
  ctx.restore();
}

export function getAnnotationBounds(ann: Annotation): { x: number; y: number; w: number; h: number } {
  const k = ann.kind;
  switch (k.type) {
    case "line":
    case "arrow": {
      const minX = Math.min(k.x1, k.x2);
      const minY = Math.min(k.y1, k.y2);
      return { x: minX, y: minY, w: Math.max(12, Math.abs(k.x2 - k.x1)), h: Math.max(12, Math.abs(k.y2 - k.y1)) };
    }
    case "rect":
    case "ellipse":
    case "blur":
    case "pixelate":
    case "spotlight":
    case "stamp":
    case "text":
    case "callout": {
      const x = k.w < 0 ? k.x + k.w : k.x;
      const y = k.h < 0 ? k.y + k.h : k.y;
      return { x, y, w: Math.max(16, Math.abs(k.w)), h: Math.max(16, Math.abs(k.h)) };
    }
    case "step_badge":
      return { x: k.x - k.radius, y: k.y - k.radius, w: k.radius * 2, h: k.radius * 2 };
    case "magnifier":
      return {
        x: k.dst_x - k.radius,
        y: k.dst_y - k.radius,
        w: k.radius * 2,
        h: k.radius * 2,
      };
    case "freehand":
    case "highlighter": {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of k.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      return { x: minX, y: minY, w: Math.max(12, maxX - minX), h: Math.max(12, maxY - minY) };
    }
  }
}

function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  const k = ann.kind;
  switch (k.type) {
    case "line":
      return { ...ann, kind: { ...k, x1: k.x1 + dx, y1: k.y1 + dy, x2: k.x2 + dx, y2: k.y2 + dy } };
    case "arrow":
      return {
        ...ann,
        kind: {
          ...k,
          x1: k.x1 + dx,
          y1: k.y1 + dy,
          x2: k.x2 + dx,
          y2: k.y2 + dy,
          cx: k.cx !== null ? k.cx + dx : null,
          cy: k.cy !== null ? k.cy + dy : null,
        },
      };
    case "callout":
      return {
        ...ann,
        kind: { ...k, x: k.x + dx, y: k.y + dy, tail_x: k.tail_x + dx, tail_y: k.tail_y + dy },
      };
    case "freehand":
    case "highlighter":
      return { ...ann, kind: { ...k, points: k.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) } };
    case "magnifier":
      return {
        ...ann,
        kind: {
          ...k,
          src_x: k.src_x + dx,
          src_y: k.src_y + dy,
          dst_x: k.dst_x + dx,
          dst_y: k.dst_y + dy,
        },
      };
    default:
      return { ...ann, kind: { ...k, x: k.x + dx, y: k.y + dy } };
  }
}

export function EditorCanvas({
  img,
  annotations,
  selectedId,
  tool,
  defaults,
  zoom,
  ocrLines,
  showOcrOverlay,
  onSelect,
  onAddAnnotation,
  onUpdateAnnotation,
  onCropChange,
  cropRect,
  cutoutRange,
  onCutoutChange,
  onZoomChange,
  onCursorInfo,
  onStepIncrement,
}: Props) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [dragOrigin, setDragOrigin] = useState<PointF | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveLast, setMoveLast] = useState<PointF | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const [textInput, setTextInput] = useState<{ x: number; y: number; value: string; isCallout: boolean } | null>(null);

  const imgPt = useCallback(
    (e: React.MouseEvent): PointF => {
      const c = canvasRef.current;
      if (!c) return { x: 0, y: 0 };
      const r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
    },
    [zoom]
  );

  // Redraw canvas whenever image/annotations/draft/crop/cutout changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    for (const ann of annotations) {
      drawAnnotation(ctx, ann, img, ann.id === selectedId);
    }
    if (draft) {
      drawAnnotation(ctx, draft, img, false);
    }

    if (showOcrOverlay && ocrLines.length) {
      ctx.save();
      ctx.strokeStyle = "rgba(34, 197, 94, 0.85)";
      ctx.fillStyle = "rgba(34, 197, 94, 0.14)";
      ctx.lineWidth = 1.5;
      for (const l of ocrLines) {
        ctx.fillRect(l.rect.x, l.rect.y, l.rect.width, l.rect.height);
        ctx.strokeRect(l.rect.x, l.rect.y, l.rect.width, l.rect.height);
      }
      ctx.restore();
    }

    if (cropRect) {
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.rect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
      ctx.fill("evenodd");
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2 / zoom;
      ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
      ctx.restore();
    }

    if (cutoutRange) {
      ctx.save();
      ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2 / zoom;
      if (defaults.cutoutOrientation === "horizontal") {
        const y0 = Math.min(cutoutRange.start, cutoutRange.end);
        const h = Math.abs(cutoutRange.end - cutoutRange.start);
        ctx.fillRect(0, y0, canvas.width, h);
        ctx.strokeRect(0, y0, canvas.width, h);
      } else {
        const x0 = Math.min(cutoutRange.start, cutoutRange.end);
        const w = Math.abs(cutoutRange.end - cutoutRange.start);
        ctx.fillRect(x0, 0, w, canvas.height);
        ctx.strokeRect(x0, 0, w, canvas.height);
      }
      ctx.restore();
    }
  }, [img, annotations, selectedId, draft, cropRect, cutoutRange, defaults.cutoutOrientation, zoom, ocrLines, showOcrOverlay]);

  const sampleRgba = (pt: PointF) => {
    const c = canvasRef.current;
    if (!c || !img) return;
    const x = Math.max(0, Math.min(c.width - 1, Math.round(pt.x)));
    const y = Math.max(0, Math.min(c.height - 1, Math.round(pt.y)));
    const px = c.getContext("2d", { willReadFrequently: true })?.getImageData(x, y, 1, 1).data;
    if (px) onCursorInfo(x, y, `rgba(${px[0]},${px[1]},${px[2]},${px[3]})`);
  };

  const makeBase = (): Omit<Annotation, "kind"> => ({
    id: crypto.randomUUID(),
    stroke_color: hexToBytes(defaults.strokeHex, 255),
    fill_color: defaults.useFill ? hexToBytes(defaults.fillHex, 200) : null,
    stroke_width: defaults.strokeWidth,
    opacity: defaults.opacity,
    dash_style: defaults.dashStyle,
    shadow: false,
    font_size: defaults.fontSize,
    font_bold: false,
    font_italic: false,
    z_index: annotations.length,
  });

  const onMouseDown = (e: React.MouseEvent) => {
    if (!img) return;
    if (e.button === 1 || tool === "pan") {
      setPanning({ sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y });
      return;
    }
    const pt = imgPt(e);

    if (tool === "select") {
      for (let i = annotations.length - 1; i >= 0; i--) {
        const b = getAnnotationBounds(annotations[i]);
        if (pt.x >= b.x - 8 && pt.x <= b.x + b.w + 8 && pt.y >= b.y - 8 && pt.y <= b.y + b.h + 8) {
          onSelect(annotations[i].id);
          setMovingId(annotations[i].id);
          setMoveLast(pt);
          return;
        }
      }
      onSelect(null);
      return;
    }

    if (tool === "step_badge") {
      onAddAnnotation({
        ...makeBase(),
        fill_color: hexToBytes(defaults.strokeHex, 255),
        kind: {
          type: "step_badge",
          x: pt.x,
          y: pt.y,
          radius: 16,
          label: String(defaults.stepNext),
          shape: defaults.stepShape,
        },
      });
      onStepIncrement();
      return;
    }

    if (tool === "text" || tool === "callout") {
      setTextInput({ x: pt.x, y: pt.y, value: "", isCallout: tool === "callout" });
      return;
    }

    if (tool === "stamp") {
      onAddAnnotation({
        ...makeBase(),
        kind: {
          type: "stamp",
          x: pt.x - 44,
          y: pt.y - 20,
          w: 88,
          h: 40,
          stamp_id: defaults.stampId,
          custom_png_b64: null,
        },
      });
      return;
    }

    setDragOrigin(pt);
    if (tool === "crop") {
      onCropChange({ x: pt.x, y: pt.y, width: 1, height: 1 });
      return;
    }
    if (tool === "cutout") {
      const val = defaults.cutoutOrientation === "horizontal" ? pt.y : pt.x;
      onCutoutChange({ start: val, end: val });
      return;
    }

    const base = makeBase();
    switch (tool) {
      case "line":
        setDraft({ ...base, kind: { type: "line", x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y } });
        break;
      case "arrow":
        setDraft({
          ...base,
          kind: {
            type: "arrow",
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
            cx: null,
            cy: null,
            double_headed: defaults.doubleArrow,
            head_style: defaults.arrowHead,
          },
        });
        break;
      case "rect":
        setDraft({ ...base, kind: { type: "rect", x: pt.x, y: pt.y, w: 1, h: 1, corner_radius: 4 } });
        break;
      case "ellipse":
        setDraft({ ...base, kind: { type: "ellipse", x: pt.x, y: pt.y, w: 1, h: 1 } });
        break;
      case "freehand":
        setDraft({ ...base, kind: { type: "freehand", points: [pt] } });
        break;
      case "highlighter":
        setDraft({ ...base, kind: { type: "highlighter", points: [pt] } });
        break;
      case "blur":
        setDraft({ ...base, kind: { type: "blur", x: pt.x, y: pt.y, w: 1, h: 1, radius: defaults.blurRadius } });
        break;
      case "pixelate":
        setDraft({ ...base, kind: { type: "pixelate", x: pt.x, y: pt.y, w: 1, h: 1, block_size: defaults.pixelSize } });
        break;
      case "spotlight":
        setDraft({
          ...base,
          kind: { type: "spotlight", x: pt.x, y: pt.y, w: 1, h: 1, shape: defaults.spotlightShape, dim_opacity: 0.55 },
        });
        break;
      case "magnifier":
        setDraft({
          ...base,
          kind: { type: "magnifier", src_x: pt.x, src_y: pt.y, dst_x: pt.x, dst_y: pt.y, radius: 52, zoom: 2.2, show_connector: true },
        });
        break;
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (panning) {
      setPan({ x: panning.px + (e.clientX - panning.sx), y: panning.py + (e.clientY - panning.sy) });
      return;
    }
    const pt = imgPt(e);
    sampleRgba(pt);

    if (movingId && moveLast) {
      const dx = pt.x - moveLast.x;
      const dy = pt.y - moveLast.y;
      setMoveLast(pt);
      onUpdateAnnotation(movingId, (a) => translateAnnotation(a, dx, dy), false);
      return;
    }

    if (!dragOrigin) return;
    if (tool === "crop") {
      const x = Math.min(dragOrigin.x, pt.x);
      const y = Math.min(dragOrigin.y, pt.y);
      onCropChange({ x, y, width: Math.abs(pt.x - dragOrigin.x), height: Math.abs(pt.y - dragOrigin.y) });
      return;
    }
    if (tool === "cutout") {
      const start = defaults.cutoutOrientation === "horizontal" ? dragOrigin.y : dragOrigin.x;
      const end = defaults.cutoutOrientation === "horizontal" ? pt.y : pt.x;
      onCutoutChange({ start, end });
      return;
    }
    if (!draft) return;

    const k = draft.kind;
    if (k.type === "line" || k.type === "arrow") {
      setDraft({ ...draft, kind: { ...k, x2: pt.x, y2: pt.y } });
    } else if (
      k.type === "rect" ||
      k.type === "ellipse" ||
      k.type === "blur" ||
      k.type === "pixelate" ||
      k.type === "spotlight"
    ) {
      setDraft({ ...draft, kind: { ...k, w: pt.x - dragOrigin.x, h: pt.y - dragOrigin.y } });
    } else if (k.type === "freehand" || k.type === "highlighter") {
      setDraft({ ...draft, kind: { ...k, points: [...k.points, pt] } });
    } else if (k.type === "magnifier") {
      setDraft({ ...draft, kind: { ...k, dst_x: pt.x, dst_y: pt.y } });
    }
  };

  const onMouseUp = () => {
    if (panning) {
      setPanning(null);
      return;
    }
    if (movingId) {
      setMovingId(null);
      setMoveLast(null);
      onUpdateAnnotation(movingId, (a) => a, true);
      return;
    }
    if (draft) {
      onAddAnnotation(draft);
      setDraft(null);
    }
    setDragOrigin(null);
  };

  const commitText = () => {
    if (!textInput || !textInput.value.trim()) {
      setTextInput(null);
      return;
    }
    const base = makeBase();
    const lines = textInput.value.split("\n");
    const estW = Math.max(80, ...lines.map((l) => l.length * defaults.fontSize * 0.62)) + 20;
    const estH = lines.length * defaults.fontSize * 1.3 + 16;
    if (textInput.isCallout) {
      onAddAnnotation({
        ...base,
        fill_color: [255, 251, 235, 245],
        kind: {
          type: "callout",
          x: textInput.x,
          y: textInput.y,
          w: estW,
          h: estH,
          tail_x: textInput.x - 24,
          tail_y: textInput.y + estH + 20,
          text: textInput.value,
        },
      });
    } else {
      onAddAnnotation({
        ...base,
        kind: {
          type: "text",
          x: textInput.x,
          y: textInput.y,
          w: estW,
          h: estH,
          text: textInput.value,
          bg_box: defaults.useFill,
        },
      });
    }
    setTextInput(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      onZoomChange(Math.max(0.1, Math.min(10, zoom * factor)));
    }
  };

  return (
    <div
      ref={containerRef}
      onWheel={onWheel}
      className="checkerboard relative flex flex-1 items-center justify-center overflow-auto"
    >
      {img ? (
        <div
          className="relative shadow-2xl"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px)`,
            width: img.naturalWidth * zoom,
            height: img.naturalHeight * zoom,
          }}
        >
          <canvas
            ref={canvasRef}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            style={{ width: img.naturalWidth * zoom, height: img.naturalHeight * zoom }}
            className={`block ${
              tool === "pan" ? "cursor-grab" : tool === "select" ? "cursor-default" : "cursor-crosshair"
            }`}
          />
          {textInput && (
            <div
              style={{ left: textInput.x * zoom, top: textInput.y * zoom }}
              className="absolute z-30"
            >
              <textarea
                autoFocus
                value={textInput.value}
                onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                onBlur={commitText}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitText();
                  } else if (e.key === "Escape") {
                    setTextInput(null);
                  }
                }}
                placeholder={t.editor.textPlaceholder}
                className="min-w-[160px] rounded-md border border-blue-500 bg-slate-900/90 p-1.5 text-sm text-white outline-none shadow-xl"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="text-center text-slate-400">
          <div className="text-base font-medium mb-1">{t.editor.noCaptureTitle}</div>
          <div className="text-xs opacity-75">{t.editor.noCaptureDesc}</div>
        </div>
      )}
    </div>
  );
}

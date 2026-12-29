import { useCallback, useEffect, useRef, useState } from "react";
import { rgbaToCss } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";
import type {
  Annotation,
  ArrowHeadStyle,
  ArrowShaftStyle,
  LineCapShape,
  OcrLine,
  Orientation,
  PointF,
  Rect,
  SeamStyle,
  TextAlign,
} from "../../lib/types";
import {
  bakeLineArrowRotation,
  getAnnotationBounds,
  getAnnotationCenter,
  getAnnotationHandles,
  hitTestAnnotation,
  hitTestHandles,
  normalizeRect,
  resizeAnnotationByHandle,
  translateAnnotation,
  type HandleKind,
} from "./annotationGeometry";

export { getAnnotationBounds, translateAnnotation };

export type PolygonPresetMode = "free" | "regular" | "star";

export type EditorTool =
  | "select"
  | "pan"
  | "line"
  | "arrow"
  | "curve"
  | "polyline"
  | "rect"
  | "ellipse"
  | "polygon"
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

export const FONT_FAMILIES: { value: string; labelZh: string; labelEn: string; css: string }[] = [
  { value: "Microsoft YaHei", labelZh: "微软雅黑", labelEn: "Microsoft YaHei", css: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  { value: "SimSun", labelZh: "宋体", labelEn: "SimSun", css: '"SimSun", "Songti SC", serif' },
  { value: "SimHei", labelZh: "黑体", labelEn: "SimHei", css: '"SimHei", "Heiti SC", sans-serif' },
  { value: "KaiTi", labelZh: "楷体", labelEn: "KaiTi", css: '"KaiTi", "Kaiti SC", serif' },
  { value: "FangSong", labelZh: "仿宋", labelEn: "FangSong", css: '"FangSong", "STFangsong", serif' },
  { value: "DengXian", labelZh: "等线", labelEn: "DengXian", css: '"DengXian", "Microsoft YaHei", sans-serif' },
  { value: "STXingkai", labelZh: "华文行楷", labelEn: "STXingkai", css: '"STXingkai", "KaiTi", cursive' },
  { value: "LiSu", labelZh: "隶书", labelEn: "LiSu", css: '"LiSu", "SimSun", serif' },
  { value: "YouYuan", labelZh: "幼圆", labelEn: "YouYuan", css: '"YouYuan", "Microsoft YaHei", sans-serif' },
  { value: "Segoe UI", labelZh: "Segoe UI", labelEn: "Segoe UI", css: '"Segoe UI", "Microsoft YaHei", sans-serif' },
  { value: "Arial", labelZh: "Arial", labelEn: "Arial", css: '"Arial", "Microsoft YaHei", sans-serif' },
  { value: "Times New Roman", labelZh: "Times New Roman", labelEn: "Times New Roman", css: '"Times New Roman", "SimSun", serif' },
  { value: "Georgia", labelZh: "Georgia", labelEn: "Georgia", css: '"Georgia", "SimSun", serif' },
  { value: "Consolas", labelZh: "Consolas (等宽)", labelEn: "Consolas", css: '"Consolas", "Courier New", monospace' },
  { value: "Courier New", labelZh: "Courier New", labelEn: "Courier New", css: '"Courier New", monospace' },
  { value: "Comic Sans MS", labelZh: "Comic Sans MS", labelEn: "Comic Sans MS", css: '"Comic Sans MS", "Microsoft YaHei", cursive' },
  { value: "Impact", labelZh: "Impact", labelEn: "Impact", css: '"Impact", "SimHei", sans-serif' },
  { value: "Verdana", labelZh: "Verdana", labelEn: "Verdana", css: '"Verdana", "Microsoft YaHei", sans-serif' },
];

export function buildCanvasFontCss(family?: string | null): string {
  if (!family) return '"Microsoft YaHei", "Segoe UI", sans-serif';
  const found = FONT_FAMILIES.find((f) => f.value === family);
  return found ? found.css : `"${family}", "Microsoft YaHei", "Segoe UI", sans-serif`;
}

export interface ToolDefaults {
  strokeHex: string;
  fillHex: string;
  useFill: boolean;
  strokeWidth: number;
  opacity: number;
  dashStyle: "solid" | "dashed" | "dotted";
  arrowHead: "filled" | "open" | "tapered";
  doubleArrow: boolean;
  arrowShaftStyle: ArrowShaftStyle;
  arrowStartCap: LineCapShape | null;
  arrowEndCap: LineCapShape | null;
  lineStartCap: LineCapShape;
  lineEndCap: LineCapShape;
  curveStartCap: LineCapShape;
  curveEndCap: LineCapShape;
  polylineStartCap: LineCapShape;
  polylineEndCap: LineCapShape;
  polygonMode: PolygonPresetMode;
  polygonSides: number;
  cornerRadius: number;
  shadow: boolean;
  fontSize: number;
  fontFamily: string;
  fontBold: boolean;
  fontItalic: boolean;
  fontUnderline: boolean;
  fontStrikethrough: boolean;
  textAlign: TextAlign;
  useTextOutline: boolean;
  textOutlineHex: string;
  textOutlineWidth: number;
  textBgBox: boolean;
  blurRadius: number;
  pixelSize: number;
  stepNext: number;
  stepShape: "circle" | "square";
  stampId: string;
  spotlightShape: "rect" | "ellipse";
  spotlightDim: number;
  magnifierZoom: number;
  magnifierConnector: boolean;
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
  editTextRequest?: { id: string; nonce: number } | null;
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
  onViewportSize?: (w: number, h: number) => void;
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

export function measureTextBox(
  text: string,
  fontSize: number,
  bold = false,
  italic = false,
  fontFamily?: string | null
) {
  const lines = text.split("\n");
  const scratch = document.createElement("canvas");
  const ctx = scratch.getContext("2d");
  let maxLineWidth = 0;
  if (ctx) {
    ctx.font = `${italic ? "italic " : ""}${bold ? "700 " : "600 "}${fontSize}px ${buildCanvasFontCss(fontFamily)}`;
    for (const l of lines) {
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(l).width);
    }
  } else {
    maxLineWidth = Math.max(...lines.map((l) => l.length * fontSize * 0.65));
  }
  return {
    estW: Math.max(80, Math.ceil(maxLineWidth) + 26),
    estH: Math.max(32, Math.ceil(lines.length * fontSize * 1.25) + 16),
  };
}

function drawRichCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  boxW: number,
  ann: Annotation,
  strokeCss: string,
  baseline: "top" | "middle",
  defaultWeight: "500" | "600"
) {
  const fs = ann.font_size;
  const lineH = fs * 1.25;
  const lines = text.split("\n");
  const align: TextAlign = ann.text_align ?? "left";
  const outlineCss = ann.text_outline_color ? rgbaToCss(ann.text_outline_color) : null;
  const outlineW = ann.text_outline_width ?? 0;
  const barH = Math.max(1.2, fs * 0.07);

  ctx.save();
  ctx.setLineDash([]);
  ctx.shadowColor = "transparent";
  ctx.font = `${ann.font_italic ? "italic " : ""}${ann.font_bold ? "700 " : `${defaultWeight} `}${fs}px ${buildCanvasFontCss(ann.font_family)}`;
  ctx.textBaseline = baseline;
  ctx.textAlign = "left";

  const startY = baseline === "middle" ? y - ((lines.length - 1) * lineH) / 2 : y;

  lines.forEach((line, i) => {
    const lineW = ctx.measureText(line).width;
    const lineX =
      align === "center"
        ? x + Math.max(0, (boxW - lineW) * 0.5)
        : align === "right"
        ? x + Math.max(0, boxW - lineW)
        : x;
    const lineY = startY + i * lineH;
    const ulY = baseline === "middle" ? lineY + fs * 0.45 : lineY + fs * 1.02;
    const stY = baseline === "middle" ? lineY : lineY + fs * 0.56;

    if (outlineCss && outlineW > 0.2) {
      ctx.strokeStyle = outlineCss;
      ctx.lineWidth = Math.max(1, outlineW * 2);
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.strokeText(line, lineX, lineY);
      if (lineW > 1) {
        ctx.fillStyle = outlineCss;
        if (ann.font_underline) {
          ctx.fillRect(lineX - outlineW * 0.5, ulY - outlineW * 0.5, lineW + outlineW, barH + outlineW);
        }
        if (ann.font_strikethrough) {
          ctx.fillRect(lineX - outlineW * 0.5, stY - outlineW * 0.5, lineW + outlineW, barH + outlineW);
        }
      }
    }

    ctx.fillStyle = strokeCss;
    ctx.fillText(line, lineX, lineY);

    if (lineW > 1) {
      if (ann.font_underline) ctx.fillRect(lineX, ulY, lineW, barH);
      if (ann.font_strikethrough) ctx.fillRect(lineX, stY, lineW, barH);
    }
  });
  ctx.restore();
}

function headStyleToCap(style: ArrowHeadStyle): LineCapShape {
  if (style === "open") return "arrow_open";
  if (style === "tapered") return "arrow_triangle";
  return "arrow_filled";
}

function isArrowCap(cap: LineCapShape): boolean {
  return cap === "arrow_filled" || cap === "arrow_open" || cap === "arrow_triangle";
}

function resolveArrowCaps(
  headStyle: ArrowHeadStyle,
  doubleHeaded: boolean,
  startCap?: LineCapShape | null,
  endCap?: LineCapShape | null
): [LineCapShape, LineCapShape] {
  const end = endCap ?? headStyleToCap(headStyle);
  const start = startCap ?? (doubleHeaded ? end : "none");
  return [start, end];
}

function capMetrics(sw: number) {
  const headLen = Math.max(14, sw * 3.4 + 6);
  const halfW = Math.max(headLen * 0.42, sw * 1.45);
  const dotR = Math.max(4.5, sw * 1.35);
  const barHalf = Math.max(8, sw * 2.2);
  const diamondR = Math.max(6, sw * 1.65);
  return { headLen, halfW, dotR, barHalf, diamondR };
}

function capTrimDistance(cap: LineCapShape, sw: number): number {
  const { headLen, dotR, diamondR } = capMetrics(sw);
  switch (cap) {
    case "none":
    case "bar":
      return 0;
    case "arrow_filled":
      return headLen * 0.7;
    case "arrow_triangle":
      return headLen * 0.92;
    case "arrow_open":
      return Math.max(1, sw * 0.75);
    case "dot":
      return dotR * 0.5;
    case "circle":
      return dotR;
    case "diamond":
      return diamondR * 0.85;
  }
}

function drawLineCap(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  dirX: number,
  dirY: number,
  cap: LineCapShape,
  sw: number,
  strokeCss: string,
  fillCss: string | null,
  scaleMul = 1
) {
  if (cap === "none") return;
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-4) return;
  const ux = dirX / len;
  const uy = dirY / len;
  const nx = -uy;
  const ny = ux;
  const m = capMetrics(sw);
  const headLen = m.headLen * scaleMul;
  const halfW = m.halfW * scaleMul;

  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = strokeCss;
  ctx.fillStyle = strokeCss;

  switch (cap) {
    case "arrow_filled":
    case "arrow_triangle": {
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - ux * headLen + nx * halfW, tipY - uy * headLen + ny * halfW);
      if (cap === "arrow_filled") {
        ctx.lineTo(tipX - ux * headLen * 0.72, tipY - uy * headLen * 0.72);
      }
      ctx.lineTo(tipX - ux * headLen - nx * halfW, tipY - uy * headLen - ny * halfW);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "arrow_open": {
      ctx.lineWidth = Math.max(1.5, sw);
      ctx.lineCap = "round";
      ctx.lineJoin = "miter";
      ctx.beginPath();
      ctx.moveTo(tipX - ux * headLen + nx * halfW, tipY - uy * headLen + ny * halfW);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX - ux * headLen - nx * halfW, tipY - uy * headLen - ny * halfW);
      ctx.stroke();
      break;
    }
    case "bar": {
      ctx.lineWidth = Math.max(1.8, sw);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tipX + nx * m.barHalf, tipY + ny * m.barHalf);
      ctx.lineTo(tipX - nx * m.barHalf, tipY - ny * m.barHalf);
      ctx.stroke();
      break;
    }
    case "dot": {
      ctx.beginPath();
      ctx.arc(tipX, tipY, m.dotR, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "circle": {
      ctx.beginPath();
      ctx.arc(tipX, tipY, m.dotR, 0, Math.PI * 2);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      ctx.lineWidth = Math.max(1.8, sw);
      ctx.stroke();
      break;
    }
    case "diamond": {
      ctx.beginPath();
      ctx.moveTo(tipX + ux * m.diamondR, tipY + uy * m.diamondR);
      ctx.lineTo(tipX + nx * m.diamondR * 0.78, tipY + ny * m.diamondR * 0.78);
      ctx.lineTo(tipX - ux * m.diamondR, tipY - uy * m.diamondR);
      ctx.lineTo(tipX - nx * m.diamondR * 0.78, tipY - ny * m.diamondR * 0.78);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function sampleQuadPts(p0: PointF, c: PointF, p1: PointF, steps: number): PointF[] {
  const out: PointF[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * c.x + t * t * p1.x,
      y: mt * mt * p0.y + 2 * mt * t * c.y + t * t * p1.y,
    });
  }
  return out;
}

function sampleCubicPts(p0: PointF, c1: PointF, c2: PointF, p1: PointF, steps: number): PointF[] {
  const out: PointF[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p1.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p1.y,
    });
  }
  return out;
}

function trimPolyline(pts: PointF[], trimStart: number, trimEnd: number): PointF[] {
  if (pts.length < 2) return pts;
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = cum[cum.length - 1];
  if (total < 1e-3) return [];
  const ts = Math.max(0, trimStart);
  const te = total - Math.max(0, trimEnd);
  if (ts >= te) return [];

  const sampleAt = (d: number): PointF => {
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] >= d) {
        const seg = Math.max(1e-5, cum[i] - cum[i - 1]);
        const t = Math.max(0, Math.min(1, (d - cum[i - 1]) / seg));
        return {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
          y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
        };
      }
    }
    return pts[pts.length - 1];
  };

  const out: PointF[] = [sampleAt(ts)];
  for (let i = 1; i < pts.length - 1; i++) {
    if (cum[i] > ts && cum[i] < te) out.push(pts[i]);
  }
  out.push(sampleAt(te));
  return out;
}

function strokeCappedPolyline(
  ctx: CanvasRenderingContext2D,
  pts: PointF[],
  startCap: LineCapShape,
  endCap: LineCapShape,
  startDir: PointF,
  endDir: PointF,
  ann: Annotation,
  strokeCss: string,
  fillCss: string | null
) {
  if (pts.length < 2) return;
  const sw = ann.stroke_width;
  const hasCap = startCap !== "none" || endCap !== "none";
  const trimmed = hasCap
    ? trimPolyline(pts, capTrimDistance(startCap, sw), capTrimDistance(endCap, sw))
    : pts;

  if (sw > 0.1 && trimmed.length >= 2) {
    ctx.save();
    ctx.lineCap = hasCap ? "butt" : "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(trimmed[0].x, trimmed[0].y);
    for (let i = 1; i < trimmed.length; i++) ctx.lineTo(trimmed[i].x, trimmed[i].y);
    ctx.stroke();
    ctx.restore();
  }

  drawLineCap(ctx, pts[0].x, pts[0].y, startDir.x, startDir.y, startCap, sw, strokeCss, fillCss, 1);
  const last = pts[pts.length - 1];
  drawLineCap(ctx, last.x, last.y, endDir.x, endDir.y, endCap, sw, strokeCss, fillCss, 1);
}

function drawTaperedArrow(
  ctx: CanvasRenderingContext2D,
  pts: PointF[],
  startCap: LineCapShape,
  endCap: LineCapShape,
  startDir: PointF,
  endDir: PointF,
  shaftStyle: ArrowShaftStyle,
  ann: Annotation,
  strokeCss: string,
  fillCss: string | null
) {
  if (pts.length < 2) return;
  const sw = Math.max(1, ann.stroke_width);
  const wThin = Math.max(0.8, sw * 0.22);
  const wThick = Math.max(4.5, sw * 1.15);
  const isDouble = isArrowCap(startCap) && isArrowCap(endCap);
  const baseHW = capMetrics(sw).halfW;

  const startThick = isDouble ? shaftStyle === "taper_wide_head" : shaftStyle === "taper_wide_tail";
  const endThick = shaftStyle === "taper_wide_head";
  const startMul = startThick && isArrowCap(startCap) ? Math.max(1, (wThick * 2.1) / baseHW) : 1;
  const endMul = endThick && isArrowCap(endCap) ? Math.max(1, (wThick * 2.1) / baseHW) : 1;

  const trimmed = trimPolyline(pts, capTrimDistance(startCap, sw) * startMul, capTrimDistance(endCap, sw) * endMul);
  if (trimmed.length >= 2) {
    const left: PointF[] = [];
    const right: PointF[] = [];
    const last = trimmed.length - 1;
    for (let i = 0; i < trimmed.length; i++) {
      const tx = i === 0 ? trimmed[1].x - trimmed[0].x : i === last ? trimmed[last].x - trimmed[last - 1].x : trimmed[i + 1].x - trimmed[i - 1].x;
      const ty = i === 0 ? trimmed[1].y - trimmed[0].y : i === last ? trimmed[last].y - trimmed[last - 1].y : trimmed[i + 1].y - trimmed[i - 1].y;
      const tlen = Math.max(1e-4, Math.hypot(tx, ty));
      const nx = -ty / tlen;
      const ny = tx / tlen;
      const u = i / last;
      const hw = isDouble
        ? shaftStyle === "taper_wide_head"
          ? wThin + (wThick - wThin) * Math.abs(u - 0.5) * 2
          : wThick - (wThick - wThin) * Math.abs(u - 0.5) * 2
        : shaftStyle === "taper_wide_head"
        ? wThin + (wThick - wThin) * u
        : wThick - (wThick - wThin) * u;
      left.push({ x: trimmed[i].x + nx * hw, y: trimmed[i].y + ny * hw });
      right.push({ x: trimmed[i].x - nx * hw, y: trimmed[i].y - ny * hw });
    }
    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
    ctx.fillStyle = fillCss ?? strokeCss;
    ctx.fill();
    if (fillCss) {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = strokeCss;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLineCap(ctx, pts[0].x, pts[0].y, startDir.x, startDir.y, startCap, sw, strokeCss, fillCss, startMul);
  const lastPt = pts[pts.length - 1];
  drawLineCap(ctx, lastPt.x, lastPt.y, endDir.x, endDir.y, endCap, sw, strokeCss, fillCss, endMul);
}

function generateRegularPolygonPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sides: number,
  isStar: boolean,
  shiftKey: boolean
): PointF[] {
  let w = x2 - x1;
  let h = y2 - y1;
  if (shiftKey) {
    const s = Math.max(Math.abs(w), Math.abs(h));
    w = w < 0 ? -s : s;
    h = h < 0 ? -s : s;
  }
  const cx = x1 + w * 0.5;
  const cy = y1 + h * 0.5;
  const rx = Math.max(2, Math.abs(w) * 0.5);
  const ry = Math.max(2, Math.abs(h) * 0.5);
  const n = isStar ? 5 : Math.max(3, Math.min(12, Math.round(sides)));
  const total = isStar ? n * 2 : n;
  const startAngle = -Math.PI / 2;
  const pts: PointF[] = [];
  for (let i = 0; i < total; i++) {
    const ang = startAngle + (i * Math.PI * 2) / total;
    const mul = isStar && i % 2 === 1 ? 0.42 : 1;
    pts.push({
      x: cx + Math.cos(ang) * rx * mul,
      y: cy + Math.sin(ang) * ry * mul,
    });
  }
  return pts;
}

function snapPolyPoint15(anchor: PointF, pt: PointF): PointF {
  const dx = pt.x - anchor.x;
  const dy = pt.y - anchor.y;
  const len = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const snapped = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
  return { x: anchor.x + len * Math.cos(snapped), y: anchor.y + len * Math.sin(snapped) };
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  img: HTMLImageElement
) {
  const k = ann.kind;
  const rot = ann.rotation ?? 0;
  const hasRot = Math.abs(rot) >= 0.01;
  const center = getAnnotationCenter(ann);
  const rad = (rot * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, ann.opacity));

  if (ann.shadow && k.type !== "blur" && k.type !== "pixelate" && k.type !== "spotlight") {
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 4;
  }

  if (hasRot && k.type !== "magnifier") {
    ctx.translate(center.x, center.y);
    ctx.rotate(rad);
    ctx.translate(-center.x, -center.y);
  }

  const strokeCss = rgbaToCss(ann.stroke_color);
  const fillCss = ann.fill_color ? rgbaToCss(ann.fill_color) : null;
  ctx.strokeStyle = strokeCss;
  ctx.lineWidth = ann.stroke_width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const dashBase = Math.max(1.5, ann.stroke_width);
  if (ann.dash_style === "dashed") ctx.setLineDash([dashBase * 3.5, dashBase * 2.2]);
  if (ann.dash_style === "dotted") ctx.setLineDash([0.5, dashBase * 2.2]);

  switch (k.type) {
    case "line": {
      const sCap = k.start_cap ?? "none";
      const eCap = k.end_cap ?? "none";
      strokeCappedPolyline(
        ctx,
        [
          { x: k.x1, y: k.y1 },
          { x: k.x2, y: k.y2 },
        ],
        sCap,
        eCap,
        { x: k.x1 - k.x2, y: k.y1 - k.y2 },
        { x: k.x2 - k.x1, y: k.y2 - k.y1 },
        ann,
        strokeCss,
        fillCss
      );
      break;
    }
    case "arrow": {
      const [sCap, eCap] = resolveArrowCaps(k.head_style, k.double_headed, k.start_cap, k.end_cap);
      const shaft = k.shaft_style ?? "uniform";
      const isCurved = k.cx !== null && k.cy !== null;
      const pts = isCurved
        ? sampleQuadPts({ x: k.x1, y: k.y1 }, { x: k.cx as number, y: k.cy as number }, { x: k.x2, y: k.y2 }, 32)
        : [
            { x: k.x1, y: k.y1 },
            { x: k.x2, y: k.y2 },
          ];
      const sDir = isCurved
        ? { x: k.x1 - (k.cx as number), y: k.y1 - (k.cy as number) }
        : { x: k.x1 - k.x2, y: k.y1 - k.y2 };
      const eDir = isCurved
        ? { x: k.x2 - (k.cx as number), y: k.y2 - (k.cy as number) }
        : { x: k.x2 - k.x1, y: k.y2 - k.y1 };
      if (shaft === "uniform") {
        strokeCappedPolyline(ctx, pts, sCap, eCap, sDir, eDir, ann, strokeCss, fillCss);
      } else {
        const dense = isCurved
          ? sampleQuadPts({ x: k.x1, y: k.y1 }, { x: k.cx as number, y: k.cy as number }, { x: k.x2, y: k.y2 }, 24)
          : Array.from({ length: 25 }, (_, i) => ({
              x: k.x1 + ((k.x2 - k.x1) * i) / 24,
              y: k.y1 + ((k.y2 - k.y1) * i) / 24,
            }));
        drawTaperedArrow(ctx, dense, sCap, eCap, sDir, eDir, shaft, ann, strokeCss, fillCss);
      }
      break;
    }
    case "curve": {
      const sCap = k.start_cap ?? "none";
      const eCap = k.end_cap ?? "none";
      const pts = sampleCubicPts(
        { x: k.x1, y: k.y1 },
        { x: k.cx1, y: k.cy1 },
        { x: k.cx2, y: k.cy2 },
        { x: k.x2, y: k.y2 },
        32
      );
      strokeCappedPolyline(
        ctx,
        pts,
        sCap,
        eCap,
        { x: k.x1 - k.cx1, y: k.y1 - k.cy1 },
        { x: k.x2 - k.cx2, y: k.y2 - k.cy2 },
        ann,
        strokeCss,
        fillCss
      );
      break;
    }
    case "rect": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(k.corner_radius || 0, Math.min(r.w, r.h) * 0.5));
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      if (ann.stroke_width > 0.1) ctx.stroke();
      break;
    }
    case "ellipse": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(1, r.w / 2), Math.max(1, r.h / 2), 0, 0, Math.PI * 2);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      if (ann.stroke_width > 0.1) ctx.stroke();
      break;
    }
    case "freehand": {
      if (k.points.length >= 2 && ann.stroke_width > 0.1) {
        ctx.beginPath();
        ctx.moveTo(k.points[0].x, k.points[0].y);
        for (let i = 1; i < k.points.length; i++) ctx.lineTo(k.points[i].x, k.points[i].y);
        ctx.stroke();
      }
      break;
    }
    case "polyline": {
      if (k.points.length >= 2) {
        const last = k.points.length - 1;
        strokeCappedPolyline(
          ctx,
          k.points,
          k.start_cap ?? "none",
          k.end_cap ?? "none",
          { x: k.points[0].x - k.points[1].x, y: k.points[0].y - k.points[1].y },
          { x: k.points[last].x - k.points[last - 1].x, y: k.points[last].y - k.points[last - 1].y },
          ann,
          strokeCss,
          fillCss
        );
      }
      break;
    }
    case "polygon": {
      if (k.points.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(k.points[0].x, k.points[0].y);
        for (let i = 1; i < k.points.length; i++) ctx.lineTo(k.points[i].x, k.points[i].y);
        ctx.closePath();
        if (fillCss) {
          ctx.fillStyle = fillCss;
          ctx.fill();
        }
        if (ann.stroke_width > 0.1) ctx.stroke();
      }
      break;
    }
    case "highlighter": {
      if (k.points.length >= 2) {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = ann.opacity * 0.45;
        ctx.lineWidth = Math.max(14, ann.stroke_width);
        ctx.lineCap = "square";
        ctx.setLineDash([]);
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
        ctx.roundRect(k.x - 4, k.y - 4, Math.max(20, k.w) + 8, Math.max(20, k.h) + 8, 6);
        ctx.fill();
        if (ann.dash_style !== "solid") {
          ctx.lineWidth = Math.max(1.5, ann.stroke_width);
          ctx.stroke();
        }
      }
      drawRichCanvasText(ctx, k.text, k.x, k.y, Math.max(20, k.w), ann, strokeCss, "top", "500");
      break;
    }
    case "callout": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      const rw = Math.max(40, r.w);
      const rh = Math.max(28, r.h);
      const cx = r.x + rw / 2;
      const cy = r.y + rh / 2;
      const dx = k.tail_x - cx;
      const dy = k.tail_y - cy;
      const hw = rw / 2;
      const hh = rh / 2;
      const txe = Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : Infinity;
      const tye = Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : Infinity;
      const tailOutside = Math.min(txe, tye) < 0.99;
      let b1x = cx, b1y = cy, b2x = cx, b2y = cy;
      if (tailOutside) {
        const t = Math.min(txe, tye);
        const ex = cx + dx * t;
        const ey = cy + dy * t;
        if (txe < tye) {
          b1x = ex;
          b2x = ex;
          b1y = Math.max(r.y + 8, Math.min(r.y + rh - 8, ey - 10));
          b2y = Math.max(r.y + 8, Math.min(r.y + rh - 8, ey + 10));
        } else {
          b1y = ey;
          b2y = ey;
          b1x = Math.max(r.x + 8, Math.min(r.x + rw - 8, ex - 10));
          b2x = Math.max(r.x + 8, Math.min(r.x + rw - 8, ex + 10));
        }
      }

      if (tailOutside) {
        if (fillCss) {
          ctx.beginPath();
          ctx.moveTo(b1x, b1y);
          ctx.lineTo(k.tail_x, k.tail_y);
          ctx.lineTo(b2x, b2y);
          ctx.closePath();
          ctx.fillStyle = fillCss;
          ctx.fill();
        }
        if (ann.stroke_width > 0.1) {
          ctx.beginPath();
          ctx.moveTo(b1x, b1y);
          ctx.lineTo(k.tail_x, k.tail_y);
          ctx.lineTo(b2x, b2y);
          ctx.stroke();
        }
      }

      ctx.beginPath();
      ctx.roundRect(r.x, r.y, rw, rh, 10);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      if (ann.stroke_width > 0.1) ctx.stroke();

      drawRichCanvasText(
        ctx,
        k.text,
        r.x + 10,
        r.y + rh / 2,
        Math.max(20, rw - 20),
        ann,
        strokeCss,
        "middle",
        "600"
      );
      break;
    }
    case "step_badge": {
      ctx.setLineDash([]);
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
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(k.radius * 1.08)}px Inter, Segoe UI, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.label, k.x, k.y + 1);
      ctx.textAlign = "start";
      break;
    }
    case "blur": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      const rw = Math.max(2, r.w);
      const rh = Math.max(2, r.h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, rw, rh);
      ctx.clip();
      // Undo rotation so underlying desktop image stays axis-aligned inside the rotated mask
      if (hasRot) {
        ctx.translate(center.x, center.y);
        ctx.rotate(-rad);
        ctx.translate(-center.x, -center.y);
      }
      ctx.filter = `blur(${Math.max(2, k.radius)}px)`;
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.5)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(r.x, r.y, rw, rh);
      break;
    }
    case "pixelate": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      const rw = Math.max(4, r.w);
      const rh = Math.max(4, r.h);
      const bs = Math.max(4, k.block_size);
      const ex = hasRot
        ? Math.ceil((rw * 0.5) * Math.abs(Math.cos(rad)) + (rh * 0.5) * Math.abs(Math.sin(rad)))
        : Math.ceil(rw * 0.5);
      const ey = hasRot
        ? Math.ceil((rw * 0.5) * Math.abs(Math.sin(rad)) + (rh * 0.5) * Math.abs(Math.cos(rad)))
        : Math.ceil(rh * 0.5);
      const sx0 = Math.max(0, Math.floor(center.x - ex));
      const sy0 = Math.max(0, Math.floor(center.y - ey));
      const sxw = Math.max(4, Math.min(img.naturalWidth - sx0, ex * 2));
      const syh = Math.max(4, Math.min(img.naturalHeight - sy0, ey * 2));
      const sw = Math.max(1, Math.round(sxw / bs));
      const sh = Math.max(1, Math.round(syh / bs));
      const tmp = document.createElement("canvas");
      tmp.width = sw;
      tmp.height = sh;
      tmp.getContext("2d")!.drawImage(img, sx0, sy0, sxw, syh, 0, 0, sw, sh);

      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, rw, rh);
      ctx.clip();
      if (hasRot) {
        ctx.translate(center.x, center.y);
        ctx.rotate(-rad);
        ctx.translate(-center.x, -center.y);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, sw, sh, sx0, sy0, sxw, syh);
      ctx.imageSmoothingEnabled = true;
      ctx.restore();

      ctx.strokeStyle = "rgba(251, 191, 36, 0.5)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(r.x, r.y, rw, rh);
      break;
    }
    case "spotlight": {
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${k.dim_opacity})`;
      ctx.beginPath();
      // Cover full image even when rotated by expanding outer rect generously
      const diag = Math.hypot(img.naturalWidth, img.naturalHeight);
      ctx.rect(center.x - diag, center.y - diag, diag * 2, diag * 2);
      if (k.shape === "ellipse") {
        ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(2, r.w / 2), Math.max(2, r.h / 2), 0, 0, Math.PI * 2);
      } else {
        ctx.rect(r.x, r.y, r.w, r.h);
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
      ctx.shadowColor = "transparent";
      ctx.beginPath();
      ctx.arc(k.dst_x, k.dst_y, k.radius, 0, Math.PI * 2);
      ctx.clip();
      const span = (k.radius * 2) / Math.max(1.2, k.zoom);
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
      const r = normalizeRect(k.x, k.y, k.w, k.h);
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 8);
      if (fillCss) {
        ctx.fillStyle = fillCss;
        ctx.fill();
      }
      if (ann.stroke_width > 0.1) ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = strokeCss;
      ctx.font = `700 ${Math.max(10, Math.round(r.h * 0.45))}px Inter, Segoe UI, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label =
        k.stamp_id === "check" ? "OK" : k.stamp_id === "cross" ? "✕" : k.stamp_id.toUpperCase();
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
      ctx.textAlign = "start";
      break;
    }
  }
  ctx.restore();
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  zoom: number,
  hudLabel: string | null
) {
  const b = getAnnotationBounds(ann);
  const center = getAnnotationCenter(ann);
  const rot = ann.rotation ?? 0;
  const rad = (rot * Math.PI) / 180;
  const px = 1 / Math.max(0.15, zoom);

  // Rotated dashed selection box (skip for pure line/arrow/curve)
  if (ann.kind.type !== "line" && ann.kind.type !== "arrow" && ann.kind.type !== "curve") {
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(rad);
    ctx.translate(-center.x, -center.y);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 * px;
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.strokeRect(b.x - 3 * px, b.y - 3 * px, b.w + 6 * px, b.h + 6 * px);
    ctx.restore();
  } else if (ann.kind.type === "curve") {
    const k = ann.kind;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(rad);
    ctx.translate(-center.x, -center.y);
    ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
    ctx.lineWidth = 1.2 * px;
    ctx.setLineDash([3 * px, 3 * px]);
    ctx.beginPath();
    ctx.moveTo(k.x1, k.y1);
    ctx.lineTo(k.cx1, k.cy1);
    ctx.moveTo(k.x2, k.y2);
    ctx.lineTo(k.cx2, k.cy2);
    ctx.stroke();
    ctx.restore();
  } else if (ann.kind.type === "arrow" && ann.kind.cx !== null && ann.kind.cy !== null) {
    // Helper guide lines to quadratic curve handle
    const k = ann.kind;
    const acx = k.cx as number;
    const acy = k.cy as number;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(rad);
    ctx.translate(-center.x, -center.y);
    ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
    ctx.lineWidth = 1 * px;
    ctx.setLineDash([3 * px, 3 * px]);
    ctx.beginPath();
    ctx.moveTo(k.x1, k.y1);
    ctx.lineTo(acx, acy);
    ctx.lineTo(k.x2, k.y2);
    ctx.stroke();
    ctx.restore();
  }

  const handles = getAnnotationHandles(ann, zoom);
  const rotHandle = handles.find((h) => h.kind === "rotate");
  const topAnchor = handles.find((h) => h.kind === "n");

  // Rotation stem line
  if (rotHandle) {
    let sx = b.x + b.w * 0.5;
    let sy = b.y;
    if (topAnchor) {
      sx = topAnchor.x;
      sy = topAnchor.y;
    } else {
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const lx = b.x + b.w * 0.5 - center.x;
      const ly = b.y - center.y;
      sx = center.x + lx * cos - ly * sin;
      sy = center.y + lx * sin + ly * cos;
    }
    ctx.save();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 * px;
    ctx.setLineDash([3 * px, 2 * px]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(rotHandle.x, rotHandle.y);
    ctx.stroke();
    ctx.restore();
  }

  // Draw individual handles
  const hs = 8 * px;
  for (const h of handles) {
    ctx.save();
    if (h.kind === "rotate") {
      ctx.fillStyle = "#0ea5e9";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 6 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Small inner arc hint
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 1.2 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 2.8 * px, -0.4, Math.PI * 1.2);
      ctx.stroke();
    } else if (h.kind === "callout_tail") {
      ctx.fillStyle = "#10b981";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 5.5 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (h.kind === "arrow_curve" || h.kind === "curve_c1" || h.kind === "curve_c2") {
      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6 * px;
      ctx.translate(h.x, h.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-4.2 * px, -4.2 * px, 8.4 * px, 8.4 * px);
      ctx.strokeRect(-4.2 * px, -4.2 * px, 8.4 * px, 8.4 * px);
    } else if (h.kind === "mag_src") {
      ctx.fillStyle = "#a855f7";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 5.5 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (h.kind.startsWith("vertex:")) {
      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 4.8 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (h.kind === "p1" || h.kind === "p2") {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2 * px;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 5 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.6 * px;
      ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    }
    ctx.restore();
  }

  // Floating HUD readout while rotating/resizing
  if (hudLabel) {
    ctx.save();
    ctx.font = `600 ${Math.round(11 * px)}px ui-monospace, SFMono-Regular, monospace`;
    const tw = ctx.measureText(hudLabel).width + 12 * px;
    const th = 20 * px;
    const lx = center.x - tw / 2;
    const ly = (rotHandle ? rotHandle.y : b.y - 24 * px) - 26 * px;
    ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
    ctx.beginPath();
    ctx.roundRect(lx, ly, tw, th, 4 * px);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(hudLabel, center.x, ly + th / 2 + 0.5 * px);
    ctx.restore();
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
  editTextRequest,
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
  onViewportSize,
}: Props) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [draft, setDraft] = useState<Annotation | null>(null);
  const [polyDraft, setPolyDraft] = useState<{ kind: "polyline" | "polygon"; points: PointF[] } | null>(null);
  const [polyHover, setPolyHover] = useState<PointF | null>(null);
  const polyDraftRef = useRef(polyDraft);
  polyDraftRef.current = polyDraft;
  const [dragOrigin, setDragOrigin] = useState<PointF | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveLast, setMoveLast] = useState<PointF | null>(null);
  const [activeHandle, setActiveHandle] = useState<{
    annId: string;
    handle: HandleKind;
    origAnn: Annotation;
    hudLabel: string | null;
  } | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState<{ sx: number; sy: number; px: number; py: number } | null>(null);

  const [textInput, setTextInput] = useState<{
    key: number;
    editingId: string | null;
    x: number;
    y: number;
    value: string;
    isCallout: boolean;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textOpenedAtRef = useRef(0);
  const textInputRef = useRef(textInput);
  textInputRef.current = textInput;

  useEffect(() => {
    if (textInput) {
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }
      });
    }
  }, [textInput?.key]);

  useEffect(() => {
    if (!editTextRequest) return;
    const ann = annotations.find((a) => a.id === editTextRequest.id);
    if (!ann || (ann.kind.type !== "text" && ann.kind.type !== "callout")) return;
    textOpenedAtRef.current = performance.now();
    setTextInput({
      key: Date.now() + Math.random(),
      editingId: ann.id,
      x: ann.kind.x,
      y: ann.kind.y,
      value: ann.kind.text,
      isCallout: ann.kind.type === "callout",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTextRequest?.nonce]);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [img]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !onViewportSize) return;
    const report = () => onViewportSize(el.clientWidth, el.clientHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportSize]);

  const imgPt = useCallback(
    (e: React.MouseEvent): PointF => {
      const c = canvasRef.current;
      if (!c) return { x: 0, y: 0 };
      const r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
    },
    [zoom]
  );

  // Base image canvas (only redraws when image changes; preserves exact pixel dimensions)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
  }, [img]);

  // HiDPI vector overlay canvas (sharp annotations, rotated shapes, handles & OCR lines)
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay || !img) return;
    const dpr = window.devicePixelRatio || 1;
    const ow = Math.min(4096, Math.max(1, Math.round(img.naturalWidth * zoom * dpr)));
    const oh = Math.min(4096, Math.max(1, Math.round(img.naturalHeight * zoom * dpr)));
    if (overlay.width !== ow || overlay.height !== oh) {
      overlay.width = ow;
      overlay.height = oh;
    }
    const ctx = overlay.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ow, oh);
    ctx.setTransform(ow / img.naturalWidth, 0, 0, oh / img.naturalHeight, 0, 0);

    const editingId = textInput?.editingId ?? null;
    for (const ann of annotations) {
      if (editingId && ann.id === editingId) continue;
      drawAnnotation(ctx, ann, img);
    }
    if (draft) {
      drawAnnotation(ctx, draft, img);
    }

    if (polyDraft && polyDraft.points.length > 0) {
      const pts = polyDraft.points;
      const hover = polyHover;
      const px = 1 / Math.max(0.15, zoom);
      const isPoly = polyDraft.kind === "polygon";
      const snapTol = Math.max(10, 14 / Math.max(0.15, zoom));
      const canSnapClose =
        isPoly && pts.length >= 3 && !!hover && Math.hypot(hover.x - pts[0].x, hover.y - pts[0].y) <= snapTol;

      ctx.save();
      ctx.strokeStyle = defaults.strokeHex;
      ctx.lineWidth = defaults.strokeWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = Math.max(0.1, Math.min(1, defaults.opacity));
      const db = Math.max(1.5, defaults.strokeWidth);
      if (defaults.dashStyle === "dashed") ctx.setLineDash([db * 3.5, db * 2.2]);
      if (defaults.dashStyle === "dotted") ctx.setLineDash([0.5, db * 2.2]);

      if (isPoly && defaults.useFill && pts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        if (hover) ctx.lineTo(canSnapClose ? pts[0].x : hover.x, canSnapClose ? pts[0].y : hover.y);
        ctx.closePath();
        ctx.fillStyle = rgbaToCss(hexToBytes(defaults.fillHex, 90));
        ctx.fill();
      }

      if (pts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }

      if (hover) {
        const last = pts[pts.length - 1];
        const targetPt = canSnapClose ? pts[0] : hover;
        ctx.setLineDash([5 * px, 4 * px]);
        ctx.lineWidth = Math.max(1.5, defaults.strokeWidth * 0.85);
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(targetPt.x, targetPt.y);
        ctx.stroke();
      }

      ctx.setLineDash([]);
      pts.forEach((p, idx) => {
        ctx.beginPath();
        if (idx === 0 && canSnapClose) {
          ctx.fillStyle = "#10b981";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2 * px;
          ctx.arc(p.x, p.y, 7.5 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = idx === 0 && isPoly ? "#22c55e" : "#ffffff";
          ctx.strokeStyle = "#2563eb";
          ctx.lineWidth = 1.6 * px;
          ctx.arc(p.x, p.y, 4.5 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      });
      ctx.restore();
    }

    if (showOcrOverlay && ocrLines.length) {
      ctx.save();
      ctx.strokeStyle = "rgba(34, 197, 94, 0.85)";
      ctx.fillStyle = "rgba(34, 197, 94, 0.14)";
      ctx.lineWidth = 1.5 / Math.max(0.2, zoom);
      for (const l of ocrLines) {
        ctx.fillRect(l.rect.x, l.rect.y, l.rect.width, l.rect.height);
        ctx.strokeRect(l.rect.x, l.rect.y, l.rect.width, l.rect.height);
      }
      ctx.restore();
    }

    if (selectedId && tool !== "crop" && tool !== "cutout" && selectedId !== editingId) {
      const selAnn = annotations.find((a) => a.id === selectedId);
      if (selAnn) {
        drawSelectionOverlay(
          ctx,
          selAnn,
          zoom,
          activeHandle?.annId === selectedId ? activeHandle.hudLabel : null
        );
      }
    }

    if (cropRect) {
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
      ctx.beginPath();
      ctx.rect(0, 0, img.naturalWidth, img.naturalHeight);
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
        ctx.fillRect(0, y0, img.naturalWidth, h);
        ctx.strokeRect(0, y0, img.naturalWidth, h);
      } else {
        const x0 = Math.min(cutoutRange.start, cutoutRange.end);
        const w = Math.abs(cutoutRange.end - cutoutRange.start);
        ctx.fillRect(x0, 0, w, img.naturalHeight);
        ctx.strokeRect(x0, 0, w, img.naturalHeight);
      }
      ctx.restore();
    }
  }, [
    img,
    annotations,
    selectedId,
    draft,
    polyDraft,
    polyHover,
    defaults.strokeHex,
    defaults.strokeWidth,
    defaults.opacity,
    defaults.dashStyle,
    defaults.useFill,
    defaults.fillHex,
    cropRect,
    cutoutRange,
    defaults.cutoutOrientation,
    zoom,
    ocrLines,
    showOcrOverlay,
    activeHandle,
    tool,
    textInput?.editingId,
  ]);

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
    fill_color: defaults.useFill ? hexToBytes(defaults.fillHex, 210) : null,
    stroke_width: defaults.strokeWidth,
    opacity: defaults.opacity,
    dash_style: defaults.dashStyle,
    shadow: defaults.shadow,
    font_size: defaults.fontSize,
    font_family: defaults.fontFamily,
    font_bold: defaults.fontBold,
    font_italic: defaults.fontItalic,
    font_underline: defaults.fontUnderline,
    font_strikethrough: defaults.fontStrikethrough,
    text_align: defaults.textAlign,
    text_outline_color: defaults.useTextOutline ? hexToBytes(defaults.textOutlineHex, 255) : null,
    text_outline_width: defaults.useTextOutline ? defaults.textOutlineWidth : 0,
    rotation: 0,
    z_index: annotations.length,
  });

  const commitPolyDraft = useCallback(() => {
    const cur = polyDraftRef.current;
    if (!cur) return;
    polyDraftRef.current = null;
    setPolyDraft(null);
    setPolyHover(null);
    const minPts = cur.kind === "polygon" ? 3 : 2;
    if (cur.points.length < minPts) return;
    const base = makeBase();
    if (cur.kind === "polyline") {
      onAddAnnotation({
        ...base,
        fill_color: null,
        kind: {
          type: "polyline",
          points: cur.points,
          start_cap: defaults.polylineStartCap,
          end_cap: defaults.polylineEndCap,
        },
      });
    } else {
      onAddAnnotation({
        ...base,
        kind: {
          type: "polygon",
          points: cur.points,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaults, annotations.length, onAddAnnotation]);

  // Commit or clear active multi-click draft when switching tools
  useEffect(() => {
    const cur = polyDraftRef.current;
    if (!cur) return;
    if (tool !== cur.kind || (tool === "polygon" && defaults.polygonMode !== "free")) {
      const minPts = cur.kind === "polygon" ? 3 : 2;
      if (cur.points.length >= minPts) commitPolyDraft();
      else {
        polyDraftRef.current = null;
        setPolyDraft(null);
        setPolyHover(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, defaults.polygonMode]);

  // Multi-click keyboard controls (Enter finish, Backspace undo last vertex, Esc cancel)
  useEffect(() => {
    if (!polyDraft) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        commitPolyDraft();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        polyDraftRef.current = null;
        setPolyDraft(null);
        setPolyHover(null);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        setPolyDraft((prev) => {
          if (!prev || prev.points.length <= 1) return null;
          return { ...prev, points: prev.points.slice(0, -1) };
        });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [polyDraft, commitPolyDraft]);

  const commitText = () => {
    const cur = textInputRef.current;
    if (!cur) return;
    textInputRef.current = null;
    setTextInput(null);
    if (!cur.value.trim()) return;

    if (cur.editingId) {
      onUpdateAnnotation(
        cur.editingId,
        (a) => {
          if (a.kind.type !== "text" && a.kind.type !== "callout") return a;
          const { estW, estH } = measureTextBox(
            cur.value,
            a.font_size,
            a.font_bold,
            a.font_italic,
            a.font_family
          );
          return {
            ...a,
            kind: {
              ...a.kind,
              text: cur.value,
              w: Math.max(a.kind.w, estW),
              h: Math.max(a.kind.h, estH),
            },
          };
        },
        true
      );
      return;
    }

    const base = makeBase();
    const { estW, estH } = measureTextBox(
      cur.value,
      defaults.fontSize,
      defaults.fontBold,
      defaults.fontItalic,
      defaults.fontFamily
    );
    if (cur.isCallout) {
      onAddAnnotation({
        ...base,
        fill_color: defaults.useFill ? hexToBytes(defaults.fillHex, 240) : [255, 251, 235, 245],
        kind: {
          type: "callout",
          x: cur.x,
          y: cur.y,
          w: estW,
          h: estH,
          tail_x: cur.x - 24,
          tail_y: cur.y + estH + 20,
          text: cur.value,
        },
      });
    } else {
      onAddAnnotation({
        ...base,
        kind: {
          type: "text",
          x: cur.x,
          y: cur.y,
          w: estW,
          h: estH,
          text: cur.value,
          bg_box: defaults.textBgBox,
        },
      });
    }
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (!img) return;
    if (e.button === 1 || tool === "pan") {
      setPanning({ sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y });
      return;
    }
    const pt = imgPt(e);

    if (textInputRef.current) {
      commitText();
    }

    // Priority 1: Handle dragging on currently selected annotation (works from ANY drawing tool!)
    if (!polyDraftRef.current && selectedId && tool !== "crop" && tool !== "cutout") {
      const selAnn = annotations.find((a) => a.id === selectedId);
      if (selAnn) {
        const hitH = hitTestHandles(pt, selAnn, zoom);
        if (hitH) {
          e.preventDefault();
          const prepared =
            (selAnn.kind.type === "line" ||
              selAnn.kind.type === "arrow" ||
              selAnn.kind.type === "curve") &&
            (hitH.kind === "p1" ||
              hitH.kind === "p2" ||
              hitH.kind === "arrow_curve" ||
              hitH.kind === "curve_c1" ||
              hitH.kind === "curve_c2")
              ? bakeLineArrowRotation(selAnn)
              : (selAnn.kind.type === "polyline" || selAnn.kind.type === "polygon") &&
                hitH.kind.startsWith("vertex:")
              ? bakeLineArrowRotation(selAnn)
              : selAnn;
          setActiveHandle({
            annId: selAnn.id,
            handle: hitH.kind,
            origAnn: prepared,
            hudLabel: null,
          });
          return;
        }
      }
    }

    // Multi-click Polyline & Free Polygon drawing
    if (tool === "polyline" || (tool === "polygon" && defaults.polygonMode === "free")) {
      if (e.button === 2) {
        e.preventDefault();
        if (polyDraftRef.current) {
          const minPts = polyDraftRef.current.kind === "polygon" ? 3 : 2;
          if (polyDraftRef.current.points.length >= minPts) commitPolyDraft();
          else {
            polyDraftRef.current = null;
            setPolyDraft(null);
            setPolyHover(null);
          }
        }
        return;
      }
      e.preventDefault();
      const cur = polyDraftRef.current;
      const kind: "polyline" | "polygon" = tool === "polygon" ? "polygon" : "polyline";
      if (!cur || cur.kind !== kind) {
        onSelect(null);
        setPolyDraft({ kind, points: [pt] });
        setPolyHover(pt);
        return;
      }
      const snapTol = Math.max(10, 14 / Math.max(0.15, zoom));
      if (kind === "polygon" && cur.points.length >= 3 && Math.hypot(pt.x - cur.points[0].x, pt.y - cur.points[0].y) <= snapTol) {
        commitPolyDraft();
        return;
      }
      const last = cur.points[cur.points.length - 1];
      const nextPt = e.shiftKey ? snapPolyPoint15(last, pt) : pt;
      if (Math.hypot(nextPt.x - last.x, nextPt.y - last.y) < Math.max(2, 3 / Math.max(0.15, zoom))) {
        return;
      }
      setPolyDraft({ kind, points: [...cur.points, nextPt] });
      setPolyHover(nextPt);
      return;
    }

    if (tool === "select") {
      for (let i = annotations.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(pt, annotations[i], zoom)) {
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
        fill_color: defaults.useFill ? hexToBytes(defaults.fillHex, 255) : hexToBytes(defaults.strokeHex, 255),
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
      e.preventDefault();
      e.stopPropagation();
      textOpenedAtRef.current = performance.now();
      setTextInput({
        key: Date.now() + Math.random(),
        editingId: null,
        x: pt.x,
        y: pt.y,
        value: "",
        isCallout: tool === "callout",
      });
      return;
    }

    if (tool === "stamp") {
      onAddAnnotation({
        ...makeBase(),
        fill_color: defaults.useFill ? hexToBytes(defaults.fillHex, 180) : hexToBytes(defaults.strokeHex, 36),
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
        setDraft({
          ...base,
          kind: {
            type: "line",
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
            start_cap: defaults.lineStartCap,
            end_cap: defaults.lineEndCap,
          },
        });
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
            shaft_style: defaults.arrowShaftStyle,
            start_cap: defaults.arrowStartCap,
            end_cap: defaults.arrowEndCap,
          },
        });
        break;
      case "curve":
        setDraft({
          ...base,
          kind: {
            type: "curve",
            x1: pt.x,
            y1: pt.y,
            cx1: pt.x,
            cy1: pt.y,
            cx2: pt.x,
            cy2: pt.y,
            x2: pt.x,
            y2: pt.y,
            start_cap: defaults.curveStartCap,
            end_cap: defaults.curveEndCap,
          },
        });
        break;
      case "rect":
        setDraft({
          ...base,
          kind: { type: "rect", x: pt.x, y: pt.y, w: 1, h: 1, corner_radius: defaults.cornerRadius },
        });
        break;
      case "ellipse":
        setDraft({ ...base, kind: { type: "ellipse", x: pt.x, y: pt.y, w: 1, h: 1 } });
        break;
      case "polygon":
        setDraft({
          ...base,
          kind: {
            type: "polygon",
            points: generateRegularPolygonPoints(
              pt.x,
              pt.y,
              pt.x + 2,
              pt.y + 2,
              defaults.polygonSides,
              defaults.polygonMode === "star",
              e.shiftKey
            ),
          },
        });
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
          kind: {
            type: "spotlight",
            x: pt.x,
            y: pt.y,
            w: 1,
            h: 1,
            shape: defaults.spotlightShape,
            dim_opacity: defaults.spotlightDim,
          },
        });
        break;
      case "magnifier":
        setDraft({
          ...base,
          kind: {
            type: "magnifier",
            src_x: pt.x,
            src_y: pt.y,
            dst_x: pt.x,
            dst_y: pt.y,
            radius: 52,
            zoom: defaults.magnifierZoom,
            show_connector: defaults.magnifierConnector,
          },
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

    if (polyDraftRef.current) {
      const pts = polyDraftRef.current.points;
      const last = pts[pts.length - 1];
      setPolyHover(e.shiftKey && last ? snapPolyPoint15(last, pt) : pt);
      return;
    }

    if (activeHandle) {
      const updated = resizeAnnotationByHandle(
        activeHandle.origAnn,
        activeHandle.handle,
        pt,
        e.shiftKey
      );
      let hud: string | null = null;
      if (activeHandle.handle === "rotate") {
        hud = `${Math.round(updated.rotation ?? 0)}°`;
      } else {
        const b = getAnnotationBounds(updated);
        hud = `${Math.round(b.w)} × ${Math.round(b.h)}`;
      }
      setActiveHandle((prev) => (prev ? { ...prev, hudLabel: hud } : null));
      onUpdateAnnotation(activeHandle.annId, () => updated, false);
      return;
    }

    if (movingId && moveLast) {
      const dx = pt.x - moveLast.x;
      const dy = pt.y - moveLast.y;
      setMoveLast(pt);
      onUpdateAnnotation(movingId, (a) => translateAnnotation(a, dx, dy), false);
      return;
    }

    if (!dragOrigin) {
      // Dynamic cursor feedback on handle/annotation hover
      if (selectedId && tool !== "crop" && tool !== "cutout" && tool !== "pan") {
        const selAnn = annotations.find((a) => a.id === selectedId);
        if (selAnn) {
          const hitH = hitTestHandles(pt, selAnn, zoom);
          if (hitH) {
            setHoverCursor(hitH.cursor);
            return;
          }
        }
      }
      if (tool === "select") {
        const hitAny = annotations.some((a) => hitTestAnnotation(pt, a, zoom));
        setHoverCursor(hitAny ? "move" : "default");
      } else {
        setHoverCursor(null);
      }
      return;
    }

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
    } else if (k.type === "curve") {
      const dx = pt.x - dragOrigin.x;
      const dy = pt.y - dragOrigin.y;
      const len = Math.hypot(dx, dy);
      const nx = len > 1e-3 ? -dy / len : 0;
      const ny = len > 1e-3 ? dx / len : -1;
      const perp = Math.min(48, len * 0.25);
      setDraft({
        ...draft,
        kind: {
          ...k,
          x2: pt.x,
          y2: pt.y,
          cx1: dragOrigin.x + dx * 0.33 + nx * perp,
          cy1: dragOrigin.y + dy * 0.33 + ny * perp,
          cx2: dragOrigin.x + dx * 0.67 + nx * perp,
          cy2: dragOrigin.y + dy * 0.67 + ny * perp,
        },
      });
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
    } else if (k.type === "polygon" && defaults.polygonMode !== "free") {
      setDraft({
        ...draft,
        kind: {
          type: "polygon",
          points: generateRegularPolygonPoints(
            dragOrigin.x,
            dragOrigin.y,
            pt.x,
            pt.y,
            defaults.polygonSides,
            defaults.polygonMode === "star",
            e.shiftKey
          ),
        },
      });
    }
  };

  const onMouseUp = () => {
    if (panning) {
      setPanning(null);
      return;
    }
    if (activeHandle) {
      const annId = activeHandle.annId;
      setActiveHandle(null);
      onUpdateAnnotation(annId, (a) => a, true);
      return;
    }
    if (movingId) {
      setMovingId(null);
      setMoveLast(null);
      onUpdateAnnotation(movingId, (a) => a, true);
      return;
    }
    if (draft) {
      const dk = draft.kind;
      let valid = true;
      if (dk.type === "line" || dk.type === "arrow" || dk.type === "curve") {
        valid = Math.hypot(dk.x2 - dk.x1, dk.y2 - dk.y1) >= 4;
      } else if (dk.type === "polygon") {
        const b = getAnnotationBounds(draft);
        valid = b.w >= 6 || b.h >= 6;
      } else if (
        dk.type === "rect" ||
        dk.type === "ellipse" ||
        dk.type === "blur" ||
        dk.type === "pixelate" ||
        dk.type === "spotlight"
      ) {
        valid = Math.abs(dk.w) >= 4 || Math.abs(dk.h) >= 4;
      }
      if (valid) {
        onAddAnnotation(draft);
      }
      setDraft(null);
    }
    setDragOrigin(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!img) return;
    if (polyDraftRef.current) {
      e.preventDefault();
      e.stopPropagation();
      commitPolyDraft();
      return;
    }
    const pt = imgPt(e);

    // Double-click curve handle on selected arrow to straighten it
    if (selectedId) {
      const selAnn = annotations.find((a) => a.id === selectedId);
      if (selAnn && selAnn.kind.type === "arrow") {
        const hitH = hitTestHandles(pt, selAnn, zoom);
        if (hitH?.kind === "arrow_curve") {
          onUpdateAnnotation(
            selAnn.id,
            (a) => (a.kind.type === "arrow" ? { ...a, kind: { ...a.kind, cx: null, cy: null } } : a),
            true
          );
          return;
        }
      }
      if (selAnn && selAnn.kind.type === "curve") {
        const hitH = hitTestHandles(pt, selAnn, zoom);
        if (hitH?.kind === "curve_c1" || hitH?.kind === "curve_c2") {
          onUpdateAnnotation(
            selAnn.id,
            (a) =>
              a.kind.type === "curve"
                ? {
                    ...a,
                    kind: {
                      ...a.kind,
                      cx1: a.kind.x1 + (a.kind.x2 - a.kind.x1) / 3,
                      cy1: a.kind.y1 + (a.kind.y2 - a.kind.y1) / 3,
                      cx2: a.kind.x1 + ((a.kind.x2 - a.kind.x1) * 2) / 3,
                      cy2: a.kind.y1 + ((a.kind.y2 - a.kind.y1) * 2) / 3,
                    },
                  }
                : a,
            true
          );
          return;
        }
      }
    }

    // Double-click any text or callout annotation to re-edit inline
    for (let i = annotations.length - 1; i >= 0; i--) {
      const ann = annotations[i];
      if ((ann.kind.type === "text" || ann.kind.type === "callout") && hitTestAnnotation(pt, ann, zoom)) {
        e.preventDefault();
        e.stopPropagation();
        onSelect(ann.id);
        textOpenedAtRef.current = performance.now();
        setTextInput({
          key: Date.now() + Math.random(),
          editingId: ann.id,
          x: ann.kind.x,
          y: ann.kind.y,
          value: ann.kind.text,
          isCallout: ann.kind.type === "callout",
        });
        return;
      }
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      onZoomChange(Math.max(0.1, Math.min(10, zoom * factor)));
    }
  };

  const computedCursor =
    panning
      ? "grabbing"
      : activeHandle
      ? activeHandle.handle === "rotate"
        ? "grabbing"
        : hoverCursor ?? "grabbing"
      : hoverCursor
      ? hoverCursor
      : tool === "pan"
      ? "grab"
      : tool === "select"
      ? "default"
      : "crosshair";

  return (
    <div
      ref={containerRef}
      onWheel={onWheel}
      className="checkerboard relative flex flex-1 overflow-auto p-6"
    >
      {img ? (
        <div
          className="relative m-auto shrink-0 shadow-2xl"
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
            onDoubleClick={onDoubleClick}
            onContextMenu={(e) => {
              if (polyDraftRef.current) {
                e.preventDefault();
                const minPts = polyDraftRef.current.kind === "polygon" ? 3 : 2;
                if (polyDraftRef.current.points.length >= minPts) commitPolyDraft();
                else {
                  polyDraftRef.current = null;
                  setPolyDraft(null);
                  setPolyHover(null);
                }
              }
            }}
            style={{
              width: img.naturalWidth * zoom,
              height: img.naturalHeight * zoom,
              cursor: computedCursor,
            }}
            className="block"
          />
          <canvas
            ref={overlayCanvasRef}
            style={{ width: img.naturalWidth * zoom, height: img.naturalHeight * zoom }}
            className="pointer-events-none absolute inset-0 block"
          />
          {textInput && (
            <div
              style={{
                left: Math.min(Math.max(4, textInput.x * zoom), Math.max(4, img.naturalWidth * zoom - 170)),
                top: Math.min(Math.max(4, textInput.y * zoom), Math.max(4, img.naturalHeight * zoom - 64)),
              }}
              className="absolute z-30"
            >
              <textarea
                ref={textareaRef}
                autoFocus
                value={textInput.value}
                onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                onBlur={() => {
                  if (performance.now() - textOpenedAtRef.current < 150) {
                    textareaRef.current?.focus();
                    return;
                  }
                  commitText();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitText();
                  } else if (e.key === "Escape") {
                    textInputRef.current = null;
                    setTextInput(null);
                  }
                }}
                placeholder={t.editor.textPlaceholder}
                style={(() => {
                  const edAnn = textInput.editingId
                    ? annotations.find((a) => a.id === textInput.editingId)
                    : null;
                  const fam = edAnn ? edAnn.font_family : defaults.fontFamily;
                  const bold = edAnn ? edAnn.font_bold : defaults.fontBold;
                  const italic = edAnn ? edAnn.font_italic : defaults.fontItalic;
                  const ul = edAnn ? !!edAnn.font_underline : defaults.fontUnderline;
                  const st = edAnn ? !!edAnn.font_strikethrough : defaults.fontStrikethrough;
                  const align = edAnn ? edAnn.text_align ?? "left" : defaults.textAlign;
                  const fs = Math.max(12, Math.min(48, (edAnn ? edAnn.font_size : defaults.fontSize) * zoom));
                  const dec = [ul ? "underline" : "", st ? "line-through" : ""].filter(Boolean).join(" ") || "none";
                  return {
                    fontFamily: buildCanvasFontCss(fam),
                    fontWeight: bold ? 700 : 500,
                    fontStyle: italic ? "italic" : "normal",
                    textDecoration: dec,
                    textAlign: align,
                    fontSize: `${fs}px`,
                    lineHeight: 1.25,
                  };
                })()}
                className="min-w-[160px] rounded-md border border-blue-500 bg-slate-900/90 p-1.5 text-white outline-none shadow-xl"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="m-auto text-center text-slate-400">
          <div className="text-base font-medium mb-1">{t.editor.noCaptureTitle}</div>
          <div className="text-xs opacity-75">{t.editor.noCaptureDesc}</div>
        </div>
      )}
      {polyDraft && (
        <div className="fixed bottom-9 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-600/80 bg-slate-900/92 px-3.5 py-1.5 text-[11px] text-slate-100 shadow-2xl backdrop-blur">
          <span className="font-mono font-semibold text-sky-300">{polyDraft.points.length}</span>
          <span className="opacity-90">
            {polyDraft.kind === "polygon" ? t.editor.polyHintPolygon : t.editor.polyHintPolyline}
          </span>
          <button
            onClick={commitPolyDraft}
            className="rounded-full bg-blue-600 px-2.5 py-0.5 font-medium text-white hover:bg-blue-500"
          >
            {t.editor.polyFinish}
          </button>
          <button
            onClick={() => {
              polyDraftRef.current = null;
              setPolyDraft(null);
              setPolyHover(null);
            }}
            className="rounded-full bg-slate-700 px-2 py-0.5 hover:bg-rose-600"
          >
            {t.common.cancel}
          </button>
        </div>
      )}
    </div>
  );
}

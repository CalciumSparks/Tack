import type { Annotation, PointF } from "../../lib/types";

export type HandleKind =
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w"
  | "rotate"
  | "p1"
  | "p2"
  | "arrow_curve"
  | "curve_c1"
  | "curve_c2"
  | "callout_tail"
  | "mag_src"
  | `vertex:${number}`;

export interface HandlePoint {
  kind: HandleKind;
  x: number;
  y: number;
  cursor: string;
}

export function normalizeRect(x: number, y: number, w: number, h: number) {
  return {
    x: w < 0 ? x + w : x,
    y: h < 0 ? y + h : y,
    w: Math.abs(w),
    h: Math.abs(h),
  };
}

/** Exact local bounds (matches Rust annotation_local_bounds 1:1). */
export function getAnnotationBounds(ann: Annotation): { x: number; y: number; w: number; h: number } {
  const k = ann.kind;
  switch (k.type) {
    case "line": {
      const minX = Math.min(k.x1, k.x2);
      const minY = Math.min(k.y1, k.y2);
      const maxX = Math.max(k.x1, k.x2);
      const maxY = Math.max(k.y1, k.y2);
      return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
    }
    case "curve": {
      const minX = Math.min(k.x1, k.cx1, k.cx2, k.x2);
      const minY = Math.min(k.y1, k.cy1, k.cy2, k.y2);
      const maxX = Math.max(k.x1, k.cx1, k.cx2, k.x2);
      const maxY = Math.max(k.y1, k.cy1, k.cy2, k.y2);
      return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
    }
    case "arrow": {
      let minX = Math.min(k.x1, k.x2);
      let minY = Math.min(k.y1, k.y2);
      let maxX = Math.max(k.x1, k.x2);
      let maxY = Math.max(k.y1, k.y2);
      if (k.cx !== null && k.cy !== null) {
        minX = Math.min(minX, k.cx);
        minY = Math.min(minY, k.cy);
        maxX = Math.max(maxX, k.cx);
        maxY = Math.max(maxY, k.cy);
      }
      return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
    }
    case "rect":
    case "ellipse":
    case "blur":
    case "pixelate":
    case "spotlight":
    case "stamp":
    case "text":
    case "callout":
      return normalizeRect(k.x, k.y, k.w, k.h);
    case "step_badge": {
      const r = Math.max(10, k.radius);
      return { x: k.x - r, y: k.y - r, w: r * 2, h: r * 2 };
    }
    case "magnifier": {
      const r = Math.max(12, k.radius);
      return { x: k.dst_x - r, y: k.dst_y - r, w: r * 2, h: r * 2 };
    }
    case "freehand":
    case "highlighter":
    case "polyline":
    case "polygon": {
      if (k.points.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of k.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
    }
  }
}

export function getAnnotationCenter(ann: Annotation): PointF {
  const b = getAnnotationBounds(ann);
  return { x: b.x + b.w * 0.5, y: b.y + b.h * 0.5 };
}

export function rotatePoint(pt: PointF, center: PointF, deg: number): PointF {
  if (Math.abs(deg) < 1e-4) return { x: pt.x, y: pt.y };
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
  };
}

export function toLocalPoint(pt: PointF, ann: Annotation): PointF {
  const rot = ann.rotation ?? 0;
  if (Math.abs(rot) < 1e-4) return pt;
  return rotatePoint(pt, getAnnotationCenter(ann), -rot);
}

export function toWorldPoint(pt: PointF, ann: Annotation): PointF {
  const rot = ann.rotation ?? 0;
  if (Math.abs(rot) < 1e-4) return pt;
  return rotatePoint(pt, getAnnotationCenter(ann), rot);
}

function distToSegment(p: PointF, a: PointF, b: PointF): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distToQuadCurve(p: PointF, p0: PointF, c: PointF, p1: PointF): number {
  let minD = Infinity;
  let prev = p0;
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const cur = {
      x: mt * mt * p0.x + 2 * mt * t * c.x + t * t * p1.x,
      y: mt * mt * p0.y + 2 * mt * t * c.y + t * t * p1.y,
    };
    minD = Math.min(minD, distToSegment(p, prev, cur));
    prev = cur;
  }
  return minD;
}

function distToCubicCurve(p: PointF, p0: PointF, c1: PointF, c2: PointF, p1: PointF): number {
  let minD = Infinity;
  let prev = p0;
  const steps = 20;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const cur = {
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p1.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p1.y,
    };
    minD = Math.min(minD, distToSegment(p, prev, cur));
    prev = cur;
  }
  return minD;
}

function pointInPolygon(p: PointF, pts: PointF[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestAnnotation(worldPt: PointF, ann: Annotation, zoom: number): boolean {
  const k = ann.kind;
  const tol = Math.max(8, 10 / Math.max(0.1, zoom)) + Math.max(0, ann.stroke_width * 0.5);
  const p = toLocalPoint(worldPt, ann);

  switch (k.type) {
    case "line":
      return distToSegment(p, { x: k.x1, y: k.y1 }, { x: k.x2, y: k.y2 }) <= tol;
    case "arrow":
      if (k.cx !== null && k.cy !== null) {
        return distToQuadCurve(p, { x: k.x1, y: k.y1 }, { x: k.cx, y: k.cy }, { x: k.x2, y: k.y2 }) <= tol;
      }
      return distToSegment(p, { x: k.x1, y: k.y1 }, { x: k.x2, y: k.y2 }) <= tol;
    case "curve":
      return (
        distToCubicCurve(
          p,
          { x: k.x1, y: k.y1 },
          { x: k.cx1, y: k.cy1 },
          { x: k.cx2, y: k.cy2 },
          { x: k.x2, y: k.y2 }
        ) <= tol
      );
    case "freehand":
    case "highlighter": {
      const hTol = k.type === "highlighter" ? Math.max(tol, ann.stroke_width * 0.6 + 8) : tol;
      for (let i = 1; i < k.points.length; i++) {
        if (distToSegment(p, k.points[i - 1], k.points[i]) <= hTol) return true;
      }
      return false;
    }
    case "polyline": {
      for (let i = 1; i < k.points.length; i++) {
        if (distToSegment(p, k.points[i - 1], k.points[i]) <= tol) return true;
      }
      return false;
    }
    case "polygon": {
      if (k.points.length >= 3 && pointInPolygon(p, k.points)) return true;
      for (let i = 0; i < k.points.length; i++) {
        const next = k.points[(i + 1) % k.points.length];
        if (distToSegment(p, k.points[i], next) <= tol) return true;
      }
      return false;
    }
    case "step_badge":
      return Math.hypot(p.x - k.x, p.y - k.y) <= Math.max(10, k.radius) + tol * 0.5;
    case "magnifier":
      return (
        Math.hypot(worldPt.x - k.dst_x, worldPt.y - k.dst_y) <= Math.max(12, k.radius) + tol * 0.5 ||
        Math.hypot(worldPt.x - k.src_x, worldPt.y - k.src_y) <= 10 / zoom + 6
      );
    case "ellipse": {
      const b = normalizeRect(k.x, k.y, k.w, k.h);
      const cx = b.x + b.w * 0.5;
      const cy = b.y + b.h * 0.5;
      const rx = Math.max(6, b.w * 0.5);
      const ry = Math.max(6, b.h * 0.5);
      const norm = Math.hypot((p.x - cx) / (rx + tol * 0.4), (p.y - cy) / (ry + tol * 0.4));
      return norm <= 1.05;
    }
    case "callout": {
      const b = normalizeRect(k.x, k.y, k.w, k.h);
      const inBox =
        p.x >= b.x - tol * 0.5 &&
        p.x <= b.x + b.w + tol * 0.5 &&
        p.y >= b.y - tol * 0.5 &&
        p.y <= b.y + b.h + tol * 0.5;
      if (inBox) return true;
      const cx = b.x + b.w * 0.5;
      const cy = b.y + b.h * 0.5;
      return distToSegment(p, { x: cx, y: cy }, { x: k.tail_x, y: k.tail_y }) <= tol;
    }
    default: {
      const b = getAnnotationBounds(ann);
      return (
        p.x >= b.x - tol * 0.5 &&
        p.x <= b.x + b.w + tol * 0.5 &&
        p.y >= b.y - tol * 0.5 &&
        p.y <= b.y + b.h + tol * 0.5
      );
    }
  }
}

export function getAnnotationHandles(ann: Annotation, zoom: number): HandlePoint[] {
  const k = ann.kind;
  const b = getAnnotationBounds(ann);
  const stem = Math.max(22, 26 / Math.max(0.15, zoom));
  const handles: HandlePoint[] = [];

  const pushLocal = (kind: HandleKind, lx: number, ly: number, cursor: string) => {
    const wp = toWorldPoint({ x: lx, y: ly }, ann);
    handles.push({ kind, x: wp.x, y: wp.y, cursor });
  };

  if (k.type === "line") {
    pushLocal("p1", k.x1, k.y1, "move");
    pushLocal("p2", k.x2, k.y2, "move");
    pushLocal("rotate", b.x + b.w * 0.5, b.y - stem, "grab");
    return handles;
  }

  if (k.type === "arrow") {
    const mx = k.cx ?? (k.x1 + k.x2) * 0.5;
    const my = k.cy ?? (k.y1 + k.y2) * 0.5;
    pushLocal("p1", k.x1, k.y1, "move");
    pushLocal("p2", k.x2, k.y2, "move");
    pushLocal("arrow_curve", mx, my, "move");
    pushLocal("rotate", b.x + b.w * 0.5, b.y - stem, "grab");
    return handles;
  }

  if (k.type === "curve") {
    pushLocal("p1", k.x1, k.y1, "move");
    pushLocal("p2", k.x2, k.y2, "move");
    pushLocal("curve_c1", k.cx1, k.cy1, "move");
    pushLocal("curve_c2", k.cx2, k.cy2, "move");
    pushLocal("rotate", b.x + b.w * 0.5, b.y - stem, "grab");
    return handles;
  }

  if (k.type === "magnifier") {
    const r = Math.max(12, k.radius);
    handles.push(
      { kind: "nw", x: k.dst_x - r, y: k.dst_y - r, cursor: "nwse-resize" },
      { kind: "ne", x: k.dst_x + r, y: k.dst_y - r, cursor: "nesw-resize" },
      { kind: "se", x: k.dst_x + r, y: k.dst_y + r, cursor: "nwse-resize" },
      { kind: "sw", x: k.dst_x - r, y: k.dst_y + r, cursor: "nesw-resize" },
      { kind: "mag_src", x: k.src_x, y: k.src_y, cursor: "move" }
    );
    return handles;
  }

  if (k.type === "step_badge") {
    pushLocal("nw", b.x, b.y, "nwse-resize");
    pushLocal("ne", b.x + b.w, b.y, "nesw-resize");
    pushLocal("se", b.x + b.w, b.y + b.h, "nwse-resize");
    pushLocal("sw", b.x, b.y + b.h, "nesw-resize");
    pushLocal("rotate", b.x + b.w * 0.5, b.y - stem, "grab");
    return handles;
  }

  // Standard 8-point box handles + rotate stem
  pushLocal("nw", b.x, b.y, "nwse-resize");
  pushLocal("n", b.x + b.w * 0.5, b.y, "ns-resize");
  pushLocal("ne", b.x + b.w, b.y, "nesw-resize");
  pushLocal("e", b.x + b.w, b.y + b.h * 0.5, "ew-resize");
  pushLocal("se", b.x + b.w, b.y + b.h, "nwse-resize");
  pushLocal("s", b.x + b.w * 0.5, b.y + b.h, "ns-resize");
  pushLocal("sw", b.x, b.y + b.h, "nesw-resize");
  pushLocal("w", b.x, b.y + b.h * 0.5, "ew-resize");
  pushLocal("rotate", b.x + b.w * 0.5, b.y - stem, "grab");

  if (k.type === "callout") {
    pushLocal("callout_tail", k.tail_x, k.tail_y, "move");
  }

  if (k.type === "polyline" || k.type === "polygon") {
    k.points.forEach((pt, idx) => {
      pushLocal(`vertex:${idx}`, pt.x, pt.y, "move");
    });
  }

  return handles;
}

export function hitTestHandles(
  worldPt: PointF,
  ann: Annotation,
  zoom: number
): HandlePoint | null {
  const handles = getAnnotationHandles(ann, zoom);
  const tol = Math.max(9, 11 / Math.max(0.15, zoom));
  // Prioritize special handles over box corners
  const order = (h: HandleKind) =>
    h === "rotate" ||
    h === "callout_tail" ||
    h === "arrow_curve" ||
    h === "curve_c1" ||
    h === "curve_c2" ||
    h === "mag_src" ||
    h === "p1" ||
    h === "p2" ||
    h.startsWith("vertex:")
      ? 0
      : 1;
  const sorted = [...handles].sort((a, b) => order(a.kind) - order(b.kind));
  for (const h of sorted) {
    if (Math.hypot(worldPt.x - h.x, worldPt.y - h.y) <= tol) return h;
  }
  return null;
}

export function bakeLineArrowRotation(ann: Annotation): Annotation {
  const rot = ann.rotation ?? 0;
  if (Math.abs(rot) < 1e-4) return ann;
  const k = ann.kind;
  const c = getAnnotationCenter(ann);
  if (k.type === "line") {
    const p1 = rotatePoint({ x: k.x1, y: k.y1 }, c, rot);
    const p2 = rotatePoint({ x: k.x2, y: k.y2 }, c, rot);
    return { ...ann, rotation: 0, kind: { ...k, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y } };
  }
  if (k.type === "arrow") {
    const p1 = rotatePoint({ x: k.x1, y: k.y1 }, c, rot);
    const p2 = rotatePoint({ x: k.x2, y: k.y2 }, c, rot);
    const cp = k.cx !== null && k.cy !== null ? rotatePoint({ x: k.cx, y: k.cy }, c, rot) : null;
    return {
      ...ann,
      rotation: 0,
      kind: {
        ...k,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        cx: cp ? cp.x : null,
        cy: cp ? cp.y : null,
      },
    };
  }
  if (k.type === "curve") {
    const p1 = rotatePoint({ x: k.x1, y: k.y1 }, c, rot);
    const p2 = rotatePoint({ x: k.x2, y: k.y2 }, c, rot);
    const c1 = rotatePoint({ x: k.cx1, y: k.cy1 }, c, rot);
    const c2 = rotatePoint({ x: k.cx2, y: k.cy2 }, c, rot);
    return {
      ...ann,
      rotation: 0,
      kind: {
        ...k,
        x1: p1.x,
        y1: p1.y,
        cx1: c1.x,
        cy1: c1.y,
        cx2: c2.x,
        cy2: c2.y,
        x2: p2.x,
        y2: p2.y,
      },
    };
  }
  if (k.type === "polyline" || k.type === "polygon") {
    return {
      ...ann,
      rotation: 0,
      kind: { ...k, points: k.points.map((p) => rotatePoint(p, c, rot)) },
    };
  }
  return ann;
}

export function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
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
    case "curve":
      return {
        ...ann,
        kind: {
          ...k,
          x1: k.x1 + dx,
          y1: k.y1 + dy,
          cx1: k.cx1 + dx,
          cy1: k.cy1 + dy,
          cx2: k.cx2 + dx,
          cy2: k.cy2 + dy,
          x2: k.x2 + dx,
          y2: k.y2 + dy,
        },
      };
    case "callout":
      return {
        ...ann,
        kind: { ...k, x: k.x + dx, y: k.y + dy, tail_x: k.tail_x + dx, tail_y: k.tail_y + dy },
      };
    case "freehand":
    case "highlighter":
    case "polyline":
    case "polygon":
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

export function rotateAnnotationToPoint(
  origAnn: Annotation,
  worldPt: PointF,
  shiftKey: boolean
): Annotation {
  const c = getAnnotationCenter(origAnn);
  let deg = (Math.atan2(worldPt.y - c.y, worldPt.x - c.x) * 180) / Math.PI + 90;
  while (deg > 180) deg -= 360;
  while (deg < -180) deg += 360;
  if (shiftKey) {
    deg = Math.round(deg / 15) * 15;
  }
  return { ...origAnn, rotation: Math.round(deg) };
}

function snapAngleTo15(anchor: PointF, pt: PointF): PointF {
  const dx = pt.x - anchor.x;
  const dy = pt.y - anchor.y;
  const len = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const step = Math.PI / 12;
  const snapped = Math.round(ang / step) * step;
  return { x: anchor.x + len * Math.cos(snapped), y: anchor.y + len * Math.sin(snapped) };
}

export function resizeAnnotationByHandle(
  origAnn: Annotation,
  handle: HandleKind,
  worldPt: PointF,
  shiftKey: boolean
): Annotation {
  if (handle === "rotate") {
    return rotateAnnotationToPoint(origAnn, worldPt, shiftKey);
  }

  const k = origAnn.kind;
  const c0 = getAnnotationCenter(origAnn);
  const rot = origAnn.rotation ?? 0;

  if (k.type === "line" && (handle === "p1" || handle === "p2")) {
    const fixed = handle === "p1" ? { x: k.x2, y: k.y2 } : { x: k.x1, y: k.y1 };
    const np = shiftKey ? snapAngleTo15(fixed, worldPt) : worldPt;
    return handle === "p1"
      ? { ...origAnn, rotation: 0, kind: { ...k, x1: np.x, y1: np.y } }
      : { ...origAnn, rotation: 0, kind: { ...k, x2: np.x, y2: np.y } };
  }

  if (k.type === "arrow" && (handle === "p1" || handle === "p2" || handle === "arrow_curve")) {
    if (handle === "arrow_curve") {
      return { ...origAnn, rotation: 0, kind: { ...k, cx: worldPt.x, cy: worldPt.y } };
    }
    const fixed = handle === "p1" ? { x: k.x2, y: k.y2 } : { x: k.x1, y: k.y1 };
    const np = shiftKey ? snapAngleTo15(fixed, worldPt) : worldPt;
    return handle === "p1"
      ? { ...origAnn, rotation: 0, kind: { ...k, x1: np.x, y1: np.y } }
      : { ...origAnn, rotation: 0, kind: { ...k, x2: np.x, y2: np.y } };
  }

  if (
    k.type === "curve" &&
    (handle === "p1" || handle === "p2" || handle === "curve_c1" || handle === "curve_c2")
  ) {
    if (handle === "curve_c1") {
      return { ...origAnn, rotation: 0, kind: { ...k, cx1: worldPt.x, cy1: worldPt.y } };
    }
    if (handle === "curve_c2") {
      return { ...origAnn, rotation: 0, kind: { ...k, cx2: worldPt.x, cy2: worldPt.y } };
    }
    const fixed = handle === "p1" ? { x: k.x2, y: k.y2 } : { x: k.x1, y: k.y1 };
    const np = shiftKey ? snapAngleTo15(fixed, worldPt) : worldPt;
    return handle === "p1"
      ? { ...origAnn, rotation: 0, kind: { ...k, x1: np.x, y1: np.y } }
      : { ...origAnn, rotation: 0, kind: { ...k, x2: np.x, y2: np.y } };
  }

  if ((k.type === "polyline" || k.type === "polygon") && handle.startsWith("vertex:")) {
    const idx = parseInt(handle.slice(7), 10);
    if (!Number.isNaN(idx) && idx >= 0 && idx < k.points.length) {
      let np = worldPt;
      if (shiftKey && k.points.length >= 2) {
        const refIdx = idx > 0 ? idx - 1 : k.points.length - 1;
        np = snapAngleTo15(k.points[refIdx], worldPt);
      }
      const nextPts = k.points.map((pt, i) => (i === idx ? np : pt));
      return { ...origAnn, rotation: 0, kind: { ...k, points: nextPts } };
    }
  }

  if (k.type === "callout" && handle === "callout_tail") {
    const lp = toLocalPoint(worldPt, origAnn);
    return { ...origAnn, kind: { ...k, tail_x: lp.x, tail_y: lp.y } };
  }

  if (k.type === "magnifier") {
    if (handle === "mag_src") {
      return { ...origAnn, kind: { ...k, src_x: worldPt.x, src_y: worldPt.y } };
    }
    const r = Math.max(16, Math.min(260, Math.hypot(worldPt.x - k.dst_x, worldPt.y - k.dst_y) / Math.SQRT2));
    return { ...origAnn, kind: { ...k, radius: Math.round(r) } };
  }

  if (k.type === "step_badge") {
    const r = Math.max(10, Math.min(80, Math.hypot(worldPt.x - k.x, worldPt.y - k.y) / Math.SQRT2));
    return { ...origAnn, kind: { ...k, radius: Math.round(r) } };
  }

  // Anchor-pinned rotation-aware box resizing
  const ob = getAnnotationBounds(origAnn);
  const localPt = rotatePoint(worldPt, c0, -rot);
  let left = ob.x;
  let right = ob.x + ob.w;
  let top = ob.y;
  let bottom = ob.y + ob.h;
  const minSize = k.type === "callout" ? 40 : 12;

  if (handle.includes("w")) left = Math.min(right - minSize, localPt.x);
  if (handle.includes("e")) right = Math.max(left + minSize, localPt.x);
  if (handle.includes("n")) top = Math.min(bottom - minSize, localPt.y);
  if (handle.includes("s")) bottom = Math.max(top + minSize, localPt.y);

  let nw = Math.max(minSize, right - left);
  let nh = Math.max(minSize, bottom - top);

  if (shiftKey && ["nw", "ne", "se", "sw"].includes(handle) && ob.w > 0 && ob.h > 0) {
    const scale = Math.max(nw / ob.w, nh / ob.h);
    nw = Math.max(minSize, ob.w * scale);
    nh = Math.max(minSize, ob.h * scale);
    if (handle.includes("w")) left = right - nw;
    else right = left + nw;
    if (handle.includes("n")) top = bottom - nh;
    else bottom = top + nh;
  }

  const cLocalNew = { x: left + nw * 0.5, y: top + nh * 0.5 };
  const cWorldNew = rotatePoint(cLocalNew, c0, rot);
  const fx = cWorldNew.x - nw * 0.5;
  const fy = cWorldNew.y - nh * 0.5;

  if (k.type === "freehand" || k.type === "highlighter" || k.type === "polyline" || k.type === "polygon") {
    const sx = nw / Math.max(1, ob.w);
    const sy = nh / Math.max(1, ob.h);
    return {
      ...origAnn,
      kind: {
        ...k,
        points: k.points.map((p) => ({
          x: fx + (p.x - ob.x) * sx,
          y: fy + (p.y - ob.y) * sy,
        })),
      },
    };
  }

  if (k.type === "text") {
    const isCorner = ["nw", "ne", "se", "sw"].includes(handle);
    const scaleFactor = Math.sqrt((nw / Math.max(1, ob.w)) * (nh / Math.max(1, ob.h)));
    const nextFontSize = isCorner
      ? Math.max(8, Math.min(160, Math.round(origAnn.font_size * scaleFactor)))
      : origAnn.font_size;
    return {
      ...origAnn,
      font_size: nextFontSize,
      kind: { ...k, x: fx, y: fy, w: nw, h: nh },
    };
  }

  if (k.type === "callout") {
    // Keep callout tail tip pinned in world coordinates while resizing bubble
    const origTailWorld = rotatePoint({ x: k.tail_x, y: k.tail_y }, c0, rot);
    const newTailLocal = rotatePoint(origTailWorld, cWorldNew, -rot);
    return {
      ...origAnn,
      kind: {
        ...k,
        x: fx,
        y: fy,
        w: nw,
        h: nh,
        tail_x: newTailLocal.x,
        tail_y: newTailLocal.y,
      },
    };
  }

  if (
    k.type === "rect" ||
    k.type === "ellipse" ||
    k.type === "blur" ||
    k.type === "pixelate" ||
    k.type === "spotlight" ||
    k.type === "stamp"
  ) {
    return {
      ...origAnn,
      kind: { ...k, x: fx, y: fy, w: nw, h: nh },
    };
  }

  return origAnn;
}

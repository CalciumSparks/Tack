import { useCallback, useEffect, useRef, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Circle,
  ClipboardCopy,
  Columns2,
  Copy,
  Crop,
  Droplets,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid2x2,
  Hand,
  Highlighter,
  Layers,
  MessageSquare,
  Minus,
  MousePointer2,
  Move,
  Pencil,
  Pentagon,
  Pin,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  Sparkles,
  Spline,
  Square,
  Stamp,
  Sun,
  Trash2,
  Type,
  Undo2,
  Waypoints,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  EditorCanvas,
  FONT_FAMILIES,
  measureTextBox,
  type EditorTool,
  type PolygonPresetMode,
  type ToolDefaults,
} from "../components/editor/EditorCanvas";
import { formatBytes, hexToRgba, loadImageFromUrl, tackApi } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import type {
  Annotation,
  ArrowShaftStyle,
  ImageFormat,
  LineCapShape,
  OcrResult,
  Orientation,
  PdfPageSize,
  Rect,
  SeamStyle,
  TabSummary,
  TextAlign,
  WatermarkAnchor,
} from "../lib/types";

const TOOLS: { id: EditorTool; label: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select / Move", icon: <MousePointer2 size={16} /> },
  { id: "pan", label: "Pan Canvas", icon: <Hand size={16} /> },
  { id: "arrow", label: "Arrow", icon: <ArrowUpRight size={16} /> },
  { id: "line", label: "Line", icon: <Minus size={16} /> },
  { id: "curve", label: "Curve", icon: <Spline size={15} /> },
  { id: "polyline", label: "Polyline", icon: <Waypoints size={15} /> },
  { id: "rect", label: "Rectangle", icon: <Square size={15} /> },
  { id: "ellipse", label: "Ellipse", icon: <Circle size={15} /> },
  { id: "polygon", label: "Polygon", icon: <Pentagon size={15} /> },
  { id: "freehand", label: "Freehand Pen", icon: <Pencil size={15} /> },
  { id: "highlighter", label: "Highlighter", icon: <Highlighter size={15} /> },
  { id: "text", label: "Text", icon: <Type size={15} /> },
  { id: "callout", label: "Callout Bubble", icon: <MessageSquare size={15} /> },
  { id: "step_badge", label: "Step Number (1,2,3)", icon: <span className="text-[11px] font-bold border border-current rounded-full w-4 h-4 flex items-center justify-center">1</span> },
  { id: "blur", label: "Blur Region", icon: <Droplets size={15} /> },
  { id: "pixelate", label: "Mosaic / Pixelate", icon: <Grid2x2 size={15} /> },
  { id: "spotlight", label: "Spotlight", icon: <Sun size={15} /> },
  { id: "magnifier", label: "Magnifier Loupe", icon: <Search size={15} /> },
  { id: "stamp", label: "Stamp Badge", icon: <Stamp size={15} /> },
  { id: "crop", label: "Crop", icon: <Crop size={15} /> },
  { id: "cutout", label: "Cut-Out Strip", icon: <Scissors size={15} /> },
];

type InspectorTab = "effects" | "adjust" | "transform" | "combine" | "ocr";

export function EditorView() {
  const { t, isZh } = useI18n();
  const { isLight } = useTheme();
  const [tabs, setTabs] = useState<TabSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [, setImgUrl] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const annotationsRef = useRef<Annotation[]>(annotations);
  annotationsRef.current = annotations;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<EditorTool>("arrow");
  const [zoom, setZoom] = useState(1);
  const viewportRef = useRef({ w: 920, h: 680 });
  const loadedTabRef = useRef<string | null>(null);
  const [cropRect, setCropRect] = useState<Rect | null>(null);
  const [cutoutRange, setCutoutRange] = useState<{ start: number; end: number } | null>(null);
  const [cursorInfo, setCursorInfo] = useState("—");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("effects");
  const [showInspector, setShowInspector] = useState(true);
  const [showExport, setShowExport] = useState(false);

  const [editTextRequest, setEditTextRequest] = useState<{ id: string; nonce: number } | null>(null);

  const [defaults, setDefaults] = useState<ToolDefaults>({
    strokeHex: "#ef4444",
    fillHex: "#facc15",
    useFill: false,
    strokeWidth: 3,
    opacity: 1,
    dashStyle: "solid",
    arrowHead: "filled",
    doubleArrow: false,
    arrowShaftStyle: "uniform",
    arrowStartCap: null,
    arrowEndCap: null,
    lineStartCap: "none",
    lineEndCap: "none",
    curveStartCap: "none",
    curveEndCap: "none",
    polylineStartCap: "none",
    polylineEndCap: "none",
    polygonMode: "free",
    polygonSides: 6,
    cornerRadius: 4,
    shadow: false,
    fontSize: 18,
    fontFamily: "Microsoft YaHei",
    fontBold: false,
    fontItalic: false,
    fontUnderline: false,
    fontStrikethrough: false,
    textAlign: "left",
    useTextOutline: false,
    textOutlineHex: "#ffffff",
    textOutlineWidth: 2,
    textBgBox: false,
    blurRadius: 8,
    pixelSize: 12,
    stepNext: 1,
    stepShape: "circle",
    stampId: "approved",
    spotlightShape: "rect",
    spotlightDim: 0.55,
    magnifierZoom: 2.2,
    magnifierConnector: true,
    cutoutOrientation: "horizontal",
    cutoutSeam: "zigzag",
  });

  // Adjustments state
  const [adj, setAdj] = useState({
    brightness: 0,
    contrast: 0,
    gamma: 1,
    hue: 0,
    saturation: 0,
    lightness: 0,
  });

  // Resize state
  const [resizeW, setResizeW] = useState(800);
  const [resizeH, setResizeH] = useState(600);
  const [lockRatio, setLockRatio] = useState(true);
  const [arbAngle, setArbAngle] = useState(15);

  // Effects state
  const [captionText, setCaptionText] = useState("Tack Capture");
  const [wmText, setWmText] = useState("© Tack");
  const [wmAnchor, setWmAnchor] = useState<WatermarkAnchor>("bottom_right");
  const [tornTop, setTornTop] = useState(false);
  const [tornBottom, setTornBottom] = useState(true);
  const [tornLeft, setTornLeft] = useState(false);
  const [tornRight, setTornRight] = useState(false);
  const [tornShadow, setTornShadow] = useState(true);
  const [borderColor, setBorderColor] = useState("#3b82f6");
  const [borderWidth, setBorderWidth] = useState(4);

  // Combine & PDF state
  const [selectedCombine, setSelectedCombine] = useState<string[]>([]);
  const [combineOrient, setCombineOrient] = useState<Orientation>("horizontal");
  const [pdfSize, setPdfSize] = useState<PdfPageSize>("a4");

  // OCR state
  const [ocrLangs, setOcrLangs] = useState<string[]>([]);
  const [ocrLang, setOcrLang] = useState<string>("");
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [showOcrOverlay, setShowOcrOverlay] = useState(true);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 2600);
  };

  const computeFitZoom = useCallback((image: HTMLImageElement) => {
    const availW = Math.max(200, viewportRef.current.w - 48);
    const availH = Math.max(200, viewportRef.current.h - 48);
    const fit = Math.min(1, availW / image.naturalWidth, availH / image.naturalHeight);
    return Math.max(0.15, Math.min(1, fit));
  }, []);

  const handleViewportSize = useCallback((w: number, h: number) => {
    viewportRef.current = { w, h };
  }, []);

  const loadTab = async (id: string, preserveZoom = false) => {
    const detail = await tackApi.getTabDetail(id);
    const url = await tackApi.getCapturePngUrl(id, false);
    const loaded = await loadImageFromUrl(url);
    setImgUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return url;
    });
    setImg(loaded);
    setAnnotations(detail.annotations);
    setResizeW(loaded.naturalWidth);
    setResizeH(loaded.naturalHeight);
    setSelectedId(null);
    setCropRect(null);
    setCutoutRange(null);
    if (!preserveZoom || loadedTabRef.current !== id) {
      setZoom(computeFitZoom(loaded));
      loadedTabRef.current = id;
    }
  };

  useEffect(() => {
    tackApi.listTabs().then((list) => {
      setTabs(list);
      if (list.length > 0) {
        const last = list[list.length - 1].id;
        setActiveId(last);
        loadTab(last);
      }
    });
    tackApi.ocrListLanguages().then(setOcrLangs).catch(() => {});
    tackApi
      .takePendingOcrResult()
      .then((res) => {
        if (res) {
          setOcrResult(res);
          setInspectorTab("ocr");
          setShowInspector(true);
        }
      })
      .catch(() => {});

    const unsubs: (() => void)[] = [];
    listen<TabSummary[]>("tack://tabs-updated", (e) => {
      setTabs(e.payload);
    }).then((u) => unsubs.push(u));
    listen<string>("tack://tab-activated", (e) => {
      setActiveId(e.payload);
      loadTab(e.payload);
    }).then((u) => unsubs.push(u));
    listen<OcrResult>("tack://ocr-result", (e) => {
      setOcrResult(e.payload);
      setInspectorTab("ocr");
      setShowInspector(true);
    }).then((u) => unsubs.push(u));
    return () => unsubs.forEach((u) => u());
  }, []);

  const syncAnnotations = async (next: Annotation[]) => {
    annotationsRef.current = next;
    setAnnotations(next);
    if (activeId) {
      await tackApi.setAnnotations(activeId, next);
    }
  };

  const commitCurrentAnnotations = () => {
    if (activeId) {
      tackApi.setAnnotations(activeId, annotationsRef.current);
    }
  };

  const handleAddAnnotation = (ann: Annotation) => {
    syncAnnotations([...annotationsRef.current, ann]);
    setSelectedId(ann.id);
  };

  const handleUpdateAnnotation = (
    id: string,
    patch: (a: Annotation) => Annotation,
    commit = false
  ) => {
    const next = annotationsRef.current.map((a) => (a.id === id ? patch(a) : a));
    annotationsRef.current = next;
    setAnnotations(next);
    if (commit && activeId) {
      tackApi.setAnnotations(activeId, next);
    }
  };

  const updateStyle = (
    patchDefault: Partial<ToolDefaults>,
    patchAnn?: (a: Annotation) => Annotation,
    commit = true
  ) => {
    setDefaults((d) => ({ ...d, ...patchDefault }));
    if (selectedId && patchAnn) {
      handleUpdateAnnotation(selectedId, patchAnn, commit);
    }
  };

  const duplicateSelected = () => {
    const sel = annotationsRef.current.find((a) => a.id === selectedId);
    if (!sel) return;
    const copy: Annotation = {
      ...structuredClone(sel),
      id: crypto.randomUUID(),
      z_index: annotationsRef.current.length,
    };
    const k = copy.kind;
    if (k.type === "line") {
      k.x1 += 18; k.y1 += 18; k.x2 += 18; k.y2 += 18;
    } else if (k.type === "arrow") {
      k.x1 += 18; k.y1 += 18; k.x2 += 18; k.y2 += 18;
      if (k.cx !== null) k.cx += 18;
      if (k.cy !== null) k.cy += 18;
    } else if (k.type === "curve") {
      k.x1 += 18; k.y1 += 18; k.cx1 += 18; k.cy1 += 18;
      k.cx2 += 18; k.cy2 += 18; k.x2 += 18; k.y2 += 18;
    } else if (k.type === "callout") {
      k.x += 18; k.y += 18; k.tail_x += 18; k.tail_y += 18;
    } else if (k.type === "freehand" || k.type === "highlighter" || k.type === "polyline" || k.type === "polygon") {
      k.points = k.points.map((p) => ({ x: p.x + 18, y: p.y + 18 }));
    } else if (k.type === "magnifier") {
      k.src_x += 18; k.src_y += 18; k.dst_x += 18; k.dst_y += 18;
    } else {
      k.x += 18; k.y += 18;
    }
    syncAnnotations([...annotationsRef.current, copy]);
    setSelectedId(copy.id);
  };

  const reorderSelected = (dir: "front" | "back") => {
    if (!selectedId) return;
    const cur = annotationsRef.current;
    const target = cur.find((a) => a.id === selectedId);
    if (!target) return;
    const rest = cur.filter((a) => a.id !== selectedId);
    const next = (dir === "front" ? [...rest, target] : [target, ...rest]).map((a, idx) => ({
      ...a,
      z_index: idx,
    }));
    syncAnnotations(next);
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    syncAnnotations(annotationsRef.current.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  const applyTransform = async (op: Parameters<typeof tackApi.applyTransform>[1]) => {
    if (!activeId) return;
    await tackApi.applyTransform(activeId, op);
    await loadTab(activeId, true);
    flash(t.editor.transformToast);
  };

  const applyEffect = async (effect: Record<string, unknown>, label: string) => {
    if (!activeId) return;
    await tackApi.applyEffect(activeId, effect);
    await loadTab(activeId, true);
    flash(`${label} · ${t.common.apply}`);
  };

  const applyCrop = async () => {
    if (!activeId || !cropRect || cropRect.width < 2 || cropRect.height < 2) return;
    await applyTransform({
      op: "crop",
      rect: {
        x: Math.round(cropRect.x),
        y: Math.round(cropRect.y),
        width: Math.round(cropRect.width),
        height: Math.round(cropRect.height),
      },
    });
    setTool("select");
  };

  const applyCutout = async () => {
    if (!activeId || !cutoutRange) return;
    const s = Math.round(Math.min(cutoutRange.start, cutoutRange.end));
    const e = Math.round(Math.max(cutoutRange.start, cutoutRange.end));
    if (e - s < 2) return;
    await tackApi.applyCutout(activeId, {
      orientation: defaults.cutoutOrientation,
      start: s,
      end: e,
      seam_style: defaults.cutoutSeam,
      seam_size: 10,
      seam_color: [239, 68, 68, 255],
    });
    await loadTab(activeId, true);
    flash(t.editor.cutoutToast);
  };

  const handleOpenFile = async () => {
    const p = await openDialog({
      multiple: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif", "tiff", "tga", "ico"] }],
    });
    if (typeof p === "string") {
      const res = await tackApi.openImageFile(p);
      setActiveId(res.capture_id);
      await loadTab(res.capture_id);
    }
  };

  const runOcr = async () => {
    if (!activeId) return;
    flash(t.editor.ocrRunning);
    try {
      const res = await tackApi.ocrRecognizeTab(activeId, undefined, ocrLang || undefined);
      setOcrResult(res);
      flash(t.editor.ocrDone(res.language));
    } catch (e) {
      flash(String(e));
    }
  };

  const handleUndo = async () => {
    if (!activeId) return;
    await tackApi.undo(activeId);
    await loadTab(activeId, true);
  };

  const handleRedo = async () => {
    if (!activeId) return;
    await tackApi.redo(activeId);
    await loadTab(activeId, true);
  };

  const keyStateRef = useRef({
    activeId,
    selectedId,
    handleUndo,
    handleRedo,
    deleteSelected,
    duplicateSelected,
    loadTab,
    flash,
    copiedToast: t.editor.copiedToast,
    pastedToast: t.editor.pastedToast,
    flattenedToast: t.editor.flattenedToast,
  });
  keyStateRef.current = {
    activeId,
    selectedId,
    handleUndo,
    handleRedo,
    deleteSelected,
    duplicateSelected,
    loadTab,
    flash,
    copiedToast: t.editor.copiedToast,
    pastedToast: t.editor.pastedToast,
    flattenedToast: t.editor.flattenedToast,
  };

  useEffect(() => {
    const toolShortcutMap: Record<string, EditorTool> = {
      v: "select",
      h: "pan",
      a: "arrow",
      l: "line",
      u: "curve",
      y: "polyline",
      r: "rect",
      o: "ellipse",
      d: "polygon",
      p: "freehand",
      g: "highlighter",
      t: "text",
      c: "callout",
      n: "step_badge",
      b: "blur",
      m: "pixelate",
      k: "crop",
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const s = keyStateRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        s.handleUndo();
      } else if ((mod && key === "y") || (mod && e.shiftKey && key === "z")) {
        e.preventDefault();
        s.handleRedo();
      } else if (mod && key === "d" && s.selectedId) {
        e.preventDefault();
        s.duplicateSelected();
      } else if (mod && e.shiftKey && key === "f" && s.activeId) {
        e.preventDefault();
        tackApi.commitAnnotations(s.activeId).then(() => {
          s.loadTab(s.activeId!, true);
          s.flash(s.flattenedToast);
        });
      } else if (mod && key === "p" && s.activeId) {
        e.preventDefault();
        tackApi.pinTab(s.activeId);
      } else if (mod && key === "c" && s.activeId) {
        e.preventDefault();
        tackApi.copyTabToClipboard(s.activeId).then(() => s.flash(s.copiedToast));
      } else if (mod && key === "v") {
        e.preventDefault();
        tackApi
          .captureFromClipboard()
          .then((res) => {
            setActiveId(res.capture_id);
            s.loadTab(res.capture_id);
            s.flash(s.pastedToast);
          })
          .catch((err) => s.flash(String(err)));
      } else if (mod && key === "s" && s.activeId) {
        e.preventDefault();
        setShowExport(true);
      } else if ((e.key === "Delete" || e.key === "Backspace") && s.selectedId) {
        e.preventDefault();
        s.deleteSelected();
      } else if (e.key === "Escape") {
        setSelectedId(null);
      } else if (!mod && !e.altKey && toolShortcutMap[key]) {
        const nextTool = toolShortcutMap[key];
        setTool(nextTool);
        if (nextTool !== "select") setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeTab = tabs.find((t) => t.id === activeId);
  const inputCls = isLight
    ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)]"
    : "border-slate-600 bg-slate-900 text-slate-100";

  const selectedAnn = annotations.find((a) => a.id === selectedId) ?? null;
  const effectiveKind = selectedAnn ? selectedAnn.kind.type : tool;

  const toHex = (c: [number, number, number, number]) =>
    `#${[c[0], c[1], c[2]].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;

  const activeStrokeHex = selectedAnn ? toHex(selectedAnn.stroke_color) : defaults.strokeHex;
  const activeUseFill = selectedAnn ? selectedAnn.fill_color !== null : defaults.useFill;
  const activeFillHex = selectedAnn?.fill_color ? toHex(selectedAnn.fill_color) : defaults.fillHex;
  const activeStrokeWidth = selectedAnn ? selectedAnn.stroke_width : defaults.strokeWidth;
  const activeOpacity = selectedAnn ? selectedAnn.opacity : defaults.opacity;
  const activeDash = selectedAnn ? selectedAnn.dash_style : defaults.dashStyle;
  const activeShadow = selectedAnn ? selectedAnn.shadow : defaults.shadow;
  const activeRotation = selectedAnn ? Math.round(selectedAnn.rotation ?? 0) : 0;
  const activeFontSize = selectedAnn ? selectedAnn.font_size : defaults.fontSize;
  const activeFontFamily = selectedAnn ? selectedAnn.font_family ?? "Microsoft YaHei" : defaults.fontFamily;
  const activeBold = selectedAnn ? selectedAnn.font_bold : defaults.fontBold;
  const activeItalic = selectedAnn ? selectedAnn.font_italic : defaults.fontItalic;
  const activeUnderline = selectedAnn ? !!selectedAnn.font_underline : defaults.fontUnderline;
  const activeStrikethrough = selectedAnn ? !!selectedAnn.font_strikethrough : defaults.fontStrikethrough;
  const activeTextAlign: TextAlign = selectedAnn ? selectedAnn.text_align ?? "left" : defaults.textAlign;
  const activeUseOutline = selectedAnn
    ? selectedAnn.text_outline_color !== null &&
      selectedAnn.text_outline_color !== undefined &&
      (selectedAnn.text_outline_width ?? 0) > 0.2
    : defaults.useTextOutline;
  const activeOutlineHex = selectedAnn?.text_outline_color
    ? toHex(selectedAnn.text_outline_color)
    : defaults.textOutlineHex;
  const activeOutlineWidth = selectedAnn?.text_outline_width
    ? Math.max(1, Math.round(selectedAnn.text_outline_width))
    : defaults.textOutlineWidth;
  const refitTextBounds = (a: Annotation): Annotation => {
    if (a.kind.type !== "text" && a.kind.type !== "callout") return a;
    const { estW, estH } = measureTextBox(
      a.kind.text,
      a.font_size,
      a.font_bold,
      a.font_italic,
      a.font_family
    );
    return {
      ...a,
      kind: { ...a.kind, w: Math.max(a.kind.w, estW), h: Math.max(a.kind.h, estH) },
    };
  };
  const activeCornerRadius =
    selectedAnn?.kind.type === "rect" ? Math.round(selectedAnn.kind.corner_radius) : defaults.cornerRadius;
  const activeArrowHead =
    selectedAnn?.kind.type === "arrow" ? selectedAnn.kind.head_style : defaults.arrowHead;
  const activeDoubleArrow =
    selectedAnn?.kind.type === "arrow" ? selectedAnn.kind.double_headed : defaults.doubleArrow;
  const activeArrowShaft: ArrowShaftStyle =
    selectedAnn?.kind.type === "arrow"
      ? selectedAnn.kind.shaft_style ?? "uniform"
      : defaults.arrowShaftStyle;
  const headToCap = (hs: "filled" | "open" | "tapered"): LineCapShape =>
    hs === "open" ? "arrow_open" : hs === "tapered" ? "arrow_triangle" : "arrow_filled";
  const activeArrowEndCap: LineCapShape =
    selectedAnn?.kind.type === "arrow"
      ? selectedAnn.kind.end_cap ?? headToCap(selectedAnn.kind.head_style)
      : defaults.arrowEndCap ?? headToCap(defaults.arrowHead);
  const activeArrowStartCap: LineCapShape =
    selectedAnn?.kind.type === "arrow"
      ? selectedAnn.kind.start_cap ?? (selectedAnn.kind.double_headed ? activeArrowEndCap : "none")
      : defaults.arrowStartCap ?? (defaults.doubleArrow ? activeArrowEndCap : "none");
  const activeLineStartCap: LineCapShape =
    selectedAnn?.kind.type === "line" ? selectedAnn.kind.start_cap ?? "none" : defaults.lineStartCap;
  const activeLineEndCap: LineCapShape =
    selectedAnn?.kind.type === "line" ? selectedAnn.kind.end_cap ?? "none" : defaults.lineEndCap;
  const activeCurveStartCap: LineCapShape =
    selectedAnn?.kind.type === "curve" ? selectedAnn.kind.start_cap ?? "none" : defaults.curveStartCap;
  const activeCurveEndCap: LineCapShape =
    selectedAnn?.kind.type === "curve" ? selectedAnn.kind.end_cap ?? "none" : defaults.curveEndCap;
  const activePolylineStartCap: LineCapShape =
    selectedAnn?.kind.type === "polyline"
      ? selectedAnn.kind.start_cap ?? "none"
      : defaults.polylineStartCap;
  const activePolylineEndCap: LineCapShape =
    selectedAnn?.kind.type === "polyline"
      ? selectedAnn.kind.end_cap ?? "none"
      : defaults.polylineEndCap;
  const capOptions: [LineCapShape, string][] = [
    ["none", t.editor.capNone],
    ["arrow_filled", t.editor.capArrowFilled],
    ["arrow_open", t.editor.capArrowOpen],
    ["arrow_triangle", t.editor.capArrowTriangle],
    ["bar", t.editor.capBar],
    ["dot", t.editor.capDot],
    ["circle", t.editor.capCircle],
    ["diamond", t.editor.capDiamond],
  ];
  const activeTextBgBox =
    selectedAnn?.kind.type === "text" ? selectedAnn.kind.bg_box : defaults.textBgBox;
  const activeBlurRadius =
    selectedAnn?.kind.type === "blur" ? selectedAnn.kind.radius : defaults.blurRadius;
  const activePixelSize =
    selectedAnn?.kind.type === "pixelate" ? selectedAnn.kind.block_size : defaults.pixelSize;
  const activeMagZoom =
    selectedAnn?.kind.type === "magnifier" ? selectedAnn.kind.zoom : defaults.magnifierZoom;
  const activeMagConn =
    selectedAnn?.kind.type === "magnifier" ? selectedAnn.kind.show_connector : defaults.magnifierConnector;
  const activeSpotShape =
    selectedAnn?.kind.type === "spotlight" ? selectedAnn.kind.shape : defaults.spotlightShape;
  const activeSpotDim =
    selectedAnn?.kind.type === "spotlight" ? selectedAnn.kind.dim_opacity : defaults.spotlightDim;
  const activeStepShape =
    selectedAnn?.kind.type === "step_badge" ? selectedAnn.kind.shape : defaults.stepShape;
  const activeStepRadius =
    selectedAnn?.kind.type === "step_badge" ? Math.round(selectedAnn.kind.radius) : 16;
  const activeStampId =
    selectedAnn?.kind.type === "stamp" ? selectedAnn.kind.stamp_id : defaults.stampId;

  const supportsFill = ["rect", "ellipse", "polygon", "callout", "stamp", "step_badge", "text"].includes(effectiveKind);
  const supportsDash = ["line", "arrow", "curve", "polyline", "polygon", "rect", "ellipse", "freehand", "callout", "stamp", "text", "magnifier"].includes(effectiveKind);
  const supportsShadow = !["blur", "pixelate", "spotlight", "crop", "cutout", "pan", "select"].includes(effectiveKind);
  const toggleBtnCls = (on: boolean) =>
    `rounded border px-1.5 py-0.5 text-[11px] font-medium transition ${
      on
        ? "border-blue-500 bg-blue-600 text-white"
        : isLight
        ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)] hover:bg-slate-100"
        : "border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
    }`;

  return (
    <div className="flex h-screen w-screen flex-col bg-[var(--tack-bg)] text-[var(--tack-text)] overflow-hidden">
      {/* Top Action Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-3 gap-2">
        <div className="flex items-center gap-1.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-indigo-600">
            <div className="h-2 w-2 rounded-full bg-amber-300" />
          </div>
          <span className="text-xs font-bold tracking-tight mr-2">{t.editor.title}</span>
          <TopBtn icon={<FolderOpen size={14} />} label={t.editor.open} onClick={handleOpenFile} />
          <TopBtn icon={<Undo2 size={14} />} label={t.editor.undo} disabled={!activeTab?.can_undo} onClick={handleUndo} />
          <TopBtn icon={<Redo2 size={14} />} label={t.editor.redo} disabled={!activeTab?.can_redo} onClick={handleRedo} />
          <div className="mx-1 h-4 w-px bg-[var(--tack-border)]" />
          <TopBtn
            icon={<ClipboardCopy size={14} />}
            label={t.editor.copy}
            disabled={!activeId}
            onClick={async () => {
              if (!activeId) return;
              await tackApi.copyTabToClipboard(activeId);
              flash(t.editor.copiedToast);
            }}
          />
          <TopBtn
            icon={<Pin size={14} />}
            label={t.editor.pin}
            disabled={!activeId}
            onClick={() => activeId && tackApi.pinTab(activeId)}
          />
          <TopBtn
            icon={<Layers size={14} />}
            label={t.editor.flatten}
            disabled={!activeId || annotations.length === 0}
            onClick={async () => {
              if (!activeId) return;
              await tackApi.commitAnnotations(activeId);
              await loadTab(activeId, true);
              flash(t.editor.flattenedToast);
            }}
          />
          <TopBtn
            icon={<Save size={14} />}
            label={t.editor.export}
            primary
            disabled={!activeId}
            onClick={() => setShowExport(true)}
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            onClick={() => setZoom((z) => Math.max(0.1, z / 1.2))}
            className={`rounded p-1 ${isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"}`}
          >
            <ZoomOut size={14} />
          </button>
          <span className="w-12 text-center font-mono text-[11px]">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.min(8, z * 1.2))}
            className={`rounded p-1 ${isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"}`}
          >
            <ZoomIn size={14} />
          </button>
          <button
            disabled={!img}
            onClick={() => img && setZoom(computeFitZoom(img))}
            className={`rounded border border-[var(--tack-border)] px-1.5 py-0.5 text-[10px] disabled:opacity-40 ${
              isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"
            }`}
          >
            {t.editor.fit}
          </button>
          <button
            onClick={() => setZoom(1)}
            className={`rounded border border-[var(--tack-border)] px-1.5 py-0.5 text-[10px] ${
              isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"
            }`}
          >
            100%
          </button>
          <button
            onClick={() => setShowInspector((v) => !v)}
            className={`ml-1 rounded border px-2 py-0.5 text-[11px] ${
              showInspector
                ? isLight
                  ? "border-blue-500/50 bg-blue-500/15 text-blue-600"
                  : "border-blue-500/60 bg-blue-500/20 text-blue-300"
                : "border-[var(--tack-border)] text-[var(--tack-muted)]"
            }`}
          >
            {t.editor.inspector}
          </button>
        </div>
      </div>

      {/* Multi-Tab Strip */}
      <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--tack-border)] bg-[var(--tack-bg)] px-2">
        {tabs.map((tabItem) => (
          <div
            key={tabItem.id}
            onClick={() => {
              setActiveId(tabItem.id);
              loadTab(tabItem.id);
            }}
            className={`group flex h-6 max-w-[200px] cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11px] transition ${
              tabItem.id === activeId
                ? isLight
                  ? "bg-white text-slate-900 border border-blue-500/50 shadow-sm"
                  : "bg-[#252d43] text-white border border-blue-500/50"
                : isLight
                ? "text-[var(--tack-muted)] hover:bg-slate-200/70 hover:text-[var(--tack-text)]"
                : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
            }`}
          >
            <span className="truncate">{tabItem.title}</span>
            <button
              onClick={async (e) => {
                e.stopPropagation();
                const next = await tackApi.closeTab(tabItem.id);
                if (tabItem.id === activeId) {
                  setActiveId(next);
                  if (next) loadTab(next);
                  else {
                    setImg(null);
                    setAnnotations([]);
                  }
                }
              }}
              className="opacity-50 hover:opacity-100 hover:text-rose-400"
            >
              <X size={11} />
            </button>
          </div>
        ))}
        {tabs.length === 0 && (
          <span className="px-2 text-[11px] text-[var(--tack-muted)]">{t.editor.noTabs}</span>
        )}
      </div>

      {/* Contextual Tool Property Bar */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-3 py-1.5 text-[11px]">
        <label className="flex items-center gap-1.5">
          <span className="text-[var(--tack-muted)]">{t.editor.stroke}</span>
          <input
            type="color"
            value={activeStrokeHex}
            onChange={(e) => {
              const hex = e.target.value;
              updateStyle(
                { strokeHex: hex },
                (a) => ({ ...a, stroke_color: hexToRgba(hex, a.stroke_color[3] || 255) }),
                true
              );
            }}
            className="h-5 w-6 cursor-pointer rounded border border-[var(--tack-border)] bg-transparent"
          />
        </label>

        {supportsFill && (
          <div className="flex items-center gap-1">
            <button
              title={activeUseFill ? t.editor.filled : t.editor.hollow}
              onClick={() => {
                const nextUse = !activeUseFill;
                updateStyle(
                  { useFill: nextUse },
                  (a) => ({
                    ...a,
                    fill_color: nextUse
                      ? hexToRgba(activeFillHex, a.kind.type === "callout" ? 240 : 200)
                      : null,
                  }),
                  true
                );
              }}
              className={toggleBtnCls(activeUseFill)}
            >
              {activeUseFill ? t.editor.filled : t.editor.hollow}
            </button>
            <input
              type="color"
              value={activeFillHex}
              onChange={(e) => {
                const hex = e.target.value;
                updateStyle(
                  { fillHex: hex, useFill: true },
                  (a) => ({
                    ...a,
                    fill_color: hexToRgba(hex, a.kind.type === "callout" ? 240 : 200),
                  }),
                  true
                );
              }}
              className={`h-5 w-6 cursor-pointer rounded border border-[var(--tack-border)] bg-transparent ${
                activeUseFill ? "" : "opacity-50"
              }`}
            />
          </div>
        )}

        <label className="flex items-center gap-1">
          <span className="text-[var(--tack-muted)]">{t.editor.width}</span>
          <input
            type="range"
            min={0}
            max={24}
            step={1}
            value={activeStrokeWidth}
            onChange={(e) => {
              const w = Number(e.target.value);
              updateStyle({ strokeWidth: w }, (a) => ({ ...a, stroke_width: w }), false);
            }}
            onMouseUp={commitCurrentAnnotations}
            onPointerUp={commitCurrentAnnotations}
            onKeyUp={commitCurrentAnnotations}
            className="w-16 accent-blue-500"
          />
          <span className="w-4 font-mono text-[10px]">{activeStrokeWidth}</span>
        </label>

        {supportsDash && (
          <label className="flex items-center gap-1">
            <span className="text-[var(--tack-muted)]">{t.editor.dash}</span>
            <select
              value={activeDash}
              onChange={(e) => {
                const dash = e.target.value as ToolDefaults["dashStyle"];
                updateStyle({ dashStyle: dash }, (a) => ({ ...a, dash_style: dash }), true);
              }}
              className={`rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <option value="solid">{t.editor.dashSolid}</option>
              <option value="dashed">{t.editor.dashDashed}</option>
              <option value="dotted">{t.editor.dashDotted}</option>
            </select>
          </label>
        )}

        <label className="flex items-center gap-1">
          <span className="text-[var(--tack-muted)]">{t.editor.opacity}</span>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round(activeOpacity * 100)}
            onChange={(e) => {
              const op = Number(e.target.value) / 100;
              updateStyle({ opacity: op }, (a) => ({ ...a, opacity: op }), false);
            }}
            onMouseUp={commitCurrentAnnotations}
            onPointerUp={commitCurrentAnnotations}
            onKeyUp={commitCurrentAnnotations}
            className="w-16 accent-blue-500"
          />
          <span className="w-7 font-mono text-[10px]">{Math.round(activeOpacity * 100)}%</span>
        </label>

        {supportsShadow && (
          <button
            onClick={() => {
              const nextSh = !activeShadow;
              updateStyle({ shadow: nextSh }, (a) => ({ ...a, shadow: nextSh }), true);
            }}
            className={toggleBtnCls(activeShadow)}
          >
            {t.editor.shadow}
          </button>
        )}

        {selectedAnn && selectedAnn.kind.type !== "magnifier" && (
          <div className="flex items-center gap-1">
            <span className="text-[var(--tack-muted)]">{t.editor.rotation}</span>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={activeRotation}
              onChange={(e) => {
                const deg = Number(e.target.value);
                handleUpdateAnnotation(selectedAnn.id, (a) => ({ ...a, rotation: deg }), false);
              }}
              onMouseUp={commitCurrentAnnotations}
              onPointerUp={commitCurrentAnnotations}
              onKeyUp={commitCurrentAnnotations}
              className="w-16 accent-sky-500"
            />
            <input
              type="number"
              min={-180}
              max={180}
              value={activeRotation}
              onChange={(e) => {
                const deg = Math.max(-180, Math.min(180, Number(e.target.value) || 0));
                handleUpdateAnnotation(selectedAnn.id, (a) => ({ ...a, rotation: deg }), true);
              }}
              className={`w-12 rounded border px-1 py-0.5 font-mono text-[10px] ${inputCls}`}
            />
            <button
              onClick={() =>
                handleUpdateAnnotation(selectedAnn.id, (a) => ({ ...a, rotation: 0 }), true)
              }
              className={`rounded border px-1 py-0.5 text-[10px] ${inputCls}`}
            >
              {t.editor.resetRotation}
            </button>
          </div>
        )}

        {effectiveKind === "rect" && (
          <label className="flex items-center gap-1">
            <span className="text-[var(--tack-muted)]">{t.editor.cornerRadius}</span>
            <input
              type="number"
              min={0}
              max={64}
              value={activeCornerRadius}
              onChange={(e) => {
                const cr = Math.max(0, Math.min(64, Number(e.target.value) || 0));
                updateStyle(
                  { cornerRadius: cr },
                  (a) => (a.kind.type === "rect" ? { ...a, kind: { ...a.kind, corner_radius: cr } } : a),
                  true
                );
              }}
              className={`w-11 rounded border px-1 py-0.5 font-mono text-[10px] ${inputCls}`}
            />
          </label>
        )}

        {effectiveKind === "arrow" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {(
                [
                  ["→", "uniform", "none", "arrow_filled", "filled", false],
                  ["↔", "uniform", "arrow_filled", "arrow_filled", "filled", true],
                  ["▷", "uniform", "none", "arrow_triangle", "tapered", false],
                  [t.editor.shaftWideHead, "taper_wide_head", "none", "arrow_filled", "filled", false],
                  [t.editor.shaftWideTail, "taper_wide_tail", "none", "arrow_triangle", "tapered", false],
                  ["●→", "uniform", "dot", "arrow_filled", "filled", false],
                  ["|—|", "uniform", "bar", "bar", "filled", false],
                ] as [string, ArrowShaftStyle, LineCapShape, LineCapShape, "filled" | "open" | "tapered", boolean][]
              ).map(([label, shaft, sc, ec, hs, dbl]) => {
                const isAct = activeArrowShaft === shaft && activeArrowStartCap === sc && activeArrowEndCap === ec;
                return (
                  <button
                    key={label}
                    onClick={() =>
                      updateStyle(
                        {
                          arrowShaftStyle: shaft,
                          arrowStartCap: sc,
                          arrowEndCap: ec,
                          arrowHead: hs,
                          doubleArrow: dbl,
                        },
                        (a) =>
                          a.kind.type === "arrow"
                            ? {
                                ...a,
                                kind: {
                                  ...a.kind,
                                  shaft_style: shaft,
                                  start_cap: sc,
                                  end_cap: ec,
                                  head_style: hs,
                                  double_headed: dbl,
                                },
                              }
                            : a,
                        true
                      )
                    }
                    className={toggleBtnCls(isAct)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.shaftStyle}</span>
              <select
                value={activeArrowShaft}
                onChange={(e) => {
                  const sh = e.target.value as ArrowShaftStyle;
                  updateStyle(
                    { arrowShaftStyle: sh },
                    (a) => (a.kind.type === "arrow" ? { ...a, kind: { ...a.kind, shaft_style: sh } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                <option value="uniform">{t.editor.shaftUniform}</option>
                <option value="taper_wide_head">{t.editor.shaftWideHead}</option>
                <option value="taper_wide_tail">{t.editor.shaftWideTail}</option>
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.startCap}</span>
              <select
                value={activeArrowStartCap}
                onChange={(e) => {
                  const sc = e.target.value as LineCapShape;
                  updateStyle(
                    { arrowStartCap: sc, doubleArrow: sc !== "none" && sc === activeArrowEndCap },
                    (a) =>
                      a.kind.type === "arrow"
                        ? {
                            ...a,
                            kind: {
                              ...a.kind,
                              start_cap: sc,
                              double_headed: sc !== "none" && sc === activeArrowEndCap,
                            },
                          }
                        : a,
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.endCap}</span>
              <select
                value={activeArrowEndCap}
                onChange={(e) => {
                  const ec = e.target.value as LineCapShape;
                  const hs: "filled" | "open" | "tapered" =
                    ec === "arrow_open" ? "open" : ec === "arrow_triangle" ? "tapered" : "filled";
                  updateStyle(
                    { arrowEndCap: ec, arrowHead: hs },
                    (a) =>
                      a.kind.type === "arrow"
                        ? { ...a, kind: { ...a.kind, end_cap: ec, head_style: hs } }
                        : a,
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.arrowHead}</span>
              <select
                value={activeArrowHead}
                onChange={(e) => {
                  const hs = e.target.value as ToolDefaults["arrowHead"];
                  const ec = headToCap(hs);
                  updateStyle(
                    { arrowHead: hs, arrowEndCap: ec, ...(activeDoubleArrow ? { arrowStartCap: ec } : {}) },
                    (a) =>
                      a.kind.type === "arrow"
                        ? {
                            ...a,
                            kind: {
                              ...a.kind,
                              head_style: hs,
                              end_cap: ec,
                              ...(a.kind.double_headed ? { start_cap: ec } : {}),
                            },
                          }
                        : a,
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                <option value="filled">{t.editor.arrowFilled}</option>
                <option value="open">{t.editor.arrowOpen}</option>
                <option value="tapered">{t.editor.arrowTapered}</option>
              </select>
            </label>
            <button
              onClick={() => {
                const next = !activeDoubleArrow;
                const sc: LineCapShape = next ? activeArrowEndCap : "none";
                updateStyle(
                  { doubleArrow: next, arrowStartCap: sc },
                  (a) =>
                    a.kind.type === "arrow"
                      ? { ...a, kind: { ...a.kind, double_headed: next, start_cap: sc } }
                      : a,
                  true
                );
              }}
              className={toggleBtnCls(activeDoubleArrow)}
            >
              {t.editor.doubleArrow}
            </button>
          </div>
        )}

        {effectiveKind === "line" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {(
                [
                  ["───", "none", "none"],
                  ["|—|", "bar", "bar"],
                  ["●—●", "dot", "dot"],
                  ["○—○", "circle", "circle"],
                  ["◆—◆", "diamond", "diamond"],
                  ["◀—▶", "arrow_filled", "arrow_filled"],
                ] as [string, LineCapShape, LineCapShape][]
              ).map(([label, sc, ec]) => (
                <button
                  key={label}
                  onClick={() =>
                    updateStyle(
                      { lineStartCap: sc, lineEndCap: ec },
                      (a) =>
                        a.kind.type === "line"
                          ? { ...a, kind: { ...a.kind, start_cap: sc, end_cap: ec } }
                          : a,
                      true
                    )
                  }
                  className={toggleBtnCls(activeLineStartCap === sc && activeLineEndCap === ec)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.startCap}</span>
              <select
                value={activeLineStartCap}
                onChange={(e) => {
                  const sc = e.target.value as LineCapShape;
                  updateStyle(
                    { lineStartCap: sc },
                    (a) => (a.kind.type === "line" ? { ...a, kind: { ...a.kind, start_cap: sc } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.endCap}</span>
              <select
                value={activeLineEndCap}
                onChange={(e) => {
                  const ec = e.target.value as LineCapShape;
                  updateStyle(
                    { lineEndCap: ec },
                    (a) => (a.kind.type === "line" ? { ...a, kind: { ...a.kind, end_cap: ec } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {effectiveKind === "polyline" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {(
                [
                  ["───", "none", "none"],
                  ["──▶", "none", "arrow_filled"],
                  ["◀─▶", "arrow_filled", "arrow_filled"],
                  ["●─●", "dot", "dot"],
                  ["|─|", "bar", "bar"],
                ] as [string, LineCapShape, LineCapShape][]
              ).map(([label, sc, ec]) => (
                <button
                  key={label}
                  onClick={() =>
                    updateStyle(
                      { polylineStartCap: sc, polylineEndCap: ec },
                      (a) =>
                        a.kind.type === "polyline"
                          ? { ...a, kind: { ...a.kind, start_cap: sc, end_cap: ec } }
                          : a,
                      true
                    )
                  }
                  className={toggleBtnCls(activePolylineStartCap === sc && activePolylineEndCap === ec)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.startCap}</span>
              <select
                value={activePolylineStartCap}
                onChange={(e) => {
                  const sc = e.target.value as LineCapShape;
                  updateStyle(
                    { polylineStartCap: sc },
                    (a) => (a.kind.type === "polyline" ? { ...a, kind: { ...a.kind, start_cap: sc } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.endCap}</span>
              <select
                value={activePolylineEndCap}
                onChange={(e) => {
                  const ec = e.target.value as LineCapShape;
                  updateStyle(
                    { polylineEndCap: ec },
                    (a) => (a.kind.type === "polyline" ? { ...a, kind: { ...a.kind, end_cap: ec } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {effectiveKind === "polygon" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {(
                [
                  [t.editor.polyModeFree, "free", defaults.polygonSides],
                  [t.editor.polyTriangle, "regular", 3],
                  [t.editor.polyDiamond, "regular", 4],
                  [t.editor.polyPentagon, "regular", 5],
                  [t.editor.polyHexagon, "regular", 6],
                  [t.editor.polyStar, "star", 5],
                ] as [string, PolygonPresetMode, number][]
              ).map(([label, mode, sides]) => {
                const isAct =
                  !selectedAnn &&
                  defaults.polygonMode === mode &&
                  (mode !== "regular" || defaults.polygonSides === sides);
                return (
                  <button
                    key={label}
                    onClick={() => {
                      setTool("polygon");
                      setSelectedId(null);
                      setDefaults((d) => ({ ...d, polygonMode: mode, polygonSides: sides }));
                    }}
                    className={toggleBtnCls(isAct)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {defaults.polygonMode === "regular" && (
              <label className="flex items-center gap-1">
                <span className="text-[var(--tack-muted)]">{t.editor.polySides}</span>
                <input
                  type="number"
                  min={3}
                  max={12}
                  value={defaults.polygonSides}
                  onChange={(e) => {
                    const s = Math.max(3, Math.min(12, Number(e.target.value) || 6));
                    setDefaults((d) => ({ ...d, polygonSides: s }));
                  }}
                  className={`w-11 rounded border px-1 py-0.5 font-mono text-[10px] ${inputCls}`}
                />
              </label>
            )}
          </div>
        )}

        {effectiveKind === "curve" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              {(
                [
                  ["～", "none", "none"],
                  ["↝", "none", "arrow_filled"],
                  ["↭", "arrow_filled", "arrow_filled"],
                  ["●～●", "dot", "dot"],
                  ["|～|", "bar", "bar"],
                ] as [string, LineCapShape, LineCapShape][]
              ).map(([label, sc, ec]) => (
                <button
                  key={label}
                  onClick={() =>
                    updateStyle(
                      { curveStartCap: sc, curveEndCap: ec },
                      (a) =>
                        a.kind.type === "curve"
                          ? { ...a, kind: { ...a.kind, start_cap: sc, end_cap: ec } }
                          : a,
                      true
                    )
                  }
                  className={toggleBtnCls(activeCurveStartCap === sc && activeCurveEndCap === ec)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.startCap}</span>
              <select
                value={activeCurveStartCap}
                onChange={(e) => {
                  const sc = e.target.value as LineCapShape;
                  updateStyle(
                    { curveStartCap: sc },
                    (a) => (a.kind.type === "curve" ? { ...a, kind: { ...a.kind, start_cap: sc } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.endCap}</span>
              <select
                value={activeCurveEndCap}
                onChange={(e) => {
                  const ec = e.target.value as LineCapShape;
                  updateStyle(
                    { curveEndCap: ec },
                    (a) => (a.kind.type === "curve" ? { ...a, kind: { ...a.kind, end_cap: ec } } : a),
                    true
                  );
                }}
                className={`rounded border px-1 py-0.5 ${inputCls}`}
              >
                {capOptions.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {(effectiveKind === "text" || effectiveKind === "callout") && (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              title={t.editor.fontFamily}
              value={activeFontFamily}
              onChange={(e) => {
                const fam = e.target.value;
                updateStyle(
                  { fontFamily: fam },
                  (a) => refitTextBounds({ ...a, font_family: fam }),
                  true
                );
              }}
              style={{ fontFamily: FONT_FAMILIES.find((f) => f.value === activeFontFamily)?.css }}
              className={`max-w-[136px] rounded border px-1.5 py-0.5 text-[11px] ${inputCls}`}
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.value} value={f.value} style={{ fontFamily: f.css }}>
                  {isZh ? f.labelZh : f.labelEn}
                </option>
              ))}
            </select>
            <span className="text-[var(--tack-muted)]">{t.editor.font}</span>
            <input
              type="number"
              list="tack-font-sizes"
              min={8}
              max={144}
              value={activeFontSize}
              onChange={(e) => {
                const fs = Math.max(8, Math.min(144, Number(e.target.value) || 18));
                updateStyle(
                  { fontSize: fs },
                  (a) => refitTextBounds({ ...a, font_size: fs }),
                  true
                );
              }}
              className={`w-12 rounded border px-1 py-0.5 font-mono text-[10px] ${inputCls}`}
            />
            <datalist id="tack-font-sizes">
              {[12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72].map((sz) => (
                <option key={sz} value={sz} />
              ))}
            </datalist>
            <div className="flex items-center gap-0.5">
              <button
                title={t.editor.bold}
                onClick={() => {
                  const next = !activeBold;
                  updateStyle(
                    { fontBold: next },
                    (a) => refitTextBounds({ ...a, font_bold: next }),
                    true
                  );
                }}
                className={`${toggleBtnCls(activeBold)} font-bold px-1.5`}
              >
                B
              </button>
              <button
                title={t.editor.italic}
                onClick={() => {
                  const next = !activeItalic;
                  updateStyle({ fontItalic: next }, (a) => ({ ...a, font_italic: next }), true);
                }}
                className={`${toggleBtnCls(activeItalic)} italic px-1.5`}
              >
                I
              </button>
              <button
                title={t.editor.underline}
                onClick={() => {
                  const next = !activeUnderline;
                  updateStyle(
                    { fontUnderline: next },
                    (a) => ({ ...a, font_underline: next }),
                    true
                  );
                }}
                className={`${toggleBtnCls(activeUnderline)} underline px-1.5`}
              >
                U
              </button>
              <button
                title={t.editor.strikethrough}
                onClick={() => {
                  const next = !activeStrikethrough;
                  updateStyle(
                    { fontStrikethrough: next },
                    (a) => ({ ...a, font_strikethrough: next }),
                    true
                  );
                }}
                className={`${toggleBtnCls(activeStrikethrough)} line-through px-1.5`}
              >
                S
              </button>
            </div>
            <div className="flex items-center gap-0.5" title={t.editor.textAlign}>
              {(
                [
                  ["left", t.editor.alignLeft, <AlignLeft key="l" size={12} />],
                  ["center", t.editor.alignCenter, <AlignCenter key="c" size={12} />],
                  ["right", t.editor.alignRight, <AlignRight key="r" size={12} />],
                ] as const
              ).map(([al, title, icon]) => (
                <button
                  key={al}
                  title={title}
                  onClick={() =>
                    updateStyle({ textAlign: al }, (a) => ({ ...a, text_align: al }), true)
                  }
                  className={`${toggleBtnCls(activeTextAlign === al)} p-1`}
                >
                  {icon}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                title={t.editor.textOutline}
                onClick={() => {
                  const next = !activeUseOutline;
                  updateStyle(
                    { useTextOutline: next },
                    (a) => ({
                      ...a,
                      text_outline_color: next ? hexToRgba(activeOutlineHex, 255) : null,
                      text_outline_width: next ? Math.max(1, activeOutlineWidth) : 0,
                    }),
                    true
                  );
                }}
                className={toggleBtnCls(activeUseOutline)}
              >
                {t.editor.textOutline}
              </button>
              <input
                type="color"
                value={activeOutlineHex}
                onChange={(e) => {
                  const hex = e.target.value;
                  updateStyle(
                    { textOutlineHex: hex, useTextOutline: true },
                    (a) => ({
                      ...a,
                      text_outline_color: hexToRgba(hex, 255),
                      text_outline_width: Math.max(1, activeOutlineWidth),
                    }),
                    true
                  );
                }}
                className={`h-5 w-5 cursor-pointer rounded border border-[var(--tack-border)] bg-transparent ${
                  activeUseOutline ? "" : "opacity-50"
                }`}
              />
              {activeUseOutline && (
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={activeOutlineWidth}
                  onChange={(e) => {
                    const ow = Math.max(1, Math.min(6, Number(e.target.value) || 2));
                    updateStyle(
                      { textOutlineWidth: ow },
                      (a) => ({ ...a, text_outline_width: ow }),
                      true
                    );
                  }}
                  className={`w-10 rounded border px-1 py-0.5 font-mono text-[10px] ${inputCls}`}
                />
              )}
            </div>
            {effectiveKind === "text" && (
              <>
                <button
                  onClick={() => {
                    const next = !activeTextBgBox;
                    updateStyle(
                      { textBgBox: next },
                      (a) => (a.kind.type === "text" ? { ...a, kind: { ...a.kind, bg_box: next } } : a),
                      true
                    );
                  }}
                  className={toggleBtnCls(activeTextBgBox)}
                >
                  {t.editor.bgBox}
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    onClick={() =>
                      updateStyle(
                        { textBgBox: false, useTextOutline: false, shadow: false },
                        (a) =>
                          a.kind.type === "text"
                            ? {
                                ...a,
                                text_outline_color: null,
                                text_outline_width: 0,
                                shadow: false,
                                kind: { ...a.kind, bg_box: false },
                              }
                            : a,
                        true
                      )
                    }
                    className={toggleBtnCls(!activeTextBgBox && !activeUseOutline)}
                  >
                    {t.editor.textPresetPlain}
                  </button>
                  <button
                    onClick={() =>
                      updateStyle(
                        {
                          fontBold: true,
                          useTextOutline: true,
                          textOutlineHex: "#ffffff",
                          textOutlineWidth: 3,
                          textBgBox: false,
                          shadow: true,
                        },
                        (a) =>
                          a.kind.type === "text"
                            ? refitTextBounds({
                                ...a,
                                font_bold: true,
                                text_outline_color: [255, 255, 255, 255],
                                text_outline_width: 3,
                                shadow: true,
                                kind: { ...a.kind, bg_box: false },
                              })
                            : a,
                        true
                      )
                    }
                    className={toggleBtnCls(activeUseOutline && !activeTextBgBox)}
                  >
                    {t.editor.textPresetOutline}
                  </button>
                  <button
                    onClick={() =>
                      updateStyle(
                        {
                          textBgBox: true,
                          useFill: true,
                          fillHex: "#0f172a",
                          strokeHex: "#ffffff",
                          useTextOutline: false,
                          shadow: true,
                        },
                        (a) =>
                          a.kind.type === "text"
                            ? {
                                ...a,
                                stroke_color: [255, 255, 255, 255],
                                fill_color: [15, 23, 42, 230],
                                text_outline_color: null,
                                text_outline_width: 0,
                                shadow: true,
                                kind: { ...a.kind, bg_box: true },
                              }
                            : a,
                        true
                      )
                    }
                    className={toggleBtnCls(activeTextBgBox)}
                  >
                    {t.editor.textPresetBadge}
                  </button>
                </div>
              </>
            )}
            {effectiveKind === "callout" && (
              <div className="flex items-center gap-0.5">
                <button
                  onClick={() =>
                    updateStyle(
                      { useFill: true, fillHex: "#fffbeb", strokeHex: "#ef4444", dashStyle: "solid", shadow: true },
                      (a) => ({
                        ...a,
                        stroke_color: [239, 68, 68, 255],
                        fill_color: [255, 251, 235, 245],
                        dash_style: "solid",
                        shadow: true,
                      }),
                      true
                    )
                  }
                  className={toggleBtnCls(activeUseFill && activeFillHex === "#fffbeb")}
                >
                  {t.editor.calloutPresetClassic}
                </button>
                <button
                  onClick={() =>
                    updateStyle(
                      { useFill: true, fillHex: "#0f172a", strokeHex: "#ffffff", dashStyle: "solid", shadow: true },
                      (a) => ({
                        ...a,
                        stroke_color: [255, 255, 255, 255],
                        fill_color: [15, 23, 42, 240],
                        dash_style: "solid",
                        shadow: true,
                      }),
                      true
                    )
                  }
                  className={toggleBtnCls(activeUseFill && activeFillHex === "#0f172a")}
                >
                  {t.editor.calloutPresetDark}
                </button>
                <button
                  onClick={() =>
                    updateStyle(
                      { useFill: false, dashStyle: "dashed", shadow: false },
                      (a) => ({
                        ...a,
                        fill_color: null,
                        dash_style: "dashed",
                        shadow: false,
                      }),
                      true
                    )
                  }
                  className={toggleBtnCls(!activeUseFill)}
                >
                  {t.editor.calloutPresetHollow}
                </button>
              </div>
            )}
            {selectedAnn && (selectedAnn.kind.type === "text" || selectedAnn.kind.type === "callout") && (
              <button
                onClick={() => setEditTextRequest({ id: selectedAnn.id, nonce: Date.now() })}
                className={toggleBtnCls(false)}
              >
                {t.editor.editText}
              </button>
            )}
          </div>
        )}

        {effectiveKind === "blur" && (
          <label className="flex items-center gap-1">
            <span className="text-[var(--tack-muted)]">{t.editor.blurRadius}</span>
            <input
              type="range"
              min={2}
              max={40}
              value={activeBlurRadius}
              onChange={(e) => {
                const br = Number(e.target.value);
                updateStyle(
                  { blurRadius: br },
                  (a) => (a.kind.type === "blur" ? { ...a, kind: { ...a.kind, radius: br } } : a),
                  false
                );
              }}
              onMouseUp={commitCurrentAnnotations}
              onPointerUp={commitCurrentAnnotations}
              onKeyUp={commitCurrentAnnotations}
              className="w-16 accent-sky-500"
            />
            <span className="w-6 font-mono text-[10px]">{activeBlurRadius}px</span>
          </label>
        )}

        {effectiveKind === "pixelate" && (
          <label className="flex items-center gap-1">
            <span className="text-[var(--tack-muted)]">{t.editor.pixelSize}</span>
            <input
              type="range"
              min={4}
              max={48}
              value={activePixelSize}
              onChange={(e) => {
                const bs = Number(e.target.value);
                updateStyle(
                  { pixelSize: bs },
                  (a) => (a.kind.type === "pixelate" ? { ...a, kind: { ...a.kind, block_size: bs } } : a),
                  false
                );
              }}
              onMouseUp={commitCurrentAnnotations}
              onPointerUp={commitCurrentAnnotations}
              onKeyUp={commitCurrentAnnotations}
              className="w-16 accent-amber-500"
            />
            <span className="w-6 font-mono text-[10px]">{activePixelSize}px</span>
          </label>
        )}

        {effectiveKind === "magnifier" && (
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.magZoom}</span>
              <input
                type="range"
                min={1.5}
                max={6}
                step={0.1}
                value={activeMagZoom}
                onChange={(e) => {
                  const mz = Number(e.target.value);
                  updateStyle(
                    { magnifierZoom: mz },
                    (a) => (a.kind.type === "magnifier" ? { ...a, kind: { ...a.kind, zoom: mz } } : a),
                    false
                  );
                }}
                onMouseUp={commitCurrentAnnotations}
                onPointerUp={commitCurrentAnnotations}
                onKeyUp={commitCurrentAnnotations}
                className="w-14 accent-purple-500"
              />
              <span className="w-7 font-mono text-[10px]">{activeMagZoom.toFixed(1)}×</span>
            </label>
            <button
              onClick={() => {
                const next = !activeMagConn;
                updateStyle(
                  { magnifierConnector: next },
                  (a) => (a.kind.type === "magnifier" ? { ...a, kind: { ...a.kind, show_connector: next } } : a),
                  true
                );
              }}
              className={toggleBtnCls(activeMagConn)}
            >
              {t.editor.connector}
            </button>
          </div>
        )}

        {effectiveKind === "spotlight" && (
          <div className="flex items-center gap-1.5">
            <select
              value={activeSpotShape}
              onChange={(e) => {
                const sh = e.target.value as "rect" | "ellipse";
                updateStyle(
                  { spotlightShape: sh },
                  (a) => (a.kind.type === "spotlight" ? { ...a, kind: { ...a.kind, shape: sh } } : a),
                  true
                );
              }}
              className={`rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <option value="rect">{t.editor.spotRect}</option>
              <option value="ellipse">{t.editor.spotEllipse}</option>
            </select>
            <label className="flex items-center gap-1">
              <span className="text-[var(--tack-muted)]">{t.editor.spotDim}</span>
              <input
                type="range"
                min={15}
                max={90}
                step={5}
                value={Math.round(activeSpotDim * 100)}
                onChange={(e) => {
                  const dim = Number(e.target.value) / 100;
                  updateStyle(
                    { spotlightDim: dim },
                    (a) => (a.kind.type === "spotlight" ? { ...a, kind: { ...a.kind, dim_opacity: dim } } : a),
                    false
                  );
                }}
                onMouseUp={commitCurrentAnnotations}
                onPointerUp={commitCurrentAnnotations}
                onKeyUp={commitCurrentAnnotations}
                className="w-14 accent-slate-500"
              />
              <span className="w-7 font-mono text-[10px]">{Math.round(activeSpotDim * 100)}%</span>
            </label>
          </div>
        )}

        {effectiveKind === "step_badge" && (
          <div className="flex items-center gap-1.5">
            <select
              value={activeStepShape}
              onChange={(e) => {
                const sh = e.target.value as "circle" | "square";
                updateStyle(
                  { stepShape: sh },
                  (a) => (a.kind.type === "step_badge" ? { ...a, kind: { ...a.kind, shape: sh } } : a),
                  true
                );
              }}
              className={`rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <option value="circle">{t.editor.stepCircle}</option>
              <option value="square">{t.editor.stepSquare}</option>
            </select>
            {selectedAnn?.kind.type === "step_badge" && (
              <label className="flex items-center gap-1">
                <span className="text-[var(--tack-muted)]">{t.editor.stepRadius}</span>
                <input
                  type="range"
                  min={10}
                  max={48}
                  value={activeStepRadius}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    handleUpdateAnnotation(
                      selectedAnn.id,
                      (a) => (a.kind.type === "step_badge" ? { ...a, kind: { ...a.kind, radius: r } } : a),
                      false
                    );
                  }}
                  onMouseUp={commitCurrentAnnotations}
                  onPointerUp={commitCurrentAnnotations}
                  onKeyUp={commitCurrentAnnotations}
                  className="w-14 accent-blue-500"
                />
                <span className="w-5 font-mono text-[10px]">{activeStepRadius}</span>
              </label>
            )}
            {tool === "step_badge" && (
              <>
                <span className="text-[var(--tack-muted)]">{t.editor.nextStep} #{defaults.stepNext}</span>
                <button
                  onClick={() => setDefaults({ ...defaults, stepNext: 1 })}
                  className="rounded border border-[var(--tack-border)] px-1.5 py-0.5 hover:bg-blue-500/15"
                >
                  {t.editor.resetStep}
                </button>
              </>
            )}
          </div>
        )}

        {effectiveKind === "stamp" && (
          <select
            value={activeStampId}
            onChange={(e) => {
              const sid = e.target.value;
              updateStyle(
                { stampId: sid },
                (a) => (a.kind.type === "stamp" ? { ...a, kind: { ...a.kind, stamp_id: sid } } : a),
                true
              );
            }}
            className={`rounded border px-1.5 py-0.5 ${inputCls}`}
          >
            {["approved", "check", "cross", "bug", "wip", "warn", "info", "star"].map((st) => (
              <option key={st} value={st}>
                {st.toUpperCase()}
              </option>
            ))}
          </select>
        )}

        {tool === "crop" && cropRect && (
          <button
            onClick={applyCrop}
            className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-500"
          >
            {t.editor.applyCrop} ({Math.round(cropRect.width)}×{Math.round(cropRect.height)})
          </button>
        )}
        {tool === "cutout" && (
          <div className="flex items-center gap-2">
            <select
              value={defaults.cutoutOrientation}
              onChange={(e) => setDefaults({ ...defaults, cutoutOrientation: e.target.value as Orientation })}
              className={`rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <option value="horizontal">{t.editor.stripH}</option>
              <option value="vertical">{t.editor.stripV}</option>
            </select>
            <select
              value={defaults.cutoutSeam}
              onChange={(e) => setDefaults({ ...defaults, cutoutSeam: e.target.value as SeamStyle })}
              className={`rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <option value="seamless">{t.editor.seamSeamless}</option>
              <option value="zigzag">{t.editor.seamZigzag}</option>
              <option value="wavy">{t.editor.seamWavy}</option>
              <option value="shadow">{t.editor.seamShadow}</option>
              <option value="gap">{t.editor.seamGap}</option>
            </select>
            {cutoutRange && (
              <button
                onClick={applyCutout}
                className="rounded bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-500"
              >
                {t.editor.cutStrip}
              </button>
            )}
          </div>
        )}

        {selectedId && (
          <div className="ml-auto flex items-center gap-1">
            <button
              title={t.editor.duplicate}
              onClick={duplicateSelected}
              className={`flex items-center gap-0.5 rounded border px-1.5 py-0.5 ${inputCls}`}
            >
              <Copy size={11} />
              <span>{t.editor.duplicate}</span>
            </button>
            <button
              title={t.editor.bringFront}
              onClick={() => reorderSelected("front")}
              className={`rounded border p-1 ${inputCls}`}
            >
              <ArrowUp size={11} />
            </button>
            <button
              title={t.editor.sendBack}
              onClick={() => reorderSelected("back")}
              className={`rounded border p-1 ${inputCls}`}
            >
              <ArrowDown size={11} />
            </button>
            <button
              onClick={deleteSelected}
              className="flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-rose-500 hover:bg-rose-500/30"
            >
              <Trash2 size={12} />
              {t.editor.delete}
            </button>
          </div>
        )}
      </div>

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Left Tool Sidebar */}
        <div className="flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-[var(--tack-border)] bg-[var(--tack-panel)] py-1.5">
          {TOOLS.map((toolItem) => (
            <button
              key={toolItem.id}
              data-tool={toolItem.id}
              title={t.editor.tools[toolItem.id]}
              onClick={() => {
                setTool(toolItem.id);
                if (toolItem.id !== "select") setSelectedId(null);
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                tool === toolItem.id
                  ? "bg-blue-600 text-white shadow"
                  : isLight
                  ? "text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
                  : "text-slate-400 hover:bg-white/10 hover:text-white"
              }`}
            >
              {toolItem.icon}
            </button>
          ))}
        </div>

        {/* Center Canvas */}
        <EditorCanvas
          img={img}
          annotations={annotations}
          selectedId={selectedId}
          tool={tool}
          defaults={defaults}
          zoom={zoom}
          ocrLines={ocrResult?.lines ?? []}
          showOcrOverlay={showOcrOverlay && inspectorTab === "ocr"}
          editTextRequest={editTextRequest}
          onSelect={setSelectedId}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          cropRect={cropRect}
          onCropChange={setCropRect}
          cutoutRange={cutoutRange}
          onCutoutChange={setCutoutRange}
          onZoomChange={setZoom}
          onCursorInfo={(x, y, rgba) => setCursorInfo(`${x}, ${y} · ${rgba}`)}
          onStepIncrement={() => setDefaults((d) => ({ ...d, stepNext: d.stepNext + 1 }))}
          onViewportSize={handleViewportSize}
        />

        {/* Right Inspector Panel */}
        {showInspector && (
          <div className="flex w-72 shrink-0 flex-col border-l border-[var(--tack-border)] bg-[var(--tack-panel)] text-xs">
            <div className="grid grid-cols-5 border-b border-[var(--tack-border)] bg-[var(--tack-bg)] text-[10px] font-medium">
              {(
                [
                  ["effects", t.editor.tabEffects, <Sparkles key="e" size={12} />],
                  ["adjust", t.editor.tabAdjust, <Sun key="a" size={12} />],
                  ["transform", t.editor.tabSize, <Move key="t" size={12} />],
                  ["combine", t.editor.tabPdf, <Columns2 key="c" size={12} />],
                  ["ocr", t.editor.tabOcr, <ScanText key="o" size={12} />],
                ] as const
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  onClick={() => setInspectorTab(id)}
                  className={`flex flex-col items-center gap-0.5 py-2 transition ${
                    inspectorTab === id
                      ? isLight
                        ? "border-b-2 border-blue-600 text-blue-600 bg-[var(--tack-panel)]"
                        : "border-b-2 border-blue-500 text-blue-300 bg-[#1c2233]"
                      : "text-[var(--tack-muted)] hover:text-[var(--tack-text)]"
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {inspectorTab === "effects" && (
                <>
                  <Section title={t.editor.edgeShadow}>
                    <div className="grid grid-cols-2 gap-1.5">
                      <PanelBtn
                        label={t.editor.dropShadow}
                        onClick={() =>
                          applyEffect(
                            {
                              effect: "drop_shadow",
                              offset_x: 6,
                              offset_y: 8,
                              blur_radius: 14,
                              opacity: 0.45,
                              color: [0, 0, 0, 255],
                              background: [0, 0, 0, 0],
                            },
                            t.editor.dropShadow
                          )
                        }
                      />
                      <PanelBtn
                        label={t.editor.fadeBottom}
                        onClick={() =>
                          applyEffect(
                            {
                              effect: "fade_edge",
                              top: false,
                              right: false,
                              bottom: true,
                              left: false,
                              size: 48,
                              fade_to: null,
                            },
                            t.editor.fadeBottom
                          )
                        }
                      />
                      <PanelBtn
                        label={t.editor.reflection}
                        onClick={() =>
                          applyEffect(
                            {
                              effect: "reflection",
                              height_ratio: 0.3,
                              opacity: 0.35,
                              gap: 2,
                              background: [0, 0, 0, 0],
                            },
                            t.editor.reflection
                          )
                        }
                      />
                      <PanelBtn
                        label={t.editor.oilSketch}
                        onClick={() => applyEffect({ effect: "oil_paint", radius: 2 }, t.editor.oilSketch)}
                      />
                    </div>
                  </Section>

                  <Section title={t.editor.tornEdge}>
                    <div className="grid grid-cols-2 gap-1 text-[11px] mb-2">
                      <label className="flex items-center gap-1"><input type="checkbox" checked={tornTop} onChange={(e) => setTornTop(e.target.checked)} /> {t.editor.top}</label>
                      <label className="flex items-center gap-1"><input type="checkbox" checked={tornBottom} onChange={(e) => setTornBottom(e.target.checked)} /> {t.editor.bottom}</label>
                      <label className="flex items-center gap-1"><input type="checkbox" checked={tornLeft} onChange={(e) => setTornLeft(e.target.checked)} /> {t.editor.left}</label>
                      <label className="flex items-center gap-1"><input type="checkbox" checked={tornRight} onChange={(e) => setTornRight(e.target.checked)} /> {t.editor.right}</label>
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] mb-2">
                      <input type="checkbox" checked={tornShadow} onChange={(e) => setTornShadow(e.target.checked)} />
                      {t.editor.includeTearShadow}
                    </label>
                    <PanelBtn
                      label={t.editor.applyTornEdge}
                      full
                      onClick={() =>
                        applyEffect(
                          {
                            effect: "torn_edge",
                            top: tornTop,
                            right: tornRight,
                            bottom: tornBottom,
                            left: tornLeft,
                            tooth_size: 10,
                            shadow: tornShadow,
                          },
                          t.editor.tornEdge
                        )
                      }
                    />
                  </Section>

                  <Section title={t.editor.borderFrame}>
                    <div className="flex items-center gap-2 mb-2">
                      <input
                        type="color"
                        value={borderColor}
                        onChange={(e) => setBorderColor(e.target.value)}
                        className="h-6 w-8 rounded border border-slate-600 bg-transparent"
                      />
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={borderWidth}
                        onChange={(e) => setBorderWidth(Number(e.target.value))}
                        className={`w-16 rounded border px-2 py-1 ${inputCls}`}
                      />
                      <span className="text-[var(--tack-muted)]">px</span>
                    </div>
                    <PanelBtn
                      label={t.editor.applyBorder}
                      full
                      onClick={() =>
                        applyEffect(
                          {
                            effect: "border",
                            width: borderWidth,
                            color: hexToRgba(borderColor, 255),
                            inner_width: 0,
                            inner_color: [255, 255, 255, 255],
                            corner_radius: 0,
                          },
                          t.editor.borderFrame
                        )
                      }
                    />
                  </Section>

                  <Section title={t.editor.captionBar}>
                    <input
                      value={captionText}
                      onChange={(e) => setCaptionText(e.target.value)}
                      className={`mb-2 w-full rounded border px-2 py-1 text-xs ${inputCls}`}
                    />
                    <PanelBtn
                      label={t.editor.addCaption}
                      full
                      onClick={() =>
                        applyEffect(
                          {
                            effect: "caption_bar",
                            text: captionText,
                            position: "bottom",
                            align: "left",
                            bar_height: 36,
                            font_size: 16,
                            bg_color: [24, 28, 38, 255],
                            fg_color: [238, 241, 247, 255],
                            include_timestamp: true,
                          },
                          t.editor.captionBar
                        )
                      }
                    />
                  </Section>

                  <Section title={t.editor.watermark}>
                    <input
                      value={wmText}
                      onChange={(e) => setWmText(e.target.value)}
                      className={`mb-2 w-full rounded border px-2 py-1 text-xs ${inputCls}`}
                    />
                    <select
                      value={wmAnchor}
                      onChange={(e) => setWmAnchor(e.target.value as WatermarkAnchor)}
                      className={`mb-2 w-full rounded border px-2 py-1 ${inputCls}`}
                    >
                      <option value="bottom_right">{t.editor.wmBR}</option>
                      <option value="bottom_left">{t.editor.wmBL}</option>
                      <option value="top_right">{t.editor.wmTR}</option>
                      <option value="top_left">{t.editor.wmTL}</option>
                      <option value="center">{t.editor.wmC}</option>
                      <option value="tile">{t.editor.wmTile}</option>
                    </select>
                    <PanelBtn
                      label={t.editor.applyWatermark}
                      full
                      onClick={() =>
                        applyEffect(
                          {
                            effect: "watermark",
                            text: wmText,
                            anchor: wmAnchor,
                            opacity: 0.45,
                            font_size: 22,
                            color: [255, 255, 255, 255],
                            margin: 18,
                          },
                          t.editor.watermark
                        )
                      }
                    />
                  </Section>
                </>
              )}

              {inspectorTab === "adjust" && (
                <>
                  <Section title={t.editor.quickFilters}>
                    <div className="grid grid-cols-2 gap-1.5">
                      <PanelBtn label={t.editor.autoLevels} onClick={() => applyEffect({ effect: "auto_levels" }, t.editor.autoLevels)} />
                      <PanelBtn label={t.editor.sharpen} onClick={() => applyEffect({ effect: "sharpen", amount: 1.0 }, t.editor.sharpen)} />
                      <PanelBtn label={t.editor.grayscale} onClick={() => applyEffect({ effect: "grayscale" }, t.editor.grayscale)} />
                      <PanelBtn label={t.editor.sepia} onClick={() => applyEffect({ effect: "sepia" }, t.editor.sepia)} />
                      <PanelBtn label={t.editor.invert} onClick={() => applyEffect({ effect: "invert" }, t.editor.invert)} />
                    </div>
                  </Section>

                  <Section title={t.editor.colorAdj}>
                    {(
                      [
                        ["brightness", t.editor.brightness, -100, 100, 1],
                        ["contrast", t.editor.contrast, -100, 100, 1],
                        ["gamma", t.editor.gamma, 0.2, 3, 0.05],
                        ["hue", t.editor.hue, -180, 180, 1],
                        ["saturation", t.editor.saturation, -100, 100, 1],
                        ["lightness", t.editor.lightness, -100, 100, 1],
                      ] as const
                    ).map(([key, label, min, max, step]) => (
                      <div key={key} className="mb-2">
                        <div className="flex justify-between text-[11px] mb-0.5">
                          <span className="text-[var(--tack-muted)]">{label}</span>
                          <span className="font-mono">{adj[key]}</span>
                        </div>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={adj[key]}
                          onChange={(e) => setAdj({ ...adj, [key]: Number(e.target.value) })}
                          className="w-full accent-blue-500"
                        />
                      </div>
                    ))}
                    <div className="flex gap-1.5">
                      <div className="flex-1 min-w-0">
                        <PanelBtn
                          label={t.common.apply}
                          full
                          primary
                          onClick={async () => {
                            if (!activeId) return;
                            await tackApi.applyColorAdjustments(activeId, adj);
                            await loadTab(activeId, true);
                            flash(t.editor.adjustToast);
                          }}
                        />
                      </div>
                      <PanelBtn
                        label={t.common.reset}
                        onClick={() =>
                          setAdj({ brightness: 0, contrast: 0, gamma: 1, hue: 0, saturation: 0, lightness: 0 })
                        }
                      />
                    </div>
                  </Section>
                </>
              )}

              {inspectorTab === "transform" && (
                <>
                  <Section title={t.editor.rotateFlip}>
                    <div className="grid grid-cols-2 gap-1.5 mb-2">
                      <PanelBtn icon={<RotateCw size={12} />} label="90° CW" onClick={() => applyTransform({ op: "rotate90_cw" })} />
                      <PanelBtn icon={<RotateCcw size={12} />} label="90° CCW" onClick={() => applyTransform({ op: "rotate90_ccw" })} />
                      <PanelBtn label="180°" onClick={() => applyTransform({ op: "rotate180" })} />
                      <PanelBtn icon={<FlipHorizontal2 size={12} />} label={t.editor.flipH} onClick={() => applyTransform({ op: "flip_horizontal" })} />
                      <PanelBtn icon={<FlipVertical2 size={12} />} label={t.editor.flipV} onClick={() => applyTransform({ op: "flip_vertical" })} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        value={arbAngle}
                        onChange={(e) => setArbAngle(Number(e.target.value))}
                        className={`w-16 rounded border px-2 py-1 ${inputCls}`}
                      />
                      <span className="text-[var(--tack-muted)]">°</span>
                      <div className="flex-1 min-w-0">
                        <PanelBtn
                          label={t.editor.rotate}
                          full
                          onClick={() =>
                            applyTransform({ op: "rotate_arbitrary", degrees: arbAngle, background: [0, 0, 0, 0] })
                          }
                        />
                      </div>
                    </div>
                  </Section>

                  <Section title={t.editor.resizeImage}>
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <label className="block">
                        <span className="text-[10px] text-[var(--tack-muted)]">{t.editor.widthLabel}</span>
                        <input
                          type="number"
                          value={resizeW}
                          onChange={(e) => {
                            const nw = Math.max(1, Number(e.target.value));
                            setResizeW(nw);
                            if (lockRatio && img) {
                              setResizeH(Math.max(1, Math.round((nw * img.naturalHeight) / img.naturalWidth)));
                            }
                          }}
                          className={`mt-0.5 w-full rounded border px-2 py-1 ${inputCls}`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-[var(--tack-muted)]">{t.editor.heightLabel}</span>
                        <input
                          type="number"
                          value={resizeH}
                          onChange={(e) => {
                            const nh = Math.max(1, Number(e.target.value));
                            setResizeH(nh);
                            if (lockRatio && img) {
                              setResizeW(Math.max(1, Math.round((nh * img.naturalWidth) / img.naturalHeight)));
                            }
                          }}
                          className={`mt-0.5 w-full rounded border px-2 py-1 ${inputCls}`}
                        />
                      </label>
                    </div>
                    <label className="flex items-center gap-1.5 mb-2 text-[11px]">
                      <input type="checkbox" checked={lockRatio} onChange={(e) => setLockRatio(e.target.checked)} />
                      {t.editor.lockRatio}
                    </label>
                    <PanelBtn
                      label={t.editor.applyResize}
                      full
                      primary
                      onClick={() =>
                        applyTransform({ op: "resize", width: resizeW, height: resizeH, filter: "lanczos3" })
                      }
                    />
                  </Section>
                </>
              )}

              {inspectorTab === "combine" && (
                <>
                  <Section title={t.editor.selectOpenTabs}>
                    <div className="space-y-1 max-h-40 overflow-y-auto mb-2">
                      {tabs.map((tabItem) => (
                        <label key={tabItem.id} className={`flex items-center gap-2 rounded px-1.5 py-1 cursor-pointer ${isLight ? "hover:bg-slate-200/60" : "hover:bg-white/5"}`}>
                          <input
                            type="checkbox"
                            checked={selectedCombine.includes(tabItem.id)}
                            onChange={(e) =>
                              setSelectedCombine((prev) =>
                                e.target.checked ? [...prev, tabItem.id] : prev.filter((x) => x !== tabItem.id)
                              )
                            }
                          />
                          <span className="truncate">{tabItem.title}</span>
                        </label>
                      ))}
                    </div>
                    <select
                      value={combineOrient}
                      onChange={(e) => setCombineOrient(e.target.value as Orientation)}
                      className={`mb-2 w-full rounded border px-2 py-1 ${inputCls}`}
                    >
                      <option value="horizontal">{t.editor.sideBySide}</option>
                      <option value="vertical">{t.editor.stacked}</option>
                    </select>
                    <PanelBtn
                      label={t.editor.combineTabs}
                      full
                      disabled={selectedCombine.length < 2}
                      onClick={async () => {
                        const newId = await tackApi.combineTabs(selectedCombine, {
                          orientation: combineOrient,
                          spacing: 12,
                          alignment: "center",
                          background: [255, 255, 255, 255],
                        });
                        setActiveId(newId);
                        await loadTab(newId);
                        flash(t.editor.combinedToast);
                      }}
                    />
                  </Section>

                  <Section title={t.editor.multiPdf}>
                    <select
                      value={pdfSize}
                      onChange={(e) => setPdfSize(e.target.value as PdfPageSize)}
                      className={`mb-2 w-full rounded border px-2 py-1 ${inputCls}`}
                    >
                      <option value="a4">{t.editor.pageA4}</option>
                      <option value="letter">{t.editor.pageLetter}</option>
                      <option value="fit_image">{t.editor.pageFit}</option>
                    </select>
                    <PanelBtn
                      icon={<FileText size={12} />}
                      label={t.editor.exportPdf((selectedCombine.length ? selectedCombine : tabs.map((x) => x.id)).length)}
                      full
                      primary
                      disabled={tabs.length === 0}
                      onClick={async () => {
                        const ids = selectedCombine.length ? selectedCombine : tabs.map((x) => x.id);
                        const path = await saveDialog({
                          defaultPath: "Tack_Document.pdf",
                          filters: [{ name: "PDF", extensions: ["pdf"] }],
                        });
                        if (path) {
                          const bytes = await tackApi.exportMultiPagePdf(ids, path, {
                            page_size: pdfSize,
                            landscape: false,
                            margin_pt: 24,
                            jpeg_quality: 90,
                            title: "Tack Document",
                          });
                          flash(`PDF (${formatBytes(bytes)})`);
                        }
                      }}
                    />
                  </Section>
                </>
              )}

              {inspectorTab === "ocr" && (
                <Section title={t.editor.ocrTitle}>
                  <select
                    value={ocrLang}
                    onChange={(e) => setOcrLang(e.target.value)}
                    className={`mb-2 w-full rounded border px-2 py-1 ${inputCls}`}
                  >
                    <option value="">{t.common.systemDefault}</option>
                    {ocrLangs.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <PanelBtn icon={<ScanText size={13} />} label={t.editor.recognizeText} full primary onClick={runOcr} />
                  {ocrResult && (
                    <div className="mt-2 space-y-2">
                      <label className="flex items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={showOcrOverlay}
                          onChange={(e) => setShowOcrOverlay(e.target.checked)}
                        />
                        {t.editor.highlightLines}
                      </label>
                      <textarea
                        value={ocrResult.full_text}
                        onChange={(e) => setOcrResult({ ...ocrResult, full_text: e.target.value })}
                        rows={10}
                        className={`w-full rounded border p-2 font-mono text-[11px] leading-relaxed ${inputCls}`}
                      />
                      <PanelBtn
                        icon={<ClipboardCopy size={12} />}
                        label={t.editor.copyText}
                        full
                        onClick={() => {
                          tackApi.copyTextToClipboard(ocrResult.full_text);
                          flash(t.editor.ocrCopied);
                        }}
                      />
                    </div>
                  )}
                </Section>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Status Bar */}
      <div className="flex h-6 shrink-0 items-center justify-between border-t border-[var(--tack-border)] bg-[var(--tack-bg)] px-3 text-[11px] text-[var(--tack-muted)]">
        <div className="flex items-center gap-4">
          <span>{img ? `${img.naturalWidth} × ${img.naturalHeight} px` : t.editor.noImage}</span>
          <span>{t.editor.annotations}: {annotations.length}</span>
          <span className="font-mono">{cursorInfo}</span>
          {selectedAnn && (
            <span className="opacity-70">{t.editor.doubleClickEditHint}</span>
          )}
        </div>
        <div className={isLight ? "text-blue-600 font-medium" : "text-sky-400 font-medium"}>{statusMsg ?? t.common.ready}</div>
      </div>

      {showExport && activeId && (
        <ExportModal
          tabId={activeId}
          defaultName={activeTab?.title ?? "capture"}
          onClose={() => setShowExport(false)}
          onSaved={(msg) => {
            setShowExport(false);
            flash(msg);
          }}
        />
      )}
    </div>
  );
}

function ExportModal({
  tabId,
  defaultName,
  onClose,
  onSaved,
}: {
  tabId: string;
  defaultName: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const { t, isZh } = useI18n();
  const { isLight } = useTheme();
  const [format, setFormat] = useState<ImageFormat>("png");
  const [quality, setQuality] = useState(90);
  const [est, setEst] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    setEst(null);
    tackApi
      .estimateExportSize(tabId, format, quality)
      .then((n) => alive && setEst(n))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tabId, format, quality]);

  const doSave = async () => {
    const ext = format === "jpeg" ? "jpg" : format;
    const safeBase = defaultName.replace(/[<>:"/\\|?*]+/g, "_");
    const path = await saveDialog({
      defaultPath: `${safeBase}.${ext}`,
      filters: [{ name: format.toUpperCase(), extensions: [ext] }],
    });
    if (path) {
      const bytes = await tackApi.exportImage(tabId, path, format, quality);
      onSaved(`Exported ${formatBytes(bytes)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="w-80 rounded-2xl border border-[var(--tack-border)] bg-[var(--tack-panel)] text-[var(--tack-text)] p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{t.editor.exportImage}</h3>
          <button onClick={onClose} className="text-[var(--tack-muted)] hover:text-[var(--tack-text)]">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 text-xs">
          <label className="block">
            <span className="text-[var(--tack-muted)]">{t.editor.format}</span>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ImageFormat)}
              className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 ${
                isLight ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)]" : "border-slate-600 bg-slate-900 text-slate-100"
              }`}
            >
              {(["png", "jpeg", "webp", "bmp", "tiff", "gif", "tga", "ico", "pdf"] as ImageFormat[]).map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          {(format === "jpeg" || format === "pdf") && (
            <label className="block">
              <div className="flex justify-between">
                <span className="text-[var(--tack-muted)]">{t.editor.quality}</span>
                <span className="font-mono">{quality}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="mt-1 w-full accent-blue-500"
              />
            </label>
          )}
          <div className="flex items-center justify-between rounded-lg bg-[var(--tack-panel-2)] px-3 py-2 text-[11px]">
            <span className="text-[var(--tack-muted)]">{t.editor.estSize}</span>
            <span className={`font-mono ${isLight ? "text-blue-600" : "text-sky-300"}`}>{est !== null ? formatBytes(est) : t.editor.calculating}</span>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className={`rounded-lg px-3 py-1.5 ${isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"}`}>
              {t.common.cancel}
            </button>
            <button
              onClick={doSave}
              className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-500"
            >
              {t.common.saveAs}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TopBtn({
  icon,
  label,
  onClick,
  disabled,
  primary,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition disabled:opacity-35 ${
        primary
          ? "bg-blue-600 text-white hover:bg-blue-500"
          : "text-[var(--tack-text)] hover:bg-blue-500/15"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--tack-border)] bg-[var(--tack-panel-2)] p-2.5">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--tack-muted)]">{title}</div>
      {children}
    </div>
  );
}

function PanelBtn({
  icon,
  label,
  onClick,
  full,
  primary,
  disabled,
}: {
  icon?: React.ReactNode;
  label: string;
  onClick: () => void;
  full?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition disabled:opacity-40 ${
        full ? "w-full" : ""
      } ${
        primary
          ? "bg-blue-600 text-white hover:bg-blue-500"
          : "border border-[var(--tack-border)] bg-[var(--tack-panel)] text-[var(--tack-text)] hover:bg-blue-500/15"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

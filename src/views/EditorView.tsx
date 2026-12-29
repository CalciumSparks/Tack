import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpRight,
  Ban,
  Circle,
  ClipboardCopy,
  Columns2,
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
  Pin,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { EditorCanvas, type EditorTool, type ToolDefaults } from "../components/editor/EditorCanvas";
import { formatBytes, hexToRgba, loadImageFromUrl, tackApi } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import type {
  Annotation,
  ImageFormat,
  OcrResult,
  Orientation,
  PdfPageSize,
  Rect,
  SeamStyle,
  TabSummary,
  WatermarkAnchor,
} from "../lib/types";

const TOOLS: { id: EditorTool; label: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select / Move", icon: <MousePointer2 size={16} /> },
  { id: "pan", label: "Pan Canvas", icon: <Hand size={16} /> },
  { id: "arrow", label: "Arrow", icon: <ArrowUpRight size={16} /> },
  { id: "line", label: "Line", icon: <Minus size={16} /> },
  { id: "rect", label: "Rectangle", icon: <Square size={15} /> },
  { id: "ellipse", label: "Ellipse", icon: <Circle size={15} /> },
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
  const { t } = useI18n();
  const [tabs, setTabs] = useState<TabSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<EditorTool>("arrow");
  const [zoom, setZoom] = useState(1);
  const [cropRect, setCropRect] = useState<Rect | null>(null);
  const [cutoutRange, setCutoutRange] = useState<{ start: number; end: number } | null>(null);
  const [cursorInfo, setCursorInfo] = useState("—");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("effects");
  const [showInspector, setShowInspector] = useState(true);
  const [showExport, setShowExport] = useState(false);

  const [defaults, setDefaults] = useState<ToolDefaults>({
    strokeHex: "#ef4444",
    fillHex: "#facc15",
    useFill: false,
    strokeWidth: 3,
    opacity: 1,
    dashStyle: "solid",
    arrowHead: "filled",
    doubleArrow: false,
    fontSize: 18,
    blurRadius: 8,
    pixelSize: 12,
    stepNext: 1,
    stepShape: "circle",
    stampId: "approved",
    spotlightShape: "rect",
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

  const loadTab = async (id: string) => {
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
    setAnnotations(next);
    if (activeId) {
      await tackApi.setAnnotations(activeId, next);
    }
  };

  const handleAddAnnotation = (ann: Annotation) => {
    syncAnnotations([...annotations, ann]);
    setSelectedId(ann.id);
  };

  const handleUpdateAnnotation = (
    id: string,
    patch: (a: Annotation) => Annotation,
    commit = false
  ) => {
    setAnnotations((prev) => {
      const next = prev.map((a) => (a.id === id ? patch(a) : a));
      if (commit && activeId) {
        tackApi.setAnnotations(activeId, next);
      }
      return next;
    });
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    syncAnnotations(annotations.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  const applyTransform = async (op: Parameters<typeof tackApi.applyTransform>[1]) => {
    if (!activeId) return;
    await tackApi.applyTransform(activeId, op);
    await loadTab(activeId);
    flash("Transform applied");
  };

  const applyEffect = async (effect: Record<string, unknown>, label: string) => {
    if (!activeId) return;
    await tackApi.applyEffect(activeId, effect);
    await loadTab(activeId);
    flash(`${label} applied`);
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
    await loadTab(activeId);
    flash("Cut-out strip removed");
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
    flash("Running OCR...");
    try {
      const res = await tackApi.ocrRecognizeTab(activeId, undefined, ocrLang || undefined);
      setOcrResult(res);
      flash(`OCR done (${res.language})`);
    } catch (e) {
      flash(String(e));
    }
  };

  const handleUndo = async () => {
    if (!activeId) return;
    await tackApi.undo(activeId);
    await loadTab(activeId);
  };

  const handleRedo = async () => {
    if (!activeId) return;
    await tackApi.redo(activeId);
    await loadTab(activeId);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((mod && key === "y") || (mod && e.shiftKey && key === "z")) {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === "c" && activeId) {
        e.preventDefault();
        tackApi.copyTabToClipboard(activeId).then(() => flash("Copied to clipboard"));
      } else if (mod && key === "v") {
        e.preventDefault();
        tackApi
          .captureFromClipboard()
          .then((res) => {
            setActiveId(res.capture_id);
            loadTab(res.capture_id);
            flash("Pasted image from clipboard");
          })
          .catch((err) => flash(String(err)));
      } else if (mod && key === "s" && activeId) {
        e.preventDefault();
        setShowExport(true);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const activeTab = tabs.find((t) => t.id === activeId);

  return (
    <div className="flex h-screen w-screen flex-col bg-[#141822] text-slate-100 overflow-hidden">
      {/* Top Action Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#2b3246] bg-[#1a1f2e] px-3 gap-2">
        <div className="flex items-center gap-1.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-indigo-600">
            <div className="h-2 w-2 rounded-full bg-amber-300" />
          </div>
          <span className="text-xs font-bold tracking-tight mr-2">{t.editor.title}</span>
          <TopBtn icon={<FolderOpen size={14} />} label={t.editor.open} onClick={handleOpenFile} />
          <TopBtn icon={<Undo2 size={14} />} label={t.editor.undo} disabled={!activeTab?.can_undo} onClick={handleUndo} />
          <TopBtn icon={<Redo2 size={14} />} label={t.editor.redo} disabled={!activeTab?.can_redo} onClick={handleRedo} />
          <div className="mx-1 h-4 w-px bg-slate-700" />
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
              await loadTab(activeId);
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
            className="rounded p-1 hover:bg-white/10"
          >
            <ZoomOut size={14} />
          </button>
          <span className="w-12 text-center font-mono text-[11px]">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.min(8, z * 1.2))}
            className="rounded p-1 hover:bg-white/10"
          >
            <ZoomIn size={14} />
          </button>
          <button
            onClick={() => setZoom(1)}
            className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] hover:bg-white/10"
          >
            100%
          </button>
          <button
            onClick={() => setShowInspector((v) => !v)}
            className={`ml-1 rounded border px-2 py-0.5 text-[11px] ${
              showInspector ? "border-blue-500/60 bg-blue-500/20 text-blue-300" : "border-slate-700 text-slate-300"
            }`}
          >
            {t.editor.inspector}
          </button>
        </div>
      </div>

      {/* Multi-Tab Strip */}
      <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-[#252b3c] bg-[#161a26] px-2">
        {tabs.map((t) => (
          <div
            key={t.id}
            onClick={() => {
              setActiveId(t.id);
              loadTab(t.id);
            }}
            className={`group flex h-6 max-w-[200px] cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11px] transition ${
              t.id === activeId
                ? "bg-[#252d43] text-white border border-blue-500/50"
                : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
            }`}
          >
            <span className="truncate">{t.title}</span>
            <button
              onClick={async (e) => {
                e.stopPropagation();
                const next = await tackApi.closeTab(t.id);
                if (t.id === activeId) {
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
          <span className="px-2 text-[11px] text-slate-500">{t.editor.noTabs}</span>
        )}
      </div>

      {/* Contextual Tool Property Bar */}
      <div className="flex h-9 shrink-0 items-center gap-3 overflow-x-auto border-b border-[#252b3c] bg-[#1c2233] px-3 text-[11px]">
        <label className="flex items-center gap-1.5">
          <span className="text-slate-400">{t.editor.stroke}</span>
          <input
            type="color"
            value={defaults.strokeHex}
            onChange={(e) => setDefaults({ ...defaults, strokeHex: e.target.value })}
            className="h-5 w-6 cursor-pointer rounded border border-slate-600 bg-transparent"
          />
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={defaults.useFill}
            onChange={(e) => setDefaults({ ...defaults, useFill: e.target.checked })}
            className="accent-blue-500"
          />
          <span className="text-slate-400">{t.editor.fill}</span>
          <input
            type="color"
            value={defaults.fillHex}
            onChange={(e) => setDefaults({ ...defaults, fillHex: e.target.value })}
            className="h-5 w-6 cursor-pointer rounded border border-slate-600 bg-transparent"
          />
        </label>
        <label className="flex items-center gap-1.5">
          <span className="text-slate-400">{t.editor.width}</span>
          <input
            type="range"
            min={1}
            max={24}
            value={defaults.strokeWidth}
            onChange={(e) => setDefaults({ ...defaults, strokeWidth: Number(e.target.value) })}
            className="w-20 accent-blue-500"
          />
          <span className="w-5 font-mono">{defaults.strokeWidth}</span>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="text-slate-400">{t.editor.dash}</span>
          <select
            value={defaults.dashStyle}
            onChange={(e) => setDefaults({ ...defaults, dashStyle: e.target.value as ToolDefaults["dashStyle"] })}
            className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5"
          >
            <option value="solid">{t.editor.dashSolid}</option>
            <option value="dashed">{t.editor.dashDashed}</option>
            <option value="dotted">{t.editor.dashDotted}</option>
          </select>
        </label>
        {tool === "text" || tool === "callout" ? (
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">{t.editor.font}</span>
            <input
              type="number"
              min={8}
              max={96}
              value={defaults.fontSize}
              onChange={(e) => setDefaults({ ...defaults, fontSize: Number(e.target.value) })}
              className="w-12 rounded border border-slate-600 bg-slate-800 px-1 py-0.5"
            />
          </label>
        ) : null}
        {tool === "step_badge" && (
          <div className="flex items-center gap-2">
            <span className="text-slate-400">{t.editor.nextStep} #{defaults.stepNext}</span>
            <button
              onClick={() => setDefaults({ ...defaults, stepNext: 1 })}
              className="rounded border border-slate-600 px-1.5 py-0.5 hover:bg-white/10"
            >
              {t.editor.resetStep}
            </button>
          </div>
        )}
        {tool === "stamp" && (
          <select
            value={defaults.stampId}
            onChange={(e) => setDefaults({ ...defaults, stampId: e.target.value })}
            className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5"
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
              className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5"
            >
              <option value="horizontal">{t.editor.stripH}</option>
              <option value="vertical">{t.editor.stripV}</option>
            </select>
            <select
              value={defaults.cutoutSeam}
              onChange={(e) => setDefaults({ ...defaults, cutoutSeam: e.target.value as SeamStyle })}
              className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5"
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
          <button
            onClick={deleteSelected}
            className="ml-auto flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-rose-300 hover:bg-rose-500/35"
          >
            <Trash2 size={12} />
            {t.editor.delete}
          </button>
        )}
      </div>

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Left Tool Sidebar */}
        <div className="flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-[#252b3c] bg-[#181d2b] py-1.5">
          {TOOLS.map((toolItem) => (
            <button
              key={toolItem.id}
              title={t.editor.tools[toolItem.id]}
              onClick={() => setTool(toolItem.id)}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                tool === toolItem.id
                  ? "bg-blue-600 text-white shadow"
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
        />

        {/* Right Inspector Panel */}
        {showInspector && (
          <div className="flex w-72 shrink-0 flex-col border-l border-[#252b3c] bg-[#181d2b] text-xs">
            <div className="grid grid-cols-5 border-b border-[#252b3c] bg-[#151926] text-[10px] font-medium">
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
                      ? "border-b-2 border-blue-500 text-blue-300 bg-[#1c2233]"
                      : "text-slate-400 hover:text-slate-200"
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
                        className="w-16 rounded border border-slate-600 bg-slate-800 px-2 py-1"
                      />
                      <span className="text-slate-400">px</span>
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
                      className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs"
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
                      className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs"
                    />
                    <select
                      value={wmAnchor}
                      onChange={(e) => setWmAnchor(e.target.value as WatermarkAnchor)}
                      className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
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
                          <span className="text-slate-400">{label}</span>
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
                      <PanelBtn
                        label={t.common.apply}
                        full
                        primary
                        onClick={async () => {
                          if (!activeId) return;
                          await tackApi.applyColorAdjustments(activeId, adj);
                          await loadTab(activeId);
                          flash(t.editor.adjustToast);
                        }}
                      />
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
                        className="w-16 rounded border border-slate-600 bg-slate-900 px-2 py-1"
                      />
                      <span className="text-slate-400">°</span>
                      <PanelBtn
                        label={t.editor.rotate}
                        full
                        onClick={() =>
                          applyTransform({ op: "rotate_arbitrary", degrees: arbAngle, background: [0, 0, 0, 0] })
                        }
                      />
                    </div>
                  </Section>

                  <Section title={t.editor.resizeImage}>
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <label className="block">
                        <span className="text-[10px] text-slate-400">{t.editor.widthLabel}</span>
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
                          className="mt-0.5 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-400">{t.editor.heightLabel}</span>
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
                          className="mt-0.5 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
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
                        <label key={tabItem.id} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-white/5 cursor-pointer">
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
                      className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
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
                      className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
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
                    className="mb-2 w-full rounded border border-slate-600 bg-slate-900 px-2 py-1"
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
                        className="w-full rounded border border-slate-600 bg-slate-900 p-2 font-mono text-[11px] leading-relaxed"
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
      <div className="flex h-6 shrink-0 items-center justify-between border-t border-[#252b3c] bg-[#141822] px-3 text-[11px] text-slate-400">
        <div className="flex items-center gap-4">
          <span>{img ? `${img.naturalWidth} × ${img.naturalHeight} px` : t.editor.noImage}</span>
          <span>{t.editor.annotations}: {annotations.length}</span>
          <span className="font-mono">{cursorInfo}</span>
        </div>
        <div className="text-sky-400 font-medium">{statusMsg ?? t.common.ready}</div>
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
  const { t } = useI18n();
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-80 rounded-2xl border border-slate-600 bg-[#1a1f2e] p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{t.editor.exportImage}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 text-xs">
          <label className="block">
            <span className="text-slate-400">{t.editor.format}</span>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ImageFormat)}
              className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-1.5"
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
                <span className="text-slate-400">{t.editor.quality}</span>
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
          <div className="flex items-center justify-between rounded-lg bg-slate-900/70 px-3 py-2 text-[11px]">
            <span className="text-slate-400">{t.editor.estSize}</span>
            <span className="font-mono text-sky-300">{est !== null ? formatBytes(est) : t.editor.calculating}</span>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="rounded-lg px-3 py-1.5 hover:bg-white/10">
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
      className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
        primary
          ? "bg-blue-600 text-white hover:bg-blue-500"
          : "text-slate-200 hover:bg-white/10"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[#2a3146] bg-[#1e2436] p-2.5">
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{title}</div>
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
      className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${
        full ? "w-full" : ""
      } ${
        primary
          ? "bg-blue-600 text-white hover:bg-blue-500"
          : "border border-slate-600/70 bg-slate-800/80 text-slate-200 hover:bg-slate-700"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

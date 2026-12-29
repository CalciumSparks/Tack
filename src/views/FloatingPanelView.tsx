import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import {
  AppWindow,
  BoxSelect,
  ChevronDown,
  ClipboardPaste,
  Crop,
  Crosshair,
  Film,
  Focus,
  FolderOpen,
  Lasso,
  Maximize2,
  Minimize2,
  MousePointer2,
  PanelLeftClose,
  PenTool,
  Pipette,
  Repeat,
  Ruler,
  ScanText,
  ScrollText,
  Search,
  Send,
  Settings,
  Square,
  Video,
  Wrench,
  X,
} from "lucide-react";
import { tackApi } from "../lib/tauri";
import { startWindowDragOnMouseDown } from "../lib/drag";
import { useI18n } from "../lib/i18n";
import type { AppSettings, CaptureMode, OutputTarget, ScrollProgressPayload } from "../lib/types";

export function FloatingPanelView() {
  const { t, isZh } = useI18n();
  const OUTPUT_OPTIONS: { id: OutputTarget; label: string }[] = [
    { id: "editor", label: t.panel.outEditor },
    { id: "clipboard", label: t.panel.outClipboard },
    { id: "file_auto_save", label: t.panel.outAutoSave },
    { id: "pin", label: t.panel.outPin },
    { id: "ocr", label: t.panel.outOcr },
  ];
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [menu, setMenu] = useState<"none" | "output" | "tools">("none");
  const [toast, setToast] = useState<string | null>(null);
  const [docked, setDocked] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState<ScrollProgressPayload | null>(null);

  useEffect(() => {
    tackApi.syncTrayLocale(isZh).catch(() => {});
  }, [isZh]);

  useEffect(() => {
    tackApi.getSettings().then(setSettings).catch(() => {});
    const unsubs: (() => void)[] = [];
    listen<AppSettings>("tack://settings-updated", (e) => setSettings(e.payload)).then((u) =>
      unsubs.push(u)
    );
    listen<string>("tack://toast", (e) => {
      setToast(e.payload);
      setTimeout(() => setToast(null), 2600);
    }).then((u) => unsubs.push(u));
    listen<string | null>("tack://dock-changed", (e) => setDocked(e.payload)).then((u) =>
      unsubs.push(u)
    );
    listen<ScrollProgressPayload>("tack://scroll-progress", (e) => {
      setScrollState(e.payload.active ? e.payload : null);
    }).then((u) => unsubs.push(u));
    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => {
    if (docked) return;
    const height = menu === "none" ? 48 : 396;
    getCurrentWindow().setSize(new LogicalSize(528, height)).catch(() => {});
  }, [menu, docked]);

  const trigger = async (mode: CaptureMode) => {
    setMenu("none");
    try {
      await tackApi.triggerCapture(mode);
    } catch (e) {
      setToast(String(e));
      setTimeout(() => setToast(null), 2800);
    }
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    await tackApi.saveSettings(next);
  };

  const openFile = async () => {
    setMenu("none");
    const path = await openDialog({
      multiple: false,
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif", "tiff", "tga", "ico"],
        },
      ],
    });
    if (typeof path === "string") {
      await tackApi.openImageFile(path);
    }
  };

  const openClipboard = async () => {
    setMenu("none");
    try {
      await tackApi.captureFromClipboard();
    } catch (e) {
      setToast(String(e));
      setTimeout(() => setToast(null), 2600);
    }
  };

  if (docked) {
    return (
      <div
        onClick={() => tackApi.togglePanelDock(null)}
        title={t.panel.restoreHint}
        className="flex h-full w-full cursor-pointer flex-col items-center justify-center rounded-md border border-blue-400/50 bg-[#1a2234]/95 text-blue-300 shadow-lg hover:bg-blue-600/80 hover:text-white transition"
      >
        <div className="h-2.5 w-2.5 rounded-full bg-amber-400 mb-2 shadow" />
        <span className="text-[10px] font-bold tracking-widest [writing-mode:vertical-rl]">TACK</span>
      </div>
    );
  }

  const isLight = settings?.theme === "light";

  return (
    <div className="flex h-screen w-screen flex-col bg-transparent overflow-hidden">
      <div
        onMouseDown={startWindowDragOnMouseDown}
        data-tauri-drag-region
        className={`relative flex h-[48px] w-full shrink-0 items-center gap-0.5 rounded-xl border px-1.5 shadow-2xl backdrop-blur-md cursor-grab active:cursor-grabbing ${
          isLight
            ? "theme-light border-slate-300 bg-white/95 text-slate-800"
            : "border-[#36405a] bg-[#181d2a]/95 text-slate-100"
        }`}
      >
      {/* Drag Handle & Tack Emblem */}
      <div
        data-tauri-drag-region
        onDoubleClick={() => tackApi.openEditorWindow()}
        title={t.panel.dragHint}
        className="flex h-8 cursor-grab items-center gap-1.5 rounded-lg px-1.5 active:cursor-grabbing hover:bg-white/5"
      >
        <div className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-indigo-600 shadow-sm pointer-events-none">
          <div className="h-2 w-2 rounded-full bg-amber-300 ring-2 ring-white/80" />
        </div>
        <span className="text-[11px] font-bold tracking-tight pointer-events-none pr-0.5">Tack</span>
      </div>

      <div className="mx-0.5 h-5 w-px bg-current opacity-15" />

      {/* 7 Core Capture Modes */}
      <IconBtn title={t.panel.capActive} onClick={() => trigger("active_window")} icon={<AppWindow size={15} />} />
      <IconBtn title={t.panel.capWindow} onClick={() => trigger("window_object")} icon={<BoxSelect size={15} />} />
      <IconBtn title={t.panel.capRegion} onClick={() => trigger("region")} icon={<Crop size={15} />} accent />
      <IconBtn title={t.panel.capFreehand} onClick={() => trigger("freehand")} icon={<Lasso size={15} />} />
      <IconBtn title={t.panel.capFull} onClick={() => trigger("full_screen")} icon={<Maximize2 size={15} />} />
      <IconBtn title={t.panel.capScroll} onClick={() => trigger("scrolling")} icon={<ScrollText size={15} />} />
      <IconBtn title={t.panel.capFixed} onClick={() => trigger("fixed_size")} icon={<Square size={14} />} />

      <div className="mx-0.5 h-5 w-px bg-current opacity-15" />

      {/* Screen Recorder */}
      <IconBtn
        title={t.panel.recorder}
        onClick={() => {
          setMenu("none");
          tackApi.openToolWindow("recorder");
        }}
        icon={<Video size={15} className="text-rose-400" />}
      />

      {/* Output Target Menu */}
      <div className="relative">
        <button
          title={`${t.panel.output}: ${settings?.default_output ?? "editor"}`}
          onClick={() => setMenu(menu === "output" ? "none" : "output")}
          className="flex h-8 items-center gap-0.5 rounded-lg px-1.5 text-xs hover:bg-blue-500/20 transition"
        >
          <Send size={14} className="text-sky-400" />
          <ChevronDown size={11} className="opacity-60" />
        </button>
      </div>

      {/* Tools & Utilities Menu */}
      <div className="relative">
        <button
          title={t.panel.toolsTitle}
          onClick={() => setMenu(menu === "tools" ? "none" : "tools")}
          className="flex h-8 items-center gap-0.5 rounded-lg px-1.5 text-xs hover:bg-blue-500/20 transition"
        >
          <Wrench size={14} className="text-amber-300" />
          <ChevronDown size={11} className="opacity-60" />
        </button>
      </div>

      {/* OCR Quick Button */}
      <IconBtn
        title={t.panel.ocr}
        onClick={() => trigger("ocr_region")}
        icon={<ScanText size={14} />}
      />

      <div className="mx-0.5 h-5 w-px bg-current opacity-15" />

      {/* Settings, Dock, Minimize, Close */}
      <IconBtn
        title={t.panel.settings}
        onClick={() => {
          setMenu("none");
          tackApi.openToolWindow("settings");
        }}
        icon={<Settings size={14} />}
      />
      <IconBtn title={t.panel.dockEdge} onClick={() => tackApi.togglePanelDock("right")} icon={<PanelLeftClose size={14} />} />
      <IconBtn title={t.panel.hideTray} onClick={() => getCurrentWindow().hide()} icon={<Minimize2 size={13} />} />
      <IconBtn title={t.panel.openEditor} onClick={() => tackApi.openEditorWindow()} icon={<MousePointer2 size={13} />} />
      <IconBtn title={t.panel.quit} onClick={() => getCurrentWindow().close()} icon={<X size={13} />} danger />

      {/* Scroll Capture Progress Pill */}
      {scrollState && (
        <div className="fixed inset-x-1 top-0 bottom-0 z-50 flex items-center justify-between rounded-xl bg-blue-600 px-3 text-xs font-medium text-white shadow-xl">
          <span>{scrollState.message}</span>
          <button
            onClick={() => tackApi.stopScrollingCapture()}
            className="rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-semibold hover:bg-white/30"
          >
            {t.panel.stopStitch}
          </button>
        </div>
      )}

      {/* Subtle Inline Toast Pill (never clipped by 48px bar) */}
      {toast && !scrollState && (
        <div
          onClick={() => setToast(null)}
          className="absolute inset-x-1 top-1 bottom-1 z-50 flex cursor-pointer items-center justify-center rounded-lg border border-sky-400/50 bg-slate-900/95 px-3 text-[11px] font-medium text-sky-100 shadow-lg"
        >
          <span className="truncate">{toast}</span>
        </div>
      )}
      </div>

      {/* Expandable Dropdown Area Below 48px Bar */}
      {menu !== "none" && (
        <div
          className="relative flex-1 bg-transparent pt-1.5"
          onClick={() => setMenu("none")}
        >
          {menu === "output" && (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`ml-auto mr-24 w-56 rounded-xl border p-1.5 text-xs shadow-2xl ${
                isLight
                  ? "border-slate-300 bg-white/98 text-slate-800"
                  : "border-slate-600/70 bg-[#1a1f2e]/98 text-slate-100"
              }`}
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {t.panel.outputTitle}
              </div>
              {OUTPUT_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  onClick={() => {
                    updateSettings({ default_output: o.id });
                    setMenu("none");
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-blue-500/25 ${
                    settings?.default_output === o.id ? "bg-blue-500/20 text-blue-400 font-medium" : ""
                  }`}
                >
                  <span>{o.label}</span>
                  {settings?.default_output === o.id && <span className="text-blue-400">●</span>}
                </button>
              ))}
              <div className="my-1 h-px bg-slate-700/50" />
              <label className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1 hover:bg-white/5">
                <span className="opacity-80">{t.panel.includeCursor}</span>
                <input
                  type="checkbox"
                  checked={settings?.include_cursor ?? false}
                  onChange={(e) => updateSettings({ include_cursor: e.target.checked })}
                  className="accent-blue-500"
                />
              </label>
              <div className="flex items-center justify-between px-2 py-1">
                <span className="opacity-80">{t.panel.delaySec}</span>
                <select
                  value={settings?.capture_delay_secs ?? 0}
                  onChange={(e) => updateSettings({ capture_delay_secs: Number(e.target.value) })}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-white border border-slate-600"
                >
                  {[0, 1, 2, 3, 5, 10].map((s) => (
                    <option key={s} value={s}>
                      {s}s
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {menu === "tools" && (
            <div
              onClick={(e) => e.stopPropagation()}
              className={`ml-auto mr-12 w-52 rounded-xl border p-1.5 text-xs shadow-2xl ${
                isLight
                  ? "border-slate-300 bg-white/98 text-slate-800"
                  : "border-slate-600/70 bg-[#1a1f2e]/98 text-slate-100"
              }`}
            >
              <ToolItem icon={<Search size={13} />} label={t.panel.magnifier} onClick={() => { setMenu("none"); tackApi.openToolWindow("magnifier"); }} />
              <ToolItem icon={<Pipette size={13} />} label={t.panel.colorPicker} onClick={() => { setMenu("none"); tackApi.openToolWindow("colorpicker"); }} />
              <ToolItem icon={<Ruler size={13} />} label={t.panel.ruler} onClick={() => { setMenu("none"); tackApi.openToolWindow("ruler"); }} />
              <ToolItem icon={<Crosshair size={13} />} label={t.panel.crosshair} onClick={() => { setMenu("none"); tackApi.openToolWindow("crosshair"); }} />
              <ToolItem icon={<Focus size={13} />} label={t.panel.focus} onClick={() => { setMenu("none"); tackApi.openToolWindow("focus"); }} />
              <ToolItem icon={<PenTool size={13} />} label={t.panel.screenDraw} onClick={() => { setMenu("none"); tackApi.openToolWindow("screendraw"); }} />
              <div className="my-1 h-px bg-slate-700/50" />
              <ToolItem icon={<ScanText size={13} />} label={t.panel.ocr} onClick={() => trigger("ocr_region")} />
              <ToolItem icon={<Repeat size={13} />} label={t.panel.repeatLast} onClick={() => trigger("repeat_last")} />
              <ToolItem icon={<ClipboardPaste size={13} />} label={t.panel.fromClipboard} onClick={openClipboard} />
              <ToolItem icon={<FolderOpen size={13} />} label={t.panel.openFile} onClick={openFile} />
              <ToolItem icon={<Film size={13} />} label={t.panel.videoEditor} onClick={() => { setMenu("none"); tackApi.openVideoEditor(); }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  icon,
  accent,
  danger,
}: {
  title: string;
  onClick: () => void;
  icon: React.ReactNode;
  accent?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition active:scale-95 ${
        accent
          ? "bg-blue-500/20 text-blue-300 hover:bg-blue-500 hover:text-white"
          : danger
          ? "hover:bg-rose-500/80 hover:text-white text-slate-400"
          : "hover:bg-white/10"
      }`}
    >
      {icon}
    </button>
  );
}

function ToolItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-blue-500/25 transition"
    >
      <span className="text-slate-400">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

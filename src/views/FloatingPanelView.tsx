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
import { useTheme } from "../lib/theme";
import type { AppSettings, CaptureMode, HotkeyStatus, OutputTarget, ScrollProgressPayload } from "../lib/types";

export function FloatingPanelView() {
  const { t, isZh } = useI18n();
  const { isLight: syncedLight } = useTheme();
  const OUTPUT_OPTIONS: { id: OutputTarget; label: string }[] = [
    { id: "editor", label: t.panel.outEditor },
    { id: "clipboard", label: t.panel.outClipboard },
    { id: "file_auto_save", label: t.panel.outAutoSave },
    { id: "pin", label: t.panel.outPin },
    { id: "ocr", label: t.panel.outOcr },
  ];
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [hotkeyStatuses, setHotkeyStatuses] = useState<HotkeyStatus[]>([]);
  const [menu, setMenu] = useState<"none" | "output" | "tools">("none");
  const [toast, setToast] = useState<string | null>(null);
  const [docked, setDocked] = useState<string | null>(null);
  const [scrollState, setScrollState] = useState<ScrollProgressPayload | null>(null);

  useEffect(() => {
    tackApi.syncTrayLocale(isZh).catch(() => {});
  }, [isZh]);

  useEffect(() => {
    tackApi.getSettings().then(setSettings).catch(() => {});
    tackApi.getHotkeyStatuses().then(setHotkeyStatuses).catch(() => {});
    const unsubs: (() => void)[] = [];
    listen<AppSettings>("tack://settings-updated", (e) => {
      setSettings(e.payload);
      tackApi.getHotkeyStatuses().then(setHotkeyStatuses).catch(() => {});
    }).then((u) => unsubs.push(u));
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
    const height = menu === "none" ? 48 : menu === "tools" ? 416 : 330;
    getCurrentWindow().setSize(new LogicalSize(596, height)).catch(() => {});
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

  const isLight = settings ? settings.theme === "light" : syncedLight;
  const activeOutputLabel =
    OUTPUT_OPTIONS.find((o) => o.id === settings?.default_output)?.label ?? t.panel.outEditor;
  const hk = settings?.hotkeys;
  const withKey = (label: string, key?: string) => (key && key.trim() ? `${label} (${key})` : label);
  const conflictCount = hotkeyStatuses.filter((h) => h.shortcut.trim() && !h.registered).length;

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
        className={`flex h-8 shrink-0 cursor-grab items-center gap-1.5 rounded-lg px-1.5 active:cursor-grabbing ${
          isLight ? "hover:bg-slate-200/70" : "hover:bg-white/5"
        }`}
      >
        <div className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-indigo-600 shadow-sm pointer-events-none">
          <div className="h-2 w-2 rounded-full bg-amber-300 ring-2 ring-white/80" />
        </div>
        <span className="text-[11px] font-bold tracking-tight pointer-events-none pr-0.5">Tack</span>
      </div>

      <div className="mx-0.5 h-5 w-px shrink-0 bg-current opacity-15" />

      {/* 7 Core Capture Modes */}
      <IconBtn isLight={isLight} title={withKey(t.panel.capActive, hk?.active_window)} onClick={() => trigger("active_window")} icon={<AppWindow size={15} />} />
      <IconBtn isLight={isLight} title={withKey(t.panel.capWindow, hk?.window_object)} onClick={() => trigger("window_object")} icon={<BoxSelect size={15} />} />
      <IconBtn isLight={isLight} title={withKey(t.panel.capRegion, hk?.region)} onClick={() => trigger("region")} icon={<Crop size={15} />} accent />
      <IconBtn isLight={isLight} title={withKey(t.panel.capFreehand, hk?.freehand)} onClick={() => trigger("freehand")} icon={<Lasso size={15} />} />
      <IconBtn isLight={isLight} title={withKey(t.panel.capFull, hk?.full_screen)} onClick={() => trigger("full_screen")} icon={<Maximize2 size={15} />} />
      <IconBtn isLight={isLight} title={withKey(t.panel.capScroll, hk?.scrolling)} onClick={() => trigger("scrolling")} icon={<ScrollText size={15} />} />
      <IconBtn isLight={isLight} title={withKey(t.panel.capFixed, hk?.fixed_size)} onClick={() => trigger("fixed_size")} icon={<Square size={14} />} />

      <div className="mx-0.5 h-5 w-px shrink-0 bg-current opacity-15" />

      {/* Screen Recorder */}
      <IconBtn
        isLight={isLight}
        title={withKey(t.panel.recorder, hk?.recorder_toggle)}
        onClick={() => {
          setMenu("none");
          tackApi.openToolWindow("recorder");
        }}
        icon={<Video size={15} className={isLight ? "text-rose-500" : "text-rose-400"} />}
      />

      {/* Output Target Menu */}
      <div className="relative shrink-0">
        <button
          title={`${t.panel.output}: ${activeOutputLabel}`}
          onClick={() => setMenu(menu === "output" ? "none" : "output")}
          className={`flex h-7 items-center gap-0.5 rounded-lg px-1.5 text-xs transition ${
            isLight ? "hover:bg-blue-500/15" : "hover:bg-blue-500/20"
          }`}
        >
          <Send size={14} className={isLight ? "text-sky-600" : "text-sky-400"} />
          <ChevronDown size={11} className="opacity-60" />
        </button>
      </div>

      {/* Tools & Utilities Menu */}
      <div className="relative shrink-0">
        <button
          title={t.panel.toolsTitle}
          onClick={() => setMenu(menu === "tools" ? "none" : "tools")}
          className={`flex h-7 items-center gap-0.5 rounded-lg px-1.5 text-xs transition ${
            isLight ? "hover:bg-blue-500/15" : "hover:bg-blue-500/20"
          }`}
        >
          <Wrench size={14} className={isLight ? "text-amber-600" : "text-amber-300"} />
          <ChevronDown size={11} className="opacity-60" />
        </button>
      </div>

      {/* OCR Quick Button */}
      <IconBtn
        isLight={isLight}
        title={withKey(t.panel.ocr, hk?.ocr_region)}
        onClick={() => trigger("ocr_region")}
        icon={<ScanText size={14} />}
      />

      <div className="mx-0.5 h-5 w-px shrink-0 bg-current opacity-15" />

      {/* Settings, Dock, Minimize, Close */}
      <div className="relative shrink-0">
        <IconBtn
          isLight={isLight}
          title={conflictCount > 0 ? `${t.panel.settings} · ${t.settings.hotkeyConflictBanner(conflictCount)}` : t.panel.settings}
          onClick={() => {
            setMenu("none");
            tackApi.openToolWindow("settings");
          }}
          icon={<Settings size={14} />}
        />
        {conflictCount > 0 && (
          <span className="pointer-events-none absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-amber-400 ring-1 ring-slate-900" />
        )}
      </div>
      <IconBtn isLight={isLight} title={t.panel.dockEdge} onClick={() => tackApi.togglePanelDock("right")} icon={<PanelLeftClose size={14} />} />
      <IconBtn isLight={isLight} title={t.panel.hideTray} onClick={() => getCurrentWindow().hide()} icon={<Minimize2 size={13} />} />
      <IconBtn isLight={isLight} title={t.panel.openEditor} onClick={() => tackApi.openEditorWindow()} icon={<MousePointer2 size={13} />} />
      <IconBtn isLight={isLight} title={t.panel.quit} onClick={() => tackApi.quitApp()} icon={<X size={13} />} danger />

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
              <div className={`my-1 h-px ${isLight ? "bg-slate-200" : "bg-slate-700/50"}`} />
              <label
                className={`flex cursor-pointer items-center justify-between rounded-md px-2 py-1 ${
                  isLight ? "hover:bg-slate-100" : "hover:bg-white/5"
                }`}
              >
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
                  className={`rounded border px-1.5 py-0.5 text-[11px] ${
                    isLight
                      ? "bg-slate-100 text-slate-800 border-slate-300"
                      : "bg-slate-800 text-white border-slate-600"
                  }`}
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
              className={`ml-auto mr-8 w-64 rounded-xl border p-1.5 text-xs shadow-2xl ${
                isLight
                  ? "border-slate-300 bg-white/98 text-slate-800"
                  : "border-slate-600/70 bg-[#1a1f2e]/98 text-slate-100"
              }`}
            >
              <ToolItem icon={<Search size={13} />} label={t.panel.magnifier} shortcut={hk?.magnifier} onClick={() => { setMenu("none"); tackApi.openToolWindow("magnifier"); }} />
              <ToolItem icon={<Pipette size={13} />} label={t.panel.colorPicker} shortcut={hk?.color_picker} onClick={() => { setMenu("none"); tackApi.openToolWindow("colorpicker"); }} />
              <ToolItem icon={<Ruler size={13} />} label={t.panel.ruler} shortcut={hk?.ruler} onClick={() => { setMenu("none"); tackApi.openToolWindow("ruler"); }} />
              <ToolItem icon={<Crosshair size={13} />} label={t.panel.crosshair} onClick={() => { setMenu("none"); tackApi.openToolWindow("crosshair"); }} />
              <ToolItem icon={<Focus size={13} />} label={t.panel.focus} onClick={() => { setMenu("none"); tackApi.openToolWindow("focus"); }} />
              <ToolItem icon={<PenTool size={13} />} label={t.panel.screenDraw} shortcut={hk?.screen_draw} onClick={() => { setMenu("none"); tackApi.openToolWindow("screendraw"); }} />
              <div className="my-1 h-px bg-slate-700/50" />
              <ToolItem icon={<ScanText size={13} />} label={t.panel.ocr} shortcut={hk?.ocr_region} onClick={() => trigger("ocr_region")} />
              <ToolItem icon={<Repeat size={13} />} label={t.panel.repeatLast} shortcut={hk?.repeat_last} onClick={() => trigger("repeat_last")} />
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
  isLight,
}: {
  title: string;
  onClick: () => void;
  icon: React.ReactNode;
  accent?: boolean;
  danger?: boolean;
  isLight?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition active:scale-95 ${
        accent
          ? isLight
            ? "bg-blue-500/15 text-blue-600 hover:bg-blue-600 hover:text-white"
            : "bg-blue-500/20 text-blue-300 hover:bg-blue-500 hover:text-white"
          : danger
          ? isLight
            ? "hover:bg-rose-500 hover:text-white text-slate-500"
            : "hover:bg-rose-500/80 hover:text-white text-slate-400"
          : isLight
          ? "hover:bg-slate-200/80 text-slate-700"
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
  shortcut,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-blue-500/25 transition"
    >
      <span className="text-slate-400">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {shortcut && shortcut.trim() && (
        <kbd className="rounded bg-slate-500/20 px-1 py-0.5 font-mono text-[9px] opacity-75">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

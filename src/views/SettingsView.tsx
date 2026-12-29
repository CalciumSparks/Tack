import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Check, FolderOpen, Globe, Keyboard, RotateCcw, Save, Settings, X } from "lucide-react";
import { tackApi } from "../lib/tauri";
import { cacheLanguage, resolveLocale, useI18n } from "../lib/i18n";
import { cacheTheme, useTheme } from "../lib/theme";
import type {
  AppSettings,
  FfmpegStatus,
  HotkeyConfig,
  HotkeyStatus,
  ImageFormat,
  OutputTarget,
  UiLanguage,
} from "../lib/types";

const HOTKEY_ACTION_MAP: Record<keyof HotkeyConfig, string> = {
  active_window: "capture_active",
  window_object: "capture_window",
  region: "capture_region",
  freehand: "capture_freehand",
  full_screen: "capture_fullscreen",
  scrolling: "capture_scrolling",
  fixed_size: "capture_fixed",
  repeat_last: "capture_repeat",
  ocr_region: "capture_ocr",
  recorder_toggle: "tool_recorder",
  screen_draw: "tool_screendraw",
  color_picker: "tool_colorpicker",
  magnifier: "tool_magnifier",
  ruler: "tool_ruler",
  toggle_panel: "toggle_panel",
};

const HOTKEY_PRESETS: Record<"recommended" | "fkeys" | "faststone", HotkeyConfig> = {
  recommended: {
    active_window: "Alt+Shift+W",
    window_object: "Alt+Shift+E",
    region: "Alt+Shift+A",
    freehand: "Alt+Shift+H",
    full_screen: "Alt+Shift+F",
    scrolling: "Alt+Shift+S",
    fixed_size: "Alt+Shift+X",
    repeat_last: "Alt+Shift+R",
    ocr_region: "Alt+Shift+O",
    recorder_toggle: "Alt+Shift+V",
    screen_draw: "Alt+Shift+D",
    color_picker: "Alt+Shift+C",
    magnifier: "Alt+Shift+M",
    ruler: "Alt+Shift+U",
    toggle_panel: "Alt+Shift+T",
  },
  fkeys: {
    active_window: "Alt+F1",
    window_object: "Shift+F1",
    region: "F1",
    freehand: "Ctrl+F1",
    full_screen: "F2",
    scrolling: "Alt+F2",
    fixed_size: "Shift+F2",
    repeat_last: "F3",
    ocr_region: "Alt+F3",
    recorder_toggle: "F9",
    screen_draw: "F8",
    color_picker: "F6",
    magnifier: "F7",
    ruler: "Alt+F7",
    toggle_panel: "F4",
  },
  faststone: {
    active_window: "Alt+PrintScreen",
    window_object: "Shift+PrintScreen",
    region: "Ctrl+PrintScreen",
    freehand: "Ctrl+Shift+F",
    full_screen: "PrintScreen",
    scrolling: "Ctrl+Alt+PrintScreen",
    fixed_size: "Ctrl+Shift+X",
    repeat_last: "Ctrl+Shift+R",
    ocr_region: "Ctrl+Shift+O",
    recorder_toggle: "Ctrl+Shift+V",
    screen_draw: "Ctrl+Shift+D",
    color_picker: "Ctrl+Alt+C",
    magnifier: "Ctrl+Alt+M",
    ruler: "Ctrl+Alt+U",
    toggle_panel: "Ctrl+Alt+T",
  },
};

function formatRecordedShortcut(e: React.KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  let key = e.key;
  if (key.length === 1) {
    key = key.toUpperCase();
  } else if (e.code.startsWith("Key")) {
    key = e.code.slice(3);
  } else if (e.code.startsWith("Digit")) {
    key = e.code.slice(5);
  } else if (e.code === "PrintScreen" || key === "PrintScreen") {
    key = "PrintScreen";
  } else if (key === " ") {
    key = "Space";
  }
  parts.push(key);
  return parts.join("+");
}

type Tab = "general" | "hotkeys" | "autosave" | "output" | "recorder";

export function SettingsView() {
  const [tab, setTab] = useState<Tab>("general");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [hotkeys, setHotkeys] = useState<HotkeyStatus[]>([]);
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [ocrLangs, setOcrLangs] = useState<string[]>([]);
  const [tplPreview, setTplPreview] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recordingKey, setRecordingKey] = useState<keyof HotkeyConfig | null>(null);

  const { t } = useI18n(settings?.language);
  const { isLight } = useTheme(settings?.theme);

  useEffect(() => {
    tackApi.getSettings().then(setSettings);
    tackApi.getHotkeyStatuses().then(setHotkeys).catch(() => {});
    tackApi.getFfmpegStatus().then(setFfmpeg).catch(() => {});
    tackApi.ocrListLanguages().then(setOcrLangs).catch(() => {});
  }, []);

  useEffect(() => {
    if (!settings) return;
    tackApi
      .previewFilenameTemplate(settings.filename_template, settings.filename_counter, "Sample Window")
      .then(setTplPreview)
      .catch(() => {});
  }, [settings?.filename_template, settings?.filename_counter]);

  if (!settings) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--tack-bg)] text-xs text-[var(--tack-muted)]">
        {t.settings.loading}
      </div>
    );
  }

  const patch = (p: Partial<AppSettings>) => setSettings({ ...settings, ...p });

  const save = async () => {
    try {
      setErrorMsg(null);
      await tackApi.saveSettings(settings);
      cacheLanguage(settings.language);
      cacheTheme(settings.theme);
      await tackApi.syncTrayLocale(resolveLocale(settings.language) === "zh-CN").catch(() => {});
      tackApi.getHotkeyStatuses().then(setHotkeys).catch(() => {});
      tackApi.getFfmpegStatus().then(setFfmpeg).catch(() => {});
      setSavedMsg(t.settings.saved);
      setTimeout(() => setSavedMsg(null), 2000);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const reset = async () => {
    try {
      setErrorMsg(null);
      const def = await tackApi.resetSettings();
      setSettings(def);
      cacheLanguage(def.language);
      cacheTheme(def.theme);
      await tackApi.syncTrayLocale(resolveLocale(def.language) === "zh-CN").catch(() => {});
      setSavedMsg(t.settings.resetDone);
      setTimeout(() => setSavedMsg(null), 2000);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const TOKENS = ["$Y", "$M", "$D", "$H", "$N", "$S", "$C", "$T", "$W", "$Hpx"];
  const inputCls = isLight
    ? "border-[var(--tack-border)] bg-white text-[var(--tack-text)]"
    : "border-slate-600 bg-slate-900 text-slate-100";

  return (
    <div className="flex h-screen w-screen flex-col bg-[var(--tack-bg)] text-[var(--tack-text)]">
      <div className="flex h-11 items-center justify-between border-b border-[var(--tack-border)] bg-[var(--tack-panel)] px-4">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Settings size={15} className={isLight ? "text-blue-600" : "text-sky-400"} />
          <span>{t.settings.title}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {errorMsg && (
            <span className="max-w-xs truncate text-rose-500" title={errorMsg}>
              {errorMsg}
            </span>
          )}
          {savedMsg && (
            <span className="flex items-center gap-1 text-emerald-500">
              <Check size={13} />
              {savedMsg}
            </span>
          )}
          <button
            onClick={reset}
            className={`flex items-center gap-1 rounded-md border border-[var(--tack-border)] px-2.5 py-1 ${
              isLight ? "hover:bg-slate-200/80" : "hover:bg-white/10"
            }`}
          >
            <RotateCcw size={12} />
            {t.common.reset}
          </button>
          <button onClick={save} className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-500">
            <Save size={12} />
            {t.common.save}
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <nav className="w-44 shrink-0 border-r border-[var(--tack-border)] bg-[var(--tack-panel)] p-2 space-y-1 text-xs">
          {(
            [
              ["general", t.settings.tabGeneral],
              ["hotkeys", t.settings.tabHotkeys],
              ["autosave", t.settings.tabAutosave],
              ["output", t.settings.tabOutput],
              ["recorder", t.settings.tabRecorder],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`w-full rounded-lg px-3 py-2 text-left transition ${
                tab === id
                  ? isLight
                    ? "bg-blue-500/15 text-blue-600 font-medium"
                    : "bg-blue-600/25 text-blue-300 font-medium"
                  : isLight
                  ? "text-[var(--tack-muted)] hover:bg-slate-200/70 hover:text-[var(--tack-text)]"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-5 text-xs space-y-4">
          {tab === "general" && (
            <>
              <Field label={t.settings.language}>
                <div className="flex items-center gap-2">
                  <Globe size={14} className={isLight ? "text-blue-600" : "text-sky-400"} />
                  <select
                    value={settings.language ?? "auto"}
                    onChange={(e) => patch({ language: e.target.value as UiLanguage })}
                    className={`rounded border px-2.5 py-1.5 ${inputCls}`}
                  >
                    <option value="auto">{t.settings.langAuto}</option>
                    <option value="zh-CN">简体中文</option>
                    <option value="en-US">English</option>
                  </select>
                </div>
              </Field>
              <Field label={t.settings.theme}>
                <select
                  value={settings.theme}
                  onChange={(e) => patch({ theme: e.target.value as "dark" | "light" })}
                  className={`rounded border px-2.5 py-1.5 ${inputCls}`}
                >
                  <option value="dark">{t.settings.themeDark}</option>
                  <option value="light">{t.settings.themeLight}</option>
                </select>
              </Field>
              <Field label={t.settings.defaultOutput}>
                <select
                  value={settings.default_output}
                  onChange={(e) => patch({ default_output: e.target.value as OutputTarget })}
                  className={`rounded border px-2.5 py-1.5 ${inputCls}`}
                >
                  <option value="editor">{t.settings.outEditor}</option>
                  <option value="clipboard">{t.settings.outClipboard}</option>
                  <option value="file_auto_save">{t.settings.outAutoSave}</option>
                  <option value="pin">{t.settings.outPin}</option>
                  <option value="ocr">{t.settings.outOcr}</option>
                </select>
              </Field>
              <Toggle label={t.settings.hidePanel} checked={settings.hide_panel_during_capture} onChange={(v) => patch({ hide_panel_during_capture: v })} />
              <Toggle label={t.settings.includeCursor} checked={settings.include_cursor} onChange={(v) => patch({ include_cursor: v })} />
              <Toggle label={t.settings.autoCopy} checked={settings.auto_copy_to_clipboard} onChange={(v) => patch({ auto_copy_to_clipboard: v })} />
              <Field label={t.settings.captureDelay}>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={settings.capture_delay_secs}
                  onChange={(e) => patch({ capture_delay_secs: Number(e.target.value) })}
                  className={`w-24 rounded border px-2.5 py-1.5 ${inputCls}`}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                <Field label={t.settings.fixedW}>
                  <input
                    type="number"
                    value={settings.fixed_region_size[0]}
                    onChange={(e) => patch({ fixed_region_size: [Number(e.target.value), settings.fixed_region_size[1]] })}
                    className={`w-full rounded border px-2.5 py-1.5 ${inputCls}`}
                  />
                </Field>
                <Field label={t.settings.fixedH}>
                  <input
                    type="number"
                    value={settings.fixed_region_size[1]}
                    onChange={(e) => patch({ fixed_region_size: [settings.fixed_region_size[0], Number(e.target.value)] })}
                    className={`w-full rounded border px-2.5 py-1.5 ${inputCls}`}
                  />
                </Field>
              </div>
            </>
          )}

          {tab === "hotkeys" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--tack-border)] bg-[var(--tack-panel)] px-3 py-2">
                <Keyboard size={14} className={isLight ? "text-blue-600" : "text-sky-400"} />
                <span className="text-[11px] font-medium text-[var(--tack-muted)]">{t.settings.hotkeyPresets}:</span>
                <button
                  onClick={() => patch({ hotkeys: { ...HOTKEY_PRESETS.recommended } })}
                  className="rounded border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-400 hover:bg-blue-500/25"
                >
                  {t.settings.presetRecommended}
                </button>
                <button
                  onClick={() => patch({ hotkeys: { ...HOTKEY_PRESETS.fkeys } })}
                  className="rounded border border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-2 py-0.5 text-[11px] hover:bg-blue-500/15"
                >
                  {t.settings.presetFKeys}
                </button>
                <button
                  onClick={() => patch({ hotkeys: { ...HOTKEY_PRESETS.faststone } })}
                  className="rounded border border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-2 py-0.5 text-[11px] hover:bg-blue-500/15"
                >
                  {t.settings.presetFastStone}
                </button>
              </div>

              {(() => {
                const conflicts = hotkeys.filter((h) => h.shortcut.trim() && !h.registered).length;
                if (conflicts === 0) return null;
                return (
                  <div className={`rounded-lg border px-3 py-2 text-[11px] ${
                    isLight
                      ? "border-amber-400/70 bg-amber-50 text-amber-800"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  }`}>
                    {t.settings.hotkeyConflictBanner(conflicts)}
                  </div>
                );
              })()}

              {(Object.keys(HOTKEY_ACTION_MAP) as (keyof HotkeyConfig)[]).map((key) => {
                const val = settings.hotkeys[key] ?? "";
                const status = hotkeys.find((h) => h.action === HOTKEY_ACTION_MAP[key]);
                const isRec = recordingKey === key;
                return (
                  <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--tack-border)] bg-[var(--tack-panel)] px-3 py-2">
                    <div className="min-w-0">
                      <div>{t.settings.hotkeys[key] ?? key.replace(/_/g, " ")}</div>
                      {status && !status.registered && status.error && (
                        <div className="truncate text-[10px] text-amber-400/90" title={status.error}>
                          {status.error}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        readOnly
                        value={isRec ? t.settings.hotkeyPressPrompt : val}
                        onFocus={() => setRecordingKey(key)}
                        onBlur={() => setRecordingKey((cur) => (cur === key ? null : cur))}
                        onKeyDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (e.key === "Escape") {
                            setRecordingKey(null);
                            (e.target as HTMLInputElement).blur();
                            return;
                          }
                          if (e.key === "Backspace" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
                            patch({ hotkeys: { ...settings.hotkeys, [key]: "" } });
                            setRecordingKey(null);
                            return;
                          }
                          const combo = formatRecordedShortcut(e);
                          if (combo) {
                            patch({ hotkeys: { ...settings.hotkeys, [key]: combo } });
                            setRecordingKey(null);
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        className={`w-48 cursor-pointer rounded border px-2 py-1 font-mono text-[11px] outline-none ${
                          isRec
                            ? "border-blue-500 ring-2 ring-blue-500/30 bg-blue-500/10 text-blue-300"
                            : inputCls
                        }`}
                      />
                      <button
                        title={t.settings.hotkeyClear}
                        onClick={() => patch({ hotkeys: { ...settings.hotkeys, [key]: "" } })}
                        className={`rounded border p-1 opacity-60 hover:opacity-100 hover:text-rose-400 ${inputCls}`}
                      >
                        <X size={12} />
                      </button>
                      <div className="flex w-14 justify-end">
                        {status && val.trim() !== "" && (
                          <span
                            title={status.error ?? t.common.active}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                              status.registered
                                ? isLight
                                  ? "bg-emerald-500/15 text-emerald-700"
                                  : "bg-emerald-500/20 text-emerald-300"
                                : isLight
                                ? "bg-amber-500/15 text-amber-700"
                                : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            {status.registered ? t.common.active : t.common.conflict}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "autosave" && (
            <>
              <Field label={t.settings.autoSaveDir}>
                <div className="flex gap-2">
                  <input
                    value={settings.auto_save_dir}
                    onChange={(e) => patch({ auto_save_dir: e.target.value })}
                    className={`flex-1 rounded border px-2.5 py-1.5 ${inputCls}`}
                  />
                  <button
                    onClick={async () => {
                      const d = await openDialog({ directory: true, multiple: false });
                      if (typeof d === "string") patch({ auto_save_dir: d });
                    }}
                    className="flex items-center gap-1 rounded border border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-2.5 py-1.5 hover:bg-blue-500/15"
                  >
                    <FolderOpen size={13} />
                    {t.settings.browse}
                  </button>
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <Field label={t.editor.format}>
                  <select
                    value={settings.auto_save_format}
                    onChange={(e) => patch({ auto_save_format: e.target.value as ImageFormat })}
                    className={`w-full rounded border px-2.5 py-1.5 ${inputCls}`}
                  >
                    {["png", "jpeg", "webp", "bmp", "tiff", "pdf"].map((f) => (
                      <option key={f} value={f}>
                        {f.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t.settings.nextCounter}>
                  <input
                    type="number"
                    min={1}
                    value={settings.filename_counter}
                    onChange={(e) => patch({ filename_counter: Number(e.target.value) })}
                    className={`w-full rounded border px-2.5 py-1.5 ${inputCls}`}
                  />
                </Field>
              </div>
              <Field label={t.settings.filenameTemplate}>
                <input
                  value={settings.filename_template}
                  onChange={(e) => patch({ filename_template: e.target.value })}
                  className={`w-full rounded border px-2.5 py-1.5 font-mono ${inputCls}`}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {TOKENS.map((tok) => (
                    <button
                      key={tok}
                      onClick={() => patch({ filename_template: `${settings.filename_template}${tok}` })}
                      className="rounded border border-[var(--tack-border)] bg-[var(--tack-panel-2)] px-1.5 py-0.5 font-mono text-[10px] hover:bg-blue-500/20"
                    >
                      {tok}
                    </button>
                  ))}
                </div>
                <div className={`mt-2 rounded bg-[var(--tack-panel-2)] px-2.5 py-1.5 font-mono text-[11px] ${isLight ? "text-blue-600" : "text-sky-300"}`}>
                  {t.settings.preview}: {tplPreview}.{settings.auto_save_format}
                </div>
              </Field>
            </>
          )}

          {tab === "output" && (
            <>
              <Toggle
                label={t.settings.autoBorder}
                checked={settings.post_capture_effects.add_border}
                onChange={(v) =>
                  patch({ post_capture_effects: { ...settings.post_capture_effects, add_border: v } })
                }
              />
              <Toggle
                label={t.settings.autoShadow}
                checked={settings.post_capture_effects.add_shadow}
                onChange={(v) =>
                  patch({ post_capture_effects: { ...settings.post_capture_effects, add_shadow: v } })
                }
              />
              <Toggle
                label={t.settings.autoCaption}
                checked={settings.post_capture_effects.add_caption}
                onChange={(v) =>
                  patch({ post_capture_effects: { ...settings.post_capture_effects, add_caption: v } })
                }
              />
              <Field label={t.settings.captionText}>
                <input
                  value={settings.post_capture_effects.caption_text}
                  onChange={(e) =>
                    patch({ post_capture_effects: { ...settings.post_capture_effects, caption_text: e.target.value } })
                  }
                  className={`w-full max-w-sm rounded border px-2.5 py-1.5 ${inputCls}`}
                />
              </Field>
            </>
          )}

          {tab === "recorder" && (
            <>
              <div className="rounded-xl border border-[var(--tack-border)] bg-[var(--tack-panel)] p-3">
                <div className="text-[11px] font-semibold mb-1">{t.settings.ffmpegStatus}</div>
                {ffmpeg?.available ? (
                  <div className={`font-mono text-[11px] ${isLight ? "text-emerald-700" : "text-emerald-300"}`}>
                    {ffmpeg.version} ({ffmpeg.source})
                  </div>
                ) : (
                  <div className={`text-[11px] ${isLight ? "text-amber-700" : "text-amber-300"}`}>{t.settings.ffmpegMissing}</div>
                )}
              </div>
              <Field label={t.settings.ffmpegCustom}>
                <input
                  value={settings.ffmpeg_path ?? ""}
                  onChange={(e) => patch({ ffmpeg_path: e.target.value || null })}
                  placeholder={t.settings.ffmpegPlaceholder}
                  className={`w-full rounded border px-2.5 py-1.5 font-mono ${inputCls}`}
                />
              </Field>
              <Field label={t.settings.ocrLanguage}>
                <select
                  value={settings.ocr_language ?? ""}
                  onChange={(e) => patch({ ocr_language: e.target.value || null })}
                  className={`rounded border px-2.5 py-1.5 ${inputCls}`}
                >
                  <option value="">{t.common.systemDefault}</option>
                  {ocrLangs.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] font-medium text-[var(--tack-muted)]">{label}</div>
      {children}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-blue-500 h-3.5 w-3.5" />
      <span>{label}</span>
    </label>
  );
}

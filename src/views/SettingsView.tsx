import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Check, FolderOpen, Globe, RotateCcw, Save, Settings } from "lucide-react";
import { tackApi } from "../lib/tauri";
import { cacheLanguage, resolveLocale, useI18n } from "../lib/i18n";
import type {
  AppSettings,
  FfmpegStatus,
  HotkeyStatus,
  ImageFormat,
  OutputTarget,
  UiLanguage,
} from "../lib/types";

type Tab = "general" | "hotkeys" | "autosave" | "output" | "recorder";

export function SettingsView() {
  const [tab, setTab] = useState<Tab>("general");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [hotkeys, setHotkeys] = useState<HotkeyStatus[]>([]);
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [ocrLangs, setOcrLangs] = useState<string[]>([]);
  const [tplPreview, setTplPreview] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const { t } = useI18n(settings?.language);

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
      <div className="flex h-screen items-center justify-center bg-[#141822] text-xs text-slate-400">
        {t.settings.loading}
      </div>
    );
  }

  const patch = (p: Partial<AppSettings>) => setSettings({ ...settings, ...p });

  const save = async () => {
    await tackApi.saveSettings(settings);
    cacheLanguage(settings.language);
    await tackApi.syncTrayLocale(resolveLocale(settings.language) === "zh-CN").catch(() => {});
    tackApi.getHotkeyStatuses().then(setHotkeys).catch(() => {});
    tackApi.getFfmpegStatus().then(setFfmpeg).catch(() => {});
    setSavedMsg(t.settings.saved);
    setTimeout(() => setSavedMsg(null), 2000);
  };

  const reset = async () => {
    const def = await tackApi.resetSettings();
    setSettings(def);
    cacheLanguage(def.language);
    await tackApi.syncTrayLocale(resolveLocale(def.language) === "zh-CN").catch(() => {});
    setSavedMsg(t.settings.resetDone);
    setTimeout(() => setSavedMsg(null), 2000);
  };

  const TOKENS = ["$Y", "$M", "$D", "$H", "$N", "$S", "$C", "$T", "$W", "$Hpx"];

  return (
    <div className="flex h-screen w-screen flex-col bg-[#141822] text-slate-100">
      <div className="flex h-11 items-center justify-between border-b border-slate-700/80 bg-[#1a1f2e] px-4">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Settings size={15} className="text-sky-400" />
          <span>{t.settings.title}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {savedMsg && (
            <span className="flex items-center gap-1 text-emerald-400">
              <Check size={13} />
              {savedMsg}
            </span>
          )}
          <button onClick={reset} className="flex items-center gap-1 rounded-md border border-slate-600 px-2.5 py-1 hover:bg-white/10">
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
        <nav className="w-44 shrink-0 border-r border-slate-700/70 bg-[#171c29] p-2 space-y-1 text-xs">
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
                tab === id ? "bg-blue-600/25 text-blue-300 font-medium" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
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
                  <Globe size={14} className="text-sky-400" />
                  <select
                    value={settings.language ?? "auto"}
                    onChange={(e) => patch({ language: e.target.value as UiLanguage })}
                    className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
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
                  className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                >
                  <option value="dark">{t.settings.themeDark}</option>
                  <option value="light">{t.settings.themeLight}</option>
                </select>
              </Field>
              <Field label={t.settings.defaultOutput}>
                <select
                  value={settings.default_output}
                  onChange={(e) => patch({ default_output: e.target.value as OutputTarget })}
                  className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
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
                  className="w-24 rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                <Field label={t.settings.fixedW}>
                  <input
                    type="number"
                    value={settings.fixed_region_size[0]}
                    onChange={(e) => patch({ fixed_region_size: [Number(e.target.value), settings.fixed_region_size[1]] })}
                    className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                  />
                </Field>
                <Field label={t.settings.fixedH}>
                  <input
                    type="number"
                    value={settings.fixed_region_size[1]}
                    onChange={(e) => patch({ fixed_region_size: [settings.fixed_region_size[0], Number(e.target.value)] })}
                    className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                  />
                </Field>
              </div>
            </>
          )}

          {tab === "hotkeys" && (
            <div className="space-y-2">
              {Object.entries(settings.hotkeys).map(([key, val]) => {
                const actionKey = key === "active_window" ? "capture_active"
                  : key === "window_object" ? "capture_window"
                  : key === "region" ? "capture_region"
                  : key === "freehand" ? "capture_freehand"
                  : key === "full_screen" ? "capture_fullscreen"
                  : key === "scrolling" ? "capture_scrolling"
                  : key === "fixed_size" ? "capture_fixed"
                  : key === "repeat_last" ? "capture_repeat"
                  : key === "ocr_region" ? "capture_ocr"
                  : key === "recorder_toggle" ? "tool_recorder"
                  : "tool_screendraw";
                const status = hotkeys.find((h) => h.action === actionKey);
                return (
                  <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-700/80 bg-[#1a2030] px-3 py-2">
                    <span>{t.settings.hotkeys[key] ?? key.replace(/_/g, " ")}</span>
                    <div className="flex items-center gap-2">
                      <input
                        value={val}
                        onChange={(e) =>
                          patch({ hotkeys: { ...settings.hotkeys, [key]: e.target.value } })
                        }
                        className="w-44 rounded border border-slate-600 bg-slate-900 px-2 py-1 font-mono text-[11px]"
                      />
                      {status && (
                        <span
                          title={status.error ?? t.common.active}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            status.registered ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {status.registered ? t.common.active : t.common.conflict}
                        </span>
                      )}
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
                    className="flex-1 rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                  />
                  <button
                    onClick={async () => {
                      const d = await openDialog({ directory: true, multiple: false });
                      if (typeof d === "string") patch({ auto_save_dir: d });
                    }}
                    className="flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 hover:bg-slate-700"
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
                    className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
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
                    className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                  />
                </Field>
              </div>
              <Field label={t.settings.filenameTemplate}>
                <input
                  value={settings.filename_template}
                  onChange={(e) => patch({ filename_template: e.target.value })}
                  className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-mono"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {TOKENS.map((tok) => (
                    <button
                      key={tok}
                      onClick={() => patch({ filename_template: `${settings.filename_template}${tok}` })}
                      className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] hover:bg-blue-600/40"
                    >
                      {tok}
                    </button>
                  ))}
                </div>
                <div className="mt-2 rounded bg-slate-900/70 px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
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
                  className="w-full max-w-sm rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
                />
              </Field>
            </>
          )}

          {tab === "recorder" && (
            <>
              <div className="rounded-xl border border-slate-700 bg-[#1a2030] p-3">
                <div className="text-[11px] font-semibold mb-1">{t.settings.ffmpegStatus}</div>
                {ffmpeg?.available ? (
                  <div className="text-emerald-300 font-mono text-[11px]">
                    {ffmpeg.version} ({ffmpeg.source})
                  </div>
                ) : (
                  <div className="text-amber-300 text-[11px]">{t.settings.ffmpegMissing}</div>
                )}
              </div>
              <Field label={t.settings.ffmpegCustom}>
                <input
                  value={settings.ffmpeg_path ?? ""}
                  onChange={(e) => patch({ ffmpeg_path: e.target.value || null })}
                  placeholder={t.settings.ffmpegPlaceholder}
                  className="w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-mono"
                />
              </Field>
              <Field label={t.settings.ocrLanguage}>
                <select
                  value={settings.ocr_language ?? ""}
                  onChange={(e) => patch({ ocr_language: e.target.value || null })}
                  className="rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5"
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
      <div className="text-[11px] font-medium text-slate-300">{label}</div>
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

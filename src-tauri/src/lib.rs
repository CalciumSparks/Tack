pub mod commands;
pub mod state;
pub mod windows;

use commands::capture::*;
use commands::editor::*;
use commands::ocr::*;
use commands::recorder::*;
use commands::settings::*;
use commands::tools::*;
use state::{AppState, HotkeyStatus};
use tack_core::CaptureMode;
use tack_platform::default_backend;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows::{ensure_editor_window, open_tool_window as open_tool_win};

fn handle_action(app: &AppHandle, action: &str) {
    if action == "quit" {
        app.exit(0);
        return;
    }
    let app_clone = app.clone();
    let act = action.to_string();
    tauri::async_runtime::spawn(async move {
        let st = app_clone.state::<AppState>();
        match act.as_str() {
            "capture_active" => {
                let _ = trigger_capture(app_clone.clone(), st, CaptureMode::ActiveWindow, None).await;
            }
            "capture_window" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::WindowObject, "capture", None, None).await;
            }
            "capture_region" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::Region, "capture", None, None).await;
            }
            "capture_freehand" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::Freehand, "capture", None, None).await;
            }
            "capture_fullscreen" => {
                let _ = trigger_capture(app_clone.clone(), st, CaptureMode::FullScreen, None).await;
            }
            "capture_scrolling" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::Region, "scroll", None, None).await;
            }
            "capture_fixed" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::FixedSize, "capture", None, None).await;
            }
            "capture_repeat" => {
                let _ = trigger_capture(app_clone.clone(), st, CaptureMode::RepeatLast, None).await;
            }
            "capture_ocr" => {
                let _ = start_overlay_for_purpose(&app_clone, &st, CaptureMode::Region, "ocr", Some(tack_core::OutputTarget::Ocr), None).await;
            }
            "tool_recorder" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "recorder", vrect);
            }
            "tool_magnifier" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "magnifier", vrect);
            }
            "tool_colorpicker" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "colorpicker", vrect);
            }
            "tool_ruler" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "ruler", vrect);
            }
            "tool_crosshair" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "crosshair", vrect);
            }
            "tool_focus" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "focus", vrect);
            }
            "tool_screendraw" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "screendraw", vrect);
            }
            "open_editor" => {
                let _ = ensure_editor_window(&app_clone);
            }
            "toggle_panel" => {
                if let Some(w) = app_clone.get_webview_window("main") {
                    if w.is_visible().unwrap_or(false) {
                        let _ = w.hide();
                    } else {
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                }
            }
            "open_settings" => {
                let vrect = st.platform.virtual_screen_rect().unwrap_or_default();
                let _ = open_tool_win(&app_clone, "settings", vrect);
            }
            _ => {}
        }
    });
}

pub fn register_configured_hotkeys(app: &AppHandle, state: &AppState) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let hk = state.settings.lock().unwrap().hotkeys.clone();
    let bindings = vec![
        ("capture_active", hk.active_window),
        ("capture_window", hk.window_object),
        ("capture_region", hk.region),
        ("capture_freehand", hk.freehand),
        ("capture_fullscreen", hk.full_screen),
        ("capture_scrolling", hk.scrolling),
        ("capture_fixed", hk.fixed_size),
        ("capture_repeat", hk.repeat_last),
        ("capture_ocr", hk.ocr_region),
        ("tool_recorder", hk.recorder_toggle),
        ("tool_screendraw", hk.screen_draw),
        ("tool_colorpicker", hk.color_picker),
        ("tool_magnifier", hk.magnifier),
        ("tool_ruler", hk.ruler),
        ("toggle_panel", hk.toggle_panel),
    ];

    let mut statuses = Vec::with_capacity(bindings.len());
    for (action, shortcut) in bindings {
        if shortcut.trim().is_empty() {
            statuses.push(HotkeyStatus {
                action: action.into(),
                shortcut,
                registered: false,
                error: None,
            });
            continue;
        }
        let action_owned = action.to_string();
        let res = gs.on_shortcut(shortcut.as_str(), move |app, _sc, ev| {
            if ev.state == ShortcutState::Pressed {
                handle_action(app, &action_owned);
            }
        });
        match res {
            Ok(()) => statuses.push(HotkeyStatus {
                action: action.into(),
                shortcut,
                registered: true,
                error: None,
            }),
            Err(e) => statuses.push(HotkeyStatus {
                action: action.into(),
                shortcut,
                registered: false,
                error: Some(e.to_string()),
            }),
        }
    }
    *state.hotkey_statuses.lock().unwrap() = statuses;
}

pub fn build_tray_menu(app: &AppHandle, is_zh: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let hk = app.state::<AppState>().settings.lock().unwrap().hotkeys.clone();
    let fmt = |zh: &str, en: &str, key: &str| -> String {
        let base = if is_zh { zh } else { en };
        if key.trim().is_empty() {
            base.to_string()
        } else {
            format!("{} ({})", base, key)
        }
    };
    let l = |zh: &'static str, en: &'static str| if is_zh { zh } else { en };
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "capture_region", fmt("捕获矩形区域", "Capture Region", &hk.region), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_active", fmt("捕获活动窗口", "Capture Active Window", &hk.active_window), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_window", fmt("捕获窗口 / 控件", "Capture Window / Object", &hk.window_object), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_freehand", fmt("捕获手绘区域", "Capture Freehand", &hk.freehand), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_fullscreen", fmt("捕获全屏", "Capture Full Screen", &hk.full_screen), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_scrolling", fmt("捕获滚动窗口", "Capture Scrolling Window", &hk.scrolling), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_fixed", fmt("捕获固定区域", "Capture Fixed Region", &hk.fixed_size), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_repeat", fmt("重复上次捕获", "Repeat Last Capture", &hk.repeat_last), true, None::<&str>)?,
            &MenuItem::with_id(app, "capture_ocr", fmt("文字识别 (OCR)", "Extract Text (OCR)", &hk.ocr_region), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "tool_recorder", fmt("屏幕录像机", "Screen Recorder", &hk.recorder_toggle), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "tool_magnifier", fmt("屏幕放大镜", "Screen Magnifier", &hk.magnifier), true, None::<&str>)?,
            &MenuItem::with_id(app, "tool_colorpicker", fmt("屏幕取色器", "Color Picker", &hk.color_picker), true, None::<&str>)?,
            &MenuItem::with_id(app, "tool_ruler", fmt("屏幕标尺 / 量角器", "Screen Ruler", &hk.ruler), true, None::<&str>)?,
            &MenuItem::with_id(app, "tool_crosshair", l("屏幕十字线", "Screen Crosshair"), true, None::<&str>)?,
            &MenuItem::with_id(app, "tool_focus", l("屏幕聚焦", "Screen Focus"), true, None::<&str>)?,
            &MenuItem::with_id(app, "tool_screendraw", fmt("屏幕画笔", "Screen Draw", &hk.screen_draw), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open_editor", l("打开编辑器", "Open Editor"), true, None::<&str>)?,
            &MenuItem::with_id(app, "toggle_panel", fmt("显示 / 隐藏浮动栏", "Show / Hide Panel", &hk.toggle_panel), true, None::<&str>)?,
            &MenuItem::with_id(app, "open_settings", l("设置", "Settings"), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", l("退出 Tack", "Quit Tack"), true, None::<&str>)?,
        ],
    )
}

pub fn update_tray_menu(app: &AppHandle, is_zh: bool) {
    if let Some(tray) = app.tray_by_id("tack-tray") {
        if let Ok(menu) = build_tray_menu(app, is_zh) {
            let _ = tray.set_menu(Some(menu));
        }
        let tip = if is_zh {
            "Tack — 截图与屏幕工具"
        } else {
            "Tack — Screen Capture & Tools"
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let lang = app.state::<AppState>().settings.lock().unwrap().language.clone();
    let is_zh = if lang == "zh-CN" || lang == "zh" {
        true
    } else if lang == "en-US" || lang == "en" {
        false
    } else {
        std::env::var("LANG")
            .map(|v| v.to_lowercase().starts_with("zh"))
            .unwrap_or(false)
    };
    let items = build_tray_menu(app, is_zh)?;

    let mut builder = TrayIconBuilder::with_id("tack-tray")
        .menu(&items)
        .tooltip(if is_zh {
            "Tack — 截图与屏幕工具"
        } else {
            "Tack — Screen Capture & Tools"
        })
        .on_menu_event(|app, ev| {
            handle_action(app, ev.id.as_ref());
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = ev
            {
                handle_action(tray.app_handle(), "toggle_panel");
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let _ = builder.build(app)?;
    Ok(())
}

pub fn run() {
    let backend = default_backend();
    let app_state = AppState::new(backend);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(app_state)
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = setup_tray(&handle);
            let st = handle.state::<AppState>();
            register_configured_hotkeys(&handle, &st);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Capture
            trigger_capture,
            start_recorder_region_pick,
            get_overlay_metadata,
            get_overlay_snapshot_png,
            complete_region_capture,
            complete_window_capture,
            complete_freehand_capture,
            cancel_overlay,
            stop_scrolling_capture,
            capture_from_clipboard,
            open_image_file,
            // Editor
            list_tabs,
            get_tab_detail,
            get_capture_png,
            close_tab,
            duplicate_tab,
            rename_tab,
            set_annotations,
            commit_annotations,
            apply_transform,
            apply_color_adjustments,
            apply_effect,
            apply_cutout_strip,
            combine_tabs,
            editor_undo,
            editor_redo,
            estimate_export_size,
            export_image,
            export_multi_page_pdf,
            copy_tab_to_clipboard,
            pin_tab,
            // Tools & Pin
            open_tool_window,
            close_window_by_label,
            sample_cursor_patch,
            convert_color,
            add_color_history,
            copy_text_to_clipboard,
            get_pin_state,
            update_pin_window,
            close_pin,
            open_editor_window,
            capture_screen_draw_composite,
            // Recorder & Video Editor
            get_ffmpeg_status,
            list_audio_devices,
            start_recording,
            pause_recording,
            resume_recording,
            stop_recording,
            get_recording_status,
            open_video_editor,
            take_pending_video_path,
            probe_video,
            export_edited_video,
            extract_video_frame,
            // OCR
            ocr_list_languages,
            ocr_recognize_tab,
            ocr_recognize_region,
            take_pending_ocr_result,
            // Settings
            get_settings,
            save_settings,
            reset_settings,
            get_hotkey_statuses,
            preview_filename_template,
            toggle_panel_dock,
            sync_tray_locale,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tack");
}

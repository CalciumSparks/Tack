use tack_core::Rect;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub fn ensure_editor_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(win) = app.get_webview_window("editor") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(win);
    }
    WebviewWindowBuilder::new(app, "editor", WebviewUrl::App("index.html?view=editor".into()))
        .title("Tack Editor")
        .inner_size(1280.0, 840.0)
        .min_inner_size(860.0, 560.0)
        .center()
        .resizable(true)
        .decorations(true)
        .build()
}

pub fn open_overlay_window(app: &AppHandle, vrect: Rect) -> tauri::Result<WebviewWindow> {
    if let Some(old) = app.get_webview_window("overlay") {
        let _ = old.destroy();
    }
    let win = WebviewWindowBuilder::new(
        app,
        "overlay",
        WebviewUrl::App("index.html?view=overlay".into()),
    )
    .title("Tack Capture")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .visible(false)
    .build()?;

    let _ = win.set_position(PhysicalPosition::new(vrect.x, vrect.y));
    let _ = win.set_size(PhysicalSize::new(vrect.width.max(100), vrect.height.max(100)));
    let _ = win.show();
    let _ = win.set_focus();
    Ok(win)
}

pub fn close_overlay_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.destroy();
    }
}

pub fn open_pin_window(
    app: &AppHandle,
    pin_id: &str,
    img_w: u32,
    img_h: u32,
    title: &str,
) -> tauri::Result<WebviewWindow> {
    let label = format!("pin-{}", pin_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(win);
    }
    let max_w = 960.0f64;
    let max_h = 680.0f64;
    let scale = (max_w / img_w.max(1) as f64)
        .min(max_h / img_h.max(1) as f64)
        .min(1.0);
    let win_w = (img_w as f64 * scale).max(160.0);
    let win_h = (img_h as f64 * scale).max(100.0);

    let url = format!("index.html?view=pin&id={}", pin_id);
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(format!("Tack Pin - {}", title))
        .inner_size(win_w, win_h)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .center()
        .build()
}

pub fn open_tool_window(
    app: &AppHandle,
    tool: &str,
    vrect: Rect,
) -> tauri::Result<WebviewWindow> {
    let label = match tool {
        "magnifier" => "tool-magnifier",
        "colorpicker" => "tool-colorpicker",
        "ruler" => "tool-ruler",
        "crosshair" => "tool-crosshair",
        "focus" => "tool-focus",
        "screendraw" => "tool-screendraw",
        "recorder" => "recorder-hud",
        "video-editor" => "video-editor",
        "settings" => "settings",
        _ => "settings",
    };

    if let Some(win) = app.get_webview_window(label) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(win);
    }

    let url = format!("index.html?view={}", tool);
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()));

    let win = match tool {
        "magnifier" => builder
            .title("Tack Magnifier")
            .inner_size(300.0, 340.0)
            .always_on_top(true)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .build()?,
        "colorpicker" => builder
            .title("Tack Color Picker")
            .inner_size(340.0, 480.0)
            .always_on_top(true)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .build()?,
        "ruler" => builder
            .title("Tack Screen Ruler")
            .inner_size(640.0, 128.0)
            .always_on_top(true)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(true)
            .center()
            .build()?,
        "crosshair" | "focus" | "screendraw" => {
            let title = match tool {
                "crosshair" => "Tack Crosshair",
                "focus" => "Tack Focus",
                _ => "Tack Screen Draw",
            };
            let w = builder
                .title(title)
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .visible(false)
                .build()?;
            let _ = w.set_position(PhysicalPosition::new(vrect.x, vrect.y));
            let _ = w.set_size(PhysicalSize::new(vrect.width.max(100), vrect.height.max(100)));
            let _ = w.show();
            let _ = w.set_focus();
            w
        }
        "recorder" => builder
            .title("Tack Recorder")
            .inner_size(380.0, 410.0)
            .always_on_top(true)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .center()
            .build()?,
        "video-editor" => builder
            .title("Tack Video Editor")
            .inner_size(1040.0, 720.0)
            .min_inner_size(760.0, 520.0)
            .center()
            .resizable(true)
            .decorations(true)
            .build()?,
        _ => builder
            .title("Tack Settings")
            .inner_size(760.0, 580.0)
            .min_inner_size(640.0, 480.0)
            .center()
            .resizable(true)
            .decorations(true)
            .build()?,
    };
    Ok(win)
}

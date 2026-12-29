use crate::commands::capture::emit_tabs_updated;
use crate::state::{AppState, PinState};
use crate::windows::{compute_pin_base_size, open_pin_window};
use serde::Deserialize;
use tack_core::annotation::model::Annotation;
use tack_core::export::pdf::{generate_multi_page_pdf, PdfExportOptions};
use tack_core::export::{encode_image, estimate_size};
use tack_core::imaging::adjustments::{
    apply_adjustments, auto_levels, grayscale, invert, oil_paint_sketch, sepia, sharpen,
    ColorAdjustParams,
};
use tack_core::imaging::combine::{combine_images, CombineOptions};
use tack_core::imaging::cutout::{apply_cutout, CutOutParams};
use tack_core::imaging::effects::{
    apply_border, apply_caption_bar, apply_drop_shadow, apply_fade_edge, apply_reflection,
    apply_torn_edge, apply_watermark, BorderParams, CaptionParams, DropShadowParams,
    FadeEdgeParams, ReflectionParams, TornEdgeParams, WatermarkParams,
};
use tack_core::imaging::transforms::{
    crop, flip_horizontal, flip_vertical, resize, rotate_180, rotate_90_ccw, rotate_90_cw,
    rotate_arbitrary, ResizeFilter,
};
use tack_core::session::{TabDetail, TabSummary};
use tack_core::{ImageFormat, Rect};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum TransformOp {
    Crop { rect: Rect },
    Resize { width: u32, height: u32, filter: ResizeFilter },
    Rotate90Cw,
    Rotate90Ccw,
    Rotate180,
    RotateArbitrary { degrees: f32, background: [u8; 4] },
    FlipHorizontal,
    FlipVertical,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "effect", rename_all = "snake_case")]
pub enum EffectOp {
    DropShadow(DropShadowParams),
    TornEdge(TornEdgeParams),
    FadeEdge(FadeEdgeParams),
    Reflection(ReflectionParams),
    Border(BorderParams),
    CaptionBar(CaptionParams),
    Watermark(WatermarkParams),
    AutoLevels,
    Grayscale,
    Invert,
    Sepia,
    Sharpen { amount: f32 },
    OilPaint { radius: u32 },
}

#[tauri::command]
pub async fn list_tabs(state: State<'_, AppState>) -> Result<Vec<TabSummary>, String> {
    Ok(state.sessions.lock().unwrap().tab_summaries())
}

#[tauri::command]
pub async fn get_tab_detail(state: State<'_, AppState>, id: String) -> Result<TabDetail, String> {
    state.sessions.lock().unwrap().tab_detail(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_capture_png(
    state: State<'_, AppState>,
    id: String,
    flattened: bool,
) -> Result<Response, String> {
    let bytes = state
        .sessions
        .lock()
        .unwrap()
        .encode_preview_png(&id, flattened)
        .map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn close_tab(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<String>, String> {
    let next = state.sessions.lock().unwrap().close_tab(&id);
    emit_tabs_updated(&app, &state, next.as_deref());
    Ok(next)
}

#[tauri::command]
pub async fn duplicate_tab(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<String, String> {
    let new_id = state
        .sessions
        .lock()
        .unwrap()
        .duplicate_tab(&id)
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, Some(&new_id));
    Ok(new_id)
}

#[tauri::command]
pub async fn rename_tab(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> Result<TabDetail, String> {
    let detail = {
        let mut store = state.sessions.lock().unwrap();
        let tab = store.get_mut(&id).map_err(|e| e.to_string())?;
        tab.title = title;
        tab.dirty = true;
        tab.revision += 1;
        store.tab_detail(&id).map_err(|e| e.to_string())?
    };
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn set_annotations(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    annotations: Vec<Annotation>,
) -> Result<TabDetail, String> {
    let detail = {
        let mut store = state.sessions.lock().unwrap();
        let tab = store.get_mut(&id).map_err(|e| e.to_string())?;
        tab.push_undo();
        tab.annotations = annotations;
        tab.revision += 1;
        tab.dirty = true;
        store.tab_detail(&id).map_err(|e| e.to_string())?
    };
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn commit_annotations(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<TabDetail, String> {
    let detail = state
        .sessions
        .lock()
        .unwrap()
        .commit_annotations(&id)
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn apply_transform(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    op: TransformOp,
) -> Result<TabDetail, String> {
    let detail = state
        .sessions
        .lock()
        .unwrap()
        .apply_image_op(&id, true, |img| match op {
            TransformOp::Crop { rect } => crop(img, rect),
            TransformOp::Resize {
                width,
                height,
                filter,
            } => resize(img, width, height, filter),
            TransformOp::Rotate90Cw => Ok(rotate_90_cw(img)),
            TransformOp::Rotate90Ccw => Ok(rotate_90_ccw(img)),
            TransformOp::Rotate180 => Ok(rotate_180(img)),
            TransformOp::RotateArbitrary {
                degrees,
                background,
            } => Ok(rotate_arbitrary(img, degrees, background)),
            TransformOp::FlipHorizontal => Ok(flip_horizontal(img)),
            TransformOp::FlipVertical => Ok(flip_vertical(img)),
        })
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn apply_color_adjustments(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    params: ColorAdjustParams,
) -> Result<TabDetail, String> {
    let detail = state
        .sessions
        .lock()
        .unwrap()
        .apply_image_op(&id, true, |img| Ok(apply_adjustments(img, &params)))
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn apply_effect(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    effect: EffectOp,
) -> Result<TabDetail, String> {
    let detail = state
        .sessions
        .lock()
        .unwrap()
        .apply_image_op(&id, true, |img| {
            Ok(match effect {
                EffectOp::DropShadow(p) => apply_drop_shadow(img, &p),
                EffectOp::TornEdge(p) => apply_torn_edge(img, &p),
                EffectOp::FadeEdge(p) => apply_fade_edge(img, &p),
                EffectOp::Reflection(p) => apply_reflection(img, &p),
                EffectOp::Border(p) => apply_border(img, &p),
                EffectOp::CaptionBar(p) => apply_caption_bar(img, &p),
                EffectOp::Watermark(p) => apply_watermark(img, &p),
                EffectOp::AutoLevels => auto_levels(img),
                EffectOp::Grayscale => grayscale(img),
                EffectOp::Invert => invert(img),
                EffectOp::Sepia => sepia(img),
                EffectOp::Sharpen { amount } => sharpen(img, amount),
                EffectOp::OilPaint { radius } => oil_paint_sketch(img, radius),
            })
        })
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn apply_cutout_strip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    params: CutOutParams,
) -> Result<TabDetail, String> {
    let detail = state
        .sessions
        .lock()
        .unwrap()
        .apply_image_op(&id, true, |img| apply_cutout(img, &params))
        .map_err(|e| e.to_string())?;
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn combine_tabs(
    app: AppHandle,
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
    options: CombineOptions,
) -> Result<String, String> {
    let new_id = {
        let mut store = state.sessions.lock().unwrap();
        let mut imgs = Vec::new();
        for tid in &tab_ids {
            imgs.push(store.get_composited_image(tid).map_err(|e| e.to_string())?);
        }
        let refs: Vec<&_> = imgs.iter().collect();
        let combined = combine_images(&refs, &options).map_err(|e| e.to_string())?;
        store.add_tab("Combined Image".into(), combined, None)
    };
    emit_tabs_updated(&app, &state, Some(&new_id));
    Ok(new_id)
}

#[tauri::command]
pub async fn editor_undo(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<TabDetail, String> {
    let detail = {
        let mut store = state.sessions.lock().unwrap();
        store.get_mut(&id).map_err(|e| e.to_string())?.undo();
        store.tab_detail(&id).map_err(|e| e.to_string())?
    };
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn editor_redo(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<TabDetail, String> {
    let detail = {
        let mut store = state.sessions.lock().unwrap();
        store.get_mut(&id).map_err(|e| e.to_string())?.redo();
        store.tab_detail(&id).map_err(|e| e.to_string())?
    };
    emit_tabs_updated(&app, &state, None);
    Ok(detail)
}

#[tauri::command]
pub async fn estimate_export_size(
    state: State<'_, AppState>,
    id: String,
    format: ImageFormat,
    quality: u8,
) -> Result<usize, String> {
    let img = state
        .sessions
        .lock()
        .unwrap()
        .get_composited_image(&id)
        .map_err(|e| e.to_string())?;
    estimate_size(&img, format, quality).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn export_image(
    state: State<'_, AppState>,
    id: String,
    path: String,
    format: ImageFormat,
    quality: u8,
) -> Result<usize, String> {
    let img = state
        .sessions
        .lock()
        .unwrap()
        .get_composited_image(&id)
        .map_err(|e| e.to_string())?;
    let bytes = encode_image(&img, format, quality).map_err(|e| e.to_string())?;
    let len = bytes.len();
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    if let Ok(tab) = state.sessions.lock().unwrap().get_mut(&id) {
        tab.source_path = Some(path);
        tab.dirty = false;
    }
    Ok(len)
}

#[tauri::command]
pub async fn export_multi_page_pdf(
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
    path: String,
    options: PdfExportOptions,
) -> Result<usize, String> {
    let imgs = {
        let store = state.sessions.lock().unwrap();
        let mut v = Vec::new();
        for tid in &tab_ids {
            v.push(store.get_composited_image(tid).map_err(|e| e.to_string())?);
        }
        v
    };
    let refs: Vec<&_> = imgs.iter().collect();
    let pdf = generate_multi_page_pdf(&refs, &options).map_err(|e| e.to_string())?;
    let len = pdf.len();
    std::fs::write(&path, &pdf).map_err(|e| e.to_string())?;
    Ok(len)
}

#[tauri::command]
pub async fn copy_tab_to_clipboard(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let img = state
        .sessions
        .lock()
        .unwrap()
        .get_composited_image(&id)
        .map_err(|e| e.to_string())?;
    state
        .platform
        .clipboard_write_image(&img)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pin_tab(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<PinState, String> {
    let (title, w, h) = {
        let store = state.sessions.lock().unwrap();
        let tab = store.get(&id).map_err(|e| e.to_string())?;
        (tab.title.clone(), tab.image.width(), tab.image.height())
    };
    let sf = app
        .get_webview_window("editor")
        .or_else(|| app.get_webview_window("main"))
        .and_then(|win| win.scale_factor().ok())
        .unwrap_or(1.0);
    let (base_w, base_h) = compute_pin_base_size(w, h, sf);
    let pin_id = Uuid::new_v4().to_string();
    let pin = PinState {
        pin_id: pin_id.clone(),
        capture_id: id,
        title: title.clone(),
        width: w,
        height: h,
        base_width: base_w,
        base_height: base_h,
        opacity: 1.0,
        scale: 1.0,
        click_through: false,
        always_on_top: true,
        border: true,
    };
    state.pins.lock().unwrap().insert(pin_id.clone(), pin.clone());
    open_pin_window(&app, &pin_id, base_w, base_h, &title).map_err(|e| e.to_string())?;
    Ok(pin)
}

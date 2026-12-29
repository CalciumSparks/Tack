pub mod annotation;
pub mod color;
pub mod config;
pub mod error;
pub mod export;
pub mod imaging;
pub mod session;
pub mod stitch;
pub mod template;
pub mod types;

pub use error::{TackError, TackResult};
pub use types::*;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::annotation::model::{
        Annotation, AnnotationKind, ArrowHeadStyle, ArrowShaftStyle, BadgeShape, DashStyle,
        LineCapShape, SpotlightShape, TextAlign,
    };
    use crate::annotation::rasterizer::flatten_annotations;
    use crate::export::pdf::{generate_multi_page_pdf, PdfExportOptions, PdfPageSize};
    use crate::export::{encode_image, estimate_size};
    use crate::imaging::adjustments::*;
    use crate::imaging::combine::{combine_images, CombineAlign, CombineOptions};
    use crate::imaging::cutout::{apply_cutout, CutOutParams, SeamStyle};
    use crate::imaging::effects::*;
    use crate::imaging::mask::apply_polygon_mask;
    use crate::imaging::transforms::*;
    use crate::stitch::{stitch_vertical, StitchOptions};
    use image::{Rgba, RgbaImage};

    fn synthetic_gradient(w: u32, h: u32) -> RgbaImage {
        let mut img = RgbaImage::new(w, h);
        for y in 0..h {
            for x in 0..w {
                img.put_pixel(
                    x,
                    y,
                    Rgba([
                        ((x * 255) / w.max(1)) as u8,
                        ((y * 255) / h.max(1)) as u8,
                        (((x + y) * 127) / (w + h).max(1)) as u8,
                        255,
                    ]),
                );
            }
        }
        img
    }

    #[test]
    fn transforms_and_adjustments_work() {
        let img = synthetic_gradient(64, 48);
        assert_eq!(crop(&img, Rect::new(10, 10, 20, 15)).unwrap().dimensions(), (20, 15));
        assert_eq!(resize(&img, 32, 24, ResizeFilter::Lanczos3).unwrap().dimensions(), (32, 24));
        assert_eq!(rotate_90_cw(&img).dimensions(), (48, 64));
        assert_eq!(rotate_90_ccw(&img).dimensions(), (48, 64));
        assert_eq!(rotate_180(&img).dimensions(), (64, 48));
        assert!(rotate_arbitrary(&img, 30.0, [0, 0, 0, 0]).width() > 64);
        assert_eq!(flip_horizontal(&img).dimensions(), (64, 48));
        assert_eq!(flip_vertical(&img).dimensions(), (64, 48));

        let adj = apply_adjustments(&img, &ColorAdjustParams { brightness: 15.0, contrast: 20.0, saturation: 10.0, ..Default::default() });
        assert_eq!(adj.dimensions(), (64, 48));
        assert_eq!(auto_levels(&img).dimensions(), (64, 48));
        assert_eq!(grayscale(&img).dimensions(), (64, 48));
        assert_eq!(invert(&img).dimensions(), (64, 48));
        assert_eq!(sepia(&img).dimensions(), (64, 48));
        assert_eq!(sharpen(&img, 1.0).dimensions(), (64, 48));
        assert_eq!(oil_paint_sketch(&img, 2).dimensions(), (64, 48));
    }

    #[test]
    fn effects_cutout_combine_mask_work() {
        let img = synthetic_gradient(80, 60);
        let shadowed = apply_drop_shadow(&img, &DropShadowParams::default());
        assert!(shadowed.width() > 80 && shadowed.height() > 60);

        let torn = apply_torn_edge(&img, &TornEdgeParams { top: true, bottom: true, shadow: true, ..Default::default() });
        assert!(torn.height() > 60);

        let faded = apply_fade_edge(&img, &FadeEdgeParams::default());
        assert_eq!(faded.get_pixel(40, 59)[3], 0);

        let refl = apply_reflection(&img, &ReflectionParams::default());
        assert!(refl.height() > 60);

        let bordered = apply_border(&img, &BorderParams { corner_radius: 8.0, ..Default::default() });
        assert!(bordered.width() > 80);

        let captioned = apply_caption_bar(&img, &CaptionParams::default());
        assert_eq!(captioned.height(), 60 + 36);

        let wm = apply_watermark(&img, &WatermarkParams::default());
        assert_eq!(wm.dimensions(), (80, 60));

        let cut_h = apply_cutout(
            &img,
            &CutOutParams {
                orientation: Orientation::Horizontal,
                start: 20,
                end: 35,
                seam_style: SeamStyle::Zigzag,
                seam_size: 8,
                seam_color: [255, 255, 255, 255],
            },
        )
        .unwrap();
        assert_eq!(cut_h.height(), 45);

        let cut_v = apply_cutout(
            &img,
            &CutOutParams {
                orientation: Orientation::Vertical,
                start: 10,
                end: 30,
                seam_style: SeamStyle::Gap,
                seam_size: 4,
                seam_color: [0, 0, 0, 0],
            },
        )
        .unwrap();
        assert_eq!(cut_v.width(), 64);

        let combined = combine_images(
            &[&img, &img],
            &CombineOptions {
                orientation: Orientation::Horizontal,
                spacing: 10,
                alignment: CombineAlign::Center,
                background: [255, 255, 255, 255],
            },
        )
        .unwrap();
        assert_eq!(combined.width(), 170);

        let poly = [
            PointF::new(10.0, 10.0),
            PointF::new(60.0, 10.0),
            PointF::new(35.0, 50.0),
        ];
        let masked = apply_polygon_mask(&img, &poly).unwrap();
        assert_eq!(masked.dimensions(), (50, 40));
        assert_eq!(masked.get_pixel(0, 39)[3], 0);
    }

    #[test]
    fn annotation_rasterizer_covers_all_tools() {
        let base = synthetic_gradient(200, 150);
        let mk = |kind: AnnotationKind| Annotation {
            id: "a".into(),
            kind,
            stroke_color: [239, 68, 68, 255],
            fill_color: Some([250, 204, 21, 180]),
            stroke_width: 3.0,
            opacity: 1.0,
            dash_style: DashStyle::Solid,
            shadow: false,
            font_size: 16.0,
            font_family: None,
            font_bold: false,
            font_italic: false,
            font_underline: false,
            font_strikethrough: false,
            text_align: TextAlign::Left,
            text_outline_color: None,
            text_outline_width: 0.0,
            rotation: 0.0,
            z_index: 0,
        };
        let anns = vec![
            mk(AnnotationKind::Line { x1: 10.0, y1: 10.0, x2: 80.0, y2: 40.0, start_cap: LineCapShape::None, end_cap: LineCapShape::None }),
            mk(AnnotationKind::Arrow { x1: 10.0, y1: 60.0, x2: 120.0, y2: 80.0, cx: Some(60.0), cy: Some(30.0), double_headed: true, head_style: ArrowHeadStyle::Filled, shaft_style: ArrowShaftStyle::Uniform, start_cap: None, end_cap: None }),
            mk(AnnotationKind::Rect { x: 20.0, y: 20.0, w: 60.0, h: 40.0, corner_radius: 6.0 }),
            mk(AnnotationKind::Ellipse { x: 100.0, y: 20.0, w: 50.0, h: 35.0 }),
            mk(AnnotationKind::Freehand { points: vec![PointF::new(5.0, 5.0), PointF::new(15.0, 25.0), PointF::new(35.0, 15.0)] }),
            mk(AnnotationKind::Highlighter { points: vec![PointF::new(20.0, 110.0), PointF::new(120.0, 110.0)] }),
            mk(AnnotationKind::Text { x: 10.0, y: 120.0, w: 80.0, h: 20.0, text: "HELLO".into(), bg_box: true }),
            mk(AnnotationKind::Callout { x: 80.0, y: 80.0, w: 70.0, h: 30.0, tail_x: 60.0, tail_y: 125.0, text: "TIP".into() }),
            mk(AnnotationKind::StepBadge { x: 160.0, y: 30.0, radius: 14.0, label: "1".into(), shape: BadgeShape::Circle }),
            mk(AnnotationKind::Blur { x: 10.0, y: 80.0, w: 30.0, h: 20.0, radius: 4 }),
            mk(AnnotationKind::Pixelate { x: 50.0, y: 80.0, w: 30.0, h: 20.0, block_size: 6 }),
            mk(AnnotationKind::Spotlight { x: 40.0, y: 40.0, w: 120.0, h: 80.0, shape: SpotlightShape::Ellipse, dim_opacity: 0.4 }),
            mk(AnnotationKind::Magnifier { src_x: 40.0, src_y: 40.0, dst_x: 155.0, dst_y: 110.0, radius: 24.0, zoom: 2.0, show_connector: true }),
            mk(AnnotationKind::Stamp { x: 10.0, y: 10.0, w: 48.0, h: 24.0, stamp_id: "approved".into(), custom_png_b64: None }),
        ];
        let out = flatten_annotations(&base, &anns);
        assert_eq!(out.dimensions(), (200, 150));
        assert_ne!(out.as_raw(), base.as_raw());
    }

    #[test]
    fn annotation_rotation_shadow_hollow_dashed_and_bold_italic_work() {
        let base = RgbaImage::from_pixel(240, 180, Rgba([245, 247, 250, 255]));
        let mk = |kind: AnnotationKind,
                  fill: Option<[u8; 4]>,
                  dash: DashStyle,
                  rot: f32,
                  shadow: bool,
                  bold: bool,
                  italic: bool| Annotation {
            id: "s".into(),
            kind,
            stroke_color: [239, 68, 68, 255],
            fill_color: fill,
            stroke_width: 3.0,
            opacity: 0.75,
            dash_style: dash,
            shadow,
            font_size: 20.0,
            font_family: None,
            font_bold: bold,
            font_italic: italic,
            font_underline: false,
            font_strikethrough: false,
            text_align: TextAlign::Left,
            text_outline_color: None,
            text_outline_width: 0.0,
            rotation: rot,
            z_index: 0,
        };

        // Hollow callout must keep its interior pixels identical to background
        let hollow_callout = mk(
            AnnotationKind::Callout {
                x: 60.0,
                y: 40.0,
                w: 100.0,
                h: 60.0,
                tail_x: 40.0,
                tail_y: 120.0,
                text: "".into(),
            },
            None,
            DashStyle::Dashed,
            0.0,
            false,
            false,
            false,
        );
        let co_out = flatten_annotations(&base, &[hollow_callout]);
        assert_eq!(co_out.get_pixel(110, 70).0, base.get_pixel(110, 70).0);

        let anns = vec![
            mk(
                AnnotationKind::Text {
                    x: 20.0,
                    y: 20.0,
                    w: 120.0,
                    h: 30.0,
                    text: "测试 Bold".into(),
                    bg_box: false,
                },
                None,
                DashStyle::Solid,
                -15.0,
                true,
                true,
                true,
            ),
            mk(
                AnnotationKind::Callout {
                    x: 60.0,
                    y: 60.0,
                    w: 110.0,
                    h: 50.0,
                    tail_x: 45.0,
                    tail_y: 135.0,
                    text: "气泡".into(),
                },
                None,
                DashStyle::Dashed,
                20.0,
                true,
                true,
                false,
            ),
            mk(
                AnnotationKind::Rect {
                    x: 30.0,
                    y: 100.0,
                    w: 80.0,
                    h: 45.0,
                    corner_radius: 12.0,
                },
                None,
                DashStyle::Dashed,
                30.0,
                true,
                false,
                false,
            ),
            mk(
                AnnotationKind::Ellipse {
                    x: 130.0,
                    y: 95.0,
                    w: 70.0,
                    h: 45.0,
                },
                None,
                DashStyle::Dotted,
                -25.0,
                false,
                false,
                false,
            ),
            mk(
                AnnotationKind::Arrow {
                    x1: 20.0,
                    y1: 150.0,
                    x2: 180.0,
                    y2: 150.0,
                    cx: Some(100.0),
                    cy: Some(120.0),
                    double_headed: true,
                    head_style: ArrowHeadStyle::Open,
                    shaft_style: ArrowShaftStyle::Uniform,
                    start_cap: None,
                    end_cap: None,
                },
                None,
                DashStyle::Dotted,
                12.0,
                true,
                false,
                false,
            ),
            mk(
                AnnotationKind::Line {
                    x1: 20.0,
                    y1: 165.0,
                    x2: 200.0,
                    y2: 165.0,
                    start_cap: LineCapShape::Bar,
                    end_cap: LineCapShape::Bar,
                },
                None,
                DashStyle::Dashed,
                -10.0,
                false,
                false,
                false,
            ),
            mk(
                AnnotationKind::Freehand {
                    points: vec![
                        PointF::new(10.0, 10.0),
                        PointF::new(50.0, 35.0),
                        PointF::new(90.0, 20.0),
                    ],
                },
                None,
                DashStyle::Dashed,
                18.0,
                false,
                false,
                false,
            ),
            mk(
                AnnotationKind::Blur {
                    x: 140.0,
                    y: 10.0,
                    w: 60.0,
                    h: 40.0,
                    radius: 6,
                },
                None,
                DashStyle::Solid,
                25.0,
                false,
                false,
                false,
            ),
            mk(
                AnnotationKind::Pixelate {
                    x: 150.0,
                    y: 55.0,
                    w: 60.0,
                    h: 35.0,
                    block_size: 8,
                },
                None,
                DashStyle::Solid,
                -20.0,
                false,
                false,
                false,
            ),
            mk(
                AnnotationKind::Spotlight {
                    x: 40.0,
                    y: 30.0,
                    w: 140.0,
                    h: 100.0,
                    shape: SpotlightShape::Rect,
                    dim_opacity: 0.45,
                },
                None,
                DashStyle::Solid,
                15.0,
                false,
                false,
                false,
            ),
        ];
        let out = flatten_annotations(&base, &anns);
        assert_eq!(out.dimensions(), (240, 180));
        assert_ne!(out.as_raw(), base.as_raw());
    }

    #[test]
    fn arrows_caps_tapered_and_cubic_curve_render_cleanly() {
        let base = RgbaImage::from_pixel(260, 200, Rgba([255, 255, 255, 255]));
        let mk = |kind: AnnotationKind, sw: f32, dash: DashStyle, rot: f32| Annotation {
            id: "ac".into(),
            kind,
            stroke_color: [239, 68, 68, 255],
            fill_color: None,
            stroke_width: sw,
            opacity: 1.0,
            dash_style: dash,
            shadow: false,
            font_size: 16.0,
            font_family: None,
            font_bold: false,
            font_italic: false,
            font_underline: false,
            font_strikethrough: false,
            text_align: TextAlign::Left,
            text_outline_color: None,
            text_outline_width: 0.0,
            rotation: rot,
            z_index: 0,
        };

        // 1. Thick arrow tip must NOT have round-cap protrusion past x=120
        let thick = mk(
            AnnotationKind::Arrow {
                x1: 20.0,
                y1: 50.0,
                x2: 120.0,
                y2: 50.0,
                cx: None,
                cy: None,
                double_headed: false,
                head_style: ArrowHeadStyle::Filled,
                shaft_style: ArrowShaftStyle::Uniform,
                start_cap: None,
                end_cap: None,
            },
            12.0,
            DashStyle::Solid,
            0.0,
        );
        let thick_out = flatten_annotations(&base, &[thick]);
        for x in 122..140 {
            assert_eq!(
                thick_out.get_pixel(x, 50).0,
                [255, 255, 255, 255],
                "shaft protruded past arrow tip at x={x}"
            );
        }

        // 2. Hollow circle line cap must keep circle center pixel untouched
        let circle_line = mk(
            AnnotationKind::Line {
                x1: 50.0,
                y1: 100.0,
                x2: 150.0,
                y2: 100.0,
                start_cap: LineCapShape::Circle,
                end_cap: LineCapShape::Circle,
            },
            4.0,
            DashStyle::Solid,
            0.0,
        );
        let circ_out = flatten_annotations(&base, &[circle_line]);
        assert_eq!(circ_out.get_pixel(50, 100).0, [255, 255, 255, 255]);
        assert_eq!(circ_out.get_pixel(150, 100).0, [255, 255, 255, 255]);

        // 3. Tapered, double-headed, bar, dot, diamond, dot->arrow, and cubic curve
        let all = vec![
            mk(
                AnnotationKind::Arrow {
                    x1: 20.0, y1: 25.0, x2: 160.0, y2: 25.0, cx: None, cy: None,
                    double_headed: false, head_style: ArrowHeadStyle::Filled,
                    shaft_style: ArrowShaftStyle::TaperWideHead, start_cap: None, end_cap: None,
                },
                6.0, DashStyle::Solid, 0.0,
            ),
            mk(
                AnnotationKind::Arrow {
                    x1: 20.0, y1: 75.0, x2: 160.0, y2: 75.0, cx: Some(90.0), cy: Some(55.0),
                    double_headed: false, head_style: ArrowHeadStyle::Tapered,
                    shaft_style: ArrowShaftStyle::TaperWideTail,
                    start_cap: Some(LineCapShape::None),
                    end_cap: Some(LineCapShape::ArrowTriangle),
                },
                6.0, DashStyle::Solid, 0.0,
            ),
            mk(
                AnnotationKind::Arrow {
                    x1: 20.0, y1: 110.0, x2: 180.0, y2: 110.0, cx: None, cy: None,
                    double_headed: true, head_style: ArrowHeadStyle::Filled,
                    shaft_style: ArrowShaftStyle::TaperWideHead, start_cap: None, end_cap: None,
                },
                5.0, DashStyle::Solid, 0.0,
            ),
            mk(
                AnnotationKind::Line {
                    x1: 20.0, y1: 130.0, x2: 180.0, y2: 130.0,
                    start_cap: LineCapShape::Bar, end_cap: LineCapShape::Bar,
                },
                3.0, DashStyle::Solid, 0.0,
            ),
            mk(
                AnnotationKind::Line {
                    x1: 20.0, y1: 150.0, x2: 180.0, y2: 150.0,
                    start_cap: LineCapShape::Dot, end_cap: LineCapShape::ArrowFilled,
                },
                3.0, DashStyle::Dashed, 0.0,
            ),
            mk(
                AnnotationKind::Line {
                    x1: 20.0, y1: 170.0, x2: 180.0, y2: 170.0,
                    start_cap: LineCapShape::Diamond, end_cap: LineCapShape::Diamond,
                },
                3.0, DashStyle::Solid, 0.0,
            ),
            mk(
                AnnotationKind::Curve {
                    x1: 190.0, y1: 30.0, cx1: 240.0, cy1: 50.0, cx2: 180.0, cy2: 130.0, x2: 240.0, y2: 170.0,
                    start_cap: LineCapShape::Dot, end_cap: LineCapShape::ArrowFilled,
                },
                4.0, DashStyle::Dashed, 10.0,
            ),
        ];
        let out = flatten_annotations(&base, &all);
        assert_eq!(out.dimensions(), (260, 200));
        assert_ne!(out.as_raw(), base.as_raw());
    }

    #[test]
    fn text_fonts_decorations_align_and_outline_render_cleanly() {
        let base = RgbaImage::from_pixel(320, 220, Rgba([226, 232, 240, 255]));
        let mk_txt = |text: &str,
                      y: f32,
                      family: &str,
                      underline: bool,
                      strike: bool,
                      align: TextAlign,
                      outline: Option<[u8; 4]>| Annotation {
            id: "tx".into(),
            kind: AnnotationKind::Text {
                x: 20.0,
                y,
                w: 280.0,
                h: 48.0,
                text: text.into(),
                bg_box: false,
            },
            stroke_color: [220, 38, 38, 255],
            fill_color: None,
            stroke_width: 2.0,
            opacity: 1.0,
            dash_style: DashStyle::Solid,
            shadow: false,
            font_size: 26.0,
            font_family: Some(family.into()),
            font_bold: true,
            font_italic: false,
            font_underline: underline,
            font_strikethrough: strike,
            text_align: align,
            text_outline_color: outline,
            text_outline_width: if outline.is_some() { 2.5 } else { 0.0 },
            rotation: 0.0,
            z_index: 0,
        };
        let anns = vec![
            mk_txt("楷体描边", 16.0, "KaiTi", true, false, TextAlign::Left, Some([255, 255, 255, 255])),
            mk_txt("宋体居中", 72.0, "SimSun", false, true, TextAlign::Center, None),
            mk_txt("Consolas OK", 128.0, "Consolas", false, false, TextAlign::Right, None),
            Annotation {
                id: "co".into(),
                kind: AnnotationKind::Callout {
                    x: 40.0,
                    y: 168.0,
                    w: 180.0,
                    h: 40.0,
                    tail_x: 20.0,
                    tail_y: 215.0,
                    text: "黑体气泡".into(),
                },
                stroke_color: [255, 255, 255, 255],
                fill_color: Some([15, 23, 42, 240]),
                stroke_width: 2.0,
                opacity: 1.0,
                dash_style: DashStyle::Solid,
                shadow: true,
                font_size: 20.0,
                font_family: Some("SimHei".into()),
                font_bold: true,
                font_italic: false,
                font_underline: true,
                font_strikethrough: false,
                text_align: TextAlign::Center,
                text_outline_color: None,
                text_outline_width: 0.0,
                rotation: 0.0,
                z_index: 1,
            },
        ];
        let out = flatten_annotations(&base, &anns);
        assert_eq!(out.dimensions(), (320, 220));
        assert_ne!(out.as_raw(), base.as_raw());
    }

    #[test]
    fn polyline_and_polygon_render_cleanly() {
        let base = RgbaImage::from_pixel(260, 200, Rgba([255, 255, 255, 255]));
        let mk = |kind: AnnotationKind, fill: Option<[u8; 4]>, dash: DashStyle, rot: f32, shadow: bool| Annotation {
            id: "pp".into(),
            kind,
            stroke_color: [239, 68, 68, 255],
            fill_color: fill,
            stroke_width: 3.0,
            opacity: 1.0,
            dash_style: dash,
            shadow,
            font_size: 16.0,
            font_family: None,
            font_bold: false,
            font_italic: false,
            font_underline: false,
            font_strikethrough: false,
            text_align: TextAlign::Left,
            text_outline_color: None,
            text_outline_width: 0.0,
            rotation: rot,
            z_index: 0,
        };

        // Hollow polygon interior center pixel must stay untouched
        let hollow_poly = mk(
            AnnotationKind::Polygon {
                points: vec![
                    PointF::new(40.0, 40.0),
                    PointF::new(140.0, 40.0),
                    PointF::new(140.0, 120.0),
                    PointF::new(40.0, 120.0),
                ],
            },
            None,
            DashStyle::Dashed,
            0.0,
            false,
        );
        let hp_out = flatten_annotations(&base, &[hollow_poly]);
        assert_eq!(hp_out.get_pixel(90, 80).0, [255, 255, 255, 255]);

        let anns = vec![
            mk(
                AnnotationKind::Polyline {
                    points: vec![
                        PointF::new(20.0, 30.0),
                        PointF::new(90.0, 15.0),
                        PointF::new(140.0, 80.0),
                        PointF::new(220.0, 40.0),
                    ],
                    start_cap: LineCapShape::Dot,
                    end_cap: LineCapShape::ArrowFilled,
                },
                None,
                DashStyle::Dashed,
                8.0,
                true,
            ),
            mk(
                AnnotationKind::Polygon {
                    points: vec![
                        PointF::new(180.0, 100.0),
                        PointF::new(230.0, 120.0),
                        PointF::new(220.0, 175.0),
                        PointF::new(160.0, 170.0),
                        PointF::new(150.0, 125.0),
                    ],
                },
                Some([250, 204, 21, 200]),
                DashStyle::Solid,
                15.0,
                true,
            ),
        ];
        let out = flatten_annotations(&base, &anns);
        assert_eq!(out.dimensions(), (260, 200));
        assert_ne!(out.as_raw(), base.as_raw());
    }

    #[test]
    fn scrolling_stitcher_handles_sticky_header_and_footer() {
        let w = 80u32;
        let header_h = 16u32;
        let footer_h = 12u32;
        let body_total_h = 260u32;
        let win_body_h = 90u32;

        // Build deterministic rich texture so scroll offsets are unambiguous
        let mut full_body = RgbaImage::new(w, body_total_h);
        for y in 0..body_total_h {
            for x in 0..w {
                let stripe = ((y * 17 + x * 5) ^ (y * 31)).wrapping_mul(37);
                full_body.put_pixel(
                    x,
                    y,
                    Rgba([
                        (stripe & 0xFF) as u8,
                        ((stripe >> 3) ^ (y * 13)) as u8,
                        ((y * 9 + x * 3) & 0xFF) as u8,
                        255,
                    ]),
                );
            }
        }

        let make_frame = |scroll_y: u32| -> RgbaImage {
            let mut f = RgbaImage::new(w, header_h + win_body_h + footer_h);
            for y in 0..header_h {
                for x in 0..w {
                    f.put_pixel(x, y, Rgba([20, 40, 80, 255]));
                }
            }
            for y in 0..win_body_h {
                for x in 0..w {
                    f.put_pixel(x, header_h + y, *full_body.get_pixel(x, scroll_y + y));
                }
            }
            for y in 0..footer_h {
                for x in 0..w {
                    f.put_pixel(x, header_h + win_body_h + y, Rgba([60, 60, 60, 255]));
                }
            }
            f
        };

        let frames = vec![make_frame(0), make_frame(45), make_frame(95), make_frame(140)];
        let stitched = stitch_vertical(&frames, &StitchOptions::default()).unwrap();
        let expected_h = header_h + (140 + win_body_h) + footer_h;
        assert_eq!(stitched.width(), w);
        assert_eq!(stitched.height(), expected_h);
        // Header preserved once
        assert_eq!(stitched.get_pixel(10, 5).0, [20, 40, 80, 255]);
        // Footer preserved once
        assert_eq!(stitched.get_pixel(10, expected_h - 4).0, [60, 60, 60, 255]);
    }

    #[test]
    fn multi_page_pdf_and_formats_encode_validly() {
        let p1 = synthetic_gradient(120, 90);
        let p2 = synthetic_gradient(80, 120);
        let pdf = generate_multi_page_pdf(
            &[&p1, &p2],
            &PdfExportOptions {
                page_size: PdfPageSize::A4,
                landscape: false,
                margin_pt: 24.0,
                jpeg_quality: None,
                title: Some("Test".into()),
            },
        )
        .unwrap();
        let s = String::from_utf8_lossy(&pdf);
        assert!(s.starts_with("%PDF-1.4"));
        assert!(s.contains("/Count 2"));
        assert!(s.contains("xref"));
        assert!(s.ends_with("%%EOF\n"));

        for fmt in [
            ImageFormat::Png,
            ImageFormat::Jpeg,
            ImageFormat::Webp,
            ImageFormat::Bmp,
            ImageFormat::Tiff,
            ImageFormat::Gif,
            ImageFormat::Tga,
            ImageFormat::Ico,
            ImageFormat::Pdf,
        ] {
            let bytes = encode_image(&p1, fmt, 85).unwrap();
            assert!(!bytes.is_empty(), "empty bytes for {:?}", fmt);
        }
        assert!(estimate_size(&p1, ImageFormat::Png, 90).unwrap() > 0);
    }
}

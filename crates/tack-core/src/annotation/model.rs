use crate::types::PointF;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DashStyle {
    #[default]
    Solid,
    Dashed,
    Dotted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArrowHeadStyle {
    #[default]
    Filled,
    Open,
    Tapered,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LineCapShape {
    #[default]
    None,
    ArrowFilled,
    ArrowOpen,
    ArrowTriangle,
    Bar,
    Dot,
    Circle,
    Diamond,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArrowShaftStyle {
    #[default]
    Uniform,
    TaperWideHead,
    TaperWideTail,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextAlign {
    #[default]
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BadgeShape {
    #[default]
    Circle,
    Square,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpotlightShape {
    #[default]
    Rect,
    Ellipse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AnnotationKind {
    Line {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        #[serde(default)]
        start_cap: LineCapShape,
        #[serde(default)]
        end_cap: LineCapShape,
    },
    Arrow {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        cx: Option<f32>,
        cy: Option<f32>,
        double_headed: bool,
        head_style: ArrowHeadStyle,
        #[serde(default)]
        shaft_style: ArrowShaftStyle,
        #[serde(default)]
        start_cap: Option<LineCapShape>,
        #[serde(default)]
        end_cap: Option<LineCapShape>,
    },
    Curve {
        x1: f32,
        y1: f32,
        cx1: f32,
        cy1: f32,
        cx2: f32,
        cy2: f32,
        x2: f32,
        y2: f32,
        #[serde(default)]
        start_cap: LineCapShape,
        #[serde(default)]
        end_cap: LineCapShape,
    },
    Rect {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        corner_radius: f32,
    },
    Ellipse {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
    },
    Freehand {
        points: Vec<PointF>,
    },
    Highlighter {
        points: Vec<PointF>,
    },
    Polyline {
        points: Vec<PointF>,
        #[serde(default)]
        start_cap: LineCapShape,
        #[serde(default)]
        end_cap: LineCapShape,
    },
    Polygon {
        points: Vec<PointF>,
    },
    Text {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        text: String,
        bg_box: bool,
    },
    Callout {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        tail_x: f32,
        tail_y: f32,
        text: String,
    },
    StepBadge {
        x: f32,
        y: f32,
        radius: f32,
        label: String,
        shape: BadgeShape,
    },
    Blur {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        radius: u32,
    },
    Pixelate {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        block_size: u32,
    },
    Spotlight {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        shape: SpotlightShape,
        dim_opacity: f32,
    },
    Magnifier {
        src_x: f32,
        src_y: f32,
        dst_x: f32,
        dst_y: f32,
        radius: f32,
        zoom: f32,
        show_connector: bool,
    },
    Stamp {
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        stamp_id: String,
        custom_png_b64: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Annotation {
    pub id: String,
    pub kind: AnnotationKind,
    pub stroke_color: [u8; 4],
    pub fill_color: Option<[u8; 4]>,
    pub stroke_width: f32,
    pub opacity: f32,
    #[serde(default)]
    pub dash_style: DashStyle,
    #[serde(default)]
    pub shadow: bool,
    #[serde(default = "default_font_size")]
    pub font_size: f32,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_bold: bool,
    #[serde(default)]
    pub font_italic: bool,
    #[serde(default)]
    pub font_underline: bool,
    #[serde(default)]
    pub font_strikethrough: bool,
    #[serde(default)]
    pub text_align: TextAlign,
    #[serde(default)]
    pub text_outline_color: Option<[u8; 4]>,
    #[serde(default)]
    pub text_outline_width: f32,
    #[serde(default)]
    pub rotation: f32,
    #[serde(default)]
    pub z_index: i32,
}

fn default_font_size() -> f32 {
    18.0
}

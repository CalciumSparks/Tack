use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColorFormats {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
    pub hex: String,
    pub hex_upper: String,
    pub rgb: String,
    pub rgba: String,
    pub hsl: String,
    pub hsv: String,
    pub cmyk: String,
    pub decimal: u32,
    pub luminance: f32,
    pub contrast_on_black: f32,
    pub contrast_on_white: f32,
    pub shades: Vec<String>,
}

pub fn rgb_to_hsl(r: u8, g: u8, b: u8) -> (f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let delta = max - min;
    let l = (max + min) * 0.5;
    if delta < 1e-5 {
        return (0.0, 0.0, l * 100.0);
    }
    let s = if l > 0.5 {
        delta / (2.0 - max - min)
    } else {
        delta / (max + min)
    };
    let h = if (max - rf).abs() < 1e-5 {
        ((gf - bf) / delta).rem_euclid(6.0) * 60.0
    } else if (max - gf).abs() < 1e-5 {
        ((bf - rf) / delta + 2.0) * 60.0
    } else {
        ((rf - gf) / delta + 4.0) * 60.0
    };
    (h, s * 100.0, l * 100.0)
}

pub fn hsl_to_rgb(h: f32, s: f32, l: f32) -> (u8, u8, u8) {
    let h = h.rem_euclid(360.0);
    let s = (s / 100.0).clamp(0.0, 1.0);
    let l = (l / 100.0).clamp(0.0, 1.0);
    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let x = c * (1.0 - ((h / 60.0).rem_euclid(2.0) - 1.0).abs());
    let m = l - c * 0.5;
    let (rp, gp, bp) = match h as u32 {
        0..=59 => (c, x, 0.0),
        60..=119 => (x, c, 0.0),
        120..=179 => (0.0, c, x),
        180..=239 => (0.0, x, c),
        240..=299 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    (
        ((rp + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((gp + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((bp + m) * 255.0).round().clamp(0.0, 255.0) as u8,
    )
}

pub fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let delta = max - min;
    let v = max * 100.0;
    let s = if max < 1e-5 { 0.0 } else { delta / max * 100.0 };
    let h = if delta < 1e-5 {
        0.0
    } else if (max - rf).abs() < 1e-5 {
        ((gf - bf) / delta).rem_euclid(6.0) * 60.0
    } else if (max - gf).abs() < 1e-5 {
        ((bf - rf) / delta + 2.0) * 60.0
    } else {
        ((rf - gf) / delta + 4.0) * 60.0
    };
    (h, s, v)
}

pub fn rgb_to_cmyk(r: u8, g: u8, b: u8) -> (f32, f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let k = 1.0 - rf.max(gf).max(bf);
    if k >= 0.9999 {
        return (0.0, 0.0, 0.0, 100.0);
    }
    let c = (1.0 - rf - k) / (1.0 - k) * 100.0;
    let m = (1.0 - gf - k) / (1.0 - k) * 100.0;
    let y = (1.0 - bf - k) / (1.0 - k) * 100.0;
    (c, m, y, k * 100.0)
}

pub fn relative_luminance(r: u8, g: u8, b: u8) -> f32 {
    fn channel(c: u8) -> f32 {
        let v = c as f32 / 255.0;
        if v <= 0.03928 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    }
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

pub fn contrast_ratio(l1: f32, l2: f32) -> f32 {
    let (hi, lo) = if l1 > l2 { (l1, l2) } else { (l2, l1) };
    (hi + 0.05) / (lo + 0.05)
}

pub fn generate_shades_and_tints(r: u8, g: u8, b: u8, count: usize) -> Vec<String> {
    let count = count.max(3);
    let mut result = Vec::with_capacity(count);
    let half = (count - 1) as f32 * 0.5;
    for i in 0..count {
        let t = (i as f32 - half) / half; // -1.0 (dark) .. 0.0 (base) .. 1.0 (light)
        let (nr, ng, nb) = if t < 0.0 {
            let f = 1.0 + t * 0.75;
            (
                (r as f32 * f).round() as u8,
                (g as f32 * f).round() as u8,
                (b as f32 * f).round() as u8,
            )
        } else {
            let f = t * 0.85;
            (
                (r as f32 + (255.0 - r as f32) * f).round() as u8,
                (g as f32 + (255.0 - g as f32) * f).round() as u8,
                (b as f32 + (255.0 - b as f32) * f).round() as u8,
            )
        };
        result.push(format!("#{:02x}{:02x}{:02x}", nr, ng, nb));
    }
    result
}

pub fn format_color(r: u8, g: u8, b: u8, a: u8) -> ColorFormats {
    let (h, s, l) = rgb_to_hsl(r, g, b);
    let (hv, sv, vv) = rgb_to_hsv(r, g, b);
    let (c, m, y, k) = rgb_to_cmyk(r, g, b);
    let lum = relative_luminance(r, g, b);
    ColorFormats {
        r,
        g,
        b,
        a,
        hex: format!("#{:02x}{:02x}{:02x}", r, g, b),
        hex_upper: format!("#{:02X}{:02X}{:02X}", r, g, b),
        rgb: format!("rgb({}, {}, {})", r, g, b),
        rgba: format!("rgba({}, {}, {}, {:.2})", r, g, b, a as f32 / 255.0),
        hsl: format!("hsl({:.0}, {:.0}%, {:.0}%)", h, s, l),
        hsv: format!("hsv({:.0}, {:.0}%, {:.0}%)", hv, sv, vv),
        cmyk: format!("cmyk({:.0}%, {:.0}%, {:.0}%, {:.0}%)", c, m, y, k),
        decimal: ((r as u32) << 16) | ((g as u32) << 8) | (b as u32),
        luminance: lum,
        contrast_on_black: contrast_ratio(lum, 0.0),
        contrast_on_white: contrast_ratio(lum, 1.0),
        shades: generate_shades_and_tints(r, g, b, 9),
    }
}

pub fn parse_hex_color(s: &str) -> Option<[u8; 4]> {
    let hex = s.trim().trim_start_matches('#');
    match hex.len() {
        3 => {
            let r = u8::from_str_radix(&hex[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&hex[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&hex[2..3], 16).ok()? * 17;
            Some([r, g, b, 255])
        }
        6 => {
            let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
            let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
            let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
            Some([r, g, b, 255])
        }
        8 => {
            let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
            let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
            let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
            let a = u8::from_str_radix(&hex[6..8], 16).ok()?;
            Some([r, g, b, a])
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_hsl_and_formats() {
        let cf = format_color(59, 130, 246, 255);
        assert_eq!(cf.hex, "#3b82f6");
        assert_eq!(cf.hex_upper, "#3B82F6");
        assert_eq!(cf.decimal, 0x3b82f6);
        assert_eq!(cf.shades.len(), 9);
        assert_eq!(cf.shades[4], "#3b82f6");
        assert_eq!(parse_hex_color("#3b82f6"), Some([59, 130, 246, 255]));
        let (h, s, l) = rgb_to_hsl(59, 130, 246);
        let (r2, g2, b2) = hsl_to_rgb(h, s, l);
        assert!((r2 as i32 - 59).abs() <= 1);
        assert!((g2 as i32 - 130).abs() <= 1);
        assert!((b2 as i32 - 246).abs() <= 1);
    }

    #[test]
    fn black_and_white_contrast() {
        let w = format_color(255, 255, 255, 255);
        assert!((w.contrast_on_black - 21.0).abs() < 0.1);
        assert!((w.contrast_on_white - 1.0).abs() < 0.01);
    }
}

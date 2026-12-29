use crate::windows::capture::capture_rect;
use image::RgbaImage;
use tack_core::{Point, Rect, TackError, TackResult};
use windows::Win32::Foundation::POINT;
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

pub fn cursor_position() -> TackResult<Point> {
    unsafe {
        let mut pt = POINT::default();
        GetCursorPos(&mut pt)
            .map_err(|e| TackError::Platform(format!("GetCursorPos failed: {}", e)))?;
        Ok(Point::new(pt.x, pt.y))
    }
}

pub fn sample_cursor_patch(radius: u32) -> TackResult<(Point, RgbaImage)> {
    let pt = cursor_position()?;
    let r = radius.clamp(4, 128) as i32;
    let side = (r * 2 + 1) as u32;
    let img = capture_rect(Rect::new(pt.x - r, pt.y - r, side, side), false)?;
    Ok((pt, img))
}

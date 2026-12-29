use image::RgbaImage;
use std::mem::size_of;
use tack_core::{MonitorInfo, Rect, TackError, TackResult};
use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
    EnumDisplayMonitors, GetDC, GetDIBits, GetMonitorInfoW, ReleaseDC, SelectObject,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, HDC, HGDIOBJ, HMONITOR,
    MONITORINFOEXW, SRCCOPY,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    DrawIconEx, GetCursorInfo, GetIconInfo, CURSORINFO, CURSOR_SHOWING, DI_NORMAL,
};

struct ScreenDcGuard(HDC);
impl Drop for ScreenDcGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = ReleaseDC(None, self.0);
            }
        }
    }
}

struct MemDcGuard(HDC);
impl Drop for MemDcGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = DeleteDC(self.0);
            }
        }
    }
}

struct BitmapGuard(HGDIOBJ);
impl Drop for BitmapGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = DeleteObject(self.0);
            }
        }
    }
}

struct SelectGuard {
    hdc: HDC,
    prev: HGDIOBJ,
}
impl Drop for SelectGuard {
    fn drop(&mut self) {
        if !self.hdc.is_invalid() && !self.prev.is_invalid() {
            unsafe {
                SelectObject(self.hdc, self.prev);
            }
        }
    }
}

unsafe extern "system" fn monitor_enum_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<MonitorInfo>);
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    if GetMonitorInfoW(hmonitor, &mut info.monitorInfo).as_bool() {
        let rc = info.monitorInfo.rcMonitor;
        let name_len = info
            .szDevice
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(info.szDevice.len());
        let name = String::from_utf16_lossy(&info.szDevice[..name_len]);
        let mut dpi_x = 96u32;
        let mut dpi_y = 96u32;
        let _ = GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
        let id = list.len() as u32;
        list.push(MonitorInfo {
            id,
            name: if name.is_empty() {
                format!("Display {}", id + 1)
            } else {
                name
            },
            rect: Rect::new(
                rc.left,
                rc.top,
                (rc.right - rc.left).max(0) as u32,
                (rc.bottom - rc.top).max(0) as u32,
            ),
            scale_factor: (dpi_x as f64 / 96.0).max(0.5),
            is_primary: (info.monitorInfo.dwFlags & 1) != 0,
        });
    }
    BOOL(1)
}

pub fn list_monitors() -> TackResult<Vec<MonitorInfo>> {
    let mut monitors: Vec<MonitorInfo> = Vec::new();
    unsafe {
        let ptr = &mut monitors as *mut Vec<MonitorInfo> as isize;
        let _ = EnumDisplayMonitors(HDC::default(), None, Some(monitor_enum_proc), LPARAM(ptr));
    }
    if monitors.is_empty() {
        return Err(TackError::Platform("No displays detected".to_string()));
    }
    Ok(monitors)
}

pub fn capture_rect(rect: Rect, include_cursor: bool) -> TackResult<RgbaImage> {
    if rect.is_empty() {
        return Err(TackError::InvalidRect("Capture rectangle is empty".to_string()));
    }
    let w = rect.width as i32;
    let h = rect.height as i32;

    unsafe {
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err(TackError::Platform("GetDC(NULL) failed".to_string()));
        }
        let screen_guard = ScreenDcGuard(screen_dc);

        let mem_dc = CreateCompatibleDC(screen_guard.0);
        if mem_dc.is_invalid() {
            return Err(TackError::Platform("CreateCompatibleDC failed".to_string()));
        }
        let mem_guard = MemDcGuard(mem_dc);

        let bmp = CreateCompatibleBitmap(screen_guard.0, w, h);
        if bmp.is_invalid() {
            return Err(TackError::Platform("CreateCompatibleBitmap failed".to_string()));
        }
        let bmp_guard = BitmapGuard(HGDIOBJ(bmp.0));

        let prev = SelectObject(mem_guard.0, bmp_guard.0);
        let _select_guard = SelectGuard {
            hdc: mem_guard.0,
            prev,
        };

        let blt = BitBlt(
            mem_guard.0,
            0,
            0,
            w,
            h,
            screen_guard.0,
            rect.x,
            rect.y,
            SRCCOPY | CAPTUREBLT,
        );
        if let Err(e) = blt {
            return Err(TackError::Platform(format!("BitBlt failed: {}", e)));
        }

        if include_cursor {
            draw_cursor_onto(mem_guard.0, rect.x, rect.y);
        }

        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
        let rows = GetDIBits(
            mem_guard.0,
            bmp,
            0,
            h as u32,
            Some(buf.as_mut_ptr() as *mut _),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        if rows == 0 {
            return Err(TackError::Platform("GetDIBits returned 0 rows".to_string()));
        }

        // Convert BGRA -> RGBA and force opaque alpha on GDI desktop captures
        for chunk in buf.chunks_exact_mut(4) {
            chunk.swap(0, 2);
            chunk[3] = 255;
        }

        RgbaImage::from_raw(rect.width, rect.height, buf)
            .ok_or_else(|| TackError::Platform("Failed to construct RgbaImage".to_string()))
    }
}

unsafe fn draw_cursor_onto(mem_dc: HDC, origin_x: i32, origin_y: i32) {
    let mut ci = CURSORINFO {
        cbSize: size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    if GetCursorInfo(&mut ci).is_ok() && (ci.flags.0 & CURSOR_SHOWING.0) != 0 {
        let mut hotspot_x = 0i32;
        let mut hotspot_y = 0i32;
        let mut ii = Default::default();
        if GetIconInfo(ci.hCursor, &mut ii).is_ok() {
            hotspot_x = ii.xHotspot as i32;
            hotspot_y = ii.yHotspot as i32;
            if !ii.hbmMask.is_invalid() {
                let _ = DeleteObject(HGDIOBJ(ii.hbmMask.0));
            }
            if !ii.hbmColor.is_invalid() {
                let _ = DeleteObject(HGDIOBJ(ii.hbmColor.0));
            }
        }
        let cx = ci.ptScreenPos.x - origin_x - hotspot_x;
        let cy = ci.ptScreenPos.y - origin_y - hotspot_y;
        let _ = DrawIconEx(mem_dc, cx, cy, ci.hCursor, 0, 0, 0, None, DI_NORMAL);
    }
}

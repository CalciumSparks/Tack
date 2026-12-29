use std::mem::size_of;
use tack_core::{Rect, TackError, TackResult, WindowInfo};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::UI::WindowsAndMessaging::{
    ChildWindowFromPointEx, EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow,
    GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, CWP_SKIPDISABLED, CWP_SKIPINVISIBLE, CWP_SKIPTRANSPARENT,
};

unsafe fn window_rect(hwnd: HWND) -> Option<Rect> {
    let mut rc = RECT::default();
    let res = DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS,
        &mut rc as *mut _ as *mut _,
        size_of::<RECT>() as u32,
    );
    if res.is_err() && GetWindowRect(hwnd, &mut rc).is_err() {
        return None;
    }
    let w = (rc.right - rc.left).max(0) as u32;
    let h = (rc.bottom - rc.top).max(0) as u32;
    if w < 8 || h < 8 {
        return None;
    }
    Some(Rect::new(rc.left, rc.top, w, h))
}

unsafe fn window_title(hwnd: HWND) -> String {
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; (len + 1) as usize];
    let read = GetWindowTextW(hwnd, &mut buf);
    String::from_utf16_lossy(&buf[..read as usize])
}

unsafe fn window_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let read = GetClassNameW(hwnd, &mut buf);
    if read <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..read as usize])
    }
}

unsafe fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: u32 = 0;
    let res = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        &mut cloaked as *mut _ as *mut _,
        size_of::<u32>() as u32,
    );
    res.is_ok() && cloaked != 0
}

unsafe fn is_own_process(hwnd: HWND) -> bool {
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    pid == std::process::id()
}

pub fn active_window_info() -> TackResult<WindowInfo> {
    unsafe {
        let hwnd = GetForegroundWindow();
        let is_shell_or_self = if hwnd.0.is_null() {
            true
        } else {
            let cls = window_class(hwnd);
            is_own_process(hwnd)
                || matches!(
                    cls.as_str(),
                    "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
                )
        };
        if !is_shell_or_self {
            if let Some(rect) = window_rect(hwnd) {
                return Ok(WindowInfo {
                    id: hwnd.0 as usize as u64,
                    title: window_title(hwnd),
                    class_name: window_class(hwnd),
                    rect,
                    is_child: false,
                    z_order: 0,
                });
            }
        }
        let wins = list_windows(false)?;
        wins.into_iter()
            .next()
            .ok_or_else(|| TackError::Platform("No active foreground window".to_string()))
    }
}

struct EnumCtx {
    list: Vec<WindowInfo>,
    include_children: bool,
    z_order: u32,
}

unsafe extern "system" fn enum_child_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut EnumCtx);
    if ctx.list.len() >= 400 {
        return BOOL(0);
    }
    if IsWindowVisible(hwnd).as_bool() {
        if let Some(rect) = window_rect(hwnd) {
            ctx.list.push(WindowInfo {
                id: hwnd.0 as usize as u64,
                title: window_title(hwnd),
                class_name: window_class(hwnd),
                rect,
                is_child: true,
                z_order: ctx.z_order,
            });
        }
    }
    BOOL(1)
}

unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut EnumCtx);
    if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() || is_cloaked(hwnd) {
        return BOOL(1);
    }
    if is_own_process(hwnd) {
        return BOOL(1);
    }
    let class_name = window_class(hwnd);
    if class_name == "Progman" || class_name == "WorkerW" || class_name == "Shell_TrayWnd" {
        return BOOL(1);
    }
    if let Some(rect) = window_rect(hwnd) {
        let z = ctx.z_order;
        ctx.z_order += 1;
        ctx.list.push(WindowInfo {
            id: hwnd.0 as usize as u64,
            title: window_title(hwnd),
            class_name,
            rect,
            is_child: false,
            z_order: z,
        });
        if ctx.include_children && ctx.list.len() < 400 {
            let _ = EnumChildWindows(hwnd, Some(enum_child_proc), lparam);
        }
    }
    BOOL(1)
}

pub fn list_windows(include_children: bool) -> TackResult<Vec<WindowInfo>> {
    let mut ctx = EnumCtx {
        list: Vec::new(),
        include_children,
        z_order: 0,
    };
    unsafe {
        let ptr = &mut ctx as *mut EnumCtx as isize;
        let _ = EnumWindows(Some(enum_windows_proc), LPARAM(ptr));
    }
    Ok(ctx.list)
}

pub fn window_at_point(x: i32, y: i32, include_children: bool) -> TackResult<Option<WindowInfo>> {
    let wins = list_windows(false)?;
    let hit = wins.into_iter().find(|w| w.rect.contains(x, y));
    if !include_children {
        return Ok(hit);
    }
    let Some(parent) = hit else {
        return Ok(None);
    };
    unsafe {
        let hwnd = HWND(parent.id as usize as *mut _);
        let mut cur = hwnd;
        for _ in 0..8 {
            let mut rc = RECT::default();
            if GetWindowRect(cur, &mut rc).is_err() {
                break;
            }
            let local_pt = POINT {
                x: x - rc.left,
                y: y - rc.top,
            };
            let child = ChildWindowFromPointEx(
                cur,
                local_pt,
                CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT,
            );
            if child.0.is_null() || child == cur {
                break;
            }
            cur = child;
        }
        if cur != hwnd {
            if let Some(rect) = window_rect(cur) {
                return Ok(Some(WindowInfo {
                    id: cur.0 as usize as u64,
                    title: window_title(cur),
                    class_name: window_class(cur),
                    rect,
                    is_child: true,
                    z_order: parent.z_order,
                }));
            }
        }
    }
    Ok(Some(parent))
}

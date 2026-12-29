use std::mem::size_of;
use tack_core::TackResult;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_KEYUP,
    MOUSEEVENTF_HWHEEL, MOUSEEVENTF_WHEEL, MOUSEINPUT, VK_NEXT,
};
use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;

pub fn scroll_at(x: i32, y: i32, delta_y: i32, delta_x: i32) -> TackResult<()> {
    unsafe {
        let _ = SetCursorPos(x, y);
        let mut inputs: Vec<INPUT> = Vec::new();
        if delta_y != 0 {
            inputs.push(INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 {
                    mi: MOUSEINPUT {
                        dwFlags: MOUSEEVENTF_WHEEL,
                        mouseData: delta_y as u32,
                        ..Default::default()
                    },
                },
            });
        }
        if delta_x != 0 {
            inputs.push(INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 {
                    mi: MOUSEINPUT {
                        dwFlags: MOUSEEVENTF_HWHEEL,
                        mouseData: delta_x as u32,
                        ..Default::default()
                    },
                },
            });
        }
        if !inputs.is_empty() {
            SendInput(&inputs, size_of::<INPUT>() as i32);
        }
    }
    Ok(())
}

pub fn send_page_down() -> TackResult<()> {
    unsafe {
        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_NEXT,
                        ..Default::default()
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_NEXT,
                        dwFlags: KEYEVENTF_KEYUP,
                        ..Default::default()
                    },
                },
            },
        ];
        SendInput(&inputs, size_of::<INPUT>() as i32);
    }
    Ok(())
}

use image::{ImageFormat, RgbaImage};
use std::io::Cursor;
use std::mem::size_of;
use std::ptr::copy_nonoverlapping;
use tack_core::{TackError, TackResult};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HANDLE, HGLOBAL};
use windows::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

const CF_DIB: u32 = 8;
const CF_UNICODETEXT: u32 = 13;

struct ClipboardGuard;
impl Drop for ClipboardGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseClipboard();
        }
    }
}

unsafe fn register_png_format() -> u32 {
    let wide: Vec<u16> = "PNG\0".encode_utf16().collect();
    RegisterClipboardFormatW(PCWSTR(wide.as_ptr()))
}

unsafe fn alloc_and_copy(bytes: &[u8]) -> TackResult<HGLOBAL> {
    let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes.len())
        .map_err(|e| TackError::Platform(format!("GlobalAlloc failed: {}", e)))?;
    let ptr = GlobalLock(hmem) as *mut u8;
    if ptr.is_null() {
        return Err(TackError::Platform("GlobalLock failed".to_string()));
    }
    copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
    let _ = GlobalUnlock(hmem);
    Ok(hmem)
}

pub fn write_image(img: &RgbaImage) -> TackResult<()> {
    // Prepare both PNG (preserves alpha) and CF_DIB (universal Windows compatibility)
    let mut png_bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)?;

    let w = img.width();
    let h = img.height();
    let header = BITMAPINFOHEADER {
        biSize: size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: w as i32,
        biHeight: h as i32, // bottom-up DIB for maximum app compatibility
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        biSizeImage: w * h * 4,
        ..Default::default()
    };
    let mut dib = Vec::with_capacity(size_of::<BITMAPINFOHEADER>() + (w * h * 4) as usize);
    let hdr_bytes = unsafe {
        std::slice::from_raw_parts(
            &header as *const _ as *const u8,
            size_of::<BITMAPINFOHEADER>(),
        )
    };
    dib.extend_from_slice(hdr_bytes);
    for y in (0..h).rev() {
        for x in 0..w {
            let p = img.get_pixel(x, y).0;
            dib.push(p[2]); // B
            dib.push(p[1]); // G
            dib.push(p[0]); // R
            dib.push(p[3]); // A
        }
    }

    unsafe {
        OpenClipboard(None)
            .map_err(|e| TackError::Platform(format!("OpenClipboard failed: {}", e)))?;
        let _guard = ClipboardGuard;
        let _ = EmptyClipboard();

        let dib_mem = alloc_and_copy(&dib)?;
        let _ = SetClipboardData(CF_DIB, HANDLE(dib_mem.0));

        let png_fmt = register_png_format();
        if png_fmt != 0 {
            if let Ok(png_mem) = alloc_and_copy(&png_bytes) {
                let _ = SetClipboardData(png_fmt, HANDLE(png_mem.0));
            }
        }
    }
    Ok(())
}

pub fn read_image() -> TackResult<Option<RgbaImage>> {
    unsafe {
        OpenClipboard(None)
            .map_err(|e| TackError::Platform(format!("OpenClipboard failed: {}", e)))?;
        let _guard = ClipboardGuard;

        // Prefer PNG format (preserves alpha)
        let png_fmt = register_png_format();
        if png_fmt != 0 && IsClipboardFormatAvailable(png_fmt).is_ok() {
            if let Ok(handle) = GetClipboardData(png_fmt) {
                let hmem = HGLOBAL(handle.0);
                let ptr = GlobalLock(hmem) as *const u8;
                if !ptr.is_null() {
                    let size = windows::Win32::System::Memory::GlobalSize(hmem);
                    let slice = std::slice::from_raw_parts(ptr, size);
                    let loaded = image::load_from_memory_with_format(slice, ImageFormat::Png);
                    let _ = GlobalUnlock(hmem);
                    if let Ok(img) = loaded {
                        return Ok(Some(img.to_rgba8()));
                    }
                }
            }
        }

        // Fallback to CF_DIB
        if IsClipboardFormatAvailable(CF_DIB).is_ok() {
            if let Ok(handle) = GetClipboardData(CF_DIB) {
                let hmem = HGLOBAL(handle.0);
                let ptr = GlobalLock(hmem) as *const u8;
                if !ptr.is_null() {
                    let size = windows::Win32::System::Memory::GlobalSize(hmem);
                    let parsed = parse_dib(std::slice::from_raw_parts(ptr, size));
                    let _ = GlobalUnlock(hmem);
                    if let Some(img) = parsed {
                        return Ok(Some(img));
                    }
                }
            }
        }
    }
    Ok(None)
}

fn parse_dib(bytes: &[u8]) -> Option<RgbaImage> {
    if bytes.len() < size_of::<BITMAPINFOHEADER>() {
        return None;
    }
    let header = unsafe { *(bytes.as_ptr() as *const BITMAPINFOHEADER) };
    let w = header.biWidth.max(0) as u32;
    let h = header.biHeight.unsigned_abs();
    let top_down = header.biHeight < 0;
    if w == 0 || h == 0 || header.biBitCount != 32 && header.biBitCount != 24 {
        return None;
    }
    let header_size = header.biSize as usize;
    let pixels = bytes.get(header_size..)?;
    let mut img = RgbaImage::new(w, h);
    let bpp = (header.biBitCount / 8) as usize;
    let row_stride = ((w as usize * bpp) + 3) & !3;
    for y in 0..h {
        let src_y = if top_down { y } else { h - 1 - y };
        let row_off = src_y as usize * row_stride;
        for x in 0..w {
            let off = row_off + x as usize * bpp;
            if off + bpp > pixels.len() {
                break;
            }
            let b = pixels[off];
            let g = pixels[off + 1];
            let r = pixels[off + 2];
            let a = if bpp == 4 && pixels[off + 3] > 0 {
                pixels[off + 3]
            } else {
                255
            };
            img.put_pixel(x, y, image::Rgba([r, g, b, a]));
        }
    }
    Some(img)
}

pub fn write_text(text: &str) -> TackResult<()> {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * 2;
    unsafe {
        OpenClipboard(None)
            .map_err(|e| TackError::Platform(format!("OpenClipboard failed: {}", e)))?;
        let _guard = ClipboardGuard;
        let _ = EmptyClipboard();
        let bytes = std::slice::from_raw_parts(wide.as_ptr() as *const u8, byte_len);
        let hmem = alloc_and_copy(bytes)?;
        let _ = SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0));
    }
    Ok(())
}

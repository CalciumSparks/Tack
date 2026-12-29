use image::{ImageFormat, RgbaImage};
use std::io::Cursor;
use tack_core::{OcrLine, OcrResult, Rect, TackError, TackResult};
use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::BitmapDecoder;
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

pub fn available_languages() -> TackResult<Vec<String>> {
    let handle = std::thread::spawn(|| -> TackResult<Vec<String>> {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
        struct RoGuard;
        impl Drop for RoGuard {
            fn drop(&mut self) {
                unsafe {
                    RoUninitialize();
                }
            }
        }
        let _ro = RoGuard;

        let langs = OcrEngine::AvailableRecognizerLanguages()
            .map_err(|e| TackError::Ocr(format!("Failed to list WinRT OCR languages: {}", e)))?;
        let count = langs.Size().unwrap_or(0);
        let mut out = Vec::with_capacity(count as usize);
        for i in 0..count {
            if let Ok(lang) = langs.GetAt(i) {
                if let Ok(tag) = lang.LanguageTag() {
                    out.push(tag.to_string());
                }
            }
        }
        drop(langs);
        Ok(out)
    });
    match handle.join() {
        Ok(Ok(list)) if !list.is_empty() => Ok(list),
        _ => Ok(vec!["en-US".to_string()]),
    }
}

pub fn recognize(img: &RgbaImage, language: Option<&str>) -> TackResult<OcrResult> {
    let mut png_bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)?;
    let lang_opt = language.map(|s| s.to_string());

    let handle = std::thread::spawn(move || -> TackResult<OcrResult> {
        winrt_ocr_mta(&png_bytes, lang_opt.as_deref())
    });

    match handle.join() {
        Ok(Ok(res)) => Ok(res),
        Ok(Err(winrt_err)) => {
            // Clean fallback to Tesseract CLI if installed
            crate::run_tesseract_ocr(img, language).map_err(|_| winrt_err)
        }
        Err(_) => Err(TackError::Ocr("OCR worker thread panicked".to_string())),
    }
}

fn winrt_ocr_mta(png_bytes: &[u8], language: Option<&str>) -> TackResult<OcrResult> {
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
    struct RoGuard;
    impl Drop for RoGuard {
        fn drop(&mut self) {
            unsafe {
                RoUninitialize();
            }
        }
    }
    let _ro = RoGuard;

    let stream = InMemoryRandomAccessStream::new()
        .map_err(|e| TackError::Ocr(format!("InMemoryRandomAccessStream: {}", e)))?;
    let writer = DataWriter::CreateDataWriter(&stream)
        .map_err(|e| TackError::Ocr(format!("CreateDataWriter: {}", e)))?;
    writer
        .WriteBytes(png_bytes)
        .map_err(|e| TackError::Ocr(format!("WriteBytes: {}", e)))?;
    writer
        .StoreAsync()
        .map_err(|e| TackError::Ocr(format!("StoreAsync: {}", e)))?
        .get()
        .map_err(|e| TackError::Ocr(format!("StoreAsync.get: {}", e)))?;
    writer
        .FlushAsync()
        .map_err(|e| TackError::Ocr(format!("FlushAsync: {}", e)))?
        .get()
        .map_err(|e| TackError::Ocr(format!("FlushAsync.get: {}", e)))?;
    let _ = writer.DetachStream();
    stream
        .Seek(0)
        .map_err(|e| TackError::Ocr(format!("Seek: {}", e)))?;

    let decoder = BitmapDecoder::CreateAsync(&stream)
        .map_err(|e| TackError::Ocr(format!("BitmapDecoder::CreateAsync: {}", e)))?
        .get()
        .map_err(|e| TackError::Ocr(format!("BitmapDecoder.get: {}", e)))?;
    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .map_err(|e| TackError::Ocr(format!("GetSoftwareBitmapAsync: {}", e)))?
        .get()
        .map_err(|e| TackError::Ocr(format!("GetSoftwareBitmap.get: {}", e)))?;

    let (engine, chosen_lang) = if let Some(tag) = language.filter(|s| !s.trim().is_empty()) {
        let htag = HSTRING::from(tag.trim());
        let lang = Language::CreateLanguage(&htag)
            .map_err(|e| TackError::Ocr(format!("Invalid language '{}': {}", tag, e)))?;
        let eng = OcrEngine::TryCreateFromLanguage(&lang)
            .map_err(|e| TackError::Ocr(format!("OCR language '{}' unavailable: {}", tag, e)))?;
        (eng, tag.trim().to_string())
    } else {
        let eng = OcrEngine::TryCreateFromUserProfileLanguages()
            .map_err(|e| TackError::Ocr(format!("No Windows OCR language pack installed: {}", e)))?;
        let tag = eng
            .RecognizerLanguage()
            .and_then(|l| l.LanguageTag())
            .map(|t| t.to_string())
            .unwrap_or_else(|_| "auto".to_string());
        (eng, tag)
    };

    let result = engine
        .RecognizeAsync(&bitmap)
        .map_err(|e| TackError::Ocr(format!("RecognizeAsync: {}", e)))?
        .get()
        .map_err(|e| TackError::Ocr(format!("RecognizeAsync.get: {}", e)))?;

    let full_text = result
        .Text()
        .map(|s| s.to_string())
        .unwrap_or_default();

    let mut lines = Vec::new();
    if let Ok(line_vec) = result.Lines() {
        let count = line_vec.Size().unwrap_or(0);
        for i in 0..count {
            if let Ok(line) = line_vec.GetAt(i) {
                let text = line.Text().map(|s| s.to_string()).unwrap_or_default();
                let mut min_x = f32::INFINITY;
                let mut min_y = f32::INFINITY;
                let mut max_x = f32::NEG_INFINITY;
                let mut max_y = f32::NEG_INFINITY;
                if let Ok(words) = line.Words() {
                    let wc = words.Size().unwrap_or(0);
                    for j in 0..wc {
                        if let Ok(word) = words.GetAt(j) {
                            if let Ok(r) = word.BoundingRect() {
                                min_x = min_x.min(r.X);
                                min_y = min_y.min(r.Y);
                                max_x = max_x.max(r.X + r.Width);
                                max_y = max_y.max(r.Y + r.Height);
                            }
                        }
                    }
                }
                let rect = if min_x.is_finite() {
                    Rect::new(
                        min_x.floor().max(0.0) as i32,
                        min_y.floor().max(0.0) as i32,
                        (max_x - min_x).ceil().max(1.0) as u32,
                        (max_y - min_y).ceil().max(1.0) as u32,
                    )
                } else {
                    Rect::default()
                };
                lines.push(OcrLine { text, rect });
            }
        }
    }

    Ok(OcrResult {
        full_text,
        language: chosen_lang,
        lines,
    })
}

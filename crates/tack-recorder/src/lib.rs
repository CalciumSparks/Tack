pub mod config;
pub mod ffmpeg;
pub mod gif_encoder;
pub mod session;

pub use config::*;
pub use ffmpeg::{build_edit_ffmpeg_args, discover_ffmpeg, export_edited_video, extract_frame_to_rgba, probe_video};
pub use gif_encoder::{encode_frames_to_gif, GifStreamEncoder};
pub use session::RecorderManager;

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};
    use std::sync::Arc;
    use std::time::Duration;
    use tack_core::Rect;
    use tack_platform::SyntheticTestBackend;

    #[test]
    fn pure_rust_gif_encoder_round_trips() {
        let mut frames = Vec::new();
        for i in 0..4u8 {
            let img = RgbaImage::from_pixel(64, 48, Rgba([i * 60, 120, 255 - i * 50, 255]));
            frames.push(img);
        }
        let bytes = encode_frames_to_gif(&frames, 10, None).unwrap();
        assert!(bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a"));
        assert!(bytes.len() > 100);
        let decoded = image::load_from_memory_with_format(&bytes, image::ImageFormat::Gif).unwrap();
        assert_eq!(decoded.width(), 64);
        assert_eq!(decoded.height(), 48);
    }

    #[test]
    fn ffmpeg_edit_args_include_filters() {
        let req = VideoEditRequest {
            input_path: "in.mp4".into(),
            output_path: "out.gif".into(),
            output_format: VideoFormat::Gif,
            trim_start_sec: Some(2.0),
            trim_end_sec: Some(7.0),
            cut_segments: vec![],
            crop: Some(Rect::new(10, 20, 400, 300)),
            resize_width: Some(321),
            speed: 1.5,
            watermark_text: Some("Tack".into()),
            gif_fps: Some(15),
            ffmpeg_path: None,
        };
        let args = build_edit_ffmpeg_args(&req);
        let joined = args.join(" ");
        assert!(joined.contains("-ss 2.000"));
        assert!(joined.contains("-t 5.000"));
        assert!(joined.contains("crop=400:300:10:20"));
        assert!(joined.contains("scale=320:-2"));
        assert!(joined.contains("palettegen"));
        assert!(joined.contains("fps=15"));
    }

    #[test]
    fn recorder_manager_records_synthetic_gif() {
        let backend = Arc::new(SyntheticTestBackend::new(160, 120));
        let mgr = RecorderManager::new();
        let out_path = std::env::temp_dir()
            .join(format!("tack_test_{}.gif", uuid::Uuid::new_v4()))
            .to_string_lossy()
            .into_owned();
        mgr.start(
            backend,
            RecordingConfig {
                rect: Rect::new(0, 0, 120, 90),
                output_path: out_path.clone(),
                format: VideoFormat::Gif,
                fps: 12,
                audio_source: AudioSource::None,
                audio_device_name: None,
                cursor_effects: CursorEffectConfig::default(),
                max_duration_secs: Some(5),
                ffmpeg_path: None,
                gif_max_width: None,
            },
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(320));
        let stats = mgr.stop();
        assert_eq!(stats.state, RecordingState::Completed);
        assert!(stats.frames_captured >= 2);
        let meta = std::fs::metadata(&out_path).unwrap();
        assert!(meta.len() > 100);
        let _ = std::fs::remove_file(&out_path);
    }
}

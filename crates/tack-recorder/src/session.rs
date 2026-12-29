use crate::config::{
    CursorEffectConfig, RecordingConfig, RecordingState, RecordingStats, VideoFormat,
};
use crate::ffmpeg::{discover_ffmpeg, FfmpegVideoPipe};
use crate::gif_encoder::GifStreamEncoder;
use image::{Rgba, RgbaImage};
use std::fs::File;
use std::io::BufWriter;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tack_core::{TackError, TackResult};
use tack_platform::PlatformBackend;

pub struct RecorderManager {
    stats: Arc<Mutex<RecordingStats>>,
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Default for RecorderManager {
    fn default() -> Self {
        Self::new()
    }
}

impl RecorderManager {
    pub fn new() -> Self {
        Self {
            stats: Arc::new(Mutex::new(RecordingStats::default())),
            stop_flag: Arc::new(AtomicBool::new(false)),
            pause_flag: Arc::new(AtomicBool::new(false)),
            worker: Mutex::new(None),
        }
    }

    pub fn stats(&self) -> RecordingStats {
        self.stats.lock().unwrap().clone()
    }

    pub fn is_active(&self) -> bool {
        let st = self.stats.lock().unwrap().state;
        matches!(
            st,
            RecordingState::Countdown | RecordingState::Recording | RecordingState::Paused
        )
    }

    pub fn pause(&self) {
        self.pause_flag.store(true, Ordering::SeqCst);
        let mut s = self.stats.lock().unwrap();
        if s.state == RecordingState::Recording {
            s.state = RecordingState::Paused;
        }
    }

    pub fn resume(&self) {
        self.pause_flag.store(false, Ordering::SeqCst);
        let mut s = self.stats.lock().unwrap();
        if s.state == RecordingState::Paused {
            s.state = RecordingState::Recording;
        }
    }

    pub fn stop(&self) -> RecordingStats {
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Some(handle) = self.worker.lock().unwrap().take() {
            let _ = handle.join();
        }
        self.stats()
    }

    pub fn start(
        &self,
        backend: Arc<dyn PlatformBackend>,
        config: RecordingConfig,
    ) -> TackResult<()> {
        if self.is_active() {
            return Err(TackError::Recorder("A recording is already active".into()));
        }
        if config.rect.is_empty() {
            return Err(TackError::InvalidRect("Recording region is empty".into()));
        }

        // Validate encoder availability upfront before entering background thread
        let ffmpeg_bin = if config.format != VideoFormat::Gif {
            let ff = discover_ffmpeg(config.ffmpeg_path.as_deref());
            if !ff.available {
                return Err(TackError::Recorder(
                    "FFmpeg is required for MP4/WebM/MKV recording. Switch format to GIF for built-in recording or install FFmpeg."
                        .into(),
                ));
            }
            ff.ffmpeg_path
        } else {
            None
        };

        self.stop_flag.store(false, Ordering::SeqCst);
        self.pause_flag.store(false, Ordering::SeqCst);

        {
            let mut s = self.stats.lock().unwrap();
            *s = RecordingStats {
                state: RecordingState::Recording,
                elapsed_ms: 0,
                frames_captured: 0,
                output_path: Some(config.output_path.clone()),
                width: config.rect.width,
                height: config.rect.height,
                fps: config.fps.clamp(1, 60),
                format: config.format,
                error: None,
            };
        }

        let stats = self.stats.clone();
        let stop_flag = self.stop_flag.clone();
        let pause_flag = self.pause_flag.clone();

        let handle = std::thread::spawn(move || {
            let res = run_recording_loop(backend, config, ffmpeg_bin, stats.clone(), stop_flag, pause_flag);
            let mut s = stats.lock().unwrap();
            match res {
                Ok(()) => {
                    s.state = RecordingState::Completed;
                }
                Err(e) => {
                    s.state = RecordingState::Error;
                    s.error = Some(e.to_string());
                }
            }
        });

        *self.worker.lock().unwrap() = Some(handle);
        Ok(())
    }
}

fn draw_ring_overlay(img: &mut RgbaImage, cx: i32, cy: i32, radius: i32, color: [u8; 4], fill: bool) {
    let w = img.width() as i32;
    let h = img.height() as i32;
    let r = radius.max(3);
    let inner = (r - 2).max(0);
    let r2 = r * r;
    let inner2 = inner * inner;
    let alpha = color[3] as f32 / 255.0;

    let y0 = (cy - r).max(0);
    let y1 = (cy + r).min(h - 1);
    let x0 = (cx - r).max(0);
    let x1 = (cx + r).min(w - 1);

    for y in y0..=y1 {
        let dy = y - cy;
        for x in x0..=x1 {
            let dx = x - cx;
            let d2 = dx * dx + dy * dy;
            if d2 <= r2 && (fill || d2 >= inner2) {
                let p = img.get_pixel(x as u32, y as u32).0;
                let a = if fill { alpha * 0.35 } else { alpha };
                img.put_pixel(
                    x as u32,
                    y as u32,
                    Rgba([
                        (color[0] as f32 * a + p[0] as f32 * (1.0 - a)).round() as u8,
                        (color[1] as f32 * a + p[1] as f32 * (1.0 - a)).round() as u8,
                        (color[2] as f32 * a + p[2] as f32 * (1.0 - a)).round() as u8,
                        255,
                    ]),
                );
            }
        }
    }
}

fn composite_cursor_effects(
    frame: &mut RgbaImage,
    backend: &dyn PlatformBackend,
    rect_x: i32,
    rect_y: i32,
    effects: &CursorEffectConfig,
) {
    if !effects.highlight_ring {
        return;
    }
    if let Ok(pt) = backend.cursor_position() {
        let lx = pt.x - rect_x;
        let ly = pt.y - rect_y;
        if lx >= 0 && ly >= 0 && lx < frame.width() as i32 && ly < frame.height() as i32 {
            draw_ring_overlay(
                frame,
                lx,
                ly,
                effects.highlight_radius as i32,
                effects.highlight_color,
                true,
            );
            draw_ring_overlay(
                frame,
                lx,
                ly,
                effects.highlight_radius as i32,
                effects.highlight_color,
                false,
            );
        }
    }
}

enum ActiveEncoder {
    Gif(GifStreamEncoder<BufWriter<File>>),
    Ffmpeg(FfmpegVideoPipe),
}

impl ActiveEncoder {
    fn push(&mut self, img: &RgbaImage) -> TackResult<()> {
        match self {
            ActiveEncoder::Gif(enc) => enc.push_frame(img),
            ActiveEncoder::Ffmpeg(pipe) => pipe.push_frame(img),
        }
    }

    fn finish(self) -> TackResult<()> {
        match self {
            ActiveEncoder::Gif(enc) => enc.finish(),
            ActiveEncoder::Ffmpeg(pipe) => pipe.finish(),
        }
    }
}

fn run_recording_loop(
    backend: Arc<dyn PlatformBackend>,
    config: RecordingConfig,
    ffmpeg_bin: Option<String>,
    stats: Arc<Mutex<RecordingStats>>,
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
) -> TackResult<()> {
    let fps = config.fps.clamp(1, 60);
    let frame_interval = Duration::from_secs_f64(1.0 / fps as f64);

    let mut encoder = if config.format == VideoFormat::Gif {
        if let Some(parent) = std::path::Path::new(&config.output_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        let file = File::create(&config.output_path)?;
        let enc = GifStreamEncoder::new(
            BufWriter::new(file),
            config.rect.width,
            config.rect.height,
            fps,
            config.gif_max_width,
        )?;
        ActiveEncoder::Gif(enc)
    } else {
        let bin = ffmpeg_bin.ok_or_else(|| TackError::Recorder("Missing FFmpeg binary".into()))?;
        let pipe = FfmpegVideoPipe::spawn(
            &bin,
            &config.output_path,
            config.rect.width,
            config.rect.height,
            fps,
            config.format,
            config.audio_source,
            config.audio_device_name.as_deref(),
        )?;
        ActiveEncoder::Ffmpeg(pipe)
    };

    let start = Instant::now();
    let mut next_deadline = start;
    let mut frames_captured = 0u64;

    while !stop_flag.load(Ordering::SeqCst) {
        if let Some(max_s) = config.max_duration_secs {
            if start.elapsed().as_secs() >= max_s {
                break;
            }
        }

        if pause_flag.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(50));
            next_deadline = Instant::now();
            continue;
        }

        let mut frame = backend.capture_rect(config.rect, config.cursor_effects.include_cursor)?;
        composite_cursor_effects(
            &mut frame,
            backend.as_ref(),
            config.rect.x,
            config.rect.y,
            &config.cursor_effects,
        );
        encoder.push(&frame)?;
        frames_captured += 1;

        {
            let mut s = stats.lock().unwrap();
            s.frames_captured = frames_captured;
            s.elapsed_ms = start.elapsed().as_millis() as u64;
        }

        next_deadline += frame_interval;
        let now = Instant::now();
        if next_deadline > now {
            std::thread::sleep(next_deadline - now);
        } else {
            next_deadline = now;
        }
    }

    {
        let mut s = stats.lock().unwrap();
        s.state = RecordingState::Finalizing;
    }
    encoder.finish()?;
    Ok(())
}

use crate::config::{AudioSource, FfmpegStatus, VideoEditRequest, VideoFormat, VideoProbeInfo};
use image::RgbaImage;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;
use tack_core::{TackError, TackResult};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn command_no_window(exe: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(exe);
    cmd.stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn find_in_path(bin_name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let cand = dir.join(bin_name);
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}

fn probe_version(exe: &Path) -> Option<String> {
    let out = command_no_window(exe).arg("-version").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let first = String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .map(|s| s.trim().to_string())?;
    if first.is_empty() {
        None
    } else {
        Some(first)
    }
}

fn sibling_tool(exe_path: &Path, name: &str) -> Option<String> {
    let dir = exe_path.parent()?;
    let ext = if cfg!(target_os = "windows") { ".exe" } else { "" };
    let cand = dir.join(format!("{}{}", name, ext));
    if cand.exists() {
        Some(cand.to_string_lossy().into_owned())
    } else {
        None
    }
}

fn ffmpeg_cache() -> &'static Mutex<HashMap<Option<String>, FfmpegStatus>> {
    static CACHE: OnceLock<Mutex<HashMap<Option<String>, FfmpegStatus>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn discover_ffmpeg(custom_path: Option<&str>) -> FfmpegStatus {
    let cache_key = custom_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Ok(guard) = ffmpeg_cache().lock() {
        if let Some(cached) = guard.get(&cache_key) {
            if cached.available {
                return cached.clone();
            }
        }
    }

    let status = discover_ffmpeg_uncached(cache_key.as_deref());
    if status.available {
        if let Ok(mut guard) = ffmpeg_cache().lock() {
            guard.insert(cache_key, status.clone());
        }
    }
    status
}

fn discover_ffmpeg_uncached(custom_path: Option<&str>) -> FfmpegStatus {
    let bin_name = if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    let probe_name = if cfg!(target_os = "windows") {
        "ffprobe.exe"
    } else {
        "ffprobe"
    };

    // 1. Custom path
    if let Some(custom) = custom_path.filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(custom.trim());
        if let Some(ver) = probe_version(&p) {
            let ffprobe = sibling_tool(&p, "ffprobe");
            return FfmpegStatus {
                available: true,
                ffmpeg_path: Some(p.to_string_lossy().into_owned()),
                ffprobe_path: ffprobe,
                version: Some(ver),
                source: Some("custom".into()),
            };
        }
    }

    // 2. Sidecar next to executable
    if let Ok(cur_exe) = std::env::current_exe() {
        if let Some(dir) = cur_exe.parent() {
            for rel in [
                dir.join(bin_name),
                dir.join("binaries").join(bin_name),
            ] {
                if rel.exists() {
                    if let Some(ver) = probe_version(&rel) {
                        let ffprobe = sibling_tool(&rel, "ffprobe");
                        return FfmpegStatus {
                            available: true,
                            ffmpeg_path: Some(rel.to_string_lossy().into_owned()),
                            ffprobe_path: ffprobe,
                            version: Some(ver),
                            source: Some("sidecar".into()),
                        };
                    }
                }
            }
        }
    }

    // 3. System PATH (resolve exact binary directly to avoid cmd/bat wrapper resolution)
    if let Some(exe_path) = find_in_path(bin_name) {
        if let Some(ver) = probe_version(&exe_path) {
            let ffprobe = sibling_tool(&exe_path, "ffprobe")
                .or_else(|| find_in_path(probe_name).map(|p| p.to_string_lossy().into_owned()));
            return FfmpegStatus {
                available: true,
                ffmpeg_path: Some(exe_path.to_string_lossy().into_owned()),
                ffprobe_path: ffprobe,
                version: Some(ver),
                source: Some("path".into()),
            };
        }
    }

    if let Some(ver) = probe_version(Path::new("ffmpeg")) {
        let ffprobe = if probe_version(Path::new(probe_name)).is_some() {
            Some(probe_name.to_string())
        } else {
            None
        };
        return FfmpegStatus {
            available: true,
            ffmpeg_path: Some("ffmpeg".to_string()),
            ffprobe_path: ffprobe,
            version: Some(ver),
            source: Some("path".into()),
        };
    }

    FfmpegStatus {
        available: false,
        ffmpeg_path: None,
        ffprobe_path: None,
        version: None,
        source: None,
    }
}

pub struct FfmpegVideoPipe {
    child: Child,
    stdin: Option<ChildStdin>,
    stderr_lines: Arc<Mutex<Vec<String>>>,
    stderr_thread: Option<JoinHandle<()>>,
    width: u32,
    height: u32,
}

impl FfmpegVideoPipe {
    pub fn spawn(
        ffmpeg_bin: &str,
        output_path: &str,
        width: u32,
        height: u32,
        fps: u32,
        format: VideoFormat,
        audio_source: AudioSource,
        audio_device: Option<&str>,
    ) -> TackResult<Self> {
        // Ensure even dimensions for H.264 yuv420p
        let enc_w = (width / 2).max(1) * 2;
        let enc_h = (height / 2).max(1) * 2;

        if let Some(parent) = Path::new(output_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }

        let mut cmd = command_no_window(ffmpeg_bin);
        cmd.args([
            "-y",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgba",
            "-s",
            &format!("{}x{}", enc_w, enc_h),
            "-r",
            &fps.clamp(1, 60).to_string(),
            "-i",
            "pipe:0",
        ]);

        // Optional audio capture input
        if matches!(audio_source, AudioSource::Mic | AudioSource::Both) {
            if let Some(dev) = audio_device.filter(|s| !s.trim().is_empty()) {
                #[cfg(target_os = "windows")]
                {
                    cmd.args(["-f", "dshow", "-i", &format!("audio={}", dev)]);
                }
                #[cfg(target_os = "linux")]
                {
                    cmd.args(["-f", "pulse", "-i", dev]);
                }
                #[cfg(target_os = "macos")]
                {
                    cmd.args(["-f", "avfoundation", "-i", &format!(":{}", dev)]);
                }
            }
        }

        match format {
            VideoFormat::Mp4 | VideoFormat::Mkv => {
                cmd.args([
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                ]);
                if matches!(audio_source, AudioSource::Mic | AudioSource::Both)
                    && audio_device.is_some()
                {
                    cmd.args(["-c:a", "aac", "-b:a", "128k"]);
                }
            }
            VideoFormat::Webm => {
                cmd.args([
                    "-c:v",
                    "libvpx-vp9",
                    "-crf",
                    "30",
                    "-b:v",
                    "0",
                    "-deadline",
                    "realtime",
                    "-cpu-used",
                    "6",
                ]);
            }
            VideoFormat::Gif => {
                cmd.args([
                    "-vf",
                    "split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
                ]);
            }
        }

        cmd.arg(output_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| TackError::Recorder(format!("Failed to launch ffmpeg: {}", e)))?;
        let stdin = child.stdin.take();
        let stderr_lines = Arc::new(Mutex::new(Vec::<String>::new()));
        let stderr_thread = child.stderr.take().map(|stderr| {
            let lines_ref = stderr_lines.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    let mut buf = lines_ref.lock().unwrap();
                    buf.push(line);
                    if buf.len() > 20 {
                        let excess = buf.len() - 20;
                        buf.drain(0..excess);
                    }
                }
            })
        });
        Ok(Self {
            child,
            stdin,
            stderr_lines,
            stderr_thread,
            width: enc_w,
            height: enc_h,
        })
    }

    pub fn push_frame(&mut self, img: &RgbaImage) -> TackResult<()> {
        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| TackError::Recorder("FFmpeg stdin already closed".into()))?;
        if img.width() == self.width && img.height() == self.height {
            stdin
                .write_all(img.as_raw())
                .map_err(|e| TackError::Recorder(format!("FFmpeg write error: {}", e)))?;
        } else {
            let resized = image::imageops::crop_imm(
                img,
                0,
                0,
                self.width.min(img.width()),
                self.height.min(img.height()),
            )
            .to_image();
            let mut buf = vec![0u8; (self.width * self.height * 4) as usize];
            for y in 0..resized.height() {
                let dst_off = (y * self.width * 4) as usize;
                let src_off = (y * resized.width() * 4) as usize;
                let row_bytes = (resized.width() * 4) as usize;
                buf[dst_off..dst_off + row_bytes]
                    .copy_from_slice(&resized.as_raw()[src_off..src_off + row_bytes]);
            }
            stdin
                .write_all(&buf)
                .map_err(|e| TackError::Recorder(format!("FFmpeg write error: {}", e)))?;
        }
        Ok(())
    }

    pub fn finish(mut self) -> TackResult<()> {
        drop(self.stdin.take());
        let status = self
            .child
            .wait()
            .map_err(|e| TackError::Recorder(format!("FFmpeg wait failed: {}", e)))?;
        if let Some(th) = self.stderr_thread.take() {
            let _ = th.join();
        }
        if !status.success() {
            let last = self
                .stderr_lines
                .lock()
                .unwrap()
                .last()
                .cloned()
                .unwrap_or_else(|| "unknown error".to_string());
            return Err(TackError::Recorder(format!(
                "FFmpeg exited with error: {}",
                last
            )));
        }
        Ok(())
    }
}

pub fn probe_video(path: &str, custom_ffmpeg: Option<&str>) -> TackResult<VideoProbeInfo> {
    let status = discover_ffmpeg(custom_ffmpeg);
    let ffprobe = status
        .ffprobe_path
        .ok_or_else(|| TackError::Recorder("ffprobe not found (install FFmpeg)".into()))?;

    let out = command_no_window(ffprobe)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            path,
        ])
        .output()
        .map_err(|e| TackError::Recorder(format!("ffprobe failed: {}", e)))?;
    if !out.status.success() {
        return Err(TackError::Recorder("ffprobe returned non-zero status".into()));
    }

    let val: serde_json::Value = serde_json::from_slice(&out.stdout)?;
    let streams = val["streams"].as_array().cloned().unwrap_or_default();
    let vstream = streams.iter().find(|s| s["codec_type"] == "video");
    let has_audio = streams.iter().any(|s| s["codec_type"] == "audio");

    let width = vstream
        .and_then(|s| s["width"].as_u64())
        .unwrap_or(0) as u32;
    let height = vstream
        .and_then(|s| s["height"].as_u64())
        .unwrap_or(0) as u32;
    let codec = vstream
        .and_then(|s| s["codec_name"].as_str())
        .unwrap_or("unknown")
        .to_string();
    let fps = vstream
        .and_then(|s| s["r_frame_rate"].as_str())
        .and_then(|r| {
            let (n, d) = r.split_once('/')?;
            let nf: f64 = n.parse().ok()?;
            let df: f64 = d.parse().ok()?;
            if df > 0.0 { Some(nf / df) } else { None }
        })
        .unwrap_or(30.0);
    let duration_sec = val["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    let file_size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);

    Ok(VideoProbeInfo {
        path: path.to_string(),
        duration_sec,
        width,
        height,
        fps,
        codec,
        file_size_bytes,
        has_audio,
    })
}

/// Builds FFmpeg CLI arguments for editing/trimming/cutting/speed/watermark/GIF export.
pub fn build_edit_ffmpeg_args(req: &VideoEditRequest) -> Vec<String> {
    build_edit_ffmpeg_args_with_audio(req, true)
}

/// Builds FFmpeg CLI arguments, emitting audio speed filters only when `has_audio` is true.
pub fn build_edit_ffmpeg_args_with_audio(req: &VideoEditRequest, has_audio: bool) -> Vec<String> {
    let mut args = vec!["-y".to_string()];
    if let Some(start) = req.trim_start_sec.filter(|&s| s > 0.01) {
        args.push("-ss".into());
        args.push(format!("{:.3}", start));
    }
    args.push("-i".into());
    args.push(req.input_path.clone());
    if let Some(end) = req.trim_end_sec.filter(|&e| e > 0.01) {
        let base = req.trim_start_sec.unwrap_or(0.0).max(0.0);
        if end > base + 0.05 {
            args.push("-t".into());
            args.push(format!("{:.3}", end - base));
        }
    }

    let mut vfilters: Vec<String> = Vec::new();
    if let Some(crop) = req.crop {
        if !crop.is_empty() {
            vfilters.push(format!(
                "crop={}:{}:{}:{}",
                crop.width, crop.height, crop.x, crop.y
            ));
        }
    }
    if let Some(rw) = req.resize_width.filter(|&w| w >= 16) {
        let even_w = (rw / 2) * 2;
        vfilters.push(format!("scale={}:-2", even_w));
    }
    let speed = req.speed.clamp(0.25, 4.0);
    if (speed - 1.0).abs() > 0.02 {
        vfilters.push(format!("setpts={:.4}*PTS", 1.0 / speed));
    }
    if let Some(wm) = req.watermark_text.as_deref().filter(|s| !s.trim().is_empty()) {
        let escaped = wm.replace('\\', "\\\\").replace(':', "\\:").replace('\'', "\\'");
        vfilters.push(format!(
            "drawtext=text='{}':fontcolor=white@0.85:fontsize=24:x=w-tw-16:y=h-th-16:box=1:boxcolor=black@0.4:boxborderw=6",
            escaped
        ));
    }

    match req.output_format {
        VideoFormat::Gif => {
            let fps = req.gif_fps.unwrap_or(12).clamp(2, 30);
            vfilters.push(format!("fps={}", fps));
            let base = vfilters.join(",");
            let fg = format!(
                "{},split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
                base
            );
            args.push("-vf".into());
            args.push(fg);
            args.push("-loop".into());
            args.push("0".into());
        }
        VideoFormat::Mp4 | VideoFormat::Mkv => {
            if !vfilters.is_empty() {
                args.push("-vf".into());
                args.push(vfilters.join(","));
            }
            if has_audio && (speed - 1.0).abs() > 0.02 {
                let mut atempo_parts = Vec::new();
                let mut rem = speed;
                while rem > 2.0 {
                    atempo_parts.push("atempo=2.0".to_string());
                    rem /= 2.0;
                }
                while rem < 0.5 {
                    atempo_parts.push("atempo=0.5".to_string());
                    rem *= 2.0;
                }
                atempo_parts.push(format!("atempo={:.3}", rem));
                args.push("-af".into());
                args.push(atempo_parts.join(","));
            }
            args.args_push(&["-c:v", "libx264", "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]);
        }
        VideoFormat::Webm => {
            if !vfilters.is_empty() {
                args.push("-vf".into());
                args.push(vfilters.join(","));
            }
            args.args_push(&["-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0"]);
        }
    }

    args.push(req.output_path.clone());
    args
}

trait VecPushSlice {
    fn args_push(&mut self, items: &[&str]);
}
impl VecPushSlice for Vec<String> {
    fn args_push(&mut self, items: &[&str]) {
        for s in items {
            self.push((*s).to_string());
        }
    }
}

pub fn export_edited_video(req: &VideoEditRequest) -> TackResult<String> {
    let status = discover_ffmpeg(req.ffmpeg_path.as_deref());
    let ffmpeg = status
        .ffmpeg_path
        .ok_or_else(|| TackError::Recorder("FFmpeg not found. Install FFmpeg or set its path in Settings.".into()))?;
    let has_audio = probe_video(&req.input_path, req.ffmpeg_path.as_deref())
        .map(|p| p.has_audio)
        .unwrap_or(false);
    let args = build_edit_ffmpeg_args_with_audio(req, has_audio);
    let out = command_no_window(ffmpeg)
        .args(&args)
        .output()
        .map_err(|e| TackError::Recorder(format!("Failed to execute FFmpeg: {}", e)))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(TackError::Recorder(format!(
            "Video export failed: {}",
            stderr.lines().last().unwrap_or("unknown error")
        )));
    }
    Ok(req.output_path.clone())
}

pub fn extract_frame_to_rgba(
    video_path: &str,
    timestamp_sec: f64,
    custom_ffmpeg: Option<&str>,
) -> TackResult<RgbaImage> {
    let status = discover_ffmpeg(custom_ffmpeg);
    let ffmpeg = status
        .ffmpeg_path
        .ok_or_else(|| TackError::Recorder("FFmpeg not found".into()))?;
    let tmp = std::env::temp_dir().join(format!("tack_frame_{}.png", uuid::Uuid::new_v4()));
    let out = command_no_window(ffmpeg)
        .args([
            "-y",
            "-ss",
            &format!("{:.3}", timestamp_sec.max(0.0)),
            "-i",
            video_path,
            "-frames:v",
            "1",
        ])
        .arg(&tmp)
        .output()
        .map_err(|e| TackError::Recorder(format!("FFmpeg frame extract failed: {}", e)))?;
    if !out.status.success() || !tmp.exists() {
        let _ = std::fs::remove_file(&tmp);
        return Err(TackError::Recorder("Could not extract video frame".into()));
    }
    let img = image::open(&tmp)?.to_rgba8();
    let _ = std::fs::remove_file(&tmp);
    Ok(img)
}

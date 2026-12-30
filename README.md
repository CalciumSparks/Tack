# Tack

[![CI](https://github.com/CalciumSparks/Tack/actions/workflows/ci.yml/badge.svg)](https://github.com/CalciumSparks/Tack/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Tack** 是一款参考 FastStone Capture 全部功能打造的跨平台桌面截图、标注编辑、贴图、录屏剪辑与屏幕工具套件，采用 **Rust 核心引擎 + Tauri 2 外壳 + React 19 / TypeScript / Vite / Tailwind CSS v4** 构建。

- 纯 Rust 图像处理、矢量标注光栅化、滚动长截图拼接、多页 PDF 1.4 生成与动态 GIF 编码（零 C++ 编译依赖）
- Windows 原生 Win32 / DWM / WASAPI / WinRT `Windows.Media.Ocr` 后端，同时提供 macOS 与 Linux 平台后端
- 原生多窗口异步 IPC 架构（无边框透明浮动栏、全屏冻结选区遮罩、多标签编辑器、置顶贴图、录屏 HUD、视频编辑器与 6 大屏幕工具）
- 完整中英双语界面（`跟随系统 (Auto)` / `简体中文` / `English`），并实时同步所有窗口与系统托盘菜单

---

## 核心功能

### 1. 浮动控制栏与系统托盘
- 整条浮动栏任意空白处支持原生拖动（双击图标栏打开编辑器），无白边圆角透明窗口设计
- 支持停靠折叠到屏幕边缘、隐藏到系统托盘、深色/浅色主题切换
- 支持自定义输出目标（编辑器 / 剪贴板 / 自动保存 / 贴图 / OCR）、是否包含鼠标指针、截图延时（0–30 秒）
- 完整系统托盘右键菜单与全局热键绑定，自动检测系统按键冲突并在设置中显示状态

### 2. 全模式截图
- **活动窗口**：直接捕获当前前台窗口（Windows 下采用 DWM 扩展帧边界，去除多余阴影）
- **窗口 / 控件**：鼠标悬停实时识别窗口与子控件（`Tab` 切换子控件探测）
- **矩形区域**：全屏冻结遮罩、十字辅助线、**8× 像素放大镜**实时坐标与色值取色（`C` 复制 HEX）、`Shift` 正方形约束、已有选区整体拖动与 **8 手柄缩放**、方向键 1px / 10px 微调，以及悬浮快捷操作栏（编辑 / 复制 / 保存 / 贴图 / OCR / 取消）
- **手绘 / 多边形区域**：支持自由套索与多边形折线（`P` 切换），自动 2×2 超采样抗锯齿蒙版并紧致裁剪为透明背景 PNG
- **全屏捕获**：支持多显示器虚拟桌面
- **滚动长截图**：自动驱动滚轮并逐帧采集，自动识别固定页眉/页脚（只保留一次），基于 MAD 重叠匹配与接缝羽化融合拼接
- **固定尺寸区域**：预设/自定义固定宽高截图区域
- **重复上次捕获**：快速重捕上一次选区
- **OCR 识字区域**：框选区域直接识别文字并复制结果至剪贴板
- **从剪贴板 / 打开图片文件**：直接导入编辑器进行二次编辑

### 3. 多标签图像编辑器与矢量标注
- 支持多标签页管理、撤销 / 重做（每标签页上限 30 步快照）、画布缩放（10%–800% / `Ctrl+滚轮`）与平移、透明棋盘格背景及像素色值状态栏
- **17 种矢量标注工具**（实时预览 + 可合并光栅化，与 Rust 光栅化器 1:1 对齐）：
  - 支持 **8 手柄缩放**、**旋转手柄**（`Shift` 15° 吸附）、**不透明度（10%–100%）**、投影、实心/空心切换、实线/虚线/点线样式与双击二次编辑
  - **丰富箭头与线帽**：锥形箭身（尾细头粗 / 尾粗头细）、双向箭头、8 种端帽样式（`|—|`、`●—●`、`○—○`、`◆—◆`、实心/空心/三角/无）；新增**三次贝塞尔曲线（`U`）**双控制柄工具
  - **折线与多边形 / 星形工具**：支持多顶点**折线（`Y`）**与**多边形（`D`）**（吸附闭合、拖拽预设三角形/菱形/五边形/六边形/3–12 边形/五角星），并支持逐顶点拖拽编辑
  - **富文本字体与样式**：内置 18 种中英系统字体（原生粗体/斜体变体 + CJK 回退）、下划线、删除线、左/中/右对齐、描边/光晕及所见即所得内联编辑
  - 完整工具列表：选择/移动、画布平移、直线、箭头、三次曲线、折线、多边形、矩形、椭圆、画笔、荧光笔（正片叠底）、文字、气泡标注、自动递增步骤编号徽章、模糊、马赛克、聚光灯、放大镜、印章
- **裁剪 & FastStone 标志性裁条拼接（Cut-Out Strip）**：
  - 交互式水平/垂直裁除多余条带，支持 **无痕 / 锯齿 / 波浪 / 阴影 / 留白** 5 种接缝样式
- **边缘特效与滤镜**：
  - 投影（Drop Shadow）、撕纸边缘（四边独立开关 + 撕边阴影）、底部羽化（Fade Edge）、倒影（Reflection）、圆角边框、底部标题栏（可选时间戳）、水印（九宫格 / 斜向平铺）
  - 亮度 / 对比度 / Gamma / 色相 / 饱和度 / 明度调节、自动色阶、灰度、反色、怀旧、锐化、油画素描
- **几何变换**：缩放（Lanczos3 + 锁定宽高比）、90° CW/CCW、180°、任意角度旋转、水平/垂直翻转
- **多图拼接与多页 PDF 导出**：将多个打开的标签页横向/纵向拼接为新标签页；纯 Rust 生成标准 PDF 1.4 文档（支持 A4 / Letter / 适应图片尺寸）
- **多格式导出与体积估算**：支持 `PNG / JPEG / WebP / BMP / TIFF / GIF / TGA / ICO / PDF`，导出前实时估算文件大小
- **常用快捷键**：`Ctrl+Z` 撤销、`Ctrl+Y` / `Ctrl+Shift+Z` 重做、`Ctrl+C` 复制、`Ctrl+V` 粘贴剪贴板图片、`Ctrl+S` 导出、`Delete` / `Backspace` 删除选中标注

### 4. 贴图到屏幕（Pin to Screen）
- 任意截图或编辑标签页一键钉在屏幕最前
- 鼠标拖拽移动、滚轮缩放（20%–500%）、`Ctrl+滚轮` 调节透明度（15%–100%）
- 支持边框开关、置顶开关、**鼠标穿透**、一键复制/保存/双击进编辑器、`Esc` 关闭

### 5. 屏幕录像机与视频编辑器
- **内置纯 Rust 动态 GIF 录制**：零外部依赖，开箱即用
- **FFmpeg 扩展支持**：自动探测程序同目录 `ffmpeg(.exe)` / `binaries/` sidecar、系统 `PATH` 或设置中自定义路径，解锁 **MP4 (H.264) / WebM (VP9) / MKV** 录制与音频输入
- 支持区域拾取、帧率（10–60 FPS）、录制光标与光标高亮环、暂停/继续/停止、实时计时与帧数统计
- **视频编辑器**：支持本地视频预览、起止时间裁剪、变速（0.5×–4×）、宽度缩放、水印叠加、转为 GIF，以及**抽取当前帧直接发送到 Tack 图片编辑器**

### 6. 六大屏幕工具
1. **屏幕放大镜（Magnifier）**：2×–14× 像素级实时放大、方形/圆形镜头、像素网格、`Space` 冻结、复制 HEX
2. **屏幕取色器（Color Picker）**：实时放大镜取色、`HEX / RGB / RGBA / HSL / HSV / CMYK / Decimal` 一键复制、对比度评估（vs 黑/白）、明暗色阶与持久化历史色板
3. **屏幕标尺 / 量角器（Ruler & Protractor）**：水平/垂直一键旋转、`px / cm / in` 单位切换、透明度调节、测量标线；一键切换 **0°–180° 半圆量角器**实时拖动测量角度
4. **屏幕十字线（Crosshair）**：全屏坐标辅助线，点击设定锚点后实时显示 `ΔX / ΔY`、欧氏距离与角度
5. **屏幕聚焦（Focus）**：全屏压暗阅读高亮带 / 圆形聚光灯，滚轮调大小、`Ctrl+滚轮` 调暗度、`M` 切换模式
6. **屏幕画笔（Screen Draw）**：全屏透明桌面标注白板（画笔 / 荧光笔 / 箭头 / 矩形 / 撤销 / 清空），一键将桌面与笔迹合成后送入编辑器

### 7. 原生 OCR 文字识别
- **Windows**：独立 MTA 线程调用系统原生 WinRT `Windows.Media.Ocr`（自动枚举系统已安装语言包，如 `en-US`、`zh-Hans-CN`），不可用时自动回退 Tesseract CLI
- **macOS / Linux**：调用 `tesseract` CLI
- 识别结果支持在编辑器画布上高亮检测行区域、编辑文本并一键复制

---

## 目录结构

```text
Tack/
├── Cargo.toml                  # Cargo Workspace 配置（resolver = "2"）
├── .cargo/config.toml          # x86_64-pc-windows-gnu 交叉编译配置
├── package.json                # 前端脚本与依赖（React 19 + Vite + Tailwind v4）
├── scripts/
│   ├── wsl-cargo.sh            # 在 WSL Fedora 中调用 Cargo 的构建脚本
│   └── generate-icons.mjs      # 纯 Node.js 生成应用图标（PNG / multi-size ICO）
├── crates/
│   ├── tack-core/              # 纯 Rust 核心引擎（图像/特效/标注/拼接/PDF/配色/配置）
│   ├── tack-platform/          # 跨平台系统后端（Windows Win32/WinRT、macOS、Linux、Synthetic）
│   └── tack-recorder/          # 录屏管理器、纯 Rust GIF 编码、FFmpeg 管道与视频剪辑
├── src-tauri/                  # Tauri 2 多窗口外壳、托盘、全局热键与异步 IPC
│   ├── capabilities/           # Tauri 2 窗口权限配置
│   ├── icons/                  # 应用图标
│   └── src/commands/           # capture / editor / ocr / recorder / settings / tools
├── src/                        # React 19 多视图前端
│   ├── lib/                    # i18n（中/英/自动）、tauri IPC、拖动助手、类型定义
│   ├── components/editor/      # 交互式矢量标注画布
│   └── views/                  # 浮动栏、遮罩、编辑器、贴图、录屏、视频编辑、设置与 6 大工具
└── dist-bin/                   # 打包生成的 Windows 独立可执行文件与 WebView2Loader.dll
```

---

## 平台后端支持

| 平台 | 抓屏与窗口探测 | 剪贴板 | OCR | 音频设备枚举 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows** | 原生 Win32 GDI / `BitBlt` + DWM 边界 + 子控件探测 | 原生 Win32（PNG + CF_DIB） | 原生 WinRT `Windows.Media.Ocr`（Tesseract 回退） | 原生 WASAPI |
| **macOS** | `screencapture` CLI | `osascript` / `pbcopy` | `tesseract` CLI | 预留扩展 |
| **Linux** | `grim` / `scrot` / `import` + `wmctrl` + `xdotool` | `wl-copy` / `wl-paste` / `xclip` | `tesseract` CLI | 预留扩展 |

---

## 默认全局热键

| 功能 | 默认快捷键 |
| :--- | :--- |
| 捕获矩形区域 | `Alt+Shift+A` |
| 捕获活动窗口 | `Alt+Shift+W` |
| 捕获窗口 / 控件 | `Alt+Shift+E` |
| 捕获手绘区域 | `Alt+Shift+H` |
| 捕获全屏 | `Alt+Shift+F` |
| 捕获滚动窗口 | `Alt+Shift+S` |
| 捕获固定区域 | `Alt+Shift+X` |
| 重复上次捕获 | `Alt+Shift+R` |
| 文字识别（OCR 区域） | `Alt+Shift+O` |
| 屏幕录像机 | `Alt+Shift+V` |
| 屏幕画笔 | `Alt+Shift+D` |
| 屏幕取色器 | `Alt+Shift+C` |
| 屏幕放大镜 | `Alt+Shift+M` |
| 屏幕标尺 | `Alt+Shift+U` |
| 显示 / 隐藏浮动栏 | `Alt+Shift+T` |

> 可在 **设置 → 全局热键** 中随时修改。若某个热键被系统或其他软件占用（例如 Windows 截图工具占用了 `PrintScreen`），程序不会崩溃，并会在设置界面标示“冲突”。

---

## 自动保存命名模板变量

| 变量 | 含义 |
| :--- | :--- |
| `$Y` / `$M` / `$D` | 年 / 月 / 日（如 `2026` / `12` / `29`） |
| `$H` / `$N` / `$S` | 时 / 分 / 秒 |
| `$C` | 4 位补零递增序号（如 `0001`） |
| `$T` | 净化后的窗口标题 |
| `$W` / `$Hpx` | 图像宽度 / 高度（像素） |

默认模板：`Tack_$Y-$M-$D_$H-$N-$S_$C`

---

## 运行与使用

### 直接运行 Windows 预编译版本 / 便携版
1. 确保系统中已安装 **Microsoft Edge WebView2 Runtime**（Windows 11 默认内置）。
2. 从 GitHub Release 下载便携版 `Tack-<version>-x64-portable.zip`（解压即用），或直接保持 `dist-bin/tack.exe` 与同目录下的 `WebView2Loader.dll` 在同一文件夹内双击运行 `tack.exe`。
3. **便携模式（Portable Mode）**：在可执行文件同目录（macOS 可放在 `Tack.app` 同级目录）放置 `portable` 或 `portable.txt` 文件后，配置文件、WebView2 用户数据与默认截图将自动保存到同目录的 `./data/` 与 `./captures/` 下，不会写入系统 `AppData`。Release 中提供的 Windows 便携版 `.zip` 已内置 `portable` 标记文件；Linux 可直接使用 `.AppImage`。
4. （可选）内置 GIF 录屏开箱即用；如需 MP4 / WebM / MKV 录屏与视频剪辑功能，将 `ffmpeg.exe`（与 `ffprobe.exe`）放到 `tack.exe` 同级目录或 `binaries/` 子目录、加入系统 `PATH`，或在 **设置 → 录屏与 OCR** 中指定路径。

### 命令行自检参数
```powershell
.\dist-bin\tack.exe --version     # 查看版本号
.\dist-bin\tack.exe --self-test   # 输出显示器/DPI/OCR/音频/FFmpeg 与核心模块自检 JSON
```

---

## 从源码构建

### 前置条件
- **Node.js** 与 **npm**
- **Rust** 工具链（`rustc` / `cargo`）
- Windows 原生构建需 MSVC Build Tools 与 WebView2；或使用 **WSL Fedora + MinGW-w64**（`x86_64-pc-windows-gnu`）交叉编译

### 前端依赖与构建
```bash
npm install
npm run icons   # 可选：重新生成 src-tauri/icons 下的应用图标
npm run build   # 运行 TypeScript 类型检查并生成 dist/
```

### 运行单元测试
```bash
cargo test -p tack-core -p tack-platform -p tack-recorder
```

### 原生编译 Release
```bash
cargo build --release -p tack-app
```

### 通过 WSL Fedora 交叉编译 Windows 版本
本项目内置 [scripts/wsl-cargo.sh](scripts/wsl-cargo.sh)（使用 WSL 原生磁盘缓存 `CARGO_TARGET_DIR` 以避免 9p I/O 瓶颈）：
```powershell
wsl -d FedoraLinux-45 -e bash -c "bash <repo-path>/scripts/wsl-cargo.sh test -p tack-core -p tack-platform -p tack-recorder"
wsl -d FedoraLinux-45 -e bash -c "bash <repo-path>/scripts/wsl-cargo.sh build --release --target x86_64-pc-windows-gnu -p tack-app"
```
构建产物位于 WSL 的 `$HOME/.cache/tack-target/x86_64-pc-windows-gnu/release/`，将其中的 `tack.exe` 与 `WebView2Loader.dll` 一并复制到 `dist-bin/` 即可独立运行。

> 注意：发布编译务必保留 `src-tauri/Cargo.toml` 中默认启用的 `custom-protocol` 特性，以便将 `dist/` 内嵌进可执行文件，避免启动时请求 `http://localhost:1420`。

---

## CI/CD 自动化

- **持续集成 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)**：在推送至 `main` 或发起 Pull Request 时自动触发。
  - 前端任务：执行 `npm ci`、`npm run typecheck`、`npm run build`。
  - Rust 多平台矩阵（`ubuntu-22.04` / `windows-latest` / `macos-latest`）：执行 `cargo test --locked -p tack-core -p tack-platform -p tack-recorder` 与 `cargo check --locked --workspace`。
- **跨平台发布 [`.github/workflows/release.yml`](.github/workflows/release.yml)**：在推送 `v*` 标签或手动触发 `workflow_dispatch` 时运行。
  - 自动构建 Windows（便携版 `Tack-<version>-x64-portable.zip` / `.msi` / NSIS `-setup.exe`）、macOS（Apple Silicon `aarch64` & Intel `x86_64` `.dmg` 与便携版 `.zip`）与 Linux（便携版 `.AppImage` / `.deb` / `.rpm`）并发布至 GitHub Release。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。

# Cinema Player · Windows x64

## 一键配置

Windows 10/11 x64 需要 .NET Framework 4.8 和系统的 curl、tar。请先安装适合设备的显卡驱动。下载 **Windows-x64.zip** 并完整解压到独立短路径，运行 `Cinema-Setup.exe`。界面列出显卡、显存、推荐方案和下载量。阅读 [增强组件条款](setup/TERMS.txt) 并同意后，点击「一键配置」。部分动画权重仅限非商用。需要基础模式时见下一节。

| 方案 | 自动选择与验证 |
| --- | --- |
| TensorRT | 优先单张、显存约 6 GB 以上、驱动满足 CUDA 13 检测的 RTX。请留出至少 11 GiB 空间。使用独立 Python 3.13、VapourSynth R76、vs-mlrt 和三个 RIFE 模型，首次在本机转换和构建。 |
| Vulkan | 其他显卡尝试 VapourSynth R82 与 ncnn Vulkan，逐设备实测生成速度并设置分辨率上限。较慢或不支持的设备会保留原始帧率。 |
| 仅着色器 | 无需 AI 补帧时使用。三种方案都按清单获取着色器和本机动画识别模型。视觉识别不可用时依靠媒体标签。 |

下载内容按 SHA-256 校验，缓存位于 `.cinema-cache`。配置器先在独立目录验证 mpv 出帧，再切换到 `CinemaRuntime`。出错时会尝试兼容方案，界面会标明部分完成。网络中断可以重试。自检使用短合成片，成功出帧不代表所有 4K HDR 内容都能实时播放。

日常启动 **`Cinema-Player.exe`**，运行环境只传给子进程。增强模式的设置、观看记录和缓存位于 **`CinemaRuntime/portable_config`**。更换显卡后关闭播放器再运行配置器。重建时保留旧运行目录，并继承 `cinema.local.conf`、观看历史、断点和补帧偏好。自定义脚本和按键需另行迁移。请勿转发使用过的目录。

### 在线字幕

播放中按 **Ctrl+Shift+U** 或右键「字幕 → 搜索在线字幕」。可修改片名、补全 S02E03、切换语言。选中结果按回车会下载并载入。独立模式通过便携 Python 搜索 SubHD 和 OpenSubtitles。基础模式也可在 `portable_config/script-opts/cinema-subtitles.conf` 中用 `python=D:\Python313\python.exe` 指定可信的 Python 3.13 解释器。

影院启动的受控播放窗口使用本机影院接口。网页在对应片源的字幕结果中点「载入播放器」即可切换，保留原站和手动下载入口。遇到同片多个窗口请在目标播放器中操作。影院会记住该版本的字幕选择。支持 SRT、ASS、SSA、VTT 及可读的 ZIP 包，遇到验证码、加密包或无法确定季集时请另选结果。检索会向第三方发送片名等关键词。仅使用获得授权的字幕。

### 构建增强发行包

开发者需在仓库根目录使用 Visual Studio 2022 x64 Native Tools、Windows SDK、.NET Framework、Node.js 22+、Python 3.12+ 以及含 VapourSynth4.h 的头文件目录。

```bat
platforms\windows\setup\build-setup.cmd "D:\VapourSynth\include"
python platforms/windows/test_setup.py
python tools/package_player.py --setup
```

以下手动步骤适用于基础模式或已有 mpv 的用户。

## 基础模式

完成解压后，请使用独立播放器 ZIP 根目录的 `Get-mpv.cmd`，或放入你自己的 Windows mpv.exe。双击 mpv.exe 即可播放。本地播放无需浏览器、影院服务器、Node.js 或用户账号。常见用法见 [快速上手](START-HERE.txt)。

获取脚本在确认后才联网。从 [mpv 安装页](https://mpv.io/installation/) 列出的 [shinchiro 第三方构建](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210) 获取固定版本，只提取 mpv.exe，校验 7z 和程序散列。要离线准备，可将 `mpv-x86_64-20261210-git-afd386480c.7z` 放在脚本旁，在该目录运行 `.\Get-mpv.cmd --offline`。使用其他构建时请手动放置，选择有 Lua、D3D11 和 gpu-next 的版本。脚本不更新或覆盖已有的 mpv.exe。

## 使用自己的播放器或片库

- **并存**　直接指向解压目录中的 `portable_config`。这样保持系统当前配置和文件关联不变。`--config-dir` 本次只使用所选目录。若原播放器的构建没有 LuaJIT，并且配置与 exe 分开存放，可在 `script-opts/thumbfast.conf` 中把 `mpv_path` 改成可信 mpv.exe 的完整路径。
- **个性化**　优先编辑 `portable_config/cinema.local.conf`，调整音轨、声道、字幕、硬件解码等选项。更新工具保留此文件。定制按键前另行备份 `input.conf`。单独运行时远程预览默认关闭，避免额外串流请求。
- **外部进度**　由片库决定播放位置时加 `--profile=cinema-external`。它关闭自动恢复、退出保存和观看历史，播放结束退出。需要回传进度时由调用方提供 `--input-ipc-server` 并对接 mpv JSON IPC。播放器不会主动创建控制端口。
- **类型提示**　可以传 `--script-opts-append=cinema-shader-content=anime` 或 `live`，优先使用调用方的类型。默认 `auto` 读取标签，可选本地识别。HDR / DV 保护依然优先。播放 URL 需为 mpv 可直接读取的地址。

```powershell
$player = 'D:\CinemaPlayer'
& 'D:\ExistingMpv\mpv.exe' "--config-dir=$player\portable_config" -- 'D:\Movies\Example.mkv'
& "$player\mpv.exe" --profile=cinema-external --start=120 -- 'D:\Movies\Example.mkv'
```

## 配置工具与升级

下面的增强步骤任选。请在独立 ZIP 的 `Tuning` 子目录或完整源码的 `platforms/windows` 子目录打开终端。配置工具需要 Node.js 22+，无需安装 npm 依赖。先将 `$player` 设为你的实际播放器目录，关闭该目录中的 mpv，备份原有设置。`--force` 将覆盖同名配置项及菜单。ZIP 附带的工具仅更新已有 Cinema 目录的画质配置、快捷键和可选资源。

使用完整源码时，还可以在 `platforms/windows` 目录中选择以下命令之一，首次生成全部播放器文件。独立 ZIP 已配置好，可跳过。

```powershell
node .\configure.cjs --mpv-root "D:\CinemaPlayer"
# 或生成单独的配置目录，供 --config-dir 使用
node .\configure.cjs --config-dir "D:\CinemaProfiles\Playback"
```

## 从已安装的 mpv-config 导入增强资源

指定另一个可信的 `portable_config` 目录。建议选择包含完整 shaders 和 fonts 子目录的 [mpv-config](https://github.com/dyphire/mpv-config)。仅需图标时，也可指向含 `fonts/uosc_icons.otf` 和 `fonts/uosc_textures.ttf` 的 [uosc](https://github.com/tomasklaen/uosc) 解压目录。

```powershell
$extras = 'D:\ExistingMpv\portable_config'
node .\configure.cjs --mpv-root "$player" --extras "$extras" --force
```

只读取清单中的四种字体和菜单声明的 GLSL。不会复制来源的脚本、账户、字幕、配置、历史和缓存。安装器显示可用预设列表，缺失资源的预设不会写入。Ani4K、AniSD 的兼容版在本机生成，保留原权重和许可，将残差加法移至上一层写出之前以适应 D3D11 绑定数限制。写回舍入点有变化。转换只接受符合预期的源结构。首次激活可能等待驱动编译，驱动和片源会影响性能。

## 可选本地画面识别与窗口工具

默认使用媒体元数据及分辨率判断。若需要从实际 SDR 画面判断动画与真人，请自行检查并接受 [DeepGHS 模型条款](https://huggingface.co/deepghs/anime_real_cls)，获取 [mobilenetv3_v1.4_dist 的 model.onnx](https://huggingface.co/deepghs/anime_real_cls/tree/main/mobilenetv3_v1.4_dist)。安装器只接受 SHA-256 为 `c02d68cc7f56dbcbcd4f41a10df190385c1f963f22c4eefb8d162869800ed3b0` 的这一版本。

```powershell
node .\configure.cjs --mpv-root "$player" --extras "$extras" --vision-model "D:\Models\model.onnx" --force
```

在带 C++/WinRT 的 Windows SDK、Visual Studio 2022 x64 Native Tools 命令提示符及 .NET Framework 4.x 下编译。第一个参数是已配置的 mpv 目录。窗口工具可单独使用。

```bat
.\native\build.cmd "D:\CinemaPlayer"
```

编译生成的 CinemaVision 和 CinemaWindow 位于本地播放器 `portable_config/cinema-tools`。前者通过本机一次性管道接收 192×192 RGB 缩略图，在 Windows ML CPU 上分类。只对需要判断的常规 SDR 片源低频抽样，黑场和类型冲突采用保守策略。DV、HLG、超大画面走保护策略，不保证外部设备的动态元数据直通。可在 `script-opts/cinema-shader.conf` 中设置 `vision=no` 仅依赖标签，或设置 `enabled=no` 禁用智能选择。两者均不影响独立的补帧开关。

## 手动安装 NVIDIA RIFE

默认关闭。手动配置时请先独立安装具有 VapourSynth 滤镜支持的 mpv、64 位 [VapourSynth](https://www.vapoursynth.com/)、[vs-mlrt](https://github.com/AmusementClub/vs-mlrt) 的 Python 模块与 TensorRT 后端，以及相匹配的驱动和运行库。该功能依赖可用的 `core.trt` 和接受 `video_in`、`container_fps` 的 mpv VapourSynth 接口。仅将 mpv.exe 复制到另一台电脑无法满足这些要求。AMD / Intel 设备可使用基础播放器和兼容着色器，此 TensorRT 路线仅支持 NVIDIA。

将自己有权使用的 vs-mlrt RIFE v2 模型放在 vs-mlrt 的 `models/rife_v2` 目录内。准备脚本需要 `rife_v4.25.onnx`、`rife_v4.26.onnx` 和 `rife_v4.26_heavy.onnx`。请在独立的转换环境中运行。

```powershell
python -m pip install onnx==1.23.0 onnxconverter-common==1.16.0
python .\prepare-rife.py "D:\vsmlrt\models\rife_v2" "$player"
```

可选的 CinemaCache 加速已构建引擎的切换。在同一 Native Tools 命令提示符中额外传入包含 VapourSynth4.h 的头文件目录。

```bat
.\native\build.cmd "D:\CinemaPlayer" "D:\VapourSynth\include"
```

在本机播放器选择「画质增强 → 智能补帧」或按 Ctrl+Alt+9。首次构建 TensorRT 引擎可能耗时较长。源帧率、分辨率、显存和引擎版本均影响实际表现。Ctrl+Alt+Shift+R 关闭。仅使用可信模型、插件和本机生成的引擎。避免跨机器复制 TensorRT 缓存。

## 来源与验证范围

- `portable_config/scripts/uosc` 来自 uosc 5.12.0，在 LGPL 2.1 条款下保留 [原许可证](portable_config/scripts/uosc/LICENSE.LGPL) 与上游说明。Cinema 修改了时间轴、菜单、控制栏、玻璃背景、着色器选择与连播提示，移除了上游默认字幕 API key。上游辅助工具 ziggy 需用户自行配置。
- `thumbfast.lua` 保留 [MPL 2.0](https://mozilla.org/MPL/2.0/) 文件头。其余可选第三方脚本、字体、插件、模型、设备引擎和外部着色器均不随此源码目录分发。资源遵循来源各自许可证，部分模型和着色器有非商业使用限制。
- 在完整源码根目录使用 `node --test platforms/windows/configure.test.cjs platforms/windows/assets.test.cjs` 验证安装保护、白名单和模型哈希。完整 GPU、网络片库和 HDR 体验需按实际设备确认。

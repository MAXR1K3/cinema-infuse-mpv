# Cinema · Windows 播放器

适合 Windows x64。使用 Node.js 22+、支持 Lua 和 gpu-next 的 mpv，以及可写的独立播放器目录。以下命令都从仓库根目录执行。请先关闭目标播放器，保留原配置的独立备份。

## 先播放

把 Windows 版 [mpv](https://mpv.io/installation/) 解压到单独目录，将下例中的目录替换为实际路径。

```powershell
$player = 'D:\CinemaPlayer'
node platforms/windows/configure.cjs --mpv-root "$player"
node platforms/windows/launch.cjs
```

首次配置写入播放器的 `portable_config` 和仓库本地的 `config.local.json`。后者可调整本地片库路径、端口和 Emby 地址。已有配置默认拒绝覆盖。再次运行前先备份，按需加 `--force` 覆盖同名项目文件。不要把自己的运行目录、账号设置或观看记录提交到仓库。

基础模式使用 mpv 内置缩放和系统字体，没有模型或外部着色器时仍能打开视频。右键「画面 → 着色器与超分」查看当前决策。按住方向键 → 可临时倍速，松开恢复，短按快进。菜单图标缺少 uosc 字体时采用简化符号。

## 从已安装的 mpv-config 导入增强资源

指定另一个可信的 `portable_config` 目录。建议选择包含完整 shaders 和 fonts 子目录的 [mpv-config](https://github.com/dyphire/mpv-config)。仅需图标时，也可指向含 `fonts/uosc_icons.otf` 和 `fonts/uosc_textures.ttf` 的 [uosc](https://github.com/tomasklaen/uosc) 解压目录。

```powershell
$extras = 'D:\ExistingMpv\portable_config'
node platforms/windows/configure.cjs --mpv-root "$player" --extras "$extras" --force
```

只读取清单中的四种字体和菜单声明的 GLSL。不会复制来源的脚本、账户、字幕、配置、历史和缓存。安装器显示可用预设列表，缺失资源的预设不会写入。Ani4K、AniSD 的兼容版在本机生成，保留原权重和许可，将残差加法移至上一层写出之前以适应 D3D11 绑定数限制。写回舍入点有变化。转换只接受符合预期的源结构。首次激活可能等待驱动编译，驱动和片源会影响性能。

## 可选本地画面识别与窗口工具

默认使用媒体元数据及分辨率判断。若需要从实际 SDR 画面判断动画与真人，请自行检查并接受 [DeepGHS 模型条款](https://huggingface.co/deepghs/anime_real_cls)，获取 [mobilenetv3_v1.4_dist 的 model.onnx](https://huggingface.co/deepghs/anime_real_cls/tree/main/mobilenetv3_v1.4_dist)。安装器只接受 SHA-256 为 `c02d68cc7f56dbcbcd4f41a10df190385c1f963f22c4eefb8d162869800ed3b0` 的这一版本。

```powershell
node platforms/windows/configure.cjs --mpv-root "$player" --extras "$extras" --vision-model "D:\Models\model.onnx" --force
```

在带 C++/WinRT 的 Windows SDK、Visual Studio 2022 x64 Native Tools 命令提示符及 .NET Framework 4.x 下编译。第一个参数是已配置的 mpv 目录。窗口工具可单独使用。

```bat
platforms\windows\native\build.cmd "D:\CinemaPlayer"
```

编译生成的 CinemaVision 和 CinemaWindow 位于本地播放器 `portable_config/cinema-tools`。前者通过本机一次性管道接收 192×192 RGB 缩略图，在 Windows ML CPU 上分类。只对需要判断的常规 SDR 片源低频抽样，黑场和类型冲突采用保守策略。DV、HLG、超大画面走保护策略，不保证外部设备的动态元数据直通。可在 `script-opts/cinema-shader.conf` 中设置 `vision=no` 仅依赖标签，或设置 `enabled=no` 禁用智能选择。两者均不影响独立的补帧开关。

## 可选 NVIDIA RIFE

默认关闭。在使用补帧前独立安装具有 VapourSynth 滤镜支持的 mpv、64 位 [VapourSynth](https://www.vapoursynth.com/)、[vs-mlrt](https://github.com/AmusementClub/vs-mlrt) 的 Python 模块与 TensorRT 后端，以及相匹配的驱动和运行库。该功能依赖可用的 `core.trt` 和接受 `video_in`、`container_fps` 的 mpv VapourSynth 接口。仅将 mpv.exe 复制到另一台电脑无法满足这些要求。AMD 设备请使用独立平台方案。

将自己有权使用的 vs-mlrt RIFE v2 模型放在 vs-mlrt 的 `models/rife_v2` 目录内。准备脚本需要 `rife_v4.25.onnx`、`rife_v4.26.onnx` 和 `rife_v4.26_heavy.onnx`。请在独立的转换环境中运行。

```powershell
python -m pip install onnx==1.23.0 onnxconverter-common==1.16.0
python platforms/windows/prepare-rife.py "D:\vsmlrt\models\rife_v2" "$player"
```

可选的 CinemaCache 加速已构建引擎的切换。在同一 Native Tools 命令提示符中额外传入包含 VapourSynth4.h 的头文件目录。

```bat
platforms\windows\native\build.cmd "D:\CinemaPlayer" "D:\VapourSynth\include"
```

在本机播放器选择「画质增强 → 智能补帧」或按 Ctrl+Alt+9。首次构建 TensorRT 引擎可能耗时较长。源帧率、分辨率、显存和引擎版本均影响实际表现。Ctrl+Alt+Shift+R 关闭。仅使用可信模型、插件和本机生成的引擎。避免跨机器复制 TensorRT 缓存。

## 来源与验证范围

- `portable_config/scripts/uosc` 来自 uosc 5.12.0，在 LGPL 2.1 条款下保留 [原许可证](portable_config/scripts/uosc/LICENSE.LGPL) 与上游说明。Cinema 修改了时间轴、菜单、控制栏、玻璃背景、着色器选择与连播提示，移除了上游默认字幕 API key。上游辅助工具 ziggy 需用户自行配置。
- `thumbfast.lua` 保留 [MPL 2.0](https://mozilla.org/MPL/2.0/) 文件头。其余可选第三方脚本、字体、插件、模型、设备引擎和外部着色器均不随此源码目录分发。资源遵循来源各自许可证，部分模型和着色器有非商业使用限制。
- 使用 `node --test platforms/windows/configure.test.cjs platforms/windows/assets.test.cjs` 验证安装保护、白名单和模型哈希。完整 GPU、网络片库和 HDR 体验需按实际设备确认。

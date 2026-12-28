# Cinema Player

**给 Windows 的独立 mpv 播放器。** 拖入影片即可播放，也可以把它设为自己片库的外部播放器。日常播放无需网页、Node.js、账号或后台服务。

**[下载独立播放器 ZIP · Windows x64](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.6.0/Cinema-Player-1.6.0-Windows-x64.zip)**　·　[画质增强与接入指南](platforms/windows/README.md)　·　[发布记录](https://github.com/MAXR1K3/cinema-infuse-mpv/releases)　·　[GPLv3](LICENSE)

[![独立播放器实机截图，含玻璃控制栏、播放列表及时间轴预览](docs/player.jpg)](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.6.0/Cinema-Player-1.6.0-Windows-x64.zip)

## 从解压到播放

1. 将独立 ZIP **完整解压**到单独的可写目录。请保留 `portable_config` 文件夹。
2. 双击 `Get-mpv.cmd` 确认获取播放器内核，或将自己的 `mpv.exe` 放在脚本旁。ZIP 不含 mpv 二进制。脚本从 [mpv 安装页](https://mpv.io/installation/) 列出的第三方构建获取固定版本，分别校验压缩包和程序，不覆盖已有 mpv。
3. 双击 `mpv.exe`，拖入影片或按 `O` 选片。右键打开菜单，空格暂停，按住右方向键临时倍速。日后直接运行 `mpv.exe`。

| 想要的体验 | 如何使用 |
| --- | --- |
| 直接看电影 | 玻璃控制栏、本地缩略图、进度记忆、字幕和音轨切换、内置高质量缩放，开箱可用。 |
| 适配自己的音响、字幕和硬解 | 编辑 `portable_config/cinema.local.conf`。配置工具升级时保留该文件。 |
| 已有 mpv，不想动原配置 | 通过 `--config-dir` 选择独立配置目录，只对本次启动生效。 |
| 继续使用其他片库 | 将外部播放器指向 `mpv.exe`。由片库管理进度时增加 `--profile=cinema-external`。 |
| 按片源智能增强 | 在 [增强指南](platforms/windows/README.md) 中选择性导入着色器、动画识别模型或 NVIDIA RIFE。未安装时使用内置缩放。 |

## 接入现有播放环境

例如在 PowerShell 中让原有的 mpv 临时使用 Cinema 的控件和调优。请将路径换成实际位置。

```powershell
& 'D:\ExistingMpv\mpv.exe' '--config-dir=D:\Cinema\portable_config' -- 'D:\Movies\Example.mkv'
```

要由外部片库指定起播位置，可传入秒数。`cinema-external` 关闭自动续播、退出保存和本地观看历史，播放完成退出。需要进度回传时由调用方接入 mpv JSON IPC。播放地址应为本地文件或 mpv 可直接读取的直链。

```powershell
& 'D:\Cinema\mpv.exe' --profile=cinema-external --start=120 -- 'D:\Movies\Example.mkv'
```

调用方知道内容类型时，可在 `--` 前增加 `--script-opts-append=cinema-shader-content=anime` 或 `live`。默认自动判断。HDR 和 Dolby Vision 保护优先。RIFE 默认关闭，需要独立配置 VapourSynth、vs-mlrt 和 NVIDIA TensorRT。实际效果取决于片源、显卡和驱动，不保证 DV 动态元数据直通。

## 可选的 Cinema 影院

如果还需要统一浏览本地、Emby 和 WebDAV，可以再安装影院网页端。影院负责海报墙、片源版本、收藏追剧、字幕搜索、跨集进度和下一集推荐。独立播放器可随时单独使用。

![Cinema 影院首页，虚构片库和原创示例海报](docs/library.jpg)

[下载影院及播放器完整源码](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.6.0/Cinema-1.6.0-source.zip) · [观看 36 秒演示片](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.5.6/Cinema-Trailer.mp4)

Windows 影院需要 [Node.js 22+](https://nodejs.org/)。解压完整源码，在含有 `package.json` 的目录中指定现有播放器。已有 `config.local.json` 的用户可以继续使用 `npm start`。

```powershell
npm start -- --mpv-exe "D:\Cinema\mpv.exe" --remember
```

仅本次使用时省略 `--remember`。配置与程序分开时可同时传 `--config-dir "D:\Cinema\portable_config"`。影院启动后会打开 [本机片库](http://127.0.0.1:7788/)。默认读取用户目录下的 `Movies`，可在 `config.local.json` 中修改 `libraryRoot` 和 `port`。按 Ctrl+C 停止影院服务。

账号、进度等数据位于 `%APPDATA%\CinemaInfuse`，本地历史和断点保存在播放器配置目录。请勿直接将影院服务映射到公网，分享时只分发未使用的原始 ZIP。项目不提供影视资源、账号或服务密钥。

## macOS · Apple Silicon

请先安装 Infuse。下列构建步骤需要 Python 3.10+，从项目根目录执行。

```sh
python3 -m pip install -r requirements-build.txt
python3 platforms/macos/download-runtime.py
python3 platforms/macos/build.py
```

输出 `dist/Cinema-Infuse-macOS-AppleSilicon.zip`。应用尚未签名、公证或在 Mac 实机验收。Mac 通过 Infuse 的返回回调记录退出位置，强制退出可能丢失最后一次进度。Windows 的 mpv 菜单与补帧功能仅在 Windows 提供。见 [Mac 使用说明](platforms/macos/README-使用说明.txt)。

## 数据与服务

- 海报、评分、角色译名和字幕结果取决于上游资料。可在评分设置中添加自己的 OMDb 密钥。外部评分只对已加载且拥有该评分的作品排序。
- 剧集排期优先使用 Emby 数据。缺失时可使用 [TVmaze 公共 API](https://www.tvmaze.com/api) 查询原名、首播年份或 IMDb / TVDB ID。可设置环境变量 `CINEMA_TVMAZE_SCHEDULE=0` 关闭。排期与片库上架时间可能不同。
- WebDAV 按需处理可见目录，不会递归扫描整个网盘。封面匹配和原画播放速度受目录结构、服务和带宽影响。

## 开发和测试

共享前后端位于 [apps/cinema](apps/cinema)，播放器配置、原生工具和平台构建器位于 [platforms](platforms)。运行以下命令需要 Node.js 22+、Python 3 和 Git。

```powershell
npm test
python tools/audit_publication.py
python tools/package_player.py
python tools/package_source.py
```

可设置 `MPV_TEST_EXE` 为 mpv.exe 完整路径，用合成音频执行额外的播放和接播测试。Mac 构建后可执行 `node --test platforms/macos/tests/*.cjs`。提交问题时请移除日志中的地址、令牌、用户名和私人媒体路径。

## 开源许可

Copyright © 2026 MAXR1K3 and Cinema contributors.

Cinema 原创代码采用 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）。分发受该许可约束的修改版时，请按 GPLv3 保留许可声明并提供相应源码。程序不提供任何担保。uosc、thumbfast 等组件保留各自许可，详见 [第三方说明](docs/third-party.md)。

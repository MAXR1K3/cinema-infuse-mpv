# Cinema

**把本地电影、Emby 和 WebDAV 放在同一座私人影院。** 在 Windows 上用 mpv 播放，在 Apple 芯片 Mac 上交给 Infuse。

[![Cinema · 把电影，留给夜晚。点击下载 36 秒宣传片](docs/cinema.jpg)](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.5.6/Cinema-Trailer.mp4)

[观看宣传片 · 36 秒 / MP4](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/download/v1.5.6/Cinema-Trailer.mp4) · [下载源码](https://github.com/MAXR1K3/cinema-infuse-mpv/releases/tag/v1.5.6) · [Windows 画质增强](platforms/windows/README.md) · [GPLv3](LICENSE)

## 从选片到下一集

- **选片**　翻海报、看演员的其他作品，按 Emby 原有分类筛选。WebDAV 支持识别电影和季集，匹配不到时仍可浏览原目录。
- **选版本**　在详情页比较分辨率、动态范围、码率与音轨。同一部电影有多个片源时，可以自己决定播哪一个。
- **接着看**　Windows 播放器记住进度和本地字幕选择。已知时长时，看到 95% 可以标记看完。支持剧集队列、接播提示和下一集推荐。
- **调画面**　mpv 右键菜单展示智能着色器的判断。可按需启用本地画面识别、SDR / HDR 的 RIFE 补帧、时间轴预览及长按倍速。Dolby Vision 使用保护策略。

![Cinema 片库首页，使用虚构片名和原创示例海报](docs/library.jpg)

宣传片使用演示片库和已配置增强资源的 Windows 播放器。项目不提供影视资源、媒体账号或在线服务密钥。

## Windows 快速开始

准备 [Node.js 22 或以上版本](https://nodejs.org/) 和支持 Lua、gpu-next 的 [mpv](https://mpv.io/installation/)。将 mpv 解压到可写的独立目录，例如 `D:\CinemaPlayer`。下载并解压本项目源码，在含有 `package.json` 的目录中运行以下命令。

```powershell
node platforms/windows/configure.cjs --mpv-root "D:\CinemaPlayer"
npm start
```

浏览器会打开 [本机影院](http://127.0.0.1:7788/)。在页面中登录自己的 Emby 或添加 WebDAV。默认读取用户目录下的 `Movies`，可在生成的 `config.local.json` 中修改 `libraryRoot` 和 `port`，重启生效。播放期间保持终端运行，按 Ctrl+C 停止服务。

如果目标下已有 `portable_config`，请先备份或使用全新的 mpv 目录。安装器默认拒绝覆盖。账号、进度等运行数据位于 `%APPDATA%\CinemaInfuse`，部分播放历史保存在播放器目录。仅在本机使用服务，请勿直接映射到公网。

### 画质增强按需启用

基础模式使用 mpv 内置缩放和系统字体。第三方字体、着色器、模型、播放器二进制和 GPU 引擎需要独立准备。请按 [Windows 分步指南](platforms/windows/README.md) 导入资源、构建原生工具或配置 VapourSynth、vs-mlrt 和 NVIDIA TensorRT。RIFE 默认关闭。实际速度取决于片源、显卡和驱动。此发布包不含 AMD 专用运行环境，也不保证 DV 动态元数据直通。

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
python tools/package_source.py
```

可设置 `MPV_TEST_EXE` 为 mpv.exe 完整路径，用合成音频执行额外的播放和接播测试。Mac 构建后可执行 `node --test platforms/macos/tests/*.cjs`。提交问题时请移除日志中的地址、令牌、用户名和私人媒体路径。

## 开源许可

Copyright © 2026 MAXR1K3 and Cinema contributors.

Cinema 原创代码采用 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）。分发受该许可约束的修改版时，请按 GPLv3 保留许可声明并提供相应源码。程序不提供任何担保。uosc、thumbfast 等组件保留各自许可，详见 [第三方说明](docs/third-party.md)。

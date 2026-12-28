# 第三方来源与许可

[根目录 GPLv3](../LICENSE) 适用于 Cinema 的原创代码。下列独立组件保留上游条款、版权和文件头。

## 仓库内的上游组件

| 组件 | 来源与许可 | 本项目处理 |
| --- | --- | --- |
| [uosc](https://github.com/tomasklaen/uosc) 5.12.0 | [LGPL 2.1 全文](../platforms/windows/portable_config/scripts/uosc/LICENSE.LGPL) | [修改后的源码](../platforms/windows/portable_config/scripts/uosc) 含时间轴、菜单、玻璃控制栏、着色器选择和连播提示改动，并去掉默认字幕服务密钥。 |
| [thumbfast](https://github.com/po5/thumbfast) | [MPL 2.0](https://mozilla.org/MPL/2.0/) | [源码及原许可头](../platforms/windows/portable_config/scripts/thumbfast.lua) 随项目提供。 |

## 另行安装和可选资源

Windows 增强版将 Cinema 配置器、启动器、窗口与画面识别工具、缓存插件随 ZIP 提供，对应代码在 `platforms/windows/setup` 和 `platforms/windows/native`。用户同意后，配置器从各上游获取所选运行环境。请查看 [第三方条款与来源清单](https://github.com/MAXR1K3/cinema-infuse-mpv/blob/v1.7.0/platforms/windows/setup/TERMS.txt)，以及同目录散列清单。部分着色器权重仅限非商用。请不要二次打包已配置的运行目录。

- 用户主动发起的字幕搜索使用 SubHD、Cinemeta 和 OpenSubtitles 相关服务，下载和使用须符合上游条款。未随程序分发第三方影片或字幕。

- [mpv](https://mpv.io/) 由使用者另行安装。可选的 Get-mpv.cmd 仅在确认后获取 [shinchiro 的固定 Windows 构建](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210)，双重校验后只准备 mpv.exe。配置与 [mpv-config](https://github.com/dyphire/mpv-config) 资源布局兼容。外部字体、第三方 GLSL 着色器和辅助工具由使用者选择性导入。请核对相应资源的条款，尤其是非商业使用限制。
- [DeepGHS 动画识别模型](https://huggingface.co/deepghs/anime_real_cls)、[VapourSynth](https://www.vapoursynth.com/)、[vs-mlrt](https://github.com/AmusementClub/vs-mlrt)、RIFE 模型和 TensorRT 等均为独立依赖。本仓库只提供调用、转换和设置这些组件的代码。
- [Node.js](https://nodejs.org/) 运行时另行获取。macOS 构建程序核对运行时散列并随构建产物保留 Node 许可。Infuse 是 Firecore 的独立产品，通过其 [公开播放接口](https://support.firecore.com/hc/en-us/articles/215090997-API-for-Third-Party-Apps-Services) 调用，需另行安装。
- [TVmaze](https://www.tvmaze.com/api) 的节目数据按该服务的 CC BY-SA 条款使用，界面链接来源。Emby、WebDAV、OMDb、字幕及其他在线服务使用各自的用户凭据和服务条款。
- 宣传片及文档配图使用虚构片库和原创示例画面。各产品名称、商标归相应权利人所有。Cinema 项目独立开发，与上游产品无隶属关系。

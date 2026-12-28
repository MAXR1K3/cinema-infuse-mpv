# NVIDIA TensorRT 自选依赖

安装前请阅读各上游使用条款，只有在接受相关条款后才选择本方案。Cinema 的 GPLv3 不取代外部模型、驱动与运行库的许可。播放器安装包不含这些模型、NVIDIA 二进制文件或引擎。下载地址、版本和 SHA-256 见 [trt-assets.json](trt-assets.json)。

- [NVIDIA TensorRT 10 软件许可](https://docs.nvidia.com/deeplearning/tensorrt/10.x.x/reference/sla.html) 与 [CUDA SDK 许可](https://docs.nvidia.com/cuda/eula/index.html)。使用 [vs-mlrt v15.16 的 Windows TensorRT 包](https://github.com/AmusementClub/vs-mlrt/releases/tag/v15.16)，从两个分卷中只提取经典 TensorRT 10.16 后端及对应 CUDA 13.2、运行库与 Python 适配器。NVIDIA 驱动需自行安装，请参考 [CUDA 兼容性说明](https://docs.nvidia.com/deploy/cuda-compatibility/minor-version-compatibility.html)。
- [vs-mlrt 源码与许可](https://github.com/AmusementClub/vs-mlrt/tree/v15.16) 及 [VapourSynth R76](https://github.com/vapoursynth/vapoursynth/releases/tag/R76)。本后端使用 API 3，不能直接换用移除旧接口的 VapourSynth 版本。
- [RIFE 模型下载源](https://github.com/AmusementClub/vs-mlrt/releases/tag/external-models) 与 [Practical-RIFE 项目及其许可说明](https://github.com/hzwer/Practical-RIFE)。保留原始 4.25 模型，4.25、4.26、4.26 Heavy 另在本机转换为混合精度模型。模型权利以各发布者的条款为准。
- 本机转换的临时依赖来自 PyPI。参阅 [ONNX](https://pypi.org/project/onnx/1.23.0/)、[onnxconverter-common](https://pypi.org/project/onnxconverter-common/1.16.0/)、[NumPy](https://pypi.org/project/numpy/2.3.5/)、[protobuf](https://pypi.org/project/protobuf/6.33.5/)、[typing-extensions](https://pypi.org/project/typing-extensions/4.15.0/)、[ml-dtypes](https://pypi.org/project/ml-dtypes/0.5.4/) 和 [packaging](https://pypi.org/project/packaging/25.0/) 的项目页及各自许可。
- [Python 许可](https://docs.python.org/3.13/license.html) 和 [Microsoft Visual C++ 运行库说明](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist)。所需的运行库仅部署到播放器目录，不改系统 Python、显卡驱动或其他播放器。

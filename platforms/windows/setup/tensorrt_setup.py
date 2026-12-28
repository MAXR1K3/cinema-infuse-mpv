"""Install the optional TRT backend in an isolated Cinema player staging tree.

The caller supplies 64-bit embedded CPython 3.13 and VapourSynth R76, and
fetch(url, sha256) returns a local verified asset. Never install to the system.
"""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
LOCK = json.loads((HERE / 'trt-assets.json').read_text(encoding='utf-8-sig'))
# Select only the classic TensorRT plugin. In particular, do not install the
# unrelated CPU, TensorRT-RTX, OpenVINO, NCNN, ORT plugins or bundled models.
CUDA_FILES = (
    'cudart64_13.dll', 'msvcp140.dll', 'nvinfer_10.dll',
    'nvinfer_builder_resource_ptx_10.dll',
    *('nvinfer_builder_resource_sm' + sm + '_10.dll'
      for sm in ('75', '80', '86', '89', '90', '100', '120')),
    'nvinfer_dispatch_10.dll', 'nvinfer_lean_10.dll', 'nvinfer_plugin_10.dll',
    'nvinfer_vc_plugin_10.dll', 'nvonnxparser_10.dll', 'nvrtc-builtins64_132.dll',
    'nvrtc64_130_0.dll', 'trtexec.exe', 'vcruntime140.dll', 'vcruntime140_1.dll',
)
MIXED = {
    '4.25': '6f1519a4b22a27fb64c1856f52600c37e75dac5173f6ac6e8d107b7b18f9144b',
    '4.26': '189ea67caf24d0fbec8b99783161f8216f8064132c17d3edbc22bb50aa31094c',
    '4.26.heavy': '784918db6f2a64791ba10a0dfae7df34da2db9b2656a6339109b5bbcea99b768',
}


def _get(item, fetch):
    path = Path(fetch(item['url'], item['sha256'])).resolve()
    if path.stat().st_size != item['bytes']:
        raise ValueError('下载大小不符 ' + item['name'])
    return path


def _check(path, digest):
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
            raise ValueError('模型文件校验失败 ' + path.name)


def _run(args, root, phase, timeout=600):
    env = os.environ.copy()
    env['VSSCRIPT_PATH'] = str(root / 'Lib/site-packages/vapoursynth/vsscript.dll')
    # Never resolve a DLL from a different installed Python / CUDA toolkit.
    env['PATH'] = os.pathsep.join(map(str, (root, Path(env['VSSCRIPT_PATH']).parent,
                                           Path(os.environ['SystemRoot']) / 'System32', os.environ['SystemRoot'])))
    job = subprocess.run(args, cwd=root, env=env, capture_output=True,
                         creationflags=subprocess.CREATE_NO_WINDOW, timeout=timeout)
    if job.returncode:
        # Keep server URLs, environment variables and user paths out of reports.
        raise RuntimeError(f'{phase}失败，进程返回 {job.returncode}')
    return job.stdout.decode('utf-8', 'replace').strip()


def _unpack(archive, dest, files, root):
    tar = Path(os.environ['SystemRoot']) / 'System32/tar.exe'
    names = list(files)
    dest.mkdir(parents=True, exist_ok=True)
    _run([tar, '-xf', archive, '-C', dest, *names], root, '解压 TensorRT 或 RIFE', 1200)
    for name in names:
        file = dest / name
        if not file.is_file() or file.is_symlink() or not file.resolve().is_relative_to(dest.resolve()):
            raise ValueError('解压文件不完整 ' + name)


def _runtime(root, folder, site, fetch, log):
    log('获取 vs-mlrt 15.16 与 TensorRT 10.16，共两个分卷')
    assets = [_get(i, fetch) for i in LOCK['runtime']]
    archive = folder / 'vsmlrt.7z'
    with archive.open('xb') as merged:
        for path in assets:
            with path.open('rb') as src:
                shutil.copyfileobj(src, merged, 4 * 1024 * 1024)
    log('解压 CUDA 与 TensorRT，视磁盘和处理器速度可能需要数分钟')
    plugins = site / 'vapoursynth/plugins'
    _unpack(archive, plugins, ['vsmlrt.py', 'vstrt.dll', *('vsmlrt-cuda/' + f for f in CUDA_FILES)], root)
    archive.unlink()
    (plugins / 'vsmlrt.py').replace(site / 'vsmlrt.py')
    for name in ('msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'):
        if not (root / name).exists():
            shutil.copyfile(plugins / 'vsmlrt-cuda' / name, root / name)
    probe = """
from pathlib import Path
import vapoursynth as vs, vsmlrt, sys
lib = Path(sys.executable).parent / 'Lib/site-packages'
v = vs.core.trt.Version()
if (str(vs.__version__) != 'R76' or vsmlrt.__version__ != '3.22.38'
    or int(v['tensorrt_version']) != 101600
    or Path(v['path'].decode()).resolve() != (lib / 'vapoursynth/plugins/vstrt.dll').resolve()
    or Path(vsmlrt.__file__).resolve() != (lib / 'vsmlrt.py').resolve()):
    sys.exit(3)
print(vs.core.trt.DeviceProperties(0)['name'].decode())
"""
    device = _run([root / 'python.exe', '-I', '-B', '-X', 'utf8', '-c', probe],
                  root, '验证本地 TensorRT、显卡驱动及 VapourSynth R76', 60)
    if not device:
        raise RuntimeError('TensorRT 未检测到可用显卡')
    log('TensorRT 已识别 ' + device.splitlines()[-1])


def _models(root, folder, site, fetch, log):
    log('下载并核对 RIFE 4.25、4.26、4.26 Heavy 三个源模型')
    for item in LOCK['models']:
        src = _get(item, fetch)
        member = 'rife_v2/' + Path(item['name']).stem + '.onnx'
        _unpack(src, folder, [member], root)
        _check(folder / member, item['onnx_sha256'])
    # HDR 1152p uses vsmlrt.RIFE(_implementation=2) with the original 4.25
    # FP32 weights. All other profiles use the converted models below.
    original = site / 'vapoursynth/plugins/models/rife_v2'
    original.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(folder / 'rife_v2/rife_v4.25.onnx', original / 'rife_v4.25.onnx')

    log('准备私有 ONNX 转换工具，完成后会清理临时文件')
    deps = folder / 'deps'
    for item in LOCK['wheels']:
        with zipfile.ZipFile(_get(item, fetch)) as wheel:
            for info in wheel.infolist():
                name = info.filename
                if '/test/' in name or name.endswith(('.pdb', '.h', '.hpp')):
                    continue
                if '\\' in name or ':' in name or name.startswith('/') or '..' in name.split('/'):
                    raise ValueError('无效的 wheel 路径')
                wheel.extract(info, deps)
    log('在本机转换 RIFE 混合精度模型，保留 FP32 坐标和采样节点')
    runner = ("import sys,runpy;sys.path.insert(0,sys.argv.pop(1));sys.argv.pop(0);"
              "runpy.run_path(sys.argv[0],run_name='__main__')")
    _run([root / 'python.exe', '-I', '-B', '-X', 'utf8', '-c', runner, deps,
          HERE.parent / 'prepare-rife.py', folder / 'rife_v2', root], root, '转换 RIFE 模型')
    for model, digest in MIXED.items():
        _check(root / 'portable_config/rife/sdr_trt_models' / ('rife_' + model + '_mixed.onnx'), digest)
    (root / 'portable_config/rife/trt_cache/sdr').mkdir(parents=True, exist_ok=True)


def install(root, fetch, log):
    """Populate only a new staging tree. Activation and GPU warm-up belong to the launcher."""
    root = Path(root).resolve()
    site = root / 'Lib/site-packages'
    if not (site / 'vapoursynth-76.dist-info').is_dir() or not (root / 'python313.dll').is_file():
        raise RuntimeError('TensorRT 需要独立的 Python 3.13 与 VapourSynth R76')
    if not (root / 'portable_config/rife/cinema_pool.vpy').is_file():
        raise RuntimeError('缺少 Cinema 补帧脚本')
    with tempfile.TemporaryDirectory(prefix='.trt-', dir=root) as temp:
        folder = Path(temp)
        _runtime(root, folder, site, fetch, log)
        _models(root, folder, site, fetch, log)
    log('TensorRT 与三套 RIFE 混合精度模型已校验通过')

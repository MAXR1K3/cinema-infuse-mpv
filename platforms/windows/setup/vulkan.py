"""Install the optional upstream RIFE ncnn Vulkan backend into a private staging tree."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
PROJECT = 'styler00dollar/VapourSynth-RIFE-ncnn-Vulkan'
VERSION = 'r9_mod_v33'
PLUGIN = '36a25b471be88e6f915320c818022dc8657dd9beac22a8c3158bd7f4260cc410'
# Pairs of SHA-256 digests for flownet.param and flownet.bin, in that order.
MODELS = {
    'rife-v4.25_ensembleFalse': (
        '6ba231fb00e4ae82b120f938d9b2df91db32fbf322bd110f29450efaf61848d6',
        '10de487a095e61cb2971c39e3b5e17005a70fba6201c77fb96e063f4423b583f'),
    'rife-v4.26_ensembleFalse': (
        '79f16c28903f93f8308f0c4c947f8c7e0c17d99a57b85473e5f298dd578d137b',
        '94d58e30b75d7c7609cfa6f3bdad524deddd14f5f75e85c36d2f827ef5c64731'),
    'rife-v4.26-large_ensembleFalse': (
        '5b26d92a5d67f95f8d95dc2d3360c30ec4576128dc7505a5475127a022234e86',
        '6b2606352ff5c7da1c0affcea3a572e651c02ead1d2514b9670f1d67769cbdd2')
}


def _copy(fetch, url, expected, target):
    raw = Path(fetch(url, expected))
    if hashlib.sha256(raw.read_bytes()).hexdigest() != expected:
        raise ValueError(f'Unexpected SHA-256 for {target.name}')
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(raw, target)


def _probe(root, mode):
    # A missing driver, a device error or a failed model must not crash the installer.
    return subprocess.run(
        [str(root / 'python.exe'), '-I', '-B', str(HERE / 'vulkan_probe.py'), str(mode)],
        cwd=root, stdin=subprocess.DEVNULL, capture_output=True,
        encoding='utf-8', errors='replace', timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)


def _rank(name):
    if re.search(r'GeForce|Quadro|Radeon.*\b(?:RX|PRO)\b|Arc.*\b[AB]\d{3}', name, re.I):
        return 2
    if re.search(r'Intel.*(?:UHD|Iris)|Radeon(?:\(TM\))? Graphics', name, re.I):
        return 0
    return 1


def install(root, fetch, log):
    """Use only the staged Python + VS R82. Publish the backend marker after inference succeeds."""
    root = Path(root).resolve()
    plugin = root / 'Lib/site-packages/vapoursynth/plugins/rife.dll'
    dest = root / 'portable_config/rife/vulkan'
    marker = dest / 'runtime.json'
    if marker.exists():
        raise FileExistsError('Vulkan setup requires a fresh staging directory')
    log('获取 RIFE Vulkan 插件和三组模型')
    _copy(fetch, f'https://github.com/{PROJECT}/releases/download/{VERSION}/librife_windows_x86-64.dll',
          PLUGIN, plugin)
    for model, digests in MODELS.items():
        for name, digest in zip(('flownet.param', 'flownet.bin'), digests):
            _copy(fetch, f'https://raw.githubusercontent.com/{PROJECT}/{VERSION}/models/{model}/{name}',
                  digest, dest / 'models' / model / name)
    for name in ('interpolate.vpy', 'vulkan_path.py'):
        shutil.copyfile(HERE / 'vulkan-rife' / name, dest / name)
    log('检查 Vulkan 驱动与可用设备')
    devices = _probe(root, 'list')
    if devices.returncode or 'RIFE_OK' not in devices.stdout:
        raise RuntimeError('Vulkan 设备初始化失败，请检查显卡驱动及 Visual C++ 运行库')
    # NCNN's own index, never a DXGI/CUDA ordinal. Builds without queue logs use its default.
    found = {int(i): name for i, name in re.findall(r'(?m)^\[(\d+) ([^\]\r\n]{1,160})\]\s+queueC=', devices.stderr)}
    if not found:
        found = {-1: 'Vulkan default'}
    results = []
    for index in sorted(found, key=lambda i: _rank(found[i]), reverse=True):
        if results and _rank(found[index]) < max(x['rank'] for x in results):
            break
        log('实测 Vulkan 补帧 · ' + found[index])
        try:
            proc = _probe(root, index)
            if proc.returncode:
                log('设备未通过模型试运行 · ' + found[index])
                continue
            result = json.loads(proc.stdout.strip().splitlines()[-1])
            results.append(dict(result, backend='vulkan', rank=_rank(found[index]),
                                deviceId=index, device=found[index]))
        except (subprocess.TimeoutExpired, ValueError, IndexError):
            log('设备未返回有效结果 · ' + found[index])
    if not results:
        raise RuntimeError('Vulkan 未通过实际补帧测试，请检查驱动及安装路径')
    best = max(results, key=lambda result: (result['height'], result['ai_fps']))
    del best['rank']
    marker.write_text(json.dumps(best, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    log(f"Vulkan · {best['device']} · {best['height']}p · {best['ai_fps']} AI fps")
    return best

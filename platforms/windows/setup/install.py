"""Build, validate, then promote an app-local Cinema runtime. Windows x64 only."""
from pathlib import Path
import contextlib
import hashlib
import io
import json
import os
import re
import shutil
import subprocess as sp
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
import zipfile

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1]
CACHE = BASE / '.cinema-cache'
RUNTIME = BASE / 'CinemaRuntime'
SYSTEM = Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'System32'
PYTHON = '76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0'
MPV = '96339a3869bdbaeb4dde87bd38bada73dfdd7ac36a9b8b3139a27d947e5dc1f0'
VERSIONS = {
    'trt': (76, 'db41537f3eb3f92fe1ff92ae59b4728129199e2afe3ba3b93d8527b46a7ba30c'),
    'vulkan': (82, 'f97ea50c4c9f778eeac4bc4e3e43f86fb3b71787371d06e584e0c47f396874ca')
}
LOCKS = [threading.Lock() for _ in range(32)]


def log(line):
    print(str(line), flush=True)


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def fetch(url, sha256):
    host = urllib.parse.urlsplit(url)
    if host.scheme != 'https' or host.username or not re.fullmatch('[a-f0-9]{64}', sha256):
        raise ValueError('下载清单有误')
    dest = CACHE / sha256
    with LOCKS[int(sha256[:2], 16) % len(LOCKS)]:
        if dest.is_symlink() or dest.is_junction():
            raise ValueError('缓存目录中不允许使用链接')
        if dest.is_file() and digest(dest) == sha256:
            return dest
        part = CACHE / (sha256 + '.part')
        if part.is_symlink() or part.is_junction():
            raise ValueError('缓存文件不得是链接')
        command = [SYSTEM/'curl.exe', '-q', '--silent', '--show-error', '--fail', '--location',
                   '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '8',
                   '--connect-timeout', '20', '--max-time', '3600', '--retry', '2']
        for attempt in range(2):
            # Resume interrupted model downloads, but restart if ranges are unsupported.
            resume = ['--continue-at', '-'] if part.is_file() and part.stat().st_size and not attempt else []
            proc = sp.Popen([*command, *resume, '--output', part, url], stdout=sp.DEVNULL,
                            stderr=sp.DEVNULL, creationflags=sp.CREATE_NO_WINDOW)
            try:
                while proc.poll() is None:
                    try:
                        proc.wait(timeout=5)
                    except sp.TimeoutExpired:
                        if part.exists() and part.stat().st_size > 32*1024**2:
                            log('下载中 · %s · %.1f MB' % (Path(host.path).name[:60], part.stat().st_size/1024**2))
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
            if proc.returncode:
                if resume and proc.returncode in (22, 33, 36):
                    part.unlink(missing_ok=True)
                    continue
                raise RuntimeError(f'{host.hostname} 下载失败（curl {proc.returncode}），可重新运行续传')
            if digest(part) == sha256:
                os.replace(part, dest)
                return dest
            part.unlink(missing_ok=True)
        raise ValueError(f'{host.hostname} 文件校验失败，拒绝使用')


def extract(z, directory):
    for entry in z.infolist():
        name = entry.filename
        if entry.is_dir() or name.endswith(('.pdb','.h','.pyi')) or '/include/' in name:
            continue
        if '\\' in name or name.startswith('/') or ':' in name or '..' in name.split('/'):
            raise ValueError('压缩包路径无效')
        z.extract(entry, directory)


def put_base(root, mode):
    plan = json.loads((HERE/'package.json').read_text('utf-8'))
    for src, entry in plan['files'].items():
        name, expected = entry
        if name.endswith('CinemaCache.dll') and mode != 'trt':
            continue
        initial = BASE / src
        target = root / name
        if not initial.resolve().is_relative_to(BASE) or not target.resolve().is_relative_to(root):
            raise ValueError('安装路径无效')
        if not initial.is_file() or digest(initial) != expected:
            raise ValueError('基础组件有改动。请在干净的解压目录重试 · '+src)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(initial, target)
    cfg = root/'portable_config'
    for name in ('cache/watch_later', 'files/screen', 'rife/preferences', 'rife/trt_cache/sdr', 'cinema-tools'):
        (cfg/name).mkdir(parents=True, exist_ok=True)
    for existing in (RUNTIME, BASE):
        local = existing/'portable_config/cinema.local.conf'
        if local.is_file() and local.resolve().is_relative_to(existing) and local.stat().st_size < 262144:
            shutil.copyfile(local, cfg/'cinema.local.conf')
            break
    if not (cfg/'cinema.local.conf').exists():
        (cfg/'cinema.local.conf').write_text('# Cinema Player\n','utf-8')
    mpv = BASE/'mpv.exe'
    if mpv.is_file() and digest(mpv)==MPV:
        shutil.copyfile(mpv, root/'mpv.exe')
    else:
        asset = fetch('https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-x86_64-20261210-git-afd386480c.7z',
                      'f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a')
        sp.run([SYSTEM/'tar.exe', '-xf', asset, '-C', root, 'mpv.exe'], check=True, timeout=100,
               creationflags=sp.CREATE_NO_WINDOW, capture_output=True)
    if digest(root/'mpv.exe') != MPV:
        raise RuntimeError('mpv 内核校验失败')
    with zipfile.ZipFile(fetch('https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip', PYTHON)) as pack:
        extract(pack, root)
    site = root/'Lib/site-packages'
    site.mkdir(parents=True, exist_ok=True)
    (root/'python313._pth').write_text('python313.zip\n.\nLib/site-packages\n','ascii')
    if mode in VERSIONS:
        version, sha = VERSIONS[mode]
        log(f'[16%] 准备独立 VapourSynth R{version}')
        address=f'https://github.com/vapoursynth/vapoursynth/releases/download/R{version}/VapourSynth64-Portable-R{version}.zip'
        with zipfile.ZipFile(fetch(address,sha)) as bundle:
            with zipfile.ZipFile(io.BytesIO(bundle.read(f'wheel/vapoursynth-{version}-cp312-abi3-win_amd64.whl'))) as wheel:
                extract(wheel, site)


def environment(root):
    env = {k:v for k,v in os.environ.items() if not k.startswith(('PYTHON', 'MPV_', 'CINEMA_', 'VS', 'CUDA_'))}
    vs = root/'Lib/site-packages/vapoursynth'
    env.update(PYTHONHOME=str(root), PYTHONNOUSERSITE='1', PYTHONUTF8='1', PYTHONDONTWRITEBYTECODE='1',
               VSSCRIPT_PATH=str(vs/'vsscript.dll'), PATH=os.pathsep.join(map(str,(
                   root, vs, vs/'plugins/vsmlrt-cuda', SYSTEM, SYSTEM.parent))))
    return env


def smoke(root, mode):
    # Exercise mpv and its actual filter, outside the UI process, using generated frames only.
    log('[87%] 验证播放器与实际出帧' + (' · 首次构建 1080p 引擎需要数分钟' if mode=='trt' else ''))
    with tempfile.TemporaryDirectory(dir=root,prefix='test-') as name:
        work = Path(name)
        args=[root/'mpv.exe','--no-terminal','--log-file=report.log','--vo=null','--ao=null',
              '--profile=cinema-external','--no-audio','--frames=16','--hwdec=no',
              '--script='+str(HERE/'check-output.lua')]
        if mode=='vulkan':
            args+=['--vf=vapoursynth=~~/rife/vulkan/interpolate.vpy:user-data=4.26:concurrent-frames=2']
        elif mode=='trt':
            args+=['--vf=vapoursynth=~~/rife/rife_426.vpy:concurrent-frames=2']
        args+=['--','av://lavfi:testsrc2=s=640x360:r=24:d=3']
        proc=sp.run(args, cwd=work, env=environment(root), timeout=900 if mode=='trt' else 70,
                    capture_output=True, creationflags=sp.CREATE_NO_WINDOW)
        text=(work/'report.log').read_text('utf-8',errors='replace') if (work/'report.log').exists() else ''
        match=re.findall(r'CINEMA_OUTPUT\s+(\d+(?:\.\d+)?)', text)
        goal=24 if mode=='shaders' else 48
        if proc.returncode or 'stack traceback' in text or not any(abs(float(v)-goal)<.25 for v in match):
            with contextlib.suppress(OSError):
                (CACHE/('diagnostic-'+mode+'.log')).write_text(text[-90000:],encoding='utf-8')
            raise RuntimeError(f'{mode} 实际输出未达到 {goal} fps，已保留本机诊断日志')
        log(f'[94%] 24 fps → {goal} fps · 实际输出验证通过')


def validate(runtime):
    if not runtime.exists():
        return None
    if runtime.is_symlink() or runtime.is_junction() or not (runtime/'cinema-ready.json').is_file():
        raise RuntimeError('已有同名运行目录，请改用新解压的文件夹')
    info=json.loads((runtime/'cinema-ready.json').read_text('utf-8'))
    if info.get('app')!='Cinema Player':
        raise RuntimeError('目录未通过 Cinema 标识校验')
    return info


def promote(stage):
    backup=None
    if RUNTIME.exists():
        validate(RUNTIME)
        # Keep the whole old installation, including custom scripts and local media history.
        for suffix in ('files','cache/watch_later','rife/preferences'):
            source=RUNTIME/'portable_config'/suffix
            dest=stage/'portable_config'/suffix
            if source.is_dir():
                for p in source.rglob('*'):
                    rel=p.relative_to(source)
                    if (p.is_file() and p.resolve().is_relative_to(RUNTIME) and p.stat().st_size < 64*1024**2
                            and (suffix!='files' or rel.as_posix()=='watch_history.jsonl')):
                        (dest/rel).parent.mkdir(exist_ok=True,parents=True)
                        shutil.copyfile(p,dest/rel)
        backup=BASE/('CinemaRuntime.backup-'+time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:4])
        RUNTIME.rename(backup)
    try:
        stage.rename(RUNTIME)
    except Exception:
        if backup is not None:
            backup.rename(RUNTIME)
        raise
    if backup is not None:
        log('原有环境完整保留在 '+backup.name)


def configure(requested):
    import shaders
    modes={'trt':['trt','vulkan','shaders'],'vulkan':['vulkan','shaders'],'shaders':['shaders']}[requested]
    current=validate(RUNTIME)
    if current and current.get('mode')==requested and not current.get('partial'):
        try:
            if current.get('package')!=digest(HERE/'package.json'):
                raise ValueError('发现新版本')
            log('[10%] 复核现有安装，完整时无需重复下载')
            for name,sha in current['hashes'].items():
                file=RUNTIME/name
                if not file.resolve().is_relative_to(RUNTIME) or digest(file)!=sha:
                    raise ValueError('组件校验失败')
            smoke(RUNTIME,requested)
            log('[100%] 已确认当前配置可用，无需重装')
            return 0
        except Exception:
            log('环境有变化，将在独立目录重新验证')
    for mode in modes:
        if shutil.disk_usage(BASE).free < {'trt':11,'vulkan':.8,'shaders':.5}[mode]*1024**3:
            log('剩余空间不足 · 跳过 '+mode)
            continue
        stage=Path(tempfile.mkdtemp(dir=BASE,prefix='.setup-'))
        try:
            log('[8%] 准备播放器 · '+mode.upper())
            put_base(stage,mode)
            log('[24%] 导入画质资源并检测 Windows ML')
            assets=shaders.install(stage,fetch,log,noncommercial=True,vision=True)
            log(f"[37%] 可用着色器预设 {len(assets['profiles'])} 个 · 视觉识别 "+('已验证' if assets['vision'] else '未启用'))
            if not assets['vision']:
                (stage/'portable_config/cinema-tools/CinemaVision.onnx').unlink(missing_ok=True)
            details={}
            if mode=='trt':
                import tensorrt_setup
                tensorrt_setup.install(stage,fetch,log)
            if mode=='vulkan':
                import vulkan
                details=vulkan.install(stage,fetch,log)
                if details.get('ai_fps',0)<28.8:
                    log('Vulkan 性能不足以稳定补帧，保留原始帧率')
            smoke(stage,mode)
            partial=bool(mode!=requested or assets['failed'] or not assets['vision'] or
                         (mode=='vulkan' and details.get('ai_fps',0)<28.8))
            if current and (mode!=requested or not assets['profiles']):
                log('新方案未能完整验证，已保留现有配置')
                return 2
            hashes={p.relative_to(stage).as_posix():digest(p) for p in stage.rglob('*') if p.is_file()
                    and p.name!='cinema.local.conf' and not set(p.parts).intersection({'files','cache','trt_cache','preferences','__pycache__'})}
            report={'app':'Cinema Player','mode':mode,'requested':requested,'partial':partial,'details':details,
                    'vision':assets['vision'],'profiles':assets['profiles'],'hashes':hashes,'package':digest(HERE/'package.json')}
            (stage/'cinema-ready.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
            promote(stage)
            log('[100%] 已启用 '+mode.upper()+(' · 播放时按 Ctrl+Alt+9 启用智能补帧' if mode!='shaders' else ' · 保留原帧率'))
            return 2 if partial else 0
        except Exception as exc:
            log(f'{mode} 未通过 · {str(exc)[:240]}')
            if mode==modes[-1]:
                return 1
            log('正在尝试兼容方案')
        finally:
            if stage.exists() and stage.parent==BASE and stage.name.startswith('.setup-'):
                shutil.rmtree(stage,ignore_errors=True)
    return 1


if __name__=='__main__':
    try:
        if not (BASE/'Cinema-Setup.exe').exists() or CACHE.is_symlink() or CACHE.is_junction():
            raise RuntimeError('请从独立播放器 ZIP 的根目录运行配置器')
        sys.exit(configure(sys.argv[1]))
    except Exception as exc:
        log('未更改目标安装 · '+str(exc)[:220])
        sys.exit(1)

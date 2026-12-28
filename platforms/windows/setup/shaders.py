"""Provision a staged Cinema Player. Runtime dependencies are Python's stdlib only.

The installer obtains pinned, unmodified resources directly from upstream.
Licenses are recorded in shaders.json and preserved in the GLSL files. The
Sirosky and AnimeJaNai resources are for noncommercial use only.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from tempfile import NamedTemporaryFile

HERE = Path(__file__).resolve().parent
TEMPLATES = HERE.parent / 'templates'
if not (TEMPLATES / 'mpv.conf').is_file():
    TEMPLATES = HERE.parent / 'portable_config'
REFERENCES = re.compile(r'~~/(shaders/[a-zA-Z0-9_./-]+\.glsl)')
MODEL = 'cinema-tools/CinemaVision.onnx'
NONCOMMERCIAL = {'ArtCNN', 'AnimeJaNai'}


def adapt(data):
    """Match artcnn.cjs for the two pinned models, including its rounding point."""
    blocks = data.decode('utf-8').replace('\r\n', '\n').split('//!DESC ')
    if len(blocks) != 51 or '(Conv2D-6)' not in blocks[49]:
        raise ValueError('Unexpected ArtCNN layout')
    # D3D11 cannot bind all 16 input textures in the final convolution. Add
    # each residual in the preceding layer before saving it instead.
    for i in range(8):
        block = blocks[41 + i]
        save = f'//!SAVE conv2d_5_{i}'
        if block.count(save) != 1 or block.count('return result;') != 1:
            raise ValueError('Unexpected ArtCNN stage')
        block = block.replace(save, f'//!BIND conv2d_{i}\n{save}')
        blocks[41 + i] = block.replace('return result;', f'return result + conv2d_{i}_texOff(vec2(0, 0));')
    blocks[49], bindings = re.subn(r'//!BIND conv2d_[0-7]\n', '', blocks[49])
    blocks[49], additions = re.subn(
        r'\((conv2d_5_([0-7])_texOff\(vec2\((-?\d, -?\d)\)\)) \+ conv2d_\2_texOff\(vec2\(\3\)\)\)',
        r'\1', blocks[49])
    if (bindings, additions) != (8, 72) or any(b.count('//!BIND ') > 10 for b in blocks):
        raise ValueError('Unexpected ArtCNN shader bindings')
    result = ('// Cinema 1.5.6 D3D11 adaptation. Residual addition moved to Conv2D-5 before storage.\n'
              '// Original weights, bias, input offsets, activation functions and scale gate retained.\n'
              + '//!DESC '.join(blocks))
    return result.encode('utf-8')


def _target(base, name):
    """Only allow children of the staging root, never junctions or symlinks."""
    dest = base
    for part in name.split('/'):
        if part in ('', '.', '..') or not re.fullmatch(r'[\w.-]+', part):
            raise ValueError('Invalid shader path')
        dest = dest / part
        if dest.is_symlink() or dest.is_junction():
            raise ValueError('Link in shader path')
    return dest


def _write(dest, data):
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = NamedTemporaryFile(dir=dest.parent, delete=False)
    path = Path(temp.name)
    try:
        with temp:
            temp.write(data)
        path.replace(dest)
    finally:
        path.unlink(missing_ok=True)


def _probe(exe):
    # Exercise WinML out of process on a synthetic 192x192 checkerboard.
    # No user frames are needed to check the model and CPU execution provider.
    sample = bytes(42 + 31 * ((i // 576 + i // 3) % 2) for i in range(192 * 192 * 3))
    try:
        probe = subprocess.run([str(exe.resolve())], input=sample, cwd=exe.parent,
                               capture_output=True, timeout=15,
                               creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return probe.returncode == 0 and 0 <= float(probe.stdout.strip()) <= 1
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False


def _prepare(root, name, entry, fetch):
    dest = _target(root, MODEL if name == 'vision' else name)
    expected = entry.get('adapted_sha256', entry['sha256'])
    if dest.is_file() and sha256(dest.read_bytes()).hexdigest() == expected:
        return
    raw = Path(fetch(entry['url'], entry['sha256']))
    if raw.stat().st_size != entry['bytes']:
        raise ValueError('Unexpected download size')
    data = raw.read_bytes()
    if sha256(data).hexdigest() != entry['sha256']:
        raise ValueError('Corrupt download')
    if 'adapted_sha256' in entry:
        data = adapt(data)
        # Compare the entire generated file against the audited JS result,
        # including every weight, bias, texture offset and license notice.
        if sha256(data).hexdigest() != expected:
            raise ValueError('ArtCNN output mismatch')
    _write(dest, data)


def _menus(root, config, keys, available):
    """Do not offer a partially installed preset or a key binding to a missing file."""
    profiles, blocks = [], []
    for block in re.split(r'(?m)(?=^\[)', config):
        files = REFERENCES.findall(block)
        if not files:
            blocks.append(block)
        elif all(name in available for name in files):
            profiles.append(block[1:block.index(']')])
            blocks.append(block)
    rows = []
    for line in keys.split('\n'):
        profile = re.search(r'\bapply-profile\s+([^\s;]+)', line)
        if profile and profile[1] not in profiles:
            continue
        if all(name in available for name in REFERENCES.findall(line)):
            rows.append(line)
    _write(_target(root, 'mpv.conf'), ''.join(blocks).encode('utf-8'))
    _write(_target(root, 'input.conf'), '\n'.join(rows).encode('utf-8'))
    return profiles


def install(root: Path, fetch, log, *, noncommercial=True, vision=True):
    """Run after user consent. Individual download failures leave other modes usable."""
    dest = _target(Path(root), 'portable_config')
    config, keys = ((TEMPLATES / f).read_text('utf-8-sig') for f in ('mpv.conf', 'input.conf'))
    files = json.loads((HERE / 'shaders.json').read_text('utf-8-sig'))['files']
    requested = set(REFERENCES.findall(config + '\n' + keys)) | {'vision'}
    if requested != set(files):
        raise ValueError('着色器清单与播放器模板不匹配，请重新解压同一版本的完整播放器包。')
    skipped = {name for name, f in files.items() if not noncommercial and f['terms'] in NONCOMMERCIAL}
    if not vision:
        skipped.add('vision')
    selected = requested - skipped
    ok, failed = set(), []
    log('正在校验并准备着色器' + ('和本地画面识别模型' if vision else '') + f'，共 {len(selected)} 项')
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(_prepare, dest, n, files[n], fetch): n for n in sorted(selected)}
        for job in as_completed(jobs):
            name = jobs[job]
            try:
                job.result()
            except Exception as exc:
                # The downloader may report redirects containing signed query values.
                failed.append(name)
                label = '动画识别模型' if name == 'vision' else Path(name).name
                log(f'{label} 未能准备，已跳过 ({type(exc).__name__})')
            else:
                ok.add(name)
    profiles = _menus(dest, config, keys, ok)
    model = 'vision' in ok
    ready = False
    if model:
        exe = _target(dest, 'cinema-tools/CinemaVision.exe')
        ready = exe.is_file() and _probe(exe)
        if not ready:
            # Only the staged copy is removed. Keep the verified download
            # in the installer's cache for another attempt on this machine.
            _target(dest, MODEL).unlink(missing_ok=True)
            failed.append('vision')
            model = False
            log('WinML 推理自检未通过，已停用画面识别。')
        else:
            log('本地画面识别自检通过。')
    count = len(ok - {'vision'})
    log(f'已配置 {count} 个着色器，{len(profiles)} 个完整预设。')
    if not ready:
        log('画面类型使用媒体标签和片源信息判断。')
    return {'shaders': count, 'profiles': profiles, 'vision': ready, 'model': model,
            'failed': sorted(failed), 'skipped': sorted(skipped)}

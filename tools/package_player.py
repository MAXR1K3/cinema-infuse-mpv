"""Build the portable Windows player from reviewed inputs only. No runtime download."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
import zipfile

from audit_publication import ROOT, check

WINDOWS = ROOT / 'platforms/windows'
VERSION = json.loads((ROOT / 'package.json').read_text('utf-8'))['version']
EXTRAS = ('artcnn.cjs', 'configure.cjs', 'prepare-rife.py',
          'native/build.cmd', 'native/CinemaCache.cpp', 'native/CinemaVision.cpp',
          'native/CinemaWindow.cs')
DIRS = ('cache/watch_later', 'files/screen', 'rife/preferences', 'rife/trt_cache/sdr', 'cinema-tools')


def encode(name, data):
    text = data.decode('utf-8-sig').replace('\r\n', '\n')
    if name.endswith(('.cmd', '.txt')):
        text = text.replace('\n', '\r\n')
    return text.encode('utf-8-sig' if name.endswith('.txt') else 'utf-8')


def build():
    if not re.fullmatch(r'\d+\.\d+\.\d+', VERSION):
        raise SystemExit('Invalid package version')
    approved = set(check())
    base = 'Cinema-Player-' + VERSION
    output = ROOT / 'dist' / (base + '-Windows-x64.zip')
    output.parent.mkdir(exist_ok=True)
    entries = {}
    with tempfile.TemporaryDirectory(prefix='cinema-player-') as tmp:
        stage = Path(tmp)
        # Filter BEFORE running the configurator. Untracked sources, local extras,
        # previous watch states and the library launcher never enter this directory.
        for path in approved:
            if not path.is_relative_to(WINDOWS):
                continue
            rel = path.relative_to(WINDOWS).as_posix()
            if rel.startswith('portable_config/') or rel in ('configure.cjs', 'artcnn.cjs'):
                dest = stage / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, dest)
        profile = stage / 'export'
        subprocess.run(['node', str(stage / 'configure.cjs'), '--config-dir', str(profile)],
                       check=True, stdout=subprocess.DEVNULL)
        for src in profile.rglob('*'):
            if src.is_file():
                name = 'portable_config/' + src.relative_to(profile).as_posix()
                entries[name] = encode(name, src.read_bytes())
        for directory in DIRS:
            entries['portable_config/' + directory + '/'] = b''
    documents = {'LICENSE': ROOT / 'LICENSE', 'Get-mpv.cmd': WINDOWS / 'Get-mpv.cmd',
                 'START-HERE.txt': WINDOWS / 'START-HERE.txt',
                 'Tuning/README.md': WINDOWS / 'README.md',
                 'THIRD-PARTY.md': ROOT / 'docs/third-party.md'}
    for rel in EXTRAS:
        documents['Tuning/' + rel] = WINDOWS / rel
    for name in ('mpv.conf', 'input.conf'):
        documents['Tuning/templates/' + name] = WINDOWS / 'portable_config' / name
    for name, src in documents.items():
        if src not in approved:
            raise SystemExit('Missing audited file: ' + name)
        data = src.read_bytes()
        if name == 'THIRD-PARTY.md':
            data = data.replace(b'../platforms/windows/portable_config/', b'portable_config/').replace(b'../LICENSE', b'LICENSE')
        if name == 'Tuning/README.md':
            data = data.replace(b'(portable_config/', b'(../portable_config/').replace(b'(START-HERE.txt)', b'(../START-HERE.txt)')
        entries[name] = encode(name, data)
    required = ('mpv.conf', 'input.conf', 'cinema.local.conf', 'scripts/uosc/main.lua',
                'scripts/uosc/LICENSE.LGPL', 'scripts/uosc/lib/cinema_icons.lua',
                'scripts/rife_selector.lua', 'scripts/thumbfast.lua')
    for item in required:
        if 'portable_config/' + item not in entries:
            raise SystemExit('Missing player component: ' + item)
    for name, data in entries.items():
        if name.startswith('portable_config/') and any(key in data for key in
                [b'MPV_CINEMA_', b'@MPV_ROOT_POSIX@', b'127.0.0.1:7788', b'apps/cinema', b'config.local.json']):
            raise SystemExit('Unexpected library reference in ' + name)
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(base + '/' + name)
            info.create_system = 3
            info.external_attr = ((0o40755 << 16) | 16) if name.endswith('/') else 0o100644 << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise SystemExit('Player ZIP CRC error')
    print(output.name, len(entries), 'entries', hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == '__main__':
    build()

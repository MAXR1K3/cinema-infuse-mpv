"""Path adaptation for r9_mod_v33's narrow .param check and 256-wide-character model buffer."""
from contextlib import contextmanager
import ctypes
import os
from pathlib import Path
import shutil
import tempfile


def compatible(path):
    value = str(path)
    # The plugin also selects the v4 architecture from the directory's name.
    return (value.isascii() or ctypes.windll.kernel32.GetACP() == 65001) and len(
        (value + '/flownet.param').encode('utf-16-le')) < 510


@contextmanager
def model_path(path):
    path = Path(path).resolve()
    for name in ('flownet.param', 'flownet.bin'):
        if not (path / name).is_file():
            raise FileNotFoundError(name)
    if compatible(path):
        yield str(path)
        return
    # In a portable installation launched from the same directory this avoids a copy.
    try:
        relative = os.path.relpath(path)
    except ValueError:  # different drives
        relative = ''
    if relative and compatible(relative) and path.name in relative and Path(relative).resolve() == path:
        yield relative
        return
    # A legacy plugin also opens the weights with UTF-16 paths. Avoid lossy ANSI conversions.
    # The RIFE constructor loads both weights synchronously before returning a video node.
    with tempfile.TemporaryDirectory(prefix='cinema-vk-') as tmp:
        alias = Path(tmp) / path.name
        if not compatible(alias):
            raise OSError('Vulkan RIFE needs a short ASCII player folder or TEMP folder')
        alias.mkdir()
        for name in ('flownet.param', 'flownet.bin'):
            shutil.copyfile(path / name, alias / name)
        yield str(alias)

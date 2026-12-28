"""Run in the staged portable runtime. Tests actual odd output frames on synthetic data."""
from pathlib import Path
import json
import runpy
import sys
import time
import vapoursynth as vs

root = Path(sys.executable).resolve().parent
models = root / 'portable_config/rife/vulkan/models'
model_path = runpy.run_path(str(models.parent / 'vulkan_path.py'))['model_path']
core = vs.core
core.num_threads = 4
core.max_cache_size = 512


def source(height):
    return core.std.BlankClip(width=height * 16 // 9, height=height, length=12,
                              format=vs.RGBS, fpsnum=24, color=[.1, .2, .4])


def run(device, height, model, count):
    clip = source(height)
    with model_path(models / ('rife-v' + model + '_ensembleFalse')) as path:
        output = core.rife.RIFE(clip, model_path=path, factor_num=2, gpu_thread=2,
                               **({'gpu_id': device} if device >= 0 else {}))
    if output.fps_num != 48 or output.fps_den != 1 or output.get_frame(1).height != height:
        raise RuntimeError('No valid interpolated frame')
    start = time.perf_counter()
    for n in range(3, 3 + count*2, 2):
        output.get_frame(n)
    return round(count / (time.perf_counter() - start), 2)


if sys.argv[1] == 'list':
    core.rife.RIFE(source(144), list_gpu=True)
    print('RIFE_OK')
else:
    gpu = int(sys.argv[1])
    for name in ('4.25', '4.26-large'):
        run(gpu, 144, name, 1)
    rates = {}
    height = 540
    for h in (540, 720, 1080, 1440):
        rate = run(gpu, h, '4.26', 6)
        rates[h] = rate
        if rate < 36:  # margin for video decode, color conversion, presentation and 30 fps sources
            break
        height = h
    print(json.dumps({'height': height, 'ai_fps': rates[height], 'measurements': rates}))

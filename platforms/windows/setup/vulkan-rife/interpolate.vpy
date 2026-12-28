"""Vulkan RIFE 2x. Keep the decoded frame, generate only the midpoint, retain mpv's clock."""
from fractions import Fraction
from pathlib import Path
import json
import runpy
import vapoursynth as vs

root = Path(__file__).resolve().parent
config = json.loads((root / 'runtime.json').read_text(encoding='utf-8'))
device = int(config['deviceId'])
ceiling = int(config['height'])
if ceiling not in (540, 720, 1080, 1440) or not -1 <= device < 128:
    raise ValueError('Invalid Vulkan device or capability')
modes = {
    '4.25': ('4.25', min(1080, ceiling)),
    '4.26': ('4.26', ceiling),
    '4.26.heavy': ('4.26-large', ceiling),
    'hdr10-balanced': ('4.25', min(1080, ceiling)),
    'hdr10-quality': ('4.25', min(1152, ceiling)),
    'hdr10-ultra': ('4.26', ceiling),
    'hdr10-heavy': ('4.26-large', ceiling),
}
model, limit = modes[user_data]
pq = user_data.startswith('hdr10-')
fps = Fraction(str(container_fps)).limit_denominator(1000001)
if fps <= 0 or video_in.format.color_family != vs.YUV:
    raise ValueError('A valid YUV input and source rate are required')
core = vs.core
core.num_threads = 4
core.max_cache_size = 2048
source = video_in.std.AssumeFPS(fpsnum=fps.numerator, fpsden=fps.denominator)
ratio = min(1., limit * 16 / (9 * source.width), limit / source.height)
w = max(2, int(source.width * ratio) // 2 * 2)
h = max(2, int(source.height * ratio) // 2 * 2)
matrices = (9,) if pq else (1, 5, 6, 7, 9, 10)
levels = [(m, level) for m in matrices for level in ('limited', 'full')]


def color(f):
    m = int(f.props.get('_Matrix', f.props.get('_ColorSpace', matrices[0])))
    full = f.props['_Range'] == 1 if '_Range' in f.props else f.props.get('_ColorRange', 1) == 0
    return (m if m in matrices else matrices[0], 'full' if full else 'limited')


def by_color(choices):
    return core.std.FrameEval(choices[levels[0]], lambda n, f: choices[color(f)],
                              prop_src=source, clip_src=list(choices.values()))


# Both halves of a PQ round trip use the same transfer. Do not expand to linear
# luminance, apply a display tone map or import any CUDA-specific modules.
tags = dict(transfer_in_s='st2084', transfer_s='st2084',
            primaries_in_s='2020', primaries_s='2020') if pq else {}
rgb = by_color({(m, r): source.resize.Bicubic(width=w, height=h, format=vs.RGBS,
                matrix_in=m, range_in_s=r, range_s='full', **tags) for m, r in levels})
model_path = runpy.run_path(str(root / 'vulkan_path.py'))['model_path']
with model_path(root / 'models' / ('rife-v' + model + '_ensembleFalse')) as path:
    generated = core.rife.RIFE(rgb, model_path=path, factor_num=2, gpu_thread=2,
                               **({'gpu_id': device} if device >= 0 else {}))[1::2]
mid = by_color({(m, r): generated.resize.Bicubic(width=source.width, height=source.height,
                format=source.format.id, matrix=m, range_in_s='full', range_s=r,
                **tags) for m, r in levels})
luma = source.resize.Bicubic(width=320, height=180, format=vs.GRAY8)
stats = core.std.PlaneStats(luma[1:] + luma[-1], luma)
safe = core.std.FrameEval(mid, lambda n, f: source if f.props.get('PlaneStatsDiff', 0) > .15 else mid,
                          prop_src=stats, clip_src=[source, mid])
output = core.std.Interleave([source, safe])
tiny = video_in.std.CropAbs(width=16, height=16)
clock = core.std.Interleave([tiny, tiny], modify_duration=False)


def finalize(n, f):
    result = f[0].copy()
    p = f[1].props
    num, den = p.get('_DurationNum', 0), p.get('_DurationDen', 0)
    duration = Fraction(num, den * 2) if num > 0 and den > 0 else 1 / (fps * 2)
    result.props['_DurationNum'] = duration.numerator
    result.props['_DurationDen'] = duration.denominator
    if pq:
        result.props['_Matrix'] = 9
        result.props['_Primaries'] = 9
        result.props['_Transfer'] = 16
        result.props['_Range'] = int(color(f[1])[1] == 'full')
        for k in ('_MasteringDisplayPrimariesX', '_MasteringDisplayPrimariesY',
                  '_MasteringDisplayWhitePointX', '_MasteringDisplayWhitePointY',
                  '_MasteringDisplayMaxLuminance', '_MasteringDisplayMinLuminance',
                  '_ContentLightLevelMax', '_ContentLightLevelAverage'):
            if k in p:
                result.props[k] = p[k]
    return result


core.std.ModifyFrame(output, [output, clock], finalize).set_output()

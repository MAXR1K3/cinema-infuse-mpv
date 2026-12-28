"""PQ-domain RIFE. Preserve the source samples on even frames, including VFR."""
from pathlib import Path
from fractions import Fraction
import vapoursynth as vs
from vsmlrt import Backend, inference

core=vs.core
core.num_threads=4
core.max_cache_size=4096
fps=Fraction(str(container_fps)).limit_denominator(1000001)
if fps<=0: raise ValueError('HDR RIFE needs a valid source rate')
if video_in.format.color_family!=vs.YUV or video_in.format.bits_per_sample<10:
    raise ValueError('HDR RIFE requires 10-bit or higher YUV PQ')
src=video_in.std.AssumeFPS(fpsnum=fps.numerator,fpsden=fps.denominator)
# The selector verifies PQ, matrix, primaries and the DV base layer before loading.
# Keep PQ throughout. Do not convert through an SDR transfer or tone-map twice.
W,H=(1920,1080) if LIMIT==1080 or (src.width<=1920 and src.height<=1080) else (2560,1440)
scale=min(1,W/src.width,H/src.height)
w=max(2,int(src.width*scale)//2*2)
h=max(2,int(src.height*scale)//2*2)
root=Path(__file__).parent
if not (root/'sdr_trt_models').is_dir():
    raise RuntimeError('Missing Cinema RIFE models')
def full_range(frame):
    p=frame.props
    return (p['_Range']==1) if '_Range' in p else p.get('_ColorRange',1)==0
def prepare(level):
    x=src.resize.Bicubic(width=w,height=h,format=vs.RGBH,matrix_in_s='2020ncl',
        transfer_in_s='st2084',transfer_s='st2084',primaries_in_s='2020',primaries_s='2020',
        range_in_s=level,range_s='full')
    return x.std.AddBorders(right=W-w,bottom=H-h)
def by_range(limited,full):
    return core.std.FrameEval(limited,lambda n,f:full if full_range(f) else limited,
        prop_src=src,clip_src=[limited,full])
rgb=by_range(prepare('limited'),prepare('full'))
right=rgb[1:]+rgb[-1]
mask=rgb.std.BlankClip(format=vs.GRAYH,color=.5)
backend=Backend.TRT(fp16=False,output_format=1,num_streams=1,use_cuda_graph=True,
    engine_folder=str(root/'trt_cache'/'sdr'))
mid=CINEMA_MID(rgb,right) if 'CINEMA_MID' in globals() else inference([rgb,right,mask],str(root/'sdr_trt_models'/('rife_'+MODEL+'_mixed.onnx')),backend=backend)
mid=mid.std.CropAbs(width=w,height=h)
def restore(level):
    return mid.resize.Bicubic(width=src.width,height=src.height,format=src.format.id,
        matrix_s='2020ncl',transfer_in_s='st2084',transfer_s='st2084',primaries_in_s='2020',
        primaries_s='2020',range_in_s='full',range_s=level)
generated=by_range(restore('limited'),restore('full'))
# Refuse to blend across a hard cut. FrameEval avoids running the network there.
small=src.resize.Bicubic(width=320,height=180,format=vs.GRAY8)
stats=core.std.PlaneStats(small[1:]+small[-1],small)
def choose(n,f):
    return src if f.props.get('PlaneStatsDiff',0)>.15 else generated
safe=core.std.FrameEval(generated,choose,prop_src=stats,clip_src=[src,generated])
# Use video_in (not AssumeFPS) as the clock. Copy only timing and color metadata.
# A crop preserves the input range tag. Converting this carrier to GRAY8 can
# replace the original full-range flag with a limited-range default.
clock=video_in.std.CropAbs(width=16,height=16)
clock=core.std.Interleave([clock,clock],modify_duration=False)
result=core.std.Interleave([src,safe])
def finalize(n,f):
    out=f[0].copy()
    p=f[1].props
    num,den=p.get('_DurationNum',0),p.get('_DurationDen',0)
    d=Fraction(num,den*2) if num>0 and den>0 else 1/(fps*2)
    out.props['_DurationNum']=d.numerator
    out.props['_DurationDen']=d.denominator
    out.props['_Matrix']=9
    out.props['_Primaries']=9
    out.props['_Transfer']=16
    out.props['_Range']=int(full_range(f[1]))
    for key in ('_MasteringDisplayPrimariesX','_MasteringDisplayPrimariesY',
                '_MasteringDisplayWhitePointX','_MasteringDisplayWhitePointY',
                '_MasteringDisplayMaxLuminance','_MasteringDisplayMinLuminance',
                '_ContentLightLevelMax','_ContentLightLevelAverage'):
        if key in p: out.props[key]=p[key]
    return out
core.std.ModifyFrame(result,[result,clock],finalize).set_output()

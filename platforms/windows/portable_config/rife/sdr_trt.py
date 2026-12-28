# SDR RIFE uses native TensorRT, never imports PyTorch into VSScript.
from pathlib import Path
from fractions import Fraction
import vapoursynth as vs
from vsmlrt import inference, Backend

core=vs.core
core.num_threads=4
# A 4K10bit source plus RGBH inference branches exceeds the former 768 MiB
# budget. That limit evicted reusable frames and stalled real playback even
# though standalone inference benchmarks were fast. This is a cap, not a
# preallocation; retain enough headroom for the complete frame graph.
core.max_cache_size=4096
source=video_in
fps=Fraction(str(container_fps)).limit_denominator(1000001)
if fps <= 0: raise ValueError('RIFE requires a valid source frame rate')
source=source.std.AssumeFPS(fpsnum=fps.numerator,fpsden=fps.denominator)
# Native source frames are returned unchanged. Only generated frames use the
# bounded inference size, with original aspect ratio and output dimensions.
max_width,max_height=(1920,1080) if source.width<=1920 and source.height<=1080 else (2560,1440)
ratio=min(1,max_width/source.width,max_height/source.height)
w=max(2,int(source.width*ratio)//2*2);h=max(2,int(source.height*ratio)//2*2)
# mpv cannot supply real frames while the script is being initialized. Read
# color properties lazily, including its legacy libav matrix/range properties.
colors=[(matrix,full) for matrix in (1,5,6,7,9,10) for full in (False,True)]
def color_key(f):
 matrix=int(f.props.get('_Matrix',f.props.get('_ColorSpace',1)))
 if matrix not in (1,5,6,7,9,10): matrix=1
 full=(int(f.props['_Range'])==1) if '_Range' in f.props else int(f.props.get('_ColorRange',1))==0
 return matrix,full
rgb_variants={(matrix,full):source.resize.Bicubic(width=w,height=h,format=vs.RGBH,matrix_in=matrix,range_in_s="full" if full else "limited",range_s="full") for matrix,full in colors}
rgb=core.std.FrameEval(rgb_variants[(1,False)],lambda n,f:rgb_variants[color_key(f)],prop_src=source,clip_src=list(rgb_variants.values()))
# Use two prebuilt canvas sizes. Letterboxed/cropped sources are padded, never
# stretched, so changing films does not trigger a minute-long engine build.
rgb=rgb.std.AddBorders(right=max_width-w,bottom=max_height-h)
# The padding is removed from generated frames before restoring source size.
right=rgb[1:]+rgb[-1]
mask=rgb.std.BlankClip(format=vs.GRAYH,color=.5)
root=Path(__file__).parent
backend=Backend.TRT(fp16=False,output_format=1,num_streams=1,use_cuda_graph=True,engine_folder=str(root/'trt_cache'/'sdr'))
mid=CINEMA_MID(rgb,right) if 'CINEMA_MID' in globals() else inference([rgb,right,mask],str(root/'sdr_trt_models'/('rife_'+MODEL+'_mixed.onnx')),backend=backend)
mid=mid.std.CropAbs(width=w,height=h)
output_variants={(matrix,full):mid.resize.Bicubic(width=source.width,height=source.height,format=source.format.id,matrix=matrix,range_in_s="full",range_s="full" if full else "limited") for matrix,full in colors}
mid=core.std.FrameEval(output_variants[(1,False)],lambda n,f:output_variants[color_key(f)],prop_src=source,clip_src=list(output_variants.values()))
# A small luma comparison avoids a costly full-resolution RGB scene detector.
luma=source.resize.Bicubic(width=320,height=180,format=vs.GRAY8)
stats=core.std.PlaneStats(luma[1:]+luma[-1],luma)
generated=mid
def cut(n,f):
 return source if f.props.get('PlaneStatsDiff',0)>.15 else generated
mid=core.std.FrameEval(generated,cut,prop_src=stats,clip_src=[source,generated])
# Compute half-duration on source properties before interleaving, preserving VFR.
def half_duration(n,f):
 out=f.copy();num=int(f.props.get('_DurationNum',fps.denominator));den=int(f.props.get('_DurationDen',fps.numerator))
 duration=Fraction(num,den*2) if num>0 and den>0 else Fraction(fps.denominator,2*fps.numerator)
 out.props['_DurationNum']=duration.numerator;out.props['_DurationDen']=duration.denominator
 return out
# Interleave rewrites duration, so restore the per-source half interval afterwards.
def timing(n,f):
 out=f[0].copy();out.props['_DurationNum']=f[1].props['_DurationNum'];out.props['_DurationDen']=f[1].props['_DurationDen'];return out
clock_source=video_in.resize.Point(width=16,height=16,format=vs.GRAY8)
half=clock_source.std.ModifyFrame(clock_source,half_duration)
clock=core.std.Interleave([half,half],modify_duration=False)
result=core.std.Interleave([source,mid])
result=core.std.ModifyFrame(result,[result,clock],timing)
result.set_output()

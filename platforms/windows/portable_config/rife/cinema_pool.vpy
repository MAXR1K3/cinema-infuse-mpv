"""Cinema. Reuse complete, unmodified RIFE output nodes. No change of VF or source clock."""
import ctypes
import os
import mmap
import runpy
from pathlib import Path
import vapoursynth as vs
import vsmlrt

root = Path(__file__).resolve().parent
models = {
    'U': ('rife_hdr10_426_ultra.vpy','4.26'),
    'B': ('rife_hdr10_425_balanced.vpy','4.25'),
    'H': ('rife_hdr10_426_heavy.vpy','4.26.heavy'),
    'Q': ('rife_hdr10_425_quality.vpy',None),
    'a': ('rife_425.vpy','4.25'),
    'b': ('rife_426.vpy','4.26'),
    'c': ('rife_426h.vpy','4.26.heavy'),
}
mode,policy,token = user_data[0],user_data[1],user_data[2:].encode('ascii')
assert mode in models and len(token)==8
allowed = ('UBHQ' if policy=='Q' and (video_in.width,video_in.height)==(3840,2160) else 'UBH') if mode.isupper() else 'bac'
assert mode in allowed

def connect():
    try:
        path=root/('.cinema-pool-%d.bin'%os.getpid())
        with path.open('r+b') as f:
            if os.fstat(f.fileno()).st_size!=32: return None
            slot=mmap.mmap(f.fileno(),32)
        if slot[9:17]!=token:
            slot.close()
            return None
        slot[1:8]=b'.......'
        return slot
    except (OSError,ValueError):
        return None

def available_memory():
    # Keep the existing single-model path if VRAM headroom cannot be verified.
    try:
        nv=ctypes.WinDLL('nvml.dll',winmode=0x800)
        if nv.nvmlInit_v2()!=0: return 0
        try:
            dev=ctypes.c_void_p()
            data=(ctypes.c_uint64*3)()
            if nv.nvmlDeviceGetHandleByIndex_v2(0,ctypes.byref(dev))!=0: return 0
            if nv.nvmlDeviceGetMemoryInfo(dev,ctypes.byref(data))!=0: return 0
            return data[1] / (1024**3)
        finally:
            nv.nvmlShutdown()
    except Exception:
        return 0

def engine_path(k):
    # Never initiate a TensorRT build for a standby branch.
    name=models[k][1]
    if k=='Q':
        network=Path(vsmlrt.models_path)/'rife_v2'/'rife_v4.25.onnx'
        size=(2048,1152)
        prec,folder=0,None
    else:
        network=root/'sdr_trt_models'/('rife_'+name+'_mixed.onnx')
        hd=k=='B' or (video_in.width<=1920 and video_in.height<=1080)
        size=(1920,1080) if hd else (2560,1440)
        prec,folder=1,str(root/'trt_cache'/'sdr')
    dev=vs.core.trt.DeviceProperties(0)['name']
    if isinstance(dev,bytes): dev=dev.decode()
    version=vsmlrt.parse_trt_version(int(vs.core.trt.Version()['tensorrt_version']))
    key=vsmlrt.get_engine_path(str(network),(0,0),size,size,None,False,False,True,False,False,
        prec,prec,3,None,None,False,folder,trt_version=version,device_name=dev.replace(' ','-'))
    return Path(key)

def cached(k):
    return engine_path(k).stat().st_size>1024

def create(k):
    args={'video_in':video_in,'container_fps':container_fps}
    try:
        # Keep the original scripts as the path for cold builds and
        # incompatible installations. No external Python TRT bindings.
        if not cached(k):raise FileNotFoundError()
        if not hasattr(vs.core,'cinemacache'):
            vs.core.std.LoadPlugin(path=str(root/'CinemaCache.dll'))
        path=engine_path(k)
        def midpoint(a,b):
            return vs.core.cinemacache.Midpoint(a,b,engine=str(path))
        args['CINEMA_MID']=midpoint
        args['MODEL']=models[k][1]
        args['LIMIT']=1080 if k=='B' else 1440
        file=models[k][0] if k=='Q' else 'hdr_trt.py' if k.isupper() else 'sdr_trt.py'
        runpy.run_path(str(root/file),init_globals=args)
        return
    except Exception as exc:
        print('Cinema cached inference unavailable',k,str(exc)[:155])
        vs.clear_output(0) if 0 in vs.get_outputs() else None
    runpy.run_path(str(root/models[k][0]),init_globals={'video_in':video_in,'container_fps':container_fps})

def load(k):
    create(k)
    node=vs.get_output(0).clip
    vs.clear_output(0)
    if k=='Q':
        # The legacy script interleaves with modify_duration=False. Its
        # header still reports 1x, although it emits 2x frames with correct
        # per-frame VFR durations. Change only the template, never the frames.
        from fractions import Fraction
        rate=Fraction(str(container_fps)).limit_denominator(1000001)
        if node.fps_num*rate.denominator==node.fps_den*rate.numerator:
            header=node.std.AssumeFPS(fpsnum=rate.numerator*2,fpsden=rate.denominator)
            node=vs.core.std.ModifyFrame(header,node,lambda n,f:f)
    return node

def signature(node):
    return node.width,node.height,node.format.id,node.fps_num,node.fps_den,node.num_frames

def build():
    slot=connect()
    # On a seek mpv can recreate the graph using the original user-data.
    # Honor the latest selection for this exact instance, never an old PID.
    first=chr(slot[0]) if slot is not None and chr(slot[0]) in allowed else mode
    base=load(first)
    if slot is None: return base
    bank={first:base}
    for k in allowed:
        if k==first: continue
        try:
            if available_memory() < (8.5 if k in 'HQc' else 6.5) or not cached(k): continue
            node=load(k)
            if signature(node)==signature(base): bank[k]=node
        except Exception as exc:
            print('Cinema: skipped standby', k,type(exc).__name__)
    # A cold branch change can reuse this PID before old frame callbacks
    # finish. Never publish or follow commands belonging to a newer graph.
    if slot[9:17]!=token: return base
    slot[2:8]=''.join(bank).ljust(6,'.').encode('ascii')
    # mpv requests several frames concurrently. Commit at the next unassigned
    # pair boundary, so an original and its AI midpoint use the same timeline.
    # Each timeline segment is (output start, input start, model, aligned node).
    # At high speed/no display demand pass through original frames at their
    # own durations. Switch only at complete source-frame boundaries.
    raw=video_in
    if mode.isupper():
        raw=raw.std.SetFrameProps(_Matrix=9,_Transfer=16,_Primaries=9)
    # Each timeline outlet is read once in order. Extra trim/splice consumers
    # trigger automatic full-frame caches which displace the inference inputs.
    # Preserve the decoder and RIFE's internal temporal caches.
    for outlet in bank.values():
        outlet.std.SetVideoCache(mode=0)
    if raw is not video_in: raw.std.SetVideoCache(mode=0)
    high=-1
    changes=[(0,0,first,base)]
    def select(n):
        nonlocal high
        if n>high:
            high=n
            requested=chr(slot[0]) if slot[9:17]==token else None
            if requested in bank and slot[8] in (ord('S'),ord('F')): requested='-'
            start,source,k,_=changes[-1]
            if requested!=k and (requested in bank or requested=='-'):
                anchor=max(n,start)
                unit=1 if k=='-' else 2
                cut=anchor+(start-anchor)%unit
                frame=source+(cut-start)//unit
                node=raw if requested=='-' else bank[requested]
                offset=frame*(1 if requested=='-' else 2)-cut
                if offset>0: node=node[offset:]
                elif offset<0: node=node[:-offset]+node
                if offset: node.std.SetVideoCache(mode=0)
                if cut==start: changes.pop()
                changes.append((cut,frame,requested,node))
            # mpv has four outstanding requests. Retain the mappings for a
            # wider window, then release inactive Trim and Splice nodes.
            while len(changes)>1 and changes[1][0]<=high-16:
                del changes[0]
        for start,_,k,node in reversed(changes):
            if n>=start:return node
        return base
    def confirm(n,f):
        start,_,k,_=changes[-1]
        mark=f.props.get('_CinemaCache',0)
        if mark:
            f=f.copy()
            del f.props['_CinemaCache']
            if slot[9:17]==token and slot[7]!=33:
                slot[7]=33 if mark<0 else 48+mark
        if n>=start and slot[9:17]==token and slot[7]!=33:
            if k=='-':
                if slot[1]!=45:slot[1]=45
            elif (n-start)&1 and slot[1]!=ord(k) and slot[0]==ord(k):
                slot[1]=ord(k)
        return f
    out=vs.core.std.FrameEval(base,select,clip_src=list(bank.values())+[raw])
    return vs.core.std.ModifyFrame(out,out,confirm)
build().set_output()

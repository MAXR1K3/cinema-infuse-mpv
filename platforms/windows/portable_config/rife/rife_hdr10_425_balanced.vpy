import runpy
from pathlib import Path
runpy.run_path(str(Path(__file__).with_name('hdr_trt.py')),init_globals={'video_in':video_in,'container_fps':container_fps,'MODEL':'4.25','LIMIT':1080})

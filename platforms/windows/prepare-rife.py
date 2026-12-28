from pathlib import Path
import onnx,warnings,json,hashlib
from onnxconverter_common.float16 import convert_float_to_float16
import argparse
parser=argparse.ArgumentParser(description='Build local Cinema mixed precision networks from vs-mlrt RIFE v2 ONNX files')
parser.add_argument('source',type=Path,help='Directory containing the three original rife_v*.onnx models')
parser.add_argument('mpv_root',type=Path,help='Configured Windows mpv directory')
args=parser.parse_args()
target=args.mpv_root/'portable_config/rife/sdr_trt_models'
if not (args.mpv_root/'portable_config/rife/cinema_pool.vpy').is_file():
 raise SystemExit('Set up the player portable_config folder first')
target.mkdir(parents=True,exist_ok=True)
records=[]
for model,file in [('4.25','rife_v4.25.onnx'),('4.26','rife_v4.26.onnx'),('4.26.heavy','rife_v4.26_heavy.onnx')]:
 src=args.source/file
 if not src.is_file():raise SystemExit(f'Missing model {file}')
 m=onnx.load(src);producer={o:n for n in m.graph.node for o in n.output};block=set()
 def coordinates(name):
  n=producer.get(name)
  if n is None or n.op_type in ['Conv','ConvTranspose','PRelu','Relu','LeakyRelu','GridSample']:return
  if n.name in block:return
  block.add(n.name)
  for i in n.input:coordinates(i)
 for n in m.graph.node:
  if n.op_type=='GridSample':block.add(n.name);coordinates(n.input[1])
  if n.op_type=='Cast' and any(a.name=='to' and a.i==1 for a in n.attribute):block.add(n.name)
 with warnings.catch_warnings():
  warnings.simplefilter('ignore');mixed=convert_float_to_float16(m,keep_io_types=False,node_block_list=sorted(block))
 # The generic converter inserts FP32->FP16->FP32 bridges even between
 # two explicitly FP32 nodes. Bypass only these precision-losing roundtrips.
 inferred=onnx.shape_inference.infer_shapes(mixed,check_type=True,strict_mode=True)
 types={v.name:v.type.tensor_type.elem_type for v in list(inferred.graph.value_info)+list(inferred.graph.input)+list(inferred.graph.output)}
 producers={o:n for n in mixed.graph.node for o in n.output};replacements={};removed=[]
 for node in mixed.graph.node:
  if node.op_type!='Cast' or not any(a.name=='to' and a.i==1 for a in node.attribute):continue
  previous=producers.get(node.input[0])
  if previous and previous.op_type=='Cast' and any(a.name=='to' and a.i==10 for a in previous.attribute) and types.get(previous.input[0])==1:
   replacements[node.output[0]]=previous.input[0];removed.append(node)
 for node in mixed.graph.node:
  for i,name in enumerate(node.input):
   while name in replacements:name=replacements[name]
   node.input[i]=name
 for node in removed:mixed.graph.node.remove(node)
 onnx.checker.check_model(mixed)
 onnx.shape_inference.infer_shapes(mixed,check_type=True,strict_mode=True)
 out=target/('rife_'+model+'_mixed.onnx');onnx.save(mixed,out)
 records.append(dict(model=model,source_sha256=hashlib.sha256(src.read_bytes()).hexdigest(),mixed_sha256=hashlib.sha256(out.read_bytes()).hexdigest(),fp32_warp_nodes=sorted(block)))
(target/'provenance.json').write_text(json.dumps(records,indent=2));print([(r['model'],len(r['fp32_warp_nodes'])) for r in records])

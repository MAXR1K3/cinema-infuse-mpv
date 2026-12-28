const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {configure}=require('./configure.cjs');
const {adapt}=require('./artcnn.cjs');

function setup(t){
 const project=fs.mkdtempSync(path.join(os.tmpdir(),'cinema-assets-'));
 t.after(()=>fs.rmSync(project,{recursive:true,force:true}));
 const root=path.join(project,'Cinema 玩家'),extras=path.join(project,'donor');
 fs.mkdirSync(root);fs.mkdirSync(extras);
 fs.writeFileSync(path.join(root,'mpv.exe'),'stub');
 const dest=path.join(root,'portable_config');
 const put=name=>{const p=path.join(extras,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,'fixture')};
 return {project,root,extras,put,dest,run:options=>configure({project,mpvRoot:root,...options})};
}
test('vanilla player keeps the native path when external shaders are absent',t=>{
 const {run,dest}=setup(t);
 const result=run({});
 assert.deepEqual(result.profiles,[]);assert.equal(result.icons,false);assert.equal(result.vision,false);
 assert.doesNotMatch(fs.readFileSync(path.join(dest,'mpv.conf'),'utf8'),/~~\/shaders\//);
 assert.match(fs.readFileSync(path.join(dest,'input.conf'),'utf8'),/画面 > 着色器/);
});
test('extras import is restricted to public font names and shader paths in the source tree',t=>{
 const {run,dest,extras,put}=setup(t);
 ['fonts/uosc_icons.otf','shaders/igv/KrigBilateral.glsl','shaders/igv/SSimDownscaler.glsl',
  'shaders/nnedi3/nnedi3-nns64-win8x4.glsl','scripts/wrong.lua','fonts/Personal.ttf',
  'shaders/other/private.glsl','shaders/Ani4K/AniSD_ArtCNN_C4F32_i4.glsl','files/mock.json'].forEach(put);
 const result=run({extras});
 assert.deepEqual(result.profiles,['NNEDI3+']);assert.equal(result.imported,4);
 assert.equal(result.icons,true);
 for(const p of ['files/mock.json','scripts/wrong.lua','fonts/Personal.ttf','shaders/other/private.glsl'])
  assert.equal(fs.existsSync(path.join(dest,p)),false);
 assert.throws(()=>adapt('unknown shader'),/Unsupported/);
});
test('a different ONNX model is refused before writing files',t=>{
 const {run,dest,extras,put}=setup(t);
 put('different.onnx');
 assert.throws(()=>run({visionModel:path.join(extras,'different.onnx')}),/digest mismatch/);
 assert.equal(fs.existsSync(dest),false);
});

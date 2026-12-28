'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {adapt}=require('./artcnn.cjs');
// The standalone tuning kit only refreshes the two generated menus and optional assets.
const kit=fs.existsSync(path.join(__dirname,'templates','mpv.conf'));
const source=path.join(__dirname,kit?'templates':'portable_config');
const visionHash='c02d68cc7f56dbcbcd4f41a10df190385c1f963f22c4eefb8d162869800ed3b0';
const fonts=['uosc_icons.otf','uosc_textures.ttf','NotoSansCJK-Bold.ttc','NotoSerifCJK-Bold.ttc'];
const read=p=>fs.readFileSync(p,'utf8');
const available=p=>fs.statSync(p,{throwIfNoEntry:false})?.isFile()===true;

// No access to library settings, environment variables or account data.
function configure({mpvRoot,configDir,extras,visionModel,force=false}){
  if(!!mpvRoot===!!configDir)throw Error('Use exactly one of --mpv-root or --config-dir');
  if(!path.isAbsolute(mpvRoot||configDir))throw Error('Specify an absolute directory');
  const target=configDir?path.resolve(configDir):path.resolve(mpvRoot,'portable_config');
  if(kit&&!available(path.join(target,'scripts/uosc/lib/cinema.lua')))
    throw Error('Point the tuning kit at an existing Cinema Player folder');
  const relative=path.relative(source,target);
  if(!relative||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))
    throw Error('Cannot write to the source template');
  if(mpvRoot&&!available(path.join(mpvRoot,'mpv.exe')))throw Error('Install mpv.exe in --mpv-root first');
  if(fs.existsSync(target)&&!force)throw Error('Config directory already exists. Back it up, then use --force to overlay.');
  const data=new Map(),assets=[],skipped=[];
  const file=rel=>path.join(target,rel);
  const has=rel=>data.has(rel)||available(file(rel));
  for (const entry of fs.readdirSync(source,{recursive:true,withFileTypes:true})){
    if(!entry.isFile()||!/\.(?:lua|conf|lgpl|md|glsl|json|vpy|py)$/i.test(entry.name))continue;
    const input=path.join(entry.parentPath||entry.path,entry.name);
    const rel=path.relative(source,input).split(path.sep).join('/');
    if(rel==='cinema.local.conf'&&available(file(rel)))continue;
    data.set(rel,read(input));
  }
  if(visionModel){
    const model=fs.readFileSync(visionModel);
    if(crypto.createHash('sha256').update(model).digest('hex')!==visionHash)throw Error('CinemaVision ONNX model digest mismatch');
    data.set('cinema-tools/CinemaVision.onnx',model);
  }
  const shaderPaths=s=>[...s.matchAll(/~~\/(shaders\/[a-zA-Z0-9_./-]+\.glsl)/g)].map(m=>m[1]);
  const shaders=new Set(shaderPaths(data.get('mpv.conf')+'\n'+data.get('input.conf')));
  if(extras){
    const base=fs.realpathSync(extras);
    if(!fs.statSync(base).isDirectory())throw Error('--extras must point to a portable_config directory');
    for(const rel of [...fonts.map(s=>'fonts/'+s),...shaders]){
      const normal=rel.replace('_CinemaD11.glsl','.glsl');
      let input=path.join(base,normal);
      if(!available(input)&&normal!==rel)input=path.join(base,rel);
      if(!available(input)){skipped.push(normal);continue}
      const real=fs.realpathSync(input),local=path.relative(base,real);
      if(path.isAbsolute(local)||local.startsWith('..'))throw Error('External symlink: '+rel);
      if(normal!==rel&&input===path.join(base,normal)){
        try{data.set(rel,adapt(read(real)))}catch(e){skipped.push(normal+' ('+e.message+')');continue}
      } else data.set(rel,fs.readFileSync(real));
      assets.push(rel);
    }
  }
  // Existing installations may already have the optional shader files.
  const allowed=new Set();
  const config=data.get('mpv.conf').split(/(?=^\[)/m).filter(block=>{
    const files=shaderPaths(block);
    if(!files.length)return true;
    if(!files.every(has))return false;
    allowed.add(block.match(/^\[([^\]]+)\]/)[1]);return true;
  });
  data.set('mpv.conf',config.join(''));
  data.set('input.conf',data.get('input.conf').split('\n').filter(line=>{
    const id=line.match(/\bapply-profile\s+([^\s;]+)/)?.[1];
    return (!id||allowed.has(id))&&shaderPaths(line).every(has);
  }).join('\n'));
  // Refuse to overlay a directory containing links to files outside the selected profile.
  const directories=['files/screen','cache/watch_later','rife/preferences','rife/trt_cache/sdr','cinema-tools'];
  for(const rel of [...data.keys(),...directories]){
    let dest=target;
    for(const segment of ['',...rel.split('/')]){
      dest=path.join(dest,segment);
      if(fs.lstatSync(dest,{throwIfNoEntry:false})?.isSymbolicLink())
        throw Error('Cannot write through a link: '+rel);
    }
  }
  for(const name of directories){
    fs.mkdirSync(file(name),{recursive:true});
  }
  for(const [rel,content] of data){
    const dest=file(rel);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,content);
  }
  return {target,profiles:[...allowed],imported:assets.length,skipped,
    icons:has('fonts/uosc_icons.otf'),vision:has('cinema-tools/CinemaVision.exe')&&has('cinema-tools/CinemaVision.onnx'),
    rifeModels:['4.25','4.26','4.26.heavy'].every(n=>has('rife/sdr_trt_models/rife_'+n+'_mixed.onnx'))};
}
if(require.main===module){
  try{
    const args=process.argv.slice(2);
    const flags=['--mpv-root','--config-dir','--extras','--vision-model','--force'];
    for(let i=0;i<args.length;i++){
      if(!flags.includes(args[i]))throw Error('Unknown option: '+args[i]);
      if(args[i]!=='--force')i++;
    }
    function value(k){const i=args.indexOf(k);if(i<0)return;const v=args[i+1];if(!v||v.startsWith('--'))throw Error('Missing value for '+k);return v}
    console.log(JSON.stringify(configure({mpvRoot:value('--mpv-root'),configDir:value('--config-dir'),extras:value('--extras'),
      visionModel:value('--vision-model'),force:args.includes('--force')}),null,2));
  }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={configure};

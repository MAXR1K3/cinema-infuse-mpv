const path=require('node:path');
const fs=require('node:fs/promises');
const {spawn}=require('node:child_process');
const {pipeName}=require('./player-windows');
let runtimeVars={};
function setRuntime(values){runtimeVars={...values};}
function playerEnvironment(){
 const env={...process.env};
 if(runtimeVars.VSSCRIPT_PATH){
   for(const name of Object.keys(env))if(/^(path|pythonpath|pythonuserbase|pythonstartup|vapoursynth_plugin_path)$/i.test(name))delete env[name];
 }
 return {...env,...runtimeVars};
}
function configurationArgs(){return process.env.CINEMA_MPV_CONFIG?[`--config-dir=${process.env.CINEMA_MPV_CONFIG}`]:[];}
async function launchLocalPlayer({executable,media,fromBeginning=false,spawnPlayer=spawn}){
 const child=spawnPlayer(executable,[...configurationArgs(),...(fromBeginning?['--resume-playback=no','--start=0']:[]),media],{detached:true,stdio:'ignore',windowsHide:false,env:playerEnvironment()});
 await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});child.unref();return child;
}
async function launchTrackedPlayer({executable,media,context,store,sourceId='',startSeconds=0,tracked:prepared,spawnPlayer=spawn}) {
  const tracked=prepared || await store.startSession(context,{sourceId,startSeconds});
  const script=tracked.playlist?'series-playback.lua':'library-progress.lua';
  const pipe=pipeName();
  const args=['--script='+path.join(__dirname,script),'--idle=no','--input-ipc-server='+pipe,
    '--script='+path.join(__dirname,'subtitle-memory.lua'),'--resume-playback=no'];
  if(tracked.local)args.push('--script-opts-append=autoload-disabled=yes');
  let paths,child;
  try{
  if(tracked.playlist){
    paths=(await fs.readFile(tracked.playlist,'utf8')).split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>s.replaceAll('\\','/'));
    args.push('--playlist-start='+tracked.first,'--playlist='+tracked.playlist,
      '--keep-open=always','--ytdl=no','--prefetch-playlist=no','--osd-playlist-entry=title',
      '--script-opts-append=playlistmanager-resolve_url_titles=no','--script-opts-append=chapterskip-mode=none');
  }else args.push('--start='+Math.max(0,Number(startSeconds)||0),media);
  if(/^http:\/\/127\.0\.0\.1:\d+\/(?:stream\/emby-|api\/webdav\/stream\/)/.test(media)){
    args.unshift('--script='+path.join(__dirname,'genre-bridge.lua'),'--script-opts-append=thumbfast-network=yes');
    args.unshift('--cache=yes','--cache-secs=150','--demuxer-max-bytes=512MiB','--cache-pause-wait=4');
  }
    args.unshift(...configurationArgs());
    child=spawnPlayer(executable,args,{detached:true,stdio:'ignore',windowsHide:false,env:{...playerEnvironment(),
      MPV_CINEMA_PLAYER:'1',MPV_LIBRARY_PORT:process.env.MPV_LIBRARY_PORT||'7788',MPV_CINEMA_PROGRESS_FILE:tracked.file||'',MPV_CINEMA_SUBTITLE_FILE:tracked.subtitleFile || '',
      MPV_CINEMA_MEDIA_URL:media,MPV_CINEMA_QUEUE_FILE:tracked.queueFile || ''}});
    child.once('exit',()=>{
      if(tracked.release)Promise.resolve(tracked.release()).catch(()=>{});
      if(store)setTimeout(()=>store.poll().catch(()=>{}),100).unref();
    });
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  }catch(e){await tracked.release?.();throw e;}
  child.unref();return {...tracked,child,pipe,paths,media};
}
module.exports={launchTrackedPlayer,launchLocalPlayer,setRuntime};

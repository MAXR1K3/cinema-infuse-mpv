'use strict';
// This is the optional library adapter. The player and its configurator never import it.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');

function libraryOptions({project=path.resolve(__dirname,'../..'),args=[],env=process.env,home=os.homedir()}={}){
  const settings=path.join(project,'config.local.json');
  const config=fs.existsSync(settings)?JSON.parse(fs.readFileSync(settings,'utf8')):{};
  const options={};
  for(let i=0;i<args.length;i++){
    const name=args[i];
    if(name==='--remember'){options.remember=true;continue;}
    if(!['--mpv-exe','--config-dir'].includes(name)||!args[i+1]||!path.isAbsolute(args[i+1]))
      throw Error('Use --mpv-exe PATH [--config-dir PATH] [--remember] with absolute paths');
    options[name]=path.resolve(args[++i]);
  }
  const override=options['--mpv-exe']||env.MPV_EXE;
  const mpv=override||config.mpvExe||path.join(project,'runtime/windows/mpv.exe');
  const profile=options['--config-dir']||env.CINEMA_MPV_CONFIG||(!override&&config.mpvConfigDir)||'';
  // A tracked window must be the IPC owner, not the waiting desktop launcher.
  const runtime=path.join(path.dirname(mpv),'CinemaRuntime');
  const packaged=path.basename(mpv).toLowerCase()==='cinema-player.exe';
  const player=packaged?path.join(runtime,'mpv.exe'):mpv;
  const base=profile||path.join(path.dirname(player),'portable_config');
  const runtimeVars={};
  if(packaged){
    const ready=path.join(runtime,'cinema-ready.json');
    if(!fs.existsSync(ready)||JSON.parse(fs.readFileSync(ready,'utf8')).app!=='Cinema Player'||
        !fs.statSync(player,{throwIfNoEntry:false})?.isFile())
      throw Error('Run Cinema-Setup.exe before linking Cinema-Player.exe.');
    const vs=path.join(runtime,'Lib','site-packages','vapoursynth');
    if(fs.existsSync(path.join(vs,'vsscript.dll'))){
      Object.assign(runtimeVars,{VSSCRIPT_PATH:path.join(vs,'vsscript.dll'),PYTHONHOME:runtime,
        PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',
        PATH:[runtime,vs,path.join(vs,'plugins','vsmlrt-cuda'),env.PATH||env.Path||''].join(path.delimiter)});
    }
  }
  const port=Number(env.MPV_LIBRARY_PORT||config.port||7788);
  if(!fs.statSync(mpv,{throwIfNoEntry:false})?.isFile())
    throw Error('Select your existing player with npm start -- --mpv-exe "D:\\CinemaPlayer\\mpv.exe" --remember');
  if(profile&&!fs.statSync(path.join(profile,'mpv.conf'),{throwIfNoEntry:false})?.isFile())
    throw Error('No mpv.conf under --config-dir');
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('port must be an integer from 1024 to 65535');
  if(options.remember){
    if(!options['--mpv-exe'])throw Error('--remember requires --mpv-exe');
    const saved={...config,mpvExe:mpv,libraryRoot:config.libraryRoot||path.join(home,'Movies'),port:config.port||7788};
    if(options['--config-dir'])saved.mpvConfigDir=options['--config-dir'];
    else delete saved.mpvConfigDir;
    fs.writeFileSync(settings,JSON.stringify(saved,null,2)+'\n');
  }
  const directory=path.join(env.APPDATA||home,'CinemaInfuse');
  return {directory,port,runtimeVars,variables:{
    MPV_LIBRARY_ROOT:env.MPV_LIBRARY_ROOT||config.libraryRoot||path.join(home,'Movies'),
    MPV_EXE:player,CINEMA_MPV_CONFIG:profile,MPV_LIBRARY_PORT:String(port),
    MPV_EMBY_URL:env.MPV_EMBY_URL||config.embyUrl||'https://example.invalid',
    MPV_EMBY_SESSION_FILE:env.MPV_EMBY_SESSION_FILE||path.join(directory,'emby-session.json'),
    MPV_LIBRARY_USER_DATA:env.MPV_LIBRARY_USER_DATA||path.join(directory,'user-data.json'),
    MPV_PROGRESS_DIR:env.MPV_PROGRESS_DIR||path.join(directory,'playback-progress'),
    MPV_WEBDAV_DIRECTORY:env.MPV_WEBDAV_DIRECTORY||path.join(directory,'webdav'),
    MPV_HISTORY:env.MPV_HISTORY||path.join(base,'files/watch_history.jsonl'),
    MPV_WATCH_LATER_DIR:env.MPV_WATCH_LATER_DIR||path.join(base,'cache/watch_later')
  }};
}

if(require.main===module){
  if(process.platform!=='win32')throw Error('Use the macOS builder on macOS.');
  const {directory,port,variables,runtimeVars}=libraryOptions({args:process.argv.slice(2)});
  fs.mkdirSync(directory,{recursive:true});
  Object.assign(process.env,variables);
  require('../../apps/cinema/tracked-player.js').setRuntime(runtimeVars);
  require('../../apps/cinema/server.js');
  const url='http://127.0.0.1:'+port+'/';
  let attempts=0;
  const timer=setInterval(async()=>{
    if(++attempts>30){clearInterval(timer);return;}
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(800)});
      if(response.ok){
        clearInterval(timer);
        execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},()=>{});
      }
    }catch{}
  },500);
}
module.exports={libraryOptions};

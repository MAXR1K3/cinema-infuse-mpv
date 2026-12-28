'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {configure}=require('./configure.cjs');

test('mpv loads an isolated profile, local overrides and external progress policy without a library',t=>{
  const exe=process.env.MPV_TEST_EXE;
  if(process.platform!=='win32'||!exe||!fs.existsSync(exe))return t.skip('set MPV_TEST_EXE on Windows');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cinema-solo-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}));
  const configDir=path.join(root,'自选配置 Cinema');
  configure({configDir});
  fs.writeFileSync(path.join(configDir,'cinema.local.conf'),'volume=27\n');
  fs.writeFileSync(path.join(root,'inspect.lua'),`
mp.register_event('playback-restart',function()
 local data={}
 for _,k in ipairs({'volume','resume-playback','save-position-on-quit','save-watch-history','video-sync','osc','input-ipc-server'}) do
  data[k]=mp.get_property(k,'')
 end
 local f=assert(io.open('options.json','wb'))
 f:write(require('mp.utils').format_json(data))
 f:close()
 mp.commandv('quit')
end)`);
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^(MPV_|CINEMA_)/i.test(name)));
  const child=spawnSync(exe,['--config-dir='+configDir,'--profile=cinema-external','--script=inspect.lua',
    '--log-file=standalone.log','--vo=null','--ao=null','--no-terminal','--frames=10','--',
    'av://lavfi:testsrc2=s=320x180:d=2'],{cwd:root,env,windowsHide:true,timeout:12000});
  assert.equal(child.status,0);
  const log=fs.readFileSync(path.join(root,'standalone.log'),'utf8');
  assert.match(log,/\[uosc\] Loading lua script/);
  assert.match(log,/\[rife_selector\] Loading lua script/);
  assert.doesNotMatch(log,/stack traceback|Error parsing option|genre-bridge\.lua|series-playback\.lua|library-progress\.lua/);
  const info=JSON.parse(fs.readFileSync(path.join(root,'options.json'),'utf8'));
  assert.equal(Number(info.volume),27);
  for(const property of ['save-position-on-quit','save-watch-history','resume-playback','osc'])assert.equal(info[property],'no',property);
  assert.equal(info['input-ipc-server'],'');
  assert.equal(info['video-sync'],'audio');
  assert.ok(!fs.existsSync(path.join(configDir,'files/watch_history.jsonl')));
  assert.deepEqual(fs.readdirSync(path.join(configDir,'cache/watch_later')),[]);
});

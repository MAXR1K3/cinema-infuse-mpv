'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {configure}=require('./configure.cjs');
const {libraryOptions}=require('./launch.cjs');

function setup(t){
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'cinema-config-'));
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}));
  const root=path.join(project,'播放器 Player');
  fs.mkdirSync(root);
  const exe=path.join(root,'mpv.exe');
  fs.writeFileSync(exe,'fixture');
  const settings=path.join(project,'config.local.json');
  const run=args=>libraryOptions({project,args,env:{},home:project});
  return {project,root,exe,settings,run};
}

test('standalone installer neither reads nor writes library settings',t=>{
  const {root,settings,project}=setup(t);
  fs.writeFileSync(settings,'invalid library config');
  const {target}=configure({mpvRoot:root,project});
  const read=f=>fs.readFileSync(path.join(target,f),'utf8');
  assert.match(read('script-opts/thumbfast.conf'),/^mpv_path=auto$/m);
  assert.match(read('mpv.conf'),/include="~~\/cinema\.local\.conf"/);
  assert.match(read('mpv.conf'),/\[cinema-external\][^\[]*save-watch-history=no/);
  assert.equal(fs.readFileSync(settings,'utf8'),'invalid library config');
  assert.throws(()=>configure({mpvRoot:root}),/already exists/);
  fs.writeFileSync(path.join(target,'cinema.local.conf'),'volume=27\n');
  configure({mpvRoot:root,force:true});
  assert.equal(read('cinema.local.conf'),'volume=27\n');
});

test('separate profile does not touch an existing mpv installation or require a library',t=>{
  const {root,project,settings}=setup(t);
  const configDir=path.join(project,'Cinema 预设');
  configure({configDir});
  assert.deepEqual(fs.readdirSync(root),['mpv.exe']);
  assert.ok(!fs.existsSync(settings));
  assert.throws(()=>configure({configDir,mpvRoot:root}),/exactly one/);
  assert.throws(()=>configure({configDir:'relative'}),/absolute/);
  assert.throws(()=>configure({configDir:path.join(__dirname,'portable_config'),force:true}),/source template/);
  for(const file of fs.readdirSync(configDir,{recursive:true})){
    if(!/\.(lua|conf|vpy)$/i.test(file))continue;
    const body=fs.readFileSync(path.join(configDir,file),'utf8');
    assert.doesNotMatch(body,/MPV_CINEMA_|@MPV_ROOT_POSIX@|127(?:%?\.0){2}%?\.1:7788|apps\/cinema|config\.local\.json/);
  }
});

test('library only remembers an explicit link, preserving unrelated settings and legacy installs',t=>{
  const {exe,settings,project,run}=setup(t);
  const profile=path.join(project,'profile');
  configure({configDir:profile});
  const args=['--mpv-exe',exe,'--config-dir',profile];
  assert.equal(run(args).variables.MPV_EXE,exe);
  assert.ok(!fs.existsSync(settings));
  fs.writeFileSync(settings,JSON.stringify({mpvExe:exe,libraryRoot:'existing',port:8383}));
  assert.equal(run([]).port,8383);
  assert.equal(run([...args,'--remember']).variables.CINEMA_MPV_CONFIG,profile);
  const remembered=run([]);
  assert.equal(remembered.variables.MPV_HISTORY,path.join(profile,'files/watch_history.jsonl'));
  assert.equal(remembered.variables.MPV_LIBRARY_ROOT,'existing');
  assert.throws(()=>run(['--mpv-exe',path.join(project,'missing.exe'),'--remember']),/Select your/);
  assert.equal(run([]).variables.MPV_EXE,exe);
  run(['--mpv-exe',exe,'--remember']);
  assert.equal(run([]).variables.CINEMA_MPV_CONFIG,'');
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createWindowRegistry,key}=require('./player-windows');
const {launchTrackedPlayer}=require('./tracked-player');
const title=key('emby','https://server.example','viewer','film');
const media='http://127.0.0.1:12345/stream/emby-film';
test('concurrent opens share the launch result and never expose player IPC details',async()=>{
 const registry=createWindowRegistry();
 let calls=0;
 const open=async()=>{calls++;return {ok:true,player:{pipe:'mock-only'}};};
 const replies=await Promise.all([registry.start(title,{},open),registry.start(title,{},open)]);
 assert.equal(calls,1);
 assert.deepEqual(replies,[{ok:true},{ok:true,reused:true,starting:true}]);
 const fail=async()=>{throw Error('launch failure');};
 const failed=await Promise.allSettled([registry.start(title,{},fail),registry.start(title,{},fail)]);
 assert(failed.every(r=>r.status==='rejected'&&r.reason.message==='launch failure'));
});
test('reuse the same version and process only when the current title still matches',async()=>{
 let pid=100, launches=0;
 const focused=[];
 const registry=createWindowRegistry(async(pipe,commands)=>{
  if(commands[0][0]==='get_property')return [pid,0,false,media];
  focused.push(commands);
 });
 const child=Object.assign(new EventEmitter(),{pid:100});
 const open=async()=>{launches++;return {ok:true,sourceId:'a',player:{pipe:'fixture',child,media}};};
 await registry.start(title,{sourceId:'a'},open);
 const focus=await registry.start(title,{sourceId:'a',fromBeginning:true},open);
 assert.equal(focus.restarted,true);assert.equal(launches,1);
 assert.deepEqual(focused[0].slice(1),[['seek',0,'absolute+exact'],['set_property','pause',false]]);
 await registry.start(title,{sourceId:'b'},open);
 assert.equal(launches,2);
 await registry.start(title,{newWindow:true},open);
 assert.equal(launches,3);
 pid=200;
 await registry.start(title,{sourceId:'a'},open);
 assert.equal(launches,4);
 child.emit('exit');
 await registry.start(title,{sourceId:'a'},open);
 assert.equal(launches,5);assert.equal(focused.length,1);
});
test('tracked launches preserve user config, enable Cinema metadata and generate independent IPC addresses',async()=>{
 const old=process.env.CINEMA_MPV_CONFIG;
 process.env.CINEMA_MPV_CONFIG='fixture folder/mpv';
 const pipes=new Set();
 try{
  for(let i=0;i<2;i++){
   await launchTrackedPlayer({executable:'mpv',media,tracked:{file:'test.json'},spawnPlayer:(exe,argv,opts)=>{
    assert(argv.includes('--config-dir=fixture folder/mpv'));
    assert.equal(opts.env.MPV_CINEMA_PLAYER,'1');
    assert.equal(opts.env.MPV_CINEMA_PROGRESS_FILE,'test.json');
    assert.equal(opts.env.MPV_CINEMA_MEDIA_URL,media);
    const arg=argv.find(t=>t.startsWith('--input-ipc-server='));
    assert(arg);pipes.add(arg);
    const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child;
   }});
  }
  assert.equal(pipes.size,2);
 }finally{
  if(old===undefined)delete process.env.CINEMA_MPV_CONFIG;
  else process.env.CINEMA_MPV_CONFIG=old;
 }
});

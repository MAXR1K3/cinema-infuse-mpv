'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const zlib=require('node:zlib');
const {EventEmitter}=require('node:events');
const {spawn}=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const {createWindowRegistry,key,ipc}=require('./player-windows');
const {launchTrackedPlayer}=require('./tracked-player');
const {createProgressStore}=require('./progress-store');
const {chooseTrack}=require('./subtitle-package');
const {createDelivery}=require('./subtitle-delivery');

const text=Buffer.from('1\n00:00:00,000 --> 00:00:04,000\n示例字幕\n');
const item={title:'Episode',seriesName:'Example',type:'Episode',parentIndexNumber:2,indexNumber:3};
const hit={id:'subhd-abc',title:'Example 第二季',release:'Example.S02',language:'简体'};
function zip(entries){
  let offset=0;
  const local=[],central=[];
  for(const [name,bytes] of entries){
    const raw=Buffer.from(name),payload=zlib.deflateRawSync(bytes),header=Buffer.alloc(30),record=Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);header.writeUInt16LE(0x800,6);header.writeUInt16LE(8,8);
    header.writeUInt32LE(zlib.crc32(bytes),14);header.writeUInt32LE(payload.length,18);
    header.writeUInt32LE(bytes.length,22);header.writeUInt16LE(raw.length,26);
    record.writeUInt32LE(0x02014b50);header.copy(record,6,4);record.writeUInt32LE(offset,42);
    local.push(header,raw,payload);central.push(record,raw);
    offset+=header.length+raw.length+payload.length;
  }
  const end=Buffer.alloc(22),cd=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
  return {filename:'Example.zip',bytes:Buffer.concat([...local,cd,end])};
}
test('season ZIP chooses exact episode, season and language without extracting the archive',()=>{
  const junk=Buffer.from('not a subtitle');
  const file=zip([['Example.S03E03.srt',junk],['S02/Example.E04.srt',junk],
    ['Example.S02E03.en.srt',junk],['第二季/第3集.chs.srt',text],['ignore.exe',junk]]);
  assert.deepEqual(chooseTrack(file,item,hit,'chinese'),{bytes:text,ext:'srt'});
  for(const file of [zip([['../show.S02E03.srt',text]]),zip([['wrong.S02E02.srt',text]]),
      zip([['unknown.srt',text]]),zip([['S02E03.a.srt',text],['S02E03.b.srt',text]]),
      zip([['S02E03.srt',Buffer.alloc(6*1024*1024)]]),{filename:'bad.zip',bytes:Buffer.alloc(54)},
      {filename:'video.rar',bytes:text}])assert.throws(()=>chooseTrack(file,item,hit));
  const corrupt=zip([['S02E03.srt',text]]);corrupt.bytes[42]^=1;
  assert.throws(()=>chooseTrack(corrupt,item,hit));
});
test('direct subtitle requires a known text format and episode evidence',()=>{
  const exact={...hit,release:'Example.S02E03'};
  const srt={filename:'demo.srt',bytes:text};
  assert.deepEqual(chooseTrack(srt,item,exact).bytes,text);
  assert.throws(()=>chooseTrack(srt,item,hit));
  assert.throws(()=>chooseTrack({...srt,bytes:Buffer.from('<html>verification</html>')},item,exact));
  assert.throws(()=>chooseTrack({...srt,bytes:Buffer.from('#EXTM3U\n'+text)},item,exact));
  assert.throws(()=>chooseTrack({...srt,filename:'test.exe'},item,exact));
});
test('a stale version, mismatched player, or episode changed while downloading cannot receive subtitles',async()=>{
  const owner=key('emby','https://fixture.invalid','demo','1'),child=Object.assign(new EventEmitter(),{pid:42});
  let state=[42,0,false,'fixture',1],written=false;
  const players=createWindowRegistry(async(_,commands)=>{
    if(commands[0][0]!=='get_property')written=true;
    return state;
  });
  await players.start(owner,{sourceId:'one'},async()=>({ok:true,player:{child,pipe:'mock',media:'fixture'}}));
  const target=await players.subtitleTarget({pid:42});
  await assert.rejects(players.subtitleTarget({id:owner,sourceId:'two'}));
  await assert.rejects(players.subtitleTarget({pid:99}));
  const delivery=createDelivery({players,subtitles:{async download(){
    state=[42,0,false,'fixture',2];
    return zip([['S02E03.srt',text]]);
  }},directory:'unreachable'});
  const data=delivery.ticketFor({items:[hit]},{id:'1',item,owner,sourceId:'one',target,valid:()=>true});
  await assert.rejects(delivery.apply({ticket:data.ticket,resultId:hit.id,pid:41}),/失效/);
  await assert.rejects(delivery.apply({ticket:data.ticket,resultId:hit.id,pid:42}),/切换/);
  assert.equal(written,false);
});
test('real mpv receives ZIP subtitle by IPC, selects it and remembers it after reopening',{timeout:25000},async t=>{
  const executable=process.env.MPV_TEST_EXE;
  if(!executable||process.platform!=='win32')return t.skip('requires MPV_TEST_EXE on Windows');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'cinema-subtitles-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:4}));
  const media=path.join(root,'Example.S02E03.wav');
  const header=Buffer.alloc(44),samples=Buffer.alloc(8000*12*2);
  header.write('RIFF');header.writeUInt32LE(36+samples.length,4);header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(8000,24);header.writeUInt32LE(16000,28);header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(samples.length,40);
  await fs.writeFile(media,Buffer.concat([header,samples]));
  const store=createProgressStore({directory:path.join(root,'progress')});
  const owner=key('local','','','demo');
  const context={kind:'local',itemId:'demo',item:{id:'demo',title:'Example'}};
  const players=createWindowRegistry();
  async function launch(){
    let player;
    await players.start(owner,{newWindow:true},async()=>{
      player=await launchTrackedPlayer({executable,media,context,store,spawnPlayer:(exe,args,options)=>
        spawn(exe,['--no-config','--no-terminal','--force-window=no','--vo=null','--ao=null','--pause',
          ...args.filter(a=>!a.startsWith('--config-dir='))],{...options,windowsHide:true})});
      player.child.ref();
      t.after(()=>{if(player.child.exitCode===null)player.child.kill()});
      return {ok:true,player};
    });
    let reason;
    for(let i=0;i<80;i++){
      try{await players.subtitleTarget({pid:player.child.pid});return player}catch(e){reason=e.message;await wait(50)}
    }
    const values=await ipc(player.pipe,['pid','playlist-pos','idle-active','path','user-data/cinema/subtitle-generation'].map(k=>['get_property',k])).catch(e=>e.message);
    throw Error('subtitle-memory readiness failed '+JSON.stringify([player.child.pid,player.child.exitCode,reason,values]));
  }
  async function close(player){
    const done=new Promise(resolve=>player.child.once('exit',resolve));
    await ipc(player.pipe,[['quit']]).catch(()=>{});await done;
  }
  const player=await launch();
  const delivery=createDelivery({players,subtitles:{download:async()=>zip([['S02E03.chs.srt',text]])},directory:path.join(root,'字幕')});
  const data=delivery.ticketFor({items:[hit]},{id:'demo',item,owner,sourceId:'',valid:()=>true});
  const loaded=await delivery.apply({ticket:data.ticket,resultId:hit.id});
  assert.equal(loaded.saved,true);
  const saved=JSON.parse(await fs.readFile(player.subtitleFile,'utf8'));
  assert.ok(saved.selected.path.endsWith('.srt'));
  assert.equal(saved.visible,true);assert.deepEqual(await fs.readFile(saved.selected.path),text);
  await close(player);
  const next=await launch();
  const [tracks]=await ipc(next.pipe,[['get_property','track-list']]);
  assert.ok(tracks.some(t=>t.type==='sub'&&t.selected&&t['external-filename']===saved.selected.path));
  await close(next);
});

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const net=require('node:net');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {createProgressStore}=require('./progress-store');
const {createSeriesQueue,embyRows,webdavRows,localRows}=require('./series-queue');
const {launchTrackedPlayer}=require('./tracked-player');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,predicate,label) {
 let last;
 for(let n=0;n<100;n++){try{last=await read();if(predicate(last))return last;}catch{}await sleep(50);}
 throw Error('Timed out: '+label+' '+JSON.stringify(last)?.slice(0,200));
}
const ep=(id,season,episode,extra={})=>({embyId:String(id),type:'Episode',seriesId:'series',parentIndexNumber:season,indexNumber:episode,title:'第'+id+'话',...extra});
test('local series stay inside the same show and root, respect selected duplicates, and leave movies alone',()=>{
 const names=['Orbit/Season 1/Orbit.S01E02.B','Orbit/Season 1/Orbit.S01E02.A','Orbit/Season 1/Orbit.S01E01',
   'Orbit/Season 2/Orbit.S02E01-E02','Orbit/Season 2/Orbit.S02E02','Misc/Season 2/Orbit.S02E03',
   'Orbit/Season 2/Other.S02E02','Orbit/Season 0/Orbit.S00E01','Orbit.2026.1920x1080','Season 1/E03','Season 2/第1集'];
 const files=names.map(name=>({path:'D:/ExampleMedia/'+name+'.mkv'}));
 assert.deepEqual(localRows(files[0],files).map(r=>r.file),[files[2],files[0],files[3]].map(r=>r.path));
 assert.deepEqual(localRows(files[8],files),[]);
 assert.equal(localRows(files[9],files).length,2);
});
test('series order, editions, joined episodes, specials, missing and unrelated titles',()=>{
 const first=ep(5,2,1);
 const rows=embyRows(first,[ep(3,1,3),ep(1,1,1,{indexNumberEnd:2}),ep(2,1,2),ep(4,2,1),ep(6,1,4,{missing:true}),ep(7,3,2,{seriesId:'other'}),ep(8,0,1)]);
 assert.deepEqual(rows.map(x=>x.item.embyId),['1','3','5','8']);
 assert.equal(rows[2].selected,true);
 assert.match(rows[0].title,/S01E01–E02/);
 assert.equal(rows[3].special,true);
 assert.equal(webdavRows([{path:'a',title:'1',seasonRoot:'/',season:1,episode:1}],'x').length,0);
});
test('real mpv native playlist, manual selection, resume, intro, credits, cross-season EOF and subtitle isolation',{timeout:35000},async t=>{
 const executable=process.env.MPV_TEST_EXE;
 if(!executable||process.platform!=='win32'){t.skip('Windows mpv required');return;}
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'cinema-series-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const rate=8000,data=Buffer.alloc(rate*90*2),header=Buffer.alloc(44);
 header.write('RIFF');header.writeUInt32LE(data.length+36,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(data.length,40);
 const wave=Buffer.concat([header,data]);
 const calls=[],visits=[];
 let queue;
 const service=http.createServer(async(req,res)=>{
  if(req.method==='POST'){
   let body='';for await(const chunk of req)body+=chunk;
   try{const visit=await queue.open(req.url.split('/').pop(),JSON.parse(body).media);visits.push(visit);return res.end(JSON.stringify(visit));}
   catch(e){console.error('test resolver',e.message,req.url,body);res.writeHead(409);return res.end('{}');}
  }
  if(!req.url.startsWith('/stream/emby-')){res.writeHead(404);return res.end();}
  calls.push(req.url);
  const from=Number(/bytes=(\d+)/.exec(req.headers.range)?.[1]||0);
  res.writeHead(206,{'Content-Type':'audio/wav','Content-Length':wave.length-from,'Accept-Ranges':'bytes','Content-Range':'bytes '+from+'-'+(wave.length-1)+'/'+wave.length});res.end(wave.subarray(from));
 });
 await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));t.after(()=>{service.closeAllConnections();service.close()});
 const port=service.address().port;
 const store=createProgressStore({directory:root});
 queue=createSeriesQueue({directory:root,port,store});
 const rows=embyRows(ep(2,1,2),[ep(1,1,1),ep(2,1,2),ep(3,2,1),ep(4,0,1)]);
 const resolve=async row=>{
  const id=row.item.embyId,context={kind:'emby',itemId:id,userId:'u',server:'fixture',item:{...row.item,genres:id==='2'?['Animation']:['Drama']}};
  const startSeconds=(await store.get(context,'source')).resumeSeconds||(id==='2'?14:0);
  return {context,startSeconds,sourceId:'source',media:'http://127.0.0.1:'+port+'/stream/emby-'+id,chapters:id==='1'?[{time:0,marker:'IntroStart'},{time:5,marker:'IntroEnd'},{time:78,marker:'CreditsStart'}]:[]};
 };
 const initial=await resolve(rows[1]),tracked=await queue.start({rows,initial,scope:['test'],resolve});
 const pipe='\\\\.\\pipe\\cinema-series-'+randomUUID();
 let log='';
 const player=await launchTrackedPlayer({executable,...initial,store,tracked,spawnPlayer:(exe,args,opts)=>{
  const child=spawn(exe,['--no-config','--vo=null','--ao=null','--force-window=no','--idle=yes','--pause=yes','--msg-level=all=warn,series_playback=info','--log-file='+path.join(root,'debug.log'),'--input-ipc-server='+pipe,...args.filter(s=>!/^--(?:idle|input-ipc-server|config-dir)=/.test(s))],{...opts,stdio:['ignore','pipe','pipe'],windowsHide:true});
  for(const out of [child.stdout,child.stderr])out.on('data',b=>{log+=b.toString()});
  return child;
 }});
 player.child.ref();
 t.after(async()=>{if(player.child.exitCode===null){player.child.kill();await new Promise(r=>player.child.once('exit',r))}});
 let socket;
 try{
 await until(async()=>{socket=await new Promise((resolve,reject)=>{const s=net.connect(pipe,()=>resolve(s));s.once('error',reject)});return socket;},Boolean,'IPC');
 socket.on('error',()=>{});let buffer='',serial=0;const pending=new Map();
 socket.on('data',chunk=>{buffer+=chunk;let at;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);try{const r=JSON.parse(line);if(pending.has(r.request_id)){pending.get(r.request_id)(r);pending.delete(r.request_id)}}catch{}}});
 const cmd=(...command)=>new Promise(resolve=>{const request_id=++serial;pending.set(request_id,resolve);socket.write(JSON.stringify({command,request_id})+'\n')});
 const get=async name=>(await cmd('get_property',name)).data;
 const position=(min,max)=>until(()=>get('time-pos'),n=>n>=min&&n<max,'time '+min);
 const at=i=>until(()=>get('playlist-pos'),n=>n===i,'index '+i);
 const snapshot=file=>JSON.parse(require('node:fs').readFileSync(file,'utf8'));
 const hint=()=>get('user-data/cinema/content-hint');
 await position(13.9,15);
 assert.equal(await hint(),'anime','initial metadata applies to the correct episode');
 assert.equal(await get('user-data/cinema/genre-session'),'','session handle consumed before playback');
 const list=await get('playlist');assert.equal(list.length,4);assert.deepEqual(list.map(i=>i.title),rows.map(r=>r.title));
 assert.equal(list[1].current,true);assert(calls.every(s=>s==='/stream/emby-2'));assert.equal(visits.length,0);
 assert.match(list[1].filename,/\/stream\/emby-2\/series\//);
 const season=async key=>cmd('script-message-to','series_playback','season',key);
 await season('b');
 await until(()=>snapshot(tracked.prefs),p=>Math.abs(p.introEnd-14)<.2,'intro end');
 await season('next');await until(()=>snapshot(tracked.prefs),p=>p.autoNext===false,'disable');
 await season('next');await until(()=>snapshot(tracked.prefs),p=>p.autoNext===true,'enable');
 await cmd('set_property','sub-delay',2);
 await cmd('seek',25,'absolute+exact');await position(24.9,25.5);
 await cmd('set_property','playlist-pos',0);await at(0);
 await until(()=>visits.length,n=>n===1,'select earlier episode');
 await until(()=>get('media-title'),t=>t===rows[0].title,'title');
 await cmd('set_property','pause',false);await position(13.9,16); // The manually saved intro takes priority over episode markers.
 assert.equal(await hint(),'','manual selection must clear the previous anime hint');
 assert.equal(await get('sub-delay'),2,'manual subtitle delay follows this season');
 assert.equal(snapshot(tracked.file).event,'stopped');
 assert(!snapshot(tracked.file).completed);
 await cmd('seek',77.4,'absolute+exact');
 await until(()=>get('user-data/cinema/up-next'),cue=>cue?.credits && cue.seconds>0,'credits countdown');
 await at(1);
 await position(24.9,28);assert.equal(snapshot(visits[0].file).completed,true);
 assert.equal(await hint(),'anime','auto-next resolves the fresh session for this episode');
 assert.equal(tracked.prefs,visits[0].prefs);
 assert.equal(snapshot(visits[1].prefs).introStart,0);
 assert.notEqual(visits[1].file,tracked.file);
 assert.equal(visits[1].subtitleFile,tracked.subtitleFile);
 await cmd('seek',89.3,'absolute+exact');await at(2);await position(.05,3);
 assert.equal(snapshot(visits[1].file).completed,true);
 assert.equal(await hint(),'','next season must not inherit the previous anime hint');
 assert.notEqual(visits[1].prefs,visits[2].prefs);
 assert.equal(await get('sub-delay'),0,'subtitle delay must not leak into another season');
 await cmd('seek',89.4,'absolute+exact');await sleep(1150);
 assert.equal(await get('playlist-pos'),2);assert.equal(visits.length,3);
 const exited=new Promise(r=>player.child.once('exit',r));socket.write(JSON.stringify({command:['quit']})+'\n');await exited;
 }catch(e){console.error(log.slice(-900),calls);console.error((await fs.readFile(path.join(root,'debug.log'),'utf8')).split('\n').filter(l=>/series_playback|failed|\[e\]|\[w\]|on_load|subprocess|select earlier|loadfile|playlist-pos.*->/i.test(l)).slice(-22).join('\n'));throw e}
 finally{socket?.destroy()}
});

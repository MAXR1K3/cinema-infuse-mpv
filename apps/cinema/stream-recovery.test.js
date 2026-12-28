const test=require('node:test');
const assert=require('node:assert/strict');
const {PassThrough}=require('node:stream');
const {EventEmitter}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const {proxyEmbyStream}=require('./proxy-body');
const {launchTrackedPlayer}=require('./tracked-player');

function start(fetchMedia,{idle=35,current=()=>true,pause=false}={}){
 const res=new PassThrough({highWaterMark:pause?1:16384});
 const chunks=[],status=[],calls=[];
 res.writeHead=(code)=>{status.push(code);return res};
 if(!pause)res.on('data',b=>chunks.push(b));
 const done=proxyEmbyStream({method:'GET',headers:{range:'bytes=200-209'}},res,{},['one'],{Range:'bytes=200-209'},current,
  async (url,opt)=>{calls.push(opt.headers);return fetchMedia(calls.length,opt)},idle);
 return {done,res,chunks,status,calls,bytes:()=>Buffer.concat(chunks).toString()};
}
function range(body,from=200,{tag='"movie"',end=209,total=300}={}){
 return new Response(body,{status:206,headers:{'Content-Range':'bytes '+from+'-'+end+'/'+total,etag:tag}});
}
function stall(cancel){
 return range(new ReadableStream({start(c){c.enqueue(Buffer.from('0123'))},cancel}));
}
test('Emby stall reopens the next uncommitted byte and preserves the original response',async()=>{
 let stopped=false;
 const s=start(n=>n===1?stall(()=>{stopped=true}):range('456789',204));
 await s.done;
 assert.equal(stopped,true);
 assert.deepEqual(s.status,[206]);
 assert.equal(s.bytes(),'0123456789');
 assert.deepEqual(s.calls.map(h=>h.Range),['bytes=200-209','bytes=204-209']);
 assert.equal(s.calls[1]['If-Range'],'"movie"');
});
test('early EOF and 429 while resuming never leak the JSON error into the stream',async()=>{
 const s=start(n=>n===1?range('01'):n===2?Response.json({error:'wait'},{status:429}):range('23456789',202));
 await s.done;
 assert.equal(s.bytes(),'0123456789');
 assert.deepEqual(s.status,[206]);
 assert.deepEqual(s.calls.map(h=>h.Range),['bytes=200-209','bytes=202-209','bytes=202-209']);
});
test('midstream disconnect retries from last byte delivered',async()=>{
 const s=start(n=>n===1?range(new ReadableStream({
   start(c){c.enqueue(Buffer.from('0123'));setImmediate(()=>c.error(new Error('reset')))}
 })):range('456789',204));
 await s.done;
 assert.equal(s.bytes(),'0123456789');assert.equal(s.calls[1].Range,'bytes=204-209');
});
test('wrong offset, total, end, size, ETag or ignored Range aborts rather than splicing different media',async()=>{
 for(const bad of [range('err',205),range('err',204,{total:332}),range('err',204,{end:208}),range('err',204,{tag:'"other"'}),range('456789!',204),new Response('wrong')]){
  const s=start(n=>n===1?range('0123'):bad);
  await s.done;
  assert.equal(s.bytes(),'0123');assert.equal(s.res.destroyed,true);assert.deepEqual(s.status,[206]);
 }
});
test('pause or a full mpv cache blocks writes without starting the upstream idle timer',async()=>{
 const s=start(()=>range('0123456789'),{idle:15,pause:true});
 await wait(100);
 assert.equal(s.calls.length,1);assert.equal(s.res.destroyed,false);
 s.res.on('data',b=>s.chunks.push(b));await s.done;
 assert.equal(s.bytes(),'0123456789');assert.equal(s.calls.length,1);
});
test('seek cancels pending reader and account changes cancel recovery',async()=>{
 let cancelled=false;
 const s=start(()=>stall(()=>{cancelled=true}),{idle:2000});
 await wait(10);s.res.destroy();await s.done;
 assert.equal(cancelled,true);assert.equal(s.calls.length,1);
 let ok=true;const x=start(()=>stall(()=>{ok=false}),{current:()=>ok});
 await x.done;assert.equal(x.res.destroyed,true);assert.equal(x.calls.length,1);
});
test('larger buffer is scoped to Cinema Emby and WebDAV streams',async()=>{
 for(const media of ['http://127.0.0.1:7788/stream/emby-test','http://127.0.0.1:7788/api/webdav/stream/test','movie.mkv']){
  let args;
  const spawnPlayer=(exe,argv)=>{
   args=argv;const p=new EventEmitter();p.unref=()=>{};setImmediate(()=>p.emit('spawn'));return p;
  };
  await launchTrackedPlayer({executable:'mpv',media,tracked:{file:'test.json'},spawnPlayer});
  assert.equal(args.includes('--demuxer-max-bytes=512MiB'),media.startsWith('http://127.0.0.1:7788/'));
  const proxy=media.startsWith('http://127.0.0.1:7788/');
  assert.equal(args.some(arg=>arg.startsWith('--script=') && arg.endsWith('genre-bridge.lua')),proxy);
  assert.equal(args.includes('--script-opts-append=thumbfast-network=yes'),proxy);
  assert.equal(args.at(-1),media);
 }
});

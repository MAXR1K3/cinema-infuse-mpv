const test=require('node:test'),assert=require('node:assert/strict'),{PassThrough}=require('node:stream');const {once}=require('node:events');const {pipeProxyBody}=require('./proxy-body');
const {proxyEmbyStream,retryDelay}=require('./proxy-body');
function fixture(){
 const res=new PassThrough(),bytes=[];
 res.writeHead=(status,headers)=>{res.status=status;res.headers=headers;return res};
 res.on('data',chunk=>bytes.push(chunk));
 const req={method:'GET',headers:{range:'bytes=123-'}};
 return {res,bytes,run:(fetchMedia,stream={},current=()=>true)=>proxyEmbyStream(req,res,stream,['first','fallback'],{Range:req.headers.range},current,fetchMedia)};
}
const media=()=>new Response('video',{status:206,headers:{'Content-Range':'bytes 123-127/128'}});
test('Emby throttled seek retries the identical range without writing JSON',async()=>{
 const {res,bytes,run}=fixture(),calls=[],stream={};
 const end=once(res,'end');
 await run(async(url,opts)=>{
  assert.equal(res.status,undefined);
  calls.push([url,opts.headers.Range]);
  return calls.length===1 ? Response.json({error:'slow down'},{status:429}) : media();
 },stream);
 await end;
 assert.deepEqual(calls,[['first','bytes=123-'],['first','bytes=123-']]);
 assert.equal(res.status,206);assert.equal(res.headers['content-range'],'bytes 123-127/128');
 assert.equal(Buffer.concat(bytes).toString(),'video');
});
test('Retry-After date and seconds set a minimum delay, bounded by the response deadline',async()=>{
 assert.equal(retryDelay('2',900),2000);
 assert.ok(retryDelay(new Date(Date.now()+6500).toUTCString(),900)>4500);
 const {res,run,bytes}=fixture(),state={};
 await run(async()=>Response.json({error:'wait'},{status:429,headers:{'Retry-After':'60'}}),state);
 assert.equal(res.status,429);assert.equal(bytes.length,0);assert.ok(state.retryAt>Date.now()+55000);
});
test('abandoned seek cancels cooldown and stops retries',async()=>{
 const {run,res}=fixture();let calls=0;
 await run(async()=>{calls++;setImmediate(()=>res.destroy());return new Response('',{status:429})});
 assert.equal(calls,1);assert.equal(res.status,undefined);
});
test('abandoned seek aborts an in-flight upstream fetch',async()=>{
 const {run,res}=fixture();let signal;
 await run(async(url,opts)=>{signal=opts.signal;res.destroy();await once(signal,'abort');throw Error('cancel')});
 assert.ok(signal.aborted);assert.equal(res.status,undefined);
});
test('Emby fallback URL still works, stale session and invalid byte ranges cannot send media',async()=>{
 const {run,res}=fixture();const ended=once(res,'end');
 await run(async url=>url==='first'?new Response(null,{status:404}):media());await ended;
 assert.equal(res.status,206);
 for(const result of [new Response('wrong'),new Response('wrong',{status:206,headers:{'Content-Range':'bytes 124-128/129'}}),Response.json({error:'oops'})]){
  const f=fixture();await f.run(async()=>result);assert.equal(f.res.status,502);assert.equal(f.bytes.length,0);
 }
 const f=fixture();await f.run(async()=>assert.fail('stale session'),{},()=>false);assert.equal(f.res.status,404);
});
test('artwork body timeout closes only the response without an unhandled stream error',async()=>{
 let controller;const body=new ReadableStream({start(c){controller=c;}}),response=new PassThrough();response.resume();const closed=once(response,'close');pipeProxyBody(body,response);controller.error(Error('Upstream timeout'));await closed;assert.equal(response.destroyed,true);
});
test('closing an artwork response cancels the upstream body',async()=>{
 let cancelled=false;const response=new PassThrough(),body=new ReadableStream({cancel(){cancelled=true;}});pipeProxyBody(body,response);response.destroy();await new Promise(resolve=>setImmediate(resolve));assert.equal(cancelled,true);
});

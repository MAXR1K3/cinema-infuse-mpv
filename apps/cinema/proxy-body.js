const {Readable}=require('node:stream');
function pipeProxyBody(body,res){
 if(!body){res.end();return;}
 const source=Readable.fromWeb(body);
 source.on('error',()=>res.destroy());
 res.once('close',()=>source.destroy());
 source.pipe(res);
}
const {setTimeout: delay}=require('node:timers/promises');
const transient=new Set([408,429,500,502,503,504]);
const backoff=[900,1800,3600,6000,8000];
function retryDelay(value,minimum){
 const hint=!value ? 0 : /^\d+$/.test(value) ? Number(value)*1000 : Date.parse(value)-Date.now();
 return Math.max(minimum,Number.isFinite(hint)?hint:0);
}
const {once}=require('node:events');

function extent(upstream) {
 const h=upstream.headers;
 const length=h.has('content-length')?Number(h.get('content-length')):null;
 if(upstream.status===200){
  return Number.isSafeInteger(length)&&length>0 ? {start:0,end:length-1,total:length} : null;
 }
 const match=/^bytes (\d+)-(\d+)\/(\d+)$/i.exec(h.get('content-range')||'');
 if(!match)return null;
 const [start,end,total]=match.slice(1).map(Number);
 if(![start,end,total].every(Number.isSafeInteger)||start>end||end>=total||
    (length!==null&&length!==end-start+1))return null;
 return {start,end,total};
}
function validator(h){
 const tag=h.get('etag');
 return tag&&!/^W\//i.test(tag)?tag:h.get('last-modified');
}

// Range retries are invisible to mpv. One downstream response owns a single
// contiguous byte interval. An obsolete seek cancels all remaining reads.
async function proxyEmbyStream(req,res,stream,urls,headers,isCurrent,fetchMedia=fetch,idleMs=5500){
 const controller=new AbortController(),{signal}=controller;
 const cancel=()=>controller.abort();
 res.once('close',cancel);
 let committed=false,index=0;
 function fail(code){
  if(res.destroyed)return;
  if(committed||res.headersSent)res.destroy();
  else res.writeHead(code,{'Content-Length':'0','Cache-Control':'no-store'}).end();
 }
 async function open(requestHeaders){
  const deadline=Date.now()+30000;
  let attempt=0;
  while(!signal.aborted&&!res.destroyed){
   const wait=(stream.retryAt||0)-Date.now();
   if(wait>0){
    if(stream.retryAt>=deadline)return fail(429);
    await delay(wait,undefined,{signal});
    continue;
   }
   if(!isCurrent())return fail(404);
   const remaining=deadline-Date.now();
   if(remaining<=0)return fail(504);
   let upstream;
   const pending=new AbortController();
   const timer=setTimeout(()=>pending.abort(),remaining);
   try{
    upstream=await fetchMedia(urls[index],{method:req.method,headers:requestHeaders,redirect:'error',signal:AbortSignal.any([signal,pending.signal])});
   }catch(error){
    if(signal.aborted||res.destroyed||pending.signal.aborted)return fail(504);
    if(attempt>=backoff.length)return fail(502);
    await delay(backoff[attempt++],undefined,{signal});
    continue;
   }finally{clearTimeout(timer);}
   const {status,body}=upstream;
   const discard=()=>body?.cancel().catch(()=>{});
   if(res.destroyed||signal.aborted||!isCurrent()){await discard();return fail(404);}
   if(status===404&&index+1<urls.length&&!committed){await discard();index++;continue;}
   if(transient.has(status)){
    const ms=retryDelay(upstream.headers.get('retry-after'),backoff[Math.min(attempt,backoff.length-1)]);
    stream.retryAt=Math.max(stream.retryAt||0,Date.now()+ms);
    await discard();
    if(attempt++>=backoff.length||stream.retryAt>=deadline)return fail(status);
    continue;
   }
   if(status!==206&&status!==200){
    if(!committed&&status===416&&upstream.headers.has('content-range'))res.setHeader('content-range',upstream.headers.get('content-range'));
    await discard();return fail(status);
   }
   if(/^(?:application\/json|text\/html)/i.test(upstream.headers.get('content-type')||'')||
      !/^identity$/i.test(upstream.headers.get('content-encoding')||'identity')){
    await discard();return fail(502);
   }
   return upstream;
  }
 }
 try{
  const requestHeaders={...headers,'Accept-Encoding':'identity'};
  let upstream=await open(requestHeaders);
  if(!upstream)return;
  const span=extent(upstream);
  const requested=/^bytes=(\d+)-/i.exec(req.headers.range||'');
  if((upstream.status===206&&!span)||(requested&&Number(requested[1])!==(span?.start??0))){
   await upstream.body?.cancel().catch(()=>{});return fail(502);
  }
  const pass={};
  for(const key of ['content-type','content-length','content-range','accept-ranges','last-modified','etag']){
   const value=upstream.headers.get(key);if(value)pass[key]=value;
  }
  res.writeHead(upstream.status,pass);
  committed=true;
  if(req.method==='HEAD'||!upstream.body)return res.end();
  if(!span)return pipeProxyBody(upstream.body,res);
  const identity=validator(upstream.headers);
  let offset=span.start,retries=0,checkpoint=span.start;
  while(!signal.aborted&&!res.destroyed){
   const reader=upstream.body.getReader();
   const stop=()=>{reader.cancel().catch(()=>{});};
   signal.addEventListener('abort',stop,{once:true});
   try{
    while(offset<=span.end&&!signal.aborted){
     // Count only time waiting for the server. A full mpv cache can keep
     // res.write blocked for minutes while the viewer pauses.
     const timer=setTimeout(stop,idleMs);
     let part;
     try {part=await reader.read();}catch{break;}finally{clearTimeout(timer);}
     if(part.done||signal.aborted)break;
     if(!part.value.byteLength)continue;
     if(part.value.byteLength>span.end-offset+1)return fail(502);
     const writable=res.write(part.value);
     offset+=part.value.byteLength;
     if(!writable)await once(res,'drain',{signal});
    }
   }finally{
    signal.removeEventListener('abort',stop);
    stop();
    reader.releaseLock();
   }
   if(signal.aborted||res.destroyed)return;
   if(offset===span.end+1)return res.end();
   if(offset-checkpoint>=8*1024*1024){checkpoint=offset;retries=0;}
   if(retries>=4||!isCurrent())return fail(502);
   if(retries)await delay(backoff[retries-1],undefined,{signal});
   retries++;
   const next={...requestHeaders,Range:'bytes='+offset+'-'+span.end};
   if(identity)next['If-Range']=identity;
   upstream=await open(next);
   if(!upstream)return;
   const piece=extent(upstream);
   if(upstream.status!==206||!upstream.body||!piece||piece.start!==offset||piece.end!==span.end||
      piece.total!==span.total||(identity&&validator(upstream.headers)!==identity)){
    await upstream.body?.cancel().catch(()=>{});return fail(502);
   }
  }
 }catch(error){
  if(!signal.aborted)throw error;
 }finally{res.off('close',cancel);}
}
module.exports={pipeProxyBody,proxyEmbyStream,retryDelay};

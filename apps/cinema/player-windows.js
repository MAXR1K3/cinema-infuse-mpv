'use strict';
const net = require('node:net');
const {randomUUID}=require('node:crypto');
const pipeName=()=> '\\\\.\\pipe\\cinema-'+randomUUID();
function ipc(pipe,commands,timeout=1250){
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection(pipe);let text='',done=false;
  const answers=new Map();
  function end(e){
   if(done)return;done=true;clearTimeout(timer);socket.destroy();
   if(e)reject(e);else resolve(commands.map((_,i)=>answers.get(i)));
  }
  const timer=setTimeout(()=>end(Error('等待播放器响应超时')),timeout);
  socket.setEncoding('utf8');
  socket.on('error',end);
  socket.on('end',()=>end(Error('播放器连接已关闭')));
  socket.on('connect',()=>socket.write(commands.map((command,request_id)=>JSON.stringify({command,request_id})+'\n').join('')));
  socket.on('data',data=>{
   text+=data;
   if(text.length>131072)return end(Error('播放器响应过大'));
   for(let p;(p=text.indexOf('\n'))>=0;){
    const row=text.slice(0,p);text=text.slice(p+1);
    let response;try{response=JSON.parse(row)}catch{continue}
    const id=response.request_id;
    if(Number.isInteger(id)&&id>=0&&id<commands.length){
     answers.set(id,response.error==='success'?response.data:undefined);
     if(answers.size===commands.length)return end();
    }
   }
  });
 });
}
const key=(kind,server,userId,id)=>JSON.stringify([kind,server||'',userId||'',String(id)]);
function createWindowRegistry(send=ipc){
 const windows=new Set(),pending=new Map();
 async function recover(id,version,fromBeginning){
  for(const entry of [...windows].reverse()){
   const {child,pipe,keys}=entry;
   if(!keys.includes(id)||child.exitCode!=null||child.signalCode!=null)continue;
   const playing=entry.versions?.get(JSON.parse(id)[3])||(id===entry.key?entry.version:'');
   if(version&&playing&&playing!==version)continue;
   try{
    const [pid,index,idle,path]=await send(pipe,['pid','playlist-pos','idle-active','path'].map(k=>['get_property',k]));
    if(pid!==child.pid)continue;
    if(id===entry.key&&(!path||index==null)&&!fromBeginning&&Date.now()-entry.since<3500)
      return {ok:true,reused:true,starting:true};
    if(idle||!path||index==null||keys[index]!==id)continue;
    if(entry.paths && entry.paths[index]!==path.replaceAll('\\','/'))continue;
    if(!entry.paths&&entry.media.replaceAll('\\','/')!==path.replaceAll('\\','/'))continue;
    const commands=[['script-message-to','cinema_window','display','focus']];
    if(fromBeginning)commands.push(['seek',0,'absolute+exact'],['set_property','pause',false]);
    await send(pipe,commands);
    return {ok:true,reused:true,restarted:!!fromBeginning};
   }catch{
    if(id===entry.key&&child.exitCode==null&&Date.now()-entry.since<3500&&!fromBeginning)return {ok:true,reused:true,starting:true};
   }
  }
 }
 async function start(id,options,open){
  const version=String(options.sourceId||'');
  const lock=JSON.stringify([id,version,!!options.newWindow]);
  if(pending.has(lock)){const first=await pending.get(lock);return first.ok?{ok:true,reused:true,starting:true}:first;}
  const job=(async()=>{
   if(!options.newWindow){
    const result=await recover(id,version,options.fromBeginning===true);
    if(result)return result;
   }
   const result=await open();
   const {player,...payload}=result;
   if(player?.pipe&&player.child?.pid){
    const entry={...player,key:id,version:payload.sourceId||version,keys:player.keys||[id],since:Date.now()};
    windows.add(entry);
    const remove=()=>windows.delete(entry);
    player.child.once('exit',remove);
    if(player.child.exitCode!=null)remove();
   }
   return payload;
  })();
  pending.set(lock,job);
  try{return await job;} finally{pending.delete(lock);}
 }
 return {start,subtitleTarget:criteria=>require('./subtitle-delivery').targetFor(windows,send,criteria)};
}
module.exports={pipeName,createWindowRegistry,key,ipc};

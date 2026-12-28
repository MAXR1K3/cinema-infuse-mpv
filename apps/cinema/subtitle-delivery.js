'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {chooseTrack}=require('./subtitle-package');
const unavailable='请先在影院播放这个版本，或确认播放器窗口仍在播放本片';
const changed='播放内容已切换，请重新搜索字幕';

// Never take a pipe, a subtitle filename or a media address from the browser.
async function targetFor(windows,send,{pid,id,sourceId}){
  if(!id&&!pid)throw Error(unavailable);
  const choices=[];
  for(const entry of [...windows].reverse()){
    const {child,pipe,keys}=entry;
    if(child.exitCode!=null||child.signalCode!=null||(pid&&child.pid!==pid)||(id&&!keys.includes(id)))continue;
    try{
      const [current,index,idle,media,generation]=await send(pipe,
        ['pid','playlist-pos','idle-active','path','user-data/cinema/subtitle-generation'].map(key=>['get_property',key]));
      if(current!==child.pid||idle!==false||!Number.isInteger(index)||index<0||!keys[index]||
         typeof media!=='string'||!Number.isInteger(generation)||generation<1)continue;
      if(id&&keys[index]!==id)continue;
      const expected=entry.paths?entry.paths[index]:entry.media;
      if(!expected||expected.replaceAll('\\','/')!==media.replaceAll('\\','/'))continue;
      const version=entry.versions?.get(JSON.parse(keys[index])[3])||(keys[index]===entry.key?entry.version:'');
      if(sourceId!==undefined&&(sourceId||'')!==(version||''))continue;
      choices.push({id:keys[index],pid:current,sourceId:version||'',index,media,generation,pipe,send});
    }catch{ /* Ignore windows that closed during the query. */ }
  }
  if(choices.length>1)throw Error('本片有多个播放窗口，请在目标窗口中选择字幕');
  if(!choices.length)throw Error(unavailable);
  return choices[0];
}
function same(a,b){
  return ['id','sourceId','pid','index','media','generation','pipe'].every(k=>a[k]===b[k]);
}
async function load(target,filename,label){
  const token=randomUUID();
  const {send,pipe,index,media,generation}=target;
  try{
    await send(pipe,[['script-message-to','subtitle_memory','load-verified',token,String(generation),
      String(index),media,filename,label]]);
    for(let i=0;i<30;i++){
      await wait(50);
      const [state]=await send(pipe,[['get_property','user-data/cinema/subtitle-result']]);
      if(state===token+':ok')return true;
      if(state===token+':unsaved')return false;
      if(state===token+':changed')throw Error(changed);
      if(state===token+':failed')break;
    }
  }catch(error){if(error.message===changed)throw error;}
  throw Error('播放器未确认载入，请尝试手动下载');
}

function createDelivery({players,subtitles,directory}){
  const tickets=new Map(),busy=new Set();
  function ticketFor(data,{id,item,owner,sourceId,language,valid,target}){
    for(const [k,v] of tickets)if(v.expires<Date.now())tickets.delete(k);
    if(tickets.size>=128)tickets.delete(tickets.keys().next().value);
    const ticket=randomUUID();
    tickets.set(ticket,{id,item,owner,sourceId,language,valid,target,items:data.items,expires:Date.now()+600000});
    return {...data,ticket};
  }
  async function apply({ticket,resultId,pid}){
    const row=tickets.get(ticket);
    const hit=row?.items.find(s=>s.id===resultId);
    if(!row||row.expires<Date.now()||!hit||!await row.valid()||row.target?.pid!==pid)throw Error('字幕结果已失效，请重新搜索');
    const query={pid,id:row.owner,sourceId:row.sourceId};
    const target=await players.subtitleTarget(query);
    if(row.target&&!same(target,row.target))throw Error(changed);
    if(busy.has(target.pipe))throw Error('正在载入字幕，请稍候');
    busy.add(target.pipe);
    try{
      const file=await subtitles.download(row.id,resultId);
      const {bytes,ext}=chooseTrack(file,row.item,hit,row.language);
      const base=createHash('sha256').update(JSON.stringify([row.owner,row.sourceId])).digest('hex');
      const name=createHash('sha256').update(bytes).digest('hex')+'.'+ext;
      const folder=path.join(directory,base),destination=path.join(folder,name);
      if(!await row.valid()||!same(target,await players.subtitleTarget(query)))throw Error(changed);
      try{
        await fs.mkdir(folder,{recursive:true});
        await fs.writeFile(destination,bytes,{flag:'wx',mode:0o600});
      }catch(error){
        if(error.code!=='EEXIST')throw Error('无法保存字幕文件，请检查本机目录');
        const info=await fs.lstat(destination);
        if(!info.isFile()||info.size!==bytes.length||!(await fs.readFile(destination)).equals(bytes))throw Error('字幕缓存不一致，请手动检查');
      }
      if(!await row.valid())throw Error(changed);
      const saved=await load(target,destination,'SubHD · '+hit.language);
      return {ok:true,filename:file.filename.replace(/\.[^.]+$/,'.'+ext),saved};
    }finally{busy.delete(target.pipe)}
  }
  return {ticketFor,apply};
}
module.exports={targetFor,createDelivery};

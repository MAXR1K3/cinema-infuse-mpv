'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {safeTarget}=require('./webdav');
const {webdavRows}=require('./series-queue');
const hash=(...args)=>createHash('sha256').update(JSON.stringify(args)).digest('hex');
const account=c=>({kind:'webdav',server:c.url,userId:c.username});
const clean=s=>String(s||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,320);
function seriesRoot(root){
 // Keep the original escaped URL for identity; only inspect the season label.
 const leaf=/\/([^/]+)\/$/.exec(root);
 if(!leaf)return root;
 const label=decodeURIComponent(leaf[1]).trim();
 return /^(?:(?:season|s)[ ._-]*\d+|第\s*(?:\d+|[零〇一二两三四五六七八九十百]+)\s*季)$/i.test(label)?root.slice(0,leaf.index+1):root;
}
function createDavProgress({webdav,store,directory}){
 const folder=path.join(directory,'dav-series');
 const file=(c,key)=>path.join(folder,hash(c.url,c.username,key)+'.json');
 async function connection(id){
  const c=(await webdav.list()).find(c=>c.id===id);
  if(!c)throw Error('WebDAV 连接已断开');
  return c;
 }
 function validate(c,value){
  if(typeof value!=='string'||value.length>8192||!value.startsWith('/')||safeTarget(c.url,value).pathname!==value)throw Error('WebDAV 路径无效');
  return value;
 }
 const context=(c,itemId)=>({...account(c),itemId:validate(c,itemId)});
 async function progress(id,p){
  const c=await connection(id);
  await store.poll();
  return store.get(context(c,p));
 }
 async function loadRows(c,key){
  if(!key||!/^[a-f0-9]{64}$/.test(key))return [];
  try{
   const rows=JSON.parse(await fs.readFile(file(c,key),'utf8'));
   return Array.isArray(rows)&&rows.length<=3000?rows:[];
  }catch{return []}
 }
 async function prepare(c,p){
  validate(c,p);
  try{await webdav.entry(c.id,p);}
  catch{await webdav.browse(c.id,p.slice(0,p.lastIndexOf('/')+1),{refresh:true});}
  return webdav.prepare(c.id,p);
 }
 async function plan(input){
  const c=await connection(input.id);
  const first=await prepare(c,input.path);
  const saved=await store.list(account(c),{includeCompleted:true});
  let rows=webdavRows(input.series,input.path),group='';
  if(rows.length){
   rows=rows.map(({file,title,root,episode,season})=>({file:validate(c,file),root:validate(c,root),title:clean(title),episode,season}));
   const seed=rows.find(x=>x.file===input.path);
   const name=clean(seed.title.split(' · ')[0]);
   group=hash(name,seriesRoot(seed.root));
   await fs.mkdir(folder,{recursive:true});
   const target=file(c,group),tmp=target+'.'+randomUUID()+'.tmp';
   await fs.writeFile(tmp,JSON.stringify(rows));await fs.rename(tmp,target);
  }else{
   const previous=saved.find(r=>r.itemId===input.path||r.davItem?.next===input.path);
   group=previous?.davItem?.group||'';
   rows=await loadRows(c,group);
   if(!rows.some(x=>x.file===input.path)){rows=[];group='';}
  }
  rows=rows.map(x=>({...x,selected:x.file===input.path}));
  function enrich(prepared){
   const index=rows.findIndex(x=>x.file===prepared.context.itemId),row=rows[index];
   if(row)prepared.context.davItem={group,title:row.title,season:row.season,episode:row.episode,
      seriesName:clean(row.title.split(' · ')[0]),next:rows[index+1]?.file};
   return prepared;
  }
  return {c,rows,first:enrich(first),resolve:async row=>enrich(await prepare(c,row.file))};
 }
 function card(c,p,info,r,nextUp=false){
  const title=clean(info?.title||r.title||decodeURIComponent(p.split('/').pop()));
  const name=title.replace(/\.(mkv|mp4|mov|avi|m4v|ts|m2ts|webm|wmv)$/i,'').replace(/[._]+/g,' ');
  const card={source:'webdav',type:info?.group?'Episode':'Movie',id:'dav-'+hash(c.url,c.username,p).slice(0,24),title:name,
   seriesName:info?.seriesName||'',indexNumber:info?.episode,parentIndexNumber:info?.season,
   resumeSeconds:r.resumeSeconds||0,durationSeconds:r.durationSeconds||0,progress:r.progress||0,watchedAt:r.watchedAt,completed:!!r.completed,nextUp,
   dav:{id:c.id,path:p,posterPath:p}};
  return card;
 }
 async function list(recent=false){
  const result=[],connections=new Set();
  for(const c of await webdav.list()){
   const accountKey=hash(c.url,c.username);
   if(connections.has(accountKey))continue;connections.add(accountKey);
   const records=await store.list(account(c),{includeCompleted:true});
   const byPath=new Map(records.map(x=>[x.itemId,x])),seen=new Set();
   let count=0;
   for(const r of records){
    if(count>=30)break;
    const info=r.davItem;
    if(!recent && info?.group){
     if(seen.has(info.group))continue;seen.add(info.group);
     if(r.completed){
      const rows=await loadRows(c,info.group);
      const idx=rows.findIndex(x=>x.file===r.itemId);if(idx<0)continue;
      const next=rows.slice(idx+1).find(x=>!byPath.get(x.file)?.completed);
      if(!next)continue;
      result.push(card(c,next.file,{...info,...next},{...byPath.get(next.file),watchedAt:r.watchedAt},true));
      count++;continue;
     }
    }
    if(!recent && r.completed)continue;
    result.push(card(c,r.itemId,info,r));count++;
   }
  }
  return result;
 }
 return {progress,plan,list,connection};
}
module.exports={createDavProgress};

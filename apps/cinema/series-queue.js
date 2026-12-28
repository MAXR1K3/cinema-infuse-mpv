// An M3U contains display titles and opaque local addresses only. Opening an
// episode (including a revisit) creates a fresh progress and streaming session.
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const clean=text=>String(text||'').replace(/[\x00-\x1f\x7f\u2028\u2029]/g,' ').replace(/\s+/g,' ').trim().slice(0,320);
const number=n=>String(n).padStart(2,'0');
function titleOf(item){
 const season=item.parentIndexNumber,index=item.indexNumber;
 const code=(season==null?'':'S'+number(season))+(index==null?'':'E'+number(index))+
   (index!=null&&item.indexNumberEnd>index?'–E'+number(item.indexNumberEnd):'');
 return clean([code,item.title,item.seriesName].filter(Boolean).join(' · '));
}
function embyRows(selected,list){
 const rows=new Map();
 for(const x of [selected,...list]){
  if(x.type!=='Episode'||x.seriesId!==selected.seriesId||!x.embyId||x.folder||x.missing)continue;
  const season=x.parentIndexNumber,episode=x.indexNumber;
  const key=season!=null&&episode!=null?season+':'+episode:'id:'+x.embyId;
  if(!rows.has(key))rows.set(key,{item:x,title:titleOf(x),season,episode,special:!(season>0&&episode>0),selected:x.embyId===selected.embyId});
 }
 const result=[...rows.values()].sort((a,b)=>a.special-b.special||
   (a.season??Infinity)-(b.season??Infinity)||(a.episode??Infinity)-(b.episode??Infinity));
 const through=new Map();
 return result.filter(r=>{
  if(r.special)return true;
  const covered=through.get(r.season)||0;
  if(!r.selected&&r.episode<=covered)return false;
  const end=r.item.indexNumberEnd||r.episode;
  if(!r.selected&&selected.parentIndexNumber===r.season&&r.episode<selected.indexNumber&&end>=selected.indexNumber)return false;
  through.set(r.season,Math.max(end,r.episode));
  return true;
 });
}
function webdavRows(items,selected){
 if(!Array.isArray(items)||items.length>3000)return [];
 const seen=new Set(),rows=[];
 for(const x of items){
  if(typeof x?.path!=='string'||typeof x.title!=='string'||!Number.isInteger(x.episode)||
    !Number.isInteger(x.season)||typeof x.seasonRoot!=='string'||seen.has(x.path))continue;
  seen.add(x.path);
  rows.push({file:x.path,season:x.season,root:x.seasonRoot,episode:x.episode,
   title:clean(x.title),selected:x.path===selected});
 }
 return rows.some(r=>r.selected)?rows.sort((a,b)=>a.season-b.season||a.episode-b.episode):[];
}
// Stay inside the existing local index. Only explicitly numbered episodes
// with a matching title and series directory can join this playlist.
function localRows(selected,list){
 const normalize=s=>s.toLowerCase().replace(/[\s._-]+/g,' ').trim();
 function parse(item){
  const {name,dir}=path.win32.parse(item.path);
  const folder=path.win32.basename(dir).match(/^(?:(?:season|s)[ ._-]*(\d{1,3})|第\s*(\d{1,3})\s*季)$/i);
  const match=name.match(/^(.*?)(?:\b|[._\s-])(?:s(\d{1,3})[ ._-]*e|(\d{1,2})x(?=\d{1,2}(?!\d)))(\d{1,5})(?:[ ._-]*-[ ._-]*e?(\d{1,5})(?!\d|[pi]\b))?(?!\d)/i);
  const single=folder&&!match&&name.match(/^(.*?)(?:^|[ ._-])(?:e(?:p)?[ ._-]*(\d{1,5})(?!\d)|第\s*(\d{1,5})\s*集)/i);
  if(!match&&!single)return;
  const season=Number(match?match[2]||match[3]:folder[1]||folder[2]);
  const episode=Number(match?match[4]:single[2]||single[3]);
  if(folder&&season!==Number(folder[1]||folder[2]))return;
  const title=normalize((match||single)[1]);
  if(!title&&!folder)return;
  const root=folder?path.win32.dirname(dir):dir;
  const scope=JSON.stringify([root.toLowerCase(),title]);
  const end=Number(match?.[5]||episode);
  return {file:item.path,scope,season,episode,end:end>episode&&end-episode<=30?end:episode,
   title:clean(name),selected:item.path===selected.path};
 }
 const first=parse(selected);
 if(!first)return [];
 const rows=new Map();
 for(const item of [selected,...list]){
  const row=parse(item);
  if(!row||row.scope!==first.scope||(!row.season||!row.episode)!==(!first.season||!first.episode))continue;
  const key=row.season+':'+row.episode;
  if(!rows.has(key))rows.set(key,row);
 }
 const sorted=[...rows.values()].sort((a,b)=>a.season-b.season||a.episode-b.episode);
 const through=new Map();
 return sorted.filter(r=>{
  if(!r.selected&&(r.episode<=(through.get(r.season)??-1)||
     r.season===first.season&&r.episode<first.episode&&r.end>=first.episode))return false;
  through.set(r.season,r.end);return true;
 });
}
function createSeriesQueue({directory,store,port}){
 const active=new Map();
 async function startLocal(selected,list,fromBeginning,tracking){
  const rows=localRows(selected,list);
  const first=rows.findIndex(r=>r.selected);
  if(first<0)return;
  const id=randomUUID(),stem=path.join(directory,id),playlist=stem+'.m3u8',queueFile=stem+'.queue.json';
  const localEntries={},lines=['#EXTM3U'];
  const normalize=file=>file.replaceAll('\\','/');
  for(const [index,row] of rows.entries()){
   const key=createHash('sha256').update(JSON.stringify(['local',row.scope,row.season])).digest('hex');
   localEntries[normalize(row.file)]={index,title:row.title,prefs:path.join(directory,'season-'+key+'.json')};
   lines.push('#EXTINF:-1,'+row.title,row.file);
  }
  await fs.mkdir(directory,{recursive:true});
  const release=()=>{active.delete(id);return Promise.allSettled([fs.unlink(playlist),fs.unlink(queueFile)])};
  // Keep the real file path in mpv. Only the index goes to the local resolver.
  const endpoint=tracking?'http://127.0.0.1:'+port+'/api/series/'+id:undefined;
  let info;
  try{
   if(tracking){
    const files=new Set(rows.map(r=>r.file));
    const items=new Map(list.filter(item=>files.has(item.path)).map(item=>[item.path,item]));
    items.set(selected.path,selected);
    async function prepare(row,begin=false){
     const item=items.get(row.file);
     if(!item)throw Error('本地剧集已移除');
     const startSeconds=begin?0:(await tracking.progress(item)).resumeSeconds||0;
     const tracked=await store.startSession(tracking.context(item),{startSeconds});
     return {...localEntries[normalize(row.file)],file:tracked.file,subtitleFile:tracked.subtitleFile,startSeconds,local:true};
    }
    const session={async open(media){
      if(typeof media!=='string'||!/^local:\d+$/.test(media)) throw Error('无效剧集序号');
      const row=rows[Number(media.slice(6))];
      if(!row||active.get(id)!==session)throw Error('播放列表已关闭');
      await store.poll();
      return prepare(row);
    }};
    info=await prepare(rows[first],fromBeginning);
    active.set(id,session);
   }
   await fs.writeFile(playlist,lines.join('\n')+'\n','utf8');
   await fs.writeFile(queueFile,JSON.stringify({version:2,localEntries,first,fromBeginning,endpoint,info}),'utf8');
  }catch(e){await release();throw e;}
  return {...info,local:true,first,queueFile,playlist,release};
 }
 async function start({rows,initial,resolve,scope}){
  const first=rows.findIndex(r=>r.selected);
  if(first<0)throw Error('无法定位当前集');
  const id=randomUUID(),stem=path.join(directory,id);
  const local='http://127.0.0.1:'+port;
  const endpoint=local+'/api/series/'+id;
  const playlist=stem+'.m3u8',queueFile=stem+'.queue.json';
  await fs.mkdir(directory,{recursive:true});
  // File-local options are reloaded at selection time, not copied from episode one.
  const entries=new Map();
  const lines=['#EXTM3U'];
  for(const [i,row] of rows.entries()){
   // Keep the existing Emby item prefix for history and the timeline seek guard.
   const base=row.item?.embyId?'/stream/emby-'+encodeURIComponent(row.item.embyId):'';
   const media=local+base+'/series/'+id+'/'+i;
   entries.set(media,row);
   lines.push('#EXTINF:-1,'+clean(row.title),media);
  }
  async function track(row,episode){
   const {context,sourceId='',startSeconds=0,media,chapters=[]}=episode;
   const tracked=await store.startSession(context,{sourceId,startSeconds});
   const key=createHash('sha256').update(JSON.stringify([scope,row.root,row.season])).digest('hex');
   return {file:tracked.file,subtitleFile:tracked.subtitleFile,startSeconds,media,title:row.title,
    prefs:path.join(directory,'season-'+key+'.json'),chapters,special:!!row.special};
  }
  const current=[...entries.keys()][first];
  const info=await track(rows[first],initial);
  const specialAt=rows.findIndex(r=>r.special);
  const init={version:2,endpoint,current,info,specialAt:specialAt<0?undefined:specialAt};
  const cleanup=()=>Promise.allSettled([fs.unlink(playlist),fs.unlink(queueFile)]);
  try{
   await fs.writeFile(playlist,lines.join('\n')+'\n','utf8');
   await fs.writeFile(queueFile,JSON.stringify(init),'utf8');
  }catch(e){await cleanup();throw e;}
  const session={async open(media){
   const row=entries.get(media);
   if(!row||active.get(id)!==session)throw Error('播放列表已关闭');
   await store.poll();
   const episode=await resolve(row);
   if(active.get(id)!==session)throw Error('播放列表已关闭');
   return track(row,episode);
  }};
  active.set(id,session);
  return {...info,playlist,queueFile,first,release(){
   active.delete(id);
   return cleanup();
  }};
 }
 async function open(id,media){
  const session=active.get(id);
  if(!session)throw Error('播放列表已失效');
  return session.open(media);
 }
 return {start,open,startLocal};
}
module.exports={createSeriesQueue,embyRows,webdavRows,localRows,titleOf};

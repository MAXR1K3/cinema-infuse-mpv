const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const remoteAccount = context=>['emby','webdav'].includes(context.kind);
const keyFor = context => createHash('sha256').update(JSON.stringify([context.kind,remoteAccount(context) ? context.server : '',remoteAccount(context) ? context.userId : '',context.itemId])).digest('hex');
const sameAccount = (a,b) => a.kind === b.kind && (!remoteAccount(a) || (a.server === b.server && a.userId === b.userId));
const WATCHED_THRESHOLD=0.95;
function isCompleted(record) {
  return !!record && (record.completed === true || (Number.isFinite(record.positionSeconds) && Number.isFinite(record.durationSeconds) && record.durationSeconds>0 && record.positionSeconds/record.durationSeconds>=WATCHED_THRESHOLD));
}
function createProgressStore({ directory, onUpdate = async()=>{} }) {
  let ready, state, polling, writeQueue = Promise.resolve(), serial=0;
  const sessions = new Map();
  const database = path.join(directory,'progress.json');
  async function init() {
    if (!ready) ready = (async()=>{
      await fs.mkdir(directory,{recursive:true});
      try { state=JSON.parse(await fs.readFile(database,'utf8')); }
      catch(error) { if(error.code !== 'ENOENT') throw error; state={records:{},sessions:{}}; }
      state.records ||= {}; state.sessions ||= {};
      for(const row of Object.values(state.records)) serial=Math.max(serial,Number(row.latest?.order)||0);
      for(const name of await fs.readdir(directory)) {
        if(!/^[a-f0-9-]{36}\.session\.json$/i.test(name)) continue;
        try {
          const session=JSON.parse(await fs.readFile(path.join(directory,name),'utf8'));
          if(name !== `${session.id}.session.json` || Date.now()-session.createdAt > 7*86400000) continue;
          serial=Math.max(serial,session.order || session.createdAt);
          session.file=path.join(directory,`${session.id}.json`); sessions.set(session.id,session);
        } catch { /* A partial manifest is retried when a new session is registered. */ }
      }
    })();
    return ready;
  }
  async function persist() {
    const snapshot=JSON.stringify(state);
    writeQueue=writeQueue.catch(()=>{}).then(async()=>{
      const temporary=database+'.tmp'; await fs.writeFile(temporary,snapshot,'utf8'); await fs.rename(temporary,database);
    });
    return writeQueue;
  }
  async function startSession(context,{sourceId='',startSeconds=0}={}) {
    await init();
    const id=randomUUID();
    const session={id,context,sourceId,startSeconds:Number(startSeconds)||0,createdAt:Date.now(),seenPosition:false};
    serial=Math.max(serial+1,session.createdAt); session.order=serial;
    session.file=path.join(directory,`${id}.json`);
    const subtitleDirectory=path.join(directory,'subtitles');await fs.mkdir(subtitleDirectory,{recursive:true});
    session.subtitleFile=path.join(subtitleDirectory,createHash('sha256').update(JSON.stringify([keyFor(context),String(sourceId)])).digest('hex')+'.json');
    await fs.writeFile(path.join(directory,`${id}.session.json`),JSON.stringify(session),'utf8');
    sessions.set(id,session); return {id,file:session.file,subtitleFile:session.subtitleFile};
  }
  async function poll() {
    if(polling) return polling;
    polling=(async()=>{
      await init(); let changed=false;
      for(const session of sessions.values()) {
        if(state.sessions[session.id]?.stopped) {sessions.delete(session.id);continue;}
        let snapshot;
        try { snapshot=JSON.parse(await fs.readFile(session.file,'utf8')); } catch { continue; }
        if(!Number.isFinite(snapshot.position) || snapshot.position<0 || !Number.isFinite(snapshot.duration) || snapshot.duration<=0 || snapshot.position>snapshot.duration+10 || !Number.isFinite(snapshot.sequence)) continue;
        const previous=state.sessions[session.id];
        if(previous?.stopped || previous?.sequence >= snapshot.sequence) continue;
        if(!session.seenPosition && session.startSeconds>10 && snapshot.position<1 && !snapshot.completed) continue;
        session.seenPosition=true;
        const key=keyFor(session.context), prior=state.records[key] || {context:session.context,sources:{}};
        const updatedAt=(await fs.stat(session.file)).mtime.toISOString();
        const event=snapshot.event === 'stopped' ? 'stopped' : !previous ? 'start' : snapshot.event === 'pause' || snapshot.event === 'unpause' ? snapshot.event : 'progress';
        const paused=!!snapshot.paused;
        const last=prior.latest;
        // An older window cannot take progress back by ticking or closing.
        // An explicit resume/seek can take ownership even after a new visit.
        const interaction=Number.isSafeInteger(snapshot.interaction)?snapshot.interaction:0;
        const reclaim=previous && event!=='stopped' && (interaction>(previous.interaction||0) || (event==='unpause' && previous.paused));
        let order=previous?.order || session.order || session.createdAt;
        if(reclaim && last && last.owner!==session.id && updatedAt>=last.updatedAt) order=++serial;
        const stale=last && last.owner!==session.id && (last.order>order || last.updatedAt>updatedAt);
        const duplicate=event==='progress' && paused && previous?.paused &&
          previous.position===snapshot.position && previous.duration===snapshot.duration &&
          previous.completed===!!snapshot.completed && !reclaim;
        if(duplicate) continue;
        state.sessions[session.id]={sequence:snapshot.sequence,stopped:event==='stopped',interaction,
          paused,position:snapshot.position,duration:snapshot.duration,completed:!!snapshot.completed,order};
        if(Object.keys(state.sessions).length>1000) delete state.sessions[Object.keys(state.sessions)[0]];
        changed=true;
        // mpv can also flush watch_later on pause, periodically or at exit.
        // Mark that write even when this particular session lost ownership.
        prior.managedAt=Math.max(prior.managedAt||0,Date.parse(updatedAt));
        if(stale) continue;
        const record={positionSeconds:Math.min(snapshot.position,snapshot.duration),durationSeconds:snapshot.duration,
          completed:snapshot.completed === true,updatedAt,sourceId:session.sourceId,paused,owner:session.id,order};
        record.completed=isCompleted(record);
        prior.context=session.context;
        prior.latest=record;
        prior.sources[session.sourceId]=record;
        state.records[key]=prior;
        // Persistence never waits for a remote server. The callback serializes native reports.
        Promise.resolve(onUpdate({...session.context,sourceId:session.sourceId,playSessionId:session.context.playSessionId || session.id},record,event)).catch(()=>{});
      }
      if(changed) await persist();
    })().finally(()=>{polling=null});
    return polling;
  }
  function present(record) {
    if(!record) return {resumeSeconds:0,durationSeconds:0,progress:0,resumeSourceId:'',watchedAt:'',completed:false};
    const completed=isCompleted(record),resumeSeconds=completed ? 0 : record.positionSeconds;
    return {resumeSeconds,durationSeconds:record.durationSeconds,progress:completed ? 100 : Math.min(100,record.durationSeconds ? record.positionSeconds/record.durationSeconds*100 : 0),resumeSourceId:record.sourceId || '',watchedAt:record.updatedAt,completed};
  }
  async function get(context,sourceId='',remote=null) {
    await init();
    const entry=state.records[keyFor(context)];
    let record=(sourceId && entry?.sources[sourceId]) || entry?.latest;
    const remoteDate=Date.parse(remote?.lastPlayedAt || '');
    if(remote && Number.isFinite(remote.positionSeconds) && (remote.positionSeconds>0 || remote.completed) && (!record || (Number.isFinite(remoteDate) && remoteDate>Date.parse(record.updatedAt)+1000))) {
      record={...remote,updatedAt:remote.lastPlayedAt,sourceId};
    }
    return {...present(record),resumeBySource:Object.fromEntries(Object.entries(entry?.sources || {}).map(([id,r])=>[id,present(r)]))};
  }
  async function list(account,{includeCompleted=false}={}) {
    await init();
    return Object.values(state.records).filter(entry=>sameAccount(entry.context,account) && (includeCompleted || !isCompleted(entry.latest)) && entry.latest.positionSeconds>3).map(entry=>({...entry.context,...present(entry.latest)})).sort((a,b)=>b.watchedAt.localeCompare(a.watchedAt));
  }
  async function allowLegacy(context) {
    await init();
    if(context.kind !== 'emby') return true;
    if(!state.legacyOwner) {state.legacyOwner={kind:'emby',server:context.server,userId:context.userId};await persist();}
    return sameAccount(state.legacyOwner,context);
  }
  function managedWrite(context,time) {
    const last=state.records[keyFor(context)]?.managedAt;
    return !!last && Date.parse(time)<=last+1500;
  }
  return {startSession,poll,get,list,allowLegacy,managedWrite};
}
const legacyCache=new Map();
async function readWatchLater(directory,match) {
  // Index once. A changed native file is reread independently of the rest.
  // Never truncate via readdir order: the filename is a hash, not a date.
  let cache=legacyCache.get(directory);
  if(!cache){
    cache={byName:new Map(),byItem:new Map(),dirty:new Set(),refresh:0};
    legacyCache.set(directory,cache);
    try{
      const watcher=require('node:fs').watch(directory,{persistent:false},(_,name)=>{
        if(name) cache.dirty.add(name);else cache.refresh=0;
      });
      watcher.on('error',()=>{cache.refresh=0;cache.watching=false;watcher.close();});
      cache.watching=true;
      cache.watcher=watcher;
    }catch{ /* Network or missing directories use a short rescan interval. */ }
  }
  async function update(name){
    const old=cache.byName.get(name);
    if(old){
      const group=cache.byItem.get(old.key);
      group?.delete(name);if(!group?.size)cache.byItem.delete(old.key);
      cache.byName.delete(name);
    }
    try{
      const file=path.join(directory,name),stat=await fs.stat(file);
      if(!stat.isFile() || stat.size>65536)return;
      const content=await fs.readFile(file,'utf8'), start=Number(content.match(/^start=([\d.]+)\s*$/m)?.[1]);
      const media=content.match(/^#\s*(.+)\r?$/m)?.[1]?.trim();
      if(!media || !Number.isFinite(start) || start<=0)return;
      let key='path:'+media.toLowerCase();
      if(/^https?:\/\//i.test(media)){
        const url=new URL(media);
        if(!['127.0.0.1','localhost'].includes(url.hostname))return;
        key='emby:'+Number(url.port)+url.pathname;
      }
      const record={media,resumeSeconds:start,watchedAt:stat.mtime.toISOString()};
      cache.byName.set(name,{key});
      if(!cache.byItem.has(key))cache.byItem.set(key,new Map());
      cache.byItem.get(key).set(name,record);
    }catch{ /* Missing or incomplete files are retried on the next change. */ }
  }
  async function sync(){
    const dirty=cache.dirty;cache.dirty=new Set();
    if(cache.refresh<=Date.now()){
      cache.refresh=Date.now()+(cache.watching?60000:3000);
      for(const name of cache.byName.keys())dirty.add(name);
      for(const name of await fs.readdir(directory).catch(()=>[]))dirty.add(name);
    }
    const names=[...dirty];
    for(let i=0;i<names.length;i+=16) await Promise.all(names.slice(i,i+16).map(update));
  }
  if(cache.pending) await cache.pending;
  if((cache.dirty.size || cache.refresh<=Date.now()) && !cache.pending)
    cache.pending=sync().finally(()=>{cache.pending=null;});
  if(cache.pending) await cache.pending;
  const key=match.path?'path:'+match.path.toLowerCase():'emby:'+match.port+'/stream/emby-'+encodeURIComponent(match.itemId);
  return [...(cache.byItem.get(key)?.values()||[])].sort((a,b)=>b.watchedAt.localeCompare(a.watchedAt))[0] || null;
}
function closeWatchLater(directory){
  const cache=legacyCache.get(directory);
  cache?.watcher?.close();
  legacyCache.delete(directory);
}
module.exports={createProgressStore,readWatchLater,isCompleted,closeWatchLater};

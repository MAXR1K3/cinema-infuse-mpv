'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createDavProgress}=require('./dav-progress');
const {createProgressStore}=require('./progress-store');
test('WebDAV continue watching skips completed episodes and stays inside the active connection',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'cinema-dav-seasons-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const connection={id:'fixture',url:'https://storage.example/dav/',username:'alice'};
 const webdav={
  list:async()=>[connection],entry:async()=>({}),prepare:async(_,itemId)=>({context:{kind:'webdav',itemId,userId:connection.username,server:connection.url}})
 };
 const store=createProgressStore({directory});
 const dav=createDavProgress({webdav,store,directory});
 const series=[1,2,3].map(episode=>({episode,season:1,path:'/dav/Series/Season1/e'+episode+'.mkv',seasonRoot:'/dav/Series/Season1/',title:'Series · E'+episode}));
 const plan=await dav.plan({id:connection.id,path:series[0].path,series});
 assert.equal(plan.rows.length,3);
 const session=await store.startSession(plan.first.context);
 await fs.writeFile(session.file,JSON.stringify({position:96,duration:100,event:'stopped',sequence:1}));
 const watched=await dav.progress(connection.id,series[0].path);
 assert(watched.completed);
 const [next]=await dav.list();
 assert(next.nextUp);
 assert.equal(next.dav.path,series[1].path);
 const [recent]=await dav.list(true);
 assert.equal(recent.dav.path,series[0].path);
 const restore=await dav.plan({id:connection.id,path:series[1].path});
 assert.equal(restore.rows.length,3);
 assert.equal(restore.first.context.davItem.next,series[2].path);
 connection.username='bob';
 assert.deepEqual(await dav.list(true),[]);
 await assert.rejects(dav.progress(connection.id,'/outside/series.mkv'));
 await assert.rejects(dav.progress('disconnected',series[0].path));
});

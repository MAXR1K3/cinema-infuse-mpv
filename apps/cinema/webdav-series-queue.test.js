const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {collect,queue,siblings}=require('./webdav-ui');
const file=(name,dir='/tv/Show/')=>({name,path:dir+encodeURIComponent(name),video:true});
const folder=(name,dir='/tv/')=>({name,path:dir+encodeURIComponent(name)+'/',directory:true});
const roots=(group,item)=>new Map([...group.seasons.keys()].map(n=>[n,item]));

test('DAV queue keeps season order, combined files, selected rendition, verified title and actual season folder',()=>{
 const show=folder('Show'),s1='/tv/Show/Season%201/',s2='/tv/Show/S02/';
 const chosen=file('Show.S02E04.1080p.mkv',s2);
 const first=file('Show.S01E01-E02.The.Beginning.1080p.mkv',s1+'V01/');
 const last=file('Show.S02E12.2160p.DV.mkv',s2);
 const group=collect(show,[chosen,first,last,file('Show.S01E01-E02.2160p.DV.mkv',s1),
  file('Show.S02E04.2160p.mkv',s2),file('Show.S02E04.1080p.DV.mkv',s2),
  file('Show.S00E01.mkv'),file('花絮.mp4')]);
 const list=queue(group,chosen,roots(group,show),(k,row)=>row.ep===4?{title:'新的旅程'}:null);
 assert.deepEqual(list.map(e=>e.path),[first.path,chosen.path,last.path]);
 assert.deepEqual(list.map(e=>e.seasonRoot),[s1,s2,s2]);
 assert.deepEqual(list.map(e=>[e.season,e.episode,e.end]),[[1,1,2],[2,4,4],[2,12,12]]);
 assert.match(list[1].title,/S02E04.*新的旅程/);
 assert.match(list[0].title,/S01E01-E02/);
 assert.deepEqual(Object.keys(list[1]).sort(),['end','episode','path','season','seasonRoot','title']);
});
test('DAV queue prefers matching 1080p SDR over DV, isolates specials, and keeps extras single-file',()=>{
 const show=folder('Show'),first=file('Show.S01E01.1080p.mkv'),plain=file('Show.S01E02.1080p.mkv');
 const extra=file('花絮.mp4'),special=file('Show.S00E02.mkv');
 const group=collect(show,[first,extra,special,plain,file('Show.S01E02.1080p.DV.mkv'),file('Show.S00E01.mkv')]);
 const source=roots(group,show);
 assert.deepEqual(queue(group,first,source).map(e=>e.path),[first.path,plain.path]);
 assert.deepEqual(queue(group,special,source).map(e=>e.season),[0,0]);
 assert.deepEqual(queue(group,extra,source),[]);
 assert.deepEqual(queue(group,file('Other.S01E01.mkv'),source),[]);
});
test('DAV season siblings reject ambiguous duplicate roots, remakes and loosely similar titles',()=>{
 const show=folder('Orbit (2009) S01'),group=collect(show,[file('S01E01.mkv',show.path)]);
 const other=folder('Orbit (2009) S03');
 const {numbered}=siblings(group,show,[show,folder('Orbit (2024) S02'),folder('Orbital S05'),folder('Season 6'),
  folder('Orbit (2009) S04 720p'),folder('Orbit (2009) S04 1080p'),other],'TV');
 assert.deepEqual(numbered,[[3,other]]);
 const bare=folder('Season 2','/tv/Orbit/');
 assert.equal(siblings(group,show,[bare],'Orbit (2009)').numbered[0][1].path,bare.path);
});
test('DAV fansub groups and flat directory seasons retain distinct group IDs',()=>{
 const item=folder('合集 S01'),a=file('[Studio] One Title [01][1080P].mkv',item.path);
 const group=collect(item,[a,file('[Studio] One Title [02][1080P].mkv',item.path),file('[Studio] Other Title [01][1080P].mkv',item.path)]);
 const list=queue(group,a,roots(group,item));
 assert.equal(list.length,2);
 assert.ok(list.every(v=>v.title.includes('One Title')&&v.season===list[0].season&&v.season<=-3));
});
test('DAV queue limit never loses the chosen file in a large season',()=>{
 const show=folder('Show'),files=Array.from({length:3004},(_,i)=>file('Show.S01E'+(i+1)+'.mkv'));
 const group=collect(show,files),list=queue(group,files.at(-1),roots(group,show));
 assert.equal(list.length,3000);assert.equal(list.at(-1).path,files.at(-1).path);
});
test('DAV long paths stay within the request byte limit and keep the selected episode',()=>{
 const show=folder('Show','/tv/'+'a'.repeat(2200)+'/');
 const files=Array.from({length:1100},(_,i)=>file('Show.S01E'+(i+1)+'.mkv',show.path));
 const selected=files[580],group=collect(show,files),series=queue(group,selected,roots(group,show));
 assert.ok(series.some(e=>e.path===selected.path));
 assert.ok(Buffer.byteLength(JSON.stringify({id:'c',path:selected.path,series}))<4*1024*1024);
});

class Element{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.attrs={};this.classList={toggle(){},add(){},remove(){}};this.dataset={};this.value='';}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 insertBefore(node,ref){this.append(node);}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 get isConnected(){return !!this.parent;}
 get firstElementChild(){return this.children[0];}
 addEventListener(name,fn){this.events[name]=fn;}
 setAttribute(k,v){this.attrs[k]=v;}
 showModal(){this.open=true;}
 close(){this.open=false;this.events.close?.();}
 querySelector(query){for(const node of this.children){if(node.tag===query)return node;const child=node.querySelector(query);if(child)return child;}}
 querySelectorAll(){return [];}
 contains(){return false;}
}
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
async function browserFixture(initial,dirs){
 const nodes=new Map();
 function get(k){if(!nodes.has(k))nodes.set(k,new Element('div'));return nodes.get(k);}
 const document={querySelector:get,querySelectorAll:()=>[],createElement:tag=>new Element(tag),body:new Element('body')};
 const sent=[];
 const fetch=async(route,options)=>{
  const u=new URL(route,'http://localhost'),name=u.pathname.slice('/api/webdav/'.length);
  let value;
  if(name==='connections')value={connections:[{id:'dav',name:'test'}]};
  if(name==='browse')value={connection:{id:'dav'},...(u.searchParams.get('path')?dirs.get(u.searchParams.get('path')):initial)};
  if(name==='folder')value={complete:true,items:dirs.get(u.searchParams.get('path')).items};
  if(name==='play'){sent.push(JSON.parse(options.body));value={title:'test'};}
  assert.ok(value,route);
  return {ok:true,json:async()=>value};
 };
 const window={location:{href:'http://localhost/'},createDavImageQueue:()=>({clear(){},observe(){}}),davMediaLabel:name=>({title:name}),scrollTo(){}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'webdav-ui.js'),'utf8'),{document,fetch,window,URL,URLSearchParams,AbortController,TextEncoder,localStorage:{getItem:()=>null},history:{replaceState(){}}});
 await get('#webdav-nav').events.click();await settle();
 return {get,sent};
}
test('DAV dialog and source picker pass all matching seasons without filtering out hidden episodes',async()=>{
 const one=folder('Show S01'),two=folder('Show S02');
 const first=file('Show.S01E01.1080p.mkv',one.path),second=file('Show.S01E02.1080p.mkv',one.path),third=file('Show.S02E01.1080p.mkv',two.path);
 const roots=new Map([[one.path,{items:[first,second,file('Show.S01E02.2160p.mkv',one.path)]}],[two.path,{items:[third]}]]);
 const {get,sent}=await browserFixture({path:'/tv/',breadcrumbs:[{name:'TV',path:'/tv/'}],items:[one,two]},roots);
 await get('#dav-files').children[0].children[0].events.click();
 const grid=get('#dav-series').children[1].children[2];
 const query=get('#dav-series').children[1].children[0].children[1].children[0].children[1];
 query.value='2';query.events.input();assert.equal(grid.children.length,1);
 await grid.children[0].events.click();
 const versions=get('#dav-versions').children[1].children;
 await versions[1].events.click();await settle();
 assert.equal(sent[0].path,second.path);
 assert.deepEqual(sent[0].series.map(e=>e.path),[first.path,second.path,third.path]);
 assert.deepEqual(sent[0].series.map(e=>e.seasonRoot),[one.path,one.path,two.path]);
});
test('DAV raw file action discovers sibling Season folders beneath a show and retains the current path',async()=>{
 const parent=folder('Orbit'),one=folder('Season 1',parent.path),two=folder('Season 2',parent.path);
 const first=file('01.mp4',one.path),second=file('02.mp4',one.path),third=file('01.mp4',two.path);
 const dirs=new Map([[parent.path,{items:[one,two],breadcrumbs:[parent],path:parent.path}],[two.path,{items:[third]}]]);
 const {get,sent}=await browserFixture({path:one.path,breadcrumbs:[parent,one],items:[first,second]},dirs);
 await get('#dav-files').children[1].children[0].events.click();
 assert.equal(sent[0].path,second.path);
 assert.deepEqual(sent[0].series.map(e=>e.path),[first.path,second.path,third.path]);
});

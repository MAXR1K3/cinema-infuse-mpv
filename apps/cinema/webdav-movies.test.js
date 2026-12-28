const test=require('node:test');
const assert=require('node:assert/strict');
const {DavMovie:m}=require('./webdav-posters');
const file=(name,size=2e9,prefix='/dav/')=>({name,path:prefix+name,size,video:true});
const folder=name=>({name,directory:true,path:'/dav/'});
const hit=(title,year='2023')=>({type:'Movie',id:'emby-111',year,title,poster:true,overview:'Plot'});

test('Movie names keep numeric titles and disregard release metadata and year decorations',()=>{
 assert.equal(m.label(file('1917.2019.2160p.DV.mkv')).title,'1917');
 assert.equal(m.label(file('2001.A.Space.Odyssey.1968.1080p.mkv')).year,'1968');
 assert.equal(m.label(folder('【影视站 www.example.com】小城故事 (2020) {tmdb-123}')).title,'小城故事');
 assert.deepEqual(m.label(file('小城故事.Small.Town.2023.WEB-DL.mkv')).aliases,['小城故事','Small Town','小城故事 Small Town']);
});
test('WebDAV combines editions only for a common title, preserving exact paths and excluding samples',()=>{
 const a=file('The.Road.2019.1080p.WEB.mkv'),b=file('The.Road.2019.2160p.DV.mkv',21e9,'/dav/%23%23/');
 const g=m.identify(folder('旅途 (2019)'),[a,b,file('The.Road.2019.sample.mkv')]);
 assert.deepEqual(g.files,[b,a]);assert.equal(g.title,'旅途');
 assert.equal(m.identify(folder('Movies'),[a,file('Elsewhere.2019.1080p.WEB.mkv')]),null);
 assert.equal(m.identify(folder('Movies'),[a,file('The.Road.1991.1080p.mkv')]),null);
});
test('Episode names, numbered folders and featurettes stay out of movie details',()=>{
 for(const name of ['Series.S02E03.mkv','Series.2020.HEVC.S01.01 开始.mkv','剧名S01E02.mkv','第十三集.mkv','[Team][Anime][12][1080p].mkv','02.mp4','Trailer.mp4']){
  assert.equal(m.identify(null,[file(name)]),null,name);
 }
});
test('Only a dominant Blu-ray stream can be preselected; split titles retain manual browse',()=>{
 const disc=folder('The Movie (2023)'),stream=(n,size)=>file(n+'.m2ts',size,'/dav/BDMV/STREAM/');
 const a=stream('00001',1e9),b=stream('00005',20e9);
 assert.deepEqual(m.identify(disc,[a,b]).files,[b]);
 assert.equal(m.identify(disc,[a,stream('00002',1.5e9)]),null);
});
test('Movie lookup checks title, original title, type and year, without using the first search result',async()=>{
 const movie=m.identify(null,[file('The.River.2023.mkv')]);
 const entry=hit('河流'),other={...hit('河流2'),id:'emby-222'};
 const full={...entry,ratingLinks:[{key:'imdb',mode:'search',url:'https://www.imdb.com/find/?q=The%20River%202023'}]};
 const items=[other,{...entry,type:'Series'},hit('The River','1990'),entry];
 const resolved=await m.lookup(movie,async route=>route.startsWith('search')?{items}:route==='item/111'?full:other);
 assert.equal(resolved,full);
 assert(!m.sameTitle(movie,{...full,year:'1999'}));
 assert(!m.sameTitle(movie,{...full,type:'Episode'}));
 assert(!m.sameTitle(movie,{...full,ratingLinks:[]}));
});
test('Unrelated same-title candidates require confirmation; validated duplicate copies prefer richer data',()=>{
 const movie=m.identify(null,[file('旅途.2023.mkv')]);
 const first={...hit('旅途'),runtimeMinutes:120,sources:[{size:1028976500}]};
 const second={...first,id:'emby-2',people:[{type:'Actor',name:'X'}],rating:8};
 assert.equal(m.choose(movie,[first,{...second,sources:[]}]),null);
 assert.equal(m.choose(movie,[first,second]),second);
 assert.equal(m.choose(movie,[first,{...second,runtimeMinutes:89}]),null);
});
test('A pinned match must remain the exact selected movie',async()=>{
 const pin={query:'旅途',title:'旅途',id:'emby-111',year:'2023'};
 const entry=hit('旅途');
 const resolve=x=>m.lookup({},async r=>r.startsWith('search')?{items:[x]}:x,pin);
 assert.equal(await resolve(entry),entry);
 assert.equal(await resolve({...entry,id:'emby-222'}),null);
 assert.equal(await resolve({...entry,year:'2022'}),null);
});
test('Enrichment cannot replace WebDAV identity, files, versions, resume identity or favorite state',()=>{
 const local={source:'webdav',id:'d1',dav:{files:[file('A.mkv')]},sources:[{id:'dav-0'}],recommendedSourceId:'dav-0'};
 const data=m.enrich(local,{...hit('作品'),source:'emby',sources:[{id:'remote'}],recommendedSourceId:'remote',resumeSeconds:300,favorite:true,people:[{name:'演员'}]});
 for(const k of Object.keys(local))assert.equal(data[k],local[k]);
 assert.equal(data.people[0].name,'演员');
 assert.equal(data.resumeSeconds,undefined);assert.equal(data.favorite,undefined);
 assert.equal(data.artId,'emby-111');assert.equal(data.embyId,'111');
});

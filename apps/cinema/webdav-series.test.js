const test=require('node:test');
const assert=require('node:assert/strict');
const {collect,folder,matchSeries,matchEpisodes}=require('./webdav-ui.js');
const file=(name,dir='/tv/')=>({name,path:dir+name,video:true});
const family={name:'恶搞之家 第三季[全22集][简繁英字幕].Family.Guy.S03.1080p.DSNP.WEB-DL.AAC.2.0.H.264-BlackTV'};

test('WebDAV recognizes a bilingual release folder and sorts by numeric episode',()=>{
 const names=['Family.Guy.S03E12.The.Twelve.1080p.WEB-DL.mkv','Family.Guy.S03E01.The.Thin.White.Line.1080p.DSNP.WEB-DL.AAC.2.0.H.264-BlackTV.mkv'];
 const g=collect(family,names.map(n=>file(n,'/tv/Season%203/')));
 assert.equal(g.lookup,'恶搞之家');
 assert.equal(g.first,3);
 assert.deepEqual(g.seasons.get(3).map(e=>[e.ep,e.label]),[[1,'The Thin White Line'],[12,'The Twelve']]);
});
test('WebDAV groups same-episode versions while preserving the original WebDAV paths',()=>{
 const high=file('Show.S02E04.2160p.DV.mkv','/tv/%23%23%20a/'),low=file('Show.S02E04.1080p.mkv');
 const g=collect({name:'Show'},[low,high,file('Show.S01E04.mkv'),file('Show.S00E01.mkv')]);
 assert.deepEqual([...g.seasons.keys()],[1,2,0]);
 assert.deepEqual(g.seasons.get(2)[0].files,[high,low]);
 assert.equal(g.seasons.get(2)[0].files[0].path,'/tv/%23%23%20a/Show.S02E04.2160p.DV.mkv');
});
test('WebDAV reads Chinese season and episode numbers and keeps bonus material separate',()=>{
 const g=collect({name:'例剧 第十二季'},[file('第十九集 终点.mp4'),file('第2话 起点.mp4'),file('花絮.mp4')]);
 assert.deepEqual(g.seasons.get(12).map(x=>x.ep),[2,19]);
 assert.equal(g.seasons.get(-2)[0].files[0].name,'花絮.mp4');
 assert.equal(folder('例剧 第二季').season,2);
});
test('WebDAV infers numbered files from their season directory and keeps episode ranges intact',()=>{
 const g=collect({name:'Show'},[file('03.mp4','/show/Season%202/'),file('S02E01-E02.mp4'),file('2x04.Trailer.1080p.mkv'),file('EP05.mp4','/show/Season%202/')]);
 assert.deepEqual(g.seasons.get(2).map(x=>[x.ep,x.end]),[[1,2],[3,3],[4,4],[5,5]]);
});
test('WebDAV leaves unrelated shows and ordinary movie folders in the regular picker',()=>{
 assert.equal(collect({name:'精选'},[file('A.S01E01.mkv'),file('B.S01E02.mkv')]),null);
 assert.equal(collect({name:'电影'},[file('2025.mkv'),file('01.mkv'),file('剪辑版.1080p.mp4')]),null);
});
test('WebDAV avoids assigning an ambiguous, partial or wrong-year Emby title',()=>{
 const a={id:'emby-1',title:'Show',type:'Series',year:1999},b={...a,id:'emby-2',year:2010};
 assert.equal(matchSeries([a,b],{lookup:'Show'}),null);
 assert.equal(matchSeries([a,b],{lookup:'Sho'}),null);
 assert.equal(matchSeries([a,b],{lookup:'Show',year:'2000'}),null);
 assert.equal(matchSeries([a,b],{lookup:'Show',year:folder('Show (1999) S01').year}),a);
 assert.equal(folder('1899 S01').title,'1899');
});
test('WebDAV only accepts unique episodes for the exact show, season ID and indices',()=>{
 const show={id:'emby-7'},season={id:'emby-10',indexNumber:3};
 const e={id:'emby-11',type:'Episode',seriesId:'7',seasonId:'10',parentIndexNumber:3,indexNumber:1};
 const m=matchEpisodes([e,{...e,indexNumber:2,seasonId:'11'},{...e,indexNumber:3,seriesId:'9'},
  {...e,indexNumber:4,parentIndexNumber:2},{...e,indexNumber:null},{...e,indexNumber:5},{...e,indexNumber:5,id:'emby-12'}],show,season);
 assert.equal(m.size,2);
 assert.equal(m.get(1),e);
 assert.equal(m.get(5),null);
});

test('Subgroup releases support brackets, subtitles, revision tags, episode suffixes and bonus material',()=>{
 const names=['[Team][Another Show][03集][1080P].mp4','[Team][Another Show][01v2][1080P].mkv',
  '[Team][Another Show][02 END][720P].mp4','[Team][Another Show][NCOP][1080P].mp4',
  '[Team][Another Show][menu][01][1080P].mkv','[Team][Another Show][PV][02].mp4'];
 const g=collect({name:'另一部剧 (2021)'},names.map(n=>file(n,'/tv/Season%201/')));
 assert.deepEqual(g.seasons.get(1).map(e=>e.ep),[1,2,3]);
 assert.equal(g.seasons.get(-2).length,3);
 assert.equal(g.lookup,'另一部剧');
});
test('Release group labels, bilingual folders and standalone season tags do not become the title',()=>{
 const item={name:'[Studio-Raws][漫游计划 第一季][01-12TV全集][1080P]'};
 const g=collect(item,[file('[Team][Orbit S01][02][HEVC].mkv'),file('[Team][Orbit S01][01][HEVC].mkv')]);
 assert.equal(g.title,'漫游计划');
 assert.equal(g.first,1);
 assert.equal(folder('漫游计划.Orbit.2018.1080p').title,'漫游计划');
 assert.equal(folder('漫游计划 01 26全集+特典').title,'漫游计划');
 assert.equal(folder('请回到1999 (2021) {tmdb-55}').title,'请回到1999');
});
test('Dash and ordinal numbering prefer explicit season over a misleading common container',()=>{
 const g=collect({name:'旅程第二季'},[file('Journey 2nd Season - 01 (BDRip 1280x720).mp4','/show/Season%201/'),
  file('Journey 2nd Season - 02 (BDRip 1280x720).mp4','/show/Season%201/')]);
 assert.deepEqual([...g.seasons.keys()],[2]);
 assert.deepEqual(g.seasons.get(2).map(r=>r.ep),[1,2]);
 const plain=collect({name:'旅程'},[file('[Group] Journey - 01 [1080p].mkv'),file('[Group] Journey - 02 [1080p].mkv')]);
 assert.equal(plain.first,1);
});
test('Mixed-language release names and year prefixes group together across seasons',()=>{
 const g=collect({name:'新剧 (2020)'},[file('Example.Show.2020.S01E02.1080p.mp4'),file('新剧.Example.Show.S02E01.mkv')]);
 assert.deepEqual([...g.seasons.keys()],[1,2]);
 assert.equal(collect({name:'合集'},[file('A.S01E01.mkv'),file('B.S02E01.mkv')]),null);
});
test('Number-only arc folders retain the exact arc title for Emby season lookup',()=>{
 const g=collect({name:'归途：远行篇[bangumiid=001]'},[file('03.mkv'),file('S01e02.mkv'),file('01.mkv')]);
 assert.equal(g.lookup,'归途');
 assert.equal(g.arc,'远行篇');
 assert.deepEqual(g.seasons.get(g.first).map(r=>r.ep),[1,2,3]);
 assert.equal(collect({name:'动画'},[file('01.mp4'),file('2025.mp4')]),null);
});
test('Numbering inside season folders supports parentheses, S01.01 and absolute numbers',()=>{
 const g=collect({name:'旅程'},[file('Journey.2009.1080p.AAC (2).mp4','/tv/Season%2001/'),file('Journey.S01.01 开始.mkv')]);
 assert.deepEqual(g.seasons.get(1).map(r=>r.ep),[1,2]);
 const abs=collect({name:'[Test Show][278-300 END]'},[file('[Team][Test Show][278].mkv','/tv/Season%203/'),file('[Team][Test Show][279].mkv','/tv/Season%203/')]);
 assert.deepEqual(abs.seasons.get(3).map(r=>r.ep),[278,279]);
});
test('Independent sub-series with overlapping episode numbers do not become alternate encodes',()=>{
 const g=collect({name:'动画合集'},[file('[Studio] One Title [01][1080P].mkv','/show/S01/'),file('[Studio] Another Title [01][1080P].mkv','/show/S01/')]);
 assert.equal(g.titles.size,2);
 for(const rows of g.seasons.values())assert.equal(rows[0].files.length,1);
});
test('Opening sequences alone never become episodes',()=>{
 assert.equal(collect({name:'电视剧 01 25全集'},[file('[A][NCOP][01].mkv'),file('[A][NCED][02].mkv')]),null);
});

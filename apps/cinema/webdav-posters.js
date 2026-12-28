// Shared naming rules; never infer a different movie from a partial title match.
function davMediaLabel(name,directory=false){
 const stem=String(name).replace(directory?/$^/:/\.[^.]+$/,'');
 const year=stem.match(/(?:^|[.\s_([\]-])((?:19|20)\d{2})(?=[.\s_)\]-]|$)/);
 let subject=(year?stem.slice(0,year.index):stem).replace(/^[『【\[][^』】\]]*(?:影视站|资源站|下载站|www\.|https?:\/\/)[^』】\]]*[』】\]]\s*/i,'');
 let first;
 while((first=subject.match(/^[\[【]([^\]】]+)[\]】]/))){
  if(/[\p{L}]/u.test(first[1]) && !/(?:字幕|全集|\d{3,4}p|HEVC|BDRip|WEB.?DL|BT下载|Raws|压制组)/i.test(first[1])){subject=first[1];break;}
  subject=subject.slice(first[0].length).trim();
 }
 let title=subject.split(/[\[【]/)[0].replace(/[._]+/g,' ').replace(/\b(?:2160p|1080p|720p|WEB.?DL|BluRay|HEVC)\b.*$/i,'').trim();
 const episode=title.match(/\bS\d{1,2}(?:E\d{1,3})?\b/i);if(episode && episode.index>0)title=title.slice(0,episode.index).trim();
 const chineseSeason=title.match(/第[零一二三四五六七八九十百\d]+季/);if(chineseSeason && chineseSeason.index>0)title=title.slice(0,chineseSeason.index).trim();
 title=title.replace(/[\s([\]-]+$/,'').trim();
 return {title:title || stem,year:year?.[1] || '',episode:episode?.[0]?.toUpperCase() || chineseSeason?.[0] || ''};
}
function chooseDavPoster(entry,siblings){
 const images=siblings.filter(x=>!x.directory && /\.(jpe?g|png|webp)$/i.test(x.name)),stem=(entry.directory?entry.name:entry.name.replace(/\.[^.]+$/,'')).toLowerCase();
 const names=entry.directory?['poster','folder','cover',stem+'-poster',stem+'.poster',stem]:[stem+'-poster',stem+'.poster',stem];
 if(!entry.directory && siblings.filter(x=>x.video).length===1)names.push('poster','folder','cover');
 for(const name of names){const match=images.find(x=>x.name.replace(/\.[^.]+$/,'').toLowerCase()===name);if(match)return match;}
 return null;
}
function davMetadataLabels(entry){
 const label=davMediaLabel(entry.name,entry.directory);
 const generic=value=>!/[\p{L}]/u.test(value) || /^(?:(?:s\d{1,2})?(?:e\d{1,3})?|season\s*\d+|specials|第[零一二三四五六七八九十百\d]+[季集]|ep?\s*\d+)$/i.test(value);
 if(!generic(label.title))return [label];
 if(entry.directory)return [];
 const names=String(entry.path || '').split('/').filter(Boolean).slice(0,-1).reverse().slice(0,3);
 for(const name of names){let decoded;try{decoded=decodeURIComponent(name);}catch{continue;}const parent=davMediaLabel(decoded,true);if(!generic(parent.title))return [parent];}
 return [];
}
function matchDavMetadata(label,candidates){
 const key=s=>String(s || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu,'');
 const matches=candidates.filter(x=>['Movie','Series'].includes(x.Type) && x.ImageTags?.Primary && [x.Name,x.OriginalTitle].some(name=>key(name)===key(label.title)) && (!label.year || String(x.ProductionYear)===label.year || (x.Type==='Series' && label.episode && Number(x.ProductionYear)>0 && Number(x.ProductionYear)<=Number(label.year))));
 return matches.length===1?matches[0]:null;
}
if(typeof module!=='undefined')module.exports={davMediaLabel,chooseDavPoster,matchDavMetadata,davMetadataLabels};
if(typeof window!=='undefined')window.davMediaLabel=davMediaLabel;


// Movie identity and local playback are independent. Never copy a catalog
// media source, progress key or path into a WebDAV movie.
const DavMovie=(()=>{
 const key=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{S}\s]/gu,'');
 const technical=/(?:^|[.\s_[(-])(?:[48]K|(?:HD)?\d{3,4}[ip]|UHD|REMUX|BD(?:REMUX|RIP)|Blu[ .-]?ray|WEB(?:[ ._-]?(?:DL|Rip))?|IMAX|PROPER|REPACK|HDTV|HEVC|H[. ]?26[45]|[Xx]26[45]|AVC|AAC|DSNP|AMZN|HDR(?:10\+?)?|DV|DOVI|DTS|TRUEHD|ATMOS|国版蓝光|蓝光原盘|中文字幕|中英双字|导演剪辑版)(?=$|[\s._[\]()+-])/i;
 const episode=/(?:^|[.\s_[(-]|(?<=\p{Script=Han}))(?:s\d{1,2}(?:[ ._-]*e(?:p)?\d+|[ ._-]+\d{1,3})|(?:EP?|Episode)[ ._-]*\d{1,4}|\d{1,2}x\d{1,3})(?=$|[^0-9])|第\s*[零〇一二两三四五六七八九十百\d]+\s*[季集话話回]|[【[]\d{1,3}(?:v\d+)?(?:集|话|END)?[\]】]/iu;
 const bonus=/(?:^|[./\s_[(-])(?:samples?|trailers?|extras?|featurette|bonus|behind.the.scenes|NCOP|NCED|menu|PV|预告片|花絮|特典映像)(?=$|[./\s_\])\d-])/i;
 const generic=/^(?:films?|movies?|经典|电影|影片|视频|正片|feature|main|video|BDMV|STREAM|disc\s*\d+|classic|anime|drama|4k|1080p|#recycle)$/i;
 const tidy=s=>s.replace(/[._]+/g,' ').replace(/^[\s[\]()【】\-]+|[\s[\]()【】\-]+$/g,'').replace(/\s+/g,' ').trim();
 function label(entry){
  let stem=entry.name.normalize('NFKC').replace(entry.directory?/$^/:/\.[^.]+$/,'')
    .replace(/^[『【\[][^』】\]]*(?:影视站|资源站|下载站|发布|www\.|https?:\/\/|字幕组|Raws)[^』】\]]*[』】\]]*\s*/i,'')
    .replace(/[{【\[]\s*(?:tmdb|bangumi|imdb|douban)(?:id)?\s*[-= ]\s*\w+\s*[}】\]]/gi,'').trim();
  const yearMatch=[...stem.matchAll(/(?:^|[\s._([\-])((?:18|19|20)\d{2})(?=$|[\s._)\]\-])/g)].find(m=>key(stem.slice(0,m.index))&&+m[1]<=new Date().getFullYear()+3);
  const year=yearMatch?.[1]||'';
  if(year)stem=stem.slice(0,yearMatch.index);
  stem=stem.split(technical)[0].replace(/^[[【]([^\]】]+)[\]】]/,'$1').split(/[[【]/)[0];
  const full=tidy(stem.replace(/(?:[ ._-]+)(?:EXTENDED|DIRECTOR.?S.CUT|THEATRICAL|UNRATED|REMASTERED|国语中字|简繁中字).*$/i,''));
  const split=full.match(/^(.+?\p{Script=Han})\s+([A-Za-z][A-Za-z0-9 :&'!-]+)$/u);
  const aliases=[...new Set(split?[split[1],split[2],full]:[full])].filter(s=>key(s)&&!generic.test(s)&&!/[\\/@?=]|www\.|https?:|资源站|下载站/i.test(s));
  return {title:aliases[0]||'',year,aliases};
 }
 function isExtra(f,folder){
  let path=folder?f.path.slice(folder.path.length):f.name;
  try{path=decodeURIComponent(path);}catch{}
  return bonus.test(path)||/www\.|下载请访问|影视下载网站/i.test(f.name);
 }
 function rank(f){
  return (/4320p|8k/i.test(f.name)?5:/2160p|4k|UHD/i.test(f.name)?4:/1080[pi]/i.test(f.name)?3:/720p/i.test(f.name)?2:0)*10+
   (/HDR|DoVi|Dolby[ ._-]?Vision|\bDV\b/i.test(f.name)?2:0)+(/remux/i.test(f.name)?1:0);
 }
 function identify(folder,files){
  if(!files.length||folder&&episode.test(folder.name))return null;
  let main=files.filter(f=>!isExtra(f,folder));
  if(!main.length||main.some(f=>episode.test(f.name)))return null;
  let disc=false;
  if(main.every(f=>/^\d{5}\.m2ts$/i.test(f.name))){
   if(!folder||!main.every(f=>/\/BDMV\/STREAM\//i.test(f.path)))return null;
   main.sort((a,b)=>b.size-a.size);
   // A multipart disc cannot be reconstructed by playing independent clips.
   if(!main[0].size||main.length>1&&main[0].size<3*main[1].size)return null;
   main=main.slice(0,1);disc=true;
  }else if(main.some(f=>/^(?:\d{1,5}|(?:VTS|part|cd|disc)[._ -]?\d+)\./i.test(f.name)&&!label(f).year))return null;
  if(main.length>16)return null;
  const dir=folder?label(folder):null,labels=disc?[]:main.map(label);
  if(labels.some(x=>x.year&&labels[0].year&&x.year!==labels[0].year))return null;
  if(labels.length>1&&!labels.every(x=>x.aliases.some(a=>labels[0].aliases.some(b=>key(a)===key(b)))))return null;
  const file=labels[0],compatible=dir?.title&&(!file?.year||dir.year===file.year||dir.aliases.some(a=>file.aliases.some(b=>key(a)===key(b))));
  const root=compatible?dir:file;
  if(!root?.title)return null;
  const aliases=[...new Set([...root.aliases,...(file?.aliases||[])])];
  const year=file?.year||root.year;
  if(!year&&(/^(?:\d{1,3}|s\d+|ep?\d+|season\s*\d+)$/i.test(root.title)||main.length>1&&!folder))return null;
  main.sort((a,b)=>rank(b)-rank(a)||(b.size||0)-(a.size||0));
  return {title:root.title,year,aliases,files:main,disc};
 }
 function original(item){
  if(item.originalTitle)return item.originalTitle;
  // Older Cinema responses expose the original on the local IMDb search link.
  // Read its query as text only. Never navigate to it or use an external request.
  const link=item.ratingLinks?.find(x=>x.key==='imdb'&&x.mode==='search');
  if(!link?.url)return '';
  try{
   const url=new URL(link.url);
   if(url.hostname!=='www.imdb.com'||url.pathname!=='/find/')return '';
   const q=url.searchParams.get('q')||'';
   return item.year&&q.endsWith(' '+item.year)?q.slice(0,-5):q;
  }catch{return '';}
 }
 function sameTitle(movie,x){
  return x.type==='Movie'&&!!x.id&&(!movie.year||String(x.year)===movie.year)&&
   [x.title,original(x)].some(t=>t&&movie.aliases.some(a=>key(t)===key(a)));
 }
 function choose(movie,details){
  const hits=details.filter(x=>sameTitle(movie,x));
  if(hits.length<2)return hits[0]||null;
  // Duplicate editions are accepted only with corroborating identity evidence.
  const identity=x=>x.ratingLinks?.find(l=>l.key==='imdb'&&l.mode==='direct')?.url?.match(/tt\d{5,12}/)?.[0];
  const credits=x=>new Set((x.people||[]).filter(p=>p.type==='Actor'||p.type==='Director').map(p=>key(p.nameZh||p.name)).filter(Boolean));
  const first=hits[0],people=credits(first);
  if(!hits.slice(1).every(x=>{
   if(!first.year||x.year!==first.year)return false;
   if(identity(first)&&identity(x))return identity(first)===identity(x);
   if(!first.runtimeMinutes||!x.runtimeMinutes||Math.abs(x.runtimeMinutes-first.runtimeMinutes)>5)return false;
   if(key(first.title)===key(x.title)){
    if(first.sources?.some(a=>a.size>10000000&&x.sources?.some(b=>b.size===a.size)))return true;
    const shared=new Set((x.genres||[]).filter(g=>first.genres?.includes(g)));
    if(movie.year&&Math.abs(x.runtimeMinutes-first.runtimeMinutes)<=1&&shared.size>=4)return true;
   }
   return [...credits(x)].filter(name=>people.has(name)).length>=2;
  }))return null;
  const quality=x=>(x.poster?100:0)+(x.backdrop?50:0)+(x.overview?40:0)+(identity(x)||x.rating?35:0)+(x.people?.length||0);
  return hits.sort((a,b)=>quality(b)-quality(a))[0];
 }
 function enrich(item,remote){
  if(!remote?.id||remote.type!=='Movie')return item;
  const {title,year,poster,backdrop,overview,genres,rating,ratings,ratingLinks,runtimeMinutes,officialRating,tagline,people}=remote;
  return {...item,title,year,poster,backdrop,overview,genres,rating,ratings,ratingLinks,runtimeMinutes,officialRating,tagline,people,
   embyId:remote.id.replace(/^emby-/,''),artId:remote.id};
 }
 async function lookup(movie,read,pin){
  const seen=new Set(),queries=pin?[pin.query]:movie.aliases.slice(0,3);
  for(const q of queries){
   if(!q||q.length>110)continue;
   const page=await read('search?q='+encodeURIComponent(q));
   const candidates=page.items.filter(x=>x.type==='Movie'&&x.id&&!seen.has(x.id)&&
    (pin?x.id===pin.id&&x.title===pin.title&&x.year===pin.year:!movie.year||String(x.year)===movie.year));
   const exact=pin?[]:candidates.filter(x=>sameTitle(movie,x));
   const subset=pin?candidates:exact.length?exact:/[a-z]/i.test(q)?candidates.slice(0,3):[];
   if(subset.length>4)return null;
   const hits=[];
   for(const hit of subset){
    seen.add(hit.id);
    const data=await read('item/'+encodeURIComponent(hit.id.replace(/^emby-/,'')));
    if(data.id!==hit.id||data.type!=='Movie'||data.title!==hit.title||data.year!==hit.year)continue;
    if(pin)return data;
    if(sameTitle(movie,data))hits.push(data);
   }
   if(hits.length)return choose(movie,hits);
  }
  return null;
 }
 return {identify,key,label,original,sameTitle,choose,enrich,lookup};
})();
if(typeof module!=='undefined')module.exports.DavMovie=DavMovie;
if(typeof window!=='undefined')window.DavMovie=DavMovie;

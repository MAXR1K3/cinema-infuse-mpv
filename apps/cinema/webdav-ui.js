// File identity is always the WebDAV path. The catalog supplies display data only.
const DavSeries=(()=>{
 const digits='零一二三四五六七八九';
 function number(value){
  if(value==null)return null;
  if(/^\d+$/.test(value))return Number(value);
  let total=0,n=0;
  for(const c of value.replace(/〇/g,'零').replace(/两/g,'二')){
   if(c==='百'||c==='十'){total+=(n||1)*(c==='百'?100:10);n=0;}
   else n=n*10+digits.indexOf(c);
  }
  return total+n;
 }
 const cn='[零〇一二两三四五六七八九十百\\d]+';
 const seasonRe=new RegExp('第\\s*('+cn+')\\s*季|(?:^|[\\s._\\[(\\-])(?:season[ ._-]*|s)(\\d{1,2})(?=$|[^a-z0-9]|e\\d)','i');
 const partRe=new RegExp('第\\s*('+cn+')\\s*[集话話回]');
 const clean=s=>s.replace(/[._]+/g,' ').replace(/^[\s[\]()【】\-]+|[\s[\]()【】\-]+$/g,'').replace(/\s+/g,' ').trim();
 const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
 const station=/^[『【\[][^』】\]]*(?:影视站|资源站|下载站|www\.|https?:\/\/)[^』】\]]*[』】\]]*\s*/i;
 const quality=/(?:^|[\s.[(_-])(?:HD)?(?:\d{3,4}[ip]|[48]k|UHD|Blu[ .-]?ray|BD(?:Rip)?|WEB(?:[ ._-]?(?:DL|Rip))?|HDTV|HEVC|H[. ]?26[45]|x26[45]|AVC|AAC|DSNP|NF|AMZN|DDP?|HDR10?\+?|DV|DTS)(?:$|[ ._)\]-])/i;
 const extra=/(?:^|[\s._/[\]-])(?:sample|trailer|extras?|behind[ ._-]?the[ ._-]?scenes|featurette|yokoku|menu|(?:nc)?(?:op|ed)|pv|cm|preview)\d*(?=$|[\s._/[\]-])|预告片|花絮|制作特辑|映像特典|特典映像/i;
 const generic=/^(?:合集|全部|剧集|电视剧|电影|动画|动漫|剧场版|series|anime|tv|movies?|drama|shows?|season\s*\d+)$/i;
 const tag=/^(?:\d+(?:[\s-]+\d+)?(?:集|话|话完|END)?|.*(?:-?Raws|字幕组|字幕社|压制组|字幕|汉化组|TV全集|视频站|下载网)|国漫|日漫|上卷|下卷|BD-?RIP|FLAC|GB|BIG5|CH[ST]|[a-z\d]{8})$/i;
 function folder(name){
  const n=name.normalize('NFKC').replace(station,'').replace(/[{【\[]\s*(?:tmdb|bangumi|imdb|douban)(?:id)?\s*[-= ]\s*\w+\s*[}】\]]/gi,'').trim();
  const season=seasonRe.exec(n);
  let stem=(season?n.slice(0,season.index):n).trim();
  if(/^[【[]/.test(stem)){
   const parts=[...stem.matchAll(/[\[【]([^\]】]+)(?:[\]】]|$)/g)].map(x=>x[1].trim());
   const tail=stem.replace(/^(?:[\[【][^\]】]+[\]】]\s*)+/,'').replace(/^[\[【]/,'');
   const useful=parts.find(x=>!tag.test(x)&&!quality.test(x)&&/\p{L}/u.test(x));
   stem=tail&&/[\p{L}]/u.test(tail)&&!quality.test(tail)?tail:useful||'';
  }
  const yearTag=/(?:^|[ ._([])((?:19|20)\d{2})(?=$|[\s._)\]-])/.exec(stem);
  const year=yearTag?.index?yearTag[1]:undefined;
  const long=clean((year?stem.slice(0,yearTag.index):stem).split(/[[【]/)[0].split(quality)[0]
   .replace(/\s+\d{1,3}[\s~-]+\d{1,3}(?:TV)?(?:全|集|话|END).*$/i,''));
  // Keep the original bilingual label for search; prefer the local title.
  const title=long.replace(/(\p{Script=Han})\s+[a-z][a-z×\d\s.'!:_-]*$/iu,'$1').trim();
  const arc=/^(.+?)[ :·]+\s*([^ :·]+篇)$/.exec(title);
  return {title,season:season?number(season[1]??season[2]):null,year,arc:arc?.[2],root:arc?.[1]};
 }
 function parse(file,base){
  const raw=file.name.normalize('NFKC').replace(/\.[^.]+$/,'').replace(station,'');
  const dirs=file.path.split('/').slice(0,-1).reverse().slice(0,3).map(v=>{try{return decodeURIComponent(v).normalize('NFKC');}catch{return v;}});
  const full=/(?:^|[.\s_[(-]|(?<=\p{Script=Han}))s(\d{1,2})[ ._-]*e(?:p)?[ ._-]*(\d{1,4})(?=$|[^0-9])/iu.exec(raw)
       ||/(?:^|[.\s_[(-])(\d{1,2})x(\d{1,3})(?=$|[^0-9])/i.exec(raw)
       ||/(?:^|[.\s_[(-])s(\d{1,2})[ ._-]+(\d{1,3})(?=$|[\s._\]-])/i.exec(raw);
  if(dirs.some(x=>/^(?:extras?|samples?|trailers?|menu|NCOP.*|PV|CM|花絮|特典映像|映像特典)$/i.test(x))||
     (!full&&extra.test(raw))||/(?:^|[ ._-])sample$/i.test(raw))return null;
  let token=full,s=full?Number(full[1]):base.season,ep=full?Number(full[2]):null,weak=false;
  if(!full){
   const special=/(?:^|[ ._[(-])(?:SP|OVA|OAD|Special)[ ._-]*(\d{1,3})(?=$|[^0-9])/i.exec(raw);
   const parent=dirs.map(v=>folder(v).season).find(v=>v!=null);
   const embedded=seasonRe.exec(raw.replace(/\b(\d{1,2})(?:st|nd|rd|th)\s+Season\b/i,' S$1 '));
   const namedParent=dirs.find(x=>seasonRe.test(x)&&folder(x).title);
   s=special||/^(?:Specials?|特别篇)$/i.test(dirs[0])?0:
    (embedded?number(embedded[1]??embedded[2]):null)??(namedParent?folder(namedParent).season:null)??base.season??parent??null;
   token=special||partRe.exec(raw)||/(?:^|[ ._[(-])(?:EP?|Episode)[ ._-]*(\d{1,4})(?=$|[^0-9])/i.exec(raw);
   if(!token){
    if(/(?:^|[\[【._ -])(?:OVA|SP|OAD|Specials?|特别篇)(?:[\]】._ -]|$)/i.test(raw))return null;
    weak=true;
    token=/[\[【]\s*(\d{1,3})(?:v\d+)?\s*(?:集|[话話]|END|完)?\s*[\]】]/i.exec(raw)
     ||/(?:^|\s+-\s*|-(?=\d\d))(\d{1,3})(?:v\d+)?(?=$|[\s._\[(-])/i.exec(raw)
     ||(s!=null?/\((\d{1,3})\)$/.exec(raw):null)
     ||(s!=null?/\s(\d{2,3})(?:v\d+)?\s*(?:END\s*)?(?=\[|\(|$)/i.exec(raw):null);
   }
   if(!token)return null;
   ep=number(token[1]);
  }
  const before=raw.slice(0,token.index).replace(partRe,'').replace(seasonRe,'');
  const prefix=clean(before.split(/[\[(]/)[0].split(quality)[0]).replace(/\s+(?:19|20)\d{2}$/,'');
  const fansub=before.match(/^\[[^\]]+\]\s*(?:\[([^\]]+)\]|([^[\]]+))/);
  const editionTitle=clean(fansub?.[1]||fansub?.[2]||'');
  const edition=norm(editionTitle.replace(/×/g,'x'));
  let tail=raw.slice(token.index+token[0].length);
  const span=/^(?:[ ._]*-[ ._]*[Ee]?|[Ee])(\d{1,3})(?=$|[ ._\]-])/.exec(tail);
  const end=span&&Number(span[1])>ep&&Number(span[1])<=ep+20?Number(span[1]):ep;
  if(end!==ep)tail=tail.slice(span[0].length);
  let label=clean(tail.split(quality)[0].split(/[\[【(]/)[0]).replace(/^(?:(?:19|20)\d{2}|v\d+|END)(?:\s+|$)/i,'');
  if(/^(?:Episode\s*\d+|第\s*\d+\s*集|CH[ST]|GB|BIG5)$/i.test(label))label='';
  return {file,prefix,season:s,ep,end,label,weak,edition,editionTitle};
 }
 function collect(item,files){
  const base=folder(item.name),parsed=[],extras=[];
  for(const f of files){
   const r=parse(f,base);
   if(r)parsed.push(r);else extras.push(f);
  }
  if(!parsed.length)return null;
  const explicit=parsed.some(r=>r.season!=null||r.prefix||partRe.test(r.file.name));
  const distinct=new Set(parsed.map(r=>r.ep));
  const run=distinct.size>=2&&[...distinct].some(n=>distinct.has(n+1));
  if(!explicit&&!(run&&parsed.every(r=>r.weak)&&base.title&&!generic.test(base.title)))return null;
  if(parsed.every(r=>r.weak&&r.season==null)&&!run)return null;
  // Release year, translation and encoding can change between seasons.
  const names=[...new Set(parsed.map(r=>norm(r.prefix)).filter(Boolean))].sort((a,b)=>a.length-b.length);
  const common=names[0];
  if(names.length>1&&!names.every(n=>n===common||common.length>=3&&n.endsWith(common)))return null;
  const prefix=parsed.find(r=>r.prefix)?.prefix;
  const title=base.title||prefix||item.name;
  const stated=[...new Set(parsed.map(r=>r.season).filter(n=>n>0))];
  const implied=stated.length===1?stated[0]:stated.length?null:base.arc?null:1;
  const sections=new Map(),titles=new Map();
  function groupOf(r){
   if(base.arc&&stated.length<=1)return base.season??-1;
   return r.season??implied??-1;
  }
  // Two independently numbered shows in one fansub bundle should remain separate.
  const numbers=new Map(),split=new Set();
  for(const r of parsed){
   if(!r.edition)continue;
   const k=groupOf(r),code=k+':'+r.ep+'-'+r.end;
   if(numbers.has(code)&&numbers.get(code)!==r.edition)split.add(k);
   numbers.set(code,r.edition);
  }
  const groups=new Map();
  for(const r of parsed){
   let key=groupOf(r);
   if(split.has(key)){
    if(!r.edition)return null;
    const section=key+':'+r.edition;
    if(!sections.has(section)){
     const index=-3-sections.size;
     sections.set(section,index);titles.set(index,r.editionTitle);
    }
    key=sections.get(section);
   }
   if(!groups.has(key))groups.set(key,new Map());
   const bucket=groups.get(key),id=r.ep+'-'+r.end;
   if(!bucket.has(id))bucket.set(id,{...r,files:[]});
   bucket.get(id).files.push(r.file);
  }
  const seasons=new Map();
  for(const key of [...groups.keys()].sort((a,b)=>(a>0?a:1000-a)-(b>0?b:1000-b))){
   const entries=[...groups.get(key).values()].sort((a,b)=>a.ep-b.ep||a.end-b.end);
   for(const r of entries)r.files.sort((a,b)=>rank(b)-rank(a)||(b.size||0)-(a.size||0));
   seasons.set(key,entries);
  }
  if(extras.length)seasons.set(-2,extras.map(f=>({ep:null,label:clean(f.name.replace(/\.[^.]+$/,'')),files:[f]})));
  const lookup=base.root||(base.title&&!generic.test(base.title)?base.title:prefix);
  return {title,year:base.year,lookup,arc:base.arc,seasons,titles,first:seasons.has(base.season)?base.season:seasons.keys().next().value};
 }


 function rank(f){
  const n=f.name;
  return (/2160p|4k/i.test(n)?4:/1080p/i.test(n)?3:/720p/i.test(n)?2:0)*10+(/HDR|Dolby[ ._-]?Vision|\bDV\b/i.test(n)?1:0);
 }
 // Keep the user's version preference when a season includes multiple releases.
 function edition(file){
  const n=file.name;
  const size=/4320p|8k/i.test(n)?5:/2160p|4k|UHD/i.test(n)?4:/1080[pi]/i.test(n)?3:/720p/i.test(n)?2:0;
  const color=/杜比视界|Dolby[ ._-]?Vision|\b(?:DV|DoVi)\b/i.test(n)?'dv':/HDR/i.test(n)?'hdr':'sdr';
  return {size,color};
 }
 function seasonRoot(path,root,season){
  if(!root||!path.startsWith(root))return null;
  const parts=path.slice(root.length).split('/').slice(0,-1);
  for(let i=parts.length-1;i>=0;i--){
   let name;
   try{name=decodeURIComponent(parts[i]);}catch{continue;}
   if(season!=null&&folder(name).season===season)return root+parts.slice(0,i+1).join('/')+'/';
  }
  return root;
 }
 function queue(group,selected,roots,metadata=()=>null){
  const seasons=[...group.seasons].sort(([a],[b])=>a-b);
  const current=seasons.find(([,rows])=>rows.some(r=>r.files.some(f=>f.path===selected.path)));
  if(!current||current[0]===-2)return [];
  const preferred=edition(selected),seen=new Set(),list=[];
  const pad=n=>String(n).padStart(2,'0');
  for(const [k,rows] of seasons){
   // Numbered episodes can cross seasons. Specials, arcs and independently
   // numbered sub-series only play within their own section.
   if(current[0]>0?k<=0:k!==current[0])continue;
   const root=roots.get(k)?.path;
   for(const r of rows){
    const file=r.files.find(f=>f.path===selected.path)||r.files.find(f=>{
     const candidate=edition(f);
     return candidate.size===preferred.size&&candidate.color===preferred.color;
    })||r.files.find(f=>preferred.size&&edition(f).size===preferred.size)||r.files[0];
    const path=file.path,dir=seasonRoot(path,root,r.season??k);
    if(!dir||seen.has(path)||r.ep==null)continue;
    seen.add(path);
    const info=metadata(k,r);
    const s=k>=0?k:info?.season??r.season??1;
    const code='S'+pad(s)+'E'+pad(r.ep)+(r.end>r.ep?'-E'+pad(r.end):'');
    const show=group.titles.get(k)||group.title;
    const label=info?.title?.trim()||r.label||'第 '+r.ep+' 集';
    const title=[show,code,label].filter(Boolean).join(' · ').replace(/[\x00-\x1f\x7f]/g,' ');
    list.push({path,title,season:k,episode:r.ep,end:r.end,seasonRoot:dir});
   }
  }
  if(!seen.has(selected.path))return [];
  // Keep the selected episode inside both server limits, even for long
  // percent-encoded WebDAV paths. Reserve room for the connection and path.
  const index=list.findIndex(e=>e.path===selected.path);
  const offset=Math.min(Math.max(0,list.length-3000),Math.max(0,index-1500));
  let first=offset,last=Math.min(list.length,offset+3000);
  const encoder=new TextEncoder();
  const limit=4*1024*1024-1024-encoder.encode(JSON.stringify(selected.path)).length;
  const sizes=list.slice(first,last).map(e=>encoder.encode(JSON.stringify(e)).length+1);
  let bytes=sizes.reduce((a,b)=>a+b,0);
  while(bytes>limit&&first<last){
   if(index-first>last-1-index)bytes-=sizes[first++-offset];
   else bytes-=sizes[--last-offset];
  }
  return list.slice(first,last);
 }
 function siblings(group,folderItem,items,parent){
  const numbered=[],companion=[],candidates=new Map();
  if(group.first>=0&&!group.arc&&group.lookup&&norm(group.title)===norm(group.lookup)){
   for(const original of items){
    if(!original.directory||original.path===folderItem.path)continue;
    const f=folder(original.name);
    // Bare "Season 2" is meaningful only beneath this exact show's folder.
    const bare=!f.title&&f.season!=null&&parent&&norm(folder(parent).title)===norm(group.title);
    if(!bare&&(!f.title||norm(f.title)!==norm(group.title)))continue;
    if(group.seasons.has(f.season)||group.year&&f.year&&f.year!==group.year)continue;
    if(f.season==null){
     if(f.year&&folder(folderItem.name).season!=null)companion.push(original);
     continue;
    }
    const item=bare?{...original,name:parent+' '+original.name}:original;
    candidates.set(f.season,candidates.has(f.season)?null:item);
   }
   for(const [k,item] of candidates)if(item)numbered.push([k,item]);
  }
  return {numbered,companion};
 }
 function matchSeries(items,group){
  if(!norm(group.lookup))return null;
  const hits=items.filter(x=>x.id&&x.type==='Series'&&norm(x.title)===norm(group.lookup)&&(!group.year||String(x.year)===group.year));
  return hits.length===1?hits[0]:null;
 }
 function matchEpisodes(items,show,season){
  const id=x=>String(x).replace(/^emby-/,'');
  const found=new Map();
  for(const e of items){
   if(!e.id||!show.id||!season.id||e.type!=='Episode'||!Number.isInteger(e.indexNumber)||e.parentIndexNumber!==season.indexNumber||
      id(e.seriesId)!==id(show.id)||id(e.seasonId)!==id(season.id))continue;
   found.set(e.indexNumber,found.has(e.indexNumber)?null:e);
  }
  return found;
 }
 return {collect,folder,matchSeries,matchEpisodes,norm,queue,siblings};
})();
if(typeof module!=='undefined')module.exports=DavSeries;


if(typeof document!=='undefined')(()=>{
'use strict';
const $=s=>document.querySelector(s),page=$('#webdav-page'),files=$('#dav-files'),search=$('#dav-search');
const posterQueue=window.createDavImageQueue(),step=60;
const paths={
 folder:'M3 8V6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v1M3 9h18l-1 9a2 2 0 01-2 2H6a2 2 0 01-2-2Z',
 video:'M3 5h18v14H3ZM7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4',
 file:'M6 3h8l4 4v14H6ZM14 3v5h4M9 12h6M9 16h5',
 server:'M4 3h16v7H4ZM4 14h16v7H4ZM7 6.5h.2M7 17.5h.2M12 6.5h5M12 17.5h5',
 cloud:'M6 18a5 5 0 01-1-9.9A7 7 0 0118 9a4.5 4.5 0 01.5 9ZM9 13l3-3 3 3M12 10v11',
 plus:'M5 12h14M12 5v14', close:'M6 6l12 12M6 18 18 6', up:'M19 12H5m6-6-6 6 6 6',
 next:'M9 6l6 6-6 6', refresh:'M20 5v5h-5M4 19v-5h5M20 10a8 8 0 00-14-3M4 14a8 8 0 0014 3',
 wall:'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
 list:'M4 6h.3M4 12h.3M4 18h.3M9 6h11M9 12h11M9 18h11',
 pin:'M7 3h10v18l-5-4-5 4Z',play:'M7 4.5L19 12 7 19.5Z',
 more:'M5 12h.01M12 12h.01M19 12h.01',sort:'M4 6h12M4 12h8M4 18h5M18 10v10m-3-3 3 3 3-3',
 search:'M17 10.5A6.5 6.5 0 114 10.5a6.5 6.5 0 0113 0ZM15 15l6 6',
 eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 11-6 0 3 3 0 016 0Z',
 music:'M9 18V6l11-2v12M9 17c0 4-6 5-6 2 0-2 3-3 6-2ZM20 15c0 4-6 5-6 2 0-2 3-3 6-2Z',
 tv:'M3 6h18v13H3ZM8 2l4 4 4-4M9 22h6M10 10l5 2.5-5 2.5Z',
 game:'M8 6h8c3 0 4 3 5 9s-2 6-5 1H8c-3 5-6 5-5-1S5 6 8 6ZM6 11h4m-2-2v4m7-1h.1m2-2h.1',
 sparkle:'M10 4l2.2 6.8L19 13l-6.8 2.2L10 22l-2.2-6.8L1 13l6.8-2.2ZM19 2l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z',
 globe:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM3 12h18M12 3q-8 9 0 18 8-9 0-18Z',
 error:'M12 3l10 17H2ZM12 9v4m0 3h.1'
};
function el(tag,cls='',text){
 const n=document.createElement(tag);n.className=cls;
 if(text!=null)n.textContent=text;
 return n;
}
function icon(kind){
 const span=el('span','dav-icon dav-i-'+kind);
 span.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(kind==='more'?3.3:1.75)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[kind]+'"/></svg>';
 return span;
}
function describe(n,label){n.setAttribute('aria-label',label);n.title=label;}
function btn(cls,label,fn,symbol,text){
 const n=el('button',cls);n.type='button';describe(n,label);
 if(symbol)n.append(icon(symbol));if(text)n.append(el('span','',text));
 n.addEventListener('click',fn);return n;
}
function read(k,d){try{return localStorage.getItem('dav-'+k)??d;}catch{return d;}}
function write(k,v){try{localStorage.setItem('dav-'+k,v);}catch{}}
let layout=read('layout','wall')==='list'?'list':'wall';
let sort=read('sort','name'),connections=[],current,listing,visible=step,epoch=0,formBusy=false;
let sourceRequest=0,lastPosition=null,playing=false,folderPending=null;
const storage=new Map(),positions=new Map(),records=new Map(),jobs=[];
let folderActive=0,forced=false,controller,observer,shown=[],categoryRoot=false;
const collator=new Intl.Collator('zh-Hans',{numeric:true,sensitivity:'base'});
const matchKey=s=>s.normalize('NFKC').toLowerCase().replace(/[\s._-]+/g,'');
const labels=new WeakMap();
function identify(file){
 if(labels.has(file))return labels.get(file);
 const name=file.name,label=window.davMediaLabel(name,!!file.directory);
 const season=name.match(/第[零一二三四五六七八九十百\d]+季/)?.[0];
 const code=name.match(/(?:^|[\s.([_-])(S\d{1,2}(?:E\d{1,3})?)(?=[\s.)\]_-]|$)/i)?.[1]?.toUpperCase();
 const series=season||code||label.episode;
 const quality=name.match(/(?:^|[\s._[(\-])(2160p|1080p|720p|4k|8k)(?=[\s._)\]\-]|$)/i)?.[1];
 const range=/杜比视界|Dolby[ ._-]?Vision|(?:^|[. _\[-])(?:DV|DoVi)(?=[. _\]-]|$)/i.test(name)?'DV':/HDR10\+?/i.test(name)?'HDR10':null;
 const title=series&&!label.title.includes(series)?label.title+' '+series:label.title;
 const key=(label.title+' '+(code||series||'')).trim();
 const value={title,key,year:label.year,format:[quality?.toLowerCase().replace('2160p','4K').replace(/k$/,'K'),range].filter(Boolean).join(' · ')};
 labels.set(file,value);return value;
}
const date=v=>v?new Date(v).toLocaleDateString('zh-CN'):'';
function size(n){
 if(!n&&n!==0)return '—';
 const i=n>0?Math.min(4,Math.floor(Math.log(n)/Math.log(1024))):0;
 return (n/1024**i).toFixed(i?1:0)+' '+['B','KB','MB','GB','TB'][i];
}
function compare(a,b){
 if(!!a.directory!==!!b.directory)return a.directory?-1:1;
 const field=['large','small'].includes(sort)?'size':['recent','oldest'].includes(sort)?'modified':null;
 if(field){
  const valid=x=>x[field]!=null&&x[field]!=='';
  if(valid(a)!==valid(b))return valid(a)?-1:1;
  if(valid(a)&&a[field]!==b[field])return (a[field]<b[field]?-1:1)*(['recent','large'].includes(sort)?-1:1);
 }
 const key=x=>categoryRoot?x.name:identify(x).key;
 return (collator.compare(key(a),key(b))||collator.compare(a.name,b.name))*(sort==='reverse'?-1:1);
}
async function api(url,data,signal){
 const options=data===undefined?{signal}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
 let response;
 try{response=await fetch('/api/webdav/'+url,options);}catch(e){if(e.name==='AbortError')throw e;throw Error('无法连接影院服务，请检查网络后重试');}
 const body=await response.json().catch(()=>({error:'服务返回异常，请稍后重试'}));
 if(!response.ok||body.error)throw Error(body.error||'请求未完成');
 return body;
}
let toastTimer;
function feedback(text='',error=false,action){
 if(typeof clearTimeout==='function')clearTimeout(toastTimer);
 const note=$('#dav-feedback');note.replaceChildren();note.classList.toggle('error',error);
 note.classList.toggle('dav-toast',!!listing&&!!text);
 if(text)note.append(el('span','',text));
 if(action)note.append(btn('dav-link','重试',action,null,'重试'));
 if(listing&&text){
  note.append(btn('dav-round','关闭提示',()=>{folderPending=null;feedback();},'close'));
  if(!error&&!folderPending&&!playing&&typeof setTimeout==='function')toastTimer=setTimeout(()=>feedback(),4000);
 }
}
function makeDialog(id,title){
 let dialog=$('#'+id);
 if(!dialog){dialog=el('dialog','dav-dialog '+id);dialog.id=id;document.body.append(dialog);}
 dialog.setAttribute('aria-labelledby',id+'-title');
 const head=el('div','dav-dialog-head'),name=el('h2','',title);
 name.id=id+'-title';head.append(name,btn('dav-round','关闭',()=>dialog.close(),'close'));
 dialog.replaceChildren(head);return dialog;
}
function drawConnections(){
 const tabs=connections.map(c=>{
  const active=current===c.id;
  const n=btn('dav-connection'+(active?' selected':''),c.name,()=>go(c.id,storage.get(c.id)),'server');
  n.setAttribute('aria-pressed',String(active));n.append(el('strong','',c.name));return n;
 });
 $('#dav-connections').replaceChildren(...tabs);
 $('#dav-empty').hidden=!!connections.length;
 const strip=$('#dav-connections'),selected=strip.querySelector?.('.selected');
 if(selected&&strip.scrollWidth>strip.clientWidth)strip.scrollLeft+=selected.getBoundingClientRect().left-strip.getBoundingClientRect().left-5;
 drawPins();
}
function pins(){
 try{
  const a=JSON.parse(read('pins','[]'));
  return Array.isArray(a)?a.filter(x=>x&&typeof x.name==='string'&&typeof x.path==='string'&&typeof x.id==='string'):[];
 }catch{return [];}
}
function drawPins(){
 const row=$('#dav-pins'),entries=pins().filter(x=>x.id===current),button=$('#dav-pin');
 row.hidden=!entries.length;
 row.replaceChildren(...entries.map(x=>{
  const n=btn('dav-pin-label',x.name,()=>go(current,{path:x.path}),'pin',x.name);
  n.setAttribute('aria-pressed',String(listing?.path===x.path));return n;
 }));
 button.hidden=!listing||listing.breadcrumbs.length<2;
 const selected=entries.some(x=>x.path===listing?.path);
 button.setAttribute('aria-pressed',String(selected));describe(button,selected?'取消固定':'固定当前目录');
}
function pin(){
 if(!listing)return;
 const path=listing.path,all=pins(),rest=all.filter(x=>x.id!==current||x.path!==path);
 if(rest.length===all.length)rest.push({id:current,path,name:listing.breadcrumbs.at(-1).name});
 write('pins',JSON.stringify(rest));drawPins();
}
function pump(){
 while(folderActive<2&&jobs.length){
  const job=jobs.shift();
  if(job.epoch!==epoch){job.done(null);continue;}
  folderActive++;
  const query=new URLSearchParams({id:current,path:job.item.path,...(forced?{refresh:1}:{})});
  api('folder?'+query,undefined,controller?.signal).catch(()=>({error:true,items:[],complete:false})).then(result=>{
   if(job.epoch!==epoch){job.done(null);return;}
   job.result=result;job.render?.();job.done(result);
  }).finally(()=>{folderActive--;pump();});
 }
}
function inspect(item,priority=false){
 let r=records.get(item.path);
 if(!r){r={item,epoch};records.set(item.path,r);}
 if(!r.promise||priority&&r.result?.error){
  r.promise=new Promise(done=>{r.done=done;priority?jobs.unshift(r):jobs.push(r);});
 }else if(priority&&jobs.indexOf(r)>0){jobs.splice(jobs.indexOf(r),1);jobs.unshift(r);}
 pump();return r.promise;
}
// Start promptly even if a sibling directory is offline. Reuse inspected
// folders, only request additional rows from matching season directories.
async function seriesQueue(file,{folder,group,roots,metadata}){
 const generation=epoch,selected=[...group.seasons].find(([,rows])=>rows.some(r=>r.files.some(f=>f.path===file.path)));
 if(!selected||selected[0]===-2)return [];
 const seasons=new Map(group.seasons),source=new Map(roots||[...seasons.keys()].map(k=>[k,folder]));
 if(selected[0]>0&&!group.arc){
  let closed=false;
  const active=()=>!closed&&generation===epoch;
  const add=(k,item,found)=>{
   if(!active()||!found||found.error)return;
   const other=DavSeries.collect(item,found.items);
   if(!other||DavSeries.norm(other.title)!==DavSeries.norm(group.title))return;
   for(const [n,rows] of other.seasons){
    if(n<=0||k!=null&&k!==n||group.seasons.has(n)||source.has(n)&&source.get(n).path!==item.path)continue;
    seasons.set(n,rows);source.set(n,item);
   }
  };
  async function expand(){
   let parent=listing;
   if(folder.path===listing.path){
    const above=listing.breadcrumbs.at(-2);
    if(!above||DavSeries.folder(folder.name).season==null)return;
    parent=await api('browse?'+new URLSearchParams({id:current,path:above.path}),undefined,controller?.signal);
    if(!active())return;
   }
   const {numbered,companion}=DavSeries.siblings(group,folder,parent.items,parent.breadcrumbs.at(-1)?.name);
   const candidates=numbered.filter(([n])=>n>0);
   if(companion.length===1)candidates.push([null,companion[0]]);
   const pending=[];
   for(const [k,item] of candidates){
    const found=records.get(item.path)?.result;
    if(found)add(k,item,found);
    if(!found?.complete)pending.push([k,item]);
   }
   async function load(){
    while(active()&&pending.length){
     const [k,item]=pending.shift();
     const result=await selectedFolder(item);
     add(k,item,result);
    }
   }
   await Promise.all([load(),load()]);
  }
  let timer;
  try{
   const work=expand();
   if(typeof setTimeout==='function')await Promise.race([work,new Promise(resolve=>{timer=setTimeout(resolve,950);})]);
   else await work;
  }catch{ /* Already identified files are playable even if a sibling is offline. */ }
  finally{closed=true;if(timer)clearTimeout(timer);}
 }
 return DavSeries.queue({...group,seasons},file,source,metadata);
}
async function play(file,button,selection,newWindow=false){
 if(playing||!listing)return;
 folderPending=null;
 const generation=epoch,id=current;playing=true;button.disabled=true;feedback('正在打开播放器…');
 try{
  const open=async()=>{
   const series=selection?await seriesQueue(file,selection):null;
   if(epoch!==generation||current!==id)return;
   return api('play',{id,path:file.path,...(series?.length?{series}:{}),...(newWindow?{newWindow:true}:{})});
  };
  const key=JSON.stringify(['dav',id,file.path]);
  const data=window.cinemaLauncher?await window.cinemaLauncher.run(key,newWindow?'new':'open',open):await open();
  playing=false;
  if(epoch!==generation)return;
  if(!data){feedback();return;}
  if(data.reused){
   feedback('已有播放窗口，可从任务栏返回');
   const extra=btn('dav-link dav-new-player','在新窗口播放',()=>{
    if(generation===epoch&&current===id)play(file,button,selection,true);
   },null,'另开窗口');
   $('#dav-feedback').append(extra);
  }else feedback((newWindow?'已在新窗口打开 · ':data.resumeSeconds>0?'已继续播放 · ':'已交给 mpv · ')+(data.title||file.name));
 }catch(e){if(epoch===generation)feedback(e.message,true,()=>play(file,button,selection,newWindow));}
 finally{playing=false;button.disabled=false;}
}

// The 120-video preview is for tiles only. Expand incomplete folders on demand.
async function selectedFolder(item){
 const preview=await inspect(item,true);
 if(!preview||preview.complete||preview.error)return preview;
 const record=records.get(item.path);
 if(!record)return preview;
 if(record.expanded)return record.expanded;
 const generation=epoch,signal=controller?.signal;
 record.expanded=(async()=>{
  const videos=new Map(preview.items.map(f=>[f.path,f]));
  const queue=[{path:item.path,depth:0}],seen=new Set([item.path]);
  const deadline=Date.now()+22000;
  let complete=true,reads=0;
  while(queue.length&&reads<48&&videos.size<3000&&Date.now()<deadline){
   if(generation!==epoch)return null;
   const batch=queue.splice(0,Math.min(2,48-reads));reads+=batch.length;
   await Promise.all(batch.map(async dir=>{
    try{
     const query=new URLSearchParams({id:current,path:dir.path});
     const page=await api('browse?'+query,undefined,signal);
     for(const f of page.items){
      if(f.video){
       if(videos.size>=3000){complete=false;break;}
       videos.set(f.path,f);
      }else if(f.directory&&!seen.has(f.path)){
       seen.add(f.path);
       if(dir.depth>=4){complete=false;continue;}
       const priority=DavSeries.folder(f.name).season!=null?0:
         /^(?:fonts?|scans?|cds?|extras?|特典|花絮|NCOP|PV)/i.test(f.name)?2:1;
       queue.push({path:f.path,depth:dir.depth+1,priority});
      }
     }
    }catch{complete=false;}
   }));
   queue.sort((a,b)=>a.priority-b.priority||a.depth-b.depth);
  }
  if(epoch!==generation)return null;
  const result={items:[...videos.values()],complete:complete&&!queue.length};
  record.result=result;record.render?.();
  return result;
 })();
 return record.expanded;
}
function seriesFolder(item){
 const f=DavSeries.folder(item.name);
 if(f.title||f.season==null||!listing)return item;
 const parent=listing.breadcrumbs.at(-1)?.name;
 return parent?{...item,name:parent+' '+item.name}:item;
}


// The detail page uses the same renderer as Emby. Only the metadata crosses
// the boundary. All version IDs are indexes into files on this WebDAV connection.
const films=window.DavMovie;
const filmHints=new Map(),filmJobs=[];
let filmActive=0,detailController;
const filmKey=(id,file)=>JSON.stringify([id,file.path]);
function filmPins(){
 try{
  const saved=JSON.parse(read('movie-matches','[]'));
  return Array.isArray(saved)?saved.filter(x=>x?.key&&x?.pin):[];
 }catch{return [];}
}
function movieFor(entry,files){
 if(!films||typeof window.openDetail!=='function')return null;
 const folder=entry.directory?entry:null;
 const movie=films.identify(folder,files);
 if(!movie)return null;
 if(folder&&!movie.disc&&files.length>1&&DavSeries.collect(folder,files))return null;
 if(!folder&&listing){
  const leaf=listing.breadcrumbs.at(-1);
  if(leaf&&DavSeries.folder(leaf.name).season!=null)return null;
  if(leaf&&listing.items.filter(x=>x.video).length===1&&listing.breadcrumbs.length>1){
   const label=films.label({name:leaf.name,directory:true});
   if(label.title&&label.year&&label.year===movie.year)movie.aliases=[...new Set([...movie.aliases,...label.aliases])];
  }
 }
 return movie;
}
function movieVersion(file,index,disc){
 const format=identify(file).format;
 const tech=mediaSpec(file).split(' · ').slice(0,-1).join(' · ');
 const release=/remux/i.test(file.name)?'REMUX':/blu[. -]?ray|bdrip/i.test(file.name)?'Blu-ray':/web[. -]?(dl|rip)/i.test(file.name)?'WEB':'';
 const name=disc?'蓝光原盘 · 最大视频流':tech||format||file.name.split('.').at(-1).toUpperCase();
 const sound=file.name.match(/(?:^|[\s._(-])(Atmos|TrueHD|DTS(?:-HD)?|DDP|EAC3|AC3|AAC|FLAC)(?=[.\s)_-]|\d|$)/i)?.[1];
 return {id:'dav-'+index,direct:true,name:[name,release].filter(Boolean).join(' · '),audioCodec:sound?.toUpperCase(),size:file.size,filename:file.name,range:''};
}
function openFilm(entry,movie){
 if(!listing||playing)return;
 const key=filmKey(current,entry),sources=movie.files.map((file,i)=>movieVersion(file,i,movie.disc));
 const base={source:'webdav',type:'Movie',id:'dav-movie-'+crypto.randomUUID(),title:movie.title,year:movie.year,
  dav:{...movie,id:current,key,path:entry.path,posterPath:entry.directory?entry.path:movie.files[0].path},sources,
  recommendedSourceId:sources[0].id};
 remember();release();listing=null;cursor=null;
 window.openDetail(base);
}
async function readMovie(route,signal){
 const r=await fetch('/api/emby/'+route,{signal});
 if(!r.ok)throw Error('catalog');
 return r.json();
}
function cancelMovie(){
 detailController?.abort();detailController=null;
 const modal=$('#dav-match');
 if(modal?.open&&modal.dataset?.film==='true')modal.close();
}
async function resolveMovie(dav,signal){
 const pin=filmPins().find(x=>x.key===dav.key)?.pin;
 const data=await films.lookup(dav,route=>readMovie(route,signal),pin);
 if(data&& !signal.aborted){
  filmHints.set(dav.key,{id:data.id,title:data.title,year:data.year,poster:data.poster});
  if(filmHints.size>200)filmHints.delete(filmHints.keys().next().value);
 }
 return data;
}
async function hydrateMovie(item){
 cancelMovie();
 if(!hasCatalog())return {...item,davNote:'未连接 Emby，仍可播放原文件。'};
 const request=detailController=new AbortController();
 try{
  const remote=await resolveMovie(item.dav,request.signal);
  if(request.signal.aborted)return null;
  return remote?films.enrich(item,remote):{...item,davNote:'没有唯一匹配，点击“匹配影片”选择正确的电影。'};
 }catch{
  return request.signal.aborted?null:{...item,davNote:'影片资料暂时无法读取，仍可播放原文件。'};
 }
}
// Repair missing covers lazily, without fetching a complete cast for every tile.
function pumpFilms(){
 while(filmActive<2&&filmJobs.length){
  const job=filmJobs.shift();
  if(!job.valid())continue;
  filmActive++;
  job.run().catch(()=>{}).finally(()=>{filmActive--;pumpFilms();});
 }
}
function queueFilmCover(movie,entry,valid,apply){
 if(!hasCatalog()||!movie.year||!valid())return;
 const key=filmKey(current,entry),signal=controller.signal;
 filmJobs.push({valid,run:async()=>{
  const existing=filmHints.get(key);
  const remote=existing||await resolveMovie({...movie,key},signal);
  if(remote&&valid())apply(remote);
 }});
 pumpFilms();
}
function matchFilm(item){
 if(!item.dav||!hasCatalog())return;
 const dialog=makeDialog('dav-match','匹配影片');
 dialog.dataset.film='true';
 const form=el('form','ds-finder'),input=el('input'),submit=el('button','','搜索');
 const results=el('div','ds-results'),help=el('p','ds-help');
 const {key,title,year}=item.dav;
 const prior=filmPins().find(x=>x.key===key)?.pin;
 const note=el('p','ds-help','只替换海报和影片资料，播放仍使用 WebDAV 原文件。');
 let ticket=0,request;
 input.type='search';input.maxLength=110;input.placeholder='输入中文片名或原名';
 input.value=prior?.query||title;describe(input,'搜索 Emby 电影');
 form.append(input,submit);dialog.append(note,form,help,results);
 help.setAttribute('role','status');
 function finish(pin){
  const list=filmPins().filter(x=>x.key!==key);
  if(pin)list.unshift({key,pin});
  write('movie-matches',JSON.stringify(list.slice(0,200)));filmHints.delete(key);
  dialog.close();
  const base={fromDavShelf:item.fromDavShelf,id:item.id,type:'Movie',source:'webdav',title,year,dav:item.dav,sources:item.sources,recommendedSourceId:item.recommendedSourceId};
  window.showDetail(base);
 }
 if(prior)dialog.append(btn('dav-link','恢复自动匹配',()=>finish(null),'refresh','恢复自动匹配'));
 async function find(){
  const rev=++ticket,q=input.value.trim();
  request?.abort();request=new AbortController();results.replaceChildren();
  if(!q){help.textContent='请输入片名';return;}
  help.textContent='正在搜索电影…';
  try{
   const data=await readMovie('search?q='+encodeURIComponent(q),request.signal);
   if(!dialog.open||rev!==ticket)return;
   const hits=data.items.filter(x=>x.type==='Movie'&&x.id);
   help.textContent=hits.length?'选择对应的影片，当前浏览器会记住选择':'没有找到电影，试试其他译名或原名';
   for(const hit of hits.slice(0,40)){
    const label=[hit.title,hit.year,hit.durationSeconds>0?Math.round(hit.durationSeconds/60)+' 分钟':''].filter(Boolean).join(' · ');
    const card=btn('ds-pick',label,()=>finish({query:q,id:hit.id,title:hit.title,year:hit.year}),null,label);
    if(hit.poster){
     const img=el('img');img.alt='';img.loading='lazy';img.src=artUrl(hit,'poster');
     img.addEventListener('error',()=>img.remove());card.prepend(img);
    }
    card.append(el('small','',hit.overview?.slice(0,86)||''));results.append(card);
   }
  }catch{if(dialog.open&&rev===ticket)help.textContent='暂时无法访问 Emby，请检查连接后重试';}
 }
 form.addEventListener('submit',e=>{e.preventDefault();find();});
 input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dialog.close();}});
 dialog.addEventListener('close',()=>{ticket++;request?.abort();delete dialog.dataset.film;},{once:true});
 dialog.showModal();input.focus();input.select();find();
}
// The same logical file can be opened from the WebDAV browser or the
// global shelves. Preserve its connection/path pair across those routes.
function fromHistory(row){
 if(row.dav?.files?.length && row.sources?.length)return row;
 const dav=row.dav;
 if(!dav?.id || !dav.path)return null;
 let filename=dav.path.split('/').pop() || row.title || '视频';
 try{filename=decodeURIComponent(filename);}catch{}
 const file={path:dav.path,name:filename,size:dav.size??row.size,video:true};
 const meta=films?.label(file);
 const title=row.title||meta?.title||filename;
 const source=movieVersion(file,0,false);
 const type=row.type||'Movie';
 const aliases=[...new Set([title,...(meta?.aliases||[])])];
 return {...row,type,title,fromDavShelf:true,
  dav:{...dav,key:filmKey(dav.id,file),title,year:row.year||meta?.year,aliases,files:[file],posterPath:dav.posterPath||dav.path},
  sources:[source],recommendedSourceId:source.id};
}

async function playMovie(item,source,fromBeginning,newWindow=false){
 const index=item.sources.findIndex(s=>s.id===source),file=item.dav.files[index];
 if(!file||!item.dav.id)throw Error('请选择 WebDAV 片源');
 return api('play',{id:item.dav.id,path:file.path,fromBeginning,...(newWindow?{newWindow:true}:{})});
}
window.davFilm={fromHistory,hydrate:hydrateMovie,cancel:cancelMovie,match:matchFilm,play:playMovie,connected:hasCatalog};


async function choose(item,button){
 if(!listing||playing)return;
 const ticket={};folderPending=ticket;button.setAttribute('aria-busy','true');
 const generation=epoch;feedback('正在查找「'+item.name+'」中的视频…');
 const result=await selectedFolder(item);button.setAttribute('aria-busy','false');
 if(!result||generation!==epoch||folderPending!==ticket)return;
 feedback();folderPending=null;
 const movie=movieFor(item,result.items);
 if(movie)return openFilm(item,movie);
 if(!result.items.length)return go(current,{path:item.path});
 item=seriesFolder(item);
 const group=DavSeries.collect(item,result.items);
 if(result.complete&&result.items.length===1)return play(result.items[0],button,group&&{folder:item,group});
 if(group)return showSeries(item,result,button,group);
 const dialog=makeDialog('dav-folder-media',item.name);
 const controls=el('div','dav-choices'),query=el('input');query.type='search';query.placeholder='搜索集数或版本';describe(query,'搜索集数或版本');
 const videos=el('div','dav-folder-videos');
 const total=el('span','dav-total');
 controls.append(total);if(result.items.length>6)controls.append(query);
 const sorted=[...result.items].sort((a,b)=>collator.compare(identify(a).key,identify(b).key)||collator.compare(a.path,b.path));
 function update(){
  const q=matchKey(query.value||'');
  const arr=sorted.filter(f=>matchKey(f.name).includes(q));
  total.textContent=(result.complete?'':'已找到 ')+arr.length+' 个视频';
  videos.replaceChildren(...arr.map(file=>{
   const movie=movieFor(file,[file]);
   const n=btn('dav-folder-video',(movie?'影片详情 ':'播放 ')+file.name,event=>{dialog.close();return movie?openFilm(file,movie):play(file,button,null,!!event?.shiftKey);},movie?'video':'play');
   const copy=el('span');
   const relative=file.path.slice(item.path.length,file.path.lastIndexOf('/'));
   let location=relative;try{location=decodeURIComponent(relative);}catch{}
   copy.append(el('strong','',file.name),el('small','',[location,size(file.size)].filter(Boolean).join(' · ')));
   n.append(copy);return n;
  }));
  videos.scrollTop=0;
  if(!arr.length)videos.append(el('p','','没有匹配的剧集或版本'));
 }
 query.addEventListener('input',update);update();dialog.append(controls,videos);
 if(!result.complete)dialog.append(el('p','dav-partial','仅显示已识别的视频。进入原目录可查看其余文件。'));
 dialog.append(btn('dav-link','浏览原目录',()=>{dialog.close();go(current,{path:item.path});},'folder','浏览原目录'));
 dialog.showModal();
}

// Load only the chosen show's season. A remote match can never replace a file or its URL.
const seasonName=k=>k===-2?'花絮与其他':k===-1?'未分季':k===0?'特别篇':'第 '+k+' 季';
const episodeName=r=>r.ep==null?'其他':'第 '+r.ep+(r.end>r.ep?'–'+r.end:'')+' 集';
const artUrl=(v,kind)=>'/art/'+encodeURIComponent(v.id)+'/'+kind;
const rawId=v=>String(v.id).replace(/^emby-/,'');
function mediaSpec(file){
 const format=identify(file).format;
 const codec=file.name.match(/(?:^|[\s._(-])(HEVC|H[. ]?26[45]|x26[45]|AV1|AVC)(?=[.\s)_-]|$)/i)?.[1];
 return [format,codec?.toUpperCase().replace(/^H[. ]?26/,'H.26'),size(file.size)].filter(Boolean).join(' · ');
}
function hasCatalog(){
 return typeof library!=='undefined'&&library.emby?.connected;
}
function makeSeasonCatalog(signal){
 const cache=new Map();
 function readPage(route,params){
  const url='/api/emby/'+route+'?'+new URLSearchParams(params);
  if(!cache.has(url))cache.set(url,fetch(url,{signal}).then(res=>{
   if(!res.ok)throw Error('catalog');
   return res.json();
  }).catch(e=>{cache.delete(url);throw e;}));
  return cache.get(url);
 }
 async function search(q,manual=false){
  if(!q||q.length>90||/[\\/@?=]|www\.|https?|影视站|资源站/i.test(q))return [];
  const results=new Map();
  let start=0;
  for(let page=0;page<3;page++){
   const data=await readPage('search',{q,start});
   for(const hit of data.items)if(hit.type==='Series'&&hit.id)results.set(hit.id,hit);
   start+=data.items.length;
   if(!data.hasMore||data.total&&start>=data.total||manual&&results.size>=20)break;
   if(!data.items.length||page===2&&!manual)return [];
  }
  return [...results.values()];
 }
 async function seasons(show){
  const data=await readPage('seasons',{series:rawId(show)});
  return data.items.filter(x=>x.type==='Season'&&Number.isInteger(x.indexNumber));
 }
 async function load(group,k,binding){
  if(k===-2||!hasCatalog()||k< -2&&!binding)return null;
  const q=binding?.q||group.lookup;
  let candidates=await search(q,!!binding);
  if(!binding&&!candidates.length&&q?.includes(':'))candidates=await search(q.replaceAll(':','：'));
  let show=binding?candidates.find(x=>x.id===binding.id&&x.title===binding.title&&x.year===binding.year):DavSeries.matchSeries(candidates,group);
  if(!show&&!binding&&!group.year&&k>0){
   const exact=candidates.filter(x=>DavSeries.norm(x.title)===DavSeries.norm(q));
   if(exact.length>=2&&exact.length<=4){
    const choices=[];
    for(const x of exact)if((await seasons(x)).some(s=>s.indexNumber===k))choices.push(x);
    if(choices.length===1)show=choices[0];
   }
  }
  if(!show)return null;
  const available=await seasons(show);
  const hits=available.filter(s=>binding?s.indexNumber===binding.season:
   group.arc?DavSeries.norm(s.title)===DavSeries.norm(group.arc):s.indexNumber===k);
  if(hits.length!==1)return null;
  const season=hits[0],items=[];
  for(let page=0;page<10;page++){
   const result=await readPage('items',{parent:rawId(season),start:items.length});
   items.push(...result.items);
   if(!result.hasMore)break;
   if(!result.items.length||page===9)return null;
  }
  const episodes=DavSeries.matchEpisodes(items,show,season);
  if(binding?.shift){
   const indexed=new Map();
   for(const [n,e] of episodes)indexed.set(n-binding.shift,e);
   return {show,season,episodes:indexed};
  }
  return {show,season,episodes};
 }
 return {search,seasons,load};
}
function matchDialog(catalog,group,key,prior,apply){
 const dialog=makeDialog('dav-match','匹配剧集');
 const form=el('form','ds-finder'),input=el('input'),submit=el('button','','搜索');
 const results=el('div','ds-results'),help=el('p','ds-help');
 const first=group.seasons.get(key)[0].ep;
 const note=el('p','ds-help','只更新当前分季的标题和剧照，仍播放 WebDAV 原文件。');
 let ticket=0;
 input.type='search';input.maxLength=90;input.placeholder='输入 Emby 中的剧名';
 input.value=prior?.q||group.titles.get(key)||group.lookup||group.title;
 describe(input,'搜索 Emby 剧集');
 form.append(input,submit);dialog.append(note,form,help,results);
 help.setAttribute('role','status');
 const finish=value=>{dialog.close();apply(value);};
 if(prior)dialog.append(btn('dav-link','恢复自动匹配',()=>finish(null),'refresh','恢复自动匹配'));
 function handleError(rev){
  if(rev===ticket&&dialog.open)help.textContent='暂时无法访问 Emby，请检查连接后重试';
 }
 async function selectShow(show,q){
  const rev=++ticket;
  help.textContent='正在读取分季…';results.replaceChildren();
  try{
   const seasons=await catalog.seasons(show);
   if(rev!==ticket||!dialog.open)return;
   help.textContent=show.title+(show.year?' · '+show.year:'')+(seasons.length?' · 选择对应季':' · 没有可用分季');
   if(!seasons.length)return;
   const offset=el('input'),label=el('label','ds-offset','文件第 '+first+' 集对应 Emby 第');
   offset.type='number';offset.min='0';offset.max='9999';
   offset.value=String(first+(prior?.shift||0));describe(offset,'对应的 Emby 集号');
   label.append(offset,el('span','','集'));results.append(label);
   for(const s of seasons){
    const text=seasonName(s.indexNumber)+(s.title&&DavSeries.norm(s.title)!==DavSeries.norm(seasonName(s.indexNumber))?' · '+s.title:'');
    results.append(btn('ds-pick',text,()=>{
     const mapped=offset.valueAsNumber;
     if(!Number.isInteger(mapped)||mapped<0||mapped>9999){offset.focus();return;}
     finish({q,id:show.id,title:show.title,year:show.year,season:s.indexNumber,shift:mapped-first});
    },'tv',text));
   }
  }catch{handleError(rev);}
 }
 async function find(){
  const rev=++ticket,q=input.value.trim();
  results.replaceChildren();
  if(!q){help.textContent='请输入剧名';return;}
  help.textContent='正在搜索 Emby…';
  try{
   const hits=await catalog.search(q,true);
   if(rev!==ticket||!dialog.open)return;
   help.textContent=hits.length?'选择对应剧集，再选择季':'没有找到剧集，试试其他译名或原名';
   for(const hit of hits.slice(0,40)){
    const label=hit.title+(hit.year?' · '+hit.year:'');
    const card=btn('ds-pick',label,()=>selectShow(hit,q),null,label);
    if(hit.poster){
     const img=el('img');img.alt='';img.loading='lazy';img.src=artUrl(hit,'poster');
     img.addEventListener('error',()=>img.remove());card.prepend(img);
    }
    card.append(el('small','',hit.overview?.slice(0,78)||''));results.append(card);
   }
  }catch{handleError(rev);}
 }
 form.addEventListener('submit',e=>{e.preventDefault();find();});
 dialog.addEventListener('close',()=>{ticket++;},{once:true});
 dialog.showModal();input.focus();input.select();find();
}


function showSeries(folder,result,opener,group){
 const dialog=makeDialog('dav-series',group.title);
 const head=dialog.firstElementChild,hero=el('div','ds-hero'),copy=el('div','ds-copy');
 const contents=el('div','ds-contents'),nav=el('div','ds-bar'),tabs=el('div','ds-tabs');
 const summary=el('div','ds-summary'),status=el('span','ds-status'),counter=el('span');
 const note=el('p','ds-note','仅显示本次识别到的文件，完整内容可在原目录查看。');
 const controls=el('div','ds-controls'),query=el('input'),grid=el('div','ds-grid');
 const foot=el('div','ds-foot'),mode=el('div','ds-mode');
 const generation=epoch,cleanup=new AbortController();
 const sectionName=n=>group.titles.get(n)||(n===-1&&group.arc?group.arc:seasonName(n));
 let key=group.first,request=0,compact=read('episodes','cards')==='numbers',art=null,busy=false;
 const artQueue=window.createDavImageQueue(),id=current;
 const valid=()=>!cleanup.signal.aborted&&dialog.open&&generation===epoch&&current===id;
 const source=new Map([...group.seasons.keys()].map(n=>[n,folder]));
 const {numbered,companion}=DavSeries.siblings(group,folder,listing.items,listing.breadcrumbs.at(-1)?.name);
 const complete=new Map([...source.keys()].map(n=>[n,result.complete]));
 const viewButtons=[];
 const catalog=makeSeasonCatalog(cleanup.signal);
 const catalogKey=()=>JSON.stringify([id,source.get(key).path,key]);
 function savedMatches(){
  try{
   const list=JSON.parse(read('matches','[]'));
   return Array.isArray(list)?list.filter(x=>x?.key&&x?.value):[];
  }catch{return [];}
 }
 function currentMatch(){return savedMatches().find(x=>x.key===catalogKey())?.value;}
 const correct=btn('dav-link ds-match','匹配剧集',()=>{
  if(!valid()||busy)return;
  const chosen=key;
  matchDialog(catalog,group,key,currentMatch(),value=>{
   if(!valid()||chosen!==key)return;
   const list=savedMatches().filter(x=>x.key!==catalogKey());
   if(value)list.unshift({key:catalogKey(),value});
   write('matches',JSON.stringify(list.slice(0,200)));
   loadSeason();
  });
 },'search','匹配剧集');
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label','选择季度');
 query.type='search';query.placeholder='集号、标题或版本';describe(query,'搜索集号、标题或版本');
 const searchbox=el('label','ds-search');searchbox.append(icon('search'),query);
 const cards=btn('','剧照模式',()=>switchMode(false),'wall'),numbers=btn('','数字选集',()=>switchMode(true),'list');
 mode.append(cards,numbers);controls.append(searchbox,mode);
 summary.append(counter,status);
 head.querySelector('h2').title=folder.name;
 copy.append(el('span','ds-kicker','WebDAV  /  剧集'),head.querySelector('h2'),summary);
 hero.append(copy,head.querySelector('button'));
 nav.append(tabs,controls);
 const original=btn('dav-link','浏览原目录',()=>{
  const selected=source.get(key);
  dialog.close();
  if(selected.path!==listing?.path)go(current,{path:selected.path});
 },'folder','浏览原目录');
 const totals=el('span','ds-total');totals.setAttribute('role','status');
 foot.append(original,correct,totals);contents.append(nav,note,grid,foot);
 dialog.replaceChildren(hero,contents);
 function switchMode(value){compact=value;write('episodes',value?'numbers':'cards');paint();}
 function metadata(r,response){
  if(!response||r.ep==null)return null;
  const first=response.episodes.get(r.ep);
  if(!first||r.ep===r.end||first.indexNumberEnd===r.end)return first;
  const entries=Array.from({length:r.end-r.ep+1},(_,i)=>response.episodes.get(r.ep+i));
  // A combined file can have one catalog entry. Use only its verified title
  // and artwork; don't invent a title or a duration for the missing part.
  if(entries.some(x=>!x))return {...first,title:first.title+' · '+episodeName(r),durationSeconds:0};
  return {...first,title:entries.map(x=>x.title).join(' / '),
   durationSeconds:entries.every(x=>x.durationSeconds)?entries.reduce((a,x)=>a+x.durationSeconds,0):0};
 }
 const showTitle=(r,info)=>info?.title?.trim()||r.label||episodeName(r);
 function select(r,newWindow=false){
  if(!valid()||busy)return;
  const start=(file,alt=false)=>{
   const season=key,snapshot=art;
   const info=(k,row)=>k===season&&snapshot?{season:snapshot.season.indexNumber,title:metadata(row,snapshot)?.title}:null;
   dialog.close();
   return play(file,opener,{folder,group,roots:source,metadata:info},newWindow||alt);
  };
  if(r.files.length===1)return start(r.files[0]);
  const picker=makeDialog('dav-versions',episodeName(r)+' · 选择片源');
  const box=el('div','ds-versions');
  for(const file of r.files){
   const b=btn('ds-version','播放 '+file.name,event=>{
    if(!valid())return;
    picker.close();return start(file,!!event?.shiftKey);
   },'play');
   const description=el('span');
   let relative=file.path.slice(source.get(key).path.length);
   try{relative=decodeURIComponent(relative);}catch{}
   description.append(el('strong','',mediaSpec(file)),el('small','',relative||file.name));
   b.append(description);box.append(b);
  }
  picker.append(box);picker.showModal();
 }
 function paint(keep=false){
  const data=group.seasons.get(key)||[],q=matchKey(query.value);
  const byNumber=key===-2?null:/^(?:e(?:p)?|第)?(\d{1,3})集?$/.exec(q);
  const old=grid.scrollTop,focus=grid.contains(document.activeElement)?document.activeElement?.dataset.row:null;
  grid.classList.toggle('ds-dense',compact);
  cards.setAttribute('aria-pressed',String(!compact));numbers.setAttribute('aria-pressed',String(compact));
  artQueue.clear();grid.replaceChildren();
  let matched=0;
  data.forEach((r,index)=>{
   const info=metadata(r,art);
   const name=showTitle(r,info),num=episodeName(r);
   const code='E'+String(r.ep).padStart(2,'0');
   if(byNumber){
    if(Number(byNumber[1])<r.ep||Number(byNumber[1])>r.end)return;
   }else if(q&&!matchKey([num,code,name,r.label,...r.files.map(f=>f.name)].join(' ')).includes(q))return;
   const multi=r.files.length>1;
   const card=btn('ds-episode',(multi?'选择片源 ':'播放 ')+num+' '+name,event=>select(r,!!event?.shiftKey));
   card.dataset.row=String(index);card.title=[name,...r.files.map(f=>f.name)].join('\n');
   const label=el('span','ds-code',r.ep==null?'＋':String(r.ep).padStart(2,'0')+(r.end>r.ep?'–'+r.end:''));
   const main=el('span','ds-label',name);
   const meta=el('small','ds-info',multi?r.files.length+' 个版本 · 选择片源':mediaSpec(r.files[0]));
   if(!compact){
    const pic=el('span','ds-still');
    if(info?.poster||info?.backdrop){
     const img=el('img');img.alt='';img.loading='lazy';img.decoding='async';
     img.addEventListener('error',()=>img.remove());
     img.addEventListener('load',()=>pic.classList.add('ds-ready'));
     pic.append(img);artQueue.observe(img,artUrl(info,info.poster?'poster':'backdrop'));
    }
    const tag=el('span','ds-duration',info?.durationSeconds>0?Math.round(info.durationSeconds/60)+' 分钟':'');
    pic.append(label,icon('play'),tag);card.append(pic,main,meta);
   }else{
    card.append(label);if(multi)card.append(el('small','ds-count',r.files.length+' 版'));
    if(r.ep==null)card.append(main);
   }
   grid.append(card);matched++;
   if(focus===card.dataset.row)card.focus({preventScroll:true});
  });
  if(!matched){
   const empty=el('div','ds-none');empty.append(el('span','','没有匹配的剧集'),btn('dav-link','清空搜索',()=>{query.value='';paint();query.focus();},null,'清空搜索'));grid.append(empty);
  }
  grid.scrollTop=keep?old:0;
  totals.textContent=q?'匹配 '+matched+' / '+data.length+' 项':data.reduce((sum,r)=>sum+r.files.length,0)+' 个视频文件';
 }
 function loadSeason(){
  const rev=++request;
  const data=group.seasons.get(key);
  art=null;query.value='';note.hidden=complete.get(key);
  for(const [n,b] of viewButtons)b.setAttribute('aria-pressed',String(n===key));
  counter.textContent=sectionName(key)+' · '+data.length+(key===-2||data.some(x=>x.end>x.ep)?' 项':' 集');
  correct.hidden=key===-2||!hasCatalog();
  const binding=currentMatch();
  status.textContent=correct.hidden?'文件信息':'正在匹配…';
  const heading=hero.querySelector('h2');
  heading.textContent=group.title;
  for(const img of hero.querySelectorAll('img'))img.remove();
  paint();
  const activeSource=source.get(key);
  const production=activeSource===folder?group.year:DavSeries.folder(activeSource.name).year||group.year;
  catalog.load({...group,year:production},key,binding).then(response=>{
   if(!valid()||request!==rev)return;
   const count=response?data.filter(r=>metadata(r,response)).length:0;
   if(!count){status.textContent=correct.hidden?'文件信息':'未匹配 · 可手动选择';return;}
   art=response;
   const show=art.show;
   if(binding)heading.textContent=show.title;
   if(group.arc||binding){
    counter.textContent=seasonName(art.season.indexNumber)+' · '+data.length+' 集';
    const active=viewButtons.find(([k])=>k===key)?.[1];
    if(active)active.textContent=sectionName(key);
   }
   status.textContent='Emby 已匹配 '+count+(data.some(x=>x.end>x.ep)?' 项':' 集');
   if(show.backdrop){
    const img=el('img','ds-backdrop');img.alt='';img.addEventListener('error',()=>img.remove());
    img.src=artUrl(show,'backdrop');hero.prepend(img);
   }
   paint(true);
  }).catch(()=>{if(valid()&&request===rev)status.textContent='文件信息';});
 }
 async function switchSeason(k,item,b){
  if(busy||key===k)return;
  if(!group.seasons.has(k)){
   busy=true;b.setAttribute('aria-busy','true');status.textContent='正在读取'+seasonName(k)+'…';
   const found=await selectedFolder(item);b.setAttribute('aria-busy','false');busy=false;
   if(!valid())return;
   const more=found&&DavSeries.collect(item,found.items);
   if(!more?.seasons.has(k)){status.textContent='无法识别该季，请在原目录查看';return;}
   group.seasons.set(k,more.seasons.get(k));complete.set(k,found.complete);
  }
  key=k;loadSeason();b.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 function addSeason(k){
  const b=btn('',sectionName(k),()=>switchSeason(k,source.get(k),b),null,sectionName(k));
  const next=viewButtons.find(([n])=>k>0&&(n<=0||n>k));
  tabs.insertBefore(b,next?.[1]||null);
  viewButtons.splice(next?viewButtons.indexOf(next):viewButtons.length,0,[k,b]);
  b.setAttribute('aria-pressed',String(k===key));
 }
 for(const k of [...source.keys()].sort((a,b)=>(a>0?a:1000-a)-(b>0?b:1000-b)))addSeason(k);
 query.addEventListener('input',()=>paint());
 dialog.addEventListener('close',()=>{cleanup.abort();artQueue.clear();},{once:true});
 dialog.showModal();loadSeason();
 tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
 // Only advertise playable sibling seasons. A directory can be an empty stub.
 async function discoverSeasons(){
  for(const [k,item] of numbered){
   if(!valid())return;
   const found=await inspect(item,true);
   if(!valid())return;
   if(!found||source.has(k)||!DavSeries.collect(item,found.items)?.seasons.has(k))continue;
   source.set(k,item);complete.set(k,found.complete);addSeason(k);
  }
 }
 discoverSeasons();
 // Some libraries keep one season in "Title (year)" and name the others explicitly.
 if(companion.length===1){
  const sibling=companion[0];
  inspect(sibling,true).then(found=>{
   if(!valid()||!found)return;
   const other=DavSeries.collect(sibling,found.items);
   if(!other||DavSeries.norm(other.title)!==DavSeries.norm(group.title))return;
   for(const k of other.seasons.keys()){
    if(k<=0||source.has(k))continue;
    source.set(k,sibling);complete.set(k,found.complete);addSeason(k);
   }
  });
 }
}


// Root folders and individual titles have different actions and aspect ratios.
function category(name){
 const groups=[
  [/动漫|动画|anime/i,'sparkle','peach'],[/剧集|电视剧|drama|series|\btv\b/i,'tv','aqua'],
  [/电影|经典|movie|film|classic/i,'video','gold'],[/游戏|game/i,'game','purple'],
  [/音乐|综艺|娱乐|music|entertain/i,'music','rose'],[/纪录|document|travel/i,'globe','aqua'],
  [/app|软件/i,'wall','blue']
 ];
 const group=groups.find(g=>g[0].test(name));
 if(group)return group.slice(1);
 return ['folder',['blue','aqua','peach','purple','gold'][[...name].reduce((v,c)=>v+c.codePointAt(0),0)%5]];
}
function folderArt(name){
 const [shape,color]=category(name),art=el('span','dav-art tone-'+color);
 art.setAttribute('aria-hidden','true');
 const folder=el('span','dav-object');
 folder.append(el('span','dav-sheet'),el('span','dav-sheet'),icon(shape));
 art.append(folder);return art;
}
function makeItem(item){
 const directory=item.directory,collection=directory&&categoryRoot;
 const record=records.get(item.path)||{item,epoch};
 if(directory)records.set(item.path,record);
 const card=el('article','dav-entry '+(layout==='wall'?'dav-poster-card':'dav-file')+(collection?' dav-group':''));
 const browse=()=>go(current,{path:item.path});
 const primary=btn('dav-poster-button',item.name,event=>{
  if(!directory){
   if(!item.video)return;
   const movie=movieFor(item,[item]);
   return movie?openFilm(item,movie):play(item,primary,localSeries,!!event?.shiftKey);
  }
  return collection?browse():choose(item,primary);
 });
 const title=el('span','dav-poster-title'),meta=el('span','dav-poster-meta'),copy=el('span','dav-copy'),visual=el('span','dav-poster-visual');
 const badge=el('span','dav-poster-badge'),action=el('span','dav-poster-action');
 if(layout==='wall'&&!collection){
  const fallback=el('span','dav-placeholder');
  fallback.append(directory?folderArt(item.name):icon(item.video?'video':'file'));
  if(!directory)fallback.append(el('span','',window.davMediaLabel(item.name).title));
  visual.append(fallback,badge,action);
 }else visual.append(collection&&layout==='wall'?folderArt(item.name):icon(directory?'folder':item.video?'video':'file'));
 copy.append(title,meta);primary.append(visual,copy);card.append(primary);
 const stats=el('span','dav-file-stats');
 if(layout==='list')primary.append(stats);
 const side=directory?btn('dav-folder-open','',()=>collection?choose(item,side):browse(),collection?'play':'folder'):null;
 if(side)card.append(side);
 let img,titlePath,priorFailure,parsedShow,parsedMovie,queuedCover;
 function catalogPoster(data){
  if(!data?.poster||!card.isConnected||record.epoch!==epoch||layout!=='wall')return;
  const pic=el('img');pic.alt='';pic.loading='lazy';pic.decoding='async';
  pic.addEventListener('load',()=>{
   if(!card.isConnected||record.epoch!==epoch)return;
   img?.remove();img=pic;visual.classList.add('has-poster');
  });
  pic.addEventListener('error',()=>pic.remove());
  visual.append(pic);posterQueue.observe(pic,artUrl(data,'poster'));
 }
 // Only retry a missing poster if we have a different cleaned title.
 function coverFallback(){
  if(parsedMovie&&priorFailure&&!img&&card.isConnected&&!queuedCover){
   queuedCover=true;
   queueFilmCover(parsedMovie,item,()=>card.isConnected&&record.epoch===epoch,hit=>{
    if(!img)catalogPoster(hit);
    title.textContent=hit.title;
   });
   return;
  }
  if(!parsedShow||!priorFailure||img||!card.isConnected||!hasCatalog()||
     DavSeries.norm(identify(item).title)===DavSeries.norm(parsedShow.lookup))return;
  const wanted=titlePath,subject=parsedShow;
  priorFailure=false;
  if(!record.cover)record.cover=makeSeasonCatalog(controller?.signal).search(subject.lookup)
   .then(items=>DavSeries.matchSeries(items,subject)).catch(()=>null);
  record.cover.then(show=>{
   if(!show?.poster||!card.isConnected||titlePath!==wanted||record.epoch!==epoch||img)return;
   const pic=el('img');pic.alt='';pic.decoding='async';pic.loading='lazy';
   pic.addEventListener('load',()=>{
    if(titlePath!==wanted||img){pic.remove();return;}
    img=pic;visual.classList.add('has-poster');
   });
   pic.addEventListener('error',()=>pic.remove());
   visual.append(pic);posterQueue.observe(pic,artUrl(show,'poster'));
  });
 }
 function loadPoster(path){
  if(path===titlePath||layout!=='wall'||collection)return;
  titlePath=path;
  const pic=el('img');pic.alt='';pic.decoding='async';pic.loading='lazy';
  pic.addEventListener('load',()=>{
   if(!card.isConnected||path!==titlePath)return;
   img?.remove();img=pic;visual.classList.add('has-poster');
  });
  pic.addEventListener('error',()=>{
   pic.remove();if(titlePath===path){priorFailure=true;coverFallback();}
  });
  visual.append(pic);posterQueue.observe(pic,'/api/webdav/poster?'+new URLSearchParams({id:current,path}));
 }
 function refresh(){
  const result=record.result;
  const single=result?.complete&&result.items.length===1?result.items[0]:null;
  const count=result?.items.length;
  const file=single||item;
  const label=identify(file);
  const playable=!!(single||item.video),known=!!count;
  const ext=file.name.split('.').at(-1).toUpperCase();
  const format=label.format||(playable?ext:'');
  const movie=!collection&&(directory?known:item.video)?movieFor(item,directory?result.items:[item]):null;
  const hint=movie&&filmHints.get(filmKey(current,item));
  const series=!movie&&directory&&!collection&&count>1?DavSeries.collect(seriesFolder(item),result.items):null;
  const parsed=series&&[...series.seasons].filter(([k])=>k!==-2);
  const total=parsed?.reduce((n,[,list])=>n+list.length,0);
  const grouped=parsed?.some(([,list])=>list.some(r=>r.end!==r.ep));
  const labelCount=series?total+(grouped?' 项':' 集'):count+' 个视频';
  const summary=known?labelCount+(result.complete?'':' · 部分'):'';
  const scope=movie?'影片详情 ':collection?'打开文件夹 ':directory?(single?'播放文件夹内影片 ':known?'选择文件夹内影片 ':result?.complete?'打开文件夹 ':'查找视频 '):item.video?'播放 ':'文件 ';
  describe(primary,scope+item.name);
  primary.title=item.name;
  if(side)describe(side,(collection?'查找视频 ':'打开文件夹 ')+item.name);
  if(!directory&&!item.video)primary.disabled=true;
  const technical=[label.year,layout==='list'&&format,playable&&size(file.size)].filter(Boolean);
  title.textContent=movie?(hint?.title||movie.title):series?series.title+(parsed.length===1&&series.first>=0?' · '+seasonName(series.first):''):collection||!item.video&&!directory?item.name:label.title;
  meta.textContent=movie?[movie.year,movie.disc?'蓝光原盘':identify(movie.files[0]).format,movie.files.length>1?movie.files.length+' 个版本':size(movie.files[0].size)].filter(Boolean).join(' · '):collection?(summary||'浏览目录'):playable?technical.join(' · '):directory?([summary||(result?'浏览目录':'识别中…'),format].filter(Boolean).join(' · ')):size(item.size);
  if(layout==='list'&&!collection&&title.textContent!==item.name){
   const raw=el('span','dav-raw',item.name);raw.title=item.name;
   copy.replaceChildren(title,raw,meta);
  }
  stats.textContent=date(item.modified);
  badge.hidden=!playable&&!known;
  badge.textContent=movie?(movie.disc?'BDMV':identify(movie.files[0]).format||'电影'):playable?format:series?'选集':'选择影片';
  action.replaceChildren(icon(movie?'video':playable||known?'play':'folder'));
  parsedMovie=movie;
  parsedShow=series;
  if(hint?.poster&&layout==='wall'&&!img){
   titlePath='matched';queueMicrotask(()=>catalogPoster(hint));
  }else if(directory||item.video)loadPoster(movie?item.path:file.path);
  if(priorFailure)coverFallback();
 }
 refresh();record.render=refresh;
 if(directory&&!collection){
  if(observer){card.item=item;observer.observe(card);}else inspect(item);
 }
 return card;
}
function showMore(){
 const offset=files.childElementCount??0;
 files.append(...shown.slice(offset,visible).map(makeItem));
 const more=$('#dav-more');
 more.hidden=shown.length<=visible;
 more.textContent='加载更多 · 剩余 '+Math.max(0,shown.length-visible)+' 项';
}
function drawFiles(){
 if(!listing)return;
 posterQueue.clear();observer?.disconnect();
 if(folderPending){folderPending=null;feedback();}
 for(const r of jobs.splice(0)){r.promise=null;r.done(null);}
 for(const r of records.values())r.render=null;
 const q=matchKey(search.value),only=$('#dav-only-video').checked;
 const dirCount=listing.items.filter(x=>x.directory).length;
 categoryRoot=listing.breadcrumbs.length===1&&dirCount>=4&&dirCount<=24&&!listing.items.some(x=>x.video);
 shown=listing.items.filter(x=>(!only||x.directory||x.video)&&(!q||matchKey(x.name).includes(q)||matchKey(identify(x).title).includes(q))).sort(compare);
 $('#dav-item-count').textContent=shown.length+(q?' 项匹配':' 项');
 files.classList.toggle('dav-wall',layout==='wall');
 files.classList.toggle('dav-wide',categoryRoot);
 for(const mode of ['wall','list'])$('#dav-view-'+mode).setAttribute('aria-pressed',String(layout===mode));
 files.replaceChildren();showMore();
 if(!shown.length){
  const empty=el('div','dav-no-files');
  empty.append(icon(q?'search':'folder'),el('strong','',q?'没有匹配的文件':listing.items.length?'没有视频或目录':'这个目录是空的'));
  if(q||listing.items.length){
   const label=q?'清空搜索':'显示全部文件';
   empty.append(btn('dav-link',label,()=>{if(q)search.value='';else $('#dav-only-video').checked=false;drawFiles();search.focus();},null,label));
  }
  files.append(empty);
 }
}
function release(){
 filmJobs.length=0;
 for(const selector of ['#dav-match','#dav-versions','#dav-series']){
  const dialog=$(selector);
  if(dialog?.open)dialog.close();
 }
 epoch++;observer?.disconnect();controller?.abort();posterQueue.clear();
 if(typeof clearTimeout==='function')clearTimeout(debounce);
 jobs.splice(0).forEach(job=>job.done(null));
 records.clear();folderPending=null;
}
let localSeries=null;
function listingReady(data,position){
 localSeries=null;
 listing=data;current=data.connection.id;visible=position?.visible||step;
 search.value=position?.term||'';
 $('#dav-browser').hidden=false;$('#dav-empty').hidden=true;
 $('#dav-up').disabled=data.breadcrumbs.length<2;
 const crumbs=$('#dav-breadcrumb');crumbs.replaceChildren();
 data.breadcrumbs.forEach((c,i)=>{
  if(i)crumbs.append(icon('next'));
  const b=btn('dav-crumb',c.name,()=>go(current,storage.get(current+'|'+c.path)||{path:c.path}),!i?'server':null,i?c.name:'根目录');
  if(i===data.breadcrumbs.length-1)b.setAttribute('aria-current','location');
  crumbs.append(b);
 });
 crumbs.scrollLeft=crumbs.scrollWidth;
 if(window.IntersectionObserver)observer=new window.IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting||!entry.target.isConnected)continue;
   observer.unobserve(entry.target);inspect(entry.target.item);
  }
 },{rootMargin:'180px'});
 drawConnections();drawFiles();
 const localFiles=data.items.filter(x=>x.video);
 const slot=$('#dav-series-shortcut');
 if(!slot){
  const area=el('div','ds-shortcut');area.id='dav-series-shortcut';
  files.before?.(area);
 }
 const area=$('#dav-series-shortcut');
 if(area){
  area.hidden=true;area.replaceChildren();
  if(localFiles.length){
   const leaf=data.breadcrumbs.at(-1)?.name||'';
   const parent=data.breadcrumbs.at(-2)?.name;
   const season=DavSeries.folder(leaf);
   const name=parent&&!season.title&&season.season!=null?parent+' '+leaf:leaf;
   const item={name,path:data.path,directory:true};
   const group=DavSeries.collect(item,localFiles);
   if(group)localSeries={folder:item,group};
   if(group&&localFiles.length>1){
    const show=btn('dav-link','智能选集',()=>showSeries(item,{items:localFiles,complete:true},show,group),'tv','智能选集');
    area.append(show,el('span','',group.title+' · '+localFiles.length+' 个视频'));
    area.hidden=false;
   }
  }
 }
 if(area&&area.hidden&&data.breadcrumbs.length>1&&data.items.some(x=>x.directory&&DavSeries.folder(x.name).season!=null)){
  const name=data.breadcrumbs.at(-1).name;
  const show=btn('dav-link','整剧选集',()=>choose({name,path:data.path,directory:true},show),'tv','整剧选集');
  area.append(show,el('span','',name));area.hidden=false;
 }
 const generation=epoch;
 window.requestAnimationFrame?.(()=>{if(generation===epoch)window.scrollTo({top:position?.scroll||0,behavior:'instant'});});
}

let token=0,cursor=null;
function remember(){
 if(!listing)return;
 const pos={id:current,path:listing.path,term:search.value,visible,scroll:window.scrollY||0};
 storage.set(current,pos);storage.set(current+'|'+listing.path,pos);
 if(cursor!==null)positions.set(cursor,pos);
 lastPosition=pos;
}
function start(id,refresh){
 release();forced=refresh;current=id;listing=null;
 controller=typeof AbortController==='function'?new AbortController():null;
 $('#dav-browser').hidden=true;drawConnections();
 feedback('正在读取目录…');
 page.setAttribute('aria-busy','true');
 return epoch;
}
function commit(data,pos,how){
 if(how!=='pop'){
  cursor=++token;
  history[how==='push'&&history.pushState?'pushState':'replaceState']({cinemaDav:cursor},'',window.location.href);
 }
 feedback();listingReady(data,pos);
 positions.set(cursor,{...pos,id:current,path:listing.path});
 if(positions.size>120)positions.delete(positions.keys().next().value);
 page.setAttribute('aria-busy','false');
}
async function go(id,pos={},how='push',refresh=false){
 if(!id)return;
 if(listing?.path===pos.path&&id===current&&!refresh&&how==='push')return;
 if(how!=='pop')remember();
 const gen=start(id,refresh);
 try{
  const args=new URLSearchParams({id,...(pos.path?{path:pos.path}:{}),...(refresh?{refresh:1}:{})});
  const data=await api('browse?'+args,undefined,controller?.signal);
  if(gen===epoch)commit(data,pos,how);
 }catch(e){
  if(epoch!==gen)return;
  page.setAttribute('aria-busy','false');
  feedback(e.message,true,()=>go(id,pos,how,true));
  const note=$('#dav-feedback');
  if(pos.path)note.append(btn('dav-link','根目录',()=>go(id,{},how),'folder','根目录'));
  note.append(btn('dav-link','管理连接',manage,null,'管理连接'));
 }
}
async function loadConnections(){
 const ticket=++sourceRequest;
 feedback('正在读取连接…');
 try{
  const data=await api('connections');
  if(ticket!==sourceRequest||!window.webdavVisible)return;
  connections=data.connections;
  const preferred=connections.find(c=>c.id===lastPosition?.id)||connections[0];
  if(preferred)return go(preferred.id,storage.get(preferred.id),'replace');
  current=null;listing=null;drawConnections();$('#dav-browser').hidden=true;feedback();
 }catch(e){if(ticket===sourceRequest)feedback(e.message,true,loadConnections);}
}
function enter(){
 if(typeof window.closeDetail==='function')window.closeDetail(false);
 window.webdavVisible=true;$('#browse-page').hidden=true;$('#detail-page').hidden=true;page.hidden=false;
 document.querySelectorAll('.rail-btn').forEach(b=>{b.classList.toggle('active',b.id==='webdav-nav');b.removeAttribute('aria-current');});
 $('#webdav-nav').setAttribute('aria-current','page');
 window.scrollTo({top:0,behavior:'instant'});
}
function leave(){
 if(!window.webdavVisible)return;
 remember();release();sourceRequest++;
 window.webdavVisible=false;listing=null;cursor=null;
 page.hidden=true;$('#dav-browser').hidden=true;$('#browse-page').hidden=false;
 $('#webdav-nav').classList.remove('active');$('#webdav-nav').removeAttribute('aria-current');
}
window.handleDavHistory=state=>{
 const pos=positions.get(state?.cinemaDav);
 if(!pos||!connections.some(c=>c.id===pos.id)){leave();return false;}
 remember();cursor=state.cinemaDav;
 if(!window.webdavVisible)enter();
 go(pos.id,pos,'pop');return true;
};
$('#webdav-nav').addEventListener('click',()=>{
 if(window.webdavVisible&&listing){window.scrollTo({top:0,behavior:'instant'});return;}
 enter();return loadConnections();
});
document.querySelectorAll('[data-view]').forEach(n=>n.addEventListener('click',leave,{capture:true}));
function manage(){
 const c=connections.find(x=>x.id===current);if(!c)return;
 const dialog=makeDialog('dav-manage',c.name);
 const u=new URL(c.url);
 dialog.append(el('p','dav-address',u.host+u.pathname),el('p','',c.remembered?'已保存在此设备。断开会移除保存的连接和固定目录，并中断此连接的播放。':'仅本次会话。断开会移除固定目录，并中断此连接的播放。'));
 const row=el('div','dav-confirm');
 const cancel=btn('dav-link','取消',()=>dialog.close(),null,'取消');
 const danger=btn('dav-danger','断开连接',async()=>{
  danger.disabled=true;
  try{
   await api('disconnect',{id:c.id});
   window.cinemaLauncher?.refresh();
   write('pins',JSON.stringify(pins().filter(x=>x.id!==c.id)));
   for(const [key,p] of positions)if(p.id===c.id)positions.delete(key);
   for(const [key,p] of storage)if(p.id===c.id)storage.delete(key);
   dialog.close();release();listing=current=lastPosition=null;$('#dav-browser').hidden=true;
   await loadConnections();
  }catch(e){dialog.close();feedback(e.message,true);}
  finally{danger.disabled=false;}
 },null,'断开连接');
 row.append(cancel,danger);dialog.append(row);dialog.showModal();cancel.focus();
}
const form=$('#dav-form'),dialog=$('#dav-dialog'),password=$('#dav-password');
function passwordMode(show){
 password.type=show?'text':'password';
 const eye=$('#dav-eye');describe(eye,show?'隐藏密码':'显示密码');eye.setAttribute('aria-pressed',String(show));
}
function add(){
 form.reset();passwordMode(false);$('#dav-form-message').textContent='';dialog.showModal();$('#dav-name').focus();
}
$('#dav-add').addEventListener('click',add);
$('#dav-empty-add').addEventListener('click',add);
$('#dav-eye').addEventListener('click',()=>passwordMode(password.type==='password'));
$('#dav-cancel').addEventListener('click',()=>{if(!formBusy)dialog.close();});
dialog.addEventListener('cancel',e=>{if(formBusy)e.preventDefault();});
dialog.addEventListener('close',()=>{password.value='';passwordMode(false);});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(formBusy)return;
 const note=$('#dav-form-message'),address=$('#dav-url').value.trim(),name=$('#dav-name').value.trim();
 let url;
 try{
  url=new URL(address.includes('://')?address:'https://'+address);
  if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password||url.search||url.hash)throw Error();
 }catch{note.textContent='请填写有效的 HTTP 或 HTTPS 地址，账号与密码请分开填写。';$('#dav-url').focus();return;}
 if(!name){note.textContent='请填写连接名称';$('#dav-name').focus();return;}
 formBusy=true;$('#dav-submit').disabled=true;$('#dav-cancel').disabled=true;
 note.textContent='正在验证连接并读取目录…';
 try{
  const data=await api('connect',{name,url:url.href,username:$('#dav-user').value,password:password.value,remember:$('#dav-remember').checked});
  window.cinemaLauncher?.refresh();
  connections=connections.filter(c=>c.id!==data.connection.id);connections.push(data.connection);
  dialog.close();sourceRequest++;if(!window.webdavVisible)return;
  remember();start(data.connection.id,false);commit(data,{},'push');
 }catch(err){note.textContent=err.message;}
 finally{formBusy=false;$('#dav-submit').disabled=false;$('#dav-cancel').disabled=false;}
});
for(const [id,symbol,label] of [
 ['up','up','上一级'],['reload','refresh','刷新目录'],['disconnect','more','管理当前连接'],
 ['pin','pin','固定当前目录'],['view-wall','wall','海报墙'],['view-list','list','列表'],['eye','eye','显示密码'],['cancel','close','关闭']
]){
 const n=$('#dav-'+id);describe(n,label);n.replaceChildren(icon(symbol));
}
$('#dav-add').prepend?.(icon('plus'));$('.dav-searchbox').prepend?.(icon('search'));$('.dav-sort').prepend?.(icon('sort'));
$('.dav-orbit').append(folderArt('云端'));
$('#dav-up').addEventListener('click',()=>{
 const path=listing?.breadcrumbs.at(-2)?.path;
 if(path)go(current,storage.get(current+'|'+path)||{path});
});
$('#dav-reload').addEventListener('click',()=>{remember();if(current)go(current,storage.get(current),'replace',true);});
$('#dav-disconnect').addEventListener('click',manage);
$('#dav-pin').addEventListener('click',pin);
$('#dav-sort').value=sort;
$('#dav-sort').addEventListener('change',e=>{sort=e.target.value;write('sort',sort);visible=step;drawFiles();});
$('#dav-only-video').checked=read('only','1')!=='0';
$('#dav-only-video').addEventListener('change',e=>{write('only',e.target.checked?'1':'0');visible=step;drawFiles();});
let debounce;
search.addEventListener('input',()=>{
 clearTimeout(debounce);
 debounce=setTimeout(()=>{visible=step;drawFiles();},95);
});
$('#dav-more').addEventListener('click',()=>{
 const first=visible;visible+=step;showMore();
 files.children[first]?.querySelector('button')?.focus({preventScroll:true});
});
for(const mode of ['wall','list'])$('#dav-view-'+mode).addEventListener('click',()=>{
 if(layout===mode)return;
 layout=mode;write('layout',mode);drawFiles();
});
})();

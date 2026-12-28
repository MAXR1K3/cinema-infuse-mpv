const $ = selector => document.querySelector(selector);
let library = { items: [], embyItems: [], recent: [] };
let view = 'home';
let ratingSort='';
let query = '';
let categoryStack = [];
let subfilters={genre:'',year:'',status:'',watched:''},subgenres=[],subgenreExpanded=false,subfilterEpoch=0;
let categoryItems = [];
let categoryTotal = 0;
let categoryHasMore = false;
let categoryLoading = false;
let categoryError = '';
let categoryRequest = 0;
let seriesSeasons = [];
let activeSeason = null;
let visibleCount = 80;
let searchItems = [];
let searchTotal = 0;
let searchHasMore = false;
let searchRequest = 0;
let searching = false;
let detailItem = null;
const selectedSources = new Map();
let browseScroll = 0;
let favorites = [];
let followedSeries = [];
let nextUp = [];
let resumeItems = [];
let recentItems = [];
let recentLoaded = false;
const playbackTime = value => {
  const seconds=Math.max(0,Math.floor(Number(value)||0)),hours=Math.floor(seconds/3600);
  return `${hours ? hours+':' : ''}${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
};
let detailProgressRequest=0;
let personItems = [];
let personTotal = 0;
let personHasMore = false;
let person = null;
let personOrigin = null;
let personNextStart=0;
let personLoading=false;
const personLoader=createLatestPersonRequest(params=>getJson(`/api/emby/person?${params}`));
const itemById = id => library.items.find(item => item.id === id);
const isContainer = item => !!(item.folder || ['Series', 'Season', 'Folder', 'CollectionFolder', 'BoxSet'].includes(item.type));
let pageEnterAnimation;
function animatePageIn(element, event) {
  // A rapid keyboard/reduced-motion navigation must also stop a prior pointer transition.
  pageEnterAnimation?.cancel();
  pageEnterAnimation = undefined;
  // Navigating by keyboard or with reduced motion should never wait for an animation.
  if (!event?.detail || matchMedia('(prefers-reduced-motion: reduce)').matches || !element.animate) return;
  pageEnterAnimation = element.animate([
    { opacity: 0.45, transform: 'translate3d(0, 8px, 0)' },
    { opacity: 1, transform: 'translate3d(0, 0, 0)' }
  ], { duration: 180, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}
const seasonLabel = season => season.unclassified ? '全部集数' : season.indexNumber === 0 ? '特别篇' : Number.isInteger(season.indexNumber) ? `第 ${season.indexNumber} 季` : season.title;
function ratingCaption(item){const scores=item.ratings || [];const primary=scores.find(x=>x.key===ratingSort) || scores.find(x=>['imdb','douban','tomatoes'].includes(x.key)) || scores[0];return primary?primary.name+' '+primary.display:'';}
function rememberRatings(id,ratings){for(const rows of [library.items,library.embyItems,categoryItems,searchItems,personItems,favorites,followedSeries,resumeItems,recentItems])for(const item of rows || [])if(item.id===id)item.ratings=ratings;}
function davArtwork(item){
  const dav=item.dav;
  if(item.source!=='webdav'||!dav?.id||!dav.posterPath)return '';
  return '/api/webdav/poster?'+new URLSearchParams({id:dav.id,path:dav.posterPath});
}
let featureId = '', featureItems = [];
function renderFeature(items) {
  const unique = new Map();
  for (const item of items) {
    if (item && !unique.has(item.id) && !item.folder) unique.set(item.id, item);
  }
  const pool = [...unique.values()];
  featureItems = [...pool.filter(x=>x.backdrop && x.overview), ...pool.filter(x=>x.backdrop && !x.overview),
    ...pool.filter(x=>!x.backdrop && x.poster)].slice(0,5);
  if (!featureItems.length && pool.length) featureItems = pool.slice(0,1);
  if (!featureItems.length) { $('#hero').hidden = true; return; }
  showFeature(Math.max(0, featureItems.findIndex(x=>x.id === featureId)));
}
function showFeature(index) {
  const item = featureItems[index];
  if (!item) return;
  const title = (item.type === 'Episode' && item.seriesName ? item.seriesName : item.title)?.trim() || '未命名作品';
  const art = $('.hero-art');
  const src = '/art/' + encodeURIComponent(item.id) + '/';
  if (art.dataset.id !== item.id) {
    art.dataset.id = item.id;
    art.replaceChildren();
    if (item.backdrop || item.poster || davArtwork(item)) {
      const img = new Image();
      img.alt = ''; img.fetchPriority = 'high';
      img.onload = () => img.classList.add('ready');
      img.onerror = () => {
        if (item.poster && img.src.endsWith('/backdrop')) img.src = src + 'poster';
        else img.remove();
      };
      img.src = davArtwork(item) || src + (item.backdrop ? 'backdrop' : 'poster');
      art.append(img);
    }
  }
  const resume = item.resumeSeconds > 3 && !item.completed;
  $('#hero-pill').textContent = resume ? '接着看　'+playbackTime(item.resumeSeconds) : '影院精选';
  $('#hero-title').textContent = title;
  $('#hero-title').classList.toggle('long', title.length > 12);
  $('#hero-title').title = title;
  const meta = $('#hero-meta');
  meta.replaceChildren();
  const score = ratingCaption(item);
  if (score) {
    const label = document.createElement('span');
    label.className = 'film-score'; label.title = score;
    label.textContent = '★ ' + score.replace(/^Emby 社区 /,'').replace(/\/10$/,'');
    meta.append(label);
  }
  const runtime = item.runtimeMinutes || Math.round((item.durationSeconds || 0)/60);
  const length = runtime >= 60 ? Math.floor(runtime/60)+' 小时 '+runtime%60+' 分' : runtime ? runtime+' 分钟' : '';
  const episode = item.type === 'Episode' ? [item.parentIndexNumber != null ? '第 '+item.parentIndexNumber+' 季' : '',item.indexNumber != null ? '第 '+item.indexNumber+' 集' : item.title].filter(Boolean).join(' ') : '';
  for (const value of [item.year,episode || length,(item.genres || []).slice(0,3).join(' / ')].filter(Boolean)) {
    const el = document.createElement('span'); el.textContent = value; meta.append(el);
  }
  const overview = (item.overview || item.tagline || '').trim();
  const plot = overview.match(/(?:^|[。！？])((?:故事讲述|故事发生在|影片讲述)[^。！？]{24,}[。！？]?)/);
  $('#hero-summary').textContent = plot?.[1] || overview;
  const action = $('#hero-play');
  action.querySelector('span').textContent = isContainer(item) ? '浏览剧集' : resume ? '继续播放' : '立即播放';
  action.onclick = e => isContainer(item) ? browseFromDetail(item,e) : playFromShelf(item,action,e);
  playbackButton(action,item);
  $('#hero-more').onclick = e => openDetail(item,e);
  $('.feature-controls').hidden = featureItems.length < 2;
  const dots = $('#feature-index');
  if (dots.childElementCount !== featureItems.length) {
    dots.replaceChildren(...featureItems.map((_,i) => {
      const b = document.createElement('button'); b.type = 'button';
      b.onclick = () => { featureId = featureItems[i].id; showFeature(i); };
      return b;
    }));
  }
  [...dots.children].forEach((b,i) => {
    b.setAttribute('aria-label','查看 ' + (featureItems[i].seriesName || featureItems[i].title));
    b.setAttribute('aria-pressed',String(i===index));
    const film=featureItems[i];
    b.title=film.seriesName || film.title;
    if(b.dataset.film!==film.id){
      b.dataset.film=film.id;
      const shot=document.createElement('img');shot.alt='';shot.decoding='async';shot.loading='lazy';
      const root='/art/'+encodeURIComponent(film.id)+'/';
      shot.onerror=()=>{if(film.poster && shot.src.endsWith('/backdrop'))shot.src=root+'poster';else shot.remove();};
      shot.src=davArtwork(film)||root+(film.backdrop?'backdrop':'poster');b.replaceChildren(shot);
    }
  });
}
// A file has a single pending launch, even when it appears on several shelves.
const pendingLaunches = new Set(), recentLaunches = new Map();
const playbackControls = new WeakMap();
let playbackMessage=0, playbackNotice;
function activeFile(item, source) {
  const dav=item.dav;
  if (!dav) return null;
  const i=item.sources?.findIndex(row=>row.id===source);
  return dav.files?.[i] || (!dav.files?.length && dav.path ? {path:dav.path} : null);
}
function launchKey(item) {
  const file=activeFile(item,selectedSources.get(item.id)||item.recommendedSourceId);
  return item.source==='webdav' && file ? JSON.stringify(['dav',item.dav.id,file.path]) : item.id;
}
function playbackButton(button,item) {
  playbackControls.set(button,item);
  button.dataset.cinemaPlay='';
  button.title=button.getAttribute('aria-label')||'播放';
  button.title+=' · Shift 点击另开窗口';
  syncLaunch(button);
}
function syncLaunch(button) {
  const item=playbackControls.get(button);
  if(!item)return;
  const busy=pendingLaunches.has(launchKey(item));
  button.disabled=busy;
  button.toggleAttribute('data-launching',busy);
  button.setAttribute('aria-busy',String(busy));
}
function syncLaunchControls() {
  document.querySelectorAll('[data-cinema-play]').forEach(syncLaunch);
  if(!detailItem)return;
  const item=detailItem, busy=pendingLaunches.has(launchKey(item));
  const needsSource=['emby','webdav'].includes(item.source);
  const playable=!isContainer(item) && (!needsSource || item.sources?.some(x=>x.direct && x.id===selectedSources.get(item.id)));
  for(const node of [$('#detail-play'),$('#detail-restart'),$('#detail-new-window')]){
    node.disabled=!playable || busy;
    node.setAttribute('aria-busy',String(busy));
  }
  $('#detail-play').toggleAttribute('data-launching',busy);
  $('#detail-source-options').querySelectorAll('input').forEach((input,i)=>{
    input.disabled=busy || !item.sources?.[i]?.direct;
  });
}
async function runPlayback(key, mode, task) {
  const recent=recentLaunches.get(key);
  if(pendingLaunches.has(key) || (recent?.mode===mode && Date.now()-recent.time<550))return;
  pendingLaunches.add(key);
  try{
    syncLaunchControls();
    const result=await task();
    if(result){
      if(recentLaunches.size>=48)recentLaunches.delete(recentLaunches.keys().next().value);
      recentLaunches.set(key,{mode,time:Date.now()});
      scheduleWatchRefresh(1200);
    }
    return result;
  }finally{
    pendingLaunches.delete(key);
    syncLaunchControls();
  }
}
function playbackText(item, data, fromBeginning, newWindow) {
  if(data.reused)return '《'+item.title+'》已有播放窗口，可从任务栏返回';
  const position=data.resumeSeconds>3?' · 从 '+playbackTime(data.resumeSeconds)+' 继续':fromBeginning?' · 从头播放':'';
  return (newWindow?'已在新窗口打开':'已交给 mpv 播放')+'《'+item.title+'》'+position+(data.sourceName?' · '+data.sourceName:'');
}
function reportLaunch(item, text, failed=false) {
  if (detailItem?.id===item.id) {
    const status=$('#detail-status');
    status.textContent=text;
    status.classList.toggle('error',failed);
    return;
  }
  if(detailItem || window.webdavVisible)return;
  const status=$('#status');
  clearTimeout(playbackNotice);
  status.classList.remove('quiet');
  status.classList.toggle('error',failed);
  status.classList.toggle('notice',!failed);
  status.textContent=text;
  if(!failed)playbackNotice=setTimeout(()=>{
    if(status.textContent===text){status.classList.remove('notice');status.classList.add('quiet');}
  },3600);
}
function playFromShelf(item,button,event) {
  if(button.disabled)return;
  return play(item,false,!!event?.shiftKey);
}
window.cinemaLauncher={run:runPlayback,refresh:()=>scheduleWatchRefresh(50)};

const shelfUpdates = [];
function updateShelfControls() { requestAnimationFrame(() => shelfUpdates.forEach(fn=>fn())); }
// Static line icons share the same scale in toolbars, dialogs and detail actions.
const paths = {
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  play:'M7 4.5 20 12 7 19.5Z', heart:'M12 21 3.8 13C-1 7 6.5 0 12 6.5 17.5 0 25 7 20.2 13Z',
  check:'m4 12 5 5L20 6', plus:'M12 4v16M4 12h16', close:'M6 6l12 12M18 6 6 18',
  back:'M20 12H4m7-7-7 7 7 7', up:'M12 20V4m-7 7 7-7 7 7', down:'m6 9 6 6 6-6',
  restart:'M3 11a9 9 0 1 1 2.4 7M3 4v7h7', history:'M3 11a9 9 0 1 1 2.4 7M3 4v7h6m3-4v5l3 2',
  wall:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M3 5h2v2H3zm6 1h12M3 11h2v2H3zm6 1h12M3 17h2v2H3zm6 1h12',
  dense:'M3 3h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4zM3 10h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4zM3 17h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4z',
  layers:'m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  screen:'M3 4h18v13H3zM8 21h8M10 8l4 2.5-4 2.5z',
  cloud:'M6 19a5 5 0 1 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8Z',
  cc:'M2 5h20v14H2zM5 11h4m3 0h6M5 15h7m3 0h4',
  eye:'M2 12Q12 -3 22 12 12 27 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  hide:'M3 3l18 18M6 6q-3 2-4 6 6 9 14 6M10 5q7-1 12 7l-2 3',
  another:'M14 4h6v6m0-6L10 14M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4',
  unlink:'M9 15l6-6M5 9 4 10a6 6 0 0 0 9 9l2-2M9 7l2-2a6 6 0 0 1 9 9l-1 1'
};
function glyph(key, size=18) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  for(const [k,v] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:key==='play'?'currentColor':'none',stroke:'currentColor','stroke-width':1.8,'stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':true,class:'symbol'})) svg.setAttribute(k,v);
  path.setAttribute('d',paths[key]); svg.append(path); return svg;
}
function action(node,key,label=node.textContent) {
  node.classList.add('with-icon');
  node.replaceChildren(glyph(key),label.replace(/^[←＋▶♡♥✓]\s*|\s*→$/gu,''));
}
function tool(key,label,handler) {
  const b=document.createElement('button'); b.type='button'; b.className='icon-tool';
  b.title=label; b.setAttribute('aria-label',label); b.append(glyph(key)); b.onclick=handler; return b;
}
function setupControls(){
  $('#detail-new-window').append(glyph('another',19));
  const personalIcons={resume:'play',recent:'history',favorites:'heart',following:'layers'};
  const tabs=$('#collection-tabs');
  for(const b of document.querySelectorAll('.personal-menu button')){
    b.querySelector('.rail-icon').replaceChildren(glyph(personalIcons[b.dataset.view]));
    b.append(document.createElement('small'));
    const tab=document.createElement('button');tab.type='button';tab.dataset.section=b.dataset.view;
    tab.append(glyph(personalIcons[b.dataset.view]),b.getAttribute('aria-label'),document.createElement('small'));
    tab.onclick=()=>b.click();tabs.append(tab);
  }
  for(const [id,key] of Object.entries({'detail-back':'back','season-return':'back','context-back':'back','detail-browse':'layers','detail-restart':'restart','detail-ratings-settings':'sliders','ratings-settings-open':'sliders','subtitle-search-button':'search','dav-add':'plus','dav-empty-add':'plus','subfilter-reset':'restart','category-retry':'restart','more':'down','dav-more':'down'}))action($('#'+id),key);
  $('.subtitle-icon').replaceChildren(glyph('cc',22));
  $('.subtitle-chevron').replaceChildren(glyph('down'));
  action($('#season-detail'),'layers');
  const filter=$('#emby-subfilters');
  const toggle=tool('down','展开或收起筛选',()=>{
    const folded=filter.classList.toggle('folded');toggle.setAttribute('aria-expanded',String(!folded));
  });
  toggle.id='filter-fold';toggle.setAttribute('aria-expanded','true');
  filter.querySelector('.subfilter-head').append(toggle);
  const tools=$('.rating-toolbar'), modes=$('#layout-tools');
  $('#all-title').after($('#count')); tools.append(modes);
  function layout(value) {
    $('#grid').dataset.layout=value;
    for(const b of modes.children)b.setAttribute('aria-pressed',String(b.dataset.layout===value));
  }
  for(const [key,name] of [['wall','标准海报'],['dense','紧凑海报'],['list','图文列表']]){
    const b=tool(key,name,()=>{layout(key);try{localStorage.setItem('cinema.layout',key);}catch{}});
    b.dataset.layout=key; modes.append(b);
  }
  let saved;try{saved=localStorage.getItem('cinema.layout');}catch{}
  layout(['dense','list'].includes(saved)?saved:'wall');
  const categories=$('#emby-categories'), more=$('#category-expand');
  more.onclick=()=>{
    const expanded=categories.classList.toggle('expanded');
    more.setAttribute('aria-expanded',String(expanded));
    more.firstElementChild.textContent=expanded?'收起':'全部分类';
    if(!expanded)revealCategory();
  };
  categories.addEventListener('scroll',()=>categories.classList.toggle('scrolled',categories.scrollLeft>5),{passive:true});
  categories.addEventListener('wheel',e=>{
    if(!e.ctrlKey && !e.shiftKey && Math.abs(e.deltaY)>Math.abs(e.deltaX) && categories.scrollWidth>categories.clientWidth){
      const left=categories.scrollLeft;categories.scrollLeft+=e.deltaY;
      if(left!==categories.scrollLeft)e.preventDefault();
    }
  },{passive:false});
  new ResizeObserver(revealCategory).observe(categories);
  more.append(glyph('down',16));
  const top=tool('up','回到顶部',()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));
  top.id='to-top';document.body.append(top);
  const position=()=>top.hidden=window.scrollY<Math.max(550,innerHeight*.8);
  window.addEventListener('scroll',position,{passive:true}); position();
  setupDialogs(); setupSearch();
}
function revealCategory(){
  const nav=$('#emby-categories'),active=nav.querySelector('.active');
  if(!active || nav.hidden || nav.classList.contains('expanded'))return;
  const r=active.getBoundingClientRect(),box=nav.getBoundingClientRect();
  if(r.left<box.left+10 || r.right>box.right-40)nav.scrollLeft+=r.left-box.left-15;
}
function setupDialogs(){
  for(const dialog of document.querySelectorAll('#emby-dialog,#rating-settings-dialog')){
    const input=dialog.querySelector('input[type=password]');
    const toggle=tool('eye','显示输入内容',()=>{
      const reveal=input.type==='password';
      input.type=reveal?'text':'password';
      toggle.replaceChildren(glyph(reveal?'hide':'eye'));
      toggle.title=reveal?'隐藏输入内容':'显示输入内容';
      toggle.setAttribute('aria-label',toggle.title);
    });
    input.parentElement.classList.add('secret-field');
    input.after(toggle);
    dialog.addEventListener('close',()=>{if(input.type==='text')toggle.click();input.value='';});
    const cancel=dialog.querySelector('#dav-cancel') || tool('close','关闭窗口',()=>dialog.close());
    cancel.className='icon-tool dismiss';cancel.replaceChildren(glyph('close'));
    dialog.prepend(cancel);
    const heading=dialog.querySelector('h2');
    heading.prepend(glyph(dialog.id==='dav-dialog'?'cloud':dialog.id==='emby-dialog'?'screen':'sliders',23));
  }
}
function setupSearch(){
  const box=$('#search'), tray=$('#instant-search');
  const hide=()=>{tray.hidden=true;box.setAttribute('aria-expanded','false');};
  function show(){
    if(box.value.trim() || window.webdavVisible)return hide();
    const seen=new Set(), items=[];
    for(const item of [...resumeItems,...recentItems,...(library.embyItems||[]),...library.items]){
      if(!item.title?.trim() || seen.has(item.id) || isContainer(item) && item.type!=='Series')continue;
      seen.add(item.id);items.push(item);if(items.length===5)break;
    }
    if(!items.length)return hide();
    tray.replaceChildren();
    const heading=document.createElement('strong'); heading.textContent='快速访问';tray.append(heading);
    for(const item of items){
      const b=document.createElement('button');b.type='button';
      const text=document.createElement('span');text.textContent=item.seriesName && item.type==='Episode' ? item.seriesName+(item.indexNumber!=null?' · 第 '+item.indexNumber+' 集':'') : item.title;
      const hint=document.createElement('small');hint.textContent=item.completed?'已看完':item.resumeSeconds>3?playbackTime(item.resumeSeconds):item.year || (item.type==='Series'?'剧集':item.type==='Episode'?'单集':'影片');
      const art=document.createElement('span');art.className='mini-art';
      if(davArtwork(item))art.style.backgroundImage='url("'+davArtwork(item)+'")';
      else if(item.poster || item.backdrop)art.style.backgroundImage='url("/art/'+encodeURIComponent(item.id)+(item.poster?'/poster':'/backdrop')+'")';
      else art.append(glyph('screen'));
      b.append(art,text,hint);b.onclick=e=>{hide();openDetail(item,e);};tray.append(b);
    }
    tray.hidden=false;box.setAttribute('aria-expanded','true');
  }
  box.addEventListener('focus',show);box.addEventListener('click',show);box.addEventListener('input',show);
  const wrap=$('.search-wrap');
  document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target))hide();});
  wrap.addEventListener('focusout',e=>{if(!wrap.contains(e.relatedTarget))hide();});
  wrap.addEventListener('keydown',e=>{
    if(tray.hidden)return;
    const nodes=[box,...tray.querySelectorAll('button')],i=nodes.indexOf(e.target);
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();box.focus();hide();}
    if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();nodes[(i+(e.key==='ArrowDown'?1:-1)+nodes.length)%nodes.length].focus();}
  });
}
function creditsPaging(row,heading,label){
  const pair=document.createElement('div');pair.className='cast-tools';
  const controls=[-1,1].map(d=>tool('back',label+(d<0?'上一页':'下一页'),()=>{
    row.scrollBy({left:d*Math.max(150,row.clientWidth-60),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }));
  pair.append(...controls);heading.append(pair);
  function update(){
    const max=row.scrollWidth-row.clientWidth;pair.hidden=max<2;
    controls[0].disabled=row.scrollLeft<2;controls[1].disabled=row.scrollLeft>=max-2;
  }
  row.addEventListener('scroll',update,{passive:true});
  if(!window.castResize)window.castResize=new ResizeObserver(entries=>entries.forEach(e=>e.target.updateCast?.()));
  row.updateCast=update;window.castResize.observe(row);
}


function initCinema() {
  setupControls();
  const personal = $('.personal');
  const pages=$('#more');
  const failure=document.createElement('p');failure.id='load-failure';failure.setAttribute('role','alert');pages.before(failure);
  document.addEventListener('click',e => {
    if (!personal.contains(e.target) || e.target.closest('button')) personal.open = false;
  });
  document.addEventListener('keydown',e => {
    if (e.key === 'Escape' && personal.open) {
      e.stopImmediatePropagation(); personal.open=false; personal.querySelector('summary').focus();
    }
  },true);
  personal.addEventListener('focusout', e=>{ if(e.relatedTarget && !personal.contains(e.relatedTarget)) personal.open=false; });
  const switchFilm = d => {
    const active = [...$('#feature-index').children].findIndex(x=>x.getAttribute('aria-pressed')==='true');
    const i = (active+d+featureItems.length)%featureItems.length;
    featureId = featureItems[i].id; showFeature(i);
  };
  $('#feature-prev').onclick = ()=>switchFilm(-1);
  $('#feature-next').onclick = ()=>switchFilm(1);
  for (const grid of document.querySelectorAll('.grid.compact')) {
    const head = grid.previousElementSibling;
    const tools = document.createElement('div'); tools.className = 'shelf-tools';
    tools.append(head.querySelector('button')); head.append(tools);
    const arrows = [-1,1].map(d=>{
      const b = document.createElement('button'); b.type='button'; b.className='shelf-arrow';
      b.setAttribute('aria-label', head.querySelector('h2').textContent + (d<0?'上一页':'下一页'));
      b.append($(d<0?'#feature-prev svg':'#feature-next svg').cloneNode(true));
      b.onclick=()=> {
        const step = grid.children[0].getBoundingClientRect().width + parseFloat(getComputedStyle(grid).columnGap);
        grid.scrollBy({left:d*step*Math.max(1,Math.floor((grid.clientWidth+20)/step)),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      };
      tools.append(b); return b;
    });
    const update = () => {
      const max = grid.scrollWidth-grid.clientWidth;
      arrows.forEach(b=>b.hidden=max<2);
      arrows[0].disabled=grid.scrollLeft<2; arrows[1].disabled=grid.scrollLeft>=max-2;
    };
    shelfUpdates.push(update);
    grid.addEventListener('scroll',update,{passive:true});
    new ResizeObserver(update).observe(grid);
  }
  const searchSize = matchMedia('(max-width: 540px)');
  const sizeSearch = () => { $('#search').placeholder = searchSize.matches ? '搜索影片' : '搜索电影、剧集'; };
  searchSize.addEventListener('change',sizeSearch); sizeSearch();
  const header = $('.rail');
  const scroll = ()=>header.classList.toggle('scrolled',window.scrollY>24);
  window.addEventListener('scroll',scroll,{passive:true}); scroll();
  $('#search').addEventListener('focus',()=>{
    if (window.webdavVisible) { ($('#dav-browser').hidden?$('#dav-add'):$('#dav-search')).focus(); }
  });
  $('#webdav-nav').addEventListener('click',()=>{
    clearSearchState();
    $('.personal').classList.remove('current');
    document.querySelectorAll('.rail-btn[aria-current]').forEach(x=>x.removeAttribute('aria-current'));
    $('#webdav-nav').setAttribute('aria-current','page');
  });
}

function card(item, wide = false) {
  const episodeInSeason = view === 'emby' && !query && ['Series', 'Season'].includes(categoryStack.at(-1)?.type) && item.type === 'Episode';
  const episodeNumber = item.type === 'Episode' && Number.isInteger(item.indexNumber) ? `${item.parentIndexNumber == null ? '' : `S${String(item.parentIndexNumber).padStart(2,'0')} · `}E${String(item.indexNumber).padStart(2,'0')}` : '';
  const mediaKind=({Series:'剧集',Season:'季',Episode:'单集',Movie:'电影',BoxSet:'合集',Folder:'目录',CollectionFolder:'分类'})[item.type] || (item.folder?'分类':'影片');
  const displayTitle = (item.type === 'Episode' && !episodeInSeason && item.seriesName ? item.seriesName : item.title)?.trim() || '未命名'+mediaKind;
  const el = document.createElement('article'); el.className = `card${episodeInSeason ? ' episode-card' : ''}`;
  const button = document.createElement('button'); button.className = 'poster';
  button.style.setProperty('--tone', String((displayTitle.codePointAt(0) || 0) % 360));
  button.type = 'button'; button.setAttribute('aria-label', `查看 ${displayTitle}${displayTitle !== item.title ? ` · ${item.title}` : ''} 详情`);
  const fallback = document.createElement('span'); fallback.className = 'fallback'; fallback.textContent = episodeInSeason ? episodeNumber || '单集' : displayTitle;
  button.append(fallback);
  const related = !item.poster && !item.backdrop && item.seriesId
    ? [...followedSeries,...favorites].find(x=>x.id === 'emby-' + item.seriesId && (x.backdrop || x.poster)) : null;
  const artItem = related || item;
  const davImage=davArtwork(item);
  if (davImage || artItem.poster || artItem.backdrop) {
    const image = document.createElement('img'); image.loading = 'lazy'; image.alt = '';
    const prefix = '/art/' + encodeURIComponent(artItem.id) + '/';
    image.decoding = 'async';
    image.addEventListener('load', () => { fallback.hidden = true; });
    image.addEventListener('error', () => {
      if (artItem.poster && image.src.endsWith('/backdrop')) image.src = prefix + 'poster';
      else { image.remove(); fallback.hidden = false; }
    });
    image.src = davImage || prefix + ((wide || !artItem.poster) && artItem.backdrop ? 'backdrop' : 'poster');
    button.prepend(image);
  }
  button.addEventListener('click', event => {
    if (item.source === 'emby' && (['Folder', 'CollectionFolder', 'Season'].includes(item.type) || (item.folder && !['Series', 'BoxSet'].includes(item.type)))) {
      if (view !== 'emby' || query) { categoryStack = []; clearSearchState(); }
      view = 'emby'; openFolder(item); window.scrollTo({ top: 0, behavior: 'instant' });
      animatePageIn($('#browse-page'), event);
    } else openDetail(item, event);
  });
  const title = document.createElement('div'); title.className = 'card-title'; title.title = displayTitle; title.textContent = displayTitle;
  const year = document.createElement('div'); year.className = 'card-year';
  year.textContent = [episodeNumber || item.year, item.type==='Episode' && displayTitle!==item.title ? item.title : item.seriesName || (item.source==='emby'?mediaKind:item.source==='webdav'?'WebDAV':'本地'), item.completed ? '已看完' : item.resumeSeconds>3 ? `已看至 ${playbackTime(item.resumeSeconds)}` : item.nextUp ? '接着看下一集' : ''].filter(Boolean).join(' · ') || '影片';
  if (episodeInSeason) {
    year.textContent = [episodeNumber, item.completed ? '已看完' : item.resumeSeconds>3 ? '已看至 '+playbackTime(item.resumeSeconds) : ''].filter(Boolean).join(' · ');
    const summary = document.createElement('p'); summary.className = 'episode-summary'; summary.textContent = item.overview || (item.durationSeconds ? Math.ceil(item.durationSeconds/60) + ' 分钟' : '');
    el.append(button, year, title, summary);
  } else el.append(button, title, year);
  el.dataset.watchId=item.id;
  const frame=document.createElement('div');frame.className='cover-frame';
  button.replaceWith(frame);frame.append(button);
  if(item.source==='webdav'){
    const badge=document.createElement('span');badge.className='watch-dav';badge.append(glyph('cloud',13),'WebDAV');button.append(badge);
  }
  if(item.completed){
    const done=document.createElement('span');done.className='complete-pin';done.title='已看完';
    done.append(glyph('check',15));button.append(done);
  }
  if(!wide && !episodeInSeason){
    const description=document.createElement('p');description.className='list-info';
    description.textContent=item.overview || [item.runtimeMinutes?item.runtimeMinutes+' 分钟':'',...(item.genres || []),item.officialRating].filter(Boolean).join(' · ');
    el.append(description);
    const details=document.createElement('button');details.className='row-open';details.type='button';
    details.textContent=['Folder','CollectionFolder','Season'].includes(item.type)?'浏览目录':'查看详情';
    details.setAttribute('aria-label',details.textContent+' '+displayTitle);
    details.append(glyph('down',15));details.onclick=()=>button.click();el.append(details);
  }
  if (wide) {
    if (!artItem.poster && !artItem.backdrop && !davImage && episodeNumber) {
      fallback.textContent = episodeNumber; fallback.classList.add('episode-code');
    }
    const when = item.durationSeconds > item.resumeSeconds && item.resumeSeconds > 3
      ? '剩余 ' + Math.ceil((item.durationSeconds - item.resumeSeconds) / 60) + ' 分钟'
      : item.nextUp ? '下一集' : item.resumeSeconds > 3 ? '已看至 ' + playbackTime(item.resumeSeconds) : '';
    year.textContent = [episodeNumber || item.year, item.type === 'Episode' ? item.title : (item.genres || []).slice(0,2).join(' / ')].filter(Boolean).join(' · ');
    const stamp = document.createElement('span'); stamp.className = 'watch-time'; stamp.textContent = when;
    if (when) button.append(stamp);
  }
  if (!isContainer(item)) {
    const start=tool('play',(item.resumeSeconds>3&&!item.completed?'继续播放 ':'播放 ')+displayTitle,event=>playFromShelf(item,start,event));
    playbackButton(start,item);
    start.className='quick-play'; frame.append(start);
  }
  el.addEventListener('click',e=>{
    if(!e.target.closest('button,a') && !window.getSelection()?.toString())button.click();
  });
  if (!item.completed && item.progress > 0 && item.progress < 100) {
    const progress = document.createElement('div'); progress.className = 'card-progress'; progress.setAttribute('aria-label', `已看 ${Math.round(item.progress)}%`);
    const fill = document.createElement('span'); fill.style.width = `${Math.min(100, Math.max(0, item.progress))}%`; progress.append(fill); button.append(progress);
  }
  if(!wide && !episodeInSeason && ratingCaption(item)){const score=document.createElement('small');score.className='card-rating';score.textContent=ratingCaption(item);el.append(score);}
  return el;
}
function fill(container, items, empty) {
  container.replaceChildren(...(items.length ? items.map(item => card(item, ['resume-grid','next-grid'].includes(container.id))) : []));
  if (!items.length) { const div = document.createElement('div'); div.className = 'empty'; div.append(glyph(query?'search':view==='favorites'?'heart':view==='recent'?'history':'screen',36),empty);
    if(container.id==='grid' && !(view==='person' && personLoading) && !(categoryError && view==='emby' && !query)){
      const reset=document.createElement('button');reset.type='button';reset.className='detail-secondary';
      const connect=!library.emby?.connected && ['emby','following'].includes(view);
      const filter=view==='emby' && !$('#emby-subfilters').hidden && Object.values(subfilters).some(Boolean);
      reset.textContent=query?'清空搜索':connect?'连接 Emby':filter?'重置筛选':view==='home'?'刷新影库':'浏览首页';
      reset.onclick=()=>{
        if(query){clearSearchState();render();$('#heading').focus({preventScroll:true});}
        else $(connect?'#emby-connect':filter?'#subfilter-reset':view==='home'?'#refresh':'.mark').click();
      };
      div.append(reset);
    }
    container.append(div); }
}
function render() {
  if(window.webdavVisible)return;
  $('#load-failure').textContent='';
  renderSubfilters();
  const recent = !recentLoaded ? [] : recentItems.length ? recentItems.map(item => {
    if (item.source === 'emby'||item.source==='webdav') return item;
    const local = itemById(item.id);
    return local ? { ...local, ...item } : null;
  }).filter(Boolean)
    : library.recent.map(itemById).filter(Boolean);
  const emby = library.emby || {};
  const currentSeries = view === 'emby' && !query && categoryStack.at(-1)?.type === 'Series' ? categoryStack.at(-1) : null;
  const all = [...(library.items || []), ...(library.embyItems || [])];
  const source = view === 'emby' && !query ? (categoryStack.length ? categoryItems : (library.embyItems || [])) : view === 'all' && !query ? library.items : view === 'favorites' ? favorites : view === 'following' ? followedSeries : view === 'resume' ? resumeItems : view === 'person' ? personItems : all;
  const filtered = query ? [
    ...library.items.filter(item => `${item.title} ${item.year}`.toLocaleLowerCase().includes(query)),
    ...searchItems
  ] : source;
  $('#browse-page').classList.remove('initial-load');
  const atHome = view === 'home' && !query;
  $('#hero').hidden = !atHome || !all.length && !recent.length && !resumeItems.length;
  if (!$('#hero').hidden) renderFeature([...resumeItems, ...recent, ...all]);
  $('.top').hidden = atHome && !$('#hero').hidden;
  $('#browse-page').classList.toggle('home-view', atHome);
  $('#recent-section').hidden = view !== 'home' || !!query || !recent.length;
  $('#resume-section').hidden = view !== 'home' || !!query || !resumeItems.length;
  $('#next-section').hidden = !['home','following'].includes(view) || !!query || !nextUp.length;
  if (!$('#resume-section').hidden) fill($('#resume-grid'), resumeItems.slice(0, 12), '暂无观看进度');
  if (!$('#next-section').hidden) fill($('#next-grid'), nextUp.slice(0, 12), '暂无下一集');
  $('#all-title').textContent = query ? '搜索结果' : currentSeries ? `${activeSeason ? seasonLabel(activeSeason) : '选择季'} · 单集` : view === 'recent' ? '最近观看' : view === 'emby' ? (categoryStack.at(-1)?.name || 'Emby 精选') : view === 'home' ? '为你精选' : view === 'favorites' ? '我的收藏' : view === 'following' ? '我追的剧集' : view === 'resume' ? '继续观看' : view === 'person' ? `${person?.name || '演职员'}的作品` : '本地影片';
  $('#heading').textContent = query ? '搜索影片' : view === 'recent' ? '最近观看' : currentSeries ? currentSeries.name : view === 'emby' ? 'Emby 片库' : view === 'all' ? '全部影片' : view === 'favorites' ? '我的收藏' : view === 'following' ? '接着追剧' : view === 'resume' ? '继续观看' : view === 'person' ? '演职员作品' : '我的影院';
  const sequential=view==='emby' && !query && ['Series','Season'].includes(categoryStack.at(-1)?.type);
  const personalView=!query && ['recent','resume','favorites','following'].includes(view);
  $('#collection-tabs').hidden=!personalView;
  if(personalView)$('#heading').textContent='我的影院';
  $('#layout-tools').hidden=sequential;
  for(const [key,items] of Object.entries({recent,resume:resumeItems,favorites,following:followedSeries})){
    const tab=$('#collection-tabs [data-section="'+key+'"]');
    tab.setAttribute('aria-pressed',String(view===key));
    tab.querySelector('small').textContent=recentLoaded?items.length:'';
    $('.personal-menu [data-view="'+key+'"] small').textContent=recentLoaded?items.length:'';
  }
  const chosen=view === 'recent' && !query ? recent : filtered;
  const shown = ratingSort && !sequential ? sortRatingItems(chosen, ratingSort)
    : atHome ? [...chosen.filter(x=>x.poster || x.backdrop), ...chosen.filter(x=>!x.poster && !x.backdrop)] : chosen;
  $('#rating-sort').value=ratingSort;$('#rating-sort').disabled=sequential;$('#rating-sort-scope').hidden=!ratingSort&&!sequential;
  $('#rating-sort-scope').textContent=sequential?'当前剧集按集数顺序展示。':view==='emby' && !query && categoryStack.length && ['community','critic'].includes(ratingSort)?'按 Emby 完整分类评分分页，高分优先。':'仅对当前已载入作品按所选来源排序；缺失评分排在最后。';
  $('#grid').classList.toggle('episodes-grid', view === 'emby' && !query && (currentSeries || categoryStack.at(-1)?.type === 'Season'));
  if ((query && searching && !shown.length) || (!query && view === 'emby' && categoryStack.length && categoryLoading && !categoryItems.length)) {
    $('#grid').replaceChildren(...Array.from({ length: 8 }, () => {
      const tile = document.createElement('div'); tile.className = 'poster-skeleton'; tile.setAttribute('aria-hidden', 'true'); return tile;
    }));
  } else fill($('#grid'), shown.slice(0, visibleCount), query ? '没有找到匹配的影片。' : view==='following' && !emby.connected ? '请先连接 Emby。' : view === 'favorites' ? '还没有收藏影片。' : view === 'following' ? '在剧集详情点击“追剧”，这里会显示你关注的剧。' : view === 'resume' ? '还没有未看完的影片。' : view === 'person' ? (personLoading ? '正在核验演职员作品…' : '没有找到相关影视作品。') : view === 'emby' && !emby.connected ? '连接 Emby 后即可浏览服务器上的影片。' : view === 'emby' && categoryError ? '暂时无法读取该分类，点击上方重试。' : view === 'emby' && emby.error ? `Emby 片库读取失败：${emby.error}` : library.error && !all.length ? '影库暂时无法读取，请检查本地影片目录设置。' : '这里还没有影片。');
  $('#grid').setAttribute('aria-busy', String(query ? searching : view === 'emby' && categoryLoading));
  $('#more').hidden = categoryLoading || shown.length <= visibleCount && !(query ? searchHasMore : view === 'emby' && categoryStack.length && categoryHasMore || view === 'person' && personHasMore);
  if (view === 'home' && !query) fill($('#recent-grid'), recent.slice(0, 10), '暂无观看记录');
  $('#count').textContent = `${query && library.emby?.connected ? searchTotal + library.items.filter(item => `${item.title} ${item.year}`.toLocaleLowerCase().includes(query)).length : view === 'emby' && categoryStack.length ? categoryTotal : view === 'person' ? personTotal : shown.length} ${currentSeries || view === 'emby' && categoryStack.at(-1)?.type === 'Season' ? '集' : '部'}`;
  document.querySelectorAll('[data-view]').forEach(el => {
    el.classList.toggle('active', el.dataset.view === view);
    if (el.classList.contains('rail-btn')) {
      if (el.dataset.view === view) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    }
  });
  const hub = $('#emby-hub'); hub.hidden = view !== 'emby' || !!query || !!currentSeries;
  if (!hub.hidden) {
    $('#hub-title').textContent = emby.connected ? `欢迎回来，${emby.user}` : '连接你的 Emby 片库';
    $('#hub-description').textContent = emby.connected ? '按分类浏览完整片库，继续上次的观看，或直接搜索影片。' : emby.error || '将你的 Emby 服务器接入这里，海报、分类与观看进度会按当前账号显示。';
    $('#hub-meta').textContent = emby.connected ? `${emby.url}　·　${(library.embyViews || []).length} 个分类　·　${emby.remembered ? '已记住连接' : '本次会话'}` : `服务器：${emby.url || '尚未设置'}`;
    $('#hub-action').textContent = emby.connected ? '管理连接' : '连接 Emby →';
  }
  const feedback = $('#category-feedback');
  feedback.hidden = view !== 'emby' || !categoryStack.length || !(categoryLoading || categoryError);
  $('#category-message').textContent = categoryLoading ? currentSeries ? activeSeason ? '正在读取本季单集…' : '正在读取分季…' : (Object.values(subfilters).some(Boolean)?'正在从完整分类中筛选，请稍候…':'正在读取分类…') : categoryError;
  $('#category-retry').hidden = !categoryError || categoryLoading;
  $('#season-browser').hidden = !currentSeries;
  if (currentSeries) {
    $('#season-series-title').textContent = '选择季';
    const numberedSeasons = seriesSeasons.filter(season => Number.isInteger(season.indexNumber) && season.indexNumber > 0).length;
    const hasSpecials = seriesSeasons.some(season => season.indexNumber === 0);
    const seasonCount = seriesSeasons[0]?.unclassified ? 'Emby 未提供分季目录' : numberedSeasons ? `共 ${numberedSeasons} 季${hasSpecials ? ' · 特别篇' : ''}` : hasSpecials ? '特别篇' : `共 ${seriesSeasons.length} 季`;
    $('#season-summary').textContent = !seriesSeasons.length ? categoryError ? '分季暂不可用，请重试' : '正在读取分季…' : `${seasonCount} · ${activeSeason ? seasonLabel(activeSeason) : '选择季'} · ${categoryError ? '单集读取失败，请重试' : categoryLoading ? '正在读取单集…' : `${categoryTotal} 集`}`;
    const tabs = $('#season-tabs');
    if (tabs.children.length !== seriesSeasons.length || seriesSeasons.some((season,index)=>tabs.children[index]?.dataset.seasonId !== season.id)) {
      tabs.replaceChildren(...seriesSeasons.map(season => {
        const button = document.createElement('button'); button.type = 'button'; button.dataset.seasonId = season.id;
        button.textContent = seasonLabel(season);
        button.addEventListener('click', () => selectSeason(season));
        return button;
      }));
    }
    [...tabs.children].forEach(button => {
      const selected = button.dataset.seasonId === activeSeason?.id;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    $('#season-detail').hidden = !currentSeries.item;
    $('#season-detail').onclick = event => { if (currentSeries.item) openDetail(currentSeries.item, event); };
  }
  const categories = $('#emby-categories');
  categories.hidden = view !== 'emby' || !emby.connected || sequential || !!query;
  $('#season-return').hidden = !sequential;
  $('#season-return').onclick = () => {
    if (categoryStack.length > 1) openStack(categoryStack.length-1);
    else selectCategory({id:'',name:'精选'});
    window.scrollTo({top:0,behavior:'instant'});
  };
  $('#season-browser').style.backgroundImage = currentSeries?.item?.backdrop
    ? 'linear-gradient(90deg,#18191dfc 0%,#18191deb 36%,#18191d55),url("/art/'+encodeURIComponent(currentSeries.item.id)+'/backdrop")' : '';

  if (!categories.hidden) {
    categories.replaceChildren();
    const choices = [{ id: '', name: '精选' }, ...(library.embyViews || [])];
    for (const choice of choices) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = choice.name;
      const selected = (categoryStack[0]?.id || '') === choice.id;
      button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected));
      button.addEventListener('click', () => selectCategory(choice)); categories.append(button);
    }
  }
  if(!categories.hidden)revealCategory();
  const crumbs = $('#emby-breadcrumb'); crumbs.hidden = !!query || view !== 'emby' || categoryStack.length < 2;
  $('#context-back').hidden = view !== 'person' || !personOrigin;
  crumbs.replaceChildren();
  categoryStack.forEach((part, index) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = part.name;
    button.addEventListener('click', () => openStack(index + 1)); crumbs.append(button);
    if (index < categoryStack.length - 1) crumbs.append(document.createTextNode('›'));
  });
  $('#webdav-nav').removeAttribute('aria-current');
  const account = $('#emby-connect');
  account.textContent = emby.connected ? Array.from(emby.user || 'E')[0].toUpperCase() : '连接 Emby';
  account.title = emby.connected ? emby.user + ' · 管理 Emby 连接' : '连接 Emby';
  account.setAttribute('aria-label', account.title);
  $('.personal').classList.toggle('current',personalView);
  updateShelfControls();
  $('#emby-connect').classList.toggle('connected', !!emby.connected);
}
function resetSubfilterContext(){subfilters={genre:'',year:'',status:'',watched:''};subgenres=[];subgenreExpanded=false;subfilterEpoch++;categoryRequest++;categoryStack=[];categoryItems=[];categoryTotal=0;categoryHasMore=false;categoryLoading=false;categoryError='';$('#subfilter-message').textContent='';if(detailItem)closeDetail(false);}
async function load() {
  const revision=++libraryRevision;
  watchRevision++;shelfTickets.clear();
  const priorSubfilterAccount=JSON.stringify([library.emby?.url,library.emby?.user,library.emby?.connected]);
  try {
    const response=await getJson('/api/library');
    if(revision!==libraryRevision)return;
    library=response;
    if(priorSubfilterAccount!==JSON.stringify([library.emby?.url,library.emby?.user,library.emby?.connected])){
      invalidateWatchLists();resetSubfilterContext();
    }
    $('#emby-url').value = library.emby?.url || '';
    $('#status').textContent = library.emby?.connected ? `本地 ${library.items.length} 部 · Emby 已连接${library.emby.error ? ' · ' + library.emby.error : ''}` : library.error ? `本地读取失败：${library.error}` : library.emby?.error || `本地 ${library.items.length} 部 · Emby 尚未连接`;
    $('#status').classList.toggle('error', !!(library.error || library.emby?.error));
  } catch (e) { if(revision!==libraryRevision)return; $('#status').textContent = `无法连接本机影库：${e.message}`; $('#status').classList.add('error'); }
  $('#status').classList.toggle('quiet', !$('#status').classList.contains('error') && !!(library.items.length || library.embyItems?.length));
  render();
  loadExtras();
}
async function getJson(url) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '读取失败');
  return data;
}
// The recent list, resume row and next-up row come from separate endpoints.
// Complete them independently so an unavailable provider cannot stall the others.
let libraryRevision=0, watchRevision=0, refreshTimer, paintWatchFrame;
const shelfTickets=new Map();
function scheduleWatchRefresh(delay=120) {
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>refreshPlaybackProgress(true),delay);
}
function invalidateWatchLists() {
  watchRevision++;
  detailProgressRequest++;
  shelfTickets.clear();
  selectedSources.clear();
  recentLoaded=false;
  favorites=[];followedSeries=[];nextUp=[];resumeItems=[];recentItems=[];
  clearSearchState();
}
function watchListItem(item) {
  return item.source==='webdav'?window.davFilm?.fromHistory(item):item;
}
function paintWatchLists() {
  if(window.webdavVisible||detailItem||query||paintWatchFrame)return;
  paintWatchFrame=requestAnimationFrame(()=>{
    paintWatchFrame=0;
    if(window.webdavVisible||detailItem||query)return;
    const current=document.activeElement,grid=current?.closest?.('.grid');
    const card=current?.closest?.('[data-watch-id]');
    const left=grid?.scrollLeft;
    render();
    if(grid && card && !current.isConnected){
      const target=[...grid.children].find(row=>row.dataset.watchId===card.dataset.watchId);
      target?.querySelector(current.classList.contains('quick-play')?'.quick-play':'.poster')?.focus({preventScroll:true});
      grid.scrollLeft=left;
    }
  });
}
const sameShelf=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function updateWatchList(name,force=false) {
  const wantsAccount=name==='following';
  if(wantsAccount&&!library.emby?.connected)return;
  if(!force&&shelfTickets.has(name))return;
  const ticket=Symbol(name), revision=watchRevision;
  shelfTickets.set(name,ticket);
  try{
    const reply=await getJson('/api/'+name);
    if(revision!==watchRevision||shelfTickets.get(name)!==ticket)return;
    let changed=false;
    if(name==='following'){
      const series=reply.series||[],upcoming=reply.error?nextUp:(reply.nextUp||[]);
      changed=!sameShelf(series,followedSeries)||!sameShelf(upcoming,nextUp);
      followedSeries=series;nextUp=upcoming;
    }else{
      const data=(reply.items||[]).map(watchListItem).filter(Boolean);
      if(name==='recent'){
        changed=!recentLoaded||!sameShelf(data,recentItems);
        recentItems=data;recentLoaded=true;
      }else if(name==='resume'){
        changed=!sameShelf(data,resumeItems);
        if(!force && changed && followedSeries.length){
          const episodes=rows=>rows.filter(row=>row.source==='emby'&&row.type==='Episode').map(row=>row.id).sort();
          if(!sameShelf(episodes(data),episodes(resumeItems)))updateWatchList('following');
        }
        resumeItems=data;
      }else{
        changed=!sameShelf(data,favorites);favorites=data;
      }
    }
    if(changed)paintWatchLists();
  }catch{ /* Keep last good data for this account during a transient outage. */ }
  finally{if(shelfTickets.get(name)===ticket)shelfTickets.delete(name);}
}
function loadExtras() {
  return Promise.all(['favorites','following','resume','recent'].map(name=>updateWatchList(name,true)));
}
async function refreshPlaybackProgress(force=false) {
  if(document.hidden)return;
  const jobs=[];
  if(detailItem)jobs.push(loadDetailProgress(detailItem));
  jobs.push(updateWatchList('resume',force),updateWatchList('recent',force));
  if(force)jobs.push(updateWatchList('following',true));
  await Promise.all(jobs);
}

async function play(item, fromBeginning = false, newWindow = false) {
  const source=selectedSources.get(item.id)||item.recommendedSourceId;
  const key=launchKey(item);
  const mode=JSON.stringify([source,fromBeginning,newWindow]);
  const origin=detailItem?.id;
  let ticket;
  const valid=()=>ticket===playbackMessage && detailItem?.id===origin && launchKey(item)===key;
  try {
    const result=await runPlayback(key,mode,async()=>{
      ticket=++playbackMessage;
      reportLaunch(item,'正在打开《'+item.title+'》…');
      if(item.source==='webdav')return window.davFilm.play(item,source,fromBeginning,newWindow);
      const sourceId=item.source==='emby'?source:null;
      return postJson('/api/play/'+encodeURIComponent(item.id),{
        ...(sourceId?{sourceId}:{}),fromBeginning,...(newWindow?{newWindow:true}:{})
      });
    });
    if(result&&valid())reportLaunch(item,playbackText(item,result,fromBeginning,newWindow));
  }catch(e){
    if(valid())reportLaunch(item,e.message,true);
  }
}
function setProgress(item,saved) {
  const resumable=saved.resumeSeconds>3 && !saved.completed;
  action($('#detail-play'),'play',resumable?'继续播放 '+playbackTime(saved.resumeSeconds):detailPresentation(item).playLabel);
  $('#detail-restart').hidden=!resumable;
  $('#detail-restart').onclick=()=>play(item,true);
  const progress=$('#detail-progress');
  progress.hidden=!resumable && !saved.completed;
  progress.textContent=saved.completed?'✓ 已看完 · 再次播放将从头开始':resumable?'已保存至 '+playbackTime(saved.resumeSeconds)+(saved.durationSeconds?' / '+playbackTime(saved.durationSeconds):''):'';
  if(resumable && saved.durationSeconds>0){
    const meter=document.createElement('progress');
    meter.max=saved.durationSeconds;meter.value=saved.resumeSeconds;
    meter.setAttribute('aria-label','观看进度');progress.prepend(meter);
    const minutes=Math.ceil((saved.durationSeconds-saved.resumeSeconds)/60);
    if(minutes>0)progress.append(' · 剩余 '+minutes+' 分钟');
  }
}
async function loadDetailProgress(item) {
  const ticket=++detailProgressRequest;
  if(isContainer(item)) {$('#detail-progress').hidden=true;$('#detail-restart').hidden=true;return;}
  const source=selectedSources.get(item.id),file=activeFile(item,source);
  const dav=item.source==='webdav';
  if(dav&&!file)return;
  const url=dav?'/api/webdav/progress?'+new URLSearchParams({id:item.dav.id,path:file.path})
    :'/api/progress/'+encodeURIComponent(item.id)+'?'+new URLSearchParams(source ? {source} : {});
  try {
    const saved=await getJson(url);
    if(ticket!==detailProgressRequest||detailItem!==item||selectedSources.get(item.id)!==source)return;
    setProgress(item,saved);
  } catch { /* A missing progress response must not block opening the original file. */ }
}

function showDetail(item, hydrate = true) {
  const dav=item.source==='webdav';
  if(hydrate){window.davFilm?.cancel();playbackMessage++;}
  $('#detail-page').classList.toggle('dav-movie-detail',dav);
  if(hydrate)$('#detail-restart').disabled=false;
  window.webdavVisible=false;$('#webdav-page').hidden=true;$('#webdav-nav').classList.remove('active');
  detailItem = item;
  showDetailRatings(item,data=>{if(detailItem?.id===item.id){detailItem.ratings=data.ratings;rememberRatings(item.id,data.ratings);}});
  $('#detail-back').textContent = dav && !item.fromDavShelf ? '← 返回 WebDAV' : view === 'person' ? '← 返回演职员作品' : '← 返回片库';
    action($('#detail-back'),'back');
  if(hydrate) {detailProgressRequest++;$('#detail-progress').hidden=true;$('#detail-restart').hidden=true;}
  if(dav)$('#detail-subtitles').hidden=true;
  else showSubtitlePanel(item, hydrate);
  $('#browse-page').hidden = true; $('#detail-page').hidden = false;
  const story = detailPresentation(item);
  const safeTitle=story.title?.trim() || '未命名作品';
  const artwork = story.browseTarget || item;
  const poster = $('#detail-poster');
  const posterItem = artwork.poster ? artwork : item;
  const backdropItem = artwork.backdrop || artwork.poster ? artwork : item;
  $('#detail-page').classList.toggle('no-backdrop', !(backdropItem.backdrop || backdropItem.poster));
  poster.style.backgroundImage = posterItem.poster ? `url('/art/${encodeURIComponent(posterItem.id)}/poster')` : '';
  poster.textContent = posterItem.poster ? '' : safeTitle;
  $('#detail-hero').style.backgroundImage = backdropItem.backdrop ? `url('/art/${encodeURIComponent(backdropItem.id)}/backdrop')` : backdropItem.poster ? `url('/art/${encodeURIComponent(backdropItem.id)}/poster')` : '';
  if(dav){
    const path='/api/webdav/poster?'+new URLSearchParams({id:item.dav.id,path:item.dav.posterPath});
    const cover=item.poster?'/art/'+encodeURIComponent(item.artId)+'/poster':path;
    const hero=item.backdrop?'/art/'+encodeURIComponent(item.artId)+'/backdrop':cover;
    poster.style.backgroundImage='url("'+cover+'")';
    $('#detail-hero').style.backgroundImage='url("'+hero+'")';
    $('#detail-page').classList.remove('no-backdrop');
    poster.textContent='';
    {
      const probe=new Image();
      probe.onerror=()=>{if(detailItem===item){poster.textContent=safeTitle;if(!item.backdrop)$('#detail-page').classList.add('no-backdrop');}};
      probe.src=cover;
    }
  }
  $('#detail-source').textContent = dav?(item.type==='Episode'?'WEBDAV · 剧集单集':'WEBDAV · 电影'):story.source;
  $('#detail-title').textContent = safeTitle;
  $('#detail-context').textContent = story.context;
  $('#detail-context').hidden = !story.context;
  const meta = [item.year, item.runtimeMinutes ? `${item.runtimeMinutes} 分钟` : '', item.officialRating, item.seriesName === story.title ? '' : item.seriesName].filter(Boolean);
  if(dav && item.type==='Episode' && item.indexNumber!=null)meta.unshift([item.parentIndexNumber!=null?'第 '+item.parentIndexNumber+' 季':'','第 '+item.indexNumber+' 集'].filter(Boolean).join(' · '));
  $('#detail-meta').textContent = meta.join('　·　') || '影片';
  const broadcast=$('#detail-broadcast');broadcast.replaceChildren();broadcast.hidden=!item.seriesStatus;
  if(item.seriesStatus){const info=item.seriesStatus,badge=document.createElement('span');badge.className='broadcast-badge '+info.kind;badge.textContent=info.label;broadcast.append(badge);const schedule=document.createElement('span');const nextDate=info.nextAirDate?(info.nextAirDatePrecision==='date'?info.nextAirDate+'（仅公布日期）':new Date(info.nextAirDate).toLocaleString('zh-CN')+'（本机时区）'):'';schedule.textContent=[info.schedule,nextDate?'下集 '+(info.nextEpisodeLabel || '')+' 预计 '+nextDate:'',info.statusConflict].filter(Boolean).join(' · ');broadcast.append(schedule);if(info.sourceUrl){const link=document.createElement('a');link.textContent=info.source;link.href=info.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';link.className='broadcast-source';broadcast.append(link);}broadcast.title=info.source+'；原始播出排期不代表字幕组更新或片库上架时间';}
  $('#detail-tagline').textContent = item.tagline || '';
  $('#detail-tagline').hidden = !item.tagline;
  $('#detail-genres').replaceChildren(...(item.genres || []).map(genre => {
    const chip = document.createElement('span'); chip.textContent = genre; return chip;
  }));
  const showSources = dav || item.source === 'emby' && !isContainer(item);
  $('#detail-sources').hidden = !showSources;
  if (showSources) {
    const sources = item.sources || [];
    const selected = selectedSources.get(item.id);
    if (!(hydrate&&!sources.length) && !sources.some(source => source.id === selected && source.direct)) {
      if (sources.some(source=>source.id === item.resumeSourceId && source.direct)) selectedSources.set(item.id,item.resumeSourceId);
      else if (item.recommendedSourceId) selectedSources.set(item.id, item.recommendedSourceId);
      else selectedSources.delete(item.id);
    }
    $('#detail-source-count').textContent = sources.length ? `${sources.length} 个版本` : '';
    $('#detail-source-options').replaceChildren(...sources.map((source, index) => {
      const label = document.createElement('label'); label.className = 'source-option';
      const input = document.createElement('input'); input.type = 'radio'; input.name = 'media-source'; input.value = source.id;
      input.checked = selectedSources.get(item.id) === source.id; input.disabled = !source.direct;
      input.addEventListener('change', () => {
        selectedSources.set(item.id, source.id);
        playbackMessage++;$('#detail-status').textContent='';
        if(!dav)resetSubtitleSource(item.id);
        $('#detail-progress').hidden=true;$('#detail-restart').hidden=true;
        action($('#detail-play'),'play',detailPresentation(item).playLabel);
        syncLaunchControls();loadDetailProgress(item)});
      const top = document.createElement('span'); top.className = 'source-option-top';
      const name = document.createElement('span'); name.className = 'source-option-name';
      name.textContent = source.name + (sources.filter(other => other.name === source.name).length > 1 ? ` · 版本 ${index + 1}` : '');
      top.append(name);
      if (source.id === item.recommendedSourceId) {
        const badge = document.createElement('span'); badge.className = 'source-option-badge'; badge.textContent = '推荐'; top.append(badge);
      }
      const meta = document.createElement('span'); meta.className = 'source-option-meta';
      const quality = source.width && source.height ? source.width+' × '+source.height : source.height?source.height+'p':'';
      const formats=document.createElement('span');formats.className='formats';
      for(const value of [quality,source.range,source.videoCodec].filter(Boolean)){
        const chip=document.createElement('span');chip.textContent=value;formats.append(chip);
      }
      meta.textContent = [ source.bitrate ? `${(source.bitrate / 1e6).toFixed(1)} Mb/s` : '', source.size ? `${(source.size / 1e9).toFixed(1)} GB` : '', source.audioCodec, source.audioChannels ? `${source.audioChannels} 声道` : '', source.direct ? '' : '无法原画直传'].filter(Boolean).join(' · ');
      label.append(input, top, formats, meta);
      if(dav){
        label.title=source.filename;
        const file=document.createElement('span');file.className='dav-source-file';file.textContent=source.filename;label.append(file);
      }
      return label;
    }));
    $('#detail-source-note').textContent = dav ?
      (item.dav.disc?'蓝光原盘将播放最大的视频流，其他片段可在原目录查看。':'直接播放 WebDAV 原文件，自动接续该文件的观看进度。')
      : item.sourcesError ? `片源读取失败：${item.sourcesError}`
      : !sources.length ? '正在读取 Emby 播放版本…'
      : sources.some(source => source.range === 'Dolby Vision') && sources.some(source => source.range.startsWith('HDR10'))
        ? '默认推荐兼顾画质和兼容性。若杜比视界画面发绿，可手动选 HDR10 版本。'
        : '默认推荐画质较高且可原画播放的版本；也可手动切换。';
  }
  $('#detail-primary-heading').textContent = story.primaryHeading;
  $('#detail-overview').textContent = hydrate && (item.source === 'emby' || item.embyId) && ['Episode', 'Movie'].includes(item.type) ? '正在读取作品与系列资料…' : story.primaryOverview;
  if(dav&&hydrate&&item.type!=='Episode')$('#detail-overview').textContent='正在匹配影片资料…';
  $('#detail-secondary').hidden = !story.secondaryHeading;
  $('#detail-secondary-heading').textContent = story.secondaryHeading;
  $('#detail-secondary-overview').textContent = story.secondaryOverview;
  const people = item.people || [];
  $('#detail-people').hidden = !people.length;
  $('#detail-people h2').textContent=item.peopleFromSeries ? '演职员 · 全剧阵容' : '演职员';
  const jobNames={Actor:'演员',Director:'导演',Writer:'编剧',Screenplay:'编剧',Producer:'制片人',ExecutiveProducer:'执行制片人',Editor:'剪辑',Composer:'配乐',Music:'音乐',Cinematographer:'摄影'};
  const makeCredit=credit=>{
    const button = document.createElement('button'); button.type = 'button'; button.className = 'detail-person';
    const portrait=document.createElement('div');portrait.className='person-portrait';portrait.setAttribute('aria-hidden','true');
    const fallback=document.createElement('div');fallback.className='person-placeholder';fallback.textContent=Array.from(credit.name.trim())[0] || '人';portrait.append(fallback);
    if(credit.id && credit.imageTag){const image=document.createElement('img');image.src=`/art/person/${encodeURIComponent(credit.id)}?v=${encodeURIComponent(credit.imageTag)}`;image.alt='';image.loading='lazy';image.decoding='async';image.addEventListener('error',()=>image.remove());portrait.append(image);}
    const name=document.createElement('div');name.className='person-name';name.textContent=credit.nameZh || credit.name;
    const role=document.createElement('div');role.className='person-role';role.textContent=credit.type==='Actor' ? (credit.roleZh || credit.role ? `饰 ${credit.roleZh || credit.role}` : '演员') : jobNames[credit.role] || (credit.role && credit.role!==credit.type ? credit.role : jobNames[credit.type] || '工作人员');
    if(credit.isLead){const badge=document.createElement('span');badge.className='person-lead';badge.textContent='主演';portrait.append(badge);}
    if(credit.roleZh && credit.role && credit.roleZh!==credit.role){const original=document.createElement('small');original.className='person-role-original';original.textContent=credit.role;role.append(original);}
    button.title=[credit.name,credit.roleZh,credit.role].filter(Boolean).join(' · ');
    button.append(portrait,name,role);button.disabled=!credit.id;
    if(credit.id)button.addEventListener('click', event => openPerson(credit, item, true, event)); return button;
  };
  const groups=[['演员',people.filter(p=>p.type==='Actor').sort((a,b)=>Number(!!b.isLead)-Number(!!a.isLead) || Number(!!b.orderSource)-Number(!!a.orderSource) || (a.billingOrder ?? Infinity)-(b.billingOrder ?? Infinity))],['导演',people.filter(p=>p.type==='Director')],['其他工作人员',people.filter(p=>!['Actor','Director'].includes(p.type))]];
  window.castResize?.disconnect();
  $('#detail-people-list').replaceChildren(...groups.filter(([,members])=>members.length).map(([label,members])=>{
    const section=document.createElement('section');section.className='credit-group';
    const heading=document.createElement('h3');heading.className='credit-group-title';heading.textContent=label;
    const count=document.createElement('span');count.textContent=String(members.length);heading.append(count);
    const row=document.createElement('div');row.className='detail-people-list credit-row';row.setAttribute('aria-label',label);row.append(...members.map(makeCredit));section.append(heading,row);creditsPaging(row,heading,label);
    const links=new Map();for(const member of members){if(member.orderSource)links.set(member.orderSource,'演职员资料：TMDB');if(member.roleSource)links.set(member.roleSource,`中文角色名：${member.roleSourceLabel || '资料来源'}`);}
    if(links.size){const note=document.createElement('div');note.className='credit-sources';for(const [url,label] of links){if(!/^https:\/\/(www\.themoviedb\.org|www\.disneyplus\.com|www\.gtv\.com\.tw)\//.test(url))continue;const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=label;note.append(link);}section.append(note);}
    return section;
  }));
  $('#detail-play').hidden = isContainer(item);
  const another=$('#detail-new-window');
  another.hidden=isContainer(item);
  another.onclick=()=>play(item,false,true);
  syncLaunchControls();
  $('#detail-play').textContent = story.playLabel;
    action($('#detail-play'),'play');
  $('#detail-browse').hidden = !isContainer(item);
  action($('#detail-browse'),'layers',item.type==='Series'?'选择剧集':'浏览内容');
  $('#detail-related').hidden = !story.browseTarget;
  $('#detail-related').textContent = story.browseLabel;
    action($('#detail-related'),'layers');
  $('#detail-related').onclick = event => browseFromDetail(story.browseTarget, event);
  $('#detail-favorite').textContent = item.favorite ? '♥ 已收藏' : '♡ 收藏';
    action($('#detail-favorite'),'heart');
  $('#detail-favorite').setAttribute('aria-pressed', String(!!item.favorite));
  $('#detail-favorite').hidden=dav;
  $('#detail-favorite').onclick = dav?null:()=>toggleFavorite(item);
  let match=$('#dav-movie-match');
  if(dav&&!match){
    match=document.createElement('button');match.id='dav-movie-match';match.type='button';match.className='detail-secondary';
    $('.detail-actions').append(match);
  }
  if(match){
    match.hidden=!dav||item.type==='Episode'||!window.davFilm.connected();
    action(match,'search',item.embyId?'重新匹配':'匹配影片');
    match.onclick=dav?()=>window.davFilm.match(item):null;
  }
  $('#detail-follow').hidden = item.source !== 'emby' || item.type !== 'Series';
  $('#detail-follow').textContent = item.following ? '✓ 正在追剧' : '＋ 追剧';
    action($('#detail-follow'),item.following?'check':'plus');
  $('#detail-follow').setAttribute('aria-pressed', String(!!item.following));
  $('#detail-follow').onclick = () => toggleFollow(item);
  $('#detail-play').onclick = event => play(item,false,!!event?.shiftKey);
  if(dav && item.fromDavShelf && hydrate)setProgress(item,item);
  if(dav || !hydrate || (item.source !== 'emby' && !item.embyId))loadDetailProgress(item);
  $('#detail-browse').onclick = event => browseFromDetail(item, event);
  if(hydrate){$('#detail-status').textContent='';$('#detail-status').classList.remove('error');}
  document.title = `${safeTitle} · 影院`;
  if (hydrate) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    $('#detail-back').focus();
  }
  if(dav){
    if(item.davNote && !$('#detail-status').textContent && !pendingLaunches.has(launchKey(item)))$('#detail-status').textContent=item.davNote;
    if(hydrate&&item.type!=='Episode')window.davFilm.hydrate(item).then(full=>{
      if(full&&detailItem===item)showDetail(full,false);
    });
    return;
  }
  if (hydrate && (item.source === 'emby' || item.embyId)) {
    fetch(`/api/emby/item/${encodeURIComponent(item.embyId || item.id.slice(5))}`).then(async response => {
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '资料读取失败');
      if (detailItem?.id === item.id) showDetail(enrichDetailItem(item, data), false);
    }).catch(error => {
      if (detailItem?.id === item.id) {
        showSubtitlePanel(item, false);
        loadDetailProgress(item);
        $('#detail-overview').textContent = item.overview || '暂无剧情简介。';
        $('#detail-status').textContent = `详细资料暂不可用：${error.message}`;
        $('#detail-status').classList.add('error');
      }
    });
  }
}
function captureBrowseState() {
  return {view,query,ratingSort,categoryStack,categoryItems,categoryTotal,categoryHasMore,categoryError,seriesSeasons,activeSeason,
    subfilters:{...subfilters},subgenres,subgenreExpanded,visibleCount,searchItems,searchTotal,searchHasMore,
    person,personOrigin,personItems,personTotal,personHasMore,personNextStart,personLoading,
    scroll:detailItem ? browseScroll : window.scrollY};
}
function saveNavigation() {
  const cinemaBrowse=captureBrowseState();
  history.replaceState({...history.state,cinemaBrowse},'',window.location.href);
  return cinemaBrowse;
}
function restoreBrowseState(state={}) {
  // Invalidate work started by a page that the user has already left.
  personLoader.cancel();categoryRequest++;searchRequest++;subfilterEpoch++;detailProgressRequest++;clearTimeout(searchTimer);
  view=state.view || 'home';query=state.query || '';ratingSort=state.ratingSort || '';categoryStack=state.categoryStack || [];categoryItems=state.categoryItems || [];
  categoryTotal=state.categoryTotal || 0;categoryHasMore=!!state.categoryHasMore;categoryError=state.categoryError || '';categoryLoading=false;
  seriesSeasons=state.seriesSeasons || [];activeSeason=state.activeSeason || null;
  subfilters=state.subfilters || {genre:'',year:'',status:'',watched:''};subgenres=state.subgenres || [];subgenreExpanded=!!state.subgenreExpanded;
  visibleCount=state.visibleCount || 80;searchItems=state.searchItems || [];searchTotal=state.searchTotal || 0;searchHasMore=!!state.searchHasMore;
  person=state.person || null;personOrigin=state.personOrigin || null;personItems=state.personItems || [];personTotal=state.personTotal || 0;
  personHasMore=!!state.personHasMore;personNextStart=state.personNextStart || 0;personLoading=!!state.personLoading;
  $('#search').value=query;browseScroll=state.scroll || 0;
}
function openDetail(item, event) {
  if (!detailItem) browseScroll = window.scrollY;
  const cinemaBrowse=saveNavigation();
  history.pushState({ cinemaDetail: item,cinemaBrowse }, '', window.location.href);
  showDetail(item);
  animatePageIn($('#detail-page'), event);
}
function closeDetail(restoreScroll = true) {
  if (!detailItem) return;
  if(detailItem.source==='webdav')window.davFilm.cancel();
  detailItem = null;detailProgressRequest++;playbackMessage++;
  $('#detail-page').hidden = true; $('#browse-page').hidden = false;
  document.title = 'Cinema · 影院';
  if (restoreScroll) requestAnimationFrame(() => window.scrollTo({ top: browseScroll, behavior: 'instant' }));
}
function browseFromDetail(item, event) {
  closeDetail(false);
  history.replaceState(null, '', window.location.href);
  clearSearchState();
  view = 'emby'; categoryStack = [];
  openFolder(item); render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  $('#heading').focus({ preventScroll: true });
  animatePageIn($('#browse-page'), event);
}
async function postJson(url, value) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '保存失败');
  return data;
}
async function toggleFavorite(item) {
  const button = $('#detail-favorite'); button.disabled = true;
  try {
    const data = await postJson(`/api/favorite/${encodeURIComponent(item.id)}`, { favorite: !item.favorite });
    item.favorite = data.favorite;
    const local = library.items.find(entry => entry.id === item.id);
    if (local) local.favorite = data.favorite;
    const remote = library.embyItems?.find(entry => entry.id === item.id);
    if (remote) remote.favorite = data.favorite;
    if (detailItem?.id === item.id) showDetail(item, false);
    await loadExtras();
  } catch (error) { $('#detail-status').textContent = `收藏失败：${error.message}`; $('#detail-status').classList.add('error'); }
  finally { button.disabled = false; }
}
async function toggleFollow(item) {
  const button = $('#detail-follow'); button.disabled = true;
  try {
    const data = await postJson(`/api/follow/${encodeURIComponent(item.id)}`, { following: !item.following });
    item.following = data.following;
    if (detailItem?.id === item.id) showDetail(item, false);
    await loadExtras();
  } catch (error) { $('#detail-status').textContent = `追剧保存失败：${error.message}`; $('#detail-status').classList.add('error'); }
  finally { button.disabled = false; }
}
async function fetchPerson(start = 0) {
  if (!person) return;
  const target=person;
  const q = new URLSearchParams({ start: String(start) });
  q.set('id',target.id);
  await personLoader.load(q,data=>{
    if(person!==target || view!=='person')return;
    personItems=[...new Map((start ? personItems.concat(data.items) : data.items).map(item=>[item.id,item])).values()];
    personLoading=false;personTotal=personItems.length;personHasMore=data.hasMore;personNextStart=data.nextStart;render();
    if(data.incomplete){$('#status').textContent='部分作品暂时无法核验，已展示确认关联的作品';}
  });
}
async function openPerson(credit, origin, push = true, event) {
  if(push)saveNavigation();
  personLoader.cancel();clearSearchState();categoryStack=[];personNextStart=0;
  closeDetail(false); person = credit; personOrigin = origin; personItems = []; personTotal = 0; personHasMore = false; visibleCount = 80;
  view = 'person';personLoading=true; render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if(push)history.pushState({cinemaPerson:credit,cinemaOrigin:origin,cinemaBrowse:captureBrowseState()},'',window.location.href);
  animatePageIn($('#browse-page'), event);
  try { await fetchPerson(); } catch (error) { if(view==='person' && person===credit){$('#status').textContent = `演职员作品读取失败：${error.message}`; $('#status').classList.add('error');} }
}
let pointerBackPending = false;
$('#context-back').addEventListener('click', event => {
  if (history.state?.cinemaPerson) { pointerBackPending = !!event.detail; history.back(); }
  else if (personOrigin) openDetail(personOrigin, event);
});
$('#detail-back').addEventListener('click', event => {
  if (history.state?.cinemaDetail) { pointerBackPending = !!event.detail; history.back(); }
  else { closeDetail(); animatePageIn($('#browse-page'), event); }
});
window.addEventListener('popstate', event => {
  if(window.handleDavHistory?.(event.state))return;
  if(window.webdavVisible){window.webdavVisible=false;$('#webdav-page').hidden=true;$('#browse-page').hidden=false;$('#webdav-nav').classList.remove('active');}
  closeDetail(false);
  restoreBrowseState(event.state?.cinemaBrowse);
  render();
  if (event.state?.cinemaDetail) showDetail(event.state.cinemaDetail);
  else if (event.state?.cinemaPerson && !event.state.cinemaBrowse) openPerson(event.state.cinemaPerson, event.state.cinemaOrigin, false);
  else {
    requestAnimationFrame(()=>window.scrollTo({top:browseScroll,behavior:'instant'}));
    if(view==='person' && person && personLoading)fetchPerson().catch(error=>{if(view==='person')$('#status').textContent=error.message;});
    if(view==='emby' && categoryStack.length && !categoryItems.length)fetchCategory();
    if(query && !searchItems.length)fetchSearch().catch(()=>{});
  }
  if (pointerBackPending) animatePageIn(detailItem ? $('#detail-page') : $('#browse-page'), { detail: 1 });
  pointerBackPending = false;
});
function renderSubfilters(){
 const section=categoryStack[0],show=view==='emby' && !query && categoryStack.length===1 && ['movies','tvshows'].includes(section?.type);$('#emby-subfilters').hidden=!show;if(!show)return;
 $('#subfilter-title').textContent='筛选';$('#subfilter-status-label').hidden=section.type!=='tvshows';for(const key of ['year','status','watched'])$('#subfilter-'+key).value=subfilters[key];
 document.querySelectorAll('[data-subgenre]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.subgenre===subfilters.genre)));
 const labels=[subgenres.find(x=>x.id===subfilters.genre)?.name,subfilters.year,subfilters.status==='Ended'?'已完结':subfilters.status?'连载中':'',subfilters.watched==='played'?'已看过':subfilters.watched?'未看过':''].filter(Boolean);$('#subfilter-summary').textContent=labels.length?labels.join(' · '):'在当前 Emby 分类内组合筛选';$('#subfilter-reset').disabled=!labels.length;
 $('#subfilter-title').textContent=labels.length?'筛选 · '+labels.join(' / '):'筛选';
}
function drawSubgenres(){const popular=['科幻','悬疑','犯罪','剧情','喜剧','爱情','动作','动画'];let genres=subgenreExpanded?subgenres:subgenres.filter(x=>popular.includes(x.name)||x.id===subfilters.genre);const holder=$('#subfilter-genres');holder.replaceChildren(...[{id:'',name:'全部类型'},...genres].map(genre=>{const button=document.createElement('button');button.type='button';button.dataset.subgenre=genre.id;button.textContent=genre.name;button.setAttribute('aria-pressed',String(subfilters.genre===genre.id));button.addEventListener('click',()=>{subfilters.genre=genre.id;applySubfilters();});return button;}));if(subgenreExpanded||subgenres.length>genres.length){const more=document.createElement('button');more.type='button';more.className='subgenre-more';more.textContent=subgenreExpanded?'收起类型':'更多类型';more.setAttribute('aria-expanded',String(subgenreExpanded));more.addEventListener('click',()=>{subgenreExpanded=!subgenreExpanded;drawSubgenres();});holder.append(more);}}
async function loadSubgenres(choice){const epoch=++subfilterEpoch;drawSubgenres();if(!choice.id)return;$('#subfilter-message').textContent='正在读取可用类型…';try{const data=await getJson('/api/emby/subcategories?'+new URLSearchParams({parent:choice.id}));if(epoch!==subfilterEpoch)return;subgenres=data.genres;drawSubgenres();$('#subfilter-message').textContent='';renderSubfilters();}catch(error){if(epoch===subfilterEpoch)$('#subfilter-message').textContent='类型暂不可用：'+error.message;}}
function applySubfilters(){categoryItems=[];categoryTotal=0;categoryHasMore=false;visibleCount=80;fetchCategory();}
const yearSelect=$('#subfilter-year'),latestYear=new Date().getFullYear()+1;
for(let year=latestYear;year>=latestYear-10;year--){const option=document.createElement('option');option.value=String(year);option.textContent=year+' 年';yearSelect.append(option);}
for(let decade=Math.floor((latestYear-11)/10)*10;decade>=1900;decade-=10){const option=document.createElement('option');option.value=decade+'-'+(decade+9);option.textContent=decade+' 年代';yearSelect.append(option);}
for(const key of ['year','status','watched'])$('#subfilter-'+key).addEventListener('change',event=>{subfilters[key]=event.target.value;applySubfilters();});
$('#subfilter-reset').addEventListener('click',()=>{subfilters={genre:'',year:'',status:'',watched:''};applySubfilters();});
async function fetchCategory(start = 0) {
  const section = categoryStack.at(-1);
  const season = section?.type === 'Series' ? activeSeason?.id : null;
  const parent = season ? season.slice(5) : section?.id;
  if (!parent) return;
  const request = ++categoryRequest;
  categoryLoading = true; categoryError = ''; render();
  try {
  const params=new URLSearchParams({parent,start:String(start),ratingSort});if(categoryStack.length===1)for(const [key,value]of Object.entries(subfilters))if(value)params.set(key,value);
  const response = await fetch('/api/emby/items?'+params);
  const data = await response.json();
  if (request !== categoryRequest || categoryStack.at(-1)?.id !== section.id || (section.type === 'Series' && activeSeason?.id !== season)) return;
  if (!response.ok) throw Error(data.error || '分类读取失败');
  categoryItems = start ? categoryItems.concat(data.items) : data.items;
  categoryTotal = data.total;
  categoryHasMore = data.hasMore;
  } catch (error) {
    if (request !== categoryRequest) return;
    categoryError = `分类读取失败：${error.message}`;
  } finally { if (request === categoryRequest) { categoryLoading = false; render(); } }
}
async function fetchSeriesSeasons(series) {
  const request = ++categoryRequest;
  categoryLoading = true; categoryError = ''; render();
  try {
    const response = await fetch(`/api/emby/seasons?series=${encodeURIComponent(series.id)}`);
    const data = await response.json();
    if (request !== categoryRequest || view !== 'emby' || categoryStack.at(-1)?.id !== series.id) return;
    if (!response.ok) throw Error(data.error || '分季读取失败');
    seriesSeasons = data.items.length ? data.items : [{ id: `emby-${series.id}`, title: '全部集数', unclassified: true, indexNumber: null }];
    activeSeason = seriesSeasons[0];
    await fetchCategory();
  } catch (error) {
    if (request !== categoryRequest || view !== 'emby' || categoryStack.at(-1)?.id !== series.id) return;
    categoryLoading = false; categoryError = `分季读取失败：${error.message}`; render();
  }
}
function selectSeason(season) {
  if (activeSeason?.id === season.id) return;
  activeSeason = season;
  categoryItems = []; categoryTotal = 0; categoryHasMore = false; visibleCount = 80;
  fetchCategory();
}
async function openStack(length) {
  categoryStack = categoryStack.slice(0, length); categoryItems = []; categoryTotal = 0; categoryHasMore = false; visibleCount = 80;
  const section = categoryStack.at(-1);
  seriesSeasons = []; activeSeason = null;
  if (section?.type === 'Series') await fetchSeriesSeasons(section);
  else await fetchCategory();
}
function selectCategory(choice) {
  subfilters={genre:'',year:'',status:'',watched:''};subgenres=[];subgenreExpanded=false;loadSubgenres(choice);
  if (!choice.id) { categoryRequest++; categoryLoading = false; categoryError = ''; categoryStack = []; categoryItems = []; categoryTotal = 0; categoryHasMore = false; seriesSeasons = []; activeSeason = null; visibleCount = 80; render(); return; }
  categoryStack = [choice]; openStack(1);
}
function openFolder(item) { categoryStack.push({ id: item.id.slice(5), name: item.title, type: item.type, item }); openStack(categoryStack.length); }
async function fetchSearch(start = 0) {
  if (!query || !library.emby?.connected) return;
  const request = ++searchRequest, term = query;
  const response = await fetch(`/api/emby/search?q=${encodeURIComponent(term)}&start=${start}`);
  const data = await response.json();
  if (request !== searchRequest || term !== query) return;
  if (!response.ok) throw Error(data.error || 'Emby 搜索失败');
  searchItems = start ? searchItems.concat(data.items) : data.items;
  searching = false; searchTotal = data.total; searchHasMore = data.hasMore; render();
}
document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', event => {
  const changed = !!detailItem || !!query || view !== el.dataset.view;
  if (detailItem) closeDetail(false);
  if (el.dataset.view === 'emby' && view === 'emby' && !query && !detailItem && categoryStack.length) selectCategory({id:'',name:'精选'});
  view = el.dataset.view; clearSearchState();
  if(['home','resume','following','recent'].includes(view))scheduleWatchRefresh();
  personLoader.cancel();personLoading=false;
  history.replaceState({cinemaBrowse:{...captureBrowseState(),scroll:0}},'',window.location.href);
  render(); window.scrollTo({ top: 0, behavior: 'instant' });
  if (changed) animatePageIn($('#browse-page'), event);
}));
$('#rating-sort').addEventListener('change',event=>{ratingSort=event.target.value;visibleCount=80;const ordered=view==='emby'&&!query&&categoryStack.length&&!['Series','Season'].includes(categoryStack.at(-1)?.type);if(ordered){categoryItems=[];categoryTotal=0;categoryHasMore=false;fetchCategory();}else render();});
$('#category-retry').addEventListener('click', () => categoryStack.at(-1)?.type === 'Series' && !activeSeason ? fetchSeriesSeasons(categoryStack.at(-1)) : fetchCategory());
$('#hub-action').addEventListener('click', () => $('#emby-connect').click());
$('#more').addEventListener('click', async () => {
  const button=$('#more');
  const context=[view,query,categoryStack.at(-1)?.id,person?.id].join('|');
  const unchanged=()=>!detailItem && !window.webdavVisible && context===[view,query,categoryStack.at(-1)?.id,person?.id].join('|');
  button.disabled=true;button.textContent='正在载入…';
  try {
  if (query && searchHasMore && visibleCount >= searchItems.length) {
    await fetchSearch(searchItems.length);
  } else if (view === 'emby' && categoryStack.length && categoryHasMore && visibleCount >= categoryItems.length) {
    await fetchCategory(categoryItems.length);
  } else if (view === 'person' && personHasMore && visibleCount >= personItems.length) {
    const target=person;
    await fetchPerson(personNextStart);
    if(view!=='person' || person!==target || detailItem)return;
  }
  if(unchanged()){visibleCount += 80; render();}
  } catch(error) {
    if(unchanged())$('#load-failure').textContent='载入失败，可再次尝试。'+error.message;
  } finally {
    button.disabled=false;action(button,'down','加载更多');
  }
});
let searchTimer;
function clearSearchState() {
  clearTimeout(searchTimer);
  query = ''; searching = false; $('#search').value = ''; searchRequest++; searchItems = []; searchTotal = 0; searchHasMore = false; visibleCount = 80;
}
$('#search').addEventListener('input', e => {
  if (detailItem) { closeDetail(false); history.replaceState(null, '', window.location.href); }
  if($('#status').dataset.searchError){
    delete $('#status').dataset.searchError;$('#status').classList.remove('error');$('#status').textContent='';
  }
  window.scrollTo({top:0,behavior:'instant'});
  query = e.target.value.trim().toLocaleLowerCase(); searching = !!(query && library.emby?.connected); searchRequest++; searchItems = []; searchTotal = 0; searchHasMore = false; visibleCount = 80; render();
  clearTimeout(searchTimer);
  const term = query;
  if (searching) searchTimer = setTimeout(() => fetchSearch().catch(error => {
    if (query !== term) return;
    searching = false; render();
    $('#status').dataset.searchError='1';
    $('#status').textContent = error.message; $('#status').classList.add('error');
  }), 300);
});
$('#refresh').addEventListener('click', async () => {
  const button=$('#refresh');
  if(window.webdavVisible){($('#dav-browser').hidden?$('#webdav-nav'):$('#dav-reload')).click();return;}
  button.disabled=true;button.setAttribute('aria-busy','true'); $('#status').classList.remove('quiet','notice'); $('#status').textContent = '正在刷新影库…'; try { const result=await fetch('/api/refresh', { method: 'POST' });if(!result.ok)throw Error('刷新失败，请稍后重试');await load();
  } catch(e){$('#status').textContent=e.message;$('#status').classList.add('error');}
  finally{button.disabled=false;button.removeAttribute('aria-busy');}
});
$('#emby-connect').addEventListener('click', () => {
  $('#emby-logout').hidden = !library.emby?.connected;
  $('#emby-url').value = library.emby?.url || $('#emby-url').value;
  $('#emby-remember').checked = library.emby?.connected ? !!library.emby.remembered : true;
  $('#emby-message').textContent = library.emby?.connected ? `已连接 ${library.emby.user}；${library.emby.remembered ? '重启后自动恢复' : '仅本次会话'}。如需更换服务器，请重新登录。` : library.emby?.error || '';
  $('#emby-dialog').showModal();
});
$('#emby-cancel').addEventListener('click', () => $('#emby-dialog').close());
$('#emby-dialog').addEventListener('close', () => { $('#emby-password').value = ''; $('#emby-connect').focus(); });
$('#emby-form').addEventListener('submit', async e => {
  e.preventDefault();
  const url = $('#emby-url').value.trim(), username = $('#emby-user').value.trim(), password = $('#emby-password').value, remember = $('#emby-remember').checked;
  $('#emby-submit').disabled = true;
  $('#emby-message').textContent = '正在连接 Emby…';
  try {
    const response = await fetch('/api/emby/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, username, password, remember }) });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '登录失败');
    $('#emby-password').value = '';
    $('#emby-dialog').close();
    invalidateWatchLists();resetSubfilterContext();await load();
  } catch (error) { $('#emby-message').textContent = error.message; }
  finally { $('#emby-submit').disabled = false; }
});
$('#emby-logout').addEventListener('click', async () => {
  const button = $('#emby-logout'); button.disabled = true;
  $('#emby-message').textContent = '正在断开连接…';
  try {
    const response = await fetch('/api/emby/logout', { method: 'POST' });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '断开连接失败');
    categoryRequest++; categoryStack = []; categoryItems = []; categoryLoading = false; categoryError = '';
    $('#emby-dialog').close(); invalidateWatchLists();resetSubfilterContext();await load();
  } catch (error) { $('#emby-message').textContent = error.message; }
  finally { button.disabled = false; }
});
document.addEventListener('keydown', e => { if(document.querySelector('dialog[open]'))return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault();if(window.webdavVisible){($('#dav-browser').hidden?($('#dav-empty').hidden?$('#dav-add'):$('#dav-empty-add')):$('#dav-search')).focus();return;} $('#search').focus(); $('#search').select(); } if (e.key === 'Escape' && detailItem) { if (history.state?.cinemaDetail) history.back(); else closeDetail(); } else if (e.key === 'Escape' && document.activeElement === $('#search')) { clearSearchState(); render(); $('#search').blur(); } });
if (document.body) initCinema();
load();
window.addEventListener('focus',()=>scheduleWatchRefresh());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleWatchRefresh()});
setInterval(()=>refreshPlaybackProgress(),15000);

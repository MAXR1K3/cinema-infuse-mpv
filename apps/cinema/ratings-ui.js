(function(){
 const $=s=>document.querySelector(s);let sequence=0,controller;
 function draw(item,data={}){
  const holder=$('#detail-rating-options'),scores=data.ratings || item.ratings || [],links=data.links || item.ratingLinks || ratingLinks(item);holder.replaceChildren();
  const missing=$('#rating-missing'),more=$('#rating-more');
  missing.replaceChildren();
  if(more.dataset.item!==item.id){more.open=false;more.dataset.item=item.id;}
  const keys=['imdb','tomatoes','douban',...['tmdb','metacritic'].filter(key=>scores.some(x=>x.key===key)),'community','critic'];
  for(const key of keys){const score=scores.find(x=>x.key===key);if(!score && ['community','critic'].includes(key))continue;
   const card=document.createElement('div');card.className='media-rating'+(!score?' missing':'');card.dataset.provider=key;
   const name=document.createElement('span');name.className='media-rating-name';name.textContent=RATING_NAMES[key];
   const value=document.createElement('strong');value.textContent=score?.display || '暂无评分';
   const note=document.createElement('small');note.textContent=score?.via || (key==='douban'?'服务器未提供具名评分':data.code==='no_match'?'OMDb 尚未收录此项评分':data.code==='missing_identity'?'缺少可核对的作品编号':data.code==='quota'?'OMDb 今日额度已用完':data.code==='unavailable'?'评分服务暂不可用':'需具名资料或 OMDb 接口');card.append(name,value,note);
   const link=links.find(x=>x.key===key) || (score?.url?{url:score.url,mode:'direct'}:null);if(link?.url){const a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=(link.mode==='direct'?'影片主页':'搜索候选')+' ↗';a.title=link.reason || '';card.append(a);}else if(link){const hint=document.createElement('small');hint.textContent=link.reason;card.append(hint);}(score?holder:missing).append(card);
  }
  more.hidden=!missing.childElementCount;
  more.querySelector('summary').textContent=(holder.childElementCount?'其他评分来源':'查看评分来源与检索链接')+' · '+missing.childElementCount;
  $('#detail-rating-note').textContent=data.message || 'Emby 社区和影评分沿用服务器标注。';
 }
 window.showDetailRatings=function(item,onUpdate){const current=++sequence;controller?.abort();draw(item);const id=item.embyId || (item.source==='emby'?item.id.slice(5):'');if(!id)return;
  controller=new AbortController();fetch('/api/emby/ratings/'+encodeURIComponent(id),{signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error('评分读取暂不可用');if(current!==sequence)return;draw(item,data);onUpdate?.(data);}).catch(error=>{if(current===sequence&&error.name!=='AbortError')$('#detail-rating-note').textContent='评分补全暂不可用，已保留服务器资料。';});
 };
 window.openRatingSettings=async function(){const dialog=$('#rating-settings-dialog');$('#rating-omdb-key').value='';$('#rating-settings-status').textContent='正在读取配置状态…';dialog.showModal();try{const status=await(await fetch('/api/ratings/settings')).json();$('#rating-settings-status').textContent=status.error || (status.configured?(status.verification?.message || 'OMDb key 已保存，尚未验证；请点击测试连接。'):'OMDb 尚未配置；现有 Emby 评分仍可展示和排序。');}catch{$('#rating-settings-status').textContent='无法读取配置状态';}};
 $('#ratings-settings-open').addEventListener('click',window.openRatingSettings);$('#detail-ratings-settings').addEventListener('click',window.openRatingSettings);
 $('#rating-settings-close').addEventListener('click',()=>$('#rating-settings-dialog').close());$('#rating-settings-dialog').addEventListener('close',()=>{$('#rating-omdb-key').value='';});
 async function save(value){$('#rating-settings-save').disabled=true;$('#rating-settings-clear').disabled=true;try{const response=await fetch('/api/ratings/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}),data=await response.json();if(!response.ok)throw Error(data.error || '配置保存失败');$('#rating-settings-status').textContent=data.configured?'已加密保存，尚未验证；请点击测试连接。':'已清除接口配置。';}catch(error){$('#rating-settings-status').textContent=error.message;}finally{$('#rating-omdb-key').value='';$('#rating-settings-save').disabled=false;$('#rating-settings-clear').disabled=false;}}
 $('#rating-settings-test').addEventListener('click',async()=>{const button=$('#rating-settings-test');button.disabled=true;$('#rating-settings-status').textContent='正在验证已保存的 key…';try{const response=await fetch('/api/ratings/test',{method:'POST'}),data=await response.json();$('#rating-settings-status').textContent=data.message || '测试失败';}catch{$('#rating-settings-status').textContent='无法测试，请检查片库服务。';}finally{button.disabled=false;}});
 $('#rating-settings-form').addEventListener('submit',event=>{event.preventDefault();save({apiKey:$('#rating-omdb-key').value});});$('#rating-settings-clear').addEventListener('click',()=>save({clear:true}));
})();

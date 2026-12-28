-- Display-only model for the Cinema menu. Keep the cached input.conf and callback values intact.
local C=require('lib/cinema')
local ShaderMenu=require('lib/shader_menu')
local S={}
local min,max,abs=math.min,math.max,math.abs
local icons={
 ['播放']='play_circle_outline',['打开']='folder_open',['文件']='insert_drive_file',['窗口置顶']='push_pin',
 ['导航']='explore',['画面']='tune',['工具']='build',['音频']='graphic_eq',['字幕']='closed_caption',
 ['智能补帧 · 2×']='auto_awesome',['SDR 补帧']='movie',['HDR 补帧']='hdr_on',['超分辨率']='high_quality',
 ['色彩与杜比视界']='palette',['播放状态']='equalizer',['视频信息']='info',['实时毛玻璃']='blur_on',
 ['增强']='auto_awesome',['播放统计']='bar_chart',['播放历史']='history',['播放列表']='playlist_play',
 ['播放速度']='speed',['循环与顺序']='repeat',['书签']='bookmark_border',['网络媒体']='language',
 ['编辑章节']='edit',['步进与快进快退']='fast_forward',['屏幕菜单']='list_alt',['跳转记录']='history',
 ['播放配置']='settings',['窗口外观']='web_asset',['弹幕']='forum',['复制信息']='content_copy',
 ['轨道与章节']='library_books',['调色']='palette',['宽高比']='aspect_ratio',['滤镜']='filter',
 ['去色带']='gradient',['视频']='movie',['动图导出']='gif',['截图']='photo_camera',['片段剪辑']='content_cut',
 ['解码方式']='memory',['同步模式']='sync',['缩放与平移']='zoom_in',['着色器']='layers',
 ['缩放与锐化']='zoom_in',['HDR 映射']='hdr_on',['输出声道']='speaker',['兼容性']='settings',
 ['时间偏移']='schedule',['位置与大小']='format_size',['选择字幕']='closed_caption',['选择音轨']='graphic_eq',
 ['章节']='library_books',['输出设备']='speaker',['恢复原速']='speed',['后退 10 秒']='replay_10',
 ['前进 10 秒']='forward_10',['全屏']='fullscreen',['最大化']='crop_square',['最小化']='remove',
 ['画中画']='picture_in_picture_alt',['停止播放']='stop',['退出播放器']='power_settings_new',
 ['下载字幕']='file_download',['自动同步字幕']='sync',['重载字幕']='refresh',
 ['打开控制台']='code',['打开配置文件夹']='folder_open',['更新脚本与着色器']='system_update_alt',
 ['在文件夹中显示']='folder_open',['删除当前文件…']='delete_outline',['重置画面布局']='restore',
 ['向左旋转 90°']='rotate_left',['向右旋转 90°']='rotate_right',['裁切并填满窗口']='crop',
 ['自动 ICC 校色']='color_lens',['非线性放大（Sigmoid）']='show_chart',
 ['切换主字幕']='subtitles',['切换次字幕']='subtitles',['显示主字幕']='visibility',['显示次字幕']='visibility',
 ['切换音轨']='audiotrack',['静音']='volume_off',['重新加载当前字幕']='refresh',['切换默认字体']='text_fields',
 ['切换 ASS 样式覆盖']='format_paint',['按台词跳转']='find_in_page',['导出当前内封字幕']='save_alt',
 ['生成 AI 字幕']='auto_awesome',['翻译当前 SRT 字幕']='translate',['重置主字幕位置、大小与延迟']='restore',
 ['声音提前 0.1 秒']='remove',['声音延后 0.1 秒']='add',['重置声音延迟']='restore',['下混音量归一化']='equalizer',
 ['独占音频设备']='headphones',['切换响度均衡滤镜']='tune',['清空音频滤镜']='clear_all',
 ['浏览本地文件']='folder_open',['系统文件对话框']='open_in_new',['屏幕文件浏览器']='list_alt',
 ['影片版本']='movie_filter',['最近播放']='restore',['显示轨道信息']='info',['常显播放时间轴']='schedule',
 ['上一个文件']='skip_previous',['下一个文件']='skip_next',['上一章']='first_page',['下一章']='last_page',
 ['跳到下一处静音']='volume_off',['切换跳过章节模式']='fast_forward',['标记片头与片尾']='bookmark_border',
 ['精确跳转时允许丢帧']='speed',['关闭补帧']='power_settings_new',['选择视频轨']='movie',
 ['关闭 HDR RIFE']='power_settings_new',['切换预选模型']='tune',['快捷键一览']='keyboard',
}
local hdr={
 ['hdr10-balanced']={'平衡','1080p  ·  4.25','HDR 1080p · 4.25'},
 ['hdr10-quality']={'高质量','1152p  ·  4.25','HDR 1152p · 4.25'},
 ['hdr10-ultra']={'极致','1440p  ·  4.26','HDR 1440p · 4.26'},
 ['hdr10-heavy']={'实验','1440p  ·  4.26 Heavy','HDR 1440p · 4.26 Heavy'},
}
local type_icons={sub='closed_caption',audio='graphic_eq',video='movie',playlist='playlist_play',chapters='library_books',
 ['audio-device-list']='speaker',editions='movie_filter',['cinema-quality']='auto_awesome',['cinema-rate']='speed',
 ['open-file']='folder_open',['keybinds']='keyboard',['download-subtitles']='file_download'}
local function fmt_rate(n) return (string.format('%.3f',n):gsub('0+$',''):gsub('%.$',''))..'×' end
local function summary()
 local w,h=mp.get_property_number('width'),mp.get_property_number('height')
 local v=mp.get_property_native('video-params') or {}
 local fps=mp.get_property_number('container-fps')
 local range=v['dovi-profile'] or v.colormatrix=='dolbyvision'
 local tag=range and 'Dolby Vision' or v.gamma=='pq' and 'HDR PQ' or v.gamma=='hlg' and 'HLG'
 if not tag and v.gamma and v.gamma~='auto' then tag='SDR' end
 local parts={}
 if w and h and w>0 then parts[#parts+1]=w..' × '..h end
 if tag then parts[#parts+1]=tag end
 if fps and fps>0 then parts[#parts+1]=string.format('%.3f',fps):gsub('0+$',''):gsub('%.$','')..' fps' end
 return table.concat(parts,'   ·   ')
end
local function copy(t) local o={} for k,v in pairs(t) do o[k]=v end return o end
local function normalize(k) return k:gsub('\\','/'):lower() end
local function prepare(root)
 local status=mp.get_property_native('user-data/cinema/rife-status','关闭')
 local vk=mp.get_property_number('user-data/cinema/vulkan-height',0)
 local function capped(text)
  if vk==0 then return text end
  return (text:gsub('(%d+)p',function(h) return math.min(tonumber(h),vk)..'p' end))
 end
 local hints={['播放']=fmt_rate(state.speed),['窗口置顶']='Alt+t',['增强']=status=='关闭' and '补帧关闭' or status,
  ['画面']=mp.get_property('video-format',''):upper(),['播放速度']=fmt_rate(state.speed),
  ['解码方式']=mp.get_property('hwdec-current',''),['同步模式']=mp.get_property('video-sync','')}
 local n=mp.get_property_number('playlist-count',0)
 if n>1 then hints['播放列表']=mp.get_property_number('playlist-pos-1',1)..' / '..n end
 local function lang(track)
  if not track then return nil end
  return require('lib/track_labels').language(track.lang) or (track.codec or ''):upper()
 end
 local audio,sub=lang(mp.get_property_native('current-tracks/audio')),lang(mp.get_property_native('current-tracks/sub'))
 hints['音频']=state.mute and '静音' or audio
 hints['字幕']=mp.get_property_bool('sub-visibility',true) and sub or '关闭'
 hints['选择音轨'],hints['选择字幕']=audio,hints['字幕']
 if #state.chapters>0 then hints['章节']=#state.chapters..' 章' end
 local fill_shaders=ShaderMenu.snapshot(root.type=='menu' and root.items or get_menu_items())
 local shaders={}
 for _,p in ipairs(mp.get_property_native('glsl-shaders',{})) do shaders[normalize(p)]=true end
 local function tree(items,parent)
  local out={}
  local quick={['字幕']={'选择字幕','subtitles'},['音频']={'选择音轨','audio'},['工具']={'快捷键一览','keybinds'}}
  local entry=quick[parent]
  if entry and root.type=='menu' then
   out[1]={title=entry[1],glyph=icons[entry[1]],hint=hints[entry[1]],value='script-binding uosc/'..entry[2],separator=true}
  end
  for _,src in ipairs(items) do
   local it=copy(src)
   local k=trim(it.title or '')
   local cmd=type(it.value)=='string' and trim(it.value) or ''
   local first=trim(cmd:match('^[^;]*') or ''):gsub('^no%-osd%s+','')
   if it.items then
    if parent=='画面' and k=='增强' then it.items=C.quality_items(it.items) end
    if fill_shaders then
     if parent=='画面' and k=='着色器' then fill_shaders(it,false)
     elseif k=='超分辨率' and (parent=='增强' or (not parent and root.type=='cinema-quality')) then
      fill_shaders(it,root.type=='menu')
     end
    end
    it.items=tree(it.items,k)
   end
   it.glyph=icons[k] or it.glyph
   if k=='播放 / 暂停' then
    it.title=state.pause and '继续播放' or '暂停播放';it.glyph=state.pause and 'play_arrow' or 'pause';it.hint='Space'
   elseif first=='cycle mute' then
    it.title='静音';it.glyph='volume_off'
   elseif k=='窗口置顶' then it.icon=nil;it.hint='Alt+t'
   elseif k=='增强' then it.display_name='画质增强'
   end
   if cmd:find('rife_selector activate auto',1,true) then
    it.hint=status;it.active=status:find('智能 · ',1,true)==1
   end
   local preset=hdr[first:match('rife_selector activate ([%w%-]+)')]
   if preset then
    it.display_name=preset[1]
    it.hint=capped(preset[2])
    local model=status:gsub('^智能 · ',''):gsub(' · 检测中$',''):gsub(' · 帧率波动$','')
    local lowered=capped(preset[3]:gsub('1440p','1080p'))
    it.active=model==capped(preset[3]) or model==lowered
    if model==lowered and lowered~=preset[3] then it.hint=it.hint:gsub('1440p','1080p') end
   elseif k=='HDR 补帧' then it.hint=vk>0 and 'Vulkan · '..vk..'p 上限' or '1080p – 1440p'
   elseif k=='SDR 补帧' then it.hint='4.25  /  4.26'
   elseif k=='关闭 HDR RIFE' then it.display_name='关闭补帧'
   elseif first:find('rife_selector select ',1,true) then
    local model=status:gsub('^智能 · ',''):gsub(' · 检测中$',''):gsub(' · 帧率波动$','')
    it.active=model=='SDR · '..k:gsub('^RIFE ','')
   end
   if (it.items or k=='窗口置顶') and hints[k] and hints[k]~='' then it.hint=hints[k] end
   if it.hint and not it.items and (root.type=='menu' or root.type=='cinema-quality') then
    it.keycap=it.hint:match('^%a+%+') or #it.hint==1 or it.hint=='Space' or
     (parent~='视频信息' and it.hint:match('^[A-Z]+%d*$'))
    it.hint=it.hint:gsub('CTRL%+','Ctrl+'):gsub('ALT%+','Alt+'):gsub('SHIFT%+','Shift+')
   end
   local option=first:match('^cycle%s+([%w%-]+)$')
   if option and option~='pause' then
    local v=mp.get_property_native(option)
    if type(v)=='boolean' then it.switch=v end
   end
   local name,val=first:match('^set%s+([%w%-]+)%s+"?([^"%s]+)')
   if name=='hwdec' or name=='video-sync' then it.active=mp.get_property(name)==val end
   if name=='video-aspect-override' then
    local a,b=val:match('^([%d%.]+):([%d%.]+)$')
    local ratio=mp.get_property_number(name,-1)
    if a and b then it.active=abs(ratio-tonumber(a)/tonumber(b))<.0015
    elseif val=='no' then it.active=ratio<0 end
   end
   if first:match('^cycle%-values%s+panscan%s+') then it.switch=mp.get_property_number('panscan',0)>0 end
   local shader=first:match('^change%-list%s+glsl%-shaders%s+toggle%s+"([^"]+)"')
   if shader then
    local path=normalize(shader)
    it.switch=shaders[path] or shaders[normalize(mp.command_native({'expand-path',shader}) or shader)] or false
   end
   if k=='删除当前文件…' or k=='退出播放器' then it.danger=true end
   if parent=='画面' and k=='增强' then table.insert(out,1,it) else out[#out+1]=it end
  end
  if parent=='播放' and root.type=='menu' then
   table.insert(out,math.min(#out+1,2),require('lib/rail').menu())
  end
  return out
 end
 root.items=tree(root.items)
 root.info=summary()
 if root.type=='menu' then
  for _,item in ipairs(root.items) do
   item.separator=item.title=='文件' or item.title=='导航'
  end
 end
end
function S.model(data)
 if data.type~='menu' and data.type~='cinema-quality' then return data end
 local root=copy(data)
 root.title=root.title or '播放菜单'
 prepare(root)
 return root
end

function S.measure(self)
 local s=max(.65,min(state.scale,display.height/476,display.width/486))
 self.unit=s
 self.tracks=self.type=='audio' or self.type=='sub' or self.type=='video'
 self.item_height=round((self.tracks and 55 or options.menu_item_height)*s)
 self.min_width=round(max(options.menu_min_width,self.tracks and 414 or self.type=='playlist' and 438 or self.type=='cinema-rate' and 295 or 344)*s)
 self.separator_size=max(1,round(.8*s))
 self.scrollbar_size=max(2,round(3*s))
 self.padding=round(options.menu_padding*s)
 self.gap=round(6*s)
 self.font_size=round(17.5*s*options.font_scale)
 self.font_size_hint=round(14*s*options.font_scale)
 self.item_padding=round(12*s)
 self.item_spacing=max(1,round(s))
 self.scroll_step=self.item_height+self.item_spacing
 self.head=round(58*s)
 for _,menu in ipairs(self.all) do
  local width=self.min_width
  local named=menu.title or ''
  menu.show_icons=menu.shader_page or self.tracks or (menu.is_root and (self.type=='menu' or self.type=='cinema-quality')) or
   (self.type=='menu' and (#menu.submenu_path==1 or named=='增强'))
  for _,item in ipairs(menu.items) do
   item.title_width=text_width(item.search_path and item.title or item.display_name or item.title,{size=self.font_size,bold=true})
   item.hint_width=text_width(item.hint,{size=self.font_size_hint})
   local w=self.tracks and max(item.title_width,item.hint_width) or item.title_width+item.hint_width
   width=max(width,w+self.item_padding*3+(item.icon and 24*s or 0)+(menu.show_icons and 31*s or 0)
     +(item.switch~=nil and 48*s or item.active and 28*s or 0)+(item.keycap and 16*s or 0))
  end
  if menu.shader_page then width=max(width,389*s) end
  menu.max_width=min(width,round((self.type=='playlist' and 650 or 535)*s))
 end
end
local function clip(ax,ay,bx,by)
 return string.format('\\clip(%d,%d,%d,%d)',round(ax),round(ay),round(bx),round(by))
end
-- Use measured widths and cut at code point boundaries, never inside a multibyte glyph.
local function fit(text,limit,opts,rich)
 text=tostring(text or '')
 if text_width(text,opts)<=limit then return rich or ass_escape(text) end
 if limit<=opts.size then return '' end
 local indexes={}
 for i in utf8_iter(text) do indexes[#indexes+1]=i end
 local a,b=1,#indexes
 while a<b do
  local m=math.ceil((a+b)/2)
  if text_width(text:sub(1,indexes[m]-1)..'…',opts)<=limit then a=m else b=m-1 end
 end
 return ass_escape(text:sub(1,(indexes[a] or 1)-1)..'…')
end

local function badge(ass,x,y,w,h,alpha,fill)
 ass:rect(x,y-h/2,x+w,y+h/2,{color=fill or fg,opacity=alpha,radius=h*.28})
end
function S.footer(self,ass,menu,box,alpha,action)
 local label=action and action.label or menu.footnote
 if not label or label=='' then return end
 local s=self.unit
 if self.type=='playlist' and not action then label='Ctrl + V 添加   ·   Ctrl + ↑ / ↓ 调整顺序' end
 local y=box.by+self.padding+15*s
 if y+10*s>display.height then return end
 local opts={size=13*s,opacity=alpha*.94,wrap=2,color=fg,border=1*s,border_color=bg,shadow=1*s,shadow_color=bg}
 local text=fit(label:gsub('[\r\n]',' '),box.bx-box.ax-28*s,opts)
 ass:icon(box.ax+12*s,y,15*s,action and action.icon or 'info_outline',{color=action and config.color.match or fg,opacity=alpha*.82,border=1*s,border_color=bg})
 ass:txt(box.ax+26*s,y,4,text,opts)
end
function S.header(self,ass,menu,box,alpha,current)
 local s=self.unit
 local left,right=box.ax+self.item_padding,box.bx-self.item_padding
 local y=round(box.ay-self.head*.54)
 local function button(cx,icon,click)
  local r=round(16*s)
  local hit={ax=cx-r,ay=y-r,bx=cx+r,by=y+r}
  local hover=current and get_point_to_rectangle_proximity(cursor,hit)<=0
  ass:circle(cx,y,r,{color=fg,opacity=alpha*(hover and .18 or .072)})
  ass:icon(cx,y,round((icon=='chevron_left' and 23 or 19)*s),icon,{color=hover and config.color.match or fg,opacity=alpha})
  if current then cursor:zone('primary_click',hit,self:create_action(click)) end
 end
 local search=menu.search
 if current then
  button(right-9*s,'close',function()self:close()end)
  right=right-35*s
  if not search and menu.search_style~='disabled' and (menu.on_search or self.type=='menu' or #menu.items>5 or self.type=='playlist') then
   button(right-10*s,'search',function()self:search_start()end)
   right=right-35*s
  end
 end
 if search then
  if menu.search_style~='palette' then
   button(left+8*s,'chevron_left',function()self:search_cancel()end)
   left=left+35*s
  end
  local r=16*s
  local submit=menu.search_debounce=='submit'
  ass:rect(left-4*s,y-17*s,right,y+17*s,{radius=12*s,color=fg,opacity={primary=.07*alpha,border=.4*alpha},border=1,border_color=config.color.match})
  local hit={ax=left-4*s,bx=right,ay=y-17*s,by=y+17*s}
  if current then cursor:zone('primary_click',hit,self:create_action(function()self:select_index(nil)end)) end
  if submit and current then
   cursor:zone('primary_click',{ax=left-4*s,bx=left+29*s,ay=y-r,by=y+r},self:create_action(function()self:select_index(nil);self:search_submit()end))
  end
  ass:icon(left+12*s,y,19*s,'search',{color=submit and config.color.match or fg,opacity=.83*alpha})
  left,right=left+29*s,right-8*s
  local opts={size=self.font_size*.91,color=bgt,wrap=2,opacity=alpha,clip=clip(left,y-r,right,y+r)}
  local query,at=search.query,search.cursor
  local head,tail=query:sub(1,at),query:sub(at+1)
  local x=min(left+text_width(head,opts)+1,right-2*s)
  if query=='' then
   local label=menu.search_style=='palette' and menu.title or submit and t('type & ctrl+enter to search') or t('type to search')
   opts.opacity=.6*alpha
   ass:txt(left+3*s,y,4,fit(label,right-left-3*s,opts),opts)
  else
   ass:txt(x,y,6,ass_escape(head)..'\239\187\191',opts)
   ass:txt(x,y,4,ass_escape(tail)..'\239\187\191',opts)
  end
  ass:rect(x,y-9*s,x+max(1,s),y+9*s,{color=config.color.match,opacity=alpha*(submit and menu.selected_index and .35 or 1)})
 else
  if menu.parent_menu then
   button(left+8*s,'chevron_left',function()self:back()end)
   left=left+36*s
  else
   local icon=type_icons[self.type] or 'tune'
   if self.type=='menu' then
    -- Paired folded ribbons, matching the desktop shortcut and player title.
    local x=left-2*s
    ass:new_event();ass:append(string.format('{\\an7\\pos(%d,%d)\\bord0\\shad0\\1c&H75BDFF&\\alpha&H%X&\\p1}m 0 0 l %d %d %d %d 0 %d{\\p0}',round(x),round(y-13*s),opacity_to_alpha(alpha),round(24*s),round(12*s),round(24*s),round(15*s),round(9*s)))
    ass:new_event();ass:append(string.format('{\\an7\\pos(%d,%d)\\bord0\\shad0\\1c&H3988FF&\\alpha&H%X&\\p1}m 0 %d l %d 0 %d %d 0 %d{\\p0}',round(x),round(y),opacity_to_alpha(alpha),round(5*s),round(11*s),round(20*s),round(4*s),round(14*s)))
   else ass:icon(left+9*s,y,25*s,icon,{color=config.color.match,opacity=alpha}) end
   left=left+34*s
  end
  local name=menu.display_name or menu.title or '菜单'
  local context=menu.shader_context or menu.parent_menu and (menu.parent_menu.display_name or menu.parent_menu.title) or menu.info
  if self.type=='playlist' or self.type=='chapters' then
   local count=#menu.items
   local cur=self:get_first_active_index(menu.id)
   if count>0 and menu.items[1].selectable~=false then context=cur and string.format('%d / %d',cur,count) or tostring(count) end
  end
  local title={size=round(20*s),bold=true,opacity=alpha,color=fg,wrap=2}
  if context and context~='' then
   local small={size=round(12.5*s),opacity=.72*alpha,color=fg,wrap=2}
   local sub=fit(context,right-left,small)
   if menu.parent_menu then
    ass:txt(left,y-12*s,4,sub,small)
    y=y+8*s
   else
    ass:txt(left,y+12*s,4,sub,small)
    y=y-8*s
   end
  end
  ass:txt(left,y,4,fit(name,right-left,title),title)
 end
 ass:rect(box.ax+6*s,box.ay-3*s,box.bx-6*s,box.ay-3*s+max(1,s*.75),{color=fg,opacity=.1*alpha})
end
function S.label(self,ass,menu,item,i,rect,ax,bx,cy,selected,alpha,color,cut)
 local s=self.unit
 local check=item.active and not item.switch
 local part=item.display_name or item.search_leaf or item.title
 local hint=item.hint
 if item.search_leaf and item.display_name and item.search_leaf:find('HDR ',1,true) then
  part=item.search_leaf
  hint=nil
 end
 local selected_color=config.color.match
 if item.switch~=nil then
  local r=9*s
  local x=bx-32*s
  ass:rect(x,cy-r,bx,cy+r,{color=item.switch and selected_color or fg,opacity=alpha*(item.switch and .95 or .22),radius=r,clip=cut})
  ass:circle(item.switch and bx-r or x+r,cy,6.8*s,{color=item.switch and '241911' or fg,opacity=alpha,clip=cut})
  bx=x-12*s
 elseif check then
  ass:icon(bx-9*s,cy,21*s,'check',{color=selected_color,opacity=alpha,clip=cut})
  bx=bx-29*s
 end
 if menu.show_icons and not menu.search and item.align~='center' then
  local icon=item.glyph or (self.tracks and (item.value=='{load}' and 'add' or type_icons[self.type]))
  if not icon and item.items then icon='folder_open' end
  if icon then ass:icon(ax+10*s,cy,21*s,icon,{color=(selected or item.active) and selected_color or fg,opacity=alpha*(selected and 1 or .84),clip=cut})
  else ass:circle(ax+10*s,cy,2.4*s,{color=fg,opacity=alpha*.48,clip=cut}) end
  ax=ax+32*s
 elseif (self.type=='playlist' or self.type=='chapters') and item.align~='center' and tonumber(item.value) then
  local n=tonumber(item.value)
  local span=max(31*s,(#tostring(n)+1)*8*s)
  if item.active then
   ass:icon(ax+span*.36,cy,21*s,'equalizer',{color=selected_color,opacity=alpha,clip=cut})
  else
   ass:txt(ax+span*.36,cy,5,string.format('%02d',n),{size=14*s,color=selected and selected_color or fg,opacity=.68*alpha,clip=cut})
  end
  ax=ax+span
  if self.type=='playlist' and (tonumber(hint)==n or tostring(hint):match('^%d+ / %d+$')) then hint=nil end
 end
 if bx-ax<8 then return end
 if item.shader_note and not menu.search and self.item_height>=37*s then
  local tip=item.shader_badge or hint
  local right=bx
  if tip and bx-ax>164*s then
   local chip={size=round(12.5*s),opacity=alpha*(item.shader_pick and 1 or .70),bold=item.shader_pick or false,
    color=item.shader_pick and selected_color or fg,wrap=2,clip=cut}
   local w=text_width(tip,chip)+16*s
   if item.shader_pick then badge(ass,bx-w,cy,w,21*s,alpha*.15,selected_color) end
   ass:txt(bx-w/2,cy,5,ass_escape(tip),chip)
   right=bx-w-8*s
  end
  local top={size=round(16.5*s),color=color,bold=true,opacity=alpha,wrap=2,clip=cut}
  local note={size=round(13*s),color=fg,opacity=alpha*.8,wrap=2,clip=cut}
  ass:txt(ax,cy-7.5*s,4,fit(part,right-ax,top),top)
  ass:txt(ax,cy+9*s,4,fit(item.shader_note,right-ax,note),note)
  return
 elseif item.shader_note and not menu.search and item.shader_pick then
  part=(item.shader_badge or '智能')..'  ·  '..part
 end
 if item.shader_note and item.search_leaf then part=item.search_leaf end
 local opts={size=self.font_size,color=color,italic=item.italic,bold=item.bold or item.active,opacity=alpha*(item.muted and .58 or 1),wrap=2,clip=cut}
 if hint and hint~='' then
  local sub={size=self.font_size_hint,color=item.active and selected_color or fg,opacity=alpha*(item.active and .96 or .73),wrap=2,clip=cut}
  if self.tracks and item.align~='center' then
   ass:txt(ax,cy+10*s,4,fit(hint,bx-ax,sub),sub);cy=cy-9*s
  else
   local margin=item.keycap and 6*s or 0
   local width=min(item.hint_width,max((bx-ax)*.52,bx-ax-item.title_width-16*s)-2*margin)
   if width>8 then
    if margin>0 then badge(ass,bx-width-2*margin,cy,width+2*margin,22*s,alpha*.08) end
    ass:txt(bx-margin,cy,6,fit(hint,width+1,sub),sub)
    bx=bx-width-2*margin-13*s
   end
  end
 end
 if part and bx>ax then
  local x,align=ax,4
  if item.align=='center' then x,align=(ax+bx)/2,5 elseif item.align=='right' then x,align=bx,6 end
  local rich=not item.display_name and item.ass_safe_title
  if item.search_path then
   local pathopts={size=11*s,color=fg,opacity=.7*alpha,wrap=2,clip=cut}
   ass:txt(ax,cy-10*s,4,fit(item.search_path,bx-ax,pathopts),pathopts)
   cy=cy+7*s
   opts.size=16*s
   rich=item.search_match
  end
  ass:txt(x,cy,align,fit(part,bx-ax,opts,rich),opts)
 end
end
return S

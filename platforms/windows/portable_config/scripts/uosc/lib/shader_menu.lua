-- Build both Cinema entrances from the installed mpv profiles and input.conf.
-- Reading a menu never changes a shader, the source, or the user's preference.
local M={}
local profiles={
 ['NNEDI3+']={'日常观影','电影和剧集，按需缩放','movie'},
 ['FSRCNNX+']={'低清修复','适合 720p 及以下低清源','tune'},
 Ani4K={'高清动画','放大动画时保留线条，负载较高','palette'},
 native={'不加着色器','仅用内置缩放，保留补帧设置','layers_clear'},
 ['NNEDI3']={'轻量观影','通用放大，降低图形负载','movie'},
 FSRCNNX={'锐利放大','突出高清细节，边缘可能出现光晕','high_quality'},
 ['ravu-zoom']={'平滑放大','适合小幅放大','zoom_in'},
 SSIM={'轻量缩放','兼顾放大和缩小','aspect_ratio'},
 AnimeJaNai={'动画锐化','放大时强化轮廓，可能抹去细节','palette'},
 Anime4K={'动画柔化','柔和修复线条，不强制放大','palette'},
 AniSD={'老动画放大','适合低清动画，负载较高','palette'},
}
local function branch(rows,title)
 for _,r in ipairs(rows or {}) do if r.title==title then return r.items end end
end
local function path(s)
 return (s:gsub('\\','/'):lower())
end
local base
local function canonical(s)
 local name=path(s)
 if name:sub(1,3)=='~~/' then
  base=base or path(mp.command_native({'expand-path','~~/'}) or '~~/'):gsub('/+$','')
  return base..name:sub(3)
 end
 return name
end
local function signature(list)
 local keys={}
 for _,s in ipairs(list) do keys[#keys+1]=canonical(s) end
 return table.concat(keys,';')
end
local function catalog()
 local ids={}
 for _,p in ipairs(mp.get_property_native('profile-list',{})) do
  -- Only present presets which exclusively replace the shader list.
  if profiles[p.name] and p.options and #p.options==1 and p.options[1].key=='glsl-shaders' then
   local files={}
   for s in (p.options[1].value or ''):gmatch('[^;]+') do files[#files+1]=s end
   if #files>0 then ids[p.name]=files end
  end
 end
 ids.native={}
 return ids
end
-- cinema-frost belongs to the controls. It is not a picture preset.
local frost=mp.get_script_directory()..'/lib/cinema-frost.glsl'
local function video_files(chain)
 local files,overlay={},nil
 for _,file in ipairs(chain or {}) do
  if canonical(file)==canonical(frost) then overlay=file else files[#files+1]=file end
 end
 return files,overlay
end
function M.key(chain)
 return signature(video_files(chain))
end
local auto=require('lib/shader_auto')
local function key()
 return M.key(mp.get_property_native('glsl-shaders',{}))
end
local function current()
 local k=key()
 for id,files in pairs(catalog()) do if k==signature(files) then return id end end
end
local function apply(id)
 local files=catalog()[id]
 if not files then return false end
 local _,overlay=video_files(mp.get_property_native('glsl-shaders',{}))
 if overlay then files[#files+1]=overlay end
 return mp.set_property_native('glsl-shaders',files)
end
auto.install({apply=apply,key=key,current=current,available=function(id) return catalog()[id]~=nil end})
mp.register_script_message('cinema-shader-preset',function(id)
 local p=profiles[id]
 if not p then return end
 if not apply(id) then mp.osd_message('着色器切换失败',2);return end
 auto.pin(id)
 mp.osd_message('本片手动  ·  '..p[1]..(id=='native' and '' or '  /  '..id),1.6)
end)
local function manual(rows,current)
 local pages={}
 local tags={['缩放与锐化']='色度、缩放、锐化',FSRCNNX='细节修复',NNEDI3='边缘放大',RAVU='画面放大',Anime4K='动画线条'}
 local extra={title='降噪与细节',items={},hint='降噪、锐化、去振铃'}
 for _,r in ipairs(rows) do
  if r.items then
   local page={}
   for k,v in pairs(r) do page[k]=v end
   page.hint=tags[r.title] or r.hint
   pages[#pages+1]=page
  elseif not (r.value or ''):find('glsl-shaders clr',1,true) then
   local row=r
   -- The former cycle-commands counter would get out of sync after a reset.
   local nl=(r.value or ''):match("glsl%-shaders pre '([^']+nlmeans_luma%.glsl)'")
   if nl then
    local actual=current[canonical(nl)]
    row={title=r.title,switch=actual~=nil,value={'change-list','glsl-shaders',actual and 'remove' or 'pre',actual or nl}}
   end
   extra.items[#extra.items+1]=row
  end
 end
 if #extra.items>0 then pages[#pages+1]=extra end
 for _,page in ipairs(pages) do
  local enabled=0
  local toggles={}
  for _,row in ipairs(page.items) do
   local entry=row
   local file=type(row.value)=='string' and row.value:match('^change%-list glsl%-shaders toggle "([^"]+)"$')
   if file then
    -- Do not let the built-in OSD print a list of local paths over the film.
    -- Use the actual spelling for removal, even when mpv resolved ~~ to a drive.
    local actual=current[canonical(file)]
    entry={title=row.title,hint=row.hint,switch=actual~=nil,
      value={'change-list','glsl-shaders','toggle',actual or file}}
   end
   if entry.switch then enabled=enabled+1 end
   toggles[#toggles+1]=entry
  end
  page.items=toggles
  if enabled>0 then page.hint='已选 '..enabled..' 项  ·  '..(page.hint or '') end
 end
 return pages
end

function M.snapshot(items)
 local picture=branch(items,'画面')
 local raw=branch(picture,'着色器')
 if not raw then return end
 local installed=catalog()
 local list=video_files(mp.get_property_native('glsl-shaders',{}))
 local key=signature(list)
 local bypath={}
 for _,file in ipairs(list) do bypath[canonical(file)]=file end
 local smart,note,video=auto.snapshot()
 local prefix=video and (video.w..'×'..video.h..' '..video.color..'   ·   ') or ''
 local selected
 for id,s in pairs(installed) do if key==signature(s) then selected=id end end
 local current=selected and profiles[selected][1] or ('自定义 '..#list..' 项')
 local keys={}
 for _,row in ipairs(branch(picture,'增强') or {}) do
  local id=type(row.value)=='string' and row.value:match('^apply%-profile%s+([^; ]+)')
  if id and row.hint then keys[id]=row.hint end
 end
 keys.native='Ctrl+0'
 local function preset(id)
  if not installed[id] then return end
  local p=profiles[id]
  local technical=id~='native' and id or nil
  local label=technical and (p[1]..' · '..id) or p[1]
  return {title=label,display_name=p[1],glyph=p[3],active=not smart and id==selected,shader_note=technical and (id..'   ·   '..p[2]) or p[2],
   hint=keys[id],value={'script-message-to','uosc','cinema-shader-preset',id}}
 end
 local function fill(item,mirror)
  local first,other={},{}
  local function add(rows,id)
   local row=preset(id)
   if row then rows[#rows+1]=row end
  end
  first[1]={title='智能着色器',glyph='auto_awesome',shader_pick=true,active=smart,
   shader_note=smart and note or '识别画面类型，匹配分辨率与 HDR',
   shader_badge=smart and '自动' or '启用',value={'script-message-to','uosc','cinema-shader-mode','auto'},separator=true}
  for _,id in ipairs({'NNEDI3+','FSRCNNX+','Ani4K','native'}) do
   add(first,id)
  end
  for _,id in ipairs({'NNEDI3','FSRCNNX','ravu-zoom','SSIM','AnimeJaNai','Anime4K','AniSD'}) do add(other,id) end
  if #first>0 then first[#first].separator=true end
  if #other>0 then
   local hint='锐利、轻量与动画'
   for _,r in ipairs(other) do if r.active then hint='已选 '..r.display_name end end
   first[#first+1]={title='更多预设',glyph='tune',hint=hint,items=other,shader_page=true}
  end
  local controls=manual(raw,bypath)
  if #controls>0 then
   first[#first+1]={title='单项调节',glyph='build',hint=selected and '进阶组合' or current,items=controls,
    footnote='单项可以叠加，选择预设可重置组合'}
  else
   first[#first+1]={title='外部预设',glyph='layers',hint='未导入',
    value='show-text "当前使用 mpv 内置缩放。可按增强指南导入可信着色器。" 3500'}
  end
  item.items=first
  item.shader_page=true
  item.search_alias=mirror
  item.display_name='着色器与超分'
  item.hint=smart and '智能 · '..current or current
  item.shader_context=prefix..(smart and '智能 · '..current or '手动 · '..current)
  item.footnote='手动选择只对本片生效，下一部恢复智能选择'
 end
 return fill
end
return M

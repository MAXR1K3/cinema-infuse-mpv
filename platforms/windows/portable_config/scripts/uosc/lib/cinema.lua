-- Cinema glass. All dimensions below are OSD pixels. Never read or filter video frames.
local C = {}
local backdrop = require('lib/frost')
local min,max=math.min,math.max

local Dock=require('lib/dock')
C.geometry=Dock.geometry

-- Shadow, smoked glass, soft upper reflection and a bright bevel on the top edge.
-- Blur belongs exclusively to the small ASS vector shapes.
function C.panel(ass,x,y,b,r,corner,a,opacity)
    if a<=0 or b<=x or r<=y then return end
    local s=min(state.scale,(r-y)/32,(b-x)/16)
    corner=min(corner,(b-x)/2,(r-y)/2)
    if backdrop.collect(x,y,b,r,corner,a) then opacity=(opacity or .73)*.82 end
    local edge=max(.75,s*.75)
    ass:rect(x+2*s,y+3*s,b-2*s,r+4*s,{color='050303',radius=corner,opacity=.30*a,blur=6*s})
    ass:rect(x,y,b,r,{color='211C1A',radius=corner,opacity={primary=a*(opacity or .73),border=.205*a},
        border=edge,border_color='FFF9F3'})
    -- The clips share the same curved perimeter, including at fractional DPI.
    local function strip(top,bot,fill,alpha,stroke)
        ass:rect(x,y,b,r,{radius=corner,color=fill,border=stroke and edge or 0,border_color='FFFFFF',
            opacity={primary=alpha*a,border=stroke and .32*a or 0},
            clip=string.format('\\clip(%d,%d,%d,%d)',math.floor(x-3*s),math.floor(top),math.ceil(b+3*s),math.floor(bot))})
    end
    strip(y-3*s,y+s,'FFFFFF',.08,true)
    if r-y>54*s then
        local depth=math.min(34*s,(r-y)*.28)
        strip(y+s,y+depth*.28,'FFFFFF',.024,false)
        strip(y+depth*.28,y+depth*.64,'FFFFFF',.015,false)
        strip(y+depth*.64,y+depth,'FFFFFF',.008,false)
    end
    -- Diffuse the inner highlight without sampling the movie.
    ass:rect(x+3*s,y+2*s,b-3*s,r-3*s,{radius=math.max(corner-3*s,1),color='FFFFFF',blur=3*s,
        border=1.6*s,border_color='FFFFFF',opacity={primary=.025*a,border=.069*a}})
end

function C.rate_menu()
    local rows={}
    for _,rate in ipairs({.5,.75,1,1.1,1.25,1.5,1.75,2}) do
        local active=math.abs(state.speed-rate)<.001
        rows[#rows+1]={title=tostring(rate)..' ×',active=active,hint=rate==1 and '正常速度' or nil,
            value={'set','speed',tostring(rate)}}
    end
    open_command_menu({type='cinema-rate',title='播放速度',items=rows})
end

C.layout=Dock.layout

function C.rail(self,size)
    local g=C.geometry()
    local open=size>=12*g.s
    local left,right=0,display.width
    if open then left,right=g.left,g.right end
    local h=open and g.s*(self.pressed and 7 or self.proximity_raw<=0 and 6 or 4.5) or min(2,round(size))
    return {expanded=open,left=left,right=right,thickness=h,y=open and g.y-h/2 or display.height-h,
        playhead=left+(right-left)*clamp(0,state.time/state.duration,1)}
end

-- Build from the actual input.conf tree. Never maintain a second copy of profile commands.
function C.quality_menu()
    local items=get_menu_items()
    for _,part in ipairs({'画面','增强'}) do
        local found
        for _,entry in ipairs(items or {}) do
            if trim(entry.title or '')==part then found=entry.items;break end
        end
        if not found then return toggle_menu_with_items({mouse_nav=true}) end
        items=found
    end
    open_command_menu({type='cinema-quality',title='画质增强',search_submenus=true,items=C.quality_items(items)},{mouse_nav=true})
end

function C.quality_items(items)
    local groups={{title='SDR 补帧',items={}},{title='HDR 补帧',items={}},
        {title='超分辨率',items={}},{title='色彩与杜比视界',items={}},{title='播放状态',items={}}}
    local root,common={},{}
    local model=mp.command_native({'expand-path','~~/rife/sdr_trt_models/rife_4.26_mixed.onnx'})
    local height=mp.get_property_number('user-data/cinema/vulkan-height',0)
    local has_rife=height>0 or model and require('mp.utils').file_info(model)
    if not has_rife then
        root[1]={title='智能补帧',glyph='auto_awesome',hint='未安装模型',
            value='show-text "请按增强指南配置 VapourSynth、vs-mlrt 和 RIFE 模型" 3500'}
    end
    for _,entry in ipairs(items) do
        local title,cmd=entry.title or '',tostring(entry.value or '')
        local index=4
        if cmd:find('rife_selector activate auto',1,true) then index=0
        elseif cmd:find('rife_selector status',1,true) or cmd:find('rife_selector forget-series',1,true) or cmd:match('^show%-text') then index=5
        elseif cmd:find('hdr10-',1,true) or title:find('HDR RIFE',1,true) then index=2
        elseif cmd:find('rife_selector',1,true) or entry.items and title:find('SDR',1,true) then index=1
        elseif cmd:find('apply-profile',1,true) or cmd:find('glsl-shaders',1,true) then index=3 end
        if not has_rife and cmd:find('rife_selector',1,true) then
            -- Do not offer inactive model choices in a plain installation.
        elseif cmd:find('rife_selector off',1,true) and not title:find('HDR',1,true) then
            common[#common+1]={title='关闭补帧',value=entry.value,hint=entry.hint}
        elseif index==0 then
            -- Refresh each time. input.conf entries are shared with the main menu.
            local status=mp.get_property_native('user-data/cinema/rife-status') or '关闭'
            root[#root+1]={title=title,value=entry.value,hint=status}
        else
            local row=groups[index].items
            row[#row+1]=entry
        end
    end
    for _,group in ipairs(groups) do if #group.items>0 then root[#root+1]=group end end
    for _,item in ipairs(common) do root[#root+1]=item end
    local info={}
    local function add(label,value)
        if value and value~='' and value~='no' then
            info[#info+1]={title=label,hint=value,selectable=false}
        end
    end
    local function fps(key)
        local n=mp.get_property_number(key)
        if n and n>0 then return string.format('%.3f fps',n) end
    end
    local width,height=mp.get_property_number('width'),mp.get_property_number('height')
    if width and height then add('源分辨率',width..' × '..height) end
    add('视频编码',(mp.get_property('video-format') or ''):upper())
    if height>0 then add('补帧后端','Vulkan · '..height..'p 上限') end
    add('当前补帧',has_rife and mp.get_property_native('user-data/cinema/rife-status','关闭') or '未安装模型')
    add('硬件解码',mp.get_property('hwdec-current'))
    add('源帧率',fps('container-fps'))
    add('滤镜输出',fps('estimated-vf-fps'))
    add('色彩原色',mp.get_property('video-params/primaries'))
    add('传递函数',mp.get_property('video-params/gamma'))
    local dropped,skipped=mp.get_property_number('frame-drop-count'),mp.get_property_number('decoder-frame-drop-count')
    if dropped and skipped then add('掉帧 · 渲染 / 解码',dropped..' / '..skipped) end
    if #info>0 then root[#root+1]={title='视频信息',items=info} end
    root[#root+1]={title='实时毛玻璃',hint=backdrop.status(),value={'script-message-to','uosc','toggle-glass'}}
    return root
end


return C

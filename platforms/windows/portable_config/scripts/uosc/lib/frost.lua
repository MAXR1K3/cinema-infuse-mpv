-- Only composited SDR video may contribute to the backdrop. Do not read back frames.
local F={}
local path=mp.get_script_directory()..'/lib/cinema-frost.glsl'
local config={enabled=true}
require('mp.options').read_options(config,'cinema-glass')
local available,active,blocked,ready=false,false,false,false
local reason,signature,boxes='等待视频',nil,{}
local owned={}
local function notify()
    mp.set_property_native('user-data/cinema/glass',{enabled=config.enabled,active=active,reason=reason})
end
local function reset()
    if not active and not next(owned) then return end
    local chain=mp.get_property_native('glsl-shaders',{})
    local changed=false
    for i=#chain,1,-1 do
        if chain[i]==path then table.remove(chain,i); changed=true end
    end
    if changed then mp.set_property_native('glsl-shaders',chain) end
    local opts=mp.get_property_native('glsl-shader-opts',{})
    local modified=false
    for name,value in pairs(owned) do
        if opts[name]==value then opts[name]=nil; modified=true end
    end
    if modified then mp.set_property_native('glsl-shader-opts',opts) end
    owned,active,signature={},false,nil
    notify()
end
local function policy()
    if not config.enabled then return '已关闭' end
    if blocked then return '性能保护' end
    if not ready or mp.get_property('current-vo')~='gpu-next' then return '等待视频' end
    if mp.get_property_native('interpolation') or #(mp.get_property_native('vf',{}))>0 then return '补帧或滤镜保护' end
    local src=mp.get_property_native('video-dec-params',{})
    local out=mp.get_property_native('video-params',{})
    local transfer={['bt.1886']=true,srgb=true,['gamma2.2']=true,['gamma2.4']=true,['gamma2.8']=true,['bt.709']=true}
    for _,v in ipairs({src,out}) do
        if not v.w or not v.h or v.rotate and v.rotate~=0 then return '视频参数保护' end
        if v.primaries=='bt.2020' or v.colormatrix=='dolbyvision'
            or (v['sig-peak'] or 0)>1.05 or (v['max-luma'] or 0)>203 or v['dovi-profile']
            or (v.gamma~='auto' and not transfer[v.gamma]) then return 'HDR / DV 保护' end
    end
    if not transfer[out.gamma] or mp.get_property_number('container-fps',0)>60.01 then return '视频参数保护' end
    return '自动'
end
local function check()
    local next_reason=policy()
    local changed=next_reason~=reason
    reason,available=next_reason,next_reason=='自动'
    if not available then reset() end
    if changed then notify(); if request_render then request_render() end end
end
local function stop()
    ready,blocked=false,false
    check()
end
mp.register_event('start-file',stop)
mp.register_event('end-file',stop)
mp.register_event('shutdown',reset)
mp.register_event('playback-restart',function() ready=true;check() end)
for _,prop in ipairs({'video-dec-params','video-params','current-vo','vf','interpolation','container-fps'}) do
    mp.observe_property(prop,'native',check)
end
for _,prop in ipairs({'frame-drop-count','decoder-frame-drop-count'}) do
    local last
    mp.observe_property(prop,'number',function(_,n)
        if active and last and n and n>last and not mp.get_property_native('seeking') then blocked=true;check() end
        last=n
    end)
end
mp.observe_property('glsl-shaders','native',function(_,chain)
    if not active then return end
    for _,entry in ipairs(chain or {}) do if entry==path then return end end
    -- A profile or the user's "clear shaders" action takes priority for this file.
    blocked=true
    check()
end)
mp.register_script_message('toggle-glass',function()
    config.enabled=not config.enabled
    check()
    mp.osd_message('实时毛玻璃 · '..reason,1.3)
end)
function F.status()return reason end
function F.begin() boxes={} end
function F.collect(x,y,b,r,corner,a)
    if not available or a<.55 or b-x<38 or r-y<28 or #boxes>=3 then return false end
    boxes[#boxes+1]={x,y,b,r,corner}
    return true
end
function F.finish()
    if not available or #boxes==0 or state.is_idle then reset();return end
    local dim=mp.get_property_native('osd-dimensions')
    if not dim or dim.w~=display.width or dim.h~=display.height or dim.ml<0 or dim.mt<0 or dim.mr<0 or dim.mb<0 then reset(); return end
    local values={}
    for i=1,3 do
        local box=boxes[i]
        local x,y,w,h,r=0,0,0,0,0
        if box then
            w,h=(box[3]-box[1])*.5,(box[4]-box[2])*.5
            x,y,r=box[1]+w-dim.ml,box[2]+h-dim.mt,box[5]
        end
        for _,n in ipairs({x,y,w,h,r}) do values[#values+1]=math.floor(n+.5) end
    end
    local key=table.concat(values,',')
    if signature==key then return end
    local opts=mp.get_property_native('glsl-shader-opts',{})
    local fields={'x','y','w','h','r'}
    for i,n in ipairs(values) do
        local name='cinema-frost/cf'..math.floor((i-1)/5)..fields[(i-1)%5+1]
        opts[name]=tostring(n)
        owned[name]=opts[name]
    end
    if not mp.set_property_native('glsl-shader-opts',opts) then blocked=true;check();return end
    if not active then
        local chain=mp.get_property_native('glsl-shaders',{})
        chain[#chain+1]=path
        if not mp.set_property_native('glsl-shaders',chain) then blocked=true;check();return end
        active=true
        notify()
    end
    signature=key
end
return F

-- Cinema RIFE, TensorRT / ncnn Vulkan. A preference is not a filter: check each file anew.
local mp=require 'mp'
local utils=require 'mp.utils'
local vulkan_dir=mp.command_native({'expand-path','~~/rife/vulkan'})
local function vulkan_settings()
    local f=io.open(utils.join_path(vulkan_dir,'runtime.json'),'rb')
    if not f then return end
    local text=f:read(4096);f:close()
    local cfg=text and utils.parse_json(text)
    if type(cfg)~='table' or cfg.backend~='vulkan' or type(cfg.ai_fps)~='number'
        or type(cfg.height)~='number' or not ({[540]=true,[720]=true,[1080]=true,[1440]=true})[cfg.height] then return end
    return cfg
end
local vk=vulkan_settings()
local function vulkan_ready()
    if not vk then return false end
    for _,file in ipairs({'interpolate.vpy','vulkan_path.py','runtime.json'}) do
        if not utils.file_info(utils.join_path(vulkan_dir,file)) then return false end
    end
    for _,suffix in ipairs({'4.25','4.26','4.26-large'}) do
        local path=utils.join_path(vulkan_dir,'models/rife-v'..suffix..'_ensembleFalse/')
        for _,name in ipairs({'flownet.param','flownet.bin'}) do
            local info=utils.file_info(utils.join_path(path,name))
            if not info or not info.is_file or info.size<=0 then return false end
        end
    end
    return true
end
if vulkan_ready() then mp.set_property_number('user-data/cinema/vulkan-height',vk.height) end
local models={
    ['4.25']={'rife_425.vpy','SDR · 4.25'},
    ['4.26']={'rife_426.vpy','SDR · 4.26'},
    ['4.26.heavy']={'rife_426h.vpy','SDR · 4.26 Heavy'},
    ['hdr10-balanced']={'rife_hdr10_425_balanced.vpy','HDR 1080p · 4.25',true},
    ['hdr10-quality']={'rife_hdr10_425_quality.vpy','HDR 1152p · 4.25',true},
    ['hdr10-ultra']={'rife_hdr10_426_ultra.vpy','HDR 1440p · 4.26',true},
    ['hdr10-heavy']={'rife_hdr10_426_heavy.vpy','HDR 1440p · 4.26 Heavy',true},
}
local fallback={
    ['4.26.heavy']='4.26',['4.26']='4.25',
    ['hdr10-heavy']='hdr10-ultra',['hdr10-ultra']='hdr10-balanced',
    ['hdr10-quality']='hdr10-balanced',
}
local selected='auto'
local loaded,active,automatic,pending,restore,manual,season,source
local generation,serial=0,0
local profile,compat
local monitor
local target,retried,last_event,notice_until=nil,false,nil,0
local resume_timer
local speed_hold,stable_speed
local pref_epoch=0
local telemetry={}
local now=mp.get_time
local function number(key) return mp.get_property_number(key,0) or 0 end
local function bool(key) return mp.get_property_bool(key,false)==true end
local function cancel()
    serial=serial+1
    if pending then pending:kill();pending=nil end
end
local function later(wait,callback)
    cancel()
    local id,file=serial,generation
    pending=mp.add_timeout(wait,function()
        if id~=serial or file~=generation or not loaded then return end
        pending=nil
        callback()
    end)
end
local function valid(name) return name=='auto' or models[name]~=nil end
local folder=mp.command_native({'expand-path','~~/rife/preferences'})
local function pref_path()
    if not season or #season~=64 or not season:match('^%x+$') then return end
    return utils.join_path(folder,season..'.txt')
end
local function read_mode()
    local path=pref_path()
    local f=path and io.open(path,'rb')
    if not f then return end
    local mode=f:read(48);f:close()
    if valid(mode) then return mode end
end
local function save_mode(name)
    local path=pref_path()
    if not path then return false end
    local f=io.open(path,'wb')
    if not f then mp.msg.warn('Cannot write season RIFE preference');return false end
    local result=f:write(name);f:close()
    return result~=nil
end
local function publish(text)
    mp.set_property('user-data/cinema/rife-status',text)
end
local function say(text,seconds)
    mp.osd_message(text,seconds or 3)
    mp.msg.info((text:gsub('\n',' / ')))
end
local function model_label(mode)
    if not mode then return '原生播放' end
    local name=models[mode][2]
    if models[mode][3] and mode~='hdr10-quality' and source and source.w<=1920 and source.h<=1080 then
        name=name:gsub('1440p','1080p')
    end
    if vk then name=name:gsub('(%d+)p',function(h) return math.min(tonumber(h),vk.height)..'p' end) end
    return name
end
local function label()
    if not active then return '关闭' end
    return (automatic and '智能 · ' or '')..model_label(active)
end
local function event(text)
    last_event=text
    notice_until=text and now()+5 or 0
    mp.set_property('user-data/cinema/rife-event',text or '')
end
local function crop(hold)
    mp.commandv('script-message-to','dynamic_crop',hold and 'hold-for-rife' or 'release-for-rife')
end
-- Stop the audio clock while the graph is being constructed. Do not unpause a
-- user pause or transfer a stale timer to another file.
local function release_clock()
    if not resume_timer then return end
    resume_timer:kill();resume_timer=nil
    if bool('pause') then mp.set_property_native('pause',false) end
end
local function hold_clock()
    if bool('pause') and not resume_timer then return end
    if resume_timer then resume_timer:kill() end
    mp.set_property_native('pause',true)
    resume_timer=mp.add_timeout(.32,release_clock)
end
-- One control file per mpv PID. Commands are fixed bytes, never filenames or code.
-- Only this Windows mpv process and its own VSScript share the mapping.
local slots={['hdr10-ultra']='U',['hdr10-heavy']='H',['hdr10-balanced']='B',
    ['hdr10-quality']='Q',['4.25']='a',['4.26']='b',['4.26.heavy']='c'}
local pool,watch,own_path
local function stop_watch()
    if watch then watch:kill();watch=nil end
end
local function clear_pool()
    stop_watch()
    pool=nil
    mp.set_property('user-data/cinema/rife-fast','')
    mp.set_property('user-data/cinema/rife-ready','')
    mp.set_property('user-data/cinema/rife-current','')
end
local function release_pool()
    clear_pool()
    if own_path and os.remove(own_path) then own_path=nil end
end
local function read_slot()
    if not pool then return end
    local f=io.open(pool.path,'rb')
    if not f then return end
    local value=f:read(32)
    f:close()
    if value and #value==32 and value:sub(10,17)==pool.token then return value end
end
local function prepare_pool(name)
    local pid=number('pid')
    if pid<=0 or not source or source.dv or not slots[name] then return end
    local directory=mp.command_native({'expand-path','~~/rife'})
    local path=utils.join_path(directory,'.cinema-pool-'..pid..'.bin')
    local script=utils.join_path(directory,'cinema_pool.vpy')
    if not utils.file_info(script) then return end
    local exists=utils.file_info(path)
    if exists and own_path~=path then
        local f=io.open(path,'rb')
        local stale=f and f:read(33)
        if f then f:close() end
        if not stale or #stale~=32 or stale:sub(18)~='cinema-pool-151' then return end
    end
    local token=string.format('%08x',math.floor(now()*1000000+generation)%4294967296)
    local q=(source.w==3840 and source.h==2160 and source.range=='limited') and 'Q' or 'L'
    local file=io.open(path,exists and 'r+b' or 'wb')
    if not file then return end
    local state=source.rate*2*number('speed')>64 and 'F' or 'S'
    local ok=file:write(slots[name]..'.......'..state..token..'cinema-pool-151')
    local closed=file:close()
    if not ok or not closed then return end
    own_path=path
    pool={path=path,token=token,requested=name}
    if not read_slot() then release_pool();return end
    return slots[name]..q..token
end
local function request_slot(name)
    local k=slots[name]
    if not pool or not k or not active then return false end
    local state=read_slot()
    if not state or not state:sub(3,6):find(k,1,true) then return false end
    local owned=false
    for _,v in ipairs(mp.get_property_native('vf',{})) do
        if v.label=='rife' and v.enabled~=false and v.params and
            (v.params.file or ''):match('cinema_pool%.vpy$') and
            (v.params['user-data'] or ''):sub(3)==pool.token then owned=true end
    end
    if not owned then return false end
    local f=io.open(pool.path,'r+b')
    if not f then return false end
    local ok=f:write(k..'.')
    if not f:close() or not ok then return false end
    pool.requested=name
    return true
end
mp.register_event('shutdown',release_pool)

-- Replace our labels in one update. No extra exact seeks, no vf clr.
local function set_graph(name,strip,standalone)
    clear_pool()
    local current=mp.get_property_native('vf',{})
    local chain={}
    local had=false
    for _,v in ipairs(current) do
        if v.label=='rife' or v.label=='dvtest' then had=true
        else
            -- hold-for-rife is asynchronous. Do not copy the previously
            -- running detector back into the list during the same update.
            if name and v.label=='dynamic_crop-cropdetect' then v.enabled=false end
            chain[#chain+1]=v
        end
    end
    if name then
        if strip then chain[#chain+1]={name='format',label='dvtest',params={dolbyvision='no'}} end
        local model=models[name]
        local info
        -- Rebuild a warm pool even if this branch was not initially cached.
        -- Explicit ACK failures still fall back to the original graph once.
        if not vk and not standalone then info=prepare_pool(name) end
        local wide=info or name~='hdr10-quality'
        chain[#chain+1]={name='vapoursynth',label='rife',params={
            file='~~/rife/'..(vk and 'vulkan/interpolate.vpy' or info and 'cinema_pool.vpy' or model[1]),
            ['user-data']=vk and name or info,['buffered-frames']=wide and '6' or '4',
            ['concurrent-frames']=wide and '4' or '2'}}
    elseif not had then return true end
    if loaded then hold_clock() end
    local ok,err=mp.set_property_native('vf',chain)
    if not ok then mp.msg.warn('RIFE filter update failed: '..tostring(err)) end
    if not name or not ok then release_pool() end
    return ok
end
local function attached()
    for _,v in ipairs(mp.get_property_native('vf',{})) do
        if v.label=='rife' and v.enabled~=false then return true end
    end
    return false
end
local function disable(reason)
    cancel()
    speed_hold,stable_speed=nil,nil
    monitor=nil
    if active or attached() then set_graph(nil) end
    active,automatic=nil,false
    crop(false);publish('关闭')
    if reason then say(reason,4) end
end
local function inspect()
    local p=mp.get_property_native('video-params') or {}
    if not p.w or not p.h or not p.gamma or number('container-fps')<=0 then return end
    local count=0
    for _,track in ipairs(mp.get_property_native('track-list',{}) or {}) do
        if track.type=='video' and not track.albumart and not track.image then count=count+1 end
    end
    return {w=p.w,h=p.h,gamma=p.gamma,matrix=p.colormatrix,prim=p.primaries,
        track=mp.get_property_native('vid'),multi=count>1,
        range=p.colorlevels,rate=number('container-fps'),dv=p.colormatrix=='dolbyvision' or profile~=nil,
        compatibility=compat,profile=profile}
end
-- Do not infer a compatible base layer from PQ alone. Auto always keeps DV native.
local function choose(mode,s)
    if not s then return nil,'视频参数尚未就绪' end
    if s.w>7000 or s.h>3000 then return nil,'超出 4K 补帧范围，保留原始播放' end
    if s.gamma=='hlg' then return nil,'HLG 保留原生播放' end
    if vk and s.dv then return nil,'Vulkan 保留原生杜比视界' end
    if vk and (s.rate>31 or s.rate<10 or s.rate*2*number('speed')>62) then
        return nil,'当前帧率或倍速不适合 Vulkan 2×，保留原始播放'
    end
    local hdr=s.gamma=='pq'
    if s.dv then
        if mode=='auto' then return nil,'智能模式保留原生杜比视界' end
        if not hdr or s.multi or s.compatibility~=1 or s.profile==5 then
            return nil,'无法确认 HDR10 兼容底层，保留原生杜比视界'
        end
    end
    if hdr and (s.prim~='bt.2020' or (not s.dv and s.matrix~='bt.2020-ncl')) then
        return nil,'非标准 BT.2020/PQ 输入，保留原生播放'
    end
    if mode=='auto' then
        if s.rate>31 or s.rate<10 or s.rate*2*number('speed')>62 then
            return nil,'当前帧率或倍速不适合实时 2×，保留原始播放'
        end
        if vk and vk.ai_fps<s.rate*number('speed')*1.2 then
            return nil,'Vulkan 实测速度不足，保留原始播放'
        end
        if hdr then return s.rate>26 and 'hdr10-balanced' or 'hdr10-ultra' end
        return '4.26'
    end
    if not models[mode] then return nil,'未知模式' end
    if (models[mode][3]==true)~=hdr then return nil,'补帧模式与片源不匹配，保留原生播放' end
    if not vk and mode=='hdr10-quality' and (s.range~='limited' or s.w~=3840 or s.h~=2160) then
        -- Legacy FP32 uses a different static engine for every geometry.
        return nil,'1152p 旧版适用于 3840×2160 限幅 PQ，请选智能或极致'
    end
    return mode
end
-- Cinema 1.5: count render losses against expected 2x frames, never lifetime drops.
-- Elapsed time, not the number of timer ticks, determines each denominator.
local function clear_window(m)
    m.window,m.seconds,m.expected,m.lost,m.peak={},0,0,0,0
    m.severe,m.desync,m.stalled=0,0,0
    m.stable,m.stableFrames,m.stableLoss=0,0,0
    m.speed=number('speed')
end
local function stats(m)
    if m.seconds<=0 then return '等待有效样本' end
    return string.format('近 %.1f 秒  ·  掉帧 %.1f%%（%d 帧）  ·  A/V 峰值 %.0f ms',
        m.seconds,100*m.lost/math.max(1,m.expected),m.lost,1000*m.peak)
end
local function sample(m,elapsed,expected,lost,sync,slow)
    local w=m.window
    local entry={time=elapsed,expected=expected,lost=lost,sync=sync,slow=slow}
    w[#w+1]=entry
    m.seconds=m.seconds+elapsed
    while #w>1 and m.seconds-w[1].time>=9.95 do
        m.seconds=m.seconds-table.remove(w,1).time
    end
    local hits,recent,lagging,recentLag=0,0,0,0
    m.peak,m.expected,m.lost=0,0,0
    for i,b in ipairs(w) do
        m.peak=math.max(m.peak,b.sync)
        m.expected=m.expected+b.expected
        m.lost=m.lost+b.lost
        if b.lost>0 then
            hits=hits+1
            if i>#w-4 then recent=recent+1 end
        end
        if b.sync>.065 or b.slow then
            lagging=lagging+1
            if i>#w-4 then recentLag=recentLag+1 end
        end
    end
    -- Either mode must be able to escape sustained severe overload immediately.
    m.severe=lost>=expected*.15 and m.severe+1 or 0
    m.desync=sync>.10 and m.desync+1 or 0
    m.stalled=slow and m.stalled+1 or 0
    if m.severe>=3 then return '连续 3 次采样掉帧率均达 15%' end
    if m.desync>=4 then return '音画偏差持续超过 100 ms' end
    if m.stalled>=4 then return '播放进度持续低于目标的 72%' end
    -- Manual quality (including Heavy) holds through ordinary render jitter.
    if not automatic or m.seconds<9.95 then return end
    if m.lost>=.03*m.expected and hits>=8 and recent>=2 then return '持续掉帧' end
    if lagging>=12 and recentLag>=3 then return '音画或进度持续异常' end
end
local function baseline(m)
    m.drop=number('frame-drop-count')
    m.dec=number('decoder-frame-drop-count')
    m.wall=now()
    m.pos=number('time-pos')
    m.good,m.rateErrors,m.unchanged=0,0,0
    clear_window(m)
end
-- Byte 9 is independent of model selection. Never replace the VF on a speed
-- gesture, nor interpret native-speed frames as a model ACK.
local function sync_transport(seeking)
    if not pool or not active or not source or not loaded then return end
    local fast=source.rate*2*number('speed')>64
    local state=fast and 'F' or (seeking==true or seeking==nil and bool('seeking')) and 'S' or '.'
    if pool.transport=='F' and state=='.' then
        if not pool.untilTime then
            pool.untilTime=now()+.135
            local current=pool
            mp.add_timeout(.14,function() if current==pool then sync_transport() end end)
        end
        if now()<pool.untilTime then return end
    else pool.untilTime=nil end
    if pool.transport==state then return end
    if not read_slot() then return end
    local f=io.open(pool.path,'r+b')
    if not f then return end
    local ok=f:seek('set',8) and f:write(state)
    if not f:close() or not ok then return end
    local prev=pool.transport
    pool.transport=state
    if monitor then baseline(monitor);monitor.after=now()+1.4 end
    if state=='F' then
        mp.set_property('user-data/cinema/rife-fast','yes')
        publish('倍速 · 原帧播放 · 保留 '..model_label(active))
    elseif prev=='F' then
        mp.set_property('user-data/cinema/rife-fast','')
        publish(label()..(monitor and not monitor.verified and ' · 检测中' or ''))
    end
end
mp.observe_property('speed','number',function() sync_transport() end)



local start
local function await_output(name,hot,undo)
    if not pool then return end
    stop_watch()
    local since=now()
    local waited,last,idling=0,since,true
    local expected=pool
    local function confirm()
        watch=nil
        if not loaded or expected~=pool or active~=name then return end
        local state=read_slot()
        if state and state:sub(2,2)==slots[name] and state:sub(1,1)==slots[name] then
            local modes=state:sub(3,6):gsub('%.','')
            pool.confirmed=name
            pool.ready=modes
            monitor.confirmed=true
            mp.set_property('user-data/cinema/rife-ready',modes)
            mp.set_property('user-data/cinema/rife-current',name)
            mp.msg.info(string.format('Cinema %s %s confirmed in %.1f ms, ready=%s',
                hot and 'switch' or 'start',name,(now()-since)*1000,modes))
            return
        end
        local idle=bool('pause') or bool('paused-for-cache') or bool('seeking') or bool('eof-reached')
        local t=now()
        if pool and pool.transport and pool.transport~='.' then idle=true end
        if not idle and not idling then waited=waited+math.min(.25,t-last) end
        idling,last=idle,t
        local delay=idle and .25 or hot and .016 or .08
        if waited>(hot and 1.6 or 8) then
            -- A repeated click may resolve to the same branch. Retain the
            -- timer until that request either supersedes us or settles.
            if pending then watch=mp.add_timeout(.08,confirm);return end
            if attached() then
                if undo then
                    local msg='未确认升档，保留原补帧档位'
                    if start(undo,automatic,msg,true) then event(msg);return end
                    -- Never cold-load an experimental higher tier mid-episode.
                    name=undo
                    active=name
                    monitor.verified=false
                    event(msg)
                end
                -- No acknowledgment on a running stream. Revert to the exact
                -- original single-model graph. Never loop on a cold failure.
                mp.msg.warn('Cinema switch not acknowledged; using standalone '..name)
                clear_pool()
                if not set_graph(name,source.dv,true) then disable('切换失败，已恢复原生播放')
                elseif monitor then
                    monitor.confirmed=true
                    baseline(monitor);monitor.after=now()+1.4
                    publish(label()..' · 检测中')
                end
            end
            return
        end
        watch=mp.add_timeout(delay,confirm)
    end
    watch=mp.add_timeout(hot and .016 or .08,confirm)
end

start=function(name,smart,reason,hot_only,undo)
    local first=not active
    if first then crop(true) end
    local hot=not first and not source.dv and request_slot(name)
    if hot_only and not hot then return false end
    if not hot and not set_graph(name,source.dv) then
        disable('加载补帧失败，已恢复原生播放')
        return false
    end
    active,automatic=name,smart
    local m={after=now()+1.4,verified=false,confirmed=not pool}
    baseline(m)
    monitor=m
    if not hot then sync_transport(true) end
    await_output(name,hot,undo)
    publish(label()..' · 检测中')
    if reason and reason==last_event then say(reason,5);return true end
    say((reason and reason..'\n' or '')..label()..' · 正在检测'..(source.dv and '\n使用 HDR10 兼容底层，无 DV 动态元数据' or ''),3)
    return true
end
-- A temporary fallback must never become the user's saved choice.
local function step_down(reason)
    if not active or not monitor then return end
    cancel()
    local next_name=fallback[active]
    local remember=monitor.save
    local summary=model_label(active)..' → '..model_label(next_name)
    local heading='补帧保护 · '..reason..'\n'..stats(monitor)..'\n'..summary
    local note=not next_name and '本集改用原生播放' or retried and '本集不再自动升档' or '本次临时降档'
    event(heading..' · '..note)
    if not next_name then
        disable(last_event)
    elseif start(next_name,automatic,last_event) and remember then
        monitor.save=remember
    end
end
local function following_episode()
    return season and number('playlist-pos')+1<number('playlist-count')
end
local function can_recover()
    return active and target and active~=target and not retried
end
local function ready_for_retry()
    return pool and pool.confirmed==active and not watch and pool.ready and
        slots[target] and pool.ready:find(slots[target],1,true)~=nil
end
local function try_upgrade(m,elapsed,expected,lost,sync,ratio,slow)
    if not can_recover() then return end
    if slow or sync>=.030 or ratio<1.85 or ratio>2.15 or lost>=.15*expected then
        m.stable,m.stableFrames,m.stableLoss=0,0,0
        return
    end
    m.stable=m.stable+elapsed
    m.stableFrames=m.stableFrames+expected
    m.stableLoss=m.stableLoss+lost
    if m.stable<90 then return end
    if m.stableLoss>=m.stableFrames*.002 then
        m.stable,m.stableFrames,m.stableLoss=0,0,0
        return
    end
    -- In a queue allow a warm retry, never rebuild the graph to probe a
    -- higher tier. Avoid the credits and unknown remaining durations.
    local queued=following_episode()
    if queued and not ready_for_retry() or number('duration')-number('time-pos')<=45 then return end
    if not m.verified or number('speed')>1.01 or bool('paused-for-cache') or bool('seeking')
        or mp.get_property_native('user-data/uosc/menu/type') then return end
    local next_name=choose(automatic and 'auto' or target,source)
    if not next_name or next_name~=target then return end
    local remember=m.save
    local msg='连续稳定 90 秒 · 尝试恢复画质\n'..model_label(active)..' → '..model_label(target)
    if start(target,automatic,msg,queued,queued and active or nil) then
        retried=true
        event(msg)
        monitor.save=remember
    end
end
-- Rate protection is temporary. Preserve a downgraded model and its
-- one-shot retry budget, without persisting an automatic fallback.
local function suspend_for_speed(save)
    local held={name=active,target=target,attempted=retried,save=save,track=source.track,
        duration=number('duration')}
    disable('倍速过高，智能补帧暂挂 · 降低倍速后自动恢复')
    speed_hold=held
    publish('智能补帧 · 倍速暂挂')
end
local function resume_after_speed()
    local held=speed_hold
    if not held or not loaded or active then return end
    if pending or bool('pause') or bool('seeking') or bool('paused-for-cache') or bool('eof-reached')
        or number('speed')<=0 or number('speed')*number('container-fps')*2>62 then
        stable_speed=nil
        return
    end
    stable_speed=stable_speed or now()
    if now()-stable_speed<1.5 then return end
    local current=inspect()
    if not current then return end
    local pick=choose('auto',current)
    speed_hold,stable_speed=nil,nil
    if not pick or current.track~=held.track or current.dv then publish('关闭');return end
    -- Some demuxers report the latest packet as the total duration, even
    -- when seekable. Only suppress a restart at the end of a fixed timeline.
    local length=number('duration')
    if held.duration>0 and math.abs(held.duration-length)<.1 and length-number('time-pos')<5 then
        publish('关闭');return
    end
    source=current
    local resume=held.target==pick and held.name or pick
    target,retried=pick,held.target==pick and held.attempted or false
    if start(resume,true,'倍速恢复，重新启用智能补帧') then monitor.save=held.save end
end
local function apply(mode,remember,restored)
    if not loaded then return end
    local ready=mp.command_native({'expand-path','~~/rife/sdr_trt_models/rife_4.26_mixed.onnx'})
    if vk and not vulkan_ready() then
        say('Vulkan 组件不完整，请重新运行自动配置')
        return
    elseif not vk and not utils.file_info(ready) then
        say('请先安装 VapourSynth、vs-mlrt 和 RIFE 模型，参见 Windows 说明')
        return
    end
    source=source or inspect()
    -- Never authorize a BL-only conversion on another DV file implicitly.
    if restored and source and (source.dv or source.rate>31 or source.rate<10) then mode='auto' end
    local name,problem=choose(mode,source)
    if not name then
        if restored and source and not source.dv and mode~='auto' then
            mode='auto';name,problem=choose(mode,source)
        end
        if not name then
            if active and mode~='auto' then
                say(problem:gsub('，保留原生播放','')..'\n保留当前 '..label(),4)
                return
            end
            if active then disable(problem) else say(problem,4) end
            publish(source and source.dv and '保留原生 DV' or '关闭')
            return
        end
    end
    target,retried=name,false
    event(nil)
    if name~=active then
        if not start(name,mode=='auto',restored and '已恢复本季设置' or nil) then return end
    else
        automatic=mode=='auto'
        publish(label()..(monitor and not monitor.verified and ' · 检测中' or ''))
        if monitor then baseline(monitor);monitor.save=nil end
    end
    selected=mode
    if remember and season and monitor then
        if monitor.verified then save_mode(mode) else monitor.save=mode end
    end
end
local function request(mode)
    if not valid(mode) then return end
    local epoch=pref_epoch
    speed_hold,stable_speed=nil,nil
    manual=true;restore=nil
    if not loaded then selected=mode;say('请先打开视频');return end
    -- On network streams file-loaded may precede the first decoded video frame.
    -- Coalesce clicks and only attach after the decoder has provided its tags.
    local deadline=now()+15
    local warm_deadline=now()+1.5
    local function when_ready()
        if pool and active then
            local state=read_slot()
            -- A seek can temporarily clear the list of loaded branches.
            -- Leave the current graph alone until its first model is ready.
            if bool('seeking') or (now()<warm_deadline and (not state or state:sub(3,3)=='.')) then
                if now()<deadline then later(.10,when_ready);return end
                if bool('seeking') then say('定位仍未完成，已保留当前补帧档位',3);return end
            end
        end
        if not source and (not inspect() or bool('seeking') or bool('paused-for-cache')) and now()<deadline then
            publish('等候视频参数')
            later(.35,when_ready)
            return
        end
        apply(mode,epoch==pref_epoch,false)
    end
    later(pool and active and .055 or .32,when_ready)
end
local function off()
    manual=true;restore=nil
    target=nil;event(nil)
    disable('RIFE 已关闭')
    save_mode('off')
end
local function media_tag(p)
    if not p then return '未知' end
    if p.dv or p.colormatrix=='dolbyvision' then
        return p.profile and 'DV P'..p.profile or 'Dolby Vision'
    end
    if p.gamma=='pq' then return 'HDR · PQ' end
    if p.gamma=='hlg' then return 'HDR · HLG' end
    return p.gamma and p.gamma~='auto' and 'SDR' or '未知'
end
local function status()
    local m=monitor
    local title=pool and pool.transport=='F' and '倍速 · 原帧播放 · 保留 '..model_label(active) or speed_hold and '智能 · 倍速暂挂' or label()
    if not active and not speed_hold then title=title..' · 已选 '..(models[selected] and models[selected][2] or '智能') end
    local input=source or inspect() or mp.get_property_native('video-params',{})
    local output=mp.get_property_native('video-out-params',{})
    local function stream(p,rate)
        local size=p.w and p.h and (p.w..'×'..p.h..' ') or ''
        local fps=number(rate)
        return size..media_tag(p)..(fps>0 and string.format(' %.3f fps',fps) or '')
    end
    local hz=number('display-fps')
    local detail='源 '..stream(input,'container-fps')..'\n→ VF '..stream(output,'estimated-vf-fps')
        ..(hz>0 and string.format(' · 屏幕 %.2f Hz',hz) or '')
    if vk then detail=detail..'\nVulkan · '..vk.height..'p 上限 · '..vk.ai_fps..' AI fps' end
    local av=mp.get_property_number('avsync')
    detail=detail..string.format('\n渲染掉帧 %d · 解码掉帧 %d · A/V %s',number('frame-drop-count'),
        number('decoder-frame-drop-count'),av and string.format('%+.1f ms',1000*av) or '—')
    local buffer=mp.get_property_number('demuxer-cache-duration')
    local players=tonumber((mp.get_property_native('user-data/cinema/active-players',0)))
    local memory=tonumber((mp.get_property_native('user-data/cinema/vram-free-mib',-1)))
    detail=detail..'\n'..(bool('demuxer-via-network') and '网络流 · ' or '')
        ..'缓存 '..(buffer and buffer>=0 and string.format('%.1f 秒',buffer) or '—')
        ..(players and players>0 and string.format(' · %d 路播放',players) or '')
        ..(memory and memory>=0 and string.format(' · 空闲显存 %.1f GiB',memory/1024) or '')
    local notes={}
    local function recent(key)
        return telemetry[key] and now()-telemetry[key]<8
    end
    if bool('paused-for-cache') then notes[#notes+1]='正在缓冲'
    elseif recent('cache') then notes[#notes+1]='近期缓冲' end
    if bool('seeking') then notes[#notes+1]='正在定位' end
    if recent('screen') then notes[#notes+1]='显示参数变化' end
    if recent('decode') then notes[#notes+1]='解码丢帧' end
    if recent('render') then notes[#notes+1]='渲染丢帧' end
    if #notes>0 then detail=detail..'\n'..table.concat(notes,' · ') end
    if m then
        if pool then
            detail=detail..(m.confirmed and '\n模型已出帧' or '\n等待新档出帧')
            if not m.confirmed and pool.confirmed then detail=detail..' · 上次 '..model_label(pool.confirmed) end
            if pool.ready and #pool.ready>1 then detail=detail..' · 快速切换 '..#pool.ready..' 档' end
        else
            detail=detail..'\n独立模型'
        end
        detail=detail..(m.verified and ' · 已验证 2×' or ' · 检测中')
        if source.dv then detail=detail..' · 仅 HDR10 底层' end
        detail=detail..'\n'..stats(m)
        if can_recover() then
            local wait=following_episode() and not ready_for_retry() and '下一集重新评估' or number('duration')-number('time-pos')<=45
                and '临近片尾或时长未知' or string.format('稳定观察 %.0f / 90 秒',math.min(90,m.stable))
            detail=detail..'\n目标 '..model_label(target)..' · '..wait
        elseif retried and target~=active then detail=detail..'\n本集不再自动升档'
        else detail=detail..(automatic and '\n智能 · 画质优先' or '\n手动 · 仅严重过载时降档') end
    end
    if season then
        local pick=read_mode()
        detail=detail..'\n本季偏好：'..(pick=='auto' and '智能' or models[pick] and models[pick][2] or '关闭')
    end
    if last_event then
        detail=detail..'\n上次调整  '..last_event:match('^[^\n]+')
        if not active and last_event:find('本集改用原生播放',1,true) then detail=detail..' · 本集原生播放' end
    end
    mp.osd_message('RIFE  '..title..'\n'..detail,8)
end
-- Do not treat seeks, cache starvation, pauses, or decoder loss as GPU overload.
local function exempt(m,seconds)
    baseline(m);m.after=math.max(m.after,now()+seconds)
end
mp.add_periodic_timer(.5,function()
    if loaded then
        local render,decode=number('frame-drop-count'),number('decoder-frame-drop-count')
        if telemetry.r and render>telemetry.r then telemetry.render=now() end
        if telemetry.d and decode>telemetry.d then telemetry.decode=now() end
        if bool('paused-for-cache') then telemetry.cache=now() end
        telemetry.r,telemetry.d=render,decode
    end
    if speed_hold then resume_after_speed();return end
    local m=monitor
    if not loaded or not active or not m or pending then return end
    if pool then
        local state=read_slot()
        if state and state:sub(8,8)=='!' then
            disable('推理缓存异常，已恢复原生播放')
            return
        end
        if state and state:sub(8,8)=='2' and not pool.hit then
            pool.hit=true;mp.msg.info('Cinema: confirmed warm engine reuse')
        end
        sync_transport()
        if pool.transport=='F' or pool.transport=='S' then exempt(m,1.4);return end
    end
    local t=now()
    if bool('pause') or bool('seeking') or bool('paused-for-cache') or bool('eof-reached') or
       number('decoder-frame-drop-count')~=m.dec then exempt(m,1.5);return end
    if t<m.after or number('playlist-pos')<0 then baseline(m);return end
    if not attached() then disable('滤镜已失效，已恢复原生播放');return end
    local elapsed=t-m.wall
    local pos=number('time-pos')
    local moved=pos-m.pos
    local drop=number('frame-drop-count')
    local speed=number('speed')
    if speed<=0 or speed~=m.speed or drop<m.drop or elapsed<=0 then exempt(m,1);return end
    local lost=drop-m.drop
    local sync=math.abs(number('avsync'))
    local rate=number('estimated-vf-fps')
    local ratio=rate/source.rate
    m.wall,m.pos,m.drop=t,pos,drop
    if elapsed>2.5 or moved<0 or moved>elapsed*number('speed')+.8 then exempt(m,1);return end
    if moved<.01 and number('demuxer-cache-duration')<.25 then exempt(m,1);return end
    if automatic and not (pool and pool.transport) and source.rate*2*speed>64 then suspend_for_speed(m.save);return end
    local expected=elapsed*speed*source.rate*2
    local slow=moved<elapsed*speed*.72
    local reason=sample(m,elapsed,expected,lost,sync,slow)
    if reason then step_down(reason);return end
    m.rateErrors=(ratio<1.78 or ratio>2.25) and m.rateErrors+1 or 0
    m.unchanged=math.abs(ratio-1)<.025 and m.unchanged+1 or 0
    local bad=lost>0 or sync>.065 or slow
    if m.rateErrors>=12 then
        -- A VFR source can legitimately deliver fewer frames than its container rate.
        if not m.verified and m.unchanged>=24 then
            disable('连续 12 秒未检测到倍帧输出，恢复原生播放');return
        end
        -- Low estimated VF fps alone is not proof of GPU overload on a VFR source.
        if not m.verified then publish(label()..' · 帧率波动') end
    end
    if not m.verified then
        m.good=m.confirmed and not bad and ratio>=1.85 and ratio<=2.15 and m.good+1 or 0
        if m.good>=4 then
            m.verified=true
            if m.save then save_mode(m.save);m.save=nil end
            publish(label())
            if now()>=notice_until then say(string.format('%s · %.2f fps',label(),rate),2) end
        end
    end
    try_upgrade(m,elapsed,expected,lost,sync,ratio,slow)
end)
local function capture(e)
    if e.text and e.text:find('Dolby Vision %- version:') then
        profile=tonumber(e.text:match('profile: (%d+)'))
        compat=tonumber(e.text:match('ID: (%d+)'))
        mp.enable_messages('warn')
    end
end
mp.register_event('log-message',capture)
mp.register_event('start-file',function()
    generation=generation+1;cancel()
    speed_hold,stable_speed,telemetry=nil,nil,{}
    release_pool()
    target,retried=nil,false;event(nil)
    profile,compat,source,season,monitor,active,restore=nil,nil,nil,nil,nil,nil,nil
    loaded,manual,automatic=false,false,false
    mp.enable_messages('debug');publish('关闭')
end)
mp.register_event('file-loaded',function()
    loaded=true;mp.enable_messages('warn')
    season=mp.get_property_native('user-data/cinema/rife-season','')
    if not pref_path() then season=nil end
    restore=read_mode()
end)
mp.register_event('seek',function()
    sync_transport(true)
    if monitor then exempt(monitor,2) end
end)
mp.observe_property('vid','native',function(_,id)
    if not loaded or not source or not source.track or id==source.track then return end
    -- A demuxer DV record may refer to another track. Never carry a strip
    -- filter or a cached colour decision across a track change.
    cancel();restore=nil;source=nil;profile=nil;compat=nil
    if speed_hold then speed_hold,stable_speed=nil,nil;publish('关闭') end
    if active then disable('视频轨道已更换，恢复原生播放') end
end)
local last_hz,last_scale=0,0
local function display_transition()
    if not loaded then return end
    telemetry.screen=now()
    if monitor then
        exempt(monitor,4)
        mp.msg.info('Display changed, restarting RIFE performance sampling')
    end
end
mp.observe_property('display-fps','number',function(_,hz)
    if not hz or hz<=0 then return end
    if last_hz>0 and math.abs(hz-last_hz)>.5 then display_transition() end
    last_hz=hz
end)
mp.observe_property('display-hidpi-scale','number',function(_,scale)
    if not scale or scale<=0 then return end
    if last_scale>0 and math.abs(scale-last_scale)>.01 then display_transition() end
    last_scale=scale
end)
local function try_restore()
    if not restore or manual or active or not loaded then return end
    if bool('seeking') or bool('paused-for-cache') or bool('pause') or not inspect() then
        later(.65,try_restore);return
    end
    local mode=restore;restore=nil
    apply(mode,false,true)
end
mp.register_event('playback-restart',function()
    sync_transport(false)
    if monitor then exempt(monitor,1.4) end
    if active and pool and not watch then
        local state=read_slot()
        if state and state:sub(1,2)==slots[active]:rep(2) then
            pool.ready=state:sub(3,6):gsub('%.','')
            mp.set_property('user-data/cinema/rife-ready',pool.ready)
        end
    end
    if restore and not manual and not active then later(1,try_restore) end
end)
mp.add_hook('on_unload',4,function()
    loaded=false;cancel();monitor=nil;restore=nil
    release_clock()
end)
mp.register_event('end-file',function()
    generation=generation+1;cancel()
    speed_hold,stable_speed,telemetry=nil,nil,{}
    loaded=false
    release_clock()
    if active then set_graph(nil);crop(false) end
    release_pool()
    monitor,active,season,source,restore=nil,nil,nil,nil,nil
    publish('关闭')
end)
mp.register_script_message('toggle',function() if speed_hold or active or pending and manual then off() else request(selected) end end)
mp.register_script_message('auto-toggle',function() if speed_hold or active and automatic then off() else request('auto') end end)
mp.register_script_message('off',off)
mp.register_script_message('select',function(name)
    if not valid(name) then return end
    if active then request(name) else
        selected=name;manual=true;restore=nil;cancel()
        if speed_hold then speed_hold,stable_speed=nil,nil;publish('关闭') end
        say('已选择 '..(models[name] and models[name][2] or '智能')..'，按 Ctrl+Alt+R 开启')
    end
end)
mp.register_script_message('activate',request)
mp.register_script_message('forget-series',function()
    restore=nil
    pref_epoch=pref_epoch+1
    if speed_hold then speed_hold.save=nil end
    if monitor then monitor.save=nil end
    if pending and not manual then cancel() end
    if save_mode('off') then say('已清除本季补帧偏好，本次播放不变') else say('当前没有可保存设置的剧集') end
end)
mp.register_script_message('status',status)
mp.enable_messages('debug')
publish('关闭')

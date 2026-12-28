-- Cinema series only. The native playlist is cheap; only the selected entry has a stream.
local utils=require 'mp.utils'
local function read(path)
    local f=path and io.open(path,'rb')
    if not f then return end
    local text=f:read('*a'); f:close()
    return utils.parse_json(text)
end
local function write(path,object)
    local text=utils.format_json(object)
    local f=text and io.open(path,'wb')
    if not f then return false end
    local written=f:write(text); f:close()
    return written~=nil
end
local q=read(os.getenv('MPV_CINEMA_QUEUE_FILE'))
if not q or q.version~=2 then return end
local origin,session=(q.endpoint or ''):match('^(http://127%.0%.0%.1:%d+)/api/series/([%x%-]+)$')
if not origin and not q.localEntries then return end
local function local_item(url)
    if q.localEntries then return q.localEntries[(url:gsub('\\','/'))] end
end
local function index_of(url)
    if q.localEntries then
        local item=local_item(url)
        return item and item.index
    end
    if url:sub(1,#origin+1)~=origin..'/' then return end
    local id,n=url:match('/series/([%x%-]+)/(%d+)$')
    if id==session then return tonumber(n) end
end
local current,active,prefs,markers,initial=nil,false,{},{},true
local position,duration,sequence,finished
local skipped,advancing,previous,ready,shown=false,false,nil,false,false
local pending,warned,keep_credits
local undo,returning,interaction,previous_paused,manual_seek
local last_saved
local function capture(event)
    if not active or not current.file then return end
    local p=mp.get_property_number('time-pos')
    local d=mp.get_property_number('duration')
    if p and p>=0 then position=p end
    if d and d>0 then duration=d end
    if not position or not duration then return end
    local paused=mp.get_property_bool('pause',false)
    if (event=='progress' or not event) and paused and last_saved==position and not finished then return end
    last_saved=paused and position or nil
    sequence=sequence+1
    write(current.file,{position=position,duration=duration,event=event or 'progress',
        paused=paused,completed=finished or false,interaction=interaction or 0,sequence=sequence})
end
-- Publish only the opaque season key. The RIFE selector owns its own settings.
local function set_rife_season(path)
    local name=type(path)=='string' and path:match('([^/\\]+)$')
    local key=name and name:match('^season%-(%x+)%.json$')
    mp.set_property('user-data/cinema/rife-season',key and #key==64 and key:lower() or '')
    mp.set_property('user-data/cinema/season-media',path and path:gsub('%.json$','-tracks.json') or '')
end
local function start_episode(data)
    current=data
    -- Share only the basename UUID for this resolved item with the optional
    -- genre bridge. The bridge validates the full queue and session before use.
    if not q.localEntries and type(current.file)=='string' then
        local id=current.file:match('[/\\]([%x%-]+)%.json$')
        local index=index_of(mp.get_property('path',''))
        if id and #id==36 and index then
            mp.set_property('user-data/cinema/genre-session',id..'/'..index)
        end
    end
    set_rife_season(current.prefs)
    prefs=read(current.prefs) or {}
    if current.media then mp.set_property('stream-open-filename',current.media) end
    mp.set_property('file-local-options/force-media-title',current.title)
    if returning and returning.path==mp.get_property('path') then current.startSeconds=returning.at end
    if current.startSeconds~=nil then mp.set_property('file-local-options/start',tostring(current.startSeconds)) end
    mp.set_property('user-data/cinema/episode-subtitle',current.subtitleFile or '')
end
mp.add_hook('on_load',1,function(hook)
    active,ready,current=false,false,nil
    set_rife_season(nil)
    mp.set_property('user-data/cinema/episode-subtitle','')
    local path=mp.get_property('path','')
    if not index_of(path) then returning,undo=nil,nil;return end
    if returning and returning.path~=path then returning=nil end
    if undo and undo.target~=path then undo=nil end
    local item=local_item(path)
    if item then
        if initial and item.index==q.first then
            initial=false
            if q.fromBeginning then item.startSeconds=0 end
            start_episode(q.info or item)
            return
        end
        if not origin then initial=false;start_episode(item);return end
    elseif initial and path==q.current then initial=false; start_episode(q.info); return end
    initial=false
    hook:defer()
    local curl=(os.getenv('SystemRoot') or 'C:\\Windows')..'\\System32\\curl.exe'
    mp.command_native_async({name='subprocess',args={curl,'-q','--noproxy','*','--max-time',item and '3' or '25','-fsS',
        '-H','Content-Type: application/json','--data-binary',utils.format_json({media=item and ('local:'..item.index) or path}),q.endpoint},
        capture_stdout=true,capture_stderr=true,playback_only=true},
        function(ok,result)
            local data=ok and result and result.status==0 and utils.parse_json(result.stdout or '')
            if data and (item and data['local'] or not item and data.media) and mp.get_property('path')==path then
                start_episode(data)
            elseif item and mp.get_property('path')==path then
                start_episode(item)
                if not (result and result.killed_by_us) then mp.osd_message('片库暂不可用，本集使用本地播放',3) end
            elseif mp.get_property('path')==path and not (result and result.killed_by_us) then
                mp.msg.warn('Episode lookup failed, code '..tostring(result and result.status))
                mp.osd_message('本集暂时无法播放，按 F5 重新选集',4)
                mp.commandv('stop','keep-playlist')
            end
            hook:cont()
        end)
end)
local function detect()
    local d=mp.get_property_number('duration',0)
    local m={}
    local function scan(chapters)
        for i,c in ipairs(chapters or {}) do
            local t=tonumber(c.time)
            local name=(c.name or c.title or ''):lower():gsub('^%s+',''):gsub('%s+$','')
            local kind=(c.marker or ''):lower()
            if t and t>=0 and t<d then
                if kind=='introstart' then m.a=t end
                if kind=='introend' then m.b=t end
                if (kind=='creditsstart' or name=='credits' or name=='end credits' or name=='closing credits' or
                    name=='ed' or name=='ending' or name=='片尾' or name=='片尾曲' or name=='演职员表')
                    and t>=d*.70 then m.c=t end
                if (name=='opening' or name=='opening credits' or name=='opening theme' or name=='op' or
                    name=='intro' or name=='片头' or name=='片头曲') and chapters[i+1] and t<d*.45 then
                    m.a,m.b=t,chapters[i+1].time
                end
            end
        end
    end
    scan(mp.get_property_native('chapter-list',{}));scan(current.chapters)
    if m.b and not m.a then m.a=0 end
    if not (m.a and m.b and m.b>m.a and m.b-m.a<=360 and m.b<d*.6) then m.a,m.b=nil,nil end
    if m.b then m.introSource='章节' end
    if m.c then m.creditSource='章节' end
    local a,b=prefs.introStart or 0,prefs.introEnd
    if type(a)=='number' and type(b)=='number' and a>=0 and b>a and b-a<=360 and b<d*.6 then
        m.a,m.b,m.introSource=a,b,'手动'
    end
    if type(prefs.outro)=='number' and prefs.outro>0 and prefs.outro<=d*.3 then
        m.c,m.creditSource=d-prefs.outro,'手动'
    end
    markers=m
end
local function can_next()
    local i=mp.get_property_number('playlist-pos',-1)+1
    if i<1 or i>=mp.get_property_number('playlist-count',0) then return false end
    local target=mp.get_property('playlist/'..i..'/filename','')
    local n=index_of(target)
    return n and (not q.specialAt or current.special or n<q.specialAt)
end
local cue,cancelled,tick,exposure
local function hide()
    if cue then mp.set_property_native('user-data/cinema/up-next','') end
    cue,tick,exposure=nil,nil,0
end
local function destination()
    if not active or advancing or cancelled or prefs.autoNext==false or not can_next() then return end
    local i=mp.get_property_number('playlist-pos',-1)+1
    local path=mp.get_property('playlist/'..i..'/filename','')
    local item=local_item(path)
    local title=mp.get_property('playlist/'..i..'/title','')
    if title=='' and item then title=item.title or '' end
    if title=='' or title:match('^%a+://') then title='第 '..(i+1)..' 集' end
    return path,title
end
local function next_episode(manual)
    if not cue or destination()~=cue.path or mp.get_property_bool('seeking',false) then return end
    advancing=true
    if not manual and cue.credits then
        undo={kind='credits',path=mp.get_property('path'),target=cue.path,at=math.max(0,cue.boundary-1)}
    else undo=nil end
    finished=not manual or mp.get_property_number('percent-pos',0)>=95
    hide()
    capture('progress')
    mp.commandv('playlist-next','force')
    mp.set_property_bool('pause',false)
end
mp.register_script_message('up-next',function(key)
    if not active or not cue or advancing then return end
    if key=='cancel' then
        cancelled,keep_credits=true,true
        hide()
        mp.osd_message('本集结束后停止接播',2)
    elseif key=='play' then next_episode(true) end
end)
-- Time follows the actual video, including speed changes. Reserve at least
-- three usable seconds when a seek or a late marker lands at the boundary.
local function countdown(p,d,eof,paused)
    if cancelled or prefs.autoNext==false then hide(); return false end
    local speed=math.max(.01,mp.get_property_number('speed',1))
    local c=not keep_credits and prefs.credits~=false and markers.c
    local use_credit=c and (p<c or cue and cue.credits and p-c<4*speed)
    local boundary=use_credit and c or d
    local left=eof and 0 or (boundary-p)/speed
    if left>10 or (eof and p<d*.95) then hide(); return false end
    local path,title=destination()
    if not path then hide(); return false end
    -- A menu obscures the controls. Restart the minimum viewing time on close.
    if mp.get_property_native('user-data/uosc/menu/type') then hide(); return true end
    local now=mp.get_time()
    if not cue or cue.path~=path or cue.boundary~=boundary then
        hide()
        cue={path=path,boundary=boundary,credits=not not use_credit}
    end
    if tick and (eof or not paused) then exposure=exposure+math.min(.45,now-tick) end
    tick=now
    if exposure>=3 and (eof or use_credit and p>=c and not paused) then next_episode();return true end
    local seconds=math.max(1,math.ceil(math.max(left,3-exposure)))
    if cue.seconds~=seconds or cue.eof~=eof or cue.title~=title then
        cue.seconds,cue.eof,cue.title=seconds,eof,title
        mp.set_property_native('user-data/cinema/up-next',{title=title,seconds=seconds,credits=cue.credits,
            eof=eof,owner=mp.get_script_name()})
    end
    return true
end
mp.register_event('seek',function()
    if ready and not advancing then manual_seek=true;interaction=(interaction or 0)+1 end
    previous=nil;hide()
end)
local function undo_skip()
    if not active or not undo or not undo.untilTime or mp.get_time()>undo.untilTime then
        mp.osd_message('暂无可撤销的跳过',2)
        return
    end
    local mark=undo
    if mark.target and mp.get_property('path')==mark.target then
        for i=0,mp.get_property_number('playlist-count',0)-1 do
            if mp.get_property('playlist/'..i..'/filename')==mark.path then
                returning,undo,advancing=mark,nil,true
                hide()
                mp.commandv('playlist-play-index',i)
                return
            end
        end
    elseif mp.get_property('path')==mark.path then
        undo=nil
        hide()
        if mark.kind=='intro' then skipped=true else keep_credits,finished=true,false end
        mp.commandv('seek',mark.at,'absolute+exact')
        mp.set_property_bool('pause',false)
        mp.osd_message(mark.kind=='intro' and '已回到片头' or '本集保留片尾',2)
        return
    end
    mp.osd_message('原剧集已不在列表中',2)
end


local function clock(t)
    return t and string.format('%02d:%02d',math.floor(t/60),math.floor(t%60)) or '未设置'
end
local function show_menu()
    if not active then return end
    local items={}
    local function add(label,hint,key)
        table.insert(items,{title=label,hint=hint,value={'script-message-to',mp.get_script_name(),'season',key}})
    end
    add('选择剧集',mp.get_property('playlist-pos-1')..' / '..mp.get_property('playlist-count'),'list')
    add('自动播放下一集',prefs.autoNext==false and '关闭' or '开启','next')
    add('自动跳过片头',prefs.intro==false and '关闭' or markers.b and (markers.introSource..' · '..clock(markers.a)..' – '..clock(markers.b)) or '开启 · 等待标记','intro')
    add('自动跳过片尾',prefs.credits==false and '关闭' or markers.c and (markers.creditSource..' · '..clock(markers.c)) or '开启 · 等待标记','credits')
    if undo and undo.untilTime and mp.get_time()<=undo.untilTime then add('撤销上次跳过','Ctrl+F12','undo') end
    if prefs.introEnd or prefs.outro then add('改用影片章节','清除本季手动时间','markers') end
    add('重置本季音轨与字幕偏好','保留各集外挂字幕','reset-tracks')
    if markers.c and prefs.credits~=false then add('保留本集片尾',keep_credits and '开启' or 'Ctrl+F11','once') end
    add('从这里开始片头',clock(pending or prefs.introStart or 0),'a')
    add('到这里结束片头','Ctrl+F8','b')
    add('片尾从这里开始','Ctrl+F9','c')
    add('恢复本季默认设置','清除自定义标记','clear')
    mp.commandv('script-message-to','uosc','open-menu',utils.format_json({title='追剧设置 · 本季',type='cinema-series',items=items}))
end
local function action(key)
    if not active then return end
    local p,d=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
    local message
    if key=='list' then mp.commandv('script-binding','uosc/playlist');return
    elseif key=='undo' then undo_skip();return
    elseif key=='reset-tracks' then mp.commandv('script-message-to','subtitle_memory','forget-season');return
    elseif key=='markers' then prefs.introStart,prefs.introEnd,prefs.outro,pending=nil,nil,nil,nil;message='已改用影片章节'
    elseif key=='once' then hide();keep_credits=not keep_credits;mp.osd_message(keep_credits and '本集保留片尾' or '本集按本季设置播放',2);return
    elseif key=='next' then hide();cancelled=false;prefs.autoNext=prefs.autoNext==false;message=prefs.autoNext and '自动下一集已开启' or '自动下一集已关闭'
    elseif key=='intro' then prefs.intro=prefs.intro==false;message=prefs.intro and '跳过片头已开启' or '跳过片头已关闭'
    elseif key=='credits' then prefs.credits=prefs.credits==false;message=prefs.credits and '跳过片尾已开启' or '跳过片尾已关闭'
    elseif key=='a' then
        if p>=d*.6 then mp.osd_message('请选择片头开始的位置');return end
        pending=p;mp.osd_message('已记下片头起点，到片头结束时按 Ctrl+F8',3);return
    elseif key=='b' then
        local a=pending or 0
        if p<=a or p>=d*.6 or p-a>360 then mp.osd_message('请先在菜单里选定片头起点，片头最长 6 分钟');return end
        prefs.introStart,prefs.introEnd,pending,prefs.intro=a,p,nil,true
        message='本季片头  '..clock(a)..' – '..clock(p)
    elseif key=='c' then
        if d<=0 or p<d*.7 or p>=d then mp.osd_message('请在最后 30% 内标记片尾');return end
        prefs.outro,prefs.credits=d-p,true
        message='本季片尾  最后 '..clock(d-p)
    elseif key=='clear' then prefs={};pending=nil;message='已恢复本季默认设置'
    else return end
    hide()
    if not write(current.prefs,prefs) then message='本季设置保存失败' end
    detect()
    mp.osd_message(message,3)
end
mp.register_script_message('season',action)
mp.add_forced_key_binding('Ctrl+F7','series-menu',show_menu)
mp.add_forced_key_binding('Ctrl+F8','intro-end',function() action('b') end)
mp.add_forced_key_binding('Ctrl+F9','credits-start',function() action('c') end)
mp.add_forced_key_binding('Ctrl+F10','autoplay',function() action('next') end)
mp.add_forced_key_binding('Ctrl+F11','keep-credits',function() action('once') end)
mp.add_forced_key_binding('Ctrl+F12','undo-skip',undo_skip)
mp.register_event('file-loaded',function()
    if not current then return end
    position,duration,sequence,finished=nil,nil,0,false
    interaction,previous_paused,manual_seek,last_saved=0,nil,false,nil
    hide();cancelled=false
    pending,warned,keep_credits=nil,false,false
    skipped,advancing,previous,ready,active=false,false,nil,false,true
    detect();capture('start')
    if returning and returning.path==mp.get_property('path') then
        returning,keep_credits,skipped=nil,true,true
        mp.set_property_bool('pause',false)
        mp.osd_message('已回到上一集，保留片尾',3)
    elseif undo and undo.target==mp.get_property('path') then
        undo.untilTime=mp.get_time()+20
        mp.osd_message('已跳过上一集片尾    Ctrl+F12 撤销',5)
    end
    if not shown then
        shown=true
        mp.osd_message('F5  选集     Ctrl+F7  追剧设置',4)
    end
end)
mp.register_event('playback-restart',function()
    if active then ready=true;capture() end
end)
mp.add_periodic_timer(.25,function()
    if not active or not ready or advancing or mp.get_property_bool('seeking',false) then return end
    local p=mp.get_property_number('time-pos')
    local d=mp.get_property_number('duration')
    if not p or not d or p<0 or d<=0 then return end
    local last=previous; previous=p
    local just_sought=manual_seek;manual_seek=false
    if just_sought and markers.b and p>=markers.a and p<markers.b then skipped=true end
    local natural=last and p>=last and p-last<2.5
    local eof=mp.get_property_bool('eof-reached',false)
    local paused=mp.get_property_bool('pause',false) or mp.get_property_bool('paused-for-cache',false)
    if countdown(p,d,eof,paused) or eof or paused then return end
    if not skipped and prefs.intro~=false and markers.b and p>=markers.a and p<markers.b and
       (last==nil or (natural and last<=markers.a+.5)) then
        undo={kind='intro',path=mp.get_property('path'),at=markers.a,untilTime=mp.get_time()+20}
        skipped=true;mp.commandv('seek',markers.b,'absolute+exact');mp.osd_message('已跳过片头    Ctrl+F12 撤销',4)
    elseif not cancelled and markers.c and not keep_credits and prefs.credits~=false and natural and last<markers.c and p>=markers.c then
        if not cancelled and (prefs.autoNext==false or not can_next()) then
            undo={kind='credits',path=mp.get_property('path'),at=math.max(0,markers.c-1),untilTime=mp.get_time()+20}
            finished,keep_credits=true,true
            capture('progress')
            mp.set_property_bool('pause',true)
            mp.commandv('seek',d,'absolute+exact')
            mp.osd_message('本集已看完    Ctrl+F12 撤销',4)
        end
    elseif not cancelled and not warned and not keep_credits and markers.c and prefs.credits~=false and
        natural and p<markers.c and markers.c-p<=6 then
        warned=true
        mp.osd_message('即将跳过片尾     Ctrl+F11 保留本集片尾',math.min(5,markers.c-p))
    end
end)
mp.add_periodic_timer(5,function() capture() end)
mp.observe_property('pause','bool',function(_,v)
    if active and previous_paused and not v then interaction=(interaction or 0)+1 end
    previous_paused=v
    capture(v and 'pause' or 'unpause')
end)
mp.add_hook('on_unload',5,function() hide();set_rife_season(nil);capture('stopped');active=false end)
mp.register_event('end-file',function() hide();capture('stopped');active=false end)
mp.register_event('shutdown',function() capture('stopped') end)

-- Loaded only for a play request from this local library. No global mpv settings are changed.
local utils = require 'mp.utils'
local file = os.getenv('MPV_CINEMA_PROGRESS_FILE')
local expected = os.getenv('MPV_CINEMA_MEDIA_URL')
local queue_file = os.getenv('MPV_CINEMA_QUEUE_FILE')
if not file or not expected then return end
local active, position, duration, sequence = false, nil, nil, 0
local entry, queue = nil, nil
local queued = queue_file and queue_file ~= ''
local waiting, cancelled, advancing, ended
local visible, shown, last_tick
local interaction,last_saved,previous_paused=0,nil,nil
local function hide()
    if visible then mp.set_property_native('user-data/cinema/up-next','') end
    visible, shown, last_tick = nil, 0, nil
end
local function refresh_queue()
    if not queue_file or queue_file == '' then return end
    local input = io.open(queue_file,'r')
    if not input then return end
    local data = utils.parse_json(input:read('*a')); input:close()
    if data and data.entries then queue=data; entry=queue.entries[expected] end
end
local function capture(event, completed)
    if not active then return end
    local p = mp.get_property_number('time-pos')
    local d = mp.get_property_number('duration')
    if p and p >= 0 then position = p end
    if d and d > 0 then duration = d end
    if not position or not duration then return end
    local paused=mp.get_property_bool('pause',false)
    if event=='progress' and paused and last_saved==position then return end
    last_saved=paused and position or nil
    sequence = sequence + 1
    local data = utils.format_json({position=position,duration=duration,paused=paused,interaction=interaction,event=event or 'progress',completed=completed or false,sequence=sequence})
    local output = io.open(file,'w')
    if output then output:write(data); output:close() end
end
mp.register_event('file-loaded',function()
    hide()
    waiting,cancelled,advancing,ended=nil,false,false,false
    refresh_queue()
    local media = mp.get_property('path')
    if queue and queue.entries[media] then
        expected=media; entry=queue.entries[media]; file=entry.file; sequence=0
        -- Only this fallback series entry needs a last frame for late metadata.
        mp.set_property('file-local-options/keep-open','always')
        mp.set_property('file-local-options/keep-open-pause','yes')
        if entry.title then mp.set_property('file-local-options/force-media-title',entry.title) end
    end
    local function normal(p) return p and p:gsub('\\','/') end
    active = media == expected or (expected:match('^%a:[/\\]') and normal(media)==normal(expected))
    interaction,last_saved,previous_paused=0,nil,nil
    if active then position=nil; duration=nil; capture('start') end
end)
mp.observe_property('time-pos','number',function(_,value) if active and value and value >= 0 then position=value end end)
mp.observe_property('duration','number',function(_,value) if active and value and value > 0 then duration=value end end)
mp.add_periodic_timer(5,function() capture('progress') end)
mp.observe_property('pause','bool',function(_,paused)
    if active and previous_paused and not paused then interaction=interaction+1 end
    previous_paused=paused
    capture(paused and 'pause' or 'unpause')
end)
mp.register_event('seek',function() if active then interaction=interaction+1 end end)
mp.register_event('playback-restart',function() capture('progress') end)
mp.add_hook('on_unload',5,function() hide(); capture('progress') end)
mp.register_event('end-file',function(event)
    hide()
    local normal_end=(ended or event.reason == 'eof') and position and duration and position >= duration * 0.95
    capture('stopped',normal_end)
    active=false
end)
mp.register_event('shutdown',function() hide(); capture('stopped') end)

if not queued then return end
local function eligible()
    return active and not advancing and not cancelled and entry and mp.get_property('path')==expected
end
local function advance()
    if not eligible() or not visible or visible.media~=entry.next then return end
    local next_entry=queue.entries[entry.next]
    if not next_entry then return end
    advancing=true
    hide()
    mp.command_native({'loadfile',entry.next,'replace',-1,{start=tostring(next_entry.startSeconds or 0),['force-media-title']=next_entry.title or '',pause='no'}})
end
mp.register_script_message('up-next',function(key)
    if not eligible() or not visible then return end
    if key=='cancel' then
        cancelled=true
        hide()
        mp.osd_message('本集结束后停止接播',2)
    elseif key=='play' and not mp.get_property_bool('seeking',false) then advance() end
end)
mp.add_periodic_timer(.5,function()
    if active and not advancing and not cancelled and (not entry or not entry.resolved) then refresh_queue() end
end)
mp.add_periodic_timer(.2,function()
    if not eligible() or not position or not duration or duration<=0 then return end
    if mp.get_property_bool('seeking',false) then hide(); return end
    local now=mp.get_time()
    local eof=mp.get_property_bool('eof-reached',false)
    ended=eof and position>=duration*.95
    if eof and not ended then hide(); return end
    if not eof then waiting=nil end
    local remaining=eof and 0 or (duration-position)/math.max(.01,mp.get_property_number('speed',1))
    local next_entry=entry.next and queue.entries[entry.next]
    if remaining>10 or not next_entry then
        hide()
        if eof and not next_entry then
            if not waiting then
                waiting=now+20
                if not entry.resolved and not entry.error then mp.osd_message('正在准备下一集…',3) end
            end
            if entry.error or now>waiting then
                cancelled=true
                if entry.error or not entry.resolved then mp.osd_message(entry.error or '下一集加载超时，请回片库重试',6) end
            end
        end
        return
    end
    if mp.get_property_native('user-data/uosc/menu/type') then hide();return end
    if visible and visible.media~=entry.next then hide() end
    -- Require three visible seconds even after a late lookup or a seek to EOF.
    -- keep-open pauses automatically at EOF. Before EOF, a user pause freezes time.
    if last_tick and (eof or not (mp.get_property_bool('pause',false) or mp.get_property_bool('paused-for-cache',false))) then
        shown=shown+math.min(.4,now-last_tick)
    end
    last_tick=now
    if ended and shown>=3 then advance(); return end
    local seconds=math.max(1,math.ceil(math.max(remaining,3-shown)))
    if not visible or visible.seconds~=seconds or visible.eof~=eof then
        visible={media=entry.next,seconds=seconds,eof=eof}
        mp.set_property_native('user-data/cinema/up-next',{title=next_entry.title or '下一集',seconds=seconds,owner=mp.get_script_name(),credits=false,eof=eof})
    end
end)

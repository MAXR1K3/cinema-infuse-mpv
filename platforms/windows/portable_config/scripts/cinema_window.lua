-- Per-window control, display preferences and light telemetry. No video filters.
local mp=require'mp'
local utils=require'mp.utils'
local pid=mp.get_property_number('pid',0)
if pid<=0 or mp.get_property_native('wid',0)>0 then return end
local expand=function(x)return mp.command_native({'expand-path',x})end
local exe=expand('~~/cinema-tools/CinemaWindow.exe')
if not utils.file_info(exe) then return end
local folder=os.getenv('CINEMA_SCREEN_STORE') or expand('~~/cache/cinema-window')
local stat=utils.join_path(folder,'player-'..pid..'.txt')
local first,busy,watch,closing=true,false,nil,false
local tracked=os.getenv('MPV_CINEMA_PLAYER')=='1'
-- Cinema windows get a private pipe from the launcher. Standalone windows
-- honour a caller-provided pipe, never claim another instance's address.
local function set_pipe()
    if mp.get_property('input-ipc-server','')=='' then
        local pipe='\\\\.\\pipe\\cinema-mpv-'..pid
        local ok=mp.set_property('input-ipc-server',pipe)
        if ok then mp.set_property('user-data/cinema/standalone-ipc','yes') end
    end
end
local function run(action,fn)
    return mp.command_native_async({name='subprocess',args={exe,tostring(pid),action,folder},
        playback_only=false,capture_stdout=true,capture_stderr=true},function(ok,r)
        if closing then return end
        local done=ok and r and r.status==0
        if fn then fn(done,done and (r.stdout or ''):match('%S+') or nil) end
    end)
end
local function bool(n)return mp.get_property_bool(n,false)end
local function changed(mode)
    if mode=='F' then mp.set_property_bool('fullscreen',true)
    elseif mode=='M' then mp.set_property_bool('window-maximized',true) end
end
local function control(cmd)
    if cmd=='focus' then run('focus');return end
    if not bool('vo-configured') or busy then return end
    if cmd=='save' or cmd=='clear' then
        run(cmd,function(ok)
            mp.osd_message(ok and (cmd=='save' and '已记住这块屏幕的窗口模式' or '已清除这块屏幕的窗口记忆') or '窗口设置未保存',2)
        end)
        return
    end
    if cmd~='left' and cmd~='right' then return end
    busy=true
    local fs,max=bool('fullscreen'),bool('window-maximized')
    if fs then mp.set_property_bool('fullscreen',false) end
    local function step()
        if bool('window-maximized') then mp.set_property_bool('window-maximized',false) end
        mp.add_timeout((max or fs) and .23 or .01,function()
            run(cmd,function(ok,mode)
                busy=false
                if fs then changed('F') elseif max then changed('M') else changed(mode) end
                if mode=='single' then mp.osd_message('当前只有一块可用屏幕',2)
                elseif not ok or mode~='W' and mode~='M' and mode~='F' then mp.osd_message('窗口暂时无法移动',2) end
            end)
        end)
    end
    if fs then mp.add_timeout(.18,step) else step() end
end
mp.register_script_message('display',control)
mp.register_event('playback-restart',function()
    if not first or not bool('vo-configured') then return end
    first=false
    watch=run('watch')
    local geom=mp.get_property('geometry','')
    if geom~='' or bool('window-maximized') or bool('fullscreen') or bool('window-minimized') then return end
    mp.add_timeout(.3,function()
        if not busy and not bool('fullscreen') and not bool('window-maximized') and bool('vo-configured') then
            run('restore',function(ok,mode)if ok and not busy then changed(mode) end end)
        end
    end)
end)
-- One short message per prolonged incident. Do not influence RIFE policy.
local quiet,notice,problem,steps,last_d,last_r=0,0,nil,0,nil,nil
local function reset_hints()
    quiet=mp.get_time()+4
    problem,steps,last_d,last_r=nil,0,nil,nil
end
mp.register_event('file-loaded',reset_hints)
mp.register_event('seek',reset_hints)
mp.observe_property('display-names','native',reset_hints)
mp.add_periodic_timer(1,function()
    if not watch or closing then return end
    local d=mp.get_property_number('decoder-frame-drop-count',0)
    local r=mp.get_property_number('frame-drop-count',0)
    local t,reason=mp.get_time(),nil
    if t>quiet and bool('vo-configured') and not bool('seeking') and not bool('window-minimized')
        and not bool('pause') and not bool('eof-reached') then
        if bool('paused-for-cache') then reason='缓存不足，正在等待数据'
        elseif last_d and d-last_d>=2 then reason='解码持续丢帧'
        elseif last_r and r-last_r>=2 then
            local n=mp.get_property_native('user-data/cinema/active-players',0)
            reason=tonumber(n) and tonumber(n)>1 and '渲染持续丢帧，检测到多个播放器窗口' or '渲染持续丢帧'
        end
    end
    last_d,last_r=d,r
    steps=reason and (reason==problem and steps+1 or 1) or 0
    problem=reason
    if reason and steps==4 and t>notice then
        notice=t+90
        mp.osd_message(reason..'    Ctrl+Alt+8 查看详情',2.8)
    end
end)

local last
mp.add_periodic_timer(2,function()
    if not watch then return end
    local file=io.open(stat,'rb')
    if not file then return end
    local value=file:read(64);file:close()
    if value==last or not value then return end
    last=value
    local n,m=value:match('^(%d+) (%-?%d+)$')
    if n then
        mp.set_property_native('user-data/cinema/active-players',tonumber(n))
        mp.set_property_native('user-data/cinema/vram-free-mib',tonumber(m))
    end
end)
mp.register_event('shutdown',function()
    closing=true
    if watch then mp.abort_async_command(watch);os.remove(stat) end
end)
if not tracked then set_pipe() end

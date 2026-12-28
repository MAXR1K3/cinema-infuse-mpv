-- Cinema standalone and library subtitles. Only a user action starts a search.
local mp,utils=require('mp'),require('mp.utils')
local settings={python='',language='all'}
require('mp.options').read_options(settings,'cinema-subtitles')
local menu_type='cinema-online-subtitles'
local script=mp.get_script_name()
local labels={all='全部语言',chinese='中文优先',bilingual='双语'}
local language=labels[settings.language] and settings.language or 'all'
local again={all='chinese',chinese='bilingual',bilingual='all'}
local serial,job,timeout,state=0,nil,nil,nil
local function expand(s) return mp.command_native({'expand-path',s}) end
local function file(p)
    local f=p and utils.file_info(p)
    return f and f.is_file
end
local function safe(value,limit)
    local s=tostring(value or ''):gsub('[%c{}\\]',' '):gsub('%s+',' '):gsub('^%s+',''):gsub('%s+$','')
    local out={}
    for c in s:gmatch('[%z\1-\127\194-\244][\128-\191]*') do
        if #out>=limit then break end
        out[#out+1]=c
    end
    return table.concat(out)
end
local function name_for(path)
    local name=mp.get_property('filename/no-ext','')
    if path:find('://',1,true) then
        -- Never derive a remote title from the URI, signed filename or query string.
        name=mp.get_property('media-title','')
        if name==mp.get_property('filename') or name==mp.get_property('filename/no-ext') then return '' end
    end
    if name:find('[/\\?&#=:@%%]') or #name>480 or name:find('[%c]') then return '' end
    return safe(name,190)
end
local function current(s)
    return state==s and s.path==mp.get_property('path','') and s.index==mp.get_property_number('playlist-pos',-1)
end
local function cancel()
    serial=serial+1
    if timeout then timeout:kill();timeout=nil end
    if job then mp.abort_async_command(job);job=nil end
end
local function close()
    cancel()
    state=nil
    mp.commandv('script-message-to','uosc','close-menu',menu_type)
end
local function display(rows,foot,title,edit)
    serial=serial+1
    local data={type=menu_type,title=title or '在线字幕',items=rows,
        callback={script,'choose',tostring(serial)},search_style=edit and 'palette' or 'disabled',
        footnote=safe(foot,88)}
    if edit then
        data.on_search='callback';data.search_debounce='submit'
        data.search_suggestion=state.keyword or state.query or ''
    end
    mp.commandv('script-message-to','uosc','open-menu',utils.format_json(data))
end
local function message(text)
    mp.osd_message(safe(text,90),3)
end
local function request(s,action,payload,done)
    local args
    if s.port then
        local system=os.getenv('SystemRoot') or 'C:\\Windows'
        local curl=utils.join_path(system,'System32/curl.exe')
        if not file(curl) then done(nil,'未找到 Windows curl');return end
        payload.pid=mp.get_property_number('pid')
        args={curl,'-q','--noproxy','*','--proto','=http','--silent','--show-error','--connect-timeout','4',
            '--max-time','42','--max-filesize','1048576','--header','Content-Type: application/json',
            '--data-binary',utils.format_json(payload),'http://127.0.0.1:'..s.port..'/api/player/subtitles/'..action}
    else
        local python=settings.python~='' and settings.python or expand('~~home/../python.exe')
        local helper=expand('~~/cinema-tools/subtitles.py')
        if not python:match('^%a:[/\\]') or not file(python) or not file(helper) then
            done(nil,'请先配置播放器的便携 Python 环境');return
        end
        payload.action=action;payload.name=s.name;payload.query=s.query
        args={python,'-I','-B','-X','utf8',helper,utils.format_json(payload)}
    end
    local token=serial
    timeout=mp.add_timeout(45,function()
        if token~=serial or not current(s) then return end
        cancel();done(nil,'字幕站响应超时，请重试')
    end)
    job=mp.command_native_async({name='subprocess',args=args,capture_size=1048576,
        capture_stdout=true,capture_stderr=true,playback_only=true},function(ok,r)
        if token~=serial or not current(s) then return end
        job=nil
        if timeout then timeout:kill();timeout=nil end
        if not ok or not r or r.status~=0 then done(nil,s.port and '未连接到影院字幕服务' or '字幕助手不可用');return end
        local result=#(r.stdout or '')<=1048576 and utils.parse_json(r.stdout or '')
        if type(result)~='table' then done(nil,'字幕服务未返回有效结果');return end
        if result.error then done(nil,safe(result.error,86));return end
        done(result)
    end)
end
local function render(s,problem)
    local rows={}
    local list=s.results or {}
    for i,item in ipairs(list) do
        if i>48 then break end
        local title=safe(item.release or item.title or '',74)
        local hint=safe((item.language or '')..' · '..(item.format or '')..' · '..(item.providerName or '字幕'),37)
        rows[#rows+1]={title=title~='' and title or '字幕 '..i,hint=hint,value='pick:'..i,glyph='closed_caption'}
    end
    if #rows==0 then
        rows[1]={title=problem or '暂时没有匹配的字幕',selectable=false,muted=true}
    end
    rows[#rows+1]={title='修改搜索词',hint='输入片名或季集',value='edit',glyph='search',separator=true}
    rows[#rows+1]={title='切换语言',hint=labels[language],value='lang',glyph='language'}
    rows[#rows+1]={title='重新搜索',value='retry',glyph='refresh'}
    local title='在线字幕'
    if s.keyword and s.keyword~='' then title=title..' · '..safe(s.keyword,24) end
    display(rows,problem or s.notice or '选择字幕即可下载并载入当前影片',title)
end
local function search(s)
    cancel()
    s.results={};s.ticket=nil;s.notice=nil
    if not s.port and s.name=='' and not s.query then
        display({{title='输入片名和季集，按回车搜索',selectable=false}},'仅发送关键词，不发送播放地址','搜索字幕',true)
        return
    end
    display({{title='正在匹配字幕…',selectable=false}},s.port and '正在查询影院字幕服务' or '按片名和季集查询 SubHD 与 OpenSubtitles')
    request(s,'search',{query=s.query,language=language},function(response,err)
        if response then
            s.ticket=response.ticket
            s.results=type(response.items)=='table' and response.items or {}
            s.keyword=safe((response.query or s.query or '')..' '..(response.coordinate or ''),82)
            if type(response.notice)=='string' and response.notice~='' then s.notice=safe(response.notice,84) end
        end
        render(s,err)
    end)
end
local function apply(s,item)
    cancel()
    display({{title='正在下载并检查字幕…',selectable=false}},safe(item.title or item.release,70))
    request(s,'apply',{ticket=s.ticket,resultId=item.id},function(response,err)
        if not response or response.ok~=true then
            local reason=err or '下载失败，请改选其他字幕'
            render(s,reason);message(reason);return
        end
        if not s.port then
            local name=response.filename or ''
            local key,ext=name:match('^([a-f0-9]+)%.([a-z]+)$')
            if not key or #key~=64 or not ({srt=true,ass=true,ssa=true,vtt=true})[ext] then
                render(s,'字幕文件名不受支持');return
            end
            local target=expand('~~/cache/cinema-subtitles/'..name)
            if not file(target) then render(s,'未找到已下载的字幕');return end
            local ok,_,fault=pcall(mp.command_native,{'sub-add',target,'select',safe(item.language or '在线字幕',24)..' · '..safe(item.providerName or '',22)})
            if not ok or fault then render(s,'无法加载此字幕，请改选其他版本');return end
            mp.set_property_bool('sub-visibility',true)
        end
        close();message('已载入字幕 · '..safe(item.language or item.title,40))
    end)
end
mp.register_script_message('choose',function(token,raw)
    if token~=tostring(serial) or not state or not current(state) then return end
    local ev=utils.parse_json(raw or '')
    if type(ev)~='table' then return end
    local s=state
    if ev.type=='close' then cancel();state=nil;return end
    if job then return end
    if ev.type=='search' and type(ev.query)=='string' then
        if ev.query:find('[/\\?&#=:@%%]') then message('请输入片名，不要使用播放地址');return end
        local query=safe(ev.query,96)
        if query~='' then s.query=query;search(s) end
    elseif ev.type=='activate' and type(ev.value)=='string' then
        local id=tonumber(ev.value:match('^pick:(%d+)$') or '')
        if id and s.results[id] and s.ticket then apply(s,s.results[id])
        elseif ev.value=='edit' then
            display({{title='输入片名或季集，按回车搜索',selectable=false}},'例如 影片名 2024 或 剧集名 S02E03','修改搜索词',true)
        elseif ev.value=='lang' then language=again[language];search(s)
        elseif ev.value=='retry' then search(s) end
    end
end)
local function open()
    local path=mp.get_property('path','')
    if path=='' then message('请先打开视频');return end
    cancel()
    local port=tonumber(os.getenv('MPV_LIBRARY_PORT') or '')
    if os.getenv('MPV_CINEMA_PLAYER')~='1' or not port or port~=math.floor(port) or port<1024 or port>65535 then port=nil end
    state={path=path,index=mp.get_property_number('playlist-pos',-1),port=port,name=name_for(path)}
    search(state)
end
mp.add_key_binding(nil,'search',open)
mp.register_event('end-file',function()if state then close()end end)
mp.register_event('start-file',function()if state then close()end end)

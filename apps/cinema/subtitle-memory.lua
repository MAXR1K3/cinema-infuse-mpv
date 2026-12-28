-- Cinema launches only: associations are scoped by account, item and source version.
local utils=require 'mp.utils'
local initial=os.getenv('MPV_CINEMA_SUBTITLE_FILE')
if (not initial or initial=='') and (not os.getenv('MPV_CINEMA_QUEUE_FILE') or os.getenv('MPV_CINEMA_QUEUE_FILE')=='') then return end
local expected=os.getenv('MPV_CINEMA_MEDIA_URL')
local queue_file=os.getenv('MPV_CINEMA_QUEUE_FILE')
local file,active,loading,missing=nil,false,false,{}
local season_file,season,baseline,pins
local opts={'sub-delay','sub-visibility','sub-pos','sub-scale','secondary-sub-delay','secondary-sub-pos','secondary-sub-visibility'}
local defaults={}
for _,name in ipairs(opts) do defaults[name]=mp.get_property_native(name) end
local function read_json(path)
    local f=path and io.open(path,'r');if not f then return nil end
    local text=f:read(1048577);f:close();if not text or #text>1048576 then return nil end
    return utils.parse_json(text)
end
local function local_path(value)
    if type(value)~='string' or value=='' or #value>32768 then return nil end
    if value:match('^%a[%w+.-]*:') and not value:match('^%a:[/\\]') then return nil end
    if not value:match('^[/\\]') and not value:match('^%a:[/\\]') then value=utils.join_path(mp.get_property('working-directory'),value) end
    return value
end
local function write(path,data)
    if not path or path=='' then return false end
    local output=io.open(path,'wb')
    if not output then return false end
    local ok=output:write(utils.format_json(data));output:close()
    return ok~=nil
end
-- Portable choices contain no stream ids, filenames or source-specific track
-- numbers. Match by language, script, role and title across reordered tracks.
local aliases={chi='zh',zho='zh',chs='zh',cht='zh',cmn='zh',eng='en',jpn='ja',kor='ko',fre='fr',fra='fr',
    spa='es',rus='ru',ger='de',deu='de',ita='it',por='pt',ara='ar',hin='hi',dut='nl',nld='nl',tha='th'}
local function describe(track)
    local tag=(track.lang or ''):lower():gsub('_','-')
    local lang=tag:match('^[a-z]+') or ''
    lang=aliases[lang] or lang
    if lang=='und' or lang=='unknown' then lang='' end
    local title=(track.title or ''):lower():sub(1,256)
    local text=tag..' '..title
    local function has(word) return text:find(word,1,true) end
    local variant
    if has('hant') or has('-tw') or has('-hk') or has('繁') or has('cht') then variant='trad'
    elseif has('hans') or has('-cn') or has('简') or has('簡') or has('chs') then variant='simp' end
    if lang=='' then
        if has('粤语') or has('粵語') or has('cantonese') then lang='yue'
        elseif variant or has('中文') or has('国语') or has('國語') or has('mandarin') or has('chinese') then lang='zh'
        elseif has('英文') or has('英语') or has('english') then lang='en'
        elseif has('日语') or has('日語') or has('japanese') then lang='ja'
        elseif has('韩语') or has('韓語') or has('korean') then lang='ko' end
    end
    if lang=='' and title=='' then return end
    return {lang=lang,variant=variant,title=track.external and '' or title,
        forced=track.forced or false,commentary=not not (track.commentary or has('commentary') or has('评论音轨')),
        sdh=track['hearing-impaired'] or false}
end
local selectors={aid='audio',sid='sub',['secondary-sid']='sub'}
local function selection(key)
    local id=mp.get_property_native(key)
    if id==false or id=='no' then return 'no' end
    for _,track in ipairs(mp.get_property_native('track-list',{})) do
        if track.type==selectors[key] and track.id==id then return describe(track) end
    end
end
local function choose(key,want)
    if want=='no' then mp.set_property(key,'no');return end
    if type(want)~='table' then return end
    local best,highest
    for _,track in ipairs(mp.get_property_native('track-list',{})) do
        if track.type==selectors[key] and not (key=='secondary-sid' and track.id==mp.get_property_native('sid')) then
            local spec=describe(track)
            if spec then
                local exact=want.title~='' and want.title==spec.title
                if (want.lang~='' and spec.lang==want.lang or exact and (want.lang=='' or spec.lang==''))
                    and spec.commentary==want.commentary and (key=='aid' or spec.forced==want.forced) then
                    local score=(exact and 20 or 0)+(want.variant==spec.variant and 10 or 0)+(want.sdh==spec.sdh and 2 or 0)
                    if not highest or score>highest then highest,best=score,track.id end
                end
            end
        end
    end
    if best then mp.set_property_number(key,best) end
end
local function snapshot()
    local t={}
    for key in pairs(selectors) do t[key]=mp.get_property_native(key) end
    for _,key in ipairs(opts) do t[key]=mp.get_property_native(key) end
    return t
end
local function save()
    if not active or loading or not file or not baseline then return end
    local now=snapshot()
    local changed={}
    for key,val in pairs(now) do
        if val~=baseline[key] then
            if selectors[key] then
                local choice=selection(key)
                -- Muting the audio track is local to this episode.
                if choice and not (key=='aid' and choice=='no') then changed[key]=choice end
            else changed[key]=val end
            pins[key]=true
        end
    end
    baseline=now
    if season_file and next(changed) then
        local latest=read_json(season_file)
        if type(latest)=='table' then season=latest end
        for key,val in pairs(changed) do season[key]=val end
        season.version=1
        if not write(season_file,season) then mp.msg.warn('无法保存本季音轨与字幕偏好') end
    end
    local files,seen,selected={}, {}, 'no'
    local sid=mp.get_property_native('sid')
    for _,track in ipairs(mp.get_property_native('track-list',{})) do
        if track.type=='sub' then
            local path=track.external and local_path(track['external-filename'])
            if path and not seen[path] and #files<100 then files[#files+1]=path;seen[path]=true end
            if track.id==sid then selected=path and {path=path} or {id=track.id} end
        end
    end
    for _,path in ipairs(missing) do if not seen[path] and #files<100 then files[#files+1]=path;seen[path]=true end end
    local data={version=1,files=files,selected=selected,pins=pins,style={},audio=selection('aid'),secondary=selection('secondary-sid'),
        delay=mp.get_property_number('sub-delay',0),visible=mp.get_property_bool('sub-visibility',true)}
    for _,key in ipairs(opts) do data.style[key]=now[key] end
    return write(file,data)
end
local function apply_style(values)
    for _,key in ipairs(opts) do
        local val=values[key]
        if type(val)=='boolean' and key:find('visibility') then mp.set_property_bool(key,val)
        elseif type(val)=='number' and math.abs(val)<86400 and not key:find('visibility') then mp.set_property_number(key,val) end
    end
end
mp.register_script_message('forget-season',function()
    if not active or not season_file then return end
    if write(season_file,{version=1}) then
        season={};mp.osd_message('已清除本季偏好，保留各集的字幕和手动选择',3)
    else mp.osd_message('本季偏好清除失败',3) end
end)
local generation=0
local generation_key='user-data/cinema/subtitle-generation'
mp.register_event('start-file',function()
    active=false;loading=false
    generation=generation+1
    mp.set_property_number(generation_key,0)
end)
mp.register_event('file-loaded',function()
    local media=mp.get_property('path');file=nil;missing={}
    local episode=mp.get_property_native('user-data/cinema/episode-subtitle','')
    local queue=episode=='' and read_json(queue_file)
    if episode~='' then file=episode
    elseif queue and queue.entries and queue.entries[media] then file=queue.entries[media].subtitleFile
    elseif media==expected or (expected and expected:match('^%a:[/\\]') and media and media:gsub('\\','/')==expected:gsub('\\','/')) then file=initial end
    active=file~=nil and file~='';if not active then return end
    loading=true;baseline=nil
    season_file=mp.get_property_native('user-data/cinema/season-media','')
    if season_file=='' then season_file=nil end
    season=read_json(season_file) or {}
    if type(season)~='table' then season={} end
    local state=read_json(file)
    pins=state and state.pins or (state and {sid=true,['sub-delay']=true,['sub-visibility']=true} or {})
    apply_style(defaults)
    if state and state.version==1 then
        if type(state.style)=='table' then apply_style(state.style) end
        choose('aid',state.audio)
    end
    if state and state.version==1 and type(state.files)=='table' then
        local existing={}
        for _,track in ipairs(mp.get_property_native('track-list',{})) do local p=track.external and local_path(track['external-filename']);if p then existing[p]=true end end
        for i,value in ipairs(state.files) do
            if i>100 then break end
            local path=local_path(value)
            if path and not existing[path] then
                local info=utils.file_info(path)
                if info and info.is_file then mp.command_native({'sub-add',path,'auto'});existing[path]=true else missing[#missing+1]=path end
            end
        end
        if state.selected=='no' then mp.set_property('sid','no')
        elseif type(state.selected)=='table' then
            for _,track in ipairs(mp.get_property_native('track-list',{})) do
                if track.type=='sub' and ((state.selected.path and local_path(track['external-filename'])==state.selected.path) or (state.selected.id and not track.external and track.id==state.selected.id)) then mp.set_property_number('sid',track.id);break end
            end
        end
        if type(state.delay)=='number' and math.abs(state.delay)<86400 then mp.set_property_number('sub-delay',state.delay) end
        if type(state.visible)=='boolean' then mp.set_property_bool('sub-visibility',state.visible) end
    end
    if state and state.version==1 then choose('secondary-sid',state.secondary) end
    local style={}
    for _,key in ipairs(opts) do if not pins[key] then style[key]=season[key] end end
    apply_style(style)
    for _,key in ipairs({'aid','sid','secondary-sid'}) do if not pins[key] then choose(key,season[key]) end end
    baseline=snapshot()
    loading=false
    mp.set_property_number(generation_key,generation)
end)
-- The IPC registry checks the PID, account, version and media first. Reconfirm
-- the live item in the player after network and archive work have finished.
mp.register_script_message('load-verified',function(token,instance,index,media,filename,label)
    local function reply(code)
        mp.set_property('user-data/cinema/subtitle-result',token..':'..code)
    end
    if not active or loading or tonumber(instance)~=generation or mp.get_property('path')~=media
        or mp.get_property_number('playlist-pos')~=tonumber(index) then return reply('changed') end
    local function track_id()
        for _,track in ipairs(mp.get_property_native('track-list',{})) do
            local path=track['external-filename']
            if track.type=='sub' and path and path:gsub('\\','/')==filename:gsub('\\','/') then return track.id end
        end
    end
    if not track_id() then mp.command_native({'sub-add',filename,'select',label}) end
    local id=track_id()
    if not id then return reply('failed') end
    mp.set_property_number('sid',id)
    mp.set_property_bool('sub-visibility',true)
    if mp.get_property_number('sid')~=id then return reply('failed') end
    pins.sid=true
    pins['sub-visibility']=true
    reply(save() and 'ok' or 'unsaved')
end)
for _,property in ipairs({'track-list','aid','sid','secondary-sid'}) do mp.observe_property(property,'native',save) end
for _,property in ipairs(opts) do mp.observe_property(property,'native',save) end
mp.add_hook('on_unload',4,save)
mp.register_event('end-file',function() active=false;mp.set_property_number(generation_key,0) end)
mp.register_event('shutdown',save)

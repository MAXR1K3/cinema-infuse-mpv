-- Passive view: the episode scripts alone decide eligibility and advance.
local Cinema=require('lib/cinema')
local U={}
local data,bound,cache
function U.active() return data~=nil and not state.is_idle and Elements.curtain.opacity==0 end
local function choose(key)
    if U.active() then mp.commandv('script-message-to',data.owner,'up-next',key) end
end
local function change(_,v)
    if type(v)=='table' and (v.owner=='series_playback' or v.owner=='library_progress')
        and type(v.title)=='string' and tonumber(v.seconds) then data=v
    else data=nil;cache=nil end
    if data and not bound then
        mp.add_forced_key_binding('Ctrl+ENTER','cinema-play-next',function() choose('play') end)
        mp.add_forced_key_binding('Ctrl+DEL','cinema-stop-next',function() choose('cancel') end)
        bound=true
    elseif not data and bound then
        mp.remove_key_binding('cinema-play-next')
        mp.remove_key_binding('cinema-stop-next')
        bound=false
    end
    request_render()
end
mp.observe_property('user-data/cinema/up-next','native',change)
local function fit(text,limit,opts)
    if cache and cache.text==text and cache.limit==limit and cache.size==opts.size then return cache.result end
    local clean=text:gsub('%s+',' '):gsub('^%s+','')
    local value=clean
    if text_width(clean,opts)>limit then
        local n=text_width('…',opts)
        for i,c in utf8_iter(clean) do
            n=n+text_width(c,opts)
            if n>limit then value=clean:sub(1,i-1):gsub('%s+$','')..'…';break end
        end
    end
    cache={text=text,limit=limit,size=opts.size,result=ass_escape(value)}
    return cache.result
end
function U.draw(ass,g)
    local s=math.min(state.scale,display.width/380,display.height/385)
    local b=display.width-round(21*s)
    local x=b-round(320*s)
    local y=round(86*s)
    local r=y+round(126*s)
    local accent=config.color.match
    Cinema.panel(ass,x,y,b,r,19*s,1,.90)
    local seconds=math.max(1,math.min(10,tonumber(data.seconds)))
    local tag=data.credits and '即将跳过片尾' or '即将播放'
    ass:icon(x+23*s,y+23*s,18*s,'skip_next',{color=accent})
    ass:txt(x+39*s,y+23*s,4,'下一集',{bold=true,size=14*s,color=accent})
    ass:txt(b-16*s,y+23*s,6,(state.pause and not data.eof and '已暂停' or tag)..'  ·  '..seconds..' 秒',
        {size=13*s,color='E6E4E2'})
    local title={size=18*s,bold=true,color='FFFFFF',wrap=2,
        clip=string.format('\\clip(%d,%d,%d,%d)',x,round(y+34*s),round(b-11*s),round(y+68*s))}
    ass:txt(x+16*s,y+51*s,4,fit(data.title,286*s,title),title)
    local function button(left,right,play)
        local box={ax=left,bx=right,ay=y+75*s,by=y+113*s}
        local hot=not cursor.hidden and point_collides_with(cursor,box)
        local cy=(box.ay+box.by)/2
        ass:rect(left,box.ay,right,box.by,{radius=19*s,color=play and (hot and 'FFFFFF' or accent) or 'FFFFFF',
            opacity=play and 1 or hot and .24 or .11})
        local color=play and '191514' or 'F8F8F8'
        local cx=(left+right)/2
        if play then ass:icon(cx-36*s,cy,19*s,'play_arrow',{color=color}) end
        ass:txt(cx+(play and 9 or 0)*s,cy,5,play and '立即播放' or '取消接播',{color=color,bold=true,size=15*s})
        cursor:zone('primary_click',box,function()choose(play and 'play' or 'cancel')end)
    end
    button(x+14*s,x+143*s,false)
    button(x+152*s,b-14*s,true)
end
return U

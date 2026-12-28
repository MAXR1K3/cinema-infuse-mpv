-- Floating transport and utility groups. All dimensions in OSD coordinates.
-- The optional backdrop uses the existing SDR policy and its three rounded masks.
local frost=require('lib/frost')
local D={}
local min,max,abs=math.min,math.max,math.abs
local function clip(x,y,b,r)
    return string.format('\\clip(%d,%d,%d,%d)',round(x),round(y),round(b),round(r))
end

function D.geometry()
    local w,h=display.width,display.height
    local s=min(state.scale,max(.55,h/405),max(.55,w/490))
    local gutter=round(min(w*.047,68*s))
    local full=min(w-2*gutter, max(w*.8,1060*s),1550*s)
    local x=round((w-full)/2)
    local bottom=h-round(min(h*.047,32*s))
    local cy=bottom-round(34*s)
    local track=bottom-round(92*s)
    local clock=round((w/s<420 and 57 or 84)*s)
    return {s=s,ax=x,bx=w-x,ay=track-round(19*s),by=bottom,cy=cy,y=track,
        left=x+clock,right=w-x-clock,clock=clock}
end

-- Keep the playback button on the centreline even with an asymmetric playlist or no audio.
-- Shrink gaps and labels before hiding less frequent actions on narrow windows.
function D.layout(owner,g)
    local s=g.s
    local center=(g.ax+g.bx)/2
    local span=g.bx-g.ax
    local groups={{},{},{}}
    owner.dock={groups=groups}
    for _,c in ipairs(owner.layout) do
        local el=c.element
        if el and el.enabled then
            local k=el.cinema_key or ''
            local main=k=='play-pause'
            local nav=k=='prev' or k=='next'
            local seek=k:find('seek ',1,true)
            local pos=(main or nav or seek) and 2 or (k=='menu' or k=='playlist' or k=='chapters' or k=='quality' or k=='rate') and 1 or 3
            local weight=main and 100 or k=='menu' and 90 or k=='fullscreen' and 85 or seek and 80 or
                k=='subtitles' and 70 or k:find('mute',1,true) and 65 or k=='audio' and 60 or
                nav and 50 or k=='quality' and 45 or k=='playlist' and 40 or k=='rate' and 35 or 20
            local row=groups[pos]
            row[#row+1]={el=el,key=k,main=main,seek=seek,nav=nav,weight=weight}
        end
    end
    local function measure(compact)
        for i,row in ipairs(groups) do
            local pad=round(s*(compact and 6 or i==2 and 12 or 10))
            local gap=round(s*(i==2 and (compact and 2 or 7) or compact and 1 or 4))
            local width,count=0,0
            for _,b in ipairs(row) do
                if b.el.enabled then
                    local d=b.main and (compact and 47 or 54) or b.seek and (compact and 39 or 49)
                        or b.nav and (compact and 32 or 39) or (compact and 35 or 41)
                    b.h=round(d*s)
                    b.w=b.key=='rate' and round((compact and 44 or 52)*s) or b.h
                    width=width+b.w
                    count=count+1
                end
            end
            row.gap,row.pad=gap,pad
            row.w=count>0 and width+(count-1)*gap+2*pad or 0
            row.h=round((i==2 and (compact and 59 or 68) or (compact and 47 or 54))*s)
        end
        return groups[2].w+2*(max(groups[1].w,groups[3].w)+round((compact and 10 or 23)*s))
    end
    local compact=measure(false)>span
    local need=measure(compact)
    for _,threshold in ipairs({20,35,40,45,50,60,65,70,80,85,90}) do
        if need<=span then break end
        for _,row in ipairs(groups) do
            for _,b in ipairs(row) do if b.weight==threshold then b.el.enabled=false end end
        end
        need=measure(true)
    end
    local available=(span-groups[2].w)*.5-(compact and 11 or 26)*s
    for _,b in ipairs(groups[1]) do
        if b.key=='quality' and b.el.enabled and not compact and available-groups[1].w>=44*s then
            local plus=round(41*s)
            groups[1].w=groups[1].w+plus
            b.w=b.w+plus
        end
    end
    for _,b in ipairs(groups[3]) do
        if b.el.enabled and b.key:find('mute',1,true) and not compact and available-groups[3].w>=74*s then
            b.slider=round(min(104*s,available-groups[3].w-4*s))
            groups[3].w=groups[3].w+b.slider
        end
    end
    for i,row in ipairs(groups) do
        local start=i==1 and g.ax or i==2 and round(center-row.w*.5) or g.bx-row.w
        local x=start+row.pad
        row.ax,row.bx,row.ay=start,start+row.w,g.cy-round(row.h/2)
        row.by=row.ay+row.h
        for _,b in ipairs(row) do
            if b.el.enabled then
                local y=round(g.cy-b.h/2)
                b.el.has_label=b.key=='quality' and b.w>b.h
                b.el:set_coordinates(x,y,x+b.w,y+b.h)
                x=x+b.w
                if b.slider then
                    owner.dock.slider={ax=x+round(3*s),bx=x+b.slider-round(11*s),ay=y,by=y+b.h}
                    x=x+b.slider
                end
                x=x+row.gap
            end
        end
    end
end

-- A diffused contact shadow, translucent graphite and a curved specular edge.
-- The three shader coordinates stay fixed on hover. No decoder or frame access.
local function capsule(ass,row,s,a,main)
    if row.w<1 then return end
    local x,y,b,r=row.ax,row.ay,row.bx,row.by
    local radius=min((r-y)/2,(b-x)/2)
    local soft=frost.collect(x,y,b,r,radius,a)
    local edge=max(.8,.88*s)
    ass:rect(x+3*s,y+4*s,b-3*s,r+5*s,{color='050404',radius=radius,opacity=.36*a,blur=5*s})
    ass:rect(x,y,b,r,{color='211D1B',radius=radius,border=edge,border_color='FCF9F6',
        opacity={primary=a*(soft and .54 or .71),border=a*.24}})
    local function layer(from,to,fill,stroke)
        ass:rect(x,y,b,r,{radius=radius,color='FFFDFC',border=edge,border_color='FFFFFF',
            opacity={primary=a*fill,border=a*stroke},clip=clip(x-3*s,from,b+3*s,to)})
    end
    layer(y-3*s,y+2*s,.085,.38)
    layer(y+2*s,y+7*s,.057,.105)
    layer(y+7*s,y+14*s,.037,.06)
    layer(y+14*s,(r+y)/2,main and .022 or .016,.02)
    layer(r-3*s,r+3*s,.024,.115)
    ass:rect(x+2*s,y+2*s,b-2*s,r-2*s,{color='FFFFFF',opacity={primary=.02*a,border=.12*a},
        radius=max(1,radius-2*s),border=1.6*s,border_color='FFFFFF',blur=2.1*s})
end

function D.set_volume(owner,x)
    local box=owner.dock and owner.dock.slider
    if not box or not state.volume_max or abs(x)==math.huge then return end
    local maxvolume=math.min(100,state.volume_max)
    local v=round(clamp(0,(x-box.ax)/max(1,box.bx-box.ax),1)*maxvolume)
    if v~=state.volume then mp.commandv('set','volume',v) end
end

local function slider(owner,ass,g,a,box)
    local x,b,y,s=box.ax,box.bx,g.cy,g.s
    local active=owner.volume_pressed or not cursor.hidden and point_collides_with(cursor,box)
    local gain=(state.volume or 0)/max(1,min(100,state.volume_max or 100))
    local t=x+(b-x)*clamp(0,gain,1)
    local h=(active and 4 or 3.2)*s
    local ink=state.mute and 'C9C6C4' or gain>1 and config.color.match or 'FFFFFF'
    ass:rect(x,y-h/2,b,y+h/2,{radius=h*.5,color='FFFFFF',opacity=.25*a})
    if t>x then ass:rect(x,y-h/2,t,y+h/2,{radius=min(h*.5,(t-x)/2),color=ink,opacity=a*(state.mute and .45 or .95)}) end
    ass:circle(t,y,(active and 5 or 3.8)*s,{color=ink,opacity=a})
    cursor:zone('primary_down',box,function()
        owner.volume_pressed=true
        D.set_volume(owner,cursor.x)
        cursor:once('primary_up',function()owner.volume_pressed=false; request_render()end)
    end)
    for _,dir in ipairs({-1,1}) do
        cursor:zone(dir>0 and 'wheel_up' or 'wheel_down',box,function()
            mp.commandv('set','volume',clamp(0,(state.volume or 0)+dir*options.volume_step,state.volume_max or 100))
        end)
    end
    if active then
        local pos=clamp(x,cursor.x,b)
        ass:tooltip({ax=pos,bx=pos,ay=g.ay-6*s,by=box.by},round(state.volume or 0)..'%',{size=15*s,bold=true})
    end
end

function D.draw(owner,ass,g,a)
    if not owner.dock then return end
    local rows=owner.dock.groups
    -- Give the central controls first choice if a title or a tooltip also wants blur.
    capsule(ass,rows[2],g.s,a,true)
    capsule(ass,rows[1],g.s,a,false)
    capsule(ass,rows[3],g.s,a,false)
    if owner.dock.slider then slider(owner,ass,g,a,owner.dock.slider) end
    for _,row in ipairs({rows[1],rows[3]}) do
        local last
        for _,b in ipairs(row) do
            if b.el.enabled then
                if last and (b.key=='quality' or b.key=='fullscreen') then
                    local x=round(b.el.ax-row.gap/2)
                    ass:rect(x,g.cy-9*g.s,x+max(1,round(.8*g.s)),g.cy+9*g.s,{color=fg,opacity=a*.2})
                end
                last=b
            end
        end
    end
end
return D

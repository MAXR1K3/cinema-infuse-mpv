-- Cinema's built-in vector icons. Build paths once on a 24 x 24 grid.
-- All contours share one winding direction except intentional cutouts.
-- Each icon uses a single ASS event, including at fractional DPI scales.
local I = {}
local function coords(...)
    local a = {...}
    for i, n in ipairs(a) do a[i] = math.floor(n * 8 + .5) end
    return table.concat(a, ' ')
end

local function dot(x, y, r, hole)
    local k = r * .552285
    local h, b = hole and -r or r, hole and -k or k
    return ' m '..coords(x, y-r)..' b '..coords(
        x+b,y-r, x+h,y-k, x+h,y, x+h,y+k, x+b,y+r, x,y+r,
        x-b,y+r, x-h,y+k, x-h,y, x-h,y-k, x-b,y-r, x,y-r)
end
local function ring(x, y, r, w)
    return dot(x,y,r)..dot(x,y,r-(w or 1.85),true)
end

-- A capsule with round caps, independent of libass border scaling.
local function line(x, y, u, v, w)
    local dx, dy = u-x, v-y
    local f = (w or 1.9) * .5 / math.sqrt(dx*dx + dy*dy)
    local a, b = dx*f, dy*f
    local i, j = a*4/3, b*4/3
    return ' m '..coords(x+b,y-a)..' l '..coords(u+b,v-a)..
        ' b '..coords(u+b+i,v-a+j, u-b+i,v+a+j, u-b,v+a)..
        ' l '..coords(x-b,y+a)..' b '..coords(x-b-i,y+a-j, x+b-i,y-a-j, x+b,y-a)
end
local function stroke(...)
    local p, out = {...}, {}
    for i=1,#p-2,2 do out[#out+1]=line(p[i],p[i+1],p[i+2],p[i+3]) end
    return table.concat(out)
end

-- Rounded rectangles, optionally outlined. Inner contours wind backwards.
local function box(x, y, u, v, r, w)
    local k = r*.552285
    local out = ' m '..coords(x+r,y)..' l '..coords(u-r,y)..
        ' b '..coords(u-r+k,y, u,y+r-k, u,y+r)..' l '..coords(u,v-r)..
        ' b '..coords(u,v-r+k, u-r+k,v, u-r,v)..' l '..coords(x+r,v)..
        ' b '..coords(x+r-k,v, x,v-r+k, x,v-r)..' l '..coords(x,y+r)..
        ' b '..coords(x,y+r-k, x+r-k,y, x+r,y)
    if w then
        x,y,u,v = x+w,y+w,u-w,v-w
        r = math.max(.2,r-w)
        k = r*.552285
        out = out..' m '..coords(x+r,y)..' b '..coords(x+r-k,y, x,y+r-k, x,y+r)..
            ' l '..coords(x,v-r)..' b '..coords(x,v-r+k, x+r-k,v, x+r,v)..
            ' l '..coords(u-r,v)..' b '..coords(u-r+k,v, u,v-r+k, u,v-r)..
            ' l '..coords(u,y+r)..' b '..coords(u,y+r-k, u-r+k,y, u-r,y)
    end
    return out
end

local function path(s)
    return ' '..s:gsub('%-?[%d.]+',function(n) return math.floor(tonumber(n)*8+.5) end)
end
local function mirror(s)
    local x = false
    return (s:gsub('%d+',function(n)
        x = not x
        if x then return 192-tonumber(n) end
        return n
    end))
end

-- Playback. The skip buttons have a stop bar. The seek buttons include
-- a drawn "10", so their action is legible even with no font installed.
I.play_arrow = path('m 5 5 b 5 3.2 6.4 2.5 8 3.4 l 20 10.4 b 21.4 11.2 21.4 12.8 20 13.6 l 8 20.6 b 6.4 21.5 5 20.8 5 19')
I.pause = box(5.2,3.8,10.1,20.2,1.4)..box(13.9,3.8,18.8,20.2,1.4)
I.stop = box(4,4,20,20,2.4)
I.skip_next = path('m 4 5.7 b 4 4.65 5 4.25 5.9 4.9 l 14.5 11.1 b 15.2 11.6 15.2 12.4 14.5 12.9 l 5.9 19.1 b 5 19.75 4 19.35 4 18.3')..box(17,4.7,20.1,19.3,1)
I.skip_previous = mirror(I.skip_next)
I.fast_forward = path('m 3 5.5 l 12 12 3 18.5 m 12 5.5 l 21.3 12 12 18.5')
I.fast_rewind = mirror(I.fast_forward)
local loop = path('m 11.5 4.1 b 17.9 3.8 22 8.1 22 13.1 b 22 18.4 17.7 22.5 12 22.5 b 6.4 22.5 2 18.6 2 13.1 b 2 10.9 2.6 9 3.9 7.4 b 4.7 6.4 6.1 7.5 5.4 8.5 b 4.4 9.9 3.9 11.2 3.9 13.1 b 3.9 17.2 7.4 20.6 12 20.6 b 16.8 20.6 20.1 17.2 20.1 13.1 b 20.1 9 16.7 5.7 11.5 6 m 12.3 1 l 12.3 9 7.2 5')
local ten = line(7.5,11.8,9.2,10.5,1.5)..line(9.2,10.5,9.2,16.3,1.6)..box(11.5,9.7,17,17.1,2.65,1.48)
I.replay_10 = loop..ten
I.forward_10 = mirror(loop)..ten
I.play_circle_outline = ring(12,12,10)..path('m 10 7.4 l 17 12 10 16.6')
I.not_started = I.play_circle_outline
I.autorenew = loop
I.refresh = loop
I.history = loop..stroke(12,10,12,13,15,15)
I.restore = I.history
I.schedule = ring(12,12,10)..stroke(12,6.6,12,12,15.7,14.4)

-- Controls and their alternate states.
I.menu = line(3,5.6,21,5.6,2.2)..line(3,12,21,12,2.2)..line(3,18.4,16,18.4,2.2)
I.playlist_play = line(3,5.5,19,5.5,2.1)..line(3,11.5,12,11.5,2.1)..line(3,17.5,10,17.5,2.1)..
    path('m 14.5 10.5 b 14.5 9.7 15.2 9.5 15.9 10 l 22 14.2 b 22.6 14.6 22.6 15.3 22 15.7 l 15.9 19.9 b 15.2 20.4 14.5 20.2 14.5 19.4')
I.playlist_add = line(3,5,19,5)..line(3,11,11,11)..line(3,17,10,17)..line(13,15,21,15)..line(17,11,17,19)
I.view_list = dot(4,5.5,1.35)..dot(4,12,1.35)..dot(4,18.5,1.35)..line(9,5.5,21,5.5)..line(9,12,21,12)..line(9,18.5,21,18.5)
I.list_alt, I.library_books, I.queue_music = I.view_list, I.view_list, I.playlist_play
I.auto_awesome = path('m 9.6 3.5 b 11.2 10 11.6 10.5 18 12.3 b 11.6 14.1 11.2 14.6 9.6 21.5 b 8 14.6 7.6 14.1 1 12.3 b 7.6 10.5 8 10 9.6 3.5 m 18.4 1 l 19.6 4.4 23 5.6 19.6 6.8 18.4 10.2 17.2 6.8 13.8 5.6 17.2 4.4 m 18.6 14.6 l 19.6 17.2 22.2 18.2 19.6 19.2 18.6 21.8 17.6 19.2 15 18.2 17.6 17.2')
I.closed_caption = box(1.7,4.1,22.3,19.9,3.8,1.95)..line(6.1,11,8.2,11,1.65)..line(11.2,11,17.8,11,1.65)..line(6.1,14.4,13.2,14.4,1.65)..line(16.2,14.4,17.8,14.4,1.65)
I.subtitles = I.closed_caption
I.graphic_eq = line(3,10,3,14,2.1)..line(7.5,6.8,7.5,17.2,2.1)..line(12,3,12,21,2.1)..line(16.5,7.5,16.5,16.5,2.1)..line(21,9.3,21,14.7,2.1)
I.volume_mute = path('m 2 9.6 b 2 8.9 2.6 8.4 3.2 8.4 l 6.2 8.4 11 4.5 b 11.9 3.7 13 4.2 13 5.2 l 13 18.8 b 13 19.8 11.9 20.3 11 19.5 l 6.2 15.6 3.2 15.6 b 2.6 15.6 2 15.1 2 14.4')
I.volume_down = I.volume_mute..path('m 15.5 8.9 b 14.7 7.8 16.1 6.8 16.9 7.6 b 19.3 10.2 19.3 13.8 16.9 16.4 b 16.1 17.2 14.7 16.2 15.5 15.1 b 17 13.3 17 10.7 15.5 8.9')
I.volume_up = I.volume_down..path('m 18.6 5.8 b 17.7 4.8 19 3.5 20 4.5 b 24.2 8.8 24.2 15.2 20 19.5 b 19 20.5 17.7 19.2 18.6 18.2 b 22.1 14.7 22.1 9.3 18.6 5.8')
I.volume_off = I.volume_mute..line(16.4,9.3,21.8,14.7)..line(16.4,14.7,21.8,9.3)
I.fullscreen = stroke(3,9,3,4,8,4)..stroke(16,4,21,4,21,9)..stroke(3,15,3,20,8,20)..stroke(16,20,21,20,21,15)
I.fullscreen_exit = stroke(3,9,8,9,8,4)..stroke(16,4,16,9,21,9)..stroke(3,15,8,15,8,20)..stroke(16,20,16,15,21,15)
I.close_fullscreen, I.crop_free = I.fullscreen_exit, I.fullscreen

-- Window chrome, selection and navigation.
I.close = line(5,5,19,19,2.1)..line(5,19,19,5,2.1)
I.check = stroke(3.8,12.4,9.3,17.7,20.2,6.6)
I.done = I.check
I.crop_square = box(4,4,20,20,2.8,1.9)
I.filter_none = box(7,3,21,17,2.5,1.8)..stroke(3,8,3,21,16,21)
I.push_pin = path('m 7 3 l 17 3 17 5 16 5 16 11 19 14 19 15.5 13 15.5 13 20.5 12 22 11 20.5 11 15.5 5 15.5 5 14 8 11 8 5 7 5')
I.remove = line(4.5,12,19.5,12)
I.minimize = I.remove
I.add = I.remove..line(12,4.5,12,19.5)
I.chevron_right, I.chevron_left = stroke(9,5.5,15.5,12,9,18.5),stroke(15,5.5,8.5,12,15,18.5)
I.expand_less, I.expand_more = stroke(5.5,15,12,8.5,18.5,15),stroke(5.5,9,12,15.5,18.5,9)
I.navigate_before, I.navigate_next = I.chevron_left, I.chevron_right
I.arrow_forward = line(3.5,12,20,12)..stroke(13,5,20,12,13,19)
I.arrow_back = mirror(I.arrow_forward)
I.arrow_upward = line(12,4,12,20.5)..stroke(5,11,12,4,19,11)
I.arrow_downward = line(12,3.5,12,20)..stroke(5,13,12,20,19,13)
I.swap_vert = stroke(4,8,8,4,12,8)..line(8,4,8,18)..stroke(12,16,16,20,20,16)..line(16,6,16,20)
I.more_horiz = dot(5,12,1.6)..dot(12,12,1.6)..dot(19,12,1.6)
I.more_vert = dot(12,5,1.6)..dot(12,12,1.6)..dot(12,19,1.6)
I.search = ring(10,10,7.8)..line(15,15,21,21,2.2)
I.zoom_in = I.search..line(7,10,13,10,1.6)..line(10,7,10,13,1.6)
I.folder = path('m 2 6 b 2 4.5 3 3.5 4.5 3.5 l 9.5 3.5 12.2 6 19.5 6 b 21 6 22 7 22 8.5 l 22 18 b 22 19.5 21 20.5 19.5 20.5 l 4.5 20.5 b 3 20.5 2 19.5 2 18 m 4 5.5 l 4 18.5 20 18.5 20 8 11.4 8 8.6 5.5')
I.folder_open = I.folder..line(3.5,10.6,20.5,10.6,1.6)
I.insert_drive_file = stroke(5,3,14,3,19,8,19,21,5,21,5,3)..stroke(13,3,13,9,19,9)
I.open_in_new = stroke(9,4,4,4,4,20,20,20,20,15)..stroke(14,3,21,3,21,10)..line(10,14,21,3)
I.file_download = stroke(12,3,12,15)..stroke(7,10,12,15,17,10)..stroke(3,16,3,20,21,20,21,16)
I.delete = stroke(5,6,6,21,18,21,19,6)..line(3,6,21,6)..line(9,3,15,3)..line(10,10,10,17,1.5)..line(14,10,14,17,1.5)
I.delete_outline = I.delete

-- Picture and sound settings.
I.tune = line(3,6,6,6)..ring(8.5,6,3,1.7)..line(11,6,21,6)..
    line(3,12,13,12)..ring(15.5,12,3,1.7)..line(18,12,21,12)..
    line(3,18,6,18)..ring(8.5,18,3,1.7)..line(11,18,21,18)
I.build = path('m 14.4 3.4 b 11.7 4.3 10.1 7.6 11 10.4 l 3.1 18.1 b 1.2 20.1 4.1 23.1 6.1 21.1 l 13.9 13.3 b 18.1 14.4 22.1 11.7 21.3 7.1 l 17.7 10.1 14.5 9.3 13.8 6.3 17.3 2.8')
I.movie = box(2,3.5,22,20.5,3,1.9)..line(3,9.7,21,9.7)..line(7,5,10,9)..line(13,5,16,9)
I.movie_filter, I.smart_display = I.movie, I.play_circle_outline
I.speed = path('m 2 18 b 0 11 5.1 5 12 5 b 18.9 5 24 11 22 18 l 19.8 18 b 21.9 12 17.7 7 12 7 b 6.3 7 2.1 12 4.2 18')..dot(12,15.5,2.1)..line(12,15.5,16.3,10.3,1.7)
I.equalizer = box(3,11,7,21,1.2)..box(10,3,14,21,1.2)..box(17,7,21,21,1.2)
I.bar_chart = I.equalizer
I.info = ring(12,12,10)..dot(12,7.7,1.25)..line(12,11.4,12,16.8,2.1)
I.info_outline, I.help_center = I.info, I.info
I.layers = stroke(2.5,8,12,3,21.5,8,12,13,2.5,8)..stroke(3,12.3,12,17,21,12.3)..stroke(3,16.3,12,21,21,16.3)
I.layers_clear = I.layers..line(3,3,21,21,2.2)
I.high_quality = box(1.5,4,22.5,20,3,1.7)..line(6,9,6,15,1.5)..line(10,9,10,15,1.5)..line(6,12,10,12,1.5)..box(12.5,8.4,18.7,15.6,2.4,1.5)..line(16,13.3,18.5,16.5,1.4)
I.hdr_on = box(1.5,4,22.5,20,3,1.75)..ring(12,12,4.65,1.5)..path('m 12 7.7 b 17.7 7.7 17.7 16.3 12 16.3')
I.aspect_ratio = box(1.5,4,22.5,20,3,1.8)..stroke(6,12,6,8.5,10,8.5)..stroke(14,15.5,18,15.5,18,12)
I.palette = ring(12,12,10)..dot(8,9,1.5)..dot(12.5,7,1.5)..dot(16.6,10,1.5)..dot(16.3,15.2,1.5)..dot(9,15.5,2.6)
I.power_settings_new = path('m 6.7 4.8 b 7.8 4 8.9 5.6 7.8 6.4 b 1.8 10.4 4.5 19.5 12 19.5 b 19.5 19.5 22.2 10.4 16.2 6.4 b 15.1 5.6 16.2 4 17.3 4.8 b 25.2 10.2 21.7 21.5 12 21.5 b 2.3 21.5 -1.2 10.2 6.7 4.8')..line(12,3,12,12,2.2)
I.keyboard = box(1,5,23,19,3,1.8)..line(8,15.3,16,15.3,1.5)
for y=9,12,3 do
    for x=5,19,3.5 do I.keyboard = I.keyboard..dot(x,y,.88) end
end
I.visibility = path('m 1 12 b 6 1.8 18 1.8 23 12 b 18 22.2 6 22.2 1 12 m 3.3 12 b 8 19.5 16 19.5 20.7 12 b 16 4.5 8 4.5 3.3 12')..dot(12,12,3.1)
I.audiotrack, I.speaker, I.headphones = I.graphic_eq, I.volume_up, I.graphic_eq
I.settings, I.linear_scale, I.filter = I.tune, I.tune, I.layers
I.language = ring(12,12,10)..line(3,12,21,12,1.6)..box(7.5,3,16.5,21,4.5,1.6)
I.explore = ring(12,12,10)..path('m 6.5 17.5 l 10.1 10.1 17.5 6.5 13.9 13.9')
I.bookmark_border = stroke(5,3,19,3,19,21,12,16.7,5,21,5,3)
I.web_asset = box(2,4,22,20,3,1.8)..line(3.2,9,20.8,9,1.7)
I.picture_in_picture_alt = box(2,4,22,20,3,1.8)..box(11.5,11,18.5,16.5,1.1)
I.forum = box(2,3,22,17,3,1.8)..path('m 6 16 l 12 16 6 22')
I.photo_camera = box(2,6,22,21,3,1.85)..ring(12,13.5,4.5,1.75)..line(9,3.8,15,3.8)
I.memory = box(5,5,19,19,2,1.9)..box(9,9,15,15,1)
for i=8,16,4 do
    I.memory = I.memory..line(i,3,i,5)..line(i,19,i,21)..line(3,i,5,i)..line(19,i,21,i)
end
I.code = stroke(8,6,2,12,8,18)..stroke(16,6,22,12,16,18)
I.text_fields = stroke(3,5,19,5)..line(10,5,10,19)..stroke(14,11,22,11)..line(18,11,18,19)
I.edit = path('m 3 21 l 4 16 16 4 20 8 8 20 m 17 3 l 19 1 23 5 21 7')
I.crop = stroke(6,3,6,18,21,18)..stroke(3,6,18,6,18,21)
I.first_page = I.chevron_left..line(4,5,4,19)
I.last_page = mirror(I.first_page)
I.show_chart = stroke(3,18,9,10,13,14,21,5)
I.vertical_align_top = stroke(6,13,12,7,18,13)..line(12,7,12,21)..line(4,3,20,3)
I['repeat'] = stroke(3,12,3,6,20,6)..stroke(17,3,20,6,17,9)..
    stroke(21,12,21,18,4,18)..stroke(7,15,4,18,7,21)
I.content_cut = ring(6,6,3.7,1.8)..ring(6,18,3.7,1.8)..line(9,8,21,20)..line(9,16,21,4)
I.storage = box(2,4,22,11,2,1.75)..box(2,13,22,20,2,1.75)..dot(6,7.5,1)..dot(6,16.5,1)
I.clear_all = line(3,6,16,6)..line(6,12,19,12)..line(9,18,22,18)
I.sync, I.rotate_left, I.rotate_right = I['repeat'], loop, mirror(loop)
I.content_copy, I.color_lens, I.format_paint = I.filter_none, I.palette, I.palette
I.gif, I.gradient, I.translate, I.format_size = I.movie, I.hdr_on, I.language, I.text_fields
I.save_alt, I.system_update_alt, I.find_in_page = I.file_download, I.file_download, I.search
I.blur_on = ''
for x=0,3 do
    for y=0,3 do
        I.blur_on = I.blur_on..dot(4.5+5*x,4.5+5*y,1.9-.3*x)
    end
end

return function(ass, x, y, size, name, opts)
    local align = opts.align or 5
    x = x + (1-(align-1)%3)*size*.5
    y = y + (math.floor((align-1)/3)-1)*size*.5
    local scale = size*100/24
    local tags = string.format('\\rDefault\\an7\\pos(%.3f,%.3f)\\fscx%.3f\\fscy%.3f\\bord%.3f\\shad0\\blur0\\1c&H%s&',
        x-size*.5,y-size*.5,scale,scale,opts.border or 0,opts.color or bgt)
    if opts.rotate then tags = tags..string.format('\\org(%.3f,%.3f)\\frz%.3f',x,y,opts.rotate) end
    if opts.border and opts.border>0 then tags = tags..'\\3c&H'..(opts.border_color or bg)..'&' end
    if opts.opacity then tags = tags..ass.opacity(nil,opts.opacity) end
    ass:new_event()
    ass.text = ass.text..'{'..tags..(opts.clip or '')..'\\p4}'..(I[name] or I.chevron_right)..'{\\p0}'
end

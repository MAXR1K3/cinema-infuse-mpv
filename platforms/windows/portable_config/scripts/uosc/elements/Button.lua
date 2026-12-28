local Cinema = require('lib/cinema')
local Element = require('elements/Element')

---@alias ButtonProps {icon: string; on_click?: function; is_clickable?: boolean; anchor_id?: string; active?: boolean; badge?: string|number; foreground?: string; background?: string; tooltip?: string}

---@class Button : Element
local Button = class(Element)

---@param id string
---@param props ButtonProps
function Button:new(id, props) return Class.new(self, id, props) --[[@as Button]] end
---@param id string
---@param props ButtonProps
function Button:init(id, props)
	self.icon = props.icon
	self.active = props.active
	self.tooltip = props.tooltip
	self.badge = props.badge
	self.foreground = props.foreground or fg
	self.background = props.background or bg
	self.is_clickable = true
	---@type fun()|nil
	self.on_click = props.on_click
	Element.init(self, id, props)
end

function Button:on_coordinates() self.font_size = round((self.by - self.ay) * 0.7) end
function Button:handle_cursor_click()
	if not self.on_click or not self.is_clickable then return end
	-- We delay the callback to next tick, otherwise we are risking race
	-- conditions as we are in the middle of event dispatching.
	-- For example, handler might add a menu to the end of the element stack, and that
	-- than picks up this click event we are in right now, and instantly closes itself.
	mp.add_timeout(0.01, self.on_click)
end

function Button:render()
	local visibility = self:get_visibility()
	if visibility <= 0 then return end
	cursor:zone('primary_click', self, function() self:handle_cursor_click() end)

	local ass = assdraw.ass_new()
	local is_hover = not cursor.hidden and self.proximity_raw<=0
	local key=self.cinema_key or ''
	local is_transport=self.primary_transport==true
	local x0,y0,x1,y1=self.ax,self.ay,self.bx,self.by
	local cx,cy,r=(x0+x1)/2,(y0+y1)/2,(y1-y0)/2
	local background,foreground=bg,self.active and config.color.match or fg
	local quality=key=='quality'
	local active_model=quality and self.rife_status and (self.rife_status:find('HDR ',1,true) or self.rife_status:find('SDR ',1,true))
	local s=Cinema.geometry().s
	if is_transport then
		foreground='1D1917'
		local fill=is_hover and 'F7FBFF' or 'F4F4F5'
		local rr=r-(is_hover and 0 or 1.5*s)
		ass:circle(cx,cy+1.6*s,rr+1.2*s,{color='050404',opacity=.40*visibility,blur=2.2*s})
		ass:circle(cx,cy,rr+2*s,{color=fg,opacity=(is_hover and .30 or .075)*visibility})
		ass:circle(cx,cy,rr,{color=fill,border=.8*s,border_color='FFFFFF',
			opacity={primary=.965*visibility,border=.86*visibility}})
	elseif is_hover or (self.active and key~='fullscreen') or active_model or (key=='rate' and state.speed~=1) then
		local hot=self.active and key~='fullscreen' or active_model or (key=='rate' and state.speed~=1)
		local ink=hot and config.color.match or 'FFFFFF'
		ass:rect(x0+1*s,y0+1*s,x1-1*s,y1-1*s,{color=ink,border=.65*s,border_color=ink,
			opacity={primary=(is_hover and .18 or .12)*visibility,border=(is_hover and .22 or .08)*visibility},radius=r-s})
	end
	if is_hover and self.tooltip then
		local anchor={ax=x0,ay=Elements:v('controls','ay',y0)-8,bx=x1,by=y1}
		local tip=self.tooltip
		if quality then tip='画质增强  ·  补帧'..(self.rife_status and '  '..self.rife_status or '') end
		if key=='chapters' then tip='章节  ·  '..#state.chapters..' 章' end
		if key=='playlist' and state.playlist_count and state.playlist_count>1 then
			tip='播放列表  ·  '..state.playlist_pos..' / '..state.playlist_count
		end
		if key=='audio' or key=='subtitles' then
			local kind=key=='audio' and 'audio' or 'sub'
			local track=mp.get_property_native('current-tracks/'..kind)
			local lang=track and require('lib/track_labels').language(track.lang)
			local label=lang or track and (track.codec or ''):upper()
			if kind=='sub' and mp.get_property_bool('sub-visibility')==false then label='已隐藏' end
			tip=(kind=='audio' and '音轨' or '字幕')..'  ·  '..(label and label~='' and ass_escape(label) or '关闭')
		end
		if is_transport then tip=state.pause and '继续播放' or '暂停' end
		if key:find('mute',1,true) then tip=(state.mute and '取消静音' or '静音')..'  ·  '..round(state.volume or 0)..'%' end
		if key=='fullscreen' then tip=state.fullscreen and '退出全屏' or '全屏' end
		ass:tooltip(anchor,tip,{size=round(15*s)})
	end
	if quality and self.has_label then
		local color=(active_model or is_hover) and config.color.match or fg
		ass:icon(cx-18*s,cy,19*s,'auto_awesome',{color=color,opacity=visibility})
		ass:txt(cx+11*s,cy,5,'画质',{size=15*s,bold=true,color=color,opacity=visibility})
		return ass
	end
	if key=='rate' then
		local rate=string.format('%.2f',state.speed):gsub('0+$',''):gsub('%.$','')
		ass:txt(cx,cy,5,rate..'×',{size=round(r*(#rate>3 and .74 or .9)),bold=true,
			color=state.speed==1 and fg or config.color.match,opacity=visibility})
		return ass
	end

	-- Badge
	local icon_clip
	if self.badge and tonumber(self.badge) and tonumber(self.badge)>1 then
		local badge_font_size = math.max(8, (self.by-self.ay)*.30)
		local badge_opts = {size = badge_font_size, color = '241A10', bold=true, opacity = visibility}
		local count=tonumber(self.badge)>99 and '99+' or tostring(self.badge)
		local badge_width = text_width(count, badge_opts)
		local width, height = math.ceil(badge_width + (badge_font_size / 7) * 2), math.ceil(badge_font_size * 0.93)
		local bx, by = self.bx-2*s, self.ay+height+s
		ass:rect(bx - width, by - height, bx, by, {
			color = config.color.match,
			radius = height/2,
			opacity = visibility,
			border = self.active and 0 or 1,
			border_color = background,
		})
		ass:txt(bx - width / 2, by - height / 2, 5, count, badge_opts)

		local clip_border = math.max(self.font_size / 20, 1)
		local clip_path = assdraw.ass_new()
		clip_path:round_rect_cw(
			math.floor((bx - width) - clip_border), math.floor((by - height) - clip_border), bx, by, 3
		)
		icon_clip = '\\iclip(' .. clip_path.scale .. ', ' .. clip_path.text .. ')'
	end

	-- Icon
	local x, y = round(self.ax + (self.bx - self.ax) / 2), round(self.ay + (self.by - self.ay) / 2)
	local icon=self.icon
	if quality then icon='auto_awesome'; foreground=active_model and config.color.match or fg end
	if key=='fullscreen' then foreground=fg; icon=state.fullscreen and 'fullscreen_exit' or 'fullscreen' end
	if key:find('mute',1,true) then icon=state.mute and 'volume_off' or state.volume<=0 and 'volume_mute' or state.volume<50 and 'volume_down' or 'volume_up' end
	local nav=key=='prev' or key=='next'
	if nav then icon=key=='prev' and 'skip_previous' or 'skip_next' end
	if is_transport and state.pause then x=x+round(1.3*s) end
	local fs=(self.by-self.ay)*(is_transport and .78 or key:find('seek ',1,true) and .72 or nav and .68 or .62)
	ass:icon(x, y, fs, icon, {
		color = foreground,
		border = 0,
		border_color = background,
		opacity = visibility,
		clip = icon_clip,
	})

	return ass
end

return Button

local Cinema = require('lib/cinema')
local Element = require('elements/Element')
local Rail = require('lib/timeline_rail')
local Edge = require('lib/rail')

---@class Timeline : Element
local Timeline = class(Element)

function Timeline:new() return Class.new(self) --[[@as Timeline]] end
function Timeline:init()
	Element.init(self, 'timeline', {render_order = 5})
	---@type false|{pause: boolean, distance: number, last: {x: number, y: number}}
	self.pressed = false
	self.obstructed = false
	self.size = 0
	self.progress_size = 0
	self.min_progress_size = 0 -- used for `flash-progress`
	self.font_size = 0
	self.top_border = 0
	self.line_width = 0
	self.progress_line_width = 0
	self.is_hovered = false
	self.has_thumbnail = false
	self.heatmap = nil

	self:decide_progress_size()
	self:update_dimensions()

	local function update_source()
		self.remote = mp.get_property('path', ''):match('^https?://') ~= nil
	end
	update_source()
	self:register_mp_event('file-loaded', function()
		update_source()
		self.heatmap = load_youtube_heatmap()
	end)
	self:register_mp_event('playback-restart', function()
		if self.scrub_timer then self.scrub_timer:kill(); self.scrub_timer = nil end
		self.sent_time = nil
		if self.scrub_time and not self.seek_timer and not self.pressed then
			self.scrub_time = nil
			request_render()
		end
	end)
	self:register_mp_event('end-file', function()
		self:cancel_gesture()
		self.remote, self.heatmap = false, nil
	end)
	self:register_disposer(function() self:cancel_gesture() end)
end

function Timeline:is_persistent()
	return not (Elements.controls and Elements.controls.reading) and Element.is_persistent(self)
end

function Timeline:get_visibility()
	if self.pressed then return 1 end
	return math.max(Elements:maybe('controls', 'get_visibility') or 0, Element.get_visibility(self))
end

function Timeline:decide_enabled()
	local previous = self.enabled
	self.enabled = not self.obstructed and state.duration ~= nil and state.duration > 0 and state.time ~= nil
	if self.enabled ~= previous then Elements:trigger('timeline_enabled', self.enabled) end
end

function Timeline:get_effective_size()
	if Elements:v('speed', 'dragging') then return self.size end
	local progress_size = math.max(self.min_progress_size, self.progress_size)
	return progress_size + math.ceil((self.size - self.progress_size) * self:get_visibility())
end

function Timeline:get_is_hovered() return self.enabled and self.is_hovered end

function Timeline:update_dimensions()
	self.size = round(options.timeline_size * state.scale)
	self.top_border = round(options.timeline_border * state.scale)
	self.line_width = round(options.timeline_line_width * state.scale)
	self.progress_line_width = round(options.progress_line_width * state.scale)
	self.font_size = math.floor(math.min((self.size + 60 * state.scale) * 0.2, self.size * 0.96) * options.font_scale)
	local window_border_size=Elements:v('window_border','size',0)
	local g=Cinema.geometry()
	self.size=round(34*g.s)
	self.font_size=round(16*g.s)
	self.ax,self.bx=g.left,g.right
	self.ay,self.by=g.y-self.size/2,g.y+self.size/2
	self.width=self.bx-self.ax
	self.chapter_size=3*g.s
	self.chapter_size_hover=7*g.s

	-- Disable if not enough space
	local available_space = display.height - window_border_size * 2 - Elements:v('top_bar', 'size', 0)
	self.obstructed = available_space < self.size + 10 or g.ay<0 or self.width<24*g.s
	self:decide_enabled()
end

function Timeline:decide_progress_size()
	self.progress_size=Edge.size()
end

function Timeline:toggle_progress() Edge.toggle() end

function Timeline:flash_progress()
	if self.enabled and options.flash_duration > 0 then
		if not self._flash_progress_timer then
			self._flash_progress_timer = mp.add_timeout(options.flash_duration / 1000, function()
				self:tween_property('min_progress_size', options.progress_size, 0)
			end)
			self._flash_progress_timer:kill()
		end

		self:tween_stop()
		self.min_progress_size = options.progress_size
		request_render()
		self._flash_progress_timer.timeout = options.flash_duration / 1000
		self._flash_progress_timer:kill()
		self._flash_progress_timer:resume()
	end
end

function Timeline:get_time_at_x(x)
	local g = Cinema.rail(self,self.size)
	return Rail.time_at_x(g, x, state.duration)
end

---@param fast? boolean
function Timeline:set_from_cursor(fast)
	if state.time and state.duration then
		mp.commandv('seek', self:get_time_at_x(cursor.x), fast and 'absolute+keyframes' or 'absolute+exact')
	end
end

function Timeline:clear_thumbnail()
	if self.has_thumbnail then
		mp.commandv('script-message-to', 'thumbfast', 'clear')
		self.has_thumbnail = false
	end
end

-- Only the handle and clocks move during a costly scrub. Replacing the
-- decoder/VapourSynth graph for every mouse sample can take many seconds.
function Timeline:cancel_deferred()
	if self.scrub_timer then self.scrub_timer:kill(); self.scrub_timer = nil end
	if self.seek_timer then self.seek_timer:kill(); self.seek_timer = nil end
	if self.preview_timer then self.preview_timer:kill(); self.preview_timer = nil end
	self.preview_x, self.preview_ready = nil, false
end

function Timeline:cancel_gesture()
	self:cancel_deferred()
	if self.pressed and self.pressed.owns_pause then mp.set_property_native('pause', false) end
	self.pressed, self.last_click, self.scrub_time, self.sent_time = false, nil, nil, nil
end

-- A remote thumbnail can open a second mpv and several HTTP ranges.
-- Do not race the main video request. Require quiet hover after a scrub.
function Timeline:preview_allowed(x)
	if self.scrub_time then return false end
	if not self.remote then return true end
	if self.pressed or self.seek_timer then return false end
	if self.preview_x ~= x then
		if self.preview_timer then self.preview_timer:kill() end
		self.preview_x, self.preview_ready = x, false
		self.preview_timer = mp.add_timeout(.45, function()
			self.preview_timer, self.preview_ready = nil, true
			request_render()
		end)
	end
	return self.preview_ready
end

function Timeline:guard_seek()
	if self.remote then return true end
	for _, filter in ipairs(mp.get_property_native('vf', {})) do
		if filter.enabled ~= false and (filter.name == 'vapoursynth' or filter.label == 'rife') then return true end
	end
	return false
end

function Timeline:commit_seek(target, path, dragged)
	if not state.duration or not target or target ~= target or not path then return end
	local now = mp.get_time()
	local rapid = self.last_click and now - self.last_click < .8
	self.last_click, self.scrub_time = now, target
	local function submit()
		self.seek_timer = nil
		if self.scrub_time ~= target or path ~= mp.get_property('path') then
			self.scrub_time = nil
			return
		end
		-- Following a click, avoid tearing down an in-flight graph for the
		-- same destination. Distinct destinations always keep their precision.
		if self.sent_time ~= target or not mp.get_property_bool('seeking', false) then
			self.sent_time = target
			if not mp.commandv('seek', target, 'absolute+exact') then
				self.sent_time, self.scrub_time = nil, nil
				request_render()
				return
			end
		end
		-- An upstream failure may never send playback-restart. Stop
		-- previewing an unconfirmed timestamp without retrying the seek.
		self.scrub_timer = mp.add_timeout(6, function()
			self.scrub_timer, self.sent_time, self.scrub_time = nil, nil, nil
			request_render()
		end)
	end
	-- The first release is immediate. Preserve remote burst protection
	-- even when a jittery pointer turns a click into a very short drag.
	if rapid and (self.remote or not dragged or self.sent_time) then
		self.seek_timer = mp.add_timeout(self.remote and .22 or .135, submit)
	else
		submit()
	end
	request_render()
end

function Timeline:wheel_seek(step)
	if not self:guard_seek() then
		mp.commandv('seek', step, config.timeline_step_flag)
	elseif not self.pressed and state.time and state.duration then
		local t = clamp(0, (self.scrub_time or state.time) + step, state.duration)
		self:cancel_deferred()
		self:clear_thumbnail()
		self:commit_seek(t, mp.get_property('path'))
	end
end

function Timeline:handle_cursor_down(chapter)
	if self.pressed or not state.duration or not state.time then return end
	local guarded = self:guard_seek()
	if chapter and not guarded then return mp.commandv('seek', chapter, 'absolute+exact') end
	self:cancel_deferred()
	local p = {pause = mp.get_property_bool('pause', state.pause), distance = 0,
		last = {x = cursor.x, y = cursor.y}, path = mp.get_property('path'), guarded = guarded, chapter = chapter}
	self.pressed, self.scrub_time = p, nil
	if guarded then
		self:clear_thumbnail()
		self.scrub_time = chapter or self:get_time_at_x(cursor.x)
	else
		if not p.pause then mp.set_property_native('pause', true); p.owns_pause = true end
		self:set_from_cursor()
	end
	request_render()
end

function Timeline:on_prop_duration() self:decide_enabled() end
function Timeline:on_prop_time() self:decide_enabled() end
function Timeline:on_prop_border() self:update_dimensions() end
function Timeline:on_prop_title_bar() self:update_dimensions() end
function Timeline:on_prop_fullormaxed()
	self:decide_progress_size()
	self:update_dimensions()
end
function Timeline:on_display() self:update_dimensions() end
function Timeline:on_options()
	self:decide_progress_size()
	self:update_dimensions()
end
function Timeline:handle_cursor_up()
	local p = self.pressed
	if not p then return end
	self.pressed = false
	if p.path == mp.get_property('path') and state.time and state.duration then
		local x = math.abs(cursor.x) < math.huge and cursor.x or p.last.x
		if p.guarded then
			local dragged = p.distance >= 4
			self:commit_seek((not dragged and p.chapter) or self:get_time_at_x(x), p.path, dragged)
		elseif p.distance > 0 and math.abs(cursor.x) < math.huge then
			self:set_from_cursor()
		end
	else
		self.scrub_time = nil
	end
	if p.owns_pause then mp.set_property_native('pause', false) end
	request_render()
end
function Timeline:on_global_mouse_leave()
	if self.pressed then self:handle_cursor_up() end
end

function Timeline:on_global_mouse_move()
	local p = self.pressed
	if not p or math.abs(cursor.x) == math.huge or not state.duration or not state.time then return end
	p.distance = p.distance + get_point_to_point_proximity(p.last, cursor)
	p.last.x, p.last.y = cursor.x, cursor.y
	if p.guarded then
		-- A tap never toggles pause or flushes a native pause checkpoint.
		if p.distance >= 4 and not p.owns_pause and not p.pause and not mp.get_property_bool('pause', false) then
			mp.set_property_native('pause', true)
			p.owns_pause = true
		end
		self.scrub_time = (p.distance < 4 and p.chapter) or self:get_time_at_x(cursor.x)
	elseif state.is_video and math.abs(cursor:get_velocity().x) / self.width * state.duration > 30 then
		self:set_from_cursor(true)
	else
		self:set_from_cursor()
	end
end


function Timeline:render()
	if self.size == 0 then
		self:clear_thumbnail()
		return
	end

	local size = self:get_effective_size()
	local visibility = self:get_visibility()
	self.is_hovered = false

	if size < 1 or Elements.curtain.opacity > 0 then
		self:clear_thumbnail()
		return
	end

	if self.proximity_raw <= 0 and size >= 12*Cinema.geometry().s then
		self.is_hovered = true
	end
	if visibility > 0 and size >= 12*Cinema.geometry().s then
		cursor:zone('primary_down', self, function()
			self:handle_cursor_down()
			cursor:once('primary_up', function() self:handle_cursor_up() end)
		end)
		if config.timeline_step ~= 0 then
			cursor:zone('wheel_down', self, function()
				self:wheel_seek(-config.timeline_step)
			end)
			cursor:zone('wheel_up', self, function()
				self:wheel_seek(config.timeline_step)
			end)
		end
	end

	local ass = assdraw.ass_new()
	local g=Cinema.geometry()
	local rail=Cinema.rail(self,size)
	local preview=self.scrub_time
	if preview then rail.playhead=rail.left+(rail.right-rail.left)*clamp(0,preview/state.duration,1) end
	-- A closed dock paints only whole physical pixel rows. No cursor targets,
	-- thumbnails, layout updates or video shaders are needed for this strip.
	if not rail.expanded then
		local y=display.height-rail.thickness
		local end_x=round(rail.playhead)
		ass:rect(0,y,display.width,display.height,{color='171616',opacity=.46})
		if options.timeline_cache then
			for _,range in ipairs(Rail.cached(state.duration,state.uncached_ranges)) do
				local x0=math.max(end_x,round(display.width*range[1]/state.duration))
				local x1=round(display.width*range[2]/state.duration)
				if x1>x0 then ass:rect(x0,y,x1,display.height,{color=fg,opacity=.39}) end
			end
		end
		if end_x>0 then ass:rect(0,y,end_x,display.height,{color=config.color.match,opacity=.98}) end
		self:clear_thumbnail()
		return ass
	end
	local text_opacity=rail.expanded and visibility or 0
	local tooltip_gap=round(6*g.s)
	local timestamp_gap=tooltip_gap
	local foreground_size=size
	local bax,bbx=rail.left,rail.right
	local bay,bby=g.y-rail.thickness/2,g.y+rail.thickness/2
	local fay,fby=bay,bby
	local function t2x(time)
		return rail.left+(rail.right-rail.left)*clamp(0,time/state.duration,1)
	end
	if rail.expanded and not Elements:v('controls','enabled',false) then
		Cinema.panel(ass,g.ax,g.ay,g.bx,g.y+18*g.s,18*g.s,visibility)
	end

	-- Youtube heatmap
	local function draw_heatmap()
		if options.timeline_heatmap ~= 'no' and self.heatmap and config.opacity.heatmap > 0 and visibility > 0 then
			local is_above = options.timeline_heatmap == 'above'
			local height = math.min(40, size / self.size * 40)
			local ax, ay = bax, is_above and (bay - height) or (bay + self.top_border)
			local bx, by = bbx, is_above and bay or bby
			local opts = {color = config.color.heatmap, opacity = config.opacity.heatmap * visibility}
			local clip_ay = is_above and (ay - 10) or ay
			opts.clip = string.format('\\clip(%d,%d,%d,%d)', ax, clip_ay, bx, by)
			ass:smooth_curve(ax, ay, bx, by, self.heatmap, opts)
		end
	end

	if rail.expanded then draw_heatmap() end

	-- Custom ranges
	for _, chapter_range in ipairs(state.chapter_ranges) do
		if rail.expanded then
			local y = rail.y + rail.thickness + 3 * state.scale
			ass:rect(t2x(chapter_range.start), y, t2x(chapter_range['end']), y + state.scale,
				{color = chapter_range.color, opacity = chapter_range.opacity, radius = state.scale / 2})
		end
	end

	-- A single track with discrete cache islands and the Cinema accent.
	-- Keeping cache on the rail avoids the old striped overlay over time labels/video.
	if rail.right > rail.left then
		local y, h = rail.y, rail.thickness
		local s=g.s
		ass:rect(rail.left-s,y-s,rail.right+s,y+h+s,{color='040404',opacity=.51*visibility,radius=h/2+s,blur=1.2*s})
		ass:rect(rail.left, y, rail.right, y + h, {color = 'F7EFEA', opacity = .26*visibility, radius = h / 2})
		if options.timeline_cache then
			for _, range in ipairs(Rail.cached(state.duration, state.uncached_ranges)) do
				local x0,x1=t2x(range[1]),t2x(range[2])
				if x1>x0 then ass:rect(x0,y,x1,y+h,{color='FFFAF8',opacity=.57*visibility,radius=math.min(h,x1-x0)/2}) end
			end
		end
		if rail.playhead > rail.left then
			local radius=math.min(rail.playhead-rail.left,h)/2
			ass:rect(rail.left,y,rail.playhead,y+h,{color=config.color.match,opacity=visibility,radius=radius})
			if rail.expanded and rail.playhead-rail.left>2*h then
				ass:rect(rail.left+h/2,y,rail.playhead,y+h*.32,{color='FFFFFF',opacity=.22*visibility,radius=h*.16})
			end
		end
		if rail.expanded and visibility > 0.25 then
			local cy, radius = y+h/2, (self.pressed and 8.5 or self.is_hovered and 7.5 or 5.5) * g.s
			ass:circle(rail.playhead,cy,radius+2.6*s,{color='171411',opacity=.32*visibility,blur=1.8*s})
			ass:circle(rail.playhead, cy, radius, {color='FFFFFF',border=.7*g.s,border_color='EFE3D0',opacity=visibility})
		end
	end

	-- Chapters
	local hovered_chapter = nil
	if rail.expanded and (config.opacity.chapters > 0 and (#state.chapters > 0 or state.ab_loop_a or state.ab_loop_b)) then
		local diamond_radius = math.min(math.max(1, foreground_size * 0.8), self.chapter_size)
		local diamond_radius_hovered = diamond_radius * 2
		local diamond_border = options.timeline_border and math.max(options.timeline_border, 1) or 1

		if diamond_radius > 0 then
			local function draw_chapter(time,radius)
				local x=t2x(time)
				if math.abs(x-rail.playhead)<9*g.s or x<=rail.left+3*g.s or x>=rail.right-3*g.s then return end
				local hovered=radius>self.chapter_size
				local gap=math.max(1,g.s*1.35)
				ass:rect(x-gap,g.y-rail.thickness/2,x+gap,g.y+rail.thickness/2,
					{color=bg,opacity=.92*visibility,radius=.55*g.s})
				if hovered then
					ass:circle(x,g.y,4*g.s,{color=config.color.match,border=g.s,border_color=bg,opacity=visibility})
				end
			end

			if #state.chapters > 0 then
				-- Find hovered chapter indicator
				local closest_delta = math.huge

				if self.proximity_raw < diamond_radius_hovered then
					for i, chapter in ipairs(state.chapters) do
						local chapter_x, chapter_y = t2x(chapter.time), g.y
						local cursor_chapter_delta = math.sqrt((cursor.x - chapter_x) ^ 2 + (cursor.y - chapter_y) ^ 2)
						if cursor_chapter_delta <= diamond_radius_hovered and cursor_chapter_delta < closest_delta then
							hovered_chapter, closest_delta = chapter, cursor_chapter_delta
							self.is_hovered = true
						end
					end
				end

				for i, chapter in ipairs(state.chapters) do
					if chapter ~= hovered_chapter then draw_chapter(chapter.time, diamond_radius) end
					local circle = {point = {x = t2x(chapter.time), y = g.y}, r = diamond_radius_hovered}
					if visibility > 0 and chapter == hovered_chapter then
						cursor:zone('primary_down', circle, function()
							self:handle_cursor_down(chapter.time)
							if self.pressed then cursor:once('primary_up', function() self:handle_cursor_up() end) end
						end)
					end
				end

				-- Render hovered chapter above others
				if hovered_chapter then
					draw_chapter(hovered_chapter.time, diamond_radius_hovered)
					timestamp_gap = tooltip_gap + round(diamond_radius_hovered)
				else
					timestamp_gap = tooltip_gap + round(diamond_radius)
				end
			end

			-- A-B loop indicators
			local has_a, has_b = state.ab_loop_a and state.ab_loop_a >= 0, state.ab_loop_b and state.ab_loop_b > 0
			local ab_radius = round(6*g.s)

			---@param time number
			---@param kind 'a'|'b'
			local function draw_ab_indicator(time, kind)
				local x = t2x(time)
				ass:new_event()
				ass:append(string.format(
					'{\\pos(0,0)\\rDefault\\an7\\blur0\\yshad0.01\\bord%f\\1c&H%s\\3c&H%s\\4c&H%s\\1a&H%X&\\3a&H00&\\4a&H00&}',
					diamond_border, fg, bg, bg, opacity_to_alpha(config.opacity.chapters)
				))
				ass:draw_start()
				ass:move_to(x, fby - ab_radius)
				if kind == 'b' then ass:line_to(x + 3, fby - ab_radius) end
				ass:line_to(x + (kind == 'a' and 0 or ab_radius), fby)
				ass:line_to(x - (kind == 'b' and 0 or ab_radius), fby)
				if kind == 'a' then ass:line_to(x - 3, fby - ab_radius) end
				ass:draw_stop()
			end

			if has_a then draw_ab_indicator(state.ab_loop_a, 'a') end
			if has_b then draw_ab_indicator(state.ab_loop_b, 'b') end
		end
	end

	if text_opacity>0 then
		local function clock(text,x,align)
			if not text then return end
			if text:match('^%-?%d%d$') then text=text:gsub('(%d%d)$','00:%1') end
			local opts={size=self.font_size*1.1,font='Segoe UI',bold=true,color='FFFFFF',opacity=text_opacity,
				border=.9*g.s,border_color='151313',shadow=.75*g.s,shadow_color='0B0B09'}
			local width=text_width(text,opts)
			opts.size=math.floor(opts.size*math.min(1,(g.clock-14*g.s)/math.max(width,1)))
			ass:txt(x,g.y,align,text,opts)
		end
		local left,right=state.time_human,state.destination_time_human
		if preview then
			left=format_time(preview,state.duration)
			if options.destination_time~='total' then
				local rate=options.destination_time=='playtime-remaining' and (state.speed or 1) or 1
				right=format_time((preview-state.duration)/rate,state.duration)
			end
		end
		clock(left,g.ax+4*g.s,4)
		clock(right,g.bx-4*g.s,6)
	end

	-- Hovered time and chapter
	local rendered_thumbnail = false
	if rail.expanded and (self.proximity_raw <= 0 or self.pressed or hovered_chapter) and not Elements:v('speed', 'dragging') then
		local cursor_x = self.pressed and preview and rail.playhead or hovered_chapter and t2x(hovered_chapter.time) or cursor.x
		local hovered_seconds = self.pressed and preview or hovered_chapter and hovered_chapter.time or self:get_time_at_x(cursor.x)

		local x=clamp(rail.left,cursor_x,rail.right)
		if math.abs(x-rail.playhead)>9*g.s then
			ass:rect(x-g.s,g.y-7*g.s,x+g.s,g.y+7*g.s,{color=fg,border=.5*g.s,border_color=bg,radius=g.s,opacity=.95})
		end
		local tooltip_anchor={ax=x,ay=g.ay-6*g.s,bx=x,by=g.by}

		-- Timestamp
		local opts = {
			size = self.font_size, offset = timestamp_gap, margin = tooltip_gap, timestamp = options.time_precision > 0,
		}
		local hovered_time_human = format_time(hovered_seconds, math.max(60,state.duration))
		local delta=round(hovered_seconds-state.time)
		if not opts.timestamp and math.abs(delta)>=1 and display.width>=525*g.s then
			local span=format_time(math.abs(delta),math.max(math.abs(delta),60))
			hovered_time_human=hovered_time_human..'   ·   '..(delta>0 and '+' or '−')..span
			opts.bold=true
		else
			opts.width_overwrite = timestamp_width(hovered_time_human, opts)
		end
		tooltip_anchor = ass:tooltip(tooltip_anchor, hovered_time_human, opts)

		-- Thumbnail
		if not thumbnail.disabled
			and self:preview_allowed(cursor_x)
			and (not self.pressed or self.pressed.distance < 5)
			and thumbnail.width ~= 0
			and thumbnail.height ~= 0
			and thumbnail.width + 24 * state.scale < display.width
			and thumbnail.height + 24 * state.scale < tooltip_anchor.ay
		then
			local border = math.ceil(4*g.s)
			local thumb_x_margin, thumb_y_margin = border + tooltip_gap, border + tooltip_gap
			local thumb_width, thumb_height = thumbnail.width, thumbnail.height
			local thumb_x = round(clamp(
				thumb_x_margin,
				cursor_x - thumb_width / 2,
				display.width - thumb_width - thumb_x_margin
			))
			local thumb_y = round(tooltip_anchor.ay - thumb_y_margin - thumb_height)
			local ax, ay = (thumb_x - border), (thumb_y - border)
			local bx, by = (thumb_x + thumb_width + border), (thumb_y + thumb_height + border)
			ass:rect(ax, ay, bx, by, {
				color = bg,
				border = 1,
				opacity = {main = config.opacity.thumbnail, border = 0.38 * config.opacity.thumbnail},
				border_color = fg,
				radius = state.radius,
			})
			local thumb_seconds = (state.rebase_start_time == false and state.start_time) and
				(hovered_seconds - state.start_time) or hovered_seconds
			mp.commandv('script-message-to', 'thumbfast', 'thumb', thumb_seconds, thumb_x, thumb_y)
			self.has_thumbnail, rendered_thumbnail = true, true
			tooltip_anchor.ay = ay
		end

		-- Chapter title
		if config.opacity.chapters > 0 and #state.chapters > 0 then
			local _, chapter = itable_find(state.chapters, function(c) return hovered_seconds >= c.time end,
				#state.chapters, 1)
			if chapter and not chapter.is_end_only then
				ass:tooltip(tooltip_anchor, chapter.title_wrapped, {
					size = self.font_size,
					offset = tooltip_gap,
					responsive = false,
					bold = true,
					width_overwrite = chapter.title_wrapped_width * self.font_size,
					lines = chapter.title_lines,
					margin = tooltip_gap,
				})
			end
		end
	end

	-- Clear thumbnail
	if not rendered_thumbnail then self:clear_thumbnail() end

	return ass
end

return Timeline

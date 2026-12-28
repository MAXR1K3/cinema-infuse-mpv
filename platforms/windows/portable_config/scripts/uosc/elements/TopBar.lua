local Cinema = require('lib/cinema')
local Element = require('elements/Element')

---@alias TopBarButtonProps {icon: string; label: string; hover_bg?: string; command: fun(); is_max?: boolean; pin?: boolean}

---@class TopBar : Element
local TopBar = class(Element)

function TopBar:new() return Class.new(self) --[[@as TopBar]] end
function TopBar:init()
	Element.init(self, 'top_bar', {render_order = 4})
	self.size = 0
	self.title_by = 1
	self.show_alt_as_main = false
	self.main_title, self.alt_title = nil, nil
	---@type table<string, string|nil>
	self.render_titles = {}
	self.fitted_titles = {}
	---@type {index: number; title: string}|nil
	self.current_chapter = nil

	local function maximized_command()
		mp.command(state.fullormaxed and 'set fullscreen no;set window-maximized no' or 'set window-maximized yes')
	end

	local close = {icon = 'close', label = '退出播放器', hover_bg = '5149DE', command = function() mp.command('quit') end}
	local max = {icon = 'crop_square', label = '最大化', command = maximized_command, is_max = true}
	local min = {icon = 'minimize', label = '最小化', command = function() mp.command('cycle window-minimized') end}
	self.buttons = options.top_bar_controls == 'left' and {close, max, min} or {min, max, close}
	self.pin = {icon = 'push_pin', label = '窗口置顶', pin = true, command = function() mp.commandv('cycle', 'ontop') end}
	self:observe_mp_property('ontop', 'bool', function(_, value)
		self.pinned = value
		request_render()
	end)

	self:register_observers()
	local function update_info()
		local parts={}
		local width,height=mp.get_property_number('width'),mp.get_property_number('height')
		local fmt=mp.get_property('video-format')
		local fps=mp.get_property_number('container-fps')
		if width and height then parts[#parts+1]=width..' × '..height end
		if fmt then parts[#parts+1]=fmt:upper() end
		if fps and fps>0 then parts[#parts+1]=string.format('%.3f',fps):gsub('0+$',''):gsub('%.$','')..' fps' end
		self.source_info=table.concat(parts,'   ·   ')
		request_render()
	end
	self:register_mp_event('file-loaded',update_info)
	self:register_mp_event('video-reconfig',update_info)
	self:decide_enabled()
	self:update_dimensions()
end

---@return string|nil
local function expand_template(template)
	-- Keep text unescaped while measuring and shortening. Escape it once, at draw time.
	local tmp = mp.command_native({'expand-text', template}):gsub('\\n', ' '):gsub('[\r\n\t]+', ' '):gsub('[\\%s]+$', ''):gsub('^%s+', '')
	return tmp ~= '' and tmp or nil
end

function TopBar:add_template_listener(template, callback)
	local props = get_expansion_props(template)
	for prop, _ in pairs(props) do
		self:observe_mp_property(prop, 'native', callback)
	end
	if not next(props) then callback() end
end

function TopBar:register_observers()
	-- Main title
	if #options.top_bar_title > 0 and options.top_bar_title ~= 'no' then
		if options.top_bar_title == 'yes' then
			local template = nil
			local function update_main_title()
				self.main_title = expand_template(template)
				self:update_render_titles()
			end
			local function remove_template_listener(callback) mp.unobserve_property(callback) end

			self:observe_mp_property('title', 'string', function(_, title)
				remove_template_listener(update_main_title)
				template = title
				if template then
					if template:sub(-6) == ' - mpv' then template = template:sub(1, -7) end
					self:add_template_listener(template, update_main_title)
				end
			end)
		elseif type(options.top_bar_title) == 'string' then
			self:add_template_listener(options.top_bar_title, function()
				self.main_title = expand_template(options.top_bar_title)
				self:update_render_titles()
			end)
		end
	end

	-- Alt title
	if #options.top_bar_alt_title > 0 and options.top_bar_alt_title ~= 'no' then
		self:add_template_listener(options.top_bar_alt_title, function()
			self.alt_title = expand_template(options.top_bar_alt_title)
			self:update_render_titles()
		end)
	end
end

function TopBar:decide_enabled()
	if options.top_bar == 'no-border' then
		self.enabled = not state.border or state.title_bar == false or state.fullscreen
	else
		self.enabled = options.top_bar == 'always'
	end
	self.enabled = self.enabled and (options.top_bar_controls or options.top_bar_title ~= 'no' or state.has_playlist)
end

-- Set titles. Both have to be passed at the same time so that they can be normalized & deduplicated.
function TopBar:update_render_titles()
	local main, alt = self.main_title, self.alt_title

	if main == 'No file' then
		main = t('No file')
	end

	-- Fall back to alt title if main is empty
	if not main or main == '' then
		main, alt = alt, nil
	end

	-- Deduplicate the main and alt titles by checking if one completely
	-- contains the other, and using only the longer one.
	if main and alt and not self.show_alt_as_main then
		local longer_title, shorter_title
		if #main < #alt then
			longer_title, shorter_title = alt, main
		else
			longer_title, shorter_title = main, alt
		end

		local escaped_shorter_title = regexp_escape(shorter_title --[[@as string]])
		if string.match(longer_title --[[@as string]], escaped_shorter_title) then
			main, alt = longer_title, nil
		end
	end

	if self.show_alt_as_main and alt and alt ~= '' then
		main, alt = alt, nil
	end

	self.render_titles.main, self.render_titles.alt = main, alt
	self:update_dimensions()
	request_render()
end

function TopBar:select_current_chapter()
	local current_chapter_index = self.current_chapter and self.current_chapter.index
	local current_chapter
	if state.time and state.chapters then
		_, current_chapter = itable_find(state.chapters, function(c) return state.time >= c.time end, #state.chapters, 1)
	end
	local new_chapter_index = current_chapter and current_chapter.index
	self.current_chapter = current_chapter -- a new file can start on the same chapter number
	if current_chapter_index ~= new_chapter_index then
		if itable_has(config.top_bar_flash_on, 'chapter') then
			self:flash()
		end
		self:update_dimensions()
	end
end

function TopBar:update_dimensions()
	local s = Cinema.geometry().s
	self.size = round(options.top_bar_size * s)
	local window_border_size = Elements:v('window_border', 'size', 0)
	self.ax = window_border_size
	self.ay = window_border_size
	self.bx = display.width - window_border_size
	-- We extend the hitbox so that people with low proximity options can still click on chapter button
	self.by = round(80*s)
end

function TopBar:toggle_title()
	if options.top_bar_alt_title_place ~= 'toggle' then return end
	self.show_alt_as_main = not self.show_alt_as_main
	self:update_render_titles()
end

function TopBar:on_prop_time()
	self:select_current_chapter()
end

function TopBar:on_prop_chapters()
	self:select_current_chapter()
end

function TopBar:on_prop_border()
	self:decide_enabled()
	self:update_dimensions()
end

function TopBar:on_prop_title_bar()
	self:decide_enabled()
	self:update_dimensions()
end

function TopBar:on_prop_fullscreen()
	self:decide_enabled()
	self:update_dimensions()
end

function TopBar:on_prop_maximized()
	self:decide_enabled()
	self:update_dimensions()
end

function TopBar:on_prop_has_playlist()
	self:decide_enabled()
	self:update_dimensions()
end

function TopBar:on_display() self:update_dimensions() end

function TopBar:on_options()
	self:decide_enabled()
	self:update_dimensions()
end

local function logo(ass,x,y,s,a)
	-- The two facets of the Cinema chevron, drawn at the same DPI as the title.
	local function face(points,color)
		ass:new_event()
		ass:append('{\\pos(0,0)\\rDefault\\an7\\bord0\\shad0\\1c&H'..color..'&}')
		ass:opacity(a)
		ass:draw_start()
		for i=1,#points,2 do
			local px,py=x+points[i]*s,y+points[i+1]*s
			if i==1 then ass:move_to(px,py) else ass:line_to(px,py) end
		end
		ass:draw_stop()
	end
	face({0,18,18,9,24,14,0,27},'3983FF')
	face({0,0,24,12,24,15,17,18,0,9},'83CEFF')
end

local function hovered(rect)
	return not cursor.hidden and point_collides_with(cursor, rect)
end

local function idle_screen(ass, g)
	local s, cx, cy = g.s, display.width/2, display.height/2
	if display.height < 270*s or display.width < 300*s then return end
	ass:rect(0, 0, display.width, display.height, {color = '141110', opacity = 1})
	logo(ass, cx-84*s, cy-66*s, 1.48*s, 1)
	ass:txt(cx-35*s, cy-47*s, 4, 'Cinema', {font = 'Segoe UI', size = 44*s, bold = true, color = fg})
	ass:txt(cx, cy+4*s, 5, '将影片拖到这里播放', {size = 17*s, color = 'D0C6C1'})

	local h, y = 44*s, cy+39*s
	local function action(x, w, icon, label, command, primary)
		local hit = {ax=x, bx=x+w, ay=y, by=y+h}
		local over = hovered(hit)
		local ink = primary and '141210' or fg
		if primary then
			ass:rect(x, y, x+w, y+h, {radius = h/2, color = over and 'AFD9FF' or config.color.match})
		else
			Cinema.panel(ass, x, y, x+w, y+h, h/2, 1, .95)
			if over then ass:rect(x, y, x+w, y+h, {radius = h/2, color = fg, opacity = .14}) end
		end
		ass:icon(x+28*s, y+h/2, 21*s, icon, {color = ink})
		ass:txt(x+w/2+13*s, y+h/2, 5, label, {size = 16*s, bold = true, color = ink})
		cursor:zone('primary_click', hit, function()
			mp.add_timeout(.01, function() mp.commandv('script-binding', 'uosc/'..command) end)
		end)
	end
	action(cx-132*s, 134*s, 'folder_open', '打开文件', 'open-file', true)
	action(cx+14*s, 118*s, 'menu', '主菜单', 'menu-blurred', false)
end

local function window_controls(self, ass, s, a, cy, left, right)
	if not options.top_bar_controls then return left, right end
	local on_left = options.top_bar_controls == 'left'
	local show_pin = display.width >= 426*s
	local size = math.min(round(36*s), (right-left-8*s)/3)
	if size < 5 then return left, right end
	local gap = 9*s
	local span = size*3 + (show_pin and (size+gap) or 0)
	local x = on_left and left or right-span
	if on_left then left = x+span+16*s else right = x-16*s end
	Cinema.panel(ass, x-4*s, cy-22*s, x+span+4*s, cy+22*s, 22*s, a, .76)

	local function divider()
		local cx = x+gap/2
		ass:rect(cx-.5*s, cy-9*s, cx+.5*s, cy+9*s, {color = fg, opacity = a*.22})
		x = x+gap
	end
	local function control(button)
		local hit = {ax=x, bx=x+size, ay=cy-size/2, by=cy+size/2}
		cursor:zone('primary_click', hit, button.command)
		local over = hovered(hit)
		local cx = x+size/2
		local active = button.pin and self.pinned
		local label, icon = button.label, button.icon
		if button.is_max then
			if state.fullscreen then icon, label = 'close_fullscreen', '退出全屏'
			elseif state.maximized then icon, label = 'filter_none', '还原窗口' end
		elseif button.pin then
			label = (active and '取消置顶' or '窗口置顶') .. '   Alt+T'
		end
		if over or active then
			ass:circle(cx, cy, size*.445, {
				color = button.hover_bg or (active and config.color.match) or fg,
				opacity = a*(button.hover_bg and .9 or over and .2 or .12),
			})
		end
		ass:icon(cx, cy, size*.54, icon, {color = active and config.color.match or fg, opacity = a})
		if over and display.height > 150*s then
			ass:tooltip(hit, label, {align = 2, offset = 12*s, size = 14*s, opacity = a})
		end
		x = x+size
	end
	if show_pin and not on_left then control(self.pin); divider() end
	for _, button in ipairs(self.buttons) do control(button) end
	if show_pin and on_left then divider(); control(self.pin) end
	return left, right
end

-- Truncate before ASS escaping so the boundary never splits a Chinese glyph or
-- an escape code. Keep only the two current rows, even during long playback.
local function fit(cache, row, text, opts, width)
	local prev = cache[row]
	if prev and prev.text == text and prev.width == width and prev.size == opts.size then return prev.value end
	local value = text
	if text_width(text, opts) > width then
		local used = text_width('…', opts)
		for i, char in utf8_iter(text) do
			used = used + text_width(char, opts)
			if used > width then
				value = text:sub(1, i-1):gsub('%s+$', '') .. '…'
				break
			end
		end
	end
	value = ass_escape(value)
	cache[row] = {text=text, width=width, size=opts.size, value=value}
	return value
end

function TopBar:render()
	local a = self:get_visibility()
	if a <= 0 then return end
	local ass, g = assdraw.ass_new(), Cinema.geometry()
	if state.is_idle then idle_screen(ass, g) end
	local s = g.s
	local pad, cy = round(18*s), round(44*s)
	local left, right = window_controls(self, ass, s, a, cy, pad, display.width-pad)
	if state.is_idle or options.top_bar_title == 'no' or right-left < 106*s then return ass end

	local title = self.render_titles.main
	if title and title:lower():match('^https?://') then title = '网络视频' end
	local chapter = self.current_chapter
	local secondary = {}
	if state.has_playlist and state.playlist_pos and state.playlist_count then
		secondary[#secondary+1] = state.playlist_pos..' / '..state.playlist_count
	end
	if chapter and chapter.title and not chapter.is_end_only then
		local next_chapter = state.chapters[chapter.index+1]
		local limit = next_chapter and next_chapter.time or state.duration
		local left_time = limit and math.max(0, limit-(state.time or 0)) or nil
		secondary[#secondary+1] = chapter.title:gsub('[\r\n\t]+', ' ')
		if left_time then
			if options.destination_time ~= 'time-remaining' then left_time = left_time/state.speed end
			secondary[#secondary+1] = '剩余 '..format_time(left_time, math.max(60,left_time))
		end
	elseif self.render_titles.alt and options.top_bar_alt_title_place == 'below' then
		secondary[#secondary+1] = self.render_titles.alt
	elseif self.source_info and self.source_info ~= '' then
		secondary[#secondary+1] = self.source_info
	end
	if not title and #secondary == 0 then return ass end
	title = title or 'Cinema'
	local sub = table.concat(secondary, '   ·   ')
	local compact = right-left < 200*s
	local main = {size=round(19*s), wrap=2, bold=true, opacity=a, color=fg}
	local small = {size=round(14*s), wrap=2, opacity=a*.94, color='E7E1DE'}
	local x = left + (compact and 16 or 49)*s
	local width = math.max(text_width(title,main), text_width(sub,small))
	local bx = math.min(right, left+display.width*.62, x+width+43*s)
	local text_end = bx-36*s
	local h = (sub ~= '' and 29 or 22)*s
	self.title_by = cy+h
	local rect = {ax=left, ay=cy-h, bx=bx, by=self.title_by}
	local over = hovered(rect)
	Cinema.panel(ass, left, cy-h, bx, cy+h, 19*s, a, config.opacity.title)
	if over then ass:rect(left, cy-h, bx, cy+h, {radius=19*s, color=fg, opacity=.09*a}) end
	if not compact then logo(ass, left+15*s, cy-11*s, .82*s, a) end
	local clip = string.format('\\clip(%d,%d,%d,%d)', round(x-1), round(cy-h), round(text_end+1), round(cy+h))
	main.clip, small.clip = clip, clip
	ass:txt(x, cy-(sub ~= '' and 9*s or 0), 4, fit(self.fitted_titles, 1, title, main, text_end-x), main)
	if sub ~= '' then ass:txt(x, cy+12*s, 4, fit(self.fitted_titles, 2, sub, small, text_end-x), small) end
	local toggle = options.top_bar_alt_title_place == 'toggle'
	ass:icon(bx-19*s, cy, 19*s, toggle and 'swap_vert' or 'expand_more', {
		color = over and config.color.match or fg, opacity = a*(over and 1 or .68),
	})
	if over and display.height > 150*s then
		local hint = toggle and '切换标题' or chapter and '查看章节' or '查看播放列表'
		ass:tooltip(rect, hint, {align = 2, offset = 8*s, size = 14*s, opacity = a})
	end
	cursor:zone('primary_click', rect, function()
		if toggle then self:toggle_title()
		elseif chapter then mp.command('script-binding uosc/chapters')
		else mp.command('script-binding uosc/playlist') end
	end)
	return ass
end

return TopBar

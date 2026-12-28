local Cinema = require('lib/cinema')
local Element = require('elements/Element')

--[[ VolumeSlider ]]

---@class VolumeSlider : Element
local VolumeSlider = class(Element)
---@param props? ElementProps
function VolumeSlider:new(props) return Class.new(self, props) --[[@as VolumeSlider]] end
function VolumeSlider:init(props)
	Element.init(self, 'volume_slider', props)
	self.pressed = false
	self.nudge_y = 0 -- vertical position where volume overflows 100
	self.draw_nudge = false
	self.border_size = 0
	self:update_dimensions()
end

function VolumeSlider:update_dimensions()
	self.border_size = math.max(0, round(options.volume_border * state.scale))
end

function VolumeSlider:get_visibility() return Elements.volume:get_visibility(self) end

function VolumeSlider:set_volume(volume)
	volume = round(volume / options.volume_step) * options.volume_step
	if state.volume == volume then return end
	mp.commandv('set', 'volume', clamp(0, volume, state.volume_max))
end

function VolumeSlider:set_from_cursor()
	local volume_fraction = (self.by - cursor.y - self.border_size) / (self.by - self.ay - self.border_size)
	self:set_volume(volume_fraction * state.volume_max)
end

function VolumeSlider:on_display() self:update_dimensions() end
function VolumeSlider:on_options() self:update_dimensions() end
function VolumeSlider:on_coordinates()
	if type(state.volume_max) ~= 'number' or state.volume_max <= 0 then return end
	self.nudge_y = self.by - round((self.by - self.ay) * (100 / state.volume_max))
	self.draw_nudge = self.ay < self.nudge_y
end
function VolumeSlider:on_global_mouse_move()
	if self.pressed then self:set_from_cursor() end
end
function VolumeSlider:handle_wheel_up() self:set_volume(state.volume + options.volume_step) end
function VolumeSlider:handle_wheel_down() self:set_volume(state.volume - options.volume_step) end

function VolumeSlider:render()
	local visibility = self:get_visibility()
	local ax, ay, bx, by = self.ax, self.ay, self.bx, self.by
	local width, height = bx - ax, by - ay

	if width <= 0 or height <= self.border_size or visibility <= 0 then return end

	cursor:zone('primary_down', self, function()
		self.pressed = true
		self:set_from_cursor()
		cursor:once('primary_up', function() self.pressed = false; request_render() end)
	end)
	cursor:zone('wheel_down', self, function() self:handle_wheel_down() end)
	cursor:zone('wheel_up', self, function() self:handle_wheel_up() end)

	local ass = assdraw.ass_new()
	local parent, cx = Elements.volume, (ax + bx) / 2
	local hover = self.pressed or self.proximity_raw <= 0
	local accent = state.volume > 100 and '799CFF' or config.color.match
	local opacity = visibility * (state.mute and .44 or 1)
	local edge = by - height * clamp(0, state.volume / state.volume_max, 1)
	local w = width * (hover and .095 or .078)
	local thumb = width * (self.pressed and .19 or hover and .17 or .145)
	Cinema.panel(ass, ax - width*.08, parent.ay, bx + width*.08, parent.by, width*.58, visibility, .79)
	ass:txt(cx, parent.ay + width*.48, 5, tostring(round(state.volume)) .. '%', {
		size = width * (state.volume >= 100 and .32 or .36), font = 'Segoe UI', bold = true,
		color = (hover or state.volume > 100) and accent or fg, opacity = visibility,
	})
	ass:rect(cx - w, ay, cx + w, by, {color = fg, radius = w, opacity = .2 * visibility})
	if edge < by then
		ass:rect(cx - w, edge, cx + w, by, {
			color = config.color.match, radius = math.min(w, (by - edge)/2), opacity = opacity,
		})
	end
	if self.draw_nudge then
		-- 100% is the reference level. Only the extra gain uses the warmer colour.
		if edge < self.nudge_y then
			ass:rect(cx - w, edge, cx + w, self.nudge_y, {color = accent, opacity = opacity})
		end
		local tick = math.max(.65, width*.02)
		for _, sign in ipairs({-1, 1}) do
			local tx = cx + sign * width * .27
			ass:rect(tx - width*.06, self.nudge_y - tick, tx + width*.06, self.nudge_y + tick,
				{color = fg, opacity = .68 * visibility, radius = tick})
		end
	end
	if hover then ass:circle(cx, edge, width*.26, {color = accent, opacity = .23 * visibility}) end
	ass:circle(cx, edge, thumb, {color = fg, border = width*.022, border_color = bg, opacity = visibility})

	return ass
end

--[[ Volume ]]

---@class Volume : Element
local Volume = class(Element)

function Volume:new() return Class.new(self) --[[@as Volume]] end
function Volume:init()
	Element.init(self, 'volume', {render_order = 7})
	self.size = 0
	self.mute_ay = 0
	-- The slider paints the glass under the mute icon. Give these distinct layers.
	self.slider = VolumeSlider:new({anchor_id = 'volume', render_order = self.render_order - .1})
	self:update_dimensions()
end

function Volume:destroy()
	self.slider:destroy()
	Element.destroy(self)
end

function Volume:get_visibility()
	if state.is_idle or not state.has_audio or not state.volume or (state.volume_max or 0) <= 0 then return 0 end
	return self.slider.pressed and 1 or Elements:maybe('timeline', 'get_is_hovered') and -1
		or Element.get_visibility(self)
end

function Volume:update_dimensions()
	self.size = round(options.volume_size * Cinema.geometry().s)
	local min_y = Elements:v('top_bar', 'by') or Elements:v('window_border', 'size', 0)
	local max_y = Elements:v('controls', 'ay') or Elements:v('timeline', 'ay')
		or display.height - Elements:v('window_border', 'size', 0)
	local available_height = max_y - min_y
	local max_height = available_height * 0.8
	local height = round(math.min(self.size * 8, max_height))
	self.enabled = height > self.size * 2.6 -- don't render if too small
	local margin = (self.size / 2) + Elements:v('window_border', 'size', 0)
	self.ax = round(options.volume == 'left' and margin or display.width - margin - self.size)
	self.ay = min_y + round((available_height - height) / 2)
	self.bx = round(self.ax + self.size)
	self.by = round(self.ay + height)
	self.mute_ay = self.by - self.size
	self.slider.enabled = self.enabled
	self.slider:set_coordinates(self.ax, self.ay + self.size*.98, self.bx, self.mute_ay - self.size*.14)
end

function Volume:on_display() self:update_dimensions() end
function Volume:on_prop_border() self:update_dimensions() end
function Volume:on_prop_title_bar() self:update_dimensions() end
function Volume:on_prop_volume_max() self:update_dimensions() end
function Volume:on_controls_reflow() self:update_dimensions() end
function Volume:on_options() self:update_dimensions() end

function Volume:render()
	local visibility = self:get_visibility()
	if visibility <= 0 then return end

	-- Reset volume on secondary click
	cursor:zone('secondary_click', self, function()
		mp.set_property_native('mute', false)
		mp.set_property_native('volume', 100)
	end)

	-- Mute button
	local mute_rect = {ax = self.ax, ay = self.mute_ay, bx = self.bx, by = self.by}
	cursor:zone('primary_down', mute_rect, function() mp.commandv('cycle', 'mute') end)
	local ass = assdraw.ass_new()
	local width_half = (mute_rect.bx - mute_rect.ax) / 2
	local height_half = (mute_rect.by - mute_rect.ay) / 2
	local icon_size = math.min(width_half, height_half) * 1.15
	local icon_name, horizontal_shift = 'volume_up', 0
	if state.mute then
		icon_name = 'volume_off'
	elseif state.volume <= 0 then
		icon_name, horizontal_shift = 'volume_mute', height_half * 0.25
	elseif state.volume <= 60 then
		icon_name, horizontal_shift = 'volume_down', height_half * 0.125
	end
	local hover = not self.slider.pressed and not cursor.hidden and point_collides_with(cursor, mute_rect)
	local cx, cy = mute_rect.ax + width_half, mute_rect.ay + height_half
	if hover or state.mute then
		ass:circle(cx, cy, width_half*.83, {
			color = state.mute and config.color.match or fg, opacity = visibility * (hover and .22 or .12),
		})
	end
	ass:icon(cx + horizontal_shift, cy, icon_size, icon_name, {
		color = (hover or state.mute) and config.color.match or fg, opacity = visibility,
	})
	return ass
end

return Volume

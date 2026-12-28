local Cinema = require('lib/cinema')
local Element = require('elements/Element')

---@class BufferingIndicator : Element
local BufferingIndicator = class(Element)

function BufferingIndicator:new() return Class.new(self) --[[@as BufferingIndicator]] end
function BufferingIndicator:init()
	Element.init(self, 'buffering_indicator', {ignores_curtain = true, render_order = 2})
	self.enabled = false
	self:decide_enabled()
end

function BufferingIndicator:decide_enabled()
	local cache = state.cache_underrun or state.cache_buffering and state.cache_buffering < 100
	local player = state.core_idle and not state.eof_reached
	if self.enabled then
		if not player or (state.pause and not cache) then self.enabled = false end
	elseif player and cache and state.uncached_ranges then
		self.enabled = true
	end
end

function BufferingIndicator:on_prop_pause() self:decide_enabled() end
function BufferingIndicator:on_prop_core_idle() self:decide_enabled() end
function BufferingIndicator:on_prop_eof_reached() self:decide_enabled() end
function BufferingIndicator:on_prop_uncached_ranges() self:decide_enabled() end
function BufferingIndicator:on_prop_cache_buffering() self:decide_enabled() end
function BufferingIndicator:on_prop_cache_underrun() self:decide_enabled() end

function BufferingIndicator:render()
	if state.is_idle or (Elements.menu and Elements.menu:is_alive()) then return end
	local ass = assdraw.ass_new()
	local cx, cy = display.width / 2, display.height / 2
	local s = math.min(Cinema.geometry().s, display.width/186, display.height/86)
	if s <= 0 then return end
	local amount = state.cache_buffering or 0
	local known = amount > 0 and amount < 100
	local w, h = (known and 84 or 66)*s, (known and 29 or 23)*s
	Cinema.panel(ass, cx-w, cy-h, cx+w, cy+h, 21*s, 1, .82)
	if known then
		-- Progress comes from the cache property observer, without a render loop.
		local left, right = cx - 63*s, cx + 63*s
		ass:txt(left, cy-5*s, 4, '正在缓冲', {size = 16*s, color = fg})
		ass:txt(right, cy-5*s, 6, math.floor(amount)..'%', {
			size = 17*s, font = 'Segoe UI', bold = true, color = config.color.match,
		})
		local width = math.max(3*s, (right-left)*amount/100)
		ass:rect(left, cy+11*s, right, cy+14*s, {color = fg, opacity = .22, radius = 1.5*s})
		ass:rect(left, cy+11*s, left+width, cy+14*s, {color = config.color.match, radius = 1.5*s})
	else
		ass:spinner(cx-39*s, cy, 22*s, {color = config.color.match})
		ass:txt(cx+14*s, cy, 5, '正在缓冲', {size = 16*s, color = fg})
	end
	return ass
end

return BufferingIndicator

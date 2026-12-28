-- Installed for Cinema proxy playback only. Publish a single enum, never a URL,
-- file path, title, series name, or account detail to the player shader selector.
if os.getenv('MPV_CINEMA_PLAYER') ~= '1' then return end
local utils = require('mp.utils')
-- Keep the tag vocabulary compatible with standalone playback, without importing it.
local labels = {}
for word in ([[
    anime animation animated cartoon cartoons アニメ アニメーション 애니메이션
    动画 動畫 动漫 動漫 动画片 動畫片 卡通 番剧 番劇 新番 国漫 國漫 日漫 美漫
    动画电影 動畫電影 动漫电影 動漫電影 动画剧集 動畫劇集 动漫剧集 動漫劇集
    国产动漫 國產動漫 国产动画 國產動畫 日本动漫 日本動漫 日韩动漫 日韓動漫
    日本动画 日本動畫 欧美动漫 歐美動漫 欧美动画 歐美動畫
]]):gmatch('%S+') do labels[word] = true end

local function label(s)
    if #s > 128 then return false end
    return labels[s:lower():match('^%s*(.-)%s*$')] == true
end

local function genres(value)
    if type(value) ~= 'table' then value = {value} end
    for _, v in ipairs(value) do
        if type(v) == 'string' and #v <= 1024 then
            local normalized = v:gsub('，', ','):gsub('、', ','):gsub('；', ',')
            for g in normalized:gmatch('[^,;/|&]+') do
                if label(g) then return true end
            end
        end
    end
    return false
end

local function tagged(s, folders)
    if type(s) ~= 'string' or #s > 16384 then return false end
    s = s:gsub('\\', '/'):gsub('【', '['):gsub('】', ']')
    if s:find('真人版', 1, true) or s:lower():find('live[ ._-]+action') then return false end
    if folders then
        for part in s:gmatch('([^/]+)/') do
            if label(part) then return true end
        end
    end
    for part in s:gmatch('%[([^%[%]]+)%]') do
        if label(part) then return true end
    end
    return false
end

local function unescape(s)
    return (s:gsub('%%(%x%x)', function(n) return string.char(tonumber(n, 16)) end))
end

local function norm(s)
    if type(s) ~= 'string' then return '' end
    return (s:gsub('\\', '/'))
end

local uuid = ('%x'):rep(8)..('%-'..('%x'):rep(4)):rep(3)..'%-'..('%x'):rep(12)
local loopback = '^(http://127%.0%.0%.1:%d+)'
local key = 'user-data/cinema/genre-session'
local function read_session(root, id, item_id)
    -- Only a validated UUID under the launcher's own local progress directory.
    local stem = root .. id
    local f = io.open(stem .. '.session.json', 'rb')
    if not f then return false end
    local raw = f:read(262145)
    f:close()
    if not raw or #raw > 262144 then return false end
    local data = utils.parse_json(raw)
    if type(data) ~= 'table' or data.id ~= id or norm(data.file) ~= stem..'.json' then return false end
    local ctx = data.context
    if type(ctx) ~= 'table' then return false end
    if item_id then
        local item = ctx.item
        return ctx.kind == 'emby' and ctx.itemId == item_id and type(item) == 'table'
            and (genres(item.genres) or tagged(item.seriesName) or tagged(item.title))
    end
    if ctx.kind ~= 'webdav' or type(ctx.itemId) ~= 'string' or #ctx.itemId > 16384 then return false end
    return tagged(unescape(ctx.itemId), true)
end

local function cinema(path)
    local origin, route = path:match(loopback..'(/.*)$')
    local expected = os.getenv('MPV_CINEMA_MEDIA_URL') or ''
    if not origin or expected:sub(1, #origin+1) ~= origin..'/' then return false end
    local file = norm(os.getenv('MPV_CINEMA_PROGRESS_FILE'))
    local root, id = file:match('^(%a:/[^:]*/)('..uuid..')%.json$')
    if not root or root:find('/../', 1, true) then return false end

    local queue, index = route:match('/series/('..uuid..')/(%d+)$')
    local item = route:match('^/stream/emby%-([^/?]+)')
    if queue then
        if norm(os.getenv('MPV_CINEMA_QUEUE_FILE')) ~= root..queue..'.queue.json' then return false end
        if route ~= (item and '/stream/emby-'..item or '')..'/series/'..queue..'/'..index then return false end
        -- The series resolver issued this opaque ID for the current queue index only.
        -- A missing or mismatched hint never falls back to episode one.
        local hint = mp.get_property_native(key, '')
        if type(hint) ~= 'string' then return false end
        id = hint:match('^('..uuid..')/'..index..'$')
        if not id then return false end
    elseif path ~= expected or not (item or route:match('^/api/webdav/stream/')) then
        return false
    end
    return read_session(root, id, item and unescape(item))
end

local output = 'user-data/cinema/content-hint'
-- Hooks run in priority order, before any file-loaded consumer or decoder probe.
mp.add_hook('on_load', 0, function()
    mp.set_property(output, '')
    mp.set_property(key, '')
end)
mp.add_hook('on_preloaded', 35, function()
    local ok, anime = pcall(cinema, mp.get_property('path', ''))
    mp.set_property(key, '')
    mp.set_property(output, ok and anime == true and 'anime' or '')
end)
mp.add_hook('on_unload', 35, function() mp.set_property(output, '') end)

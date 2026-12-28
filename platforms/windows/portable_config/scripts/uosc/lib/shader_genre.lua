-- Local tags and an optional, already classified hint. Never read a library, URL or sidecar.
local M = {}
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

local function detect()
    local path = mp.get_property('path', '')
    if path == '' then return false end
    local metadata = mp.get_property_native('metadata')
    if type(metadata) == 'table' then
        for k, v in pairs(metadata) do
            if type(k) == 'string' and k:lower():match('^genres?$') and genres(v) then return true end
        end
    end
    if not path:find('://', 1, true) then return tagged(path, true) end
    return mp.get_property_native('user-data/cinema/content-hint') == 'anime'
end

function M.animation()
    local ok, result = pcall(detect)
    return ok and result == true
end
return M

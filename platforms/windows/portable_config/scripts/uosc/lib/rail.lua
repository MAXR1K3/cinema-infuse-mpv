-- Physical OSD pixels. Read once at startup, write only on an explicit choice.
local P = {}
local path = mp.command_native({'expand-path', '~~/script-opts/cinema-rail.conf'})
local labels = {[0]='关闭', [1]='1 px', [2]='2 px'}
local last_on = 2

-- This file owns exactly one setting. Never rewrite a file with other options.
local function read(name)
    if not name then return nil end
    local f, _, err = io.open(name, 'rb')
    if not f then return nil, err == 2 or not utils.file_info(name) end
    local raw = f:read(64) or ''
    f:close()
    return tonumber(raw:match('^size=([012])\r?\n?$')), false
end

-- Windows rename does not always replace an existing target. Keep the prior
-- setting recoverable across a crash between the two renames.
local previous = path and path..'.previous'
local current = read(path) or read(previous) or 2
if current > 0 then last_on = current end
local function save(value)
    if not path or path=='' or not previous then return false end
    local old, missing = read(path)
    if not old and not missing then return false end
    if old == value then return true end
    local backup, absent = read(previous)
    if not backup and not absent then return false end
    local temp = path..'.'..tostring(mp.get_property_number('pid', 0))..'.tmp'
    if utils.file_info(temp) then return false end
    local f = io.open(temp,'wb')
    if not f then return false end
    local written = f:write('size='..value..'\n')
    local closed = f:close()
    if not written or not closed or read(temp) ~= value then
        os.remove(temp)
        return false
    end
    if old then
        if backup and not os.remove(previous) then os.remove(temp); return false end
        if not os.rename(path,previous) then os.remove(temp); return false end
    end
    if not os.rename(temp,path) then
        if old then os.rename(previous,path) end
        os.remove(temp)
        return false
    end
    if old or backup then os.remove(previous) end
    return true
end

function P.size() return current end

local function select_size(raw)
    local n = tonumber(raw)
    if not labels[n] then return end
    current = n
    if n > 0 then last_on = n end
    Elements:maybe('timeline','decide_progress_size')
    request_render()
    local ok, saved = pcall(save, n)
    local suffix = ok and saved and '' or '（仅本次生效）'
    mp.osd_message('底边进度条 · '..labels[n]..suffix,1.2)
end

mp.register_script_message('set-rail-size',select_size)
function P.toggle() select_size(current == 0 and last_on or 0) end

function P.menu()
    local rows = {}
    for _,n in ipairs({2,1,0}) do
        rows[#rows+1] = {
            title=labels[n], active=n==current,
            value={'script-message-to',mp.get_script_name(),'set-rail-size',tostring(n)},
        }
    end
    return {title='底边进度条',glyph='linear_scale',hint=labels[current],items=rows}
end

return P

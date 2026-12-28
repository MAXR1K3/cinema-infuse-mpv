-- Display-only formatting. Keep the original track, device and playlist values
-- intact for uosc's selection, clipboard, reordering and secondary-track actions.
local M = {}
local zh = t('Load') == '加载'
M.zh = zh

local languages = {
	zh = '中文', zho = '中文', chi = '中文', cmn = '普通话', yue = '粤语',
	['zh-cn'] = '简体中文', ['zh-sg'] = '简体中文', ['zh-hans'] = '简体中文', chs = '简体中文',
	['zh-tw'] = '繁體中文', ['zh-hk'] = '繁體中文（香港）', ['zh-hant'] = '繁體中文', cht = '繁體中文',
	en = '英语', eng = '英语', ja = '日语', jpn = '日语', ko = '韩语', kor = '韩语',
	fr = '法语', fre = '法语', fra = '法语', de = '德语', deu = '德语', ger = '德语',
	es = '西班牙语', spa = '西班牙语', pt = '葡萄牙语', por = '葡萄牙语', it = '意大利语', ita = '意大利语',
	ru = '俄语', rus = '俄语', th = '泰语', tha = '泰语', hi = '印地语', hin = '印地语',
	ar = '阿拉伯语', ara = '阿拉伯语', vi = '越南语', vie = '越南语', nl = '荷兰语', nld = '荷兰语',
}

local function clean(value)
	return type(value) == 'string' and trim(value:gsub('%c', ' ')) or ''
end

function M.language(value)
	local lang = clean(value):lower():gsub('_', '-')
	if lang == '' or lang == 'und' or lang == 'unk' then return nil end
	if not zh then return value end
	local base = lang:match('^([a-z]+)%-')
	return languages[lang] or (base and languages[base] and (languages[base] .. ' (' .. lang .. ')')) or value
end

local codecs = {
	h264 = 'H.264', hevc = 'HEVC', av1 = 'AV1', dvvideo = 'DV', mpeg2video = 'MPEG-2',
	eac3 = 'E-AC-3', ac3 = 'AC-3', truehd = 'TrueHD', opus = 'Opus', vorbis = 'Vorbis',
	subrip = 'SRT', hdmv_pgs_subtitle = 'PGS', dvd_subtitle = 'VobSub',
	dvb_subtitle = 'DVB', webvtt = 'WebVTT', dvb_teletext = 'Teletext',
}
local extensions = {srt=true, sub=true, ass=true, ssa=true, idx=true, sup=true, vtt=true, lrc=true,
	mka=true, m4a=true, ac3=true, eac3=true, dts=true, flac=true, aac=true, mp3=true, wav=true, ogg=true}

local function track_name(track, movie)
	local name = clean(track.title)
	if name == '' or is_protocol(name) then return '' end
	if track.external then
		name = name:match('([^/\\]+)$') or ''
		local ext = name:match('%.(%w+)$')
		if ext and extensions[ext:lower()] then name = name:sub(1, -#ext - 2) end
		if extensions[name:lower()] then name = '' end
		if movie and movie ~= '' and name:sub(1, #movie) == movie then
			local tail = name:sub(#movie + 1)
			if tail == '' or tail:match('^[%s%._%-]') then name = tail:gsub('^[%s%._%-]+', '') end
		end
	end
	return clean(name)
end

function M.track(track, movie, secondary)
	local lang = M.language(track.lang)
	local title = track_name(track, movie)
	local values = {}
	local function add(v) if v and v ~= '' then values[#values + 1] = v end end
	if title == '' or title:lower() == clean(track.lang):lower() then
		title = lang or t('Track %s', track.id)
	elseif lang and not title:find(lang, 1, true) then
		title = lang .. ' · ' .. title
	end
	if secondary and zh then add('次字幕') end
	if track.external then add(t('external')) end
	if track.forced then add(t('forced')) end
	local codec = clean(track.codec):lower()
	add(codecs[codec] or codec:upper())
	local height, width = tonumber(track['demux-h']), tonumber(track['demux-w'])
	if height and height > 0 then add(width and width > 0 and (width .. ' × ' .. height) or (height .. 'p')) end
	local fps = tonumber(track['demux-fps'])
	if fps and fps > 0 then add(string.format('%.5g fps', fps)) end
	local channels = tonumber(track['audio-channels']) or tonumber(track['demux-channel-count'])
	local layout = clean(track['demux-channels']):match('^(%d+%.%d+)')
	if layout then add(layout)
	elseif channels and channels > 0 then
		if zh and channels == 2 then add('立体声')
		else add(t(channels == 1 and '%s channel' or '%s channels', channels)) end
	end
	local hz, bitrate = tonumber(track['demux-samplerate']), tonumber(track['demux-bitrate'])
	if hz and hz > 0 then add(string.format('%.4g kHz', hz / 1000)) end
	if bitrate and bitrate >= 1000000 then add(string.format('%.3g Mb/s', bitrate / 1000000))
	elseif bitrate and bitrate > 0 then add(string.format('%.0f kb/s', bitrate / 1000)) end
	if track.default then add(t('default')) end
	return title, table.concat(values, ' · ')
end

-- Only number duplicates. Distinct sources with the same language or two
-- identically named HDMI endpoints should still be distinguishable.
function M.disambiguate(items)
	local counts = {}
	for _, row in ipairs(items) do counts[row.title] = (counts[row.title] or 0) + 1 end
	for i, row in ipairs(items) do
		if counts[row.title] > 1 then
			local number = type(row.value) == 'number' and row.value or i
			row.title = row.title .. '  #' .. number
		end
	end
end

local function playlist_name(row, entry, index)
	-- Local M3U entries may provide a better display title than the filename.
	local name = clean(entry.title)
	if name == '' then name = clean(row.title) end
	local url = is_protocol(entry.filename)
	if is_protocol(name) or url and name == clean(url_decode(entry.filename)) then
		-- Never expose the localhost queue URL, signed query or opaque session ID.
		local path = entry.filename:match('^%a[%w.+-]*://[^/?#]*/([^?#]*)')
		local leaf = path and path:match('([^/]+)$')
		name = leaf and clean(url_decode(leaf)) or ''
		if name:find('[/\\?#@]') or not has_any_extension(name, config.types.media) then name = '' end
	end
	if name:match('^%a:[/\\]') or name:match('^[/\\]') then name = name:match('([^/\\]+)$') or '' end
	local stem = name:gsub('%.%w+$', '')
	if url and (stem:match('^%d+$') and #stem > 5 or stem:match('^[%x%-]+$') and #stem >= 16
		or stem:lower() == 'stream' or stem:lower() == 'index' or stem:lower() == 'master') then name = '' end
	if name == '' then return (zh and '播放项目 ' or t('Playlist') .. ' ') .. index end
	return name
end

local chapter_names = {intro='片头', opening='片头', op='片头', ending='片尾', ed='片尾', outro='片尾',
	credits='演职员表', ['end credits']='片尾字幕', recap='前情提要', preview='预告'}

function M.decorate(kind, entries, rows)
	if kind == 'playlist' then
		for i, row in ipairs(rows) do
			row.title = playlist_name(row, entries[i], i)
			row.hint = i .. ' / ' .. #rows
		end
	elseif kind == 'chapters' then
		for i, row in ipairs(rows) do
			local key = clean(row.title):lower()
			if zh and chapter_names[key] then row.title = chapter_names[key] end
			local finish = entries[i+1] and entries[i+1].time or state.duration
			if finish and finish > entries[i].time then
				local span=math.max(60,state.duration or finish)
				row.hint = format_time(entries[i].time,span) .. ' – ' .. format_time(finish,span)
			end
		end
	elseif kind == 'audio-device-list' then
		for _, row in ipairs(rows) do
			if row.value == 'auto' then
				if zh then row.title = '自动选择' end
				row.hint = zh and '跟随系统' or t('Default')
			else
				-- Keep the full device ID in value only. WASAPI IDs are often 60+ characters.
				row.hint = (row.value:match('^([^/]+)') or ''):upper()
			end
		end
		M.disambiguate(rows)
	end
	return rows
end

return M

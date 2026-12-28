-- A decision only selects an existing picture profile. No decoder, vf, timing,
-- tone mapping or RIFE options are inherited from an mpv auto-profile here.
local M={}
local gp,gn,now=mp.get_property_native,mp.get_property_number,mp.get_time
local genre=require('lib/shader_genre')
local state_key='user-data/cinema/shader-status'
local dv_key='user-data/cinema/shader-dv'
local cfg={enabled=true,vision=true,content='auto'}
require('mp.options').read_options(cfg,'cinema-shader')
local files=require('mp.utils')
for _,name in ipairs({'CinemaVision.exe','CinemaVision.onnx'}) do
 if not files.file_info(mp.command_native({'expand-path','~~/cinema-tools/'..name})) then cfg.vision=false end
end
local s,serial={},0
-- Optional probes may be absent. Discard mpv's second error return before tonumber.
local function dv_hint()
 local value=gp(dv_key)
 return tonumber(value) or 0
end
local function read_video()
 local src,out=gp('video-dec-params',{}),gp('video-params',{})
 local w,h=src.w or out.w,src.h or out.h
 if not w or not h or w<1 or h<1 then return end
 local dv=dv_hint()
 local pq,hlg,wide=false,false,false
 for _,p in ipairs({src,out}) do
  dv=math.max(dv,tonumber(p['dovi-profile']) or 0)
  if p.colormatrix=='dolbyvision' then dv=math.max(dv,.5) end
  pq=pq or p.gamma=='pq'
  hlg=hlg or p.gamma=='hlg'
  wide=wide or p.primaries=='bt.2020' or (p['sig-peak'] or 0)>1.05 or (p['max-luma'] or 0)>203
 end
 for _,f in ipairs(gp('vf',{})) do
  if f.label=='dvtest' then dv=math.max(dv,.5) end
 end
 local d=gp('osd-dimensions',{})
 local zoom=math.min(((d.w or 0)-(d.ml or 0)-(d.mr or 0))/w,((d.h or 0)-(d.mt or 0)-(d.mb or 0))/h)
 local color=dv>0 and (dv>=1 and 'DV P'..dv or 'DV') or hlg and 'HLG' or pq and 'HDR10'
  or (wide or not (src.gamma or out.gamma)) and '广色域' or 'SDR'
 return {w=w,h=h,color=color,dv=dv,low=math.max(w,h)<=1280 and math.min(w,h)<=720,
  big=w>7000 or h>3000,zoom=zoom,can_sample=w*h<=2560*1440 and w>=192 and h>=192 and color=='SDR'}
end
function M.decide(v,kind,limited)
 if v.dv>0 then return 'native','杜比视界保护' end
 if v.big then return 'native','超高分辨率保护' end
 if v.color=='HLG' or v.color=='广色域' then return 'native',v.color..'保护' end
 if limited then return 'native','持续掉帧保护' end
 if v.color=='HDR10' then return 'NNEDI3+','HDR 保真缩放' end
 if kind=='anime' then
  if v.zoom>1.2 and v.can_sample then return v.low and 'AniSD' or 'Ani4K','动画放大' end
  return 'NNEDI3+','动画 · 保留原线条'
 end
 if v.low then return 'FSRCNNX+',kind=='real' and '真人 · 低清修复' or '低清修复' end
 return 'NNEDI3+',kind=='real' and '真人 · 自然细节' or '通用观影'
end
local function cancel()
 if s.wait then mp.commandv('script-message-to','cinema_vision','cancel') end
 s.wait=nil
end
local function reset_votes()
 s.attempts,s.anime,s.real,s.valid,s.skips=0,0,0,0,0
 s.kind,s.done,s.sent,s.retry=nil,nil,nil,nil
 s.low,s.high,s.total=1,0,0
end
local function publish()
 local note=s.note or '等待片源'
 if s.manual then note='手动 · '..(s.id or '自定义') end
 if s.status~=note then
  s.status=note
  mp.set_property(state_key,note)
 end
end
local function pin(id)
 cancel()
 s.manual=true;s.id=id
 publish()
end
function M.snapshot()
 return s.ready and not s.manual,s.note or '按片源、画面类型和窗口大小选择',s.video
end
M.pin=pin
function M.install(api)
 local function settle()
  s.since=now()
  s.bad=0;s.meter=nil
 end
 local function reconcile()
  if not s.loaded then return end
  local v=read_video()
  if not v then return end
  if s.video and (s.video.w~=v.w or s.video.h~=v.h or s.video.color~=v.color) then
   cancel();reset_votes();settle()
  end
  s.video=v
  if not s.ready then
   s.ready=true
   local id=api.current()
   -- Retain unrecognised user chains on first launch.
   if not cfg.enabled or (not id and not s.inherit) then pin(id) end
   -- Only explicit values are overrides. Unknown values retain automatic detection.
   if cfg.content=='live' then s.hint='real'
   elseif cfg.content=='anime' or genre.animation() then s.hint='anime' end
   settle()
  end
  if not v.can_sample or s.manual or s.limited then cancel() end
  local kind=s.hint or s.kind
  local id,label=M.decide(v,kind,s.limited)
  if s.unsupported and (id=='Ani4K' or id=='AniSD') then id,label='NNEDI3+','动画 · 兼容缩放' end
  if not api.available(id) then
   id=api.available('NNEDI3+') and 'NNEDI3+' or 'native'
   label=id=='native' and '内置高质量缩放' or '使用已安装的通用预设'
  end
  if not s.manual then
   if s.id~=id or api.key()~=s.expected then
    local actual=api.current()
    if actual~=id and not api.apply(id) then pin(actual);return end
    s.expected=api.key()
    if s.id~=id then settle();s.verified=false;s.misses=0 end
    s.id=id
   end
  end
  if not s.manual and not kind and cfg.vision and not s.done and not s.limited and v.can_sample then
   label='识别中'
  elseif s.manual then label='按当前片源重新选择'
  elseif s.done and not kind and v.can_sample and not s.limited then label='类型未定 · '..label end
  s.note=label..'  /  '..(id=='native' and '原生' or id)
  publish()
 end
 local timer
 local function schedule(seconds)
  if timer then timer:kill() end
  timer=mp.add_timeout(seconds,function() timer=nil;reconcile() end)
 end
 local function reset()
  if timer then timer:kill();timer=nil end
  cancel()
  s={inherit=s.ready or s.inherit,manual=not cfg.enabled}
  reset_votes()
 end
 mp.register_event('start-file',function()
  reset()
  mp.set_property(state_key,'等待片源')
  -- Remove last title's manual or animated chain before decoding the new track.
  if cfg.enabled and s.inherit and api.current()~='NNEDI3+' then api.apply('NNEDI3+') end
 end)
 local function early_dv()
  if cfg.enabled and not s.manual and dv_hint()>0 and api.current() then
   api.apply('native')
  end
 end
 mp.add_hook('on_preloaded',60,early_dv)
 mp.register_event('end-file',reset)
 mp.register_event('file-loaded',function()
  early_dv();s.loaded=true;s.track=gp('vid')
  schedule(.12)
 end)
 mp.register_event('playback-restart',function()
  if s.loaded then settle();schedule(.08) end
 end)
 mp.register_event('seek',function() cancel();settle() end)
 mp.observe_property('vid','native',function(_,id)
  if s.loaded and id and s.track and id~=s.track then
   cancel();reset_votes();s.track=id;settle();schedule(.2)
  end
 end)
 for _,p in ipairs({'video-dec-params/gamma','video-params/colormatrix','video-params/gamma','video-dec-params/w','video-dec-params/h',dv_key,'vf'}) do
  mp.observe_property(p,'native',function() if s.loaded then schedule(.12) end end)
 end
 mp.observe_property('osd-dimensions','native',function()
  if s.loaded and (s.hint=='anime' or s.kind=='anime') then schedule(.55) end
 end)
 mp.observe_property('glsl-shaders','native',function()
  if not s.loaded or s.manual or not s.expected or api.key()==s.expected then return end
  -- Account for SD / 8K auto-profile application during a reconfiguration.
  local v=read_video()
  if v and s.video and (v.w~=s.video.w or v.h~=s.video.h) then schedule(.15);return end
  pin(api.current())
 end)
 mp.register_script_message('cinema-shader-pin',function()
  if s.loaded then pin(api.current()) end
 end)
 mp.register_script_message('cinema-shader-mode',function(mode)
  if mode~='auto' or not s.loaded then return end
  cancel()
  s.manual=false;s.expected=nil;s.id=nil;s.limited=nil;s.unsupported=nil;s.verified=false;s.misses=0
  if not s.kind then reset_votes() end
  settle();reconcile()
  mp.osd_message('智能着色器  ·  '..(s.status or '等待片源'),1.8)
 end)
 mp.register_script_message('cinema-vision-result',function(token,result)
  if not s.wait or s.wait~=token or s.manual or not s.loaded then return end
  s.wait=nil
  if gp('pause') or gp('paused-for-cache') or gp('seeking') or gn('speed',1)~=1 then return end
  local value=tonumber(result)
  -- A dark title card is not a vote. Space out retries, with a hard cap
  -- even if the opening stays black or capture is unavailable.
  if result=='skip' then
   s.skips=s.skips+1
   s.retry=now()+math.min(8,2+s.skips*1.25)
  elseif value then
   s.low=math.min(s.low,value);s.high=math.max(s.high,value);s.total=s.total+value
   s.valid=s.valid+1
   s.skips=0;s.retry=nil
  end
  if value and value>=.94 then s.anime=s.anime+1 end
  if value and value<=.08 then s.real=s.real+1 end
  -- Some painted/CG scenes have a lower peak than line art. Allow a longer
  -- unanimous sequence, never a single borderline or contradictory image.
  local consensus=s.valid>=3 and s.low>=.70 and s.high>=.90 and s.total/s.valid>=.80
  if (s.anime>=2 and s.real==0 and s.low>=.5) or consensus then s.kind='anime'
  elseif s.real>=2 and s.anime==0 then s.kind='real' end
  s.done=s.kind~=nil or s.attempts>=6 or s.valid>=4 or result=='error' or (s.real>0 and s.anime>0)
  reconcile()
 end)
 -- A populated shader list does not guarantee that the renderer executed it.
 -- Check fresh frame passes twice before falling back. Do not retry in a loop.
 local function verify_animation()
  local passes=gp('vo-passes',{}).fresh or {}
  if #passes==0 then return end
  for _,p in ipairs(passes) do
   if (p.desc or ''):find('Depth-To-Space',1,true) and p.desc:find('ArtCNN',1,true) then
    s.verified=true
    return
   end
  end
  s.misses=s.misses+1
  if s.misses>=2 then s.unsupported=true;reconcile() end
 end
 local function monitor(t)
  local drops=gn('frame-drop-count',0)
  local dec=gn('decoder-frame-drop-count',0)
  local prev=s.meter
  if not prev then s.meter={time=t,drop=drops,dec=dec};return end
  local dt=t-prev.time
  if dt<.95 then return end
  local n=drops-prev.drop
  s.meter={time=t,drop=drops,dec=dec}
  local rate=gn('estimated-vf-fps') or gn('container-fps') or 24
  local severe=dt<1.6 and dec==prev.dec and n>=math.max(3,rate*dt*.09)
  s.bad=severe and s.bad+1 or 0
  -- RIFE reacts first. Only intervene if rendering continues to fall behind.
  local active=gp('user-data/cinema/rife-current','')~=''
  if s.bad>=(active and 5 or 3) and s.id~='native' then
   s.limited=true;reconcile()
   mp.osd_message('持续掉帧  ·  本片改用原生缩放',2)
  end
 end
 mp.add_periodic_timer(.5,function()
  if not s.ready or s.manual or s.limited or not s.video then return end
  if gp('pause') or gp('seeking') or gp('paused-for-cache') or gn('speed',1)~=1 then
   cancel();settle();return
  end
  local t=now()
  if s.wait and t>s.sent+4 then cancel();s.done=true;reconcile() end
  if not s.verified and (s.id=='Ani4K' or s.id=='AniSD') and t-s.since>1.5 and not timer then verify_animation() end
  if t-s.since>2.5 and s.id~='native' then monitor(t) end
  if s.manual or s.limited or s.hint or s.done or s.wait or not cfg.vision or not s.video.can_sample then return end
  if t-s.since<1.4 or (s.sent and t-s.sent<2.35) or math.abs(gn('avsync',0))>.08 then return end
  if s.retry and t<s.retry then return end
  if s.attempts>=6 then s.done=true;reconcile();return end
  serial=serial+1;s.attempts=s.attempts+1
  s.wait=tostring(serial);s.sent=t
  mp.commandv('script-message-to','cinema_vision','sample',s.wait)
 end)
end
return M

-- One mpv client, separate from uosc. Only sampled SDR frames leave the
-- decoder and only as a 192x192 RGB thumbnail via a one-shot local pipe.
local exe=mp.command_native({'expand-path','~~/cinema-tools/CinemaVision.exe'})
local dvkey='user-data/cinema/shader-dv'
local epoch,job,timeout,loaded,tag=0
local function cancel()
 epoch=epoch+1
 if timeout then timeout:kill();timeout=nil end
 if job then mp.abort_async_command(job);job=nil end
end
mp.register_event('start-file',function()
 loaded=false
 cancel()
 mp.set_property(dvkey,'')
 mp.enable_messages('debug')
end)
mp.register_event('log-message',function(e)
 if not loaded and e.text and e.text:find('Dolby Vision',1,true) then
  local p=e.text:match('Dolby Vision config record: profile (%d+)') or e.text:match('Dolby Vision %- version:.-profile: (%d+)')
  if p then mp.set_property(dvkey,p);mp.enable_messages('warn') end
 end
end)
mp.register_event('file-loaded',function() loaded=true;mp.enable_messages('warn') end)
mp.register_event('end-file',function() loaded=false;cancel();mp.enable_messages('warn') end)
mp.register_event('shutdown',cancel)
mp.register_script_message('cancel',cancel)
local function small(image)
 local data,w,h,stride=image.data,image.w,image.h,image.stride
 if image.format~='bgr0' or type(data)~='string' or not stride or stride<w*4
    or w<192 or h<192 or #data<stride*h then return end
 local floor,char,byte=math.floor,string.char,string.byte
 local out,xs={},{}
 for i=1,192 do xs[i]=4*floor((i-.5)*w/192)+1 end
 for j=1,192 do
  local y=stride*floor((j-.5)*h/192)
  for i=1,192 do
   local p=y+xs[i]
   local b,g,r=byte(data,p,p+2)
   out[#out+1]=char(33+floor(r/4),33+floor(g/4),33+floor(b/4))
  end
 end
 return table.concat(out)
end
local function allowed()
 if not loaded or mp.get_property_native(dvkey,'')~='' or mp.get_property_native('pause')
    or mp.get_property_native('seeking') or mp.get_property_native('paused-for-cache')
    or mp.get_property_number('speed',1)~=1 then return false end
 for _,prop in ipairs({'video-dec-params','video-params'}) do
  local v=mp.get_property_native(prop,{})
  if not v.w or not v.h or v.w*v.h>2560*1440 or v.colormatrix=='dolbyvision'
   or (tonumber(v['dovi-profile']) or 0)>0 or v.primaries=='bt.2020'
   or v.gamma=='pq' or v.gamma=='hlg' then return false end
 end
 return true
end
mp.register_script_message('sample',function(id)
 cancel()
 local serial=epoch
 local function reply(code)
  if serial~=epoch then return end
  cancel()
  mp.commandv('script-message-to','uosc','cinema-vision-result',id,tostring(code))
 end
 if not allowed() then reply('skip');return end
 timeout=mp.add_timeout(3,function() reply('error') end)
 job=mp.command_native_async({'screenshot-raw','video','bgr0'},function(ok,image)
  if serial~=epoch then return end
  job=nil
  if not ok or not image then reply('error');return end
  if not allowed() then reply('skip');return end
  local buf=small(image)
  if not buf then reply('error');return end
  -- Debug logging prints subprocess stdin_data verbatim. Keep pixels out of commands.
  local name=string.format('%d-%.0f-%d',mp.get_property_number('pid'),mp.get_time()*1e6,serial)
  local function send()
   if serial~=epoch then return end
   local f=io.open('\\\\.\\pipe\\CinemaVision-'..name,'wb')
   if not f then mp.add_timeout(.025,send);return end
   local sent=f:write(buf)
   f:close()
   if not sent then reply('error') end
  end
  mp.add_timeout(.025,send)
  job=mp.command_native_async({name='subprocess' ,args={exe,name},playback_only=true,capture_stdout=true,
     capture_stderr=true},function(success,r)
    if serial~=epoch then return end
    job=nil
    if not success or not r or r.status~=0 then mp.msg.warn('Classifier unavailable',r and r.status);reply('error');return end
    reply(tonumber(r.stdout) or 'skip')
  end)
 end)
end)

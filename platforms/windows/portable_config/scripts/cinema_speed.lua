-- Tap Right to seek, hold it to temporarily double playback speed.
-- Cancel on playlist changes and leave explicit speed changes intact.
local base,held,target,timer
local function release()
 if timer then timer:kill();timer=nil end
 if held and mp.get_property_number('speed')==target then mp.set_property_number('speed',base) end
 base,held,target=nil,nil,nil
end
local function handle(key)
 if key.event=='down' and not base then
  base=mp.get_property_number('speed',1)
  timer=mp.add_timeout(.32,function()
   timer=nil
   if not base or base~=mp.get_property_number('speed') or mp.get_property_native('pause') then return end
   target=math.min(base*2,math.max(base,4))
   held=true
   mp.set_property_number('speed',target)
   mp.osd_message(string.format('%.2g×',target),.8)
  end)
 elseif key.event=='up' and base then
  local tap=not held and not key.canceled
  release()
  if tap then mp.commandv('seek','5','relative') end
 elseif key.event=='press' then mp.commandv('seek','5','relative') end
end
mp.register_event('end-file',release)
mp.register_event('shutdown',release)
mp.add_key_binding(nil,'forward',handle,{complex=true})

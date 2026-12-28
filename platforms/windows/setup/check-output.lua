-- Observe actual post-filter frame duration, not the demuxer's original FPS.
local printed=false
mp.observe_property('estimated-vf-fps','number',function(_,v)
    if v and v>0 then
        mp.msg.info(string.format("CINEMA_OUTPUT %.4f",v))
        printed=true
    end
end)
mp.register_event('end-file',function()
    if not printed then mp.msg.error('Cannot measure output frames') end
end)

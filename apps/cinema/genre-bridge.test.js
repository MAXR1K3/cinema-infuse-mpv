'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {spawnSync}=require('node:child_process');

const uosc=path.resolve(__dirname,'../../platforms/windows/portable_config/scripts/uosc');
const bridge=path.join(__dirname,'genre-bridge.lua');
const standalone=path.join(uosc,'lib/shader_genre.lua');

test('shader classification does not depend on a proxy, environment or library session',()=>{
 const script=fs.readFileSync(standalone,'utf8');
 assert.doesNotMatch(script,/os\.getenv|io\.open|session\.json|127\.0\.0\.1|webdav|emby/i);
 // Neither distribution imports the other at runtime. Check that the conservative
 // tag classifier behaves the same when installed with or without the library.
 function classifier(source){
  const block=/local labels = \{\}[\s\S]+?\nlocal function tagged\([\s\S]+?\nend\n/.exec(source.replaceAll('\r\n','\n'));
  assert.ok(block);return block[0];
 }
 assert.equal(classifier(script),classifier(fs.readFileSync(bridge,'utf8')));
});

test('mpv CLI type overrides, loopback-only session checks and path fallback',{timeout:20000},t=>{
 const executable=process.env.MPV_TEST_EXE;
 if(process.platform!=='win32'||!executable||!fs.existsSync(executable)){t.skip('Windows mpv required');return;}
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cinema-hints-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'probe.lua');
 // Use real mpv script options, JSON, file I/O and Lua. Supply deterministic
 // video properties and hook ordering without loading any network resource.
 fs.writeFileSync(file,String.raw`
local base=os.getenv('TEST_HINT_ROOT')
local utils=require('mp.utils')
local host='http://127.0.0.1:18888'
local url=os.getenv('MPV_CINEMA_MEDIA_URL')
local id=os.getenv('TEST_HINT_ID')
local queue=os.getenv('TEST_HINT_QUEUE')
local expected=os.getenv('TEST_HINT_OVERRIDE')
local session=os.getenv('MPV_CINEMA_PROGRESS_FILE')
local function check()
    package.path=os.getenv('TEST_HINT_UOSC')..'/?.lua;'..package.path
    local get=mp.get_property_native
    local path,meta=url,{}
    local props={['video-params']={w=640,h=360,gamma='bt.1886'},
        ['osd-dimensions']={w=1920,h=1080},vid=1}
    local events,hooks={},{}
    local original=mp.get_property
    function mp.get_property(k,d) if k=='path' then return path end; return original(k,d) end
    function mp.get_property_native(k,d)
        if k=='metadata' then return meta end
        if props[k]~=nil then return props[k] end
        return get(k,d)
    end
    function mp.add_hook(name,priority,fn) hooks[name]=fn end
    function mp.register_event(name,fn) events[name]=fn end
    function mp.observe_property() end
    function mp.add_periodic_timer() end
    function mp.add_timeout(_,fn) fn() end
    local genre=require('lib/shader_genre')
    assert(not genre.animation(),'standalone must ignore Cinema session files')
    path='D:/Anime/episode.mkv'
    assert(genre.animation(),'local folder')
    path='D:/Anime/live-action.mkv'
    assert(not genre.animation(),'literal live-action override')
    path='https://media.example/[anime]/episode.mkv'
    assert(not genre.animation(),'do not infer genre from URL')
    meta={GENRE='Drama,Animation'}
    assert(genre.animation(),'native track genre')
    meta={}
    local selected='native'
    require('lib/shader_auto').install({
        current=function() return selected end,
        available=function() return true end,
        key=function() return selected end,
        apply=function(v) selected=v;return true end
    })
    path=expected=='live' and 'D:/Anime/test.mkv' or 'D:/test.mkv'
    events['start-file']();events['file-loaded']()
    local want=expected=='anime' and 'AniSD' or 'FSRCNNX+'
    assert(selected==want,'unexpected profile '..selected..' for '..expected)
    if expected~='auto' then return end
    dofile(os.getenv('TEST_HINT_BRIDGE'))
    local function prepare(ctx,file)
        local f=assert(io.open(base..'/'..id..'.session.json','wb'))
        assert(f:write(utils.format_json({id=id,file=file or session,context=ctx})))
        f:close()
    end
    local function hint(media,handle)
        path=media
        hooks.on_load()
        if handle then mp.set_property('user-data/cinema/genre-session',handle) end
        hooks.on_preloaded()
        return genre.animation()
    end
    local emby={kind='emby',itemId='42',item={genres={'Animation'}}}
    prepare(emby)
    assert(hint(url),'matching direct Emby session')
    assert(not hint(url..'&other=1'),'query mismatch must not reuse a session')
    assert(not hint(host..'/stream/emby-43'),'different item')
    prepare(emby,session..'.wrong')
    assert(not hint(url),'manifest path mismatch')
    prepare(emby)
    local series=host..'/stream/emby-42/series/'..queue..'/1'
    assert(hint(series,id..'/1'),'current queue item')
    assert(not hint(series,id..'/2'),'wrong queue index')
    assert(not hint(series),'no fallback to episode one')
    assert(not hint(series:gsub('18888','18889'),id..'/1'),'different origin')
    assert(not hint(series:gsub('emby%-42','emby-43'),id..'/1'),'different item id')
    prepare({kind='webdav',itemId='/Movies/%E5%8A%A8%E7%94%BB/movie.mkv'})
    local dav=host..'/series/'..queue..'/0'
    assert(hint(dav,id..'/0'),'encoded WebDAV folder')
    assert(not hint(series,id..'/1'),'wrong content provider')
    assert(not hint(dav,'../'..id..'/0'),'invalid session handle')
    assert(not hint(dav:gsub(queue:gsub('%-','%%-'),'invalid'),id..'/0'),'invalid queue')
    hooks.on_unload()
    assert(not genre.animation(),'no hint after end')
end
mp.add_timeout(0.1,function()
local ok,why=pcall(check)
if ok then print('HINT CHECK OK') else print('HINT CHECK FAILED '..tostring(why)) end
mp.commandv('quit',ok and 0 or 1)
end)
`);
 const id=randomUUID(),queue=randomUUID();
 for(const content of ['auto','anime','live','invalid']){
  const args=['--no-config','--idle=yes','--vo=null','--ao=null','--force-window=no','--no-terminal',
   '--log-file='+path.join(root,'check.log'),'--script='+file,'--script-opts-append=cinema-shader-content='+content];
  const r=spawnSync(executable,args,{timeout:4000,windowsHide:true,encoding:'utf8',env:{...process.env,
   TEST_HINT_ID:id,TEST_HINT_QUEUE:queue,TEST_HINT_ROOT:root,TEST_HINT_UOSC:uosc,
   TEST_HINT_OVERRIDE:content,TEST_HINT_BRIDGE:bridge,MPV_CINEMA_PLAYER:'1',
   MPV_CINEMA_PROGRESS_FILE:path.join(root,id+'.json'),MPV_CINEMA_QUEUE_FILE:path.join(root,queue+'.queue.json'),
   MPV_CINEMA_MEDIA_URL:'http://127.0.0.1:18888/stream/emby-42?play=sample'}});
  const log=fs.readFileSync(path.join(root,'check.log'),'utf8');
  if(r.status!==0||!log.includes('HINT CHECK OK')){
   assert.fail(log.match(/HINT CHECK FAILED .+/)?.[0]||'mpv probe failed for '+content);
  }
 }
});

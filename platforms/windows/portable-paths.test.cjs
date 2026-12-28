'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const config = path.join(__dirname, 'portable_config');
const options = fs.readFileSync(path.join(config, 'script-opts/thumbfast.conf'), 'utf8');

test('portable thumbnails have no fixed location, drive exclusion or automatic stream requests', () => {
  assert.match(options, /^mpv_path=auto$/m);
  assert.match(options, /^excluded_dir=\[\]$/m);
  assert.match(options, /^network=no$/m);
});

test('real mpv produces a thumbnail when config and media directories differ', {timeout: 20000}, t => {
  const player = process.env.MPV_TEST_EXE;
  if (process.platform !== 'win32' || !player || !fs.existsSync(player)) {
    t.skip('set MPV_TEST_EXE to a Windows mpv executable');
    return;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cinema-preview-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}));
  const profile = path.join(root, '外部 配置');
  const media = path.join(root, '独立 播放目录');
  for (const dir of ['scripts', 'script-opts']) fs.mkdirSync(path.join(profile, dir), {recursive: true});
  fs.mkdirSync(media);
  fs.copyFileSync(path.join(config, 'scripts/thumbfast.lua'), path.join(profile, 'scripts/thumbfast.lua'));
  fs.writeFileSync(path.join(profile, 'scripts/probe.lua'), [
    'local utils = require "mp.utils"',
    'if pcall(require, "ffi") then mp.msg.info("HAS_FFI") end',
    'mp.register_script_message("thumbfast-render", function(raw)',
    '  local image = utils.parse_json(raw)',
    '  local file = image and utils.file_info(image.thumbnail..".bgra")',
    '  if file and file.size > 0 and file.size == image.width * image.height * 4 then',
    '    mp.msg.info("PREVIEW_READY"); mp.commandv("quit", "0")',
    '  end',
    'end)',
    'mp.register_event("file-loaded", function()',
    '  mp.add_timeout(0.2, function() mp.commandv("script-message-to", "thumbfast", "thumb", "0.5", "", "", "probe") end)',
    'end)',
    'mp.add_timeout(5, function() mp.commandv("quit", "2") end)',
  ].join('\n'));

  // Two seconds of uncompressed synthetic video. No ffmpeg or user media required.
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.alloc(160 * 90 * 3 / 2, 128)]);
  fs.writeFileSync(path.join(media, 'clip.y4m'), Buffer.concat([
    Buffer.from('YUV4MPEG2 W160 H90 F24:1 Ip A1:1 C420jpeg\n'), ...Array(48).fill(frame)
  ]));
  const executable = path.resolve(player);
  for (const mode of ['auto', executable]) {
    fs.writeFileSync(path.join(profile, 'script-opts/thumbfast.conf'), options.replace('mpv_path=auto', () => 'mpv_path=' + mode));
    const result = spawnSync(executable, ['--config-dir=' + profile, '--vo=null', '--ao=null', '--pause',
      '--force-window=no', '--no-terminal', '--log-file=preview.log', '--', 'clip.y4m'],
      {cwd: media, windowsHide: true, timeout: 8000, env: {...process.env, TEMP: root}});
    if (result.error) throw result.error;
    const log = fs.readFileSync(path.join(media, 'preview.log'), 'utf8');
    if (mode === 'auto' && log.includes('Preview unavailable.') &&
        (!log.includes('HAS_FFI') || path.basename(executable).toLowerCase() !== 'mpv.exe')) {
      // Only LuaJIT can locate an arbitrary Windows executable outside the config tree.
      t.diagnostic('Player discovery unavailable. Checking the explicit path instead.');
      continue;
    }
    assert.equal(result.status, 0);
    assert.match(log, /PREVIEW_READY/);
  }
});

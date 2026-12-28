'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const script = fs.readFileSync(path.join(__dirname, 'Get-mpv.cmd'), 'utf8');
const archiveName = 'mpv-x86_64-20261210-git-afd386480c.7z';
const expected = '96339a3869bdbaeb4dde87bd38bada73dfdd7ac36a9b8b3139a27d947e5dc1f0';
const windows = process.platform === 'win32';
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('Windows fetcher keeps UTF-8 CRLF and restricts transfers and redirects to HTTPS', () => {
  assert.ok(script.startsWith('@echo off\r\n'));
  assert.doesNotMatch(script, /(?<!\r)\n/);
  assert.ok(script.includes(archiveName));
  assert.ok(script.includes("--proto '=https' --proto-redir '=https'"));
  assert.doesNotMatch(script, /--insecure|ExecutionPolicy|Start-Process/i);
});

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), '播放器 & 测试!-'));
  t.after(() => fs.rmSync(cwd, {force: true, recursive: true, maxRetries: 5}));
  fs.mkdirSync(path.join(cwd, 'portable_config'));
  fs.writeFileSync(path.join(cwd, 'portable_config', 'mpv.conf'), '');
  const launcher = path.join(cwd, 'Get-mpv.cmd');
  fs.writeFileSync(launcher, script);
  function run(...args) {
    // Never approve a network request. Only a supplied offline archive can install.
    const result = spawnSync(path.join(process.env.SystemRoot, 'System32', 'cmd.exe'),
      ['/D', '/C', 'Get-mpv.cmd', ...args],
      {cwd, windowsHide: true, input: 'N\r\nZ\r\n', encoding: 'utf8', timeout: 45000});
    if (result.error) throw result.error;
    assert.equal(fs.readdirSync(cwd).some(name => name.startsWith('.cinema-mpv-')), false);
    return result;
  }
  return {run, launcher, exe: path.join(cwd, 'mpv.exe'), archive: path.join(cwd, archiveName)};
}

test('declining, rejecting a corrupt archive and preserving an existing player', {skip: !windows}, t => {
  const {run, exe, archive} = fixture(t);
  assert.equal(run().status, 2);
  assert.equal(fs.existsSync(exe), false);
  fs.writeFileSync(archive, 'invalid');
  assert.equal(run('--offline').status, 1);
  assert.equal(fs.readFileSync(archive, 'utf8'), 'invalid');
  assert.equal(fs.existsSync(exe), false);
  fs.writeFileSync(exe, 'existing');
  assert.equal(run().status, 0);
  assert.equal(fs.readFileSync(exe, 'utf8'), 'existing');
});

test('offline extraction checks both hashes before installing only mpv.exe',
  {skip: !windows || !process.env.CINEMA_TEST_MPV_ARCHIVE}, t => {
    const {run, launcher, exe, archive} = fixture(t);
    fs.copyFileSync(process.env.CINEMA_TEST_MPV_ARCHIVE, archive);
    const original = hash(archive);
    fs.writeFileSync(launcher, script.replace(expected, '0'.repeat(64)));
    assert.equal(run('--offline').status, 1);
    assert.equal(fs.existsSync(exe), false);
    fs.writeFileSync(launcher, script);
    assert.equal(run('--offline').status, 0);
    assert.equal(hash(exe), expected);
    assert.equal(hash(archive), original);
    assert.deepEqual(fs.readdirSync(path.dirname(exe)).sort(),
      ['Get-mpv.cmd', archiveName, 'mpv.exe', 'portable_config'].sort());
  });

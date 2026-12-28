@echo off
setlocal EnableExtensions DisableDelayedExpansion
if exist "%~dp0mpv.exe" exit /b 0
set "bin=%SystemRoot%\System32"
set "old_cp="
for /f "tokens=2 delims=:" %%C in ('chcp') do set "old_cp=%%C"
"%bin%\chcp.com" 65001 >nul
set "cinema_root=%~dp0"
set "cinema_mode=%~1"
set "PSModulePath=%bin%\WindowsPowerShell\v1.0\Modules"
set "archive=mpv-x86_64-20261210-git-afd386480c.7z"
set "download=https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/%archive%"
set "archive_sha=f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a"
set "player_sha=96339a3869bdbaeb4dde87bd38bada73dfdd7ac36a9b8b3139a27d947e5dc1f0"
"%bin%\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$root=$env:cinema_root; $target=$root+'mpv.exe'; $source=$root+$env:archive;" ^
  "if (-not [IO.File]::Exists($root+'portable_config\mpv.conf')) { echo '请先完整解压 Cinema 独立播放器包。'; exit 1 };" ^
  "if ($env:cinema_mode) {" ^
  "  if ($env:cinema_mode -ne '--offline' -or -not [IO.File]::Exists($source)) { echo ('离线安装请在脚本旁放置 '+$env:archive+' 并运行 Get-mpv.cmd --offline。'); exit 1 };" ^
  "  echo ('离线安装   /   '+$env:archive);" ^
  "} else {" ^
  "  echo 'Cinema 播放器   /   Windows x64';" ^
  "  echo '将从 mpv.io 所列的第三方构建者 shinchiro 下载约 33 MB 的压缩包。';" ^
  "  echo $env:download; echo '校验压缩包及程序后，仅在此目录放置 mpv.exe。不会注册或自动运行。';" ^
  "  & ($env:bin+'\choice.exe') /C YN /N /M '同意下载并解压吗？ [Y] 同意   [N] 取消  ';" ^
  "  if ($LASTEXITCODE -ne 1) { echo '已取消，未下载。'; exit 2 };" ^
  "};" ^
  "$stage=$root+'.cinema-mpv-'+[guid]::NewGuid().ToString('N');" ^
  "$zip=$stage+'\mpv.7z'; $exe=$stage+'\mpv.exe';" ^
  "try {" ^
  "  [void][IO.Directory]::CreateDirectory($stage);" ^
  "  if ($env:cinema_mode) { [IO.File]::Copy($source,$zip) } else {" ^
  "    & ($env:bin+'\curl.exe') -q --proto '=https' --proto-redir '=https' --location --fail --max-redirs 8 --connect-timeout 20 --max-time 300 --retry 2 --output $zip $env:download;" ^
  "    if ($LASTEXITCODE) { throw '下载失败' };" ^
  "  };" ^
  "  echo '正在核对两个 SHA-256 校验值…';" ^
  "  if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $env:archive_sha) { throw '压缩包校验失败' };" ^
  "  & ($env:bin+'\tar.exe') -xf $zip -C $stage mpv.exe; if ($LASTEXITCODE) { throw '系统 tar 无法解压此文件' };" ^
  "  if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $env:player_sha) { throw '播放器校验失败' };" ^
  "  [IO.File]::Move($exe,$target);" ^
  "} catch { echo $_.Exception.Message; exit 1 } finally {" ^
  "  if ([IO.Directory]::Exists($stage)) { [IO.File]::Delete($zip); [IO.File]::Delete($exe); [IO.Directory]::Delete($stage) };" ^
  "};" ^
  "echo '校验通过。双击 mpv.exe 或把视频拖到它的图标上即可播放。'; exit 0"
set "result=%errorlevel%"
if "%result%"=="1" echo 也可手动下载可信构建，将 mpv.exe 放在脚本旁。
if "%result%"=="1" echo https://mpv.io/installation/
echo 按任意键关闭。
pause >nul
if defined old_cp "%bin%\chcp.com" %old_cp% >nul
exit /b %result%
@echo off
setlocal
rem Run from an x64 Visual Studio Native Tools prompt with the Windows SDK.
if "%~1"=="" goto usage
if not exist "%~f1\mpv.exe" goto usage
if not exist "%~f1\portable_config\scripts\cinema_vision.lua" goto usage
if not defined WindowsSdkDir goto usage
if not exist "%WindowsSdkDir%Include\%WindowsSDKVersion%cppwinrt\winrt\Windows.AI.MachineLearning.h" goto usage
set "OUT=%~f1\portable_config"
set "SRC=%~dp0"
set "VSDIR=%~f2"
if not exist "%OUT%\cinema-tools" mkdir "%OUT%\cinema-tools"
if not exist "%OUT%\cache\cinema-build" mkdir "%OUT%\cache\cinema-build"
pushd "%OUT%\cache\cinema-build" || exit /b 1
cl.exe /nologo /std:c++17 /O2 /MT /W4 /EHsc /I"%WindowsSdkDir%Include\%WindowsSDKVersion%cppwinrt" "%SRC%CinemaVision.cpp" /link windowsapp.lib /out:"%OUT%\cinema-tools\CinemaVision.exe"
if errorlevel 1 goto failed
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /out:"%OUT%\cinema-tools\CinemaWindow.exe" "%SRC%CinemaWindow.cs"
if errorlevel 1 goto failed
if "%~2"=="" goto done
if not exist "%VSDIR%\VapourSynth4.h" goto failed
cl.exe /nologo /std:c++17 /O2 /MD /W4 /EHsc /LD /I"%VSDIR%" "%SRC%CinemaCache.cpp" /link /out:"%OUT%\rife\CinemaCache.dll" /implib:CinemaCache.lib
if errorlevel 1 goto failed
:done
popd
exit /b 0
:failed
popd
exit /b 1
:usage
echo Usage: native\build.cmd "configured-mpv-directory" ["directory containing VapourSynth4.h"]
echo Requires x64 Visual Studio Native Tools and the Windows SDK with C++/WinRT.
exit /b 2

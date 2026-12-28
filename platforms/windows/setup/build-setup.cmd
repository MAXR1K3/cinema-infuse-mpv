@echo off
setlocal
rem Run in the VS 2022 x64 Native Tools prompt from the project root.
if "%~1"=="" exit /b 2
if not exist "%~1\VapourSynth4.h" exit /b 2
if not defined WindowsSdkDir exit /b 2
set "OUT=%CD%\dist\CinemaHelpers"
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
set "SRC=%~dp0..\native"
if not exist "%OUT%" mkdir "%OUT%"
if not exist "%OUT%\obj" mkdir "%OUT%\obj"
"%CSC%" /nologo /target:winexe /platform:x64 /codepage:65001 /optimize+ /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.FileSystem.dll /out:"%OUT%\Cinema-Setup.exe" "%~dp0Program.cs" "%~dp0SetupForm.cs"
if errorlevel 1 exit /b 1
"%CSC%" /nologo /target:winexe /platform:x64 /codepage:65001 /optimize+ /r:System.Drawing.dll /r:System.Windows.Forms.dll /out:"%OUT%\CinemaWindow.exe" "%SRC%\CinemaWindow.cs"
if errorlevel 1 exit /b 1
cl.exe /nologo /std:c++17 /O2 /MT /W4 /EHsc /I"%WindowsSdkDir%Include\%WindowsSDKVersion%cppwinrt" /Fo"%OUT%\obj\vision.obj" "%SRC%\CinemaVision.cpp" /link windowsapp.lib /out:"%OUT%\CinemaVision.exe"
if errorlevel 1 exit /b 1
cl.exe /nologo /std:c++17 /O2 /MT /W4 /EHsc /LD /I"%~f1" /Fo"%OUT%\obj\cache.obj" "%SRC%\CinemaCache.cpp" /link /out:"%OUT%\CinemaCache.dll" /implib:"%OUT%\obj\CinemaCache.lib"
exit /b %errorlevel%

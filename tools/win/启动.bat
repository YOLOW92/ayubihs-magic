@echo off
rem Ayubihs Magic by YOLOW92. Starts a tiny local web server (127.0.0.1 only) and opens the default browser.
rem No admin rights, no system changes, no internet. Close this window to stop.
setlocal DisableDelayedExpansion
title Ayubihs Magic
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%~dp0game\server.ps1" goto notfound
if not exist "%~dp0game\www\index.html" goto notfound
if not exist "%PS%" goto nops
"%PS%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0game\server.ps1"
if errorlevel 1 goto failed
exit /b 0

:notfound
echo.
echo   Game files not found.
echo   Please EXTRACT THE WHOLE ZIP first, then double-click this file again.
echo.
pause
exit /b 1

:nops
echo.
echo   Windows PowerShell 5.1 was not found on this computer.
echo.
pause
exit /b 1

:failed
echo.
echo   The game server stopped. See the message above.
echo.
pause
exit /b 1

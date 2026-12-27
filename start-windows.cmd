@echo off
setlocal
set "PATH=%USERPROFILE%\.local\node22\node-v22.24.0-win-x64;%PATH%"
cd /d "%~dp0"
echo Stopping legacy Loupedeck2 if running...
taskkill /F /IM Loupedeck2.exe >nul 2>&1
echo Starting OpenLoupe (Studio at http://localhost:3030)...
start "" http://localhost:3030
npm.cmd start

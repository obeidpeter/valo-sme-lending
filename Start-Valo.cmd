@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or later to start the local server.
  echo The separate HTML preview works without installing Node.js.
  pause
  exit /b 1
)
start "" /b node -e "setTimeout(()=>require('node:child_process').exec('start http://127.0.0.1:8765'),1700)"
node server.mjs
pause

@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Run npm install in this folder first.
  pause
  exit /b 1
)
if not exist "dist\main\index.js" call npm.cmd run build
start "" "%~dp0node_modules\electron\dist\electron.exe" .

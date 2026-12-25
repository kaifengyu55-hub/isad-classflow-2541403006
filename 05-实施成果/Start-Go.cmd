@echo off
setlocal
cd /d "%~dp0"
set "OPEN_BROWSER=1"
"%~dp0ClassFlow-go.exe"
if errorlevel 1 pause

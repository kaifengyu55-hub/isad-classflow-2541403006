@echo off
setlocal
cd /d "%~dp0"
set "OPEN_BROWSER=1"
if exist ".\ClassFlow.exe" (
  ".\ClassFlow.exe"
) else (
  go run ../cmd/classflow
)
if errorlevel 1 pause

@echo off
setlocal
cd /d "%~dp0"
set "OPEN_BROWSER=1"
netsh advfirewall firewall show rule name="ClassFlow-Go" >nul 2>&1
if errorlevel 1 (
  netsh advfirewall firewall add rule name="ClassFlow-Go" dir=in action=allow program="%~dp0ClassFlow-go.exe" enable=yes profile=private,domain >nul 2>&1
)
"%~dp0ClassFlow-go.exe"
if errorlevel 1 pause

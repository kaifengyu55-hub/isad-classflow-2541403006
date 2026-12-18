@echo off
setlocal
cd /d "%~dp0"
set "OPEN_BROWSER=1"
set "APPNODE=node"
if exist ".\runtime\node.exe" set "APPNODE=.\runtime\node.exe"
"%APPNODE%" classroom.cjs
if errorlevel 1 pause

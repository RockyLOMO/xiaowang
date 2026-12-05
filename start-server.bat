@echo off
REM Dream Town server: one-click local start (127.0.0.1:4180). Options are passed to start-server.ps1, e.g. start-server.bat -NoOpen
setlocal
cd /d "%~dp0"
where pwsh >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  pwsh -NoLogo -NoProfile -File "%~dp0start-server.ps1" %*
) else (
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1" %*
)
endlocal
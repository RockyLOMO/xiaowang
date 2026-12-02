@echo off
rem Start the S1 bakery visual preview (R1-A, loopback only). Forwards extra arguments to start-game-s1.ps1, for example: start-game-s1.bat -NoOpen
cd /d "%~dp0"
chcp 65001 >nul

where.exe pwsh >nul 2>&1
if not errorlevel 1 goto :runpwsh
where.exe powershell >nul 2>&1
if not errorlevel 1 goto :runps

echo pwsh and powershell were not found. Install PowerShell 7 or Windows PowerShell, then run this again.
pause
exit /b 1

:runpwsh
pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-game-s1.ps1" %*
goto :done

:runps
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-game-s1.ps1" %*

:done
if errorlevel 1 pause
exit /b %ERRORLEVEL%

@echo off
rem Start the art direction samples (prototypes, docs/13 E0/E1, waiting at G1). Forwards extra arguments, for example: start-prototypes.bat -Dev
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
pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-prototypes.ps1" %*
goto :done

:runps
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-prototypes.ps1" %*

:done
if errorlevel 1 pause
exit /b %ERRORLEVEL%

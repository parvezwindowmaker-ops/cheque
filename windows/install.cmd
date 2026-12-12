@echo off
rem ChequeLeaf setup: installs or updates ChequeLeaf on this PC. Double-click it; Windows asks once for
rem administrator permission. Options are passed on, for example  install.cmd -Port 4301  or  install.cmd -Uninstall
set "SETUP=%~dp0install.ps1"
if not exist "%SETUP%" goto download
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SETUP%" %*
goto done
:download
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/parvezwindowmaker-ops/cheque/HEAD/windows/install.ps1 | iex"
:done
if errorlevel 1 pause

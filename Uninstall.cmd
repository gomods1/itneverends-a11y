@echo off
if not exist "%~dp0install.ps1" (
  echo Please extract the whole zip first, then run this again.
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -Uninstall
)
echo.
pause

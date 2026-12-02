@echo off
title GharCare - Local App Launcher
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
    start "" http://localhost:8000
    py -m http.server 8000
    goto :eof
)

where python >nul 2>nul
if %errorlevel%==0 (
    start "" http://localhost:8000
    python -m http.server 8000
    goto :eof
)

echo Python is not installed or not available in PATH.
echo.
echo Please install Python from https://www.python.org/downloads/
echo During installation, tick "Add Python to PATH".
echo Then double-click RUN_GHARCARE.bat again.
echo.
pause

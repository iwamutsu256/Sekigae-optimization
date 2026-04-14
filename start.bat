@echo off
echo ==============================================
echo   Sekigae Master v3 Startup System
echo ==============================================
echo.
echo [1/2] Checking dependencies...
if not exist node_modules (
    echo node_modules not found. Installing...
    call npm install
)
echo.
echo [2/2] Starting server...
echo.
node server.js
if %errorlevel% neq 0 (
    echo.
    echo Server failed to start.
    pause
)
pause

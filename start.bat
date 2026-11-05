@echo off
rem ============================================================
rem  OJ Insight Manager - one-click start (Windows)
rem  Build frontend then start the web server on port 36315.
rem ============================================================

setlocal
cd /d "%~dp0"
title OJ Insight Manager

rem ---- locate node ----
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found. Please install Node.js 22+ first:
    echo         https://nodejs.org/
    pause
    exit /b 1
)

rem ---- install dependencies if needed ----
if not exist "node_modules\" (
    echo [INFO] node_modules not found, running npm install ...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

rem ---- build frontend ----
echo [INFO] Building frontend ...
call npm run build
if errorlevel 1 (
    echo [ERROR] Build failed. Check the output above.
    pause
    exit /b 1
)

rem ---- start server (opens browser automatically) ----
echo [INFO] Starting server at http://localhost:36315 ...
call npm run server

pause

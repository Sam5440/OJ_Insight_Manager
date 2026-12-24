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

rem ---- install dependencies if missing or incomplete ----
set "NEED_INSTALL=0"
if not exist "node_modules\" set "NEED_INSTALL=1"
if not exist "node_modules\vite\bin\vite.js" set "NEED_INSTALL=1"
if not exist "node_modules\typescript\bin\tsc" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="1" (
    echo [INFO] Dependencies missing or incomplete, running npm install ...
    call npm install --include=dev --include=optional --no-audit --no-fund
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
if not exist "dist\index.html" (
    echo [ERROR] Build output dist\index.html is missing.
    pause
    exit /b 1
)

rem ---- start server (opens browser only after the server is listening) ----
echo [INFO] Starting server at http://localhost:36315 ...
rem Do not serve dist separately with a static server: the SPA needs same-origin /api.
call npm run server -- --open
if errorlevel 1 (
    echo [ERROR] Server exited unexpectedly. Check the output above.
)
pause

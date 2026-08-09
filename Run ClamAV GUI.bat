@echo off
rem One-click launcher for ClamAV GUI (runs from this folder, no install needed).
setlocal
cd /d "%~dp0"

rem VSCode terminals set this and it breaks Electron - always clear it.
set "ELECTRON_RUN_AS_NODE="

if not exist "node_modules\electron\dist\electron.exe" (
    echo First run: installing dependencies ^(needs Node.js^)...
    call npm install || goto :err
)
if not exist "dist\index.html" (
    echo Building the app...
    call npm run build || goto :err
)

start "" "node_modules\electron\dist\electron.exe" .
exit /b 0

:err
echo.
echo Something went wrong. Make sure Node.js is installed, then try again.
pause
exit /b 1

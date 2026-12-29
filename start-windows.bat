@echo off
title Bangla Live Studio - Windows Launcher
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js পাওয়া যায়নি। দয়া করে https://nodejs.org থেকে Node.js LTS ইনস্টল করুন।
  pause
  exit /b 1
)

if not exist "node_modules\ws" (
  echo [SETUP] প্রয়োজনীয় প্যাকেজ ইনস্টল হচ্ছে...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install ব্যর্থ হয়েছে।
    pause
    exit /b 1
  )
)

echo [START] Bangla Live Studio চালু হচ্ছে...
start "" cmd /c "timeout /t 2 >nul & start msedge --app=http://127.0.0.1:3000 2>nul || start chrome --app=http://127.0.0.1:3000 2>nul || start http://127.0.0.1:3000"
node server.mjs
pause

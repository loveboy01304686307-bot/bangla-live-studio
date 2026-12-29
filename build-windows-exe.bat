@echo off
title Build Bangla Live Studio Windows EXE
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js পাওয়া যায়নি। https://nodejs.org থেকে Node.js LTS ইনস্টল করুন।
  pause
  exit /b 1
)

echo [1/2] Electron ও Build Tools ইনস্টল হচ্ছে...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [ERROR] npm install ব্যর্থ হয়েছে।
  pause
  exit /b 1
)

echo [2/2] Windows Installer (.exe) এবং Portable (.exe) তৈরি হচ্ছে...
call npm run build:win
if errorlevel 1 (
  echo [ERROR] EXE বিল্ড ব্যর্থ হয়েছে।
  pause
  exit /b 1
)

echo.
echo [DONE] সফলভাবে Windows EXE তৈরি হয়েছে! "dist" ফোল্ডার দেখুন।
explorer dist
pause

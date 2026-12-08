@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is not installed or not in PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and run this script again.
  pause
  exit /b 1
)

if not exist "backend\.env" (
  if exist "backend\.env.example" (
    copy /Y "backend\.env.example" "backend\.env" >nul
    echo Created backend\.env from backend\.env.example (local JSON store + local auth enabled).
  )
)

if not exist "node_modules" (
  echo Installing project dependencies ^(first run only^)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your internet connection and retry.
    pause
    exit /b 1
  )
)

if exist "backend\package.json" (
  if not exist "node_modules\express" (
    call npm --prefix backend install
  )
)

echo.
echo Starting DEFECTVISION Backend (:5000) + Frontend (:5173)...
echo Browser will open http://localhost:5173 automatically.
call npm run dev
pause

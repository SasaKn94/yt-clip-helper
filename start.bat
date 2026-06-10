@echo off
setlocal
cd /d "%~dp0"

set "PORTABLE_NODE=%~dp0bin\node\node.exe"
set "NODE_EXE="

if exist "%PORTABLE_NODE%" (
  set "NODE_EXE=%PORTABLE_NODE%"
) else (
  where node >nul 2>nul
  if not errorlevel 1 (
    for /f "delims=" %%P in ('where node') do (
      set "NODE_EXE=%%P"
      goto :found
    )
  )
)
:found

if "%NODE_EXE%"=="" (
  echo Node.js nije pronadjen. Pokreni prvo setup.bat
  pause
  exit /b 1
)

if not exist node_modules (
  echo node_modules ne postoji. Pokrecem setup automatski...
  call "%~dp0setup.bat"
)

if not exist bin\yt-dlp.exe (
  echo bin\yt-dlp.exe nedostaje. Pokrecem setup automatski...
  call "%~dp0setup.bat"
)

echo.
echo Pokrecem server koristeci: %NODE_EXE%
echo.

start "" http://localhost:5173
"%NODE_EXE%" server.js

pause

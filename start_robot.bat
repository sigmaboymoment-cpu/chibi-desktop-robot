@echo off
title Chibi Robot Companion (c) 2026 ctMaster
echo Chibi Robot Companion - Copyright (c) 2026 ctMaster
echo Starting Chibi Robot on your desktop...
echo Voice Studio and Jarvis AI: http://127.0.0.1:4173
echo Hotkeys: Ctrl+M show, Ctrl+F hide, Ctrl+Alt+H secret dance
cd /d "%~dp0app"
if not exist "node_modules\electron\dist\electron.exe" (
  echo ERROR: electron.exe not found!
  pause
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" .

@echo off
chcp 65001 >nul
title Virtual Boiling Lab
cd /d "%~dp0"
set "PY=python"
where python >nul 2>nul || set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
echo Starting the virtual boiling lab...
"%PY%" serve.py 8765
pause

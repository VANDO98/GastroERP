@echo off
setlocal
chcp 65001 >nul
title Detener GastroERP

set "PS_BIN=powershell.exe"
where pwsh.exe >nul 2>nul
if %errorlevel%==0 set "PS_BIN=pwsh.exe"

"%PS_BIN%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\detener-gastroerp.ps1" %*
set "EXIT_CODE=%errorlevel%"

echo.
timeout /t 3 >nul
exit /b %EXIT_CODE%

@echo off
setlocal
chcp 65001 >nul
title GastroERP - Lanzador Local

set "PS_BIN=powershell.exe"
where pwsh.exe >nul 2>nul
if %errorlevel%==0 set "PS_BIN=pwsh.exe"

"%PS_BIN%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar-gastroerp.ps1" %*
set "EXIT_CODE=%errorlevel%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo El lanzador termino con codigo de error %EXIT_CODE%.
  pause
)

exit /b %EXIT_CODE%

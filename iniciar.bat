@echo off
rem Inicia o servidor local e abre o navegador (sem internet).
rem Usa o Node portátil de runtime\node.exe, se existir; senão usa o Node instalado (18+).
cd /d "%~dp0"
set NODE=node
if exist "runtime\node.exe" set NODE=runtime\node.exe
start "" "http://localhost:8080"
"%NODE%" server.mjs --port=8080
pause

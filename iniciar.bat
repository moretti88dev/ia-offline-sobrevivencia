@echo off
rem Inicia o servidor local e abre o navegador. Requer apenas Node.js 18+ (sem internet).
cd /d "%~dp0"
start "" "http://localhost:8080"
node server.mjs --port=8080
pause

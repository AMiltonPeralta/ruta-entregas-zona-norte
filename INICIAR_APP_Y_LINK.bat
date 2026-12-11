@echo off
title Ruta de Entregas Zona Norte - Servidor + Link HTTPS
echo ============================================================
echo   ORDEN DE ENTREGAS ZONA NORTE - SERVIDOR + LINK CELULAR
echo ============================================================
echo.
set PORT=3050
start "Servidor Ruta Entregas (3050)" cmd /c "cd /d "%~dp0" && set PORT=3050&& node server.js"
timeout /t 2 /nobreak >nul
echo Abriendo link publico HTTPS (compatible con GPS del celular)...
echo Copia la direccion terminada en .trycloudflare.com que aparece abajo:
echo.
"C:\Users\Milton\.gemini\antigravity\scratch\cloudflared.exe" tunnel --url http://127.0.0.1:3050
pause

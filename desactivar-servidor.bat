@echo off
REM ============================================================
REM  Inventario Banda - Desactivar modo servidor
REM  Elimina la entrada de arranque automatico de Windows.
REM  El servidor dejara de arrancar solo al encender el PC.
REM ============================================================

echo.
echo  Eliminando arranque automatico...
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "InventarioBanda" /f
if errorlevel 1 (
  echo.
  echo  No habia ninguna entrada de arranque (nada que quitar).
  echo.
  pause
  exit /b 0
)

echo.
echo  [OK] Arranque automatico desactivado.
echo  Nota: si el servidor sigue corriendo ahora, sal desde
echo  el icono de la bandeja ^(clic derecho ^> Salir^).
echo.
pause

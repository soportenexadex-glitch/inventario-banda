@echo off
REM ============================================================
REM  Inventario Banda - Activar modo servidor (PC asociacion)
REM  Crea la entrada de arranque automatico en Windows para que
REM  el servidor y la base de datos funcionen en segundo plano,
REM  sin abrir ninguna ventana (solo icono en la bandeja).
REM
REM  USO: copiar este .bat junto a "Inventario Banda.exe"
REM  (carpeta de instalacion) y ejecutarlo con doble clic.
REM ============================================================
setlocal

set "EXE=%~dp0Inventario Banda.exe"
if not exist "%EXE%" (
  if exist "%LOCALAPPDATA%\Inventario Banda\Inventario Banda.exe" (
    set "EXE=%LOCALAPPDATA%\Inventario Banda\Inventario Banda.exe"
  ) else (
    echo.
    echo  [ERROR] No encuentro "Inventario Banda.exe".
    echo  Copia este archivo en la carpeta donde se instalo la app
    echo  (junto al .exe) y vuelve a ejecutarlo.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo  Aplicacion encontrada en:
echo  "%EXE%"
echo.
echo  Registrando arranque automatico en segundo plano...
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "InventarioBanda" /t REG_SZ /d "\"%EXE%\" --servidor" /f
if errorlevel 1 (
  echo.
  echo  [ERROR] No se pudo crear la entrada de registro.
  echo.
  pause
  exit /b 1
)

echo.
echo  [OK] Arranque automatico activado.
echo  El servidor arrancara solo al iniciar sesion en Windows.
echo.
echo  Arrancando el servidor ahora para comprobar...
start "" "%EXE%" --servidor
echo.
echo  Espera unos segundos y abre http://localhost:3000 en el navegador.
echo.
pause
